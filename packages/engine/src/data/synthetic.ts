import { type Assumptions, type Property, dollars, percent } from "../engine/index.ts";

/** Placeholder assumptions, not market quotes. Edit them to match real terms. */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  purchaseCosts: percent("1.5"),
  rehabContingency: percent("10"),
  bridge: {
    purchaseLtv: percent("85"), rehabFinanced: percent("100"), maxArvLtv: percent("70"),
    annualRate: percent("10.5"), points: percent("2"), flatFees: dollars("1495"), termMonths: 12,
    extension: { months: 3, fee: percent("1") },
  },
  refinance: {
    ltv: percent("75"), annualRate: percent("7.125"), termMonths: 360, costs: percent("1.5"),
    flatCosts: dollars("2500"), seasoningMonths: 6, minDscr: 1_200_000,
  },
  holdLoan: {
    ltv: percent("75"), annualRate: percent("6.875"), termMonths: 360, costs: percent("1"), flatCosts: dollars("2500"),
  },
  flipMarketingMonths: 3,
  sellingCosts: percent("7"),
  leaseUpMonths: 1,
  vacancy: percent("5"),
  management: percent("8"),
  maintenance: percent("5"),
  capexReserve: percent("5"),
  rentGrowth: percent("3"),
  expenseGrowth: percent("3"),
  appreciation: percent("3"),
  horizonMonths: 60,
};

const make = (
  id: string, name: string, price: number, rehab: number, rehabMonths: number, arv: number,
  rent: number, taxes: number, insurance: number, hoa = 0,
): Property => ({
  id, name, rehabMonths,
  purchasePrice: dollars(price), rehabBudget: dollars(rehab), afterRepairValue: dollars(arv),
  monthlyRent: dollars(rent), annualTaxes: dollars(taxes), annualInsurance: dollars(insurance),
  monthlyHoa: dollars(hoa), monthlyUtilities: dollars(225),
});

/** Every property here is invented. */
export const SYNTHETIC_PROPERTIES: readonly Property[] = [
  make("P1", "Alder bungalow", 265000, 62000, 4, 440000, 2950, 3600, 1450),
  make("P2", "Birch ranch", 340000, 45000, 3, 465000, 2850, 4100, 1500),
  make("P3", "Cedar duplex", 410000, 85000, 5, 655000, 4700, 5600, 2300),
  make("P4", "Dogwood condo", 175000, 18000, 2, 232000, 1850, 2100, 650, 310),
  make("P5", "Elm split-level", 310000, 95000, 6, 520000, 3100, 4300, 1600),
  make("P6", "Fir cottage", 198000, 40000, 3, 305000, 2250, 2700, 1200),
  // Cheap to buy with strong rent, so a BRRR refinance gives cash back.
  make("P7", "Gum street house", 122000, 46000, 3, 245000, 2350, 1900, 1100),
  make("P8", "Hazel triplex", 215000, 90000, 5, 440000, 4350, 3900, 2200),
];
