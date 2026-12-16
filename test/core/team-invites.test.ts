/**
 * Team invitations in plain Node (core/domain/team-invites.ts), against the
 * in-memory fakes and the REAL WebCrypto adapter — "only the hash is
 * stored" means nothing against a fake hash. The HTTP side (CSRF, who may
 * invite, the link page) is in test/workers/team-invites.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { createWebCrypto } from '../../src/adapters/crypto/webcrypto.js'
import {
  MAX_PENDING_INVITES_PER_TEAM,
  TEAM_INVITE_TTL_MS,
  acceptTeamInvite,
  declineTeamInvite,
  findInviteByToken,
  inviteToTeam,
  type InviteRequest,
} from '../../src/core/domain/team-invites.js'
import {
  createFakeEmailSender,
  createFakeRateLimiter,
  createFakeRepositories,
  fakeConfig,
} from '../../src/testing/fakes.js'
import type { EmailSender, SignupPolicy } from '../../src/ports.js'

function keyMaterial(seed: number): string {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 31 + i * 7) & 0xff
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

const crypto1 = createWebCrypto({ keys: { 1: keyMaterial(1) }, currentVersion: 1, signingKey: keyMaterial(9) })
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

function harness(opts: { signupPolicy?: SignupPolicy; email?: EmailSender; brandName?: string } = {}) {
  const repos = createFakeRepositories()
  const sender = createFakeEmailSender()
  const rateLimiter = createFakeRateLimiter()
  // Neutral origin and support address, so "no hard-coded product name" in
  // the email is a real check rather than tripping over the fake's defaults.
  const config = fakeConfig({ brandName: opts.brandName ?? 'Daybound', baseUrl: 'https://book.example.test', supportEmail: 'help@example.test' })
  const team = repos.seedTeam({ id: 'team_crew', slug: 'crew', name: 'Crew' })
  const admin = repos.seedUser({ id: 'usr_admin', email: 'admin@example.test', name: 'Ada Admin', slug: 'ada' })
  const bob = repos.seedUser({ id: 'usr_bob', email: 'bob@example.test', name: 'Bob', slug: 'bob' })
  const mallory = repos.seedUser({ id: 'usr_mallory', email: 'mallory@example.test', name: 'Mallory', slug: 'mallory' })
  const deps = {
    repos,
    crypto: crypto1,
    email: opts.email ?? sender,
    rateLimiter,
    config,
    ...(opts.signupPolicy ? { signupPolicy: opts.signupPolicy } : {}),
  }
  const invite = (over: Partial<InviteRequest> = {}) =>
    inviteToTeam(deps, { team, inviter: admin, email: bob.email, role: 'member', rrWeight: 1, now: NOW, ...over })
  return { repos, sender, rateLimiter, deps, team, admin, bob, mallory, invite }
}

/** The raw token, as only the emailed link carries it. */
function tokenIn(text: string): string {
  const match = /\/dashboard\/invite\?token=([^\s"&]+)/.exec(text)
  return match ? decodeURIComponent(match[1]!) : ''
}

describe('sending an invitation', () => {
  it('stores only the hash of a random token; the raw token exists only in the email', async () => {
    const h = harness()
    const result = await h.invite()
    expect(result.status).toBe('sent')
    expect(h.sender.sent).toHaveLength(1)
    const token = tokenIn(h.sender.sent[0]!.text)
    expect(token.length).toBeGreaterThanOrEqual(32)

    const rows = [...h.repos.state.teamInvites.values()]
    expect(rows).toHaveLength(1)
    expect(rows[0]!.tokenHash).toBe(await crypto1.hash(token))
    expect(JSON.stringify(rows)).not.toContain(token)
    // Bound to one team, one address and one role, for 7 days.
    expect(rows[0]).toMatchObject({ teamId: 'team_crew', email: 'bob@example.test', role: 'member', rrWeight: 1, invitedBy: 'usr_admin' })
    expect(rows[0]!.expiresAt).toBe(NOW + TEAM_INVITE_TTL_MS)
    expect(TEAM_INVITE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000)
    // Nobody joined by being invited.
    expect(h.repos.state.teamMembers).toHaveLength(0)
  })

  it('two invitations get two different tokens', async () => {
    const h = harness()
    await h.invite()
    await h.invite({ email: 'someone-new@example.test' })
    const [a, b] = h.sender.sent.map((m) => tokenIn(m.text))
    expect(a).not.toBe(b)
  })

  it('normalises the address the way sign-in does: trimmed and lowercase', async () => {
    const h = harness()
    const result = await h.invite({ email: '  Bob@Example.TEST ' })
    expect(result).toMatchObject({ status: 'sent', email: 'bob@example.test' })
    expect(h.sender.sent[0]!.to).toBe('bob@example.test')
    expect([...h.repos.state.teamInvites.values()][0]!.email).toBe('bob@example.test')
  })

  it('the email carries the configured brand name, never a hard-coded product name, and escapes admin-typed text', async () => {
    const h = harness({ brandName: 'Daybound' })
    h.team.name = '<img src=x onerror=alert(1)>'
    h.admin.name = 'Ada "<b>"'
    await h.invite()
    const mail = h.sender.sent[0]!
    expect(mail.subject).toContain('Daybound')
    expect(mail.html).toContain('Daybound')
    for (const part of [mail.subject, mail.html, mail.text]) expect(part).not.toMatch(/punctual/i)
    expect(mail.html).not.toContain('<img src=x')
    expect(mail.html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(mail.html).not.toContain('<b>')
    expect(mail.subject).not.toMatch(/[\r\n]/)
  })

  it('a malformed address sends nothing and stores nothing', async () => {
    const h = harness()
    expect((await h.invite({ email: 'not-an-address' })).status).toBe('malformed')
    expect(h.sender.sent).toHaveLength(0)
    expect(h.repos.state.teamInvites.size).toBe(0)
  })

  it('someone already on the team gets no invitation and no email; entering them again changes only their weight', async () => {
    const h = harness()
    await h.repos.teams.addMember({ teamId: h.team.id, userId: h.bob.id, role: 'admin', rrWeight: 1 })

    expect(await h.invite({ rrWeight: 1 })).toEqual({ status: 'already_member', email: 'bob@example.test', weightChanged: false })
    expect(await h.invite({ rrWeight: 4 })).toEqual({ status: 'already_member', email: 'bob@example.test', weightChanged: true })

    expect(h.sender.sent).toHaveLength(0)
    expect(h.repos.state.teamInvites.size).toBe(0)
    expect(h.repos.state.teamMembers).toEqual([{ teamId: h.team.id, userId: h.bob.id, role: 'admin', rrWeight: 4 }])
  })

  it('does not invite an address that has no account and may not create one', async () => {
    const h = harness({ signupPolicy: { mode: 'closed' } })
    expect(await h.invite({ email: 'stranger@example.test' })).toEqual({ status: 'signups_closed', email: 'stranger@example.test' })
    expect(h.sender.sent).toHaveLength(0)
    // An existing account can always sign in, so it is invited as usual.
    expect((await h.invite()).status).toBe('sent')
  })

  it('inviting the same address again replaces the invitation: the old link stops working, the new one works', async () => {
    const h = harness()
    await h.invite({ rrWeight: 1 })
    await h.invite({ rrWeight: 5 })
    const [oldToken, newToken] = h.sender.sent.map((m) => tokenIn(m.text))

    expect(h.repos.state.teamInvites.size).toBe(1)
    expect(await findInviteByToken(h.deps, oldToken!, NOW)).toBeNull()
    const current = await findInviteByToken(h.deps, newToken!, NOW)
    expect(current?.rrWeight).toBe(5)
  })

  it(`caps a team at ${MAX_PENDING_INVITES_PER_TEAM} unexpired invitations; re-inviting one of them and expired ones do not count`, async () => {
    const h = harness()
    for (let i = 0; i < MAX_PENDING_INVITES_PER_TEAM; i++) {
      h.repos.state.teamInvites.set(`inv_${i}`, {
        id: `inv_${i}`, teamId: h.team.id, email: `p${i}@example.test`, role: 'member', rrWeight: 1,
        tokenHash: `hash_${i}`, invitedBy: h.admin.id, expiresAt: NOW + 1000, createdAt: NOW,
      })
    }
    expect((await h.invite({ email: 'one-too-many@example.test' })).status).toBe('too_many_pending')
    expect(h.sender.sent).toHaveLength(0)
    // Replacing an existing row does not grow the count.
    expect((await h.invite({ email: 'p0@example.test' })).status).toBe('sent')
    // Once one has expired there is room again.
    h.repos.state.teamInvites.get('inv_1')!.expiresAt = NOW
    expect((await h.invite({ email: 'one-more@example.test' })).status).toBe('sent')
  })

  it('is rate limited per admin and per address, and a refused send stores nothing', async () => {
    const h = harness()
    h.rateLimiter.deny('team_invite_sender')
    expect((await h.invite()).status).toBe('rate_limited')
    expect(h.sender.sent).toHaveLength(0)
    expect(h.repos.state.teamInvites.size).toBe(0)

    const h2 = harness()
    for (let i = 0; i < 3; i++) expect((await h2.invite()).status).toBe('sent')
    expect((await h2.invite()).status).toBe('rate_limited')
    expect(h2.sender.sent).toHaveLength(3)
    expect(h2.rateLimiter.calls.map((c) => c.scope)).toContain('team_invite_email')
    expect(h2.rateLimiter.calls.map((c) => c.scope)).toContain('team_invite_sender')
  })

  it('reports a mail provider failure instead of failing the request; the invitation can be sent again', async () => {
    const broken: EmailSender = {
      async send() {
        throw new Error('provider down')
      },
    }
    const h = harness({ email: broken })
    const result = await h.invite()
    expect(result.status).toBe('email_failed')
    expect(h.repos.state.teamInvites.size).toBe(1)
  })
})

describe('answering an invitation', () => {
  async function invited() {
    const h = harness()
    await h.invite({ rrWeight: 3 })
    const token = tokenIn(h.sender.sent[0]!.text)
    const invite = (await findInviteByToken(h.deps, token, NOW))!
    return { ...h, token, invite }
  }

  it('accepting makes the invited person a member with the invited role and weight', async () => {
    const h = await invited()
    const result = await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 1 })
    expect(result.ok).toBe(true)
    expect(result.ok && result.team?.name).toBe('Crew')
    expect(h.repos.state.teamMembers).toEqual([{ teamId: h.team.id, userId: h.bob.id, role: 'member', rrWeight: 3 }])
  })

  it('is single use: a second accept, a decline after it, and the link itself all stop working', async () => {
    const h = await invited()
    expect((await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 1 })).ok).toBe(true)
    expect((await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 2 })).ok).toBe(false)
    expect((await declineTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 2 })).ok).toBe(false)
    expect(await findInviteByToken(h.deps, h.token, NOW + 2)).toBeNull()
    expect(h.repos.state.teamMembers).toHaveLength(1)
  })

  it('expires after 7 days: the link finds nothing and accepting adds nobody', async () => {
    const h = await invited()
    const later = NOW + TEAM_INVITE_TTL_MS
    expect(await findInviteByToken(h.deps, h.token, later - 1)).not.toBeNull()
    expect(await findInviteByToken(h.deps, h.token, later)).toBeNull()
    expect((await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: later })).ok).toBe(false)
    expect(h.repos.state.teamMembers).toHaveLength(0)
  })

  it('someone signed in with a different address can neither accept nor decline, and the invitation survives for its owner', async () => {
    const h = await invited()
    expect(await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.mallory, now: NOW + 1 })).toEqual({ ok: false })
    expect(await declineTeamInvite(h.deps, { inviteId: h.invite.id, user: h.mallory, now: NOW + 1 })).toEqual({ ok: false })
    expect(h.repos.state.teamMembers).toHaveLength(0)
    expect(h.repos.state.teamInvites.size).toBe(1)
    expect((await acceptTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 2 })).ok).toBe(true)
  })

  it('declining deletes the invitation and adds nobody', async () => {
    const h = await invited()
    const result = await declineTeamInvite(h.deps, { inviteId: h.invite.id, user: h.bob, now: NOW + 1 })
    expect(result.ok).toBe(true)
    expect(h.repos.state.teamMembers).toHaveLength(0)
    expect(h.repos.state.teamInvites.size).toBe(0)
    expect(await findInviteByToken(h.deps, h.token, NOW + 1)).toBeNull()
  })

  it('an empty or unknown token or id finds nothing', async () => {
    const h = await invited()
    expect(await findInviteByToken(h.deps, '', NOW)).toBeNull()
    expect(await findInviteByToken(h.deps, 'not-a-token', NOW)).toBeNull()
    expect((await acceptTeamInvite(h.deps, { inviteId: '', user: h.bob, now: NOW })).ok).toBe(false)
    expect((await acceptTeamInvite(h.deps, { inviteId: 'inv_nope', user: h.bob, now: NOW })).ok).toBe(false)
  })
})
