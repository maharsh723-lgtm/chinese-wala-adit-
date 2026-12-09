import { initQrMenuPage } from './qrMenu.js';

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initQrMenuPage);
  } else {
    initQrMenuPage();
  }
}
