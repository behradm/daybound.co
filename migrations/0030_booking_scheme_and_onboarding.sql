-- Light or dark: the style of a booking page without a ready-made look.
-- NULL follows the guest's own setting, as every page did before. Set by
-- onboarding from the host's company website, and in the look editor.
-- Same two owners as 0029. Additive.
ALTER TABLE users ADD COLUMN booking_scheme TEXT
  CHECK (booking_scheme IS NULL OR booking_scheme IN ('light', 'dark'));
ALTER TABLE teams ADD COLUMN booking_scheme TEXT
  CHECK (booking_scheme IS NULL OR booking_scheme IN ('light', 'dark'));

-- The colour a ready-made look's artwork is redrawn in: the brand colour
-- onboarding read from the host's website, so the page wears the look in
-- their colour. NULL keeps the artwork's own colours.
ALTER TABLE users ADD COLUMN booking_tint TEXT;
ALTER TABLE teams ADD COLUMN booking_tint TEXT;

-- When the account finished or skipped onboarding (/dashboard/welcome).
-- NULL sends the next sign-in there once, existing accounts included.
ALTER TABLE users ADD COLUMN onboarded_at INTEGER;
