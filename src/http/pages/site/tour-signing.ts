import { icon } from '../homepage/art.js'
import { audit, flourish, lines, nda } from './showcase.js'

// The field label and the toolbar target the same radio. Nothing is submitted.
const pen = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 16 4q2-2 4 0t0 4L7 21l-5 1ZM14 6l4 4M13 21h8"/></svg>`

const fields = [
  ['signature', 'Signature', pen],
  ['initials', 'Initials', '<i aria-hidden="true">Aa</i>'],
  ['date', 'Date signed', icon('calendar')],
]

const prepare = `<div class="sc-demo sg-prepare" role="group" aria-label="Select a field on the sample agreement">
  <div class="sg-tools sc-options">
    ${fields.map(([key, title, symbol], i) => `<label>
      <input type="radio" name="sg-field" id="sg-field-${key}"${i === 0 ? ' checked' : ''}>
      <span>${symbol}${title}</span>
    </label>`).join('')}
  </div>
  <div class="sc-card sg-pdf">
    <strong>Client agreement</strong>
    ${lines}${lines}${lines}
    ${fields.map(([key, title]) => `<label class="sg-field sg-${key}" for="sg-field-${key}" aria-hidden="true">
      ${title}<i></i><i></i>
    </label>`).join('')}
  </div>
</div>`

const phone = `<div class="sc-demo sg-phone" role="group" aria-label="Signing preview. No document will be signed.">
  <div class="sg-handset">
    <div class="sg-screen">
      <div class="sg-phone-title">Client agreement</div>
      <div class="sg-document">${lines}${lines}${lines}</div>
      <label class="sg-press">
        <input type="checkbox" aria-label="Show a sample signature">
        <span class="sg-paper-strip">
          <b>Your signature</b>
          <span class="sg-autograph" aria-hidden="true">${flourish}${pen}</span>
        </span>
        <span class="sg-act" aria-live="polite">
          <span>Sign</span><span>${icon('check')}Signed</span>
        </span>
      </label>
    </div>
  </div>
</div>`

// Two moments in the same example as the audit trail article.
const status = `<div class="sc-demo sg-status" role="group" aria-label="Sample contract progress">
  <div class="sc-card sg-record">
    <div class="sg-head">
      <div><small>4 May · UTC</small><strong>Client agreement</strong></div>
      <div class="sc-page" aria-hidden="true">${lines}${flourish}</div>
    </div>
    <div class="sc-options sc-modes" role="group" aria-label="View a stage of signing">
      <label><input type="radio" name="sg-status" checked><span>Waiting</span></label>
      <label><input type="radio" name="sg-status"><span>Signed</span></label>
    </div>
    <div class="sg-track" aria-live="polite">
      <div class="sg-recipient">
        <span>${icon('check')}</span>
        <div><b>Booking guest</b><small>Signed · 13:49</small></div>
        ${flourish}
      </div>
      <div class="sg-recipient">
        <span class="sc-first">${icon('clock')}</span><span class="sc-second">${icon('check')}</span>
        <div><b>You</b><small class="sc-first">Your turn</small><small class="sc-second">Signed · 14:05</small></div>
        <span class="sg-wait sc-first">Waiting</span>
        <div class="sg-mark sc-second">${flourish}</div>
      </div>
    </div>
  </div>
</div>`

export const signingScenes = {
  prepare,
  timing: nda(),
  phone,
  status,
  certificate: audit(true),
}
