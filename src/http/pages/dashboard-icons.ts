/** Small, single-stroke icons for the signed-in workspace. Labels live in the markup. */
const paths = {
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  addPhoto: 'M13 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7m-6 9-6-6-5 5m8-2 4-4 5 5M16 5h6m-3-3v6M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  fingerprint: 'M3 9a9.5 9.5 0 0 1 18 0M5 18c1-2 1-4 1-6a6 6 0 1 1 12 0c0 3 .3 5.5 1 6.5M9 21c1.8-3 3-5.7 3-9M3 12v2m6-2a14 14 0 0 1-2.2 7.8M15 15c.4 2 .3 4 1.2 5.5M9 12a3 3 0 1 1 6 0m-2.6 6.3L12 22M21 12v2.5',
  person: 'M16 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1',
  bell: 'M18.5 10a6.5 6.5 0 0 0-13 0c0 3-1 5-2 6q-.6 1 .5 1h16q1.1 0 .5-1c-1-1-2-3-2-6ZM10 20a2.3 2.3 0 0 0 4 0M12 2v1',
  bookings: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2',
  message: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 3v-4a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3ZM8 9h8m-8 4h5',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  contracts: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M8.5 16.5c1.5-4 3-4 2.5-1.2-.3 1.8 1 1.7 1.7.4.6-1 1.2-.8 1.5 0 .2.7.8.7 1.3.2',
  polls: 'M4 20v-6m8 6V4m8 16V9',
  availability: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M12 6.5V12l3.5 2',
  teams: 'M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4.2a3.5 3.5 0 0 1 0 6.6M18 14a5 5 0 0 1 4 5v1',
  connections: 'M10 13.5a4 4 0 0 0 6 0l4-4a4.25 4.25 0 0 0-6-6l-2.2 2.2M14 10.5a4 4 0 0 0-6 0l-4 4a4.25 4.25 0 0 0 6 6l2.2-2.2',
  keys: 'M14 14a6 6 0 1 0-4-4l-7 7v4h4v-3h3zM16.5 7.5h.1',
  settings: 'M9.8 2.5h4.4l.7 2.4 2 .9 2.3-1.1 2.2 3.8-1.9 1.8v3.4l1.9 1.8-2.2 3.8-2.3-1.1-2 .9-.7 2.4H9.8l-.7-2.4-2-.9-2.3 1.1-2.2-3.8 1.9-1.8v-3.4L2.6 8.5l2.2-3.8 2.3 1.1 2-.9zM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0Z',
  admin: 'M12 2q4 3 8 3v6q0 6-8 11-8-5-8-11V5q4 0 8-3ZM9 12l2 2 4-5',
  logout: 'M10 3H5Q3 3 3 5v14q0 2 2 2h5M9 12h12m-5-5 5 5-5 5',
  more: 'M4.5 12h.05m7.45 0h.05m7.45 0h.05',
  preview: 'M5 19 19 5M5 5h14v14',
  copy: 'M9 11q0-2 2-2h8q2 0 2 2v8q0 2-2 2h-8q-2 0-2-2zM15 5q0-2-2-2H5Q3 3 3 5v8q0 2 2 2',
  embed: 'm6 7-5 5 5 5M18 7l5 5-5 5M14 4l-4 16',
  brush: 'M9.5 12.2 18.9 3a1.65 1.65 0 0 1 2.4 2.3L13 15.6M4 16c.3-4 5.2-5.2 7.5-2.6C15 17.7 10.5 22 2 20c1.2-.9 1.9-2.2 2-4Z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-5.8 5-5.8 15 0 20 5.8-5 5.8-15 0-20Z',
  plus: 'M5 12h14M12 5v14',
  next: 'm9 6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  edit: 'M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16zm9.5-13.5 4 4',
  tick: 'm4 12 5 5L20 6',
  close: 'M5 5l14 14M5 19 19 5',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 12q.2 2 2 2h6q1.8 0 2-2l1-12M9 7V4h6v3',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5.5M12 7.6v.1',
  views: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  booked: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4m-6.5 7.5 2 2 4-4',
  conversion: 'M3 17l6-6 4 4 8-8m-6 0h6v6',
  rescheduled: 'M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4m-4 5a8 8 0 0 0 14.9 3.5M20 20v-4h-4',
  cancelled: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 9l6 6m0-6-6 6',
}

export function appIcon(name: keyof typeof paths, size = 18): string {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="${name === 'more' ? 3.2 : 1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}

/** Personalise's mark: sixteen rays, warm at the top turning violet at the bottom. */
export function personaliseMark(size = 18): string {
  const rays = [0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5]
    .map((turn) => `<rect x="10.9" y="1" width="2.2" height="22" transform="rotate(${turn} 12 12)"/>`)
    .join('')
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24"><defs><linearGradient id="db-burst" x1="5" y1="2" x2="19" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f7a63c"/><stop offset=".42" stop-color="#e6388e"/><stop offset=".72" stop-color="#a540df"/><stop offset="1" stop-color="#5b6ff5"/></linearGradient></defs><g fill="url(#db-burst)">${rays}</g></svg>`
}
