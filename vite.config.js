import { defineConfig } from 'vite';

export default defineConfig({
  // main.js uses top-level await to load the CC0 model packs before the world
  // is built. Top-level await is ES2022.
  build: {
    target: 'es2022',
    // The three.js bundle is intentionally one chunk; the default warning is noise.
    chunkSizeWarningLimit: 1600,
  },
  server: {
    // Big binary asset folders (hundreds of MB of .glb/.fbx) make the Windows
    // file watcher throw EBUSY and kill the dev server. They are static files:
    // nothing needs hot-reloading them, so keep the watcher away entirely.
    watch: {
      ignored: [
        '**/public/assets/**',
        '**/pv-assets-src/**',
        '**/node_modules/**',
        '**/.git/**',
      ],
    },
  },
});
