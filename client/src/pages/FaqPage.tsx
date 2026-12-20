import React, { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';

const ALL_FAQS = [
  {
    cat: 'Rooms',
    q: 'Do we need accounts or subscriptions?',
    a: 'No. Pick a display name and avatar, create a private room, and share the 6-character code or link.',
  },
  {
    cat: 'Rooms',
    q: 'Can a third person join our room?',
    a: 'No. Every CINORA room is hard-capped at two participants on both the REST API and Socket.IO server. A third person receives a ROOM_FULL notice. Returning members with their existing session token can always rejoin seamlessly.',
  },
  {
    cat: 'Rooms',
    q: 'How long does a room stay active?',
    a: 'By default, rooms remain active for 12 hours (configurable via ROOM_EXPIRY_HOURS in server/.env). Once expired, the server automatically cleans up the room and any uploaded files.',
  },
  {
    cat: 'Video & Audio',
    q: 'Why isn’t my partner’s video connecting across different networks?',
    a: 'On local networks or standard NATs, public STUN servers work out of the box. Across strict corporate firewalls or mobile carrier symmetric NATs, configure a TURN relay server using TURN_URLS, TURN_USERNAME, and TURN_CREDENTIAL in server/.env.',
  },
  {
    cat: 'Video & Audio',
    q: 'Can I switch cameras on mobile?',
    a: 'Yes. When multiple video inputs are detected on your phone or laptop, a Switch Camera button appears in the bottom cinema dock.',
  },
  {
    cat: 'Playback',
    q: 'How does movie synchronization avoid loops and drift?',
    a: 'CINORA uses monotonic sequence numbers, NTP-style clock offset estimation, a remote-event suppression window to prevent ping-pong loops, and gentle playback-rate nudging when drift sits between 0.25s and 1.2s.',
  },
  {
    cat: 'Playback',
    q: 'Why do some YouTube links say embedding is restricted?',
    a: 'Some video owners disable third-party embedding. CINORA respects the official YouTube IFrame API rules and shows a clean fallback link — or you can click Mirror Screen to watch together live.',
  },
  {
    cat: 'Playback',
    q: 'Can we load subtitles with uploaded movies?',
    a: 'Yes! Once an HTML5 video is loaded, open the Media tab in the side drawer and upload a .vtt or .srt subtitle file. SRT files are automatically converted to WebVTT on the server.',
  },
  {
    cat: 'Performance',
    q: 'My laptop gets warm with 3D graphics. What should I do?',
    a: 'Visit Settings and switch Graphics Quality to Balanced or Lite (2D Ambient). Lite mode replaces the WebGL scene with a lightweight CSS lighting backdrop while keeping all watch-party features active.',
  },
];

export const FaqPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_FAQS;
    return ALL_FAQS.filter(
      (f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q) || f.cat.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div className="min-h-screen pt-28 pb-24 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-10">
        <div className="text-center space-y-3">
          <p className="font-mono text-xs uppercase tracking-[0.22em] text-sky-400">Help Center</p>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold text-white tracking-tight">
            Frequently Asked Questions
          </h1>
          <p className="text-sm text-zinc-400">
            Everything you need to know about rooms, WebRTC privacy, playback sync, and setup.
          </p>
        </div>

        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search rooms, WebRTC, TURN, subtitles, YouTube…"
            className="cinema-input pl-11"
          />
        </div>

        <div className="divide-y divide-white/10 border-y border-white/10">
          {filtered.map((item, idx) => {
            const expanded = openIdx === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenIdx(expanded ? null : idx)}
                  aria-expanded={expanded}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left"
                >
                  <div>
                    <span className="block font-mono text-[10px] uppercase tracking-widest text-violet-400 mb-1">
                      {item.cat}
                    </span>
                    <span className="font-medium text-sm sm:text-base text-zinc-100">{item.q}</span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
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
          {filtered.length === 0 && (
            <p className="py-10 text-center text-sm text-zinc-500">
              No matching answers found for “{query}”.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
