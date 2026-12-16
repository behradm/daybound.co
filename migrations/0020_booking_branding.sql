-- Each host's and each team's own look on their booking pages: an accent
-- colour (buttons, chosen times, links), a background colour, and a
-- background image. All optional; NULL everywhere means the page looks
-- exactly as before. A team-owned event type uses its team's look, a
-- personal one its host's (core/domain/booking-look.ts).
--
-- Colours are "#rrggbb" only. The app validates them on save and again on
-- render; the CHECKs below are the last line, so a value written some other
-- way (a console, a future import) still cannot become CSS. The image column
-- holds the uploaded image's THUMBNAIL key, the same convention as
-- users.avatar_key; the page shows its "-bg.jpg" sibling (core/domain/media.ts).
--
-- The GLOB patterns stay short on purpose: D1 accepts a long pattern in
-- the DDL but then refuses every write with "LIKE or GLOB pattern too
-- complex" (a 61-character one did, 16.12.2026). Additive.
ALTER TABLE users ADD COLUMN booking_accent TEXT
  CHECK (booking_accent IS NULL OR (length(booking_accent) = 7 AND substr(booking_accent, 1, 1) = '#' AND lower(substr(booking_accent, 2)) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE users ADD COLUMN booking_bg_color TEXT
  CHECK (booking_bg_color IS NULL OR (length(booking_bg_color) = 7 AND substr(booking_bg_color, 1, 1) = '#' AND lower(substr(booking_bg_color, 2)) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE users ADD COLUMN booking_bg_image_key TEXT
  CHECK (booking_bg_image_key IS NULL OR (length(booking_bg_image_key) = 75 AND substr(booking_bg_image_key, 65) = '-thumb.webp' AND substr(booking_bg_image_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE teams ADD COLUMN booking_accent TEXT
  CHECK (booking_accent IS NULL OR (length(booking_accent) = 7 AND substr(booking_accent, 1, 1) = '#' AND lower(substr(booking_accent, 2)) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE teams ADD COLUMN booking_bg_color TEXT
  CHECK (booking_bg_color IS NULL OR (length(booking_bg_color) = 7 AND substr(booking_bg_color, 1, 1) = '#' AND lower(substr(booking_bg_color, 2)) NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE teams ADD COLUMN booking_bg_image_key TEXT
  CHECK (booking_bg_image_key IS NULL OR (length(booking_bg_image_key) = 75 AND substr(booking_bg_image_key, 65) = '-thumb.webp' AND substr(booking_bg_image_key, 1, 64) NOT GLOB '*[^0-9a-f]*'));
