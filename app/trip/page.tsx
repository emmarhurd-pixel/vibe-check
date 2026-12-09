import { Suspense } from "react";
import TripPlan from "./TripPlan";
import LoadingLook from "../results/LoadingLook";

export default function TripPage() {
  return (
    <Suspense fallback={<LoadingLook />}>
      <TripPlan />
    </Suspense>
  );
}