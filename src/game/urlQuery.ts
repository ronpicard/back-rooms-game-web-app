/**
 * Parse `?key=1|true` / `0|false` from a query string (`window.location.search`).
 * Returns null when the key is absent or not a recognized boolean token.
 */
export function parseBooleanQueryParam(
  search: string,
  key: string,
): boolean | null {
  const q = new URLSearchParams(search).get(key);
  if (q === "1" || q === "true") return true;
  if (q === "0" || q === "false") return false;
  return null;
}

/**
 * Parse an unsigned 32-bit integer query param. Invalid or missing values
 * return `fallback` (same contract as `?seed=` in the title-screen boot path).
 */
export function parseUnsignedIntQueryParam(
  search: string,
  key: string,
  fallback: number,
): number {
  const q = new URLSearchParams(search).get(key);
  if (q === null || q === "") return fallback;
  const n = Number.parseInt(q, 10);
  if (Number.isFinite(n)) return n >>> 0;
  return fallback;
}
