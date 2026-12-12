export type SoundEffect =
  | 'pet'
  | 'eat'
  | 'bath'
  | 'coin'
  | 'levelup'
  | 'notify'
  | 'checkin';

let audioCtx: AudioContext | null = null;
const mp3Cache = new Map<string, HTMLAudioElement>();

function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  delay = 0,
  volume = 0.08
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + delay;

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // ignore already disconnected nodes
    }
  };
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playClassicClip(clipNumber: 1 | 2 | 4 | 5 | 6, enabled: boolean): void {
  if (!enabled) return;
  try {
    const src = `./assets/qqpet13/sound/${clipNumber}.mp3`;
    let el = mp3Cache.get(src);
    if (!el) {
      el = new Audio(src);
      el.volume = 0.35;
      mp3Cache.set(src, el);
    }
    el.currentTime = 0;
    el.play().catch(() => {});
  } catch {
    // ignore playback restrictions
  }
}

export function playSound(effect: SoundEffect, enabled: boolean): void {
  if (!enabled) return;

  switch (effect) {
    case 'pet':
      playTone(660, 0.08, 'triangle', 0, 0.07);
      playTone(880, 0.1, 'triangle', 0.06, 0.07);
      break;
    case 'eat':
      playTone(420, 0.07, 'sine', 0, 0.08);
      playTone(540, 0.07, 'sine', 0.09, 0.08);
      playTone(620, 0.09, 'sine', 0.18, 0.08);
      break;
    case 'bath':
      playTone(520, 0.09, 'sine', 0, 0.06);
      playTone(740, 0.09, 'sine', 0.08, 0.06);
      playTone(980, 0.12, 'sine', 0.16, 0.05);
      break;
    case 'coin':
      playTone(987.77, 0.08, 'square', 0, 0.045);
      playTone(1318.5, 0.18, 'square', 0.08, 0.045);
      break;
    case 'checkin':
      playTone(587.3, 0.08, 'triangle', 0, 0.07);
      playTone(783.99, 0.09, 'triangle', 0.08, 0.07);
      playTone(1046.5, 0.16, 'triangle', 0.16, 0.07);
      break;
    case 'levelup':
      playTone(523.25, 0.1, 'triangle', 0, 0.08);
      playTone(659.25, 0.1, 'triangle', 0.1, 0.08);
      playTone(783.99, 0.1, 'triangle', 0.2, 0.08);
      playTone(1046.5, 0.24, 'triangle', 0.3, 0.09);
      break;
    case 'notify':
      playTone(784, 0.09, 'sine', 0, 0.06);
      playTone(1046.5, 0.12, 'sine', 0.09, 0.06);
      break;
  }
}
