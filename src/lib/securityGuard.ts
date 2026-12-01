/**
 * Client-side Intrusion Detection, Brute-Force Protection & Security Warning Dispatcher.
 * Detects suspicious injection attempts, repeated failed logins/MPINs, unauthorized API calls,
 * or tampered encrypted local storage, immediately warns the user, and notifies the owner.
 */

export type SecurityIncidentSeverity = 'medium' | 'high' | 'critical';

export type SecurityIncidentKind =
  | 'brute_force_login'
  | 'brute_force_mpin'
  | 'injection_attempt'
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
}

type SecurityListener = (event: SecurityWarningEvent) => void;
type OwnerAlertSink = (event: SecurityWarningEvent) => Promise<void> | void;

const listeners = new Set<SecurityListener>();
let ownerAlertSink: OwnerAlertSink | null = null;
const failedLoginCounter = { count: 0, windowStart: 0 };

const SUSPICIOUS_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /\bon(?:error|load|click|mouseover|focus)\s*=/i,
  /javascript\s*:/i,
  /(?:'|")\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\bdrop\s+table\b/i,
  /\$\s*(?:gt|gte|lt|lte|ne|in|nin|where|regex|expr)\b/i,
  /\.\.[/\\]\.\.[/\\]/,
  /(?:\/etc\/passwd|\.env\b|__proto__|constructor\.prototype)/i,
];

export function hasSuspiciousPayload(input: string | null | undefined): boolean {
  if (!input || typeof input !== 'string') return false;
  return SUSPICIOUS_PATTERNS.some((re) => re.test(input));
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
          'Multiple invalid password attempts were detected and flagged. This activity has been reported to the business owner.',
        messageTe:
          'అనేకసార్లు తప్పు పాస్‌వర్డ్ ప్రయత్నాలు గుర్తించబడ్డాయి. ఈ హెచ్చరిక వ్యాపార యజమానికి పంపబడింది.',
      };
    case 'brute_force_mpin':
      return {
        severity: 'high',
        title: 'Security Warning: Repeated Wrong MPIN Attempts',
        titleTe: 'భద్రతా హెచ్చరిక: అనేకసార్లు తప్పు ఎంపిన్ ప్రయత్నాలు',
        message:
          detail ||
          'Multiple invalid MPIN unlock attempts were detected. Account protection has been triggered and the owner notified.',
        messageTe:
          'అనేకసార్లు తప్పు ఎంపిన్ ప్రయత్నాలు గుర్తించబడ్డాయి. ఖాతా రక్షణ సక్రియం చేయబడి, యజమానికి తెలియజేయబడింది.',
      };
    case 'injection_attempt':
      return {
        severity: 'critical',
        title: 'Security Warning: Malicious Input Blocked',
        titleTe: 'భద్రతా హెచ్చరిక: అనుమానాస్పద ఇన్‌పుట్ నిరోధించబడింది',
        message:
          detail ||
          'A suspicious code or database injection pattern was blocked. The security incident has been logged and sent to the administrator.',
        messageTe:
          'అనుమానాస్పద కోడ్ లేదా హ్యాకింగ్ ప్రయత్నం నిరోధించబడింది. ఈ హెచ్చరిక అడ్మినిస్ట్రేటర్‌కు పంపబడింది.',
      };
    case 'storage_tampering':
      return {
        severity: 'critical',
        title: 'Security Warning: Encrypted Data Tampering Detected',
        titleTe: 'భద్రతా హెచ్చరిక: ఎన్‌క్రిప్ట్ చేసిన డేటా మార్పు గుర్తించబడింది',
        message:
          detail ||
          'Encrypted local vault data failed integrity verification and was cleared to protect the account.',
        messageTe:
          'ఎన్‌క్రిప్ట్ చేసిన స్థానిక డేటాలో మార్పులు గుర్తించబడి, భద్రత కోసం క్లియర్ చేయబడింది.',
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

export function reportSecurityIncident(
  kind: SecurityIncidentKind,
  detail?: string,
  options?: { sendToServer?: boolean }
): SecurityWarningEvent {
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
  };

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

  if (options?.sendToServer !== false && typeof fetch !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine) {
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

export function trackFailedPasswordLogin(identifierHint?: string): { count: number; warningTriggered: boolean } {
  const now = Date.now();
  if (now - failedLoginCounter.windowStart > 10 * 60 * 1000) {
    failedLoginCounter.count = 0;
    failedLoginCounter.windowStart = now;
  }
  failedLoginCounter.count += 1;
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
