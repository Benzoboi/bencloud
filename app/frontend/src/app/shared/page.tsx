"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { SharedWithMe } from "@/components/SharedWithMe";

export default function SharedPage() {
  return (
    <AuthGuard>
      <SharedWithMe />
    </AuthGuard>
  );
}
