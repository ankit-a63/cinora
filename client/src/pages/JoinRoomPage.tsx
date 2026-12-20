import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Lock, Users } from 'lucide-react';
import {
  AVATAR_OPTIONS,
  getThemeMeta,
  type RoomValidationResponse,
} from '@shared/index';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { api } from '../services/api';
import { getRoomSession, saveRoomSession } from '../utils/storage';
import { AvatarBadge } from '../components/AvatarBadge';

export const JoinRoomPage: React.FC = () => {
  const { code: urlCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { prefs, updatePrefs, playSound, refreshLastRoom } = usePreferences();

  const [code, setCode] = useState((urlCode || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const [displayName, setDisplayName] = useState(user?.name || prefs.displayName || '');
  const [avatarId, setAvatarId] = useState(prefs.avatarId || 'azure');
  const [validation, setValidation] = useState<RoomValidationResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) {
      setValidation(null);
      return;
    }
    let cancelled = false;
    setChecking(true);
    const timer = window.setTimeout(async () => {
      try {
        const stored = getRoomSession(clean);
        const res = await api.validateRoom(clean, stored?.sessionToken);
        if (!cancelled) setValidation(res);
      } catch {
        if (!cancelled) setValidation(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanName = displayName.trim();
    if (cleanCode.length < 4) {
      setError('Enter a valid room code.');
      return;
    }
    if (!cleanName) {
      setError('Please enter your display name.');
      return;
    }

    setError(null);
    setJoining(true);
    try {
      const avatar = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[1];
      const existingSession = getRoomSession(cleanCode);
      updatePrefs({ displayName: cleanName, avatarId, accentColor: avatar.accent });

      const res = await api.joinRoom(cleanCode, {
        displayName: cleanName,
        avatarId,
        accentColor: avatar.accent,
        sessionToken: existingSession?.sessionToken ?? null,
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

      if (res.room.status === 'playing') {
        navigate(`/room/${res.room.code}`);
      } else {
        navigate(`/lounge/${res.room.code}`);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to join room.');
    } finally {
      setJoining(false);
    }
  };

  const theme = validation?.theme ? getThemeMeta(validation.theme) : null;

  return (
    <div className="min-h-screen pt-28 pb-20 px-4 sm:px-6 flex items-center justify-center">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-xl"
      >
        <div className="text-center mb-8">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-sky-400">
            Join Screening
          </p>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
            Take your seat.
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Enter the private room code shared by your partner to join the screening.
          </p>
        </div>

        <form onSubmit={handleJoin} className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
          <div>
            <label htmlFor="join-code" className="block text-xs font-medium text-zinc-300 mb-2">
              Room Code
            </label>
            <div className="relative">
              <input
                id="join-code"
                type="text"
                maxLength={10}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="ABC123"
                className="cinema-input font-mono text-xl tracking-[0.24em] uppercase text-center py-4"
                autoFocus
              />
              {checking && (
                <Loader2 className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-zinc-400" />
              )}
            </div>

            {/* Live validation status */}
            {validation && (
              <div
                className={`mt-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                  !validation.exists
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    : validation.isFull
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                {!validation.exists ? (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                ) : validation.isFull ? (
                  <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div className="flex-1">
                  {validation.exists ? (
                    <>
                      <p className="font-medium">
                        {validation.title}{' '}
                        {validation.canRejoin && <span className="text-emerald-300">(Welcome back!)</span>}
                      </p>
                      <p className="mt-0.5 opacity-80 flex items-center gap-2">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" /> {validation.participantCount}/2 seats
                        </span>
                        {theme && <span>• {theme.name}</span>}
                      </p>
                      {validation.isFull && <p className="mt-1 font-medium">{validation.reason}</p>}
                    </>
                  ) : (
                    <p>{validation.reason}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="guest-name" className="block text-xs font-medium text-zinc-300 mb-2">
              Your Display Name
            </label>
            <input
              id="guest-name"
              type="text"
              maxLength={32}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Maya"
              className="cinema-input"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-2.5">Avatar</span>
            <div className="flex flex-wrap gap-2">
              {AVATAR_OPTIONS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setAvatarId(av.id);
                  }}
                  className={`rounded-full p-1 transition-all ${
                    avatarId === av.id
                      ? 'ring-2 ring-violet-400 scale-105'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  <AvatarBadge avatarId={av.id} name={displayName} size="md" />
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={joining || Boolean(validation && (!validation.exists || validation.isFull))}
            className="btn-primary w-full !py-3.5"
          >
            {joining ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Joining…
              </>
            ) : (
              <>
                {validation?.canRejoin ? 'Rejoin Cinema Room' : 'Enter Waiting Lounge'}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      </motion.div>
    </div>
  );
};
