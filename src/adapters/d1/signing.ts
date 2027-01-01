/**
 * Contract storage. Takes the request's D1 session, like every other
 * repository. Every change of state is one conditional UPDATE, and its line
 * in the audit trail is written in the same transaction, only if the UPDATE
 * changed something (`changes()`): the trail cannot miss or invent a step.
 */

import type { BookingSend, Contract, ContractDocument, ContractEvent, ContractRule, DeletionRule, FullContract, Recipient, SignerUpload } from '../../core/domain/signing.js'
import { DELETION_GRACE_MS, EDIT_QUIET_MS, EDIT_SESSION_MS } from '../../core/domain/signing.js'
import type { NewEvent, SigningRepository } from '../../ports.js'

type Row = Record<string, unknown>
const str = (v: unknown): string => String(v ?? '')
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v))
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v))

function mapContract(r: Row): Contract {
  return {
    id: str(r['id']),
    userId: str(r['user_id']),
    kind: str(r['kind']) as Contract['kind'],
    status: str(r['status']) as Contract['status'],
    title: str(r['title']),
    message: str(r['message']),
    ordered: Number(r['ordered']) === 1,
    remindDays: numOrNull(r['remind_days']),
    deadlineDays: numOrNull(r['deadline_days']),
    paymentUrl: str(r['payment_url']),
    fields: JSON.parse(str(r['fields_json'])),
    uploads: JSON.parse(str(r['uploads_json'])),
    uploadKeepDays: Number(r['upload_keep_days']),
    templateId: strOrNull(r['template_id']),
    teamId: strOrNull(r['team_id']),
    bookingId: strOrNull(r['booking_id']),
    sendAt: numOrNull(r['send_at']),
    sentAt: numOrNull(r['sent_at']),
    expiresAt: numOrNull(r['expires_at']),
    finishedAt: numOrNull(r['finished_at']),
    reason: str(r['reason']),
    certificateKey: strOrNull(r['certificate_key']),
    certificateSha: strOrNull(r['certificate_sha']),
    revision: Number(r['revision']),
    createdAt: Number(r['created_at']),
    updatedAt: Number(r['updated_at']),
  }
}

function mapDocument(r: Row): ContractDocument {
  return {
    id: str(r['id']),
    envelopeId: str(r['envelope_id']),
    position: Number(r['position']),
    name: str(r['name']),
    pages: JSON.parse(str(r['pages_json'])),
    size: Number(r['size']),
    sourceKey: str(r['source_key']),
    sourceSha: str(r['source_sha']),
    sealedKey: strOrNull(r['sealed_key']),
    sealedSha: strOrNull(r['sealed_sha']),
  }
}

function mapRecipient(r: Row): Recipient {
  return {
    id: str(r['id']),
    envelopeId: str(r['envelope_id']),
    position: Number(r['position']),
    role: str(r['role']) as Recipient['role'],
    name: str(r['name']),
    email: str(r['email']),
    auth: str(r['auth']) as Recipient['auth'],
    accessHash: strOrNull(r['access_hash']),
    linkVersion: Number(r['link_version']),
    status: str(r['status']) as Recipient['status'],
    notifiedAt: numOrNull(r['notified_at']),
    viewedAt: numOrNull(r['viewed_at']),
    doneAt: numOrNull(r['done_at']),
    remindedAt: numOrNull(r['reminded_at']),
    reminders: Number(r['reminders']),
    values: JSON.parse(str(r['values_json'])),
    signatureKey: strOrNull(r['signature_key']),
    initialsKey: strOrNull(r['initials_key']),
    method: strOrNull(r['method']) as Recipient['method'],
    consent: strOrNull(r['consent']),
    ip: strOrNull(r['ip']),
    userAgent: strOrNull(r['user_agent']),
    verifiedBy: strOrNull(r['verified_by']) as Recipient['verifiedBy'],
  }
}

function mapUpload(r: Row): SignerUpload {
  return {
    id: str(r['id']),
    envelopeId: str(r['envelope_id']),
    recipientId: str(r['recipient_id']),
    requestId: str(r['request_id']),
    fileName: str(r['file_name']),
    contentType: str(r['content_type']),
    size: Number(r['size']),
    blobKey: str(r['blob_key']),
    uploadedAt: Number(r['uploaded_at']),
    deleteAt: Number(r['delete_at']),
    deletedAt: numOrNull(r['deleted_at']),
  }
}

const mapRule = (r: Row): ContractRule => ({
  eventTypeId: str(r['event_type_id']),
  userId: str(r['user_id']),
  templateId: str(r['template_id']),
  timing: str(r['timing']) as ContractRule['timing'],
  enabledAt: Number(r['enabled_at']),
})

const mapSend = (r: Row): BookingSend => ({
  bookingId: str(r['booking_id']),
  userId: str(r['user_id']),
  envelopeId: strOrNull(r['envelope_id']),
  status: str(r['status']) as BookingSend['status'],
  reason: str(r['reason']),
  updatedAt: Number(r['updated_at']),
})

/** Is `person` in the team this template (`e`) is shared with? Its owner must still be in it as well. */
const sharedWith = (person: string) =>
  `(e.kind = 'template' AND EXISTS (SELECT 1 FROM team_members a JOIN team_members b ON b.team_id = a.team_id
     WHERE a.team_id = e.team_id AND a.user_id = ${person} AND b.user_id = e.user_id))`

/** Mirrors the dashboard event editor's ownership and team checks for event type t. */
const managesEvent = (person: string) =>
  `(t.owner_user_id = ${person} OR (t.owner_team_id IS NOT NULL AND (
    EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.owner_team_id AND m.user_id = ${person} AND m.role IN ('owner', 'admin'))
    OR EXISTS (SELECT 1 FROM users u WHERE u.id = ${person} AND u.role = 'admin'))))`

// Recheck at write time. An event can start using a template while another tab edits it.
const LIVE = `EXISTS (SELECT 1 FROM sign_rules r JOIN event_types t ON t.id=r.event_type_id
  JOIN sign_envelopes e ON e.id=r.template_id WHERE r.template_id=sign_envelopes.id
  AND (r.user_id=e.user_id OR ${sharedWith('r.user_id')}))`
