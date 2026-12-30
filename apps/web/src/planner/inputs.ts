// What the planner's form holds. Text stays as typed; toRequest turns it into engine values.
import { DEFAULT_ASSUMPTIONS, SYNTHETIC_PROPERTIES } from "../../../../packages/engine/src/data/synthetic.ts";
import { type Assumptions, type Property, dollars, percent } from "../../../../packages/engine/src/engine/index.ts";
import { DEFAULT_RISK, type RiskModel } from "../../../../packages/engine/src/risk/index.ts";
import type { PlanSettings } from "../../../../packages/engine/src/solver/index.ts";
import type { SavedRow } from "./saved.ts";

export const PROPERTY_FIELDS = [
  ["purchasePrice", "Price ($)"], ["rehabBudget", "Rehab ($)"], ["rehabMonths", "Rehab months"],
  ["afterRepairValue", "After repair ($)"], ["monthlyRent", "Rent ($)"], ["annualTaxes", "Taxes a year ($)"],
  ["annualInsurance", "Insurance a year ($)"], ["monthlyHoa", "HOA a month ($)"],
  ["monthlyUtilities", "Utilities a month ($)"],
] as const;
export type PropertyField = (typeof PROPERTY_FIELDS)[number][0];
export type PropertyText = Record<PropertyField, string> & { id: string; name: string; hasLiens: boolean };

export const RATE_FIELDS = [
  ["bridge", "Bridge loan (%)"], ["refinance", "Refinance (%)"], ["hold", "Hold loan (%)"], ["vacancy", "Vacancy (%)"],
] as const;
export const RISK_FIELDS = [
  ["rehabLow", "Rehab cost, best case (%)"], ["rehabHigh", "Rehab cost, worst case (%)"],
  ["rateStep", "Rate step per month (points)"], ["rateBand", "Furthest rates move (points)"],
  ["trials", "Trials"], ["seed", "Seed (same seed, same results)"],
] as const;

export interface Inputs {
  budget: string; reserve: string; months: string; limit: string; seconds: string; sameMonth: boolean; sellingCosts: boolean;
  /** Where the properties come from. Empty until the person chooses. */
  source: "" | "saved" | "examples";
  /** Changes to saved properties, by id. */
  edits: Record<string, Partial<PropertyText> & { include?: boolean }>;
  /** The example properties. */
  properties: PropertyText[];
  rates: Record<(typeof RATE_FIELDS)[number][0], string>;
  risk: Record<(typeof RISK_FIELDS)[number][0], string>;
}

export interface Request {
  settings: PlanSettings;
  properties: Property[];
  assumptions: Assumptions;
  risk: RiskModel;
  trials: number;
  seed: number;
  /** Highest acceptable share of failed trials, 0 to 100. */
  limit: number;
  /** Longest time to spend on one search. */
  seconds: number;
}

const money = (cents: number) => (cents / 100).toLocaleString("en-US");
const rate = (ppm: number) => String(ppm / 10_000);

export const defaultInputs = (): Inputs => ({
  budget: "400,000", reserve: "50,000", months: "60", limit: "10", seconds: "30", sameMonth: false, sellingCosts: false, source: "", edits: {},
  properties: SYNTHETIC_PROPERTIES.map((p) => ({
    id: p.id, name: p.name, hasLiens: p.hasLiens ?? false,
    purchasePrice: money(p.purchasePrice), rehabBudget: money(p.rehabBudget), rehabMonths: String(p.rehabMonths),
    afterRepairValue: money(p.afterRepairValue), monthlyRent: money(p.monthlyRent),
    annualTaxes: money(p.annualTaxes), annualInsurance: money(p.annualInsurance),
    monthlyHoa: money(p.monthlyHoa), monthlyUtilities: money(p.monthlyUtilities),
  })),
  rates: {
    bridge: rate(DEFAULT_ASSUMPTIONS.bridge!.annualRate), refinance: rate(DEFAULT_ASSUMPTIONS.refinance.annualRate),
    hold: rate(DEFAULT_ASSUMPTIONS.holdLoan!.annualRate), vacancy: rate(DEFAULT_ASSUMPTIONS.vacancy),
  },
  risk: {
    rehabLow: rate(DEFAULT_RISK.rehabCost.low), rehabHigh: rate(DEFAULT_RISK.rehabCost.high),
    rateStep: rate(DEFAULT_RISK.rates.step), rateBand: rate(DEFAULT_RISK.rates.band), trials: "2000", seed: "1",
  },
});

