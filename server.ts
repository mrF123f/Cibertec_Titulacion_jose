import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import authHandler from './api/auth.js';
import zabbixHandler from './api/webhooks/zabbix.js';
import manageTicketsHandler from './api/tickets/manage.js';

/**
 * Servidor propio de NetAula (desarrollo local o servidor/VM del colegio).
 *
 * Usa EXACTAMENTE las mismas funciones que Vercel (carpeta api/). Antes este archivo tenía
 * ~1 400 líneas con una copia distinta de la lógica: sin límite de intentos de login, con
 * /api/tickets/recent y /api/export/powerbi abiertos sin sesión, y copiando tickets cada 2 s
 * desde la web pública del proyecto. Ahora hay una sola lógica y una sola regla de permisos.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
// Detrás de un proxy (Nginx) toma la IP real del cliente para el límite de intentos
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', true);

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));
app.use(express.text({ type: ['text/plain', 'application/octet-stream'], limit: '256kb' }));

type Handler = (req: any, res: any) => unknown;

/** Adapta una función de Vercel a Express, agregando los parámetros que pone vercel.json. */
function route(handler: Handler, extraQuery: Record<string, string> = {}) {
  return async (req: Request, res: Response) => {
    const query: Record<string, unknown> = { ...(req.query as Record<string, unknown>), ...extraQuery };
    if (req.params?.id) query.id = req.params.id;
    Object.defineProperty(req, 'query', { value: query, writable: true, configurable: true });
    try {
      await handler(req, res);
    } catch (err) {
      console.error('[Server] Error en', req.method, req.path, err);
      if (!res.headersSent) res.status(500).json({ success: false, error: 'Error interno del servidor.' });
    }
  };
}

// ---------- Autenticación y cuentas (api/auth.ts) ----------
for (const action of ['status', 'bootstrap', 'login', 'register', 'me', 'heartbeat', 'logout']) {
  app.all(`/api/auth/${action}`, route(authHandler, { action }));
}
app.all('/api/auth/users/:id', route(authHandler, { action: 'users' }));
app.all('/api/auth/users', route(authHandler, { action: 'users' }));
app.all('/api/auth', route(authHandler));
app.all('/api/technicians', route(authHandler, { action: 'technicians' }));

// ---------- Monitoreo, hosts y alertas Zabbix (api/webhooks/zabbix.ts) ----------
app.all('/api/monitoring-rules', route(zabbixHandler, { action: 'rules' }));
app.all('/api/hosts', route(zabbixHandler, { action: 'hosts' }));
app.all('/api/tickets/:id/acknowledge', route(zabbixHandler, { action: 'acknowledge' }));
app.all('/api/tickets/:id/assign', route(zabbixHandler, { action: 'assign' }));
app.all(['/api/webhooks/zabbix', '/api/webhooks/zabbix/', '/api/tickets/recent'], route(zabbixHandler));
app.all('/api/export/powerbi', route(zabbixHandler, { format: 'powerbi' }));

// ---------- Tickets manuales (api/tickets/manage.ts) ----------
app.all('/api/tickets/:id', route(manageTicketsHandler));
app.all('/api/tickets', route(manageTicketsHandler));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

// Cualquier otra ruta /api/* no existe (evita que el SPA responda HTML a una API mal escrita)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ success: false, error: 'Ruta de API no encontrada.' });
});

async function setupServer() {
  const isProduction = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');

  if (isProduction && fs.existsSync(distPath)) {
    console.log('[Server] Modo producción: sirviendo dist/');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    console.log('[Server] Modo desarrollo con Vite');
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NetAula activo en http://0.0.0.0:${PORT}`);
    console.log(`Webhook de Zabbix (POST): http://0.0.0.0:${PORT}/api/webhooks/zabbix`);
    if (!process.env.ZABBIX_WEBHOOK_SECRET) {
      console.warn('AVISO: configure ZABBIX_WEBHOOK_SECRET para que solo Zabbix pueda crear alertas.');
    }
  });
}

setupServer();
