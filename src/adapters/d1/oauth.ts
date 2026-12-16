/**
 * OAuth storage (migration 0022, `OAuthRepository` in ports.ts). Takes the
 * request's D1 session, like every other repository.
 *
 * Every token and code is looked up by its SHA-256 hash; the raw value never
 * reaches the database. Redeeming a code and rotating a refresh token put
 * their checks inside the statement that writes, so two requests racing with
 * the same code or the same refresh token cannot both win.
 */

import type { OAuthClient, OAuthCode, OAuthGrant, OAuthGrantListing, OAuthRepository } from '../../ports.js'

type Row = Record<string, unknown>

function strings(json: unknown): string[] {
  try {
    const v = JSON.parse(String(json ?? '[]')) as unknown
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

function mapClient(r: Row | null | undefined): OAuthClient | null {
  if (!r) return null
  return {
    id: String(r['id']),
    name: String(r['client_name']),
    redirectUris: strings(r['redirect_uris_json']),
    createdAt: Number(r['created_at']),
  }
}

function mapCode(r: Row | null | undefined): OAuthCode | null {
  if (!r) return null
  return {
    codeHash: String(r['code_hash']),
    clientId: String(r['client_id']),
    userId: String(r['user_id']),
    redirectUri: String(r['redirect_uri']),
    codeChallenge: String(r['code_challenge']),
    scopes: strings(r['scopes_json']),
    resource: String(r['resource']),
    expiresAt: Number(r['expires_at']),
    createdAt: Number(r['created_at']),
  }
}

function mapGrant(r: Row | null | undefined): OAuthGrant | null {
  if (!r) return null
  return {
    id: String(r['id']),
    clientId: String(r['client_id']),
    userId: String(r['user_id']),
    scopes: strings(r['scopes_json']),
    resource: String(r['resource']),
    accessHash: String(r['access_hash']),
    accessExpiresAt: Number(r['access_expires_at']),
    refreshHash: String(r['refresh_hash']),
    refreshExpiresAt: Number(r['refresh_expires_at']),
    lastUsedAt: r['last_used_at'] == null ? null : Number(r['last_used_at']),
    createdAt: Number(r['created_at']),
  }
}

export function createOAuthRepository(session: D1DatabaseSession): OAuthRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)

  return {
    async createClient(c) {
      await q(
        'INSERT INTO oauth_clients (id, client_name, redirect_uris_json, created_at) VALUES (?,?,?,?)',
        c.id, c.name, JSON.stringify(c.redirectUris), c.createdAt,
      ).run()
    },
    async clientById(id) {
      return mapClient(await q('SELECT * FROM oauth_clients WHERE id = ?', id).first<Row>())
    },
    async createCode(c, now) {
      await session.batch([
        q('DELETE FROM oauth_codes WHERE expires_at <= ?', now),
        q(
          `INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scopes_json, resource, expires_at, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          c.codeHash, c.clientId, c.userId, c.redirectUri, c.codeChallenge, JSON.stringify(c.scopes), c.resource,
          c.expiresAt, c.createdAt,
        ),
      ])
    },
    async consumeCode(codeHash, now) {
      return mapCode(
        await q('DELETE FROM oauth_codes WHERE code_hash = ? AND expires_at > ? RETURNING *', codeHash, now).first<Row>(),
      )
    },
    async createGrant(g, now) {
      await session.batch([
        q(
          'DELETE FROM oauth_spent_refresh_tokens WHERE grant_id IN (SELECT id FROM oauth_grants WHERE refresh_expires_at <= ?)',
          now,
        ),
        q('DELETE FROM oauth_grants WHERE refresh_expires_at <= ?', now),
        q(
          `INSERT INTO oauth_grants (id, client_id, user_id, scopes_json, resource, access_hash, access_expires_at,
             refresh_hash, refresh_expires_at, last_used_at, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          g.id, g.clientId, g.userId, JSON.stringify(g.scopes), g.resource, g.accessHash, g.accessExpiresAt,
          g.refreshHash, g.refreshExpiresAt, g.lastUsedAt, g.createdAt,
        ),
      ])
    },
    async grantByAccessHash(hash) {
      return mapGrant(await q('SELECT * FROM oauth_grants WHERE access_hash = ?', hash).first<Row>())
    },
    async grantByRefreshHash(hash) {
      return mapGrant(await q('SELECT * FROM oauth_grants WHERE refresh_hash = ?', hash).first<Row>())
    },
    async grantBySpentRefreshHash(hash) {
      return mapGrant(
        await q(
          'SELECT g.* FROM oauth_spent_refresh_tokens s JOIN oauth_grants g ON g.id = s.grant_id WHERE s.refresh_hash = ?',
          hash,
        ).first<Row>(),
      )
    },
    async rotate(grantId, fromRefreshHash, next, now) {
      // One batch: the swap, then the old hash recorded as spent — but only
      // if the swap happened (the grant now holds the NEW hash, which is
      // random, so the INSERT … SELECT finds a row only after this UPDATE).
      const [swap] = await session.batch([
        q(
          `UPDATE oauth_grants
              SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, refresh_expires_at = ?
            WHERE id = ? AND refresh_hash = ?`,
          next.accessHash, next.accessExpiresAt, next.refreshHash, next.refreshExpiresAt, grantId, fromRefreshHash,
        ),
        q(
          `INSERT OR IGNORE INTO oauth_spent_refresh_tokens (refresh_hash, grant_id, spent_at)
           SELECT ?, id, ? FROM oauth_grants WHERE id = ? AND refresh_hash = ?`,
          fromRefreshHash, now, grantId, next.refreshHash,
        ),
      ])
      return (swap?.meta.changes ?? 0) > 0
    },
    async touch(grantId, at) {
      await q('UPDATE oauth_grants SET last_used_at = ? WHERE id = ?', at, grantId).run()
    },
    async listForUser(userId) {
      const r = await q(
        `SELECT g.*, COALESCE(c.client_name, 'Unknown app') AS client_name
           FROM oauth_grants g LEFT JOIN oauth_clients c ON c.id = g.client_id
          WHERE g.user_id = ? ORDER BY g.created_at DESC, g.id`,
        userId,
      ).all<Row>()
      return (r.results ?? []).map((row): OAuthGrantListing => ({ ...mapGrant(row)!, clientName: String(row['client_name']) }))
    },
    async deleteGrant(grantId) {
      await session.batch([
        q('DELETE FROM oauth_spent_refresh_tokens WHERE grant_id = ?', grantId),
        q('DELETE FROM oauth_grants WHERE id = ?', grantId),
      ])
    },
  }
}
