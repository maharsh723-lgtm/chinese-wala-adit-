(()=>{var W=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function d(v){return String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function E(v){let h=String(v||"").trim();return h&&(h.startsWith("/")||h.startsWith("data:image/"))?h:"/chinese_wala_logo.svg"}function lt(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function ct(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function G(v){return String(v||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function U(v=[]){let h=new Map(W.map((w,y)=>[w.toLowerCase(),y]));return[...v].sort((w,y)=>{let S=h.has(w.toLowerCase())?h.get(w.toLowerCase()):999,$=h.has(y.toLowerCase())?h.get(y.toLowerCase()):999;return S!==$?S-$:w.localeCompare(y)})}function Y(){if(typeof window>"u"||typeof document>"u")return;let v=document.getElementById("qrMenuRoot");if(!v||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),v.dataset.qrBound==="true"))return;v.dataset.qrBound="true";let h=lt(),w=new URLSearchParams(window.location.search||""),y=(w.get("t")||w.get("token")||"").trim(),S=y?`cw_qr_orders_${y}`:"",$=y?`cw_qr_orders_${y.slice(0,16)}`:"",k=y?`cw_qr_cart_${y}`:"",Q="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,sessionSettled:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],tableActiveOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{let r=JSON.parse(localStorage.getItem(Q)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(S){let r=JSON.parse(localStorage.getItem(S)||"null");if(!Array.isArray(r)&&$){let e=JSON.parse(localStorage.getItem($)||"null"),n=JSON.parse(sessionStorage.getItem($)||"null");r=Array.isArray(e)?e:Array.isArray(n)?n:[]}if(Array.isArray(r)){let e=new Map;r.forEach(n=>{n&&n.id&&n.orderViewToken&&e.set(String(n.id),n)}),t.trackedOrders=Array.from(e.values())}}}catch{}try{if(k){let r=JSON.parse(localStorage.getItem(k)||"[]");Array.isArray(r)&&(t.cart=r.filter(e=>e&&e.productId&&Number(e.quantity)>0))}}catch{}function x(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),z(),t.toastTimer=setTimeout(()=>{t.toastMsg="",z()},2600)}function D(){try{S&&localStorage.removeItem(S),$&&(localStorage.removeItem($),sessionStorage.removeItem($)),k&&localStorage.removeItem(k)}catch{}}function j(){try{if(!S)return;let r=t.trackedOrders.filter(e=>e&&e.id&&e.orderViewToken&&(!e.summary||e.summary.status==="Active"));r.length>0?localStorage.setItem(S,JSON.stringify(r.slice(-20))):(localStorage.removeItem(S),$&&(localStorage.removeItem($),sessionStorage.removeItem($)))}catch{}}function Z(){try{if(!k)return;t.cart.length>0?localStorage.setItem(k,JSON.stringify(t.cart.slice(0,50))):localStorage.removeItem(k)}catch{}}function tt(){try{localStorage.setItem(Q,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function et(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function rt(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,n)=>e+n.quantity,0)}function H(){let r=0,e=0;for(let n of t.cart)r+=(Number(n.unitPrice)||0)*(Number(n.quantity)||0),e+=Number(n.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function L(r,e=!1){let n=rt(r),i=d(r);return n>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${i}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${n}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${i}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${i}">ADD +</button>`}function C(r){if(Z(),r!=null){let e=String(r);v.querySelectorAll("[data-dish-cta]").forEach(n=>{if(n.getAttribute("data-dish-cta")===e){let i=n.getAttribute("data-cta-compact")==="1";n.innerHTML=L(e,i)}})}V()}function R(r){if(!t.menu||!Array.isArray(t.menu.products))return;let e=t.menu.products.find(i=>String(i.id)===String(r));if(!e)return;let n=et(e.id);n>=0?t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:E(e.image)}),x(`Added ${e.name}`)),t.pendingIdemKey=null,C(e.id)}function st(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,C(r);return}}function F(){let r=new Map;for(let e of t.trackedOrders||[])e&&e.id&&e.summary&&r.set(String(e.id),{id:e.id,summary:e.summary,isSharedTableOrder:!1});for(let e of t.tableActiveOrders||[])e&&e.id&&!r.has(String(e.id))&&r.set(String(e.id),{id:e.id,summary:e,isSharedTableOrder:!0});return Array.from(r.values())}async function A({isInitialBoot:r=!1}={}){if(!y||t.trackedOrders.length===0&&t.tableActiveOrders.length===0)return;let e=!1,n=!1,i=!1,l=r&&t.trackedOrders.length>0;if(t.trackedOrders.length>0){await Promise.all(t.trackedOrders.map(async a=>{try{let u=`${h}/api/public/qr/orders/${encodeURIComponent(a.id)}?t=${encodeURIComponent(y)}&ot=${encodeURIComponent(a.orderViewToken)}&_ts=${Date.now()}`,f=await fetch(u);if(f.ok){let c=await f.json();c&&c.order&&((a.summary&&a.summary.status)==="Active"&&c.order.status==="Completed"&&(i=!0),a.summary=c.order,a._missingOnServer=!1,e=!0)}else(f.status===404||f.status===403)&&(a._missingOnServer=!0,e=!0)}catch{n=!0}})),n||(t.trackedOrders=t.trackedOrders.filter(a=>!a._missingOnServer));let p=t.trackedOrders.filter(a=>a&&a.summary&&a.summary.status==="Active"),g=t.trackedOrders.filter(a=>a&&a.summary&&a.summary.status==="Completed");p.length>0?(t.sessionSettled=!1,j()):n||(D(),t.tableActiveOrders=[],r?(t.trackedOrders=[],t.sessionSettled=!1,e=!0,l&&g.length>0&&x("Previous Final Bill was settled. Starting a fresh table session.")):t.trackedOrders.length>0&&(t.sessionSettled=!0,i&&x("Final Bill settled! Thank you for dining with us.")))}else if(!r&&t.tableActiveOrders.length>0)try{let p=await fetch(`${h}/api/public/qr/menu?t=${encodeURIComponent(y)}&_ts=${Date.now()}`);if(p.ok){let g=await p.json().catch(()=>null);if(g&&g.valid){let a=Array.isArray(g.activeTableOrders)?g.activeTableOrders:[],u=JSON.stringify(t.tableActiveOrders.map(c=>`${c.id}:${c.status}:${c.kitchenStatus}:${c.grandTotal}`)),f=JSON.stringify(a.map(c=>`${c.id}:${c.status}:${c.kitchenStatus}:${c.grandTotal}`));u!==f&&(t.tableActiveOrders=a,e=!0,a.length===0&&x("Final Bill settled! Thank you for dining with us."))}}}catch{}e&&(M(),typeof B=="function"&&B(),t.trackerOpen&&b())}async function nt(){if(t.submitting||!t.menu||t.cart.length===0)return;let r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),n=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),n&&(t.orderNotes=n.value);let i=String(t.guestName||"").trim(),l=String(t.guestPhone||"").replace(/\D/g,"");if(i.length<2){t.submitError="Please enter your name (at least 2 characters).",b();return}if(l.length<10){t.submitError="Please enter a valid 10-digit mobile number.",b();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=ct()),b();try{let p={token:y,customerName:i,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(f=>({productId:f.productId,quantity:f.quantity,modifiers:f.modifiers||[],instructions:f.instructions||""}))},g=await fetch(`${h}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(p)}),a=await g.json().catch(()=>({}));if(!g.ok||!a.order)throw new Error(a&&a.error||"Failed to place order. Please try again.");tt(),t.sessionSettled&&(t.trackedOrders=[],t.sessionSettled=!1),t.trackedOrders.unshift({id:a.order.id,orderViewToken:a.orderViewToken,summary:a.order}),j();let u=t.cart.map(f=>f.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(let f of u)C(f);M(),B(),x(`${a.order.kotNumber||"Order"} sent to kitchen!`)}catch(p){t.submitError=p&&p.message||"Could not submit order."}finally{t.submitting=!1,b()}}function at(){document.getElementById("qrHeroSlot")||(v.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrOrderedItemsSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function M(){let r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;let n=F(),i=n.length,l=n.filter(u=>u&&u.summary&&u.summary.status==="Active"),p=l.reduce((u,f)=>u+(Number(f.summary&&f.summary.grandTotal)||0),0),g=l[0]&&l[0].summary?l[0].summary:null,a="";if(l.length>0){let u=g?String(g.kitchenStatus||"Pending"):"Pending";a=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${l.length} Active Table Order${l.length>1?"s":""}</strong>
            &bull; &#8377;${p.toFixed(0)} &bull; Kitchen: ${d(u)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `}else t.sessionSettled&&i>0&&(a=`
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
            ${i>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${i})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${d(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${a}
      </header>
    `}function B(){let r=document.getElementById("qrOrderedItemsSlot"),e=t.menu;if(!r||!e)return;let i=F().filter(a=>a&&a.summary&&(a.summary.status==="Active"||t.sessionSettled));if(i.length===0){r.innerHTML="";return}let l=i.reduce((a,u)=>u.summary&&u.summary.status==="Active"?a+(Number(u.summary.grandTotal)||0):a,0),p=i.some(a=>a.summary&&a.summary.status==="Active"),g=[];for(let a of i){let u=a.summary,f=u.status==="Completed",c=u.kotNumber||(u.tokenNumber?`#${u.tokenNumber}`:"Active"),s=f?"Settled":u.kitchenStatus||"Pending";for(let o of u.items||[]){let m=Array.isArray(o.modifiers)&&o.modifiers.length?` (+ ${o.modifiers.join(", ")})`:"";g.push(`
          <div class="qr-ordered-item">
            <div style="min-width:0; flex:1;">
              <div style="font-weight:700; color:var(--qr-text);">${d(o.productName)}${d(m)} &times; ${Number(o.quantity||1)}</div>
              <div style="font-size:0.7rem; color:var(--qr-muted);">${d(c)} &bull; ${d(s)}</div>
            </div>
            <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(o.price||0)*Number(o.quantity||1)).toFixed(0)}</strong>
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
    `}function T(){let r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;let n=(e.products||[]).length,i=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${n}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(let l of t.orderedCats){let p=t.categoryCounts.get(l)||0;p!==0&&i.push(`
        <button type="button" class="qr-cat-pill ${t.category===l&&!t.popularOnly?"active":""}" data-qr-cat="${d(l)}">
          ${d(l)} <span class="qr-cat-count">${p}</span>
        </button>
      `)}r.innerHTML=i.join("")}function it(){let r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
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
    `;let e=document.getElementById("qrSearchInput"),n=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",i=>{t.search=i.target.value,n&&(n.style.display=t.search.trim()?"inline-flex":"none"),I()}),T()}function K(r,e,n=!1){let i=!!(r.isPopular||r.isFavorite),l=n?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${i?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${d(r.name)}</div>
          <div class="qr-dish-cat">${d(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${d(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${d(E(r.image))}" alt="${d(r.name)}" class="qr-dish-img" width="110" height="98" ${l} />
          <div class="qr-dish-cta-float" data-dish-cta="${d(r.id)}">
            ${L(r.id,!1)}
          </div>
        </div>
      </article>
    `}function I(){let r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;let n=t.search.trim().toLowerCase(),i=Array.isArray(e.modifiers)&&e.modifiers.length>0,l=e.products||[],p=l.filter(s=>!(t.popularOnly&&!s.isPopular&&!s.isFavorite||!t.popularOnly&&t.category!=="All"&&s.category!==t.category||t.vegOnly&&!s.isVeg||n&&!`${s.name} ${s.category}`.toLowerCase().includes(n)));if(p.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}let g=t.category==="All"&&!t.popularOnly&&!n,a=new Map(W.map((s,o)=>[s.toLowerCase(),o])),u=g?l.filter(s=>(s.isPopular||s.isFavorite)&&(!t.vegOnly||s.isVeg)).sort((s,o)=>{let m=a.has(String(s.category||"").toLowerCase())?a.get(String(s.category||"").toLowerCase()):999,q=a.has(String(o.category||"").toLowerCase())?a.get(String(o.category||"").toLowerCase()):999;return m!==q?m-q:String(s.name||"").localeCompare(String(o.name||""))}).slice(0,12):[],f=u.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${d(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${u.map((s,o)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${d(E(s.image))}" alt="${d(s.name)}" class="qr-pop-img" width="176" height="112" ${o<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${s.isVeg?"":"nonveg"}"></span>
                  <span>${d(s.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(s.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${d(s.id)}" data-cta-compact="1">
                    ${L(s.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"",c="";if(t.category==="All"&&!t.popularOnly&&!n){let s=new Map;for(let m of p){let q=String(m.category||"Special").trim();s.has(q)||s.set(q,[]),s.get(q).push(m)}c=U(Array.from(s.keys())).map((m,q)=>{let O=s.get(m)||[];return`
          <section class="qr-cat-section" id="qr-sec-${d(G(m))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${d(m)}</span>
                <span class="qr-cat-pill-count">${O.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${O.map((_,N)=>K(_,i,q===0&&N<4)).join("")}
            </div>
          </section>
        `}).join("")}else{let s=t.popularOnly?"Chef Bestsellers":n?`Search results for "${t.search.trim()}"`:t.category;c=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${d(s)}</span>
              <span class="qr-cat-pill-count">${p.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${p.map((o,m)=>K(o,i,m<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${f}<main class="qr-menu-feed">${c}</main>`}function V(){let r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;let{count:e,subtotal:n}=H(),i=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${i?`
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${t.orderedCats.length})
            </button>
          `:""}
          ${e>0?`
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${n.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${d(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function ot(){let r=t.customizeProduct;if(!r)return;let e=0;v.querySelectorAll(".qr-mod-checkbox:checked").forEach(l=>{e+=Number(l.getAttribute("data-mod-price")||0)});let n=(Number(r.price)||0)+e,i=document.getElementById("btnQrAddCustomized");i&&(i.textContent=`Add Item to Order \u2022 \u20B9${n.toFixed(0)}`)}function b(){let r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;let n=t.customizeProduct,i=n?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${d(E(n.image))}" alt="${d(n.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${d(n.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(n.price||0).toFixed(0)} &bull; ${d(n.category||"Special")}</div>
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
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add Item to Order &bull; &#8377;${Number(n.price||0).toFixed(0)}</button>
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
                ${t.cart.map((c,s)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${d(c.productName)}</div>
                      ${c.modifiers&&c.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${d(c.modifiers.join(", "))}</div>`:""}
                      ${c.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${d(c.instructions)}</div>`:""}
                      <div style="font-size:0.77rem; color:var(--qr-muted); margin-top:2px;">&#8377;${Number(c.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${s}">&minus;</button>
                      <span class="qr-qty-val">${c.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${s}">+</button>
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
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen \u2022 \u20B9${l.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",g=F(),a=g.reduce((c,s)=>{let o=s.summary;return o&&o.status==="Active"?c+(Number(o.grandTotal)||0):c},0),u=t.trackerOpen?`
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
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${a.toFixed(2)}</div>
              </div>
              ${g.map(c=>{let s=c.summary;if(!s)return"";let o=s.status==="Completed",m=String(s.kitchenStatus||"Pending"),q=o||["In Progress","Preparing","Ready","Served"].includes(m),O=o||["Ready","Served"].includes(m),_=s.customerName?String(s.customerName):`${e.tableName} Guest`;return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(s.tokenNumber||0)}</strong>
                        ${s.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${d(s.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${O?"ready":""}">
                        ${o?"Final Bill Settled":`Kitchen: ${d(m)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${o?"complete":"done"}">1. Sent to Kitchen</div>
                      <div class="qr-step ${o?"complete":q?"done":""}">2. Cooking</div>
                      <div class="qr-step ${O?"complete":""}">3. ${o?"Billed":"Ready"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${d(_)}</strong> &bull; ${d(s.time||"")}
                    </div>
                    ${(s.items||[]).map(N=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${d(N.productName)} &times; ${Number(N.quantity)}</span>
                        <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(N.price||0)*Number(N.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${d(s.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(s.grandTotal||0).toFixed(2)}</span>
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
            ${t.orderedCats.map(c=>{let s=t.categoryCounts.get(c)||0;return s?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${d(c)}">
                  <span>${d(c)}</span>
                  <span class="qr-cat-pill-count">${s}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${i}${p}${u}${f}`}function z(){let r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${d(t.toastMsg)}</div>`:"")}function P(){if(t.loading){v.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Opening your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Preparing fresh dishes and live table ordering</div>
        </div>
      `;return}if(t.error||!t.menu){v.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 108px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${d(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}at(),M(),B(),it(),I(),V(),b(),z()}v.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&ot()}),v.addEventListener("click",r=>{let e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";let s=document.getElementById("qrSearchInput");s&&(s.value="",s.focus());let o=document.getElementById("btnQrClearSearch");o&&(o.style.display="none"),I();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;let s=document.getElementById("qrSearchInput");s&&(s.value="");let o=document.getElementById("btnQrClearSearch");o&&(o.style.display="none");let m=document.getElementById("btnQrVegToggle");m&&m.classList.remove("active"),T(),I();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",T(),I();return}let n=e.closest("[data-qr-cat]");if(n){t.popularOnly=!1,t.category=n.getAttribute("data-qr-cat")||"All",T(),I();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;let s=document.getElementById("btnQrVegToggle");s&&s.classList.toggle("active",t.vegOnly),I();return}let i=e.closest("[data-qr-add]");if(i){R(i.getAttribute("data-qr-add"));return}let l=e.closest("[data-qr-inc]");if(l){R(l.getAttribute("data-qr-inc"));return}let p=e.closest("[data-qr-dec]");if(p){st(p.getAttribute("data-qr-dec"));return}let g=e.closest("[data-qr-customize]");if(g&&t.menu){let s=g.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(o=>String(o.id)===String(s))||null,b();return}let a=e.closest("[data-qr-note-preset]");if(a){let s=document.getElementById("qrModInstructions"),o=a.getAttribute("data-qr-note-preset")||"";if(s&&o){let m=s.value.trim();m.toLowerCase().includes(o.toLowerCase())||(s.value=m?`${m}, ${o}`:o)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,b();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){let s=t.customizeProduct,o=[],m=0;v.querySelectorAll(".qr-mod-checkbox:checked").forEach(O=>{o.push(O.value),m+=Number(O.getAttribute("data-mod-price")||0)});let q=(document.getElementById("qrModInstructions")?.value||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:s.id,productName:s.name,unitPrice:(Number(s.price)||0)+m,quantity:1,modifiers:o,instructions:q,image:E(s.image)}),t.pendingIdemKey=null,t.customizeProduct=null,C(s.id),b(),x(`Added ${s.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,b();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,b();return}let u=e.closest("[data-qr-jump-cat]");if(u){let s=u.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";let o=document.getElementById("qrSearchInput");o&&(o.value="");let m=document.getElementById("btnQrClearSearch");m&&(m.style.display="none"),t.category="All",T(),I(),b();let q=document.getElementById(`qr-sec-${G(s)}`);if(q){let O=q.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,O),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",b();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){let s=document.getElementById("qrGuestNameInput"),o=document.getElementById("qrGuestPhoneInput"),m=document.getElementById("qrOrderNotesInput");s&&(t.guestName=s.value),o&&(t.guestPhone=o.value),m&&(t.orderNotes=m.value),t.cartOpen=!1,b();return}let f=e.closest("[data-cart-inc]");if(f){let s=Number(f.getAttribute("data-cart-inc"));if(t.cart[s]){let o=t.cart[s].productId;t.cart[s].quantity=Math.min(50,t.cart[s].quantity+1),t.pendingIdemKey=null,C(o),b()}return}let c=e.closest("[data-cart-dec]");if(c){let s=Number(c.getAttribute("data-cart-dec"));if(t.cart[s]){let o=t.cart[s].productId;t.cart[s].quantity>1?t.cart[s].quantity-=1:t.cart.splice(s,1),t.pendingIdemKey=null,C(o),b()}return}if(e.closest("#btnSubmitQrOrder")){nt();return}if(e.closest("#btnOpenOrderTracker")||e.closest("#btnOpenActiveSessionBar")||e.closest("[data-qr-open-ordered]")){t.trackerOpen=!0,A({isInitialBoot:!1}),b();return}if(e.closest("#btnQrStartFreshSession")){t.trackedOrders=[],t.tableActiveOrders=[],t.sessionSettled=!1,t.trackerOpen=!1,D(),M(),B(),b();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,b())});function J(r){t.menu=r,t.tableActiveOrders=Array.isArray(r&&r.activeTableOrders)?r.activeTableOrders:[];let e=new Map;for(let n of r.products||[]){let i=String(n.category||"Special").trim();e.set(i,(e.get(i)||0)+1)}t.categoryCounts=e,t.orderedCats=U(Array.from(e.keys())),t.loading=!1,t.error=""}async function dt(){if(!y){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",P();return}let r=`cw_qr_menu_v1_${y.slice(0,16)}`,e=!1,n="";try{let i=sessionStorage.getItem(r);if(i){let l=JSON.parse(i);l&&l.data&&l.data.valid&&Date.now()-Number(l.ts||0)<18e4&&(J(l.data),n=`${l.data.tableName}:${(l.data.products||[]).length}:${(l.data.modifiers||[]).length}:0`,e=!0,P())}}catch{}e||P();try{let i=!1,l={};if(!h&&window.__cwQrMenuToken===y&&window.__cwQrMenuPromise){let a=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,a&&(i=!!a.ok,l=a.data||{})}if(!i&&(!l||!l.error)){let a=await fetch(`${h}/api/public/qr/menu?t=${encodeURIComponent(y)}`);i=a.ok,l=await a.json().catch(()=>({}))}if(!i||!l.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(l&&l.error||"Invalid or expired table QR code.")}try{let{activeTableOrders:a,...u}=l;sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:u}))}catch{}let p=JSON.stringify((l.activeTableOrders||[]).map(a=>`${a.id}:${a.status}:${a.kitchenStatus}:${a.grandTotal}`)),g=`${l.tableName}:${(l.products||[]).length}:${(l.modifiers||[]).length}:${p}`;J(l),(!e||g!==n)&&P(),await A({isInitialBoot:!0}),t.pollTimer||(t.pollTimer=setInterval(()=>{document.visibilityState!=="hidden"&&A({isInitialBoot:!1})},5e3),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&A({isInitialBoot:!1})}),window.addEventListener("focus",()=>A({isInitialBoot:!1})))}catch(i){(!e||i)&&(t.menu=null,t.loading=!1,t.error=i&&i.message||"Could not load table menu.",P())}}dt()}function ut(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;let v=document.createElement("link");v.id="cwQrFontCss",v.rel="stylesheet",v.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(v)}function X(){Y(),setTimeout(ut,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",X):X());})();
