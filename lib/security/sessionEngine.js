// Shared fail-closed authentication, session management, lockout, MFA & bootstrap engine
// Runs identically on Cloudflare Workers D1 and Node.js / Express SQLite via dbAdapter.

import {
  buildAuthCookies,
  buildClearAuthCookies,
  generateRandomHex,
  generateRandomToken,
  hashPasswordPbkdf2,
  parseCookies,
  requireJwtSecret,
  sha256Hex,
  signJwtStrict,
  timingSafeEqualStr,
  validatePasswordStrength,
  verifyJwtStrict,
  verifyPasswordWebDetailed
} from './cryptoWeb.js';
import {
  computeAuditChainHash,
  redactSensitiveObject,
  sanitizeEmployeePublicProfile
} from './containment.js';
import {
  PERMISSIONS,
  authorize,
  canAssignRole,
  normalizeRoleKey
} from './rbac.js';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBase32Secret,
  generateRecoveryCodes,
  verifyTotpCode
} from './totp.js';

const ACCESS_TTL_SEC = 1800; // 30 minutes short-lived access session
const REFRESH_TTL_SEC = 28800; // 8 hours shift absolute expiry
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

// Process-local fallback lockout store (supplements auth_lockouts DB table)
const memoryLockouts = new Map();

function getClientIp(headers = {}, fallbackIp = '') {
  const cfIp = headers['cf-connecting-ip'] || headers['x-real-ip'] || '';
  if (cfIp) return String(cfIp).split(',')[0].trim();
  return String(fallbackIp || 'unknown').trim();
}

