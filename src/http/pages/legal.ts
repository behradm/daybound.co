/**
 * Privacy policy and terms.
 *
 * These exist because Google's OAuth verification checks that both URLs
 * resolve and describe the actual data handling for the requested scopes — a
 * generic template is a common rejection reason. So this describes what the
 * engine genuinely does, and the claims are checkable against the code.
 *
 * Self-hosters are a separate data controller: they run their own deployment
 * with their own OAuth app, and this text is about the hosted service. The
 * self-host case is covered in docs/self-hosting.md.
 */

import { escapeHtml } from './booking.js'
import type { EngineConfig } from '../../ports.js'

type EngineConfigLegal = EngineConfig['legalDetails']

export interface LegalPageOptions {
  brandName: string
  supportEmail: string
  baseUrl: string
  /** Company or individual acting as data controller for the hosted service. */
  operator?: string
  /** Postal address of the operator, one line per entry. */
  address?: string[]
  /** Person legally representing the operator, e.g. "Jane Doe (Managing Director)". */
  representative?: string
  /** Commercial register entry, e.g. "District Court of Berlin (Charlottenburg), HRB 123456 B". */
  register?: string
  vatId?: string
  phone?: string
  /** Data protection authority responsible for the operator. */
  supervisoryAuthority?: string
  /** Governing law and court clause for the terms. */
  governingLaw?: string
  lastUpdated?: string
}

const LAST_UPDATED = '2026-12-17'

function shell(body: string): string {
  return `<article class="pu-card" style="max-width:44rem;margin:0 auto">
  ${body}
</article>`
}

function mailto(email: string): string {
  return `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`
}

/** Operator name, address and contact lines, shared by /privacy and /imprint. */
function operatorBlock(o: LegalPageOptions): string {
  const lines = [
    `<strong>${escapeHtml(o.operator ?? o.brandName)}</strong>`,
    ...(o.address ?? []).map(escapeHtml),
    `Email: ${mailto(o.supportEmail)}`,
    ...(o.phone ? [`Phone: ${escapeHtml(o.phone)}`] : []),
  ]
  return `<p>${lines.join('<br>')}</p>`
}

