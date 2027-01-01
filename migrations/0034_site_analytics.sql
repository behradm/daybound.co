-- Visitor analytics (pt25): which public page, and which source, brings
-- sign-ups, trials and paying customers. Additive, forward-only (ADR-0006 §4),
-- and independent of 0032 and 0033: it runs before or after them.
--
--   signup_sources      one row per NEW account: the first public page of the
--                       visit that led to the sign-up and where that visit
--                       came from (a site's host, a campaign's utm_source,
--                       'direct', 'booking-page' or 'unknown'). Written once,
--                       when the account is created; deleted with the
--                       account. Accounts from before this migration have no
--                       row and are not reported.
--   magic_link_tokens   first_page, source: the same two values, carried on
--                       the emailed sign-in link's row, because the link is
--                       often opened in another browser or on another device.
--                       NULL for links sent before this migration.
--   users               can_view_analytics: 1 = may open /dashboard/analytics
--                       without being an admin. Set only from the admin page.

CREATE TABLE IF NOT EXISTS signup_sources (
  user_id     TEXT PRIMARY KEY,
  first_page  TEXT NOT NULL,
  source      TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS signup_sources_created_idx ON signup_sources (created_at);

ALTER TABLE magic_link_tokens ADD COLUMN first_page TEXT;
ALTER TABLE magic_link_tokens ADD COLUMN source TEXT;

ALTER TABLE users ADD COLUMN can_view_analytics INTEGER NOT NULL DEFAULT 0;
