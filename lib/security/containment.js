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
    baseRoleKey: user.baseRoleKey || normalizeRoleKey(user.roleKey || user.role),
    normalizedRole: user.baseRoleKey || normalizeRoleKey(user.roleKey || user.role),
    store: user.store,
    mfaEnabled: Boolean(user.mfaEnabled),
    ...(Array.isArray(user.allowedPanels) ? { allowedPanels: user.allowedPanels } : {}),
    ...(user.directNoLogin ? { directNoLogin: true } : {})
  };
}

export function filterRowsByUserBranch(rows = [], user, storeField = 'store') {
  if (!Array.isArray(rows) || !user) return [];
  const roleKey = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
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
  const roleKey = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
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

const webhookReplayCache = new Map();

export async function verifyAggregatorWebhookRequest({
  headers,
  rawBody,
  secret,
  provider = 'aggregator',
  dbAdapter = null,
  maxSkewSeconds = 300,
  requireTimestamp = true
}) {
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
  if (!sigHeader) {
    return { ok: false, status: 401, error: 'Missing required webhook HMAC signature header.' };
  }

  const tsRaw =
    h['x-webhook-timestamp'] ||
    h['x-swiggy-timestamp'] ||
    h['x-zomato-timestamp'] ||
    h['x-timestamp'] ||
    '';
  const nowSec = Math.floor(Date.now() / 1000);
  let tsSec = nowSec;
  if (requireTimestamp || tsRaw) {
    if (!tsRaw) {
      return { ok: false, status: 401, error: 'Missing required webhook timestamp header (X-Webhook-Timestamp).' };
    }
    const rawStr = String(tsRaw).trim();
    if (/^\d+(\.\d+)?$/.test(rawStr)) {
      const n = Number(rawStr);
      tsSec = n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
    } else {
      const parsedMs = Date.parse(rawStr);
      tsSec = Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : NaN;
    }
    if (!Number.isFinite(tsSec) || tsSec <= 0) {
      return { ok: false, status: 401, error: 'Invalid webhook timestamp format.' };
    }
    if (Math.abs(nowSec - tsSec) > maxSkewSeconds) {
      return { ok: false, status: 401, error: 'Webhook timestamp rejected outside freshness window.' };
    }
  }

  const bodyText = rawBody || '';
  const validRaw = await verifyHmacSha256Hex(secret, bodyText, String(sigHeader));
  const validTimed = tsRaw ? await verifyHmacSha256Hex(secret, `${String(tsRaw).trim()}.${bodyText}`, String(sigHeader)) : false;
  if (!validRaw && !validTimed) {
    return { ok: false, status: 401, error: 'Invalid webhook HMAC signature.' };
  }

  // Persistent + memory replay nonce guard bound to provider, eventId/signature & payload
  const eventId = String(h['x-webhook-id'] || h['x-event-id'] || '').trim();
  const nonceInput = `${provider}:${eventId || String(sigHeader).trim()}:${bodyText}`;
  const nonceHash = await sha256Hex(nonceInput);
  const nowMs = Date.now();
  const memExp = webhookReplayCache.get(nonceHash);
  if (memExp && memExp > nowMs) {
    return { ok: false, status: 409, error: 'Webhook replay detected; duplicate payload rejected.' };
  }

  if (dbAdapter) {
    try {
      const existing = await dbAdapter.first(
        'SELECT nonce_hash, expires_at FROM webhook_replay_nonces WHERE nonce_hash = ?',
        [nonceHash]
      );
      if (existing && Date.parse(existing.expires_at) > nowMs) {
        return { ok: false, status: 409, error: 'Webhook replay detected; duplicate payload rejected.' };
      }
      const createdIso = new Date(nowMs).toISOString();
      const expiresIso = new Date(nowMs + Math.max(maxSkewSeconds * 2, 600) * 1000).toISOString();
      await dbAdapter.run(
        `INSERT INTO webhook_replay_nonces (nonce_hash, provider, timestamp_sec, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(nonce_hash) DO UPDATE SET
           timestamp_sec = excluded.timestamp_sec,
           expires_at = excluded.expires_at`,
        [nonceHash, String(provider), tsSec, createdIso, expiresIso]
      );
    } catch {
      // Fall back cleanly to process memory cache if table does not exist yet
    }
  }

  webhookReplayCache.set(nonceHash, nowMs + Math.max(maxSkewSeconds * 2, 600) * 1000);
  if (webhookReplayCache.size > 5000) {
    for (const [k, exp] of webhookReplayCache.entries()) {
      if (exp <= nowMs) webhookReplayCache.delete(k);
    }
  }
  return { ok: true, timestampSec: tsSec, nonceHash };
}

export async function computeAuditChainHash(prevHash, record) {
  const payload = `${prevHash || 'GENESIS'}|${record.seq}|${record.timestamp}|${record.action}|${record.userId || ''}|${record.result}|${record.detailsRedacted || ''}`;
  return sha256Hex(payload);
}

export function getCspHeader() {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://cdn.socket.io",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws://localhost:* ws://127.0.0.1:* http://localhost:* http://127.0.0.1:*"
  ].join('; ');
}

