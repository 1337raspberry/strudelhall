# Builds the hall, bakes its light and writes what the page loads:
#
#   public/bake/hall.glb      the room, with one set of UVs for its baked light
#   public/bake/day.exr       the light of the sun and sky through the roof light
#   public/bake/cords0-3.exr  the light each part of the cord bank throws on the room,
#                             one part to a channel, sixteen parts in four pictures
#
# Run with:  blender -b --factory-startup -P blender/bake_hall.py -- [--quick]
#
# The page works in metres with y up; Blender has z up. A point (x, y, z) of the page is
# (x, -z, y) here, and the glTF exporter turns it back.
import json
import os
import sys
import time

import bmesh
from mathutils import Vector
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'public', 'bake')
QUICK = '--quick' in sys.argv
# Renders pictures of the room from a few places and bakes nothing.
PREVIEW = '--preview' in sys.argv
# `--only=lamps` bakes that one light again and leaves the rest as they are.
ONLY = next((arg.split('=')[1] for arg in sys.argv if arg.startswith('--only=')), None)
# Power of each uplight, in watts.
UPLIGHT_WATTS = 400
with open(os.path.join(ROOT, 'src', 'hall', 'plan.json')) as f:
    PLAN = json.load(f)
# The hall is drawn in units of its own, `scale` of a metre each. Things made to a person's
# size (benches, the door, the label) are so many units for each metre: MAN. EYE is how
# high a person's eyes are, in units.
MAN = 1 / PLAN['scale']
EYE = 1.8 * MAN
ROOM, CORDS, TONES, BAKE = PLAN['room'], PLAN['cords'], PLAN['tones'], PLAN['bake']

# Samples a texel for the daylight and for each part of the bank.
DAY_SAMPLES = 48 if QUICK else 384
CORDS_SAMPLES = 24 if QUICK else 192
# Strength of the sun (W/m2) and its width in degrees, and of the sky.
SUN_STRENGTH = 6.0
SUN_ANGLE = 2.5
SKY_STRENGTH = 1.0
SKY_COLOUR = (0.5, 0.66, 1.0)
SUN_COLOUR = (1.0, 0.86, 0.7)
# Where the sun stands and what it points at, in the page's coordinates.
SUN_FROM = (14, 40, 10)
SUN_AT = (-4, 0, -2)


def place(x, y, z):
    return (x, -z, y)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = 'GPU'
    except Exception as error:  # a machine without a GPU Cycles can use still bakes, slowly
        print('no GPU for Cycles:', error)
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 6
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    return scene


def material(name, colour, rough, metal=0.0):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes['Principled BSDF']
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Base Color'].default_value = (*colour, 1)
    shader.inputs['Roughness'].default_value = rough
    return made


