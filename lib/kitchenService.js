/**
 * Shared Kitchen Item Status & Sanitization Service (Cloudflare D1 & Express SQLite).
 * Zero Node-only imports so both Cloudflare Workers ESM and Node CJS runtimes share identical logic.
 *
 * Dish lifecycle: Pending -> Preparing -> Complete -> Dispatched -> Delivered
 * Dine-In orders stay on their table (status = 'Active') even after all dishes are Delivered
 * until the Final Bill is settled.
 */

import { safeJsonParse } from './cfHelpers.js';
import { PERMISSIONS, authorize } from './security/rbac.js';

export const KITCHEN_ITEM_STATUSES = Object.freeze([
  'Pending',
  'Preparing',
  'Complete',
  'Dispatched',
  'Delivered'
]);

const STATUS_ALIASES = new Map([
  ['pending', 'Pending'],
  ['new', 'Pending'],
  ['preparing', 'Preparing'],
  ['in progress', 'Preparing'],
  ['cooking', 'Preparing'],
  ['complete', 'Complete'],
  ['completed', 'Complete'],
  ['ready', 'Complete'],
  ['dispatched', 'Dispatched'],
  ['out', 'Dispatched'],
  ['delivered', 'Delivered'],
  ['served', 'Delivered']
]);

const STATUS_RANK = Object.freeze({
  Pending: 0,
  Preparing: 1,
  Complete: 2,
  Dispatched: 3,
  Delivered: 4
});

export function normalizeKitchenStatus(raw, { strict = false } = {}) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return strict ? null : 'Pending';
  if (strict) {
    const exact = KITCHEN_ITEM_STATUSES.find((s) => s.toLowerCase() === key);
    return exact || null;
  }
  return STATUS_ALIASES.get(key) || 'Pending';
}

export function deriveOrderKitchenStatus(items = [], fallback = 'Pending') {
  if (!Array.isArray(items) || items.length === 0) {
    return normalizeKitchenStatus(fallback);
  }
  const ranks = items.map((it) => STATUS_RANK[normalizeKitchenStatus(it && it.kitchenStatus)] ?? 0);
  const minRank = Math.min(...ranks);
  const maxRank = Math.max(...ranks);

  if (minRank >= STATUS_RANK.Delivered) return 'Delivered';
  if (minRank >= STATUS_RANK.Dispatched) return 'Dispatched';
  if (minRank >= STATUS_RANK.Complete) return 'Complete';
  if (maxRank >= STATUS_RANK.Preparing) return 'Preparing';
  return 'Pending';
}

/**
 * Strips financial totals, payment info, and customer PII from order rows
 * when returning data to Kitchen-only staff accounts.
 */
export function sanitizeKitchenOrderRow(ord) {
  if (!ord) return null;
  return {
    id: ord.id,
    date: ord.date || null,
    time: ord.time || null,
    orderType: ord.orderType || 'Dine In',
    tableName: ord.tableName || null,
    status: ord.status || 'Active',
    store: ord.store || 'ADIT CAMPUS',
    source: ord.source || 'pos',
    tokenNumber: Number(ord.tokenNumber || 0),
    dToken: ord.dToken || null,
    deliveryStatus: ord.deliveryStatus || null,
    estimatedPickupTime: ord.estimatedPickupTime || null,
    adminNotes: ord.adminNotes || null
  };
}

/**
 * Strips unit price from order item rows for Kitchen-only staff accounts.
 */
export function sanitizeKitchenOrderItemRow(it) {
  if (!it) return null;
  return {
    id: it.id,
    orderId: it.orderId,
    productId: it.productId || null,
    productName: it.productName || 'Item',
    quantity: Number(it.quantity || 1),
    modifiers: it.modifiers || '[]',
    instructions: it.instructions || '',
    kitchenStatus: normalizeKitchenStatus(it.kitchenStatus),
    kitchenUpdatedAt: it.kitchenUpdatedAt || null
  };
}

async function execStmts(dbAdapter, batchFn, stmts) {
  if (!stmts || stmts.length === 0) return;
  if (typeof batchFn === 'function') {
    await batchFn(stmts);
    return;
  }
  for (const s of stmts) {
    await dbAdapter.run(s.sql, s.params || []);
  }
}

const _ensuredKitchenSchema = new WeakSet();

/**
 * Self-healing schema guard for Cloudflare D1 and existing SQLite databases.
 * Ensures pos_order_items has kitchenStatus and kitchenUpdatedAt columns even if
 * migration 0006_kitchen_item_status.sql has not yet been manually applied to D1.
 */
