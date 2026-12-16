import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.VITE_BACKEND_URL || 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // The UI must not be embeddable by other websites (clickjacking)
    headers: {
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'"
    },
    proxy: {
      '/api': {
        target: backend,
        changeOrigin: true
      },
      '/socket.io': {
        target: backend,
        changeOrigin: true,
        ws: true
      }
    }
  }
});
