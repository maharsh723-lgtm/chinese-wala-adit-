// Shared D1 query helpers, domain matchers, menu helpers, and request/response utilities
import {
  formatReservationLocalTime,
  isReservationAlertDue,
  maskReservationPhone
} from './security/reservationValidator.js';

export function cleanParam(val) {
  return val === undefined ? null : val;
}

export function cleanParams(params = []) {
  return params.map(cleanParam);
}

export async function dbAll(db, sql, params = []) {
  const stmt = db.prepare(sql);
  const res = params.length > 0 ? await stmt.bind(...cleanParams(params)).all() : await stmt.all();
  return (res && res.results) || [];
}

export async function dbFirst(db, sql, params = []) {
  const stmt = db.prepare(sql);
  return params.length > 0 ? await stmt.bind(...cleanParams(params)).first() : await stmt.first();
}

export async function dbRun(db, sql, params = []) {
  const stmt = db.prepare(sql);
  return params.length > 0 ? await stmt.bind(...cleanParams(params)).run() : await stmt.run();
}

export async function dbBatch(db, statements = []) {
  if (!statements.length) return [];
  const prepared = statements.map(({ sql, params = [] }) => {
    const stmt = db.prepare(sql);
    return params.length > 0 ? stmt.bind(...cleanParams(params)) : stmt;
  });
  return db.batch(prepared);
}

export function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function getIstDateTime() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60000);
  const iso = ist.toISOString();
  return {
    dateStr: iso.split('T')[0],
    timeStr: iso.split('T')[1].split('.')[0],
    isoNow: now.toISOString()
  };
}

export function logStructured(level, event, details = {}) {
  try {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...details });
    if (level === 'error') console.error(line);
    else console.log(line);
  } catch {
    // ignore logging failure
  }
}

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

export function sendText(res, statusCode, content, contentType, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(content);
}

export function parseRequestUrl(req) {
  const rawUrl = req.url || '/';
  const u = new URL(rawUrl, 'http://localhost');
  const query = {};
  for (const [k, v] of u.searchParams.entries()) {
    query[k] = v;
  }
  return {
    pathname: u.pathname.replace(/\/+$/, '') || '/',
    query
  };
}

export async function parseIncomingRequestBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return { body: {}, file: null, rawBody: '' };
  }

  let rawBuf = null;
  if (Buffer.isBuffer(req.body) || req.body instanceof Uint8Array) {
    rawBuf = Buffer.from(req.body);
  } else if (typeof req.body === 'string') {
    rawBuf = Buffer.from(req.body, 'utf8');
  } else if (req.body !== undefined && req.body !== null && typeof req.body === 'object') {
    const rawStr = typeof req.rawBody === 'string' ? req.rawBody : (Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : JSON.stringify(req.body));
    return { body: req.body, file: req.file || null, rawBody: rawStr };
  } else if (req && typeof req[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let totalBytes = 0;
    const MAX_BODY_BYTES = 16 * 1024 * 1024;
    for await (const chunk of req) {
      const bufChunk = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += bufChunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        const err = new Error('Request payload exceeds maximum allowed size.');
        err.statusCode = 413;
        throw err;
      }
      chunks.push(bufChunk);
    }
    rawBuf = Buffer.concat(chunks);
  }

  if (!rawBuf || !rawBuf.length) {
    return { body: {}, file: null, rawBody: '' };
  }

  const contentType = String((req.headers && (req.headers['content-type'] || req.headers['Content-Type'])) || '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    const webReq = new Request('http://local/upload', {
      method: 'POST',
      headers: { 'content-type': req.headers['content-type'] || req.headers['Content-Type'] },
      body: rawBuf
    });
    const form = await webReq.formData();
    const fields = {};
    let uploadedFile = null;
    for (const [key, value] of form.entries()) {
      if (value && typeof value === 'object' && typeof value.arrayBuffer === 'function') {
        const ab = await value.arrayBuffer();
        uploadedFile = {
          fieldname: key,
          originalname: value.name || 'upload',
          mimetype: value.type || 'application/octet-stream',
          size: value.size || ab.byteLength,
          buffer: Buffer.from(ab)
        };
      } else {
        fields[key] = value;
      }
    }
    return { body: fields, file: uploadedFile };
  }

  const rawText = rawBuf.toString('utf8');
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(rawText);
    const out = {};
    for (const [k, v] of params.entries()) out[k] = v;
    return { body: out, file: null, rawBody: rawText };
  }

  try {
    return { body: JSON.parse(rawText), file: null, rawBody: rawText };
  } catch {
    return { body: { raw: rawText }, file: null, rawBody: rawText };
  }
}

