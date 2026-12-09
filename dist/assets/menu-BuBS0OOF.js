import"./modulepreload-polyfill-B5Qt9EMX.js";function i(l){return String(l??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function w(l){const y=String(l||"").trim();return y&&(y.startsWith("/")||y.startsWith("data:image/"))?y:"/chinese_wala_logo.svg"}function F(){return typeof window>"u"?"":window.location.port&&["5173","5174","4173"].includes(window.location.port)?`${window.location.protocol}//${window.location.hostname}:3000`:""}function R(){return typeof crypto<"u"&&typeof crypto.randomUUID=="function"?crypto.randomUUID():`qrik-${Date.now()}-${Math.random().toString(36).slice(2,10)}`}function A(){if(typeof window>"u"||typeof document>"u")return;const l=document.getElementById("qrMenuRoot");if(!l||(document.documentElement.classList.add("qr-menu-html"),document.body.classList.add("qr-menu-body"),l.dataset.qrBound==="true"))return;l.dataset.qrBound="true";const y=F(),O=new URLSearchParams(window.location.search||""),v=(O.get("t")||O.get("token")||"").trim(),$=v?`cw_qr_orders_${v.slice(0,16)}`:"",S="cw_qr_guest_details",t={loading:!0,error:"",menu:null,search:"",vegOnly:!1,category:"All",cart:[],customizeProduct:null,cartOpen:!1,trackerOpen:!1,submitting:!1,submitError:"",guestName:"",guestPhone:"",orderNotes:"",pendingIdemKey:null,trackedOrders:[],pollTimer:null};try{const n=JSON.parse(localStorage.getItem(S)||"null");n&&typeof n=="object"&&(t.guestName=String(n.name||""),t.guestPhone=String(n.phone||""))}catch{}try{if($){const n=JSON.parse(sessionStorage.getItem($)||"[]");Array.isArray(n)&&(t.trackedOrders=n.filter(e=>e&&e.id&&e.orderViewToken))}}catch{}function P(){try{$&&sessionStorage.setItem($,JSON.stringify(t.trackedOrders.slice(-20)))}catch{}}function E(){try{localStorage.setItem(S,JSON.stringify({name:t.guestName.trim(),phone:t.guestPhone.trim()}))}catch{}}function B(n){return t.cart.findIndex(e=>e.productId===n&&(!e.modifiers||e.modifiers.length===0)&&!e.instructions)}function C(n){return t.cart.filter(e=>e.productId===n).reduce((e,s)=>e+s.quantity,0)}function T(){let n=0,e=0;for(const s of t.cart)n+=(Number(s.unitPrice)||0)*(Number(s.quantity)||0),e+=Number(s.quantity)||0;return{count:e,subtotal:Math.round(n*100)/100}}function z(n){if(!t.menu||!Array.isArray(t.menu.products))return;const e=t.menu.products.find(c=>String(c.id)===String(n));if(!e)return;const s=B(e.id);s>=0?t.cart[s].quantity=Math.min(50,t.cart[s].quantity+1):t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:e.id,productName:e.name,unitPrice:Number(e.price)||0,quantity:1,modifiers:[],instructions:"",image:w(e.image)}),t.pendingIdemKey=null,o()}function M(n){for(let e=t.cart.length-1;e>=0;e--)if(t.cart[e].productId===n){t.cart[e].quantity>1?t.cart[e].quantity-=1:t.cart.splice(e,1),t.pendingIdemKey=null,o();return}}async function k(){if(!v||t.trackedOrders.length===0)return;let n=!1;await Promise.all(t.trackedOrders.map(async e=>{try{const s=`${y}/api/public/qr/orders/${encodeURIComponent(e.id)}?t=${encodeURIComponent(v)}&ot=${encodeURIComponent(e.orderViewToken)}`,c=await fetch(s);if(c.ok){const u=await c.json();u&&u.order&&(e.summary=u.order,n=!0)}}catch{}})),n&&(P(),t.trackerOpen&&o())}async function K(){if(t.submitting||!t.menu||t.cart.length===0)return;const n=document.getElementById("qrGuestNameInput"),e=document.getElementById("qrGuestPhoneInput"),s=document.getElementById("qrOrderNotesInput");n&&(t.guestName=n.value),e&&(t.guestPhone=e.value),s&&(t.orderNotes=s.value);const c=String(t.guestName||"").trim(),u=String(t.guestPhone||"").replace(/\D/g,"");if(c.length<2){t.submitError="Please enter your name (at least 2 characters).",o();return}if(u.length<10){t.submitError="Please enter a valid 10-digit mobile number.",o();return}t.submitting=!0,t.submitError="",t.pendingIdemKey||(t.pendingIdemKey=R()),o();try{const b={token:v,customerName:c,customerPhone:t.guestPhone.trim(),notes:String(t.orderNotes||"").trim(),items:t.cart.map(p=>({productId:p.productId,quantity:p.quantity,modifiers:p.modifiers||[],instructions:p.instructions||""}))},h=await fetch(`${y}/api/public/qr/orders`,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":t.pendingIdemKey},body:JSON.stringify(b)}),m=await h.json().catch(()=>({}));if(!h.ok||!m.order)throw new Error(m&&m.error||"Failed to place order. Please try again.");E(),t.trackedOrders.unshift({id:m.order.id,orderViewToken:m.orderViewToken,summary:m.order}),P(),t.cart=[],t.orderNotes="",t.pendingIdemKey=null,t.cartOpen=!1,t.trackerOpen=!0}catch(b){t.submitError=b&&b.message||"Could not submit order."}finally{t.submitting=!1,o()}}function o(){if(t.loading){l.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 110px; margin-bottom: 14px;" />
          <div style="font-size: 1.05rem; font-weight: 800;">Loading your table menu...</div>
          <div style="font-size: 0.85rem; color: var(--qr-muted); margin-top: 6px;">Fetching fresh dishes and prices</div>
        </div>
      `;return}if(t.error||!t.menu){l.innerHTML=`
        <div class="qr-state-card">
          <img src="/chinese_wala_logo.svg" alt="Chinese Wala" style="width: 110px; margin-bottom: 14px;" />
          <div style="font-size: 1.1rem; font-weight: 800; color: #b91c1c;">QR Code Not Valid</div>
          <p style="font-size: 0.9rem; color: var(--qr-muted); margin: 8px 0 0;">
            ${i(t.error||"Please scan the QR sticker placed on your dining table.")}
          </p>
        </div>
      `;return}const n=t.menu,e=t.search.trim().toLowerCase(),s=(n.products||[]).filter(r=>!(t.category!=="All"&&r.category!==t.category||t.vegOnly&&!r.isVeg||e&&!`${r.name} ${r.category}`.toLowerCase().includes(e))),{count:c,subtotal:u}=T(),b=t.trackedOrders.length,h=(n.categories||["All"]).map(r=>`
      <button type="button" class="qr-cat-pill ${t.category===r?"active":""}" data-qr-cat="${i(r)}">
        ${i(r)}
      </button>
    `).join(""),m=s.length===0?'<div class="qr-state-card" style="grid-column: 1 / -1; margin: 16px 0;">No menu items match your filter.</div>':s.map(r=>{const a=C(r.id),g=Array.isArray(n.modifiers)&&n.modifiers.length>0;return`
            <div class="qr-dish-card">
              <img src="${i(w(r.image))}" alt="${i(r.name)}" class="qr-dish-img" loading="lazy" />
              <div class="qr-dish-info">
                <div class="qr-dish-title-row">
                  <span class="qr-veg-dot ${r.isVeg?"":"nonveg"}" title="${r.isVeg?"Veg":"Non-Veg"}"></span>
                  <div class="qr-dish-name">${i(r.name)}</div>
                </div>
                <div class="qr-dish-cat">${i(r.category||"Special")}</div>
                <div class="qr-dish-bottom">
                  <div class="qr-dish-price">₹${Number(r.price||0).toFixed(0)}</div>
                  <div style="display:flex; gap:6px; align-items:center;">
                    ${g?`<button type="button" class="qr-add-btn" style="background:#f5f5f4; border-color:#d6d3d1; color:#44403c; padding:6px 9px;" data-qr-customize="${i(r.id)}">+ Add-ons</button>`:""}
                    ${a>0?`<div class="qr-qty-box">
                           <button type="button" class="qr-qty-btn" data-qr-dec="${i(r.id)}">−</button>
                           <span class="qr-qty-val">${a}</span>
                           <button type="button" class="qr-qty-btn" data-qr-inc="${i(r.id)}">+</button>
                         </div>`:`<button type="button" class="qr-add-btn" data-qr-add="${i(r.id)}">+ Add</button>`}
                  </div>
                </div>
              </div>
            </div>
          `}).join(""),p=t.customizeProduct,x=p?`
      <div class="qr-sheet-backdrop open" id="qrCustomizeBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Customize ${i(p.name)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-mod="1">&times;</button>
          </div>
          <div style="font-size:0.84rem; color:var(--qr-muted); margin-bottom:10px;">Base price: ₹${Number(p.price||0).toFixed(2)}</div>
          <div style="margin-bottom:12px;">
            ${(n.modifiers||[]).map(r=>`
              <label class="qr-mod-chip">
                <span><input type="checkbox" class="qr-mod-checkbox" value="${i(r.name)}" data-mod-price="${Number(r.price||0)}" style="margin-right:8px;" /> ${i(r.name)}</span>
                <strong>+₹${Number(r.price||0).toFixed(0)}</strong>
              </label>
            `).join("")}
          </div>
          <div class="qr-field">
            <label for="qrModInstructions">Cooking instructions (optional)</label>
            <input type="text" id="qrModInstructions" placeholder="e.g., Extra spicy, no onion..." maxlength="200" />
          </div>
          <button type="button" class="qr-primary-btn" id="btnQrAddCustomized">Add to Order</button>
        </div>
      </div>
    `:"",d=t.cartOpen?`
      <div class="qr-sheet-backdrop open" id="qrCartBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">Your Order &bull; ${i(n.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-cart="1">&times;</button>
          </div>
          ${t.cart.length===0?'<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">Your cart is empty.</div>':`
              <div style="margin-bottom:14px;">
                ${t.cart.map((r,a)=>`
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:9px 0; border-bottom:1px solid var(--qr-border);">
                    <div style="flex:1; min-width:0;">
                      <div style="font-weight:700; font-size:0.9rem;">${i(r.productName)}</div>
                      ${r.modifiers&&r.modifiers.length?`<div style="font-size:0.74rem; color:var(--qr-accent-dark);">+ ${i(r.modifiers.join(", "))}</div>`:""}
                      ${r.instructions?`<div style="font-size:0.74rem; color:var(--qr-muted);">Note: ${i(r.instructions)}</div>`:""}
                      <div style="font-size:0.78rem; color:var(--qr-muted);">₹${Number(r.unitPrice).toFixed(0)} each</div>
                    </div>
                    <div class="qr-qty-box">
                      <button type="button" class="qr-qty-btn" data-cart-dec="${a}">−</button>
                      <span class="qr-qty-val">${r.quantity}</span>
                      <button type="button" class="qr-qty-btn" data-cart-inc="${a}">+</button>
                    </div>
                    <div style="font-weight:800; min-width:58px; text-align:right;">₹${(r.unitPrice*r.quantity).toFixed(0)}</div>
                  </div>
                `).join("")}
              </div>

              <div style="background:#f0fdf4; border:1px solid #bbf7d0; color:#166534; border-radius:10px; padding:10px 12px; font-size:0.8rem; font-weight:700; margin-bottom:14px;">
                No online payment needed right now. Your order goes straight to the kitchen and will be added to your Final Bill on <strong>${i(n.tableName)}</strong>.
              </div>

              ${t.submitError?`<div class="qr-error-box">${i(t.submitError)}</div>`:""}

              <div class="qr-field">
                <label for="qrGuestNameInput">Your Name *</label>
                <input type="text" id="qrGuestNameInput" placeholder="Enter your full name" value="${i(t.guestName)}" maxlength="80" required />
              </div>
              <div class="qr-field">
                <label for="qrGuestPhoneInput">Mobile Number *</label>
                <input type="tel" id="qrGuestPhoneInput" placeholder="10-digit mobile number" value="${i(t.guestPhone)}" maxlength="15" required />
              </div>
              <div class="qr-field">
                <label for="qrOrderNotesInput">Order Note (Optional)</label>
                <input type="text" id="qrOrderNotesInput" placeholder="e.g., Serve starters first" value="${i(t.orderNotes)}" maxlength="300" />
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:1rem; font-weight:800; margin:12px 0;">
                <span>Order Total (Added to Final Bill)</span>
                <span>₹${u.toFixed(2)}</span>
              </div>

              <button type="button" class="qr-primary-btn" id="btnSubmitQrOrder" ${t.submitting?"disabled":""}>
                ${t.submitting?"Sending Order to Kitchen...":`Send Order to Kitchen • ₹${u.toFixed(0)}`}
              </button>
            `}
        </div>
      </div>
    `:"",f=t.trackedOrders.reduce((r,a)=>{const g=a.summary;return g&&g.status==="Active"?r+(Number(g.grandTotal)||0):r},0),q=t.trackerOpen?`
      <div class="qr-sheet-backdrop open" id="qrTrackerBackdrop">
        <div class="qr-sheet">
          <div class="qr-sheet-header">
            <div class="qr-sheet-title">My Orders &bull; ${i(n.tableName)}</div>
            <button type="button" class="qr-close-btn" data-qr-close-tracker="1">&times;</button>
          </div>
          ${t.trackedOrders.length===0?`<div style="text-align:center; padding:24px 0; color:var(--qr-muted);">You haven't placed an order from this phone yet.</div>`:`
              <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:12px; padding:12px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:0.78rem; color:#9a3412; font-weight:700;">Active Running Table Bill</div>
                  <div style="font-size:0.75rem; color:#78716c;">Pay final bill when you finish dining</div>
                </div>
                <div style="font-size:1.15rem; font-weight:800; color:#9a3412;">₹${f.toFixed(2)}</div>
              </div>
              ${t.trackedOrders.map(r=>{const a=r.summary;if(!a)return"";const g=["Ready","Served"].includes(a.kitchenStatus)||a.status==="Completed";return`
                  <div class="qr-order-status-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
                      <div>
                        <strong>Token #${Number(a.tokenNumber||0)}</strong>
                        ${a.kotNumber?`<span style="font-size:0.78rem; color:var(--qr-muted);"> &bull; ${i(a.kotNumber)}</span>`:""}
                      </div>
                      <span class="qr-status-pill ${g?"ready":""}">
                        ${a.status==="Completed"?"Final Bill Settled":`Kitchen: ${i(a.kitchenStatus||"Pending")}`}
                      </span>
                    </div>
                    <div style="font-size:0.8rem; color:var(--qr-muted); margin-bottom:8px;">
                      Guest: <strong>${i(a.customerName)}</strong> &bull; ${i(a.time||"")}
                    </div>
                    ${(a.items||[]).map(N=>`
                      <div style="display:flex; justify-content:space-between; font-size:0.84rem; padding:3px 0;">
                        <span>${i(N.productName)} &times; ${Number(N.quantity)}</span>
                        <strong>₹${(Number(N.price||0)*Number(N.quantity||1)).toFixed(0)}</strong>
                      </div>
                    `).join("")}
                    <div style="border-top:1px dashed var(--qr-border); margin-top:8px; padding-top:8px; display:flex; justify-content:space-between; font-weight:800; font-size:0.9rem;">
                      <span>Round Total (${i(a.paymentStatus||"Pending")})</span>
                      <span>₹${Number(a.grandTotal||0).toFixed(2)}</span>
                    </div>
                  </div>
                `}).join("")}
              <button type="button" class="qr-primary-btn" data-qr-close-tracker="1">+ Add More Items</button>
            `}
        </div>
      </div>
    `:"";l.innerHTML=`
      <header class="qr-header">
        <div class="qr-header-top">
          <div class="qr-brand">
            <img src="/chinese_wala_logo.svg" alt="Chinese Wala" />
            <div>
              <div class="qr-brand-title">${i(n.restaurantName||"Chinese Wala")}</div>
              <div class="qr-brand-sub">${i(n.store)} &bull; Self-Order Menu</div>
            </div>
          </div>
          <div class="qr-header-actions">
            <span class="qr-table-pill">${i(n.tableName)}</span>
            ${b>0?`<button type="button" class="qr-track-btn" id="btnOpenOrderTracker">Orders (${b})</button>`:""}
          </div>
        </div>
        <div class="qr-postbill-note">
          <span>Ordering for <strong>${i(n.tableName)}</strong></span>
          <span>No payment now &bull; Pay Final Bill later</span>
        </div>
      </header>

      <section class="qr-controls">
        <div class="qr-search-row">
          <input type="search" id="qrSearchInput" class="qr-search-input" placeholder="Search noodles, momos, manchurian..." value="${i(t.search)}" />
          <button type="button" id="btnQrVegToggle" class="qr-veg-toggle ${t.vegOnly?"active":""}">
            <span class="qr-veg-dot"></span> Veg Only
          </button>
        </div>
        <div class="qr-cat-strip">${h}</div>
      </section>

      <main class="qr-menu-list">${m}</main>

      ${c>0?`
        <div class="qr-bottom-bar">
          <button type="button" class="qr-bottom-btn" id="btnOpenCartSheet">
            <span>${c} Item${c>1?"s":""} &bull; ₹${u.toFixed(0)}</span>
            <span>Review &amp; Place Order &rarr;</span>
          </button>
        </div>
      `:""}

      ${x}
      ${d}
      ${q}
    `;const I=document.getElementById("qrSearchInput");I&&I.addEventListener("input",r=>{t.search=r.target.value;const a=r.target.selectionStart;o();const g=document.getElementById("qrSearchInput");g&&(g.focus(),typeof a=="number"&&g.setSelectionRange(a,a))})}l.addEventListener("click",n=>{var x;const e=n.target;if(!e||!e.closest)return;const s=e.closest("[data-qr-cat]");if(s){t.category=s.getAttribute("data-qr-cat")||"All",o();return}if(e.closest("#btnQrVegToggle")){t.vegOnly=!t.vegOnly,o();return}const c=e.closest("[data-qr-add]");if(c){z(c.getAttribute("data-qr-add"));return}const u=e.closest("[data-qr-inc]");if(u){z(u.getAttribute("data-qr-inc"));return}const b=e.closest("[data-qr-dec]");if(b){M(b.getAttribute("data-qr-dec"));return}const h=e.closest("[data-qr-customize]");if(h&&t.menu){const d=h.getAttribute("data-qr-customize");t.customizeProduct=(t.menu.products||[]).find(f=>String(f.id)===String(d))||null,o();return}if(e.closest("[data-qr-close-mod]")||e.id==="qrCustomizeBackdrop"){t.customizeProduct=null,o();return}if(e.closest("#btnQrAddCustomized")&&t.customizeProduct){const d=t.customizeProduct,f=[];let q=0;l.querySelectorAll(".qr-mod-checkbox:checked").forEach(r=>{f.push(r.value),q+=Number(r.getAttribute("data-mod-price")||0)});const I=(((x=document.getElementById("qrModInstructions"))==null?void 0:x.value)||"").trim();t.cart.push({cartKey:`ck-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,productId:d.id,productName:d.name,unitPrice:(Number(d.price)||0)+q,quantity:1,modifiers:f,instructions:I,image:w(d.image)}),t.pendingIdemKey=null,t.customizeProduct=null,o();return}if(e.closest("#btnOpenCartSheet")){t.cartOpen=!0,t.submitError="",o();return}if(e.closest("[data-qr-close-cart]")||e.id==="qrCartBackdrop"){const d=document.getElementById("qrGuestNameInput"),f=document.getElementById("qrGuestPhoneInput"),q=document.getElementById("qrOrderNotesInput");d&&(t.guestName=d.value),f&&(t.guestPhone=f.value),q&&(t.orderNotes=q.value),t.cartOpen=!1,o();return}const m=e.closest("[data-cart-inc]");if(m){const d=Number(m.getAttribute("data-cart-inc"));t.cart[d]&&(t.cart[d].quantity=Math.min(50,t.cart[d].quantity+1),t.pendingIdemKey=null,o());return}const p=e.closest("[data-cart-dec]");if(p){const d=Number(p.getAttribute("data-cart-dec"));t.cart[d]&&(t.cart[d].quantity>1?t.cart[d].quantity-=1:t.cart.splice(d,1),t.pendingIdemKey=null,o());return}if(e.closest("#btnSubmitQrOrder")){K();return}if(e.closest("#btnOpenOrderTracker")){t.trackerOpen=!0,k(),o();return}(e.closest("[data-qr-close-tracker]")||e.id==="qrTrackerBackdrop")&&(t.trackerOpen=!1,o())});async function j(){if(o(),!v){t.loading=!1,t.error="Missing table QR code. Please scan the QR sticker on your table.",o();return}try{const n=await fetch(`${y}/api/public/qr/menu?t=${encodeURIComponent(v)}`),e=await n.json().catch(()=>({}));if(!n.ok||!e.valid)throw new Error(e&&e.error||"Invalid or expired table QR code.");t.menu=e,t.loading=!1,o(),await k(),t.pollTimer||(t.pollTimer=setInterval(k,1e4))}catch(n){t.loading=!1,t.error=n&&n.message||"Could not load table menu.",o()}}j()}typeof document<"u"&&(document.readyState==="loading"?document.addEventListener("DOMContentLoaded",A):A());
