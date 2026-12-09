import { NextResponse } from "next/server";
import { suggestPiece } from "../../../piece-ai";
import type { Slot } from "../../../closet";
import type { DayWeather } from "../../../weather";

const SLOTS = ["tops", "bottoms", "outerwear", "shoes", "accessories"];

function cleanWeather(value: unknown): DayWeather | null {
  const raw = value as Partial<DayWeather> | null;
  if (!raw || typeof raw.high !== "number" || typeof raw.low !== "number") return null;
  return {
    date: String(raw.date ?? "").slice(0, 10),
    high: Math.round(raw.high),
    low: Math.round(raw.low),
    description: String(raw.description ?? "").slice(0, 40),
    rainChance: typeof raw.rainChance === "number" ? raw.rainChance : undefined,
    isForecast: Boolean(raw.isForecast),
  };
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const text = (value: unknown, max = 200) =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

  const destination = text(body.destination, 100);
  const slot = body.slot as Slot;
  const current = (body.current ?? {}) as { name?: unknown; color?: unknown };
  const currentName = text(current.name, 80);

  if (!destination || !SLOTS.includes(slot) || !currentName) {
    return NextResponse.json({ error: "Missing destination, piece type, or current piece" }, { status: 400 });
  }

  const outfit = (Array.isArray(body.outfit) ? body.outfit : [])
    .slice(0, 10)
    .map((p: { name?: unknown; color?: unknown; slot?: unknown }) => ({
      name: String(p?.name ?? "").slice(0, 80),
      color: String(p?.color ?? "").slice(0, 7),
      slot: String(p?.slot ?? "").slice(0, 20),
    }))
    .filter((p: { name: string }) => p.name);

  const activities = (Array.isArray(body.activities) ? body.activities : [])
    .slice(0, 5)
    .map((a: { title?: unknown; dress?: unknown; outdoors?: unknown }) => ({
      title: String(a?.title ?? "").slice(0, 80),
      dress: String(a?.dress ?? "casual").slice(0, 20),
      outdoors: Boolean(a?.outdoors),
    }))
    .filter((a: { title: string }) => a.title);

  const avoid = (Array.isArray(body.avoid) ? body.avoid : [])
    .filter((n: unknown) => typeof n === "string")
    .slice(0, 30)
    .map((n: string) => n.slice(0, 80));

  const piece = await suggestPiece({
    destination,
    style: text(body.style),
    vibe: text(body.vibe),
    idea: text(body.idea, 300),
    weather: cleanWeather(body.weather),
    activities,
    slot,
    current: { name: currentName, color: String(current.color ?? "").slice(0, 7) },
    outfit,
    avoid,
  });

  if (!piece) {
    return NextResponse.json({ error: "No suggestion right now" }, { status: 503 });
  }
  return NextResponse.json({ piece });
}