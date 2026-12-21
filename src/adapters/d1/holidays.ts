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
    async saveDetected(userId, country, from, now) {
      await session
        .prepare(
          `INSERT INTO holiday_settings (user_id, detected_country, detected_from, updated_at)
           VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT(user_id) DO UPDATE SET
             detected_country = excluded.detected_country, detected_from = excluded.detected_from,
             updated_at = excluded.updated_at`,
        )
        .bind(userId, country, from, now)
        .run()
    },
  }
}
