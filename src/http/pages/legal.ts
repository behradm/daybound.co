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
import { TRIAL_DAYS } from '../../core/domain/billing.js'
import { BUTTONS, CANCEL_PATH, REQUEST_TTL_DAYS, WITHDRAW_PATH } from '../../core/domain/contracts.js'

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
const PRIVACY_UPDATED = '2027-01-01'
const DPA_UPDATED = '2026-12-28'

/** The legal page options from the deployment's config: /terms, /privacy and the order confirmation email use the same. */
export function legalOptionsFrom(
  config: Pick<EngineConfig, 'brandName' | 'supportEmail' | 'baseUrl' | 'legalOperator' | 'legalDetails'>,
): LegalPageOptions {
  return {
    brandName: config.brandName,
    supportEmail: config.supportEmail,
    baseUrl: config.baseUrl,
    ...(config.legalOperator ? { operator: config.legalOperator } : {}),
    ...config.legalDetails,
  }
}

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
  const updated = o.lastUpdated ?? PRIVACY_UPDATED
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
  <li><strong>Your plan, if you pay for one</strong> — you enter your card and billing address on a payment page run by Stripe, not on ${b}. We never see or store your card number. ${b} itself stores only your Stripe customer and subscription ids, your plan's status (for example trial, active or cancelled), monthly or yearly billing, the number of people on the plan, and when the trial or the current period ends. To open the payment page we send Stripe your email address and your ${b} account id.</li>
  <li><strong>How you found us</strong> — when you create an account, we keep the first public page of your visit and where that visit came from (a referring website or a campaign tag) with the account, until the account is deleted.</li>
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
  <li><strong>Technical data</strong> — your IP address and browser details are processed by our hosting provider to deliver pages and to block abuse and attacks. Its request logs, which we use to find and fix faults, can hold the address of the page, your IP address and your browser's user agent for up to 7 days.</li>
  <li><strong>Booking page views</strong> — we count views of booking pages so hosts can see how their pages perform. A view records the page, the referring website, any campaign tags in the link, and whether the page was embedded. It records no IP address and sets no cookie, and it is deleted automatically after 3 months.</li>
  <li><strong>Visits to our public pages</strong> — we count visits to our public pages (the homepage and the product, pricing, guide, documentation and legal pages), and the pages viewed, to see which pages and sources bring new customers. A visit records the page, the referring website or the campaign tag in the link, the country our hosting provider works out from your IP address, and whether the device is a phone or a computer. A page view records the page, the country and the kind of device. Neither records an IP address or your browser's user agent, neither sets a cookie or uses your browser's storage, and both are deleted automatically after 3 months. While you browse these pages, the first page of your visit and its source travel in the link you click, not in a cookie or in your browser's storage. If you ask for a sign-in link, we keep them with that link. If you don't use it, we remove them shortly after the link expires.</li>
  <li><strong>Unique visitors</strong> — to count a visitor to our public pages once per day without a cookie, we compute a code from your IP address, your browser's user agent and a random value that is different every day. The code is a one-way hash. We use it only to check whether the same code was already seen that day, and we keep it in a list that holds nothing else: no page, no account and no email address. We do not store the IP address or the user agent with the code, or anywhere else in these counts; they appear only in the request logs described under Technical data. The random value expires when its day (UTC) ends. The day's codes are deleted by the next run of a job that runs every 5 minutes. After that the codes can no longer be worked out or linked to anyone. Deleted codes can stay in our database's recovery history for up to 30 days; the random value is never kept there.</li>
</ul>

<p>We do not use cookies for advertising or analytics. The booking page sets no
cookies at all. A session cookie is set only when a host signs in.</p>

<h2>Google Calendar and Microsoft 365 data</h2>

<p>When you connect a calendar, we request the narrowest scopes that let the
product work:</p>

<ul>
  <li><strong>Free/busy times</strong> — we read <em>when</em> you are busy. We do not read the titles, descriptions, attendees or locations of your existing events.</li>
  <li><strong>Events</strong> — we create, update and delete only the events that ${b} itself books. We do not modify events created elsewhere.</li>
  <li><strong>Calendar list</strong> — read-only, so you can choose which calendars to check and which one to write to. If you follow a Google public-holiday calendar, we use its identifier to find your country, so public holidays can close your booking page. We store that country and the holiday calendar's name with your account. You can pick another country or switch this off on the Calendars page.</li>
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

