import { MAX_POLL_PARTICIPANTS, MAX_POLL_PLACES } from '../../core/domain/polls.js'
import { escapeHtml } from './booking.js'
import { appIcon } from './dashboard-icons.js'

/** Textareas remain the source of the POST for both the plain form and row editor. */
export function pollExtras(draft: { places: string; invitees: string }): string {
  const section = (key: 'places' | 'invitees') => {
    const guests = key === 'invitees'
    const title = guests ? 'Guest list' : 'Places to vote on'
    const item = guests ? 'guest' : 'place'
    const limit = guests ? MAX_POLL_PARTICIPANTS : MAX_POLL_PLACES
    const hint = guests
      ? 'Only you see this list. Mark anyone who must attend to prioritise their times. Share the link yourself. Everyone listed gets an invitation when you book.'
      : 'Let guests vote on up to ' + limit + ' places. You choose the location when you book.'
    const instructions = guests
      ? 'One email per line. You can include a name before the address. Begin a line with * for someone who must attend.'
      : 'Enter one place per line.'
    const fields = guests
      ? `<input type="text" data-name maxlength="100" aria-label="Name (optional)" placeholder="Name (optional)" autocomplete="off">
        <input type="email" data-email maxlength="254" aria-label="Email" placeholder="Email" autocomplete="off">
        <label><input type="checkbox"> Must attend</label>`
      : '<input type="text" data-place maxlength="100" aria-label="Place" placeholder="Place" autocomplete="off">'
    return `<details class="pl-extra" data-limit="${limit}"${draft[key] ? ' open' : ''}>
  <summary>${appIcon(guests ? 'teams' : 'pin')}${title}<span class="pl-extra-count"></span></summary>
  <div class="pl-entries">
    <p>${hint}</p>
    <div data-plain>
      <label for="${key}">${instructions}</label>
      <textarea id="${key}" name="${key}" maxlength="${guests ? 10000 : 1000}" rows="3" placeholder=" ">${escapeHtml(draft[key])}</textarea>
    </div>
    <template>
      <div class="pl-entry" role="group">
        ${fields}
        <button type="button" class="pl-remove" aria-label="Remove ${item}">${appIcon('close', 16)}</button>
      </div>
    </template>
    <div class="pl-rows"></div>
    <button type="button" class="pl-add" hidden>${appIcon('plus', 16)}Add ${item}</button>
    <p role="status"></p>
  </div>
</details>`
  }
  return section('places') + section('invitees')
}
