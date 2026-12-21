-- Public holidays close a host's booking times (pt13). One row per host, and
-- only once they change something or a holiday calendar is found in their
-- calendar list: NO row means the defaults — holidays ON, country automatic.
-- That is what makes the feature apply to every existing host with no
-- backfill. Additive, forward-only (ADR-0006 §4).
--
--   enabled           1 = public holidays close the day (the default)
--   country           ISO 3166 code the host picked; NULL = automatic
--   region            the holiday library's state/region code within
--                     `country` (e.g. ENG, BY); only used with a picked country
--   detected_country  the country of a Google holiday calendar the host
--                     follows; NULL = none found. Found when a calendar is
--                     connected or reconnected, when calendar choices are
--                     saved, when the Calendars page lists the calendars, and
--                     once for every existing host by the scheduled job
--   detected_from     that calendar's display name, to tell the host why
--   detected_checked_at  when the calendar list was last looked at; NULL =
--                     never, which is what the scheduled job's one-time
--                     check for existing hosts picks up
--   keep_open_json    JSON array of YYYY-MM-DD holiday dates the host keeps
--                     open (works on)
--
-- Nothing here comes from inside a calendar event: only the list of calendar
-- NAMES the host already sees on the Calendars page.

CREATE TABLE IF NOT EXISTS holiday_settings (
  user_id           TEXT PRIMARY KEY,
  enabled           INTEGER NOT NULL DEFAULT 1,
  country           TEXT,
  region            TEXT,
  detected_country  TEXT,
  detected_from     TEXT,
  detected_checked_at INTEGER,
  keep_open_json    TEXT NOT NULL DEFAULT '[]',
  updated_at        INTEGER NOT NULL
);
