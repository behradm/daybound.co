/**
 * Where each new account came from (migration 0034, `SignupSourceRepository`
 * in ports.ts). One row per account, written once.
 */

import type { SignupSourceRepository } from '../../ports.js'

export function createSignupSourceRepository(session: D1DatabaseSession): SignupSourceRepository {
  return {
    async record(userId, source, now) {
      // OR IGNORE: the account's first row stands; nothing ever rewrites it.
      await session
        .prepare('INSERT OR IGNORE INTO signup_sources (user_id, first_page, source, created_at) VALUES (?,?,?,?)')
        .bind(userId, source.firstPage, source.source, now)
        .run()
    },
    async forUser(userId) {
      const row = await session
        .prepare('SELECT first_page, source FROM signup_sources WHERE user_id = ?')
        .bind(userId)
        .first<{ first_page: string; source: string }>()
      return row ? { firstPage: row.first_page, source: row.source } : null
    },
    async counts(since, until) {
      // Trial: the account ever started a subscription. Paying: its
      // subscription is `active` now; trialing, past_due and canceled are not.
      const rows = await session
        .prepare(
          `SELECT s.first_page AS first_page, s.source AS source, COUNT(*) AS signups,
                  SUM(CASE WHEN b.stripe_subscription_id IS NOT NULL OR (b.status IS NOT NULL AND b.status != 'none') THEN 1 ELSE 0 END) AS trials,
                  SUM(CASE WHEN b.status = 'active' THEN 1 ELSE 0 END) AS paying
           FROM signup_sources s
           LEFT JOIN billing_accounts b ON b.user_id = s.user_id
           WHERE s.created_at >= ? AND s.created_at < ?
           GROUP BY s.first_page, s.source`,
        )
        .bind(since, until)
        .all<{ first_page: string; source: string; signups: number; trials: number; paying: number }>()
      return rows.results.map((r) => ({
        firstPage: String(r.first_page),
        source: String(r.source),
        signups: Number(r.signups),
        trials: Number(r.trials ?? 0),
        paying: Number(r.paying ?? 0),
      }))
    },
  }
}
