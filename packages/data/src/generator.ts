import { LIEN_TYPES, type PropertyStatus, type PropertyType } from "../../shared/src/index";

export interface PropertyRow {
  source: string; source_id: string; apn: string; address: string; city: string; zip: string;
  county: string; property_type: PropertyType; status: PropertyStatus;
  bedrooms: number | null; bathrooms: number | null; living_sqft: number | null;
  lot_acres: number | null; year_built: number | null; zoning_code: string;
  list_price: number | null; rmv_land: number; rmv_improvement: number; assessed_value: number;
  tax_rate_per_1000: number; latitude: number; longitude: number; parcel_wkt: string | null;
  attributes: Record<string, string | number>;
}
export interface SaleRow { source: string; source_id: string; sale_date: string; sale_price: number }
export interface LienRow { source: string; source_id: string; lien_type: string; amount: number; recorded_date: string }

// city, county, zip, map column, map row, value factor, has rural land
const CITIES = [
  ["Damascus", "Clackamas", "97089", 2, 0, 1.0, true],
  ["Happy Valley", "Clackamas", "97086", 2, 1, 1.15, false],
  ["Oregon City", "Clackamas", "97045", 1, 0, 0.95, true],
  ["Boring", "Clackamas", "97009", 3, 0, 0.9, true],
  ["Milwaukie", "Clackamas", "97222", 1, 1, 0.95, false],
  ["Portland", "Multnomah", "97206", 1, 2, 1.1, false],
  ["Gresham", "Multnomah", "97030", 3, 1, 0.85, true],
  ["Troutdale", "Multnomah", "97060", 3, 2, 0.85, false],
  ["Beaverton", "Washington", "97005", 0, 1, 1.1, false],
  ["Hillsboro", "Washington", "97123", 0, 2, 1.0, true],
  ["Tigard", "Washington", "97223", 0, 0, 1.1, false],
] as const;
const STREETS = ["Alderquill", "Fernwhistle", "Basaltine", "Camasfield", "Larkmoor", "Hazelbrook", "Tamsinwood", "Quillback"];
const SUFFIXES = ["Rd", "Ln", "Ct", "Dr", "Way"];
const URBAN = { "R-5": [0.08, 0.16], "R-7": [0.15, 0.22], "R-10": [0.22, 0.45] } as const;
const URBAN_MINIMUM = { "R-5": 0.115, "R-7": 0.161, "R-10": 0.23 } as const;

// Synthetic geography, in metres from the south-west corner. Each city gets a tile with
// one column per lot size. Lots fill a row left to right, and rows sit back to back
// between streets, so parcels never overlap.
const ORIGIN = { lat: 45.25, lng: -123.05 };
const METRES_PER_LAT = 111_132;
const METRES_PER_LNG = 111_320 * Math.cos((45.5 * Math.PI) / 180);
const TILE_WIDTH = 14_000;
const STREET = 18;
const ZONES = {
  urban: { x: 0, width: 2_000, depth: 35 },
  rural: { x: 2_200, width: 6_000, depth: 200 },
  farm: { x: 8_400, width: 5_000, depth: 700 },
} as const;
const SQ_METRES_PER_ACRE = 4046.8564224;