export async function appendSecurityAudit({
  dbAdapter,
  action,
  user = null,
  resourceType = null,
  resourceId = null,
  result = 'SUCCESS',
  details = {},
  ip = 'unknown'
}) {
  const nowIso = new Date().toISOString();
  const safeDetails = JSON.stringify(redactSensitiveObject(details || {}));
  const auditId = `sec-${Date.now()}-${generateRandomHex(4)}`;
  try {
    const seqRow = await dbAdapter.first('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM security_audit_logs');
    const prevRow = await dbAdapter.first('SELECT record_hash FROM security_audit_logs ORDER BY seq DESC LIMIT 1');
    const seq = Number((seqRow && seqRow.maxSeq) || 0) + 1;
    const prevHash = (prevRow && prevRow.record_hash) || 'GENESIS';
    const recordHash = await computeAuditChainHash(prevHash, {
      seq,
      timestamp: nowIso,
      action,
      userId: user ? user.id : null,
      result,
      detailsRedacted: safeDetails
    });
    await dbAdapter.run(
      `INSERT INTO security_audit_logs (
        id, seq, timestamp, request_id, user_id, role_key, branch, action,
        resource_type, resource_id, result, details_redacted, ip_address, prev_hash, record_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        auditId,
        seq,
        nowIso,
        auditId,
        user ? user.id : null,
        user ? (user.normalizedRole || user.roleKey || user.role || null) : null,
        user ? (user.store || null) : null,
        action,
        resourceType,
        resourceId,
        result,
        safeDetails,
        String(ip || 'unknown'),
        prevHash,
        recordHash
      ]
    );
  } catch {
    // Table may not exist yet prior to additive migration; continue safely without exposing errors
  }

  try {
    await dbAdapter.run(
      'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        `audit-${Date.now()}-${generateRandomHex(4)}`,
        nowIso,
        action,
        (user && user.id) || 'system',
        (user && user.name) || 'Security System',
        safeDetails,
        (user && user.store) || 'ADIT CAMPUS'
      ]
    );
  } catch {
    // Ignore secondary audit failure
  }
}

async function checkAndGetLockout(dbAdapter, keys) {
  const nowMs = Date.now();
  for (const key of keys) {
    const mem = memoryLockouts.get(key);
    if (mem && mem.lockedUntil && mem.lockedUntil > nowMs) {
      return { locked: true, retryAfterSec: Math.ceil((mem.lockedUntil - nowMs) / 1000) };
    }
    try {
      const row = await dbAdapter.first('SELECT failed_count, locked_until FROM auth_lockouts WHERE lock_key = ?', [key]);
      if (row && row.locked_until) {
        const untilMs = Date.parse(row.locked_until);
        if (Number.isFinite(untilMs) && untilMs > nowMs) {
          return { locked: true, retryAfterSec: Math.ceil((untilMs - nowMs) / 1000) };
        }
      }
    } catch {
      // Fall back to process memory lockout if table doesn't exist yet
    }
  }
  return { locked: false };
}

async function recordLockoutFailure(dbAdapter, keys, ip) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  for (const key of keys) {
    const cur = memoryLockouts.get(key) || { count: 0, firstAt: nowMs, lockedUntil: null };
    if (nowMs - cur.firstAt > LOCKOUT_DURATION_MS) {
      cur.count = 0;
      cur.firstAt = nowMs;
      cur.lockedUntil = null;
    }
    cur.count += 1;
    if (cur.count >= MAX_FAILED_ATTEMPTS) {
      cur.lockedUntil = nowMs + LOCKOUT_DURATION_MS;
    }
    memoryLockouts.set(key, cur);

    try {
      const existing = await dbAdapter.first('SELECT * FROM auth_lockouts WHERE lock_key = ?', [key]);
      let nextCount = 1;
      let firstAt = nowIso;
      if (existing && existing.first_failed_at && nowMs - Date.parse(existing.first_failed_at) <= LOCKOUT_DURATION_MS) {
        nextCount = Number(existing.failed_count || 0) + 1;
        firstAt = existing.first_failed_at;
      }
      const lockedUntil = nextCount >= MAX_FAILED_ATTEMPTS ? new Date(nowMs + LOCKOUT_DURATION_MS).toISOString() : null;
      await dbAdapter.run(
        `INSERT INTO auth_lockouts (lock_key, failed_count, first_failed_at, locked_until, last_ip, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(lock_key) DO UPDATE SET
           failed_count = excluded.failed_count,
           first_failed_at = excluded.first_failed_at,
           locked_until = excluded.locked_until,
           last_ip = excluded.last_ip,
           updated_at = excluded.updated_at`,
        [key, nextCount, firstAt, lockedUntil, ip, nowIso]
      );
    } catch {
      // Ignore if auth_lockouts table not created yet
    }
  }
}

async function clearLockoutKeys(dbAdapter, keys) {
  for (const key of keys) {
    memoryLockouts.delete(key);
    try {
      await dbAdapter.run('DELETE FROM auth_lockouts WHERE lock_key = ?', [key]);
    } catch {
      // Ignore
    }
  }
}

async function getEmployeeTokenVersion(dbAdapter, empId) {
  try {
    const row = await dbAdapter.first('SELECT COALESCE(token_version, 0) AS tv FROM employees WHERE id = ?', [empId]);
    return row ? Number(row.tv || 0) : 0;
  } catch {
    return 0;
  }
}

async function bumpEmployeeTokenVersion(dbAdapter, empId) {
  try {
    await dbAdapter.run('UPDATE employees SET token_version = COALESCE(token_version, 0) + 1 WHERE id = ?', [empId]);
    return true;
  } catch {
    return false;
  }
}

function getTotpKey(cfEnv) {
  return (
    (cfEnv && cfEnv.TOTP_ENCRYPTION_KEY) ||
    (typeof process !== 'undefined' && process.env && process.env.TOTP_ENCRYPTION_KEY) ||
    requireJwtSecret(cfEnv)
  );
}

export async function authenticateHttpRequest({ req, dbAdapter, cfEnv }) {
  const jwtSecret = requireJwtSecret(cfEnv);
  if (!jwtSecret) {
    return { ok: false, status: 503, error: 'Authentication service misconfigured: strong JWT_SECRET required.' };
  }

  const headers = (req && req.headers) || {};
  const authHeader = String(headers.authorization || headers.Authorization || '').trim();
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(headers.cookie || headers.Cookie || '');
  // Never accept query.token (avoids URL / observability token leakage)
  const token = bearerToken || cookies.cw_access || '';

  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  const decoded = await verifyJwtStrict(token, jwtSecret);
  if (!decoded) {
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }

  const userId = String(decoded.id || decoded.sub || '').trim();
  if (!userId) {
    return { ok: false, status: 401, error: 'Malformed token subject.' };
  }

  const emp = await dbAdapter.first(
    'SELECT id, name, role, roleKey, store, status, mobile, shiftStart FROM employees WHERE id = ?',
    [userId]
  );
  if (!emp || emp.status === 'Deactivated') {
    return { ok: false, status: 401, error: 'Account inactive or not found.' };
  }

  // Enforce server-side token version check (supports immediate revocation on logout/reset)
  const currentTv = await getEmployeeTokenVersion(dbAdapter, emp.id);
  if (Number(decoded.tv || 0) !== currentTv) {
    return { ok: false, status: 401, error: 'Session revoked. Please log in again.' };
  }

  // Enforce DB session revocation & inactivity timeout when session ID is present
  if (decoded.sid) {
    try {
      const sess = await dbAdapter.first('SELECT * FROM sessions WHERE id = ?', [decoded.sid]);
      if (sess) {
        const nowMs = Date.now();
        if (sess.revoked_at) {
          return { ok: false, status: 401, error: 'Session has been revoked.' };
        }
        if (sess.expires_at && nowMs >= Date.parse(sess.expires_at)) {
          return { ok: false, status: 401, error: 'Session expired (absolute limit).' };
        }
        if (sess.last_active_at && nowMs - Date.parse(sess.last_active_at) > IDLE_TIMEOUT_MS) {
          await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?', [
            new Date(nowMs).toISOString(),
            'idle_timeout',
            sess.id
          ]);
          return { ok: false, status: 401, error: 'Session timed out due to inactivity.' };
        }
        // Throttled touch (once per 60s)
        if (!sess.last_active_at || nowMs - Date.parse(sess.last_active_at) > 60000) {
          await dbAdapter.run('UPDATE sessions SET last_active_at = ? WHERE id = ?', [new Date(nowMs).toISOString(), sess.id]);
        }
      }
    } catch {
      // Safe when sessions table isn't applied yet; token_version check above still enforces revocation
    }
  }

  let mfaEnabled = false;
  try {
    const mfaRow = await dbAdapter.first('SELECT mfa_enabled FROM mfa_credentials WHERE user_id = ?', [emp.id]);
    mfaEnabled = Boolean(mfaRow && mfaRow.mfa_enabled === 1);
  } catch {
    mfaEnabled = false;
  }

  const normalizedRole = normalizeRoleKey(emp.roleKey || emp.role);
  return {
    ok: true,
    user: {
      id: emp.id,
      name: emp.name,
      role: emp.role,
      roleKey: emp.roleKey,
      normalizedRole,
      store: emp.store || 'ADIT CAMPUS',
      status: emp.status,
      mobile: emp.mobile,
      shiftStart: emp.shiftStart,
      sid: decoded.sid || null,
      tv: currentTv,
      mfaEnabled,
      mfaVerified: Boolean(decoded.mfa)
    }
  };
}

export async function loginWithPassword({
  body,
  headers,
  ip,
  dbAdapter,
  cfEnv,
  hashPasswordFn = hashPasswordPbkdf2,
  verifyPasswordFn = verifyPasswordWebDetailed,
  isHttps = false
}) {
  const jwtSecret = requireJwtSecret(cfEnv);
  if (!jwtSecret) {
    return { status: 503, body: { error: 'Authentication service misconfigured: strong JWT_SECRET required.' } };
  }

  const rawId = ((body && (body.id || body.username)) || '').toString().trim();
  const password = ((body && body.password) || '').toString().trim();
  const totpCode = ((body && (body.totpCode || body.otp)) || '').toString().trim();
  const recoveryCode = ((body && body.recoveryCode) || '').toString().trim();

  if (!rawId || !password) {
    return { status: 400, body: { error: 'User ID and Password are required.' } };
  }

  const clientIp = getClientIp(headers, ip);
  const lockKeys = [`user:${rawId.toLowerCase()}`, `ip:${clientIp}`];
  const lockState = await checkAndGetLockout(dbAdapter, lockKeys);
  if (lockState.locked) {
    return {
      status: 429,
      headers: { 'Retry-After': String(lockState.retryAfterSec || 900) },
      body: { error: 'Too many failed login attempts. Account temporarily locked.', retryAfterSeconds: lockState.retryAfterSec }
    };
  }

  const emp = await dbAdapter.first('SELECT * FROM employees WHERE LOWER(TRIM(id)) = LOWER(?)', [rawId]);
  if (!emp) {
    await recordLockoutFailure(dbAdapter, lockKeys, clientIp);
    await appendSecurityAudit({
      dbAdapter,
      action: 'LOGIN_FAILED',
      resourceType: 'auth',
      resourceId: rawId,
      result: 'DENY',
      details: { reason: 'unknown_user', attemptedId: rawId },
      ip: clientIp
    });
    return { status: 401, body: { error: 'Invalid User ID or Password.' } };
  }

  if (emp.status === 'Deactivated') {
    await appendSecurityAudit({
      dbAdapter,
      action: 'LOGIN_FAILED',
      user: emp,
      resourceType: 'auth',
      resourceId: emp.id,
      result: 'DENY',
      details: { reason: 'deactivated' },
      ip: clientIp
    });
    return { status: 403, body: { error: 'This account is deactivated. Contact your administrator.' } };
  }

  const pwRes = await verifyPasswordFn(password, emp.password);
  if (!pwRes || !pwRes.valid) {
    await recordLockoutFailure(dbAdapter, lockKeys, clientIp);
    await appendSecurityAudit({
      dbAdapter,
      action: 'LOGIN_FAILED',
      user: emp,
      resourceType: 'auth',
      resourceId: emp.id,
      result: 'DENY',
      details: { reason: 'bad_password' },
      ip: clientIp
    });
    return { status: 401, body: { error: 'Invalid User ID or Password.' } };
  }

  // Check TOTP MFA if enrolled for user
  let mfaEnabled = false;
  let mfaVerified = false;
  try {
    const mfaRow = await dbAdapter.first('SELECT * FROM mfa_credentials WHERE user_id = ? AND mfa_enabled = 1', [emp.id]);
    if (mfaRow) {
      mfaEnabled = true;
      const totpKey = getTotpKey(cfEnv);
      if (!totpCode && !recoveryCode) {
        return { status: 401, body: { error: 'Two-factor authentication code required.', code: 'MFA_REQUIRED', mfaRequired: true } };
      }
      if (totpCode) {
        const plainSecret = await decryptTotpSecret(mfaRow.totp_secret_enc, totpKey);
        mfaVerified = await verifyTotpCode(plainSecret, totpCode);
      } else if (recoveryCode) {
        let parsedCodes = [];
        try { parsedCodes = JSON.parse(mfaRow.recovery_codes_hash || '[]'); } catch {}
        const consumed = await consumeRecoveryCode(recoveryCode, parsedCodes);
        if (consumed.valid) {
          mfaVerified = true;
          await dbAdapter.run('UPDATE mfa_credentials SET recovery_codes_hash = ?, updated_at = ? WHERE user_id = ?', [
            JSON.stringify(consumed.remaining),
            new Date().toISOString(),
            emp.id
          ]);
        }
      }
      if (!mfaVerified) {
        await recordLockoutFailure(dbAdapter, lockKeys, clientIp);
        await appendSecurityAudit({
          dbAdapter,
          action: 'LOGIN_MFA_FAILED',
          user: emp,
          resourceType: 'auth',
          resourceId: emp.id,
          result: 'DENY',
          details: { reason: 'invalid_mfa_code' },
          ip: clientIp
        });
        return { status: 401, body: { error: 'Invalid MFA verification code.', code: 'MFA_INVALID', mfaRequired: true } };
      }
    }
  } catch {
    // Graceful when mfa_credentials table hasn't been migrated yet
  }

  // Transparent non-destructive password hash upgrade on verified login
  if (pwRes.needsUpgrade) {
    try {
      const upgraded = await hashPasswordFn(password);
      await dbAdapter.run('UPDATE employees SET password = ? WHERE id = ?', [upgraded, emp.id]);
    } catch {
      // Never block login on opportunistic upgrade failure
    }
  }

  await clearLockoutKeys(dbAdapter, lockKeys);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + REFRESH_TTL_SEC * 1000).toISOString();
  const sid = `sess-${nowMs}-${generateRandomHex(8)}`;
  const refreshToken = generateRandomToken(32);
  const csrfToken = generateRandomToken(24);
  const refreshHash = await sha256Hex(refreshToken);
  const csrfHash = await sha256Hex(csrfToken);
  const tv = await getEmployeeTokenVersion(dbAdapter, emp.id);
  const normalizedRole = normalizeRoleKey(emp.roleKey || emp.role);

  try {
    await dbAdapter.run(
      `INSERT INTO sessions (
        id, user_id, role_key, store, refresh_token_hash, csrf_token_hash,
        user_agent_hash, ip_address, mfa_verified, created_at, last_active_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sid,
        emp.id,
        normalizedRole || emp.roleKey,
        emp.store || 'ADIT CAMPUS',
        refreshHash,
        csrfHash,
        await sha256Hex(String((headers && headers['user-agent']) || '')),
        clientIp,
        mfaVerified ? 1 : 0,
        nowIso,
        nowIso,
        expiresIso
      ]
    );
  } catch {
    // Graceful if sessions table absent pre-migration
  }

  const accessToken = await signJwtStrict(
    {
      id: emp.id,
      name: emp.name,
      role: emp.roleKey,
      roleKey: emp.roleKey,
      store: emp.store || 'ADIT CAMPUS',
      sid,
      tv,
      mfa: mfaVerified
    },
    jwtSecret,
    { expiresInSeconds: ACCESS_TTL_SEC }
  );

  await appendSecurityAudit({
    dbAdapter,
    action: 'LOGIN_SUCCESS',
    user: { ...emp, normalizedRole },
    resourceType: 'auth',
    resourceId: emp.id,
    result: 'SUCCESS',
    details: { mfaEnabled, mfaVerified, sid },
    ip: clientIp
  });

  const cookies = buildAuthCookies({
    accessToken,
    refreshToken,
    csrfToken,
    isHttps,
    accessMaxAge: ACCESS_TTL_SEC,
    refreshMaxAge: REFRESH_TTL_SEC
  });

  return {
    status: 200,
    headers: { 'Set-Cookie': cookies, 'Cache-Control': 'no-store' },
    body: {
      token: accessToken,
      expiresIn: ACCESS_TTL_SEC,
      user: sanitizeEmployeePublicProfile({ ...emp, mfaEnabled })
    }
  };
}

export async function refreshAuthSession({ req, body, headers, ip, dbAdapter, cfEnv, isHttps = false }) {
  const jwtSecret = requireJwtSecret(cfEnv);
  if (!jwtSecret) {
    return { status: 503, body: { error: 'Authentication service misconfigured.' } };
  }
  const cookies = parseCookies((headers && (headers.cookie || headers.Cookie)) || '');
  const rawRefresh = cookies.cw_refresh || (body && body.refreshToken) || '';
  if (!rawRefresh) {
    return { status: 401, body: { error: 'Refresh token required.' } };
  }

  const refreshHash = await sha256Hex(String(rawRefresh).trim());
  let sess = null;
  try {
    sess = await dbAdapter.first('SELECT * FROM sessions WHERE refresh_token_hash = ?', [refreshHash]);
  } catch {
    return { status: 401, body: { error: 'Session store unavailable.' } };
  }
  if (!sess || sess.revoked_at) {
    return { status: 401, body: { error: 'Invalid or revoked session.' } };
  }
  const nowMs = Date.now();
  if (sess.expires_at && nowMs >= Date.parse(sess.expires_at)) {
    return { status: 401, body: { error: 'Session expired.' } };
  }
  if (sess.last_active_at && nowMs - Date.parse(sess.last_active_at) > IDLE_TIMEOUT_MS) {
    await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?', [
      new Date(nowMs).toISOString(),
      'idle_timeout',
      sess.id
    ]);
    return { status: 401, body: { error: 'Session timed out due to inactivity.' } };
  }

  const emp = await dbAdapter.first('SELECT id, name, role, roleKey, store, status FROM employees WHERE id = ?', [sess.user_id]);
  if (!emp || emp.status === 'Deactivated') {
    return { status: 401, body: { error: 'Account disabled.' } };
  }

  const newRefreshToken = generateRandomToken(32);
  const newCsrfToken = generateRandomToken(24);
  const newRefreshHash = await sha256Hex(newRefreshToken);
  const newCsrfHash = await sha256Hex(newCsrfToken);
  await dbAdapter.run('UPDATE sessions SET refresh_token_hash = ?, csrf_token_hash = ?, last_active_at = ? WHERE id = ?', [
    newRefreshHash,
    newCsrfHash,
    new Date(nowMs).toISOString(),
    sess.id
  ]);

  const tv = await getEmployeeTokenVersion(dbAdapter, emp.id);
  const accessToken = await signJwtStrict(
    {
      id: emp.id,
      name: emp.name,
      role: emp.roleKey,
      roleKey: emp.roleKey,
      store: emp.store || 'ADIT CAMPUS',
      sid: sess.id,
      tv,
      mfa: Boolean(sess.mfa_verified)
    },
    jwtSecret,
    { expiresInSeconds: ACCESS_TTL_SEC }
  );

  const setCookies = buildAuthCookies({
    accessToken,
    refreshToken: newRefreshToken,
    csrfToken: newCsrfToken,
    isHttps,
    accessMaxAge: ACCESS_TTL_SEC,
    refreshMaxAge: REFRESH_TTL_SEC
  });

  return {
    status: 200,
    headers: { 'Set-Cookie': setCookies, 'Cache-Control': 'no-store' },
    body: {
      token: accessToken,
      expiresIn: ACCESS_TTL_SEC,
      user: sanitizeEmployeePublicProfile(emp)
    }
  };
}

