import { UserAccount, UserRole } from '../types/billing';
import { decryptJsonE2E, encryptJsonE2E, isE2EEncryptedPayload } from './e2eCrypto';
import { reportSecurityIncident } from './securityGuard';

export interface SavedMpinProfile {
  uid: string;
  email: string;
  username?: string;
  displayName: string;
  phoneNumber?: string;
  photoDataUrl?: string;
  role: UserRole;
  mpinHash: string;
  mpinSalt: string;
  failedAttempts: number;
  lockedUntilGoogle: boolean;
  updatedAt: number;
}

export interface SavedPasswordProfile {
  uid: string;
  username: string;
  email: string;
  authEmail: string;
  displayName: string;
  phoneNumber?: string;
  photoDataUrl?: string;
  role: UserRole;
  passwordHash: string;
  passwordSalt: string;
  updatedAt: number;
}

const MPIN_PROFILES_KEY = 'slp_mpin_profiles_v1';
const MPIN_LOCK_UID_KEY = 'slp_mpin_locked_uid';
const PASSWORD_PROFILES_KEY = 'slp_password_profiles_v1';
const OFFLINE_UNLOCKED_UID_KEY = 'slp_offline_unlocked_uid';
const CACHED_USER_PREFIX = 'slp_cached_user_';
const MAX_MPIN_ATTEMPTS = 5;

// OWASP 2024+ recommended PBKDF2-HMAC-SHA256 work factor (with backward compatibility for legacy 100k hashes)
const PBKDF2_ITERATIONS_V2 = 210_000;
const PBKDF2_ITERATIONS_LEGACY = 100_000;
const HASH_PREFIX_V2 = `pbkdf2_sha256$${PBKDF2_ITERATIONS_V2}$`;

// In-memory decrypted mirrors backed by AES-256-GCM encrypted localStorage persistence
let mpinProfilesCache: SavedMpinProfile[] | null = null;
let passwordProfilesCache: SavedPasswordProfile[] | null = null;
const cachedUserAccountsMap = new Map<string, UserAccount>();
let vaultHydrationPromise: Promise<void> | null = null;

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

async function derivePbkdf2Hex(
  secret: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS_V2
): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseStoredHash(expectedHash: string): { iterations: number; hexDigest: string } | null {
  const trimmed = expectedHash.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('pbkdf2_sha256$')) {
    const parts = trimmed.split('$');
    if (parts.length === 3) {
      const iterations = Number(parts[1]);
      if (Number.isFinite(iterations) && iterations >= 10_000 && iterations <= 1_000_000 && parts[2].length === 64) {
        return { iterations, hexDigest: parts[2] };
      }
    }
    return null;
  }
  // Legacy 100,000-iteration raw 64-char SHA-256 hex digest
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    return { iterations: PBKDF2_ITERATIONS_LEGACY, hexDigest: trimmed.toLowerCase() };
  }
  return null;
}

function persistEncryptedKeyAsync(storageKey: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  void encryptJsonE2E(value, storageKey)
    .then((ciphertext) => {
      try {
        localStorage.setItem(storageKey, ciphertext);
      } catch {
        // ignore quota errors
      }
    })
    .catch(() => {
      // Do not fall back to plaintext storage for sensitive credentials
    });
}

/**
 * Hydrates AES-256-GCM encrypted local credential profiles into memory on startup
 * and automatically upgrades any legacy plaintext localStorage entries to encrypted ciphertext.
 */
