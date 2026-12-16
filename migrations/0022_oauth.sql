-- OAuth 2.1 for the MCP server (pt4): Claude and ChatGPT connectors sign in
-- with a Daybound account instead of pasting an API key. Additive.
--
--   oauth_clients  apps registered through Dynamic Client Registration
--                  (RFC 7591). Public clients only: no secret is issued, PKCE
--                  is what proves the code's owner. Not tied to a user.
--   oauth_codes    one-time authorization codes, 10 minutes, stored as a
--                  SHA-256 hash; redeeming deletes the row.
--   oauth_grants   one row per "app X may act for user Y": the current
--                  access and refresh token, both as SHA-256 hashes.
--                  Deleting the row is revoking the connection.
--   oauth_spent_refresh_tokens
--                  every refresh token a grant has used up, by hash, for the
--                  grant's whole life — so ANY earlier refresh token
--                  presented again, however many rotations ago, is
--                  recognised and ends the grant (OAuth 2.1 §4.3.1). Goes
--                  with the grant.
--
-- Raw tokens are never stored: a copy of this table signs nobody in.

CREATE TABLE IF NOT EXISTS oauth_clients (
  id                 TEXT PRIMARY KEY,
  client_name        TEXT NOT NULL CHECK (length(client_name) BETWEEN 1 AND 100),
  redirect_uris_json TEXT NOT NULL,
  created_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scopes_json    TEXT NOT NULL,
  resource       TEXT NOT NULL,
  expires_at     INTEGER NOT NULL,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_codes_user_idx ON oauth_codes (user_id);

CREATE TABLE IF NOT EXISTS oauth_grants (
  id                    TEXT PRIMARY KEY,
  client_id             TEXT NOT NULL,
  user_id               TEXT NOT NULL,
  scopes_json           TEXT NOT NULL,
  resource              TEXT NOT NULL,
  access_hash           TEXT NOT NULL,
  access_expires_at     INTEGER NOT NULL,
  refresh_hash          TEXT NOT NULL,
  refresh_expires_at    INTEGER NOT NULL,
  last_used_at          INTEGER,
  created_at            INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS oauth_grants_access_idx ON oauth_grants (access_hash);
CREATE UNIQUE INDEX IF NOT EXISTS oauth_grants_refresh_idx ON oauth_grants (refresh_hash);

CREATE TABLE IF NOT EXISTS oauth_spent_refresh_tokens (
  refresh_hash TEXT PRIMARY KEY,
  grant_id     TEXT NOT NULL,
  spent_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_spent_refresh_grant_idx ON oauth_spent_refresh_tokens (grant_id);
CREATE INDEX IF NOT EXISTS oauth_grants_user_idx ON oauth_grants (user_id);
