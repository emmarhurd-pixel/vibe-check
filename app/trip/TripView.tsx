"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { getCloset, SLOTS, type ClosetItem } from "../closet";
import { saveOutfit } from "../saved-outfits";
import { saveTrip, type SavedTrip } from "../saved-trips";
import { buildPrepTasks, newPrep, type PrepState } from "../prep-list";
import { formatDate, uniquePieceColors } from "../format";
import { infoUrl, mapsUrl, shopLinks } from "../shop-links";
import { colorFromName } from "../color-names";
import type { Piece } from "../themes";
import type { DayWeather } from "../weather";
import type { Activity, DayAction, DressLevel } from "../trip-ai";
import ColorStory from "../ColorStory";
import LoadingLook from "../results/LoadingLook";
import PrepChecklist from "./PrepChecklist";

export type TripRequest = {
  destination: string;
  start: string;
  end: string;
  plans: string;
  style: string;
  vibe: string;
  idea: string;
  useCloset: boolean;
};

type Props = { request: TripRequest; initial?: SavedTrip };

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
type ActivityDraft = {
  time24: string;
  title: string;
  place: string;
  minutes: number;
  dress: DressLevel;
  outdoors: boolean;
  note: string;
};

const SLOT_ORDER = SLOTS.map((s) => s.key as string);
const MULTI_SLOTS = ["tops", "outerwear", "accessories"];
const DRESS_OPTIONS: DressLevel[] = ["casual", "active", "smart casual", "dressy"];

const toPiece = (p: TripPiece): Piece => ({
  name: p.name,
  color: p.color,
  slot: p.slot as Piece["slot"],
});

const slotLabel = (slot: string) => SLOTS.find((s) => s.key === slot)?.label ?? slot;

function resultFromSaved(trip: SavedTrip): Result {
  return {
    background: trip.background,
    text: trip.text,
    accent: trip.accent,
    summary: trip.summary,
    capsule: trip.fromCloset ? [] : trip.pieces,
    days: trip.days,
    extras: trip.extras,
    fromCloset: trip.fromCloset,
    source: "ai",
  };
}

function weekday(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}

function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

// "2:30 PM" -> "14:30" for the time picker, and back again
function to24h(time: string): string {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time.trim());
  if (!match) return "";
  let hours = Number(match[1]) % 12;
  if (match[3].toUpperCase() === "PM") hours += 12;
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

function from24h(value: string): string {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const hours12 = h % 12 === 0 ? 12 : h % 12;
  return `${hours12}:${String(m).padStart(2, "0")} ${ampm}`;
}

