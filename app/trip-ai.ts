import { Type, type Schema } from "@google/genai";
import { askAI } from "./ai";
import type { DayWeather } from "./weather";
import type { Slot } from "./closet";
import { backupLooks, cleanLook, DEFAULT_COLORS, type ClosetPiece } from "./closet-ai";
import { fixColor } from "./color-names";
import { defaultTheme } from "./themes";
import { uniquePieceColors } from "./format";

// ---------- Types ----------

export const DRESS_LEVELS = ["casual", "active", "smart casual", "dressy"] as const;
export type DressLevel = (typeof DRESS_LEVELS)[number];

export type Activity = {
  time: string;
  title: string;
  place: string;
  minutes: number;
  dress: DressLevel;
  outdoors: boolean;
  note: string;
};

export type TripDay = {
  date: string;
  weather: DayWeather | null;
  activities: Activity[];
  pieceIds: string[];
  note: string;
};

export type TripResult = {
  background: string;
  text: string;
  accent: string;
  palette: string[];
  summary: string;
  capsule: ClosetPiece[];
  days: TripDay[];
  extras: string[];
  fromCloset: boolean;
  source: "ai" | "backup";
};

type TripContext = {
  destination: string;
  plans?: string;
  style?: string;
  vibe?: string;
  idea?: string;
};

type TripRequest = TripContext & {
  dates: string[];
  weather: DayWeather[];
  attempt?: number;
  closet: ClosetPiece[];
};

export type DayAction =
  | { type: "swap"; index: number }
  | { type: "add"; title: string; time?: string }
  | { type: "replan" };

type DayRequest = TripContext & {
  date: string;
  weather: DayWeather | null;
  activities: Activity[];
  action: DayAction;
  pool: ClosetPiece[];
};

export type DayResult = {
  activities: Activity[];
  pieceIds: string[];
  note: string;
  source: "ai" | "backup";
};

type RawTrip = {
  background: string;
  text: string;
  accent: string;
  palette: string[];
  summary: string;
  capsule: { id: string; slot: string; name: string; color: string }[];
  days: { activities: unknown; pieceIds: string[]; note: string }[];
  extras: string[];
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const SLOT_NAMES: Slot[] = ["tops", "bottoms", "outerwear", "shoes", "accessories"];
const MAX_CAPSULE = 16;
const MAX_ACTIVITIES = 5;

// ---------- Schemas ----------

const activityJson = {
  type: "object",
  properties: {
    time: { type: "string" },
    title: { type: "string" },
    place: { type: "string" },
    minutes: { type: "integer" },
    dress: { type: "string", enum: [...DRESS_LEVELS] },
    outdoors: { type: "boolean" },
    note: { type: "string" },
  },
  required: ["time", "title", "place", "minutes", "dress", "outdoors", "note"],
  additionalProperties: false,
};

const activityGemini: Schema = {
  type: Type.OBJECT,
  properties: {
    time: { type: Type.STRING },
    title: { type: Type.STRING },
    place: { type: Type.STRING },
    minutes: { type: Type.INTEGER },
    dress: { type: Type.STRING, enum: [...DRESS_LEVELS] },
    outdoors: { type: Type.BOOLEAN },
    note: { type: Type.STRING },
  },
  required: ["time", "title", "place", "minutes", "dress", "outdoors", "note"],
};

const tripGroqSchema = {
  type: "object",
  properties: {
    background: { type: "string" },
    text: { type: "string" },
    accent: { type: "string" },
    palette: { type: "array", items: { type: "string" } },
    summary: { type: "string" },
    capsule: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          slot: { type: "string", enum: SLOT_NAMES },
          name: { type: "string" },
          color: { type: "string" },
        },
        required: ["id", "slot", "name", "color"],
        additionalProperties: false,
      },
    },
    days: {
      type: "array",
      items: {
        type: "object",
        properties: {
          activities: { type: "array", items: activityJson },
          pieceIds: { type: "array", items: { type: "string" } },
          note: { type: "string" },
        },
        required: ["activities", "pieceIds", "note"],
        additionalProperties: false,
      },
    },
    extras: { type: "array", items: { type: "string" } },
  },
  required: ["background", "text", "accent", "palette", "summary", "capsule", "days", "extras"],
  additionalProperties: false,
};

const tripGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    background: { type: Type.STRING },
    text: { type: Type.STRING },
    accent: { type: Type.STRING },
    palette: { type: Type.ARRAY, items: { type: Type.STRING } },
    summary: { type: Type.STRING },
    capsule: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          slot: { type: Type.STRING, enum: SLOT_NAMES },
          name: { type: Type.STRING },
          color: { type: Type.STRING },
        },
        required: ["id", "slot", "name", "color"],
      },
    },
    days: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          activities: { type: Type.ARRAY, items: activityGemini },
          pieceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          note: { type: Type.STRING },
        },
        required: ["activities", "pieceIds", "note"],
      },
    },
    extras: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["background", "text", "accent", "palette", "summary", "capsule", "days", "extras"],
};

const dayGroqSchema = {
  type: "object",
  properties: {
    activities: { type: "array", items: activityJson },
    pieceIds: { type: "array", items: { type: "string" } },
    note: { type: "string" },
  },
  required: ["activities", "pieceIds", "note"],
  additionalProperties: false,
};

const dayGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    activities: { type: Type.ARRAY, items: activityGemini },
    pieceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
    note: { type: Type.STRING },
  },
  required: ["activities", "pieceIds", "note"],
};

// ---------- Activities ----------

function timeToMinutes(time: string): number | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(time.trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const ampm = match[3]?.toLowerCase();
  if (ampm === "pm" && hours < 12) hours += 12;
  if (ampm === "am" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function toDisplayTime(time: string): string {
  const total = timeToMinutes(time);
  if (total === null) return time.trim().slice(0, 10);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const ampm = hours >= 12 ? "PM" : "AM";
  const hours12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours12}:${String(minutes).padStart(2, "0")} ${ampm}`;
}

export function cleanActivities(list: unknown): Activity[] {
  if (!Array.isArray(list)) return [];

  const activities: Activity[] = list.flatMap((item) => {
    const raw = (item ?? {}) as Partial<Activity>;
    const title = String(raw.title ?? "").trim().slice(0, 80);
    if (!title) return [];
    const dress = DRESS_LEVELS.includes(raw.dress as DressLevel) ? (raw.dress as DressLevel) : "casual";
    return [
      {
        time: toDisplayTime(String(raw.time ?? "")),
        title,
        place: String(raw.place ?? "").trim().slice(0, 80) || title,
        minutes: Math.min(600, Math.max(15, Math.round(Number(raw.minutes) || 60))),
        dress,
        outdoors: Boolean(raw.outdoors),
        note: String(raw.note ?? "").trim().slice(0, 160),
      },
    ];
  });

  return activities
    .map((a, i) => ({ a, i, t: timeToMinutes(a.time) ?? Infinity }))
    .sort((x, y) => x.t - y.t || x.i - y.i)
    .map(({ a }) => a)
    .slice(0, MAX_ACTIVITIES);
}

function activitiesText(activities: Activity[]): string {
  if (activities.length === 0) return "none";
  return activities
    .map(
      (a) =>
        `- ${a.time || "anytime"}: ${a.title} at ${a.place} (${a.minutes} min, ${a.dress}${a.outdoors ? ", outdoors" : ""})`
    )
    .join("\n");
}

// ---------- Helpers ----------

function weatherLine(w: DayWeather | null): string {
  if (!w) return "unknown";
  return `${w.description}, high ${w.high}°F, low ${w.low}°F${
    w.rainChance != null ? `, ${w.rainChance}% chance of rain` : ""
  }`;
}

function weatherFor(req: TripRequest, date: string): DayWeather | null {
  return req.weather.find((w) => w.date === date) ?? null;
}

function capsuleFromDays(days: TripDay[], pool: Map<string, ClosetPiece>): ClosetPiece[] {
  const used = new Set(days.flatMap((d) => d.pieceIds));
  return [...pool.values()]
    .filter((p) => used.has(p.id))
    .sort((a, b) => SLOT_NAMES.indexOf(a.slot) - SLOT_NAMES.indexOf(b.slot));
}

function paletteFrom(capsule: ClosetPiece[]): string[] {
  return uniquePieceColors(capsule).map((g) => g.color).slice(0, 5);
}

function defaultPool(): ClosetPiece[] {
  return SLOT_NAMES.flatMap((slot) =>
    defaultTheme.wardrobe[slot].map((p, i) => ({
      id: `d-${slot}-${i}`,
      name: p.name,
      slot,
      color: p.color,
      tags: [],
    }))
  );
}

function backupExtras(weather: DayWeather[]): string[] {
  const extras: string[] = [];
  if (weather.some((w) => (w.rainChance ?? 0) >= 40 || /rain|drizzle|thunder|shower/i.test(w.description))) {
    extras.push("Compact umbrella");
  }
  if (weather.some((w) => w.high >= 78)) extras.push("Sunglasses", "Sunscreen");
  if (weather.some((w) => w.low <= 40)) extras.push("Warm gloves");
  return extras;
}

function poolLines(pool: ClosetPiece[], shortIds: string[]): string {
  return pool
    .map((p, i) => `${shortIds[i]} | ${p.slot} | ${p.name} | ${p.color} | ${p.tags.join(", ") || "-"}`)
    .join("\n");
}

const OUTFIT_RULES = `- Each outfit needs at least one top, one bottom (unless a top is a dress or jumpsuit), and one pair of shoes.
  Add outerwear on cool, cold, windy, or rainy days, and 0 to 2 accessories.
- Plan each outfit around that day's activities: the dressiest activity sets how polished the outfit is,
  and long walks or outdoor activities need comfortable shoes and weather-ready layers.`;

// ---------- Backup stylist (no AI) ----------

function backupPlan(req: TripRequest, poolList: ClosetPiece[]): TripResult {
  const pool = new Map(poolList.map((p) => [p.id, p]));
  const days: TripDay[] = req.dates.map((date, i) => {
    const weather = weatherFor(req, date);
    const look = backupLooks(poolList, weather, (req.attempt ?? 0) + i)[0];
    return {
      date,
      weather,
      activities: [],
      pieceIds: look?.pieceIds ?? [],
      note: look ? "A simple, weather-ready combo." : "",
    };
  });
  const capsule = capsuleFromDays(days, pool);

  return {
    ...DEFAULT_COLORS,
    palette: paletteFrom(capsule),
    summary: "A simple capsule from our backup stylist, planned around each day's weather.",
    capsule,
    days,
    extras: backupExtras(req.weather),
    fromCloset: req.closet.length > 0,
    source: "backup",
  };
}

// ---------- Planning a whole trip ----------

function buildTripPrompt(req: TripRequest, shortIds: string[]): string {
  const fromCloset = req.closet.length > 0;
  const first = req.dates[0];
  const last = req.dates[req.dates.length - 1];

  const weatherList = req.dates
    .map((d, i) => `Day ${i + 1} (${d}): ${weatherLine(weatherFor(req, d))}`)
    .join("\n");

  const ideaText = req.idea
    ? `The user has an outfit idea to build the trip's look around:
"${req.idea}"
Keep its key pieces, colors, and references, and expand it into the capsule.`
    : "";

  const attemptText = req.attempt
    ? `This is attempt #${req.attempt + 1}. Choose a noticeably different capsule, activities, and daily combinations.`
    : "";

  const closetText = fromCloset
    ? `Closet (id | type | name | color | tags):
${poolLines(req.closet, shortIds)}

Choose the capsule ONLY from these closet ids and never invent pieces.
In capsule, copy each chosen piece's id, type, name, and color exactly. Use those same ids in each day's pieceIds.`
    : `The user is not packing from their own closet, so invent the capsule pieces.
Give each piece a short id like c1, c2, a type (tops, bottoms, outerwear, shoes, or accessories),
a specific name like "Navy linen button-up", and its main color as a 6-digit hex code that matches
the color in its name. Use at most ${MAX_CAPSULE} pieces, and use those ids in each day's pieceIds.`;

  return `You are a travel stylist planning a trip's activities and outfits.

Destination: ${req.destination}
Trip: ${req.dates.length} days, ${first} to ${last}
Plans: ${req.plans || "none given"}
Clothing style: ${req.style || "No preference"}
Personal vibe: ${req.vibe || "none given"}
${ideaText}
${attemptText}

Daily weather:
${weatherList}

${closetText}

Rules:
- Return exactly ${req.dates.length} days, in the same order as the daily weather list.
- For each day, plan 2 to 4 activities in time order that fit the destination, the plans, and that day's weather.
  Each activity has a time like "10:00 AM", a title, a real place name someone could search on a map,
  minutes (how long it takes), a dress level (casual, active, smart casual, or dressy),
  whether it's mostly outdoors, and a short note.
- Build a small capsule wardrobe that remixes across the whole trip, so the user packs as little as possible.
- Plan one outfit per day from the capsule.
${OUTFIT_RULES}
- Repeat bottoms, shoes, and outerwear across days, and vary tops and accessories so each day feels different.
- Each day's note: one short sentence on why the outfit works for that day's activities and weather.
- summary: 1 to 2 sentences describing the trip's overall look.
- extras: up to 5 non-clothing things worth packing for this trip and weather, like an umbrella or sunglasses.
- palette: exactly 5 hex colors for the trip's look.
- background, text, accent: 6-digit hex page colors with text that is easy to read on the background.`;
}

function toTripResult(data: unknown, req: TripRequest, shortToReal: Map<string, string>): TripResult {
  const raw = data as RawTrip;
  if (!raw || !Array.isArray(raw.capsule) || !Array.isArray(raw.days)) {
    throw new Error("AI answer was missing the capsule or the days");
  }
  const fromCloset = req.closet.length > 0;

  // The pieces each day is allowed to use
  const pool = new Map<string, ClosetPiece>();
  let toRealId: (id: string) => string;

  if (fromCloset) {
    req.closet.forEach((p) => pool.set(p.id, p));
    toRealId = (id) => shortToReal.get(id) ?? "";
  } else {
    for (const piece of raw.capsule) {
      if (pool.size >= MAX_CAPSULE) break;
      const id = String(piece?.id ?? "").trim();
      const name = String(piece?.name ?? "").trim().slice(0, 80);
      const slot = piece?.slot as Slot;
      if (!id || !name || pool.has(id) || !SLOT_NAMES.includes(slot)) continue;
      const color = fixColor(name, HEX.test(piece.color) ? piece.color : "#8C8C8C");
      pool.set(id, { id, name, slot, color, tags: [] });
    }
    toRealId = (id) => id;
  }

  const poolList = [...pool.values()];

  const days: TripDay[] = req.dates.map((date, i) => {
    const weather = weatherFor(req, date);
    const rawDay = raw.days[i];
    let pieceIds = cleanLook((rawDay?.pieceIds ?? []).map(toRealId), pool);
    let note = String(rawDay?.note ?? "").slice(0, 200);

    if (pieceIds.length === 0) {
      pieceIds = backupLooks(poolList, weather, (req.attempt ?? 0) + i)[0]?.pieceIds ?? [];
      note = note || "A simple, weather-ready combo from your trip pieces.";
    }
    return { date, weather, activities: cleanActivities(rawDay?.activities), pieceIds, note };
  });

  if (days.every((d) => d.pieceIds.length === 0)) throw new Error("AI planned no valid outfits");

  const capsule = capsuleFromDays(days, pool);
  const palette = Array.isArray(raw.palette) ? raw.palette.filter((c) => HEX.test(c)).slice(0, 5) : [];

  return {
    background: HEX.test(raw.background) ? raw.background : DEFAULT_COLORS.background,
    text: HEX.test(raw.text) ? raw.text : DEFAULT_COLORS.text,
    accent: HEX.test(raw.accent) ? raw.accent : DEFAULT_COLORS.accent,
    palette: palette.length >= 3 ? palette : paletteFrom(capsule),
    summary: String(raw.summary ?? "").slice(0, 300),
    capsule,
    days,
    extras: Array.isArray(raw.extras)
      ? raw.extras.filter((e) => typeof e === "string").map((e) => e.slice(0, 60)).slice(0, 5)
      : [],
    fromCloset,
    source: "ai",
  };
}

export async function planTrip(req: TripRequest): Promise<TripResult> {
  const fromCloset = req.closet.length > 0;
  const shortIds = req.closet.map((_, i) => `p${i + 1}`);
  const shortToReal = new Map(shortIds.map((s, i) => [s, req.closet[i].id]));
  const fallbackPool = fromCloset ? req.closet : defaultPool();

  if (process.env.USE_MOCK_AI === "true") return backupPlan(req, fallbackPool);

  try {
    return await askAI(
      buildTripPrompt(req, shortIds),
      { name: "trip_plan", groq: tripGroqSchema, gemini: tripGeminiSchema },
      (data) => toTripResult(data, req, shortToReal)
    );
  } catch (error) {
    console.error("Trip planning failed:", error);
    return backupPlan(req, fallbackPool);
  }
}

// ---------- Updating one day ----------

function buildDayPrompt(req: DayRequest, shortIds: string[]): string {
  const action = req.action;
  const actionText =
    action.type === "swap"
      ? `The user declined this activity: "${req.activities[action.index]?.title}".
Replace it, in roughly the same time slot, with a different suggestion that fits the destination,
the plans, and the weather. Keep every other activity exactly as it is.`
      : action.type === "add"
        ? `The user wants to add their own activity: "${action.title}"${action.time ? ` at ${action.time}` : ""}.
Add it to the day and fill in a realistic place, duration, dress level, outdoors flag, and short note${
            action.time ? "" : ", and choose a sensible time"
          }. Keep every other activity exactly as it is.`
        : "The user edited the day's activities. Keep the activities exactly as they are.";

  const ideaText = req.idea ? `Outfit idea to keep in mind: "${req.idea}"` : "";

  return `You are a travel stylist updating one day of a trip.

Destination: ${req.destination}
Date: ${req.date}
Weather: ${weatherLine(req.weather)}
Trip plans: ${req.plans || "none given"}
Clothing style: ${req.style || "No preference"}
Personal vibe: ${req.vibe || "none given"}
${ideaText}

Current activities:
${activitiesText(req.activities)}

${actionText}

Then choose the day's outfit ONLY from these pieces (id | type | name | color | tags):
${poolLines(req.pool, shortIds)}

Rules:
- Use only ids from the list above. Never invent pieces.
${OUTFIT_RULES}
- Return the full, updated list of activities in time order, the outfit's pieceIds, and a note:
  one short sentence on why the outfit works for the day's activities and weather.`;
}

export async function replanDay(req: DayRequest): Promise<DayResult> {
  const shortIds = req.pool.map((_, i) => `p${i + 1}`);
  const shortToReal = new Map(shortIds.map((s, i) => [s, req.pool[i].id]));
  const byId = new Map(req.pool.map((p) => [p.id, p]));

  const userActivity = (): Activity[] =>
    req.action.type === "add"
      ? cleanActivities([
          {
            time: req.action.time ?? "",
            title: req.action.title,
            place: req.action.title,
            minutes: 60,
            dress: "casual",
            outdoors: false,
            note: "",
          },
        ])
      : [];

  const backup = (): DayResult => {
    const look = backupLooks(req.pool, req.weather, 0)[0];
    return {
      activities: cleanActivities([...req.activities, ...userActivity()]),
      pieceIds: look?.pieceIds ?? [],
      note: look ? "A simple, weather-ready combo from your trip pieces." : "",
      source: "backup",
    };
  };

  if (process.env.USE_MOCK_AI === "true") return backup();

  try {
    return await askAI(
      buildDayPrompt(req, shortIds),
      { name: "trip_day", groq: dayGroqSchema, gemini: dayGeminiSchema },
      (data) => {
        const raw = data as { activities: unknown; pieceIds: string[]; note: string };
        let activities = cleanActivities(raw?.activities);

        if (req.activities.length > 0 && activities.length === 0) {
          throw new Error("AI dropped the day's activities");
        }

        if (req.action.type === "swap") {
          const declined = req.activities[req.action.index]?.title.toLowerCase();
          if (activities.some((a) => a.title.toLowerCase() === declined)) {
            throw new Error("AI kept the declined activity");
          }
        }

        if (req.action.type === "add") {
          const wanted = req.action.title.toLowerCase();
          const included = activities.some((a) => {
            const title = a.title.toLowerCase();
            return title.includes(wanted) || wanted.includes(title);
          });
          if (!included) activities = cleanActivities([...activities, ...userActivity()]);
        }

        const pieceIds = cleanLook(
          (raw?.pieceIds ?? []).map((s) => shortToReal.get(s) ?? ""),
          byId
        );
        if (pieceIds.length === 0) throw new Error("AI picked no valid outfit");

        return {
          activities,
          pieceIds,
          note: String(raw?.note ?? "").slice(0, 200),
          source: "ai" as const,
        };
      }
    );
  } catch (error) {
    console.error("Day update failed:", error);
    return backup();
  }
}