const MISSING = `EXISTS (SELECT 1 FROM json_each(e.uploads_json) f WHERE json_extract(f.value,'$.required')=1
  AND NOT EXISTS (SELECT 1 FROM sign_uploads u WHERE u.envelope_id=e.id AND u.request_id=json_extract(f.value,'$.id')
    AND u.recipient_id=json_extract(f.value,'$.recipientId')))`
const PEOPLE = `(SELECT json_group_array(json_object('name',name,'email',email,'role',role,'status',status)) FROM (SELECT * FROM sign_recipients WHERE envelope_id = e.id ORDER BY position)) AS people`

/**
 * Scheduled contracts (`e`) to send at ?1. Not a held one: it has its reason
 * and waits for the sender. Not one whose newest change is an edit of the last
 * minutes either (saving moves `updated_at` past the line that set its time):
 * the sender may be halfway through it, so it goes out once they have stopped.
 */
const DUE = `e.status='scheduled' AND e.reason='' AND e.send_at <= ?1 AND NOT (e.updated_at > ?1 - ${EDIT_QUIET_MS}
  AND e.updated_at > COALESCE((SELECT MAX(at) FROM sign_events v WHERE v.envelope_id=e.id AND v.kind IN ('scheduled','rescheduled')), 0))`

/** Finished contracts (`e`) their owner's rule deletes at the time in `now`. */
const outdated = (now: string) =>
  `(e.kind = 'contract' AND e.status IN ('completed','declined','voided','expired') AND (e.status <> 'completed' OR e.told_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM sign_settings s WHERE s.user_id = e.user_id AND s.delete_after_days IS NOT NULL
       AND s.set_at <= ${now} - ${DELETION_GRACE_MS} AND e.finished_at <= ${now} - s.delete_after_days * 86400000))`

const RECIPIENT_COLUMNS = `id,envelope_id,position,role,name,email,auth,access_hash`

