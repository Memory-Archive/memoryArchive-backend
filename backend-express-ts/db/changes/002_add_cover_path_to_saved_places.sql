-- DAW-143: uploaded cover photo for a saved place.
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains this column for fresh databases.
--
-- cover_path is the file's path inside the server's uploads folder, e.g. "saved-places/<uuid>.jpg".
-- cover_media_id (from 001) stays: it is for choosing one of the user's memory photos instead.

ALTER TABLE saved_places
  ADD COLUMN cover_path VARCHAR(255) NULL AFTER cover_media_id;
