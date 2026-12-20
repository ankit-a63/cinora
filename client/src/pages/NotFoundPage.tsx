import React from 'react';
import { Link } from 'react-router-dom';
import { Film, Home, Link2 } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-24 text-center">
      <div className="max-w-md space-y-6">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-violet-300">
          <Film className="h-8 w-8" />
        </div>
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-zinc-500">Error 404</p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-white tracking-tight">
            Reel Not Found
          </h1>
          <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
            This screening room may have expired or the link might be mistyped. Head back to the
            lobby or join with a fresh room code.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className="btn-primary !py-2.5 !px-6 text-sm">
            <Home className="h-4 w-4" />
            Back to Lobby
          </Link>
          <Link to="/join" className="btn-secondary !py-2.5 !px-6 text-sm">
            <Link2 className="h-4 w-4" />
            Join a Room
          </Link>
        </div>
      </div>
    </div>
  );
};
