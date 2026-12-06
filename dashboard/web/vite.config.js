import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built into dashboard/server/public, which the Express server serves.
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../server/public', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://localhost:4000' } },
});
