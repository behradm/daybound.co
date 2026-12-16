Source: local `wrangler dev --port 8791 --var BASE_URL:http://localhost:8791` on branch feat/pt4-DBA_MCP_Settings_And_Bookings (commits 3cb9a81 + 5735c96), local D1 with migrations 0001–0022, curl from the same machine, 16.12.2026.
Part: pt4-DBA_MCP_Settings_And_Bookings

# MCP local calls — one request/response per tool family

Setup: signed in as a test account (`mcp-owner@example.test`) through the dev inbox, created a read + write API key on /dashboard/api-keys. Every key, token and code below is replaced with `<redacted>` / `<key>`. Responses are as returned, pretty-printed; long ones are cut at 2,500 characters.

Checked by hand after the calls: the public page `/mcp-owner/intro-call` showed the new headline, note, the Fraunces font and "45 min" (curl + grep).

## Profile

### update_profile (write)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"update_profile","arguments":{"name":"Maya Okafor","company":"Acme","timezone":"Europe/Berlin"}}}
---
{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{\n  \"updated\": true,\n  \"profile\": {\n    \"name\": \"Maya Okafor\",\n    \"email\": \"mcp-owner@example.test\",\n    \"timezone\": \"Europe/Berlin\",\n    \"jobTitle\": null,\n    \"company\": \"Acme\",\n    \"companyUrl\": null,\n    \"slug\": \"mcp-owner\",\n    \"bookingPageUrl\": \"http://localhost:8791/mcp-owner\"\n  }\n}"}]}}
HTTP 200

```

### create_event_type (write)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_event_type","arguments":{"title":"Intro call","durationMinutes":30,"description":"A first chat.","questions":[{"label":"Company","type":"text","required":true}]}}}
---
{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\n  \"created\": true,\n  \"eventType\": {\n    \"id\": \"evt_w3qG4pjWqFWJichD\",\n    \"title\": \"Intro call\",\n    \"slug\": \"intro-call\",\n    \"bookingUrl\": \"http://localhost:8791/mcp-owner/intro-call\",\n    \"active\": true,\n    \"owner\": \"you\",\n    \"schedulingType\": \"personal\",\n    \"description\": \"A first chat.\",\n    \"durationMinutes\": 30,\n    \"location\": {\n      \"type\": \"google_meet\",\n      \"value\": null\n    },\n    \"questions\": [\n      {\n        \"label\": \"Company\",\n        \"type\": \"text\",\n        \"required\": true\n      }\n    ],\n    \"slotIntervalMinutes\": null,\n    \"bufferBeforeMinutes\": 0,\n    \"bufferAfterMinutes\": 0,\n    \"minNoticeMinutes\": 0,\n    \"maxHorizonDays\": 60,\n    \"maxPerDay\": null,\n    \"scheduleId\": null,\n    \"canEdit\": true\n  }\n}"}]}}
HTTP 200

```

## Bookings (a booking made first, so there is one to read)

### create_booking (write) — to have a booking to look at
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_booking","arguments":{"eventTypeId":"evt_w3qG4pjWqFWJichD","start":"2026-12-17T08:00:00.000Z","guestName":"Grace Hopper","guestEmail":"grace@example.test","guestTimezone":"America/New_York","answers":{"Company":"Navy"}}}}
---
{
 "jsonrpc": "2.0",
 "id": 3,
 "result": {
  "content": [
   {
    "type": "text",
    "text": "The intake answers are incomplete — company: This field is required"
   }
  ],
  "isError": true
 }
}
HTTP 200
```

### create_booking (write) — correct answer key
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"create_booking","arguments":{"eventTypeId":"evt_w3qG4pjWqFWJichD","start":"2026-12-17T08:00:00.000Z","guestName":"Grace Hopper","guestEmail":"grace@example.test","guestTimezone":"America/New_York","answers":{"company":"Navy"}}}}
---
{
 "jsonrpc": "2.0",
 "id": 4,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "booked": true,
     "bookingId": "578c70c4-4cca-43ae-a6f0-1f60fcaefd9e",
     "eventTitle": "Intro call",
     "hostName": "Maya Okafor",
     "guestName": "Grace Hopper",
     "guestEmail": "grace@example.test",
     "start": "2026-12-17T08:00:00.000Z",
     "startEpochMs": 1797494400000,
     "end": "2026-12-17T08:30:00.000Z",
     "localTime": "Thursday, December 17, 2026 at 3:00 AM",
     "timezone": "America/New_York",
     "status": "confirmed"
    }
   }
  ]
 }
}
HTTP 200
```

