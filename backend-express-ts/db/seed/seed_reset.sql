-- Removes everything seed_demo_data.sql added (every row whose id starts with 5eed),
-- so the seed can be loaded again. Places it gave to existing memories are cleared (the places are seed
-- rows too); the other values it filled in on existing rows stay.
SET FOREIGN_KEY_CHECKS = 0;
START TRANSACTION;
DELETE FROM media_comparisons WHERE id LIKE '5eed%' OR user_id LIKE '5eed%' OR left_media_asset_id LIKE '5eed%' OR right_media_asset_id LIKE '5eed%';
DELETE FROM recommendation_feedback WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM activity_logs WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
UPDATE activity_logs SET memory_id = NULL WHERE memory_id LIKE '5eed%';
UPDATE activity_logs SET collection_id = NULL WHERE collection_id LIKE '5eed%';
DELETE FROM notifications WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM reminders WHERE id LIKE '5eed%' OR user_id LIKE '5eed%' OR memory_id LIKE '5eed%' OR saved_place_id LIKE '5eed%';
DELETE FROM reactions WHERE user_id LIKE '5eed%' OR memory_id LIKE '5eed%';
DELETE FROM comments WHERE id LIKE '5eed%' OR user_id LIKE '5eed%' OR memory_id LIKE '5eed%';
DELETE FROM collection_invitations WHERE id LIKE '5eed%' OR collection_id LIKE '5eed%' OR invited_by_user_id LIKE '5eed%' OR invitee_user_id LIKE '5eed%';
DELETE FROM collection_members WHERE collection_id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM collection_memories WHERE collection_id LIKE '5eed%' OR memory_id LIKE '5eed%';
UPDATE collection_memories SET added_by = NULL WHERE added_by LIKE '5eed%';
UPDATE collections SET cover_media_id = NULL WHERE cover_media_id LIKE '5eed%';
DELETE FROM collections WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
UPDATE saved_places SET cover_media_id = NULL WHERE cover_media_id LIKE '5eed%';
DELETE FROM saved_places WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM memory_tags WHERE memory_id LIKE '5eed%' OR tag_id LIKE '5eed%';
DELETE FROM media_assets WHERE id LIKE '5eed%' OR user_id LIKE '5eed%' OR memory_id LIKE '5eed%';
DELETE FROM memories WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM tags WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM friendships WHERE id LIKE '5eed%' OR requester_id LIKE '5eed%' OR addressee_id LIKE '5eed%';
DELETE FROM auth_sessions WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM password_reset_tokens WHERE id LIKE '5eed%' OR user_id LIKE '5eed%';
DELETE FROM users WHERE id LIKE '5eed%';
UPDATE memories SET place_id = NULL WHERE place_id LIKE '5eed%';
DELETE FROM places WHERE id LIKE '5eed%';
COMMIT;
SET FOREIGN_KEY_CHECKS = 1;
