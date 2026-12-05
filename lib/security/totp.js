// Pure WebCrypto RFC 6238 TOTP & AES-GCM secret protection for Workers and Node 24

import { generateRandomHex, sha256Hex, timingSafeEqualStr } from './cryptoWeb.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(numBytes = 20) {
  const bytes = new Uint8Array(numBytes);
  globalThis.crypto.getRandomValues(bytes);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    out += BASE32_ALPHABET[parseInt(chunk, 2)];
  }
  return out;
}

function base32ToBytes(secret) {
  const clean = String(secret || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

export function buildOtpAuthUri({ accountName, issuer = 'Chinese Wala POS', secret }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({
    secret: String(secret).trim(),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function generateTotpCode(secretBase32, counterOffset = 0, nowMs = Date.now()) {
  const keyBytes = base32ToBytes(secretBase32);
  if (!keyBytes.length) throw new Error('Invalid TOTP secret');
  const counter = Math.floor(nowMs / 1000 / 30) + counterOffset;
  const msg = new Uint8Array(8);
  let val = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = val & 0xff;
    val = Math.floor(val / 256);
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const binCode =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binCode % 1000000).padStart(6, '0');
}

export async function verifyTotpCode(secretBase32, code, { window = 1, nowMs = Date.now() } = {}) {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;
  for (let offset = -window; offset <= window; offset++) {
    const candidate = await generateTotpCode(secretBase32, offset, nowMs);
    if (timingSafeEqualStr(candidate, cleanCode)) return true;
  }
  return false;
}

async function deriveAesKey(rawKey) {
  const hashHex = await sha256Hex(`cw-totp-aes-v1:${rawKey}`);
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) raw[i] = parseInt(hashHex.slice(i * 2, i * 2 + 2), 16);
  return globalThis.crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptTotpSecret(secretBase32, encKey) {
  const key = await deriveAesKey(encKey);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const pt = new TextEncoder().encode(String(secretBase32));
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt));
  return `v1:${btoa(String.fromCharCode(...iv))}:${btoa(String.fromCharCode(...ct))}`;
}

export async function decryptTotpSecret(payload, encKey) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('Invalid encrypted TOTP payload');
  const iv = Uint8Array.from(atob(parts[1]), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(parts[2]), (c) => c.charCodeAt(0));
  const key = await deriveAesKey(encKey);
  const pt = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return new TextDecoder().decode(pt);
}

export async function generateRecoveryCodes(count = 8) {
  const plain = [];
  const hashed = [];
  for (let i = 0; i < count; i++) {
    const raw = `${generateRandomHex(2).toUpperCase()}-${generateRandomHex(2).toUpperCase()}`;
    plain.push(raw);
    hashed.push(await sha256Hex(raw));
  }
  return { plain, hashed };
}

export async function consumeRecoveryCode(code, hashedList = []) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized || !Array.isArray(hashedList) || !hashedList.length) {
    return { valid: false, remaining: hashedList || [] };
  }
  const digest = await sha256Hex(normalized);
  let matchedIdx = -1;
  for (let i = 0; i < hashedList.length; i++) {
    if (timingSafeEqualStr(hashedList[i], digest)) matchedIdx = i;
  }
  if (matchedIdx === -1) return { valid: false, remaining: hashedList };
  return {
    valid: true,
    remaining: hashedList.filter((_, idx) => idx !== matchedIdx)
  };
}
