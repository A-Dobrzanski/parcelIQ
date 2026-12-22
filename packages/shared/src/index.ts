export const PROPERTY_TYPES = [
  "single_family", "townhouse", "condo", "multifamily", "manufactured", "land",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROPERTY_STATUSES = ["active", "pending", "sold", "off_market"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];
