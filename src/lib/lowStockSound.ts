/**
 * Audible Low-Stock Alert Engine (Web Audio API).
 * Synthesizes a clear, unmistakable warning chime whenever product inventory
 * (or a tracked product size) drops below its minimum stock threshold.
 * Uses a persistent AudioContext unlocked on first user gesture so real-time
 * Firestore inventory updates play reliably on desktop and mobile browsers.
 */

const LOW_STOCK_SOUND_KEY = 'slp_low_stock_sound_enabled_v1';
const LOW_STOCK_VOLUME_KEY = 'slp_low_stock_sound_volume_v1';
const SOUND_PREF_EVENT = 'slp-low-stock-sound-pref-changed';
const VOLUME_PREF_EVENT = 'slp-low-stock-sound-volume-changed';
const DEFAULT_ALARM_VOLUME = 75;

let sharedAudioCtx: AudioContext | null = null;
let unlockInstalled = false;
let lastPlayedAtMs = 0;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return ctor || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks the shared Web Audio context on the user's first tap, click, or keypress
 * so subsequent real-time stock threshold drops can play audio without autoplay blocking.
 */
export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || unlockInstalled) {
    return () => {};
  }
  unlockInstalled = true;

  const unlock = () => {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (ctx.state === 'running') {
      cleanup();
    }
  };

  const events: Array<keyof WindowEventMap> = ['pointerdown', 'touchstart', 'keydown'];
  const cleanup = () => {
    events.forEach((evt) => window.removeEventListener(evt, unlock, true));
  };

  events.forEach((evt) => window.addEventListener(evt, unlock, { capture: true, passive: true }));
  return () => {
    cleanup();
    unlockInstalled = false;
  };
}

export function isLowStockSoundEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(LOW_STOCK_SOUND_KEY);
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setLowStockSoundEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOW_STOCK_SOUND_KEY, enabled ? '1' : '0');
    }
  } catch {
    // ignore storage restriction
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOUND_PREF_EVENT, { detail: { enabled } }));
  }
}

export function subscribeLowStockSoundPref(listener: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const detail = (evt as CustomEvent<{ enabled?: boolean }>).detail;
    listener(typeof detail?.enabled === 'boolean' ? detail.enabled : isLowStockSoundEnabled());
  };
  const onStorage = (evt: StorageEvent) => {
    if (evt.key === LOW_STOCK_SOUND_KEY) {
      listener(isLowStockSoundEnabled());
    }
  };
  window.addEventListener(SOUND_PREF_EVENT, handler);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SOUND_PREF_EVENT, handler);
    window.removeEventListener('storage', onStorage);
  };
}

export function clampAlarmVolume(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_ALARM_VOLUME;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function getLowStockSoundVolume(): number {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_ALARM_VOLUME;
    const raw = localStorage.getItem(LOW_STOCK_VOLUME_KEY);
    if (raw === null) return DEFAULT_ALARM_VOLUME;
    return clampAlarmVolume(Number(raw));
  } catch {
    return DEFAULT_ALARM_VOLUME;
  }
}

export function setLowStockSoundVolume(volume: number): number {
  const clamped = clampAlarmVolume(volume);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOW_STOCK_VOLUME_KEY, String(clamped));
    }
  } catch {
    // ignore storage restriction
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VOLUME_PREF_EVENT, { detail: { volume: clamped } }));
  }
  return clamped;
}

export function subscribeLowStockSoundVolume(listener: (volume: number) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const detail = (evt as CustomEvent<{ volume?: number }>).detail;
    listener(typeof detail?.volume === 'number' ? clampAlarmVolume(detail.volume) : getLowStockSoundVolume());
  };
  const onStorage = (evt: StorageEvent) => {
    if (evt.key === LOW_STOCK_VOLUME_KEY) {
      listener(getLowStockSoundVolume());
    }
  };
  window.addEventListener(VOLUME_PREF_EVENT, handler);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(VOLUME_PREF_EVENT, handler);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Maps a 0..100 user volume slider percentage to a perceptual Web Audio gain multiplier
 * where 75% ~= 1.0x reference gain and 100% ~= 1.6x boost without clipping.
 */
export function volumePercentToGainScale(volumePercent: number): number {
  const clamped = clampAlarmVolume(volumePercent);
  if (clamped <= 0) return 0;
  const normalized = clamped / 100;
  return Math.pow(normalized, 1.35) * 1.65;
}

function scheduleTone(
  ctx: AudioContext,
  startTime: number,
  duration: number,
  freqHz: number,
  peakGain: number,
  wave: OscillatorType = 'triangle'
): void {
  const safePeak = Math.max(0.0005, Math.min(0.65, peakGain));
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc.type = wave;
  osc.frequency.setValueAtTime(freqHz, startTime);

  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freqHz * 2, startTime);
  overtoneGain.gain.setValueAtTime(0.22, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(safePeak, startTime + 0.018);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, safePeak * 0.65), startTime + duration * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  overtone.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  overtone.start(startTime);
  osc.stop(startTime + duration + 0.02);
  overtone.stop(startTime + duration + 0.02);
}

export interface LowStockSoundOptions {
  /** 'critical' plays a double-pulse tone for out-of-stock (0 units); 'low' plays a 3-note warning chime. */
  severity?: 'low' | 'critical';
  /** Bypass cooldown and preference check (used for manual "Test Sound" preview). */
  force?: boolean;
  /** Optional explicit volume override (0-100). Defaults to user's saved volume setting. */
  volume?: number;
}

/**
 * Plays a distinct audible warning sound when inventory drops below minimum threshold.
 */
export async function playLowStockAlertSound(options: LowStockSoundOptions = {}): Promise<boolean> {
  const { severity = 'low', force = false, volume } = options;

  if (!force && !isLowStockSoundEnabled()) {
    return false;
  }

  const effectiveVolume = typeof volume === 'number' ? clampAlarmVolume(volume) : getLowStockSoundVolume();
  const gainScale = volumePercentToGainScale(effectiveVolume);
  if (gainScale <= 0) {
    return false;
  }

  const nowMs = Date.now();
  if (!force && nowMs - lastPlayedAtMs < 2500) {
    return false;
  }
  lastPlayedAtMs = nowMs;

  // Gentle mobile vibration paired with the audible tone
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(severity === 'critical' ? [220, 80, 220, 80, 180] : [160, 70, 160]);
    }
  } catch {
    // ignore unsupported vibration API
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const t0 = ctx.currentTime + 0.01;
    if (severity === 'critical') {
      // Out-of-stock urgent double-pulse descending alert
      scheduleTone(ctx, t0, 0.14, 987.77, 0.24 * gainScale, 'triangle'); // B5
      scheduleTone(ctx, t0 + 0.15, 0.18, 659.25, 0.24 * gainScale, 'triangle'); // E5
      scheduleTone(ctx, t0 + 0.39, 0.14, 987.77, 0.24 * gainScale, 'triangle'); // B5
      scheduleTone(ctx, t0 + 0.54, 0.24, 659.25, 0.24 * gainScale, 'triangle'); // E5
    } else {
      // Low-stock 3-note crisp warning chime (A5 -> F5 -> A5)
      scheduleTone(ctx, t0, 0.14, 880, 0.22 * gainScale, 'triangle'); // A5
      scheduleTone(ctx, t0 + 0.15, 0.14, 698.46, 0.2 * gainScale, 'triangle'); // F5
      scheduleTone(ctx, t0 + 0.31, 0.24, 880, 0.22 * gainScale, 'triangle'); // A5
    }
    return true;
  } catch {
    return false;
  }
}
