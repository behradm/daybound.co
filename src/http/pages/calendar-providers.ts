import type { CalendarProviderName } from '../../ports.js'

const GOOGLE_CALENDAR_LOGO =
  '<svg viewBox="0 0 48 48" width="24" height="24" aria-hidden="true"><rect width="22" height="22" x="13" y="13" fill="#fff"/>' +
  '<path fill="#1e88e5" d="M25.68 20.92l1 1.44 1.6-1.15v8.35H30V18.62h-1.44zM22.94 23.75a3.05 3.05 0 0 0 1.02-2.25c0-1.75-1.54-3.17-3.42-3.17-1.6 0-2.97 1-3.33 2.45l1.66.42c.16-.66.87-1.15 1.67-1.15.94 0 1.71.65 1.71 1.44s-.77 1.44-1.71 1.44h-1v1.73h1c1.08 0 2 .75 2 1.64 0 .9-.87 1.64-1.94 1.64-.96 0-1.78-.61-1.91-1.42L17 26.8c.26 1.64 1.81 2.87 3.6 2.87 2.01 0 3.64-1.51 3.64-3.37 0-1.02-.5-1.94-1.3-2.56z"/>' +
  '<path fill="#fbc02d" d="M34 42H14l-1-4 1-4h20l1 4z"/><path fill="#4caf50" d="M38 35l4-1V14l-4-1-4 1v20z"/>' +
  '<path fill="#1e88e5" d="M34 14l1-4-1-4H9a3 3 0 0 0-3 3v25l4 1 4-1V14z"/><path fill="#e53935" d="M34 34v8l8-8z"/>' +
  '<path fill="#1565c0" d="M39 6h-5v8h8V9a3 3 0 0 0-3-3zM9 42h5v-8H6v5a3 3 0 0 0 3 3z"/></svg>'

const OUTLOOK_LOGO =
  '<svg viewBox="0 0 48 48" width="24" height="24" aria-hidden="true"><rect x="16" y="9" width="28" height="30" rx="3" fill="#28a8ea"/>' +
  '<path fill="#0364b8" d="M16 22l14 9 14-9v14a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3z"/><path fill="#14447d" d="M16 22l14 9-14 8z" opacity=".5"/>' +
  '<rect x="4" y="13" width="23" height="23" rx="3" fill="#0078d4"/>' +
  '<path fill="#fff" d="M15.5 17.6c-3.3 0-5.6 2.6-5.6 6.9s2.3 6.9 5.6 6.9 5.6-2.6 5.6-6.9-2.3-6.9-5.6-6.9zm0 11c-1.7 0-2.8-1.6-2.8-4.1s1.1-4.1 2.8-4.1 2.8 1.6 2.8 4.1-1.1 4.1-2.8 4.1z"/></svg>'

export const CALENDARS: Array<{ id: CalendarProviderName; name: string; logo: string }> = [
  { id: 'google', name: 'Google Calendar', logo: GOOGLE_CALENDAR_LOGO },
  { id: 'microsoft', name: 'Outlook', logo: OUTLOOK_LOGO },
]
