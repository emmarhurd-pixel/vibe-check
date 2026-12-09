"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getCloset, SLOTS, type ClosetItem } from "../closet";
import { saveOutfit } from "../saved-outfits";
import { formatDate, uniquePieceColors } from "../format";
import { infoUrl, mapsUrl, shopLinks } from "../shop-links";
import type { Piece } from "../themes";
import type { DayWeather } from "../weather";
import type { Activity, DayAction } from "../trip-ai";
import ColorStory from "../ColorStory";
import LoadingLook from "../results/LoadingLook";

type TripPiece = { id: string; name: string; slot: string; color: string; tags?: string[] };
type TripDay = {
  date: string;
  weather: DayWeather | null;
  activities: Activity[];
  pieceIds: string[];
  note: string;
};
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
type DayResult = {
  activities: Activity[];
  pieceIds: string[];
  note: string;
  source: "ai" | "backup";
};
type Draft = { title: string; time: string };

const SLOT_ORDER = SLOTS.map((s) => s.key as string);
const MULTI_SLOTS = ["tops", "outerwear", "accessories"];

const toPiece = (p: TripPiece): Piece => ({
  name: p.name,
  color: p.color,
  slot: p.slot as Piece["slot"],
});

const slotLabel = (slot: string) => SLOTS.find((s) => s.key === slot)?.label ?? slot;

