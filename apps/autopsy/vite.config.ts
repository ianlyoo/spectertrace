import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Vite 8 transforms JSX with oxc. This is the equivalent of esbuild jsx 'automatic'.
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'es2022', outDir: 'dist', sourcemap: false, assetsInlineLimit: 0 },
});