export function privacyPage(o: LegalPageOptions): string {
  const updated = o.lastUpdated ?? LAST_UPDATED
  const operator = o.operator ?? o.brandName
  const b = escapeHtml(o.brandName)
  return shell(
    `<h1>Privacy policy</h1>
<p class="pu-muted">Last updated ${escapeHtml(updated)}</p>

<p>${b} is a scheduling service. This policy describes what
${escapeHtml(operator)} collects when you use the hosted service at
${escapeHtml(o.baseUrl)}, why, and what you can do about it.</p>

<h2>Who is responsible</h2>
<p>The controller of your personal data under the EU General Data Protection
Regulation (GDPR) is:</p>
${operatorBlock(o)}

<h2>What we collect</h2>

<h3>If you are a host (you have an account)</h3>
<ul>
  <li><strong>Your email address and name</strong> — to identify your account and send you booking notifications.</li>
  <li><strong>Sign-in data</strong> — a one-time sign-in link sent to your email, stored only as a hash and valid for 15 minutes; and, if you add a passkey, its public key and identifier. Your fingerprint, face or device PIN never leaves your device and is never sent to us.</li>
  <li><strong>Your timezone and availability</strong> — to calculate which times you can be booked.</li>
  <li><strong>Your booking page content</strong> — meeting types, descriptions, questions, and any logo, photo or video you upload. These are stored with our hosting provider and shown publicly on your booking page.</li>
  <li><strong>Calendar connection tokens</strong> — encrypted at rest with AES-GCM, used only to read your busy times and write bookings you receive.</li>
  <li><strong>Apps you connect</strong> — if you create an API key or connect an AI assistant, that app can read and change your bookings and settings within the access you approve. API keys are stored only as hashes, and you can revoke access at any time under API keys.</li>
</ul>

<h3>If you are a guest (you booked a meeting)</h3>
<ul>
  <li><strong>Your name and email address</strong> — to identify the booking and send you the confirmation and calendar invitation.</li>
  <li><strong>Answers to questions the host asked</strong> — passed to the host, and included in the calendar event.</li>
  <li><strong>Your timezone</strong> — to show you times in your own timezone. Detected from your browser or your network location, and you can change it.</li>
</ul>
<p>The host you book with decides what is asked and is responsible for your
booking data; we process it on the host's behalf under our
<a href="/dpa">data processing agreement</a>. Send requests about your booking to
the host. If you write to us, we forward them.</p>

<h3>When you visit any page</h3>
<ul>
  <li><strong>Technical data</strong> — your IP address and browser details are processed by our hosting provider to deliver pages and to block abuse and attacks.</li>
  <li><strong>Booking page views</strong> — we count views of booking pages so hosts can see how their pages perform. A view records the page, the referring website, any campaign tags in the link, and whether the page was embedded. It records no IP address and sets no cookie, and it is deleted automatically after 3 months.</li>
</ul>

<p>We do not use cookies for advertising or analytics. The booking page sets no
cookies at all. A session cookie is set only when a host signs in.</p>

<h2>Google Calendar and Microsoft 365 data</h2>

<p>When you connect a calendar, we request the narrowest scopes that let the
product work:</p>

<ul>
  <li><strong>Free/busy times</strong> — we read <em>when</em> you are busy. We do not read the titles, descriptions, attendees or locations of your existing events.</li>
  <li><strong>Events</strong> — we create, update and delete only the events that ${b} itself books. We do not modify events created elsewhere.</li>
  <li><strong>Calendar list</strong> — read-only, so you can choose which calendars to check and which one to write to.</li>
</ul>

<p><strong>Free/busy data is not stored.</strong> It is fetched when a booking
page is rendered, cached for at most 60 seconds to avoid hammering the
provider, and never written to our database.</p>

<p>${b}'s use of information received from Google APIs
adheres to the
<a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>,
including the Limited Use requirements. We do not transfer this data to others
except as needed to provide the service, do not use it for advertising, and do
not allow humans to read it except with your explicit consent, for security
purposes, or where required by law.</p>

<h2>Why we are allowed to use it</h2>
<ul>
  <li><strong>To provide the service you asked for</strong> (GDPR Article 6(1)(b)) — your account, your booking page, the bookings you make or receive, calendar connections and the related emails.</li>
  <li><strong>Our legitimate interest</strong> (GDPR Article 6(1)(f)) — keeping the service secure, preventing abuse, counting booking page views for hosts, and answering support requests.</li>
  <li><strong>Legal obligations</strong> (GDPR Article 6(1)(c)) — for example keeping business records for as long as the law requires.</li>
</ul>
<p>Your name and email address are required to book a meeting or hold an
account; without them we cannot provide the service. Everything else is
optional. We make no automated decisions about you within the meaning of GDPR
Article 22.</p>

<h2>Who we share with</h2>

<p>We do not sell personal data. We share only with processors required to run
the service:</p>
<ul>
  <li><strong>Cloudflare, Inc.</strong> — hosting, database, file storage, and sending and receiving email.</li>
  <li><strong>Google LLC</strong> — the mailbox where emails to our support address are answered.</li>
</ul>
<p>Booking details are shared with the other party to the meeting — which is the
point of a booking — and written to the calendar a host has connected.</p>

<h2>Transfers outside the EU</h2>
<p>Cloudflare and Google are based in the United States, and Cloudflare serves
pages from data centres around the world. Both are certified under the
EU-U.S. Data Privacy Framework, and transfers are additionally covered by the
European Commission's Standard Contractual Clauses.</p>

<h2>How long we keep it</h2>

<ul>
  <li>Bookings are kept while your account exists, so you have a record of your meetings.</li>
  <li>Sign-in links expire after 15 minutes. A sign-in session ends after 30 days without use, and after 90 days at most.</li>
  <li>Calendar tokens are deleted immediately when you disconnect a calendar.</li>
  <li>Deleting your account cancels your upcoming bookings (each guest is emailed) and deletes
    your profile, availability, event types, calendar connections, API keys, webhooks,
    notification channels, polls, team invitations you sent or received, and the bookings you
    hosted alone. A booking you shared
    with other hosts stays with them, without you on it. A team where you are the only member
    is deleted; you are removed from your other teams.</li>
  <li>When you delete your account we ask Google to revoke ${b}'s access to
    your Google calendar. Microsoft offers no way for us to revoke a single grant, so remove
    ${b} from your Microsoft account's app permissions yourself if you
    connected Outlook.</li>
  <li>Support emails are kept as long as needed to answer them, and longer only where the law requires.</li>
</ul>

<h2>Your rights</h2>

<p>From your ${b} settings you can download your data as a
JSON file and delete your account. You can disconnect a calendar at any time
from the Calendars page, which deletes its tokens, and revoke access
independently from your
<a href="https://myaccount.google.com/permissions">Google account permissions</a>
page. If you are a guest and want your booking data removed, email us and we
will remove it.</p>

<p>Under the GDPR you have the right of access, rectification, erasure,
restriction, portability and objection. To use any of them, email
${mailto(o.supportEmail)}.</p>

<p style="border-left:3px solid currentColor;padding-left:.75rem"><strong>Your right to object:</strong>
where we rely on our legitimate interest (GDPR Article 6(1)(f)), you may object
at any time on grounds relating to your particular situation. Email
${mailto(o.supportEmail)}.</p>

<p>You also have the right to complain to a data protection authority, in
particular the one where you live or work${o.supervisoryAuthority ? `, or the one responsible for us: ${escapeHtml(o.supervisoryAuthority)}` : ''}.</p>

<h2>Security</h2>

<p>Calendar refresh tokens are encrypted with AES-GCM before storage. Session
identifiers, sign-in links and API keys are stored only as hashes. Links in
emails that let a guest reschedule or cancel are signed and expire.</p>

<h2>Children</h2>
<p>${b} is not meant for children under 16, and we do not knowingly
collect their data.</p>

<h2>Self-hosting</h2>

<p>${b} is open source. If you run your own instance, you
are the data controller for it: your data stays in your own infrastructure and
this policy does not apply to it.</p>

<h2>Changes</h2>
<p>If we change this policy, we update the date at the top. If a change
affects how we use data you already gave us, we tell account holders by email
first.</p>

<h2>Contact</h2>
<p>${mailto(o.supportEmail)}</p>`,
  )
}