export function getEstimatedUnitCost(label, category, unit) {
  const name = (label || '').toLowerCase().trim();
  if (name.includes('milk')) return 0.06;
  if (name.includes('coffee')) return 1.2;
  if (name.includes('tea')) return 0.4;
  if (name.includes('burger bun') || name.includes('bun')) return 10.0;
  if (name.includes('veg patty') || name.includes('patty')) return 15.0;
  if (name.includes('bread')) return 4.0;
  if (name.includes('maggie') || name.includes('noodle')) return 12.0;
  if (name.includes('fries') || name.includes('french fries')) return 0.15;
  if (name.includes('dahi') || name.includes('curd')) return 0.08;
  if (name.includes('pani puri')) return 1.5;
  if (name.includes('papdi')) return 1.0;
  if (name.includes('tokari') || name.includes('tokri')) return 8.0;
  if (name.includes('tikki')) return 6.0;
  if (name.includes('bhatura') || name.includes('bhature')) return 7.0;
  if (name.includes('dish') || name.includes('bowl') || name.includes('spoon') || name.includes('plate')) return 2.5;
  if (name.includes('chatny') || name.includes('chutney') || name.includes('sauce') || name.includes('sonth') || name.includes('sotha')) return 0.08;
  if (name.includes('sev') || name.includes('namkeen') || name.includes('bhujiya') || name.includes('bundi') || name.includes('namkin')) return 0.18;
  if (name.includes('masala') || name.includes('powder') || name.includes('amchur') || name.includes('haldi') || name.includes('mirchi')) return 0.25;
  if (name.includes('jira') || name.includes('hing') || name.includes('ajvain')) return 0.45;
  if (name.includes('namak') || name.includes('salt') || name.includes('baking')) return 0.03;
  if (name.includes('maida') || name.includes('atta') || name.includes('flour') || name.includes('suji')) return 0.04;
  if (name.includes('chana') || name.includes('mung') || name.includes('moth') || name.includes('dal') || name.includes('mater')) return 0.1;
  if (name.includes('aloo') || name.includes('aaloo') || name.includes('potato')) return 0.025;
  if (name.includes('onion') || name.includes('laccha')) return 0.034;
  if (name.includes('mirchi') || name.includes('mircha') || name.includes('chilli')) return 0.06;
  if (name.includes('oil') || name.includes('ghee')) return 0.14;
  if (name.includes('nimbu') || name.includes('lemon')) return 0.1;
  if (name.includes('dhaniya') || name.includes('dhanya') || name.includes('dhaniy') || name.includes('garnice') || name.includes('garnish') || name.includes('palak') || name.includes('annar') || name.includes('anar')) return 0.08;
  if (name.includes('bura') || name.includes('sugar')) return 0.05;
  if (name.includes('aachar') || name.includes('pickle')) return 0.12;

  const cat = (category || '').toLowerCase();
  const u = (unit || '').toLowerCase();
  if (cat.includes('bread') || u === 'piece') return 10.0;
  if (cat.includes('frozen')) return 15.0;
  if (cat.includes('sauce') || cat.includes('spread')) return 0.08;
  if (cat.includes('dairy')) return 0.08;
  if (cat.includes('produce')) return 0.04;
  if (cat.includes('packaging')) return 2.5;
  return 10.0;
}

const LEGACY_GENERIC_MENU_IMAGES = new Set([
  '',
  'https://badikatori.in/samosa.jpg',
  'https://badikatori.in/paratha-aloo.jpg',
  'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?q=80&w=300&auto=format&fit=crop',
  '/images/indian_breakfast_items.jpg',
  '/images/bombay_grilled_sandwich.jpg',
  '/images/gujarati_thali.jpg',
  '/images/aloo_tikki_burger.jpg',
  '/images/cold_coffee_chai.jpg',
  '/images/dry_manchurian.jpg',
  '/images/peri_peri_fries.jpg',
  '/images/supreme_garlic_bread.jpg',
  '/images/steamed_veg_momos.jpg',
  '/images/hakka_noodles.jpg',
  '/images/cheesy_veg_pizza.jpg',
  '/images/veg_fried_rice.jpg'
]);

