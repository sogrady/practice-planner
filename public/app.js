// Practice Planner — vanilla JS front end
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const app = $("#app");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

const icons = {
  grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/><path d="M12 7v6M9 10h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  logo: '<svg viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1f6f4a"/><path d="M28 30h44M28 50h44M28 70h28" stroke="white" stroke-width="9" stroke-linecap="round"/></svg>',
};

// ---------- API ----------
class AuthError extends Error {}
async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    // Cloudflare Access answers an expired session with a redirect to its login page; treat that as signed out
    redirect: "manual",
    ...opts,
    headers: opts.body && !(opts.body instanceof Blob) ? { "content-type": "application/json", ...(opts.headers || {}) } : opts.headers,
  });
  if (res.status === 401 || res.type === "opaqueredirect") throw new AuthError();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const json = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------- Time helpers ----------
const toMin = (hhmm) => {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const fmtClock = (mins) => {
  mins = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`;
};
const ampm = (mins) => (((mins % 1440) + 1440) % 1440 >= 720 ? "pm" : "am");
const fmtClockAP = (mins) => `${fmtClock(mins)}${ampm(mins)}`;
const fmtDate = (d, long = false) => {
  if (!d) return "";
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(undefined, long ? { weekday: "long", month: "long", day: "numeric", year: "numeric" } : { weekday: "short", month: "short", day: "numeric" });
};
const planLength = (p) => {
  let len = toMin(p.endTime) - toMin(p.startTime);
  if (len <= 0) len += 1440;
  return len;
};
const fmtDur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m} min`);

// ---------- Images ----------
async function resizeImage(file, max = 1600) {
  if (file.type === "image/gif") return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((r) => canvas.toBlob((b) => r(b || file), "image/jpeg", 0.86));
}
async function uploadImage(file) {
  const blob = await resizeImage(file);
  const res = await api("/api/images", { method: "POST", body: blob, headers: { "content-type": blob.type || file.type } });
  return res.key;
}
function pickImage() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}
const imgUrl = (key) => (key ? `/img/${encodeURIComponent(key)}` : "");

// ---------- Shell ----------
function shell(active, inner) {
  return `
  <div class="topbar">
    <a class="brand" href="#/">${icons.logo}<span>Practice Planner</span></a>
    <nav>
      <a href="#/" class="${active === "plans" ? "active" : ""}">Plans</a>
      <a href="#/library" class="${active === "library" ? "active" : ""}">Drill library</a>
      <a href="#/contacts" class="${active === "contacts" ? "active" : ""}">Contacts</a>
    </nav>
    <div class="spacer"></div>
    ${me?.email ? `<span class="who">${esc(me.email)}</span>` : ""}
    <a class="linkish" href="/cdn-cgi/access/logout">Sign out</a>
  </div>
  ${inner}`;
}
let me = null;
function bindShell() {}

// ---------- Signed out ----------
// Sign-in itself is handled by Cloudflare Access before the app loads; we only get here when the session lapses.
function renderSignedOut() {
  app.innerHTML = `
  <div class="login">
    <form>
      <div style="width:40px;height:40px">${icons.logo}</div>
      <h1>Practice Planner</h1>
      <p class="muted" style="margin:0;font-size:14px">Your session has ended. Reload to sign in again.</p>
      <button class="btn primary" type="button" id="reload">Sign in</button>
    </form>
  </div>`;
  $("#reload").onclick = () => location.reload();
}

