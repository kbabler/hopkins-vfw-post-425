# Operations — transferable ownership

These controls are meant to move between Post officers **without editing application code**.

Documented transferable admin: `hopkinsvfw@gmail.com`.

Never paste API tokens into chat. Set them only in Vercel → Environment Variables. After an env change, redeploy so serverless functions reload.

## Manager access

Officers sign in with their email. People without a personal password use the Post password built into the app, so production does not need `MANAGER_LOGIN_PASSWORD`. Set that env var only to replace the built-in Post password, then redeploy. A personal password set in Roster & Roles is used instead. Do not commit or paste the password.

`kbabler@gmail.com` is god mode. That address is fixed in the app, not an env var, and cannot be reassigned or removed. Roster & Roles can set a personal password for each email and turn capabilities on or off: calendar, inquiries, site info, newsletter, and roster. A blank password keeps the current one. Until a personal password is saved, that email still uses the Post password. Only god mode can change the god-mode password. New commanders and adjutants start with every capability. A new bar manager starts with calendar, inquiries, and site info.

Each roster row stores a name and cell phone. Change the role on that row to move the person. When one other person already holds the new role, those two trade roles. Email, password, alias, and alert checkboxes stay with each person. Roster & Roles can also add a role by name (for example Quartermaster), and can set a Post email alias that forwards to that person's personal address. A new role starts with the capabilities checked on that form, and each email can still be changed afterward. Commander, Adjutant, and Bar manager cannot be removed. A role that is still assigned to an email cannot be removed until those people are moved or taken off the roster. God mode cannot be added as a role.

Starting capabilities (Roster & Roles can change these for anyone except god mode):

| Role | Calendar, inquiries, site info | Newsletter | Change roster |
|------|--------------------------------|------------|----------------|
| God mode (`kbabler@gmail.com`) | yes | yes | yes |
| Commander | yes | yes | yes |
| Adjutant | yes | yes | yes |
| Bar manager | yes | no | no |
| A role you add | whatever you check | whatever you check | whatever you check |

A session lasts 12 hours in that browser tab. Each request re-reads the roster, so removing an email takes effect immediately. Unknown emails and a wrong password return the same “Email or password is incorrect.”

`SITE_ADMIN_TOKEN` (or `NEWSLETTER_ADMIN_TOKEN` when the site token is unset) is still a break-glass bearer and signs the session when it is set. Local preview, when both token vars are unset, accepts `local-dev-token`. The token field hides after a normal sign-in. `MANAGER_EMAIL_ALLOWLIST` still labels `createdBy` when the signed-in address matches. Default: `hopkinsvfw@gmail.com`.

The roster is stored in Vercel KV (`hopkins-vfw:roster`). Off Vercel it falls back to `.data/roster.json` or `ROSTER_STORE_PATH`. On Vercel, missing KV returns 503.

Two officers saving the calendar at the same time: the last save wins.

## Inquiry alert emails

`/api/notify` sends one Resend message and returns `recipients` in the JSON body (including when email is skipped because `RESEND_API_KEY` is missing).

Resolution order for Hall Rental and Membership:

1. People checked for that form on Roster & Roles, plus `POST_ALERT_ALWAYS` when set
2. If nobody is checked, `POST_ALERT_HALL_RENTAL` or `POST_ALERT_MEMBERSHIP` when that var has at least one address
3. Otherwise `POST_ALERT_EMAIL` + `POST_ALERT_ADDITIONAL_EMAILS`
4. Plus `POST_ALERT_ALWAYS` when set
5. If the result is empty, `hopkinsvfw@gmail.com`

Addresses are de-duplicated without regard to case.

| Env var | Role | When unset |
|---------|------|------------|
| `POST_ALERT_EMAIL` | Global primary inbox (comma-separated OK) | `hopkinsvfw@gmail.com` |
| `POST_ALERT_ADDITIONAL_EMAILS` | Global extras | none |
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
POST_ALERT_EMAIL=hopkinsvfw@gmail.com

# Hall rental to one officer; membership keeps the global list
POST_ALERT_HALL_RENTAL=hall.officer@example.com

# Alert on each new newsletter signup (not a digest)
POST_ALERT_NEWSLETTER=hopkinsvfw@gmail.com
```

## Public site links and hours

- **Where:** Manager Portal → Edit Site Info & Hours, saved with `PUT /api/site`. Every visitor reads `GET /api/site`.
- Includes Facebook URL (default `https://www.facebook.com/HopkinsVFWPost`), announcement, mission, address, phone, hours, and map latitude/longitude.
- Confirmed address default: `100 Shady Oak Rd, Hopkins, MN 55343` (map pin ~`44.9224, -93.4273`).
- **Store:** Vercel KV key `hopkins-vfw:site-settings`. Local preview without KV uses `.data/site-settings.json` (`SITE_STORE_PATH`). On Vercel, missing KV is an error. A missing store is seeded with the defaults above.
- If this browser still has hours or a banner saved under `hopkins-vfw-post-425-v2` that differ from the shared document, Site Info shows **Use this browser’s hours and banner**. That copy is not what visitors see until an officer uploads it.