export async function ensureKitchenItemColumns(dbAdapter, cacheKey = null) {
  if (!dbAdapter || typeof dbAdapter.run !== 'function') return;
  const key = (cacheKey && typeof cacheKey === 'object') ? cacheKey : dbAdapter;
  if (key && typeof key === 'object' && _ensuredKitchenSchema.has(key)) return;

  let existingCols = null;
  if (typeof dbAdapter.all === 'function') {
    try {
      const info = await dbAdapter.all('PRAGMA table_info(pos_order_items)');
      if (Array.isArray(info) && info.length > 0) {
        existingCols = new Set(info.map((c) => String((c && c.name) || '').toLowerCase()));
      }
    } catch {
      existingCols = null;
    }
  }

  const addIfMissing = async (colName, sql) => {
    if (existingCols && existingCols.has(colName.toLowerCase())) return;
    try {
      await dbAdapter.run(sql);
    } catch (err) {
      const msg = String((err && err.message) || err || '').toLowerCase();
      if (!msg.includes('duplicate column')) {
        throw err;
      }
    }
  };

  await addIfMissing('kitchenStatus', "ALTER TABLE pos_order_items ADD COLUMN kitchenStatus TEXT DEFAULT 'Pending'");
  await addIfMissing('kitchenUpdatedAt', 'ALTER TABLE pos_order_items ADD COLUMN kitchenUpdatedAt TEXT');

  if (key && typeof key === 'object') {
    _ensuredKitchenSchema.add(key);
  }
}

export async function updateKitchenOrderItemStatus({
  dbAdapter,
  batchFn = null,
  cacheKey = null,
  itemId,
  status,
  user,
  requestedStore = null
}) {
  await ensureKitchenItemColumns(dbAdapter, cacheKey);

  const cleanItemId = String(itemId || '').trim();
  if (!cleanItemId) {
    return { status: 400, body: { error: 'Valid itemId is required.' } };
  }

  const nextStatus = normalizeKitchenStatus(status, { strict: true });
  if (!nextStatus) {
    return {
      status: 400,
      body: { error: `Invalid kitchen status. Allowed values: ${KITCHEN_ITEM_STATUSES.join(', ')}.` }
    };
  }

  const itemRow = await dbAdapter.first('SELECT * FROM pos_order_items WHERE id = ?', [cleanItemId]);
  if (!itemRow) {
    return { status: 404, body: { error: 'Order item not found.' } };
  }

  const orderRow = await dbAdapter.first('SELECT * FROM pos_orders WHERE id = ?', [itemRow.orderId]);
  if (!orderRow) {
    return { status: 404, body: { error: 'Parent order not found.' } };
  }

  const targetStore = orderRow.store || requestedStore || null;
  const auth = authorize(user, PERMISSIONS.KDS_UPDATE, { requestedStore: targetStore });
  if (!auth.ok) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const orderStatus = String(orderRow.status || '');
  if (['Cancelled', 'Deleted', 'Refunded'].includes(orderStatus)) {
    return { status: 400, body: { error: `Cannot update kitchen status for a ${orderStatus.toLowerCase()} order.` } };
  }

  const nowIso = new Date().toISOString();
  const prevStatus = normalizeKitchenStatus(itemRow.kitchenStatus);
  const store = orderRow.store || (auth.store === 'All' ? 'ADIT CAMPUS' : auth.store);

  const siblingItems = await dbAdapter.all('SELECT * FROM pos_order_items WHERE orderId = ?', [orderRow.id]);
  const updatedSiblings = (siblingItems || []).map((row) =>
    row.id === cleanItemId
      ? { ...row, kitchenStatus: nextStatus, kitchenUpdatedAt: nowIso }
      : { ...row, kitchenStatus: normalizeKitchenStatus(row.kitchenStatus) }
  );
  const derivedOrderStatus = deriveOrderKitchenStatus(updatedSiblings, nextStatus);

  const kotItemsPayload = updatedSiblings.map((it) => ({
    id: it.id,
    productId: it.productId,
    productName: it.productName,
    quantity: Number(it.quantity || 1),
    modifiers: typeof it.modifiers === 'string' ? safeJsonParse(it.modifiers, []) : (it.modifiers || []),
    instructions: it.instructions || '',
    kitchenStatus: it.kitchenStatus,
    kitchenUpdatedAt: it.kitchenUpdatedAt || null
  }));

  const stmts = [
    {
      sql: 'UPDATE pos_order_items SET kitchenStatus = ?, kitchenUpdatedAt = ? WHERE id = ?',
      params: [nextStatus, nowIso, cleanItemId]
    },
    {
      sql: 'UPDATE pos_kitchen_orders SET status = ?, items = ? WHERE orderId = ?',
      params: [derivedOrderStatus, JSON.stringify(kotItemsPayload), orderRow.id]
    },
    {
      sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        nowIso,
        'KITCHEN_ITEM_STATUS_UPDATE',
        (user && user.id) || 'kitchen',
        (user && user.name) || 'Kitchen Staff',
        JSON.stringify({
          itemId: cleanItemId,
          orderId: orderRow.id,
          tableName: orderRow.tableName || null,
          productName: itemRow.productName,
          prevStatus,
          nextStatus,
          derivedOrderStatus
        }),
        store
      ]
    }
  ];

  // Note: NEVER free pos_tables or change pos_orders.status here.
  // Dine-In orders remain on the table until the Final Bill is paid.
  await execStmts(dbAdapter, batchFn, stmts);

  return {
    status: 200,
    body: {
      success: true,
      item: {
        id: cleanItemId,
        orderId: orderRow.id,
        productName: itemRow.productName,
        quantity: Number(itemRow.quantity || 1),
        kitchenStatus: nextStatus,
        kitchenUpdatedAt: nowIso
      },
      orderId: orderRow.id,
      derivedOrderStatus,
      tableName: orderRow.tableName || null,
      store
    }
  };
}
