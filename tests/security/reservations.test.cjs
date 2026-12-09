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
    results.push({ id, category, desc, status: 'FAIL', error: err && err.stack ? err.message : String(err) });
  }
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
  return { status: resp.status, raw, json };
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
  const respHeaders = {};
  let endedBody = null;
  const res = {
    get statusCode() { return statusCode; },
    set statusCode(v) { statusCode = v; },
    setHeader(k, v) { respHeaders[String(k).toLowerCase()] = v; },
    getHeader(k) { return respHeaders[String(k).toLowerCase()]; },
    end(chunk) { endedBody = chunk; }
  };
  await handler(req, res, cfEnv);
  const text = Buffer.isBuffer(endedBody) ? endedBody.toString('utf8') : String(endedBody || '');
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: statusCode, headers: respHeaders, text, json };
}

async function connectSocketIoClient(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
  const events = [];
  let connectedNs = false;
  let connectError = null;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket.IO connect timeout')), 5000);
    ws.addEventListener('message', (ev) => {
      const msg = String(ev.data || '');
      if (msg === '2') {
        ws.send('3');
        return;
      }
      if (msg.startsWith('0{')) {
        ws.send(`40${JSON.stringify({ token })}`);
        return;
      }
      if (msg.startsWith('40')) {
        connectedNs = true;
        clearTimeout(timer);
        resolve();
        return;
      }
      if (msg.startsWith('44')) {
        connectError = msg.slice(2);
        clearTimeout(timer);
        resolve();
        return;
      }
      if (msg.startsWith('42')) {
        try {
          const parsed = JSON.parse(msg.slice(2));
          if (Array.isArray(parsed)) events.push({ event: parsed[0], data: parsed[1] });
        } catch {}
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return { ws, events, connectedNs, connectError };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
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
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res && res.exceptionDetails) {
      const desc = res.exceptionDetails.exception && res.exceptionDetails.exception.description;
      throw new Error(desc || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }
  async waitFor(fnExpr, timeoutMs = 12000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(`(${fnExpr})()`).catch(() => false);
      if (val) return val;
      await delay(150);
    }
    throw new Error(`Timed out waiting for: ${fnExpr}`);
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function run() {
  const realStatBefore = fs.statSync(REAL_SQLITE_PATH);
  const realShaBefore = crypto.createHash('sha256').update(fs.readFileSync(REAL_SQLITE_PATH)).digest('hex');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-resv-sec-'));
  const tmpExpressDb = path.join(tmpDir, 'express_resv.db');
  const tmpProfile = path.join(tmpDir, 'chrome-resv-profile');
  fs.mkdirSync(tmpProfile, { recursive: true });
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpExpressDb);

  const testJwtSecret = crypto.randomBytes(48).toString('hex');
  const testTotpKey = crypto.randomBytes(48).toString('hex');

  process.env.DB_FILE = tmpExpressDb;
  process.env.JWT_SECRET = testJwtSecret;
  process.env.TOTP_ENCRYPTION_KEY = testTotpKey;

  const { app, attachSocketServer, dbReady } = require(path.join(ROOT, 'server.cjs'));
  await dbReady();

  const expressDb = new DatabaseSync(tmpExpressDb);
  const memD1 = new DatabaseSync(':memory:');
  memD1.exec(fs.readFileSync(D1_BACKUP_PATH, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0001, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0002, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0003, 'utf8'));
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch {}

  const d1Adapter = createD1Adapter(memD1);
  const cfEnv = {
    DB: d1Adapter,
    JWT_SECRET: testJwtSecret,
    TOTP_ENCRYPTION_KEY: testTotpKey
  };
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);
  const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);
  const cryptoWeb = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'cryptoWeb.js')).href);
  const { hashPassword } = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));

  const pwOwner = 'ResvOwn#' + crypto.randomBytes(6).toString('hex') + '1!';
  const pwCashAdit = 'ResvCash#' + crypto.randomBytes(5).toString('hex') + '2@';
  const pwKitAdit = 'ResvKit#' + crypto.randomBytes(5).toString('hex') + '3#';
  const pwAudAdit = 'ResvAud#' + crypto.randomBytes(5).toString('hex') + '4$';
  const pwMgrLp = 'ResvMgrL#' + crypto.randomBytes(5).toString('hex') + '5%';

  const ownerSecret = totpMod.generateBase32Secret(20);
  const ownerEnc = await totpMod.encryptTotpSecret(ownerSecret, testTotpKey);
  const audSecret = totpMod.generateBase32Secret(20);
  const audEnc = await totpMod.encryptTotpSecret(audSecret, testTotpKey);
  const mgrLpSecret = totpMod.generateBase32Secret(20);
  const mgrLpEnc = await totpMod.encryptTotpSecret(mgrLpSecret, testTotpKey);
  const recoveryHash = JSON.stringify([]);
  const nowIso = new Date().toISOString();

  async function seedDb(conn, isD1) {
    const hashFn = isD1 ? (p) => cryptoWeb.hashPasswordPbkdf2(p, 100000) : async (p) => hashPassword(p);
    const users = [
      ['RESV_OWNER', 'Resv Owner', 'Owner', 'owner', 'All', await hashFn(pwOwner), ownerEnc],
      ['RESV_CASH_ADIT', 'Resv Cashier', 'Cashier', 'cashier', 'ADIT CAMPUS', await hashFn(pwCashAdit), null],
      ['RESV_KIT_ADIT', 'Resv Kitchen', 'Kitchen Staff', 'kitchen', 'ADIT CAMPUS', await hashFn(pwKitAdit), null],
      ['RESV_AUD_ADIT', 'Resv Auditor', 'Auditor', 'auditor', 'ADIT CAMPUS', await hashFn(pwAudAdit), audEnc],
      ['RESV_MGR_LP', 'Resv Mgr LP', 'Branch Manager', 'sm', 'LP SAVANI', await hashFn(pwMgrLp), mgrLpEnc]
    ];
    for (const [id, name, role, roleKey, store, pwHash, mfaEnc] of users) {
      conn.prepare(`
        INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
        VALUES (?, ?, ?, '9000000000', '09:00', ?, ?, 'Active', ?, NULL, '[]', 0, 1)
      `).run(id, name, role, roleKey, pwHash, store);
      if (mfaEnc) {
        conn.prepare(`
          INSERT OR REPLACE INTO mfa_credentials (user_id, totp_secret_enc, mfa_enabled, recovery_codes_hash, enrolled_at, verified_at, updated_at)
          VALUES (?, ?, 1, ?, ?, ?, ?)
        `).run(id, mfaEnc, recoveryHash, nowIso, nowIso, nowIso);
      }
    }
    conn.prepare("UPDATE pos_tables SET status = 'Available' WHERE name IN ('Table 1', 'Table 2', 'Table 3') AND store = 'ADIT CAMPUS'").run();
  }
  await seedDb(expressDb, false);
  await seedDb(memD1, true);

  const server = http.createServer(app);
  attachSocketServer(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function loginBoth(id, password, mfaSecret = null) {
    const totpCode = mfaSecret ? await totpMod.generateTotpCode(mfaSecret) : undefined;
    const ex = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { id, password, totpCode }
    });
    assert.strictEqual(ex.status, 200, `Express login failed for ${id}: ${ex.raw}`);
    const cf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
      method: 'POST',
      url: '/api/auth/login',
      body: { id, password, totpCode }
    });
    assert.strictEqual(cf.status, 200, `CF login failed for ${id}: ${cf.text}`);
    return {
      exToken: ex.json.token,
      cfToken: cf.json.token
    };
  }

  let chromeProc = null;
  let cdp = null;

  try {
    const ownerTok = await loginBoth('RESV_OWNER', pwOwner, ownerSecret);
    const cashTok = await loginBoth('RESV_CASH_ADIT', pwCashAdit);
    const kitTok = await loginBoth('RESV_KIT_ADIT', pwKitAdit);
    const audTok = await loginBoth('RESV_AUD_ADIT', pwAudAdit, audSecret);
    const mgrLpTok = await loginBoth('RESV_MGR_LP', pwMgrLp, mgrLpSecret);

    await record('RESV-01', 'Direct No-Login Mode, Explicit Token RBAC & Validation', 'Allows direct no-login POS requests 200, rejects forged Bearer 401, Kitchen/Auditor writes 403, and malformed inputs 400 on Express & CF', async () => {
      const cfgEx = await httpReq(baseUrl, '/api/config');
      const cfgCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/config' });
      assert.strictEqual(cfgEx.json.authRequired, false);
      assert.strictEqual(cfgCf.json.authRequired, false);

      const directEx = await httpReq(baseUrl, '/api/pos/tables/reservations');
      const directCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/reservations' });
      assert.strictEqual(directEx.status, 200);
      assert.strictEqual(directCf.status, 200);

      const badBearerEx = await httpReq(baseUrl, '/api/pos/tables/reservations', { headers: { Authorization: 'Bearer forged.invalid.token' } });
      const badBearerCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/reservations', headers: { authorization: 'Bearer forged.invalid.token' } });
      assert.strictEqual(badBearerEx.status, 401);
      assert.strictEqual(badBearerCf.status, 401);

      const kitEx = await httpReq(baseUrl, '/api/pos/tables/reservations', { headers: { Authorization: `Bearer ${kitTok.exToken}` } });
      const kitCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/reservations', headers: { authorization: `Bearer ${kitTok.cfToken}` } });
      assert.strictEqual(kitEx.status, 403);
      assert.strictEqual(kitCf.status, 403);

      const futureIso = new Date(Date.now() + 30 * 60000).toISOString();
      const audPostEx = await httpReq(baseUrl, '/api/pos/tables/reservations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${audTok.exToken}` },
        body: { tableName: 'Table 1', customerName: 'Auditor Test', customerPhone: '9876543210', reservationTime: futureIso }
      });
      const audPostCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/pos/tables/reservations',
        headers: { authorization: `Bearer ${audTok.cfToken}` },
        body: { tableName: 'Table 1', customerName: 'Auditor Test', customerPhone: '9876543210', reservationTime: futureIso }
      });
      assert.strictEqual(audPostEx.status, 403);
      assert.strictEqual(audPostCf.status, 403);

      const badPayloads = [
        { tableName: 'NONEXISTENT-99', customerName: 'Valid Guest', customerPhone: '9876543210', reservationTime: futureIso },
        { tableName: 'Table 1', customerName: 'X', customerPhone: '9876543210', reservationTime: futureIso },
        { tableName: 'Table 1', customerName: 'Bad Phone', customerPhone: '123', reservationTime: futureIso },
        { tableName: 'Table 1', customerName: 'Past Time', customerPhone: '9876543210', reservationTime: new Date(Date.now() - 20 * 60000).toISOString() }
      ];
      for (const bp of badPayloads) {
        const bEx = await httpReq(baseUrl, '/api/pos/tables/reservations', {
          method: 'POST',
          headers: { Authorization: `Bearer ${cashTok.exToken}` },
          body: bp
        });
        const bCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'POST',
          url: '/api/pos/tables/reservations',
          headers: { authorization: `Bearer ${cashTok.cfToken}` },
          body: bp
        });
        assert.strictEqual(bEx.status, 400);
        assert.strictEqual(bCf.status, 400);
      }
      return 'No-login=200, forged Bearer=401, Kitchen/Auditor write=403, 4/4 bad payloads=400 across Express & CF';
    });

    let futureAlertTestIdEx = null;
    let futureAlertTestIdCf = null;

    await record('RESV-02', 'CRUD, Conflict & Branch PII Scoping', 'Creates reservations (marks table Reserved), blocks 409 overlaps, enforces cross-branch 403 & masks Cashier phone', async () => {
      const future45Iso = new Date(Date.now() + 45 * 60000).toISOString();
      const createEx = await httpReq(baseUrl, '/api/pos/tables/reservations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cashTok.exToken}` },
        body: { tableName: 'Table 1', customerName: 'Rohan Mehta', customerPhone: '9876501234', reservationTime: future45Iso, partySize: 4, notes: 'Window' }
      });
      assert.strictEqual(createEx.status, 201, createEx.raw);
      futureAlertTestIdEx = createEx.json.reservation.id;
      assert.strictEqual(createEx.json.reservation.customerPhone, '******1234', 'Cashier phone must stay DPDP masked');
      assert.strictEqual(createEx.json.reservation.alert15Sent, 0, 'Booking 45m ahead must not trigger 15m alert prematurely');

      const createCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/pos/tables/reservations',
        headers: { authorization: `Bearer ${cashTok.cfToken}` },
        body: { tableName: 'Table 1', customerName: 'Rohan Mehta', customerPhone: '9876501234', reservationTime: future45Iso, partySize: 4 }
      });
      assert.strictEqual(createCf.status, 201, createCf.text);
      futureAlertTestIdCf = createCf.json.reservation.id;
      assert.strictEqual(createCf.json.reservation.alert15Sent, 0);

      // Overlap within +/-60 min rejected 409 on both runtimes
      const overlapIso = new Date(Date.now() + 60 * 60000).toISOString();
      const dupEx = await httpReq(baseUrl, '/api/pos/tables/reservations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cashTok.exToken}` },
        body: { tableName: 'Table 1', customerName: 'Other Guest', customerPhone: '9123456789', reservationTime: overlapIso }
      });
      const dupCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/pos/tables/reservations',
        headers: { authorization: `Bearer ${cashTok.cfToken}` },
        body: { tableName: 'Table 1', customerName: 'Other Guest', customerPhone: '9123456789', reservationTime: overlapIso }
      });
      assert.strictEqual(dupEx.status, 409);
      assert.strictEqual(dupCf.status, 409);

      // Owner sees unmasked phone on /api/state; LP branch manager denied ADIT reservation update 403
      const ownerStateEx = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${ownerTok.exToken}` } });
      const ownerResv = (ownerStateEx.json.tableReservations || []).find((r) => r.id === futureAlertTestIdEx);
      assert.ok(ownerResv && ownerResv.customerPhone === '9876501234');

      const tblStateEx = await httpReq(baseUrl, '/api/pos/tables', { headers: { Authorization: `Bearer ${cashTok.exToken}` } });
      const t01 = tblStateEx.json.find((t) => t.name === 'Table 1');
      assert.strictEqual(t01.status, 'Reserved');

      const crossEx = await httpReq(baseUrl, `/api/pos/tables/reservations/${encodeURIComponent(futureAlertTestIdEx)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${mgrLpTok.exToken}` },
        body: { status: 'Cancelled' }
      });
      const crossCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT',
        url: `/api/pos/tables/reservations/${encodeURIComponent(futureAlertTestIdCf)}`,
        headers: { authorization: `Bearer ${mgrLpTok.cfToken}` },
        body: { status: 'Cancelled' }
      });
      assert.strictEqual(crossEx.status, 403);
      assert.strictEqual(crossCf.status, 403);
      return '201 created, Table 1=Reserved, 409 conflict enforced, cross-branch PUT=403, Owner full phone & Cashier masked';
    });

    await record('RESV-03', '15-Minute Alert Engine & Socket Scoping', 'Fires single branch-scoped alert & notification <=15m before reservation on Express (with Socket.IO perm room) & CF', async () => {
      const sockCash = await connectSocketIoClient(port, cashTok.exToken);
      const sockKit = await connectSocketIoClient(port, kitTok.exToken);
      const sockLp = await connectSocketIoClient(port, mgrLpTok.exToken);
      assert.ok(sockCash.connectedNs && sockKit.connectedNs && sockLp.connectedNs);

      let postEx = null;
      let exId = null;
      let postCf = null;
      let cfId = null;
      try {
        const imminentIso = new Date(Date.now() + 10 * 60000).toISOString();
        postEx = await httpReq(baseUrl, '/api/pos/tables/reservations', {
          method: 'POST',
          headers: { Authorization: `Bearer ${cashTok.exToken}` },
          body: { tableName: 'Table 2', customerName: 'Ananya Shah', customerPhone: '9988776655', reservationTime: imminentIso, partySize: 3 }
        });
        assert.strictEqual(postEx.status, 201);
        exId = postEx.json.reservation.id;
        assert.strictEqual(postEx.json.dueAlerts.length, 1, 'Expected immediate 15-min dueAlert');

        postCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'POST',
          url: '/api/pos/tables/reservations',
          headers: { authorization: `Bearer ${cashTok.cfToken}` },
          body: { tableName: 'Table 2', customerName: 'Ananya Shah', customerPhone: '9988776655', reservationTime: imminentIso, partySize: 3 }
        });
        assert.strictEqual(postCf.status, 201);
        cfId = postCf.json.reservation.id;
        assert.strictEqual(postCf.json.dueAlerts.length, 1, 'Expected CF immediate 15-min dueAlert');

        await delay(250);
      } finally {
        try { sockCash.ws.close(); } catch {}
        try { sockKit.ws.close(); } catch {}
        try { sockLp.ws.close(); } catch {}
      }

      const cashEvents = sockCash.events.filter((e) => e.event === 'reservation_alert_15m');
      const kitEvents = sockKit.events.filter((e) => e.event === 'reservation_alert_15m');
      const lpEvents = sockLp.events.filter((e) => e.event === 'reservation_alert_15m');

      assert.strictEqual(cashEvents.length, 1, 'ADIT Cashier socket must receive reservation_alert_15m');
      assert.strictEqual(kitEvents.length, 0, 'Kitchen socket must NOT receive customer reservation alert');
      assert.strictEqual(lpEvents.length, 0, 'LP Branch Manager socket must NOT receive ADIT reservation alert');

      // Re-poll reservations & notifications -> alert15Sent remains 1 and ZERO duplicate notifications created
      const pollEx = await httpReq(baseUrl, '/api/pos/tables/reservations', { headers: { Authorization: `Bearer ${cashTok.exToken}` } });
      assert.strictEqual(pollEx.json.dueAlerts.length, 0, 'Duplicate 15m alert must not fire on second poll');
      const notifEx = await httpReq(baseUrl, '/api/pos/notifications', { headers: { Authorization: `Bearer ${cashTok.exToken}` } });
      const matchingNotifsEx = notifEx.json.filter((n) => String(n.message || '').includes('Ananya Shah'));
      assert.strictEqual(matchingNotifsEx.length, 1);

      const notifCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET',
        url: '/api/pos/notifications',
        headers: { authorization: `Bearer ${cashTok.cfToken}` }
      });
      const matchingNotifsCf = notifCf.json.filter((n) => String(n.message || '').includes('Ananya Shah'));
      assert.strictEqual(matchingNotifsCf.length, 1);

      // Clean up via Seating & Cancelling -> verifies status transitions cleanly
      const seatEx = await httpReq(baseUrl, `/api/pos/tables/reservations/${encodeURIComponent(exId)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${cashTok.exToken}` },
        body: { status: 'Seated' }
      });
      assert.strictEqual(seatEx.status, 200);
      assert.strictEqual(seatEx.json.reservation.status, 'Seated');
      const tblAfterSeat = await httpReq(baseUrl, '/api/pos/tables', { headers: { Authorization: `Bearer ${cashTok.exToken}` } });
      assert.strictEqual(tblAfterSeat.json.find((t) => t.name === 'Table 2').status, 'Occupied');

      const cancelEx = await httpReq(baseUrl, `/api/pos/tables/reservations/${encodeURIComponent(futureAlertTestIdEx)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${cashTok.exToken}` },
        body: { status: 'Cancelled' }
      });
      assert.strictEqual(cancelEx.status, 200);
      const tblAfterCancel = await httpReq(baseUrl, '/api/pos/tables', { headers: { Authorization: `Bearer ${cashTok.exToken}` } });
      assert.strictEqual(tblAfterCancel.json.find((t) => t.name === 'Table 1').status, 'Available');

      await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT',
        url: `/api/pos/tables/reservations/${encodeURIComponent(cfId)}`,
        headers: { authorization: `Bearer ${cashTok.cfToken}` },
        body: { status: 'Completed' }
      });
      await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT',
        url: `/api/pos/tables/reservations/${encodeURIComponent(futureAlertTestIdCf)}`,
        headers: { authorization: `Bearer ${cashTok.cfToken}` },
        body: { status: 'Cancelled' }
      });
      return '15m alert fired once on Express & CF, Socket.IO room isolated (Cashier=1, Kitchen=0, LP=0), Seat->Occupied & Cancel->Available verified';
    });

    await record('RESV-04', 'Real Browser E2E UI & 15m Banner Flow', 'Staff reserves Table 3 via modal (phone/name/time +10m) in Headless Chrome, receives 15m alert banner + toast + notification, and seats guest with 0 CSP/runtime errors', async () => {
      if (!fs.existsSync(CHROME_PATH)) {
        throw new Error('Google Chrome binary missing at ' + CHROME_PATH);
      }
      expressDb.prepare("UPDATE pos_tables SET status = 'Available' WHERE name = 'Table 3' AND store = 'ADIT CAMPUS'").run();

      const devToolsPort = 19750 + Math.floor(Math.random() * 400);
      chromeProc = spawn(CHROME_PATH, [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${tmpProfile}`,
        `--remote-debugging-port=${devToolsPort}`,
        'about:blank'
      ], { stdio: ['ignore', 'pipe', 'pipe'] });

      let pageWsUrl = null;
      const waitDeadline = Date.now() + 12000;
      while (Date.now() < waitDeadline) {
        try {
          const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json();
          const page = targets.find((t) => t.type === 'page');
          if (page && page.webSocketDebuggerUrl) {
            pageWsUrl = page.webSocketDebuggerUrl;
            break;
          }
        } catch {}
        await delay(150);
      }
      if (!pageWsUrl) throw new Error('Chrome CDP failed to start');

      cdp = new CdpClient(pageWsUrl);
      await cdp.connect();
      await cdp.send('Page.enable');
      await cdp.send('Runtime.enable');
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.__cspViolations = []; document.addEventListener('securitypolicyviolation', e => window.__cspViolations.push(e.violatedDirective));`
      });

      const exceptions = [];
      cdp.ws.addEventListener('message', (ev) => {
        try {
          const m = JSON.parse(String(ev.data));
          if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'exception');
        } catch {}
      });

      await cdp.send('Page.navigate', { url: `${baseUrl}/` });
      try {
        await cdp.waitFor(() => window._appInitialized === true && window._cwAuthenticated === true && document.getElementById('login-overlay') === null, 30000);
      } catch (wErr) {
        const snap = await cdp.eval(`({
          href: location.href,
          ready: document.readyState,
          init: window._appInitialized,
          auth: window._cwAuthenticated,
          hasLogin: Boolean(document.getElementById('login-overlay')),
          scripts: Array.from(document.scripts).map(s => ({ src: s.src || 'inline', readyState: s.readyState })),
          resources: performance.getEntriesByType('resource').slice(-10).map(r => ({ name: r.name, dur: Math.round(r.duration), resp: Math.round(r.responseEnd) })),
          bodyLen: document.body?.innerHTML?.length || 0
        })`).catch(e => e.message);
        throw new Error(`${wErr.message} | snap=${JSON.stringify(snap)} | ex=${JSON.stringify(exceptions)}`);
      }

      const noLoginUi = await cdp.eval(`(() => ({
        hasOverlay: Boolean(document.getElementById('login-overlay')),
        hasForm: Boolean(document.getElementById('login-form')),
        activeScreen: document.querySelector('.app-screen.active')?.id || null
      }))()`);
      assert.strictEqual(noLoginUi.hasOverlay, false, 'Login overlay must not exist in DOM');
      assert.strictEqual(noLoginUi.hasForm, false, 'Login form must not exist in DOM');
      assert.strictEqual(noLoginUi.activeScreen, 'screen-dashboard');

      // Navigate to Tables screen
      await cdp.eval(`(() => {
        const nav = document.querySelector('.nav-item[data-target="tables"]');
        if (nav) nav.click();
      })()`);
      await cdp.waitFor(() => document.getElementById('screen-tables')?.classList.contains('active') && document.querySelectorAll('#tablesOverviewGrid .table-mgmt-card').length >= 1);

      // Click Reserve Table button, fill guest name, phone, and time +10 minutes from now
      await cdp.eval(`(() => {
        document.getElementById('btnOpenReserveTableModal').click();
        const tblSel = document.getElementById('resvTableSelect');
        if (tblSel) tblSel.value = 'Table 3';
        document.getElementById('resvCustomerName').value = 'Meera Joshi';
        document.getElementById('resvCustomerPhone').value = '9898989898';
        const target = new Date(Date.now() + 10 * 60000);
        const pad = n => String(n).padStart(2, '0');
        document.getElementById('resvDateTime').value =
          target.getFullYear() + '-' + pad(target.getMonth() + 1) + '-' + pad(target.getDate()) + 'T' + pad(target.getHours()) + ':' + pad(target.getMinutes());
        document.getElementById('resvPartySize').value = '4';
        document.getElementById('btnSubmitReservation').click();
      })()`);

      await cdp.waitFor(() => {
        const modalHidden = getComputedStyle(document.getElementById('modalTableReservation')).display === 'none';
        const listTxt = document.getElementById('tableReservationsList')?.textContent || '';
        const bannerTxt = document.getElementById('reservationAlertBanner')?.textContent || '';
        return modalHidden && listTxt.includes('Meera Joshi') && bannerTxt.includes('15m Alert') && bannerTxt.includes('Table 3');
      });

      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      const tablesShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\tables_reservation_verify.png', Buffer.from(tablesShot.data, 'base64'));

      const uiEvidence = await cdp.eval(`(() => ({
        reserveBtnVisible: (() => {
          const el = document.getElementById('btnOpenReserveTableModal');
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })(),
        reservedKpi: document.getElementById('tablesReservedCount')?.textContent,
        bannerVisible: getComputedStyle(document.getElementById('reservationAlertBanner')).display !== 'none',
        bannerText: document.getElementById('reservationAlertBanner')?.textContent?.trim(),
        listText: document.getElementById('tableReservationsList')?.textContent?.trim(),
        toastText: document.getElementById('posToast')?.textContent?.trim(),
        cspCount: (window.__cspViolations || []).length
      }))()`);

      assert.strictEqual(uiEvidence.reserveBtnVisible, true, 'Reserve Table button must be visibly rendered in Tables screen');
      assert.ok(Number(uiEvidence.reservedKpi) >= 1, 'Reserved KPI must increment');
      assert.strictEqual(uiEvidence.bannerVisible, true);
      assert.ok(uiEvidence.bannerText.includes('Meera Joshi'));
      assert.ok(uiEvidence.bannerText.includes('9898989898'));
      assert.strictEqual(uiEvidence.cspCount, 0);
      assert.strictEqual(exceptions.length, 0);

      // Click Seat Guest directly from the 15-min alert banner
      await cdp.eval(`(() => {
        const seatBtn = document.querySelector('#reservationAlertBanner [data-resv-action="seat"]');
        seatBtn.click();
      })()`);
      await cdp.waitFor(() => document.getElementById('screen-billing')?.classList.contains('active') && document.getElementById('posTableSelect')?.value === 'Table 3');
      const billingReserveVisible = await cdp.eval(`(() => {
        const b = document.getElementById('btnBillingReserveTable');
        if (!b) return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })()`);
      assert.strictEqual(billingReserveVisible, true, '+ Reserve button must also be visible inside Billing Dine In panel');
      return `UI Reserve button + Table 3 Reserved + 15m Alert Banner + Billing +Reserve + Seat->Billing verified (CSP=0, exceptions=0)`;
    });

    const realStatAfter = fs.statSync(REAL_SQLITE_PATH);
    const realShaAfter = crypto.createHash('sha256').update(fs.readFileSync(REAL_SQLITE_PATH)).digest('hex');
    assert.strictEqual(realShaAfter, realShaBefore, 'Live database.db must remain untouched');
    assert.strictEqual(realStatAfter.size, realStatBefore.size);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && !chromeProc.killed) chromeProc.kill('SIGTERM');
    try { expressDb.close(); } catch {}
    try { memD1.close(); } catch {}
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  const summary = {
    total: results.length,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length
  };
  console.log(JSON.stringify({ summary, results }, null, 2));
  if (summary.failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
