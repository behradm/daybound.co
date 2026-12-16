import { pricing } from './pricing.js'
import { google, outlook, icon, print } from './art.js'

/** Decorative illustrations. The adjacent summaries are the only controls. */
function stepPreview(): string {
  return `<div class="db-scenes" aria-hidden="true">
    <div class="db-scene db-connect">
      <div class="db-sample">
        <strong>Your calendars</strong>
        <div class="db-provider">${google}Google Calendar<span>${icon('check')}</span></div>
        <div class="db-provider">${outlook}Outlook<span>${icon('check')}</span></div>
      </div>
    </div>
    <div class="db-scene db-paint">
      <div class="db-sample">
        <strong>Accent colour</strong>
        <div class="db-palette">
          <span></span><span></span><span>${icon('check')}</span><span></span><span></span><span></span>
        </div>
        <div class="db-slots"><span>9:00 am</span><span>1:30 pm</span><span>3:00 pm</span></div>
      </div>
    </div>
    <div class="db-scene db-share">
      <div class="db-sample">
        <strong>Discovery call</strong>
        <div class="db-duration">${icon('clock')}30 min</div>
        <div class="db-link">${icon('link')}daybound.co/bloom/intro</div>
        <div class="db-copied">${icon('check')}Link copied</div>
      </div>
    </div>
  </div>`
}

const features = [
  ['tide', 'Local times', 'Guests see available times in their own time zone.'],
  ['solar', 'Time between calls', 'Leave a gap between meetings and limit how many you take each day.'],
  ['prism', 'Team bookings', 'Rotate bookings between teammates or find a time everyone can join.'],
  ['grove', 'Email reminders', 'Guests get a confirmation when they book and a reminder before you meet.'],
] as const

/** The caller passes the HTML-escaped brand name. */
export function story(brand: string, signupsOpen: boolean): string {
  return `<section class="db-story db-how" id="how" aria-labelledby="how-title">
    ${stepPreview()}
    <h2 id="how-title">How it works</h2>
    <div class="db-steps">
      <details name="db-setup" open>
        <summary><span>01</span>Connect your calendar</summary>
        <p>Choose your working hours. ${brand} checks Google Calendar or Outlook for conflicts before offering a time.</p>
      </details>
      <details name="db-setup" class="db-style-step">
        <summary><span>02</span>Make it yours</summary>
        <p>Start with one of 10 designs. Add your logo, choose a font or use your own photo or video as the background.</p>
      </details>
      <details name="db-setup" class="db-share-step">
        <summary><span>03</span>Share your page</summary>
        <p>Send your link or embed the booking page on your website. Guests pick a time and you both get a confirmation.</p>
      </details>
    </div>
  </section>

  <section class="db-story db-benefits" id="features" aria-labelledby="features-title">
    <h2 id="features-title">Behind every booking</h2>
    <div class="db-columns">
      ${features.map(([symbol, title, copy]) => `<div>
        <img width="66" height="66" src="${print(symbol)}" alt="" loading="lazy">
        <h3>${title}</h3>
        <p>${copy}</p>
      </div>`).join('\n')}
    </div>
  </section>

  ${pricing(signupsOpen)}

  <section class="db-story db-faq" id="faq" aria-labelledby="faq-title">
    <h2 id="faq-title">FAQs</h2>
    <div>
      <details>
        <summary>Do guests need an account?</summary>
        <p>No. Guests open your link, choose a time and enter their details to book.</p>
      </details>
      <details>
        <summary>Can guests see what’s on my calendar?</summary>
        <p>Guests see the times you’re available. The details of your other meetings stay private.</p>
      </details>
      <details>
        <summary>Can I offer different types of meetings?</summary>
        <p>Yes. Each meeting type has its own link, duration and questions for guests.</p>
      </details>
      <details>
        <summary>What if someone needs to change the time?</summary>
        <p>Guests can reschedule or cancel from their confirmation email. You can do the same from your dashboard.</p>
      </details>
    </div>
  </section>`
}
