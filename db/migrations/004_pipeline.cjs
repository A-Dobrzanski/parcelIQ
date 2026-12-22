exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE saved_properties (
      property_id bigint PRIMARY KEY REFERENCES properties (id) ON DELETE CASCADE,
      stage text NOT NULL DEFAULT 'watching'
        CHECK (stage IN ('watching', 'researching', 'contacted', 'offer_made', 'under_contract', 'closed', 'passed')),
      deal_type text NOT NULL CHECK (deal_type IN ('flip', 'hold', 'land')),
      next_step text,
      due_date date,
      offer_amount integer CHECK (offer_amount >= 0),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE pipeline_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      property_id bigint NOT NULL REFERENCES saved_properties (property_id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('note', 'stage')),
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX pipeline_events_property_idx ON pipeline_events (property_id, id);
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP TABLE pipeline_events; DROP TABLE saved_properties;");
};
