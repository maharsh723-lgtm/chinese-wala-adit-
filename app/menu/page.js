'use client';

import { useEffect } from 'react';
import '../../src/qrMenu.css';
import { initQrMenuPage } from '../../src/qrMenu';

export default function QrMenuPage() {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.add('qr-menu-html');
      document.body.classList.add('qr-menu-body');
    }
    initQrMenuPage();
    return () => {
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('qr-menu-html');
        document.body.classList.remove('qr-menu-body');
      }
    };
  }, []);

  return <div id="qrMenuRoot" className="qr-app" />;
}
