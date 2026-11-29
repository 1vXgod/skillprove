/**
 * Text folded for searching: lowercase, trimmed, single spaces, and without diacritics, so "e"
 * finds "ë" and "c" finds "ç" (Albanian users often type the plain letters). Used for both the
 * stored skill aliases and the query, so the two always match.
 */
export function foldSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}
