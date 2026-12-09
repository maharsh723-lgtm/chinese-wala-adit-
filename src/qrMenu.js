/**
 * Standalone Mobile Customer QR Menu & Self-Ordering Client.
 * Used identically by Vite/Express (/menu -> menu.html) and Next.js/Cloudflare (/menu -> app/menu/page.js).
 */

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

  const ordersStorageKey = tableToken ? `cw_qr_orders_${tableToken.slice(0, 16)}` : '';
  const guestStorageKey = 'cw_qr_guest_details';

  const state = {
    loading: true,
    error: '',
    menu: null,
    search: '',
    vegOnly: false,
    category: 'All',
    cart: [], // [{ cartKey, productId, productName, unitPrice, quantity, modifiers, instructions, image }]
    customizeProduct: null,
    cartOpen: false,
    trackerOpen: false,
    submitting: false,
    submitError: '',
    guestName: '',
    guestPhone: '',
    orderNotes: '',
    pendingIdemKey: null,
    trackedOrders: [], // [{ id, orderViewToken, summary }]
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
      const savedOrders = JSON.parse(sessionStorage.getItem(ordersStorageKey) || '[]');
      if (Array.isArray(savedOrders)) {
        state.trackedOrders = savedOrders.filter((o) => o && o.id && o.orderViewToken);
      }
    }
  } catch {}

  function persistTrackedOrders() {
    try {
      if (ordersStorageKey) {
        sessionStorage.setItem(ordersStorageKey, JSON.stringify(state.trackedOrders.slice(-20)));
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
      (c) => c.productId === productId && (!c.modifiers || c.modifiers.length === 0) && !c.instructions
    );
  }

  function getProductTotalQty(productId) {
    return state.cart
      .filter((c) => c.productId === productId)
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
    }
    state.pendingIdemKey = null;
    render();
  }

  function decrementProduct(productId) {
    for (let i = state.cart.length - 1; i >= 0; i--) {
      if (state.cart[i].productId === productId) {
        if (state.cart[i].quantity > 1) state.cart[i].quantity -= 1;
        else state.cart.splice(i, 1);
        state.pendingIdemKey = null;
        render();
        return;
      }
    }
  }

  async function refreshTrackedOrders() {
    if (!tableToken || state.trackedOrders.length === 0) return;
    let changed = false;
    await Promise.all(
      state.trackedOrders.map(async (entry) => {
        try {
          const url = `${API_BASE}/api/public/qr/orders/${encodeURIComponent(entry.id)}?t=${encodeURIComponent(tableToken)}&ot=${encodeURIComponent(entry.orderViewToken)}`;
          const res = await fetch(url);
          if (res.ok) {
            const data = await res.json();
            if (data && data.order) {
              entry.summary = data.order;
              changed = true;
            }
          }
        } catch {}
      })
    );
    if (changed) {
      persistTrackedOrders();
      if (state.trackerOpen) render();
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
      render();
      return;
    }
    if (digitsPhone.length < 10) {
      state.submitError = 'Please enter a valid 10-digit mobile number.';
      render();
      return;
    }

    state.submitting = true;
    state.submitError = '';
    if (!state.pendingIdemKey) state.pendingIdemKey = generateIdempotencyKey();
    render();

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
      state.trackedOrders.unshift({
        id: data.order.id,
        orderViewToken: data.orderViewToken,
        summary: data.order
      });
      persistTrackedOrders();

      state.cart = [];
      state.orderNotes = '';
      state.pendingIdemKey = null;
      state.cartOpen = false;
      state.trackerOpen = true;
    } catch (err) {
      state.submitError = (err && err.message) || 'Could not submit order.';
    } finally {
      state.submitting = false;
      render();
    }
  }

  function render() {
    if (state.loading) {
      root.innerHTML = `
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 110px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Loading your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Fetching fresh dishes and prices</div>
        </div>
      `;
      return;
    }

    if (state.error || !state.menu) {
      root.innerHTML = `
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 110px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${escapeHtml(state.error || 'Please scan the QR sticker placed on your dining table.')}
          </p>
        </div>
      `;
      return;
    }

    const menu = state.menu;
    const searchQ = state.search.trim().toLowerCase();
    const filteredProducts = (menu.products || []).filter((p) => {
      if (state.category !== 'All' && p.category !== state.category) return false;
      if (state.vegOnly && !p.isVeg) return false;
      if (searchQ && !`${p.name} ${p.category}`.toLowerCase().includes(searchQ)) return false;
      return true;
    });

    const { count: cartCount, subtotal: cartTotal } = getCartTotals();
    const trackedCount = state.trackedOrders.length;

    const catsHtml = (menu.categories || ['All']).map((c) => `
      <button type="button" class="qr-cat-pill ${state.category === c ? 'active' : ''}" data-qr-cat="${escapeHtml(c)}">
        ${escapeHtml(c)}
      </button>
    `).join('');

    const dishesHtml = filteredProducts.length === 0
      ? `<div class="qr-state-card" style="grid-column: 1 / -1; margin: 16px 0;">No menu items match your filter.</div>`
      : filteredProducts.map((p) => {
          const qty = getProductTotalQty(p.id);
          const hasModifiers = Array.isArray(menu.modifiers) && menu.modifiers.length > 0;
          return `
            <div class="qr-dish-card">
              <img src="${escapeHtml(safeImageUrl(p.image))}" alt="${escapeHtml(p.name)}" class="qr-dish-img" loading="lazy" />
              <div class="qr-dish-info">
                <div class="qr-dish-title-row">
                  <span class="qr-veg-dot ${p.isVeg ? '' : 'nonveg'}" title="${p.isVeg ? 'Veg' : 'Non-Veg'}"></span>
                  <div class="qr-dish-name">${escapeHtml(p.name)}</div>
                </div>
                <div class="qr-dish-cat">${escapeHtml(p.category || 'Special')}</div>
                <div class="qr-dish-bottom">
                  <div class="qr-dish-price">₹${Number(p.price || 0).toFixed(0)}</div>
                  <div style="display:flex; gap:6px; align-items:center;">
                    ${hasModifiers ? `<button type="button" class="qr-add-btn" style="background:#f5f5f4; border-color:#d6d3d1; color:#44403c; padding:6px 9px;" data-qr-customize="${escapeHtml(p.id)}">+ Add-ons</button>` : ''}
                    ${qty > 0
                      ? `<div class="qr-qty-box">
                           <button type="button" class="qr-qty-btn" data-qr-dec="${escapeHtml(p.id)}">−</button>
                           <span class="qr-qty-val">${qty}</span>
                           <button type="button" class="qr-qty-btn" data-qr-inc="${escapeHtml(p.id)}">+</button>
                         </div>`
                      : `<button type="button" class="qr-add-btn" data-qr-add="${escapeHtml(p.id)}">+ Add</button>`
                    }
                  </div>
                </div>
              </div>
            </div>
          `;
        }).join('');

    const modProd = state.customizeProduct;
    const modSheetHtml = modProd ? `
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize ${escapeHtml(modProd.name)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div style="font-size:0.84rem; color:var(--qr-muted); margin-bottom:10px;">Base price: ₹${Number(modProd.price || 0).toFixed(2)}</div>
          <div style="margin-bottom:12px;">
            ${(menu.modifiers || []).map((m) => `
              <label class="qr-mod-chip">
                <span><input type="checkbox" class="qr-mod-checkbox" value="${escapeHtml(m.name)}" data-mod-price="${Number(m.price || 0)}" style="margin-right:8px;" /> ${escapeHtml(m.name)}</span>
                <strong>+₹${Number(m.price || 0).toFixed(0)}</strong>
              </label>
            `).join('')}
          </div>
          <div class="qr-field">
            <label for="qrModInstructions">Cooking instructions (optional)</label>
            <input type="text" id="qrModInstructions" placeholder="e.g., Extra spicy, no onion..." maxlength="200" />
          </div>
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add to Order</button>
        </div>
      </div>
    ` : '';

    const cartSheetHtml = state.cartOpen ? `
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Your Order &bull; ${escapeHtml(menu.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${state.cart.length === 0
            ? `<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">Your cart is empty.</div>`
            : `
              <div style="margin-bottom:14px;">
                ${state.cart.map((c, idx) => `
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid var(--qr-border);">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(c.productName)}</div>
                      ${c.modifiers && c.modifiers.length ? `<div style="font-size:0.74rem; color:var(--qr-accent-dark);">+ ${escapeHtml(c.modifiers.join(', '))}</div>` : ''}
                      ${c.instructions ? `<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${escapeHtml(c.instructions)}</div>` : ''}
                      <div style="font-size:0.78rem; color:var(--qr-muted);">₹${Number(c.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${idx}">−</button>
                      <span class="qr-qty-val">${c.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${idx}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:58px; text-align:right;">₹${(c.unitPrice * c.quantity).toFixed(0)}</div>
                  </div>
                `).join('')}
              </div>

              <div style="background:#f0fdf4; border:1px solid #bbf7d0; color:#166534; border-radius:10px; padding:10px 12px; font-size:0.8rem; font-weight:700; margin-bottom:14px;">
                No online payment needed right now. Your order goes straight to the kitchen and will be added to your Final Bill on <strong>${escapeHtml(menu.tableName)}</strong>.
              </div>

              ${state.submitError ? `<div class="qr-error-box">${escapeHtml(state.submitError)}</div>` : ''}

              <div class="qr-field">
                <label for="qrGuestNameInput">Your Name *</label>
                <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${escapeHtml(state.guestName)}" maxlength="80" required />
              </div>
              <div class="qr-field">
                <label for="qrGuestPhoneInput">Mobile Number *</label>
                <input type="tel" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${escapeHtml(state.guestPhone)}" maxlength="15" required />
              </div>
              <div class="qr-field">
                <label for="qrOrderNotesInput">Order Note (Optional)</label>
                <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${escapeHtml(state.orderNotes)}" maxlength="300" />
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 0;">
                <span>Order Total (Added to Final Bill)</span>
                <span>₹${cartTotal.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${state.submitting ? 'disabled' : ''}>
                ${state.submitting ? 'Sending Order to Kitchen...' : `Send Order to Kitchen • ₹${cartTotal.toFixed(0)}`}
              </button>
            `
          }
        </div>
      </div>
    ` : '';

    const runningActiveTotal = state.trackedOrders.reduce((acc, entry) => {
      const s = entry.summary;
      if (s && s.status === 'Active') return acc + (Number(s.grandTotal) || 0);
      return acc;
    }, 0);

    const trackerSheetHtml = state.trackerOpen ? `
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">My Orders &bull; ${escapeHtml(menu.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${state.trackedOrders.length === 0
            ? `<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this phone yet.</div>`
            : `
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:12px; padding:12px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.78rem; color:#9a3412; font-weight:700;">Active Running Table Bill</div>
                  <div style="font-size:0.75rem; color:#78716c;">Pay final bill when you finish dining</div>
                </div>
                <div style="font-size:1.15rem; font-weight:800; color:#9a3412;">₹${runningActiveTotal.toFixed(2)}</div>
              </div>
              ${state.trackedOrders.map((entry) => {
                const ord = entry.summary;
                if (!ord) return '';
                const isReady = ['Ready', 'Served'].includes(ord.kitchenStatus) || ord.status === 'Completed';
                return `
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
                      <div>
                        <strong>Token #${Number(ord.tokenNumber || 0)}</strong>
                        ${ord.kotNumber ? `<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${escapeHtml(ord.kotNumber)}</span>` : ''}
                      </div>
                      <span class="qr-status-pill ${isReady ? 'ready' : ''}">
                        ${ord.status === 'Completed' ? 'Final Bill Settled' : `Kitchen: ${escapeHtml(ord.kitchenStatus || 'Pending')}`}
                      </span>
                    </div>
                    <div style="font-size:0.8rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${escapeHtml(ord.customerName)}</strong> &bull; ${escapeHtml(ord.time || '')}
                    </div>
                    ${(ord.items || []).map((it) => `
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${escapeHtml(it.productName)} &times; ${Number(it.quantity)}</span>
                        <strong>₹${(Number(it.price || 0) * Number(it.quantity || 1)).toFixed(0)}</strong>
                      </div>
                    `).join('')}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${escapeHtml(ord.paymentStatus || 'Pending')})</span>
                      <span>₹${Number(ord.grandTotal || 0).toFixed(2)}</span>
                    </div>
                  </div>
                `;
              }).join('')}
              <button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Add More Items</button>
            `
          }
        </div>
      </div>
    ` : '';

    root.innerHTML = `
      <header class="qr-header">
        <div class="qr-header-top">
          <div class="qr-brand">
            <img src="/chinese_wala_logo.svg" alt="Chinese Wala" />
            <div>
              <div class="qr-brand-title">${escapeHtml(menu.restaurantName || 'Chinese Wala')}</div>
              <div class="qr-brand-sub">${escapeHtml(menu.store)} &bull; Self-Order Menu</div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill">${escapeHtml(menu.tableName)}</span>
            ${trackedCount > 0 ? `<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${trackedCount})</button>` : ''}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering for <strong>${escapeHtml(menu.tableName)}</strong></span>
          <span>No payment now &bull; Pay Final Bill later</span>
        </div>
      </header>

      <section class="qr-controls">
        <div class="qr-search-row">
          <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search noodles, momos, manchurian..." value="${escapeHtml(state.search)}" />
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${state.vegOnly ? 'active' : ''}">
            <span class="qr-veg-dot"></span> Veg Only
          </button>
        </div>
        <div class="qr-cat-strip">${catsHtml}</div>
      </section>

      <main class="qr-menu-list">${dishesHtml}</main>

      ${cartCount > 0 ? `
        <div class="qr-bottom-bar">
          <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
            <span>${cartCount} Item${cartCount > 1 ? 's' : ''} &bull; ₹${cartTotal.toFixed(0)}</span>
            <span>Review &amp; Place Order &rarr;</span>
          </button>
        </div>
      ` : ''}

      ${modSheetHtml}
      ${cartSheetHtml}
      ${trackerSheetHtml}
    `;

    const searchInput = document.getElementById('qrSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.search = e.target.value;
        const selStart = e.target.selectionStart;
        render();
        const nextEl = document.getElementById('qrSearchInput');
        if (nextEl) {
          nextEl.focus();
          if (typeof selStart === 'number') nextEl.setSelectionRange(selStart, selStart);
        }
      });
    }
  }

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;

    const catBtn = t.closest('[data-qr-cat]');
    if (catBtn) {
      state.category = catBtn.getAttribute('data-qr-cat') || 'All';
      render();
      return;
    }

    if (t.closest('#btnQrVegToggle')) {
      state.vegOnly = !state.vegOnly;
      render();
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
      render();
      return;
    }

    if (t.closest('[data-qr-close-mod]') || t.id === 'qrCustomizeBackdrop') {
      state.customizeProduct = null;
      render();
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
      render();
      return;
    }

    if (t.closest('#btnOpenCartSheet')) {
      state.cartOpen = true;
      state.submitError = '';
      render();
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
      render();
      return;
    }

    const cartInc = t.closest('[data-cart-inc]');
    if (cartInc) {
      const idx = Number(cartInc.getAttribute('data-cart-inc'));
      if (state.cart[idx]) {
        state.cart[idx].quantity = Math.min(50, state.cart[idx].quantity + 1);
        state.pendingIdemKey = null;
        render();
      }
      return;
    }

    const cartDec = t.closest('[data-cart-dec]');
    if (cartDec) {
      const idx = Number(cartDec.getAttribute('data-cart-dec'));
      if (state.cart[idx]) {
        if (state.cart[idx].quantity > 1) state.cart[idx].quantity -= 1;
        else state.cart.splice(idx, 1);
        state.pendingIdemKey = null;
        render();
      }
      return;
    }

    if (t.closest('#btnSubmitQrOrder')) {
      submitQrOrder();
      return;
    }

    if (t.closest('#btnOpenOrderTracker')) {
      state.trackerOpen = true;
      refreshTrackedOrders();
      render();
      return;
    }

    if (t.closest('[data-qr-close-tracker]') || t.id === 'qrTrackerBackdrop') {
      state.trackerOpen = false;
      render();
    }
  });

  async function boot() {
    render();
    if (!tableToken) {
      state.loading = false;
      state.error = 'Missing table QR code. Please scan the QR sticker on your table.';
      render();
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/public/qr/menu?t=${encodeURIComponent(tableToken)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        throw new Error((data && data.error) || 'Invalid or expired table QR code.');
      }
      state.menu = data;
      state.loading = false;
      render();
      await refreshTrackedOrders();
      if (!state.pollTimer) {
        state.pollTimer = setInterval(refreshTrackedOrders, 10000);
      }
    } catch (err) {
      state.loading = false;
      state.error = (err && err.message) || 'Could not load table menu.';
      render();
    }
  }

  boot();
}
