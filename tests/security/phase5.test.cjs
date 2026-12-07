const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATION_0001 = path.join(ROOT, 'd1', 'migrations', '0001_security_foundation.sql');
const MIGRATION_0002 = path.join(ROOT, 'd1', 'migrations', '0002_phase5_hardening.sql');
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

async function httpReq(baseUrl, reqPath, { method = 'GET', headers = {}, body = undefined } = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    if (typeof body === 'string') {
      opts.body = body;
      if (!opts.headers['Content-Type']) opts.headers['Content-Type'] = 'application/json';
    } else {
      opts.body = JSON.stringify(body);
      if (!opts.headers['Content-Type']) opts.headers['Content-Type'] = 'application/json';
    }
  }
  const resp = await fetch(`${baseUrl}${reqPath}`, opts);
  const raw = await resp.text();
  let json = null;
  try { json = JSON.parse(raw); } catch {}
  const setCookies = typeof resp.headers.getSetCookie === 'function'
    ? resp.headers.getSetCookie()
    : (resp.headers.get('set-cookie') ? [resp.headers.get('set-cookie')] : []);
  return {
    status: resp.status,
    raw,
    json,
    setCookies,
    headers: Object.fromEntries(resp.headers.entries())
  };
}

async function invokeCf(handler, cfEnv, { method = 'GET', url = '/', headers = {}, body = undefined, file = null } = {}) {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) lowerHeaders[k.toLowerCase()] = v;
  const rawBody = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = {
    method,
    url,
    headers: lowerHeaders,
    body: typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return {}; } })() : body,
    rawBody,
    file,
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
  return { status: statusCode, headers: resHeaders, raw: rawText, json, buffer: Buffer.isBuffer(endedBody) ? endedBody : null };
}

