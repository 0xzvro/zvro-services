-- A product can be sold for several license lengths, each with its own price and its own keys.
-- The lengths are listed in public/assets/js/licenses.js. A product with no rows here is sold at products.price_cents.
CREATE TABLE IF NOT EXISTS product_licenses (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  license TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  PRIMARY KEY (product_id, license)
);

-- Which length a key is for, and which one was bought. '' is a product sold without lengths.
ALTER TABLE product_keys ADD COLUMN license TEXT NOT NULL DEFAULT '';
ALTER TABLE order_items ADD COLUMN license TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS product_keys_license_idx ON product_keys(product_id, license, order_item_id);
