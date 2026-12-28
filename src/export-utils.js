/**
 * Export Utilities — CSV (UTF-8 BOM) & Excel (.xlsx via SheetJS)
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
    // Graceful fallback to CSV if CDN SheetJS did not load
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
