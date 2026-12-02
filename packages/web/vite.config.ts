import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 4310, strictPort: true },
  preview: { port: 4311, strictPort: true },
  // One bundle on purpose (no code splitting): the service worker caches a fixed file list.
  build: { chunkSizeWarningLimit: 1000 },
});
