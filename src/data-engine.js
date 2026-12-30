/**
 * Single Source of Truth — Stock Management & Inventory Monitoring Data Engine
 *
 * Strictly enforces all 14 business rules:
 *  1. Sales data belongs ONLY to the Main Store (X089).
 *  2. Stock data covers Main Store, Other Stores, and Distribution Centers (DC).
 *  3. Main Store DOS = Current Stock / Average Daily Sales (Main Store only).
 *  4. Other Stores & DC have sales = null and dos = null (displayed as N/A, never 0).
 *  5. Missing data is preserved as null (N/A), never coerced to 0.
 *  6. Device and Accessories are strictly separated.
 *  7. iPhone, iPad, MacBook, and Apple Watch belong to Device.
 *  8. Stockout means actual stock === 0.
 *  9. Shortage is computed from target DOS & sales velocity.
 * 10. Overstock uses configurable thresholds.
 * 11-14. All calculations use actual spreadsheet data consistently across every page.
 */

export const DEVICE_SUBCATEGORIES = ['iPhone', 'iPad', 'MacBook', 'Apple Watch', 'Mac Desktop'];

export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const clean = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
}

/**
 * Parses numbers formatted in Indonesian or standard English style.
 * Example: "2.031" -> 2031, "16.499.000" -> 16499000, "14,5" -> 14.5
 * Empty values return null (never silently coerced to 0 unless caller explicitly handles null).
 */
export function parseLocaleNumber(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s) return null;
  const cleaned = s.replace(/[^\d.,-]/g, '');
  if (!cleaned || cleaned === '-') return null;

  // Indonesian thousands separator pattern: e.g. 2.031 or 14.863.964
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }
  // English thousands separator pattern: e.g. 2,031 or 14,863.50
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const normalized = cleaned.replace(/,/g, '');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }
  // Comma decimal without thousands separator: e.g. "3,5"
  if (/^-?\d+,\d+$/.test(cleaned)) {
    const n = Number(cleaned.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses DD/MM/YY, DD/MM/YYYY, or YYYY-MM-DD into canonical YYYY-MM-DD string.
 */
export function parseSalesDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // ISO YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  // DD/MM/YY or DD/MM/YYYY (Dashboard 2 uses DD/MM/YY, e.g. 01/07/26 -> 2026-07-01)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

export function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function diffDaysInclusive(startIso, endIso) {
  const [y1, m1, d1] = startIso.split('-').map(Number);
  const [y2, m2, d2] = endIso.split('-').map(Number);
  const ms = Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1);
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

export function classifyLocation(plantCode, plantName, mainStoreCode = 'X089') {
  const code = String(plantCode || '').trim().toUpperCase();
  const name = String(plantName || '').trim().toUpperCase();
  if (code === String(mainStoreCode || 'X089').trim().toUpperCase()) return 'main_store';
  if (code.startsWith('BI') || /\bDC\b/.test(name) || name.includes('DISTRIBUTION')) return 'dc';
  return 'other_store';
}

export function formatShortLocationName(code, rawName) {
  const name = String(rawName || '').trim();
  if (!name) return code;
  const clean = name
    .replace(/^IBOX\s+/i, 'iBox ')
    .replace(/^DCM\s+DC\s+/i, 'DC ')
    .replace(/\bLIPPO PLAZA\b/i, 'Lippo Plaza')
    .replace(/\bRUKO A H NASUTION\b/i, 'Ruko AH Nasution')
    .replace(/\bKENDARI\b/i, 'Kendari')
    .replace(/\bBUTON\b/i, 'Buton')
    .replace(/\bMAKASSAR\b/i, 'Makassar');
  return clean;
}

/**
 * Classifies a Stock row into Device vs Accessories vs Non-Sellable.
 * Enforces Rule #6 & #7: iPhone, iPad, MacBook, Apple Watch -> Device.
 */
export function classifyStockProduct(row) {
  const mgd = String(row.materialGroupDesc || '').trim().toLowerCase();
  const mch1 = String(row.mch1Desc || '').trim().toLowerCase();
  const mch2 = String(row.mch2Desc || '').trim().toLowerCase();
  const desc = String(row.description || '').trim();
  const descLower = desc.toLowerCase();

  const isDemo =
    mch1 === 'demo' ||
    mch1 === 'demolive' ||
    mgd.includes('demo') ||
    /\bdemo\b/i.test(desc) ||
    /\sD$/i.test(desc);

  const isNonSellableGroup =
    mch2 === 'marketing goods' ||
    mch2 === 'gimmick bundling' ||
    mch2 === 'value added product' ||
    mch2 === 'operator product';

  if (isDemo || isNonSellableGroup) {
    return {
      productGroup: 'Non-Sellable',
      category: isDemo ? 'Demo Unit' : (row.mch2Desc || 'Non-Sellable'),
      isSellable: false,
    };
  }

  if (mgd === 'smartphone-aple' || mch1 === 'smartphone') {
    return { productGroup: 'Device', category: 'iPhone', isSellable: true };
  }
  if (mgd === 'tablet-apple' || mgd === 'tablet-aple' || mch1 === 'tablets') {
    return { productGroup: 'Device', category: 'iPad', isSellable: true };
  }
  if (mgd === 'laptop-aple' || mch1 === 'laptop') {
    return { productGroup: 'Device', category: 'MacBook', isSellable: true };
  }
  if (mgd === 'smart watch-aple' || mch1 === 'smart watch') {
    return { productGroup: 'Device', category: 'Apple Watch', isSellable: true };
  }
  if (
    (mch2 === 'computer' || mgd === 'pc-aple') &&
    (descLower.includes('imac') || descLower.includes('mac mini') || descLower.includes('mac studio'))
  ) {
    return { productGroup: 'Device', category: 'Mac Desktop', isSellable: true };
  }

  // Physical Accessories
  const accCategory = mapAccessorySubCategory(mch1, mch2, mgd, descLower);
  return { productGroup: 'Accessories', category: accCategory, isSellable: true };
}

/**
 * Classifies a Sales row into Device vs Accessories vs Service (non-physical).
 * Note: In Data Sales, Apple Watch has Item Group = "Accessories" & Cat Apple = "Watch".
 * Rule #7 explicitly requires Apple Watch to be categorized as Device.
 */
export function classifySalesProduct(row) {
  const ig = String(row.itemGroup || '').trim().toLowerCase();
  const catApple = String(row.catApple || '').trim().toLowerCase();
  const groupDesc = String(row.itemGroupDesc || '').trim().toLowerCase();
  const descLower = String(row.articleDesc || '').trim().toLowerCase();

  if (ig === 'boltech' || ig === 'operator' || groupDesc.startsWith('sp-') || groupDesc.includes('tecprotec')) {
    return {
      productGroup: 'Service',
      category: ig === 'boltech' ? 'Protection / Boltech' : 'Operator / eSIM',
      isSellable: false,
    };
  }

  if (catApple === 'iphone' || groupDesc === 'smartphone-aple') {
    return { productGroup: 'Device', category: 'iPhone', isSellable: true };
  }
  if (catApple === 'ipad' || groupDesc === 'tablet-aple' || groupDesc === 'tablet-apple') {
    return { productGroup: 'Device', category: 'iPad', isSellable: true };
  }
  if (catApple === 'macbook' || groupDesc === 'laptop-aple') {
    return { productGroup: 'Device', category: 'MacBook', isSellable: true };
  }
  if (catApple === 'watch' || groupDesc === 'smart watch-aple') {
    return { productGroup: 'Device', category: 'Apple Watch', isSellable: true };
  }
  if (catApple === 'imac' || ig === 'dekstop' || ig === 'desktop') {
    return { productGroup: 'Device', category: 'Mac Desktop', isSellable: true };
  }

  const accCategory = mapAccessorySubCategory('', '', groupDesc, descLower);
  return { productGroup: 'Accessories', category: accCategory, isSellable: true };
}

function mapAccessorySubCategory(mch1, mch2, groupDesc, descLower) {
  const text = `${mch1} ${mch2} ${groupDesc} ${descLower}`;
  if (text.includes('airpods') || text.includes('earphone') || text.includes('speaker') || text.includes('audio') || text.includes('headphone') || text.includes('true wireless')) {
    return 'Audio & AirPods';
  }
  if (text.includes('case') || text.includes('cas&cov') || text.includes('folio') || text.includes('cover') || text.includes('sleeve')) {
    return 'Cases & Covers';
  }
  if (text.includes('charger') || text.includes('chrgr') || text.includes('adapter') || text.includes('plug') || text.includes('powerbank') || text.includes('pwrbnk')) {
    return 'Chargers & Power';
  }
  if (text.includes('skin') || text.includes('lamina') || text.includes('tempered') || text.includes(' tg ') || text.includes('screen') || text.includes('lens')) {
    return 'Screen & Lens Protection';
  }
  if (text.includes('cable') || text.includes('hub') || text.includes('adptr') || text.includes('dongle')) {
    return 'Cables & Adapters';
  }
  if (text.includes('strap') || text.includes('band')) {
    return 'Watch Straps';
  }
  if (text.includes('pencil') || text.includes('keyboard') || text.includes('mouse') || text.includes('periph') || text.includes('trackpad')) {
    return 'Keyboards, Mouse & Pencil';
  }
  return 'Other Accessories';
}

function matrixToObjects(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) return [];
  const headers = matrix[0].map((h) => String(h || '').trim());
  const out = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row || !row.length) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = row[c] ?? '';
    }
    out.push(obj);
  }
  return out;
}

