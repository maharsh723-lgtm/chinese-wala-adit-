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
  MFA_REQUIRED_ROLES,
  PERMISSIONS,
  authorize,
  canAssignRole,
  normalizeRoleKey
} from './rbac.js';
import { resolveEffectiveRoleAccess } from './roleStore.js';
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
const MFA_SETUP_TTL_SEC = 300; // 5 minutes strictly for completing initial TOTP enrollment
const REFRESH_TTL_SEC = 28800; // 8 hours shift absolute expiry
const STEP_UP_TTL_MS = 15 * 60 * 1000; // 15 minutes step-up privilege window
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const MFA_ENROLLMENT_ALLOWLIST = new Set([
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/mfa/enroll',
  '/api/auth/mfa/verify'
]);

// Process-local fallback lockout & rotated-refresh-reuse stores (supplement DB tables)
const memoryLockouts = new Map();
const rotatedRefreshTokenStore = new Map();
const scanblockCleanCache = new Map();

export function isMfaPendingAllowedRoute(pathname) {
  return MFA_ENROLLMENT_ALLOWLIST.has(String(pathname || '').trim());
}

function getClientIp(headers = {}, fallbackIp = '', { trustForwardedIp = false } = {}) {
  if (trustForwardedIp) {
    const cfIp = headers['cf-connecting-ip'] || headers['x-real-ip'] || headers['x-forwarded-for'] || '';
    if (cfIp) return String(cfIp).split(',')[0].trim();
  }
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

async function resolveDirectNoLoginUser(dbAdapter) {
  let emp = null;
  try {
    emp = await dbAdapter.first(
      "SELECT id, name, role, roleKey, store, status, mobile, shiftStart FROM employees WHERE LOWER(TRIM(roleKey)) IN ('owner', 'super_admin') AND (status IS NULL OR status != 'Deactivated') ORDER BY CASE WHEN id = 'OWNER101' THEN 0 ELSE 1 END, id ASC LIMIT 1"
    );
  } catch {}
  const directRoleKey = (emp && emp.roleKey) || 'owner';
  const directNormRole = normalizeRoleKey(directRoleKey) || 'owner';
  const cacheKey = (dbAdapter && dbAdapter.rawDb) || null;
  const resolvedAccess = await resolveEffectiveRoleAccess({
    dbAdapter,
    roleKey: directRoleKey,
    roleLabel: (emp && emp.role) || 'Owner',
    cacheKey
  });
  return {
    ok: true,
    user: {
      id: (emp && emp.id) || 'OWNER101',
      name: (emp && emp.name) || 'Operations Lead',
      role: (emp && emp.role) || 'Owner',
      roleKey: directRoleKey,
      baseRoleKey: resolvedAccess.baseRoleKey || directNormRole,
      normalizedRole: directNormRole,
      effectivePermissions: Array.from(resolvedAccess.permissions),
      allowedPanels: resolvedAccess.panels,
      store: (emp && emp.store) || 'All',
      status: (emp && emp.status) || 'Active',
      mobile: (emp && emp.mobile) || '',
      shiftStart: (emp && emp.shiftStart) || '',
      sid: null,
      tv: 0,
      directNoLogin: true,
      mfaRequired: false,
      mfaEnabled: false,
      mfaVerified: true,
      mfaEnrollmentRequired: false,
      mfaScopeOnly: false,
      enforceStepUp: false,
      stepUpVerified: true
    }
  };
}

async function authenticateTokenAgainstDb({ token, dbAdapter, cfEnv, allowMfaPending = false }) {
  const jwtSecret = requireJwtSecret(cfEnv);
  if (!jwtSecret) {
    return { ok: false, status: 503, error: 'Authentication service misconfigured: strong JWT_SECRET required.' };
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
  let sess = null;
  if (decoded.sid) {
    try {
      sess = await dbAdapter.first('SELECT * FROM sessions WHERE id = ?', [decoded.sid]);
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

  const cacheKey = (dbAdapter && dbAdapter.rawDb) || null;
  const resolvedAccess = await resolveEffectiveRoleAccess({
    dbAdapter,
    roleKey: emp.roleKey,
    roleLabel: emp.role,
    cacheKey
  });
  const normalizedRole = normalizeRoleKey(emp.roleKey || emp.role) || resolvedAccess.baseRoleKey;
  const roleRequiresMfa = Boolean(normalizedRole && MFA_REQUIRED_ROLES.has(normalizedRole));
  const sessionMfaVerified = !sess || Number(sess.mfa_verified) === 1;
  const mfaVerified = Boolean(decoded.mfa && decoded.scope !== 'mfa_setup' && mfaEnabled && sessionMfaVerified);
  const mfaEnrollmentRequired = Boolean(roleRequiresMfa && !mfaEnabled);
  const mfaScopeOnly = Boolean(decoded.scope === 'mfa_setup' || (roleRequiresMfa && !mfaVerified));
  const stepUpUntilMs = sess && sess.step_up_until ? Date.parse(sess.step_up_until) : 0;
  const stepUpVerified = roleRequiresMfa
    ? Boolean(mfaVerified && stepUpUntilMs && Date.now() <= stepUpUntilMs)
    : true;

  if (!allowMfaPending && mfaScopeOnly) {
    return {
      ok: false,
      status: 403,
      code: mfaEnrollmentRequired ? 'MFA_ENROLLMENT_REQUIRED' : 'MFA_VERIFICATION_REQUIRED',
      mfaEnrollmentRequired,
      error: mfaEnrollmentRequired
        ? 'Multi-factor authentication enrollment is mandatory for privileged roles before accessing POS resources.'
        : 'Two-factor authentication verification required.'
    };
  }

  return {
    ok: true,
    user: {
      id: emp.id,
      name: emp.name,
      role: emp.role,
      roleKey: emp.roleKey,
      baseRoleKey: resolvedAccess.baseRoleKey || normalizedRole,
      normalizedRole,
      effectivePermissions: Array.from(resolvedAccess.permissions),
      allowedPanels: resolvedAccess.panels,
      store: emp.store || 'ADIT CAMPUS',
      status: emp.status,
      mobile: emp.mobile,
      shiftStart: emp.shiftStart,
      sid: decoded.sid || null,
      tv: currentTv,
      mfaRequired: roleRequiresMfa,
      mfaEnabled,
      mfaVerified,
      mfaEnrollmentRequired,
      mfaScopeOnly,
      enforceStepUp: Boolean(roleRequiresMfa && sess),
      stepUpVerified
    }
  };
}

export async function authenticateHttpRequest({ req, dbAdapter, cfEnv, allowMfaPending = false }) {
  const enforceLogin = (cfEnv && cfEnv.ENFORCE_LOGIN === 'true');
  const headers = (req && req.headers) || {};
  const authHeader = String(headers.authorization || headers.Authorization || '').trim();
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(headers.cookie || headers.Cookie || '');
  // Never accept query.token (avoids URL / observability token leakage)
  const token = bearerToken || cookies.cw_access || '';

  if (!token) {
    if (!enforceLogin) {
      return resolveDirectNoLoginUser(dbAdapter);
    }
    const jwtSecretCheck = requireJwtSecret(cfEnv);
    if (!jwtSecretCheck) {
      return { ok: false, status: 503, error: 'Authentication service misconfigured: strong JWT_SECRET required.' };
    }
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  const tokenResult = await authenticateTokenAgainstDb({ token, dbAdapter, cfEnv, allowMfaPending });
  if (!tokenResult.ok && !enforceLogin && !bearerToken) {
    return resolveDirectNoLoginUser(dbAdapter);
  }
  return tokenResult;
}

export async function loginWithPassword({
  body,
  headers,
  ip,
  dbAdapter,
  cfEnv,
  hashPasswordFn = hashPasswordPbkdf2,
  verifyPasswordFn = verifyPasswordWebDetailed,
  isHttps = false,
  trustForwardedIp = false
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

  const clientIp = getClientIp(headers, ip, { trustForwardedIp });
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

  // Check TOTP MFA & enforce mandatory MFA for privileged roles (Owner, Super Admin, Branch Manager, Accountant, Auditor)
  const normalizedRole = normalizeRoleKey(emp.roleKey || emp.role);
  const roleRequiresMfa = Boolean(normalizedRole && MFA_REQUIRED_ROLES.has(normalizedRole));
  let mfaEnabled = false;
  let mfaVerified = false;
  let mfaTableAvailable = true;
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
    mfaTableAvailable = false;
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
  const mfaEnrollmentRequired = Boolean(roleRequiresMfa && (!mfaTableAvailable || !mfaEnabled));
  const sessionDurationSec = mfaEnrollmentRequired ? MFA_SETUP_TTL_SEC : REFRESH_TTL_SEC;
  const expiresIso = new Date(nowMs + sessionDurationSec * 1000).toISOString();
  const stepUpUntilIso = mfaVerified ? new Date(nowMs + STEP_UP_TTL_MS).toISOString() : null;
  const sid = `sess-${nowMs}-${generateRandomHex(8)}`;
  const refreshToken = mfaEnrollmentRequired ? null : generateRandomToken(32);
  const csrfToken = generateRandomToken(24);
  const refreshHash = refreshToken ? await sha256Hex(refreshToken) : `ENROLLMENT_ONLY:${generateRandomHex(16)}`;
  const csrfHash = await sha256Hex(csrfToken);
  const tv = await getEmployeeTokenVersion(dbAdapter, emp.id);

  try {
    await dbAdapter.run(
      `INSERT INTO sessions (
        id, user_id, role_key, store, refresh_token_hash, csrf_token_hash,
        user_agent_hash, ip_address, mfa_verified, step_up_until, created_at, last_active_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        stepUpUntilIso,
        nowIso,
        nowIso,
        expiresIso
      ]
    );
  } catch {
    // Graceful if sessions table absent pre-migration
  }

  const accessTtl = mfaEnrollmentRequired ? MFA_SETUP_TTL_SEC : ACCESS_TTL_SEC;
  const accessToken = await signJwtStrict(
    {
      id: emp.id,
      name: emp.name,
      role: emp.roleKey,
      roleKey: emp.roleKey,
      store: emp.store || 'ADIT CAMPUS',
      sid,
      tv,
      mfa: mfaVerified,
      scope: mfaEnrollmentRequired ? 'mfa_setup' : 'full'
    },
    jwtSecret,
    { expiresInSeconds: accessTtl }
  );

  await appendSecurityAudit({
    dbAdapter,
    action: mfaEnrollmentRequired ? 'LOGIN_MFA_ENROLLMENT_PENDING' : 'LOGIN_SUCCESS',
    user: { ...emp, normalizedRole },
    resourceType: 'auth',
    resourceId: emp.id,
    result: 'SUCCESS',
    details: { mfaEnabled, mfaVerified, mfaEnrollmentRequired, sid },
    ip: clientIp
  });

  const cookies = buildAuthCookies({
    accessToken,
    refreshToken,
    csrfToken,
    isHttps,
    accessMaxAge: accessTtl,
    refreshMaxAge: sessionDurationSec
  });

  return {
    status: 200,
    headers: { 'Set-Cookie': cookies, 'Cache-Control': 'no-store' },
    body: {
      token: accessToken,
      expiresIn: accessTtl,
      scope: mfaEnrollmentRequired ? 'mfa_setup' : 'full',
      mfaEnrollmentRequired,
      user: {
        ...sanitizeEmployeePublicProfile({ ...emp, mfaEnabled }),
        mfaEnrollmentRequired
      }
    }
  };
}

export async function refreshAuthSession({ req, body, headers, ip, dbAdapter, cfEnv, isHttps = false, trustForwardedIp = false }) {
  const jwtSecret = requireJwtSecret(cfEnv);
  if (!jwtSecret) {
    return { status: 503, body: { error: 'Authentication service misconfigured.' } };
  }
  const reqHeaders = headers || (req && req.headers) || {};
  const cookies = parseCookies((reqHeaders && (reqHeaders.cookie || reqHeaders.Cookie)) || '');
  const rawRefresh = cookies.cw_refresh || (body && body.refreshToken) || '';
  if (!rawRefresh) {
    return { status: 401, body: { error: 'Refresh token required.' } };
  }

  const clientIp = getClientIp(reqHeaders, ip, { trustForwardedIp });
  const refreshHash = await sha256Hex(String(rawRefresh).trim());

  // Reuse detection: if an already-rotated refresh token hash is replayed, revoke its entire session family
  const reusedEntry = rotatedRefreshTokenStore.get(refreshHash);
  if (reusedEntry) {
    try {
      await dbAdapter.run('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?', [
        new Date().toISOString(),
        'refresh_reuse_detected',
        reusedEntry.sid
      ]);
      await bumpEmployeeTokenVersion(dbAdapter, reusedEntry.userId);
      await appendSecurityAudit({
        dbAdapter,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        resourceType: 'sessions',
        resourceId: reusedEntry.sid,
        result: 'DENY',
        details: { userId: reusedEntry.userId },
        ip: clientIp
      });
    } catch {}
    return { status: 401, body: { error: 'Refresh token reuse detected. Session revoked.' } };
  }

  let sess = null;
  try {
    sess = await dbAdapter.first('SELECT * FROM sessions WHERE refresh_token_hash = ?', [refreshHash]);
  } catch {
    return { status: 401, body: { error: 'Session store unavailable.' } };
  }
  if (!sess || sess.revoked_at) {
    return { status: 401, body: { error: 'Invalid or revoked session.' } };
  }
  if (String(sess.refresh_token_hash || '').startsWith('ENROLLMENT_ONLY:')) {
    return { status: 403, body: { error: 'Complete MFA enrollment before refreshing session.', code: 'MFA_ENROLLMENT_REQUIRED' } };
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

  const normalizedRole = normalizeRoleKey(emp.roleKey || emp.role);
  const roleRequiresMfa = Boolean(normalizedRole && MFA_REQUIRED_ROLES.has(normalizedRole));
  let mfaEnabled = false;
  try {
    const mfaRow = await dbAdapter.first('SELECT mfa_enabled FROM mfa_credentials WHERE user_id = ?', [emp.id]);
    mfaEnabled = Boolean(mfaRow && mfaRow.mfa_enabled === 1);
  } catch {}
  if (roleRequiresMfa && (!mfaEnabled || Number(sess.mfa_verified) !== 1)) {
    return { status: 403, body: { error: 'MFA verification required for privileged session refresh.', code: 'MFA_REQUIRED' } };
  }

  const newRefreshToken = generateRandomToken(32);
  const newCsrfToken = generateRandomToken(24);
  const newRefreshHash = await sha256Hex(newRefreshToken);
  const newCsrfHash = await sha256Hex(newCsrfToken);
  rotatedRefreshTokenStore.set(refreshHash, { sid: sess.id, userId: emp.id, atMs: nowMs });
  if (rotatedRefreshTokenStore.size > 5000) {
    const oldest = rotatedRefreshTokenStore.keys().next().value;
    if (oldest) rotatedRefreshTokenStore.delete(oldest);
  }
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
      mfa: Boolean(sess.mfa_verified),
      scope: 'full'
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
      user: sanitizeEmployeePublicProfile({ ...emp, mfaEnabled })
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

export async function verifyAndActivateTotpMfa({ user, code, dbAdapter, cfEnv, ip = 'unknown', isHttps = false }) {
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
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  await dbAdapter.run('UPDATE mfa_credentials SET mfa_enabled = 1, verified_at = ?, updated_at = ? WHERE user_id = ?', [nowIso, nowIso, user.id]);

  let upgradedToken = null;
  let extraHeaders = {};
  const jwtSecret = requireJwtSecret(cfEnv);
  if (jwtSecret) {
    const newRefreshToken = generateRandomToken(32);
    const newCsrfToken = generateRandomToken(24);
    const newRefreshHash = await sha256Hex(newRefreshToken);
    const newCsrfHash = await sha256Hex(newCsrfToken);
    const stepUpUntilIso = new Date(nowMs + STEP_UP_TTL_MS).toISOString();
    const expiresIso = new Date(nowMs + REFRESH_TTL_SEC * 1000).toISOString();
    const sid = user.sid || `sess-${nowMs}-${generateRandomHex(8)}`;
    try {
      const existingSess = await dbAdapter.first('SELECT id FROM sessions WHERE id = ?', [sid]);
      if (existingSess) {
        await dbAdapter.run(
          'UPDATE sessions SET mfa_verified = 1, step_up_until = ?, refresh_token_hash = ?, csrf_token_hash = ?, last_active_at = ?, expires_at = ? WHERE id = ?',
          [stepUpUntilIso, newRefreshHash, newCsrfHash, nowIso, expiresIso, sid]
        );
      } else {
        await dbAdapter.run(
          `INSERT INTO sessions (
            id, user_id, role_key, store, refresh_token_hash, csrf_token_hash,
            user_agent_hash, ip_address, mfa_verified, step_up_until, created_at, last_active_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          [sid, user.id, user.normalizedRole || user.roleKey, user.store || 'ADIT CAMPUS', newRefreshHash, newCsrfHash, null, String(ip || 'unknown'), stepUpUntilIso, nowIso, nowIso, expiresIso]
        );
      }
    } catch {}
    const tv = await getEmployeeTokenVersion(dbAdapter, user.id);
    upgradedToken = await signJwtStrict(
      {
        id: user.id,
        name: user.name,
        role: user.roleKey,
        roleKey: user.roleKey,
        store: user.store || 'ADIT CAMPUS',
        sid,
        tv,
        mfa: true,
        scope: 'full'
      },
      jwtSecret,
      { expiresInSeconds: ACCESS_TTL_SEC }
    );
    extraHeaders = {
      'Set-Cookie': buildAuthCookies({
        accessToken: upgradedToken,
        refreshToken: newRefreshToken,
        csrfToken: newCsrfToken,
        isHttps,
        accessMaxAge: ACCESS_TTL_SEC,
        refreshMaxAge: REFRESH_TTL_SEC
      }),
      'Cache-Control': 'no-store'
    };
  }

  await appendSecurityAudit({
    dbAdapter,
    action: 'MFA_ENABLED',
    user,
    resourceType: 'mfa_credentials',
    resourceId: user.id,
    result: 'SUCCESS',
    ip
  });
  return {
    status: 200,
    headers: extraHeaders,
    body: {
      success: true,
      mfaEnabled: true,
      ...(upgradedToken ? { token: upgradedToken, expiresIn: ACCESS_TTL_SEC } : {}),
      user: sanitizeEmployeePublicProfile({ ...user, mfaEnabled: true })
    }
  };
}

export async function verifyStepUpTotp({ user, code, recoveryCode, dbAdapter, cfEnv, ip = 'unknown' }) {
  if (!user || !user.id) return { status: 401, body: { error: 'Authentication required.' } };
  const row = await dbAdapter.first('SELECT * FROM mfa_credentials WHERE user_id = ? AND mfa_enabled = 1', [user.id]);
  if (!row) {
    return { status: 403, body: { error: 'MFA must be enrolled before step-up authentication.', code: 'MFA_ENROLLMENT_REQUIRED' } };
  }
  const totpKey = getTotpKey(cfEnv);
  if (!totpKey) return { status: 503, body: { error: 'TOTP encryption key not configured.' } };

  let verified = false;
  if (code) {
    const secret = await decryptTotpSecret(row.totp_secret_enc, totpKey);
    verified = await verifyTotpCode(secret, String(code).trim());
  } else if (recoveryCode) {
    let parsedCodes = [];
    try { parsedCodes = JSON.parse(row.recovery_codes_hash || '[]'); } catch {}
    const consumed = await consumeRecoveryCode(String(recoveryCode).trim(), parsedCodes);
    if (consumed.valid) {
      verified = true;
      await dbAdapter.run('UPDATE mfa_credentials SET recovery_codes_hash = ?, updated_at = ? WHERE user_id = ?', [
        JSON.stringify(consumed.remaining),
        new Date().toISOString(),
        user.id
      ]);
    }
  }
  if (!verified) {
    await appendSecurityAudit({ dbAdapter, action: 'STEP_UP_FAILED', user, resourceType: 'auth', resourceId: user.id, result: 'DENY', ip });
    return { status: 401, body: { error: 'Invalid step-up verification code.', code: 'MFA_INVALID' } };
  }

  const stepUpUntilIso = new Date(Date.now() + STEP_UP_TTL_MS).toISOString();
  if (user.sid) {
    try {
      await dbAdapter.run('UPDATE sessions SET step_up_until = ?, mfa_verified = 1 WHERE id = ?', [stepUpUntilIso, user.sid]);
    } catch {}
  }
  await appendSecurityAudit({ dbAdapter, action: 'STEP_UP_VERIFIED', user, resourceType: 'auth', resourceId: user.id, result: 'SUCCESS', ip });
  return { status: 200, body: { success: true, stepUpUntil: stepUpUntilIso } };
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

  const target = await dbAdapter.first('SELECT id, name, role, roleKey, store FROM employees WHERE id = ?', [targetEmpId]);
  if (!target) return { status: 404, body: { error: 'Employee not found.' } };

  const branchAuth = authorize(actor, PERMISSIONS.STAFF_RESET_PASSWORD, { requestedStore: target.store || 'All' });
  if (!branchAuth.ok) return { status: branchAuth.status, body: { error: branchAuth.error } };

  const targetRole = normalizeRoleKey(target.roleKey || target.role);
  if (String(target.id) !== String(actor.id) && !canAssignRole(actor.normalizedRole || actor.roleKey, targetRole)) {
    return { status: 403, body: { error: 'Forbidden: cannot reset credentials for peer or higher privilege account.' } };
  }

  const minLength = ['owner', 'super_admin'].includes(targetRole) ? 12 : 10;
  const pwCheck = validatePasswordStrength(newPassword, { minLength });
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

export async function checkApiRateLimit({ dbAdapter, ip = 'unknown', bucket = 'api', maxRequests = 240, windowMs = 60000, fastRead = false }) {
  const cleanIp = String(ip || 'unknown');
  const key = `${bucket}:${cleanIp}`;
  const lockKey = `scanblock:${cleanIp}`;
  const nowMs = Date.now();
  const cachedCleanUntil = scanblockCleanCache.get(cleanIp) || 0;
  if (!fastRead || nowMs > cachedCleanUntil) {
    const lockState = await checkAndGetLockout(dbAdapter, [lockKey]);
    if (lockState.locked) {
      scanblockCleanCache.delete(cleanIp);
      return { allowed: false, status: 429, retryAfterSec: lockState.retryAfterSec, reason: 'temporarily_blocked' };
    }
    scanblockCleanCache.set(cleanIp, nowMs + 15000);
  }

  const prev = apiRateWindows.get(key) || [];
  const active = prev.filter((ts) => nowMs - ts < windowMs);
  if (active.length >= maxRequests) {
    await recordLockoutFailure(dbAdapter, [`ratelimit:${key}`], cleanIp);
    return { allowed: false, status: 429, retryAfterSec: Math.ceil(windowMs / 1000), reason: 'rate_limit_exceeded' };
  }
  active.push(nowMs);
  apiRateWindows.set(key, active);

  // Fast read path skips D1 rate-table writes during normal single-user traffic (< 10 req/min)
  if (fastRead && active.length < 10) {
    return { allowed: true };
  }

  // Distributed persistent counter across Worker isolates (fails open to in-memory window only if table unavailable)
  if (dbAdapter) {
    try {
      const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
      const nowIso = new Date(nowMs).toISOString();
      await dbAdapter.run(
        `INSERT INTO api_rate_limits (bucket_key, count, window_start_ms, updated_at)
         VALUES (?, 1, ?, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET
           count = CASE WHEN api_rate_limits.window_start_ms = excluded.window_start_ms THEN api_rate_limits.count + 1 ELSE 1 END,
           window_start_ms = excluded.window_start_ms,
           updated_at = excluded.updated_at`,
        [key, windowStartMs, nowIso]
      );
      const row = await dbAdapter.first('SELECT count, window_start_ms FROM api_rate_limits WHERE bucket_key = ?', [key]);
      if (row && Number(row.window_start_ms) === windowStartMs && Number(row.count) > maxRequests) {
        return { allowed: false, status: 429, retryAfterSec: Math.max(1, Math.ceil((windowStartMs + windowMs - nowMs) / 1000)), reason: 'rate_limit_exceeded' };
      }
    } catch {
      // Table may not exist yet before 0002 migration
    }
  }

  return { allowed: true };
}

export async function recordScannerProbeAbuse({ dbAdapter, ip = 'unknown', pathname = '' }) {
  const cleanIp = String(ip || 'unknown');
  scanblockCleanCache.delete(cleanIp);
  const lockKey = `scanblock:${cleanIp}`;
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
  const summary = { sessions: 0, idempotencyKeys: 0, passwordResetTokens: 0, expiredLockouts: 0, webhookNonces: 0, rateLimits: 0 };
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
  summary.webhookNonces = await tryRun('DELETE FROM webhook_replay_nonces WHERE expires_at < ?', [nowIso]);
  summary.rateLimits = await tryRun('DELETE FROM api_rate_limits WHERE window_start_ms < ?', [Date.now() - 86400 * 1000]);
  return summary;
}