// The right edge of one lot is the left edge of the next. It may lean, but the
// lot's area stays width x depth.
function createLayout(count: number, random: () => number) {
  const tileHeight = Math.max(4_000, count * 0.2);
  const cursors = new Map<string, { row: number; bottom: number; top: number }>();
  return (col: number, mapRow: number, zone: keyof typeof ZONES, acres: number) => {
    const { x, width, depth } = ZONES[zone];
    const lotWidth = (acres * SQ_METRES_PER_ACRE) / depth;
    const key = `${col},${mapRow},${zone}`;
    let c = cursors.get(key) ?? { row: 0, bottom: 0, top: 0 };
    if (Math.max(c.bottom, c.top) + lotWidth * 1.25 > width) c = { row: c.row + 1, bottom: 0, top: 0 };

    const wanted = (c.top - c.bottom) / 4 + (random() - 0.5) * lotWidth * 0.2;
    const lean = Math.max(-0.2 * lotWidth, Math.min(0.2 * lotWidth, wanted));
    const next = { row: c.row, bottom: c.bottom + lotWidth + lean, top: c.top + lotWidth - lean };
    cursors.set(key, next);

    const west = col * TILE_WIDTH + x;
    const south = mapRow * tileHeight + Math.floor(c.row / 2) * (2 * depth + STREET) + (c.row % 2) * depth;
    const point = (dx: number, dy: number) =>
      [ORIGIN.lng + (west + dx) / METRES_PER_LNG, ORIGIN.lat + (south + dy) / METRES_PER_LAT] as const;
    const corners = [point(c.bottom, 0), point(next.bottom, 0), point(next.top, depth), point(c.top, depth)];
    const ring = [...corners, corners[0]!].map(([lng, lat]) => `${lng.toFixed(7)} ${lat.toFixed(7)}`);
    return {
      longitude: +(corners.reduce((sum, p) => sum + p[0], 0) / 4).toFixed(6),
      latitude: +(corners.reduce((sum, p) => sum + p[1], 0) / 4).toFixed(6),
      wkt: `MULTIPOLYGON(((${ring.join()})))`,
    };
  };
}

