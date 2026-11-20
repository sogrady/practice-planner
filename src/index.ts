import { Hono } from "hono";

type Env = {
  DB: D1Database;
  IMAGES: R2Bucket;
  ASSETS: Fetcher;
  // Cloudflare Access: your team domain (e.g. "myteam.cloudflareaccess.com") and the application's AUD tag
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  // Local dev only: skip Access and act as this email (honored only on localhost)
  DEV_AUTH_EMAIL?: string;
};

type Item = {
  id: string;
  kind: "activity" | "break";
  activityId: string | null;
  title: string;
  description: string;
  minutes: number;
  imageKey: string | null;
};

const app = new Hono<{ Bindings: Env; Variables: { email: string } }>();
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const shareToken = () => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// ---------- Auth (Cloudflare Access) ----------
// Access sits in front of the app and signs each request with a JWT. We verify it here too,
// so the API stays locked even if the Access policy is misconfigured or the workers.dev URL is hit directly.
const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

let jwks: { team: string; keys: Map<string, CryptoKey>; fetched: number } | null = null;
async function accessKey(team: string, kid: string) {
  const fresh = jwks && jwks.team === team && Date.now() - jwks.fetched < 60 * 60 * 1000;
  if (!fresh || !jwks!.keys.has(kid)) {
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error("Could not load Access signing keys");
    const { keys } = await res.json<{ keys: (JsonWebKey & { kid: string })[] }>();
    const map = new Map<string, CryptoKey>();
    for (const k of keys) map.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    jwks = { team, keys: map, fetched: Date.now() };
  }
  return jwks!.keys.get(kid);
}

async function verifyAccessJwt(token: string, env: Env): Promise<string | null> {
  const [h, p, sig] = token.split(".");
  if (!h || !p || !sig) return null;
  try {
    const header = b64json(h);
    if (header.alg !== "RS256") return null;
    const key = await accessKey(env.ACCESS_TEAM_DOMAIN, header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;
    const claims = b64json(p);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const t = Date.now() / 1000;
    if (!aud.includes(env.ACCESS_AUD) || claims.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || !(claims.exp > t) || (claims.nbf && claims.nbf > t + 60)) return null;
    return typeof claims.email === "string" ? claims.email : null;
  } catch {
    return null;
  }
}

const cookie = (header: string | undefined, name: string) =>
  header?.split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);

// Public: shared plan
app.get("/api/share/:shareId", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM plans WHERE share_id = ?").bind(c.req.param("shareId")).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  const p = toPlan(row);
  return c.json({ ...p, id: undefined, shareId: undefined });
});

// Everything else under /api requires a valid Access identity
app.use("/api/*", async (c, next) => {
  const host = new URL(c.req.url).hostname;
  if (c.env.DEV_AUTH_EMAIL && (host === "localhost" || host === "127.0.0.1")) {
    c.set("email", c.env.DEV_AUTH_EMAIL);
    return next();
  }
  if (!c.env.ACCESS_TEAM_DOMAIN || !c.env.ACCESS_AUD) return c.json({ error: "Cloudflare Access is not configured" }, 500);
  const token = c.req.header("cf-access-jwt-assertion") || cookie(c.req.header("cookie"), "CF_Authorization") || "";
  const email = token && (await verifyAccessJwt(token, c.env));
  if (!email) return c.json({ error: "Unauthorized" }, 401);
  c.set("email", email);
  await next();
});

app.get("/api/me", (c) => c.json({ email: c.get("email") }));

// ---------- Activities (library) ----------
const toActivity = (r: any) => ({
  id: r.id,
  title: r.title,
  description: r.description,
  minutes: r.minutes,
  imageKey: r.image_key,
  tags: r.tags,
  updatedAt: r.updated_at,
});

app.get("/api/activities", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM activities ORDER BY title COLLATE NOCASE").all();
  return c.json(results.map(toActivity));
});

app.post("/api/activities", async (c) => {
  const b = await c.req.json<any>();
  const id = uid();
  const t = now();
  await c.env.DB.prepare(
    "INSERT INTO activities (id,title,description,minutes,image_key,tags,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)"
  )
    .bind(id, String(b.title || "Untitled drill").slice(0, 200), String(b.description || ""), clampMin(b.minutes), b.imageKey || null, String(b.tags || ""), t, t)
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM activities WHERE id = ?").bind(id).first();
  return c.json(toActivity(row), 201);
});

