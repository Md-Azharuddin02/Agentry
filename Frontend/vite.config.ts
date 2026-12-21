import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // API_ORIGIN has no VITE_ prefix on purpose: it's for the dev proxy only, never bundled.
  const { API_ORIGIN = 'http://localhost:4000' } = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    // Same paths the Cloudflare Pages Function proxies in production.
    server: { port: 5173, proxy: { '/api': API_ORIGIN, '/hooks': API_ORIGIN } },
  };
});