## Bookings, meeting types, working hours, booking page look

### list_bookings (read)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"list_bookings","arguments":{"status":"upcoming","guest":"grace","limit":5}}}
---
{
 "jsonrpc": "2.0",
 "id": 5,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "status": "upcoming",
     "timezone": "Europe/Berlin",
     "returned": 1,
     "bookings": [
      {
       "bookingId": "578c70c4-4cca-43ae-a6f0-1f60fcaefd9e",
       "status": "confirmed",
       "title": "Intro call",
       "eventTypeId": "evt_w3qG4pjWqFWJichD",
       "start": "2026-12-17T08:00:00.000Z",
       "end": "2026-12-17T08:30:00.000Z",
       "local": "Thu, Dec 17, 2026, 09:00 AM",
       "guestName": "Grace Hopper",
       "guestEmail": "grace@example.test",
       "hosts": [
        "Maya Okafor"
       ],
       "meetingLink": null
      }
     ],
     "nextCursor": null
    }
   }
  ]
 }
}
HTTP 200
```

### get_booking (read)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"get_booking","arguments":{"bookingId":"578c70c4-4cca-43ae-a6f0-1f60fcaefd9e"}}}
---
{
 "jsonrpc": "2.0",
 "id": 6,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "bookingId": "578c70c4-4cca-43ae-a6f0-1f60fcaefd9e",
     "status": "confirmed",
     "title": "Intro call",
     "eventType": {
      "id": "evt_w3qG4pjWqFWJichD",
      "title": "Intro call",
      "durationMinutes": 30
     },
     "start": "2026-12-17T08:00:00.000Z",
     "end": "2026-12-17T08:30:00.000Z",
     "startEpochMs": 1797494400000,
     "hostTimezone": "Europe/Berlin",
     "startInHostTimezone": "Thu, Dec 17, 2026, 09:00 AM",
     "guestTimezone": "America/New_York",
     "startInGuestTimezone": "Thu, Dec 17, 2026, 03:00 AM",
     "guest": {
      "name": "Grace Hopper",
      "email": "grace@example.test"
     },
     "answers": [
      {
       "question": "Company",
       "answer": "Navy"
      }
     ],
     "hosts": [
      "Maya Okafor"
     ],
     "location": {
      "type": "google_meet",
      "value": null
     },
     "meetingLink": null,
     "rescheduledFrom": null,
     "rescheduledTo": null,
     "cancelledAt": null,
     "bookedAt": "2026-12-16T20:52:13.610Z",
     "dashboardUrl": "http://localhost:8791/dashboard/bookings/578c70c4-4cca-43ae-a6f0-1f60fcaefd9e",
     "manage": "You can move it with reschedule_booking (pick a time from get_available_slots) or cancel it with cancel_booking; the guest is emailed either way. The guest's own manage link is only in their email."
    }
   }
  ]
 }
}
HTTP 200
```

### get_booking — an id that is not yours / does not exist
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"get_booking","arguments":{"bookingId":"bkg_not_mine"}}}
---
{
 "jsonrpc": "2.0",
 "id": 7,
 "result": {
  "content": [
   {
    "type": "text",
    "text": "No booking with id \"bkg_not_mine\". Call list_bookings for valid ids."
   }
  ],
  "isError": true
 }
}
HTTP 200
```

### update_event_type (write) — duration and meeting link
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"update_event_type","arguments":{"eventTypeId":"evt_w3qG4pjWqFWJichD","durationMinutes":45,"locationType":"custom_link","locationValue":"https://meet.example.test/maya"}}}
---
{
 "jsonrpc": "2.0",
 "id": 8,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "updated": true,
     "eventType": {
      "id": "evt_w3qG4pjWqFWJichD",
      "title": "Intro call",
      "slug": "intro-call",
      "bookingUrl": "http://localhost:8791/mcp-owner/intro-call",
      "active": true,
      "owner": "you",
      "schedulingType": "personal",
      "description": "A first chat.",
      "durationMinutes": 45,
      "location": {
       "type": "custom_link",
       "value": "https://meet.example.test/maya"
      },
      "questions": [
       {
        "label": "Company",
        "type": "text",
        "required": true
       }
      ],
      "slotIntervalMinutes": null,
      "bufferBeforeMinutes": 0,
      "bufferAfterMinutes": 0,
      "minNoticeMinutes": 0,
      "maxHorizonDays": 60,
      "maxPerDay": null,
      "scheduleId": null,
      "canEdit": true
     }
    }
   }
  ]
 }
}
HTTP 200
```