// mulberry32: small seeded PRNG so a seed always yields the same data.
export function createRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function* generate(count: number, seed = 1): Generator<{ property: PropertyRow; sales: SaleRow[]; liens: LienRow[] }> {
  const random = createRandom(seed);
  // A second stream, so adding liens and large lots leaves the other values alone.
  const extra = createRandom(seed ^ 0x5eed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const int = (min: number, max: number) => Math.floor(between(min, max + 1));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const thousands = (n: number) => Math.round(n / 1000) * 1000;
  const place = createLayout(count, random);

  for (let i = 1; i <= count; i++) {
    const [city, county, zip, col, mapRow, factor, hasRural] = pick(CITIES);
    const rural = hasRural && random() < 0.3;
    const zoning_code = rural ? (random() < 0.95 ? "RRFF-5" : "EFU") : pick(["R-5", "R-7", "R-10"] as const);
    const property_type: PropertyType = rural
      ? pick(["single_family", "single_family", "manufactured", "land"] as const)
      : pick(["single_family", "single_family", "single_family", "townhouse", "condo", "multifamily", "land"] as const);
    const isLand = property_type === "land";

    let lot_acres: number | null;
    if (zoning_code === "EFU") lot_acres = between(40, 200);
    else if (zoning_code === "RRFF-5") lot_acres = between(2, 15);
    else if (property_type === "condo") lot_acres = null;
    else if (property_type === "townhouse") lot_acres = between(0.04, 0.09);
    else {
      const [min, max] = URBAN[zoning_code as keyof typeof URBAN];
      lot_acres = between(min, max);
    }
    // A few city lots are two to three and a half times the minimum.
    if (!rural && (property_type === "single_family" || isLand) && extra() < 0.03) {
      lot_acres = URBAN_MINIMUM[zoning_code as keyof typeof URBAN_MINIMUM] * (2 + extra() * 1.5);
    }
    if (lot_acres !== null) lot_acres = Math.round(lot_acres * 1000) / 1000;

    const living_sqft = isLand ? null
      : property_type === "condo" ? int(550, 1600)
      : property_type === "multifamily" ? int(1800, 5200)
      : int(900, 3800);
    const bedrooms = living_sqft === null ? null : Math.max(1, Math.min(10, Math.round(living_sqft / 600 + between(-0.5, 1))));
    const bathrooms = bedrooms === null ? null : Math.max(1, Math.round((bedrooms * 0.7) * 2) / 2);
    const year_built = isLand ? null : int(1925, 2025);

    const landValue = zoning_code === "EFU" ? (lot_acres ?? 0) * 14000
      : zoning_code === "RRFF-5" ? 220000 + (lot_acres ?? 0) * 25000
      : 90000 + (lot_acres ?? 0.03) * 650000;
    const rmv_land = thousands(landValue * factor * between(0.85, 1.15));
    const rmv_improvement = living_sqft === null ? 0 : thousands(
      living_sqft * (property_type === "manufactured" ? 120 : 210) * factor
        * (0.7 + ((year_built! - 1925) / 100) * 0.4) * between(0.85, 1.15));
    const market = rmv_land + rmv_improvement;

    const roll = random();
    const status: PropertyStatus = roll < 0.12 ? "active" : roll < 0.2 ? "pending" : roll < 0.55 ? "sold" : "off_market";
    const zone = zoning_code === "EFU" ? "farm" : zoning_code === "RRFF-5" ? "rural" : "urban";
    // Condos take a slot on the map for their point but have no parcel of their own.
    const { latitude, longitude, wkt } = place(col, mapRow, zone, lot_acres ?? 0.05);
    const parcel_wkt = lot_acres === null ? null : wkt;

    const source_id = `P${String(i).padStart(7, "0")}`;
    const property: PropertyRow = {
      source: "synthetic", source_id, apn: `SYN-${county.slice(0, 2).toUpperCase()}-${source_id.slice(1)}`,
      address: `${int(100, 29999)} ${rural ? "SE " : ""}${pick(STREETS)} ${pick(SUFFIXES)}`,
      city, zip, county, property_type, status, bedrooms, bathrooms, living_sqft, lot_acres, year_built, zoning_code,
      list_price: status === "off_market" ? null : thousands(market * between(0.92, 1.12)),
      rmv_land, rmv_improvement,
      assessed_value: thousands(market * between(0.55, 0.85)),
      tax_rate_per_1000: +between(11, 22).toFixed(4),
      latitude, longitude, parcel_wkt,
      attributes: isLand ? { water: pick(["well", "public", "none"]) } : { garage_spaces: int(0, 3), heating: pick(["gas", "electric", "heat_pump"]) },
    };

    const years = new Set<number>(status === "sold" ? [2026] : []);
    for (let n = int(0, 2); n > 0; n--) years.add(int(2000, 2025));
    const sales = [...years].sort().map((year) => ({
      source: property.source, source_id,
      sale_date: `${year}-${String(int(1, 11)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`,
      sale_price: thousands((market / 1.04 ** (2026 - year)) * between(0.92, 1.08)),
    }));
    const liens: LienRow[] = [];
    if (extra() < 0.05) {
      liens.push({
        source: property.source, source_id,
        lien_type: LIEN_TYPES[Math.floor(extra() * LIEN_TYPES.length)]!,
        amount: 500 + Math.floor(extra() * 395) * 100,
        recorded_date: `${2019 + Math.floor(extra() * 8)}-${String(1 + Math.floor(extra() * 11)).padStart(2, "0")}-${String(1 + Math.floor(extra() * 28)).padStart(2, "0")}`,
      });
    }
    yield { property, sales, liens };
  }
}

export interface BadRow { row: number; field: string; problem: "missing_id" | "negative_price" | "invalid_coordinate" | "duplicate_key"; source_id: string }

// Adds badRows extra rows, spread through the file, so every good row still imports.
// A duplicate goes before its original: the importer keeps the last and rejects the earlier one.
export function* withBadRows(count: number, seed: number, badRows: number) {
  const every = badRows > 0 ? Math.max(1, Math.floor(count / badRows)) : 0;
  let index = 0, row = 0, added = 0;
  for (const { property, sales, liens } of generate(count, seed)) {
    if (every && index++ % every === 0 && added < badRows) {
      const kind = added % 4;
      const bad: PropertyRow = { ...property, source_id: `BAD${String(added).padStart(5, "0")}` };
      let field = "source_id";
      let problem: BadRow["problem"] = "missing_id";
      if (kind === 0) bad.source_id = "";
      else if (kind === 1) { bad.list_price = -1; field = "list_price"; problem = "negative_price"; }
      else if (kind === 2) { bad.latitude = 123.4; field = "latitude"; problem = "invalid_coordinate"; }
      else { bad.source_id = property.source_id; problem = "duplicate_key"; }
      added++;
      const info: BadRow = { row: ++row, field, problem, source_id: bad.source_id };
      yield { property: bad, sales: [] as SaleRow[], liens: [] as LienRow[], bad: info };
    }
    row++;
    yield { property, sales, liens, bad: undefined };
  }
}