class Builder:
    """Collects faces by material. Sizes and places are in the page's coordinates."""

    def __init__(self):
        self.mesh = bmesh.new()
        self.slots = {}

    def slot(self, name):
        return self.slots.setdefault(name, len(self.slots))

    def quad(self, slot, corners, facing):
        """A four-sided face that looks towards `facing`."""
        a, b, c = (np.array(corners[i], dtype=float) for i in range(3))
        if np.dot(np.cross(b - a, c - a), facing) < 0:
            corners = corners[::-1]
        face = self.mesh.faces.new([self.mesh.verts.new(place(*c)) for c in corners])
        face.material_index = self.slot(slot)

    def box(self, slot, size, centre, skip=(), yaw=0.0):
        """A box of (width, height, depth) at `centre`, turned `yaw` radians about the upright, without the sides named in `skip`."""
        (w, h, d), (cx, cy, cz) = size, centre
        cos, sin = np.cos(yaw), np.sin(yaw)

        def turn(x, y, z):
            return (cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos)

        def aim(x, y, z):
            return (x * cos + z * sin, y, -x * sin + z * cos)

        x0, x1, y0, y1, z0, z1 = -w / 2, w / 2, -h / 2, h / 2, -d / 2, d / 2
        sides = {
            '-x': ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0)),
            '+x': ([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0)),
            '-y': ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0)),
            '+y': ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0)),
            '-z': ([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], (0, 0, -1)),
            '+z': ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)),
        }
        for name, (corners, out) in sides.items():
            if name not in skip:
                self.quad(slot, [turn(*c) for c in corners], aim(*out))

    def prism(self, slot, corners, low, high):
        """An upright prism over the floor outline `corners` ((x, z) each), from height `low` to `high`, with a top and no bottom."""
        middle = np.mean(np.array(corners), axis=0)
        for i, (x0, z0) in enumerate(corners):
            x1, z1 = corners[(i + 1) % len(corners)]
            out = np.array([(x0 + x1) / 2 - middle[0], 0, (z0 + z1) / 2 - middle[1]])
            self.quad(slot, [(x0, low, z0), (x1, low, z1), (x1, high, z1), (x0, high, z0)], out)
        top = self.mesh.faces.new([self.mesh.verts.new(place(x, high, z)) for x, z in corners])
        if top.normal.z < 0:
            top.normal_flip()
        top.material_index = self.slot(slot)

    def round(self, slot, at, towards, near, far, length, ends=False, sides=40):
        """A round shape about the line from `at` along `towards`: radius `near` at `at`, `far` at the other end.
        Seen from in front (down that line), so its faces look that way; with `ends` it is closed."""
        from mathutils import Matrix, Vector
        axis = Vector(place(*towards)).normalized()
        middle = Vector(place(*at)) + axis * (length / 2)
        matrix = Matrix.Translation(middle) @ axis.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        made = bmesh.ops.create_cone(self.mesh, cap_ends=ends, cap_tris=False, segments=sides, radius1=near, radius2=far, depth=length, matrix=matrix)
        faces = {face for vert in made['verts'] for face in vert.link_faces}
        for face in faces:
            face.material_index = self.slot(slot)
        return faces

    def finish(self, name, materials):
        mesh = bpy.data.meshes.new(name)
        # A horn is one smooth surface: its faces are joined at their corners and shaded as a curve.
        if 'horn' in self.slots:
            curved = [face for face in self.mesh.faces if face.material_index == self.slots['horn']]
            bmesh.ops.remove_doubles(self.mesh, verts=list({vert for face in curved for vert in face.verts}), dist=1e-4)
            for face in self.mesh.faces:
                if face.material_index == self.slots['horn']:
                    face.smooth = True
        self.mesh.normal_update()
        self.mesh.to_mesh(mesh)
        self.mesh.free()
        made = bpy.data.objects.new(name, mesh)
        for slot in self.slots:
            mesh.materials.append(materials[slot])
        bpy.context.scene.collection.objects.link(made)
        return made


def bench(b, x, z, lengthwise):
    """A timber bench on two concrete legs, its length along z if `lengthwise`."""
    seat, leg, apart = tuple(n * MAN for n in (2.4, 0.07, 0.48)), tuple(n * MAN for n in (0.12, 0.42, 0.44)), 0.95 * MAN
    if lengthwise:
        b.box('timber', (seat[2], seat[1], seat[0]), (x, 0.455 * MAN, z))
        for side in (-1, 1):
            b.box('wall', (leg[2], leg[1], leg[0]), (x, 0.21 * MAN, z + side * apart), skip=('-y', '+y'))
    else:
        b.box('timber', seat, (x, 0.455 * MAN, z))
        for side in (-1, 1):
            b.box('wall', leg, (x + side * apart, 0.21 * MAN, z), skip=('-y', '+y'))


