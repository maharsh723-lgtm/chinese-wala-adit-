const QR_HEAD_PREFETCH_SCRIPT = `(function(){try{var p=new URLSearchParams(window.location.search||'');var t=(p.get('t')||p.get('token')||'').trim();if(!t)return;window.__cwQrMenuToken=t;window.__cwQrMenuPromise=fetch('/api/public/qr/menu?t='+encodeURIComponent(t),{credentials:'same-origin',priority:'high'}).then(function(r){return r.json().catch(function(){return{};}).then(function(d){return{ok:r.ok,status:r.status,data:d};});}).catch(function(){return null;});}catch(e){}})();`;

export const metadata = {
  title: 'Chinese Wala — Table QR Menu',
  description: 'Scan your table QR to browse the Chinese Wala menu and order directly to your table.',
};

export default function QrRootLayout({ children }) {
  return (
    <html lang="en" className="qr-menu-html">
      <head>
        <title>Chinese Wala — Table QR Menu</title>
        <base href="/" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <meta name="theme-color" content="#291811" />
        <link rel="icon" href="/chinese_wala_logo.svg" type="image/svg+xml" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
        <script dangerouslySetInnerHTML={{ __html: QR_HEAD_PREFETCH_SCRIPT }} />
      </head>
      <body className="qr-menu-body">
        {children}
      </body>
    </html>
  );
}