/** Legal notice: who runs this deployment and how to reach them. */
export function imprintPage(o: LegalPageOptions): string {
  const rows: Array<[string, string | undefined]> = [
    ['Represented by', o.representative],
    ['Register', o.register],
    ['VAT ID', o.vatId],
  ]
  return shell(
    `<h1>Imprint</h1>
<p>${escapeHtml(o.brandName)} is operated by:</p>
${operatorBlock(o)}
${rows
  .filter((r): r is [string, string] => Boolean(r[1]))
  .map(([k, v]) => `<p><strong>${k}:</strong> ${escapeHtml(v)}</p>`)
  .join('\n')}

<h2>Consumer dispute resolution</h2>
<p>We are neither willing nor obliged to take part in dispute resolution
proceedings before a consumer arbitration board.</p>

<p class="pu-muted">See also our <a href="/privacy">privacy policy</a> and
<a href="/terms">terms of service</a>.</p>`,
  )
}

export function termsPage(o: LegalPageOptions): string {
  const updated = o.lastUpdated ?? LAST_UPDATED
  const operator = o.operator ?? o.brandName
  return shell(
    `<h1>Terms of service</h1>
<p class="pu-muted">Last updated ${escapeHtml(updated)}</p>

<p>These terms cover the hosted ${escapeHtml(o.brandName)} service at
${escapeHtml(o.baseUrl)}, operated by ${escapeHtml(operator)}${o.address?.length ? ` (${o.address.map(escapeHtml).join(', ')})` : ''}.
You accept them when you create an account.</p>

<h2>The service</h2>
<p>${escapeHtml(o.brandName)} lets you publish a booking page, and lets other
people book time with you. It connects to your calendar to know when you are
busy and to record the meetings you accept.</p>

<h2>Your account</h2>
<ul>
  <li>You are responsible for what happens under your account and for keeping your sign-in email secure.</li>
  <li>You must be old enough to form a binding contract where you live.</li>
  <li>Do not use the service to send unsolicited messages, to impersonate someone, or for anything unlawful.</li>
</ul>

<h2>Availability</h2>
<p>We aim to keep the service running and will not pretend otherwise when it
breaks, but we do not promise uninterrupted availability.</p>

<h2>Liability</h2>
<p>We are liable without limit for intent and gross negligence, for injury to
life, body or health, under the German Product Liability Act, and under any
guarantee we give. While the service is provided free of charge, we are not
liable beyond that.</p>

<h2>Your content</h2>
<p>Your bookings, availability and event descriptions remain yours. You grant us
only the permission needed to operate the service — to store that data, show it
to the people you are meeting, and send it to your calendar provider.</p>

<h2>Your guests' data</h2>
<p>Where you process your guests' personal data through the service, you are
the controller of that data and our
<a href="/dpa">data processing agreement</a> (GDPR Article 28) forms part of
these terms.</p>

<h2>Cancellation</h2>
<p>You can stop using the service and delete your account at any time. We may
suspend an account that abuses the service or puts other users at risk, and
will say why when we do.</p>

<h2>Open source</h2>
<p>The ${escapeHtml(o.brandName)} engine is released under the MIT licence and
you are free to run it yourself. These terms apply only to the hosted service —
not to your own deployment.</p>

${o.governingLaw ? `<h2>Governing law</h2>
<p>${escapeHtml(o.governingLaw)} If you are a consumer in the EU, you keep the
protection of the mandatory laws of the country where you live.</p>

` : ''}<h2>Changes</h2>
<p>If we change these terms materially, we will say so before the change takes
effect.</p>

<h2>Contact</h2>
<p><a href="mailto:${escapeHtml(o.supportEmail)}">${escapeHtml(o.supportEmail)}</a></p>`,
  )
}


