import {
  dbAll,
  dbBatch,
  dbFirst,
  dbRun,
  finalizeParsedImportCandidates,
  getIstDateTime,
  parseCsvOrTextMenu,
  parseMenuPriceValue,
  resolveMenuItemImage,
  safeJsonParse
} from './cfHelpers.js';
import {
  processDueReservationAlertsD1,
  syncTableStatusAfterFreeD1
} from './cfHelpers.js';
import { ensureAndListQrTokens, invalidateQrCatalogCache, rotateTableQrToken } from './qrService.js';
import { getPosLivePulse } from './livePulseService.js';
import { updateKitchenOrderItemStatus } from './kitchenService.js';
import {
  hasReservationConflict,
  maskReservationPhone,
  sanitizeReservationRow,
  validateTableReservationInput
} from './security/reservationValidator.js';
import {
  filterCustomersForUser,
  filterRowsByUserBranch,
  verifyImageMagicBytes
} from './security/containment.js';
import {
  normalizeIdKey,
  validateOrderRefund,
  validatePosOrderFinancials,
  validateSalesReturn,
  validateTableFinalizePayment
} from './security/financeValidator.js';
import { PERMISSIONS, authorize, hasPermission } from './security/rbac.js';
import {
  appendSecurityAudit,
  checkIdempotencyRecord,
  extractIdempotencyKey,
  saveIdempotencyRecord
} from './security/sessionEngine.js';

async function syncOrderItemsToProductSalesD1(db, store, dateStr, items = []) {
  if (!items.length) return;
  const products = await dbAll(db, 'SELECT id, name, category, image FROM pos_products');
  const existingSales = await dbAll(db, 'SELECT id, itemName FROM product_sales WHERE store = ? AND date = ?', [store, dateStr]);

  const byId = new Map();
  const byName = new Map();
  for (const p of products) {
    if (p.id) byId.set(p.id, p);
    if (p.name) byName.set(String(p.name), p);
  }
  const salesByItem = new Map(existingSales.map((s) => [s.itemName, s.id]));

  const stmts = [];
  items.forEach((item, idx) => {
    const pQty = parseInt(item.quantity || 1, 10) || 1;
    const pPrice = parseFloat(item.price || 0) || 0;
    const pRev = pQty * pPrice;
    const pName = item.productName || 'Item';
    const pId = item.productId || '';
    const prod = byId.get(pId) || byName.get(pName);
    const existingId = salesByItem.get(pName);

    if (existingId) {
      stmts.push({
        sql: 'UPDATE product_sales SET qty = qty + ?, revenue = revenue + ? WHERE id = ?',
        params: [pQty, pRev, existingId]
      });
    } else {
      const newPsId = `ps-${store}-${dateStr}-${Date.now()}-${idx}`;
      salesByItem.set(pName, newPsId);
      stmts.push({
        sql: 'INSERT INTO product_sales (id, store, date, recipeId, itemName, category, qty, revenue, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [newPsId, store, dateStr, pId || 'rec-pos', pName, (prod && prod.category) || 'General', pQty, pRev, (prod && prod.image) || '🍽️']
      });
    }
  });

  if (stmts.length) await dbBatch(db, stmts);
}

