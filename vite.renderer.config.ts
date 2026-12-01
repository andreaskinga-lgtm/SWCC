import { defineConfig, mergeConfig } from 'vite';
import type { ViteDevServer } from 'vite';
import applicationConfig from './vite.config.js';

export default defineConfig(environment => mergeConfig(applicationConfig(environment), {
  root: '.',
  server: { port: 5186 },
  plugins: [{
    name: 'renderer-test-pdf-assets',
    enforce: 'pre',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, _response, next) => {
        if (request.url?.startsWith('/src/pdf-assets/')) request.url = request.url.slice('/src'.length);
        next();
      });
    },
  }],
}));
