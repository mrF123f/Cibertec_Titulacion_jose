import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { mutateJson, readJson, STORE_BACKEND } from './_store.js';

/**
 * Cuentas y sesiones de NetAula.
 *
 * NetAula es SOLO para docentes y personal de TI (ADMIN / TECNICO). No existen cuentas de alumno.
 *
 * Las cuentas creadas desde la web (por el administrador o por autorregistro de docentes) se guardan
 * en el almacenamiento compartido (_store.ts): Redis si está configurado, /tmp si no. Antes se
 * guardaban siempre en /tmp, así que en Vercel una cuenta creada podía "desaparecer" al cambiar de
 * instancia.
 */

export type UserRole = 'DOCENTE' | 'TECNICO' | 'ADMIN';
export const VALID_ROLES: UserRole[] = ['ADMIN', 'TECNICO', 'DOCENTE'];

export function isValidRole(rol: unknown): rol is UserRole {
  return VALID_ROLES.includes(String(rol || '').toUpperCase() as UserRole);
}

export interface PublicUser {
  id: string;
  nombre: string;
  email: string;
  rol: UserRole;
  rolLabel: string;
  institucionSede: string;
  ugel: string;
  departamento: string;
  cargo: string;
  telefono?: string;
  activo?: boolean;
  /** Docente que se registró solo y espera la aprobación del administrador. */
  pendienteAprobacion?: boolean;
  conectado?: boolean;
  lastSeenAt?: string;
}

interface StoredAccount extends PublicUser {
  username: string;
  salt: string;
  passwordHash: string;
}

type AuthResult = { success: boolean; status?: number; error?: string; user?: PublicUser; token?: string; pending?: boolean };

export const MIN_PASSWORD = 8;
const ACCOUNTS_KEY = 'accounts';
const PRESENCE_KEY = 'presence';
const LEGACY_BOOTSTRAP_FILE = path.join('/tmp', 'edudesk_bootstrap_auth.json');
const SESSION_KEY_FILE = path.join('/tmp', 'edudesk_session_secret.key');
const PRESENCE_TTL_MS = 60 * 1000;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

let cachedSessionSecret: string | null = null;

function isPlaceholder(val?: string): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return !trimmed || (trimmed.startsWith('<') && trimmed.endsWith('>'));
}

