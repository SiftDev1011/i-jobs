# i-jobs web app

The i-jobs site: the landing page, job search, joining a community, and (next) the member,
community spaces, the Owner Studio, employer pages and the Master Workplace. Next.js 15 (App Router), React 19, TypeScript, CSS modules.

## How it talks to the engine

The browser never calls the engine and never sees a token or site key.

- **Pages and server actions** call the engine with `engine()` from `src/lib/engine.ts`. It's typed
  from `api/openapi.yaml`, so a renamed field breaks the build rather than the page. After changing
  the spec, run `npm run api:types`.
- **Sessions** are two httpOnly cookies: `ij_at` (access token, 15 minutes) and `ij_rt` (refresh
  token, 30 days).
- **Middleware** swaps the refresh token for new tokens shortly before the access token runs out.
  The engine gives the same new tokens to parallel requests for 20 seconds, so several tabs
  loading at once don't sign the person out.
- **Texts are optional:** pages ask the engine's `GET /v1/features` (kept for a minute) and hide
  phone sign-in, phone invites and free weeks when the engine runs with `SMS_DRIVER=none`.
- **Signed out:** visiting any `/app` page without a session goes to `/sign-in?next=<that page>`,
  and back there after signing in.
- **Behind a proxy (GitHub Codespaces):** forms need the browser's address allowed with
  `SERVER_ACTIONS_ALLOWED_ORIGINS` (the Codespace setup in `.devcontainer/` sets it; leave it unset in
  production). Redirects are relative, so they work whatever address the browser uses.
- **Lost sessions:** if the engine says a session ended (`must()` sees `session_ended`,
  `token_invalid` and similar), the person is sent to `/sign-in`.
- **Long forms keep what was typed** when the engine refuses them: React clears a form given
  `action={…}` after every submit, so long forms use `onSubmit={keepTyped(act)}` from
  `src/lib/keep-typed.ts` instead (Master job posts, owner applications, employer job posts, free access).
- **Rate limits:** the person's IP is passed on as `X-Forwarded-For`, so the engine's rate limits
  count per person, not per server. The engine must run with `TRUST_PROXY=true`, which is the
  default.

## Pages

**Public**

| Path | What it does |
|---|---|
| `/` | The landing page. The job wall shows real job finds (`GET /job-finds`). In development it falls back to sample cards; production never does. |
| `/jobs`, `/jobs/[id]` | Job search with filters: 100 jobs at a time, "More jobs" then endless scroll. The job page: logo, key facts (pay, type, posted, closes), skills, the description in sections, apply box with a safety note, and recommended jobs |
| `/communities` | Find a verified community. Each result opens its join page. |
| `/help` | Search the help articles |
| `/sign-in` | Email or phone, then a 6-digit code. Records agreement to the terms and privacy notice. |
| `/join/[code]` | The join page for an invite code or link slug, then `POST /join` |
| `/link/[token]` | A partner site asks to link accounts; the member agrees or says no |
| `/owners/apply` | What running a community means, then the owner application (signed in). Sends identity, payout bank, group links and price; lands on the new community's Owner Studio. |
| `/employers` | What hiring on i-jobs means and the three checks; starts at `/app/employer` |
| `/about`, `/privacy`, `/terms` | Rendered from `content/*.md`. **Replace `privacy.md` and `terms.md` with your own lawyer-reviewed text**; a `> DRAFT:` line shows a yellow notice until you remove it. Keep the `{#owners}` and `{#employers}` anchors. |
| `/demo/[token]` | An owner's demo tour link: a read-only member view with sample data, for a day |
| `/payments/[id]` | Where Paga sends the payer back. Waits for the webhook, then says what's next (membership or Selar codes). |
| `/demo-pay/[id]` | Development and demos only: stands in for Paga's checkout when the engine runs fake payments (`demo_payments` in `/v1/features`). A 404 everywhere else. |
| `/owner` | Redirects to `/studio` (emails link here) |

**Members (`/app`, signed in).** A sidebar on desktop; on phones, a top bar and bottom tabs.

