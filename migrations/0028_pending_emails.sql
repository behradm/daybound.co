-- Emails that must not be lost (pt9): every email about a cancellation, a
-- withdrawal, a refund to make by hand, a duplicate subscription, or a plan
-- ended outside Daybound. Stored here BEFORE it is sent, and marked sent
-- only after the email provider accepted it; the 5-minute cron sends what
-- is still open (once a day's worth of tries is used up, it gives up with a
-- log line). Additive, forward-only (ADR-0006 §4).
--
--   id          stable identity of the email (e.g. "<declaration id>:receipt",
--               "outside:<subscription>:<Stripe event>"): storing the same
--               email twice stores it once
--   claimed_at  set while one worker sends it, so the cron and the request
--               that queued it never both send; a claim older than 10
--               minutes (a crash mid-send) is taken over
--
-- Sent and given-up rows are deleted after 30 days by the same cron.

CREATE TABLE IF NOT EXISTS pending_emails (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  to_address   TEXT NOT NULL,
  to_name      TEXT,
  subject      TEXT NOT NULL,
  text_body    TEXT NOT NULL,
  html_body    TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  claimed_at   INTEGER,
  last_error   TEXT,
  sent_at      INTEGER,
  gave_up_at   INTEGER
);
CREATE INDEX IF NOT EXISTS pending_emails_open_idx ON pending_emails (sent_at, gave_up_at, created_at);

-- A duplicate subscription Daybound is ending (two payment pages confirmed
-- for one account). Recorded BEFORE it is refunded or cancelled, so a retry
-- or the cron can always finish it — even once Stripe shows it cancelled:
--   pending   recorded; the refund and the cancel may or may not have happened
--   settled   refunded (or the refund failed: `outcome` says so) and cancelled
--   notified  support's note is stored in pending_emails (which sends it)
CREATE TABLE IF NOT EXISTS duplicate_subscriptions (
  subscription_id       TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL,
  kept_subscription_id  TEXT NOT NULL,
  state                 TEXT NOT NULL CHECK (state IN ('pending', 'settled', 'notified')),
  outcome               TEXT,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS duplicate_subscriptions_open_idx ON duplicate_subscriptions (state, created_at);