function resolveSessionSecret(): string {
  if (cachedSessionSecret) return cachedSessionSecret;

  const explicit = process.env.AUTH_SESSION_SECRET?.trim();
  if (explicit && !isPlaceholder(explicit)) {
    cachedSessionSecret = explicit;
    return cachedSessionSecret;
  }

  // Secreto derivado de variables privadas que son iguales en todas las funciones serverless
  const envMaterial = [
    process.env.AUTH_USERS_JSON,
    process.env.AUTH_ADMIN_PASSWORD,
    process.env.AUTH_TECNICO_PASSWORD,
    process.env.AUTH_DOCENTE_PASSWORD,
    process.env.KV_REST_API_TOKEN,
    process.env.UPSTASH_REDIS_REST_TOKEN,
  ]
    .filter((v) => v && !isPlaceholder(v))
    .join('|');

  if (envMaterial) {
    cachedSessionSecret = crypto.createHmac('sha256', 'edudesk-session-kdf-v1').update(envMaterial).digest('hex');
    return cachedSessionSecret;
  }

  if (process.env.VERCEL) {
    console.error('[Auth] Configure AUTH_SESSION_SECRET en Vercel: sin él la sesión usa identificadores no secretos.');
    const fallback = [process.env.VERCEL_PROJECT_ID, process.env.VERCEL_DEPLOYMENT_ID, process.env.VERCEL_URL]
      .filter(Boolean)
      .join('|');
    if (fallback) {
      cachedSessionSecret = crypto.createHmac('sha256', 'edudesk-session-kdf-v1').update(fallback).digest('hex');
      return cachedSessionSecret;
    }
  }

  // Servidor propio (VM del colegio): secreto aleatorio guardado en /tmp
  try {
    if (fs.existsSync(SESSION_KEY_FILE)) {
      const existing = fs.readFileSync(SESSION_KEY_FILE, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return cachedSessionSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_KEY_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedSessionSecret = generated;
    return cachedSessionSecret;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

/** true si el servidor usa un secreto de sesión débil (solo identificadores públicos de Vercel). */
export function sessionSecretIsWeak(): boolean {
  const explicit = process.env.AUTH_SESSION_SECRET?.trim();
  if (explicit && !isPlaceholder(explicit)) return false;
  const hasPrivateMaterial = [
    process.env.AUTH_USERS_JSON,
    process.env.AUTH_ADMIN_PASSWORD,
    process.env.KV_REST_API_TOKEN,
    process.env.UPSTASH_REDIS_REST_TOKEN,
  ].some((v) => v && !isPlaceholder(v));
  return !!process.env.VERCEL && !hasPrivateMaterial;
}

function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

// Hash ficticio para que "usuario inexistente" tarde lo mismo que "clave incorrecta"
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
const DUMMY_HASH = crypto.scryptSync('netaula-dummy', DUMMY_SALT, 64).toString('hex');

function formatLimaTimestamp(): string {
  const formatter = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} (GMT-5)`;
}

// ---------------- Presencia (conectado / última vez) ----------------

type PresenceMap = Record<string, { ts: number; formatted: string }>;

async function loadPresenceMap(): Promise<PresenceMap> {
  const map = await readJson<PresenceMap>(PRESENCE_KEY, {});
  return map && typeof map === 'object' ? map : {};
}

export async function recordUserHeartbeat(user: { id: string }): Promise<{ conectado: boolean; lastSeenAt: string }> {
  const formatted = formatLimaTimestamp();
  const entry = { ts: Date.now(), formatted };
  try {
    await mutateJson<PresenceMap, void>(PRESENCE_KEY, {}, (map) => {
      const next: PresenceMap = {};
      // Se descartan registros de más de 7 días para que el mapa no crezca sin límite
      for (const [k, v] of Object.entries(map || {})) {
        if (v && Date.now() - v.ts < 7 * 24 * 3600 * 1000) next[k] = v;
      }
      next[user.id] = entry;
      return { next, result: undefined };
    });
  } catch (err) {
    console.warn('[Auth] No se pudo registrar la presencia:', err);
  }
  return { conectado: true, lastSeenAt: formatted };
}

export async function clearUserPresence(user: { id: string }): Promise<void> {
  try {
    await mutateJson<PresenceMap, void>(PRESENCE_KEY, {}, (map) => {
      const next = { ...(map || {}) };
      delete next[user.id];
      return { next, result: undefined };
    });
  } catch {}
}

function presenceFor(map: PresenceMap, acc: { id: string }): { conectado: boolean; lastSeenAt?: string } {
  const rec = map[acc.id];
  if (!rec) return { conectado: false };
  return { conectado: Date.now() - rec.ts <= PRESENCE_TTL_MS, lastSeenAt: rec.formatted };
}

// ---------------- Cuentas ----------------

function defaultRoleMeta(rol: UserRole) {
  switch (rol) {
    case 'ADMIN':
      return {
        rolLabel: 'Administrador / Coordinador NOC',
        institucionSede: 'Mesa de Ayuda TI - Sede Central',
        departamento: 'Coordinación de Redes y Mesa de Ayuda',
        cargo: 'Coordinador / Administrador de Red',
      };
    case 'TECNICO':
      return {
        rolLabel: 'Especialista de Soporte Técnico TI',
        institucionSede: 'Mesa de Ayuda TI - Soporte',
        departamento: 'Soporte Técnico e Infraestructura',
        cargo: 'Técnico Especialista TI',
      };
    case 'DOCENTE':
    default:
      return {
        rolLabel: 'Docente (Usuario General)',
        institucionSede: 'Institución Educativa - AIP',
        departamento: 'Área Académica / AIP',
        cargo: 'Docente de Aula',
      };
  }
}

// Las cuentas de variables de entorno se calculan una sola vez por instancia:
// antes se volvía a ejecutar scrypt (lento a propósito) en CADA petición.
let envAccountsCache: StoredAccount[] | null = null;

function loadEnvAccounts(): StoredAccount[] {
  if (envAccountsCache) return envAccountsCache;
  const accounts: StoredAccount[] = [];

  // 1. Arreglo JSON en AUTH_USERS_JSON
  const rawJson = process.env.AUTH_USERS_JSON;
  if (rawJson && !isPlaceholder(rawJson)) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: any, idx: number) => {
          const username = String(item?.username || item?.user || '').trim();
          const email = String(item?.email || `${username}@netaula.edu.pe`).trim();
          const password = String(item?.password || '');
          const rolRaw = String(item?.rol || '').toUpperCase();
          // Un rol desconocido (o el antiguo ALUMNO) ya no se convierte en TECNICO: se ignora la cuenta
          if (!isValidRole(rolRaw)) {
            console.warn(`[Auth] AUTH_USERS_JSON: cuenta "${username}" ignorada por rol inválido (${rolRaw || 'vacío'}).`);
            return;
          }
          const rol = rolRaw as UserRole;
          if (!isPlaceholder(username) && !isPlaceholder(password)) {
            const { salt, hash } = hashPassword(password);
            const meta = defaultRoleMeta(rol);
            accounts.push({
              id: item?.id || `env-usr-${idx + 1}`,
              username,
              email,
              nombre: String(item?.nombre || username),
              rol,
              rolLabel: item?.rolLabel || meta.rolLabel,
              institucionSede: item?.institucionSede || meta.institucionSede,
              ugel: 'Mesa de Ayuda',
              departamento: item?.departamento || meta.departamento,
              cargo: item?.cargo || meta.cargo,
              telefono: item?.telefono ? String(item.telefono).trim() : undefined,
              activo: item?.activo !== false,
              salt,
              passwordHash: hash,
            });
          }
        });
      }
    } catch (err) {
      console.warn('[Auth] Error leyendo AUTH_USERS_JSON:', err);
    }
  }

  // 2. Variables individuales AUTH_<ROL>_USER / AUTH_<ROL>_PASSWORD
  for (const role of VALID_ROLES) {
    const u = process.env[`AUTH_${role}_USER`];
    const p = process.env[`AUTH_${role}_PASSWORD`];
    if (isPlaceholder(u) || isPlaceholder(p)) continue;
    const username = String(u).trim();
    const emailEnv = process.env[`AUTH_${role}_EMAIL`];
    const nameEnv = process.env[`AUTH_${role}_NAME`];
    const phoneEnv = process.env[`AUTH_${role}_PHONE`];
    const email = !isPlaceholder(emailEnv)
      ? String(emailEnv).trim()
      : username.includes('@')
      ? username
      : `${username}@netaula.edu.pe`;
    const { salt, hash } = hashPassword(String(p));
    const meta = defaultRoleMeta(role);
    accounts.push({
      id: `env-${role.toLowerCase()}`,
      username,
      email,
      nombre: !isPlaceholder(nameEnv) ? String(nameEnv).trim() : username,
      rol: role,
      rolLabel: meta.rolLabel,
      institucionSede: meta.institucionSede,
      ugel: 'Mesa de Ayuda',
      departamento: meta.departamento,
      cargo: meta.cargo,
      telefono: !isPlaceholder(phoneEnv) ? String(phoneEnv).trim() : undefined,
      activo: true,
      salt,
      passwordHash: hash,
    });
  }

  envAccountsCache = accounts;
  return accounts;
}

/**
 * Cuentas de DEMOSTRACIÓN del prototipo (sustentación). Sus hashes están publicados en GitHub,
 * así que SOLO se usan mientras no exista un administrador configurado por variables de entorno.
 * En un colegio real basta con definir AUTH_ADMIN_USER / AUTH_ADMIN_PASSWORD (o AUTH_USERS_JSON)
 * y estas cuentas dejan de existir. También se pueden apagar con NETAULA_DEMO_ACCOUNTS=false.
 */
const DEMO_ACCOUNTS: StoredAccount[] = [
  {
    id: 'sys-admin-rfonseca',
    username: 'rfonseca',
    email: 'rfonseca@cibertec.edu.pe',
    nombre: 'Renzo Fonseca',
    rol: 'ADMIN',
    rolLabel: 'Administrador / Coordinador NOC',
    institucionSede: 'Mesa de Ayuda TI - Sede Central',
    ugel: 'Mesa de Ayuda',
    departamento: 'Coordinación de Redes y Mesa de Ayuda',
    cargo: 'Administrador de Red',
    activo: true,
    salt: 'c009d0661e557d957f6a10495f899113',
    passwordHash:
      '6c9d8a6c5ecc4b29b4bc08da2485b73932084927d881fbbf26014b9135c819957c7b74a683fb8f5c17f622cda205e77dd042d43de4e176ec437b1a7c36365da1',
  },
  {
    id: 'sys-tecnico-lgranados',
    username: 'lgranados',
    email: 'lgranados@cibertec.edu.pe',
    nombre: 'Leonardo Granados',
    rol: 'TECNICO',
    rolLabel: 'Especialista de Soporte Técnico TI',
    institucionSede: 'Mesa de Ayuda TI - Soporte',
    ugel: 'Mesa de Ayuda',
    departamento: 'Soporte Técnico e Infraestructura',
    cargo: 'Técnico Especialista TI',
    activo: true,
    salt: '6ab181a47af9096b8e4883fa751823f1',
    passwordHash:
      '03b25d4e3bb59a2ff28003391e37a04705e625d23a1ef20832215fdccb43ea58c9a32c51c9961acd6ea8dc4ad9003d43c73e0ed38911817397eb630421c7b753',
  },
];

function demoAccountsEnabled(envAccounts: StoredAccount[]): boolean {
  if (String(process.env.NETAULA_DEMO_ACCOUNTS || '').trim().toLowerCase() === 'false') return false;
  return !envAccounts.some((a) => a.rol === 'ADMIN');
}

function legacyTmpAccounts(): StoredAccount[] {
  try {
    if (fs.existsSync(LEGACY_BOOTSTRAP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEGACY_BOOTSTRAP_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

async function loadRuntimeAccounts(): Promise<StoredAccount[]> {
  const stored = await readJson<StoredAccount[] | null>(ACCOUNTS_KEY, null);
  if (Array.isArray(stored)) return stored;
  // Migración: cuentas creadas con la versión anterior (archivo en /tmp)
  return legacyTmpAccounts();
}

async function mutateRuntimeAccounts<R>(fn: (list: StoredAccount[]) => R): Promise<R> {
  const legacy = legacyTmpAccounts();
  return mutateJson<StoredAccount[] | null, R>(ACCOUNTS_KEY, null, (current) => {
    const list = Array.isArray(current) ? current : [...legacy];
    const result = fn(list);
    return { next: list, result };
  });
}

interface AccountSnapshot {
  accounts: StoredAccount[];
  configuredByEnv: boolean;
  protectedIds: Set<string>;
  demoMode: boolean;
}

async function getAllActiveAccounts(): Promise<AccountSnapshot> {
  const envAccounts = loadEnvAccounts();
  const demoMode = demoAccountsEnabled(envAccounts);
  const runtimeAccounts = await loadRuntimeAccounts();

  const baseAccounts: StoredAccount[] = [...envAccounts];
  const baseSeen = new Set(baseAccounts.flatMap((a) => [a.username.toLowerCase(), a.email.toLowerCase()]));
  if (demoMode) {
    for (const demo of DEMO_ACCOUNTS) {
      if (!baseSeen.has(demo.username.toLowerCase()) && !baseSeen.has(demo.email.toLowerCase())) {
        baseAccounts.push(demo);
        baseSeen.add(demo.username.toLowerCase());
        baseSeen.add(demo.email.toLowerCase());
      }
    }
  }
  const protectedIds = new Set(baseAccounts.map((a) => a.id));

  // Cambios guardados desde la web (datos, rol, suspensión, clave) sobre las cuentas base
  const runtimeById = new Map(runtimeAccounts.map((a) => [a.id, a]));
  const usedRuntimeIds = new Set<string>();
  const merged: StoredAccount[] = baseAccounts.map((baseAcc) => {
    const override = runtimeById.get(baseAcc.id);
    if (override) {
      usedRuntimeIds.add(override.id);
      return {
        ...baseAcc,
        ...override,
        // El usuario de acceso de una cuenta base no se cambia desde la web
        username: baseAcc.username,
        salt: override.salt || baseAcc.salt,
        passwordHash: override.passwordHash || baseAcc.passwordHash,
      };
    }
    return baseAcc;
  });

  const seen = new Set(merged.flatMap((a) => [a.username.toLowerCase(), a.email.toLowerCase()]));
  for (const acc of runtimeAccounts) {
    if (usedRuntimeIds.has(acc.id) || protectedIds.has(acc.id)) continue;
    // Las cuentas de demostración apagadas no deben "revivir" desde la copia guardada
    if (DEMO_ACCOUNTS.some((d) => d.id === acc.id)) continue;
    if (!seen.has(acc.username.toLowerCase()) && !seen.has(acc.email.toLowerCase())) {
      merged.push(acc);
      seen.add(acc.username.toLowerCase());
      seen.add(acc.email.toLowerCase());
    }
  }

  // Cuentas con roles que ya no existen (p. ej. ALUMNO de versiones anteriores) no pueden ingresar
  const accounts = merged.filter((a) => isValidRole(a.rol));
  return { accounts, configuredByEnv: envAccounts.length > 0, protectedIds, demoMode };
}

export async function getAuthStatus() {
  const { accounts, configuredByEnv, demoMode } = await getAllActiveAccounts();
  const hasAdmin = accounts.some((a) => a.rol === 'ADMIN' && a.activo !== false);
  return {
    needsSetup: !hasAdmin,
    hasAdmin,
    configuredByEnv,
    demoAccounts: demoMode,
    accountCount: accounts.length,
  };
}

/** Avisos de configuración para el administrador (no revela secretos). */
export function getSecurityWarnings(): string[] {
  const warnings: string[] = [];
  const envAccounts = loadEnvAccounts();
  if (demoAccountsEnabled(envAccounts)) {
    warnings.push(
      'Se están usando las cuentas de demostración (rfonseca / lgranados). En un colegio real configure AUTH_ADMIN_USER y AUTH_ADMIN_PASSWORD en Vercel.'
    );
  }
  if (!process.env.ZABBIX_WEBHOOK_SECRET?.trim()) {
    warnings.push(
      'El webhook de Zabbix no tiene clave (ZABBIX_WEBHOOK_SECRET). Cualquiera que conozca la URL podría crear alertas falsas.'
    );
  }
  if (sessionSecretIsWeak()) {
    warnings.push('Falta AUTH_SESSION_SECRET: las sesiones se firman con datos que no son secretos.');
  }
  if (STORE_BACKEND !== 'redis' && process.env.VERCEL) {
    warnings.push(
      'No hay base de datos compartida (Redis). Tickets y cuentas creadas desde la web pueden perderse cuando Vercel reinicia.'
    );
  }
  return warnings;
}

export async function listUsersForAdmin(): Promise<Array<PublicUser & { username: string; source: 'env' | 'runtime' }>> {
  const { accounts, protectedIds } = await getAllActiveAccounts();
  const presence = await loadPresenceMap();
  return accounts.map((a) => {
    const p = presenceFor(presence, a);
    return {
      ...toPublicUser(a),
      username: a.username,
      conectado: p.conectado,
      lastSeenAt: p.lastSeenAt,
      activo: a.activo !== false,
      source: protectedIds.has(a.id) ? 'env' : 'runtime',
    };
  });
}

function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120;
}

function validUsername(username: string): boolean {
  // Letras, números, punto, guion, guion bajo y @ (para usar el correo como usuario)
  return /^[a-zA-Z0-9._@-]{3,60}$/.test(username);
}

export async function createUserByAdmin(input: {
  username: string;
  nombre?: string;
  email?: string;
  telefono?: string;
  cargo?: string;
  rol: UserRole;
  password: string;
}): Promise<{ success: boolean; error?: string; user?: PublicUser & { username: string } }> {
  const username = String(input.username || '').trim();
  const password = String(input.password || '').trim();
  const rol = String(input.rol || '').toUpperCase();

  if (!validUsername(username)) {
    return { success: false, error: 'El usuario debe tener entre 3 y 60 caracteres (letras, números, punto, guion o @).' };
  }
  if (password.length < MIN_PASSWORD) {
    return { success: false, error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` };
  }
  if (!isValidRole(rol)) {
    return { success: false, error: 'Rol inválido. Debe ser ADMIN, TECNICO o DOCENTE.' };
  }

  const email =
    String(input.email || '').trim() || (username.includes('@') ? username : `${username}@netaula.edu.pe`);
  if (!validEmail(email)) {
    return { success: false, error: 'Ingrese un correo válido.' };
  }
  const nombre = String(input.nombre || '').trim().slice(0, 120) || username;
  const telefono = String(input.telefono || '').trim().slice(0, 30) || undefined;

  const { accounts } = await getAllActiveAccounts();
  const taken = accounts.some(
    (a) => a.username.toLowerCase() === username.toLowerCase() || a.email.toLowerCase() === email.toLowerCase()
  );
  if (taken) {
    return { success: false, error: 'Ya existe una cuenta registrada con ese usuario o correo.' };
  }

  const meta = defaultRoleMeta(rol);
  const { salt, hash } = hashPassword(password);
  const newAccount: StoredAccount = {
    id: `usr-${rol.toLowerCase()}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    username,
    email,
    nombre,
    rol,
    rolLabel: meta.rolLabel,
    institucionSede: meta.institucionSede,
    ugel: 'Mesa de Ayuda',
    departamento: meta.departamento,
    cargo: String(input.cargo || '').trim().slice(0, 80) || meta.cargo,
    telefono,
    activo: true,
    salt,
    passwordHash: hash,
  };

  await mutateRuntimeAccounts((list) => {
    list.push(newAccount);
  });

  return { success: true, user: { ...toPublicUser(newAccount), username: newAccount.username } };
}

export async function updateUserByAdmin(
  actorUserId: string,
  input: {
    id: string;
    nombre?: string;
    email?: string;
    telefono?: string;
    cargo?: string;
    rol?: UserRole;
    activo?: boolean;
    password?: string;
  }
): Promise<{ success: boolean; status?: number; error?: string; user?: PublicUser & { username: string } }> {
  const targetId = String(input.id || '').trim();
  if (!targetId) {
    return { success: false, status: 400, error: 'Debe indicar el ID de la cuenta a modificar.' };
  }

  const { accounts } = await getAllActiveAccounts();
  const existing = accounts.find((a) => a.id === targetId);
  if (!existing) {
    return { success: false, status: 404, error: 'Cuenta de usuario no encontrada.' };
  }

  const nextRol = input.rol ? String(input.rol).toUpperCase() : existing.rol;
  if (!isValidRole(nextRol)) {
    return { success: false, status: 400, error: 'Rol inválido. Debe ser ADMIN, TECNICO o DOCENTE.' };
  }

  const nextActivo = typeof input.activo === 'boolean' ? input.activo : existing.activo !== false;

  if (existing.id === actorUserId && nextRol !== 'ADMIN') {
    return { success: false, status: 400, error: 'No puede cambiar su propio rol de Administrador mientras mantiene la sesión activa.' };
  }
  if (existing.id === actorUserId && !nextActivo) {
    return { success: false, status: 400, error: 'No puede suspender su propia cuenta mientras mantiene la sesión activa.' };
  }
  // Nunca dejar el sistema sin un administrador activo
  const otherActiveAdmins = accounts.filter((a) => a.id !== existing.id && a.rol === 'ADMIN' && a.activo !== false);
  if (existing.rol === 'ADMIN' && (nextRol !== 'ADMIN' || !nextActivo) && otherActiveAdmins.length === 0) {
    return { success: false, status: 400, error: 'Debe quedar al menos un administrador activo.' };
  }

  const nextNombre = input.nombre !== undefined ? String(input.nombre).trim().slice(0, 120) : existing.nombre;
  if (nextNombre.length < 2) {
    return { success: false, status: 400, error: 'El nombre debe tener al menos 2 caracteres.' };
  }

  const nextEmail = input.email !== undefined ? String(input.email).trim() : existing.email;
  if (!validEmail(nextEmail)) {
    return { success: false, status: 400, error: 'Ingrese un correo institucional válido.' };
  }
  if (accounts.some((a) => a.id !== existing.id && a.email.toLowerCase() === nextEmail.toLowerCase())) {
    return { success: false, status: 409, error: 'Ese correo ya está en uso por otra cuenta.' };
  }

  let nextSalt = existing.salt;
  let nextHash = existing.passwordHash;
  if (input.password !== undefined && String(input.password).trim() !== '') {
    const cleanPass = String(input.password).trim();
    if (cleanPass.length < MIN_PASSWORD) {
      return { success: false, status: 400, error: `La nueva contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` };
    }
    const hashed = hashPassword(cleanPass);
    nextSalt = hashed.salt;
    nextHash = hashed.hash;
  }

  const meta = defaultRoleMeta(nextRol);
  const rolChanged = nextRol !== existing.rol;

  const updatedAccount: StoredAccount = {
    ...existing,
    nombre: nextNombre,
    email: nextEmail,
    rol: nextRol,
    rolLabel: rolChanged ? meta.rolLabel : existing.rolLabel,
    departamento: rolChanged ? meta.departamento : existing.departamento,
    cargo:
      input.cargo !== undefined && String(input.cargo).trim() !== ''
        ? String(input.cargo).trim().slice(0, 80)
        : rolChanged
        ? meta.cargo
        : existing.cargo,
    telefono: input.telefono !== undefined ? String(input.telefono).trim().slice(0, 30) || undefined : existing.telefono,
    activo: nextActivo,
    // Al activar una cuenta pendiente, el administrador la está aprobando
    pendienteAprobacion: nextActivo ? undefined : existing.pendienteAprobacion,
    salt: nextSalt,
    passwordHash: nextHash,
  };

  await mutateRuntimeAccounts((list) => {
    const idx = list.findIndex((a) => a.id === updatedAccount.id);
    if (idx !== -1) list[idx] = updatedAccount;
    else list.push(updatedAccount);
  });

  const presence = presenceFor(await loadPresenceMap(), updatedAccount);
  return {
    success: true,
    status: 200,
    user: { ...toPublicUser(updatedAccount), username: updatedAccount.username, ...presence },
  };
}

export async function deleteUserByAdmin(
  actorUserId: string,
  targetId: string
): Promise<{ success: boolean; status?: number; error?: string }> {
  const cleanTargetId = String(targetId || '').trim();
  if (!cleanTargetId) {
    return { success: false, status: 400, error: 'Debe indicar el ID de la cuenta.' };
  }
  if (cleanTargetId === actorUserId) {
    return { success: false, status: 400, error: 'No puede eliminar su propia cuenta activa.' };
  }
  const { protectedIds } = await getAllActiveAccounts();
  if (protectedIds.has(cleanTargetId)) {
    return {
      success: false,
      status: 400,
      error: 'Las cuentas institucionales principales no se eliminan desde aquí; puede suspenderla o editar sus datos.',
    };
  }

  const removed = await mutateRuntimeAccounts((list) => {
    const idx = list.findIndex((a) => a.id === cleanTargetId);
    if (idx === -1) return null;
    return list.splice(idx, 1)[0];
  });
  if (!removed) {
    return { success: false, status: 404, error: 'Cuenta no encontrada.' };
  }
  await clearUserPresence(removed);
  return { success: true, status: 200 };
}

export async function claimInitialAdmin(input: {
  username: string;
  nombre?: string;
  email?: string;
  password: string;
}): Promise<AuthResult> {
  const username = String(input.username || '').trim();
  const password = String(input.password || '').trim();
  if (!validUsername(username)) {
    return { success: false, error: 'El usuario debe tener entre 3 y 60 caracteres (letras, números, punto, guion o @).' };
  }
  if (password.length < MIN_PASSWORD) {
    return { success: false, error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` };
  }

  const email = String(input.email || '').trim() || (username.includes('@') ? username : `${username}@netaula.edu.pe`);
  const nombre = String(input.nombre || '').trim().slice(0, 120) || username;
  const meta = defaultRoleMeta('ADMIN');
  const { salt, hash } = hashPassword(password);
  const account: StoredAccount = {
    id: `boot-admin-${Date.now()}`,
    username,
    email,
    nombre,
    rol: 'ADMIN',
    rolLabel: meta.rolLabel,
    institucionSede: meta.institucionSede,
    ugel: 'Mesa de Ayuda',
    departamento: meta.departamento,
    cargo: meta.cargo,
    activo: true,
    salt,
    passwordHash: hash,
  };

  // Se vuelve a comprobar DENTRO del candado: dos personas no pueden reclamar el admin a la vez
  const envAccounts = loadEnvAccounts();
  const demo = demoAccountsEnabled(envAccounts) ? DEMO_ACCOUNTS : [];
  const claimed = await mutateRuntimeAccounts((list) => {
    const anyAdmin = [...envAccounts, ...demo, ...list].some((a) => a.rol === 'ADMIN' && a.activo !== false);
    if (anyAdmin) return false;
    list.push(account);
    return true;
  });
  if (!claimed) {
    return { success: false, error: 'La cuenta administradora ya fue configurada. Inicie sesión con sus credenciales.' };
  }

  const publicUser = toPublicUser(account);
  await recordUserHeartbeat(publicUser);
  return { success: true, user: publicUser, token: signBearerToken(publicUser) };
}

