import { Type, type Schema } from "@google/genai";
import { askAI } from "./ai";
import { fonts, defaultTheme, type Theme, type Wardrobe } from "./themes";
import { fixWardrobe } from "./color-names";
import type { Weather } from "./weather";

const cache = new Map<string, Theme>();

type EventInfo = {
  type?: string;
  name?: string;
  date?: string;
  city?: string;
  venue?: string;
  style?: string;
  vibe?: string;
  idea?: string;
  weather?: Weather | null;
  attempt?: number;
};

type RawTheme = {
  background: string;
  text: string;
  accent: string;
  palette: string[];
  font: string;
  items: string[];
  searches: string[];
  wardrobe: Wardrobe;
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const SLOTS: (keyof Wardrobe)[] = ["tops", "bottoms", "outerwear", "shoes", "accessories"];

// ---------- The prompt ----------

function buildPrompt(event: EventInfo): string {
  const weatherText = event.weather
    ? `${event.weather.description}, high ${event.weather.high}°F, low ${event.weather.low}°F${
        event.weather.rainChance != null ? `, ${event.weather.rainChance}% chance of rain` : ""
      }`
    : "unknown";

  const attemptText = event.attempt
    ? `This is attempt #${event.attempt + 1}. Give a noticeably different take, with a new palette and different pieces.`
    : "";

  const ideaText = event.idea
    ? `The user already has an outfit idea in mind, so build on it instead of starting from scratch:
"${event.idea}"
Keep the key pieces, colors, and references they described, include those pieces among the wardrobe options,
and expand the idea with pieces that complete it. If they reference a character, performer, or show,
draw on that character's signature look while still fitting the event and the weather.
If their idea sets the colors, the palette should follow it.`
    : "";

  return `You are a fashion stylist creating an outfit theme for this event:
Event type: ${event.type}
Event name: ${event.name}
Date: ${event.date}
City: ${event.city}
Venue: ${event.venue}
Clothing style: ${event.style}
Personal vibe: ${event.vibe || "none given"}
Weather: ${weatherText}
${attemptText}
${ideaText}

If the venue is outdoors, the outfit must suit the weather. If it's indoors,
still plan for getting there, like a coat or umbrella when needed.
The wardrobe options should all mix and match with each other and fit the palette,
and tops and outerwear should work layered together.

Base the colors and vibe on the event itself, such as a show's set and costume design,
an artist's or fandom's signature colors, or the occasion's dress code.
The text color must be easy to read on the background color.
All colors must be 6-digit hex codes like #A1B2C3.
Each wardrobe piece's hex must match the color in its name. A "sage green" piece needs a sage green hex, never a blue one.

Return:
- background, text, accent: hex colors for the page
- palette: exactly 5 hex colors for the outfit palette
- font: the font that best fits the vibe, one of:
  inter (clean, modern, minimal), playfair (elegant, romantic, theatrical),
  spaceGrotesk (edgy, bold, techy, concert energy), cinzel (classical, regal, dramatic, mythological),
  quicksand (soft, cute, playful)
- items: 5 to 7 specific clothing pieces and accessories
- searches: 3 short search terms for full outfit photos, like "burgundy slip dress street style"
- wardrobe: 2 to 3 options each for tops, bottoms, outerwear, shoes, and accessories,
  each with a short name like "Rust silk camisole" and its main color as a hex code`;
}

// ---------- Checking the AI's answer ----------

function toTheme(data: unknown): Theme {
  const raw = data as RawTheme;
  const valid =
    raw &&
    HEX.test(raw.background) &&
    HEX.test(raw.text) &&
    HEX.test(raw.accent) &&
    Array.isArray(raw.palette) &&
    Array.isArray(raw.items) &&
    Array.isArray(raw.searches) &&
    raw.wardrobe &&
    SLOTS.every((slot) => Array.isArray(raw.wardrobe[slot]));

  if (!valid) throw new Error("AI answer was missing pieces of the theme");

  const font = fonts[raw.font as keyof typeof fonts] ?? fonts.inter;

  return {
    background: raw.background,
    text: raw.text,
    accent: raw.accent,
    palette: raw.palette.filter((color) => HEX.test(color)),
    fontClass: font.className,
    items: raw.items,
    searches: raw.searches,
    wardrobe: fixWardrobe(raw.wardrobe),
  };
}

// ---------- Schemas ----------

const pieceJson = {
  type: "array",
  items: {
    type: "object",
    properties: {
      name: { type: "string" },
      color: { type: "string" },
    },
    required: ["name", "color"],
    additionalProperties: false,
  },
};

const groqSchema = {
  type: "object",
  properties: {
    background: { type: "string" },
    text: { type: "string" },
    accent: { type: "string" },
    palette: { type: "array", items: { type: "string" } },
    font: { type: "string", enum: Object.keys(fonts) },
    items: { type: "array", items: { type: "string" } },
    searches: { type: "array", items: { type: "string" } },
    wardrobe: {
      type: "object",
      properties: {
        tops: pieceJson,
        bottoms: pieceJson,
        outerwear: pieceJson,
        shoes: pieceJson,
        accessories: pieceJson,
      },
      required: ["tops", "bottoms", "outerwear", "shoes", "accessories"],
      additionalProperties: false,
    },
  },
  required: ["background", "text", "accent", "palette", "font", "items", "searches", "wardrobe"],
  additionalProperties: false,
};

const pieceList: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      color: { type: Type.STRING },
    },
    required: ["name", "color"],
  },
};

const geminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    background: { type: Type.STRING },
    text: { type: Type.STRING },
    accent: { type: Type.STRING },
    palette: { type: Type.ARRAY, items: { type: Type.STRING } },
    font: { type: Type.STRING, enum: Object.keys(fonts) },
    items: { type: Type.ARRAY, items: { type: Type.STRING } },
    searches: { type: Type.ARRAY, items: { type: Type.STRING } },
    wardrobe: {
      type: Type.OBJECT,
      properties: {
        tops: pieceList,
        bottoms: pieceList,
        outerwear: pieceList,
        shoes: pieceList,
        accessories: pieceList,
      },
      required: ["tops", "bottoms", "outerwear", "shoes", "accessories"],
    },
  },
  required: ["background", "text", "accent", "palette", "font", "items", "searches", "wardrobe"],
};

// ---------- What the rest of the app uses ----------

export async function generateTheme(event: EventInfo): Promise<Theme> {
  if (!event.name) return defaultTheme;
  if (process.env.USE_MOCK_AI === "true") return defaultTheme;

  const cacheKey = JSON.stringify(event);
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  try {
    const theme = await askAI(
      buildPrompt(event),
      { name: "outfit_theme", groq: groqSchema, gemini: geminiSchema },
      toTheme
    );
    cache.set(cacheKey, theme);
    return theme;
  } catch (error) {
    console.error("Theme generation failed:", error);
    return defaultTheme;
  }
}