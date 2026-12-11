/**
 * Shared Ultra-Lightweight Live POS Pulse Service (Cloudflare D1 & Express SQLite).
 * Enables ~2s table/order/notification freshness on serverless edge runtimes without full /api/state reloads.
 * Zero Node-only imports so Cloudflare Workers and Express share identical RBAC & branch isolation.
 */

import { getIstDateTime, safeJsonParse } from './cfHelpers.js';
import {
  ensureKitchenItemColumns,
  normalizeKitchenStatus,
  sanitizeKitchenOrderItemRow,
  sanitizeKitchenOrderRow
} from './kitchenService.js';
import { filterCustomersForUser, filterRowsByUserBranch } from './security/containment.js';
import { PERMISSIONS, authorize, hasPermission } from './security/rbac.js';
import { sanitizeReservationRow } from './security/reservationValidator.js';

const LIVE_PULSE_VERSION_SQL = `
  SELECT (
    (SELECT COUNT(*) FROM pos_orders) || ':' ||
    (SELECT COALESCE(SUM(grandTotal), 0) FROM pos_orders WHERE status = 'Active') || ':' ||
    (SELECT COUNT(*) FROM pos_orders WHERE status = 'Active') || ':' ||
    (SELECT COALESCE(MAX(id), '') FROM pos_orders) || ':' ||
    (SELECT COUNT(*) FROM pos_kitchen_orders WHERE status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched')) || ':' ||
    (SELECT COUNT(*) FROM pos_order_items WHERE COALESCE(kitchenStatus, 'Pending') != 'Pending') || ':' ||
    (SELECT COALESCE(MAX(kitchenUpdatedAt), '') FROM pos_order_items) || ':' ||
    (SELECT COALESCE(SUM(CASE WHEN status != 'Available' THEN 1 ELSE 0 END), 0) FROM pos_tables) || ':' ||
    (SELECT COUNT(*) FROM table_reservations) || ':' ||
    (SELECT COALESCE(MAX(updatedAt), '') FROM table_reservations) || ':' ||
    (SELECT COUNT(*) FROM notifications) || ':' ||
    (SELECT COALESCE(MAX(id), '') FROM notifications) || ':' ||
    (SELECT COUNT(*) FROM notifications WHERE isRead = 0)
  ) AS version
`;

