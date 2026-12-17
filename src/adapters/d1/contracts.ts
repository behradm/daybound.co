/**
 * Consumer-law records (migration 0025, pt9): the orders started on
 * Daybound's payment page, with the terms consent and the once-only order
 * confirmation, and every cancellation and withdrawal declaration.
 */

import type { Declaration, DeclarationKind, DeclarationOutcome } from '../../core/domain/contracts.js'
import type { BillingPeriod } from '../../core/domain/billing.js'

type Row = Record<string, unknown>

export interface OrderRecord {
  checkoutSessionId: string
  userId: string
  period: BillingPeriod
  seats: number
  unitAmount: number
  currency: string
  trialDays: number
  createdAt: number
  termsVersion: string | null
  termsAcceptedAt: number | null
  subscriptionId: string | null
  confirmationSentAt: number | null
}

/** An email that must not be lost (migration 0028): stored first, sent after, retried by the cron. */
export interface PendingEmail {
  id: string
  kind: string
  to: string
  toName: string | null
  subject: string
  text: string
  html: string
  createdAt: number
  attempts: number
}

export type RequestStatus = 'pending' | 'no_plan' | 'confirmed' | 'kept'

/** Step 1 of the public forms: an address asked to cancel or withdraw; a link went to its inbox. */
export interface ContractRequest {
  id: string
  kind: DeclarationKind
  email: string
  requestedAt: number
  expiresAt: number
  tokenHash: string
  status: RequestStatus
  matchedUserId: string | null
  decidedAt: number | null
  declarationId: string | null
}

export interface ContractStore {
  /** The Checkout Sessions this account opened since `since`, newest first: other payment tabs (pt9 duplicate guard). */
  recentOrders(userId: string, since: number): Promise<string[]>
  /** Accounts that opened a Checkout Session since `since`: the only way a subscription is made, so the only accounts the duplicate sweep needs. */
  accountsWithOrdersSince(since: number): Promise<string[]>
  createRequest(r: ContractRequest): Promise<void>
  request(id: string): Promise<ContractRequest | null>
  /**
   * Close a pending, unexpired request as confirmed or kept. True for the one
   * caller that closed it; false when it was used, kept or expired already —
   * which is what makes the emailed link single-use.
   */
  closeRequest(id: string, status: 'confirmed' | 'kept', at: number): Promise<boolean>
  /** Link the declaration a confirmed request produced. */
  setRequestDeclaration(id: string, declarationId: string): Promise<void>

  createOrder(o: Omit<OrderRecord, 'termsVersion' | 'termsAcceptedAt' | 'subscriptionId' | 'confirmationSentAt'>): Promise<void>
  order(checkoutSessionId: string): Promise<OrderRecord | null>
  /** Record the ticked terms box. Only the order's own account can, and only once (the first time counts). */
  acceptTerms(checkoutSessionId: string, userId: string, version: string, at: number): Promise<boolean>
  /** True for the one caller that may send the order confirmation; everyone after gets false. */
  claimConfirmation(checkoutSessionId: string, subscriptionId: string, at: number): Promise<boolean>
  /** Give the claim back when sending failed, so the next try sends it. */
  releaseConfirmation(checkoutSessionId: string): Promise<void>

  /** Store a declaration; false when one with this id already exists (a deterministic id makes it a claim). */
  saveDeclaration(d: Declaration): Promise<boolean>
  updateDeclaration(
    id: string,
    patch: { outcome: DeclarationOutcome; matchedUserId: string | null; subscriptionId: string | null; endsAt: number | null; refundedMinor: number | null; processedAt: number },
  ): Promise<void>
  declaration(id: string): Promise<Declaration | null>
  /** Confirmed declarations still 'received' (processing never finished), received between the two times. */
  unfinishedDeclarations(from: number, to: number): Promise<Declaration[]>

  /** Store an email to send; false when one with this id is already stored (sent or not). */
  queueEmail(e: Omit<PendingEmail, 'attempts'>): Promise<boolean>
  /**
   * Take an unsent email to send it now: true for the one caller that may
   * send it (counts an attempt). A claim older than `staleBefore` is taken over.
   */
  claimEmail(id: string, at: number, staleBefore: number): Promise<PendingEmail | null>
  markEmailSent(id: string, at: number): Promise<void>
  /** A send failed: free the claim for the next try, or give up (it stays as a record). */
  releaseEmail(id: string, error: string, giveUpAt: number | null): Promise<void>
  /** Unsent, not given up, not claimed since `staleBefore`: oldest first. */
  dueEmails(staleBefore: number, limit: number): Promise<string[]>
  /** Delete sent and given-up emails older than `before`. */
  pruneEmails(before: number): Promise<void>
}

