"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { TrashView } from "@/components/TrashView";

export default function TrashPage() {
  return (
    <AuthGuard>
      <TrashView />
    </AuthGuard>
  );
}
