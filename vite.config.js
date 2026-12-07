import { defineConfig } from 'vite';

export default defineConfig({
  // main.js uses top-level await to load the CC0 model packs before the world
  // is built. Top-level await is ES2022.
  build: { target: 'es2022' },
});
