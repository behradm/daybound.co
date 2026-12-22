import { pricing, prices } from './pricing.js'
import { highlights } from './highlights.js'
import { google, outlook, icon, studio } from './art.js'
import { introTop, palette } from './demos.js'

const steps = [
  ['Connect your calendar', 'Set your hours and connect Google Calendar or Outlook. Clients only see times when you’re free.'],
  ['Make it yours', 'Choose a design, add a photo or video and pick your colours. Try a few looks on the sample page.'],
  ['Share your page', 'Send one link for all your meetings, share a specific call or let people book on your website.'],
  ['Send for signature', 'Choose a template and when to send it. The guest’s name and email are filled in for you. You can also send a document without a meeting.', 'booking-automation'],
]

function automation() {
  return `<div class="automation">
    <div class="rulebox">
      ${introTop}
      <label class="details-row">Contract
        <select id="template">
          <option>Mutual NDA</option>
          <option>Project agreement</option>
          <option>Consulting agreement</option>
        </select>
      </label>
      <label class="details-row">Send
        <select id="when">
          <option value="booked">Right after booking</option>
          <option value="after" selected>When the meeting ends</option>
        </select>
      </label>
      <div class="details-row">Request ID after signing
        <button id="request" role="switch" aria-label="Request ID after signing" aria-checked="true" class="switch"></button>
      </div>
    </div>
    <p class="ruleinfo" aria-live="polite"></p>
  </div>
  <button class="button" data-demo="book">Try this setup ${icon('next')}</button>`
}

function howItWorks() {
  return `<section class="steps section-space" id="how" aria-labelledby="how-title">
    <div class="explain">
      <h2 id="how-title">How it works</h2>
      <div class="stops">
        ${steps.map(([title, copy, id], i) => `<details name="db-setup"${id ? ` id="${id}"` : ''}${i ? '' : ' open'}>
          <summary><span>0${i + 1}</span>${title}${icon('plus')}</summary><p>${copy}</p>
        </details>`).join('')}
      </div>
    </div>
    <div class="stepstage" data-index="0">
      <div class="way">
        <div class="scene-card">
          <h3>Your calendars</h3>
          <div class="calendar-line">${google}Google Calendar<span>${icon('check')}</span></div>
          <div class="calendar-line">${outlook}Outlook<span>${icon('check')}</span></div>
          <div class="hours-line">${icon('clock')} Mon – Fri <b>9 am – 5 pm</b></div>
        </div>
      </div>
      <div class="way" hidden>
        <div class="scene-card studio-card">
          <div class="identity">${studio}</div>
          <h3>Bloom Studio</h3><p>Tell us about your space.</p>
          <div class="picker" role="group" aria-label="Choose a look">${palette()}</div>
        </div>
      </div>
      <div class="way" hidden>
        <div class="scene-card">
          <h3>Discovery call</h3><p>30 minutes · Google Meet</p>
          <div class="preview-url">${icon('link')}daybound.co/bloom/intro</div>
          <button class="button" data-demo="book">Try a booking ${icon('next')}</button>
        </div>
      </div>
      <div class="way" hidden>${automation()}</div>
    </div>
  </section>`
}

const questions = [
  ['Are both apps included?', `Yes. Scheduling and Contracts cost €${prices.yearlyPerMonth} per person per month when billed yearly (€${prices.yearly} a year), or €${prices.monthly} when billed monthly. Both prices include VAT.`],
  ['Can I use my own photos and videos?', 'Yes. Start with one of 20 designs, upload a photo or video, then choose your logo, colours, font and profile layout.'],
  ['Can guests see what’s on my calendar?', 'Guests see times you’re free. The details of your other meetings stay private.'],
  ['Can I offer different types of meetings?', 'Yes. Give each meeting its own duration, questions and booking link. You can also choose which meetings send a contract.'],
  ['What if someone needs to change the time?', 'Guests can reschedule or cancel from the confirmation email. You can do the same from your dashboard.'],
  ['Can I send a contract without a booking?', 'Yes. Start with a PDF or a saved template, add your signers and send it straight away or schedule it for later.'],
  ['Does my client need an account?', 'No. Your client can book from your page and open a separate signing link from their email, on their phone or computer.'],
  ['What if my client misses the call?', 'If you choose to send after the meeting, the scheduled end time triggers the email. You can stop the contract from the booking before it goes out.'],
  ['Can I ask for a file after signing?', 'Yes. Add a file request to the contract. You can see when the client has signed and whether they’ve sent the file.'],
  ['Can I use my AI assistant?', 'Connect an assistant through MCP to check bookings, prepare a contract or see who still needs to sign.'],
]

export function story(brand: string, featuresPath: string, trialPath?: string): string {
  return `${howItWorks()}
  ${pricing(brand, trialPath)}
  ${highlights(featuresPath)}
  <section class="faq" id="faq" aria-labelledby="faq-title">
    <h2 id="faq-title">FAQs</h2>
    <div>${questions.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join('')}</div>
  </section>`
}
