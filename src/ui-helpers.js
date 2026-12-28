/**
 * Shared UI Formatting & Reusable Micro-Component Helpers
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtInt(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/A';
  return Math.round(Number(n)).toLocaleString('id-ID');
}

export function fmtDec(n, digits = 1) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/A';
  return Number(n).toLocaleString('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtDos(dos) {
  if (dos === null || dos === undefined || !Number.isFinite(Number(dos))) {
    return '<span class="na-text">N/A</span>';
  }
  return `<span class="tabular-nums" style="font-weight:700">${fmtDec(dos, 1)}d</span>`;
}

export function fmtDosPlain(dos) {
  if (dos === null || dos === undefined || !Number.isFinite(Number(dos))) return 'N/A';
  return `${Number(dos).toFixed(1)} days`;
}

export function fmtNullableInt(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) {
    return '<span class="na-text">N/A</span>';
  }
  return `<span class="tabular-nums">${fmtInt(n)}</span>`;
}

export function fmtTimestamp(isoStr, timeZone = 'Asia/Makassar') {
  if (!isoStr) return '—';
  try {
    const dt = new Date(isoStr);
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(dt);
  } catch {
    return isoStr.slice(0, 16).replace('T', ' ');
  }
}

export function fmtHeaderDate(timeZone = 'Asia/Makassar') {
  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone,
    }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

export function statusBadge(status) {
  switch (status) {
    case 'Healthy Stock':
      return `<span class="badge badge-healthy">Healthy Stock</span>`;
    case 'Low Stock':
      return `<span class="badge badge-low">Low Stock</span>`;
    case 'Shortage':
      return `<span class="badge badge-shortage">Shortage</span>`;
    case 'Stockout':
      return `<span class="badge badge-stockout">Stockout</span>`;
    case 'Overstock':
      return `<span class="badge badge-overstock">Overstock</span>`;
    default:
      return `<span class="badge badge-na">${escapeHtml(status || 'N/A')}</span>`;
  }
}

export function requestStatusBadge(status) {
  switch (status) {
    case 'Approved':
      return `<span class="badge badge-blue">Approved</span>`;
    case 'Completed':
      return `<span class="badge badge-healthy">Completed</span>`;
    case 'Rejected':
      return `<span class="badge badge-stockout">Rejected</span>`;
    default:
      return `<span class="badge badge-low">Pending</span>`;
  }
}

export function actionBadge(action) {
  switch (action) {
    case 'Request from DC':
      return `<span class="badge badge-blue badge-no-dot">Request from DC</span>`;
    case 'Request from Other Store':
      return `<span class="badge badge-shortage badge-no-dot">Request from Other Store</span>`;
    case 'Replenishment Required':
      return `<span class="badge badge-stockout badge-no-dot">Replenishment Required</span>`;
    case 'Stock Rotation':
      return `<span class="badge badge-overstock badge-no-dot">Stock Rotation</span>`;
    default:
      return `<span class="badge badge-healthy badge-no-dot">${escapeHtml(action)}</span>`;
  }
}

export function dosProgressBar(dos, thresholds) {
  if (dos === null || dos === undefined || !Number.isFinite(Number(dos))) {
    return '<span class="na-text">N/A</span>';
  }
  const maxRef = Math.max(Number(thresholds?.overstock) || 60, 60);
  const pct = Math.min(100, Math.max(4, (dos / maxRef) * 100));
  let color = '#10b981';
  if (dos < (thresholds?.critical || 7)) color = '#ef4444';
  else if (dos < (thresholds?.low || 14)) color = '#f59e0b';
  else if (dos > (thresholds?.overstock || 60)) color = '#2b7fff';

  return `
    <div class="dos-bar-wrap">
      <div class="dos-bar-track"><div class="dos-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div>
      <span class="tabular-nums" style="font-weight:700;min-width:44px;text-align:right">${fmtDec(dos, 1)}d</span>
    </div>
  `;
}

/**
 * Generates a sleek inline SVG temperature curve for the Weather Tracker card.
 */
export function buildWeatherSparklineSvg(hourly) {
  if (!Array.isArray(hourly) || hourly.length < 2) return '';
  const slice = hourly.slice(0, 8);
  const temps = slice.map((h) => h.temp);
  const minT = Math.min(...temps) - 1;
  const maxT = Math.max(...temps) + 1;
  const span = Math.max(1, maxT - minT);

  const W = 280;
  const H = 52;
  const padX = 12;
  const padY = 10;

  const pts = slice.map((h, i) => {
    const x = padX + (i / (slice.length - 1)) * (W - padX * 2);
    const y = padY + (1 - (h.temp - minT) / span) * (H - padY * 2);
    return { x, y, temp: h.temp };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${H} L ${pts[0].x.toFixed(1)} ${H} Z`;

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:52px;overflow:visible" aria-label="Hourly Temperature Trend">
      <defs>
        <linearGradient id="weatherAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <path d="${areaPath}" fill="url(#weatherAreaGrad)" />
      <path d="${linePath}" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      ${pts
        .map(
          (p, idx) =>
            `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${idx === 0 ? 4 : 2.6}" fill="#ffffff" fill-opacity="${idx === 0 ? 1 : 0.85}" />`,
        )
        .join('')}
    </svg>
  `;
}

export function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3000);
}
