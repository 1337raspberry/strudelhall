// Opens the pattern editor in real Chrome, plays what it holds and says whether the sound
// reached the hall: the cords, the horns and the notes lit in the editor.
//
//   node tools/pattern-check.mjs                 the pattern the editor opens with
//   node tools/pattern-check.mjs some-pattern.js  a pattern from a file
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 });
const said = [];
page.on('console', (message) => ['error', 'warning'].includes(message.type()) && said.push(`${message.type()}: ${message.text().slice(0, 300)}`));
page.on('pageerror', (error) => said.push(`thrown: ${error.message}`));
const given = process.argv[2];
if (given) await page.addInitScript((code) => localStorage.setItem('pulsr-hall.pattern.2', code), readFileSync(given, 'utf8'));
// Sounds fetched as they are first played.
const fetched = new Set();
page.on('response', (response) => /soundfont|webaudiofont/i.test(response.url()) && fetched.add(`${response.status()} ${response.url().split('/').pop()}`));
await page.goto(`${server.resolvedUrls.local[0]}?density=0.5&opening=0&intro=0`);
await page.waitForFunction(() => window.hall?.frames() > 30, null, { timeout: 60000 });
await page.click('#patterns');
try { await page.waitForSelector('#editor .cm-content', { timeout: 25000 }); } catch { console.log('no editor:', await page.textContent('#editor header span'), '\n', said.join('\n')); await browser.close(); await server.close(); process.exit(1); }
console.log('editor up:', (await page.textContent('#editor header span')));
const state = async (label) => console.log(label.padEnd(16), JSON.stringify(await page.evaluate(() => {
  const { sound, space } = window.hall;
  const live = sound.history.data.subarray(0, sound.history.width);
  return {
    kind: sound.kind, says: document.querySelector('#editor header span').textContent,
    liveRowPeak: +Math.max(...live).toFixed(3),
    lit: document.querySelectorAll('#editor .cm-content [style*="outline"]').length,
    horns: !!space.nodes,
  };
})));
await page.evaluate(() => {
  // Listens at the way into the hall's sound, where a pattern should arrive.
  const { space, sound } = window.hall;
  window.tap = () => { const n = space.nodes; if (!n || window.ear) return; window.ear = new AnalyserNode(n.context, { fftSize: 2048 }); n.inlet.connect(window.ear); };
});
await page.click('#editor header button >> nth=0');
await page.waitForTimeout(6000);
await state('after play');
const level = async () => page.evaluate(() => { window.tap(); if (!window.ear) return null; const w = new Float32Array(2048); window.ear.getFloatTimeDomainData(w); return +Math.sqrt(w.reduce((s, v) => s + v * v, 0) / w.length).toFixed(4); });
await level(); await page.waitForTimeout(700);
console.log('level into the hall:', await level());
await page.screenshot({ path: 'shots/pattern.png' });
await page.click('#editor header button >> nth=1');
await page.waitForTimeout(2500);
await state('after stop');
console.log('level into the hall:', await level());
console.log('fetched:', [...fetched].join(', ') || 'nothing');
console.log(said.join('\n') || 'no errors');
await browser.close();
await server.close();