// ---------- Plans list ----------
async function renderPlans() {
  const plans = await api("/api/plans");
  const today = new Date().toISOString().slice(0, 10);
  const card = (p) => `
    <a class="plan-card" href="#/plan/${p.id}">
      <div class="date">${p.date ? esc(fmtDate(p.date)) : "No date"}${p.date === today ? ' · <span class="badge">Today</span>' : ""}</div>
      <div class="title">${esc(p.title)}</div>
      <div class="meta tabular">${esc(p.team ? p.team + " · " : "")}${fmtClockAP(toMin(p.startTime))}–${fmtClockAP(toMin(p.endTime))} · ${p.itemCount} ${p.itemCount === 1 ? "activity" : "activities"}</div>
      <div class="actions">
        <button class="btn sm" data-dup="${p.id}" title="Make a copy for another practice">${icons.copy.replace("<svg", '<svg width="14" height="14"')} Reuse</button>
        <button class="btn sm ghost danger" data-del="${p.id}">Delete</button>
        ${p.shareId ? '<span class="badge" style="margin-left:auto;align-self:center">Shared</span>' : ""}
      </div>
    </a>`;
  const upcoming = plans.filter((p) => p.date && p.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const rest = plans.filter((p) => !(p.date && p.date >= today));
  app.innerHTML = shell(
    "plans",
    `<div class="page">
      <div class="page-head"><h1>Practice plans</h1><div class="spacer"></div><button class="btn primary" id="new-plan">${icons.plus.replace("<svg", '<svg width="16" height="16"')} New plan</button></div>
      ${plans.length === 0 ? `<div class="empty">No plans yet. Create your first practice plan to get started.</div>` : ""}
      ${upcoming.length ? `<h3 class="muted" style="font-size:13px;text-transform:uppercase;letter-spacing:.06em">Upcoming</h3><div class="plan-grid">${upcoming.map(card).join("")}</div>` : ""}
      ${rest.length ? `<h3 class="muted" style="font-size:13px;text-transform:uppercase;letter-spacing:.06em;margin-top:26px">${upcoming.length ? "Past &amp; undated" : "All plans"}</h3><div class="plan-grid">${rest.map(card).join("")}</div>` : ""}
    </div>`
  );
  bindShell();
  $("#new-plan").onclick = async () => {
    const last = plans[0];
    const p = await api("/api/plans", json("POST", { title: "Practice", team: last?.team || "", startTime: last?.startTime || "17:00", endTime: last?.endTime || "18:00", date: today }));
    location.hash = `#/plan/${p.id}`;
  };
  app.addEventListener("click", plansClick);
}
async function plansClick(e) {
  const dup = e.target.closest("[data-dup]");
  const del = e.target.closest("[data-del]");
  if (!dup && !del) return;
  e.preventDefault();
  e.stopPropagation();
  if (dup) {
    const p = await api(`/api/plans/${dup.dataset.dup}/duplicate`, json("POST", { date: new Date().toISOString().slice(0, 10) }));
    location.hash = `#/plan/${p.id}`;
    toast("Copied — adjust the date and remix away");
  } else if (confirm("Delete this plan? This can't be undone.")) {
    await api(`/api/plans/${del.dataset.del}`, { method: "DELETE" });
    route();
  }
}

// ---------- Plan editor ----------
let plan = null;
let library = [];
let saveTimer = null;
let dirty = false;

function scheduleSave() {
  dirty = true;
  setSaveState("Unsaved changes…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(savePlan, 700);
}
async function savePlan() {
  if (!plan || !dirty) return;
  clearTimeout(saveTimer);
  dirty = false;
  setSaveState("Saving…");
  try {
    await api(`/api/plans/${plan.id}`, json("PUT", plan));
    setSaveState("All changes saved");
  } catch (err) {
    dirty = true;
    setSaveState("Save failed — retrying");
    saveTimer = setTimeout(savePlan, 3000);
  }
}
function setSaveState(t) {
  const el = $("#save-state");
  if (el) el.textContent = t;
}
window.addEventListener("beforeunload", () => {
  if (plan && dirty) fetch(`/api/plans/${plan.id}`, { method: "PUT", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(plan) });
});

async function renderEditor(id) {
  [plan, library] = await Promise.all([api(`/api/plans/${id}`), api("/api/activities")]);
  dirty = false;
  app.innerHTML = shell(
    "plans",
    `<div class="page">
      <div class="editor">
        <div>
          <div class="plan-head">
            <input class="plan-title" id="p-title" value="${esc(plan.title)}" placeholder="Practice title" aria-label="Plan title" />
            <div class="plan-fields">
              <div class="field"><label for="p-team">Team</label><input id="p-team" value="${esc(plan.team)}" placeholder="e.g. Girls 10U" style="width:150px" /></div>
              <div class="field"><label for="p-date">Date</label><input id="p-date" type="date" value="${esc(plan.date || "")}" /></div>
              <div class="field"><label for="p-start">Start</label><input id="p-start" type="time" step="300" value="${esc(plan.startTime)}" /></div>
              <div class="field"><label for="p-end">End</label><input id="p-end" type="time" step="300" value="${esc(plan.endTime)}" /></div>
            </div>
            <div class="plan-actions">
              <button class="btn" id="share-btn">Share link</button>
              <a class="btn" id="print-btn" href="#/print/${plan.id}">Print / PDF</a>
              <button class="btn" id="dup-btn">Reuse as new plan</button>
              <button class="btn ghost danger" id="del-btn">Delete</button>
              <span class="save-state" id="save-state">All changes saved</span>
            </div>
          </div>
          <div class="budget" id="budget"></div>
          <div class="items" id="items"></div>
          <div class="add-row">
            <button class="btn" id="add-activity">${icons.plus.replace("<svg", '<svg width="16" height="16"')} Add activity</button>
            <button class="btn" id="add-break">${icons.plus.replace("<svg", '<svg width="16" height="16"')} Water break</button>
          </div>
          <div class="field" style="margin-top:20px">
            <label for="p-notes">Coach notes (shown at the bottom of the sheet)</label>
            <textarea id="p-notes" rows="3" class="input" placeholder="Equipment, reminders, focus for the week…">${esc(plan.notes)}</textarea>
          </div>
        </div>
        <aside class="library-panel" id="lib-panel">
          <header>
            <h2>Drill library <button class="btn sm" id="lib-new">${icons.plus.replace("<svg", '<svg width="14" height="14"')} New</button></h2>
            <input class="input" id="lib-search" placeholder="Search drills or tags…" />
          </header>
          <div class="lib-list" id="lib-list"></div>
          <div class="lib-hint">Drag a drill into the plan, or tap + to add it to the end.</div>
        </aside>
        <button class="btn primary lib-toggle" id="lib-toggle">${icons.book.replace("<svg", '<svg width="16" height="16"')} Drills</button>
      </div>
    </div>`
  );
  bindShell();

  const bindField = (sel, key) =>
    $(sel).addEventListener("input", (e) => {
      plan[key] = e.target.value;
      if (key === "startTime" || key === "endTime") refreshTimes();
      scheduleSave();
    });
  bindField("#p-title", "title");
  bindField("#p-team", "team");
  bindField("#p-date", "date");
  bindField("#p-start", "startTime");
  bindField("#p-end", "endTime");
  bindField("#p-notes", "notes");

  $("#add-activity").onclick = () => addItem({ kind: "activity", title: "", minutes: 10 }, true);
  $("#add-break").onclick = () => addItem({ kind: "break", title: "Water break", minutes: 3 });
  $("#share-btn").onclick = openShare;
  $("#print-btn").onclick = () => savePlan();
  $("#dup-btn").onclick = async () => {
    await savePlan();
    const p = await api(`/api/plans/${plan.id}/duplicate`, json("POST", { date: null }));
    location.hash = `#/plan/${p.id}`;
    toast("Copied — set a date for the new practice");
  };
  $("#del-btn").onclick = async () => {
    if (!confirm("Delete this plan? This can't be undone.")) return;
    dirty = false;
    await api(`/api/plans/${plan.id}`, { method: "DELETE" });
    plan = null;
    location.hash = "#/";
  };
  $("#lib-toggle").onclick = () => $("#lib-panel").classList.toggle("open");
  $("#lib-search").addEventListener("input", renderLibList);
  $("#lib-new").onclick = () =>
    editActivityModal(null, async (a) => {
      library.push(a);
      library.sort((x, y) => x.title.localeCompare(y.title));
      renderLibList();
    });

  renderItems();
  renderLibList();
  setupSortables();
}

function newItemFrom(a) {
  return { id: uid(), kind: "activity", activityId: a.id, title: a.title, description: a.description, minutes: a.minutes, imageKey: a.imageKey };
}

function addItem(partial, focus = false) {
  const item = { id: uid(), kind: "activity", activityId: null, title: "", description: "", minutes: 10, imageKey: null, ...partial };
  plan.items.push(item);
  renderItems();
  scheduleSave();
  if (focus) {
    const el = $(`.item[data-id="${item.id}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.querySelector(".title-in")?.focus();
  }
}

function itemHtml(it) {
  const isBreak = it.kind === "break";
  return `
  <div class="item ${isBreak ? "break" : ""}" data-id="${it.id}">
    <div class="handle" title="Drag to reorder">${icons.grip}</div>
    <div class="time tabular"><span class="range"></span><small class="ends"></small></div>
    <input class="title-in" value="${esc(it.title)}" placeholder="${isBreak ? "Break" : "Activity name"}" aria-label="Activity name" />
    <div class="mins" title="Minutes">
      <button type="button" data-step="-1" aria-label="Less time">−</button>
      <input type="number" min="1" max="240" value="${it.minutes}" class="tabular" aria-label="Minutes" />
      <span class="unit">min</span>
      <button type="button" data-step="1" aria-label="More time">+</button>
    </div>
    <div class="item-tools">
      ${it.imageKey && !isBreak ? `<img class="thumb" src="${imgUrl(it.imageKey)}" alt="" />` : ""}
      ${isBreak ? "" : `<button class="icon-btn" data-act="toggle" title="Details">${icons.chevron}</button>`}
      ${isBreak ? "" : `<button class="icon-btn" data-act="lib" title="${it.activityId ? "Update drill in library" : "Save to drill library"}">${icons.book}</button>`}
      <button class="icon-btn" data-act="copy" title="Duplicate">${icons.copy}</button>
      <button class="icon-btn" data-act="delete" title="Remove">${icons.trash}</button>
    </div>
    ${!isBreak && it.description ? `<div class="desc-preview">${esc(it.description.split("\n")[0])}</div>` : ""}
    ${
      isBreak
        ? ""
        : `<div class="details">
      <textarea placeholder="Description, coaching points, setup…">${esc(it.description)}</textarea>
      <div class="img-slot" data-act="img">${it.imageKey ? `<img src="${imgUrl(it.imageKey)}" alt="Drill diagram" /><button class="icon-btn rm" data-act="rmimg" title="Remove image">${icons.x}</button>` : "Add diagram or photo"}</div>
    </div>`
    }
  </div>`;
}

function renderItems() {
  const list = $("#items");
  list.classList.toggle("empty-drop", plan.items.length === 0);
  list.innerHTML = plan.items.length ? plan.items.map(itemHtml).join("") : `<div class="muted">Add activities or drag drills here from the library</div>`;
  refreshTimes();
}

function refreshTimes() {
  const start = toMin(plan.startTime);
  const len = planLength(plan);
  let t = start;
  for (const it of plan.items) {
    const el = $(`.item[data-id="${it.id}"]`);
    if (el) {
      el.querySelector(".range").textContent = fmtClock(t);
      el.querySelector(".ends").textContent = `to ${fmtClock(t + it.minutes)}`;
      el.classList.toggle("over", t + it.minutes - start > len);
    }
    t += it.minutes;
  }
  const used = t - start;
  const segs = plan.items
    .map((it) => `<span class="${it.kind === "break" ? "b" : "a"}" style="width:${(it.minutes / Math.max(used, len)) * 100}%" title="${esc(it.title)} · ${it.minutes}m"></span>`)
    .join("");
  const diff = len - used;
  $("#budget").innerHTML = `
    <div class="budget-bar">${segs}${diff > 0 ? "" : ""}</div>
    <div class="budget-text tabular">
      <span><strong>${fmtDur(used)}</strong> planned of ${fmtDur(len)} (${fmtClockAP(start)}–${fmtClockAP(start + len)})</span>
      ${diff > 0 ? `<span class="open">${fmtDur(diff)} open</span>` : diff < 0 ? `<span class="over">${fmtDur(-diff)} over</span>` : `<span class="open">Right on time ✓</span>`}
    </div>`;
}

function setupSortables() {
  const items = $("#items");
  Sortable.create(items, {
    group: { name: "plan", pull: false, put: ["lib"] },
    handle: ".handle",
    animation: 150,
    filter: ".muted",
    onEnd: (e) => {
      if (e.oldIndex === e.newIndex || e.from !== e.to) return;
      const [moved] = plan.items.splice(e.oldIndex, 1);
      plan.items.splice(e.newIndex, 0, moved);
      refreshTimes();
      scheduleSave();
    },
    onAdd: (e) => {
      const a = library.find((x) => x.id === e.item.dataset.libId);
      e.item.remove();
      if (!a) return;
      const idx = Math.min(e.newIndex, plan.items.length);
      plan.items.splice(idx, 0, newItemFrom(a));
      renderItems();
      scheduleSave();
      toast(`Added “${a.title}”`);
    },
  });
  Sortable.create($("#lib-list"), {
    group: { name: "lib", pull: "clone", put: false },
    sort: false,
    animation: 150,
    delay: 120,
    delayOnTouchOnly: true,
    filter: "button",
    preventOnFilter: false,
  });

  items.addEventListener("input", (e) => {
    const el = e.target.closest(".item");
    if (!el) return;
    const it = plan.items.find((i) => i.id === el.dataset.id);
    if (e.target.classList.contains("title-in")) it.title = e.target.value;
    else if (e.target.matches(".mins input")) {
      const n = parseInt(e.target.value, 10);
      if (n >= 1) it.minutes = Math.min(n, 240);
      refreshTimes();
    } else if (e.target.tagName === "TEXTAREA") it.description = e.target.value;
    scheduleSave();
  });
  items.addEventListener("click", async (e) => {
    const el = e.target.closest(".item");
    if (!el) return;
    const idx = plan.items.findIndex((i) => i.id === el.dataset.id);
    const it = plan.items[idx];
    const step = e.target.closest("[data-step]");
    if (step) {
      it.minutes = Math.max(1, Math.min(240, it.minutes + Number(step.dataset.step)));
      el.querySelector(".mins input").value = it.minutes;
      refreshTimes();
      scheduleSave();
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "toggle") el.classList.toggle("open");
    else if (act === "delete") {
      plan.items.splice(idx, 1);
      renderItems();
      scheduleSave();
    } else if (act === "copy") {
      plan.items.splice(idx + 1, 0, { ...it, id: uid() });
      renderItems();
      scheduleSave();
    } else if (act === "rmimg") {
      e.stopPropagation();
      it.imageKey = null;
      rerenderItem(it, true);
      scheduleSave();
    } else if (act === "img") {
      const file = await pickImage();
      if (!file) return;
      const slot = el.querySelector(".img-slot");
      slot.textContent = "Uploading…";
      try {
        it.imageKey = await uploadImage(file);
        rerenderItem(it, true);
        scheduleSave();
      } catch (err) {
        slot.textContent = err.message;
      }
    } else if (act === "lib") {
      await saveItemToLibrary(it);
    }
  });
  items.addEventListener("focusout", (e) => {
    // refresh the one-line description preview after editing
    if (e.target.tagName === "TEXTAREA") {
      const el = e.target.closest(".item");
      const it = plan.items.find((i) => i.id === el.dataset.id);
      let prev = el.querySelector(".desc-preview");
      if (it.description) {
        if (!prev) {
          prev = document.createElement("div");
          prev.className = "desc-preview";
          el.querySelector(".details").before(prev);
        }
        prev.textContent = it.description.split("\n")[0];
      } else prev?.remove();
    }
    if (e.target.matches(".mins input")) e.target.value = plan.items.find((i) => i.id === e.target.closest(".item").dataset.id).minutes;
  });
}

function rerenderItem(it, open) {
  const el = $(`.item[data-id="${it.id}"]`);
  const tmp = document.createElement("div");
  tmp.innerHTML = itemHtml(it);
  const fresh = tmp.firstElementChild;
  if (open) fresh.classList.add("open");
  el.replaceWith(fresh);
  refreshTimes();
}

async function saveItemToLibrary(it) {
  if (!it.title.trim()) return toast("Give the activity a name first");
  const body = { title: it.title, description: it.description, minutes: it.minutes, imageKey: it.imageKey };
  const existing = it.activityId && library.find((a) => a.id === it.activityId);
  if (existing) {
    if (!confirm(`Update “${existing.title}” in your drill library with this version?\n\nOther saved plans keep their own copies.`)) return;
    const a = await api(`/api/activities/${existing.id}`, json("PUT", { ...body, tags: existing.tags }));
    Object.assign(existing, a);
    toast("Library drill updated");
  } else {
    const a = await api("/api/activities", json("POST", body));
    library.push(a);
    library.sort((x, y) => x.title.localeCompare(y.title));
    it.activityId = a.id;
    rerenderItem(it, $(`.item[data-id="${it.id}"]`).classList.contains("open"));
    scheduleSave();
    toast("Saved to drill library");
  }
  renderLibList();
}

function renderLibList() {
  const list = $("#lib-list");
  if (!list) return;
  const q = ($("#lib-search")?.value || "").toLowerCase().trim();
  const shown = library.filter((a) => !q || `${a.title} ${a.tags} ${a.description}`.toLowerCase().includes(q));
  list.innerHTML = shown.length
    ? shown
        .map(
          (a) => `
    <div class="lib-item" data-lib-id="${a.id}">
      ${a.imageKey ? `<img class="thumb" src="${imgUrl(a.imageKey)}" alt="" />` : ""}
      <div class="grow"><div class="t">${esc(a.title)}</div><div class="s">${a.minutes} min${a.tags ? " · " + esc(a.tags) : ""}</div></div>
      <button class="icon-btn" data-add="${a.id}" title="Add to end of plan">${icons.plus}</button>
    </div>`
        )
        .join("")
    : `<div class="muted" style="padding:10px;font-size:13px">${library.length ? "No matches." : "Your library is empty. Save activities from a plan with the book icon, or click New."}</div>`;
  list.onclick = (e) => {
    const b = e.target.closest("[data-add]");
    if (!b) return;
    const a = library.find((x) => x.id === b.dataset.add);
    plan.items.push(newItemFrom(a));
    renderItems();
    scheduleSave();
    toast(`Added “${a.title}”`);
  };
}

async function openShare() {
  await savePlan();
  const back = document.createElement("div");
  back.className = "modal-back";
  const draw = () => {
    const url = plan.shareId ? `${location.origin}/p/${plan.shareId}` : "";
    back.innerHTML = `
    <div class="modal" role="dialog" aria-label="Share plan">
      <h2>Share this practice</h2>
      ${
        url
          ? `<p class="muted" style="margin-top:0;font-size:14px">Anyone with this link can view (not edit) the plan. It always shows the latest version.</p>
         <div class="share-url"><input class="input" readonly value="${esc(url)}" id="share-url" /><button class="btn primary" id="copy-url">Copy</button></div>
         <div class="foot"><a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Open</a><button class="btn ghost danger" id="unshare">Turn off link</button><button class="btn" id="close">Done</button></div>`
          : `<p class="muted" style="margin-top:0;font-size:14px">Create a read-only link you can text or email to assistant coaches and parents. They can print it or save it as a PDF.</p>
         <div class="foot"><button class="btn" id="close">Cancel</button><button class="btn primary" id="make">Create link</button></div>`
      }
    </div>`;
  };
  draw();
  document.body.append(back);
  back.addEventListener("click", async (e) => {
    if (e.target === back || e.target.id === "close") back.remove();
    else if (e.target.id === "make") {
      plan.shareId = (await api(`/api/plans/${plan.id}/share`, { method: "POST" })).shareId;
      draw();
    } else if (e.target.id === "unshare") {
      await api(`/api/plans/${plan.id}/share`, { method: "DELETE" });
      plan.shareId = null;
      draw();
      toast("Link turned off");
    } else if (e.target.id === "copy-url") {
      const inp = $("#share-url", back);
      try {
        await navigator.clipboard.writeText(inp.value);
      } catch {
        inp.select();
        document.execCommand("copy");
      }
      toast("Link copied");
    }
  });
}

// ---------- Activity modal (library) ----------
function editActivityModal(a, onSaved) {
  const draft = a ? { ...a } : { title: "", description: "", minutes: 10, tags: "", imageKey: null };
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `
  <form class="modal" role="dialog">
    <h2>${a ? "Edit drill" : "New drill"}</h2>
    <div class="field"><label>Name</label><input name="title" required value="${esc(draft.title)}" placeholder="e.g. 3-man weave" /></div>
    <div class="row">
      <div class="field"><label>Default minutes</label><input name="minutes" type="number" min="1" max="240" value="${draft.minutes}" /></div>
      <div class="field" style="flex:2"><label>Tags</label><input name="tags" value="${esc(draft.tags)}" placeholder="warm-up, passing, shooting" /></div>
    </div>
    <div class="field"><label>Description</label><textarea name="description" placeholder="Setup, rules, coaching points…">${esc(draft.description)}</textarea></div>
    <div class="field"><label>Diagram or photo</label><div class="img-slot" id="m-img"></div></div>
    <div class="foot"><button type="button" class="btn" id="m-cancel">Cancel</button><button class="btn primary" type="submit">Save drill</button></div>
  </form>`;
  document.body.append(back);
  const slot = $("#m-img", back);
  const drawImg = () =>
    (slot.innerHTML = draft.imageKey ? `<img src="${imgUrl(draft.imageKey)}" alt="" /><button type="button" class="icon-btn rm" id="m-rm">${icons.x}</button>` : "Click to add an image");
  drawImg();
  slot.onclick = async (e) => {
    if (e.target.closest("#m-rm")) {
      draft.imageKey = null;
      return drawImg();
    }
    const f = await pickImage();
    if (!f) return;
    slot.textContent = "Uploading…";
    try {
      draft.imageKey = await uploadImage(f);
    } catch (err) {
      toast(err.message);
    }
    drawImg();
  };
  $("#m-cancel", back).onclick = () => back.remove();
  back.addEventListener("mousedown", (e) => e.target === back && back.remove());
  $("form", back).addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = { title: fd.get("title"), minutes: Number(fd.get("minutes")), tags: fd.get("tags"), description: fd.get("description"), imageKey: draft.imageKey };
    const saved = a ? await api(`/api/activities/${a.id}`, json("PUT", body)) : await api("/api/activities", json("POST", body));
    back.remove();
    toast("Drill saved");
    onSaved(saved);
  });
  setTimeout(() => $("input[name=title]", back).focus(), 30);
}

// ---------- Library page ----------
async function renderLibrary() {
  library = await api("/api/activities");
  const draw = () => {
    const q = ($("#libq")?.value || "").toLowerCase();
    const shown = library.filter((a) => !q || `${a.title} ${a.tags} ${a.description}`.toLowerCase().includes(q));
    $("#lib-grid").innerHTML = shown.length
      ? shown
          .map(
            (a) => `
      <div class="lib-card">
        ${a.imageKey ? `<img src="${imgUrl(a.imageKey)}" alt="" />` : ""}
        <div class="body">
          <div class="t">${esc(a.title)} <span class="muted" style="font-weight:400;font-size:13px">· ${a.minutes} min</span></div>
          ${a.tags ? `<div class="tags">${a.tags.split(",").map((t) => t.trim()).filter(Boolean).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
          ${a.description ? `<div class="d">${esc(a.description)}</div>` : ""}
        </div>
        <div class="foot"><button class="btn sm" data-edit="${a.id}">Edit</button><button class="btn sm ghost danger" data-del="${a.id}">Delete</button></div>
      </div>`
          )
          .join("")
      : `<div class="empty" style="grid-column:1/-1">${library.length ? "No drills match." : "No drills yet. Add one here, or save activities from any plan with the book icon."}</div>`;
  };
  app.innerHTML = shell(
    "library",
    `<div class="page">
      <div class="page-head"><h1>Drill library</h1><div class="spacer"></div>
        <input class="input" id="libq" placeholder="Search…" style="width:200px" />
        <button class="btn primary" id="lib-add">${icons.plus.replace("<svg", '<svg width="16" height="16"')} New drill</button></div>
      <p class="muted" style="margin-top:-8px;font-size:14px">Reusable activities. Adding one to a plan makes a copy, so you can tweak it for that day without changing the original.</p>
      <div class="lib-grid" id="lib-grid"></div>
    </div>`
  );
  bindShell();
  draw();
  $("#libq").addEventListener("input", draw);
  $("#lib-add").onclick = () => editActivityModal(null, (a) => (library.push(a), library.sort((x, y) => x.title.localeCompare(y.title)), draw()));
  $("#lib-grid").onclick = async (e) => {
    const ed = e.target.closest("[data-edit]");
    const del = e.target.closest("[data-del]");
    if (ed) {
      const a = library.find((x) => x.id === ed.dataset.edit);
      editActivityModal(a, (s) => (Object.assign(a, s), draw()));
    } else if (del && confirm("Delete this drill from the library? Plans that already use it keep their copy.")) {
      await api(`/api/activities/${del.dataset.del}`, { method: "DELETE" });
      library = library.filter((x) => x.id !== del.dataset.del);
      draw();
    }
  };
}

// ---------- Contacts (roster: players + families) ----------
const GRADES = [{ v: 0, label: "K" }, ...Array.from({ length: 12 }, (_, i) => ({ v: i + 1, label: String(i + 1) }))];
const gradeLabel = (g) => (g === null || g === undefined ? "—" : g === 0 ? "K" : String(g));
const gradeOptions = (sel) =>
  `<option value="">—</option>${GRADES.map((g) => `<option value="${g.v}"${sel === g.v ? " selected" : ""}>${g.label}</option>`).join("")}`;
const sortPlayers = (list) => list.sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || a.name.localeCompare(b.name));
// Every address once, even when siblings share a parent
const allEmails = (players) => [...new Set(players.flatMap((p) => p.emails))];

async function renderContacts() {
  let players = await api("/api/players");
  const draw = () => {
    const n = allEmails(players).length;
    $("#contacts-summary").textContent = players.length
      ? `${players.length} ${players.length === 1 ? "player" : "players"} · ${n} ${n === 1 ? "email address" : "email addresses"}`
      : "";
    $("#copy-all").disabled = $("#email-all").disabled = !n;
    $("#contacts-list").innerHTML = players.length
      ? `<div class="contact-row contact-head" aria-hidden="true"><span>Player</span><span>Grade</span><span>Parent</span><span>Email address(es)</span><span></span></div>` +
        players
          .map(
            (p) => `
      <div class="contact-row" data-id="${p.id}">
        <input class="input name" value="${esc(p.name)}" aria-label="Player" />
        <select class="input grade" aria-label="Grade">${gradeOptions(p.grade)}</select>
        <input class="input parent" value="${esc(p.parent)}" placeholder="Parent" aria-label="Parent" />
        <input class="input emails" value="${esc(p.emails.join(", "))}" placeholder="Email address(es)" aria-label="Email addresses" />
        <button class="icon-btn" data-del title="Remove player">${icons.trash}</button>
      </div>`
          )
          .join("")
      : `<div class="empty">No players yet. Add your first player above.</div>`;
  };
  app.innerHTML = shell(
    "contacts",
    `<div class="page contacts">
      <div class="page-head"><h1>Contacts</h1><div class="spacer"></div>
        <button class="btn" id="copy-all">${icons.copy.replace("<svg", '<svg width="14" height="14"')} Copy all emails</button>
        <button class="btn" id="email-all" title="Opens your mail app with everyone in BCC">Email all (BCC)</button>
        <a class="btn" href="#/contacts/print">Print / PDF</a></div>
      <p class="muted" style="margin-top:-8px;font-size:14px">Your roster and family contacts. Only signed-in coaches can see this, and it's never included in shared plan links. Separate multiple emails with commas.</p>
      <form class="contact-add" id="contact-add">
        <div class="field"><label for="c-name">Player</label><input id="c-name" required placeholder="Player name" autocomplete="off" /></div>
        <div class="field"><label for="c-grade">Grade</label><select id="c-grade">${gradeOptions(null)}</select></div>
        <div class="field"><label for="c-parent">Parent</label><input id="c-parent" placeholder="e.g. Sarah & Tom Lee" autocomplete="off" /></div>
        <div class="field"><label for="c-emails">Email address(es)</label><input id="c-emails" placeholder="sarah@example.com, tom@example.com" autocomplete="off" /></div>
        <button class="btn primary" type="submit">${icons.plus.replace("<svg", '<svg width="16" height="16"')} Add</button>
      </form>
      <div class="muted tabular" id="contacts-summary" style="font-size:13px;margin:14px 0 8px"></div>
      <div id="contacts-list"></div>
    </div>`
  );
  bindShell();
  draw();

  $("#copy-all").onclick = async () => {
    const list = allEmails(players);
    try {
      await navigator.clipboard.writeText(list.join(", "));
      toast(`Copied ${list.length} ${list.length === 1 ? "address" : "addresses"}`);
    } catch {
      prompt("Copy these addresses:", list.join(", "));
    }
  };
  $("#email-all").onclick = () => (location.href = `mailto:?bcc=${encodeURIComponent(allEmails(players).join(","))}`);

  $("#contact-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { name: $("#c-name").value.trim(), grade: $("#c-grade").value === "" ? null : Number($("#c-grade").value), parent: $("#c-parent").value, emails: $("#c-emails").value };
    if (!body.name) return;
    try {
      players.push(await api("/api/players", json("POST", body)));
    } catch (err) {
      return toast(err.message);
    }
    sortPlayers(players);
    draw();
    $("#c-name").value = $("#c-parent").value = $("#c-emails").value = "";
    $("#c-name").focus(); // keep the grade selected so a whole grade can be entered quickly
  });

  const list = $("#contacts-list");
  const fields = (row) => {
    const g = row.querySelector(".grade").value;
    return {
      name: row.querySelector(".name").value.trim(),
      grade: g === "" ? null : Number(g),
      parent: row.querySelector(".parent").value.trim(),
      emails: row.querySelector(".emails").value,
    };
  };
  list.addEventListener("change", async (e) => {
    const row = e.target.closest(".contact-row[data-id]");
    if (!row) return;
    const p = players.find((x) => x.id === row.dataset.id);
    const f = fields(row);
    const revert = () => {
      row.querySelector(".name").value = p.name;
      row.querySelector(".grade").value = p.grade ?? "";
      row.querySelector(".parent").value = p.parent;
      row.querySelector(".emails").value = p.emails.join(", ");
    };
    if (!f.name) return revert();
    try {
      Object.assign(p, await api(`/api/players/${p.id}`, json("PUT", f)));
      toast("Saved");
      sortPlayers(players);
      draw();
    } catch (err) {
      toast(err.message);
      revert();
    }
  });
  list.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input")) e.target.blur();
  });
  list.addEventListener("click", async (e) => {
    const row = e.target.closest(".contact-row[data-id]");
    if (!row || !e.target.closest("[data-del]")) return;
    const p = players.find((x) => x.id === row.dataset.id);
    if (!confirm(`Remove ${p.name} and their contact info?`)) return;
    await api(`/api/players/${p.id}`, { method: "DELETE" });
    players = players.filter((x) => x.id !== p.id);
    draw();
  });
}

