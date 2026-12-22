-- Contracts (pt17): templates shared with a team, and deleting finished
-- contracts by themselves. Additive, forward-only (ADR-0006 §4).

-- On a template: the team that may use it. It counts only while both its
-- owner and the person using it are in that team.
ALTER TABLE sign_envelopes ADD COLUMN team_id TEXT;
CREATE INDEX IF NOT EXISTS sign_envelopes_team_idx ON sign_envelopes (team_id);

-- One row per user who ever set the rule.
CREATE TABLE IF NOT EXISTS sign_settings (
  user_id            TEXT PRIMARY KEY,
  delete_after_days  INTEGER,                          -- counted from the day a contract closed; NULL = never
  set_at             INTEGER NOT NULL                  -- nothing is deleted in the first 7 days after a change
);
