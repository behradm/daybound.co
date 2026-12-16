/**
 * Team invitations by email, with consent.
 *
 * A team admin enters an address; the person gets an email with a link and
 * becomes a member only after signing in with THAT address and pressing
 * Accept. Before this, "add member" put an existing account on the team
 * instantly, without asking, and refused anyone without an account.
 *
 * Security-load-bearing properties, each tested (test/core/team-invites.test.ts
 * and test/workers/team-invites.test.ts):
 *  - the token is random from `Crypto.randomToken` and only its hash is
 *    stored, exactly as magic-link tokens are (auth-flows.ts);
 *  - an invitation is bound to one team, one address and one role by the row
 *    the token's hash points at, expires after `TEAM_INVITE_TTL_MS`, and is
 *    used once — accept and decline delete it in the statement that checks it;
 *  - only a signed-in user whose account email equals the invited address
 *    may accept or decline it (the repository's conditional delete enforces
 *    the match, so no caller can forget it);
 *  - inviting the same address again replaces the earlier invitation, token
 *    and all;
 *  - sending is bounded per admin and per address by the rate limiter, and
 *    per team by `MAX_PENDING_INVITES_PER_TEAM`, so the form cannot be used
 *    to spam mail from the operator's domain.
 *
 * Ports arrive as arguments, as in auth-flows.ts, so all of it runs against
 * in-memory fakes in plain Node.
 */

import { teamInviteEmail } from '../email-templates.js'
import type { Crypto, EmailSender, EngineConfig, RateLimiter, Repositories, SignupPolicy } from '../../ports.js'
import type { Team, TeamInvite, TeamRole, User } from './types.js'
import { isPlausibleEmail, limitFor, normaliseEmail, signupAllowed } from './auth-flows.js'

/** How long an invitation link works. */
export const TEAM_INVITE_TTL_DAYS = 7
export const TEAM_INVITE_TTL_MS = TEAM_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000

/** Unexpired invitations one team may have open at once. Far above any small team's need; a ceiling on mail volume. */
export const MAX_PENDING_INVITES_PER_TEAM = 50

/**
 * Abuse limits (ADR-0006 §3), operator-tunable through `config.rateLimits`.
 * Per admin: one account cannot mail a list of strangers. Per address: one
 * mailbox cannot be flooded by repeated re-invites, from any team.
 */
const INVITE_SENDER_LIMIT = { limit: 20, windowSeconds: 3600 }
const INVITE_ADDRESS_LIMIT = { limit: 3, windowSeconds: 3600 }

export interface InviteDeps {
  repos: Repositories
  crypto: Crypto
  email: EmailSender
  rateLimiter: RateLimiter
  config: EngineConfig
  /** The instance's sign-up policy; an address that has no account and may not create one is not invited. */
  signupPolicy?: SignupPolicy
}

export interface InviteRequest {
  team: Team
  /** The admin sending it. The caller has already checked they manage `team`. */
  inviter: User
  email: string
  role: TeamRole
  rrWeight: number
  now: number
}

export type InviteResult =
  | { status: 'sent'; invite: TeamInvite; email: string }
  /** The invitation is stored but the mail provider refused it; inviting again sends a fresh link. */
  | { status: 'email_failed'; invite: TeamInvite; email: string }
  /** Nothing sent. Their weight was set to the submitted one — re-entering a member's address is how a weight is changed. */
  | { status: 'already_member'; email: string; weightChanged: boolean }
  | { status: 'malformed' }
  /** No account with that address, and the sign-up policy would not let them create one. */
  | { status: 'signups_closed'; email: string }
  | { status: 'too_many_pending' }
  | { status: 'rate_limited'; retryAfterSeconds: number }

