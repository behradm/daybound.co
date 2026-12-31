/** Seven small prints share the same palette as the booking page artwork. */
const prints = {
  page: ['#ffcc11', '#ff526e', '#e400ad', 'M4 27Q4 6 25 6H96V31H4ZM4 37H96V62H4ZM4 68H96Q96 94 74 94H4Z'],
  availability: ['#08ddea', '#3374ff', '#4121d9', 'M50 2A48 48 0 1 0 98 50H50ZM56 1V44H99Q95 6 56 1Z'],
  website: ['#ff96f2', '#b13df9', '#5424ef', 'M1 21 51 3 99 21 51 39ZM1 43 14 38 51 52 86 38 99 43 51 63ZM1 68 14 62 51 76 86 62 99 68 51 91Z'],
  teams: ['#ffdf28', '#ff8823', '#ff3157', 'M1 50A23 47 0 1 0 47 50A23 47 0 1 0 1 50M53 50A23 47 0 1 0 99 50A23 47 0 1 0 53 50'],
  bookings: ['#adf347', '#00d89a', '#008999', 'M4 94V51Q4 31 30 31V94ZM37 94V26Q37 4 63 4V94ZM70 94V64Q70 46 96 46V94Z'],
  ai: ['#ffce17', '#ff288b', '#7127f8', Array.from({ length: 32 }, (_, i) => {
    const r = i % 2 ? 22 : 50
    return `${i ? 'L' : 'M'}${(50 + Math.sin(i * Math.PI / 16) * r).toFixed(2)} ${(50 + Math.cos(i * Math.PI / 16) * r).toFixed(2)}`
  }).join('') + 'Z'],
  account: ['#00dee8', '#376bff', '#ab22fb', 'M2 96V51a48 48 0 0 1 96 0v45H73V51a23 23 0 0 0-46 0v45ZM34 96V51a16 16 0 0 1 32 0v45Z'],
} as const

export type Print = keyof typeof prints

export function featurePrint(id: Print, scope: string) {
  const [a, b, c, path] = prints[id]
  const fill = `print-${scope}-${id}`
  return `<svg class="ft-print" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <defs><linearGradient id="${fill}" x1="0" x2=".92" y1=".9" y2=".1">
      <stop stop-color="${a}"/><stop offset=".48" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>
    </linearGradient></defs>
    <path d="${path}" fill="url(#${fill})"/></svg>`
}

// Tiny paper illustrations for the first example in each directory chapter.
// No personal information or external assets. The adjacent copy describes each one.
const sheet = '<rect x="49" y="12" width="62" height="76" rx="6" fill="white"/><path d="M60 28h23" stroke="#18181a" stroke-width="5"/><path d="M60 40h40M60 49h32M60 58h38" stroke="#deddda" stroke-width="4"/>'
const note = '<rect x="26" y="17" width="108" height="66" rx="10" fill="white"/><path d="M43 32h40" stroke="#18181a" stroke-width="5"/><path d="M43 46h72M43 56h54M43 66h65" stroke="#deddda" stroke-width="4"/>'
const ink = '<path d="M48 61C107 9 29 82 57 65S98 31 79 53 73 60 87 56 93 66 112 56M75 71l39-5" fill="none" stroke="#5925f1" stroke-width="3"/>'
const calendar = '<rect x="44" y="16" width="72" height="70" rx="9" fill="white"/><path d="M60 12v13m40-13v13" stroke="#171617" stroke-width="6"/><path d="M57 40h46M57 54h46M57 68h46" stroke="#d7d6d3" stroke-width="7" stroke-dasharray="0 15"/><circle cx="87" cy="54" r="7" fill="#6c3ef6"/>'
const invite = '<rect x="34" y="21" width="92" height="60" rx="8" fill="#fff"/><path d="M35 25l45 33 45-33M35 77l33-27m57 27L92 50" stroke="#e5e3e1" fill="none" stroke-width="3"/>'
const tick = '<circle cx="116" cy="70" r="17" fill="#181817"/><path d="M108 70l6 6 10-12" fill="none" stroke="white" stroke-width="3"/>'
const chat = '<path fill="#141412" d="M61 18h66q8 0 8 8v22H61q-8 0-8-8V26q0-8 8-8Z"/><path fill="white" d="M25 62q0-8 8-8h66q8 0 8 8v14q0 8-8 8H25Z"/><path d="M68 33h51" stroke="white" stroke-width="4"/><path d="M40 69h51" stroke="#6741d7" stroke-dasharray="0 10" stroke-width="6"/>'
const lock = '<path d="M66 51V37a14 14 0 0 1 28 0v14" fill="none" stroke="white" stroke-width="6"/><rect x="56" y="43" width="48" height="35" rx="7" fill="white"/><path d="M80 57v7" stroke="#181817" stroke-width="6"/>'
const audio = Array.from([8,14,24,16,6,14,8,18,28,12,22,10,6,16,10], (h, i) => `M${24 + 8*i} ${50-h}v${2*h}`).join('')
const wave = `<path d="${audio}" stroke="white" stroke-width="5"/>`
const pages = `<g transform="rotate(-13 80 50) translate(-12,0)">${sheet}</g><g transform="rotate(8 80 50) translate(12,0)">${sheet}</g>`
const samples: Record<string, string> = {
  'meeting-types': '<rect x="20" y="15" width="120" height="32" rx="8" fill="white"/><rect x="20" y="53" width="120" height="32" rx="8" fill="white"/><circle cx="37" cy="31" r="8" fill="#7143ee"/><circle cx="37" cy="69" r="8" fill="#ffb331"/><path d="M55 31h37m-37 38h45" stroke="#242322" stroke-width="4"/><path d="M121 27l4 4-4 4m0 30 4 4-4 4" stroke="#262524" stroke-width="2" fill="none"/>',
  'calendar-sync': calendar + tick,
  'inline-embed': '<rect x="17" y="11" width="126" height="78" rx="8" fill="#eeecf5"/><path d="M27 21h18" stroke="#a9a7b3" stroke-width="4" stroke-dasharray="0 7"/><g transform="translate(22,18) scale(.73)">' + calendar + '</g>',
  'team-invites': invite + '<circle cx="116" cy="70" r="17" fill="#181817"/><path d="M108 70h16m-8-8v16" stroke="white" stroke-width="3"/>',
  emails: invite + tick,
  mcp: chat,
  'sign-in': lock,
  'contract-pdfs': pages,
  signing: invite + ink,
  'signature-options': '<rect x="21" y="19" width="118" height="62" rx="8" fill="white"/>' + ink,
  'contract-reminders': calendar + '<circle cx="112" cy="66" r="21" fill="#181817"/><path d="M112 54v12l8 5" stroke="white" stroke-width="3" fill="none"/>',
  'signing-certificate': sheet + tick,
  'contract-mcp': chat,
  'no-bot': wave,
  'in-person': wave,
  'live-text': note + '<path d="M111 62v9" stroke="#5721f9" stroke-width="3"/>',
  'your-notes': note + '<path d="M114 72l18-31" stroke="#141412" stroke-width="8"/>',
  ask: chat,
  'copy-notes': pages,
  'on-your-mac': lock,
}

export function featureSample(id: string) {
  const shape = samples[id]
  return shape ? `<svg class="ft-example" viewBox="0 0 160 100" aria-hidden="true" focusable="false" stroke-linecap="round"><g>${shape}</g></svg>` : ''
}
