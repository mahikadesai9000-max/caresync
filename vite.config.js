import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// The API (auth, realtime SSE, patient data) now lives in ./server (deployed to Render).
// For local development run `npm run server` in another terminal; /api is proxied to it.
export default defineConfig(() => {
  const isHttps = process.argv.includes('--https') || process.env.VITE_HTTPS === 'true';
  return {
    plugins: [react(), isHttps ? basicSsl() : null].filter(Boolean),
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': { target: 'http://localhost:8787', changeOrigin: true }
      }
    }
  };
});
