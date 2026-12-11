CREATE TABLE IF NOT EXISTS alalamia_operations (
  id smallint PRIMARY KEY CHECK (id = 1),
  revision bigint NOT NULL CHECK (revision >= 0),
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);
