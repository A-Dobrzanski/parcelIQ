import { parseArgs } from "node:util";
import pg from "pg";
import { type ImportResult, importProperties, importSales } from "./importer";

const { values } = parseArgs({
  options: {
    file: { type: "string", default: "data/properties.csv" },
    sales: { type: "string", default: "data/sales.csv" },
  },
});
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const report = (file: string, r: ImportResult) => {
  console.log(`${file}: read ${r.read}, inserted ${r.inserted}, updated ${r.updated}, rejected ${r.rejected} (batch ${r.batchId})`);
  for (const e of r.errors.slice(0, 10)) console.log(`  row ${e.row}: ${e.field ?? "-"}: ${e.reason}`);
  if (r.errors.length > 10) console.log(`  ...${r.errors.length - 10} more in import_errors`);
};
try {
  report(values.file, await importProperties(client, values.file));
  report(values.sales, await importSales(client, values.sales));
} finally {
  await client.end();
}
