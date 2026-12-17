/**
 * A host's or a team's page of meeting types, at `/:slug` (Daybound pt2):
 * Calendly's "landing page" embed target — "shows all active personal or
 * team event types" (dev-docs/evidence/pt2-DBA_Looks_And_Embeds/
 * 2026_12_16-Embed_Options_Calendly_TimeTuna.md). The guest picks one and
 * lands on that meeting type's normal booking page.
 *
 * Links always work by themselves. On the full page the browser can also
 * bring that link's availability into the second column, keeping the card
 * and the other meeting types in reach. Launcher teasers stay compact.
 */

import type { EventType, Team, User } from '../../core/domain/types.js'
import type { BookingLook } from '../../core/domain/booking-look.js'
import type { EmbedOptions } from '../embed-options.js'
import { businessCard, avatarHtml, embedQuery, escapeHtml, locationLabel, shellFoot, shellHead } from './booking.js'

export type ProfileOwner = { kind: 'user'; user: User } | { kind: 'team'; team: Team }

/**
 * The meeting types a public `/:slug` page may list: the owner's own (a
 * personal page never lists a team's, a team page never a member's), and
 * only active ones — the same rule as the booking page's `et.active = 1`.
 */
export function publicMeetingTypes(owner: ProfileOwner, types: readonly EventType[]): EventType[] {
  return types.filter((et) => {
    if (!et.active) return false
    return owner.kind === 'user'
      ? et.ownerUserId === owner.user.id && et.ownerTeamId === null
      : et.ownerTeamId === owner.team.id
  })
}

export interface ProfilePageData {
  owner: ProfileOwner
  ownerSlug: string
  eventTypes: EventType[]
  brandName: string
  baseUrl: string
  guestTimezone: string | null
  look: BookingLook | null
  embed: boolean
  embedOptions: EmbedOptions | null
  /** In the corner launcher's panel: this page is its teaser. */
  panel: boolean
}

/**
 * The name the page is headed by — null for a team that hides its name.
 * Never the instance's brand: that is the operator's, not the customer's.
 */
export function profileName(owner: ProfileOwner): string | null {
  if (owner.kind === 'user') return owner.user.name || owner.user.slug
  return owner.team.showName === false ? null : owner.team.name
}

const CHOOSE = 'Choose a meeting type'

function header(d: ProfilePageData): string {
  const name = profileName(d.owner)
  // A team that hides its name has no head row (the booking page's rule):
  // the prompt is the heading. Its own look still applies.
  if (name === null) return `<h1>${CHOOSE}</h1>`
  if (d.owner.kind === 'user') return businessCard(d.owner.user, d.look, 'profile')
  return `<div class="pu-host">
    ${avatarHtml({ key: null, name, size: 56 })}
    <h1 class="pu-host-name">${escapeHtml(name)}</h1>
  </div>`
}

function item(d: ProfilePageData, et: EventType): string {
  const tz = d.guestTimezone ? `?tz=${encodeURIComponent(d.guestTimezone)}` : ''
  const carry = embedQuery(d)
  const query = tz ? `${tz}${carry}` : carry ? `?${carry.slice(1)}` : ''
  const href = `/${encodeURIComponent(d.ownerSlug)}/${encodeURIComponent(et.slug)}${query}`
  const where = locationLabel(et)
  return `<li><a class="pu-home-item" href="${escapeHtml(href)}">
      <span class="pu-home-item-title">${escapeHtml(et.title)}</span>
      <span class="pu-home-item-meta">${et.durationMinutes} min${where ? ` · ${escapeHtml(where)}` : ''}</span>
      ${et.description ? `<span class="pu-home-item-desc">${escapeHtml(et.description)}</span>` : ''}
    </a></li>`
}

export function profilePage(d: ProfilePageData): string {
  const base = d.baseUrl.replace(/\/$/, '')
  const name = profileName(d.owner) ?? CHOOSE
  const operator = d.owner.kind === 'user' ? d.owner.user.company : null
  return (
    shellHead({
      title: `${name} · ${d.brandName}`,
      brandName: d.brandName,
      // Indexed under the bare URL only, like the booking page; the embedded copy is not a page of its own.
      ...(d.embed ? {} : { canonical: `${base}/${encodeURIComponent(d.ownerSlug)}` }),
      look: d.look,
      welcome: true,
      embed: d.embedOptions,
    }) +
    `<div class="db-meetings">
      <header class="pu-event-header">${header(d)}</header>
      ${profileName(d.owner) === null ? '' : '<h2>Choose a meeting type</h2>'}
      <ul class="pu-home-list" aria-label="Meeting types">
        ${d.eventTypes.map((et) => item(d, et)).join('\n    ')}
      </ul>
    </div>` +
    (d.panel ? '' : `<div class="db-availability" hidden aria-label="Availability" role="region">
      <p class="db-status" role="status">Finding available times…</p>
      <div class="db-dates"></div>
    </div><script src="/daybound/availability.js" defer></script>`) +
    shellFoot(true, d.embed, operator, d.panel ? 'teaser' : 'profile')
  )
}
