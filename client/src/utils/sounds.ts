// Procedural Web Audio API micro-sounds and subtle cinema ambience.
// Zero external asset downloads, cleanly muted via Preferences.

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
  const playTone = (freq: number, endFreq: number, dur: number, gainPeak: number, delay = 0, wave: OscillatorType = 'sine') => {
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
          } catch {
            // ignore
          }
        }, 400);
      } catch {
        // ignore
      }
      ambientNodes = null;
    }
    return;
  }

  if (ambientNodes) return;
  const ctx = getCtx();
  if (!ctx) return;

  // Soft low-passed brown/pink theater room tone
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
