export type Role = "ADMIN" | "USER";

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export type FolderColor = "BLUE" | "GREEN" | "RED" | "YELLOW" | "PURPLE" | "PINK" | "ORANGE" | "TEAL";

export interface FolderSummary {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
  color: FolderColor | null;
  createdAt: string;
  updatedAt: string;
}

export interface FileSummary {
  id: string;
  name: string;
  mimeType: string;
  /** String, nem szám — a backend a BigInt méretet szándékosan string-ként szerializálja (8. fejezet). */
  sizeBytes: string;
  thumbnailKey: string | null;
  createdAt: string;
  /** A "Megosztás" menüpont csak a tulajdonosnak jelenik meg (12.2 alfejezet). */
  ownerId: string;
}

export interface RootContents {
  folders: FolderSummary[];
  page: number;
  pageSize: number;
  totalFolders: number;
}

export interface FolderContents {
  folders: FolderSummary[];
  files: FileSummary[];
  page: number;
  pageSize: number;
  totalFolders: number;
  totalFiles: number;
}

export interface AudioTrackInfo {
  /** 0-alapú index a fájl hangsávjai KÖZÖTT — a `stream` végpont `?audioTrack=`-jában erre kell hivatkozni. */
  audioIndex: number;
  language: string | null;
  codec: string;
}

export interface SubtitleTrackInfo {
  fileId: string;
  label: string;
  language: string | null;
}

export type PlaybackStatus = "ready" | "processing" | "unsupported";

