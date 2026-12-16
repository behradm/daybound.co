-- Team invitations by email, with consent. A team admin invites an
-- address; the person becomes a member only after signing in with that
-- exact address and pressing Accept (core/domain/team-invites.ts).
--
-- Only the SHA-256 of the emailed token is stored, the same as magic links:
-- reading this table does not yield a working link. One row per (team,
-- email): inviting the same address again replaces the row, so the earlier
-- link stops working. Accepting or declining deletes the row in the same
-- statement that checks it, so an invitation is used once.
--
-- Forward-only and additive (ADR-0006 §4): a new table, nothing existing
-- changes.
CREATE TABLE IF NOT EXISTS team_invitations (
  id          TEXT PRIMARY KEY,                -- inv_…; names the row in forms, not a credential
  team_id     TEXT NOT NULL,
  email       TEXT NOT NULL,                   -- trimmed, lowercase
  role        TEXT NOT NULL DEFAULT 'member',  -- the role the person joins with
  rr_weight   INTEGER NOT NULL DEFAULT 1,      -- the round-robin weight the person joins with
  token_hash  TEXT NOT NULL,                   -- hash of the emailed token; the raw token is never stored
  invited_by  TEXT NOT NULL,                   -- user id of the admin who sent it
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS team_invitations_team_email_idx ON team_invitations (team_id, email);
CREATE UNIQUE INDEX IF NOT EXISTS team_invitations_token_idx ON team_invitations (token_hash);
CREATE INDEX IF NOT EXISTS team_invitations_email_idx ON team_invitations (email);