def horn(b, side):
    """A horn cast into the back wall: a round mouth in a square of wall, narrowing to a driver deep
    behind it. Each ring of the horn is set a little further over than the last, so that it points at
    the front of the cord bank. Returns the square of wall it takes up, as (x0, x1, y0, y1)."""
    H = PLAN['horns']
    wall = -ROOM['long'] / 2
    cx, cy = side * H['apart'] / 2, H['high']
    half = H['frame']
    towards = np.array(H['aim'], dtype=float) - np.array([cx, cy, wall])
    towards /= towards[2]
    sides, rings, curve = 64, 32, 2.3

    def ring(t):
        # `t` runs from 0 at the mouth to 1 at the throat. At the mouth the horn's side lies flat
        # in the wall and curls back from there, so the wall runs into the horn without an edge.
        wide = (1 - t) ** 0.8
        radius = H['throat'] + (H['mouth'] - H['throat']) * wide
        back = H['deep'] * (1 - wide) ** curve
        centre = np.array([cx, cy, wall]) - towards * back
        return centre, [centre + radius * np.array([np.cos(a), np.sin(a), 0]) for a in np.linspace(0, 2 * np.pi, sides, endpoint=False)]

    # The wall between the square's edge and the mouth.
    _, mouth = ring(0)
    for i in range(sides):
        a, c = mouth[i], mouth[(i + 1) % sides]

        def edge(point):
            out = point - np.array([cx, cy, wall])
            return np.array([cx, cy, wall]) + out * (half / max(abs(out[0]), abs(out[1])))

        b.quad('wall', [tuple(a), tuple(c), tuple(edge(c)), tuple(edge(a))], (0, 0, 1))
    for k in range(rings):
        (c0, near), (c1, far) = ring(k / rings), ring((k + 1) / rings)
        for i in range(sides):
            j = (i + 1) % sides
            middle = (near[i] + near[j] + far[i] + far[j]) / 4
            b.quad('horn', [tuple(near[i]), tuple(near[j]), tuple(far[j]), tuple(far[i])], (c0 + c1) / 2 - middle)
    # The driver at the throat, and the plug in front of it.
    centre, throat = ring(1)
    for i in range(sides):
        b.quad('cone', [tuple(centre), tuple(throat[i]), tuple(throat[(i + 1) % sides]), tuple(centre)][:3] + [tuple(centre)], (0, 0, 1))
    b.round('trim', tuple(centre + np.array([0, 0, 0.02])), (0, 0, 1), H['throat'] * 0.45, 0.002, H['throat'] * 1.1)
    return (cx - half, cx + half, cy - half, cy + half)