export async function logoutAuthSession({ req, dbAdapter, cfEnv, isHttps = false }) {
  const authRes = await authenticateHttpRequest({ req, dbAdapter, cfEnv }).catch(() => null);
  const nowIso = new Date().toISOString();

  if (authRes && authRes.ok && authRes.user) {
    if (authRes.user.sid) {
      try {
        await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?', [
          nowIso,
          'user_logout',
          authRes.user.sid
        ]);
      } catch {}
    }
    await bumpEmployeeTokenVersion(dbAdapter, authRes.user.id);
    await appendSecurityAudit({
      dbAdapter,
      action: 'LOGOUT',
      user: authRes.user,
      resourceType: 'auth',
      resourceId: authRes.user.id,
      result: 'SUCCESS',
      details: { sid: authRes.user.sid || null }
    });
  }

  return {
    status: 200,
    headers: { 'Set-Cookie': buildClearAuthCookies({ isHttps }), 'Cache-Control': 'no-store' },
    body: { success: true, message: 'Logged out and session revoked.' }
  };
}

export async function bootstrapInitialOwner({
  body,
  headers,
  ip,
  dbAdapter,
  cfEnv,
  hashPasswordFn = hashPasswordPbkdf2
}) {
  const expectedToken =
    (cfEnv && cfEnv.OWNER_BOOTSTRAP_TOKEN) ||
    (typeof process !== 'undefined' && process.env && process.env.OWNER_BOOTSTRAP_TOKEN) ||
    '';

  if (!expectedToken || expectedToken.trim().length < 32) {
    return { status: 403, body: { error: 'Owner bootstrap is disabled.' } };
  }
  const providedToken = String((headers && (headers['x-bootstrap-token'] || headers['X-Bootstrap-Token'])) || '').trim();
  if (!providedToken || !timingSafeEqualStr(providedToken, expectedToken.trim())) {
    return { status: 403, body: { error: 'Invalid bootstrap authorization token.' } };
  }

  try {
    const stateRow = await dbAdapter.first("SELECT bootstrap_completed FROM security_bootstrap_state WHERE id = 'singleton'");
    if (stateRow && Number(stateRow.bootstrap_completed) === 1) {
      return { status: 403, body: { error: 'Initial Owner bootstrap is already completed and disabled.' } };
    }
  } catch {
    // Continue to owner count check
  }

  const existingOwner = await dbAdapter.first(
    "SELECT COUNT(*) AS count FROM employees WHERE LOWER(TRIM(roleKey)) IN ('owner', 'super_admin') AND password IS NOT NULL AND password != ''"
  );
  if (existingOwner && Number(existingOwner.count || 0) > 0) {
    return { status: 403, body: { error: 'An active Owner account already exists. Bootstrap is permanently disabled.' } };
  }

  const ownerId = String((body && body.id) || '').trim();
  const ownerName = String((body && body.name) || 'Franchise Owner').trim();
  const mobile = String((body && body.mobile) || '0000000000').trim();
  const password = String((body && body.password) || '').trim();
  const enableMfa = body && body.enableMfa !== false;

  if (!ownerId || !/^[A-Za-z0-9._/@-]{3,40}$/.test(ownerId)) {
    return { status: 400, body: { error: 'Valid Owner ID is required (3-40 safe characters).' } };
  }
  const pwCheck = validatePasswordStrength(password, { minLength: 12 });
  if (!pwCheck.ok) {
    return { status: 400, body: { error: pwCheck.error } };
  }

  const totpKey = getTotpKey(cfEnv);
  if (enableMfa && !totpKey) {
    return { status: 503, body: { error: 'TOTP_ENCRYPTION_KEY or strong JWT_SECRET required before MFA bootstrap.' } };
  }

  const passwordHash = await hashPasswordFn(password);
  const nowIso = new Date().toISOString();

  await dbAdapter.run(
    `INSERT INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary)
     VALUES (?, ?, 'Owner', ?, '09:00', 'owner', ?, 'Active', 'All', NULL, '[]', 0)`,
    [ownerId, ownerName, mobile, passwordHash]
  );

  let mfaSetup = null;
  if (enableMfa) {
    const secret = generateBase32Secret(20);
    const encSecret = await encryptTotpSecret(secret, totpKey);
    const recovery = await generateRecoveryCodes(8);
    try {
      await dbAdapter.run(
        `INSERT INTO mfa_credentials (user_id, totp_secret_enc, mfa_enabled, recovery_codes_hash, enrolled_at, verified_at, updated_at)
         VALUES (?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           totp_secret_enc = excluded.totp_secret_enc,
           mfa_enabled = 1,
           recovery_codes_hash = excluded.recovery_codes_hash,
           updated_at = excluded.updated_at`,
        [ownerId, encSecret, JSON.stringify(recovery.hashed), nowIso, nowIso, nowIso]
      );
      mfaSetup = {
        otpauthUri: buildOtpAuthUri({ accountName: ownerId, secret }),
        recoveryCodes: recovery.plain
      };
    } catch {
      // MFA table optional if not yet created
    }
  }

  try {
    await dbAdapter.run(
      `INSERT INTO security_bootstrap_state (id, bootstrap_completed, owner_id, completed_at, completed_by, mfa_enrolled)
       VALUES ('singleton', 1, ?, ?, 'api_bootstrap', ?)
       ON CONFLICT(id) DO UPDATE SET
         bootstrap_completed = 1,
         owner_id = excluded.owner_id,
         completed_at = excluded.completed_at,
         completed_by = 'api_bootstrap',
         mfa_enrolled = excluded.mfa_enrolled`,
      [ownerId, nowIso, mfaSetup ? 1 : 0]
    );
  } catch {}

  await appendSecurityAudit({
    dbAdapter,
    action: 'OWNER_BOOTSTRAP',
    user: { id: ownerId, name: ownerName, roleKey: 'owner', store: 'All' },
    resourceType: 'employee',
    resourceId: ownerId,
    result: 'SUCCESS',
    details: { mfaEnabled: Boolean(mfaSetup) },
    ip: getClientIp(headers, ip)
  });

  return {
    status: 201,
    body: {
      success: true,
      message: 'Initial Owner enrolled successfully. Bootstrap is now disabled.',
      ownerId,
      mfa: mfaSetup
    }
  };
}

