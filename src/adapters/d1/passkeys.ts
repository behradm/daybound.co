/**
 * Passkey storage (migration 0023, `PasskeyRepository` in ports.ts). Takes the
 * request's D1 session, like every other repository.
 *
 * The checks that matter run inside the statement that writes: the per-user
 * cap inside the INSERT, single-use inside the challenge DELETE, and the
 * signature counter as a compare-and-swap in the UPDATE. Two requests racing
 * cannot both win any of them.
 */

import type { Passkey, PasskeyRepository, WebAuthnChallenge } from '../../ports.js'
import { isConstraintViolation } from './repositories.js'

type Row = Record<string, unknown>

function strings(json: unknown): string[] {
  try {
    const v = JSON.parse(String(json ?? '[]')) as unknown
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

function mapPasskey(r: Row | null | undefined): Passkey | null {
  if (!r) return null
  return {
    id: String(r['id']),
    userId: String(r['user_id']),
    credentialId: String(r['credential_id']),
    publicKey: String(r['public_key']),
    counter: Number(r['counter']),
    transports: strings(r['transports_json']),
    deviceType: r['device_type'] === 'multiDevice' ? 'multiDevice' : 'singleDevice',
    backedUp: Number(r['backed_up']) === 1,
    name: String(r['name']),
    createdAt: Number(r['created_at']),
    lastUsedAt: r['last_used_at'] == null ? null : Number(r['last_used_at']),
  }
}

function mapChallenge(r: Row | null | undefined): WebAuthnChallenge | null {
  if (!r) return null
  return {
    tokenHash: String(r['token_hash']),
    purpose: r['purpose'] === 'register' ? 'register' : 'authenticate',
    challenge: String(r['challenge']),
    userId: r['user_id'] == null ? null : String(r['user_id']),
    sessionHash: r['session_hash'] == null ? null : String(r['session_hash']),
    expiresAt: Number(r['expires_at']),
    createdAt: Number(r['created_at']),
  }
}

export function createPasskeyRepository(session: D1DatabaseSession): PasskeyRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)

  return {
    async listForUser(userId) {
      const r = await q('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at, id', userId).all<Row>()
      return (r.results ?? []).map((row) => mapPasskey(row)!)
    },
    async byCredentialId(credentialId) {
      return mapPasskey(await q('SELECT * FROM passkeys WHERE credential_id = ?', credentialId).first<Row>())
    },
    async create(p, maxPerUser) {
      try {
        const r = await q(
          `INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports_json, device_type,
             backed_up, name, created_at, last_used_at)
           SELECT ?,?,?,?,?,?,?,?,?,?,?
           WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = ?) < ?`,
          p.id, p.userId, p.credentialId, p.publicKey, p.counter, JSON.stringify(p.transports), p.deviceType,
          p.backedUp ? 1 : 0, p.name, p.createdAt, p.lastUsedAt,
          p.userId, maxPerUser,
        ).run()
        return (r.meta.changes ?? 0) > 0 ? 'created' : 'limit'
      } catch (err) {
        if (isConstraintViolation(err)) return 'duplicate'
        throw err
      }
    },
    async rename(id, userId, name) {
      const r = await q('UPDATE passkeys SET name = ? WHERE id = ? AND user_id = ?', name, id, userId).run()
      return (r.meta.changes ?? 0) > 0
    },
    async delete(id, userId) {
      const r = await q('DELETE FROM passkeys WHERE id = ? AND user_id = ?', id, userId).run()
      return (r.meta.changes ?? 0) > 0
    },
    async recordUse(id, from, to, backedUp, at) {
      const r = await q(
        'UPDATE passkeys SET counter = ?, backed_up = ?, last_used_at = ? WHERE id = ? AND counter = ?',
        to, backedUp ? 1 : 0, at, id, from,
      ).run()
      return (r.meta.changes ?? 0) > 0
    },
    async createChallenge(c, now) {
      await session.batch([
        q('DELETE FROM webauthn_challenges WHERE expires_at <= ?', now),
        q(
          `INSERT INTO webauthn_challenges (token_hash, purpose, challenge, user_id, session_hash, expires_at, created_at)
           VALUES (?,?,?,?,?,?,?)`,
          c.tokenHash, c.purpose, c.challenge, c.userId, c.sessionHash, c.expiresAt, c.createdAt,
        ),
      ])
    },
    async consumeChallenge(tokenHash, purpose, now) {
      return mapChallenge(
        await q(
          'DELETE FROM webauthn_challenges WHERE token_hash = ? AND purpose = ? AND expires_at > ? RETURNING *',
          tokenHash, purpose, now,
        ).first<Row>(),
      )
    },
  }
}
