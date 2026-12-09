// Says how long the frames are when the camera first turns to things it has not yet seen:
// the door and the wall label, which are behind a visitor who has just come in. A long
// frame there is a shader being compiled on first sight.
//
//   node tools/first-sight.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu-rasterization'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (error) => console.log('thrown', error.message));
await page.goto(`${server.resolvedUrls.local[0]}?density=1&opening=0&view=door`);
await page.waitForSelector('#intro.ready', { timeout: 90000 });
await page.click('#intro');
await page.waitForTimeout(3000);
// The longest gap between frames over a second and a half, in milliseconds.
const worst = () => page.evaluate(() => new Promise((resolve) => {
  let last = performance.now();
  let most = 0;
  const from = last;
  const tick = (now) => { most = Math.max(most, now - last); last = now; if (now - from < 1500) requestAnimationFrame(tick); else resolve(+most.toFixed(1)); };
  requestAnimationFrame(tick);
}));
console.log('looking at the cords'.padEnd(26), await worst(), 'ms');
for (const view of ['exit', 'plaque', 'horns', 'exit', 'plaque']) {
  await page.evaluate((name) => window.hall.stand(name), view);
  console.log(`turned to ${view}`.padEnd(26), await worst(), 'ms');
}
await browser.close();
await server.close();
