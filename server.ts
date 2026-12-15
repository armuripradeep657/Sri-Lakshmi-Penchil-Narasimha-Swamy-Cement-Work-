import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId & firestoreDatabaseId purely for server-side token & Firestore REST verification
let FIREBASE_PROJECT_ID = '';
let FIREBASE_DATABASE_ID = '(default)';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const parsedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };
  FIREBASE_PROJECT_ID = String(parsedCfg.projectId || '').trim();
  if (parsedCfg.firestoreDatabaseId && String(parsedCfg.firestoreDatabaseId).trim()) {
    FIREBASE_DATABASE_ID = String(parsedCfg.firestoreDatabaseId).trim();
  }
} catch {
  FIREBASE_PROJECT_ID = String(process.env.FIREBASE_PROJECT_ID || '').trim();
  if (process.env.FIREBASE_DATABASE_ID) {
    FIREBASE_DATABASE_ID = String(process.env.FIREBASE_DATABASE_ID).trim();
  }
}

const SERVER_BOOT_ADMIN_EMAILS = new Set([
  'armuripradeepkumar@gmail.com',
  'armuruprasad@gmail.com',
]);

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email?: string;
    emailVerified?: boolean;
    rawToken?: string;
  };
}

interface ServerSecurityAlert {
  id: string;
  kind: string;
  severity: 'medium' | 'high' | 'critical';
  summary: string;
  path: string;
  timestamp: number;
}

const MAX_SECURITY_ALERTS = 100;
const securityAlerts: ServerSecurityAlert[] = [];

function recordServerSecurityAlert(
  kind: string,
  severity: 'medium' | 'high' | 'critical',
  summary: string,
  reqPath: string
): ServerSecurityAlert {
  const safePath = String(reqPath || '/').split('?')[0].slice(0, 80);
  const safeSummary = String(summary || 'Suspicious activity blocked.')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '[redacted-phone]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[redacted-ip]')
    .replace(/\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}\b/gi, '[redacted-ip]')
    .slice(0, 260);

  const alert: ServerSecurityAlert = {
    id: `srv_sec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    kind: String(kind).slice(0, 48),
    severity,
    summary: safeSummary,
    path: safePath,
    timestamp: Date.now(),
  };

  securityAlerts.unshift(alert);
  if (securityAlerts.length > MAX_SECURITY_ALERTS) {
    securityAlerts.length = MAX_SECURITY_ALERTS;
  }
  console.warn(`[SECURITY WARNING] ${alert.kind} (${alert.severity}) on ${alert.path}`);
  return alert;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Hide server implementation fingerprint, origin IP leak headers, & trust reverse proxy
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Enforce HTTPS on all non-local proxied hosts so web, API, and customer bill links always run over TLS
app.use((req: Request, res: Response, next: NextFunction) => {
  const rawProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const hostname = host.split(':')[0].toLowerCase();
  const isLocalHost =
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.startsWith('10.') ||
    hostname.startsWith('192.168.') ||
    hostname.endsWith('.local');

  if (rawProto === 'http' && !isLocalHost && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(host)) {
    const status = req.method === 'GET' || req.method === 'HEAD' ? 301 : 308;
    return res.redirect(status, `https://${host}${req.originalUrl || '/'}`);
  }
  return next();
});

// Global security & origin-privacy headers (iframe-compatible; enforces SSL/HSTS and hides server/IP fingerprints)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.removeHeader('X-Powered-By');
  res.removeHeader('Server');
  res.removeHeader('Via');
  res.removeHeader('X-Upstream-Addr');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('Content-Security-Policy', 'upgrade-insecure-requests');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-DNS-Prefetch-Control', 'on');
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  } else if (req.path === '/manifest.webmanifest') {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  } else if (req.path === '/sw.js' || req.path === '/dev-sw.js' || req.path === '/sw-notifications.js') {
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  }
  next();
});

// Zero-dependency Brotli / Gzip response compression for fast JSON, HTML, JS, CSS, and SVG delivery
const COMPRESSIBLE_MIME = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
  const useBrotli = acceptEncoding.includes('br');
  const useGzip = !useBrotli && acceptEncoding.includes('gzip');
  if (!useBrotli && !useGzip) return next();

  const origSend = res.send.bind(res);
  res.send = ((body?: unknown) => {
    if (res.headersSent || res.getHeader('Content-Encoding') || req.method === 'HEAD') {
      return origSend(body as never);
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    const buf =
      Buffer.isBuffer(body)
        ? body
        : typeof body === 'string'
          ? Buffer.from(body, 'utf8')
          : null;

    if (!buf || buf.length < 1024 || (contentType && !COMPRESSIBLE_MIME.test(contentType))) {
      return origSend(body as never);
    }

    try {
      const compressed = useBrotli
        ? zlib.brotliCompressSync(buf, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.gzipSync(buf, { level: 6 });

      if (compressed.length < buf.length) {
        res.setHeader('Content-Encoding', useBrotli ? 'br' : 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        return origSend(compressed as never);
      }
    } catch {
      // Fallback safely to uncompressed body
    }
    return origSend(body as never);
  }) as Response['send'];

  return next();
});

app.use(express.json({ limit: '15mb' }));

// Block direct probing of sensitive dotfiles / server config files (while allowing Vite client module imports)
app.use((req: Request, res: Response, next: NextFunction) => {
  const lowerUrl = (req.originalUrl || req.path || '').toLowerCase();
  const isViteFirebaseClientImport =
    process.env.NODE_ENV !== 'production' &&
    /^\/firebase-applet-config\.json(?:\?.*)?$/i.test(lowerUrl);

  if (
    !isViteFirebaseClientImport &&
    (/\/(?:\.env|\.git|package\.json|server\.ts|firebase-applet-config\.json|firestore\.rules|etc\/passwd)/i.test(
      lowerUrl
    ) ||
      lowerUrl.includes('..%2f') ||
      lowerUrl.includes('../') ||
      lowerUrl.includes('..\\'))
  ) {
    recordServerSecurityAlert(
      'path_traversal_probe',
      'critical',
      'Blocked direct attempt to probe restricted configuration or system path.',
      req.path
    );
    return res.status(403).json({
      error: 'Security Warning: Restricted path access blocked and reported to the administrator.',
      securityWarning: true,
    });
  }
  return next();
});

// High-concurrency sliding-window rate limiter designed for 100+ simultaneous users
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const bucketCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 60_000);
bucketCleanupTimer.unref();

const EPHEMERAL_IP_HMAC_KEY = crypto.randomBytes(32);

function hashClientIp(rawIp: string): string {
  return crypto.createHmac('sha256', EPHEMERAL_IP_HMAC_KEY).update(rawIp).digest('hex').slice(0, 16);
}

function extractRateKey(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { sub?: string };
        if (payload.sub && typeof payload.sub === 'string' && payload.sub.length <= 128) {
          return `uid:${payload.sub}`;
        }
      } catch {
        // fall through to hashed IP key
      }
    }
  }
  const clientHint = String(req.headers['x-client-session'] || '').slice(0, 48);
  const ipHash = hashClientIp(req.ip || req.socket.remoteAddress || 'unknown');
  return clientHint ? `ip:${ipHash}:${clientHint}` : `ip:${ipHash}`;
}

