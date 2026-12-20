import React, { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { CINEMA_THEMES, type CinemaThemeId } from '@shared/index';
import { usePreferences } from '../contexts/PreferencesContext';

const CinemaBackdrop = lazy(() => import('../three/CinemaBackdrop'));

export const ThemesPage: React.FC = () => {
  const { prefs, updatePrefs, playSound } = usePreferences();
  const [selectedId, setSelectedId] = useState<CinemaThemeId>(prefs.preferredTheme || 'classic');
  const selected = CINEMA_THEMES.find((t) => t.id === selectedId) ?? CINEMA_THEMES[0];

  const setDefault = (id: CinemaThemeId) => {
    playSound('click');
    updatePrefs({ preferredTheme: id });
  };

  return (
    <div className="min-h-screen pt-28 pb-20 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-400">
              3D Environments
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
              Explore Cinema Themes
            </h1>
          </div>
          <p className="max-w-sm text-sm text-zinc-400">
            Preview all six live WebGL auditoriums, adjust your lighting mood, and launch directly
            into a private room.
          </p>
        </div>

        {/* Live 3D Theme Stage */}
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[2rem] border border-white/12 bg-[#080910] shadow-2xl">
          <Suspense fallback={<div className="h-full w-full bg-[#080910]" />}>
            <CinemaBackdrop
              themeId={selected.id}
              quality={prefs.graphicsQuality}
              reducedMotion={prefs.reducedMotion}
              interactiveParallax
              showScreen
              screenLabel={selected.name.toUpperCase()}
            />
          </Suspense>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 p-6 sm:p-8 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-lg">
              <div className="flex flex-wrap gap-2">
                {selected.moodTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-white/10 border border-white/10 px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-zinc-200 backdrop-blur"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                {selected.name}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-300">{selected.description}</p>
            </div>

            <div className="pointer-events-auto flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setDefault(selected.id)}
                className="btn-secondary !py-2.5 !px-5 text-xs"
              >
                {prefs.preferredTheme === selected.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" /> Default Theme
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" /> Set Default
                  </>
                )}
              </button>
              <Link
                to={`/create?theme=${selected.id}`}
                className="btn-primary !py-2.5 !px-5 text-xs"
              >
                Create Room Here
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Selector grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {CINEMA_THEMES.map((t) => {
            const active = t.id === selected.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  playSound('click');
                  setSelectedId(t.id);
                }}
                className={`text-left rounded-2xl border p-5 transition-all ${
                  active
                    ? 'border-violet-400/70 bg-white/[0.08] shadow-glow'
                    : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3.5 w-3.5 rounded-full ring-2 ring-white/15"
                      style={{ backgroundColor: t.accentHex }}
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full ring-2 ring-white/15"
                      style={{ backgroundColor: t.secondaryHex }}
                    />
                  </div>
                  {prefs.preferredTheme === t.id && (
                    <span className="text-[10px] font-mono text-emerald-300 uppercase">Default</span>
                  )}
                </div>
                <h3 className="font-display text-base font-semibold text-white">{t.name}</h3>
                <p className="mt-1 text-xs text-zinc-400">{t.tagline}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