### update_event_type — a value the dashboard would refuse
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"update_event_type","arguments":{"eventTypeId":"evt_w3qG4pjWqFWJichD","durationMinutes":7}}}
---
{
 "jsonrpc": "2.0",
 "id": 9,
 "result": {
  "content": [
   {
    "type": "text",
    "text": "Nothing was changed — durationMinutes: Between 5 and 1440 minutes, in steps of 5"
   }
  ],
  "isError": true
 }
}
HTTP 200
```

### update_schedule (write)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"update_schedule","arguments":{"weekly":{"friday":["09:00-13:00"]}}}}
---
{
 "jsonrpc": "2.0",
 "id": 10,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "updated": true,
     "schedule": {
      "scheduleId": "sch_GrdsbJeJ0Lvvljbi",
      "name": "Working hours",
      "isDefault": true,
      "timezone": "Europe/Berlin",
      "weekly": {
       "sunday": [],
       "monday": [
        "09:00-17:00"
       ],
       "tuesday": [
        "09:00-17:00"
       ],
       "wednesday": [
        "09:00-17:00"
       ],
       "thursday": [
        "09:00-17:00"
       ],
       "friday": [
        "09:00-13:00"
       ],
       "saturday": []
      },
      "overrides": []
     }
    }
   }
  ]
 }
}
HTTP 200
```

### set_date_override (write) — a day off
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"set_date_override","arguments":{"date":"2026-12-24"}}}
---
{
 "jsonrpc": "2.0",
 "id": 11,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "updated": true,
     "schedule": {
      "scheduleId": "sch_GrdsbJeJ0Lvvljbi",
      "name": "Working hours",
      "isDefault": true,
      "timezone": "Europe/Berlin",
      "weekly": {
       "sunday": [],
       "monday": [
        "09:00-17:00"
       ],
       "tuesday": [
        "09:00-17:00"
       ],
       "wednesday": [
        "09:00-17:00"
       ],
       "thursday": [
        "09:00-17:00"
       ],
       "friday": [
        "09:00-13:00"
       ],
       "saturday": []
      },
      "overrides": [
       {
        "date": "2026-12-24",
        "dayOff": true
       }
      ]
     }
    }
   }
  ]
 }
}
HTTP 200
```

### list_schedules (read)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"list_schedules","arguments":{}}}
---
{
 "jsonrpc": "2.0",
 "id": 12,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "schedules": [
      {
       "scheduleId": "sch_GrdsbJeJ0Lvvljbi",
       "name": "Working hours",
       "isDefault": true,
       "timezone": "Europe/Berlin",
       "weekly": {
        "sunday": [],
        "monday": [
         "09:00-17:00"
        ],
        "tuesday": [
         "09:00-17:00"
        ],
        "wednesday": [
         "09:00-17:00"
        ],
        "thursday": [
         "09:00-17:00"
        ],
        "friday": [
         "09:00-13:00"
        ],
        "saturday": []
       },
       "overrides": [
        {
         "date": "2026-12-24",
         "dayOff": true
        }
       ]
      }
     ]
    }
   }
  ]
 }
}
HTTP 200
```

### update_booking_look (write)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"update_booking_look","arguments":{"look":"midnight","font":"fraunces","headline":"Hi, I am Maya","note":"Pick a time that suits you."}}}
---
{
 "jsonrpc": "2.0",
 "id": 13,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "updated": true,
     "look": "midnight",
     "accent": null,
     "background": null,
     "font": "fraunces",
     "headline": "Hi, I am Maya",
     "note": "Pick a time that suits you.",
     "hasBackgroundImage": false,
     "hasLogo": false,
     "hasBackgroundVideo": false,
     "lookName": "Midnight"
    }
   }
  ]
 }
}
HTTP 200
```

### update_booking_look — unknown look
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{"name":"update_booking_look","arguments":{"look":"neon"}}}
---
{
 "jsonrpc": "2.0",
 "id": 14,
 "result": {
  "content": [
   {
    "type": "text",
    "text": "Nothing was changed — look: Pick one of the looks shown. Valid ids: fold, sweep, sawtooth, bands, ribbon, zigzag, sunrise, midnight, prism, steps."
   }
  ],
  "isError": true
 }
}
HTTP 200
```

