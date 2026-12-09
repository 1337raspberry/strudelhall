// Opens the page in real Chrome, waits for the opening screen to ask the visitor in,
// clicks through it and waits for the opening pattern to play, and says when it began, what was fetched from outside the page and when, and
// whether anything was fetched that src/patterns/opening-sounds.js does not list (the list
// and the pattern have then drifted apart).
//
//   node tools/opening-check.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { OPENING_SOUNDS } from '../src/patterns/opening-sounds.js';

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
const said = [];
page.on('console', (message) => message.type() === 'error' && said.push(message.text().slice(0, 300)));
page.on('pageerror', (error) => said.push(`thrown: ${error.message}`));
const began = Date.now();
const since = () => ((Date.now() - began) / 1000).toFixed(1).padStart(5);
// Each outside address: when it was first asked for, how often, and whether the cache answered.
const outside = new Map();
let shaker = null;
page.on('request', (request) => {
  const url = request.url();
  if (/shaker-small/.test(url)) shaker ??= since();
  if (/localhost|^data:|^blob:/.test(url)) return;
  const entry = outside.get(url) ?? { first: since(), times: 0, cached: 0 };
  entry.times++;
  outside.set(url, entry);
});
// Chrome itself says which requests its cache answered.
const chrome = await page.context().newCDPSession(page);
await chrome.send('Network.enable');
const asked = new Map();
chrome.on('Network.requestWillBeSent', ({ requestId, request }) => asked.set(requestId, request.url));
chrome.on('Network.responseReceived', ({ requestId, response }) => { const entry = outside.get(asked.get(requestId)); if (entry && (response.fromDiskCache || response.fromPrefetchCache)) entry.cached++; });
await page.goto(`${server.resolvedUrls.local[0]}?density=0.5`);
await page.waitForFunction(() => window.hall?.frames() > 0, null, { timeout: 60000 });
console.log(`${since()}s first frame`);
await page.screenshot({ path: 'shots/intro-loading.png' });
await page.waitForSelector('#intro.ready', { timeout: 90000 });
console.log(`${since()}s asked in: "${await page.textContent('#intro .state')}"`);
await page.waitForTimeout(400);
await page.screenshot({ path: 'shots/intro-ready.png' });
await page.click('#intro');
console.log(`${since()}s clicked`);
console.log(`       cords before the music: highest ${await page.evaluate(() => +Math.max(...window.hall.sound.history.data).toFixed(4))}, source ${await page.evaluate(() => window.hall.sound.kind)}`);
await page.waitForFunction(() => window.hall.editor?.strudel?.playing, null, { timeout: 90000 });
console.log(`${since()}s pattern playing`);
await page.waitForTimeout(6000);
const listed = new Set(OPENING_SOUNDS);
for (const [url, entry] of outside) console.log(`${entry.first}s ×${entry.times}${listed.has(url) ? '' : '  NOT LISTED'}  ${url.split('/').slice(-2).join('/')}`);
const unlisted = [...outside.keys()].filter((url) => !listed.has(url));
const unused = [...listed].filter((url) => !outside.has(url));
console.log(`asked for again by Strudel and answered from the cache: ${[...outside.values()].filter((entry) => entry.times > 1 && entry.cached > 0).length} of ${outside.size}`);
console.log(`shaker from the page: ${shaker === null ? 'never asked for' : `${shaker}s`}`);
console.log(unlisted.length ? `fetched but not listed: ${unlisted.length}` : 'nothing fetched that is not listed');
if (unused.length) console.log('listed but never fetched:', unused.join(', '));
const level = await page.evaluate(() => { const { sound } = window.hall; return +Math.max(...sound.history.data.subarray(0, sound.history.width)).toFixed(3); });
console.log(`live row peak: ${level}`);
console.log(said.join('\n') || 'no errors');
await browser.close();
await server.close();
