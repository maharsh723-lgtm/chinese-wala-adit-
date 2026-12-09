import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const ROOT = path.resolve(process.cwd());
const PUBLIC_DIR = path.join(ROOT, 'public');
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'qrMenuEntry.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  sourcemap: false,
  legalComments: 'none',
  outfile: path.join(PUBLIC_DIR, 'qr-menu-app.js')
});

await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'qrMenu.css')],
  bundle: false,
  minify: true,
  sourcemap: false,
  outfile: path.join(PUBLIC_DIR, 'qr-menu-app.css')
});

const assetVer = Date.now().toString(36);
const shellHtml = `<!DOCTYPE html>
<html lang="en" class="qr-menu-html">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#291811">
  <title>Chinese Wala — Table QR Menu</title>
  <base href="/">
  <meta name="description" content="Scan your table QR to browse the Chinese Wala menu and send your order directly to the kitchen.">
  <link rel="icon" href="/chinese_wala_logo.svg" type="image/svg+xml">
  <link rel="preload" as="style" href="/qr-menu-app.css?v=${assetVer}">
  <link rel="stylesheet" href="/qr-menu-app.css?v=${assetVer}">
  <link rel="preload" as="script" href="/qr-menu-app.js?v=${assetVer}">
  <script>(function(){try{var p=new URLSearchParams(window.location.search||'');var t=(p.get('t')||p.get('token')||'').trim();if(!t)return;window.__cwQrMenuToken=t;window.__cwQrMenuPromise=fetch('/api/public/qr/menu?t='+encodeURIComponent(t),{credentials:'same-origin',priority:'high'}).then(function(r){return r.json().catch(function(){return{};}).then(function(d){return{ok:r.ok,status:r.status,data:d};});}).catch(function(){return null;});}catch(e){}})();</script>
</head>
<body class="qr-menu-body">
  <div id="qrMenuRoot" class="qr-app">
    <div class="qr-state-card">
      <img src="/chinese_wala_logo.svg" alt="Chinese Wala" width="108" height="44" style="width:108px;margin-bottom:14px;" />
      <div style="font-size:1.05rem;font-weight:800;">Opening your table menu...</div>
      <div style="font-size:0.85rem;color:#78716c;margin-top:6px;">Preparing fresh dishes and live table ordering</div>
    </div>
  </div>
  <script src="/qr-menu-app.js?v=${assetVer}" defer></script>
</body>
</html>
`;

fs.writeFileSync(path.join(PUBLIC_DIR, 'qr-menu-shell.html'), shellHtml, 'utf8');

const jsKb = (fs.statSync(path.join(PUBLIC_DIR, 'qr-menu-app.js')).size / 1024).toFixed(1);
const cssKb = (fs.statSync(path.join(PUBLIC_DIR, 'qr-menu-app.css')).size / 1024).toFixed(1);
console.log(`Built QR fast assets: qr-menu-app.js (${jsKb} KB), qr-menu-app.css (${cssKb} KB), qr-menu-shell.html (v=${assetVer})`);
