/**
 * Billing storage (migration 0024, pt9). Reads and writes the primary
 * directly: whether an account may use the product is decided here, and a
 * replica a few seconds behind a just-finished checkout would send a paying
 * customer back to "choose a plan".
 */

import { ENTITLED_STATUSES, isBillingPeriod, type BillingRecord } from '../../core/domain/billing.js'

type Row = Record<string, unknown>

const ENTITLED_SQL = `(${[...ENTITLED_STATUSES].map((s) => `'${s}'`).join(', ')})`

export interface BillingStore {
  get(userId: string): Promise<BillingRecord | null>
  bySubscription(subscriptionId: string): Promise<BillingRecord | null>
  byCustomer(customerId: string): Promise<BillingRecord | null>
  /**
   * Write the record only if the account's stored subscription is still
   * `expectedSubscriptionId` (null = no row, or a row without one). False
   * when another writer got there first: the caller reads again and
   * decides again. This is what keeps two concurrent payment completions
   * from silently overwriting each other (pt9).
   */
  upsertIf(record: BillingRecord, expectedSubscriptionId: string | null): Promise<boolean>
  /** Only the seat count (after Daybound changed the quantity in Stripe). */
  setSeats(userId: string, seats: number, now: number): Promise<void>
  /**
   * Someone else who pays and manages a team this person is in — the person
   * is then covered by that subscription. Null when nobody does.
   */
  coveringPayer(userId: string): Promise<{ userId: string; name: string; email: string; teamName: string } | null>
  /** Everyone in the teams this person manages, themself included when they are in one. */
  peopleManagedBy(userId: string): Promise<Array<{ userId: string; email: string }>>
  /** A team's managers (owner or admin), with their addresses. */
  teamManagers(teamId: string): Promise<Array<{ userId: string; email: string }>>
  /** Every working subscription, and whether its account still exists. */
  listEntitled(): Promise<Array<{ record: BillingRecord; userExists: boolean }>>
  /** True the first time an event id is seen; false for a repeat. */
  claimEvent(id: string, type: string, now: number): Promise<boolean>
  /** Undo a claim whose processing failed, so Stripe's retry is processed. */
  releaseEvent(id: string): Promise<void>
  pruneEvents(before: number): Promise<void>

  /** Record a duplicate subscription to end (migration 0028), before anything is done to it. Once only. */
  recordDuplicate(d: { subscriptionId: string; userId: string; keptSubscriptionId: string }, at: number): Promise<void>
  duplicate(subscriptionId: string): Promise<DuplicateRecord | null>
  /** Refunded (or the refund failed — `outcome` says which) and cancelled. */
  settleDuplicate(subscriptionId: string, outcome: string, at: number): Promise<void>
  /** Support's note is stored (the outbox sends it). */
  duplicateNotified(subscriptionId: string, at: number): Promise<void>
  /** Duplicates not yet notified, oldest first. */
  openDuplicates(limit: number): Promise<string[]>
}

export interface DuplicateRecord {
  subscriptionId: string
  userId: string
  keptSubscriptionId: string
  state: 'pending' | 'settled' | 'notified'
  outcome: string | null
}

function mapRecord(r: Row | null | undefined): BillingRecord | null {
  if (!r) return null
  const period = r['period']
  return {
    userId: String(r['user_id']),
    customerId: r['stripe_customer_id'] == null ? null : String(r['stripe_customer_id']),
    subscriptionId: r['stripe_subscription_id'] == null ? null : String(r['stripe_subscription_id']),
    status: String(r['status'] ?? 'none'),
    period: isBillingPeriod(period) ? period : null,
    seats: Number(r['seats'] ?? 0),
    trialEnd: r['trial_end'] == null ? null : Number(r['trial_end']),
    cancelAtPeriodEnd: Number(r['cancel_at_period_end'] ?? 0) === 1,
    currentPeriodEnd: r['current_period_end'] == null ? null : Number(r['current_period_end']),
    updatedAt: Number(r['updated_at'] ?? 0),
  }
}

