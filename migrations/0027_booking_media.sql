-- Store only the ID of an item in the local library. A choice masks the
-- existing uploaded backgrounds without deleting them. As with 0021,
-- check the format here and the exact list at save and render time.
ALTER TABLE users ADD COLUMN booking_media TEXT
  CHECK (booking_media IS NULL OR booking_media GLOB 'photo-[0-9][0-9]' OR booking_media GLOB 'video-[0-9][0-9]');
ALTER TABLE teams ADD COLUMN booking_media TEXT
  CHECK (booking_media IS NULL OR booking_media GLOB 'photo-[0-9][0-9]' OR booking_media GLOB 'video-[0-9][0-9]');
