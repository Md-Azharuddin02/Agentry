import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { createMockApi } from './mock/api.ts';
import { sampleDataInBuild } from './mock/inBuild.ts';

/** Serves sample data at /api during `pnpm dev`. Staging builds use mock/browser.ts instead. */
function mockApi(): Plugin {
  return {
    name: 'agentry-mock-api',
    apply: 'serve',
    configureServer(server) {
      const handle = createMockApi();
      server.config.logger.info('Sample API on. Sign in as priya@northwind.example with any password.');
      server.middlewares.use('/api', async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        // Long enough to see loading states.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const json = raw && req.headers['content-type'] === 'application/json' ? JSON.parse(raw) : undefined;
        const { status, body } = handle(req.method ?? 'GET', req.url ?? '/', json);
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // No VITE_ prefix on purpose: these are for the dev server only, never bundled.
  const { API_ORIGIN = 'http://localhost:4000', MOCK_API } = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), MOCK_API !== 'off' && mockApi()],
    define: { __SAMPLE_DATA__: command === 'build' && sampleDataInBuild(process.env) },
    // Same paths the Cloudflare Pages Function proxies in production.
    server: { port: 5173, proxy: { '/api': API_ORIGIN, '/hooks': API_ORIGIN } },
  };
});
