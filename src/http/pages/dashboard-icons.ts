/** Small, single-stroke icons for the signed-in workspace. Labels live in the markup. */
const paths = {
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  addPhoto: 'M13 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7m-6 9-6-6-5 5m8-2 4-4 5 5M16 5h6m-3-3v6M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  fingerprint: 'M3 9a9.5 9.5 0 0 1 18 0M5 18c1-2 1-4 1-6a6 6 0 1 1 12 0c0 3 .3 5.5 1 6.5M9 21c1.8-3 3-5.7 3-9M3 12v2m6-2a14 14 0 0 1-2.2 7.8M15 15c.4 2 .3 4 1.2 5.5M9 12a3 3 0 1 1 6 0m-2.6 6.3L12 22M21 12v2.5',
  person: 'M16 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1',
  bell: 'M18.5 10a6.5 6.5 0 0 0-13 0c0 3-1 5-2 6q-.6 1 .5 1h16q1.1 0 .5-1c-1-1-2-3-2-6ZM10 20a2.3 2.3 0 0 0 4 0M12 2v1',
  events: 'M3 4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM14 4q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1zM3 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1zM14 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1z',
  bookings: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2',
  message: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 3v-4a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3ZM8 9h8m-8 4h5',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  polls: 'M4 20v-6m8 6V4m8 16V9',
  insights: 'M3 4v15q0 1 1 1h17M6 14l5-5 4 3 6-7m0 5V5h-5',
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
  tick: 'm4 12 5 5L20 6',
  menu: 'M3 8h18M3 16h18',
  close: 'M5 5l14 14M5 19 19 5',
}

export function appIcon(name: keyof typeof paths, size = 18): string {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="${name === 'more' ? 3.2 : 1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}
