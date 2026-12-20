import React, { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Copy, Loader2, Sparkles } from 'lucide-react';
import { AVATAR_OPTIONS, CINEMA_THEMES, type CinemaThemeId, type CreateRoomResponse } from '@shared/index';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { api } from '../services/api';
import { saveRoomSession } from '../utils/storage';
import { AvatarBadge } from '../components/AvatarBadge';
import { CinemaTicket } from '../components/CinemaTicket';

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

export const CreateRoomPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { prefs, updatePrefs, playSound, refreshLastRoom } = usePreferences();

  const initialTheme = (searchParams.get('theme') as CinemaThemeId) || prefs.preferredTheme || 'classic';
  const validInitial = CINEMA_THEMES.some((t) => t.id === initialTheme) ? initialTheme : 'classic';

  const [displayName, setDisplayName] = useState(user?.name || prefs.displayName || '');
  const [avatarId, setAvatarId] = useState(prefs.avatarId || 'violet');
  const [title, setTitle] = useState('Friday Night Screening');
  const [theme, setTheme] = useState<CinemaThemeId>(validInitial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateRoomResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (!cleanName) {
      setError('Please enter your display name.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const avatar = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];
      updatePrefs({
        displayName: cleanName,
        avatarId,
        accentColor: avatar.accent,
        preferredTheme: theme,
      });

      const res = await api.createRoom({
        displayName: cleanName,
        avatarId,
        accentColor: avatar.accent,
        title: title.trim() || 'Private Screening',
        theme,
      });

      saveRoomSession({
        roomCode: res.room.code,
        sessionToken: res.sessionToken,
        participantId: res.participant.id,
        title: res.room.title,
        theme: res.room.theme,
        joinedAt: Date.now(),
      });
      refreshLastRoom();
      playSound('join');
      setCreated(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to create room. Is the server running?');
    } finally {
      setLoading(false);
    }
  };

  const inviteUrl = created ? `${window.location.origin}/join/${created.room.code}` : '';

  const copyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    playSound('click');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative min-h-screen pt-28 pb-20 px-4 sm:px-6 lg:px-8 overflow-hidden">
      {/* Subtle live themed backdrop */}
      <div className="fixed inset-0 -z-10 opacity-45">
        <Suspense fallback={null}>
          <CinemaBackdrop
            themeId={theme}
            quality={prefs.graphicsQuality}
            reducedMotion={prefs.reducedMotion}
            interactiveParallax={false}
            showScreen={false}
          />
        </Suspense>
        <div className="absolute inset-0 bg-gradient-to-b from-[#07070b]/80 via-[#07070b]/75 to-[#07070b]" />
      </div>

      <div className="mx-auto max-w-4xl">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-10"
        >
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
            New Screening
          </p>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
            {created ? 'Your auditorium is reserved.' : 'Create your private cinema room'}
          </h1>
          <p className="mt-2 text-sm text-zinc-400 max-w-lg mx-auto">
            {created
              ? 'Send your partner the invite link or room code, then step into the waiting lounge.'
              : 'No login required. Two seats only, with synchronized playback and live WebRTC chat.'}
          </p>
        </motion.div>

        {!created ? (
          <form onSubmit={handleSubmit} className="glass-panel rounded-3xl p-6 sm:p-10 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="host-name" className="block text-xs font-medium text-zinc-300 mb-2">
                  Your Display Name
                </label>
                <input
                  id="host-name"
                  type="text"
                  maxLength={32}
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Aarav or Maya"
                  className="cinema-input"
                />
              </div>

              <div>
                <label htmlFor="room-title" className="block text-xs font-medium text-zinc-300 mb-2">
                  Screening Title
                </label>
                <input
                  id="room-title"
                  type="text"
                  maxLength={60}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Movie Night"
                  className="cinema-input"
                />
              </div>
            </div>

            {/* Avatar picker */}
            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-3">Choose Avatar</span>
              <div className="flex flex-wrap gap-3">
                {AVATAR_OPTIONS.map((av) => {
                  const selected = avatarId === av.id;
                  return (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => {
                        playSound('click');
                        setAvatarId(av.id);
                      }}
                      className={`flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 transition-all ${
                        selected
                          ? 'border-violet-400/70 bg-violet-500/15 scale-105'
                          : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                      }`}
                    >
                      <AvatarBadge avatarId={av.id} name={displayName} size="md" />
                      <span className="text-[10px] text-zinc-400">{av.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Theme picker */}
            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-3">
                Select 3D Cinema Theme
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {CINEMA_THEMES.map((t) => {
                  const active = theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        playSound('click');
                        setTheme(t.id);
                      }}
                      className={`text-left rounded-2xl border p-4 transition-all ${
                        active
                          ? 'border-violet-400/70 bg-white/[0.08] shadow-glow'
                          : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.accentHex }} />
                          <span className="h-2.5 w-2.5 rounded-full opacity-80" style={{ backgroundColor: t.secondaryHex }} />
                        </div>
                        {active && <Check className="h-3.5 w-3.5 text-violet-300" />}
                      </div>
                      <p className="font-display text-sm font-semibold text-white">{t.name}</p>
                      <p className="mt-1 text-[11px] text-zinc-400 line-clamp-2">{t.tagline}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                {error}
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2 border-t border-white/10">
              <p className="text-xs text-zinc-500 inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                Room stays active for 12 hours and automatically cleans up afterward.
              </p>
              <button type="submit" disabled={loading} className="btn-primary w-full sm:w-auto !px-8">
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating…
                  </>
                ) : (
                  <>
                    Create Private Room
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-6"
          >
            <CinemaTicket
              roomCode={created.room.code}
              title={created.room.title}
              themeId={created.room.theme}
              hostName={created.participant.displayName}
              guestName="Waiting for Seat A2…"
            />

            <div className="glass-panel rounded-3xl p-6 space-y-5">
              <div>
                <span className="block text-xs font-medium text-zinc-400 mb-2">
                  Shareable Invitation Link
                </span>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    readOnly
                    value={inviteUrl}
                    className="cinema-input font-mono text-xs flex-1"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    type="button"
                    onClick={copyInvite}
                    className="btn-secondary !py-2.5 !px-5 shrink-0"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => navigate(`/room/${created.room.code}`)}
                  className="btn-secondary w-full sm:w-auto"
                >
                  Skip Straight to Cinema
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/lounge/${created.room.code}`)}
                  className="btn-primary w-full sm:w-auto !px-8"
                >
                  Enter Waiting Lounge
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
};
