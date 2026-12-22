export const PROPERTY_TYPES = [
  "single_family", "townhouse", "condo", "multifamily", "manufactured", "land",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_STATUSES = ["active", "pending", "sold", "off_market"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const LIEN_TYPES = ["tax", "judgment", "construction", "hoa", "city"] as const;

export const DEAL_TYPES = ["flip", "hold", "land"] as const;
export type DealType = (typeof DEAL_TYPES)[number];

// How many of the 100 points each factor is worth.
export const WEIGHTS: Record<DealType, { price: number; age: number; lot: number }> = {
  flip: { price: 60, age: 25, lot: 15 },
  hold: { price: 50, age: 35, lot: 15 },
  land: { price: 55, age: 0, lot: 45 },
};

export interface ScoreParts {
  price: { points: number; max: number; unit_price: number; median: number; comps: number; months: 12 | 24 };
  age?: { points: number; max: number; year_built: number };
  lot?: { points: number; max: number; ratio: number };
}

export const STAGES = ["watching", "researching", "contacted", "offer_made", "under_contract", "closed", "passed"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABELS: Record<Stage, string> = {
  watching: "Watching", researching: "Researching", contacted: "Contacted", offer_made: "Offer made",
  under_contract: "Under contract", closed: "Closed", passed: "Passed",
};
export const DEAL_LABELS: Record<DealType, string> = { flip: "Fix-and-flip", hold: "Fix-and-hold", land: "Buildable land" };
