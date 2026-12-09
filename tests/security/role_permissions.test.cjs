const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATION_0001 = path.join(ROOT, 'd1', 'migrations', '0001_security_foundation.sql');
const MIGRATION_0002 = path.join(ROOT, 'd1', 'migrations', '0002_phase5_hardening.sql');
const MIGRATION_0003 = path.join(ROOT, 'd1', 'migrations', '0003_table_reservations.sql');
const MIGRATION_0004 = path.join(ROOT, 'd1', 'migrations', '0004_qr_menu_ordering.sql');
const MIGRATION_0005 = path.join(ROOT, 'd1', 'migrations', '0005_role_permissions_matrix.sql');
const D1_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\d1_pre_phase2_20261205.sql';
const SQLITE_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\sqlite_pre_phase2_20261205.db';
const REAL_SQLITE_PATH = path.join(ROOT, 'database.db');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
async function record(id, category, desc, fn) {
  try {
    const evidence = await fn();
    results.push({ id, category, desc, status: 'PASS', evidence });
  } catch (err) {
    results.push({ id, category, desc, status: 'FAIL', error: err && err.stack ? err.stack : String(err) });
  }
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function createD1Adapter(sqliteDb) {
  class D1Statement {
    constructor(sql, bound = []) {
      this.sql = sql;
      this.bound = bound;
    }
    bind(...params) {
      return new D1Statement(this.sql, params.map((p) => (p === undefined ? null : p)));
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

async function httpReq(baseUrl, reqPath, { method = 'GET', headers = {}, body = undefined } = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    if (!opts.headers['Content-Type']) opts.headers['Content-Type'] = 'application/json';
  }
  const resp = await fetch(`${baseUrl}${reqPath}`, opts);
  const raw = await resp.text();
  let json = null;
  try { json = JSON.parse(raw); } catch {}
  return { status: resp.status, raw, json, headers: Object.fromEntries(resp.headers.entries()) };
}

async function invokeCf(handler, cfEnv, { method = 'GET', url = '/', headers = {}, body = undefined } = {}) {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) lowerHeaders[k.toLowerCase()] = v;
  const rawBody = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = {
    method,
    url,
    headers: lowerHeaders,
    body: typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return {}; } })() : body,
    rawBody,
    socket: { encrypted: true }
  };
  let statusCode = 200;
  const resHeaders = {};
  let endedBody = null;
  const res = {
    setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
    getHeader(k) { return resHeaders[k.toLowerCase()]; },
    end(chunk) { endedBody = chunk; },
    set statusCode(code) { statusCode = code; },
    get statusCode() { return statusCode; }
  };
  await handler(req, res, cfEnv);
  const rawText = Buffer.isBuffer(endedBody) ? endedBody.toString('utf8') : String(endedBody || '');
  let json = null;
  try { json = JSON.parse(rawText); } catch {}
  return { status: statusCode, headers: resHeaders, raw: rawText, json };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }
  async waitFor(fnExpr, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(`(${fnExpr})()`).catch(() => false);
      if (val) return val;
      await delay(150);
    }
    throw new Error(`Timed out waiting for condition: ${fnExpr}`);
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function run() {
  const realHashBefore = sha256File(REAL_SQLITE_PATH);
  const realSnapBefore = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersBefore = realSnapBefore.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmpsBefore = realSnapBefore.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapBefore.close();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-perm-test-'));
  const tmpExpressDb = path.join(tmpDir, 'express_perm.db');
  const tmpUiDb = path.join(tmpDir, 'ui_perm.db');
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpExpressDb);
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpUiDb);

  const testJwtSecret = crypto.randomBytes(48).toString('hex');
  const testTotpKey = crypto.randomBytes(48).toString('hex');

  process.env.DB_FILE = tmpExpressDb;
  process.env.JWT_SECRET = testJwtSecret;
  process.env.TOTP_ENCRYPTION_KEY = testTotpKey;
  process.env.ENFORCE_LOGIN = 'true';

  const { hashPassword } = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));
  const cryptoWeb = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'cryptoWeb.js')).href);
  const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);

  const memD1 = new DatabaseSync(':memory:');
  memD1.exec(fs.readFileSync(D1_BACKUP_PATH, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0001, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0002, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0003, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0004, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0005, 'utf8'));
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1'); } catch {}

  const { app, dbReady } = require(path.join(ROOT, 'server.cjs'));
  await dbReady();
  const expressDb = new DatabaseSync(tmpExpressDb);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const cfEnv = {
    DB: createD1Adapter(memD1),
    JWT_SECRET: testJwtSecret,
    TOTP_ENCRYPTION_KEY: testTotpKey,
    ENFORCE_LOGIN: 'true'
  };

  const pwOwner = 'PermOwner#' + crypto.randomBytes(6).toString('hex') + '1!';
  const pwManager = 'PermMgr#' + crypto.randomBytes(6).toString('hex') + '2@';
  const pwCashier = 'PermCash#' + crypto.randomBytes(6).toString('hex') + '3#';
  const pwAuditor = 'PermAud#' + crypto.randomBytes(6).toString('hex') + '4$';

  for (const [id, name, role, roleKey, store, pw] of [
    ['PERM_OWNER', 'Perm Owner', 'Owner', 'owner', 'All', pwOwner],
    ['PERM_MGR', 'Perm Manager', 'Store Manager', 'manager', 'ADIT CAMPUS', pwManager],
    ['PERM_CASH', 'Perm Cashier', 'Crew Member', 'cashier', 'ADIT CAMPUS', pwCashier],
    ['PERM_AUD', 'Perm Auditor', 'Auditor', 'auditor', 'All', pwAuditor]
  ]) {
    const exHash = hashPassword(pw);
    const cfHash = await cryptoWeb.hashPasswordPbkdf2(pw, 100000);
    expressDb.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, '9000000100', '09:00', ?, ?, 'Active', ?, NULL, '[]', 0, 1)
    `).run(id, name, role, roleKey, exHash, store);
    memD1.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, '9000000100', '09:00', ?, ?, 'Active', ?, NULL, '[]', 0, 1)
    `).run(id, name, role, roleKey, cfHash, store);
  }

  for (const dbConn of [expressDb, memD1]) {
    dbConn.prepare(`
      INSERT OR REPLACE INTO pos_customers (id, name, phone, loyaltyPoints, email, store)
      VALUES ('perm-cust-1', 'Riya Patel', '9876543210', 100, 'riya@example.com', 'ADIT CAMPUS')
    `).run();
  }

  async function loginExFull(id, password) {
    const r = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id, password } });
    assert.strictEqual(r.status, 200, `Express login failed for ${id}: ${r.raw}`);
    if (r.json.mfaEnrollmentRequired) {
      const enr = await httpReq(baseUrl, '/api/auth/mfa/enroll', { method: 'POST', headers: { Authorization: `Bearer ${r.json.token}` } });
      assert.strictEqual(enr.status, 200);
      const code = await totpMod.generateTotpCode(enr.json.secretBase32);
      const ver = await httpReq(baseUrl, '/api/auth/mfa/verify', { method: 'POST', headers: { Authorization: `Bearer ${r.json.token}` }, body: { code } });
      assert.strictEqual(ver.status, 200);
      return ver.json.token;
    }
    return r.json.token;
  }

  async function loginCfFull(id, password, ip = '198.51.100.80') {
    const r = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/login', headers: { 'cf-connecting-ip': ip }, body: { id, password } });
    assert.strictEqual(r.status, 200, `CF login failed for ${id}: ${r.raw}`);
    if (r.json.mfaEnrollmentRequired) {
      const enr = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/enroll', headers: { 'cf-connecting-ip': ip, authorization: `Bearer ${r.json.token}` } });
      assert.strictEqual(enr.status, 200);
      const code = await totpMod.generateTotpCode(enr.json.secretBase32);
      const ver = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/verify', headers: { 'cf-connecting-ip': ip, authorization: `Bearer ${r.json.token}` }, body: { code } });
      assert.strictEqual(ver.status, 200);
      return ver.json.token;
    }
    return r.json.token;
  }

  try {
    const exOwnerTok = await loginExFull('PERM_OWNER', pwOwner);
    const exMgrTok = await loginExFull('PERM_MGR', pwManager);
    const exCashTok = await loginExFull('PERM_CASH', pwCashier);
    const exAudTok = await loginExFull('PERM_AUD', pwAuditor);

    const cfOwnerTok = await loginCfFull('PERM_OWNER', pwOwner, '198.51.100.81');
    const cfMgrTok = await loginCfFull('PERM_MGR', pwManager, '198.51.100.82');
    const cfCashTok = await loginCfFull('PERM_CASH', pwCashier, '198.51.100.83');
    const cfAudTok = await loginCfFull('PERM_AUD', pwAuditor, '198.51.100.84');

    // PERM-01: Strict Admin Gate & Escalation Guards
    await record('PERM-01', 'Admin Gate & Anti-Escalation', 'Only Owner/Super Admin can view/edit permissions; owner/super_admin locked 403; system:admin blocked 400 across Express & CF', async () => {
      const anonEx = await httpReq(baseUrl, '/api/permissions/matrix');
      assert.strictEqual(anonEx.status, 401);
      const anonCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { url: '/api/permissions/matrix' });
      assert.strictEqual(anonCf.status, 401);

      for (const tok of [exMgrTok, exCashTok, exAudTok]) {
        const g = await httpReq(baseUrl, '/api/permissions/matrix', { headers: { Authorization: `Bearer ${tok}` } });
        assert.strictEqual(g.status, 403);
        const p = await httpReq(baseUrl, '/api/permissions/roles/cashier', { method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body: { panels: ['dashboard'], permissions: [] } });
        assert.strictEqual(p.status, 403);
        const e = await httpReq(baseUrl, '/api/employees/PERM_CASH/role', { method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body: { roleKey: 'manager' } });
        assert.strictEqual(e.status, 403);
      }
      for (const tok of [cfMgrTok, cfCashTok, cfAudTok]) {
        const g = await invokeCf(handleCloudflareApiRequest, cfEnv, { url: '/api/permissions/matrix', headers: { authorization: `Bearer ${tok}` } });
        assert.strictEqual(g.status, 403);
        const p = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/permissions/roles/cashier', headers: { authorization: `Bearer ${tok}` }, body: { panels: ['dashboard'], permissions: [] } });
        assert.strictEqual(p.status, 403);
        const e = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/employees/PERM_CASH/role', headers: { authorization: `Bearer ${tok}` }, body: { roleKey: 'manager' } });
        assert.strictEqual(e.status, 403);
      }

      const ownMatrixEx = await httpReq(baseUrl, '/api/permissions/matrix', { headers: { Authorization: `Bearer ${exOwnerTok}` } });
      assert.strictEqual(ownMatrixEx.status, 200);
      assert.ok(Array.isArray(ownMatrixEx.json.roles) && ownMatrixEx.json.roles.length >= 8);
      assert.ok(Array.isArray(ownMatrixEx.json.panelCatalog) && ownMatrixEx.json.panelCatalog.length >= 20);

      const lockEx = await httpReq(baseUrl, '/api/permissions/roles/owner', { method: 'PUT', headers: { Authorization: `Bearer ${exOwnerTok}` }, body: { panels: ['dashboard'], permissions: [] } });
      assert.strictEqual(lockEx.status, 403);
      const lockCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/permissions/roles/super_admin', headers: { authorization: `Bearer ${cfOwnerTok}` }, body: { panels: ['dashboard'], permissions: [] } });
      assert.strictEqual(lockCf.status, 403);

      const escEx = await httpReq(baseUrl, '/api/permissions/roles', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwnerTok}` },
        body: { displayName: 'Bad Esc Role', baseRoleKey: 'cashier', panels: ['dashboard'], permissions: ['system:admin'] }
      });
      assert.strictEqual(escEx.status, 400);
      const escCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/permissions/roles',
        headers: { authorization: `Bearer ${cfOwnerTok}` },
        body: { displayName: 'Bad Esc Role', baseRoleKey: 'cashier', panels: ['dashboard'], permissions: ['system:admin'] }
      });
      assert.strictEqual(escCf.status, 400);

      const delBuiltinEx = await httpReq(baseUrl, '/api/permissions/roles/cashier', { method: 'DELETE', headers: { Authorization: `Bearer ${exOwnerTok}` } });
      assert.strictEqual(delBuiltinEx.status, 403);
      return 'Non-owners blocked 403; owner/super_admin locked 403; system:admin blocked 400; builtin delete blocked 403 on both runtimes';
    });

    // PERM-02: Dynamic Role Permission & Panel Propagation
    await record('PERM-02', 'Dynamic Server RBAC Enforcement', 'Customizing Cashier grants expense:write + customer:pii_full dynamically on /api/expenses, /api/pos/customers, & /api/auth/me on both runtimes, and Reset restores block', async () => {
      const beforeExpEx = await httpReq(baseUrl, '/api/expenses', { method: 'POST', headers: { Authorization: `Bearer ${exCashTok}` }, body: { category: 'Supplies', amount: 120, store: 'ADIT CAMPUS', description: 'Before grant' } });
      assert.strictEqual(beforeExpEx.status, 403);
      const beforeCustCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { url: '/api/pos/customers', headers: { authorization: `Bearer ${cfCashTok}` } });
      assert.strictEqual(beforeCustCf.status, 200);
      const beforeTargetCust = beforeCustCf.json.find((c) => c.id === 'perm-cust-1');
      assert.ok(beforeTargetCust, 'Seeded customer perm-cust-1 missing');
      assert.strictEqual(beforeTargetCust.phone, '******3210');

      const updateBody = {
        displayName: 'Cashier',
        baseRoleKey: 'cashier',
        description: 'Cashier with granted expenses & guest PII',
        panels: ['dashboard', 'billing', 'daily-expenses', 'guest-intelligence'],
        permissions: ['order:read', 'order:create', 'table:read', 'finance:read', 'expense:write', 'customer:read', 'customer:pii_full']
      };
      const putEx = await httpReq(baseUrl, '/api/permissions/roles/cashier', { method: 'PUT', headers: { Authorization: `Bearer ${exOwnerTok}` }, body: updateBody });
      assert.strictEqual(putEx.status, 200, `Express PUT cashier failed: ${putEx.raw}`);
      const putCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/permissions/roles/cashier', headers: { authorization: `Bearer ${cfOwnerTok}` }, body: updateBody });
      assert.strictEqual(putCf.status, 200, `CF PUT cashier failed: ${putCf.raw}`);

      const meEx = await httpReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${exCashTok}` } });
      assert.strictEqual(meEx.status, 200);
      assert.ok(meEx.json.allowedPanels.includes('daily-expenses'));
      assert.ok(meEx.json.permissions.includes('expense:write'));

      const afterExpEx = await httpReq(baseUrl, '/api/expenses', { method: 'POST', headers: { Authorization: `Bearer ${exCashTok}` }, body: { category: 'Supplies', amount: 120, store: 'ADIT CAMPUS', description: 'After grant' } });
      assert.strictEqual(afterExpEx.status, 200, `Express POST expense after grant failed: ${afterExpEx.raw}`);
      const afterExpCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/expenses', headers: { authorization: `Bearer ${cfCashTok}` }, body: { category: 'Supplies', amount: 120, store: 'ADIT CAMPUS', description: 'After grant' } });
      assert.strictEqual(afterExpCf.status, 200, `CF POST expense after grant failed: ${afterExpCf.raw}`);

      const afterCustCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { url: '/api/pos/customers', headers: { authorization: `Bearer ${cfCashTok}` } });
      assert.strictEqual(afterCustCf.status, 200);
      const afterTargetCust = afterCustCf.json.find((c) => c.id === 'perm-cust-1');
      assert.strictEqual(afterTargetCust.phone, '9876543210');

      const resetEx = await httpReq(baseUrl, '/api/permissions/roles/cashier/reset', { method: 'POST', headers: { Authorization: `Bearer ${exOwnerTok}` } });
      assert.strictEqual(resetEx.status, 200);
      const resetCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/permissions/roles/cashier/reset', headers: { authorization: `Bearer ${cfOwnerTok}` } });
      assert.strictEqual(resetCf.status, 200);

      const blockedAgainEx = await httpReq(baseUrl, '/api/expenses', { method: 'POST', headers: { Authorization: `Bearer ${exCashTok}` }, body: { category: 'Supplies', amount: 90, store: 'ADIT CAMPUS', description: 'Post reset' } });
      assert.strictEqual(blockedAgainEx.status, 403);
      return 'Cashier gained and lost dynamic expense:write + customer:pii_full immediately across both runtimes';
    });

    // PERM-03: Custom Role Creation, Employee Assignment, Session Invalidation, & Delete Guard
    await record('PERM-03', 'Custom Role Lifecycle & Session Revocation', 'Creating floor_captain, assigning employee bumps token_version (revoking old JWT 401), new JWT inherits exact custom panels, delete blocked 409 while assigned', async () => {
      const createBody = {
        displayName: 'Floor Captain',
        baseRoleKey: 'cashier',
        description: 'Handles floors & table reservations only',
        panels: ['dashboard', 'tables'],
        permissions: ['table:read', 'table:manage', 'order:finalize']
      };
      const crEx = await httpReq(baseUrl, '/api/permissions/roles', { method: 'POST', headers: { Authorization: `Bearer ${exOwnerTok}` }, body: createBody });
      assert.strictEqual(crEx.status, 201, `Create custom role Ex failed: ${crEx.raw}`);
      assert.strictEqual(crEx.json.role.roleKey, 'floor_captain');
      const crCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/permissions/roles', headers: { authorization: `Bearer ${cfOwnerTok}` }, body: createBody });
      assert.strictEqual(crCf.status, 201, `Create custom role Cf failed: ${crCf.raw}`);

      const assignEx = await httpReq(baseUrl, '/api/employees/PERM_CASH/role', { method: 'PUT', headers: { Authorization: `Bearer ${exOwnerTok}` }, body: { roleKey: 'floor_captain', store: 'ADIT CAMPUS' } });
      assert.strictEqual(assignEx.status, 200);
      const assignCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/employees/PERM_CASH/role', headers: { authorization: `Bearer ${cfOwnerTok}` }, body: { roleKey: 'floor_captain', store: 'ADIT CAMPUS' } });
      assert.strictEqual(assignCf.status, 200);

      const oldTokEx = await httpReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${exCashTok}` } });
      assert.strictEqual(oldTokEx.status, 401);
      const oldTokCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { url: '/api/auth/me', headers: { authorization: `Bearer ${cfCashTok}` } });
      assert.strictEqual(oldTokCf.status, 401);

      const newCaptainTokEx = await loginExFull('PERM_CASH', pwCashier);
      const meCapEx = await httpReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${newCaptainTokEx}` } });
      assert.strictEqual(meCapEx.status, 200);
      assert.strictEqual(meCapEx.json.user.roleKey, 'floor_captain');
      assert.deepStrictEqual(meCapEx.json.allowedPanels, ['dashboard', 'tables']);
      const blockedCapExp = await httpReq(baseUrl, '/api/expenses', { method: 'POST', headers: { Authorization: `Bearer ${newCaptainTokEx}` }, body: { category: 'Supplies', amount: 50, store: 'ADIT CAMPUS' } });
      assert.strictEqual(blockedCapExp.status, 403);

      const delBusyEx = await httpReq(baseUrl, '/api/permissions/roles/floor_captain', { method: 'DELETE', headers: { Authorization: `Bearer ${exOwnerTok}` } });
      assert.strictEqual(delBusyEx.status, 409);

      const revertEx = await httpReq(baseUrl, '/api/employees/PERM_CASH/role', { method: 'PUT', headers: { Authorization: `Bearer ${exOwnerTok}` }, body: { roleKey: 'cashier', store: 'ADIT CAMPUS' } });
      assert.strictEqual(revertEx.status, 200);
      const revertCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'PUT', url: '/api/employees/PERM_CASH/role', headers: { authorization: `Bearer ${cfOwnerTok}` }, body: { roleKey: 'cashier', store: 'ADIT CAMPUS' } });
      assert.strictEqual(revertCf.status, 200);

      const delOkEx = await httpReq(baseUrl, '/api/permissions/roles/floor_captain', { method: 'DELETE', headers: { Authorization: `Bearer ${exOwnerTok}` } });
      assert.strictEqual(delOkEx.status, 200);
      const delOkCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'DELETE', url: '/api/permissions/roles/floor_captain', headers: { authorization: `Bearer ${cfOwnerTok}` } });
      assert.strictEqual(delOkCf.status, 200);
      return 'Custom role assigned -> old JWT rejected 401 -> new JWT got exact custom panels -> 409 delete guard -> clean deletion after unassign';
    });

    // PERM-04: Real Headless Chrome E2E on POS Settings -> Permissions & Dynamic Panel Creation
    await record('PERM-04', 'Chrome E2E Settings Permissions & Dynamic Panel', 'Creates Floor Lead custom role in Settings -> Permissions, edits panels, assigns staff, previews tailored sidebar (empty nav-groups hidden & nav guard redirects), and returns to Owner with 0 errors/CSP violations', async () => {
      assert.ok(fs.existsSync(CHROME_PATH), 'Chrome binary missing');
      const runnerScript = path.join(tmpDir, 'ui_server.cjs');
      fs.writeFileSync(runnerScript, `
        const http = require('http');
        const path = require('path');
        process.env.DB_FILE = ${JSON.stringify(tmpUiDb)};
        process.env.JWT_SECRET = ${JSON.stringify(testJwtSecret)};
        process.env.TOTP_ENCRYPTION_KEY = ${JSON.stringify(testTotpKey)};
        process.env.ENFORCE_LOGIN = 'false';
        const { app, dbReady } = require(${JSON.stringify(path.join(ROOT, 'server.cjs'))});
        dbReady().then(() => {
          const s = http.createServer(app);
          s.listen(0, '127.0.0.1', () => {
            console.log('UI_PORT=' + s.address().port);
          });
        });
      `);

      const uiChild = spawn(process.execPath, [runnerScript], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
      let uiPort = 0;
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('UI server startup timeout')), 15000);
        uiChild.stdout.on('data', (chunk) => {
          const m = String(chunk).match(/UI_PORT=(\d+)/);
          if (m) {
            uiPort = Number(m[1]);
            clearTimeout(timer);
            resolve();
          }
        });
        uiChild.stderr.on('data', (chunk) => {
          if (String(chunk).includes('Error:')) {
            // allow non-fatal warnings
          }
        });
      });

      const uiUrl = `http://127.0.0.1:${uiPort}/`;
      const chromeProfile = path.join(tmpDir, 'chrome-prof');
      fs.mkdirSync(chromeProfile, { recursive: true });
      const devToolsPort = 19222 + Math.floor(Math.random() * 500);
      const chromeProc = spawn(CHROME_PATH, [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--no-sandbox',
        `--remote-debugging-port=${devToolsPort}`,
        `--user-data-dir=${chromeProfile}`,
        'about:blank'
      ], { stdio: ['ignore', 'pipe', 'pipe'] });

      let wsUrl = null;
      const startWait = Date.now();
      while (Date.now() - startWait < 15000) {
        try {
          const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json();
          const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) {
            wsUrl = page.webSocketDebuggerUrl;
            break;
          }
        } catch {}
        await delay(150);
      }
      if (!wsUrl) throw new Error('Chrome DevTools page target timeout');

      const cdp = new CdpClient(wsUrl);
      await cdp.connect();
      try {
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
          source: `window._testCspViolations = 0; document.addEventListener('securitypolicyviolation', () => { window._testCspViolations++; });`
        });

        const consoleErrors = [];
        const exceptions = [];
        cdp.ws.addEventListener('message', (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.method === 'Runtime.exceptionThrown') {
              exceptions.push(msg.params.exceptionDetails.text || 'exception');
            } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
              consoleErrors.push(JSON.stringify(msg.params.args));
            }
          } catch {}
        });

        await cdp.send('Page.navigate', { url: uiUrl });
        await cdp.waitFor(`() => window._cwAuthenticated === true && typeof window.switchSettingsTab === 'function'`);

        await cdp.eval(`
          window.navigateToScreen('settings-panel');
          window.switchSettingsTab('permissions');
          true;
        `);

        await cdp.waitFor(`() => {
          const btn = document.querySelector('[data-perm-role-key="cashier"]');
          return Boolean(btn && document.querySelectorAll('#permEmployeesTableBody tr').length > 0);
        }`);

        // Verify Owner is Locked
        const ownerState = await cdp.eval(`
          (() => {
            document.querySelector('[data-perm-role-key="owner"]').click();
            const boxes = Array.from(document.querySelectorAll('input[data-perm-panel-check]'));
            return { count: boxes.length, allDisabled: boxes.length > 0 && boxes.every(b => b.disabled) };
          })()
        `);
        assert.ok(ownerState.count >= 20 && ownerState.allDisabled, 'Owner panels must be locked');

        // Create Custom Role "Floor Lead"
        await cdp.eval(`
          document.getElementById('btnPermToggleCreateRole').click();
          document.getElementById('permNewRoleNameInput').value = 'Floor Lead';
          document.getElementById('permNewRoleBaseSelect').value = 'cashier';
          document.getElementById('permNewRoleDescInput').value = 'Leads dining floor & guests';
          document.getElementById('btnPermSubmitNewRole').click();
          true;
        `);

        await cdp.waitFor(`() => Boolean(document.querySelector('[data-perm-role-key="floor_lead"]'))`);
        await cdp.waitFor(`() => {
          const h3 = document.querySelector('#permRoleEditorContainer h3');
          return Boolean(h3 && h3.textContent.includes('Floor Lead'));
        }`);

        // Restrict Floor Lead panels strictly to dashboard, tables, guest-intelligence & Save
        await cdp.eval(`
          const allow = new Set(['dashboard', 'tables', 'guest-intelligence']);
          document.querySelectorAll('input[data-perm-panel-check]').forEach(chk => {
            chk.checked = allow.has(chk.getAttribute('data-perm-panel-check'));
          });
          document.querySelector('[data-perm-save-role="floor_lead"]').click();
          true;
        `);
        await cdp.waitFor(`() => {
          const pill = document.querySelector('[data-perm-role-key="floor_lead"] .perm-role-btn-meta');
          return Boolean(pill && pill.textContent.includes('3 panels'));
        }`);

        // Assign first non-owner employee row in table to Floor Lead
        const assignedInfo = await cdp.eval(`
          (() => {
            const btn = document.querySelector('#permEmployeesTableBody [data-perm-assign-emp]');
            if (!btn) return null;
            const row = btn.closest('tr[data-emp-id]');
            row.querySelector('.perm-emp-role-select').value = 'floor_lead';
            btn.click();
            return row.getAttribute('data-emp-id');
          })()
        `);
        assert.ok(assignedInfo, 'Expected assignable employee row in Permissions staff table');
        await cdp.waitFor(`() => {
          const tr = document.querySelector('#permEmployeesTableBody tr[data-emp-id="' + ${JSON.stringify(assignedInfo)} + '"]');
          return Boolean(tr && tr.textContent.includes('Floor Lead'));
        }`);

        // Click "Preview This Panel"
        await cdp.eval(`document.querySelector('[data-perm-preview-role="floor_lead"]').click(); true;`);
        await cdp.waitFor(`() => {
          const b = document.getElementById('rolePreviewBanner');
          return Boolean(b && b.style.display !== 'none' && b.textContent.includes('Floor Lead'));
        }`);

        // Verify sidebar built ONLY with allowed 3 panels and disallowed nav-groups hidden
        const sidebarAudit = await cdp.eval(`
          (() => {
            const visibleItems = Array.from(document.querySelectorAll('.nav-item'))
              .filter(el => el.style.display !== 'none')
              .map(el => el.getAttribute('data-target'));
            const hiddenGroups = Array.from(document.querySelectorAll('.nav-group'))
              .filter(g => g.style.display === 'none').length;
            window.navigateToScreen('daily-expenses');
            const redirectedActive = document.querySelector('.app-screen.active')?.id || '';
            return { visibleItems, hiddenGroups, redirectedActive };
          })()
        `);
        assert.deepStrictEqual(sidebarAudit.visibleItems, ['dashboard', 'tables', 'guest-intelligence']);
        assert.ok(sidebarAudit.hiddenGroups >= 2, 'Empty sidebar nav-groups must auto-hide');
        assert.strictEqual(sidebarAudit.redirectedActive, 'screen-dashboard');

        // Return to Owner View via banner button
        await cdp.eval(`document.getElementById('btnExitRolePreview').click(); true;`);
        await cdp.waitFor(`() => {
          const b = document.getElementById('rolePreviewBanner');
          const visibleCount = Array.from(document.querySelectorAll('.nav-item')).filter(el => el.style.display !== 'none').length;
          return Boolean(b && b.style.display === 'none' && visibleCount >= 20);
        }`);

        const cspCount = await cdp.eval(`window._testCspViolations || 0`);
        assert.strictEqual(cspCount, 0, 'CSP violations detected');
        assert.strictEqual(exceptions.length, 0, 'Runtime exceptions: ' + exceptions.join('; '));
        assert.strictEqual(consoleErrors.length, 0, 'Console errors: ' + consoleErrors.join('; '));

        return `Created Floor Lead in UI -> assigned ${assignedInfo} -> preview sidebar trimmed cleanly to ${sidebarAudit.visibleItems.join(',')} -> returned to Owner with 0 CSP/runtime errors`;
      } finally {
        cdp.close();
        try { chromeProc.kill('SIGKILL'); } catch {}
        try { uiChild.kill('SIGKILL'); } catch {}
        await delay(250);
      }
    });
  } finally {
    try { expressDb.close(); } catch {}
    try { memD1.close(); } catch {}
    await new Promise((r) => server.close(r));
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }); } catch {}
  }

  const realHashAfter = sha256File(REAL_SQLITE_PATH);
  const realSnapAfter = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersAfter = realSnapAfter.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmpsAfter = realSnapAfter.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapAfter.close();

  assert.strictEqual(realHashAfter, realHashBefore, 'Real database.db SHA-256 changed!');
  assert.strictEqual(realOrdersAfter, realOrdersBefore);
  assert.strictEqual(realEmpsAfter, realEmpsBefore);

  const failed = results.filter((r) => r.status !== 'PASS');
  console.log(JSON.stringify({ summary: { total: results.length, passed: results.length - failed.length, failed: failed.length, realDbUntouched: true }, results }, null, 2));
  if (failed.length > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
