import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Trash2 } from 'lucide-react';
import { AVATAR_OPTIONS, CINEMA_THEMES, type GraphicsQuality } from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';
import { AvatarBadge } from '../components/AvatarBadge';

export const SettingsPage: React.FC = () => {
  const { prefs, updatePrefs, playSound, resetAllData } = usePreferences();
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        setVideoDevices(list.filter((d) => d.kind === 'videoinput'));
        setAudioDevices(list.filter((d) => d.kind === 'audioinput'));
      })
      .catch(() => {});
  }, []);

  const flashSaved = () => {
    setSavedToast(true);
    playSound('click');
    window.setTimeout(() => setSavedToast(false), 1600);
  };

  const ToggleRow: React.FC<{
    label: string;
    description: string;
    checked: boolean;
    onChange: (next: boolean) => void;
  }> = ({ label, description, checked, onChange }) => (
    <div className="flex items-center justify-between gap-4 py-4">
      <div>
        <p className="text-sm font-medium text-zinc-100">{label}</p>
        <p className="text-xs text-zinc-400">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => {
          onChange(!checked);
          flashSaved();
        }}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border transition-colors ${
          checked ? 'bg-violet-600 border-violet-400/50' : 'bg-white/10 border-white/15'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="min-h-screen pt-28 pb-24 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
              Personalization
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
              Settings
            </h1>
          </div>
          {savedToast && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-xs text-emerald-300">
              <Check className="h-3.5 w-3.5" /> Saved
            </span>
          )}
        </div>

        {/* Guest profile */}
        <section className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
          <h2 className="font-display text-lg font-semibold text-white">Guest Profile</h2>
          <div className="space-y-4">
            <div>
              <label htmlFor="pref-name" className="block text-xs font-medium text-zinc-300 mb-2">
                Default Display Name
              </label>
              <input
                id="pref-name"
                type="text"
                maxLength={32}
                value={prefs.displayName}
                onChange={(e) => updatePrefs({ displayName: e.target.value })}
                onBlur={flashSaved}
                placeholder="Your name"
                className="cinema-input"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-2.5">Default Avatar</span>
              <div className="flex flex-wrap gap-2.5">
                {AVATAR_OPTIONS.map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    onClick={() => {
                      updatePrefs({ avatarId: av.id, accentColor: av.accent });
                      flashSaved();
                    }}
                    className={`rounded-full p-1 transition-all ${
                      prefs.avatarId === av.id ? 'ring-2 ring-violet-400 scale-105' : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <AvatarBadge avatarId={av.id} name={prefs.displayName} size="md" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="pref-theme" className="block text-xs font-medium text-zinc-300 mb-2">
                Preferred Cinema Theme
              </label>
              <select
                id="pref-theme"
                value={prefs.preferredTheme}
                onChange={(e) => {
                  updatePrefs({ preferredTheme: e.target.value as any });
                  flashSaved();
                }}
                className="cinema-input"
              >
                {CINEMA_THEMES.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[#0e0f17] text-white">
                    {t.name} — {t.tagline}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Performance & Motion */}
        <section className="glass-panel rounded-3xl p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">3D Rendering & Audio</h2>

          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-2.5">
              3D Graphics Quality
            </span>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'high', label: 'High', note: 'Full particles & DPR' },
                  { id: 'balanced', label: 'Balanced', note: 'Recommended (8GB)' },
                  { id: 'lite', label: 'Lite 2D', note: 'Zero WebGL load' },
                ] as { id: GraphicsQuality; label: string; note: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    updatePrefs({ graphicsQuality: opt.id });
                    flashSaved();
                  }}
                  className={`rounded-2xl border p-3.5 text-left transition-all ${
                    prefs.graphicsQuality === opt.id
                      ? 'border-violet-400/70 bg-violet-500/15'
                      : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <p className="text-sm font-medium text-white">{opt.label}</p>
                  <p className="text-[10px] text-zinc-400 mt-0.5">{opt.note}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-white/[0.07] pt-2">
            <ToggleRow
              label="Reduced Motion"
              description="Calm camera drift, skip entrance transitions, and minimize bursts."
              checked={prefs.reducedMotion}
              onChange={(v) => updatePrefs({ reducedMotion: v })}
            />
            <ToggleRow
              label="Custom Animated Cursor"
              description="Subtle cinema reticle cursor on desktop pointer devices."
              checked={prefs.customCursor}
              onChange={(v) => updatePrefs({ customCursor: v })}
            />
            <ToggleRow
              label="UI Sound Effects"
              description="Gentle synthesized chimes for clicks, joins, reactions, and countdowns."
              checked={prefs.uiSounds}
              onChange={(v) => updatePrefs({ uiSounds: v })}
            />
            <ToggleRow
              label="Ambient Cinema Hum"
              description="Soft low-volume auditorium room tone for extra atmosphere."
              checked={prefs.ambientSound}
              onChange={(v) => updatePrefs({ ambientSound: v })}
            />
          </div>
        </section>

        {/* Preferred Media Devices */}
        {(videoDevices.length > 0 || audioDevices.length > 0) && (
          <section className="glass-panel rounded-3xl p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">Default Devices</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="pref-cam" className="block text-xs font-medium text-zinc-300 mb-2">
                  Camera
                </label>
                <select
                  id="pref-cam"
                  value={prefs.preferredVideoDeviceId}
                  onChange={(e) => {
                    updatePrefs({ preferredVideoDeviceId: e.target.value });
                    flashSaved();
                  }}
                  className="cinema-input text-xs"
                >
                  <option value="" className="bg-[#0e0f17] text-white">System Default</option>
                  {videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId} className="bg-[#0e0f17] text-white">
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pref-mic" className="block text-xs font-medium text-zinc-300 mb-2">
                  Microphone
                </label>
                <select
                  id="pref-mic"
                  value={prefs.preferredAudioDeviceId}
                  onChange={(e) => {
                    updatePrefs({ preferredAudioDeviceId: e.target.value });
                    flashSaved();
                  }}
                  className="cinema-input text-xs"
                >
                  <option value="" className="bg-[#0e0f17] text-white">System Default</option>
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId} className="bg-[#0e0f17] text-white">
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>
        )}

        {/* Clear local data */}
        <section className="glass-panel rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-rose-400" />
              Reset Local Session Data
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Clears stored preferences and saved room rejoin tokens on this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetAllData();
              flashSaved();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-rose-500/35 bg-rose-500/10 px-5 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20 transition-colors shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Local Data
          </button>
        </section>
      </div>
    </div>
  );
};