export function getSecurityHeaders({ isHttps = false, includeCsp = true, isApi = false } = {}) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': isApi ? 'DENY' : 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin'
  };
  if (includeCsp) {
    headers['Content-Security-Policy'] = isApi
      ? "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      : getCspHeader();
  }
  if (isApi) {
    headers['X-Robots-Tag'] = 'noindex, nofollow, noarchive';
  }
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function sanitizeSpreadsheetCell(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const s = String(val);
  const trimmedStart = s.replace(/^[\u0000-\u0020]+/, '');
  if (/^[=+\-@\t\r]/.test(s) || /^[=+\-@]/.test(trimmedStart)) {
    return `'${s}`;
  }
  return s;
}

export function sanitizeCustomerRow(row, canViewFullPii = false) {
  if (!row || typeof row !== 'object') return null;
  if (canViewFullPii) return row;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone ? String(row.phone).replace(/.(?=.{4})/g, '*') : null,
    loyaltyPoints: Number(row.loyaltyPoints || 0)
  };
}

export function filterCustomersForUser(rows = [], canViewFullPii = false) {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => sanitizeCustomerRow(r, canViewFullPii)).filter(Boolean);
}

export function clampOrderTotals({ serverSubtotal = 0, tax = 0, discount = 0, serviceCharge = 0 } = {}) {
  const cleanSubtotal = Math.round(Math.max(0, Number(serverSubtotal) || 0) * 100) / 100;
  const rawDiscount = Number(discount);
  const cleanDiscount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? Math.min(rawDiscount, cleanSubtotal) : 0;
  const rawTax = Number(tax);
  const cleanTax = Number.isFinite(rawTax) && rawTax >= 0 ? Math.min(rawTax, cleanSubtotal * 0.5) : 0;
  const rawServiceCharge = Number(serviceCharge);
  const cleanServiceCharge =
    Number.isFinite(rawServiceCharge) && rawServiceCharge >= 0 ? Math.min(rawServiceCharge, cleanSubtotal * 0.5) : 0;
  const grandTotal =
    Math.max(0, Math.round((cleanSubtotal - cleanDiscount + cleanTax + cleanServiceCharge) * 100) / 100);
  return { subtotal: cleanSubtotal, cleanDiscount, cleanTax, cleanServiceCharge, grandTotal };
}

