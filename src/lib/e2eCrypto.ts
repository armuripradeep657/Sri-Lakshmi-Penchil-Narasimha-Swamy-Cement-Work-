/**
 * End-to-End Encryption (AES-256-GCM) & Personal Information (PII) Masking Utilities.
 * Uses the browser's native Web Crypto API (SubtleCrypto) for authenticated encryption
 * with a unique 96-bit IV per encrypted record.
 */

const E2E_PREFIX = 'e2e:v1:';
const VAULT_SEED_KEY = 'slp_e2e_vault_seed_v1';
const E2E_PBKDF2_ITERATIONS = 120_000;

let cachedAesKeyPromise: Promise<CryptoKey> | null = null;

/**
 * Immediately clears the in-memory derived AES-256-GCM key cache and removes the local vault seed.
 * Called during emergency intrusion self-defense purge.
 */
export function resetE2EVaultCache(): void {
  cachedAesKeyPromise = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(VAULT_SEED_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function getOrCreateDeviceVaultSeed(): string {
  if (typeof localStorage === 'undefined') {
    return 'slp-ephemeral-session-seed';
  }
  try {
    let seed = localStorage.getItem(VAULT_SEED_KEY);
    if (!seed || seed.length < 32) {
      const rand = new Uint8Array(32);
      crypto.getRandomValues(rand);
      seed = bytesToHex(rand);
      localStorage.setItem(VAULT_SEED_KEY, seed);
    }
    return seed;
  } catch {
    return 'slp-fallback-vault-seed';
  }
}

async function getDeviceAesKey(contextSalt = 'slp-e2e-v1'): Promise<CryptoKey> {
  if (contextSalt === 'slp-e2e-v1' && cachedAesKeyPromise) {
    return cachedAesKeyPromise;
  }
  const derive = async (): Promise<CryptoKey> => {
    const encoder = new TextEncoder();
    const originPart = typeof window !== 'undefined' ? window.location.origin : 'local-origin';
    const seed = getOrCreateDeviceVaultSeed();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(`${seed}::${originPart}::slp-billing-e2e`),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const saltBytes = encoder.encode(`slp-salt:${contextSalt}`);
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: E2E_PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  };

  if (contextSalt === 'slp-e2e-v1') {
    cachedAesKeyPromise = derive();
    return cachedAesKeyPromise;
  }
  return derive();
}

export function isE2EEncryptedPayload(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(E2E_PREFIX);
}

/**
 * Encrypts a UTF-8 string using AES-256-GCM with a fresh random 12-byte IV.
 * Output format: e2e:v1:<24-char-iv-hex>:<ciphertext+authTag-hex>
 */
export async function encryptStringE2E(plaintext: string, contextSalt = 'slp-e2e-v1'): Promise<string> {
  const key = await getDeviceAesKey(contextSalt);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return `${E2E_PREFIX}${bytesToHex(iv)}:${bytesToHex(new Uint8Array(cipherBuffer))}`;
}

/**
 * Decrypts an AES-256-GCM payload produced by encryptStringE2E.
 * Throws if ciphertext or authentication tag was tampered with.
 */
export async function decryptStringE2E(payload: string, contextSalt = 'slp-e2e-v1'): Promise<string> {
  if (!isE2EEncryptedPayload(payload)) {
    throw new Error('Payload is not E2E encrypted.');
  }
  const rest = payload.slice(E2E_PREFIX.length);
  const sepIdx = rest.indexOf(':');
  if (sepIdx !== 24) {
    throw new Error('Malformed encrypted payload header.');
  }
  const ivHex = rest.slice(0, sepIdx);
  const cipherHex = rest.slice(sepIdx + 1);
  if (!cipherHex || cipherHex.length < 32) {
    throw new Error('Malformed encrypted ciphertext.');
  }

  const key = await getDeviceAesKey(contextSalt);
  const iv = hexToBytes(ivHex);
  const cipherBytes = hexToBytes(cipherHex);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer,
    },
    key,
    cipherBytes.buffer.slice(cipherBytes.byteOffset, cipherBytes.byteOffset + cipherBytes.byteLength) as ArrayBuffer
  );
  return new TextDecoder().decode(plainBuffer);
}

export async function encryptJsonE2E(value: unknown, contextSalt = 'slp-e2e-v1'): Promise<string> {
  return encryptStringE2E(JSON.stringify(value), contextSalt);
}

export async function decryptJsonE2E<T>(payload: string, contextSalt = 'slp-e2e-v1'): Promise<T> {
  const text = await decryptStringE2E(payload, contextSalt);
  return JSON.parse(text) as T;
}

/**
 * Masks an email address to hide personal details while remaining recognizable.
 * Example: "pradeep.kumar@gmail.com" -> "pr***@g***l.com"
 */
export function maskEmail(email?: string | null): string {
  if (!email) return '—';
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '•••@•••';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const maskedLocal =
    local.length <= 2 ? `${local[0] || '*'}•` : `${local.slice(0, 2)}${'•'.repeat(Math.min(5, local.length - 2))}`;
  const dotIdx = domain.lastIndexOf('.');
  if (dotIdx <= 1) {
    return `${maskedLocal}@•••`;
  }
  const host = domain.slice(0, dotIdx);
  const tld = domain.slice(dotIdx);
  const maskedHost = `${host[0] || '•'}${'•'.repeat(Math.min(4, Math.max(2, host.length - 1)))}`;
  return `${maskedLocal}@${maskedHost}${tld}`;
}

/**
 * Masks a phone number, keeping only the last 2–3 digits visible.
 * Example: "9912179771" -> "•••••••771"
 */
export function maskPhone(phone?: string | null): string {
  if (!phone) return '—';
  const clean = phone.trim();
  if (!clean) return '—';
  const digits = clean.replace(/\D/g, '');
  if (digits.length <= 3) return '••••';
  return `${'•'.repeat(Math.min(7, digits.length - 3))}${digits.slice(-3)}`;
}

/**
 * Masks a street/delivery address when Privacy Mode is enabled.
 */
export function maskAddress(address?: string | null): string {
  if (!address) return '—';
  const trimmed = address.trim();
  if (!trimmed) return '—';
  if (trimmed.length <= 4) return '••••';
  return `${trimmed.slice(0, 2)}••••••`;
}

/**
 * Masks a UID for logs so raw identifiers are not printed.
 */
export function maskUid(uid?: string | null): string {
  if (!uid) return 'anon';
  if (uid.length <= 6) return '•••';
  return `${uid.slice(0, 3)}•••${uid.slice(-3)}`;
}

/**
 * Removes sensitive internal metadata, API key mentions, and PII from error messages.
 */
export function sanitizePublicError(raw: string): string {
  if (/INTERNAL ASSERTION FAILED|Unexpected state \(ID:/i.test(raw)) {
    return 'Temporary database sync issue occurred. Please reload the app and try again.';
  }
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
    .replace(/https?:\/\/console\.firebase\.google\.com[^\s)]+/gi, '[restricted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (m) => maskEmail(m))
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, (m) => maskPhone(m))
    .replace(/Gemini API key/gi, 'Service configuration')
    .replace(/Settings\s*>\s*Secrets/gi, 'administrator settings');
}
