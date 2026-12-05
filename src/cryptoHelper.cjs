// cryptoHelper.cjs - Password hashing using Node 24 native Argon2id + PBKDF2-SHA512 compatibility
// Zero plaintext password fallback allowed. Constant-time comparisons only.

const crypto = require('crypto');

const ARGON2_OPTS = {
  parallelism: 1,
  tagLength: 32,
  memory: 19456,
  passes: 2
};

function timingSafeHexOrStrEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  const padA = Buffer.alloc(maxLen);
  const padB = Buffer.alloc(maxLen);
  bufA.copy(padA);
  bufB.copy(padB);
  return crypto.timingSafeEqual(padA, padB) && bufA.length === bufB.length;
}

/**
 * Generates an Argon2id PHC hash string (or PBKDF2-100k fallback if Argon2 unavailable).
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
  if (!password || typeof password !== 'string') {
    throw new Error('Cannot hash empty password');
  }
  if (typeof crypto.argon2Sync === 'function') {
    const nonce = crypto.randomBytes(16);
    const derived = crypto.argon2Sync('argon2id', {
      message: password,
      nonce,
      ...ARGON2_OPTS
    });
    const saltB64 = nonce.toString('base64').replace(/=+$/, '');
    const hashB64 = derived.toString('base64').replace(/=+$/, '');
    return `$argon2id$v=19$m=${ARGON2_OPTS.memory},t=${ARGON2_OPTS.passes},p=${ARGON2_OPTS.parallelism}$${saltB64}$${hashB64}`;
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return `pbkdf2_sha512$100000$${salt}$${hash}`;
}

function verifyPasswordDetailed(password, storedPassword) {
  if (!password || typeof password !== 'string' || !storedPassword || typeof storedPassword !== 'string') {
    return { valid: false, needsUpgrade: false };
  }
  const str = storedPassword.trim();
  if (!str) return { valid: false, needsUpgrade: false };

  // 1. Argon2id PHC format
  if (str.startsWith('$argon2id$') && typeof crypto.argon2Sync === 'function') {
    const parts = str.split('$');
    // ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
    if (parts.length !== 6) return { valid: false, needsUpgrade: false };
    const paramMap = Object.fromEntries(parts[3].split(',').map((kv) => kv.split('=')));
    const memory = parseInt(paramMap.m, 10);
    const passes = parseInt(paramMap.t, 10);
    const parallelism = parseInt(paramMap.p, 10);
    const nonce = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (!memory || !passes || !parallelism || !nonce.length || !expected.length) {
      return { valid: false, needsUpgrade: false };
    }
    try {
      const derived = crypto.argon2Sync('argon2id', {
        message: password,
        nonce,
        parallelism,
        tagLength: expected.length,
        memory,
        passes
      });
      const valid = crypto.timingSafeEqual(derived, expected);
      return { valid, needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }

  // 2. Shared WebCrypto/Node format: pbkdf2_sha512$<iters>$<salt>$<hash>
  if (str.startsWith('pbkdf2_sha512$')) {
    const parts = str.split('$');
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iters = parseInt(parts[1], 10);
    const salt = parts[2];
    const expected = parts[3];
    if (!Number.isFinite(iters) || iters < 1000 || !salt || !expected) {
      return { valid: false, needsUpgrade: false };
    }
    const derived = crypto.pbkdf2Sync(password, salt, iters, 64, 'sha512').toString('hex');
    const valid = timingSafeHexOrStrEqual(derived, expected);
    return { valid, needsUpgrade: valid && iters < 100000 };
  }

  // 3. Legacy PBKDF2-SHA512 1000-iter format (<salt>:<hash>) for seamless non-destructive login upgrade
  if (str.includes(':') && !str.startsWith('$')) {
    const idx = str.indexOf(':');
    const salt = str.slice(0, idx);
    const originalHash = str.slice(idx + 1);
    if (!salt || !originalHash || salt.length < 16 || originalHash.length !== 128) {
      return { valid: false, needsUpgrade: false };
    }
    const checkHash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
    const valid = timingSafeHexOrStrEqual(checkHash, originalHash);
    return { valid, needsUpgrade: valid };
  }

  // Plaintext passwords are never accepted
  return { valid: false, needsUpgrade: false };
}

function verifyPassword(password, storedPassword) {
  return verifyPasswordDetailed(password, storedPassword).valid;
}

module.exports = {
  hashPassword,
  verifyPassword,
  verifyPasswordDetailed
};