function createRateLimiter(maxPerMinute: number, scope: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${scope}:${extractRateKey(req)}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMinute) {
      recordServerSecurityAlert(
        'rate_limit_abuse',
        'high',
        `Abnormal request burst blocked on ${scope} endpoint (${bucket.count}+ requests/min).`,
        req.path
      );
      return res.status(429).json({
        error: 'Security Warning: Too many requests detected. Access temporarily throttled.',
        securityWarning: true,
      });
    }
    bucket.count += 1;
    return next();
  };
}

// Intrusion Detection & Input Sanitization Guard (blocks NoSQLi, SQLi, XSS, Prototype Pollution)
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const NOSQL_OPERATOR_KEY = /^\$(?:gt|gte|lt|lte|ne|in|nin|where|regex|or|and|nor|not|expr|function|accumulator)$/i;
const MALICIOUS_VALUE_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /\bon(?:error|load|click|mouseover|focus)\s*=/i,
  /javascript\s*:/i,
  /<\s*iframe\b/i,
  /(?:'|")\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\bdrop\s+table\b/i,
  /\.\.[/\\]\.\.[/\\]/,
  /\/etc\/passwd/i,
];

function detectMaliciousPayload(value: unknown, depth = 0, parentKey = ''): string | null {
  if (depth > 8 || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    // Allow base64 image payloads on the dedicated image field (validated strictly by regex later)
    if (parentKey === 'imageDataUrl' && value.startsWith('data:image/')) {
      return null;
    }
    const sample = value.length > 4000 ? value.slice(0, 4000) : value;
    for (const pattern of MALICIOUS_VALUE_PATTERNS) {
      if (pattern.test(sample)) {
        return `Malicious pattern blocked in field "${parentKey || 'payload'}"`;
      }
    }
    return null;
  }
  if (Array.isArray(value)) {
    const maxCheck = Math.min(value.length, 320);
    for (let i = 0; i < maxCheck; i++) {
      const hit = detectMaliciousPayload(value[i], depth + 1, parentKey);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) {
        return `Prototype pollution key "${k}" blocked`;
      }
      if (NOSQL_OPERATOR_KEY.test(k)) {
        return `NoSQL operator injection "${k}" blocked`;
      }
      const hit = detectMaliciousPayload(v, depth + 1, k);
      if (hit) return hit;
    }
  }
  return null;
}

function intrusionDetectionGuard(req: Request, res: Response, next: NextFunction) {
  const queryHit = detectMaliciousPayload(req.query, 0, 'query');
  if (queryHit) {
    recordServerSecurityAlert('injection_attempt', 'critical', queryHit, req.path);
    return res.status(403).json({
      error: 'Security Warning: Suspicious request blocked and reported to the administrator.',
      securityWarning: true,
    });
  }
  if (req.body && typeof req.body === 'object') {
    const bodyHit = detectMaliciousPayload(req.body, 0, 'body');
    if (bodyHit) {
      recordServerSecurityAlert('injection_attempt', 'critical', bodyHit, req.path);
      return res.status(403).json({
        error: 'Security Warning: Suspicious payload blocked and reported to the administrator.',
        securityWarning: true,
      });
    }
  }
  return next();
}

app.use('/api', intrusionDetectionGuard);

// Firebase ID Token Verification using Google's official X.509 certificates (no external SDK required)
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Unable to fetch token verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.max(300, Math.min(21600, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = { certs, expiresAt: now + ttlSec * 1000 };
  return certs;
}

async function verifyFirebaseIdToken(
  token: string
): Promise<{ uid: string; email?: string; emailVerified?: boolean; rawToken: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token structure.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Missing token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issue time.');
  }
  if (FIREBASE_PROJECT_ID) {
    if (payload.aud !== FIREBASE_PROJECT_ID) {
      throw new Error('Invalid token audience.');
    }
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
      throw new Error('Invalid token issuer.');
    }
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing certificate.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, 'base64url');
  const valid = verifier.verify(certPem, signature);
  if (!valid) {
    throw new Error('Invalid token signature.');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    rawToken: token,
  };
}

// Short-lived server caches for admin & public invoice verification
const verifiedAdminCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();
const verifiedPublicTokenCache = new Map<string, { valid: boolean; expiresAt: number }>();

function pruneCache<T extends { expiresAt: number }>(map: Map<string, T>, maxEntries = 500) {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (now > v.expiresAt) map.delete(k);
  }
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

async function isVerifiedServerAdmin(authUser: NonNullable<AuthenticatedRequest['authUser']>): Promise<boolean> {
  const emailLower = (authUser.email || '').trim().toLowerCase();
  if (authUser.emailVerified && emailLower && SERVER_BOOT_ADMIN_EMAILS.has(emailLower)) {
    return true;
  }
  const now = Date.now();
  const cached = verifiedAdminCache.get(authUser.uid);
  if (cached && now < cached.expiresAt) {
    return cached.isAdmin;
  }
  if (!FIREBASE_PROJECT_ID || !authUser.rawToken) {
    return false;
  }
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/admins/${encodeURIComponent(authUser.uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${authUser.rawToken}` },
    });
    let isAdmin = false;
    if (resp.ok) {
      const docJson = (await resp.json()) as {
        fields?: { active?: { booleanValue?: boolean } };
      };
      isAdmin = docJson?.fields?.active?.booleanValue !== false;
    }
    pruneCache(verifiedAdminCache, 300);
    verifiedAdminCache.set(authUser.uid, { isAdmin, expiresAt: now + 120_000 });
    return isAdmin;
  } catch {
    return false;
  }
}

async function verifyPublicInvoiceTokenInFirestore(token: string): Promise<boolean> {
  const clean = token.trim();
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(clean)) return false;
  const now = Date.now();
  const cached = verifiedPublicTokenCache.get(clean);
  if (cached && now < cached.expiresAt) {
    return cached.valid;
  }
  if (!FIREBASE_PROJECT_ID) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/publicInvoices/${encodeURIComponent(clean)}`;
    const resp = await fetch(url);
    let valid = false;
    if (resp.ok) {
      const docJson = (await resp.json()) as {
        fields?: { revoked?: { booleanValue?: boolean } };
      };
      valid = docJson?.fields?.revoked?.booleanValue !== true;
    }
    pruneCache(verifiedPublicTokenCache, 500);
    verifiedPublicTokenCache.set(clean, { valid, expiresAt: now + 120_000 });
    return valid;
  } catch {
    return false;
  }
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    recordServerSecurityAlert(
      'unauthorized_api',
      'high',
      `Blocked unauthenticated request to protected endpoint.`,
      req.path
    );
    return res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
      securityWarning: true,
    });
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 8192) {
    recordServerSecurityAlert(
      'unauthorized_api',
      'high',
      `Blocked malformed authentication token on protected endpoint.`,
      req.path
    );
    return res.status(401).json({
      error: 'Invalid or expired session. Please sign in again.',
      securityWarning: true,
    });
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    return next();
  } catch {
    recordServerSecurityAlert(
      'unauthorized_api',
      'high',
      `Rejected forged or expired authentication token.`,
      req.path
    );
    return res.status(401).json({
      error: 'Session verification failed. Please sign in again.',
      securityWarning: true,
    });
  }
}

