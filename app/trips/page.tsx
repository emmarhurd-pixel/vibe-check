"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../supabase";
import { deleteTrip, getTrips, type SavedTrip } from "../saved-trips";
import { formatDate } from "../format";
import type { Piece } from "../themes";
import ColorStory from "../ColorStory";

function wornPieces(trip: SavedTrip): Piece[] {
  const byId = new Map(trip.pieces.map((p) => [p.id, p]));
  return trip.days.flatMap((day) =>
    day.pieceIds
      .map((id) => byId.get(id))
      .filter((p): p is SavedTrip["pieces"][number] => Boolean(p))
      .map((p) => ({ name: p.name, color: p.color, slot: p.slot as Piece["slot"] }))
  );
}

export default function TripsPage() {
  const [trips, setTrips] = useState<SavedTrip[] | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? null);
    });
    getTrips().then(setTrips);
  }, []);

  async function handleDelete(trip: SavedTrip) {
    if (!window.confirm(`Delete your trip to ${trip.destination}?`)) return;
    try {
      await deleteTrip(trip.id);
      setTrips(await getTrips());
    } catch (error) {
      console.error(error);
      window.alert("Couldn't delete that trip. Please try again.");
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    setEmail(null);
    setTrips(await getTrips());
  }

  return (
    <main className="mx-auto max-w-md p-6 lg:max-w-4xl">
      <h1 className="text-3xl font-bold">My trips</h1>

      {email ? (
        <p className="mt-2 text-sm text-gray-500">
          Saved to your account ({email}) ·{" "}
          <button type="button" onClick={handleSignOut} className="underline">
            Sign out
          </button>
        </p>
      ) : (
        <p className="mt-2 text-sm text-gray-500">
          Saved on this device ·{" "}
          <Link href="/login" className="underline">
            Sign in to save across devices
          </Link>
        </p>
      )}

      {trips === null ? (
        <p className="mt-8">Loading...</p>
      ) : trips.length === 0 ? (
        <p className="mt-8">No saved trips yet. Plan one from the Trip tab and tap Save trip!</p>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {trips.map((trip) => {
            const worn = wornPieces(trip);
            const first = trip.days[0]?.date ?? trip.start;
            const last = trip.days[trip.days.length - 1]?.date ?? trip.end;
            return (
              <article
                key={trip.id}
                className="rounded-xl p-4"
                style={{ backgroundColor: trip.background, color: trip.text }}
              >
                <Link href={`/trips/${trip.id}`} className="block">
                  <h2 className="text-xl font-bold" style={{ color: trip.accent }}>
                    {trip.destination}
                  </h2>
                  <p className="text-sm opacity-80">
                    {formatDate(first)} to {formatDate(last)} · {trip.days.length} day
                    {trip.days.length === 1 ? "" : "s"}
                    {trip.fromCloset ? " · from my closet" : ""}
                  </p>
                  {worn.length > 0 && (
                    <div className="mt-3">
                      <ColorStory pieces={worn} text={trip.text} compact />
                    </div>
                  )}
                  {trip.summary && <p className="mt-3 text-sm italic opacity-90">{trip.summary}</p>}
                  <p className="mt-3 text-sm font-semibold" style={{ color: trip.accent }}>
                    Open trip →
                  </p>
                </Link>
                <button type="button" onClick={() => handleDelete(trip)} className="mt-3 text-sm underline">
                  Delete
                </button>
              </article>
            );
          })}
        </div>
      )}

      <Link href="/" className="mt-10 inline-block underline">
        ← Back
      </Link>
    </main>
  );
}