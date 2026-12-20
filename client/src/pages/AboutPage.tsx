import React from 'react';
import { Link } from 'react-router-dom';
import { Cpu, Film, Lock, ShieldCheck, Users } from 'lucide-react';

export const AboutPage: React.FC = () => {
  return (
    <div className="min-h-screen pt-28 pb-24 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-16">
        <header className="space-y-4">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
            About CINORA
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-semibold text-white tracking-tight">
            Designed around two seats, not a crowd.
          </h1>
          <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-2xl">
            CINORA exists for long-distance couples, best friends, and movie nights separated by
            time zones. Every architectural decision optimizes for intimacy, low latency, screen
            mirroring freedom, and zero unnecessary friction.
          </p>
          <p className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-4 py-1.5 text-xs text-violet-200">
            Designed & Developed by <span className="font-semibold text-white">Ankit Singh</span>
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              icon: Users,
              title: 'Strictly Private Rooms',
              body: 'Every room code is generated using cryptographic randomness and enforces a hard two-participant cap atomically on the server and socket layers.',
            },
            {
              icon: Lock,
              title: 'Direct Peer-to-Peer Media',
              body: 'Camera and microphone feeds travel directly between both browsers via encrypted WebRTC channels. CINORA only relays signaling messages to connect you.',
            },
            {
              icon: Cpu,
              title: 'Lightweight 3D Performance',
              body: 'Our auditoriums use instanced Three.js geometry, procedural canvas textures, and adaptive DPR settings so CINORA stays smooth even on 8 GB RAM laptops.',
            },
            {
              icon: ShieldCheck,
              title: 'Legal & Transparent Playback',
              body: 'We support videos you upload directly, YouTube links via the official IFrame API, and live screen mirroring. CINORA never circumvents DRM or scrapes protected streaming services.',
            },
          ].map((item) => (
            <div key={item.title} className="glass-panel rounded-3xl p-7 space-y-3">
              <item.icon className="h-5 w-5 text-violet-300" />
              <h2 className="font-display text-lg font-semibold text-white">{item.title}</h2>
              <p className="text-sm text-zinc-400 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>

        <section className="glass-panel rounded-3xl p-8 space-y-4">
          <div className="flex items-center gap-2 text-violet-300 text-xs font-mono uppercase tracking-widest">
            <Film className="h-4 w-4" /> Technology Stack
          </div>
          <p className="text-sm text-zinc-300 leading-relaxed">
            Built completely on open-source web technology: React, TypeScript, Vite, Three.js,
            React Three Fiber, Drei, GSAP, Framer Motion, Tailwind CSS, Node.js, Express,
            Socket.IO, WebRTC, Multer, and embedded SQLite.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <Link to="/create" className="btn-primary !py-2.5 !px-6 text-sm">
              Start a Screening
            </Link>
            <Link to="/themes" className="btn-secondary !py-2.5 !px-6 text-sm">
              Explore Themes
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
};