function mapOrder(r: Row | null | undefined): OrderRecord | null {
  if (!r) return null
  const num = (k: string) => (r[k] == null ? null : Number(r[k]))
  return {
    checkoutSessionId: String(r['checkout_session_id']),
    userId: String(r['user_id']),
    period: r['period'] === 'yearly' ? 'yearly' : 'monthly',
    seats: Number(r['seats']),
    unitAmount: Number(r['unit_amount']),
    currency: String(r['currency']),
    trialDays: Number(r['trial_days']),
    createdAt: Number(r['created_at']),
    termsVersion: r['terms_version'] == null ? null : String(r['terms_version']),
    termsAcceptedAt: num('terms_accepted_at'),
    subscriptionId: r['subscription_id'] == null ? null : String(r['subscription_id']),
    confirmationSentAt: num('confirmation_sent_at'),
  }
}

function mapRequest(r: Row | null | undefined): ContractRequest | null {
  if (!r) return null
  return {
    id: String(r['id']),
    kind: r['kind'] === 'withdraw' ? 'withdraw' : 'cancel',
    email: String(r['email']),
    requestedAt: Number(r['requested_at']),
    expiresAt: Number(r['expires_at']),
    tokenHash: String(r['token_hash']),
    status: String(r['status']) as RequestStatus,
    matchedUserId: r['matched_user_id'] == null ? null : String(r['matched_user_id']),
    decidedAt: r['decided_at'] == null ? null : Number(r['decided_at']),
    declarationId: r['declaration_id'] == null ? null : String(r['declaration_id']),
  }
}

function mapDeclaration(r: Row | null | undefined): Declaration | null {
  if (!r) return null
  const str = (k: string) => (r[k] == null ? null : String(r[k]))
  const num = (k: string) => (r[k] == null ? null : Number(r[k]))
  return {
    id: String(r['id']),
    requestId: str('request_id'),
    kind: r['kind'] === 'withdraw' ? 'withdraw' : 'cancel',
    receivedAt: Number(r['received_at']),
    name: String(r['name']),
    email: String(r['email']),
    contract: String(r['contract']),
    cancelType: r['cancel_type'] === 'extraordinary' ? 'extraordinary' : r['cancel_type'] === 'ordinary' ? 'ordinary' : null,
    reason: str('reason'),
    wishedEnd: str('wished_end'),
    matchedUserId: str('matched_user_id'),
    subscriptionId: str('subscription_id'),
    outcome: String(r['outcome']) as DeclarationOutcome,
    endsAt: num('ends_at'),
    refundedMinor: num('refunded_minor'),
  }
}

function mapEmail(r: Row | null | undefined): PendingEmail | null {
  if (!r) return null
  return {
    id: String(r['id']),
    kind: String(r['kind']),
    to: String(r['to_address']),
    toName: r['to_name'] == null ? null : String(r['to_name']),
    subject: String(r['subject']),
    text: String(r['text_body']),
    html: String(r['html_body']),
    createdAt: Number(r['created_at']),
    attempts: Number(r['attempts']),
  }
}

