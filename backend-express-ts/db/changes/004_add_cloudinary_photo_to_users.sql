-- DAW-69: profile photo for a user, stored on Cloudinary.
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains these columns for fresh databases.
--
-- photo_public_id is the Cloudinary public_id (used to delete the image), photo_url its HTTPS URL.

ALTER TABLE users
  ADD COLUMN photo_public_id VARCHAR(255) NULL AFTER bio,
  ADD COLUMN photo_url       VARCHAR(500) NULL AFTER photo_public_id;
