export interface DirectPrintMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DirectPrintOptions {
  title: string;
  container?: HTMLElement | null;
  paperSize: 'A4' | 'F4';
  marginsMm?: DirectPrintMargins;
  onStarted?: () => void;
  onBlocked?: () => void;
}

const PRINT_IFRAME_ID = 'raporsas-direct-print-frame';

function collectHeadStylesHtml(): string {
  const parts: string[] = [];
  const baseHref = document.baseURI || window.location.href;
  parts.push(`<base href="${baseHref.replace(/"/g, '&quot;')}">`);

  const nodes = document.querySelectorAll('link[rel="stylesheet"], style');
  nodes.forEach((node) => {
    if (node.tagName === 'LINK') {
      const link = node as HTMLLinkElement;
      if (link.href) {
        parts.push(`<link rel="stylesheet" href="${link.href.replace(/"/g, '&quot;')}">`);
      }
      return;
    }

    const styleEl = node as HTMLStyleElement;
    // Skip duplicate print-only overrides that conflict with explicit iframe @page below
    if (styleEl.dataset.directPrintSkip === 'true') {
      return;
    }

    try {
      const rules = styleEl.sheet?.cssRules;
      if (rules && rules.length > 0) {
        const cssText = Array.from(rules)
          .map((r) => r.cssText)
          .join('\n');
        parts.push(`<style>${cssText}</style>`);
        return;
      }
    } catch {
      // Fallback to textContent if stylesheet rules are inaccessible
    }

    if (styleEl.textContent) {
      parts.push(`<style>${styleEl.textContent}</style>`);
    }
  });

  return parts.join('\n');
}

function tryPrintViaHiddenIframe(options: DirectPrintOptions): void {
  const { title, container, paperSize, marginsMm, onStarted, onBlocked } = options;

  if (!container) {
    onBlocked?.();
    return;
  }

  const existing = document.getElementById(PRINT_IFRAME_ID);
  if (existing) {
    existing.remove();
  }

  const iframe = document.createElement('iframe');
  iframe.id = PRINT_IFRAME_ID;
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const iframeWin = iframe.contentWindow;
  const iframeDoc = iframe.contentDocument || iframeWin?.document;
  if (!iframeWin || !iframeDoc) {
    iframe.remove();
    onBlocked?.();
    return;
  }

  const paperWidth = paperSize === 'F4' ? '215mm' : '210mm';
  const paperHeight = paperSize === 'F4' ? '330mm' : '297mm';
  const marginCss = marginsMm
    ? `
      padding-top: ${marginsMm.top}mm !important;
      padding-right: ${marginsMm.right}mm !important;
      padding-bottom: ${marginsMm.bottom}mm !important;
      padding-left: ${marginsMm.left}mm !important;
    `
    : '';

  const stylesHtml = collectHeadStylesHtml();
  const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  ${stylesHtml}
  <style>
    @page {
      size: ${paperWidth} ${paperHeight};
      margin: 0;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      -webkit-text-size-adjust: 100%;
      text-size-adjust: 100%;
    }
    .print-only-container {
      display: block !important;
      padding: 0 !important;
      margin: 0 !important;
      background: #ffffff !important;
      overflow: visible !important;
    }
    .report-sheet {
      width: ${paperWidth} !important;
      min-height: ${paperHeight} !important;
      margin: 0 !important;
      box-shadow: none !important;
      border: none !important;
      background: #ffffff !important;
      color: #000000 !important;
      box-sizing: border-box !important;
      page-break-after: always;
      break-after: page;
      ${marginCss}
    }
    .report-sheet * {
      color: #000000 !important;
      border-color: #000000 !important;
      box-shadow: none !important;
    }
    .report-sheet:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .report-student-bundle:not(:last-child) > .report-sheet:last-child {
      page-break-after: always;
      break-after: page;
    }
    .report-sheet tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .no-print {
      display: none !important;
    }
  </style>
</head>
<body>
  ${container.outerHTML}
</body>
</html>`;

  let printInvoked = false;
  let beforePrintFired = false;
  let settled = false;

  const removeFrameLater = (delayMs: number) => {
    window.setTimeout(() => {
      iframe.remove();
    }, delayMs);
  };

  const triggerIframePrint = () => {
    if (printInvoked) return;
    printInvoked = true;

    const onBefore = () => {
      beforePrintFired = true;
      if (!settled) {
        settled = true;
        onStarted?.();
      }
    };
    const onAfter = () => {
      iframeWin.removeEventListener('beforeprint', onBefore);
      iframeWin.removeEventListener('afterprint', onAfter);
      removeFrameLater(300);
    };

    iframeWin.addEventListener('beforeprint', onBefore);
    iframeWin.addEventListener('afterprint', onAfter);

    try {
      iframeWin.focus();
      iframeWin.print();
    } catch {
      onAfter();
      if (!settled) {
        settled = true;
        onBlocked?.();
      }
      return;
    }

    window.setTimeout(() => {
      if (!beforePrintFired && !settled) {
        settled = true;
        iframeWin.removeEventListener('beforeprint', onBefore);
        iframeWin.removeEventListener('afterprint', onAfter);
        removeFrameLater(100);
        onBlocked?.();
      }
    }, 900);

    // Failsafe cleanup if afterprint never fires
    removeFrameLater(60000);
  };

  iframe.onload = () => {
    window.setTimeout(triggerIframePrint, 80);
  };

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  // Fallback in case onload doesn't fire after synchronous doc.write in some browsers
  window.setTimeout(() => {
    if (!printInvoked) {
      triggerIframePrint();
    }
  }, 450);
}

/**
 * Triggers the browser's native print dialog directly without generating or saving a PDF file.
 * Calls window.print() synchronously inside the user gesture first for maximum compatibility,
 * then falls back to printing via a clean hidden same-origin iframe if window.print() is blocked.
 */
export function printReportDirectly(options: DirectPrintOptions): void {
  const { title, onStarted } = options;
  const prevTitle = document.title;
  document.title = title;

  let beforePrintFired = false;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.title = prevTitle;
    window.removeEventListener('beforeprint', handleBeforePrint);
    window.removeEventListener('afterprint', handleAfterPrint);
  };

  const handleBeforePrint = () => {
    beforePrintFired = true;
    onStarted?.();
  };

  const handleAfterPrint = () => {
    cleanup();
  };

  window.addEventListener('beforeprint', handleBeforePrint);
  window.addEventListener('afterprint', handleAfterPrint);

  try {
    window.print();
  } catch {
    cleanup();
    tryPrintViaHiddenIframe(options);
    return;
  }

  // Wait long enough for large multi-student print previews before trying iframe fallback
  window.setTimeout(() => {
    if (!beforePrintFired) {
      cleanup();
      tryPrintViaHiddenIframe(options);
    }
  }, 1200);
}
