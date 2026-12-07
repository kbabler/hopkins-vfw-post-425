# Operations — transferable ownership

These controls are meant to move between Post officers **without editing application code**.

Documented transferable admins: `kb@krisbabler.com`, `hopkinsvfw@gmail.com`.

Never paste API tokens into chat. Set them only in Vercel → Environment Variables. After an env change, redeploy so serverless functions reload.

## Manager access

Demo login in the Manager Portal is a local UI gate only. It is not production security.

Writes (calendar create/update/delete/import, newsletter list/remove) require a bearer token:

| Env var | Role |
|---------|------|
| `SITE_ADMIN_TOKEN` | Preferred shared secret |
| `NEWSLETTER_ADMIN_TOKEN` | Accepted when `SITE_ADMIN_TOKEN` is unset |
| `MANAGER_EMAIL_ALLOWLIST` | Optional comma-separated emails stored as `createdBy` when the signed-in address matches. Default: `kb@krisbabler.com,hopkinsvfw@gmail.com` |

Enter the token once in Manager Portal → **Site admin token**. It stays in that browser only. Local preview, when both token vars are unset, accepts `local-dev-token`.

Two officers saving the calendar at the same time: the last save wins.

## Inquiry alert emails

`/api/notify` sends one Resend message and returns `recipients` in the JSON body (including when email is skipped because `RESEND_API_KEY` is missing).

Resolution order for Hall Rental and Membership:

1. `POST_ALERT_HALL_RENTAL` or `POST_ALERT_MEMBERSHIP` when that var has at least one address
2. Otherwise `POST_ALERT_EMAIL` + `POST_ALERT_ADDITIONAL_EMAILS`
3. Plus `POST_ALERT_ALWAYS` when set
4. If the result is empty, `kb@krisbabler.com` and `hopkinsvfw@gmail.com`

Addresses are de-duplicated without regard to case.

| Env var | Role | When unset |
|---------|------|------------|
| `POST_ALERT_EMAIL` | Global primary inbox (comma-separated OK) | `kb@krisbabler.com` |
| `POST_ALERT_ADDITIONAL_EMAILS` | Global extras | `hopkinsvfw@gmail.com` |
| `POST_ALERT_HALL_RENTAL` | Hall rental only | fall back to the global lists |
| `POST_ALERT_MEMBERSHIP` | Membership only | fall back to the global lists |
| `POST_ALERT_ALWAYS` | Merged into every hall/membership send | none |
| `POST_ALERT_NEWSLETTER` | Signup alert from `/api/newsletter` | no email (list only) |
| `RESEND_API_KEY` | Send mail | skip send, still return recipients for inquiries |
| `RESEND_FROM_EMAIL` | From header | `Post 425 Website <onboarding@resend.dev>` (pre-production) |
| `NOTIFY_RATE_LIMIT_PER_IP` | POSTs per hour per IP, per endpoint | 30 (`0` disables) |

Forms include a hidden honeypot field. Filled submissions are ignored.

Examples:

```bash
POST_ALERT_EMAIL=kb@krisbabler.com
POST_ALERT_ADDITIONAL_EMAILS=hopkinsvfw@gmail.com

# Hall rental to one officer; membership keeps the global list
POST_ALERT_HALL_RENTAL=hall.officer@example.com

# Alert on each new newsletter signup (not a digest)
POST_ALERT_NEWSLETTER=kb@krisbabler.com,hopkinsvfw@gmail.com
```

## Public site links and hours

- **Where:** Manager Portal → Edit Site Info & Hours
- Includes Facebook URL (default `https://www.facebook.com/HopkinsVFWPost`), announcement, mission, address, phone, hours, and map latitude/longitude.
- Confirmed address default: `100 Shady Oak Rd, Hopkins, MN 55343` (map pin ~`44.9224, -93.4273`).
- These settings still live in this browser’s `localStorage` (`hopkins-vfw-post-425-v2`). Inquiries in the Manager inbox do too.

## Calendar (shared)

- **Public:** Home → Upcoming Events reads `GET /api/events` (upcoming by default; `?from=&to=&category=` optional; `?all=1` includes past). Cancelled events are omitted. If the API fails, the page shows an empty state and does not revive a device-local calendar.
- **Subscribe:** `https://<host>/api/events.ics` (`webcal://` works in most calendar apps). Feed uses `America/Chicago`, UID `{id}@vfwpost425.org`, and keeps about 30 days of past events. Removes are soft-deletes: they stay in storage for 30 days as `STATUS:CANCELLED` with a higher `SEQUENCE` so subscribers drop them.
- **Manager:** Manage Calendar Events. Creates, edits, imports, and the one-time **Upload this browser's calendar** button (shown only when this browser still has events saved under `hopkins-vfw-post-425-v2`).
- **Store:** Vercel KV key `hopkins-vfw:calendar-events`. Local preview without KV uses `.data/calendar-events.json` (`CALENDAR_STORE_PATH`). On Vercel, missing KV is an error, not a silent empty calendar.
- A brand-new store is seeded with the December 2026 sample events until an officer replaces them.
- Newsletter Builder uses the same shared events and hides cancelled rows.
- ICS/CSV parsing runs on `POST /api/events/import` (preview, then merge). Duplicates are the same title and date.

## Newsletter signup list

- **Public:** Home → Join the Newsletter → `POST /api/newsletter`
- **Admin:** Manager Portal → Newsletter List (same site admin token)
- **Production store:** Vercel KV key `hopkins-vfw:newsletter-subscribers`
- **Local preview:** `.data/newsletter-subscribers.json`
- Signup email goes out only when `POST_ALERT_NEWSLETTER` has addresses. The public response does not list those recipients.

## Facebook

- Header icon and the **On Facebook** section (below the calendar) use the Facebook URL from site settings.
- The section embeds the Page Plugin with timeline and events tabs. It does not copy Facebook events into the site calendar.
- The Facebook script loads when the section nears the screen. Visitors who prefer reduced motion get the **Open Facebook** link only.
- If the embed is blank, the Page is likely restricted or does not allow embeds. Confirm the Page is public in Facebook settings. The site calendar is unaffected.

## Domains and mail (when the registrar is available)

Do not change live DNS from this repository. `onboarding@resend.dev` is only for early tests.

**Site**

- **Now:** `*.vercel.app`
- **Later:** `vfwpost425.org` — add the domain in Vercel, create the registrar records Vercel provides, verify TLS, then update the Facebook Page “Website” link.

**Sending**

- Verify `vfwpost425.org` in Resend (SPF and DKIM).
- Add a DMARC record at the registrar.
- Set `RESEND_FROM_EMAIL` to a verified sender, for example `Hopkins VFW Post 425 <alerts@vfwpost425.org>`.

**Inbound**

- Keep existing Gmail / Google Workspace mail on the apex domain (`hopkinsvfw@gmail.com` and any Google MX). Do not point the apex MX at Resend.
- If inbound forwarding is wanted later, put Resend Receiving MX on a subdomain such as `inbound.vfwpost425.org`.
- Aliases such as `hall@`, `membership@`, `newsletter@`, and `officers@` can be Google Groups or Resend forwards. Keep `kb@krisbabler.com` and `hopkinsvfw@gmail.com` until those aliases exist.
