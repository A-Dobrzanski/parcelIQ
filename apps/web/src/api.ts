import type { analyze, Assumptions, Condition, Overrides } from "../../../packages/shared/src/analysis";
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
  const res = await fetch(`/api/properties?${query}`, { signal }).catch(() => null);
  const body = await res?.json().catch(() => null);
  // A 400 means the address bar holds something the search cannot use, usually an edited or old link.
  if (res?.status === 400) throw new Error("This link has a search that cannot be read.");
  if (!res?.ok || !body) throw new Error(body?.message ?? "The search service is not responding.");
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
  }).catch(() => null);
  if (!res?.ok) {
    const message = (await res?.json().catch(() => null))?.message;
    throw new Error(message ?? (method === "GET" ? "The service is not responding." : "The change was not saved."));
  }
  return res;
}

export const listPipeline = async (): Promise<SavedProperty[]> => (await (await send("GET", "/api/pipeline")).json()).items;
export const saveProperty = (property_id: number, deal_type: DealType) => send("POST", "/api/pipeline", { property_id, deal_type });
export const updateSaved = (id: number, changes: object) => send("PATCH", `/api/pipeline/${id}`, changes);
export const addNote = (id: number, body: string) => send("POST", `/api/pipeline/${id}/notes`, { body });
export const removeSaved = (id: number) => send("DELETE", `/api/pipeline/${id}`);

export interface Report {
  property: Property & {
    source: string;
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
export async function getReport(id: number): Promise<Report> {
  const res = await fetch(`/api/properties/${id}/report`).catch(() => null);
  if (res?.status === 400 || res?.status === 404) throw new Error("That property does not exist.");
  if (!res?.ok) throw new Error("The service is not responding.");
  return res.json();
}

export type ImportKind = "properties" | "sales" | "liens";
export interface RejectedRow { row: number; field: string | null; reason: string }
export interface ImportCounts { read: number; inserted: number; updated: number; rejected: number }
export interface ImportOutcome extends ImportCounts { batchId: string; errors: RejectedRow[]; scores: "rebuilt" | "unchanged" | "failed" }
export interface PastImport extends ImportCounts { id: number; file_name: string; started_at: string }

export async function uploadFile(kind: ImportKind, file: File): Promise<ImportOutcome> {
  const res = await fetch(`/api/imports?${new URLSearchParams({ kind, name: file.name })}`, {
    method: "POST",
    headers: { "content-type": "application/x-parceliq-upload" },
    body: file,
  }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok || !body) throw new Error(body?.message ?? "The import did not finish. Check the history before trying again.");
  return body;
}
export const listImports = async (): Promise<PastImport[]> => (await (await send("GET", "/api/imports")).json()).items;
export const rejectedRows = async (id: number): Promise<RejectedRow[]> => (await (await send("GET", `/api/imports/${id}/errors`)).json()).items;

export interface SavedSearch { id: number; name: string; query: string }
export const listSearches = async (): Promise<SavedSearch[]> => (await (await send("GET", "/api/searches")).json()).items;
export const removeSearch = (id: number) => send("DELETE", `/api/searches/${id}`);
// "taken" means another search has this name and replace was not set.
export async function saveSearch(name: string, query: string, replace = false): Promise<"saved" | "taken"> {
  const res = await fetch("/api/searches", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, query, replace }),
  }).catch(() => null);
  if (res?.status === 409) return "taken";
  if (!res?.ok) throw new Error((await res?.json().catch(() => null))?.message ?? "The search was not saved.");
  return "saved";
}

export interface Analysis {
  reason: string | null; // Why there is no result.
  assumptions: Assumptions;
  overrides: Overrides;
  result: null | (ReturnType<typeof analyze> & {
    condition: Condition; price: number; arv: number; repairs: number; rent: number; annual_tax: number;
    market: { price_change_pct: number; sales: number; previous_sales: number } | null;
    comps: { total: number; months: number; upper_unit: number };
  });
}
export const getAnalysis = async (id: number): Promise<Analysis> => (await send("GET", `/api/properties/${id}/analysis`)).json();
export const saveOverrides = (id: number, overrides: Overrides) => send("PUT", `/api/properties/${id}/analysis`, overrides);
export const saveAssumptions = (assumptions: Assumptions) => send("PUT", "/api/analysis-settings", assumptions);

export const addProperty = async (input: object): Promise<{ id: number }> => (await send("POST", "/api/properties", input)).json();
export const deleteProperty = (id: number) => send("DELETE", `/api/properties/${id}`);
