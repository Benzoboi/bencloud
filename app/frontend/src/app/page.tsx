"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { FolderBrowser } from "@/components/FolderBrowser";

export default function Home() {
  return (
    <AuthGuard>
      <FolderBrowser folderId={null} />
    </AuthGuard>
  );
}
