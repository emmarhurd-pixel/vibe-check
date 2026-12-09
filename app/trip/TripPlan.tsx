"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getCloset, SLOTS, type ClosetItem } from "../closet";
import { saveOutfit } from "../saved-outfits";
import { formatDate, sortLightToDark } from "../format";
import { shopLinks } from "../shop-links";
import type { Piece } from "../themes";
import type { DayWeather } from "../weather";
import ColorStory from "../ColorStory";
import LoadingLook from "../results/LoadingLook";

type TripPiece = { id: string; name: string; slot: string; color: string };
type TripDay = { date: string; weather: DayWeather | null; pieceIds: string[]; note: string };
type Result = {
  background: string;
  text: string;
  accent: string;
  palette: string[];
  summary: string;
  capsule: TripPiece[];
  days: TripDay[];
  extras: string[];
  fromCloset: boolean;
  source: "ai" | "backup";
  trimmed?: boolean;
};

const toPiece = (p: TripPiece): Piece => ({
  name: p.name,
  color: p.color,
  slot: p.slot as Piece["slot"],
});

const slotLabel = (slot: string) => SLOTS.find((s) => s.key === slot)?.label ?? slot;

function weekday(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}

export default function TripPlan() {
  const params = useSearchParams();
  const destination = (params.get("destination") ?? "").trim();
  const start = params.get("start") ?? "";
  const end = params.get("end") ?? "";
  const plans = (params.get("plans") ?? "").trim();
  const style = params.get("style") ?? "";
  const vibe = params.get("vibe") ?? "";
  const idea = (params.get("idea") ?? "").trim().slice(0, 300);
  const useCloset = params.get("closet") === "1";

  const [closet, setCloset] = useState<ClosetItem[] | null>(useCloset ? null : []);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const [savedDays, setSavedDays] = useState<number[]>([]);

  useEffect(() => {
    if (useCloset) getCloset().then(setCloset);
  }, [useCloset]);

  useEffect(() => {
    if (closet === null) return;
    if (useCloset && closet.length === 0) return;
    let cancelled = false;

    fetch("/api/trip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        destination,
        start,
        end,
        plans,
        style,
        vibe,
        idea,
        attempt: round,
        closet: closet.map((item) => ({
          id: item.id,
          name: item.name,
          slot: item.slot,
          color: item.color,
          tags: item.tags,
        })),
      }),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);
        return res.json();
      })
      .then((data: Result) => {
        if (!cancelled) setResult(data);
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [closet, round, useCloset, destination, start, end, plans, style, vibe, idea]);

  function newRound() {
    setResult(null);
    setFailed(false);
    setSavedDays([]);
    setRound((r) => r + 1);
  }

  if (closet === null) return <LoadingLook />;

  if (useCloset && closet.length === 0) {
    const withoutCloset = new URLSearchParams(params.toString());
    withoutCloset.delete("closet");
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-3xl font-bold">Your closet is empty</h1>
        <p className="mt-2 text-sm text-gray-500">
          Add the pieces you own to pack from your closet, or let Vibe Check suggest pieces instead.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link href="/closet" className="underline">
            Go to My closet →
          </Link>
          <Link href={`/trip?${withoutCloset}`} className="underline">
            Plan with suggested pieces →
          </Link>
        </div>
      </main>
    );
  }

  if (failed) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-3xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-sm text-gray-500">
          We couldn&apos;t plan this trip just now. Check that the destination and dates look right.
        </p>
        <div className="mt-6 flex gap-4">
          <button type="button" onClick={newRound} className="underline">
            Try again
          </button>
          <Link href="/" className="underline">
            ← Start over
          </Link>
        </div>
      </main>
    );
  }

  if (!result) return <LoadingLook />;

  const { background, text, accent } = result;
  const hairline = `color-mix(in srgb, ${text} 20%, transparent)`;
  const faintBorder = `color-mix(in srgb, ${text} 25%, transparent)`;
  const palette = sortLightToDark(result.palette);
  const byId = new Map(result.capsule.map((p) => [p.id, p]));
  const lastDay = result.days[result.days.length - 1]?.date ?? end;

  const wornCount = new Map<string, number>();
  result.days.forEach((day) =>
    day.pieceIds.forEach((id) => wornCount.set(id, (wornCount.get(id) ?? 0) + 1))
  );

  const dayPieces = (day: TripDay): Piece[] =>
    day.pieceIds
      .map((id) => byId.get(id))
      .filter((p): p is TripPiece => Boolean(p))
      .map(toPiece);

  async function handleSave(index: number) {
    const day = result!.days[index];
    try {
      await saveOutfit({
        eventName: `${destination} trip · Day ${index + 1}`,
        eventType: "Trip",
        date: day.date,
        city: destination,
        venue: "",
        style,
        vibe,
        accent,
        background,
        text,
        pieces: dayPieces(day),
        palette: result!.palette,
        items: [],
        searches: result!.fromCloset ? [] : [`${destination} travel outfit`],
      });
      setSavedDays((s) => [...s, index]);
    } catch (error) {
      console.error(error);
      window.alert("Couldn't save that outfit. Please try again.");
    }
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: background, color: text }}>
      <main className="mx-auto max-w-md p-6">
        {/* Header */}
        <h1 className="text-4xl font-bold" style={{ color: accent }}>
          Trip to {destination}
        </h1>
        <p className="mt-2 opacity-80">
          {formatDate(start)} to {formatDate(lastDay)} · {result.days.length} day
          {result.days.length === 1 ? "" : "s"}
        </p>
        {plans && <p className="mt-1 text-sm opacity-80">Plans: {plans}</p>}
        {result.trimmed && (
          <p className="mt-2 text-sm opacity-80">
            Trips are planned up to 10 days, so this covers the first 10.
          </p>
        )}

        {idea && (
          <div className="mt-6 rounded-xl p-4" style={{ border: `1px solid ${hairline}` }}>
            <p className="text-[10px] uppercase tracking-[0.25em] opacity-60">Built around your idea</p>
            <p className="mt-2 italic">&ldquo;{idea}&rdquo;</p>
          </div>
        )}

        {result.summary && <p className="mt-6 italic opacity-90">{result.summary}</p>}

        {result.source === "backup" && (
          <p className="mt-4 text-sm opacity-80">
            The AI stylist was busy, so this plan came from our backup stylist.
          </p>
        )}

        {/* Palette */}
        {palette.length > 0 && (
          <section className="mt-8">
            <p className="text-[10px] uppercase tracking-[0.25em] opacity-60">The trip palette</p>
            <div
              className="mt-3 flex h-28 overflow-hidden rounded-xl"
              style={{ border: `1px solid ${hairline}` }}
            >
              {palette.map((color) => (
                <div key={color} className="flex-1" style={{ backgroundColor: color }} title={color} />
              ))}
            </div>
          </section>
        )}

        {/* Packing list */}
        <section className="mt-8 rounded-xl border-2 p-4" style={{ borderColor: accent }}>
          <h2 className="text-lg font-semibold">
            Pack these {result.capsule.length} piece{result.capsule.length === 1 ? "" : "s"}
          </h2>
          <p className="mt-1 text-sm opacity-80">
            {result.fromCloset ? "All from your closet." : "Suggested pieces that remix across the trip."}
          </p>

          {SLOTS.map((s) => {
            const inSlot = result.capsule.filter((p) => p.slot === s.key);
            if (inSlot.length === 0) return null;
            return (
              <div key={s.key} className="mt-4">
                <h3 className="text-[11px] uppercase tracking-[0.2em] opacity-70">{s.label}</h3>
                <ul className="mt-2 space-y-2 text-sm">
                  {inSlot.map((piece) => {
                    const count = wornCount.get(piece.id) ?? 0;
                    return (
                      <li key={piece.id} className="flex items-start gap-3">
                        <span
                          className="mt-1 h-3 w-3 shrink-0 rounded-full border"
                          style={{ backgroundColor: piece.color, borderColor: faintBorder }}
                        />
                        <div className="flex-1">
                          <p>
                            {piece.name}{" "}
                            <span className="text-xs opacity-60">
                              · worn {count} day{count === 1 ? "" : "s"}
                            </span>
                          </p>
                          {!result.fromCloset && (
                            <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                              {shopLinks(piece.name).map((link) => (
                                <a
                                  key={link.label}
                                  href={link.href}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="underline"
                                  style={{ color: accent }}
                                >
                                  {link.label} ↗
                                </a>
                              ))}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          {result.extras.length > 0 && (
            <div className="mt-5">
              <h3 className="text-[11px] uppercase tracking-[0.2em] opacity-70">Also bring</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {result.extras.map((extra) => (
                  <span
                    key={extra}
                    className="rounded-full px-3 py-1 text-sm"
                    style={{ border: `1px solid ${faintBorder}` }}
                  >
                    {extra}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Day by day */}
        <section className="mt-10">
          <h2 className="text-xl font-semibold">Day by day</h2>
          <div className="mt-4 flex flex-col gap-4">
            {result.days.map((day, i) => {
              const pieces = dayPieces(day);
              const w = day.weather;
              return (
                <article key={day.date} className="rounded-xl p-4" style={{ border: `1px solid ${hairline}` }}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold" style={{ color: accent }}>
                      Day {i + 1} · {weekday(day.date)} {formatDate(day.date)}
                    </h3>
                    {w && (
                      <span className="text-xs opacity-70">
                        {w.description}, {w.high}° / {w.low}°F
                        {w.isForecast
                          ? w.rainChance != null
                            ? ` · ${w.rainChance}% rain`
                            : ""
                          : " · typical"}
                      </span>
                    )}
                  </div>

                  {day.note && <p className="mt-2 text-sm italic opacity-90">{day.note}</p>}

                  {pieces.length > 0 ? (
                    <>
                      <div className="mt-3">
                        <ColorStory pieces={pieces} text={text} compact />
                      </div>
                      <ul className="mt-3 space-y-1.5 text-sm">
                        {pieces.map((piece) => (
                          <li key={piece.name} className="flex items-center gap-3">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full border"
                              style={{ backgroundColor: piece.color, borderColor: faintBorder }}
                            />
                            <span className="flex-1">{piece.name}</span>
                            <span className="text-xs uppercase tracking-widest opacity-50">
                              {slotLabel(piece.slot ?? "")}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => handleSave(i)}
                        disabled={savedDays.includes(i)}
                        className="mt-4 rounded-full px-4 py-1.5 text-sm font-semibold"
                        style={{ backgroundColor: accent, color: background }}
                      >
                        {savedDays.includes(i) ? "Saved ✓" : "Save this day"}
                      </button>
                    </>
                  ) : (
                    <p className="mt-2 text-sm opacity-70">
                      Not enough pieces to plan this day. Try adding more to your closet.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {/* Actions */}
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={newRound}
            className="rounded-full border-2 px-4 py-2 font-medium"
            style={{ borderColor: accent, color: accent }}
          >
            ↻ Shuffle
          </button>
          {result.fromCloset && (
            <Link href="/closet" className="underline">
              Edit my closet
            </Link>
          )}
          {savedDays.length > 0 && (
            <Link href="/outfits" className="underline">
              My outfits →
            </Link>
          )}
          <Link href="/" className="underline">
            ← Start over
          </Link>
        </div>
      </main>
    </div>
  );
}