export function initEncryptedCredentialVault(): Promise<void> {
  if (vaultHydrationPromise) return vaultHydrationPromise;
  vaultHydrationPromise = (async () => {
    if (typeof localStorage === 'undefined') return;

    // 1. Hydrate MPIN profiles
    try {
      const rawMpin = localStorage.getItem(MPIN_PROFILES_KEY);
      if (rawMpin) {
        if (isE2EEncryptedPayload(rawMpin)) {
          const decrypted = await decryptJsonE2E<SavedMpinProfile[]>(rawMpin, MPIN_PROFILES_KEY);
          if (Array.isArray(decrypted)) {
            mpinProfilesCache = decrypted.filter(
              (p): p is SavedMpinProfile =>
                Boolean(p && typeof p.uid === 'string' && typeof p.mpinHash === 'string' && typeof p.mpinSalt === 'string')
            );
          }
        } else {
          // Legacy plaintext migration -> encrypt immediately
          const parsed = JSON.parse(rawMpin);
          if (Array.isArray(parsed)) {
            mpinProfilesCache = parsed.filter(
              (p): p is SavedMpinProfile =>
                Boolean(p && typeof p.uid === 'string' && typeof p.mpinHash === 'string' && typeof p.mpinSalt === 'string')
            );
            persistEncryptedKeyAsync(MPIN_PROFILES_KEY, mpinProfilesCache);
          }
        }
      } else {
        mpinProfilesCache = [];
      }
    } catch {
      mpinProfilesCache = [];
      try {
        localStorage.removeItem(MPIN_PROFILES_KEY);
      } catch {
        // ignore
      }
      reportSecurityIncident('storage_tampering');
    }

    // 2. Hydrate Password profiles
    try {
      const rawPwd = localStorage.getItem(PASSWORD_PROFILES_KEY);
      if (rawPwd) {
        if (isE2EEncryptedPayload(rawPwd)) {
          const decrypted = await decryptJsonE2E<SavedPasswordProfile[]>(rawPwd, PASSWORD_PROFILES_KEY);
          if (Array.isArray(decrypted)) {
            passwordProfilesCache = decrypted.filter(
              (p): p is SavedPasswordProfile =>
                Boolean(
                  p &&
                    typeof p.uid === 'string' &&
                    typeof p.username === 'string' &&
                    typeof p.passwordHash === 'string' &&
                    typeof p.passwordSalt === 'string'
                )
            );
          }
        } else {
          const parsed = JSON.parse(rawPwd);
          if (Array.isArray(parsed)) {
            passwordProfilesCache = parsed.filter(
              (p): p is SavedPasswordProfile =>
                Boolean(
                  p &&
                    typeof p.uid === 'string' &&
                    typeof p.username === 'string' &&
                    typeof p.passwordHash === 'string' &&
                    typeof p.passwordSalt === 'string'
                )
            );
            persistEncryptedKeyAsync(PASSWORD_PROFILES_KEY, passwordProfilesCache);
          }
        }
      } else {
        passwordProfilesCache = [];
      }
    } catch {
      passwordProfilesCache = [];
      try {
        localStorage.removeItem(PASSWORD_PROFILES_KEY);
      } catch {
        // ignore
      }
      reportSecurityIncident('storage_tampering');
    }

    // 3. Hydrate cached UserAccounts
    try {
      const keysToCheck: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHED_USER_PREFIX)) {
          keysToCheck.push(k);
        }
      }
      for (const key of keysToCheck) {
        const uid = key.slice(CACHED_USER_PREFIX.length);
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          if (isE2EEncryptedPayload(raw)) {
            const acct = await decryptJsonE2E<UserAccount>(raw, key);
            if (acct && acct.uid) cachedUserAccountsMap.set(uid, acct);
          } else {
            const parsed = JSON.parse(raw) as UserAccount;
            if (parsed && parsed.uid) {
              cachedUserAccountsMap.set(uid, parsed);
              persistEncryptedKeyAsync(key, parsed);
            }
          }
        } catch {
          localStorage.removeItem(key);
          reportSecurityIncident('storage_tampering');
        }
      }
    } catch {
      // ignore storage enumeration issues
    }
  })();

  return vaultHydrationPromise;
}

export function isValidFourDigitMpin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,40}$/.test(username);
}

export function isValidSecretPassword(password: string): boolean {
  return password.length >= 4 && password.length <= 128;
}

/**
 * Firebase Auth requires >= 6 characters. For short 4-5 char PIN-style passwords
 * entered by shop owners/staff, wrap deterministically for Firebase Auth while
 * salted PBKDF2-HMAC-SHA256 (210,000 iterations) hashes & verifies the exact password.
 */
export function toFirebaseAuthPassword(password: string): string {
  if (password.length >= 6) return password;
  return `SlpAuth#v1#${password}#key`;
}

export function usernameToSyntheticEmail(username: string): string {
  return `${normalizeUsername(username)}@slpstaff.local`;
}

export function generateMpinSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashMpin(pin: string, saltHex: string): Promise<string> {
  if (!isValidFourDigitMpin(pin)) {
    throw new Error('MPIN must be exactly 4 numeric digits.');
  }
  const hex = await derivePbkdf2Hex(pin, saltHex, PBKDF2_ITERATIONS_V2);
  return `${HASH_PREFIX_V2}${hex}`;
}

export async function verifyMpinHash(
  pin: string,
  saltHex: string,
  expectedHash: string
): Promise<boolean> {
  if (!isValidFourDigitMpin(pin) || !saltHex || !expectedHash) return false;
  const parsed = parseStoredHash(expectedHash);
  if (!parsed) return false;
  const computed = await derivePbkdf2Hex(pin, saltHex, parsed.iterations);
  return constantTimeEqual(computed, parsed.hexDigest);
}

