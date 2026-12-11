-- DAW-41 part 2: saved place area + cover photo.
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains these columns for fresh databases.

ALTER TABLE saved_places
  ADD COLUMN area           VARCHAR(120) NULL AFTER is_favourite,
  ADD COLUMN cover_media_id CHAR(36)     NULL AFTER area,
  ADD KEY saved_places_cover_idx (cover_media_id),
  ADD CONSTRAINT saved_places_cover_fk
    FOREIGN KEY (cover_media_id) REFERENCES media_assets (id) ON DELETE SET NULL;
