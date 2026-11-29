import { defineConfig } from 'vite';

// base relativa: el mismo dist/ sirve en GitHub Pages y en local.
export default defineConfig({
  base: './',
  // hora de la compilación, visible junto a los fps: así se sabe si el móvil enseña la última versión o una guardada
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(5, 16).replace('T', ' ')) },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
