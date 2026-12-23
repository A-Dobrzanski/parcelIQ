import type { FormEvent } from "react";
import { PROPERTY_STATUSES, PROPERTY_TYPES } from "../../../packages/shared/src/index";
import styles from "./App.module.css";

const label = (value: string) => value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const SELECTS = [
  ["county", "County", ["Clackamas", "Multnomah", "Washington"]],
  ["property_type", "Property type", PROPERTY_TYPES],
  ["status", "Status", PROPERTY_STATUSES],
  ["zoning_code", "Zoning", ["R-5", "R-7", "R-10", "RRFF-5", "EFU"]],
] as const;
const RANGES = [["price", "Price ($)"], ["bedrooms", "Bedrooms"], ["bathrooms", "Bathrooms"], ["sqft", "Living area (sq ft)"], ["acres", "Acreage"]] as const;
const DEALS = [["flip", "Fix-and-flip"], ["hold", "Fix-and-hold"], ["land", "Buildable land"]] as const;
const SORTS = [
  ["", "Default order"], ["price:asc", "Price, low to high"], ["price:desc", "Price, high to low"],
  ["acres:desc", "Acreage, large to small"], ["year_built:desc", "Year built, newest first"],
] as const;

export function Filters({ params, onSearch }: { params: URLSearchParams; onSearch: (next: URLSearchParams) => void }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, raw] of new FormData(event.currentTarget)) {
      const value = String(raw).trim();
      if (!value) continue;
      if (key === "ordering") {
        const [sort, order] = value.split(":");
        next.set("sort", sort!);
        next.set("order", order!);
      } else next.set(key, value);
    }
    // Ranking lists the best score first unless another order is chosen.
    if (next.has("deal") && !next.has("sort")) {
      next.set("sort", "score");
      next.set("order", "desc");
    }
    onSearch(next);
  };
  const ordering = params.get("sort") && params.get("sort") !== "score" ? `${params.get("sort")}:${params.get("order") ?? "asc"}` : "";

  return (
    <form className={styles.filters} onSubmit={submit} aria-label="Filters">
      {params.has("area") && <input type="hidden" name="area" value={params.get("area")!} />}
      <label>Rank for
        <select name="deal" defaultValue={params.get("deal") ?? ""}>
          <option value="">No ranking</option>
          {DEALS.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      </label>
      <label>Address contains<input name="address" defaultValue={params.get("address") ?? ""} /></label>
      <label>City<input name="city" defaultValue={params.get("city") ?? ""} /></label>
      {SELECTS.map(([name, title, options]) => (
        <label key={name}>{title}
          <select name={name} defaultValue={params.get(name) ?? ""}>
            <option value="">Any</option>
            {options.map((o) => <option key={o} value={o}>{name === "county" || name === "zoning_code" ? o : label(o)}</option>)}
          </select>
        </label>
      ))}
      {RANGES.map(([name, title]) => (
        <fieldset key={name}>
          <legend>{title}</legend>
          {(["min", "max"] as const).map((end) => (
            <input key={end} name={`${end}_${name}`} type="number" min="0" step="any"
              aria-label={`${title} ${end === "min" ? "minimum" : "maximum"}`} placeholder={end === "min" ? "Min" : "Max"}
              defaultValue={params.get(`${end}_${name}`) ?? ""} />
          ))}
        </fieldset>
      ))}
      <label>Sort by
        <select name="ordering" defaultValue={ordering}>
          {SORTS.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
      </label>
      <div className={styles.actions}>
        <button type="submit">Search</button>
        <button type="button" className={styles.secondary} onClick={() => onSearch(new URLSearchParams())}>Clear filters</button>
      </div>
    </form>
  );
}