<h3>How we protect your calendar data</h3>
<ul>
  <li><strong>Encrypted on the way</strong> — all traffic between your browser, ${b}, Google and Microsoft uses HTTPS (TLS).</li>
  <li><strong>Encrypted in storage</strong> — the tokens that give us access to your calendar are encrypted with AES-256-GCM before they are saved, and each one is locked to your account and that one connection. The keys are kept separately from the database. Our hosting provider also encrypts the whole database and the cache at rest.</li>
  <li><strong>Limited access</strong> — only the people who run the service can reach our production systems, and they are bound to confidentiality.</li>
  <li><strong>As little data as possible</strong> — we ask Google only for busy times, not event details, and keep them for at most 60 seconds.</li>
  <li><strong>Deleted when you leave</strong> — disconnecting a calendar deletes its tokens immediately, and so does deleting your account.</li>
</ul>

<h3>Artificial intelligence</h3>
<p>${b} has no artificial intelligence or machine learning features. We do not
use Google or Microsoft calendar data, in raw, aggregated, anonymised or derived
form, to create, train or improve AI or machine learning models, and we do not
let our service providers do so. We never send your busy times, your list of
calendars or your calendar tokens to an AI provider.</p>
<p>One of our service providers uses AI for security: Resend, which sends our
emails, has a sample of outgoing emails checked for spam and phishing by its
subprocessor TypeSafe. Such an email can be a booking confirmation, with the
meeting time and its video link. <a href="https://resend.com/security">Resend
states</a> that TypeSafe does not store the content and that it is not used to
train models.</p>
<p>You can choose to connect an AI assistant you already use, such as Claude or
ChatGPT, to your ${b} account. This is off unless you set it up and approve the
access. The assistant can then see your ${b} bookings and settings, and the times
that are still free to book, which take your busy times into account. It never
receives your calendar tokens, your list of calendars, or your other calendar
events. What the assistant's provider does with what it receives is governed by
your agreement with that provider, so check its settings on training. You can
disconnect it at any time under API keys.</p>

<h2>Why we are allowed to use it</h2>
<ul>
  <li><strong>To provide the service you asked for</strong> (GDPR Article 6(1)(b)) — your account, your booking page, the bookings you make or receive, calendar connections and the related emails, and, if you pay for a plan, taking payment, the trial reminder email and the plan's status.</li>
  <li><strong>Our legitimate interest</strong> (GDPR Article 6(1)(f)) — keeping the service secure, preventing abuse, counting booking page views for hosts, counting visits to, page views of and unique visitors of our public pages, and learning which pages and sources bring new accounts, and answering support requests.</li>
  <li><strong>Legal obligations</strong> (GDPR Article 6(1)(c)) — for example issuing invoices and keeping invoices, payment and other business records for as long as German commercial and tax law requires.</li>
</ul>
<p>Your name and email address are required to book a meeting or hold an
account; without them we cannot provide the service. To start a paid plan, a
card and billing address are also required. Everything else is optional. We make no automated decisions about you within the meaning of GDPR
Article 22.</p>

<h2>Who we share with</h2>

<p>We do not sell personal data. We share only with the service providers
required to run the service:</p>
<ul>
  <li><strong>Cloudflare, Inc.</strong> — hosting, database, file storage, and receiving email.</li>
  <li><strong>Plus Five Five, Inc. (Resend)</strong> — sending our emails, such as sign-in links, booking confirmations and reminders. It receives the recipient's email address and the content of the email.</li>
  <li><strong>Google LLC</strong> — the mailbox where emails to our support address are answered.</li>
  <li><strong>Stripe Payments Europe, Ltd.</strong> (Ireland) — payments, for account holders who pay for a plan: your name, email address, billing address, card details and payment history, and the device and network data Stripe uses to prevent fraud. Stripe also sends the invoices. Stripe processes this data for us, and for its own legal duties (such as fraud prevention and financial regulation) as a controller in its own right, under <a href="https://stripe.com/privacy">Stripe's privacy policy</a>. Stripe receives no data about your guests.</li>
</ul>
<p>Booking details are shared with the other party to the meeting — which is the
point of a booking — and written to the calendar a host has connected.</p>