export function resolveMenuItemImage(name, category = '', providedImage = '') {
  const custom = typeof providedImage === 'string' ? providedImage.trim() : '';
  if (custom && !LEGACY_GENERIC_MENU_IMAGES.has(custom) && !custom.startsWith('https://images.unsplash.com/')) {
    return custom;
  }

  const n = String(name || '').toLowerCase();
  const c = String(category || '').toLowerCase();

  if (n.includes('pepsi')) return '/images/pepsi_cola.jpg';
  if (n.includes('mountain dew')) return '/images/mountain_dew.jpg';
  if (n.includes('7 up') || n.includes('7up')) return '/images/seven_up.jpg';
  if (n.includes('cold coffee')) return '/images/cold_coffee.jpg';
  if (n.includes('bournvita') && n.includes('cold')) return '/images/cold_coffee_chai.jpg';
  if (n.includes('bournvita')) return '/images/bournvita_chocolate_milk.jpg';
  if (n.includes('coffee')) return '/images/hot_coffee.jpg';
  if (n.includes('chai') || n.includes('tea')) return '/images/masala_chai.jpg';
  if (n.includes('paratha')) return '/images/aloo_paratha.jpg';
  if (n.includes('thepla')) return '/images/gujarati_thepla.jpg';
  if (n.includes('roti') || n.includes('chapati') || n.includes('phulka')) return '/images/phulka_roti.jpg';
  if (n.includes('subji') || n.includes('sabji') || n.includes('shaak')) return '/images/gujarati_subji.jpg';
  if (n.includes('thali') || c.includes('thali')) return '/images/gujarati_thali.jpg';
  if (n.includes('pauva') || n.includes('poha')) return '/images/bataka_pauva.jpg';
  if (n.includes('khamani') || n.includes('khaman')) return '/images/sev_khamani.jpg';
  if (n.includes('samosa')) return '/images/samosa.jpg';
  if (n.includes('bread butter') && n.includes('cheese')) return '/images/bread_butter_cheese.jpg';
  if (n.includes('bread butter')) return '/images/bread_butter_jam.jpg';
  if (n.includes('puff') && (n.includes('cheese') || n.includes('sev'))) return '/images/sev_cheese_puff.jpg';
  if (n.includes('puff') && (n.includes('punjabi') || n.includes('chinese'))) return '/images/indian_breakfast_items.jpg';
  if (n.includes('puff')) return '/images/veg_puff.jpg';
  if (n.includes('momo') && (n.includes('fry') || n.includes('fried') || n.includes('cheese'))) return '/images/fried_momos.jpg';
  if (n.includes('momo')) return '/images/steamed_veg_momos.jpg';
  if (n.includes('fries') && n.includes('cheese')) return '/images/cheese_fries.jpg';
  if (n.includes('fries') && (n.includes('salty') || n.includes('salted') || n.includes('classic') || n.includes('plain'))) return '/images/salted_fries.jpg';
  if (n.includes('fries')) return '/images/peri_peri_fries.jpg';
  if (n.includes('garlic bread') && n.includes('plain')) return '/images/plain_garlic_bread.jpg';
  if (n.includes('garlic bread') && n.includes('supreme')) return '/images/supreme_garlic_bread.jpg';
  if (n.includes('garlic bread')) return '/images/cheese_chilli_garlic_bread.jpg';
  if (n.includes('sandwich') && n.includes('paneer')) return '/images/tandoori_paneer_sandwich.jpg';
  if (n.includes('sandwich') && (n.includes('corn') || n.includes('cheese chilli') || n.includes('crunchy'))) return '/images/cheese_corn_sandwich.jpg';
  if (n.includes('sandwich') && (n.includes('veg. sandwich') || n.includes('veg sandwich') || n.includes('veg. cheese') || n.includes('club'))) return '/images/veg_club_sandwich.jpg';
  if (n.includes('sandwich')) return '/images/bombay_grilled_sandwich.jpg';
  if (n.includes('pizza') && n.includes('corn')) return '/images/corn_pizza.jpg';
  if (n.includes('pizza') && (n.includes('paneer') || n.includes('tandoori'))) return '/images/paneer_makhani_pizza.jpg';
  if (n.includes('pizza') && (n.includes('double cheese') || n.includes('butter garlic'))) return '/images/double_cheese_pizza.jpg';
  if (n.includes('pizza') && (n.includes('mexican') || n.includes('spicy') || n.includes('pari') || n.includes('country') || n.includes('eggzotic') || n.includes('eggsotic'))) return '/images/mexican_spicy_pizza.jpg';
  if (n.includes('pizza')) return '/images/cheesy_veg_pizza.jpg';
  if (n.includes('burger') && n.includes('mexican')) return '/images/mexican_burger.jpg';
  if (n.includes('burger')) return '/images/aloo_tikki_burger.jpg';
  if (n.includes('noodles') && n.includes('manchurian')) return '/images/manchurian_noodles.jpg';
  if (n.includes('noodles') && n.includes('paneer')) return '/images/paneer_noodles.jpg';
  if (n.includes('noodles') && n.includes('singap')) return '/images/singapori_noodles.jpg';
  if (n.includes('noodles') && (n.includes('schezwan') || n.includes('hyderabadi') || n.includes('hong kong'))) return '/images/schezwan_noodles.jpg';
  if (n.includes('noodles') || n.includes('chowmein')) return '/images/hakka_noodles.jpg';
  if (n.includes('rice') && n.includes('manchurian')) return '/images/manchurian_rice.jpg';
  if (n.includes('rice') && (n.includes('paneer') || n.includes('hyderabadi'))) return '/images/paneer_fried_rice.jpg';
  if (n.includes('rice') && (n.includes('schezwan') || n.includes('singap'))) return '/images/schezwan_fried_rice.jpg';
  if (n.includes('rice')) return '/images/veg_fried_rice.jpg';
  if (n.includes('paneer chilli') || n.includes('chilli paneer')) return '/images/paneer_chilli.jpg';
  if (n.includes('honey chilli')) return '/images/honey_chilli_potato.jpg';
  if (n.includes('chinese bhel')) return '/images/chinese_bhel.jpg';
  if (n.includes('bhel')) return '/images/bombay_bhel.jpg';
  if (n.includes('manchurian')) return '/images/dry_manchurian.jpg';

  if (c.includes('noodle')) return '/images/hakka_noodles.jpg';
  if (c.includes('rice')) return '/images/veg_fried_rice.jpg';
  if (c.includes('starter')) return '/images/dry_manchurian.jpg';
  if (c.includes('fries')) return '/images/peri_peri_fries.jpg';
  if (c.includes('momo')) return '/images/steamed_veg_momos.jpg';
  if (c.includes('drink') || c.includes('beverage')) return '/images/pepsi_cola.jpg';
  if (c.includes('chai') || c.includes('coffee')) return '/images/masala_chai.jpg';
  if (c.includes('breakfast') || c.includes('snack')) return '/images/bataka_pauva.jpg';
  if (c.includes('pizza')) return '/images/cheesy_veg_pizza.jpg';
  if (c.includes('burger')) return '/images/aloo_tikki_burger.jpg';
  if (c.includes('sandwich')) return '/images/bombay_grilled_sandwich.jpg';
  if (c.includes('garlic bread')) return '/images/supreme_garlic_bread.jpg';
  if (c.includes('thali')) return '/images/gujarati_thali.jpg';

  return '/images/paneer_chilli.jpg';
}