def build_hall(materials):
    wide, long, high = ROOM['wide'], ROOM['long'], ROOM['high']
    gap, kerb = ROOM['roofLight'], ROOM['kerb']
    b = Builder()
    # The room is one box seen from inside, with the roof light cut from its top.
    b.quad('floor', [(-wide / 2, 0, long / 2), (wide / 2, 0, long / 2), (wide / 2, 0, -long / 2), (-wide / 2, 0, -long / 2)], (0, 1, 0))
    b.quad('wall', [(-wide / 2, 0, -long / 2), (-wide / 2, high, -long / 2), (-wide / 2, high, long / 2), (-wide / 2, 0, long / 2)], (1, 0, 0))
    b.quad('wall', [(wide / 2, 0, long / 2), (wide / 2, high, long / 2), (wide / 2, high, -long / 2), (wide / 2, 0, -long / 2)], (-1, 0, 0))
    # The back wall, in pieces round the two horns cast into it.
    back = -long / 2
    holes = sorted(horn(b, side) for side in (-1, 1))
    x = -wide / 2
    for x0, x1, y0, y1 in holes:
        b.quad('wall', [(x, 0, back), (x0, 0, back), (x0, high, back), (x, high, back)], (0, 0, 1))
        b.quad('wall', [(x0, 0, back), (x1, 0, back), (x1, y0, back), (x0, y0, back)], (0, 0, 1))
        b.quad('wall', [(x0, y1, back), (x1, y1, back), (x1, high, back), (x0, high, back)], (0, 0, 1))
        x = x1
    b.quad('wall', [(x, 0, back), (wide / 2, 0, back), (wide / 2, high, back), (x, high, back)], (0, 0, 1))
    b.quad('wall', [(-wide / 2, 0, long / 2), (-wide / 2, high, long / 2), (wide / 2, high, long / 2), (wide / 2, 0, long / 2)], (0, 0, -1))
    top = high + 0.6 + kerb
    for side in (-1, 1):
        inner, outer = side * gap / 2, side * wide / 2
        b.quad('soffit', [(inner, high, -long / 2), (outer, high, -long / 2), (outer, high, long / 2), (inner, high, long / 2)], (0, -1, 0))
        b.quad('soffit', [(inner, high, -long / 2), (inner, high, long / 2), (inner, top, long / 2), (inner, top, -long / 2)], (-side, 0, 0))
    for end in (-1, 1):
        z = end * long / 2
        b.quad('soffit', [(-gap / 2, high, z), (gap / 2, high, z), (gap / 2, top, z), (-gap / 2, top, z)], (0, 0, -end))

    # Timber beams across the whole width, piers under their ends, and a corbel where each beam meets its pier.
    deep, thick = ROOM['beamDeep'], ROOM['beamWide']
    z = -long / 2 + ROOM['beamEvery'] / 2
    while z < long / 2:
        b.box('beam', (wide, deep, thick), (0, high - deep / 2, z), skip=('-x', '+x', '+y'))
        # Steel glazing bars across the roof light, a pair over each beam.
        for offset in (-1.0, 1.0):
            b.box('steel', (gap, 0.14, 0.07), (0, top - 0.07, z + offset), skip=('-x', '+x'))
        z += ROOM['beamEvery']
    b.box('steel', (0.07, 0.14, long), (0, top - 0.07, 0), skip=('-z', '+z'))
    pw, pd = ROOM['pierWide'], ROOM['pierDeep']
    z = -long / 2 + ROOM['pierEvery'] / 2
    while z < long / 2:
        for side in (-1, 1):
            edge = 'x'
            b.box('wall', (pd, high, pw), (side * (wide / 2 - pd / 2), high / 2, z), skip=(('+' if side > 0 else '-') + edge, '-y', '+y'))
            b.box('soffit', (pd + 0.5, 0.5, pw + 0.3), (side * (wide / 2 - (pd + 0.5) / 2), high - deep - 0.25, z), skip=(('+' if side > 0 else '-') + edge, '+y'))
        z += ROOM['pierEvery']
    # A beam along each side wall at two thirds of its height, tying the piers, and a low kerb where wall meets floor.
    for side in (-1, 1):
        b.box('wall', (0.3, 0.6, long), (side * (wide / 2 - 0.15), high * 0.66, 0), skip=(('+' if side > 0 else '-') + 'x', '-z', '+z'))
        b.box('wall', (0.12, 0.25, long), (side * (wide / 2 - 0.06), 0.125, 0), skip=(('+' if side > 0 else '-') + 'x', '-y', '-z', '+z'))

    # The rig the cords hang from: a steel rail over each line of winches, two cross members and rods up to the beams.
    C = CORDS
    depth = C['count'] * C['spacing'] + 1.5
    # The cord bank hangs this far back from the middle of the room, leaving more floor by the door.
    middle = -C['back']
    rails = (C['points'] - 1) // C['hangEvery'] + 1
    for k in range(rails):
        x = (min(k * C['hangEvery'], C['points'] - 1) / (C['points'] - 1) - 0.5) * C['span']
        b.box('steel', (0.06, 0.12, depth), (x, C['rig'] + 0.06, middle))
    for end in (-1, 1):
        b.box('steel', (C['span'] + 0.6, 0.2, 0.12), (0, C['rig'] + 0.22, middle + end * (depth / 2 - 0.3)))
        for side in (-1, 1):
            rod = high - deep - C['rig'] - 0.32
            b.box('steel', (0.03, rod, 0.03), (side * C['span'] * 0.42, C['rig'] + 0.32 + rod / 2, middle + end * (depth / 2 - 0.3)), skip=('-y', '+y'))
    b.box('steel', (C['span'] + 0.6, 0.2, 0.12), (0, C['rig'] + 0.22, middle))

    # Benches: two along each side wall, either side of a pier, beside the cord bank.
    for z in (middle - 4, middle + 4):
        for side in (-1, 1):
            bench(b, side * (wide / 2 - PLAN['room']['pierDeep'] - 0.45 * MAN), z, True)

    # The door, in the middle of the front wall: a steel frame and two leaves.
    # It is drawn to a person's size and then made the plan's `door.scale` times as wide and
    # as high, from the floor up: D is units to a metre of that drawing.
    front = long / 2
    M = MAN
    D = M * PLAN['door']['scale']
    b.box('steel', (2.0 * D, 2.5 * D, 0.16 * M), (0, 1.25 * D, front - 0.08 * M), skip=('+z', '-y'))
    for side in (-1, 1):
        b.box('cabinet', (0.9 * D, 2.3 * D, 0.05 * M), (side * 0.46 * D, 1.15 * D, front - 0.185 * M), skip=('+z', '-y'))

    # The wall label, on the left wall a few steps in from the door: the card alone. The page
    # draws its words, and takes the light baked here.
    L = PLAN['label']
    b.box('plaque', (L['off'] * M, L['size'][1] * M, L['size'][0] * M), (-wide / 2 + L['off'] * M / 2, L['high'] * M, front - L['fromDoor'] * M), skip=('-x',))

    return b.finish('hall', materials)


