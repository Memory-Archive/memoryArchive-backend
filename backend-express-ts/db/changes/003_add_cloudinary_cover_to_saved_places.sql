-- DAW-143: cover photo uploaded for a saved place, stored on Cloudinary.
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains these columns for fresh databases.
--
-- cover_public_id is the Cloudinary public_id (used to delete the image), cover_url its HTTPS URL.
-- cover_media_id (from 001) stays: it is for choosing one of the user's memory photos instead.

ALTER TABLE saved_places
  ADD COLUMN cover_public_id VARCHAR(255) NULL AFTER cover_media_id,
  ADD COLUMN cover_url       VARCHAR(500) NULL AFTER cover_public_id;
