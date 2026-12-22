/**
 * A host's own account data: the export ("Download my data") and the rules
 * for closing the account. Pure — the routes (http/account-routes.ts) do the
 * reading and writing.
 *
 * The export is built from ALLOW-lists, field by field, never by spreading a
 * stored row: a column added later (a new token, a new hash) must not start
 * leaking into people's downloads because nobody remembered this file.
 */

import type { Poll, PollParticipant } from './polls.js'
import type { ContractEvent, FullContract, SignerUpload } from './signing.js'
import type { NotificationChannel } from './chat-notify.js'
import { PROFILE_DEFAULTS } from './profile-card.js'
import type {
  ApiKey,
  Booking,
  CalendarConnection,
  EventType,
  Schedule,
  Team,
  TeamInvite,
  TeamMember,
  User,
  Webhook,
} from './types.js'
import { backgroundKeyFor, fitKeyFor, originalKeyCandidates } from './media.js'
import type { Passkey } from '../../ports.js'

export const ACCOUNT_EXPORT_FORMAT = 'daybound-account-export/1'

/** Downloads per user per hour. The file holds every booking, so it is not free to build. */
export const EXPORT_LIMIT_PER_HOUR = 5

export interface AccountExportInput {
  user: User
  schedules: Schedule[]
  eventTypes: EventType[]
  bookings: Booking[]
  /** Titles for the bookings' event types, where the event type still exists. */
  eventTypeTitles: Record<string, string>
  teams: Array<{ team: Team; membership: TeamMember }>
  connections: CalendarConnection[]
  apiKeys: ApiKey[]
  passkeys: Passkey[]
  webhooks: Webhook[]
  channels: NotificationChannel[]
  polls: Array<{ poll: Poll; participants: PollParticipant[] }>
  contracts: Array<FullContract & { uploads: SignerUpload[]; events: ContractEvent[] }>
  /** Their rule for deleting finished contracts; null = never. */
  contractsDeletedAfterDays: number | null
  /** Unexpired team invitations addressed to the user, and ones they sent. */
  invitations: { received: TeamInvite[]; sent: TeamInvite[] }
  /** Team names for the invitations' team ids. */
  teamNames: Record<string, string>
  now: number
}

const iso = (ms: number | null | undefined): string | null => (ms == null ? null : new Date(ms).toISOString())