<h2>Transfers outside the EU</h2>
<p>Cloudflare, Resend and Google are based in the United States, and Cloudflare
serves pages from data centres around the world. All three are certified under the
EU-U.S. Data Privacy Framework, and transfers are additionally covered by the
European Commission's Standard Contractual Clauses. Stripe may transfer
payment data to the United States and other countries; those transfers are
covered by the safeguards described in Stripe's privacy policy.</p>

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
  <li>Deleting your account also ends a paid plan straight away. Your Stripe ids and your plan's status stay with us after you delete your account, because we need them to stop the plan and to match it to invoices.</li>
  <li>Invoices and payment records are kept for as long as German commercial and tax law requires (Section 147 of the Fiscal Code and Section 257 of the Commercial Code: currently 8 years for invoices and up to 10 years for accounting records).</li>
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

<p>All traffic uses HTTPS (TLS). Calendar tokens are encrypted with AES-256-GCM
before storage, and the database is also encrypted at rest. Session identifiers, sign-in links and API keys are stored only as hashes. Links in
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

/**
 * The consumer withdrawal part of the terms: who may withdraw, the
 * statutory instructions, the plain-words note and the model form. One
 * function, because the order confirmation email (§ 312f BGB) must carry
 * exactly this text, not a link to it.
 */
export function withdrawalSection(o: LegalPageOptions): string {
  const op = escapeHtml(o.operator ?? o.brandName)
  const base = o.baseUrl.replace(/\/$/, '')
  return `<p>If you are a consumer &mdash; you order mainly for purposes outside your
trade, business or profession &mdash; you have the following right of
withdrawal. Businesses have no right of withdrawal.</p>

<h3>Withdrawal instructions</h3>
<p><strong>Right of withdrawal.</strong> You have the right to withdraw from
this contract within 14 days without giving any reason. The withdrawal period
will expire after 14 days from the day of the conclusion of the contract.</p>
<p>To exercise the right of withdrawal, you must inform us:</p>
${operatorBlock(o)}
<p>of your decision to withdraw from this contract by an unequivocal statement
(for example, an email). You may use the model withdrawal form below, but it is
not obligatory. You can also withdraw online, without signing in, at
<a href="${escapeHtml(base)}${WITHDRAW_PATH}">${escapeHtml(base)}${WITHDRAW_PATH}</a>
(&ldquo;${BUTTONS.withdrawLink.en}&rdquo;): enter the email address of your account, open the link we send to that inbox (it works once, for ${REQUEST_TTL_DAYS} days), and press &ldquo;${BUTTONS.withdrawConfirm.en}&rdquo;; we confirm receipt by email straight away. If you ask online within the withdrawal period, we treat your withdrawal as in time even if you confirm it after the period ends. To meet the withdrawal deadline, it is sufficient for you to
send your communication concerning your exercise of the right of withdrawal
before the withdrawal period has expired.</p>
<p><strong>Effects of withdrawal.</strong> If you withdraw from this contract,
we shall reimburse to you all payments received from you without undue delay
and in any event not later than 14 days from the day on which we are informed
about your decision to withdraw from this contract. We will carry out such
reimbursement using the same means of payment as you used for the initial
transaction, unless you have expressly agreed otherwise; in any event, you will
not incur any fees as a result of such reimbursement.</p>
<p>If you requested to begin the performance of services during the withdrawal
period, you shall pay us an amount which is in proportion to what has been
provided until you have communicated us your withdrawal from this contract, in
comparison with the full coverage of the contract.</p>
<p class="pu-muted">End of withdrawal instructions.</p>

<p><strong>In plain words:</strong> if your plan starts with the free trial,
the 14 days to withdraw run alongside the 14-day trial. You have paid nothing
during the trial, so withdrawing then costs nothing &mdash; and cancelling
during the trial also means you are never charged. If you withdraw in time, we
end your plan straight away and refund everything you have paid for it, in
full.</p>

<h3>Model withdrawal form</h3>
<p class="pu-muted">(Complete and return this form only if you wish to withdraw from the contract.)</p>
<ul style="list-style:none;padding-left:0">
  <li>&mdash; To ${op}${o.address?.length ? `, ${o.address.map(escapeHtml).join(', ')}` : ''}, email: ${escapeHtml(o.supportEmail)}:</li>
  <li>&mdash; I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract of sale of the following goods (*)/for the provision of the following service (*),</li>
  <li>&mdash; Ordered on (*)/received on (*),</li>
  <li>&mdash; Name of consumer(s),</li>
  <li>&mdash; Address of consumer(s),</li>
  <li>&mdash; Signature of consumer(s) (only if this form is notified on paper),</li>
  <li>&mdash; Date</li>
</ul>
<p class="pu-muted">(*) Delete as appropriate.</p>
`
}