async function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({
      error: 'Authentication required.',
      securityWarning: true,
    });
  }
  const ok = await isVerifiedServerAdmin(req.authUser);
  if (!ok) {
    recordServerSecurityAlert(
      'unauthorized_admin_api',
      'high',
      'Blocked non-admin user from accessing an owner-only endpoint.',
      req.path
    );
    return res.status(403).json({
      error: 'Administrator access is required for this resource.',
      securityWarning: true,
    });
  }
  return next();
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ParsedGeminiError {
  code: number;
  status: string;
  message: string;
  isTransient: boolean;
}

function parseGeminiError(err: unknown): ParsedGeminiError {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const rawObj = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  let code = typeof rawObj.status === 'number' ? rawObj.status : typeof rawObj.code === 'number' ? rawObj.code : 500;
  let status = typeof rawObj.status === 'string' ? rawObj.status : '';
  let message = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') code = inner.code;
      if (typeof inner.status === 'string') status = inner.status;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        message = inner.message.trim();
      }
    } catch {
      // Keep original message if not valid JSON
    }
  }

  const isTransient =
    code === 503 ||
    code === 429 ||
    code === 502 ||
    code === 504 ||
    status === 'UNAVAILABLE' ||
    status === 'RESOURCE_EXHAUSTED' ||
    /high demand|unavailable|overloaded|temporarily|try again later|rate limit|timeout|etimedout|econnreset|fetch failed/i.test(
      message
    );

  return { code, status, message, isTransient };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCleanAiError(parsed: ParsedGeminiError, isTe: boolean, fallbackEn: string, fallbackTe: string): {
  statusCode: number;
  error: string;
} {
  if (
    parsed.code === 400 ||
    parsed.code === 403 ||
    parsed.status === 'PERMISSION_DENIED' ||
    /API_KEY_INVALID|permission denied/i.test(parsed.message)
  ) {
    return {
      statusCode: 503,
      error: isTe
        ? 'స్మార్ట్ సేవ ప్రస్తుతం అందుబాటులో లేదు. దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.'
        : 'Smart assistant service is currently unavailable. Please try again shortly.',
    };
  }
  if (parsed.isTransient) {
    return {
      statusCode: 503,
      error: isTe
        ? 'ప్రస్తుతం సర్వర్ రద్దీగా ఉంది. దయచేసి కొన్ని క్షణాల తర్వాత మళ్లీ ప్రయత్నించండి.'
        : 'Service is temporarily busy due to high demand. Please retry in a moment.',
    };
  }
  return {
    statusCode: 500,
    error: isTe ? fallbackTe : fallbackEn,
  };
}

function parseJsonObjectSafe<T>(rawText: string, fallback: T): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

// Minimal health check — hides all internal service names, versions, and API key status
app.get('/api/health', createRateLimiter(300, 'health'), (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// Client security incident reporting endpoint (strictly rate-limited, sanitized)
const ALLOWED_CLIENT_INCIDENTS = new Set([
  'brute_force_login',
  'brute_force_mpin',
  'injection_attempt',
  'storage_tampering',
  'suspicious_activity',
]);

app.post('/api/security/alert', createRateLimiter(20, 'sec_report'), (req: Request, res: Response) => {
  const { kind, severity, summary } = (req.body || {}) as {
    kind?: string;
    severity?: string;
    summary?: string;
  };
  const safeKind = kind && ALLOWED_CLIENT_INCIDENTS.has(kind) ? kind : 'suspicious_activity';
  const safeSeverity: 'medium' | 'high' | 'critical' =
    severity === 'critical' || severity === 'high' || severity === 'medium' ? severity : 'high';
  const alert = recordServerSecurityAlert(
    safeKind,
    safeSeverity,
    typeof summary === 'string' && summary.trim() ? summary.trim() : 'Suspicious client activity detected.',
    '/client-guard'
  );
  return res.status(202).json({ received: true, id: alert.id });
});

// Authenticated Owner/Admin-only endpoint to retrieve recent server security warnings
app.get(
  '/api/security/alerts',
  createRateLimiter(300, 'sec_alerts'),
  requireFirebaseAuth,
  requireAdminAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const since = Number(req.query.since || 0);
    const items = Number.isFinite(since) && since > 0
      ? securityAlerts.filter((a) => a.timestamp > since).slice(0, 25)
      : securityAlerts.slice(0, 25);
    return res.json({ alerts: items });
  }
);

// Server-side financial calculation and validation for bills (authenticated, 100+ concurrent user ready)
interface CalcItemInput {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxRate?: number;
}

app.post(
  '/api/bills/calculate',
  createRateLimiter(600, 'bill_calc'),
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        items,
        overallDiscount = 0,
        labourCharge = 0,
        autoCharge = 0,
        amountPaid = 0,
      } = req.body as {
        items?: CalcItemInput[];
        overallDiscount?: number;
        taxEnabled?: boolean;
        gstType?: 'NONE' | 'CGST_SGST' | 'IGST';
        labourCharge?: number;
        autoCharge?: number;
        amountPaid?: number;
      };

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'At least one valid line item is required.' });
      }
      if (items.length > 200) {
        return res.status(400).json({ error: 'Maximum 200 items per bill.' });
      }

      let subtotal = 0;
      let totalItemDiscount = 0;
      const totalTax = 0;

      const calculatedItems = items.map((item) => {
        const qty = Number(item.quantity);
        const price = Number(item.unitPrice);
        const itemDisc = Math.max(0, Number(item.discount || 0));
        const rate = 0;

        if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
          throw new Error('Invalid quantity or price in line item.');
        }

        const gross = Math.round(qty * price * 100) / 100;
        const clampedDisc = Math.min(gross, Math.round(itemDisc * 100) / 100);
        const netBeforeTax = Math.round((gross - clampedDisc) * 100) / 100;
        const itemTax = 0;
        const lineTotal = netBeforeTax;

        subtotal += gross;
        totalItemDiscount += clampedDisc;

        return {
          productId: String(item.productId || '').slice(0, 128),
          productName: String(item.productName || '').slice(0, 160),
          quantity: qty,
          unitPrice: price,
          discount: clampedDisc,
          taxRate: rate,
          taxAmount: itemTax,
          lineTotal,
        };
      });

      subtotal = Math.round(subtotal * 100) / 100;
      const extraDiscount = Math.max(0, Math.round(Number(overallDiscount || 0) * 100) / 100);
      const maxExtraDiscount = Math.max(0, subtotal - totalItemDiscount);
      const clampedExtraDiscount = Math.min(extraDiscount, maxExtraDiscount);
      const discountAmount = Math.round((totalItemDiscount + clampedExtraDiscount) * 100) / 100;

      const taxableAmount = Math.round((subtotal - discountAmount) * 100) / 100;
      const cgstAmount = 0;
      const sgstAmount = 0;
      const igstAmount = 0;

      const safeLabourCharge = Math.max(0, Math.round((Number(labourCharge) || 0) * 100) / 100);
      const safeAutoCharge = Math.max(0, Math.round((Number(autoCharge) || 0) * 100) / 100);

      const grandTotal = Math.round((taxableAmount + safeLabourCharge + safeAutoCharge) * 100) / 100;
      const paid = Math.max(0, Math.min(grandTotal, Math.round(Number(amountPaid || 0) * 100) / 100));
      const pendingBalance = Math.max(0, Math.round((grandTotal - paid) * 100) / 100);

      let paymentStatus: 'paid' | 'partial' | 'pending' = 'pending';
      if (grandTotal === 0 || pendingBalance === 0) {
        paymentStatus = 'paid';
      } else if (paid > 0) {
        paymentStatus = 'partial';
      }

      return res.json({
        items: calculatedItems,
        subtotal,
        discountAmount,
        taxableAmount,
        gstType: 'NONE',
        cgstAmount,
        sgstAmount,
        igstAmount,
        totalTax,
        labourCharge: safeLabourCharge,
        autoCharge: safeAutoCharge,
        grandTotal,
        amountPaid: paid,
        pendingBalance,
        paymentStatus,
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid bill calculation payload.' });
    }
  }
);

