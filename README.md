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

## Deploy your own copy

Each team runs its own copy in its own Cloudflare account, so your plans and your roster's parent emails stay with you. Everyone you let in through Access shares the same plans, drill library and roster.

**You need:** a Cloudflare account (the free plan is enough), Node.js 20 or later, and about 15 minutes. If you're using a coding agent, point it at this repo and ask it to set it up. [AGENTS.md](AGENTS.md) walks it through the steps, and it will ask you for the parts only you can do.

### 1. Create the database and image bucket

```bash
npm install
npx wrangler login     # opens a browser to sign in to Cloudflare
npm run setup          # creates the D1 database and R2 bucket, and writes wrangler.local.jsonc
npm run db:migrate     # creates the tables
```

`wrangler.local.jsonc` holds your deployment's settings and is git-ignored, so you can pull updates to this repo without conflicts. Don't edit `wrangler.jsonc`, which is the shared template. `npm run setup` is safe to re-run.

### 2. Deploy

```bash
npm run deploy
```

Wrangler prints your app's URL, `https://practice-planner.<your-subdomain>.workers.dev`. To serve it from your own domain instead (it must be a zone in the same Cloudflare account), run `npm run setup -- --domain practice.example.com` and deploy again.

Until step 3 is done, the app loads but refuses to sign anyone in. That's intentional: it fails closed.

### 3. Set up Cloudflare Access (sign-in)

This part happens in the Cloudflare dashboard.

1. Go to **Zero Trust**. The first time, Cloudflare asks you to pick a team name, which becomes your team domain (`<team>.cloudflareaccess.com`), and to choose the Free plan.
2. Go to **Access → Applications → Add an application → Self-hosted**. Set the domain to your app's hostname from step 2, with no path. Add an **Allow** policy whose Include rule lists the coaches' email addresses, and pick a login method (One-time PIN works without any other setup).
3. Add a second self-hosted application on the same hostname with a **Bypass** policy (Include: Everyone), so share links work for parents without signing in. Add one destination per public path: `p/*`, `api/share/*`, `img/*`, `app.js`, `app.css`, `vendor/*`.
4. Open the first application and copy its **Application Audience (AUD) tag**. Your team domain is under **Settings → Custom Pages**. Then run:

   ```bash
   npm run setup -- --team-domain <team>.cloudflareaccess.com --aud <AUD tag>
   npm run deploy
   ```

### 4. Check it

- Open the app URL. You should get the Access sign-in page, and after signing in, the planner.
- Visit `/api/me`. It should show your email.
- Make a plan, create a share link, and open it in a private window. It should open without asking you to sign in.

To add or remove coaches later, edit the Allow policy in Zero Trust. No redeploy needed.

### Updating

```bash
git pull
npm install
npm run db:migrate     # applies any new migrations; does nothing if there are none
npm run deploy
```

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
migrations/0003_contacts.sql (unused; superseded by 0004, kept so existing databases stay in sync)
migrations/0004_roster_contacts.sql Parent + emails on each player
public/index.html       SPA shell
public/app.js           UI (vanilla JS + SortableJS)
public/app.css          Styles, including print + mobile
scripts/setup.mjs       One-time setup: creates resources, writes wrangler.local.jsonc
scripts/wrangler.mjs    Runs wrangler with wrangler.local.jsonc when it exists
wrangler.jsonc          Config template (your values go in wrangler.local.jsonc)
```

## Notes and possible next steps

- Images are downscaled in the browser (max 1600px, JPEG) before upload. Deleting a drill doesn't delete its image from R2, because other plans may still use it.
- Plan activities are stored as a JSON array on the plan row. Plans keep their own snapshot of each drill, so editing the library never changes past practices.
- Ideas for later: separate workspaces per coach or team (an `owner` column keyed on the Access email), attendance on the roster, server-generated PDFs via Browser Rendering, and plan templates by season.

## License

MIT. See [LICENSE](LICENSE).