export interface MediaTracks {
  audio: AudioTrackInfo[];
  subtitles: SubtitleTrackInfo[];
  /** Univerzális lejátszás (13. fejezet): azonnal lejátszható-e a fájl, vagy előkészítés/hiba állapotban van. */
  playback: PlaybackStatus;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export function audioTrackLabel(track: AudioTrackInfo): string {
  return track.language ? track.language.toUpperCase() : `${track.audioIndex + 1}. hangsáv`;
}

export function isImage(mimeType: string): boolean {
  return mimeType.startsWith("image/");
}

export function isVideo(mimeType: string): boolean {
  return mimeType.startsWith("video/");
}

export function isAudio(mimeType: string): boolean {
  return mimeType.startsWith("audio/");
}

export function formatBytes(sizeBytes: string): string {
  const bytes = Number(sizeBytes);
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "?";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const precision = unitIndex === 0 ? 0 : 1;
  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

// --- Médiakönyvtár (10. fejezet) -------------------------------------------

export type MediaKind = "MOVIE" | "SERIES";
export type MatchStatus = "MATCHED" | "UNMATCHED" | "MANUAL";

export interface MediaLibrary {
  id: string;
  name: string;
  kind: MediaKind;
  folderId: string;
  folderName: string | null;
  lastScanAt: string | null;
  titleCount: number;
}

export interface ScanProgress {
  state: "IDLE" | "RUNNING" | "DONE" | "FAILED";
  total: number;
  processed: number;
  matched: number;
  unmatched: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TitleSummary {
  id: string;
  kind: MediaKind;
  title: string;
  year: string | null;
  imdbRating: number | null;
  matchStatus: MatchStatus;
  hasPoster: boolean;
  /** Filmnél a lejátszandó fájl; sorozatnál null (az epizódok hordozzák a fájlokat). */
  fileId: string | null;
  /** Az a fájl, amelynek saját generált képkockája háttérképként szolgál (10.7 alfejezet). */
  backdropFileId: string | null;
  episodeCount: number;
}

export interface EpisodeInfo {
  id: string;
  season: number;
  episode: number;
  name: string | null;
  plot: string | null;
  airDate: string | null;
  imdbRating: number | null;
  fileId: string;
}

export interface TitleDetail extends TitleSummary {
  imdbId: string | null;
  parsedTitle: string;
  plot: string | null;
  genres: string[];
  director: string | null;
  actors: string | null;
  runtime: string | null;
  episodes: EpisodeInfo[];
}

export interface TitleListPage {
  titles: TitleSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export interface MetadataSearchHit {
  imdbId: string;
  title: string;
  year: string | null;
  kind: "movie" | "series";
  posterUrl: string | null;
}

/** Egy epizód emberi olvasatú jelölése, pl. "S01E04". */
export function episodeLabel(episode: { season: number; episode: number }): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `S${pad(episode.season)}E${pad(episode.episode)}`;
}

// --- Fájl- és mappainformációk (11. fejezet) --------------------------------

export type FileKind =
  | "image"
  | "video"
  | "audio"
  | "subtitle"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "archive"
  | "text"
  | "other";

export interface FolderPathSegment {
  id: string;
  name: string;
}

export interface MediaTechnicalInfo {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  frameRate: number | null;
  bitRate: number | null;
  audioTrackCount: number | null;
}

export interface PhotoInfo {
  /** Időzóna nélküli falióra-idő, pl. "2024-07-15T14:32:10" — lásd formatNaiveDateTime. */
  takenAt: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
}

export interface FileDetails {
  id: string;
  name: string;
  extension: string | null;
  kind: FileKind;
  typeLabel: string;
  mimeType: string;
  sizeBytes: string;
  createdAt: string;
  updatedAt: string;
  /** A tartalmazó mappa útvonala a gyökértől, a tartalmazó mappával bezárólag. */
  location: FolderPathSegment[];
  owner: { id: string; username: string };
  media: MediaTechnicalInfo | null;
  photo: PhotoInfo | null;
}

export interface FolderDetails {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** A szülőmappák útvonala a gyökértől; magát a mappát nem tartalmazza. */
  location: FolderPathSegment[];
  owner: { id: string; username: string };
  subfolderCount: number;
  fileCount: number;
  totalSizeBytes: string;
}

// --- Megosztás, lomtár, keresés, rendezés (12. fejezet) ---------------------

export type AccessLevel = "VIEW" | "EDIT";

export interface PermissionGrant {
  userId: string;
  username: string;
  accessLevel: AccessLevel;
}

export interface UserLookupHit {
  id: string;
  username: string;
}

export interface SharedFolder extends FolderSummary {
  ownerUsername: string;
  accessLevel: AccessLevel;
}

export interface SharedFile extends FileSummary {
  ownerUsername: string;
  accessLevel: AccessLevel;
}

export interface SharedWithMe {
  folders: SharedFolder[];
  files: SharedFile[];
}

export interface TrashContents {
  folders: FolderSummary[];
  files: FileSummary[];
}

/** A Fájlok oldalba épített keresőmező találata (17. fejezet) — a `folderId` a fájlt tartalmazó mappára navigáláshoz kell. */
export interface SearchFile extends FileSummary {
  folderId: string;
}

export interface SearchResults {
  folders: FolderSummary[];
  files: SearchFile[];
  page: number;
  pageSize: number;
  totalFolders: number;
  totalFiles: number;
}

export type SortField = "name" | "createdAt" | "sizeBytes";
export type SortDirection = "asc" | "desc";

/** A mappaszín-paletta megjelenítési adatai — a Tailwind-osztályokat egy helyen tartja (12.6 alfejezet). */
export const FOLDER_COLORS: { value: FolderColor; label: string; swatch: string; icon: string }[] = [
  { value: "BLUE", label: "Kék", swatch: "bg-blue-500", icon: "text-blue-400" },
  { value: "GREEN", label: "Zöld", swatch: "bg-emerald-500", icon: "text-emerald-400" },
  { value: "RED", label: "Piros", swatch: "bg-red-500", icon: "text-red-400" },
  { value: "YELLOW", label: "Sárga", swatch: "bg-amber-400", icon: "text-amber-400" },
  { value: "PURPLE", label: "Lila", swatch: "bg-violet-500", icon: "text-violet-400" },
  { value: "PINK", label: "Rózsaszín", swatch: "bg-pink-500", icon: "text-pink-400" },
  { value: "ORANGE", label: "Narancs", swatch: "bg-orange-500", icon: "text-orange-400" },
  { value: "TEAL", label: "Türkiz", swatch: "bg-teal-500", icon: "text-teal-400" },
];

export function folderIconColorClass(color: FolderColor | null): string {
  return FOLDER_COLORS.find((c) => c.value === color)?.icon ?? "text-amber-400";
}