// Low-latency AI assistant (authenticated)
app.post(
  '/api/ai/quick-assist',
  createRateLimiter(300, 'ai_quick'),
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({ error: 'Smart translation service is currently unavailable.' });
    }
    const { task, input } = req.body as { task?: string; input?: string };
    if (!input || typeof input !== 'string') {
      return res.status(400).json({ error: 'Input text is required.' });
    }

    try {
      const cleanInput = input.trim().slice(0, task === 'translate_telugu' ? 200 : 1500);
      if (!cleanInput) {
        return res.status(400).json({ error: 'Input text is required.' });
      }

      const isTranslate = task === 'translate_telugu';
      const prompt = isTranslate
        ? `Translate or transliterate this Indian cement/precast/construction/hardware shop product name from English into natural, accurate Telugu script (తెలుగు).
Rules:
- Return ONLY the Telugu product name in the "telugu" JSON field.
- Keep digits and measurements clear (e.g., "3FT Cement Ring" -> "3 అడుగుల సిమెంట్ రింగ్", "Door Frame" -> "దర్వాజా ఫ్రేమ్", "Cement Pipe 6 inch" -> "సిమెంట్ పైపు 6 ఇంచ్", "Flower Pot" -> "పూల కుండీ").
- Do NOT include English explanations, quotes, parentheses, or Latin letters unless it is a model code.
Product name: "${cleanInput}"`
        : `You are a concise assistant for a cement & construction products business. Respond clearly and briefly in plain text:\n${cleanInput}`;

      const translateSchema = {
        type: Type.OBJECT,
        properties: {
          telugu: { type: Type.STRING },
        },
        required: ['telugu'],
      };

      const modelAttempts: Array<{ model: string; useThinkingLow: boolean }> = [
        { model: 'gemini-4-hydrogen', useThinkingLow: true },
        { model: 'gemini-3.1-flash-lite', useThinkingLow: false },
      ];
      let lastParsedErr: ParsedGeminiError | null = null;
      for (const { model, useThinkingLow } of modelAttempts) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents: prompt,
              config: isTranslate
                ? {
                    ...(useThinkingLow ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
                    responseMimeType: 'application/json',
                    responseSchema: translateSchema,
                  }
                : useThinkingLow
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : undefined,
            });
            const rawText = (response.text || '').trim();
            let cleaned = '';
            if (isTranslate) {
              const parsedObj = parseJsonObjectSafe<{ telugu?: unknown }>(rawText, {});
              const candidate =
                typeof parsedObj.telugu === 'string' && parsedObj.telugu.trim()
                  ? parsedObj.telugu.trim()
                  : rawText
                      .replace(/^["'`\s*]+|["'`\s*]+$/g, '')
                      .split('\n')[0]
                      .trim();
              if (/[\u0C00-\u0C7F]/.test(candidate)) {
                cleaned = candidate.slice(0, 120);
              }
            } else {
              cleaned = rawText
                .replace(/^["'`\s*]+|["'`\s*]+$/g, '')
                .split('\n')[0]
                .trim();
            }
            if (cleaned) {
              return res.json({ text: cleaned });
            }
            throw new Error('Empty or invalid translation response');
          } catch (err: unknown) {
            lastParsedErr = parseGeminiError(err);
            if (!lastParsedErr.isTransient) break;
            if (attempt === 0) await sleep(350);
          }
        }
      }

      const formatted = formatCleanAiError(
        lastParsedErr || { code: 500, status: '', message: 'Service failed.', isTransient: false },
        false,
        'Smart assistant temporarily unavailable.',
        'స్మార్ట్ సహాయకుడు తాత్కాలికంగా అందుబాటులో లేదు.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      const formatted = formatCleanAiError(
        parsed,
        false,
        'Smart assistant temporarily unavailable.',
        'స్మార్ట్ సహాయకుడు తాత్కాలికంగా అందుబాటులో లేదు.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    }
  }
);

