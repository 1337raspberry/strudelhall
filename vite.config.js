import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  server: { port: 8141, strictPort: true },
  preview: { port: 8142, strictPort: true },
});