app.put("/api/activities/:id", async (c) => {
  const b = await c.req.json<any>();
  const res = await c.env.DB.prepare(
    "UPDATE activities SET title=?, description=?, minutes=?, image_key=?, tags=?, updated_at=? WHERE id=?"
  )
    .bind(String(b.title || "Untitled drill").slice(0, 200), String(b.description || ""), clampMin(b.minutes), b.imageKey || null, String(b.tags || ""), now(), c.req.param("id"))
    .run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  const row = await c.env.DB.prepare("SELECT * FROM activities WHERE id = ?").bind(c.req.param("id")).first();
  return c.json(toActivity(row));
});

app.delete("/api/activities/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM activities WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---------- Plans ----------
function clampMin(v: unknown) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 240) : 10;
}

function cleanItems(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).map((i: any) => ({
    id: typeof i.id === "string" ? i.id : uid(),
    kind: i.kind === "break" ? "break" : "activity",
    activityId: typeof i.activityId === "string" ? i.activityId : null,
    title: String(i.title ?? "").slice(0, 200),
    description: String(i.description ?? ""),
    minutes: clampMin(i.minutes),
    imageKey: typeof i.imageKey === "string" ? i.imageKey : null,
  }));
}

const toPlan = (r: any) => ({
  id: r.id,
  title: r.title,
  team: r.team,
  date: r.practice_date,
  startTime: r.start_time,
  endTime: r.end_time,
  notes: r.notes,
  items: JSON.parse(r.items || "[]") as Item[],
  shareId: r.share_id,
  updatedAt: r.updated_at,
});

const timeRe = /^\d{2}:\d{2}$/;

app.get("/api/plans", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM plans ORDER BY COALESCE(practice_date, '0000') DESC, updated_at DESC"
  ).all();
  return c.json(
    results.map((r: any) => {
      const p = toPlan(r);
      return { ...p, items: undefined, itemCount: p.items.length, totalMinutes: p.items.reduce((s, i) => s + i.minutes, 0) };
    })
  );
});

app.post("/api/plans", async (c) => {
  const b = await c.req.json<any>().catch(() => ({}));
  const id = uid();
  const t = now();
  await c.env.DB.prepare(
    "INSERT INTO plans (id,title,team,practice_date,start_time,end_time,notes,items,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
  )
    .bind(
      id,
      String(b.title || "Practice"),
      String(b.team || ""),
      b.date || null,
      timeRe.test(b.startTime) ? b.startTime : "17:00",
      timeRe.test(b.endTime) ? b.endTime : "18:00",
      String(b.notes || ""),
      JSON.stringify(cleanItems(b.items)),
      t,
      t
    )
    .run();
  return c.json(toPlan(await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(id).first()), 201);
});

app.get("/api/plans/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(c.req.param("id")).first();
  return row ? c.json(toPlan(row)) : c.json({ error: "Not found" }, 404);
});

app.put("/api/plans/:id", async (c) => {
  const b = await c.req.json<any>();
  const res = await c.env.DB.prepare(
    "UPDATE plans SET title=?, team=?, practice_date=?, start_time=?, end_time=?, notes=?, items=?, updated_at=? WHERE id=?"
  )
    .bind(
      String(b.title || "Practice"),
      String(b.team || ""),
      b.date || null,
      timeRe.test(b.startTime) ? b.startTime : "17:00",
      timeRe.test(b.endTime) ? b.endTime : "18:00",
      String(b.notes || ""),
      JSON.stringify(cleanItems(b.items)),
      now(),
      c.req.param("id")
    )
    .run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json(toPlan(await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(c.req.param("id")).first()));
});

