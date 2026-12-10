/**
 * Shared QR Table Ordering & Token Management Service (Cloudflare D1 & Express SQLite).
 * Zero Node-only imports so both Node CJS/ESM and Cloudflare Workers runtimes share identical logic.
 */

import { getIstDateTime } from './cfHelpers.js';
import { validatePosOrderFinancials, normalizeIdKey } from './security/financeValidator.js';
import {
  appendSecurityAudit,
  checkApiRateLimit,
  checkIdempotencyRecord,
  extractIdempotencyKey,
  saveIdempotencyRecord
} from './security/sessionEngine.js';
import {
  buildPublicQrOrderStatus,
  generateOpaqueQrToken,
  normalizeQrCustomerPhone,
  sanitizePublicQrMenuProduct,
  sha256HexWeb,
  timingSafeHexEqual,
  validateQrCustomerOrderInput
} from './security/qrMenu.js';

const MAX_QR_ORDER_PAYLOAD_BYTES = 32 * 1024;
const MAX_QR_TABLE_ORDERS_PER_5M = 15;
const MAX_ACTIVE_QR_ORDERS_PER_TABLE = 15;
const MAX_QR_STATUS_PROBES_PER_MIN = 30;
const QR_CATALOG_CACHE_TTL_MS = 30000;
const _qrCatalogCache = new WeakMap();

export function invalidateQrCatalogCache(cacheKey = null) {
  if (cacheKey && typeof cacheKey === 'object') {
    _qrCatalogCache.delete(cacheKey);
  }
}

function parseTableSortOrder(name) {
  const m = String(name || '').match(/(\d+)/);
  return m ? Number(m[1]) : 9999;
}

