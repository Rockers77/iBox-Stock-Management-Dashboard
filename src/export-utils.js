/**
 * Export Utilities — CSV (UTF-8 BOM), Excel (.xlsx via SheetJS / xlsx-js-style),
 * and Exact Email-Ready Stock Request Template (Excel & High-DPI PNG).
 */

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToCsv(filename, columns, rows) {
  const headerLine = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const dataLines = rows.map((row) =>
    columns
      .map((c) => {
        const v = typeof c.value === 'function' ? c.value(row) : row[c.key];
        return escapeCsvCell(v);
      })
      .join(','),
  );
  const csv = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportToExcel(filename, sheetName, columns, rows) {
  const XLSX = typeof window !== 'undefined' ? window.XLSX : null;
  if (!XLSX) {
    exportToCsv(filename.replace(/\.xlsx$/i, '.csv'), columns, rows);
    return false;
  }

  const aoa = [
    columns.map((c) => c.label),
    ...rows.map((row) =>
      columns.map((c) => {
        const v = typeof c.value === 'function' ? c.value(row) : row[c.key];
        return v === null || v === undefined ? '' : v;
      }),
    ),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((c, idx) => {
    const maxLen = Math.max(
      c.label.length,
      ...aoa.slice(1, 200).map((r) => String(r[idx] ?? '').length),
    );
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, String(sheetName || 'Data').slice(0, 31));
  const outName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, outName);
  return true;
}

/**
 * Formats a metric cell for the Stock Request Email Template.
 * Preserves null/undefined as "N/A" (never coerces missing Sales/DOS to 0).
 */
function formatTemplateCell(val, isDos = false) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return 'N/A';
  if (isDos) return Number(val).toFixed(1);
  return Number(val);
}

/**
 * Exports the exact 2-row merged Stock Request email template to a styled .xlsx workbook:
 *
 * | Article Description |     Store Name 1      |     Store Name 2      | REQ |
 * |                     | Stock | Sales |  Dos  | Stock | Sales |  Dos  |     |
 * | Product Name 1      |   0   |   5   |  0.0  |   1   |  N/A  |  N/A  |  1  |
 *
 * Black (#000000) header with white bold text & borders, Green (#92D050) REQ column.
 */
export function exportStockRequestTemplateExcel({
  store1Label,
  store2Label,
  items,
  filename,
}) {
  const XLSX = typeof window !== 'undefined' ? window.XLSX : null;
  if (!XLSX) {
    return false;
  }

  const headerRow1 = ['Article Description', store1Label, '', '', store2Label, '', '', 'REQ'];
  const headerRow2 = ['', 'Stock', 'Sales', 'Dos', 'Stock', 'Sales', 'Dos', ''];
  const dataRows = items.map((it) => [
    it.name,
    formatTemplateCell(it.mainStock, false),
    formatTemplateCell(it.mainSales, false),
    formatTemplateCell(it.mainDos, true),
    formatTemplateCell(it.sourceStock, false),
    formatTemplateCell(it.sourceSales, false), // null -> 'N/A'
    formatTemplateCell(it.sourceDos, true),    // null -> 'N/A'
    Number(it.reqQty) || 1,
  ]);

  const aoa = [headerRow1, headerRow2, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } }, // Article Description
    { s: { r: 0, c: 1 }, e: { r: 0, c: 3 } }, // Store Name 1
    { s: { r: 0, c: 4 }, e: { r: 0, c: 6 } }, // Store Name 2
    { s: { r: 0, c: 7 }, e: { r: 1, c: 7 } }, // REQ
  ];

  const maxNameLen = Math.max(24, ...items.map((i) => String(i.name || '').length));
  ws['!cols'] = [
    { wch: Math.min(48, maxNameLen + 4) },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
  ];
  ws['!rows'] = [{ hpt: 28 }, { hpt: 22 }, ...items.map(() => ({ hpt: 22 }))];

  const whiteThin = { style: 'thin', color: { rgb: 'FFFFFF' } };
  const greyThin = { style: 'thin', color: { rgb: 'D9E1EC' } };
  const headerDarkStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: '000000' } },
    font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: { top: whiteThin, bottom: whiteThin, left: whiteThin, right: whiteThin },
  };
  const reqHeaderStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: '92D050' } },
    font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: whiteThin, bottom: whiteThin, left: whiteThin, right: whiteThin },
  };
  const descCellStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
    font: { name: 'Calibri', sz: 11, color: { rgb: '000000' } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: { top: greyThin, bottom: greyThin, left: greyThin, right: greyThin },
  };
  const numCellStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
    font: { name: 'Calibri', sz: 11, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: greyThin, bottom: greyThin, left: greyThin, right: greyThin },
  };
  const reqCellStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: '92D050' } },
    font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: { top: greyThin, bottom: greyThin, left: greyThin, right: greyThin },
  };

  // Apply styles across all rows and columns
  const totalRows = aoa.length;
  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < 8; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      if (r <= 1) {
        ws[addr].s = c === 7 ? reqHeaderStyle : headerDarkStyle;
      } else if (c === 0) {
        ws[addr].s = descCellStyle;
      } else if (c === 7) {
        ws[addr].s = reqCellStyle;
      } else {
        ws[addr].s = numCellStyle;
      }
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stock Request');
  const outName = filename || `stock-request-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, outName.endsWith('.xlsx') ? outName : `${outName}.xlsx`);
  return true;
}

/**
 * Renders the exact Stock Request email table onto a crisp 2x HiDPI HTML5 Canvas
 * matching the user's attached screenshot (Black 2-row header, white grid, Green #92D050 REQ column).
 */
export function renderStockRequestTemplateCanvas({ store1Label, store2Label, items }) {
  const scale = 2;
  const colWidths = [350, 74, 74, 74, 74, 74, 74, 76];
  const totalWidth = colWidths.reduce((a, b) => a + b, 0);
  const row1H = 42;
  const row2H = 32;
  const dataRowH = 34;
  const pad = 16;
  const tableH = row1H + row2H + items.length * dataRowH;
  const canvasW = totalWidth + pad * 2;
  const canvasH = tableH + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = canvasH * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Clean white outer margin for email pasting
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const x0 = pad;
  const y0 = pad;
  const colX = [];
  let acc = x0;
  for (const w of colWidths) {
    colX.push(acc);
    acc += w;
  }

  // Header backgrounds: Columns 0..6 Black, Column 7 Lime Green (#92D050)
  ctx.fillStyle = '#000000';
  ctx.fillRect(colX[0], y0, colX[7] - colX[0], row1H + row2H);
  ctx.fillStyle = '#92D050';
  ctx.fillRect(colX[7], y0, colWidths[7], row1H + row2H);

  // Header white divider lines
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  // Vertical dividers between major header blocks
  for (const idx of [1, 4, 7]) {
    ctx.moveTo(colX[idx], y0);
    ctx.lineTo(colX[idx], y0 + row1H + row2H);
  }
  // Horizontal divider between Row 1 and Row 2 for columns 1..6
  ctx.moveTo(colX[1], y0 + row1H);
  ctx.lineTo(colX[7], y0 + row1H);
  // Sub-column dividers in Row 2
  for (const idx of [2, 3, 5, 6]) {
    ctx.moveTo(colX[idx], y0 + row1H);
    ctx.lineTo(colX[idx], y0 + row1H + row2H);
  }
  ctx.stroke();

  // Header text
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
  ctx.fillText('Article Description', colX[0] + colWidths[0] / 2, y0 + (row1H + row2H) / 2);

  ctx.font = '700 13px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, store1Label, colWidths[1] + colWidths[2] + colWidths[3] - 12), colX[1] + (colWidths[1] + colWidths[2] + colWidths[3]) / 2, y0 + row1H / 2);
  ctx.fillText(truncateCanvasText(ctx, store2Label, colWidths[4] + colWidths[5] + colWidths[6] - 12), colX[4] + (colWidths[4] + colWidths[5] + colWidths[6]) / 2, y0 + row1H / 2);

  // Sub-headers
  const subHeaders = ['Stock', 'Sales', 'Dos', 'Stock', 'Sales', 'Dos'];
  ctx.font = '700 12.5px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
  subHeaders.forEach((lbl, i) => {
    const ci = i + 1;
    ctx.fillText(lbl, colX[ci] + colWidths[ci] / 2, y0 + row1H + row2H / 2);
  });

  // REQ Header
  ctx.fillStyle = '#000000';
  ctx.font = '700 14px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
  ctx.fillText('REQ', colX[7] + colWidths[7] / 2, y0 + (row1H + row2H) / 2);

  // Data Rows
  items.forEach((it, idx) => {
    const ry = y0 + row1H + row2H + idx * dataRowH;

    // White row background (subtle alt tint for readability) + Green REQ column
    ctx.fillStyle = idx % 2 === 1 ? '#F9FBFD' : '#FFFFFF';
    ctx.fillRect(colX[0], ry, colX[7] - colX[0], dataRowH);
    ctx.fillStyle = '#92D050';
    ctx.fillRect(colX[7], ry, colWidths[7], dataRowH);

    // Subtle row borders
    ctx.strokeStyle = '#DCE4EE';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(colX[0], ry + dataRowH);
    ctx.lineTo(colX[7] + colWidths[7], ry + dataRowH);
    ctx.stroke();

    // Article Description
    ctx.fillStyle = '#111827';
    ctx.font = '500 12.5px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(truncateCanvasText(ctx, it.name, colWidths[0] - 20), colX[0] + 10, ry + dataRowH / 2);

    // Numeric / N/A Cells
    const cells = [
      String(formatTemplateCell(it.mainStock, false)),
      String(formatTemplateCell(it.mainSales, false)),
      String(formatTemplateCell(it.mainDos, true)),
      String(formatTemplateCell(it.sourceStock, false)),
      String(formatTemplateCell(it.sourceSales, false)),
      String(formatTemplateCell(it.sourceDos, true)),
    ];
    ctx.textAlign = 'center';
    cells.forEach((txt, i) => {
      const ci = i + 1;
      ctx.fillStyle = txt === 'N/A' ? '#64748B' : '#111827';
      ctx.font = txt === 'N/A'
        ? '500 11.5px "Plus Jakarta Sans", Calibri, Arial, sans-serif'
        : '600 12.5px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
      ctx.fillText(txt, colX[ci] + colWidths[ci] / 2, ry + dataRowH / 2);
    });

    // REQ Quantity
    ctx.fillStyle = '#000000';
    ctx.font = '700 13px "Plus Jakarta Sans", Calibri, Arial, sans-serif';
    ctx.fillText(String(Number(it.reqQty) || 1), colX[7] + colWidths[7] / 2, ry + dataRowH / 2);
  });

  // Crisp outer table frame
  ctx.strokeStyle = '#C9D4E3';
  ctx.lineWidth = 1;
  ctx.strokeRect(colX[0], y0, totalWidth, tableH);

  return canvas;
}

function truncateCanvasText(ctx, text, maxW) {
  const s = String(text || '');
  if (ctx.measureText(s).width <= maxW) return s;
  let cut = s;
  while (cut.length > 3 && ctx.measureText(cut + '…').width > maxW) {
    cut = cut.slice(0, -1);
  }
  return cut + '…';
}

export function exportStockRequestTemplatePng({ store1Label, store2Label, items, filename }) {
  const canvas = renderStockRequestTemplateCanvas({ store1Label, store2Label, items });
  const outName = filename || `stock-request-${new Date().toISOString().slice(0, 10)}.png`;
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        triggerDownload(blob, outName.endsWith('.png') ? outName : `${outName}.png`);
        resolve(true);
      } else {
        resolve(false);
      }
    }, 'image/png');
  });
}

export async function copyStockRequestTemplatePng({ store1Label, store2Label, items }) {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
    return false;
  }
  const canvas = renderStockRequestTemplateCanvas({ store1Label, store2Label, items });
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return resolve(false);
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        resolve(true);
      } catch {
        resolve(false);
      }
    }, 'image/png');
  });
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 150);
}