export async function enrollTotpMfa({ user, dbAdapter, cfEnv }) {
  if (!user || !user.id) return { status: 401, body: { error: 'Authentication required.' } };
  const totpKey = getTotpKey(cfEnv);
  if (!totpKey) return { status: 503, body: { error: 'TOTP encryption key not configured.' } };

  const secret = generateBase32Secret(20);
  const encSecret = await encryptTotpSecret(secret, totpKey);
  const recovery = await generateRecoveryCodes(8);
  const nowIso = new Date().toISOString();

  await dbAdapter.run(
    `INSERT INTO mfa_credentials (user_id, totp_secret_enc, mfa_enabled, recovery_codes_hash, enrolled_at, verified_at, updated_at)
     VALUES (?, ?, 0, ?, ?, NULL, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       totp_secret_enc = excluded.totp_secret_enc,
       mfa_enabled = 0,
       recovery_codes_hash = excluded.recovery_codes_hash,
       enrolled_at = excluded.enrolled_at,
       updated_at = excluded.updated_at`,
    [user.id, encSecret, JSON.stringify(recovery.hashed), nowIso, nowIso]
  );

  return {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
    body: {
      success: true,
      otpauthUri: buildOtpAuthUri({ accountName: user.id, secret }),
      secretBase32: secret,
      recoveryCodes: recovery.plain
    }
  };
}

