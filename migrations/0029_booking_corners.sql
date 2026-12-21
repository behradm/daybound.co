-- How rounded the booking page is: buttons, fields, time slots and the
-- card. One of three fixed styles; NULL keeps the ready-made look's own
-- corners, or the standard page's. Set by onboarding from the host's
-- company website, and in the look editor. Same two owners as 0020/0021.
-- Additive.
ALTER TABLE users ADD COLUMN booking_corners TEXT
  CHECK (booking_corners IS NULL OR booking_corners IN ('sharp', 'soft', 'round'));
ALTER TABLE teams ADD COLUMN booking_corners TEXT
  CHECK (booking_corners IS NULL OR booking_corners IN ('sharp', 'soft', 'round'));
