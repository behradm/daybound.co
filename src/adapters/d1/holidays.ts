/**
 * Holiday settings storage (migration 0031, `HolidaySettingsRepository` in
 * ports.ts). No row = the defaults (holidays on, country automatic).
 */

import type { HolidaySettingsRepository } from '../../ports.js'
import type { HolidaySettings } from '../../core/holidays/holidays.js'

type Row = Record<string, unknown>

function dates(json: unknown): string[] {
  try {
    const v = JSON.parse(String(json ?? '[]')) as unknown
    return Array.isArray(v) ? v.map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : []
  } catch {
    return []
  }
}

function mapRow(r: Row | null | undefined): HolidaySettings | null {
  if (!r) return null
  return {
    enabled: Number(r['enabled']) !== 0,
    country: r['country'] == null ? null : String(r['country']),
    region: r['region'] == null ? null : String(r['region']),
    detectedCountry: r['detected_country'] == null ? null : String(r['detected_country']),
    detectedFrom: r['detected_from'] == null ? null : String(r['detected_from']),
    keepOpen: dates(r['keep_open_json']),
  }
}

export function createHolidaySettingsRepository(session: D1DatabaseSession): HolidaySettingsRepository {
  return {
    async forUser(userId) {
      return mapRow(await session.prepare('SELECT * FROM holiday_settings WHERE user_id = ?').bind(userId).first<Row>())
    },
    async forUsers(userIds) {
      const out = new Map<string, HolidaySettings>()
      if (userIds.length === 0) return out
      const marks = userIds.map(() => '?').join(',')
      const rows = await session
        .prepare(`SELECT * FROM holiday_settings WHERE user_id IN (${marks})`)
        .bind(...userIds)
        .all<Row>()
      for (const r of rows.results ?? []) {
        const s = mapRow(r)
        if (s) out.set(String(r['user_id']), s)
      }
      return out
    },
    async save(userId, s, now) {
      // The detected columns belong to `saveDetected`; a host's own save
      // never overwrites what was found in their calendar list.
      await session
        .prepare(
          `INSERT INTO holiday_settings (user_id, enabled, country, region, keep_open_json, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(user_id) DO UPDATE SET
             enabled = excluded.enabled, country = excluded.country, region = excluded.region,
             keep_open_json = excluded.keep_open_json, updated_at = excluded.updated_at`,
        )
        .bind(userId, s.enabled ? 1 : 0, s.country, s.region, JSON.stringify(s.keepOpen), now)
        .run()
    },
    async saveDetected(userId, found, now) {
      // `found` undefined = the list could not be read completely: keep the
      // country found earlier, only record that a look was attempted.
      const stmt = found === undefined
        ? session
            .prepare(
              `INSERT INTO holiday_settings (user_id, detected_checked_at, updated_at) VALUES (?1, ?2, ?2)
               ON CONFLICT(user_id) DO UPDATE SET detected_checked_at = excluded.detected_checked_at`,
            )
            .bind(userId, now)
        : session
            .prepare(
              `INSERT INTO holiday_settings (user_id, detected_country, detected_from, detected_checked_at, updated_at)
               VALUES (?1, ?2, ?3, ?4, ?4)
               ON CONFLICT(user_id) DO UPDATE SET
                 detected_country = excluded.detected_country, detected_from = excluded.detected_from,
                 detected_checked_at = excluded.detected_checked_at, updated_at = excluded.updated_at`,
            )
            .bind(userId, found?.country ?? null, found?.from ?? null, now)
      await stmt.run()
    },
    async usersNeverChecked(limit) {
      // Hosts with a calendar connection whose calendar list was never
      // looked at: every host that existed before pt13, once each.
      const rows = await session
        .prepare(
          `SELECT DISTINCT cc.user_id AS user_id FROM calendar_connections cc
           LEFT JOIN holiday_settings hs ON hs.user_id = cc.user_id
           WHERE hs.detected_checked_at IS NULL
           ORDER BY cc.user_id LIMIT ?1`,
        )
        .bind(limit)
        .all<Row>()
      return (rows.results ?? []).map((r) => String(r['user_id']))
    },
  }
}
