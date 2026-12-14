import { db } from './db';

export interface WeatherStatus {
  city: string;
  temperatureC: number | null;
  rainMm: number | null;
  visibilityKm: number | null;
  windKmh: number | null;
  conditionLabel: string;
  isAvailable: boolean;
  recordedAt: string;
}

function wmoCodeToLabel(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code === 45 || code === 48) return 'Fog / Reduced Visibility';
  if (code >= 51 && code <= 67) return 'Rain / Wet Pavement';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Overcast';
}

let weatherCache: { key: string; expiresAt: number; data: WeatherStatus } | null = null;

export async function fetchCurrentWeather(): Promise<WeatherStatus> {
  const cityRow = db.prepare("SELECT value FROM system_settings WHERE key = 'weather_city'").get() as { value: string } | undefined;
  const latRow = db.prepare("SELECT value FROM system_settings WHERE key = 'weather_lat'").get() as { value: string } | undefined;
  const lonRow = db.prepare("SELECT value FROM system_settings WHERE key = 'weather_lon'").get() as { value: string } | undefined;

  const city = cityRow?.value || 'San Francisco';
  const lat = Number(latRow?.value || '37.7749');
  const lon = Number(lonRow?.value || '-122.4194');
  const cacheKey = `${city}:${lat}:${lon}`;
  const nowMs = Date.now();
  if (weatherCache && weatherCache.key === cacheKey && weatherCache.expiresAt > nowMs) {
    return weatherCache.data;
  }

  const nowIso = new Date().toISOString();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,rain,weather_code,wind_speed_10m,visibility`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      current?: {
        temperature_2m?: number;
        rain?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        visibility?: number;
      };
    };

    const curr = json.current;
    if (!curr || curr.temperature_2m === undefined) {
      throw new Error('Malformed Open-Meteo response');
    }

    const result: WeatherStatus = {
      city,
      temperatureC: Number(curr.temperature_2m.toFixed(1)),
      rainMm: Number((curr.rain ?? 0).toFixed(2)),
      visibilityKm: curr.visibility !== undefined ? Number((curr.visibility / 1000).toFixed(1)) : 10,
      windKmh: curr.wind_speed_10m !== undefined ? Number(curr.wind_speed_10m.toFixed(1)) : 0,
      conditionLabel: wmoCodeToLabel(curr.weather_code ?? 0),
      isAvailable: true,
      recordedAt: nowIso,
    };

    db.prepare(
      `INSERT INTO weather_observations (city, temperature_c, rain_mm, visibility_km, condition_label, wind_kmh, is_available, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(result.city, result.temperatureC, result.rainMm, result.visibilityKm, result.conditionLabel, result.windKmh, nowIso);

    weatherCache = { key: cacheKey, expiresAt: nowMs + 5 * 60 * 1000, data: result };
    return result;
  } catch {
    return {
      city,
      temperatureC: null,
      rainMm: null,
      visibilityKm: null,
      windKmh: null,
      conditionLabel: 'Weather Provider Unavailable',
      isAvailable: false,
      recordedAt: nowIso,
    };
  }
}
