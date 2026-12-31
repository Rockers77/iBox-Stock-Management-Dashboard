/**
 * Main Application Controller
 * Manages unified state, routing across all 7 pages, interactive Chart.js visuals,
 * live Google Sheets auto-refresh, real-time Open-Meteo weather, global search,
 * product detail modal, stock request modal, and CSV/Excel exports.
 */
import { loadSettings, saveSettings, resetSettings, WEATHER_PRESETS } from './config.js';
import {
  fetchInventoryData,
  buildInventoryModel,
  getBestSellingRankings,
  getStockVsSalesTrend,
  getDosDistributionByCategory,
  getRecommendedRotationForStore,
} from './data-engine.js';
import { fetchRealtimeWeather, searchWeatherCities } from './weather-service.js';
import {
  loadStockRequests,
  createStockRequest,
  updateStockRequestStatus,
  loadManualQueues,
  saveManualQueues,
} from './requests-store.js';
import {
  exportToCsv,
  exportToExcel,
  exportStockRequestTemplateExcel,
  exportStockRequestTemplatePng,
  copyStockRequestTemplatePng,
} from './export-utils.js';
import { ICONS } from './icons.js';
import {
  escapeHtml,
  fmtInt,
  fmtDec,
  fmtDos,
  fmtDosPlain,
  fmtNullableInt,
  fmtTimestamp,
  fmtHeaderDate,
  statusBadge,
  actionBadge,
  showToast,
} from './ui-helpers.js';
import {
  renderDashboardPage,
  renderMonitoringPage,
  renderBestSellingPage,
  getFilteredMonitoringRows,
} from './pages-overview.js';
import {
  renderRotationPage,
  renderRequestPage,
  renderStoresPage,
  renderSettingsPage,
  renderRefreshLogPage,
  getFilteredRotationRows,
  getFilteredStoreMatrixRows,
  getFilteredRefreshLogs,
} from './pages-operations.js';
import {
  buildDataFingerprint,
  compareFingerprints,
  loadBrowserRefreshLogs,
  appendBrowserRefreshLog,
  clearBrowserRefreshLogs,
  fetchServerRefreshLogs,
  mergeRefreshLogs,
} from './sync-log-store.js';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', title: 'Stock Overview', icon: ICONS.dashboard },
  { id: 'monitoring', label: 'Stock Monitoring', title: 'DOS & Stock Monitoring', icon: ICONS.monitoring },
  { id: 'bestselling', label: 'Best Selling', title: 'Top 10 Best Selling', icon: ICONS.bestselling },
  { id: 'rotation', label: 'Stock Rotation', title: 'Stock Rotation & Shortage', icon: ICONS.rotation },
  { id: 'request', label: 'Stock Request', title: 'Stock Request & Transfer', icon: ICONS.request },
  { id: 'stores', label: 'Store & DC', title: 'Store & DC Inventory', icon: ICONS.stores },
  { id: 'logs', label: 'Refresh Log', title: 'Data Refresh & Sync Log', icon: ICONS.history },
  { id: 'settings', label: 'Settings', title: 'Settings & Configuration', icon: ICONS.settings },
];

const state = {
  settings: loadSettings(),
  parsed: null,
  model: null,
  weather: null,
  requests: loadStockRequests(),
  manualQueues: loadManualQueues(),
  browserLogs: loadBrowserRefreshLogs(),
  serverLogs: [],
  lastFingerprint: null,
  lastCheckedAt: null,
  unreadDataUpdates: 0,
  nextAutoRefreshAt: null,
  charts: {},
  refreshTimer: null,
  weatherTimer: null,
  isRefreshing: false,
  ui: {
    page: 'dashboard',
    sidebarExpanded: false,
    mobileSidebarOpen: false,
    globalSearch: '',
    periodMode: 'mtd', // 'daily' | 'mtd' | 'monthly'
    selectedMonth: '',
    trendGranularity: 'daily',
    trendCategory: 'all',
    bestSellingPeriod: 'monthly',
    bestSellingMatrixTab: 'device',
    monitoring: {
      search: '',
      group: 'all',
      category: 'all',
      status: 'all',
      atRiskOnly: false,
      sort: 'dos_asc',
      page: 1,
    },
    rotation: {
      tab: 'stockout',
      search: '',
      group: 'all',
      action: 'all',
    },
    request: {
      mode: 'store_to_store',
      templateSourceCode: 'X235',
      draftItems: [],
      draftInitialized: false,
      activeManualQueueStore: '',
      manualQueueDate: '',
      manualQueueNotes: '',
      search: '',
      category: 'Device',
      onlyAvailable: false,
      manualPage: 1,
      selectedSku: '',
      storeFilter: 'all',
      stockSort: 'desc',
      sort: 'urgency',
      historyStatus: 'all',
    },
    stores: {
      search: '',
      group: 'all',
      location: 'all',
      page: 1,
    },
    logs: {
      status: 'all',
      origin: 'all',
    },
  },
};

/* ============================================================================
   Bootstrap & Data Lifecycle
   ============================================================================ */
async function init() {
  bindGlobalListeners();
  renderSidebar();
  renderHeader();

  await Promise.all([
    loadInventory({ forceLive: false, trigger: 'Initial Load' }),
    loadWeather(),
  ]);
  scheduleTimers();
}

async function loadInventory({ forceLive = false, trigger = 'Manual Refresh' } = {}) {
  state.isRefreshing = true;
  renderHeader();
  const startedAt = Date.now();
  try {
    const [parsed, serverLogs] = await Promise.all([
      fetchInventoryData(state.settings, { forceLive }),
      fetchServerRefreshLogs(),
    ]);
    if (Array.isArray(serverLogs)) {
      state.serverLogs = serverLogs;
    }
    state.parsed = parsed;

    const nextFp = buildDataFingerprint(parsed, state.settings.mainStoreCode);
    const prevFp = state.lastFingerprint;
    const latestPrevLogHash =
      state.browserLogs[0]?.hash || state.serverLogs[0]?.hash || '';

    let diff;
    let status;
    if (prevFp) {
      diff = compareFingerprints(prevFp, nextFp);
      status = diff.changed ? 'Data Updated' : 'No Change';
    } else if (latestPrevLogHash && latestPrevLogHash === nextFp.combinedHash) {
      diff = {
        changed: false,
        stockRowsDelta: 0,
        salesRowsDelta: 0,
        mainStockDelta: 0,
        salesQtyDelta: 0,
        changedSkus: [],
        summary: `Sinkronisasi awal sesuai data terbaru (${nextFp.stockRows.toLocaleString('id-ID')} Stock · ${nextFp.salesRows.toLocaleString('id-ID')} Sales · latest ${nextFp.maxSalesDate || '—'}).`,
      };
      status = 'No Change';
    } else if (latestPrevLogHash && latestPrevLogHash !== nextFp.combinedHash) {
      const refEntry = state.browserLogs[0] || state.serverLogs[0];
      const stockDelta = refEntry?.stockRows != null ? nextFp.stockRows - refEntry.stockRows : 0;
      const salesDelta = refEntry?.salesRows != null ? nextFp.salesRows - refEntry.salesRows : 0;
      const mainStockDelta = refEntry?.mainTotalStock != null ? nextFp.mainTotalStock - refEntry.mainTotalStock : 0;
      const salesQtyDelta = refEntry?.totalSalesQty != null ? nextFp.totalSalesQty - refEntry.totalSalesQty : 0;
      const parts = [];
      if (salesDelta !== 0) parts.push(`Sales rows ${salesDelta > 0 ? '+' : ''}${salesDelta}`);
      if (salesQtyDelta !== 0) parts.push(`Sales qty ${salesQtyDelta > 0 ? '+' : ''}${salesQtyDelta}`);
      if (stockDelta !== 0) parts.push(`Stock rows ${stockDelta > 0 ? '+' : ''}${stockDelta}`);
      if (mainStockDelta !== 0) parts.push(`Main Stock ${mainStockDelta > 0 ? '+' : ''}${mainStockDelta}`);
      if (nextFp.maxSalesDate && refEntry?.maxSalesDate && nextFp.maxSalesDate !== refEntry.maxSalesDate) {
        parts.push(`Latest date → ${nextFp.maxSalesDate}`);
      }
      diff = {
        changed: true,
        stockRowsDelta: stockDelta,
        salesRowsDelta: salesDelta,
        mainStockDelta,
        salesQtyDelta,
        changedSkus: [],
        summary: parts.length ? parts.join(' · ') : 'Update baru terdeteksi dari Google Sheets.',
      };
      status = 'Data Updated';
    } else {
      diff = compareFingerprints(null, nextFp);
      status = 'Initial Sync';
    }

    state.lastFingerprint = nextFp;
    state.lastCheckedAt = new Date().toISOString();

    // Only record genuine data updates (or first-ever baseline) so Refresh Log is never cluttered by No Change checks
    if (status === 'Data Updated' || status === 'Initial Sync') {
      const { list } = appendBrowserRefreshLog({
        timestamp: parsed.syncedAt || new Date().toISOString(),
        trigger,
        syncMode: parsed.syncMode,
        status,
        stockRows: nextFp.stockRows,
        salesRows: nextFp.salesRows,
        mainTotalStock: nextFp.mainTotalStock,
        totalSalesQty: nextFp.totalSalesQty,
        maxSalesDate: nextFp.maxSalesDate,
        stockRowsDelta: diff.stockRowsDelta,
        salesRowsDelta: diff.salesRowsDelta,
        mainStockDelta: diff.mainStockDelta,
        salesQtyDelta: diff.salesQtyDelta,
        changedSkus: diff.changedSkus,
        hash: nextFp.combinedHash,
        durationMs: Date.now() - startedAt,
        summary: diff.summary,
      });
      state.browserLogs = list;
    }

    if (status === 'Data Updated' && state.ui.page !== 'logs') {
      state.unreadDataUpdates += 1;
    }

    rebuildModel();
    renderAll();

    if (status === 'Data Updated') {
      showToast(`Update baru Google Sheets: ${diff.summary}`);
    } else if (forceLive && trigger === 'Manual Refresh') {
      showToast('Google Sheets diperiksa — data sudah paling baru.');
    }
  } catch (err) {
    console.error(err);
    const { list } = appendBrowserRefreshLog({
      trigger,
      syncMode: state.settings.preferLiveSheetFetch ? 'live-google-sheets' : 'snapshot',
      status: 'Error',
      durationMs: Date.now() - startedAt,
      summary: `Gagal refresh: ${err.message}`,
    });
    state.browserLogs = list;

    if (!state.model) {
      document.getElementById('page-root').innerHTML = `
        <div class="card empty-state">
          <h4>Gagal memuat data Google Sheets</h4>
          <p>${escapeHtml(err.message)}</p>
          <button class="btn btn-primary" id="btn-retry-load" style="margin-top:12px">Coba Lagi</button>
        </div>
      `;
      document.getElementById('btn-retry-load')?.addEventListener('click', () => loadInventory({ forceLive: true, trigger: 'Manual Refresh' }));
    } else {
      showToast(`Refresh gagal: ${err.message}`);
      renderAll();
    }
  } finally {
    state.isRefreshing = false;
    renderHeader();
  }
}

async function loadWeather() {
  state.weather = await fetchRealtimeWeather(state.settings.weatherLocation);
  if (state.model && state.ui.page === 'dashboard') {
    renderPage();
  }
  renderHeader();
}

function resetDraftToRecommendedX235() {
  if (!state.model) return;
  const rec = getRecommendedRotationForStore(state.model, state.ui.request.templateSourceCode || 'X235', {
    minCount: 3,
    defaultCount: 5,
  });
  state.ui.request.draftItems = rec.defaultItems.map((it) => ({
    sku: it.sku,
    reqQty: it.suggestedReq,
  }));
  state.ui.request.draftInitialized = true;
}