| Path | What it does |
|---|---|
| `/app` | Set-up checklist (join → pay or free week → CV → check profile → autopilot), totals, new matches, latest applications, memberships. Also the parent approval form for 13–17s. |
| `/app/membership/[id]` | Pay through Paga, or (when texts are on) start the free week with a code texted to the member's phone |
| `/app/profile/cv` | Asks for CV-reading consent, uploads the CV straight to storage with the signed link, then waits for the profile |
| `/app/profile` | Profile strength and tips; edit everything (experience and education lists too); "It's accurate" |
| `/app/autopilot` | On/off (asks for the "send in my name" consent), lowest match, regions, kinds of work, lowest pay, daily cap, pause |
| `/app/matches` | New, saved and seen matches, with reasons and skill gaps (linked to free courses); save or hide |
| `/app/queue` | Matches autopilot can't send, with the reason and any warning |
| `/app/jobs/[id]` | The job, the apply pack (drafted answers to copy, the employer's page, "I've applied"), and reporting a job |
| `/app/applications`, `/[id]` | Totals and filters; the exact email sent, the history, cancel before it's sent, "Did you hear back?" |
| `/app/notifications` | Notices, linked to what they're about; mark all read |
| `/app/help`, `/help/tickets/[id]` | Ask (FAQ first, then the assistant, then a person); conversations with the team |
| `/app/settings` | Name, the member's i-jobs address, each consent as a switch, data requests (copy, correct, review, delete) |

**Community spaces (`/community/[slug]`).** Each community's branded home: its cover picture, logo,
colour (`lib/brand.ts` keeps text readable whatever colour is chosen), tagline and about. Anyone can
look; prices never show here. Signed-in people get a switcher between their communities.

| Path | Members and the owner | Everyone else |
|---|---|---|
| `/community/[slug]` | The owner's welcome, the pinned update, jobs picked by the owner (with their note), what's new, links to matches, queue, applications and CV | The about, what members get, 6 jobs from the feed, Join (to `/join/[slug]`) and Sign in |
| `…/jobs` | The whole feed the owner shaped, picks first, with search and more pages | The same 6 jobs and Join |
| `…/jobs/[id]` | The job with the owner's note, the apply panel, report, similar jobs, all inside the space | Redirects to the public job page |
| `…/updates` | Every update, pinned first (announcement notifications link here) | Back to the space home |

The member app's sidebar (and the phone "More" sheet) lists the member's communities; each active
membership on `/app` has "Open space". `/communities` lists communities with their logos and taglines
and links to their spaces.

**The Owner Studio (`/studio`).** For community owners (the sidebar's "Owner Studio"). One community
opens straight away; several get a list. Each community's Studio (`/studio/[slug]`) has its own frame
in the community's colours. Old `/app/owner/<id>/...` links redirect here.

| Path | What it does |
|---|---|
| `/studio/[slug]` | Review status notices, join link, invite code and space link to copy, the member funnel (each step links to those members), interviews landed, demo tour links (2 per community), strikes with a one-time appeal |
| `…/brand` | Look and feel: cover photo (up to 5 MB) and logo (up to 2 MB), uploaded straight to storage and checked by the engine; colour (8 suggestions or any colour, with advice when it's very light); tagline, about, and the welcome message for members; a live preview |
| `…/feed` | Job feed: the focus (kinds of work, countries, job types, words to include or leave out), the feed members see now with Pin (with a note) and Hide on each job, search every job to pin, pinned (up to 12) and hidden lists |
| `…/updates` | Post an update (members get a notification; one can be pinned; up to 10 a day), edit, pin or unpin, delete |
| `…/jobs` | Post a job: paste it from the chat; check and publish what the AI made of it; renew; the page refreshes itself while a post is being read |
| `…/members` | First names only, membership, progress, dates; let in or decline (if approval is on); remind people who are stuck |
| `…/invites` | Paste up to 500 emails or numbers (local numbers become +234); what was sent and who joined |
| `…/free-access` | Ask i-jobs for free days for members: how many days, members waiting to pay and/or people who join until a date, at most how many people, and why; past requests with what i-jobs decided and how many people have had it; withdraw a waiting request |
| `…/earnings` | Balance, on hold, next payout date, payout history |
| `…/codes` | Buy Selar codes (pays through Paga) and download each paid batch as a CSV (`/app/owner/batches/[id]/csv`) |
| `…/settings` | Description, price and period, free week (when texts are on), approval |

**Employers (`/app/employer`).** Shown when `me.is_employer`; anyone can start from `/employers`.

| Path | What it does |
|---|---|
| `/app/employer` | Company and work email, then the 6-digit code; lists your companies (one company opens straight away) |
| `/app/employer/verify` | Add another company |
| `/app/employer/[id]` | The three checks, posted jobs with applicant counts, Greenhouse/Lever/Ashby connections |
| `/app/employer/[id]/post` | Post a job: who can apply, pay, skills, apply by email through i-jobs or on your own careers page, closing date, applicant cap |

**The Master Workplace (`/master`).** The i-jobs team's own workspace, with its own design: a dark
sidebar of the areas each person can open, and an "Open i-jobs" button back to the site. Staff
only (everyone else gets a 404); signed-out visitors go to sign-in first. The master can open
everything; staff see the areas their ticked permissions open (`master/(work)/_parts/areas.ts`);
the engine enforces the same rules. Old `/app/admin/...` links redirect here.

| Path | Permission | What it does |
|---|---|---|
| `/master` | analytics | Overview: headline figures with the period before (7 days, 30 days, 90 days, 12 months), what's waiting right now, Chart.js charts (money in split into i-jobs' share and owners' share, growth, applications, new jobs, AI use, failed payments, registration codes used), each with a table view, breakdowns and the biggest communities |
| `/master/review` | moderation, communities | The review queue: jobs (approve, remove, remove as scam with an optional strike, escalate), new communities (approve, ask for more, reject; ban with communities), strike appeals, employers. Also: take down any live job |
| `/master/communities`, `/[id]` | communities, moderation, payouts (list also codes) | Every community with owner, status, members and money; the detail page has members by status, recent payments, approve and ban |
| `/master/jobs`, `/new`, `/[id]` | moderation | Jobs i-jobs posts itself: a form (title, company, description, who can apply, kind of job, area of work, apply link or email, pay, deadline, skills); live at once everywhere for 30 days with no review; a post the scam check flags needs a tick to confirm; edit, renew, take down; list with how many were matched and applied |
| `/master/free-access`, `/[id]` | communities | Owners' requests for free days, waiting first: approve (with an optional note) or turn down (with a reason sent to the owner); revoke approved free access for everyone or for one person; who each request covers |
| `/master/people` | support, privacy | Find someone by name, email, phone or id: their communities, sites and flags |
| `/master/support`, `/[id]` | support | Tickets oldest first; reply and resolve |
| `/master/data-requests` | privacy | Open requests; stop a deletion in its 48 hours; close corrections and reviews |
| `/master/payments` | payouts | Every Paga checkout with status filters and search |
| `/master/payouts` | payouts | Release once the hold has passed, then mark paid with the bank reference |
| `/master/codes`, `/[id]` | codes | Registration codes: the on/off switch (only the master changes it), make one code or a batch (for one community or any, uses, expiry, label), list and filter, switch codes off and on, who used each |
| `/master/sources`, `/master/ai-budget` | sources | Job sources' health and rules; today's AI tokens |
| `/master/team` | master | Invite staff by email with ticked permissions, change permissions, remove, cancel invitations |
| `/master/activity` | master | Everything staff did, newest first |
| `/master/settings` | master | Platform switches (registration codes) |
| `/master/invite/[token]` | any signed-in person | Accept an invitation (must be signed in with the invited email) |

Times are shown in Lagos time. Pages that need an active membership show a short explanation
instead of an error when the member isn't in yet (`_ui/gate.tsx`).

## Run it locally

```bash
# 1. The engine on :3000 with the dev database (see the root README), plus demo data:
psql "$DATABASE_ADMIN_URL" -f db/seeds/dev/demo.sql    # demo owner, 2 communities (LTH-2048, GJA-1100), 20 jobs, a staff admin
# 2. The web app on :3001
cp apps/web/.env.example apps/web/.env.local
npm run dev -w @ijobs/web
```

Demo accounts: `owner@demo.ijobs.example` (runs both communities) and `staff@demo.ijobs.example`
(admin). Any other email signs up as a new member.

Sign-in codes appear in the engine's log when `MAIL_DRIVER=console`. Texted codes (free week)
appear there too when `SMS_DRIVER=console`. With `PAGA_DRIVER=fake`, paying goes to a fake
checkout address.

To try CV uploads locally, run the engine with `STORAGE_DRIVER=local` (and optionally
`STORAGE_DIR`). Files then go to a folder that the API and the worker share, through signed
`/v1/dev/files` links that work like R2's. Reading a CV needs `GROQ_API_KEY` on the worker.

## Deploying (Vercel)

- Set the project root to `apps/web`.
- Set `ENGINE_URL` (the engine's public URL behind Cloudflare Tunnel) and `PUBLIC_APP_URL`.
- Add the site's address to the engine's `CORS_ORIGINS`. The browser doesn't call the engine
  today, but partner sites may.
- Image optimisation is off (`images.unoptimized`), so the server never runs sharp.

## Tests

`npm test -w @ijobs/web` runs the unit tests (formatting, session helpers, the content-page
renderer). `npm run e2e -w @ijobs/web` runs 45 browser tests against a real engine, Postgres and
Redis: every kind of user, start to finish, plus phone widths. See `e2e/README.md`.
