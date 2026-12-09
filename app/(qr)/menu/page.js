'use client';

import { useEffect } from 'react';
import '../../../src/qrMenu.css';
import { initQrMenuPage } from '../../../src/qrMenu';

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

  return (
    <div id="qrMenuRoot" className="qr-app">
      <div className="qr-state-card">
        <img src="/chinese_wala_logo.svg" alt="Chinese Wala" width="108" height="44" style={{ width: '108px', marginBottom: '14px' }} />
        <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>Opening your table menu...</div>
        <div style={{ fontSize: '0.85rem', color: 'var(--qr-muted)', marginTop: '6px' }}>Preparing fresh dishes and live table ordering</div>
      </div>
    </div>
  );
}