## OAuth (Claude / ChatGPT connector sign-in)

### OAuth — discovery (no credentials)
```
POST /mcp  (no Authorization)
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="daybound", resource_metadata="http://localhost:8791/.well-known/oauth-protected-resource/mcp", scope="read write"
{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"Sign in through your MCP client (OAuth), or provide an API key as `Authorization: Bearer pk_…`.","data":{"httpStatus":401}}}
---
GET /.well-known/oauth-protected-resource/mcp
{"resource":"http://localhost:8791/mcp","authorization_servers":["http://localhost:8791"],"scopes_supported":["read","write"],"bearer_methods_supported":["header"],"resource_name":"Daybound","resource_documentation":"http://localhost:8791/docs/mcp"}
```

### OAuth — register (RFC 7591)
```
POST /oauth/register
{"client_name":"Claude","redirect_uris":["https://claude.ai/api/mcp/auth_callback"],"token_endpoint_auth_method":"none"}
---
{"client_id":"dbc_5F38rsZ3B4zv-caCYt2PZA","client_id_issued_at":1797454351,"client_name":"Claude","redirect_uris":["https://claude.ai/api/mcp/auth_callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"}
```

### OAuth — consent and code (browser steps, signed in)
```
GET /oauth/authorize?response_type=code&client_id=<client>&redirect_uri=https://claude.ai/api/mcp/auth_callback&state=xyz&scope=read write&resource=http://localhost:8791/mcp&code_challenge=<S256>&code_challenge_method=S256
---
200, page heading: "Connect Claude to Daybound?", "After you choose, you go back to claude.ai", choices Read and change / Read only
POST /oauth/authorize (csrf, decision=approve, access=write)
---
302 Location: https://claude.ai/api/mcp/auth_callback?state=xyz&iss=http%3A%2F%2Flocalhost%3A8791&code=<redacted>
```

### OAuth — token (code + PKCE verifier)
```
POST /oauth/token  grant_type=authorization_code&code=<redacted>&client_id=<client>&redirect_uri=…&code_verifier=<redacted>&resource=http://localhost:8791/mcp
---
{"access_token":"dbo_at_<redacted>","token_type":"Bearer","expires_in":3600,"refresh_token":"dbo_rt_<redacted>","scope":"read write"}
```

### OAuth — the access token on /mcp (tools/call list_bookings)
```
POST /mcp  (Authorization: Bearer <redacted>)
{"jsonrpc":"2.0","id":20,"method":"tools/call","params":{"name":"list_bookings","arguments":{"limit":1}}}
---
{
 "jsonrpc": "2.0",
 "id": 20,
 "result": {
  "content": [
   {
    "type": "text",
    "text": {
     "status": "upcoming",
     "timezone": "Europe/Berlin",
     "returned": 1,
     "bookings": [
      {
       "bookingId": "578c70c4-4cca-43ae-a6f0-1f60fcaefd9e",
       "status": "confirmed",
       "title": "Intro call",
       "eventTypeId": "evt_w3qG4pjWqFWJichD",
       "start": "2026-12-17T08:00:00.000Z",
       "end": "2026-12-17T08:30:00.000Z",
       "local": "Thu, Dec 17, 2026, 09:00 AM",
       "guestName": "Grace Hopper",
       "guestEmail": "grace@example.test",
       "hosts": [
        "Maya Okafor"
       ],
       "meetingLink": "https://meet.example.test/maya"
      }
     ],
     "nextCursor": null
    }
   }
  ]
 }
}
HTTP 200
```

### OAuth — refresh (rotation)
```
POST /oauth/token  grant_type=refresh_token&refresh_token=<redacted>&client_id=<client>
---
{"access_token": "dbo_at_<redacted>", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "dbo_rt_<redacted>", "scope": "read write"}
same refresh token again (replay):
{"error":"invalid_grant","error_description":"The refresh token is unknown, revoked or already used."}
the newest access token after the replay:
POST /mcp tools/list -> HTTP 401
the access token on the REST API:
GET /api/v1/event-types -> HTTP 401
```
