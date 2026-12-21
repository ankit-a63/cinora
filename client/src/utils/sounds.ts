// Procedural Web Audio API micro-sounds, Ludo King-style dice & token SFX, and cinema ambience.
// Zero external asset downloads, cleanly muted via toggle/Preferences.

let audioCtx: AudioContext | null = null;
let ambientNodes: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

export function playUiSound(
  type: 'click' | 'join' | 'ready' | 'reaction' | 'countdown' | 'enter' | 'message',
  enabled: boolean
): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const playTone = (
    freq: number,
    endFreq: number,
    dur: number,
    gainPeak: number,
    delay = 0,
    wave: OscillatorType = 'sine'
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + delay);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
    }
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + delay + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + dur + 0.02);
  };

  switch (type) {
    case 'click':
      playTone(440, 320, 0.055, 0.035);
      break;
    case 'ready':
      playTone(440, 440, 0.12, 0.05);
      playTone(659.25, 659.25, 0.18, 0.05, 0.07);
      break;
    case 'join':
      playTone(392, 523.25, 0.18, 0.055);
      playTone(659.25, 783.99, 0.25, 0.045, 0.09);
      break;
    case 'reaction':
      playTone(580, 860, 0.11, 0.03);
      break;
    case 'message':
      playTone(520, 620, 0.08, 0.025);
      break;
    case 'countdown':
      playTone(523.25, 523.25, 0.14, 0.06, 0, 'triangle');
      break;
    case 'enter':
      playTone(261.63, 261.63, 0.55, 0.05, 0, 'sine');
      playTone(329.63, 329.63, 0.55, 0.04, 0.06, 'sine');
      playTone(392, 392, 0.65, 0.045, 0.12, 'sine');
      playTone(523.25, 523.25, 0.85, 0.04, 0.2, 'sine');
      break;
  }
}

/**
 * Ludo King-style synthesized audio effects (realistic wooden dice shake/clack, token hop, cut, home, win!)
 */
export function playLudoSound(
  kind: 'dice' | 'step' | 'unlock' | 'capture' | 'home' | 'win' | 'turn',
  enabled = true
): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  const tone = (
    freq: number,
    endFreq: number,
    dur: number,
    peak: number,
    delay = 0,
    wave: OscillatorType = 'triangle'
  ) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + delay);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
    g.gain.setValueAtTime(0.0001, now + delay);
    g.gain.exponentialRampToValueAtTime(peak, now + delay + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + dur + 0.02);
  };

  if (kind === 'dice') {
    // Realistic tumbling dice rattle: rapid wooden clack bursts slowing down
    const offsets = [0, 0.055, 0.11, 0.175, 0.245, 0.33, 0.425, 0.54];
    offsets.forEach((t, i) => {
      const pitch = 720 + Math.random() * 520;
      const vol = 0.095 * (1 - i * 0.06);
      // Short woody click via bandpass noise burst
      const len = Math.floor(ctx.sampleRate * 0.028);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let s = 0; s < len; s++) {
        ch[s] = (Math.random() * 2 - 1) * Math.exp(-s / (len * 0.22));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = pitch;
      filter.Q.value = 3.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol * 1.9, now + t);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.032);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now + t);
      // Subtle hollow die bounce body
      tone(pitch * 0.42, pitch * 0.28, 0.035, vol * 0.35, t, 'triangle');
    });
    return;
  }

  switch (kind) {
    case 'step':
      tone(540, 390, 0.06, 0.065, 0, 'sine');
      break;
    case 'unlock':
      tone(523.25, 659.25, 0.12, 0.075, 0, 'triangle');
      tone(783.99, 1046.5, 0.18, 0.065, 0.07, 'sine');
      break;
    case 'capture':
      tone(680, 180, 0.26, 0.09, 0, 'sawtooth');
      tone(220, 110, 0.3, 0.08, 0.08, 'triangle');
      break;
    case 'home':
      tone(523.25, 523.25, 0.14, 0.07, 0, 'sine');
      tone(659.25, 659.25, 0.14, 0.07, 0.09, 'sine');
      tone(783.99, 783.99, 0.2, 0.07, 0.18, 'sine');
      tone(1046.5, 1046.5, 0.32, 0.08, 0.27, 'triangle');
      break;
    case 'win':
      [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach((f, idx) => {
        tone(f, f, idx === 5 ? 0.55 : 0.16, 0.08, idx * 0.11, 'triangle');
      });
      break;
    case 'turn':
      tone(600, 740, 0.08, 0.035, 0, 'sine');
      break;
  }
}

export function setAmbientRoomHum(enabled: boolean): void {
  if (!enabled) {
    if (ambientNodes) {
      try {
        ambientNodes.gain.gain.exponentialRampToValueAtTime(
          0.0001,
          (audioCtx?.currentTime ?? 0) + 0.35
        );
        const src = ambientNodes.source;
        setTimeout(() => {
          try {
            src.stop();
          } catch {}
        }, 400);
      } catch {}
      ambientNodes = null;
    }
    return;
  }

  if (ambientNodes) return;
  const ctx = getCtx();
  if (!ctx) return;

  const bufferSize = ctx.sampleRate * 3;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 1.4;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 180;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 1.2);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();

  ambientNodes = { source, gain };
}
