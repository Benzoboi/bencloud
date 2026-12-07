"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { MediaLibraryBrowser } from "@/components/MediaLibraryBrowser";

export default function SeriesPage() {
  return (
    <AuthGuard>
      <MediaLibraryBrowser kind="SERIES" heading="Sorozatok" />
    </AuthGuard>
  );
}
