import"./modulepreload-polyfill-B5Qt9EMX.js";const K=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function s(m){return String(m??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function O(m){const y=String(m||"").trim();return y&&(y.startsWith("/")||y.startsWith("data:image/"))?y:"/chinese_wala_logo.svg"}function tt(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function et(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function D(m){return String(m||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function R(m=[]){const y=new Map(K.map((S,b)=>[S.toLowerCase(),b]));return[...m].sort((S,b)=>{const w=y.has(S.toLowerCase())?y.get(S.toLowerCase()):999,k=y.has(b.toLowerCase())?y.get(b.toLowerCase()):999;return w!==k?w-k:S.localeCompare(b)})}function H(){if(typeof window>"u"||typeof document>"u")return;const m=document.getElementById("qrMenuRoot");if(!m||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),m.dataset.qrBound==="true"))return;m.dataset.qrBound="true";const y=tt(),S=new URLSearchParams(window.location.search||""),b=(S.get("t")||S.get("token")||"").trim(),w=b?`cw_qr_orders_${b.slice(0,16)}`:"",k="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{const r=JSON.parse(localStorage.getItem(k)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(w){const r=JSON.parse(sessionStorage.getItem(w)||"[]");Array.isArray(r)&&(t.trackedOrders=r.filter(e=>e&&e.id&&e.orderViewToken))}}catch{}function P(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),M(),t.toastTimer=setTimeout(()=>{t.toastMsg="",M()},2200)}function L(){try{w&&sessionStorage.setItem(w,JSON.stringify(t.trackedOrders.slice(-20)))}catch{}}function V(){try{localStorage.setItem(k,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function _(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function G(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,n)=>e+n.quantity,0)}function z(){let r=0,e=0;for(const n of t.cart)r+=(Number(n.unitPrice)||0)*(Number(n.quantity)||0),e+=Number(n.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function T(r,e=!1){const n=G(r),c=s(r);return n>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${c}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${n}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${c}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${c}">ADD +</button>`}function x(r){if(r!=null){const e=String(r);m.querySelectorAll("[data-dish-cta]").forEach(n=>{if(n.getAttribute("data-dish-cta")===e){const c=n.getAttribute("data-cta-compact")==="1";n.innerHTML=T(e,c)}})}j()}function F(r){if(!t.menu||!Array.isArray(t.menu.products))return;const e=t.menu.products.find(c=>String(c.id)===String(r));if(!e)return;const n=_(e.id);n>=0?t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:O(e.image)}),P(`Added ${e.name}`)),t.pendingIdemKey=null,x(e.id)}function U(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,x(r);return}}async function A(){if(!b||t.trackedOrders.length===0)return;let r=!1;await Promise.all(t.trackedOrders.map(async e=>{try{const n=`${y}/api/public/qr/orders/${encodeURIComponent(e.id)}?t=${encodeURIComponent(b)}&ot=${encodeURIComponent(e.orderViewToken)}`,c=await fetch(n);if(c.ok){const p=await c.json();p&&p.order&&(e.summary=p.order,r=!0)}}catch{}})),r&&(L(),E(),t.trackerOpen&&g())}async function J(){if(t.submitting||!t.menu||t.cart.length===0)return;const r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),n=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),n&&(t.orderNotes=n.value);const c=String(t.guestName||"").trim(),p=String(t.guestPhone||"").replace(/\D/g,"");if(c.length<2){t.submitError="Please enter your name (at least 2 characters).",g();return}if(p.length<10){t.submitError="Please enter a valid 10-digit mobile number.",g();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=et()),g();try{const v={token:b,customerName:c,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(i=>({productId:i.productId,quantity:i.quantity,modifiers:i.modifiers||[],instructions:i.instructions||""}))},h=await fetch(`${y}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(v)}),f=await h.json().catch(()=>({}));if(!h.ok||!f.order)throw new Error(f&&f.error||"Failed to place order. Please try again.");V(),t.trackedOrders.unshift({id:f.order.id,orderViewToken:f.orderViewToken,summary:f.order}),L();const $=t.cart.map(i=>i.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(const i of $)x(i);E(),P(`${f.order.kotNumber||"Order"} sent to kitchen!`)}catch(v){t.submitError=v&&v.message||"Could not submit order."}finally{t.submitting=!1,g()}}function Y(){document.getElementById("qrHeroSlot")||(m.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function E(){const r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;const n=t.trackedOrders.length;r.innerHTML=`
      <header class="qr-hero">
        <div class="qr-hero-top">
          <div class="qr-brand">
            <div class="qr-brand-logo-wrap">
              <img src="/chinese_wala_logo.svg" alt="Chinese Wala" />
            </div>
            <div>
              <div class="qr-brand-title">${s(e.restaurantName||"Chinese Wala")}</div>
              <div class="qr-brand-sub">
                <span>${s(e.store)}</span>
                <span class="qr-pureveg-tag"><span class="qr-veg-dot"></span> Pure Veg Kitchen</span>
              </div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill"><span class="qr-table-dot"></span>${s(e.tableName)}</span>
            ${n>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${n})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${s(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
      </header>
    `}function C(){const r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;const n=(e.products||[]).length,c=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${n}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(const p of t.orderedCats){const v=t.categoryCounts.get(p)||0;v!==0&&c.push(`
        <button type="button" class="qr-cat-pill ${t.category===p&&!t.popularOnly?"active":""}" data-qr-cat="${s(p)}">
          ${s(p)} <span class="qr-cat-count">${v}</span>
        </button>
      `)}r.innerHTML=c.join("")}function W(){const r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
      <section class="qr-controls-sticky">
        <div class="qr-search-row">
          <div class="qr-search-wrap">
            <span class="qr-search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </span>
            <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search dishes, noodles, momos..." value="${s(t.search)}" autocomplete="off" />
            <button type="button" id="btnQrClearSearch" class="qr-search-clear" style="display:none;" aria-label="Clear search">&times;</button>
          </div>
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${t.vegOnly?"active":""}">
            <span class="qr-veg-dot"></span> Veg
          </button>
        </div>
        <div class="qr-cat-strip" id="qrCatStrip"></div>
      </section>
    `;const e=document.getElementById("qrSearchInput"),n=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",c=>{t.search=c.target.value,n&&(n.style.display=t.search.trim()?"inline-flex":"none"),I()}),C()}function Q(r,e){const n=!!(r.isPopular||r.isFavorite);return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${n?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${s(r.name)}</div>
          <div class="qr-dish-cat">${s(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${s(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${s(O(r.image))}" alt="${s(r.name)}" class="qr-dish-img" loading="lazy" />
          <div class="qr-dish-cta-float" data-dish-cta="${s(r.id)}">
            ${T(r.id,!1)}
          </div>
        </div>
      </article>
    `}function I(){const r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;const n=t.search.trim().toLowerCase(),c=Array.isArray(e.modifiers)&&e.modifiers.length>0,p=e.products||[],v=p.filter(o=>!(t.popularOnly&&!o.isPopular&&!o.isFavorite||!t.popularOnly&&t.category!=="All"&&o.category!==t.category||t.vegOnly&&!o.isVeg||n&&!`${o.name} ${o.category}`.toLowerCase().includes(n)));if(v.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}const h=t.category==="All"&&!t.popularOnly&&!n,f=new Map(K.map((o,a)=>[o.toLowerCase(),a])),$=h?p.filter(o=>(o.isPopular||o.isFavorite)&&(!t.vegOnly||o.isVeg)).sort((o,a)=>{const d=f.has(String(o.category||"").toLowerCase())?f.get(String(o.category||"").toLowerCase()):999,l=f.has(String(a.category||"").toLowerCase())?f.get(String(a.category||"").toLowerCase()):999;return d!==l?d-l:String(o.name||"").localeCompare(String(a.name||""))}).slice(0,12):[],i=$.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${s(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${$.map(o=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${s(O(o.image))}" alt="${s(o.name)}" class="qr-pop-img" loading="lazy" />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${o.isVeg?"":"nonveg"}"></span>
                  <span>${s(o.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(o.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${s(o.id)}" data-cta-compact="1">
                    ${T(o.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"";let u="";if(t.category==="All"&&!t.popularOnly&&!n){const o=new Map;for(const d of v){const l=String(d.category||"Special").trim();o.has(l)||o.set(l,[]),o.get(l).push(d)}u=R(Array.from(o.keys())).map(d=>{const l=o.get(d)||[];return`
          <section class="qr-cat-section" id="qr-sec-${s(D(d))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${s(d)}</span>
                <span class="qr-cat-pill-count">${l.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${l.map(q=>Q(q,c)).join("")}
            </div>
          </section>
        `}).join("")}else{const o=t.popularOnly?"Chef Bestsellers":n?`Search results for "${t.search.trim()}"`:t.category;u=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${s(o)}</span>
              <span class="qr-cat-pill-count">${v.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${v.map(a=>Q(a,c)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${i}<main class="qr-menu-feed">${u}</main>`}function j(){const r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;const{count:e,subtotal:n}=z(),c=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${c?`
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${t.orderedCats.length})
            </button>
          `:""}
          ${e>0?`
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${n.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${s(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function X(){const r=t.customizeProduct;if(!r)return;let e=0;m.querySelectorAll(".qr-mod-checkbox:checked").forEach(p=>{e+=Number(p.getAttribute("data-mod-price")||0)});const n=(Number(r.price)||0)+e,c=document.getElementById("btnQrAddCustomized");c&&(c.textContent=`Add Item to Order • ₹${n.toFixed(0)}`)}function g(){const r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;const n=t.customizeProduct,c=n?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${s(O(n.image))}" alt="${s(n.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${s(n.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(n.price||0).toFixed(0)} &bull; ${s(n.category||"Special")}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(e.modifiers||[]).map(i=>`
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${s(i.name)}" data-mod-price="${Number(i.price||0)}" />
                  ${s(i.name)}
                </span>
                <strong>${Number(i.price||0)>0?`+&#8377;${Number(i.price||0).toFixed(0)}`:"Free"}</strong>
              </label>
            `).join("")}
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
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add Item to Order &bull; &#8377;${Number(n.price||0).toFixed(0)}</button>
        </div>
      </div>
    `:"",{subtotal:p}=z(),v=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${s(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((i,u)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${s(i.productName)}</div>
                      ${i.modifiers&&i.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${s(i.modifiers.join(", "))}</div>`:""}
                      ${i.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${s(i.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(i.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${u}">&minus;</button>
                      <span class="qr-qty-val">${i.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${u}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:56px; text-align:right; font-variant-numeric:tabular-nums;">&#8377;${(i.unitPrice*i.quantity).toFixed(0)}</div>
                  </div>
                `).join("")}
              </div>

              <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; border-radius:12px; padding:10px 12px; font-size:0.79rem; font-weight:700; margin-bottom:13px;">
                No online payment required now. Your order goes straight to the kitchen &amp; will be added to your Final Bill on <strong>${s(e.tableName)}</strong>.
              </div>

              ${t.submitError?`<div class="qr-error-box">${s(t.submitError)}</div>`:""}

              <div class="qr-guest-box">
                <div class="qr-guest-box-title">Guest Details (for KOT &amp; Final Printed Bill)</div>
                <div class="qr-field">
                  <label for="qrGuestNameInput">Your Name *</label>
                  <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${s(t.guestName)}" maxlength="80" required />
                </div>
                <div class="qr-field">
                  <label for="qrGuestPhoneInput">Mobile Number *</label>
                  <input type="tel" inputmode="numeric" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${s(t.guestPhone)}" maxlength="15" required />
                </div>
                <div class="qr-field">
                  <label for="qrOrderNotesInput">Kitchen Note (Optional)</label>
                  <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${s(t.orderNotes)}" maxlength="300" />
                </div>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 2px 14px;">
                <span>Order Total (Post-Bill)</span>
                <span style="font-variant-numeric:tabular-nums;">&#8377;${p.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen • ₹${p.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",h=t.trackedOrders.reduce((i,u)=>{const o=u.summary;return o&&o.status==="Active"?i+(Number(o.grandTotal)||0):i},0),f=t.trackerOpen?`
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Live Table Orders &bull; ${s(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${t.trackedOrders.length===0?`<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this phone yet.</div>`:`
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:14px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.8rem; color:#9a3412; font-weight:800;">Running Table Total</div>
                  <div style="font-size:0.74rem; color:#78716c;">Settle final bill at checkout</div>
                </div>
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${h.toFixed(2)}</div>
              </div>
              ${t.trackedOrders.map(i=>{const u=i.summary;if(!u)return"";const o=u.status==="Completed",a=String(u.kitchenStatus||"Pending"),d=o||["In Progress","Preparing","Ready","Served"].includes(a),l=o||["Ready","Served"].includes(a);return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(u.tokenNumber||0)}</strong>
                        ${u.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${s(u.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${l?"ready":""}">
                        ${o?"Final Bill Settled":`Kitchen: ${s(a)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${o?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${o?"complete":d?"done":""}">2. Cooking</div>
                      <div class="qr-step ${l?"complete":""}">3. ${o?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${s(u.customerName)}</strong> &bull; ${s(u.time||"")}
                    </div>
                    ${(u.items||[]).map(q=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${s(q.productName)} &times; ${Number(q.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(q.price||0)*Number(q.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${s(u.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(u.grandTotal||0).toFixed(2)}</span>
                    </div>
                  </div>
                `}).join("")}
              <button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Order More Dishes</button>
            `}
        </div>
      </div>
    `:"",$=t.catIndexOpen?`
      <div class="qr-sheet-backdrop open" id="qrCatIndexBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Jump to Category</div>
            <button type="button" class="qr-close-btn" data-qr-close-index="1">&times;</button>
          </div>
          <div class="qr-index-grid">
            ${t.orderedCats.map(i=>{const u=t.categoryCounts.get(i)||0;return u?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${s(i)}">
                  <span>${s(i)}</span>
                  <span class="qr-cat-pill-count">${u}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${c}${v}${f}${$}`}function M(){const r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${s(t.toastMsg)}</div>`:"")}function N(){if(t.loading){m.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;return}if(t.error||!t.menu){m.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${s(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}Y(),E(),W(),I(),j(),g(),M()}m.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&X()}),m.addEventListener("click",r=>{var o;const e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";const a=document.getElementById("qrSearchInput");a&&(a.value="",a.focus());const d=document.getElementById("btnQrClearSearch");d&&(d.style.display="none"),I();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;const a=document.getElementById("qrSearchInput");a&&(a.value="");const d=document.getElementById("btnQrClearSearch");d&&(d.style.display="none");const l=document.getElementById("btnQrVegToggle");l&&l.classList.remove("active"),C(),I();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",C(),I();return}const n=e.closest("[data-qr-cat]");if(n){t.popularOnly=!1,t.category=n.getAttribute("data-qr-cat")||"All",C(),I();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;const a=document.getElementById("btnQrVegToggle");a&&a.classList.toggle("active",t.vegOnly),I();return}const c=e.closest("[data-qr-add]");if(c){F(c.getAttribute("data-qr-add"));return}const p=e.closest("[data-qr-inc]");if(p){F(p.getAttribute("data-qr-inc"));return}const v=e.closest("[data-qr-dec]");if(v){U(v.getAttribute("data-qr-dec"));return}const h=e.closest("[data-qr-customize]");if(h&&t.menu){const a=h.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(d=>String(d.id)===String(a))||null,g();return}const f=e.closest("[data-qr-note-preset]");if(f){const a=document.getElementById("qrModInstructions"),d=f.getAttribute("data-qr-note-preset")||"";if(a&&d){const l=a.value.trim();l.toLowerCase().includes(d.toLowerCase())||(a.value=l?`${l}, ${d}`:d)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,g();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){const a=t.customizeProduct,d=[];let l=0;m.querySelectorAll(".qr-mod-checkbox:checked").forEach(B=>{d.push(B.value),l+=Number(B.getAttribute("data-mod-price")||0)});const q=(((o=document.getElementById("qrModInstructions"))==null?void 0:o.value)||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:a.id,productName:a.name,unitPrice:(Number(a.price)||0)+l,quantity:1,modifiers:d,instructions:q,image:O(a.image)}),t.pendingIdemKey=null,t.customizeProduct=null,x(a.id),g(),P(`Added ${a.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,g();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,g();return}const $=e.closest("[data-qr-jump-cat]");if($){const a=$.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";const d=document.getElementById("qrSearchInput");d&&(d.value="");const l=document.getElementById("btnQrClearSearch");l&&(l.style.display="none"),t.category="All",C(),I(),g();const q=document.getElementById(`qr-sec-${D(a)}`);if(q){const B=q.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,B),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",g();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){const a=document.getElementById("qrGuestNameInput"),d=document.getElementById("qrGuestPhoneInput"),l=document.getElementById("qrOrderNotesInput");a&&(t.guestName=a.value),d&&(t.guestPhone=d.value),l&&(t.orderNotes=l.value),t.cartOpen=!1,g();return}const i=e.closest("[data-cart-inc]");if(i){const a=Number(i.getAttribute("data-cart-inc"));if(t.cart[a]){const d=t.cart[a].productId;t.cart[a].quantity=Math.min(50,t.cart[a].quantity+1),t.pendingIdemKey=null,x(d),g()}return}const u=e.closest("[data-cart-dec]");if(u){const a=Number(u.getAttribute("data-cart-dec"));if(t.cart[a]){const d=t.cart[a].productId;t.cart[a].quantity>1?t.cart[a].quantity-=1:t.cart.splice(a,1),t.pendingIdemKey=null,x(d),g()}return}if(e.closest("#btnSubmitQrOrder")){J();return}if(e.closest("#btnOpenOrderTracker")){t.trackerOpen=!0,A(),g();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,g())});async function Z(){if(N(),!b){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",N();return}try{const r=await fetch(`${y}/api/public/qr/menu?t=${encodeURIComponent(b)}`),e=await r.json().catch(()=>({}));if(!r.ok||!e.valid)throw new Error(e&&e.error||"Invalid or expired table QR code.");t.menu=e;const n=new Map;for(const c of e.products||[]){const p=String(c.category||"Special").trim();n.set(p,(n.get(p)||0)+1)}t.categoryCounts=n,t.orderedCats=R(Array.from(n.keys())),t.loading=!1,N(),await A(),t.pollTimer||(t.pollTimer=setInterval(A,1e4))}catch(r){t.loading=!1,t.error=r&&r.message||"Could not load table menu.",N()}}Z()}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",H):H());