export function createD1BillingStore(db: D1Database): BillingStore {
  const q = (sql: string, ...binds: unknown[]) => db.prepare(sql).bind(...binds)

  return {
    async get(userId) {
      return mapRecord(await q('SELECT * FROM billing_accounts WHERE user_id = ?', userId).first<Row>())
    },
    async bySubscription(subscriptionId) {
      return mapRecord(await q('SELECT * FROM billing_accounts WHERE stripe_subscription_id = ? LIMIT 1', subscriptionId).first<Row>())
    },
    async byCustomer(customerId) {
      return mapRecord(
        await q('SELECT * FROM billing_accounts WHERE stripe_customer_id = ? ORDER BY updated_at DESC LIMIT 1', customerId).first<Row>(),
      )
    },
    async upsertIf(r, expected) {
      const res = await q(
        `INSERT INTO billing_accounts
           (user_id, stripe_customer_id, stripe_subscription_id, status, period, seats, trial_end, cancel_at_period_end, current_period_end, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           stripe_customer_id = excluded.stripe_customer_id,
           stripe_subscription_id = excluded.stripe_subscription_id,
           status = excluded.status,
           period = excluded.period,
           seats = excluded.seats,
           trial_end = excluded.trial_end,
           cancel_at_period_end = excluded.cancel_at_period_end,
           current_period_end = excluded.current_period_end,
           updated_at = excluded.updated_at
         WHERE billing_accounts.stripe_subscription_id IS ?`,
        r.userId,
        r.customerId,
        r.subscriptionId,
        r.status,
        r.period,
        r.seats,
        r.trialEnd,
        r.cancelAtPeriodEnd ? 1 : 0,
        r.currentPeriodEnd,
        r.updatedAt,
        expected,
      ).run()
      return (res.meta?.changes ?? 0) === 1
    },
    async setSeats(userId, seats, now) {
      await q('UPDATE billing_accounts SET seats = ?, updated_at = ? WHERE user_id = ?', seats, now, userId).run()
    },
    async coveringPayer(userId) {
      const r = await q(
        `SELECT u.id AS id, u.name AS name, u.email AS email, t.name AS team_name
           FROM team_members me
           JOIN team_members boss ON boss.team_id = me.team_id
                                 AND boss.role IN ('owner', 'admin')
                                 AND boss.user_id <> me.user_id
           JOIN billing_accounts b ON b.user_id = boss.user_id AND b.status IN ${ENTITLED_SQL}
           JOIN users u ON u.id = boss.user_id
           JOIN teams t ON t.id = me.team_id
          WHERE me.user_id = ?
          ORDER BY t.name, u.id
          LIMIT 1`,
        userId,
      ).first<Row>()
      return r ? { userId: String(r['id']), name: String(r['name'] ?? ''), email: String(r['email']), teamName: String(r['team_name'] ?? '') } : null
    },
    async peopleManagedBy(userId) {
      const r = await q(
        `SELECT DISTINCT u.id AS id, u.email AS email
           FROM team_members mine
           JOIN team_members tm ON tm.team_id = mine.team_id
           JOIN users u ON u.id = tm.user_id
          WHERE mine.user_id = ? AND mine.role IN ('owner', 'admin')`,
        userId,
      ).all<Row>()
      return (r.results ?? []).map((x) => ({ userId: String(x['id']), email: String(x['email']) }))
    },
    async teamManagers(teamId) {
      const r = await q(
        `SELECT u.id AS id, u.email AS email FROM team_members tm JOIN users u ON u.id = tm.user_id
          WHERE tm.team_id = ? AND tm.role IN ('owner', 'admin')`,
        teamId,
      ).all<Row>()
      return (r.results ?? []).map((x) => ({ userId: String(x['id']), email: String(x['email']) }))
    },
    async listEntitled() {
      const r = await q(
        `SELECT b.*, CASE WHEN u.id IS NULL THEN 0 ELSE 1 END AS user_exists
           FROM billing_accounts b LEFT JOIN users u ON u.id = b.user_id
          WHERE b.stripe_subscription_id IS NOT NULL AND b.status IN ${ENTITLED_SQL}`,
      ).all<Row>()
      return (r.results ?? []).map((x) => ({ record: mapRecord(x)!, userExists: Number(x['user_exists']) === 1 }))
    },
    async claimEvent(id, type, now) {
      const r = await q('INSERT OR IGNORE INTO stripe_events (id, type, received_at) VALUES (?, ?, ?)', id, type, now).run()
      return (r.meta?.changes ?? 0) === 1
    },
    async releaseEvent(id) {
      await q('DELETE FROM stripe_events WHERE id = ?', id).run()
    },
    async pruneEvents(before) {
      await q('DELETE FROM stripe_events WHERE received_at < ?', before).run()
    },
    async recordDuplicate(d, at) {
      await q(
        `INSERT OR IGNORE INTO duplicate_subscriptions (subscription_id, user_id, kept_subscription_id, state, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)`,
        d.subscriptionId, d.userId, d.keptSubscriptionId, at, at,
      ).run()
    },
    async duplicate(id) {
      const r = await q('SELECT * FROM duplicate_subscriptions WHERE subscription_id = ?', id).first<Row>()
      if (!r) return null
      return {
        subscriptionId: String(r['subscription_id']),
        userId: String(r['user_id']),
        keptSubscriptionId: String(r['kept_subscription_id']),
        state: String(r['state']) as DuplicateRecord['state'],
        outcome: r['outcome'] == null ? null : String(r['outcome']),
      }
    },
    async settleDuplicate(id, outcome, at) {
      await q(`UPDATE duplicate_subscriptions SET state = 'settled', outcome = ?, updated_at = ? WHERE subscription_id = ? AND state = 'pending'`, outcome, at, id).run()
    },
    async duplicateNotified(id, at) {
      await q(`UPDATE duplicate_subscriptions SET state = 'notified', updated_at = ? WHERE subscription_id = ? AND state = 'settled'`, at, id).run()
    },
    async openDuplicates(limit) {
      const r = await q(`SELECT subscription_id FROM duplicate_subscriptions WHERE state != 'notified' ORDER BY created_at LIMIT ?`, limit).all<Row>()
      return (r.results ?? []).map((x) => String(x['subscription_id']))
    },
  }
}
