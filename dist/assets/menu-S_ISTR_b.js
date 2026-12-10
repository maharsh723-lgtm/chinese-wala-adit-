import"./modulepreload-polyfill-B5Qt9EMX.js";const J=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function i(g){return String(g??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function T(g){const h=String(g||"").trim();return h&&(h.startsWith("/")||h.startsWith("data:image/"))?h:"/chinese_wala_logo.svg"}function it(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function ot(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function R(g){return String(g||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function V(g=[]){const h=new Map(J.map((I,y)=>[I.toLowerCase(),y]));return[...g].sort((I,y)=>{const w=h.has(I.toLowerCase())?h.get(I.toLowerCase()):999,S=h.has(y.toLowerCase())?h.get(y.toLowerCase()):999;return w!==S?w-S:I.localeCompare(y)})}function dt(){if(typeof window>"u"||typeof document>"u")return;const g=document.getElementById("qrMenuRoot");if(!g||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),g.dataset.qrBound==="true"))return;g.dataset.qrBound="true";const h=it(),I=new URLSearchParams(window.location.search||""),y=(I.get("t")||I.get("token")||"").trim(),w=y?`cw_qr_orders_${y}`:"",S=y?`cw_qr_orders_${y.slice(0,16)}`:"",k=y?`cw_qr_cart_${y}`:"",F="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,sessionSettled:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{const r=JSON.parse(localStorage.getItem(F)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(w){let r=JSON.parse(localStorage.getItem(w)||"null");if(!Array.isArray(r)&&S){const e=JSON.parse(localStorage.getItem(S)||"null"),n=JSON.parse(sessionStorage.getItem(S)||"null");r=Array.isArray(e)?e:Array.isArray(n)?n:[]}if(Array.isArray(r)){const e=new Map;r.forEach(n=>{n&&n.id&&n.orderViewToken&&e.set(String(n.id),n)}),t.trackedOrders=Array.from(e.values())}}}catch{}try{if(k){const r=JSON.parse(localStorage.getItem(k)||"[]");Array.isArray(r)&&(t.cart=r.filter(e=>e&&e.productId&&Number(e.quantity)>0))}}catch{}function N(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),L(),t.toastTimer=setTimeout(()=>{t.toastMsg="",L()},2600)}function z(){try{w&&localStorage.removeItem(w),S&&(localStorage.removeItem(S),sessionStorage.removeItem(S)),k&&localStorage.removeItem(k)}catch{}}function _(){try{if(!w)return;const r=t.trackedOrders.filter(e=>e&&e.id&&e.orderViewToken&&(!e.summary||e.summary.status==="Active"));r.length>0?localStorage.setItem(w,JSON.stringify(r.slice(-20))):(localStorage.removeItem(w),S&&(localStorage.removeItem(S),sessionStorage.removeItem(S)))}catch{}}function U(){try{if(!k)return;t.cart.length>0?localStorage.setItem(k,JSON.stringify(t.cart.slice(0,50))):localStorage.removeItem(k)}catch{}}function W(){try{localStorage.setItem(F,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function Y(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function X(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,n)=>e+n.quantity,0)}function Q(){let r=0,e=0;for(const n of t.cart)r+=(Number(n.unitPrice)||0)*(Number(n.quantity)||0),e+=Number(n.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function M(r,e=!1){const n=X(r),s=i(r);return n>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${s}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${n}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${s}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${s}">ADD +</button>`}function x(r){if(U(),r!=null){const e=String(r);g.querySelectorAll("[data-dish-cta]").forEach(n=>{if(n.getAttribute("data-dish-cta")===e){const s=n.getAttribute("data-cta-compact")==="1";n.innerHTML=M(e,s)}})}K()}function D(r){if(!t.menu||!Array.isArray(t.menu.products))return;const e=t.menu.products.find(s=>String(s.id)===String(r));if(!e)return;const n=Y(e.id);n>=0?t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:T(e.image)}),N(`Added ${e.name}`)),t.pendingIdemKey=null,x(e.id)}function Z(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,x(r);return}}async function B({isInitialBoot:r=!1}={}){if(!y||t.trackedOrders.length===0)return;let e=!1,n=!1,s=!1;const c=r&&t.trackedOrders.length>0;await Promise.all(t.trackedOrders.map(async l=>{try{const q=`${h}/api/public/qr/orders/${encodeURIComponent(l.id)}?t=${encodeURIComponent(y)}&ot=${encodeURIComponent(l.orderViewToken)}&_ts=${Date.now()}`,o=await fetch(q);if(o.ok){const m=await o.json();m&&m.order&&((l.summary&&l.summary.status)==="Active"&&m.order.status==="Completed"&&(s=!0),l.summary=m.order,l._missingOnServer=!1,e=!0)}else(o.status===404||o.status===403)&&(l._missingOnServer=!0,e=!0)}catch{n=!0}})),n||(t.trackedOrders=t.trackedOrders.filter(l=>!l._missingOnServer));const f=t.trackedOrders.filter(l=>l&&l.summary&&l.summary.status==="Active"),v=t.trackedOrders.filter(l=>l&&l.summary&&l.summary.status==="Completed");f.length>0?(t.sessionSettled=!1,_()):n||(z(),r?(t.trackedOrders=[],t.sessionSettled=!1,e=!0,c&&v.length>0&&N("Previous Final Bill was settled. Starting a fresh table session.")):t.trackedOrders.length>0&&(t.sessionSettled=!0,s&&N("Final Bill settled! Thank you for dining with us."))),e&&(E(),t.trackerOpen&&b())}async function tt(){if(t.submitting||!t.menu||t.cart.length===0)return;const r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),n=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),n&&(t.orderNotes=n.value);const s=String(t.guestName||"").trim(),c=String(t.guestPhone||"").replace(/\D/g,"");if(s.length<2){t.submitError="Please enter your name (at least 2 characters).",b();return}if(c.length<10){t.submitError="Please enter a valid 10-digit mobile number.",b();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=ot()),b();try{const f={token:y,customerName:s,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(o=>({productId:o.productId,quantity:o.quantity,modifiers:o.modifiers||[],instructions:o.instructions||""}))},v=await fetch(`${h}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(f)}),l=await v.json().catch(()=>({}));if(!v.ok||!l.order)throw new Error(l&&l.error||"Failed to place order. Please try again.");W(),t.sessionSettled&&(t.trackedOrders=[],t.sessionSettled=!1),t.trackedOrders.unshift({id:l.order.id,orderViewToken:l.orderViewToken,summary:l.order}),_();const q=t.cart.map(o=>o.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(const o of q)x(o);E(),N(`${l.order.kotNumber||"Order"} sent to kitchen!`)}catch(f){t.submitError=f&&f.message||"Could not submit order."}finally{t.submitting=!1,b()}}function et(){document.getElementById("qrHeroSlot")||(g.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function E(){const r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;const n=t.trackedOrders.length,s=t.trackedOrders.filter(l=>l&&l.summary&&l.summary.status==="Active"),c=s.reduce((l,q)=>l+(Number(q.summary&&q.summary.grandTotal)||0),0),f=s[0]&&s[0].summary?s[0].summary:null;let v="";if(s.length>0){const l=f?String(f.kitchenStatus||"Pending"):"Pending";v=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${s.length} Active Table Order${s.length>1?"s":""}</strong>
            &bull; &#8377;${c.toFixed(0)} &bull; Kitchen: ${i(l)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `}else t.sessionSettled&&n>0&&(v=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span><strong>Final Bill Settled</strong> &bull; Thank you for dining with us!</span>
          <span class="qr-active-session-cta">View Bill</span>
        </button>
      `);r.innerHTML=`
      <header class="qr-hero">
        <div class="qr-hero-top">
          <div class="qr-brand">
            <div class="qr-brand-logo-wrap">
              <img src="/chinese_wala_logo.svg" alt="Chinese Wala" />
            </div>
            <div>
              <div class="qr-brand-title">${i(e.restaurantName||"Chinese Wala")}</div>
              <div class="qr-brand-sub">
                <span>${i(e.store)}</span>
                <span class="qr-pureveg-tag"><span class="qr-veg-dot"></span> Pure Veg Kitchen</span>
              </div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill"><span class="qr-table-dot"></span>${i(e.tableName)}</span>
            ${n>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${n})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${i(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${v}
      </header>
    `}function A(){const r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;const n=(e.products||[]).length,s=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${n}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(const c of t.orderedCats){const f=t.categoryCounts.get(c)||0;f!==0&&s.push(`
        <button type="button" class="qr-cat-pill ${t.category===c&&!t.popularOnly?"active":""}" data-qr-cat="${i(c)}">
          ${i(c)} <span class="qr-cat-count">${f}</span>
        </button>
      `)}r.innerHTML=s.join("")}function rt(){const r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
      <section class="qr-controls-sticky">
        <div class="qr-search-row">
          <div class="qr-search-wrap">
            <span class="qr-search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </span>
            <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search dishes, noodles, momos..." value="${i(t.search)}" autocomplete="off" />
            <button type="button" id="btnQrClearSearch" class="qr-search-clear" style="display:none;" aria-label="Clear search">&times;</button>
          </div>
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${t.vegOnly?"active":""}">
            <span class="qr-veg-dot"></span> Veg
          </button>
        </div>
        <div class="qr-cat-strip" id="qrCatStrip"></div>
      </section>
    `;const e=document.getElementById("qrSearchInput"),n=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",s=>{t.search=s.target.value,n&&(n.style.display=t.search.trim()?"inline-flex":"none"),O()}),A()}function j(r,e,n=!1){const s=!!(r.isPopular||r.isFavorite),c=n?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${s?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${i(r.name)}</div>
          <div class="qr-dish-cat">${i(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${i(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${i(T(r.image))}" alt="${i(r.name)}" class="qr-dish-img" width="110" height="98" ${c} />
          <div class="qr-dish-cta-float" data-dish-cta="${i(r.id)}">
            ${M(r.id,!1)}
          </div>
        </div>
      </article>
    `}function O(){const r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;const n=t.search.trim().toLowerCase(),s=Array.isArray(e.modifiers)&&e.modifiers.length>0,c=e.products||[],f=c.filter(d=>!(t.popularOnly&&!d.isPopular&&!d.isFavorite||!t.popularOnly&&t.category!=="All"&&d.category!==t.category||t.vegOnly&&!d.isVeg||n&&!`${d.name} ${d.category}`.toLowerCase().includes(n)));if(f.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}const v=t.category==="All"&&!t.popularOnly&&!n,l=new Map(J.map((d,a)=>[d.toLowerCase(),a])),q=v?c.filter(d=>(d.isPopular||d.isFavorite)&&(!t.vegOnly||d.isVeg)).sort((d,a)=>{const u=l.has(String(d.category||"").toLowerCase())?l.get(String(d.category||"").toLowerCase()):999,p=l.has(String(a.category||"").toLowerCase())?l.get(String(a.category||"").toLowerCase()):999;return u!==p?u-p:String(d.name||"").localeCompare(String(a.name||""))}).slice(0,12):[],o=q.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${i(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${q.map((d,a)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${i(T(d.image))}" alt="${i(d.name)}" class="qr-pop-img" width="176" height="112" ${a<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${d.isVeg?"":"nonveg"}"></span>
                  <span>${i(d.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(d.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${i(d.id)}" data-cta-compact="1">
                    ${M(d.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"";let m="";if(t.category==="All"&&!t.popularOnly&&!n){const d=new Map;for(const u of f){const p=String(u.category||"Special").trim();d.has(p)||d.set(p,[]),d.get(p).push(u)}m=V(Array.from(d.keys())).map((u,p)=>{const $=d.get(u)||[];return`
          <section class="qr-cat-section" id="qr-sec-${i(R(u))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${i(u)}</span>
                <span class="qr-cat-pill-count">${$.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${$.map((C,at)=>j(C,s,p===0&&at<4)).join("")}
            </div>
          </section>
        `}).join("")}else{const d=t.popularOnly?"Chef Bestsellers":n?`Search results for "${t.search.trim()}"`:t.category;m=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${i(d)}</span>
              <span class="qr-cat-pill-count">${f.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${f.map((a,u)=>j(a,s,u<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${o}<main class="qr-menu-feed">${m}</main>`}function K(){const r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;const{count:e,subtotal:n}=Q(),s=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${s?`
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${t.orderedCats.length})
            </button>
          `:""}
          ${e>0?`
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${n.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${i(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function nt(){const r=t.customizeProduct;if(!r)return;let e=0;g.querySelectorAll(".qr-mod-checkbox:checked").forEach(c=>{e+=Number(c.getAttribute("data-mod-price")||0)});const n=(Number(r.price)||0)+e,s=document.getElementById("btnQrAddCustomized");s&&(s.textContent=`Add Item to Order • ₹${n.toFixed(0)}`)}function b(){const r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;const n=t.customizeProduct,s=n?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${i(T(n.image))}" alt="${i(n.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${i(n.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(n.price||0).toFixed(0)} &bull; ${i(n.category||"Special")}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(e.modifiers||[]).map(o=>`
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${i(o.name)}" data-mod-price="${Number(o.price||0)}" />
                  ${i(o.name)}
                </span>
                <strong>${Number(o.price||0)>0?`+&#8377;${Number(o.price||0).toFixed(0)}`:"Free"}</strong>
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
    `:"",{subtotal:c}=Q(),f=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${i(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((o,m)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${i(o.productName)}</div>
                      ${o.modifiers&&o.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${i(o.modifiers.join(", "))}</div>`:""}
                      ${o.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${i(o.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(o.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${m}">&minus;</button>
                      <span class="qr-qty-val">${o.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${m}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:56px; text-align:right; font-variant-numeric:tabular-nums;">&#8377;${(o.unitPrice*o.quantity).toFixed(0)}</div>
                  </div>
                `).join("")}
              </div>

              <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; border-radius:12px; padding:10px 12px; font-size:0.79rem; font-weight:700; margin-bottom:13px;">
                No online payment required now. Your order goes straight to the kitchen &amp; will be added to your Final Bill on <strong>${i(e.tableName)}</strong>.
              </div>

              ${t.submitError?`<div class="qr-error-box">${i(t.submitError)}</div>`:""}

              <div class="qr-guest-box">
                <div class="qr-guest-box-title">Guest Details (for KOT &amp; Final Printed Bill)</div>
                <div class="qr-field">
                  <label for="qrGuestNameInput">Your Name *</label>
                  <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${i(t.guestName)}" maxlength="80" required />
                </div>
                <div class="qr-field">
                  <label for="qrGuestPhoneInput">Mobile Number *</label>
                  <input type="tel" inputmode="numeric" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${i(t.guestPhone)}" maxlength="15" required />
                </div>
                <div class="qr-field">
                  <label for="qrOrderNotesInput">Kitchen Note (Optional)</label>
                  <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${i(t.orderNotes)}" maxlength="300" />
                </div>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 2px 14px;">
                <span>Order Total (Post-Bill)</span>
                <span style="font-variant-numeric:tabular-nums;">&#8377;${c.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen • ₹${c.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",v=t.trackedOrders.reduce((o,m)=>{const d=m.summary;return d&&d.status==="Active"?o+(Number(d.grandTotal)||0):o},0),l=t.trackerOpen?`
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Live Table Orders &bull; ${i(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${t.trackedOrders.length===0?`<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this phone yet.</div>`:`
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:14px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.8rem; color:#9a3412; font-weight:800;">Running Table Total</div>
                  <div style="font-size:0.74rem; color:#78716c;">Settle final bill at checkout</div>
                </div>
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${v.toFixed(2)}</div>
              </div>
              ${t.trackedOrders.map(o=>{const m=o.summary;if(!m)return"";const d=m.status==="Completed",a=String(m.kitchenStatus||"Pending"),u=d||["In Progress","Preparing","Ready","Served"].includes(a),p=d||["Ready","Served"].includes(a);return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(m.tokenNumber||0)}</strong>
                        ${m.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${i(m.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${p?"ready":""}">
                        ${d?"Final Bill Settled":`Kitchen: ${i(a)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${d?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${d?"complete":u?"done":""}">2. Cooking</div>
                      <div class="qr-step ${p?"complete":""}">3. ${d?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${i(m.customerName)}</strong> &bull; ${i(m.time||"")}
                    </div>
                    ${(m.items||[]).map($=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${i($.productName)} &times; ${Number($.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number($.price||0)*Number($.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${i(m.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(m.grandTotal||0).toFixed(2)}</span>
                    </div>
                  </div>
                `}).join("")}
              ${t.trackedOrders.some(o=>o&&o.summary&&o.summary.status==="Active")?'<button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Order More Dishes</button>':'<button type="button" class="qr-primary-btn" id="btnQrStartFreshSession">Start New Table Order</button>'}
            `}
        </div>
      </div>
    `:"",q=t.catIndexOpen?`
      <div class="qr-sheet-backdrop open" id="qrCatIndexBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Jump to Category</div>
            <button type="button" class="qr-close-btn" data-qr-close-index="1">&times;</button>
          </div>
          <div class="qr-index-grid">
            ${t.orderedCats.map(o=>{const m=t.categoryCounts.get(o)||0;return m?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${i(o)}">
                  <span>${i(o)}</span>
                  <span class="qr-cat-pill-count">${m}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${s}${f}${l}${q}`}function L(){const r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${i(t.toastMsg)}</div>`:"")}function P(){if(t.loading){g.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;return}if(t.error||!t.menu){g.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${i(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}et(),E(),rt(),O(),K(),b(),L()}g.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&nt()}),g.addEventListener("click",r=>{var d;const e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";const a=document.getElementById("qrSearchInput");a&&(a.value="",a.focus());const u=document.getElementById("btnQrClearSearch");u&&(u.style.display="none"),O();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;const a=document.getElementById("qrSearchInput");a&&(a.value="");const u=document.getElementById("btnQrClearSearch");u&&(u.style.display="none");const p=document.getElementById("btnQrVegToggle");p&&p.classList.remove("active"),A(),O();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",A(),O();return}const n=e.closest("[data-qr-cat]");if(n){t.popularOnly=!1,t.category=n.getAttribute("data-qr-cat")||"All",A(),O();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;const a=document.getElementById("btnQrVegToggle");a&&a.classList.toggle("active",t.vegOnly),O();return}const s=e.closest("[data-qr-add]");if(s){D(s.getAttribute("data-qr-add"));return}const c=e.closest("[data-qr-inc]");if(c){D(c.getAttribute("data-qr-inc"));return}const f=e.closest("[data-qr-dec]");if(f){Z(f.getAttribute("data-qr-dec"));return}const v=e.closest("[data-qr-customize]");if(v&&t.menu){const a=v.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(u=>String(u.id)===String(a))||null,b();return}const l=e.closest("[data-qr-note-preset]");if(l){const a=document.getElementById("qrModInstructions"),u=l.getAttribute("data-qr-note-preset")||"";if(a&&u){const p=a.value.trim();p.toLowerCase().includes(u.toLowerCase())||(a.value=p?`${p}, ${u}`:u)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,b();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){const a=t.customizeProduct,u=[];let p=0;g.querySelectorAll(".qr-mod-checkbox:checked").forEach(C=>{u.push(C.value),p+=Number(C.getAttribute("data-mod-price")||0)});const $=(((d=document.getElementById("qrModInstructions"))==null?void 0:d.value)||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:a.id,productName:a.name,unitPrice:(Number(a.price)||0)+p,quantity:1,modifiers:u,instructions:$,image:T(a.image)}),t.pendingIdemKey=null,t.customizeProduct=null,x(a.id),b(),N(`Added ${a.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,b();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,b();return}const q=e.closest("[data-qr-jump-cat]");if(q){const a=q.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";const u=document.getElementById("qrSearchInput");u&&(u.value="");const p=document.getElementById("btnQrClearSearch");p&&(p.style.display="none"),t.category="All",A(),O(),b();const $=document.getElementById(`qr-sec-${R(a)}`);if($){const C=$.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,C),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",b();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){const a=document.getElementById("qrGuestNameInput"),u=document.getElementById("qrGuestPhoneInput"),p=document.getElementById("qrOrderNotesInput");a&&(t.guestName=a.value),u&&(t.guestPhone=u.value),p&&(t.orderNotes=p.value),t.cartOpen=!1,b();return}const o=e.closest("[data-cart-inc]");if(o){const a=Number(o.getAttribute("data-cart-inc"));if(t.cart[a]){const u=t.cart[a].productId;t.cart[a].quantity=Math.min(50,t.cart[a].quantity+1),t.pendingIdemKey=null,x(u),b()}return}const m=e.closest("[data-cart-dec]");if(m){const a=Number(m.getAttribute("data-cart-dec"));if(t.cart[a]){const u=t.cart[a].productId;t.cart[a].quantity>1?t.cart[a].quantity-=1:t.cart.splice(a,1),t.pendingIdemKey=null,x(u),b()}return}if(e.closest("#btnSubmitQrOrder")){tt();return}if(e.closest("#btnOpenOrderTracker")||e.closest("#btnOpenActiveSessionBar")){t.trackerOpen=!0,B({isInitialBoot:!1}),b();return}if(e.closest("#btnQrStartFreshSession")){t.trackedOrders=[],t.sessionSettled=!1,t.trackerOpen=!1,z(),E(),b();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,b())});function H(r){t.menu=r;const e=new Map;for(const n of r.products||[]){const s=String(n.category||"Special").trim();e.set(s,(e.get(s)||0)+1)}t.categoryCounts=e,t.orderedCats=V(Array.from(e.keys())),t.loading=!1,t.error=""}async function st(){if(!y){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",P();return}const r=`cw_qr_menu_v1_${y.slice(0,16)}`;let e=!1,n="";try{const s=sessionStorage.getItem(r);if(s){const c=JSON.parse(s);c&&c.data&&c.data.valid&&Date.now()-Number(c.ts||0)<18e4&&(H(c.data),n=`${c.data.tableName}:${(c.data.products||[]).length}:${(c.data.modifiers||[]).length}`,e=!0,P())}}catch{}e||P();try{let s=!1,c={};if(!h&&window.__cwQrMenuToken===y&&window.__cwQrMenuPromise){const v=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,v&&(s=!!v.ok,c=v.data||{})}if(!s&&(!c||!c.error)){const v=await fetch(`${h}/api/public/qr/menu?t=${encodeURIComponent(y)}`);s=v.ok,c=await v.json().catch(()=>({}))}if(!s||!c.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(c&&c.error||"Invalid or expired table QR code.")}try{sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:c}))}catch{}const f=`${c.tableName}:${(c.products||[]).length}:${(c.modifiers||[]).length}`;H(c),(!e||f!==n)&&P(),await B({isInitialBoot:!0}),t.pollTimer||(t.pollTimer=setInterval(()=>{document.visibilityState!=="hidden"&&B({isInitialBoot:!1})},5e3),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&B({isInitialBoot:!1})}),window.addEventListener("focus",()=>B({isInitialBoot:!1})))}catch(s){(!e||s)&&(t.menu=null,t.loading=!1,t.error=s&&s.message||"Could not load table menu.",P())}}st()}function ct(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;const g=document.createElement("link");g.id="cwQrFontCss",g.rel="stylesheet",g.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(g)}function G(){dt(),setTimeout(ct,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",G):G());