async function processPosOrderInventoryConsumptionD1(db, orderId, storeId) {
  try {
    const order = await dbFirst(db, 'SELECT * FROM pos_orders WHERE id = ?', [orderId]);
    if (!order) return;

    const existingSync = await dbFirst(db, 'SELECT COUNT(*) as cnt FROM inventory_consumption WHERE orderId = ?', [orderId]);
    if (existingSync && existingSync.cnt > 0) {
      await dbRun(db, "UPDATE pos_orders SET inventorySyncStatus = 'Synced' WHERE id = ?", [orderId]);
      return;
    }

    const [orderItems, allProducts, allRecipes, storeInv] = await Promise.all([
      dbAll(db, 'SELECT * FROM pos_order_items WHERE orderId = ?', [orderId]),
      dbAll(db, 'SELECT id, recipeId FROM pos_products'),
      dbAll(db, 'SELECT * FROM recipes'),
      dbAll(db, 'SELECT * FROM inventory WHERE store = ?', [storeId])
    ]);

    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const recipeMap = new Map(allRecipes.map((r) => [r.id, r]));
    const invByLabel = new Map(storeInv.map((inv) => [String(inv.label || ''), inv]));

    let allDeducted = true;
    let missingRecipes = 0;
    const nowIso = new Date().toISOString();
    const stmts = [];

    for (const item of orderItems) {
      const product = productMap.get(item.productId);
      if (!product || !product.recipeId) {
        missingRecipes++;
        continue;
      }
      const recipe = recipeMap.get(product.recipeId);
      if (!recipe) {
        missingRecipes++;
        continue;
      }

      const ingredients = safeJsonParse(recipe.ingredients, []);
      const quantitySold = Number(item.quantity || 1);

      for (const ing of ingredients) {
        const reqQty = Number(ing.qty || 0) * quantitySold;
        const invItem = invByLabel.get(String(ing.name || ''));
        if (invItem) {
          invItem.stock = Number(invItem.stock || 0) - reqQty;
          const consumptionId = `cons-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const newStatus = invItem.stock <= (invItem.reorder || 0) ? 'LOW STOCK' : invItem.status;

          stmts.push({
            sql: 'UPDATE inventory SET stock = ?, status = ? WHERE id = ?',
            params: [invItem.stock, newStatus, invItem.id]
          });
          stmts.push({
            sql: `INSERT INTO inventory_consumption (
              id, orderId, storeId, menuItemId, recipeId, recipeVersion, soldQuantity,
              ingredientId, recipeQuantity, actualConsumptionQuantity, unit, timestamp, source, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [
              consumptionId,
              orderId,
              storeId,
              product.id,
              recipe.id,
              recipe.version || 1,
              quantitySold,
              invItem.id,
              reqQty,
              reqQty,
              invItem.unit,
              nowIso,
              'POS',
              'Completed'
            ]
          });
          stmts.push({
            sql: 'INSERT INTO inventory_ledger (id, itemId, storeId, transactionType, qty, unit, reason, timestamp, referenceId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            params: [
              `ledg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              invItem.id,
              storeId,
              'POS Consumption',
              -reqQty,
              invItem.unit,
              `POS Order ${orderId}`,
              nowIso,
              consumptionId
            ]
          });
        } else {
          allDeducted = false;
        }
      }
    }

    const syncStatus = missingRecipes > 0 ? 'Partial/Missing Recipe' : allDeducted ? 'Synced' : 'Failed';
    stmts.push({ sql: 'UPDATE pos_orders SET inventorySyncStatus = ? WHERE id = ?', params: [syncStatus, orderId] });
    await dbBatch(db, stmts);
  } catch (err) {
    console.error('POS inventory consumption D1 error:', err);
    await dbRun(db, "UPDATE pos_orders SET inventorySyncStatus = 'Failed' WHERE id = ?", [orderId]).catch(() => {});
  }
}

export async function handlePosRoutes({ db, dbAdapter, method, pathname, query, body, file, user, headers, clientIp = 'unknown', sendJson }) {
  const requirePerm = (perm, requestedStore = null) => authorize(user, perm, { requestedStore });
  const reqHeaderStore = (headers && (headers['x-store-name'] || headers['X-Store-Name'])) || null;

  // === PRODUCTS ===
  if (pathname === '/api/pos/products' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.MENU_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const products = await dbAll(db, 'SELECT * FROM pos_products');
    return sendJson(200, products.map((p) => ({ ...p, ingredients: safeJsonParse(p.ingredients, []) })));
  }

  if (pathname === '/api/pos/products' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.MENU_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { name, category, price, isVeg = 1, stock = 100, image = null, cost = null } = body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanCategory = typeof category === 'string' ? category.trim() : '';
    const numericPrice = parseFloat(price);
    if (!cleanName || !cleanCategory || Number.isNaN(numericPrice) || numericPrice < 0) {
      return sendJson(400, { error: 'Valid item name, segment/category, and non-negative price are required.' });
    }

    const resolvedImage = resolveMenuItemImage(cleanName, cleanCategory, image);
    const estimatedCost = cost !== null && cost !== undefined && cost !== '' && !Number.isNaN(parseFloat(cost))
      ? Math.max(0, parseFloat(cost))
      : Math.round(numericPrice * 0.3 * 100) / 100;
    const ingredientsArr = [{ name: 'Ingredients', qty: 1, unit: 'portion', cost: estimatedCost }];
    const id = 'cw-custom-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    const vegFlag = isVeg === 0 || isVeg === '0' || isVeg === false ? 0 : 1;
    const stockVal = !Number.isNaN(parseInt(stock, 10)) ? Math.max(1, parseInt(stock, 10)) : 100;

    await dbBatch(db, [
      {
        sql: 'INSERT INTO pos_products (id, name, category, price, image, isVeg, isPopular, isFavorite, stock, ingredients, recipeId) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, NULL)',
        params: [id, cleanName, cleanCategory, numericPrice, resolvedImage, vegFlag, stockVal, JSON.stringify(ingredientsArr)]
      },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          new Date().toISOString(),
          'CREATE_MENU_ITEM',
          (user && user.id) || 'owner',
          (user && user.name) || 'Owner',
          JSON.stringify({ id, name: cleanName, category: cleanCategory, price: numericPrice }),
          'ADIT CAMPUS'
        ]
      }
    ]);
    invalidateQrCatalogCache(db);

    return sendJson(200, {
      success: true,
      product: {
        id,
        name: cleanName,
        category: cleanCategory,
        price: numericPrice,
        image: resolvedImage,
        isVeg: vegFlag,
        isPopular: 0,
        isFavorite: 0,
        stock: stockVal,
        ingredients: ingredientsArr,
        recipeId: null
      }
    });
  }

  if (pathname === '/api/pos/products/upload-image' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.MENU_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!file || !file.buffer) {
      return sendJson(400, { error: 'Please select an image file (.jpg, .png, .webp).' });
    }
    if (file.buffer.length > 2 * 1024 * 1024) {
      return sendJson(400, { error: 'Please select an image smaller than 2 MB on serverless hosting.' });
    }
    const detectedMime = verifyImageMagicBytes(file.buffer);
    if (!detectedMime) {
      return sendJson(400, { error: 'Invalid image binary signature. Only valid JPEG, PNG, or WebP files are allowed.' });
    }
    return sendJson(200, { success: true, imageUrl: `data:${detectedMime};base64,${file.buffer.toString('base64')}` });
  }

  if (pathname === '/api/pos/products/parse-import' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.MENU_IMPORT);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!file || !file.buffer) {
      return sendJson(400, { error: 'Please choose a CSV/text or Excel menu file to upload.' });
    }
    const originalName = String(file.originalname || 'menu-upload');
    const lowerName = originalName.toLowerCase();
    const existingProducts = await dbAll(db, 'SELECT id, name, category, price, isVeg FROM pos_products');
    const knownSegments = Array.from(
      new Set([
        'Noodles', 'Rice', 'Chinese Starters', 'French Fries', 'Momos',
        'Cold Drinks', 'Chai Coffee', 'Breakfast', 'Pizza', 'Burger',
        'Sandwich', 'Garlic Bread', 'Gujarati Thali',
        ...existingProducts.map((p) => String(p.category || '').trim()).filter(Boolean)
      ])
    );

    if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt') || String(file.mimetype || '').includes('csv') || String(file.mimetype || '').includes('text')) {
      const extracted = parseCsvOrTextMenu(file.buffer.toString('utf8'), knownSegments);
      const candidates = finalizeParsedImportCandidates(extracted, existingProducts);
      if (!candidates.length) {
        return sendJson(400, { error: 'Could not detect valid menu items with prices in this CSV/text file.' });
      }
      return sendJson(200, { success: true, fileName: originalName, fileType: 'excel', detectedCount: candidates.length, items: candidates });
    }
    return sendJson(400, { error: 'On Workers runtime, please upload a CSV (.csv) menu file with item name and price columns.' });
  }

  if (pathname === '/api/pos/products/bulk-import' && method === 'POST') {
    const auth = requirePerm(PERMISSIONS.MENU_IMPORT);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const rawItems = Array.isArray(body && body.items) ? body.items : [];
    const updateExisting = Boolean(body && body.updateExisting);
    if (!rawItems.length) return sendJson(400, { error: 'No menu items provided to confirm.' });

    const existingRows = await dbAll(db, 'SELECT * FROM pos_products');
    const existingByName = new Map(existingRows.filter((r) => r.name).map((r) => [String(r.name).trim().toLowerCase(), r]));
    const stmts = [];
    const savedProducts = [];
    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    rawItems.forEach((item, idx) => {
      const cleanName = typeof item.name === 'string' ? item.name.trim() : '';
      const cleanCat = typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'General';
      const numericPrice = parseMenuPriceValue(item.price);
      if (!cleanName || numericPrice === null) {
        skippedCount++;
        return;
      }
      const vegFlag = item.isVeg === 0 || item.isVeg === '0' || item.isVeg === false ? 0 : 1;
      const estCost = Math.round(numericPrice * 0.3 * 100) / 100;
      const ingredientsArr = [{ name: 'Ingredients', qty: 1, unit: 'portion', cost: estCost }];
      const ingredientsJson = JSON.stringify(ingredientsArr);
      const existing = existingByName.get(cleanName.toLowerCase());

      if (existing) {
        if (updateExisting) {
          stmts.push({
            sql: 'UPDATE pos_products SET name = ?, category = ?, price = ?, isVeg = ?, ingredients = ? WHERE id = ?',
            params: [cleanName, cleanCat, numericPrice, vegFlag, ingredientsJson, existing.id]
          });
          updatedCount++;
          savedProducts.push({ ...existing, name: cleanName, category: cleanCat, price: numericPrice, isVeg: vegFlag, ingredients: ingredientsArr });
        } else {
          skippedCount++;
        }
        return;
      }

      const resolvedImage = resolveMenuItemImage(cleanName, cleanCat, item.image);
      const newId = `cw-import-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`;
      stmts.push({
        sql: 'INSERT INTO pos_products (id, name, category, price, image, isVeg, isPopular, isFavorite, stock, ingredients, recipeId) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, NULL)',
        params: [newId, cleanName, cleanCat, numericPrice, resolvedImage, vegFlag, 100, ingredientsJson]
      });
      addedCount++;
      const created = {
        id: newId, name: cleanName, category: cleanCat, price: numericPrice, image: resolvedImage,
        isVeg: vegFlag, isPopular: 0, isFavorite: 0, stock: 100, ingredients: ingredientsArr, recipeId: null
      };
      existingByName.set(cleanName.toLowerCase(), created);
      savedProducts.push(created);
    });

    stmts.push({
      sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        new Date().toISOString(),
        'BULK_IMPORT_MENU_ITEMS',
        (user && user.id) || 'owner',
        (user && user.name) || 'Owner',
        JSON.stringify({ addedCount, updatedCount, skippedCount, totalSubmitted: rawItems.length }),
        'ADIT CAMPUS'
      ]
    });

    for (let i = 0; i < stmts.length; i += 40) {
      await dbBatch(db, stmts.slice(i, i + 40));
    }
    return sendJson(200, { success: true, addedCount, updatedCount, skippedCount, products: savedProducts });
  }

  let match = pathname.match(/^\/api\/pos\/products\/([^/]+)$/);
  if (match && (method === 'PUT' || method === 'DELETE')) {
    const auth = requirePerm(PERMISSIONS.MENU_WRITE);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const id = decodeURIComponent(match[1]);
    const existing = await dbFirst(db, 'SELECT * FROM pos_products WHERE id = ?', [id]);
    if (!existing) return sendJson(404, { error: 'Menu item not found' });

    if (method === 'PUT') {
      const { name, category, price, isVeg, cost, image } = body || {};
      const nextName = typeof name === 'string' && name.trim() ? name.trim() : existing.name;
      const nextCategory = typeof category === 'string' && category.trim() ? category.trim() : existing.category;
      const nextPrice = price !== undefined ? parseFloat(price) : existing.price;
      if (Number.isNaN(nextPrice) || nextPrice < 0) {
        return sendJson(400, { error: 'Price must be a valid non-negative number.' });
      }
      const nextVeg = isVeg === 0 || isVeg === '0' || isVeg === false ? 0 : isVeg === 1 || isVeg === '1' || isVeg === true ? 1 : existing.isVeg ?? 1;
      const nextImage = image !== undefined ? resolveMenuItemImage(nextName, nextCategory, image) : existing.image || resolveMenuItemImage(nextName, nextCategory, '');
      let parsedIngredients = safeJsonParse(existing.ingredients, []);
      if (cost !== undefined && cost !== null && cost !== '' && !Number.isNaN(parseFloat(cost))) {
        parsedIngredients = [{ name: 'Ingredients', qty: 1, unit: 'portion', cost: Math.max(0, parseFloat(cost)) }];
      }

      await dbBatch(db, [
        {
          sql: 'UPDATE pos_products SET name = ?, category = ?, price = ?, isVeg = ?, ingredients = ?, image = ? WHERE id = ?',
          params: [nextName, nextCategory, nextPrice, nextVeg, JSON.stringify(parsedIngredients), nextImage, id]
        },
        {
          sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [
            `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            new Date().toISOString(),
            'UPDATE_MENU_ITEM',
            (user && user.id) || 'owner',
            (user && user.name) || 'Owner',
            JSON.stringify({ id, name: nextName, category: nextCategory, prevPrice: existing.price, newPrice: nextPrice }),
            'ADIT CAMPUS'
          ]
        }
      ]);
      invalidateQrCatalogCache(db);

      return sendJson(200, {
        success: true,
        product: { ...existing, name: nextName, category: nextCategory, price: nextPrice, isVeg: nextVeg, image: nextImage, ingredients: parsedIngredients }
      });
    }

    await dbBatch(db, [
      { sql: 'DELETE FROM pos_products WHERE id = ?', params: [id] },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          new Date().toISOString(),
          'DELETE_MENU_ITEM',
          (user && user.id) || 'owner',
          (user && user.name) || 'Owner',
          JSON.stringify({ id, name: existing.name, category: existing.category, price: existing.price }),
          'ADIT CAMPUS'
        ]
      }
    ]);
    invalidateQrCatalogCache(db);
    return sendJson(200, { success: true, id });
  }

  // === MODIFIERS & CUSTOMERS ===
  if (pathname === '/api/pos/modifiers' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.MENU_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    return sendJson(200, await dbAll(db, 'SELECT * FROM pos_modifiers'));
  }

  if (pathname === '/api/pos/customers' && method === 'GET') {
    const requestedStore = (query && query.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.CUSTOMER_READ, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const rows = (await dbAll(db, 'SELECT * FROM pos_customers')).map((c) => ({ ...c, store: c.store || 'ADIT CAMPUS' }));
    const scoped = filterRowsByUserBranch(rows, user, 'store');
    const canViewFullPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
    return sendJson(200, filterCustomersForUser(scoped, canViewFullPii));
  }

  if (pathname === '/api/pos/customers' && method === 'POST') {
    const requestedStore = (body && body.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.CUSTOMER_WRITE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const { name, phone } = body || {};
    if (!name || !phone) return sendJson(400, { error: 'Name and phone are required' });
    const targetStore = auth.store === 'All' ? (requestedStore || 'ADIT CAMPUS') : auth.store;
    const id = `cust-${crypto.randomUUID()}`;
    await dbRun(db, 'INSERT INTO pos_customers (id, name, phone, loyaltyPoints, store) VALUES (?, ?, ?, 0, ?)', [id, String(name).trim(), String(phone).trim(), targetStore]);
    return sendJson(200, { id, name: String(name).trim(), phone: String(phone).trim(), loyaltyPoints: 0, store: targetStore });
  }

  match = pathname.match(/^\/api\/pos\/customers\/([^/]+)\/guest-profile$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const existingCust = await dbFirst(db, 'SELECT id, store FROM pos_customers WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.CUSTOMER_PII_FULL, (existingCust && (existingCust.store || 'ADIT CAMPUS')) || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!existingCust) return sendJson(404, { error: 'Customer not found.' });
    const { email, dob, anniversary, preferences, specialRequirements, notes } = body || {};
    await dbRun(
      db,
      'UPDATE pos_customers SET email = ?, dob = ?, anniversary = ?, preferences = ?, specialRequirements = ?, notes = ? WHERE id = ?',
      [
        email || null,
        dob || null,
        anniversary || null,
        preferences ? (typeof preferences === 'string' ? preferences : JSON.stringify(preferences)) : null,
        specialRequirements ? (typeof specialRequirements === 'string' ? specialRequirements : JSON.stringify(specialRequirements)) : null,
        notes || null,
        id
      ]
    );
    await appendSecurityAudit({
      dbAdapter,
      action: 'GUEST_PROFILE_UPDATED',
      user,
      resourceType: 'pos_customers',
      resourceId: id,
      result: 'SUCCESS',
      ip: clientIp
    });
    return sendJson(200, { success: true });
  }

  // === TABLES ===
  if (pathname === '/api/pos/tables' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TABLE_READ, (query && query.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? ((query && query.store) || 'ADIT CAMPUS') : auth.store;
    return sendJson(200, await dbAll(db, 'SELECT * FROM pos_tables WHERE store = ?', [store]));
  }

  if (pathname === '/api/pos/tables/merge' && method === 'PUT') {
    const { table1, table2, store: bodyStore } = body || {};
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, bodyStore || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? (bodyStore || 'ADIT CAMPUS') : auth.store;
    await dbBatch(db, [
      { sql: "UPDATE pos_tables SET status = 'Occupied' WHERE name = ? AND store = ?", params: [table1, store] },
      { sql: "UPDATE pos_tables SET status = 'Occupied' WHERE name = ? AND store = ?", params: [table2, store] },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `audit-${Date.now()}`,
          new Date().toISOString(),
          'MERGE_TABLES',
          user.id,
          user.name,
          `Merged ${table1} and ${table2}`,
          store
        ]
      }
    ]);
    return sendJson(200, { success: true, message: `Tables ${table1} and ${table2} merged` });
  }

  // === TABLE RESERVATIONS (15-Minute Prior Alert + Branch-Scoped PII Control) ===
  if (pathname === '/api/pos/tables/reservations' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.TABLE_READ, (query && query.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const canViewFullPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
    const dueAlerts = await processDueReservationAlertsD1(db, auth.store);
    const storeFilter = auth.store === 'All' ? ((query && query.store) || null) : auth.store;
    const rows = storeFilter && storeFilter !== 'All'
      ? await dbAll(db, 'SELECT * FROM table_reservations WHERE store = ? ORDER BY reservationTime ASC', [storeFilter]).catch(() => [])
      : await dbAll(db, 'SELECT * FROM table_reservations ORDER BY reservationTime ASC').catch(() => []);
    const sanitized = rows.map((r) => sanitizeReservationRow(r, canViewFullPii)).filter(Boolean);
    return sendJson(200, { reservations: sanitized, dueAlerts, serverTime: new Date().toISOString() });
  }

  if (pathname === '/api/pos/tables/reservations' && method === 'POST') {
    const requestedStore = (body && body.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? (requestedStore || 'ADIT CAMPUS') : auth.store;

    const branchTables = await dbAll(db, 'SELECT id, name, status FROM pos_tables WHERE store = ?', [store]);
    const validTableNames = branchTables.map((t) => t.name);
    const val = validateTableReservationInput({ body: body || {}, validTableNames });
    if (!val.ok) return sendJson(val.status || 400, { error: val.error });

    const { tableName, customerName, customerPhone, reservationTime, reservationMs, partySize, notes } = val.data;
    const existingResvs = await dbAll(
      db,
      "SELECT id, tableName, reservationTime, status FROM table_reservations WHERE store = ? AND status = 'Confirmed'",
      [store]
    ).catch(() => []);
    const conflict = hasReservationConflict({ existingReservations: existingResvs, tableName, reservationMs });
    if (conflict) {
      return sendJson(409, {
        error: `Table ${tableName} already has a confirmed reservation near that time.`
      });
    }

    const matchedTable = branchTables.find((t) => String(t.name || '').toLowerCase() === tableName.toLowerCase());
    const nowIso = new Date().toISOString();
    const resvId = `resv-${crypto.randomUUID()}`;

    await dbRun(
      db,
      `INSERT INTO table_reservations (
        id, tableId, tableName, store, customerName, customerPhone, reservationTime, partySize, notes, status, alert15Sent, createdBy, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Confirmed', 0, ?, ?, ?)`,
      [
        resvId,
        matchedTable ? matchedTable.id : null,
        tableName,
        store,
        customerName,
        customerPhone,
        reservationTime,
        partySize,
        notes,
        user.id,
        nowIso,
        nowIso
      ]
    );

    if (matchedTable && String(matchedTable.status || 'Available') === 'Available') {
      await dbRun(db, "UPDATE pos_tables SET status = 'Reserved' WHERE lower(name) = lower(?) AND store = ? AND status = 'Available'", [tableName, store]);
    }

    await appendSecurityAudit({
      dbAdapter,
      userId: user.id,
      role: auth.roleKey,
      branch: store,
      action: 'TABLE_RESERVATION_CREATE',
      resourceType: 'table_reservation',
      resourceId: resvId,
      result: 'ALLOW',
      details: { tableName, reservationTime, partySize },
      ip: clientIp
    });

    const dueAlerts = await processDueReservationAlertsD1(db, store);
    const saved = await dbFirst(db, 'SELECT * FROM table_reservations WHERE id = ?', [resvId]);
    const canViewFullPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
    return sendJson(201, {
      success: true,
      reservation: sanitizeReservationRow(saved, canViewFullPii),
      dueAlerts
    });
  }

  match = pathname.match(/^\/api\/pos\/tables\/reservations\/([^/]+)$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const existing = await dbFirst(db, 'SELECT * FROM table_reservations WHERE id = ?', [id]).catch(() => null);
    if (!existing) return sendJson(404, { error: 'Reservation not found.' });
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, existing.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });

    const store = existing.store;
    const requestedStatus = body && body.status ? String(body.status).trim() : existing.status;
    if (!['Confirmed', 'Seated', 'Cancelled', 'No-Show', 'Completed'].includes(requestedStatus)) {
      return sendJson(400, { error: 'Invalid reservation status.' });
    }

    let nextTableName = existing.tableName;
    let nextCustomerName = existing.customerName;
    let nextCustomerPhone = existing.customerPhone;
    let nextTime = existing.reservationTime;
    let nextPartySize = Number(existing.partySize || 2);
    let nextNotes = existing.notes || '';
    let nextAlertSent = Number(existing.alert15Sent || 0);
    let nextAlertSentAt = existing.alert15SentAt || null;

    if (body && (body.tableName || body.customerName || body.customerPhone || body.reservationTime || body.partySize !== undefined || body.notes !== undefined)) {
      const branchTables = await dbAll(db, 'SELECT name FROM pos_tables WHERE store = ?', [store]);
      const val = validateTableReservationInput({
        body: {
          tableName: body.tableName !== undefined ? body.tableName : existing.tableName,
          customerName: body.customerName !== undefined ? body.customerName : existing.customerName,
          customerPhone: body.customerPhone !== undefined ? body.customerPhone : existing.customerPhone,
          reservationTime: body.reservationTime !== undefined ? body.reservationTime : existing.reservationTime,
          partySize: body.partySize !== undefined ? body.partySize : existing.partySize,
          notes: body.notes !== undefined ? body.notes : existing.notes
        },
        validTableNames: branchTables.map((t) => t.name),
        allowPastEdit: requestedStatus !== 'Confirmed' || body.reservationTime === undefined
      });
      if (!val.ok) return sendJson(val.status || 400, { error: val.error });
      if (requestedStatus === 'Confirmed') {
        const existingResvs = await dbAll(
          db,
          "SELECT id, tableName, reservationTime, status FROM table_reservations WHERE store = ? AND status = 'Confirmed'",
          [store]
        ).catch(() => []);
        const conflict = hasReservationConflict({
          existingReservations: existingResvs,
          tableName: val.data.tableName,
          reservationMs: val.data.reservationMs,
          excludeReservationId: id
        });
        if (conflict) {
          return sendJson(409, { error: `Table ${val.data.tableName} already has a confirmed reservation near that time.` });
        }
      }
      if (val.data.reservationTime !== existing.reservationTime && val.data.reservationMs - Date.now() > 15 * 60 * 1000) {
        nextAlertSent = 0;
        nextAlertSentAt = null;
      }
      nextTableName = val.data.tableName;
      nextCustomerName = val.data.customerName;
      nextCustomerPhone = val.data.customerPhone;
      nextTime = val.data.reservationTime;
      nextPartySize = val.data.partySize;
      nextNotes = val.data.notes;
    }

    const nowIso = new Date().toISOString();
    await dbRun(
      db,
      `UPDATE table_reservations
       SET tableName = ?, customerName = ?, customerPhone = ?, reservationTime = ?, partySize = ?, notes = ?, status = ?, alert15Sent = ?, alert15SentAt = ?, updatedAt = ?
       WHERE id = ?`,
      [nextTableName, nextCustomerName, nextCustomerPhone, nextTime, nextPartySize, nextNotes, requestedStatus, nextAlertSent, nextAlertSentAt, nowIso, id]
    );

    if (requestedStatus === 'Seated') {
      await dbRun(db, "UPDATE pos_tables SET status = 'Occupied' WHERE lower(name) = lower(?) AND store = ?", [nextTableName, store]);
    } else if (requestedStatus === 'Cancelled' || requestedStatus === 'No-Show' || requestedStatus === 'Completed') {
      await syncTableStatusAfterFreeD1(db, existing.tableName, store);
    } else if (requestedStatus === 'Confirmed') {
      if (existing.tableName.toLowerCase() !== nextTableName.toLowerCase()) {
        await syncTableStatusAfterFreeD1(db, existing.tableName, store);
      }
      await dbRun(db, "UPDATE pos_tables SET status = 'Reserved' WHERE lower(name) = lower(?) AND store = ? AND status = 'Available'", [nextTableName, store]);
    }

    await appendSecurityAudit({
      dbAdapter,
      userId: user.id,
      role: auth.roleKey,
      branch: store,
      action: 'TABLE_RESERVATION_UPDATE',
      resourceType: 'table_reservation',
      resourceId: id,
      result: 'ALLOW',
      details: { tableName: nextTableName, status: requestedStatus, reservationTime: nextTime },
      ip: clientIp
    });

    const updated = await dbFirst(db, 'SELECT * FROM table_reservations WHERE id = ?', [id]);
    const canViewFullPii = hasPermission(user, PERMISSIONS.CUSTOMER_PII_FULL);
    return sendJson(200, { success: true, reservation: sanitizeReservationRow(updated, canViewFullPii) });
  }

  if (match && method === 'DELETE') {
    const id = decodeURIComponent(match[1]);
    const existing = await dbFirst(db, 'SELECT * FROM table_reservations WHERE id = ?', [id]).catch(() => null);
    if (!existing) return sendJson(404, { error: 'Reservation not found.' });
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, existing.store);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });

    await dbRun(db, 'DELETE FROM table_reservations WHERE id = ?', [id]);
    await syncTableStatusAfterFreeD1(db, existing.tableName, existing.store);
    await appendSecurityAudit({
      dbAdapter,
      userId: user.id,
      role: auth.roleKey,
      branch: existing.store,
      action: 'TABLE_RESERVATION_DELETE',
      resourceType: 'table_reservation',
      resourceId: id,
      result: 'ALLOW',
      details: { tableName: existing.tableName, reservationTime: existing.reservationTime },
      ip: clientIp
    });
    return sendJson(200, { success: true });
  }

  // === PER-TABLE QR MENU TOKENS ===
  if (pathname === '/api/pos/tables/qr-tokens' && method === 'GET') {
    const requestedStore = (query && query.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.TABLE_READ, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (requestedStore && requestedStore !== 'All' ? requestedStore : 'ADIT CAMPUS') : auth.store;
    const tokens = await ensureAndListQrTokens({ dbAdapter, store: targetStore });
    return sendJson(200, { store: targetStore, tokens });
  }

  if (pathname === '/api/pos/tables/qr-rotate' && method === 'POST') {
    const requestedStore = (body && body.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (requestedStore && requestedStore !== 'All' ? requestedStore : 'ADIT CAMPUS') : auth.store;
    const rotRes = await rotateTableQrToken({
      dbAdapter,
      store: targetStore,
      tableName: body && body.tableName,
      all: Boolean(body && body.all),
      actor: user,
      ip: clientIp
    });
    return sendJson(rotRes.status, rotRes.body);
  }

  if (pathname === '/api/pos/tables/finalize' && method === 'POST') {
    const { tableName = null, orderIds = [], paymentMethod = 'Cash', splitCashAmount = 0, splitUpiAmount = 0 } = body || {};
    const requestedStore = (body && body.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.ORDER_FINALIZE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? (requestedStore || 'ADIT CAMPUS') : auth.store;

    const idemKey = extractIdempotencyKey(headers);
    if (idemKey === '') return sendJson(400, { error: 'Invalid Idempotency-Key header format.' });
    if (idemKey) {
      const idem = await checkIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/tables/finalize',
        userId: user.id,
        payloadObj: body
      });
      if (idem.conflict) return sendJson(idem.status, { error: idem.error });
      if (idem.hit) return sendJson(idem.status, idem.body);
    }

    let activeOrders = [];
    if (Array.isArray(orderIds) && orderIds.length > 0) {
      const placeholders = orderIds.map(() => '?').join(',');
      activeOrders = await dbAll(
        db,
        `SELECT * FROM pos_orders WHERE id IN (${placeholders}) AND store = ? AND status = 'Active'`,
        [...orderIds, store]
      );
    } else if (tableName) {
      activeOrders = await dbAll(
        db,
        "SELECT * FROM pos_orders WHERE lower(tableName) = lower(?) AND store = ? AND status = 'Active'",
        [tableName, store]
      );
    }

    const splitCheck = validateTableFinalizePayment({
      activeOrders,
      paymentMethod,
      splitCashAmount,
      splitUpiAmount
    });
    if (!splitCheck.ok) return sendJson(splitCheck.status, { error: splitCheck.error });

    const settlementId = `settle-${crypto.randomUUID()}`;
    const totalGrand = splitCheck.totalGrand;
    const totalSplitCash = splitCheck.splitCashAmount;
    const totalSplitUpi = splitCheck.splitUpiAmount;
    let remainingCash = totalSplitCash;
    let remainingUpi = totalSplitUpi;
    const isSplit = paymentMethod === 'Split';
    const { dateStr: istDate } = getIstDateTime();

    const stmts = [];
    const itemsToSyncByOrder = [];

    for (let idx = 0; idx < activeOrders.length; idx++) {
      const ord = activeOrders[idx];
      const isLast = idx === activeOrders.length - 1;
      let ordCash = 0;
      let ordUpi = 0;
      if (isSplit) {
        if (isLast || totalGrand <= 0) {
          ordCash = Math.round(remainingCash * 100) / 100;
          ordUpi = Math.round(remainingUpi * 100) / 100;
        } else {
          const ratio = (parseFloat(ord.grandTotal) || 0) / totalGrand;
          ordCash = Math.round(totalSplitCash * ratio * 100) / 100;
          ordUpi = Math.round(totalSplitUpi * ratio * 100) / 100;
          remainingCash -= ordCash;
          remainingUpi -= ordUpi;
        }
      }

      const ordStore = ord.store || store;
      const ordDate = ord.date || istDate;
      stmts.push({
        sql: "UPDATE pos_orders SET status = 'Completed', paymentMethod = ?, paymentStatus = 'Verified', splitCashAmount = ?, splitUpiAmount = ?, settlementId = ? WHERE id = ?",
        params: [paymentMethod || 'Cash', ordCash, ordUpi, settlementId, ord.id]
      });
      stmts.push({
        sql: "INSERT OR IGNORE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'income', ?, ?, ?)",
        params: [`order-${ord.id}`, ordStore, ord.orderType || 'Dine In', parseFloat(ord.grandTotal) || 0, ordDate]
      });
      stmts.push({
        sql: "UPDATE pos_kitchen_orders SET status = 'Served' WHERE orderId = ? AND status = 'Pending'",
        params: [ord.id]
      });
      const ordItems = await dbAll(db, 'SELECT * FROM pos_order_items WHERE orderId = ?', [ord.id]);
      itemsToSyncByOrder.push({ ord, ordStore, ordDate, ordItems });
    }

    const resolvedTable = tableName || (activeOrders[0] && activeOrders[0].tableName) || null;
    stmts.push({
      sql: "INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, 'FINALIZE_TABLE_BILL', ?, ?, ?, ?)",
      params: [
        `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        new Date().toISOString(),
        (user && user.id) || 'system',
        (user && user.name) || 'POS System',
        JSON.stringify({ settlementId, tableName: resolvedTable, orderIds: activeOrders.map((o) => o.id), paymentMethod, totalGrand }),
        store
      ]
    });

    await dbBatch(db, stmts);
    if (resolvedTable) {
      await syncTableStatusAfterFreeD1(db, resolvedTable, store);
    }

    for (const entry of itemsToSyncByOrder) {
      await syncOrderItemsToProductSalesD1(db, entry.ordStore, entry.ordDate, entry.ordItems);
      await processPosOrderInventoryConsumptionD1(db, entry.ord.id, entry.ordStore);
    }

    let updatedOrders = [];
    if (activeOrders.length > 0) {
      const fIds = activeOrders.map((o) => o.id);
      const placeholders = fIds.map(() => '?').join(',');
      updatedOrders = await dbAll(db, `SELECT * FROM pos_orders WHERE id IN (${placeholders})`, fIds);
    }

    const finRespBody = {
      success: true,
      settlementId,
      finalizedOrderIds: activeOrders.map((o) => o.id),
      finalizedOrders: updatedOrders,
      tableName: resolvedTable
    };
    if (idemKey) {
      await saveIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/tables/finalize',
        userId: user.id,
        payloadObj: body,
        status: 200,
        body: finRespBody
      });
    }
    return sendJson(200, finRespBody);
  }

  if (pathname === '/api/pos/tables/release' && method === 'POST') {
    const { tableName, store: bodyStore } = body || {};
    const requestedStore = bodyStore || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.TABLE_MANAGE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? (requestedStore || 'ADIT CAMPUS') : auth.store;
    if (!tableName) return sendJson(400, { error: 'tableName is required' });
    const nextStatus = await syncTableStatusAfterFreeD1(db, tableName, store);
    return sendJson(200, { success: true, tableName, status: nextStatus });
  }

  // === KITCHEN ORDERS & PER-ITEM STATUS ===
  match = pathname.match(/^\/api\/pos\/kitchen\/items\/([^/]+)\/status$/);
  if (match && method === 'PUT') {
    const itemId = decodeURIComponent(match[1]);
    const resObj = await updateKitchenOrderItemStatus({
      dbAdapter,
      batchFn: (stmts) => dbBatch(db, stmts),
      cacheKey: db,
      itemId,
      status: body && body.status,
      user,
      requestedStore: (body && body.store) || reqHeaderStore || null
    });
    return sendJson(resObj.status, resObj.body);
  }

  if (pathname === '/api/pos/kitchen-orders' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.KDS_READ, (query && query.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const store = auth.store === 'All' ? ((query && query.store) || 'ADIT CAMPUS') : auth.store;
    const kots = await dbAll(db, 'SELECT * FROM pos_kitchen_orders WHERE store = ?', [store]);
    return sendJson(200, kots.map((k) => ({ ...k, items: safeJsonParse(k.items, []) })));
  }

  match = pathname.match(/^\/api\/pos\/kitchen-orders\/([^/]+)\/status$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const { status, store: bodyStore } = body || {};
    const kotRow = await dbFirst(db, 'SELECT orderId, store FROM pos_kitchen_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.KDS_UPDATE, (kotRow && kotRow.store) || bodyStore || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!kotRow) return sendJson(404, { error: 'Kitchen order not found' });
    const store = kotRow.store || (auth.store === 'All' ? 'ADIT CAMPUS' : auth.store);
    await dbRun(db, 'UPDATE pos_kitchen_orders SET status = ? WHERE id = ?', [status, id]);
    if (status === 'Served') {
      const order = await dbFirst(db, 'SELECT orderType, tableName FROM pos_orders WHERE id = ?', [kotRow.orderId]);
      if (order && order.orderType === 'Dine In' && order.tableName) {
        await syncTableStatusAfterFreeD1(db, order.tableName, store);
      }
    }
    return sendJson(200, { success: true, message: `KOT status updated to ${status}` });
  }

  // === ORDERS & VERIFICATION & DELIVERY & RETURNS ===
  if (pathname === '/api/pos/orders/pending-verification' && method === 'GET') {
    const auth = requirePerm(PERMISSIONS.PAYMENT_VERIFY_REJECT, (query && query.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const orders = auth.store === 'All'
      ? await dbAll(db, "SELECT * FROM pos_orders WHERE paymentStatus = 'Pending Verification'")
      : await dbAll(db, "SELECT * FROM pos_orders WHERE paymentStatus = 'Pending Verification' AND store = ?", [auth.store]);
    return sendJson(200, { success: true, orders });
  }

  if (pathname === '/api/pos/orders/clear' && method === 'POST') {
    const { store: bodyStore } = body || {};
    const auth = requirePerm(PERMISSIONS.ORDERS_CLEAR, bodyStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store;
    if (targetStore && targetStore !== 'All') {
      await dbBatch(db, [
        { sql: 'DELETE FROM pos_order_items WHERE orderId IN (SELECT id FROM pos_orders WHERE store = ?)', params: [targetStore] },
        { sql: 'DELETE FROM pos_orders WHERE store = ?', params: [targetStore] }
      ]);
    } else {
      await dbBatch(db, [
        { sql: 'DELETE FROM pos_order_items', params: [] },
        { sql: 'DELETE FROM pos_orders', params: [] }
      ]);
    }
    await appendSecurityAudit({ dbAdapter, action: 'POS_ORDERS_CLEARED', user, resourceType: 'pos_orders', result: 'SUCCESS', details: { store: targetStore }, ip: clientIp });
    return sendJson(200, { message: 'Live stream inventory cleared.' });
  }

  if (pathname === '/api/pos/orders' && method === 'POST') {
    const {
      id, customerId = null, customerName = 'Walk-in Guest', orderType = 'Takeaway', tableName = null, address = null,
      couponCode = null, paymentMethod, splitCashAmount, splitUpiAmount,
      items = [], customerPhone = null, utr = null, screenshot = null,
      bankName = null, upiId = null, notes = null, specialInstructions = null
    } = body || {};

    const requestedStore = (body && body.store) || reqHeaderStore || null;
    const auth = requirePerm(PERMISSIONS.ORDER_CREATE, requestedStore);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });

    const idemKey = extractIdempotencyKey(headers);
    if (idemKey === '') return sendJson(400, { error: 'Invalid Idempotency-Key header format.' });
    if (idemKey) {
      const idem = await checkIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/orders',
        userId: user.id,
        payloadObj: body
      });
      if (idem.conflict) return sendJson(idem.status, { error: idem.error });
      if (idem.hit) return sendJson(idem.status, idem.body);
    }

    const cleanCouponCode = typeof couponCode === 'string' ? couponCode.trim() : '';
    const [allProducts, allModifiers, couponRow] = await Promise.all([
      dbAll(db, 'SELECT id, name, price FROM pos_products'),
      dbAll(db, 'SELECT id, name, price FROM pos_modifiers'),
      cleanCouponCode ? dbFirst(db, 'SELECT * FROM pos_coupons WHERE lower(code) = lower(?)', [cleanCouponCode]) : Promise.resolve(null)
    ]);
    const catalogById = new Map(allProducts.map((p) => [String(p.id).trim(), p]));
    const modifierLookup = new Map();
    for (const m of allModifiers) {
      if (m.id) modifierLookup.set(normalizeIdKey(m.id), m);
      if (m.name) modifierLookup.set(normalizeIdKey(m.name), m);
    }

    const fin = validatePosOrderFinancials({
      body: body || {},
      user,
      catalogById,
      modifierLookup,
      couponRow
    });
    if (!fin.ok) return sendJson(fin.status || 400, { error: fin.error });

    const {
      verifiedItems,
      subtotal,
      cleanDiscount,
      cleanTax,
      cleanServiceCharge,
      grandTotal,
      effectivePaymentMethod,
      requestedStatus
    } = fin;

    const store = auth.store === 'All' ? (requestedStore || 'ADIT CAMPUS') : auth.store;
    const { dateStr, timeStr, isoNow } = getIstDateTime();
    const isUpiPayment = requestedStatus === 'Completed' && (effectivePaymentMethod === 'UPI' || effectivePaymentMethod === 'UPI / QR' || effectivePaymentMethod === 'Bank Transfer / UPI QR');
    const orderStatus = requestedStatus;
    const payStatus = requestedStatus === 'Completed' ? 'Verified' : 'Pending';
    const settlementId = (body && body.settlementId) || null;
    const tokenNumber = body && body.tokenNumber !== undefined ? parseInt(body.tokenNumber, 10) || 0 : 0;
    const orderId = String(id || '').trim() || `ord-${crypto.randomUUID()}`;

    const kotCountRow = await dbFirst(
      db,
      'SELECT COUNT(*) as count FROM pos_kitchen_orders WHERE store = ? AND orderId IN (SELECT id FROM pos_orders WHERE date = ? AND store = ?)',
      [store, dateStr, store]
    ).catch(() => null);
    const nextKotSeq = ((kotCountRow && kotCountRow.count) || 0) + 1;
    const kotNumber = `KOT-${String(nextKotSeq).padStart(2, '0')}`;
    const kotId = `kot-${crypto.randomUUID()}`;

    const stmts = [];
    if (customerId && customerId !== 'cust-1') {
      const custRow = await dbFirst(db, 'SELECT id, store FROM pos_customers WHERE id = ?', [customerId]).catch(() => null);
      if (custRow && (!custRow.store || auth.store === 'All' || custRow.store === store)) {
        const pointsEarned = Math.floor(grandTotal / 100);
        stmts.push({ sql: 'UPDATE pos_customers SET loyaltyPoints = COALESCE(loyaltyPoints, 0) + ? WHERE id = ?', params: [pointsEarned, customerId] });
      }
    }

    stmts.push({
      sql: `INSERT INTO pos_orders (
        id, date, time, customerId, customerName, orderType, tableName, address, subtotal, tax, discount, serviceCharge, grandTotal, paymentMethod, status, store,
        customerPhone, utr, screenshot, paymentStatus, bankName, upiId, adminNotes, splitCashAmount, splitUpiAmount, tokenNumber, settlementId
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        orderId, dateStr, timeStr, customerId, customerName, orderType, tableName, address,
        subtotal, cleanTax, cleanDiscount, cleanServiceCharge, grandTotal, effectivePaymentMethod, orderStatus, store,
        customerPhone || null, utr || null, screenshot || null, payStatus,
        bankName || null, upiId || null, notes || null, fin.splitCashAmount, fin.splitUpiAmount,
        tokenNumber, settlementId
      ]
    });

    if (orderStatus === 'Completed') {
      stmts.push({
        sql: "INSERT OR IGNORE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'income', ?, ?, ?)",
        params: [`order-${orderId}`, store, orderType || 'Dine In', grandTotal, dateStr]
      });
    }

    if (isUpiPayment) {
      stmts.push({
        sql: 'INSERT INTO notifications (id, title, message, timestamp, role, store) VALUES (?, ?, ?, ?, ?, ?)',
        params: [
          `notif-bt-${orderId}-${Date.now()}`,
          'New UPI / QR Verification Request',
          `Order ${orderId} is pending verification. UTR: ${utr || 'N/A'}. Amount: ₹${grandTotal.toFixed(2)}. Customer: ${customerName}`,
          isoNow,
          'owner',
          store
        ]
      });
    }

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
        JSON.stringify(verifiedItems.map((item, idx) => ({
          id: `${orderId}-item-${idx}`,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          modifiers: item.modifiers || [],
          instructions: item.instructions || '',
          kitchenStatus: 'Pending'
        })))
      ]
    });

    stmts.push({
      sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        `audit-${Date.now()}`,
        isoNow,
        'CREATE_ORDER',
        (user && user.id) || 'system',
        (user && user.name) || 'POS System',
        `Order ${orderId} created. Grand Total: ₹${grandTotal}`,
        store
      ]
    });

    if (orderType === 'Dine In' && tableName) {
      stmts.push({
        sql: "UPDATE pos_tables SET status = 'Occupied' WHERE lower(name) = lower(?) AND store = ?",
        params: [tableName, store]
      });
    }

    await dbBatch(db, stmts);

    if (orderStatus === 'Completed') {
      await syncOrderItemsToProductSalesD1(db, store, dateStr, verifiedItems);
      await processPosOrderInventoryConsumptionD1(db, orderId, store);
    }

    const orderResp = {
      success: true,
      message: 'Order created successfully',
      order: {
        id: orderId,
        date: dateStr,
        time: timeStr,
        subtotal,
        discount: cleanDiscount,
        tax: cleanTax,
        serviceCharge: cleanServiceCharge,
        grandTotal,
        kotNumber,
        store,
        status: orderStatus,
        items: verifiedItems.map((item, idx) => ({
          id: `${orderId}-item-${idx}`,
          orderId,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          price: item.price,
          modifiers: item.modifiers || [],
          instructions: item.instructions || '',
          kitchenStatus: 'Pending'
        }))
      }
    };
    if (idemKey) {
      await saveIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/orders',
        userId: user.id,
        payloadObj: body,
        status: 200,
        body: orderResp
      });
    }
    return sendJson(200, orderResp);
  }

  match = pathname.match(/^\/api\/pos\/orders\/([^/]+)$/);
  if (match && method === 'DELETE') {
    const id = decodeURIComponent(match[1]);
    const order = await dbFirst(db, 'SELECT * FROM pos_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.ORDER_VOID_DELETE, order ? order.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const stmts = [];

    if (order) {
      const todayStr = order.date || getIstDateTime().dateStr;
      const orderItems = await dbAll(db, 'SELECT * FROM pos_order_items WHERE orderId = ?', [id]);
      const deletedByName = (user && user.name) || 'Manager';
      const deletedById = (user && user.id) || 'admin';
      const auditDetails = {
        orderId: id,
        tokenNumber: order.tokenNumber || 0,
        grandTotal: order.grandTotal || 0,
        subtotal: order.subtotal || 0,
        paymentMethod: order.paymentMethod || 'Cash',
        splitCashAmount: order.splitCashAmount || 0,
        splitUpiAmount: order.splitUpiAmount || 0,
        date: todayStr,
        time: order.time || '',
        store: order.store || 'ADIT CAMPUS',
        orderType: order.orderType || 'Dine In',
        tableName: order.tableName || '',
        customerName: order.customerName || 'Walk-in Guest',
        deletedBy: deletedByName,
        items: orderItems.map((i) => ({
          productId: i.productId,
          productName: i.productName || i.name || 'Item',
          quantity: i.quantity || i.qty || 1,
          price: i.price || 0,
          modifiers: safeJsonParse(i.modifiers, [])
        }))
      };

      stmts.push({
        sql: "INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, 'ORDER_DELETED', ?, ?, ?, ?)",
        params: [`audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`, new Date().toISOString(), deletedById, deletedByName, JSON.stringify(auditDetails), order.store || 'ADIT CAMPUS']
      });
      stmts.push({ sql: "UPDATE pos_orders SET status = 'Deleted' WHERE id = ?", params: [id] });

      if (order.status !== 'Active') {
        for (const item of orderItems) {
          const safeName = (item.productName || 'item').replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
          const psId = `ps-${order.store || 'ADIT CAMPUS'}-${order.date}-${safeName}`;
          stmts.push({
            sql: 'UPDATE product_sales SET qty = MAX(0, qty - ?), revenue = MAX(0, revenue - ?) WHERE id = ?',
            params: [item.quantity || 1, (item.price || 0) * (item.quantity || 1), psId]
          });
        }
      }
    }

    stmts.push({ sql: 'DELETE FROM transactions WHERE id = ? OR id = ? OR id = ?', params: ['order-' + id, 'pos-' + id, id] });
    await dbBatch(db, stmts);

    if (order && order.tableName) {
      const ordStore = order.store || 'ADIT CAMPUS';
      const rem = await dbFirst(db, "SELECT COUNT(*) as cnt FROM pos_orders WHERE lower(tableName) = lower(?) AND store = ? AND status = 'Active'", [order.tableName, ordStore]);
      if (!rem || rem.cnt === 0) {
        await dbRun(db, "UPDATE pos_tables SET status = 'Available' WHERE lower(name) = lower(?) AND store = ?", [order.tableName, ordStore]);
      }
    }

    return sendJson(200, { success: true, orderId: id });
  }

  match = pathname.match(/^\/api\/pos\/orders\/([^/]+)\/refund$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const orderDetails = await dbFirst(db, 'SELECT id, store, grandTotal, status, date, orderType, tableName FROM pos_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.ORDER_REFUND, orderDetails ? orderDetails.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!orderDetails) return sendJson(404, { error: 'Order not found.' });
    const existingReturns = await dbAll(db, 'SELECT refund_amount FROM sales_returns WHERE order_ref = ?', [id]);
    const refCheck = validateOrderRefund({ order: orderDetails, existingReturns });
    if (!refCheck.ok) return sendJson(refCheck.status, { error: refCheck.error });

    const store = orderDetails.store;
    const retId = `ret-${crypto.randomUUID()}`;
    const { dateStr: todayStr } = getIstDateTime();
    const stmts = [
      { sql: "UPDATE pos_orders SET status = 'Refunded' WHERE id = ?", params: [id] },
      {
        sql: 'INSERT INTO sales_returns (id, order_ref, items, reason, refund_amount, refunded_by, status, date, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [retId, id, 'Full Order Refund', 'Customer Refund', refCheck.refundAmount, (user && user.name) || 'System', 'Completed', orderDetails.date || todayStr, store]
      },
      {
        sql: "INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'expense', 'Sales Return', ?, ?)",
        params: [`ret-${retId}`, store, refCheck.refundAmount, orderDetails.date || todayStr]
      }
    ];
    if (orderDetails.orderType === 'Dine In' && orderDetails.tableName) {
      stmts.push({ sql: "UPDATE pos_tables SET status = 'Available' WHERE name = ? AND store = ?", params: [orderDetails.tableName, store] });
    }
    stmts.push({
      sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        `audit-${crypto.randomUUID()}`,
        new Date().toISOString(),
        'REFUND_ORDER',
        (user && user.id) || 'system',
        (user && user.name) || 'POS System',
        `Order ${id} refunded (INR ${refCheck.refundAmount})`,
        store
      ]
    });

    await dbBatch(db, stmts);
    await appendSecurityAudit({
      dbAdapter,
      action: 'ORDER_REFUND',
      user,
      resourceType: 'pos_orders',
      resourceId: id,
      result: 'ALLOW',
      details: { store, amount: refCheck.refundAmount },
      ip: clientIp
    });
    return sendJson(200, { success: true, returnId: retId, refundAmount: refCheck.refundAmount, message: `Order ${id} marked as refunded` });
  }

  match = pathname.match(/^\/api\/pos\/orders\/([^/]+)\/verify-payment$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const { notes } = body || {};
    const order = await dbFirst(db, 'SELECT * FROM pos_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.PAYMENT_VERIFY_REJECT, order ? order.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!order) return sendJson(404, { error: 'Order not found' });

    await dbBatch(db, [
      { sql: "UPDATE pos_orders SET paymentStatus = 'Verified', status = 'Completed', adminNotes = ? WHERE id = ?", params: [notes || null, id] },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `audit-${Date.now()}`,
          new Date().toISOString(),
          'VERIFY_PAYMENT',
          (user && user.id) || 'system',
          (user && user.name) || 'POS System',
          `Bank transfer payment for order ${id} verified. Notes: ${notes || 'None'}. Amount: ₹${order.grandTotal}`,
          order.store
        ]
      }
    ]);
    await processPosOrderInventoryConsumptionD1(db, id, order.store);
    return sendJson(200, { success: true, message: `Payment verified successfully for order ${id}` });
  }

  match = pathname.match(/^\/api\/pos\/orders\/([^/]+)\/reject-payment$/);
  if (match && method === 'POST') {
    const id = decodeURIComponent(match[1]);
    const { notes } = body || {};
    const order = await dbFirst(db, 'SELECT * FROM pos_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.PAYMENT_VERIFY_REJECT, order ? order.store : null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!order) return sendJson(404, { error: 'Order not found' });

    const stmts = [
      { sql: "UPDATE pos_orders SET paymentStatus = 'Rejected', status = 'Cancelled', adminNotes = ? WHERE id = ?", params: [notes || null, id] },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [
          `audit-${Date.now()}`,
          new Date().toISOString(),
          'REJECT_PAYMENT',
          (user && user.id) || 'system',
          (user && user.name) || 'POS System',
          `Bank transfer payment for order ${id} rejected. Notes: ${notes || 'None'}`,
          order.store
        ]
      }
    ];
    if (order.customerId && order.customerId !== 'cust-1') {
      const pointsRefunded = Math.floor(Number(order.grandTotal || 0) / 100);
      stmts.push({ sql: 'UPDATE pos_customers SET loyaltyPoints = MAX(0, loyaltyPoints - ?) WHERE id = ?', params: [pointsRefunded, order.customerId] });
    }
    await dbBatch(db, stmts);
    return sendJson(200, { success: true, message: `Payment rejected successfully for order ${id}` });
  }

  match = pathname.match(/^\/api\/pos\/orders\/([^/]+)\/delivery-status$/);
  if (match && method === 'PUT') {
    const id = decodeURIComponent(match[1]);
    const { status, notes } = body || {};
    const order = await dbFirst(db, 'SELECT * FROM pos_orders WHERE id = ?', [id]);
    const auth = requirePerm(PERMISSIONS.DELIVERY_UPDATE, (order && order.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!order) return sendJson(404, { error: 'Order not found' });
    const store = order.store || (auth.store === 'All' ? 'ADIT CAMPUS' : auth.store);

    const prevStatus = order.deliveryStatus;
    const stmts = [{ sql: 'UPDATE pos_orders SET deliveryStatus = ? WHERE id = ?', params: [status, id] }];

    if (status === 'Preparing' && prevStatus === 'New Order') {
      stmts.push({ sql: "UPDATE pos_kitchen_orders SET status = 'In Progress' WHERE orderId = ?", params: [id] });
    } else if (status === 'Ready for Pickup') {
      stmts.push({ sql: "UPDATE pos_kitchen_orders SET status = 'Ready' WHERE orderId = ?", params: [id] });
    } else if (status === 'Delivered') {
      stmts.push({ sql: "UPDATE pos_kitchen_orders SET status = 'Served' WHERE orderId = ?", params: [id] });
      stmts.push({ sql: "UPDATE pos_orders SET status = 'Completed' WHERE id = ?", params: [id] });
    } else if (status === 'Cancelled') {
      stmts.push({ sql: "UPDATE pos_kitchen_orders SET status = 'Cancelled' WHERE orderId = ?", params: [id] });
      stmts.push({ sql: "UPDATE pos_orders SET status = 'Cancelled' WHERE id = ?", params: [id] });
      stmts.push({ sql: 'DELETE FROM transactions WHERE id = ?', params: [`order-${id}`] });
    }

    stmts.push({
      sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [
        `audit-${Date.now()}`,
        new Date().toISOString(),
        'UPDATE_DELIVERY_STATUS',
        (user && user.id) || 'system',
        (user && user.name) || 'POS System',
        `Order ${id} shifted from ${prevStatus} to ${status}. Notes: ${notes || 'none'}`,
        store
      ]
    });
    await dbBatch(db, stmts);
    return sendJson(200, { success: true });
  }

  if (pathname === '/api/pos/delivery/simulate' && method === 'POST') {
    const { platform, store } = body || {};
    const auth = requirePerm(PERMISSIONS.DELIVERY_SIMULATE, store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const targetStore = auth.store === 'All' ? (store || 'ADIT CAMPUS') : auth.store;
    if (targetStore !== 'ADIT CAMPUS' && targetStore !== 'All') {
      return sendJson(400, { error: 'Zomato & Swiggy integrations are not active for this branch. Please switch to the ADIT CAMPUS branch.' });
    }
    const targetPlatform = platform || 'swiggy';
    const products = await dbAll(db, 'SELECT * FROM pos_products LIMIT 10');
    if (!products.length) return sendJson(400, { error: 'No POS products found' });

    const rand1 = products[Math.floor(Math.random() * products.length)];
    const rand2 = products[Math.floor(Math.random() * products.length)];
    const items = [
      { productId: rand1.id, productName: rand1.name, quantity: Math.floor(Math.random() * 2) + 1, price: rand1.price, modifiers: [], instructions: 'No onions' },
      { productId: rand2.id, productName: rand2.name, quantity: Math.floor(Math.random() * 2) + 1, price: rand2.price, modifiers: [], instructions: '' }
    ];
    const subtotal = items.reduce((s, it) => s + it.price * it.quantity, 0);
    const tax = Math.round(subtotal * 0.05);
    const discount = Math.random() > 0.5 ? 50 : 0;
    const grandTotal = subtotal + tax - discount;
    const { dateStr, timeStr, isoNow } = getIstDateTime();

    const countRow = await dbFirst(db, 'SELECT COUNT(*) as count FROM pos_orders WHERE store = ? AND date = ? AND dToken IS NOT NULL', [targetStore, dateStr]);
    const dToken = `D-${String(((countRow && countRow.count) || 0) + 1).padStart(3, '0')}`;
    const id = `DEL-${targetPlatform.toUpperCase()}-${Date.now()}`;
    const extId = `${targetPlatform.toUpperCase()}-${Date.now().toString().slice(-6)}`;
    const kotNumber = 'KOT-' + Math.floor(1000 + Math.random() * 9000);
    const names = ['Aarav Mehta', 'Ananya Sharma', 'Kabir Singh', 'Neha Patel', 'Devendra Rao', 'Pooja Iyer'];
    const addresses = ['Vesu Main Rd, Block C-404', 'LP Savani Road, Nr Star Bazaar', 'Gaurav Path Town, Sweet Home Apt', 'Sudama Chowk, 102 Royal Arcade'];

    const stmts = [
      {
        sql: `INSERT INTO pos_orders (
          id, date, time, customerId, customerName, orderType, tableName, address,
          subtotal, tax, discount, serviceCharge, grandTotal, paymentMethod, status, store,
          source, dToken, deliveryStatus, externalOrderId, estimatedPickupTime
        ) VALUES (?, ?, ?, ?, ?, 'Delivery', NULL, ?, ?, ?, ?, 0.0, ?, 'Online', 'Pending', ?, ?, ?, 'New Order', ?, ?)`,
        params: [
          id, dateStr, timeStr, 'cust-delivery', names[Math.floor(Math.random() * names.length)],
          addresses[Math.floor(Math.random() * addresses.length)], subtotal, tax, discount, grandTotal,
          targetStore, targetPlatform, dToken, extId, `+${Math.floor(15 + Math.random() * 20)} mins`
        ]
      },
      {
        sql: "INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'income', ?, ?, ?)",
        params: [`order-${id}`, targetStore, targetPlatform === 'swiggy' ? 'Swiggy' : targetPlatform === 'zomato' ? 'Zomato' : 'Online Orders', grandTotal, dateStr]
      },
      {
        sql: 'INSERT INTO pos_kitchen_orders (id, orderId, kotNumber, status, store, items) VALUES (?, ?, ?, ?, ?, ?)',
        params: [`kot-${Date.now()}`, id, kotNumber, 'Pending', targetStore, JSON.stringify(items)]
      },
      {
        sql: 'INSERT INTO pos_audit_logs (id, timestamp, action, userId, userName, details, store) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [`audit-${Date.now()}`, isoNow, 'ONLINE_ORDER_RECEIVED', 'system', `${targetPlatform.toUpperCase()} Webhook`, `Received online order ${extId}. Assigned Token: ${dToken}`, targetStore]
      },
      ...items.map((item, idx) => ({
        sql: 'INSERT INTO pos_order_items (id, orderId, productId, productName, quantity, price, modifiers, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        params: [`${id}-item-${idx}`, id, item.productId, item.productName, item.quantity, item.price, '[]', item.instructions]
      }))
    ];

    await dbBatch(db, stmts);
    return sendJson(200, { success: true, orderId: id, dToken });
  }

  if (pathname === '/api/pos/returns' && method === 'POST') {
    const { id, date, orderRef, items, reason, refundAmount, refundedBy, status, store } = body || {};
    const cleanOrderRef = String(orderRef || '').trim();
    if (!cleanOrderRef) return sendJson(400, { error: 'Valid orderRef is required for sales returns.' });
    const orderDetails = await dbFirst(db, 'SELECT id, store, grandTotal, status, date FROM pos_orders WHERE id = ?', [cleanOrderRef]);
    const auth = requirePerm(PERMISSIONS.ORDER_REFUND, (orderDetails && orderDetails.store) || store || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (!orderDetails) return sendJson(404, { error: 'Referenced order not found for return.' });

    const idemKey = extractIdempotencyKey(headers);
    if (idemKey === '') return sendJson(400, { error: 'Invalid Idempotency-Key header format.' });
    if (idemKey) {
      const idem = await checkIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/returns',
        userId: user.id,
        payloadObj: body
      });
      if (idem.conflict) return sendJson(idem.status, { error: idem.error });
      if (idem.hit) return sendJson(idem.status, idem.body);
    }

    const existingReturns = await dbAll(db, 'SELECT refund_amount FROM sales_returns WHERE order_ref = ?', [cleanOrderRef]);
    const retCheck = validateSalesReturn({ order: orderDetails, existingReturns, refundAmount });
    if (!retCheck.ok) return sendJson(retCheck.status, { error: retCheck.error });

    const targetStore = orderDetails.store;
    const returnId = String(id || '').trim() || `ret-${crypto.randomUUID()}`;
    const cleanDate = date || orderDetails.date || getIstDateTime().dateStr;
    const stmts = [
      {
        sql: 'INSERT INTO sales_returns (id, order_ref, items, reason, refund_amount, refunded_by, status, date, store) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [returnId, cleanOrderRef, items || 'Order Return', reason || 'Customer Return', retCheck.refundAmount, user.name || refundedBy || 'Staff', status || 'Completed', cleanDate, targetStore]
      },
      {
        sql: "INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date) VALUES (?, ?, 'expense', 'Sales Return', ?, ?)",
        params: [`ret-${returnId}`, targetStore, retCheck.refundAmount, cleanDate]
      }
    ];
    if (retCheck.isFullRefund) {
      stmts.push({ sql: "UPDATE pos_orders SET status = 'Refunded' WHERE id = ?", params: [cleanOrderRef] });
    }
    await dbBatch(db, stmts);
    await appendSecurityAudit({
      dbAdapter,
      action: 'ORDER_REFUND_CREATED',
      user,
      resourceType: 'sales_returns',
      resourceId: returnId,
      result: 'SUCCESS',
      details: { orderRef: cleanOrderRef, refundAmount: retCheck.refundAmount, store: targetStore },
      ip: clientIp
    });
    const retResp = { success: true, id: returnId, refundAmount: retCheck.refundAmount, message: `Return ${returnId} synced successfully` };
    if (idemKey) {
      await saveIdempotencyRecord({
        dbAdapter,
        idemKey,
        route: 'POST:/api/pos/returns',
        userId: user.id,
        payloadObj: body,
        status: 200,
        body: retResp
      });
    }
    return sendJson(200, retResp);
  }

  if (pathname === '/api/pos/live-pulse' && method === 'GET') {
    const pulseRes = await getPosLivePulse({
      dbAdapter,
      user,
      query,
      reqHeaderStore
    });
    return sendJson(pulseRes.status, pulseRes.body);
  }

  if (pathname === '/api/pos/notifications' && method === 'GET') {
    const canReadOrders = hasPermission(user, PERMISSIONS.ORDER_READ);
    const canReadTables = hasPermission(user, PERMISSIONS.TABLE_READ);
    const auth = requirePerm(canReadOrders ? PERMISSIONS.ORDER_READ : PERMISSIONS.TABLE_READ, (query && query.store) || reqHeaderStore || null);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    if (canReadTables) {
      await processDueReservationAlertsD1(db, auth.store).catch(() => []);
    }
    const role = auth.roleKey;
    const legacyRole = role === 'owner' || role === 'super_admin' ? 'owner' : 'bm';
    const items = auth.store === 'All'
      ? await dbAll(db, 'SELECT * FROM notifications ORDER BY timestamp DESC LIMIT 25')
      : await dbAll(
          db,
          "SELECT * FROM notifications WHERE ((role = ? OR role = ?) AND store = ?) OR role = 'all' OR (role = 'employee' AND (store IS NULL OR store = ?)) ORDER BY timestamp DESC LIMIT 25",
          [role, legacyRole, auth.store, auth.store]
        );
    return sendJson(200, items);
  }

  if (pathname === '/api/pos/notifications/read' && method === 'POST') {
    const canReadOrders = hasPermission(user, PERMISSIONS.ORDER_READ);
    const auth = requirePerm(canReadOrders ? PERMISSIONS.ORDER_READ : PERMISSIONS.TABLE_READ);
    if (!auth.ok) return sendJson(auth.status, { error: auth.error });
    const role = auth.roleKey;
    const legacyRole = role === 'owner' || role === 'super_admin' ? 'owner' : 'bm';
    if (auth.store === 'All') {
      await dbRun(db, 'UPDATE notifications SET isRead = 1');
    } else {
      await dbRun(
        db,
        "UPDATE notifications SET isRead = 1 WHERE ((role = ? OR role = ?) AND store = ?) OR role = 'all' OR (role = 'employee' AND (store IS NULL OR store = ?))",
        [role, legacyRole, auth.store, auth.store]
      );
    }
    return sendJson(200, { success: true });
  }

  return false;
}
