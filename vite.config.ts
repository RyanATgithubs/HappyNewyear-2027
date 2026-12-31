import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';

export default defineConfig({
  base: './',
  plugins: [wasm()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 3500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('threejs-tree-gen')) return 'treegen';
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/postprocessing')) return 'postfx';
          if (id.includes('@dimforge/rapier3d')) return 'rapier';
          return undefined;
        },
      },
    },
  },
  worker: {
    format: 'es',
    plugins: () => [wasm()],
  },
});
