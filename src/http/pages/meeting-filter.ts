import { appIcon } from './dashboard-icons.js'

/** The full set of links/fields still works when scripts are off. */
export function meetingFilter(count: number): string {
  if (count < 6) return ''
  return `<div class="db-filter" hidden>
    <label>${appIcon('search', 17)}
      <input type="search" data-meeting-search aria-label="Search meeting types" placeholder="Search by name or duration" autocomplete="off">
    </label>
    <p role="status"></p>
  </div>`
}
