/**
 * RFC 6266 / RFC 5987 szerinti, biztonságos `Content-Disposition` fejlécérték
 * előállítása. Az ASCII `filename` paramétert a vezérlőkaraktereitől (pl. CR/LF —
 * fejléc-injektálás elleni védelem) és idézőjelektől megtisztítva adja meg, a
 * `filename*=UTF-8''...` kiegészítés pedig a nem-ASCII (pl. ékezetes) fájlneveket
 * percent-encoded formában, pontosan hordozza a modern böngészők számára.
 */
export function buildContentDisposition(
  type: 'attachment' | 'inline',
  filename: string,
): string {
  const asciiFallback = filename
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
