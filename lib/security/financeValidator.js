/**
 * Shared server-authoritative financial, billing, inventory & procurement validators.
 * Runs identically in Node.js (Express) and Cloudflare Workers (Edge D1) using integer-paise arithmetic.
 * IMPORTANT: Zero top-level await so Node CJS require() and Workers ESM import load cleanly.
 */

export const ALLOWED_TAX_RATES = new Set([0, 5]);
export const ALLOWED_PAYMENT_METHODS = new Set([
  'Cash',
  'Card',
  'UPI',
  'UPI / QR',
  'Bank Transfer / UPI QR',
  'Split',
  'Online',
  'Unpaid'
]);
const PRIVILEGED_DISCOUNT_ROLES = new Set(['super_admin', 'owner', 'manager']);

export function parseStrictFiniteNumber(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || typeof value === 'object') {
    return NaN;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : NaN;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  return NaN;
}

export function toPaise(value, { allowZero = false, allowNegative = false, maxRupees = 10000000 } = {}) {
  const num = parseStrictFiniteNumber(value);
  if (!Number.isFinite(num)) {
    return { ok: false, error: 'Numeric amount required.' };
  }
  const paise = Math.round(num * 100);
  if (!allowNegative && paise < 0) {
    return { ok: false, error: 'Negative financial amounts are not allowed.' };
  }
  if (!allowZero && paise === 0) {
    return { ok: false, error: 'Amount must be greater than zero.' };
  }
  if (Math.abs(num) > maxRupees) {
    return { ok: false, error: `Amount exceeds maximum allowed limit (${maxRupees}).` };
  }
  return { ok: true, paise };
}

export function fromPaise(paise) {
  return Math.round(Number(paise) || 0) / 100;
}

export function normalizeIdKey(val) {
  return String(val || '').trim().toLowerCase();
}

/**
 * Authoritatively computes and validates a POS order against catalog products, modifiers, and coupons.
 */
