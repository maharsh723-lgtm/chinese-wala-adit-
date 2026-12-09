// Fail-closed Web Crypto authentication & D1 adapter utilities for Cloudflare Workers

import {
  hashPasswordPbkdf2,
  requireJwtSecret,
  signJwtStrict,
  verifyJwtStrict,
  verifyPasswordWebDetailed
} from './security/cryptoWeb.js';
import { dbAll, dbFirst, dbRun } from './cfHelpers.js';
import { authenticateHttpRequest } from './security/sessionEngine.js';

export function createD1DbAdapter(db) {
  return {
    rawDb: db,
    first: (sql, params = []) => dbFirst(db, sql, params),
    all: (sql, params = []) => dbAll(db, sql, params),
    run: (sql, params = []) => dbRun(db, sql, params)
  };
}

export function getJwtSecret(cfEnv) {
  return requireJwtSecret(cfEnv);
}

export async function hashPasswordWeb(password) {
  return hashPasswordPbkdf2(password, 100000);
}

export async function verifyPasswordWeb(password, storedPassword) {
  const res = await verifyPasswordWebDetailed(password, storedPassword);
  return Boolean(res && res.valid);
}

export async function verifyPasswordWebDetailedCompat(password, storedPassword) {
  return verifyPasswordWebDetailed(password, storedPassword);
}

export async function signJwt(payload, secret, expiresInSeconds = 1800) {
  return signJwtStrict(payload, secret, { expiresInSeconds });
}

export async function verifyJwt(token, secret) {
  return verifyJwtStrict(token, secret);
}

// Fail-closed authentication: NEVER returns a default Owner or trusts query string tokens.
export async function authenticateCfRequest(req, cfEnv, { allowMfaPending = false } = {}) {
  const db = cfEnv && cfEnv.DB;
  if (!db) {
    return { ok: false, status: 500, error: 'Database binding unavailable.' };
  }
  return authenticateHttpRequest({
    req,
    dbAdapter: createD1DbAdapter(db),
    cfEnv,
    allowMfaPending
  });
}