function rebuildModel() {
  if (!state.parsed) return;
  state.model = buildInventoryModel(state.parsed, state.settings, {
    periodMode: state.ui.periodMode,
    month: state.ui.selectedMonth || undefined,
  });
  if (!state.ui.selectedMonth && state.model.meta.availableMonths.length) {
    state.ui.selectedMonth = state.model.meta.availableMonths[0];
  }
  if (!state.ui.request.draftInitialized) {
    resetDraftToRecommendedX235();
  }
}

function scheduleTimers() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  if (state.weatherTimer) clearInterval(state.weatherTimer);

  const mins = Number(state.settings.autoRefreshMinutes) || 0;
  if (mins > 0) {
    const ms = mins * 60 * 1000;
    state.nextAutoRefreshAt = new Date(Date.now() + ms).toISOString();
    state.refreshTimer = setInterval(() => {
      state.nextAutoRefreshAt = new Date(Date.now() + ms).toISOString();
      loadInventory({ forceLive: true, trigger: 'Auto Refresh' });
    }, ms);
  } else {
    state.nextAutoRefreshAt = null;
  }
  state.weatherTimer = setInterval(() => loadWeather(), 15 * 60 * 1000);
}

/* ============================================================================
   Render Pipeline
   ============================================================================ */
function renderAll() {
  renderSidebar();
  renderHeader();
  renderPage();
}

function renderSidebar() {
  const appEl = document.getElementById('app');
  const sidebarEl = document.getElementById('sidebar');
  if (!sidebarEl) return;

  appEl.classList.toggle('sidebar-expanded', state.ui.sidebarExpanded);
  sidebarEl.classList.toggle('expanded', state.ui.sidebarExpanded);
  sidebarEl.classList.toggle('mobile-open', state.ui.mobileSidebarOpen);

  const alertCount = state.model
    ? state.model.kpis.totalStockout + state.model.kpis.totalShortage
    : 0;
  const pendingReqs = state.requests.filter((r) => r.status === 'Pending').length;

  sidebarEl.innerHTML = `
    <div class="sidebar-brand" id="sidebar-brand-toggle" title="Toggle sidebar">
      <div class="brand-mark">${ICONS.logo}</div>
      <div class="brand-text">
        <span class="brand-title">iBox Stock</span>
        <span class="brand-sub">${escapeHtml(state.settings.mainStoreCode)} · Monitor</span>
      </div>
    </div>

    <nav class="sidebar-nav">
      ${NAV_ITEMS.map((item) => {
        const badge =
          item.id === 'rotation' && alertCount > 0
            ? `<span class="nav-badge">${alertCount > 99 ? '99+' : alertCount}</span>`
            : item.id === 'request' && pendingReqs > 0
              ? `<span class="nav-badge" style="background:var(--blue-500)">${pendingReqs}</span>`
              : item.id === 'logs' && state.unreadDataUpdates > 0
                ? `<span class="nav-badge" style="background:#10b981">${state.unreadDataUpdates}</span>`
                : '';
        return `
          <button
            class="nav-item ${state.ui.page === item.id ? 'active' : ''}"
            data-nav-page="${item.id}"
            data-tooltip="${escapeHtml(item.label)}"
            aria-label="${escapeHtml(item.label)}"
            aria-current="${state.ui.page === item.id ? 'page' : 'false'}"
          >
            ${item.icon}
            <span class="nav-label">${escapeHtml(item.label)}</span>
            ${badge}
          </button>
        `;
      }).join('')}
    </nav>

    <div class="sidebar-footer">
      <button id="btn-toggle-sidebar" class="sidebar-toggle-btn" title="Expand or collapse sidebar">
        ${state.ui.sidebarExpanded ? ICONS.chevronLeft : ICONS.chevronRight}
        <span class="nav-label">${state.ui.sidebarExpanded ? 'Collapse' : ''}</span>
      </button>
    </div>
  `;
}

function renderHeader() {
  const headerEl = document.getElementById('top-header');
  if (!headerEl) return;

  const activeNav = NAV_ITEMS.find((n) => n.id === state.ui.page) || NAV_ITEMS[0];
  const tz = state.settings.weatherLocation.timezone || 'Asia/Makassar';
  const lastUpdated = state.model ? fmtTimestamp(state.model.meta.syncedAt, tz) : 'Syncing…';

  const alerts = state.model
    ? state.model.mainProducts
        .filter((p) => p.status === 'Stockout' || p.status === 'Shortage')
        .sort((a, b) => b.urgencyScore - a.urgencyScore)
        .slice(0, 6)
    : [];
  const weatherAlerts = state.weather?.available ? state.weather.alerts : [];
  const hasNotifs = alerts.length > 0 || weatherAlerts.length > 0;

  const months = state.model?.meta.availableMonths || [];

  headerEl.innerHTML = `
    <div class="header-left">
      <button id="btn-mobile-menu" class="mobile-menu-btn" aria-label="Toggle Menu">${ICONS.menu}</button>
      <div class="page-title-block">
        <h1>${escapeHtml(activeNav.title)}</h1>
        <div class="page-subtitle-row">
          <span>${escapeHtml(fmtHeaderDate(tz))}</span>
          <span class="store-chip">${escapeHtml(state.settings.mainStoreCode)} · ${escapeHtml(state.model?.meta.mainStoreName || state.settings.mainStoreDisplayName)}</span>
          <span style="color:var(--text-muted)">Updated: ${escapeHtml(lastUpdated)}</span>
        </div>
      </div>
    </div>

    <div class="header-right">
      <!-- Global Search -->
      <div class="global-search ${state.ui.globalSearch ? 'has-value' : ''}">
        <span class="search-icon">${ICONS.search}</span>
        <input id="global-search-input" type="search" placeholder="Search SKU, iPhone, iPad, store…" value="${escapeHtml(state.ui.globalSearch)}" autocomplete="off" />
        <button id="global-search-clear" class="global-search-clear" aria-label="Clear search">×</button>
        <div id="global-search-dropdown" class="search-dropdown"></div>
      </div>

      <!-- Global Period Switcher -->
      <div class="segmented" role="group" aria-label="Global Period">
        <button data-global-period="daily" class="${state.ui.periodMode === 'daily' ? 'active' : ''}">Daily</button>
        <button data-global-period="mtd" class="${state.ui.periodMode === 'mtd' ? 'active' : ''}">MTD</button>
        <button data-global-period="monthly" class="${state.ui.periodMode === 'monthly' ? 'active' : ''}">Monthly</button>
      </div>

      ${
        state.ui.periodMode === 'monthly' && months.length
          ? `<select id="global-month-select" class="select" style="height:36px;font-size:12px" aria-label="Select Month">
               ${months.map((m) => `<option value="${m}" ${state.ui.selectedMonth === m ? 'selected' : ''}>${m}</option>`).join('')}
             </select>`
          : ''
      }

      <!-- Refresh Data Button -->
      <button id="btn-refresh-all" class="icon-pill-btn ${state.isRefreshing ? 'spinning' : ''}" title="Refresh Google Sheets & Weather">
        ${ICONS.refresh}
      </button>

      <!-- Notification Bell -->
      <div class="notif-wrapper">
        <button id="btn-notif" class="icon-pill-btn" aria-label="Notifications">
          ${ICONS.bell}
          ${hasNotifs ? '<span class="notif-dot"></span>' : ''}
        </button>
        <div id="notif-popover" class="notif-popover">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <strong style="font-size:14px">Priority Alerts</strong>
            <span class="badge badge-stockout">${alerts.length} Stock · ${weatherAlerts.length} Weather</span>
          </div>
          ${weatherAlerts
            .map(
              (wa) => `
            <div class="notif-item" data-nav-page="dashboard">
              <div style="color:var(--blue-600);margin-top:2px">${ICONS.alert}</div>
              <div>
                <div style="font-size:12.5px;font-weight:700">${escapeHtml(wa.title)}</div>
                <div style="font-size:11.5px;color:var(--text-secondary)">${escapeHtml(wa.detail)}</div>
              </div>
            </div>
          `,
            )
            .join('')}
          ${alerts
            .map(
              (p) => `
            <div class="notif-item" data-open-product="${escapeHtml(p.sku)}">
              <div style="flex:1;min-width:0">
                <div style="font-size:12.5px;font-weight:700">${escapeHtml(p.name)}</div>
                <div style="font-size:11.5px;color:var(--text-secondary)">Stock: ${fmtInt(p.mainStock)} · ${escapeHtml(p.recommendedAction)}</div>
              </div>
              ${statusBadge(p.status)}
            </div>
          `,
            )
            .join('')}
          ${
            !hasNotifs
              ? `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted)">Tidak ada notifikasi prioritas saat ini.</div>`
              : ''
          }
        </div>
      </div>

      <!-- Profile Pill -->
      <div class="profile-pill">
        <div class="profile-avatar">FL</div>
        <div class="profile-meta">
          <span class="profile-name">Fadlan</span>
          <span class="profile-role">Store Leader</span>
        </div>
      </div>
    </div>
  `;
}

function renderPage() {
  const root = document.getElementById('page-root');
  if (!root || !state.model) return;

  destroyCharts();

  switch (state.ui.page) {
    case 'dashboard':
      root.innerHTML = renderDashboardPage(state);
      mountDashboardCharts();
      break;
    case 'monitoring':
      root.innerHTML = renderMonitoringPage(state);
      break;
    case 'bestselling':
      root.innerHTML = renderBestSellingPage(state);
      mountBestSellingCharts();
      break;
    case 'rotation':
      root.innerHTML = renderRotationPage(state);
      break;
    case 'request':
      root.innerHTML = renderRequestPage(state);
      break;
    case 'stores':
      root.innerHTML = renderStoresPage(state);
      mountStoreComparisonChart();
      break;
    case 'logs':
      state.unreadDataUpdates = 0;
      root.innerHTML = renderRefreshLogPage(state);
      break;
    case 'settings':
      root.innerHTML = renderSettingsPage(state);
      break;
    default:
      root.innerHTML = renderDashboardPage(state);
      mountDashboardCharts();
  }

  bindPageInputs();
}

/* ============================================================================
   Interactive Chart.js Renderers
   ============================================================================ */
function destroyCharts() {
  for (const key of Object.keys(state.charts)) {
    try {
      state.charts[key]?.destroy();
    } catch {
      // Ignore
    }
    delete state.charts[key];
  }
}

function mountDashboardCharts() {
  if (typeof window.Chart === 'undefined' || !state.model) return;
  const Chart = window.Chart;

  // 1. Stock vs Sales Trend (Dual Axis: Blue Area Stock Movement + Blue Bar Sales)
  const trendCanvas = document.getElementById('chart-stock-sales-trend');
  if (trendCanvas) {
    const trend = getStockVsSalesTrend(state.model, {
      granularity: state.ui.trendGranularity,
      categoryFilter: state.ui.trendCategory,
    });
    const ctx = trendCanvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 250);
    grad.addColorStop(0, 'rgba(43, 127, 255, 0.24)');
    grad.addColorStop(1, 'rgba(43, 127, 255, 0.01)');

    state.charts.trend = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: trend.labels,
        datasets: [
          {
            type: 'line',
            label: 'Stock Trajectory (Est.)',
            data: trend.stockMovement,
            yAxisID: 'yStock',
            borderColor: '#2b7fff',
            backgroundColor: grad,
            borderWidth: 2.6,
            fill: true,
            tension: 0.36,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            pointBackgroundColor: '#2b7fff',
          },
          {
            type: 'bar',
            label: 'Actual Sales (Units)',
            data: trend.sales,
            yAxisID: 'ySales',
            backgroundColor: 'rgba(116, 174, 255, 0.72)',
            hoverBackgroundColor: '#1e6ce6',
            borderRadius: 6,
            maxBarThickness: 22,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              usePointStyle: true,
              pointStyleWidth: 12,
              boxWidth: 8,
              padding: 18,
              font: { family: 'Plus Jakarta Sans', size: 12 },
            },
          },
          tooltip: {
            backgroundColor: '#142033',
            padding: 11,
            cornerRadius: 12,
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#7a8ca6', font: { size: 11 } },
          },
          yStock: {
            position: 'left',
            grid: { color: 'rgba(148, 174, 210, 0.16)' },
            ticks: { color: '#7a8ca6', font: { size: 11 } },
            title: { display: true, text: 'Stock Units', color: '#7a8ca6', font: { size: 11 } },
          },
          ySales: {
            position: 'right',
            beginAtZero: true,
            grid: { display: false },
            ticks: { color: '#2b7fff', font: { size: 11 } },
            title: { display: true, text: 'Sales Qty', color: '#2b7fff', font: { size: 11 } },
          },
        },
      },
    });
  }

  // 2. DOS Monitoring by Category (Stacked Horizontal Bar)
  const dosCanvas = document.getElementById('chart-dos-category');
  if (dosCanvas) {
    const dist = getDosDistributionByCategory(state.model.mainProducts);
    state.charts.dos = new Chart(dosCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: dist.map((d) => d.category),
        datasets: [
          { label: 'Critical DOS', data: dist.map((d) => d['Critical DOS']), backgroundColor: '#ef4444', borderRadius: 4 },
          { label: 'Low DOS', data: dist.map((d) => d['Low DOS']), backgroundColor: '#f59e0b', borderRadius: 4 },
          { label: 'Healthy DOS', data: dist.map((d) => d['Healthy DOS']), backgroundColor: '#10b981', borderRadius: 4 },
          { label: 'High DOS', data: dist.map((d) => d['High DOS']), backgroundColor: '#2b7fff', borderRadius: 4 },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11.5 } } },
          tooltip: { backgroundColor: '#142033', cornerRadius: 11 },
        },
        scales: {
          x: { stacked: true, grid: { color: 'rgba(148, 174, 210, 0.15)' }, ticks: { color: '#7a8ca6', font: { size: 11 } } },
          y: { stacked: true, grid: { display: false }, ticks: { color: '#142033', font: { size: 12, weight: 600 } } },
        },
      },
    });
  }
}

function mountStoreComparisonChart() {
  if (typeof window.Chart === 'undefined' || !state.model) return;
  const canvas = document.getElementById('chart-store-comparison');
  if (!canvas) return;
  const locs = state.model.locationSummaries;

  state.charts.stores = new window.Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: locs.map((l) => `${l.code} · ${l.name}`),
      datasets: [
        { label: 'Device Stock', data: locs.map((l) => l.deviceStock), backgroundColor: '#2b7fff', borderRadius: 7, maxBarThickness: 36 },
        { label: 'Accessories Stock', data: locs.map((l) => l.accessoriesStock), backgroundColor: '#93c5fd', borderRadius: 7, maxBarThickness: 36 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: { backgroundColor: '#142033', cornerRadius: 11 },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#142033', font: { size: 11.5, weight: 600 } } },
        y: { grid: { color: 'rgba(148, 174, 210, 0.16)' }, ticks: { color: '#7a8ca6' } },
      },
    },
  });
}

function mountBestSellingCharts() {
  if (typeof window.Chart === 'undefined' || !state.model) return;
  const rankings = getBestSellingRankings(state.model, state.ui.bestSellingPeriod, {
    search: state.ui.globalSearch,
  });

  const locationColors = {
    X089: '#2b7fff',
    X235: '#10b981',
    X148: '#60a5fa',
    BI42: '#f59e0b',
    BI07: '#818cf8',
  };

  const renderChart = (canvasId, chartKey, rows) => {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !rows.length) return;
    const labels = rows.map((r) => {
      const shortName = r.name.length > 26 ? r.name.slice(0, 25) + '…' : r.name;
      return r.currentStock === 0 ? `⚠ #${r.rank} ${shortName}` : `#${r.rank} ${shortName}`;
    });

    const datasets = state.model.locations.map((loc, idx) => ({
      label:
        loc.code === 'X089'
          ? 'X089 (Main)'
          : loc.code === 'X235'
            ? 'X235 (Terdekat)'
            : `${loc.code} (${loc.type === 'dc' ? 'DC' : 'Store'})`,
      data: rows.map((r) => r.byLocation?.[loc.code]?.actual ?? 0),
      backgroundColor: locationColors[loc.code] || ['#2b7fff', '#10b981', '#60a5fa', '#f59e0b', '#818cf8'][idx % 5],
      borderRadius: 4,
      maxBarThickness: 18,
    }));

    state.charts[chartKey] = new window.Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels, datasets },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { usePointStyle: true, boxWidth: 8, padding: 12, font: { size: 11 } },
          },
          tooltip: {
            backgroundColor: '#142033',
            cornerRadius: 11,
            padding: 10,
          },
        },
        scales: {
          x: {
            stacked: true,
            beginAtZero: true,
            grid: { color: 'rgba(148, 174, 210, 0.16)' },
            ticks: { color: '#7a8ca6', font: { size: 11 } },
          },
          y: {
            stacked: true,
            grid: { display: false },
            ticks: {
              color: (ctx) => (String(ctx.tick?.label || '').startsWith('⚠') ? '#c82834' : '#142033'),
              font: { size: 11, weight: 600 },
            },
          },
        },
      },
    });
  };

  renderChart('chart-bs-device-stores', 'bsDeviceStores', rankings.devices);
  renderChart('chart-bs-acc-stores', 'bsAccStores', rankings.accessories);
}

