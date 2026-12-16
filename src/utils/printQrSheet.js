/**
 * Prints a grid of already-rendered QR SVG cards inside an isolated white-background
 * iframe so dark dashboard chrome (sidebar/header/backdrops) never appears on paper or PDF.
 */
export function printQrContainerViaIframe(containerEl, { title = 'ملصقات رموز QR — مِصداق', subtitle = '' } = {}) {
  if (!containerEl || typeof document === 'undefined') {
    throw new Error('لم يتم العثور على عناصر QR للطباعة.');
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    throw new Error('تعذر تجهيز نافذة الطباعة في المتصفح.');
  }

  const escapeHtml = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  doc.open();
  doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16mm 12mm;
      font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
      background: #ffffff;
      color: #0f172a;
    }
    .print-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0d9488;
      padding-bottom: 8px;
      margin-bottom: 14px;
    }
    .print-head h1 { margin: 0; font-size: 16px; color: #0f172a; }
    .print-head p { margin: 2px 0 0; font-size: 12px; color: #475569; }
    .qr-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .qr-tile, .ws-qr-tile {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 10px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      background: #ffffff;
      color: #0f172a;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .qr-tile svg, .ws-qr-tile svg {
      display: block;
      max-width: 100%;
      height: auto;
    }
    .qr-code-text {
      font-family: monospace;
      font-size: 10px;
      color: #334155;
      word-break: break-all;
      direction: ltr;
    }
    @media print {
      body { padding: 8mm; }
    }
  </style>
</head>
<body>
  <div class="print-head">
    <div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <p>منصة مِصداق — MISDAQ</p>
  </div>
  <div class="qr-grid">
    ${containerEl.innerHTML}
  </div>
</body>
</html>`);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 150);
}

export function downloadSvgNodeAsFile(containerEl, filename = 'misdaq-qr.svg') {
  const svg = containerEl?.querySelector('svg');
  if (!svg) return false;
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svg);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + source], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}
