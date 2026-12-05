// Runtime-agnostic security containment helpers:
// - Employee redaction (strips password & MFA fields)
// - /api/state branch scoping & role minimization
// - Safe filename / magic byte checks for handbook PDF & image uploads
// - Webhook HMAC/secret validation & audit log redaction

import { ORG_WIDE_ELIGIBLE_ROLES, ROLES, normalizeRoleKey } from './rbac.js';
import { sha256Hex, timingSafeEqualStr, verifyHmacSha256Hex } from './cryptoWeb.js';

export function sanitizeEmployeeRow(row) {
  if (!row || typeof row !== 'object') return null;
  let activePunch = row.activePunch;
  if (typeof activePunch === 'string') {
    try {
      activePunch = JSON.parse(activePunch);
    } catch {
      activePunch = null;
    }
  }
  let history = row.history;
  if (typeof history === 'string') {
    try {
      history = JSON.parse(history);
    } catch {
      history = [];
    }
  }
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    mobile: row.mobile,
    shiftStart: row.shiftStart,
    roleKey: row.roleKey,
    status: row.status,
    store: row.store,
    activePunch: activePunch || null,
    history: Array.isArray(history) ? history : []
  };
}

export function sanitizeEmployeePublicProfile(user) {
  if (!user || typeof user !== 'object') return null;
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    roleKey: user.roleKey,
    normalizedRole: normalizeRoleKey(user.roleKey || user.role),
    store: user.store,
    mfaEnabled: Boolean(user.mfaEnabled)
  };
}

export function filterRowsByUserBranch(rows = [], user, storeField = 'store') {
  if (!Array.isArray(rows) || !user) return [];
  const roleKey = normalizeRoleKey(user.roleKey || user.role);
  if (!roleKey) return [];
  if (ORG_WIDE_ELIGIBLE_ROLES.has(roleKey) && String(user.store || '') === 'All') {
    return rows;
  }
  const allowedStore = String(user.store || '').trim().toLowerCase();
  if (!allowedStore) return [];
  return rows.filter((row) => String((row && row[storeField]) || '').trim().toLowerCase() === allowedStore);
}

export function filterEmployeesMapForUser(empRows = [], user, parseJson = null) {
  const result = {};
  if (!user) return result;
  const roleKey = normalizeRoleKey(user.roleKey || user.role);
  if (!roleKey) return result;
  const canSeeAllBranches = ORG_WIDE_ELIGIBLE_ROLES.has(roleKey) && String(user.store || '') === 'All';
  const canSeeStaffHistory =
    roleKey === ROLES.SUPER_ADMIN ||
    roleKey === ROLES.OWNER ||
    roleKey === ROLES.MANAGER ||
    roleKey === ROLES.AUDITOR;
  const userStoreLower = String(user.store || '').trim().toLowerCase();

  for (const row of empRows) {
    if (!row || !row.id) continue;
    const isSelf = String(row.id) === String(user.id);
    const sameStore = String(row.store || '').trim().toLowerCase() === userStoreLower;
    if (!canSeeAllBranches && !sameStore && !isSelf) continue;

    const clean = sanitizeEmployeeRow(row);
    if (!canSeeStaffHistory && !isSelf) {
      clean.activePunch = null;
      clean.history = [];
    }
    if (parseJson && typeof row.history === 'string' && (canSeeStaffHistory || isSelf)) {
      clean.history = parseJson(row.history, []);
    }
    result[clean.id] = clean;
  }
  return result;
}

export function validateSafePdfUpload(originalName, buffer) {
  const rawName = String(originalName || '');
  if (!rawName || rawName.includes('\0') || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\')) {
    return { ok: false, error: 'Invalid filename: path traversal characters are forbidden.' };
  }
  if (!/^[A-Za-z0-9._ -]+\.pdf$/i.test(rawName.trim())) {
    return { ok: false, error: 'Invalid filename: only safe .pdf filenames are allowed.' };
  }
  if (!buffer || buffer.length < 5) {
    return { ok: false, error: 'Uploaded file is empty or unreadable.' };
  }
  if (buffer.length > 15 * 1024 * 1024) {
    return { ok: false, error: 'Uploaded PDF exceeds 15 MB limit.' };
  }
  const sig = String.fromCharCode(buffer[0], buffer[1], buffer[2], buffer[3], buffer[4]);
  if (sig !== '%PDF-') {
    return { ok: false, error: 'Uploaded file failed PDF magic-byte validation (%PDF-).' };
  }
  const stem = rawName
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 48) || 'handbook';
  const safeStoredName = `${stem}-${Date.now()}.pdf`;
  return { ok: true, safeStoredName };
}

export function verifyImageMagicBytes(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  const riff = String.fromCharCode(b[0], b[1], b[2], b[3]);
  const webp = String.fromCharCode(b[8], b[9], b[10], b[11]);
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

export function redactSensitiveObject(obj) {
  const SENSITIVE_KEYS = /pass(word)?|secret|token|authorization|cookie|totp|recovery|private_key/i;
  if (Array.isArray(obj)) return obj.map(redactSensitiveObject);
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object') {
      out[k] = redactSensitiveObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function verifyTelegramWebhookRequest(headers, expectedSecret) {
  if (!expectedSecret || typeof expectedSecret !== 'string' || expectedSecret.length < 16) {
    return { ok: false, status: 503, error: 'Telegram webhook secret is not configured.' };
  }
  const provided =
    (headers && (headers['x-telegram-bot-api-secret-token'] || headers['X-Telegram-Bot-Api-Secret-Token'])) || '';
  if (!provided || !timingSafeEqualStr(String(provided).trim(), expectedSecret.trim())) {
    return { ok: false, status: 401, error: 'Unauthorized Telegram webhook request.' };
  }
  return { ok: true };
}

export async function verifyAggregatorWebhookRequest({ headers, rawBody, secret }) {
  if (!secret || typeof secret !== 'string' || secret.length < 16) {
    return { ok: false, status: 401, error: 'Webhook verification secret is not configured.' };
  }
  const h = headers || {};
  const sigHeader =
    h['x-webhook-signature'] ||
    h['x-swiggy-signature'] ||
    h['x-zomato-signature'] ||
    h['x-hub-signature-256'] ||
    '';
  if (sigHeader) {
    const valid = await verifyHmacSha256Hex(secret, rawBody || '', String(sigHeader));
    if (!valid) return { ok: false, status: 401, error: 'Invalid webhook HMAC signature.' };
    return { ok: true };
  }
  return { ok: false, status: 401, error: 'Missing required webhook HMAC signature header.' };
}

export async function computeAuditChainHash(prevHash, record) {
  const payload = `${prevHash || 'GENESIS'}|${record.seq}|${record.timestamp}|${record.action}|${record.userId || ''}|${record.result}|${record.detailsRedacted || ''}`;
  return sha256Hex(payload);
}

export function getSecurityHeaders({ isHttps = false } = {}) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Permitted-Cross-Domain-Policies': 'none'
  };
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}