export function createD1ContractStore(db: D1Database): ContractStore {
  const q = (sql: string, ...binds: unknown[]) => db.prepare(sql).bind(...binds)
  return {
    async accountsWithOrdersSince(since) {
      const r = await q('SELECT DISTINCT user_id FROM billing_orders WHERE created_at >= ?', since).all<Row>()
      return (r.results ?? []).map((x) => String(x['user_id']))
    },
    async recentOrders(userId, since) {
      const r = await q(
        'SELECT checkout_session_id FROM billing_orders WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 10',
        userId,
        since,
      ).all<Row>()
      return (r.results ?? []).map((x) => String(x['checkout_session_id']))
    },
    async createRequest(r) {
      await q(
        `INSERT INTO contract_requests (id, kind, email, requested_at, expires_at, token_hash, status, matched_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        r.id, r.kind, r.email, r.requestedAt, r.expiresAt, r.tokenHash, r.status, r.matchedUserId,
      ).run()
    },
    async request(id) {
      return mapRequest(await q('SELECT * FROM contract_requests WHERE id = ?', id).first<Row>())
    },
    async closeRequest(id, status, at) {
      const r = await q(
        `UPDATE contract_requests SET status = ?, decided_at = ?
          WHERE id = ? AND status = 'pending' AND expires_at > ?`,
        status, at, id, at,
      ).run()
      return (r.meta?.changes ?? 0) === 1
    },
    async setRequestDeclaration(id, declarationId) {
      await q('UPDATE contract_requests SET declaration_id = ? WHERE id = ?', declarationId, id).run()
    },
    async createOrder(o) {
      await q(
        `INSERT OR REPLACE INTO billing_orders
           (checkout_session_id, user_id, period, seats, unit_amount, currency, trial_days, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        o.checkoutSessionId, o.userId, o.period, o.seats, o.unitAmount, o.currency, o.trialDays, o.createdAt,
      ).run()
    },
    async order(id) {
      return mapOrder(await q('SELECT * FROM billing_orders WHERE checkout_session_id = ?', id).first<Row>())
    },
    async acceptTerms(id, userId, version, at) {
      const r = await q(
        `UPDATE billing_orders SET terms_version = ?, terms_accepted_at = ?
          WHERE checkout_session_id = ? AND user_id = ? AND terms_accepted_at IS NULL`,
        version, at, id, userId,
      ).run()
      if ((r.meta?.changes ?? 0) === 1) return true
      // Already recorded (a second click): still a yes for this account's own order.
      const row = await this.order(id)
      return !!row && row.userId === userId && row.termsAcceptedAt != null
    },
    async claimConfirmation(id, subscriptionId, at) {
      const r = await q(
        `UPDATE billing_orders SET confirmation_sent_at = ?, subscription_id = ?
          WHERE checkout_session_id = ? AND confirmation_sent_at IS NULL`,
        at, subscriptionId, id,
      ).run()
      return (r.meta?.changes ?? 0) === 1
    },
    async releaseConfirmation(id) {
      await q('UPDATE billing_orders SET confirmation_sent_at = NULL WHERE checkout_session_id = ?', id).run()
    },

    async saveDeclaration(d) {
      const r = await q(
        `INSERT OR IGNORE INTO contract_declarations
           (id, request_id, kind, received_at, name, email, contract, cancel_type, reason, wished_end,
            matched_user_id, subscription_id, outcome, ends_at, refunded_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        d.id, d.requestId, d.kind, d.receivedAt, d.name, d.email, d.contract, d.cancelType, d.reason, d.wishedEnd,
        d.matchedUserId, d.subscriptionId, d.outcome, d.endsAt, d.refundedMinor,
      ).run()
      return (r.meta?.changes ?? 0) === 1
    },
    async updateDeclaration(id, p) {
      await q(
        `UPDATE contract_declarations
            SET outcome = ?, matched_user_id = ?, subscription_id = ?, ends_at = ?, refunded_minor = ?, processed_at = ?
          WHERE id = ?`,
        p.outcome, p.matchedUserId, p.subscriptionId, p.endsAt, p.refundedMinor, p.processedAt, id,
      ).run()
    },
    async declaration(id) {
      return mapDeclaration(await q('SELECT * FROM contract_declarations WHERE id = ?', id).first<Row>())
    },
    async unfinishedDeclarations(from, to) {
      const r = await q(
        `SELECT * FROM contract_declarations WHERE outcome = 'received' AND received_at >= ? AND received_at < ? ORDER BY received_at LIMIT 50`,
        from,
        to,
      ).all<Row>()
      return (r.results ?? []).map((x) => mapDeclaration(x)!)
    },

    async queueEmail(e) {
      const r = await q(
        `INSERT OR IGNORE INTO pending_emails (id, kind, to_address, to_name, subject, text_body, html_body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        e.id, e.kind, e.to, e.toName, e.subject, e.text, e.html, e.createdAt,
      ).run()
      return (r.meta?.changes ?? 0) === 1
    },
    async claimEmail(id, at, staleBefore) {
      const r = await q(
        `UPDATE pending_emails SET claimed_at = ?, attempts = attempts + 1
          WHERE id = ? AND sent_at IS NULL AND gave_up_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?)`,
        at, id, staleBefore,
      ).run()
      if ((r.meta?.changes ?? 0) !== 1) return null
      return mapEmail(await q('SELECT * FROM pending_emails WHERE id = ?', id).first<Row>())
    },
    async markEmailSent(id, at) {
      await q('UPDATE pending_emails SET sent_at = ?, claimed_at = NULL, last_error = NULL WHERE id = ?', at, id).run()
    },
    async releaseEmail(id, error, giveUpAt) {
      await q('UPDATE pending_emails SET claimed_at = NULL, last_error = ?, gave_up_at = ? WHERE id = ?', error.slice(0, 500), giveUpAt, id).run()
    },
    async dueEmails(staleBefore, limit) {
      const r = await q(
        `SELECT id FROM pending_emails
          WHERE sent_at IS NULL AND gave_up_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?)
          ORDER BY created_at LIMIT ?`,
        staleBefore, limit,
      ).all<Row>()
      return (r.results ?? []).map((x) => String(x['id']))
    },
    async pruneEmails(before) {
      await q('DELETE FROM pending_emails WHERE (sent_at IS NOT NULL AND sent_at < ?) OR (gave_up_at IS NOT NULL AND gave_up_at < ?)', before, before).run()
    },
  }
}
