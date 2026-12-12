import React, { useId, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { NetAulaLogo, NetAulaWordmark } from './NetAulaLogo';
import { UserRole } from '../types/helpdesk';
import { ArrowRight, Eye, EyeOff, Info, Loader2, ArrowLeft } from 'lucide-react';

// Deben coincidir con las validaciones del servidor (api/_auth.ts)
const MIN_USER = 3;
const MIN_PASS_REGISTER = 8; // registerSelfServiceUser
const MIN_PASS_ADMIN_SETUP = 8; // claimInitialAdmin

const ROLE_OPTIONS: { value: UserRole; title: string; hint: string }[] = [
  { value: 'DOCENTE', title: 'Docente', hint: 'Reporto fallas de mi aula' },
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
  const [notice, setNotice] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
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
    setNotice(null);
    setPassword('');
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setNotice(null);
    setIsSubmitting(true);

    try {
      const result = isRegister
        ? isAdminSetup
          ? await claimInitialAdmin({ username: identifier, password })
          : await registerUser({ username: identifier, nombre: fullName, rol: selectedRole, password })
        : await login(identifier, password);

      if (!result.success) {
        setLoginError(result.error || 'Usuario o contraseña incorrectos.');
      } else if (result.pending) {
        // La cuenta de docente queda en espera hasta que el administrador de TI la apruebe
        setAuthMode('login');
        setPassword('');
        setFullName('');
        setNotice(
          'Listo. Tu cuenta fue enviada al administrador de TI de tu colegio. Podrás ingresar cuando la apruebe.'
        );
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
    'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-marca focus:outline-none focus:ring-4 focus:ring-marca/15';

  return (
    <div className="min-h-screen bg-white text-tinta lg:grid lg:grid-cols-[1.2fr_0.8fr]">
      {/* ── Panel de marca (azul eléctrico) ── */}
      <section
        className="relative overflow-hidden bg-marca text-white px-6 pt-6 pb-10 sm:px-10 lg:px-14 lg:py-10 lg:min-h-screen flex flex-col"
        aria-labelledby="na-headline"
      >
        <div className="relative z-10 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-lima">
            <NetAulaLogo variant="blanco" className="w-9 h-9" />
            <NetAulaWordmark dark className="text-xl" />
          </a>
          <span className="flex items-center gap-2 text-xs text-white/80" role="status">
            <span
              className={`w-2 h-2 rounded-full ${
                serverOnline === null ? 'bg-white/40' : serverOnline ? 'bg-lima' : 'bg-coral'
              }`}
            />
            {serverOnline === null ? 'Comprobando…' : serverOnline ? 'Servidor en línea' : 'Servidor sin respuesta'}
          </span>
        </div>

        {/* La N del logo convertida en red: los datos viajan por la línea punteada
            y el nodo coral (la falla) se repara y pasa a lima. */}
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="pointer-events-none absolute z-0 w-[260px] -right-24 -bottom-16 opacity-25 sm:w-[380px] sm:opacity-40 lg:bottom-auto lg:opacity-100 lg:w-[640px] lg:-right-44 lg:top-[14%]"
        >
          <path d="M19 46V15l26 31V15" fill="none" stroke="#ffffff" strokeOpacity=".14" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <path
            className="na-flow"
            d="M19 46V15l26 31V15"
            fill="none"
            stroke="#c6ff3d"
            strokeWidth=".7"
            strokeDasharray="2 1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="19" cy="15" r="4.2" fill="#f4f6ff" />
          <circle cx="45" cy="15" r="4.2" fill="#f4f6ff" />
          <circle cx="19" cy="46" r="4.2" fill="#c6ff3d" />
          <circle className="na-ping" cx="45" cy="46" r="4.2" fill="none" stroke="#ff5b3a" strokeWidth=".6" />
          <circle className="na-fix" cx="45" cy="46" r="4.2" fill="#ff5b3a" />
        </svg>

        <div className="relative z-10 mt-10 lg:mt-auto lg:mb-auto max-w-[560px]">
          <h1
            id="na-headline"
            className="na-display font-extrabold leading-[0.98] text-[2.6rem] sm:text-6xl lg:text-[4.4rem]"
          >
            Conecta.
            <br />
            Detecta.
            <br />
            <span className="text-lima">Resuelve.</span>
          </h1>
          <p className="mt-5 max-w-[36ch] text-base sm:text-lg text-white/90 leading-relaxed">
            La mesa de ayuda que se entera primero cuando la red del aula falla. NetAula abre el ticket y avisa
            al técnico, sin que nadie tenga que llamar.
          </p>
        </div>

        <dl className="relative z-10 mt-10 lg:mt-0 grid grid-cols-3 gap-4 max-w-[520px] text-xs sm:text-[13px]">
          <div>
            <dt className="sr-only">Tiempo de atención de una falla urgente</dt>
            <dd className="na-display text-2xl sm:text-[28px] font-bold leading-none">&lt;2h</dd>
            <dd className="mt-1.5 text-white/80">falla urgente</dd>
          </div>
          <div>
            <dt className="sr-only">Monitoreo</dt>
            <dd className="na-display text-2xl sm:text-[28px] font-bold leading-none">24/7</dd>
            <dd className="mt-1.5 text-white/80">monitoreo Zabbix</dd>
          </div>
          <div>
            <dt className="sr-only">Llamadas necesarias para reportar</dt>
            <dd className="na-display text-2xl sm:text-[28px] font-bold leading-none text-lima">0</dd>
            <dd className="mt-1.5 text-white/80">llamadas para reportar</dd>
          </div>
        </dl>
      </section>

      {/* ── Formulario ── */}
      <section
        className="flex flex-col px-6 py-10 sm:px-10 lg:px-16 lg:min-h-screen"
        aria-labelledby="na-form-title"
      >
        <div className="w-full max-w-[420px] mx-auto my-auto">
          {isRegister && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mb-5 -ml-1 inline-flex items-center gap-1 rounded px-1 text-sm font-medium text-slate-500 hover:text-tinta cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Volver a ingresar
            </button>
          )}

          <h2 id="na-form-title" className="na-display text-3xl sm:text-[34px] font-bold">
            {isRegister ? 'Crear cuenta' : 'Ingresar'}
          </h2>
          <p className="mt-2 text-[15px] text-slate-500">
            {isRegister ? 'Para reportar fallas de tu aula y seguir tus tickets.' : 'Solo docentes y personal de TI.'}
          </p>

          {isAuthLoading ? (
            <div className="py-14 flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-marca" />
              Preparando el acceso…
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              {notice && (
                <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900">
                  {notice}
                </div>
              )}

              {loginError && (
                <div
                  id={errorId}
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-coral/40 bg-coral/10 px-3.5 py-3 text-sm text-[#a3260f]"
                >
                  <Info className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              {isRegister && !needsSetup && (
                <p className="rounded-xl bg-indigo-50 px-4 py-3 text-[13px] leading-relaxed text-indigo-900">
                  Esta cuenta será de <strong>docente</strong> y el administrador de TI debe aprobarla antes
                  de que puedas ingresar. Las cuentas del personal de TI las crea el administrador.
                </p>
              )}

              {isRegister && !isAdminSetup && (
                <div>
                  <label htmlFor={`${ids}-name`} className="mb-1.5 block text-sm font-semibold text-slate-700">
                    Nombre y apellido
                  </label>
                  <input
                    id={`${ids}-name`}
                    name="name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="p. ej. María Quispe"
                    minLength={3}
                    maxLength={120}
                    required
                    className={fieldClass}
                  />
                </div>
              )}

              {isRegister && needsSetup && (
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Soy</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {roleOptions.map((r) => {
                      const active = selectedRole === r.value;
                      return (
                        <label
                          key={r.value}
                          className={`cursor-pointer rounded-xl border px-3.5 py-3 transition-colors ${
                            active ? 'border-marca bg-indigo-50 ring-1 ring-marca' : 'border-slate-300 hover:border-slate-400'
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
                          <span className="block text-sm font-semibold">{r.title}</span>
                          <span className="block text-xs text-slate-500">{r.hint}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <div>
                <label htmlFor={userId} className="mb-1.5 block text-sm font-semibold text-slate-700">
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
                  <label htmlFor={passId} className="block text-sm font-semibold text-slate-700">
                    Contraseña
                  </label>
                  {!isRegister && (
                    <details className="relative text-[13px]">
                      <summary className="cursor-pointer list-none font-medium text-marca hover:underline">
                        ¿La olvidaste?
                      </summary>
                      <p className="absolute right-0 z-10 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-3 text-slate-600 shadow-lg">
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
                    className={`${fieldClass} pr-12 font-mono tracking-wide`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={showPassword}
                    aria-controls={passId}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-slate-400 hover:text-tinta cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {(isRegister || capsLock) && (
                  <p id={passHintId} className="mt-1.5 text-xs text-slate-500">
                    {capsLock && <span className="font-semibold text-amber-700">Bloq Mayús está activado. </span>}
                    {isRegister && (
                      <span className={password.length >= minPass ? 'text-lima-oscuro font-medium' : undefined}>
                        Mínimo {minPass} caracteres{password.length > 0 ? ` (llevas ${password.length})` : ''}.
                      </span>
                    )}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="group w-full inline-flex items-center justify-center gap-2 rounded-full bg-marca px-5 py-3.5 text-[15px] font-bold text-white transition-colors hover:bg-marca-oscuro focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {isRegister ? 'Creando cuenta…' : 'Ingresando…'}
                  </>
                ) : (
                  <>
                    {isRegister ? (isAdminSetup ? 'Crear cuenta e ingresar' : 'Enviar solicitud') : 'Ingresar'}
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>

              {!isRegister && (
                <p className="text-center text-sm text-slate-500">
                  ¿Docente sin cuenta?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-marca hover:underline cursor-pointer"
                  >
                    Créala aquí
                  </button>
                </p>
              )}
            </form>
          )}
        </div>

        <footer className="mt-10 text-center text-xs text-slate-400 leading-relaxed">
          NetAula · Mesa de ayuda TI para instituciones educativas
        </footer>
      </section>
    </div>
  );
};
