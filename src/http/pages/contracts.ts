/**
 * The public cancellation (§ 312k BGB) and withdrawal (§ 356a BGB) pages
 * (pt9), no sign-in, through the inbox (Behrad 17.12.2026):
 *
 *   requestFormPage        the footer link's page: the address only
 *   requestSentPage        "check your inbox" — the same for every address
 *   declarationFormPage    the confirmation page the emailed link opens:
 *                          the legal fields and the button that acts
 *   keepPage / keptPage    "Keep my plan": close the request, change nothing
 *   linkUnusablePage       used, kept or expired link
 *   declarationReceivedPage  after the button, to save or print
 */

import {
  BUTTONS,
  CANCEL_PATH,
  formatReceived,
  WITHDRAW_PATH,
  WITHDRAWAL_DAYS,
  REQUEST_TTL_DAYS,
  type DeclarationInput,
  type DeclarationKind,
} from '../../core/domain/contracts.js'
import { escapeHtml } from './booking.js'

const card = (body: string) => `<article class="pu-card" style="max-width:36rem;margin:2rem auto">
  ${body}
</article>`

const pathOf = (kind: DeclarationKind) => (kind === 'cancel' ? CANCEL_PATH : WITHDRAW_PATH)

/** Step 1, the page the footer link opens: the address only. */
export function requestFormPage(d: { kind: DeclarationKind; token: string; email?: string; error?: string; supportEmail: string }): string {
  const cancel = d.kind === 'cancel'
  return card(`<h1>${cancel ? 'Cancel your contract' : 'Withdraw from your contract'}</h1>
  ${
    cancel
      ? '<p>Enter the email address of your account. We send a link to that inbox; it opens the page where you confirm your cancellation, or keep your plan. You do not need to sign in, and nothing changes until you confirm.</p>'
      : `<p>If you are a consumer, you can withdraw from a paid plan within ${WITHDRAWAL_DAYS} days of ordering it, without giving a reason. Enter the email address of your account. We send a link to that inbox; it opens the page where you confirm your withdrawal, or keep your plan. You do not need to sign in, and nothing changes until you confirm.</p>
  <p class="pu-muted">To cancel instead, use <a href="${CANCEL_PATH}">${escapeHtml(BUTTONS.cancelLink.en)}</a>.</p>`
  }
  <form method="post" action="${pathOf(d.kind)}" novalidate>
    <input type="hidden" name="token" value="${escapeHtml(d.token)}">
    <label for="decl-email">Email address of your account</label>
    <input id="decl-email" name="email" type="email" required aria-required="true" autocomplete="email" maxlength="254" value="${escapeHtml(d.email ?? '')}"${d.error ? ' aria-describedby="err-email" aria-invalid="true"' : ''}>
    ${d.error ? `<p class="pu-err" id="err-email">${escapeHtml(d.error)}</p>` : ''}
    <p style="margin-top:1.25rem"><button class="pu-btn" type="submit">Send me the link</button></p>
  </form>
  <p class="pu-muted" style="font-size:.8125rem">You can also write to <a href="mailto:${escapeHtml(d.supportEmail)}">${escapeHtml(d.supportEmail)}</a>.</p>`)
}

/** After step 1. Word for word the same for every address, so it tells nobody whether an address has an account. */
export function requestSentPage(kind: DeclarationKind): string {
  return card(`<h1>Check your inbox</h1>
  <p>We sent a link to confirm. It opens the page where you confirm your ${kind === 'cancel' ? 'cancellation' : 'withdrawal'}, or keep your plan.</p>
  <p class="pu-muted">Nothing has changed yet. The link works once, for ${REQUEST_TTL_DAYS} days. If it does not arrive within a few minutes, check your spam folder.</p>`)
}

/** A link that was used, kept, has expired, or was never valid. */
export function linkUnusablePage(kind: DeclarationKind): string {
  return card(`<h1>This link no longer works</h1>
  <p>Each link works once, for ${REQUEST_TTL_DAYS} days. If you still want to ${kind === 'cancel' ? 'cancel' : 'withdraw'}, please <a href="${pathOf(kind)}">start again</a>.</p>`)
}

