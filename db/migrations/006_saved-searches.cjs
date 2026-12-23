exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE saved_searches (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text NOT NULL,
      query text NOT NULL,
      saved_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX saved_searches_name_idx ON saved_searches (lower(name));
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP TABLE saved_searches;");
};
