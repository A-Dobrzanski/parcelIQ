import type { ScoreParts } from "../../../packages/shared/src/index";

export interface Property {
  has_lien: boolean; score?: number; parts?: ScoreParts;
  id: number; address: string; city: string; county: string; zip: string;
  property_type: string; status: string; zoning_code: string;
  bedrooms: number | null; bathrooms: number | null; living_sqft: number | null;
  lot_acres: number | null; year_built: number | null; list_price: number | null;
}
export interface Page { items: Property[]; next_cursor: string | null }

export async function searchProperties(query: string, signal: AbortSignal): Promise<Page> {
  const res = await fetch(`/api/properties?${query}`, { signal });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.message ?? "The search service is not responding.");
  return body;
}
