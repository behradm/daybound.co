/** Contract mail is image-free, including the wordmark. The entire light
 * layout is inline so it survives clients that strip media queries. */
import { escapeHtml, plain, safeUrl, sanitizeHeader, type EmailContent, type ShellInput } from './email-templates.js'

type Letter = Pick<ShellInput, 'brandName' | 'preheader' | 'heading' | 'intro' | 'notes'> & {
  rows: Array<{ label: string; value: string }>
  ctas: ShellInput['ctas']
  code?: boolean
}

const font = "Inter,-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif"
const ink = '#181815'
const paper = '#faf9f6'
const muted = '#64635e'
const line = '#e7e5de'
const table = 'role="presentation" border="0" cellpadding="0" cellspacing="0"'
const wrap = 'overflow-wrap:anywhere;word-wrap:break-word;'

// A crop of the homepage ribbon in email-safe colours. Older clients get a
// solid strip. No external images, font downloads or tracking.
const ribbon = [
  'linear-gradient(56deg,transparent 71%,#138aff 71.1%,#00d9ff 100%)',
  'linear-gradient(151deg,transparent 39%,#ffb424 39.1%,#ff6871 51%,#f309cd 69%,#f302fa 88%)',
  'linear-gradient(151deg,#ffac35,#ff0d96 22%,#6027fd 22.1%,#bf36ff 41%,#ff8cd8 54%)',
].join(',')

// The two bars and half disc of daybound/mark.svg, drawn with table cells.
// Preserve the live wordmark even with image loading off in the inbox.
function letterhead(brand: string): string {
  const bar = (width: number, height: number, radius = '0') =>
    `<td valign="middle" style="padding-right:2px"><table ${table} width="${width}"><tr>` +
    `<td class="db-fill" width="${width}" height="${height}" bgcolor="${ink}" style="font-size:0;line-height:0;border-radius:${radius}">&nbsp;</td>` +
    `</tr></table></td>`
  return `<table ${table} width="100%" style="table-layout:fixed;font-family:${font}"><tr>
    <td width="35"><table ${table} aria-hidden="true"><tr>${bar(4, 20)}${bar(4, 24)}${bar(14, 26, '0 13px 13px 0')}</tr></table></td>
    <td class="db-ink" style="color:${ink};font-size:25px;line-height:30px;letter-spacing:-1.6px;font-weight:700;${wrap}">${escapeHtml(brand.toLowerCase())}</td>
    <td align="right" class="db-muted" style="font-size:14px;color:${muted};letter-spacing:-.3px">Contract signing</td>
  </tr></table>`
}

function details(rows: Letter['rows']): string {
  if (!rows.length) return ''
  const content = rows.map(({ label, value }, i) => {
    const rule = i ? `border-top:1px solid ${line};` : ''
    return `<tr>
      <td class="db-label db-muted db-rule" width="37%" valign="top" style="${rule}padding:11px 0;font-size:14px;line-height:22px;color:${muted}">${escapeHtml(label)}</td>
      <td class="db-value db-ink db-rule" valign="top" style="${rule}padding:11px 0 11px 12px;color:${ink};font-size:15px;line-height:22px;white-space:pre-line;${wrap}">${escapeHtml(value)}</td>
    </tr>`
  }).join('')
  return `<table ${table} width="100%"><tr><td style="padding-top:22px">
    <table ${table} width="100%"><tr><td class="db-paper" bgcolor="${paper}" style="border-radius:16px;padding:5px 18px">
      <table ${table} width="100%" style="font-family:${font};table-layout:fixed;letter-spacing:-.2px">${content}</table>
    </td></tr></table>
  </td></tr></table>`
}

function action(cta: Letter['ctas'][number]): string {
  const url = safeUrl(cta.url)
  if (!url) return ''
  const href = escapeHtml(url)
  const label = escapeHtml(cta.label)
  if (!cta.primary) {
    return `<a href="${href}" class="db-ink" style="display:inline-block;padding:16px 20px 0 0;font-size:15px;line-height:22px;font-weight:600;color:${ink};text-decoration:underline">${label}</a>`
  }
  return `<table ${table}><tr><td style="padding-top:26px">
    <table ${table}><tr><td class="db-fill" bgcolor="${ink}" style="border-radius:50px;mso-padding-alt:14px 24px">
      <a class="db-button" href="${href}" style="display:inline-block;padding:14px 24px;color:#ffffff;font-family:${font};font-weight:600;font-size:16px;letter-spacing:-.4px;line-height:22px;text-decoration:none;border-radius:50px">${label}&nbsp;&nbsp;<span aria-hidden="true">↗</span></a>
    </td></tr></table>
  </td></tr></table>`
}

export function renderSigning(input: Letter, subject: string): EmailContent {
  const notes = input.notes?.map((text) =>
    `<p style="margin:0 0 6px">${escapeHtml(text)}</p>`,
  ).join('')
  const title = input.code
    ? 'font-size:44px;line-height:52px;letter-spacing:.10em;font-variant-numeric:tabular-nums;'
    : 'font-size:38px;line-height:42px;letter-spacing:-1.9px;'
  const html = `<!doctype html><html lang="en"><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <style>
      :root{color-scheme:light dark;supported-color-schemes:light dark}
      a:focus-visible{outline:3px solid #6943ed;outline-offset:4px}
      a[x-apple-data-detectors]{color:inherit!important}
      @media (max-width:520px) {
        .db-letter{padding:22px 12px!important}
        .db-body{padding:26px 22px!important}
        .db-heading{font-size:32px!important;line-height:36px!important;letter-spacing:-1.5px!important}
        .db-label,.db-value{display:block!important;width:auto!important}
        .db-label{padding:12px 0 2px!important}
        .db-value{padding:0 0 12px!important;border:0!important}
      }
      @media (prefers-color-scheme:dark) {
        .db-paper{background-color:#181815!important}
        .db-card{background-color:#242421!important}
        .db-rule{border-color:#403f3b!important}
        .db-ink{color:#faf9f6!important}
        .db-muted{color:#c0beb8!important}
        .db-fill{background-color:#faf9f6!important}
        .db-button{color:#181815!important}
      }
    </style>
  </head><body class="db-paper" bgcolor="${paper}" style="margin:0;padding:0;background-color:${paper}">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(input.preheader)}</div>
    <table ${table} width="100%" bgcolor="${paper}" class="db-paper"><tr><td align="center" class="db-letter" style="padding:36px 16px">
      <table ${table} width="600" style="width:100%;max-width:600px;table-layout:fixed">
        <tr><td style="padding:0 6px 22px">${letterhead(input.brandName)}</td></tr>
        <tr><td height="54" bgcolor="#6943ed" style="border-radius:24px 24px 0 0;background-image:${ribbon};font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td align="left" class="db-body db-card db-rule db-ink" bgcolor="#ffffff" style="border:1px solid ${line};border-top:none;border-radius:0 0 24px 24px;padding:36px 38px;color:${ink};font-family:${font};${wrap}">
          <h1 class="${input.code ? 'db-code' : 'db-heading'}" style="margin:0 0 14px;font-weight:600;${title}">${escapeHtml(input.heading)}</h1>
          <p style="margin:0;font-size:17px;line-height:26px;letter-spacing:-.3px">${escapeHtml(input.intro)}</p>
          ${details(input.rows)}
          ${input.ctas.map(action).join('')}
          ${notes ? `<div class="db-muted db-rule" style="margin-top:28px;padding-top:20px;border-top:1px solid ${line};color:${muted};font-size:13px;line-height:20px">${notes}</div>` : ''}
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`
  return { subject: sanitizeHeader(subject), html, text: plain(input) }
}
