-- German/EU consumer-law records for paid plans (pt9). Additive,
-- forward-only (ADR-0006 §4).
--
--   billing_orders           one row per order started on Daybound's own
--                            payment page (a Stripe Checkout Session in
--                            `elements` mode). Holds the proof that the
--                            customer ticked the terms box (§ 312j BGB page)
--                            and makes the order confirmation email
--                            (§ 312f BGB) go out once: the webhook and the
--                            return from the payment page both try, the first
--                            one to set `confirmation_sent_at` sends it.
--   contract_requests        step 1 of the public cancel / withdraw forms
--                            (Behrad 17.12.2026: "you insert your email, you
--                            go to your inbox, confirm or keep"): the address
--                            typed, whether it had a plan, the hash of the
--                            single-use link emailed to it, and what became
--                            of it — confirmed (then a declaration row),
--                            kept (nothing changed), or never used. The link
--                            itself is never stored, only its hash.
--   contract_declarations    every cancellation (§ 312k BGB) and withdrawal
--                            (§ 356a BGB) confirmed with the button on the
--                            confirmation page the link opens, kept as proof
--                            of what was declared and when, and what Daybound
--                            did with it. What the person typed is stored as
--                            typed; `matched_user_id` and `subscription_id`
--                            are filled in only from Daybound's and Stripe's
--                            own records.
--
-- None of these tables is deleted with an account: both are evidence a court or a
-- consumer body may ask for (statutory limitation period, 3 years from the
-- end of the year).

CREATE TABLE IF NOT EXISTS billing_orders (
  checkout_session_id   TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL,
  period                TEXT NOT NULL CHECK (period IN ('monthly', 'yearly')),
  seats                 INTEGER NOT NULL,
  unit_amount           INTEGER NOT NULL,
  currency              TEXT NOT NULL,
  trial_days            INTEGER NOT NULL,
  created_at            INTEGER NOT NULL,
  terms_version         TEXT,
  terms_accepted_at     INTEGER,
  subscription_id       TEXT,
  confirmation_sent_at  INTEGER
);
CREATE INDEX IF NOT EXISTS billing_orders_user_idx ON billing_orders (user_id, created_at);

CREATE TABLE IF NOT EXISTS contract_requests (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('cancel', 'withdraw')),
  email            TEXT NOT NULL,
  requested_at     INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  token_hash       TEXT NOT NULL,
  -- 'pending' (link sent), 'no_plan' (no plan found: told so, no link),
  -- 'confirmed', 'kept'.
  status           TEXT NOT NULL CHECK (status IN ('pending', 'no_plan', 'confirmed', 'kept')),
  matched_user_id  TEXT,
  decided_at       INTEGER,
  declaration_id   TEXT
);
CREATE INDEX IF NOT EXISTS contract_requests_email_idx ON contract_requests (email, requested_at);

CREATE TABLE IF NOT EXISTS contract_declarations (
  id               TEXT PRIMARY KEY,
  request_id       TEXT,
  kind             TEXT NOT NULL CHECK (kind IN ('cancel', 'withdraw')),
  received_at      INTEGER NOT NULL,
  name             TEXT NOT NULL,
  email            TEXT NOT NULL,
  contract         TEXT NOT NULL,
  cancel_type      TEXT CHECK (cancel_type IS NULL OR cancel_type IN ('ordinary', 'extraordinary')),
  reason           TEXT,
  wished_end       TEXT,
  matched_user_id  TEXT,
  subscription_id  TEXT,
  outcome          TEXT NOT NULL DEFAULT 'received',
  ends_at          INTEGER,
  refunded_minor   INTEGER,
  processed_at     INTEGER
);
CREATE INDEX IF NOT EXISTS contract_declarations_received_idx ON contract_declarations (received_at);
CREATE INDEX IF NOT EXISTS contract_declarations_email_idx ON contract_declarations (email);
