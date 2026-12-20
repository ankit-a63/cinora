import React, { lazy, Suspense, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, Sparkles, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { CinoraLogo } from '../components/CinoraLogo';

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

type AuthMode = 'signin' | 'signup';

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signIn, signUp } = useAuth();
  const { prefs, updatePrefs, playSound } = usePreferences();

  const initialMode: AuthMode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const nextPath = searchParams.get('next') || '/';
  const isRedirectedForRoom = nextPath.startsWith('/create') || nextPath.startsWith('/join') || nextPath.startsWith('/room') || nextPath.startsWith('/lounge');

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEmailNotice, setConfirmEmailNotice] = useState(false);

  // Interactive 3D perspective tilt state (direct DOM transform for silky 60fps!)
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefs.reducedMotion || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 14;
    const rotX = (0.5 - py) * 12;

    cardRef.current.style.transform = `perspective(1200px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(0)`;
    if (glareRef.current) {
      glareRef.current.style.opacity = '1';
      glareRef.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(167,139,250,0.22), transparent 55%)`;
    }
  };

  const handleMouseLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform = 'perspective(1200px) rotateX(0deg) rotateY(0deg) translateZ(0)';
    }
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
  };

  const switchMode = (next: AuthMode) => {
    playSound('click');
    setMode(next);
    setError(null);
    setConfirmEmailNotice(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfirmEmailNotice(false);
    setSubmitting(true);

    try {
      if (mode === 'signup') {
        const res = await signUp(name, email, password);
        if (!res.ok) {
          setError(res.error || 'Sign up failed.');
          return;
        }
        if (res.needsEmailConfirmation) {
          setConfirmEmailNotice(true);
          return;
        }
        updatePrefs({ displayName: name.trim() });
        playSound('join');
      } else {
        const res = await signIn(email, password);
        if (!res.ok) {
          setError(res.error || 'Sign in failed.');
          return;
        }
        playSound('join');
      }

      const safeNext = nextPath.startsWith('/') ? nextPath : '/';
      navigate(safeNext, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden px-4 pt-24 pb-16">
      {/* Live 3D Virtual Cinema Backdrop */}
      <div className="fixed inset-0 z-0">
        <Suspense fallback={<div className="h-full w-full bg-[#07070b]" />}>
          <CinemaBackdrop
            themeId={prefs.preferredTheme || 'space'}
            quality={prefs.graphicsQuality}
            reducedMotion={prefs.reducedMotion}
            interactiveParallax
            showScreen
            screenLabel="CINORA"
          />
        </Suspense>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#06060b]/75 via-[#07070d]/55 to-[#06060b]/90" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(124,58,237,0.18),transparent_60%)]" />
      </div>

      {/* Floating ambient orbs for extra 3D depth */}
      {!prefs.reducedMotion && (
        <div className="pointer-events-none fixed inset-0 z-[1] overflow-hidden" aria-hidden="true">
          <motion.div
            animate={{ y: [0, -18, 0], x: [0, 12, 0] }}
            transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute top-[18%] left-[12%] h-56 w-56 rounded-full bg-violet-600/20 blur-[90px]"
          />
          <motion.div
            animate={{ y: [0, 20, 0], x: [0, -14, 0] }}
            transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute bottom-[16%] right-[12%] h-64 w-64 rounded-full bg-sky-500/18 blur-[100px]"
          />
        </div>
      )}

      {/* Interactive 3D Tilt Auth Card */}
      <motion.div
        initial={{ opacity: 0, y: 26, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-md"
        style={{ perspective: '1200px' }}
      >
        <div
          ref={cardRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          className="relative rounded-[2rem] border border-white/15 bg-[#0c0d17]/78 p-7 sm:p-9 backdrop-blur-2xl shadow-[0_35px_90px_-20px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.12)] will-change-transform"
          style={{
            transformStyle: 'preserve-3d',
            transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Specular mouse glare overlay */}
          <div
            ref={glareRef}
            className="pointer-events-none absolute inset-0 rounded-[2rem] transition-opacity duration-200"
            style={{ opacity: 0 }}
          />

          {/* Floating 3D Header */}
          <div className="relative text-center mb-7" style={{ transform: 'translateZ(26px)' }}>
            <div className="inline-flex justify-center mb-4">
              <CinoraLogo size="lg" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-white tracking-tight">
              {mode === 'signin' ? 'Welcome back' : 'Create your pass'}
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-zinc-400">
              {isRedirectedForRoom
                ? mode === 'signin'
                  ? 'Sign in first to create or enter a private cinema room.'
                  : 'Create your free account to host or join a private room.'
                : mode === 'signin'
                ? 'Step back into your private 3D auditorium.'
                : 'Just your name, email, and password — takes 10 seconds.'}
            </p>
          </div>

          {/* Animated Sign In / Sign Up Switcher */}
          <div
            className="relative grid grid-cols-2 rounded-full border border-white/10 bg-black/45 p-1 mb-6"
            style={{ transform: 'translateZ(18px)' }}
          >
            {(['signin', 'signup'] as const).map((item) => {
              const active = mode === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => switchMode(item)}
                  className={`relative z-10 rounded-full py-2 text-xs sm:text-sm font-medium transition-colors ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="auth-mode-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-full bg-gradient-to-r from-violet-600/90 to-sky-500/80 shadow-lg"
                    />
                  )}
                  {item === 'signin' ? 'Sign In' : 'Sign Up'}
                </button>
              );
            })}
          </div>

          {/* Animated 3D Flip Form */}
          <div className="relative" style={{ transform: 'translateZ(20px)' }}>
            <AnimatePresence mode="wait">
              <motion.form
                key={mode}
                onSubmit={handleSubmit}
                initial={{ opacity: 0, rotateY: mode === 'signup' ? 18 : -18, y: 8 }}
                animate={{ opacity: 1, rotateY: 0, y: 0 }}
                exit={{ opacity: 0, rotateY: mode === 'signup' ? -18 : 18, y: -8 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-4"
              >
                {mode === 'signup' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                      <input
                        id="auth-name"
                        type="text"
                        required
                        maxLength={32}
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ankit Singh"
                        className="cinema-input pl-11 pr-4"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="cinema-input pl-11 pr-4"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                    <input
                      id="auth-password"
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'Min 6 characters' : '••••••••'}
                      className="cinema-input pl-11 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 transition-colors"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
                    {error}
                  </div>
                )}

                {confirmEmailNotice && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Account created! Check your email inbox to confirm, then sign in. (Or disable
                      “Confirm email” inside Supabase Auth settings for instant login.)
                    </span>
                  </div>
                )}

                <button type="submit" disabled={submitting} className="btn-primary w-full !py-3.5 mt-2">
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {mode === 'signin' ? 'Signing in…' : 'Creating pass…'}
                    </>
                  ) : (
                    <>
                      {mode === 'signin' ? 'Enter CINORA' : 'Create Free Account'}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </motion.form>
            </AnimatePresence>
          </div>

          <p className="relative mt-6 text-center text-[11px] text-zinc-500 flex items-center justify-center gap-1.5" style={{ transform: 'translateZ(14px)' }}>
            <Sparkles className="h-3 w-3 text-violet-400" />
            Private 2-seat screening • Designed by Ankit Singh
          </p>
        </div>
      </motion.div>
    </div>
  );
};