export async function verifyAndActivateTotpMfa({ user, code, dbAdapter, cfEnv, ip = 'unknown' }) {
  if (!user || !user.id) return { status: 401, body: { error: 'Authentication required.' } };
  const totpKey = getTotpKey(cfEnv);
  if (!totpKey) return { status: 503, body: { error: 'TOTP encryption key not configured.' } };

  const row = await dbAdapter.first('SELECT * FROM mfa_credentials WHERE user_id = ?', [user.id]);
  if (!row) return { status: 404, body: { error: 'No pending MFA enrollment found.' } };

  const secret = await decryptTotpSecret(row.totp_secret_enc, totpKey);
  const ok = await verifyTotpCode(secret, code);
  if (!ok) {
    return { status: 400, body: { error: 'Invalid verification code.' } };
  }
  const nowIso = new Date().toISOString();
  await dbAdapter.run('UPDATE mfa_credentials SET mfa_enabled = 1, verified_at = ?, updated_at = ? WHERE user_id = ?', [nowIso, nowIso, user.id]);
  await appendSecurityAudit({
    dbAdapter,
    action: 'MFA_ENABLED',
    user,
    resourceType: 'mfa_credentials',
    resourceId: user.id,
    result: 'SUCCESS',
    ip
  });
  return { status: 200, body: { success: true, mfaEnabled: true } };
}