function sortTablesNaturally(a, b) {
  const diff = parseTableSortOrder(a.tableName || a.name) - parseTableSortOrder(b.tableName || b.name);
  if (diff !== 0) return diff;
  return String(a.tableName || a.name || '').localeCompare(String(b.tableName || b.name || ''));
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

export async function ensureAndListQrTokens({ dbAdapter, store = 'ADIT CAMPUS' }) {
  const cleanStore = String(store || 'ADIT CAMPUS').trim() || 'ADIT CAMPUS';
  const tables = await dbAdapter.all(
    'SELECT id, name, status, store FROM pos_tables WHERE store = ?',
    [cleanStore]
  );
  const activeTokens = await dbAdapter.all(
    'SELECT * FROM qr_table_tokens WHERE store = ? AND active = 1',
    [cleanStore]
  );

  const byTableId = new Map();
  const byTableName = new Map();
  for (const row of activeTokens || []) {
    if (row.table_id) byTableId.set(String(row.table_id), row);
    if (row.table_name) byTableName.set(String(row.table_name).toLowerCase(), row);
  }

  const nowIso = new Date().toISOString();
  const result = [];

  for (const tbl of tables || []) {
    let tokRow = byTableId.get(String(tbl.id)) || byTableName.get(String(tbl.name || '').toLowerCase());
    if (!tokRow || !tokRow.qr_token) {
      if (tokRow && !tokRow.qr_token) {
        await dbAdapter.run(
          'UPDATE qr_table_tokens SET active = 0, rotated_at = ? WHERE id = ?',
          [nowIso, tokRow.id]
        );
      }
      const rawToken = generateOpaqueQrToken('cwt_');
      const tokenHash = await sha256HexWeb(rawToken);
      const id = `qrt-${crypto.randomUUID()}`;
      await dbAdapter.run(
        `INSERT INTO qr_table_tokens (id, table_id, table_name, store, token_hash, qr_token, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [id, tbl.id || tbl.name, tbl.name, cleanStore, tokenHash, rawToken, nowIso]
      );
      tokRow = {
        id,
        table_id: tbl.id || tbl.name,
        table_name: tbl.name,
        store: cleanStore,
        qr_token: rawToken,
        active: 1,
        created_at: nowIso,
        rotated_at: null
      };
    }
    result.push({
      id: tokRow.id,
      tableId: tokRow.table_id,
      tableName: tokRow.table_name,
      store: tokRow.store,
      tableStatus: tbl.status || 'Available',
      token: tokRow.qr_token,
      qrPath: `/menu?t=${encodeURIComponent(tokRow.qr_token)}`,
      active: true,
      createdAt: tokRow.created_at,
      rotatedAt: tokRow.rotated_at || null
    });
  }

  result.sort(sortTablesNaturally);
  return result;
}

export async function rotateTableQrToken({
  dbAdapter,
  store = 'ADIT CAMPUS',
  tableName = null,
  all = false,
  actor = null,
  ip = ''
}) {
  const cleanStore = String(store || 'ADIT CAMPUS').trim() || 'ADIT CAMPUS';
  const cleanTable = tableName ? String(tableName).trim() : '';
  if (!all && !cleanTable) {
    return { status: 400, body: { error: 'Specify tableName or all=true to rotate QR tokens.' } };
  }

  const targetTables = all
    ? await dbAdapter.all('SELECT id, name, status, store FROM pos_tables WHERE store = ?', [cleanStore])
    : await dbAdapter.all(
        'SELECT id, name, status, store FROM pos_tables WHERE store = ? AND lower(name) = lower(?)',
        [cleanStore, cleanTable]
      );

  if (!targetTables || targetTables.length === 0) {
    return { status: 404, body: { error: 'Table not found in store.' } };
  }

  const nowIso = new Date().toISOString();
  const rotated = [];

  for (const tbl of targetTables) {
    await dbAdapter.run(
      'UPDATE qr_table_tokens SET active = 0, rotated_at = ? WHERE store = ? AND lower(table_name) = lower(?) AND active = 1',
      [nowIso, cleanStore, tbl.name]
    );
    const rawToken = generateOpaqueQrToken('cwt_');
    const tokenHash = await sha256HexWeb(rawToken);
    const id = `qrt-${crypto.randomUUID()}`;
    await dbAdapter.run(
      `INSERT INTO qr_table_tokens (id, table_id, table_name, store, token_hash, qr_token, active, created_at, rotated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [id, tbl.id || tbl.name, tbl.name, cleanStore, tokenHash, rawToken, nowIso, nowIso]
    );
    rotated.push({
      id,
      tableId: tbl.id || tbl.name,
      tableName: tbl.name,
      store: cleanStore,
      token: rawToken,
      qrPath: `/menu?t=${encodeURIComponent(rawToken)}`,
      rotatedAt: nowIso
    });
  }

  await appendSecurityAudit({
    dbAdapter,
    action: 'QR_TOKEN_ROTATED',
    user: actor,
    resourceType: 'qr_table_tokens',
    resourceId: all ? `${cleanStore}:ALL` : `${cleanStore}:${cleanTable}`,
    result: 'ALLOW',
    details: { count: rotated.length, tables: rotated.map((r) => r.tableName) },
    ip
  });

  rotated.sort(sortTablesNaturally);
  return {
    status: 200,
    body: {
      success: true,
      store: cleanStore,
      rotatedCount: rotated.length,
      tokens: rotated
    }
  };
}

async function lookupActiveQrTokenRow(dbAdapter, rawToken) {
  const cleanToken = String(rawToken || '').trim();
  if (!cleanToken || cleanToken.length < 8 || cleanToken.length > 256) {
    return null;
  }
  const tokenHash = await sha256HexWeb(cleanToken);
  const row = await dbAdapter.first(
    'SELECT * FROM qr_table_tokens WHERE token_hash = ? AND active = 1',
    [tokenHash]
  );
  if (!row) return null;
  if (row.expires_at && Date.now() > Date.parse(row.expires_at)) {
    return null;
  }
  return row;
}

export async function resolvePublicQrMenu({ dbAdapter, rawToken, clientIp = '', catalogCacheKey = null }) {
  const tokenRow = await lookupActiveQrTokenRow(dbAdapter, rawToken);
  if (!tokenRow) {
    const cleanIp = String(clientIp || 'qr-anon');
    const badCheck = await checkApiRateLimit({
      dbAdapter,
      ip: cleanIp,
      bucket: 'qr_bad_token',
      maxRequests: 20,
      windowMs: 60000
    });
    await appendSecurityAudit({
      dbAdapter,
      action: badCheck.allowed ? 'QR_INVALID_TOKEN' : 'QR_TOKEN_BRUTEFORCE_BLOCKED',
      resourceType: 'qr_table_token',
      resourceId: 'menu',
      result: 'DENY',
      details: { endpoint: '/api/public/qr/menu', hasToken: Boolean(String(rawToken || '').trim()) },
      ip: cleanIp
    });
    if (!badCheck.allowed) {
      return { status: 429, body: { error: 'Too many invalid QR attempts. Please wait a minute.' } };
    }
    return {
      status: 404,
      body: { error: 'Invalid or expired table QR code. Please ask staff for assistance.' }
    };
  }

  const nowMs = Date.now();
  const cachedCatalog = catalogCacheKey && typeof catalogCacheKey === 'object'
    ? _qrCatalogCache.get(catalogCacheKey)
    : null;
  let categoriesList;
  let products;
  let modifiers;

  const [menuCatalog, activeOrdersRaw] = await Promise.all([
    (async () => {
      if (cachedCatalog && nowMs < cachedCatalog.expiresAt) {
        return {
          categoriesList: cachedCatalog.categories,
          products: cachedCatalog.products,
          modifiers: cachedCatalog.modifiers
        };
      }
      const [allProducts, allModifiers] = await Promise.all([
        dbAdapter.all('SELECT id, name, category, price, image, isVeg, isPopular, isFavorite, stock FROM pos_products ORDER BY category ASC, name ASC'),
        dbAdapter.all('SELECT id, name, price FROM pos_modifiers ORDER BY price ASC, name ASC')
      ]);

      const prods = (allProducts || [])
        .filter((p) => p.stock === null || p.stock === undefined || Number(p.stock) > 0)
        .map(sanitizePublicQrMenuProduct);

      const catSet = [];
      const seenCats = new Set();
      for (const p of prods) {
        const c = String(p.category || 'General').trim();
        if (c && !seenCats.has(c)) {
          seenCats.add(c);
          catSet.push(c);
        }
      }
      const cats = ['All', ...catSet];
      const mods = (allModifiers || []).map((m) => ({
        id: m.id,
        name: m.name,
        price: Number(m.price || 0)
      }));

      if (catalogCacheKey && typeof catalogCacheKey === 'object') {
        _qrCatalogCache.set(catalogCacheKey, {
          expiresAt: nowMs + QR_CATALOG_CACHE_TTL_MS,
          categories: cats,
          products: prods,
          modifiers: mods
        });
      }
      return { categoriesList: cats, products: prods, modifiers: mods };
    })(),
    dbAdapter.all(
      "SELECT id, tokenNumber, tableName, store, subtotal, tax, grandTotal, status, paymentStatus, paymentMethod, date, time FROM pos_orders WHERE store = ? AND lower(tableName) = lower(?) AND status = 'Active' ORDER BY date DESC, time DESC LIMIT 20",
      [tokenRow.store, tokenRow.table_name]
    ).catch(() => [])
  ]);

  let activeTableOrders = [];
  if (Array.isArray(activeOrdersRaw) && activeOrdersRaw.length > 0) {
    const orderIds = activeOrdersRaw.map((o) => o.id).filter(Boolean);
    const placeholders = orderIds.map(() => '?').join(', ');
    const [orderItemsRaw, kitchenRowsRaw] = await Promise.all([
      dbAdapter.all(`SELECT * FROM pos_order_items WHERE orderId IN (${placeholders})`, orderIds).catch(() => []),
      dbAdapter.all(`SELECT orderId, kotNumber, status FROM pos_kitchen_orders WHERE orderId IN (${placeholders})`, orderIds).catch(() => [])
    ]);
    const itemsByOrder = new Map();
    for (const it of orderItemsRaw || []) {
      if (!itemsByOrder.has(it.orderId)) itemsByOrder.set(it.orderId, []);
      itemsByOrder.get(it.orderId).push(it);
    }
    const kdsByOrder = new Map();
    for (const k of kitchenRowsRaw || []) {
      kdsByOrder.set(k.orderId, k);
    }
    activeTableOrders = activeOrdersRaw.map((ord) => {
      const built = buildPublicQrOrderStatus(ord, itemsByOrder.get(ord.id) || [], kdsByOrder.get(ord.id) || null);
      if (built) delete built.customerName; // Keep table summary PII-free on public token endpoint
      return built;
    }).filter(Boolean);
  }

  return {
    status: 200,
    body: {
      valid: true,
      restaurantName: 'Chinese Wala',
      store: tokenRow.store,
      tableId: tokenRow.table_id,
      tableName: tokenRow.table_name,
      paymentFlow: 'post_bill',
      taxRate: 0,
      categories: menuCatalog.categoriesList,
      products: menuCatalog.products,
      modifiers: menuCatalog.modifiers,
      activeTableOrders
    }
  };
}

export async function placePublicQrOrder({
  dbAdapter,
  batchFn = null,
  headers = {},
  body = {},
  clientIp = '',
  rawBodyLength = 0
}) {
  const cleanIp = String(clientIp || 'qr-anon');
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, body: { error: 'Invalid order payload.' } };
  }
  const encodedLen = new TextEncoder().encode(JSON.stringify(body)).length;
  if (Number(rawBodyLength || 0) > MAX_QR_ORDER_PAYLOAD_BYTES || encodedLen > MAX_QR_ORDER_PAYLOAD_BYTES) {
    return { status: 413, body: { error: 'QR order payload too large (max 32 KB).' } };
  }

  const rawToken = String(body.token || '').trim();
  const tokenRow = await lookupActiveQrTokenRow(dbAdapter, rawToken);
  if (!tokenRow) {
    const badCheck = await checkApiRateLimit({
      dbAdapter,
      ip: cleanIp,
      bucket: 'qr_bad_token',
      maxRequests: 20,
      windowMs: 60000
    });
    await appendSecurityAudit({
      dbAdapter,
      action: badCheck.allowed ? 'QR_INVALID_TOKEN' : 'QR_TOKEN_BRUTEFORCE_BLOCKED',
      resourceType: 'qr_table_token',
      resourceId: 'orders',
      result: 'DENY',
      details: { endpoint: '/api/public/qr/orders', hasToken: Boolean(rawToken) },
      ip: cleanIp
    });
    if (!badCheck.allowed) {
      return { status: 429, body: { error: 'Too many invalid QR attempts. Please wait a minute.' } };
    }
    return {
      status: 404,
      body: { error: 'Invalid or expired table QR code. Please scan the table QR again.' }
    };
  }

  const idemKey = extractIdempotencyKey(headers);
  if (idemKey === '') {
    return { status: 400, body: { error: 'Invalid Idempotency-Key header format.' } };
  }
  if (idemKey) {
    const idem = await checkIdempotencyRecord({
      dbAdapter,
      idemKey,
      route: 'POST:/api/public/qr/orders',
      userId: tokenRow.id,
      payloadObj: body
    });
    if (idem.conflict) return { status: idem.status, body: { error: idem.error } };
    if (idem.hit) return { status: idem.status, body: idem.body };
  }

  const tableRateCheck = await checkApiRateLimit({
    dbAdapter,
    ip: `tbl:${tokenRow.id}`,
    bucket: 'qr_table_orders',
    maxRequests: MAX_QR_TABLE_ORDERS_PER_5M,
    windowMs: 300000
  });
  if (!tableRateCheck.allowed) {
    await appendSecurityAudit({
      dbAdapter,
      action: 'QR_TABLE_RATE_LIMITED',
      resourceType: 'pos_tables',
      resourceId: `${tokenRow.store}:${tokenRow.table_name}`,
      result: 'DENY',
      details: { tableId: tokenRow.table_id, store: tokenRow.store },
      ip: cleanIp
    });
    return {
      status: 429,
      body: { error: 'Too many orders submitted for this table. Please ask staff or wait a few minutes.' }
    };
  }

  const inputCheck = validateQrCustomerOrderInput(body);
  if (!inputCheck.ok) {
    return { status: inputCheck.status, body: { error: inputCheck.error } };
  }
  const { customerName, customerPhone, notes, items } = inputCheck.value;

  const store = tokenRow.store;
  const tableName = tokenRow.table_name;
  const { dateStr, timeStr, isoNow } = getIstDateTime();

  const [activeQrCountRow, allProducts, allModifiers, storeCustomers, tokRow, kotRow] = await Promise.all([
    dbAdapter.first(
      "SELECT COUNT(*) AS cnt FROM pos_orders WHERE store = ? AND lower(tableName) = lower(?) AND source = 'qr' AND status = 'Active'",
      [store, tableName]
    ),
    dbAdapter.all('SELECT id, name, price, stock FROM pos_products'),
    dbAdapter.all('SELECT id, name, price FROM pos_modifiers'),
    dbAdapter.all('SELECT id, name, phone, store FROM pos_customers WHERE store = ? OR store IS NULL', [store]),
    dbAdapter.first('SELECT COALESCE(MAX(tokenNumber), 0) as maxTok FROM pos_orders WHERE store = ? AND date = ?', [store, dateStr]),
    dbAdapter.first(
      'SELECT COUNT(*) as count FROM pos_kitchen_orders WHERE store = ? AND orderId IN (SELECT id FROM pos_orders WHERE date = ? AND store = ?)',
      [store, dateStr, store]
    )
  ]);

  if (Number((activeQrCountRow && activeQrCountRow.cnt) || 0) >= MAX_ACTIVE_QR_ORDERS_PER_TABLE) {
    await appendSecurityAudit({
      dbAdapter,
      action: 'QR_ACTIVE_ORDER_CAP_HIT',
      resourceType: 'pos_tables',
      resourceId: `${tokenRow.store}:${tokenRow.table_name}`,
      result: 'DENY',
      details: { activeCount: Number(activeQrCountRow.cnt), limit: MAX_ACTIVE_QR_ORDERS_PER_TABLE },
      ip: cleanIp
    });
    return {
      status: 429,
      body: { error: 'Maximum active QR orders reached for this table. Please ask staff before adding more items.' }
    };
  }

  const catalogById = new Map();
  for (const p of allProducts || []) {
    catalogById.set(String(p.id).trim(), p);
  }
  for (const it of items) {
    const prod = catalogById.get(it.productId);
    if (prod && prod.stock !== null && prod.stock !== undefined && Number(prod.stock) <= 0) {
      return { status: 400, body: { error: `'${prod.name}' is currently out of stock.` } };
    }
  }

  const modifierLookup = new Map();
  for (const m of allModifiers || []) {
    if (m.id) modifierLookup.set(normalizeIdKey(m.id), m);
    if (m.name) modifierLookup.set(normalizeIdKey(m.name), m);
  }

  // Server-authoritative totals: paymentMethod='Unpaid', status='Active', discount=0, taxRate=0
  const fin = validatePosOrderFinancials({
    body: {
      items,
      paymentMethod: 'Unpaid',
      status: 'Active',
      orderType: 'Dine In',
      taxRate: 0,
      discount: 0,
      serviceCharge: 0,
      specialInstructions: notes
    },
    user: { roleKey: 'cashier' },
    catalogById,
    modifierLookup,
    couponRow: null
  });
  if (!fin.ok) {
    return { status: fin.status || 400, body: { error: fin.error } };
  }

  const {
    verifiedItems,
    subtotal,
    cleanDiscount,
    cleanTax,
    cleanServiceCharge,
    grandTotal
  } = fin;

  // Match or register customer record for final billing & Guest Intelligence
  let customerId = null;
  let customerStmts = [];
  const existingCustomer = (storeCustomers || []).find(
    (c) => normalizeQrCustomerPhone(c.phone) === customerPhone && (!c.store || c.store === store)
  );
  if (existingCustomer) {
    customerId = existingCustomer.id;
    const prevName = String(existingCustomer.name || '').trim();
    if (!prevName || /^walk-in/i.test(prevName) || prevName !== customerName) {
      customerStmts.push({
        sql: 'UPDATE pos_customers SET name = ?, store = COALESCE(store, ?) WHERE id = ?',
        params: [customerName, store, customerId]
      });
    }
  } else {
    customerId = `cust-qr-${crypto.randomUUID()}`;
    customerStmts.push({
      sql: 'INSERT INTO pos_customers (id, name, phone, loyaltyPoints, customerSince, store) VALUES (?, ?, ?, 0, ?, ?)',
      params: [customerId, customerName, customerPhone, dateStr, store]
    });
  }

  const tokenNumber = (Number(tokRow && tokRow.maxTok) || 0) + 1;
  const nextKotSeq = (Number(kotRow && kotRow.count) || 0) + 1;
  const kotNumber = `KOT-${String(nextKotSeq).padStart(2, '0')}`;
  const kotId = `kot-${crypto.randomUUID()}`;
  const orderId = `ord-${crypto.randomUUID()}`;
  const orderViewToken = generateOpaqueQrToken('qov_');
  const qrViewTokenHash = await sha256HexWeb(orderViewToken);

  const stmts = [
    ...customerStmts,
    {
      sql: `INSERT INTO pos_orders (
        id, date, time, customerId, customerName, orderType, tableName, address,
        subtotal, tax, discount, serviceCharge, grandTotal, paymentMethod, status, store, source,
        customerPhone, paymentStatus, adminNotes, splitCashAmount, splitUpiAmount, tokenNumber, settlementId, qrViewTokenHash
      ) VALUES (?, ?, ?, ?, ?, 'Dine In', ?, NULL, ?, ?, ?, ?, ?, 'Unpaid', 'Active', ?, 'qr', ?, 'Pending', ?, 0, 0, ?, NULL, ?)`,
      params: [
        orderId,
        dateStr,
        timeStr,
        customerId,
        customerName,
        tableName,
        subtotal,
        cleanTax,
        cleanDiscount,
        cleanServiceCharge,
        grandTotal,
        store,
        customerPhone,
        notes || null,
        tokenNumber,
        qrViewTokenHash
      ]
    }
  ];

  verifiedItems.forEach((item, idx) => {
    stmts.push({
      sql: 'INSERT INTO pos_order_items (id, orderId, productId, productName, quantity, price, modifiers, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      params: [
        `${orderId}-item-${idx}`,
        orderId,
        item.productId,
        item.productName,
        item.quantity,
        item.price,
        JSON.stringify(item.modifiers || []),
        item.instructions || ''
      ]
    });
  });

  stmts.push({
    sql: 'INSERT INTO pos_kitchen_orders (id, orderId, kotNumber, status, store, items) VALUES (?, ?, ?, ?, ?, ?)',
    params: [
      kotId,
      orderId,
      kotNumber,
      'Pending',
      store,
      JSON.stringify(verifiedItems.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        quantity: item.quantity,
        modifiers: item.modifiers || [],
        instructions: item.instructions || ''
      })))
    ]
  });

  stmts.push({
    sql: "UPDATE pos_tables SET status = 'Occupied' WHERE lower(name) = lower(?) AND store = ?",
    params: [tableName, store]
  });

  stmts.push({
    sql: 'INSERT INTO notifications (id, title, message, timestamp, role, store, isRead) VALUES (?, ?, ?, ?, ?, ?, 0)',
    params: [
      `notif-qr-${orderId}`,
      `New QR Order (${tableName})`,
      `${customerName} (${customerPhone}) placed ${verifiedItems.length} item(s) • ${kotNumber} • ₹${grandTotal.toFixed(2)} (Pay at Final Bill)`,
      isoNow,
      'all',
      store
    ]
  });

  stmts.push({
    sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
    params: [
      `audit-${crypto.randomUUID()}`,
      isoNow,
      'QR_ORDER_PLACED',
      customerId,
      customerName,
      `QR Order ${orderId} (${kotNumber}) on ${tableName}. Total ₹${grandTotal.toFixed(2)} (Post-bill)`,
      store
    ]
  });

  await execStmts(dbAdapter, batchFn, stmts);

  const createdOrderSummary = buildPublicQrOrderStatus(
    {
      id: orderId,
      tokenNumber,
      tableName,
      store,
      customerName,
      subtotal,
      tax: cleanTax,
      grandTotal,
      status: 'Active',
      paymentStatus: 'Pending',
      paymentMethod: 'Unpaid',
      date: dateStr,
      time: timeStr
    },
    verifiedItems,
    { kotNumber, status: 'Pending' }
  );

  const responseBody = {
    success: true,
    message: 'Order sent to kitchen! Your final bill will be settled at checkout.',
    order: createdOrderSummary,
    orderViewToken
  };

  if (idemKey) {
    await saveIdempotencyRecord({
      dbAdapter,
      idemKey,
      route: 'POST:/api/public/qr/orders',
      userId: tokenRow.id,
      payloadObj: body,
      status: 201,
      body: responseBody
    });
  }

  return {
    status: 201,
    body: responseBody,
    eventMeta: {
      orderId,
      tokenNumber,
      kotNumber,
      tableName,
      store,
      customerId,
      customerName,
      grandTotal,
      clientIp
    }
  };
}