function buildCurrentTemplatePayload() {
  if (!state.model) return null;
  const sourceCode = state.ui.request.templateSourceCode || 'X235';
  const mainLoc = state.model.locations.find((l) => l.type === 'main_store') || state.model.locations[0];
  const sourceLoc = state.model.locations.find((l) => l.code === sourceCode) || state.model.locations[1];

  const items = (state.ui.request.draftItems || [])
    .map((d) => {
      const p = state.model.products.find((x) => x.sku === d.sku);
      if (!p) return null;
      const srcStock = p.byLocation[sourceLoc?.code || 'X235']?.actual ?? 0;
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        mainStock: p.mainStock,
        mainSales: p.salesLookbackQty,
        mainDos: p.dos,
        sourceStock: srcStock,
        sourceSales: null,
        sourceDos: null,
        reqQty: Math.max(1, Math.min(Math.max(1, srcStock), Number(d.reqQty) || 1)),
      };
    })
    .filter(Boolean);

  return {
    mainLoc,
    sourceLoc,
    store1Label: `${mainLoc?.name || state.model.meta.mainStoreName} (${mainLoc?.code || state.model.meta.mainStoreCode})`,
    store2Label: `${sourceLoc?.name || sourceCode} (${sourceLoc?.code || sourceCode})`,
    items,
  };
}

function saveTemplateBatchToHistory(notes = '', requestDate = new Date().toISOString().slice(0, 10)) {
  const payload = buildCurrentTemplatePayload();
  if (!payload || payload.items.length < 3) {
    showToast('Minimal 3 produk diperlukan untuk rotasi stok X235.');
    return false;
  }
  let latestList = state.requests;
  for (const it of payload.items) {
    const res = createStockRequest({
      transferMode: 'store_to_store',
      requestingStoreCode: payload.mainLoc?.code || state.model.meta.mainStoreCode,
      requestingStoreName: payload.mainLoc?.name || state.model.meta.mainStoreName,
      sourceStoreCode: payload.sourceLoc?.code || 'X235',
      sourceStoreName: payload.sourceLoc?.name || 'X235',
      sku: it.sku,
      productName: it.name,
      category: it.category,
      availableStock: it.sourceStock,
      requestedQty: it.reqQty,
      mainStock: it.mainStock,
      mainSales: it.mainSales,
      mainDos: it.mainDos,
      sourceStock: it.sourceStock,
      sourceSales: it.sourceSales,
      sourceDos: it.sourceDos,
      requestDate,
      notes: notes || `Batch rotasi dari ${payload.sourceLoc?.code || 'X235'} (${payload.items.length} SKU)`,
    });
    latestList = res.list;
  }
  state.requests = latestList;
  renderAll();
  showToast(`${payload.items.length} item Stock Request (${payload.sourceLoc?.code}) disimpan ke History.`);
  return true;
}

