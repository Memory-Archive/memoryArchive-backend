-- Cloudinary photo storage: keep the delivery URL next to the public_id (storage_key).
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains this column for fresh databases.
-- No media rows were saved before this change, so NOT NULL is safe.

ALTER TABLE media_assets
  ADD COLUMN secure_url VARCHAR(500) NOT NULL AFTER storage_key;