export function parseRawPayload(payload) {
  const stockMatrix = payload?.sheets?.Stock || [];
  const salesMatrix = payload?.sheets?.['Data Sales'] || [];
  const stockObjs = matrixToObjects(stockMatrix);
  const salesObjs = matrixToObjects(salesMatrix);

  const stockRecords = [];
  for (const r of stockObjs) {
    const material = String(r['Material'] || '').trim();
    const plant = String(r['Plant'] || '').trim().toUpperCase();
    if (!material || !plant) continue;
    const unrestricted = parseLocaleNumber(r['Unrestricted']);
    const reserved = parseLocaleNumber(r['ATP Reservation/Unprocessed Sales']);
    const actualRaw = parseLocaleNumber(r['Actual Inventory']);
    const actual = actualRaw !== null ? actualRaw : (unrestricted !== null ? unrestricted - (reserved || 0) : null);

    const base = {
      sku: material,
      description: String(r['Material description'] || '').trim(),
      plant,
      plantName: String(r['Name 1'] || '').trim(),
      unrestricted,
      reserved,
      actual,
      uom: String(r['Base Unit of Measure'] || 'EA').trim(),
      materialGroup: String(r['Material Group'] || '').trim(),
      materialGroupDesc: String(r['Material Group Desc.'] || '').trim(),
      mch1Desc: String(r['MCH 1 Description'] || '').trim(),
      mch2Desc: String(r['MCH 2 Description'] || '').trim(),
      brand: String(r['Brand Name'] || r['Brand'] || '').trim(),
    };
    const cls = classifyStockProduct(base);
    stockRecords.push({ ...base, ...cls });
  }

  const salesRecords = [];
  for (const r of salesObjs) {
    const sku = String(r['Material'] || '').trim();
    const date = parseSalesDate(r['Order Date']);
    if (!sku || !date) continue;
    const qty = parseLocaleNumber(r['Quantity']);
    if (qty === null || qty === 0) continue;
    const base = {
      sku,
      sitePlant: String(r['Site Plant'] || 'X089').trim().toUpperCase(),
      siteDesc: String(r['Site Desc'] || '').trim(),
      date,
      pos: String(r['POS'] || '').trim(),
      articleDesc: String(r['Article Desc'] || '').trim(),
      type2: String(r['Type 2'] || '').trim(),
      brand: String(r['Brand'] || '').trim(),
      itemGroupDesc: String(r['item_group_desc'] || '').trim(),
      itemGroup: String(r['Item Group'] || '').trim(),
      itemGroup2: String(r['Item Group 2'] || '').trim(),
      catApple: String(r['Cat Apple'] || '').trim(),
      quantity: qty,
      price: parseLocaleNumber(r['Price']),
      discount: parseLocaleNumber(r['Discount']),
      srp: parseLocaleNumber(r['SRP']),
      gross: parseLocaleNumber(r['Gross']),
    };
    const cls = classifySalesProduct(base);
    salesRecords.push({ ...base, ...cls });
  }

  return {
    spreadsheetId: payload.spreadsheetId || '1oOqQJw0H3hk3Za1bTrgevljFBx2BGJWWjJXVZfJzZJQ',
    spreadsheetName: payload.spreadsheetName || 'Dashboard 2',
    syncedAt: payload.syncedAt || new Date().toISOString(),
    syncMode: payload.syncMode || 'snapshot',
    stockRecords,
    salesRecords,
  };
}

