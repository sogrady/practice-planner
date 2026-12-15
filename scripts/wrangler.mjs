// Runs wrangler against wrangler.local.jsonc (your deployment's values) when it exists,
// falling back to the committed template. Usage: node scripts/wrangler.mjs <wrangler args...>
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const local = existsSync("wrangler.local.jsonc");
if (local && !args.some((a) => a === "-c" || a === "--config" || a.startsWith("--config="))) {
  args.push("-c", "wrangler.local.jsonc");
}

// Anything that touches Cloudflare needs real values, not the template's placeholders
if (args[0] === "deploy" || args.includes("--remote")) {
  const config = readFileSync(local ? "wrangler.local.jsonc" : "wrangler.jsonc", "utf8");
  if (config.includes("REPLACE_WITH_DATABASE_ID")) {
    console.error("No database configured yet. Run `npm run setup` first (see README).");
    process.exit(1);
  }
  if (args[0] === "deploy" && /REPLACE_WITH_(TEAM_DOMAIN|ACCESS_AUD)/.test(config)) {
    console.warn("Note: Cloudflare Access isn't configured yet, so the app will refuse every sign-in until you finish README step 3.\n");
  }
}

const res = spawnSync("npx", ["wrangler", ...args], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(res.status ?? 1);
