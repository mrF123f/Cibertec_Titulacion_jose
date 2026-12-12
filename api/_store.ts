import fs from 'fs';
import path from 'path';

/**
 * Almacenamiento compartido de NetAula.
 *
 * - Si existen las variables de Upstash Redis / Vercel KV (KV_REST_API_URL + KV_REST_API_TOKEN
 *   o UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN), los datos se guardan ahí y TODAS las
 *   funciones serverless ven los mismos tickets.
 * - Si no existen, se usa /tmp como antes (cada instancia tiene su propia copia temporal).
 */

const REDIS_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
const REDIS_TOKEN = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const KEY_PREFIX = 'edudesk:';

export const STORE_BACKEND: 'redis' | 'tmp' = REDIS_URL && REDIS_TOKEN ? 'redis' : 'tmp';

async function redis(command: (string | number)[]): Promise<any> {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const data = (await res.json()) as { result?: any; error?: string };
  if (data.error) throw new Error(`Redis: ${data.error}`);
  return data.result;
}

function tmpFile(key: string): string {
  return path.join('/tmp', `edudesk_store_${key.replace(/[^a-z0-9_-]/gi, '_')}.json`);
}

export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    if (STORE_BACKEND === 'redis') {
      const raw = await redis(['GET', KEY_PREFIX + key]);
      return raw ? (JSON.parse(raw) as T) : fallback;
    }
    const file = tmpFile(key);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch (err) {
    console.warn(`[Store] Error leyendo ${key}:`, err);
  }
  return fallback;
}

export async function writeJson(key: string, value: unknown, ttlMs?: number): Promise<void> {
  const raw = JSON.stringify(value);
  if (STORE_BACKEND === 'redis') {
    // Con ttlMs la clave se borra sola (contadores de intentos): Redis no se llena de basura
    await redis(ttlMs ? ['SET', KEY_PREFIX + key, raw, 'PX', Math.max(1000, Math.round(ttlMs))] : ['SET', KEY_PREFIX + key, raw]);
    return;
  }
  fs.writeFileSync(tmpFile(key), raw, 'utf-8');
}

// Cola en memoria para serializar escrituras dentro de la misma instancia
const localQueues = new Map<string, Promise<unknown>>();

/**
 * Lee, modifica y guarda una clave sin pisar escrituras concurrentes.
 * Con Redis usa un candado SET NX de 5 s; sin Redis, una cola por instancia.
 */
export async function mutateJson<T, R>(
  key: string,
  fallback: T,
  fn: (current: T) => { next: T; result: R } | Promise<{ next: T; result: R }>,
  ttlMs?: number
): Promise<R> {
  const run = async (): Promise<R> => {
    const lockKey = `${KEY_PREFIX}lock:${key}`;
    const lockId = `${Date.now()}-${Math.random()}`;
    let locked = STORE_BACKEND !== 'redis';
    for (let i = 0; !locked && i < 40; i++) {
      locked = (await redis(['SET', lockKey, lockId, 'NX', 'PX', 5000])) === 'OK';
      if (!locked) await new Promise((r) => setTimeout(r, 100));
    }
    if (!locked) {
      // Antes se escribía igual sin candado y se podían perder tickets o cuentas
      throw new Error(`[Store] No se pudo obtener el candado de ${key}`);
    }
    try {
      const current = await readJson<T>(key, fallback);
      const { next, result } = await fn(current);
      await writeJson(key, next, ttlMs);
      return result;
    } finally {
      if (STORE_BACKEND === 'redis' && locked) {
        try {
          const owner = await redis(['GET', lockKey]);
          if (owner === lockId) await redis(['DEL', lockKey]);
        } catch {}
      }
    }
  };
  const prev = localQueues.get(key) || Promise.resolve();
  const p = prev.then(run, run);
  localQueues.set(
    key,
    p.catch(() => undefined)
  );
  return p;
}

// ---------------- Tickets ----------------

export const TICKETS_KEY = 'tickets';
const MAX_OPEN = 500;
const MAX_CLOSED = 150;

/** Conserva todos los tickets activos y solo los cerrados más recientes. */
export function applyRetention(tickets: any[]): any[] {
  const open: any[] = [];
  const closed: any[] = [];
  for (const t of tickets) {
    (t?.status === 'resolved' || t?.status === 'closed' ? closed : open).push(t);
  }
  const keep = new Set([...open.slice(0, MAX_OPEN), ...closed.slice(0, MAX_CLOSED)]);
  return tickets.filter((t) => keep.has(t));
}

// Código correlativo TK-AAAA-NNNN, compartido por tickets automáticos y manuales
export function nextTicketCode(current: any[]): string {
  const year = new Date().getFullYear();
  const prefix = `TK-${year}-`;
  const max = current.reduce((acc, t) => {
    const code = String(t?.code || '');
    if (!code.startsWith(prefix)) return acc;
    const n = Number(code.slice(prefix.length));
    return Number.isFinite(n) && n > acc ? n : acc;
  }, 8100); // 8001-80xx quedan para los tickets demo de mockData
  return `${prefix}${max + 1}`;
}

export async function getTickets(): Promise<any[]> {
  const list = await readJson<any[]>(TICKETS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function mutateTickets<R>(fn: (tickets: any[]) => R | Promise<R>): Promise<R> {
  return mutateJson<any[], R>(TICKETS_KEY, [], async (current) => {
    const tickets = Array.isArray(current) ? current : [];
    const result = await fn(tickets);
    return { next: applyRetention(tickets), result };
  });
}

// ---------------- Límite de intentos ----------------

/**
 * Cuenta eventos por clave en una ventana de tiempo.
 * Devuelve true si la clave ya superó el máximo.
 */
export async function isRateLimited(bucket: string, max: number, windowMs: number): Promise<boolean> {
  const list = await readJson<number[]>(`rl:${bucket}`, []);
  const now = Date.now();
  return list.filter((ts) => now - ts < windowMs).length >= max;
}

export async function registerHit(bucket: string, windowMs: number): Promise<void> {
  const now = Date.now();
  await mutateJson<number[], void>(
    `rl:${bucket}`,
    [],
    (list) => ({
      next: [...(Array.isArray(list) ? list : []).filter((ts) => now - ts < windowMs), now].slice(-200),
      result: undefined,
    }),
    windowMs
  );
}

export async function clearHits(bucket: string): Promise<void> {
  await writeJson(`rl:${bucket}`, [], 1000);
}

/** Registra el intento y responde si ya se pasó del máximo (atajo de isRateLimited + registerHit). */
export async function hitAndCheck(bucket: string, max: number, windowMs: number): Promise<boolean> {
  if (await isRateLimited(bucket, max, windowMs)) return true;
  await registerHit(bucket, windowMs);
  return false;
}
