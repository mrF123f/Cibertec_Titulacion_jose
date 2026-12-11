import React, { useId, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { NetAulaLogo, NetAulaWordmark } from './NetAulaLogo';
import { AulaNetworkScene } from './AulaNetworkScene';
import { UserRole } from '../types/helpdesk';
import { ArrowRight, Eye, EyeOff, Info, Loader2, ArrowLeft } from 'lucide-react';

// Deben coincidir con las validaciones del servidor (api/_auth.ts)
const MIN_USER = 3;
const MIN_PASS_REGISTER = 8; // registerSelfServiceUser
const MIN_PASS_ADMIN_SETUP = 6; // claimInitialAdmin

const ROLE_OPTIONS: { value: UserRole; title: string; hint: string }[] = [
  { value: 'DOCENTE', title: 'Docente', hint: 'Reporto fallas de mi aula' },
];

const STEPS = [
  {
    n: '01',
    title: 'Detecta',
    text: 'Zabbix vigila computadoras, switches y enlaces. Si algo falla, avisa a NetAula al instante.',
  },
  {
    n: '02',
    title: 'Prioriza',
    text: 'El ticket nace con prioridad: urgente se atiende en menos de 2 h y alta en menos de 8 h.',
  },
  {
    n: '03',
    title: 'Resuelve',
    text: 'El técnico lo toma, lo cierra y queda el historial para saber qué falla más y dónde.',
  },
];

export const LoginPortal: React.FC = () => {
  const { login, registerUser, claimInitialAdmin, needsSetup, isAuthLoading, serverOnline } = useAuth();
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('DOCENTE');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ids = useId();
  const userId = `${ids}-user`;
  const passId = `${ids}-pass`;
  const passHintId = `${ids}-pass-hint`;
  const errorId = `${ids}-error`;

  const isRegister = authMode === 'register';
  const isAdminSetup = isRegister && selectedRole === 'ADMIN' && needsSetup;
  const minPass = isAdminSetup ? MIN_PASS_ADMIN_SETUP : MIN_PASS_REGISTER;

  const switchMode = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setLoginError(null);
    setPassword('');
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setIsSubmitting(true);

    try {
      const result = isRegister
        ? isAdminSetup
          ? await claimInitialAdmin({ username: identifier, password })
          : await registerUser({ username: identifier, rol: selectedRole, password })
        : await login(identifier, password);

      if (!result.success) {
        setLoginError(result.error || 'Usuario o contraseña incorrectos.');
      }
    } catch {
      setLoginError('No pudimos conectar con el servidor. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const trackCapsLock = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLock(Boolean(e.getModifierState?.('CapsLock')));
  };

  const roleOptions = needsSetup
    ? [...ROLE_OPTIONS, { value: 'ADMIN' as UserRole, title: 'Administrador', hint: 'Primera cuenta del sistema' }]
    : ROLE_OPTIONS;

  const fieldClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-teal-600 focus:outline-none focus:ring-4 focus:ring-teal-600/15';

  return (
    <div className="min-h-screen bg-[#f3f5f4] text-slate-900 flex flex-col">
      {/* Barra superior */}
      <header className="border-b border-slate-200/80 bg-[#f3f5f4]/90 backdrop-blur supports-[backdrop-filter]:bg-[#f3f5f4]/70 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-teal-600">
            <NetAulaLogo className="w-7 h-7" />
            <NetAulaWordmark className="text-[17px] leading-none" />
          </a>

          <div
            className="flex items-center gap-2 text-xs text-slate-600"
            role="status"
            title="Estado de conexión con el servidor de NetAula"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                serverOnline === null
                  ? 'bg-slate-300'
                  : serverOnline
                  ? 'bg-teal-500 shadow-[0_0_0_3px_rgba(20,184,166,0.18)]'
                  : 'bg-rose-500'
              }`}
            />
            <span className="hidden sm:inline">
              {serverOnline === null
                ? 'Comprobando servidor…'
                : serverOnline
                ? 'Servidor en línea'
                : 'Servidor sin respuesta'}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-5 sm:px-8 py-8 lg:py-14 grid lg:grid-cols-[1.15fr_0.85fr] gap-10 lg:gap-16 items-start">
        {/* Columna del producto (en celular va después del formulario) */}
        <section className="order-2 lg:order-1 space-y-8 min-w-0" aria-labelledby="na-headline">
          <div className="space-y-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-teal-800">
              Mesa de ayuda TI · Monitoreo de red
            </p>
            <h1
              id="na-headline"
              className="na-display text-[2.1rem] leading-[1.05] sm:text-5xl sm:leading-[1.02] font-extrabold text-[#0c2226] max-w-[16ch]"
            >
              Si la red del aula falla, el ticket ya está abierto.
            </h1>
            <p className="text-[15px] sm:text-base leading-relaxed text-slate-600 max-w-[52ch]">
              NetAula une el monitoreo de red con la mesa de ayuda de tu institución educativa. Detecta la
              falla, crea el ticket con su prioridad y avisa al técnico antes de que alguien tenga que
              llamar.
            </p>
          </div>

          <AulaNetworkScene />

          <ol className="grid sm:grid-cols-3 gap-6 sm:gap-5 border-t border-slate-300/70 pt-6">
            {STEPS.map((s) => (
              <li key={s.n} className="space-y-1.5">
                <span className="font-mono text-xs text-teal-700">{s.n}</span>
                <h2 className="text-sm font-bold text-slate-900">{s.title}</h2>
                <p className="text-[13px] leading-relaxed text-slate-600">{s.text}</p>
              </li>
            ))}
          </ol>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-px rounded-xl overflow-hidden border border-slate-200 bg-slate-200 text-[13px]">
            <div className="bg-white px-4 py-3">
              <dt className="text-slate-500 text-xs">Docentes</dt>
              <dd className="font-semibold text-slate-800">Reportan una falla en segundos</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-slate-500 text-xs">Técnicos</dt>
              <dd className="font-semibold text-slate-800">Ven qué atender primero</dd>
            </div>
            <div className="bg-white px-4 py-3">
              <dt className="text-slate-500 text-xs">Coordinación</dt>
              <dd className="font-semibold text-slate-800">Mide tiempos y fallas por sede</dd>
            </div>
          </dl>
        </section>

        {/* Formulario */}
        <section className="order-1 lg:order-2 lg:sticky lg:top-24" aria-labelledby="na-form-title">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-12px_rgba(15,23,42,0.12)]">
            {isRegister && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mb-4 -ml-1 inline-flex items-center gap-1 rounded px-1 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Volver a ingresar
              </button>
            )}

            <h2 id="na-form-title" className="na-display text-2xl font-extrabold text-[#0c2226]">
              {isRegister ? 'Crea tu cuenta' : 'Ingresa a NetAula'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {isRegister
                ? 'Para reportar fallas de tu aula y seguir tus tickets.'
                : 'Con tu usuario o correo institucional.'}
            </p>

            {isAuthLoading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                Preparando el acceso…
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-6 space-y-5">
                {loginError && (
                  <div
                    id={errorId}
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"
                  >
                    <Info className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                {isRegister && !needsSetup && (
                  <p className="rounded-lg bg-teal-50 border border-teal-100 px-3 py-2.5 text-xs leading-relaxed text-teal-900">
                    Esta cuenta será de <strong>docente</strong>. Las cuentas del personal de TI las crea el
                    administrador.
                  </p>
                )}

                {isRegister && needsSetup && (
                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold text-slate-800">Soy</legend>
                    <div className={`grid gap-2 grid-cols-2`}>
                      {roleOptions.map((r) => {
                        const active = selectedRole === r.value;
                        return (
                          <label
                            key={r.value}
                            className={`cursor-pointer rounded-lg border px-3 py-2.5 transition-colors ${
                              active
                                ? 'border-teal-600 bg-teal-50 ring-1 ring-teal-600'
                                : 'border-slate-300 hover:border-slate-400'
                            }`}
                          >
                            <input
                              type="radio"
                              name="rol"
                              value={r.value}
                              checked={active}
                              onChange={() => setSelectedRole(r.value)}
                              className="sr-only"
                            />
                            <span className="block text-sm font-semibold text-slate-900">{r.title}</span>
                            <span className="block text-xs text-slate-500">{r.hint}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                <div>
                  <label htmlFor={userId} className="mb-1.5 block text-sm font-semibold text-slate-800">
                    {isRegister ? 'Usuario' : 'Usuario o correo'}
                  </label>
                  <input
                    id={userId}
                    name="username"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={isRegister ? 'p. ej. mquispe' : 'mquispe o mquispe@netaula.edu.pe'}
                    minLength={MIN_USER}
                    required
                    aria-invalid={Boolean(loginError) || undefined}
                    aria-describedby={loginError ? errorId : undefined}
                    className={fieldClass}
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <label htmlFor={passId} className="block text-sm font-semibold text-slate-800">
                      Contraseña
                    </label>
                    {!isRegister && (
                      <details className="group relative text-xs">
                        <summary className="cursor-pointer list-none text-teal-700 hover:text-teal-900 hover:underline">
                          ¿La olvidaste?
                        </summary>
                        <p className="absolute right-0 z-10 mt-1.5 w-60 rounded-lg border border-slate-200 bg-white p-3 text-slate-600 shadow-lg">
                          Pide al administrador de NetAula de tu institución que la restablezca desde
                          <strong> Técnicos a disposición</strong>.
                        </p>
                      </details>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id={passId}
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isRegister ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyUp={trackCapsLock}
                      onKeyDown={trackCapsLock}
                      onBlur={() => setCapsLock(false)}
                      minLength={isRegister ? minPass : undefined}
                      required
                      aria-describedby={isRegister || capsLock ? passHintId : undefined}
                      className={`${fieldClass} pr-11 font-mono tracking-wide`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      aria-pressed={showPassword}
                      aria-controls={passId}
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {(isRegister || capsLock) && (
                    <p id={passHintId} className="mt-1.5 text-xs text-slate-500">
                      {capsLock && <span className="font-semibold text-amber-700">Bloq Mayús está activado. </span>}
                      {isRegister && (
                        <span className={password.length >= minPass ? 'text-teal-700' : undefined}>
                          Mínimo {minPass} caracteres{password.length > 0 ? ` (llevas ${password.length})` : ''}.
                        </span>
                      )}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="group w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0c2226] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {isRegister ? 'Creando cuenta…' : 'Ingresando…'}
                    </>
                  ) : (
                    <>
                      {isRegister ? 'Crear cuenta e ingresar' : 'Ingresar'}
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>

                {!isRegister && (
                  <p className="text-center text-sm text-slate-600">
                    ¿Eres docente y no tienes cuenta?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="font-semibold text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
                    >
                      Créala aquí
                    </button>
                  </p>
                )}
              </form>
            )}
          </div>

          <p className="mt-4 px-2 text-center text-xs leading-relaxed text-slate-500">
            Solo para docentes y personal de TI. Cada perfil ve lo que necesita: el docente reporta, el
            técnico atiende y el administrador gestiona usuarios y reglas.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row gap-1.5 sm:items-center sm:justify-between">
          <span>
            <strong className="font-semibold text-slate-700">NetAula</strong> · Proyecto de titulación · IEST
            Privado CIBERTEC, Lima 2026
          </span>
          <span>Asesor: Huapaya Vasquez Juan Alberto</span>
        </div>
      </footer>
    </div>
  );
};
