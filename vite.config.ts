import { defineConfig } from 'vite';

// base relativa: el mismo dist/ sirve en GitHub Pages y en local.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
