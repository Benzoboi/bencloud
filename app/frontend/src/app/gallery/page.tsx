"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { MediaLibraryGrid } from "@/components/MediaLibraryGrid";

export default function GalleryPage() {
  return (
    <AuthGuard>
      <MediaLibraryGrid
        type="image"
        title="Galéria"
        emptyMessage="Még nincs feltöltött fényképed."
      />
    </AuthGuard>
  );
}
