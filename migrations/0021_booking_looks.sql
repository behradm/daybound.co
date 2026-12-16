-- Ready-made looks for the booking page, on top of 0020's colours and
-- background image: a preset id (one of the 10 looks in
-- core/domain/look-presets.ts), a font pairing id, the owner's own logo, a
-- background video, and a welcome headline and note. Same two owners as
-- 0020: a host (users) and a team (teams). All optional; NULL everywhere
-- means the page looks exactly as before. Additive.
--
-- The app validates every value on save and again on render; the CHECKs
-- are the last line, so a value written some other way still cannot become
-- CSS, a URL or an oversized text.
--   - preset and font are ids: lower-case letters, digits and "-", at most
--     24 characters. WHICH ids exist is the app's list, not the schema's,
--     so adding a look later needs no table rebuild.
--   - the logo is an uploaded image's THUMBNAIL key (as users.avatar_key).
--   - the video key is 64 hex characters + "-v.mp4" or "-v.webm": the
--     SHA-256 of the file and the container its signature bytes showed.
--   - headline and note are plain text, escaped on render; length() counts
--     characters, and an empty string is stored as NULL.
--
-- GLOB patterns stay short on purpose (see 0020 and dev-docs/lessons.md):
-- D1 refuses writes when a pattern is too complex.
ALTER TABLE users ADD COLUMN booking_preset TEXT
  CHECK (booking_preset IS NULL OR (length(booking_preset) BETWEEN 1 AND 24 AND booking_preset NOT GLOB '*[^a-z0-9-]*'));
ALTER TABLE users ADD COLUMN booking_font TEXT
  CHECK (booking_font IS NULL OR (length(booking_font) BETWEEN 1 AND 24 AND booking_font NOT GLOB '*[^a-z0-9-]*'));
ALTER TABLE users ADD COLUMN booking_logo_key TEXT
  CHECK (booking_logo_key IS NULL OR (length(booking_logo_key) = 75 AND substr(booking_logo_key, 65) = '-thumb.webp' AND substr(booking_logo_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE users ADD COLUMN booking_video_key TEXT
  CHECK (booking_video_key IS NULL OR (substr(booking_video_key, 65) IN ('-v.mp4', '-v.webm') AND length(booking_video_key) IN (70, 71) AND substr(booking_video_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE users ADD COLUMN booking_headline TEXT
  CHECK (booking_headline IS NULL OR length(booking_headline) BETWEEN 1 AND 80);
ALTER TABLE users ADD COLUMN booking_note TEXT
  CHECK (booking_note IS NULL OR length(booking_note) BETWEEN 1 AND 280);
ALTER TABLE teams ADD COLUMN booking_preset TEXT
  CHECK (booking_preset IS NULL OR (length(booking_preset) BETWEEN 1 AND 24 AND booking_preset NOT GLOB '*[^a-z0-9-]*'));
ALTER TABLE teams ADD COLUMN booking_font TEXT
  CHECK (booking_font IS NULL OR (length(booking_font) BETWEEN 1 AND 24 AND booking_font NOT GLOB '*[^a-z0-9-]*'));
ALTER TABLE teams ADD COLUMN booking_logo_key TEXT
  CHECK (booking_logo_key IS NULL OR (length(booking_logo_key) = 75 AND substr(booking_logo_key, 65) = '-thumb.webp' AND substr(booking_logo_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE teams ADD COLUMN booking_video_key TEXT
  CHECK (booking_video_key IS NULL OR (substr(booking_video_key, 65) IN ('-v.mp4', '-v.webm') AND length(booking_video_key) IN (70, 71) AND substr(booking_video_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE teams ADD COLUMN booking_headline TEXT
  CHECK (booking_headline IS NULL OR length(booking_headline) BETWEEN 1 AND 80);
ALTER TABLE teams ADD COLUMN booking_note TEXT
  CHECK (booking_note IS NULL OR length(booking_note) BETWEEN 1 AND 280);
