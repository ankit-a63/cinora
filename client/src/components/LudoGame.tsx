import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { motion } from 'framer-motion';
import { RotateCcw, Star, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { playLudoSound } from '../utils/sounds';

export type LudoColor = 'red' | 'blue';

export interface LudoState {
  tokens: Record<LudoColor, [number, number, number, number]>; // -1 = base, 0..50 = outer track, 51..55 = home run, 56 = home
  turn: LudoColor;
  dice: number | null;
  phase: 'roll' | 'move';
  sixStreak: number;
  winner: LudoColor | null;
  lastEvent: string;
  eventSeq: number;
  sfx: 'none' | 'dice' | 'step' | 'unlock' | 'capture' | 'home' | 'win';
}

const INITIAL_LUDO_STATE: LudoState = {
  tokens: {
    red: [-1, -1, -1, -1],
    blue: [-1, -1, -1, -1],
  },
  turn: 'red',
  dice: null,
  phase: 'roll',
  sixStreak: 0,
  winner: null,
  lastEvent: 'Red rolls first! Roll a 6 to bring a token out.',
  eventSeq: 0,
  sfx: 'none',
};

// Classic 52-square clockwise Ludo King outer track [row, col] on a 15x15 grid
const OUTER_TRACK: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

const START_INDEX: Record<LudoColor, number> = {
  red: 0,   // [6, 1]
  blue: 26, // [8, 13] — opposite corner like classic 2-player Ludo King!
};

const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const HOME_RUN: Record<LudoColor, [number, number][]> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
};

const BASE_SLOTS: Record<LudoColor, [number, number][]> = {
  red: [[1.6, 1.6], [1.6, 3.6], [3.6, 1.6], [3.6, 3.6]],
  blue: [[10.6, 10.6], [10.6, 12.6], [12.6, 10.6], [12.6, 12.6]],
};

const HOME_FINISH_OFFSET: Record<LudoColor, [number, number][]> = {
  red: [[6.55, 6.25], [7.45, 6.25], [6.85, 6.55], [7.15, 6.55]],
  blue: [[6.55, 7.75], [7.45, 7.75], [6.85, 7.45], [7.15, 7.45]],
};

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[26, 26], [74, 74]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[26, 24], [74, 24], [26, 50], [74, 50], [26, 76], [74, 76]],
};

function getTrackIndex(color: LudoColor, pos: number): number | null {
  if (pos < 0 || pos > 50) return null;
  return (START_INDEX[color] + pos) % 52;
}

function getTokenCoord(color: LudoColor, pos: number, tokenIdx: number): [number, number] {
  if (pos === -1) return BASE_SLOTS[color][tokenIdx];
  if (pos >= 0 && pos <= 50) {
    const idx = (START_INDEX[color] + pos) % 52;
    return OUTER_TRACK[idx];
  }
  if (pos >= 51 && pos <= 55) {
    return HOME_RUN[color][pos - 51];
  }
  return HOME_FINISH_OFFSET[color][tokenIdx];
}

function getMovableIndices(tokens: [number, number, number, number], dice: number): number[] {
  const out: number[] = [];
  tokens.forEach((pos, idx) => {
    if (pos === -1 && dice === 6) out.push(idx);
    else if (pos >= 0 && pos < 56 && pos + dice <= 56) out.push(idx);
  });
  return out;
}

