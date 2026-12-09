import { Type, type Schema } from "@google/genai";
import { askAI } from "./ai";
import type { DayWeather } from "./weather";
import type { Slot } from "./closet";
import { backupLooks, cleanLook, DEFAULT_COLORS, type ClosetPiece } from "./closet-ai";
import { fixColor } from "./color-names";
import { defaultTheme } from "./themes";
import { uniquePieceColors } from "./format";

export type TripDay = { date: string; weather: DayWeather | null; pieceIds: string[]; note: string };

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

type TripRequest = {
  destination: string;
  dates: string[];
  weather: DayWeather[];
  plans?: string;
  style?: string;
  vibe?: string;
  idea?: string;
  attempt?: number;
  closet: ClosetPiece[];
};

type RawTrip = {
  background: string;
  text: string;
  accent: string;
  palette: string[];
  summary: string;
  capsule: { id: string; slot: string; name: string; color: string }[];
  days: { pieceIds: string[]; note: string }[];
  extras: string[];
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const SLOT_NAMES: Slot[] = ["tops", "bottoms", "outerwear", "shoes", "accessories"];
const MAX_CAPSULE = 16;

// ---------- Schemas ----------

const groqSchema = {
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
          pieceIds: { type: "array", items: { type: "string" } },
          note: { type: "string" },
        },
        required: ["pieceIds", "note"],
        additionalProperties: false,
      },
    },
    extras: { type: "array", items: { type: "string" } },
  },
  required: ["background", "text", "accent", "palette", "summary", "capsule", "days", "extras"],
  additionalProperties: false,
};

const geminiSchema: Schema = {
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
          pieceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          note: { type: Type.STRING },
        },
        required: ["pieceIds", "note"],
      },
    },
    extras: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["background", "text", "accent", "palette", "summary", "capsule", "days", "extras"],
};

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

// ---------- Backup stylist (no AI) ----------

function backupPlan(req: TripRequest, poolList: ClosetPiece[]): TripResult {
  const pool = new Map(poolList.map((p) => [p.id, p]));
  const days: TripDay[] = req.dates.map((date, i) => {
    const weather = weatherFor(req, date);
    const look = backupLooks(poolList, weather, (req.attempt ?? 0) + i)[0];
    return {
      date,
      weather,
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

// ---------- The AI request ----------

function buildPrompt(req: TripRequest, shortIds: string[]): string {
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
    ? `This is attempt #${req.attempt + 1}. Choose a noticeably different capsule and daily combinations.`
    : "";

  const closetText = fromCloset
    ? `Closet (id | type | name | color | tags):
${req.closet
  .map((p, i) => `${shortIds[i]} | ${p.slot} | ${p.name} | ${p.color} | ${p.tags.join(", ") || "-"}`)
  .join("\n")}

Choose the capsule ONLY from these closet ids and never invent pieces.
In capsule, copy each chosen piece's id, type, name, and color exactly. Use those same ids in each day's pieceIds.`
    : `The user is not packing from their own closet, so invent the capsule pieces.
Give each piece a short id like c1, c2, a type (tops, bottoms, outerwear, shoes, or accessories),
a specific name like "Navy linen button-up", and its main color as a 6-digit hex code that matches
the color in its name. Use at most ${MAX_CAPSULE} pieces, and use those ids in each day's pieceIds.`;

  return `You are a travel stylist planning outfits for a trip.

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
- Build a small capsule wardrobe that remixes across the whole trip, so the user packs as little as possible.
- Return exactly ${req.dates.length} days, in the same order as the daily weather list, one outfit per day.
- Each day needs at least one top, one bottom (unless a top is a dress or jumpsuit), and one pair of shoes.
  Add outerwear on cool, cold, windy, or rainy days, and 0 to 2 accessories.
- Repeat bottoms, shoes, and outerwear across days, and vary tops and accessories so each day feels different.
- Each day's note: one short sentence on why that outfit works for that day's weather and plans.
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
    return { date, weather, pieceIds, note };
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

// ---------- What the rest of the app uses ----------

export async function planTrip(req: TripRequest): Promise<TripResult> {
  const fromCloset = req.closet.length > 0;
  const shortIds = req.closet.map((_, i) => `p${i + 1}`);
  const shortToReal = new Map(shortIds.map((s, i) => [s, req.closet[i].id]));
  const fallbackPool = fromCloset ? req.closet : defaultPool();

  if (process.env.USE_MOCK_AI === "true") return backupPlan(req, fallbackPool);

  try {
    return await askAI(
      buildPrompt(req, shortIds),
      { name: "trip_plan", groq: groqSchema, gemini: geminiSchema },
      (data) => toTripResult(data, req, shortToReal)
    );
  } catch (error) {
    console.error("Trip planning failed:", error);
    return backupPlan(req, fallbackPool);
  }
}