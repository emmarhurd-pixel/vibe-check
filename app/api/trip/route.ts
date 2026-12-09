import { NextResponse } from "next/server";
import { datesBetween, getTripWeather } from "../../weather";
import { planTrip } from "../../trip-ai";
import type { ClosetPiece } from "../../closet-ai";

const SLOTS = ["tops", "bottoms", "outerwear", "shoes", "accessories"];
const MAX_ITEMS = 60;
const MAX_DAYS = 10;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  const start = text(body.start, 10);
  const end = text(body.end, 10);

  if (!destination || !start || !end || !DATE.test(start) || !DATE.test(end) || end < start) {
    return NextResponse.json({ error: "Please give a destination and valid trip dates" }, { status: 400 });
  }

  const dates = datesBetween(start, end, MAX_DAYS);
  const trimmed = datesBetween(start, end, 366).length > dates.length;

  const closet: ClosetPiece[] = (Array.isArray(body.closet) ? body.closet : [])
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

  const weather = await getTripWeather(destination, dates[0], dates[dates.length - 1]);

  const result = await planTrip({
    destination,
    dates,
    weather,
    plans: text(body.plans),
    style: text(body.style),
    vibe: text(body.vibe),
    idea: text(body.idea, 300),
    attempt: Number(body.attempt) || 0,
    closet,
  });

  return NextResponse.json({ ...result, trimmed });
}