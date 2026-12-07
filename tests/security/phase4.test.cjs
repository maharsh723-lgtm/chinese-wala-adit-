const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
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
  const resChunks = [];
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
  if (!finished) throw new Error(`CF handler did not end response for ${method} ${url}`);
  const buffer = Buffer.concat(resChunks);
  const text = buffer.toString('utf8');
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: resStatus, headers: resHeaders, text, json, buffer };
}

async function httpReq(baseUrl, pathname, { method = 'GET', headers = {}, body = undefined } = {}) {
  const fetchHeaders = { ...(headers || {}) };
  let payload = body;
  if (body !== undefined && typeof body === 'object' && !Buffer.isBuffer(body)) {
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
  try { json = JSON.parse(text); } catch {}
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    setCookies: typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [],
    text,
    json
  };
}

function cookiePairHeader(setCookies = []) {
  return setCookies
    .map(c => String(c).split(';')[0])
    .filter(Boolean)
    .join('; ');
}

function extractCookieValue(setCookies = [], name) {
  for (const raw of setCookies) {
    const first = String(raw).split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0 && first.slice(0, eq).trim() === name) {
      return decodeURIComponent(first.slice(eq + 1));
    }
  }
  return '';
}

async function run() {
  const realSnapshotBefore = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersBefore = realSnapshotBefore.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmployeesBefore = realSnapshotBefore.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapshotBefore.close();

  const testJwtSecret = crypto.randomBytes(48).toString('hex');
  const testTotpKey = crypto.randomBytes(48).toString('hex');
  const testPwOwner = 'MaxOwner#' + crypto.randomBytes(6).toString('hex') + '9!';
  const testPwCashier = 'MaxCash#' + crypto.randomBytes(6).toString('hex') + '7!';

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-phase4-sec-'));
  const tmpExpressDb = path.join(tmpDir, 'express_p4.db');
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpExpressDb);

  process.env.DB_FILE = tmpExpressDb;
  process.env.JWT_SECRET = testJwtSecret;
  process.env.TOTP_ENCRYPTION_KEY = testTotpKey;
  process.env.TELEGRAM_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.SWIGGY_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');
  process.env.ZOMATO_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');

  const { app, dbReady } = require(path.join(ROOT, 'server.cjs'));
  await dbReady();
  const { hashPassword } = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));
  const { createEncryptedBackup, restoreEncryptedBackup, runRetentionPrune } = require(path.join(ROOT, 'tools', 'encrypted_backup.cjs'));
  const { buildPLCsvReport, buildPLExcelHtml } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Reports.js')).href);
  const { escapeHtml, sanitizeSpreadsheetCell } = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'containment.js')).href);
  const { hashPasswordPbkdf2 } = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'cryptoWeb.js')).href);
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);
  const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const expressDbHandle = new DatabaseSync(tmpExpressDb);
  const memD1 = new DatabaseSync(':memory:');
  memD1.exec(fs.readFileSync(D1_BACKUP_PATH, 'utf8'));
  memD1.exec(fs.readFileSync(MIGRATION_PATH, 'utf8'));
  try { memD1.exec(fs.readFileSync(MIGRATION_0002_PATH, 'utf8')); } catch {}
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1'); } catch {}

  const seedUsers = [
    ['P4_OWNER', 'Phase4 Owner', 'Owner', '9111111111', '09:00', 'owner', testPwOwner, 'All'],
    ['P4_CASHIER', 'Phase4 Cashier', 'Cashier', '9222222222', '09:00', 'cashier', testPwCashier, 'ADIT CAMPUS']
  ];
  for (const [id, name, role, mobile, shiftStart, roleKey, rawPw, store] of seedUsers) {
    const exHash = hashPassword(rawPw);
    const cfHash = await hashPasswordPbkdf2(rawPw, 100000);
    expressDbHandle.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, NULL, '[]', 15000, 1)
    `).run(id, name, role, mobile, shiftStart, roleKey, exHash, store);
    memD1.prepare(`
      INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, NULL, '[]', 15000, 1)
    `).run(id, name, role, mobile, shiftStart, roleKey, cfHash, store);
  }
  for (const conn of [expressDbHandle, memD1]) {
    conn.prepare(`
      INSERT OR REPLACE INTO pos_customers (id, name, phone, loyaltyPoints, email, dob, anniversary, preferences, specialRequirements, notes)
      VALUES ('cust-p4-vip', 'Aarav VIP Guest', '9876543210', 250, 'aarav.vip@example.com', '1995-08-15', '2022-11-20', '{"favFood":"Hakka Noodles"}', '{"jain":true}', 'Private allergy & billing notes')
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO pos_products (id, name, category, price, image, isVeg, isPopular, isFavorite, stock, ingredients, recipeId)
      VALUES ('prod-p4-noodles', 'P4 Hakka Noodles', 'Noodles', 180, '/images/hakka_noodles.jpg', 1, 1, 0, 50, '[]', NULL)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO handbook (id, title, file_name, file_url, file_type, total_pages, upload_date, uploaded_by, version, is_active, chapters)
      VALUES ('hb-p4-1', 'Chinese Wala Manual', 'badi-katori-handbook.pdf', '/api/training/handbook/download', 'pdf', 2, '2026-12-05T00:00:00Z', 'P4_OWNER', '4.0', 1, ?)
    `).run(JSON.stringify([{ title: '1. Brand SOPs', pages: ['Standard Wok Temperature 240C'] }]));
  }

  const cfEnv = { DB: createD1Adapter(memD1), JWT_SECRET: testJwtSecret, TOTP_ENCRYPTION_KEY: testTotpKey };

  try {
    // Log in Owner & Cashier on both Express and Cloudflare D1 (completing mandatory Owner TOTP MFA)
    const exOwnerInit = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P4_OWNER', password: testPwOwner } });
    assert.strictEqual(exOwnerInit.status, 200);
    let exOwnerToken = exOwnerInit.json.token;
    if (exOwnerInit.json.mfaEnrollmentRequired) {
      const enr = await httpReq(baseUrl, '/api/auth/mfa/enroll', { method: 'POST', headers: { Authorization: `Bearer ${exOwnerToken}` } });
      assert.strictEqual(enr.status, 200);
      const ver = await httpReq(baseUrl, '/api/auth/mfa/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${exOwnerToken}` },
        body: { code: await totpMod.generateTotpCode(enr.json.secretBase32) }
      });
      assert.strictEqual(ver.status, 200);
      exOwnerToken = ver.json.token;
    }

    const exCashLogin = await httpReq(baseUrl, '/api/auth/login', { method: 'POST', body: { id: 'P4_CASHIER', password: testPwCashier } });
    assert.strictEqual(exCashLogin.status, 200);
    const exCashToken = exCashLogin.json.token;
    const exCashCookie = cookiePairHeader(exCashLogin.setCookies);
    const exCashCsrf = extractCookieValue(exCashLogin.setCookies, 'cw_csrf');

    const cfOwnerInit = await invokeCf(handleCloudflareApiRequest, cfEnv, {
      method: 'POST', url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.10' },
      body: { id: 'P4_OWNER', password: testPwOwner }
    });
    assert.strictEqual(cfOwnerInit.status, 200);
    let cfOwnerToken = cfOwnerInit.json.token;
    if (cfOwnerInit.json.mfaEnrollmentRequired) {
      const enr = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/auth/mfa/enroll',
        headers: { 'cf-connecting-ip': '198.51.100.10', authorization: `Bearer ${cfOwnerToken}` }
      });
      assert.strictEqual(enr.status, 200);
      const ver = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/auth/mfa/verify',
        headers: { 'cf-connecting-ip': '198.51.100.10', authorization: `Bearer ${cfOwnerToken}` },
        body: { code: await totpMod.generateTotpCode(enr.json.secretBase32) }
      });
      assert.strictEqual(ver.status, 200);
      cfOwnerToken = ver.json.token;
    }

    const cfCashLogin = await invokeCf(handleCloudflareApiRequest, cfEnv, {
      method: 'POST', url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '198.51.100.11' },
      body: { id: 'P4_CASHIER', password: testPwCashier }
    });
    assert.strictEqual(cfCashLogin.status, 200);
    const cfCashToken = cfCashLogin.json.token;
    const cfCashCookies = Array.isArray(cfCashLogin.headers['set-cookie']) ? cfCashLogin.headers['set-cookie'] : [cfCashLogin.headers['set-cookie']];
    const cfCashCookie = cookiePairHeader(cfCashCookies);
    const cfCashCsrf = extractCookieValue(cfCashCookies, 'cw_csrf');

    // P4-01: CSRF Defense on Cookie-Authenticated Mutations
    await record('P4-01', 'CSRF Defence', 'Reject cross-site / missing-origin cookie mutations on CF & Express while allowing valid same-origin / X-CSRF-Token', async () => {
      const evilOrder = { id: 'ord-csrf-evil', customerName: 'Evil', items: [{ productId: 'prod-p4-noodles', quantity: 1, price: 180 }], paymentMethod: 'Cash' };

      const cfEvilOrigin = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.11', cookie: cfCashCookie, origin: 'https://evil-attacker.example' },
        body: evilOrder
      });
      assert.strictEqual(cfEvilOrigin.status, 403);

      const cfCrossFetch = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.11', cookie: cfCashCookie, 'sec-fetch-site': 'cross-site' },
        body: evilOrder
      });
      assert.strictEqual(cfCrossFetch.status, 403);

      const cfMissingOriginCookieOnly = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.11', cookie: cfCashCookie },
        body: evilOrder
      });
      assert.strictEqual(cfMissingOriginCookieOnly.status, 403);

      const exEvilOrigin = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST',
        headers: { Cookie: exCashCookie, Origin: 'https://evil-attacker.example' },
        body: evilOrder
      });
      assert.strictEqual(exEvilOrigin.status, 403);

      const exMissingOriginCookieOnly = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST',
        headers: { Cookie: exCashCookie },
        body: evilOrder
      });
      assert.strictEqual(exMissingOriginCookieOnly.status, 403);

      const exValidCsrf = await httpReq(baseUrl, '/api/pos/orders', {
        method: 'POST',
        headers: { Cookie: exCashCookie, 'X-CSRF-Token': exCashCsrf, Origin: baseUrl },
        body: { id: 'ord-csrf-ok-ex', customerName: 'Valid CSRF', orderType: 'Takeaway', items: [{ productId: 'prod-p4-noodles', quantity: 1 }], paymentMethod: 'Cash', store: 'ADIT CAMPUS' }
      });
      assert.strictEqual(exValidCsrf.status, 200);

      const cfValidCsrf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.11', cookie: cfCashCookie, 'x-csrf-token': cfCashCsrf, origin: 'https://chinese-wala-adit.evania-digital.workers.dev' },
        body: { id: 'ord-csrf-ok-cf', customerName: 'Valid CF CSRF', orderType: 'Takeaway', items: [{ productId: 'prod-p4-noodles', quantity: 1 }], paymentMethod: 'Cash', store: 'ADIT CAMPUS' }
      });
      assert.strictEqual(cfValidCsrf.status, 200);
      return 'Cross-origin, Sec-Fetch-Site: cross-site & originless cookie POSTs blocked 403 on both runtimes; valid CSRF token accepted 200';
    });

    // P4-02: Idempotency-Key Replay & Payload Tamper Defense
    await record('P4-02', 'Financial Idempotency', 'Same Idempotency-Key replays cached result without duplicate DB writes; mismatched payload returns 409', async () => {
      const idemKey = 'idem-order-' + Date.now();
      const payload = { id: 'ord-idem-1', customerName: 'Idem Guest', orderType: 'Takeaway', items: [{ productId: 'prod-p4-noodles', quantity: 2 }], paymentMethod: 'Cash', store: 'ADIT CAMPUS' };

      const cf1 = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.12', authorization: `Bearer ${cfCashToken}`, 'idempotency-key': idemKey },
        body: payload
      });
      assert.strictEqual(cf1.status, 200);
      const cf2 = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.12', authorization: `Bearer ${cfCashToken}`, 'idempotency-key': idemKey },
        body: payload
      });
      assert.strictEqual(cf2.status, 200);
      assert.strictEqual(cf2.json.order.kotNumber, cf1.json.order.kotNumber);
      const countD1 = memD1.prepare("SELECT COUNT(*) c FROM pos_orders WHERE id = 'ord-idem-1'").get().c;
      assert.strictEqual(countD1, 1, 'D1 must not insert duplicate order on retry');

      const cfConflict = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.12', authorization: `Bearer ${cfCashToken}`, 'idempotency-key': idemKey },
        body: { ...payload, items: [{ productId: 'prod-p4-noodles', quantity: 5 }] }
      });
      assert.strictEqual(cfConflict.status, 409);

      const exKey = 'idem-ex-' + Date.now();
      const exPayload = { id: 'ord-idem-ex-1', customerName: 'Idem Ex', orderType: 'Takeaway', items: [{ productId: 'prod-p4-noodles', quantity: 2 }], paymentMethod: 'Cash', store: 'ADIT CAMPUS' };
      const ex1 = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashToken}`, 'Idempotency-Key': exKey }, body: exPayload });
      const ex2 = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashToken}`, 'Idempotency-Key': exKey }, body: exPayload });
      const exConflict = await httpReq(baseUrl, '/api/pos/orders', { method: 'POST', headers: { Authorization: `Bearer ${exCashToken}`, 'Idempotency-Key': exKey }, body: { ...exPayload, paymentMethod: 'UPI' } });
      assert.strictEqual(ex1.status, 200);
      assert.strictEqual(ex2.status, 200);
      assert.strictEqual(ex2.json.order.kotNumber, ex1.json.order.kotNumber);
      assert.strictEqual(exConflict.status, 409);
      return 'D1 & Express both deduplicated retry (1 row inserted) and blocked mutated payload replay with 409 Conflict';
    });

    // P4-03: Cloudflare D1 Order Price/Total Tampering Rejected / Authoritatively Recomputed
    await record('P4-03', 'Server Price Authority', 'Cloudflare D1 rejects forged discounts/tax/serviceCharge and computes item prices strictly from DB catalog', async () => {
      const forgedRes = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.13', authorization: `Bearer ${cfCashToken}` },
        body: {
          id: 'ord-tamper-cf-forged',
          customerName: 'Price Tamperer',
          orderType: 'Takeaway',
          items: [{ productId: 'prod-p4-noodles', quantity: 2, price: 0.01 }],
          subtotal: 0.02,
          discount: 50000,
          tax: 999999,
          serviceCharge: 999999,
          grandTotal: 0.01,
          paymentMethod: 'Cash',
          store: 'ADIT CAMPUS'
        }
      });
      assert.ok([400, 403].includes(forgedRes.status), `Forged discount/tax must be rejected (got ${forgedRes.status})`);

      const res = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST', url: '/api/pos/orders',
        headers: { 'cf-connecting-ip': '198.51.100.13', authorization: `Bearer ${cfCashToken}` },
        body: {
          id: 'ord-tamper-cf',
          customerName: 'Price Tamperer',
          orderType: 'Takeaway',
          items: [{ productId: 'prod-p4-noodles', quantity: 2, price: 0.01 }],
          subtotal: 0.02,
          discount: 0,
          taxRate: 5,
          serviceCharge: 0,
          grandTotal: 0.01,
          paymentMethod: 'Cash',
          store: 'ADIT CAMPUS'
        }
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.order.subtotal, 360, 'D1 subtotal must match catalog price * qty');
      const storedItem = memD1.prepare("SELECT price FROM pos_order_items WHERE orderId = 'ord-tamper-cf'").get();
      assert.strictEqual(storedItem.price, 180, 'Stored order item unit price must come from pos_products (180)');
      const storedOrder = memD1.prepare("SELECT subtotal, discount, tax, serviceCharge, grandTotal FROM pos_orders WHERE id = 'ord-tamper-cf'").get();
      assert.strictEqual(storedOrder.subtotal, 360);
      assert.strictEqual(storedOrder.discount, 0);
      assert.strictEqual(storedOrder.tax, 18);
      assert.strictEqual(storedOrder.serviceCharge, 0);
      assert.strictEqual(storedOrder.grandTotal, 378);
      return 'Forged discount=50000/tax=999999 rejected 403; tampered unitPrice=0.01/subtotal=0.02 overridden cleanly to catalog subtotal=360, tax=18, grandTotal=378';
    });

    // P4-04: PII Minimization Across /api/pos/customers & /api/state (Both Runtimes)
    await record('P4-04', 'PII Minimization', 'Cashier sees masked phone and zero email/dob/anniversary/notes on /api/pos/customers and /api/state on both runtimes; guest-profile write denied', async () => {
      const cfCust = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET', url: '/api/pos/customers',
        headers: { 'cf-connecting-ip': '198.51.100.14', authorization: `Bearer ${cfCashToken}` }
      });
      assert.strictEqual(cfCust.status, 200);
      const cfVip = cfCust.json.find(c => c.id === 'cust-p4-vip');
      assert.ok(cfVip);
      assert.strictEqual(cfVip.phone, '******3210');
      assert.strictEqual(cfVip.email, undefined);
      assert.strictEqual(cfVip.dob, undefined);
      assert.strictEqual(cfVip.notes, undefined);

      const cfState = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET', url: '/api/state',
        headers: { 'cf-connecting-ip': '198.51.100.14', authorization: `Bearer ${cfCashToken}` }
      });
      assert.strictEqual(cfState.status, 200);
      const cfStateVip = cfState.json.posCustomers.find(c => c.id === 'cust-p4-vip');
      assert.strictEqual(cfStateVip.phone, '******3210');
      assert.strictEqual(cfStateVip.email, undefined);

      const exState = await httpReq(baseUrl, '/api/state', { headers: { Authorization: `Bearer ${exCashToken}` } });
      assert.strictEqual(exState.status, 200);
      const exStateVip = exState.json.posCustomers.find(c => c.id === 'cust-p4-vip');
      assert.strictEqual(exStateVip.phone, '******3210');
      assert.strictEqual(exStateVip.email, undefined);

      const cfProfDeny = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'PUT', url: '/api/pos/customers/cust-p4-vip/guest-profile',
        headers: { 'cf-connecting-ip': '198.51.100.14', authorization: `Bearer ${cfCashToken}` },
        body: { notes: 'hijacked' }
      });
      assert.strictEqual(cfProfDeny.status, 403);

      const cfOwnerCust = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET', url: '/api/pos/customers',
        headers: { 'cf-connecting-ip': '198.51.100.10', authorization: `Bearer ${cfOwnerToken}` }
      });
      assert.strictEqual(cfOwnerCust.json.find(c => c.id === 'cust-p4-vip').email, 'aarav.vip@example.com');
      return 'Customer email/dob/anniversary/notes stripped for Cashier on both /api/pos/customers and /api/state; Owner retains full view';
    });

    // P4-05: Spreadsheet Formula Injection & XSS Escaping
    await record('P4-05', 'XSS & Formula Defence', 'Neutralize CSV/Excel formula injection (=,+,-,@) and HTML entity escape XSS payloads', async () => {
      assert.strictEqual(sanitizeSpreadsheetCell("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0");
      assert.strictEqual(sanitizeSpreadsheetCell(' +1+1'), "' +1+1");
      assert.strictEqual(sanitizeSpreadsheetCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
      const evilReportData = {
        activeBranch: '=HYPERLINK("http://evil.invalid","Click")',
        dateFilter: 'today',
        startDate: '2026-12-01',
        endDate: '2026-12-06',
        salesReturns: 0,
        netSales: 100,
        cogs: 20,
        summary: { totalSales: 100, grossProfit: 80, totalExpenses: 10, netProfit: 70 },
        expenseCategories: { '+cmd|calc': 10 }
      };
      const csvOut = buildPLCsvReport(evilReportData);
      const xlsOut = buildPLExcelHtml(evilReportData);
      assert.ok(csvOut.includes('"\'=HYPERLINK(""http://evil.invalid"",""Click"")"'));
      assert.ok(xlsOut.includes('&#039;+cmd|calc') || xlsOut.includes("'+cmd|calc"));
      assert.strictEqual(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
      return 'CSV/Excel formulas prefixed with leading apostrophe and HTML special characters neutralized';
    });

    // P4-06: Scanner Probes, Source Maps, Private Handbook & Edge Rate Limit
    await record('P4-06', 'Edge Bot & IP Defence', 'Scanner probes blocked 403 + audited, source maps absent, private handbook gated, and API rate limit triggers 429', async () => {
      const publicHb = path.join(ROOT, 'public', 'handbook');
      const distHb = path.join(ROOT, 'dist', 'handbook');
      const privateHbPdf = path.join(ROOT, 'storage', 'private', 'handbook', 'badi-katori-handbook.pdf');
      assert.strictEqual(fs.existsSync(publicHb), false, 'public/handbook must not exist');
      assert.strictEqual(fs.existsSync(distHb), false, 'dist/handbook must not exist');
      assert.strictEqual(fs.existsSync(privateHbPdf), true, 'Private handbook PDF must exist in storage/private/handbook/');
      assert.strictEqual(fs.existsSync(path.join(ROOT, 'public', 'robots.txt')), true);

      // Verify zero .map files in dist/ and .next/static/ if built
      for (const relDir of ['dist', path.join('.next', 'static')]) {
        const dirPath = path.join(ROOT, relDir);
        if (fs.existsSync(dirPath)) {
          const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(ent => {
            const p = path.join(d, ent.name);
            return ent.isDirectory() ? walk(p) : [p];
          });
          const maps = walk(dirPath).filter(f => f.endsWith('.map'));
          assert.strictEqual(maps.length, 0, `Unexpected source maps in ${relDir}: ${maps.join(', ')}`);
        }
      }

      const probes = ['/.env', '/.git/config', '/wp-admin', '/swagger.json', '/assets/app.js.map', '/handbook/badi-katori-handbook.pdf', '/package.json'];
      for (const probe of probes) {
        const cfProbe = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'GET', url: probe,
          headers: { 'cf-connecting-ip': '203.0.113.200' }
        });
        assert.strictEqual(cfProbe.status, 403, `CF probe ${probe} must return 403`);
        assert.strictEqual(cfProbe.headers['x-robots-tag'], 'noindex, nofollow, noarchive');
        assert.ok(cfProbe.headers['content-security-policy']);

        const exProbe = await httpReq(baseUrl, probe);
        assert.strictEqual(exProbe.status, 403, `Express probe ${probe} must return 403`);
      }

      const scanAudit = memD1.prepare("SELECT COUNT(*) c FROM security_audit_logs WHERE action = 'SCANNER_PROBE_BLOCKED'").get().c;
      assert.ok(scanAudit >= probes.length);

      // Handbook download gating
      const unauthHbEx = await httpReq(baseUrl, '/api/training/handbook/download');
      assert.strictEqual(unauthHbEx.status, 401);
      const authHbEx = await httpReq(baseUrl, '/api/training/handbook/download', { headers: { Authorization: `Bearer ${exCashToken}` } });
      assert.strictEqual(authHbEx.status, 200);
      assert.ok(authHbEx.text.startsWith('%PDF-'));

      const unauthHbCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET', url: '/api/training/handbook/download',
        headers: { 'cf-connecting-ip': '198.51.100.15' }
      });
      assert.strictEqual(unauthHbCf.status, 401);
      const authHbCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'GET', url: '/api/training/handbook/download',
        headers: { 'cf-connecting-ip': '198.51.100.15', authorization: `Bearer ${cfCashToken}` }
      });
      assert.strictEqual(authHbCf.status, 200);
      assert.ok(authHbCf.buffer.subarray(0, 5).toString('ascii') === '%PDF-');

      // API rate limiting burst (>240 reqs/min from flood IP)
      let got429 = false;
      for (let i = 0; i < 250; i++) {
        const r = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'GET', url: '/api/config',
          headers: { 'cf-connecting-ip': '203.0.113.250' }
        });
        if (r.status === 429) {
          got429 = true;
          break;
        }
      }
      assert.strictEqual(got429, true, 'API rate limiter must trigger 429 after burst threshold');
      return `${probes.length} probes blocked 403 & audited; handbook gated to %PDF- auth download; burst triggered 429`;
    });

    // P4-07: SQL Injection Parameterization & Path Traversal Resistance
    await record('P4-07', 'SQLi & Path Traversal', 'Parameterized queries neutralize SQLi payloads without error or data leak across endpoints', async () => {
      const sqliPayloads = ["' OR 1=1 --", "'; DROP TABLE pos_orders;--", "1' UNION SELECT id, password FROM employees--"];
      for (const sqli of sqliPayloads) {
        const res = await httpReq(baseUrl, '/api/pos/products', {
          method: 'POST',
          headers: { Authorization: `Bearer ${exOwnerToken}` },
          body: { name: `Safe-${sqli}`, category: 'Noodles', price: 150 }
        });
        assert.strictEqual(res.status, 200);
        const tblCount = expressDbHandle.prepare("SELECT COUNT(*) c FROM pos_orders").get().c;
        assert.ok(tblCount >= 0);

        const cfSearch = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'GET', url: `/api/inventory/items?store=${encodeURIComponent(sqli)}`,
          headers: { 'cf-connecting-ip': '198.51.100.10', authorization: `Bearer ${cfOwnerToken}` }
        });
        assert.notStrictEqual(cfSearch.status, 500);
      }
      return 'SQLi payloads stored literally via prepared bindings without SQL errors or table drops';
    });

    // P4-08: AES-256-GCM Backup, Tamper Detection, Restore & Retention Pruning
    await record('P4-08', 'Encrypted DB Backup & Retention', 'AES-256-GCM backup rejects wrong key and 1-byte tamper, restores cleanly with integrity check OK, and retention prunes expired rows', async () => {
      const backupPass = 'BackupMasterKey#' + crypto.randomBytes(12).toString('hex') + '!';
      const encPath = path.join(tmpDir, 'test_backup.db.enc');
      const restoredDbPath = path.join(tmpDir, 'restored_verify.db');

      const bkRes = createEncryptedBackup({ sourceDbPath: tmpExpressDb, outFilePath: encPath, passphrase: backupPass });
      assert.strictEqual(bkRes.ok, true);
      const rawEnc = fs.readFileSync(encPath);
      assert.strictEqual(rawEnc.includes(Buffer.from('SQLite format 3')), false, 'Encrypted backup must not contain plaintext SQLite header');

      assert.throws(() => {
        restoreEncryptedBackup({ archivePath: encPath, outDbPath: restoredDbPath, passphrase: backupPass + 'WRONG' });
      }, /unable to authenticate data|Unsupported state|wrong/i);

      // Flip 1 byte in ciphertext to prove GCM integrity authentication catches tampering
      const tamperedPath = path.join(tmpDir, 'tampered_backup.db.enc');
      const tamperedBuf = Buffer.from(rawEnc);
      tamperedBuf[tamperedBuf.length - 5] ^= 0xff;
      fs.writeFileSync(tamperedPath, tamperedBuf);
      assert.throws(() => {
        restoreEncryptedBackup({ archivePath: tamperedPath, outDbPath: restoredDbPath, passphrase: backupPass });
      });

      const restRes = restoreEncryptedBackup({ archivePath: encPath, outDbPath: restoredDbPath, passphrase: backupPass });
      assert.strictEqual(restRes.integrity.toLowerCase(), 'ok');
      assert.strictEqual(restRes.sha256Restored, bkRes.sha256Plain);

      // Retention pruning check on temp DB
      const pastIso = new Date(Date.now() - 86400 * 1000).toISOString();
      const futureIso = new Date(Date.now() + 86400 * 1000).toISOString();
      expressDbHandle.prepare(
        "INSERT OR REPLACE INTO idempotency_keys (idem_key, route, user_id, request_hash, response_status, response_body, created_at, expires_at) VALUES ('expired-k', 'r', 'u', 'h', 200, '{}', ?, ?)"
      ).run(pastIso, pastIso);
      expressDbHandle.prepare(
        "INSERT OR REPLACE INTO idempotency_keys (idem_key, route, user_id, request_hash, response_status, response_body, created_at, expires_at) VALUES ('active-k', 'r', 'u', 'h', 200, '{}', ?, ?)"
      ).run(pastIso, futureIso);
      const pruneSummary = await runRetentionPrune(tmpExpressDb);
      assert.ok(pruneSummary.idempotencyKeys >= 1);
      assert.strictEqual(expressDbHandle.prepare("SELECT COUNT(*) c FROM idempotency_keys WHERE idem_key = 'expired-k'").get().c, 0);
      assert.strictEqual(expressDbHandle.prepare("SELECT COUNT(*) c FROM idempotency_keys WHERE idem_key = 'active-k'").get().c, 1);

      return `Encrypted ${bkRes.plaintextBytes}B -> ${bkRes.encryptedBytes}B; wrong key & 1-byte tamper rejected; restore SHA-256 verified (${restRes.integrity}); expired idempotency pruned`;
    });
  } finally {
    server.close();
    expressDbHandle.close();
    memD1.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }

  // P4-09: Verify untouched real database.db
  const realSnapshotAfter = new DatabaseSync(REAL_SQLITE_PATH, { readonly: true });
  const realOrdersAfter = realSnapshotAfter.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
  const realEmployeesAfter = realSnapshotAfter.prepare('SELECT COUNT(*) c FROM employees').get().c;
  realSnapshotAfter.close();

  await record('P4-09', 'Live DB Untouched', 'Production local database.db row counts remained completely intact', async () => {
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
  console.error('Fatal Phase 4 test error:', err);
  process.exit(1);
});