function openTemplateRequestModal() {
  const modal = document.getElementById('request-modal');
  const payload = buildCurrentTemplatePayload();
  if (!modal || !payload) return;
  closeModal('product-modal');

  const meetsMin3 = payload.items.length >= 3;
  const todayIso = new Date().toISOString().slice(0, 10);

  modal.innerHTML = `
    <div class="modal-dialog" style="max-width:860px">
      <div class="modal-header">
        <div>
          <h3 id="request-modal-title" style="margin:0;font-size:18px">Create Stock Request — Email Template (${escapeHtml(payload.sourceLoc?.code || 'X235')})</h3>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">
            Siap generate langsung dalam bentuk <strong>Excel (.xlsx)</strong> atau <strong>PNG</strong> untuk email ·
            <span style="color:${meetsMin3 ? 'var(--healthy-fg)' : 'var(--stockout-fg)'};font-weight:700">${payload.items.length} item dipilih (${meetsMin3 ? 'Min. 3 terpenuhi ✓' : 'Minimal 3 item'})</span>
          </div>
        </div>
        <button class="modal-close" data-close-modal="request-modal" aria-label="Close">×</button>
      </div>

      <div class="email-template-wrap" style="margin-bottom:16px">
        <table class="email-template-table">
          <thead>
            <tr>
              <th rowspan="2" style="width:38%">Article Description</th>
              <th colspan="3">${escapeHtml(payload.store1Label)}</th>
              <th colspan="3">${escapeHtml(payload.store2Label)}</th>
              <th rowspan="2" class="req-col">REQ</th>
            </tr>
            <tr>
              <th>Stock</th><th>Sales</th><th>Dos</th>
              <th>Stock</th><th>Sales</th><th>Dos</th>
            </tr>
          </thead>
          <tbody>
            ${payload.items
              .map(
                (it) => `
              <tr>
                <td>${escapeHtml(it.name)}</td>
                <td><strong>${fmtInt(it.mainStock)}</strong></td>
                <td>${fmtInt(it.mainSales)}</td>
                <td>${it.mainDos !== null ? fmtDec(it.mainDos, 1) : 'N/A'}</td>
                <td><strong>${fmtInt(it.sourceStock)}</strong></td>
                <td>N/A</td>
                <td>N/A</td>
                <td class="req-col">${fmtInt(it.reqQty)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="form-row-2">
        <div class="form-field">
          <label for="tmpl-req-date">Request Date</label>
          <input id="tmpl-req-date" class="input" type="date" value="${todayIso}" />
        </div>
        <div class="form-field">
          <label for="tmpl-req-notes">Email / Transfer Notes</label>
          <input id="tmpl-req-notes" class="input" type="text" placeholder="Contoh: Rotasi urgent stok X235 ke X089…" />
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px">
        <button type="button" class="btn btn-secondary" data-close-modal="request-modal">Close</button>
        <div class="filter-group">
          <button type="button" id="btn-modal-export-png" class="btn btn-soft" ${!meetsMin3 ? 'disabled' : ''}>${ICONS.download} Save &amp; Download PNG</button>
          <button type="button" id="btn-modal-export-xlsx" class="btn btn-primary" ${!meetsMin3 ? 'disabled' : ''}>${ICONS.download} Save &amp; Download Excel</button>
        </div>
      </div>
    </div>
  `;

  modal.classList.add('open');

  document.getElementById('btn-modal-export-xlsx')?.addEventListener('click', () => {
    const notes = document.getElementById('tmpl-req-notes')?.value || '';
    const date = document.getElementById('tmpl-req-date')?.value || todayIso;
    if (saveTemplateBatchToHistory(notes, date)) {
      exportStockRequestTemplateExcel({
        ...payload,
        filename: `stock-request-${payload.mainLoc?.code || 'X089'}-${payload.sourceLoc?.code || 'X235'}-${date}.xlsx`,
      });
      closeModal('request-modal');
    }
  });

  document.getElementById('btn-modal-export-png')?.addEventListener('click', async () => {
    const notes = document.getElementById('tmpl-req-notes')?.value || '';
    const date = document.getElementById('tmpl-req-date')?.value || todayIso;
    if (saveTemplateBatchToHistory(notes, date)) {
      await exportStockRequestTemplatePng({
        ...payload,
        filename: `stock-request-${payload.mainLoc?.code || 'X089'}-${payload.sourceLoc?.code || 'X235'}-${date}.png`,
      });
      closeModal('request-modal');
    }
  });
}

/* ============================================================================
   Modals: Product Detail View & Create Stock Request Form
   ============================================================================ */
function openProductDetailModal(sku) {
  const modal = document.getElementById('product-modal');
  if (!modal || !state.model) return;
  const p = state.model.products.find((item) => item.sku === sku);
  if (!p) return;

  modal.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
            <span class="badge badge-no-dot ${p.productGroup === 'Device' ? 'badge-blue' : 'badge-na'}">${escapeHtml(p.productGroup)} · ${escapeHtml(p.category)}</span>
            ${statusBadge(p.status)}
          </div>
          <h3 id="product-modal-title" style="margin:0;font-size:18px;letter-spacing:-0.02em">${escapeHtml(p.name)}</h3>
          <div style="font-size:12px;color:var(--text-muted);margin-top:3px">SKU: ${escapeHtml(p.sku)} · Brand: ${escapeHtml(p.brand)}</div>
        </div>
        <button class="modal-close" data-close-modal="product-modal" aria-label="Close">×</button>
      </div>

      <div class="location-stat-grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:16px">
        <div class="location-stat-box">
          <div class="location-stat-label">Main Stock (${escapeHtml(state.model.meta.mainStoreCode)})</div>
          <div class="location-stat-val tabular-nums">${fmtInt(p.mainStock)}</div>
        </div>
        <div class="location-stat-box">
          <div class="location-stat-label">Sales (${escapeHtml(state.model.meta.dosWindow.label)})</div>
          <div class="location-stat-val tabular-nums" style="color:var(--blue-600)">${fmtInt(p.salesLookbackQty)}</div>
        </div>
        <div class="location-stat-box">
          <div class="location-stat-label">Avg Daily Sales</div>
          <div class="location-stat-val tabular-nums">${p.avgDailySales !== null ? fmtDec(p.avgDailySales, 2) : 'N/A'}</div>
        </div>
        <div class="location-stat-box">
          <div class="location-stat-label">DOS</div>
          <div class="location-stat-val tabular-nums">${p.dos !== null ? `${fmtDec(p.dos, 1)}d` : 'N/A'}</div>
        </div>
      </div>

      <div class="info-banner" style="margin-bottom:16px">
        <div>
          Required Stock (Target ${state.settings.dosThresholds.target}d): <strong>${p.requiredStock !== null ? fmtInt(p.requiredStock) : 'N/A'}</strong> ·
          Shortage Qty: <strong>${fmtInt(p.shortageQty)}</strong>
        </div>
        ${actionBadge(p.recommendedAction)}
      </div>

      <h4 style="margin:0 0 10px;font-size:13.5px">Stock Availability Across All Stores &amp; DC</h4>
      <div class="table-scroll" style="margin-bottom:16px">
        <table class="data-table">
          <thead>
            <tr>
              <th>Store / DC Name</th>
              <th class="num">Unrestricted</th>
              <th class="num">Reserved</th>
              <th class="num">Actual Stock</th>
              <th class="num">Sales</th>
              <th class="num">DOS</th>
            </tr>
          </thead>
          <tbody>
            ${state.model.locations
              .map((loc) => {
                const entry = p.byLocation[loc.code];
                const isMain = loc.type === 'main_store';
                return `
                  <tr>
                    <td><strong>${escapeHtml(loc.name)}</strong> <span style="font-size:11px;color:var(--text-muted)">(${escapeHtml(loc.code)})</span></td>
                    <td class="num">${fmtInt(entry?.unrestricted ?? 0)}</td>
                    <td class="num">${fmtInt(entry?.reserved ?? 0)}</td>
                    <td class="num"><strong>${fmtInt(entry?.actual ?? 0)}</strong></td>
                    <td class="num">${isMain ? fmtInt(p.salesPeriodQty) : '<span class="na-text">N/A</span>'}</td>
                    <td class="num">${isMain ? fmtDos(p.dos) : '<span class="na-text">N/A</span>'}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px">
        <button class="btn btn-secondary" data-close-modal="product-modal">Close</button>
        <button class="btn btn-primary" data-quick-request="${escapeHtml(p.sku)}">${ICONS.plus} Create Stock Request</button>
      </div>
    </div>
  `;
  modal.classList.add('open');
}

function buildSingleRequestTemplatePayload(p, reqCode, srcCode, qty) {
  const reqLoc = state.model.locations.find((l) => l.code === reqCode);
  const srcLoc = state.model.locations.find((l) => l.code === srcCode);
  const reqIsMain = reqLoc?.type === 'main_store';
  const srcIsMain = srcLoc?.type === 'main_store';

  const reqStock = p.byLocation[reqCode]?.actual ?? (reqIsMain ? p.mainStock : 0);
  const srcStock = p.byLocation[srcCode]?.actual ?? (srcIsMain ? p.mainStock : 0);

  return {
    reqLoc,
    srcLoc,
    store1Label: `${reqLoc?.name || reqCode} (${reqCode})`,
    store2Label: `${srcLoc?.name || srcCode} (${srcCode})`,
    items: [
      {
        sku: p.sku,
        name: p.name,
        category: p.category,
        mainStock: reqStock,
        mainSales: reqIsMain ? p.salesLookbackQty : null,
        mainDos: reqIsMain ? p.dos : null,
        sourceStock: srcStock,
        sourceSales: srcIsMain ? p.salesLookbackQty : null,
        sourceDos: srcIsMain ? p.dos : null,
        reqQty: Math.max(1, Number(qty) || 1),
      },
    ],
  };
}

function stageSkuIntoManualQueue(sku, sourceCode) {
  if (!state.model) return;
  const p = state.model.products.find((x) => x.sku === sku);
  if (!p) return;

  // Resolve best available source if none explicitly passed (e.g. from Stock Rotation or Product Detail)
  let targetCode = sourceCode;
  if (!targetCode) {
    targetCode = p.availableSources?.[0]?.code || 'X235';
  }

  // If target is X235, stage directly into the X235 Auto-Rotation Email Template
  if (targetCode === 'X235') {
    const exists = state.ui.request.draftItems.some((d) => d.sku === sku);
    if (!exists) {
      const avail = p.byLocation['X235']?.actual ?? 1;
      const qty = Math.max(1, Math.min(Math.max(1, avail), p.shortageQty || 1));
      state.ui.request.draftItems.push({ sku, reqQty: qty });
      showToast(`${p.name} ditampung ke Template X235 (total ${state.ui.request.draftItems.length} SKU).`);
    } else {
      showToast(`${p.name} sudah ada di Template X235.`);
    }
    renderAll();
    return;
  }

  // Otherwise stage into that store/DC's persistent Manual Request Queue
  const currentList = Array.isArray(state.manualQueues[targetCode]) ? [...state.manualQueues[targetCode]] : [];
  const exists = currentList.some((item) => item.sku === sku);
  if (exists) {
    state.ui.request.activeManualQueueStore = targetCode;
    renderPage();
    document.getElementById('manual-staging-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    showToast(`${p.name} sudah ada di Keranjang Request ${targetCode} (${currentList.length} SKU).`);
    return;
  }

  const avail = p.byLocation[targetCode]?.actual ?? 1;
  const suggestedQty = Math.max(1, Math.min(Math.max(1, avail), p.shortageQty || 1));
  currentList.push({ sku, reqQty: suggestedQty });
  state.manualQueues = saveManualQueues({ ...state.manualQueues, [targetCode]: currentList });
  state.ui.request.activeManualQueueStore = targetCode;
  renderAll();
  showToast(`${p.name} ditampung ke Keranjang ${targetCode} (${currentList.length} SKU · siap 1× download).`);
}

function buildManualQueuePayload(sourceCode) {
  if (!state.model) return null;
  const mainLoc = state.model.locations.find((l) => l.type === 'main_store') || state.model.locations[0];
  const srcLoc = state.model.locations.find((l) => l.code === sourceCode);
  const rawList = state.manualQueues?.[sourceCode] || [];

  const items = rawList
    .map((entry) => {
      const p = state.model.products.find((x) => x.sku === entry.sku);
      if (!p) return null;
      const srcStock = p.byLocation[sourceCode]?.actual ?? 0;
      return {
        sku: p.sku,
        name: p.name,
        category: p.category,
        mainStock: p.mainStock,
        mainSales: p.salesLookbackQty,
        mainDos: p.dos,
        sourceStock: srcStock,
        sourceSales: null,
        sourceDos: null,
        reqQty: Math.max(1, Math.min(Math.max(1, srcStock), Number(entry.reqQty) || 1)),
      };
    })
    .filter(Boolean);

  return {
    mainLoc,
    srcLoc,
    store1Label: `${mainLoc?.name || state.model.meta.mainStoreName} (${mainLoc?.code || state.model.meta.mainStoreCode})`,
    store2Label: `${srcLoc?.name || sourceCode} (${sourceCode})`,
    items,
  };
}

async function commitManualQueue(sourceCode, format = 'xlsx') {
  const payload = buildManualQueuePayload(sourceCode);
  if (!payload || !payload.items.length) {
    showToast(`Keranjang Request ${sourceCode} masih kosong.`);
    return;
  }
  const reqDate =
    document.getElementById('manual-queue-date')?.value ||
    state.ui.request.manualQueueDate ||
    new Date().toISOString().slice(0, 10);
  const notes =
    document.getElementById('manual-queue-notes')?.value ||
    state.ui.request.manualQueueNotes ||
    `Batch request manual dari ${sourceCode} (${payload.items.length} SKU)`;
  const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;

  let latestList = state.requests;
  for (const it of payload.items) {
    const res = createStockRequest({
      batchId,
      transferMode: payload.srcLoc?.type === 'dc' ? 'dc_to_store' : 'store_to_store',
      requestingStoreCode: payload.mainLoc?.code || state.model.meta.mainStoreCode,
      requestingStoreName: payload.mainLoc?.name || state.model.meta.mainStoreName,
      sourceStoreCode: sourceCode,
      sourceStoreName: payload.srcLoc?.name || sourceCode,
      sku: it.sku,
      productName: it.name,
      category: it.category,
      availableStock: it.sourceStock,
      requestedQty: it.reqQty,
      mainStock: it.mainStock,
      mainSales: it.mainSales,
      mainDos: it.mainDos,
      sourceStock: it.sourceStock,
      sourceSales: null,
      sourceDos: null,
      requestDate: reqDate,
      notes,
    });
    latestList = res.list;
  }
  state.requests = latestList;

  // Download 1 unified file containing ALL staged items for this store/DC
  const baseName = `stock-request-${payload.mainLoc?.code || 'X089'}-${sourceCode}-${reqDate}`;
  if (format === 'xlsx' || format === 'both') {
    exportStockRequestTemplateExcel({ ...payload, filename: `${baseName}.xlsx` });
  }
  if (format === 'png' || format === 'both') {
    await exportStockRequestTemplatePng({ ...payload, filename: `${baseName}.png` });
  }

  // Clear this store's staging queue after finalizing
  const nextQueues = { ...state.manualQueues };
  delete nextQueues[sourceCode];
  state.manualQueues = saveManualQueues(nextQueues);
  state.ui.request.manualQueueNotes = '';
  renderAll();

  const fmtText = format === 'both' ? 'Excel & PNG' : format === 'png' ? 'PNG' : 'Excel (.xlsx)';
  showToast(`${payload.items.length} SKU (${sourceCode}) disimpan & diunduh dalam 1 file ${fmtText}.`);
}

function downloadHistoryRequestTemplate(reqId, format = 'xlsx') {
  const rec = state.requests.find((r) => r.id === reqId);
  if (!rec || !state.model) return;

  // If this record is part of a multi-item batch, export the entire combined batch as 1 table!
  const batchRecords = rec.batchId
    ? state.requests.filter((r) => r.batchId === rec.batchId).reverse()
    : [rec];

  const reqIsMain = rec.requestingStoreCode === state.model.meta.mainStoreCode;
  const srcIsMain = rec.sourceStoreCode === state.model.meta.mainStoreCode;

  const items = batchRecords.map((row) => {
    const prod = state.model.products.find((p) => p.sku === row.sku);
    const mainStock =
      row.mainStock !== null && row.mainStock !== undefined
        ? row.mainStock
        : (prod?.byLocation?.[row.requestingStoreCode]?.actual ?? (reqIsMain ? (prod?.mainStock ?? 0) : 0));
    const mainSales =
      row.mainSales !== null && row.mainSales !== undefined
        ? row.mainSales
        : (reqIsMain ? (prod?.salesLookbackQty ?? null) : null);
    const mainDos =
      row.mainDos !== null && row.mainDos !== undefined
        ? row.mainDos
        : (reqIsMain ? (prod?.dos ?? null) : null);
    const sourceStock =
      row.sourceStock !== null && row.sourceStock !== undefined
        ? row.sourceStock
        : (row.availableStock ?? prod?.byLocation?.[row.sourceStoreCode]?.actual ?? 0);
    return {
      sku: row.sku,
      name: row.productName,
      category: row.category,
      mainStock,
      mainSales,
      mainDos,
      sourceStock,
      sourceSales: srcIsMain ? (prod?.salesLookbackQty ?? null) : null,
      sourceDos: srcIsMain ? (prod?.dos ?? null) : null,
      reqQty: Math.max(1, Number(row.requestedQty) || 1),
    };
  });

  const payload = {
    store1Label: `${rec.requestingStoreName || rec.requestingStoreCode} (${rec.requestingStoreCode})`,
    store2Label: `${rec.sourceStoreName || rec.sourceStoreCode} (${rec.sourceStoreCode})`,
    items,
  };

  const baseName = `stock-request-${rec.requestingStoreCode}-${rec.sourceStoreCode}-${rec.requestDate || new Date().toISOString().slice(0, 10)}`;
  if (format === 'png') {
    exportStockRequestTemplatePng({ ...payload, filename: `${baseName}.png` }).then(() =>
      showToast(`Tabel PNG (${items.length} SKU · ${rec.sourceStoreCode}) diunduh.`),
    );
  } else {
    exportStockRequestTemplateExcel({ ...payload, filename: `${baseName}.xlsx` });
    showToast(`Tabel Excel (${items.length} SKU · ${rec.sourceStoreCode}) diunduh.`);
  }
}

function openCreateRequestModal(sku, preselectedSourceCode = '') {
  const modal = document.getElementById('request-modal');
  if (!modal || !state.model) return;
  closeModal('product-modal');

  const p = state.model.products.find((x) => x.sku === sku) || state.model.products[0];
  const mainLoc = state.model.locations.find((l) => l.type === 'main_store') || state.model.locations[0];
  const otherLocs = state.model.locations.filter((l) => l.code !== mainLoc.code);

  const defaultSource =
    otherLocs.find((l) => l.code === preselectedSourceCode) ||
    otherLocs.find((l) => (p.byLocation[l.code]?.actual ?? 0) > 0) ||
    otherLocs[0];
  const availStock = defaultSource ? p.byLocation[defaultSource.code]?.actual ?? 0 : 0;
  const suggestedQty = Math.max(1, Math.min(availStock || 1, p.shortageQty || 1));
  const todayIso = new Date().toISOString().slice(0, 10);

  const renderPreviewTable = (reqCode, srcCode, qty) => {
    const payload = buildSingleRequestTemplatePayload(p, reqCode, srcCode, qty);
    const it = payload.items[0];
    return `
      <table class="email-template-table">
        <thead>
          <tr>
            <th rowspan="2" style="width:38%">Article Description</th>
            <th colspan="3">${escapeHtml(payload.store1Label)}</th>
            <th colspan="3">${escapeHtml(payload.store2Label)}</th>
            <th rowspan="2" class="req-col">REQ</th>
          </tr>
          <tr>
            <th>Stock</th><th>Sales</th><th>Dos</th>
            <th>Stock</th><th>Sales</th><th>Dos</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${escapeHtml(it.name)}</td>
            <td><strong>${fmtInt(it.mainStock)}</strong></td>
            <td>${it.mainSales !== null ? fmtInt(it.mainSales) : '<span class="na-text">N/A</span>'}</td>
            <td>${it.mainDos !== null ? fmtDec(it.mainDos, 1) : '<span class="na-text">N/A</span>'}</td>
            <td><strong style="color:var(--healthy-fg)">${fmtInt(it.sourceStock)}</strong></td>
            <td>${it.sourceSales !== null ? fmtInt(it.sourceSales) : '<span class="na-text">N/A</span>'}</td>
            <td>${it.sourceDos !== null ? fmtDec(it.sourceDos, 1) : '<span class="na-text">N/A</span>'}</td>
            <td class="req-col">${fmtInt(it.reqQty)}</td>
          </tr>
        </tbody>
      </table>
    `;
  };

  modal.innerHTML = `
    <div class="modal-dialog" style="max-width:860px">
      <div class="modal-header">
        <div>
          <h3 id="request-modal-title" style="margin:0;font-size:18px">Create Manual Stock Request</h3>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">Saat disubmit, tabel berisi Store, Nama Stock, Stock, Sales, DOS, dan REQ langsung terdownload otomatis</div>
        </div>
        <button class="modal-close" data-close-modal="request-modal" aria-label="Close">×</button>
      </div>

      <form id="form-create-request">
        <div class="form-row-2">
          <div class="form-field">
            <label for="rf-req-store">Requesting Store (Store Name 1)</label>
            <select id="rf-req-store" class="select" required>
              ${state.model.locations.map((l) => `<option value="${escapeHtml(l.code)}" ${l.code === mainLoc.code ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="rf-dest-store">Source Store / DC (Store Name 2)</label>
            <select id="rf-dest-store" class="select" required>
              ${otherLocs
                .map((l) => {
                  const s = p.byLocation[l.code]?.actual ?? 0;
                  return `<option value="${escapeHtml(l.code)}" ${defaultSource && l.code === defaultSource.code ? 'selected' : ''}>${escapeHtml(l.code)} — ${escapeHtml(l.name)} (Avail: ${s})</option>`;
                })
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="rf-product-name">Product Name</label>
            <input id="rf-product-name" class="input" type="text" value="${escapeHtml(p.name)}" readonly />
          </div>
          <div class="form-field">
            <label for="rf-sku">SKU / Material</label>
            <input id="rf-sku" class="input" type="text" value="${escapeHtml(p.sku)}" readonly />
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="rf-avail">Available Stock at Selected Source</label>
            <input id="rf-avail" class="input tabular-nums" type="number" value="${availStock}" readonly />
          </div>
          <div class="form-field">
            <label for="rf-qty">Requested Quantity (REQ)</label>
            <input id="rf-qty" class="input tabular-nums" type="number" min="1" max="${Math.max(1, availStock || 999)}" value="${suggestedQty}" required />
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="rf-date">Request Date</label>
            <input id="rf-date" class="input" type="date" value="${todayIso}" required />
          </div>
          <div class="form-field">
            <label for="rf-auto-format">Auto-Download Format saat Create</label>
            <select id="rf-auto-format" class="select">
              <option value="xlsx" selected>Excel (.xlsx) — Otomatis Download</option>
              <option value="png">PNG Image — Otomatis Download</option>
              <option value="both">Excel (.xlsx) &amp; PNG (Keduanya)</option>
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="rf-notes">Notes</label>
          <input id="rf-notes" class="input" type="text" placeholder="Contoh: Request manual urgent stockout dari X148…" />
        </div>

        <!-- Live Preview of the Table That Will Be Auto-Downloaded -->
        <div style="margin:12px 0 16px">
          <div style="font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:6px">Preview Tabel yang Akan Otomatis Terdownload:</div>
          <div id="rf-live-preview" class="email-template-wrap">
            ${renderPreviewTable(mainLoc.code, defaultSource?.code || otherLocs[0]?.code || 'X148', suggestedQty)}
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px">
          <button type="button" class="btn btn-secondary" data-close-modal="request-modal">Cancel</button>
          <div class="filter-group">
            <button type="button" id="btn-manual-submit-png" class="btn btn-soft">${ICONS.download} Create &amp; Download PNG</button>
            <button type="submit" class="btn btn-primary">${ICONS.download} Create &amp; Download Table</button>
          </div>
        </div>
      </form>
    </div>
  `;

  modal.classList.add('open');

  const reqSelect = document.getElementById('rf-req-store');
  const destSelect = document.getElementById('rf-dest-store');
  const availInput = document.getElementById('rf-avail');
  const qtyInput = document.getElementById('rf-qty');
  const previewBox = document.getElementById('rf-live-preview');

  const refreshPreview = () => {
    const reqCode = reqSelect?.value || mainLoc.code;
    const srcCode = destSelect?.value || defaultSource?.code || 'X148';
    const qty = Math.max(1, Number(qtyInput?.value) || 1);
    if (previewBox) previewBox.innerHTML = renderPreviewTable(reqCode, srcCode, qty);
  };

  destSelect?.addEventListener('change', () => {
    const code = destSelect.value;
    const avail = p.byLocation[code]?.actual ?? 0;
    availInput.value = String(avail);
    if (avail > 0) {
      qtyInput.max = String(avail);
      if (Number(qtyInput.value) > avail) qtyInput.value = String(avail);
    }
    refreshPreview();
  });
  reqSelect?.addEventListener('change', refreshPreview);
  qtyInput?.addEventListener('input', refreshPreview);

  const commitManualRequest = async (overrideFormat = null) => {
    const reqCode = reqSelect.value;
    const srcCode = destSelect.value;
    const reqDate = document.getElementById('rf-date').value || todayIso;
    const notes = document.getElementById('rf-notes').value;
    const avail = Number(availInput.value) || 0;
    const qty = Math.max(1, Number(qtyInput.value) || 1);
    const fmt = overrideFormat || document.getElementById('rf-auto-format')?.value || 'xlsx';

    const payload = buildSingleRequestTemplatePayload(p, reqCode, srcCode, qty);
    const itemSnap = payload.items[0];

    const { record, list } = createStockRequest({
      transferMode: state.ui.request.mode,
      requestingStoreCode: reqCode,
      requestingStoreName: payload.reqLoc?.name || reqCode,
      sourceStoreCode: srcCode,
      sourceStoreName: payload.srcLoc?.name || srcCode,
      sku: p.sku,
      productName: p.name,
      category: p.category,
      availableStock: avail,
      requestedQty: qty,
      mainStock: itemSnap.mainStock,
      mainSales: itemSnap.mainSales,
      mainDos: itemSnap.mainDos,
      sourceStock: itemSnap.sourceStock,
      sourceSales: itemSnap.sourceSales,
      sourceDos: itemSnap.sourceDos,
      requestDate: reqDate,
      notes,
    });
    state.requests = list;
    closeModal('request-modal');

    // Automatically download the formatted table immediately upon request creation
    const baseName = `stock-request-${reqCode}-${srcCode}-${reqDate}`;
    if (fmt === 'xlsx' || fmt === 'both') {
      exportStockRequestTemplateExcel({ ...payload, filename: `${baseName}.xlsx` });
    }
    if (fmt === 'png' || fmt === 'both') {
      await exportStockRequestTemplatePng({ ...payload, filename: `${baseName}.png` });
    }

    const fmtText = fmt === 'both' ? 'Excel & PNG' : fmt === 'png' ? 'PNG' : 'Excel (.xlsx)';
    showToast(`Request ${record.id} dibuat (${qty} unit dari ${srcCode}) — Tabel ${fmtText} otomatis terdownload.`);
    state.ui.page = 'request';
    state.ui.request.selectedSku = p.sku;
    renderAll();
  };

  document.getElementById('form-create-request')?.addEventListener('submit', (e) => {
    e.preventDefault();
    commitManualRequest(null);
  });
  document.getElementById('btn-manual-submit-png')?.addEventListener('click', () => {
    commitManualRequest('png');
  });
}

function closeModal(id) {
  document.getElementById(id)?.classList.remove('open');
}

/* ============================================================================
   Event Listeners & Export Actions
   ============================================================================ */
function bindGlobalListeners() {
  document.addEventListener('click', (e) => {
    const target = e.target;

    // Close popovers when clicking outside
    if (!target.closest('.notif-wrapper')) {
      document.getElementById('notif-popover')?.classList.remove('open');
    }
    if (!target.closest('.global-search')) {
      document.getElementById('global-search-dropdown')?.classList.remove('open');
    }

    // Close modal backdrop
    if (target.classList.contains('modal-backdrop')) {
      target.classList.remove('open');
      return;
    }
    const closeBtn = target.closest('[data-close-modal]');
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    // Sidebar toggle
    if (target.closest('#btn-toggle-sidebar') || target.closest('#sidebar-brand-toggle')) {
      state.ui.sidebarExpanded = !state.ui.sidebarExpanded;
      renderSidebar();
      return;
    }
    if (target.closest('#btn-mobile-menu')) {
      state.ui.mobileSidebarOpen = !state.ui.mobileSidebarOpen;
      renderSidebar();
      return;
    }

    // Quick Stock Request button (from Stock Rotation / Product Detail) -> stages into queue so user can batch multiple items!
    const quickReq = target.closest('[data-quick-request]');
    if (quickReq) {
      e.stopPropagation();
      closeModal('product-modal');
      stageSkuIntoManualQueue(quickReq.dataset.quickRequest, quickReq.dataset.sourceCode || '');
      return;
    }

    // Stage item into Manual Request Queue (from Cek Manual Stok)
    const stageManualBtn = target.closest('[data-stage-manual-sku]');
    if (stageManualBtn) {
      e.stopPropagation();
      stageSkuIntoManualQueue(stageManualBtn.dataset.stageManualSku, stageManualBtn.dataset.stageSource);
      return;
    }

    // Manual Staging Queue controls (tab switch, remove row, clear, copy PNG, 1x commit & download)
    const mqTab = target.closest('[data-manual-queue-tab]');
    if (mqTab) {
      state.ui.request.activeManualQueueStore = mqTab.dataset.manualQueueTab;
      renderPage();
      return;
    }
    const mqRemove = target.closest('[data-remove-manual-queue]');
    if (mqRemove) {
      const sku = mqRemove.dataset.removeManualQueue;
      const storeCode = mqRemove.dataset.manualQueueStore;
      const nextList = (state.manualQueues[storeCode] || []).filter((i) => i.sku !== sku);
      const nextQueues = { ...state.manualQueues };
      if (nextList.length) nextQueues[storeCode] = nextList;
      else delete nextQueues[storeCode];
      state.manualQueues = saveManualQueues(nextQueues);
      renderAll();
      return;
    }
    const mqClear = target.closest('[data-clear-manual-queue]');
    if (mqClear) {
      const storeCode = mqClear.dataset.clearManualQueue;
      const nextQueues = { ...state.manualQueues };
      delete nextQueues[storeCode];
      state.manualQueues = saveManualQueues(nextQueues);
      renderAll();
      showToast(`Keranjang Request ${storeCode} dikosongkan.`);
      return;
    }
    const mqCopy = target.closest('[data-copy-manual-queue]');
    if (mqCopy) {
      const payload = buildManualQueuePayload(mqCopy.dataset.copyManualQueue);
      if (payload && payload.items.length) {
        copyStockRequestTemplatePng(payload).then((ok) => {
          showToast(ok ? `Tabel PNG (${payload.items.length} SKU) disalin ke clipboard!` : 'Clipboard PNG tidak didukung browser; gunakan tombol Download PNG.');
        });
      }
      return;
    }
    const mqCommit = target.closest('[data-commit-manual-queue]');
    if (mqCommit) {
      commitManualQueue(mqCommit.dataset.commitManualQueue, mqCommit.dataset.commitFormat || 'xlsx');
      return;
    }

    // Navigation click
    const navEl = target.closest('[data-nav-page]');
    if (navEl) {
      const nextPage = navEl.dataset.navPage;
      state.ui.page = nextPage;
      state.ui.mobileSidebarOpen = false;
      if (navEl.dataset.filterStatus) {
        state.ui.monitoring.status = navEl.dataset.filterStatus;
        state.ui.monitoring.page = 1;
      }
      if (navEl.dataset.filterCat) {
        state.ui.monitoring.category = navEl.dataset.filterCat;
        state.ui.monitoring.page = 1;
      }
      if (navEl.dataset.rotationTab) {
        state.ui.rotation.tab = navEl.dataset.rotationTab;
      }
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Open Product Detail Modal
    const prodTrigger = target.closest('[data-open-product]');
    if (prodTrigger) {
      document.getElementById('global-search-dropdown')?.classList.remove('open');
      document.getElementById('notif-popover')?.classList.remove('open');
      openProductDetailModal(prodTrigger.dataset.openProduct);
      return;
    }

    // Global Period buttons
    const gpBtn = target.closest('[data-global-period]');
    if (gpBtn) {
      state.ui.periodMode = gpBtn.dataset.globalPeriod;
      rebuildModel();
      renderAll();
      return;
    }

    // Refresh all
    if (target.closest('#btn-refresh-all') || target.closest('#btn-settings-sync-now') || target.closest('#btn-log-check-now')) {
      loadInventory({ forceLive: true, trigger: 'Manual Refresh' });
      loadWeather();
      return;
    }

    // Refresh Log filters, clear browser log, and SKU diff modal
    const logStatusBtn = target.closest('[data-log-status]');
    if (logStatusBtn) {
      state.ui.logs.status = logStatusBtn.dataset.logStatus;
      renderPage();
      return;
    }
    if (target.closest('#btn-clear-browser-logs')) {
      state.browserLogs = clearBrowserRefreshLogs();
      renderPage();
      showToast('Browser refresh log dibersihkan (server log tetap tersimpan).');
      return;
    }
    const openDiffBtn = target.closest('[data-open-log-diff]');
    if (openDiffBtn) {
      openSyncDiffModal(openDiffBtn.dataset.openLogDiff);
      return;
    }

    // Refresh weather only
    if (target.closest('#btn-refresh-weather')) {
      loadWeather();
      showToast('Memperbarui data cuaca real-time…');
      return;
    }

    // Notification Bell
    if (target.closest('#btn-notif')) {
      document.getElementById('notif-popover')?.classList.toggle('open');
      return;
    }

    // Clear global search
    if (target.closest('#global-search-clear')) {
      state.ui.globalSearch = '';
      renderHeader();
      renderPage();
      return;
    }

    // Dashboard Trend granularity
    const granBtn = target.closest('[data-trend-gran]');
    if (granBtn) {
      state.ui.trendGranularity = granBtn.dataset.trendGran;
      renderPage();
      return;
    }

    // Best Selling Period & Matrix Tab
    const bsBtn = target.closest('[data-bs-period]');
    if (bsBtn) {
      state.ui.bestSellingPeriod = bsBtn.dataset.bsPeriod;
      renderPage();
      return;
    }
    const bsMatBtn = target.closest('[data-bs-matrix-tab]');
    if (bsMatBtn) {
      state.ui.bestSellingMatrixTab = bsMatBtn.dataset.bsMatrixTab;
      renderPage();
      return;
    }

    // Add SKU to X235 Email Template Draft (from Best Selling or Manual Check)
    const addDraftBtn = target.closest('[data-add-to-draft]');
    if (addDraftBtn) {
      e.stopPropagation();
      const sku = addDraftBtn.dataset.addToDraft;
      const p = state.model?.products.find((x) => x.sku === sku);
      if (p) {
        const exists = state.ui.request.draftItems.some((d) => d.sku === sku);
        if (!exists) {
          const srcStock = p.byLocation[state.ui.request.templateSourceCode || 'X235']?.actual ?? 1;
          const qty = Math.max(1, Math.min(Math.max(1, srcStock), p.shortageQty || 1));
          state.ui.request.draftItems.push({ sku, reqQty: qty });
          showToast(`${p.name} ditambahkan ke Template Request X235.`);
        } else {
          showToast(`${p.name} sudah ada di Template Request X235.`);
        }
        state.ui.page = 'request';
        renderAll();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    // Jump to Manual Check for a Top 10 SKU
    const manualCheckBtn = target.closest('[data-manual-check-sku]');
    if (manualCheckBtn) {
      e.stopPropagation();
      const sku = manualCheckBtn.dataset.manualCheckSku;
      const prod = state.model?.products.find((p) => p.sku === sku);
      state.ui.request.selectedSku = sku;
      state.ui.request.category = 'all';
      state.ui.request.onlyAvailable = false;
      state.ui.request.search = prod ? prod.name : sku;
      state.ui.request.manualPage = 1;
      state.ui.page = 'request';
      renderAll();
      return;
    }

    // Stock Request Template Actions (X235 Auto-Rotation, Min 3, Excel/PNG/Copy/Save/Modal)
    if (target.closest('[data-open-template-modal]')) {
      openTemplateRequestModal();
      return;
    }
    if (target.closest('#btn-add-draft-sku')) {
      const sel = document.getElementById('req-add-sku-select');
      const sku = sel?.value;
      if (!sku) {
        showToast('Pilih produk dari daftar X235 terlebih dahulu.');
        return;
      }
      const p = state.model?.products.find((x) => x.sku === sku);
      if (p && !state.ui.request.draftItems.some((d) => d.sku === sku)) {
        const srcStock = p.byLocation[state.ui.request.templateSourceCode || 'X235']?.actual ?? 1;
        state.ui.request.draftItems.push({
          sku,
          reqQty: Math.max(1, Math.min(Math.max(1, srcStock), p.shortageQty || 1)),
        });
        renderPage();
        showToast(`${p.name} ditambahkan ke template.`);
      }
      return;
    }
    if (target.closest('#btn-autofill-x235')) {
      resetDraftToRecommendedX235();
      renderPage();
      showToast('Template diisi otomatis dengan rekomendasi rotasi X235.');
      return;
    }
    const rmDraft = target.closest('[data-remove-draft]');
    if (rmDraft) {
      const sku = rmDraft.dataset.removeDraft;
      state.ui.request.draftItems = state.ui.request.draftItems.filter((d) => d.sku !== sku);
      renderPage();
      return;
    }
    if (target.closest('#btn-export-req-xlsx')) {
      const payload = buildCurrentTemplatePayload();
      if (!payload || payload.items.length < 3) {
        showToast('Pilih minimal 3 stock untuk rotasi X235 sebelum export.');
        return;
      }
      const date = new Date().toISOString().slice(0, 10);
      exportStockRequestTemplateExcel({
        ...payload,
        filename: `stock-request-${payload.mainLoc?.code || 'X089'}-${payload.sourceLoc?.code || 'X235'}-${date}.xlsx`,
      });
      showToast(`Template Excel (${payload.items.length} SKU) berhasil diunduh.`);
      return;
    }
    if (target.closest('#btn-export-req-png')) {
      const payload = buildCurrentTemplatePayload();
      if (!payload || payload.items.length < 3) {
        showToast('Pilih minimal 3 stock untuk rotasi X235 sebelum export.');
        return;
      }
      const date = new Date().toISOString().slice(0, 10);
      exportStockRequestTemplatePng({
        ...payload,
        filename: `stock-request-${payload.mainLoc?.code || 'X089'}-${payload.sourceLoc?.code || 'X235'}-${date}.png`,
      }).then(() => showToast(`Template PNG (${payload.items.length} SKU) berhasil diunduh.`));
      return;
    }
    if (target.closest('#btn-copy-req-png')) {
      const payload = buildCurrentTemplatePayload();
      if (!payload || payload.items.length < 3) {
        showToast('Pilih minimal 3 stock untuk rotasi X235.');
        return;
      }
      copyStockRequestTemplatePng(payload).then((ok) => {
        showToast(ok ? 'Gambar PNG disalin ke clipboard — siap paste ke email!' : 'Clipboard PNG tidak didukung browser; gunakan tombol Export PNG.');
      });
      return;
    }
    if (target.closest('#btn-save-req-batch')) {
      saveTemplateBatchToHistory();
      return;
    }
    const dlHistXlsx = target.closest('[data-req-dl-xlsx]');
    if (dlHistXlsx) {
      downloadHistoryRequestTemplate(dlHistXlsx.dataset.reqDlXlsx, 'xlsx');
      return;
    }
    const dlHistPng = target.closest('[data-req-dl-png]');
    if (dlHistPng) {
      downloadHistoryRequestTemplate(dlHistPng.dataset.reqDlPng, 'png');
      return;
    }

    // Monitoring risk toggle & pagination & sort header
    if (target.closest('#mon-risk-toggle')) {
      state.ui.monitoring.atRiskOnly = !state.ui.monitoring.atRiskOnly;
      state.ui.monitoring.page = 1;
      renderPage();
      return;
    }
    const monPage = target.closest('[data-mon-page]');
    if (monPage && !monPage.disabled) {
      state.ui.monitoring.page = Number(monPage.dataset.monPage);
      renderPage();
      return;
    }
    const monSortCol = target.closest('[data-mon-sort-col]');
    if (monSortCol) {
      const col = monSortCol.dataset.monSortCol;
      const cur = state.ui.monitoring.sort;
      if (col === 'dos') state.ui.monitoring.sort = cur === 'dos_asc' ? 'dos_desc' : 'dos_asc';
      else if (col === 'stock') state.ui.monitoring.sort = cur === 'stock_asc' ? 'stock_desc' : 'stock_asc';
      else if (col === 'sales') state.ui.monitoring.sort = 'sales_desc';
      else if (col === 'name') state.ui.monitoring.sort = 'name_asc';
      renderPage();
      return;
    }

    // Rotation Tabs
    const rotTab = target.closest('[data-rot-tab]');
    if (rotTab) {
      state.ui.rotation.tab = rotTab.dataset.rotTab;
      renderPage();
      return;
    }

    // Stock Request Transfer Mode & Direct Group List Controls
    const reqMode = target.closest('[data-req-mode]');
    if (reqMode) {
      state.ui.request.mode = reqMode.dataset.reqMode;
      state.ui.request.storeFilter = 'all';
      state.ui.request.manualPage = 1;
      renderPage();
      return;
    }
    const reqCat = target.closest('[data-req-cat]');
    if (reqCat) {
      state.ui.request.category = reqCat.dataset.reqCat;
      state.ui.request.manualPage = 1;
      renderPage();
      return;
    }
    if (target.closest('#btn-req-only-avail')) {
      state.ui.request.onlyAvailable = !state.ui.request.onlyAvailable;
      state.ui.request.manualPage = 1;
      renderPage();
      return;
    }
    const reqManualPage = target.closest('[data-req-manual-page]');
    if (reqManualPage && !reqManualPage.disabled) {
      state.ui.request.manualPage = Number(reqManualPage.dataset.reqManualPage);
      renderPage();
      return;
    }

    // Stores pagination
    const stPage = target.closest('[data-stores-page]');
    if (stPage && !stPage.disabled) {
      state.ui.stores.page = Number(stPage.dataset.storesPage);
      renderPage();
      return;
    }

    // Weather preset button
    const wpBtn = target.closest('[data-weather-preset]');
    if (wpBtn) {
      const preset = WEATHER_PRESETS[Number(wpBtn.dataset.weatherPreset)];
      if (preset) {
        state.settings = saveSettings({ ...state.settings, weatherLocation: { ...preset } });
        loadWeather();
        renderPage();
        showToast(`Lokasi cuaca diubah ke ${preset.name}.`);
      }
      return;
    }

    // Reset settings
    if (target.closest('#btn-reset-settings')) {
      state.settings = resetSettings();
      rebuildModel();
      loadWeather();
      scheduleTimers();
      renderAll();
      showToast('Pengaturan dikembalikan ke default.');
      return;
    }

    // Exports
    const exportBtn = target.closest('[data-export]');
    if (exportBtn) {
      handleExport(exportBtn.dataset.export);
      return;
    }
  });

  // Global search & month dropdown listeners (delegated on header)
  document.addEventListener('input', (e) => {
    if (e.target.id === 'global-search-input') {
      state.ui.globalSearch = e.target.value;
      const wrap = e.target.closest('.global-search');
      wrap?.classList.toggle('has-value', Boolean(e.target.value));
      updateGlobalSearchDropdown(e.target.value);
      if (state.ui.page === 'dashboard' || state.ui.page === 'bestselling') {
        renderPage();
      }
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'global-month-select') {
      state.ui.selectedMonth = e.target.value;
      rebuildModel();
      renderAll();
    }
    if (e.target.dataset?.updateReqStatus) {
      state.requests = updateStockRequestStatus(e.target.dataset.updateReqStatus, e.target.value);
      renderSidebar();
      renderPage();
      showToast(`Status request diperbarui menjadi ${e.target.value}.`);
    }
    if (e.target.dataset?.draftQty) {
      const sku = e.target.dataset.draftQty;
      const item = state.ui.request.draftItems.find((d) => d.sku === sku);
      const prod = state.model?.products.find((p) => p.sku === sku);
      const maxAvail = prod?.byLocation?.[state.ui.request.templateSourceCode || 'X235']?.actual ?? 1;
      if (item) {
        item.reqQty = Math.max(1, Math.min(Math.max(1, maxAvail), Number(e.target.value) || 1));
        renderPage();
      }
    }
    if (e.target.dataset?.manualQueueQty) {
      const sku = e.target.dataset.manualQueueQty;
      const storeCode = e.target.dataset.manualQueueStore;
      const list = [...(state.manualQueues[storeCode] || [])];
      const entry = list.find((d) => d.sku === sku);
      const prod = state.model?.products.find((p) => p.sku === sku);
      const maxAvail = prod?.byLocation?.[storeCode]?.actual ?? 1;
      if (entry) {
        entry.reqQty = Math.max(1, Math.min(Math.max(1, maxAvail), Number(e.target.value) || 1));
        state.manualQueues = saveManualQueues({ ...state.manualQueues, [storeCode]: list });
        renderPage();
      }
    }
    if (e.target.id === 'manual-queue-date') {
      state.ui.request.manualQueueDate = e.target.value;
    }
    if (e.target.id === 'manual-queue-notes') {
      state.ui.request.manualQueueNotes = e.target.value;
    }
  });

  // Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal('product-modal');
      closeModal('request-modal');
    }
  });
}

function updateGlobalSearchDropdown(query) {
  const dd = document.getElementById('global-search-dropdown');
  if (!dd || !state.model) return;
  const q = String(query || '').trim().toLowerCase();
  if (q.length < 2) {
    dd.classList.remove('open');
    dd.innerHTML = '';
    return;
  }
  const matches = state.model.products
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    )
    .slice(0, 8);

  if (!matches.length) {
    dd.innerHTML = `<div style="padding:12px;font-size:12.5px;color:var(--text-muted);text-align:center">Tidak ada produk cocok untuk "${escapeHtml(q)}"</div>`;
  } else {
    dd.innerHTML = matches
      .map(
        (p) => `
      <button class="search-result-item" data-open-product="${escapeHtml(p.sku)}">
        <div style="min-width:0">
          <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</div>
          <div style="font-size:11px;color:var(--text-muted)">${escapeHtml(p.sku)} · ${escapeHtml(p.category)} · Main: ${fmtInt(p.mainStock)}</div>
        </div>
        ${statusBadge(p.status)}
      </button>
    `,
      )
      .join('');
  }
  dd.classList.add('open');
}

function bindPageInputs() {
  // Dashboard trend category
  document.getElementById('trend-category-select')?.addEventListener('change', (e) => {
    state.ui.trendCategory = e.target.value;
    renderPage();
  });

  // Monitoring filters
  const bindVal = (id, obj, key, resetPage = false) => {
    const el = document.getElementById(id);
    if (!el) return;
    const evt = el.tagName === 'INPUT' ? 'input' : 'change';
    el.addEventListener(evt, (e) => {
      obj[key] = e.target.value;
      if (resetPage && 'page' in obj) obj.page = 1;
      const focusId = el.id;
      const cursor = el.selectionStart;
      renderPage();
      if (evt === 'input') {
        const nextEl = document.getElementById(focusId);
        if (nextEl) {
          nextEl.focus();
          try { nextEl.setSelectionRange(cursor, cursor); } catch {}
        }
      }
    });
  };

  bindVal('mon-search', state.ui.monitoring, 'search', true);
  bindVal('mon-group', state.ui.monitoring, 'group', true);
  bindVal('mon-category', state.ui.monitoring, 'category', true);
  bindVal('mon-status', state.ui.monitoring, 'status', true);
  bindVal('mon-sort', state.ui.monitoring, 'sort', false);

  bindVal('rot-search', state.ui.rotation, 'search');
  bindVal('rot-group', state.ui.rotation, 'group');
  bindVal('rot-action', state.ui.rotation, 'action');

  const bindManualFilter = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    const evt = el.tagName === 'INPUT' ? 'input' : 'change';
    el.addEventListener(evt, (e) => {
      state.ui.request[key] = e.target.value;
      state.ui.request.manualPage = 1;
      const focusId = el.id;
      const cursor = el.selectionStart;
      renderPage();
      if (evt === 'input') {
        const nextEl = document.getElementById(focusId);
        if (nextEl) {
          nextEl.focus();
          try { nextEl.setSelectionRange(cursor, cursor); } catch {}
        }
      }
    });
  };
  bindManualFilter('req-search', 'search');
  bindManualFilter('req-store-filter', 'storeFilter');
  bindManualFilter('req-stock-sort', 'stockSort');
  bindVal('req-history-status', state.ui.request, 'historyStatus');

  bindVal('stores-search', state.ui.stores, 'search', true);
  bindVal('stores-group', state.ui.stores, 'group', true);
  bindVal('stores-loc', state.ui.stores, 'location', true);
  bindVal('log-origin-filter', state.ui.logs, 'origin');

  // Settings forms
  document.getElementById('form-dos-settings')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const critical = Math.max(1, Number(document.getElementById('set-critical').value) || 7);
    const low = Math.max(critical + 1, Number(document.getElementById('set-low').value) || 14);
    const target = Math.max(low, Number(document.getElementById('set-target').value) || 30);
    const overstock = Math.max(target + 1, Number(document.getElementById('set-overstock').value) || 60);
    const overstockNoSalesUnits = Math.max(1, Number(document.getElementById('set-overstock-units').value) || 10);

    state.settings = saveSettings({
      ...state.settings,
      salesLookback: document.getElementById('set-lookback').value,
      includeNonSellable: document.getElementById('set-non-sellable').checked,
      dosThresholds: { critical, low, target, overstock, overstockNoSalesUnits },
    });
    rebuildModel();
    renderAll();
    showToast('Threshold DOS & pengaturan stok disimpan.');
  });

  document.getElementById('form-datasource-settings')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings = saveSettings({
      ...state.settings,
      spreadsheetId: document.getElementById('set-sheet-id').value.trim(),
      mainStoreCode: document.getElementById('set-main-store').value,
      autoRefreshMinutes: Number(document.getElementById('set-refresh-min').value) || 0,
      preferLiveSheetFetch: document.getElementById('set-prefer-live').checked,
    });
    scheduleTimers();
    loadInventory({ forceLive: state.settings.preferLiveSheetFetch });
    showToast('Konfigurasi sumber data diperbarui.');
  });

  // Weather City Geocoding Search
  const runCitySearch = async () => {
    const input = document.getElementById('weather-city-search');
    const resultsBox = document.getElementById('weather-city-results');
    if (!input || !resultsBox) return;
    resultsBox.innerHTML = `<div style="font-size:12px;color:var(--text-muted)">Mencari kota…</div>`;
    try {
      const cities = await searchWeatherCities(input.value);
      if (!cities.length) {
        resultsBox.innerHTML = `<div style="font-size:12px;color:var(--text-muted)">Kota tidak ditemukan.</div>`;
        return;
      }
      resultsBox.innerHTML = cities
        .map(
          (c, i) => `
        <button type="button" class="btn btn-secondary btn-sm" style="justify-content:space-between;width:100%" data-pick-city="${i}">
          <span><strong>${escapeHtml(c.name)}</strong>, ${escapeHtml(c.region)} (${escapeHtml(c.country)})</span>
          <span style="font-size:11px;color:var(--text-muted)">${escapeHtml(c.timezone)}</span>
        </button>
      `,
        )
        .join('');
      resultsBox.querySelectorAll('[data-pick-city]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = cities[Number(btn.dataset.pickCity)];
          state.settings = saveSettings({ ...state.settings, weatherLocation: picked });
          loadWeather();
          renderPage();
          showToast(`Lokasi cuaca diatur ke ${picked.name}.`);
        });
      });
    } catch {
      resultsBox.innerHTML = `<div style="font-size:12px;color:var(--stockout-fg)">Gagal mencari kota.</div>`;
    }
  };
  document.getElementById('btn-search-city')?.addEventListener('click', runCitySearch);
}

