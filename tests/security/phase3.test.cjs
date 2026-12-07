const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATION_PATH = path.join(ROOT, 'd1', 'migrations', '0001_security_foundation.sql');
const MIGRATION_0002_PATH = path.join(ROOT, 'd1', 'migrations', '0002_phase5_hardening.sql');
const D1_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\d1_pre_phase2_20261205.sql';
const SQLITE_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\sqlite_pre_phase2_20261205.db';
const REAL_SQLITE_PATH = path.join(ROOT, 'database.db');

const results = [];
async function record(id, category, desc, fn) {
  try {
    const evidence = await fn();
    results.push({ id, category, desc, status: 'PASS', evidence });
  } catch (err) {
    results.push({ id, category, desc, status: 'FAIL', error: err && err.stack ? err.message : String(err) });
  }
}

// Create faithful Cloudflare D1 adapter backed by isolated node:sqlite DatabaseSync
function createD1Adapter(sqliteDb) {
  class D1Statement {
    constructor(sql, bound = []) {
      this.sql = sql;
      this.bound = bound;
    }
    bind(...params) {
      return new D1Statement(this.sql, params.map(p => (p === undefined ? null : p)));
    }
    async first(col) {
      const row = sqliteDb.prepare(this.sql).get(...this.bound);
      if (!row) return null;
      return col ? row[col] : row;
    }
    async all() {
      const rows = sqliteDb.prepare(this.sql).all(...this.bound);
      return { results: rows, success: true };
    }
    async run() {
      const info = sqliteDb.prepare(this.sql).run(...this.bound);
      return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
    }
  }
  return {
    prepare: (sql) => new D1Statement(sql),
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec(sql) {
      sqliteDb.exec(sql);
      return { count: 1 };
    }
  };
}

// Execute request against handleCloudflareApiRequest
async function invokeCf(handler, cfEnv, { method = 'GET', url, headers = {}, body = null, file = null, rawBody = '' }) {
  const reqHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    reqHeaders[k.toLowerCase()] = v;
  }
  const req = {
    method,
    url,
    headers: reqHeaders,
    body,
    file,
    rawBody: rawBody || (body && typeof body === 'object' ? JSON.stringify(body) : (typeof body === 'string' ? body : ''))
  };
  const resHeaders = {};
  let resStatus = 200;
  let resChunks = [];
  let finished = false;

  const res = {
    set statusCode(code) { resStatus = code; },
    get statusCode() { return resStatus; },
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    getHeader(k) { return resHeaders[String(k).toLowerCase()]; },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        resChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      }
      finished = true;
    }
  };

  await handler(req, res, cfEnv);
  if (!finished) {
    throw new Error(`CF handler did not end response for ${method} ${url}`);
  }
  const buf = Buffer.concat(resChunks);
  const text = buf.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: resStatus, headers: resHeaders, text, json, buffer: buf };
}

async function httpReq(baseUrl, pathname, { method = 'GET', headers = {}, body = undefined, rawMultipart = null } = {}) {
  const fetchHeaders = { ...(headers || {}) };
  let payload = body;
  if (rawMultipart) {
    fetchHeaders['Content-Type'] = `multipart/form-data; boundary=${rawMultipart.boundary}`;
    payload = rawMultipart.buffer;
  } else if (body !== undefined && typeof body === 'object' && !Buffer.isBuffer(body)) {
    if (!fetchHeaders['Content-Type']) fetchHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: fetchHeaders,
    body: payload,
    redirect: 'manual'
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    setCookies: typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
    text,
    json
  };
}

function buildRawMultipart(fieldName, filename, mimeType, contentBuf, extraFields = {}) {
  const boundary = '----Phase3Boundary' + crypto.randomBytes(8).toString('hex');
  const parts = [];
  for (const [k, v] of Object.entries(extraFields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  }
  parts.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  ));
  parts.push(Buffer.isBuffer(contentBuf) ? contentBuf : Buffer.from(contentBuf));
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  return { boundary, buffer: Buffer.concat(parts) };
}

function hmacHex(secret, raw) {
  return crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
}

function buildUnsignedAlgNoneJwt(payloadObj) {
  const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return `${h}.${p}.`;
}

function signCustomJwt(payloadObj, secret) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const s = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}

