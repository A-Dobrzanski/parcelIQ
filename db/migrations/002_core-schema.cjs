exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE zoning_codes (
      code text PRIMARY KEY,
      name text NOT NULL,
      category text NOT NULL CHECK (category IN ('urban_residential', 'rural_residential', 'farm')),
      min_lot_acres numeric(10,3) CHECK (min_lot_acres > 0),
      notes text
    );

    INSERT INTO zoning_codes (code, name, category, min_lot_acres, notes) VALUES
      ('R-5', 'Urban residential, 5,000 sq ft', 'urban_residential', 0.115, 'Illustrative'),
      ('R-7', 'Urban residential, 7,000 sq ft', 'urban_residential', 0.161, 'Illustrative'),
      ('R-10', 'Urban residential, 10,000 sq ft', 'urban_residential', 0.230, 'Illustrative'),
      ('RRFF-5', 'Rural Residential Farm Forest, 5 acre', 'rural_residential', 5, 'Illustrative'),
      ('EFU', 'Exclusive Farm Use', 'farm', 80, 'Illustrative');

    CREATE TABLE properties (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      source text NOT NULL,
      source_id text NOT NULL,
      apn text NOT NULL,
      address text NOT NULL,
      city text NOT NULL,
      zip text NOT NULL,
      county text NOT NULL CHECK (county IN ('Clackamas', 'Multnomah', 'Washington')),
      property_type text NOT NULL CHECK (property_type IN
        ('single_family', 'townhouse', 'condo', 'multifamily', 'manufactured', 'land')),
      status text NOT NULL CHECK (status IN ('active', 'pending', 'sold', 'off_market')),
      bedrooms smallint CHECK (bedrooms >= 0),
      bathrooms numeric(3,1) CHECK (bathrooms >= 0),
      living_sqft integer CHECK (living_sqft > 0),
      lot_acres numeric(10,3) CHECK (lot_acres >= 0),
      year_built smallint CHECK (year_built BETWEEN 1800 AND 2100),
      zoning_code text NOT NULL REFERENCES zoning_codes (code),
      list_price integer CHECK (list_price >= 0),
      rmv_land integer NOT NULL CHECK (rmv_land >= 0),
      rmv_improvement integer NOT NULL CHECK (rmv_improvement >= 0),
      assessed_value integer NOT NULL CHECK (assessed_value >= 0),
      tax_rate_per_1000 numeric(7,4) NOT NULL CHECK (tax_rate_per_1000 >= 0),
      location geometry(Point, 4326) NOT NULL,
      parcel geometry(MultiPolygon, 4326),
      attributes jsonb NOT NULL DEFAULT '{}',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (source, source_id),
      CONSTRAINT av_within_rmv CHECK (assessed_value <= rmv_land::bigint + rmv_improvement),
      CONSTRAINT lot_required CHECK (property_type = 'condo' OR (lot_acres IS NOT NULL AND lot_acres > 0)),
      CONSTRAINT land_has_no_building CHECK (property_type <> 'land'
        OR num_nonnulls(bedrooms, bathrooms, living_sqft, year_built) = 0)
    );

    CREATE INDEX properties_location_idx ON properties USING gist (location);
    CREATE INDEX properties_parcel_idx ON properties USING gist (parcel);
    CREATE INDEX properties_search_idx ON properties (county, property_type, status);
    CREATE INDEX properties_price_idx ON properties (list_price);
    CREATE INDEX properties_acres_idx ON properties (lot_acres);

    CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END $$;
    CREATE TRIGGER properties_updated_at BEFORE UPDATE ON properties
      FOR EACH ROW EXECUTE FUNCTION set_updated_at();

    CREATE TABLE sales (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      property_id bigint NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
      sale_date date NOT NULL,
      sale_price integer NOT NULL CHECK (sale_price > 0),
      UNIQUE (property_id, sale_date)
    );

    CREATE TABLE import_batches (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      file_name text NOT NULL,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      rows_read integer NOT NULL DEFAULT 0,
      rows_inserted integer NOT NULL DEFAULT 0,
      rows_updated integer NOT NULL DEFAULT 0,
      rows_rejected integer NOT NULL DEFAULT 0
    );

    CREATE TABLE import_errors (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      batch_id bigint NOT NULL REFERENCES import_batches (id) ON DELETE CASCADE,
      row_number integer NOT NULL,
      field text,
      reason text NOT NULL,
      raw_row text NOT NULL
    );
    CREATE INDEX import_errors_batch_idx ON import_errors (batch_id);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE import_errors, import_batches, sales, properties, zoning_codes;
    DROP FUNCTION set_updated_at();
  `);
};
