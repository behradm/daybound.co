-- Paid accounts (pt9): each account's Stripe subscription, and the Stripe
-- events already handled. Additive, forward-only (ADR-0006 §4).
--
--   billing_accounts   one row per account that ever started a checkout.
--                      Written only from what Daybound reads back from
--                      Stripe's API (webhook or return from Checkout), never
--                      from a form. `status` is Stripe's subscription status
--                      ('trialing', 'active', 'past_due', 'canceled', …) or
--                      'none' before the first one. Times are epoch ms.
--                      The row is deliberately NOT deleted with the account:
--                      the seat job finds an orphaned row and cancels its
--                      subscription in Stripe, so nobody is charged for a
--                      deleted account.
--   stripe_events      the id of every webhook event processed, so a retried
--                      or duplicated delivery is handled once.

CREATE TABLE IF NOT EXISTS billing_accounts (
  user_id                 TEXT PRIMARY KEY,
  stripe_customer_id      TEXT,
  stripe_subscription_id  TEXT,
  status                  TEXT NOT NULL DEFAULT 'none',
  period                  TEXT CHECK (period IS NULL OR period IN ('monthly', 'yearly')),
  seats                   INTEGER NOT NULL DEFAULT 0,
  trial_end               INTEGER,
  cancel_at_period_end    INTEGER NOT NULL DEFAULT 0,
  current_period_end      INTEGER,
  updated_at              INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS billing_accounts_subscription_idx ON billing_accounts (stripe_subscription_id);
CREATE INDEX IF NOT EXISTS billing_accounts_customer_idx ON billing_accounts (stripe_customer_id);

CREATE TABLE IF NOT EXISTS stripe_events (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  received_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stripe_events_received_idx ON stripe_events (received_at);
