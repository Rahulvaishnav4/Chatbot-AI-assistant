import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// @ts-expect-error — plain JS server module (no type declarations by design)
import { handleHttp } from './server/router.mjs';

/* Mounts the hospital REST API (server/router.mjs) at /api during dev/preview,
   so `npm run dev` serves frontend + backend from one process with a
   persistent data/hospital-db.json. On Vercel, api/[...path].mjs does the same. */
const hospitalApi = () => ({
  name: 'hospital-api',
  configureServer(server: { middlewares: { use: (p: string, h: (req: unknown, res: unknown, next: (e?: unknown) => void) => void) => void } }) {
    server.middlewares.use('/api', (req, res, next) => { void handleHttp(req, res).catch(next); });
  },
  configurePreviewServer(server: { middlewares: { use: (p: string, h: (req: unknown, res: unknown, next: (e?: unknown) => void) => void) => void } }) {
    server.middlewares.use('/api', (req, res, next) => { void handleHttp(req, res).catch(next); });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), hospitalApi()],
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
});
