// Walks the hall in real Chrome and says where the walker got to: forwards, sideways,
// into a wall, and with the head turned by a drag.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const said = [];
page.on('console', (message) => ['error', 'warning'].includes(message.type()) && said.push(`${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => said.push(`thrown: ${error.message}`));
await page.goto(`${server.resolvedUrls.local[0]}?density=1&intro=0`);
await page.waitForFunction(() => window.hall?.frames() > 30, null, { timeout: 60000 });
const where = async (label) => {
  const at = await page.evaluate(() => {
    const { camera, walk } = window.hall;
    return [camera.position.x, camera.position.y, camera.position.z, camera.rotation.y, camera.rotation.x, camera.fov, walk.on].map((n) => (typeof n === 'number' ? +n.toFixed(2) : n));
  });
  console.log(label.padEnd(22), at.join('  '));
};
const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(400); };
mkdirSync('shots', { recursive: true });
await where('start');
await hold('KeyW', 2000);
await where('W for 2 s');
await hold('KeyD', 1000);
await where('D for 1 s');
await page.mouse.move(800, 450);
await page.mouse.down();
await page.mouse.move(500, 450, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(400);
await where('dragged left');
await page.screenshot({ path: 'shots/walk.png' });
await page.keyboard.down('Shift');
await hold('KeyW', 9000);
await page.keyboard.up('Shift');
await where('run into the wall');
await page.screenshot({ path: 'shots/walk-wall.png' });
// Strafe jumping: space, forwards and right held while the head turns right. The pace
// should climb past a run's on the floor, which is the pace it starts each jump with.
await page.evaluate(() => window.hall.stand(Object.keys(window.hall.views)[0]));
const pace = () => page.evaluate(() => [window.hall.walk.pace, window.hall.walk.up]);
await page.mouse.move(400, 450);
await page.mouse.down();
for (const key of ['Shift', 'Space', 'KeyW', 'KeyD']) await page.keyboard.down(key);
let fastest = 0;
let highest = 0;
for (let i = 0; i < 240; i++) {
  await page.mouse.move(400 + ((i * 6) % 800), 450);
  await page.waitForTimeout(16);
  const [speed, up] = await pace();
  fastest = Math.max(fastest, speed);
  highest = Math.max(highest, up);
}
for (const key of ['Shift', 'Space', 'KeyW', 'KeyD']) await page.keyboard.up(key);
await page.mouse.up();
const ran = await page.evaluate(() => window.hall.walk.feel.speed * window.hall.walk.feel.run);
console.log('strafe jumping'.padEnd(22), `fastest ${fastest.toFixed(2)} m/s against a run of ${ran.toFixed(2)}, highest ${highest.toFixed(2)} m`);
await page.waitForTimeout(1500);
await where('landed');
console.log(said.join('\n') || 'no errors');
await browser.close();
await server.close();
