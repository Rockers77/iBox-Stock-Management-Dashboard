/**
 * Sync & Refresh Log Store
 * Combines persistent browser refresh history (localStorage) with server-side
 * GitHub Actions sync history (data/refresh-log.json), computing accurate
 * content fingerprints and SKU-level diffs whenever Google Sheets updates.
 */

export const SYNC_LOG_STORAGE_KEY = 'ibox_stock_dashboard_refresh_logs_v1';
const MAX_BROWSER_LOGS = 150;

/**
 * Computes a fast deterministic 32-bit FNV-1a fingerprint from an array of strings/numbers.
 */
export function fnv1aHash(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Builds a deterministic snapshot summary & fingerprint of the parsed sheet payload
 * so we can accurately detect whether Google Sheets data changed between refreshes.
 */
export function buildDataFingerprint(parsed, mainStoreCode = 'X089') {
  const mainCode = String(mainStoreCode || 'X089').trim().toUpperCase();
  const stockRecords = parsed?.stockRecords || [];
  const salesRecords = parsed?.salesRecords || [];

  const mainStockBySku = {};
  let mainTotalStock = 0;
  let allTotalStock = 0;
  const stockParts = [];

  for (const r of stockRecords) {
    const actual = Number(r.actual ?? 0);
    allTotalStock += actual;
    if (r.plant === mainCode) {
      mainTotalStock += actual;
      mainStockBySku[r.sku] = {
        name: r.description,
        stock: (mainStockBySku[r.sku]?.stock || 0) + actual,
      };
    }
    stockParts.push(`${r.plant}|${r.sku}|${actual}|${r.reserved ?? 0}`);
  }
  stockParts.sort();

  let totalSalesQty = 0;
  let maxSalesDate = null;
  const salesParts = [];
  for (const s of salesRecords) {
    const qty = Number(s.quantity ?? 0);
    totalSalesQty += qty;
    if (s.date && (!maxSalesDate || s.date > maxSalesDate)) maxSalesDate = s.date;
    salesParts.push(`${s.date}|${s.pos}|${s.sku}|${qty}`);
  }
  salesParts.sort();

  const stockHash = fnv1aHash(stockParts.join('\n'));
  const salesHash = fnv1aHash(salesParts.join('\n'));
  const combinedHash = fnv1aHash(`${stockHash}:${salesHash}`);

  return {
    combinedHash,
    stockHash,
    salesHash,
    stockRows: stockRecords.length,
    salesRows: salesRecords.length,
    mainTotalStock,
    allTotalStock,
    totalSalesQty,
    maxSalesDate: maxSalesDate || null,
    mainStockBySku,
  };
}

/**
 * Compares two fingerprints and returns structured change details including SKU-level stock diffs.
 */
export function compareFingerprints(prevFp, nextFp) {
  if (!prevFp) {
    return {
      changed: true,
      isBaseline: true,
      stockRowsDelta: 0,
      salesRowsDelta: 0,
      mainStockDelta: 0,
      salesQtyDelta: 0,
      changedSkus: [],
      summary: `Initial sync loaded (${nextFp.stockRows.toLocaleString('id-ID')} Stock rows, ${nextFp.salesRows.toLocaleString('id-ID')} Sales rows, latest date ${nextFp.maxSalesDate || '—'})`,
    };
  }

  const changed = prevFp.combinedHash !== nextFp.combinedHash;
  const stockRowsDelta = nextFp.stockRows - prevFp.stockRows;
  const salesRowsDelta = nextFp.salesRows - prevFp.salesRows;
  const mainStockDelta = nextFp.mainTotalStock - prevFp.mainTotalStock;
  const salesQtyDelta = nextFp.totalSalesQty - prevFp.totalSalesQty;

  const changedSkus = [];
  if (changed && prevFp.mainStockBySku && nextFp.mainStockBySku) {
    const allSkus = new Set([
      ...Object.keys(prevFp.mainStockBySku),
      ...Object.keys(nextFp.mainStockBySku),
    ]);
    for (const sku of allSkus) {
      const oldEntry = prevFp.mainStockBySku[sku];
      const newEntry = nextFp.mainStockBySku[sku];
      const oldQty = oldEntry?.stock ?? 0;
      const newQty = newEntry?.stock ?? 0;
      if (oldQty !== newQty) {
        changedSkus.push({
          sku,
          name: newEntry?.name || oldEntry?.name || sku,
          oldStock: oldQty,
          newStock: newQty,
          delta: newQty - oldQty,
        });
      }
    }
    changedSkus.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }

  if (!changed) {
    return {
      changed: false,
      isBaseline: false,
      stockRowsDelta: 0,
      salesRowsDelta: 0,
      mainStockDelta: 0,
      salesQtyDelta: 0,
      changedSkus: [],
      summary: 'Sheet diperiksa — belum ada perubahan data sejak pengecekan terakhir.',
    };
  }

  const notes = [];
  if (salesRowsDelta !== 0) notes.push(`Sales rows ${salesRowsDelta > 0 ? '+' : ''}${salesRowsDelta}`);
  if (salesQtyDelta !== 0) notes.push(`Sales qty ${salesQtyDelta > 0 ? '+' : ''}${salesQtyDelta}`);
  if (stockRowsDelta !== 0) notes.push(`Stock rows ${stockRowsDelta > 0 ? '+' : ''}${stockRowsDelta}`);
  if (mainStockDelta !== 0) notes.push(`Main Stock ${mainStockDelta > 0 ? '+' : ''}${mainStockDelta}`);
  if (changedSkus.length > 0) notes.push(`${changedSkus.length} SKU stok berubah`);
  if (nextFp.maxSalesDate && nextFp.maxSalesDate !== prevFp.maxSalesDate) {
    notes.push(`Latest date → ${nextFp.maxSalesDate}`);
  }
  if (!notes.length) notes.push('Perubahan terdeteksi pada isi cell sheet.');

  return {
    changed: true,
    isBaseline: false,
    stockRowsDelta,
    salesRowsDelta,
    mainStockDelta,
    salesQtyDelta,
    changedSkus: changedSkus.slice(0, 30),
    summary: notes.join(' · '),
  };
}

export function loadBrowserRefreshLogs() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SYNC_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Keep only actual sheet updates, initial baseline, or errors (drop noisy No Change entries)
    const cleaned = parsed.filter((e) => e && e.status !== 'No Change');
    if (cleaned.length !== parsed.length) {
      localStorage.setItem(SYNC_LOG_STORAGE_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function appendBrowserRefreshLog(entry) {
  const existing = loadBrowserRefreshLogs();
  const record = {
    id: `LOG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    origin: 'browser',
    trigger: entry.trigger || 'Manual Refresh',
    syncMode: entry.syncMode || 'live-google-sheets',
    status: entry.status || 'No Change', // 'Data Updated' | 'No Change' | 'Initial Sync' | 'Error'
    stockRows: entry.stockRows ?? null,
    salesRows: entry.salesRows ?? null,
    mainTotalStock: entry.mainTotalStock ?? null,
    totalSalesQty: entry.totalSalesQty ?? null,
    maxSalesDate: entry.maxSalesDate || null,
    stockRowsDelta: entry.stockRowsDelta ?? 0,
    salesRowsDelta: entry.salesRowsDelta ?? 0,
    mainStockDelta: entry.mainStockDelta ?? 0,
    salesQtyDelta: entry.salesQtyDelta ?? 0,
    changedSkus: entry.changedSkus || [],
    hash: entry.hash || '',
    durationMs: entry.durationMs ?? null,
    summary: entry.summary || '',
  };
  const next = [record, ...existing].slice(0, MAX_BROWSER_LOGS);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_LOG_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return { record, list: next };
}

export function clearBrowserRefreshLogs() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SYNC_LOG_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
  return [];
}

export async function fetchServerRefreshLogs() {
  try {
    const res = await fetch(`./data/refresh-log.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = await res.json();
    const list = Array.isArray(json?.entries) ? json.entries : [];
    return list.map((e) => ({ ...e, origin: 'server' }));
  } catch {
    return null;
  }
}

export function mergeRefreshLogs(browserLogs = [], serverLogs = []) {
  return [...browserLogs, ...serverLogs].sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || '')),
  );
}
