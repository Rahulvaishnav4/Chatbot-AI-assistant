// Vercel catch-all API function: every /api/* request lands here and is
// handled by the same router used by Vite dev middleware (server/router.mjs).
import { handleHttp } from '../server/router.mjs';

export default async function handler(req, res) {
  await handleHttp(req, res);
}
