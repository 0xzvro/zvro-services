-- A product can hand out an uploaded file instead of a download link. The file is in the private
-- R2 bucket under file_key. When it is set, it is used and download_url is ignored.
ALTER TABLE product_delivery ADD COLUMN file_key TEXT;
ALTER TABLE product_delivery ADD COLUMN file_name TEXT NOT NULL DEFAULT '';
ALTER TABLE product_delivery ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0;