export function matchIngredientToInventory(ingName, storeInventory) {
  const cleanIng = String(ingName || '').toLowerCase().trim();
  const map = {
    'sesame bun': 'Whopper Sesame Buns',
    'veg whopper patty': 'Veg Whopper Patty',
    'mayonnaise sauce': 'Mayonnaise Sauce',
    'iceberg lettuce': 'Iceberg Lettuce',
    'long glazed bun': 'Long Glazed Bun',
    'royale paneer patty': 'Royale Paneer Patty',
    'shredded iceberg lettuce': 'Shredded Iceberg Lettuce',
    'royale mint sauce': 'Royale Mint Sauce',
    'plain bun': 'Plain Bun',
    'cheeseburger patty (2oz)': 'Cheeseburger Patty (2oz)',
    'cheeseburger patty': 'Cheeseburger Patty (2oz)',
    'cheeseburger patties': 'Cheeseburger Patty (2oz)',
    'cheddar cheese slices': 'Cheddar Cheese Slices',
    'cheese slices': 'Cheddar Cheese Slices',
    'cheese slice': 'Cheddar Cheese Slices',
    'tandoori mayo sauce': 'Tandoori Mayo Sauce',
    paneer: 'Paneer cubes',
    'paneer cubes': 'Paneer cubes',
    'chicken chunks': 'Chicken chunks',
    chicken: 'Chicken chunks',
    spices: 'Marination spices',
    'marination spices': 'Marination spices',
    'basmati rice': 'Basmati Rice',
    rice: 'Basmati Rice',
    'dosa batter': 'Dosa Batter',
    'potato masala': 'Potato Masala',
    'butter gravy': 'Butter Gravy',
    'chicken patties': 'Raw Chicken Patties (Whopper)',
    'raw chicken patties (whopper)': 'Raw Chicken Patties (Whopper)',
    'black urad lentils': 'Black Urad Lentils',
    'fresh cream & butter': 'Fresh Cream & Butter',
    'khoya balls': 'Khoya balls',
    'sugar syrup': 'Sugar Syrup',
    'veggie balls': 'Veggie balls',
    'manchurian sauce': 'Manchurian Sauce',
    'chhena balls': 'Chhena balls',
    'light sugar syrup': 'Light Sugar Syrup',
    'chicken pieces': 'Chicken chunks'
  };

  if (map[cleanIng]) {
    const mappedLabel = map[cleanIng].toLowerCase();
    const found = storeInventory.find((inv) => String(inv.label || '').toLowerCase() === mappedLabel);
    if (found) return found;
  }

  for (const inv of storeInventory) {
    const labelLower = String(inv.label || '').toLowerCase();
    if (labelLower === cleanIng || labelLower.includes(cleanIng) || cleanIng.includes(labelLower)) {
      return inv;
    }
  }

  const firstWord = cleanIng.split(' ')[0];
  if (firstWord && firstWord.length > 2) {
    for (const inv of storeInventory) {
      if (String(inv.label || '').toLowerCase().includes(firstWord)) {
        return inv;
      }
    }
  }
  return null;
}