/** Dominios de correo permitidos para el autorregistro (NETAULA_DOMINIOS_REGISTRO="colegio.edu.pe,ugel.gob.pe"). */
function allowedRegistrationDomains(): string[] {
  return String(process.env.NETAULA_DOMINIOS_REGISTRO || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

/**
 * Autorregistro de DOCENTES. La cuenta queda PENDIENTE hasta que el administrador la active:
 * así nadie de fuera del colegio puede crearse una cuenta y llenar el sistema de reportes falsos.
 */
export async function registerSelfServiceUser(input: {
  username: string;
  nombre?: string;
  rol: UserRole;
  password: string;
}): Promise<AuthResult> {
  const username = String(input.username || '').trim();
  const password = String(input.password || '').trim();
  const rol = String(input.rol || 'DOCENTE').toUpperCase();

  if (String(process.env.NETAULA_AUTORREGISTRO || '').trim().toLowerCase() === 'false') {
    return { success: false, status: 403, error: 'El registro está cerrado. Pida su cuenta al administrador de TI.' };
  }
  if (!validUsername(username)) {
    return { success: false, status: 400, error: 'El usuario debe tener entre 3 y 60 caracteres (letras, números, punto, guion o @).' };
  }
  if (password.length < MIN_PASSWORD) {
    return { success: false, status: 400, error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` };
  }
  if (rol !== 'DOCENTE') {
    return { success: false, status: 403, error: 'Solo los docentes pueden crear su cuenta. El personal de TI la recibe del administrador.' };
  }

  const domains = allowedRegistrationDomains();
  const email = username.includes('@') ? username.toLowerCase() : `${username}@netaula.edu.pe`;
  if (domains.length > 0) {
    const domain = email.split('@')[1] || '';
    if (!username.includes('@') || !domains.includes(domain)) {
      return {
        success: false,
        status: 403,
        error: `Use su correo institucional (${domains.map((d) => '@' + d).join(', ')}).`,
      };
    }
  }

  const { accounts } = await getAllActiveAccounts();
  if (accounts.some((a) => a.username.toLowerCase() === username.toLowerCase() || a.email.toLowerCase() === email)) {
    return { success: false, status: 409, error: 'Ese usuario ya está registrado. Ingrese desde la pestaña Iniciar Sesión.' };
  }

  const meta = defaultRoleMeta('DOCENTE');
  const { salt, hash } = hashPassword(password);
  const newAccount: StoredAccount = {
    id: `usr-docente-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    username,
    email,
    nombre: String(input.nombre || '').trim().slice(0, 120) || username,
    rol: 'DOCENTE',
    rolLabel: meta.rolLabel,
    institucionSede: meta.institucionSede,
    ugel: 'Mesa de Ayuda',
    departamento: meta.departamento,
    cargo: meta.cargo,
    activo: false,
    pendienteAprobacion: true,
    salt,
    passwordHash: hash,
  };

  await mutateRuntimeAccounts((list) => {
    list.push(newAccount);
  });

  return {
    success: true,
    status: 200,
    pending: true,
    user: toPublicUser(newAccount),
  };
}

export async function authenticateUser(identifier: string, password: string): Promise<AuthResult> {
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanPass = String(password || '').trim(); // igual que antes: los hashes guardados usan la clave sin espacios

  if (!cleanId) return { success: false, error: 'Por favor ingrese su usuario o correo institucional.' };
  if (!cleanPass) return { success: false, error: 'Por favor ingrese su contraseña.' };

  const { accounts } = await getAllActiveAccounts();
  if (accounts.length === 0) {
    return {
      success: false,
      error: 'No hay credenciales configuradas en el servidor. Complete la configuración inicial o configure variables de entorno.',
    };
  }

  const found = accounts.find((a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId);
  // Se calcula scrypt aunque el usuario no exista: así no se puede adivinar qué usuarios existen por el tiempo
  const ok = found
    ? verifyPassword(cleanPass, found.salt, found.passwordHash)
    : (verifyPassword(cleanPass, DUMMY_SALT, DUMMY_HASH), false);

  if (!found || !ok) {
    return { success: false, error: 'Usuario o contraseña incorrectos. Verifique sus credenciales institucionales.' };
  }
  if (found.pendienteAprobacion) {
    return {
      success: false,
      status: 403,
      error: 'Su cuenta está pendiente de aprobación. El administrador de TI debe activarla antes de que pueda ingresar.',
    };
  }
  if (found.activo === false) {
    return { success: false, status: 403, error: 'Esta cuenta se encuentra suspendida por el Administrador de Red.' };
  }

  const publicUser = toPublicUser(found);
  await recordUserHeartbeat(publicUser);
  return { success: true, user: publicUser, token: signBearerToken(publicUser) };
}

function toPublicUser(acc: StoredAccount): PublicUser {
  return {
    id: acc.id,
    nombre: acc.nombre,
    email: acc.email,
    rol: acc.rol,
    rolLabel: acc.rolLabel,
    institucionSede: acc.institucionSede,
    ugel: acc.ugel,
    departamento: acc.departamento,
    cargo: acc.cargo,
    telefono: acc.telefono,
    activo: acc.activo !== false,
    pendienteAprobacion: acc.pendienteAprobacion || undefined,
  };
}

export function signBearerToken(user: PublicUser): string {
  const payload = { user, iat: Date.now(), exp: Date.now() + TOKEN_TTL_MS };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', resolveSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyBearerToken(authHeader?: string): PublicUser | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx === -1) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', resolveSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!decoded?.user || !decoded?.exp || Date.now() > decoded.exp) return null;
    if (!isValidRole(decoded.user.rol)) return null;
    return decoded.user as PublicUser;
  } catch {
    return null;
  }
}

export async function getPublicTechnicians(): Promise<
  Array<{ id: string; nombre: string; rol: UserRole; cargo: string; telefono?: string; conectado: boolean }>
> {
  const { accounts } = await getAllActiveAccounts();
  const presence = await loadPresenceMap();
  return accounts
    .filter((a) => (a.rol === 'TECNICO' || a.rol === 'ADMIN') && a.activo !== false)
    .map((a) => ({
      id: a.id,
      nombre: a.nombre,
      rol: a.rol,
      cargo: a.cargo,
      telefono: a.telefono,
      conectado: presenceFor(presence, a).conectado,
    }));
}

/**
 * Valida el token y vuelve a consultar la cuenta: si el administrador la suspendió, la borró o le
 * cambió el rol, el cambio se aplica de inmediato y no recién cuando vence el token (12 h).
 */
export async function verifyActiveUser(authHeader?: string): Promise<PublicUser | null> {
  const tokenUser = verifyBearerToken(authHeader);
  if (!tokenUser) return null;
  const { accounts } = await getAllActiveAccounts();
  const acc = accounts.find((a) => a.id === tokenUser.id);
  if (!acc) {
    // Con almacenamiento compartido (Redis) una cuenta que no existe fue eliminada: sesión inválida.
    // Sin Redis cada instancia tiene su copia, así que se confía en los datos firmados del token.
    return STORE_BACKEND === 'redis' ? null : tokenUser;
  }
  if (acc.activo === false || acc.pendienteAprobacion) return null;
  return toPublicUser(acc);
}
