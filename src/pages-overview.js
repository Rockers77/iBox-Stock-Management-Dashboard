/**
 * Pages 1–3 Renderers:
 *  1. Dashboard (Main Overview + Real-Time Local Weather Tracker Widget)
 *  2. Stock Monitoring (DOS & Stock Monitoring)
 *  3. Best Selling (Top 10 Device & Top 10 Accessories — strictly separated)
 */
import { ICONS, weatherSvg } from './icons.js';
import {
  escapeHtml,
  fmtInt,
  fmtDec,
  fmtDos,
  fmtTimestamp,
  statusBadge,
  dosProgressBar,
  buildWeatherSparklineSvg,
} from './ui-helpers.js';
import {
  computeSummaryMetrics,
  getBestSellingRankings,
  getDosDistributionByCategory,
} from './data-engine.js';

/* ============================================================================
   PAGE 1 — DASHBOARD (MAIN OVERVIEW)
   ============================================================================ */
export function renderDashboardPage(state) {
  const { model, weather, ui, settings } = state;

  // Apply global search / category filter if active
  const filteredMain = filterMainProductsForOverview(model.mainProducts, ui);
  const kpis = computeSummaryMetrics(filteredMain);
  const totalHealth = Math.max(1, kpis.totalSku);

  const healthMeta = [
    { key: 'Healthy Stock', label: 'Healthy Stock', color: '#10b981', count: kpis.totalHealthy },
    { key: 'Low Stock', label: 'Low Stock', color: '#f59e0b', count: kpis.totalLowStock },
    { key: 'Shortage', label: 'Shortage', color: '#f97316', count: kpis.totalShortage },
    { key: 'Stockout', label: 'Stockout', color: '#ef4444', count: kpis.totalStockout },
    { key: 'Overstock', label: 'Overstock', color: '#2b7fff', count: kpis.totalOverstock },
  ];

  // Priority Stock Alerts sorted by urgency (Stockout -> Shortage -> Low Stock -> Overstock)
  const priorityAlerts = filteredMain
    .filter((p) => p.status !== 'Healthy Stock')
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
    .slice(0, 7);

  const dosDist = getDosDistributionByCategory(filteredMain);
  const periodLabel = model.meta.periodWindow.label;

  return `
    <!-- 6 Top KPI Summary Cards -->
    <section class="kpi-grid" aria-label="Inventory Summary Metrics">
      <div class="kpi-card" data-nav-page="monitoring" data-filter-status="all">
        <div class="kpi-top">
          <span class="kpi-label">Total SKU</span>
          <span class="kpi-icon" style="background:var(--blue-50);color:var(--blue-600)">${ICONS.layers}</span>
        </div>
        <div class="kpi-value tabular-nums">${fmtInt(kpis.totalSku)}</div>
        <div class="kpi-foot"><span>Main Store (${escapeHtml(model.meta.mainStoreCode)})</span><span>${fmtInt(model.meta.rawCounts.sellableSkusAllLocations)} area</span></div>
      </div>

      <div class="kpi-card" data-nav-page="stores">
        <div class="kpi-top">
          <span class="kpi-label">Total Stock (Main)</span>
          <span class="kpi-icon" style="background:#edf7ff;color:#1b6ce5">${ICONS.box}</span>
        </div>
        <div class="kpi-value tabular-nums">${fmtInt(kpis.totalStock)}</div>
        <div class="kpi-foot"><span>Actual Stock</span><span>On hand</span></div>
      </div>

      <div class="kpi-card" data-nav-page="bestselling">
        <div class="kpi-top">
          <span class="kpi-label">Total Sales (${escapeHtml(ui.periodMode.toUpperCase())})</span>
          <span class="kpi-icon" style="background:var(--healthy-bg);color:var(--healthy-fg)">${ICONS.trending}</span>
        </div>
        <div class="kpi-value tabular-nums">${fmtInt(kpis.totalSales)}</div>
        <div class="kpi-foot"><span>Main Store</span><span>${escapeHtml(periodLabel.split('(')[0].trim())}</span></div>
      </div>

      <div class="kpi-card" data-nav-page="monitoring">
        <div class="kpi-top">
          <span class="kpi-label">Average DOS</span>
          <span class="kpi-icon" style="background:#f1f5ff;color:#3563e9">${ICONS.clock}</span>
        </div>
        <div class="kpi-value tabular-nums">${kpis.avgDos !== null ? `${fmtDec(kpis.avgDos, 1)}d` : 'N/A'}</div>
        <div class="kpi-foot"><span>Main Store</span><span>${kpis.dosCoveredSkuCount} active</span></div>
      </div>

      <div class="kpi-card" data-nav-page="rotation" data-rotation-tab="shortage">
        <div class="kpi-top">
          <span class="kpi-label">Shortage Products</span>
          <span class="kpi-icon" style="background:var(--shortage-bg);color:var(--shortage-fg)">${ICONS.alert}</span>
        </div>
        <div class="kpi-value tabular-nums" style="color:var(--shortage-fg)">${fmtInt(kpis.totalShortage)}</div>
        <div class="kpi-foot"><span>DOS &lt; ${settings.dosThresholds.critical}d</span><span>+${fmtInt(kpis.totalLowStock)} low</span></div>
      </div>

      <div class="kpi-card" data-nav-page="rotation" data-rotation-tab="stockout">
        <div class="kpi-top">
          <span class="kpi-label">Stockout Products</span>
          <span class="kpi-icon" style="background:var(--stockout-bg);color:var(--stockout-fg)">${ICONS.xCircle}</span>
        </div>
        <div class="kpi-value tabular-nums" style="color:var(--stockout-fg)">${fmtInt(kpis.totalStockout)}</div>
        <div class="kpi-foot"><span>Stock = 0</span><span>Urgent</span></div>
      </div>
    </section>

    <!-- Main Asymmetric Grid (Weather Tracker Layout: ~66% Analytics / ~34% Weather & Alerts) -->
    <section class="dashboard-grid">
      <div class="dashboard-main-col">
        <!-- A. Stock Health Overview -->
        <article class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Stock Health Overview</h2>
              <p class="card-subtitle">Distribusi kondisi persediaan toko utama (${escapeHtml(model.meta.mainStoreCode)}) · Klik status untuk melihat daftar SKU</p>
            </div>
            <span class="badge badge-blue badge-no-dot">Lookback: ${escapeHtml(model.meta.dosWindow.label)}</span>
          </div>
          <div class="health-bar-track" role="img" aria-label="Stock Health Distribution">
            ${healthMeta
              .map((h) => {
                const pct = (h.count / totalHealth) * 100;
                return pct > 0
                  ? `<div class="health-bar-seg" style="width:${pct.toFixed(2)}%;background:${h.color}" title="${h.label}: ${h.count} SKU (${pct.toFixed(1)}%)" data-nav-page="monitoring" data-filter-status="${h.key}"></div>`
                  : '';
              })
              .join('')}
          </div>
          <div class="health-list">
            ${healthMeta
              .map((h) => {
                const pct = ((h.count / totalHealth) * 100).toFixed(1);
                return `
                  <div class="health-tile" data-nav-page="monitoring" data-filter-status="${h.key}">
                    <div class="health-tile-dot" style="background:${h.color}"></div>
                    <div class="health-tile-count tabular-nums">${fmtInt(h.count)}</div>
                    <div class="health-tile-label">${h.label}</div>
                    <div class="health-tile-pct tabular-nums">${pct}% of SKU</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </article>

        <!-- B. Stock vs Sales Trend Chart -->
        <article class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Stock vs Sales Trend</h2>
              <p class="card-subtitle">Perbandingan pergerakan persediaan &amp; unit sales aktual toko utama (${escapeHtml(model.meta.mainStoreCode)})</p>
            </div>
            <div class="filter-group">
              <select id="trend-category-select" class="select" aria-label="Filter Trend Category" style="height:34px;font-size:12px">
                <option value="all" ${ui.trendCategory === 'all' ? 'selected' : ''}>All Categories</option>
                <option value="Device" ${ui.trendCategory === 'Device' ? 'selected' : ''}>All Device</option>
                <option value="Accessories" ${ui.trendCategory === 'Accessories' ? 'selected' : ''}>All Accessories</option>
                <option value="iPhone" ${ui.trendCategory === 'iPhone' ? 'selected' : ''}>iPhone</option>
                <option value="iPad" ${ui.trendCategory === 'iPad' ? 'selected' : ''}>iPad</option>
                <option value="MacBook" ${ui.trendCategory === 'MacBook' ? 'selected' : ''}>MacBook</option>
                <option value="Apple Watch" ${ui.trendCategory === 'Apple Watch' ? 'selected' : ''}>Apple Watch</option>
              </select>
              <div class="segmented" role="group" aria-label="Trend Granularity">
                <button data-trend-gran="daily" class="${ui.trendGranularity === 'daily' ? 'active' : ''}">Daily</button>
                <button data-trend-gran="mtd" class="${ui.trendGranularity === 'mtd' ? 'active' : ''}">MTD</button>
                <button data-trend-gran="monthly" class="${ui.trendGranularity === 'monthly' ? 'active' : ''}">Monthly</button>
              </div>
            </div>
          </div>
          <div class="chart-wrap">
            <canvas id="chart-stock-sales-trend"></canvas>
          </div>
        </article>

        <!-- C. DOS Monitoring by Category -->
        <article class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">DOS Monitoring by Category</h2>
              <p class="card-subtitle">
                Critical &lt;${settings.dosThresholds.critical}d · Low ${settings.dosThresholds.critical}–${settings.dosThresholds.low}d · Healthy ${settings.dosThresholds.low}–${settings.dosThresholds.overstock}d · High &gt;${settings.dosThresholds.overstock}d
              </p>
            </div>
            <button class="btn btn-soft btn-sm" data-nav-page="settings">Configure Thresholds</button>
          </div>
          <div class="chart-wrap-sm">
            <canvas id="chart-dos-category"></canvas>
          </div>
          <div class="table-scroll" style="margin-top:12px">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th class="num">Critical</th>
                  <th class="num">Low</th>
                  <th class="num">Healthy</th>
                  <th class="num">High</th>
                  <th class="num">N/A</th>
                  <th class="num">Avg DOS</th>
                </tr>
              </thead>
              <tbody>
                ${dosDist
                  .map(
                    (row) => `
                  <tr class="clickable" data-nav-page="monitoring" data-filter-cat="${escapeHtml(row.category)}">
                    <td><strong>${escapeHtml(row.category)}</strong></td>
                    <td class="num" style="color:var(--stockout-fg);font-weight:700">${fmtInt(row['Critical DOS'])}</td>
                    <td class="num" style="color:var(--low-fg);font-weight:700">${fmtInt(row['Low DOS'])}</td>
                    <td class="num" style="color:var(--healthy-fg);font-weight:700">${fmtInt(row['Healthy DOS'])}</td>
                    <td class="num" style="color:var(--overstock-fg);font-weight:700">${fmtInt(row['High DOS'])}</td>
                    <td class="num" style="color:var(--text-muted)">${fmtInt(row['N/A'])}</td>
                    <td class="num">${fmtDos(row.avgDos)}</td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      <!-- Right Column: Signature Weather Tracker Card + Stock Alerts -->
      <div class="dashboard-side-col">
        ${renderWeatherWidget(weather, settings)}

        <!-- D. Priority Stock Alert Card -->
        <article class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Stock Alerts</h2>
              <p class="card-subtitle">Diurutkan berdasarkan tingkat urgensi</p>
            </div>
            <button class="btn btn-soft btn-sm" data-nav-page="rotation">View All</button>
          </div>
          ${
            priorityAlerts.length === 0
              ? `<div class="empty-state"><h4>Semua stok dalam kondisi sehat</h4><p>Tidak ada alert stockout atau shortage pada filter saat ini.</p></div>`
              : `<div class="alert-list">
                  ${priorityAlerts
                    .map(
                      (p) => `
                    <div class="alert-row" data-open-product="${escapeHtml(p.sku)}">
                      <div style="min-width:0;flex:1">
                        <div class="alert-row-title">${escapeHtml(p.name)}</div>
                        <div class="alert-row-meta">
                          ${escapeHtml(p.category)} · Stock: <strong>${fmtInt(p.mainStock)}</strong> · DOS: ${p.dos !== null ? `<strong>${fmtDec(p.dos, 1)}d</strong>` : 'N/A'}
                          ${p.availableSources.length ? ` · <span style="color:var(--blue-600);font-weight:600">Avail at ${escapeHtml(p.availableSources[0].code)} (${fmtInt(p.availableSources[0].stock)})</span>` : ''}
                        </div>
                      </div>
                      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex-shrink:0">
                        ${statusBadge(p.status)}
                        <span style="font-size:11px;color:var(--text-muted)">${escapeHtml(p.recommendedAction)}</span>
                      </div>
                    </div>
                  `,
                    )
                    .join('')}
                </div>`
          }
        </article>
      </div>
    </section>
  `;
}

function renderWeatherWidget(weather, settings) {
  if (!weather) {
    return `
      <article class="weather-card">
        <div class="weather-hero">
          <div class="weather-loc-name">${ICONS.pin} ${escapeHtml(settings.weatherLocation.name)}</div>
          <div style="padding:26px 0;font-size:13px;opacity:0.9">Memuat data cuaca real-time…</div>
        </div>
      </article>
    `;
  }

  if (!weather.available) {
    return `
      <article class="weather-card">
        <div class="weather-hero">
          <div class="weather-hero-top">
            <div>
              <div class="weather-loc-name">${ICONS.pin} ${escapeHtml(settings.weatherLocation.name)}</div>
              <div class="weather-loc-sub">${escapeHtml(settings.weatherLocation.region || '')}</div>
            </div>
            <button class="btn btn-sm" id="btn-refresh-weather" style="background:rgba(255,255,255,0.2);color:#fff;border-color:rgba(255,255,255,0.25)">Retry</button>
          </div>
          <div style="margin-top:18px;padding:14px;border-radius:14px;background:rgba(255,255,255,0.16);font-size:13px;line-height:1.45">
            ${escapeHtml(weather.message || 'Data cuaca sementara tidak tersedia.')}
          </div>
        </div>
        <div class="weather-body">
          <div class="weather-footer">
            <span>Open-Meteo Real-Time</span>
            <button class="btn btn-soft btn-sm" data-nav-page="settings">Change Location</button>
          </div>
        </div>
      </article>
    `;
  }

  const cur = weather.current;
  const hourlyPreview = weather.hourlyForecast.slice(0, 6);
  const weekTemps = weather.weeklyForecast.flatMap((d) => [d.minTemp, d.maxTemp]);
  const weekMin = Math.min(...weekTemps, 20);
  const weekMax = Math.max(...weekTemps, 35);
  const weekSpan = Math.max(1, weekMax - weekMin);

  const primaryAlert = weather.alerts[0] || null;

  return `
    <article class="weather-card" aria-label="Real-time Local Weather">
      <div class="weather-hero">
        <div class="weather-hero-top">
          <div>
            <div class="weather-loc-name">
              <span style="width:15px;height:15px;display:inline-flex">${ICONS.pin}</span>
              ${escapeHtml(weather.location.name)}
            </div>
            <div class="weather-loc-sub">${escapeHtml(weather.location.region)} · ${escapeHtml(weather.location.timezone)}</div>
          </div>
          <button id="btn-refresh-weather" class="btn btn-sm" title="Refresh weather" style="background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.24);padding:0 9px">
            ${ICONS.refresh}
          </button>
        </div>

        <div class="weather-temp-row">
          <div>
            <div class="weather-temp-big tabular-nums">${cur.temp}°</div>
            <div class="weather-cond-block">${escapeHtml(cur.condition.label)}</div>
            <div class="weather-hl tabular-nums">H: ${cur.high ?? '—'}° · L: ${cur.low ?? '—'}° · Feels ${cur.feelsLike}°</div>
          </div>
          <div class="weather-icon-big">${weatherSvg(cur.condition.icon, 64)}</div>
        </div>

        <div class="weather-metrics-strip">
          <div class="weather-metric-pill">
            <div class="weather-metric-label">Precipitation</div>
            <div class="weather-metric-val tabular-nums">${cur.precipProbToday ?? 0}% · ${cur.precipitation}mm</div>
          </div>
          <div class="weather-metric-pill">
            <div class="weather-metric-label">Sunrise</div>
            <div class="weather-metric-val tabular-nums">${escapeHtml(cur.sunrise)}</div>
          </div>
          <div class="weather-metric-pill">
            <div class="weather-metric-label">Sunset</div>
            <div class="weather-metric-val tabular-nums">${escapeHtml(cur.sunset)}</div>
          </div>
        </div>

        <div class="weather-sparkline-box">
          <div style="display:flex;justify-content:space-between;font-size:11px;opacity:0.86;margin-bottom:4px">
            <span>Hourly Temperature Trend</span>
            <span>Wind ${cur.windSpeed} km/h · RH ${cur.humidity ?? '—'}%</span>
          </div>
          ${buildWeatherSparklineSvg(weather.hourlyForecast)}
          <div class="weather-hourly-row">
            ${hourlyPreview
              .map(
                (h) => `
              <div class="weather-hour-item">
                <span style="opacity:0.82">${escapeHtml(h.hourLabel)}</span>
                <span class="weather-hour-temp tabular-nums">${h.temp}°</span>
                <span style="opacity:0.78;font-size:10px">${h.precipProb}%</span>
              </div>
            `,
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="weather-body">
        ${
          primaryAlert
            ? `<div class="weather-alert-box ${primaryAlert.level}">
                 <span style="width:16px;height:16px;flex-shrink:0;margin-top:1px">${ICONS.alert}</span>
                 <div><strong>${escapeHtml(primaryAlert.title)}:</strong> ${escapeHtml(primaryAlert.detail)}</div>
               </div>`
            : `<div class="weather-alert-box clear">
                 <span style="font-weight:700">✓</span>
                 <div>No active weather advisories for ${escapeHtml(weather.location.name)}.</div>
               </div>`
        }

        <div style="font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:10px;display:flex;justify-content:space-between">
          <span>7-Day Forecast</span>
          <span style="font-weight:500;color:var(--text-muted)">Min / Max °C</span>
        </div>

        <div class="weather-weekly-list">
          ${weather.weeklyForecast
            .map((d) => {
              const leftPct = ((d.minTemp - weekMin) / weekSpan) * 100;
              const widthPct = Math.max(12, ((d.maxTemp - d.minTemp) / weekSpan) * 100);
              return `
                <div class="weather-day-row">
                  <span class="weather-day-label">${escapeHtml(d.dayLabel)}</span>
                  <span title="${escapeHtml(d.condition.label)}" style="display:inline-flex">${weatherSvg(d.condition.icon, 22, 'card')}</span>
                  <span class="tabular-nums" style="color:var(--text-muted);text-align:right">${d.minTemp}°</span>
                  <div class="weather-temp-bar-track">
                    <div class="weather-temp-bar-fill" style="left:${leftPct.toFixed(1)}%;width:${Math.min(100 - leftPct, widthPct).toFixed(1)}%"></div>
                  </div>
                  <span class="tabular-nums" style="font-weight:700;text-align:right">${d.maxTemp}°</span>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="weather-footer">
          <span>Updated: ${escapeHtml(fmtTimestamp(weather.fetchedAt, weather.location.timezone))}</span>
          <button class="btn btn-soft btn-sm" style="height:26px;font-size:11px" data-nav-page="settings">Location</button>
        </div>
      </div>
    </article>
  `;
}

function filterMainProductsForOverview(mainProducts, ui) {
  const q = String(ui.globalSearch || '').trim().toLowerCase();
  if (!q) return mainProducts;
  return mainProducts.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q),
  );
}

/* ============================================================================
   PAGE 2 — STOCK MONITORING (DOS & STOCK MONITORING)
   ============================================================================ */
export function renderMonitoringPage(state) {
  const { model, ui, settings } = state;
  const f = ui.monitoring;

  const filtered = getFilteredMonitoringRows(model, ui);
  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(Math.max(1, f.page), totalPages);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const riskCount = model.mainProducts.filter(
    (p) => p.status === 'Stockout' || p.status === 'Shortage' || p.status === 'Low Stock',
  ).length;

  return `
    <div class="info-banner" style="flex-wrap:nowrap">
      <div style="min-width:0">
        <strong>Formula:</strong> <code>DOS = Current Stock ÷ Avg Daily Sales</code>
        &nbsp;·&nbsp; Lookback: <strong>${escapeHtml(model.meta.dosWindow.label)}</strong> (${model.meta.dosWindow.start || '—'} – ${model.meta.dosWindow.end || '—'})
        &nbsp;·&nbsp; ADS = 0 → <strong>N/A</strong>
      </div>
      <button class="btn btn-soft btn-sm" style="flex-shrink:0" data-nav-page="settings">Adjust DOS Settings</button>
    </div>

    <article class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">DOS &amp; Stock Monitoring — ${escapeHtml(model.meta.mainStoreName)} (${escapeHtml(model.meta.mainStoreCode)})</h2>
          <p class="card-subtitle">Menampilkan ${fmtInt(filtered.length)} dari ${fmtInt(model.mainProducts.length)} SKU toko utama · Klik baris produk untuk detail &amp; stok area</p>
        </div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-export="monitoring-csv">${ICONS.download} Export CSV</button>
          <button class="btn btn-primary btn-sm" data-export="monitoring-xlsx">${ICONS.download} Export Excel</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="filter-group">
          <input id="mon-search" class="input" type="search" placeholder="Search product name or SKU…" value="${escapeHtml(f.search)}" style="width:230px" />
          <select id="mon-group" class="select" aria-label="Filter Product Group">
            <option value="all" ${f.group === 'all' ? 'selected' : ''}>All Groups</option>
            <option value="Device" ${f.group === 'Device' ? 'selected' : ''}>Device Only</option>
            <option value="Accessories" ${f.group === 'Accessories' ? 'selected' : ''}>Accessories Only</option>
          </select>
          <select id="mon-category" class="select" aria-label="Filter Category">
            <option value="all" ${f.category === 'all' ? 'selected' : ''}>All Categories</option>
            <optgroup label="Device">
              ${model.categories.device.map((c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </optgroup>
            <optgroup label="Accessories">
              ${model.categories.accessories.map((c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </optgroup>
          </select>
          <select id="mon-status" class="select" aria-label="Filter Stock Status">
            <option value="all" ${f.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="Stockout" ${f.status === 'Stockout' ? 'selected' : ''}>Stockout</option>
            <option value="Shortage" ${f.status === 'Shortage' ? 'selected' : ''}>Shortage</option>
            <option value="Low Stock" ${f.status === 'Low Stock' ? 'selected' : ''}>Low Stock</option>
            <option value="Healthy Stock" ${f.status === 'Healthy Stock' ? 'selected' : ''}>Healthy Stock</option>
            <option value="Overstock" ${f.status === 'Overstock' ? 'selected' : ''}>Overstock</option>
          </select>
          <button id="mon-risk-toggle" class="btn btn-sm ${f.atRiskOnly ? 'btn-primary' : 'btn-secondary'}">
            Stockout Risk Soon (${fmtInt(riskCount)})
          </button>
        </div>

        <div class="filter-group">
          <select id="mon-sort" class="select" aria-label="Sort by">
            <option value="dos_asc" ${f.sort === 'dos_asc' ? 'selected' : ''}>Sort: Lowest DOS First</option>
            <option value="dos_desc" ${f.sort === 'dos_desc' ? 'selected' : ''}>Sort: Highest DOS First</option>
            <option value="sales_desc" ${f.sort === 'sales_desc' ? 'selected' : ''}>Sort: Highest Sales Qty</option>
            <option value="stock_asc" ${f.sort === 'stock_asc' ? 'selected' : ''}>Sort: Lowest Stock</option>
            <option value="stock_desc" ${f.sort === 'stock_desc' ? 'selected' : ''}>Sort: Highest Stock</option>
            <option value="name_asc" ${f.sort === 'name_asc' ? 'selected' : ''}>Sort: Product Name A–Z</option>
          </select>
        </div>
      </div>

      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sortable" data-mon-sort-col="name">Product Name</th>
              <th>Category</th>
              <th class="num sortable" data-mon-sort-col="stock">Current Stock</th>
              <th class="num sortable" data-mon-sort-col="sales">Sales Qty (${escapeHtml(model.meta.dosWindow.label)})</th>
              <th class="num">Avg Daily Sales</th>
              <th class="num sortable" data-mon-sort-col="dos">DOS</th>
              <th>Stock Status</th>
            </tr>
          </thead>
          <tbody>
            ${
              pageRows.length === 0
                ? `<tr><td colspan="7"><div class="empty-state"><h4>Tidak ada produk yang cocok</h4><p>Coba ubah filter kategori, status, atau kata kunci pencarian.</p></div></td></tr>`
                : pageRows
                    .map(
                      (p) => `
                  <tr class="clickable" data-open-product="${escapeHtml(p.sku)}">
                    <td>
                      <div class="product-cell-name">${escapeHtml(p.name)}</div>
                      <div class="product-cell-sku">${escapeHtml(p.sku)} · ${escapeHtml(p.brand)}</div>
                    </td>
                    <td>
                      <span class="badge badge-no-dot ${p.productGroup === 'Device' ? 'badge-blue' : 'badge-na'}">${escapeHtml(p.category)}</span>
                    </td>
                    <td class="num">
                      <strong>${fmtInt(p.mainStock)}</strong>
                      ${p.mainReserved > 0 ? `<div style="font-size:10.5px;color:var(--text-muted)">Res: ${fmtInt(p.mainReserved)}</div>` : ''}
                    </td>
                    <td class="num">${fmtInt(p.salesLookbackQty)}</td>
                    <td class="num">${p.avgDailySales !== null ? fmtDec(p.avgDailySales, 2) : '<span class="na-text">N/A</span>'}</td>
                    <td class="num">${dosProgressBar(p.dos, settings.dosThresholds)}</td>
                    <td>${statusBadge(p.status)}</td>
                  </tr>
                `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>

      <div class="pagination-bar">
        <div>Showing ${filtered.length ? (currentPage - 1) * pageSize + 1 : 0}–${Math.min(currentPage * pageSize, filtered.length)} of ${fmtInt(filtered.length)} products</div>
        <div class="filter-group">
          <button class="btn btn-secondary btn-sm" data-mon-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Previous</button>
          <span style="font-weight:600">Page ${currentPage} / ${totalPages}</span>
          <button class="btn btn-secondary btn-sm" data-mon-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next</button>
        </div>
      </div>
    </article>
  `;
}

export function getFilteredMonitoringRows(model, ui) {
  const f = ui.monitoring;
  const q = String(f.search || ui.globalSearch || '').trim().toLowerCase();

  let list = model.mainProducts.filter((p) => {
    if (f.group !== 'all' && p.productGroup !== f.group) return false;
    if (f.category !== 'all') {
      if (f.category === 'Accessories') {
        if (p.productGroup !== 'Accessories') return false;
      } else if (p.category !== f.category) {
        return false;
      }
    }
    if (f.status !== 'all' && p.status !== f.status) return false;
    if (f.atRiskOnly && !['Stockout', 'Shortage', 'Low Stock'].includes(p.status)) return false;
    if (
      q &&
      !p.name.toLowerCase().includes(q) &&
      !p.sku.toLowerCase().includes(q) &&
      !p.brand.toLowerCase().includes(q) &&
      !p.category.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  list.sort((a, b) => {
    switch (f.sort) {
      case 'dos_asc': {
        const da = a.dos === null ? Number.POSITIVE_INFINITY : a.dos;
        const db = b.dos === null ? Number.POSITIVE_INFINITY : b.dos;
        if (da !== db) return da - db;
        return b.salesLookbackQty - a.salesLookbackQty;
      }
      case 'dos_desc': {
        const da = a.dos === null ? -1 : a.dos;
        const db = b.dos === null ? -1 : b.dos;
        return db - da;
      }
      case 'sales_desc':
        return b.salesLookbackQty - a.salesLookbackQty || a.mainStock - b.mainStock;
      case 'stock_asc':
        return a.mainStock - b.mainStock || b.salesLookbackQty - a.salesLookbackQty;
      case 'stock_desc':
        return b.mainStock - a.mainStock;
      case 'name_asc':
        return a.name.localeCompare(b.name);
      default:
        return 0;
    }
  });

  return list;
}

/* ============================================================================
   PAGE 3 — BEST SELLING (STRICTLY SEPARATED TOP 10 DEVICE & TOP 10 ACCESSORIES)
   ============================================================================ */
export function renderBestSellingPage(state) {
  const { model, ui } = state;
  const period = ui.bestSellingPeriod || 'monthly';
  const rankings = getBestSellingRankings(model, period, { search: ui.globalSearch });

  const periodDesc =
    period === 'daily'
      ? `Latest Sales Day (${model.meta.maxSalesDate || '—'})`
      : period === 'weekly'
        ? `Last 7 Days ending ${model.meta.maxSalesDate || '—'}`
        : `Current Month MTD (${model.meta.maxSalesDate ? model.meta.maxSalesDate.slice(0, 7) : '—'})`;

  return `
    <div class="info-banner">
      <div>
        <strong>Main Store Ranking (${escapeHtml(model.meta.mainStoreCode)}):</strong>
        Ranking penjualan menggunakan data aktual toko utama saja · Periode aktif: <strong>${escapeHtml(periodDesc)}</strong> ·
        <strong>Device</strong> (iPhone, iPad, MacBook, Apple Watch) dan <strong>Accessories</strong> dipisahkan secara tegas.
      </div>
      <div class="segmented" role="group" aria-label="Best Selling Period">
        <button data-bs-period="daily" class="${period === 'daily' ? 'active' : ''}">Daily</button>
        <button data-bs-period="weekly" class="${period === 'weekly' ? 'active' : ''}">Weekly</button>
        <button data-bs-period="monthly" class="${period === 'monthly' ? 'active' : ''}">Monthly</button>
      </div>
    </div>

    <!-- Two Strictly Separated Cards: A. Top 10 Device | B. Top 10 Accessories -->
    <section class="two-col-grid">
      <!-- A. Top 10 Device -->
      <article class="card">
        <div class="card-header" style="flex-wrap:nowrap">
          <div style="min-width:0">
            <h2 class="card-title">Top 10 Device</h2>
            <p class="card-subtitle">iPhone · iPad · MacBook · Apple Watch</p>
          </div>
          <div class="filter-group" style="flex-shrink:0">
            <button class="btn btn-secondary btn-sm" data-export="bs-device-csv">${ICONS.download} CSV</button>
            <button class="btn btn-soft btn-sm" data-export="bs-device-xlsx">${ICONS.download} Excel</button>
          </div>
        </div>
        ${renderBestSellingTable(rankings.devices, 'device')}
      </article>

      <!-- B. Top 10 Accessories -->
      <article class="card">
        <div class="card-header" style="flex-wrap:nowrap">
          <div style="min-width:0">
            <h2 class="card-title">Top 10 Accessories</h2>
            <p class="card-subtitle">Adapters · Cases · Screen · Audio · Cables</p>
          </div>
          <div class="filter-group" style="flex-shrink:0">
            <button class="btn btn-secondary btn-sm" data-export="bs-acc-csv">${ICONS.download} CSV</button>
            <button class="btn btn-soft btn-sm" data-export="bs-acc-xlsx">${ICONS.download} Excel</button>
          </div>
        </div>
        ${renderBestSellingTable(rankings.accessories, 'accessories')}
      </article>
    </section>

    <!-- Cross-Store Stock Monitoring Charts Beneath Top 10 -->
    <section class="two-col-grid" style="margin-top:18px">
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Bagan Stok Toko Lain &amp; DC — Top 10 Device</h2>
            <p class="card-subtitle">Monitoring cepat ketersediaan produk Device terlaris di X089, X235 (terdekat), X148, dan DC</p>
          </div>
        </div>
        <div class="chart-wrap-tall">
          <canvas id="chart-bs-device-stores"></canvas>
        </div>
      </article>

      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Bagan Stok Toko Lain &amp; DC — Top 10 Accessories</h2>
            <p class="card-subtitle">Monitoring cepat ketersediaan produk Accessories terlaris di X089, X235 (terdekat), X148, dan DC</p>
          </div>
        </div>
        <div class="chart-wrap-tall">
          <canvas id="chart-bs-acc-stores"></canvas>
        </div>
      </article>
    </section>

    <!-- Quick Cross-Store Availability Matrix for Top 10 -->
    ${renderTop10CrossStoreMatrix(model, rankings, ui.bestSellingMatrixTab || 'device')}
  `;
}

function renderTop10CrossStoreMatrix(model, rankings, activeTab) {
  const rows = activeTab === 'accessories' ? rankings.accessories : rankings.devices;
  const emptyMainCount = rows.filter((r) => r.currentStock === 0).length;

  return `
    <article class="card" style="margin-top:18px">
      <div class="card-header">
        <div>
          <h2 class="card-title">Quick Stock Check — Top 10 di Seluruh Toko &amp; DC</h2>
          <p class="card-subtitle">
            Deteksi cepat toko penyedia apabila stok produk laris kosong di ${escapeHtml(model.meta.mainStoreCode)}
            ${emptyMainCount > 0 ? `· <strong style="color:var(--stockout-fg)">${emptyMainCount} produk sedang Stockout di toko utama</strong>` : '· Semua produk Top 10 tersedia di toko utama'}
          </p>
        </div>
        <div class="segmented" role="tablist">
          <button data-bs-matrix-tab="device" class="${activeTab === 'device' ? 'active' : ''}">Top 10 Device</button>
          <button data-bs-matrix-tab="accessories" class="${activeTab === 'accessories' ? 'active' : ''}">Top 10 Accessories</button>
        </div>
      </div>

      ${
        rows.length === 0
          ? `<div class="empty-state"><h4>Belum ada data Top 10 untuk periode ini</h4></div>`
          : `<div class="table-scroll">
               <table class="data-table compact">
                 <thead>
                   <tr>
                     <th style="width:42px">Rank</th>
                     <th>Product Name</th>
                     <th class="num">Sales</th>
                     ${model.locations
                       .map(
                         (l) =>
                           `<th class="num" title="${escapeHtml(l.rawName)}">${escapeHtml(l.code)}<div style="font-size:9.5px;font-weight:500;text-transform:none">${l.code === 'X089' ? 'Main' : l.code === 'X235' ? 'Terdekat' : l.type === 'dc' ? 'DC' : 'Store'}</div></th>`,
                       )
                       .join('')}
                     <th>Ketersediaan Area</th>
                     <th style="text-align:right">Aksi Cepat</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${rows
                     .map((r) => {
                       const x235Stock = r.byLocation?.['X235']?.actual ?? 0;
                       const availOther = model.locations
                         .filter((l) => l.code !== model.meta.mainStoreCode && (r.byLocation?.[l.code]?.actual ?? 0) > 0)
                         .map((l) => `${l.code} (${fmtInt(r.byLocation[l.code].actual)})`);
                       return `
                         <tr class="clickable" data-open-product="${escapeHtml(r.sku)}">
                           <td><span class="rank-pill ${r.rank <= 3 ? 'top-3' : ''}">#${r.rank}</span></td>
                           <td>
                             <div class="product-cell-name" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
                             <div class="product-cell-sku">${escapeHtml(r.category)} · ${escapeHtml(r.sku)}</div>
                           </td>
                           <td class="num"><strong style="color:var(--blue-600)">${fmtInt(r.salesQty)}</strong></td>
                           ${model.locations
                             .map((l) => {
                               const qty = r.byLocation?.[l.code]?.actual ?? 0;
                               if (l.code === model.meta.mainStoreCode) {
                                 return `<td class="num">${qty === 0 ? `<span class="stock-zero-pill">0</span>` : `<strong>${fmtInt(qty)}</strong>`}</td>`;
                               }
                               if (qty > 0 && r.currentStock === 0) {
                                 return `<td class="num"><span class="stock-avail-pill">${fmtInt(qty)}</span></td>`;
                               }
                               return `<td class="num" style="${qty > 0 ? 'font-weight:650' : 'color:var(--text-muted)'}">${fmtInt(qty)}</td>`;
                             })
                             .join('')}
                           <td style="font-size:11.5px">
                             ${
                               availOther.length
                                 ? `<span style="color:var(--healthy-fg);font-weight:600">${escapeHtml(availOther.join(' · '))}</span>`
                                 : `<span style="color:var(--text-muted)">Kosong di semua toko &amp; DC</span>`
                             }
                           </td>
                           <td style="text-align:right">
                             ${
                               x235Stock > 0
                                 ? `<button class="btn btn-soft btn-sm" data-add-to-draft="${escapeHtml(r.sku)}">+ Request X235</button>`
                                 : availOther.length > 0
                                   ? `<button class="btn btn-secondary btn-sm" data-manual-check-sku="${escapeHtml(r.sku)}">Cek Manual</button>`
                                   : `<span class="badge badge-na badge-no-dot">Order HQ</span>`
                             }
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

function renderBestSellingTable(rows, kind) {
  if (!rows.length) {
    return `<div class="empty-state"><h4>Belum ada transaksi ${kind === 'device' ? 'Device' : 'Accessories'}</h4><p>Coba pilih periode Weekly atau Monthly.</p></div>`;
  }
  const maxSales = Math.max(1, ...rows.map((r) => r.salesQty));

  return `
    <div class="table-scroll">
      <table class="data-table compact">
        <thead>
          <tr>
            <th style="width:42px">Rank</th>
            <th>Product Name</th>
            <th class="num">Sales</th>
            <th class="num">Stock</th>
            <th class="num">DOS</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((r) => {
              const barPct = Math.max(8, (r.salesQty / maxSales) * 100);
              return `
                <tr class="clickable" data-open-product="${escapeHtml(r.sku)}">
                  <td><span class="rank-pill ${r.rank <= 3 ? 'top-3' : ''}">#${r.rank}</span></td>
                  <td>
                    <div class="product-cell-name" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
                    <div class="product-cell-sku" style="display:flex;align-items:center;gap:6px;margin-top:3px">
                      <span>${escapeHtml(r.category)}</span>
                      <span style="flex:1;max-width:72px;height:4px;border-radius:999px;background:#e8f0fa;overflow:hidden;display:inline-block">
                        <span style="display:block;height:100%;width:${barPct.toFixed(1)}%;background:var(--blue-500);border-radius:999px"></span>
                      </span>
                    </div>
                  </td>
                  <td class="num"><strong style="color:var(--blue-600)">${fmtInt(r.salesQty)}</strong></td>
                  <td class="num"><strong>${fmtInt(r.currentStock)}</strong></td>
                  <td class="num">${fmtDos(r.dos)}</td>
                  <td>${statusBadge(r.status)}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
