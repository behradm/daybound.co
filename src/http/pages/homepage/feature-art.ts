/** Eight small prints share the same palette as the booking page artwork. */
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
  contracts: ['#adf347', '#00d89a', '#008999', 'M10 2H56V42H92V56H10ZM63 2 92 35H63ZM10 63H92V73H10ZM10 80H58V98H10Z'],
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
