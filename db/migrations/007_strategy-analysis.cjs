exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE property_overrides (
      property_id bigint PRIMARY KEY REFERENCES properties (id) ON DELETE CASCADE,
      condition text CHECK (condition IN ('turnkey', 'cosmetic', 'major', 'gut')),
      repair_cost integer CHECK (repair_cost >= 0),
      monthly_rent integer CHECK (monthly_rent >= 0)
    );
    -- One row, holding only the assumptions that were changed from the defaults.
    CREATE TABLE analysis_settings (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      assumptions jsonb NOT NULL
    );
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP TABLE property_overrides; DROP TABLE analysis_settings;");
};
