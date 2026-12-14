/**
 * Direct Mobile & Desktop OS Notification Dispatcher.
 * Delivers real-time billing, payment, approval, low-stock, and security alerts
 * straight to the user's mobile notification bar via Service Worker showNotification
 * (required for Android Chrome & iOS 16.4+ installed PWAs) with desktop fallback,
 * app icon badging, gentle chime, and vibration feedback.
 */

import { Language, NavPageId } from '../types/billing';
import { tr } from './i18n';
import {
  getLowStockSoundVolume,
  isLowStockSoundEnabled,
  volumePercentToGainScale,
} from './lowStockSound';

export type MobileNotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const NOTIF_MUTED_KEY = 'slp_mobile_notif_muted_v1';
const DELIVERED_IDS_KEY = 'slp_delivered_notif_ids_v1';
const recentNotificationTags = new Map<string, number>();

export function getMobileNotificationStatus(): MobileNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted' || perm === 'denied') return perm;
  return 'default';
}

export function isEmbeddedPreviewIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function isMobileNotificationMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(NOTIF_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMobileNotificationMuted(muted: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (muted) {
      localStorage.setItem(NOTIF_MUTED_KEY, '1');
    } else {
      localStorage.removeItem(NOTIF_MUTED_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function isIosSafariNotStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isIos && !standalone;
}

export function loadDeliveredNotificationIds(): Set<string> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(DELIVERED_IDS_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return new Set(arr.filter((v): v is string => typeof v === 'string'));
  } catch {
    return null;
  }
}

export function saveDeliveredNotificationIds(ids: Set<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const arr = Array.from(ids);
    const trimmed = arr.length > 180 ? arr.slice(arr.length - 180) : arr;
    localStorage.setItem(DELIVERED_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage restriction
  }
}

export function syncAppBadge(unreadCount: number): void {
  try {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(unreadCount).catch(() => {});
    } else if (unreadCount <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // unsupported browser
  }
}

export function triggerNotificationFeedback(urgent = false): void {
  if (!urgent && isMobileNotificationMuted()) return;

  // Tactile mobile vibration (Android)
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(urgent ? [220, 90, 220, 90, 220] : [140, 70, 140]);
    }
  } catch {
    // ignore
  }

  // Subtle Web Audio chime when audio chimes are enabled and volume > 0
  if (!isLowStockSoundEnabled()) return;
  const gainScale = volumePercentToGainScale(getLowStockSoundVolume());
  if (gainScale <= 0) return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const peak = Math.max(0.002, Math.min(0.28, 0.08 * gainScale));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 880 : 740, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 1175 : 988, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // autoplay policy or unsupported audio context
  }
}

function redactLockScreenPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[protected email]')
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, (m) => `•••••••${m.slice(-3)}`);
}

async function getOrEnsureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    // 1. Fast path: already registered & active SW
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing && (existing.active || existing.waiting || existing.installing)) {
      if (existing.active) return existing;
    }

    const allRegs = await navigator.serviceWorker.getRegistrations();
    const activeReg = allRegs.find((r) => Boolean(r.active));
    if (activeReg) return activeReg;

    // 2. Wait briefly for VitePWA SW to become ready
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
    if (readyReg && readyReg.active) return readyReg;

    // 3. Fallback: register lightweight notification worker directly so Android showNotification works
    const fallbackReg = await navigator.serviceWorker.register('/sw-notifications.js', { scope: '/' });
    if (fallbackReg.active) return fallbackReg;
    const settled = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration | null>((resolve) =>
        window.setTimeout(() => resolve(fallbackReg), 2500)
      ),
    ]);
    return settled || fallbackReg;
  } catch {
    return null;
  }
}

export interface DirectMobileNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  page?: NavPageId;
  urgent?: boolean;
  bypassMute?: boolean;
}

/**
 * Sends a native notification directly to the mobile OS notification shade (or desktop tray).
 * Always prefers ServiceWorkerRegistration.showNotification so Android & iOS PWAs display
 * native system notifications with vibration, sound, and tap-to-open navigation.
 */