export function validatePosOrderFinancials({
  body = {},
  user = null,
  catalogById = new Map(),
  modifierLookup = new Map(),
  couponRow = null
} = {}) {
  const items = body && body.items;
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, status: 400, error: 'Order must include at least one item.' };
  }
  if (items.length > 200) {
    return { ok: false, status: 400, error: 'Order item count exceeds limit (200).' };
  }

  const verifiedItems = [];
  let serverSubtotalPaise = 0;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') {
      return { ok: false, status: 400, error: 'Invalid order item entry.' };
    }
    const qtyNum = parseStrictFiniteNumber(rawItem.quantity);
    if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > 500) {
      return { ok: false, status: 400, error: 'Invalid item quantity (must be integer 1..500).' };
    }
    const rawProductId = String(rawItem.productId || '').trim();
    if (!rawProductId) {
      return { ok: false, status: 400, error: 'Missing productId; custom fallback pricing is disabled.' };
    }
    const catalogProd = catalogById.get(rawProductId);
    if (!catalogProd) {
      return { ok: false, status: 400, error: `Unknown productId '${rawProductId}'; fallback prices are prohibited.` };
    }

    const baseCheck = toPaise(catalogProd.price, { allowZero: false });
    if (!baseCheck.ok) {
      return { ok: false, status: 400, error: `Catalog price unavailable for '${catalogProd.name || rawProductId}'.` };
    }

    const mods = Array.isArray(rawItem.modifiers) ? rawItem.modifiers : [];
    let modExtraPaise = 0;
    const verifiedMods = [];
    for (const m of mods) {
      let lookupKey = '';
      if (typeof m === 'string') {
        lookupKey = normalizeIdKey(m);
      } else if (m && typeof m === 'object') {
        lookupKey = m.id ? normalizeIdKey(m.id) : (m.name ? normalizeIdKey(m.name) : '');
      }
      const dbMod = lookupKey ? modifierLookup.get(lookupKey) : null;
      if (!dbMod) {
        return { ok: false, status: 400, error: 'Unknown or invalid item modifier.' };
      }
      const modPriceCheck = toPaise(dbMod.price, { allowZero: true });
      if (!modPriceCheck.ok) {
        return { ok: false, status: 400, error: 'Invalid catalog modifier price.' };
      }
      modExtraPaise += modPriceCheck.paise;
      verifiedMods.push(typeof m === 'string' ? dbMod.name : { id: dbMod.id, name: dbMod.name, price: fromPaise(modPriceCheck.paise) });
    }

    const unitPaise = baseCheck.paise + modExtraPaise;
    serverSubtotalPaise += unitPaise * qtyNum;
    verifiedItems.push({
      productId: catalogProd.id,
      productName: catalogProd.name,
      quantity: qtyNum,
      price: fromPaise(unitPaise),
      modifiers: verifiedMods,
      instructions: String(rawItem.instructions || body.specialInstructions || '').slice(0, 500)
    });
  }

  // Coupon & Discount verification
  const rawCouponCode = typeof body.couponCode === 'string' ? body.couponCode.trim() : '';
  let discountPaise = 0;

  if (rawCouponCode) {
    if (!couponRow) {
      return { ok: false, status: 400, error: `Invalid or expired coupon code '${rawCouponCode}'.` };
    }
    const minOrderCheck = toPaise(couponRow.minOrder || 0, { allowZero: true });
    const minOrderPaise = minOrderCheck.ok ? minOrderCheck.paise : 0;
    if (serverSubtotalPaise < minOrderPaise) {
      return {
        ok: false,
        status: 400,
        error: `Minimum order of INR ${fromPaise(minOrderPaise)} required for coupon ${couponRow.code}.`
      };
    }
    if (String(couponRow.discountType || '').toLowerCase() === 'percent') {
      const pct = parseStrictFiniteNumber(couponRow.discountValue);
      if (!Number.isFinite(pct) || pct <= 0 || pct > 90) {
        return { ok: false, status: 400, error: 'Invalid coupon percentage configuration.' };
      }
      discountPaise = Math.min(serverSubtotalPaise, Math.round(serverSubtotalPaise * (pct / 100)));
    } else {
      const fixedCheck = toPaise(couponRow.discountValue, { allowZero: false });
      if (!fixedCheck.ok) {
        return { ok: false, status: 400, error: 'Invalid coupon fixed discount value.' };
      }
      discountPaise = Math.min(serverSubtotalPaise, fixedCheck.paise);
    }
  } else if (body.discount !== undefined && body.discount !== null && body.discount !== '') {
    const reqDiscCheck = toPaise(body.discount, { allowZero: true });
    if (!reqDiscCheck.ok) {
      return { ok: false, status: 400, error: 'Invalid discount amount (must be non-negative).' };
    }
    if (reqDiscCheck.paise > 0) {
      const roleKey = normalizeIdKey(user && (user.normalizedRole || user.roleKey || user.role));
      if (!PRIVILEGED_DISCOUNT_ROLES.has(roleKey)) {
        return {
          ok: false,
          status: 403,
          error: 'Manual discounts without a valid coupon code require manager or owner authorization.'
        };
      }
      const maxManualDiscountPaise = Math.floor(serverSubtotalPaise * 0.5);
      if (reqDiscCheck.paise > maxManualDiscountPaise) {
        return {
          ok: false,
          status: 400,
          error: 'Manual discount cannot exceed 50% of order subtotal without a valid promotional coupon.'
        };
      }
      discountPaise = reqDiscCheck.paise;
    }
  }

  // Prevent full zeroing out of paid items via discounts
  if (serverSubtotalPaise > 0 && discountPaise >= serverSubtotalPaise) {
    return { ok: false, status: 400, error: 'Discount cannot reduce a paid order to zero total.' };
  }

  const taxablePaise = Math.max(0, serverSubtotalPaise - discountPaise);

  // Tax validation: only allowed GST rates [0, 5]
  let taxPaise = 0;
  if (body.taxRate !== undefined && body.taxRate !== null && body.taxRate !== '') {
    const rateNum = parseStrictFiniteNumber(body.taxRate);
    if (!ALLOWED_TAX_RATES.has(rateNum)) {
      return { ok: false, status: 400, error: 'Invalid taxRate; only allowed GST rates (0% or 5%) are accepted.' };
    }
    taxPaise = Math.round((taxablePaise * rateNum) / 100);
  } else if (body.tax !== undefined && body.tax !== null && body.tax !== '') {
    const taxCheck = toPaise(body.tax, { allowZero: true });
    if (!taxCheck.ok) {
      return { ok: false, status: 400, error: 'Invalid tax amount.' };
    }
    if (taxCheck.paise > 0) {
      const expectedFivePctPaise = Math.round((taxablePaise * 5) / 100);
      if (Math.abs(taxCheck.paise - expectedFivePctPaise) > 100) {
        return { ok: false, status: 400, error: 'Tampered tax amount rejected; only 0% or 5% GST is allowed.' };
      }
      taxPaise = expectedFivePctPaise;
    }
  }

  // Service charge validation: >= 0 and <= 10% of taxable base
  let serviceChargePaise = 0;
  if (body.serviceCharge !== undefined && body.serviceCharge !== null && body.serviceCharge !== '') {
    const scCheck = toPaise(body.serviceCharge, { allowZero: true });
    if (!scCheck.ok) {
      return { ok: false, status: 400, error: 'Invalid serviceCharge amount.' };
    }
    if (scCheck.paise > Math.round(taxablePaise * 0.1)) {
      return { ok: false, status: 400, error: 'serviceCharge cannot exceed 10% of taxable order value.' };
    }
    serviceChargePaise = scCheck.paise;
  }

  const grandTotalPaise = taxablePaise + taxPaise + serviceChargePaise;
  if (grandTotalPaise <= 0) {
    return { ok: false, status: 400, error: 'Order grand total must be greater than zero.' };
  }

  const requestedStatus = body.status === 'Active' ? 'Active' : 'Completed';
  const effectivePaymentMethod = body.paymentMethod || (requestedStatus === 'Active' ? 'Unpaid' : 'Cash');
  if (!ALLOWED_PAYMENT_METHODS.has(effectivePaymentMethod)) {
    return { ok: false, status: 400, error: 'Invalid payment method.' };
  }

  const splitCashCheck = toPaise(body.splitCashAmount ?? 0, { allowZero: true });
  const splitUpiCheck = toPaise(body.splitUpiAmount ?? 0, { allowZero: true });
  if (!splitCashCheck.ok || !splitUpiCheck.ok) {
    return { ok: false, status: 400, error: 'Invalid split payment amount (must be non-negative).' };
  }

  if (effectivePaymentMethod === 'Split' && requestedStatus !== 'Active') {
    if (splitCashCheck.paise + splitUpiCheck.paise !== grandTotalPaise) {
      return {
        ok: false,
        status: 400,
        error: `Split payment amounts (${fromPaise(splitCashCheck.paise + splitUpiCheck.paise)}) must exactly equal order total (${fromPaise(grandTotalPaise)}).`
      };
    }
  } else if (effectivePaymentMethod !== 'Split' && (splitCashCheck.paise > 0 || splitUpiCheck.paise > 0)) {
    return { ok: false, status: 400, error: 'Split amounts are only permitted when paymentMethod is Split.' };
  }

  return {
    ok: true,
    verifiedItems,
    subtotalPaise: serverSubtotalPaise,
    discountPaise,
    taxPaise,
    serviceChargePaise,
    grandTotalPaise,
    subtotal: fromPaise(serverSubtotalPaise),
    cleanDiscount: fromPaise(discountPaise),
    cleanTax: fromPaise(taxPaise),
    cleanServiceCharge: fromPaise(serviceChargePaise),
    grandTotal: fromPaise(grandTotalPaise),
    effectivePaymentMethod,
    requestedStatus,
    splitCashAmount: effectivePaymentMethod === 'Split' ? fromPaise(splitCashCheck.paise) : 0,
    splitUpiAmount: effectivePaymentMethod === 'Split' ? fromPaise(splitUpiCheck.paise) : 0
  };
}

