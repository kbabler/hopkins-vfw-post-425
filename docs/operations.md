# Operations — transferable ownership

These controls are meant to move between Post officers **without editing application code**.

## Inquiry alert emails (multiple admins)

| Env var | Role | Default when unset |
|---------|------|--------------------|
| `POST_ALERT_EMAIL` | Primary inbox (or comma-separated list) | `kb@krisbabler.com` |
| `POST_ALERT_ADDITIONAL_EMAILS` | Extra admins, comma-separated | `hopkinsvfw@gmail.com` |

**Where:** Vercel → Project → Settings → Environment Variables  
**After change:** Redeploy so `/api/notify` reloads env.

Examples:

```bash
# Both current admins (matches scaffold defaults)
POST_ALERT_EMAIL=kb@krisbabler.com
POST_ALERT_ADDITIONAL_EMAILS=hopkinsvfw@gmail.com

# Add a third officer without code changes
POST_ALERT_ADDITIONAL_EMAILS=hopkinsvfw@gmail.com,new.officer@example.com

# Or put everyone in the primary var
POST_ALERT_EMAIL=kb@krisbabler.com,hopkinsvfw@gmail.com
POST_ALERT_ADDITIONAL_EMAILS=
```

Related:

- `RESEND_API_KEY` — rotate in Vercel only
- `RESEND_FROM_EMAIL` — must match a Resend-verified sender/domain

`/api/notify` sends one Resend message with `to: [all resolved recipients]` and returns `recipients` in the JSON body (including when email is skipped for missing Resend key).

## Public site links & hours

- **Where:** Manager Portal → Edit Site Info & Hours  
- Includes Facebook URL (default `https://www.facebook.com/HopkinsVFWPost`), announcement, mission, address, phone, hours, and map latitude/longitude.
- Confirmed address default: `100 Shady Oak Rd, Hopkins, MN 55343` (map pin ~`44.9224, -93.4273`).
- Phase 1 persistence: browser `localStorage` (device-specific). Phase 2 should move this to a shared backend.

## Calendar file import

- **Where:** Manager Portal → Manage Calendar Events → Import Calendar File
- Accepts `.ics` (preferred) or `.csv` (`title,date,time,category,description`).
- Preview then merge into the same events store used by the public calendar (Phase 1 `localStorage`).
- Phase 2: shared backend so imports are not device-local.

## Newsletter builder

- **Where:** Manager Portal → Newsletter Builder
- Compose from selected events + site content; preview; download/copy email-ready HTML or plain text.
- No hardcoded officer emails — stays transferable with the rest of the admin model.

## Newsletter signup list (durable)

- **Public:** Home page → **Join the Newsletter** → `POST /api/newsletter`
- **Admin:** Manager Portal → **Newsletter List** (list, remove, export CSV)
- **Production store:** Vercel KV (`KV_REST_API_URL`, `KV_REST_API_TOKEN`) — create/link KV in the Vercel project dashboard
- **Admin auth:** `NEWSLETTER_ADMIN_TOKEN` in Vercel env; enter the same value once in the Manager “List access token” field (browser-local only)
- **Local preview:** when KV is unset, uses `.data/newsletter-subscribers.json` and default token `local-dev-token`
- **Phase 2:** Replace browser token entry with real manager auth; optional Postgres if the list outgrows KV JSON

Never paste API tokens into chat. Set them only in Vercel → Environment Variables.

## Manager access

- **Phase 1:** Demo / local login only — fine for preview, **not** production security. Treat `kb@krisbabler.com` and `hopkinsvfw@gmail.com` as documented admin contacts.
- **Phase 2:** Restrict managers via auth provider or an env-driven allowlist (e.g. same addresses as alert recipients) configured in the host dashboard; do not hardcode officer emails in the repo beyond documented defaults.

## Domains

- **Now:** `*.vercel.app`
- **Later:** `hopkinsvfw.org` — add domain in Vercel, create registrar DNS records Vercel provides, verify TLS, then update Facebook “Website” link.
