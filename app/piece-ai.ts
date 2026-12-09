import { Type, type Schema } from "@google/genai";
import { askAI } from "./ai";
import { fixColor } from "./color-names";
import type { Slot } from "./closet";
import type { DayWeather } from "./weather";

export type SuggestRequest = {
  destination: string;
  style?: string;
  vibe?: string;
  idea?: string;
  weather: DayWeather | null;
  activities: { title: string; dress: string; outdoors: boolean }[];
  slot: Slot;
  current: { name: string; color: string };
  outfit: { name: string; color: string; slot: string }[];
  avoid: string[];
};

export type SuggestedPiece = { name: string; color: string; slot: Slot };

const HEX = /^#[0-9a-fA-F]{6}$/;

const SLOT_WORDS: Record<Slot, string> = {
  tops: "top",
  bottoms: "bottom (pants, jeans, shorts, or a skirt)",
  outerwear: "piece of outerwear",
  shoes: "pair of shoes",
  accessories: "accessory",
};

const groqSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    color: { type: "string" },
  },
  required: ["name", "color"],
  additionalProperties: false,
};

const geminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    color: { type: Type.STRING },
  },
  required: ["name", "color"],
};

function buildPrompt(req: SuggestRequest): string {
  const weatherText = req.weather
    ? `${req.weather.description}, high ${req.weather.high}°F, low ${req.weather.low}°F${
        req.weather.rainChance != null ? `, ${req.weather.rainChance}% chance of rain` : ""
      }`
    : "unknown";

  const activities = req.activities.length
    ? req.activities.map((a) => `- ${a.title} (${a.dress}${a.outdoors ? ", outdoors" : ""})`).join("\n")
    : "none planned";

  const outfit = req.outfit.length
    ? req.outfit.map((p) => `- ${p.slot}: ${p.name} (${p.color})`).join("\n")
    : "nothing else yet";

  return `You are a travel stylist. Suggest ONE ${SLOT_WORDS[req.slot]} to replace "${req.current.name}" in this outfit.

Destination: ${req.destination}
Weather: ${weatherText}
Clothing style: ${req.style || "No preference"}
Personal vibe: ${req.vibe || "none given"}
${req.idea ? `Outfit idea to keep in mind: "${req.idea}"` : ""}

The day's activities:
${activities}

The rest of the outfit:
${outfit}

Do NOT suggest any of these, which the user already has: ${req.avoid.join("; ") || "none"}.

The new piece must suit the activities and the weather and look good with the rest of the outfit.
Return a short, specific name that includes its color, like "Olive suede loafers",
and its main color as a 6-digit hex code that matches the color in the name.`;
}

export async function suggestPiece(req: SuggestRequest): Promise<SuggestedPiece | null> {
  if (process.env.USE_MOCK_AI === "true") return null;
  const avoid = new Set(req.avoid.map((n) => n.toLowerCase()));

  try {
    return await askAI(
      buildPrompt(req),
      { name: "trip_piece", groq: groqSchema, gemini: geminiSchema },
      (data) => {
        const raw = data as { name: string; color: string };
        const name = String(raw?.name ?? "").trim().slice(0, 80);
        if (!name) throw new Error("AI suggested no piece");
        if (avoid.has(name.toLowerCase())) throw new Error("AI repeated a piece the user already has");
        return {
          name,
          color: fixColor(name, HEX.test(raw.color) ? raw.color : "#8C8C8C"),
          slot: req.slot,
        };
      }
    );
  } catch (error) {
    console.error("Piece suggestion failed:", error);
    return null;
  }
}