export function validateTableFinalizePayment({
  activeOrders = [],
  paymentMethod = 'Cash',
  splitCashAmount = 0,
  splitUpiAmount = 0
} = {}) {
  if (!Array.isArray(activeOrders) || activeOrders.length === 0) {
    return { ok: false, status: 404, error: 'No active orders found to finalize.' };
  }
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod) || paymentMethod === 'Unpaid') {
    return { ok: false, status: 400, error: 'Invalid settlement payment method.' };
  }
  let totalGrandPaise = 0;
  for (const ord of activeOrders) {
    const chk = toPaise(ord.grandTotal, { allowZero: false });
    if (!chk.ok) {
      return { ok: false, status: 400, error: `Invalid stored order amount for order ${ord.id}.` };
    }
    totalGrandPaise += chk.paise;
  }

  const splitCashCheck = toPaise(splitCashAmount ?? 0, { allowZero: true });
  const splitUpiCheck = toPaise(splitUpiAmount ?? 0, { allowZero: true });
  if (!splitCashCheck.ok || !splitUpiCheck.ok) {
    return { ok: false, status: 400, error: 'Invalid split payment amounts.' };
  }

  if (paymentMethod === 'Split') {
    if (splitCashCheck.paise + splitUpiCheck.paise !== totalGrandPaise) {
      return {
        ok: false,
        status: 400,
        error: `Split payment amounts (${fromPaise(splitCashCheck.paise + splitUpiCheck.paise)}) must equal bill total (${fromPaise(totalGrandPaise)}).`
      };
    }
  } else if (splitCashCheck.paise > 0 || splitUpiCheck.paise > 0) {
    return { ok: false, status: 400, error: 'Split payment amounts are only valid for Split settlements.' };
  }

  return {
    ok: true,
    totalGrandPaise,
    totalGrand: fromPaise(totalGrandPaise),
    splitCashPaise: splitCashCheck.paise,
    splitUpiPaise: splitUpiCheck.paise,
    splitCashAmount: fromPaise(splitCashCheck.paise),
    splitUpiAmount: fromPaise(splitUpiCheck.paise)
  };
}

