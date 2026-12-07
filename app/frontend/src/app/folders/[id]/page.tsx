"use client";

import { use } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { FolderBrowser } from "@/components/FolderBrowser";

export default function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGuard>
      <FolderBrowser folderId={id} />
    </AuthGuard>
  );
}
