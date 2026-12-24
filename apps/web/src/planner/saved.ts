// Turns the pipeline's saved properties into planner properties, using each one's report numbers.
import { listPipeline, getAnalysis, type Analysis, type SavedProperty } from "../api";
import { STAGE_LABELS } from "../../../../packages/shared/src/index";
import type { PropertyText } from "./inputs.ts";

// Placeholders: the data holds no rehab schedule.
const REHAB_MONTHS = { turnkey: 0, cosmetic: 1, major: 3, gut: 6 } as const;

export interface SavedRow {
  id: string;
  name: string;
  stage: string;
  priceFrom: "your offer" | "list price";
  /** The starting values, or null with the reason it cannot be planned. */
  base: PropertyText | null;
  reason: string;
}

const text = (dollars: number) => Math.round(dollars).toLocaleString("en-US");

export function toRow(item: SavedProperty, analysis: Analysis): SavedRow {
  const id = String(item.property_id);
  const offered = Boolean(item.offer_amount);
  const row = { id, name: item.address, stage: STAGE_LABELS[item.stage], priceFrom: offered ? "your offer" as const : "list price" as const };
  const r = analysis.result;
  if (!r) return { ...row, base: null, reason: analysis.reason ?? "The report cannot analyze it." };
  return {
    ...row,
    reason: "",
    base: {
      id, name: item.address, hasLiens: item.has_lien,
      purchasePrice: text(offered ? item.offer_amount! : r.price), rehabBudget: text(r.repairs),
      // The engine needs at least one month whenever there is work to pay for.
      rehabMonths: String(r.repairs > 0 ? Math.max(1, REHAB_MONTHS[r.condition]) : 0),
      afterRepairValue: text(r.arv), monthlyRent: text(r.rent), annualTaxes: text(r.annual_tax),
      annualInsurance: text(analysis.assumptions.insurance_per_year), monthlyHoa: "0", monthlyUtilities: "0",
    },
  };
}

export async function loadSaved(): Promise<SavedRow[]> {
  const items = await listPipeline();
  return Promise.all(items.map(async (item) => toRow(item, await getAnalysis(item.property_id))));
}