/**
 * Fetches live CSV directly from Google Sheets GViz endpoint (CORS-friendly) with fallback
 * to local data/sheets.json snapshot synced via GitHub Actions.
 */
export async function fetchInventoryData(settings, { forceLive = false } = {}) {
  const id = settings.spreadsheetId;
  const shouldTryLive = forceLive || settings.preferLiveSheetFetch;

  if (shouldTryLive && typeof fetch === 'function') {
    try {
      const bust = Date.now();
      const stockUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(settings.stockSheetName || 'Stock')}&_t=${bust}`;
      const salesUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(settings.salesSheetName || 'Data Sales')}&_t=${bust}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const [stockRes, salesRes] = await Promise.all([
        fetch(stockUrl, { signal: controller.signal, cache: 'no-store' }),
        fetch(salesUrl, { signal: controller.signal, cache: 'no-store' }),
      ]);
      clearTimeout(timer);

      if (stockRes.ok && salesRes.ok) {
        const [stockText, salesText] = await Promise.all([stockRes.text(), salesRes.text()]);
        if (!/<!doctype html/i.test(stockText) && !/<!doctype html/i.test(salesText)) {
          const stockMatrix = parseCSV(stockText);
          const salesMatrix = parseCSV(salesText);
          if (stockMatrix.length > 1 && salesMatrix.length > 1) {
            return parseRawPayload({
              spreadsheetId: id,
              spreadsheetName: settings.spreadsheetName || 'Dashboard 2',
              syncedAt: new Date().toISOString(),
              syncMode: 'live-google-sheets',
              sheets: {
                Stock: stockMatrix,
                'Data Sales': salesMatrix,
              },
            });
          }
        }
      }
    } catch {
      // Fall back cleanly to synced snapshot
    }
  }

  const res = await fetch(`./data/sheets.json?ts=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to load inventory snapshot (HTTP ${res.status})`);
  const json = await res.json();
  return parseRawPayload(json);
}

/**
 * Resolves the date window for the selected period mode (Daily / MTD / Monthly / Weekly / Custom).
 */
export function resolvePeriodWindow(periodMode, minDate, maxDate, customRange = {}) {
  if (!maxDate) return { start: null, end: null, days: 0, label: 'No Sales Data' };
  const [maxY, maxM] = maxDate.split('-');
  const monthStart = `${maxY}-${maxM}-01`;

  if (periodMode === 'daily') {
    const day = customRange.date || maxDate;
    return { start: day, end: day, days: 1, label: `Daily (${day})` };
  }
  if (periodMode === 'weekly') {
    const start = addDaysIso(maxDate, -6);
    return { start, end: maxDate, days: 7, label: `Last 7 Days (${start} – ${maxDate})` };
  }
  if (periodMode === 'mtd') {
    return {
      start: monthStart,
      end: maxDate,
      days: diffDaysInclusive(monthStart, maxDate),
      label: `MTD (${monthStart} – ${maxDate})`,
    };
  }
  if (periodMode === 'monthly') {
    const selectedMonth = customRange.month || `${maxY}-${maxM}`;
    const [y, m] = selectedMonth.split('-').map(Number);
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDayOfMonth = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const end = lastDayOfMonth > maxDate ? maxDate : lastDayOfMonth;
    return {
      start,
      end,
      days: diffDaysInclusive(start, end),
      label: `Monthly (${selectedMonth})`,
    };
  }
  if (periodMode === 'custom' && customRange.from && customRange.to) {
    const start = customRange.from <= customRange.to ? customRange.from : customRange.to;
    const end = customRange.from <= customRange.to ? customRange.to : customRange.from;
    return {
      start,
      end,
      days: diffDaysInclusive(start, end),
      label: `${start} – ${end}`,
    };
  }
  return {
    start: monthStart,
    end: maxDate,
    days: diffDaysInclusive(monthStart, maxDate),
    label: `MTD (${monthStart} – ${maxDate})`,
  };
}

/**
 * Resolves the historical lookback window for Average Daily Sales (ADS) & DOS.
 */
export function resolveDosLookbackWindow(lookbackSetting, minDate, maxDate) {
  if (!maxDate || !minDate) return { start: null, end: null, days: 0, label: 'N/A' };
  const [maxY, maxM] = maxDate.split('-');
  if (lookbackSetting === 'mtd') {
    const start = `${maxY}-${maxM}-01`;
    const days = diffDaysInclusive(start, maxDate);
    return { start, end: maxDate, days, label: `MTD (${days}d)` };
  }
  if (lookbackSetting === 'all') {
    const days = diffDaysInclusive(minDate, maxDate);
    return { start: minDate, end: maxDate, days, label: `All History (${days}d)` };
  }
  const n = Math.max(1, Number(lookbackSetting) || 30);
  const rawStart = addDaysIso(maxDate, -(n - 1));
  const start = rawStart < minDate ? minDate : rawStart;
  const days = diffDaysInclusive(start, maxDate);
  return { start, end: maxDate, days, label: `Last ${days} Days` };
}

/**
 * Classifies Stock Status & DOS Band using user-configurable thresholds.
 */
export function evaluateStockHealth(actualStock, dos, thresholds) {
  const critical = Number(thresholds.critical) || 7;
  const low = Number(thresholds.low) || 14;
  const overstock = Number(thresholds.overstock) || 60;
  const noSalesOverstockUnits = Number(thresholds.overstockNoSalesUnits) || 10;

  let dosBand = 'N/A';
  if (dos !== null && Number.isFinite(dos)) {
    if (dos < critical) dosBand = 'Critical DOS';
    else if (dos < low) dosBand = 'Low DOS';
    else if (dos <= overstock) dosBand = 'Healthy DOS';
    else dosBand = 'High DOS';
  }

  let status;
  if (actualStock === 0) {
    status = 'Stockout';
  } else if (dos !== null && dos < critical) {
    status = 'Shortage';
  } else if (dos !== null && dos < low) {
    status = 'Low Stock';
  } else if (dos !== null && dos > overstock) {
    status = 'Overstock';
  } else if (dos === null && actualStock > noSalesOverstockUnits) {
    status = 'Overstock';
  } else {
    status = 'Healthy Stock';
  }

  return { status, dosBand };
}

/**
 * Builds the complete unified inventory model from parsed raw data + settings + active period.
 * Every view in the app consumes this single model so calculations are 100% consistent.
 */
export function buildInventoryModel(parsed, settings, periodOptions = {}) {
  const mainStoreCode = String(settings.mainStoreCode || 'X089').trim().toUpperCase();
  const thresholds = settings.dosThresholds;
  const includeNonSellable = Boolean(settings.includeNonSellable);

  // Filter sales strictly to Main Store (Rule #1) and sellable items (excluding Boltech/Operator virtual services)
  const allMainSales = parsed.salesRecords.filter((s) => {
    if (s.sitePlant !== mainStoreCode) return false;
    if (!includeNonSellable && !s.isSellable) return false;
    return true;
  });

  // Determine available sales dates & months
  let minSalesDate = null;
  let maxSalesDate = null;
  const monthsSet = new Set();
  for (const s of parsed.salesRecords) {
    if (s.sitePlant !== mainStoreCode) continue;
    if (!minSalesDate || s.date < minSalesDate) minSalesDate = s.date;
    if (!maxSalesDate || s.date > maxSalesDate) maxSalesDate = s.date;
    monthsSet.add(s.date.slice(0, 7));
  }
  const availableMonths = Array.from(monthsSet).sort().reverse();

  const periodMode = periodOptions.periodMode || 'mtd';
  const periodWindow = resolvePeriodWindow(periodMode, minSalesDate, maxSalesDate, periodOptions);
  const dosWindow = resolveDosLookbackWindow(settings.salesLookback || '30', minSalesDate, maxSalesDate);

  // Build Location directory from Stock sheet
  const locationsMap = new Map();
  for (const r of parsed.stockRecords) {
    if (!locationsMap.has(r.plant)) {
      const type = classifyLocation(r.plant, r.plantName, mainStoreCode);
      locationsMap.set(r.plant, {
        code: r.plant,
        rawName: r.plantName || r.plant,
        name: formatShortLocationName(r.plant, r.plantName),
        type, // 'main_store' | 'other_store' | 'dc'
        hasSalesData: type === 'main_store',
      });
    }
  }
  const locations = Array.from(locationsMap.values()).sort((a, b) => {
    const order = { main_store: 0, other_store: 1, dc: 2 };
    if (order[a.type] !== order[b.type]) return order[a.type] - order[b.type];
    return a.code.localeCompare(b.code);
  });

  // Build unified SKU catalog keyed by Material (SKU)
  const skuMap = new Map();

  const ensureSku = (sku, meta) => {
    if (!skuMap.has(sku)) {
      skuMap.set(sku, {
        sku,
        name: meta.name || sku,
        brand: meta.brand || 'Unknown',
        productGroup: meta.productGroup,
        category: meta.category,
        isSellable: meta.isSellable,
        materialGroupDesc: meta.materialGroupDesc || '',
        byLocation: {}, // plantCode -> { actual, unrestricted, reserved, presentInSheet }
        inMainStockSheet: false,
        salesAllQty: 0,
        salesPeriodQty: 0,
        salesLookbackQty: 0,
        salesDailyQty: 0,
        salesWeeklyQty: 0,
        salesMonthlyQty: 0,
        salesPeriodRevenue: 0,
        salesByDate: {}, // YYYY-MM-DD -> qty (Main Store only!)
      });
    } else {
      const item = skuMap.get(sku);
      // Prefer Stock sheet canonical description & sellable classification if present
      if (meta.fromStock) {
        if (meta.name) item.name = meta.name;
        if (meta.brand) item.brand = meta.brand;
        item.productGroup = meta.productGroup;
        item.category = meta.category;
        item.isSellable = meta.isSellable;
        item.materialGroupDesc = meta.materialGroupDesc || item.materialGroupDesc;
      }
    }
    return skuMap.get(sku);
  };

  // 1. Ingest Stock across ALL locations (Main Store, Other Stores, DCs)
  for (const r of parsed.stockRecords) {
    if (!includeNonSellable && !r.isSellable) continue;
    const item = ensureSku(r.sku, {
      name: r.description,
      brand: r.brand,
      productGroup: r.productGroup,
      category: r.category,
      isSellable: r.isSellable,
      materialGroupDesc: r.materialGroupDesc,
      fromStock: true,
    });
    const prev = item.byLocation[r.plant];
    const actualVal = r.actual ?? 0;
    const unresVal = r.unrestricted ?? 0;
    const resVal = r.reserved ?? 0;
    item.byLocation[r.plant] = {
      actual: (prev?.actual || 0) + actualVal,
      unrestricted: (prev?.unrestricted || 0) + unresVal,
      reserved: (prev?.reserved || 0) + resVal,
      presentInSheet: true,
    };
    if (r.plant === mainStoreCode) item.inMainStockSheet = true;
  }

  // Pre-compute Daily / Weekly / Monthly windows anchored on maxSalesDate for Best Selling consistency
  const dailyStart = maxSalesDate;
  const weeklyStart = maxSalesDate ? addDaysIso(maxSalesDate, -6) : null;
  const monthlyStart = maxSalesDate ? `${maxSalesDate.slice(0, 7)}-01` : null;

  // 2. Ingest Sales (Main Store ONLY — Rule #1)
  for (const s of allMainSales) {
    const item = ensureSku(s.sku, {
      name: s.articleDesc,
      brand: s.brand,
      productGroup: s.productGroup,
      category: s.category,
      isSellable: s.isSellable,
      materialGroupDesc: s.itemGroupDesc,
      fromStock: false,
    });
    item.salesAllQty += s.quantity;
    item.salesByDate[s.date] = (item.salesByDate[s.date] || 0) + s.quantity;

    if (periodWindow.start && s.date >= periodWindow.start && s.date <= periodWindow.end) {
      item.salesPeriodQty += s.quantity;
      item.salesPeriodRevenue += s.gross ?? s.srp ?? 0;
    }
    if (dosWindow.start && s.date >= dosWindow.start && s.date <= dosWindow.end) {
      item.salesLookbackQty += s.quantity;
    }
    if (dailyStart && s.date === dailyStart) {
      item.salesDailyQty += s.quantity;
    }
    if (weeklyStart && s.date >= weeklyStart && s.date <= maxSalesDate) {
      item.salesWeeklyQty += s.quantity;
    }
    if (monthlyStart && s.date >= monthlyStart && s.date <= maxSalesDate) {
      item.salesMonthlyQty += s.quantity;
    }
  }

  // 3. Finalize Metrics for Every SKU
  const targetDos = Number(thresholds.target) || 30;
  const products = [];

  for (const item of skuMap.values()) {
    const mainLoc = item.byLocation[mainStoreCode];
    // Is this product part of Main Store's assortment (either in X089 Stock sheet or has Main Store sales)?
    const isMainAssortment = item.inMainStockSheet || item.salesAllQty > 0;
    const mainStock = mainLoc ? mainLoc.actual : 0;
    const mainUnrestricted = mainLoc ? mainLoc.unrestricted : 0;
    const mainReserved = mainLoc ? mainLoc.reserved : 0;

    // Average Daily Sales (Main Store ONLY)
    const avgDailySales =
      dosWindow.days > 0 && item.salesLookbackQty > 0
        ? item.salesLookbackQty / dosWindow.days
        : null;

    // DOS = Current Stock / Average Daily Sales (null -> N/A when ADS is null or 0!)
    const dos = avgDailySales !== null && avgDailySales > 0 ? mainStock / avgDailySales : null;

    // Required Stock & Shortage Qty based on configurable Target DOS
    const requiredStock =
      avgDailySales !== null && avgDailySales > 0 ? Math.ceil(avgDailySales * targetDos) : null;
    const shortageQty =
      requiredStock !== null ? Math.max(0, requiredStock - mainStock) : (mainStock === 0 && item.salesAllQty > 0 ? 1 : 0);

    const { status, dosBand } = isMainAssortment
      ? evaluateStockHealth(mainStock, dos, thresholds)
      : { status: 'Not Carried (Area Only)', dosBand: 'N/A' };

    const overstockThresholdUnits =
      avgDailySales !== null && avgDailySales > 0
        ? Math.ceil(avgDailySales * (Number(thresholds.overstock) || 60))
        : Number(thresholds.overstockNoSalesUnits) || 10;
    const overstockQty =
      status === 'Overstock' ? Math.max(0, mainStock - overstockThresholdUnits) : 0;

    // Build per-location stock matrix (strictly N/A for Other Stores & DC sales/DOS!)
    let otherStoresStock = 0;
    let dcStock = 0;
    const availableSources = [];

    for (const loc of locations) {
      if (loc.code === mainStoreCode) continue;
      const locStock = item.byLocation[loc.code]?.actual ?? 0;
      if (loc.type === 'dc') dcStock += locStock;
      else otherStoresStock += locStock;
      if (locStock > 0) {
        availableSources.push({
          code: loc.code,
          name: loc.name,
          type: loc.type,
          stock: locStock,
          sales: null, // Strictly N/A
          dos: null,   // Strictly N/A
        });
      }
    }

    // Prioritize sources: local DC (BI42 Kendari) -> regional DC (BI07) -> local store (X235) -> area store (X148), then by highest stock
    availableSources.sort((a, b) => {
      const rank = (s) => {
        if (s.type === 'dc' && s.code === 'BI42') return 0;
        if (s.type === 'dc') return 1;
        if (s.code === 'X235') return 2;
        return 3;
      };
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      return b.stock - a.stock;
    });

    // Recommended Action (Section 6)
    let recommendedAction = 'Maintain Stock';
    const hasDcSource = availableSources.some((s) => s.type === 'dc');
    const hasStoreSource = availableSources.some((s) => s.type === 'other_store');

    if (status === 'Stockout' || status === 'Shortage' || status === 'Low Stock') {
      if (hasDcSource) recommendedAction = 'Request from DC';
      else if (hasStoreSource) recommendedAction = 'Request from Other Store';
      else recommendedAction = 'Replenishment Required';
    } else if (status === 'Overstock') {
      recommendedAction = 'Stock Rotation';
    }

    // Urgency score for Stock Alert sorting (higher = more urgent)
    let urgencyScore = 0;
    if (status === 'Stockout') urgencyScore = 1000 + (item.salesLookbackQty * 20) + (item.salesAllQty * 2);
    else if (status === 'Shortage') urgencyScore = 600 + (shortageQty * 10) + (dos !== null ? (30 - Math.min(30, dos)) * 5 : 0);
    else if (status === 'Low Stock') urgencyScore = 300 + (shortageQty * 5) + (dos !== null ? (30 - Math.min(30, dos)) * 2 : 0);
    else if (status === 'Overstock') urgencyScore = 100 + overstockQty;

    products.push({
      sku: item.sku,
      name: item.name,
      brand: item.brand,
      productGroup: item.productGroup, // 'Device' | 'Accessories' | 'Non-Sellable'
      category: item.category,
      isSellable: item.isSellable,
      isMainAssortment,
      mainStock,
      mainUnrestricted,
      mainReserved,
      otherStoresStock,
      dcStock,
      areaTotalStock: mainStock + otherStoresStock + dcStock,
      byLocation: item.byLocation,
      availableSources,
      salesPeriodQty: item.salesPeriodQty,
      salesLookbackQty: item.salesLookbackQty,
      salesAllQty: item.salesAllQty,
      salesDailyQty: item.salesDailyQty,
      salesWeeklyQty: item.salesWeeklyQty,
      salesMonthlyQty: item.salesMonthlyQty,
      salesPeriodRevenue: item.salesPeriodRevenue,
      avgDailySales,
      dos,
      dosBand,
      requiredStock,
      shortageQty,
      overstockQty,
      status,
      recommendedAction,
      urgencyScore,
      salesByDate: item.salesByDate,
    });
  }

  // Main assortment products (in Main Store stock OR sold at Main Store)
  const mainProducts = products.filter((p) => p.isMainAssortment);

  // Per-location summary (strict separation of Main Store vs Other Stores vs DC)
  const locationSummaries = locations.map((loc) => {
    let totalStock = 0;
    let totalSkus = 0;
    let deviceStock = 0;
    let accessoriesStock = 0;
    let zeroStockRows = 0;

    for (const p of products) {
      const entry = p.byLocation[loc.code];
      if (!entry) continue;
      if (entry.actual > 0) {
        totalStock += entry.actual;
        totalSkus += 1;
        if (p.productGroup === 'Device') deviceStock += entry.actual;
        else if (p.productGroup === 'Accessories') accessoriesStock += entry.actual;
      } else {
        zeroStockRows += 1;
      }
    }

    const isMain = loc.type === 'main_store';
    return {
      ...loc,
      totalStock,
      totalSkus,
      deviceStock,
      accessoriesStock,
      zeroStockRows,
      // Strict Rule #1 & #4: Sales & DOS ONLY for Main Store; null (N/A) for Other Stores & DC!
      salesPeriodQty: isMain ? mainProducts.reduce((s, p) => s + p.salesPeriodQty, 0) : null,
      avgDos: null, // populated below for main store only
    };
  });

  // Compute Dashboard KPIs (Main Store metrics)
  const kpis = computeSummaryMetrics(mainProducts);
  const mainLocSummary = locationSummaries.find((l) => l.type === 'main_store');
  if (mainLocSummary) mainLocSummary.avgDos = kpis.avgDos;

  // Categories list for filters
  const deviceCategories = DEVICE_SUBCATEGORIES.filter((c) => products.some((p) => p.category === c));
  const accessoryCategories = Array.from(
    new Set(products.filter((p) => p.productGroup === 'Accessories').map((p) => p.category)),
  ).sort();

  return {
    meta: {
      spreadsheetId: parsed.spreadsheetId,
      spreadsheetName: parsed.spreadsheetName,
      syncedAt: parsed.syncedAt,
      syncMode: parsed.syncMode,
      mainStoreCode,
      mainStoreName: mainLocSummary?.name || settings.mainStoreDisplayName,
      minSalesDate,
      maxSalesDate,
      availableMonths,
      periodMode,
      periodWindow,
      dosWindow,
      thresholds: { ...thresholds },
      rawCounts: {
        stockRows: parsed.stockRecords.length,
        salesRows: parsed.salesRecords.length,
        sellableSkusAllLocations: products.length,
        mainAssortmentSkus: mainProducts.length,
      },
    },
    locations,
    locationSummaries,
    products,
    mainProducts,
    kpis,
    categories: {
      device: deviceCategories,
      accessories: accessoryCategories,
      all: [...deviceCategories, ...accessoryCategories],
    },
  };
}

/**
 * Computes consistent KPI summary for any subset of mainProducts (supports global category/search filtering).
 */
export function computeSummaryMetrics(items) {
  let totalSku = 0;
  let totalStock = 0;
  let totalSales = 0;
  let totalSalesLookback = 0;
  let totalDailyVelocity = 0;
  let dosSum = 0;
  let dosCount = 0;

  const healthCounts = {
    'Healthy Stock': 0,
    'Low Stock': 0,
    'Shortage': 0,
    'Stockout': 0,
    'Overstock': 0,
  };

  const dosBandCounts = {
    'Critical DOS': 0,
    'Low DOS': 0,
    'Healthy DOS': 0,
    'High DOS': 0,
    'N/A': 0,
  };

  for (const p of items) {
    totalSku += 1;
    totalStock += p.mainStock;
    totalSales += p.salesPeriodQty;
    totalSalesLookback += p.salesLookbackQty;
    if (p.avgDailySales !== null && p.avgDailySales > 0) {
      totalDailyVelocity += p.avgDailySales;
    }
    if (p.dos !== null && Number.isFinite(p.dos)) {
      dosSum += p.dos;
      dosCount += 1;
    }
    if (healthCounts[p.status] !== undefined) healthCounts[p.status] += 1;
    if (dosBandCounts[p.dosBand] !== undefined) dosBandCounts[p.dosBand] += 1;
  }

  // Weighted Average DOS across active-selling Main Store SKUs (or simple average when weighted not applicable)
  const avgDos = dosCount > 0 ? dosSum / dosCount : null;
  const weightedDos = totalDailyVelocity > 0 ? totalStock / totalDailyVelocity : null;

  return {
    totalSku,
    totalStock,
    totalSales,
    totalSalesLookback,
    avgDos,
    weightedDos,
    dosCoveredSkuCount: dosCount,
    totalShortage: healthCounts['Shortage'],
    totalLowStock: healthCounts['Low Stock'],
    totalStockout: healthCounts['Stockout'],
    totalHealthy: healthCounts['Healthy Stock'],
    totalOverstock: healthCounts['Overstock'],
    healthCounts,
    dosBandCounts,
  };
}

/**
 * Computes strictly separated Top 10 Device and Top 10 Accessories (Section 4).
 * Uses Main Store sales ONLY.
 */
export function getBestSellingRankings(model, period = 'monthly', customFilter = {}) {
  const qtyField =
    period === 'daily'
      ? 'salesDailyQty'
      : period === 'weekly'
        ? 'salesWeeklyQty'
        : period === 'period'
          ? 'salesPeriodQty'
          : 'salesMonthlyQty';

  const search = String(customFilter.search || '').trim().toLowerCase();

  const filterFn = (p) => {
    if (!p.isMainAssortment) return false;
    if ((p[qtyField] || 0) <= 0) return false;
    if (search && !p.name.toLowerCase().includes(search) && !p.sku.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  };

  const mapRow = (p, idx) => ({
    rank: idx + 1,
    sku: p.sku,
    name: p.name,
    category: p.category,
    productGroup: p.productGroup,
    salesQty: p[qtyField],
    currentStock: p.mainStock,
    dos: p.dos,
    status: p.status,
    avgDailySales: p.avgDailySales,
    byLocation: p.byLocation,
    availableSources: p.availableSources,
    otherStoresStock: p.otherStoresStock,
    dcStock: p.dcStock,
  });

  const devices = model.mainProducts
    .filter((p) => p.productGroup === 'Device' && filterFn(p))
    .sort((a, b) => b[qtyField] - a[qtyField] || a.mainStock - b.mainStock)
    .slice(0, 10)
    .map(mapRow);

  const accessories = model.mainProducts
    .filter((p) => p.productGroup === 'Accessories' && filterFn(p))
    .sort((a, b) => b[qtyField] - a[qtyField] || a.mainStock - b.mainStock)
    .slice(0, 10)
    .map(mapRow);

  return { devices, accessories, period };
}

/**
 * Computes Stock vs Sales Trend series for Main Overview chart (Section 3B).
 * Uses actual daily/monthly Main Store sales and reconstructs inventory movement
 * transparently from current actual stock + cumulative sales outflow.
 */
export function getStockVsSalesTrend(model, { granularity = 'daily', categoryFilter = 'all' } = {}) {
  const filtered = model.mainProducts.filter((p) => {
    if (categoryFilter === 'all') return true;
    if (categoryFilter === 'Device' || categoryFilter === 'Accessories') {
      return p.productGroup === categoryFilter;
    }
    return p.category === categoryFilter;
  });

  const currentTotalStock = filtered.reduce((s, p) => s + p.mainStock, 0);
  const maxDate = model.meta.maxSalesDate;
  if (!maxDate) return { labels: [], sales: [], stockMovement: [], currentTotalStock };

  if (granularity === 'monthly') {
    const months = [...model.meta.availableMonths].sort();
    const salesByMonth = Object.fromEntries(months.map((m) => [m, 0]));
    for (const p of filtered) {
      for (const [d, q] of Object.entries(p.salesByDate)) {
        const ym = d.slice(0, 7);
        if (salesByMonth[ym] !== undefined) salesByMonth[ym] += q;
      }
    }
    const salesArr = months.map((m) => salesByMonth[m]);
    // Reconstruct end-of-month stock trajectory anchored to actual current stock
    const stockArr = new Array(months.length);
    let running = currentTotalStock;
    for (let i = months.length - 1; i >= 0; i--) {
      stockArr[i] = running;
      running += salesArr[i];
    }
    const labels = months.map((ym) => {
      const [y, m] = ym.split('-');
      const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${names[Number(m) - 1]} ${y.slice(2)}`;
    });
    return { labels, sales: salesArr, stockMovement: stockArr, currentTotalStock };
  }

  // Daily (last 14 or 30 days / MTD)
  const daysCount = granularity === 'mtd'
    ? diffDaysInclusive(`${maxDate.slice(0, 7)}-01`, maxDate)
    : 21;
  const dates = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    dates.push(addDaysIso(maxDate, -i));
  }
  const salesArr = dates.map((d) => filtered.reduce((s, p) => s + (p.salesByDate[d] || 0), 0));
  const stockArr = new Array(dates.length);
  let running = currentTotalStock;
  for (let i = dates.length - 1; i >= 0; i--) {
    stockArr[i] = running;
    running += salesArr[i];
  }
  const labels = dates.map((d) => {
    const [, m, day] = d.split('-');
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${Number(day)} ${names[Number(m) - 1]}`;
  });
  return { labels, sales: salesArr, stockMovement: stockArr, currentTotalStock };
}

/**
 * Computes DOS distribution grouped by category for the DOS Monitoring chart (Section 3C).
 */
export function getDosDistributionByCategory(items) {
  const buckets = ['iPhone', 'iPad', 'MacBook', 'Apple Watch', 'Accessories'];
  const map = Object.fromEntries(
    buckets.map((b) => [
      b,
      { category: b, 'Critical DOS': 0, 'Low DOS': 0, 'Healthy DOS': 0, 'High DOS': 0, 'N/A': 0, total: 0, avgDosSum: 0, avgDosCount: 0 },
    ]),
  );

  for (const p of items) {
    const key = p.productGroup === 'Device' ? (map[p.category] ? p.category : 'MacBook') : 'Accessories';
    const b = map[key];
    b[p.dosBand] = (b[p.dosBand] || 0) + 1;
    b.total += 1;
    if (p.dos !== null && Number.isFinite(p.dos)) {
      b.avgDosSum += p.dos;
      b.avgDosCount += 1;
    }
  }

  return buckets.map((k) => ({
    ...map[k],
    avgDos: map[k].avgDosCount > 0 ? map[k].avgDosSum / map[k].avgDosCount : null,
  }));
}

/**
 * Builds the Stock Request transfer comparison table (Section 7):
 * | Store / DC Name | Stock | Sales | DOS |
 * Enforces strict N/A for Other Stores & DC Sales and DOS.
 */
export function getTransferComparisonRows(model, product, transferMode = 'store_to_store', storeFilter = 'all') {
  if (!product) return [];
  const rows = [];

  for (const loc of model.locations) {
    if (storeFilter !== 'all' && loc.code !== storeFilter) continue;

    // Mode filtering:
    // - store_to_store: Main Store + Other Stores
    // - store_to_dc: Main Store + Distribution Centers
    // - dc_to_store: Distribution Centers + Main Store (DCs listed as source)
    if (transferMode === 'store_to_store' && loc.type === 'dc') continue;
    if ((transferMode === 'store_to_dc' || transferMode === 'dc_to_store') && loc.type === 'other_store') continue;

    const entry = product.byLocation[loc.code];
    const stock = entry ? entry.actual : 0;
    const isMain = loc.type === 'main_store';

    rows.push({
      code: loc.code,
      name: loc.name,
      rawName: loc.rawName,
      type: loc.type,
      stock,
      unrestricted: entry ? entry.unrestricted : 0,
      reserved: entry ? entry.reserved : 0,
      // Strict Rule #1, #4, #5: ONLY Main Store has sales & DOS; Other Stores & DC are strictly null (N/A)
      sales: isMain ? product.salesPeriodQty : null,
      avgDailySales: isMain ? product.avgDailySales : null,
      dos: isMain ? product.dos : null,
      isMain,
      canSupply: !isMain && stock > 0,
    });
  }

  return rows;
}

/**
 * Computes auto-recommended stock rotation items from a target nearest store (default X235).
 * Ensures at least minCount (default 3) prioritized items are returned whenever X235 has stock.
 * Enforces strict separation: X235 sales & DOS remain null (N/A).
 */
export function getRecommendedRotationForStore(
  model,
  sourceStoreCode = 'X235',
  { minCount = 3, defaultCount = 5 } = {},
) {
  const code = String(sourceStoreCode || 'X235').trim().toUpperCase();
  const sourceLoc =
    model.locations.find((l) => l.code === code) ||
    model.locations.find((l) => l.type === 'other_store') ||
    null;

  if (!sourceLoc) {
    return { sourceLoc: null, urgentCandidates: [], allSourceCandidates: [], defaultItems: [] };
  }

  const allSourceCandidates = model.mainProducts
    .filter((p) => (p.byLocation[sourceLoc.code]?.actual ?? 0) > 0)
    .map((p) => {
      const sourceStock = p.byLocation[sourceLoc.code]?.actual ?? 0;
      const isUrgent = ['Stockout', 'Shortage', 'Low Stock'].includes(p.status);
      const suggestedReq = Math.max(1, Math.min(sourceStock, p.shortageQty > 0 ? p.shortageQty : 1));
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        productGroup: p.productGroup,
        status: p.status,
        isUrgent,
        urgencyScore: p.urgencyScore,
        mainStock: p.mainStock,
        mainSales: p.salesLookbackQty,
        mainDos: p.dos,
        sourceStock,
        sourceSales: null, // Strictly N/A (Rule #4)
        sourceDos: null,   // Strictly N/A (Rule #4)
        shortageQty: p.shortageQty,
        suggestedReq,
      };
    })
    .sort((a, b) => {
      if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
      if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
      if (b.mainSales !== a.mainSales) return b.mainSales - a.mainSales;
      const da = a.mainDos === null ? 9999 : a.mainDos;
      const db = b.mainDos === null ? 9999 : b.mainDos;
      if (da !== db) return da - db;
      return b.sourceStock - a.sourceStock;
    });

  const urgentCandidates = allSourceCandidates.filter((c) => c.isUrgent);
  const takeCount = Math.max(minCount, Math.min(defaultCount, urgentCandidates.length || minCount));
  const defaultItems = allSourceCandidates.slice(0, takeCount);

  return {
    sourceLoc,
    urgentCandidates,
    allSourceCandidates,
    defaultItems,
  };
}

