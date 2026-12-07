import { formatTime } from "./types";

/**
 * Egységes, magyar nyelvű formázók a felülethez (11. fejezet). A `hu-HU` locale
 * gondoskodik a hazai írásmódról (pl. "2026. szeptember 13. 20:52", ezres
 * tagolás nem törhető szóközzel).
 */
const integerFormat = new Intl.NumberFormat("hu-HU");
const twoDecimalFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 2 });
const oneDecimalFormat = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 1 });
const dateTimeFormat = new Intl.DateTimeFormat("hu-HU", {
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const shortDateFormat = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat("hu-HU", { year: "numeric", month: "long" });

/** A háttérfeldolgozás korábban ennyi időn belül az `updatedAt`-et is frissítette (11.3 alfejezet). */
const UPLOAD_PROCESSING_WINDOW_MS = 60_000;

function toDate(value: string | Date): Date | null {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | Date): string {
  const date = toDate(value);
  return date ? dateTimeFormat.format(date) : "–";
}

export function formatShortDate(value: string | Date): string {
  const date = toDate(value);
  return date ? shortDateFormat.format(date) : "–";
}

export function formatMonth(value: string | Date): string {
  const date = toDate(value);
  return date ? monthFormat.format(date) : "–";
}

/**
 * EXIF felvételi idő formázása. Az EXIF időzóna nélküli falióra-időt tárol, amit
 * a backend `Z` utótag nélkül ad át (pl. "2024-07-15T14:32:10"). A komponenseket
 * kézzel, helyi időként állítjuk össze, így a megjelenített óra a böngésző
 * időzónájától függetlenül megegyezik a fényképezőgépen beállítottal.
 */
export function formatNaiveDateTime(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return "–";
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  return dateTimeFormat.format(new Date(year, month - 1, day, hour, minute, second));
}

/**
 * Régebben feltöltött fájloknál a háttérben futó miniatűr-generálás az
 * `updatedAt`-et is frissítette, ezért a feltöltés utáni első perc "módosítását"
 * nem tekintjük felhasználói módosításnak.
 */
export function wasModifiedAfterUpload(createdAt: string, updatedAt: string): boolean {
  return new Date(updatedAt).getTime() - new Date(createdAt).getTime() > UPLOAD_PROCESSING_WINDOW_MS;
}

export function formatDuration(seconds: number): string {
  return formatTime(seconds);
}

export function formatResolution(width: number, height: number): string {
  return `${integerFormat.format(width)} × ${integerFormat.format(height)}`;
}

export function formatMegapixels(width: number, height: number): string {
  return `${oneDecimalFormat.format((width * height) / 1_000_000)} MP`;
}

export function formatBitRate(bitsPerSecond: number): string {
  return bitsPerSecond >= 1_000_000
    ? `${oneDecimalFormat.format(bitsPerSecond / 1_000_000)} Mbit/s`
    : `${integerFormat.format(Math.round(bitsPerSecond / 1000))} kbit/s`;
}

export function formatFrameRate(fps: number): string {
  return `${twoDecimalFormat.format(fps)} fps`;
}

export function formatExactBytes(sizeBytes: string): string {
  const bytes = Number(sizeBytes);
  return `${Number.isFinite(bytes) ? integerFormat.format(bytes) : sizeBytes} bájt`;
}

export function formatCount(count: number): string {
  return integerFormat.format(count);
}