## Inquiries (shared)

- **Public:** Hall rental and membership forms still `POST /api/notify`. The row is saved before the Resend alert. A bounced email or a full daily limit still leaves the lead in the shared list.
- **Manager:** Hall Rental & Membership Submissions reads `GET /api/inquiries` for any officer with the inquiries capability. Status is `PATCH /api/inquiries`.
- **Store:** Vercel KV key `hopkins-vfw:inquiries`, or `.data/inquiries.json` (`INQUIRY_STORE_PATH`). The newest 200 rows are kept. Old rows that lived only in one browser are not imported.
- Status values stay New, Contacted, and Completed. On a hall rental the last choice reads **Booked — hall reserved**. That means the booking is set, not that the night is over, and it places one all-day **Banquet hall reserved** event on the calendar (category Hall Reserved). The public event has no renter name, email, phone, or guest count. Marking that rental back to New or Contacted removes that one block. Completing it again confirms the same event. **Completed** on a membership inquiry does not touch the calendar.
- A rental date does not block the form. The form, the manager card, and the alert email name what is already on that `YYYY-MM-DD`. The match uses each event’s stored Central Time date (`America/Chicago`), not a UTC instant.

## Calendar (shared)

- **Public:** Home → Upcoming Events reads `GET /api/events` (upcoming by default; `?from=&to=&category=` optional; `?all=1` includes past). A repeating event is stored once and expanded into dates. The public list shows each of those dates for the next 90 days; the month view shows them for 18 months. Cancelled events are omitted. If the API fails, the page shows an empty state and does not revive a device-local calendar.
- **Subscribe:** `https://<host>/api/events.ics` (`webcal://` works in most calendar apps). Feed uses `America/Chicago`, UID `{id}@vfwpost425.org`, and keeps about 30 days of past events. Repeating events are one entry with an `RRULE`. Removes are soft-deletes: they stay in storage for 30 days as `STATUS:CANCELLED` with a higher `SEQUENCE` so subscribers drop them.
- **Categories:** Raffle & Food, Live Music, Post Meeting, Community, and Hall Reserved. Hall Reserved is the banquet-hall block created when a hall rental is marked Booked — hall reserved.
- **Manager:** Manage Calendar Events. An event can repeat every week, every other week, monthly on that date, monthly on a chosen weekday (first Thursday, second Tuesday, last Friday, and so on), or every year. The start date moves to the first matching weekday on or after the date you pick. Leave Repeat until blank to keep going. Start and end times are separate fields and are saved as a clock range such as 7:00 PM – 8:30 PM. Creates, edits, imports, and the one-time **Upload this browser's calendar** button (shown only when this browser still has events saved under `hopkins-vfw-post-425-v2`).
- **Google Calendar:** Manage Calendar Events → Subscribe to Google Calendar. The **?** next to that heading lists the steps: in Google Calendar, open the three dots beside the calendar, choose Settings and sharing, then Integrate calendar, and paste the Secret address in iCal format (or the public address). The site reads that link about every 15 minutes. Sync now checks right away. Events added on this site stay. Events that came from Google are replaced on each check. Stop removes only the Google events. The address is stored with the calendar (Vercel KV, or `.data/calendar-subscription.json` locally) and is not shown on the public page.
- **Store:** Vercel KV key `hopkins-vfw:calendar-events`. Local preview without KV uses `.data/calendar-events.json` (`CALENDAR_STORE_PATH`). On Vercel, missing KV is an error, not a silent empty calendar.
- A brand-new store is seeded with the December 2026 sample events until an officer replaces them.
- Newsletter Builder uses the same shared events and hides cancelled rows.
- ICS/CSV parsing runs on `POST /api/events/import` (preview, then merge). Duplicates are the same title and date.

## Newsletter

