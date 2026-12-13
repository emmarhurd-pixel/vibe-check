import type { DayWeather } from "./weather";
import type { Activity } from "./trip-ai";
import { normalizePrep, todayString, type PrepState } from "./prep-list";
import { supabase } from "./supabase";

export type TripPieceData = { id: string; name: string; slot: string; color: string };

export type TripDayData = {
  date: string;
  weather: DayWeather | null;
  activities: Activity[];
  pieceIds: string[];
  note: string;
};

export type SavedTrip = {
  id: string;
  savedAt: string;
  destination: string;
  start: string;
  end: string;
  plans: string;
  style: string;
  vibe: string;
  idea: string;
  fromCloset: boolean;
  background: string;
  text: string;
  accent: string;
  summary: string;
  extras: string[];
  pieces: TripPieceData[];
  days: TripDayData[];
  checklist: PrepState;
};

export type NewTrip = Omit<SavedTrip, "id" | "savedAt">;

type TripRow = {
  id: string;
  saved_at: string;
  destination: string;
  start_date: string | null;
  end_date: string | null;
  plans: string | null;
  style: string | null;
  vibe: string | null;
  idea: string | null;
  from_closet: boolean | null;
  background: string | null;
  text_color: string | null;
  accent: string | null;
  summary: string | null;
  extras: string[] | null;
  pieces: TripPieceData[] | null;
  days: TripDayData[] | null;
  checklist: unknown;
};

const STORAGE_KEY = "saved-trips";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- Device storage ----------

function readDevice(): SavedTrip[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const trips: SavedTrip[] = raw ? JSON.parse(raw) : [];
    // Trips saved before the checklist existed get an empty one
    return trips.map((trip) => ({
      ...trip,
      checklist: normalizePrep(trip.checklist, trip.savedAt?.slice(0, 10) || todayString()),
    }));
  } catch {
    return [];
  }
}

function writeDevice(trips: SavedTrip[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
  } catch {
    console.error("Could not save trips to this device");
  }
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ---------- Account storage ----------

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

function toRow(trip: NewTrip) {
  return {
    saved_at: new Date().toISOString(),
    destination: trip.destination,
    start_date: trip.start,
    end_date: trip.end,
    plans: trip.plans,
    style: trip.style,
    vibe: trip.vibe,
    idea: trip.idea,
    from_closet: trip.fromCloset,
    background: trip.background,
    text_color: trip.text,
    accent: trip.accent,
    summary: trip.summary,
    extras: trip.extras,
    pieces: trip.pieces,
    days: trip.days,
    checklist: trip.checklist,
  };
}

function fromRow(row: TripRow): SavedTrip {
  return {
    id: row.id,
    savedAt: row.saved_at,
    destination: row.destination,
    start: row.start_date ?? "",
    end: row.end_date ?? "",
    plans: row.plans ?? "",
    style: row.style ?? "",
    vibe: row.vibe ?? "",
    idea: row.idea ?? "",
    fromCloset: Boolean(row.from_closet),
    background: row.background ?? "#FAF7F2",
    text: row.text_color ?? "#2D2D2D",
    accent: row.accent ?? "#8B5E3C",
    summary: row.summary ?? "",
    extras: row.extras ?? [],
    pieces: row.pieces ?? [],
    days: row.days ?? [],
    checklist: normalizePrep(row.checklist, row.saved_at.slice(0, 10)),
  };
}

// ---------- What the rest of the app uses ----------

export async function getTrips(): Promise<SavedTrip[]> {
  if (!(await currentUserId())) return readDevice();

  const { data, error } = await supabase
    .from("trips")
    .select("*")
    .order("saved_at", { ascending: false });

  if (error) {
    console.error("Could not load trips:", error.message);
    return [];
  }
  return (data as TripRow[]).map(fromRow);
}

export async function getTrip(id: string): Promise<SavedTrip | null> {
  if (!(await currentUserId())) {
    return readDevice().find((trip) => trip.id === id) ?? null;
  }
  if (!UUID.test(id)) return null;

  const { data, error } = await supabase.from("trips").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return fromRow(data as TripRow);
}

// Saves a new trip, or updates the trip with this id. Returns the trip's id.
export async function saveTrip(trip: NewTrip, id?: string): Promise<string> {
  if (!(await currentUserId())) {
    const all = readDevice();
    const now = new Date().toISOString();
    if (id && all.some((t) => t.id === id)) {
      writeDevice(all.map((t) => (t.id === id ? { ...trip, id, savedAt: now } : t)));
      return id;
    }
    const newId = makeId();
    writeDevice([{ ...trip, id: newId, savedAt: now }, ...all]);
    return newId;
  }

  if (id && UUID.test(id)) {
    const { data, error } = await supabase.from("trips").update(toRow(trip)).eq("id", id).select("id");
    if (error) throw new Error(error.message);
    if (data && data.length > 0) return id;
  }

  const { data, error } = await supabase.from("trips").insert(toRow(trip)).select("id").single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

export async function deleteTrip(id: string): Promise<void> {
  if (!(await currentUserId())) {
    writeDevice(readDevice().filter((trip) => trip.id !== id));
    return;
  }

  const { error } = await supabase.from("trips").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export function countDeviceTrips(): number {
  return readDevice().length;
}

export async function moveDeviceTripsToAccount(): Promise<void> {
  const deviceTrips = readDevice();
  if (deviceTrips.length === 0) return;

  const rows = deviceTrips.map((trip) => ({ ...toRow(trip), saved_at: trip.savedAt }));
  const { error } = await supabase.from("trips").insert(rows);
  if (error) throw new Error(error.message);

  writeDevice([]);
}