export async function hashSecretPassword(password: string, saltHex: string): Promise<string> {
  if (!isValidSecretPassword(password)) {
    throw new Error('Password must be at least 4 characters long.');
  }
  const hex = await derivePbkdf2Hex(password, saltHex, PBKDF2_ITERATIONS_V2);
  return `${HASH_PREFIX_V2}${hex}`;
}

export async function verifySecretPassword(
  password: string,
  saltHex: string,
  expectedHash: string
): Promise<boolean> {
  if (!isValidSecretPassword(password) || !saltHex || !expectedHash) return false;
  const parsed = parseStoredHash(expectedHash);
  if (!parsed) return false;
  const computed = await derivePbkdf2Hex(password, saltHex, parsed.iterations);
  return constantTimeEqual(computed, parsed.hexDigest);
}

export function loadSavedMpinProfiles(): SavedMpinProfile[] {
  if (mpinProfilesCache !== null) return mpinProfilesCache;
  try {
    const raw = localStorage.getItem(MPIN_PROFILES_KEY);
    if (!raw || isE2EEncryptedPayload(raw)) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (p): p is SavedMpinProfile =>
        Boolean(p && typeof p.uid === 'string' && typeof p.mpinHash === 'string' && typeof p.mpinSalt === 'string')
    );
    mpinProfilesCache = valid;
    persistEncryptedKeyAsync(MPIN_PROFILES_KEY, valid);
    return valid;
  } catch {
    return [];
  }
}

function saveMpinProfiles(profiles: SavedMpinProfile[]) {
  mpinProfilesCache = profiles;
  persistEncryptedKeyAsync(MPIN_PROFILES_KEY, profiles);
}

export function upsertSavedMpinProfile(
  profile: Omit<SavedMpinProfile, 'failedAttempts' | 'lockedUntilGoogle' | 'updatedAt'> & {
    resetAttempts?: boolean;
  }
): SavedMpinProfile[] {
  const existing = loadSavedMpinProfiles();
  const prev = existing.find((p) => p.uid === profile.uid);
  const nextItem: SavedMpinProfile = {
    uid: profile.uid,
    email: profile.email,
    username: profile.username || prev?.username || '',
    displayName: profile.displayName,
    phoneNumber: profile.phoneNumber || '',
    photoDataUrl: profile.photoDataUrl || '',
    role: profile.role,
    mpinHash: profile.mpinHash,
    mpinSalt: profile.mpinSalt,
    failedAttempts: profile.resetAttempts ? 0 : prev?.failedAttempts ?? 0,
    lockedUntilGoogle: profile.resetAttempts ? false : prev?.lockedUntilGoogle ?? false,
    updatedAt: Date.now(),
  };
  const next = [nextItem, ...existing.filter((p) => p.uid !== profile.uid)].slice(0, 12);
  saveMpinProfiles(next);
  return next;
}

export function recordMpinAttempt(
  uid: string,
  success: boolean
): { profiles: SavedMpinProfile[]; remainingAttempts: number; locked: boolean; failedCount: number } {
  const existing = loadSavedMpinProfiles();
  let remainingAttempts = MAX_MPIN_ATTEMPTS;
  let locked = false;
  let failedCount = 0;

  const next = existing.map((p) => {
    if (p.uid !== uid) return p;
    if (success) {
      remainingAttempts = MAX_MPIN_ATTEMPTS;
      locked = false;
      failedCount = 0;
      return { ...p, failedAttempts: 0, lockedUntilGoogle: false, updatedAt: Date.now() };
    }
    const attempts = (p.failedAttempts || 0) + 1;
    failedCount = attempts;
    locked = attempts >= MAX_MPIN_ATTEMPTS;
    remainingAttempts = Math.max(0, MAX_MPIN_ATTEMPTS - attempts);
    return {
      ...p,
      failedAttempts: attempts,
      lockedUntilGoogle: locked,
      updatedAt: Date.now(),
    };
  });

  saveMpinProfiles(next);
  if (!success && failedCount >= 3) {
    reportSecurityIncident(
      'brute_force_mpin',
      locked
        ? 'MPIN locked after 5 consecutive failed unlock attempts.'
        : `Detected ${failedCount} consecutive failed MPIN unlock attempts.`
    );
  }
  return { profiles: next, remainingAttempts, locked, failedCount };
}

export function removeSavedMpinProfileByUid(uid: string): SavedMpinProfile[] {
  const next = loadSavedMpinProfiles().filter((p) => p.uid !== uid);
  saveMpinProfiles(next);
  if (getMpinLockUid() === uid) {
    setMpinLockUid(null);
  }
  return next;
}

