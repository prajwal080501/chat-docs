import { Suspense } from "react";
import SpaceView, { SpaceViewSkeleton } from "@/components/SpaceView";

export default function SpacePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<SpaceViewSkeleton />}>
      <SpaceView params={params} />
    </Suspense>
  );
}
