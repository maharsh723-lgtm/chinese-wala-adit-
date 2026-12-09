import { initQrMenuPage } from './qrMenu.js';

function loadAsyncBrandFont() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('cwQrFontCss')) return;
  const link = document.createElement('link');
  link.id = 'cwQrFontCss';
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
  document.head.appendChild(link);
}

function bootClient() {
  initQrMenuPage();
  setTimeout(loadAsyncBrandFont, 50);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootClient);
  } else {
    bootClient();
  }
}
