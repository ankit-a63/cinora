import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LogOut, Menu, Play, Settings, User, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { CinoraLogo } from './CinoraLogo';

export const Navbar: React.FC = () => {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { lastRoom, playSound } = usePreferences();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const navLinks = [
    { to: '/themes', label: 'Themes' },
    { to: '/about', label: 'About' },
    { to: '/faq', label: 'FAQ' },
    { to: '/settings', label: 'Settings' },
  ];

  const isActive = (to: string) => location.pathname === to;

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
        scrolled ? 'py-3' : 'py-5'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div
          className={`flex items-center justify-between rounded-full px-4 sm:px-6 py-2.5 transition-all duration-300 ${
            scrolled
              ? 'glass-panel border-white/10 shadow-glass'
              : 'bg-[#07070b]/40 backdrop-blur-md border border-white/[0.06]'
          }`}
        >
          {/* Logo */}
          <Link
            to="/"
            onClick={() => playSound('click')}
            className="flex items-center group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 rounded-full pr-2 transition-transform hover:scale-[1.02]"
          >
            <CinoraLogo size="md" />
          </Link>

          {/* Desktop links */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
            {navLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => playSound('click')}
                className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                  isActive(link.to)
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* Right actions */}
          <div className="hidden md:flex items-center gap-2">
            {user && lastRoom && (
              <Link
                to={`/room/${lastRoom.roomCode}`}
                onClick={() => playSound('click')}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                title={`Rejoin ${lastRoom.title}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {lastRoom.roomCode}
              </Link>
            )}
            <Link
              to="/join"
              onClick={() => playSound('click')}
              className="rounded-full px-3.5 py-2 text-sm font-medium text-zinc-200 hover:text-white transition-colors"
            >
              Join
            </Link>
            <Link
              to="/create"
              onClick={() => playSound('click')}
              className="btn-primary !px-4 !py-2 text-sm"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Create Room
            </Link>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  playSound('click');
                  void signOut();
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 transition-colors"
                title={`Signed in as ${user.email} — click to sign out`}
              >
                <User className="h-3.5 w-3.5 text-violet-300" />
                <span className="max-w-[90px] truncate">{user.name}</span>
                <LogOut className="h-3 w-3 text-zinc-400" />
              </button>
            ) : (
              <Link
                to="/auth"
                onClick={() => playSound('click')}
                className="rounded-full border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-white/10 transition-colors"
              >
                Sign In
              </Link>
            )}
          </div>

          {/* Mobile menu button */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-100"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {/* Mobile menu panel */}
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className="md:hidden mt-2 glass-panel rounded-3xl p-4"
            >
              <div className="flex flex-col gap-1">
                {navLinks.map((link) => (
                  <Link
                    key={link.to}
                    to={link.to}
                    className={`rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                      isActive(link.to)
                        ? 'bg-white/10 text-white'
                        : 'text-zinc-300 hover:bg-white/5'
                    }`}
                  >
                    {link.label}
                  </Link>
                ))}
                <div className="my-2 border-t border-white/10" />
                {lastRoom && (
                  <Link
                    to={`/room/${lastRoom.roomCode}`}
                    className="mb-1 flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 py-2.5 text-sm font-medium text-emerald-300"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    Rejoin Room {lastRoom.roomCode}
                  </Link>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Link to="/join" className="btn-secondary !py-2.5 text-sm">
                    Join Room
                  </Link>
                  <Link to="/create" className="btn-primary !py-2.5 text-sm">
                    Create
                  </Link>
                </div>
                {user ? (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="mt-2 flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-xs font-medium text-zinc-200"
                  >
                    <LogOut className="h-3.5 w-3.5 text-rose-300" />
                    Sign Out ({user.name})
                  </button>
                ) : (
                  <Link
                    to="/auth"
                    className="mt-2 flex items-center justify-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/10 py-2 text-xs font-medium text-violet-200"
                  >
                    <User className="h-3.5 w-3.5" />
                    Sign In / Sign Up
                  </Link>
                )}
                <Link
                  to="/settings"
                  className="mt-2 flex items-center justify-center gap-1.5 text-xs text-zinc-400 py-1.5"
                >
                  <Settings className="h-3.5 w-3.5" /> Preferences
                </Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
};
