/**
 * A másolat elnevezése (12.5 alfejezet) — a Google Drive/Windows Intéző
 * mintáját követi: "Cím.jpg" → "Cím (másolat).jpg", egy már meglévő
 * másolatból "Cím (másolat).jpg" → "Cím (másolat 2).jpg", és így tovább. A
 * kiterjesztés (ha van) mindvégig a névhez tapad, sosem a "(másolat N)"
 * jelölés mögé kerül.
 */
export function buildCopyName(originalName: string): string {
  const dotIndex = originalName.lastIndexOf('.');
  // dotIndex <= 0: nincs kiterjesztés, vagy a név ponttal kezdődik (rejtett fájl) —
  // ez utóbbinál a teljes nevet alapnévnek tekintjük, kiterjesztés nélkül.
  const hasExtension = dotIndex > 0;
  const baseName = hasExtension
    ? originalName.slice(0, dotIndex)
    : originalName;
  const extension = hasExtension ? originalName.slice(dotIndex) : '';

  const match = /^(.*) \(másolat(?: (\d+))?\)$/.exec(baseName);
  if (!match) {
    return `${baseName} (másolat)${extension}`;
  }
  const nextNumber = match[2] ? Number.parseInt(match[2], 10) + 1 : 2;
  return `${match[1]} (másolat ${nextNumber})${extension}`;
}