/** "Keep my plan" from the email: one button, so a mail scanner that opens links decides nothing. */
export function keepPage(d: { kind: DeclarationKind; link: string }): string {
  return card(`<h1>Keep your plan?</h1>
  <p>Your plan carries on as it is, and this ${d.kind === 'cancel' ? 'cancellation' : 'withdrawal'} request is closed.</p>
  <form method="post" action="${pathOf(d.kind)}/keep">
    <input type="hidden" name="t" value="${escapeHtml(d.link)}">
    <p><button class="pu-btn" type="submit" data-keep-button>Keep my plan</button></p>
  </form>
  <p class="pu-muted" style="font-size:.8125rem">Meant to ${d.kind === 'cancel' ? 'cancel' : 'withdraw'} after all? <a href="${pathOf(d.kind)}/confirm?t=${encodeURIComponent(d.link)}">Go to the confirmation page</a>.</p>`)
}

export function keptPage(): string {
  return card(`<h1>Nothing has changed</h1>
  <p>Your plan carries on as it is. The request is closed, and its link no longer works.</p>`)
}

export interface DeclarationFormData {
  kind: DeclarationKind
  /** The emailed link's token (request id + secret). */
  link: string
  /** The address the link went to: shown, not editable. */
  email: string
  values?: Partial<DeclarationInput>
  errors?: Record<string, string>
  /** Today in Berlin, the earliest wished end date. */
  today: string
  supportEmail: string
}

function err(errors: Record<string, string> | undefined, name: string): string {
  const e = errors?.[name]
  return e ? `<p class="pu-err" id="err-${name}">${escapeHtml(e)}</p>` : ''
}

function described(errors: Record<string, string> | undefined, name: string): string {
  return errors?.[name] ? ` aria-describedby="err-${name}" aria-invalid="true"` : ''
}

export function declarationFormPage(d: DeclarationFormData): string {
  const cancel = d.kind === 'cancel'
  const v = d.values ?? {}
  const e = d.errors
  const title = cancel ? 'Cancel your contract' : 'Withdraw from your contract'
  const button = cancel ? BUTTONS.cancelConfirm : BUTTONS.withdrawConfirm
  const extraordinary = v.cancelType === 'extraordinary'
  const dated = !!v.wishedEnd && v.wishedEnd !== 'earliest'
  const intro = cancel
    ? `<p>Confirm your cancellation here. We confirm it by email straight away, with the date and time we received it and the day your contract ends.</p>
  <p class="pu-muted">An ordinary cancellation takes effect at the end of the period you have paid for. If you have a good cause to end the contract early, choose an extraordinary cancellation and tell us why.</p>`
    : `<p>If you are a consumer, you can withdraw from a paid plan within ${WITHDRAWAL_DAYS} days of ordering it, without giving a reason. Confirm your withdrawal here. We confirm it by email straight away, with the date and time we received it.</p>
  <p class="pu-muted">Within the ${WITHDRAWAL_DAYS} days we end your plan straight away and refund everything you paid. After the ${WITHDRAWAL_DAYS} days we treat it as an ordinary cancellation. To cancel instead, use <a href="${CANCEL_PATH}">${escapeHtml(BUTTONS.cancelLink.en)}</a>.</p>`
  return `<article class="pu-card" style="max-width:36rem;margin:2rem auto">
  <h1>${title}</h1>
  ${intro}
  <form method="post" action="${pathOf(d.kind)}/confirm" novalidate>
    <input type="hidden" name="t" value="${escapeHtml(d.link)}">
    <p>Email address of your account: <strong>${escapeHtml(d.email)}</strong></p>
    <label for="decl-name">Your name</label>
    <input id="decl-name" name="name" required aria-required="true" autocomplete="name" maxlength="200" value="${escapeHtml(v.name ?? '')}"${described(e, 'name')}>
    ${err(e, 'name')}
    <label for="decl-contract">Which contract</label>
    <input id="decl-contract" name="contract" required aria-required="true" maxlength="200" value="${escapeHtml(v.contract ?? 'Daybound plan (monthly or yearly)')}"${described(e, 'contract')}>
    ${err(e, 'contract')}
    ${
      cancel
        ? `<fieldset style="border:0;padding:0;margin:1rem 0 0">
      <legend style="font-weight:600">Type of cancellation</legend>
      <label class="pu-check"><input type="radio" name="cancel_type" value="ordinary"${extraordinary ? '' : ' checked'}> Ordinary cancellation</label>
      <label class="pu-check"><input type="radio" name="cancel_type" value="extraordinary"${extraordinary ? ' checked' : ''}> Extraordinary cancellation (for good cause)</label>
    </fieldset>
    <label for="decl-reason">Reason <span class="pu-muted">(only for an extraordinary cancellation)</span></label>
    <textarea id="decl-reason" name="reason" rows="3" maxlength="2000"${described(e, 'reason')}>${escapeHtml(v.reason ?? '')}</textarea>
    ${err(e, 'reason')}
    <fieldset style="border:0;padding:0;margin:1rem 0 0">
      <legend style="font-weight:600">When should the contract end?</legend>
      <label class="pu-check"><input type="radio" name="end" value="earliest"${dated ? '' : ' checked'}> As early as possible</label>
      <label class="pu-check"><input type="radio" name="end" value="date"${dated ? ' checked' : ''}> On this day:</label>
      <input id="decl-end-date" name="end_date" type="date" min="${escapeHtml(d.today)}" value="${dated ? escapeHtml(v.wishedEnd!) : ''}" aria-label="Wished end date" style="max-width:12rem"${described(e, 'end_date')}>
      ${err(e, 'end_date')}
    </fieldset>`
        : ''
    }
    <p style="margin-top:1.25rem"><button class="pu-btn${cancel ? ' pu-btn-danger' : ''}" type="submit">${escapeHtml(button.en)} <span lang="de">(${escapeHtml(button.de)})</span></button></p>
  </form>
  <form method="post" action="${pathOf(d.kind)}/keep" style="margin-top:.5rem">
    <input type="hidden" name="t" value="${escapeHtml(d.link)}">
    <button class="pu-btn pu-btn-ghost" type="submit" data-keep-button>Keep my plan</button>
  </form>
  <p class="pu-muted" style="font-size:.8125rem">You can also write to <a href="mailto:${escapeHtml(d.supportEmail)}">${escapeHtml(d.supportEmail)}</a>.</p>
</article>`
}