export function isSuspiciousProbePath(pathname) {
  let decoded = String(pathname || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return true;
  }
  const p = decoded.toLowerCase();
  if (p.includes('\0') || p.includes('..')) return true;
  if (p.includes('/.') && !p.startsWith('/.well-known/')) return true;
  if (p === '/env' || p.startsWith('/env/') || p.startsWith('/vps_backups') || p.startsWith('/docs_and_backups')) {
    return true;
  }
  if (p === '/handbook' || p.startsWith('/handbook/') || p === '/storage' || p.startsWith('/storage/')) {
    return true;
  }
  if (
    /\/(wp-admin|wp-login|wp-content|xmlrpc\.php|phpmyadmin|phpinfo|cgi-bin|actuator|swagger|api-docs|server-status)(\/|\.|$)/.test(p)
  ) {
    return true;
  }
  if (/\.(map|sql|sqlite|db|db-wal|db-shm|env|cjs|bak|old|swp|pem|key|log|ini|conf)$/.test(p)) {
    return true;
  }
  if (/\/(package(-lock)?\.json|wrangler\.jsonc|next\.config\.mjs|vite\.config\.js|drizzle\.config.*)$/.test(p)) {
    return true;
  }
  return false;
}

export function validateCsrfRequest({ method, pathname, headers = {}, allowedOrigins = null } = {}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') {
    return { ok: true };
  }
  const cleanPath = String(pathname || '');
  if (cleanPath === '/api/telegram/webhook' || cleanPath.startsWith('/api/webhooks/')) {
    return { ok: true };
  }

  const secFetchSite = String(headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return { ok: false, status: 403, error: 'Cross-site state-changing request blocked by CSRF policy.' };
  }

  const hostHeader = String(headers['x-forwarded-host'] || headers['host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  const isTrustedUrl = (rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl));
      const fullOrigin = `${parsed.protocol}//${parsed.host}`;
      if (allowedOrigins && typeof allowedOrigins.has === 'function' && allowedOrigins.has(fullOrigin)) {
        return true;
      }
      if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(fullOrigin)) {
        return true;
      }
      if (hostHeader && parsed.host.toLowerCase() === hostHeader) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const origin = headers['origin'] ? String(headers['origin']).trim() : '';
  const referer = headers['referer'] ? String(headers['referer']).trim() : '';

  if (origin && !isTrustedUrl(origin)) {
    return { ok: false, status: 403, error: 'Untrusted Origin blocked by CSRF protection.' };
  }
  if (!origin && referer && !isTrustedUrl(referer)) {
    return { ok: false, status: 403, error: 'Untrusted Referer blocked by CSRF protection.' };
  }

  const cookieHeader = String(headers['cookie'] || '');
  const hasAuthCookie = /(?:^|;\s*)(?:cw_access|cw_refresh|cw_access_token|cw_refresh_token)=/i.test(cookieHeader);
  const authHeader = String(headers['authorization'] || '').trim();
  const hasBearerHeader = /^Bearer\s+\S+/i.test(authHeader);

  if (hasAuthCookie && !hasBearerHeader) {
    const csrfCookieMatch = cookieHeader.match(/(?:^|;\s*)(?:cw_csrf|cw_csrf_token)=([^;]+)/);
    const csrfCookie = csrfCookieMatch ? decodeURIComponent(csrfCookieMatch[1]) : '';
    const csrfHeader = String(headers['x-csrf-token'] || '').trim();
    const hasMatchingCsrfToken = Boolean(csrfCookie && csrfHeader && timingSafeEqualStr(csrfCookie, csrfHeader));
    if (csrfHeader && csrfCookie && !hasMatchingCsrfToken) {
      return { ok: false, status: 403, error: 'Invalid X-CSRF-Token header.' };
    }
    const hasSameOriginEvidence =
      secFetchSite === 'same-origin' || (origin && isTrustedUrl(origin)) || (referer && isTrustedUrl(referer));

    if (!hasMatchingCsrfToken && !hasSameOriginEvidence) {
      return {
        ok: false,
        status: 403,
        error: 'Cookie-authenticated state change requires same-origin headers or matching X-CSRF-Token.'
      };
    }
  }

  return { ok: true };
}
