#!/usr/bin/env node
// Enterprise AES-256-GCM Encrypted Database Backup, Verification & Restore Tooling
// Uses SQLite VACUUM INTO for WAL-safe atomic snapshots + zlib compression + scrypt + AES-256-GCM.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
try {
  const _rootEnvPath = path.join(__dirname, '..', '.env');
  const _legacyEnvPath = path.join(__dirname, '..', 'env', '.env');
  require('dotenv').config({ path: fs.existsSync(_rootEnvPath) ? _rootEnvPath : _legacyEnvPath, quiet: true });
} catch {}
const zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');

const MAGIC = Buffer.from('CWBKUP01', 'ascii'); // 8 bytes
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;

function deriveKey(passphrase, salt) {
  const clean = String(passphrase || '').trim();
  if (clean.length < 20) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be at least 20 characters long (never hardcode keys).');
  }
  return crypto.scryptSync(clean, salt, 32, { N: 16384, r: 8, p: 1 });
}

function createEncryptedBackup({ sourceDbPath, outFilePath, passphrase }) {
  if (!sourceDbPath || !fs.existsSync(sourceDbPath)) {
    throw new Error(`Source database not found: ${sourceDbPath}`);
  }
  const tmpSnap = path.join(
    os.tmpdir(),
    `cw-snap-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`
  );
  try {
    const srcDb = new DatabaseSync(sourceDbPath, { readonly: true });
    try {
      const escapedSnap = tmpSnap.replace(/'/g, "''");
      srcDb.exec(`VACUUM INTO '${escapedSnap}'`);
    } finally {
      srcDb.close();
    }

    const rawBytes = fs.readFileSync(tmpSnap);
    if (rawBytes.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
      throw new Error('Snapshot validation failed: unexpected SQLite header.');
    }
    const sha256Plain = crypto.createHash('sha256').update(rawBytes).digest('hex');
    const compressed = zlib.gzipSync(rawBytes, { level: 9 });

    const salt = crypto.randomBytes(SALT_LEN);
    const iv = crypto.randomBytes(IV_LEN);
    const key = deriveKey(passphrase, salt);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(MAGIC);
    const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const envelope = Buffer.concat([MAGIC, salt, iv, authTag, encrypted]);
    fs.mkdirSync(path.dirname(outFilePath), { recursive: true });
    fs.writeFileSync(outFilePath, envelope, { mode: 0o600 });

    return {
      ok: true,
      outFilePath,
      plaintextBytes: rawBytes.length,
      encryptedBytes: envelope.length,
      sha256Plain
    };
  } finally {
    if (fs.existsSync(tmpSnap)) {
      try { fs.unlinkSync(tmpSnap); } catch {}
    }
  }
}

function restoreEncryptedBackup({ archivePath, outDbPath, passphrase }) {
  if (!archivePath || !fs.existsSync(archivePath)) {
    throw new Error(`Encrypted backup archive not found: ${archivePath}`);
  }
  const buf = fs.readFileSync(archivePath);
  if (buf.length <= HEADER_LEN) {
    throw new Error('Encrypted backup file is truncated or corrupt.');
  }
  const magic = buf.subarray(0, MAGIC.length);
  if (!magic.equals(MAGIC)) {
    throw new Error('Invalid backup magic header.');
  }
  let offset = MAGIC.length;
  const salt = buf.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = buf.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const authTag = buf.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = buf.subarray(offset);

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(authTag);

  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const rawDb = zlib.gunzipSync(compressed);
  if (rawDb.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
    throw new Error('Restored payload is not a valid SQLite database.');
  }
  const sha256Restored = crypto.createHash('sha256').update(rawDb).digest('hex');

  fs.mkdirSync(path.dirname(outDbPath), { recursive: true });
  const stagingPath = `${outDbPath}.staging-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(stagingPath, rawDb, { mode: 0o600 });

  let integrityStatus = 'failed';
  const checkDb = new DatabaseSync(stagingPath, { readonly: true });
  try {
    const row = checkDb.prepare('PRAGMA integrity_check').get();
    integrityStatus = row && row.integrity_check ? String(row.integrity_check) : 'unknown';
  } finally {
    checkDb.close();
  }
  if (integrityStatus.toLowerCase() !== 'ok') {
    fs.unlinkSync(stagingPath);
    throw new Error(`Restored DB integrity check failed: ${integrityStatus}`);
  }

  fs.renameSync(stagingPath, outDbPath);
  return {
    ok: true,
    outDbPath,
    restoredBytes: rawDb.length,
    sha256Restored,
    integrity: integrityStatus
  };
}

async function runRetentionPrune(dbPath) {
  const { purgeExpiredSecurityRecords } = require('../lib/security/sessionEngine.js');
  const conn = new DatabaseSync(dbPath);
  try {
    const adapter = {
      first: async (sql, params = []) => conn.prepare(sql).get(...params) || null,
      all: async (sql, params = []) => conn.prepare(sql).all(...params),
      run: async (sql, params = []) => conn.prepare(sql).run(...params)
    };
    return await purgeExpiredSecurityRecords(adapter);
  } finally {
    conn.close();
  }
}

async function main() {
  const cmd = process.argv[2];
  const passphrase = process.env.BACKUP_ENCRYPTION_KEY || '';
  if (cmd === 'backup') {
    const src = process.argv[3] || path.resolve(process.cwd(), 'database.db');
    const out = process.argv[4] || path.resolve(process.cwd(), 'encrypted_backups', `cw-backup-${Date.now()}.db.enc`);
    const res = createEncryptedBackup({ sourceDbPath: src, outFilePath: out, passphrase });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'restore') {
    const arch = process.argv[3];
    const dest = process.argv[4];
    if (!arch || !dest) {
      throw new Error('Usage: node tools/encrypted_backup.cjs restore <archive.db.enc> <dest.db>');
    }
    const res = restoreEncryptedBackup({ archivePath: arch, outDbPath: dest, passphrase });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  if (cmd === 'prune') {
    const dbPath = process.argv[3] || path.resolve(process.cwd(), 'database.db');
    const summary = await runRetentionPrune(dbPath);
    console.log(JSON.stringify({ ok: true, pruned: summary }, null, 2));
    return;
  }
  console.log('Usage: node tools/encrypted_backup.cjs <backup|restore|prune> [args...]');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[Encrypted Backup Error]', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  createEncryptedBackup,
  restoreEncryptedBackup,
  runRetentionPrune
};
