/**
 * Shared QR Table Menu & Self-Ordering helpers (Cloudflare Workers ESM & Node.js CJS compatible).
 * Zero top-level await or Node-only imports so both runtimes load cleanly.
 */

function encodeBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateOpaqueQrToken(prefix = 'cwt_') {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `${prefix}${encodeBase64Url(bytes)}`;
}

export async function sha256HexWeb(value) {
  const encoded = new TextEncoder().encode(String(value || ''));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeHexEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (!sA || sA.length !== sB.length) return false;
  let diff = 0;
  for (let i = 0; i < sA.length; i++) {
    diff |= sA.charCodeAt(i) ^ sB.charCodeAt(i);
  }
  return diff === 0;
}

export function normalizeQrCustomerPhone(rawPhone) {
  const digitsOnly = String(rawPhone || '').replace(/\D/g, '');
  if (!digitsOnly) return '';
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1);
  }
  return digitsOnly;
}

export function validateQrCustomerOrderInput(body = {}) {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Invalid order payload.' };
  }
  const cleanName = String(body.customerName || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return { ok: false, status: 400, error: 'Please enter your full name (2-80 characters).' };
  }

  const normalizedPhone = normalizeQrCustomerPhone(body.customerPhone);
  if (!normalizedPhone || normalizedPhone.length < 10 || normalizedPhone.length > 15) {
    return { ok: false, status: 400, error: 'Please enter a valid 10-digit mobile number.' };
  }
  if (normalizedPhone.length === 10 && !/^[6-9]\d{9}$/.test(normalizedPhone)) {
    return { ok: false, status: 400, error: 'Please enter a valid 10-digit Indian mobile number.' };
  }

  const cleanNotes = String(body.notes || body.specialInstructions || '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 300);

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return { ok: false, status: 400, error: 'Please add at least one item to your order.' };
  }
  if (items.length > 50) {
    return { ok: false, status: 400, error: 'Maximum 50 line items allowed per QR order.' };
  }

  const sanitizedItems = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      return { ok: false, status: 400, error: 'Invalid item entry.' };
    }
    const productId = String(item.productId || '').trim();
    const qty = Number(item.quantity);
    if (!productId) {
      return { ok: false, status: 400, error: 'Missing menu item identifier.' };
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      return { ok: false, status: 400, error: 'Item quantity must be between 1 and 50.' };
    }
    sanitizedItems.push({
      productId,
      quantity: qty,
      modifiers: Array.isArray(item.modifiers) ? item.modifiers.slice(0, 10) : [],
      instructions: String(item.instructions || '').replace(/[<>]/g, '').trim().slice(0, 200)
    });
  }

  return {
    ok: true,
    value: {
      customerName: cleanName,
      customerPhone: normalizedPhone,
      notes: cleanNotes,
      items: sanitizedItems
    }
  };
}

export function sanitizePublicQrMenuProduct(prod = {}) {
  return {
    id: prod.id,
    name: prod.name,
    category: prod.category || 'General',
    price: Number(prod.price) || 0,
    image: prod.image || '',
    isVeg: Number(prod.isVeg) !== 0,
    isPopular: Boolean(prod.isPopular),
    isFavorite: Boolean(prod.isFavorite),
    stock: Number(prod.stock ?? 100)
  };
}

function normalizeQrKitchenStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'preparing' || s === 'in progress' || s === 'cooking') return 'Preparing';
  if (s === 'complete' || s === 'completed' || s === 'ready') return 'Complete';
  if (s === 'dispatched' || s === 'out') return 'Dispatched';
  if (s === 'delivered' || s === 'served') return 'Delivered';
  return 'Pending';
}

function deriveQrOrderKitchenStatus(items = [], fallback = 'Pending') {
  if (!Array.isArray(items) || items.length === 0) return normalizeQrKitchenStatus(fallback);
  const rankMap = { Pending: 0, Preparing: 1, Complete: 2, Dispatched: 3, Delivered: 4 };
  const ranks = items.map((it) => rankMap[normalizeQrKitchenStatus(it && it.kitchenStatus)] ?? 0);
  const minRank = Math.min(...ranks);
  const maxRank = Math.max(...ranks);
  if (minRank >= 4) return 'Delivered';
  if (minRank >= 3) return 'Dispatched';
  if (minRank >= 2) return 'Complete';
  if (maxRank >= 1) return 'Preparing';
  return 'Pending';
}

export function buildPublicQrOrderStatus(orderRow, items = [], kitchenRow = null) {
  if (!orderRow) return null;
  const builtItems = (items || []).map((it) => {
    let mods = [];
    if (Array.isArray(it.modifiers)) mods = it.modifiers;
    else if (typeof it.modifiers === 'string' && it.modifiers.trim()) {
      try { mods = JSON.parse(it.modifiers); } catch {}
    }
    return {
      id: it.id || null,
      productId: it.productId,
      productName: it.productName,
      quantity: Number(it.quantity || 1),
      price: Number(it.price || 0),
      modifiers: Array.isArray(mods) ? mods : [],
      instructions: it.instructions || '',
      kitchenStatus: normalizeQrKitchenStatus(it.kitchenStatus),
      kitchenUpdatedAt: it.kitchenUpdatedAt || null
    };
  });
  const fallbackKStatus = (kitchenRow && kitchenRow.status)
    || (orderRow.status === 'Completed' ? 'Delivered' : 'Pending');
  const kitchenStatus = builtItems.length > 0
    ? deriveQrOrderKitchenStatus(builtItems, fallbackKStatus)
    : normalizeQrKitchenStatus(fallbackKStatus);
  return {
    id: orderRow.id,
    tokenNumber: Number(orderRow.tokenNumber || 0),
    kotNumber: (kitchenRow && kitchenRow.kotNumber) || null,
    tableName: orderRow.tableName,
    store: orderRow.store,
    customerName: orderRow.customerName,
    subtotal: Number(orderRow.subtotal || 0),
    tax: Number(orderRow.tax || 0),
    grandTotal: Number(orderRow.grandTotal || 0),
    status: orderRow.status,
    kitchenStatus,
    paymentStatus: orderRow.paymentStatus || 'Pending',
    paymentMethod: orderRow.paymentMethod || 'Unpaid',
    date: orderRow.date,
    time: orderRow.time,
    items: builtItems
  };
}
