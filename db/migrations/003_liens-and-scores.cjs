exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE liens (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      property_id bigint NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
      lien_type text NOT NULL CHECK (lien_type IN ('tax', 'judgment', 'construction', 'hoa', 'city')),
      amount integer NOT NULL CHECK (amount > 0),
      recorded_date date NOT NULL,
      UNIQUE (property_id, lien_type, recorded_date)
    );

    CREATE TABLE property_scores (
      property_id bigint NOT NULL REFERENCES properties (id) ON DELETE CASCADE,
      deal_type text NOT NULL CHECK (deal_type IN ('flip', 'hold', 'land')),
      score smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
      parts jsonb NOT NULL,
      scored_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (property_id, deal_type)
    );
    CREATE INDEX property_scores_rank_idx ON property_scores (deal_type, score DESC, property_id DESC);
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP TABLE property_scores; DROP TABLE liens;");
};
