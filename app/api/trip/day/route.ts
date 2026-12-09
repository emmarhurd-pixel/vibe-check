import { NextResponse } from "next/server";
import { cleanActivities, replanDay, type DayAction } from "../../../trip-ai";
import type { ClosetPiece } from "../../../closet-ai";
import type { DayWeather } from "../../../weather";

const SLOTS = ["tops", "bottoms", "outerwear", "shoes", "accessories"];
const MAX_ITEMS = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function cleanWeather(value: unknown, date: string): DayWeather | null {
  const raw = value as Partial<DayWeather> | null;
  if (!raw || typeof raw.high !== "number" || typeof raw.low !== "number") return null;
  return {
    date,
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
  const date = text(body.date, 10);
  if (!destination || !date || !DATE.test(date)) {
    return NextResponse.json({ error: "Missing destination or date" }, { status: 400 });
  }

  const pool: ClosetPiece[] = (Array.isArray(body.pool) ? body.pool : [])
    .filter(
      (p: ClosetPiece) =>
        p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        typeof p.color === "string" &&
        SLOTS.includes(p.slot)
    )
    .slice(0, MAX_ITEMS)
    .map((p: ClosetPiece) => ({
      id: p.id,
      name: p.name.slice(0, 80),
      slot: p.slot,
      color: p.color,
      tags: Array.isArray(p.tags) ? p.tags.filter((t: unknown) => typeof t === "string").slice(0, 8) : [],
    }));

  if (pool.length === 0) {
    return NextResponse.json({ error: "No pieces to plan with" }, { status: 400 });
  }

  const activities = cleanActivities(body.activities);

  const rawAction = (body.action ?? {}) as Record<string, unknown>;
  let action: DayAction;
  if (rawAction.type === "swap" && Number.isInteger(rawAction.index)) {
    const index = rawAction.index as number;
    if (index < 0 || index >= activities.length) {
      return NextResponse.json({ error: "That activity doesn't exist" }, { status: 400 });
    }
    action = { type: "swap", index };
  } else if (rawAction.type === "add" && typeof rawAction.title === "string" && rawAction.title.trim()) {
    action = {
      type: "add",
      title: rawAction.title.trim().slice(0, 80),
      time: typeof rawAction.time === "string" && rawAction.time ? rawAction.time.slice(0, 10) : undefined,
    };
  } else {
    action = { type: "replan" };
  }

  const result = await replanDay({
    destination,
    date,
    weather: cleanWeather(body.weather, date),
    plans: text(body.plans),
    style: text(body.style),
    vibe: text(body.vibe),
    idea: text(body.idea, 300),
    activities,
    action,
    pool,
  });

  return NextResponse.json(result);
}