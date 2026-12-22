import type { DealType, ScoreParts, Stage } from "../../../packages/shared/src/index";

export interface Property {
  has_lien: boolean; stage: Stage | null; score?: number; parts?: ScoreParts;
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

export interface SavedProperty {
  property_id: number; stage: Stage; deal_type: DealType;
  next_step: string | null; due_date: string | null; offer_amount: number | null;
  address: string; city: string; zip: string; status: string; list_price: number | null; has_lien: boolean;
  events: { id: number; kind: "note" | "stage"; body: string; created_at: string }[];
}

async function send(method: string, url: string, body?: object) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "The change was not saved.");
  return res;
}

export const listPipeline = async (): Promise<SavedProperty[]> => (await (await send("GET", "/api/pipeline")).json()).items;
export const saveProperty = (property_id: number, deal_type: DealType) => send("POST", "/api/pipeline", { property_id, deal_type });
export const updateSaved = (id: number, changes: object) => send("PATCH", `/api/pipeline/${id}`, changes);
export const addNote = (id: number, body: string) => send("POST", `/api/pipeline/${id}/notes`, { body });
export const removeSaved = (id: number) => send("DELETE", `/api/pipeline/${id}`);

export interface Report {
  property: Property & {
    rmv_land: number; rmv_improvement: number; assessed_value: number; tax_rate_per_1000: number; estimated_annual_tax: number;
    sales: { sale_date: string; sale_price: number }[];
    liens: { lien_type: string; amount: number; recorded_date: string }[];
    scores: { deal_type: DealType; score: number; parts: ScoreParts }[];
  };
  nearby: {
    months: 12 | 24; total: number; median: number | null;
    sales: { address: string; city: string; living_sqft: number | null; lot_acres: number | null; sale_price: number; sale_date: string; unit_price: number; miles: number }[];
  };
  saved: SavedProperty | null;
}
export const getReport = async (id: number): Promise<Report> => (await send("GET", `/api/properties/${id}/report`)).json();