export function loadSavedPasswordProfiles(): SavedPasswordProfile[] {
  if (passwordProfilesCache !== null) return passwordProfilesCache;
  try {
    const raw = localStorage.getItem(PASSWORD_PROFILES_KEY);
    if (!raw || isE2EEncryptedPayload(raw)) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (p): p is SavedPasswordProfile =>
        Boolean(
          p &&
            typeof p.uid === 'string' &&
            typeof p.username === 'string' &&
            typeof p.passwordHash === 'string' &&
            typeof p.passwordSalt === 'string'
        )
    );
    passwordProfilesCache = valid;
    persistEncryptedKeyAsync(PASSWORD_PROFILES_KEY, valid);
    return valid;
  } catch {
    return [];
  }
}

function savePasswordProfiles(profiles: SavedPasswordProfile[]) {
  passwordProfilesCache = profiles;
  persistEncryptedKeyAsync(PASSWORD_PROFILES_KEY, profiles);
}

export function upsertSavedPasswordProfile(
  profile: Omit<SavedPasswordProfile, 'updatedAt'>
): SavedPasswordProfile[] {
  const existing = loadSavedPasswordProfiles();
  const nextItem: SavedPasswordProfile = {
    uid: profile.uid,
    username: normalizeUsername(profile.username),
    email: profile.email.toLowerCase(),
    authEmail: profile.authEmail.toLowerCase(),
    displayName: profile.displayName,
    phoneNumber: profile.phoneNumber || '',
    photoDataUrl: profile.photoDataUrl || '',
    role: profile.role,
    passwordHash: profile.passwordHash,
    passwordSalt: profile.passwordSalt,
    updatedAt: Date.now(),
  };
  const next = [nextItem, ...existing.filter((p) => p.uid !== profile.uid)].slice(0, 12);
  savePasswordProfiles(next);
  return next;
}

export function findSavedPasswordProfileByIdentifier(identifier: string): SavedPasswordProfile | null {
  const clean = normalizeUsername(identifier);
  if (!clean) return null;
  const profiles = loadSavedPasswordProfiles();
  return (
    profiles.find(
      (p) => p.username === clean || p.email === clean || p.authEmail === clean
    ) || null
  );
}

export function removeSavedPasswordProfileByUid(uid: string): SavedPasswordProfile[] {
  const next = loadSavedPasswordProfiles().filter((p) => p.uid !== uid);
  savePasswordProfiles(next);
  return next;
}

export function getMpinLockUid(): string | null {
  try {
    return localStorage.getItem(MPIN_LOCK_UID_KEY);
  } catch {
    return null;
  }
}

export function setMpinLockUid(uid: string | null) {
  try {
    if (uid) {
      localStorage.setItem(MPIN_LOCK_UID_KEY, uid);
    } else {
      localStorage.removeItem(MPIN_LOCK_UID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getOfflineUnlockedUid(): string | null {
  try {
    return localStorage.getItem(OFFLINE_UNLOCKED_UID_KEY);
  } catch {
    return null;
  }
}

export function setOfflineUnlockedUid(uid: string | null) {
  try {
    if (uid) {
      localStorage.setItem(OFFLINE_UNLOCKED_UID_KEY, uid);
    } else {
      localStorage.removeItem(OFFLINE_UNLOCKED_UID_KEY);
    }
  } catch {
    // ignore
  }
}

export function getCachedUserAccount(uid: string): UserAccount | null {
  const mem = cachedUserAccountsMap.get(uid);
  if (mem) return mem;
  try {
    const key = `${CACHED_USER_PREFIX}${uid}`;
    const raw = localStorage.getItem(key);
    if (!raw || isE2EEncryptedPayload(raw)) return null;
    const parsed = JSON.parse(raw) as UserAccount;
    cachedUserAccountsMap.set(uid, parsed);
    persistEncryptedKeyAsync(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function setCachedUserAccount(uid: string, account: UserAccount) {
  cachedUserAccountsMap.set(uid, account);
  persistEncryptedKeyAsync(`${CACHED_USER_PREFIX}${uid}`, account);
}

export function removeCachedUserAccount(uid: string) {
  cachedUserAccountsMap.delete(uid);
  try {
    localStorage.removeItem(`${CACHED_USER_PREFIX}${uid}`);
  } catch {
    // ignore
  }
}

export async function compressProfilePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected photo.'));
      el.src = objectUrl;
    });

    const targetSize = 240;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing unavailable.');

    const srcMin = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - srcMin) / 2);
    const sy = Math.max(0, (img.height - srcMin) / 2);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, srcMin, srcMin, 0, 0, targetSize, targetSize);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (dataUrl.length > 90000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
    if (dataUrl.length > 110000) {
      canvas.width = 180;
      canvas.height = 180;
      const ctx2 = canvas.getContext('2d');
      ctx2?.drawImage(img, sx, sy, srcMin, srcMin, 0, 0, 180, 180);
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
