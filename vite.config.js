import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const apiPort = Number(process.env.STUDIO_PORT || 4600);

export default defineConfig({
  root: 'web',
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./web/src', import.meta.url)),
      // Web parts of modules (modules/<name>/web/index.js), compiled into the UI.
      '@modules': fileURLToPath(new URL('./modules', import.meta.url)),
    },
  },
  server: {
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url))] },
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
  },
});