function whole(label: string, text: string, min: number, max: number): number {
  const n = Number(text.replace(/,/g, "").trim() || NaN);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** Reads a typed amount, naming the box it came from if it cannot. */
function read(label: string, parse: (text: string) => number, text: string): number {
  try {
    return parse(text);
  } catch (error) {
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Until the person chooses, saved properties are used when any of them can be planned. */
export const sourceOf = (i: Inputs, rows: SavedRow[]) => i.source || (rows.some((r) => r.base) ? "saved" : "examples");

/** The saved properties that are ticked, with any changes applied. */
export const savedProperties = (i: Inputs, rows: SavedRow[]): PropertyText[] => rows.flatMap((row) => {
  const { include, ...changes } = i.edits[row.id] ?? {};
  return row.base && include !== false ? [{ ...row.base, ...changes }] : [];
});

export function toRequest(i: Inputs, rows: SavedRow[] = []): Request {
  const chosen = sourceOf(i, rows) === "saved" ? savedProperties(i, rows) : i.properties;
  if (chosen.length === 0) throw new Error("Tick at least one saved property, or plan with the examples.");
  const base = DEFAULT_ASSUMPTIONS;
  const limit = Number(i.limit);
  if (i.limit.trim() === "" || !(limit >= 0 && limit <= 100)) throw new Error("The failure rate you accept must be from 0 to 100.");
  return {
    limit,
    seconds: whole("Longest search", i.seconds, 1, 600),
    trials: whole("Trials", i.risk.trials, 100, 20_000),
    seed: whole("Seed", i.risk.seed, 0, 4_294_967_295),
    settings: {
      budget: read("Cash budget", dollars, i.budget),
      reserve: read("Reserve", dollars, i.reserve || "0"),
      planMonths: whole("Plan length", i.months, 6, 120),
      reuseCash: i.sameMonth ? "same-month" : "next-month",
      deductSellingCosts: i.sellingCosts,
    },
    properties: chosen.map((p) => {
      const amount = (field: PropertyField, label: string) => read(`${p.name}, ${label}`, dollars, p[field]);
      return {
        id: p.id, name: p.name, hasLiens: p.hasLiens,
        purchasePrice: amount("purchasePrice", "price"), rehabBudget: amount("rehabBudget", "rehab"),
        rehabMonths: whole(`${p.name}, rehab months`, p.rehabMonths, 0, 600),
        afterRepairValue: amount("afterRepairValue", "after repair value"), monthlyRent: amount("monthlyRent", "rent"),
        annualTaxes: amount("annualTaxes", "taxes"), annualInsurance: amount("annualInsurance", "insurance"),
        monthlyHoa: amount("monthlyHoa", "HOA"), monthlyUtilities: amount("monthlyUtilities", "utilities"),
      };
    }),
    assumptions: {
      ...base,
      vacancy: read("Vacancy", percent, i.rates.vacancy),
      bridge: { ...base.bridge!, annualRate: read("Bridge loan rate", percent, i.rates.bridge) },
      refinance: { ...base.refinance, annualRate: read("Refinance rate", percent, i.rates.refinance) },
      holdLoan: { ...base.holdLoan!, annualRate: read("Hold loan rate", percent, i.rates.hold) },
    },
    risk: {
      ...DEFAULT_RISK,
      rehabCost: {
        low: read("Rehab best case", percent, i.risk.rehabLow), mode: DEFAULT_RISK.rehabCost.mode,
        high: read("Rehab worst case", percent, i.risk.rehabHigh),
      },
      rates: { step: read("Rate step", percent, i.risk.rateStep), band: read("Rate band", percent, i.risk.rateBand) },
    },
  };
}

// Edits are kept in this browser only. Storage can be missing or hold something old, so both are tolerated.
const KEY = "parceliq.planner.v1";

export function loadInputs(): Inputs {
  const fresh = defaultInputs();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Inputs> | null;
    if (!saved || !Array.isArray(saved.properties)) return fresh;
    const properties = fresh.properties.map((p) => ({ ...p, ...saved.properties!.find((s) => s.id === p.id) }));
    return { ...fresh, ...saved, properties, rates: { ...fresh.rates, ...saved.rates }, risk: { ...fresh.risk, ...saved.risk } };
  } catch {
    return fresh;
  }
}

export function saveInputs(inputs: Inputs): void {
  try { localStorage.setItem(KEY, JSON.stringify(inputs)); } catch { /* The page still works without it. */ }
}
