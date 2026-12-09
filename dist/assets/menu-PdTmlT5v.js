import"./modulepreload-polyfill-B5Qt9EMX.js";const K=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function s(m){return String(m??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function B(m){const h=String(m||"").trim();return h&&(h.startsWith("/")||h.startsWith("data:image/"))?h:"/chinese_wala_logo.svg"}function rt(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function nt(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function j(m){return String(m||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function R(m=[]){const h=new Map(K.map((w,b)=>[w.toLowerCase(),b]));return[...m].sort((w,b)=>{const I=h.has(w.toLowerCase())?h.get(w.toLowerCase()):999,C=h.has(b.toLowerCase())?h.get(b.toLowerCase()):999;return I!==C?I-C:w.localeCompare(b)})}function at(){if(typeof window>"u"||typeof document>"u")return;const m=document.getElementById("qrMenuRoot");if(!m||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),m.dataset.qrBound==="true"))return;m.dataset.qrBound="true";const h=rt(),w=new URLSearchParams(window.location.search||""),b=(w.get("t")||w.get("token")||"").trim(),I=b?`cw_qr_orders_${b.slice(0,16)}`:"",C="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{const r=JSON.parse(localStorage.getItem(C)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(I){const r=JSON.parse(sessionStorage.getItem(I)||"[]");Array.isArray(r)&&(t.trackedOrders=r.filter(e=>e&&e.id&&e.orderViewToken))}}catch{}function P(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),M(),t.toastTimer=setTimeout(()=>{t.toastMsg="",M()},2200)}function L(){try{I&&sessionStorage.setItem(I,JSON.stringify(t.trackedOrders.slice(-20)))}catch{}}function V(){try{localStorage.setItem(C,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function G(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function J(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,n)=>e+n.quantity,0)}function z(){let r=0,e=0;for(const n of t.cart)r+=(Number(n.unitPrice)||0)*(Number(n.quantity)||0),e+=Number(n.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function T(r,e=!1){const n=J(r),o=s(r);return n>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${o}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${n}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${o}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${o}">ADD +</button>`}function x(r){if(r!=null){const e=String(r);m.querySelectorAll("[data-dish-cta]").forEach(n=>{if(n.getAttribute("data-dish-cta")===e){const o=n.getAttribute("data-cta-compact")==="1";n.innerHTML=T(e,o)}})}_()}function F(r){if(!t.menu||!Array.isArray(t.menu.products))return;const e=t.menu.products.find(o=>String(o.id)===String(r));if(!e)return;const n=G(e.id);n>=0?t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:B(e.image)}),P(`Added ${e.name}`)),t.pendingIdemKey=null,x(e.id)}function U(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,x(r);return}}async function A(){if(!b||t.trackedOrders.length===0)return;let r=!1;await Promise.all(t.trackedOrders.map(async e=>{try{const n=`${h}/api/public/qr/orders/${encodeURIComponent(e.id)}?t=${encodeURIComponent(b)}&ot=${encodeURIComponent(e.orderViewToken)}`,o=await fetch(n);if(o.ok){const d=await o.json();d&&d.order&&(e.summary=d.order,r=!0)}}catch{}})),r&&(L(),E(),t.trackerOpen&&f())}async function W(){if(t.submitting||!t.menu||t.cart.length===0)return;const r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),n=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),n&&(t.orderNotes=n.value);const o=String(t.guestName||"").trim(),d=String(t.guestPhone||"").replace(/\D/g,"");if(o.length<2){t.submitError="Please enter your name (at least 2 characters).",f();return}if(d.length<10){t.submitError="Please enter a valid 10-digit mobile number.",f();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=nt()),f();try{const g={token:b,customerName:o,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(c=>({productId:c.productId,quantity:c.quantity,modifiers:c.modifiers||[],instructions:c.instructions||""}))},y=await fetch(`${h}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(g)}),v=await y.json().catch(()=>({}));if(!y.ok||!v.order)throw new Error(v&&v.error||"Failed to place order. Please try again.");V(),t.trackedOrders.unshift({id:v.order.id,orderViewToken:v.orderViewToken,summary:v.order}),L();const $=t.cart.map(c=>c.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(const c of $)x(c);E(),P(`${v.order.kotNumber||"Order"} sent to kitchen!`)}catch(g){t.submitError=g&&g.message||"Could not submit order."}finally{t.submitting=!1,f()}}function Y(){document.getElementById("qrHeroSlot")||(m.innerHTML=`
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
    `}function O(){const r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;const n=(e.products||[]).length,o=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${n}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(const d of t.orderedCats){const g=t.categoryCounts.get(d)||0;g!==0&&o.push(`
        <button type="button" class="qr-cat-pill ${t.category===d&&!t.popularOnly?"active":""}" data-qr-cat="${s(d)}">
          ${s(d)} <span class="qr-cat-count">${g}</span>
        </button>
      `)}r.innerHTML=o.join("")}function X(){const r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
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
    `;const e=document.getElementById("qrSearchInput"),n=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",o=>{t.search=o.target.value,n&&(n.style.display=t.search.trim()?"inline-flex":"none"),S()}),O()}function Q(r,e,n=!1){const o=!!(r.isPopular||r.isFavorite),d=n?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${o?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${s(r.name)}</div>
          <div class="qr-dish-cat">${s(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${s(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${s(B(r.image))}" alt="${s(r.name)}" class="qr-dish-img" width="110" height="98" ${d} />
          <div class="qr-dish-cta-float" data-dish-cta="${s(r.id)}">
            ${T(r.id,!1)}
          </div>
        </div>
      </article>
    `}function S(){const r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;const n=t.search.trim().toLowerCase(),o=Array.isArray(e.modifiers)&&e.modifiers.length>0,d=e.products||[],g=d.filter(i=>!(t.popularOnly&&!i.isPopular&&!i.isFavorite||!t.popularOnly&&t.category!=="All"&&i.category!==t.category||t.vegOnly&&!i.isVeg||n&&!`${i.name} ${i.category}`.toLowerCase().includes(n)));if(g.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}const y=t.category==="All"&&!t.popularOnly&&!n,v=new Map(K.map((i,a)=>[i.toLowerCase(),a])),$=y?d.filter(i=>(i.isPopular||i.isFavorite)&&(!t.vegOnly||i.isVeg)).sort((i,a)=>{const l=v.has(String(i.category||"").toLowerCase())?v.get(String(i.category||"").toLowerCase()):999,u=v.has(String(a.category||"").toLowerCase())?v.get(String(a.category||"").toLowerCase()):999;return l!==u?l-u:String(i.name||"").localeCompare(String(a.name||""))}).slice(0,12):[],c=$.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${s(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${$.map((i,a)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${s(B(i.image))}" alt="${s(i.name)}" class="qr-pop-img" width="176" height="112" ${a<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${i.isVeg?"":"nonveg"}"></span>
                  <span>${s(i.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(i.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${s(i.id)}" data-cta-compact="1">
                    ${T(i.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"";let p="";if(t.category==="All"&&!t.popularOnly&&!n){const i=new Map;for(const l of g){const u=String(l.category||"Special").trim();i.has(u)||i.set(u,[]),i.get(u).push(l)}p=R(Array.from(i.keys())).map((l,u)=>{const q=i.get(l)||[];return`
          <section class="qr-cat-section" id="qr-sec-${s(j(l))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${s(l)}</span>
                <span class="qr-cat-pill-count">${q.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${q.map((k,et)=>Q(k,o,u===0&&et<4)).join("")}
            </div>
          </section>
        `}).join("")}else{const i=t.popularOnly?"Chef Bestsellers":n?`Search results for "${t.search.trim()}"`:t.category;p=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${s(i)}</span>
              <span class="qr-cat-pill-count">${g.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${g.map((a,l)=>Q(a,o,l<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${c}<main class="qr-menu-feed">${p}</main>`}function _(){const r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;const{count:e,subtotal:n}=z(),o=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${o?`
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
    `}function Z(){const r=t.customizeProduct;if(!r)return;let e=0;m.querySelectorAll(".qr-mod-checkbox:checked").forEach(d=>{e+=Number(d.getAttribute("data-mod-price")||0)});const n=(Number(r.price)||0)+e,o=document.getElementById("btnQrAddCustomized");o&&(o.textContent=`Add Item to Order • ₹${n.toFixed(0)}`)}function f(){const r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;const n=t.customizeProduct,o=n?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${s(B(n.image))}" alt="${s(n.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${s(n.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(n.price||0).toFixed(0)} &bull; ${s(n.category||"Special")}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(e.modifiers||[]).map(c=>`
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${s(c.name)}" data-mod-price="${Number(c.price||0)}" />
                  ${s(c.name)}
                </span>
                <strong>${Number(c.price||0)>0?`+&#8377;${Number(c.price||0).toFixed(0)}`:"Free"}</strong>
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
    `:"",{subtotal:d}=z(),g=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${s(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((c,p)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${s(c.productName)}</div>
                      ${c.modifiers&&c.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${s(c.modifiers.join(", "))}</div>`:""}
                      ${c.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${s(c.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(c.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${p}">&minus;</button>
                      <span class="qr-qty-val">${c.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${p}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:56px; text-align:right; font-variant-numeric:tabular-nums;">&#8377;${(c.unitPrice*c.quantity).toFixed(0)}</div>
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
                <span style="font-variant-numeric:tabular-nums;">&#8377;${d.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen • ₹${d.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",y=t.trackedOrders.reduce((c,p)=>{const i=p.summary;return i&&i.status==="Active"?c+(Number(i.grandTotal)||0):c},0),v=t.trackerOpen?`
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
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${y.toFixed(2)}</div>
              </div>
              ${t.trackedOrders.map(c=>{const p=c.summary;if(!p)return"";const i=p.status==="Completed",a=String(p.kitchenStatus||"Pending"),l=i||["In Progress","Preparing","Ready","Served"].includes(a),u=i||["Ready","Served"].includes(a);return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(p.tokenNumber||0)}</strong>
                        ${p.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${s(p.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${u?"ready":""}">
                        ${i?"Final Bill Settled":`Kitchen: ${s(a)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${i?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${i?"complete":l?"done":""}">2. Cooking</div>
                      <div class="qr-step ${u?"complete":""}">3. ${i?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${s(p.customerName)}</strong> &bull; ${s(p.time||"")}
                    </div>
                    ${(p.items||[]).map(q=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${s(q.productName)} &times; ${Number(q.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(q.price||0)*Number(q.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${s(p.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(p.grandTotal||0).toFixed(2)}</span>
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
            ${t.orderedCats.map(c=>{const p=t.categoryCounts.get(c)||0;return p?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${s(c)}">
                  <span>${s(c)}</span>
                  <span class="qr-cat-pill-count">${p}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${o}${g}${v}${$}`}function M(){const r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${s(t.toastMsg)}</div>`:"")}function N(){if(t.loading){m.innerHTML=`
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
      `;return}Y(),E(),X(),S(),_(),f(),M()}m.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&Z()}),m.addEventListener("click",r=>{var i;const e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";const a=document.getElementById("qrSearchInput");a&&(a.value="",a.focus());const l=document.getElementById("btnQrClearSearch");l&&(l.style.display="none"),S();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;const a=document.getElementById("qrSearchInput");a&&(a.value="");const l=document.getElementById("btnQrClearSearch");l&&(l.style.display="none");const u=document.getElementById("btnQrVegToggle");u&&u.classList.remove("active"),O(),S();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",O(),S();return}const n=e.closest("[data-qr-cat]");if(n){t.popularOnly=!1,t.category=n.getAttribute("data-qr-cat")||"All",O(),S();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;const a=document.getElementById("btnQrVegToggle");a&&a.classList.toggle("active",t.vegOnly),S();return}const o=e.closest("[data-qr-add]");if(o){F(o.getAttribute("data-qr-add"));return}const d=e.closest("[data-qr-inc]");if(d){F(d.getAttribute("data-qr-inc"));return}const g=e.closest("[data-qr-dec]");if(g){U(g.getAttribute("data-qr-dec"));return}const y=e.closest("[data-qr-customize]");if(y&&t.menu){const a=y.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(l=>String(l.id)===String(a))||null,f();return}const v=e.closest("[data-qr-note-preset]");if(v){const a=document.getElementById("qrModInstructions"),l=v.getAttribute("data-qr-note-preset")||"";if(a&&l){const u=a.value.trim();u.toLowerCase().includes(l.toLowerCase())||(a.value=u?`${u}, ${l}`:l)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,f();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){const a=t.customizeProduct,l=[];let u=0;m.querySelectorAll(".qr-mod-checkbox:checked").forEach(k=>{l.push(k.value),u+=Number(k.getAttribute("data-mod-price")||0)});const q=(((i=document.getElementById("qrModInstructions"))==null?void 0:i.value)||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:a.id,productName:a.name,unitPrice:(Number(a.price)||0)+u,quantity:1,modifiers:l,instructions:q,image:B(a.image)}),t.pendingIdemKey=null,t.customizeProduct=null,x(a.id),f(),P(`Added ${a.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,f();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,f();return}const $=e.closest("[data-qr-jump-cat]");if($){const a=$.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";const l=document.getElementById("qrSearchInput");l&&(l.value="");const u=document.getElementById("btnQrClearSearch");u&&(u.style.display="none"),t.category="All",O(),S(),f();const q=document.getElementById(`qr-sec-${j(a)}`);if(q){const k=q.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,k),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",f();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){const a=document.getElementById("qrGuestNameInput"),l=document.getElementById("qrGuestPhoneInput"),u=document.getElementById("qrOrderNotesInput");a&&(t.guestName=a.value),l&&(t.guestPhone=l.value),u&&(t.orderNotes=u.value),t.cartOpen=!1,f();return}const c=e.closest("[data-cart-inc]");if(c){const a=Number(c.getAttribute("data-cart-inc"));if(t.cart[a]){const l=t.cart[a].productId;t.cart[a].quantity=Math.min(50,t.cart[a].quantity+1),t.pendingIdemKey=null,x(l),f()}return}const p=e.closest("[data-cart-dec]");if(p){const a=Number(p.getAttribute("data-cart-dec"));if(t.cart[a]){const l=t.cart[a].productId;t.cart[a].quantity>1?t.cart[a].quantity-=1:t.cart.splice(a,1),t.pendingIdemKey=null,x(l),f()}return}if(e.closest("#btnSubmitQrOrder")){W();return}if(e.closest("#btnOpenOrderTracker")){t.trackerOpen=!0,A(),f();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,f())});function D(r){t.menu=r;const e=new Map;for(const n of r.products||[]){const o=String(n.category||"Special").trim();e.set(o,(e.get(o)||0)+1)}t.categoryCounts=e,t.orderedCats=R(Array.from(e.keys())),t.loading=!1,t.error=""}async function tt(){if(!b){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",N();return}const r=`cw_qr_menu_v1_${b.slice(0,16)}`;let e=!1,n="";try{const o=sessionStorage.getItem(r);if(o){const d=JSON.parse(o);d&&d.data&&d.data.valid&&Date.now()-Number(d.ts||0)<18e4&&(D(d.data),n=`${d.data.tableName}:${(d.data.products||[]).length}:${(d.data.modifiers||[]).length}`,e=!0,N())}}catch{}e||N();try{let o=!1,d={};if(!h&&window.__cwQrMenuToken===b&&window.__cwQrMenuPromise){const y=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,y&&(o=!!y.ok,d=y.data||{})}if(!o&&(!d||!d.error)){const y=await fetch(`${h}/api/public/qr/menu?t=${encodeURIComponent(b)}`);o=y.ok,d=await y.json().catch(()=>({}))}if(!o||!d.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(d&&d.error||"Invalid or expired table QR code.")}try{sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:d}))}catch{}const g=`${d.tableName}:${(d.products||[]).length}:${(d.modifiers||[]).length}`;D(d),(!e||g!==n)&&N(),await A(),t.pollTimer||(t.pollTimer=setInterval(A,1e4))}catch(o){(!e||o)&&(t.menu=null,t.loading=!1,t.error=o&&o.message||"Could not load table menu.",N())}}tt()}function st(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;const m=document.createElement("link");m.id="cwQrFontCss",m.rel="stylesheet",m.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(m)}function H(){at(),setTimeout(st,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",H):H());
