/** Emails about contracts. Only signing uses the Daybound letterhead. */

import { deleteAfterText } from './domain/signing.js'
import type { EmailContent } from './email-templates.js'
import { renderSigning } from './signing-email-frame.js'

interface Base {
  brandName: string
  supportEmail?: string
  title: string
}

const day = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(t)
const help = (d: Base) => (d.supportEmail ? [`Questions about this service? Write to ${d.supportEmail}.`] : [])

/** To a signer or approver: here is your link. Also the reminder. */
export function signRequestEmail(d: Base & { sender: string; senderEmail: string; message: string; url: string; approver: boolean; expiresAt: number | null; reminder: boolean; files: string[] }): EmailContent {
  const verb = d.approver ? 'approve' : 'sign'
  return renderSigning(
    {
      brandName: d.brandName,
      preheader: `${d.sender} asks you to ${verb} ${d.title}`,
      heading: d.reminder ? `Reminder: please ${verb}` : `Please ${verb}`,
      intro: `${d.sender} (${d.senderEmail}) sent you "${d.title}" to ${verb}. You do not need an account.`,
      rows: [
        ...(d.message ? [{ label: 'Message', value: d.message }] : []),
        ...(d.expiresAt ? [{ label: d.approver ? 'Approve by' : 'Sign by', value: day(d.expiresAt) }] : []),
        ...(d.files.length ? [{ label: d.approver ? 'Upload after approval' : 'Upload after signing', value: d.files.join(', ') }] : []),
      ],
      ctas: [{ label: d.approver ? 'Read and approve' : 'Read and sign', url: d.url, primary: true }],
      notes: ['This link is personal. Do not forward it: whoever opens it can act in your name.', `If you do not know ${d.sender}, ignore this email.`, ...help(d)],
    },
    `${d.reminder ? 'Reminder: ' : ''}${d.sender} asks you to ${verb} "${d.title}"`,
  )
}

export function signCodeEmail(d: Base & { code: string }): EmailContent {
  return renderSigning(
    {
      brandName: d.brandName,
      preheader: `Your code is ${d.code}`,
      heading: d.code,
      code: true,
      intro: `Enter this code to open "${d.title}". It works for 15 minutes.`,
      rows: [],
      ctas: [],
      notes: ['If you did not ask for this, ignore this email.', ...help(d)],
    },
    `${d.code} is your code for "${d.title}"`,
  )
}

// The copy link can start a ZIP download when attachments aren't available.
// A return to the upload step must never trigger that download.
function uploadStep(url: string, count: number) {
  return {
    heading: count === 1 ? 'One file left to upload' : `${count} files left to upload`,
    action: { label: count === 1 ? 'Upload file' : 'Upload files', url: url.replace(/\?download=1$/, ''), primary: true },
  }
}

/** To everyone when it is complete. */
export function completedEmail(d: Base & { url: string; host: boolean; people: string[]; files: string[]; paymentUrl: string; deleteAfterDays: number | null }): EmailContent {
  const kept = d.deleteAfterDays ? deleteAfterText(d.deleteAfterDays) : ''
  const step = !d.host && d.files.length ? uploadStep(d.url, d.files.length) : null
  return renderSigning(
    {
      brandName: d.brandName,
      preheader: step?.heading ?? `${d.title} is signed by everyone`,
      heading: step?.heading ?? 'Signed by everyone',
      intro: step
        ? `Your sealed copy of "${d.title}" and the signing certificate are ready. Please upload ${d.files.length === 1 ? 'the requested file' : 'the requested files'} to finish your part.`
        : `"${d.title}" is complete. Download the sealed copy and the signing certificate, and keep them.`,
      rows: [
        { label: 'Signed by', value: d.people.join(', ') },
        ...(d.files.length ? [{ label: d.host ? 'Still to come' : 'Still needed from you', value: d.files.join(', ') }] : []),
      ],
      ctas: [
        ...(step ? [step.action] : []),
        { label: d.host ? 'Open the contract' : 'Get your copy', url: d.url, primary: !step },
        ...(d.paymentUrl ? [{ label: 'Pay now', url: d.paymentUrl }] : []),
      ],
      notes: [
        ...(d.host
          ? kept ? [`Your rule deletes finished contracts after ${kept}. Download this one if you need it longer.`] : []
          : [`This link is personal. Download your copy now: ${kept ? `the contract is deleted here after ${kept}, or earlier by the sender.` : 'the sender can delete the contract later.'}`]),
        ...help(d),
      ],
    },
    `Signed: "${d.title}"`,
  )
}

/** To a signer or approver with outstanding required files. */
export function filesReminderEmail(d: Base & { sender: string; url: string; files: string[] }): EmailContent {
  const step = uploadStep(d.url, d.files.length)
  return renderSigning(
    {
      brandName: d.brandName,
      preheader: `${d.sender} still needs ${d.files.join(', ')}`,
      heading: step.heading,
      intro: `${d.sender} still needs ${d.files.length === 1 ? 'this file' : 'these files'} for "${d.title}".`,
      rows: [{ label: 'Please send', value: d.files.join(', ') }],
      ctas: [step.action],
      notes: ['Only the sender can open what you upload. It is deleted automatically.', ...help(d)],
    },
    `Still needed for "${d.title}": ${d.files.join(', ')}`,
  )
}

/** To signers when the contract is off, for whatever reason. */
export function closedEmail(d: Base & { sender: string; reason: string }): EmailContent {
  return renderSigning(
    {
      brandName: d.brandName,
      preheader: `You no longer need to sign ${d.title}`,
      heading: 'No longer needed',
      intro: `"${d.title}" from ${d.sender} was closed before everyone signed. You do not need to do anything.`,
      rows: d.reason ? [{ label: 'Reason', value: d.reason }] : [],
      ctas: [],
      notes: help(d),
    },
    `Closed: "${d.title}"`,
  )
}

/** To the host: something about their contract they should know. */
export function hostNoteEmail(d: Base & { heading: string; intro: string; rows?: Array<{ label: string; value: string }>; url: string; subject: string }): EmailContent {
  return renderSigning(
    { brandName: d.brandName, preheader: d.intro, heading: d.heading, intro: d.intro, rows: d.rows ?? [], ctas: [{ label: 'Open the contract', url: d.url, primary: true }], notes: help(d) },
    d.subject,
  )
}
