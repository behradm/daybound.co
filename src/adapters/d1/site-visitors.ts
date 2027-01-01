/**
 * Unique visitors without cookies (migration 0035, `SiteVisitorRepository`
 * in ports.ts): the visitor codes seen on a UTC day, and the day counting
 * began.
 */

import type { SiteVisitorRepository } from '../../ports.js'

export function createSiteVisitorRepository(session: D1DatabaseSession): SiteVisitorRepository {
  return {
    async firstToday(day, code) {
      // OR IGNORE: of two page views that arrive together, one is the first.
      const result = await session.prepare('INSERT OR IGNORE INTO site_visitors (day, code) VALUES (?, ?)').bind(day, code).run()
      return result.meta.changes === 1
    },
    async forgetBefore(day) {
      await session.prepare('DELETE FROM site_visitors WHERE day < ?').bind(day).run()
    },
    async startCounting(day) {
      await session.prepare("INSERT OR IGNORE INTO site_counting (what, since) VALUES ('page_views', ?)").bind(day).run()
    },
    async countingSince() {
      const row = await session.prepare("SELECT since FROM site_counting WHERE what = 'page_views'").first<{ since: string }>()
      return row?.since ?? null
    },
  }
}