export function termsPage(o: LegalPageOptions): string {
  const updated = o.lastUpdated ?? LAST_UPDATED
  const operator = o.operator ?? o.brandName
  const b = escapeHtml(o.brandName)
  const op = escapeHtml(operator)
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

<h2>Plans and prices</h2>
<p>Using ${b} needs a paid plan. A plan is a contract between you and
${op}. The price is per person:</p>
<ul>
  <li><strong>Monthly:</strong> €4 per person a month, billed every month.</li>
  <li><strong>Yearly:</strong> €36 per person a year, billed every year (€3 a month).</li>
</ul>
<p>All prices include VAT, whether you are a consumer or a business.</p>
<p>You pay for yourself and for every person in the teams you manage (as owner
or admin). Those people are covered by your plan and need no plan of their own.
The number of people on your plan follows your teams automatically. If you add
a person part-way through a billing period, you pay for that person, pro rata,
for the rest of the period; the amount is added to your next invoice. If you
remove a person, the unused part is credited against your next invoice.</p>

<h2>Free trial</h2>
<ul>
  <li>Your first plan starts with a ${TRIAL_DAYS}-day free trial. Each account gets one free trial; if you had a plan before, you pay from the start.</li>
  <li>We ask for a card when you start the trial.</li>
  <li>We email you 3 days before the trial ends.</li>
  <li>When the trial ends, your card is charged automatically for the plan you chose, unless you cancel before the trial ends. If you cancel during the trial, you pay nothing.</li>
</ul>

<h2>How you order</h2>
<ol>
  <li>In ${b}, choose monthly or yearly billing and the number of people under Settings &rarr; Billing.</li>
  <li>You are taken to our payment page on ${escapeHtml(o.baseUrl)}. There you enter your card and billing address in fields provided by our payment provider, Stripe.</li>
  <li>Right above the final button you see a summary: the plan, the number of people, the price including VAT per month or year, the free trial and the day of the first charge, the automatic renewal and how to cancel. You must tick the box to accept these terms and to confirm you have read our privacy policy.</li>
  <li>Until you press the final button you can correct your entries, or go back (&ldquo;Change plan or people&rdquo;) without ordering.</li>
  <li>The final button reads &ldquo;${BUTTONS.order.en}&rdquo; (&ldquo;${BUTTONS.order.de}&rdquo;). The contract is made when you press it and Stripe accepts your order.</li>
</ol>
<p>Straight after your order we email you a confirmation with your order,
these terms in full and the withdrawal instructions with the model withdrawal
form. The contract language is English. We store the version of the terms you
accepted with your order; the current terms are always at
${escapeHtml(o.baseUrl)}/terms, where you can save or print them.</p>

<h2>Payment and invoices</h2>
<p>Payments are handled by Stripe. You pay by card, in advance for each billing
period. Stripe sends your invoices by email, and you can see past invoices
under Settings &rarr; Billing &rarr; Manage billing. We never see or store your
full card number.</p>

<h2>Renewal and cancelling</h2>
<ul>
  <li>Your plan renews automatically at the end of each billing period, for another month or year, until you cancel.</li>
  <li>You can cancel at any time, without signing in, with the link &ldquo;${BUTTONS.cancelLink.en}&rdquo; (&ldquo;${BUTTONS.cancelLink.de}&rdquo;) at the bottom of every page, which leads to <a href="${escapeHtml(o.baseUrl.replace(/\/$/, ''))}${CANCEL_PATH}">${escapeHtml(o.baseUrl.replace(/\/$/, ''))}${CANCEL_PATH}</a>. Enter the email address of your account; we send a link to that inbox (it works once, for ${REQUEST_TTL_DAYS} days). The link opens a page where you say which contract you are cancelling and when, and press &ldquo;${BUTTONS.cancelConfirm.en}&rdquo; (&ldquo;${BUTTONS.cancelConfirm.de}&rdquo;) — or choose &ldquo;Keep my plan&rdquo;, and nothing changes. Nothing changes before you press that button. We then confirm your cancellation by email straight away, with the date and time we received it and the day your contract ends. When you are signed in, &ldquo;Cancel plan&rdquo; under Settings &rarr; Billing sends the same link to your account&rsquo;s address. You can also cancel by emailing ${mailto(o.supportEmail)}. &ldquo;Manage billing&rdquo; (Stripe) is only for your card and your invoices; you cannot cancel there.</li>
  <li>If you change your mind before your plan ends, you can keep it: sign in and choose &ldquo;Keep my plan&rdquo; under Settings &rarr; Billing.</li>
  <li>Cancelling takes effect at the end of the period you have paid for. Until then everything keeps working.</li>
  <li>We do not refund the current period, unless the law requires it (for example, if you withdraw as a consumer, see below).</li>
  <li>If you are a consumer and your yearly plan has already renewed at least once, you may also end it at any time with one month&rsquo;s notice; we then refund the part of the year you have paid for but not used. Your plan then ends one month after you cancel (or on a later day you choose), and we confirm the date and the amount we refund by email.</li>
  <li>Your right to end the contract for good cause stays unaffected.</li>
</ul>

<h2>If a payment fails</h2>
<p>If a payment does not go through, everything keeps working while Stripe
tries again, and we ask you to update your card. If the payment still fails in
the end, your plan ends. Your booking pages and polls then stop taking
bookings, and the API and connected AI assistants (MCP) stop working, for you
and for the people your plan covers, until you start a plan again. This does
not delete your data: you can still sign in, start a new plan, download your
data or delete your account.</p>

<h2>Price changes</h2>
<p>We may change our prices. We will email you at least 30 days before a new
price applies to you. A new price never applies to a period you have already
paid for; it starts with your next billing period after the notice period. If
you do not want to pay the new price, you can cancel before it applies, and you
will not pay it.</p>

<h2>Right of withdrawal for consumers</h2>
${withdrawalSection(o)}

<h2>Availability</h2>
<p>We aim to keep the service running and will not pretend otherwise when it
breaks, but we do not promise uninterrupted availability.</p>

<h2>Liability</h2>
<ul>
  <li>We are liable without limit for intent and gross negligence, for injury to life, body or health, under the German Product Liability Act, and under any guarantee we give.</li>
  <li>For slight negligence we are liable only if we breach an essential obligation &mdash; one that must be met for the contract to be carried out at all, and that you may regularly rely on. Our liability is then limited to the damage that is typical for this kind of contract and could be foreseen when it was made.</li>
  <li>Otherwise we are not liable for slight negligence.</li>
  <li>These limits also apply to the personal liability of our staff, representatives and agents.</li>
</ul>

<h2>Your content</h2>
<p>Your bookings, availability and event descriptions remain yours. You grant us
only the permission needed to operate the service — to store that data, show it
to the people you are meeting, and send it to your calendar provider.</p>

<h2>Your guests' data</h2>
<p>Where you process your guests' personal data through the service, you are
the controller of that data and our
<a href="/dpa">data processing agreement</a> (GDPR Article 28) forms part of
these terms.</p>

<h2>Deleting your account</h2>
<p>You can stop using the service and delete your account at any time.
Deleting your account also ends your plan straight away; we do not refund the
rest of the period you have paid for, unless the law requires it. We may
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
  const updated = o.lastUpdated ?? DPA_UPDATED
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
  <li><strong>Cloudflare, Inc.</strong> (United States) — hosting, database, file storage, and receiving email.</li>
  <li><strong>Plus Five Five, Inc. (Resend)</strong> (United States) — sending booking and account emails.</li>
  <li><strong>Google LLC</strong> (United States) — our support mailbox, only for data you or your guests send to us by email.</li>
</ul>
<p>We will announce a new or replaced subprocessor by email at least 30 days
before it starts. You may object on reasonable data protection grounds; if we
cannot resolve the objection, you may close your account. We impose the same
data protection obligations on every subprocessor.</p>

<h2>7. Transfers outside the EU</h2>
<p>All subprocessors are certified under the EU-U.S. Data Privacy Framework.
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
