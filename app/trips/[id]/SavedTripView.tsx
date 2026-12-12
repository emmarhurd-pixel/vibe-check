"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getTrip, type SavedTrip } from "../../saved-trips";
import TripView from "../../trip/TripView";
import LoadingLook from "../../results/LoadingLook";

export default function SavedTripView() {
  const { id } = useParams<{ id: string }>();
  const [trip, setTrip] = useState<SavedTrip | null | undefined>(undefined);

  useEffect(() => {
    getTrip(id).then(setTrip);
  }, [id]);

  if (trip === undefined) return <LoadingLook />;

  if (trip === null) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-2xl font-bold">Couldn&apos;t find that trip</h1>
        <p className="mt-2 text-sm text-gray-500">
          It may have been deleted, or it&apos;s saved on a different device or account.
        </p>
        <Link href="/trips" className="mt-6 inline-block underline">
          ← My trips
        </Link>
      </main>
    );
  }

  return (
    <TripView
      key={trip.id}
      initial={trip}
      request={{
        destination: trip.destination,
        start: trip.start,
        end: trip.end,
        plans: trip.plans,
        style: trip.style,
        vibe: trip.vibe,
        idea: trip.idea,
        useCloset: trip.fromCloset,
      }}
    />
  );
}