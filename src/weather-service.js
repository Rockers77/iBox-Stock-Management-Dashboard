/**
 * Real-Time Local Weather Service via Open-Meteo API
 * Zero API key required, CORS-enabled, real-time hourly & 7-day forecast, sunrise/sunset, and weather alerts.
 * Never returns static or dummy weather data on failure.
 */

const WMO_MAP = {
  0: { label: 'Clear Sky', icon: 'sun', severity: 0 },
  1: { label: 'Mainly Clear', icon: 'partly', severity: 0 },
  2: { label: 'Partly Cloudy', icon: 'partly', severity: 0 },
  3: { label: 'Overcast', icon: 'cloud', severity: 0 },
  45: { label: 'Foggy', icon: 'fog', severity: 1 },
  48: { label: 'Rime Fog', icon: 'fog', severity: 1 },
  51: { label: 'Light Drizzle', icon: 'rain', severity: 1 },
  53: { label: 'Moderate Drizzle', icon: 'rain', severity: 1 },
  55: { label: 'Dense Drizzle', icon: 'rain', severity: 2 },
  61: { label: 'Slight Rain', icon: 'rain', severity: 1 },
  63: { label: 'Moderate Rain', icon: 'rain', severity: 2 },
  65: { label: 'Heavy Rain', icon: 'heavy-rain', severity: 3 },
  80: { label: 'Rain Showers', icon: 'rain', severity: 1 },
  81: { label: 'Moderate Showers', icon: 'rain', severity: 2 },
  82: { label: 'Violent Showers', icon: 'heavy-rain', severity: 3 },
  95: { label: 'Thunderstorm', icon: 'storm', severity: 3 },
  96: { label: 'Thunderstorm & Hail', icon: 'storm', severity: 3 },
  99: { label: 'Severe Thunderstorm', icon: 'storm', severity: 3 },
};

export function describeWmoCode(code) {
  return WMO_MAP[code] || { label: 'Partly Cloudy', icon: 'partly', severity: 0 };
}

export async function fetchRealtimeWeather(location) {
  const lat = Number(location?.lat ?? -3.9985);
  const lon = Number(location?.lon ?? 122.5129);
  const tz = location?.timezone || 'Asia/Makassar';

  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: tz,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,is_day',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
    forecast_days: '7',
  });

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Weather API HTTP ${res.status}`);
    const data = await res.json();

    const current = data.current || {};
    const daily = data.daily || {};
    const hourly = data.hourly || {};
    const wmo = describeWmoCode(current.weather_code);

    // Pick next 12 hours starting from current local hour
    const currentTimeStr = current.time || '';
    const hourlyTimes = hourly.time || [];
    let startIdx = hourlyTimes.findIndex((t) => t >= currentTimeStr.slice(0, 13));
    if (startIdx < 0) startIdx = 0;

    const hourlyForecast = [];
    for (let i = startIdx; i < Math.min(startIdx + 12, hourlyTimes.length); i++) {
      const t = hourlyTimes[i];
      hourlyForecast.push({
        time: t,
        hourLabel: t.slice(11, 16),
        temp: Math.round(hourly.temperature_2m?.[i] ?? 0),
        precipProb: hourly.precipitation_probability?.[i] ?? 0,
        precipMm: hourly.precipitation?.[i] ?? 0,
        condition: describeWmoCode(hourly.weather_code?.[i]),
      });
    }

    const weeklyForecast = (daily.time || []).map((dateStr, i) => ({
      date: dateStr,
      dayLabel: formatWeekdayShort(dateStr, i === 0),
      maxTemp: Math.round(daily.temperature_2m_max?.[i] ?? 0),
      minTemp: Math.round(daily.temperature_2m_min?.[i] ?? 0),
      precipSum: Number((daily.precipitation_sum?.[i] ?? 0).toFixed(1)),
      precipProbMax: daily.precipitation_probability_max?.[i] ?? 0,
      windMax: Math.round(daily.wind_speed_10m_max?.[i] ?? 0),
      sunrise: (daily.sunrise?.[i] || '').slice(11, 16),
      sunset: (daily.sunset?.[i] || '').slice(11, 16),
      condition: describeWmoCode(daily.weather_code?.[i]),
    }));

    const today = weeklyForecast[0] || {};
    const alerts = deriveWeatherAlerts(current, today, hourlyForecast);

    return {
      available: true,
      fetchedAt: new Date().toISOString(),
      location: {
        name: location?.name || 'Kendari',
        region: location?.region || 'Sulawesi Tenggara',
        timezone: data.timezone || tz,
        lat,
        lon,
      },
      current: {
        temp: Math.round(current.temperature_2m ?? 0),
        feelsLike: Math.round(current.apparent_temperature ?? current.temperature_2m ?? 0),
        humidity: current.relative_humidity_2m ?? null,
        precipitation: Number((current.precipitation ?? 0).toFixed(1)),
        windSpeed: Math.round(current.wind_speed_10m ?? 0),
        isDay: current.is_day !== 0,
        condition: wmo,
        high: today.maxTemp ?? null,
        low: today.minTemp ?? null,
        sunrise: today.sunrise || '—',
        sunset: today.sunset || '—',
        precipProbToday: today.precipProbMax ?? null,
      },
      hourlyForecast,
      weeklyForecast,
      alerts,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      available: false,
      fetchedAt: new Date().toISOString(),
      location,
      error: err?.message || 'Unable to reach weather service',
      message: 'Data cuaca sementara tidak tersedia. Periksa koneksi internet atau coba muat ulang.',
    };
  }
}

function formatWeekdayShort(isoDate, isToday) {
  if (isToday) return 'Today';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
}

function deriveWeatherAlerts(current, today, hourlyForecast) {
  const alerts = [];
  const code = current.weather_code;
  const maxNextPrecip = hourlyForecast.reduce((m, h) => Math.max(m, h.precipProb || 0), 0);

  if ([95, 96, 99].includes(code)) {
    alerts.push({
      level: 'warning',
      title: 'Thunderstorm Advisory',
      detail: 'Active thunderstorm detected near store area. Plan inter-store delivery logistics carefully.',
    });
  } else if ([65, 82].includes(code) || (today.precipSum ?? 0) >= 20) {
    alerts.push({
      level: 'warning',
      title: 'Heavy Rain Alert',
      detail: `Expected rainfall ${today.precipSum ?? 0} mm today. Protect stock transfer packages.`,
    });
  } else if (maxNextPrecip >= 75) {
    alerts.push({
      level: 'info',
      title: 'High Rain Probability',
      detail: `Up to ${maxNextPrecip}% chance of rain in the next 12 hours.`,
    });
  }

  if ((today.windMax ?? 0) >= 35 || (current.wind_speed_10m ?? 0) >= 30) {
    alerts.push({
      level: 'info',
      title: 'Strong Wind Advisory',
      detail: `Wind gusts up to ${Math.max(today.windMax || 0, Math.round(current.wind_speed_10m || 0))} km/h.`,
    });
  }

  if ((current.temperature_2m ?? 0) >= 34) {
    alerts.push({
      level: 'info',
      title: 'High Temperature',
      detail: `Current outdoor temp ${Math.round(current.temperature_2m)}°C.`,
    });
  }

  return alerts;
}

export async function searchWeatherCities(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const json = await res.json();
  return (json.results || []).map((r) => ({
    name: r.name,
    region: r.admin1 || r.country || '',
    country: r.country || '',
    lat: r.latitude,
    lon: r.longitude,
    timezone: r.timezone || 'Asia/Makassar',
  }));
}