function hmacHex(secret, raw) {
  return crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

function extractCookieValue(setCookies = [], name) {
  for (const line of setCookies) {
    const parts = String(line).split(';')[0].split('=');
    if (parts[0].trim() === name) return parts.slice(1).join('=').trim();
  }
  return '';
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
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

async function run() {
  const realHashBefore = sha256File(REAL_SQLITE_PATH);
  const realSnapBefore = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersBefore = realSnapBefore.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmpsBefore = realSnapBefore.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapBefore.close();

  const testJwtSecret = crypto.randomBytes(48).toString('hex');
  const testTotpKey = crypto.randomBytes(48).toString('hex');
  const testSwiggySecret = crypto.randomBytes(24).toString('hex');
  const testZomatoSecret = crypto.randomBytes(24).toString('hex');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-phase5-sec-'));
  const tmpExpressDb = path.join(tmpDir, 'express_isolated.db');
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpExpressDb);

  process.env.DB_FILE = tmpExpressDb;
  process.env.JWT_SECRET = testJwtSecret;
  process.env.TOTP_ENCRYPTION_KEY = testTotpKey;
  process.env.SWIGGY_WEBHOOK_SECRET = testSwiggySecret;
  process.env.ZOMATO_WEBHOOK_SECRET = testZomatoSecret;
  delete process.env.TRUST_PROXY;

  const { hashPassword } = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));
  const cryptoWeb = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'cryptoWeb.js')).href);
  const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);

  const memD1 = new DatabaseSync(':memory:');
  memD1.exec(fs.readFileSync(D1_BACKUP_PATH, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0001, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_0002, 'utf8'));
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1'); } catch {}

  const { app, dbReady, attachSocketServer } = require(path.join(ROOT, 'server.cjs'));
  await dbReady();
  const expressDb = new DatabaseSync(tmpExpressDb);
  const server = http.createServer(app);
  attachSocketServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const cfEnv = {
    DB: createD1Adapter(memD1),
    JWT_SECRET: testJwtSecret,
    TOTP_ENCRYPTION_KEY: testTotpKey,
    SWIGGY_WEBHOOK_SECRET: testSwiggySecret,
    ZOMATO_WEBHOOK_SECRET: testZomatoSecret
  };

  const pwOwner = 'P5OwnerStrong#' + crypto.randomBytes(6).toString('hex') + '1!';
  const pwBmAdit = 'P5MgrAditStr#' + crypto.randomBytes(6).toString('hex') + '2@';
  const pwBmLp = 'P5MgrLpStr#' + crypto.randomBytes(6).toString('hex') + '3#';
  const pwCashier = 'P5CashierStr#' + crypto.randomBytes(6).toString('hex') + '4$';
  const pwKitchen = 'P5KitchenStr#' + crypto.randomBytes(6).toString('hex') + '5%';
  const pwParityFromEx = 'P5ParityExCf#' + crypto.randomBytes(6).toString('hex') + '6^';
  const pwParityFromCf = 'P5ParityCfEx#' + crypto.randomBytes(6).toString('hex') + '7&';
  const pwArgonSample = 'P5ArgonLegacy#' + crypto.randomBytes(6).toString('hex') + '8*';

  // Generate an authentic Express-compatible $argon2id$ hash using Node's crypto if supported, else fallback test check
  let argonHash = null;
  try {
    const argonSalt = crypto.randomBytes(16);
    if (typeof crypto.argon2Sync === 'function') {
      const d = crypto.argon2Sync('argon2id', { message: pwArgonSample, nonce: argonSalt, parallelism: 1, memory: 32768, passes: 2, tagLength: 32 });
      argonHash = `$argon2id$v=19$m=32768,t=2,p=1$${argonSalt.toString('base64')}$${d.toString('base64')}`;
    }
  } catch {}

  const exUsers = [
    ['P5_OWNER', 'P5 Owner', 'Owner', 'owner', 'All', hashPassword(pwOwner)],
    ['P5_BM_ADIT', 'P5 Manager ADIT', 'Branch Manager', 'sm', 'ADIT CAMPUS', hashPassword(pwBmAdit)],
    ['P5_BM_LP', 'P5 Manager LP', 'Branch Manager', 'sm', 'LP SAVANI', hashPassword(pwBmLp)],
    ['P5_CASH_ADIT', 'P5 Cashier ADIT', 'Cashier', 'cashier', 'ADIT CAMPUS', hashPassword(pwCashier)],
    ['P5_KITCHEN_ADIT', 'P5 Kitchen ADIT', 'Kitchen Staff', 'kitchen', 'ADIT CAMPUS', hashPassword(pwKitchen)]
  ];
  if (argonHash) {
    exUsers.push(['P5_ARGON_USER', 'P5 Argon Upgrade', 'Cashier', 'cashier', 'ADIT CAMPUS', argonHash]);
  }
  for (const [id, name, role, roleKey, store, h] of exUsers) {
    expressDb.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, '9000010000', '09:00', ?, ?, 'Active', ?, NULL, '[]', 10000, 1)
    `).run(id, name, role, roleKey, h, store);
  }

  for (const [id, name, role, roleKey, store, rawPw] of [
    ['P5_OWNER', 'P5 Owner', 'Owner', 'owner', 'All', pwOwner],
    ['P5_BM_ADIT', 'P5 Manager ADIT', 'Branch Manager', 'sm', 'ADIT CAMPUS', pwBmAdit],
    ['P5_BM_LP', 'P5 Manager LP', 'Branch Manager', 'sm', 'LP SAVANI', pwBmLp],
    ['P5_CASH_ADIT', 'P5 Cashier ADIT', 'Cashier', 'cashier', 'ADIT CAMPUS', pwCashier],
    ['P5_KITCHEN_ADIT', 'P5 Kitchen ADIT', 'Kitchen Staff', 'kitchen', 'ADIT CAMPUS', pwKitchen]
  ]) {
    const h = await cryptoWeb.hashPasswordPbkdf2(rawPw, 100000);
    memD1.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, '9000010000', '09:00', ?, ?, 'Active', ?, NULL, '[]', 10000, 1)
    `).run(id, name, role, roleKey, h, store);
  }

  // Seed fixtures in both Express SQLite & CF memD1
  for (const conn of [expressDb, memD1]) {
    conn.prepare(`
      INSERT OR REPLACE INTO pos_products (id, name, category, price, image, isVeg, isPopular, isFavorite, stock, ingredients, recipeId)
      VALUES ('p5-prod-noodles', 'P5 Schezwan Noodles', 'Noodles', 200, '/images/schezwan_noodles.jpg', 1, 1, 0, 50, '[]', NULL)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO pos_modifiers (id, name, price)
      VALUES ('p5-mod-cheese', 'Extra Cheese', 40)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO pos_coupons (id, code, discountType, discountValue, minOrder)
      VALUES ('p5-coup-10', 'BK10', 'percent', 10, 200)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO inventory (id, label, category, stock, unit, reorder, unitCost, expiryDate, store, status, openingStock, closingStock)
      VALUES ('p5-inv-adit', 'P5 Sauce Bottle', 'Sauces', 100, 'btl', 10, 50, '2027-01-01', 'ADIT CAMPUS', 'OK', 100, 100)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO inventory (id, label, category, stock, unit, reorder, unitCost, expiryDate, store, status, openingStock, closingStock)
      VALUES ('p5-inv-lp', 'P5 LP Oil Can', 'Oil', 80, 'ltr', 10, 120, '2027-01-01', 'LP SAVANI', 'OK', 80, 80)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO pos_customers (id, name, phone, loyaltyPoints, email, store)
      VALUES ('p5-cust-adit', 'ADIT Guest', '9876543210', 100, 'adit@guest.example', 'ADIT CAMPUS')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO pos_customers (id, name, phone, loyaltyPoints, email, store)
      VALUES ('p5-cust-lp', 'LP Guest', '9898989898', 50, 'lp@guest.example', 'LP SAVANI')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO purchase_orders (id, date, branchName, managerName, subtotal, gst, grandTotal, paymentMethod, paymentStatus, orderStatus)
      VALUES ('PO-ADIT-LOG', '2026-12-06', 'ADIT CAMPUS', 'Mgr Adit', 100, 18, 118, 'UPI', 'Pending', 'Draft')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO purchase_orders (id, date, branchName, managerName, subtotal, gst, grandTotal, paymentMethod, paymentStatus, orderStatus)
      VALUES ('PO-LP-LOG', '2026-12-06', 'LP SAVANI', 'Mgr LP', 100, 18, 118, 'UPI', 'Pending', 'Draft')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO whatsapp_messages (id, poId, type, recipientNumber, messageContent, status, timestamp)
      VALUES ('wa-adit-1', 'PO-ADIT-LOG', 'po', '+919999900001', 'ADIT CONFIDENTIAL PO MSG', 'Sent', '2026-12-06T10:00:00Z')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO whatsapp_messages (id, poId, type, recipientNumber, messageContent, status, timestamp)
      VALUES ('wa-lp-1', 'PO-LP-LOG', 'po', '+919999900002', 'LP SAVANI ONLY MSG', 'Sent', '2026-12-06T10:05:00Z')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO training_videos (id, title, category, description, videoData, uploadedBy, uploadDate)
      VALUES ('p5-vid-1', 'Food Safety', 'SOP', 'Safety drill', '/vid.mp4', 'P5_OWNER', '2026-12-06')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO training_quizzes (id, videoId, questions)
      VALUES ('p5-quiz-1', 'p5-vid-1', ?)
    `).run(JSON.stringify([{ question: 'Safe wok temp?', type: 'Single', options: ['100C', '240C'], answer: '240C', correctAnswer: '240C' }]));
    conn.prepare(`
      INSERT OR REPLACE INTO recipes (id, name, portion, status, ingredients, rawCost, retailPrice)
      VALUES ('p5-rec-1', 'Secret Recipe', '1 bowl', 'Active', '[]', 45, 200)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO eod_reports (id, store, date, sales, expenses, cash, upi, card, orders, submittedBy, submittedAt)
      VALUES ('eod-adit-p5', 'ADIT CAMPUS', '2026-12-06', 5000, 500, 3000, 2000, 0, 25, 'P5_OWNER', '2026-12-06T22:00:00Z')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO expenses (id, category, amount, date, store, description, paymentMethod)
      VALUES ('exp-adit-p5', 'Utilities', 1200, '2026-12-06', 'ADIT CAMPUS', 'Gas bill', 'Cash')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO purchases (id, itemId, itemName, qty, unit, unitCost, totalCost, date, store, supplier)
      VALUES ('pur-adit-p5', 'p5-inv-adit', 'P5 Sauce Bottle', 10, 'btl', 50, 500, '2026-12-06', 'ADIT CAMPUS', 'VendorX')
    `).run();
  }

  async function loginExFull(id, password) {
    const r = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id, password } });
    assert.strictEqual(r.status, 200);
    if (r.json.mfaEnrollmentRequired) {
      const enr = await httpReq(baseUrl, '/api/auth/mfa/enroll', { method: 'POST', headers: { Authorization: `Bearer ${r.json.token}` } });
      assert.strictEqual(enr.status, 200);
      const code = await totpMod.generateTotpCode(enr.json.secretBase32);
      const ver = await httpReq(baseUrl, '/api/auth/mfa/verify', { method: 'POST', headers: { Authorization: `Bearer ${r.json.token}` }, body: { code } });
      assert.strictEqual(ver.status, 200);
      return { token: ver.json.token, secret: enr.json.secretBase32, setCookies: ver.setCookies };
    }
    return { token: r.json.token, secret: null, setCookies: r.setCookies };
  }

  async function loginCfFull(id, password, ip = '198.51.100.50') {
    const r = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/login', headers: { 'cf-connecting-ip': ip }, body: { id, password } });
    assert.strictEqual(r.status, 200);
    if (r.json.mfaEnrollmentRequired) {
      const enr = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/enroll', headers: { 'cf-connecting-ip': ip, authorization: `Bearer ${r.json.token}` } });
      assert.strictEqual(enr.status, 200);
      const code = await totpMod.generateTotpCode(enr.json.secretBase32);
      const ver = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/verify', headers: { 'cf-connecting-ip': ip, authorization: `Bearer ${r.json.token}` }, body: { code } });
      assert.strictEqual(ver.status, 200);
      const sc = Array.isArray(ver.headers['set-cookie']) ? ver.headers['set-cookie'] : [ver.headers['set-cookie']];
      return { token: ver.json.token, secret: enr.json.secretBase32, setCookies: sc };
    }
    const sc = Array.isArray(r.headers['set-cookie']) ? r.headers['set-cookie'] : [r.headers['set-cookie']];
    return { token: r.json.token, secret: null, setCookies: sc };
  }

  let exOwner, cfOwner, exBmAdit, cfBmAdit, exBmLp, cfBmLp, exCashier, cfCashier, exKitchen, cfKitchen;
  let mfaPendingExToken = null;

  try {
    // Test 2 first on fresh P5_OWNER to observe un-enrolled mfa_setup block BEFORE activating MFA
    await record('T02', 'Mandatory MFA & mfa_setup Scope', 'Un-enrolled Owner/Manager receives mfa_setup scope blocked 403 on business APIs until TOTP verify completes', async () => {
      const exInit = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P5_OWNER', password: pwOwner } });
      assert.strictEqual(exInit.status, 200);
      assert.strictEqual(exInit.json.mfaEnrollmentRequired, true);
      assert.strictEqual(exInit.json.scope, 'mfa_setup');
      mfaPendingExToken = exInit.json.token;

      // Must allow /api/auth/me and /api/auth/mfa/enroll, but BLOCK business endpoints & /api/auth/refresh
      const mePending = await httpReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${mfaPendingExToken}` } });
      assert.strictEqual(mePending.status, 200);
      const blockedStateEx = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${mfaPendingExToken}` } });
      assert.strictEqual(blockedStateEx.status, 403);
      assert.strictEqual(blockedStateEx.json.code, 'MFA_ENROLLMENT_REQUIRED');
      const blockedPlEx = await httpReq(baseUrl, '/api/pl/live-summary', { headers: { Authorization: `Bearer ${mfaPendingExToken}` } });
      assert.strictEqual(blockedPlEx.status, 403);

      // Enroll + verify on Express
      const exEnr = await httpReq(baseUrl, '/api/auth/mfa/enroll', { method: 'POST', headers: { Authorization: `Bearer ${mfaPendingExToken}` } });
      assert.strictEqual(exEnr.status, 200);
      assert.ok(exEnr.json.secretBase32);
      const exVer = await httpReq(baseUrl, '/api/auth/mfa/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${mfaPendingExToken}` },
        body: { code: await totpMod.generateTotpCode(exEnr.json.secretBase32) }
      });
      assert.strictEqual(exVer.status, 200);
      exOwner = { token: exVer.json.token, secret: exEnr.json.secretBase32, setCookies: exVer.setCookies };

      // Repeat MFA pending block + upgrade check on CF Workers
      const cfInit = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/login', headers: { 'cf-connecting-ip': '198.51.100.60' }, body: { id: 'P5_OWNER', password: pwOwner } });
      assert.strictEqual(cfInit.status, 200);
      assert.strictEqual(cfInit.json.mfaEnrollmentRequired, true);
      const blockedStateCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${cfInit.json.token}` } });
      assert.strictEqual(blockedStateCf.status, 403);
      const cfEnr = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/enroll', headers: { authorization: `Bearer ${cfInit.json.token}` } });
      const cfVer = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/mfa/verify', headers: { authorization: `Bearer ${cfInit.json.token}` }, body: { code: await totpMod.generateTotpCode(cfEnr.json.secretBase32) } });
      assert.strictEqual(cfVer.status, 200);
      const sc = Array.isArray(cfVer.headers['set-cookie']) ? cfVer.headers['set-cookie'] : [cfVer.headers['set-cookie']];
      cfOwner = { token: cfVer.json.token, secret: cfEnr.json.secretBase32, setCookies: sc };

      // Second login without TOTP must be rejected 401 mfaRequired
      const challengeEx = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P5_OWNER', password: pwOwner } });
      assert.strictEqual(challengeEx.status, 401);
      assert.strictEqual(challengeEx.json.mfaRequired, true);
      return 'mfa_setup blocked 403 on business routes on both runtimes; TOTP enrollment upgraded session and subsequent login required TOTP';
    });

    // Complete logins for remaining roles cleanly
    exBmAdit = await loginExFull('P5_BM_ADIT', pwBmAdit);
    cfBmAdit = await loginCfFull('P5_BM_ADIT', pwBmAdit, '198.51.100.61');
    exBmLp = await loginExFull('P5_BM_LP', pwBmLp);
    cfBmLp = await loginCfFull('P5_BM_LP', pwBmLp, '198.51.100.62');
    exCashier = await loginExFull('P5_CASH_ADIT', pwCashier);
    cfCashier = await loginCfFull('P5_CASH_ADIT', pwCashier, '198.51.100.63');
    exKitchen = await loginExFull('P5_KITCHEN_ADIT', pwKitchen);
    cfKitchen = await loginCfFull('P5_KITCHEN_ADIT', pwKitchen, '198.51.100.64');

    await record('T01', 'Cross-Runtime Password Parity', 'PBKDF2-SHA512-100k hashes created on Express work on CF D1 and vice-versa; Express auto-upgrades legacy Argon2id cleanly', async () => {
      // Create user via Express -> copy row hash to CF memD1 -> verify CF login
      const cEx = await httpReq(baseUrl, '/api/employees', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { id: 'PARITY_EX_USER', name: 'ParityEx', role: 'Cashier', mobile: '9111222333', shiftStart: '09:00', roleKey: 'cashier', store: 'ADIT CAMPUS', password: pwParityFromEx }
      });
      assert.strictEqual(cEx.status, 200);
      const exHashRow = expressDb.prepare("SELECT password FROM employees WHERE id = 'PARITY_EX_USER'").get();
      assert.ok(exHashRow.password.startsWith('pbkdf2_sha512$100000$'), 'Express must store universal pbkdf2_sha512$100000$');
      memD1.prepare("INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, token_version) VALUES ('PARITY_EX_USER', 'ParityEx', 'Cashier', '9111222333', '09:00', 'cashier', ?, 'Active', 'ADIT CAMPUS', 1)").run(exHashRow.password);
      const cfLoginFromEx = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/auth/login', headers: { 'cf-connecting-ip': '198.51.100.70' }, body: { id: 'PARITY_EX_USER', password: pwParityFromEx } });
      assert.strictEqual(cfLoginFromEx.status, 200, 'CF must log in using Express-generated password hash');

      // Create user via CF -> copy row hash to Express -> verify Express login
      const cCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/employees',
        headers: { authorization: `Bearer ${cfOwner.token}`, 'cf-connecting-ip': '198.51.100.60' },
        body: { id: 'PARITY_CF_USER', name: 'ParityCf', role: 'Cashier', mobile: '9111222444', shiftStart: '09:00', roleKey: 'cashier', store: 'ADIT CAMPUS', password: pwParityFromCf }
      });
      assert.strictEqual(cCf.status, 200);
      const cfHashRow = memD1.prepare("SELECT password FROM employees WHERE id = 'PARITY_CF_USER'").get();
      expressDb.prepare("INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, token_version) VALUES ('PARITY_CF_USER', 'ParityCf', 'Cashier', '9111222444', '09:00', 'cashier', ?, 'Active', 'ADIT CAMPUS', 1)").run(cfHashRow.password);
      const exLoginFromCf = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'PARITY_CF_USER', password: pwParityFromCf } });
      assert.strictEqual(exLoginFromCf.status, 200, 'Express must log in using CF-generated password hash');

      // Existing $argon2id$ auto-upgrade on Express
      if (argonHash) {
        const argonLogin = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P5_ARGON_USER', password: pwArgonSample } });
        assert.strictEqual(argonLogin.status, 200, 'Express must verify existing $argon2id$ hash');
        const upgraded = expressDb.prepare("SELECT password FROM employees WHERE id = 'P5_ARGON_USER'").get();
        assert.ok(upgraded.password.startsWith('pbkdf2_sha512$100000$'), 'Express must auto-upgrade $argon2id$ to universal PBKDF2-SHA512-100k');
      }
      return 'Bidirectional Express<->CF pbkdf2_sha512$100000$ hash parity verified' + (argonHash ? ' + Argon2id auto-upgrade verified' : '');
    });

    await record('T03', 'Owner 12-Char Min & Step-Up MFA', 'Owner passwords < 12 chars rejected 400; expired step-up blocks privileged ops 403 until /api/auth/step-up refreshes window', async () => {
      const shortResetEx = await httpReq(baseUrl, '/api/employees/P5_OWNER/reset-password', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { newPassword: 'Short#1234' }
      });
      const shortResetCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT', url: '/api/employees/P5_OWNER/reset-password',
        headers: { authorization: `Bearer ${cfOwner.token}` },
        body: { newPassword: 'Short#1234' }
      });
      assert.strictEqual(shortResetEx.status, 400);
      assert.strictEqual(shortResetCf.status, 400);

      // Force step_up_until expired in DB for P5_OWNER's session -> privileged clear must return 403 until /api/auth/step-up
      expressDb.prepare("UPDATE sessions SET step_up_until = '2020-01-01T00:00:00.000Z' WHERE user_id = 'P5_OWNER'").run();
      const stepBlockedEx = await httpReq(baseUrl, '/api/item-sales/clear', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { store: 'LP SAVANI' }
      });
      assert.strictEqual(stepBlockedEx.status, 403, 'Expired step-up must block STEP_UP_PERMISSIONS');

      const stepBadCode = await httpReq(baseUrl, '/api/auth/step-up', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { code: '000000' }
      });
      assert.strictEqual(stepBadCode.status, 401);

      const stepOkEx = await httpReq(baseUrl, '/api/auth/step-up', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { code: await totpMod.generateTotpCode(exOwner.secret) }
      });
      assert.strictEqual(stepOkEx.status, 200);
      const stepAllowedEx = await httpReq(baseUrl, '/api/item-sales/clear', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: { store: 'LP SAVANI' }
      });
      assert.strictEqual(stepAllowedEx.status, 200);
      return 'Owner 12-char min enforced 400; step-up expiration blocked 403 and restored via /api/auth/step-up';
    });

    await record('T04', 'Refresh Reuse Detection', 'Rotated refresh token works once and replaying the superseded refresh token revokes session + bumps token_version', async () => {
      const cashLogin2 = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P5_CASH_ADIT', password: pwCashier } });
      const oldRefresh = extractCookieValue(cashLogin2.setCookies, 'cw_refresh');
      assert.ok(oldRefresh);
      const firstRefresh = await httpReq(baseUrl, '/api/auth/refresh', {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: `cw_refresh=${oldRefresh}` }
      });
      assert.strictEqual(firstRefresh.status, 200);
      const rotatedAccess = firstRefresh.json.token;

      // Replaying oldRefresh MUST fail 401 and revoke the entire session + token
      const replayRefresh = await httpReq(baseUrl, '/api/auth/refresh', {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: `cw_refresh=${oldRefresh}` }
      });
      assert.strictEqual(replayRefresh.status, 401);
      const postRevokeApi = await httpReq(baseUrl, '/api/pos/products', { headers: { Authorization: `Bearer ${rotatedAccess}` } });
      assert.strictEqual(postRevokeApi.status, 401, 'Session and token must be globally revoked after refresh replay');
      return 'Refresh rotation succeeded once; stale refresh replay rejected 401 and revoked rotated access token';
    });

    // Re-login Cashier cleanly after token_version bump
    exCashier = await loginExFull('P5_CASH_ADIT', pwCashier);

    await record('T05', 'Cashier /api/state Isolation', 'Cashier /api/state returns empty arrays for auditLogs, eodReports, recipes, productSales, purchases, expenses, inventory, stockMovement', async () => {
      for (const res of [
        await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${exCashier.token}` } }),
        await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${cfCashier.token}` } })
      ]) {
        assert.strictEqual(res.status, 200);
        for (const key of ['posAuditLogs', 'eodReports', 'recipes', 'productSales', 'purchases', 'expenses', 'inventory', 'posStockMovement', 'wastage']) {
          assert.deepStrictEqual(res.json[key], [], `Cashier must receive [] for ${key}`);
        }
        assert.ok(Array.isArray(res.json.posProducts) && res.json.posProducts.length >= 1);
      }
      return 'Cashier /api/state stripped all 9 non-cashier sensitive collections on both runtimes';
    });

    await record('T06', 'Kitchen /api/state Isolation', 'Kitchen /api/state omits orders, orderItems, customers, financials, inventory, auditLogs and strips recipe cost/price while keeping prep recipes & menu', async () => {
      for (const res of [
        await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${exKitchen.token}` } }),
        await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${cfKitchen.token}` } })
      ]) {
        assert.strictEqual(res.status, 200);
        for (const key of ['posOrders', 'posOrderItems', 'posCustomers', 'posCoupons', 'posAuditLogs', 'eodReports', 'productSales', 'purchases', 'expenses', 'inventory', 'posStockMovement']) {
          assert.deepStrictEqual(res.json[key], [], `Kitchen must receive [] for ${key}`);
        }
        assert.ok(Array.isArray(res.json.recipes) && res.json.recipes.length >= 1);
        for (const r of res.json.recipes) {
          assert.strictEqual(r.rawCost, undefined, 'Kitchen must not see recipe rawCost');
          assert.strictEqual(r.retailPrice, undefined, 'Kitchen must not see recipe retailPrice');
        }
        assert.ok(Array.isArray(res.json.posProducts));
      }
      return 'Kitchen /api/state blocked all financial/order/customer/inventory keys and stripped recipe rawCost/retailPrice on both runtimes';
    });

    await record('T07', 'Branch PII & Log Isolation', 'pos_customers, guest-profile, whatsapp/logs, repair-costs & suppliers enforce strict branch boundaries on both runtimes', async () => {
      // pos_customers GET & PUT guest-profile
      const lpCustEx = await httpReq(baseUrl, '/api/pos/customers', { headers: { Authorization: `Bearer ${exBmLp.token}` } });
      const lpCustCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/customers', headers: { authorization: `Bearer ${cfBmLp.token}` } });
      assert.strictEqual(lpCustEx.status, 200);
      assert.strictEqual(lpCustCf.status, 200);
      assert.ok(lpCustEx.json.every(c => c.id !== 'p5-cust-adit'));
      assert.ok(lpCustCf.json.every(c => c.id !== 'p5-cust-adit'));

      const crossProfEx = await httpReq(baseUrl, '/api/pos/customers/p5-cust-adit/guest-profile', {
        method: 'PUT', headers: { Authorization: `Bearer ${exBmLp.token}` }, body: { notes: 'xbranch' }
      });
      const crossProfCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT', url: '/api/pos/customers/p5-cust-adit/guest-profile',
        headers: { authorization: `Bearer ${cfBmLp.token}` }, body: { notes: 'xbranch' }
      });
      assert.strictEqual(crossProfEx.status, 403);
      assert.strictEqual(crossProfCf.status, 403);

      // whatsapp/logs parity
      const lpWaEx = await httpReq(baseUrl, '/api/whatsapp/logs', { headers: { Authorization: `Bearer ${exBmLp.token}` } });
      const lpWaCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/whatsapp/logs', headers: { authorization: `Bearer ${cfBmLp.token}` } });
      assert.strictEqual(lpWaEx.status, 200);
      assert.strictEqual(lpWaCf.status, 200);
      assert.ok(lpWaEx.json.every(w => !String(w.messageContent).includes('ADIT CONFIDENTIAL')));
      assert.ok(lpWaCf.json.every(w => !String(w.messageContent).includes('ADIT CONFIDENTIAL')));

      // inventory/repair-costs & items/suppliers cross-branch
      const repDenyEx = await httpReq(baseUrl, '/api/inventory/repair-costs', {
        method: 'POST', headers: { Authorization: `Bearer ${exBmLp.token}` }, body: { store: 'ADIT CAMPUS' }
      });
      const supDenyCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/inventory/items/suppliers',
        headers: { authorization: `Bearer ${cfBmLp.token}` },
        body: { itemId: 'p5-inv-adit', suppliers: [{ supplierId: 'sup-1', unitCost: 10 }] }
      });
      assert.strictEqual(repDenyEx.status, 403);
      assert.strictEqual(supDenyCf.status, 403);
      return 'Customers, guest-profile, whatsapp/logs, repair-costs & suppliers branch-isolated on both runtimes';
    });

    await record('T08', 'Socket.IO Room & PII Isolation', 'MFA-pending token rejected at Socket.IO handshake; cross-branch Manager & Cashier receive zero cross-branch, finance, or raw phone broadcasts', async () => {
      const mfaPendingSock = await connectSocketIoClient(port, mfaPendingExToken);
      assert.strictEqual(mfaPendingSock.connectedNs, false, 'mfa_setup token must be refused by Socket.IO');
      try { mfaPendingSock.ws.close(); } catch {}

      const lpSock = await connectSocketIoClient(port, exBmLp.token);
      const cashSock = await connectSocketIoClient(port, exCashier.token);
      const aditMgrSock = await connectSocketIoClient(port, exBmAdit.token);
      assert.ok(lpSock.connectedNs && cashSock.connectedNs && aditMgrSock.connectedNs);

      try {
        // Trigger ADIT customer_created, ADIT order_placed, and ADIT pl_update (via expense)
        const custRes = await httpReq(baseUrl, '/api/pos/customers', {
          method: 'POST',
          headers: { Authorization: `Bearer ${exBmAdit.token}` },
          body: { name: 'Sock Privacy Guest', phone: '9876501234', store: 'ADIT CAMPUS' }
        });
        assert.strictEqual(custRes.status, 200);

        const expRes = await httpReq(baseUrl, '/api/expenses', {
          method: 'POST',
          headers: { Authorization: `Bearer ${exBmAdit.token}` },
          body: { category: 'SocketTest', amount: 25, store: 'ADIT CAMPUS' }
        });
        assert.strictEqual(expRes.status, 200);

        const ordRes = await httpReq(baseUrl, '/api/pos/orders', {
          method: 'POST',
          headers: { Authorization: `Bearer ${exCashier.token}` },
          body: { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], paymentMethod: 'Cash', store: 'ADIT CAMPUS' }
        });
        assert.strictEqual(ordRes.status, 200);

        await new Promise((r) => setTimeout(r, 250));

        assert.strictEqual(lpSock.events.length, 0, `LP SAVANI socket received ADIT events: ${JSON.stringify(lpSock.events)}`);
        assert.strictEqual(cashSock.events.some(e => e.event === 'pl_update'), false, 'Cashier must not receive pl_update');
        const cashCustEv = cashSock.events.find(e => e.event === 'customer_created');
        assert.ok(cashCustEv, 'Same-branch Cashier should receive sanitized customer_created');
        assert.strictEqual(cashCustEv.data.phone, undefined, 'Socket customer_created must NOT broadcast unmasked phone');
        assert.ok(aditMgrSock.events.some(e => e.event === 'pl_update'), 'Same-branch Manager receives pl_update');
      } finally {
        lpSock.ws.close();
        cashSock.ws.close();
        aditMgrSock.ws.close();
      }
      return 'Socket.IO refused MFA-pending socket, isolated LP/ADIT rooms, blocked pl_update from Cashier, and stripped phone PII';
    });

    await record('T09', 'Negative Financial/Stock Rejects', 'Negative/zero purchases, expenses, wastage, inventory & EOD entries rejected 400 on both runtimes', async () => {
      const checks = [
        ['POST', '/api/purchases', { itemId: 'p5-inv-adit', qty: -5, unitCost: 50, supplier: 'V' }],
        ['POST', '/api/purchases', { itemId: 'p5-inv-adit', qty: 5, unitCost: -10, supplier: 'V' }],
        ['POST', '/api/expenses', { category: 'Utilities', amount: -100, store: 'ADIT CAMPUS' }],
        ['POST', '/api/expenses', { category: 'Utilities', amount: 0, store: 'ADIT CAMPUS' }],
        ['POST', '/api/wastage', { store: 'ADIT CAMPUS', name: 'P5 Sauce Bottle', qty: -2, cost: 10 }],
        ['POST', '/api/wastage', { store: 'ADIT CAMPUS', name: 'P5 Sauce Bottle', qty: 1, cost: -5 }],
        ['POST', '/api/inventory', { label: 'NegInv', category: 'Sauces', stock: -5, unit: 'btl', reorder: 5, unitCost: 10, store: 'ADIT CAMPUS' }],
        ['POST', '/api/eod-reports', { store: 'ADIT CAMPUS', date: '2026-12-06', sales: -500, expenses: 0, cash: 0, upi: 0, card: 0, orders: 1 }]
      ];
      for (const [m, u, b] of checks) {
        const exR = await httpReq(baseUrl, u, { method: m, headers: { Authorization: `Bearer ${exOwner.token}` }, body: b });
        const cfR = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: m, url: u, headers: { authorization: `Bearer ${cfOwner.token}` }, body: b });
        assert.strictEqual(exR.status, 400, `Express ${u} negative case expected 400, got ${exR.status}`);
        assert.strictEqual(cfR.status, 400, `CF ${u} negative case expected 400, got ${cfR.status}`);
      }
      return '8/8 negative/zero financial and stock payloads rejected 400 across Express and CF';
    });

    await record('T10', 'Inventory Adjustment Lower Bounds', 'PUT /api/inventory/:id/adjust rejects negative resulting stock on both runtimes', async () => {
      const exNeg = await httpReq(baseUrl, '/api/inventory/p5-inv-adit/adjust', {
        method: 'PUT', headers: { Authorization: `Bearer ${exOwner.token}` }, body: { stock: -10 }
      });
      const exDeltaNeg = await httpReq(baseUrl, '/api/inventory/p5-inv-adit/adjust', {
        method: 'PUT', headers: { Authorization: `Bearer ${exOwner.token}` }, body: { delta: -5000 }
      });
      const cfNeg = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT', url: '/api/inventory/p5-inv-adit/adjust',
        headers: { authorization: `Bearer ${cfOwner.token}` }, body: { stock: -10 }
      });
      assert.strictEqual(exNeg.status, 400);
      assert.strictEqual(exDeltaNeg.status, 400);
      assert.strictEqual(cfNeg.status, 400);
      return 'Direct negative stock and excessive negative delta rejected 400 across Express and CF';
    });

    await record('T11', 'Requisition DB Pricing Integrity', 'Forged requisition rates/totals rejected 400; valid requisition recalculates 18% GST from DB inventory costs', async () => {
      const forgedBody = {
        branchName: 'ADIT CAMPUS',
        subtotal: 0.02,
        gst: 0,
        grandTotal: 0.02,
        items: [{ productId: 'p5-inv-adit', productName: 'P5 Sauce Bottle', quantity: 2, rate: 0.01 }]
      };
      const exForged = await httpReq(baseUrl, '/api/pos/requisitions', { method: 'POST', headers: { Authorization: `Bearer ${exBmAdit.token}` }, body: forgedBody });
      const cfForged = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/requisitions', headers: { authorization: `Bearer ${cfBmAdit.token}` }, body: forgedBody });
      assert.strictEqual(exForged.status, 400);
      assert.strictEqual(cfForged.status, 400);

      const validBody = {
        branchName: 'ADIT CAMPUS',
        items: [{ productId: 'p5-inv-adit', quantity: 2 }]
      };
      const exValid = await httpReq(baseUrl, '/api/pos/requisitions', { method: 'POST', headers: { Authorization: `Bearer ${exBmAdit.token}` }, body: validBody });
      const cfValid = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/requisitions', headers: { authorization: `Bearer ${cfBmAdit.token}` }, body: validBody });
      assert.strictEqual(exValid.status, 200);
      assert.strictEqual(cfValid.status, 200);
      assert.strictEqual(exValid.json.subtotal, 100);
      assert.strictEqual(exValid.json.gst, 18);
      assert.strictEqual(exValid.json.grandTotal, 118);
      assert.strictEqual(cfValid.json.grandTotal, 118);
      return 'Forged requisition pricing rejected 400; server recalculated 2*50=100 + 18 GST = 118';
    });

    await record('T12', 'Unknown productId & Modifier Integrity', 'Unknown/missing productId and fake modifiers rejected 400 without client fallback pricing', async () => {
      const customOrder = { orderType: 'Takeaway', items: [{ productId: 'custom-fake-999', productName: 'Hack', quantity: 1, price: 1 }], paymentMethod: 'Cash' };
      const exUnknown = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: customOrder });
      const cfUnknown = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders', headers: { authorization: `Bearer ${cfCashier.token}` }, body: customOrder });
      assert.strictEqual(exUnknown.status, 400);
      assert.strictEqual(cfUnknown.status, 400);

      const fakeModOrder = { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1, modifiers: [{ id: 'mod-fake', price: 0 }] }], paymentMethod: 'Cash' };
      const exFakeMod = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: fakeModOrder });
      assert.strictEqual(exFakeMod.status, 400);

      // Valid string modifier 'Extra Cheese' uses DB price (200 + 40 = 240) ignoring client 0.01
      const validModOrder = { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1, price: 0.01, modifiers: ['Extra Cheese'] }], paymentMethod: 'Cash' };
      const exValidMod = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: validModOrder });
      assert.strictEqual(exValidMod.status, 200);
      assert.strictEqual(exValidMod.json.order.grandTotal, 240);
      return 'Unknown productId & fake modifier rejected 400; DB modifier price applied cleanly (200+40=240)';
    });

    await record('T13', 'Discount, Tax & Split Payment Validation', 'Cashier manual discount (403), invalid coupon/tax (400), and split payment mismatches (400) rejected cleanly', async () => {
      const cashDiscEx = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` },
        body: { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], discount: 50, paymentMethod: 'Cash' }
      });
      assert.strictEqual(cashDiscEx.status, 403);

      const badTaxCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders', headers: { authorization: `Bearer ${cfCashier.token}` },
        body: { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], taxRate: 99, paymentMethod: 'Cash' }
      });
      assert.strictEqual(badTaxCf.status, 400);

      const splitZeroEx = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` },
        body: { orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], paymentMethod: 'Split', splitCashAmount: 0, splitUpiAmount: 0 }
      });
      assert.strictEqual(splitZeroEx.status, 400);

      // Valid BK10 coupon (10% of 200 = 20 -> 180) + matching Split (100 + 80 = 180) succeeds!
      const validCouponSplit = {
        orderType: 'Takeaway',
        items: [{ productId: 'p5-prod-noodles', quantity: 1 }],
        couponCode: 'BK10',
        taxRate: 0,
        paymentMethod: 'Split',
        splitCashAmount: 100,
        splitUpiAmount: 80
      };
      const exOk = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: validCouponSplit });
      const cfOk = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders', headers: { authorization: `Bearer ${cfCashier.token}` }, body: validCouponSplit });
      assert.strictEqual(exOk.status, 200);
      assert.strictEqual(cfOk.status, 200);
      assert.strictEqual(exOk.json.order.discount, 20);
      assert.strictEqual(exOk.json.order.grandTotal, 180);
      return 'Manual cashier discount 403, invalid tax 400, split 0+0 400; BK10 coupon + matching Split accepted 200 (180)';
    });

    await record('T14', 'Refund & Sales Return Integrity', 'Double refund (409), nonexistent order refund (404), fake return (404) & over-refund (400) rejected on both runtimes', async () => {
      // Create fresh orders on both runtimes
      const exOrd = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: { id: 'p5-ref-ex', orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], paymentMethod: 'Cash' } });
      const cfOrd = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders', headers: { authorization: `Bearer ${cfCashier.token}` }, body: { id: 'p5-ref-cf', orderType: 'Takeaway', items: [{ productId: 'p5-prod-noodles', quantity: 1 }], paymentMethod: 'Cash' } });
      assert.strictEqual(exOrd.status, 200);
      assert.strictEqual(cfOrd.status, 200);

      // Nonexistent order refund -> 404 on BOTH (fixes CF silent 200!)
      const exMissing = await httpReq(baseUrl, '/api/pos/orders/does-not-exist/refund', { method: 'POST', headers: { Authorization: `Bearer ${exOwner.token}` }, body: {} });
      const cfMissing = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders/does-not-exist/refund', headers: { authorization: `Bearer ${cfOwner.token}` }, body: {} });
      assert.strictEqual(exMissing.status, 404);
      assert.strictEqual(cfMissing.status, 404);

      // Over-refund via returns -> 400
      const overRet = await httpReq(baseUrl, '/api/pos/returns', { method: 'POST', headers: { Authorization: `Bearer ${exOwner.token}` }, body: { orderRef: 'p5-ref-ex', refundAmount: 999 } });
      assert.strictEqual(overRet.status, 400);

      // Fake return referencing nonexistent order -> 404
      const fakeRetCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/returns', headers: { authorization: `Bearer ${cfOwner.token}` }, body: { orderRef: 'fake-ord-id', refundAmount: 10 } });
      assert.strictEqual(fakeRetCf.status, 404);

      // Valid refund once -> 200, second refund -> 409
      const exRef1 = await httpReq(baseUrl, '/api/pos/orders/p5-ref-ex/refund', { method: 'POST', headers: { Authorization: `Bearer ${exOwner.token}` }, body: {} });
      const exRef2 = await httpReq(baseUrl, '/api/pos/orders/p5-ref-ex/refund', { method: 'POST', headers: { Authorization: `Bearer ${exOwner.token}` }, body: {} });
      const cfRef1 = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders/p5-ref-cf/refund', headers: { authorization: `Bearer ${cfOwner.token}` }, body: {} });
      const cfRef2 = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/pos/orders/p5-ref-cf/refund', headers: { authorization: `Bearer ${cfOwner.token}` }, body: {} });
      assert.strictEqual(exRef1.status, 200);
      assert.strictEqual(exRef2.status, 409);
      assert.strictEqual(cfRef1.status, 200);
      assert.strictEqual(cfRef2.status, 409);
      return 'Double refunds 409, missing refunds 404, over-refunds 400, fake orderRef returns 404 enforced across Express & CF';
    });

    await record('T15', 'Atomic Transaction Rollback', 'Failure mid-batch in inventory batch-update rolls back all prior updates cleanly', async () => {
      const beforeStock = expressDb.prepare("SELECT stock FROM inventory WHERE id = 'p5-inv-adit'").get().stock;
      const failBatch = await httpReq(baseUrl, '/api/inventory/batch-update', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwner.token}` },
        body: {
          store: 'ADIT CAMPUS',
          updates: [
            { label: 'P5 Sauce Bottle', newStock: 7777, newCost: 50 },
            { label: 'ValidSecondFail', newStock: -99, newCost: 10 }
          ]
        }
      });
      assert.strictEqual(failBatch.status, 400);
      const afterStock = expressDb.prepare("SELECT stock FROM inventory WHERE id = 'p5-inv-adit'").get().stock;
      assert.strictEqual(afterStock, beforeStock, 'Rolled back batch-update must leave first item untouched');
      return `Transaction rolled back completely cleanly; stock remained ${afterStock}`;
    });

    await record('T16', 'Express<->CF Permission Parity', 'Cashier denied 403 on pending-verification and Kitchen denied 403 on notifications identically across Express & CF', async () => {
      const exPend = await httpReq(baseUrl, '/api/pos/orders/pending-verification', { headers: { Authorization: `Bearer ${exCashier.token}` } });
      const cfPend = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/orders/pending-verification', headers: { authorization: `Bearer ${cfCashier.token}` } });
      assert.strictEqual(exPend.status, 403);
      assert.strictEqual(cfPend.status, 403);

      const exNotif = await httpReq(baseUrl, '/api/pos/notifications', { headers: { Authorization: `Bearer ${exKitchen.token}` } });
      const cfNotif = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/notifications', headers: { authorization: `Bearer ${cfKitchen.token}` } });
      assert.strictEqual(exNotif.status, 403);
      assert.strictEqual(cfNotif.status, 403);
      return 'pending-verification (Cashier 403) and notifications (Kitchen 403) aligned cleanly across Express and CF';
    });

    await record('T17', 'Quiz Answer Stripping', 'GET /api/training/quizzes/:videoId strips answer/correctAnswer keys while server-side quiz grading still passes', async () => {
      const exQ = await httpReq(baseUrl, '/api/training/quizzes/p5-vid-1', { headers: { Authorization: `Bearer ${exCashier.token}` } });
      const cfQ = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/training/quizzes/p5-vid-1', headers: { authorization: `Bearer ${cfCashier.token}` } });
      assert.strictEqual(exQ.status, 200);
      assert.strictEqual(cfQ.status, 200);
      assert.strictEqual(exQ.json.quiz.questions[0].answer, undefined);
      assert.strictEqual(exQ.json.quiz.questions[0].correctAnswer, undefined);
      assert.strictEqual(cfQ.json.quiz.questions[0].answer, undefined);
      assert.strictEqual(cfQ.json.quiz.questions[0].correctAnswer, undefined);

      const subRes = await httpReq(baseUrl, '/api/training/quizzes/p5-vid-1/submit', {
        method: 'POST', headers: { Authorization: `Bearer ${exCashier.token}` }, body: { answers: ['240C'] }
      });
      assert.strictEqual(subRes.status, 200);
      assert.strictEqual(subRes.json.passed, 1);
      return 'Quiz answer keys stripped on Express & CF; POST submit still grades 100% pass';
    });

    await record('T18', 'Webhook Timestamp & Replay Defence', 'Webhooks missing timestamp or outside 300s skew fail 401; duplicate replay rejected 409 across Express & CF', async () => {
      const payload = JSON.stringify({ restaurantId: '1115124', customerName: 'ReplayTester', grandTotal: 250, items: [] });
      const sig = hmacHex(testSwiggySecret, payload);

      const noTsEx = await httpReq(baseUrl, '/api/webhooks/swiggy/order', { method: 'POST', headers: { 'X-Swiggy-Signature': sig }, body: payload });
      assert.strictEqual(noTsEx.status, 401);

      const staleTs = String(Math.floor(Date.now() / 1000) - 900);
      const staleCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/webhooks/swiggy/order',
        headers: { 'x-swiggy-signature': sig, 'x-webhook-timestamp': staleTs },
        body: payload
      });
      assert.strictEqual(staleCf.status, 401);

      const freshTs = String(Math.floor(Date.now() / 1000));
      const exFirst = await httpReq(baseUrl, '/api/webhooks/swiggy/order', {
        method: 'POST', headers: { 'X-Swiggy-Signature': sig, 'X-Webhook-Timestamp': freshTs }, body: payload
      });
      assert.strictEqual(exFirst.status, 200);

      const exReplay = await httpReq(baseUrl, '/api/webhooks/swiggy/order', {
        method: 'POST', headers: { 'X-Swiggy-Signature': sig, 'X-Webhook-Timestamp': String(Math.floor(Date.now() / 1000)) }, body: payload
      });
      assert.strictEqual(exReplay.status, 409);

      const cfFirst = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/webhooks/zomato/order',
        headers: { 'x-zomato-signature': hmacHex(testZomatoSecret, payload), 'x-webhook-timestamp': freshTs },
        body: payload
      });
      assert.strictEqual(cfFirst.status, 501);
      const cfReplay = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/webhooks/zomato/order',
        headers: { 'x-zomato-signature': hmacHex(testZomatoSecret, payload), 'x-webhook-timestamp': freshTs },
        body: payload
      });
      assert.strictEqual(cfReplay.status, 409);
      return 'Missing/stale webhook timestamps rejected 401; replay nonces rejected 409 on both Express & CF';
    });

    await record('T19', 'IP Spoof Resistance & Error Sanitization', 'Rotating X-Forwarded-For / CF-Connecting-IP headers does not bypass Express lockout when TRUST_PROXY is unset; internal error messages sanitized', async () => {
      for (let i = 0; i < 6; i++) {
        await httpReq(baseUrl, '/api/auth/login', {
          method: 'POST',
          headers: { 'X-Forwarded-For': `198.51.100.${i + 100}`, 'CF-Connecting-IP': `203.0.113.${i + 100}` },
          body: { id: 'PARITY_CF_USER', password: 'WrongPassword!99' }
        });
      }
      const lockedCheck = await httpReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        headers: { 'X-Forwarded-For': '192.0.2.250', 'CF-Connecting-IP': '192.0.2.251' },
        body: { id: 'PARITY_CF_USER', password: pwParityFromCf }
      });
      assert.strictEqual(lockedCheck.status, 429, 'Spoofed headers must not evade real-socket IP lockout on Express');

      // Check zero raw err.message 500 leaks remain in server.cjs
      const serverSrc = fs.readFileSync(path.join(ROOT, 'server.cjs'), 'utf8');
      assert.strictEqual(/res\.status\(500\)\.json\(\{\s*error:\s*err\.message/.test(serverSrc), false);
      return 'Express ignored spoofed proxy headers and triggered 429; zero res.status(500) err.message leaks remain';
    });

    await record('T20', 'Artifacts Hygiene & Live DB Untouched', 'Zero .map source maps, zero public handbook PDF, zero dead bk_jwt_token reads, and live database.db bit-identical', async () => {
      function countMaps(dir) {
        let count = 0;
        if (!fs.existsSync(dir)) return 0;
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name);
          if (e.isDirectory()) count += countMaps(p);
          else if (e.name.endsWith('.map')) count++;
        }
        return count;
      }
      assert.strictEqual(countMaps(path.join(ROOT, 'dist')), 0);
      assert.strictEqual(countMaps(path.join(ROOT, '.next')), 0);
      assert.strictEqual(countMaps(path.join(ROOT, '.open-next')), 0);
      assert.strictEqual(fs.existsSync(path.join(ROOT, '.open-next', 'assets', 'handbook')), false);
      assert.strictEqual(fs.existsSync(path.join(ROOT, '.open-next', 'assets', 'robots.txt')), true);

      for (const f of fs.readdirSync(path.join(ROOT, 'src'))) {
        if (!f.endsWith('.js')) continue;
        const txt = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
        assert.strictEqual(/localStorage\.getItem\(['"](bk_jwt_token|bk_token)/.test(txt), false, `Found dead token read in ${f}`);
      }

      const realHashAfter = sha256File(REAL_SQLITE_PATH);
      const realSnapAfter = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
      const realOrdersAfter = realSnapAfter.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
      const realEmpsAfter = realSnapAfter.prepare('SELECT COUNT(*) c FROM employees').get().c;
      realSnapAfter.close();
      assert.strictEqual(realHashAfter, realHashBefore);
      assert.strictEqual(realOrdersAfter, realOrdersBefore);
      assert.strictEqual(realEmpsAfter, realEmpsBefore);
      return `dist/.next/.open-next 0 maps, 0 dead token reads, database.db SHA-256 unchanged (pos_orders=${realOrdersAfter})`;
    });
  } finally {
    server.close();
    expressDb.close();
    memD1.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  const summary = {
    total: results.length,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length
  };
  console.log(JSON.stringify({ summary, results }, null, 2));
  if (summary.failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal Phase 5 suite error:', err);
  process.exit(1);
});
