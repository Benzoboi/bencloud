"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { MediaLibraryBrowser } from "@/components/MediaLibraryBrowser";

export default function MoviesPage() {
  return (
    <AuthGuard>
      <MediaLibraryBrowser kind="MOVIE" heading="Filmek" />
    </AuthGuard>
  );
}
