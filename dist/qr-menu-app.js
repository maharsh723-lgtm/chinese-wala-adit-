(()=>{var V=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function i(p){return String(p??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function P(p){let h=String(p||"").trim();return h&&(h.startsWith("/")||h.startsWith("data:image/"))?h:"/chinese_wala_logo.svg"}function ot(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function dt(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function H(p){return String(p||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function R(p=[]){let h=new Map(V.map((I,v)=>[I.toLowerCase(),v]));return[...p].sort((I,v)=>{let w=h.has(I.toLowerCase())?h.get(I.toLowerCase()):999,S=h.has(v.toLowerCase())?h.get(v.toLowerCase()):999;return w!==S?w-S:I.localeCompare(v)})}function G(){if(typeof window>"u"||typeof document>"u")return;let p=document.getElementById("qrMenuRoot");if(!p||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),p.dataset.qrBound==="true"))return;p.dataset.qrBound="true";let h=ot(),I=new URLSearchParams(window.location.search||""),v=(I.get("t")||I.get("token")||"").trim(),w=v?`cw_qr_orders_${v}`:"",S=v?`cw_qr_orders_${v.slice(0,16)}`:"",k=v?`cw_qr_cart_${v}`:"",L="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,sessionSettled:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{let r=JSON.parse(localStorage.getItem(L)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(w){let r=JSON.parse(localStorage.getItem(w)||"null");if(!Array.isArray(r)&&S){let e=JSON.parse(localStorage.getItem(S)||"null"),s=JSON.parse(sessionStorage.getItem(S)||"null");r=Array.isArray(e)?e:Array.isArray(s)?s:[]}if(Array.isArray(r)){let e=new Map;r.forEach(s=>{s&&s.id&&s.orderViewToken&&e.set(String(s.id),s)}),t.trackedOrders=Array.from(e.values())}}}catch{}try{if(k){let r=JSON.parse(localStorage.getItem(k)||"[]");Array.isArray(r)&&(t.cart=r.filter(e=>e&&e.productId&&Number(e.quantity)>0))}}catch{}function C(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),M(),t.toastTimer=setTimeout(()=>{t.toastMsg="",M()},2600)}function F(){try{w&&localStorage.removeItem(w),S&&(localStorage.removeItem(S),sessionStorage.removeItem(S)),k&&localStorage.removeItem(k)}catch{}}function z(){try{if(!w)return;let r=t.trackedOrders.filter(e=>e&&e.id&&e.orderViewToken&&(!e.summary||e.summary.status==="Active"));r.length>0?localStorage.setItem(w,JSON.stringify(r.slice(-20))):(localStorage.removeItem(w),S&&(localStorage.removeItem(S),sessionStorage.removeItem(S)))}catch{}}function U(){try{if(!k)return;t.cart.length>0?localStorage.setItem(k,JSON.stringify(t.cart.slice(0,50))):localStorage.removeItem(k)}catch{}}function W(){try{localStorage.setItem(L,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function Y(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function X(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,s)=>e+s.quantity,0)}function _(){let r=0,e=0;for(let s of t.cart)r+=(Number(s.unitPrice)||0)*(Number(s.quantity)||0),e+=Number(s.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function E(r,e=!1){let s=X(r),a=i(r);return s>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${a}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${s}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${a}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${a}">ADD +</button>`}function x(r){if(U(),r!=null){let e=String(r);p.querySelectorAll("[data-dish-cta]").forEach(s=>{if(s.getAttribute("data-dish-cta")===e){let a=s.getAttribute("data-cta-compact")==="1";s.innerHTML=E(e,a)}})}j()}function Q(r){if(!t.menu||!Array.isArray(t.menu.products))return;let e=t.menu.products.find(a=>String(a.id)===String(r));if(!e)return;let s=Y(e.id);s>=0?t.cart[s].quantity=Math.min(50,t.cart[s].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:P(e.image)}),C(`Added ${e.name}`)),t.pendingIdemKey=null,x(e.id)}function Z(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,x(r);return}}async function N({isInitialBoot:r=!1}={}){if(!v||t.trackedOrders.length===0)return;let e=!1,s=!1,a=!1,d=r&&t.trackedOrders.length>0;await Promise.all(t.trackedOrders.map(async c=>{try{let q=`${h}/api/public/qr/orders/${encodeURIComponent(c.id)}?t=${encodeURIComponent(v)}&ot=${encodeURIComponent(c.orderViewToken)}&_ts=${Date.now()}`,o=await fetch(q);if(o.ok){let u=await o.json();u&&u.order&&((c.summary&&c.summary.status)==="Active"&&u.order.status==="Completed"&&(a=!0),c.summary=u.order,c._missingOnServer=!1,e=!0)}else(o.status===404||o.status===403)&&(c._missingOnServer=!0,e=!0)}catch{s=!0}})),s||(t.trackedOrders=t.trackedOrders.filter(c=>!c._missingOnServer));let g=t.trackedOrders.filter(c=>c&&c.summary&&c.summary.status==="Active"),f=t.trackedOrders.filter(c=>c&&c.summary&&c.summary.status==="Completed");g.length>0?(t.sessionSettled=!1,z()):s||(F(),r?(t.trackedOrders=[],t.sessionSettled=!1,e=!0,d&&f.length>0&&C("Previous Final Bill was settled. Starting a fresh table session.")):t.trackedOrders.length>0&&(t.sessionSettled=!0,a&&C("Final Bill settled! Thank you for dining with us."))),e&&(T(),t.trackerOpen&&y())}async function tt(){if(t.submitting||!t.menu||t.cart.length===0)return;let r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),s=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),s&&(t.orderNotes=s.value);let a=String(t.guestName||"").trim(),d=String(t.guestPhone||"").replace(/\D/g,"");if(a.length<2){t.submitError="Please enter your name (at least 2 characters).",y();return}if(d.length<10){t.submitError="Please enter a valid 10-digit mobile number.",y();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=dt()),y();try{let g={token:v,customerName:a,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(o=>({productId:o.productId,quantity:o.quantity,modifiers:o.modifiers||[],instructions:o.instructions||""}))},f=await fetch(`${h}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(g)}),c=await f.json().catch(()=>({}));if(!f.ok||!c.order)throw new Error(c&&c.error||"Failed to place order. Please try again.");W(),t.sessionSettled&&(t.trackedOrders=[],t.sessionSettled=!1),t.trackedOrders.unshift({id:c.order.id,orderViewToken:c.orderViewToken,summary:c.order}),z();let q=t.cart.map(o=>o.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(let o of q)x(o);T(),C(`${c.order.kotNumber||"Order"} sent to kitchen!`)}catch(g){t.submitError=g&&g.message||"Could not submit order."}finally{t.submitting=!1,y()}}function et(){document.getElementById("qrHeroSlot")||(p.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function T(){let r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;let s=t.trackedOrders.length,a=t.trackedOrders.filter(c=>c&&c.summary&&c.summary.status==="Active"),d=a.reduce((c,q)=>c+(Number(q.summary&&q.summary.grandTotal)||0),0),g=a[0]&&a[0].summary?a[0].summary:null,f="";if(a.length>0){let c=g?String(g.kitchenStatus||"Pending"):"Pending";f=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${a.length} Active Table Order${a.length>1?"s":""}</strong>
            &bull; &#8377;${d.toFixed(0)} &bull; Kitchen: ${i(c)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `}else t.sessionSettled&&s>0&&(f=`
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
            ${s>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${s})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${i(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${f}
      </header>
    `}function B(){let r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;let s=(e.products||[]).length,a=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${s}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(let d of t.orderedCats){let g=t.categoryCounts.get(d)||0;g!==0&&a.push(`
        <button type="button" class="qr-cat-pill ${t.category===d&&!t.popularOnly?"active":""}" data-qr-cat="${i(d)}">
          ${i(d)} <span class="qr-cat-count">${g}</span>
        </button>
      `)}r.innerHTML=a.join("")}function rt(){let r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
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
    `;let e=document.getElementById("qrSearchInput"),s=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",a=>{t.search=a.target.value,s&&(s.style.display=t.search.trim()?"inline-flex":"none"),O()}),B()}function D(r,e,s=!1){let a=!!(r.isPopular||r.isFavorite),d=s?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${a?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${i(r.name)}</div>
          <div class="qr-dish-cat">${i(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${i(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${i(P(r.image))}" alt="${i(r.name)}" class="qr-dish-img" width="110" height="98" ${d} />
          <div class="qr-dish-cta-float" data-dish-cta="${i(r.id)}">
            ${E(r.id,!1)}
          </div>
        </div>
      </article>
    `}function O(){let r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;let s=t.search.trim().toLowerCase(),a=Array.isArray(e.modifiers)&&e.modifiers.length>0,d=e.products||[],g=d.filter(n=>!(t.popularOnly&&!n.isPopular&&!n.isFavorite||!t.popularOnly&&t.category!=="All"&&n.category!==t.category||t.vegOnly&&!n.isVeg||s&&!`${n.name} ${n.category}`.toLowerCase().includes(s)));if(g.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}let f=t.category==="All"&&!t.popularOnly&&!s,c=new Map(V.map((n,l)=>[n.toLowerCase(),l])),q=f?d.filter(n=>(n.isPopular||n.isFavorite)&&(!t.vegOnly||n.isVeg)).sort((n,l)=>{let m=c.has(String(n.category||"").toLowerCase())?c.get(String(n.category||"").toLowerCase()):999,b=c.has(String(l.category||"").toLowerCase())?c.get(String(l.category||"").toLowerCase()):999;return m!==b?m-b:String(n.name||"").localeCompare(String(l.name||""))}).slice(0,12):[],o=q.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${i(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${q.map((n,l)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${i(P(n.image))}" alt="${i(n.name)}" class="qr-pop-img" width="176" height="112" ${l<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${n.isVeg?"":"nonveg"}"></span>
                  <span>${i(n.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(n.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${i(n.id)}" data-cta-compact="1">
                    ${E(n.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"",u="";if(t.category==="All"&&!t.popularOnly&&!s){let n=new Map;for(let m of g){let b=String(m.category||"Special").trim();n.has(b)||n.set(b,[]),n.get(b).push(m)}u=R(Array.from(n.keys())).map((m,b)=>{let $=n.get(m)||[];return`
          <section class="qr-cat-section" id="qr-sec-${i(H(m))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${i(m)}</span>
                <span class="qr-cat-pill-count">${$.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${$.map((at,it)=>D(at,a,b===0&&it<4)).join("")}
            </div>
          </section>
        `}).join("")}else{let n=t.popularOnly?"Chef Bestsellers":s?`Search results for "${t.search.trim()}"`:t.category;u=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${i(n)}</span>
              <span class="qr-cat-pill-count">${g.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${g.map((l,m)=>D(l,a,m<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${o}<main class="qr-menu-feed">${u}</main>`}function j(){let r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;let{count:e,subtotal:s}=_(),a=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${a?`
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${t.orderedCats.length})
            </button>
          `:""}
          ${e>0?`
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${s.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${i(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function nt(){let r=t.customizeProduct;if(!r)return;let e=0;p.querySelectorAll(".qr-mod-checkbox:checked").forEach(d=>{e+=Number(d.getAttribute("data-mod-price")||0)});let s=(Number(r.price)||0)+e,a=document.getElementById("btnQrAddCustomized");a&&(a.textContent=`Add Item to Order \u2022 \u20B9${s.toFixed(0)}`)}function y(){let r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;let s=t.customizeProduct,a=s?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${i(P(s.image))}" alt="${i(s.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${i(s.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(s.price||0).toFixed(0)} &bull; ${i(s.category||"Special")}</div>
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
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add Item to Order &bull; &#8377;${Number(s.price||0).toFixed(0)}</button>
        </div>
      </div>
    `:"",{subtotal:d}=_(),g=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${i(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((o,u)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${i(o.productName)}</div>
                      ${o.modifiers&&o.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${i(o.modifiers.join(", "))}</div>`:""}
                      ${o.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${i(o.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(o.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${u}">&minus;</button>
                      <span class="qr-qty-val">${o.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${u}">+</button>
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
                <span style="font-variant-numeric:tabular-nums;">&#8377;${d.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen \u2022 \u20B9${d.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",f=t.trackedOrders.reduce((o,u)=>{let n=u.summary;return n&&n.status==="Active"?o+(Number(n.grandTotal)||0):o},0),c=t.trackerOpen?`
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
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${f.toFixed(2)}</div>
              </div>
              ${t.trackedOrders.map(o=>{let u=o.summary;if(!u)return"";let n=u.status==="Completed",l=String(u.kitchenStatus||"Pending"),m=n||["In Progress","Preparing","Ready","Served"].includes(l),b=n||["Ready","Served"].includes(l);return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(u.tokenNumber||0)}</strong>
                        ${u.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${i(u.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${b?"ready":""}">
                        ${n?"Final Bill Settled":`Kitchen: ${i(l)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${n?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${n?"complete":m?"done":""}">2. Cooking</div>
                      <div class="qr-step ${b?"complete":""}">3. ${n?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${i(u.customerName)}</strong> &bull; ${i(u.time||"")}
                    </div>
                    ${(u.items||[]).map($=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${i($.productName)} &times; ${Number($.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number($.price||0)*Number($.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${i(u.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(u.grandTotal||0).toFixed(2)}</span>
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
            ${t.orderedCats.map(o=>{let u=t.categoryCounts.get(o)||0;return u?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${i(o)}">
                  <span>${i(o)}</span>
                  <span class="qr-cat-pill-count">${u}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${a}${g}${c}${q}`}function M(){let r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${i(t.toastMsg)}</div>`:"")}function A(){if(t.loading){p.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;return}if(t.error||!t.menu){p.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${i(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}et(),T(),rt(),O(),j(),y(),M()}p.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&nt()}),p.addEventListener("click",r=>{let e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";let n=document.getElementById("qrSearchInput");n&&(n.value="",n.focus());let l=document.getElementById("btnQrClearSearch");l&&(l.style.display="none"),O();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;let n=document.getElementById("qrSearchInput");n&&(n.value="");let l=document.getElementById("btnQrClearSearch");l&&(l.style.display="none");let m=document.getElementById("btnQrVegToggle");m&&m.classList.remove("active"),B(),O();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",B(),O();return}let s=e.closest("[data-qr-cat]");if(s){t.popularOnly=!1,t.category=s.getAttribute("data-qr-cat")||"All",B(),O();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;let n=document.getElementById("btnQrVegToggle");n&&n.classList.toggle("active",t.vegOnly),O();return}let a=e.closest("[data-qr-add]");if(a){Q(a.getAttribute("data-qr-add"));return}let d=e.closest("[data-qr-inc]");if(d){Q(d.getAttribute("data-qr-inc"));return}let g=e.closest("[data-qr-dec]");if(g){Z(g.getAttribute("data-qr-dec"));return}let f=e.closest("[data-qr-customize]");if(f&&t.menu){let n=f.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(l=>String(l.id)===String(n))||null,y();return}let c=e.closest("[data-qr-note-preset]");if(c){let n=document.getElementById("qrModInstructions"),l=c.getAttribute("data-qr-note-preset")||"";if(n&&l){let m=n.value.trim();m.toLowerCase().includes(l.toLowerCase())||(n.value=m?`${m}, ${l}`:l)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,y();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){let n=t.customizeProduct,l=[],m=0;p.querySelectorAll(".qr-mod-checkbox:checked").forEach($=>{l.push($.value),m+=Number($.getAttribute("data-mod-price")||0)});let b=(document.getElementById("qrModInstructions")?.value||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:n.id,productName:n.name,unitPrice:(Number(n.price)||0)+m,quantity:1,modifiers:l,instructions:b,image:P(n.image)}),t.pendingIdemKey=null,t.customizeProduct=null,x(n.id),y(),C(`Added ${n.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,y();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,y();return}let q=e.closest("[data-qr-jump-cat]");if(q){let n=q.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";let l=document.getElementById("qrSearchInput");l&&(l.value="");let m=document.getElementById("btnQrClearSearch");m&&(m.style.display="none"),t.category="All",B(),O(),y();let b=document.getElementById(`qr-sec-${H(n)}`);if(b){let $=b.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,$),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",y();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){let n=document.getElementById("qrGuestNameInput"),l=document.getElementById("qrGuestPhoneInput"),m=document.getElementById("qrOrderNotesInput");n&&(t.guestName=n.value),l&&(t.guestPhone=l.value),m&&(t.orderNotes=m.value),t.cartOpen=!1,y();return}let o=e.closest("[data-cart-inc]");if(o){let n=Number(o.getAttribute("data-cart-inc"));if(t.cart[n]){let l=t.cart[n].productId;t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1),t.pendingIdemKey=null,x(l),y()}return}let u=e.closest("[data-cart-dec]");if(u){let n=Number(u.getAttribute("data-cart-dec"));if(t.cart[n]){let l=t.cart[n].productId;t.cart[n].quantity>1?t.cart[n].quantity-=1:t.cart.splice(n,1),t.pendingIdemKey=null,x(l),y()}return}if(e.closest("#btnSubmitQrOrder")){tt();return}if(e.closest("#btnOpenOrderTracker")||e.closest("#btnOpenActiveSessionBar")){t.trackerOpen=!0,N({isInitialBoot:!1}),y();return}if(e.closest("#btnQrStartFreshSession")){t.trackedOrders=[],t.sessionSettled=!1,t.trackerOpen=!1,F(),T(),y();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,y())});function K(r){t.menu=r;let e=new Map;for(let s of r.products||[]){let a=String(s.category||"Special").trim();e.set(a,(e.get(a)||0)+1)}t.categoryCounts=e,t.orderedCats=R(Array.from(e.keys())),t.loading=!1,t.error=""}async function st(){if(!v){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",A();return}let r=`cw_qr_menu_v1_${v.slice(0,16)}`,e=!1,s="";try{let a=sessionStorage.getItem(r);if(a){let d=JSON.parse(a);d&&d.data&&d.data.valid&&Date.now()-Number(d.ts||0)<18e4&&(K(d.data),s=`${d.data.tableName}:${(d.data.products||[]).length}:${(d.data.modifiers||[]).length}`,e=!0,A())}}catch{}e||A();try{let a=!1,d={};if(!h&&window.__cwQrMenuToken===v&&window.__cwQrMenuPromise){let f=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,f&&(a=!!f.ok,d=f.data||{})}if(!a&&(!d||!d.error)){let f=await fetch(`${h}/api/public/qr/menu?t=${encodeURIComponent(v)}`);a=f.ok,d=await f.json().catch(()=>({}))}if(!a||!d.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(d&&d.error||"Invalid or expired table QR code.")}try{sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:d}))}catch{}let g=`${d.tableName}:${(d.products||[]).length}:${(d.modifiers||[]).length}`;K(d),(!e||g!==s)&&A(),await N({isInitialBoot:!0}),t.pollTimer||(t.pollTimer=setInterval(()=>{document.visibilityState!=="hidden"&&N({isInitialBoot:!1})},5e3),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&N({isInitialBoot:!1})}),window.addEventListener("focus",()=>N({isInitialBoot:!1})))}catch(a){(!e||a)&&(t.menu=null,t.loading=!1,t.error=a&&a.message||"Could not load table menu.",A())}}st()}function ct(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;let p=document.createElement("link");p.id="cwQrFontCss",p.rel="stylesheet",p.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(p)}function J(){G(),setTimeout(ct,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",J):J());})();