export function validatePurchaseInput({ item, qty, unitCost } = {}) {
  if (!item) {
    return { ok: false, status: 404, error: 'Inventory item not found.' };
  }
  const qtyNum = parseStrictFiniteNumber(qty);
  if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > 100000) {
    return { ok: false, status: 400, error: 'Purchase quantity must be a positive number.' };
  }
  const ucCheck = toPaise(unitCost, { allowZero: false, maxRupees: 1000000 });
  if (!ucCheck.ok) {
    return { ok: false, status: 400, error: `Invalid unitCost: ${ucCheck.error}` };
  }

  const currentStock = Number(item.stock) || 0;
  const currentCostCheck = toPaise(item.unitCost || 0, { allowZero: true });
  const currentCostPaise = currentCostCheck.ok ? currentCostCheck.paise : 0;

  const newStock = Math.round((currentStock + qtyNum) * 1000) / 1000;
  const totalCostPaise = Math.round(qtyNum * ucCheck.paise);
  const newCostPaise = newStock > 0
    ? Math.round((currentStock * currentCostPaise + totalCostPaise) / newStock)
    : ucCheck.paise;

  return {
    ok: true,
    qty: qtyNum,
    unitCost: fromPaise(ucCheck.paise),
    totalCost: fromPaise(totalCostPaise),
    newStock: Number.isInteger(currentStock) && Number.isInteger(qtyNum) ? Math.trunc(newStock) : newStock,
    newUnitCost: fromPaise(newCostPaise)
  };
}

export function validateExpenseInput({ category, amount, paymentMethod = 'Cash' } = {}) {
  const cleanCategory = typeof category === 'string' ? category.trim() : '';
  if (!cleanCategory || cleanCategory.length > 120) {
    return { ok: false, status: 400, error: 'Valid expense category is required.' };
  }
  const amtCheck = toPaise(amount, { allowZero: false });
  if (!amtCheck.ok) {
    return { ok: false, status: 400, error: `Invalid expense amount: ${amtCheck.error}` };
  }
  return {
    ok: true,
    category: cleanCategory,
    amount: fromPaise(amtCheck.paise),
    paymentMethod: String(paymentMethod || 'Cash').trim() || 'Cash'
  };
}

export function validateWastageInput({ name, qty, cost, unitCostFallback = 0 } = {}) {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length > 200) {
    return { ok: false, status: 400, error: 'Valid wastage item name is required.' };
  }
  const qtyNum = parseStrictFiniteNumber(qty);
  if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > 100000) {
    return { ok: false, status: 400, error: 'Wastage quantity must be greater than zero.' };
  }
  let cleanCost = 0;
  if (cost !== undefined && cost !== null && cost !== '') {
    const costCheck = toPaise(cost, { allowZero: true });
    if (!costCheck.ok) {
      return { ok: false, status: 400, error: `Invalid wastage cost: ${costCheck.error}` };
    }
    cleanCost = fromPaise(costCheck.paise);
  } else {
    const fbCheck = toPaise(unitCostFallback || 0, { allowZero: true });
    cleanCost = fbCheck.ok ? fromPaise(Math.round(qtyNum * fbCheck.paise)) : 0;
  }
  return {
    ok: true,
    name: cleanName,
    qty: qtyNum,
    cost: cleanCost
  };
}

