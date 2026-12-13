import type { DayWeather } from "./weather";
import type { Activity } from "./trip-ai";

export type PrepTask = {
  id: string;
  title: string;
  detail: string;
  due: string;
  custom?: boolean;
  shop?: string;
};

// What gets saved: only your progress and your own tasks. The rest is rebuilt from the trip.
export type PrepState = {
  createdOn: string;
  done: string[];
  hidden: string[];
  custom: PrepTask[];
};

type PrepDay = { weather: DayWeather | null; activities: Activity[] };
type PrepPiece = { id: string; name: string; needsGetting: boolean };

export type PrepInput = {
  start: string;
  days: PrepDay[];
  packing: PrepPiece[];
  dayOneOutfit: string[];
  extras: string[];
  fromCloset: boolean;
  createdOn: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Dates ----------

function toDate(date: string): Date {
  return new Date(`${date}T00:00:00`);
}

function toDateString(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function todayString(): string {
  return toDateString(new Date());
}

export function addDays(date: string, days: number): string {
  const d = toDate(date);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

// ---------- Saved progress ----------

export function newPrep(): PrepState {
  return { createdOn: todayString(), done: [], hidden: [], custom: [] };
}

export function normalizePrep(value: unknown, fallbackDate: string): PrepState {
  const raw = (value ?? {}) as Partial<PrepState>;
  const strings = (list: unknown) =>
    Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, 200) : [];

  const custom: PrepTask[] = Array.isArray(raw.custom)
    ? raw.custom
        .filter(
          (t) =>
            t &&
            typeof t.id === "string" &&
            typeof t.title === "string" &&
            typeof t.due === "string" &&
            DATE.test(t.due)
        )
        .slice(0, 50)
        .map((t) => ({
          id: t.id,
          title: t.title.slice(0, 100),
          detail: String(t.detail ?? "").slice(0, 200),
          due: t.due,
          custom: true,
        }))
    : [];

  return {
    createdOn:
      typeof raw.createdOn === "string" && DATE.test(raw.createdOn) ? raw.createdOn : fallbackDate,
    done: strings(raw.done),
    hidden: strings(raw.hidden),
    custom,
  };
}

// ---------- Building the checklist from the trip ----------

export function buildPrepTasks(input: PrepInput): PrepTask[] {
  const { start, days, packing, dayOneOutfit, extras, fromCloset, createdOn } = input;
  if (!DATE.test(start)) return [];

  // A task's date, counted back from departure, but never before the day you planned the trip
  const due = (daysBefore: number) => {
    const date = addDays(start, -daysBefore);
    return date < createdOn ? createdOn : date;
  };

  const tasks: PrepTask[] = [];
  const toGet = packing.filter((p) => p.needsGetting);
  const owned = packing.filter((p) => !p.needsGetting);

  // 10 days out: start with what you have
  if (fromCloset && owned.length > 0) {
    tasks.push({
      id: "fit-check",
      title: "Check that everything fits",
      detail: `Try on the ${owned.length} closet piece${owned.length === 1 ? "" : "s"} you're packing and look for stains, loose buttons, or anything that needs mending.`,
      due: due(10),
    });
  }
  if (!fromCloset && toGet.length > 0) {
    tasks.push({
      id: "closet-first",
      title: "Shop your closet first",
      detail: "Check off any piece below that you already own something close to, so you only buy what you really need.",
      due: due(10),
    });
  }

  // 7 days out: one task per piece you still need
  for (const piece of toGet) {
    tasks.push({
      id: `get:${piece.name.toLowerCase()}`,
      title: `Get: ${piece.name}`,
      detail: "Already have something like it? Just check it off.",
      due: due(7),
      shop: piece.name,
    });
  }

  // 5 days out: the non-clothing extras
  if (extras.length > 0) {
    tasks.push({
      id: "extras",
      title: "Gather the extras",
      detail: extras.join(", "),
      due: due(5),
    });
  }

  // 4 days out: weather prep
  const weather = days.map((d) => d.weather).filter((w): w is DayWeather => Boolean(w));
  const rainy = weather.some(
    (w) => (w.rainChance ?? 0) >= 40 || /rain|drizzle|thunder|shower/i.test(w.description)
  );
  const snowy = weather.some((w) => /snow/i.test(w.description));
  const lows = weather.map((w) => w.low);
  const coldest = lows.length > 0 ? Math.min(...lows) : null;

  if (rainy || snowy) {
    tasks.push({
      id: "wet-weather",
      title: snowy ? "Get ready for snow" : "Get ready for rain",
      detail: snowy
        ? "Snow is in the forecast, so make sure your shoes have grip and your outer layer can handle it."
        : "Rain is in the forecast, so make sure your shoes and outer layer can handle it, and pack a compact umbrella.",
      due: due(4),
    });
  }
  if (coldest !== null && coldest <= 45) {
    tasks.push({
      id: "warm-layers",
      title: "Pull out your warm layers",
      detail: `Lows get down to ${coldest}°F, so make sure your coat, a warm layer, and cozy socks make it into the bag.`,
      due: due(4),
    });
  }

  // 3 days out: laundry
  if (packing.length > 0) {
    tasks.push({
      id: "laundry",
      title: "Do laundry",
      detail: `Wash everything on the packing list so all ${packing.length} piece${packing.length === 1 ? " is" : "s are"} clean and ready.`,
      due: due(3),
    });
  }

  // 2 days out: dressier plans
  const dressy = [
    ...new Set(
      days.flatMap((d) =>
        d.activities.filter((a) => a.dress === "dressy" || a.dress === "smart casual").map((a) => a.title)
      )
    ),
  ];
  if (dressy.length > 0) {
    const names = dressy.slice(0, 3).join(", ");
    tasks.push({
      id: "steam",
      title: "Steam or iron your dressier pieces",
      detail: `So they look sharp for ${names}${dressy.length > 3 ? ", and more" : ""}.`,
      due: due(2),
    });
  }

  // The day before
  if (packing.length > 0) {
    tasks.push({
      id: "pack",
      title: "Pack your bag",
      detail: `Pack the ${packing.length} piece${packing.length === 1 ? "" : "s"} on your packing list. Rolling tops and bottoms saves space and cuts down on wrinkles.`,
      due: due(1),
    });
  }
  tasks.push({
    id: "check-in",
    title: "Check in and confirm your travel",
    detail: "Check in for your flight, or confirm your train, bus, or drive, and keep your confirmations somewhere easy to reach.",
    due: due(1),
  });
  tasks.push({
    id: "day-one",
    title: "Lay out Day 1's outfit",
    detail: dayOneOutfit.length > 0 ? dayOneOutfit.join(", ") : "So you can get dressed and go.",
    due: due(1),
  });

  return tasks;
}