export function parseMenuPriceValue(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= 50000 ? Math.round(raw * 100) / 100 : null;
  }
  const str = String(raw == null ? '' : raw).trim();
  if (!str) return null;
  const cleaned = str.replace(/(?:₹|rs\.?|inr|¹|\ufffd|\/-)/gi, '').replace(/^\?\s*/, '').replace(/,/g, '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 && num <= 50000 ? Math.round(num * 100) / 100 : null;
}

export function normalizeMenuSegment(rawSeg, knownSegments = [], fallback = 'General') {
  const clean = String(rawSeg || '').replace(/[:\-–—]+$/, '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length < 2 || clean.length > 48) return fallback;
  const found = knownSegments.find((k) => String(k).toLowerCase() === clean.toLowerCase());
  if (found) return found;
  if (/^[A-Z0-9\s&/-]+$/.test(clean) && /[A-Z]/.test(clean)) {
    return clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  return clean;
}

export function detectMenuVegFlag(rawVeg, itemName = '', category = '') {
  const vegStr = String(rawVeg == null ? '' : rawVeg).trim().toLowerCase();
  if (vegStr) {
    if (vegStr === '0' || vegStr === 'false' || vegStr === 'no' || vegStr === 'nv' || /non[\s-]?veg|egg|chicken|mutton|fish|prawn/i.test(vegStr)) {
      return 0;
    }
    if (vegStr === '1' || vegStr === 'true' || vegStr === 'yes' || /\bveg\b/i.test(vegStr)) {
      return 1;
    }
  }
  const combined = `${itemName} ${category}`;
  if (/\b(chicken|egg|eggs|omelette|omlet|mutton|fish|prawn|prawns|shrimp|crab|keema|lamb|non[\s-]?veg)\b/i.test(combined)) {
    return 0;
  }
  return 1;
}

export function isIgnoredMenuLine(text) {
  const clean = String(text || '').trim();
  if (!clean || !/[a-zA-Z]{2,}/.test(clean)) return true;
  if (/^(total|sub\s*total|grand\s*total|gst|cgst|sgst|tax|discount|round\s*off|net\s*amount|bill\s*amount|s\.?\s*no|sr\.?\s*no|item\s*name|food\s*item|description|particulars|price|rate|amount)$/i.test(clean)) {
    return true;
  }
  if (/(gstin|invoice|thank\s+you|visit\s+again|www\.|http:\/\/|https:\/\/|@gmail|@yahoo|^page\s+\d+)/i.test(clean)) {
    return true;
  }
  return false;
}

function splitCsvLine(line, delimiter = ',') {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function parseCsvOrTextMenu(text, knownSegments = []) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];

  const first = lines[0];
  const delimiter = first.includes('\t') ? '\t' : ',';
  const rows = lines.map((l) => splitCsvLine(l, delimiter));

  let headerIdx = -1;
  let colName = 0;
  let colPrice = 1;
  let colCat = -1;
  let colVeg = -1;

  for (let r = 0; r < Math.min(rows.length, 5); r++) {
    const lower = rows[r].map((c) => c.toLowerCase().trim());
    const nIdx = lower.findIndex((c) => /^(item|item name|name|dish|product|food item|menu item)$/.test(c));
    const pIdx = lower.findIndex((c) => /^(price|rate|mrp|cost|amount)$/.test(c));
    if (nIdx !== -1 && pIdx !== -1) {
      headerIdx = r;
      colName = nIdx;
      colPrice = pIdx;
      colCat = lower.findIndex((c) => /^(category|segment|group|section)$/.test(c));
      colVeg = lower.findIndex((c) => /^(veg|isveg|type|diet)$/.test(c));
      break;
    }
  }

  const results = [];
  let currentSegment = 'General';
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const cells = rows[r];
    if (cells.length >= 2) {
      const name = String(cells[colName] || '').trim();
      const price = parseMenuPriceValue(cells[colPrice]);
      if (name && !isIgnoredMenuLine(name) && price !== null) {
        const cat = colCat >= 0 && cells[colCat]
          ? normalizeMenuSegment(cells[colCat], knownSegments, currentSegment)
          : currentSegment;
        const veg = detectMenuVegFlag(colVeg >= 0 ? cells[colVeg] : '', name, cat);
        results.push({ name, category: cat, price, isVeg: veg });
        continue;
      }
    }
    const rawLine = lines[r].trim();
    const match = rawLine.match(/^(.+?)\s+(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s*(?:\/-)?$/i);
    if (match) {
      const name = match[1].trim();
      const price = parseMenuPriceValue(match[2]);
      if (name && !isIgnoredMenuLine(name) && price !== null) {
        results.push({
          name,
          category: currentSegment,
          price,
          isVeg: detectMenuVegFlag('', name, currentSegment)
        });
        continue;
      }
    }
    if (cells.length === 1 && rawLine.length <= 48 && !isIgnoredMenuLine(rawLine) && parseMenuPriceValue(rawLine) === null) {
      currentSegment = normalizeMenuSegment(rawLine, knownSegments, currentSegment);
    }
  }
  return results;
}

export function finalizeParsedImportCandidates(rawItems, existingProducts = []) {
  const existingMap = new Map();
  existingProducts.forEach((p) => {
    if (p && p.name) existingMap.set(String(p.name).trim().toLowerCase(), p);
  });

  const seen = new Set();
  const deduped = [];
  rawItems.forEach((item, idx) => {
    const cleanName = String(item.name || '').replace(/\s+/g, ' ').trim();
    const cleanCat = String(item.category || 'General').replace(/\s+/g, ' ').trim() || 'General';
    const priceNum = parseMenuPriceValue(item.price);
    if (!cleanName || priceNum === null) return;
    const dedupKey = `${cleanName.toLowerCase()}::${cleanCat.toLowerCase()}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);

    const existing = existingMap.get(cleanName.toLowerCase());
    deduped.push({
      tempId: `imp-${Date.now()}-${idx}`,
      name: cleanName,
      category: cleanCat,
      price: priceNum,
      isVeg: item.isVeg === 0 ? 0 : 1,
      selected: true,
      isExisting: Boolean(existing),
      existingId: existing ? existing.id : null,
      existingPrice: existing ? Number(existing.price || 0) : null,
      existingCategory: existing ? existing.category : null
    });
  });

  return deduped;
}

export async function processDueReservationAlertsD1(db, storeFilter = null, nowMs = Date.now()) {
  const triggered = [];
  if (!db) return triggered;
  try {
    const rows = storeFilter && storeFilter !== 'All'
      ? await dbAll(
          db,
          "SELECT * FROM table_reservations WHERE status = 'Confirmed' AND alert15Sent = 0 AND store = ?",
          [storeFilter]
        ).catch(() => [])
      : await dbAll(
          db,
          "SELECT * FROM table_reservations WHERE status = 'Confirmed' AND alert15Sent = 0"
        ).catch(() => []);
    const nowIso = new Date(nowMs).toISOString();
    for (const row of rows) {
      const check = isReservationAlertDue(row, nowMs);
      if (!check.due) continue;
      const upd = await dbRun(
        db,
        "UPDATE table_reservations SET alert15Sent = 1, alert15SentAt = ?, updatedAt = ? WHERE id = ? AND alert15Sent = 0",
        [nowIso, nowIso, row.id]
      ).catch(() => null);
      const changed = Number((upd && upd.meta && upd.meta.changes) || (upd && upd.changes) || 0);
      if (changed !== 1) continue;
      const minsText = check.minutesLeft <= 1 ? 'starting now' : `in ${check.minutesLeft} min`;
      const formattedTime = formatReservationLocalTime(row.reservationTime);
      const maskedPhone = maskReservationPhone(row.customerPhone, false);
      const title = `Table Reservation Alert (${row.tableName})`;
      const message = `${row.customerName} (${maskedPhone}) reserved ${row.tableName} for ${formattedTime} (${minsText}, ${Number(row.partySize || 2)} pax).`;
      await dbRun(
        db,
        'INSERT INTO notifications (id, title, message, timestamp, role, store, isRead) VALUES (?, ?, ?, ?, ?, ?, 0)',
        [`notif-resv-${crypto.randomUUID()}`, title, message, nowIso, 'employee', row.store]
      ).catch(() => {});
      triggered.push({
        id: row.id,
        tableName: row.tableName,
        store: row.store,
        customerName: row.customerName,
        customerPhone: maskedPhone,
        reservationTime: row.reservationTime,
        partySize: Number(row.partySize || 2),
        minutesLeft: check.minutesLeft,
        title,
        message,
        alert15SentAt: nowIso
      });
    }
  } catch {}
  return triggered;
}

export async function syncTableStatusAfterFreeD1(db, tableName, store) {
  if (!db || !tableName || !store) return 'Available';
  const activeOrd = await dbFirst(
    db,
    "SELECT COUNT(*) as cnt FROM pos_orders WHERE status = 'Active' AND lower(tableName) = lower(?) AND store = ?",
    [tableName, store]
  ).catch(() => null);
  if (activeOrd && Number(activeOrd.cnt || 0) > 0) {
    await dbRun(db, "UPDATE pos_tables SET status = 'Occupied' WHERE lower(name) = lower(?) AND store = ?", [tableName, store]);
    return 'Occupied';
  }
  const cutoffIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const upcomingResv = await dbFirst(
    db,
    "SELECT COUNT(*) as cnt FROM table_reservations WHERE status = 'Confirmed' AND lower(tableName) = lower(?) AND store = ? AND reservationTime >= ?",
    [tableName, store, cutoffIso]
  ).catch(() => null);
  const nextStatus = upcomingResv && Number(upcomingResv.cnt || 0) > 0 ? 'Reserved' : 'Available';
  await dbRun(db, 'UPDATE pos_tables SET status = ? WHERE lower(name) = lower(?) AND store = ?', [nextStatus, tableName, store]);
  return nextStatus;
}