export async function getPosLivePulse({ dbAdapter, user, query = {}, reqHeaderStore = null }) {
  const canReadOrders = hasPermission(user, PERMISSIONS.ORDER_READ);
  const canReadTables = hasPermission(user, PERMISSIONS.TABLE_READ);
  const canManageTables = hasPermission(user, PERMISSIONS.TABLE_MANAGE);
  const canReadKds = canReadOrders || hasPermission(user, PERMISSIONS.KDS_READ);
  const canReadCustomers = hasPermission(user, PERMISSIONS.CUSTOMER_READ);
  const canViewFullCustomerPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
  const isKitchenOnlyView = canReadKds && !canReadOrders;

  const primaryPerm = canReadOrders
    ? PERMISSIONS.ORDER_READ
    : (canReadTables ? PERMISSIONS.TABLE_READ : PERMISSIONS.KDS_READ);

  const auth = authorize(user, primaryPerm, {
    requestedStore: (query && query.store) || reqHeaderStore || null
  });
  if (!auth.ok) {
    return { status: auth.status, body: { error: auth.error } };
  }

  await ensureKitchenItemColumns(dbAdapter).catch(() => {});

  let versionRow = null;
  try {
    versionRow = await dbAdapter.first(LIVE_PULSE_VERSION_SQL);
  } catch {
    versionRow = null;
  }
  const rawVer = (versionRow && versionRow.version) ? String(versionRow.version) : String(Date.now());
  const pulseVersion = `${rawVer}:${auth.roleKey}:${auth.store}`;
  const knownVersion = query && query.knownVersion ? String(query.knownVersion) : '';

  if (knownVersion && knownVersion === pulseVersion) {
    return {
      status: 200,
      body: { unchanged: true, version: pulseVersion }
    };
  }

  const { dateStr } = getIstDateTime();
  const role = auth.roleKey;
  const legacyRole = role === 'owner' || role === 'super_admin' ? 'owner' : 'bm';

  const [
    posTablesRaw,
    recentOrdersRaw,
    recentOrderItemsRaw,
    activeKitchenRaw,
    tableReservationsRaw,
    notificationsRaw
  ] = await Promise.all([
    canReadTables
      ? dbAdapter.all('SELECT * FROM pos_tables')
      : Promise.resolve([]),
    canReadOrders
      ? dbAdapter.all(
          "SELECT * FROM pos_orders WHERE status = 'Active' OR date = ? ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 120",
          [dateStr]
        )
      : (isKitchenOnlyView
          ? dbAdapter.all(
              "SELECT id, date, time, orderType, tableName, status, store, source, tokenNumber, dToken, deliveryStatus, estimatedPickupTime, adminNotes FROM pos_orders WHERE status = 'Active' OR (date = ? AND status NOT IN ('Cancelled', 'Deleted', 'Refunded') AND (tableName IS NULL OR TRIM(tableName) = '')) ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 120",
              [dateStr]
            )
          : Promise.resolve([])),
    canReadOrders
      ? dbAdapter.all(
          "SELECT oi.* FROM pos_order_items oi WHERE oi.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active' OR date = ? ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 120)",
          [dateStr]
        )
      : (isKitchenOnlyView
          ? dbAdapter.all(
              "SELECT oi.id, oi.orderId, oi.productId, oi.productName, oi.quantity, oi.modifiers, oi.instructions, oi.kitchenStatus, oi.kitchenUpdatedAt FROM pos_order_items oi WHERE oi.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active' OR (date = ? AND status NOT IN ('Cancelled', 'Deleted', 'Refunded') AND (tableName IS NULL OR TRIM(tableName) = '')) ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 120)",
              [dateStr]
            )
          : Promise.resolve([])),
    canReadKds
      ? dbAdapter.all(
          canReadOrders
            ? "SELECT ko.* FROM pos_kitchen_orders ko WHERE ko.status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched') OR ko.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active' OR date = ? ORDER BY (CASE WHEN status = 'Active' THEN 0 ELSE 1 END) ASC, date DESC, time DESC LIMIT 120)"
            : "SELECT ko.* FROM pos_kitchen_orders ko WHERE ko.status IN ('Pending', 'In Progress', 'Preparing', 'Ready', 'Complete', 'Dispatched') OR ko.orderId IN (SELECT id FROM pos_orders WHERE status = 'Active')",
          canReadOrders ? [dateStr] : []
        )
      : Promise.resolve([]),
    (canReadTables && (canReadOrders || canManageTables))
      ? dbAdapter.all('SELECT * FROM table_reservations ORDER BY reservationTime ASC').catch(() => [])
      : Promise.resolve([]),
    (canReadOrders || canManageTables)
      ? (auth.store === 'All'
          ? dbAdapter.all('SELECT * FROM notifications ORDER BY timestamp DESC LIMIT 25')
          : dbAdapter.all(
              "SELECT * FROM notifications WHERE ((role = ? OR role = ?) AND store = ?) OR role = 'all' OR (role = 'employee' AND (store IS NULL OR store = ?)) ORDER BY timestamp DESC LIMIT 25",
              [role, legacyRole, auth.store, auth.store]
            ))
      : Promise.resolve([])
  ]);

  const posTables = filterRowsByUserBranch(posTablesRaw || [], user, 'store');
  const recentOrdersScoped = filterRowsByUserBranch(recentOrdersRaw || [], user, 'store');
  const recentOrders = isKitchenOnlyView
    ? recentOrdersScoped.map(sanitizeKitchenOrderRow).filter(Boolean)
    : recentOrdersScoped;
  const allowedOrderIds = new Set(recentOrders.map((o) => o.id));
  const recentOrderItemsScoped = auth.store === 'All'
    ? (recentOrderItemsRaw || [])
    : (recentOrderItemsRaw || []).filter((oi) => allowedOrderIds.has(oi.orderId));
  const recentOrderItems = isKitchenOnlyView
    ? recentOrderItemsScoped.map(sanitizeKitchenOrderItemRow).filter(Boolean)
    : recentOrderItemsScoped.map((oi) => ({
        ...oi,
        kitchenStatus: normalizeKitchenStatus(oi.kitchenStatus)
      }));

  const activeKitchenOrders = filterRowsByUserBranch(activeKitchenRaw || [], user, 'store')
    .map((k) => ({ ...k, items: safeJsonParse(k.items, []) }));

  const tableReservations = canReadTables
    ? filterRowsByUserBranch(tableReservationsRaw || [], user, 'store')
        .map((r) => sanitizeReservationRow(r, canViewFullCustomerPii))
        .filter(Boolean)
    : [];

  let qrCustomers = [];
  if (canReadCustomers && recentOrders.length > 0) {
    const activeQrCustIds = Array.from(new Set(
      recentOrders
        .filter((o) => o.source === 'qr' && o.customerId)
        .map((o) => String(o.customerId))
    )).slice(0, 40);
    if (activeQrCustIds.length > 0) {
      const placeholders = activeQrCustIds.map(() => '?').join(', ');
      const custRaw = await dbAdapter.all(
        `SELECT * FROM pos_customers WHERE id IN (${placeholders})`,
        activeQrCustIds
      ).catch(() => []);
      const branchCust = filterRowsByUserBranch(
        (custRaw || []).map((c) => ({ ...c, store: c.store || 'ADIT CAMPUS' })),
        user,
        'store'
      );
      qrCustomers = filterCustomersForUser(branchCust, canViewFullCustomerPii);
    }
  }

  return {
    status: 200,
    body: {
      unchanged: false,
      version: pulseVersion,
      serverNowIso: new Date().toISOString(),
      posTables,
      recentOrders,
      recentOrderItems,
      activeKitchenOrders,
      tableReservations,
      notifications: notificationsRaw || [],
      qrCustomers
    }
  };
}
