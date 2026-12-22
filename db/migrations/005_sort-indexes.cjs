// High-to-low sorts put blanks last, which the ascending indexes cannot serve.
exports.up = (pgm) => {
  pgm.sql(`
    CREATE INDEX properties_price_desc_idx ON properties (list_price DESC NULLS LAST, id DESC);
    CREATE INDEX properties_acres_desc_idx ON properties (lot_acres DESC NULLS LAST, id DESC);
    CREATE INDEX properties_year_desc_idx ON properties (year_built DESC NULLS LAST, id DESC);
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP INDEX properties_price_desc_idx, properties_acres_desc_idx, properties_year_desc_idx;");
};
