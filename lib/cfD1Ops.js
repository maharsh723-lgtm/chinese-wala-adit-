import { buildSimplePdfBytes } from './cfD1Reports.js';
import {
  dbAll,
  dbBatch,
  dbFirst,
  dbRun,
  getEstimatedUnitCost,
  getIstDateTime,
  matchIngredientToInventory,
  processDueReservationAlertsD1,
  safeJsonParse
} from './cfHelpers.js';
import {
  ensureKitchenItemColumns,
  normalizeKitchenStatus,
  sanitizeKitchenOrderItemRow,
  sanitizeKitchenOrderRow
} from './kitchenService.js';
import { hashPasswordPbkdf2, validatePasswordStrength } from './security/cryptoWeb.js';
import {
  formatReservationLocalTime,
  isReservationAlertDue,
  maskReservationPhone,
  sanitizeReservationRow
} from './security/reservationValidator.js';
import {
  filterCustomersForUser,
  filterEmployeesMapForUser,
  filterRowsByUserBranch,
  validateSafePdfUpload
} from './security/containment.js';
import { PERMISSIONS, authorize, canAssignRole, hasPermission, normalizeRoleKey } from './security/rbac.js';
import { listRolesWithAccess } from './security/roleStore.js';
import { adminResetEmployeePassword, appendSecurityAudit } from './security/sessionEngine.js';
import {
  toPaise,
  validateExpenseInput,
  validateInventoryInput,
  validatePurchaseInput,
  validateRequisitionOrder,
  validateWastageInput
} from './security/financeValidator.js';

function getOffsetIsoDate(offsetDays) {
  return new Date(Date.now() - offsetDays * 86400000).toISOString().split('T')[0];
}

async function syncInventoryCostsFromRecipesD1(db) {
  try {
    const recipes = await dbAll(db, 'SELECT ingredients FROM recipes');
    const ingredientCostsMap = {};
    for (const r of recipes) {
      const ingList = safeJsonParse(r.ingredients, []);
      if (!Array.isArray(ingList)) continue;
      for (const ing of ingList) {
        if (!ing.name || !ing.qty || ing.cost === undefined) continue;
        const name = String(ing.name).trim();
        const qty = parseFloat(ing.qty);
        const cost = parseFloat(ing.cost);
        if (qty > 0) {
          if (!ingredientCostsMap[name]) ingredientCostsMap[name] = [];
          ingredientCostsMap[name].push(cost / qty);
        }
      }
    }
    const stmts = Object.entries(ingredientCostsMap).map(([name, rates]) => ({
      sql: 'UPDATE inventory SET unitCost = ? WHERE label = ?',
      params: [rates.reduce((a, b) => a + b, 0) / rates.length, name]
    }));
    if (stmts.length) await dbBatch(db, stmts);
  } catch (err) {
    console.error('Error syncing inventory costs from recipes in D1:', err);
  }
}

const STATE_VERSION_SQL = `
  SELECT (
    (SELECT COUNT(*) FROM pos_orders) || ':' ||
    (SELECT COALESCE(MAX(id), '') FROM pos_orders) || ':' ||
    (SELECT COALESCE(SUM(grandTotal), 0) FROM pos_orders) || ':' ||
    (SELECT COUNT(*) FROM pos_orders WHERE status = 'Active') || ':' ||
    (SELECT COUNT(*) FROM pos_kitchen_orders WHERE status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched')) || ':' ||
    (SELECT COUNT(*) FROM pos_order_items WHERE COALESCE(kitchenStatus, 'Pending') != 'Pending') || ':' ||
    (SELECT COALESCE(MAX(kitchenUpdatedAt), '') FROM pos_order_items) || ':' ||
    (SELECT COUNT(*) FROM pos_products) || ':' ||
    (SELECT COALESCE(SUM(price), 0) FROM pos_products) || ':' ||
    (SELECT COUNT(*) FROM inventory) || ':' ||
    (SELECT COALESCE(SUM(stock), 0) FROM inventory) || ':' ||
    (SELECT COUNT(*) FROM expenses) || ':' ||
    (SELECT COALESCE(SUM(amount), 0) FROM expenses) || ':' ||
    (SELECT COUNT(*) FROM purchases) || ':' ||
    (SELECT COUNT(*) FROM employees) || ':' ||
    (SELECT COALESCE(SUM(loyaltyPoints), 0) FROM pos_customers) || ':' ||
    (SELECT COUNT(*) FROM pos_tables WHERE status != 'Available') || ':' ||
    (SELECT COUNT(*) FROM table_reservations) || ':' ||
    (SELECT COALESCE(MAX(updatedAt), '') FROM table_reservations) || ':' ||
    (SELECT COUNT(*) FROM recipes) || ':' ||
    (SELECT COUNT(*) FROM wastage) || ':' ||
    (SELECT COUNT(*) FROM checklists) || ':' ||
    (SELECT COUNT(*) FROM eod_reports) || ':' ||
    (SELECT COUNT(*) FROM leave_requests) || ':' ||
    (SELECT COUNT(*) FROM notifications) || ':' ||
    (SELECT COUNT(*) FROM notifications WHERE isRead = 0) || ':' ||
    (SELECT COALESCE(MAX(timestamp), '') FROM pos_audit_logs)
  ) AS version
`;

async function getStateVersionD1(db) {
  const row = await dbFirst(db, STATE_VERSION_SQL).catch(() => null);
  return (row && row.version) ? String(row.version) : String(Date.now());
}

