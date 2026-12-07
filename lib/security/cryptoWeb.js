// Pure WebCrypto + standard JS cryptographic utilities shared across Cloudflare Workers and Node 24
// Never falls back to hardcoded secrets or plaintext password comparisons.

const KNOWN_WEAK_SECRETS = new Set([
  'badi_katori_secret_key_12345',
  'secret',
  'default_secret',
  'changeme',
  'password',
  'jwt_secret'
]);

const KNOWN_WEAK_PASSWORDS = new Set([
  '1234',
  '12345',
  '123456',
  '12345678',
  'password',
  'password123',
  'admin',
  'admin123',
  'owner',
  'ownerpassword',
  'bk2022',
  'bkoperation/89*',
  'manager',
  'managerbk/09#',
  'lppassword',
  'qwerty'
]);

export const JWT_ISSUER = 'chinese-wala-pos';
export const JWT_AUDIENCE = 'chinese-wala-pos-api';

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

export function base64UrlToBytes(b64u) {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqualStr(a, b) {
  const strA = String(a ?? '');
  const strB = String(b ?? '');
  const enc = new TextEncoder();
  const bufA = enc.encode(strA);
  const bufB = enc.encode(strB);
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < bufA.length ? bufA[i] : 0;
    const bb = i < bufB.length ? bufB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0 && bufA.length === bufB.length;
}

export function generateRandomHex(numBytes = 32) {
  const bytes = new Uint8Array(numBytes);
  globalThis.crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function generateRandomToken(numBytes = 32) {
  const bytes = new Uint8Array(numBytes);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return toHex(new Uint8Array(sig));
}

export async function verifyHmacSha256Hex(secret, message, providedHex) {
  if (!secret || !providedHex || typeof providedHex !== 'string') return false;
  const normalized = providedHex.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) return false;
  const expected = await hmacSha256Hex(secret, message);
  return timingSafeEqualStr(expected, normalized);
}

export function validateJwtSecret(rawSecret) {
  if (!rawSecret || typeof rawSecret !== 'string') {
    return { valid: false, reason: 'JWT_SECRET is not configured' };
  }
  const secret = rawSecret.trim();
  if (secret.length < 32) {
    return { valid: false, reason: 'JWT_SECRET must be at least 32 characters' };
  }
  if (KNOWN_WEAK_SECRETS.has(secret.toLowerCase())) {
    return { valid: false, reason: 'JWT_SECRET cannot use a known leaked or default value' };
  }
  return { valid: true, secret };
}

export function requireJwtSecret(cfEnv) {
  const raw =
    (cfEnv && cfEnv.JWT_SECRET) ||
    (typeof process !== 'undefined' && process.env && process.env.JWT_SECRET) ||
    '';
  const check = validateJwtSecret(raw);
  if (!check.valid) {
    return null;
  }
  return check.secret;
}

export function validatePasswordStrength(password, { minLength = 10 } = {}) {
  if (typeof password !== 'string') {
    return { ok: false, error: 'Password must be a non-empty string.' };
  }
  const trimmed = password.trim();
  if (trimmed.length < minLength) {
    return { ok: false, error: `Password must be at least ${minLength} characters long.` };
  }
  if (trimmed.length > 128) {
    return { ok: false, error: 'Password exceeds maximum allowed length (128).' };
  }
  if (KNOWN_WEAK_PASSWORDS.has(trimmed.toLowerCase())) {
    return { ok: false, error: 'Password matches a banned/compromised default password.' };
  }
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  const hasDigit = /\d/.test(trimmed);
  const hasSpecial = /[^A-Za-z0-9]/.test(trimmed);
  const classes = [hasLower, hasUpper, hasDigit, hasSpecial].filter(Boolean).length;
  if (classes < 3) {
    return { ok: false, error: 'Password must include at least 3 of: uppercase, lowercase, number, symbol.' };
  }
  return { ok: true };
}

async function derivePbkdf2Hex(password, salt, iterations = 100000) {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(String(salt)),
      iterations,
      hash: 'SHA-512'
    },
    keyMaterial,
    64 * 8
  );
  return toHex(new Uint8Array(derivedBits));
}

// 100,000 iterations is the WebCrypto maximum supported natively on Cloudflare Workers runtime.
export async function hashPasswordPbkdf2(password, iterations = 100000) {
  if (!password || typeof password !== 'string') {
    throw new Error('Cannot hash empty password');
  }
  const salt = generateRandomHex(16);
  const hash = await derivePbkdf2Hex(password, salt, iterations);
  return `pbkdf2_sha512$${iterations}$${salt}$${hash}`;
}