- **Public signup:** Home → Join the Newsletter → `POST /api/newsletter`
- **Unsubscribe:** `GET /api/unsubscribe?token=...` (footer link) and `POST` to the same URL (Gmail and Yahoo one-click). Sent mail includes `List-Unsubscribe` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- **Who can send:** Newsletter capability (god mode, commander, and adjutant by default, or any role you give that capability). The bar manager cannot.
- **Composer:** Manager Portal → Newsletter. Drafts live in KV key `hopkins-vfw:newsletter-issues` (local file `.data/newsletter-issues.json`). Duplicate a sent issue to start the next one. Sent issues stay read-only.
- **Photos:** Drop, paste, or use Image. The browser keeps the file under 3 MB and posts it as multipart data, not base64. On Vercel the file goes to Blob (`BLOB_READ_WRITE_TOKEN`). Local preview writes `public/uploads/newsletter/`, which is gitignored. Without Blob on Vercel, upload returns 503.
- **Subscribers:** KV key `hopkins-vfw:newsletter-subscribers`. Each row has a status and an unsubscribe token (filled in the first time an older row is read). Manager → Newsletter List can add one address, import CSV, and export CSV. Invalid addresses are skipped and counted. Remove marks the person unsubscribed and keeps the token.
- **Sending:** Send test goes to the signed-in email. Send to subscribers delivers at most 80 active, valid addresses per click via Resend's batch API, then the button becomes Send next 80 until the list is finished. A second click does not mail someone who already received that issue. One malformed address is left out of the batch instead of failing the whole send.
- **Free tier:** Resend's free transactional plan is 100 emails per UTC day and 3,000 per month. Received mail and sent mail both count. The composer stops at 80 per click so hall alerts and inbound forwards keep about 20 emails of room. A longer list takes more than one day on that plan, or Resend Pro if the Post wants one send with no daily cap. If Resend returns a daily quota error, the send is not recorded and the response is 503.
- **From address:** Member sends are refused while `RESEND_FROM_EMAIL` still uses `onboarding@resend.dev`. Verify `vfwpost425.org` (SPF and DKIM) in Resend first, then set the From address. Do not change DNS from this repo. Test sends still only arrive at the Resend account address until that domain is verified.
- **Links in the mail:** Set `SITE_PUBLIC_URL=https://vfwpost425.org` once that host is live. Until then, links use the request host.
- Signup alerts still go out only when `POST_ALERT_NEWSLETTER` has addresses. The public response does not list those recipients.
- The email footer includes the Post address from site settings (default `100 Shady Oak Rd, Hopkins, MN 55343`).

## Facebook

- Header icon and the section below the calendar use the Facebook URL from site settings. That section is Corporal George R. Wolff’s portrait and biography on the left. The Page timeline on the right is labeled From the hall.
- The embed is the timeline only, for photos and short-term announcements. It does not copy Facebook events into the site calendar.
- The Facebook script loads when the section nears the screen.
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
- Set `SITE_PUBLIC_URL=https://vfwpost425.org` so newsletter logos and unsubscribe links use that host.
- Link a Vercel Blob store so newsletter photos receive `BLOB_READ_WRITE_TOKEN`.
- Resend's free transactional tier allows 100 emails per UTC day (3,000 per month), counting both received and sent messages. The composer sends at most 80 people per click and keeps a sent list so the next click continues. Resend Pro removes the daily cap.

**Inbound**

The public footer links to `info@vfwpost425.org`. On Roster & Roles, set the alias to `info` and turn on Forward mail for each person who should receive it.

Roster & Roles is the list of `@vfwpost425.org` aliases. Each officer row can set a local-part such as `commander` or `rentals` and turn forwarding on. Several people can share one alias. Mail is forwarded to the personal address on that row, with the original sender on reply-to. A catch-all (Roster page, else `MAIL_ROUTING_CATCHALL`, else `hopkinsvfw@gmail.com`) receives Post-domain mail that matches no alias. Addresses at any other domain are ignored, so a CC to a Gmail address does not become a catch-all forward.

Website hall and membership inquiries are not these aliases. On each Roster & Roles row, Hall rental alerts and Membership alerts choose who receives that form. When nobody is checked, the inquiry still uses `POST_ALERT_*`.

Resend keeps the original message, including attachments, for 30 days. The webhook does not copy attachments. If the forward hits the daily quota, the route returns **503** (not 200). Resend retries 5xx webhooks for up to 24 hours, so the forward goes out after the quota resets at midnight UTC. Set `RESEND_WEBHOOK_SECRET` to the webhook signing secret. Optional `INBOUND_EMAIL_DOMAIN` defaults to `vfwpost425.org`.

DNS cutover is done at the registrar, not from this repo:

1. Turn on Resend Receiving for the apex `vfwpost425.org` so `commander@vfwpost425.org` matches the suffix on the Roster page.
2. `hopkinsvfw@gmail.com` is a Gmail address. MX records on `vfwpost425.org` do not affect it. Use a subdomain such as `inbound.vfwpost425.org` only if the Post later puts Google Workspace, or another mailbox host, on `@vfwpost425.org`.
3. Add the MX records Resend shows, at the registrar. Use Vercel DNS only if that domain’s nameservers are already there.
4. Point the `email.received` webhook at `https://vfwpost425.org/api/inbound-email` and put the signing secret in Vercel as `RESEND_WEBHOOK_SECRET`.

Until `vfwpost425.org` is a verified Resend sender, a routing test can only be delivered to the Resend account address. Send test from the Roster page calls `POST /api/inbound-email-test` and requires the roster capability.