export async function getPublicQrOrderStatus({ dbAdapter, rawToken, orderId, orderViewToken, clientIp = '' }) {
  const cleanIp = String(clientIp || 'qr-anon');
  const cleanOrderId = String(orderId || '').trim();
  const statusRate = await checkApiRateLimit({
    dbAdapter,
    ip: cleanIp,
    bucket: `qr_status:${cleanOrderId.slice(0, 48)}`,
    maxRequests: MAX_QR_STATUS_PROBES_PER_MIN,
    windowMs: 60000
  });
  if (!statusRate.allowed) {
    return { status: 429, body: { error: 'Too many status requests. Please wait a moment.' } };
  }

  const tokenRow = await lookupActiveQrTokenRow(dbAdapter, rawToken);
  if (!tokenRow) {
    await appendSecurityAudit({
      dbAdapter,
      action: 'QR_INVALID_TOKEN',
      resourceType: 'qr_table_token',
      resourceId: cleanOrderId || 'status',
      result: 'DENY',
      details: { endpoint: '/api/public/qr/orders/:id', hasToken: Boolean(String(rawToken || '').trim()) },
      ip: cleanIp
    });
    return { status: 404, body: { error: 'Invalid or expired table QR code.' } };
  }
  const cleanViewTok = String(orderViewToken || '').trim();
  if (!cleanOrderId || !cleanViewTok) {
    return { status: 400, body: { error: 'Order reference and verification token required.' } };
  }

  const orderRow = await dbAdapter.first(
    'SELECT * FROM pos_orders WHERE id = ? AND store = ? AND lower(tableName) = lower(?)',
    [cleanOrderId, tokenRow.store, tokenRow.table_name]
  );
  if (!orderRow) {
    return { status: 404, body: { error: 'Order not found for this table.' } };
  }

  const providedHash = await sha256HexWeb(cleanViewTok);
  if (!orderRow.qrViewTokenHash || !timingSafeHexEqual(orderRow.qrViewTokenHash, providedHash)) {
    const snoopRate = await checkApiRateLimit({
      dbAdapter,
      ip: cleanIp,
      bucket: `qr_snoop:${cleanOrderId.slice(0, 48)}`,
      maxRequests: 5,
      windowMs: 300000
    });
    await appendSecurityAudit({
      dbAdapter,
      action: 'QR_ORDER_SNOOP_DENIED',
      resourceType: 'pos_orders',
      resourceId: orderRow.id,
      result: 'DENY',
      details: { store: tokenRow.store, tableName: tokenRow.table_name },
      ip: cleanIp
    });
    if (!snoopRate.allowed) {
      return { status: 429, body: { error: 'Too many unauthorized order access attempts.' } };
    }
    return { status: 403, body: { error: 'Unauthorized order status token.' } };
  }

  const [items, kitchenRow] = await Promise.all([
    dbAdapter.all('SELECT * FROM pos_order_items WHERE orderId = ?', [orderRow.id]),
    dbAdapter.first('SELECT kotNumber, status FROM pos_kitchen_orders WHERE orderId = ? ORDER BY rowid DESC LIMIT 1', [orderRow.id])
  ]);

  return {
    status: 200,
    body: {
      order: buildPublicQrOrderStatus(orderRow, items || [], kitchenRow)
    }
  };
}
