import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyActiveUser } from '../_auth.js';
import { getTickets } from '../_store.js';

// En Vercel esta ruta se reescribe a /api/webhooks/zabbix (ver vercel.json); se mantiene por compatibilidad.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  const user = await verifyActiveUser(req.headers.authorization as string | undefined);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Se requiere autenticación.' });
  }
  const all = await getTickets();
  const tickets =
    user.rol === 'ADMIN' || user.rol === 'TECNICO'
      ? all
      : all.filter((t) => t.origen === 'AUTOMATICO' || t.reporterUserId === user.id);
  return res.status(200).json({ success: true, count: tickets.length, tickets });
}