export async function adminResetEmployeePassword({
  actor,
  targetEmpId,
  newPassword,
  dbAdapter,
  hashPasswordFn = hashPasswordPbkdf2,
  ip = 'unknown'
}) {
  const auth = authorize(actor, PERMISSIONS.STAFF_RESET_PASSWORD);
  if (!auth.ok) return { status: auth.status, body: { error: auth.error } };

  const target = await dbAdapter.first('SELECT id, name, roleKey, store FROM employees WHERE id = ?', [targetEmpId]);
  if (!target) return { status: 404, body: { error: 'Employee not found.' } };

  const branchAuth = authorize(actor, PERMISSIONS.STAFF_RESET_PASSWORD, { requestedStore: target.store || 'All' });
  if (!branchAuth.ok) return { status: branchAuth.status, body: { error: branchAuth.error } };

  if (String(target.id) !== String(actor.id) && !canAssignRole(actor.normalizedRole || actor.roleKey, target.roleKey)) {
    return { status: 403, body: { error: 'Forbidden: cannot reset credentials for peer or higher privilege account.' } };
  }

  const pwCheck = validatePasswordStrength(newPassword, { minLength: 10 });
  if (!pwCheck.ok) {
    return { status: 400, body: { error: pwCheck.error } };
  }

  const hashed = await hashPasswordFn(newPassword);
  await dbAdapter.run('UPDATE employees SET password = ? WHERE id = ?', [hashed, target.id]);
  await bumpEmployeeTokenVersion(dbAdapter, target.id);
  try {
    await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE user_id = ? AND revoked_at IS NULL', [
      new Date().toISOString(),
      'admin_password_reset',
      target.id
    ]);
  } catch {}

  await appendSecurityAudit({
    dbAdapter,
    action: 'ADMIN_PASSWORD_RESET',
    user: actor,
    resourceType: 'employee',
    resourceId: target.id,
    result: 'SUCCESS',
    details: { targetId: target.id },
    ip
  });

  return { status: 200, body: { success: true, message: 'Password updated and existing sessions revoked.' } };
}

