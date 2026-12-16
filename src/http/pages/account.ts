/**
 * "Your data" on the settings page — download everything, or close the
 * account — and the page shown once the account is gone. Its own file so the
 * settings page only gains one call (http/account-routes.ts has the routes).
 */

import { escapeHtml, errorPage, shellFoot, shellHead } from './booking.js'

/** The form field the confirmation address is typed into. */
export const CONFIRM_EMAIL_FIELD = 'confirm_email'
/** `errors[...]` key the delete form's message is shown under. */
export const DELETE_ERROR_KEY = 'delete_account'

export function accountDataSection(d: { csrf: string; email: string; errors: Record<string, string> }): string {
  const err = d.errors[DELETE_ERROR_KEY]
  return `<section class="pu-card" aria-label="Your data" style="margin-top:1.25rem" id="your-data">
  <h2>Your data</h2>
  <h3 style="font-size:1rem;margin:1rem 0 .25rem">Download my data</h3>
  <p class="pu-muted">One JSON file with your profile and booking page look, schedules, event types, bookings (with your guests&rsquo; names, emails and answers), teams, pending team invitations, calendar connections, API keys, webhooks, notification channels and polls. Passwords, tokens, keys and secrets are never included.</p>
  <p><a class="pu-btn pu-btn-ghost" href="/dashboard/settings/export" download>Download my data</a></p>

  <h3 style="font-size:1rem;margin:1.5rem 0 .25rem">Delete my account</h3>
  <div class="pu-callout pu-callout-warn" role="note" style="margin:.5rem 0 .75rem">
    <p style="margin:0 0 .5rem"><strong>This cannot be undone.</strong> Deleting your account:</p>
    <ul style="margin:0;padding-left:1.25rem">
      <li>cancels every upcoming booking you host alone, and emails each guest the cancellation;</li>
      <li>takes you off upcoming team bookings you share with other hosts &mdash; those still happen;</li>
      <li>deletes your profile, schedules, event types, past and cancelled bookings you hosted alone, polls, API keys, webhooks, notification channels and calendar connections;</li>
      <li>deletes any team where you are the only member, with its event types, and removes you from your other teams;</li>
      <li>deletes the team invitations you sent and any addressed to you.</li>
    </ul>
  </div>
  <form method="post" action="/dashboard/settings/delete-account">
    <input type="hidden" name="csrf" value="${escapeHtml(d.csrf)}">
    <label for="${CONFIRM_EMAIL_FIELD}">Type <code>${escapeHtml(d.email)}</code> to confirm</label>
    <input id="${CONFIRM_EMAIL_FIELD}" name="${CONFIRM_EMAIL_FIELD}" type="email" autocomplete="off" required aria-required="true"${err ? ` aria-describedby="err-${DELETE_ERROR_KEY}"` : ''}>
    ${err ? `<p class="pu-err" id="err-${DELETE_ERROR_KEY}" role="alert">${escapeHtml(err)}</p>` : ''}
    <div style="margin-top:1rem"><button class="pu-btn pu-btn-danger" type="submit">Delete my account</button></div>
  </form>
</section>`
}

export function accountDeletedPage(brandName: string): string {
  return (
    shellHead({ title: `Account deleted · ${brandName}`, brandName }) +
    errorPage('Your account was deleted', `Your ${brandName} account and its data are gone. Thank you for using ${brandName}.`) +
    `<p style="text-align:center"><a href="/">Back to the home page</a></p>` +
    shellFoot()
  )
}