// High-Thinking Deep Business Insights (Owner/Admin-only authenticated)
app.post(
  '/api/ai/deep-insights',
  createRateLimiter(120, 'ai_insights'),
  requireFirebaseAuth,
  requireAdminAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const ai = getGeminiClient();
    const { summaryPayload, summaryData, question, language } = req.body as {
      summaryPayload?: unknown;
      summaryData?: unknown;
      question?: string;
      language?: string;
    };
    const isTe = language === 'te';
    if (!ai) {
      return res.status(503).json({
        error: isTe
          ? 'స్మార్ట్ విశ్లేషణ సేవ ప్రస్తుతం అందుబాటులో లేదు.'
          : 'Smart business insights service is currently unavailable.',
      });
    }

    try {
      const payload = summaryPayload ?? summaryData ?? {};
      const langInstruction = isTe
        ? 'CRITICAL: Respond 100% in Telugu script (తెలుగు) only. Do NOT include any English words or Latin characters anywhere in your response.'
        : 'Keep it structured and practical.';
      const prompt = `Analyze the following live cement business metrics and answer the owner's question with actionable financial, inventory restocking, pending-receivables collection, and margin insights. ${langInstruction}\n\nQuestion: ${String(question || 'Provide a complete business performance and risk audit.').slice(0, 500)}\n\nLive Business Data:\n${JSON.stringify(payload).slice(0, 12000)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-carbon',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        },
      });
      const text = (response.text || '').trim();
      return res.json({ text, analysis: text });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      const formatted = formatCleanAiError(
        parsed,
        isTe,
        'Deep business insights are temporarily unavailable.',
        'లోతైన వ్యాపార విశ్లేషణ తాత్కాలికంగా అందుబాటులో లేదు.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    }
  }
);

// High-Quality Product / Brand Image Generation (authenticated)
app.post(
  '/api/ai/generate-product-image',
  createRateLimiter(120, 'ai_image'),
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({ error: 'Studio photo generation service is currently unavailable.' });
    }
    const { prompt, imageSize = '1K', aspectRatio = '1:1' } = req.body as {
      prompt?: string;
      imageSize?: '1K' | '2K' | '4K';
      aspectRatio?: '1:1' | '4:3' | '16:9';
    };

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Image description is required.' });
    }
    const validSizes = ['1K', '2K', '4K'];
    const selectedSize = validSizes.includes(imageSize) ? imageSize : '1K';
    const validRatios = ['1:1', '4:3', '16:9'];
    const selectedRatio = validRatios.includes(aspectRatio) ? aspectRatio : '1:1';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [
            {
              text: `Clean commercial studio product photography of precast concrete / cement building item: ${prompt.slice(0, 500)}. Crisp daylight, neat construction yard or neutral architectural stone background, sharp edges, realistic concrete texture.`,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: selectedRatio,
            imageSize: selectedSize,
          },
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          return res.json({
            imageDataUrl: `data:${mime};base64,${part.inlineData.data}`,
            imageSize: selectedSize,
          });
        }
      }
      return res.status(502).json({ error: 'Could not generate product photo. Please try again.' });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      const formatted = formatCleanAiError(
        parsed,
        false,
        'Studio photo generation is temporarily unavailable. You can upload a photo from your device.',
        'ఫోటో తయారీ తాత్కాలికంగా అందుబాటులో లేదు.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    }
  }
);

// Scan handwritten / printed paper item list photo (authenticated)
interface CatalogSummaryInput {
  id: string;
  productCode?: string;
  name: string;
  nameTe?: string;
  category?: string;
  sellingPrice?: number;
  variantsSummary?: string;
}

app.post(
  '/api/ai/scan-paper-list',
  createRateLimiter(240, 'ai_scan'),
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const { imageDataUrl, catalog, language } = req.body as {
      imageDataUrl?: string;
      catalog?: CatalogSummaryInput[];
      language?: string;
    };
    const isTe = language === 'te';

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: isTe
          ? 'కాగితం జాబితా స్కాన్ సేవ ప్రస్తుతం అందుబాటులో లేదు.'
          : 'Paper list scanning service is currently unavailable.',
      });
    }

    if (!imageDataUrl || typeof imageDataUrl !== 'string' || imageDataUrl.length > 9_000_000) {
      return res.status(400).json({
        error: isTe
          ? 'చెల్లుబాటు అయ్యే ఫోటో పంపబడలేదు.'
          : 'A valid camera or gallery photo is required.',
      });
    }

    const dataUrlMatch = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
      imageDataUrl.trim()
    );
    if (!dataUrlMatch) {
      return res.status(400).json({
        error: isTe
          ? 'ఫోటో ఫార్మాట్ చెల్లదు. దయచేసి మళ్లీ ఫోటో తీయండి.'
          : 'Unsupported image format. Please capture or choose a JPEG, PNG, or WebP photo.',
      });
    }

    const rawMime = dataUrlMatch[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = dataUrlMatch[2];

    const safeCatalog = Array.isArray(catalog) ? catalog.slice(0, 300) : [];
    const validCatalogIds = new Set(safeCatalog.map((p) => String(p.id)));
    const catalogLines = safeCatalog
      .map((p) => {
        const tePart = p.nameTe ? ` / ${p.nameTe}` : '';
        const variantsPart = p.variantsSummary ? ` | Variants: ${p.variantsSummary}` : '';
        return `ID=${p.id} | Code=${p.productCode || ''} | Name=${p.name}${tePart} | Price=${Number(p.sellingPrice || 0)}${variantsPart}`;
      })
      .join('\n');

    try {
      const prompt = `You are an expert billing clerk reading a photo of a handwritten or printed customer item list on paper (written in English, Telugu script, Telugu written in English letters, or mixed numbers).

Extract EVERY item row written on the paper and match each row to the closest product and variant from the Shop Product Catalog below.

Rules:
1. Extract every visible item line (do not skip lines).
2. "writtenText": exact brief text as seen on paper for that line (e.g. "Darwaja 6FT - 2" or "గగులు 3ft x 4").
3. "matchedProductId": exact ID from the catalog below if there is a reasonable match; otherwise "".
4. "matchedVariantLabel": if the product has Variants listed and the paper mentions a size/variant (like 6FT, 9inch, 3ft, etc.), output the exact variant label string from the catalog; otherwise "".
5. "quantity": numeric quantity ordered on that line (must be > 0, default 1 if quantity is omitted).
6. "unitPrice": numeric rate per single unit ONLY if a unit rate is explicitly written on the paper for that item; otherwise 0 (0 tells the billing app to use the catalog/variant selling price).
7. "confidence": "high", "medium", or "low".

Shop Product Catalog:
${catalogLines || '(Empty catalog)'}`;

      const scanSchema = {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                writtenText: { type: Type.STRING },
                matchedProductId: { type: Type.STRING },
                matchedVariantLabel: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                unitPrice: { type: Type.NUMBER },
                confidence: { type: Type.STRING },
              },
              required: [
                'writtenText',
                'matchedProductId',
                'matchedVariantLabel',
                'quantity',
                'unitPrice',
                'confidence',
              ],
            },
          },
        },
        required: ['items'],
      };

      const contentsPayload = {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          { text: prompt },
        ],
      };

      const modelAttempts: Array<{ model: string; useThinkingLow: boolean }> = [
        { model: 'gemini-4-hydrogen', useThinkingLow: true },
        { model: 'gemini-4-hydrogen', useThinkingLow: true },
        { model: 'gemini-3.1-flash-lite', useThinkingLow: false },
        { model: 'gemini-3.1-flash-lite', useThinkingLow: false },
      ];

      let responseText = '';
      let lastParsedErr: ParsedGeminiError | null = null;

      for (let i = 0; i < modelAttempts.length; i++) {
        const { model, useThinkingLow } = modelAttempts[i];
        try {
          const response = await ai.models.generateContent({
            model,
            contents: contentsPayload,
            config: {
              ...(useThinkingLow ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              responseMimeType: 'application/json',
              responseSchema: scanSchema,
            },
          });
          responseText = response.text || '';
          lastParsedErr = null;
          break;
        } catch (err: unknown) {
          lastParsedErr = parseGeminiError(err);
          if (!lastParsedErr.isTransient) {
            break;
          }
          if (i < modelAttempts.length - 1) {
            await sleep(i === 0 ? 550 : 800);
          }
        }
      }

      if (lastParsedErr) {
        const formatted = formatCleanAiError(
          lastParsedErr,
          isTe,
          'Failed to scan paper item list. Please try again with a clearer photo.',
          'కాగితం జాబితాను చదవడం విఫలమైంది. దయచేసి స్పష్టమైన ఫోటోతో మళ్లీ ప్రయత్నించండి.'
        );
        return res.status(formatted.statusCode).json({ error: formatted.error });
      }

      const parsed = parseJsonObjectSafe<{ items?: unknown[] }>(responseText, {});

      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
      const normalizedItems = rawItems
        .slice(0, 100)
        .map((entry) => {
          const row = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
          const rawPid = typeof row.matchedProductId === 'string' ? row.matchedProductId.trim() : '';
          const matchedProductId = validCatalogIds.has(rawPid) ? rawPid : '';
          const qtyNum = Number(row.quantity);
          const quantity =
            Number.isFinite(qtyNum) && qtyNum > 0
              ? Math.min(10000, Math.round(qtyNum * 100) / 100)
              : 1;
          const priceNum = Number(row.unitPrice);
          const unitPrice =
            Number.isFinite(priceNum) && priceNum > 0
              ? Math.min(10_000_000, Math.round(priceNum * 100) / 100)
              : 0;
          const confRaw = String(row.confidence || 'medium').toLowerCase();
          const confidence =
            confRaw === 'high' || confRaw === 'medium' || confRaw === 'low' ? confRaw : 'medium';

          return {
            writtenText: String(row.writtenText || '').trim().slice(0, 140),
            matchedProductId,
            matchedVariantLabel: matchedProductId
              ? String(row.matchedVariantLabel || '').trim().slice(0, 60)
              : '',
            quantity,
            unitPrice,
            confidence,
          };
        })
        .filter((item) => item.writtenText.length > 0 || item.matchedProductId.length > 0);

      return res.json({
        items: normalizedItems,
      });
    } catch (err: unknown) {
      const parsed = parseGeminiError(err);
      const formatted = formatCleanAiError(
        parsed,
        isTe,
        'Failed to scan paper item list. Please try again with a clearer photo.',
        'కాగితం జాబితాను చదవడం విఫలమైంది. దయచేసి స్పష్టమైన ఫోటోతో మళ్లీ ప్రయత్నించండి.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    }
  }
);

// AI Vision Product & Stock Item Counter (supports Authenticated Owner/Staff AND Customer Portal Token)
app.post(
  '/api/ai/count-items',
  createRateLimiter(120, 'ai_count_items'),
  async (req: AuthenticatedRequest, res: Response) => {
    const { imageDataUrl, catalog, language, publicInvoiceToken, mode } = req.body as {
      imageDataUrl?: string;
      catalog?: CatalogSummaryInput[];
      language?: string;
      publicInvoiceToken?: string;
      mode?: 'admin' | 'staff' | 'customer';
    };
    const isTe = language === 'te';

    // Auth check: either valid Firebase ID token OR valid public customer invoice token
    const authHeader = req.headers.authorization || '';
    let isAuthenticatedUser = false;
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (!token || token.length > 8192) {
        return res.status(401).json({
          error: isTe ? 'సెషన్ చెల్లదు. మళ్లీ సైన్ ఇన్ చేయండి.' : 'Invalid session. Please sign in again.',
        });
      }
      try {
        req.authUser = await verifyFirebaseIdToken(token);
        isAuthenticatedUser = true;
      } catch {
        return res.status(401).json({
          error: isTe ? 'సెషన్ గడువు ముగిసింది. మళ్లీ సైన్ ఇన్ చేయండి.' : 'Session expired. Please sign in again.',
        });
      }
    } else if (
      typeof publicInvoiceToken === 'string' &&
      /^[a-zA-Z0-9_-]{16,128}$/.test(publicInvoiceToken.trim())
    ) {
      // Authoritatively verify the public customer invoice token exists and is not revoked
      const tokenValid = await verifyPublicInvoiceTokenInFirestore(publicInvoiceToken.trim());
      if (!tokenValid) {
        recordServerSecurityAlert(
          'unauthorized_api',
          'high',
          'Blocked invalid or revoked customer invoice token on item counter endpoint.',
          req.path
        );
        return res.status(401).json({
          error: isTe ? 'చెల్లుబాటు అయ్యే బిల్ లింక్ అవసరం.' : 'Valid customer invoice link required to count items.',
          securityWarning: true,
        });
      }
      isAuthenticatedUser = false;
    } else {
      return res.status(401).json({
        error: isTe ? 'సైన్ ఇన్ అవసరం.' : 'Authentication required to scan and count items.',
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: isTe
          ? 'ఐటెమ్ కౌంటర్ సేవ ప్రస్తుతం అందుబాటులో లేదు.'
          : 'Smart item counter service is currently unavailable.',
      });
    }

    if (!imageDataUrl || typeof imageDataUrl !== 'string' || imageDataUrl.length > 9_000_000) {
      return res.status(400).json({
        error: isTe
          ? 'చెల్లుబాటు అయ్యే కెమెరా లేదా గ్యాలరీ ఫోటో పంపండి.'
          : 'A valid camera or gallery photo is required.',
      });
    }

    const dataUrlMatch = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
      imageDataUrl.trim()
    );
    if (!dataUrlMatch) {
      return res.status(400).json({
        error: isTe
          ? 'ఫోటో ఫార్మాట్ చెల్లదు. దయచేసి మళ్లీ ఫోటో తీయండి.'
          : 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.',
      });
    }

    const rawMime = dataUrlMatch[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = dataUrlMatch[2];

    // Only expose shop catalog matching to authenticated owner/staff users
    const safeCatalog = isAuthenticatedUser && mode !== 'customer' && Array.isArray(catalog) ? catalog.slice(0, 300) : [];
    const validCatalogIds = new Set(safeCatalog.map((p) => String(p.id)));
    const catalogLines = safeCatalog
      .map((p) => {
        const tePart = p.nameTe ? ` / ${p.nameTe}` : '';
        const sizesPart = p.variantsSummary ? ` | Sizes=${p.variantsSummary}` : '';
        return `ID=${p.id} | Code=${p.productCode || ''} | Name=${p.name}${tePart} | Category=${p.category || ''}${sizesPart}`;
      })
      .join('\n');

    const langDirective = isTe
      ? 'Write all human-readable labels, summary, and notes in clear Telugu script (తెలుగు).'
      : 'Write all human-readable labels, summary, and notes in concise clear English.';

    const prompt = `You are a high-precision visual object counter (like CountAI) inspecting a photo of stacked, lined-up, or grouped physical items in a yard, warehouse, shop rack, truck, or delivery spot (such as cement bags, precast cement posts/poles, well rings/gagulu, door frames/darwaja, window frames/ketikelu, ventilators, slabs, bricks, tiles, pipes, boxes, or any physical units).

CRITICAL COUNTING & BOUNDING BOX RULES:
1. Detect EVERY individually visible physical unit in the image and return a tight rectangular bounding box for EACH separate item in the "detections" array.
2. Each detection MUST have integer coordinates on a 0 to 1000 normalized scale (0 = top/left edge, 1000 = bottom/right edge):
   - "ymin": top edge (0..999)
   - "xmin": left edge (0..999)
   - "ymax": bottom edge (1..1000, strictly > ymin)
   - "xmax": right edge (1..1000, strictly > xmin)
   - "label": short item name
3. Scan systematically ROW BY ROW from TOP to BOTTOM, and LEFT to RIGHT within each row.
4. NEVER merge two stacked/adjacent items into one box — draw a separate tight box around EVERY individual unit, edge, end-face, or bag so the user can visually verify every number (1, 2, 3, ..., N) overlaid on the photo.
5. Also group the counted items in the "items" summary array:
   - "label": clear name of the counted item type
   - "count": exact integer count of visible units of that type
   - "matchedProductId": ${safeCatalog.length > 0 ? 'exact ID from the Shop Product Catalog below if it clearly matches a catalog item; otherwise ""' : '""'}
   - "matchedVariantLabel": ${safeCatalog.length > 0 ? 'exact size label from the matched product Sizes list if clearly identifiable (e.g. "6FT", "3FT Ring"); otherwise ""' : '""'}
   - "confidence": "high", "medium", or "low"
   - "notes": concise row/stack breakdown (e.g. "16 rows × 2 columns = 32 units visible")
6. "totalCount": MUST equal the exact number of items detected in "detections" (or 0 if no countable items are visible).
7. "confidence": overall confidence ("high", "medium", or "low").
8. "summary": 1–2 clear sentences describing the total count and stack arrangement.
9. ${langDirective}

Return ONLY valid JSON matching the schema.

${safeCatalog.length > 0 ? `Shop Product Catalog:\n${catalogLines}` : ''}`;

    const countSchema = {
      type: Type.OBJECT,
      properties: {
        totalCount: { type: Type.INTEGER },
        confidence: { type: Type.STRING },
        summary: { type: Type.STRING },
        detections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              ymin: { type: Type.INTEGER },
              xmin: { type: Type.INTEGER },
              ymax: { type: Type.INTEGER },
              xmax: { type: Type.INTEGER },
              label: { type: Type.STRING },
            },
            required: ['ymin', 'xmin', 'ymax', 'xmax', 'label'],
          },
        },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              count: { type: Type.INTEGER },
              matchedProductId: { type: Type.STRING },
              matchedVariantLabel: { type: Type.STRING },
              confidence: { type: Type.STRING },
              notes: { type: Type.STRING },
            },
            required: ['label', 'count', 'matchedProductId', 'matchedVariantLabel', 'confidence', 'notes'],
          },
        },
      },
      required: ['totalCount', 'confidence', 'summary', 'detections', 'items'],
    };

    const contentsPayload = {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        { text: prompt },
      ],
    };

    const modelAttempts: Array<{ model: string; useSchema: boolean }> = [
      { model: 'gemini-4-hydrogen', useSchema: true },
      { model: 'gemini-4-hydrogen', useSchema: true },
      { model: 'gemini-4-hydrogen', useSchema: false },
    ];

    let responseText = '';
    let lastParsedErr: ParsedGeminiError | null = null;

    for (let i = 0; i < modelAttempts.length; i++) {
      const { model, useSchema } = modelAttempts[i];
      try {
        const response = await ai.models.generateContent({
          model,
          contents: contentsPayload,
          config: useSchema
            ? {
                responseMimeType: 'application/json',
                responseSchema: countSchema,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : {
                responseMimeType: 'application/json',
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
        });
        const candidateText = (response.text || '').trim();
        const probe = parseJsonObjectSafe<{
          totalCount?: unknown;
          items?: unknown[];
          detections?: unknown[];
        }>(candidateText, {});
        if (
          candidateText &&
          (typeof probe.totalCount !== 'undefined' ||
            Array.isArray(probe.items) ||
            Array.isArray(probe.detections))
        ) {
          responseText = candidateText;
          lastParsedErr = null;
          break;
        }
        throw new Error('Empty or malformed visual count response');
      } catch (err: unknown) {
        lastParsedErr = parseGeminiError(err);
        if (i < modelAttempts.length - 1) {
          await sleep(i === 0 ? 450 : 750);
        }
      }
    }

    if (lastParsedErr || !responseText) {
      const formatted = formatCleanAiError(
        lastParsedErr || { code: 500, status: '', message: 'Empty visual response', isTransient: false },
        isTe,
        'Could not count items from this photo. Please try again with a clearer, well-lit photo.',
        'ఈ ఫోటో నుండి వస్తువులను లెక్కించడం సాధ్యం కాలేదు. దయచేసి వెలుతురులో స్పష్టమైన ఫోటోతో మళ్లీ ప్రయత్నించండి.'
      );
      return res.status(formatted.statusCode).json({ error: formatted.error });
    }

    const parsed = parseJsonObjectSafe<{
      totalCount?: unknown;
      confidence?: unknown;
      summary?: unknown;
      detections?: unknown[];
      items?: unknown[];
    }>(responseText, {});

    // Normalize, deduplicate, and row-major sort bounding-box detections (0..1000 scale)
    interface NormalizedBox {
      ymin: number;
      xmin: number;
      ymax: number;
      xmax: number;
      label: string;
    }

    const rawDetections = Array.isArray(parsed.detections) ? parsed.detections : [];
    const cleanedBoxes: NormalizedBox[] = [];
    for (const entry of rawDetections.slice(0, 250)) {
      const row = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      let ymin = Number(row.ymin);
      let xmin = Number(row.xmin);
      let ymax = Number(row.ymax);
      let xmax = Number(row.xmax);
      // Support fallback box_2d array if returned without schema
      if (
        (!Number.isFinite(ymin) || !Number.isFinite(xmin) || !Number.isFinite(ymax) || !Number.isFinite(xmax)) &&
        Array.isArray(row.box_2d) &&
        row.box_2d.length === 4
      ) {
        [ymin, xmin, ymax, xmax] = row.box_2d.map((v) => Number(v));
      }
      if (![ymin, xmin, ymax, xmax].every((n) => Number.isFinite(n))) continue;
      // Handle 0..1 normalized coordinates if model emitted floats
      if (ymax <= 1 && xmax <= 1 && ymin >= 0 && xmin >= 0) {
        ymin *= 1000;
        xmin *= 1000;
        ymax *= 1000;
        xmax *= 1000;
      }
      const cYmin = Math.max(0, Math.min(995, Math.round(Math.min(ymin, ymax))));
      const cYmax = Math.max(cYmin + 5, Math.min(1000, Math.round(Math.max(ymin, ymax))));
      const cXmin = Math.max(0, Math.min(995, Math.round(Math.min(xmin, xmax))));
      const cXmax = Math.max(cXmin + 5, Math.min(1000, Math.round(Math.max(xmin, xmax))));
      const area = (cYmax - cYmin) * (cXmax - cXmin);
      // Skip degenerate tiny specks or whole-image boxes
      if (area < 120 || area > 920_000) continue;

      cleanedBoxes.push({
        ymin: cYmin,
        xmin: cXmin,
        ymax: cYmax,
        xmax: cXmax,
        label: String(row.label || (isTe ? 'వస్తువు' : 'Item')).trim().slice(0, 80),
      });
    }

    // Deduplicate heavily overlapping boxes (IoU > 0.72)
    const dedupedBoxes: NormalizedBox[] = [];
    const computeIou = (a: NormalizedBox, b: NormalizedBox): number => {
      const ix1 = Math.max(a.xmin, b.xmin);
      const iy1 = Math.max(a.ymin, b.ymin);
      const ix2 = Math.min(a.xmax, b.xmax);
      const iy2 = Math.min(a.ymax, b.ymax);
      if (ix2 <= ix1 || iy2 <= iy1) return 0;
      const inter = (ix2 - ix1) * (iy2 - iy1);
      const areaA = (a.xmax - a.xmin) * (a.ymax - a.ymin);
      const areaB = (b.xmax - b.xmin) * (b.ymax - b.ymin);
      return inter / Math.max(1, areaA + areaB - inter);
    };
    for (const box of cleanedBoxes) {
      if (!dedupedBoxes.some((existing) => computeIou(existing, box) > 0.72)) {
        dedupedBoxes.push(box);
      }
    }

    // Sort into clean visual reading order (rows top-to-bottom, left-to-right within each row)
    let sortedDetections: NormalizedBox[] = dedupedBoxes;
    if (dedupedBoxes.length > 1) {
      const heights = dedupedBoxes.map((b) => b.ymax - b.ymin).sort((a, b) => a - b);
      const medianH = heights[Math.floor(heights.length / 2)] || 40;
      const rowTolerance = Math.max(12, medianH * 0.52);
      const byTop = [...dedupedBoxes].sort(
        (a, b) => (a.ymin + a.ymax) / 2 - (b.ymin + b.ymax) / 2
      );
      const rows: NormalizedBox[][] = [];
      for (const box of byTop) {
        const cy = (box.ymin + box.ymax) / 2;
        const lastRow = rows[rows.length - 1];
        if (!lastRow) {
          rows.push([box]);
        } else {
          const rowAvgCy =
            lastRow.reduce((sum, item) => sum + (item.ymin + item.ymax) / 2, 0) / lastRow.length;
          if (Math.abs(cy - rowAvgCy) <= rowTolerance) {
            lastRow.push(box);
          } else {
            rows.push([box]);
          }
        }
      }
      sortedDetections = rows.flatMap((r) =>
        r.sort((a, b) => (a.xmin + a.xmax) / 2 - (b.xmin + b.xmax) / 2)
      );
    }

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const normalizedItems = rawItems
      .slice(0, 30)
      .map((entry) => {
        const row = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        const rawPid = typeof row.matchedProductId === 'string' ? row.matchedProductId.trim() : '';
        const matchedProductId = validCatalogIds.has(rawPid) ? rawPid : '';
        const matchedVariantLabel = matchedProductId
          ? String(row.matchedVariantLabel || '').trim().slice(0, 60)
          : '';
        const countNum = Math.round(Number(row.count));
        const count = Number.isFinite(countNum) && countNum >= 0 ? Math.min(100000, countNum) : 0;
        const confRaw = String(row.confidence || 'medium').toLowerCase();
        const confidence = confRaw === 'high' || confRaw === 'medium' || confRaw === 'low' ? confRaw : 'medium';
        return {
          label: String(row.label || (isTe ? 'వస్తువు' : 'Item')).trim().slice(0, 120),
          count,
          matchedProductId,
          matchedVariantLabel,
          confidence,
          notes: String(row.notes || '').trim().slice(0, 240),
        };
      })
      .filter((it) => it.count > 0 || it.label.length > 0);

    const sumFromItems = normalizedItems.reduce((acc, it) => acc + it.count, 0);
    const rawTotal = Math.round(Number(parsed.totalCount));
    const totalCount =
      sortedDetections.length > 0
        ? sortedDetections.length
        : sumFromItems > 0
          ? Math.min(100000, sumFromItems)
          : Number.isFinite(rawTotal) && rawTotal >= 0
            ? Math.min(100000, rawTotal)
            : 0;

    // Keep single-group item breakdown synchronized with exact numbered boxes count
    if (sortedDetections.length > 0 && normalizedItems.length === 1) {
      normalizedItems[0].count = sortedDetections.length;
    } else if (sortedDetections.length > 0 && normalizedItems.length === 0) {
      normalizedItems.push({
        label: sortedDetections[0].label || (isTe ? 'వస్తువు' : 'Detected Items'),
        count: sortedDetections.length,
        matchedProductId: '',
        matchedVariantLabel: '',
        confidence: 'medium',
        notes: isTe
          ? `ఫోటోలో ${sortedDetections.length} వస్తువులు గుర్తించబడ్డాయి.`
          : `${sortedDetections.length} individual items boxed and numbered.`,
      });
    }

    const confRaw = String(parsed.confidence || 'medium').toLowerCase();
    const confidence = confRaw === 'high' || confRaw === 'medium' || confRaw === 'low' ? confRaw : 'medium';
    const summary =
      String(parsed.summary || '').trim().slice(0, 400) ||
      (totalCount > 0
        ? isTe
          ? `మొత్తం ${totalCount} వస్తువులు గుర్తించబడ్డాయి.`
          : `Detected ${totalCount} item(s) in this photo.`
        : isTe
          ? 'ఈ ఫోటోలో లెక్కించదగిన వస్తువులు స్పష్టంగా కనిపించలేదు.'
          : 'No clearly countable items were detected in this photo.');

    return res.json({
      totalCount,
      confidence,
      summary,
      detections: sortedDetections,
      items: normalizedItems,
    });
  }
);

function injectAbsoluteAppPhotoMeta(html: string, req: Request): string {
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  // Strictly validate hostname[:port] to prevent HTML attribute/header injection
  if (!rawHost || !/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) || rawHost.length > 253) {
    return html;
  }
  const origin = `${proto}://${rawHost}`;
  const absoluteAppPhoto = `${origin}/app-logo-hd.png?v=5`;
  const rawPath = String(req.originalUrl || '/').slice(0, 512);
  const safePath = rawPath
    .replace(/[\r\n\t"'<>`\\]/g, '')
    .replace(/&/g, '&amp;');
  const absolutePageUrl = `${origin}${safePath.startsWith('/') ? safePath : `/${safePath}`}`;

  let out = html.replace(/content="\/app-logo-hd\.png(?:\?[^"]*)?"/g, `content="${absoluteAppPhoto}"`);
  if (!/property="og:url"/i.test(out)) {
    out = out.replace(
      /<meta property="og:type" content="website" \/>/i,
      `<meta property="og:type" content="website" />\n    <meta property="og:url" content="${absolutePageUrl}" />`
    );
  }
  return out;
}

async function startServer() {
  const httpServer = http.createServer(app);
  // Support 100+ simultaneous HTTP keep-alive connections smoothly
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.maxConnections = 500;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const withOg = injectAbsoluteAppPhotoMeta(transformed, req);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(withOg);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    let cachedIndexHtml: string | null = null;
    try {
      cachedIndexHtml = fs.readFileSync(distIndexPath, 'utf8');
    } catch {
      cachedIndexHtml = null;
    }

    app.use(
      express.static(distPath, {
        index: false,
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          const norm = filePath.replace(/\\/g, '/');
          if (norm.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(norm)) {
            res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
          } else if (norm.endsWith('/index.html') || norm.endsWith('/sw.js') || norm.endsWith('/manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      try {
        const rawHtml = cachedIndexHtml ?? fs.readFileSync(distIndexPath, 'utf8');
        const withOg = injectAbsoluteAppPhotoMeta(rawHtml, req);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }).send(withOg);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  // Final error handler: never leak stack traces, internal hostnames, or origin IP details
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error.' });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer();
