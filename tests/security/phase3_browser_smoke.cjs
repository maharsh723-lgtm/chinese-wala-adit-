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
const SQLITE_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\sqlite_pre_phase2_20261205.db';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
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
  async waitFor(fnExpr, timeoutMs = 12000) {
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
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error('Google Chrome binary not found at ' + CHROME_PATH);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-phase3-ui-'));
  const tmpDb = path.join(tmpDir, 'ui_isolated.db');
  const tmpProfile = path.join(tmpDir, 'chrome-profile');
  fs.mkdirSync(tmpProfile, { recursive: true });
  fs.copyFileSync(SQLITE_BACKUP_PATH, tmpDb);

  const testSecret = crypto.randomBytes(48).toString('hex');
  const testUiPw = 'UiOwner#' + crypto.randomBytes(6).toString('hex') + '9!';

  process.env.DB_FILE = tmpDb;
  process.env.JWT_SECRET = testSecret;
  process.env.TOTP_ENCRYPTION_KEY = crypto.randomBytes(48).toString('hex');

  const { app, dbReady } = require(path.join(ROOT, 'server.cjs'));
  const { hashPassword } = require(path.join(ROOT, 'src', 'cryptoHelper.cjs'));
  await dbReady();

  const dbConn = new DatabaseSync(tmpDb);
  dbConn.prepare(`
    INSERT OR REPLACE INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary, token_version)
    VALUES ('TEST_UI_OWNER', 'Test UI Owner', 'Owner', '9000000001', '09:00', 'owner', ?, 'Active', 'All', NULL, '[]', 0, 1)
  `).run(hashPassword(testUiPw));
  dbConn.close();

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const appUrl = `http://127.0.0.1:${port}/`;

  let chromeProc = null;
  let cdp = null;

  try {
    const devToolsPort = 19222 + Math.floor(Math.random() * 500);
    chromeProc = spawn(CHROME_PATH, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${tmpProfile}`,
      `--remote-debugging-port=${devToolsPort}`,
      'about:blank'
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    // Wait for DevTools JSON endpoint
    let pageWsUrl = null;
    const startWait = Date.now();
    while (Date.now() - startWait < 12000) {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${devToolsPort}/json/list`)).json();
        const page = targets.find(t => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) {
          pageWsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await delay(150);
    }
    if (!pageWsUrl) throw new Error('Chrome DevTools WebSocket did not start in time');

    cdp = new CdpClient(pageWsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__cspViolations = []; document.addEventListener('securitypolicyviolation', (e) => { window.__cspViolations.push({ directive: e.violatedDirective, blockedURI: e.blockedURI }); });`
    });

    const exceptions = [];
    // Navigate unauthenticated to POS app
    await cdp.send('Page.navigate', { url: appUrl });
    await cdp.waitFor(() => window._appInitialized === true && Boolean(document.getElementById('login-overlay')) && Boolean(document.getElementById('login-username')), 30000);
    await delay(300);

    // 1. Assert fail-closed initial unauthenticated state
    const unauthCheck = await cdp.eval(`(() => {
      const ov = document.getElementById('login-overlay');
      const opts = document.querySelectorAll('.role-option[data-role]');
      return {
        overlayDisplay: getComputedStyle(ov).display,
        jwtInStorage: localStorage.getItem('bk_jwt_token'),
        roleInStorage: localStorage.getItem('bk_current_role_key'),
        authenticatedFlag: Boolean(window._cwAuthenticated),
        roleSwitcherCount: opts.length
      };
    })()`);
    assert.strictEqual(unauthCheck.overlayDisplay, 'flex', 'Login overlay must block unauthenticated access');
    assert.strictEqual(unauthCheck.jwtInStorage, null, 'No JWT must exist in localStorage');
    assert.strictEqual(unauthCheck.roleInStorage, null, 'No role must auto-login on startup');
    assert.strictEqual(unauthCheck.authenticatedFlag, false);
    assert.strictEqual(unauthCheck.roleSwitcherCount, 0, 'Client-side role switcher options must be removed');

    // 2. Bad password keeps login overlay locked and shows error
    await cdp.eval(`(() => {
      document.getElementById('login-username').value = 'TEST_UI_OWNER';
      document.getElementById('login-password').value = 'WrongPass123!';
      document.getElementById('login-submit-btn').click();
    })()`);
    await cdp.waitFor(() => Boolean(document.getElementById('login-error-msg')?.textContent?.trim()));
    const badLoginOverlay = await cdp.eval(`getComputedStyle(document.getElementById('login-overlay')).display`);
    assert.strictEqual(badLoginOverlay, 'flex');

    // 3. Valid password triggers mandatory Owner MFA setup UI -> complete TOTP verification -> hides overlay and loads Billing cleanly
    await cdp.eval(`(() => {
      document.getElementById('login-username').value = 'TEST_UI_OWNER';
      document.getElementById('login-password').value = ${JSON.stringify(testUiPw)};
      document.getElementById('login-submit-btn').click();
    })()`);
    await cdp.waitFor(() => {
      const panel = document.getElementById('login-mfa-setup-panel');
      const sec = document.getElementById('login-mfa-secret');
      return Boolean(panel && getComputedStyle(panel).display !== 'none' && sec && sec.textContent && sec.textContent.trim().length >= 16);
    });
    const mfaSecretBase32 = await cdp.eval(`document.getElementById('login-mfa-secret').textContent.trim()`);
    const totpMod = await import(pathToFileURL(path.join(ROOT, 'lib', 'security', 'totp.js')).href);
    const uiTotpCode = await totpMod.generateTotpCode(mfaSecretBase32);
    await cdp.eval(`(() => {
      document.getElementById('login-mfa-code').value = ${JSON.stringify(uiTotpCode)};
      document.getElementById('login-submit-btn').click();
    })()`);
    await cdp.waitFor(() => getComputedStyle(document.getElementById('login-overlay')).display === 'none' && Boolean(window._cwAuthenticated));

    const postLoginState = await cdp.eval(`(() => {
      const billNav = document.querySelector('.nav-item[data-target="billing"]');
      if (billNav) billNav.click();
      return {
        overlayDisplay: getComputedStyle(document.getElementById('login-overlay')).display,
        jwtInStorage: localStorage.getItem('bk_jwt_token'),
        headerUserName: document.getElementById('headerUserName')?.textContent,
        roleLabel: document.getElementById('currentRoleText')?.textContent
      };
    })()`);
    assert.strictEqual(postLoginState.overlayDisplay, 'none');
    assert.strictEqual(postLoginState.jwtInStorage, null, 'Access token must NEVER be written to localStorage');
    assert.ok(postLoginState.headerUserName.includes('Test UI Owner'));

    await cdp.waitFor(() => document.querySelectorAll('#posProductGrid .pos-product-tile').length >= 10);
    const menuCardsCount = await cdp.eval(`document.querySelectorAll('#posProductGrid .pos-product-tile').length`);
    assert.ok(menuCardsCount >= 10, 'Billing menu items must load cleanly after login');

    // 4. Reload verifies HttpOnly cookie persistence across page reload
    await cdp.eval(`window.__cwPreReload = 1;`);
    await cdp.send('Page.reload', {});
    await cdp.waitFor(() => !window.__cwPreReload && Boolean(document.getElementById('login-overlay')) && document.readyState === 'complete');
    await cdp.waitFor(() => window._cwAuthenticated === true && getComputedStyle(document.getElementById('login-overlay')).display === 'none');
    const reloadOverlay = await cdp.eval(`getComputedStyle(document.getElementById('login-overlay')).display`);
    assert.strictEqual(reloadOverlay, 'none', 'Valid HttpOnly session should stay signed in across reload');

    // 5. Logout revokes session, clears client state, and restores login overlay across reload
    await cdp.eval(`(() => {
      document.getElementById('btn-logout').click();
    })()`);
    await cdp.waitFor(() => getComputedStyle(document.getElementById('login-overlay')).display === 'flex' && window._cwAuthenticated === false);

    await cdp.eval(`window.__cwPreReload2 = 1;`);
    await cdp.send('Page.reload', {});
    await cdp.waitFor(() => !window.__cwPreReload2 && Boolean(document.getElementById('login-overlay')) && document.readyState === 'complete');
    await delay(500);
    const postLogoutReloadOverlay = await cdp.eval(`getComputedStyle(document.getElementById('login-overlay')).display`);
    assert.strictEqual(postLogoutReloadOverlay, 'flex', 'After logout, reload must stay fail-closed on login overlay');

    for (const ev of cdp.events) {
      if (ev.method === 'Runtime.exceptionThrown') {
        exceptions.push(ev.params?.exceptionDetails?.text || 'exception');
      }
    }
    const cspViolations = (await cdp.eval(`window.__cspViolations || []`)) || [];
    assert.strictEqual(exceptions.length, 0, 'Unexpected runtime exceptions: ' + exceptions.join('; '));
    assert.strictEqual(cspViolations.length, 0, 'Unexpected CSP violations: ' + JSON.stringify(cspViolations));

    console.log(JSON.stringify({
      status: 'PASS',
      evidence: {
        unauthenticatedBlocked: unauthCheck.overlayDisplay === 'flex',
        roleSwitcherRemoved: unauthCheck.roleSwitcherCount === 0,
        jwtNeverInLocalStorage: postLoginState.jwtInStorage === null,
        headerUserName: postLoginState.headerUserName,
        menuCardsLoaded: menuCardsCount,
        httpOnlyReloadPersisted: reloadOverlay === 'none',
        logoutRestoredLoginAcrossReload: postLogoutReloadOverlay === 'flex',
        runtimeExceptions: exceptions.length,
        cspViolations: cspViolations.length
      }
    }, null, 2));
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) {
      try { chromeProc.kill('SIGKILL'); } catch {}
    }
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

run().catch((err) => {
  console.error('BROWSER SMOKE FAILED:', err);
  process.exit(1);
});
