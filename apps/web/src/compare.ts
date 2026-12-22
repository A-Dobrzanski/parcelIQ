export const MIN_PICKS = 2;
export const MAX_PICKS = 4;
const KEY = "parceliq.compare";

// Property numbers from a link or from storage. Anything else is dropped.
export function parseIds(text: string | null): number[] {
  const ids = (text ?? "").split(",").map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
  return [...new Set(ids)].slice(0, MAX_PICKS);
}

// Which values are the best of a row. Nothing is marked unless there is a real difference.
export function best(values: (number | null)[], want: "high" | "low"): boolean[] {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2 || known.every((v) => v === known[0])) return values.map(() => false);
  const top = want === "high" ? Math.max(...known) : Math.min(...known);
  return values.map((v) => v === top);
}

// Price per acre for land, per square foot for anything with a building.
export function unitPrice(p: { property_type: string; list_price: number | null; lot_acres: number | null; living_sqft: number | null }) {
  const size = p.property_type === "land" ? p.lot_acres : p.living_sqft;
  return p.list_price === null || !size ? null : p.list_price / size;
}

// Picks last as long as the browser tab. Storage can be blocked, so failures are ignored.
export function loadPicks(): number[] {
  try {
    return parseIds(window.sessionStorage.getItem(KEY));
  } catch {
    return [];
  }
}
export function savePicks(ids: number[]) {
  try {
    window.sessionStorage.setItem(KEY, ids.join());
  } catch {
    // The picks still work until the page is left.
  }
}
