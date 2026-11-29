const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, 'index.html');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');

// Extract content inside <body>...</body>
const bodyMatch = htmlContent.match(/<body>([\s\S]*?)<\/body>/i);
if (!bodyMatch) {
  console.error('Failed to extract <body> from index.html');
  process.exit(1);
}

// Strip direct <script type="module" src="./src/..."></script> tags; app/page.js imports them via Promise.all
const bodyInnerHtml = bodyMatch[1]
  .replace(/<script\s+type="module"\s+src="\.\/src\/[^"]+"><\/script>\s*/gi, '')
  .trim();

const pageJsContent = `'use client';

import { useEffect } from 'react';

const BODY_HTML = ${JSON.stringify(bodyInnerHtml)};

export default function Home() {
  useEffect(() => {
    if (typeof window !== 'undefined') {
      Promise.all([
        import('../src/app.js'),
        import('../src/accounting.js'),
        import('../src/sales.js'),
        import('../src/gst.js'),
        import('../src/reportsPortal.js'),
        import('../src/itemSalesAnalytics.js'),
        import('../src/guestIntelligence.js'),
        import('../src/system.js'),
        import('../src/plDashboard.js'),
        import('../src/procurement.js')
      ]).then(() => {
        if (window.initApp) {
          window.initApp();
        }
      }).catch(err => {
        console.warn('Client script initialization:', err);
      });
    }
  }, []);

  return (
    <div dangerouslySetInnerHTML={{ __html: BODY_HTML }} />
  );
}
`;

const targetPath = path.join(__dirname, 'app', 'page.js');
fs.mkdirSync(path.dirname(targetPath), { recursive: true });
fs.writeFileSync(targetPath, pageJsContent, 'utf8');

console.log('Successfully generated app/page.js from index.html!');
