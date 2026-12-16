/**
 * Team invitation storage (migration 0019). Takes the request's D1 session,
 * like every other repository.
 *
 * Accept and decline put the checks — address, expiry, the row still being
 * there — inside the statements that write, so two clicks on the same
 * invitation cannot both win: the second finds no row.
 */

import type { TeamInvite, TeamRole } from '../../core/domain/types.js'
import type { TeamInviteRepository } from '../../ports.js'

type Row = Record<string, unknown>

function mapInvite(r: Row | null | undefined): TeamInvite | null {
  if (!r) return null
  const role = String(r['role'])
  return {
    id: String(r['id']),
    teamId: String(r['team_id']),
    email: String(r['email']),
    role: (role === 'admin' || role === 'owner' ? role : 'member') as TeamRole,
    rrWeight: Number(r['rr_weight']),
    tokenHash: String(r['token_hash']),
    invitedBy: String(r['invited_by']),
    expiresAt: Number(r['expires_at']),
    createdAt: Number(r['created_at']),
  }
}

export function createTeamInviteRepository(session: D1DatabaseSession): TeamInviteRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)

  return {
    async replace(invite) {
      // Delete-then-insert in one batch rather than an upsert: the new row
      // gets a new id as well as a new token hash, so an Accept button
      // rendered for the OLD invitation (on the teams page, or an open
      // invite page) stops working along with the old link.
      await session.batch([
        q('DELETE FROM team_invitations WHERE team_id = ? AND email = ?', invite.teamId, invite.email.toLowerCase()),
        q(
          `INSERT INTO team_invitations (id,team_id,email,role,rr_weight,token_hash,invited_by,expires_at,created_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          invite.id, invite.teamId, invite.email.toLowerCase(), invite.role, invite.rrWeight,
          invite.tokenHash, invite.invitedBy, invite.expiresAt, invite.createdAt,
        ),
      ])
    },
    async byTokenHash(tokenHash, now) {
      return mapInvite(
        await q('SELECT * FROM team_invitations WHERE token_hash = ? AND expires_at > ?', tokenHash, now).first<Row>(),
      )
    },
    async listForTeam(teamId) {
      const r = await q('SELECT * FROM team_invitations WHERE team_id = ? ORDER BY created_at, id', teamId).all<Row>()
      return (r.results ?? []).map((row) => mapInvite(row)!)
    },
    async listForEmail(email, now) {
      const r = await q(
        'SELECT * FROM team_invitations WHERE email = ? AND expires_at > ? ORDER BY created_at, id',
        email.toLowerCase(), now,
      ).all<Row>()
      return (r.results ?? []).map((row) => mapInvite(row)!)
    },
    async accept(inviteId, email, userId, now) {
      const address = email.toLowerCase()
      // One batch, so one transaction. The membership insert reads the
      // invitation under the same conditions the delete then applies; if
      // the delete finds nothing, neither statement did anything. A team
      // that no longer exists gets no orphan membership row.
      const [, deleted] = await session.batch([
        q(
          `INSERT INTO team_members (team_id,user_id,role,rr_weight)
           SELECT team_id, ?, role, rr_weight FROM team_invitations
           WHERE id = ? AND email = ? AND expires_at > ?
             AND EXISTS (SELECT 1 FROM teams WHERE teams.id = team_invitations.team_id)
           ON CONFLICT(team_id,user_id) DO NOTHING`,
          userId, inviteId, address, now,
        ),
        q('DELETE FROM team_invitations WHERE id = ? AND email = ? AND expires_at > ? RETURNING *', inviteId, address, now),
      ])
      return mapInvite((deleted?.results as Row[] | undefined)?.[0])
    },
    async decline(inviteId, email, now) {
      return mapInvite(
        await q(
          'DELETE FROM team_invitations WHERE id = ? AND email = ? AND expires_at > ? RETURNING *',
          inviteId, email.toLowerCase(), now,
        ).first<Row>(),
      )
    },
    async revoke(teamId, inviteId) {
      const res = await q('DELETE FROM team_invitations WHERE id = ? AND team_id = ?', inviteId, teamId).run()
      return (res.meta.changes ?? 0) > 0
    },
  }
}
