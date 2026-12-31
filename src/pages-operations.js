/**
 * Pages 4–7 Renderers:
 *  4. Stock Rotation (Stock Rotation & Replenishment — Stockout / Shortage / Overstock)
 *  5. Stock Request (Inter-Store & DC Transfer + Request History)
 *  6. Store & DC (3-Zone Store/DC Stock Availability & Cross-Location Matrix)
 *  7. Settings (Configurable DOS Thresholds, Data Source, Weather Location)
 */
import { ICONS } from './icons.js';
import { WEATHER_PRESETS } from './config.js';
import {
  escapeHtml,
  fmtInt,
  fmtDec,
  fmtDos,
  fmtNullableInt,
  fmtTimestamp,
  statusBadge,
  actionBadge,
  requestStatusBadge,
} from './ui-helpers.js';
import { getTransferComparisonRows, getRecommendedRotationForStore } from './data-engine.js';
import { mergeRefreshLogs } from './sync-log-store.js';

/* ============================================================================
   PAGE 4 — STOCK ROTATION & SHORTAGE ANALYSIS
   ============================================================================ */
export function renderRotationPage(state) {
  const { model, ui, settings } = state;
  const rState = ui.rotation;

  const stockoutAll = model.mainProducts
    .filter((p) => p.status === 'Stockout')
    .sort((a, b) => b.salesLookbackQty - a.salesLookbackQty || b.salesAllQty - a.salesAllQty);

  const shortageAll = model.mainProducts
    .filter((p) => p.status === 'Shortage' || p.status === 'Low Stock')
    .sort((a, b) => b.shortageQty - a.shortageQty || (a.dos ?? 999) - (b.dos ?? 999));

  const overstockAll = model.mainProducts
    .filter((p) => p.status === 'Overstock')
    .sort((a, b) => b.overstockQty - a.overstockQty || b.mainStock - a.mainStock);

  const actionableFromArea = [...stockoutAll, ...shortageAll].filter((p) => p.availableSources.length > 0).length;

  const activeRows = getFilteredRotationRows(model, ui);

  return `
    <section class="kpi-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      <div class="kpi-card" data-rot-tab="stockout" style="${rState.tab === 'stockout' ? 'border-color:var(--stockout-fg)' : ''}">
        <div class="kpi-top"><span class="kpi-label">A. Stockout Products</span><span class="badge badge-stockout">Stock = 0</span></div>
        <div class="kpi-value tabular-nums" style="color:var(--stockout-fg)">${fmtInt(stockoutAll.length)}</div>
        <div class="kpi-foot"><span>${fmtInt(stockoutAll.filter((p) => p.availableSources.length > 0).length)} available at Area/DC</span></div>
      </div>

      <div class="kpi-card" data-rot-tab="shortage" style="${rState.tab === 'shortage' ? 'border-color:var(--shortage-fg)' : ''}">
        <div class="kpi-top"><span class="kpi-label">B. Shortage &amp; Low DOS</span><span class="badge badge-shortage">DOS &lt; ${settings.dosThresholds.low}d</span></div>
        <div class="kpi-value tabular-nums" style="color:var(--shortage-fg)">${fmtInt(shortageAll.length)}</div>
        <div class="kpi-foot"><span>Target DOS: ${settings.dosThresholds.target}d</span></div>
      </div>

      <div class="kpi-card" data-rot-tab="overstock" style="${rState.tab === 'overstock' ? 'border-color:var(--overstock-fg)' : ''}">
        <div class="kpi-top"><span class="kpi-label">C. Overstock Products</span><span class="badge badge-overstock">&gt; ${settings.dosThresholds.overstock}d</span></div>
        <div class="kpi-value tabular-nums" style="color:var(--overstock-fg)">${fmtInt(overstockAll.length)}</div>
        <div class="kpi-foot"><span>Potential rotation source</span></div>
      </div>

      <div class="kpi-card" data-nav-page="request">
        <div class="kpi-top"><span class="kpi-label">Ready to Transfer</span><span class="badge badge-blue">Area / DC Stock</span></div>
        <div class="kpi-value tabular-nums" style="color:var(--blue-600)">${fmtInt(actionableFromArea)}</div>
        <div class="kpi-foot"><span>Stockout/Shortage with area stock</span></div>
      </div>
    </section>

    <article class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stock Rotation &amp; Replenishment</h2>
          <p class="card-subtitle">
            Rekomendasi rotasi menggunakan data stok aktual toko lain &amp; DC (tanpa estimasi sales/DOS toko lain) · Target DOS: ${settings.dosThresholds.target} hari
          </p>
        </div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-export="rotation-csv">${ICONS.download} CSV</button>
          <button class="btn btn-primary btn-sm" data-export="rotation-xlsx">${ICONS.download} Export Excel</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="segmented" role="tablist">
          <button data-rot-tab="stockout" class="${rState.tab === 'stockout' ? 'active' : ''}">Stockout (${fmtInt(stockoutAll.length)})</button>
          <button data-rot-tab="shortage" class="${rState.tab === 'shortage' ? 'active' : ''}">Shortage &amp; Low (${fmtInt(shortageAll.length)})</button>
          <button data-rot-tab="overstock" class="${rState.tab === 'overstock' ? 'active' : ''}">Overstock (${fmtInt(overstockAll.length)})</button>
        </div>

        <div class="filter-group">
          <input id="rot-search" class="input" type="search" placeholder="Search SKU or product…" value="${escapeHtml(rState.search)}" style="width:210px" />
          <select id="rot-group" class="select">
            <option value="all" ${rState.group === 'all' ? 'selected' : ''}>All Groups</option>
            <option value="Device" ${rState.group === 'Device' ? 'selected' : ''}>Device</option>
            <option value="Accessories" ${rState.group === 'Accessories' ? 'selected' : ''}>Accessories</option>
          </select>
          <select id="rot-action" class="select">
            <option value="all" ${rState.action === 'all' ? 'selected' : ''}>All Actions</option>
            <option value="Request from DC" ${rState.action === 'Request from DC' ? 'selected' : ''}>Request from DC</option>
            <option value="Request from Other Store" ${rState.action === 'Request from Other Store' ? 'selected' : ''}>Request from Other Store</option>
            <option value="Replenishment Required" ${rState.action === 'Replenishment Required' ? 'selected' : ''}>Replenishment Required</option>
            <option value="Stock Rotation" ${rState.action === 'Stock Rotation' ? 'selected' : ''}>Stock Rotation</option>
          </select>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table compact">
          <thead>
            <tr>
              <th>Product Name</th>
              <th>Category</th>
              <th class="num">Stock</th>
              <th class="num">Sales / ADS</th>
              <th class="num">DOS</th>
              <th class="num">Req.</th>
              <th class="num">${rState.tab === 'overstock' ? 'Excess' : 'Short'}</th>
              <th>Area / DC Source</th>
              <th>Recommended Action</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${
              activeRows.length === 0
                ? `<tr><td colspan="10"><div class="empty-state"><h4>Tidak ada produk pada kategori ini</h4><p>Coba ubah filter atau tab Stockout / Shortage / Overstock.</p></div></td></tr>`
                : activeRows
                    .slice(0, 80)
                    .map(
                      (p) => `
                  <tr class="clickable" data-open-product="${escapeHtml(p.sku)}">
                    <td>
                      <div class="product-cell-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
                      <div class="product-cell-sku">${escapeHtml(p.sku)}</div>
                    </td>
                    <td><span class="badge badge-no-dot ${p.productGroup === 'Device' ? 'badge-blue' : 'badge-na'}">${escapeHtml(p.category)}</span></td>
                    <td class="num"><strong>${fmtInt(p.mainStock)}</strong></td>
                    <td class="num">
                      <strong>${fmtInt(p.salesLookbackQty)}</strong>
                      <div style="font-size:10.5px;color:var(--text-muted)">${p.avgDailySales !== null ? `${fmtDec(p.avgDailySales, 2)}/d` : 'ADS: N/A'}</div>
                    </td>
                    <td class="num">${fmtDos(p.dos)}</td>
                    <td class="num">${fmtNullableInt(p.requiredStock)}</td>
                    <td class="num" style="font-weight:700;color:${rState.tab === 'overstock' ? 'var(--overstock-fg)' : 'var(--stockout-fg)'}">
                      ${fmtInt(rState.tab === 'overstock' ? p.overstockQty : p.shortageQty)}
                    </td>
                    <td>
                      ${
                        p.availableSources.length
                          ? p.availableSources
                              .slice(0, 2)
                              .map(
                                (s) =>
                                  `<div style="font-size:11.5px;white-space:nowrap"><strong>${escapeHtml(s.code)}</strong>: ${fmtInt(s.stock)}</div>`,
                              )
                              .join('')
                          : '<span style="font-size:11.5px;color:var(--text-muted)">No stock</span>'
                      }
                    </td>
                    <td>${actionBadge(p.recommendedAction)}</td>
                    <td style="text-align:right">
                      <button class="btn btn-soft btn-sm" data-quick-request="${escapeHtml(p.sku)}">Request</button>
                    </td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </article>
  `;
}

export function getFilteredRotationRows(model, ui) {
  const rState = ui.rotation;
  const q = String(rState.search || ui.globalSearch || '').trim().toLowerCase();

  let base;
  if (rState.tab === 'stockout') {
    base = model.mainProducts.filter((p) => p.status === 'Stockout');
  } else if (rState.tab === 'overstock') {
    base = model.mainProducts.filter((p) => p.status === 'Overstock');
  } else {
    base = model.mainProducts.filter((p) => p.status === 'Shortage' || p.status === 'Low Stock');
  }

  return base
    .filter((p) => {
      if (rState.group !== 'all' && p.productGroup !== rState.group) return false;
      if (rState.action !== 'all' && p.recommendedAction !== rState.action) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      if (rState.tab === 'overstock') return b.overstockQty - a.overstockQty || b.mainStock - a.mainStock;
      return b.urgencyScore - a.urgencyScore;
    });
}

/* ============================================================================
   PAGE 5 — STOCK REQUEST (INTER-STORE & DC TRANSFER)
   ============================================================================ */
export function renderRequestPage(state) {
  const { model, ui, requests } = state;
  const rq = ui.request;

  // Auto-rotation focuses on nearest store X235; other stores/DC can be checked manually below
  const sourceCode = rq.templateSourceCode || 'X235';
  const rec = getRecommendedRotationForStore(model, sourceCode, { minCount: 3, defaultCount: 5 });
  const mainLoc = model.locations.find((l) => l.type === 'main_store') || model.locations[0];
  const sourceLoc = rec.sourceLoc || model.locations.find((l) => l.code === 'X235') || model.locations[1];

  const store1Label = `${mainLoc?.name || model.meta.mainStoreName} (${mainLoc?.code || model.meta.mainStoreCode})`;
  const store2Label = `${sourceLoc?.name || sourceCode} (${sourceLoc?.code || sourceCode})`;

  // Resolve draft items in the email template (editable REQ qty)
  const draftItems = (rq.draftItems || [])
    .map((d) => {
      const p = model.products.find((x) => x.sku === d.sku);
      if (!p) return null;
      const srcStock = p.byLocation[sourceLoc?.code || 'X235']?.actual ?? 0;
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        status: p.status,
        mainStock: p.mainStock,
        mainSales: p.salesLookbackQty,
        mainDos: p.dos,
        sourceStock: srcStock,
        sourceSales: null, // Strictly N/A
        sourceDos: null,   // Strictly N/A
        reqQty: Math.max(1, Math.min(Math.max(1, srcStock), Number(d.reqQty) || 1)),
      };
    })
    .filter(Boolean);

  const selectedSkuSet = new Set(draftItems.map((i) => i.sku));
  const addableCandidates = rec.allSourceCandidates.filter((c) => !selectedSkuSet.has(c.sku));
  const meetsMin3 = draftItems.length >= 3;

  // Determine target stores / DCs shown based on transfer mode + store filter
  const targetLocations = model.locations.filter((loc) => {
    if (loc.type === 'main_store') return false;
    if (rq.mode === 'store_to_store' && loc.type === 'dc') return false;
    if ((rq.mode === 'store_to_dc' || rq.mode === 'dc_to_store') && loc.type === 'other_store') return false;
    if (rq.storeFilter !== 'all' && loc.code !== rq.storeFilter) return false;
    return true;
  });

  // Manual check full list of items for selected group/category (no per-type dropdown needed!)
  const q = String(rq.search || ui.globalSearch || '').trim().toLowerCase();
  const getTargetStockSum = (p) =>
    targetLocations.reduce((sum, loc) => sum + (p.byLocation[loc.code]?.actual ?? 0), 0);

  const manualList = model.products
    .filter((p) => {
      if (rq.category !== 'all') {
        if (rq.category === 'Device' && p.productGroup !== 'Device') return false;
        else if (rq.category === 'Accessories' && p.productGroup !== 'Accessories') return false;
        else if (!['Device', 'Accessories'].includes(rq.category) && p.category !== rq.category) return false;
      }
      if (rq.onlyAvailable && getTargetStockSum(p) <= 0) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const sa = getTargetStockSum(a);
      const sb = getTargetStockSum(b);
      if (rq.stockSort === 'asc') return sa - sb || a.mainStock - b.mainStock;
      if (rq.stockSort === 'main_asc') return a.mainStock - b.mainStock || sb - sa;
      return sb - sa || b.urgencyScore - a.urgencyScore;
    });

  const manualPageSize = 30;
  const manualTotalPages = Math.max(1, Math.ceil(manualList.length / manualPageSize));
  const manualPage = Math.min(Math.max(1, rq.manualPage || 1), manualTotalPages);
  const manualPageRows = manualList.slice((manualPage - 1) * manualPageSize, manualPage * manualPageSize);

  const filteredHistory =
    rq.historyStatus === 'all' ? requests : requests.filter((r) => r.status === rq.historyStatus);

  return `
    <!-- 1. Auto-Recommended Rotation & Email-Ready Request Template (Nearest Store X235) -->
    <article class="card" style="margin-bottom:18px">
      <div class="card-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
            <h2 class="card-title">Create Stock Request — Template Email (Auto-Rotasi X235)</h2>
            <span class="badge ${meetsMin3 ? 'badge-healthy' : 'badge-shortage'}">
              ${draftItems.length} Item dipilih · ${meetsMin3 ? 'Min. 3 Terpenuhi ✓' : 'Minimal 3 Stock'}
            </span>
          </div>
          <p class="card-subtitle">
            Prioritas rotasi otomatis dari toko terdekat <strong>${escapeHtml(store2Label)}</strong> (${fmtInt(rec.urgentCandidates.length)} SKU Stockout/Shortage tersedia di X235).
            Generate langsung ke <strong>Excel (.xlsx)</strong> atau <strong>PNG</strong> siap kirim email.
          </p>
        </div>
        <div class="filter-group">
          <button id="btn-export-req-xlsx" class="btn btn-primary btn-sm" ${!meetsMin3 ? 'disabled title="Pilih minimal 3 stock untuk rotasi"' : ''}>
            ${ICONS.download} Export Excel (.xlsx)
          </button>
          <button id="btn-export-req-png" class="btn btn-soft btn-sm" ${!meetsMin3 ? 'disabled title="Pilih minimal 3 stock untuk rotasi"' : ''}>
            ${ICONS.download} Export PNG
          </button>
          <button id="btn-copy-req-png" class="btn btn-secondary btn-sm" ${!meetsMin3 ? 'disabled title="Pilih minimal 3 stock untuk rotasi"' : ''}>
            Copy PNG
          </button>
          <button id="btn-save-req-batch" class="btn btn-secondary btn-sm" ${!meetsMin3 ? 'disabled title="Pilih minimal 3 stock untuk rotasi"' : ''}>
            ${ICONS.plus} Save to History
          </button>
        </div>
      </div>

      <!-- Template Controls: Add SKU from X235, Reset Auto Top 5, Open Modal -->
      <div class="filter-bar">
        <div class="filter-group" style="flex:1">
          <select id="req-add-sku-select" class="select" style="max-width:420px;flex:1" aria-label="Tambah SKU dari X235">
            <option value="">+ Tambah produk yang tersedia di ${escapeHtml(sourceCode)}…</option>
            ${addableCandidates
              .slice(0, 120)
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.sku)}">${c.isUrgent ? '[URGENT] ' : ''}${escapeHtml(c.name)} — X089: ${c.mainStock} | ${escapeHtml(sourceCode)}: ${c.sourceStock}</option>`,
              )
              .join('')}
          </select>
          <button id="btn-add-draft-sku" class="btn btn-soft btn-sm">Tambah ke Template</button>
        </div>
        <div class="filter-group">
          <button id="btn-autofill-x235" class="btn btn-secondary btn-sm">Auto-Fill Rekomendasi X235</button>
          <button id="btn-open-request-modal" class="btn btn-primary btn-sm" data-open-template-modal="true">
            ${ICONS.plus} Create Stock Request
          </button>
        </div>
      </div>

      <!-- Exact Live Email Template Preview (Black 2-Row Merged Header + Green #92D050 REQ) -->
      <div class="email-template-wrap">
        <table class="email-template-table" aria-label="Email Stock Request Template Preview">
          <thead>
            <tr>
              <th rowspan="2" style="width:36%">Article Description</th>
              <th colspan="3">${escapeHtml(store1Label)}</th>
              <th colspan="3">${escapeHtml(store2Label)}</th>
              <th rowspan="2" class="req-col">REQ</th>
              <th rowspan="2" class="action-col" title="Hapus baris">×</th>
            </tr>
            <tr>
              <th>Stock</th>
              <th>Sales</th>
              <th>Dos</th>
              <th>Stock</th>
              <th>Sales</th>
              <th>Dos</th>
            </tr>
          </thead>
          <tbody>
            ${
              draftItems.length === 0
                ? `<tr><td colspan="9" style="padding:24px;color:var(--text-muted)">Belum ada produk di template. Klik <strong>Auto-Fill Rekomendasi X235</strong> atau tambah produk di atas.</td></tr>`
                : draftItems
                    .map(
                      (it) => `
                  <tr>
                    <td>
                      <div style="font-weight:650">${escapeHtml(it.name)}</div>
                      <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(it.sku)} · ${escapeHtml(it.category)} · ${escapeHtml(it.status)}</div>
                    </td>
                    <td><strong>${fmtInt(it.mainStock)}</strong></td>
                    <td>${fmtInt(it.mainSales)}</td>
                    <td>${it.mainDos !== null ? fmtDec(it.mainDos, 1) : '<span class="na-text">N/A</span>'}</td>
                    <td><strong style="color:var(--healthy-fg)">${fmtInt(it.sourceStock)}</strong></td>
                    <td><span class="na-text">N/A</span></td>
                    <td><span class="na-text">N/A</span></td>
                    <td class="req-col">
                      <input
                        type="number"
                        class="req-qty-input"
                        min="1"
                        max="${Math.max(1, it.sourceStock)}"
                        value="${it.reqQty}"
                        data-draft-qty="${escapeHtml(it.sku)}"
                        aria-label="REQ quantity for ${escapeHtml(it.name)}"
                      />
                    </td>
                    <td>
                      <button class="btn-remove-row" data-remove-draft="${escapeHtml(it.sku)}" title="Hapus dari template">×</button>
                    </td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:11.5px;color:var(--text-muted);flex-wrap:wrap;gap:8px">
        <span>* Kolom <strong>Sales</strong> &amp; <strong>Dos</strong> pada ${escapeHtml(sourceCode)} ditampilkan <strong>N/A</strong> sesuai aturan data (hanya stok aktual yang tersedia).</span>
        <span>Total REQ: <strong style="color:var(--text-primary)">${fmtInt(draftItems.reduce((s, i) => s + i.reqQty, 0))} unit</strong> dari ${draftItems.length} SKU</span>
      </div>
    </article>

    <!-- 2. Manual Stock Check — Direct Group List for Other Stores & Distribution Centers -->
    <div class="card" style="margin-bottom:18px">
      <div class="card-header">
        <div>
          <h2 class="card-title">Cek Manual Stok Toko Lain &amp; Distribution Center</h2>
          <p class="card-subtitle">
            Pilih grup produk (iPhone, iPad, MacBook, Apple Watch, Accessories) untuk langsung menampilkan seluruh list item beserta stok di <strong>${escapeHtml(targetLocations.map((l) => l.code).join(', ') || 'Toko/DC')}</strong> · Sales &amp; DOS toko lain/DC selalu <strong>N/A</strong>
          </p>
        </div>
        <div class="segmented" role="group" aria-label="Transfer Mode">
          <button data-req-mode="store_to_store" class="${rq.mode === 'store_to_store' ? 'active' : ''}">Store to Store</button>
          <button data-req-mode="store_to_dc" class="${rq.mode === 'store_to_dc' ? 'active' : ''}">Store to DC</button>
          <button data-req-mode="dc_to_store" class="${rq.mode === 'dc_to_store' ? 'active' : ''}">DC to Store</button>
        </div>
      </div>

      <!-- Direct Category / Device Group Pills (No per-product dropdown!) -->
      <div class="filter-bar" style="margin-bottom:12px">
        <div class="segmented" role="group" aria-label="Product Group Filter" style="flex-wrap:wrap">
          ${[
            { val: 'Device', label: 'All Device' },
            { val: 'iPhone', label: 'iPhone' },
            { val: 'iPad', label: 'iPad' },
            { val: 'MacBook', label: 'MacBook' },
            { val: 'Apple Watch', label: 'Apple Watch' },
            { val: 'Accessories', label: 'Accessories' },
            { val: 'all', label: 'All' },
          ]
            .map(
              (g) =>
                `<button data-req-cat="${g.val}" class="${rq.category === g.val ? 'active' : ''}">${g.label}</button>`,
            )
            .join('')}
        </div>

        <div class="filter-group">
          <button id="btn-req-only-avail" class="btn btn-sm ${rq.onlyAvailable ? 'btn-primary' : 'btn-secondary'}">
            ${rq.onlyAvailable ? '✓ Ada Stok di Toko/DC' : 'Tampilkan Ada Stok Saja'}
          </button>
        </div>
      </div>

      <!-- Search, Store Filter & Sort -->
      <div class="filter-bar">
        <div class="filter-group" style="flex:1">
          <input id="req-search" class="input" type="search" placeholder="Filter nama produk atau SKU di dalam grup ini…" value="${escapeHtml(rq.search)}" style="width:290px" />
          <span style="font-size:12px;color:var(--text-muted)"><strong>${fmtInt(manualList.length)}</strong> item ditemukan</span>
        </div>

        <div class="filter-group">
          <select id="req-store-filter" class="select" aria-label="Filter Store or DC">
            <option value="all" ${rq.storeFilter === 'all' ? 'selected' : ''}>All Target (${rq.mode === 'store_to_store' ? 'X235 & X148' : 'BI42 & BI07'})</option>
            ${model.locations
              .filter((l) => {
                if (l.type === 'main_store') return false;
                if (rq.mode === 'store_to_store') return l.type === 'other_store';
                return l.type === 'dc';
              })
              .map((l) => `<option value="${escapeHtml(l.code)}" ${rq.storeFilter === l.code ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.name)}</option>`)
              .join('')}
          </select>
          <select id="req-stock-sort" class="select" aria-label="Sort by Stock">
            <option value="desc" ${rq.stockSort === 'desc' ? 'selected' : ''}>Sort Target Stock: High → Low</option>
            <option value="asc" ${rq.stockSort === 'asc' ? 'selected' : ''}>Sort Target Stock: Low → High</option>
            <option value="main_asc" ${rq.stockSort === 'main_asc' ? 'selected' : ''}>Sort Main Stock: Kosong Dulu</option>
          </select>
        </div>
      </div>

      ${
        manualPageRows.length === 0
          ? `<div class="empty-state"><h4>Tidak ada produk yang cocok</h4><p>Coba ubah filter grup, kata kunci pencarian, atau nonaktifkan filter "Ada Stok Saja".</p></div>`
          : `<div class="table-scroll">
               <table class="data-table compact">
                 <thead>
                   <tr>
                     <th>Article Description</th>
                     <th class="num">${escapeHtml(model.meta.mainStoreCode)} Stock</th>
                     <th class="num">${escapeHtml(model.meta.mainStoreCode)} Sales</th>
                     <th class="num">${escapeHtml(model.meta.mainStoreCode)} DOS</th>
                     ${targetLocations
                       .map(
                         (loc) =>
                           `<th class="num" title="${escapeHtml(loc.rawName)}">${escapeHtml(loc.code)} Stock<div style="font-size:9.5px;font-weight:500;text-transform:none">Sales/DOS: N/A</div></th>`,
                       )
                       .join('')}
                     <th style="text-align:right">Quick Request</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${manualPageRows
                     .map((p) => {
                       const actionButtons = targetLocations
                         .filter((loc) => (p.byLocation[loc.code]?.actual ?? 0) > 0)
                         .map((loc) => {
                           if (loc.code === 'X235') {
                             const inX235 = selectedSkuSet.has(p.sku);
                             return inX235
                               ? `<button class="btn btn-sm" style="background:var(--healthy-bg);color:var(--healthy-fg)" data-add-to-draft="${escapeHtml(p.sku)}" title="Sudah masuk template X235">✓ X235</button>`
                               : `<button class="btn btn-soft btn-sm" data-add-to-draft="${escapeHtml(p.sku)}" title="Tampung ke Template Auto-Rotasi X235">+ X235</button>`;
                           }
                           const qList = state.manualQueues?.[loc.code] || [];
                           const inQueue = qList.some((qItem) => qItem.sku === p.sku);
                           return inQueue
                             ? `<button class="btn btn-sm" style="background:var(--healthy-bg);color:var(--healthy-fg)" data-stage-manual-sku="${escapeHtml(p.sku)}" data-stage-source="${escapeHtml(loc.code)}" title="Sudah ditampung di Keranjang ${escapeHtml(loc.code)} (klik untuk lihat)">✓ ${escapeHtml(loc.code)}</button>`
                             : `<button class="btn btn-secondary btn-sm" data-stage-manual-sku="${escapeHtml(p.sku)}" data-stage-source="${escapeHtml(loc.code)}" title="Tampung ke Keranjang Request ${escapeHtml(loc.code)}">+ Req ${escapeHtml(loc.code)}</button>`;
                         });
                       return `
                         <tr class="clickable" data-open-product="${escapeHtml(p.sku)}">
                           <td>
                             <div class="product-cell-name" style="max-width:290px" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
                             <div class="product-cell-sku" style="display:flex;align-items:center;gap:6px;margin-top:2px">
                               <span>${escapeHtml(p.sku)} · ${escapeHtml(p.category)}</span>
                               ${statusBadge(p.status)}
                             </div>
                           </td>
                           <td class="num">${p.mainStock === 0 ? `<span class="stock-zero-pill">0</span>` : `<strong>${fmtInt(p.mainStock)}</strong>`}</td>
                           <td class="num">${fmtInt(p.salesLookbackQty)}</td>
                           <td class="num">${fmtDos(p.dos)}</td>
                           ${targetLocations
                             .map((loc) => {
                               const qty = p.byLocation[loc.code]?.actual ?? 0;
                               return `<td class="num">${
                                 qty > 0
                                   ? `<span class="stock-avail-pill">${fmtInt(qty)}</span>`
                                   : `<span style="color:var(--text-muted)">0</span>`
                               }</td>`;
                             })
                             .join('')}
                           <td style="text-align:right;white-space:nowrap">
                             ${
                               actionButtons.length
                                 ? `<div style="display:inline-flex;gap:5px">${actionButtons.join('')}</div>`
                                 : `<span class="badge badge-na badge-no-dot">Out of Stock</span>`
                             }
                           </td>
                         </tr>
                       `;
                     })
                     .join('')}
                 </tbody>
               </table>
             </div>
             <div class="pagination-bar">
               <div>Menampilkan ${(manualPage - 1) * manualPageSize + 1}–${Math.min(manualPage * manualPageSize, manualList.length)} dari ${fmtInt(manualList.length)} item</div>
               <div class="filter-group">
                 <button class="btn btn-secondary btn-sm" data-req-manual-page="${manualPage - 1}" ${manualPage <= 1 ? 'disabled' : ''}>Previous</button>
                 <span style="font-weight:600">Page ${manualPage} / ${manualTotalPages}</span>
                 <button class="btn btn-secondary btn-sm" data-req-manual-page="${manualPage + 1}" ${manualPage >= manualTotalPages ? 'disabled' : ''}>Next</button>
               </div>
             </div>`
      }
    </div>

    <!-- 2B. Keranjang Request Manual (Staging Queue -> 1 Unified Table & 1x Download) -->
    ${renderManualStagingCard(state, model, mainLoc)}

    <!-- 3. Request History -->
    <article class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stock Request History</h2>
          <p class="card-subtitle">Pantau seluruh status permintaan transfer stok (Pending · Approved · Rejected · Completed)</p>
        </div>
        <div class="filter-group">
          <select id="req-history-status" class="select" style="height:34px;font-size:12px">
            <option value="all" ${rq.historyStatus === 'all' ? 'selected' : ''}>All Statuses (${requests.length})</option>
            <option value="Pending" ${rq.historyStatus === 'Pending' ? 'selected' : ''}>Pending</option>
            <option value="Approved" ${rq.historyStatus === 'Approved' ? 'selected' : ''}>Approved</option>
            <option value="Rejected" ${rq.historyStatus === 'Rejected' ? 'selected' : ''}>Rejected</option>
            <option value="Completed" ${rq.historyStatus === 'Completed' ? 'selected' : ''}>Completed</option>
          </select>
          <button class="btn btn-secondary btn-sm" data-export="requests-csv">${ICONS.download} CSV</button>
          <button class="btn btn-soft btn-sm" data-export="requests-xlsx">${ICONS.download} Excel</button>
        </div>
      </div>

      ${
        filteredHistory.length === 0
          ? `<div class="empty-state">
               <h4>Belum ada Stock Request</h4>
               <p>Klik tombol <strong>+ Req</strong> pada produk di atas untuk menampung permintaan rotasi stok ke dalam satu tabel.</p>
             </div>`
          : `<div class="table-scroll">
               <table class="data-table">
                 <thead>
                   <tr>
                     <th>Request ID</th>
                     <th>Date</th>
                     <th>Product</th>
                     <th>Route</th>
                     <th class="num">Avail</th>
                     <th class="num">Req Qty</th>
                     <th>Notes</th>
                     <th>Status</th>
                     <th>Download Table</th>
                     <th style="text-align:right">Update Status</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${filteredHistory
                     .map((r) => {
                       const batchCount = r.batchId
                         ? requests.filter((x) => x.batchId === r.batchId).length
                         : 1;
                       return `
                     <tr>
                       <td>
                         <strong>${escapeHtml(r.id)}</strong>
                         ${batchCount > 1 ? `<div style="font-size:10.5px;color:var(--blue-600);font-weight:700">Batch · ${batchCount} SKU</div>` : ''}
                       </td>
                       <td class="tabular-nums">${escapeHtml(r.requestDate)}</td>
                       <td>
                         <div class="product-cell-name">${escapeHtml(r.productName)}</div>
                         <div class="product-cell-sku">${escapeHtml(r.sku)}</div>
                       </td>
                       <td>
                         <div style="font-size:12.5px"><strong>${escapeHtml(r.sourceStoreCode)}</strong> → <strong>${escapeHtml(r.requestingStoreCode)}</strong></div>
                         <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(r.sourceStoreName)}</div>
                       </td>
                       <td class="num">${fmtInt(r.availableStock)}</td>
                       <td class="num"><strong>${fmtInt(r.requestedQty)}</strong></td>
                       <td style="max-width:160px;font-size:12px;color:var(--text-secondary)">${escapeHtml(r.notes || '—')}</td>
                       <td>${requestStatusBadge(r.status)}</td>
                       <td style="white-space:nowrap">
                         <button class="btn btn-soft btn-sm" data-req-dl-xlsx="${escapeHtml(r.id)}" title="${batchCount > 1 ? `Download 1 tabel gabungan (${batchCount} SKU)` : 'Download Excel Template'}">Excel${batchCount > 1 ? ` (${batchCount})` : ''}</button>
                         <button class="btn btn-secondary btn-sm" data-req-dl-png="${escapeHtml(r.id)}" title="${batchCount > 1 ? `Download 1 gambar gabungan (${batchCount} SKU)` : 'Download PNG Template'}">PNG</button>
                       </td>
                       <td style="text-align:right">
                         <select class="select" data-update-req-status="${escapeHtml(r.id)}" style="height:30px;font-size:12px;padding:0 8px">
                           ${['Pending', 'Approved', 'Rejected', 'Completed']
                             .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                             .join('')}
                         </select>
                       </td>
                     </tr>
                   `;
                     })
                     .join('')}
                 </tbody>
               </table>
             </div>`
      }
    </article>
  `;
}

function renderManualStagingCard(state, model, mainLoc) {
  const queues = state.manualQueues || {};
  const activeStoreCodes = Object.keys(queues).filter((code) => Array.isArray(queues[code]) && queues[code].length > 0);
  const totalQueuedAll = activeStoreCodes.reduce((sum, code) => sum + queues[code].length, 0);

  if (activeStoreCodes.length === 0) {
    return `
      <article id="manual-staging-card" class="card" style="margin-bottom:18px;border-style:dashed;border-color:var(--blue-200);background:linear-gradient(180deg,#f9fbff 0%,#ffffff 100%)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
          <div>
            <h2 class="card-title">Keranjang Request Manual — Gabungan 1 Tabel &amp; 1× Download</h2>
            <p class="card-subtitle">
              Klik tombol <strong>+ Req X148</strong>, <strong>+ Req BI42</strong>, atau <strong>+ Req BI07</strong> pada beberapa produk di tabel atas. Semua item yang Anda pilih akan tertampung dulu di sini menjadi <strong>1 tabel email yang sama</strong> dan cukup <strong>1× download</strong> (Excel / PNG) setelah selesai memilih.
            </p>
          </div>
          <span class="badge badge-na">0 SKU tertampung</span>
        </div>
      </article>
    `;
  }

  let activeCode = state.ui.request.activeManualQueueStore;
  if (!activeCode || !activeStoreCodes.includes(activeCode)) {
    activeCode = activeStoreCodes[0];
  }
  const srcLoc = model.locations.find((l) => l.code === activeCode);
  const store1Label = `${mainLoc?.name || model.meta.mainStoreName} (${mainLoc?.code || model.meta.mainStoreCode})`;
  const store2Label = `${srcLoc?.name || activeCode} (${activeCode})`;
  const todayIso = new Date().toISOString().slice(0, 10);

  const items = (queues[activeCode] || [])
    .map((entry) => {
      const p = model.products.find((x) => x.sku === entry.sku);
      if (!p) return null;
      const srcStock = p.byLocation[activeCode]?.actual ?? 0;
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        status: p.status,
        mainStock: p.mainStock,
        mainSales: p.salesLookbackQty,
        mainDos: p.dos,
        sourceStock: srcStock,
        reqQty: Math.max(1, Math.min(Math.max(1, srcStock), Number(entry.reqQty) || 1)),
      };
    })
    .filter(Boolean);

  return `
    <article id="manual-staging-card" class="card" style="margin-bottom:18px;border-color:rgba(43,127,255,0.35)">
      <div class="card-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
            <h2 class="card-title">Keranjang Request Manual — Gabungan 1 Tabel (${escapeHtml(activeCode)})</h2>
            <span class="badge badge-blue">${totalQueuedAll} SKU tertampung</span>
          </div>
          <p class="card-subtitle">
            Tambahkan sebanyak mungkin produk dari iPhone, iPad, MacBook, atau Accessories — lalu klik sekali untuk simpan ke History &amp; download seluruhnya dalam <strong>1 file tabel</strong>.
          </p>
        </div>
        <div class="filter-group">
          <button class="btn btn-primary btn-sm" data-commit-manual-queue="${escapeHtml(activeCode)}" data-commit-format="xlsx">
            ${ICONS.download} Create &amp; Download Excel (${items.length} SKU)
          </button>
          <button class="btn btn-soft btn-sm" data-commit-manual-queue="${escapeHtml(activeCode)}" data-commit-format="png">
            ${ICONS.download} Create &amp; Download PNG
          </button>
          <button class="btn btn-secondary btn-sm" data-copy-manual-queue="${escapeHtml(activeCode)}">
            Copy PNG
          </button>
          <button class="btn btn-secondary btn-sm" data-clear-manual-queue="${escapeHtml(activeCode)}">
            Kosongkan
          </button>
        </div>
      </div>

      ${
        activeStoreCodes.length > 1
          ? `<div class="filter-bar" style="margin-bottom:12px">
               <div class="segmented" role="tablist" aria-label="Pilih Toko di Keranjang Manual">
                 ${activeStoreCodes
                   .map((code) => {
                     const loc = model.locations.find((l) => l.code === code);
                     return `<button data-manual-queue-tab="${escapeHtml(code)}" class="${code === activeCode ? 'active' : ''}">${escapeHtml(code)} · ${escapeHtml(loc?.name || code)} (${queues[code].length})</button>`;
                   })
                   .join('')}
               </div>
             </div>`
          : ''
      }

      <div class="filter-bar" style="margin-bottom:12px">
        <div class="filter-group" style="flex:1">
          <input id="manual-queue-date" class="input" type="date" value="${escapeHtml(state.ui.request.manualQueueDate || todayIso)}" style="width:160px" aria-label="Request Date" />
          <input id="manual-queue-notes" class="input" type="text" value="${escapeHtml(state.ui.request.manualQueueNotes || '')}" placeholder="Catatan opsional untuk batch request ${escapeHtml(activeCode)}…" style="flex:1;min-width:240px" />
        </div>
        <button class="btn btn-secondary btn-sm" data-commit-manual-queue="${escapeHtml(activeCode)}" data-commit-format="both">
          ${ICONS.download} Download Excel + PNG
        </button>
      </div>

      <div class="email-template-wrap">
        <table class="email-template-table" aria-label="Unified Manual Stock Request Table">
          <thead>
            <tr>
              <th rowspan="2" style="width:36%">Article Description</th>
              <th colspan="3">${escapeHtml(store1Label)}</th>
              <th colspan="3">${escapeHtml(store2Label)}</th>
              <th rowspan="2" class="req-col">REQ</th>
              <th rowspan="2" class="action-col" title="Hapus baris">×</th>
            </tr>
            <tr>
              <th>Stock</th><th>Sales</th><th>Dos</th>
              <th>Stock</th><th>Sales</th><th>Dos</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (it) => `
              <tr>
                <td>
                  <div style="font-weight:650">${escapeHtml(it.name)}</div>
                  <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(it.sku)} · ${escapeHtml(it.category)} · ${escapeHtml(it.status)}</div>
                </td>
                <td><strong>${fmtInt(it.mainStock)}</strong></td>
                <td>${fmtInt(it.mainSales)}</td>
                <td>${it.mainDos !== null ? fmtDec(it.mainDos, 1) : '<span class="na-text">N/A</span>'}</td>
                <td><strong style="color:var(--healthy-fg)">${fmtInt(it.sourceStock)}</strong></td>
                <td><span class="na-text">N/A</span></td>
                <td><span class="na-text">N/A</span></td>
                <td class="req-col">
                  <input
                    type="number"
                    class="req-qty-input"
                    min="1"
                    max="${Math.max(1, it.sourceStock)}"
                    value="${it.reqQty}"
                    data-manual-queue-qty="${escapeHtml(it.sku)}"
                    data-manual-queue-store="${escapeHtml(activeCode)}"
                    aria-label="REQ quantity for ${escapeHtml(it.name)}"
                  />
                </td>
                <td>
                  <button class="btn-remove-row" data-remove-manual-queue="${escapeHtml(it.sku)}" data-manual-queue-store="${escapeHtml(activeCode)}" title="Hapus dari keranjang">×</button>
                </td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;font-size:11.5px;color:var(--text-muted);flex-wrap:wrap;gap:8px">
        <span>* Seluruh <strong>${items.length} SKU</strong> untuk <strong>${escapeHtml(activeCode)}</strong> akan digabung menjadi <strong>1 tabel &amp; 1 file</strong> saat download.</span>
        <span>Total REQ: <strong style="color:var(--text-primary)">${fmtInt(items.reduce((s, i) => s + i.reqQty, 0))} unit</strong> dari ${items.length} SKU</span>
      </div>
    </article>
  `;
}

/* ============================================================================
   PAGE 6 — STORE & DC (MULTI-LOCATION STOCK AVAILABILITY)
   ============================================================================ */
export function renderStoresPage(state) {
  const { model, ui } = state;
  const st = ui.stores;

  const mainLoc = model.locationSummaries.find((l) => l.type === 'main_store');
  const otherStores = model.locationSummaries.filter((l) => l.type === 'other_store');
  const dcs = model.locationSummaries.filter((l) => l.type === 'dc');

  const matrixRows = getFilteredStoreMatrixRows(model, ui);
  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(matrixRows.length / pageSize));
  const currentPage = Math.min(Math.max(1, st.page), totalPages);
  const pageRows = matrixRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return `
    <!-- 3-Zone Visual Separation: Main Store | Other Stores | Distribution Centers -->
    <section class="location-zone-grid">
      <!-- Zone 1: Main Store -->
      <article class="location-card main-store">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="badge badge-blue">1. Main Store (Stock + Sales + DOS)</span>
          <strong>${escapeHtml(mainLoc?.code || '')}</strong>
        </div>
        <div>
          <h3 style="margin:0;font-size:16px">${escapeHtml(mainLoc?.name || model.meta.mainStoreName)}</h3>
          <p style="margin:3px 0 0;font-size:12px;color:var(--text-secondary)">Data stok aktual &amp; performa penjualan lengkap</p>
        </div>
        <div class="location-stat-grid">
          <div class="location-stat-box">
            <div class="location-stat-label">Actual Stock</div>
            <div class="location-stat-val tabular-nums">${fmtInt(mainLoc?.totalStock)}</div>
          </div>
          <div class="location-stat-box">
            <div class="location-stat-label">Active SKUs</div>
            <div class="location-stat-val tabular-nums">${fmtInt(mainLoc?.totalSkus)}</div>
          </div>
          <div class="location-stat-box">
            <div class="location-stat-label">Sales (${escapeHtml(ui.periodMode.toUpperCase())})</div>
            <div class="location-stat-val tabular-nums" style="color:var(--blue-600)">${fmtInt(mainLoc?.salesPeriodQty)}</div>
          </div>
          <div class="location-stat-box">
            <div class="location-stat-label">Average DOS</div>
            <div class="location-stat-val tabular-nums">${mainLoc?.avgDos != null ? `${fmtDec(mainLoc.avgDos, 1)}d` : 'N/A'}</div>
          </div>
        </div>
      </article>

      <!-- Zone 2: Other Stores in Area -->
      <article class="location-card">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="badge badge-na">2. Other Stores (Stock Only)</span>
          <span style="font-size:11.5px;color:var(--text-muted)">Sales &amp; DOS: N/A</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${otherStores
            .map(
              (loc) => `
            <div style="padding:11px 13px;border-radius:14px;background:var(--bg-surface-subtle);display:flex;justify-content:space-between;align-items:center">
              <div>
                <div style="font-weight:700;font-size:13.5px">${escapeHtml(loc.name)}</div>
                <div style="font-size:11.5px;color:var(--text-muted)">${escapeHtml(loc.code)} · ${fmtInt(loc.totalSkus)} SKUs · Device: ${fmtInt(loc.deviceStock)} · Acc: ${fmtInt(loc.accessoriesStock)}</div>
              </div>
              <div style="text-align:right">
                <div style="font-size:18px;font-weight:800" class="tabular-nums">${fmtInt(loc.totalStock)}</div>
                <div style="font-size:10.5px;color:var(--text-muted)">Sales/DOS: N/A</div>
              </div>
            </div>
          `,
            )
            .join('')}
        </div>
      </article>

      <!-- Zone 3: Distribution Centers -->
      <article class="location-card">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="badge badge-overstock">3. Distribution Centers (Stock Only)</span>
          <span style="font-size:11.5px;color:var(--text-muted)">Sales &amp; DOS: N/A</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${dcs
            .map(
              (loc) => `
            <div style="padding:11px 13px;border-radius:14px;background:var(--bg-surface-subtle);display:flex;justify-content:space-between;align-items:center">
              <div>
                <div style="font-weight:700;font-size:13.5px">${escapeHtml(loc.name)}</div>
                <div style="font-size:11.5px;color:var(--text-muted)">${escapeHtml(loc.code)} · ${fmtInt(loc.totalSkus)} SKUs · Device: ${fmtInt(loc.deviceStock)} · Acc: ${fmtInt(loc.accessoriesStock)}</div>
              </div>
              <div style="text-align:right">
                <div style="font-size:18px;font-weight:800" class="tabular-nums">${fmtInt(loc.totalStock)}</div>
                <div style="font-size:10.5px;color:var(--text-muted)">Sales/DOS: N/A</div>
              </div>
            </div>
          `,
            )
            .join('')}
        </div>
      </article>
    </section>

    <!-- Location Comparison Chart -->
    <article class="card" style="margin-bottom:18px">
      <div class="card-header">
        <div>
          <h2 class="card-title">Area &amp; DC Stock Distribution</h2>
          <p class="card-subtitle">Perbandingan stok Device vs Accessories di seluruh toko area dan Distribution Center</p>
        </div>
      </div>
      <div class="chart-wrap-sm">
        <canvas id="chart-store-comparison"></canvas>
      </div>
    </article>

    <!-- Cross-Location Inventory Matrix -->
    <article class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Cross-Location Stock Matrix</h2>
          <p class="card-subtitle">Ketersediaan stok aktual per SKU di toko utama, toko area, dan DC (${fmtInt(matrixRows.length)} SKUs)</p>
        </div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-export="stores-csv">${ICONS.download} CSV</button>
          <button class="btn btn-primary btn-sm" data-export="stores-xlsx">${ICONS.download} Export Excel</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="filter-group">
          <input id="stores-search" class="input" type="search" placeholder="Search SKU or product…" value="${escapeHtml(st.search)}" style="width:230px" />
          <select id="stores-group" class="select">
            <option value="all" ${st.group === 'all' ? 'selected' : ''}>All Groups</option>
            <option value="Device" ${st.group === 'Device' ? 'selected' : ''}>Device</option>
            <option value="Accessories" ${st.group === 'Accessories' ? 'selected' : ''}>Accessories</option>
          </select>
          <select id="stores-loc" class="select">
            <option value="all" ${st.location === 'all' ? 'selected' : ''}>All Locations (Has Stock Anywhere)</option>
            ${model.locations.map((l) => `<option value="${escapeHtml(l.code)}" ${st.location === l.code ? 'selected' : ''}>In Stock at ${escapeHtml(l.code)} — ${escapeHtml(l.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Product Name</th>
              <th>Category</th>
              ${model.locations
                .map(
                  (l) =>
                    `<th class="num" title="${escapeHtml(l.rawName)}">${escapeHtml(l.code)}<div style="font-size:10px;font-weight:500;text-transform:none">${l.type === 'main_store' ? 'Main' : l.type === 'dc' ? 'DC' : 'Store'}</div></th>`,
                )
                .join('')}
              <th class="num">Area Total</th>
              <th>Main Status</th>
            </tr>
          </thead>
          <tbody>
            ${pageRows
              .map(
                (p) => `
              <tr class="clickable" data-open-product="${escapeHtml(p.sku)}">
                <td>
                  <div class="product-cell-name">${escapeHtml(p.name)}</div>
                  <div class="product-cell-sku">${escapeHtml(p.sku)}</div>
                </td>
                <td><span class="badge badge-no-dot ${p.productGroup === 'Device' ? 'badge-blue' : 'badge-na'}">${escapeHtml(p.category)}</span></td>
                ${model.locations
                  .map((l) => {
                    const qty = p.byLocation[l.code]?.actual ?? 0;
                    const highlight = l.type === 'main_store' ? 'font-weight:700;color:var(--blue-600)' : qty > 0 ? 'font-weight:600' : 'color:var(--text-muted)';
                    return `<td class="num" style="${highlight}">${fmtInt(qty)}</td>`;
                  })
                  .join('')}
                <td class="num"><strong>${fmtInt(p.areaTotalStock)}</strong></td>
                <td>${statusBadge(p.status)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="pagination-bar">
        <div>Showing ${matrixRows.length ? (currentPage - 1) * pageSize + 1 : 0}–${Math.min(currentPage * pageSize, matrixRows.length)} of ${fmtInt(matrixRows.length)} SKUs</div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-stores-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Previous</button>
          <span style="font-weight:600">Page ${currentPage} / ${totalPages}</span>
          <button class="btn btn-secondary btn-sm" data-stores-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next</button>
        </div>
      </div>
    </article>
  `;
}

export function getFilteredStoreMatrixRows(model, ui) {
  const st = ui.stores;
  const q = String(st.search || ui.globalSearch || '').trim().toLowerCase();

  return model.products
    .filter((p) => {
      if (st.group !== 'all' && p.productGroup !== st.group) return false;
      if (st.location !== 'all' && (p.byLocation[st.location]?.actual ?? 0) <= 0) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.areaTotalStock - a.areaTotalStock || a.name.localeCompare(b.name));
}

/* ============================================================================
   PAGE 7 — SETTINGS (DOS THRESHOLDS, DATA SOURCE, WEATHER LOCATION)
   ============================================================================ */
export function renderSettingsPage(state) {
  const { settings, model } = state;
  const th = settings.dosThresholds;
  const wl = settings.weatherLocation;

  return `
    <section class="settings-grid">
      <!-- 1. DOS & Stock Health Thresholds -->
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">DOS &amp; Stock Thresholds</h2>
            <p class="card-subtitle">Seluruh ambang batas DOS &amp; Overstock dapat dikonfigurasi dan langsung memperbarui kalkulasi di semua halaman</p>
          </div>
        </div>

        <form id="form-dos-settings">
          <div class="form-field">
            <label for="set-lookback">Average Daily Sales Lookback Period</label>
            <select id="set-lookback" class="select">
              <option value="7" ${settings.salesLookback === '7' ? 'selected' : ''}>Last 7 Days</option>
              <option value="14" ${settings.salesLookback === '14' ? 'selected' : ''}>Last 14 Days</option>
              <option value="30" ${settings.salesLookback === '30' ? 'selected' : ''}>Last 30 Days (Default)</option>
              <option value="60" ${settings.salesLookback === '60' ? 'selected' : ''}>Last 60 Days</option>
              <option value="90" ${settings.salesLookback === '90' ? 'selected' : ''}>Last 90 Days</option>
              <option value="mtd" ${settings.salesLookback === 'mtd' ? 'selected' : ''}>Month to Date (MTD)</option>
              <option value="all" ${settings.salesLookback === 'all' ? 'selected' : ''}>All Available Sales History</option>
            </select>
            <span class="form-hint">Digunakan pada rumus DOS = Current Stock ÷ Average Daily Sales</span>
          </div>

          <div class="form-row-2">
            <div class="form-field">
              <label for="set-critical">Critical DOS / Shortage (&lt; days)</label>
              <input id="set-critical" class="input" type="number" min="1" max="60" value="${th.critical}" required />
            </div>
            <div class="form-field">
              <label for="set-low">Low DOS / Low Stock (&lt; days)</label>
              <input id="set-low" class="input" type="number" min="2" max="90" value="${th.low}" required />
            </div>
          </div>

          <div class="form-row-2">
            <div class="form-field">
              <label for="set-target">Target DOS (Required Stock)</label>
              <input id="set-target" class="input" type="number" min="7" max="180" value="${th.target}" required />
            </div>
            <div class="form-field">
              <label for="set-overstock">High DOS / Overstock (&gt; days)</label>
              <input id="set-overstock" class="input" type="number" min="15" max="365" value="${th.overstock}" required />
            </div>
          </div>

          <div class="form-field">
            <label for="set-overstock-units">Overstock Threshold for Zero-Velocity Items (units)</label>
            <input id="set-overstock-units" class="input" type="number" min="1" max="500" value="${th.overstockNoSalesUnits}" required />
            <span class="form-hint">SKU dengan ADS = N/A (tidak terjual pada periode lookback) namun stok melebihi batas unit ini ditandai sebagai Overstock</span>
          </div>

          <div class="toggle-row">
            <div>
              <div style="font-size:13px;font-weight:650">Include Demo &amp; Non-Sellable Items</div>
              <div class="form-hint">Sertakan unit Demo, Demolive, Shopping Bag, dan Marketing Goods dalam kalkulasi</div>
            </div>
            <input id="set-non-sellable" type="checkbox" ${settings.includeNonSellable ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--blue-500)" />
          </div>

          <div class="filter-group" style="margin-top:14px">
            <button type="submit" class="btn btn-primary">Save Thresholds</button>
            <button type="button" id="btn-reset-settings" class="btn btn-secondary">Reset Defaults</button>
          </div>
        </form>
      </article>

      <!-- 2. Weather Location Settings -->
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Weather Widget Location</h2>
            <p class="card-subtitle">Real-time Open-Meteo API dengan timezone lokal toko</p>
          </div>
        </div>

        <div class="info-banner" style="margin-bottom:14px">
          <div>
            Active Location: <strong>${escapeHtml(wl.name)}</strong> (${escapeHtml(wl.region || wl.country)}) ·
            Lat ${wl.lat.toFixed(4)}, Lon ${wl.lon.toFixed(4)} · TZ: <strong>${escapeHtml(wl.timezone)}</strong>
          </div>
        </div>

        <div class="form-field">
          <label for="weather-city-search">Search City (Open-Meteo Geocoding)</label>
          <div style="display:flex;gap:8px">
            <input id="weather-city-search" class="input" type="text" placeholder="Ketik nama kota, mis. Kendari, Makassar, Jakarta…" style="flex:1" />
            <button type="button" id="btn-search-city" class="btn btn-soft">Search</button>
          </div>
          <div id="weather-city-results" style="display:flex;flex-direction:column;gap:6px;margin-top:6px"></div>
        </div>

        <div class="form-field">
          <label>Quick Store Presets</label>
          <div class="filter-group">
            ${WEATHER_PRESETS.map(
              (preset, idx) =>
                `<button type="button" class="btn btn-sm ${preset.name === wl.name ? 'btn-primary' : 'btn-secondary'}" data-weather-preset="${idx}">${escapeHtml(preset.name)}</button>`,
            ).join('')}
          </div>
        </div>
      </article>

      <!-- 3. Data Source & Auto-Refresh -->
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Data Source &amp; Auto-Refresh</h2>
            <p class="card-subtitle">Sumber data read-only dari Google Sheets (Dashboard 2) — tidak pernah memodifikasi sheet asli</p>
          </div>
        </div>

        <form id="form-datasource-settings">
          <div class="form-field">
            <label for="set-sheet-id">Google Spreadsheet ID</label>
            <input id="set-sheet-id" class="input" type="text" value="${escapeHtml(settings.spreadsheetId)}" required />
            <span class="form-hint">Default: Dashboard 2 (Stock &amp; Data Sales)</span>
          </div>

          <div class="form-row-2">
            <div class="form-field">
              <label for="set-main-store">Main Store Plant Code</label>
              <select id="set-main-store" class="select">
                ${model.locations.map((l) => `<option value="${escapeHtml(l.code)}" ${settings.mainStoreCode === l.code ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-field">
              <label for="set-refresh-min">Auto-Refresh Interval</label>
              <select id="set-refresh-min" class="select">
                <option value="0" ${Number(settings.autoRefreshMinutes) === 0 ? 'selected' : ''}>Manual Only</option>
                <option value="5" ${Number(settings.autoRefreshMinutes) === 5 ? 'selected' : ''}>Every 5 Minutes</option>
                <option value="15" ${Number(settings.autoRefreshMinutes) === 15 ? 'selected' : ''}>Every 15 Minutes</option>
                <option value="30" ${Number(settings.autoRefreshMinutes) === 30 ? 'selected' : ''}>Every 30 Minutes</option>
              </select>
            </div>
          </div>

          <div class="toggle-row">
            <div>
              <div style="font-size:13px;font-weight:650">Prefer Live Google Sheets Fetch</div>
              <div class="form-hint">Tarik langsung dari Google Sheets saat refresh, dengan fallback otomatis ke snapshot terbaru</div>
            </div>
            <input id="set-prefer-live" type="checkbox" ${settings.preferLiveSheetFetch ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--blue-500)" />
          </div>

          <div class="filter-group">
            <button type="submit" class="btn btn-primary">Save &amp; Reload Data</button>
            <button type="button" id="btn-settings-sync-now" class="btn btn-secondary">${ICONS.refresh} Sync Now</button>
          </div>
        </form>
      </article>

      <!-- 4. Active Data Integrity & Audit Summary -->
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Data Integrity &amp; Business Rules</h2>
            <p class="card-subtitle">Status sinkronisasi aktual dan verifikasi pemisahan data</p>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:9px;font-size:13px;color:var(--text-secondary)">
          <div class="toggle-row" style="margin:0">
            <span>Active Sync Mode</span>
            <strong style="color:var(--blue-600)">${escapeHtml(model.meta.syncMode)}</strong>
          </div>
          <div class="toggle-row" style="margin:0">
            <span>Last Updated</span>
            <strong>${escapeHtml(fmtTimestamp(model.meta.syncedAt, settings.weatherLocation.timezone))}</strong>
          </div>
          <div class="toggle-row" style="margin:0">
            <span>Sales Date Coverage</span>
            <strong>${escapeHtml(model.meta.minSalesDate || '—')} s/d ${escapeHtml(model.meta.maxSalesDate || '—')}</strong>
          </div>
          <div class="toggle-row" style="margin:0">
            <span>Rows Read (Stock / Data Sales)</span>
            <strong>${fmtInt(model.meta.rawCounts.stockRows)} / ${fmtInt(model.meta.rawCounts.salesRows)}</strong>
          </div>
          <div style="padding:12px 14px;border-radius:14px;background:var(--healthy-bg);color:var(--healthy-fg);font-size:12px;line-height:1.5">
            <strong>✓ Rules Enforced:</strong> Data Sales hanya berasal dari toko utama (${escapeHtml(model.meta.mainStoreCode)}).
            Toko lain &amp; DC menampilkan Sales &amp; DOS sebagai <strong>N/A</strong>.
            Device (iPhone, iPad, MacBook, Apple Watch) dan Accessories selalu dipisahkan.
          </div>
        </div>
      </article>
    </section>
  `;
}

/* ============================================================================
   PAGE 8 — REFRESH LOG (GOOGLE SHEETS AUTO-REFRESH & UPDATE HISTORY)
   ============================================================================ */
export function getFilteredRefreshLogs(state) {
  const all = mergeRefreshLogs(state.browserLogs, state.serverLogs);
  const f = state.ui.logs || { status: 'all', origin: 'all' };
  return all.filter((entry) => {
    if (f.status !== 'all' && entry.status !== f.status) return false;
    if (f.origin !== 'all' && entry.origin !== f.origin) return false;
    return true;
  });
}

function logStatusBadge(status) {
  if (status === 'Data Updated') return '<span class="badge badge-healthy">Data Updated</span>';
  if (status === 'Initial Sync') return '<span class="badge badge-blue">Initial Sync</span>';
  if (status === 'Error') return '<span class="badge badge-stockout">Error</span>';
  return '<span class="badge badge-na">No Change</span>';
}

function fmtDeltaTag(delta) {
  const n = Number(delta) || 0;
  if (n === 0) return '';
  const color = n > 0 ? 'var(--healthy-fg)' : 'var(--stockout-fg)';
  const sign = n > 0 ? '+' : '';
  return `<span class="tabular-nums" style="margin-left:5px;font-size:11px;font-weight:700;color:${color}">(${sign}${fmtInt(n)})</span>`;
}

export function renderRefreshLogPage(state) {
  const { model, settings, ui } = state;
  const tz = settings.weatherLocation.timezone || 'Asia/Makassar';
  const allLogs = mergeRefreshLogs(state.browserLogs, state.serverLogs);
  const filtered = getFilteredRefreshLogs(state);
  const updateLogs = allLogs.filter((l) => l.status === 'Data Updated');
  const lastUpdate = updateLogs[0] || allLogs[0] || null;
  const refreshMins = Number(settings.autoRefreshMinutes) || 0;
  const lastCheckedLabel = state.lastCheckedAt
    ? fmtTimestamp(state.lastCheckedAt, tz)
    : '—';

  const modeLabel =
    refreshMins > 0
      ? `Auto (${refreshMins}m)`
      : 'Manual Refresh';

  return `
    <!-- Top KPI Summary Cards -->
    <section class="kpi-grid" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      <div class="kpi-card" data-nav-page="settings">
        <div class="kpi-top">
          <span class="kpi-label">Refresh Mode</span>
          <span class="kpi-icon" style="background:var(--blue-50);color:var(--blue-600)">${ICONS.refresh}</span>
        </div>
        <div class="kpi-value" style="font-size:20px">${escapeHtml(modeLabel)}</div>
        <div class="kpi-foot"><span>${model.meta.syncMode === 'live-google-sheets' ? 'Live Sheet' : 'Snapshot'}</span><span>Checked: ${escapeHtml(lastCheckedLabel.split(' ').slice(-1)[0] || lastCheckedLabel)}</span></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Last Sheet Update</span>
          <span class="kpi-icon" style="background:var(--healthy-bg);color:var(--healthy-fg)">${ICONS.clock}</span>
        </div>
        <div class="kpi-value" style="font-size:17px">${lastUpdate ? escapeHtml(fmtTimestamp(lastUpdate.timestamp, tz)) : '—'}</div>
        <div class="kpi-foot"><span>${escapeHtml(lastUpdate?.trigger || '—')}</span><span>${escapeHtml(lastUpdate?.status || '—')}</span></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Data Updates Detected</span>
          <span class="kpi-icon" style="background:var(--overstock-bg);color:var(--overstock-fg)">${ICONS.history}</span>
        </div>
        <div class="kpi-value tabular-nums" style="color:var(--blue-600)">${fmtInt(updateLogs.length)}</div>
        <div class="kpi-foot"><span>Hanya catat update</span><span>${fmtInt(allLogs.length)} total log</span></div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">Latest Sheet Coverage</span>
          <span class="kpi-icon" style="background:var(--blue-50);color:var(--blue-600)">${ICONS.layers}</span>
        </div>
        <div class="kpi-value tabular-nums" style="font-size:20px">${escapeHtml(model.meta.maxSalesDate || '—')}</div>
        <div class="kpi-foot"><span>${fmtInt(model.meta.rawCounts.stockRows)} Stock</span><span>${fmtInt(model.meta.rawCounts.salesRows)} Sales</span></div>
      </div>
    </section>

    <!-- How Refresh Works Banner -->
    <div class="info-banner" style="flex-wrap:nowrap">
      <div style="min-width:0">
        <strong>${refreshMins > 0 ? `Auto-Refresh (${refreshMins} menit)` : 'Auto-Refresh Dimatikan (Manual Mode)'}:</strong>
        Log ini <strong>hanya mencatat saat ada perubahan nyata</strong> pada Google Sheets <strong>Dashboard 2</strong> agar riwayat update tidak pernah tertimpa. Klik tombol di kanan untuk cek pembaruan kapan saja.
      </div>
      <button id="btn-log-check-now" class="btn btn-primary btn-sm" style="flex-shrink:0">
        ${ICONS.refresh} Check &amp; Refresh Now
      </button>
    </div>

    <!-- Refresh Log Table Card -->
    <article class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Data Refresh &amp; Sheet Update Log</h2>
          <p class="card-subtitle">Riwayat perubahan aktual dari Google Sheets — menampilkan selisih baris Stock/Sales, stok utama, tanggal sales terbaru, dan detail SKU berubah</p>
        </div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-export="logs-csv">${ICONS.download} CSV</button>
          <button class="btn btn-soft btn-sm" data-export="logs-xlsx">${ICONS.download} Excel</button>
          <button id="btn-clear-browser-logs" class="btn btn-secondary btn-sm">Clear Browser Log</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="segmented" role="group" aria-label="Filter Log Status">
          <button data-log-status="all" class="${ui.logs.status === 'all' ? 'active' : ''}">All (${allLogs.length})</button>
          <button data-log-status="Data Updated" class="${ui.logs.status === 'Data Updated' ? 'active' : ''}">Data Updated (${updateLogs.length})</button>
          <button data-log-status="Initial Sync" class="${ui.logs.status === 'Initial Sync' ? 'active' : ''}">Initial Sync</button>
          <button data-log-status="Error" class="${ui.logs.status === 'Error' ? 'active' : ''}">Error</button>
        </div>

        <div class="filter-group">
          <select id="log-origin-filter" class="select" aria-label="Filter Source Origin">
            <option value="all" ${ui.logs.origin === 'all' ? 'selected' : ''}>All Sources (Browser + GitHub Actions)</option>
            <option value="browser" ${ui.logs.origin === 'browser' ? 'selected' : ''}>Live Browser Refresh Only</option>
            <option value="server" ${ui.logs.origin === 'server' ? 'selected' : ''}>GitHub Actions / Server Sync Only</option>
          </select>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">
               <h4>Belum ada log pada filter ini</h4>
               <p>Klik <strong>Check &amp; Refresh Now</strong> untuk memeriksa pembaruan terbaru dari Google Sheets Dashboard 2.</p>
             </div>`
          : `<div class="table-scroll">
               <table class="data-table compact">
                 <thead>
                   <tr>
                     <th>Timestamp (WITA)</th>
                     <th>Trigger / Source</th>
                     <th>Status</th>
                     <th class="num">Stock Rows</th>
                     <th class="num">Sales Rows</th>
                     <th>Latest Sales</th>
                     <th>Detected Changes / Summary</th>
                     <th style="text-align:right">Detail</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${filtered
                     .map(
                       (entry) => `
                     <tr>
                       <td class="tabular-nums" style="white-space:nowrap">
                         <strong>${escapeHtml(fmtTimestamp(entry.timestamp, tz))}</strong>
                         ${entry.durationMs != null ? `<div style="font-size:10.5px;color:var(--text-muted)">${fmtInt(entry.durationMs)} ms · #${escapeHtml(String(entry.hash || '').slice(0, 6))}</div>` : `<div style="font-size:10.5px;color:var(--text-muted)">#${escapeHtml(String(entry.hash || '').slice(0, 6))}</div>`}
                       </td>
                       <td>
                         <div style="font-weight:650">${escapeHtml(entry.trigger)}</div>
                         <div style="font-size:11px;color:var(--text-muted)">${entry.origin === 'server' ? 'GitHub Actions / Repo' : 'Live Browser'} · ${escapeHtml(entry.syncMode || '—')}</div>
                       </td>
                       <td>${logStatusBadge(entry.status)}</td>
                       <td class="num">
                         <strong>${entry.stockRows != null ? fmtInt(entry.stockRows) : '—'}</strong>${fmtDeltaTag(entry.stockRowsDelta)}
                       </td>
                       <td class="num">
                         <strong>${entry.salesRows != null ? fmtInt(entry.salesRows) : '—'}</strong>${fmtDeltaTag(entry.salesRowsDelta)}
                       </td>
                       <td class="tabular-nums" style="white-space:nowrap">${escapeHtml(entry.maxSalesDate || '—')}</td>
                       <td style="max-width:300px;font-size:12px;color:var(--text-secondary)">${escapeHtml(entry.summary || '—')}</td>
                       <td style="text-align:right">
                         ${
                           entry.changedSkus && entry.changedSkus.length > 0
                             ? `<button class="btn btn-soft btn-sm" data-open-log-diff="${escapeHtml(entry.id)}">${entry.changedSkus.length} SKU Diff</button>`
                             : `<span style="font-size:11.5px;color:var(--text-muted)">—</span>`
                         }
                       </td>
                     </tr>
                   `,
                     )
                     .join('')}
                 </tbody>
               </table>
             </div>`
      }
    </article>
  `;
}