export async function inviteToTeam(deps: InviteDeps, req: InviteRequest): Promise<InviteResult> {
  const email = normaliseEmail(req.email)
  if (!isPlausibleEmail(email)) return { status: 'malformed' }
  const { repos } = deps

  // Already on the team: no invitation, no email. The old add-member form
  // changed a member's weight when their address was entered again, and
  // that stays the way to do it.
  const account = await repos.users.byEmail(email)
  if (account) {
    const membership = (await repos.teams.members(req.team.id)).find((m) => m.userId === account.id)
    if (membership) {
      const weightChanged = membership.rrWeight !== req.rrWeight
      // `addMember` on an existing row moves only the weight; the role stays.
      if (weightChanged) await repos.teams.addMember({ ...membership, rrWeight: req.rrWeight })
      return { status: 'already_member', email, weightChanged }
    }
  } else if (!signupAllowed(email, deps.signupPolicy)) {
    // A link this person could never use. Saying so tells a team admin that
    // the address has no account here — which the old form told them for
    // every address, so nothing new is revealed.
    return { status: 'signups_closed', email }
  }

  // Re-inviting an address replaces its row, so it does not count against
  // the cap a second time.
  const existing = await repos.teamInvites.listForTeam(req.team.id)
  const open = existing.filter((i) => i.expiresAt > req.now && i.email !== email)
  if (open.length >= MAX_PENDING_INVITES_PER_TEAM) return { status: 'too_many_pending' }

  // Last, right before the mail goes out: only a send uses up the budget.
  const perSender = limitFor(deps.config, 'team_invite_sender', INVITE_SENDER_LIMIT)
  const senderCheck = await deps.rateLimiter.check('team_invite_sender', req.inviter.id, perSender.limit, perSender.windowSeconds)
  if (!senderCheck.allowed) return rateLimited(senderCheck.resetAt, req.now)
  const perAddress = limitFor(deps.config, 'team_invite_email', INVITE_ADDRESS_LIMIT)
  const addressCheck = await deps.rateLimiter.check('team_invite_email', email, perAddress.limit, perAddress.windowSeconds)
  if (!addressCheck.allowed) return rateLimited(addressCheck.resetAt, req.now)

  const token = deps.crypto.randomToken(32)
  const invite: TeamInvite = {
    id: `inv_${deps.crypto.randomToken(12)}`,
    teamId: req.team.id,
    email,
    role: req.role,
    rrWeight: req.rrWeight,
    tokenHash: await deps.crypto.hash(token),
    invitedBy: req.inviter.id,
    expiresAt: req.now + TEAM_INVITE_TTL_MS,
    createdAt: req.now,
  }
  await repos.teamInvites.replace(invite)

  const content = teamInviteEmail({
    brandName: deps.config.brandName,
    teamName: req.team.name,
    inviterName: req.inviter.name || req.inviter.slug,
    role: req.role === 'member' ? 'member' : 'admin',
    url: inviteUrl(deps.config, token),
    expiresDays: TEAM_INVITE_TTL_DAYS,
    ...(deps.config.supportEmail ? { supportEmail: deps.config.supportEmail } : {}),
  })
  try {
    await deps.email.send({ to: email, subject: content.subject, html: content.html, text: content.text })
  } catch (err) {
    console.error('[punctual] team invitation email not sent', err)
    return { status: 'email_failed', invite, email }
  }
  return { status: 'sent', invite, email }
}

/** Where the emailed link points. The raw token appears here and nowhere else. */
export function inviteUrl(config: EngineConfig, token: string): string {
  return `${config.baseUrl.replace(/\/$/, '')}/dashboard/invite?token=${encodeURIComponent(token)}`
}

// ---------------------------------------------------------------------------
// The invited person's side
// ---------------------------------------------------------------------------

/** The unexpired invitation a link's token names, or null — unknown, expired and used all look the same. */
export async function findInviteByToken(
  deps: { repos: Repositories; crypto: Crypto },
  token: string,
  now: number,
): Promise<TeamInvite | null> {
  if (!token) return null
  return deps.repos.teamInvites.byTokenHash(await deps.crypto.hash(token), now)
}

/** Whether `user` is the person an invitation is addressed to. */
export function isInvitee(user: Pick<User, 'email'>, invite: Pick<TeamInvite, 'email'>): boolean {
  return normaliseEmail(user.email) === normaliseEmail(invite.email)
}

export type InviteAnswer = { ok: true; invite: TeamInvite; team: Team | null } | { ok: false }

/**
 * Join the team. Refused — one answer for every reason, so a stranger
 * learns nothing — when the invitation is unknown, expired, already used,
 * or addressed to someone other than `user`.
 */
export async function acceptTeamInvite(
  deps: { repos: Repositories },
  input: { inviteId: string; user: User; now: number },
): Promise<InviteAnswer> {
  if (!input.inviteId) return { ok: false }
  const invite = await deps.repos.teamInvites.accept(input.inviteId, normaliseEmail(input.user.email), input.user.id, input.now)
  if (!invite) return { ok: false }
  return { ok: true, invite, team: await deps.repos.teams.byId(invite.teamId) }
}

/** Turn it down: the invitation is deleted and nobody joins. Same refusals as `acceptTeamInvite`. */
export async function declineTeamInvite(
  deps: { repos: Repositories },
  input: { inviteId: string; user: User; now: number },
): Promise<InviteAnswer> {
  if (!input.inviteId) return { ok: false }
  const invite = await deps.repos.teamInvites.decline(input.inviteId, normaliseEmail(input.user.email), input.now)
  if (!invite) return { ok: false }
  return { ok: true, invite, team: await deps.repos.teams.byId(invite.teamId) }
}

function rateLimited(resetAt: number, now: number): InviteResult {
  return { status: 'rate_limited', retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)) }
}
