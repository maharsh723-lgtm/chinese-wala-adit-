(()=>{var X=["Chinese Starters","Noodles","Rice","Momos","French Fries","Burger","Pizza","Sandwich","Garlic Bread","Gujarati Thali","Breakfast","Chai Coffee","Cold Drinks"];function o(v){return String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function M(v){let q=String(v||"").trim();return q&&(q.startsWith("/")||q.startsWith("data:image/"))?q:"/chinese_wala_logo.svg"}function mt(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function pt(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function W(v){return String(v||"general").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}function Y(v=[]){let q=new Map(X.map((O,y)=>[O.toLowerCase(),y]));return[...v].sort((O,y)=>{let w=q.has(O.toLowerCase())?q.get(O.toLowerCase()):999,$=q.has(y.toLowerCase())?q.get(y.toLowerCase()):999;return w!==$?w-$:O.localeCompare(y)})}function Z(){if(typeof window>"u"||typeof document>"u")return;let v=document.getElementById("qrMenuRoot");if(!v||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),v.dataset.qrBound==="true"))return;v.dataset.qrBound="true";let q=mt(),O=new URLSearchParams(window.location.search||""),y=(O.get("t")||O.get("token")||"").trim(),w=y?`cw_qr_orders_${y}`:"",$=y?`cw_qr_orders_${y.slice(0,16)}`:"",k=y?`cw_qr_cart_${y}`:"",D="cw_qr_guest_details",t={loading:!0,error:"",menu:null,orderedCats:[],categoryCounts:new Map,search:"",vegOnly:!1,popularOnly:!1,category:"All",cart:[],customizeProduct:null,catIndexOpen:!1,cartOpen:!1,trackerOpen:!1,sessionSettled:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],tableActiveOrders:[],toastMsg:"",toastTimer:null,pollTimer:null};try{let r=JSON.parse(localStorage.getItem(D)||"null");r&&typeof r=="object"&&(t.guestName=String(r.name||""),t.guestPhone=String(r.phone||""))}catch{}try{if(w){let r=JSON.parse(localStorage.getItem(w)||"null");if(!Array.isArray(r)&&$){let e=JSON.parse(localStorage.getItem($)||"null"),n=JSON.parse(sessionStorage.getItem($)||"null");r=Array.isArray(e)?e:Array.isArray(n)?n:[]}if(Array.isArray(r)){let e=new Map;r.forEach(n=>{n&&n.id&&n.orderViewToken&&e.set(String(n.id),n)}),t.trackedOrders=Array.from(e.values())}}}catch{}try{if(k){let r=JSON.parse(localStorage.getItem(k)||"[]");Array.isArray(r)&&(t.cart=r.filter(e=>e&&e.productId&&Number(e.quantity)>0))}}catch{}function x(r){t.toastMsg=String(r||""),t.toastTimer&&clearTimeout(t.toastTimer),z(),t.toastTimer=setTimeout(()=>{t.toastMsg="",z()},2600)}function j(){try{w&&localStorage.removeItem(w),$&&(localStorage.removeItem($),sessionStorage.removeItem($)),k&&localStorage.removeItem(k)}catch{}}function H(){try{if(!w)return;let r=t.trackedOrders.filter(e=>e&&e.id&&e.orderViewToken&&(!e.summary||e.summary.status==="Active"));r.length>0?localStorage.setItem(w,JSON.stringify(r.slice(-20))):(localStorage.removeItem(w),$&&(localStorage.removeItem($),sessionStorage.removeItem($)))}catch{}}function et(){try{if(!k)return;t.cart.length>0?localStorage.setItem(k,JSON.stringify(t.cart.slice(0,50))):localStorage.removeItem(k)}catch{}}function rt(){try{localStorage.setItem(D,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function st(r){return t.cart.findIndex(e=>String(e.productId)===String(r)&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function nt(r){return t.cart.filter(e=>String(e.productId)===String(r)).reduce((e,n)=>e+n.quantity,0)}function K(){let r=0,e=0;for(let n of t.cart)r+=(Number(n.unitPrice)||0)*(Number(n.quantity)||0),e+=Number(n.quantity)||0;return{count:e,subtotal:Math.round(r*100)/100}}function L(r,e=!1){let n=nt(r),d=o(r);return n>0?`
        <div class="qr-qty-box">
          <button type="button" class="qr-qty-btn" data-qr-dec="${d}" aria-label="Decrease quantity">&minus;</button>
          <span class="qr-qty-val">${n}</span>
          <button type="button" class="qr-qty-btn" data-qr-inc="${d}" aria-label="Increase quantity">+</button>
        </div>
      `:`<button type="button" class="qr-add-btn ${e?"qr-add-btn-sm":""}" data-qr-add="${d}">ADD +</button>`}function C(r){if(et(),r!=null){let e=String(r);v.querySelectorAll("[data-dish-cta]").forEach(n=>{if(n.getAttribute("data-dish-cta")===e){let d=n.getAttribute("data-cta-compact")==="1";n.innerHTML=L(e,d)}})}G()}function R(r){if(!t.menu||!Array.isArray(t.menu.products))return;let e=t.menu.products.find(d=>String(d.id)===String(r));if(!e)return;let n=st(e.id);n>=0?t.cart[n].quantity=Math.min(50,t.cart[n].quantity+1):(t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:M(e.image)}),x(`Added ${e.name}`)),t.pendingIdemKey=null,C(e.id)}function at(r){for(let e=t.cart.length-1;e>=0;e--)if(String(t.cart[e].productId)===String(r)){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,C(r);return}}function F(){let r=new Map;for(let e of t.trackedOrders||[])e&&e.id&&e.summary&&r.set(String(e.id),{id:e.id,summary:e.summary,isSharedTableOrder:!1});for(let e of t.tableActiveOrders||[])e&&e.id&&!r.has(String(e.id))&&r.set(String(e.id),{id:e.id,summary:e,isSharedTableOrder:!0});return Array.from(r.values())}async function N({isInitialBoot:r=!1}={}){if(!y||t.trackedOrders.length===0&&t.tableActiveOrders.length===0)return;let e=!1,n=!1,d=!1,l=r&&t.trackedOrders.length>0;if(t.trackedOrders.length>0){await Promise.all(t.trackedOrders.map(async a=>{try{let u=`${q}/api/public/qr/orders/${encodeURIComponent(a.id)}?t=${encodeURIComponent(y)}&ot=${encodeURIComponent(a.orderViewToken)}&_ts=${Date.now()}`,g=await fetch(u);if(g.ok){let c=await g.json();c&&c.order&&((a.summary&&a.summary.status)==="Active"&&c.order.status==="Completed"&&(d=!0),a.summary=c.order,a._missingOnServer=!1,e=!0)}else(g.status===404||g.status===403)&&(a._missingOnServer=!0,e=!0)}catch{n=!0}})),n||(t.trackedOrders=t.trackedOrders.filter(a=>!a._missingOnServer));let p=t.trackedOrders.filter(a=>a&&a.summary&&a.summary.status==="Active"),f=t.trackedOrders.filter(a=>a&&a.summary&&a.summary.status==="Completed");p.length>0?(t.sessionSettled=!1,H()):n||(j(),t.tableActiveOrders=[],r?(t.trackedOrders=[],t.sessionSettled=!1,e=!0,l&&f.length>0&&x("Previous Final Bill was settled. Starting a fresh table session.")):t.trackedOrders.length>0&&(t.sessionSettled=!0,d&&x("Final Bill settled! Thank you for dining with us.")))}else if(!r&&t.tableActiveOrders.length>0)try{let p=await fetch(`${q}/api/public/qr/menu?t=${encodeURIComponent(y)}&_ts=${Date.now()}`);if(p.ok){let f=await p.json().catch(()=>null);if(f&&f.valid){let a=Array.isArray(f.activeTableOrders)?f.activeTableOrders:[],u=s=>JSON.stringify((s||[]).map(i=>`${i.id}:${i.status}:${i.kitchenStatus}:${i.grandTotal}:${(i.items||[]).map(m=>m.kitchenStatus||"").join(",")}`)),g=u(t.tableActiveOrders),c=u(a);g!==c&&(t.tableActiveOrders=a,e=!0,a.length===0&&x("Final Bill settled! Thank you for dining with us."))}}}catch{}e&&(E(),typeof A=="function"&&A(),t.trackerOpen&&b())}async function it(){if(t.submitting||!t.menu||t.cart.length===0)return;let r=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),n=document.getElementById("qrOrderNotesInput");r&&(t.guestName=r.value),e&&(t.guestPhone=e.value),n&&(t.orderNotes=n.value);let d=String(t.guestName||"").trim(),l=String(t.guestPhone||"").replace(/\D/g,"");if(d.length<2){t.submitError="Please enter your name (at least 2 characters).",b();return}if(l.length<10){t.submitError="Please enter a valid 10-digit mobile number.",b();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=pt()),b();try{let p={token:y,customerName:d,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(g=>({productId:g.productId,quantity:g.quantity,modifiers:g.modifiers||[],instructions:g.instructions||""}))},f=await fetch(`${q}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(p)}),a=await f.json().catch(()=>({}));if(!f.ok||!a.order)throw new Error(a&&a.error||"Failed to place order. Please try again.");rt(),t.sessionSettled&&(t.trackedOrders=[],t.sessionSettled=!1),t.trackedOrders.unshift({id:a.order.id,orderViewToken:a.orderViewToken,summary:a.order}),H();let u=t.cart.map(g=>g.productId);t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0;for(let g of u)C(g);E(),A(),x(`${a.order.kotNumber||"Order"} sent to kitchen!`)}catch(p){t.submitError=p&&p.message||"Could not submit order."}finally{t.submitting=!1,b()}}function ot(){document.getElementById("qrHeroSlot")||(v.innerHTML=`
      <div id="qrHeroSlot"></div>
      <div id="qrOrderedItemsSlot"></div>
      <div id="qrControlsSlot"></div>
      <div id="qrMenuFeedSlot"></div>
      <div id="qrDockSlot"></div>
      <div id="qrModalsSlot"></div>
      <div id="qrToastSlot"></div>
    `)}function E(){let r=document.getElementById("qrHeroSlot"),e=t.menu;if(!r||!e)return;let n=F(),d=n.length,l=n.filter(u=>u&&u.summary&&u.summary.status==="Active"),p=l.reduce((u,g)=>u+(Number(g.summary&&g.summary.grandTotal)||0),0),f=l[0]&&l[0].summary?l[0].summary:null,a="";if(l.length>0){let u=f?String(f.kitchenStatus||"Pending"):"Pending";a=`
        <button type="button" class="qr-active-session-bar" id="btnOpenActiveSessionBar">
          <span>
            <strong>${l.length} Active Table Order${l.length>1?"s":""}</strong>
            &bull; &#8377;${p.toFixed(0)} &bull; Kitchen: ${o(u)}
          </span>
          <span class="qr-active-session-cta">View Orders &rarr;</span>
        </button>
      `}else t.sessionSettled&&d>0&&(a=`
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
              <div class="qr-brand-title">${o(e.restaurantName||"Chinese Wala")}</div>
              <div class="qr-brand-sub">
                <span>${o(e.store)}</span>
                <span class="qr-pureveg-tag"><span class="qr-veg-dot"></span> Pure Veg Kitchen</span>
              </div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill"><span class="qr-table-dot"></span>${o(e.tableName)}</span>
            ${d>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${d})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering directly to <strong>${o(e.tableName)}</strong></span>
          <span class="qr-postbill-badge">Order Now &bull; Pay Final Bill Later</span>
        </div>
        ${a}
      </header>
    `}function A(){let r=document.getElementById("qrOrderedItemsSlot"),e=t.menu;if(!r||!e)return;let d=F().filter(a=>a&&a.summary&&(a.summary.status==="Active"||t.sessionSettled));if(d.length===0){r.innerHTML="";return}let l=d.reduce((a,u)=>u.summary&&u.summary.status==="Active"?a+(Number(u.summary.grandTotal)||0):a,0),p=d.some(a=>a.summary&&a.summary.status==="Active"),f=[];for(let a of d){let u=a.summary,g=u.status==="Completed",c=u.kotNumber||(u.tokenNumber?`#${u.tokenNumber}`:"Active"),s=g?"Settled":u.kitchenStatus||"Pending";for(let i of u.items||[]){let m=Array.isArray(i.modifiers)&&i.modifiers.length?` (+ ${i.modifiers.join(", ")})`:"",h=g?"Settled":i.kitchenStatus||s,S=String(h||"pending").toLowerCase().replace(/\s+/g,"-");f.push(`
          <div class="qr-ordered-item">
            <div style="min-width:0; flex:1;">
              <div style="font-weight:700; color:var(--qr-text);">${o(i.productName)}${o(m)} &times; ${Number(i.quantity||1)}</div>
              <div style="font-size:0.7rem; color:var(--qr-muted); display:flex; align-items:center; gap:6px; margin-top:2px;">
                <span>${o(c)}</span>
                <span class="qr-dish-status-pill qr-st-${o(S)}">${o(h)}</span>
              </div>
            </div>
            <strong style="font-variant-numeric:tabular-nums;">&#8377;${(Number(i.price||0)*Number(i.quantity||1)).toFixed(0)}</strong>
          </div>
        `)}}r.innerHTML=`
      <section class="qr-ordered-card" id="qrOrderedItemsCard" aria-label="Ordered items on your table">
        <div class="qr-ordered-head">
          <div>
            <div class="qr-ordered-title">Ordered Items on ${o(e.tableName)}</div>
            <div class="qr-ordered-sub">${p?"Stays saved here until Final Bill is settled":"Final Bill settled for this table"}</div>
          </div>
          <button type="button" class="qr-active-session-cta" data-qr-open-ordered="1" style="border:none; cursor:pointer;">Live Status</button>
        </div>
        <div class="qr-ordered-items">
          ${f.join("")}
        </div>
        <div class="qr-ordered-foot">
          <span>${p?"Running Table Total (Post-Bill)":"Settled Table Total"}</span>
          <span style="font-variant-numeric:tabular-nums; color:#9a3412;">&#8377;${l.toFixed(2)}</span>
        </div>
      </section>
    `}function B(){let r=document.getElementById("qrCatStrip"),e=t.menu;if(!r||!e)return;let n=(e.products||[]).length,d=[`<button type="button" class="qr-cat-pill ${t.category==="All"&&!t.popularOnly?"active":""}" data-qr-cat="All">All <span class="qr-cat-count">${n}</span></button>`,`<button type="button" class="qr-cat-pill ${t.popularOnly?"active":""}" id="btnQrPopularFilter">&#9733; Bestsellers</button>`];for(let l of t.orderedCats){let p=t.categoryCounts.get(l)||0;p!==0&&d.push(`
        <button type="button" class="qr-cat-pill ${t.category===l&&!t.popularOnly?"active":""}" data-qr-cat="${o(l)}">
          ${o(l)} <span class="qr-cat-count">${p}</span>
        </button>
      `)}r.innerHTML=d.join("")}function dt(){let r=document.getElementById("qrControlsSlot");if(!r||document.getElementById("qrSearchInput"))return;r.innerHTML=`
      <section class="qr-controls-sticky">
        <div class="qr-search-row">
          <div class="qr-search-wrap">
            <span class="qr-search-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </span>
            <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search dishes, noodles, momos..." value="${o(t.search)}" autocomplete="off" />
            <button type="button" id="btnQrClearSearch" class="qr-search-clear" style="display:none;" aria-label="Clear search">&times;</button>
          </div>
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${t.vegOnly?"active":""}">
            <span class="qr-veg-dot"></span> Veg
          </button>
        </div>
        <div class="qr-cat-strip" id="qrCatStrip"></div>
      </section>
    `;let e=document.getElementById("qrSearchInput"),n=document.getElementById("btnQrClearSearch");e&&e.addEventListener("input",d=>{t.search=d.target.value,n&&(n.style.display=t.search.trim()?"inline-flex":"none"),I()}),B()}function V(r,e,n=!1){let d=!!(r.isPopular||r.isFavorite),l=n?'loading="eager" fetchpriority="high" decoding="sync"':'loading="lazy" decoding="async"';return`
      <article class="qr-dish-card">
        <div class="qr-dish-info">
          <div class="qr-dish-badges">
            <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
            ${d?'<span class="qr-bestseller-tag">&#9733; Bestseller</span>':""}
          </div>
          <div class="qr-dish-name">${o(r.name)}</div>
          <div class="qr-dish-cat">${o(r.category||"Special")}</div>
          <div class="qr-dish-price-row">
            <span class="qr-dish-price">&#8377;${Number(r.price||0).toFixed(0)}</span>
            ${e?`<button type="button" class="qr-customize-link" data-qr-customize="${o(r.id)}">+ Add-ons &amp; spice</button>`:""}
          </div>
        </div>
        <div class="qr-dish-media">
          <img src="${o(M(r.image))}" alt="${o(r.name)}" class="qr-dish-img" width="110" height="98" ${l} />
          <div class="qr-dish-cta-float" data-dish-cta="${o(r.id)}">
            ${L(r.id,!1)}
          </div>
        </div>
      </article>
    `}function I(){let r=document.getElementById("qrMenuFeedSlot"),e=t.menu;if(!r||!e)return;let n=t.search.trim().toLowerCase(),d=Array.isArray(e.modifiers)&&e.modifiers.length>0,l=e.products||[],p=l.filter(s=>!(t.popularOnly&&!s.isPopular&&!s.isFavorite||!t.popularOnly&&t.category!=="All"&&s.category!==t.category||t.vegOnly&&!s.isVeg||n&&!`${s.name} ${s.category}`.toLowerCase().includes(n)));if(p.length===0){r.innerHTML=`
        <div class="qr-state-card" style="margin: 26px 16px;">
          <div style="font-size:1rem; font-weight:800;">No dishes match your filter</div>
          <p style="font-size:0.84rem; color:var(--qr-muted); margin:6px 0 14px;">Try another keyword or clear active category filters.</p>
          <button type="button" class="qr-add-btn" id="btnQrResetFilters">Show Full Menu</button>
        </div>
      `;return}let f=t.category==="All"&&!t.popularOnly&&!n,a=new Map(X.map((s,i)=>[s.toLowerCase(),i])),u=f?l.filter(s=>(s.isPopular||s.isFavorite)&&(!t.vegOnly||s.isVeg)).sort((s,i)=>{let m=a.has(String(s.category||"").toLowerCase())?a.get(String(s.category||"").toLowerCase()):999,h=a.has(String(i.category||"").toLowerCase())?a.get(String(i.category||"").toLowerCase()):999;return m!==h?m-h:String(s.name||"").localeCompare(String(i.name||""))}).slice(0,12):[],g=u.length>0?`
      <section class="qr-pop-section" aria-label="Customer Favorites">
        <div class="qr-section-title-row">
          <div class="qr-section-heading">&#9733; Customer Favorites</div>
          <div class="qr-section-sub">Most loved on ${o(e.store)}</div>
        </div>
        <div class="qr-pop-rail">
          ${u.map((s,i)=>`
            <div class="qr-pop-card">
              <div class="qr-pop-img-wrap">
                <img src="${o(M(s.image))}" alt="${o(s.name)}" class="qr-pop-img" width="176" height="112" ${i<3?'loading="eager" fetchpriority="high"':'loading="lazy" decoding="async"'} />
                <span class="qr-pop-badge">&#9733; Popular</span>
              </div>
              <div class="qr-pop-body">
                <div class="qr-pop-title">
                  <span class="qr-veg-dot ${s.isVeg?"":"nonveg"}"></span>
                  <span>${o(s.name)}</span>
                </div>
                <div class="qr-pop-footer">
                  <span class="qr-dish-price">&#8377;${Number(s.price||0).toFixed(0)}</span>
                  <div data-dish-cta="${o(s.id)}" data-cta-compact="1">
                    ${L(s.id,!0)}
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    `:"",c="";if(t.category==="All"&&!t.popularOnly&&!n){let s=new Map;for(let m of p){let h=String(m.category||"Special").trim();s.has(h)||s.set(h,[]),s.get(h).push(m)}c=Y(Array.from(s.keys())).map((m,h)=>{let S=s.get(m)||[];return`
          <section class="qr-cat-section" id="qr-sec-${o(W(m))}">
            <div class="qr-cat-header">
              <div class="qr-cat-header-title">
                <span>${o(m)}</span>
                <span class="qr-cat-pill-count">${S.length}</span>
              </div>
            </div>
            <div class="qr-menu-list">
              ${S.map((_,Q)=>V(_,d,h===0&&Q<4)).join("")}
            </div>
          </section>
        `}).join("")}else{let s=t.popularOnly?"Chef Bestsellers":n?`Search results for "${t.search.trim()}"`:t.category;c=`
        <section class="qr-cat-section">
          <div class="qr-cat-header">
            <div class="qr-cat-header-title">
              <span>${o(s)}</span>
              <span class="qr-cat-pill-count">${p.length}</span>
            </div>
          </div>
          <div class="qr-menu-list">
            ${p.map((i,m)=>V(i,d,m<6)).join("")}
          </div>
        </section>
      `}r.innerHTML=`${g}<main class="qr-menu-feed">${c}</main>`}function G(){let r=document.getElementById("qrDockSlot");if(!r||!t.menu)return;let{count:e,subtotal:n}=K(),d=t.orderedCats.length>2;r.innerHTML=`
      <div class="qr-dock">
        <div class="qr-dock-inner">
          ${d?`
            <button type="button" class="qr-menu-fab" id="btnOpenCatIndex">
              <span>&#9776;</span> Browse Menu (${t.orderedCats.length})
            </button>
          `:""}
          ${e>0?`
            <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
              <div class="qr-cart-bar-left">
                <div class="qr-cart-bar-main">${e} Item${e>1?"s":""} &bull; &#8377;${n.toFixed(0)}</div>
                <div class="qr-cart-bar-sub">Pay later on Final Bill (${o(t.menu.tableName)})</div>
              </div>
              <span class="qr-cart-bar-cta">View Order &rarr;</span>
            </button>
          `:""}
        </div>
      </div>
    `}function lt(){let r=t.customizeProduct;if(!r)return;let e=0;v.querySelectorAll(".qr-mod-checkbox:checked").forEach(l=>{e+=Number(l.getAttribute("data-mod-price")||0)});let n=(Number(r.price)||0)+e,d=document.getElementById("btnQrAddCustomized");d&&(d.textContent=`Add Item to Order \u2022 \u20B9${n.toFixed(0)}`)}function b(){let r=document.getElementById("qrModalsSlot"),e=t.menu;if(!r||!e)return;let n=t.customizeProduct,d=n?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize Dish</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div class="qr-mod-hero">
            <img src="${o(M(n.image))}" alt="${o(n.name)}" />
            <div>
              <div style="font-weight:800; font-size:0.96rem;">${o(n.name)}</div>
              <div style="font-size:0.8rem; color:var(--qr-muted); margin-top:2px;">Base &#8377;${Number(n.price||0).toFixed(0)} &bull; ${o(n.category||"Special")}</div>
            </div>
          </div>
          <div style="font-size:0.78rem; font-weight:800; color:var(--qr-text-soft); margin-bottom:8px;">Add-ons &amp; Taste Preferences</div>
          <div style="margin-bottom:12px;">
            ${(e.modifiers||[]).map(c=>`
              <label class="qr-mod-chip">
                <span style="display:flex; align-items:center; gap:9px;">
                  <input type="checkbox" class="qr-mod-checkbox" value="${o(c.name)}" data-mod-price="${Number(c.price||0)}" />
                  ${o(c.name)}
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
    `:"",{subtotal:l}=K(),p=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Review Order &bull; ${o(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:26px 0; color:var(--qr-muted);">Your plate is empty. Add dishes from the menu!</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((c,s)=>`
                  <div class="qr-cart-row">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:800; font-size:0.9rem;">${o(c.productName)}</div>
                      ${c.modifiers&&c.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark); font-weight:600;">+ ${o(c.modifiers.join(", "))}</div>`:""}
                      ${c.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${o(c.instructions)}</div>`:""}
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
                No online payment required now. Your order goes straight to the kitchen &amp; will be added to your Final Bill on <strong>${o(e.tableName)}</strong>.
              </div>

              ${t.submitError?`<div class="qr-error-box">${o(t.submitError)}</div>`:""}

              <div class="qr-guest-box">
                <div class="qr-guest-box-title">Guest Details (for KOT &amp; Final Printed Bill)</div>
                <div class="qr-field">
                  <label for="qrGuestNameInput">Your Name *</label>
                  <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${o(t.guestName)}" maxlength="80" required />
                </div>
                <div class="qr-field">
                  <label for="qrGuestPhoneInput">Mobile Number *</label>
                  <input type="tel" inputmode="numeric" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${o(t.guestPhone)}" maxlength="15" required />
                </div>
                <div class="qr-field">
                  <label for="qrOrderNotesInput">Kitchen Note (Optional)</label>
                  <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${o(t.orderNotes)}" maxlength="300" />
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
    `:"",f=F(),a=f.reduce((c,s)=>{let i=s.summary;return i&&i.status==="Active"?c+(Number(i.grandTotal)||0):c},0),u=t.trackerOpen?`
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Live Table Orders &bull; ${o(e.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${f.length===0?`<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this table yet.</div>`:`
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:14px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.8rem; color:#9a3412; font-weight:800;">Running Table Total</div>
                  <div style="font-size:0.74rem; color:#78716c;">Settle final bill at checkout</div>
                </div>
                <div style="font-size:1.2rem; font-weight:800; color:#9a3412; font-variant-numeric:tabular-nums;">&#8377;${a.toFixed(2)}</div>
              </div>
              ${f.map(c=>{let s=c.summary;if(!s)return"";let i=s.status==="Completed",m=String(s.kitchenStatus||"Pending"),S=i?5:{Pending:0,"In Progress":1,Preparing:1,Ready:2,Complete:2,Dispatched:3,Served:4,Delivered:4}[m]??0,_=i||S>=2,Q=s.customerName?String(s.customerName):`${e.tableName} Guest`;return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                      <div>
                        <strong>Token #${Number(s.tokenNumber||0)}</strong>
                        ${s.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${o(s.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${_?"ready":""}">
                        ${i?"Final Bill Settled":`Kitchen: ${o(m)}`}
                      </span>
                    </div>
                    <div class="qr-progress-track">
                      <div class="qr-step ${S>=1?"done":""}">Preparing</div>
                      <div class="qr-step ${S>=2?"done":""}">Complete</div>
                      <div class="qr-step ${S>=3?"done":""}">Dispatched</div>
                      <div class="qr-step ${S>=4?"complete":""}">${i?"Billed":"Delivered"}</div>
                    </div>
                    <div style="font-size:0.79rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${o(Q)}</strong> &bull; ${o(s.time||"")}
                    </div>
                    ${(s.items||[]).map(P=>{let U=i?"Settled":P.kitchenStatus||m||"Pending",ut=String(U).toLowerCase().replace(/\s+/g,"-");return`
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.84rem; padding:4px 0;">
                          <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; min-width:0;">
                            <span>${o(P.productName)} &times; ${Number(P.quantity)}</span>
                            <span class="qr-dish-status-pill qr-st-${o(ut)}">${o(U)}</span>
                          </span>
                          <strong style="font-variant-numeric:tabular-nums; flex-shrink:0;">&#8377;${(Number(P.price||0)*Number(P.quantity||1)).toFixed(0)}</strong>
                        </div>
                      `}).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${o(s.paymentStatus||"Pending")})</span>
                      <span style="font-variant-numeric:tabular-nums;">&#8377;${Number(s.grandTotal||0).toFixed(2)}</span>
                    </div>
                  </div>
                `}).join("")}
              ${f.some(c=>c&&c.summary&&c.summary.status==="Active")?'<button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Order More Dishes</button>':'<button type="button" class="qr-primary-btn" id="btnQrStartFreshSession">Start New Table Order</button>'}
            `}
        </div>
      </div>
    `:"",g=t.catIndexOpen?`
      <div class="qr-sheet-backdrop open" id="qrCatIndexBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-handle"></div>
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Jump to Category</div>
            <button type="button" class="qr-close-btn" data-qr-close-index="1">&times;</button>
          </div>
          <div class="qr-index-grid">
            ${t.orderedCats.map(c=>{let s=t.categoryCounts.get(c)||0;return s?`
                <button type="button" class="qr-index-btn" data-qr-jump-cat="${o(c)}">
                  <span>${o(c)}</span>
                  <span class="qr-cat-pill-count">${s}</span>
                </button>
              `:""}).join("")}
          </div>
        </div>
      </div>
    `:"";r.innerHTML=`${d}${p}${u}${g}`}function z(){let r=document.getElementById("qrToastSlot");r&&(r.innerHTML=t.toastMsg?`<div class="qr-toast">${o(t.toastMsg)}</div>`:"")}function T(){if(t.loading){v.innerHTML=`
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
            ${o(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}ot(),E(),A(),dt(),I(),G(),b(),z()}v.addEventListener("change",r=>{r.target&&r.target.classList&&r.target.classList.contains("qr-mod-checkbox")&&lt()}),v.addEventListener("click",r=>{let e=r.target;if(!e||!e.closest)return;if(e.closest("#btnQrClearSearch")){t.search="";let s=document.getElementById("qrSearchInput");s&&(s.value="",s.focus());let i=document.getElementById("btnQrClearSearch");i&&(i.style.display="none"),I();return}if(e.closest("#btnQrResetFilters")){t.search="",t.category="All",t.popularOnly=!1,t.vegOnly=!1;let s=document.getElementById("qrSearchInput");s&&(s.value="");let i=document.getElementById("btnQrClearSearch");i&&(i.style.display="none");let m=document.getElementById("btnQrVegToggle");m&&m.classList.remove("active"),B(),I();return}if(e.closest("#btnQrPopularFilter")){t.popularOnly=!t.popularOnly,t.category="All",B(),I();return}let n=e.closest("[data-qr-cat]");if(n){t.popularOnly=!1,t.category=n.getAttribute("data-qr-cat")||"All",B(),I();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly;let s=document.getElementById("btnQrVegToggle");s&&s.classList.toggle("active",t.vegOnly),I();return}let d=e.closest("[data-qr-add]");if(d){R(d.getAttribute("data-qr-add"));return}let l=e.closest("[data-qr-inc]");if(l){R(l.getAttribute("data-qr-inc"));return}let p=e.closest("[data-qr-dec]");if(p){at(p.getAttribute("data-qr-dec"));return}let f=e.closest("[data-qr-customize]");if(f&&t.menu){let s=f.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(i=>String(i.id)===String(s))||null,b();return}let a=e.closest("[data-qr-note-preset]");if(a){let s=document.getElementById("qrModInstructions"),i=a.getAttribute("data-qr-note-preset")||"";if(s&&i){let m=s.value.trim();m.toLowerCase().includes(i.toLowerCase())||(s.value=m?`${m}, ${i}`:i)}return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,b();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){let s=t.customizeProduct,i=[],m=0;v.querySelectorAll(".qr-mod-checkbox:checked").forEach(S=>{i.push(S.value),m+=Number(S.getAttribute("data-mod-price")||0)});let h=(document.getElementById("qrModInstructions")?.value||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:s.id,productName:s.name,unitPrice:(Number(s.price)||0)+m,quantity:1,modifiers:i,instructions:h,image:M(s.image)}),t.pendingIdemKey=null,t.customizeProduct=null,C(s.id),b(),x(`Added ${s.name}`);return}if(e.closest("#btnOpenCatIndex")){t.catIndexOpen=!0,b();return}if(e.closest("[data-qr-close-index]")||e.id==="qrCatIndexBackdrop"){t.catIndexOpen=!1,b();return}let u=e.closest("[data-qr-jump-cat]");if(u){let s=u.getAttribute("data-qr-jump-cat")||"All";t.catIndexOpen=!1,t.popularOnly=!1,t.search="";let i=document.getElementById("qrSearchInput");i&&(i.value="");let m=document.getElementById("btnQrClearSearch");m&&(m.style.display="none"),t.category="All",B(),I(),b();let h=document.getElementById(`qr-sec-${W(s)}`);if(h){let S=h.getBoundingClientRect().top+window.scrollY-110;window.scrollTo({top:Math.max(0,S),behavior:"smooth"})}return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",b();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){let s=document.getElementById("qrGuestNameInput"),i=document.getElementById("qrGuestPhoneInput"),m=document.getElementById("qrOrderNotesInput");s&&(t.guestName=s.value),i&&(t.guestPhone=i.value),m&&(t.orderNotes=m.value),t.cartOpen=!1,b();return}let g=e.closest("[data-cart-inc]");if(g){let s=Number(g.getAttribute("data-cart-inc"));if(t.cart[s]){let i=t.cart[s].productId;t.cart[s].quantity=Math.min(50,t.cart[s].quantity+1),t.pendingIdemKey=null,C(i),b()}return}let c=e.closest("[data-cart-dec]");if(c){let s=Number(c.getAttribute("data-cart-dec"));if(t.cart[s]){let i=t.cart[s].productId;t.cart[s].quantity>1?t.cart[s].quantity-=1:t.cart.splice(s,1),t.pendingIdemKey=null,C(i),b()}return}if(e.closest("#btnSubmitQrOrder")){it();return}if(e.closest("#btnOpenOrderTracker")||e.closest("#btnOpenActiveSessionBar")||e.closest("[data-qr-open-ordered]")){t.trackerOpen=!0,N({isInitialBoot:!1}),b();return}if(e.closest("#btnQrStartFreshSession")){t.trackedOrders=[],t.tableActiveOrders=[],t.sessionSettled=!1,t.trackerOpen=!1,j(),E(),A(),b();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,b())});function J(r){t.menu=r,t.tableActiveOrders=Array.isArray(r&&r.activeTableOrders)?r.activeTableOrders:[];let e=new Map;for(let n of r.products||[]){let d=String(n.category||"Special").trim();e.set(d,(e.get(d)||0)+1)}t.categoryCounts=e,t.orderedCats=Y(Array.from(e.keys())),t.loading=!1,t.error=""}async function ct(){if(!y){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",T();return}let r=`cw_qr_menu_v1_${y.slice(0,16)}`,e=!1,n="";try{let d=sessionStorage.getItem(r);if(d){let l=JSON.parse(d);l&&l.data&&l.data.valid&&Date.now()-Number(l.ts||0)<18e4&&(J(l.data),n=`${l.data.tableName}:${(l.data.products||[]).length}:${(l.data.modifiers||[]).length}:0`,e=!0,T())}}catch{}e||T();try{let d=!1,l={};if(!q&&window.__cwQrMenuToken===y&&window.__cwQrMenuPromise){let a=await window.__cwQrMenuPromise;window.__cwQrMenuPromise=null,a&&(d=!!a.ok,l=a.data||{})}if(!d&&(!l||!l.error)){let a=await fetch(`${q}/api/public/qr/menu?t=${encodeURIComponent(y)}`);d=a.ok,l=await a.json().catch(()=>({}))}if(!d||!l.valid){try{sessionStorage.removeItem(r)}catch{}throw new Error(l&&l.error||"Invalid or expired table QR code.")}try{let{activeTableOrders:a,...u}=l;sessionStorage.setItem(r,JSON.stringify({ts:Date.now(),data:u}))}catch{}let p=JSON.stringify((l.activeTableOrders||[]).map(a=>`${a.id}:${a.status}:${a.kitchenStatus}:${a.grandTotal}:${(a.items||[]).map(u=>u.kitchenStatus||"").join(",")}`)),f=`${l.tableName}:${(l.products||[]).length}:${(l.modifiers||[]).length}:${p}`;J(l),(!e||f!==n)&&T(),await N({isInitialBoot:!0}),t.pollTimer||(t.pollTimer=setInterval(()=>{document.visibilityState!=="hidden"&&N({isInitialBoot:!1})},5e3),document.addEventListener("visibilitychange",()=>{document.visibilityState==="visible"&&N({isInitialBoot:!1})}),window.addEventListener("focus",()=>N({isInitialBoot:!1})))}catch(d){(!e||d)&&(t.menu=null,t.loading=!1,t.error=d&&d.message||"Could not load table menu.",T())}}ct()}function gt(){if(typeof document>"u"||document.getElementById("cwQrFontCss"))return;let v=document.createElement("link");v.id="cwQrFontCss",v.rel="stylesheet",v.href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",document.head.appendChild(v)}function tt(){Z(),setTimeout(gt,50)}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",tt):tt());})();