// Printable contact sheet (signed-in only; never part of a share link)
async function renderContactsSheet() {
  const players = await api("/api/players");
  const today = new Date().toISOString().slice(0, 10);
  document.title = `Team contacts — ${fmtDate(today)}`;
  const counts = {};
  for (const p of players) counts[gradeLabel(p.grade)] = (counts[gradeLabel(p.grade)] || 0) + 1;
  const rows = players
    .map(
      (p, i) => `<tr>
        <td class="m tabular" style="text-align:left">${i + 1}</td>
        <td><div class="a-title">${esc(p.name)}</div></td>
        <td class="m tabular" style="text-align:left">${p.grade === null ? "" : p.grade === 0 ? "K" : p.grade}</td>
        <td class="c-parent">${esc(p.parent)}</td>
        <td class="c-emails">${p.emails.map(esc).join("<br>")}</td>
      </tr>`
    )
    .join("");
  app.innerHTML = `
  <div class="sheet-wrap">
    <div class="sheet-tools no-print">
      <a class="btn ghost" href="#/contacts" style="margin-right:auto">← Back to contacts</a>
      <button class="btn primary" id="print">Print / Save as PDF</button>
    </div>
    <div class="sheet contact-sheet">
      <div class="sheet-head">
        <div><h1>Team contacts</h1></div>
        <div class="when tabular"><strong>${players.length} ${players.length === 1 ? "player" : "players"}</strong>${esc(fmtDate(today, true))}</div>
      </div>
      <table>
        ${players.length ? `<thead><tr><th></th><th>Player</th><th>Grade</th><th>Parent</th><th>Email</th></tr></thead>` : ""}
        <tbody>${rows || `<tr><td class="muted">No players yet.</td></tr>`}</tbody>
      </table>
      ${players.length ? `<div class="sheet-foot tabular"><span>${Object.entries(counts).map(([g, n]) => `${g === "—" ? "No grade" : g === "K" ? "K" : "Grade " + g}: ${n}`).join(" · ")}</span></div>` : ""}
    </div>
  </div>`;
  $("#print").onclick = () => window.print();
}