export interface DeclarationReceivedData {
  input: DeclarationInput
  receivedAt: number
  reference: string
}

/**
 * The page after "Cancel now" / "Confirm withdrawal": what was declared and
 * when, to save or print. Deliberately identical for an address with or
 * without an account; the email to that address says when the contract ends.
 */
export function declarationReceivedPage(d: DeclarationReceivedData): string {
  const cancel = d.input.kind === 'cancel'
  const i = d.input
  const rows: Array<[string, string]> = [
    ['Received', formatReceived(d.receivedAt)],
    ['Name', i.name],
    ['Email', i.email],
    ['Contract', i.contract],
  ]
  if (cancel) {
    rows.push(['Type', i.cancelType === 'extraordinary' ? 'Extraordinary cancellation (for good cause)' : 'Ordinary cancellation'])
    if (i.reason) rows.push(['Reason', i.reason])
    rows.push(['Wished end', i.wishedEnd && i.wishedEnd !== 'earliest' ? i.wishedEnd : 'As early as possible'])
  }
  rows.push(['Reference', d.reference])
  return `<article class="pu-card" style="max-width:36rem;margin:2rem auto" data-declaration-received>
  <h1>${cancel ? 'Your cancellation has been received' : 'Your withdrawal has been received'}</h1>
  <p>We received your ${cancel ? 'cancellation' : 'withdrawal'} on <strong>${escapeHtml(formatReceived(d.receivedAt))}</strong>. Please save or print this page.</p>
  <table style="margin:1rem 0">
    ${rows.map(([k, v]) => `<tr><th scope="row" style="text-align:left;padding-right:1.25rem;vertical-align:top">${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('')}
  </table>
  <p>We are sending a confirmation to <strong>${escapeHtml(i.email)}</strong> now. It says ${cancel ? 'when your contract ends' : 'when your contract ends and what we refund'}. If it does not arrive within a few minutes, check your spam folder.</p>
</article>`
}
