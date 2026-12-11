/**
 * Standalone Mobile Customer QR Menu & Self-Ordering Client.
 * Used identically by Vite/Express (/menu -> menu.html) and Next.js/Cloudflare (/menu -> app/menu/page.js).
 */

const CATEGORY_DISPLAY_ORDER = [
  'Chinese Starters',
  'Noodles',
  'Rice',
  'Momos',
  'French Fries',
  'Burger',
  'Pizza',
  'Sandwich',
  'Garlic Bread',
  'Gujarati Thali',
  'Breakfast',
  'Chai Coffee',
  'Cold Drinks'
];

function escapeHtml(val) {
  return String(val == null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '/chinese_wala_logo.svg';
  if (s.startsWith('/') || s.startsWith('data:image/')) return s;
  return '/chinese_wala_logo.svg';
}

function getApiBase() {
  if (typeof window === 'undefined') return '';
  if (window.location.port && ['5173', '5174', '4173'].includes(window.location.port)) {
    return `${window.location.protocol}//${window.location.hostname}:3000`;
  }
  return '';
}

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `qrik-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function slugifyCat(name) {
  return String(name || 'general')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function orderCategoriesForDineIn(cats = []) {
  const rankMap = new Map(CATEGORY_DISPLAY_ORDER.map((c, idx) => [c.toLowerCase(), idx]));
  return [...cats].sort((a, b) => {
    const rA = rankMap.has(a.toLowerCase()) ? rankMap.get(a.toLowerCase()) : 999;
    const rB = rankMap.has(b.toLowerCase()) ? rankMap.get(b.toLowerCase()) : 999;
    if (rA !== rB) return rA - rB;
    return a.localeCompare(b);
  });
}

export function initQrMenuPage() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const root = document.getElementById('qrMenuRoot');
  if (!root) return;
  document.documentElement.classList.add('qr-menu-html');
  document.body.classList.add('qr-menu-body');
  if (root.dataset.qrBound === 'true') return;
  root.dataset.qrBound = 'true';

  const API_BASE = getApiBase();
  const params = new URLSearchParams(window.location.search || '');
  const tableToken = (params.get('t') || params.get('token') || '').trim();

  const ordersStorageKey = tableToken ? `cw_qr_orders_${tableToken}` : '';
  const legacyOrdersStorageKey = tableToken ? `cw_qr_orders_${tableToken.slice(0, 16)}` : '';
  const cartStorageKey = tableToken ? `cw_qr_cart_${tableToken}` : '';
  const guestStorageKey = 'cw_qr_guest_details';

  const state = {
    loading: true,
    error: '',
    menu: null,
    orderedCats: [],
    categoryCounts: new Map(),
    search: '',
    vegOnly: false,
    popularOnly: false,
    category: 'All',
    cart: [], // [{ cartKey, productId, productName, unitPrice, quantity, modifiers, instructions, image }]
    customizeProduct: null,
    catIndexOpen: false,
    cartOpen: false,
    trackerOpen: false,
    sessionSettled: false,
    submitting: false,
    submitError: '',
    guestName: '',
    guestPhone: '',
    orderNotes: '',
    pendingIdemKey: null,
    trackedOrders: [], // [{ id, orderViewToken, summary }]
    tableActiveOrders: [], // PII-free active orders fetched from server for this table
    toastMsg: '',
    toastTimer: null,
    pollTimer: null
  };

  try {
    const savedGuest = JSON.parse(localStorage.getItem(guestStorageKey) || 'null');
    if (savedGuest && typeof savedGuest === 'object') {
      state.guestName = String(savedGuest.name || '');
      state.guestPhone = String(savedGuest.phone || '');
    }
  } catch {}

  try {
    if (ordersStorageKey) {
      let savedOrders = JSON.parse(localStorage.getItem(ordersStorageKey) || 'null');
      if (!Array.isArray(savedOrders) && legacyOrdersStorageKey) {
        const fromLegacyLocal = JSON.parse(localStorage.getItem(legacyOrdersStorageKey) || 'null');
        const fromLegacySession = JSON.parse(sessionStorage.getItem(legacyOrdersStorageKey) || 'null');
        savedOrders = Array.isArray(fromLegacyLocal) ? fromLegacyLocal : (Array.isArray(fromLegacySession) ? fromLegacySession : []);
      }
      if (Array.isArray(savedOrders)) {
        const dedup = new Map();
        savedOrders.forEach((o) => {
          if (o && o.id && o.orderViewToken) dedup.set(String(o.id), o);
        });
        state.trackedOrders = Array.from(dedup.values());
      }
    }
  } catch {}

  try {
    if (cartStorageKey) {
      const savedCart = JSON.parse(localStorage.getItem(cartStorageKey) || '[]');
      if (Array.isArray(savedCart)) {
        state.cart = savedCart.filter((c) => c && c.productId && Number(c.quantity) > 0);
      }
    }
  } catch {}

  function showToast(msg) {
    state.toastMsg = String(msg || '');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    renderToast();
    state.toastTimer = setTimeout(() => {
      state.toastMsg = '';
      renderToast();
    }, 2600);
  }

  function clearPersistentTableSession() {
    try {
      if (ordersStorageKey) localStorage.removeItem(ordersStorageKey);
      if (legacyOrdersStorageKey) {
        localStorage.removeItem(legacyOrdersStorageKey);
        sessionStorage.removeItem(legacyOrdersStorageKey);
      }
      if (cartStorageKey) localStorage.removeItem(cartStorageKey);
    } catch {}
  }

  function persistTrackedOrders() {
    try {
      if (!ordersStorageKey) return;
      const activeOnly = state.trackedOrders.filter(
        (o) => o && o.id && o.orderViewToken && (!o.summary || o.summary.status === 'Active')
      );
      if (activeOnly.length > 0) {
        localStorage.setItem(ordersStorageKey, JSON.stringify(activeOnly.slice(-20)));
      } else {
        localStorage.removeItem(ordersStorageKey);
        if (legacyOrdersStorageKey) {
          localStorage.removeItem(legacyOrdersStorageKey);
          sessionStorage.removeItem(legacyOrdersStorageKey);
        }
      }
    } catch {}
  }

  function persistCart() {
    try {
      if (!cartStorageKey) return;
      if (state.cart.length > 0) {
        localStorage.setItem(cartStorageKey, JSON.stringify(state.cart.slice(0, 50)));
      } else {
        localStorage.removeItem(cartStorageKey);
      }
    } catch {}
  }

  function persistGuestDetails() {
    try {
      localStorage.setItem(
        guestStorageKey,
        JSON.stringify({ name: state.guestName.trim(), phone: state.guestPhone.trim() })
      );
    } catch {}
  }

  function findSimpleCartIdx(productId) {
    return state.cart.findIndex(
      (c) => String(c.productId) === String(productId) && (!c.modifiers || c.modifiers.length === 0) && !c.instructions
    );
  }

  function getProductTotalQty(productId) {
    return state.cart
      .filter((c) => String(c.productId) === String(productId))
      .reduce((acc, c) => acc + c.quantity, 0);
  }

  function getCartTotals() {
    let subtotal = 0;
    let count = 0;
    for (const item of state.cart) {
      subtotal += (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
      count += Number(item.quantity) || 0;
    }
    return {
      count,
      subtotal: Math.round(subtotal * 100) / 100
    };
  }

  function buildProductCtaHtml(productId, compact = false) {
    const qty = getProductTotalQty(productId);
    const idAttr = escapeHtml(productId);
    if (qty > 0) {
      return `
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${idAttr}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${qty}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${idAttr}" aria-label="Increase quantity">+</button>
        </div>
      `;
    }
    return `<button type="button" class="qr-add-btn ${compact ? 'qr-add-btn-sm' : ''}" data-qr-add="${idAttr}">ADD +</button>`;
  }

  // Updates ONLY affected product CTA controls + floating cart dock in-place (zero scroll jump or image flicker)
  function syncProductAndDockUi(productId) {
    persistCart();
    if (productId !== undefined && productId !== null) {
      const targetId = String(productId);
      root.querySelectorAll('[data-dish-cta]').forEach((slot) => {
        if (slot.getAttribute('data-dish-cta') === targetId) {
          const compact = slot.getAttribute('data-cta-compact') === '1';
          slot.innerHTML = buildProductCtaHtml(targetId, compact);
        }
      });
    }
    renderDock();
  }

  function addSimpleItem(productId) {
    if (!state.menu || !Array.isArray(state.menu.products)) return;
    const prod = state.menu.products.find((p) => String(p.id) === String(productId));
    if (!prod) return;
    const idx = findSimpleCartIdx(prod.id);
    if (idx >= 0) {
      state.cart[idx].quantity = Math.min(50, state.cart[idx].quantity + 1);
    } else {
      state.cart.push({
        cartKey: `ck-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        productId: prod.id,
        productName: prod.name,
        unitPrice: Number(prod.price) || 0,
        quantity: 1,
        modifiers: [],
        instructions: '',
        image: safeImageUrl(prod.image)
      });
      showToast(`Added ${prod.name}`);
    }
    state.pendingIdemKey = null;
    syncProductAndDockUi(prod.id);
  }

  function decrementProduct(productId) {
    for (let i = state.cart.length - 1; i >= 0; i--) {
      if (String(state.cart[i].productId) === String(productId)) {
        if (state.cart[i].quantity > 1) state.cart[i].quantity -= 1;
        else state.cart.splice(i, 1);
        state.pendingIdemKey = null;
        syncProductAndDockUi(productId);
        return;
      }
    }
  }

  function getDisplayOrders() {
    const byId = new Map();
    for (const entry of state.trackedOrders || []) {
      if (entry && entry.id && entry.summary) {
        byId.set(String(entry.id), { id: entry.id, summary: entry.summary, isSharedTableOrder: false });
      }
    }
    for (const tOrd of state.tableActiveOrders || []) {
      if (tOrd && tOrd.id && !byId.has(String(tOrd.id))) {
        byId.set(String(tOrd.id), { id: tOrd.id, summary: tOrd, isSharedTableOrder: true });
      }
    }
    return Array.from(byId.values());
  }

  async function refreshTrackedOrders({ isInitialBoot = false } = {}) {
    if (!tableToken) return;
    if (state.trackedOrders.length === 0 && state.tableActiveOrders.length === 0) return;

    let changed = false;
    let networkError = false;
    let sawNewlySettled = false;
    const hadAnyOnBoot = isInitialBoot && state.trackedOrders.length > 0;

    if (state.trackedOrders.length > 0) {
      await Promise.all(
        state.trackedOrders.map(async (entry) => {
          try {
            const url = `${API_BASE}/api/public/qr/orders/${encodeURIComponent(entry.id)}?t=${encodeURIComponent(tableToken)}&ot=${encodeURIComponent(entry.orderViewToken)}&_ts=${Date.now()}`;
            const res = await fetch(url);
            if (res.ok) {
              const data = await res.json();
              if (data && data.order) {
                const prevStatus = entry.summary && entry.summary.status;
                if (prevStatus === 'Active' && data.order.status === 'Completed') {
                  sawNewlySettled = true;
                }
                entry.summary = data.order;
                entry._missingOnServer = false;
                changed = true;
              }
            } else if (res.status === 404 || res.status === 403) {
              entry._missingOnServer = true;
              changed = true;
            }
          } catch {
            networkError = true;
          }
        })
      );

      if (!networkError) {
        state.trackedOrders = state.trackedOrders.filter((e) => !e._missingOnServer);
      }

      const activeOrders = state.trackedOrders.filter((o) => o && o.summary && o.summary.status === 'Active');
      const completedOrders = state.trackedOrders.filter((o) => o && o.summary && o.summary.status === 'Completed');

      if (activeOrders.length > 0) {
        state.sessionSettled = false;
        persistTrackedOrders();
      } else if (!networkError) {
        clearPersistentTableSession();
        state.tableActiveOrders = [];
        if (isInitialBoot) {
          state.trackedOrders = [];
          state.sessionSettled = false;
          changed = true;
          if (hadAnyOnBoot && completedOrders.length > 0) {
            showToast('Previous Final Bill was settled. Starting a fresh table session.');
          }
        } else if (state.trackedOrders.length > 0) {
          state.sessionSettled = true;
          if (sawNewlySettled) {
            showToast('Final Bill settled! Thank you for dining with us.');
          }
        }
      }
    } else if (!isInitialBoot && state.tableActiveOrders.length > 0) {
      try {
        const mRes = await fetch(`${API_BASE}/api/public/qr/menu?t=${encodeURIComponent(tableToken)}&_ts=${Date.now()}`);
        if (mRes.ok) {
          const mData = await mRes.json().catch(() => null);
          if (mData && mData.valid) {
            const nextList = Array.isArray(mData.activeTableOrders) ? mData.activeTableOrders : [];
            const sigOf = (list) => JSON.stringify((list || []).map((o) => `${o.id}:${o.status}:${o.kitchenStatus}:${o.grandTotal}:${(o.items || []).map((it) => it.kitchenStatus || '').join(',')}`));
            const prevSig = sigOf(state.tableActiveOrders);
            const nextSig = sigOf(nextList);
            if (prevSig !== nextSig) {
              state.tableActiveOrders = nextList;
              changed = true;
              if (nextList.length === 0) {
                showToast('Final Bill settled! Thank you for dining with us.');
              }
            }
          }
        }
      } catch {}
    }

    if (changed) {
      renderHero();
      if (typeof renderOrderedItemsSummary === 'function') renderOrderedItemsSummary();
      if (state.trackerOpen) renderModals();
    }
  }

  async function submitQrOrder() {
    if (state.submitting || !state.menu || state.cart.length === 0) return;
    const nameInput = document.getElementById('qrGuestNameInput');
    const phoneInput = document.getElementById('qrGuestPhoneInput');
    const notesInput = document.getElementById('qrOrderNotesInput');

    if (nameInput) state.guestName = nameInput.value;
    if (phoneInput) state.guestPhone = phoneInput.value;
    if (notesInput) state.orderNotes = notesInput.value;

    const cleanName = String(state.guestName || '').trim();
    const digitsPhone = String(state.guestPhone || '').replace(/\D/g, '');
    if (cleanName.length < 2) {
      state.submitError = 'Please enter your name (at least 2 characters).';
      renderModals();
      return;
    }
    if (digitsPhone.length < 10) {
      state.submitError = 'Please enter a valid 10-digit mobile number.';
      renderModals();
      return;
    }

    state.submitting = true;
    state.submitError = '';
    if (!state.pendingIdemKey) state.pendingIdemKey = generateIdempotencyKey();
    renderModals();

    try {
      const payload = {
        token: tableToken,
        customerName: cleanName,
        customerPhone: state.guestPhone.trim(),
        notes: String(state.orderNotes || '').trim(),
        items: state.cart.map((c) => ({
          productId: c.productId,
          quantity: c.quantity,
          modifiers: c.modifiers || [],
          instructions: c.instructions || ''
        }))
      };

      const res = await fetch(`${API_BASE}/api/public/qr/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': state.pendingIdemKey
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        throw new Error((data && data.error) || 'Failed to place order. Please try again.');
      }

      persistGuestDetails();
      if (state.sessionSettled) {
        state.trackedOrders = [];
        state.sessionSettled = false;
      }
      state.trackedOrders.unshift({
        id: data.order.id,
        orderViewToken: data.orderViewToken,
        summary: data.order
      });
      persistTrackedOrders();

      const placedItems = state.cart.map((c) => c.productId);
      state.cart = [];
      state.orderNotes = '';
      state.pendingIdemKey = null;
      state.cartOpen = false;
      state.trackerOpen = true;

      for (const pid of placedItems) syncProductAndDockUi(pid);
      renderHero();
      renderOrderedItemsSummary();
      showToast(`${data.order.kotNumber || 'Order'} sent to kitchen!`);
    } catch (err) {
      state.submitError = (err && err.message) || 'Could not submit order.';
    } finally {
      state.submitting = false;
      renderModals();
    }
  }

  function ensureShellMounted() {
    if (document.getElementById('qrHeroSlot')) return;
    root.innerHTML = `
      <div id="qrHeroSlot"></div>
      <div id="qrOrderedItemsSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `;
  }

  function renderHero() {
    const slot = document.getElementById('qrHeroSlot');
    const menu = state.menu;
    if (!slot || !menu) return;
    const displayOrders = getDisplayOrders();
    const trackedCount = displayOrders.length;
    const activeOrders = displayOrders.filter((o) => o && o.summary && o.summary.status === 'Active');
    const activeTotal = activeOrders.reduce((acc, o) => acc + (Number(o.summary && o.summary.grandTotal) || 0), 0);
    const latestActive = activeOrders[0] && activeOrders[0].summary ? activeOrders[0].summary : null;

    let sessionBarHtml = '';
    if (activeOrders.length > 0) {
      const kStatus = latestActive ? String(latestActive.kitchenStatus || 'Pending') : 'Pending';
      sessionBarHtml = `
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${activeOrders.length} Active Table Order${activeOrders.length > 1 ? 's' : ''}</strong>
            &bull; &#8377;${activeTotal.toFixed(0)} &bull; Kitchen: ${escapeHtml(kStatus)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `;
    } else if (state.sessionSettled && trackedCount > 0) {
      sessionBarHtml = `
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span><strong>Final Bill Settled</strong> &bull; Thank you for dining with us!</span>
          <span class="qr-active-session-cta">View Bill</span>
        </button>
      `;
    }

    slot.innerHTML = `
      <header class="qr-hero">
        <div class="qr-hero-top">
          <div class="qr-brand">
            <div class="qr-brand-logo-wrap">
              <img src="/chinese_wala_logo.svg" alt="Chinese Wala" />
            </div>
            <div>
              <div class="qr-brand-title">${escapeHtml(menu.restaurantName || 'Chinese Wala')}</div>
              <div class="qr-brand-sub">
                <span>${escapeHtml(menu.store)}</span>
                <span class="qr-pureveg-tag"><span class="qr-veg-dot"></span> Pure Veg Kitchen</span>
              </div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill"><span class="qr-table-dot"></span>${escapeHtml(menu.tableName)}</span>
            ${trackedCount > 0 ? `<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${trackedCount})</button>` : ''}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${escapeHtml(menu.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${sessionBarHtml}
      </header>
    `;
  }

  function renderOrderedItemsSummary() {
    const slot = document.getElementById('qrOrderedItemsSlot');
    const menu = state.menu;
    if (!slot || !menu) return;
    const displayOrders = getDisplayOrders();
    const visibleOrders = displayOrders.filter((o) => o && o.summary && (o.summary.status === 'Active' || state.sessionSettled));
    if (visibleOrders.length === 0) {
      slot.innerHTML = '';
      return;
    }

    const activeTotal = visibleOrders.reduce((acc, o) => {
      if (o.summary && o.summary.status === 'Active') return acc + (Number(o.summary.grandTotal) || 0);
      return acc;
    }, 0);
    const hasActive = visibleOrders.some((o) => o.summary && o.summary.status === 'Active');

    const rowsHtml = [];
    for (const entry of visibleOrders) {
      const ord = entry.summary;
      const settled = ord.status === 'Completed';
      const kotLabel = ord.kotNumber || (ord.tokenNumber ? `#${ord.tokenNumber}` : 'Active');
      const statusLabel = settled ? 'Settled' : (ord.kitchenStatus || 'Pending');
      for (const it of ord.items || []) {
        const mods = Array.isArray(it.modifiers) && it.modifiers.length ? ` (+ ${it.modifiers.join(', ')})` : '';
        const itemKStatus = settled ? 'Settled' : (it.kitchenStatus || statusLabel);
        const itemKCls = String(itemKStatus || 'pending').toLowerCase().replace(/\s+/g, '-');
        rowsHtml.push(`
          <div class="qr-ordered-item">
            <div style="min-width:0; flex:1;">
              <div style="font-weight:700; color:var(--qr-text);">${escapeHtml(it.productName)}${escapeHtml(mods)} &times; ${Number(it.quantity || 1)}</div>
              <div style="font-size:0.7rem; color:var(--qr-muted); display:flex; align-items:center; gap:6px; margin-top:2px;">
                <span>${escapeHtml(kotLabel)}</span>
                <span class="qr-dish-status-pill qr-st-${escapeHtml(itemKCls)}">${escapeHtml(itemKStatus)}</span>
              </div>
            </div>
            <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(0)}</strong>
          </div>
        `);
      }
    }

    slot.innerHTML = `
      <section class="qr-ordered-card" id="qrOrderedItemsCard" aria-label="Ordered items on your table">
        <div class="qr-ordered-head">
          <div>
            <div class="qr-ordered-title">Ordered Items on ${escapeHtml(menu.tableName)}</div>
            <div class="qr-ordered-sub">${hasActive ? 'Stays saved here until Final Bill is settled' : 'Final Bill settled for this table'}</div>
          </div>
          <button type="button" class="qr-active-session-cta" data-qr-open-ordered="1" style="border:none; cursor:pointer;">Live Status</button>
        </div>
        <div class="qr-ordered-items">
          ${rowsHtml.join('')}
        </div>
        <div class="qr-ordered-foot">
          <span>${hasActive ? 'Running Table Total (Post-Bill)' : 'Settled Table Total'}</span>
          <span style="font-variant-numeric:tabular-nums; color:#9a3412;">&#8377;${activeTotal.toFixed(2)}</span>
        </div>
      </section>
    `;
  }

  function renderCategoryPills() {
    const strip = document.getElementById('qrCatStrip');
    const menu = state.menu;
    if (!strip || !menu) return;
    const totalCount = (menu.products || []).length;
    const pills = [
      `<button type="button" class="qr-cat-pill ${state.category === 'All' && !state.popularOnly ? 'active' : ''}" data-qr-cat="All">All <span class="qr-cat-count">${totalCount}</span></button>`,
      `<button type="button" class="qr-cat-pill ${state.popularOnly ? 'active' : ''}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`
    ];
    for (const c of state.orderedCats) {
      const cnt = state.categoryCounts.get(c) || 0;
      if (cnt === 0) continue;
      pills.push(`
        <button type="button" class="qr-cat-pill ${state.category === c && !state.popularOnly ? 'active' : ''}" data-qr-cat="${escapeHtml(c)}">
          ${escapeHtml(c)} <span class="qr-cat-count">${cnt}</span>
        </button>
      `);
    }
    strip.innerHTML = pills.join('');
  }

  function mountControlsOnce() {
    const slot = document.getElementById('qrControlsSlot');
    if (!slot || document.getElementById('qrSearchInput')) return;
    slot.innerHTML = `
      <section class="qr-controls-sticky">
        <div class="qr-search-row">
          <div class="qr-search-wrap">
            <span class="qr-search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </span>
            <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search dishes, noodles, momos..." value="${escapeHtml(state.search)}" autocomplete="off" />
            <button type="button" id="btnQrClearSearch" class="qr-search-clear" style="display:none;" aria-label="Clear search">&times;</button>
          </div>
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${state.vegOnly ? 'active' : ''}">
            <span class="qr-veg-dot"></span> Veg
          </button>
        </div>
        <div class="qr-cat-strip" id="qrCatStrip"></div>
      </section>
    `;

    const searchInput = document.getElementById('qrSearchInput');
    const clearBtn = document.getElementById('btnQrClearSearch');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.search = e.target.value;
        if (clearBtn) clearBtn.style.display = state.search.trim() ? 'inline-flex' : 'none';
        renderMenuFeed();
      });
    }
    renderCategoryPills();
  }

  function renderDishCard(p, hasModifiers, eager = false) {
    const isBest = Boolean(p.isPopular || p.isFavorite);
    const loadAttrs = eager
      ? 'loading="eager" fetchpriority="high" decoding="sync"'
      : 'loading="lazy" decoding="async"';
    return `
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${p.isVeg ? '' : 'nonveg'}" title="${p.isVeg ? 'Veg' : 'Non-Veg'}"></span>
            ${isBest ? '<span class="qr-bestseller-tag">&#9733; Bestseller</span>' : ''}
          </div>
          <div class="qr-dish-name">${escapeHtml(p.name)}</div>
          <div class="qr-dish-cat">${escapeHtml(p.category || 'Special')}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(p.price || 0).toFixed(0)}</span>
            ${hasModifiers ? `<button type="button" class="qr-customize-link" data-qr-customize="${escapeHtml(p.id)}">+ Add-ons &amp; spice</button>` : ''}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${escapeHtml(safeImageUrl(p.image))}" alt="${escapeHtml(p.name)}" class="qr-dish-img" width="110" height="98" ${loadAttrs} />
          <div class="qr-dish-cta-float" data-dish-cta="${escapeHtml(p.id)}">
            ${buildProductCtaHtml(p.id, false)}
          </div>
        </div>
      </article>
    `;
  }

  function renderMenuFeed() {
    const slot = document.getElementById('qrMenuFeedSlot');
    const menu = state.menu;
    if (!slot || !menu) return;

    const searchQ = state.search.trim().toLowerCase();
    const hasModifiers = Array.isArray(menu.modifiers) && menu.modifiers.length > 0;
    const allProducts = menu.products || [];

    const filtered = allProducts.filter((p) => {
      if (state.popularOnly && !p.isPopular && !p.isFavorite) return false;
      if (!state.popularOnly && state.category !== 'All' && p.category !== state.category) return false;
      if (state.vegOnly && !p.isVeg) return false;
      if (searchQ && !`${p.name} ${p.category}`.toLowerCase().includes(searchQ)) return false;
      return true;
    });

    if (filtered.length === 0) {
      slot.innerHTML = `
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;
      return;
    }

    const showPopularShelf = state.category === 'All' && !state.popularOnly && !searchQ;
    const catRankMap = new Map(CATEGORY_DISPLAY_ORDER.map((c, idx) => [c.toLowerCase(), idx]));
    const popularItems = showPopularShelf
      ? allProducts
          .filter((p) => (p.isPopular || p.isFavorite) && (!state.vegOnly || p.isVeg))
          .sort((a, b) => {
            const rA = catRankMap.has(String(a.category || '').toLowerCase()) ? catRankMap.get(String(a.category || '').toLowerCase()) : 999;
            const rB = catRankMap.has(String(b.category || '').toLowerCase()) ? catRankMap.get(String(b.category || '').toLowerCase()) : 999;
            if (rA !== rB) return rA - rB;
            return String(a.name || '').localeCompare(String(b.name || ''));
          })
          .slice(0, 12)
      : [];

    const popHtml = popularItems.length > 0 ? `
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${escapeHtml(menu.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${popularItems.map((p, idx) => `
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${escapeHtml(safeImageUrl(p.image))}" alt="${escapeHtml(p.name)}" class="qr-pop-img" width="176" height="112" ${idx < 3 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${p.isVeg ? '' : 'nonveg'}"></span>
                  <span>${escapeHtml(p.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(p.price || 0).toFixed(0)}</span>
                  <div data-dish-cta="${escapeHtml(p.id)}" data-cta-compact="1">
                    ${buildProductCtaHtml(p.id, true)}
                  </div>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    ` : '';

    // Group items by clean category order when showing All & no single category lock
    let sectionsHtml = '';
    if (state.category === 'All' && !state.popularOnly && !searchQ) {
      const byCat = new Map();
      for (const p of filtered) {
        const c = String(p.category || 'Special').trim();
        if (!byCat.has(c)) byCat.set(c, []);
        byCat.get(c).push(p);
      }
      const orderedSectionCats = orderCategoriesForDineIn(Array.from(byCat.keys()));
      sectionsHtml = orderedSectionCats.map((cat, secIdx) => {
        const items = byCat.get(cat) || [];
        return `
          <section class="qr-cat-section" id="qr-sec-${escapeHtml(slugifyCat(cat))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${escapeHtml(cat)}</span>
                <span class="qr-cat-pill-count">${items.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${items.map((p, idx) => renderDishCard(p, hasModifiers, secIdx === 0 && idx < 4)).join('')}
            </div>
          </section>
        `;
      }).join('');
    } else {
      const headingLabel = state.popularOnly
        ? 'Chef Bestsellers'
        : searchQ
          ? `Search results for "${state.search.trim()}"`
          : state.category;
      sectionsHtml = `
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${escapeHtml(headingLabel)}</span>
              <span class="qr-cat-pill-count">${filtered.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${filtered.map((p, idx) => renderDishCard(p, hasModifiers, idx < 6)).join('')}
          </div>
        </section>
      `;
    }

    slot.innerHTML = `${popHtml}<main class="qr-menu-feed">${sectionsHtml}</main>`;
  }

  function renderDock() {
    const slot = document.getElementById('qrDockSlot');
    if (!slot || !state.menu) return;
    const { count: cartCount, subtotal: cartTotal } = getCartTotals();
    const showIndexFab = state.orderedCats.length > 2;

    slot.innerHTML = `
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${showIndexFab ? `
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${state.orderedCats.length})
            </button>
          ` : ''}
          ${cartCount > 0 ? `
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${cartCount} Item${cartCount > 1 ? 's' : ''} &bull; &#8377;${cartTotal.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${escapeHtml(state.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  function updateCustomizeTotalPreview() {
    const prod = state.customizeProduct;
    if (!prod) return;
    let extra = 0;
    root.querySelectorAll('.qr-mod-checkbox:checked').forEach((cb) => {
      extra += Number(cb.getAttribute('data-mod-price') || 0);
    });
    const total = (Number(prod.price) || 0) + extra;
    const btn = document.getElementById('btnQrAddCustomized');
    if (btn) btn.textContent = `Add Item to Order • ₹${total.toFixed(0)}`;
  }

  function renderModals() {
    const slot = document.getElementById('qrModalsSlot');
    const menu = state.menu;
    if (!slot || !menu) return;

    const modProd = state.customizeProduct;
    const modSheetHtml = modProd ? `
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${escapeHtml(safeImageUrl(modProd.image))}" alt="${escapeHtml(modProd.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${escapeHtml(modProd.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(modProd.price || 0).toFixed(0)} &bull; ${escapeHtml(modProd.category || 'Special')}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(menu.modifiers || []).map((m) => `
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${escapeHtml(m.name)}" data-mod-price="${Number(m.price || 0)}" />
                  ${escapeHtml(m.name)}
                </span>
                <strong>${Number(m.price || 0) > 0 ? `+&#8377;${Number(m.price || 0).toFixed(0)}` : 'Free'}</strong>
              </label>
            `).join('')}
          </div>
          <div class="qr-pref-chips">
            <button type="button" class="qr-pref-chip" data-qr-note-preset="Less Spicy">+ Less Spicy</button>
            <button type="button" class="qr-pref-chip" data-qr-note-preset="Extra Spicy">+ Extra Spicy</button>
            <button type="button" class="qr-pref-chip" data-qr-note-preset="No Onion &amp; Garlic (Jain)">+ Jain / No Onion</button>
            <button type="button" class="qr-pref-chip" data-qr-note-preset="Less Oil">+ Less Oil</button>
          </div>
          <div class="qr-field">
            <label for="qrModInstructions">Cooking instructions (optional)</label>
            <input type="text" id="qrModInstructions" placeholder="e.g., Crispy noodles, make it less salty..." maxlength="200" />
          </div>
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add Item to Order &bull; &#8377;${Number(modProd.price || 0).toFixed(0)}</button>
        </div>
      </div>
    ` : '';

    const { subtotal: cartTotal } = getCartTotals();
    const cartSheetHtml = state.cartOpen ? `
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${escapeHtml(menu.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${state.cart.length === 0
            ? `<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>`
            : `
              <div style="margin-bottom:14px;">
                ${state.cart.map((c, idx) => `
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${escapeHtml(c.productName)}</div>
                      ${c.modifiers && c.modifiers.length ? `<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${escapeHtml(c.modifiers.join(', '))}</div>` : ''}
                      ${c.instructions ? `<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${escapeHtml(c.instructions)}</div>` : ''}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(c.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${idx}">&minus;</button>
                      <span class="qr-qty-val">${c.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${idx}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:56px; text-align:right; font-variant-numeric:tabular-nums;">&#8377;${(c.unitPrice * c.quantity).toFixed(0)}</div>
                  </div>
                `).join('')}
              </div>

              <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; border-radius:12px; padding:10px 12px; font-size:0.79rem; font-weight:700; margin-bottom:13px;">
                No online payment required now. Your order goes straight to the kitchen &amp; will be added to your Final Bill on <strong>${escapeHtml(menu.tableName)}</strong>.
              </div>

              ${state.submitError ? `<div class="qr-error-box">${escapeHtml(state.submitError)}</div>` : ''}

              <div class="qr-guest-box">
                <div class="qr-guest-box-title">Guest Details (for KOT &amp; Final Printed Bill)</div>
                <div class="qr-field">
                  <label for="qrGuestNameInput">Your Name *</label>
                  <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${escapeHtml(state.guestName)}" maxlength="80" required />
                </div>
                <div class="qr-field">
                  <label for="qrGuestPhoneInput">Mobile Number *</label>
                  <input type="tel" inputmode="numeric" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${escapeHtml(state.guestPhone)}" maxlength="15" required />
                </div>
                <div class="qr-field">
                  <label for="qrOrderNotesInput">Kitchen Note (Optional)</label>
                  <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${escapeHtml(state.orderNotes)}" maxlength="300" />
                </div>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 2px 14px;">
                <span>Order Total (Post-Bill)</span>
                <span style="font-variant-numeric:tabular-nums;">&#8377;${cartTotal.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${state.submitting ? 'disabled' : ''}>
                ${state.submitting ? 'Sending Order to Kitchen...' : `Send Order to Kitchen • ₹${cartTotal.toFixed(0)}`}
              </button>
            `
          }
        </div>
      </div>
    ` : '';

    const displayOrders = getDisplayOrders();
    const runningActiveTotal = displayOrders.reduce((acc, entry) => {
      const s = entry.summary;
      if (s && s.status === 'Active') return acc + (Number(s.grandTotal) || 0);
      return acc;
    }, 0);

    const trackerSheetHtml = state.trackerOpen ? `
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Live Table Orders &bull; ${escapeHtml(menu.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${displayOrders.length === 0
            ? `<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this table yet.</div>`
            : `
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:14px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.8rem; color:#9a3412; font-weight:800;">Running Table Total</div>
                  <div style="font-size:0.74rem; color:#78716c;">Settle final bill at checkout</div>
                </div>
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${runningActiveTotal.toFixed(2)}</div>
              </div>
              ${displayOrders.map((entry) => {
                const ord = entry.summary;
                if (!ord) return '';
                const settled = ord.status === 'Completed';
                const kStat = String(ord.kitchenStatus || 'Pending');
                const rankMap = { Pending: 0, 'In Progress': 1, Preparing: 1, Ready: 2, Complete: 2, Dispatched: 3, Served: 4, Delivered: 4 };
                const kRank = settled ? 5 : (rankMap[kStat] ?? 0);
                const readyDone = settled || kRank >= 2;
                const guestLabel = ord.customerName ? String(ord.customerName) : `${menu.tableName} Guest`;
                return `
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(ord.tokenNumber || 0)}</strong>
                        ${ord.kotNumber ? `<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${escapeHtml(ord.kotNumber)}</span>` : ''}
                      </div>
                      <span class="qr-status-pill ${readyDone ? 'ready' : ''}">
                        ${settled ? 'Final Bill Settled' : `Kitchen: ${escapeHtml(kStat)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${kRank >= 1 ? 'done' : ''}">Preparing</div>
                      <div class="qr-step ${kRank >= 2 ? 'done' : ''}">Complete</div>
                      <div class="qr-step ${kRank >= 3 ? 'done' : ''}">Dispatched</div>
                      <div class="qr-step ${kRank >= 4 ? 'complete' : ''}">${settled ? 'Billed' : 'Delivered'}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${escapeHtml(guestLabel)}</strong> &bull; ${escapeHtml(ord.time || '')}
                    </div>
                    ${(ord.items || []).map((it) => {
                      const dSt = settled ? 'Settled' : (it.kitchenStatus || kStat || 'Pending');
                      const dCls = String(dSt).toLowerCase().replace(/\s+/g, '-');
                      return `
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.84rem; padding:4px 0;">
                          <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0;">
                            <span>${escapeHtml(it.productName)} &times; ${Number(it.quantity)}</span>
                            <span class="qr-dish-status-pill qr-st-${escapeHtml(dCls)}">${escapeHtml(dSt)}</span>
                          </span>
                          <strong style="font-variant-numeric:tabular-nums; flex-shrink:0;">&#8377;${(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(0)}</strong>
                        </div>
                      `;
                    }).join('')}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${escapeHtml(ord.paymentStatus || 'Pending')})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(ord.grandTotal || 0).toFixed(2)}</span>
                    </div>
                  </div>
                `;
              }).join('')}
              ${displayOrders.some((o) => o && o.summary && o.summary.status === 'Active')
                ? `<button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Order More Dishes</button>`
                : `<button type="button" class="qr-primary-btn" id="btnQrStartFreshSession">Start New Table Order</button>`
              }
            `
          }
        </div>
      </div>
    ` : '';

    const catIndexHtml = state.catIndexOpen ? `
      <div class="qr-sheet-backdrop open" id="qrCatIndexBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Jump to Category</div>
            <button type="button" class="qr-close-btn" data-qr-close-index="1">&times;</button>
          </div>
          <div class="qr-index-grid">
            ${state.orderedCats.map((cat) => {
              const cnt = state.categoryCounts.get(cat) || 0;
              if (!cnt) return '';
              return `
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${escapeHtml(cat)}">
                  <span>${escapeHtml(cat)}</span>
                  <span class="qr-cat-pill-count">${cnt}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    ` : '';

    slot.innerHTML = `${modSheetHtml}${cartSheetHtml}${trackerSheetHtml}${catIndexHtml}`;
  }

  function renderToast() {
    const slot = document.getElementById('qrToastSlot');
    if (!slot) return;
    slot.innerHTML = state.toastMsg ? `<div class="qr-toast">${escapeHtml(state.toastMsg)}</div>` : '';
  }

  function render() {
    if (state.loading) {
      root.innerHTML = `
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;
      return;
    }

    if (state.error || !state.menu) {
      root.innerHTML = `
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${escapeHtml(state.error || 'Please scan the QR sticker placed on your dining table.')}
          </p>
        </div>
      `;
      return;
    }

    ensureShellMounted();
    renderHero();
    renderOrderedItemsSummary();
    mountControlsOnce();
    renderMenuFeed();
    renderDock();
    renderModals();
    renderToast();
  }

  root.addEventListener('change', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('qr-mod-checkbox')) {
      updateCustomizeTotalPreview();
    }
  });

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('#btnQrClearSearch')) {
      state.search = '';
      const inp = document.getElementById('qrSearchInput');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      const clearBtn = document.getElementById('btnQrClearSearch');
      if (clearBtn) clearBtn.style.display = 'none';
      renderMenuFeed();
      return;
    }

    if (t.closest('#btnQrResetFilters')) {
      state.search = '';
      state.category = 'All';
      state.popularOnly = false;
      state.vegOnly = false;
      const inp = document.getElementById('qrSearchInput');
      if (inp) inp.value = '';
      const clearBtn = document.getElementById('btnQrClearSearch');
      if (clearBtn) clearBtn.style.display = 'none';
      const vegBtn = document.getElementById('btnQrVegToggle');
      if (vegBtn) vegBtn.classList.remove('active');
      renderCategoryPills();
      renderMenuFeed();
      return;
    }

    if (t.closest('#btnQrPopularFilter')) {
      state.popularOnly = !state.popularOnly;
      state.category = 'All';
      renderCategoryPills();
      renderMenuFeed();
      return;
    }

    const catBtn = t.closest('[data-qr-cat]');
    if (catBtn) {
      state.popularOnly = false;
      state.category = catBtn.getAttribute('data-qr-cat') || 'All';
      renderCategoryPills();
      renderMenuFeed();
      return;
    }

    if (t.closest('#btnQrVegToggle')) {
      state.vegOnly = !state.vegOnly;
      const vegBtn = document.getElementById('btnQrVegToggle');
      if (vegBtn) vegBtn.classList.toggle('active', state.vegOnly);
      renderMenuFeed();
      return;
    }

    const addBtn = t.closest('[data-qr-add]');
    if (addBtn) {
      addSimpleItem(addBtn.getAttribute('data-qr-add'));
      return;
    }

    const incBtn = t.closest('[data-qr-inc]');
    if (incBtn) {
      addSimpleItem(incBtn.getAttribute('data-qr-inc'));
      return;
    }

    const decBtn = t.closest('[data-qr-dec]');
    if (decBtn) {
      decrementProduct(decBtn.getAttribute('data-qr-dec'));
      return;
    }

    const custBtn = t.closest('[data-qr-customize]');
    if (custBtn && state.menu) {
      const pid = custBtn.getAttribute('data-qr-customize');
      state.customizeProduct = (state.menu.products || []).find((p) => String(p.id) === String(pid)) || null;
      renderModals();
      return;
    }

    const presetBtn = t.closest('[data-qr-note-preset]');
    if (presetBtn) {
      const instrEl = document.getElementById('qrModInstructions');
      const phrase = presetBtn.getAttribute('data-qr-note-preset') || '';
      if (instrEl && phrase) {
        const cur = instrEl.value.trim();
        if (!cur.toLowerCase().includes(phrase.toLowerCase())) {
          instrEl.value = cur ? `${cur}, ${phrase}` : phrase;
        }
      }
      return;
    }

    if (t.closest('[data-qr-close-mod]') || t.id === 'qrCustomizeBackdrop') {
      state.customizeProduct = null;
      renderModals();
      return;
    }

    if (t.closest('#btnQrAddCustomized') && state.customizeProduct) {
      const prod = state.customizeProduct;
      const selectedMods = [];
      let extraPrice = 0;
      root.querySelectorAll('.qr-mod-checkbox:checked').forEach((cb) => {
        selectedMods.push(cb.value);
        extraPrice += Number(cb.getAttribute('data-mod-price') || 0);
      });
      const instr = (document.getElementById('qrModInstructions')?.value || '').trim();
      state.cart.push({
        cartKey: `ck-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        productId: prod.id,
        productName: prod.name,
        unitPrice: (Number(prod.price) || 0) + extraPrice,
        quantity: 1,
        modifiers: selectedMods,
        instructions: instr,
        image: safeImageUrl(prod.image)
      });
      state.pendingIdemKey = null;
      state.customizeProduct = null;
      syncProductAndDockUi(prod.id);
      renderModals();
      showToast(`Added ${prod.name}`);
      return;
    }

    if (t.closest('#btnOpenCatIndex')) {
      state.catIndexOpen = true;
      renderModals();
      return;
    }

    if (t.closest('[data-qr-close-index]') || t.id === 'qrCatIndexBackdrop') {
      state.catIndexOpen = false;
      renderModals();
      return;
    }

    const jumpBtn = t.closest('[data-qr-jump-cat]');
    if (jumpBtn) {
      const cat = jumpBtn.getAttribute('data-qr-jump-cat') || 'All';
      state.catIndexOpen = false;
      state.popularOnly = false;
      state.search = '';
      const inp = document.getElementById('qrSearchInput');
      if (inp) inp.value = '';
      const clearBtn = document.getElementById('btnQrClearSearch');
      if (clearBtn) clearBtn.style.display = 'none';
      state.category = 'All';
      renderCategoryPills();
      renderMenuFeed();
      renderModals();
      const targetSec = document.getElementById(`qr-sec-${slugifyCat(cat)}`);
      if (targetSec) {
        const y = targetSec.getBoundingClientRect().top + window.scrollY - 110;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
      return;
    }

    if (t.closest('#btnOpenCartSheet')) {
      state.cartOpen = true;
      state.submitError = '';
      renderModals();
      return;
    }

    if (t.closest('[data-qr-close-cart]') || t.id === 'qrCartBackdrop') {
      const nameEl = document.getElementById('qrGuestNameInput');
      const phoneEl = document.getElementById('qrGuestPhoneInput');
      const notesEl = document.getElementById('qrOrderNotesInput');
      if (nameEl) state.guestName = nameEl.value;
      if (phoneEl) state.guestPhone = phoneEl.value;
      if (notesEl) state.orderNotes = notesEl.value;
      state.cartOpen = false;
      renderModals();
      return;
    }

    const cartInc = t.closest('[data-cart-inc]');
    if (cartInc) {
      const idx = Number(cartInc.getAttribute('data-cart-inc'));
      if (state.cart[idx]) {
        const pid = state.cart[idx].productId;
        state.cart[idx].quantity = Math.min(50, state.cart[idx].quantity + 1);
        state.pendingIdemKey = null;
        syncProductAndDockUi(pid);
        renderModals();
      }
      return;
    }

    const cartDec = t.closest('[data-cart-dec]');
    if (cartDec) {
      const idx = Number(cartDec.getAttribute('data-cart-dec'));
      if (state.cart[idx]) {
        const pid = state.cart[idx].productId;
        if (state.cart[idx].quantity > 1) state.cart[idx].quantity -= 1;
        else state.cart.splice(idx, 1);
        state.pendingIdemKey = null;
        syncProductAndDockUi(pid);
        renderModals();
      }
      return;
    }

    if (t.closest('#btnSubmitQrOrder')) {
      submitQrOrder();
      return;
    }

    if (t.closest('#btnOpenOrderTracker') || t.closest('#btnOpenActiveSessionBar') || t.closest('[data-qr-open-ordered]')) {
      state.trackerOpen = true;
      refreshTrackedOrders({ isInitialBoot: false });
      renderModals();
      return;
    }

    if (t.closest('#btnQrStartFreshSession')) {
      state.trackedOrders = [];
      state.tableActiveOrders = [];
      state.sessionSettled = false;
      state.trackerOpen = false;
      clearPersistentTableSession();
      renderHero();
      renderOrderedItemsSummary();
      renderModals();
      return;
    }

    if (t.closest('[data-qr-close-tracker]') || t.id === 'qrTrackerBackdrop') {
      state.trackerOpen = false;
      renderModals();
    }
  });

  function applyLoadedMenuData(data) {
    state.menu = data;
    state.tableActiveOrders = Array.isArray(data && data.activeTableOrders) ? data.activeTableOrders : [];
    const counts = new Map();
    for (const p of data.products || []) {
      const c = String(p.category || 'Special').trim();
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    state.categoryCounts = counts;
    state.orderedCats = orderCategoriesForDineIn(Array.from(counts.keys()));
    state.loading = false;
    state.error = '';
  }

  async function boot() {
    if (!tableToken) {
      state.loading = false;
      state.error = 'Missing table QR code. Please scan the QR sticker on your table.';
      render();
      return;
    }

    const menuCacheKey = `cw_qr_menu_v1_${tableToken.slice(0, 16)}`;
    let hadWarmCache = false;
    let cachedSig = '';
    try {
      const rawCached = sessionStorage.getItem(menuCacheKey);
      if (rawCached) {
        const parsed = JSON.parse(rawCached);
        if (parsed && parsed.data && parsed.data.valid && (Date.now() - Number(parsed.ts || 0)) < 180000) {
          applyLoadedMenuData(parsed.data);
          cachedSig = `${parsed.data.tableName}:${(parsed.data.products || []).length}:${(parsed.data.modifiers || []).length}:0`;
          hadWarmCache = true;
          render();
        }
      }
    } catch {}

    if (!hadWarmCache) {
      render();
    }

    try {
      let ok = false;
      let data = {};
      if (!API_BASE && window.__cwQrMenuToken === tableToken && window.__cwQrMenuPromise) {
        const pre = await window.__cwQrMenuPromise;
        window.__cwQrMenuPromise = null;
        if (pre) {
          ok = Boolean(pre.ok);
          data = pre.data || {};
        }
      }
      if (!ok && (!data || !data.error)) {
        const res = await fetch(`${API_BASE}/api/public/qr/menu?t=${encodeURIComponent(tableToken)}`);
        ok = res.ok;
        data = await res.json().catch(() => ({}));
      }
      if (!ok || !data.valid) {
        try { sessionStorage.removeItem(menuCacheKey); } catch {}
        throw new Error((data && data.error) || 'Invalid or expired table QR code.');
      }

      try {
        const { activeTableOrders: _omitActive, ...catalogOnly } = data;
        sessionStorage.setItem(menuCacheKey, JSON.stringify({ ts: Date.now(), data: catalogOnly }));
      } catch {}

      const activeSig = JSON.stringify((data.activeTableOrders || []).map((o) => `${o.id}:${o.status}:${o.kitchenStatus}:${o.grandTotal}:${(o.items || []).map((it) => it.kitchenStatus || '').join(',')}`));
      const freshSig = `${data.tableName}:${(data.products || []).length}:${(data.modifiers || []).length}:${activeSig}`;
      applyLoadedMenuData(data);
      if (!hadWarmCache || freshSig !== cachedSig) {
        render();
      }
      await refreshTrackedOrders({ isInitialBoot: true });
      if (!state.pollTimer) {
        state.pollTimer = setInterval(() => {
          if (document.visibilityState !== 'hidden') {
            refreshTrackedOrders({ isInitialBoot: false });
          }
        }, 5000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            refreshTrackedOrders({ isInitialBoot: false });
          }
        });
        window.addEventListener('focus', () => refreshTrackedOrders({ isInitialBoot: false }));
      }
    } catch (err) {
      if (!hadWarmCache || err) {
        state.menu = null;
        state.loading = false;
        state.error = (err && err.message) || 'Could not load table menu.';
        render();
      }
    }
  }

  boot();
}
