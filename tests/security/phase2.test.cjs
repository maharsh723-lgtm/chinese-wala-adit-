const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATION_PATH = path.join(ROOT, 'd1', 'migrations', '0001_security_foundation.sql');
const D1_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\d1_pre_phase2_20261205.sql';
const SQLITE_BACKUP_PATH = 'C:\\Users\\mahar\\.gemini\\antigravity\\brain\\e13f3845-0263-4bdc-b6e7-f32dd0447557\\backups\\sqlite_pre_phase2_20261205.db';
const RBAC_PATH = path.join(ROOT, 'lib', 'security', 'rbac.js');

const results = [];
function record(id, category, desc, fn) {
  try {
    const evidence = fn();
    results.push({ id, category, desc, status: 'PASS', evidence });
  } catch (err) {
    results.push({ id, category, desc, status: 'FAIL', error: err.message });
  }
}

async function run() {
  const rbacCjs = require(RBAC_PATH);
  const rbacEsm = await import(pathToFileURL(RBAC_PATH).href);

  record('P2-01', 'Module Parity', 'ESM and Node CJS load identical 9-role RBAC module', () => {
    assert.strictEqual(Object.keys(rbacCjs.ROLES).length, 9);
    assert.strictEqual(Object.keys(rbacEsm.ROLES).length, 9);
    assert.deepStrictEqual(Object.values(rbacCjs.ROLES), Object.values(rbacEsm.ROLES));
    return '9 roles loaded identically via require() and import()';
  });

  record('P2-02', 'Backup & Restore', 'D1 remote export restores cleanly in isolated SQLite memory with exact live counts', () => {
    const sql = fs.readFileSync(D1_BACKUP_PATH, 'utf8');
    const mem = new DatabaseSync(':memory:');
    mem.exec(sql);
    const counts = {
      employees: mem.prepare('SELECT COUNT(*) c FROM employees').get().c,
      pos_orders: mem.prepare('SELECT COUNT(*) c FROM pos_orders').get().c,
      pos_customers: mem.prepare('SELECT COUNT(*) c FROM pos_customers').get().c,
      pos_products: mem.prepare('SELECT COUNT(*) c FROM pos_products').get().c,
      inventory: mem.prepare('SELECT COUNT(*) c FROM inventory').get().c,
      transactions: mem.prepare('SELECT COUNT(*) c FROM transactions').get().c
    };
    assert.strictEqual(counts.employees, 4);
    assert.strictEqual(counts.pos_products, 88);
    assert.strictEqual(counts.transactions, 95);
    assert.strictEqual(counts.inventory, 10);
    assert.strictEqual(counts.pos_customers, 1);

    const migSql = fs.readFileSync(MIGRATION_PATH, 'utf8');
    mem.exec(migSql);
    const tbls = mem.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sessions','mfa_credentials','password_reset_tokens','auth_lockouts','idempotency_keys','security_audit_logs','qr_table_tokens','data_retention_policies','security_incidents')").all();
    assert.strictEqual(tbls.length, 9);
    assert.strictEqual(mem.prepare('SELECT COUNT(*) c FROM transactions').get().c, 95);
    mem.close();
    return `Restored D1 SQL + applied 9 security tables cleanly with zero data loss (${JSON.stringify(counts)})`;
  });

  record('P2-03', 'Migration Dry-Run', 'Local SQLite backup accepts additive security migration cleanly with zero row loss', () => {
    const tmpDb = path.join(path.dirname(SQLITE_BACKUP_PATH), 'tmp_dryrun_sqlite.db');
    fs.copyFileSync(SQLITE_BACKUP_PATH, tmpDb);
    try {
      const db = new DatabaseSync(tmpDb);
      const before = db.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
      db.exec(fs.readFileSync(MIGRATION_PATH, 'utf8'));
      const after = db.prepare('SELECT COUNT(*) c FROM pos_orders').get().c;
      const tbls = db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name IN ('sessions','mfa_credentials','password_reset_tokens','auth_lockouts','idempotency_keys','security_audit_logs','qr_table_tokens','data_retention_policies','security_incidents')").get().c;
      db.close();
      assert.strictEqual(before, 69);
      assert.strictEqual(after, 69);
      assert.strictEqual(tbls, 9);
      return `SQLite dry-run created 9 security tables; pos_orders preserved (${after})`;
    } finally {
      if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
    }
  });

  record('P2-04', 'Zero-Trust Auth', 'Unauthenticated or unknown roles are denied by default', () => {
    const r1 = rbacCjs.authorize(null, rbacCjs.PERMISSIONS.ORDER_READ);
    const r2 = rbacCjs.authorize({ id: 'u1', roleKey: 'guest', store: 'All' }, rbacCjs.PERMISSIONS.MENU_READ);
    assert.strictEqual(r1.status, 401);
    assert.strictEqual(r2.status, 403);
    return `Unauthenticated=${r1.status}, unknownRole=${r2.status}`;
  });

  record('P2-05', 'Least Privilege', 'Cashier blocked from staff admin, refunds, exports, and wipes', () => {
    const cashier = { id: 'c1', roleKey: 'cashier', store: 'ADIT CAMPUS' };
    assert.strictEqual(rbacCjs.authorize(cashier, rbacCjs.PERMISSIONS.ORDER_CREATE, { requestedStore: 'ADIT CAMPUS' }).ok, true);
    for (const perm of [
      rbacCjs.PERMISSIONS.STAFF_WRITE,
      rbacCjs.PERMISSIONS.STAFF_RESET_PASSWORD,
      rbacCjs.PERMISSIONS.ORDER_REFUND,
      rbacCjs.PERMISSIONS.ORDER_VOID_DELETE,
      rbacCjs.PERMISSIONS.PL_EXPORT,
      rbacCjs.PERMISSIONS.PL_CLEAR,
      rbacCjs.PERMISSIONS.ORDERS_CLEAR
    ]) {
      assert.strictEqual(rbacCjs.authorize(cashier, perm, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    }
    return 'Cashier allowed billing in own store, denied 7 privileged operations';
  });

  record('P2-06', 'Role Isolation', 'Kitchen Staff, Delivery Staff, and Auditor boundaries enforced strictly', () => {
    const kitchen = { id: 'k1', roleKey: 'kitchen_staff', store: 'ADIT CAMPUS' };
    const auditor = { id: 'a1', roleKey: 'auditor', store: 'All' };
    const delivery = { id: 'd1', roleKey: 'delivery_staff', store: 'ADIT CAMPUS' };
    assert.strictEqual(rbacCjs.authorize(kitchen, rbacCjs.PERMISSIONS.KDS_UPDATE, { requestedStore: 'ADIT CAMPUS' }).ok, true);
    assert.strictEqual(rbacCjs.authorize(kitchen, rbacCjs.PERMISSIONS.CUSTOMER_READ, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    assert.strictEqual(rbacCjs.authorize(kitchen, rbacCjs.PERMISSIONS.ORDER_CREATE, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    assert.strictEqual(rbacCjs.authorize(delivery, rbacCjs.PERMISSIONS.DELIVERY_UPDATE, { requestedStore: 'ADIT CAMPUS' }).ok, true);
    assert.strictEqual(rbacCjs.authorize(delivery, rbacCjs.PERMISSIONS.PL_EXPORT, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    assert.strictEqual(rbacCjs.authorize(auditor, rbacCjs.PERMISSIONS.AUDIT_READ, { requestedStore: 'All' }).ok, true);
    assert.strictEqual(rbacCjs.authorize(auditor, rbacCjs.PERMISSIONS.ORDER_CREATE, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    assert.strictEqual(rbacCjs.authorize(auditor, rbacCjs.PERMISSIONS.ORDER_REFUND, { requestedStore: 'ADIT CAMPUS' }).status, 403);
    return 'Kitchen, Delivery, and read-only Auditor boundaries verified';
  });

  record('P2-07', 'Branch Isolation', 'Branch users blocked from accessing other branches or All scope', () => {
    const bm = { id: 'm1', roleKey: 'sm', store: 'ADIT CAMPUS' };
    assert.strictEqual(rbacCjs.authorize(bm, rbacCjs.PERMISSIONS.ORDER_READ, { requestedStore: 'ADIT CAMPUS' }).ok, true);
    assert.strictEqual(rbacCjs.authorize(bm, rbacCjs.PERMISSIONS.ORDER_READ, { requestedStore: 'LP SAVANI' }).status, 403);
    assert.strictEqual(rbacCjs.authorize(bm, rbacCjs.PERMISSIONS.ORDER_READ, { requestedStore: 'All' }).status, 403);
    return 'Cross-branch and All-branch access blocked for branch-scoped Manager';
  });

  record('P2-08', 'Escalation Guard', 'Only Super Admin can assign Owner/Super Admin; Manager cannot assign roles', () => {
    assert.strictEqual(rbacCjs.canAssignRole('super_admin', 'owner'), true);
    assert.strictEqual(rbacCjs.canAssignRole('owner', 'manager'), true);
    assert.strictEqual(rbacCjs.canAssignRole('owner', 'owner'), false);
    assert.strictEqual(rbacCjs.canAssignRole('owner', 'super_admin'), false);
    assert.strictEqual(rbacCjs.canAssignRole('manager', 'cashier'), false);
    return 'Role assignment escalation rules verified';
  });

  console.log(JSON.stringify({ summary: { total: results.length, passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length }, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exit(1);
}

run();
