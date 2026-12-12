"use client";

import { useSearchParams } from "next/navigation";
import TripView from "./TripView";

export default function TripPlan() {
  const params = useSearchParams();

  return (
    <TripView
      request={{
        destination: (params.get("destination") ?? "").trim(),
        start: params.get("start") ?? "",
        end: params.get("end") ?? "",
        plans: (params.get("plans") ?? "").trim(),
        style: params.get("style") ?? "",
        vibe: params.get("vibe") ?? "",
        idea: (params.get("idea") ?? "").trim().slice(0, 300),
        useCloset: params.get("closet") === "1",
      }}
    />
  );
}