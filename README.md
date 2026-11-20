# Practice Planner

Plan youth practices on a timeline, reuse drills week to week, and share a read-only link or print to PDF.

Runs entirely on Cloudflare: one Worker (Hono API + static assets), D1 for plans, the drill library and team contacts, R2 for images, and Cloudflare Access for sign-in.

## Features

- **Plans**: title, team, date, start and end time. Each activity's clock time is computed automatically, and a time bar shows how much time is still open or how far over you are.
- **Activities**: name, minutes (stepper), description, and an optional diagram or photo. Drag to reorder (works on touch), and duplicate or delete individual activities. There's a one-click "Water break" option.
- **Drill library**: reusable drills with default minutes, tags, description and image. Drag a drill into a plan or tap +. Adding a drill to a plan makes a *copy*, so you can tweak it for that day without changing the original. The bookmark icon on a plan activity saves it to the library, or pushes your edits back to the library drill it came from.
- **Reuse a plan**: "Reuse" (on the list) or "Reuse as new plan" (in the editor) copies a whole practice so you can remix it for next week.
- **Share**: create a read-only link (`/p/<random-id>`) for assistant coaches and parents. It always shows the latest version, and you can turn it off or regenerate it at any time.
- **PDF**: Print / Save as PDF from the print view or the shared page. It uses a print stylesheet sized for US Letter.
- **Contacts**: the team roster with player, grade (K–12), parent, and one or more email addresses per player. "Copy all emails" and "Email all (BCC)" use each address once, even when siblings share a parent. Print / PDF gives a one-page contact sheet. Only signed-in coaches can see it, and it's never included in shared links.
- **Auth**: Cloudflare Access handles sign-in (email one-time code, Google, etc.), and the Worker also verifies the Access JWT on every API call. Any coach you allow in the Access policy shares the same plans, library and roster. Shared pages and images are public, but their URLs are unguessable.

## Deploy

```bash
npm install
npx wrangler login

# 1. Create the database, then paste the database_id into wrangler.jsonc
npx wrangler d1 create practice-planner

# 2. Create the image bucket
npx wrangler r2 bucket create practice-planner-images

# 3. Apply the schema
npm run db:migrate

# 4. Ship it
npm run deploy
```

### Set up Cloudflare Access

The API refuses every request until this is done, and it fails closed if the two vars are missing.

1. In the dashboard, go to **Zero Trust → Access → Applications → Add an application → Self-hosted**.
2. Set the domain to your app's hostname (for example `practice-planner.<you>.workers.dev`, or your custom domain) with no path. Add an **Allow** policy that lists the coaches' emails, and pick a login method (One-time PIN works without any other setup).
3. Add a second self-hosted application on the same hostname with a **Bypass** policy (Include: Everyone) covering the public paths, so share links work for parents: `p/*`, `api/share/*`, `img/*`, `app.js`, `app.css`, `vendor/*`.
4. Copy the first application's **Application Audience (AUD) tag**, and your team domain (Zero Trust → Settings → Custom Pages, e.g. `myteam.cloudflareaccess.com`), into `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc`, then run `npm run deploy` again.

To use your own domain, add a custom domain to the `practice-planner` Worker in the dashboard, or add `"routes": [{ "pattern": "practice.example.com", "custom_domain": true }]` to `wrangler.jsonc`. Point the Access applications at that hostname too.

## Local development

```bash
cp .dev.vars.example .dev.vars   # DEV_AUTH_EMAIL skips Access, on localhost only
npm run db:migrate:local
npm run dev                      # http://localhost:8787
```

## Layout

```
src/index.ts            Worker: Access auth, plans, activities, roster, share, image upload/serve
migrations/0001_init.sql   Plans and drill library
migrations/0002_roster.sql Players
migrations/0003_contacts.sql (unused; superseded by 0004)
migrations/0004_roster_contacts.sql Parent + emails on each player
public/index.html       SPA shell
public/app.js           UI (vanilla JS + SortableJS)
public/app.css          Styles, including print + mobile
```

## Notes and possible next steps

- Images are downscaled in the browser (max 1600px, JPEG) before upload. Deleting a drill doesn't delete its image from R2, because other plans may still use it.
- Plan activities are stored as a JSON array on the plan row. Plans keep their own snapshot of each drill, so editing the library never changes past practices.
- Ideas for later: separate workspaces per coach or team (an `owner` column keyed on the Access email), attendance on the roster, server-generated PDFs via Browser Rendering, and plan templates by season.
