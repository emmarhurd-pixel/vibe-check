import { Suspense } from "react";
import SavedTripView from "./SavedTripView";
import LoadingLook from "../../results/LoadingLook";

export default function SavedTripPage() {
  return (
    <Suspense fallback={<LoadingLook />}>
      <SavedTripView />
    </Suspense>
  );
}