/** Everything Daybound holds about the user, minus every secret. */
export function buildAccountExport(d: AccountExportInput): Record<string, unknown> {
  const u = d.user
  return {
    format: ACCOUNT_EXPORT_FORMAT,
    exportedAt: iso(d.now),
    profile: {
      id: u.id,
      email: u.email,
      name: u.name,
      timezone: u.tz,
      slug: u.slug,
      company: u.company,
      jobTitle: u.jobTitle,
      companyLink: u.companyUrl,
      profileDescription: u.profileDescription ?? null,
      profileCard: u.profileCard ?? PROFILE_DEFAULTS.profileCard,
      avatarShape: u.avatarShape ?? PROFILE_DEFAULTS.avatarShape,
      role: u.role,
      morningDigestHour: u.digestHour ?? null,
      hasPhoto: u.avatarKey !== null,
      bookingPageLook: {
        accentColour: u.bookingAccent ?? null,
        backgroundColour: u.bookingBackground ?? null,
        hasBackgroundImage: (u.bookingBackgroundImageKey ?? null) !== null,
        readyMadeLook: u.bookingPreset ?? null,
        readyMadeLookColour: u.bookingTint ?? null,
        libraryMedia: u.bookingMedia ?? null,
        font: u.bookingFont ?? null,
        corners: u.bookingCorners ?? null,
        style: u.bookingScheme ?? null,
        hasLogo: (u.bookingLogoKey ?? null) !== null,
        hasBackgroundVideo: (u.bookingVideoKey ?? null) !== null,
        welcomeHeadline: u.bookingHeadline ?? null,
        welcomeNote: u.bookingNote ?? null,
      },
      createdAt: iso(u.createdAt),
    },
    schedules: d.schedules.map((s) => ({
      id: s.id,
      name: s.name,
      isDefault: s.isDefault,
      timezone: s.timezone,
      weekly: s.weekly,
      overrides: s.overrides,
    })),
    eventTypes: d.eventTypes.map((e) => ({
      id: e.id,
      slug: e.slug,
      title: e.title,
      description: e.description,
      durationMinutes: e.durationMinutes,
      slotIntervalMinutes: e.slotIntervalMinutes,
      bufferBeforeMinutes: e.bufferBeforeMinutes,
      bufferAfterMinutes: e.bufferAfterMinutes,
      minNoticeMinutes: e.minNoticeMinutes,
      maxHorizonDays: e.maxHorizonDays,
      maxPerDay: e.maxPerDay,
      location: { type: e.locationType, value: e.locationValue },
      questions: e.questions,
      active: e.active,
      scheduleId: e.scheduleId ?? null,
      createdAt: iso(e.createdAt),
    })),
    // The host is the data controller for their guests, so the guests'
    // names, addresses and answers are in. The manage-link hash, the
    // provider event ids and the co-hosts' identities are not.
    bookings: d.bookings.map((b) => {
      const hosts = b.hostUserIds.length > 0 ? b.hostUserIds : [b.hostUserId]
      return {
        id: b.id,
        eventTypeId: b.eventTypeId,
        eventTitle: d.eventTypeTitles[b.eventTypeId] ?? null,
        status: b.status,
        start: iso(b.startUtc),
        end: iso(b.endUtc),
        guest: { name: b.guestName, email: b.guestEmail, timezone: b.guestTimezone },
        answers: b.answers,
        groupGuests: b.group ? b.group.guests.map((g) => ({ name: g.name, email: g.email, timezone: g.tz })) : null,
        meetingLink: b.conferenceUrl,
        otherHosts: hosts.filter((id) => id !== d.user.id).length,
        rescheduledFrom: b.rescheduleOf,
        rescheduledTo: b.rescheduledTo,
        createdAt: iso(b.createdAt),
        cancelledAt: iso(b.cancelledAt),
      }
    }),
    teams: d.teams.map(({ team, membership }) => ({
      id: team.id,
      name: team.name,
      slug: team.slug,
      role: membership.role,
    })),
    calendarConnections: d.connections.map((c) => ({
      id: c.id,
      provider: c.provider,
      accountEmail: c.providerAccountEmail,
      calendarsChecked: c.calendarIdsRead,
      calendarWrittenTo: c.calendarIdWrite,
      status: c.syncStatus,
      connectedAt: iso(c.createdAt),
    })),
    apiKeys: d.apiKeys.map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      scopes: k.scopes,
      lastUsedAt: iso(k.lastUsedAt),
      createdAt: iso(k.createdAt),
    })),
    // Names and dates only. Never the public key, the credential id or the
    // counter: they are sign-in material, and nobody needs them in a download.
    passkeys: d.passkeys.map((p) => ({
      id: p.id,
      name: p.name,
      syncedToCloud: p.backedUp,
      createdAt: iso(p.createdAt),
      lastUsedAt: iso(p.lastUsedAt),
    })),
    webhooks: d.webhooks.map((w) => ({
      id: w.id,
      url: w.url,
      events: w.events,
      active: w.active,
      createdAt: iso(w.createdAt),
    })),
    // The label carries part of the Slack URL / chat id, which is the
    // secret for these, so only the kind goes out.
    notificationChannels: d.channels.map((ch) => ({
      id: ch.id,
      type: ch.kind,
      events: ch.events,
      active: ch.active,
      createdAt: iso(ch.createdAt),
    })),
    // Pending only, and never the token hash: the emailed link is the invitee's credential.
    teamInvitations: {
      received: d.invitations.received.map((i) => ({
        id: i.id,
        teamId: i.teamId,
        teamName: d.teamNames[i.teamId] ?? null,
        role: i.role,
        expiresAt: iso(i.expiresAt),
        createdAt: iso(i.createdAt),
      })),
      sent: d.invitations.sent.map((i) => ({
        id: i.id,
        teamId: i.teamId,
        teamName: d.teamNames[i.teamId] ?? null,
        email: i.email,
        role: i.role,
        expiresAt: iso(i.expiresAt),
        createdAt: iso(i.createdAt),
      })),
    },
    polls: d.polls.map(({ poll, participants }) => ({
      id: poll.id,
      title: poll.title,
      message: poll.message,
      eventTypeId: poll.eventTypeId,
      times: poll.options.map((t) => iso(t)),
      places: poll.places,
      status: poll.status,
      bookingId: poll.bookingId,
      createdAt: iso(poll.createdAt),
      people: participants.map((p) => ({
        name: p.name,
        email: p.email,
        timezone: p.tz,
        tier: p.tier,
        answers: p.answers,
        places: p.places,
        note: p.note,
        answeredAt: iso(p.answeredAt),
      })),
    })),
    finishedContractsDeletedAfterDays: d.contractsDeletedAfterDays,
    // The PDFs themselves are downloaded from each contract's page.
    contracts: d.contracts.map(({ contract: c, documents, recipients, uploads, events }) => ({
      id: c.id,
      kind: c.kind,
      status: c.status,
      title: c.title,
      message: c.message,
      paymentLink: c.paymentUrl,
      bookingId: c.bookingId,
      createdAt: iso(c.createdAt),
      sentAt: iso(c.sentAt),
      signBy: iso(c.expiresAt),
      finishedAt: iso(c.finishedAt),
      reason: c.reason,
      documents: documents.map((x) => ({ name: x.name, pages: x.pages.length, sha256: x.sealedSha ?? x.sourceSha })),
      people: recipients.map((r) => ({
        name: r.name,
        email: r.email,
        role: r.role,
        status: r.status,
        openedAt: iso(r.viewedAt),
        doneAt: iso(r.doneAt),
        answers: c.fields.filter((f) => r.values[f.id]).map((f) => ({ field: f.label || f.kind, value: r.values[f.id] })),
      })),
      uploads: uploads.map((x) => ({ fileName: x.fileName, uploadedAt: iso(x.uploadedAt), deletedAt: iso(x.deletedAt), deleteAt: iso(x.deleteAt) })),
      history: events.map((e) => ({ at: iso(e.at), what: e.kind, by: e.actor, detail: e.detail, ip: e.ip })),
    })),
  }
}

