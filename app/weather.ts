export type Weather = {
  high: number;
  low: number;
  description: string;
  rainChance?: number;
  isForecast: boolean;
};

export type DayWeather = Weather & { date: string };

type Place = {
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
};

type Daily = {
  time: string[];
  temperature_2m_max: (number | null)[];
  temperature_2m_min: (number | null)[];
  weather_code: (number | null)[];
  precipitation_probability_max?: (number | null)[];
};

const FORECAST_DAYS = 15;

function describe(code: number): string {
  if (code === 0) return "Clear skies";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Foggy";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Rain showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorms";
}

// ---------- Dates ----------

function toDate(date: string): Date {
  return new Date(`${date}T00:00:00`);
}

function toDateString(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

function addDays(date: string, days: number): string {
  const d = toDate(date);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

function lastYear(date: string): string {
  const shifted = `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  return shifted.endsWith("-02-29") ? shifted.replace("-02-29", "-02-28") : shifted;
}

export function datesBetween(start: string, end: string, max = 10): string[] {
  const dates: string[] = [];
  let current = start;
  while (current <= end && dates.length < max) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

// ---------- Open-Meteo ----------

async function findCity(city: string): Promise<Place | null> {
  const [name, region] = city.split(",").map((part) => part.trim());
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`;
  const data = await (await fetch(url)).json();
  const results: Place[] = data.results ?? [];
  if (results.length === 0) return null;

  if (region) {
    const r = region.toLowerCase();
    const match = results.find(
      (p) => p.admin1?.toLowerCase().includes(r) || p.country?.toLowerCase().includes(r)
    );
    if (match) return match;
  }
  return results[0];
}

async function fetchDaily(
  place: Place,
  kind: "forecast" | "archive",
  start: string,
  end: string
): Promise<Daily | null> {
  const location = `latitude=${place.latitude}&longitude=${place.longitude}`;
  const settings = "temperature_unit=fahrenheit&timezone=auto";
  const url =
    kind === "forecast"
      ? `https://api.open-meteo.com/v1/forecast?${location}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&${settings}&start_date=${start}&end_date=${end}`
      : `https://archive-api.open-meteo.com/v1/archive?${location}&daily=temperature_2m_max,temperature_2m_min,weather_code&${settings}&start_date=${start}&end_date=${end}`;
  const data = await (await fetch(url)).json();
  return data.daily ?? null;
}

function toWeather(daily: Daily, i: number, isForecast: boolean): Weather | null {
  const high = daily.temperature_2m_max?.[i];
  const low = daily.temperature_2m_min?.[i];
  if (high == null || low == null) return null;
  return {
    high: Math.round(high),
    low: Math.round(low),
    description: describe(daily.weather_code?.[i] ?? 0),
    rainChance: isForecast ? daily.precipitation_probability_max?.[i] ?? undefined : undefined,
    isForecast,
  };
}

// ---------- What the rest of the app uses ----------

export async function getTripWeather(city?: string, start?: string, end?: string): Promise<DayWeather[]> {
  if (!city || !start || !end) return [];

  try {
    const place = await findCity(city);
    if (!place) return [];

    const dates = datesBetween(start, end);
    if (dates.length === 0) return [];

    const today = toDateString(new Date());
    const lastForecastDay = addDays(today, FORECAST_DAYS);
    const forecastDates = dates.filter((d) => d >= today && d <= lastForecastDay);
    const archiveDates = dates.filter((d) => !forecastDates.includes(d));
    const byDate = new Map<string, Weather>();

    if (forecastDates.length > 0) {
      const daily = await fetchDaily(place, "forecast", forecastDates[0], forecastDates[forecastDates.length - 1]);
      daily?.time.forEach((d, i) => {
        const weather = toWeather(daily, i, true);
        if (weather) byDate.set(d, weather);
      });
    }

    if (archiveDates.length > 0) {
      const shifted = archiveDates.map(lastYear);
      const daily = await fetchDaily(place, "archive", shifted[0], shifted[shifted.length - 1]);
      if (daily) {
        archiveDates.forEach((d, idx) => {
          const i = daily.time.indexOf(shifted[idx]);
          const weather = i >= 0 ? toWeather(daily, i, false) : null;
          if (weather) byDate.set(d, weather);
        });
      }
    }

    return dates.flatMap((d) => {
      const weather = byDate.get(d);
      return weather ? [{ ...weather, date: d }] : [];
    });
  } catch (error) {
    console.error("Weather lookup failed:", error);
    return [];
  }
}

export async function getWeather(city?: string, date?: string): Promise<Weather | null> {
  if (!city || !date) return null;
  const [day] = await getTripWeather(city, date, date);
  if (!day) return null;
  const { date: _date, ...weather } = day;
  return weather;
}