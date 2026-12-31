/**
 * Application Configuration & Persistent User Settings
 * Single source of defaults for thresholds, data source, and weather location.
 */

export const STORAGE_KEYS = {
  SETTINGS: 'ibox_stock_dashboard_settings_v1',
  REQUESTS: 'ibox_stock_dashboard_requests_v1',
};

export const WEATHER_PRESETS = [
  { name: 'Kendari', region: 'Sulawesi Tenggara', country: 'Indonesia', lat: -3.9985, lon: 122.5129, timezone: 'Asia/Makassar' },
  { name: 'Baubau (Buton)', region: 'Sulawesi Tenggara', country: 'Indonesia', lat: -5.4667, lon: 122.6333, timezone: 'Asia/Makassar' },
  { name: 'Makassar', region: 'Sulawesi Selatan', country: 'Indonesia', lat: -5.1477, lon: 119.4327, timezone: 'Asia/Makassar' },
  { name: 'Jakarta', region: 'DKI Jakarta', country: 'Indonesia', lat: -6.2088, lon: 106.8456, timezone: 'Asia/Jakarta' },
  { name: 'Surabaya', region: 'Jawa Timur', country: 'Indonesia', lat: -7.2575, lon: 112.7521, timezone: 'Asia/Jakarta' },
  { name: 'Denpasar', region: 'Bali', country: 'Indonesia', lat: -8.6705, lon: 115.2126, timezone: 'Asia/Makassar' },
];

export const DEFAULT_SETTINGS = {
  settingsVersion: 2,
  spreadsheetId: '1oOqQJw0H3hk3Za1bTrgevljFBx2BGJWWjJXVZfJzZJQ',
  spreadsheetName: 'Dashboard 2',
  stockSheetName: 'Stock',
  salesSheetName: 'Data Sales',
  stockGid: '1056443316',
  salesGid: '0',
  mainStoreCode: 'X089',
  mainStoreDisplayName: 'iBox Lippo Plaza Kendari',
  preferLiveSheetFetch: true,
  autoRefreshMinutes: 0, // Off (Manual Only) by default so auto-refresh never clutters Refresh Log
  salesLookback: '30', // '7' | '14' | '30' | '60' | '90' | 'mtd' | 'all'
  includeNonSellable: false,
  dosThresholds: {
    critical: 7,
    low: 14,
    target: 30,
    overstock: 60,
    overstockNoSalesUnits: 10,
  },
  weatherLocation: { ...WEATHER_PRESETS[0] },
};

export function loadSettings() {
  try {
    if (typeof localStorage === 'undefined') return structuredClone(DEFAULT_SETTINGS);
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      dosThresholds: {
        ...DEFAULT_SETTINGS.dosThresholds,
        ...(parsed.dosThresholds || {}),
      },
      weatherLocation: {
        ...DEFAULT_SETTINGS.weatherLocation,
        ...(parsed.weatherLocation || {}),
      },
    };
    // One-time migration from v1 default (15 min) to v2 default (Manual Only / 0)
    if ((parsed.settingsVersion || 1) < 2) {
      merged.autoRefreshMinutes = 0;
      merged.settingsVersion = 2;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(next) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...next,
    dosThresholds: {
      ...DEFAULT_SETTINGS.dosThresholds,
      ...(next?.dosThresholds || {}),
    },
    weatherLocation: {
      ...DEFAULT_SETTINGS.weatherLocation,
      ...(next?.weatherLocation || {}),
    },
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
    }
  } catch {
    // Ignore storage quota errors
  }
  return merged;
}

export function resetSettings() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEYS.SETTINGS);
    }
  } catch {
    // Ignore
  }
  return structuredClone(DEFAULT_SETTINGS);
}
