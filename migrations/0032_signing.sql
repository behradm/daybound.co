-- Contracts (pt17): a PDF goes out, people sign it, everyone gets a sealed copy.
-- Additive, forward-only (ADR-0006 §4). Files live in the blob store under
-- `sign/`, which no public route serves.

-- One contract, or one template (`kind`). A template is a contract that is
-- never sent: sending copies it.
CREATE TABLE IF NOT EXISTS sign_envelopes (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,
  kind              TEXT NOT NULL DEFAULT 'contract',  -- contract | template
  status            TEXT NOT NULL DEFAULT 'draft',     -- draft | scheduled | sent | sealing | completed | declined | voided | expired
  title             TEXT NOT NULL,
  message           TEXT NOT NULL DEFAULT '',
  ordered           INTEGER NOT NULL DEFAULT 0,        -- 1 = one signer after the other
  remind_days       INTEGER,                           -- remind every N days; NULL = never
  deadline_days     INTEGER,                           -- days to sign, counted from sending
  payment_url       TEXT NOT NULL DEFAULT '',
  fields_json       TEXT NOT NULL DEFAULT '[]',
  uploads_json      TEXT NOT NULL DEFAULT '[]',        -- files asked from signers
  upload_keep_days  INTEGER NOT NULL DEFAULT 30,       -- uploaded files are deleted after this
  template_id       TEXT,
  booking_id        TEXT,
  send_at           INTEGER,
  sent_at           INTEGER,
  expires_at        INTEGER,
  finished_at       INTEGER,                           -- completed, declined, voided or expired
  reason            TEXT NOT NULL DEFAULT '',
  certificate_key   TEXT,
  certificate_sha   TEXT,
  sealing_at        INTEGER,                           -- when a sealing or finishing step last started
  told_at           INTEGER,                           -- the finished copy has been emailed to everyone
  revision          INTEGER NOT NULL DEFAULT 1,
  edit_key          TEXT NOT NULL DEFAULT '',          -- the save that last touched the row
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sign_envelopes_user_idx ON sign_envelopes (user_id, kind, updated_at);
CREATE INDEX IF NOT EXISTS sign_envelopes_status_idx ON sign_envelopes (status, send_at);
CREATE INDEX IF NOT EXISTS sign_envelopes_booking_idx ON sign_envelopes (booking_id);
CREATE INDEX IF NOT EXISTS sign_envelopes_certificate_idx ON sign_envelopes (certificate_sha);

CREATE TABLE IF NOT EXISTS sign_documents (
  id            TEXT PRIMARY KEY,
  envelope_id   TEXT NOT NULL,
  position      INTEGER NOT NULL,
  name          TEXT NOT NULL,
  pages_json    TEXT NOT NULL,                         -- [[width, height], …] in points, as shown
  size          INTEGER NOT NULL,
  source_key    TEXT NOT NULL,
  source_sha    TEXT NOT NULL,
  sealed_key    TEXT,
  sealed_sha    TEXT
);
CREATE INDEX IF NOT EXISTS sign_documents_envelope_idx ON sign_documents (envelope_id, position);
CREATE INDEX IF NOT EXISTS sign_documents_sealed_idx ON sign_documents (sealed_sha);

CREATE TABLE IF NOT EXISTS sign_recipients (
  id               TEXT PRIMARY KEY,
  envelope_id      TEXT NOT NULL,
  position         INTEGER NOT NULL,
  role             TEXT NOT NULL,                      -- signer | approver | copy
  name             TEXT NOT NULL DEFAULT '',
  email            TEXT NOT NULL DEFAULT '',
  auth             TEXT NOT NULL DEFAULT 'none',       -- none | code (agreed in advance) | email (one-time code)
  access_hash      TEXT,
  link_version     INTEGER NOT NULL DEFAULT 1,         -- raised to kill links already sent
  status           TEXT NOT NULL DEFAULT 'waiting',    -- waiting | notified | viewed | done | declined
  notified_at      INTEGER,                            -- when a run took on emailing the link
  mailed_at        INTEGER,                            -- that email is in the queue
  viewed_at        INTEGER,
  done_at          INTEGER,
  reminded_at      INTEGER,
  reminders        INTEGER NOT NULL DEFAULT 0,
  -- What the person did, written in one statement with status = 'done'.
  values_json      TEXT NOT NULL DEFAULT '{}',
  signature_key    TEXT,
  initials_key     TEXT,
  method           TEXT,                               -- typed | drawn | uploaded
  consent          TEXT,                               -- the exact sentence agreed to
  ip               TEXT,
  user_agent       TEXT,
  verified_by      TEXT,                               -- how the person was checked: link | code | email
  -- One-time code.
  code_hash        TEXT,
  code_expires_at  INTEGER,
  code_attempts    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sign_recipients_envelope_idx ON sign_recipients (envelope_id, position);

-- Files signers send back (an ID, a tax form). One per request, replaceable.
CREATE TABLE IF NOT EXISTS sign_uploads (
  id            TEXT PRIMARY KEY,
  envelope_id   TEXT NOT NULL,
  recipient_id  TEXT NOT NULL,
  request_id    TEXT NOT NULL,
  file_name     TEXT NOT NULL,
  content_type  TEXT NOT NULL,
  size          INTEGER NOT NULL,
  blob_key      TEXT NOT NULL,
  uploaded_at   INTEGER NOT NULL,
  delete_at     INTEGER NOT NULL,
  deleted_at    INTEGER,
  UNIQUE (recipient_id, request_id)
);
CREATE INDEX IF NOT EXISTS sign_uploads_envelope_idx ON sign_uploads (envelope_id);
CREATE INDEX IF NOT EXISTS sign_uploads_delete_idx ON sign_uploads (deleted_at, delete_at);

-- The audit trail: what happened, when, by whom.
CREATE TABLE IF NOT EXISTS sign_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  envelope_id   TEXT NOT NULL,
  at            INTEGER NOT NULL,
  kind          TEXT NOT NULL,
  actor         TEXT NOT NULL DEFAULT '',
  detail        TEXT NOT NULL DEFAULT '',
  ip            TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sign_events_envelope_idx ON sign_events (envelope_id, id);

-- "Bookings of this event type get this contract."
CREATE TABLE IF NOT EXISTS sign_rules (
  event_type_id  TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,                        -- whose template, and who the contract is from
  template_id    TEXT NOT NULL,
  timing         TEXT NOT NULL,                        -- booked | after
  enabled_at     INTEGER NOT NULL                      -- earlier bookings are left alone
);
CREATE INDEX IF NOT EXISTS sign_rules_template_idx ON sign_rules (template_id);
CREATE INDEX IF NOT EXISTS sign_rules_user_idx ON sign_rules (user_id);

-- One row per booking a rule has dealt with; the primary key is what makes
-- it happen once.
CREATE TABLE IF NOT EXISTS sign_booking_sends (
  booking_id    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  envelope_id   TEXT,
  status        TEXT NOT NULL,                         -- sending | sent | stopped | failed
  reason        TEXT NOT NULL DEFAULT '',
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sign_booking_sends_status_idx ON sign_booking_sends (status, updated_at);
CREATE INDEX IF NOT EXISTS sign_booking_sends_user_idx ON sign_booking_sends (user_id);

-- Files to remove from the blob store. A file is listed before it is stored,
-- and again by the triggers below whenever a row lets go of it, in the same
-- transaction. The scheduled job deletes what no row uses, so a step that
-- breaks off never leaves someone's ID or contract behind.
CREATE TABLE IF NOT EXISTS sign_trash (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  blob_key   TEXT NOT NULL,
  due_at     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sign_trash_due_idx ON sign_trash (due_at);

CREATE TRIGGER IF NOT EXISTS sign_envelopes_trash AFTER DELETE ON sign_envelopes WHEN OLD.certificate_key IS NOT NULL
BEGIN
  INSERT INTO sign_trash (blob_key) VALUES (OLD.certificate_key);
END;
CREATE TRIGGER IF NOT EXISTS sign_documents_trash AFTER DELETE ON sign_documents
BEGIN
  INSERT INTO sign_trash (blob_key) SELECT value FROM json_each(json_array(OLD.source_key, OLD.sealed_key)) WHERE value IS NOT NULL;
END;
CREATE TRIGGER IF NOT EXISTS sign_recipients_trash AFTER DELETE ON sign_recipients WHEN COALESCE(OLD.signature_key, OLD.initials_key) IS NOT NULL
BEGIN
  INSERT INTO sign_trash (blob_key) SELECT value FROM json_each(json_array(OLD.signature_key, OLD.initials_key)) WHERE value IS NOT NULL;
END;
CREATE TRIGGER IF NOT EXISTS sign_uploads_trash AFTER DELETE ON sign_uploads
BEGIN
  INSERT INTO sign_trash (blob_key) VALUES (OLD.blob_key);
END;
CREATE TRIGGER IF NOT EXISTS sign_uploads_replaced AFTER UPDATE OF blob_key ON sign_uploads WHEN OLD.blob_key <> NEW.blob_key
BEGIN
  INSERT INTO sign_trash (blob_key) VALUES (OLD.blob_key);
END;
