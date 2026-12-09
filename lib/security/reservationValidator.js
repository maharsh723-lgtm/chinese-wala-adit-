/**
 * Shared server/edge Table Reservation validation, PII masking & 15-minute alert helpers.
 * Runs identically in Node.js (Express) and Cloudflare Workers (Edge D1).
 * IMPORTANT: Zero top-level await so CJS require() and Workers ESM import cleanly.
 */

export const ALLOWED_RESERVATION_STATUSES = new Set([
  'Confirmed',
  'Seated',
  'Cancelled',
  'No-Show',
  'Completed'
]);

export const RESERVATION_ALERT_WINDOW_MS = 15 * 60 * 1000;
export const RESERVATION_ALERT_GRACE_PAST_MS = 5 * 60 * 1000;
export const RESERVATION_CONFLICT_WINDOW_MS = 60 * 60 * 1000;
export const RESERVATION_MAX_ADVANCE_DAYS = 90;

export function maskReservationPhone(phone, canViewFullPii = false) {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  if (canViewFullPii) return raw;
  return raw.replace(/.(?=.{4})/g, '*');
}

export function sanitizeReservationRow(row, canViewFullPii = false) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: row.id,
    tableId: row.tableId || null,
    tableName: row.tableName,
    store: row.store,
    customerName: row.customerName,
    customerPhone: maskReservationPhone(row.customerPhone, canViewFullPii),
    reservationTime: row.reservationTime,
    partySize: Number(row.partySize || 2),
    notes: row.notes || '',
    status: row.status || 'Confirmed',
    alert15Sent: Number(row.alert15Sent || 0),
    alert15SentAt: row.alert15SentAt || null,
    createdBy: row.createdBy || null,
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null
  };
}

export function parseReservationTime(rawTime) {
  if (typeof rawTime !== 'string' && !(rawTime instanceof Date)) {
    return { ok: false, error: 'Valid reservationTime is required.' };
  }
  const str = rawTime instanceof Date ? rawTime.toISOString() : String(rawTime).trim();
  if (!str) {
    return { ok: false, error: 'reservationTime is required.' };
  }
  const parsedMs = Date.parse(str);
  if (!Number.isFinite(parsedMs)) {
    return { ok: false, error: 'Invalid reservationTime format; expected ISO-8601 date/time.' };
  }
  return {
    ok: true,
    ms: parsedMs,
    iso: new Date(parsedMs).toISOString()
  };
}

export function validateTableReservationInput({
  body = {},
  validTableNames = [],
  nowMs = Date.now(),
  allowPastEdit = false
} = {}) {
  const rawTableName = String(body.tableName || '').trim();
  if (!rawTableName || rawTableName.length > 60) {
    return { ok: false, status: 400, error: 'Valid tableName is required.' };
  }

  let canonicalTableName = rawTableName;
  if (Array.isArray(validTableNames) && validTableNames.length > 0) {
    const matchedTable = validTableNames.find(
      (name) => String(name || '').trim().toLowerCase() === rawTableName.toLowerCase()
    );
    if (!matchedTable) {
      return { ok: false, status: 400, error: `Unknown table '${rawTableName}' for this branch.` };
    }
    canonicalTableName = String(matchedTable).trim();
  }

  const rawCustomerName = String(body.customerName || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (rawCustomerName.length < 2 || rawCustomerName.length > 80) {
    return { ok: false, status: 400, error: 'customerName must be between 2 and 80 characters.' };
  }

  const rawPhone = String(body.customerPhone || '').trim();
  const digitsOnly = rawPhone.replace(/\D/g, '');
  if (!/^\+?[0-9\s\-()]{7,20}$/.test(rawPhone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
    return { ok: false, status: 400, error: 'Valid customerPhone (10-15 digits) is required.' };
  }
  const cleanPhone = rawPhone.startsWith('+') ? `+${digitsOnly}` : digitsOnly;

  const timeParsed = parseReservationTime(body.reservationTime);
  if (!timeParsed.ok) {
    return { ok: false, status: 400, error: timeParsed.error };
  }
  if (!allowPastEdit && timeParsed.ms < nowMs - 2 * 60 * 1000) {
    return { ok: false, status: 400, error: 'Reservation time cannot be in the past.' };
  }
  if (timeParsed.ms > nowMs + RESERVATION_MAX_ADVANCE_DAYS * 86400 * 1000) {
    return {
      ok: false,
      status: 400,
      error: `Reservation time cannot be more than ${RESERVATION_MAX_ADVANCE_DAYS} days ahead.`
    };
  }

  let partySize = 2;
  if (body.partySize !== undefined && body.partySize !== null && body.partySize !== '') {
    const numGuests = Number(body.partySize);
    if (!Number.isInteger(numGuests) || numGuests < 1 || numGuests > 30) {
      return { ok: false, status: 400, error: 'partySize must be an integer between 1 and 30.' };
    }
    partySize = numGuests;
  }

  const notes = String(body.notes || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, 300);

  return {
    ok: true,
    data: {
      tableName: canonicalTableName,
      customerName: rawCustomerName,
      customerPhone: cleanPhone,
      reservationTime: timeParsed.iso,
      reservationMs: timeParsed.ms,
      partySize,
      notes
    }
  };
}

export function hasReservationConflict({
  existingReservations = [],
  tableName,
  reservationMs,
  excludeReservationId = null
} = {}) {
  const targetKey = String(tableName || '').trim().toLowerCase();
  if (!targetKey || !Number.isFinite(reservationMs)) return null;
  for (const row of existingReservations) {
    if (!row || (excludeReservationId && row.id === excludeReservationId)) continue;
    if (String(row.status || 'Confirmed') !== 'Confirmed') continue;
    if (String(row.tableName || '').trim().toLowerCase() !== targetKey) continue;
    const rowMs = Date.parse(row.reservationTime || '');
    if (Number.isFinite(rowMs) && Math.abs(rowMs - reservationMs) < RESERVATION_CONFLICT_WINDOW_MS) {
      return row;
    }
  }
  return null;
}

export function isReservationAlertDue(row, nowMs = Date.now()) {
  if (!row || typeof row !== 'object') return { due: false, minutesLeft: null };
  if (String(row.status || '') !== 'Confirmed') return { due: false, minutesLeft: null };
  if (Number(row.alert15Sent || 0) === 1) return { due: false, minutesLeft: null };
  const resvMs = Date.parse(row.reservationTime || '');
  if (!Number.isFinite(resvMs)) return { due: false, minutesLeft: null };
  const diffMs = resvMs - nowMs;
  if (diffMs <= RESERVATION_ALERT_WINDOW_MS && diffMs >= -RESERVATION_ALERT_GRACE_PAST_MS) {
    return {
      due: true,
      minutesLeft: Math.max(0, Math.ceil(diffMs / 60000)),
      diffMs
    };
  }
  return { due: false, minutesLeft: null };
}

export function formatReservationLocalTime(isoTime) {
  const ms = Date.parse(isoTime || '');
  if (!Number.isFinite(ms)) return String(isoTime || '');
  try {
    return new Date(ms).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return new Date(ms).toISOString();
  }
}
