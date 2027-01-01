-- Unique visitors without cookies (pt25, second version). Additive,
-- forward-only (ADR-0006 §4), and independent of 0032 and 0033.
--
--   site_visitors   the visitor codes seen on a UTC day, so the same visitor
--                   is counted once that day. A code is a hash of the day's
--                   random value, the site, the IP address and the browser's
--                   user agent; the IP address and the user agent are never
--                   stored. The rows of a day are deleted when it is over.
--                   No account, no email address and no page is kept with a
--                   code.
--
--   site_counting   the UTC day page views and unique visitors are counted
--                   from: one row, written once by the 5-minute job. The
--                   counts themselves are kept for 3 months, so without it
--                   a day from before counting began could not be told from
--                   a day without visits.
--
-- The day's random value is NOT in this database: a deleted row can be
-- brought back for 30 days (Time Travel), and a value that comes back makes
-- the old codes workable again. It lives in the KV namespace, which has no
-- such history, and expires there when its day is over (adapters/scheduled.ts).

CREATE TABLE IF NOT EXISTS site_visitors (
  day   TEXT NOT NULL,
  code  TEXT NOT NULL,
  PRIMARY KEY (day, code)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS site_counting (
  what   TEXT PRIMARY KEY,
  since  TEXT NOT NULL
) WITHOUT ROWID;
