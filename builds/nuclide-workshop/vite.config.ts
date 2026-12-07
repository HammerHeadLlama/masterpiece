import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: '../../docs/nuclide-workshop',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
