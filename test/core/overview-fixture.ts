import { buildInsightsReport, periodFrom } from '../../src/core/domain/insights.js'
import type { DashboardHomeData } from '../../src/http/pages/dashboard.js'

/** An overview with no bookings on its first page and no numbers yet. */
export const EMPTY_OVERVIEW: Pick<DashboardHomeData, 'bookings' | 'insights'> = {
  bookings: { view: 'upcoming', rows: [], page: 1, more: false },
  insights: {
    report: buildInsightsReport({ period: periodFrom(undefined, Date.UTC(2026, 8, 1)), eventTypes: [], bookings: [], views: null }),
    scope: 'mine',
    viewsEnabled: false,
  },
}