export function createSigningRepository(session: D1DatabaseSession): SigningRepository {
  const q = (sql: string, ...binds: unknown[]) => session.prepare(sql).bind(...binds)
  const rows = async (sql: string, ...binds: unknown[]): Promise<Row[]> => (await q(sql, ...binds).all<Row>()).results
  const changed = async (sql: string, ...binds: unknown[]) => ((await q(sql, ...binds).run()).meta.changes ?? 0) > 0

  /** The trail's line for the statement just before it in the batch. */
  const line = (envelopeId: string, e: NewEvent) =>
    q(
      `INSERT INTO sign_events (envelope_id,at,kind,actor,detail,ip) SELECT ?,?,?,?,?,? WHERE changes() > 0`,
      envelopeId, e.at, e.kind, e.actor ?? '', e.detail ?? '', e.ip ?? '',
    )
  /**
   * "Edited", for a scheduled contract the statement just before it changed.
   * One line per edit session: none while the newest line is a recent "Edited".
   */
  const edited = (envelopeId: string, at: number, editor: string) =>
    q(
      `INSERT INTO sign_events (envelope_id,at,kind,actor,detail,ip) SELECT ?1,?2,'edited',?3,'','' WHERE changes() > 0
         AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id=?1 AND status='scheduled')
         AND NOT EXISTS (SELECT 1 FROM sign_events WHERE id=(SELECT MAX(id) FROM sign_events WHERE envelope_id=?1) AND kind='edited' AND at > ?2 - ${EDIT_SESSION_MS})`,
      envelopeId, at, editor,
    )
  /** One state change and its trail line, together or not at all. */
  const step = async (statement: D1PreparedStatement, envelopeId: string, e: NewEvent): Promise<boolean> => {
    const [done] = await session.batch([statement, line(envelopeId, e)])
    return (done!.meta.changes ?? 0) > 0
  }

  const parts = async (contract: Contract): Promise<FullContract> => {
    const [documents, recipients] = await session.batch<Row>([
      q(`SELECT * FROM sign_documents WHERE envelope_id = ? ORDER BY position`, contract.id),
      q(`SELECT * FROM sign_recipients WHERE envelope_id = ? ORDER BY position`, contract.id),
    ])
    return { contract, documents: documents!.results.map(mapDocument), recipients: recipients!.results.map(mapRecipient) }
  }

  /** A contract and its rows, if `allowed` holds for it (`e`). Triggers list its files for removal. */
  const erase = async (id: string, allowed: string, ...binds: unknown[]): Promise<boolean> => {
    const done = await session.batch([
      ...['sign_documents', 'sign_recipients', 'sign_uploads', 'sign_events'].map((t) =>
        q(`DELETE FROM ${t} WHERE envelope_id = ?1 AND EXISTS (SELECT 1 FROM sign_envelopes e WHERE e.id = ?1 AND ${allowed})`, id, ...binds),
      ),
      q(`DELETE FROM sign_envelopes WHERE id IN (SELECT e.id FROM sign_envelopes e WHERE e.id = ?1 AND ${allowed})`, id, ...binds),
    ])
    return (done.at(-1)!.meta.changes ?? 0) > 0
  }

  return {
    async full(id) {
      const [row] = await rows(`SELECT * FROM sign_envelopes WHERE id = ?`, id)
      return row ? parts(mapContract(row)) : null
    },
    async byRecipient(recipientId) {
      const [row] = await rows(`SELECT e.* FROM sign_envelopes e JOIN sign_recipients r ON r.envelope_id = e.id WHERE r.id = ?`, recipientId)
      return row ? parts(mapContract(row)) : null
    },
    async overview(userId, email, bookingIds, now) {
      // An older request that needs the host's signature still belongs above a recent draft.
      const [cards, links, failures] = await session.batch<Row>([
        q(`SELECT e.*, ${PEOPLE}, ${MISSING} AS missing FROM sign_envelopes e
          WHERE e.user_id = ?1 AND e.kind = 'contract'
          ORDER BY CASE
            WHEN e.status IN ('draft','scheduled') AND e.reason<>'' THEN 0
            WHEN e.status='sent' AND EXISTS (
              SELECT 1 FROM sign_recipients r WHERE r.envelope_id=e.id AND r.email=?2 AND r.role<>'copy'
              AND r.status NOT IN ('done','declined') AND (e.ordered=0 OR NOT EXISTS (
                SELECT 1 FROM sign_recipients a WHERE a.envelope_id=e.id AND a.position<r.position
                AND a.role<>'copy' AND a.status NOT IN ('done','declined')))) THEN 0
            ELSE 1 END, e.updated_at DESC, e.id LIMIT 4`, userId, email.toLowerCase()),
        q(`SELECT b.id, CASE
              WHEN e.status='completed' AND ${MISSING} THEN 'Signed · Files due'
              WHEN e.status='completed' THEN 'Signed' WHEN e.status='sent' THEN 'Awaiting signatures'
              WHEN e.status='draft' THEN CASE WHEN e.reason<>'' THEN 'Not sent' ELSE 'Draft' END
              WHEN e.status='scheduled' THEN CASE WHEN e.reason<>'' THEN 'Not sent' ELSE 'Scheduled' END WHEN e.status='voided' THEN 'Cancelled'
              WHEN e.status='expired' THEN 'Expired' WHEN e.status='declined' THEN 'Declined'
              WHEN e.status='sealing' THEN 'Finishing'
              WHEN s.status='failed' THEN 'Not sent' WHEN s.status='sending' THEN 'Sending'
              WHEN s.status='sent' THEN 'Sent'
              WHEN s.status IS NULL AND b.status='confirmed' AND r.timing='after' AND b.end_utc>=max(r.enabled_at,?3) THEN 'After meeting'
              WHEN s.status IS NULL AND b.status='confirmed' AND r.timing='booked' AND b.created_at>=max(r.enabled_at,?3) THEN 'Queued'
              END AS label
            FROM bookings b LEFT JOIN sign_rules r ON r.event_type_id=b.event_type_id
            LEFT JOIN sign_booking_sends s ON s.booking_id=b.id
            LEFT JOIN sign_envelopes e ON e.id=(SELECT id FROM sign_envelopes WHERE booking_id=b.id AND user_id=?1 ORDER BY updated_at DESC LIMIT 1)
            WHERE b.id IN (SELECT value FROM json_each(?2))`, userId, JSON.stringify(bookingIds), now - 259200000),
        q(`SELECT b.id,b.guest_name FROM sign_booking_sends s JOIN bookings b ON b.id=s.booking_id
          WHERE s.user_id=? AND s.status='failed' AND b.status='confirmed' ORDER BY s.updated_at DESC LIMIT 3`, userId),
      ])
      return {
        items: cards!.results.map(r => ({ contract: mapContract(r), people: JSON.parse(str(r['people'])), missingFiles: !!r['missing'] })),
        bookings: links!.results.filter(r => r['label']).map(r => ({ id: str(r['id']), label: str(r['label']) })),
        failures: failures!.results.map(r => ({ id: str(r['id']), guest: str(r['guest_name']) })),
      }
    },
    async templateLinks(userId) {
      // A shared template's owner may see a usage count, never a teammate's private event titles.
      const found = await rows(
        `SELECT t.id, t.title, e.id AS template_id, e.title AS template_title, r.timing
         FROM sign_rules r JOIN event_types t ON t.id = r.event_type_id JOIN sign_envelopes e ON e.id = r.template_id
         WHERE r.user_id = ?1 AND e.kind = 'template' AND (e.user_id = ?1 OR ${sharedWith('?1')})
           AND ${managesEvent('?1')}
         ORDER BY t.title COLLATE NOCASE, t.id`,
        userId,
      )
      return found.map((r) => ({
        eventId: str(r.id), title: str(r.title), templateId: str(r.template_id), templateTitle: str(r.template_title),
        timing: str(r.timing) as ContractRule['timing'],
      }))
    },
    async templateOptions(userId) {
      // Keep all three reads in the same snapshot. No per-template lookups.
      const visible = `SELECT e.id FROM sign_envelopes e WHERE e.kind = 'template' AND (e.user_id = ?1 OR ${sharedWith('?1')})
        ORDER BY e.user_id = ?1 DESC, e.updated_at DESC, e.id LIMIT 400`
      const [env, docs, people] = await session.batch<Row>([
        q(`SELECT * FROM sign_envelopes WHERE id IN (${visible}) ORDER BY user_id = ?1 DESC, title COLLATE NOCASE`, userId),
        q(`SELECT * FROM sign_documents WHERE envelope_id IN (${visible}) ORDER BY position`, userId),
        q(`SELECT * FROM sign_recipients WHERE envelope_id IN (${visible}) ORDER BY position`, userId),
      ])
      const choices = new Map<string, FullContract>()
      for (const row of env!.results) choices.set(str(row.id), { contract: mapContract(row), documents: [], recipients: [] })
      for (const row of docs!.results) choices.get(str(row.envelope_id))!.documents.push(mapDocument(row))
      for (const row of people!.results) choices.get(str(row.envelope_id))!.recipients.push(mapRecipient(row))
      return [...choices.values()]
    },
    async listForUser(userId, kind, limit) {
      const found = await rows(
        `SELECT e.*, ${PEOPLE}, ${MISSING} AS missing,
          (SELECT COUNT(*) FROM sign_rules r JOIN event_types t ON t.id = r.event_type_id WHERE r.template_id = e.id
            AND (r.user_id=e.user_id OR ${sharedWith('r.user_id')})) AS uses
         FROM sign_envelopes e WHERE e.user_id = ? AND e.kind = ? ORDER BY e.updated_at DESC, e.id LIMIT ?`,
        userId, kind, limit,
      )
      return found.map((r) => ({ contract: mapContract(r), people: JSON.parse(str(r['people'] ?? '[]')), missingFiles: !!r['missing'], uses: Number(r['uses']) }))
    },
    async sharedTemplates(userId, limit) {
      const found = await rows(
        `SELECT e.*, ${PEOPLE}, COALESCE(NULLIF(u.name, ''), u.email) AS owner_name, t.name AS team_name
         FROM sign_envelopes e JOIN users u ON u.id = e.user_id JOIN teams t ON t.id = e.team_id
         WHERE e.team_id IN (SELECT team_id FROM team_members WHERE user_id = ?1) AND e.user_id <> ?1 AND ${sharedWith('?1')}
         ORDER BY e.updated_at DESC, e.id LIMIT ?2`,
        userId, limit,
      )
      return found.map((r) => ({ contract: mapContract(r), people: JSON.parse(str(r['people'] ?? '[]')), owner: str(r['owner_name']), team: str(r['team_name']) }))
    },
    async mayUseTemplate(templateId, userId) {
      return (await rows(`SELECT 1 FROM sign_envelopes e WHERE e.id = ?1 AND e.kind = 'template' AND (e.user_id = ?2 OR ${sharedWith('?2')})`, templateId, userId)).length > 0
    },
    shareTemplate: (templateId, teamId, now) =>
      changed(
        `UPDATE sign_envelopes SET team_id = ?2, updated_at = ?3 WHERE id = ?1 AND kind = 'template'
           AND (?2 IS NULL OR EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = ?2 AND m.user_id = sign_envelopes.user_id))`,
        templateId, teamId, now,
      ),
    async forBooking(bookingId) {
      return (await rows(`SELECT * FROM sign_envelopes WHERE booking_id = ? ORDER BY created_at`, bookingId)).map(mapContract)
    },
    async events(id) {
      return (await rows(`SELECT * FROM sign_events WHERE envelope_id = ? ORDER BY id`, id)).map(
        (r): ContractEvent => ({ at: Number(r['at']), kind: str(r['kind']) as ContractEvent['kind'], actor: str(r['actor']), detail: str(r['detail']), ip: str(r['ip']) }),
      )
    },
    async addEvent(id, e) {
      await q(`INSERT INTO sign_events (envelope_id,at,kind,actor,detail,ip) VALUES (?,?,?,?,?,?)`, id, e.at, e.kind, e.actor ?? '', e.detail ?? '', e.ip ?? '').run()
    },

    async create({ contract: c, documents, recipients }, actor) {
      // All or nothing: a second run with the same id must not add its people and files to the first one's.
      const statements = [
        q(
          `INSERT INTO sign_envelopes (id,user_id,kind,status,title,message,ordered,remind_days,deadline_days,payment_url,fields_json,uploads_json,upload_keep_days,template_id,booking_id,created_at,updated_at)
           VALUES (?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          c.id, c.userId, c.kind, c.title, c.message, c.ordered ? 1 : 0, c.remindDays, c.deadlineDays, c.paymentUrl, JSON.stringify(c.fields),
          JSON.stringify(c.uploads), c.uploadKeepDays, c.templateId, c.bookingId, c.createdAt, c.updatedAt,
        ),
        line(c.id, { at: c.createdAt, kind: 'created', actor }),
        ...documents.map((d) =>
          q(
            `INSERT INTO sign_documents (id,envelope_id,position,name,pages_json,size,source_key,source_sha) VALUES (?,?,?,?,?,?,?,?)`,
            d.id, c.id, d.position, d.name, JSON.stringify(d.pages), d.size, d.sourceKey, d.sourceSha,
          ),
        ),
        ...recipients.map((r) =>
          q(`INSERT INTO sign_recipients (${RECIPIENT_COLUMNS}) VALUES (?,?,?,?,?,?,?,?)`, r.id, c.id, r.position, r.role, r.name, r.email, r.auth, r.accessHash),
        ),
      ]
      try {
        await session.batch(statements)
        return true
      } catch (err) {
        if (String(err).includes('sign_envelopes.id')) return false
        throw err
      }
    },

    async saveDraft(id, revision, d, now, editor) {
      const key = crypto.randomUUID()
      const [saved] = await session.batch([
        q(
          `UPDATE sign_envelopes SET title=?, message=?, ordered=?, remind_days=?, deadline_days=?, payment_url=?, fields_json=?, uploads_json=?, upload_keep_days=?,
             revision = revision + 1, edit_key = ?, updated_at = ?
           WHERE id = ? AND status IN ('draft','scheduled') AND revision = ? AND NOT ${LIVE}`,
          d.title, d.message, d.ordered ? 1 : 0, d.remindDays, d.deadlineDays, d.paymentUrl, JSON.stringify(d.fields), JSON.stringify(d.uploads), d.uploadKeepDays,
          key, now, id, revision,
        ),
        // Straight after the save, whose row count it reads.
        ...(editor ? [edited(id, now, editor)] : []),
        // Both depend on the save above having happened: its key is on the row only then.
        q(`DELETE FROM sign_recipients WHERE envelope_id = ?1 AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?1 AND edit_key = ?2)`, id, key),
        q(
          `INSERT INTO sign_recipients (${RECIPIENT_COLUMNS})
           SELECT json_extract(value,'$.id'), ?1, key, json_extract(value,'$.role'), json_extract(value,'$.name'), json_extract(value,'$.email'), json_extract(value,'$.auth'), json_extract(value,'$.accessHash')
           FROM json_each(?3) WHERE EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?1 AND edit_key = ?2)`,
          id, key, JSON.stringify(d.recipients),
        ),
      ])
      return (saved!.meta.changes ?? 0) > 0
    },
    async addDocument(id, d, max, now, revision, editor) {
      const [made] = await session.batch([
        q(
          `INSERT INTO sign_documents (id,envelope_id,position,name,pages_json,size,source_key,source_sha)
           SELECT ?2, ?1, COALESCE((SELECT MAX(position) + 1 FROM sign_documents WHERE envelope_id = ?1), 0), ?3, ?4, ?5, ?6, ?7
           WHERE EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?1 AND status IN ('draft','scheduled') AND revision=?9 AND NOT ${LIVE}) AND (SELECT COUNT(*) FROM sign_documents WHERE envelope_id = ?1) < ?8`,
          id, d.id, d.name, JSON.stringify(d.pages), d.size, d.sourceKey, d.sourceSha, max, revision,
        ),
        q(`UPDATE sign_envelopes SET revision = revision + 1, updated_at = ? WHERE id = ? AND changes() > 0`, now, id),
        ...(editor ? [edited(id, now, editor)] : []),
      ])
      return (made!.meta.changes ?? 0) > 0
    },
    async removeDocument(id, documentId, now, revision, editor) {
      const [gone] = await session.batch([
        q(`DELETE FROM sign_documents WHERE id = ?2 AND envelope_id = ?1 AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?1 AND status IN ('draft','scheduled') AND revision=?3 AND NOT ${LIVE})`, id, documentId, revision),
        q(
          `UPDATE sign_envelopes SET revision = revision + 1, updated_at = ?3,
             fields_json = (SELECT json_group_array(json(value)) FROM json_each(sign_envelopes.fields_json) WHERE json_extract(value,'$.documentId') <> ?2)
           WHERE id = ?1 AND changes() > 0`,
          id, documentId, now,
        ),
        ...(editor ? [edited(id, now, editor)] : []),
      ])
      return (gone!.meta.changes ?? 0) > 0
    },

    async replaceDocument(id, documentId, d, now, revision, editor) {
      const [made] = await session.batch([
        q(
          `INSERT INTO sign_documents (id,envelope_id,position,name,pages_json,size,source_key,source_sha)
           SELECT ?2, ?1, position, ?3, ?4, ?5, ?6, ?7 FROM sign_documents WHERE id = ?8 AND envelope_id = ?1
             AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?1 AND status IN ('draft','scheduled') AND revision=?9 AND NOT ${LIVE})`,
          id, d.id, d.name, JSON.stringify(d.pages), d.size, d.sourceKey, d.sourceSha, documentId, revision,
        ),
        // Fields move to the same page of the new PDF; those on a page it does not have go.
        q(
          `UPDATE sign_envelopes SET revision = revision + 1, updated_at = ?4,
             fields_json = (SELECT json_group_array(json(CASE WHEN json_extract(value,'$.documentId') = ?2 THEN json_set(value,'$.documentId',?3) ELSE value END))
               FROM json_each(sign_envelopes.fields_json) WHERE json_extract(value,'$.documentId') <> ?2 OR json_extract(value,'$.page') < ?5)
           WHERE id = ?1 AND changes() > 0`,
          id, documentId, d.id, now, d.pages.length,
        ),
        ...(editor ? [edited(id, now, editor)] : []),
        q(`DELETE FROM sign_documents WHERE id = ?2 AND envelope_id = ?1 AND EXISTS (SELECT 1 FROM sign_documents WHERE id = ?3 AND envelope_id = ?1)`, id, documentId, d.id),
      ])
      return (made!.meta.changes ?? 0) > 0
    },

    schedule: (id, revision, sendAt, e) =>
      step(q(`UPDATE sign_envelopes SET status='scheduled', send_at=?, reason='', updated_at=? WHERE id=? AND kind='contract' AND status='draft' AND revision=?`, sendAt, e.at, id, revision), id, e),
    reschedule: (id, revision, sendAt, e) =>
      // A new revision: a run that read the contract under its old time can no longer send or hold it.
      step(q(`UPDATE sign_envelopes SET send_at=?1, reason='', revision = revision + 1, updated_at=?2 WHERE id=?3 AND status='scheduled' AND revision=?4 AND (send_at<>?1 OR reason<>'')`, sendAt, e.at, id, revision), id, e),
    hold: (id, revision, reason, e) =>
      // `updated_at` stays: it says when the sender last changed it, and a hold taken back must leave no trace.
      step(q(`UPDATE sign_envelopes SET reason=? WHERE id=? AND status='scheduled' AND revision=? AND reason=''`, reason, id, revision), id, e),
    async unhold(id, revision, at) {
      await session.batch([
        q(`UPDATE sign_envelopes SET reason='' WHERE id=? AND status='scheduled' AND revision=? AND reason<>''`, id, revision),
        q(`DELETE FROM sign_events WHERE envelope_id=? AND kind='held' AND at=? AND changes() > 0`, id, at),
      ])
    },
    dueNow: async (id, now) => (await rows(`SELECT 1 FROM sign_envelopes e WHERE ${DUE} AND e.id = ?2`, now, id)).length > 0,
    markSent: (id, from, revision, expiresAt, e) =>
      step(
        q(
          `UPDATE sign_envelopes SET status='sent', sent_at=?, expires_at=?, send_at=NULL, reason='', updated_at=? WHERE id=? AND kind='contract' AND status=? AND revision=?`,
          e.at, expiresAt, e.at, id, from, revision,
        ),
        id, e,
      ),
    claimNotify: (r, e) =>
      step(
        q(
          `UPDATE sign_recipients SET status='notified', notified_at=? WHERE id=? AND link_version=?
             AND ((status='waiting' AND notified_at IS NULL) OR (status='notified' AND mailed_at IS NULL AND notified_at <= ? - 600000))
             AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id=? AND status='sent')`,
          e.at, r.id, r.linkVersion, e.at, r.envelopeId,
        ),
        r.envelopeId, e,
      ),
    async notifyDone(r, now) {
      await q(`UPDATE sign_recipients SET mailed_at=? WHERE id=? AND link_version=?`, now, r.id, r.linkVersion).run()
    },
    async unclaimNotify(recipientId) {
      await q(`UPDATE sign_recipients SET status='waiting', notified_at=NULL WHERE id=? AND status='notified' AND mailed_at IS NULL`, recipientId).run()
    },
    markViewed: (r, e) =>
      step(q(`UPDATE sign_recipients SET status='viewed', viewed_at=? WHERE id=? AND status IN ('waiting','notified')`, e.at, r.id), r.envelopeId, e),

    // The turn is checked inside the statement: with an order, nobody earlier may still be open.
    finish: (r, d, e) =>
      step(
        q(
          `UPDATE sign_recipients SET status='done', done_at=?, values_json=?, signature_key=?, initials_key=?, method=?, consent=?, ip=?, user_agent=?, verified_by=?
           WHERE id=? AND link_version=? AND status IN ('waiting','notified','viewed')
             AND EXISTS (SELECT 1 FROM sign_envelopes e WHERE e.id = sign_recipients.envelope_id AND e.status='sent' AND (e.expires_at IS NULL OR e.expires_at > ?)
               AND (e.ordered = 0 OR NOT EXISTS (SELECT 1 FROM sign_recipients p WHERE p.envelope_id = e.id AND p.position < sign_recipients.position AND p.role <> 'copy' AND p.status <> 'done')))`,
          e.at, JSON.stringify(d.values), d.signatureKey, d.initialsKey, d.method, d.consent, d.ip, d.userAgent, d.verifiedBy, r.id, r.linkVersion, e.at,
        ),
        r.envelopeId, e,
      ),
    async decline(r, reason, e) {
      const [done] = await session.batch([
        q(
          `UPDATE sign_envelopes SET status='declined', finished_at=?, reason=?, updated_at=? WHERE id=? AND status='sent'
             AND EXISTS (SELECT 1 FROM sign_recipients WHERE id=? AND link_version=? AND status IN ('waiting','notified','viewed'))`,
          e.at, reason, e.at, r.envelopeId, r.id, r.linkVersion,
        ),
        line(r.envelopeId, e),
        q(`UPDATE sign_recipients SET status='declined', done_at=? WHERE id=? AND changes() > 0`, e.at, r.id),
      ])
      return (done!.meta.changes ?? 0) > 0
    },
    close: (id, status, reason, e) =>
      step(
        q(`UPDATE sign_envelopes SET status=?, finished_at=?, reason=?, updated_at=? WHERE id=? AND status IN ('sent','scheduled')`, status, e.at, reason, e.at, id),
        id, e,
      ),
    correct: (r, name, email, e) =>
      step(
        q(
          `UPDATE sign_recipients SET name=?, email=?, link_version=link_version+1, status='waiting', notified_at=NULL, mailed_at=NULL, viewed_at=NULL, code_hash=NULL
           WHERE id=? AND link_version=? AND status IN ('waiting','notified','viewed') AND EXISTS (SELECT 1 FROM sign_envelopes WHERE id=? AND status='sent')`,
          name, email, r.id, r.linkVersion, r.envelopeId,
        ),
        r.envelopeId, e,
      ),
    claimReminder: (r, before, e) =>
      step(
        q(`UPDATE sign_recipients SET reminded_at=?, reminders=reminders+1 WHERE id=? AND link_version=? AND COALESCE(reminded_at, 0) <= ?`, e.at, r.id, r.linkVersion, before),
        r.envelopeId, e,
      ),

    async setCode(recipientId, hash, expiresAt) {
      await q(`UPDATE sign_recipients SET code_hash=?, code_expires_at=?, code_attempts=0 WHERE id=?`, hash, expiresAt, recipientId).run()
    },
    async redeemCode(recipientId, hash, now, maxAttempts) {
      // Counting the try comes first and is unconditional, so guesses cannot be raced.
      const [, used] = await session.batch([
        q(`UPDATE sign_recipients SET code_attempts = code_attempts + 1 WHERE id=? AND code_hash IS NOT NULL`, recipientId),
        q(`UPDATE sign_recipients SET code_hash=NULL WHERE id=? AND code_hash=? AND code_expires_at>? AND code_attempts<=?`, recipientId, hash, now, maxAttempts),
      ])
      return (used!.meta.changes ?? 0) > 0
    },

    startSealing: (id, now) =>
      changed(
        `UPDATE sign_envelopes SET status='sealing', sealing_at=?, updated_at=? WHERE id=? AND status='sent'
           AND NOT EXISTS (SELECT 1 FROM sign_recipients WHERE envelope_id=sign_envelopes.id AND role<>'copy' AND status<>'done')
           AND EXISTS (SELECT 1 FROM sign_recipients WHERE envelope_id=sign_envelopes.id AND role='signer')`,
        now, now, id,
      ),
    setSealed: (documentId, key, sha) => changed(`UPDATE sign_documents SET sealed_key=?, sealed_sha=? WHERE id=? AND sealed_key IS NULL`, key, sha, documentId),
    complete: (id, key, sha, e) =>
      step(
        q(`UPDATE sign_envelopes SET status='completed', sealing_at=NULL, certificate_key=?, certificate_sha=?, finished_at=?, updated_at=? WHERE id=? AND status='sealing'`, key, sha, e.at, e.at, id),
        id, e,
      ),
    // Telling everyone is its own step with a ten-minute lease, so a broken-off run is picked up and two runs never overlap.
    claimTelling: (id, now) =>
      changed(`UPDATE sign_envelopes SET sealing_at=? WHERE id=? AND status='completed' AND told_at IS NULL AND (sealing_at IS NULL OR sealing_at <= ? - 600000)`, now, id, now),
    async endTelling(id, toldAt) {
      await q(`UPDATE sign_envelopes SET sealing_at=NULL, told_at=? WHERE id=? AND told_at IS NULL`, toldAt, id).run()
    },
    async bySealedSha(sha) {
      const [row] = await rows(
        `SELECT e.* FROM sign_envelopes e WHERE e.status='completed' AND (e.certificate_sha = ?1 OR e.id IN (SELECT envelope_id FROM sign_documents WHERE sealed_sha = ?1)) LIMIT 1`,
        sha,
      )
      return row ? parts(mapContract(row)) : null
    },

    async uploads(envelopeId) {
      return (await rows(`SELECT * FROM sign_uploads WHERE envelope_id = ? ORDER BY uploaded_at`, envelopeId)).map(mapUpload)
    },
    async putUpload(u, e) {
      // Read inside the transaction: of two uploads at once, the later one sees and replaces the earlier.
      const [before, made] = await session.batch<Row>([
        q(`SELECT blob_key FROM sign_uploads WHERE recipient_id=? AND request_id=? AND deleted_at IS NULL`, u.recipientId, u.requestId),
        q(
          `INSERT INTO sign_uploads (id,envelope_id,recipient_id,request_id,file_name,content_type,size,blob_key,uploaded_at,delete_at)
           SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM sign_envelopes WHERE id = ?)
           ON CONFLICT (recipient_id, request_id) DO UPDATE SET id=excluded.id, file_name=excluded.file_name, content_type=excluded.content_type, size=excluded.size,
             blob_key=excluded.blob_key, uploaded_at=excluded.uploaded_at, delete_at=excluded.delete_at, deleted_at=NULL`,
          u.id, u.envelopeId, u.recipientId, u.requestId, u.fileName, u.contentType, u.size, u.blobKey, u.uploadedAt, u.deleteAt, u.envelopeId,
        ),
        line(u.envelopeId, e),
      ])
      return (made!.meta.changes ?? 0) > 0 ? before!.results.map((r) => str(r['blob_key'])) : null
    },
    async uploadsToDelete(now, limit) {
      return (await rows(`SELECT * FROM sign_uploads WHERE deleted_at IS NULL AND delete_at <= ? ORDER BY delete_at LIMIT ?`, now, limit)).map(mapUpload)
    },
    // By blob key too: a file replaced a moment ago is a different one.
    uploadDeleted: (u, e) => step(q(`UPDATE sign_uploads SET deleted_at=?, file_name='' WHERE id=? AND blob_key=? AND deleted_at IS NULL`, e.at, u.id, u.blobKey), u.envelopeId, e),

    async dueIds(what, now) {
      const sql = {
        scheduled: `SELECT e.id FROM sign_envelopes e WHERE ${DUE} ORDER BY e.send_at LIMIT 50`,
        expired: `SELECT id FROM sign_envelopes WHERE status='sent' AND expires_at <= ? LIMIT 50`,
        stuck: `SELECT id FROM sign_envelopes WHERE status='sealing' AND sealing_at <= ? - 600000 LIMIT 20`,
        untold: `SELECT id FROM sign_envelopes WHERE status='completed' AND told_at IS NULL AND COALESCE(sealing_at, finished_at) <= ? - 600000 LIMIT 20`,
        // Sent, but someone whose turn it is has no email yet, or everyone is done: a step that broke off midway.
        stalled: `SELECT e.id FROM sign_envelopes e WHERE e.status='sent' AND e.updated_at <= ?1 - 120000 AND (
            NOT EXISTS (SELECT 1 FROM sign_recipients r WHERE r.envelope_id=e.id AND r.role<>'copy' AND r.status<>'done')
            OR EXISTS (SELECT 1 FROM sign_recipients r WHERE r.envelope_id=e.id AND r.role<>'copy'
              AND ((r.status='waiting' AND r.notified_at IS NULL) OR (r.status='notified' AND r.mailed_at IS NULL AND r.notified_at <= ?1 - 600000))
              AND (e.ordered=0 OR NOT EXISTS (SELECT 1 FROM sign_recipients p WHERE p.envelope_id=e.id AND p.position<r.position AND p.role<>'copy' AND p.status<>'done')))
          ) LIMIT 50`,
      }[what]
      return (await rows(sql, now)).map((r) => str(r['id']))
    },
    async retrySealing(id, now) {
      return changed(`UPDATE sign_envelopes SET sealing_at=? WHERE id=? AND status='sealing' AND sealing_at <= ? - 600000`, now, id, now)
    },
    async reminderIds(now, maxReminders) {
      const last = `COALESCE(r.reminded_at, r.done_at, r.notified_at)`
      return (
        await rows(
          `SELECT DISTINCT e.id FROM sign_envelopes e JOIN sign_recipients r ON r.envelope_id = e.id
           WHERE e.remind_days IS NOT NULL AND r.role <> 'copy' AND r.reminders < ?2 AND ${last} <= ?1 - e.remind_days * 86400000 AND (
             (e.status = 'sent' AND r.status IN ('notified','viewed'))
             OR (e.status IN ('sent','sealing','completed') AND r.status = 'done' AND r.done_at > ?1 - 90 * 86400000 AND EXISTS (
               SELECT 1 FROM json_each(e.uploads_json) u WHERE json_extract(u.value,'$.recipientId') = r.id AND json_extract(u.value,'$.required') = 1
                 AND NOT EXISTS (SELECT 1 FROM sign_uploads s WHERE s.recipient_id = r.id AND s.request_id = json_extract(u.value,'$.id')))))
           LIMIT 50`,
          now, maxReminders,
        )
      ).map((r) => str(r['id']))
    },

    async rule(eventTypeId) {
      const [row] = await rows(`SELECT * FROM sign_rules WHERE event_type_id = ?`, eventTypeId)
      return row ? mapRule(row) : null
    },
    async rulesForTemplate(templateId) {
      return (await rows(
        `SELECT r.* FROM sign_rules r JOIN sign_envelopes e ON e.id = r.template_id
         WHERE r.template_id = ? AND r.event_type_id IN (SELECT id FROM event_types) AND (r.user_id = e.user_id OR ${sharedWith('r.user_id')})`,
        templateId,
      )).map(mapRule)
    },
    async setRule(rule, expectedRevision, expectedRule) {
      // Recheck a pending connection within the write. Never overwrite an event's
      // rule if a teammate connected, replaced or removed it during review.
      const match = expectedRule === undefined ? '' : `
         AND EXISTS (SELECT 1 FROM event_types t WHERE t.id=?1 AND ${managesEvent('?2')})
         AND ${expectedRule === null
           ? 'NOT EXISTS (SELECT 1 FROM sign_rules WHERE event_type_id=?1)'
           : 'EXISTS (SELECT 1 FROM sign_rules WHERE event_type_id=?1 AND user_id=?7 AND template_id=?8 AND timing=?9 AND enabled_at=?10)'}`
      // Turning it on, or changing when, starts from now; a new template alone keeps the start.
      return changed(
        `INSERT INTO sign_rules (event_type_id,user_id,template_id,timing,enabled_at)
         SELECT ?1,?2,?3,?4,?5 WHERE EXISTS (SELECT 1 FROM sign_envelopes e WHERE e.id=?3 AND e.kind='template'
           AND (?6 IS NULL OR e.revision=?6) AND (e.user_id=?2 OR ${sharedWith('?2')}))${match}
         ON CONFLICT (event_type_id) DO UPDATE SET user_id=excluded.user_id, template_id=excluded.template_id,
           enabled_at=CASE WHEN timing=excluded.timing THEN enabled_at ELSE excluded.enabled_at END, timing=excluded.timing`,
        rule.eventTypeId, rule.userId, rule.templateId, rule.timing, rule.enabledAt, expectedRevision ?? null,
        ...(expectedRule ? [expectedRule.userId, expectedRule.templateId, expectedRule.timing, expectedRule.enabledAt] : []),
      )
    },
    async deleteRule(eventTypeId) {
      await q(`DELETE FROM sign_rules WHERE event_type_id = ?`, eventTypeId).run()
    },
    async dueBookings(now, limit) {
      // The three-day floor keeps the scan short; the job runs every five minutes.
      const found = await rows(
        `SELECT b.id AS booking_id, r.* FROM sign_rules r JOIN bookings b ON b.event_type_id = r.event_type_id
         WHERE b.status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM sign_booking_sends s WHERE s.booking_id = b.id)
           AND ((r.timing = 'booked' AND b.created_at >= r.enabled_at AND b.created_at >= ?1 - 259200000)
             OR (r.timing = 'after' AND b.end_utc <= ?1 AND b.end_utc >= r.enabled_at AND b.end_utc >= ?1 - 259200000))
         ORDER BY b.end_utc LIMIT ?2`,
        now, limit,
      )
      return found.map((r) => ({ bookingId: str(r['booking_id']), rule: mapRule(r) }))
    },
    async bookingSend(bookingId) {
      const [row] = await rows(`SELECT * FROM sign_booking_sends WHERE booking_id = ?`, bookingId)
      return row ? mapSend(row) : null
    },
    claimBooking: (s) =>
      changed(
        `INSERT INTO sign_booking_sends (booking_id,user_id,envelope_id,status,reason,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT (booking_id) DO NOTHING`,
        s.bookingId, s.userId, s.envelopeId, s.status, s.reason, s.updatedAt,
      ),
    settleBooking: (bookingId, from, to, reason, now) =>
      changed(`UPDATE sign_booking_sends SET status=?, reason=?, updated_at=? WHERE booking_id=? AND status=?`, to, reason, now, bookingId, from),
    async clearBooking(bookingId) {
      await q(`DELETE FROM sign_booking_sends WHERE booking_id = ? AND status IN ('stopped','failed')`, bookingId).run()
    },
    async stuckBookings(now) {
      return (await rows(`SELECT * FROM sign_booking_sends WHERE status='sending' AND updated_at <= ? - 600000 LIMIT 20`, now)).map(mapSend)
    },
    claimStuck: (bookingId, now) => changed(`UPDATE sign_booking_sends SET updated_at=? WHERE booking_id=? AND status='sending' AND updated_at <= ? - 600000`, now, bookingId, now),
    async moveToBooking(envelopeId, bookingId) {
      await q(`UPDATE sign_envelopes SET booking_id = ? WHERE id = ?`, bookingId, envelopeId).run()
    },

    async trackFile(key, dueAt) {
      await q(`INSERT INTO sign_trash (blob_key,due_at) VALUES (?,?)`, key, dueAt).run()
    },
    async trash(now, limit) {
      // Keys are sign/<contract id>/…, so only that one contract has to be looked at.
      const found = await rows(
        `WITH t AS (SELECT id, blob_key AS k, substr(blob_key, 6, instr(substr(blob_key, 6), '/') - 1) AS e FROM sign_trash WHERE due_at <= ? ORDER BY due_at, id LIMIT ?)
         SELECT id, k, (EXISTS (SELECT 1 FROM sign_documents WHERE envelope_id = e AND (source_key = k OR sealed_key = k))
           OR EXISTS (SELECT 1 FROM sign_recipients WHERE envelope_id = e AND (signature_key = k OR initials_key = k))
           OR EXISTS (SELECT 1 FROM sign_uploads WHERE envelope_id = e AND blob_key = k AND deleted_at IS NULL)
           OR EXISTS (SELECT 1 FROM sign_envelopes WHERE sign_envelopes.id = e AND certificate_key = k)) AS used FROM t`,
        now, limit,
      )
      return found.map((r) => ({ id: Number(r['id']), key: str(r['k']), used: Number(r['used']) === 1 }))
    },
    async untrash(id) {
      await q(`DELETE FROM sign_trash WHERE id = ?`, id).run()
    },
    async postponeTrash(id, dueAt) {
      await q(`UPDATE sign_trash SET due_at = ? WHERE id = ?`, dueAt, id).run()
    },

    remove: (id) => erase(id, `e.status NOT IN ('sent','sealing')`),
    async deletionRule(userId) {
      const [row] = await rows(`SELECT * FROM sign_settings WHERE user_id = ?`, userId)
      return row ? { days: numOrNull(row['delete_after_days']), setAt: Number(row['set_at']) } satisfies DeletionRule : null
    },
    async setDeletionRule(userId, days, now) {
      await q(
        `INSERT INTO sign_settings (user_id,delete_after_days,set_at) VALUES (?,?,?)
         ON CONFLICT (user_id) DO UPDATE SET set_at = CASE WHEN delete_after_days IS excluded.delete_after_days THEN set_at ELSE excluded.set_at END,
           delete_after_days = excluded.delete_after_days`,
        userId, days, now,
      ).run()
    },
    async closedBefore(userId, at) {
      const [row] = await rows(`SELECT COUNT(*) AS n FROM sign_envelopes WHERE user_id = ? AND kind = 'contract' AND status IN ('completed','declined','voided','expired') AND finished_at <= ?`, userId, at)
      return Number(row?.['n'] ?? 0)
    },
    async outdatedIds(now, limit) {
      return (await rows(`SELECT e.id FROM sign_envelopes e WHERE ${outdated('?1')} ORDER BY e.finished_at LIMIT ?2`, now, limit)).map((r) => str(r['id']))
    },
    removeOutdated: (id, now) => erase(id, outdated('?2'), now),
  }
}
