/**
 * A host's or a team's page of meeting types, at `/:slug` (Daybound pt2):
 * Calendly's "landing page" embed target — "shows all active personal or
 * team event types" (dev-docs/evidence/pt2-DBA_Looks_And_Embeds/
 * 2026_12_16-Embed_Options_Calendly_TimeTuna.md). The guest picks one and
 * lands on that meeting type's normal booking page.
 *
 * Only a launcher's teaser shows a list with a single meeting.
 */

import type { EventType, Team, User } from '../../core/domain/types.js'
import type { BookingLook } from '../../core/domain/booking-look.js'
import { appIcon } from './dashboard-icons.js'
import { meetingFilter } from './meeting-filter.js'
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
  if (name === null) return ''
  if (d.owner.kind === 'user') return businessCard(d.owner.user, d.look, 'profile')
  return `<div class="pu-host">
    ${avatarHtml({ key: null, name, size: 56 })}
    <h1 class="pu-host-name">${escapeHtml(name)}</h1>
  </div>`
}

function item(d: ProfilePageData, et: EventType, duplicate: boolean): string {
  const params = new URLSearchParams()
  if (!d.panel) params.set('first', '1')
  if (d.guestTimezone) params.set('tz', d.guestTimezone)
  const query = [params.toString(), embedQuery(d).slice(1)].filter(Boolean).join('&')
  const href = `/${encodeURIComponent(d.ownerSlug)}/${encodeURIComponent(et.slug)}${query ? '?' + query : ''}`
  const where = locationLabel(et)
  return `<li><a class="pu-home-item" href="${escapeHtml(href)}">
      <span class="pu-home-item-title">${escapeHtml(et.title)}</span>
      <span class="pu-home-item-meta">${appIcon('availability', 14)} ${et.durationMinutes} min${where ? ` · ${escapeHtml(where)}` : ''}${duplicate ? ` · /${escapeHtml(et.slug)}` : ''}</span>
      <span class="db-go">${appIcon('next', 17)}</span>
      ${et.description ? `<span class="pu-home-item-desc">${escapeHtml(et.description)}</span>` : ''}
    </a></li>`
}

export function profilePage(d: ProfilePageData): string {
  const base = d.baseUrl.replace(/\/$/, '')
  const identity = header(d)
  const name = profileName(d.owner) ?? CHOOSE
  const filter = meetingFilter(d.eventTypes.length)
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const { title } of d.eventTypes) {
    if (titles.has(title)) duplicates.add(title)
    titles.add(title)
  }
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
    `${identity ? `<header class="pu-event-header">${identity}</header>` : ''}
    <section class="db-meetings"${d.panel ? ' data-panel' : ''}>
      <div class="db-options-head">
        ${identity ? `<h2>${CHOOSE}</h2>` : `<h1>${CHOOSE}</h1>`}
        <span>${d.eventTypes.length}</span>
      </div>
      ${filter}
      <ul class="pu-home-list" aria-label="Meeting types">
        ${d.eventTypes.map((et) => item(d, et, duplicates.has(et.title))).join('\n    ')}
      </ul>
    </section>` +
    (filter ? '<script type="module" src="/daybound/meeting-filter.js"></script>' : '') +
    shellFoot(true, d.embed, operator, d.panel ? 'teaser' : 'profile')
  )
}
