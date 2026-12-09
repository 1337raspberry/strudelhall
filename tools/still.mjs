// Takes repeatable stills of the hall in real Chrome on the real GPU, and says how long
// frames took. The demo sound is held at a fixed moment, so two builds can be compared
// picture for picture.
//
//   node tools/still.mjs                       every view, into shots/
//   node tools/still.mjs --view=door --day=0.6 --still=31 --w=1920 --h=1080 --name=noon
//   node tools/still.mjs --view=door --live    let it run instead, to time it
//   node tools/still.mjs --put="winches.per cord=64,cords.even glow=1"   set the look first
//
// Anything else given as --key=value is passed on in the page's address (bounce=0, ...).
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const given = Object.fromEntries(
  process.argv.slice(2).map((word) => {
    const [key, ...rest] = word.replace(/^--/, '').split('=');
    return [key, rest.length ? rest.join('=') : '1'];
  }),
);
const { view, w = '1600', h = '900', name, live, frames = '90', headed, put, ...passed } = given;
// Frames drawn before a still is taken, for the blended passes to settle.
const SETTLE = +frames;
// Seconds a live run is timed over.
const TIMED_SEC = 6;

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const origin = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  channel: 'chrome',
  headless: !headed,
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu-rasterization', ...(live && passed.uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const said = [];
page.on('console', (message) => ['error', 'warning'].includes(message.type()) && said.push(`${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => said.push(`thrown: ${error.message}`));

mkdirSync('shots', { recursive: true });
const views = view ? [view] : ['door', 'side', 'under', 'high'];
for (const stand of views) {
  const query = new URLSearchParams({ density: '1', ...passed, view: stand });
  if (!live) query.set('still', passed.still ?? '20');
  await page.goto(`${origin}?${query}`);
  await page.waitForFunction(() => window.hall || document.getElementById('note').textContent, null, { timeout: 60000 });
  const failed = await page.evaluate(() => document.getElementById('note').textContent);
  if (failed) {
    console.log(`${stand}: ${failed}`);
    continue;
  }
  // Sliders and switches of the look, by group and name, set as the panel would set them.
  if (put) {
    await page.evaluate((list) => {
      for (const each of list.split(',')) {
        const [path, value] = each.split('=');
        const [title, name] = path.split('.');
        const group = window.hall.tune.find((one) => one.title === title);
        const item = group.sliders.find((one) => one.name === name) ?? group.switches.find((one) => one.name === name);
        item.set(group.sliders.includes(item) ? +value : value === '1');
      }
    }, put);
    const from = await page.evaluate(() => window.hall.frames());
    await page.waitForFunction((n) => window.hall.frames() >= n, from + SETTLE, { timeout: 120000 });
  }
  await page.waitForFunction((n) => window.hall.frames() >= n, SETTLE, { timeout: 120000 });
  if (live) await page.waitForTimeout(TIMED_SEC * 1000);
  const pace = await page.evaluate(() => window.hall.pace());
  const file = `shots/${name ?? 'hall'}-${stand}.png`;
  await page.screenshot({ path: file });
  console.log(`${stand}: ${file}  ${pace.mean.toFixed(1)} ms a frame (worst ${pace.worst.toFixed(1)}) over ${pace.frames}`);
}
const gpu = await page.evaluate(async () => (await navigator.gpu?.requestAdapter())?.info?.vendor ?? 'none').catch(() => 'unknown');
console.log(`gpu: ${gpu}`);
for (const line of [...new Set(said)].slice(0, 25)) console.log(line);
await browser.close();
await server.close();