function weekday(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function missingPieces(pieces: Piece[]): string[] {
  const slots = new Set(pieces.map((p) => p.slot));
  const hasOnePiece = pieces.some((p) => /(dress|jumpsuit|romper|overall)/i.test(p.name));
  const missing: string[] = [];
  if (!slots.has("tops")) missing.push("a top");
  if (!slots.has("bottoms") && !hasOnePiece) missing.push("bottoms");
  if (!slots.has("shoes")) missing.push("shoes");
  return missing;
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
  const [days, setDays] = useState<TripDay[]>([]);
  const [failed, setFailed] = useState(false);
  const [savedDays, setSavedDays] = useState<number[]>([]);
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [editingDay, setEditingDay] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});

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
        if (cancelled) return;
        setResult(data);
        setDays(data.days);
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
    setDays([]);
    setFailed(false);
    setSavedDays([]);
    setDrafts({});
    setEditingDay(null);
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
  const lastDay = days[days.length - 1]?.date ?? end;

  // Every piece a day is allowed to use: your closet, or the trip's suggested pieces
  const pool: TripPiece[] = result.fromCloset
    ? closet.map((item) => ({ id: item.id, name: item.name, slot: item.slot, color: item.color, tags: item.tags }))
    : result.capsule.map((p) => ({ ...p, tags: [] }));
  const byId = new Map(pool.map((p) => [p.id, p]));

  // The packing list is whatever the current days actually use
  const wornCount = new Map<string, number>();
  days.forEach((day) => day.pieceIds.forEach((id) => wornCount.set(id, (wornCount.get(id) ?? 0) + 1)));
  const packing = pool
    .filter((p) => wornCount.has(p.id))
    .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

  const dayPieces = (day: TripDay): Piece[] =>
    day.pieceIds
      .map((id) => byId.get(id))
      .filter((p): p is TripPiece => Boolean(p))
      .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
      .map(toPiece);

  // Every outfit of the trip, so colors worn more often take up more of the color story
  const everythingWorn = days.flatMap(dayPieces);

  // ---------- Changing one day with the AI ----------

  async function updateDay(index: number, action: DayAction, activities: Activity[]) {
    const day = days[index];
    setBusyDay(index);
    setEditingDay(null);
    try {
      const res = await fetch("/api/trip/day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination,
          date: day.date,
          weather: day.weather,
          plans,
          style,
          vibe,
          idea,
          activities,
          action,
          pool: pool.map((p) => ({ ...p, tags: p.tags ?? [] })),
        }),
      });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data: DayResult = await res.json();

      if (action.type === "swap" && data.source === "backup") {
        window.alert("Couldn't find a replacement right now. Try again in a moment.");
        return;
      }

      setDays((current) =>
        current.map((d, i) =>
          i === index
            ? {
                ...d,
                activities: data.activities,
                pieceIds: data.pieceIds.length > 0 ? data.pieceIds : d.pieceIds,
                note: data.note || d.note,
              }
            : d
        )
      );
      setSavedDays((s) => s.filter((n) => n !== index));
    } catch (error) {
      console.error(error);
      window.alert("Couldn't update that day. Please try again.");
    } finally {
      setBusyDay(null);
    }
  }

  function swapActivity(dayIndex: number, activityIndex: number) {
    updateDay(dayIndex, { type: "swap", index: activityIndex }, days[dayIndex].activities);
  }

  function removeActivity(dayIndex: number, activityIndex: number) {
    const remaining = days[dayIndex].activities.filter((_, j) => j !== activityIndex);
    setDays((current) => current.map((d, i) => (i === dayIndex ? { ...d, activities: remaining } : d)));
    updateDay(dayIndex, { type: "replan" }, remaining);
  }

  function addActivity(e: FormEvent<HTMLFormElement>, dayIndex: number) {
    e.preventDefault();
    const draft = drafts[dayIndex];
    const title = draft?.title.trim();
    if (!title) return;
    updateDay(dayIndex, { type: "add", title, time: draft.time || undefined }, days[dayIndex].activities);
    setDrafts((current) => ({ ...current, [dayIndex]: { title: "", time: "" } }));
  }

  function setDraft(dayIndex: number, changes: Partial<Draft>) {
    setDrafts((current) => ({
      ...current,
      [dayIndex]: { ...(current[dayIndex] ?? { title: "", time: "" }), ...changes },
    }));
  }

  // ---------- Changing one day's outfit by hand ----------

  function togglePiece(dayIndex: number, piece: TripPiece) {
    setDays((current) =>
      current.map((d, i) => {
        if (i !== dayIndex) return d;
        const isOn = d.pieceIds.includes(piece.id);
        let pieceIds: string[];
        if (isOn) {
          pieceIds = d.pieceIds.filter((id) => id !== piece.id);
        } else if (MULTI_SLOTS.includes(piece.slot)) {
          pieceIds = [...d.pieceIds, piece.id];
        } else {
          pieceIds = [...d.pieceIds.filter((id) => byId.get(id)?.slot !== piece.slot), piece.id];
        }
        return { ...d, pieceIds, note: "Styled by you." };
      })
    );
    setSavedDays((s) => s.filter((n) => n !== dayIndex));
  }

  async function handleSave(index: number) {
    const day = days[index];
    const pieces = dayPieces(day);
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
        pieces,
        palette: uniquePieceColors(pieces).map((g) => g.color),
        items: day.activities.map((a) => `${a.time ? `${a.time} · ` : ""}${a.title}`),
        searches: result!.fromCloset ? [] : [`${destination} travel outfit`],
      });
      setSavedDays((s) => [...s, index]);
    } catch (error) {
      console.error(error);
      window.alert("Couldn't save that outfit. Please try again.");
    }
  }

  const inputClass = "rounded-lg border bg-transparent px-3 py-2 text-sm";

  return (
    <div className="min-h-screen" style={{ backgroundColor: background, color: text }}>
      <main className="mx-auto max-w-md p-6 lg:max-w-6xl lg:p-10">
        <div className="lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start lg:gap-10">
          {/* ---------- Left column on computers: overview + packing list ---------- */}
          <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:pr-2">
            <h1 className="text-4xl font-bold" style={{ color: accent }}>
              Trip to {destination}
            </h1>
            <p className="mt-2 opacity-80">
              {formatDate(start)} to {formatDate(lastDay)} · {days.length} day{days.length === 1 ? "" : "s"}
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
                The AI stylist was busy, so this plan came from our backup stylist. Add activities to each
                day and the outfits will update.
              </p>
            )}

            {/* Color story of everything you'll wear */}
            {everythingWorn.length > 0 && (
              <section className="mt-8">
                <ColorStory pieces={everythingWorn} text={text} />
              </section>
            )}

            {/* Packing list */}
            <section className="mt-8 rounded-xl border-2 p-4" style={{ borderColor: accent }}>
              <h2 className="text-lg font-semibold">
                Pack these {packing.length} piece{packing.length === 1 ? "" : "s"}
              </h2>
              <p className="mt-1 text-sm opacity-80">
                {result.fromCloset ? "All from your closet." : "Suggested pieces that remix across the trip."}
              </p>

              {SLOTS.map((s) => {
                const inSlot = packing.filter((p) => p.slot === s.key);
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
          </aside>

          {/* ---------- Right column on computers: the days ---------- */}
          <section className="mt-10 lg:mt-0">
            <h2 className="text-xl font-semibold">Day by day</h2>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {days.map((day, i) => {
                const pieces = dayPieces(day);
                const missing = missingPieces(pieces);
                const w = day.weather;
                const busy = busyDay === i;
                const anyBusy = busyDay !== null;
                const editing = editingDay === i;
                const draft = drafts[i] ?? { title: "", time: "" };

                return (
                  <article
                    key={day.date}
                    className={`rounded-xl p-4 transition-opacity ${busy ? "opacity-60" : ""}`}
                    style={{ border: `1px solid ${editing ? accent : hairline}` }}
                    aria-busy={busy}
                  >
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
                    {busy && <p className="mt-2 text-sm font-medium">Updating this day...</p>}

                    {/* The plan */}
                    <p className="mt-4 text-[10px] uppercase tracking-[0.25em] opacity-60">The plan</p>
                    {day.activities.length === 0 ? (
                      <p className="mt-2 text-sm opacity-70">No activities yet. Add your own below.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {day.activities.map((a, j) => (
                          <li
                            key={`${a.time}-${a.title}`}
                            className="rounded-lg p-3"
                            style={{ border: `1px solid ${faintBorder}` }}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1">
                                <p className="text-sm">
                                  {a.time && <span className="font-semibold">{a.time} · </span>}
                                  {a.title}
                                </p>
                                <p className="mt-0.5 text-xs opacity-70">
                                  {formatMinutes(a.minutes)} · {a.dress}
                                  {a.outdoors ? " · outdoors" : ""}
                                </p>
                                {a.note && <p className="mt-1 text-xs opacity-80">{a.note}</p>}
                                <p className="mt-1 flex gap-3 text-xs">
                                  <a
                                    href={mapsUrl(a.place, destination)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="underline"
                                    style={{ color: accent }}
                                  >
                                    Map ↗
                                  </a>
                                  <a
                                    href={infoUrl(`${a.title} ${destination}`)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="underline"
                                    style={{ color: accent }}
                                  >
                                    Info ↗
                                  </a>
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => swapActivity(i, j)}
                                  disabled={anyBusy}
                                  className="underline disabled:opacity-40"
                                >
                                  Swap
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeActivity(i, j)}
                                  disabled={anyBusy}
                                  aria-label={`Remove ${a.title}`}
                                  className="underline opacity-70 disabled:opacity-40"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    <form onSubmit={(e) => addActivity(e, i)} className="mt-3 flex flex-wrap gap-2">
                      <input
                        value={draft.title}
                        onChange={(e) => setDraft(i, { title: e.target.value })}
                        placeholder="Add your own, e.g. Fado show"
                        maxLength={80}
                        aria-label={`Add an activity to day ${i + 1}`}
                        className={`${inputClass} min-w-0 flex-1`}
                        style={{ borderColor: faintBorder }}
                      />
                      <input
                        type="time"
                        value={draft.time}
                        onChange={(e) => setDraft(i, { time: e.target.value })}
                        aria-label="Time (optional)"
                        className={inputClass}
                        style={{ borderColor: faintBorder }}
                      />
                      <button
                        type="submit"
                        disabled={anyBusy || !draft.title.trim()}
                        className="rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40"
                        style={{ backgroundColor: accent, color: background }}
                      >
                        Add
                      </button>
                    </form>

                    {/* The outfit */}
                    <p className="mt-5 text-[10px] uppercase tracking-[0.25em] opacity-60">The outfit</p>
                    {day.note && <p className="mt-2 text-sm italic opacity-90">{day.note}</p>}

                    {pieces.length > 0 && (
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
                      </>
                    )}

                    {missing.length > 0 && (
                      <p className="mt-3 text-xs opacity-80">Heads up: this outfit has no {missing.join(" or ")}.</p>
                    )}

                    {/* Editing the outfit by hand */}
                    {editing && (
                      <div className="mt-4 rounded-lg p-3" style={{ border: `1px solid ${faintBorder}` }}>
                        <p className="text-sm">Tap pieces to add or remove them.</p>
                        {SLOTS.map((s) => {
                          const inSlot = pool.filter((p) => p.slot === s.key);
                          if (inSlot.length === 0) return null;
                          return (
                            <div key={s.key} className="mt-3">
                              <p className="text-[11px] uppercase tracking-[0.2em] opacity-70">
                                {s.label} · {MULTI_SLOTS.includes(s.key) ? "pick any" : "pick one"}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                {inSlot.map((piece) => {
                                  const on = day.pieceIds.includes(piece.id);
                                  return (
                                    <button
                                      key={piece.id}
                                      type="button"
                                      onClick={() => togglePiece(i, piece)}
                                      aria-pressed={on}
                                      className="flex items-center gap-2 rounded-full border-2 px-3 py-1 text-xs"
                                      style={{ borderColor: on ? accent : faintBorder }}
                                    >
                                      <span
                                        className="h-3 w-3 shrink-0 rounded-full border"
                                        style={{ backgroundColor: piece.color, borderColor: faintBorder }}
                                      />
                                      {piece.name}
                                      {on && <span style={{ color: accent }}>✓</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                        <p className="mt-3 text-xs opacity-70">
                          Changing this day&apos;s activities later will have the AI re-plan the outfit.
                        </p>
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setEditingDay(editing ? null : i)}
                        disabled={anyBusy}
                        className="rounded-full border-2 px-4 py-1.5 text-sm font-medium disabled:opacity-40"
                        style={{ borderColor: accent, color: accent }}
                      >
                        {editing ? "Done" : "Edit outfit"}
                      </button>
                      {pieces.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSave(i)}
                          disabled={savedDays.includes(i) || anyBusy}
                          className="rounded-full px-4 py-1.5 text-sm font-semibold disabled:opacity-60"
                          style={{ backgroundColor: accent, color: background }}
                        >
                          {savedDays.includes(i) ? "Saved ✓" : "Save this day"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>

        {/* Actions */}
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={newRound}
            disabled={busyDay !== null}
            className="rounded-full border-2 px-4 py-2 font-medium disabled:opacity-40"
            style={{ borderColor: accent, color: accent }}
          >
            ↻ Shuffle the whole trip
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