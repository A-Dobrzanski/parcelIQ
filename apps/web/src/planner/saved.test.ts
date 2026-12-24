import { describe, expect, it } from "vitest";
import type { Analysis, SavedProperty } from "../api";
import { defaultInputs, savedProperties, sourceOf, toRequest } from "./inputs.ts";
import { toRow } from "./saved.ts";

const item = { property_id: 7, stage: "watching", address: "1 Test St", offer_amount: null, has_lien: false } as SavedProperty;
const analysis = {
  reason: null, assumptions: { insurance_per_year: 1500 },
  result: { condition: "turnkey", price: 300_000, arv: 420_000, repairs: 0, rent: 2500, annual_tax: 3999.6 },
} as unknown as Analysis;

describe("saved properties", () => {
  const row = toRow(item, analysis);

  it("starts from the report, using the offer when there is one", () => {
    expect(row.base).toMatchObject({ purchasePrice: "300,000", rehabMonths: "0", annualTaxes: "4,000", annualInsurance: "1,500" });
    const offered = toRow({ ...item, offer_amount: 280_000 }, analysis);
    expect([offered.base!.purchasePrice, offered.priceFrom]).toEqual(["280,000", "your offer"]);
  });

  it("gives work at least one month, even on a turnkey home", () => {
    const repaired = { ...analysis, result: { ...analysis.result!, repairs: 5000 } };
    expect(toRow(item, repaired).base!.rehabMonths).toBe("1");
  });

  it("keeps the reason when the report cannot analyze it", () => {
    expect(toRow(item, { ...analysis, reason: "It has a lien.", result: null })).toMatchObject({ base: null, reason: "It has a lien." });
  });

  it("plans with what is ticked, with changes applied", () => {
    const inputs = defaultInputs();
    expect(sourceOf(inputs, [row])).toBe("saved");
    expect(sourceOf(inputs, [])).toBe("examples");
    inputs.edits["7"] = { monthlyRent: "3,000" };
    expect(savedProperties(inputs, [row])[0]!.monthlyRent).toBe("3,000");
    expect(toRequest(inputs, [row]).properties).toMatchObject([{ id: "7", monthlyRent: 300_000 }]);
    inputs.edits["7"] = { include: false };
    expect(() => toRequest(inputs, [row])).toThrow(/at least one/);
  });
});