export async function handleOpsRoutes({ db, dbAdapter, cfEnv, method, pathname, query, body, headers, user, clientIp = 'unknown', sendJson, sendText, sendPdf }) {
  // Helper: enforce RBAC permission and optional branch scope cleanly
  const requirePerm = (perm, requestedStore = null) => authorize(user, perm, { requestedStore });

  if (pathname === '/api/state-version' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.MENU_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const version = await getStateVersionD1(db);
    return sendJson(200, { version: `${version}:${auth.roleKey}:${auth.store}` }, { 'Cache-Control': 'no-store, no-cache, must-revalidate, private' });
  }

  if (pathname === '/api/state' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.MENU_READ, (query && query.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    await ensureKitchenItemColumns(dbAdapter, db).catch(() => {});
    const canReadTablesForAlert = hasPermission(user, PERMISSIONS.TABLE_READ);
    if (canReadTablesForAlert) {
      await processDueReservationAlertsD1(db, auth.store).catch(() => []);
    }
    const rawVersion = await getStateVersionD1(db);
    const stateVersion = `${rawVersion}:${auth.roleKey}:${auth.store}`;
    const knownVersion = query && query.knownVersion ? String(query.knownVersion) : '';
    if (knownVersion && knownVersion === stateVersion) {
      return sendJson(
        200,
        { unchanged: true, version: stateVersion },
        { 'Cache-Control': 'no-store, no-cache, must-revalidate, private' }
      );
    }

    const canReadFinance = hasPermission(user, PERMISSIONS.FINANCE_READ);
    const canReadEod = canReadFinance || hasPermission(user, PERMISSIONS.EOD_WRITE);
    const canReadProcurement = hasPermission(user, PERMISSIONS.PROCUREMENT_READ);
    const canReadCustomers = hasPermission(user, PERMISSIONS.CUSTOMER_READ);
    const canViewFullCustomerPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
    const canReadOrders = hasPermission(user, PERMISSIONS.ORDER_READ);
    const canReadKds = canReadOrders || hasPermission(user, PERMISSIONS.KDS_READ);
    const isKitchenOnlyView = canReadKds && !canReadOrders;
    const canReadInventory = hasPermission(user, PERMISSIONS.INVENTORY_READ);
    const canReadWastage = canReadInventory || hasPermission(user, PERMISSIONS.WASTAGE_WRITE);
    const canReadRecipes = hasPermission(user, PERMISSIONS.RECIPE_READ);
    const canReadAudit = hasPermission(user, PERMISSIONS.AUDIT_READ);
    const canReadTables = hasPermission(user, PERMISSIONS.TABLE_READ);
    const canManageTables = hasPermission(user, PERMISSIONS.TABLE_MANAGE);
    const canApproveLeave = hasPermission(user, PERMISSIONS.STAFF_LEAVE_APPROVE) || hasPermission(user, PERMISSIONS.STAFF_WRITE);
    const canReadSops = hasPermission(user, PERMISSIONS.SOP_READ);
    const canReadChecklists = canReadFinance || hasPermission(user, PERMISSIONS.CHECKLIST_WRITE);
    const { dateStr: istTodayStr } = getIstDateTime();

    const [
      empRows,
      leaveRequestsRaw,
      sopsRaw,
      inventoryRaw,
      wastageRaw,
      checklistRows,
      eodReportsRaw,
      recipesRaw,
      productSalesRaw,
      posProducts,
      posModifiers,
      posCustomersRaw,
      posTablesRaw,
      tableReservationsRaw,
      posCoupons,
      posOrdersRaw,
      posOrderItemsRaw,
      posKitchenOrdersRaw,
      posAuditLogsRaw,
      posStockMovementRaw,
      purchasesRaw,
      expensesRaw,
      topRows
    ] = await Promise.all([
      dbAll(db, 'SELECT id, name, role, mobile, shiftStart, roleKey, status, store, activePunch, history FROM employees'),
      dbAll(db, 'SELECT * FROM leave_requests'),
      canReadSops ? dbAll(db, 'SELECT * FROM sops') : Promise.resolve([]),
      canReadInventory ? dbAll(db, 'SELECT * FROM inventory') : Promise.resolve([]),
      canReadWastage ? dbAll(db, 'SELECT * FROM wastage') : Promise.resolve([]),
      canReadChecklists ? dbAll(db, 'SELECT * FROM checklists') : Promise.resolve([]),
      canReadEod ? dbAll(db, 'SELECT * FROM eod_reports') : Promise.resolve([]),
      canReadRecipes ? dbAll(db, 'SELECT * FROM recipes') : Promise.resolve([]),
      canReadFinance ? dbAll(db, 'SELECT * FROM product_sales ORDER BY date DESC LIMIT 1500') : Promise.resolve([]),
      dbAll(db, 'SELECT * FROM pos_products'),
      dbAll(db, 'SELECT * FROM pos_modifiers'),
      canReadCustomers ? dbAll(db, 'SELECT * FROM pos_customers') : Promise.resolve([]),
      canReadTables ? dbAll(db, 'SELECT * FROM pos_tables') : Promise.resolve([]),
      (canReadTables && (canReadOrders || canManageTables)) ? dbAll(db, 'SELECT * FROM table_reservations ORDER BY reservationTime ASC').catch(() => []) : Promise.resolve([]),
      canReadOrders ? dbAll(db, 'SELECT * FROM pos_coupons') : Promise.resolve([]),
      canReadOrders
        ? dbAll(db, 'SELECT * FROM pos_orders ORDER BY date DESC, time DESC LIMIT 1000')
        : (isKitchenOnlyView
            ? dbAll(
                db,
                "SELECT id, date, time, orderType, tableName, status, store, source, tokenNumber, dToken, deliveryStatus, estimatedPickupTime, adminNotes FROM pos_orders WHERE status = 'Active' OR (date = ? AND status NOT IN ('Cancelled', 'Deleted', 'Refunded') AND (tableName IS NULL OR TRIM(tableName) = '')) ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 200",
                [istTodayStr]
              )
            : Promise.resolve([])),
      canReadOrders
        ? dbAll(db, 'SELECT oi.* FROM pos_order_items oi WHERE oi.orderId IN (SELECT id FROM pos_orders ORDER BY date DESC, time DESC LIMIT 1000)')
        : (isKitchenOnlyView
            ? dbAll(
                db,
                "SELECT oi.id, oi.orderId, oi.productId, oi.productName, oi.quantity, oi.modifiers, oi.instructions, oi.kitchenStatus, oi.kitchenUpdatedAt FROM pos_order_items oi WHERE oi.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active' OR (date = ? AND status NOT IN ('Cancelled', 'Deleted', 'Refunded') AND (tableName IS NULL OR TRIM(tableName) = '')) ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 200)",
                [istTodayStr]
              )
            : Promise.resolve([])),
      canReadKds
        ? dbAll(
            db,
            canReadOrders
              ? "SELECT ko.* FROM pos_kitchen_orders ko WHERE ko.status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched') OR ko.orderId IN (SELECT id FROM pos_orders ORDER BY date DESC, time DESC LIMIT 300)"
              : "SELECT ko.* FROM pos_kitchen_orders ko WHERE ko.status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched') OR ko.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active')"
          )
        : Promise.resolve([]),
      canReadAudit ? dbAll(db, 'SELECT * FROM pos_audit_logs ORDER BY timestamp DESC LIMIT 200') : Promise.resolve([]),
      canReadInventory ? dbAll(db, 'SELECT * FROM pos_stock_movement ORDER BY timestamp DESC LIMIT 500') : Promise.resolve([]),
      canReadProcurement ? dbAll(db, 'SELECT * FROM purchases ORDER BY date DESC LIMIT 1500') : Promise.resolve([]),
      canReadFinance ? dbAll(db, 'SELECT * FROM expenses ORDER BY date DESC LIMIT 1500') : Promise.resolve([]),
      (canReadOrders || canReadFinance)
        ? dbAll(
            db,
            "SELECT o.store, oi.productName, SUM(oi.quantity) as qty FROM pos_order_items oi JOIN pos_orders o ON oi.orderId = o.id WHERE o.status NOT IN ('Refunded', 'Cancelled', 'Deleted', 'Active') GROUP BY o.store, oi.productName ORDER BY o.store, qty DESC"
          ).catch(() => [])
        : Promise.resolve([])
    ]);

    // Never leak password hashes or other branches' staff details
    const employees = filterEmployeesMapForUser(empRows, user, safeJsonParse);
    const leaveBranchRows = filterRowsByUserBranch(leaveRequestsRaw, user, 'store');
    const leaveRequests = canApproveLeave
      ? leaveBranchRows
      : leaveBranchRows.filter((lr) => String(lr.empId || '') === String(user.id || ''));
    const sops = filterRowsByUserBranch(sopsRaw, user, 'store');
    const inventory = filterRowsByUserBranch(inventoryRaw, user, 'store');
    const wastage = filterRowsByUserBranch(wastageRaw, user, 'store');
    const eodReports = filterRowsByUserBranch(eodReportsRaw, user, 'store');
    const productSales = filterRowsByUserBranch(productSalesRaw, user, 'store');
    const posTables = filterRowsByUserBranch(posTablesRaw, user, 'store');
    const tableReservations = canReadTables
      ? filterRowsByUserBranch(tableReservationsRaw, user, 'store')
          .map((r) => sanitizeReservationRow(r, canViewFullCustomerPii))
          .filter(Boolean)
      : [];
    const posOrdersScoped = filterRowsByUserBranch(posOrdersRaw, user, 'store');
    const posOrders = isKitchenOnlyView
      ? posOrdersScoped.map(sanitizeKitchenOrderRow).filter(Boolean)
      : posOrdersScoped;
    const allowedOrderIds = new Set(posOrders.map((o) => o.id));
    const posOrderItemsScoped = auth.store === 'All'
      ? posOrderItemsRaw
      : posOrderItemsRaw.filter((oi) => allowedOrderIds.has(oi.orderId));
    const posOrderItems = isKitchenOnlyView
      ? posOrderItemsScoped.map(sanitizeKitchenOrderItemRow).filter(Boolean)
      : posOrderItemsScoped.map((oi) => ({
          ...oi,
          kitchenStatus: normalizeKitchenStatus(oi.kitchenStatus)
        }));
    const posKitchenOrders = filterRowsByUserBranch(posKitchenOrdersRaw, user, 'store');
    const posAuditLogs = auth.store === 'All'
      ? posAuditLogsRaw
      : filterRowsByUserBranch(posAuditLogsRaw, user, 'store');
    const posStockMovement = filterRowsByUserBranch(posStockMovementRaw, user, 'store');
    const purchases = filterRowsByUserBranch(purchasesRaw, user, 'store');
    const expenses = filterRowsByUserBranch(expensesRaw, user, 'store');
    const posCustomersBranch = canReadCustomers
      ? filterRowsByUserBranch(posCustomersRaw.map((c) => ({ ...c, store: c.store || 'ADIT CAMPUS' })), user, 'store')
      : [];
    const posCustomers = canReadCustomers ? filterCustomersForUser(posCustomersBranch, canViewFullCustomerPii) : [];

    const checklists = filterRowsByUserBranch(checklistRows, user, 'store').map((row) => ({
      id: row.id,
      type: row.type,
      store: row.store,
      date: row.date,
      progress: row.progress,
      completed: row.completed,
      items: safeJsonParse(row.items, []),
      photo: row.photo || null
    }));

    const recipes = recipesRaw.map((row) => ({
      id: row.id,
      name: row.name,
      portion: row.portion,
      status: row.status,
      ingredients: safeJsonParse(row.ingredients, []),
      ...(canReadFinance ? { rawCost: row.rawCost, retailPrice: row.retailPrice } : {})
    }));

    const topSellingByStore = auth.store === 'All'
      ? { 'ADIT CAMPUS': [], 'LP SAVANI': [], 'GAURAV PATH': [], 'SUDAMA CHOWK': [] }
      : { [auth.store]: [] };
    for (const r of topRows) {
      if (topSellingByStore[r.store] && topSellingByStore[r.store].length < 5) {
        topSellingByStore[r.store].push({ productName: r.productName, qty: r.qty });
      }
    }

    return sendJson(
      200,
      {
        version: stateVersion,
        topSellingByStore,
        employees,
        leaveRequests,
        purchaseRequests: [],
        sops,
        inventory,
        wastage,
        checklists,
        eodReports,
        recipes,
        productSales,
        posProducts: posProducts.map((p) => ({ ...p, ingredients: safeJsonParse(p.ingredients, []) })),
        posModifiers,
        posCustomers,
        posTables,
        tableReservations,
        posCoupons,
        posKitchenOrders: posKitchenOrders.map((k) => ({ ...k, items: safeJsonParse(k.items, []) })),
        posOrders,
        posOrderItems,
        posAuditLogs,
        posStockMovement,
        purchases,
        expenses
      },
      { 'Cache-Control': 'no-store, no-cache, must-revalidate, private' }
    );
  }

  // === EMPLOYEES ===
  if (pathname === '/api/employees' && method === 'POST') {
    const { id, name, mobile, role, shiftStart, roleKey, password, status, store, activePunch, history, salary } = body || {};
    const auth = requirePerm(PERMISSIONS.STAFF_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const rawRoleInput = String(roleKey || role || 'cashier').trim();
    const builtinRole = normalizeRoleKey(rawRoleInput);
    let finalRoleKey = builtinRole;
    let finalRoleLabel = role;
    let allowCustom = false;
    if (!builtinRole) {
      const rolesList = await listRolesWithAccess({ dbAdapter, cacheKey: db });
      const customMatch = rolesList.find((r) => r.roleKey === rawRoleInput.toLowerCase());
      if (customMatch) {
        finalRoleKey = customMatch.roleKey;
        finalRoleLabel = customMatch.displayName || role;
        allowCustom = true;
      }
    }
    if (!finalRoleKey || !canAssignRole(auth.baseRoleKey || auth.roleKey, finalRoleKey, { allowCustomRoleKey: allowCustom })) {
      return sendJson(403, { error: 'Forbidden: cannot create an account with equal or higher privileges.' });
    }
    const minPwLen = (finalRoleKey === 'owner' || finalRoleKey === 'super_admin') ? 12 : 10;
    const pwStrength = validatePasswordStrength(String(password || ''), { minLength: minPwLen });
    if (!pwStrength.ok) {
      return sendJson(400, { error: pwStrength.error });
    }
    const checkMobile = await dbFirst(db, 'SELECT COUNT(*) as count FROM employees WHERE mobile = ?', [mobile]);
    if (checkMobile && checkMobile.count > 0) {
      return sendJson(400, { error: 'This mobile number is already registered.' });
    }
    const hashed = await hashPasswordPbkdf2(String(password).trim(), 100000);
    const assignedStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    await dbRun(
      db,
      'INSERT INTO employees (id, name, role, mobile, shiftStart, roleKey, password, status, store, activePunch, history, salary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, name, finalRoleLabel, mobile, shiftStart, finalRoleKey, hashed, status || 'Active', assignedStore, activePunch ? JSON.stringify(activePunch) : null, JSON.stringify(history || []), salary || 0]
    );
    await appendSecurityAudit({ dbAdapter, action: 'EMPLOYEE_CREATED', user, resourceType: 'employee', resourceId: id, result: 'SUCCESS', details: { roleKey: finalRoleKey, store: assignedStore }, ip: clientIp });
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/employees/punch-in' && method === 'POST') {
    const { empId, activePunch } = body || {};
    const targetId = String(empId || user.id || '');
    const targetEmp = await dbFirst(db, 'SELECT id, store FROM employees WHERE id = ?', [targetId]);
    if (!targetEmp) return sendJson(404, { error: 'Employee not found.' });
    const perm = targetId === user.id ? PERMISSIONS.STAFF_SELF_ATTENDANCE : PERMISSIONS.STAFF_WRITE;
    const auth = requirePerm(perm, targetEmp.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    await dbRun(db, 'UPDATE employees SET activePunch = ? WHERE id = ?', [JSON.stringify(activePunch), targetId]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/employees/punch-out' && method === 'POST') {
    const { empId, history } = body || {};
    const targetId = String(empId || user.id || '');
    const targetEmp = await dbFirst(db, 'SELECT id, store FROM employees WHERE id = ?', [targetId]);
    if (!targetEmp) return sendJson(404, { error: 'Employee not found.' });
    const perm = targetId === user.id ? PERMISSIONS.STAFF_SELF_ATTENDANCE : PERMISSIONS.STAFF_WRITE;
    const auth = requirePerm(perm, targetEmp.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    await dbRun(db, 'UPDATE employees SET activePunch = NULL, history = ? WHERE id = ?', [JSON.stringify(history), targetId]);
    return sendJson(200, { success: true });
  }

  let match = pathname.match(/^\/api\/employees\/([^/]+)\/status$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const targetEmp = await dbFirst(db, 'SELECT id, roleKey, store FROM employees WHERE id = ?', [id]);
    if (!targetEmp) return sendJson(404, { error: 'Employee not found' });
    const auth = requirePerm(PERMISSIONS.STAFF_WRITE, targetEmp.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (String(targetEmp.id) !== String(user.id) && !canAssignRole(auth.roleKey, targetEmp.roleKey)) {
      return sendJson(403, { error: 'Forbidden: cannot modify status of peer or higher privilege account.' });
    }
    const { status } = body || {};
    if (status === 'Deactivated') {
      await dbRun(db, 'UPDATE employees SET status = ?, activePunch = NULL WHERE id = ?', [status, id]);
      await dbRun(db, 'UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE user_id = ? AND revoked_at IS NULL', [new Date().toISOString(), 'deactivated', id]).catch(() => {});
    } else {
      await dbRun(db, 'UPDATE employees SET status = ? WHERE id = ?', [status, id]);
    }
    return sendJson(200, { success: true });
  }

  match = pathname.match(/^\/api\/employees\/([^/]+)\/reset-password$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const resetRes = await adminResetEmployeePassword({
      actor: user,
      targetEmpId: id,
      newPassword: body && body.newPassword,
      dbAdapter,
      hashPasswordFn: (pw) => hashPasswordPbkdf2(pw, 100000),
      ip: clientIp
    });
    return sendJson(resetRes.status, resetRes.body);
  }

  match = pathname.match(/^\/api\/employees\/([^/]+)\/attendance-log$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const targetEmp = await dbFirst(db, 'SELECT id, store, history FROM employees WHERE id = ?', [id]);
    if (!targetEmp) return sendJson(404, { error: 'Employee not found' });
    const auth = requirePerm(PERMISSIONS.STAFF_WRITE, targetEmp.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { date, punchIn, punchOut, hours, status, device, location, salary } = body || {};
    const history = safeJsonParse(targetEmp.history, []);
    history.unshift({
      date,
      punchIn,
      punchOut,
      hours: String(hours || 0),
      status: status || 'Normal',
      salary: parseFloat(salary) || 0,
      device: device || 'Manual Entry',
      location: location || 'Branch Store'
    });
    await dbRun(db, 'UPDATE employees SET history = ? WHERE id = ?', [JSON.stringify(history), id]);
    return sendJson(200, { success: true });
  }

  // === LEAVE REQUESTS & SOPS & CHECKLISTS & EOD ===
  if (pathname === '/api/leave-requests' && method === 'POST') {
    const { id, name, store, date, reason, status } = body || {};
    const auth = requirePerm(PERMISSIONS.STAFF_SELF_ATTENDANCE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const empId = hasPermission(user, PERMISSIONS.STAFF_WRITE) && body && body.empId ? body.empId : user.id;
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    await dbRun(db, 'INSERT INTO leave_requests (id, empId, name, store, date, reason, status) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, empId, name || user.name, targetStore, date, reason, 'PENDING']);
    return sendJson(200, { success: true });
  }

  match = pathname.match(/^\/api\/leave-requests\/([^/]+)\/status$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const row = await dbFirst(db, 'SELECT store FROM leave_requests WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.STAFF_LEAVE_APPROVE, row ? row.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!row) return sendJson(404, { error: 'Leave request not found' });
    await dbRun(db, 'UPDATE leave_requests SET status = ? WHERE id = ?', [body && body.status, id]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/sops' && method === 'POST') {
    const { id, title, dept, priority, freq, instructions, assignedTo, store, status, completionPct, dueDate } = body || {};
    const auth = requirePerm(PERMISSIONS.SOP_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    await dbRun(db, 'INSERT INTO sops (id, title, dept, priority, freq, instructions, assignedTo, store, status, completionPct, dueDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, title, dept, priority, freq, instructions, assignedTo, targetStore, status, completionPct, dueDate]);
    return sendJson(200, { success: true });
  }

  match = pathname.match(/^\/api\/sops\/([^/]+)\/status$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const row = await dbFirst(db, 'SELECT store FROM sops WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.SOP_WRITE, row ? row.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!row) return sendJson(404, { error: 'SOP not found' });
    await dbRun(db, 'UPDATE sops SET status = ?, completionPct = ? WHERE id = ?', [body && body.status, body && body.completionPct, id]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/checklists' && method === 'POST') {
    const { id, type, store, date, progress, completed, items, photo } = body || {};
    const auth = requirePerm(PERMISSIONS.CHECKLIST_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    await dbRun(db, 'INSERT OR REPLACE INTO checklists (id, type, store, date, progress, completed, items, photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, type, targetStore, date, progress, completed, JSON.stringify(items || []), photo || null]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/eod-reports' && method === 'POST') {
    const { id, store, date, sales, expenses, cash, upi, card, orders, submittedBy, submittedAt } = body || {};
    const auth = requirePerm(PERMISSIONS.EOD_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const nums = [sales ?? 0, expenses ?? 0, cash ?? 0, upi ?? 0, card ?? 0, orders ?? 0];
    for (const n of nums) {
      const chk = toPaise(n, { allowZero: true });
      if (!chk.ok) return sendJson(400, { error: 'EOD report monetary and count values must be non-negative.' });
    }
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const dateStr = date || getIstDateTime().dateStr;
    const eodId = String(id || '').trim() || `eod-${targetStore}-${dateStr}`;
    await dbRun(db, 'INSERT OR REPLACE INTO eod_reports (id, store, date, sales, expenses, cash, upi, card, orders, submittedBy, submittedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [eodId, targetStore, dateStr, Number(sales || 0), Number(expenses || 0), Number(cash || 0), Number(upi || 0), Number(card || 0), Math.trunc(Number(orders || 0)), user.name || submittedBy, submittedAt || new Date().toISOString()]);
    return sendJson(200, { success: true, id: eodId });
  }

  // === INVENTORY ===
  if (pathname === '/api/inventory' && method === 'POST') {
    const { id, label, category, stock, unit, reorder, unitCost, expiryDate, store, status } = body || {};
    const auth = requirePerm(PERMISSIONS.INVENTORY_ADJUST, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const invCheck = validateInventoryInput({ label, stock, unitCost, reorder, allowMissingCost: true });
    if (!invCheck.ok) return sendJson(invCheck.status, { error: invCheck.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const itemId = String(id || '').trim() || `inv-${crypto.randomUUID()}`;
    const finalCost = invCheck.unitCost !== null && invCheck.unitCost > 0
      ? invCheck.unitCost
      : getEstimatedUnitCost(invCheck.label, category, unit);
    const derivedStatus = status || (invCheck.stock <= 0 ? 'OUT OF STOCK' : invCheck.stock < invCheck.reorder ? 'LOW STOCK' : 'OK');
    await dbRun(db, 'INSERT INTO inventory (id, label, category, stock, unit, reorder, unitCost, expiryDate, store, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [itemId, invCheck.label, category || 'Other', invCheck.stock, unit || 'pcs', invCheck.reorder, finalCost, expiryDate || null, targetStore, derivedStatus]);
    return sendJson(200, { success: true, id: itemId });
  }

  match = pathname.match(/^\/api\/inventory\/([^/]+)\/adjust$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const item = await dbFirst(db, 'SELECT id, store, stock, reorder FROM inventory WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.INVENTORY_ADJUST, item ? item.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!item) return sendJson(404, { error: 'Inventory item not found' });
    const { stock, delta, status } = body || {};
    let nextStock = stock;
    if (delta !== undefined && stock === undefined) {
      const dCheck = toPaise(delta, { allowZero: true, allowNegative: true });
      if (!dCheck.ok) return sendJson(400, { error: 'Invalid delta value.' });
      nextStock = (Number(item.stock) || 0) + (dCheck.paise / 100);
    }
    const valCheck = validateInventoryInput({ stock: nextStock, reorder: item.reorder || 0, requireLabel: false, allowMissingCost: true });
    if (!valCheck.ok) return sendJson(valCheck.status, { error: valCheck.error });
    const derivedStatus = status || (valCheck.stock <= 0 ? 'OUT OF STOCK' : valCheck.stock < (item.reorder || 0) ? 'LOW STOCK' : 'OK');
    await dbRun(db, 'UPDATE inventory SET stock = ?, status = ? WHERE id = ?', [valCheck.stock, derivedStatus, id]);
    return sendJson(200, { success: true, stock: valCheck.stock });
  }

  match = pathname.match(/^\/api\/inventory\/([^/]+)\/edit$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const existing = await dbFirst(db, 'SELECT store, reorder FROM inventory WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.INVENTORY_ADJUST, existing ? existing.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!existing) return sendJson(404, { error: 'Inventory item not found' });
    const { label, category, stock, unit, reorder, unitCost, expiryDate, status } = body || {};
    const invCheck = validateInventoryInput({ label, stock, unitCost, reorder, allowMissingCost: true });
    if (!invCheck.ok) return sendJson(invCheck.status, { error: invCheck.error });
    const finalCost = invCheck.unitCost !== null && invCheck.unitCost > 0
      ? invCheck.unitCost
      : getEstimatedUnitCost(invCheck.label, category, unit);
    const derivedStatus = status || (invCheck.stock <= 0 ? 'OUT OF STOCK' : invCheck.stock < invCheck.reorder ? 'LOW STOCK' : 'OK');
    await dbRun(db, 'UPDATE inventory SET label = ?, category = ?, stock = ?, unit = ?, reorder = ?, unitCost = ?, expiryDate = ?, status = ? WHERE id = ?', [invCheck.label, category || 'Other', invCheck.stock, unit || 'pcs', invCheck.reorder, finalCost, expiryDate || null, derivedStatus, id]);
    return sendJson(200, { success: true });
  }

  match = pathname.match(/^\/api\/inventory\/([^/]+)\/ledger$/);
  if (match && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.INVENTORY_READ, (query && query.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? 'ADIT CAMPUS' : auth.store;
    const ledger = await dbAll(db, 'SELECT * FROM inventory_ledger WHERE itemId = ? AND storeId = ? ORDER BY timestamp DESC', [decodeURIComponent(match[1]), targetStore]);
    return sendJson(200, ledger);
  }

  if (pathname === '/api/inventory/repair-costs' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.INVENTORY_ADJUST, (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const zeroItems = auth.store === 'All'
      ? await dbAll(db, 'SELECT id, label, category, unit FROM inventory WHERE unitCost IS NULL OR unitCost <= 0')
      : await dbAll(db, 'SELECT id, label, category, unit FROM inventory WHERE store = ? AND (unitCost IS NULL OR unitCost <= 0)', [auth.store]);
    const stmts = zeroItems.map((it) => ({
      sql: 'UPDATE inventory SET unitCost = ? WHERE id = ?',
      params: [getEstimatedUnitCost(it.label, it.category, it.unit), it.id]
    }));
    if (stmts.length) await dbBatch(db, stmts);
    return sendJson(200, { success: true, repaired: stmts.length });
  }

  if (pathname === '/api/inventory/batch-update' && method === 'POST') {
    const { updates, store } = body || {};
    const auth = requirePerm(PERMISSIONS.INVENTORY_ADJUST, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!Array.isArray(updates)) return sendJson(400, { error: 'Invalid updates array.' });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const existingRows = await dbAll(db, 'SELECT id, label FROM inventory WHERE store = ?', [targetStore]);
    const existingMap = new Map(existingRows.map((r) => [r.label, r.id]));
    const stmts = [];
    let updatedCount = 0;
    let insertedCount = 0;

    for (const item of updates) {
      const name = String((item && item.label) || '').trim();
      const val = name.toLowerCase();
      if (!name || val.startsWith('(') || val.endsWith(')') || val.includes('as on :') || ['jain', 'status', 'item details', 'stock status'].includes(val) || val.includes('all item')) {
        continue;
      }
      const invCheck = validateInventoryInput({
        label: name,
        stock: item.newStock !== undefined ? item.newStock : 0,
        reorder: item.newReorder !== undefined ? item.newReorder : 1000,
        unitCost: item.newCost !== undefined ? item.newCost : 10.0
      });
      if (!invCheck.ok) return sendJson(400, { error: invCheck.error });
      const stock = invCheck.stock;
      const reorder = invCheck.reorder;
      const cost = invCheck.unitCost;
      const category = item.category || 'Chaat Ingredients';
      const unit = item.unit || 'gm';
      const expiry = item.newExpiry || '2026-12-31';
      const status = stock < reorder ? 'LOW STOCK' : 'OK';
      const existingId = existingMap.get(name);
      if (existingId) {
        stmts.push({ sql: 'UPDATE inventory SET stock = ?, unitCost = ?, category = ?, unit = ?, closingStock = ? WHERE id = ?', params: [stock, cost, category, unit, stock, existingId] });
        updatedCount++;
      } else {
        const newId = `inv-up-${crypto.randomUUID()}`;
        stmts.push({ sql: 'INSERT INTO inventory (id, label, category, stock, unit, reorder, unitCost, expiryDate, store, status, openingStock, closingStock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [newId, name, category, stock, unit, reorder, cost, expiry, targetStore, status, stock, stock] });
        insertedCount++;
      }
    }
    for (let i = 0; i < stmts.length; i += 40) await dbBatch(db, stmts.slice(i, i + 40));
    return sendJson(200, { success: true, message: `Batch update successful. Updated: ${updatedCount}, Added: ${insertedCount}`, updated: updatedCount, added: insertedCount });
  }

  if (pathname === '/api/inventory/clear' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.INVENTORY_CLEAR, (query && query.store) || (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store;
    if (!targetStore) return sendJson(400, { error: 'Store parameter is required' });
    if (targetStore === 'All') {
      await dbRun(db, "UPDATE inventory SET stock = 0, status = 'OUT OF STOCK'");
    } else {
      await dbRun(db, "UPDATE inventory SET stock = 0, status = 'OUT OF STOCK' WHERE store = ?", [targetStore]);
    }
    await appendSecurityAudit({ dbAdapter, action: 'INVENTORY_CLEARED', user, resourceType: 'inventory', result: 'SUCCESS', details: { store: targetStore }, ip: clientIp });
    return sendJson(200, { success: true, message: `Inventory cleared for store: ${targetStore}` });
  }

  if (pathname === '/api/inventory/items' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.INVENTORY_READ, (query && query.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? 'ADIT CAMPUS' : auth.store;
    const [items, mappings] = await Promise.all([
      dbAll(db, 'SELECT id, label, unit, unitCost, reorder, stock, store FROM inventory WHERE store = ?', [store]),
      dbAll(db, 'SELECT iis.*, s.name as supplierName, s.isPreferred FROM inventory_item_suppliers iis JOIN suppliers s ON iis.supplierId = s.id')
    ]);
    const mapByItem = new Map();
    for (const m of mappings) {
      if (!mapByItem.has(m.itemId)) mapByItem.set(m.itemId, []);
      mapByItem.get(m.itemId).push(m);
    }
    return sendJson(200, items.map((item) => ({ ...item, suppliers: mapByItem.get(item.id) || [] })));
  }

  if (pathname === '/api/inventory/items/suppliers' && method === 'POST') {
    const { itemId, suppliers = [] } = body || {};
    const invRow = await dbFirst(db, 'SELECT id, store FROM inventory WHERE id = ?', [itemId]);
    const auth = requirePerm(PERMISSIONS.SUPPLIER_WRITE, (invRow && invRow.store) || (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!invRow) return sendJson(404, { error: 'Inventory item not found.' });
    const supList = Array.isArray(suppliers) ? suppliers : [];
    for (const sup of supList) {
      const uc = toPaise(sup && sup.unitCost, { allowZero: false });
      if (!uc.ok || !sup || !sup.supplierId) {
        return sendJson(400, { error: 'Valid supplierId and positive unitCost required for supplier mapping.' });
      }
    }
    const stmts = [
      { sql: 'DELETE FROM inventory_item_suppliers WHERE itemId = ?', params: [itemId] },
      ...supList.map((sup) => ({
        sql: 'INSERT INTO inventory_item_suppliers (itemId, supplierId, isDefault, unitCost) VALUES (?, ?, ?, ?)',
        params: [itemId, sup.supplierId, sup.isDefault ? 1 : 0, parseFloat(sup.unitCost)]
      }))
    ];
    await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  // === PURCHASES & EXPENSES & CLEAR ===
  if (pathname === '/api/purchases' && method === 'POST') {
    const { itemId, qty, unitCost, supplier, store } = body || {};
    const item = await dbFirst(db, 'SELECT * FROM inventory WHERE id = ?', [itemId]);
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_CREATE, (item && item.store) || store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const pCheck = validatePurchaseInput({ item, qty, unitCost });
    if (!pCheck.ok) return sendJson(pCheck.status, { error: pCheck.error });
    const targetStore = item.store || (auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store);
    const status = pCheck.newStock > (item.reorder || 0) ? 'OK' : 'LOW STOCK';
    const purchaseId = `pur-${crypto.randomUUID()}`;
    const { dateStr, isoNow } = getIstDateTime();

    await dbBatch(db, [
      { sql: 'UPDATE inventory SET stock = ?, unitCost = ?, status = ? WHERE id = ?', params: [pCheck.newStock, pCheck.newUnitCost, status, itemId] },
      { sql: 'INSERT INTO purchases (id, itemId, itemName, qty, unit, unitCost, totalCost, date, store, supplier) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [purchaseId, itemId, item.label, pCheck.qty, item.unit, pCheck.unitCost, pCheck.totalCost, dateStr, targetStore, String(supplier || 'Direct').trim()] },
      { sql: "INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'expense', 'Packaging', ?, ?)", params: [`pur-${purchaseId}`, targetStore, pCheck.totalCost, dateStr] },
      { sql: 'INSERT INTO pos_stock_movement (id, itemId, itemName, qty, type, reason, timestamp, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', params: [`sm-${crypto.randomUUID()}`, itemId, item.label, pCheck.qty, 'IN', `Purchase entry: ${String(supplier || 'Direct').trim()}`, isoNow, targetStore] }
    ]);
    return sendJson(200, { success: true, id: purchaseId, totalCost: pCheck.totalCost });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const { category, amount, date, store, description, paymentMethod } = body || {};
    const auth = requirePerm(PERMISSIONS.EXPENSE_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const expCheck = validateExpenseInput({ category, amount, paymentMethod });
    if (!expCheck.ok) return sendJson(expCheck.status, { error: expCheck.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const expenseId = `exp-${crypto.randomUUID()}`;
    const dateStr = date || getIstDateTime().dateStr;
    await dbBatch(db, [
      { sql: 'INSERT INTO expenses (id, category, amount, date, store, description, paymentMethod) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [expenseId, expCheck.category, expCheck.amount, dateStr, targetStore, description || '', expCheck.paymentMethod] },
      { sql: "INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'expense', ?, ?, ?)", params: [`exp-${expenseId}`, targetStore, expCheck.category, expCheck.amount, dateStr] }
    ]);
    return sendJson(200, { success: true, id: expenseId });
  }

  match = pathname.match(/^\/api\/expenses\/([^/]+)$/);
  if (match && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(match[1]);
    const existingExp = await dbFirst(db, 'SELECT * FROM expenses WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.EXPENSE_WRITE, existingExp ? existingExp.store : (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!existingExp) return sendJson(404, { error: 'Expense not found' });
    if (method === 'PUT') {
      const { category, amount, date, store, description, paymentMethod } = body || {};
      const expCheck = validateExpenseInput({ category, amount, paymentMethod });
      if (!expCheck.ok) return sendJson(expCheck.status, { error: expCheck.error });
      const targetStore = auth.store === 'All' ? (store || existingExp.store) : auth.store;
      const dateStr = date || getIstDateTime().dateStr;
      await dbBatch(db, [
        { sql: 'UPDATE expenses SET category = ?, amount = ?, date = ?, store = ?, description = ?, paymentMethod = ? WHERE id = ?', params: [expCheck.category, expCheck.amount, dateStr, targetStore, description || '', expCheck.paymentMethod, id] },
        { sql: 'UPDATE transactions SET branch_id = ?, category = ?, amount = ?, date = ? WHERE id = ?', params: [targetStore, expCheck.category, expCheck.amount, dateStr, 'exp-' + id] }
      ]);
      return sendJson(200, { success: true });
    }
    await dbBatch(db, [
      { sql: 'DELETE FROM expenses WHERE id = ?', params: [id] },
      { sql: 'DELETE FROM transactions WHERE id = ?', params: ['exp-' + id] }
    ]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/pl/clear' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.PL_CLEAR, (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store;
    if (targetStore && targetStore !== 'All') {
      await dbBatch(db, [
        { sql: 'DELETE FROM transactions WHERE branch_id = ?', params: [targetStore] },
        { sql: 'DELETE FROM sales_returns WHERE store = ?', params: [targetStore] },
        { sql: 'DELETE FROM expenses WHERE store = ?', params: [targetStore] },
        { sql: 'DELETE FROM pos_order_items WHERE orderId IN (SELECT id FROM pos_orders WHERE store = ?)', params: [targetStore] },
        { sql: 'DELETE FROM pos_orders WHERE store = ?', params: [targetStore] }
      ]);
    } else {
      await dbBatch(db, [
        { sql: 'DELETE FROM transactions', params: [] },
        { sql: 'DELETE FROM sales_returns', params: [] },
        { sql: 'DELETE FROM expenses', params: [] },
        { sql: 'DELETE FROM pos_order_items', params: [] },
        { sql: 'DELETE FROM pos_orders', params: [] }
      ]);
    }
    await appendSecurityAudit({ dbAdapter, action: 'PL_DATA_CLEARED', user, resourceType: 'finance', result: 'SUCCESS', details: { store: targetStore }, ip: clientIp });
    return sendJson(200, { success: true, message: 'P&L Statement data cleared successfully.' });
  }

  if (pathname === '/api/item-sales/clear' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.ITEM_SALES_CLEAR, (body && body.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store;
    if (targetStore && targetStore !== 'All') {
      await dbBatch(db, [
        { sql: 'DELETE FROM product_sales WHERE store = ?', params: [targetStore] },
        { sql: 'DELETE FROM pos_order_items WHERE orderId IN (SELECT id FROM pos_orders WHERE store = ?)', params: [targetStore] },
        { sql: 'DELETE FROM pos_orders WHERE store = ?', params: [targetStore] }
      ]);
    } else {
      await dbBatch(db, [
        { sql: 'DELETE FROM product_sales', params: [] },
        { sql: 'DELETE FROM pos_order_items', params: [] },
        { sql: 'DELETE FROM pos_orders', params: [] }
      ]);
    }
    await appendSecurityAudit({ dbAdapter, action: 'ITEM_SALES_CLEARED', user, resourceType: 'product_sales', result: 'SUCCESS', details: { store: targetStore }, ip: clientIp });
    return sendJson(200, { success: true, message: 'Item Sales Analytics data cleared successfully.' });
  }

  // === WASTAGE, PRODUCT SALES, RECIPES ===
  if (pathname === '/api/wastage' && method === 'POST') {
    const { id, store, name, qty, unit, reason, date, cost, image, loggedBy } = body || {};
    const auth = requirePerm(PERMISSIONS.WASTAGE_WRITE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const invItem = await dbFirst(db, 'SELECT id, stock, unitCost FROM inventory WHERE store = ? AND label = ?', [targetStore, name || '']);
    const wCheck = validateWastageInput({ name, qty, cost, unitCostFallback: invItem ? invItem.unitCost : 0 });
    if (!wCheck.ok) return sendJson(wCheck.status, { error: wCheck.error });
    const wasteId = String(id || '').trim() || `wst-${crypto.randomUUID()}`;
    const stmts = [{ sql: 'INSERT INTO wastage (id, store, name, qty, unit, reason, date, cost, image, loggedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [wasteId, targetStore, wCheck.name, wCheck.qty, unit || '', reason || '', date || getIstDateTime().dateStr, wCheck.cost, image || null, user.name || loggedBy || 'Staff'] }];
    if (invItem) {
      stmts.push({ sql: 'UPDATE inventory SET stock = ? WHERE id = ?', params: [Math.max(0, (invItem.stock || 0) - wCheck.qty), invItem.id] });
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true, id: wasteId });
  }

  if (pathname === '/api/wastage/bulk' && method === 'POST') {
    if (!Array.isArray(body) || body.length === 0) return sendJson(400, { error: 'Payload must be a non-empty array of records.' });
    for (const rec of body) {
      const chk = requirePerm(PERMISSIONS.WASTAGE_WRITE, rec && rec.store ? rec.store : null);
      if (!chk.ok) return sendJson(chk.status, { error: chk.error });
    }
    const baseAuth = requirePerm(PERMISSIONS.WASTAGE_WRITE);
    if (!baseAuth.ok) return sendJson(baseAuth.status, { error: baseAuth.error });
    const invAll = await dbAll(db, 'SELECT id, label, store, stock, unitCost FROM inventory');
    const stmts = [];
    for (const rec of body) {
      const targetStore = baseAuth.store === 'All' ? (rec.store || 'ADIT CAMPUS') : baseAuth.store;
      const invItem = invAll.find((i) => i.store === targetStore && i.label === (rec && rec.name));
      const wCheck = validateWastageInput({ name: rec && rec.name, qty: rec && rec.qty, cost: rec && rec.cost, unitCostFallback: invItem ? invItem.unitCost : 0 });
      if (!wCheck.ok) return sendJson(400, { error: wCheck.error });
      const wasteId = String((rec && rec.id) || '').trim() || `wst-${crypto.randomUUID()}`;
      stmts.push({
        sql: 'INSERT INTO wastage (id, store, name, qty, unit, reason, date, cost, image, loggedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [wasteId, targetStore, wCheck.name, wCheck.qty, rec.unit || '', rec.reason || '', rec.date || getIstDateTime().dateStr, wCheck.cost, rec.image || null, user.name || rec.loggedBy || 'Staff']
      });
      if (invItem) {
        invItem.stock = Math.max(0, (invItem.stock || 0) - wCheck.qty);
        stmts.push({ sql: 'UPDATE inventory SET stock = ? WHERE id = ?', params: [invItem.stock, invItem.id] });
      }
    }
    for (let i = 0; i < stmts.length; i += 40) await dbBatch(db, stmts.slice(i, i + 40));
    return sendJson(200, { success: true, count: body.length });
  }

  match = pathname.match(/^\/api\/wastage\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const id = decodeURIComponent(match[1]);
    const rec = await dbFirst(db, 'SELECT store, name, qty FROM wastage WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.WASTAGE_DELETE, rec ? rec.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const stmts = [{ sql: 'DELETE FROM wastage WHERE id = ?', params: [id] }];
    if (rec) {
      const invItem = await dbFirst(db, 'SELECT id, stock FROM inventory WHERE store = ? AND label = ?', [rec.store, rec.name]);
      if (invItem) stmts.push({ sql: 'UPDATE inventory SET stock = ? WHERE id = ?', params: [(invItem.stock || 0) + (rec.qty || 0), invItem.id] });
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/product-sales' && method === 'POST') {
    const { id, store, date, recipeId, itemName, category, qty, revenue, image } = body || {};
    const auth = requirePerm(PERMISSIONS.ORDER_FINALIZE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    const [existing, storeInventory, recipe] = await Promise.all([
      dbFirst(db, 'SELECT id, qty, revenue FROM product_sales WHERE store = ? AND date = ? AND recipeId = ?', [targetStore, date, recipeId]),
      dbAll(db, 'SELECT id, label, stock FROM inventory WHERE store = ?', [targetStore]),
      dbFirst(db, 'SELECT * FROM recipes WHERE id = ?', [recipeId])
    ]);
    const stmts = [];
    if (existing) {
      stmts.push({ sql: 'UPDATE product_sales SET qty = ?, revenue = ? WHERE id = ?', params: [existing.qty + qty, existing.revenue + revenue, existing.id] });
    } else {
      stmts.push({ sql: 'INSERT INTO product_sales (id, store, date, recipeId, itemName, category, qty, revenue, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [id, targetStore, date, recipeId, itemName, category, qty, revenue, image] });
    }
    if (recipe) {
      for (const ing of safeJsonParse(recipe.ingredients, [])) {
        const matched = matchIngredientToInventory(ing.name, storeInventory);
        if (matched) {
          matched.stock = Math.max(0, (matched.stock || 0) - qty * (ing.qty || 0));
          stmts.push({ sql: 'UPDATE inventory SET stock = ? WHERE id = ?', params: [matched.stock, matched.id] });
        }
      }
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/product-sales/bulk' && method === 'POST') {
    if (!Array.isArray(body)) return sendJson(400, { error: 'Payload must be an array of records.' });
    for (const rec of body) {
      const chk = requirePerm(PERMISSIONS.ORDER_FINALIZE, rec && rec.store ? rec.store : null);
      if (!chk.ok) return sendJson(chk.status, { error: chk.error });
    }
    const baseAuth = requirePerm(PERMISSIONS.ORDER_FINALIZE);
    if (!baseAuth.ok) return sendJson(baseAuth.status, { error: baseAuth.error });
    const [recipesCache, allInv] = await Promise.all([
      dbAll(db, 'SELECT * FROM recipes'),
      dbAll(db, 'SELECT id, label, stock, store FROM inventory')
    ]);
    const stmts = [];
    for (const rec of body) {
      const targetStore = baseAuth.store === 'All' ? rec.store : baseAuth.store;
      const existing = await dbFirst(db, 'SELECT id, qty, revenue FROM product_sales WHERE store = ? AND date = ? AND recipeId = ?', [targetStore, rec.date, rec.recipeId]);
      if (existing) {
        stmts.push({ sql: 'UPDATE product_sales SET qty = ?, revenue = ? WHERE id = ?', params: [existing.qty + rec.qty, existing.revenue + rec.revenue, existing.id] });
      } else {
        stmts.push({ sql: 'INSERT INTO product_sales (id, store, date, recipeId, itemName, category, qty, revenue, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [rec.id, targetStore, rec.date, rec.recipeId, rec.itemName, rec.category, rec.qty, rec.revenue, rec.image] });
      }
      const recipe = recipesCache.find((r) => r.id === rec.recipeId);
      if (recipe) {
        const storeInv = allInv.filter((i) => i.store === targetStore);
        for (const ing of safeJsonParse(recipe.ingredients, [])) {
          const matched = matchIngredientToInventory(ing.name, storeInv);
          if (matched) {
            matched.stock = Math.max(0, (matched.stock || 0) - rec.qty * (ing.qty || 0));
            stmts.push({ sql: 'UPDATE inventory SET stock = ? WHERE id = ?', params: [matched.stock, matched.id] });
          }
        }
      }
    }
    for (let i = 0; i < stmts.length; i += 40) await dbBatch(db, stmts.slice(i, i + 40));
    return sendJson(200, { success: true, count: body.length });
  }

  if (pathname === '/api/recipes' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.RECIPE_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { id, name, portion, status, ingredients, rawCost, retailPrice } = body || {};
    await dbRun(db, 'INSERT OR REPLACE INTO recipes (id, name, portion, status, ingredients, rawCost, retailPrice) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, name, portion, status, JSON.stringify(ingredients || []), rawCost, retailPrice]);
    await syncInventoryCostsFromRecipesD1(db);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/recipes/clear-all' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.RECIPE_CLEAR);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    await dbBatch(db, [
      { sql: 'DELETE FROM recipes', params: [] },
      { sql: 'UPDATE pos_products SET recipeId = NULL', params: [] }
    ]);
    await appendSecurityAudit({ dbAdapter, action: 'RECIPES_CLEARED', user, resourceType: 'recipes', result: 'SUCCESS', ip: clientIp });
    return sendJson(200, { success: true, message: 'All recipes removed successfully.' });
  }

  match = pathname.match(/^\/api\/recipes\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const auth = requirePerm(PERMISSIONS.RECIPE_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    await dbRun(db, 'DELETE FROM recipes WHERE id = ?', [decodeURIComponent(match[1])]);
    await syncInventoryCostsFromRecipesD1(db);
    return sendJson(200, { success: true });
  }

  // === SUPPLIERS, PROCUREMENT & REQUISITIONS ===
  if (pathname === '/api/suppliers' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const [suppliers, pos, trackingAll] = await Promise.all([
      dbAll(db, 'SELECT * FROM suppliers'),
      dbAll(db, 'SELECT id, supplierId, orderStatus, grandTotal, date FROM purchase_orders ORDER BY date DESC'),
      dbAll(db, 'SELECT orderId, status, timestamp FROM order_tracking ORDER BY timestamp ASC')
    ]);
    const trackByPo = new Map();
    for (const t of trackingAll) {
      if (!trackByPo.has(t.orderId)) trackByPo.set(t.orderId, []);
      trackByPo.get(t.orderId).push(t);
    }
    const result = suppliers.map((sup) => {
      const supPos = pos.filter((o) => o.supplierId === sup.id);
      const completedPos = supPos.filter((o) => o.orderStatus === 'Completed' || o.orderStatus === 'Inventory Updated');
      let totalDeliveryDays = 0;
      let lateDeliveries = 0;
      let completedCount = 0;
      for (const po of completedPos) {
        const tracking = trackByPo.get(po.id) || [];
        const sentLog = tracking.find((t) => t.status === 'Sent' || t.status === 'Order Placed');
        const deliveredLog = tracking.find((t) => ['Delivered', 'Completed', 'Inventory Updated'].includes(t.status));
        if (sentLog && deliveredLog) {
          const diffDays = Math.ceil(Math.abs(new Date(deliveredLog.timestamp) - new Date(sentLog.timestamp)) / 86400000);
          totalDeliveryDays += diffDays;
          completedCount++;
          if (diffDays > (sup.deliveryDays || 3)) lateDeliveries++;
        }
      }
      const acceptedCount = supPos.filter((o) => !['Draft', 'Review', 'Cancelled', 'Rejected'].includes(o.orderStatus)).length;
      const sentCount = supPos.filter((o) => !['Draft', 'Review'].includes(o.orderStatus)).length;
      return {
        ...sup,
        metrics: {
          totalOrders: supPos.length,
          avgDeliveryDays: completedCount > 0 ? parseFloat((totalDeliveryDays / completedCount).toFixed(1)) : sup.deliveryDays,
          lateDeliveries,
          orderAcceptanceRate: sentCount > 0 ? Math.round((acceptedCount / sentCount) * 100) : 100,
          procurementValue: supPos.reduce((s, o) => s + Number(o.grandTotal || 0), 0),
          lastOrderDate: supPos.length ? supPos[0].date : 'N/A'
        }
      };
    });
    return sendJson(200, result);
  }

  if (pathname === '/api/suppliers' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.SUPPLIER_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { name, contactPerson, mobileNumber, whatsappNumber, email, gstNumber, address, paymentTerms, deliveryDays, notes, status, isPreferred } = body || {};
    const id = `SUP-${Math.floor(100 + Math.random() * 900)}`;
    await dbRun(
      db,
      'INSERT INTO suppliers (id, name, contactPerson, mobileNumber, whatsappNumber, email, gstNumber, address, paymentTerms, deliveryDays, notes, status, isPreferred) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, name, contactPerson || '', mobileNumber || '', whatsappNumber || '', email || '', gstNumber || '', address || '', paymentTerms || 'COD', deliveryDays ? parseInt(deliveryDays, 10) : 3, notes || '', status || 'Active', isPreferred ? 1 : 0]
    );
    return sendJson(200, { success: true, supplierId: id });
  }

  match = pathname.match(/^\/api\/suppliers\/([^/]+)$/);
  if (match && (method === 'PUT' || method === 'DELETE')) {
    const auth = requirePerm(PERMISSIONS.SUPPLIER_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const id = decodeURIComponent(match[1]);
    if (method === 'PUT') {
      const { name, contactPerson, mobileNumber, whatsappNumber, email, gstNumber, address, paymentTerms, deliveryDays, notes, status, isPreferred } = body || {};
      await dbRun(
        db,
        'UPDATE suppliers SET name = ?, contactPerson = ?, mobileNumber = ?, whatsappNumber = ?, email = ?, gstNumber = ?, address = ?, paymentTerms = ?, deliveryDays = ?, notes = ?, status = ?, isPreferred = ? WHERE id = ?',
        [name, contactPerson || '', mobileNumber || '', whatsappNumber || '', email || '', gstNumber || '', address || '', paymentTerms || 'COD', deliveryDays ? parseInt(deliveryDays, 10) : 3, notes || '', status || 'Active', isPreferred ? 1 : 0, id]
      );
      return sendJson(200, { success: true });
    }
    await dbBatch(db, [
      { sql: 'DELETE FROM suppliers WHERE id = ?', params: [id] },
      { sql: 'DELETE FROM inventory_item_suppliers WHERE supplierId = ?', params: [id] }
    ]);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/procurement/receive' && method === 'POST') {
    const { store = 'ADIT CAMPUS', items = [] } = body || {};
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_RECEIVE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? store : auth.store;
    const storeInv = await dbAll(db, 'SELECT * FROM inventory WHERE store = ?', [targetStore]);
    const nowIso = new Date().toISOString();
    const stmts = [];
    for (const entry of items) {
      const qty = parseInt(entry.qty, 10) || 0;
      const inv = storeInv.find((i) => i.label === entry.label);
      if (inv && qty > 0) {
        const newStock = (inv.stock || 0) + qty;
        stmts.push({ sql: "UPDATE inventory SET stock = ?, status = ? WHERE id = ?", params: [newStock, newStock > (inv.reorder || 0) ? 'OK' : 'LOW STOCK', inv.id] });
        stmts.push({ sql: 'INSERT INTO pos_stock_movement (id, itemId, itemName, qty, type, reason, timestamp, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', params: [`mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, inv.id, inv.label, qty, 'IN', 'Procurement delivery received', nowIso, targetStore] });
      }
    }
    if (stmts.length) await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/pos/requisitions' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const [ordersRaw, itemsAll, trackingAll] = await Promise.all([
      dbAll(db, 'SELECT * FROM purchase_orders ORDER BY date DESC'),
      dbAll(db, 'SELECT * FROM purchase_order_items'),
      dbAll(db, 'SELECT * FROM order_tracking ORDER BY timestamp ASC')
    ]);
    const orders = filterRowsByUserBranch(ordersRaw, user, 'branchName');
    const itemsByPo = new Map();
    const trackByPo = new Map();
    for (const it of itemsAll) {
      if (!itemsByPo.has(it.orderId)) itemsByPo.set(it.orderId, []);
      itemsByPo.get(it.orderId).push(it);
    }
    for (const tr of trackingAll) {
      if (!trackByPo.has(tr.orderId)) trackByPo.set(tr.orderId, []);
      trackByPo.get(tr.orderId).push(tr);
    }
    return sendJson(200, orders.map((o) => ({ ...o, items: itemsByPo.get(o.id) || [], tracking: trackByPo.get(o.id) || [] })));
  }

  if (pathname === '/api/pos/requisitions/auto-check' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_CREATE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, { success: true, created: false, message: 'Low stock scan complete.' });
  }

  if (pathname === '/api/pos/requisitions/send-confirmation-sms' && method === 'POST') {
    const { poId, amount, branchName } = body || {};
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_CREATE, branchName || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, {
      success: true,
      simulated: true,
      message: `Confirmation queued for PO ${poId || ''} (${auth.store === 'All' ? (branchName || 'ADIT CAMPUS') : auth.store} - ₹${Number(amount || 0).toFixed(2)})`
    });
  }

  match = pathname.match(/^\/api\/pos\/requisitions\/([^/]+)\/pdf$/);
  if (match && method === 'GET') {
    const id = decodeURIComponent(match[1]);
    const po = await dbFirst(db, 'SELECT * FROM purchase_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_READ, po ? po.branchName : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!po) return sendJson(404, { error: 'Purchase Order not found' });
    const items = await dbAll(db, 'SELECT * FROM purchase_order_items WHERE orderId = ?', [id]);
    const lines = [
      `PO Number: ${po.id} | Date: ${po.date || ''}`,
      `Branch: ${po.branchName || 'ADIT CAMPUS'} | Manager: ${po.managerName || ''}`,
      `Status: ${po.orderStatus || ''} | Payment: ${po.paymentStatus || ''}`,
      '------------------------------------------------------------------------',
      ...items.map((it) => `${it.productName} | Qty: ${it.quantity} | Rate: INR ${Number(it.rate || 0).toFixed(2)} | Total: INR ${Number(it.total || it.amount || 0).toFixed(2)}`),
      '------------------------------------------------------------------------',
      `Subtotal: INR ${Number(po.subtotal || 0).toFixed(2)} | GST: INR ${Number(po.gst || 0).toFixed(2)} | Grand Total: INR ${Number(po.grandTotal || 0).toFixed(2)}`
    ];
    return sendPdf(`PO_${po.id}.pdf`, buildSimplePdfBytes('CHINESE WALA - PURCHASE ORDER', lines));
  }

  if (pathname === '/api/pos/requisitions' && method === 'POST') {
    const { id, branchName, managerName, paymentMethod, expectedDeliveryDate, notes, supplierId, internalRemarks } = body || {};
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_CREATE, branchName || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetBranch = auth.store === 'All' ? (branchName || 'ADIT CAMPUS') : auth.store;
    const invRows = await dbAll(db, 'SELECT id, label, unitCost, store FROM inventory WHERE store = ?', [targetBranch]);
    const invById = new Map(invRows.map((r) => [String(r.id), r]));
    const supplierRateByItemId = new Map();
    if (supplierId) {
      const supRows = await dbAll(db, 'SELECT itemId, unitCost FROM inventory_item_suppliers WHERE supplierId = ?', [supplierId]);
      for (const sr of supRows) {
        if (sr && sr.itemId && Number(sr.unitCost) > 0) supplierRateByItemId.set(String(sr.itemId), Number(sr.unitCost));
      }
    }
    const reqCheck = validateRequisitionOrder({ body: body || {}, invById, supplierRateByItemId });
    if (!reqCheck.ok) return sendJson(reqCheck.status, { error: reqCheck.error });

    const { dateStr, isoNow } = getIstDateTime();
    const finalId = String(id || '').trim() || `PO-${dateStr.replace(/-/g, '')}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const stmts = [
      {
        sql: 'INSERT INTO purchase_orders (id, date, branchName, managerName, subtotal, gst, grandTotal, paymentMethod, paymentStatus, orderStatus, expectedDeliveryDate, notes, supplierId, internalRemarks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [finalId, dateStr, targetBranch, user.name || managerName || 'Branch Manager', reqCheck.subtotal, reqCheck.gst, reqCheck.grandTotal, paymentMethod || 'UPI', 'Pending', 'Draft', expectedDeliveryDate || null, notes || '', supplierId || null, internalRemarks || '']
      },
      ...reqCheck.verifiedItems.map((item, idx) => ({
        sql: 'INSERT INTO purchase_order_items (id, orderId, productId, productName, quantity, rate, amount, gst, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [`${finalId}-item-${idx}`, finalId, item.productId, item.productName, item.quantity, item.rate, item.amount, item.gst, item.total]
      })),
      { sql: 'INSERT INTO order_tracking (id, orderId, status, timestamp, notes) VALUES (?, ?, ?, ?, ?)', params: [`track-${crypto.randomUUID()}`, finalId, 'Draft', isoNow, 'Purchase Order initialized as Draft.'] },
      { sql: 'INSERT INTO notifications (id, title, message, timestamp, role, store) VALUES (?, ?, ?, ?, ?, ?)', params: [`notif-${crypto.randomUUID()}`, `New PO ${finalId} Created`, `Stock requisition created by ${targetBranch} Branch manager.`, isoNow, 'owner', targetBranch] }
    ];
    await dbBatch(db, stmts);
    return sendJson(200, { success: true, orderId: finalId, subtotal: reqCheck.subtotal, gst: reqCheck.gst, grandTotal: reqCheck.grandTotal });
  }

  match = pathname.match(/^\/api\/pos\/requisitions\/([^/]+)\/pay$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const { transactionId } = body || {};
    const order = await dbFirst(db, 'SELECT * FROM purchase_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_APPROVE_PAY, order ? order.branchName : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!order) return sendJson(404, { error: 'Purchase Order not found' });
    await dbBatch(db, [
      { sql: "UPDATE purchase_orders SET paymentStatus = 'Paid', orderStatus = 'PENDING_TELEGRAM_APPROVAL', transactionId = ? WHERE id = ?", params: [transactionId || 'TXN-' + Date.now(), id] },
      { sql: 'INSERT INTO order_tracking (id, orderId, status, timestamp, notes) VALUES (?, ?, ?, ?, ?)', params: [`track-${Date.now()}`, id, 'Payment Received', new Date().toISOString(), `Payment submitted (${transactionId || 'Online'}).`] }
    ]);
    return sendJson(200, { success: true, telegramSent: false, message: 'Payment recorded successfully.' });
  }

  match = pathname.match(/^\/api\/pos\/requisitions\/([^/]+)\/status$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const { status, notes } = body || {};
    const order = await dbFirst(db, 'SELECT * FROM purchase_orders WHERE id = ?', [id]);
    const reqPerm = ['Approved', 'Order Placed', 'Rejected'].includes(status) ? PERMISSIONS.PROCUREMENT_APPROVE_PAY : PERMISSIONS.PROCUREMENT_RECEIVE;
    const auth = requirePerm(reqPerm, order ? order.branchName : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!order) return sendJson(404, { error: 'Order not found' });
    const nowIso = new Date().toISOString();
    const stmts = [
      { sql: 'UPDATE purchase_orders SET orderStatus = ? WHERE id = ?', params: [status, id] },
      { sql: 'INSERT INTO order_tracking (id, orderId, status, timestamp, notes) VALUES (?, ?, ?, ?, ?)', params: [`track-${Date.now()}`, id, status, nowIso, notes || `Status changed to ${status}.`] }
    ];
    if (status === 'Dispatched' || status === 'Completed') {
      const items = await dbAll(db, 'SELECT * FROM purchase_order_items WHERE orderId = ?', [id]);
      const targetStore = status === 'Dispatched' ? 'WAREHOUSE' : order.branchName;
      for (const item of items) {
        stmts.push({
          sql: status === 'Dispatched' ? 'UPDATE inventory SET stock = MAX(0, stock - ?) WHERE store = ? AND label = ?' : 'UPDATE inventory SET stock = stock + ? WHERE store = ? AND label = ?',
          params: [item.quantity, targetStore, item.productName]
        });
        stmts.push({
          sql: 'INSERT INTO pos_stock_movement (id, itemId, itemName, qty, type, reason, timestamp, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          params: [`mov-${Date.now()}-${Math.random()}`, item.productId, item.productName, item.quantity, status === 'Dispatched' ? 'OUT' : 'IN', `${status} PO ${id}`, nowIso, targetStore]
        });
      }
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  match = pathname.match(/^\/api\/pos\/requisitions\/([^/]+)\/whatsapp-trigger$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const po = await dbFirst(db, 'SELECT * FROM purchase_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_CREATE, po ? po.branchName : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!po) return sendJson(404, { error: 'Purchase order not found' });
    const msgId = 'wa-' + Date.now();
    await dbRun(db, "INSERT INTO whatsapp_messages (id, poId, type, recipientNumber, messageContent, status, timestamp) VALUES (?, ?, ?, ?, ?, 'Simulated (Cloudflare)', ?)", [
      msgId, id, (body && body.type) || 'purchase_order', '+91 99786 73137', `Purchase Order ${id} update`, new Date().toISOString()
    ]);
    return sendJson(200, { success: true, result: { id: msgId } });
  }

  if (pathname === '/api/whatsapp/logs' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.PROCUREMENT_READ, (query && query.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const logs = auth.store === 'All'
      ? await dbAll(db, 'SELECT * FROM whatsapp_messages ORDER BY timestamp DESC LIMIT 200')
      : await dbAll(
          db,
          'SELECT wm.* FROM whatsapp_messages wm JOIN purchase_orders po ON wm.poId = po.id WHERE po.branchName = ? ORDER BY wm.timestamp DESC LIMIT 200',
          [auth.store]
        );
    return sendJson(200, logs);
  }

  // === TRAINING MODULE ===
  if (pathname === '/api/training/handbook' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const hb = await dbFirst(db, 'SELECT * FROM handbook WHERE is_active = 1 ORDER BY upload_date DESC LIMIT 1');
    if (!hb) return sendJson(200, { success: true, handbook: null });
    return sendJson(200, {
      success: true,
      handbook: {
        id: hb.id,
        title: hb.title,
        fileName: hb.file_name,
        fileUrl: '/api/training/handbook/download',
        fileType: hb.file_type,
        totalPages: hb.total_pages,
        uploadDate: hb.upload_date,
        uploadedBy: hb.uploaded_by,
        version: hb.version,
        isActive: hb.is_active,
        chapters: safeJsonParse(hb.chapters, [])
      }
    });
  }

  if (pathname === '/api/training/handbook/download' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const hb = await dbFirst(db, 'SELECT title, file_name, version, chapters FROM handbook WHERE is_active = 1 ORDER BY upload_date DESC LIMIT 1');
    if (!hb) return sendJson(404, { error: 'No active handbook available.' });
    const chapters = safeJsonParse(hb.chapters, []);
    const lines = [
      `Version: ${hb.version || '1.0'}`,
      'CONFIDENTIAL — AUTHORIZED STAFF ONLY',
      '----------------------------------------'
    ];
    if (Array.isArray(chapters)) {
      for (const ch of chapters) {
        if (ch && ch.title) lines.push(String(ch.title));
        const pages = Array.isArray(ch && ch.pages) ? ch.pages : [];
        for (const p of pages) {
          lines.push(String(p || '').slice(0, 120));
          if (lines.length >= 40) break;
        }
        if (lines.length >= 40) break;
      }
    }
    const safeName = String(hb.file_name || 'operations-handbook.pdf').replace(/[^A-Za-z0-9._-]/g, '_');
    return sendPdf(safeName, buildSimplePdfBytes(hb.title || 'CHINESE WALA - OPERATIONS HANDBOOK', lines));
  }

  if (pathname === '/api/training/handbook/history' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, { success: true, list: await dbAll(db, 'SELECT id, title, file_name, upload_date, uploaded_by, version, is_active, total_pages FROM handbook ORDER BY upload_date DESC') });
  }

  match = pathname.match(/^\/api\/training\/handbook\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const auth = requirePerm(PERMISSIONS.TRAINING_ADMIN_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const id = decodeURIComponent(match[1]);
    await dbRun(db, 'DELETE FROM handbook WHERE id = ?', [id]);
    const activeRow = await dbFirst(db, 'SELECT COUNT(*) as count FROM handbook WHERE is_active = 1');
    if (!activeRow || activeRow.count === 0) {
      const latest = await dbFirst(db, 'SELECT id FROM handbook ORDER BY upload_date DESC LIMIT 1');
      if (latest) await dbRun(db, 'UPDATE handbook SET is_active = 1 WHERE id = ?', [latest.id]);
    }
    return sendJson(200, { success: true, message: 'Handbook version deleted successfully' });
  }

  if (pathname === '/api/training/handbook/progress' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const userId = user.id;
    const p = (await dbFirst(db, 'SELECT * FROM EmployeeHandbookProgress WHERE employee_id = ?', [userId])) || {
      employee_id: userId, handbook_id: null, current_page: 0, completion_percentage: 0, reading_time: 0, completed: 0, last_opened: null, pages_viewed: '[]'
    };
    return sendJson(200, {
      success: true,
      progress: {
        employeeId: p.employee_id,
        handbookId: p.handbook_id,
        currentPage: p.current_page,
        percentCompleted: p.completion_percentage,
        timeSpent: p.reading_time,
        completed: p.completed,
        lastOpened: p.last_opened,
        pagesViewed: safeJsonParse(p.pages_viewed, [])
      }
    });
  }

  if (pathname === '/api/training/handbook/progress' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.TRAINING_SELF_PROGRESS);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const userId = user.id;
    const { pagesViewed, percentCompleted, timeSpentSeconds = 0, currentPage = 0, handbookId = 'default' } = body || {};
    if (!Array.isArray(pagesViewed)) return sendJson(400, { error: 'pagesViewed must be an array' });
    const existing = await dbFirst(db, 'SELECT * FROM EmployeeHandbookProgress WHERE employee_id = ?', [userId]);
    const nowStr = new Date().toISOString();
    const isCompleted = percentCompleted >= 100 || (existing && existing.completed === 1) ? 1 : 0;
    const stmts = [];
    if (existing) {
      stmts.push({
        sql: 'UPDATE EmployeeHandbookProgress SET handbook_id = ?, current_page = ?, pages_viewed = ?, completion_percentage = ?, last_opened = ?, reading_time = reading_time + ?, completed = ? WHERE employee_id = ?',
        params: [handbookId, currentPage, JSON.stringify(pagesViewed), percentCompleted, nowStr, timeSpentSeconds, isCompleted, userId]
      });
    } else {
      stmts.push({
        sql: 'INSERT INTO EmployeeHandbookProgress (employee_id, handbook_id, current_page, pages_viewed, completion_percentage, last_opened, reading_time, completed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        params: [userId, handbookId, currentPage, JSON.stringify(pagesViewed), percentCompleted, nowStr, timeSpentSeconds, isCompleted]
      });
    }
    if (isCompleted && (!existing || existing.completed === 0)) {
      const code = 'CERT-HB-' + Math.floor(100000 + Math.random() * 900000);
      stmts.push({
        sql: 'INSERT INTO training_certificates (id, employeeId, employeeName, type, issueDate, certificateCode) VALUES (?, ?, ?, ?, ?, ?)',
        params: ['cert-hb-' + Date.now(), userId, user.name || userId, 'Handbook', nowStr.split('T')[0], code]
      });
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true, message: 'Progress saved successfully' });
  }

  if (pathname === '/api/training/videos' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, { success: true, videos: await dbAll(db, 'SELECT id, title, category, description, uploadDate, uploadedBy FROM training_videos') });
  }

  if (pathname === '/api/training/videos/upload' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.TRAINING_ADMIN_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { title, category, description, videoData = '', quizQuestions } = body || {};
    if (!title || !category || !description) return sendJson(400, { error: 'Missing required parameters' });
    const videoId = 'vid-' + Date.now();
    const nowStr = new Date().toISOString();
    const stmts = [
      { sql: 'INSERT INTO training_videos (id, title, category, description, videoData, uploadedBy, uploadDate) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [videoId, title, category, description, videoData, user.id, nowStr] },
      { sql: "INSERT INTO notifications (id, title, message, timestamp, role) VALUES (?, ?, ?, ?, 'employee')", params: [`notif-vid-${Date.now()}`, 'New Video Lesson Added', `A new training video lesson: "${title}" has been assigned under ${category}.`, nowStr] }
    ];
    if (quizQuestions) {
      const parsed = typeof quizQuestions === 'string' ? JSON.parse(quizQuestions) : quizQuestions;
      stmts.push({ sql: 'INSERT INTO training_quizzes (id, videoId, questions) VALUES (?, ?, ?)', params: ['qz-' + Date.now(), videoId, JSON.stringify(parsed)] });
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true, message: `Video training "${title}" uploaded successfully`, videoId });
  }

  if (pathname === '/api/training/videos/progress' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, { success: true, list: await dbAll(db, 'SELECT * FROM training_video_progress WHERE employeeId = ?', [user.id]) });
  }

  if (pathname === '/api/training/videos/progress' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.TRAINING_SELF_PROGRESS);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const userId = user.id;
    const { videoId, watchPercent, timeWatchedSeconds = 0 } = body || {};
    if (!videoId || watchPercent === undefined) return sendJson(400, { error: 'Missing videoId or watchPercent' });
    const existing = await dbFirst(db, 'SELECT * FROM training_video_progress WHERE employeeId = ? AND videoId = ?', [userId, videoId]);
    const nowStr = new Date().toISOString();
    const isCompleted = watchPercent >= 90 || (existing && existing.completed === 1) ? 1 : 0;
    const completionDate = existing && existing.completed === 1 ? existing.completionDate : isCompleted ? nowStr : null;
    if (existing) {
      await dbRun(db, 'UPDATE training_video_progress SET watchPercent = ?, timeWatched = timeWatched + ?, lastWatched = ?, completed = ?, completionDate = ? WHERE employeeId = ? AND videoId = ?', [watchPercent, timeWatchedSeconds, nowStr, isCompleted, completionDate, userId, videoId]);
    } else {
      await dbRun(db, 'INSERT INTO training_video_progress (id, employeeId, videoId, watchPercent, timeWatched, lastWatched, completed, completionDate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ['vp-' + Date.now(), userId, videoId, watchPercent, timeWatchedSeconds, nowStr, isCompleted, completionDate]);
    }
    return sendJson(200, { success: true, message: 'Video progress saved successfully' });
  }

  match = pathname.match(/^\/api\/training\/quizzes\/([^/]+)$/);
  if (match && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const quiz = await dbFirst(db, 'SELECT * FROM training_quizzes WHERE videoId = ?', [decodeURIComponent(match[1])]);
    if (!quiz) return sendJson(200, { success: true, quiz: null });
    const includeAnswers = query && query.includeAnswers === '1' && hasPermission(user, PERMISSIONS.TRAINING_ADMIN_WRITE);
    const rawQuestions = safeJsonParse(quiz.questions, []);
    const questions = includeAnswers
      ? rawQuestions
      : rawQuestions.map((q) => {
          if (!q || typeof q !== 'object') return q;
          const { answer, correctAnswer, ...safeQ } = q;
          return safeQ;
        });
    return sendJson(200, { success: true, quiz: { id: quiz.id, videoId: quiz.videoId, questions } });
  }

  match = pathname.match(/^\/api\/training\/quizzes\/([^/]+)\/submit$/);
  if (match && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.TRAINING_SELF_PROGRESS);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const videoId = decodeURIComponent(match[1]);
    const userId = user.id;
    const { answers } = body || {};
    if (!Array.isArray(answers)) return sendJson(400, { error: 'answers must be an array' });
    const quiz = await dbFirst(db, 'SELECT * FROM training_quizzes WHERE videoId = ?', [videoId]);
    if (!quiz) return sendJson(404, { error: 'Quiz not found for this video lesson' });
    const questions = safeJsonParse(quiz.questions, []);
    let correctCount = 0;
    questions.forEach((q, idx) => {
      if (q.type === 'Multiple Select') {
        if (Array.isArray(answers[idx]) && Array.isArray(q.answer) && JSON.stringify([...answers[idx]].sort()) === JSON.stringify([...q.answer].sort())) {
          correctCount++;
        }
      } else if (answers[idx] === q.answer) {
        correctCount++;
      }
    });
    const scorePct = questions.length > 0 ? (correctCount / questions.length) * 100 : 100;
    const passed = scorePct >= 80 ? 1 : 0;
    const nowStr = new Date().toISOString();
    await dbRun(db, 'INSERT INTO training_quiz_attempts (id, employeeId, videoId, quizId, score, passed, timestamp, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ['att-' + Date.now(), userId, videoId, quiz.id, scorePct, passed, nowStr, JSON.stringify(answers)]);
    if (passed) {
      const existing = await dbFirst(db, 'SELECT * FROM training_video_progress WHERE employeeId = ? AND videoId = ?', [userId, videoId]);
      if (existing) {
        await dbRun(db, 'UPDATE training_video_progress SET watchPercent = 100, completed = 1, completionDate = ? WHERE employeeId = ? AND videoId = ?', [nowStr, userId, videoId]);
      } else {
        await dbRun(db, 'INSERT INTO training_video_progress (id, employeeId, videoId, watchPercent, timeWatched, lastWatched, completed, completionDate) VALUES (?, ?, ?, 100, 0, ?, 1, ?)', ['vp-' + Date.now(), userId, videoId, nowStr, nowStr]);
      }
      const video = await dbFirst(db, 'SELECT title FROM training_videos WHERE id = ?', [videoId]);
      await dbRun(db, 'INSERT INTO training_certificates (id, employeeId, employeeName, type, issueDate, certificateCode) VALUES (?, ?, ?, ?, ?, ?)', ['cert-vid-' + Date.now(), userId, user.name || userId, `Video: ${video ? video.title : videoId}`, nowStr.split('T')[0], 'CERT-VID-' + Math.floor(100000 + Math.random() * 900000)]);
    }
    return sendJson(200, { success: true, score: scorePct, passed, correctAnswers: correctCount, totalQuestions: questions.length });
  }

  if (pathname === '/api/training/certificates' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, { success: true, certificates: await dbAll(db, 'SELECT * FROM training_certificates WHERE employeeId = ?', [user.id]) });
  }

  if (pathname === '/api/training/admin/dashboard' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TRAINING_ADMIN_DASHBOARD, (query && query.store) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const [videosCountRow, traineesRaw, hbAll, vpAll, qaAll, certsAll] = await Promise.all([
      dbFirst(db, 'SELECT COUNT(*) as count FROM training_videos'),
      dbAll(db, "SELECT id, name, role, store FROM employees WHERE LOWER(COALESCE(roleKey, role)) NOT IN ('owner', 'super_admin')"),
      dbAll(db, 'SELECT employee_id, completion_percentage as percentCompleted, completed, last_opened as lastOpened FROM EmployeeHandbookProgress'),
      dbAll(db, 'SELECT employeeId FROM training_video_progress WHERE completed = 1'),
      dbAll(db, 'SELECT employeeId, score FROM training_quiz_attempts'),
      dbAll(db, 'SELECT employeeId FROM training_certificates')
    ]);
    const trainees = filterRowsByUserBranch(traineesRaw, user, 'store');
    const totalVideos = Number((videosCountRow && videosCountRow.count) || 0);
    let completedTrainees = 0;
    const traineeRecords = trainees.map((t) => {
      const hb = hbAll.find((h) => h.employee_id === t.id);
      const completedVideos = vpAll.filter((v) => v.employeeId === t.id).length;
      const scores = qaAll.filter((q) => q.employeeId === t.id);
      const avgQuizScore = scores.length ? scores.reduce((a, b) => a + b.score, 0) / scores.length : 0;
      const certsCount = certsAll.filter((c) => c.employeeId === t.id).length;
      if (hb && hb.completed === 1 && completedVideos === totalVideos) completedTrainees++;
      return { id: t.id, name: t.name, role: t.role, handbookPct: hb ? hb.percentCompleted : 0, completedVideos, avgQuizScore, lastOpened: hb ? hb.lastOpened : null, certsCount };
    });
    return sendJson(200, {
      success: true,
      metrics: {
        totalVideos,
        totalTrainees: trainees.length,
        pendingTrainees: trainees.length - completedTrainees,
        completedTrainees,
        avgCompletionRate: trainees.length > 0 ? (completedTrainees / trainees.length) * 100 : 100
      },
      trainees: traineeRecords
    });
  }

  return false;
}
