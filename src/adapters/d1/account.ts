/**
 * Account deletion storage (`AccountRepository`, core/domain/account.ts).
 *
 * One batch, so D1 applies all of it or none of it: a failure part-way can
 * never leave a user row that still signs in with half its data gone. The
 * refusal guards run INSIDE the batch as its first statement — the same
 * "scalar subquery into a NOT NULL column" trick `event_type_hosts` uses:
 * when a guard holds, the statement writes NULL into `users.email`, the
 * NOT NULL constraint fails, and D1 rolls back the whole batch (verified on
 * production D1 for `createWithLocks`, and covered by test/workers/account.test.ts).
 *
 * `?1` is the user id and `?2` is `now`. Numbered parameters are SQLite's
 * own and D1 supports them.
 *
 * Every table that names a user, and what happens to it:
 *
 *   users                  the row is deleted (last)
 *   sessions               deleted — every device is signed out
 *   passkeys               deleted — none of them signs in again
 *   webauthn_challenges    the user's passkey registrations in progress, deleted
 *   magic_link_tokens      deleted (matched by the user's email)
 *   api_keys, webhooks     deleted
 *   oauth_grants, oauth_codes  deleted — every connected app loses access
 *   oauth_spent_refresh_tokens  those of the user's grants, deleted
 *   calendar_connections   deleted (the caller revokes the grant first where it can)
 *   schedules              the user's own deleted; `created_by`/`updated_by`
 *                          naming them on someone else's schedule set to NULL
 *   availability_schedules the legacy one-per-user row, deleted
 *   holiday_settings       the user's public-holiday choices (0031), deleted
 *   event_types            personal ones deleted, and those of teams where
 *                          the user is the only member
 *   event_type_hosts       the user's rows deleted, and every row of a deleted event type
 *   team_members           the user's memberships deleted
 *   teams                  deleted where the user was the only member
 *   rr_assignments         the user's rows, and those of deleted teams, deleted
 *   notification_channels  the user's, and those of deleted teams, deleted
 *   slug_claims            the user's, and those of deleted teams, deleted
 *   bookings               hosted by the user alone: deleted (the caller has
 *                          already cancelled the future ones). On a meeting
 *                          type that goes with the account, hosted by anyone:
 *                          upcoming ones are cancelled by the caller first
 *                          (the batch refuses while one is left); past ones
 *                          of OTHER hosts are kept, their meeting type gone. Shared with
 *                          other hosts: kept, the user removed from
 *                          `host_user_ids_json` and, if they were the primary
 *                          host, the next host made primary
 *   slot_locks, slot_holds the user's deleted
 *   polls, poll_participants  the user's polls, and polls on deleted event types, deleted
 *   sign_envelopes and its sign_documents, sign_recipients, sign_uploads and
 *   sign_events            the user's contracts and templates, deleted (the caller
 *                          cancels open ones first and removes the files after)
 *   sign_trash             their files, listed for removal by triggers on the tables above
 *   sign_rules             the user's, and those of deleted event types, deleted
 *   sign_booking_sends,
 *   sign_settings          the user's deleted
 *   idempotency_keys       booking replays on deleted event types deleted (no user column)
 *   team_invitations       sent by the user, addressed to their email, or of a
 *                          deleted team: deleted
 *   users / teams look columns (booking_accent, booking_bg_color,
 *                          booking_bg_image_key, and 0021's preset, font,
 *                          logo, video and welcome text) go with their row; the caller
 *                          removes the image files once nothing uses them
 */

import type { AccountRepository } from '../../ports.js'
import { COMPANY_LOGO_KEY } from '../../core/domain/media.js'
import { isConstraintViolation } from './repositories.js'

/** Teams in which ?1 is the only member. Stable until `team_members` is touched, which is why that delete comes late. */
const SOLO_TEAMS = `(SELECT tm.team_id FROM team_members tm
  WHERE tm.user_id = ?1
    AND NOT EXISTS (SELECT 1 FROM team_members o WHERE o.team_id = tm.team_id AND o.user_id <> ?1))`

/** Event types that go with the account: personal ones, and those of solo teams. */
const OWNED_EVENT_TYPES = `(SELECT id FROM event_types WHERE owner_user_id = ?1 OR owner_team_id IN ${SOLO_TEAMS})`

/** Bookings ?1 is on, as primary host or in the host list. */
const HOSTS_BOOKING = `(bookings.host_user_id = ?1
  OR EXISTS (SELECT 1 FROM json_each(bookings.host_user_ids_json) WHERE value = ?1))`

