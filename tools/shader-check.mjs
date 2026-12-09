// Looks through every shader the page makes for a built-in function called with nothing
// but constants, such as `mix( 3.0, 40.0, 0.85 )`. Chrome works those out as it compiles;
// Firefox's compiler refuses some of them, and the material is then not drawn at all.
//
//   node tools/shader-check.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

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
  for (const [call, times] of calls) console.log(`  ${call}  ×${times}`);
  found += calls.size;
}
await browser.close();
await server.close();
process.exitCode = found ? 1 : 0;