export async function sendDirectMobileNotification(
  payload: DirectMobileNotificationPayload
): Promise<boolean> {
  if (!payload.bypassMute && !payload.urgent && isMobileNotificationMuted()) {
    return false;
  }

  const now = Date.now();
  const tag = payload.tag || `slp_notif_${Math.floor(now / 5000)}`;
  const lastSent = recentNotificationTags.get(tag);
  if (lastSent && now - lastSent < 10_000) {
    return false;
  }
  recentNotificationTags.set(tag, now);
  if (recentNotificationTags.size > 80) {
    for (const [k, ts] of recentNotificationTags.entries()) {
      if (now - ts > 60_000) recentNotificationTags.delete(k);
    }
  }

  // Trigger mobile vibration & gentle foreground chime
  triggerNotificationFeedback(Boolean(payload.urgent));

  if (getMobileNotificationStatus() !== 'granted') {
    return false;
  }

  const safeTitle = payload.title.trim().slice(0, 96) || 'SLP Cement Work';
  const safeBody = redactLockScreenPii(payload.body.trim()).slice(0, 220);
  const targetPage: NavPageId = payload.page || 'notifications';
  const targetUrl = `/?page=${encodeURIComponent(targetPage)}`;

  const fullOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    timestamp?: number;
  } = {
    body: safeBody,
    icon: '/pwa-192x192.png?v=6',
    badge: '/pwa-192x192.png?v=6',
    tag,
    renotify: true,
    silent: false,
    timestamp: now,
    requireInteraction: Boolean(payload.urgent),
    vibrate: payload.urgent ? [240, 100, 240, 100, 240] : [160, 80, 160],
    data: {
      url: targetUrl,
      page: targetPage,
    },
  };

  const minimalOptions: NotificationOptions = {
    body: safeBody,
    icon: '/pwa-192x192.png?v=6',
    tag,
    data: {
      url: targetUrl,
      page: targetPage,
    },
  };

  // Preferred path: Active Service Worker (required on Android Chrome, Edge, iOS 16.4+ PWA)
  const reg = await getOrEnsureServiceWorkerRegistration();
  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(safeTitle, fullOptions);
      return true;
    } catch {
      try {
        // Retry with minimal spec-safe options for stricter iOS Safari / WebKit versions
        await reg.showNotification(safeTitle, minimalOptions);
        return true;
      } catch {
        // Fall through to window.Notification
      }
    }
  }

  // Fallback path: Desktop Window Notification API
  try {
    const n = new window.Notification(safeTitle, minimalOptions);
    n.onclick = () => {
      try {
        window.focus();
        window.dispatchEvent(new CustomEvent('slp-navigate-page', { detail: { page: targetPage } }));
      } catch {
        // ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function requestMobileNotificationPermission(
  language: Language
): Promise<MobileNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    // Pre-warm service worker registration while requesting permission
    void getOrEnsureServiceWorkerRegistration();
    const result = await window.Notification.requestPermission();
    const normalized: MobileNotificationPermissionState =
      result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'default';

    if (normalized === 'granted') {
      setMobileNotificationMuted(false);
      await sendDirectMobileNotification({
        title: tr(
          language,
          'Mobile Alerts Active · SLP Cement Work',
          'మొబైల్ నోటిఫికేషన్లు ఆన్ అయ్యాయి · SLP సిమెంట్ వర్క్'
        ),
        body: tr(
          language,
          'New bills, payments, approvals, and security warnings will now arrive directly on your phone.',
          'కొత్త బిల్లులు, చెల్లింపులు, ఆమోదాలు మరియు భద్రతా హెచ్చరికలు నేరుగా మీ మొబైల్‌కు వస్తాయి.'
        ),
        tag: `slp_welcome_${Date.now()}`,
        page: 'notifications',
        bypassMute: true,
      });
    }
    return normalized;
  } catch {
    return getMobileNotificationStatus();
  }
}

export async function sendTestMobileNotification(language: Language): Promise<boolean> {
  return sendDirectMobileNotification({
    title: tr(
      language,
      'Test Mobile Alert · SLP Cement Work',
      'టెస్ట్ మొబైల్ అలర్ట్ · SLP సిమెంట్ వర్క్'
    ),
    body: tr(
      language,
      'Direct mobile notifications and HTTPS security shield are working properly on this device.',
      'ఈ పరికరంలో డైరెక్ట్ మొబైల్ నోటిఫికేషన్లు మరియు HTTPS భద్రతా కవచం సరిగ్గా పనిచేస్తున్నాయి.'
    ),
    tag: `slp_test_${Date.now()}`,
    page: 'notifications',
    bypassMute: true,
  });
}