const DiceFace: React.FC<{ value: number | null; rolling: boolean }> = ({ value, rolling }) => {
  const pips = value ? PIP_LAYOUTS[value] || [] : [];
  return (
    <motion.div
      animate={
        rolling
          ? { rotate: [0, 120, 260, 360], scale: [1, 1.15, 0.94, 1] }
          : { rotate: 0, scale: 1 }
      }
      transition={{ duration: rolling ? 0.52 : 0.18, ease: 'easeOut' }}
      className="relative h-14 w-14 rounded-2xl bg-gradient-to-br from-white via-zinc-100 to-zinc-300 shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_2px_4px_rgba(255,255,255,0.9)] border border-white/80"
    >
      {pips.map(([x, y], i) => (
        <span
          key={i}
          className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-inner ${
            value === 1 ? 'bg-rose-600' : 'bg-[#161722]'
          }`}
          style={{ left: `${x}%`, top: `${y}%` }}
        />
      ))}
      {!value && (
        <span className="flex h-full w-full items-center justify-center text-xs font-mono font-bold text-zinc-500">
          ROLL
        </span>
      )}
    </motion.div>
  );
};

interface LudoGameProps {
  socket: any;
  myColor: LudoColor;
  myName: string;
  partnerName: string;
  onClose?: () => void;
}

export const LudoGame: React.FC<LudoGameProps> = ({
  socket,
  myColor,
  myName,
  partnerName,
  onClose,
}) => {
  const [state, setState] = useState<LudoState>(INITIAL_LUDO_STATE);
  const [rolling, setRolling] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const lastSeqRef = useRef<number>(0);
  const autoMoveRef = useRef<number | null>(null);

  const isMyTurn = !state.winner && state.turn === myColor;
  const redName = myColor === 'red' ? myName : partnerName;
  const blueName = myColor === 'blue' ? myName : partnerName;

  const pushState = useCallback(
    (next: LudoState) => {
      lastSeqRef.current = next.eventSeq;
      setState(next);
      if (socket) {
        socket.emit('ludo:state', { state: next });
      }
    },
    [socket]
  );

  // Subscribe to real-time Ludo moves from partner
  useEffect(() => {
    if (!socket) return;
    const onLudoState = (payload: { state?: LudoState }) => {
      const incoming = payload?.state;
      if (!incoming || typeof incoming.eventSeq !== 'number') return;
      if (incoming.eventSeq <= lastSeqRef.current) return;
      lastSeqRef.current = incoming.eventSeq;
      setState(incoming);

      if (incoming.sfx && incoming.sfx !== 'none') {
        playLudoSound(incoming.sfx, sfxEnabled);
      }
      if (incoming.sfx === 'dice') {
        setRolling(true);
        window.setTimeout(() => setRolling(false), 520);
      }
      if (incoming.winner) {
        confetti({
          particleCount: 80,
          spread: 75,
          origin: { y: 0.6 },
          colors: incoming.winner === 'red' ? ['#f43f5e', '#fb7185', '#fde68a'] : ['#38bdf8', '#60a5fa', '#a78bfa'],
        });
      }
    };

    socket.on('ludo:state', onLudoState);
    return () => {
      socket.off('ludo:state', onLudoState);
    };
  }, [socket, sfxEnabled]);

  const executeMove = useCallback(
    (color: LudoColor, tokenIdx: number, current: LudoState) => {
      if (current.dice === null || current.winner) return;
      const dice = current.dice;
      const myTokens = [...current.tokens[color]] as [number, number, number, number];
      const oppColor: LudoColor = color === 'red' ? 'blue' : 'red';
      const oppTokens = [...current.tokens[oppColor]] as [number, number, number, number];

      const oldPos = myTokens[tokenIdx];
      let nextPos = oldPos;
      let sfx: LudoState['sfx'] = 'step';
      let extraTurn = dice === 6;
      let eventText = `${color === 'red' ? redName : blueName} moved token ${tokenIdx + 1} by ${dice}.`;

      if (oldPos === -1 && dice === 6) {
        nextPos = 0;
        sfx = 'unlock';
        extraTurn = true;
        eventText = `${color === 'red' ? redName : blueName} unlocked a token! Roll again!`;
      } else if (oldPos >= 0 && oldPos + dice <= 56) {
        nextPos = oldPos + dice;
        // Check capture on outer track
        const landedTrackIdx = getTrackIndex(color, nextPos);
        if (landedTrackIdx !== null && !SAFE_TRACK_INDICES.has(landedTrackIdx)) {
          let captured = false;
          oppTokens.forEach((opPos, opIdx) => {
            const opTrack = getTrackIndex(oppColor, opPos);
            if (opTrack === landedTrackIdx) {
              oppTokens[opIdx] = -1;
              captured = true;
            }
          });
          if (captured) {
            sfx = 'capture';
            extraTurn = true;
            eventText = `${color === 'red' ? redName : blueName} CUT ${oppColor === 'red' ? redName : blueName}'s token! Bonus turn!`;
          }
        }
        if (nextPos === 56) {
          sfx = 'home';
          extraTurn = true;
          eventText = `${color === 'red' ? redName : blueName} reached HOME! Bonus turn!`;
        }
      } else {
        return;
      }

      myTokens[tokenIdx] = nextPos;
      const nextTokens = {
        ...current.tokens,
        [color]: myTokens,
        [oppColor]: oppTokens,
      };

      const won = myTokens.every((p) => p === 56);
      if (won) {
        sfx = 'win';
        eventText = `🏆 ${color === 'red' ? redName : blueName} WINS the game!`;
        confetti({
          particleCount: 95,
          spread: 80,
          origin: { y: 0.58 },
          colors: ['#8b5cf6', '#38bdf8', '#f43f5e', '#fde68a'],
        });
      }

      const nextTurn: LudoColor = won ? color : extraTurn ? color : oppColor;
      playLudoSound(sfx, sfxEnabled);

      pushState({
        tokens: nextTokens,
        turn: nextTurn,
        dice: null,
        phase: 'roll',
        sixStreak: extraTurn && dice === 6 ? current.sixStreak : 0,
        winner: won ? color : null,
        lastEvent: eventText,
        eventSeq: current.eventSeq + 1,
        sfx,
      });
    },
    [redName, blueName, pushState, sfxEnabled]
  );

  const handleRoll = () => {
    if (!isMyTurn || state.phase !== 'roll' || rolling || state.winner) return;
    setRolling(true);
    playLudoSound('dice', sfxEnabled);

    const rolled = Math.floor(Math.random() * 6) + 1;

    window.setTimeout(() => {
      setRolling(false);
      const oppColor: LudoColor = myColor === 'red' ? 'blue' : 'red';
      const nextStreak = rolled === 6 ? state.sixStreak + 1 : 0;

      // Authentic Ludo King rule: 3 consecutive 6s cancel turn!
      if (nextStreak >= 3) {
        const next: LudoState = {
          ...state,
          dice: rolled,
          turn: oppColor,
          phase: 'roll',
          sixStreak: 0,
          lastEvent: `Three 6s in a row! ${myName}'s turn is skipped.`,
          eventSeq: state.eventSeq + 1,
          sfx: 'dice',
        };
        pushState(next);
        return;
      }

      const movable = getMovableIndices(state.tokens[myColor], rolled);

      if (movable.length === 0) {
        const next: LudoState = {
          ...state,
          dice: rolled,
          turn: oppColor,
          phase: 'roll',
          sixStreak: 0,
          lastEvent: `${myName} rolled ${rolled} — no valid move.`,
          eventSeq: state.eventSeq + 1,
          sfx: 'dice',
        };
        pushState(next);
        return;
      }

      const next: LudoState = {
        ...state,
        dice: rolled,
        phase: 'move',
        sixStreak: nextStreak,
        lastEvent:
          movable.length === 1
            ? `${myName} rolled ${rolled}! Moving token…`
            : `${myName} rolled ${rolled}! Pick a glowing token.`,
        eventSeq: state.eventSeq + 1,
        sfx: 'dice',
      };
      pushState(next);

      // Like Ludo King: if only ONE token can move, auto-move smoothly after 480ms!
      if (movable.length === 1) {
        if (autoMoveRef.current) window.clearTimeout(autoMoveRef.current);
        autoMoveRef.current = window.setTimeout(() => {
          executeMove(myColor, movable[0], next);
        }, 480);
      }
    }, 520);
  };

  useEffect(() => {
    return () => {
      if (autoMoveRef.current) window.clearTimeout(autoMoveRef.current);
    };
  }, []);

  const handleReset = () => {
    const fresh: LudoState = {
      ...INITIAL_LUDO_STATE,
      eventSeq: state.eventSeq + 1,
      lastEvent: 'New match started! Red rolls first.',
      sfx: 'none',
    };
    pushState(fresh);
    playLudoSound('turn', sfxEnabled);
  };

  const movableSet = useMemo(() => {
    if (!isMyTurn || state.phase !== 'move' || state.dice === null) return new Set<number>();
    return new Set(getMovableIndices(state.tokens[myColor], state.dice));
  }, [isMyTurn, state.phase, state.dice, state.tokens, myColor]);

  // Pre-build quick lookup sets for board coloring
  const starCells = useMemo(() => {
    const s = new Set<string>();
    SAFE_TRACK_INDICES.forEach((idx) => {
      const [r, c] = OUTER_TRACK[idx];
      s.add(`${r}-${c}`);
    });
    return s;
  }, []);

  const renderCellBg = (r: number, c: number): string => {
    // 4 Home Yards (6x6 corners)
    if (r < 6 && c < 6) return 'bg-rose-600/80';
    if (r < 6 && c > 8) return 'bg-emerald-700/70';
    if (r > 8 && c < 6) return 'bg-amber-600/70';
    if (r > 8 && c > 8) return 'bg-sky-600/80';

    // Home Run Columns
    if (r === 7 && c >= 1 && c <= 5) return 'bg-rose-500/80';
    if (r === 7 && c >= 9 && c <= 13) return 'bg-sky-500/80';
    if (c === 7 && r >= 1 && r <= 5) return 'bg-emerald-600/70';
    if (c === 7 && r >= 9 && r <= 13) return 'bg-amber-500/70';

    // Starting squares
    if (r === 6 && c === 1) return 'bg-rose-500/90';
    if (r === 8 && c === 13) return 'bg-sky-500/90';
    if (r === 1 && c === 8) return 'bg-emerald-600/85';
    if (r === 13 && c === 6) return 'bg-amber-500/85';

    // Center 3x3 finish zone
    if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return 'bg-[#121322]';

    // Outer white-charcoal classic cells
    return 'bg-[#f4f4f8]/92';
  };

  return (
    <div className="relative w-full max-w-[540px] mx-auto glass-panel rounded-3xl p-3 sm:p-4 border border-white/15 shadow-2xl select-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="text-xl">🎲</span>
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-white leading-tight">
              CINORA Ludo
            </h2>
            <p className="text-[10px] font-mono text-zinc-400">
              You are <span className={myColor === 'red' ? 'text-rose-400 font-semibold' : 'text-sky-400 font-semibold'}>{myColor.toUpperCase()}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSfxEnabled((v) => !v)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/5 text-zinc-200 hover:bg-white/10"
            title={sfxEnabled ? 'Mute dice & sound effects' : 'Enable sound effects'}
          >
            {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5 text-zinc-500" />}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/5 text-zinc-200 hover:bg-white/10"
            title="Restart Ludo game"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/5 text-zinc-200 hover:bg-white/10"
              aria-label="Close Ludo"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Turn / Event Banner */}
      <div className="my-2.5 flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs">
        <span className="truncate text-zinc-200">{state.lastEvent}</span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold ${
            state.turn === 'red'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
              : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
          }`}
        >
          {state.winner ? 'DONE' : isMyTurn ? 'YOUR TURN' : `${state.turn.toUpperCase()}'S TURN`}
        </span>
      </div>

      {/* Classic 15x15 Ludo Board */}
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border-2 border-white/20 bg-[#0b0c14] shadow-inner">
        {/* Grid Cells */}
        <div className="grid grid-cols-15 grid-rows-15 h-full w-full" style={{ gridTemplateColumns: 'repeat(15, 1fr)', gridTemplateRows: 'repeat(15, 1fr)' }}>
          {Array.from({ length: 15 }).map((_, r) =>
            Array.from({ length: 15 }).map((__, c) => {
              const key = `${r}-${c}`;
              const isStar = starCells.has(key);
              const inTrack = !(r < 6 && c < 6) && !(r < 6 && c > 8) && !(r > 8 && c < 6) && !(r > 8 && c > 8) && !(r >= 6 && r <= 8 && c >= 6 && c <= 8);
              return (
                <div
                  key={key}
                  className={`${renderCellBg(r, c)} ${inTrack ? 'border-[0.5px] border-black/25' : ''} flex items-center justify-center`}
                >
                  {isStar && <Star className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-black/45 fill-black/15" />}
                </div>
              );
            })
          )}
        </div>

        {/* Clean Inner White Home Base Boxes */}
        <div className="pointer-events-none absolute top-[6.67%] left-[6.67%] h-[26.67%] w-[26.67%] rounded-xl bg-white/95 shadow-inner border-2 border-rose-700/40" />
        <div className="pointer-events-none absolute top-[6.67%] right-[6.67%] h-[26.67%] w-[26.67%] rounded-xl bg-white/95 shadow-inner border-2 border-emerald-800/35 flex items-center justify-center">
          <span className="text-[9px] font-mono font-bold text-emerald-800/40">2P</span>
        </div>
        <div className="pointer-events-none absolute bottom-[6.67%] left-[6.67%] h-[26.67%] w-[26.67%] rounded-xl bg-white/95 shadow-inner border-2 border-amber-700/35 flex items-center justify-center">
          <span className="text-[9px] font-mono font-bold text-amber-800/40">MODE</span>
        </div>
        <div className="pointer-events-none absolute bottom-[6.67%] right-[6.67%] h-[26.67%] w-[26.67%] rounded-xl bg-white/95 shadow-inner border-2 border-sky-700/40" />

        {/* Base Socket Circles */}
        {(['red', 'blue'] as LudoColor[]).map((clr) =>
          BASE_SLOTS[clr].map(([br, bc], idx) => (
            <div
              key={`slot-${clr}-${idx}`}
              className={`pointer-events-none absolute h-[6%] w-[6%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                clr === 'red' ? 'border-rose-400/70 bg-rose-100' : 'border-sky-400/70 bg-sky-100'
              }`}
              style={{ top: `${((br + 0.5) / 15) * 100}%`, left: `${((bc + 0.5) / 15) * 100}%` }}
            />
          ))
        )}

        {/* Center Winning Triangles */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute top-[40%] left-[40%] h-[20%] w-[20%]">
          <polygon points="0,0 50,50 0,100" fill="#e11d48" />
          <polygon points="0,0 100,0 50,50" fill="#059669" />
          <polygon points="100,0 100,100 50,50" fill="#0284c7" />
          <polygon points="0,100 100,100 50,50" fill="#d97706" />
          <circle cx="50" cy="50" r="10" fill="#ffffff" fillOpacity="0.9" />
        </svg>

        {/* Animated Playable Tokens (Red & Blue) */}
        {(['red', 'blue'] as LudoColor[]).map((clr) =>
          state.tokens[clr].map((pos, idx) => {
            const [r, c] = getTokenCoord(clr, pos, idx);
            // Offset slightly if multiple same-color tokens stack on same square
            const stackPeers = state.tokens[clr]
              .map((p, i) => (p === pos && pos !== -1 && pos !== 56 ? i : -1))
              .filter((i) => i !== -1);
            const stackOffsetIdx = stackPeers.indexOf(idx);
            const ox = stackPeers.length > 1 ? (stackOffsetIdx - (stackPeers.length - 1) / 2) * 1.1 : 0;
            const oy = stackPeers.length > 1 ? (stackOffsetIdx % 2 === 0 ? -0.6 : 0.6) : 0;

            const clickable = clr === myColor && movableSet.has(idx);

            return (
              <motion.button
                key={`${clr}-${idx}`}
                type="button"
                disabled={!clickable}
                onClick={() => clickable && executeMove(myColor, idx, state)}
                animate={{
                  top: `${((r + 0.5) / 15) * 100 + oy}%`,
                  left: `${((c + 0.5) / 15) * 100 + ox}%`,
                  scale: clickable ? [1, 1.24, 1] : 1,
                }}
                transition={{
                  top: { type: 'spring', stiffness: 360, damping: 28 },
                  left: { type: 'spring', stiffness: 360, damping: 28 },
                  scale: clickable ? { duration: 0.75, repeat: Infinity } : { duration: 0.15 },
                }}
                className={`absolute h-[5.8%] w-[5.8%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-[0_4px_10px_rgba(0,0,0,0.55)] flex items-center justify-center transition-shadow ${
                  clr === 'red'
                    ? 'bg-gradient-to-br from-rose-400 via-rose-600 to-red-800 border-white'
                    : 'bg-gradient-to-br from-sky-300 via-sky-500 to-blue-800 border-white'
                } ${
                  clickable
                    ? 'z-30 cursor-pointer ring-4 ring-amber-300/90 shadow-[0_0_18px_rgba(252,211,77,0.9)]'
                    : 'z-20 cursor-default'
                }`}
                aria-label={`${clr} token ${idx + 1}`}
              >
                <span className="h-[42%] w-[42%] rounded-full bg-white/85" />
              </motion.button>
            );
          })
        )}

        {/* Winner Overlay */}
        {state.winner && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm text-center p-4">
            <Trophy className="h-12 w-12 text-amber-300 mb-2 drop-shadow-lg" />
            <h3 className="font-display text-2xl font-bold text-white">
              {state.winner === 'red' ? redName : blueName} Wins!
            </h3>
            <p className="text-xs text-zinc-300 mt-1">All 4 tokens reached Home!</p>
            <button type="button" onClick={handleReset} className="btn-primary !py-2 !px-6 text-xs mt-4">
              Play Again
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls: Player Pills + Tumbling Dice */}
      <div className="mt-3 flex items-center justify-between gap-2">
        {/* Red Player */}
        <div
          className={`flex-1 rounded-2xl border px-2.5 py-2 text-left transition-all ${
            state.turn === 'red' && !state.winner
              ? 'border-rose-400/70 bg-rose-500/15 shadow-[0_0_20px_-6px_rgba(244,63,94,0.6)]'
              : 'border-white/10 bg-white/[0.03]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            <span className="truncate text-xs font-semibold text-white">{redName}</span>
          </div>
          <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
            Home: {state.tokens.red.filter((p) => p === 56).length}/4
          </p>
        </div>

        {/* Interactive Dice Button */}
        <button
          type="button"
          onClick={handleRoll}
          disabled={!isMyTurn || state.phase !== 'roll' || rolling || Boolean(state.winner)}
          className={`relative shrink-0 rounded-2xl p-1 transition-transform active:scale-95 ${
            isMyTurn && state.phase === 'roll' && !state.winner
              ? 'cursor-pointer ring-2 ring-violet-400/80 shadow-[0_0_24px_rgba(124,58,237,0.55)]'
              : 'opacity-70 cursor-not-allowed'
          }`}
          title={isMyTurn && state.phase === 'roll' ? 'Click to roll dice!' : 'Wait for your turn'}
        >
          <DiceFace value={state.dice} rolling={rolling} />
        </button>

        {/* Blue Player */}
        <div
          className={`flex-1 rounded-2xl border px-2.5 py-2 text-right transition-all ${
            state.turn === 'blue' && !state.winner
              ? 'border-sky-400/70 bg-sky-500/15 shadow-[0_0_20px_-6px_rgba(56,189,248,0.6)]'
              : 'border-white/10 bg-white/[0.03]'
          }`}
        >
          <div className="flex items-center justify-end gap-1.5">
            <span className="truncate text-xs font-semibold text-white">{blueName}</span>
            <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
          </div>
          <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
            Home: {state.tokens.blue.filter((p) => p === 56).length}/4
          </p>
        </div>
      </div>
    </div>
  );
};
