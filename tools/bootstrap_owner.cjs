#!/usr/bin/env node
/**
 * Safe Initial Owner Account Bootstrap & Administrator Recovery CLI
 * Supports both Local/VPS SQLite and Cloudflare D1.
 * Zero hardcoded credentials: requires explicit operator input or environment variables.
 */

const fs = require('fs');
const path = require('path');
try {
  const _rootEnvPath = path.join(__dirname, '..', '.env');
  const _legacyEnvPath = path.join(__dirname, '..', 'env', '.env');
  require('dotenv').config({ path: fs.existsSync(_rootEnvPath) ? _rootEnvPath : _legacyEnvPath, quiet: true });
} catch {}
const readline = require('readline');
const { execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const cryptoWeb = require('../lib/security/cryptoWeb.js');
const totp = require('../lib/security/totp.js');
const containment = require('../lib/security/containment.js');
const { hashPassword } = require('../src/cryptoHelper.cjs');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[k] = true;
      } else {
        args[k] = next;
        i++;
      }
    }
  }
  return args;
}

function promptQuestion(rl, q, hidden = false) {
  return new Promise((resolve) => {
    if (!hidden || !process.stdin.isTTY) {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      rl.once('close', () => done(''));
      rl.question(q, (ans) => done(ans));
      return;
    }
    process.stdout.write(q);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    let val = '';
    const onData = (buf) => {
      const ch = buf.toString('utf8');
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(val);
      } else if (ch === '\u0003') {
        process.exit(130);
      } else if (ch === '\u007f' || ch === '\b') {
        if (val.length > 0) val = val.slice(0, -1);
      } else {
        val += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

async function main() {
  const args = parseArgs(process.argv);
  const runtime = String(args.runtime || 'sqlite').toLowerCase();
  const mode = args.recover ? 'recover' : 'bootstrap';
  if (!['sqlite', 'd1'].includes(runtime)) {
    console.error('Invalid --runtime. Expected "sqlite" or "d1".');
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ownerId = String(args.id || process.env.BOOTSTRAP_OWNER_ID || (await promptQuestion(rl, 'Owner User ID (e.g. CW_OWNER_01): '))).trim();
    const ownerName = String(args.name || process.env.BOOTSTRAP_OWNER_NAME || (await promptQuestion(rl, 'Owner Full Name: '))).trim();
    const mobile = String(args.mobile || process.env.BOOTSTRAP_OWNER_MOBILE || (await promptQuestion(rl, 'Owner Mobile Number (for audit/profile): '))).trim();
    const password = String(process.env.BOOTSTRAP_OWNER_PASSWORD || (await promptQuestion(rl, 'New Owner Password (min 12 chars, mixed complexity): ', true))).trim();

    if (!ownerId || !/^[A-Za-z0-9._/@-]{3,40}$/.test(ownerId)) {
      throw new Error('Invalid Owner ID format (3-40 alphanumeric/safe chars).');
    }
    if (!ownerName) {
      throw new Error('Owner Name is required.');
    }
    const pwCheck = cryptoWeb.validatePasswordStrength(password, { minLength: 12 });
    if (!pwCheck.ok) {
      throw new Error(pwCheck.error);
    }

    const totpEncKey = process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
    const enableMfa = Boolean(args['enable-mfa'] || process.env.BOOTSTRAP_ENABLE_MFA === '1');
    if (enableMfa && (!totpEncKey || totpEncKey.length < 32)) {
      throw new Error('TOTP_ENCRYPTION_KEY (or >=32-char JWT_SECRET) is required to encrypt Owner MFA secret.');
    }

    // Use WebCrypto PBKDF2-100k when targeting D1 (Workers native compatibility) or Argon2id/PBKDF2 on SQLite
    const passwordHash = runtime === 'd1'
      ? await cryptoWeb.hashPasswordPbkdf2(password, 100000)
      : hashPassword(password);

    const nowIso = new Date().toISOString();
    let totpSecret = null;
    let encryptedTotp = null;
    let otpUri = null;
    let recovery = null;

    if (enableMfa) {
      totpSecret = totp.generateBase32Secret(20);
      encryptedTotp = await totp.encryptTotpSecret(totpSecret, totpEncKey);
      otpUri = totp.buildOtpAuthUri({ accountName: ownerId, issuer: 'Chinese Wala POS', secret: totpSecret });
      recovery = await totp.generateRecoveryCodes(8);
    }

    const migrationPath = path.resolve(__dirname, '../d1/migrations/0001_security_foundation.sql');
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');

    const auditId = `sec-boot-${Date.now()}`;
    const detailsJson = JSON.stringify({ event: mode, ownerId, mfaEnabled: enableMfa });
    const recordHash = await containment.computeAuditChainHash('GENESIS', {
      seq: 1,
      timestamp: nowIso,
      action: mode === 'recover' ? 'OWNER_RECOVERY_ROTATION' : 'OWNER_BOOTSTRAP',
      userId: ownerId,
      result: 'SUCCESS',
      detailsRedacted: detailsJson
    });

    if (runtime === 'sqlite') {
      const dbPath = path.resolve(args.db || path.join(__dirname, '../database.db'));
      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE IF NOT EXISTS employees (
          id TEXT PRIMARY KEY,
          name TEXT,
          role TEXT,
          mobile TEXT,
          shiftStart TEXT,
          roleKey TEXT,
          password TEXT,
          status TEXT,
          store TEXT,
          activePunch TEXT,
          history TEXT,
          salary REAL DEFAULT 0
        )
      `);
      db.exec(migrationSql);
      try { db.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch {}

      const bootRow = db.prepare("SELECT * FROM security_bootstrap_state WHERE id = 'singleton'").get();
      if (mode === 'bootstrap' && bootRow && bootRow.bootstrap_completed === 1) {
        throw new Error('Initial Owner bootstrap has already completed. Use --recover for authorized credential rotation.');
      }

      const existing = db.prepare('SELECT id, roleKey FROM employees WHERE LOWER(TRIM(id)) = LOWER(?)').get(ownerId);
      if (mode === 'bootstrap') {
        const anyOwner = db.prepare("SELECT COUNT(*) AS c FROM employees WHERE LOWER(roleKey) IN ('owner','super_admin') AND password IS NOT NULL AND password != ''").get();
        if (anyOwner && anyOwner.c > 0 && !args['force-initial-lock']) {
          throw new Error('An active Owner account already exists. Use --recover --id <ownerId> to rotate an existing Owner cleanly.');
        }
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        if (existing) {
          db.prepare('UPDATE employees SET name = ?, role = ?, roleKey = ?, store = ?, status = ?, password = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?')
            .run(ownerName, 'Owner', 'owner', 'All', 'Active', passwordHash, existing.id);
        } else {
          db.prepare('INSERT INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 1)')
            .run(ownerId, ownerName, 'Owner', mobile || '0000000000', '09:00', 'owner', passwordHash, 'Active', 'All', '[]');
        }

        if (enableMfa) {
          db.prepare(`
            INSERT INTO mfa_credentials (user_id, totp_secret_enc, mfa_enabled, recovery_codes_hash, enrolled_at, verified_at, updated_at)
            VALUES (?, ?, 1, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
              totp_secret_enc = excluded.totp_secret_enc,
              mfa_enabled = 1,
              recovery_codes_hash = excluded.recovery_codes_hash,
              verified_at = excluded.verified_at,
              updated_at = excluded.updated_at
          `).run(existing ? existing.id : ownerId, encryptedTotp, JSON.stringify(recovery.hashed), nowIso, nowIso, nowIso);
        }

        // Revoke any prior active sessions on owner recovery/bootstrap
        db.prepare('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE user_id = ? AND revoked_at IS NULL')
          .run(nowIso, `cli_${mode}`, existing ? existing.id : ownerId);

        db.prepare(`
          INSERT INTO security_bootstrap_state (id, bootstrap_completed, owner_id, completed_at, completed_by, mfa_enrolled)
          VALUES ('singleton', 1, ?, ?, 'cli', ?)
          ON CONFLICT(id) DO UPDATE SET
            bootstrap_completed = 1,
            owner_id = excluded.owner_id,
            completed_at = excluded.completed_at,
            completed_by = 'cli',
            mfa_enrolled = excluded.mfa_enrolled
        `).run(existing ? existing.id : ownerId, nowIso, enableMfa ? 1 : 0);

        const maxSeqRow = db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM security_audit_logs').get();
        const prevRow = db.prepare('SELECT record_hash FROM security_audit_logs ORDER BY seq DESC LIMIT 1').get();
        const seq = (maxSeqRow ? maxSeqRow.s : 0) + 1;
        const chainedHash = await containment.computeAuditChainHash(prevRow ? prevRow.record_hash : 'GENESIS', {
          seq,
          timestamp: nowIso,
          action: mode === 'recover' ? 'OWNER_RECOVERY_ROTATION' : 'OWNER_BOOTSTRAP',
          userId: existing ? existing.id : ownerId,
          result: 'SUCCESS',
          detailsRedacted: detailsJson
        });

        db.prepare(`
          INSERT INTO security_audit_logs (id, seq, timestamp, request_id, user_id, role_key, branch, action, resource_type, resource_id, result, details_redacted, ip_address, prev_hash, record_hash)
          VALUES (?, ?, ?, ?, ?, 'owner', 'All', ?, 'employee', ?, 'SUCCESS', ?, 'localhost-cli', ?, ?)
        `).run(auditId, seq, nowIso, auditId, existing ? existing.id : ownerId, mode === 'recover' ? 'OWNER_RECOVERY_ROTATION' : 'OWNER_BOOTSTRAP', existing ? existing.id : ownerId, detailsJson, prevRow ? prevRow.record_hash : 'GENESIS', chainedHash);

        db.exec('COMMIT');
        console.log(`SUCCESS [SQLite]: Owner account '${existing ? existing.id : ownerId}' updated/enrolled safely, bootstrap marked completed, sessions rotated, and audit logged.`);
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      } finally {
        db.close();
      }
    } else {
      // Runtime D1: generate safe temporary parameterized SQL script OR run wrangler d1 execute when --apply-local / --apply-remote specified
      const stmts = [
        migrationSql.trim(),
        `INSERT INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary) VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(ownerName)}, 'Owner', ${sqlLiteral(mobile || '0000000000')}, '09:00', 'owner', ${sqlLiteral(passwordHash)}, 'Active', 'All', NULL, '[]', 0) ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = 'Owner', roleKey = 'owner', store = 'All', status = 'Active', password = excluded.password;`,
        enableMfa
          ? `INSERT INTO mfa_credentials (user_id, totp_secret_enc, mfa_enabled, recovery_codes_hash, enrolled_at, verified_at, updated_at) VALUES (${sqlLiteral(ownerId)}, ${sqlLiteral(encryptedTotp)}, 1, ${sqlLiteral(JSON.stringify(recovery.hashed))}, ${sqlLiteral(nowIso)}, ${sqlLiteral(nowIso)}, ${sqlLiteral(nowIso)}) ON CONFLICT(user_id) DO UPDATE SET totp_secret_enc = excluded.totp_secret_enc, mfa_enabled = 1, recovery_codes_hash = excluded.recovery_codes_hash, updated_at = excluded.updated_at;`
          : null,
        `UPDATE sessions SET revoked_at = ${sqlLiteral(nowIso)}, revoke_reason = ${sqlLiteral('cli_' + mode)} WHERE user_id = ${sqlLiteral(ownerId)} AND revoked_at IS NULL;`,
        `INSERT INTO security_bootstrap_state (id, bootstrap_completed, owner_id, completed_at, completed_by, mfa_enrolled) VALUES ('singleton', 1, ${sqlLiteral(ownerId)}, ${sqlLiteral(nowIso)}, 'cli', ${enableMfa ? 1 : 0}) ON CONFLICT(id) DO UPDATE SET bootstrap_completed = 1, owner_id = excluded.owner_id, completed_at = excluded.completed_at, completed_by = 'cli', mfa_enrolled = excluded.mfa_enrolled;`,
        `INSERT INTO security_audit_logs (id, seq, timestamp, request_id, user_id, role_key, branch, action, resource_type, resource_id, result, details_redacted, ip_address, prev_hash, record_hash) VALUES (${sqlLiteral(auditId)}, 1, ${sqlLiteral(nowIso)}, ${sqlLiteral(auditId)}, ${sqlLiteral(ownerId)}, 'owner', 'All', ${sqlLiteral(mode === 'recover' ? 'OWNER_RECOVERY_ROTATION' : 'OWNER_BOOTSTRAP')}, 'employee', ${sqlLiteral(ownerId)}, 'SUCCESS', ${sqlLiteral(detailsJson)}, 'wrangler-cli', 'GENESIS', ${sqlLiteral(recordHash)});`
      ].filter(Boolean);

      if (args['out-sql']) {
        fs.writeFileSync(path.resolve(args['out-sql']), stmts.join('\n\n') + '\n', { mode: 0o600 });
        console.log(`SUCCESS [D1 SQL Generated]: Wrote ${path.resolve(args['out-sql'])} cleanly. Run with wrangler d1 execute and delete the temporary SQL file afterward.`);
      } else if (args['apply-local'] || args['apply-remote']) {
        const tmpFile = path.join(require('os').tmpdir(), `cw_owner_boot_${Date.now()}.sql`);
        fs.writeFileSync(tmpFile, stmts.join('\n\n') + '\n', { mode: 0o600 });
        try {
          const targetFlag = args['apply-remote'] ? '--remote' : '--local';
          execFileSync('npx', ['wrangler', 'd1', 'execute', 'chinese-wala-adit-db', targetFlag, '--file', tmpFile], {
            cwd: path.resolve(__dirname, '..'),
            stdio: 'inherit'
          });
          console.log(`SUCCESS [D1 ${targetFlag}]: Owner account '${ownerId}' enrolled/recovered cleanly.`);
        } finally {
          if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        }
      } else {
        console.log('Dry-run mode for D1. Pass --out-sql <file>, --apply-local, or --apply-remote to execute.');
      }
    }

    if (enableMfa && otpUri && recovery) {
      console.log('\n=== SAVE OWNER MFA RECOVERY DETAILS SECURELY (SHOWN ONCE) ===');
      console.log('Authenticator URI:', otpUri);
      console.log('Single-use Recovery Codes:', recovery.plain.join(', '));
      console.log('================================================================\n');
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('Bootstrap failed:', err.message);
  process.exit(1);
});