/** GDPR Article 28 agreement between a host (controller) and the operator (processor). */
export function dpaPage(o: LegalPageOptions): string {
  const updated = o.lastUpdated ?? LAST_UPDATED
  const operator = escapeHtml(o.operator ?? o.brandName)
  const b = escapeHtml(o.brandName)
  return shell(
    `<h1>Data processing agreement</h1>
<p class="pu-muted">Last updated ${escapeHtml(updated)}</p>

<p>This agreement under GDPR Article 28 is between you, the account holder
(<strong>controller</strong>), and ${operator}${o.address?.length ? `, ${o.address.map(escapeHtml).join(', ')}` : ''}
(<strong>processor</strong>). It forms part of the ${b}
<a href="/terms">terms of service</a> and applies whenever we process personal
data on your behalf.</p>

<h2>1. Subject, duration and purpose</h2>
<p>We process personal data only to provide ${b} to you: publishing your booking
pages, taking and managing bookings, sending booking emails, and writing
bookings to the calendars you connect. The agreement runs as long as you have
an account.</p>

<h2>2. Data and people concerned</h2>
<ul>
  <li><strong>People:</strong> your guests, your team members, and anyone you invite.</li>
  <li><strong>Data:</strong> names, email addresses, timezones, booking times, answers to the questions you set, and any other content you or your guests enter.</li>
</ul>
<p>Do not ask guests for special categories of data (such as health data) unless
you have a lawful basis for it.</p>

<h2>3. Your instructions</h2>
<p>We process the data only on your documented instructions. Your use and
settings of the service are those instructions. If we believe an instruction
breaks data protection law, we will tell you. Where EU or member state law
requires us to process data otherwise, we tell you first unless that law
forbids it.</p>

<h2>4. Confidentiality</h2>
<p>Everyone at ${operator} with access to the data is bound to confidentiality.</p>

<h2>5. Security</h2>
<p>We take appropriate technical and organisational measures under GDPR
Article 32, including: encryption in transit (TLS) for all traffic; calendar
tokens encrypted at rest with AES-GCM; session identifiers, sign-in links and
API keys stored only as hashes; signed, expiring links for guests; access to
production systems limited to the people who run the service; and hosting on
infrastructure certified under ISO 27001 and SOC 2.</p>

<h2>6. Subprocessors</h2>
<p>You authorise these subprocessors:</p>
<ul>
  <li><strong>Cloudflare, Inc.</strong> (United States) — hosting, database, file storage, and sending and receiving email.</li>
  <li><strong>Google LLC</strong> (United States) — our support mailbox, only for data you or your guests send to us by email.</li>
</ul>
<p>We will announce a new or replaced subprocessor by email at least 30 days
before it starts. You may object on reasonable data protection grounds; if we
cannot resolve the objection, you may close your account. We impose the same
data protection obligations on every subprocessor.</p>

<h2>7. Transfers outside the EU</h2>
<p>Both subprocessors are certified under the EU-U.S. Data Privacy Framework.
Transfers are additionally covered by the European Commission's Standard
Contractual Clauses.</p>

<h2>8. Helping you</h2>
<p>We help you, as far as we reasonably can, to answer requests from the people
concerned, and with security, breach notification, data protection impact
assessments and consultations with authorities (GDPR Articles 32–36). Requests
from your guests that reach us are forwarded to you.</p>

<h2>9. Personal data breaches</h2>
<p>We notify you without undue delay, and where possible within 48 hours, after
becoming aware of a breach affecting your data, with the information you need
to meet your own obligations.</p>

<h2>10. Deletion at the end</h2>
<p>You can export your data at any time from your settings. When you delete
your account, we delete the personal data we process for you, as described in
our <a href="/privacy">privacy policy</a>, unless the law requires us to keep it.</p>

<h2>11. Audits</h2>
<p>We make available the information needed to show compliance with this
agreement and allow audits by you or an auditor you appoint, on reasonable
notice, during business hours and at your cost, at most once a year unless a
breach or an authority requires more.</p>

<h2>12. Contact</h2>
<p>${mailto(o.supportEmail)}</p>`,
  )
}

/** Reads the optional LEGAL_* operator details; blank values count as unset. */
export function legalDetailsFromEnv(env: Partial<Record<string, unknown>>): NonNullable<EngineConfigLegal> {
  const get = (k: string): string | undefined => {
    const v = env[k]
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
  }
  const address = get('LEGAL_ADDRESS')
    // A real newline (TOML "\n") or a typed backslash-n both separate lines.
    ?.split(/\n|\\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const pairs: Array<[keyof NonNullable<EngineConfigLegal>, string | undefined]> = [
    ['representative', get('LEGAL_REPRESENTATIVE')],
    ['register', get('LEGAL_REGISTER')],
    ['vatId', get('LEGAL_VAT_ID')],
    ['phone', get('LEGAL_PHONE')],
    ['supervisoryAuthority', get('LEGAL_SUPERVISORY_AUTHORITY')],
    ['governingLaw', get('LEGAL_GOVERNING_LAW')],
  ]
  const out: NonNullable<EngineConfigLegal> = {}
  if (address?.length) out.address = address
  for (const [k, v] of pairs) if (v) (out as Record<string, string>)[k] = v
  return out
}
