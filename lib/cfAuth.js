// Web Crypto authentication utilities for Cloudflare Workers & D1 (compatible with cryptoHelper.cjs + jsonwebtoken)

const DEFAULT_SECRET = 'badi_katori_secret_key_12345';

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

function base64UrlToBytes(b64u) {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeStringEqual(a, b) {
  const enc = new TextEncoder();
  const bufA = enc.encode(String(a || ''));
  const bufB = enc.encode(String(b || ''));
  if (bufA.byteLength !== bufB.byteLength) return false;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(bufA, bufB);
  }
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

export function getJwtSecret(cfEnv) {
  return (cfEnv && cfEnv.JWT_SECRET) || (typeof process !== 'undefined' && process.env && process.env.JWT_SECRET) || DEFAULT_SECRET;
}

async function derivePbkdf2Hex(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(String(salt)),
      iterations: 1000,
      hash: 'SHA-512'
    },
    keyMaterial,
    64 * 8
  );
  return toHex(new Uint8Array(derivedBits));
}

export async function hashPasswordWeb(password) {
  if (!password) return '';
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = toHex(saltBytes);
  const hash = await derivePbkdf2Hex(password, salt);
  return `${salt}:${hash}`;
}

export async function verifyPasswordWeb(password, storedPassword) {
  if (!storedPassword) return false;
  const str = String(storedPassword);
  if (str.includes(':')) {
    const [salt, originalHash] = str.split(':');
    if (!salt || !originalHash) return false;
    const hash = await derivePbkdf2Hex(password, salt);
    return timingSafeStringEqual(hash, originalHash);
  }
  return timingSafeStringEqual(String(password), str);
}

export async function signJwt(payload, secret, expiresInSeconds = 7 * 24 * 60 * 60) {
  const iat = Math.floor(Date.now() / 1000);
  const headerPart = strToBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadPart = strToBase64Url(JSON.stringify({ ...payload, iat, exp: iat + expiresInSeconds }));
  const signingInput = `${headerPart}.${payloadPart}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function verifyJwt(token, secret) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, sigPart] = parts;
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerPart)));
    if (header.alg !== 'HS256') return null;

    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToBytes(sigPart);
    const dataBytes = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, dataBytes);
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart)));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && now >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function authenticateCfRequest(req, cfEnv, query = {}) {
  const defaultUser = { id: 'bk2022', role: 'owner', store: 'All', roleKey: 'owner' };
  const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = bearerToken || (query && query.token ? String(query.token) : '');
  if (!token) return defaultUser;
  const decoded = await verifyJwt(token, getJwtSecret(cfEnv));
  return decoded || defaultUser;
}