function handleExport(type) {
  if (!state.model) return;
  const dateTag = new Date().toISOString().slice(0, 10);

  if (type === 'monitoring-csv' || type === 'monitoring-xlsx') {
    const rows = getFilteredMonitoringRows(state.model, state.ui);
    const cols = [
      { label: 'SKU', key: 'sku' },
      { label: 'Product Name', key: 'name' },
      { label: 'Group', key: 'productGroup' },
      { label: 'Category', key: 'category' },
      { label: 'Current Stock', key: 'mainStock' },
      { label: 'Sales Qty', key: 'salesLookbackQty' },
      { label: 'Avg Daily Sales', value: (r) => (r.avgDailySales !== null ? Number(r.avgDailySales.toFixed(2)) : 'N/A') },
      { label: 'DOS', value: (r) => fmtDosPlain(r.dos) },
      { label: 'Stock Status', key: 'status' },
    ];
    if (type.endsWith('csv')) exportToCsv(`stock-monitoring-${dateTag}.csv`, cols, rows);
    else exportToExcel(`stock-monitoring-${dateTag}.xlsx`, 'Stock Monitoring', cols, rows);
    showToast(`Exported ${rows.length} rows.`);
    return;
  }

  if (type.startsWith('bs-')) {
    const rankings = getBestSellingRankings(state.model, state.ui.bestSellingPeriod, { search: state.ui.globalSearch });
    const isDevice = type.includes('device');
    const rows = isDevice ? rankings.devices : rankings.accessories;
    const cols = [
      { label: 'Rank', key: 'rank' },
      { label: 'SKU', key: 'sku' },
      { label: 'Product Name', key: 'name' },
      { label: 'Category', key: 'category' },
      { label: 'Sales Qty', key: 'salesQty' },
      { label: 'Current Stock', key: 'currentStock' },
      { label: 'DOS', value: (r) => fmtDosPlain(r.dos) },
      { label: 'Stock Status', key: 'status' },
    ];
    const name = `top10-${isDevice ? 'device' : 'accessories'}-${state.ui.bestSellingPeriod}-${dateTag}`;
    if (type.endsWith('csv')) exportToCsv(`${name}.csv`, cols, rows);
    else exportToExcel(`${name}.xlsx`, isDevice ? 'Top 10 Device' : 'Top 10 Accessories', cols, rows);
    showToast(`Exported Top 10 ${isDevice ? 'Device' : 'Accessories'}.`);
    return;
  }

  if (type === 'rotation-csv' || type === 'rotation-xlsx') {
    const rows = getFilteredRotationRows(state.model, state.ui);
    const cols = [
      { label: 'SKU', key: 'sku' },
      { label: 'Product Name', key: 'name' },
      { label: 'Category', key: 'category' },
      { label: 'Current Stock', key: 'mainStock' },
      { label: 'Sales Qty', key: 'salesLookbackQty' },
      { label: 'Avg Daily Sales', value: (r) => (r.avgDailySales !== null ? Number(r.avgDailySales.toFixed(2)) : 'N/A') },
      { label: 'DOS', value: (r) => fmtDosPlain(r.dos) },
      { label: 'Required Stock', value: (r) => (r.requiredStock !== null ? r.requiredStock : 'N/A') },
      { label: 'Shortage Qty', key: 'shortageQty' },
      { label: 'Area & DC Available', value: (r) => r.availableSources.map((s) => `${s.code}:${s.stock}`).join('; ') || 'None' },
      { label: 'Recommended Action', key: 'recommendedAction' },
    ];
    const name = `stock-rotation-${state.ui.rotation.tab}-${dateTag}`;
    if (type.endsWith('csv')) exportToCsv(`${name}.csv`, cols, rows);
    else exportToExcel(`${name}.xlsx`, 'Stock Rotation', cols, rows);
    showToast(`Exported ${rows.length} rotation items.`);
    return;
  }

  if (type === 'requests-csv' || type === 'requests-xlsx') {
    const rows = state.requests;
    const cols = [
      { label: 'Request ID', key: 'id' },
      { label: 'Request Date', key: 'requestDate' },
      { label: 'Requesting Store', value: (r) => `${r.requestingStoreCode} - ${r.requestingStoreName}` },
      { label: 'Source Store / DC', value: (r) => `${r.sourceStoreCode} - ${r.sourceStoreName}` },
      { label: 'SKU', key: 'sku' },
      { label: 'Product Name', key: 'productName' },
      { label: 'Available Stock', key: 'availableStock' },
      { label: 'Requested Qty', key: 'requestedQty' },
      { label: 'Status', key: 'status' },
      { label: 'Notes', key: 'notes' },
    ];
    if (type.endsWith('csv')) exportToCsv(`stock-requests-${dateTag}.csv`, cols, rows);
    else exportToExcel(`stock-requests-${dateTag}.xlsx`, 'Stock Requests', cols, rows);
    showToast(`Exported ${rows.length} stock requests.`);
    return;
  }

  if (type === 'stores-csv' || type === 'stores-xlsx') {
    const rows = getFilteredStoreMatrixRows(state.model, state.ui);
    const cols = [
      { label: 'SKU', key: 'sku' },
      { label: 'Product Name', key: 'name' },
      { label: 'Group', key: 'productGroup' },
      { label: 'Category', key: 'category' },
      ...state.model.locations.map((l) => ({
        label: `${l.code} (${l.name})`,
        value: (r) => r.byLocation[l.code]?.actual ?? 0,
      })),
      { label: 'Area Total', key: 'areaTotalStock' },
      { label: 'Main Store Status', key: 'status' },
    ];
    if (type.endsWith('csv')) exportToCsv(`store-dc-matrix-${dateTag}.csv`, cols, rows);
    else exportToExcel(`store-dc-matrix-${dateTag}.xlsx`, 'Store & DC Stock', cols, rows);
    showToast(`Exported ${rows.length} SKUs across all locations.`);
    return;
  }

  if (type === 'logs-csv' || type === 'logs-xlsx') {
    const rows = getFilteredRefreshLogs(state);
    const tz = state.settings.weatherLocation.timezone || 'Asia/Makassar';
    const cols = [
      { label: 'Log ID', key: 'id' },
      { label: 'Timestamp (WITA)', value: (r) => fmtTimestamp(r.timestamp, tz) },
      { label: 'Origin', value: (r) => (r.origin === 'server' ? 'GitHub Actions / Server' : 'Live Browser') },
      { label: 'Trigger', key: 'trigger' },
      { label: 'Sync Mode', key: 'syncMode' },
      { label: 'Status', key: 'status' },
      { label: 'Stock Rows', key: 'stockRows' },
      { label: 'Stock Rows Delta', key: 'stockRowsDelta' },
      { label: 'Sales Rows', key: 'salesRows' },
      { label: 'Sales Rows Delta', key: 'salesRowsDelta' },
      { label: 'Main Stock Delta', key: 'mainStockDelta' },
      { label: 'Latest Sales Date', key: 'maxSalesDate' },
      { label: 'Summary', key: 'summary' },
    ];
    if (type.endsWith('csv')) exportToCsv(`refresh-log-${dateTag}.csv`, cols, rows);
    else exportToExcel(`refresh-log-${dateTag}.xlsx`, 'Refresh Log', cols, rows);
    showToast(`Exported ${rows.length} refresh log entries.`);
  }
}

