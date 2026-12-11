/**
 * Client-side Intrusion Detection, HTTPS Transport Guard, Automatic Personal-Data Purge Shield,
 * and Security Warning Dispatcher.
 *
 * When a hacking attempt, link/URL injection, DOM script tampering, encrypted vault tampering,
 * or severe brute-force intrusion is detected, this guard immediately wipes all local personal
 * information from the browser, signs out the active session, scrubs tampered URL parameters,
 * keeps the app cleanly usable, and alerts the business owner (including direct mobile alerts).
 */

import { signOut } from 'firebase/auth';
import { auth } from './firebase';
import { resetE2EVaultCache } from './e2eCrypto';

export type SecurityIncidentSeverity = 'medium' | 'high' | 'critical';

export type SecurityIncidentKind =
  | 'brute_force_login'
  | 'brute_force_mpin'
  | 'injection_attempt'
  | 'url_tampering'
  | 'dom_tampering'
  | 'unauthorized_api'
  | 'rate_limit_abuse'
  | 'storage_tampering'
  | 'suspicious_activity';

export interface SecurityWarningEvent {
  id: string;
  kind: SecurityIncidentKind;
  severity: SecurityIncidentSeverity;
  title: string;
  titleTe: string;
  message: string;
  messageTe: string;
  timestamp: number;
  blocked: boolean;
  personalDataWiped?: boolean;
}

export interface PurgeNoticeRecord {
  reason: SecurityIncidentKind | 'manual_panic';
  timestamp: number;
}

type SecurityListener = (event: SecurityWarningEvent) => void;
type OwnerAlertSink = (event: SecurityWarningEvent) => Promise<void> | void;

const PURGE_NOTICE_KEY = 'slp_security_purge_notice_v1';
const SAFE_PREF_KEYS = new Set(['slp_lang', 'slp_theme', 'slp_terms_accepted_v1']);

const listeners = new Set<SecurityListener>();
let ownerAlertSink: OwnerAlertSink | null = null;
const failedLoginCounter = { count: 0, windowStart: 0 };
const badLinkCounter = { count: 0, windowStart: 0 };
let lastPurgeAt = 0;
let runtimeMonitorInstalled = false;

const SUSPICIOUS_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /\bon(?:error|load|click|mouseover|focus|animationstart|toggle)\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /<\s*iframe\b/i,
  /(?:'|")\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\bdrop\s+table\b/i,
  /\$\s*(?:gt|gte|lt|lte|ne|in|nin|where|regex|expr)\b/i,
  /\.\.[/\\]\.\.[/\\]/,
  /(?:\/etc\/passwd|\.env\b|__proto__|constructor\.prototype|document\.cookie|eval\s*\()/i,
];

export function hasSuspiciousPayload(input: string | null | undefined): boolean {
  if (!input || typeof input !== 'string') return false;
  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    decoded = input;
  }
  return SUSPICIOUS_PATTERNS.some((re) => re.test(input) || re.test(decoded));
}

export function isSecureHttpsContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  return window.location.protocol === 'https:';
}

/**
 * Automatically upgrades public non-localhost HTTP links to HTTPS so personal details
 * and invoices always travel over encrypted TLS connections.
 */