def unwrap(hall):
    bpy.context.view_layer.objects.active = hall
    hall.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    # Every face its own island, sized by its real area, with room between for the bake's margin.
    bpy.ops.uv.lightmap_pack(PREF_CONTEXT='ALL_FACES', PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False, PREF_BOX_DIV=48, PREF_MARGIN_DIV=0.25)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_target(hall, size):
    image = bpy.data.images.new('bake', size, size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    for slot in hall.material_slots:
        nodes = slot.material.node_tree.nodes
        node = nodes.get('bake') or nodes.new('ShaderNodeTexImage')
        node.name = 'bake'
        node.image = image
        nodes.active = node
    return image


def bake(scene, hall, size, samples):
    """The light falling on the hall, as the brightness a white surface would have: a size x size x 3 array."""
    image = bake_target(hall, size)
    scene.cycles.samples = samples
    bpy.ops.object.select_all(action='DESELECT')
    hall.select_set(True)
    bpy.context.view_layer.objects.active = hall
    started = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, use_clear=True)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    print(f'  baked {size} px at {samples} samples in {time.time() - started:.0f} s')
    return pixels.reshape(size, size, 4)[:, :, :3]


def save(scene, name, rgba):
    size = rgba.shape[0]
    image = bpy.data.images.new(name, size, size, alpha=True, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    settings = scene.render.image_settings
    settings.file_format = 'OPEN_EXR'
    settings.color_mode = 'RGBA'
    settings.color_depth = '16'
    # DWAA is lossy, as JPEG is: about a third of the size for an error far under what shows.
    settings.exr_codec = 'DWAA'
    path = os.path.join(OUT, name + '.exr')
    image.save_render(path, scene=scene)
    bpy.data.images.remove(image)
    print(f'  wrote {name}.exr, {os.path.getsize(path) / 1e6:.1f} MB')


# Where the previews are taken from: a name, where the camera stands and what it looks at.
END = PLAN['room']['long'] / 2
PREVIEWS = [
    ('door', (3, EYE, END - 1.5), (-0.5, 4.2, 0)),
    ('horns', (0, EYE, -9), (0, 5.4, -END), 3.0),
    ('label', (-10.5, EYE, END - 4), (-15, 1.5 * MAN, END - 9)),
    ('back', (-11, EYE, 2 - END), (4, 4.5, 6)),
    ('side', (-13, EYE, 6), (2, 3.6, -3)),
]


def preview(scene, background, sun_data):
    """Pictures of the room as Blender's own renderer sees it, with a slab of light where the cords hang."""
    background.inputs['Color'].default_value = (*SKY_COLOUR, 1)
    background.inputs['Strength'].default_value = SKY_STRENGTH * 0.5
    sun_data.energy = SUN_STRENGTH * 0.5
    glow = bpy.data.materials.new('glow')
    glow.use_nodes = True
    nodes = glow.node_tree.nodes
    nodes.remove(nodes['Principled BSDF'])
    emission = nodes.new('ShaderNodeEmission')
    emission.inputs['Color'].default_value = (1, 0.74, 0.5, 1)
    emission.inputs['Strength'].default_value = 3.5
    glow.node_tree.links.new(emission.outputs[0], nodes['Material Output'].inputs['Surface'])
    slab = Builder()
    slab.box('glow', (CORDS['span'], 0.05, CORDS['count'] * CORDS['spacing']), (0, CORDS['rest'] + 0.3 * CORDS['lift'], -CORDS['back']))
    slab.finish('cords', {'glow': glow})

    data = bpy.data.cameras.new('camera')
    data.sensor_fit = 'VERTICAL'
    data.angle = np.radians(38)
    data.clip_end = 300
    camera = bpy.data.objects.new('camera', data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.cycles.samples = 160
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = 1.2
    scene.render.image_settings.file_format = 'PNG'
    for name, stand, look, *more in PREVIEWS:
        # A view of a dim corner is given more exposure, as a camera would be.
        scene.view_settings.exposure = more[0] if more else 1.2
        camera.location = place(*stand)
        camera.rotation_euler = (Vector(place(*look)) - Vector(place(*stand))).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(ROOT, 'shots', f'preview-{name}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', name)


def main():
    os.makedirs(OUT, exist_ok=True)
    scene = reset()
    materials = {
        'wall': material('wall', (TONES['wall'],) * 3, 0.85),
        'soffit': material('soffit', (TONES['soffit'],) * 3, 0.9),
        'beam': material('beam', tuple(TONES['beam']), 0.6),
        'floor': material('floor', (TONES['floor'],) * 3, 0.45),
        'timber': material('timber', tuple(TONES['timber']), 0.6),
        'steel': material('steel', tuple(TONES['steel']), 0.5),
        'horn': material('horn', (TONES['wall'],) * 3, 0.85),
        # The door's leaves.
        'cabinet': material('cabinet', tuple(TONES['door']), 0.4),
        'cone': material('cone', tuple(TONES['cone']), 0.7),
        'trim': material('trim', tuple(TONES['trim']), 0.3, metal=1.0),
        'plaque': material('plaque', tuple(TONES['plaque']), 0.6),
    }
    hall = build_hall(materials)
    if not PREVIEW:
        unwrap(hall)

    # The roof outside the room: it stops the sun everywhere but at the roof light.
    wide, long, high, gap = ROOM['wide'], ROOM['long'], ROOM['high'], ROOM['roofLight']
    lid = Builder()
    for side in (-1, 1):
        lid.box('wall', ((wide - gap) / 2 + 2, 0.6, long + 4), (side * (gap / 2 + (wide - gap) / 4 + 1), high + 0.3, 0))
    for end in (-1, 1):
        lid.box('wall', (gap, 0.6 + ROOM['kerb'], 2), (0, high + (0.6 + ROOM['kerb']) / 2, end * (long / 2 + 1)))
    for side in (-1, 1):
        lid.box('wall', (2, 30, long + 2 * PLAN['horns']['deep'] + 6), (side * (wide / 2 + 1.01), 5, 0))
    for end in (-1, 1):
        # Set back far enough to clear the horns cast into the back wall.
        lid.box('wall', (wide + 4, 30, 2), (0, 5, end * (long / 2 + PLAN['horns']['deep'] + 1.6)))
    lid.finish('lid', materials)

    world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    background = world.node_tree.nodes['Background']
    scene.world = world
    sun_data = bpy.data.lights.new('sun', 'SUN')
    sun_data.color = SUN_COLOUR
    sun_data.angle = np.radians(SUN_ANGLE)
    sun = bpy.data.objects.new('sun', sun_data)
    scene.collection.objects.link(sun)
    sun.location = place(*SUN_FROM)
    aim = np.array(place(*SUN_AT)) - np.array(place(*SUN_FROM))
    sun.rotation_euler = Vector(aim).to_track_quat('-Z', 'Y').to_euler()

    if PREVIEW:
        preview(scene, background, sun_data)
        return

    def lamps():
        # The uplights: a strip in the floor under each horn, washing up the back wall and into it.
        U, H = PLAN['uplights'], PLAN['horns']
        made = []
        for side in (-1, 1):
            data = bpy.data.lights.new('uplight', 'AREA')
            data.shape = 'RECTANGLE'
            data.size, data.size_y = U['long'], U['wide']
            data.spread = np.radians(U['spread'])
            data.energy = UPLIGHT_WATTS
            lamp = bpy.data.objects.new('uplight', data)
            scene.collection.objects.link(lamp)
            x, z = side * H['apart'] / 2, -long / 2 + U['out']
            lamp.location = place(x, 0.02, z)
            aim = np.array(place(x, U['aim'], -long / 2)) - np.array(place(x, 0.02, z))
            lamp.rotation_euler = Vector(aim).to_track_quat('-Z', 'Y').to_euler()
            made.append(lamp)
        print('uplights')
        light = bake(scene, hall, BAKE['lampsSize'], CORDS_SAMPLES * 2).mean(axis=2)
        save(scene, 'lamps', np.dstack([light, light, light, np.ones_like(light)]))
        for lamp in made:
            bpy.data.objects.remove(lamp)

    if ONLY == 'lamps':
        background.inputs['Strength'].default_value = 0
        sun_data.energy = 0
        lamps()
        return

    print('daylight')
    background.inputs['Color'].default_value = (*SKY_COLOUR, 1)
    background.inputs['Strength'].default_value = SKY_STRENGTH
    sun_data.energy = SUN_STRENGTH
    day = bake(scene, hall, BAKE['daySize'], DAY_SAMPLES)
    save(scene, 'day', np.dstack([day, np.ones(day.shape[:2], dtype=np.float32)]))

    # The cord bank, a part at a time: a thin slab of light where that part's cords hang.
    background.inputs['Strength'].default_value = 0
    sun_data.energy = 0
    glow = bpy.data.materials.new('glow')
    glow.use_nodes = True
    nodes = glow.node_tree.nodes
    nodes.remove(nodes['Principled BSDF'])
    emission = nodes.new('ShaderNodeEmission')
    emission.inputs['Strength'].default_value = 1
    glow.node_tree.links.new(emission.outputs[0], nodes['Material Output'].inputs['Surface'])
    across, deep = CORDS['partsAcross'], CORDS['partsDeep']
    span = CORDS['span']
    depth = CORDS['count'] * CORDS['spacing']
    front = (CORDS['count'] - 1) * CORDS['spacing'] / 2 - CORDS['back']
    height = CORDS['rest'] + 0.2 * CORDS['lift']
    size = BAKE['cordsSize']
    parts = np.zeros((across * deep, size, size), dtype=np.float32)
    for d in range(deep):
        for a in range(across):
            index = d * across + a
            print(f'cords, part {index + 1} of {across * deep}')
            slab = Builder()
            slab.box('glow', (span / across, 0.3, depth / deep), (((a + 0.5) / across - 0.5) * span, height, front - (d + 0.5) * depth / deep))
            made = slab.finish('part', {'glow': glow})
            made.visible_camera = False
            parts[index] = bake(scene, hall, size, CORDS_SAMPLES).mean(axis=2)
            bpy.data.objects.remove(made)
    for picture in range(across * deep // 4):
        save(scene, f'cords{picture}', np.dstack([parts[picture * 4 + c] for c in range(4)]))

    lamps()

    # The room itself, for the page.
    bpy.ops.object.select_all(action='DESELECT')
    hall.select_set(True)
    bpy.context.view_layer.objects.active = hall
    path = os.path.join(OUT, 'hall.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=True, export_materials='EXPORT', export_image_format='NONE')
    print(f'wrote hall.glb, {os.path.getsize(path) / 1e3:.0f} kB')


main()
