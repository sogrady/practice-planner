// One-time setup for your own deployment. Safe to re-run: it reuses resources that already exist.
//
//   npm run setup                                    create the D1 database + R2 bucket, write wrangler.local.jsonc
//   npm run setup -- --team-domain myteam.cloudflareaccess.com --aud <AUD tag>   add the Access values
//   npm run setup -- --domain practice.example.com   serve from your own domain instead of workers.dev
//
// Needs `npx wrangler login` first.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const LOCAL = "wrangler.local.jsonc";
const DB_NAME = "practice-planner";
const BUCKET = "practice-planner-images";

const opts = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const m = argv[i].match(/^--([a-z-]+)(?:=(.*))?$/);
  if (!m || !["team-domain", "aud", "domain"].includes(m[1])) fail(`Unknown argument: ${argv[i]}`);
  opts[m[1]] = m[2] ?? argv[++i];
  if (!opts[m[1]]) fail(`--${m[1]} needs a value`);
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

// Check values before touching Cloudflare
const host = (v) => v?.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const team = host(opts["team-domain"]);
const domain = host(opts.domain);
if (team && !team.endsWith(".cloudflareaccess.com")) fail(`--team-domain should look like myteam.cloudflareaccess.com (got ${team})`);
if (opts.aud && !/^[0-9a-f]{64}$/.test(opts.aud)) fail("--aud should be the 64-character Application Audience (AUD) tag");

const wrangler = (...args) =>
  execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });

// Replace the value of `"key": "..."` in the JSONC text, keeping comments and layout
const setString = (text, key, value) => text.replace(new RegExp(`("${key}"\\s*:\\s*)"[^"]*"`), `$1"${value}"`);

if (!existsSync(LOCAL)) {
  copyFileSync("wrangler.jsonc", LOCAL);
  console.log(`Created ${LOCAL} from the template`);
}
let config = readFileSync(LOCAL, "utf8");

// D1 database: reuse it if it exists, otherwise create it
if (config.includes("REPLACE_WITH_DATABASE_ID")) {
  const find = () => JSON.parse(wrangler("d1", "list", "--json")).find((d) => d.name === DB_NAME)?.uuid;
  let id;
  try {
    id = find();
  } catch (e) {
    fail(`Couldn't list D1 databases. Have you run \`npx wrangler login\`?\n${e.stderr || e.message}`);
  }
  if (!id) {
    console.log(`Creating D1 database ${DB_NAME}...`);
    wrangler("d1", "create", DB_NAME);
    id = find();
  }
  if (!id) fail("Created the database but couldn't read back its ID. Run `npx wrangler d1 list` and paste it into " + LOCAL);
  config = setString(config, "database_id", id);
  console.log(`Database: ${DB_NAME} (${id})`);
}

// R2 bucket for drill images
try {
  wrangler("r2", "bucket", "create", BUCKET);
  console.log(`Created R2 bucket ${BUCKET}`);
} catch (e) {
  const out = `${e.stdout}${e.stderr}`;
  if (!/already exists|already own/i.test(out)) fail(`Couldn't create R2 bucket ${BUCKET}:\n${out}`);
  console.log(`R2 bucket: ${BUCKET} (already exists)`);
}

if (team) config = setString(config, "ACCESS_TEAM_DOMAIN", team);
if (opts.aud) config = setString(config, "ACCESS_AUD", opts.aud);
if (domain) {
  const route = `"routes": [{ "pattern": "${domain}", "custom_domain": true }],`;
  config = /^\s*(\/\/\s*)?"routes":.*$/m.test(config)
    ? config.replace(/^(\s*)(\/\/\s*)?"routes":.*$/m, `$1${route}`)
    : config.replace(/^(\s*)"workers_dev"/m, `$1${route}\n$1"workers_dev"`);
  config = config.replace(/"workers_dev":\s*true/, '"workers_dev": false');
}

writeFileSync(LOCAL, config);

const todo = [];
if (config.includes("REPLACE_WITH_TEAM_DOMAIN") || config.includes("REPLACE_WITH_ACCESS_AUD"))
  todo.push("Set up Cloudflare Access (README step 3), then run: npm run setup -- --team-domain <team>.cloudflareaccess.com --aud <AUD tag>");
todo.push("npm run db:migrate", "npm run deploy");
console.log(`\nWrote ${LOCAL}. Next:\n${todo.map((t, i) => `  ${i + 1}. ${t}`).join("\n")}`);