export async function changeUserPassword({
  user,
  currentPassword,
  newPassword,
  dbAdapter,
  hashPasswordFn = hashPasswordPbkdf2,
  verifyPasswordFn = verifyPasswordWebDetailed,
  ip = 'unknown'
}) {
  if (!user || !user.id) return { status: 401, body: { error: 'Authentication required.' } };
  const row = await dbAdapter.first('SELECT id, password FROM employees WHERE id = ?', [user.id]);
  if (!row) return { status: 404, body: { error: 'User account not found.' } };

  const curCheck = await verifyPasswordFn(String(currentPassword || ''), row.password);
  if (!curCheck || !curCheck.valid) {
    return { status: 401, body: { error: 'Current password is incorrect.' } };
  }
  const minLen = ['owner', 'super_admin'].includes(user.normalizedRole || user.roleKey) ? 12 : 10;
  const strength = validatePasswordStrength(String(newPassword || ''), { minLength: minLen });
  if (!strength.ok) return { status: 400, body: { error: strength.error } };
  if (String(currentPassword) === String(newPassword)) {
    return { status: 400, body: { error: 'New password must be different from current password.' } };
  }

  const hashed = await hashPasswordFn(String(newPassword));
  await dbAdapter.run('UPDATE employees SET password = ? WHERE id = ?', [hashed, user.id]);
  await bumpEmployeeTokenVersion(dbAdapter, user.id);
  try {
    await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE user_id = ? AND revoked_at IS NULL', [
      new Date().toISOString(),
      'user_password_change',
      user.id
    ]);
  } catch {}

  await appendSecurityAudit({
    dbAdapter,
    action: 'PASSWORD_CHANGED',
    user,
    resourceType: 'employee',
    resourceId: user.id,
    result: 'SUCCESS',
    ip
  });

  return { status: 200, body: { success: true, message: 'Password updated successfully. Please log in again.' } };
}

// Sliding-window API rate limiter + edge scanner abuse penalty tracking
const apiRateWindows = new Map();
const memoryIdempotency = new Map();

export function extractIdempotencyKey(headers = {}) {
  const raw = headers['idempotency-key'] || headers['x-idempotency-key'] || '';
  const clean = String(raw || '').trim();
  if (!clean) return null;
  if (clean.length > 128 || /[^A-Za-z0-9._:-]/.test(clean)) return '';
  return clean;
}

