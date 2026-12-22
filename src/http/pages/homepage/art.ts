/** Original homepage artwork. These five samples are local preview choices only. */
export const art = ['ribbon', 'tide', 'solar', 'prism', 'grove'] as const
export const print = (name: typeof art[number]) => `/daybound/${name}.svg`

const paths = {
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2',
  arrow: 'M5 19 19 5M5 5h14v14',
  down: 'M12 3v17m-7-7 7 7 7-7',
  left: 'm14.5 6-6 6 6 6',
  right: 'm9.5 6 6 6-6 6',
  check: 'm4 12 5 5L20 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6.8V12l3.2 2',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-5.8 5-5.8 15 0 20 5.8-5 5.8-15 0-20Z',
  link: 'M10 13.5a4 4 0 0 0 6 0l4-4a4.25 4.25 0 0 0-6-6l-2.2 2.2M14 10.5a4 4 0 0 0-6 0l-4 4a4.25 4.25 0 0 0 6 6l2.2-2.2',
  menu: 'M3 8h18M3 16h18',
  next: 'M3 12H21M14 5L21 12L14 19',
  pen: 'M3 21l5-1L21 7a2.8 2.8 0 0 0-4-4L4 16l-1 5ZM14 6l4 4M13 21h8',
  plus: 'M4 12H20M12 4V20',
  repeat: 'M3 10A9 9 0 1 1 4 17M3 4V10H9',
  upload: 'M4 15V20H20V15M12 15V3M6 9L12 3 18 9',
  file: 'M14 2H5V22H19V7ZM14 2V7H19M8 12H16M8 16H13',
  close: 'M5 5l14 14M5 19 19 5',
}

export function icon(name: keyof typeof paths, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}

export const sun = `<svg class="sun" viewBox="0 0 100 100" aria-hidden="true">
  <defs><linearGradient id="daylight" x1="0" x2=".95" y1=".84" y2=".16">
    <stop stop-color="#ffcd12"/><stop offset=".26" stop-color="#ff7440"/><stop offset=".57" stop-color="#fa0ba1"/>
    <stop offset=".78" stop-color="#a533ff"/><stop offset="1" stop-color="#2988ff"/>
  </linearGradient></defs>
  <g stroke="url(#daylight)" stroke-width="10"><path d="${Array.from({ length: 8 }, (_, i) => {
    const x = Math.cos(i * Math.PI / 8) * 49
    const y = Math.sin(i * Math.PI / 8) * 49
    return `M${(50 - x).toFixed(2)} ${(50 - y).toFixed(2)}L${(50 + x).toFixed(2)} ${(50 + y).toFixed(2)}`
  }).join('')}"/></g></svg>`

export const studio = `<svg class="studio" viewBox="0 0 60 60" aria-hidden="true">
  <circle cx="30" cy="30" r="30" fill="var(--petal)"/>
  <g fill="currentColor">${Array.from({length: 10}, (_, i) => `<ellipse cx="30" cy="20.5" rx="4.3" ry="10.5" transform="rotate(${i * 36} 30 30)"/>`).join('')}</g>
</svg>`

export const meet = `<svg viewBox="0 0 32 26" width="18" height="15" aria-hidden="true">
  <path fill="#00832d" d="M17 10h7l7-6v18l-7-6h-7z"/>
  <path fill="#00ac47" d="M24 10v6l7 6V4ZM6 19h11v-6l7 4v5a3 3 0 0 1-3 3H6Z"/>
  <path fill="#ffba00" d="M6 1h15a3 3 0 0 1 3 3v5l-7 4V7H6Z"/>
  <path fill="#ea4335" d="M0 7 6 1v6Z"/><path fill="#2684fc" d="M0 7h6v12H0Z"/>
  <path fill="#0066da" d="M0 19h6v6H3a3 3 0 0 1-3-3Z"/></svg>`

export const google = `<svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
  <path fill="#fff" d="M6 6h20v20H6z"/>
  <path fill="#4285f4" d="M1 7V4a3 3 0 0 1 3-3h21v6H7v18H1Z"/>
  <path fill="#1967d2" d="M25 1h3a3 3 0 0 1 3 3v3h-6z"/>
  <path fill="#fbbc04" d="M25 7h6v18h-6z"/><path fill="#ea4335" d="M25 25h6l-6 6z"/>
  <path fill="#34a853" d="M7 25h18v6H7z"/><path fill="#188038" d="M1 25h6v6H4a3 3 0 0 1-3-3Z"/>
  <path stroke="#3074e8" stroke-width="2" fill="none" d="M10 13q.5-2 2.5-2t2.5 2.5q0 2.5-3 2.5 3 0 3 2.5T12.5 21q-2.5 0-3-2.5M17.5 13.4 21 11v11"/></svg>`

export const outlook = `<svg viewBox="0 0 32 32" width="23" height="23" aria-hidden="true">
  <rect x="10" y="2" width="19" height="25" rx="2" fill="#0850a4"/>
  <path fill="#26b8ef" d="M10 7h19v12H10z"/><path fill="#1186d7" d="M20 7h9v12h-9z"/>
  <path fill="#0756af" d="m8 13 12 6 11-6v15H8z"/><path fill="#168ee2" d="M31 13v15q0 2-2 2H10z"/>
  <path fill="#29abf2" d="M9 14v16h20q1.6 0 2-1Z"/>
  <rect x="0" y="8" width="17" height="17" rx="2" fill="#0364b8"/>
  <ellipse cx="8.5" cy="16.5" rx="3.5" ry="4.3" fill="none" stroke="white" stroke-width="2"/></svg>`

// Fictional signature shared by the demo and feature tour.
export const ink = `<svg class="ink" aria-hidden="true" viewBox="0 0 202 63"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="2.7" d="M5 43C15 47 39 5 35 6S10 55 22 48C29 46 49 15 50 17S22 54 41 48C49 45 63 31 64 32S53 42 56 44S71 33 71 33L66 43Q83 24 79 36T87 39Q108 23 100 34T99 36Q96 44 117 32M68 23L70 21M112 50Q137 4 143 7C147 14 124 38 114 28C103 14 170 -8 167 15C165 29 136 33 136 32C136 29 156 49 174 41M158 30L172 27L167 35Q183 27 180 33T198 27"/><path stroke-width="1.45" d="M21 57Q59 45 171 45Q160 46 134 50"/></g></svg>`
