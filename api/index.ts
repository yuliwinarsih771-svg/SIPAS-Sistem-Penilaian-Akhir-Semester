import express, { type Request, type Response } from 'express';
import { createApiApp } from './_app.js';

let cachedApp: express.Express | null = null;
let initError: string | null = null;

try {
  cachedApp = createApiApp();
} catch (err) {
  initError = err instanceof Error ? err.message : 'Gagal menginisialisasi server API.';
}

const handler = express();
handler.use((req: Request, res: Response, next) => {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = '/api' + (req.url.startsWith('/') ? req.url : `/${req.url}`);
  }
  if (cachedApp) {
    return cachedApp(req, res, next);
  }
  res.status(500).json({ error: initError || 'Server API gagal diinisialisasi.' });
});

export default handler;
