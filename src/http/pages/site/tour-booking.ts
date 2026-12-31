import { icon, studio } from '../homepage/art.js'
import { assistant, hours, poll, team } from '../homepage/highlights.js'

const paint = `<div class="bk-paint">
  <div class="bk-pass">
    <i></i>${studio}<b>Bloom Studio</b>
    <div>Discovery call ${icon('right')}</div>
  </div>
  <div role="group" aria-label="Change the example background">
    ${['Ribbon', 'Grove', 'Solar', 'Prism', 'Tide'].map((print, i) =>
      `<input type="radio" name="print" aria-label="${print}" value="${print}"${i === 0 ? ' checked' : ''}>`).join('')}
  </div>
</div>`

const embed = `<div class="bk-embed">
  <div class="bk-window">
    <div class="bk-bar"><i></i><i></i><i></i></div>
    ${studio}<b>Bloom Studio</b>
    <label><input type="checkbox" aria-label="Preview the booking pop-up"><span>Book a call ${icon('arrow')}</span>
      <span class="bk-modal">${icon('close')}<b>Discovery call</b>Friday, 18 June
        <span><i>9:00 am</i><i>1:30 pm</i><i>3:00 pm</i></span>
      </span>
    </label>
  </div>
</div>`

const sample = (art: string, html: string) => `<div class="ft-scene st-paper-${art}">${html}</div>`

export const bookingScenes = {
  paint, embed,
  hours: sample('tide', hours()),
  team: sample('prism', team()),
  poll: sample('solar', poll()),
  assistant: sample('ribbon', assistant()),
}
