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
import { getTransferComparisonRows } from './data-engine.js';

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

  // Candidate products searchable/filterable
  const q = String(rq.search || ui.globalSearch || '').trim().toLowerCase();
  const candidates = model.products
    .filter((p) => {
      if (rq.category !== 'all') {
        if (rq.category === 'Device' && p.productGroup !== 'Device') return false;
        else if (rq.category === 'Accessories' && p.productGroup !== 'Accessories') return false;
        else if (!['Device', 'Accessories'].includes(rq.category) && p.category !== rq.category) return false;
      }
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      if (rq.sort === 'area_stock_desc') return (b.otherStoresStock + b.dcStock) - (a.otherStoresStock + a.dcStock);
      if (rq.sort === 'main_stock_asc') return a.mainStock - b.mainStock || b.urgencyScore - a.urgencyScore;
      return b.urgencyScore - a.urgencyScore || b.areaTotalStock - a.areaTotalStock;
    });

  // Resolve selected product
  let selected = model.products.find((p) => p.sku === rq.selectedSku);
  if (!selected) {
    selected =
      candidates.find((p) => (p.status === 'Stockout' || p.status === 'Shortage') && p.availableSources.length > 0) ||
      candidates[0] ||
      model.products[0];
  }

  const transferRows = selected
    ? getTransferComparisonRows(model, selected, rq.mode, rq.storeFilter).sort((a, b) =>
        rq.stockSort === 'asc' ? a.stock - b.stock : b.stock - a.stock,
      )
    : [];

  const recommendedSource = selected?.availableSources?.[0] || null;
  const filteredHistory =
    rq.historyStatus === 'all' ? requests : requests.filter((r) => r.status === rq.historyStatus);

  return `
    <!-- Top Transfer Mode Toggle + Primary CTA -->
    <div class="card" style="margin-bottom:18px">
      <div class="card-header">
        <div>
          <h2 class="card-title">Stock Request — Inter-Store &amp; DC Transfer</h2>
          <p class="card-subtitle">
            Bandingkan stok antar toko dan Distribution Center · Sales &amp; DOS hanya ditampilkan untuk toko utama (${escapeHtml(model.meta.mainStoreCode)}); toko lain &amp; DC selalu <strong>N/A</strong>
          </p>
        </div>
        <div class="filter-group">
          <div class="segmented" role="group" aria-label="Transfer Mode">
            <button data-req-mode="store_to_store" class="${rq.mode === 'store_to_store' ? 'active' : ''}">Store to Store</button>
            <button data-req-mode="store_to_dc" class="${rq.mode === 'store_to_dc' ? 'active' : ''}">Store to DC</button>
            <button data-req-mode="dc_to_store" class="${rq.mode === 'dc_to_store' ? 'active' : ''}">DC to Store</button>
          </div>
          <button id="btn-open-request-modal" class="btn btn-primary" data-quick-request="${escapeHtml(selected?.sku || '')}">
            ${ICONS.plus} Create Stock Request
          </button>
        </div>
      </div>

      <!-- Product Search & Filters -->
      <div class="filter-bar">
        <div class="filter-group" style="flex:1">
          <input id="req-search" class="input" type="search" placeholder="Search product to check transfer availability…" value="${escapeHtml(rq.search)}" style="width:260px" />
          <select id="req-category" class="select">
            <option value="all" ${rq.category === 'all' ? 'selected' : ''}>All Categories</option>
            <option value="Device" ${rq.category === 'Device' ? 'selected' : ''}>All Device</option>
            <option value="Accessories" ${rq.category === 'Accessories' ? 'selected' : ''}>All Accessories</option>
            ${model.categories.device.map((c) => `<option value="${escapeHtml(c)}" ${rq.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
          </select>
          <select id="req-product-select" class="select" style="max-width:360px;flex:1" aria-label="Select Product">
            ${candidates
              .slice(0, 120)
              .map(
                (p) =>
                  `<option value="${escapeHtml(p.sku)}" ${selected && p.sku === selected.sku ? 'selected' : ''}>${escapeHtml(p.name)} — Main: ${p.mainStock} | Area/DC: ${p.otherStoresStock + p.dcStock}</option>`,
              )
              .join('')}
          </select>
        </div>

        <div class="filter-group">
          <select id="req-store-filter" class="select" aria-label="Filter Store or DC">
            <option value="all" ${rq.storeFilter === 'all' ? 'selected' : ''}>All Stores / DC</option>
            ${model.locations.map((l) => `<option value="${escapeHtml(l.code)}" ${rq.storeFilter === l.code ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.name)}</option>`).join('')}
          </select>
          <select id="req-stock-sort" class="select" aria-label="Sort by Stock">
            <option value="desc" ${rq.stockSort === 'desc' ? 'selected' : ''}>Sort Stock: High → Low</option>
            <option value="asc" ${rq.stockSort === 'asc' ? 'selected' : ''}>Sort Stock: Low → High</option>
          </select>
        </div>
      </div>

      ${
        selected
          ? `
        <!-- Selected Product Need & Recommendation Banner -->
        <div class="info-banner" style="background:var(--bg-surface-subtle);border-color:var(--border-soft);color:var(--text-primary)">
          <div>
            <div style="font-size:14.5px;font-weight:700">${escapeHtml(selected.name)} <span style="font-weight:500;color:var(--text-muted)">(${escapeHtml(selected.sku)})</span></div>
            <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">
              Main Store Stock: <strong>${fmtInt(selected.mainStock)}</strong> ·
              Required Stock: <strong>${selected.requiredStock !== null ? fmtInt(selected.requiredStock) : 'N/A'}</strong> ·
              Shortage Qty: <strong style="color:var(--stockout-fg)">${fmtInt(selected.shortageQty)}</strong> ·
              Status: ${statusBadge(selected.status)}
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em">Recommended Source</div>
            <div style="font-size:13px;font-weight:700;color:var(--blue-600);margin-top:2px">
              ${
                recommendedSource
                  ? `${escapeHtml(recommendedSource.code)} — ${escapeHtml(recommendedSource.name)} (${fmtInt(recommendedSource.stock)} avail)`
                  : 'No Area / DC Stock — Order Replenishment'
              }
            </div>
          </div>
        </div>

        <!-- Required Table Format: Store / DC Name | Stock | Sales | DOS -->
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Store / DC Name</th>
                <th class="num">Stock</th>
                <th class="num">Sales</th>
                <th class="num">DOS</th>
                <th style="text-align:right">Availability / Action</th>
              </tr>
            </thead>
            <tbody>
              ${transferRows
                .map(
                  (row) => `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:8px">
                      <strong>${escapeHtml(row.name)}</strong>
                      <span class="badge badge-no-dot ${row.isMain ? 'badge-blue' : row.type === 'dc' ? 'badge-overstock' : 'badge-na'}">
                        ${row.isMain ? 'Main Store' : row.type === 'dc' ? 'DC' : 'Other Store'} · ${escapeHtml(row.code)}
                      </span>
                    </div>
                  </td>
                  <td class="num"><strong style="font-size:14px">${fmtInt(row.stock)}</strong></td>
                  <td class="num">${fmtNullableInt(row.sales)}</td>
                  <td class="num">${fmtDos(row.dos)}</td>
                  <td style="text-align:right">
                    ${
                      row.isMain
                        ? `<span style="font-size:12px;color:var(--text-muted)">Requesting Store</span>`
                        : row.canSupply
                          ? `<button class="btn btn-soft btn-sm" data-quick-request="${escapeHtml(selected.sku)}" data-source-code="${escapeHtml(row.code)}">Request from ${escapeHtml(row.code)}</button>`
                          : `<span class="badge badge-na badge-no-dot">Out of Stock</span>`
                    }
                  </td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
          : `<div class="empty-state"><h4>Pilih produk untuk melihat ketersediaan stok antar toko &amp; DC</h4></div>`
      }
    </div>

    <!-- Request History -->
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
               <p>Klik tombol <strong>Create Stock Request</strong> di atas untuk membuat permintaan rotasi atau transfer stok baru.</p>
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
                     <th style="text-align:right">Update Status</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${filteredHistory
                     .map(
                       (r) => `
                     <tr>
                       <td><strong>${escapeHtml(r.id)}</strong></td>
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
                       <td style="max-width:180px;font-size:12px;color:var(--text-secondary)">${escapeHtml(r.notes || '—')}</td>
                       <td>${requestStatusBadge(r.status)}</td>
                       <td style="text-align:right">
                         <select class="select" data-update-req-status="${escapeHtml(r.id)}" style="height:30px;font-size:12px;padding:0 8px">
                           ${['Pending', 'Approved', 'Rejected', 'Completed']
                             .map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`)
                             .join('')}
                         </select>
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
