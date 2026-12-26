-- The storefront's words, links and small pictures, edited from the Dev page. content is JSON that
-- holds only the parts that differ from BUILT_IN in public/assets/js/site-content.js, so no row
-- means the original storefront. The CHECK keeps it to a single row.
CREATE TABLE IF NOT EXISTS site_content (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