export function validateInventoryInput({ label, stock, unitCost, reorder, requireLabel = true, allowMissingCost = false } = {}) {
  if (requireLabel) {
    const cleanLabel = typeof label === 'string' ? label.trim() : '';
    if (!cleanLabel || cleanLabel.length > 200) {
      return { ok: false, status: 400, error: 'Valid inventory item label is required.' };
    }
  }
  const stockNum = parseStrictFiniteNumber(stock);
  if (!Number.isFinite(stockNum) || stockNum < 0 || stockNum > 10000000) {
    return { ok: false, status: 400, error: 'Inventory stock must be a non-negative number.' };
  }
  let cleanCost = null;
  if (unitCost !== undefined && unitCost !== null && unitCost !== '') {
    const costCheck = toPaise(unitCost, { allowZero: true });
    if (!costCheck.ok) {
      return { ok: false, status: 400, error: `Invalid inventory unitCost: ${costCheck.error}` };
    }
    cleanCost = fromPaise(costCheck.paise);
  } else if (!allowMissingCost) {
    return { ok: false, status: 400, error: 'Inventory unitCost is required and cannot be negative.' };
  }

  let cleanReorder = 0;
  if (reorder !== undefined && reorder !== null && reorder !== '') {
    const rNum = parseStrictFiniteNumber(reorder);
    if (!Number.isFinite(rNum) || rNum < 0 || rNum > 10000000) {
      return { ok: false, status: 400, error: 'Inventory reorder threshold must be non-negative.' };
    }
    cleanReorder = rNum;
  }

  return {
    ok: true,
    label: typeof label === 'string' ? label.trim() : '',
    stock: stockNum,
    unitCost: cleanCost,
    reorder: cleanReorder
  };
}

export function validateRequisitionOrder({
  body = {},
  invById = new Map(),
  supplierRateByItemId = new Map()
} = {}) {
  const items = body && body.items;
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, status: 400, error: 'Requisition must contain at least one item.' };
  }
  if (items.length > 200) {
    return { ok: false, status: 400, error: 'Requisition item count exceeds limit (200).' };
  }

  const verifiedItems = [];
  let subtotalPaise = 0;

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') {
      return { ok: false, status: 400, error: 'Invalid requisition item entry.' };
    }
    const productId = String(rawItem.productId || rawItem.itemId || '').trim();
    if (!productId || !invById.has(productId)) {
      return { ok: false, status: 400, error: `Unknown requisition inventory productId '${productId}'.` };
    }
    const invRow = invById.get(productId);
    const qtyNum = parseStrictFiniteNumber(rawItem.quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || qtyNum > 10000) {
      return { ok: false, status: 400, error: 'Requisition item quantity must be greater than zero.' };
    }

    const dbRawRate = supplierRateByItemId.has(productId) ? supplierRateByItemId.get(productId) : invRow.unitCost;
    const rateCheck = toPaise(dbRawRate, { allowZero: false });
    if (!rateCheck.ok) {
      return { ok: false, status: 400, error: `Database unit cost missing or invalid for item '${invRow.label || productId}'.` };
    }

    // Reject forged client item rates that diverge meaningfully from DB rate
    if (rawItem.rate !== undefined && rawItem.rate !== null && rawItem.rate !== '') {
      const clientRateCheck = toPaise(rawItem.rate, { allowZero: false });
      if (!clientRateCheck.ok || Math.abs(clientRateCheck.paise - rateCheck.paise) > 5) {
        return { ok: false, status: 400, error: `Forged or mismatched rate for requisition item '${invRow.label || productId}'.` };
      }
    }

    const amountPaise = Math.round(qtyNum * rateCheck.paise);
    const gstPaise = Math.round(amountPaise * 0.18);
    const totalPaise = amountPaise + gstPaise;
    subtotalPaise += amountPaise;

    verifiedItems.push({
      productId,
      productName: invRow.label || String(rawItem.productName || 'Item'),
      quantity: qtyNum,
      rate: fromPaise(rateCheck.paise),
      amount: fromPaise(amountPaise),
      gst: fromPaise(gstPaise),
      total: fromPaise(totalPaise)
    });
  }

  const gstPaise = Math.round(subtotalPaise * 0.18);
  const grandTotalPaise = subtotalPaise + gstPaise;

  // Reject forged client subtotal / grandTotal tampering
  if (body.subtotal !== undefined && body.subtotal !== null && body.subtotal !== '') {
    const clientSubCheck = toPaise(body.subtotal, { allowZero: false });
    if (!clientSubCheck.ok || Math.abs(clientSubCheck.paise - subtotalPaise) > 100) {
      return { ok: false, status: 400, error: 'Forged or mismatched requisition subtotal rejected.' };
    }
  }
  if (body.grandTotal !== undefined && body.grandTotal !== null && body.grandTotal !== '') {
    const clientGrandCheck = toPaise(body.grandTotal, { allowZero: false });
    if (!clientGrandCheck.ok || Math.abs(clientGrandCheck.paise - grandTotalPaise) > 100) {
      return { ok: false, status: 400, error: 'Forged or mismatched requisition grandTotal rejected.' };
    }
  }

  return {
    ok: true,
    verifiedItems,
    subtotal: fromPaise(subtotalPaise),
    gst: fromPaise(gstPaise),
    grandTotal: fromPaise(grandTotalPaise)
  };
}