// ---------- Practice sheet (print view + public share) ----------
function sheetHtml(p) {
  const start = toMin(p.startTime);
  let t = start;
  const rows = p.items
    .map((it) => {
      const s = t;
      t += it.minutes;
      return `
      <tr class="${it.kind === "break" ? "break" : ""}">
        <td class="t tabular">${fmtClock(s)}<small>to ${fmtClock(t)}</small></td>
        <td>
          <div class="a-title">${esc(it.title || (it.kind === "break" ? "Break" : "Activity"))}</div>
          ${it.description ? `<div class="a-desc">${esc(it.description)}</div>` : ""}
          ${it.imageKey && it.kind !== "break" ? `<img class="a-img" src="${imgUrl(it.imageKey)}" alt="" />` : ""}
        </td>
        <td class="m tabular">${it.minutes} min</td>
      </tr>`;
    })
    .join("");
  const used = t - start;
  const len = planLength(p);
  return `
  <div class="sheet">
    <div class="sheet-head">
      <div>${p.team ? `<div class="team">${esc(p.team)}</div>` : ""}<h1>${esc(p.title)}</h1></div>
      <div class="when tabular">${p.date ? `<strong>${esc(fmtDate(p.date, true))}</strong>` : ""}${fmtClockAP(start)} – ${fmtClockAP(start + len)}</div>
    </div>
    <table>${rows || `<tr><td class="muted">No activities yet.</td></tr>`}</table>
    <div class="sheet-foot tabular"><span>${p.items.filter((i) => i.kind !== "break").length} activities · ${fmtDur(used)} planned</span>${used > len ? `<span style="color:var(--red)">${fmtDur(used - len)} over the scheduled time</span>` : ""}</div>
    ${p.notes ? `<div class="notes"><h3>Notes</h3>${esc(p.notes)}</div>` : ""}
  </div>`;
}