export function enforceHttpsTransport(): boolean {
  if (typeof window === 'undefined') return true;
  const { protocol, hostname, href } = window.location;
  const isLocal =
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.') ||
    hostname.endsWith('.local');

  if (protocol === 'http:' && !isLocal) {
    try {
      window.location.replace(href.replace(/^http:/i, 'https:'));
      return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function subscribeSecurityWarnings(listener: SecurityListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function registerOwnerSecurityAlertSink(sink: OwnerAlertSink | null): void {
  ownerAlertSink = sink;
}

export function consumeSecurityPurgeNotice(): PurgeNoticeRecord | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(PURGE_NOTICE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PURGE_NOTICE_KEY);
    const parsed = JSON.parse(raw) as PurgeNoticeRecord;
    if (parsed && typeof parsed.timestamp === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Emergency Personal-Data Auto-Wipe Shield:
 * Automatically deletes all local personal information, credentials, cached profiles,
 * billing drafts with customer info, auth sessions, and offline personal caches on this browser
 * when a hacking or link tampering attempt is detected—while keeping the app cleanly viable.
 */
export async function emergencyPurgePersonalData(
  reason: SecurityIncidentKind | 'manual_panic',
  options?: { scrubUrl?: boolean; signOutSession?: boolean }
): Promise<void> {
  const now = Date.now();
  if (reason !== 'manual_panic' && now - lastPurgeAt < 3000) {
    return;
  }
  lastPurgeAt = now;

  // 1. Wipe in-memory AES-256-GCM vault key and local vault seed
  resetE2EVaultCache();

  // 2. Wipe all localStorage keys holding personal info, saved MPIN/passwords, cached users, drafts, Firebase auth
  try {
    if (typeof localStorage !== 'undefined') {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && !SAFE_PREF_KEYS.has(key)) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => {
        try {
          localStorage.removeItem(key);
        } catch {
          // ignore
        }
      });
    }
  } catch {
    // ignore storage errors
  }

  // 3. Wipe sessionStorage and store only a non-PII notice flag so the app shows a clear status banner
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.clear();
      sessionStorage.setItem(
        PURGE_NOTICE_KEY,
        JSON.stringify({ reason, timestamp: now } satisfies PurgeNoticeRecord)
      );
    }
  } catch {
    // ignore
  }

  // 4. Sign out active Firebase Auth session so no account session stays accessible
  if (options?.signOutSession !== false) {
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch {
      // ignore offline signOut errors
    }
  }

  // 5. Clear browser IndexedDB local auth / personal caches if supported
  try {
    if (typeof indexedDB !== 'undefined') {
      const knownPersonalDbs = ['firebaseLocalStorageDb', 'firebase-heartbeat-database'];
      knownPersonalDbs.forEach((dbName) => {
        try {
          indexedDB.deleteDatabase(dbName);
        } catch {
          // ignore
        }
      });
      if (typeof indexedDB.databases === 'function') {
        const dbs = await indexedDB.databases();
        dbs.forEach((info) => {
          if (info.name && /(?:firebase|firestore)/i.test(info.name)) {
            try {
              indexedDB.deleteDatabase(info.name);
            } catch {
              // ignore
            }
          }
        });
      }
    }
  } catch {
    // ignore unsupported indexedDB enumeration
  }

  // 6. Scrub tampered URL query/hash so injected link payloads cannot re-trigger
  if (options?.scrubUrl !== false && typeof window !== 'undefined' && window.history?.replaceState) {
    try {
      const { pathname, search, hash } = window.location;
      if (hasSuspiciousPayload(search) || hasSuspiciousPayload(hash) || hasSuspiciousPayload(pathname)) {
        window.history.replaceState({}, document.title, '/');
      }
    } catch {
      // ignore history errors in sandboxed frames
    }
  }
}

function buildWarningCopy(
  kind: SecurityIncidentKind,
  detail?: string
): Pick<SecurityWarningEvent, 'title' | 'titleTe' | 'message' | 'messageTe' | 'severity'> {
  switch (kind) {
    case 'brute_force_login':
      return {
        severity: 'high',
        title: 'Security Warning: Repeated Failed Login Attempts',
        titleTe: 'భద్రతా హెచ్చరిక: అనేకసార్లు తప్పు లాగిన్ ప్రయత్నాలు',
        message:
          detail ||
          'Multiple invalid password attempts were detected. Local personal data was cleared and the owner has been notified.',
        messageTe:
          'అనేకసార్లు తప్పు పాస్‌వర్డ్ ప్రయత్నాలు గుర్తించబడ్డాయి. వ్యక్తిగత సమాచారం తొలగించబడి, యజమానికి హెచ్చరిక పంపబడింది.',
      };
    case 'brute_force_mpin':
      return {
        severity: 'high',
        title: 'Security Warning: Repeated Wrong MPIN Attempts',
        titleTe: 'భద్రతా హెచ్చరిక: అనేకసార్లు తప్పు ఎంపిన్ ప్రయత్నాలు',
        message:
          detail ||
          'Multiple invalid MPIN unlock attempts were detected. Local personal data was cleared for protection and the owner notified.',
        messageTe:
          'అనేకసార్లు తప్పు ఎంపిన్ ప్రయత్నాలు గుర్తించబడ్డాయి. రక్షణ కోసం వ్యక్తిగత డేటా తొలగించబడి, యజమానికి తెలియజేయబడింది.',
      };
    case 'url_tampering':
      return {
        severity: 'critical',
        title: 'Security Shield: Link Tampering Blocked & Personal Data Cleared',
        titleTe: 'భద్రతా కవచం: లింక్ హ్యాకింగ్ నిరోధించబడింది & వ్యక్తిగత డేటా క్లియర్ అయింది',
        message:
          detail ||
          'A tampered website or invoice link was detected. All personal details on this browser were automatically deleted and the owner was alerted.',
        messageTe:
          'వెబ్‌సైట్ లేదా బిల్ లింక్ హ్యాకింగ్ ప్రయత్నం గుర్తించబడింది. ఈ బ్రౌజర్‌లోని వ్యక్తిగత సమాచారం ఆటోమేటిక్‌గా తొలగించబడి, యజమానికి అలర్ట్ పంపబడింది.',
      };
    case 'dom_tampering':
      return {
        severity: 'critical',
        title: 'Security Shield: Unauthorized Script Blocked & Personal Data Cleared',
        titleTe: 'భద్రతా కవచం: అనధికార స్క్రిప్ట్ నిరోధించబడింది & వ్యక్తిగత డేటా క్లియర్ అయింది',
        message:
          detail ||
          'An unauthorized script injection was blocked. All local personal information was automatically wiped and reported to the owner.',
        messageTe:
          'అనధికార స్క్రిప్ట్ దాడి నిరోధించబడింది. స్థానిక వ్యక్తిగత సమాచారం మొత్తం ఆటోమేటిక్‌గా తొలగించబడి, యజమానికి తెలియజేయబడింది.',
      };
    case 'injection_attempt':
      return {
        severity: 'critical',
        title: 'Security Shield: Malicious Attack Blocked & Personal Data Cleared',
        titleTe: 'భద్రతా కవచం: హ్యాకింగ్ ప్రయత్నం నిరోధించబడింది & వ్యక్తిగత డేటా క్లియర్ అయింది',
        message:
          detail ||
          'A malicious injection attempt was blocked. All local personal details were automatically cleared and reported to the administrator.',
        messageTe:
          'హ్యాకింగ్ లేదా ఇంజెక్షన్ ప్రయత్నం నిరోధించబడింది. వ్యక్తిగత సమాచారం ఆటోమేటిక్‌గా తొలగించబడి, అడ్మినిస్ట్రేటర్‌కు హెచ్చరిక పంపబడింది.',
      };
    case 'storage_tampering':
      return {
        severity: 'critical',
        title: 'Security Shield: Data Tampering Detected & Personal Vault Cleared',
        titleTe: 'భద్రతా కవచం: డేటా మార్పు గుర్తించబడింది & వ్యక్తిగత వాల్ట్ క్లియర్ అయింది',
        message:
          detail ||
          'Encrypted local vault data failed integrity verification. All local personal information was automatically deleted to protect the account.',
        messageTe:
          'ఎన్‌క్రిప్ట్ చేసిన స్థానిక డేటాలో మార్పులు గుర్తించబడి, ఖాతా రక్షణ కోసం వ్యక్తిగత సమాచారం మొత్తం తొలగించబడింది.',
      };
    case 'rate_limit_abuse':
      return {
        severity: 'high',
        title: 'Security Warning: Abnormal Request Traffic Blocked',
        titleTe: 'భద్రతా హెచ్చరిక: అసాధారణ అభ్యర్థనలు నిరోధించబడ్డాయి',
        message:
          detail ||
          'Automated or excessive request bursts were detected and temporarily blocked to keep the system safe.',
        messageTe:
          'అధిక అభ్యర్థనల దాడి గుర్తించబడి, యాప్ భద్రత కోసం తాత్కాలికంగా నిరోధించబడింది.',
      };
    case 'unauthorized_api':
      return {
        severity: 'high',
        title: 'Security Warning: Unauthorized Access Blocked',
        titleTe: 'భద్రతా హెచ్చరిక: అనధికార యాక్సెస్ నిరోధించబడింది',
        message:
          detail ||
          'An unverified request was rejected by server protection. Please sign in with an authorized account.',
        messageTe:
          'అనధికార అభ్యర్థన సర్వర్ ద్వారా నిరోధించబడింది. దయచేసి అనుమతించబడిన ఖాతాతో లాగిన్ అవ్వండి.',
      };
    default:
      return {
        severity: 'high',
        title: 'Security Warning: Suspicious Activity Detected',
        titleTe: 'భద్రతా హెచ్చరిక: అనుమానాస్పద చర్య గుర్తించబడింది',
        message:
          detail ||
          'Unusual activity was detected and blocked. The administrator has been alerted.',
        messageTe:
          'అనుమానాస్పద చర్య గుర్తించబడి నిరోధించబడింది. అడ్మినిస్ట్రేటర్‌కు హెచ్చరిక పంపబడింది.',
      };
  }
}

const AUTO_WIPE_KINDS = new Set<SecurityIncidentKind>([
  'injection_attempt',
  'url_tampering',
  'dom_tampering',
  'storage_tampering',
]);

export function reportSecurityIncident(
  kind: SecurityIncidentKind,
  detail?: string,
  options?: { sendToServer?: boolean; autoWipe?: boolean }
): SecurityWarningEvent {
  const shouldWipe = options?.autoWipe ?? AUTO_WIPE_KINDS.has(kind);
  const copy = buildWarningCopy(kind, detail);
  const event: SecurityWarningEvent = {
    id: `sec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    kind,
    severity: copy.severity,
    title: copy.title,
    titleTe: copy.titleTe,
    message: copy.message,
    messageTe: copy.messageTe,
    timestamp: Date.now(),
    blocked: true,
    personalDataWiped: shouldWipe,
  };

  if (shouldWipe) {
    void emergencyPurgePersonalData(kind);
  }

  listeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // ignore UI listener errors
    }
  });

  if (ownerAlertSink) {
    void Promise.resolve(ownerAlertSink(event)).catch(() => {});
  }

  if (
    options?.sendToServer !== false &&
    typeof fetch !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    navigator.onLine
  ) {
    void fetch('/api/security/alert', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SLP-Billing-Client',
      },
      body: JSON.stringify({
        kind: event.kind,
        severity: event.severity,
        summary: event.message.slice(0, 260),
      }),
    }).catch(() => {});
  }

  return event;
}

/**
 * Checks current browser URL (path, query params, hash) for hacking/injection tampering.
 * If detected, automatically purges local personal information and scrubs the URL.
 */
export function inspectCurrentUrlForTampering(): boolean {
  if (typeof window === 'undefined') return false;
  const { pathname, search, hash } = window.location;
  if (
    hasSuspiciousPayload(pathname) ||
    hasSuspiciousPayload(search) ||
    hasSuspiciousPayload(hash)
  ) {
    reportSecurityIncident(
      'url_tampering',
      'Tampered website or bill link detected. All personal details on this browser were automatically deleted.',
      { autoWipe: true }
    );
    return true;
  }
  return false;
}

/**
 * Tracks repeated invalid customer invoice link probes to detect link-enumeration attacks.
 */
export function trackInvalidInvoiceLinkProbe(rawToken: string): boolean {
  if (hasSuspiciousPayload(rawToken)) {
    reportSecurityIncident(
      'url_tampering',
      'Malicious invoice link payload blocked and local browser personal data wiped.',
      { autoWipe: true }
    );
    return true;
  }
  const now = Date.now();
  if (now - badLinkCounter.windowStart > 5 * 60 * 1000) {
    badLinkCounter.count = 0;
    badLinkCounter.windowStart = now;
  }
  badLinkCounter.count += 1;
  if (badLinkCounter.count >= 5) {
    reportSecurityIncident(
      'url_tampering',
      'Repeated invalid invoice link guessing detected. Local personal data wiped for security.',
      { autoWipe: true }
    );
    return true;
  }
  return false;
}

/**
 * Installs a lightweight DOM monitor to catch unauthorized script injection attempts
 * and automatically wipe local personal details if an attacker tampers with the live page.
 */
export function installRuntimeTamperMonitor(): void {
  if (runtimeMonitorInstalled || typeof window === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  runtimeMonitorInstalled = true;

  const isTrustedScriptSrc = (src: string): boolean => {
    try {
      const parsed = new URL(src, window.location.origin);
      if (parsed.origin === window.location.origin) return true;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'apis.google.com' ||
        host.endsWith('.googleapis.com') ||
        host.endsWith('.gstatic.com') ||
        host.endsWith('.firebaseapp.com') ||
        host.endsWith('.google.com')
      );
    } catch {
      return false;
    }
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        const el = node as HTMLElement;
        if (el.tagName === 'SCRIPT') {
          const scriptEl = el as HTMLScriptElement;
          const src = scriptEl.getAttribute('src') || '';
          const inlineText = scriptEl.textContent || '';
          const suspiciousInline =
            Boolean(inlineText) &&
            !inlineText.includes('__slpDeferredInstallPrompt') &&
            /(?:eval\s*\(|document\.cookie|localStorage|fetch\s*\(\s*['"]https?:\/\/(?!.*googleapis|.*firebase))/i.test(
              inlineText
            );
          const untrustedSrc = Boolean(src) && !isTrustedScriptSrc(src);

          if (suspiciousInline || untrustedSrc) {
            scriptEl.remove();
            reportSecurityIncident(
              'dom_tampering',
              'Unauthorized script injection blocked. All personal details on this browser were automatically deleted.',
              { autoWipe: true }
            );
          }
        }
      });
    }
  });

  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  window.addEventListener('hashchange', () => {
    inspectCurrentUrlForTampering();
  });
  window.addEventListener('popstate', () => {
    inspectCurrentUrlForTampering();
  });
}

export function trackFailedPasswordLogin(identifierHint?: string): { count: number; warningTriggered: boolean } {
  const now = Date.now();
  if (now - failedLoginCounter.windowStart > 10 * 60 * 1000) {
    failedLoginCounter.count = 0;
    failedLoginCounter.windowStart = now;
  }
  failedLoginCounter.count += 1;
  if (failedLoginCounter.count >= 5) {
    const safeHint = identifierHint ? identifierHint.slice(0, 3) + '***' : 'unknown';
    reportSecurityIncident(
      'brute_force_login',
      `Detected ${failedLoginCounter.count} consecutive failed sign-in attempts (account hint: ${safeHint}). Local personal data automatically cleared.`,
      { autoWipe: true }
    );
    return { count: failedLoginCounter.count, warningTriggered: true };
  }
  if (failedLoginCounter.count >= 3) {
    const safeHint = identifierHint ? identifierHint.slice(0, 3) + '***' : 'unknown';
    reportSecurityIncident(
      'brute_force_login',
      `Detected ${failedLoginCounter.count} consecutive failed sign-in attempts (account hint: ${safeHint}).`
    );
    return { count: failedLoginCounter.count, warningTriggered: true };
  }
  return { count: failedLoginCounter.count, warningTriggered: false };
}

export function resetFailedPasswordLogin(): void {
  failedLoginCounter.count = 0;
  failedLoginCounter.windowStart = 0;
}