/** The file name the browser saves: the slug and the day, nothing else. */
export function exportFileName(user: User, now: number): string {
  const day = new Date(now).toISOString().slice(0, 10)
  return `daybound-${user.slug.replace(/[^a-z0-9-]/g, '') || 'account'}-${day}.json`
}

// ---------------------------------------------------------------------------
// Closing the account
// ---------------------------------------------------------------------------

/** The typed confirmation must be the account's own address (case and spaces ignored). */
export function confirmsEmail(typed: string, user: User): boolean {
  return typed.trim().toLowerCase() === user.email.trim().toLowerCase() && typed.trim() !== ''
}

export interface TeamStanding {
  team: Team
  role: TeamMember['role']
  /** Members other than the user. */
  others: number
  /** Admins or owners other than the user. */
  otherAdmins: number
}

/**
 * Why the account cannot be closed right now, as the sentence the page
 * shows — or null when it can. The same rules are enforced again inside the
 * delete itself (`AccountRepository.deleteUser`); this is the friendly
 * version that runs before anything is cancelled.
 */
export function deletionBlocker(user: User, instanceAdmins: number, teams: TeamStanding[]): string | null {
  if (user.role === 'admin' && instanceAdmins <= 1) {
    return 'You are the only admin of this site, so your account cannot be deleted. Make someone else an admin first (Admin → Users).'
  }
  const stuck = teams.filter((t) => (t.role === 'admin' || t.role === 'owner') && t.others > 0 && t.otherAdmins === 0)
  if (stuck.length > 0) {
    const names = stuck.map((t) => `“${t.team.name}”`).join(', ')
    return `You are the last admin of ${names}, which still ${stuck.length === 1 ? 'has' : 'have'} other members. Make another member an admin first (Teams), then delete your account.`
  }
  return null
}

/** Every attending host of a booking: its stored list, or the primary host for rows written before the list existed. */
export function bookingHosts(b: Booking): string[] {
  return b.hostUserIds.length > 0 ? b.hostUserIds : [b.hostUserId]
}

/**
 * The R2 objects behind a stored image key: the square thumbnail the row
 * points at, its uncropped sibling, the full-size booking-page background
 * rendering, and the original upload (whose extension is not stored, so
 * every candidate). One upload can serve as photo, logo and background at
 * once, so every rendering goes together, and only when nothing uses the key.
 */
export function blobKeysFor(thumbKey: string): string[] {
  return [thumbKey, fitKeyFor(thumbKey), backgroundKeyFor(thumbKey), ...originalKeyCandidates(thumbKey)]
}
