"use client";

import { use, Suspense } from "react";

import { PageLoader } from "@/components/ui/fields";
import { Workspace } from "@/components/workspace/workspace";

function RoomPageInner({ roomId }: { roomId: string }) {
  return <Workspace roomId={roomId} />;
}

export default function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = use(params);

  return (
    <Suspense fallback={<PageLoader label="Opening room…" />}>
      <RoomPageInner roomId={roomId} />
    </Suspense>
  );
}
