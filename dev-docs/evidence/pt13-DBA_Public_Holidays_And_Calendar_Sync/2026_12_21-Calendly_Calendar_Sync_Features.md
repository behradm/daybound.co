Source: Calendly help center, https://calendly.com/help (25 articles fetched 21.12.2026 by a research agent; URLs per row)
Part: dev-docs/2026_12_21-PROGRESS-pt13-DBA_Public_Holidays_And_Calendar_Sync.md

# Calendly calendar-sync features (from calendly.com/help, fetched 2026-12-21)

Note: help.calendly.com/hc/en-us 301-redirects to https://calendly.com/help. Base = https://calendly.com/help/
Every article says "all plans", with the caveat "feature access may vary by plan, account creation date, add-ons". Only the calendar count differs by plan.

| Feature | What it does | Plan | Source |
|---|---|---|---|
| Supported calendars | Google Calendar, Office 365/Outlook.com, Exchange (2013/2016/2019, EWS only; no ActiveSync/IMAP/POP/WorkMail). iCloud not mentioned anywhere I reached | All | /connect-your-calendar-to-calendly ; /how-to-connect-your-microsoft-exchange-calendar |
| Calendars per user | Free: 1. Paid: up to 6 | Free=1, paid=6 | /connect-your-calendar-to-calendly ; /how-to-manage-multiple-calendars-and-email-addresses (says "one to six", points to pricing) |
| Single-calendar workaround | Share other calendars into the connected one with read+write access | Free | /how-to-manage-multiple-calendars-and-email-addresses |
| No per-event-type calendar | Connections apply to all event types; suggestion is add another user | All | /how-to-manage-multiple-calendars-and-email-addresses |
| Choose calendars to check | User picks which calendars are checked for conflicts ("Calendars to check for conflicts") | All | /how-to-connect-your-google-calendar ; /how-to-connect-your-office-365-or-outlook-com-calendar |
| Outlook sub-calendar limits | Up to 4 sub-calendars checked; only first 10 that Microsoft returns shown | All | /how-to-connect-your-office-365-or-outlook-com-calendar |
| Exchange conflict scope | Only primary Exchange calendar checked, no sub/shared calendars | All | /how-to-connect-your-microsoft-exchange-calendar |
| Busy blocks time | Google: Busy blocks, Free doesn't. Status set in the external calendar, syncs automatically | All | /how-to-manage-busy-vs-free-calendar-settings |
| Tentative / OOO / Working elsewhere | Outlook/Exchange: Busy, Tentative, Away/OOO, Working elsewhere block by default. "What's considered unavailable?" dropdown unchecks all but Busy. Exchange: Working elsewhere reads as available (web only) | All | /how-to-manage-busy-vs-free-calendar-settings ; /how-to-connect-your-microsoft-exchange-calendar ; /why-isnt-my-outlook-calendar-integrating-with-calendly |
| All-day events | Treated by their Busy/Free status; Busy all-day blocks whole day. No dedicated toggle | All | /how-to-manage-busy-vs-free-calendar-settings |
| Free/busy rules (meeting exceptions) | Per event type, allow booking over events by title ("Includes"/"Matches exactly"): future, personal, Calendly meetings, focus/break blocks. Cannot book over full Group meetings. Overbooked Calendly meeting is kept, host gets conflict email. Not for Outlook plug-in connections | All | /free-busy-rules-overview |
| Add to one calendar only | New bookings written to the single "Calendar to add events to" | All | /connect-your-calendar-to-calendly ; /how-to-connect-your-google-calendar |
| Write access needed | Outlook: can write only to calendars with edit access | All | /how-to-connect-your-office-365-or-outlook-com-calendar |
| Event details written | NOT stated in any page I reached | - | /how-calendly-uses-your-calendar-data ; /how-to-manage-google-calendar-event-notifications (both silent) |
| Google to Calendly sync | With automatic sync on: declining/deleting a meeting in Google cancels it in Calendly; changing date/time reschedules it. Invitee-side changes don't affect it | All | /how-to-connect-your-google-calendar |
| Outlook to Calendly sync | Declining/deleting in Outlook cancels in Calendly. Reschedule-on-move not stated | All | /how-to-connect-your-office-365-or-outlook-com-calendar |
| Calendly to calendar edits | Edits in Calendly updating the calendar event: not described in reached pages | - | /how-to-connect-your-google-calendar |
| Buffer events on calendar | Optionally writes buffers as separate calendar events; deleting one there removes it in Calendly | All | /how-to-connect-your-google-calendar ; /how-to-use-buffers |
| Buffers vs calendar | Conflict check uses meeting + buffers (30 min + 15/15 = 60 free) | All | /how-to-use-buffers |
| Google notifications | Reminders come from Google settings, not Calendly; non-Google invitees get Google emails on create/update/cancel | All | /how-to-manage-google-calendar-event-notifications |
| Google unknown-sender issue | First-time invitees may see "Unknown sender" until Google setting is "From everyone" | All | /how-to-allow-google-calendar-invitations-from-unknown-senders |
| Google Meet link | Google may auto-add a Meet link to new events; can be turned off | All | /how-to-connect-your-google-calendar |
| Holidays | Settings > Scheduling > Advanced availability > Holidays. 10 countries (AU, BR, CA, FR, DE, MX, NL, ES, UK, US). Country chosen manually. Per-holiday On/Off. Applies to all event types; per-event-type override needs global block off first. Date-specific hours can't override an active holiday | All | /how-to-edit-holidays-within-calendly |
| Date-specific hours | Replace hours on specific dates (List view > + Hours). Called "date-specific hours", not "overrides" | All | /how-to-set-your-availability |
| Time off / vacation | No dedicated feature found. Closest: holidays + busy calendar events | - | /availability-overview ; /how-to-set-your-availability |
| Meeting limits | Per event type and account-wide caps (day/week/month). Page doesn't tie them to calendar events | All | /how-to-set-meeting-limits |
| Sync speed | No interval stated. Only a sidebar mention of "real-time syncing" for Google | - | /connect-your-calendar-to-calendly ; /how-to-fine-tune-your-availability-settings |
| Disconnect effect | Disconnecting turns off availability sync, double-booking risk | All | /how-calendly-uses-your-calendar-data |
| Reconnect flow | Settings > Calendar > "Re-connect". Causes: password change, revoked permission, temp issue. Host sees "We could not access your [Calendar]"; invitees see "This calendar is currently unavailable". No email/push alert stated | All | /how-to-reconnect-a-disconnected-calendar |
| Troubleshoot tool | Preview > Troubleshoot shows codes per blocked time (CALENDAR = busy event; NOCAL = calendar not accessible) | All | /how-to-troubleshoot-unavailable-times-that-should-be-available |
| Calendar page view | Google/Outlook meetings shown read-only next to Calendly meetings; filter in Calendar page settings | All | /how-to-view-google-or-outlook-meetings-in-calendly |
| Outlook desktop plug-in | Windows-only, Outlook 2007+, adds bookings and checks conflicts; must be running. For users who can't use online connection | All | /outlook-plug-in-overview |
| M365 shared mailbox | Use shared calendar for conflicts and/or bookings; needs Can Edit delegate; multiple members can connect it | All | /how-to-connect-a-microsoft-365-shared-mailbox-calendar-to-calendly |
| Microsoft admin approval | "Approval required" if org policy blocks third-party apps; Calendly can't bypass | All | /approval-required-when-using-microsoft-with-calendly |
| Team calendars | Each member connects own calendar; admins see each user's calendar status; connections support Collective and Round Robin. Buffers affect RR/collective availability | All | /availability-overview ; /connect-your-calendar-to-calendly ; /how-to-use-buffers |
| Mutual availability | Invitee who is a Calendly user sees own meetings next to host availability, green dots where both free | All | /mutual-availability-overview |
| Timezone | Auto-detects host and invitee zones; can lock zone for in-person events | All | /how-to-fine-tune-your-availability-settings ; /availability-overview |

## Pages not reached / not covered
- https://help.calendly.com/hc/en-us : 301 redirect to calendly.com/help (used that).
- 404s (guessed URLs, not real): /apple-icloud-calendar, /how-to-connect-your-icloud-calendar, /how-to-use-the-troubleshoot-tool, /calendly-and-microsoft-teams, /round-robin-event-types
- Not fetched: /how-to-install-or-uninstall-the-outlook-plug-in, /how-to-install-the-outlook-plug-in, /how-to-troubleshoot-available-times-that-should-be-unavailable, Zoom/Meet/Teams integration articles, round-robin and collective articles, invitee timezone-lock article, developer.calendly.com, calendly.com/blog.
- Unanswered: iCloud support, sync interval, fields written to events, Calendly-to-calendar edit propagation, Teams link behavior, invitee "see your calendar" overlay beyond mutual availability.