async function renderSheet(p, { back } = {}) {
  document.title = `${p.title}${p.date ? " — " + fmtDate(p.date) : ""}`;
  app.innerHTML = `
  <div class="sheet-wrap">
    <div class="sheet-tools no-print">
      ${back ? `<a class="btn ghost" href="${back}" style="margin-right:auto">← Back to editor</a>` : ""}
      ${navigator.share && !back ? `<button class="btn" id="native-share">Share</button>` : ""}
      <button class="btn primary" id="print">Print / Save as PDF</button>
    </div>
    ${sheetHtml(p)}
  </div>`;
  $("#print").onclick = () => window.print();
  $("#native-share")?.addEventListener("click", () => navigator.share({ title: p.title, url: location.href }).catch(() => {}));
}

// ---------- Router ----------
async function route() {
  app.removeEventListener("click", plansClick);
  document.title = "Practice Planner";
  if (plan && dirty) await savePlan();
  const path = location.pathname;
  try {
    const shareMatch = path.match(/^\/p\/([\w-]+)/);
    if (shareMatch) {
      const p = await api(`/api/share/${shareMatch[1]}`).catch(() => null);
      if (!p) {
        app.innerHTML = `<div class="page"><div class="empty">This practice plan link isn't available. It may have been turned off.</div></div>`;
        return;
      }
      return renderSheet(p);
    }
    const hash = location.hash.replace(/^#/, "") || "/";
    let m;
    me ??= await api("/api/me");
    if ((m = hash.match(/^\/plan\/([\w-]+)/))) return await renderEditor(m[1]);
    if ((m = hash.match(/^\/print\/([\w-]+)/))) {
      plan = null;
      return renderSheet(await api(`/api/plans/${m[1]}`), { back: `#/plan/${m[1]}` });
    }
    plan = null;
    me ??= await api("/api/me");
    if (hash.startsWith("/library")) return await renderLibrary();
    if (/^\/(contacts|roster)\/print/.test(hash)) return await renderContactsSheet();
    if (/^\/(contacts|roster)/.test(hash)) return await renderContacts(); // #/roster kept for old bookmarks
    return await renderPlans();
  } catch (err) {
    if (err instanceof AuthError) return renderSignedOut();
    app.innerHTML = `<div class="page"><div class="empty">Something went wrong: ${esc(err.message)}<br><br><a href="#/">Back to plans</a></div></div>`;
  }
}
window.addEventListener("hashchange", route);
route();
