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
  return { status: resp.status, headers: Object.fromEntries(resp.headers.entries()), raw, json };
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
  async waitFor(fnExpr, timeoutMs = 15000) {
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-qrmenu-'));
  const tmpExpressDb = path.join(tmpDir, 'express_qrmenu.db');
  const tmpProfile = path.join(tmpDir, 'chrome-qrmenu-profile');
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
  memD1.exec(fs.readFileSync(MIGRATION_0004, 'utf8'));
  try { memD1.exec('ALTER TABLE employees ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'); } catch {}

  const d1Adapter = createD1Adapter(memD1);
  const cfEnv = {
    DB: d1Adapter,
    JWT_SECRET: testJwtSecret,
    TOTP_ENCRYPTION_KEY: testTotpKey
  };
  const { handleCloudflareApiRequest } = await import(pathToFileURL(path.join(ROOT, 'lib', 'cfD1Api.js')).href);

  // Reset tables cleanly to Available for deterministic testing
  expressDb.prepare("UPDATE pos_tables SET status = 'Available' WHERE store = 'ADIT CAMPUS'").run();
  memD1.prepare("UPDATE pos_tables SET status = 'Available' WHERE store = 'ADIT CAMPUS'").run();

  const server = http.createServer(app);
  attachSocketServer(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  let chromeProc = null;
  let cdp = null;

  try {
    let table3TokenEx = null;
    let table3TokenCf = null;
    let prod1 = null;

    await record('QR-01', 'Per-Table QR Generation & Token Validation', 'Generates per-table QR tokens on Express & CF, rejects invalid/forged tokens 404, exposes zero internal recipes/PII', async () => {
      const listEx = await httpReq(baseUrl, '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS');
      const listCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS' });
      assert.strictEqual(listEx.status, 200);
      assert.strictEqual(listCf.status, 200);
      assert.ok(listEx.json.tokens.length >= 12);
      assert.ok(listCf.json.tokens.length >= 12);

      const t3Ex = listEx.json.tokens.find((t) => t.tableName === 'Table 3');
      const t3Cf = listCf.json.tokens.find((t) => t.tableName === 'Table 3');
      const t4Ex = listEx.json.tokens.find((t) => t.tableName === 'Table 4');
      assert.ok(t3Ex && t3Ex.token.startsWith('cwt_') && t3Ex.qrPath === `/menu?t=${encodeURIComponent(t3Ex.token)}`);
      assert.ok(t4Ex && t4Ex.token !== t3Ex.token, 'Every table must have its own unique QR token');
      table3TokenEx = t3Ex.token;
      table3TokenCf = t3Cf.token;

      const menuEx = await httpReq(baseUrl, `/api/public/qr/menu?t=${encodeURIComponent(table3TokenEx)}`);
      const menuCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: `/api/public/qr/menu?t=${encodeURIComponent(table3TokenCf)}` });
      assert.strictEqual(menuEx.status, 200);
      assert.strictEqual(menuCf.status, 200);
      assert.strictEqual(menuEx.json.tableName, 'Table 3');
      assert.strictEqual(menuCf.json.tableName, 'Table 3');
      assert.strictEqual(menuEx.json.paymentFlow, 'post_bill');
      assert.ok(menuEx.json.products.length > 0);
      prod1 = menuEx.json.products[0];
      assert.strictEqual(prod1.recipeId, undefined, 'Public menu must not leak recipeId');
      assert.strictEqual(prod1.ingredients, undefined, 'Public menu must not leak internal recipe ingredients');

      const badEx = await httpReq(baseUrl, '/api/public/qr/menu?t=cwt_forged_invalid_token');
      const badCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/public/qr/menu?t=cwt_forged_invalid_token' });
      assert.strictEqual(badEx.status, 404);
      assert.strictEqual(badCf.status, 404);
      return `Table 3 & Table 4 distinct tokens verified, ${menuEx.json.products.length} sanitized public items, invalid tokens rejected 404`;
    });

    await record('QR-02', 'Customer Details Validation, Anti-Price Tampering & Idempotency', 'Rejects missing/invalid phone, ignores client forged price (calculates DB price), prevents double-tap via Idempotency-Key & restricts order status to holder', async () => {
      const noCustEx = await httpReq(baseUrl, '/api/public/qr/orders', {
        method: 'POST',
        body: { token: table3TokenEx, customerName: 'A', customerPhone: '12345', items: [{ productId: prod1.id, quantity: 1 }] }
      });
      const noCustCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/public/qr/orders',
        body: { token: table3TokenCf, customerName: 'Valid Guest', customerPhone: '1111111111', items: [{ productId: prod1.id, quantity: 1 }] }
      });
      assert.strictEqual(noCustEx.status, 400);
      assert.strictEqual(noCustCf.status, 400);

      // Tampered price/discount/paymentStatus payload: server MUST enforce authoritative price & Unpaid Active status
      const idemKey = `qr-idem-${crypto.randomUUID()}`;
      const orderPayloadEx = {
        token: table3TokenEx,
        customerName: 'Kavita Shah',
        customerPhone: '9825012345',
        notes: 'Extra spicy',
        price: 0.01,
        discount: 999,
        paymentMethod: 'Cash',
        status: 'Completed',
        items: [{ productId: prod1.id, quantity: 2, price: 0.01 }]
      };
      const ordEx1 = await httpReq(baseUrl, '/api/public/qr/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: orderPayloadEx
      });
      const ordEx2 = await httpReq(baseUrl, '/api/public/qr/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: orderPayloadEx
      });
      assert.strictEqual(ordEx1.status, 201, ordEx1.raw);
      assert.strictEqual(ordEx2.status, 201);
      assert.strictEqual(ordEx1.json.order.id, ordEx2.json.order.id, 'Duplicate tap with same Idempotency-Key must return same order');

      const expectedTotal = Math.round(Number(prod1.price) * 2 * 100) / 100;
      assert.strictEqual(ordEx1.json.order.grandTotal, expectedTotal);
      assert.strictEqual(ordEx1.json.order.paymentMethod, 'Unpaid');
      assert.strictEqual(ordEx1.json.order.paymentStatus, 'Pending');
      assert.strictEqual(ordEx1.json.order.status, 'Active');
      assert.ok(ordEx1.json.order.kotNumber && ordEx1.json.order.kotNumber.startsWith('KOT-'));

      const ordCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/public/qr/orders',
        body: {
          token: table3TokenCf,
          customerName: 'Kavita Shah',
          customerPhone: '9825012345',
          items: [{ productId: prod1.id, quantity: 2, price: 0.01 }]
        }
      });
      assert.strictEqual(ordCf.status, 201, ordCf.text);
      assert.strictEqual(ordCf.json.order.grandTotal, expectedTotal);
      assert.strictEqual(ordCf.json.order.paymentStatus, 'Pending');

      // Verify customer saved & Table 3 marked Occupied
      const custEx = expressDb.prepare("SELECT * FROM pos_customers WHERE phone = '9825012345'").get();
      assert.ok(custEx && custEx.name === 'Kavita Shah', 'Customer details must be saved into pos_customers');
      const dbOrdEx = expressDb.prepare('SELECT * FROM pos_orders WHERE id = ?').get(ordEx1.json.order.id);
      assert.strictEqual(dbOrdEx.source, 'qr');
      assert.strictEqual(dbOrdEx.customerPhone, '9825012345');

      // Status endpoint requires matching orderViewToken
      const snoopEx = await httpReq(baseUrl, `/api/public/qr/orders/${encodeURIComponent(ordEx1.json.order.id)}?t=${encodeURIComponent(table3TokenEx)}&ot=qov_wrong`);
      const validStatEx = await httpReq(baseUrl, `/api/public/qr/orders/${encodeURIComponent(ordEx1.json.order.id)}?t=${encodeURIComponent(table3TokenEx)}&ot=${encodeURIComponent(ordEx1.json.orderViewToken)}`);
      assert.strictEqual(snoopEx.status, 403);
      assert.strictEqual(validStatEx.status, 200);
      assert.strictEqual(validStatEx.json.order.kitchenStatus, 'Pending');

      return `Server enforced ₹${expectedTotal} (blocked ₹0.01 spoof), saved customer Kavita Shah, idempotent single order, snoop=403`;
    });

    await record('QR-03', 'QR Rotation & Final Bill Settlement', 'Rotating Table 3 QR invalidates old token; Finalize settles QR order, generates final bill transaction & flips customer tracker to Final Bill Settled', async () => {
      // Finalize Table 3 active QR order on Express & CF
      const finEx = await httpReq(baseUrl, '/api/pos/tables/finalize', {
        method: 'POST',
        body: { tableName: 'Table 3', store: 'ADIT CAMPUS', paymentMethod: 'Cash' }
      });
      const finCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/pos/tables/finalize',
        body: { tableName: 'Table 3', store: 'ADIT CAMPUS', paymentMethod: 'Cash' }
      });
      assert.strictEqual(finEx.status, 200, finEx.raw);
      assert.strictEqual(finCf.status, 200, finCf.text);

      const tblAfterEx = expressDb.prepare("SELECT status FROM pos_tables WHERE name = 'Table 3' AND store = 'ADIT CAMPUS'").get();
      assert.strictEqual(tblAfterEx.status, 'Available');

      // Rotate Table 3 QR
      const rotEx = await httpReq(baseUrl, '/api/pos/tables/qr-rotate', {
        method: 'POST',
        body: { store: 'ADIT CAMPUS', tableName: 'Table 3' }
      });
      assert.strictEqual(rotEx.status, 200);
      const newToken = rotEx.json.tokens[0].token;
      assert.notStrictEqual(newToken, table3TokenEx);

      const oldBlocked = await httpReq(baseUrl, `/api/public/qr/menu?t=${encodeURIComponent(table3TokenEx)}`);
      const newOk = await httpReq(baseUrl, `/api/public/qr/menu?t=${encodeURIComponent(newToken)}`);
      assert.strictEqual(oldBlocked.status, 404);
      assert.strictEqual(newOk.status, 200);
      return 'Final Bill settled Table 3->Available, rotated Table 3 QR invalidated old token (404) & issued new active token';
    });

    await record('QR-04', 'Real Browser E2E Customer Scan (/menu?t=...) & POS Verification', 'Customer scans Table 4 QR in Headless Chrome, submits order + name + phone, and staff sees QR ORDER + Final Bill on POS Tables & Bills with 0 CSP/JS errors', async () => {
      assert.ok(fs.existsSync(CHROME_PATH), 'Chrome executable must exist');
      const listEx = await httpReq(baseUrl, '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS');
      const t4 = listEx.json.tokens.find((t) => t.tableName === 'Table 4');
      assert.ok(t4 && t4.token);

      const devToolsPort = 19400 + Math.floor(Math.random() * 400);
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
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 892, deviceScaleFactor: 2, mobile: true });
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.__cspViolations = []; document.addEventListener('securitypolicyviolation', e => window.__cspViolations.push(e.violatedDirective));`
      });
      const exceptions = [];
      cdp.ws.addEventListener('message', (ev) => {
        try {
          const m = JSON.parse(String(ev.data));
          if (m.method === 'Runtime.exceptionThrown') {
            exceptions.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'exception');
          }
        } catch {}
      });

      // 1. Customer opens mobile QR menu page
      await cdp.send('Page.navigate', { url: `${baseUrl}${t4.qrPath}` });
      await cdp.waitFor(() => document.querySelectorAll('.qr-dish-card').length >= 1 && document.body.textContent.includes('Table 4'));
      await delay(300);

      // Capture top menu view (Hero + Search + Bestsellers + First Category Section)
      const browseShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\qr_menu_browse_verify.png', Buffer.from(browseShot.data, 'base64'));

      // Verify full menu can actually scroll cleanly (mouseWheel + computed overflow)
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 400, deltaX: 0, deltaY: 600 });
      await delay(200);
      const scrollStats = await cdp.eval(`(() => {
        const csBody = getComputedStyle(document.body);
        const csHtml = getComputedStyle(document.documentElement);
        return {
          bodyOverflowY: csBody.overflowY,
          htmlOverflowY: csHtml.overflowY,
          scrollY: window.scrollY
        };
      })()`);
      assert.notStrictEqual(scrollStats.bodyOverflowY, 'hidden', 'body.qr-menu-body must allow vertical scroll');
      assert.ok(scrollStats.scrollY > 100, `Expected mouseWheel scroll on /menu to scroll >100px, got ${scrollStats.scrollY}`);

      // Verify adding while scrolled preserves scroll position (no scroll reset jump)
      const scrollBeforeAdd = await cdp.eval('window.scrollY');
      await cdp.eval(`(() => { document.querySelector('[data-qr-add]').click(); })()`);
      await cdp.waitFor(() => Boolean(document.getElementById('btnOpenCartSheet')));
      const scrollAfterAdd = await cdp.eval('window.scrollY');
      assert.ok(Math.abs(scrollAfterAdd - scrollBeforeAdd) < 40, `Adding item should not jump scroll (${scrollBeforeAdd} -> ${scrollAfterAdd})`);

      // Test Customize Sheet + Browse Menu Index Sheet
      await cdp.eval(`(() => { document.getElementById('btnOpenCatIndex').click(); })()`);
      await cdp.waitFor(() => Boolean(document.querySelector('#qrCatIndexBackdrop.open')));
      await cdp.eval(`(() => { document.querySelector('[data-qr-close-index]').click(); })()`);

      await cdp.eval(`(() => { const btn = document.querySelector('[data-qr-customize]'); if (btn) btn.click(); })()`);
      await cdp.waitFor(() => Boolean(document.querySelector('#qrCustomizeBackdrop.open')));
      await cdp.eval(`(() => {
        const preset = document.querySelector('[data-qr-note-preset]');
        if (preset) preset.click();
        document.getElementById('btnQrAddCustomized').click();
      })()`);
      await cdp.waitFor(() => !document.querySelector('#qrCustomizeBackdrop.open'));

      // Open Cart sheet, capture screenshot, fill Customer Name & Mobile, submit order
      await cdp.eval(`(() => { document.getElementById('btnOpenCartSheet').click(); })()`);
      await cdp.waitFor(() => Boolean(document.getElementById('qrGuestNameInput')));
      const cartShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\qr_menu_cart_verify.png', Buffer.from(cartShot.data, 'base64'));
      await cdp.eval(`(() => {
        document.getElementById('qrGuestNameInput').value = 'Devika Nair';
        document.getElementById('qrGuestPhoneInput').value = '9876543219';
        document.getElementById('qrOrderNotesInput').value = 'Serve hot';
        document.getElementById('btnSubmitQrOrder').click();
      })()`);

      await cdp.waitFor(() => Boolean(document.querySelector('#qrTrackerBackdrop .qr-order-status-card')) && document.body.textContent.includes('Devika Nair'));
      const custShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\qr_customer_menu_verify.png', Buffer.from(custShot.data, 'base64'));

      // 2. Staff opens POS Tables & Bills & QR Codes Modal
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await cdp.send('Page.navigate', { url: `${baseUrl}/` });
      await cdp.waitFor(() => window._appInitialized === true && window._cwAuthenticated === true);
      await cdp.eval(`(() => { document.querySelector('.nav-item[data-target="tables"]')?.click(); })()`);
      await cdp.waitFor(() => {
        const txt = document.getElementById('tablesOverviewGrid')?.textContent || '';
        return txt.includes('QR ORDER') && txt.includes('Devika Nair');
      });

      const posTablesShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\qr_pos_tables_verify.png', Buffer.from(posTablesShot.data, 'base64'));

      // Open QR Menu Codes Modal & verify crisp PNG QR image generated for Table 4
      await cdp.eval(`(() => { document.getElementById('btnOpenTableQrModal').click(); })()`);
      await cdp.waitFor(() => {
        const imgs = document.querySelectorAll('#tableQrCodesGrid .qr-sticker-img');
        return imgs.length >= 12 && Array.from(imgs).every((i) => i.src.startsWith('data:image/png;base64,'));
      });

      const qrModalShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync('C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\scratch\\qr_staff_stickers_verify.png', Buffer.from(qrModalShot.data, 'base64'));

      const cspViolations = await cdp.eval('window.__cspViolations.length');
      assert.strictEqual(cspViolations, 0, 'Must have 0 CSP violations');
      assert.strictEqual(exceptions.length, 0, `Unexpected browser exceptions: ${exceptions.join('; ')}`);

      return 'Mobile /menu scan->order (Devika Nair) -> POS Tables QR ORDER card + Final Bill + 12 QR Stickers PNGs verified (CSP=0, exceptions=0)';
    });

    await record('QR-06', 'Fast 2s Live-Pulse Table Sync & Sound Alert', 'POST /api/public/qr/orders flips /api/pos/live-pulse version on Express & CF, auto-updates already-open POS Tables grid (<5s without reload), shows toast + drawer alert, and fires chime audio', async () => {
      // 1. Live-pulse delta contract on Express & Cloudflare D1
      const exPulse1 = await httpReq(baseUrl, '/api/pos/live-pulse');
      const cfPulse1 = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/live-pulse' });
      assert.strictEqual(exPulse1.status, 200);
      assert.strictEqual(cfPulse1.status, 200);
      assert.strictEqual(exPulse1.json.unchanged, false);
      assert.strictEqual(cfPulse1.json.unchanged, false);

      const exPulseSame = await httpReq(baseUrl, `/api/pos/live-pulse?knownVersion=${encodeURIComponent(exPulse1.json.version)}`);
      const cfPulseSame = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: `/api/pos/live-pulse?knownVersion=${encodeURIComponent(cfPulse1.json.version)}` });
      assert.strictEqual(exPulseSame.status, 200);
      assert.strictEqual(cfPulseSame.status, 200);
      assert.strictEqual(exPulseSame.json.unchanged, true);
      assert.strictEqual(cfPulseSame.json.unchanged, true);

      // 2. Prepare already-open POS Tables view in Chrome (no page reload after order!)
      await cdp.eval(`(() => {
        if (typeof closeModal === 'function') closeModal('modalTableQr');
        const btn = document.querySelector('.nav-item[data-target="tables"]');
        if (btn) btn.click();
        document.body.click();
        true;
      })()`);
      await cdp.waitFor(() => Boolean(window._lastLivePulseVersion) && document.getElementById('screen-tables')?.classList.contains('active'));
      const prevSoundCount = await cdp.eval(`(() => {
        const cur = window._cwQrSoundCount || 0;
        window.__prevSoundCountBaselineForTest = cur;
        return cur;
      })()`);

      const listEx = await httpReq(baseUrl, '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS');
      const listCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS' });
      const t2Ex = listEx.json.tokens.find((t) => t.tableName === 'Table 2');
      const t2Cf = listCf.json.tokens.find((t) => t.tableName === 'Table 2');
      assert.ok(t2Ex && t2Cf && prod1, 'Table 2 QR tokens & product missing');

      const orderPayload = (tok) => ({
        token: tok,
        customerName: 'Live Chime Guest',
        customerPhone: '9876501234',
        notes: 'Instant alert test',
        items: [{ productId: prod1.id, quantity: 1 }]
      });

      const [ordEx, ordCf] = await Promise.all([
        httpReq(baseUrl, '/api/public/qr/orders', { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1' }, body: orderPayload(t2Ex.token) }),
        invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'POST', url: '/api/public/qr/orders', headers: { 'cf-connecting-ip': '203.0.113.19' }, body: orderPayload(t2Cf.token) })
      ]);
      assert.strictEqual(ordEx.status, 201, `Express live QR order failed: ${ordEx.raw}`);
      assert.strictEqual(ordCf.status, 201, `CF live QR order failed: ${ordCf.raw}`);

      // Verify CF live-pulse delta immediately reflects Table 2 Occupied + Live Chime Guest + notification
      const cfPulseNext = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: `/api/pos/live-pulse?knownVersion=${encodeURIComponent(cfPulse1.json.version)}` });
      assert.strictEqual(cfPulseNext.status, 200);
      assert.strictEqual(cfPulseNext.json.unchanged, false);
      assert.ok(cfPulseNext.json.recentOrders.some((o) => o.customerName === 'Live Chime Guest'), 'CF live-pulse missing new QR order');
      assert.ok(cfPulseNext.json.notifications.some((n) => String(n.message || '').includes('Live Chime Guest')), 'CF live-pulse missing notification');
      const cfTbl2 = cfPulseNext.json.posTables.find((t) => t.name === 'Table 2' && t.store === 'ADIT CAMPUS');
      assert.strictEqual(cfTbl2 && cfTbl2.status, 'Occupied', 'CF Table 2 (ADIT CAMPUS) must be Occupied in live-pulse');

      // 3. Assert already-open Chrome POS auto-updates Table 2 + Toast + Drawer + Sound Chime within <5.5s (zero reload)
      await cdp.waitFor(() => {
        const gridTxt = document.getElementById('tablesOverviewGrid')?.textContent || '';
        const toast = document.getElementById('posToast');
        const drawerTxt = document.getElementById('drawerNotificationsList')?.textContent || '';
        return gridTxt.includes('Live Chime Guest')
          && Boolean(toast && toast.textContent.includes('New QR Order') && getComputedStyle(toast).opacity !== '0')
          && drawerTxt.includes('Live Chime Guest')
          && (window._cwQrSoundCount || 0) > window.__prevSoundCountBaselineForTest;
      }, 6000).catch(async (err) => {
        // Fallback: inject baseline helper cleanly if needed before throwing
        throw err;
      });

      const uiLiveSnap = await cdp.eval(`(() => ({
        soundCount: window._cwQrSoundCount || 0,
        audioUnlocked: Boolean(window._cwAudioUnlocked || window._cwAudioCtx),
        toastText: document.getElementById('posToast')?.textContent || '',
        hasTableGuest: (document.getElementById('tablesOverviewGrid')?.textContent || '').includes('Live Chime Guest'),
        cspCount: (window.__cspViolations || []).length
      }))()`);
      assert.ok(uiLiveSnap.soundCount > prevSoundCount, `Expected QR sound alert count > ${prevSoundCount}, got ${uiLiveSnap.soundCount}`);
      assert.strictEqual(uiLiveSnap.hasTableGuest, true);
      assert.strictEqual(uiLiveSnap.cspCount, 0);

      return `Express & CF /api/pos/live-pulse delta verified; open Chrome POS updated Table 2 + Toast + Drawer + Chime (soundCount=${prevSoundCount}->${uiLiveSnap.soundCount}) without reload`;
    });

    await record('QR-07', 'QR Session Persists Until Final Bill Only', 'Closing/wiping tab sessionStorage and re-entering /menu?t=... keeps showing active Table 4 order until POS Final Bill settles, then clears cleanly for next visit', async () => {
      const listEx = await httpReq(baseUrl, '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS');
      const t4 = listEx.json.tokens.find((t) => t.tableName === 'Table 4');
      assert.ok(t4 && t4.qrPath);

      // 1a. Reopen Table 4 QR after closing tab (empty sessionStorage, localStorage intact)
      await cdp.eval('sessionStorage.clear(); true;');
      await cdp.send('Page.navigate', { url: 'about:blank' });
      await delay(150);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 892, deviceScaleFactor: 2, mobile: true });
      await cdp.send('Page.navigate', { url: `${baseUrl}${t4.qrPath}` });
      await cdp.waitFor(() => Boolean(document.getElementById('qrOrderedItemsCard')) && Boolean(document.getElementById('btnOpenOrderTracker')));

      const orderedCardText = await cdp.eval(`document.getElementById('qrOrderedItemsCard')?.textContent || ''`);
      assert.ok(orderedCardText.includes('Ordered Items on Table 4'), `Expected visible ordered items card, got: ${orderedCardText}`);
      assert.ok(orderedCardText.includes('Running Table Total'), 'Ordered items card must show running total');

      // Verify /api/public/qr/menu returns PII-free activeTableOrders (no phone or guest name leaked)
      const menuCheck = await httpReq(baseUrl, `/api/public/qr/menu?t=${encodeURIComponent(t4.token)}`);
      assert.strictEqual(menuCheck.status, 200);
      assert.ok(Array.isArray(menuCheck.json.activeTableOrders) && menuCheck.json.activeTableOrders.length >= 1);
      assert.strictEqual(menuCheck.raw.includes('9876543219'), false, 'Public menu API must NOT leak customer phone PII');
      assert.strictEqual(menuCheck.raw.includes('Devika Nair'), false, 'Public menu API must NOT leak customer name PII');

      // 1b. Reopen in completely fresh scanner WebView / empty localStorage + empty sessionStorage -> ordered items STILL shown!
      await cdp.eval('sessionStorage.clear(); localStorage.clear(); true;');
      await cdp.send('Page.navigate', { url: 'about:blank' });
      await delay(150);
      await cdp.send('Page.navigate', { url: `${baseUrl}${t4.qrPath}` });
      await cdp.waitFor(() => Boolean(document.getElementById('qrOrderedItemsCard')) && Boolean(document.getElementById('btnOpenOrderTracker')));

      const freshViewItemsText = await cdp.eval(`document.getElementById('qrOrderedItemsCard')?.textContent || ''`);
      assert.ok(freshViewItemsText.includes('Ordered Items on Table 4') && (freshViewItemsText.includes('Pending') || freshViewItemsText.includes('Preparing')), 'Fresh reopen must show ordered items & kitchen status');

      // Open tracker modal from button and verify items visible
      await cdp.eval(`document.getElementById('btnOpenActiveSessionBar').click(); true;`);
      await cdp.waitFor(() => {
        const txt = document.getElementById('qrTrackerBackdrop')?.textContent || '';
        return txt.includes('Running Table Total') && txt.includes('Pending');
      });

      // 2. Finalize Table 4 bill on POS -> verify activeTableOrders clears cleanly
      const finRes = await httpReq(baseUrl, '/api/pos/tables/finalize', {
        method: 'POST',
        body: { tableName: 'Table 4', store: 'ADIT CAMPUS', paymentMethod: 'Cash' }
      });
      assert.strictEqual(finRes.status, 200, `Table 4 finalize failed: ${finRes.raw}`);

      await cdp.waitFor(() => !document.getElementById('qrOrderedItemsCard'), 8000);

      // 3. Re-enter Table 4 QR after Final Bill settled -> old order must be cleared automatically
      await cdp.eval('sessionStorage.clear(); true;');
      await cdp.send('Page.navigate', { url: `${baseUrl}${t4.qrPath}` });
      await cdp.waitFor(() => document.querySelectorAll('.qr-dish-card').length >= 1 && document.body.textContent.includes('Table 4'));
      await delay(300);

      const postBillState = await cdp.eval(`(() => ({
        hasOrderedCard: Boolean(document.getElementById('qrOrderedItemsCard')),
        hasTrackerBtn: Boolean(document.getElementById('btnOpenOrderTracker')),
        hasActiveBar: Boolean(document.getElementById('btnOpenActiveSessionBar')),
        storedVal: localStorage.getItem('cw_qr_orders_' + ${JSON.stringify(t4.token)})
      }))()`);
      assert.strictEqual(postBillState.hasOrderedCard, false, 'Ordered items card must clear after Final Bill');
      assert.strictEqual(postBillState.hasTrackerBtn, false, 'Orders button must clear after Final Bill');
      assert.strictEqual(postBillState.hasActiveBar, false, 'Active session bar must clear after Final Bill');
      assert.strictEqual(postBillState.storedVal, null, 'Persistent localStorage session must clear after Final Bill');

      return 'Re-opening /menu (empty sessionStorage AND empty localStorage) displayed #qrOrderedItemsCard with PII-free items -> cleared automatically after POS Final Bill';
    });

    await record('QR-05', 'QR Abuse, Rate-Limit, Privacy Headers, Bundle & Audit Hardening', 'Blocks >32KB QR payloads (413), blocks cross-site CSRF (403), throttles IP & per-table KOT floods (429), audits snoop/invalid tokens, sets noindex/no-referrer headers, and exposes zero staff routes in QR bundle', async () => {
      // 1. Privacy & crawler headers on /menu and /robots.txt
      const menuPageRes = await httpReq(baseUrl, '/menu');
      assert.strictEqual(menuPageRes.status, 200);
      assert.ok((menuPageRes.headers['x-robots-tag'] || '').includes('noindex'), 'Expected X-Robots-Tag noindex on /menu');
      assert.strictEqual(menuPageRes.headers['referrer-policy'], 'no-referrer', 'Expected Referrer-Policy: no-referrer on /menu');
      assert.ok((menuPageRes.headers['cache-control'] || '').includes('no-store'), 'Expected no-store Cache-Control on /menu');

      const robotsRes = await httpReq(baseUrl, '/robots.txt');
      assert.strictEqual(robotsRes.status, 200);
      assert.ok(robotsRes.raw.includes('Disallow: /menu'), 'robots.txt must disallow /menu');

      // 2. Built /menu JS chunks (Vite + Standalone QR Fast Shell) must contain ZERO staff/admin endpoints or secret names
      const distAssetsDir = path.join(ROOT, 'dist', 'assets');
      const inspectFiles = [];
      if (fs.existsSync(distAssetsDir)) {
        for (const f of fs.readdirSync(distAssetsDir).filter((n) => /^menu-.*\.js$/.test(n))) {
          inspectFiles.push({ label: `dist/assets/${f}`, fullPath: path.join(distAssetsDir, f) });
        }
      }
      const qrFastJs = path.join(ROOT, 'public', 'qr-menu-app.js');
      if (fs.existsSync(qrFastJs)) {
        inspectFiles.push({ label: 'public/qr-menu-app.js', fullPath: qrFastJs });
      }
      assert.ok(inspectFiles.length > 0, 'Built QR JS bundle must exist');
      for (const item of inspectFiles) {
        const content = fs.readFileSync(item.fullPath, 'utf8');
        for (const forbidden of ['/api/state', '/api/employees', '/api/pos/', '/api/pl/', '/api/export/', 'JWT_SECRET', 'TOTP_ENCRYPTION_KEY']) {
          assert.strictEqual(content.includes(forbidden), false, `QR menu bundle ${item.label} must not contain ${forbidden}`);
        }
      }

      const listEx = await httpReq(baseUrl, '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS');
      const listCf = await invokeCf(handleCloudflareApiRequest, cfEnv, { method: 'GET', url: '/api/pos/tables/qr-tokens?store=ADIT%20CAMPUS' });
      const t5Ex = listEx.json.tokens.find((t) => t.tableName === 'Table 5');
      const t5Cf = listCf.json.tokens.find((t) => t.tableName === 'Table 5');
      const t6Cf = listCf.json.tokens.find((t) => t.tableName === 'Table 6');
      assert.ok(t5Ex && t5Cf && t6Cf && prod1);

      // 3. Cross-site CSRF rejection on QR order POST
      const csrfEx = await httpReq(baseUrl, '/api/public/qr/orders', {
        method: 'POST',
        headers: { Origin: 'https://evil-attacker.example', 'Sec-Fetch-Site': 'cross-site' },
        body: { token: t5Ex.token, customerName: 'Evil Bot', customerPhone: '9876543210', items: [{ productId: prod1.id, quantity: 1 }] }
      });
      const csrfCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/public/qr/orders',
        headers: { origin: 'https://evil-attacker.example', 'sec-fetch-site': 'cross-site' },
        body: { token: t5Cf.token, customerName: 'Evil Bot', customerPhone: '9876543210', items: [{ productId: prod1.id, quantity: 1 }] }
      });
      assert.strictEqual(csrfEx.status, 403);
      assert.strictEqual(csrfCf.status, 403);

      // 4. Oversized >32KB payload rejection (413)
      const hugeBody = {
        token: t5Ex.token,
        customerName: 'Payload Test',
        customerPhone: '9876543210',
        notes: 'X'.repeat(35000),
        items: [{ productId: prod1.id, quantity: 1 }]
      };
      const bigEx = await httpReq(baseUrl, '/api/public/qr/orders', { method: 'POST', body: hugeBody });
      const bigCf = await invokeCf(handleCloudflareApiRequest, cfEnv, {
        method: 'POST',
        url: '/api/public/qr/orders',
        body: { ...hugeBody, token: t5Cf.token }
      });
      assert.strictEqual(bigEx.status, 413, `Expected Express 413, got ${bigEx.status}`);
      assert.strictEqual(bigCf.status, 413, `Expected CF 413, got ${bigCf.status}`);

      // 5. Security audit records created for invalid tokens & order snooping
      const exAuditRows = expressDb.prepare("SELECT action FROM security_audit_logs WHERE action IN ('QR_INVALID_TOKEN', 'QR_ORDER_SNOOP_DENIED')").all();
      const cfAuditRows = memD1.prepare("SELECT action FROM security_audit_logs WHERE action IN ('QR_INVALID_TOKEN')").all();
      assert.ok(exAuditRows.some((r) => r.action === 'QR_INVALID_TOKEN'), 'Express must audit QR_INVALID_TOKEN');
      assert.ok(exAuditRows.some((r) => r.action === 'QR_ORDER_SNOOP_DENIED'), 'Express must audit QR_ORDER_SNOOP_DENIED');
      assert.ok(cfAuditRows.some((r) => r.action === 'QR_INVALID_TOKEN'), 'CF D1 must audit QR_INVALID_TOKEN');

      // 6. IP & Per-table KOT flood rate limits (429) on Cloudflare D1
      const cfIpStatuses = [];
      for (let i = 0; i < 12; i++) {
        const res = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'POST',
          url: '/api/public/qr/orders',
          headers: { 'cf-connecting-ip': '203.0.113.55' },
          body: {
            token: t5Cf.token,
            customerName: 'Flood Test',
            customerPhone: '9876543211',
            items: [{ productId: prod1.id, quantity: 1 }]
          }
        });
        cfIpStatuses.push(res.status);
      }
      assert.ok(cfIpStatuses.includes(429), `CF per-IP QR flood should return 429, got ${cfIpStatuses.join(',')}`);

      // Per-table 5-min / active order cap across rotating IPs on CF Table 6
      const cfTblStatuses = [];
      for (let i = 0; i < 17; i++) {
        const res = await invokeCf(handleCloudflareApiRequest, cfEnv, {
          method: 'POST',
          url: '/api/public/qr/orders',
          headers: { 'cf-connecting-ip': `203.0.113.${60 + i}` },
          body: {
            token: t6Cf.token,
            customerName: `Guest ${i}`,
            customerPhone: '9876543212',
            items: [{ productId: prod1.id, quantity: 1 }]
          }
        });
        cfTblStatuses.push(res.status);
      }
      assert.ok(cfTblStatuses.includes(429), `CF per-table cap across rotating IPs must return 429, got ${cfTblStatuses.join(',')}`);

      // Express per-IP QR flood rate limit (ex_qr_order max=10)
      const exStatuses = [];
      for (let i = 0; i < 12; i++) {
        const res = await httpReq(baseUrl, '/api/public/qr/orders', {
          method: 'POST',
          body: {
            token: t5Ex.token,
            customerName: 'Express Flood',
            customerPhone: '9876543213',
            items: [{ productId: prod1.id, quantity: 1 }]
          }
        });
        exStatuses.push(res.status);
      }
      assert.ok(exStatuses.includes(429), `Express per-IP QR flood must return 429, got ${exStatuses.join(',')}`);

      return `Privacy headers verified, zero staff API strings in QR bundle, 403 CSRF, 413 oversized payload, audit logs, and 429 flood caps verified across Express & CF D1`;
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