export async function verifyPasswordWebDetailed(password, storedPassword) {
  if (!password || typeof password !== 'string' || !storedPassword || typeof storedPassword !== 'string') {
    return { valid: false, needsUpgrade: false };
  }
  const str = storedPassword.trim();
  if (!str) return { valid: false, needsUpgrade: false };

  if (str.startsWith('pbkdf2_sha512$')) {
    const parts = str.split('$');
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iters = parseInt(parts[1], 10);
    const salt = parts[2];
    const expected = parts[3];
    if (!Number.isFinite(iters) || iters < 1000 || iters > 100000 || !salt || !expected) {
      return { valid: false, needsUpgrade: false };
    }
    const derived = await derivePbkdf2Hex(password, salt, iters);
    const valid = timingSafeEqualStr(derived, expected);
    return { valid, needsUpgrade: valid && iters < 100000 };
  }

  // Legacy salt:hash (1000 iter PBKDF2-SHA512) — kept strictly for non-destructive existing DB migration on login
  if (str.includes(':') && !str.startsWith('$')) {
    const idx = str.indexOf(':');
    const salt = str.slice(0, idx);
    const originalHash = str.slice(idx + 1);
    if (!salt || !originalHash || salt.length < 16 || originalHash.length !== 128) {
      return { valid: false, needsUpgrade: false };
    }
    const hash = await derivePbkdf2Hex(password, salt, 1000);
    const valid = timingSafeEqualStr(hash, originalHash);
    return { valid, needsUpgrade: valid };
  }

  // Reject Argon2id hashes explicitly (incompatible with edge WebCrypto CPU budget — Express auto-migrates them to PBKDF2-100k on login)
  if (str.startsWith('$argon2')) {
    return { valid: false, needsUpgrade: false, unsupportedFormat: 'argon2id' };
  }

  // Reject unhashed/plaintext strings unconditionally
  return { valid: false, needsUpgrade: false };
}

export async function signJwtStrict(payload, secret, { expiresInSeconds = 1800, issuer = JWT_ISSUER, audience = JWT_AUDIENCE } = {}) {
  const validSec = validateJwtSecret(secret);
  if (!validSec.valid) {
    throw new Error(validSec.reason);
  }
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    sub: payload.sub || payload.id,
    iss: issuer,
    aud: audience,
    jti: payload.jti || generateRandomHex(16),
    iat: now,
    exp: now + Math.max(1, Number(expiresInSeconds) || 1800)
  };
  const headerPart = strToBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadPart = strToBase64Url(JSON.stringify(fullPayload));
  const signingInput = `${headerPart}.${payloadPart}`;
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(validSec.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function verifyJwtStrict(token, secret, { issuer = JWT_ISSUER, audience = JWT_AUDIENCE } = {}) {
  try {
    const validSec = validateJwtSecret(secret);
    if (!validSec.valid) return null;
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, sigPart] = parts;
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerPart)));
    if (!header || header.alg !== 'HS256' || (header.typ && header.typ !== 'JWT')) return null;

    const key = await globalThis.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(validSec.secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToBytes(sigPart);
    const dataBytes = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
    const valid = await globalThis.crypto.subtle.verify('HMAC', key, sigBytes, dataBytes);
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart)));
    if (!payload || typeof payload !== 'object') return null;
    if (payload.iss !== issuer || payload.aud !== audience) return null;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (now >= payload.exp) return null;
    if (typeof payload.nbf === 'number' && now < payload.nbf) return null;
    if (!payload.id && !payload.sub) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isSecureRequest(req) {
  const headers = (req && req.headers) || {};
  const proto = String(headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto === 'https') return true;
  if (req && req.protocol === 'https') return true;
  const host = String(headers.host || '').toLowerCase();
  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1') && !host.startsWith('[::1]')) {
    return true;
  }
  return false;
}

export function buildAuthCookies({ accessToken, refreshToken, csrfToken, isHttps, accessMaxAge = 1800, refreshMaxAge = 28800 }) {
  const secFlag = isHttps ? '; Secure' : '';
  const cookies = [];
  if (accessToken) {
    cookies.push(`cw_access=${encodeURIComponent(accessToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${accessMaxAge}${secFlag}`);
  }
  if (refreshToken) {
    cookies.push(`cw_refresh=${encodeURIComponent(refreshToken)}; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${refreshMaxAge}${secFlag}`);
  }
  if (csrfToken) {
    cookies.push(`cw_csrf=${encodeURIComponent(csrfToken)}; Path=/; SameSite=Lax; Max-Age=${refreshMaxAge}${secFlag}`);
  }
  return cookies;
}

export function buildClearAuthCookies({ isHttps }) {
  const secFlag = isHttps ? '; Secure' : '';
  return [
    `cw_access=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secFlag}`,
    `cw_refresh=; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secFlag}`,
    `cw_csrf=; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secFlag}`
  ];
}