export function createAccountRepository(session: D1DatabaseSession): AccountRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)

  return {
    async deleteUser(userId, now) {
      const exists = await session.prepare('SELECT 1 AS one FROM users WHERE id = ?').bind(userId).first()
      if (!exists) return 'gone'

      const statements = [
        // ---- guards: any of them true → NOT NULL violation → nothing below lands ----
        q(
          `UPDATE users SET email = NULL
           WHERE id = ?1 AND (
             (role = 'admin' AND (SELECT COUNT(*) FROM users WHERE role = 'admin') <= 1)
             OR EXISTS (
               SELECT 1 FROM team_members tm
               WHERE tm.user_id = ?1 AND tm.role IN ('owner', 'admin')
                 AND EXISTS (SELECT 1 FROM team_members o WHERE o.team_id = tm.team_id AND o.user_id <> ?1)
                 AND NOT EXISTS (
                   SELECT 1 FROM team_members a
                   WHERE a.team_id = tm.team_id AND a.user_id <> ?1 AND a.role IN ('owner', 'admin'))
             )
             OR EXISTS (
               SELECT 1 FROM bookings
               WHERE status = 'confirmed' AND start_utc > ?2 AND ${HOSTS_BOOKING}
             )
             -- Any host, including a former member's: the meeting types that
             -- go with the account must not leave a live booking behind.
             OR EXISTS (
               SELECT 1 FROM bookings
               WHERE status = 'confirmed' AND start_utc > ?2 AND event_type_id IN ${OWNED_EVENT_TYPES}
             )
           )`,
          userId, now,
        ),

        // ---- what hangs off the event types and teams that are going ----
        q(
          `DELETE FROM idempotency_keys WHERE EXISTS (
             SELECT 1 FROM event_types et
             WHERE et.id IN ${OWNED_EVENT_TYPES}
               AND substr(idempotency_keys.scope, 1, length(et.id) + 9) = 'booking:' || et.id || ':')`,
          userId,
        ),
        q(`DELETE FROM slot_holds WHERE (host_user_id = ?1 OR event_type_id IN ${OWNED_EVENT_TYPES})`, userId),
        q(`DELETE FROM slot_locks WHERE host_user_id = ?1`, userId),
        q(
          `DELETE FROM poll_participants WHERE poll_id IN (
             SELECT id FROM polls WHERE host_user_id = ?1 OR event_type_id IN ${OWNED_EVENT_TYPES})`,
          userId,
        ),
        q(`DELETE FROM polls WHERE (host_user_id = ?1 OR event_type_id IN ${OWNED_EVENT_TYPES})`, userId),

        ...['sign_documents', 'sign_recipients', 'sign_uploads', 'sign_events'].map((t) =>
          q(`DELETE FROM ${t} WHERE envelope_id IN (SELECT id FROM sign_envelopes WHERE user_id = ?1)`, userId),
        ),
        q(`DELETE FROM sign_envelopes WHERE user_id = ?1`, userId),
        q(`DELETE FROM sign_rules WHERE (user_id = ?1 OR event_type_id IN ${OWNED_EVENT_TYPES})`, userId),
        q(`DELETE FROM sign_booking_sends WHERE user_id = ?1`, userId),
        q(`DELETE FROM sign_settings WHERE user_id = ?1`, userId),

        // ---- bookings: alone → deleted; shared → kept without the user ----
        q(
          `DELETE FROM bookings WHERE host_user_id = ?1
             AND NOT EXISTS (SELECT 1 FROM json_each(bookings.host_user_ids_json) WHERE value <> ?1)`,
          userId,
        ),
        // Every SET expression reads the row as it was, so the primary host
        // is chosen from the list before the user is taken out of it.
        q(
          `UPDATE bookings SET
             host_user_id = CASE WHEN host_user_id = ?1
               THEN (SELECT value FROM json_each(bookings.host_user_ids_json) WHERE value <> ?1 ORDER BY key LIMIT 1)
               ELSE host_user_id END,
             host_user_ids_json = (
               SELECT json_group_array(value) FROM (
                 SELECT value FROM json_each(bookings.host_user_ids_json) WHERE value <> ?1 ORDER BY key))
           WHERE ${HOSTS_BOOKING}`,
          userId,
        ),

        // Before the user row (the email lookup) and the teams (SOLO_TEAMS).
        q(
          `DELETE FROM team_invitations
           WHERE invited_by = ?1
              OR email = (SELECT lower(email) FROM users WHERE id = ?1)
              OR team_id IN ${SOLO_TEAMS}`,
          userId,
        ),
        q(`DELETE FROM event_type_hosts WHERE (user_id = ?1 OR event_type_id IN ${OWNED_EVENT_TYPES})`, userId),
        q(`DELETE FROM rr_assignments WHERE (user_id = ?1 OR team_id IN ${SOLO_TEAMS})`, userId),
        q(
          `DELETE FROM notification_channels WHERE (
             (owner_kind = 'user' AND owner_id = ?1) OR (owner_kind = 'team' AND owner_id IN ${SOLO_TEAMS}))`,
          userId,
        ),
        q(
          `DELETE FROM slug_claims WHERE (
             (kind = 'user' AND owner_id = ?1) OR (kind = 'team' AND owner_id IN ${SOLO_TEAMS}))`,
          userId,
        ),
        // Event types and teams last among the team-scoped deletes: every
        // statement above resolves them through SOLO_TEAMS / OWNED_EVENT_TYPES.
        q(`DELETE FROM event_types WHERE id IN ${OWNED_EVENT_TYPES}`, userId),
        q(`DELETE FROM teams WHERE id IN ${SOLO_TEAMS}`, userId),
        q(`DELETE FROM team_members WHERE user_id = ?1`, userId),

        // ---- the user's own rows ----
        q(`DELETE FROM schedules WHERE user_id = ?1`, userId),
        q(
          `UPDATE schedules SET
             created_by = CASE WHEN created_by = ?1 THEN NULL ELSE created_by END,
             updated_by = CASE WHEN updated_by = ?1 THEN NULL ELSE updated_by END
           WHERE (created_by = ?1 OR updated_by = ?1)`,
          userId,
        ),
        q(`DELETE FROM availability_schedules WHERE user_id = ?1`, userId),
        q(`DELETE FROM holiday_settings WHERE user_id = ?1`, userId),
        q(`DELETE FROM calendar_connections WHERE user_id = ?1`, userId),
        q(`DELETE FROM api_keys WHERE user_id = ?1`, userId),
        q(`DELETE FROM oauth_spent_refresh_tokens WHERE grant_id IN (SELECT id FROM oauth_grants WHERE user_id = ?1)`, userId),
        q(`DELETE FROM oauth_grants WHERE user_id = ?1`, userId),
        q(`DELETE FROM oauth_codes WHERE user_id = ?1`, userId),
        q(`DELETE FROM webhooks WHERE user_id = ?1`, userId),
        q(`DELETE FROM magic_link_tokens WHERE email = (SELECT email FROM users WHERE id = ?1)`, userId),
        q(`DELETE FROM passkeys WHERE user_id = ?1`, userId),
        q(`DELETE FROM webauthn_challenges WHERE user_id = ?1`, userId),
        q(`DELETE FROM sessions WHERE user_id = ?1`, userId),
        q(`DELETE FROM users WHERE id = ?1`, userId),
      ]

      try {
        await session.batch(statements)
      } catch (err) {
        if (isConstraintViolation(err)) return 'refused'
        throw err
      }
      return 'deleted'
    },

    async revokeAllAccess(userId) {
      await session.batch([
        q(`DELETE FROM sessions WHERE user_id = ?1`, userId),
        q(`DELETE FROM api_keys WHERE user_id = ?1`, userId),
        q(`DELETE FROM oauth_spent_refresh_tokens WHERE grant_id IN (SELECT id FROM oauth_grants WHERE user_id = ?1)`, userId),
        q(`DELETE FROM oauth_grants WHERE user_id = ?1`, userId),
        q(`DELETE FROM oauth_codes WHERE user_id = ?1`, userId),
      ])
    },

    async upcomingBookingIdsOnDeletedEventTypes(userId, now) {
      const rows = await session
        .prepare(
          `SELECT id FROM bookings
           WHERE status = 'confirmed' AND start_utc > ?2 AND event_type_id IN ${OWNED_EVENT_TYPES}
           ORDER BY start_utc`,
        )
        .bind(userId, now)
        .all<{ id: string }>()
      return rows.results.map((r) => r.id)
    },

    async upcomingBookingIdsOnConnections(connectionIds, now) {
      if (connectionIds.length === 0) return []
      // The reference is a JSON object keyed by connection id, so the keys
      // are matched, not the text: a booking counts whether or not the
      // connection's owner is still one of its hosts.
      const marks = connectionIds.map((_, i) => `?${i + 2}`).join(',')
      const rows = await session
        .prepare(
          `SELECT id FROM bookings
           WHERE status = 'confirmed' AND start_utc > ?1
             AND EXISTS (SELECT 1 FROM json_each(bookings.external_event_ids_json) WHERE key IN (${marks}))
           ORDER BY start_utc`,
        )
        .bind(now, ...connectionIds)
        .all<{ id: string }>()
      return rows.results.map((r) => r.id)
    },

    async imageInUse(key) {
      const row = await session
        .prepare(
          `SELECT
             EXISTS (SELECT 1 FROM users WHERE avatar_key = ?1 OR booking_bg_image_key = ?1 OR booking_logo_key = ?1)
             OR EXISTS (SELECT 1 FROM teams WHERE logo_key = ?1 OR booking_bg_image_key = ?1 OR booking_logo_key = ?1)
             OR EXISTS (SELECT 1 FROM event_types WHERE logo_key = ?1)
             OR EXISTS (SELECT 1 FROM instance_settings WHERE key = ?2 AND value = ?1) AS used`,
        )
        .bind(key, COMPANY_LOGO_KEY)
        .first<{ used: number }>()
      return Number(row?.used ?? 0) === 1
    },

    async videoInUse(key) {
      const row = await session
        .prepare(
          `SELECT
             EXISTS (SELECT 1 FROM users WHERE booking_video_key = ?1)
             OR EXISTS (SELECT 1 FROM teams WHERE booking_video_key = ?1) AS used`,
        )
        .bind(key)
        .first<{ used: number }>()
      return Number(row?.used ?? 0) === 1
    },
  }
}
