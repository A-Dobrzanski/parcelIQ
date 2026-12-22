import { once } from "node:events";
import { createWriteStream, type WriteStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import { parseArgs } from "node:util";
import { type BadRow, withBadRows } from "./generator";

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "100000" },
    seed: { type: "string", default: "1" },
    "bad-rows": { type: "string", default: "0" },
    out: { type: "string", default: "data" },
  },
});
const whole = (name: "count" | "seed" | "bad-rows") => {
  const n = Number(values[name]);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
};
const count = whole("count"), seed = whole("seed"), badCount = whole("bad-rows");
if (badCount > count) throw new Error("--bad-rows cannot exceed --count");

const cell = (value: unknown) => {
  if (value === null) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const write = async (stream: WriteStream, line: string) => {
  if (!stream.write(line + "\n")) await once(stream, "drain");
};

await mkdir(values.out, { recursive: true });
const open = (name: string) => createWriteStream(join(values.out, name));
const files = {
  csv: open("properties.csv"), json: open("properties.ndjson"),
  salesCsv: open("sales.csv"), salesJson: open("sales.ndjson"),
  liensCsv: open("liens.csv"), liensJson: open("liens.ndjson"),
};
const bad: BadRow[] = [];
let header = false, salesCount = 0, lienCount = 0;
await write(files.salesCsv, "source,source_id,sale_date,sale_price");
await write(files.liensCsv, "source,source_id,lien_type,amount,recorded_date");

for (const item of withBadRows(count, seed, badCount)) {
  if (!header) { await write(files.csv, Object.keys(item.property).join()); header = true; }
  await write(files.csv, Object.values(item.property).map(cell).join());
  await write(files.json, JSON.stringify(item.property));
  for (const sale of item.sales) {
    await write(files.salesCsv, Object.values(sale).map(cell).join());
    await write(files.salesJson, JSON.stringify(sale));
    salesCount++;
  }
  for (const lien of item.liens) {
    await write(files.liensCsv, Object.values(lien).map(cell).join());
    await write(files.liensJson, JSON.stringify(lien));
    lienCount++;
  }
  if (item.bad) bad.push(item.bad);
}

for (const stream of Object.values(files)) { stream.end(); await finished(stream); }
await writeFile(join(values.out, "bad-rows.json"), JSON.stringify(bad, null, 2) + "\n");
console.log(`Wrote ${count} properties, ${salesCount} sales, ${lienCount} liens and ${bad.length} bad rows to ${values.out}/`);