export async function checkIdempotencyRecord({ dbAdapter, idemKey, route, userId, payloadObj }) {
  if (!idemKey) return { hit: false };
  const requestHash = await sha256Hex(JSON.stringify(payloadObj ?? null));
  const cacheKey = `${route}::${idemKey}`;
  const nowMs = Date.now();

  const mem = memoryIdempotency.get(cacheKey);
  if (mem && mem.expiresAtMs > nowMs) {
    if (mem.userId !== String(userId) || mem.requestHash !== requestHash) {
      return { conflict: true, status: 409, error: 'Idempotency-Key reused with a different request payload or actor.' };
    }
    return { hit: true, status: mem.status, body: JSON.parse(mem.bodyJson) };
  }

  try {
    const row = await dbAdapter.first(
      'SELECT user_id, request_hash, response_status, response_body, expires_at FROM idempotency_keys WHERE idem_key = ? AND route = ?',
      [idemKey, route]
    );
    if (row && Date.parse(row.expires_at) > nowMs) {
      if (String(row.user_id) !== String(userId) || !timingSafeEqualStr(String(row.request_hash), requestHash)) {
        return { conflict: true, status: 409, error: 'Idempotency-Key reused with a different request payload or actor.' };
      }
      return { hit: true, status: Number(row.response_status || 200), body: JSON.parse(row.response_body) };
    }
  } catch {
    // Table may not exist prior to additive migration; rely on memory map
  }
  return { hit: false, requestHash };
}

export async function saveIdempotencyRecord({ dbAdapter, idemKey, route, userId, payloadObj, status, body, ttlSeconds = 86400 }) {
  if (!idemKey || status >= 500) return;
  const requestHash = await sha256Hex(JSON.stringify(payloadObj ?? null));
  const bodyJson = JSON.stringify(body ?? {});
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();

  memoryIdempotency.set(`${route}::${idemKey}`, {
    userId: String(userId),
    requestHash,
    status: Number(status),
    bodyJson,
    expiresAtMs: nowMs + ttlSeconds * 1000
  });

  try {
    await dbAdapter.run(
      `INSERT INTO idempotency_keys (idem_key, route, user_id, request_hash, response_status, response_body, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(idem_key, route) DO UPDATE SET
         user_id = excluded.user_id,
         request_hash = excluded.request_hash,
         response_status = excluded.response_status,
         response_body = excluded.response_body,
         expires_at = excluded.expires_at`,
      [idemKey, route, String(userId), requestHash, Number(status), bodyJson, createdAt, expiresAt]
    );
  } catch {
    // Ignore if table unavailable before migration
  }
}

export async function checkApiRateLimit({ dbAdapter, ip = 'unknown', bucket = 'api', maxRequests = 240, windowMs = 60000 }) {
  const key = `${bucket}:${String(ip || 'unknown')}`;
  const lockKey = `scanblock:${String(ip || 'unknown')}`;
  const lockState = await checkAndGetLockout(dbAdapter, [lockKey]);
  if (lockState.locked) {
    return { allowed: false, status: 429, retryAfterSec: lockState.retryAfterSec, reason: 'temporarily_blocked' };
  }

  const nowMs = Date.now();
  const prev = apiRateWindows.get(key) || [];
  const active = prev.filter((ts) => nowMs - ts < windowMs);
  if (active.length >= maxRequests) {
    await recordLockoutFailure(dbAdapter, [`ratelimit:${key}`], ip);
    return { allowed: false, status: 429, retryAfterSec: Math.ceil(windowMs / 1000), reason: 'rate_limit_exceeded' };
  }
  active.push(nowMs);
  apiRateWindows.set(key, active);
  return { allowed: true };
}

export async function recordScannerProbeAbuse({ dbAdapter, ip = 'unknown', pathname = '' }) {
  const lockKey = `scanblock:${String(ip || 'unknown')}`;
  await recordLockoutFailure(dbAdapter, [lockKey], ip);
  await appendSecurityAudit({
    dbAdapter,
    action: 'SCANNER_PROBE_BLOCKED',
    resourceType: 'endpoint',
    resourceId: String(pathname || '').slice(0, 120),
    result: 'DENY',
    details: { pathname: String(pathname || '').slice(0, 120) },
    ip
  });
}

export async function purgeExpiredSecurityRecords(dbAdapter, nowIso = new Date().toISOString()) {
  const summary = { sessions: 0, idempotencyKeys: 0, passwordResetTokens: 0, expiredLockouts: 0 };
  const tryRun = async (sql, params = []) => {
    try {
      const res = await dbAdapter.run(sql, params);
      return Number((res && res.meta && res.meta.changes) || (res && res.changes) || 0);
    } catch {
      return 0;
    }
  };
  summary.sessions = await tryRun(
    'DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
    [nowIso, new Date(Date.now() - 7 * 86400 * 1000).toISOString()]
  );
  summary.idempotencyKeys = await tryRun('DELETE FROM idempotency_keys WHERE expires_at < ?', [nowIso]);
  summary.passwordResetTokens = await tryRun(
    'DELETE FROM password_reset_tokens WHERE expires_at < ? OR used_at IS NOT NULL',
    [nowIso]
  );
  summary.expiredLockouts = await tryRun(
    'DELETE FROM auth_lockouts WHERE (locked_until IS NULL OR locked_until < ?) AND updated_at < ?',
    [nowIso, new Date(Date.now() - 86400 * 1000).toISOString()]
  );
  return summary;
}