app.delete("/api/plans/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM plans WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// Copy a plan (e.g. reuse last week's plan for next week)
app.post("/api/plans/:id/duplicate", async (c) => {
  const src = await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(c.req.param("id")).first<any>();
  if (!src) return c.json({ error: "Not found" }, 404);
  const b = await c.req.json<any>().catch(() => ({}));
  const id = uid();
  const t = now();
  const items = (JSON.parse(src.items) as Item[]).map((i) => ({ ...i, id: uid() }));
  await c.env.DB.prepare(
    "INSERT INTO plans (id,title,team,practice_date,start_time,end_time,notes,items,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
  )
    .bind(id, b.title || `${src.title} (copy)`, src.team, b.date ?? null, src.start_time, src.end_time, src.notes, JSON.stringify(items), t, t)
    .run();
  return c.json(toPlan(await c.env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(id).first()), 201);
});

// Create (or rotate) a public share link
app.post("/api/plans/:id/share", async (c) => {
  const token = shareToken();
  const res = await c.env.DB.prepare("UPDATE plans SET share_id = ? WHERE id = ?").bind(token, c.req.param("id")).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json({ shareId: token });
});

app.delete("/api/plans/:id/share", async (c) => {
  await c.env.DB.prepare("UPDATE plans SET share_id = NULL WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---------- Roster (players + family contacts) ----------
// Private: never included in shared plan links.
const toPlayer = (r: any) => ({
  id: r.id,
  name: r.name,
  grade: r.grade,
  parent: r.parent,
  emails: r.emails ? String(r.emails).split(",").map((e) => e.trim()).filter(Boolean) : [],
  updatedAt: r.updated_at,
});
const cleanGrade = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 12 ? n : null;
};
const emailRe = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
// Accepts an array or a string separated by commas, semicolons or whitespace
function cleanEmails(v: unknown): { emails?: string; error?: string } {
  const list = (Array.isArray(v) ? v.join(",") : String(v ?? "")).split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const bad = list.find((e) => !emailRe.test(e) || e.length > 254);
  if (bad) return { error: `“${bad}” isn't a valid email address` };
  return { emails: [...new Set(list)].slice(0, 10).join(", ") };
}
async function playerFields(c: any) {
  const b = await c.req.json();
  const name = String(b.name || "").trim().slice(0, 100);
  if (!name) return { error: "Player name is required" };
  const { emails, error } = cleanEmails(b.emails);
  if (error) return { error };
  return { name, grade: cleanGrade(b.grade), parent: String(b.parent || "").trim().slice(0, 200), emails: emails! };
}

app.get("/api/players", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM players ORDER BY grade IS NULL, grade, name COLLATE NOCASE").all();
  return c.json(results.map(toPlayer));
});

app.post("/api/players", async (c) => {
  const f = await playerFields(c);
  if ("error" in f) return c.json({ error: f.error }, 400);
  const id = uid();
  const t = now();
  await c.env.DB.prepare("INSERT INTO players (id,name,grade,parent,emails,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
    .bind(id, f.name, f.grade, f.parent, f.emails, t, t)
    .run();
  return c.json(toPlayer(await c.env.DB.prepare("SELECT * FROM players WHERE id = ?").bind(id).first()), 201);
});

app.put("/api/players/:id", async (c) => {
  const f = await playerFields(c);
  if ("error" in f) return c.json({ error: f.error }, 400);
  const res = await c.env.DB.prepare("UPDATE players SET name=?, grade=?, parent=?, emails=?, updated_at=? WHERE id=?")
    .bind(f.name, f.grade, f.parent, f.emails, now(), c.req.param("id"))
    .run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  return c.json(toPlayer(await c.env.DB.prepare("SELECT * FROM players WHERE id = ?").bind(c.req.param("id")).first()));
});

app.delete("/api/players/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM players WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

// ---------- Images ----------
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

app.post("/api/images", async (c) => {
  const type = (c.req.header("content-type") || "").split(";")[0];
  if (!IMAGE_TYPES.includes(type)) return c.json({ error: "Unsupported image type" }, 415);
  const body = await c.req.arrayBuffer();
  if (body.byteLength > 8 * 1024 * 1024) return c.json({ error: "Image too large (8MB max)" }, 413);
  const ext = type.split("/")[1].replace("jpeg", "jpg");
  const key = `${uid()}.${ext}`;
  await c.env.IMAGES.put(key, body, { httpMetadata: { contentType: type } });
  return c.json({ key }, 201);
});

// Images are public (keys are unguessable) so shared plans can display them.
app.get("/img/:key", async (c) => {
  const obj = await c.env.IMAGES.get(c.req.param("key"));
  if (!obj) return c.body(null, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      etag: obj.httpEtag,
    },
  });
});

app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "Not found" }, 404) : c.env.ASSETS.fetch(c.req.raw)));

export default app;