export function validateOrderRefund({ order, existingReturns = [] } = {}) {
  if (!order) {
    return { ok: false, status: 404, error: 'Order not found.' };
  }
  if (order.status === 'Refunded' || order.status === 'Cancelled') {
    return { ok: false, status: 409, error: `Order ${order.id} is already ${order.status}.` };
  }
  const orderTotalCheck = toPaise(order.grandTotal, { allowZero: false });
  if (!orderTotalCheck.ok) {
    return { ok: false, status: 400, error: 'Order grandTotal is invalid and cannot be refunded.' };
  }
  let priorRefundPaise = 0;
  for (const r of existingReturns) {
    const rChk = toPaise(r.refund_amount || r.refundAmount || 0, { allowZero: true });
    if (rChk.ok) priorRefundPaise += rChk.paise;
  }
  const remainingPaise = orderTotalCheck.paise - priorRefundPaise;
  if (remainingPaise <= 0) {
    return { ok: false, status: 409, error: 'Order has already been fully refunded.' };
  }
  return {
    ok: true,
    refundAmountPaise: remainingPaise,
    refundAmount: fromPaise(remainingPaise)
  };
}

export function validateSalesReturn({ order, existingReturns = [], refundAmount } = {}) {
  if (!order) {
    return { ok: false, status: 404, error: 'Referenced order not found for return.' };
  }
  if (order.status === 'Cancelled' || order.status === 'Refunded') {
    return { ok: false, status: 409, error: `Order ${order.id} is already ${order.status}.` };
  }
  const orderTotalCheck = toPaise(order.grandTotal, { allowZero: false });
  if (!orderTotalCheck.ok) {
    return { ok: false, status: 400, error: 'Referenced order total is invalid.' };
  }
  const reqCheck = toPaise(refundAmount, { allowZero: false });
  if (!reqCheck.ok) {
    return { ok: false, status: 400, error: `Invalid return refundAmount: ${reqCheck.error}` };
  }
  let priorRefundPaise = 0;
  for (const r of existingReturns) {
    const rChk = toPaise(r.refund_amount || r.refundAmount || 0, { allowZero: true });
    if (rChk.ok) priorRefundPaise += rChk.paise;
  }
  if (priorRefundPaise + reqCheck.paise > orderTotalCheck.paise) {
    return {
      ok: false,
      status: 400,
      error: `Return amount exceeds remaining refundable balance (INR ${fromPaise(Math.max(0, orderTotalCheck.paise - priorRefundPaise))}).`
    };
  }
  return {
    ok: true,
    refundAmountPaise: reqCheck.paise,
    refundAmount: fromPaise(reqCheck.paise),
    isFullRefund: priorRefundPaise + reqCheck.paise >= orderTotalCheck.paise
  };
}
