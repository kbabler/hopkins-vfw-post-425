# Hopkins VFW Post 425 Website

Public site for Hopkins, MN VFW Post 425 with hall rental / membership inquiry email alerts.

Visual identity follows **VFW Organizational Brand Guidelines v2 (2018)** — see Project plan:
`/cursor/stores/self/docs/vfw-site-plan.md` and `/cursor/stores/self/docs/VFWStyleGuide.pdf`.

## Stack

- Static site in `public/`
- Vercel serverless `api/notify.js` (Resend)
- Local preview: `npm run dev` → http://127.0.0.1:4173
- Target host: **Vercel** (`*.vercel.app` now; `hopkinsvfw.org` later)

## Brand assets

Official Post 425 logos (from `https://www.vfw.org/logos/Post425`) live in `public/assets/logos/`.
Do not recreate or recolor the logo. Use white mono on dark backgrounds; full-color on light.

Facebook (locked): https://www.facebook.com/HopkinsVFWPost

## Environment (secrets stay in the host dashboard)

Copy `.env.example` → `.env.local` for local smoke tests only (gitignored), **or** set in Vercel:

| Variable | Purpose | Example / default |
|----------|---------|-------------------|
| `RESEND_API_KEY` | Send inquiry emails | *(set in Vercel only)* |
| `POST_ALERT_EMAIL` | Primary inbox (comma-separated OK) | `kb@krisbabler.com` |
| `POST_ALERT_ADDITIONAL_EMAILS` | Extra admin inboxes | `hopkinsvfw@gmail.com` |
| `RESEND_FROM_EMAIL` | Verified From header | `Post 425 Website <onboarding@resend.dev>` |

If `RESEND_API_KEY` is unset, `/api/notify` returns `{ ok: true, skipped: true, recipients: [...] }`.

**Never commit real keys. Never paste API keys into chat.**

### Change alert emails / admin ownership without code changes

1. Open **Vercel → Project → Settings → Environment Variables**.
2. Edit `POST_ALERT_EMAIL` and/or `POST_ALERT_ADDITIONAL_EMAILS` (comma-separated for multiple).
3. Optionally update `RESEND_FROM_EMAIL` / rotate `RESEND_API_KEY`.
4. Redeploy so `/api/notify` picks up the new values.

See `docs/operations.md` for examples. Current documented admins: `kb@krisbabler.com`, `hopkinsvfw@gmail.com`.

Public site content (Facebook URL, hours, banner, address, map pin) can also be edited in **Manager Portal → Edit Site Info & Hours** (Phase 1 stores in the browser). Manager login is demo-only until Phase 2 auth hardening.

Manager Portal also supports:

- **ICS/CSV calendar import** into the events store (Phase 1: `localStorage`)
- **Newsletter builder** from events + site content (preview, download/copy HTML, copy plain text)
- **Newsletter List** from durable `POST /api/newsletter` signups (Vercel KV in production; local `.data/` file in preview)

Default Post address: `100 Shady Oak Rd, Hopkins, MN 55343`. Hero uses a full-bleed photo rotator (`public/assets/hero/`).

Typography: **Roboto** + **PT Serif** only (VFW brand guide). Manager login lives in the footer; Facebook is a header icon linking to `https://www.facebook.com/HopkinsVFWPost`.

## Deploy to Vercel (ready checklist)

1. Create a GitHub repository and push this project root (`public/`, `api/`, `vercel.json`, etc.).
2. In Vercel: **Add New Project** → import the repo → root directory = `.` (default).
3. Framework preset: **Other** (static + serverless). Vercel serves `public/` at `/` and `api/notify` as a function.
4. Add env vars above for Production (and Preview if you want email on previews).
5. Deploy. Use the assigned `*.vercel.app` URL while building.
6. Later: attach **hopkinsvfw.org** in Vercel Domains and point DNS at Vercel (see plan cutover section). Custom domain is not required for first deploy.

## Local smoke test

```bash
npm run dev
# POST should skip without a Resend key:
curl -s -X POST http://127.0.0.1:4173/api/notify \
  -H 'Content-Type: application/json' \
  -d '{"type":"Hall Rental","name":"Test","email":"test@example.com","phone":"555"}'
```
