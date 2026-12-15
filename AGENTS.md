# Agent guide: Practice Planner

A youth sports practice planner that runs on Cloudflare: one Worker (Hono API + static assets in `public/`), D1 for data, R2 for images, and Cloudflare Access for sign-in. See [README.md](README.md) for features and layout.

## Setting up a new deployment

The usual request is "set this up for my team". Each team deploys its own copy into its own Cloudflare account. Follow these steps in order. Steps marked **[human]** need the person; tell them exactly what to do, and wait.

1. **Check prerequisites.** Run `node --version` (need 20+). Ask whether they have a Cloudflare account; if not, they create one at dash.cloudflare.com (free plan). **[human]**
2. `npm install`
3. `npx wrangler login`. This opens a browser for them to approve. **[human]** Confirm with `npx wrangler whoami`.
4. `npm run setup`. Creates the D1 database `practice-planner` and R2 bucket `practice-planner-images` (or reuses them if they already exist), and writes `wrangler.local.jsonc`.
5. `npm run db:migrate`
6. Ask whether they want to use their own domain. Only if yes and the domain is already a zone in their Cloudflare account: `npm run setup -- --domain <hostname>`.
7. `npm run deploy`. Note the URL it prints; that hostname is what Access protects.
8. **Cloudflare Access [human].** Walk them through README "3. Set up Cloudflare Access" one step at a time, filling in their actual hostname. Ask for the list of coach emails to put in the Allow policy if they haven't decided. Collect two values from them: the team domain (`<team>.cloudflareaccess.com`) and the first application's AUD tag (64 hex characters).
9. `npm run setup -- --team-domain <team domain> --aud <AUD tag>`, then `npm run deploy`.
10. **Verify** with them (README "4. Check it"): the sign-in page appears, `/api/me` shows their email, and a share link opens in a private window without sign-in.

Their deployment's values live only in `wrangler.local.jsonc` (git-ignored). Never write real values into `wrangler.jsonc`; it's the template everyone shares. All npm scripts go through `scripts/wrangler.mjs`, which adds `-c wrangler.local.jsonc` automatically, so run `npm run …` rather than bare `npx wrangler` for deploys and migrations. For other wrangler commands, pass `-c wrangler.local.jsonc` yourself.

## Troubleshooting

- **401 / "Unauthorized" after signing in**: the AUD tag or team domain doesn't match. Re-copy both from the dashboard (the AUD comes from the Allow application, not the Bypass one), re-run step 9.
- **"Cloudflare Access is not configured"**: the vars are empty; run step 9.
- **Share link asks parents to sign in**: the Bypass application is missing a path, or is on a different hostname from the app.
- **"No database configured yet"**: `npm run setup` hasn't run, or `wrangler.local.jsonc` was deleted. Re-running setup reuses the existing database.
- **Custom domain deploy fails**: the domain must be an active zone in the same Cloudflare account.

## Working on the code

- `npm run dev` serves on http://localhost:8787. Copy `.dev.vars.example` to `.dev.vars` first; `DEV_AUTH_EMAIL` skips Access on localhost only. Run `npm run db:migrate:local` once.
- `npm run typecheck` after changing `src/index.ts`.
- Schema changes go in a new numbered file in `migrations/`. Never edit or delete an existing migration; deployed databases have already applied them.
- Never commit `.dev.vars`, `wrangler.local.jsonc` or database dumps (`*.sql` outside `migrations/`). The roster contains parents' email addresses.
