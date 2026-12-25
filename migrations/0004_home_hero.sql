-- The home page's top section, edited from the Dev page. No row means the text and
-- artwork built into public/index.html. The CHECK keeps it to a single row.
CREATE TABLE IF NOT EXISTS home_hero (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  title TEXT NOT NULL,
  lede TEXT NOT NULL DEFAULT '',
  button_label TEXT NOT NULL,
  -- NULL means the built-in line artwork.
  image_key TEXT,
  source_key TEXT,
  image_width INTEGER,
  image_height INTEGER,
  updated_at TEXT NOT NULL
);