function openSyncDiffModal(logId) {
  const modal = document.getElementById('product-modal');
  if (!modal) return;
  const all = mergeRefreshLogs(state.browserLogs, state.serverLogs);
  const entry = all.find((e) => e.id === logId);
  if (!entry) return;
  const tz = state.settings.weatherLocation.timezone || 'Asia/Makassar';

  modal.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <h3 id="product-modal-title" style="margin:0;font-size:17px">Detail Perubahan Stok (${escapeHtml(entry.id)})</h3>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:3px">
            ${escapeHtml(fmtTimestamp(entry.timestamp, tz))} · ${escapeHtml(entry.trigger)} · ${escapeHtml(entry.summary)}
          </div>
        </div>
        <button class="modal-close" data-close-modal="product-modal" aria-label="Close">×</button>
      </div>

      <div class="table-scroll" style="margin-bottom:14px">
        <table class="data-table compact">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Product Name</th>
              <th class="num">Stok Sebelum</th>
              <th class="num">Stok Sesudah</th>
              <th class="num">Selisih (Δ)</th>
            </tr>
          </thead>
          <tbody>
            ${(entry.changedSkus || [])
              .map((item) => {
                const sign = item.delta > 0 ? '+' : '';
                const color = item.delta > 0 ? 'var(--healthy-fg)' : 'var(--stockout-fg)';
                return `
                  <tr>
                    <td class="tabular-nums">${escapeHtml(item.sku)}</td>
                    <td><strong>${escapeHtml(item.name)}</strong></td>
                    <td class="num">${fmtInt(item.oldStock)}</td>
                    <td class="num"><strong>${fmtInt(item.newStock)}</strong></td>
                    <td class="num" style="font-weight:800;color:${color}">${sign}${fmtInt(item.delta)}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:flex-end">
        <button class="btn btn-secondary" data-close-modal="product-modal">Close</button>
      </div>
    </div>
  `;
  modal.classList.add('open');
}

init();
