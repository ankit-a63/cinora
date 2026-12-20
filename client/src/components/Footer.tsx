import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, MonitorUp, ShieldCheck } from 'lucide-react';
import { CinoraLogo } from './CinoraLogo';

export const Footer: React.FC = () => {
  return (
    <footer className="relative border-t border-white/[0.07] bg-[#06060a]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
          <div className="md:col-span-5 space-y-4">
            <Link to="/" className="inline-flex">
              <CinoraLogo size="md" />
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-zinc-400">
              Private two-person 3D virtual cinema rooms with frame-aware playback synchronization,
              live screen mirroring, peer-to-peer WebRTC video & voice, and zero account friction.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-violet-400" /> P2P camera & voice
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MonitorUp className="h-3.5 w-3.5 text-sky-400" /> Screen Mirroring
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Legal sources only
              </span>
            </div>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-zinc-300">
              Product
            </h3>
            <ul className="space-y-2.5 text-sm text-zinc-400">
              <li><Link to="/create" className="hover:text-white transition-colors">Create Room</Link></li>
              <li><Link to="/join" className="hover:text-white transition-colors">Join a Room</Link></li>
              <li><Link to="/themes" className="hover:text-white transition-colors">Cinema Themes</Link></li>
              <li><Link to="/settings" className="hover:text-white transition-colors">Settings</Link></li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-zinc-300">
              Resources
            </h3>
            <ul className="space-y-2.5 text-sm text-zinc-400">
              <li><Link to="/about" className="hover:text-white transition-colors">About CINORA</Link></li>
              <li><Link to="/faq" className="hover:text-white transition-colors">FAQ</Link></li>
              <li><Link to="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link></li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-zinc-300">
              Legal Sources
            </h3>
            <p className="text-sm leading-relaxed text-zinc-500">
              CINORA supports uploaded HTML5 videos, embeddable YouTube links via the official
              IFrame API, and live screen mirroring. DRM streams are never bypassed or extracted.
            </p>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} CINORA. Built for shared cinema nights.</p>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1 text-[11px] text-zinc-300">
            Designed & Developed by <span className="font-semibold text-white">Ankit Singh</span>
          </p>
        </div>
      </div>
    </footer>
  );
};
