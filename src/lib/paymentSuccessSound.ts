/**
 * Synthesized celebratory payment chime + haptic feedback + global event bus
 * for the full-screen payment confirmation overlay.
 * Uses pure Web Audio API so it works reliably offline and online with zero latency.
 */

export interface PaymentCelebrationPayload {
  amount: number;
  method: string;
  billNumber: string;
  customerName: string;
  isFullPaid: boolean;
  pendingBalance: number;
  offline?: boolean;
}

type PaymentCelebrationListener = (payload: PaymentCelebrationPayload) => void;

const listeners = new Set<PaymentCelebrationListener>();

export function subscribePaymentCelebration(listener: PaymentCelebrationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitPaymentCelebration(payload: PaymentCelebrationPayload): void {
  if (!Number.isFinite(payload.amount) || payload.amount <= 0) return;
  listeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // ignore subscriber errors
    }
  });
}

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockInstalled = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function primePaymentAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function installPaymentAudioUnlock(): void {
  if (audioUnlockInstalled || typeof window === 'undefined') return;
  audioUnlockInstalled = true;

  const unlock = () => {
    primePaymentAudio();
    if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchstart', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
  };

  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true, passive: true });
}

function playBellNote(
  ctx: AudioContext,
  master: GainNode,
  freq: number,
  startTime: number,
  duration: number,
  peakGain: number,
  harmonicBoost = 0.28
): void {
  // Primary warm sine tone
  const osc1 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(freq, startTime);

  gain1.gain.setValueAtTime(0.0001, startTime);
  gain1.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.014);
  gain1.gain.exponentialRampToValueAtTime(peakGain * 0.42, startTime + duration * 0.32);
  gain1.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc1.connect(gain1);
  gain1.connect(master);
  osc1.start(startTime);
  osc1.stop(startTime + duration + 0.03);

  // Shimmering bell overtone (2x frequency, slightly detuned for richness)
  const osc2 = ctx.createOscillator();
  const gain2 = ctx.createGain();
  osc2.type = 'triangle';
  osc2.frequency.setValueAtTime(freq * 2, startTime);
  osc2.detune.setValueAtTime(4, startTime);

  const overtonePeak = peakGain * harmonicBoost;
  gain2.gain.setValueAtTime(0.0001, startTime);
  gain2.gain.exponentialRampToValueAtTime(overtonePeak, startTime + 0.01);
  gain2.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.58);

  osc2.connect(gain2);
  gain2.connect(master);
  osc2.start(startTime);
  osc2.stop(startTime + duration * 0.62);
}

/**
 * Plays a rich, celebratory payment confirmation chime with warm harmonic bloom
 * and tactile mobile vibration.
 */
export function playPaymentSuccessChime(isFullPaid = true): void {
  // Subtle joyful haptic pattern on mobile devices
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(isFullPaid ? [35, 45, 80] : [30, 40, 45]);
    }
  } catch {
    // ignore unsupported vibrate
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const triggerSound = () => {
    try {
      const now = ctx.currentTime + 0.015;

      // Master bus with gentle low-pass warmth so highs stay crystalline, never harsh
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(6200, now);
      filter.Q.setValueAtTime(0.7, now);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.65, now);
      filter.connect(master);
      master.connect(ctx.destination);

      // Soft warm sub-bass bloom (C4 -> G4)
      const bass = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bass.type = 'sine';
      bass.frequency.setValueAtTime(261.63, now);
      bass.frequency.exponentialRampToValueAtTime(392.0, now + 0.28);
      bassGain.gain.setValueAtTime(0.0001, now);
      bassGain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
      bass.connect(bassGain);
      bassGain.connect(filter);
      bass.start(now);
      bass.stop(now + 0.56);

      // Rising celebratory chime sequence (C5 -> E5 -> G5 -> C6, + golden E6/G6 sparkle on full paid)
      const notes = isFullPaid
        ? [
            { freq: 523.25, offset: 0.0, dur: 0.32, gain: 0.22 }, // C5
            { freq: 659.25, offset: 0.075, dur: 0.34, gain: 0.24 }, // E5
            { freq: 783.99, offset: 0.15, dur: 0.38, gain: 0.26 }, // G5
            { freq: 1046.5, offset: 0.23, dur: 0.68, gain: 0.32 }, // C6 (bright anchor)
            { freq: 1318.51, offset: 0.28, dur: 0.58, gain: 0.16 }, // E6 shimmer
            { freq: 1567.98, offset: 0.34, dur: 0.62, gain: 0.13 }, // G6 sparkle
          ]
        : [
            { freq: 523.25, offset: 0.0, dur: 0.28, gain: 0.2 }, // C5
            { freq: 659.25, offset: 0.085, dur: 0.34, gain: 0.24 }, // E5
            { freq: 783.99, offset: 0.17, dur: 0.54, gain: 0.28 }, // G5
            { freq: 1046.5, offset: 0.26, dur: 0.55, gain: 0.2 }, // C6
          ];

      for (const n of notes) {
        playBellNote(ctx, filter, n.freq, now + n.offset, n.dur, n.gain, isFullPaid ? 0.32 : 0.24);
      }
    } catch {
      // audio playback unavailable
    }
  };

  if (ctx.state === 'suspended') {
    ctx.resume().then(triggerSound).catch(() => {});
  } else {
    triggerSound();
  }
}
