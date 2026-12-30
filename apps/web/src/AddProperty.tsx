import { type FormEvent, useEffect, useState } from "react";
import { CONDITIONS } from "../../../packages/shared/src/analysis";
import { addProperty } from "./api";
import styles from "./App.module.css";
import { Header } from "./Header";

const TYPES = [["single_family", "Single family"], ["townhouse", "Townhouse"], ["condo", "Condo"], ["multifamily", "Multifamily"], ["manufactured", "Manufactured"]];
const TEXT = ["address", "city", "zip", "county", "property_type", "zoning_code", "condition"];

export function AddProperty() {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { document.title = "Add property - ParcelIQ"; }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const entries = [...new FormData(event.currentTarget)].map(([key, raw]) => {
      const value = String(raw).trim();
      return [key, value === "" ? null : TEXT.includes(key) ? value : Number(value)];
    });
    setSaving(true);
    setError("");
    try {
      const { id } = await addProperty(Object.fromEntries(entries));
      window.location.assign(`/?view=report&id=${id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const number = (name: string, label: string, required = false, step = "1") => (
    <label>{label}<input name={name} type="number" step={step} required={required} /></label>
  );

  return (
    <>
      <Header current="add" />
      <main className={`${styles.page} ${styles.help}`}>
        <h2>Add a property</h2>
        <p className={styles.lead}>Nothing is looked up from the address, so enter the details yourself. It is saved only in your database.</p>
        <p className={styles.note}>Nearby sales are still made up, so the value and verdict will not reflect the real market.</p>
        <form className={styles.entry} onSubmit={submit} aria-label="New property">
          <fieldset>
            <legend>Address</legend>
            <label>Street address<input name="address" required maxLength={120} /></label>
            <label>City<input name="city" required maxLength={120} /></label>
            <label>ZIP<input name="zip" required inputMode="numeric" pattern="\d{5}" title="5 digits" /></label>
            <label>County
              <select name="county"><option>Clackamas</option><option>Multnomah</option><option>Washington</option></select>
            </label>
            {number("latitude", "Latitude (optional)", false, "any")}
            {number("longitude", "Longitude (optional)", false, "any")}
          </fieldset>
          <p className={styles.note}>*Without latitude and longitude, the home is placed in the middle of its city.</p>
          <fieldset>
            <legend>The home</legend>
            <label>Property type
              <select name="property_type">{TYPES.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
            </label>
            <label>Zoning
              <select name="zoning_code" defaultValue="R-7">{["R-5", "R-7", "R-10", "RRFF-5", "EFU"].map((z) => <option key={z}>{z}</option>)}</select>
            </label>
            {number("living_sqft", "Living area (sq ft)", true)}
            {number("list_price", "List or asking price ($)", true)}
            {number("annual_tax", "Annual property tax ($)", true, "any")}
            {number("lot_acres", "Lot size (acres, optional for a condo)", false, "any")}
            {number("bedrooms", "Bedrooms (optional)")}
            {number("bathrooms", "Bathrooms (optional)", false, "0.5")}
            {number("year_built", "Year built (optional)")}
          </fieldset>
          <fieldset>
            <legend>Your numbers (optional)</legend>
            <label>Condition
              <select name="condition"><option value="">Use an estimate</option>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            {number("repair_cost", "Repair cost ($)")}
            {number("monthly_rent", "Monthly rent ($)")}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <button disabled={saving}>{saving ? "Adding…" : "Add and analyze"}</button>
        </form>
      </main>
    </>
  );
}
