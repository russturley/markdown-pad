/* Find & Replace — pure matching logic, unit-testable headless.
   Consumed by main.ts for both WYSIWYG (per text node) and source view (whole value). */

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

/** Escape regex metacharacters so plain-text queries match literally. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * All non-overlapping [start, end) index pairs where `query` occurs in `text`.
 * Literal string match (no regex), optional case-insensitivity and whole-word
 * boundaries. Empty query yields no matches.
 */
export function findMatches(
  text: string,
  query: string,
  opts: FindOptions,
): Array<[number, number]> {
  if (!query) return [];
  let pattern = escapeRegExp(query);
  if (opts.wholeWord) pattern = `(?<![\\w])${pattern}(?![\\w])`;
  const re = new RegExp(pattern, opts.caseSensitive ? "g" : "gi");
  const out: Array<[number, number]> = [];
  for (const m of text.matchAll(re)) {
    out.push([m.index, m.index + m[0].length]);
  }
  return out;
}

/** True when the given string equals the query under the active find options. */
export function selectionMatchesQuery(
  selected: string,
  query: string,
  opts: FindOptions,
): boolean {
  if (!query || !selected) return false;
  if (opts.caseSensitive) return selected === query;
  return selected.toLowerCase() === query.toLowerCase();
}