function minutesOfDay(time: string): number {
  const value = to24h(time);
  if (!value) return Infinity;
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function sortActivities(list: Activity[]): Activity[] {
  return list
    .map((a, i) => ({ a, i }))
    .sort((x, y) => minutesOfDay(x.a.time) - minutesOfDay(y.a.time) || x.i - y.i)
    .map(({ a }) => a);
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

export default function TripView({ request, initial }: Props) {
  const { destination, start, end, plans, style, vibe, idea, useCloset } = request;

  const [closet, setCloset] = useState<ClosetItem[] | null>(useCloset ? null : []);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Result | null>(initial ? resultFromSaved(initial) : null);
  const [days, setDays] = useState<TripDay[]>(initial?.days ?? []);
  const [extraPieces, setExtraPieces] = useState<TripPiece[]>(initial?.fromCloset ? initial.pieces : []);
  const [failed, setFailed] = useState(false);
  const [savedDays, setSavedDays] = useState<number[]>([]);
  const [busyDay, setBusyDay] = useState<number | null>(null);
  const [editingDay, setEditingDay] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});

  const [swapping, setSwapping] = useState<{ day: number; pieceId: string } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [customPiece, setCustomPiece] = useState({ name: "", color: "#888888", colorTouched: false });

  const [editingActivity, setEditingActivity] = useState<{ day: number; index: number } | null>(null);
  const [activityDraft, setActivityDraft] = useState<ActivityDraft | null>(null);

  const [savedTripId, setSavedTripId] = useState<string | null>(initial?.id ?? null);
  const [tripSaved, setTripSaved] = useState(Boolean(initial));
  const [savingTrip, setSavingTrip] = useState(false);

  const [prep, setPrep] = useState<PrepState>(() => initial?.checklist ?? newPrep());

  useEffect(() => {
    if (useCloset) getCloset().then(setCloset);
  }, [useCloset]);

  useEffect(() => {
    if (initial && round === 0) return; // a saved trip doesn't need planning until you shuffle it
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
  }, [initial, closet, round, useCloset, destination, start, end, plans, style, vibe, idea]);

  function newRound() {
    setResult(null);
    setDays([]);
    setExtraPieces([]);
    setFailed(false);
    setSavedDays([]);
    setDrafts({});
    setEditingDay(null);
    setSwapping(null);
    setEditingActivity(null);
    setTripSaved(false);
    setRound((r) => r + 1);
  }

  // Something about this day changed, so it (and the trip) needs saving again
  function changed(dayIndex: number) {
    setSavedDays((s) => s.filter((n) => n !== dayIndex));
    setTripSaved(false);
  }

  if (closet === null) return <LoadingLook />;

  if (!initial && useCloset && closet.length === 0) {
    const withoutCloset = new URLSearchParams();
    for (const [key, value] of Object.entries({ destination, start, end, plans, style, vibe, idea })) {
      if (value) withoutCloset.set(key, value);
    }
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
  const firstDay = days[0]?.date ?? start;
  const lastDay = days[days.length - 1]?.date ?? end;
  const anyBusy = busyDay !== null;

  // Every piece a day is allowed to use: your closet or the trip's pieces, plus anything added since
  const basePool: TripPiece[] = result.fromCloset
    ? closet.map((item) => ({ id: item.id, name: item.name, slot: item.slot, color: item.color, tags: item.tags }))
    : result.capsule.map((p) => ({ ...p, tags: [] }));
  const byId = new Map<string, TripPiece>();
  [...basePool, ...extraPieces].forEach((p) => {
    if (!byId.has(p.id)) byId.set(p.id, p);
  });
  const pool: TripPiece[] = [...byId.values()];

  // The packing list is whatever the current days actually use
  const wornCount = new Map<string, number>();
  days.forEach((day) => day.pieceIds.forEach((id) => wornCount.set(id, (wornCount.get(id) ?? 0) + 1)));
  const packing = pool
    .filter((p) => wornCount.has(p.id))
    .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

  // Closet pieces are already yours; anything else might still need buying
  const isClosetPiece = (p: TripPiece) =>
    result.fromCloset && !p.id.startsWith("own-") && !p.id.startsWith("new-");

  const dayTripPieces = (day: TripDay): TripPiece[] =>
    day.pieceIds
      .map((id) => byId.get(id))
      .filter((p): p is TripPiece => Boolean(p))
      .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));

  const dayPieces = (day: TripDay): Piece[] => dayTripPieces(day).map(toPiece);

  // Every outfit of the trip, so colors worn more often take up more of the color story
  const everythingWorn = days.flatMap(dayPieces);

  // The prep checklist is rebuilt from the trip as it is right now
  const prepTasks = buildPrepTasks({
    start: firstDay,
    days,
    packing: packing.map((p) => ({ id: p.id, name: p.name, needsGetting: !isClosetPiece(p) })),
    dayOneOutfit: days[0] ? dayTripPieces(days[0]).map((p) => p.name) : [],
    extras: result.extras,
    fromCloset: result.fromCloset,
    createdOn: prep.createdOn,
  });

  // ---------- Saving the whole trip ----------

  async function handleSaveTrip(checklist: PrepState = prep, quiet = false) {
    if (!quiet) setSavingTrip(true);
    try {
      const used = new Set(days.flatMap((d) => d.pieceIds));
      const extraIds = new Set(extraPieces.map((p) => p.id));
      const pieces = (result!.fromCloset ? pool.filter((p) => used.has(p.id) || extraIds.has(p.id)) : pool).map(
        ({ id, name, slot, color }) => ({ id, name, slot, color })
      );

      const id = await saveTrip(
        {
          destination,
          start,
          end,
          plans,
          style,
          vibe,
          idea,
          fromCloset: result!.fromCloset,
          background,
          text,
          accent,
          summary: result!.summary,
          extras: result!.extras,
          pieces,
          days,
          checklist,
        },
        savedTripId ?? undefined
      );
      setSavedTripId(id);
      setTripSaved(true);
    } catch (error) {
      console.error(error);
      setTripSaved(false);
      if (!quiet) window.alert("Couldn't save this trip. Please try again.");
    } finally {
      if (!quiet) setSavingTrip(false);
    }
  }

  // Checking off a task on a trip that's already saved saves it right away
  function updatePrep(next: PrepState) {
    setPrep(next);
    if (savedTripId && tripSaved) {
      handleSaveTrip(next, true);
    } else {
      setTripSaved(false);
    }
  }

  // ---------- Changing one day with the AI ----------

  async function updateDay(index: number, action: DayAction, activities: Activity[]) {
    const day = days[index];
    setBusyDay(index);
    setEditingDay(null);
    setSwapping(null);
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
      changed(index);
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
    changed(dayIndex);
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

  // ---------- Editing an activity by hand ----------

  function startEditActivity(dayIndex: number, activityIndex: number) {
    const a = days[dayIndex].activities[activityIndex];
    setEditingActivity({ day: dayIndex, index: activityIndex });
    setActivityDraft({
      time24: to24h(a.time),
      title: a.title,
      place: a.place,
      minutes: a.minutes,
      dress: a.dress,
      outdoors: a.outdoors,
      note: a.note,
    });
  }

  function applyActivityEdit(dayIndex: number, activityIndex: number): Activity[] | null {
    if (!activityDraft) return null;
    const old = days[dayIndex].activities[activityIndex];
    const title = activityDraft.title.trim().slice(0, 80) || old.title;
    const edited: Activity = {
      time: from24h(activityDraft.time24),
      title,
      place: activityDraft.place.trim().slice(0, 80) || title,
      minutes: Math.min(600, Math.max(15, Math.round(activityDraft.minutes) || 60)),
      dress: activityDraft.dress,
      outdoors: activityDraft.outdoors,
      note: activityDraft.note.trim().slice(0, 160),
    };
    const list = sortActivities(days[dayIndex].activities.map((a, j) => (j === activityIndex ? edited : a)));
    setDays((current) => current.map((d, i) => (i === dayIndex ? { ...d, activities: list } : d)));
    changed(dayIndex);
    setEditingActivity(null);
    setActivityDraft(null);
    return list;
  }

  function saveActivity(e: FormEvent<HTMLFormElement>, dayIndex: number, activityIndex: number) {
    e.preventDefault();
    applyActivityEdit(dayIndex, activityIndex);
  }

  function saveActivityAndRestyle(dayIndex: number, activityIndex: number) {
    const list = applyActivityEdit(dayIndex, activityIndex);
    if (list) updateDay(dayIndex, { type: "replan" }, list);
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
    changed(dayIndex);
  }

  function replacePiece(dayIndex: number, oldId: string, newId: string) {
    setDays((current) =>
      current.map((d, i) => {
        if (i !== dayIndex) return d;
        const pieceIds = d.pieceIds.includes(newId)
          ? d.pieceIds.filter((id) => id !== oldId)
          : d.pieceIds.map((id) => (id === oldId ? newId : id));
        return { ...d, pieceIds, note: "Styled by you." };
      })
    );
    changed(dayIndex);
    setSwapping(null);
  }

  function openSwap(dayIndex: number, pieceId: string) {
    const isOpen = swapping?.day === dayIndex && swapping.pieceId === pieceId;
    setSwapping(isOpen ? null : { day: dayIndex, pieceId });
    setCustomPiece({ name: "", color: "#888888", colorTouched: false });
  }

  async function suggestReplacement(dayIndex: number, piece: TripPiece) {
    const day = days[dayIndex];
    setSuggesting(true);
    try {
      const res = await fetch("/api/trip/piece", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination,
          style,
          vibe,
          idea,
          weather: day.weather,
          activities: day.activities.map((a) => ({ title: a.title, dress: a.dress, outdoors: a.outdoors })),
          slot: piece.slot,
          current: { name: piece.name, color: piece.color },
          outfit: dayTripPieces(day)
            .filter((p) => p.id !== piece.id)
            .map((p) => ({ name: p.name, color: p.color, slot: p.slot })),
          avoid: pool.filter((p) => p.slot === piece.slot).map((p) => p.name),
        }),
      });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data: { piece: { name: string; color: string; slot: string } } = await res.json();
      const newPiece: TripPiece = {
        id: `new-${Date.now()}`,
        name: data.piece.name,
        color: data.piece.color,
        slot: data.piece.slot,
        tags: [],
      };
      setExtraPieces((current) => [...current, newPiece]);
      replacePiece(dayIndex, piece.id, newPiece.id);
    } catch (error) {
      console.error(error);
      window.alert("Couldn't come up with a new piece right now. Try again in a moment.");
    } finally {
      setSuggesting(false);
    }
  }

  function addCustomPiece(e: FormEvent<HTMLFormElement>, dayIndex: number, piece: TripPiece) {
    e.preventDefault();
    const name = customPiece.name.trim().slice(0, 80);
    if (!name) return;
    const newPiece: TripPiece = {
      id: `own-${Date.now()}`,
      name,
      color: customPiece.color,
      slot: piece.slot,
      tags: [],
    };
    setExtraPieces((current) => [...current, newPiece]);
    replacePiece(dayIndex, piece.id, newPiece.id);
  }

  function updateCustomName(name: string) {
    setCustomPiece((current) => {
      const guess = current.colorTouched ? null : colorFromName(name);
      return { ...current, name, color: guess ?? current.color };
    });
  }

  async function handleSaveDay(index: number) {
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
              {formatDate(firstDay)} to {formatDate(lastDay)} · {days.length} day{days.length === 1 ? "" : "s"}
            </p>
            {plans && <p className="mt-1 text-sm opacity-80">Plans: {plans}</p>}
            {result.trimmed && (
              <p className="mt-2 text-sm opacity-80">
                Trips are planned up to 10 days, so this covers the first 10.
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleSaveTrip()}
                disabled={savingTrip || tripSaved || anyBusy}
                className="rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60"
                style={{ backgroundColor: accent, color: background }}
              >
                {savingTrip ? "Saving..." : tripSaved ? "Trip saved ✓" : savedTripId ? "Save changes" : "Save trip"}
              </button>
              {savedTripId && (
                <Link href="/trips" className="text-sm underline">
                  My trips →
                </Link>
              )}
            </div>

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
                {result.fromCloset ? "From your closet." : "Pieces that remix across the trip."}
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
                              {!isClosetPiece(piece) && (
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

          {/* ---------- Right column on computers: prep checklist + the days ---------- */}
          <section className="mt-10 lg:mt-0">
            <PrepChecklist
              tasks={prepTasks}
              prep={prep}
              onChange={updatePrep}
              start={firstDay}
              end={lastDay}
              accent={accent}
              text={text}
              background={background}
            />

            <h2 className="mt-10 text-xl font-semibold">Day by day</h2>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {days.map((day, i) => {
                const tripPieces = dayTripPieces(day);
                const pieces = tripPieces.map(toPiece);
                const missing = missingPieces(pieces);
                const w = day.weather;
                const busy = busyDay === i;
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

                    {/* ---------- The plan ---------- */}
                    <p className="mt-4 text-[10px] uppercase tracking-[0.25em] opacity-60">The plan</p>
                    {day.activities.length === 0 ? (
                      <p className="mt-2 text-sm opacity-70">No activities yet. Add your own below.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {day.activities.map((a, j) => {
                          const isEditing =
                            editingActivity?.day === i && editingActivity.index === j && activityDraft;

                          if (isEditing) {
                            return (
                              <li
                                key={`${j}-${a.title}`}
                                className="rounded-lg p-3"
                                style={{ border: `1px solid ${accent}` }}
                              >
                                <form onSubmit={(e) => saveActivity(e, i, j)} className="flex flex-col gap-2">
                                  <div className="flex gap-2">
                                    <input
                                      type="time"
                                      value={activityDraft.time24}
                                      onChange={(e) => setActivityDraft({ ...activityDraft, time24: e.target.value })}
                                      aria-label="Time"
                                      className={inputClass}
                                      style={{ borderColor: faintBorder }}
                                    />
                                    <input
                                      value={activityDraft.title}
                                      onChange={(e) => setActivityDraft({ ...activityDraft, title: e.target.value })}
                                      required
                                      maxLength={80}
                                      aria-label="Activity"
                                      className={`${inputClass} min-w-0 flex-1`}
                                      style={{ borderColor: faintBorder }}
                                    />
                                  </div>
                                  <input
                                    value={activityDraft.place}
                                    onChange={(e) => setActivityDraft({ ...activityDraft, place: e.target.value })}
                                    placeholder="Place (used for the map link)"
                                    maxLength={80}
                                    aria-label="Place"
                                    className={inputClass}
                                    style={{ borderColor: faintBorder }}
                                  />
                                  <div className="flex flex-wrap items-center gap-2 text-sm">
                                    <input
                                      type="number"
                                      min={15}
                                      max={600}
                                      step={15}
                                      value={activityDraft.minutes}
                                      onChange={(e) =>
                                        setActivityDraft({ ...activityDraft, minutes: Number(e.target.value) })
                                      }
                                      aria-label="Minutes"
                                      className={`${inputClass} w-24`}
                                      style={{ borderColor: faintBorder }}
                                    />
                                    <span className="opacity-70">min</span>
                                    <select
                                      value={activityDraft.dress}
                                      onChange={(e) =>
                                        setActivityDraft({ ...activityDraft, dress: e.target.value as DressLevel })
                                      }
                                      aria-label="Dress level"
                                      className={inputClass}
                                      style={{ borderColor: faintBorder }}
                                    >
                                      {DRESS_OPTIONS.map((d) => (
                                        <option key={d} value={d}>
                                          {d}
                                        </option>
                                      ))}
                                    </select>
                                    <label className="flex items-center gap-1.5">
                                      <input
                                        type="checkbox"
                                        checked={activityDraft.outdoors}
                                        onChange={(e) =>
                                          setActivityDraft({ ...activityDraft, outdoors: e.target.checked })
                                        }
                                      />
                                      Outdoors
                                    </label>
                                  </div>
                                  <textarea
                                    value={activityDraft.note}
                                    onChange={(e) => setActivityDraft({ ...activityDraft, note: e.target.value })}
                                    rows={2}
                                    maxLength={160}
                                    placeholder="Note (optional)"
                                    aria-label="Note"
                                    className={inputClass}
                                    style={{ borderColor: faintBorder }}
                                  />
                                  <div className="flex flex-wrap items-center gap-3 text-sm">
                                    <button
                                      type="submit"
                                      className="rounded-full px-3 py-1.5 font-semibold"
                                      style={{ backgroundColor: accent, color: background }}
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => saveActivityAndRestyle(i, j)}
                                      disabled={anyBusy}
                                      className="rounded-full border-2 px-3 py-1 font-medium disabled:opacity-40"
                                      style={{ borderColor: accent, color: accent }}
                                    >
                                      Save &amp; restyle outfit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingActivity(null);
                                        setActivityDraft(null);
                                      }}
                                      className="underline"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </form>
                              </li>
                            );
                          }

                          return (
                            <li
                              key={`${j}-${a.title}`}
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
                                    onClick={() => startEditActivity(i, j)}
                                    disabled={anyBusy}
                                    className="underline disabled:opacity-40"
                                  >
                                    Edit
                                  </button>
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
                          );
                        })}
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

                    {/* ---------- The outfit ---------- */}
                    <p className="mt-5 text-[10px] uppercase tracking-[0.25em] opacity-60">The outfit</p>
                    {day.note && <p className="mt-2 text-sm italic opacity-90">{day.note}</p>}

                    {pieces.length > 0 && (
                      <div className="mt-3">
                        <ColorStory pieces={pieces} text={text} compact />
                      </div>
                    )}

                    <ul className="mt-3 space-y-2 text-sm">
                      {tripPieces.map((piece) => {
                        const isSwapping = swapping?.day === i && swapping.pieceId === piece.id;
                        const alternatives = pool.filter(
                          (p) => p.slot === piece.slot && !day.pieceIds.includes(p.id)
                        );

                        return (
                          <li key={piece.id}>
                            <div className="flex items-center gap-3">
                              <span
                                className="h-3 w-3 shrink-0 rounded-full border"
                                style={{ backgroundColor: piece.color, borderColor: faintBorder }}
                              />
                              <span className="flex-1">{piece.name}</span>
                              <span className="text-xs uppercase tracking-widest opacity-50">
                                {slotLabel(piece.slot)}
                              </span>
                              <button
                                type="button"
                                onClick={() => openSwap(i, piece.id)}
                                disabled={anyBusy}
                                className="text-xs underline disabled:opacity-40"
                                style={{ color: accent }}
                              >
                                {isSwapping ? "Close" : "Swap"}
                              </button>
                            </div>

                            {isSwapping && (
                              <div className="mt-2 rounded-lg p-3" style={{ border: `1px solid ${faintBorder}` }}>
                                {alternatives.length > 0 ? (
                                  <>
                                    <p className="text-xs opacity-70">
                                      Swap for another piece from {slotLabel(piece.slot)}
                                    </p>
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      {alternatives.map((alt) => (
                                        <button
                                          key={alt.id}
                                          type="button"
                                          onClick={() => replacePiece(i, piece.id, alt.id)}
                                          className="flex items-center gap-2 rounded-full border px-3 py-1 text-xs"
                                          style={{ borderColor: faintBorder }}
                                        >
                                          <span
                                            className="h-3 w-3 shrink-0 rounded-full border"
                                            style={{ backgroundColor: alt.color, borderColor: faintBorder }}
                                          />
                                          {alt.name}
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                ) : (
                                  <p className="text-xs opacity-70">
                                    No other {slotLabel(piece.slot).toLowerCase()} in{" "}
                                    {result.fromCloset ? "your closet" : "this trip"} yet.
                                  </p>
                                )}

                                {result.fromCloset ? (
                                  <Link href="/closet" className="mt-3 inline-block text-xs underline">
                                    Add more to my closet →
                                  </Link>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => suggestReplacement(i, piece)}
                                      disabled={suggesting}
                                      className="mt-3 rounded-full border-2 px-3 py-1 text-xs font-medium disabled:opacity-40"
                                      style={{ borderColor: accent, color: accent }}
                                    >
                                      {suggesting ? "Thinking..." : "✨ Suggest a new one"}
                                    </button>
                                    <form
                                      onSubmit={(e) => addCustomPiece(e, i, piece)}
                                      className="mt-3 flex flex-wrap items-center gap-2"
                                    >
                                      <input
                                        value={customPiece.name}
                                        onChange={(e) => updateCustomName(e.target.value)}
                                        placeholder="Or add your own, e.g. white platform sneakers"
                                        maxLength={80}
                                        aria-label="Your own piece"
                                        className={`${inputClass} min-w-0 flex-1`}
                                        style={{ borderColor: faintBorder }}
                                      />
                                      <input
                                        type="color"
                                        value={customPiece.color}
                                        onChange={(e) =>
                                          setCustomPiece({ ...customPiece, color: e.target.value, colorTouched: true })
                                        }
                                        aria-label="Color"
                                        className="h-9 w-10 cursor-pointer rounded border bg-transparent"
                                        style={{ borderColor: faintBorder }}
                                      />
                                      <button
                                        type="submit"
                                        disabled={!customPiece.name.trim()}
                                        className="rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40"
                                        style={{ backgroundColor: accent, color: background }}
                                      >
                                        Use
                                      </button>
                                    </form>
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {missing.length > 0 && (
                      <p className="mt-3 text-xs opacity-80">Heads up: this outfit has no {missing.join(" or ")}.</p>
                    )}

                    {/* Add or remove pieces by hand */}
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
                          Changing this day&apos;s activities with Swap, Add, or restyle will have the AI re-plan
                          the outfit.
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
                        {editing ? "Done" : "Add or remove pieces"}
                      </button>
                      {pieces.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSaveDay(i)}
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
            disabled={anyBusy}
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
          <Link href="/trips" className="underline">
            My trips →
          </Link>
          <Link href="/" className="underline">
            ← Start over
          </Link>
        </div>
      </main>
    </div>
  );
}