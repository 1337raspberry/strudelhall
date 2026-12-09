// Plays a made-up stereo file (a low note on the left, a high one on the right) in the hall
// in real Chrome and measures what reaches each ear from a few places.
import { writeFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const RATE = 44100, SECONDS = 30;
const samples = RATE * SECONDS;
const wav = Buffer.alloc(44 + samples * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + samples * 4, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(RATE, 24);
wav.writeUInt32LE(RATE * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 4, 40);
for (let i = 0; i < samples; i++) {
  wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / RATE) * 12000), 44 + i * 4);
  wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 1320 * i) / RATE) * 12000), 46 + i * 4);
}
mkdirSync('shots', { recursive: true });
writeFileSync('shots/left-low-right-high.wav', wav);

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const said = [];
page.on('console', (message) => ['error', 'warning'].includes(message.type()) && said.push(`${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => said.push(`thrown: ${error.message}`));
await page.goto(`${server.resolvedUrls.local[0]}?density=0.5&intro=0`);
await page.waitForFunction(() => window.hall?.frames() > 30, null, { timeout: 60000 });
await page.setInputFiles('#picker', 'shots/left-low-right-high.wav');
await page.waitForFunction(() => window.hall.space.nodes, null, { timeout: 20000 });
await page.evaluate(() => {
  const { context, master, inlet } = window.hall.space.nodes;
  const split = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
  master.connect(split);
  // With the processing off the sound never reaches `master`: it is heard at the way in.
  window.tapInlet = () => { master.disconnect(split); inlet.connect(split); };
  window.ears = [0, 1].map((side) => { const a = new AnalyserNode(context, { fftSize: 8192, smoothingTimeConstant: 0 }); split.connect(a, side); return a; });
});
const measure = async (label, place, set = {}) => {
  await page.evaluate(({ place, set }) => {
    const { space, walk } = window.hall;
    for (const [name, value] of Object.entries(set)) {
      (space.sliders.find((s) => s.name === name) ?? space.switches.find((s) => s.name === name)).set(value);
    }
    if (place) walk.stand(place.from, place.at);
  }, { place, set });
  await page.waitForTimeout(1500);
  const got = await page.evaluate(() => window.ears.map((ear) => {
    const wave = new Float32Array(ear.fftSize); ear.getFloatTimeDomainData(wave);
    const bins = new Float32Array(ear.frequencyBinCount); ear.getFloatFrequencyData(bins);
    const hz = ear.context.sampleRate / ear.fftSize;
    const peak = (f) => Math.max(...bins.slice(Math.round(f / hz) - 2, Math.round(f / hz) + 3));
    return { rms: Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length), low: peak(330), high: peak(1320) };
  }));
  console.log(label.padEnd(34), got.map((ear, i) => `${'LR'[i]} rms ${ear.rms.toFixed(3)} low ${ear.low.toFixed(0)} dB high ${ear.high.toFixed(0)} dB`).join('   '));
};
const facing = (x, z) => ({ from: [x, 1.8, z], at: [x, 1.8, z - 5] });
await measure('door, facing the horns', facing(0, 10), { reverb: 0 });
await measure('middle, facing the horns', facing(0, 0));
await measure('by the left horn', facing(-3, -11));
await measure('by the right horn', facing(3, -11));
await measure('between, nearer the left', facing(-1.5, -11));
await measure('between, nearer the right', facing(1.5, -11));
await measure('middle, facing away', { from: [0, 1.8, 0], at: [0, 1.8, 5] });
await measure('middle, width 0', facing(0, 0), { width: 0 });
await measure('middle, speakers', facing(0, 0), { width: 1, headphones: false });
await measure('middle, with the ring', facing(0, 0), { headphones: true, reverb: 1 });
await measure('door, with the ring', facing(0, 10));
await page.evaluate(() => { window.hall.space.switches[0].set(false); window.tapInlet(); });
await measure('no processing', facing(0, 0));
console.log('delay', JSON.stringify(await page.evaluate(() => window.hall.space.delay)));
await page.evaluate(() => { for (const s of window.hall.space.sliders) s.reset(); for (const s of window.hall.space.switches) s.set(true); });
console.log(said.join('\n') || 'no errors');
await browser.close();
await server.close();
