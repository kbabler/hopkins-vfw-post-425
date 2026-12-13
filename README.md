# Hopkins VFW Post 425 Website

Public site for Hopkins, MN VFW Post 425 with hall rental / membership inquiry email alerts.

Visual identity follows **VFW Organizational Brand Guidelines v2 (2018)** — see Project plan:
`/cursor/stores/self/docs/vfw-site-plan.md` and `/cursor/stores/self/docs/VFWStyleGuide.pdf`.

## Stack

- Static site in `public/`
- Vercel serverless `api/notify.js` (Resend), `api/newsletter.js`, `api/events.js` (shared calendar + ICS)
- Local preview: `npm run dev` → http://127.0.0.1:4173
- Target host: **Vercel** (`*.vercel.app` now; `vfwpost425.org` later)

## Brand assets

Official Post 425 logos (from `https://www.vfw.org/logos/Post425`) live in `public/assets/logos/`.
Do not recreate or recolor the logo. Use white mono on dark backgrounds; full-color on light.

Facebook (locked): https://www.facebook.com/HopkinsVFWPost

## Environment (secrets stay in the host dashboard)

Copy `.env.example` → `.env.local` for local smoke tests only (gitignored), **or** set in Vercel:

| Variable | Purpose | Example / default |
|----------|---------|-------------------|
| `RESEND_API_KEY` | Send inquiry emails | *(set in Vercel only)* |
| `POST_ALERT_EMAIL` | Primary inbox (comma-separated OK) | `hopkinsvfw@gmail.com` |
| `POST_ALERT_ADDITIONAL_EMAILS` | Extra admin inboxes | none |
| `POST_ALERT_HALL_RENTAL` / `POST_ALERT_MEMBERSHIP` | Optional per-type lists, used only when nobody on the roster is checked for that form | fall back to the global lists |
| `POST_ALERT_NEWSLETTER` | Optional signup alert | unset = no email |
| `POST_ALERT_ALWAYS` | Optional extra on every send | none |
| `RESEND_FROM_EMAIL` | Verified From header. Member sends wait until this is not `onboarding@resend.dev` | `Post 425 Website <onboarding@resend.dev>` |
| `SITE_PUBLIC_URL` | Origin for logo and unsubscribe links in mail | unset uses the request host |
| `BLOB_READ_WRITE_TOKEN` | Newsletter photos on Vercel Blob | local preview uses `public/uploads/newsletter/` |
| `SITE_ADMIN_TOKEN` | Break-glass bearer; also signs login sessions when set | falls back to `NEWSLETTER_ADMIN_TOKEN`; local default `local-dev-token` |
| `MANAGER_LOGIN_PASSWORD` | Optional replacement for the built-in Manager Portal password | unset uses the password built into the app |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Newsletter list and calendar | Vercel KV |
| `NOTIFY_RATE_LIMIT_PER_IP` | Form POSTs per hour per IP | 30 |

If `RESEND_API_KEY` is unset, `/api/notify` returns `{ ok: true, skipped: true, recipients: [...] }`.

Hall rental and membership use their own recipient lists when those env vars are set. See `docs/operations.md`.

**Never commit real keys. Never paste API keys into chat.**

### Change alert emails / admin ownership without code changes

1. Open **Vercel → Project → Settings → Environment Variables**.
2. Edit `POST_ALERT_EMAIL` and/or `POST_ALERT_ADDITIONAL_EMAILS` (comma-separated for multiple).
3. Optionally update `RESEND_FROM_EMAIL` / rotate `RESEND_API_KEY`.
4. Redeploy so `/api/notify` picks up the new values.

See `docs/operations.md` for examples. Current documented admin: `hopkinsvfw@gmail.com`.

Public site content (Facebook URL, hours, banner, address, map pin) can also be edited in **Manager Portal → Edit Site Info & Hours** (still stored in the browser). Officers sign in with email and the built-in Post password. God mode is `kbabler@gmail.com`. Commander, adjutant, and god mode assign roster roles and use the newsletter. The bar manager can edit the calendar, inquiries, and site info. Roster & Roles can add more roles, choose their capabilities, set @vfwpost425.org aliases that forward to each officer, and choose who receives hall rental and membership form alerts. See `docs/operations.md`.

Manager Portal also supports:

- **Shared calendar** (`GET /api/events`, subscribe at `/api/events.ics`) with ICS/CSV import
- **Newsletter composer** (subject, preheader, Markdown, event cards, photo upload, live preview, test send, and send-next-80)
- **Newsletter List** with CSV import/export and one-click unsubscribe (Vercel KV in production; local `.data/` file in preview)

Below the calendar, a short biography of Corporal George R. Wolff sits beside the Facebook Page timeline. Photos and short-term announcements live in that feed. If the box is blank, check that the Facebook Page is public and allows embeds.

Default Post address: `100 Shady Oak Rd, Hopkins, MN 55343`. Hero uses a full-bleed photo rotator (`public/assets/hero/`).

Typography: **Roboto** + **PT Serif** only (VFW brand guide). Manager login lives in the footer; Facebook is a header icon linking to `https://www.facebook.com/HopkinsVFWPost`.

## Deploy to Vercel (ready checklist)

1. Create a GitHub repository and push this project root (`public/`, `api/`, `vercel.json`, etc.).
2. In Vercel: **Add New Project** → import the repo → root directory = `.` (default).
3. Framework preset: **Other** (static + serverless). Vercel serves `public/` at `/` and `api/*` as functions. `/api/events.ics` rewrites to `/api/events-ics`.
4. Add env vars above for Production (and Preview if you want email on previews).
5. Deploy. Use the assigned `*.vercel.app` URL while building.
6. Later: attach **vfwpost425.org** in Vercel Domains and point DNS at Vercel (see `docs/operations.md`). Do not move apex mail MX off Gmail. Custom domain is not required for first deploy.

## Local smoke test

```bash
npm run dev
# POST should skip without a Resend key:
curl -s -X POST http://127.0.0.1:4173/api/notify \
  -H 'Content-Type: application/json' \
  -d '{"type":"Hall Rental","name":"Test","email":"test@example.com","phone":"555"}'
```
