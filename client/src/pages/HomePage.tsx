import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Film,
  Heart,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Video,
  Youtube,
} from 'lucide-react';
import { CINEMA_THEMES, type CinemaThemeId } from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';

gsap.registerPlugin(ScrollTrigger);

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

const HOME_FAQS = [
  {
    q: 'Do we need to create an account or pay anything?',
    a: 'No. CINORA uses instant guest rooms with a display name, avatar, and a unique 6-character room code. Everything runs on open-source web standards with no paid auth walls.',
  },
  {
    q: 'How many people can join a private room?',
    a: 'Each room is intentionally capped at exactly two participants so it feels like a genuine private screening. A third person attempting to join is automatically rejected.',
  },
  {
    q: 'Are our cameras and microphones private?',
    a: 'Yes. Live video and voice travel peer-to-peer between both browsers using WebRTC encryption. The backend only relays signaling handshakes.',
  },
  {
    q: 'Which movie sources are supported?',
    a: 'Upload HTML5 video files (MP4, WebM, MOV, M4V, OGG) with optional subtitles, paste any embeddable YouTube link, or use Live Screen Mirroring to watch movies directly from VLC or a browser tab with audio.',
  },
];

export const HomePage: React.FC = () => {
  const { prefs, playSound } = usePreferences();
  const [heroTheme, setHeroTheme] = useState<CinemaThemeId>(prefs.preferredTheme || 'classic');
  const [heroMotionPaused, setHeroMotionPaused] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefs.reducedMotion || !pageRef.current) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('.reveal-section').forEach((el) => {
        gsap.fromTo(
          el,
          { opacity: 0, y: 28 },
          {
            opacity: 1,
            y: 0,
            duration: 0.75,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: el,
              start: 'top 84%',
              once: true,
            },
          }
        );
      });
    }, pageRef);
    return () => ctx.revert();
  }, [prefs.reducedMotion]);

  return (
    <div ref={pageRef} className="relative bg-[#07070b] text-zinc-100">
      {/* ─── 1. 3D VIRTUAL CINEMA HERO ─────────────────────────────── */}
      <section className="relative min-h-[100svh] flex items-center justify-center overflow-hidden">
        {/* Live 3D Cinema Background */}
        <div className="absolute inset-0">
          <Suspense fallback={<div className="h-full w-full bg-[#07070b]" />}>
            <CinemaBackdrop
              themeId={heroTheme}
              quality={prefs.graphicsQuality}
              reducedMotion={prefs.reducedMotion || heroMotionPaused}
              interactiveParallax
              showScreen
              screenLabel="CINORA"
            />
          </Suspense>
          {/* Editorial cinematic gradient scrim for crystal-clear typography */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#07070b]/65 via-[#07070b]/25 to-[#07070b]" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_28%,rgba(7,7,11,0.72)_100%)]" />
        </div>

        {/* Hero foreground */}
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-28 pb-20 text-center">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-black/45 px-4 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse" />
            Private 3D Virtual Cinema for Two
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.72, delay: 0.08 }}
            className="mt-7 font-display text-4xl sm:text-5xl md:text-6xl lg:text-[4.2rem] font-semibold tracking-[-0.03em] leading-[1.07] text-gradient-cinema"
          >
            Distance Means Nothing
            <br className="hidden sm:block" /> When You Watch Together.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.18 }}
            className="mx-auto mt-6 max-w-xl text-base sm:text-lg text-zinc-300/90 leading-relaxed"
          >
            Your private cinema. Your favorite people. One shared experience.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.28 }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3.5"
          >
            <Link
              to="/create"
              onClick={() => playSound('click')}
              className="btn-primary !px-7 !py-3.5 text-sm sm:text-base"
            >
              <Play className="h-4 w-4 fill-current" />
              Create Cinema Room
            </Link>
            <Link
              to="/join"
              onClick={() => playSound('click')}
              className="btn-secondary !px-7 !py-3.5 text-sm sm:text-base backdrop-blur-md"
            >
              <Link2 className="h-4 w-4" />
              Join a Room
            </Link>
            <a
              href="#preview"
              onClick={() => playSound('click')}
              className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-zinc-300 hover:text-white transition-colors"
            >
              Explore Experience
              <ArrowRight className="h-4 w-4" />
            </a>
          </motion.div>

          {/* Compact interactive 3D theme switcher & pause control */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.42 }}
            className="mt-14 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/10 bg-black/50 p-1.5 backdrop-blur-md"
          >
            {CINEMA_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  playSound('click');
                  setHeroTheme(t.id);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition-all ${
                  heroTheme === t.id
                    ? 'bg-white/15 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: t.accentHex }}
                />
                <span className="hidden sm:inline">{t.name.replace(' Cinema', '').replace(' Private Theater', '')}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setHeroMotionPaused((p) => !p)}
              className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white transition-colors"
              aria-label={heroMotionPaused ? 'Play background motion' : 'Pause background motion'}
              title={heroMotionPaused ? 'Resume 3D camera motion' : 'Pause 3D camera motion'}
            >
              {heroMotionPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            </button>
          </motion.div>
        </div>
      </section>

      {/* ─── 2. HOW CINESYNC WORKS ─────────────────────────────────── */}
      <section className="reveal-section mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-24">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
              How CINORA works
            </p>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              From invite link to opening credits in seconds.
            </h2>
          </div>
          <p className="max-w-sm text-sm text-zinc-400 leading-relaxed">
            No downloads, no browser extensions, no sign-up walls. Just two seats in a private room.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-10 border-t border-white/10 pt-10">
          {[
            {
              num: '01',
              icon: Sparkles,
              title: 'Create your private room',
              body: 'Pick your display name, avatar, and cinema lighting theme. CINORA issues a unique 6-character code and printable ticket.',
            },
            {
              num: '02',
              icon: Users,
              title: 'Step into the waiting lounge',
              body: 'Share the invite link. Test your camera, microphone, and connection quality while your partner takes the second seat.',
            },
            {
              num: '03',
              icon: Film,
              title: 'Press play in real-time sync',
              body: 'Upload a movie, paste a YouTube video, or mirror your screen with sound. Every pause, seek, and speed change stays locked together.',
            },
          ].map((step) => (
            <div key={step.num} className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs tracking-widest text-zinc-500">{step.num}</span>
                <step.icon className="h-5 w-5 text-violet-400" />
              </div>
              <h3 className="font-display text-xl font-semibold text-white">{step.title}</h3>
              <p className="text-sm leading-relaxed text-zinc-400">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── 3. EXPERIENCE FEATURES (ASYMMETRIC EDITORIAL LAYOUT) ──── */}
      <section className="reveal-section mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Primary sync showcase */}
          <div className="lg:col-span-7 glass-panel rounded-3xl p-8 sm:p-10 flex flex-col justify-between min-h-[340px]">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/15 border border-violet-400/20 px-3 py-1 text-[11px] font-mono text-violet-300">
                <Radio className="h-3 w-3" /> Authoritative Clock Sync
              </div>
              <h3 className="mt-5 font-display text-2xl sm:text-3xl font-semibold text-white tracking-tight">
                Frame-aware synchronization with zero event loops.
              </h3>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-zinc-400">
                Pause, resume, scrub the timeline, or adjust playback speed and your partner stays
                locked in place. Subtle drift correction nudges playback speed gently before ever
                forcing a jarring jump.
              </p>
            </div>
            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
              <div>
                <span className="block font-mono text-lg font-semibold text-white">±350ms</span>
                <span className="text-xs text-zinc-500">Deadband tolerance</span>
              </div>
              <div>
                <span className="block font-mono text-lg font-semibold text-sky-300">2 Seats</span>
                <span className="text-xs text-zinc-500">Hard-capped privacy</span>
              </div>
              <div>
                <span className="block font-mono text-lg font-semibold text-violet-300">6 Themes</span>
                <span className="text-xs text-zinc-500">Real-time 3D spaces</span>
              </div>
            </div>
          </div>

          {/* Live WebRTC */}
          <div className="lg:col-span-5 glass-panel rounded-3xl p-8 flex flex-col justify-between">
            <div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-500/15 border border-sky-400/20 text-sky-300">
                <Video className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-display text-xl font-semibold text-white">
                Real WebRTC camera & voice
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                See every laugh and hear every reaction live inside draggable, resizable picture
                windows with camera switching, echo cancellation, and live RTT quality badges.
              </p>
            </div>
            <div className="mt-6 flex items-center gap-3 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 border border-white/10">
                <Mic className="h-3.5 w-3.5 text-emerald-400" /> Voice chat
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 border border-white/10">
                <Lock className="h-3.5 w-3.5 text-violet-400" /> P2P encrypted
              </span>
            </div>
          </div>

          {/* Secondary compact capability strip */}
          <div className="lg:col-span-4 glass-panel rounded-3xl p-7 space-y-3">
            <Upload className="h-5 w-5 text-violet-300" />
            <h4 className="font-display text-lg font-semibold text-white">Upload, YouTube & Mirror</h4>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Stream MP4/WebM files with subtitles, watch embeddable YouTube links, or mirror your
              screen live with audio from VLC or any tab.
            </p>
          </div>
          <div className="lg:col-span-4 glass-panel rounded-3xl p-7 space-y-3">
            <MessageSquare className="h-5 w-5 text-sky-300" />
            <h4 className="font-display text-lg font-semibold text-white">Chat, reactions & popcorn</h4>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Live typing indicators, floating emoji reactions, confetti celebrations, and virtual
              popcorn bursts that never block the film.
            </p>
          </div>
          <div className="lg:col-span-4 glass-panel rounded-3xl p-7 space-y-3">
            <ShieldCheck className="h-5 w-5 text-emerald-300" />
            <h4 className="font-display text-lg font-semibold text-white">Auto-expiring sessions</h4>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Reconnect cleanly if your Wi-Fi flickers, then let the server automatically purge
              expired rooms and temporary uploads.
            </p>
          </div>
        </div>
      </section>

      {/* ─── 4. INTERACTIVE VIRTUAL CINEMA PREVIEW ─────────────────── */}
      <section id="preview" className="reveal-section mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-20">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-sky-400">
            Virtual Cinema Preview
          </p>
          <h2 className="mt-3 font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
            Step inside the auditorium before you press play.
          </h2>
        </div>

        <div className="relative overflow-hidden rounded-[2rem] border border-white/12 bg-[#0a0b12] shadow-[0_40px_100px_-30px_rgba(0,0,0,0.95)] aspect-[16/9]">
          <Suspense fallback={<div className="h-full w-full bg-[#0a0b12]" />}>
            <CinemaBackdrop
              themeId={heroTheme}
              quality={prefs.graphicsQuality}
              reducedMotion={prefs.reducedMotion || heroMotionPaused}
              interactiveParallax
              showScreen
              screenLabel="FEATURE PRESENTATION"
            />
          </Suspense>

          {/* Subtle mocked HUD framing showing real cinema ergonomics */}
          <div className="pointer-events-none absolute top-4 left-4 right-4 flex items-center justify-between">
            <div className="glass-pill rounded-full px-3.5 py-1.5 flex items-center gap-2 text-xs text-zinc-200">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Room Preview • {CINEMA_THEMES.find((t) => t.id === heroTheme)?.name}
            </div>
            <div className="hidden sm:flex glass-pill rounded-full px-3 py-1.5 items-center gap-2 text-[11px] font-mono text-zinc-300">
              <Clock className="h-3 w-3 text-violet-300" />
              2 / 2 SEATS
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-4 inset-x-4 flex items-center justify-between">
            <div className="hidden sm:flex items-center gap-2 glass-pill rounded-full px-3 py-1.5 text-xs text-zinc-300">
              <Youtube className="h-3.5 w-3.5 text-rose-400" />
              Move your mouse to look around
            </div>
            <Link
              to={`/create?theme=${heroTheme}`}
              className="pointer-events-auto btn-primary !py-2 !px-5 text-xs sm:text-sm ml-auto"
            >
              Launch This Room
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* ─── 5. AVAILABLE ROOM THEMES ──────────────────────────────── */}
      <section className="reveal-section mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
              Atmosphere
            </p>
            <h2 className="mt-2 font-display text-3xl font-semibold text-white tracking-tight">
              Six curated 3D environments
            </h2>
          </div>
          <Link
            to="/themes"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-violet-300 hover:text-violet-200 transition-colors"
          >
            Explore all themes in 3D <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {CINEMA_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => {
                playSound('click');
                setHeroTheme(theme.id);
                document.getElementById('preview')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className={`group text-left rounded-2xl border p-6 transition-all duration-300 ${
                heroTheme === theme.id
                  ? 'border-violet-400/50 bg-white/[0.06]'
                  : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.045] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full shadow-lg"
                    style={{ backgroundColor: theme.accentHex }}
                  />
                  <span
                    className="h-3 w-3 rounded-full opacity-80"
                    style={{ backgroundColor: theme.secondaryHex }}
                  />
                </div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  {theme.moodTags[0]}
                </span>
              </div>
              <h3 className="font-display text-lg font-semibold text-white group-hover:text-violet-200 transition-colors">
                {theme.name}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{theme.tagline}</p>
            </button>
          ))}
        </div>
      </section>

      {/* ─── 6. WHY WATCH TOGETHER ─────────────────────────────────── */}
      <section className="reveal-section border-y border-white/[0.07] bg-white/[0.015] py-24">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 text-center space-y-6">
          <Heart className="mx-auto h-6 w-6 text-violet-400" />
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
            Built for long-distance nights, not noisy watch-party feeds.
          </h2>
          <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl mx-auto">
            Most streaming party tools bolt a cramped sidebar onto a cluttered website. CINORA
            gives the two of you a quiet room designed from the floor up around the movie, the
            lighting, and each other’s voice.
          </p>
          <div className="pt-4">
            <Link to="/create" className="btn-primary !px-8 !py-3.5">
              Open Your Private Screening
            </Link>
          </div>
        </div>
      </section>

      {/* ─── 7. FAQ PREVIEW ────────────────────────────────────────── */}
      <section className="reveal-section mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-24">
        <div className="text-center mb-12">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-zinc-400">Questions</p>
          <h2 className="mt-2 font-display text-3xl font-semibold text-white tracking-tight">
            Frequently asked
          </h2>
        </div>

        <div className="divide-y divide-white/10 border-y border-white/10">
          {HOME_FAQS.map((item, idx) => {
            const expanded = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(expanded ? null : idx)}
                  aria-expanded={expanded}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left"
                >
                  <span className="font-medium text-sm sm:text-base text-zinc-100">{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
                      expanded ? 'rotate-180 text-violet-300' : ''
                    }`}
                  />
                </button>
                {expanded && (
                  <p className="pb-5 text-sm leading-relaxed text-zinc-400 pr-8">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-8 text-center">
          <Link to="/faq" className="text-sm font-medium text-violet-300 hover:text-violet-200">
            Read the full FAQ →
          </Link>
        </div>
      </section>
    </div>
  );
};
