import"./modulepreload-polyfill-B5Qt9EMX.js";const Y=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function d(y){return String(y??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function M(y){const q=String(y||"").trim();return q&&(q.startsWith("/")||q.startsWith("data:image/"))?q:"/chinese_wala_logo.svg"}function dt(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function lt(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function G(y){return String(y||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function U(y=[]){const q=new Map(Y.map((w,b)=>[w.toLowerCase(),b]));return[...y].sort((w,b)=>{const S=q.has(w.toLowerCase())?q.get(w.toLowerCase()):999,$=q.has(b.toLowerCase())?q.get(b.toLowerCase()):999;return S!==$?S-$:w.localeCompare(b)})}function ct(){if(typeof window>"u"||typeof document>"u")return;const y=document.getElementById("qrMenuRoot");if(!y||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),y.dataset.qrBound==="true"))return;y.dataset.qrBound="true";const q=dt(),w=new URLSearchParams(window.location.search||""),b=(w.get("t")||w.get("token")||"").trim(),S=b?`cw_qr_orders_${b}`:"",$=b?`cw_qr_orders_${b.slice(0,16)}`:"",x=b?`cw_qr_cart_${b}`:"",Q="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,sessionSettled:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],tableActiveOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{const r=JSON.parse(localStorage.getItem(Q)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(S){let r=JSON.parse(localStorage.getItem(S)||"null");if(!Array.isArray(r)&&$){const e=JSON.parse(localStorage.getItem($)||"null"),s=JSON.parse(sessionStorage.getItem($)||"null");r=Array.isArray(e)?e:Array.isArray(s)?s:[]}if(Array.isArray(r)){const e=new Map;r.forEach(s=>{s&&s.id&&s.orderViewToken&&e.set(String(s.id),s)}),t.trackedOrders=Array.from(e.values())}}}catch{}try{if(x){const r=JSON.parse(localStorage.getItem(x)||"[]");Array.isArray(r)&&(t.cart=r.filter(e=>e&&e.productId&&Number(e.quantity)>0))}}catch{}function C(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),_(),t.toastTimer=setTimeout(()=>{t.toastMsg="",_()},2600)}function D(){try{S&&localStorage.removeItem(S),$&&(localStorage.removeItem($),sessionStorage.removeItem($)),x&&localStorage.removeItem(x)}catch{}}function j(){try{if(!S)return;const r=t.trackedOrders.filter(e=>e&&e.id&&e.orderViewToken&&(!e.summary||e.summary.status==="Active"));r.length>0?localStorage.setItem(S,JSON.stringify(r.slice(-20))):(localStorage.removeItem(S),$&&(localStorage.removeItem($),sessionStorage.removeItem($)))}catch{}}function X(){try{if(!x)return;t.cart.length>0?localStorage.setItem(x,JSON.stringify(t.cart.slice(0,50))):localStorage.removeItem(x)}catch{}}function Z(){try{localStorage.setItem(Q,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function tt(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function et(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,s)=>e+s.quantity,0)}function H(){let r=0,e=0;for(const s of t.cart)r+=(Number(s.unitPrice)||0)*(Number(s.quantity)||0),e+=Number(s.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function F(r,e=!1){const s=et(r),o=d(r);return s>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${o}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${s}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${o}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${o}">ADD +</button>`}function N(r){if(X(),r!=null){const e=String(r);y.querySelectorAll("[data-dish-cta]").forEach(s=>{if(s.getAttribute("data-dish-cta")===e){const o=s.getAttribute("data-cta-compact")==="1";s.innerHTML=F(e,o)}})}V()}function R(r){if(!t.menu||!Array.isArray(t.menu.products))return;const e=t.menu.products.find(o=>String(o.id)===String(r));if(!e)return;const s=tt(e.id);s>=0?t.cart[s].quantity=Math.min(50,t.cart[s].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:M(e.image)}),C(`Added ${e.name}`)),t.pendingIdemKey=null,N(e.id)}function rt(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,N(r);return}}function z(){const r=new Map;for(const e of t.trackedOrders||[])e&&e.id&&e.summary&&r.set(String(e.id),{id:e.id,summary:e.summary,isSharedTableOrder:!1});for(const e of t.tableActiveOrders||[])e&&e.id&&!r.has(String(e.id))&&r.set(String(e.id),{id:e.id,summary:e,isSharedTableOrder:!0});return Array.from(r.values())}async function B({isInitialBoot:r=!1}={}){if(!b||t.trackedOrders.length===0&&t.tableActiveOrders.length===0)return;let e=!1,s=!1,o=!1;const l=r&&t.trackedOrders.length>0;if(t.trackedOrders.length>0){await Promise.all(t.trackedOrders.map(async n=>{try{const m=`${q}/api/public/qr/orders/${encodeURIComponent(n.id)}?t=${encodeURIComponent(b)}&ot=${encodeURIComponent(n.orderViewToken)}&_ts=${Date.now()}`,f=await fetch(m);if(f.ok){const c=await f.json();c&&c.order&&((n.summary&&n.summary.status)==="Active"&&c.order.status==="Completed"&&(o=!0),n.summary=c.order,n._missingOnServer=!1,e=!0)}else(f.status===404||f.status===403)&&(n._missingOnServer=!0,e=!0)}catch{s=!0}})),s||(t.trackedOrders=t.trackedOrders.filter(n=>!n._missingOnServer));const p=t.trackedOrders.filter(n=>n&&n.summary&&n.summary.status==="Active"),g=t.trackedOrders.filter(n=>n&&n.summary&&n.summary.status==="Completed");p.length>0?(t.sessionSettled=!1,j()):s||(D(),t.tableActiveOrders=[],r?(t.trackedOrders=[],t.sessionSettled=!1,e=!0,l&&g.length>0&&C("Previous Final Bill was settled. Starting a fresh table session.")):t.trackedOrders.length>0&&(t.sessionSettled=!0,o&&C("Final Bill settled! Thank you for dining with us.")))}else if(!r&&t.tableActiveOrders.length>0)try{const p=await fetch(`${q}/api/public/qr/menu?t=${encodeURIComponent(b)}&_ts=${Date.now()}`);if(p.ok){const g=await p.json().catch(()=>null);if(g&&g.valid){const n=Array.isArray(g.activeTableOrders)?g.activeTableOrders:[],m=JSON.stringify(t.tableActiveOrders.map(c=>`${c.id}:${c.status}:${c.kitchenStatus}:${c.grandTotal}`)),f=JSON.stringify(n.map(c=>`${c.id}:${c.status}:${c.kitchenStatus}:${c.grandTotal}`));m!==f&&(t.tableActiveOrders=n,e=!0,n.length===0&&C("Final Bill settled! Thank you for dining with us."))}}}catch{}e&&(L(),typeof T=="function"&&T(),t.trackerOpen&&h())}async function st(){if(t.submitting||!t.menu||t.cart.length===0)return;const r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),s=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),s&&(t.orderNotes=s.value);const o=String(t.guestName||"").trim(),l=String(t.guestPhone||"").replace(/\D/g,"");if(o.length<2){t.submitError="Please enter your name (at least 2 characters).",h();return}if(l.length<10){t.submitError="Please enter a valid 10-digit mobile number.",h();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=lt()),h();try{const p={token:b,customerName:o,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(f=>({productId:f.productId,quantity:f.quantity,modifiers:f.modifiers||[],instructions:f.instructions||""}))},g=await fetch(`${q}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(p)}),n=await g.json().catch(()=>({}));if(!g.ok||!n.order)throw new Error(n&&n.error||"Failed to place order. Please try again.");Z(),t.sessionSettled&&(t.trackedOrders=[],t.sessionSettled=!1),t.trackedOrders.unshift({id:n.order.id,orderViewToken:n.orderViewToken,summary:n.order}),j();const m=t.cart.map(f=>f.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(const f of m)N(f);L(),T(),C(`${n.order.kotNumber||"Order"} sent to kitchen!`)}catch(p){t.submitError=p&&p.message||"Could not submit order."}finally{t.submitting=!1,h()}}function nt(){document.getElementById("qrHeroSlot")||(y.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrOrderedItemsSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function L(){const r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;const s=z(),o=s.length,l=s.filter(m=>m&&m.summary&&m.summary.status==="Active"),p=l.reduce((m,f)=>m+(Number(f.summary&&f.summary.grandTotal)||0),0),g=l[0]&&l[0].summary?l[0].summary:null;let n="";if(l.length>0){const m=g?String(g.kitchenStatus||"Pending"):"Pending";n=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${l.length} Active Table Order${l.length>1?"s":""}</strong>
            &bull; &#8377;${p.toFixed(0)} &bull; Kitchen: ${d(m)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `}else t.sessionSettled&&o>0&&(n=`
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
              <div class="qr-brand-title">${d(e.restaurantName||"Chinese Wala")}</div>
              <div class="qr-brand-sub">
                <span>${d(e.store)}</span>
                <span class="qr-pureveg-tag"><span class="qr-veg-dot"></span> Pure Veg Kitchen</span>
              </div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill"><span class="qr-table-dot"></span>${d(e.tableName)}</span>
            ${o>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${o})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${d(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${n}
      </header>
    `}function T(){const r=document.getElementById("qrOrderedItemsSlot"),e=t.menu;if(!r||!e)return;const o=z().filter(n=>n&&n.summary&&(n.summary.status==="Active"||t.sessionSettled));if(o.length===0){r.innerHTML="";return}const l=o.reduce((n,m)=>m.summary&&m.summary.status==="Active"?n+(Number(m.summary.grandTotal)||0):n,0),p=o.some(n=>n.summary&&n.summary.status==="Active"),g=[];for(const n of o){const m=n.summary,f=m.status==="Completed",c=m.kotNumber||(m.tokenNumber?`#${m.tokenNumber}`:"Active"),i=f?"Settled":m.kitchenStatus||"Pending";for(const a of m.items||[]){const u=Array.isArray(a.modifiers)&&a.modifiers.length?` (+ ${a.modifiers.join(", ")})`:"";g.push(`
          <div class="qr-ordered-item">
            <div style="min-width:0; flex:1;">
              <div style="font-weight:700; color:var(--qr-text);">${d(a.productName)}${d(u)} &times; ${Number(a.quantity||1)}</div>
              <div style="font-size:0.7rem; color:var(--qr-muted);">${d(c)} &bull; ${d(i)}</div>
            </div>
            <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(a.price||0)*Number(a.quantity||1)).toFixed(0)}</strong>
          </div>
        `)}}r.innerHTML=`
      <section class="qr-ordered-card" id="qrOrderedItemsCard" aria-label="Ordered items on your table">
        <div class="qr-ordered-head">
          <div>
            <div class="qr-ordered-title">Ordered Items on ${d(e.tableName)}</div>
            <div class="qr-ordered-sub">${p?"Stays saved here until Final Bill is settled":"Final Bill settled for this table"}</div>
          </div>
          <button type="button" class="qr-active-session-cta" data-qr-open-ordered="1" style="border:none; cursor:pointer;">Live Status</button>
        </div>
        <div class="qr-ordered-items">
          ${g.join("")}
        </div>
        <div class="qr-ordered-foot">
          <span>${p?"Running Table Total (Post-Bill)":"Settled Table Total"}</span>
          <span style="font-variant-numeric:tabular-nums; color:#9a3412;">&#8377;${l.toFixed(2)}</span>
        </div>
      </section>
    `}function P(){const r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;const s=(e.products||[]).length,o=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${s}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(const l of t.orderedCats){const p=t.categoryCounts.get(l)||0;p!==0&&o.push(`
        <button type="button" class="qr-cat-pill ${t.category===l&&!t.popularOnly?"active":""}" data-qr-cat="${d(l)}">
          ${d(l)} <span class="qr-cat-count">${p}</span>
        </button>
      `)}r.innerHTML=o.join("")}function at(){const r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
      <section class="qr-controls-sticky">
        <div class="qr-search-row">
          <div class="qr-search-wrap">
            <span class="qr-search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </span>
            <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search dishes, noodles, momos..." value="${d(t.search)}" autocomplete="off" />
            <button type="button" id="btnQrClearSearch" class="qr-search-clear" style="display:none;" aria-label="Clear search">&times;</button>
          </div>
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${t.vegOnly?"active":""}">
            <span class="qr-veg-dot"></span> Veg
          </button>
        </div>
        <div class="qr-cat-strip" id="qrCatStrip"></div>
      </section>
    `;const e=document.getElementById("qrSearchInput"),s=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",o=>{t.search=o.target.value,s&&(s.style.display=t.search.trim()?"inline-flex":"none"),I()}),P()}function K(r,e,s=!1){const o=!!(r.isPopular||r.isFavorite),l=s?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${o?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${d(r.name)}</div>
          <div class="qr-dish-cat">${d(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${d(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${d(M(r.image))}" alt="${d(r.name)}" class="qr-dish-img" width="110" height="98" ${l} />
          <div class="qr-dish-cta-float" data-dish-cta="${d(r.id)}">
            ${F(r.id,!1)}
          </div>
        </div>
      </article>
    `}function I(){const r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;const s=t.search.trim().toLowerCase(),o=Array.isArray(e.modifiers)&&e.modifiers.length>0,l=e.products||[],p=l.filter(i=>!(t.popularOnly&&!i.isPopular&&!i.isFavorite||!t.popularOnly&&t.category!=="All"&&i.category!==t.category||t.vegOnly&&!i.isVeg||s&&!`${i.name} ${i.category}`.toLowerCase().includes(s)));if(p.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}const g=t.category==="All"&&!t.popularOnly&&!s,n=new Map(Y.map((i,a)=>[i.toLowerCase(),a])),m=g?l.filter(i=>(i.isPopular||i.isFavorite)&&(!t.vegOnly||i.isVeg)).sort((i,a)=>{const u=n.has(String(i.category||"").toLowerCase())?n.get(String(i.category||"").toLowerCase()):999,v=n.has(String(a.category||"").toLowerCase())?n.get(String(a.category||"").toLowerCase()):999;return u!==v?u-v:String(i.name||"").localeCompare(String(a.name||""))}).slice(0,12):[],f=m.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${d(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${m.map((i,a)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${d(M(i.image))}" alt="${d(i.name)}" class="qr-pop-img" width="176" height="112" ${a<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${i.isVeg?"":"nonveg"}"></span>
                  <span>${d(i.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(i.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${d(i.id)}" data-cta-compact="1">
                    ${F(i.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"";let c="";if(t.category==="All"&&!t.popularOnly&&!s){const i=new Map;for(const u of p){const v=String(u.category||"Special").trim();i.has(v)||i.set(v,[]),i.get(v).push(u)}c=U(Array.from(i.keys())).map((u,v)=>{const O=i.get(u)||[];return`
          <section class="qr-cat-section" id="qr-sec-${d(G(u))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${d(u)}</span>
                <span class="qr-cat-pill-count">${O.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${O.map((k,A)=>K(k,o,v===0&&A<4)).join("")}
            </div>
          </section>
        `}).join("")}else{const i=t.popularOnly?"Chef Bestsellers":s?`Search results for "${t.search.trim()}"`:t.category;c=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${d(i)}</span>
              <span class="qr-cat-pill-count">${p.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${p.map((a,u)=>K(a,o,u<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${f}<main class="qr-menu-feed">${c}</main>`}function V(){const r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;const{count:e,subtotal:s}=H(),o=t.orderedCats.length>2;r.innerHTML=`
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
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${s.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${d(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function it(){const r=t.customizeProduct;if(!r)return;let e=0;y.querySelectorAll(".qr-mod-checkbox:checked").forEach(l=>{e+=Number(l.getAttribute("data-mod-price")||0)});const s=(Number(r.price)||0)+e,o=document.getElementById("btnQrAddCustomized");o&&(o.textContent=`Add Item to Order • ₹${s.toFixed(0)}`)}function h(){const r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;const s=t.customizeProduct,o=s?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${d(M(s.image))}" alt="${d(s.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${d(s.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(s.price||0).toFixed(0)} &bull; ${d(s.category||"Special")}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(e.modifiers||[]).map(c=>`
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${d(c.name)}" data-mod-price="${Number(c.price||0)}" />
                  ${d(c.name)}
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
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add Item to Order &bull; &#8377;${Number(s.price||0).toFixed(0)}</button>
        </div>
      </div>
    `:"",{subtotal:l}=H(),p=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${d(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((c,i)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${d(c.productName)}</div>
                      ${c.modifiers&&c.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${d(c.modifiers.join(", "))}</div>`:""}
                      ${c.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${d(c.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(c.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${i}">&minus;</button>
                      <span class="qr-qty-val">${c.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${i}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:56px; text-align:right; font-variant-numeric:tabular-nums;">&#8377;${(c.unitPrice*c.quantity).toFixed(0)}</div>
                  </div>
                `).join("")}
              </div>

              <div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; border-radius:12px; padding:10px 12px; font-size:0.79rem; font-weight:700; margin-bottom:13px;">
                No online payment required now. Your order goes straight to the kitchen &amp; will be added to your Final Bill on <strong>${d(e.tableName)}</strong>.
              </div>

              ${t.submitError?`<div class="qr-error-box">${d(t.submitError)}</div>`:""}

              <div class="qr-guest-box">
                <div class="qr-guest-box-title">Guest Details (for KOT &amp; Final Printed Bill)</div>
                <div class="qr-field">
                  <label for="qrGuestNameInput">Your Name *</label>
                  <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${d(t.guestName)}" maxlength="80" required />
                </div>
                <div class="qr-field">
                  <label for="qrGuestPhoneInput">Mobile Number *</label>
                  <input type="tel" inputmode="numeric" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${d(t.guestPhone)}" maxlength="15" required />
                </div>
                <div class="qr-field">
                  <label for="qrOrderNotesInput">Kitchen Note (Optional)</label>
                  <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${d(t.orderNotes)}" maxlength="300" />
                </div>
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 2px 14px;">
                <span>Order Total (Post-Bill)</span>
                <span style="font-variant-numeric:tabular-nums;">&#8377;${l.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen • ₹${l.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",g=z(),n=g.reduce((c,i)=>{const a=i.summary;return a&&a.status==="Active"?c+(Number(a.grandTotal)||0):c},0),m=t.trackerOpen?`
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Live Table Orders &bull; ${d(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${g.length===0?`<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this table yet.</div>`:`
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:14px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.8rem; color:#9a3412; font-weight:800;">Running Table Total</div>
                  <div style="font-size:0.74rem; color:#78716c;">Settle final bill at checkout</div>
                </div>
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${n.toFixed(2)}</div>
              </div>
              ${g.map(c=>{const i=c.summary;if(!i)return"";const a=i.status==="Completed",u=String(i.kitchenStatus||"Pending"),v=a||["In Progress","Preparing","Ready","Served"].includes(u),O=a||["Ready","Served"].includes(u),k=i.customerName?String(i.customerName):`${e.tableName} Guest`;return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(i.tokenNumber||0)}</strong>
                        ${i.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${d(i.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${O?"ready":""}">
                        ${a?"Final Bill Settled":`Kitchen: ${d(u)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${a?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${a?"complete":v?"done":""}">2. Cooking</div>
                      <div class="qr-step ${O?"complete":""}">3. ${a?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${d(k)}</strong> &bull; ${d(i.time||"")}
                    </div>
                    ${(i.items||[]).map(A=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${d(A.productName)} &times; ${Number(A.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(A.price||0)*Number(A.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${d(i.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(i.grandTotal||0).toFixed(2)}</span>
                    </div>
                  </div>
                `}).join("")}
              ${g.some(c=>c&&c.summary&&c.summary.status==="Active")?'<button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Order More Dishes</button>':'<button type="button" class="qr-primary-btn" id="btnQrStartFreshSession">Start New Table Order</button>'}
            `}
        </div>
      </div>
    `:"",f=t.catIndexOpen?`
      <div class="qr-sheet-backdrop open" id="qrCatIndexBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Jump to Category</div>
            <button type="button" class="qr-close-btn" data-qr-close-index="1">&times;</button>
          </div>
          <div class="qr-index-grid">
            ${t.orderedCats.map(c=>{const i=t.categoryCounts.get(c)||0;return i?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${d(c)}">
                  <span>${d(c)}</span>
                  <span class="qr-cat-pill-count">${i}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${o}${p}${m}${f}`}function _(){const r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${d(t.toastMsg)}</div>`:"")}function E(){if(t.loading){y.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;return}if(t.error||!t.menu){y.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${d(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}nt(),L(),T(),at(),I(),V(),h(),_()}y.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&it()}),y.addEventListener("click",r=>{var i;const e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";const a=document.getElementById("qrSearchInput");a&&(a.value="",a.focus());const u=document.getElementById("btnQrClearSearch");u&&(u.style.display="none"),I();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;const a=document.getElementById("qrSearchInput");a&&(a.value="");const u=document.getElementById("btnQrClearSearch");u&&(u.style.display="none");const v=document.getElementById("btnQrVegToggle");v&&v.classList.remove("active"),P(),I();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",P(),I();return}const s=e.closest("[data-qr-cat]");if(s){t.popularOnly=!1,t.category=s.getAttribute("data-qr-cat")||"All",P(),I();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;const a=document.getElementById("btnQrVegToggle");a&&a.classList.toggle("active",t.vegOnly),I();return}const o=e.closest("[data-qr-add]");if(o){R(o.getAttribute("data-qr-add"));return}const l=e.closest("[data-qr-inc]");if(l){R(l.getAttribute("data-qr-inc"));return}const p=e.closest("[data-qr-dec]");if(p){rt(p.getAttribute("data-qr-dec"));return}const g=e.closest("[data-qr-customize]");if(g&&t.menu){const a=g.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(u=>String(u.id)===String(a))||null,h();return}const n=e.closest("[data-qr-note-preset]");if(n){const a=document.getElementById("qrModInstructions"),u=n.getAttribute("data-qr-note-preset")||"";if(a&&u){const v=a.value.trim();v.toLowerCase().includes(u.toLowerCase())||(a.value=v?`${v}, ${u}`:u)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,h();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){const a=t.customizeProduct,u=[];let v=0;y.querySelectorAll(".qr-mod-checkbox:checked").forEach(k=>{u.push(k.value),v+=Number(k.getAttribute("data-mod-price")||0)});const O=(((i=document.getElementById("qrModInstructions"))==null?void 0:i.value)||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:a.id,productName:a.name,unitPrice:(Number(a.price)||0)+v,quantity:1,modifiers:u,instructions:O,image:M(a.image)}),t.pendingIdemKey=null,t.customizeProduct=null,N(a.id),h(),C(`Added ${a.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,h();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,h();return}const m=e.closest("[data-qr-jump-cat]");if(m){const a=m.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";const u=document.getElementById("qrSearchInput");u&&(u.value="");const v=document.getElementById("btnQrClearSearch");v&&(v.style.display="none"),t.category="All",P(),I(),h();const O=document.getElementById(`qr-sec-${G(a)}`);if(O){const k=O.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,k),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",h();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){const a=document.getElementById("qrGuestNameInput"),u=document.getElementById("qrGuestPhoneInput"),v=document.getElementById("qrOrderNotesInput");a&&(t.guestName=a.value),u&&(t.guestPhone=u.value),v&&(t.orderNotes=v.value),t.cartOpen=!1,h();return}const f=e.closest("[data-cart-inc]");if(f){const a=Number(f.getAttribute("data-cart-inc"));if(t.cart[a]){const u=t.cart[a].productId;t.cart[a].quantity=Math.min(50,t.cart[a].quantity+1),t.pendingIdemKey=null,N(u),h()}return}const c=e.closest("[data-cart-dec]");if(c){const a=Number(c.getAttribute("data-cart-dec"));if(t.cart[a]){const u=t.cart[a].productId;t.cart[a].quantity>1?t.cart[a].quantity-=1:t.cart.splice(a,1),t.pendingIdemKey=null,N(u),h()}return}if(e.closest("#btnSubmitQrOrder")){st();return}if(e.closest("#btnOpenOrderTracker")||e.closest("#btnOpenActiveSessionBar")||e.closest("[data-qr-open-ordered]")){t.trackerOpen=!0,B({isInitialBoot:!1}),h();return}if(e.closest("#btnQrStartFreshSession")){t.trackedOrders=[],t.tableActiveOrders=[],t.sessionSettled=!1,t.trackerOpen=!1,D(),L(),T(),h();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,h())});function J(r){t.menu=r,t.tableActiveOrders=Array.isArray(r&&r.activeTableOrders)?r.activeTableOrders:[];const e=new Map;for(const s of r.products||[]){const o=String(s.category||"Special").trim();e.set(o,(e.get(o)||0)+1)}t.categoryCounts=e,t.orderedCats=U(Array.from(e.keys())),t.loading=!1,t.error=""}async function ot(){if(!b){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",E();return}const r=`cw_qr_menu_v1_${b.slice(0,16)}`;let e=!1,s="";try{const o=sessionStorage.getItem(r);if(o){const l=JSON.parse(o);l&&l.data&&l.data.valid&&Date.now()-Number(l.ts||0)<18e4&&(J(l.data),s=`${l.data.tableName}:${(l.data.products||[]).length}:${(l.data.modifiers||[]).length}:0`,e=!0,E())}}catch{}e||E();try{let o=!1,l={};if(!q&&window.__cwQrMenuToken===b&&window.__cwQrMenuPromise){const n=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,n&&(o=!!n.ok,l=n.data||{})}if(!o&&(!l||!l.error)){const n=await fetch(`${q}/api/public/qr/menu?t=${encodeURIComponent(b)}`);o=n.ok,l=await n.json().catch(()=>({}))}if(!o||!l.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(l&&l.error||"Invalid or expired table QR code.")}try{const{activeTableOrders:n,...m}=l;sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:m}))}catch{}const p=JSON.stringify((l.activeTableOrders||[]).map(n=>`${n.id}:${n.status}:${n.kitchenStatus}:${n.grandTotal}`)),g=`${l.tableName}:${(l.products||[]).length}:${(l.modifiers||[]).length}:${p}`;J(l),(!e||g!==s)&&E(),await B({isInitialBoot:!0}),t.pollTimer||(t.pollTimer=setInterval(()=>{document.visibilityState!=="hidden"&&B({isInitialBoot:!1})},5e3),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&B({isInitialBoot:!1})}),window.addEventListener("focus",()=>B({isInitialBoot:!1})))}catch(o){(!e||o)&&(t.menu=null,t.loading=!1,t.error=o&&o.message||"Could not load table menu.",E())}}ot()}function ut(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;const y=document.createElement("link");y.id="cwQrFontCss",y.rel="stylesheet",y.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(y)}function W(){ct(),setTimeout(ut,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",W):W());
