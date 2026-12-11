/**
 * Direct Mobile & Desktop OS Notification Dispatcher.
 * Delivers real-time billing, payment, approval, low-stock, and security alerts
 * straight to the user's mobile notification bar via Service Worker showNotification
 * (required for Android Chrome & iOS 16.4+ installed PWAs) with desktop fallback.
 */

import { Language, NavPageId } from '../types/billing';
import { tr } from './i18n';

export type MobileNotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const NOTIF_MUTED_KEY = 'slp_mobile_notif_muted_v1';
const recentNotificationTags = new Map<string, number>();

export function getMobileNotificationStatus(): MobileNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted' || perm === 'denied') return perm;
  return 'default';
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

function redactLockScreenPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[protected email]')
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, (m) => `•••••••${m.slice(-3)}`);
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
 * native system notifications with vibration and tap-to-open navigation.
 */
export async function sendDirectMobileNotification(
  payload: DirectMobileNotificationPayload
): Promise<boolean> {
  if (getMobileNotificationStatus() !== 'granted') {
    return false;
  }
  if (!payload.bypassMute && !payload.urgent && isMobileNotificationMuted()) {
    return false;
  }

  const now = Date.now();
  const tag = payload.tag || `slp_notif_${Math.floor(now / 5000)}`;
  const lastSent = recentNotificationTags.get(tag);
  if (lastSent && now - lastSent < 15_000) {
    return false;
  }
  recentNotificationTags.set(tag, now);
  if (recentNotificationTags.size > 60) {
    for (const [k, ts] of recentNotificationTags.entries()) {
      if (now - ts > 60_000) recentNotificationTags.delete(k);
    }
  }

  const safeTitle = payload.title.trim().slice(0, 96) || 'SLP Cement Work';
  const safeBody = redactLockScreenPii(payload.body.trim()).slice(0, 220);
  const targetPage: NavPageId = payload.page || 'notifications';
  const targetUrl = `/?page=${encodeURIComponent(targetPage)}`;

  const notifOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: safeBody,
    icon: '/pwa-192x192.png?v=6',
    badge: '/pwa-192x192.png?v=6',
    tag,
    renotify: Boolean(payload.urgent),
    requireInteraction: Boolean(payload.urgent),
    vibrate: payload.urgent ? [240, 100, 240, 100, 240] : [160, 80, 160],
    data: {
      url: targetUrl,
      page: targetPage,
    },
  };

  // Preferred path: Active Service Worker (works on Android Chrome, Edge, iOS 16.4+ PWA, Desktop)
  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(safeTitle, notifOptions);
        return true;
      }
    }
  } catch {
    // Fall through to direct Notification API
  }

  // Fallback path: Desktop Window Notification API
  try {
    const n = new window.Notification(safeTitle, notifOptions);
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
