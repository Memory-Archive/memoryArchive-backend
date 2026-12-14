-- DAW-69: uploaded profile photo for a user.
-- Run once on the shared database after this PR is merged, then write "applied" in the PR.
-- schema.mysql.sql already contains this column for fresh databases.
--
-- photo_path is the file's path inside the server's uploads folder, e.g. "profile-photos/<uuid>.jpg".

ALTER TABLE users
  ADD COLUMN photo_path VARCHAR(255) NULL AFTER bio;
