// Looks through every shader the page makes for a built-in function called with nothing
// but constants, such as `mix( 3.0, 40.0, 0.85 )`. Chrome works those out as it compiles;
// Firefox's compiler refuses some of them, and the material is then not drawn at all.
//
//   node tools/shader-check.mjs
//
// Exits 1 if it finds a call that is not in TAKEN, so that it can stand in `npm run check`.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Calls on constants alone that Firefox has been seen to compile, written as the shaders
// write them. Add one here only after checking it in Firefox by hand.
const TAKEN = new Set(['max( 1.0, 0.045 )']);

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
await page.addInitScript(() => {
  window.shaders = [];
  const make = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (described) { window.shaders.push(described.code); return make.call(this, described); };
});
let found = 0;
// With the bounce pass on as well, which makes shaders of its own.
for (const query of ['density=0.5&intro=0&opening=0', 'density=0.5&intro=0&opening=0&bounce=1']) {
  await page.goto(`${server.resolvedUrls.local[0]}?${query}`);
  await page.waitForFunction(() => window.hall?.frames() > 40, null, { timeout: 60000 });
  const shaders = await page.evaluate(() => window.shaders);
  const calls = new Map();
  for (const code of shaders) {
    for (const [call] of code.matchAll(/\b(?!vec[234]|mat[234]x[234]|f32|i32|u32|array|location|binding|group|builtin|diagnostic|align|size)[a-zA-Z_][a-zA-Z0-9_]*\(\s*-?[0-9][-0-9.e,\s]*\)/g)) calls.set(call, (calls.get(call) ?? 0) + 1);
  }
  console.log(`${query}: ${shaders.length} shaders, ${calls.size} calls on constants alone`);
  for (const [call, times] of calls) {
    const taken = TAKEN.has(call);
    console.log(`  ${call}  ×${times}${taken ? '  (Firefox takes it)' : ''}`);
    if (!taken) found += 1;
  }
}
await browser.close();
await server.close();
process.exitCode = found ? 1 : 0;
