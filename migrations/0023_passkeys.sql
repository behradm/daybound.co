-- Passkeys (pt8): sign in with Face ID, a fingerprint or the device PIN
-- instead of the email link. Additive.
--
--   passkeys              one row per registered WebAuthn credential. Only
--                         the PUBLIC key is stored: a copy of this table
--                         signs nobody in. `counter` is the authenticator's
--                         signature counter, checked and advanced on every
--                         sign-in (many passkeys always report 0).
--   webauthn_challenges   one row per ceremony in progress, keyed by the
--                         SHA-256 of a random token held in an HttpOnly
--                         cookie of the browser that asked. Single-use
--                         (redeeming deletes the row) and short-lived. A
--                         registration row also names the user and the
--                         session that started it.

CREATE TABLE IF NOT EXISTS passkeys (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  credential_id   TEXT NOT NULL,
  public_key      TEXT NOT NULL,
  counter         INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  device_type     TEXT NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up       INTEGER NOT NULL DEFAULT 0,
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at      INTEGER NOT NULL,
  last_used_at    INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS passkeys_credential_idx ON passkeys (credential_id);
CREATE INDEX IF NOT EXISTS passkeys_user_idx ON passkeys (user_id);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  token_hash   TEXT PRIMARY KEY,
  purpose      TEXT NOT NULL CHECK (purpose IN ('register', 'authenticate')),
  challenge    TEXT NOT NULL,
  user_id      TEXT,
  session_hash TEXT,
  expires_at   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS webauthn_challenges_user_idx ON webauthn_challenges (user_id);