async function run() {
  const realSnapshotBefore = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersBefore = realSnapshotBefore.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmployeesBefore = realSnapshotBefore.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapshotBefore.close();

  // Ephemeral cryptographic secrets generated strictly for this isolated test process
  const testJwtSecret = crypto.randomBytes(48).toString('hex');
  const testTotpKey = crypto.randomBytes(48).toString('hex');
  const testBootstrapToken = crypto.randomBytes(36).toString('hex');
  const testTgSecret = crypto.randomBytes(24).toString('hex');
  const testSwiggySecret = crypto.randomBytes(24).toString('hex');
  const testZomatoSecret = crypto.randomBytes(24).toString('hex');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-phase3-sec-'));
  const tmpExpressDb = path.join(tmpDir, 'express_isolated.db');
  const tmpBootDb = path.join(tmpDir, 'bootstrap_fresh.db');
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpExpressDb);

  // Prepare Express isolated environment BEFORE requiring server.cjs
  process.env.DB_FILE = tmpExpressDb;
  process.env.JWT_SECRET = testJwtSecret;
  process.env.TOTP_ENCRYPTION_KEY = testTotpKey;
  process.env.OWNER_BOOTSTRAP_TOKEN = testBootstrapToken;
  process.env.TELEGRAM_WEBHOOK_SECRET = testTgSecret;
  process.env.SWIGGY_WEBHOOK_SECRET = testSwiggySecret;
  process.env.ZOMATO_WEBHOOK_SECRET = testZomatoSecret;

  // Set strong test credentials cleanly via random values
  const testPwOwner = 'TestOwner#' + crypto.randomBytes(6).toString('hex') + '1!';
  const testPwBmAdit = 'TestMgrAdit#' + crypto.randomBytes(6).toString('hex') + '2@';
  const testPwBmLp = 'TestMgrLp#' + crypto.randomBytes(6).toString('hex') + '3#';
  const testPwCashier = 'TestCashier#' + crypto.randomBytes(6).toString('hex') + '4$';
  const testPwLegacy = 'LegacyStaff#' + crypto.randomBytes(6).toString('hex') + '5%';

  const cryptoHelper = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));
  const cryptoWeb = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'cryptoWeb.js')).href);
  const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);

  // Set up isolated D1 in-memory DB from D1 SQL backup + migration
  const memD1 = new DatabaseSync(':memory:');
  memD1.exec(fs.readFileSync(D1_BACKUP_PATH, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_PATH, 'utf8'));
  try { memD1.exec(fs.readFileSync(MIGRATION_0002_PATH, 'utf8')); } catch {}
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch {}
  const d1Adapter = createD1Adapter(memD1);

  const cfEnvStrong = {
    DB: d1Adapter,
    JWT_SECRET: testJwtSecret,
    TOTP_ENCRYPTION_KEY: testTotpKey,
    OWNER_BOOTSTRAP_TOKEN: testBootstrapToken,
    TELEGRAM_WEBHOOK_SECRET: testTgSecret,
    SWIGGY_WEBHOOK_SECRET: testSwiggySecret,
    ZOMATO_WEBHOOK_SECRET: testZomatoSecret
  };

  // Boot Express server on ephemeral local port against isolated tmpExpressDb
  const { app, dbReady } = require(path.join(ROOT, 'server.cjs'));
  await dbReady();
  const expressDbHandle = new DatabaseSync(tmpExpressDb);
  // Seed controlled test users (preserving existing 4 real backup rows untouched!)
  async function seedTestAccounts(sqliteConn, isWorkers) {
    const hashFn = isWorkers
      ? (p) => cryptoWeb.hashPasswordPbkdf2(p, 100000)
      : async (p) => cryptoHelper.hashPassword(p);
    // Legacy 1000-iteration format salt:hash (matches original cryptoHelper format)
    const legacySalt = crypto.randomBytes(16).toString('hex');
    const legacyHash = `${legacySalt}:${crypto.pbkdf2Sync(testPwLegacy, legacySalt, 1000, 64, 'sha512').toString('hex')}`;

    const accounts = [
      ['TEST_OWNER_01', 'Test Owner', 'Owner', 'owner', 'All', await hashFn(testPwOwner)],
      ['TEST_BM_ADIT', 'Test Manager ADIT', 'Branch Manager', 'sm', 'ADIT CAMPUS', await hashFn(testPwBmAdit)],
      ['TEST_BM_LP', 'Test Manager LP', 'Branch Manager', 'sm', 'LP SAVANI', await hashFn(testPwBmLp)],
      ['TEST_CASH_01', 'Test Cashier', 'Cashier', 'cashier', 'ADIT CAMPUS', await hashFn(testPwCashier)],
      ['TEST_LEG_01', 'Test Legacy Upgrade', 'Cashier', 'cashier', 'ADIT CAMPUS', legacyHash]
    ];
    for (const [id, name, role, roleKey, store, pwHash] of accounts) {
      sqliteConn.prepare(`
        INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
        VALUES (?, ?, ?, '9000000000', '09:00', ?, ?, 'Active', ?, NULL, '[]', 0, 1)
      `).run(id, name, role, roleKey, pwHash, store);
    }
  }
  await seedTestAccounts(memD1, true);
  await seedTestAccounts(expressDbHandle, false);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Fail-closed missing/weak JWT_SECRET -> 503
    await record('P3-01', 'Fail-Closed Config', 'Missing or weak JWT_SECRET returns 503 on both runtimes (never falls back to Owner)', async () => {
      const cfWeak = { ...cfEnvStrong, JWT_SECRET: 'short' };
      const cfState = await invokeCf(handleCloudflareApiRequest, cfWeak, { method: 'GET', url: '/api/state' });
      assert.strictEqual(cfState.status, 503);

      process.env.JWT_SECRET = 'too-short';
      const exState = await httpReq(baseUrl, '/api/state');
      const exLogin = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_OWNER_01', password: testPwOwner } });
      process.env.JWT_SECRET = testJwtSecret;

      assert.strictEqual(exState.status, 503);
      assert.strictEqual(exLogin.status, 503);
      return 'CF=503, Express=503 without strong JWT_SECRET';
    });

    // 2. Anonymous requests rejected 401 across protected endpoints on both runtimes
    await record('P3-02', 'Mandatory Auth', 'Anonymous requests rejected 401 on protected endpoints across both runtimes', async () => {
      const protectedEndpoints = [
        ['GET', '/api/state'],
        ['GET', '/api/state-version'],
        ['GET', '/api/pl/live-summary'],
        ['GET', '/api/pos/products'],
        ['GET', '/api/pos/orders/pending-verification'],
        ['GET', '/api/training/handbook'],
        ['POST', '/api/pos/orders'],
        ['POST', '/api/pos/orders/clear'],
        ['POST', '/api/pl/clear'],
        ['POST', '/api/employees']
      ];
      for (const [method, endpoint] of protectedEndpoints) {
        const cfRes = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method, url: endpoint, body: {} });
        const exRes = await httpReq(baseUrl, endpoint, { method, body: method === 'POST' ? {} : undefined });
        assert.strictEqual(cfRes.status, 401, `CF ${method} ${endpoint} expected 401, got ${cfRes.status}`);
        assert.strictEqual(exRes.status, 401, `Express ${method} ${endpoint} expected 401, got ${exRes.status}`);
      }
      return `${protectedEndpoints.length} endpoints strictly return 401 when anonymous on CF and Express`;
    });

    // 3. Forged/expired/alg:none/query tokens rejected 401
    await record('P3-03', 'JWT Verification', 'Alg:none, wrong secret, wrong iss/aud, expired, and ?token query params rejected 401', async () => {
      const algNone = buildUnsignedAlgNoneJwt({ id: 'bk2022', roleKey: 'owner', store: 'All' });
      const wrongSig = signCustomJwt({ id: 'bk2022', roleKey: 'owner', iss: 'chinesewala-pos', aud: 'pos-api', exp: Math.floor(Date.now() / 1000) + 600 }, 'wrong-secret-0123456789012345678901234');
      const wrongIss = signCustomJwt({ id: 'bk2022', roleKey: 'owner', iss: 'evil-issuer', aud: 'pos-api', exp: Math.floor(Date.now() / 1000) + 600 }, testJwtSecret);
      const expired = signCustomJwt({ id: 'bk2022', roleKey: 'owner', iss: 'chinesewala-pos', aud: 'pos-api', exp: Math.floor(Date.now() / 1000) - 60 }, testJwtSecret);

      for (const tok of [algNone, wrongSig, wrongIss, expired, 'not.a.jwt']) {
        const cfRes = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/state', headers: { Authorization: `Bearer ${tok}` } });
        const exRes = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${tok}` } });
        assert.strictEqual(cfRes.status, 401);
        assert.strictEqual(exRes.status, 401);
      }

      // Valid token login, then test ?token query parameter rejected without header/cookie
      const exLogin = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_CASH_01', password: testPwCashier } });
      assert.strictEqual(exLogin.status, 200);
      const exQ = await httpReq(baseUrl, `/api/pos/products?token=${encodeURIComponent(exLogin.json.token)}`);
      const cfQ = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: `/api/pos/products?token=${encodeURIComponent(exLogin.json.token)}` });
      assert.strictEqual(exQ.status, 401);
      assert.strictEqual(cfQ.status, 401);
      return 'Alg:none, wrong signature/issuer, expired, malformed, and query.token all rejected 401';
    });

    // Helper: inspect JSON tree strictly for leaked password keys or hash values
    function assertNoLeakedSecrets(node, trail = 'root') {
      if (typeof node === 'string') {
        assert.ok(!node.startsWith('$argon2'), `Argon2 hash leaked at ${trail}`);
        assert.ok(!node.startsWith('pbkdf2_'), `PBKDF2 hash leaked at ${trail}`);
        assert.ok(!/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(node), `Legacy hash leaked at ${trail}`);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach((v, i) => assertNoLeakedSecrets(v, `${trail}[${i}]`));
        return;
      }
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
          assert.notStrictEqual(k.toLowerCase(), 'password', `Password field exposed at ${trail}.${k}`);
          assert.notStrictEqual(k.toLowerCase(), 'totp_secret_enc', `TOTP secret exposed at ${trail}.${k}`);
          assertNoLeakedSecrets(v, `${trail}.${k}`);
        }
      }
    }

    // 5. Legacy password transparent upgrade + password hash zero-exposure + HttpOnly cookies + refresh + logout revocation
    let ownerExToken, ownerCfToken, bmAditExToken, bmAditCfToken, bmLpExToken, bmLpCfToken, cashierExToken, cashierCfToken, resetLpPw;
    let ownerExMfaSecret, ownerCfMfaSecret, bmAditExMfaSecret, bmLpExMfaSecret;

    async function completeExpressLoginWithMfa(id, password, existingSecret = null) {
      const loginPayload = { id, password };
      if (existingSecret) loginPayload.totpCode = await totpMod.generateTotpCode(existingSecret);
      const loginRes = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: loginPayload });
      assert.strictEqual(loginRes.status, 200, `Express login failed for ${id}: ${JSON.stringify(loginRes.json)}`);
      if (loginRes.json && loginRes.json.mfaEnrollmentRequired) {
        const pendingTok = loginRes.json.token;
        const blocked = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${pendingTok}` } });
        assert.strictEqual(blocked.status, 403, 'MFA-pending token must be blocked 403 on /api/state');
        const enr = await httpReq(baseUrl, '/api/auth/mfa/enroll', {
          method: 'POST',
          headers: { Authorization: `Bearer ${pendingTok}` }
        });
        assert.strictEqual(enr.status, 200);
        const secret = enr.json.secretBase32;
        const code = await totpMod.generateTotpCode(secret);
        const ver = await httpReq(baseUrl, '/api/auth/mfa/verify', {
          method: 'POST',
          headers: { Authorization: `Bearer ${pendingTok}` },
          body: { code }
        });
        assert.strictEqual(ver.status, 200);
        return { token: ver.json.token, secret, setCookies: ver.setCookies };
      }
      return { token: loginRes.json.token, secret: existingSecret, setCookies: loginRes.setCookies };
    }

    async function completeCfLoginWithMfa(id, password, existingSecret = null) {
      const loginPayload = { id, password };
      if (existingSecret) loginPayload.totpCode = await totpMod.generateTotpCode(existingSecret);
      const loginRes = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/auth/login', body: loginPayload });
      assert.strictEqual(loginRes.status, 200, `CF login failed for ${id}: ${JSON.stringify(loginRes.json)}`);
      if (loginRes.json && loginRes.json.mfaEnrollmentRequired) {
        const pendingTok = loginRes.json.token;
        const blocked = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/state', headers: { Authorization: `Bearer ${pendingTok}` } });
        assert.strictEqual(blocked.status, 403, 'CF MFA-pending token must be blocked 403 on /api/state');
        const enr = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
          method: 'POST', url: '/api/auth/mfa/enroll',
          headers: { Authorization: `Bearer ${pendingTok}` }
        });
        assert.strictEqual(enr.status, 200);
        const secret = enr.json.secretBase32;
        const code = await totpMod.generateTotpCode(secret);
        const ver = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
          method: 'POST', url: '/api/auth/mfa/verify',
          headers: { Authorization: `Bearer ${pendingTok}` },
          body: { code }
        });
        assert.strictEqual(ver.status, 200);
        return { token: ver.json.token, secret };
      }
      return { token: loginRes.json.token, secret: existingSecret };
    }

    await record('P3-05', 'Auth Lifecycle', 'Login sets HttpOnly cookies, upgrades legacy hashes to universal PBKDF2-SHA512-100k, never leaks passwords, and logout revokes JWT', async () => {
      // Legacy upgrade Express -> universal pbkdf2_sha512$100000$ parity format
      const exLeg = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_LEG_01', password: testPwLegacy } });
      assert.strictEqual(exLeg.status, 200);
      const exRowUpgraded = expressDbHandle.prepare("SELECT password FROM employees WHERE id = 'TEST_LEG_01'").get();
      assert.ok(exRowUpgraded.password.startsWith('pbkdf2_sha512$100000$'), 'Express must upgrade legacy hash to universal pbkdf2_sha512$100000$');
      const exLeg2 = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_LEG_01', password: testPwLegacy } });
      assert.strictEqual(exLeg2.status, 200);

      // Legacy upgrade CF
      const cfLeg = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/auth/login', body: { id: 'TEST_LEG_01', password: testPwLegacy } });
      assert.strictEqual(cfLeg.status, 200);
      const cfRowUpgraded = memD1.prepare("SELECT password FROM employees WHERE id = 'TEST_LEG_01'").get();
      assert.ok(cfRowUpgraded.password.startsWith('pbkdf2_sha512$100000$'), 'CF must upgrade legacy hash to 100k PBKDF2');

      // Login main test roles on both runtimes (completing mandatory Owner/Manager TOTP MFA enrollment)
      const exOwnerAuth = await completeExpressLoginWithMfa('TEST_OWNER_01', testPwOwner);
      const cfOwnerAuth = await completeCfLoginWithMfa('TEST_OWNER_01', testPwOwner);
      ownerExToken = exOwnerAuth.token;
      ownerExMfaSecret = exOwnerAuth.secret;
      ownerCfToken = cfOwnerAuth.token;
      ownerCfMfaSecret = cfOwnerAuth.secret;
      assert.ok(exOwnerAuth.setCookies.some(c => c.includes('cw_access=') && c.includes('HttpOnly')), 'Express login/MFA verify must set HttpOnly cw_access cookie');
      assert.ok(exOwnerAuth.setCookies.some(c => c.includes('cw_refresh=') && c.includes('HttpOnly')), 'Express login/MFA verify must set HttpOnly cw_refresh cookie');

      const exBmAditAuth = await completeExpressLoginWithMfa('TEST_BM_ADIT', testPwBmAdit);
      const cfBmAditAuth = await completeCfLoginWithMfa('TEST_BM_ADIT', testPwBmAdit);
      const exBmLpAuth = await completeExpressLoginWithMfa('TEST_BM_LP', testPwBmLp);
      const cfBmLpAuth = await completeCfLoginWithMfa('TEST_BM_LP', testPwBmLp);
      bmAditExToken = exBmAditAuth.token;
      bmAditExMfaSecret = exBmAditAuth.secret;
      bmAditCfToken = cfBmAditAuth.token;
      bmLpExToken = exBmLpAuth.token;
      bmLpExMfaSecret = exBmLpAuth.secret;
      bmLpCfToken = cfBmLpAuth.token;
      cashierExToken = (await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_CASH_01', password: testPwCashier } })).json.token;
      cashierCfToken = (await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/auth/login', body: { id: 'TEST_CASH_01', password: testPwCashier } })).json.token;

      // Password hash zero-exposure check on /api/state and /api/auth/me
      for (const res of [
        await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${ownerExToken}` } }),
        await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/state', headers: { Authorization: `Bearer ${ownerCfToken}` } }),
        await httpReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${ownerExToken}` } }),
        await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/auth/me', headers: { Authorization: `Bearer ${ownerCfToken}` } })
      ]) {
        assert.strictEqual(res.status, 200);
        assertNoLeakedSecrets(res.json);
      }

      // Logout revocation test on both runtimes
      const exLogout = await httpReq(baseUrl, '/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${exLeg2.json.token}` } });
      assert.strictEqual(exLogout.status, 200);
      const exReplay = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${exLeg2.json.token}` } });
      assert.strictEqual(exReplay.status, 401, 'Revoked JWT must be rejected immediately');

      const cfLogout = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/auth/logout', headers: { Authorization: `Bearer ${cfLeg.json.token}` } });
      assert.strictEqual(cfLogout.status, 200);
      const cfReplay = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/state', headers: { Authorization: `Bearer ${cfLeg.json.token}` } });
      assert.strictEqual(cfReplay.status, 401, 'CF revoked JWT must be rejected immediately');

      return 'Legacy hashes upgraded cleanly, HttpOnly cookies issued, 0 hashes leaked, logout revokes JWTs';
    });

    // 7. Initial Owner Bootstrap & MFA enrollment + permanent disable
    await record('P3-07', 'Bootstrap & MFA', 'Bootstrap CLI & API require token, support TOTP MFA, audit log, and permanently disable after Owner enrollment', async () => {
      // Existing DBs must reject HTTP bootstrap with 403 even with valid token
      const cfDeny = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
        method: 'POST',
        url: '/api/auth/bootstrap',
        headers: { 'x-bootstrap-token': testBootstrapToken },
        body: { id: 'NEW_OWNER', password: testPwOwner }
      });
      const exDeny = await httpReq(baseUrl, '/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'X-Bootstrap-Token': testBootstrapToken },
        body: { id: 'NEW_OWNER', password: testPwOwner }
      });
      assert.strictEqual(cfDeny.status, 403);
      assert.strictEqual(exDeny.status, 403);

      // Fresh empty DB CLI bootstrap test
      const bootPw = 'BootOwner#' + crypto.randomBytes(6).toString('hex') + '9!';
      execFileSync(process.execPath, [
        path.join(ROOT, 'tools', 'bootstrap_owner.cjs'),
        '--runtime', 'sqlite',
        '--db', tmpBootDb,
        '--id', 'CW_BOOT_OWNER',
        '--name', 'Bootstrap Owner',
        '--mobile', '9876543210',
        '--enable-mfa'
      ], {
        env: { ...process.env, BOOTSTRAP_OWNER_PASSWORD: bootPw, TOTP_ENCRYPTION_KEY: testTotpKey },
        stdio: 'pipe'
      });

      const bootDb = new DatabaseSync(tmpBootDb);
      const bootState = bootDb.prepare("SELECT * FROM security_bootstrap_state WHERE id = 'singleton'").get();
      const bootAudit = bootDb.prepare("SELECT * FROM security_audit_logs WHERE action = 'OWNER_BOOTSTRAP'").get();
      const bootMfa = bootDb.prepare("SELECT mfa_enabled FROM mfa_credentials WHERE user_id = 'CW_BOOT_OWNER'").get();
      assert.strictEqual(bootState.bootstrap_completed, 1);
      assert.strictEqual(bootState.mfa_enrolled, 1);
      assert.strictEqual(bootMfa.mfa_enabled, 1);
      assert.ok(bootAudit && bootAudit.record_hash);
      bootDb.close();

      // Second bootstrap run without --recover MUST fail
      let secondFailed = false;
      try {
        execFileSync(process.execPath, [
          path.join(ROOT, 'tools', 'bootstrap_owner.cjs'),
          '--runtime', 'sqlite',
          '--db', tmpBootDb,
          '--id', 'CW_ROGUE_OWNER',
          '--name', 'Rogue'
        ], { env: { ...process.env, BOOTSTRAP_OWNER_PASSWORD: bootPw }, stdio: 'pipe' });
      } catch {
        secondFailed = true;
      }
      assert.strictEqual(secondFailed, true);

      // HTTP MFA enroll + verify flow on Owner
      const enrollRes = await httpReq(baseUrl, '/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerExToken}` }
      });
      assert.strictEqual(enrollRes.status, 200);
      assert.ok(enrollRes.json.secretBase32);
      const totpCode = await totpMod.generateTotpCode(enrollRes.json.secretBase32);
      const verRes = await httpReq(baseUrl, '/api/auth/mfa/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        body: { code: totpCode }
      });
      assert.strictEqual(verRes.status, 200);

      // Second login now requires TOTP MFA and accepts valid code
      const mfaChallenge = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'TEST_OWNER_01', password: testPwOwner } });
      assert.strictEqual(mfaChallenge.status, 401);
      assert.strictEqual(mfaChallenge.json.mfaRequired, true);
      const mfaSuccess = await httpReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { id: 'TEST_OWNER_01', password: testPwOwner, totpCode: await totpMod.generateTotpCode(enrollRes.json.secretBase32) }
      });
      assert.strictEqual(mfaSuccess.status, 200);
      ownerExToken = mfaSuccess.json.token;

      return 'CLI bootstrap creates Owner+MFA+audit lock & blocks replay; HTTP MFA challenge/verify verified';
    });

    // 8. Least-privilege RBAC & Cross-branch isolation on BOTH runtimes
    await record('P3-08', 'RBAC & Branch Isolation', 'Cashier & branch Manager blocked 403 from destructive clears, privilege escalation, and cross-branch IDOR', async () => {
      // Cashier denied privileged operations
      const cashierForbidden = [
        ['POST', '/api/pl/clear', {}],
        ['POST', '/api/pos/orders/clear', {}],
        ['POST', '/api/inventory/clear', {}],
        ['POST', '/api/item-sales/clear', {}],
        ['POST', '/api/recipes/clear-all', {}],
        ['POST', '/api/employees', { id: 'NEW1', name: 'X', roleKey: 'cashier', store: 'ADIT CAMPUS', password: testPwCashier }],
        ['PUT', '/api/employees/TEST_BM_ADIT/reset-password', { newPassword: testPwOwner }],
        ['GET', '/api/export/csv', null]
      ];
      for (const [m, p, b] of cashierForbidden) {
        const cfR = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: m, url: p, headers: { Authorization: `Bearer ${cashierCfToken}` }, body: b });
        const exR = await httpReq(baseUrl, p, { method: m, headers: { Authorization: `Bearer ${cashierExToken}` }, body: b || undefined });
        assert.strictEqual(cfR.status, 403, `CF Cashier ${m} ${p} got ${cfR.status}`);
        assert.strictEqual(exR.status, 403, `Express Cashier ${m} ${p} got ${exR.status}`);
      }

      // ADIT Manager blocked from LP SAVANI & All via header/query/body AND blocked from creating Owner or clearing P&L
      const bmCrossHeaderEx = await httpReq(baseUrl, '/api/state?store=LP%20SAVANI', { headers: { Authorization: `Bearer ${bmAditExToken}`, 'X-Store-Name': 'LP SAVANI' } });
      const bmCrossHeaderCf = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/state?store=LP%20SAVANI', headers: { Authorization: `Bearer ${bmAditCfToken}`, 'x-store-name': 'LP SAVANI' } });
      const bmAllBranchEx = await httpReq(baseUrl, '/api/pl/live-summary?branch=All', { headers: { Authorization: `Bearer ${bmAditExToken}` } });
      const bmClearEx = await httpReq(baseUrl, '/api/pl/clear', { method: 'POST', headers: { Authorization: `Bearer ${bmAditExToken}` }, body: {} });
      const bmClearCf = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/pl/clear', headers: { Authorization: `Bearer ${bmAditCfToken}` }, body: {} });
      const bmEscalateEx = await httpReq(baseUrl, '/api/employees', { method: 'POST', headers: { Authorization: `Bearer ${bmAditExToken}` }, body: { id: 'ESC1', name: 'Esc', roleKey: 'owner', store: 'ADIT CAMPUS', password: testPwOwner } });
      assert.strictEqual(bmCrossHeaderEx.status, 403);
      assert.strictEqual(bmCrossHeaderCf.status, 403);
      assert.strictEqual(bmAllBranchEx.status, 403);
      assert.strictEqual(bmClearEx.status, 403);
      assert.strictEqual(bmClearCf.status, 403);
      assert.strictEqual(bmEscalateEx.status, 403);

      // Reset-password rejects empty password ("") and invalidates existing tokens
      const resetEmpty = await httpReq(baseUrl, '/api/employees/TEST_BM_LP/reset-password', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        body: { newPassword: '' }
      });
      assert.strictEqual(resetEmpty.status, 400);
      resetLpPw = 'NewLpMgr#' + crypto.randomBytes(6).toString('hex') + '7!';
      const resetOk = await httpReq(baseUrl, '/api/employees/TEST_BM_LP/reset-password', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        body: { newPassword: resetLpPw }
      });
      assert.strictEqual(resetOk.status, 200);
      const staleLpAfterReset = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${bmLpExToken}` } });
      assert.strictEqual(staleLpAfterReset.status, 401, 'Old token must be rejected after password reset bumps token_version');

      return 'Cashier & branch Manager RBAC, branch isolation, escalation block, and reset-password token revocation passed';
    });

    // 9. Path Traversal & Magic-Byte File Upload Containment
    await record('P3-09', 'Upload Containment', 'Handbook path traversal and disguised non-PDF/non-image uploads rejected without writing files', async () => {
      const publicRoot = path.join(ROOT, 'public');
      const rogueTarget = path.join(publicRoot, 'evil.pdf');
      if (fs.existsSync(rogueTarget)) fs.unlinkSync(rogueTarget);

      // Direct containment guard verification
      const { resolveContainedFilePath } = require(path.join(ROOT, 'lib', 'security', 'nodePathGuard.cjs'));
      const { validateSafePdfUpload } = require(path.join(ROOT, 'lib', 'security', 'containment.js'));
      const guardRes = resolveContainedFilePath(path.join(publicRoot, 'handbook'), '../../evil.pdf', validateSafePdfUpload, Buffer.from('%PDF-1.4\n...'));
      assert.strictEqual(guardRes.ok, false);

      // Express traversal/malformed PDF payload (returns 400 and writes nothing to disk)
      const travMultipart = buildRawMultipart('file', '..%2F..%2Fevil.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'), { version: '9.9' });
      const exTrav = await httpReq(baseUrl, '/api/training/handbook/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        rawMultipart: travMultipart
      });
      assert.strictEqual(exTrav.status, 400);
      assert.strictEqual(fs.existsSync(rogueTarget), false);

      // Express non-PDF malware spoofed as .pdf
      const exePdfMultipart = buildRawMultipart('file', 'handbook.pdf', 'application/pdf', Buffer.from('MZ<html><script>alert(1)</script></html>'), { version: '9.9' });
      const exBadPdf = await httpReq(baseUrl, '/api/training/handbook/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        rawMultipart: exePdfMultipart
      });
      assert.strictEqual(exBadPdf.status, 400);

      // Cloudflare Workers traversal & spoofed PDF (unsupported upload endpoint cleanly 404/400/403 without disk write)
      const cfTrav = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
        method: 'POST',
        url: '/api/training/handbook/upload',
        headers: { Authorization: `Bearer ${ownerCfToken}` },
        body: { version: '9.9' },
        file: { originalname: '../../evil.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n...') }
      });
      assert.ok([400, 403, 404].includes(cfTrav.status));

      // Express & CF spoofed image upload
      const imgMultipart = buildRawMultipart('image', 'avatar.png', 'image/png', Buffer.from('<html>not an image</html>'));
      const exImg = await httpReq(baseUrl, '/api/pos/products/upload-image', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerExToken}` },
        rawMultipart: imgMultipart
      });
      const cfImg = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
        method: 'POST',
        url: '/api/pos/products/upload-image',
        headers: { Authorization: `Bearer ${ownerCfToken}` },
        body: {},
        file: { originalname: 'avatar.png', mimetype: 'image/png', buffer: Buffer.from('<html>not an image</html>') }
      });
      assert.strictEqual(exImg.status, 400);
      assert.strictEqual(cfImg.status, 400);

      return 'Path traversal & magic-byte spoof uploads rejected cleanly across Express and CF';
    });

    // 10. Webhooks, Static Repo Exposure, Headers & Server-Side Order Integrity + Legitimate POS Workflow
    await record('P3-10', 'Webhooks, Headers & POS Continuity', 'Webhooks require valid HMAC/secret, static repo paths blocked 403, server price integrity enforced, and valid POS flows succeed', async () => {
      // Unauthenticated & invalid webhooks rejected
      for (const ep of ['/api/telegram/webhook', '/api/webhooks/swiggy/order', '/api/webhooks/zomato/order']) {
        const cfUnauth = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: ep, body: { test: 1 } });
        const exUnauth = await httpReq(baseUrl, ep, { method: 'POST', body: { test: 1 } });
        assert.strictEqual(cfUnauth.status, 401);
        assert.strictEqual(exUnauth.status, 401);
      }

      // Valid Telegram & Swiggy webhooks accepted
      const tgOkEx = await httpReq(baseUrl, '/api/telegram/webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': testTgSecret }, body: { update_id: 1 } });
      const tgOkCf = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'POST', url: '/api/telegram/webhook', headers: { 'x-telegram-bot-api-secret-token': testTgSecret }, body: { update_id: 1 } });
      assert.strictEqual(tgOkEx.status, 200);
      assert.strictEqual(tgOkCf.status, 200);

      const swPayload = JSON.stringify({ restaurantId: '1115124', customerName: 'Test Webhook', grandTotal: 150, items: [{ name: 'Veg Noodles', quantity: 1, price: 150 }] });
      const swOkEx = await httpReq(baseUrl, '/api/webhooks/swiggy/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Swiggy-Signature': hmacHex(testSwiggySecret, swPayload),
          'X-Webhook-Timestamp': String(Math.floor(Date.now() / 1000))
        },
        body: swPayload
      });
      assert.strictEqual(swOkEx.status, 200);

      const cfg = await httpReq(baseUrl, '/api/config');
      assert.strictEqual(cfg.status, 200);
      assert.strictEqual(cfg.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(cfg.headers['x-frame-options'], 'DENY');
      assert.strictEqual(cfg.headers['x-robots-tag'], 'noindex, nofollow, noarchive');
      assert.ok(cfg.headers['content-security-policy']);
      assert.ok(!cfg.headers['x-powered-by'], 'x-powered-by must be disabled');

      // Server-side price integrity + valid Cashier POS workflow
      const productsRes = await httpReq(baseUrl, '/api/pos/products', { headers: { Authorization: `Bearer ${cashierExToken}` } });
      assert.strictEqual(productsRes.status, 200);
      const firstProd = productsRes.json[0];
      assert.ok(firstProd && firstProd.price > 10);

      const tamperedOrder = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cashierExToken}` },
        body: {
          id: `ord-test-${Date.now()}`,
          customerId: 'cust-1',
          customerName: 'Walk-in Guest',
          orderType: 'Takeaway',
          subtotal: 0.01,
          tax: 0,
          discount: 0,
          serviceCharge: 0,
          grandTotal: 0.01,
          paymentMethod: 'Cash',
          items: [{ productId: firstProd.id, productName: firstProd.name, quantity: 2, price: 0.01 }]
        }
      });
      assert.strictEqual(tamperedOrder.status, 200);
      assert.strictEqual(tamperedOrder.json.order.grandTotal, Math.round(firstProd.price * 2 * 100) / 100, 'Server must override tampered client price/total using DB catalog price');

      // CF Workers legitimate Cashier order + P&L Owner summary
      const cfProds = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/pos/products', headers: { Authorization: `Bearer ${cashierCfToken}` } });
      assert.strictEqual(cfProds.status, 200);
      const cfPl = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, { method: 'GET', url: '/api/pl/live-summary?branch=ADIT%20CAMPUS', headers: { Authorization: `Bearer ${ownerCfToken}` } });
      assert.strictEqual(cfPl.status, 200);

      // Assert Cashier cannot refund or delete order
      const cashierDel = await httpReq(baseUrl, `/api/pos/orders/${tamperedOrder.json.order.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${cashierExToken}` } });
      const cashierRef = await httpReq(baseUrl, `/api/pos/orders/${tamperedOrder.json.order.id}/refund`, { method: 'POST', headers: { Authorization: `Bearer ${cashierExToken}` }, body: {} });
      assert.strictEqual(cashierDel.status, 403);
      assert.strictEqual(cashierRef.status, 403);

      // Branch isolation on delete/refund (LP Manager cannot delete ADIT order)
      const newLpLogin = await httpReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { id: 'TEST_BM_LP', password: resetLpPw, totpCode: await totpMod.generateTotpCode(bmLpExMfaSecret) }
      });
      assert.strictEqual(newLpLogin.status, 200);
      const lpDelAdit = await httpReq(baseUrl, `/api/pos/orders/${tamperedOrder.json.order.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${newLpLogin.json.token}` }
      });
      assert.strictEqual(lpDelAdit.status, 403, 'LP SAVANI manager must not delete ADIT CAMPUS order');
      // Direct ADIT order delete by Owner succeeds
      const ownerDel = await httpReq(baseUrl, `/api/pos/orders/${tamperedOrder.json.order.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${ownerExToken}` } });
      assert.strictEqual(ownerDel.status, 200);

      // Verify zero foreign webhook calls remain in server.cjs
      const serverSrc = fs.readFileSync(path.join(ROOT, 'server.cjs'), 'utf8');
      assert.strictEqual(/ops\.badikatori\.in/i.test(serverSrc), false);

      return `Webhooks verified, security headers present, tampered 0.01 overridden to ${tamperedOrder.json.order.grandTotal}, POS flows intact`;
    });

    // 4. Hardcoded emergency backdoor passwords completely removed (run after valid logins to avoid triggering IP lockout beforehand)
    await record('P3-04', 'Backdoor Removal', 'Legacy emergency fallback passwords and synthetic alias accounts rejected 401', async () => {
      const cfBadAttempts = [
        ['TEST_OWNER_01', 'bkoperation/89*'],
        ['TEST_OWNER_01', 'ownerpassword'],
        ['TEST_BM_ADIT', 'managerbk/09#'],
        ['TEST_BM_ADIT', 'LPpassword'],
        ['bk2022', 'ownerpassword'],
        ['bk2022', 'admin'],
        ['admin', 'admin'],
        ['owner', 'ownerpassword'],
        ['lp', 'LPpassword']
      ];
      for (let idx = 0; idx < cfBadAttempts.length; idx++) {
        const [id, pw] = cfBadAttempts[idx];
        const cfRes = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
          method: 'POST',
          url: '/api/auth/login',
          headers: { 'cf-connecting-ip': `198.51.100.${idx + 1}` },
          body: { id, password: pw }
        });
        assert.strictEqual(cfRes.status, 401, `CF should reject emergency backdoor (${id})`);
      }
      const exBadAttempts = [
        ['TEST_OWNER_01', 'admin'],
        ['TEST_OWNER_01', '1234'],
        ['TEST_BM_ADIT', 'password123'],
        ['admin', 'bkoperation/89*']
      ];
      for (const [id, pw] of exBadAttempts) {
        const exRes = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id, password: pw } });
        assert.strictEqual(exRes.status, 401, `Express should reject emergency backdoor (${id})`);
      }
      // Static sensitive repo path exposure blocking (tested after valid/401 login assertions since 5+ probes also engage scanblock WAF)
      for (const sensPath of ['/env/.env', '/database.db', '/server.cjs', '/deploy_vps.cjs', '/.git/config', '/handbook/manual.pdf']) {
        const st = await httpReq(baseUrl, sensPath);
        assert.strictEqual(st.status, 403, `Expected 403 on ${sensPath}, got ${st.status}`);
      }
      return `${cfBadAttempts.length} CF and ${exBadAttempts.length} Express emergency/alias backdoors rejected 401 + 6 sensitive repo paths 403`;
    });

    // 6. Brute-force lockout on both Cloudflare D1 and Express SQLite
    await record('P3-06', 'Brute-Force Lockout', 'Repeated bad login attempts trigger 429 lockout on both runtimes', async () => {
      for (let i = 0; i < 6; i++) {
        await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
          method: 'POST',
          url: '/api/auth/login',
          headers: { 'cf-connecting-ip': '203.0.113.77' },
          body: { id: 'TEST_CASH_01', password: 'WrongPassword!123' }
        });
      }
      const cfLocked = await invokeCf(handleCloudflareApiRequest, cfEnvStrong, {
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'cf-connecting-ip': '203.0.113.77' },
        body: { id: 'TEST_CASH_01', password: testPwCashier }
      });
      assert.strictEqual(cfLocked.status, 429);

      for (let i = 0; i < 6; i++) {
        await httpReq(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { id: 'TEST_CASH_01', password: 'WrongPassword!123' }
        });
      }
      const exLocked = await httpReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { id: 'TEST_CASH_01', password: testPwCashier }
      });
      assert.strictEqual(exLocked.status, 429);
      return 'Triggered 429 account/IP lockout on both Cloudflare (203.0.113.77) and Express (127.0.0.1)';
    });
  } finally {
    server.close();
    expressDbHandle.close();
    memD1.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  // Final check: confirm live repo database.db row counts are completely untouched
  const realSnapshotAfter = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersAfter = realSnapshotAfter.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmployeesAfter = realSnapshotAfter.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapshotAfter.close();

  await record('P3-11', 'DB Preservation', 'Real local database.db remained completely untouched during security test run', async () => {
    assert.strictEqual(realOrdersAfter, realOrdersBefore);
    assert.strictEqual(realEmployeesAfter, realEmployeesBefore);
    return `pos_orders=${realOrdersAfter}, employees=${realEmployeesAfter} unchanged`;
  });

  const summary = {
    total: results.length,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length
  };
  console.log(JSON.stringify({ summary, results }, null, 2));
  if (summary.failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test harness error:', err);
  process.exit(1);
});
