import '../style.css';

export const metadata = {
  description: 'Chinese Wala ADIT Campus - Enterprise restaurant chain, QSR and franchise operations management.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <title>Chinese Wala - ADIT Campus QSR & POS Platform</title>
        <base href="/" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ag-grid-community/styles/ag-grid.css" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/ag-grid-community/styles/ag-theme-alpine.css" />
        <script src="https://cdn.jsdelivr.net/npm/chart.js" defer></script>
        <script src="https://unpkg.com/lucide@latest" defer></script>
        <script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js" defer></script>
        <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js" defer></script>
        <script src="https://cdn.jsdelivr.net/npm/ag-grid-community/dist/ag-grid-community.min.js" defer></script>
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
