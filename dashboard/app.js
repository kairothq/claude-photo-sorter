/* Photo sorter dashboard. Plain JS, no build step.
   States: setup (choose folders) -> running (live sort) -> done (results, replay).
   ?demo   the fake camera roll in demo/      ?d=20  replay length in seconds      ?auto  replay by itself */
const params = new URLSearchParams(location.search);
const DEMO = params.has("demo");
const BASE = DEMO ? "demo/" : "data/";
const REPLAY_MS = (+params.get("d") || 12) * 1000;
const tokensPerFile = () => 350 + 36 * Math.max(1, cats.length);  // Jev reads the whole folder list with every file
const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString("en-US");
const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.round(b / 1e6) + " MB";
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const roughly = s => s < 50 ? "under a minute" : s < 90 ? "about a minute" : `about ${Math.round(s / 60)} min`;
const tilde = p => (p || "").replace(/^\/Users\/[^/]+/, "~");
const base = p => (p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
const parent = p => tilde((p || "").replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, ""));
const plural = (n, one, many = one + "s") => `${fmt(n)} ${n === 1 ? one : many}`;
const canPick = () => S.platform === "darwin" || S.platform === "win32";
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k.startsWith("aria-")) e.setAttribute(k, String(v));
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

/* lucide icons, inlined */
const ICONS = {
  images: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  reveal: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  folderPlus: '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  sliders: '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>',
  pin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  sparkles: '<path d="M9.94 14.06 8 20l-1.94-5.94L0 12l6.06-1.94L8 4l1.94 6.06L16 12z" transform="translate(4 -1) scale(.85)"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
};
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;
const icon = n => { const s = el("span", { "data-icon": n }); s.innerHTML = svg(n); return s; };
const paintIcons = (root = document) => root.querySelectorAll("[data-icon]").forEach(e => { if (!e.firstChild) e.innerHTML = svg(e.dataset.icon); });
function toast(t) { const e = $("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(e.t); e.t = setTimeout(() => e.classList.remove("on"), 3200); }

/* ---------- theme: one sun / moon button ---------- */
function setTheme(t) {
  try { localStorage.setItem("theme", t); } catch (e) {}
  document.documentElement.dataset.theme = t;
  $("theme").innerHTML = svg(t === "dark" ? "sun" : "moon");
  $("theme").setAttribute("aria-label", t === "dark" ? "Switch to light mode" : "Switch to dark mode");
}
let theme = "light";
try { theme = localStorage.getItem("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch (e) {}
setTheme(theme === "system" ? "light" : theme);
$("theme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

/* ---------- state ---------- */
let S = {};                                 // server state
let mode = "loading";                       // setup | running | done
let cats = [], catBy = {}, items = [], allItems = [], byId = {}, dupeIds = new Set(), labels = {};
let view = null;                            // null = every folder; a number = only files from that source folder
let suggestions = null, suggesting = false;
// sources: the folders being sorted together. ready: the person pressed Continue after adding them.
const pick = { sources: [], ready: false, dest: null, peek: null, advanced: false, labeler: "claude", sample: false, typing: null, busy: false };
let tiles = [], run = "idle", order = [], released = 0, landed = 0, t0 = 0;
const queue = [], flown = new Set();
const stats = { photos: 0, videos: 0, dupes: 0, saved: 0 };

async function api(path, body) {
  if (DEMO) { toast("This is the demo. Run ./start.sh to sort your own photos."); throw new Error("demo"); }
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json();
  if (j && j.error) { toast(j.error); throw new Error(j.error); }
  return j;
}
const getJSON = f => fetch(BASE + f, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);

function setCats(c) {
  cats = c || [];
  catBy = Object.fromEntries(cats.map(x => [x.key, x]));
  catBy._dupes = { key: "_dupes", label: "Duplicates", emoji: "🗂️", kind: "review" };
  $("k-ftotal").textContent = cats.length;
}
async function loadLibrary(withLabels) {
  const [inv, lab, dupes, src] = await Promise.all(["inventory.json", "labels.json", "dupes.json", "source.json"].map(getJSON));
  dupeIds = new Set((dupes || []).flatMap(g => g.dupes));
  labels = withLabels && lab ? lab : {};
  allItems = (inv || []).map(r => ({ ...r, root: r.root || 0, cat: labels[r.id], dupe: dupeIds.has(r.id),
    mini: `${BASE}mini/${r.id}.jpg`, src: `${BASE}thumbs/${r.id}.jpg` }));
  byId = Object.fromEntries(allItems.map(it => [it.id, it]));
  applyView();
  return { inv, lab, src };
}
const sourcesNow = () => (S.sources && S.sources.length ? S.sources : S.source ? [S.source] : []);
function applyView() {
  if (view != null && !sourcesNow()[view]) view = null;
  items = view == null ? allItems : allItems.filter(it => it.root === view);
}
function setView(v) {
  view = v; applyView();
  fillStatic(); showDone(false); setHeader();
}
/* "All 1,429 · Img 1,264 · raw 147": shown after sorting when several folders were sorted together */
function renderSourceFilter() {
  const box = $("sources"), list = sourcesNow();
  box.hidden = mode !== "done" || list.length < 2 || !allItems.length;
  if (box.hidden) return box.replaceChildren();
  const count = i => allItems.filter(it => it.root === i).length;
  const chip = (v, label, n, title) => el("button", { "aria-pressed": view === v, title: title || null, onclick: () => setView(v) }, label, el("em", {}, fmt(n)));
  box.replaceChildren(chip(null, "All folders", allItems.length), ...list.map((s, i) => chip(i, base(s), count(i), s)));
}
function miniImg(it) {  // small copy for the animation; falls back to the bigger preview for older scans
  const img = el("img", { src: it.mini, alt: "" });
  img.onerror = () => { img.onerror = null; img.src = it.src; };
  return img;
}

/* ---------- header ---------- */
function setPill(kind, text) {
  $("pill").querySelector(".dot").className = "dot" + (kind ? " " + kind : "");
  $("pilltext").textContent = text + (DEMO ? " · demo" : "");
}
function setHeader() {
  const list = mode === "setup" ? pick.sources : sourcesNow();
  const shown = view != null && mode === "done" ? [list[view]] : list;
  const names = shown.length === 1 ? tilde(shown[0]) : shown.length ? `${shown.length} folders: ${shown.map(base).join(", ")}` : "";
  $("source").textContent = names + (names && S.limit && mode !== "setup" ? ` · sample of ${fmt(S.limit)}` : "");
  $("source").title = shown.join("\n");
  renderSourceFilter();
  $("source").hidden = !$("sources").hidden;  // the chips already name every folder
  $("total").hidden = !items.length || mode === "setup";
  $("total").textContent = fmt(items.length);
  $("btnOpen").hidden = !(mode === "done" && S.sorted);
  $("btnNew").hidden = mode !== "done";
  const who = pick.labeler === "jev" ? "Jev" : "Claude";
  $("go").querySelector("span").textContent = mode === "done" ? `Sort again with ${who}` : `Sort with ${who}`;
  $("go").title = mode === "done" ? "Sorts the same folders again, for example after adding folders. Space replays the animation." : "";
  renderWho();
  renderTabs();
  $("k-checked-s").textContent = items.length && mode !== "setup" ? size(items.reduce((s, r) => s + r.bytes, 0)) + " in total" : "photos & videos";
  document.body.dataset.mode = mode;
}

/* ---------- folder cards ---------- */
function card(c) {
  const wide = c.key === "_dupes";
  const e = el("button", { class: "card" + (wide ? " wide review" : ""), onclick: () => mode === "setup" ? null : openFolder(c) },
    el("div", { class: "ch" }, el("span", {}, c.emoji || "📁"), el("span", { class: "name" }, c.label), el("span", { class: "mx-count" }, "0")),
    el("div", { class: "grid" }, Array.from({ length: wide ? 24 : 12 }, () => el("div", { class: "slot" }))));
  Object.assign(c, { el: e, badge: e.querySelector(".mx-count"), slots: [...e.querySelectorAll(".slot")], queued: 0, landed: [] });
  return e;
}
function buildCards() {
  $("photos").replaceChildren(...cats.filter(c => c.kind === "photo").map(card));
  $("videos").replaceChildren(...cats.filter(c => c.kind === "video").map(card), card(catBy._dupes));
  Object.assign(stats, { photos: 0, videos: 0, dupes: 0, saved: 0 });
  released = landed = 0;
  flown.clear();
}
const targetOf = it => it.dupe ? catBy._dupes : (catBy[it.cat] || catBy._dupes);

/* ---------- sphere ---------- */
let rot = 0;
function buildSphere(srcs) {  // srcs: [{img element factory}] , at most 320 tiles
  $("sphere").replaceChildren();
  tiles = [];
  const T = Math.min(srcs.length, 320), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < T; i++) {
    const y = 1 - (i / Math.max(1, T - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
    const img = srcs[i]();
    $("sphere").append(img);
    tiles.push({ el: img, x: Math.cos(th) * r, y, z: Math.sin(th) * r, left: 0, sx: 0, sy: 0, s: 1, alive: true });
  }
}
function sphereFromItems() {
  order = shuffle(items.map((_, i) => i));
  buildSphere(order.map(i => () => miniImg(items[i])));
  order.forEach((idx, k) => { if (tiles.length) { tiles[k % tiles.length].left++; items[idx].tile = tiles[k % tiles.length]; } });
}
function geom() {
  const r = $("stage").getBoundingClientRect();
  const lift = mode === "running" ? 0.42 : 0.5;
  return { cx: r.left + r.width / 2, cy: r.top + r.height * lift, R: Math.min(r.width, r.height) * (mode === "running" ? 0.32 : 0.36) };
}
function drawSphere(dt) {
  if (!tiles.length) return;
  rot += dt * 0.00035;
  const tilt = Math.sin(performance.now() / 4000) * 0.35;
  const { cx, cy, R } = geom();
  const ca = Math.cos(rot), sa = Math.sin(rot), cb = Math.cos(tilt), sb = Math.sin(tilt);
  for (const t of tiles) {
    if (!t.alive) continue;
    const x = t.x * ca + t.z * sa; let z = -t.x * sa + t.z * ca;
    const y = t.y * cb - z * sb; z = t.y * sb + z * cb;
    const depth = (z + 1) / 2;
    t.s = 0.45 + depth * 0.75; t.sx = cx + x * R; t.sy = cy + y * R;
    t.el.style.transform = `translate3d(${(t.sx - 14).toFixed(1)}px,${(t.sy - 14).toFixed(1)}px,0) scale(${t.s.toFixed(3)})`;
    t.el.style.opacity = (0.2 + depth * 0.8).toFixed(2);
    t.el.style.zIndex = Math.round(depth * 100);
  }
}

/* ---------- flying into folders ---------- */
function release(it) {
  if (flown.has(it.id)) return;
  flown.add(it.id);
  released++;
  const c = targetOf(it);
  const to = c.slots[c.queued++ % c.slots.length].getBoundingClientRect();
  const t = it.tile || { sx: geom().cx, sy: geom().cy, s: 1, left: 1, el: null };
  const s = 28 * (t.s || 1), img = miniImg(it);
  img.style.width = img.style.height = s + "px";
  $("fly").append(img);
  if (t.el && --t.left <= 0) { t.alive = false; t.el.style.opacity = 0; }
  const mx = (t.sx + to.left) / 2 + (Math.random() - .5) * 120, my = (t.sy + to.top) / 2 - 60 - Math.random() * 80;
  const a = img.animate([
    { transform: `translate3d(${t.sx - s / 2}px,${t.sy - s / 2}px,0) scale(1)` },
    { transform: `translate3d(${mx - s / 2}px,${my - s / 2}px,0) scale(1.2) rotate(${(Math.random() - .5) * 50}deg)`, offset: .45 },
    { transform: `translate3d(${to.left}px,${to.top}px,0) scale(${to.width / s})` },
  ], { duration: 650 + Math.random() * 400, easing: "cubic-bezier(.55,0,.25,1)" });
  a.onfinish = () => { img.remove(); land(it, c, true); };
}
function land(it, c, live) {
  c.landed.push(it);
  if (live) {
    const recent = c.landed.slice(-c.slots.length).reverse();
    c.slots.forEach((s, i) => { const w = recent[i]; if (w && s.dataset.id !== String(w.id)) { s.dataset.id = w.id; s.replaceChildren(miniImg(w)); } });
    c.badge.classList.remove("pop"); void c.badge.offsetWidth; c.badge.classList.add("pop");
    c.el.classList.add("hit"); clearTimeout(c.hitT); c.hitT = setTimeout(() => c.el.classList.remove("hit"), 260);
  }
  c.badge.textContent = fmt(c.landed.length); c.badge.classList.add("on");
  if (it.dupe) { stats.dupes++; stats.saved += it.bytes; } else if (it.kind === "video") stats.videos++; else stats.photos++;
  landed++;
  if (live && run === "replay" && landed === items.length) celebrate();
  if (live && run === "live" && finishing && landed >= items.length) celebrate();
}
function fillStatic() {  // results without animation
  buildCards();
  tiles.forEach(t => { t.alive = false; t.el.style.opacity = 0; });
  items.forEach(it => { flown.add(it.id); released++; land(it, targetOf(it), false); });
  cats.concat(catBy._dupes).forEach(c => {
    const recent = c.landed.slice(-c.slots.length).reverse();
    c.slots.forEach((s, i) => s.replaceChildren(...(recent[i] ? [miniImg(recent[i])] : [])));
  });
}
function showDone(celebrateNow) {
  document.body.classList.add("is-done");
  $("bigF").textContent = `${cats.length} folders`;
  $("chipD").textContent = `🗂️ ${fmt(stats.dupes)} duplicates`;
  $("chipS").textContent = `💾 ${size(stats.saved)} freed`;
  if (celebrateNow) { countUp($("bigN"), items.length, 900); confetti(); } else $("bigN").textContent = fmt(items.length);
  setPill("live", "Sorted");
  renderSuggest();
}
function celebrate() { run = "idle"; finishing = false; mode = "done"; setHeader(); renderPanel(); showDone(true); loadSuggestions(); }

/* ---------- replay (after sorting, for recording) ---------- */
function replay() {
  document.body.classList.remove("is-done");
  buildCards(); sphereFromItems();
  run = "replay"; t0 = performance.now(); released = 0;
  setPill("busy", "Claude is looking at every photo & video");
}

/* ---------- KPIs and the frame loop ---------- */
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
function updateStats() {
  const scanning = mode === "running" && S.job && S.job.phase === "scan";
  $("k-checked").textContent = fmt(scanning ? S.job.done : Math.max(released, mode === "running" ? S.files || 0 : 0));
  $("k-photos").textContent = fmt(stats.photos);
  $("k-videos").textContent = fmt(stats.videos);
  $("k-folders").textContent = cats.filter(c => c.landed && c.landed.length).length;
  $("k-dupes").textContent = fmt(stats.dupes);
  $("k-saved").textContent = size(stats.saved);
  $("pcount").textContent = fmt(stats.photos);
  $("vcount").textContent = fmt(stats.videos);
  $("bar").style.width = (mode === "running" ? overallProgress() * 100 : items.length ? landed / items.length * 100 : 0) + "%";
}
let last = performance.now();
function tick(now) {
  const dt = now - last; last = now;
  drawSphere(dt);
  if (run === "replay") {
    const want = Math.min(items.length, Math.floor(items.length * ease(Math.min(1, (now - t0) / REPLAY_MS))));
    while (released < want) release(items[order[released]]);
  }
  if (run === "live" && queue.length) {  // labels arrive in batches: spread them out so it flows
    const n = Math.max(1, Math.ceil(queue.length / 45));
    for (let i = 0; i < n && queue.length; i++) release(queue.shift());
  }
  updateStats();
  if (mode === "running") paintTimer();
  requestAnimationFrame(tick);
}
function countUp(e, to, ms) {
  const s = performance.now();
  (function f(n) { const p = Math.min(1, (n - s) / ms); e.textContent = fmt(to * ease(p)); if (p < 1) requestAnimationFrame(f); })(s);
}
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = $("confetti"), ctx = cv.getContext("2d"), dpr = devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  const cols = ["--brand-solid", "--green", "--accent", "--faint", "--ink"].map(v => css.getPropertyValue(v).trim());
  const { cx, cy } = geom(), s = performance.now();
  const ps = Array.from({ length: 200 }, () => ({ x: cx, y: cy - 40, vx: (Math.random() - .5) * 14, vy: -Math.random() * 13 - 3,
    w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: cols[Math.floor(Math.random() * cols.length)] }));
  (function f(n) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const a = Math.max(0, 1 - (n - s) / 3200);
    ps.forEach(p => { p.vy += .32; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.globalAlpha = a; ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); });
    if (a > 0) requestAnimationFrame(f);
  })(s);
}

/* ---------- time estimate ----------
   Measured on a 2020 MacBook with 1,136 files (10.7 GB): scan 125 s, duplicates 6 s,
   Claude labels about 12 s per 90 files with 4 at a time, building folders 20 s. */
function phaseEstimates(files, bytes, scan = true) {
  const batches = Math.ceil(Math.ceil(files / 30) / 3);
  return {
    scan: scan ? 4 + files * 0.025 + bytes / 1e9 * 9 : 0,
    dupes: 2 + Math.pow(files / 1000, 2) * 4,
    label: 12 + files * 0.012 + Math.ceil(batches / 4) * 14,
    apply: 2 + files * 0.018,
  };
}
const NAMES = { scan: "Looking at every file", dupes: "Finding duplicates", label: "Claude is sorting your photos", apply: "Building your folders" };
function overallProgress() {
  const j = S.job || {}; if (!j.phases || !j.phases.length) return 0;
  const est = runEstimates(), total = j.phases.reduce((s, p) => s + est[p], 0) || 1;
  let done = 0;
  for (const p of j.phases) {
    if (p === j.phase) { done += est[p] * (j.total ? j.done / j.total : 0); break; }
    done += est[p];
  }
  return j.phase === "done" ? 1 : Math.min(1, done / total);
}
let runInfo = { files: 0, bytes: 0 };
function runEstimates() { return phaseEstimates(runInfo.files, runInfo.bytes, (S.job.phases || []).includes("scan")); }
function remaining() {
  const j = S.job, est = runEstimates();
  let left = 0, seen = false;
  for (const p of j.phases) {
    if (p === j.phase) {
      seen = true;
      const spent = (j.now - j.phase_started), frac = j.total ? j.done / j.total : 0;
      const guess = frac > 0.15 ? spent / frac - spent : est[p] - spent;
      left += Math.max(2, guess);
    } else if (seen) left += est[p];
  }
  return left;
}

/* ---------- the center panel: setup, running, done ---------- */
function renderPanel() {
  const panel = $("panel");
  panel.className = "panel is-" + mode;
  if (mode === "setup") return panel.replaceChildren(setupCard());
  if (mode === "running") return panel.replaceChildren(runCard());
  panel.replaceChildren();
}

function setupCard() {
  const box = el("div", { class: "setup mx-rise" });
  const pathBox = (key, placeholder) => {
    const input = el("input", { class: "field", placeholder, value: key === "dest" ? pick.dest || "" : "", "aria-label": key === "dest" ? "Folder for the sorted copies" : "Path of a photo folder" });
    const use = el("button", { class: "mx-btn small solid", onclick: () => choose(key, input.value.trim()) }, key === "dest" ? "Use" : "Add");
    input.onkeydown = e => { if (e.key === "Enter") use.click(); if (e.key === "Escape") { pick.typing = null; renderPanel(); } };
    setTimeout(() => input.focus(), 30);
    return el("div", { class: "typed" }, input, use);
  };
  const typeLink = key => el("button", { class: "linkish", onclick: () => { pick.typing = key; renderPanel(); } }, "or type a path");
  const pk = pick.peek;
  const folderMeta = f => [f.photos && plural(f.photos, "photo"), f.videos && plural(f.videos, "video"), size(f.bytes)].filter(Boolean).join(" · ");

  // 1. photos: one or more folders, sorted together
  if (!pick.ready) {
    const n = pick.sources.length;
    box.append(el("div", { class: "q" }, el("span", { class: "n" }, "1"), el("div", {},
      el("h2", {}, n ? "Add more folders, or continue" : "Choose your photos"),
      el("p", {}, n ? "Every folder here is sorted together into one set of folders."
                    : "Add one folder or several: a phone export, a camera card, a Google Photos download. Nothing in them gets moved or deleted."))));
    if (n) box.append(el("ul", { class: "srcs", "aria-label": "Folders to sort" }, pick.sources.map((s, i) => {
      const f = pk && pk.folders && pk.folders.find(x => x.source === s);
      return el("li", {}, icon("folder"),
        el("div", { class: "src-t", title: s }, el("b", {}, base(s)), el("small", {}, f ? folderMeta(f) : pick.busy ? "Counting…" : parent(s))),
        el("button", { class: "mx-icon sm", "aria-label": `Remove ${base(s)}`, onclick: () => removeSource(i) }, icon("x")));
    })));
    if (canPick() && pick.typing !== "source") box.append(el("div", { class: "acts" },
      el("button", { class: "mx-btn" + (n ? "" : " solid big-btn"), disabled: pick.busy, onclick: () => pickFolder("source") },
        icon("folderPlus"), n ? "Add another folder" : "Add a folder"), typeLink("source")));
    else box.append(pathBox("source", S.platform === "win32" ? "D:\\Photos\\Phone" : "/Users/you/Pictures/Camera roll"));
    const last = sourcesNow();
    if (!n && last.length) box.append(el("button", { class: "linkish recent", title: last.join("\n"), onclick: () => useSources(last) },
      `Last time: ${last.map(base).join(", ")}`));
    if (n) box.append(el("div", { class: "start" },
      el("button", { class: "mx-btn solid big-btn wide", disabled: pick.busy || !pk, onclick: () => { pick.ready = true; pick.typing = null; renderPanel(); } },
        icon("arrow"), n === 1 ? "Continue with 1 folder" : `Continue with ${n} folders`),
      el("p", { class: "meta" }, pk ? `${plural(pk.photos, "photo")} · ${plural(pk.videos, "video")} · ${size(pk.bytes)} in total` : "Counting files…")));
    return box;
  }
  box.append(el("div", { class: "q done" }, el("span", { class: "n" }, icon("check")), el("div", {},
    el("h3", {}, pick.sources.length === 1 ? "Photos" : `Photos from ${pick.sources.length} folders`),
    ...pick.sources.map(s => el("div", { class: "picked", title: s }, icon("folder"), el("span", {}, pick.sources.length === 1 ? tilde(s) : base(s)))),
    pk ? el("p", { class: "meta" }, `${plural(pk.photos, "photo")} · ${plural(pk.videos, "video")} · ${size(pk.bytes)}`) : el("p", { class: "meta" }, "Counting…")),
    el("button", { class: "linkish", onclick: () => { pick.ready = false; pick.dest = null; pick.typing = null; renderPanel(); setHeader(); } }, "Change")));

  // 2. where to save
  const sug = (pk && pk.suggested_dest) || "";
  if (!pick.dest) {
    box.append(el("div", { class: "q" }, el("span", { class: "n" }, "2"), el("div", {},
      el("h2", {}, "Where should the sorted copies go?"),
      el("p", {}, pick.sources.length > 1 ? "One folder holds the sorted copies from all of them. Your originals stay where they are."
                                         : "Your originals stay where they are. On the same drive the copies take no extra space."))));
    if (canPick() && pick.typing !== "dest") box.append(el("div", { class: "acts col" },
      el("button", { class: "mx-btn solid big-btn", onclick: () => choose("dest", sug) }, icon("check"), pick.sources.length > 1 ? "Use this folder" : "Next to my photos"),
      el("p", { class: "meta mono", title: sug }, tilde(sug)),
      el("div", { class: "row" }, el("button", { class: "mx-btn small", onclick: () => pickFolder("dest") }, icon("folder"), "Choose another folder"), typeLink("dest"))));
    else box.append(pathBox("dest", sug), el("button", { class: "linkish", onclick: () => choose("dest", sug) }, `Use ${tilde(sug)}`));
    return box;
  }
  box.append(el("div", { class: "q done" }, el("span", { class: "n" }, icon("check")), el("div", {},
    el("h3", {}, "Sorted copies go to"), el("div", { class: "picked", title: pick.dest }, icon("folder"), el("span", {}, tilde(pick.dest)))),
    el("button", { class: "linkish", onclick: () => { pick.dest = null; pick.typing = null; renderPanel(); } }, "Change")));

  // 3. start
  const all = pk ? pk.photos + pk.videos : 0;
  const files = pick.sample ? Math.min(200, all) : all;
  const bytes = pk ? pk.bytes * (files / Math.max(1, all)) : 0;
  const est = phaseEstimates(files, bytes, true), total = Object.values(est).reduce((a, b) => a + b, 0);
  const needKey = pick.labeler === "jev" && !S.jev_key;
  box.append(labelerPick(files));
  if (needKey) box.append(keyForm(() => renderPanel()));
  box.append(el("div", { class: "start" },
    el("button", { class: "mx-btn solid big-btn wide", disabled: needKey, onclick: startSorting }, icon("play"), "Start sorting"),
    el("p", { class: "meta" }, icon("clock"), needKey ? " Add your Jev key to start" : pk ? ` Usually ${roughly(total)} for ${fmt(files)} files` : " Counting files…")));

  // advanced
  box.append(el("button", { class: "adv-toggle", "aria-expanded": pick.advanced, onclick: () => { pick.advanced = !pick.advanced; renderPanel(); } },
    "Advanced", icon("down")));
  if (pick.advanced) box.append(advancedBox(files));
  return box;
}

function advancedBox(files) {
  const chips = kind => cats.filter(c => c.kind === kind).map(c => el("span", { class: "fchip" }, `${c.emoji || "📁"} ${c.label}`,
    el("button", { "aria-label": `Remove ${c.label}`, onclick: () => saveCats(cats.filter(x => x !== c)) }, icon("x"))));
  const adder = kind => {
    const box = el("span", { class: "fchip add" });
    box.append(el("button", { "aria-label": `Add a ${kind} folder`, onclick: () => {
      const name = el("input", { placeholder: "Folder name", "aria-label": "Folder name" });
      const rule = el("input", { placeholder: "What goes in it", "aria-label": "What goes in it" });
      const add = () => {
        const label = name.value.trim(); if (!label) return name.focus();
        let key = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "folder", i = 2;
        while (catBy[key]) key = key.replace(/-\d+$/, "") + "-" + i++;
        const at = cats.map(c => c.kind).lastIndexOf(kind);  // keep the catch-all folder last
        const next = cats.slice(); next.splice(Math.max(0, at), 0, { key, kind, label, emoji: kind === "photo" ? "📁" : "🎬", rule: rule.value.trim() || label });
        saveCats(next);
      };
      [name, rule].forEach(i => i.onkeydown = e => { if (e.key === "Enter") add(); if (e.key === "Escape") renderPanel(); });
      box.replaceWith(el("span", { class: "newf" }, name, rule, el("button", { class: "mx-btn small solid", onclick: add }, "Add")));
      name.focus();
    } }, icon("plus")));
    return box;
  };
  return el("div", { class: "adv" },
    el("h4", {}, "Photo folders"), el("div", { class: "fchips" }, chips("photo"), adder("photo")),
    el("h4", {}, "Video folders"), el("div", { class: "fchips" }, chips("video"), adder("video")),
    el("p", { class: "meta" }, "The last folder of each kind catches everything that fits nowhere else."),
    el("h4", {}, "Sample"),
    el("label", { class: "check-row" }, el("input", { type: "checkbox", checked: pick.sample, onchange: e => { pick.sample = e.target.checked; renderPanel(); } }), "Try 200 random files first"));
}

async function saveCats(next) {
  try { S = await api("/api/categories", { categories: next.map(({ key, kind, label, emoji, rule }) => ({ key, kind, label, emoji, rule })) }); }
  catch (e) { return; }
  setCats(S.categories); buildCards(); renderPanel();
}

async function pickFolder(key) {
  const prompt = key === "source" ? "Choose a folder with photos or videos" : "Choose where to save the sorted folders";
  pick.busy = key === "source"; renderPanel();
  try {
    const r = await api("/api/pick", { prompt });
    pick.busy = false;
    if (r.path) await choose(key, r.path); else renderPanel();
  } catch (e) { pick.busy = false; renderPanel(); }
}
/* Re-count every picked folder after a change, so totals and previews cover all of them. */
async function peekSources(next, added) {
  pick.busy = true; renderPanel(); setHeader();
  try {
    const pk = await api("/api/peek", { sources: next });
    const empty = pk.folders.find(f => !f.photos && !f.videos);
    if (empty && (!added || empty.source === pk.sources[pk.sources.length - 1])) {
      toast(`No photos or videos in ${base(empty.source)}.`);
      pk.sources = pk.sources.filter(s => s !== empty.source);
      pk.folders = pk.folders.filter(f => f !== empty);
    }
    pick.sources = pk.sources; pick.peek = pk.sources.length ? pk : null;
    if (pk.previews.length) buildSphere(pk.previews.map(u => () => el("img", { src: u, alt: "" })));
  } catch (e) {}
  pick.busy = false; renderPanel(); setHeader();
}
async function choose(key, path) {
  if (!path) return toast("Pick a folder first.");
  pick.typing = null;
  if (key === "dest") { pick.dest = path; return (renderPanel(), setHeader()); }
  if (pick.sources.some(s => s.toLowerCase() === path.toLowerCase())) return (toast(`${base(path)} is already in the list.`), renderPanel());
  pick.dest = null;
  await peekSources([...pick.sources, path], true);
}
function removeSource(i) {
  const next = pick.sources.filter((_, k) => k !== i);
  pick.dest = null;
  if (!next.length) { pick.sources = []; pick.peek = null; resetStageForSetup(); renderPanel(); setHeader(); return; }
  peekSources(next, false);
}
function useSources(list) { pick.dest = null; peekSources(list.slice(), false); }

function resetStageForSetup() {
  $("sphere").replaceChildren(); tiles = [];
  $("fly").replaceChildren();
  document.body.classList.remove("is-done");
  run = "idle";
  buildCards();
}

/* Top-bar button: asks for whatever is missing, then starts. After sorting it replays. */
function sortWithClaude() {
  if (mode === "running") return;
  if (mode === "done") return resort();
  if (!pick.sources.length) return canPick() ? pickFolder("source") : (pick.typing = "source", renderPanel());
  if (!pick.ready) { pick.ready = true; return renderPanel(); }
  if (!pick.dest) return canPick() ? pickFolder("dest") : (pick.typing = "dest", renderPanel());
  startSorting();
}

async function startSorting() {
  if (!pick.sources.length || !pick.ready || !pick.dest) return sortWithClaude();
  const files = pick.peek ? pick.peek.photos + pick.peek.videos : 0;
  if (pick.labeler === "jev") {
    if (!S.jev_key && !await askKey()) return;
    if (!await confirmPaid(Math.min(files, pick.sample ? 200 : files))) return;
  }
  if (pick.labeler === "claude" && S.claude_cli === false) return toast("Claude Code isn't installed on this computer. Install it, or pick Jev under Advanced.");
  NAMES.label = pick.labeler === "jev" ? "Jev is sorting your photos" : "Claude is sorting your photos";
  try {
    S = await api("/api/sort", { sources: pick.sources, dest: pick.dest, labeler: pick.labeler, limit: pick.sample ? 200 : 0 });
  } catch (e) { return; }
  view = null; suggestions = null;
  runInfo = { files: pick.sample ? Math.min(200, files) : files, bytes: pick.peek ? pick.peek.bytes * (pick.sample ? Math.min(1, 200 / Math.max(1, files)) : 1) : 0 };
  beginRunning();
}

/* ---------- running: poll the server and animate as labels arrive ---------- */
let monitor, lastLabelsAt = 0, libraryLoaded = false, dupesMarked = false, finishing = false;
function beginRunning() {
  mode = "running"; run = "live"; libraryLoaded = false; dupesMarked = false; finishing = false;
  queue.length = 0;
  document.body.classList.remove("is-done");
  $("fly").replaceChildren();
  setHeader(); renderPanel(); buildCards();
  clearInterval(monitor);
  monitor = setInterval(pollRun, 900);
  pollRun();
}
async function pollRun() {
  let s;
  try { s = await fetch("/api/state", { cache: "no-store" }).then(r => r.json()); } catch (e) { return; }
  S = s;
  const j = S.job;
  if (!runInfo.files) runInfo = { files: S.files || 0, bytes: S.bytes || 0 };
  setPill("busy", NAMES[j.phase] || "Working");
  // after the scan, swap the preview sphere for the real library
  if (!libraryLoaded && j.phase && j.phase !== "scan") {
    libraryLoaded = true;
    await loadLibrary(false);
    runInfo = { files: items.length, bytes: items.reduce((s, r) => s + r.bytes, 0) };
    buildCards(); sphereFromItems(); setHeader();
  }
  if (libraryLoaded && !dupesMarked && ["label", "apply", "done"].includes(j.phase)) {
    dupesMarked = true;
    const d = await getJSON("dupes.json");
    dupeIds = new Set((d || []).flatMap(g => g.dupes));
    items.forEach(it => it.dupe = dupeIds.has(it.id));
  }
  if (libraryLoaded && ["label", "apply", "done"].includes(j.phase) && performance.now() - lastLabelsAt > 1200) {
    lastLabelsAt = performance.now();
    const live = await fetch("/api/labels", { cache: "no-store" }).then(r => r.json()).catch(() => ({}));
    for (const [id, key] of Object.entries(live)) {
      const it = byId[id];
      if (it && !flown.has(it.id) && !queue.includes(it)) { it.cat = key; queue.push(it); }
    }
  }
  renderPanel();
  if (!j.running) {
    clearInterval(monitor);
    if (j.code !== 0) { setPill(null, "Stopped"); toast("Sorting stopped. See the details in the panel."); return; }
    // final labels (with any hand moves), then let the rest fly in
    const final = await getJSON("labels.json") || {};
    items.forEach(it => { if (final[it.id]) it.cat = final[it.id]; if (!flown.has(it.id) && !queue.includes(it)) queue.push(it); });
    finishing = true;
    if (landed >= items.length) celebrate();
  }
}
function runCard() {
  const j = S.job || {};
  const failed = !j.running && j.code && j.code !== 0;
  const steps = (j.phases || []).map(p => {
    const idx = j.phases.indexOf(p), cur = j.phases.indexOf(j.phase);
    const state = j.phase === "done" || idx < cur ? "ok" : p === j.phase ? (failed ? "bad" : "now") : "";
    return el("li", { class: state }, state === "ok" ? icon("check") : el("i", {}), { scan: "Scan", dupes: "Duplicates", label: "Label", apply: "Folders" }[p]);
  });
  const pct = j.total ? Math.round(j.done / j.total * 100) : 0;
  return el("div", { class: "run" },
    el("div", { class: "run-h" }, el("b", {}, failed ? "Something went wrong" : NAMES[j.phase] || "Getting ready"),
      el("span", { class: "num", id: "timer" }, "")),
    el("div", { class: "pbar" }, el("i", { style: `width:${failed ? 100 : pct}%` })),
    el("ol", { class: "phases" }, steps),
    failed ? el("pre", { class: "log" }, (j.log || []).slice(-8).join("\n")) : null,
    failed ? el("button", { class: "mx-btn small solid", onclick: startSorting }, "Try again") : null);
}
function paintTimer() {
  const t = $("timer"); if (!t || !S.job || !S.job.started) return;
  const now = Date.now() / 1000;
  const elapsed = S.job.running ? now - S.job.started : S.job.now - S.job.started;
  const left = S.job.running ? remaining() - (now - S.job.now) : 0;
  t.textContent = `${mmss(Math.max(0, elapsed))} · ${S.job.running ? (left > 5 ? roughly(left) + " left" : "almost done") : "done"}`;
}

/* ---------- dialogs: edit folders, browse a folder, view a photo, paid confirm ---------- */
function closeAll() { $("overlay").replaceChildren(); document.removeEventListener("keydown", lbKeys); }
function overlay(...nodes) { closeAll(); $("overlay").append(...nodes); paintIcons($("overlay")); }
addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector(".lightbox")) closeAll(); });

function confirmPaid(n, what = "files", title = "Label with Jev") {
  return new Promise(res => {
    const done = v => { closeAll(); res(v); };
    overlay(el("div", { class: "fb-scrim", onclick: e => e.target === e.currentTarget && done(false) },
      el("div", { class: "fb-dialog pc", role: "dialog" },
        el("div", { class: "fb-head" }, el("h2", {}, title), el("button", { class: "mx-icon", onclick: () => done(false), "aria-label": "Close" }, icon("x"))),
        el("div", { class: "pc-list" }, el("div", { class: "pc-choice" },
          el("div", {}, el("b", {}, `${plural(n, what.replace(/s$/, ""), what)}, about ${fmt(n * tokensPerFile())} tokens`),
            el("p", {}, `Sends a small 280px preview of each ${what.replace(/s$/, "")} to TypeSafe's Jev model, never the original. With ${cats.length} folders each one costs about ${fmt(tokensPerFile())} tokens. Check the per-token price on console.typesafe.ai.`)),
          el("button", { class: "mx-btn solid", onclick: () => done(true) }, "Spend tokens"))),
        el("p", { class: "pc-note" }, "Anything Jev already labelled with these exact folders is reused for free. Adding or changing a folder means every file is asked again."))));
  });
}

function openFolders() {
  const draft = cats.map(c => ({ ...c }));
  const list = el("div", { class: "folder-list" });
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "folder";
  function row(c) {
    const seg = el("div", { class: "mx-seg" }, ["photo", "video"].map(k => el("button", { "aria-pressed": c.kind === k, onclick: () => { c.kind = k; render(); } }, k === "photo" ? "Photos" : "Videos")));
    return el("div", { class: "folder-row" },
      el("input", { class: "emoji", value: c.emoji || "📁", "aria-label": "Emoji", oninput: e => c.emoji = e.target.value }),
      el("input", { value: c.label, placeholder: "Folder name", "aria-label": "Folder name", oninput: e => c.label = e.target.value }),
      el("input", { class: "rule", value: c.rule || "", placeholder: "What goes in here, in plain words", "aria-label": "Rule", oninput: e => c.rule = e.target.value }),
      seg,
      el("button", { class: "mx-icon", "aria-label": `Delete ${c.label}`, onclick: () => { draft.splice(draft.indexOf(c), 1); render(); } }, icon("trash")));
  }
  function render() {
    list.replaceChildren(el("h4", {}, "Photo folders"), ...draft.filter(c => c.kind === "photo").map(row),
      el("h4", {}, "Video folders"), ...draft.filter(c => c.kind === "video").map(row));
    paintIcons(list);
  }
  const add = kind => () => { draft.push({ key: "", kind, label: "", emoji: kind === "photo" ? "📁" : "🎬", rule: "" }); render(); };
  async function saveIt() {
    for (const c of draft) {
      if (!c.label.trim()) return toast("Every folder needs a name.");
      c.label = c.label.trim(); c.rule = (c.rule || "").trim() || c.label;
      if (!c.key) { let k = slug(c.label), i = 2; while (draft.some(d => d !== c && d.key === k)) k = slug(c.label) + "-" + i++; c.key = k; }
    }
    await saveCats(draft);
    closeAll();
    if (mode === "done") toast("Saved. Press New sort and sort again so files can use the new folders.");
  }
  render();
  overlay(el("div", { class: "fb-scrim", onclick: e => e.target === e.currentTarget && closeAll() },
    el("div", { class: "fb-dialog", role: "dialog", "aria-label": "Edit folders" },
      el("div", { class: "fb-head" }, el("h2", {}, "Folders"), el("button", { class: "mx-icon", onclick: closeAll, "aria-label": "Close" }, icon("x"))),
      el("div", { class: "fb-rows" }, list,
        el("p", { class: "note" }, "The rule is what Claude reads, so describe each folder the way you'd explain it to a friend.")),
      el("div", { class: "fb-foot" },
        el("button", { class: "mx-btn", onclick: add("photo") }, icon("plus"), "Photo folder"),
        el("button", { class: "mx-btn", onclick: add("video") }, icon("plus"), "Video folder"),
        el("span", { class: "spacer" }),
        el("button", { class: "mx-btn ghost", onclick: closeAll }, "Cancel"),
        el("button", { class: "mx-btn solid", onclick: saveIt }, "Save folders")))));
}

function openFolder(c) {
  const all = items.filter(i => c.key === "_dupes" ? i.dupe : !i.dupe && i.cat === c.key);
  const grid = el("div", { class: "browse" });
  let shown = 0;
  const more = () => {
    grid.querySelector(".more")?.remove();
    const from = shown;
    all.slice(from, from + 120).forEach((it, k) => grid.append(el("button", { onclick: () => lightbox(all, from + k), "aria-label": it.name },
      el("img", { src: it.src, alt: "", loading: "lazy" }), it.kind === "video" ? el("span", { class: "vid" }, "▶ " + (it.duration ? Math.round(it.duration) + "s" : "video")) : null)));
    shown += 120;
    if (shown < all.length) grid.append(el("button", { class: "mx-btn more", onclick: more }, `Show ${fmt(Math.min(120, all.length - shown))} more`));
  };
  more();
  overlay(el("div", { class: "fb-scrim", onclick: e => e.target === e.currentTarget && closeAll() },
    el("div", { class: "fb-dialog wide", role: "dialog", "aria-label": c.label },
      el("div", { class: "fb-head" }, el("h2", {}, c.emoji || "📁", ` ${c.label}`, el("span", { class: "mx-count" }, fmt(all.length))),
        el("div", { class: "acts" },
          S.sorted && !DEMO ? el("button", { class: "mx-btn small", onclick: () => api("/api/open", { folder: c.key === "_dupes" ? "_Review/duplicates" : c.label.replace(/&/g, "and").replace(/\//g, "-") }) }, icon("folder"), "Open in Finder") : null,
          el("button", { class: "mx-icon", onclick: closeAll, "aria-label": "Close" }, icon("x")))),
      all.length ? grid : el("p", { class: "mx-empty", style: "padding:22px" }, "Nothing in this folder yet."))));
}

let lbKeys = () => {};
function lightbox(list, i) {
  const it = list[i];
  const full = DEMO ? it.src : `/api/file/${it.id}`;
  const media = it.kind === "video" && !DEMO ? el("video", { src: full, controls: true, autoplay: true, playsinline: true, poster: it.src }) : el("img", { src: full, alt: it.name });
  const move = el("select", { class: "mx-select", "aria-label": "Move to folder", onchange: async e => {
    const key = e.target.value;
    try { await api("/api/move", { id: it.id, key }); } catch (err) { return; }
    it.cat = key; it.dupe = false; dupeIds.delete(it.id);
    toast(`Moved to ${catBy[key].label}. It moves on disk the next time you sort.`);
    fillStatic(); showDone(false);
  } }, cats.filter(c => c.kind === it.kind).map(c => el("option", { value: c.key, selected: c.key === it.cat }, `${c.emoji || ""} ${c.label}`)));
  const box = el("div", { class: "lightbox", role: "dialog", "aria-label": it.name },
    el("div", { class: "media" }, media),
    el("div", { class: "bar" },
      exInfo(it, list, i, () => lightbox(list, i)),
      el("b", {}, it.name), el("small", {}, `${size(it.bytes)}${it.taken ? " · " + new Date(it.taken * 1000).toLocaleDateString() : ""} · ${i + 1} of ${fmt(list.length)}`),
      el("span", { class: "spacer" }),
      el("small", {}, "Move to"), move,
      DEMO ? null : el("button", { class: "mx-btn small", onclick: () => api("/api/open", { id: it.id }) }, icon("reveal"), "Show original")),
    el("button", { class: "nav prev", "aria-label": "Previous", onclick: () => i > 0 && lightbox(list, i - 1) }, icon("left")),
    el("button", { class: "nav next", "aria-label": "Next", onclick: () => i < list.length - 1 && lightbox(list, i + 1) }, icon("right")),
    el("button", { class: "mx-icon close", "aria-label": "Close", onclick: () => { box.remove(); document.removeEventListener("keydown", lbKeys); } }, icon("x")));
  document.querySelector(".lightbox")?.remove();
  document.removeEventListener("keydown", lbKeys);
  lbKeys = e => {
    if (e.target.matches && e.target.matches("select, input")) return;
    const k = { 1: "good", 2: "ok", 3: "skip" }[e.key];
    if (k && exOf(it).k) { setKeep([it], k).then(ok => ok && lightbox(list, i)); return; }
    if (e.key === "ArrowLeft" && i > 0) lightbox(list, i - 1);
    if (e.key === "ArrowRight" && i < list.length - 1) lightbox(list, i + 1);
    if (e.key === "Escape") { box.remove(); document.removeEventListener("keydown", lbKeys); }
  };
  document.addEventListener("keydown", lbKeys);
  $("overlay").append(box);
  paintIcons(box);
}

/* ---------- folder ideas: after sorting, Claude suggests new folders that fit this library ---------- */
async function loadSuggestions() {
  const j = S.has_suggestions ? await getJSON("suggestions.json") : null;
  suggestions = j && j.fp === S.suggest_fp ? j : null;
  renderSuggest();
}
function renderSuggest() {
  const box = $("suggest");
  if (!box) return;
  if (DEMO || mode !== "done") return box.replaceChildren();
  if (suggesting) return box.replaceChildren(
    el("button", { class: "mx-btn small", disabled: true, "aria-busy": "true" }, el("span", { class: "spin", "aria-hidden": "true" }), "Claude is looking at your folders…"),
    el("small", {}, "Usually under a minute"));
  if (pendingResort) return box.replaceChildren(
    el("button", { class: "mx-btn small solid", onclick: resort }, icon("play"), "Sort again with the new folders"),
    el("small", {}, "Files can only move into new folders after sorting again"));
  const n = suggestions ? suggestions.items.length : 0;
  if (suggestions && n) return box.replaceChildren(
    el("button", { class: "mx-btn small solid", onclick: openSuggestions }, icon("sparkles"), `See ${n} folder idea${n === 1 ? "" : "s"}`),
    el("button", { class: "linkish", onclick: askSuggestions }, "Ask again"));
  if (suggestions) return box.replaceChildren(
    el("small", {}, "No new folder ideas: your folders already fit."),
    el("button", { class: "linkish", onclick: askSuggestions }, "Ask again"));
  box.replaceChildren(
    el("button", { class: "mx-btn small", onclick: askSuggestions }, icon("sparkles"), "Suggest new folders"),
    el("small", {}, "Claude looks at the leftovers and unsure picks. Free with your Claude plan."));
}
async function askSuggestions() {
  if (S.claude_cli === false) return toast("Claude Code isn't installed on this computer, so it can't suggest folders.");
  try { S = await api("/api/suggest", {}); } catch (e) { return; }
  suggesting = true; renderSuggest(); setPill("busy", "Claude is looking at your folders");
  const poll = setInterval(async () => {
    let s; try { s = await fetch("/api/state", { cache: "no-store" }).then(r => r.json()); } catch (e) { return; }
    S = s;
    if (S.job.running) return;
    clearInterval(poll); suggesting = false; setPill("live", "Sorted");
    if (S.job.code !== 0) {
      const why = (S.job.log || []).filter(l => l && !l.startsWith("$") && !l.startsWith("  try")).pop();
      toast(why || "Claude couldn't suggest folders this time. Try again in a minute.");
      return renderSuggest();
    }
    await loadSuggestions();
    if (suggestions && suggestions.items.length) openSuggestions();
  }, 1500);
}
let pendingResort = false;
function openSuggestions() {
  const ideas = suggestions.items.map(s => ({ ...s, on: true }));
  const foot = el("button", { class: "mx-btn solid" });
  const sync = () => { const n = ideas.filter(i => i.on).length; foot.textContent = n ? `Add ${n} folder${n === 1 ? "" : "s"}` : "Add folders"; foot.disabled = !n; };
  const row = idea => {
    const examples = idea.ids.map(id => byId[id]).filter(Boolean).slice(0, 8);
    const from = idea.from.map(k => catBy[k] && catBy[k].label).filter(Boolean);
    const id = "idea-" + Math.random().toString(36).slice(2, 8);
    return el("div", { class: "idea" + (idea.on ? " on" : "") },
      el("input", { type: "checkbox", id, checked: idea.on, onchange: e => { idea.on = e.target.checked; e.target.closest(".idea").classList.toggle("on", idea.on); sync(); } }),
      el("div", { class: "idea-b" },
        el("label", { for: id, class: "idea-h" }, el("span", { "aria-hidden": "true" }, idea.emoji || (idea.kind === "photo" ? "📁" : "🎬")),
          el("b", {}, idea.label), el("span", { class: "kind" }, idea.kind === "photo" ? "Photos" : "Videos")),
        el("p", {}, idea.rule),
        idea.why || from.length ? el("small", {}, [idea.why, from.length ? `Files would come from ${from.join(", ")}.` : ""].filter(Boolean).join(" ")) : null,
        examples.length ? el("div", { class: "idea-x", "aria-label": "Example files" }, examples.map(it => el("img", { src: it.src, alt: it.name, loading: "lazy" }))) : null));
  };
  async function add() {
    const chosen = ideas.filter(i => i.on);
    const next = cats.slice();
    const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "folder";
    for (const idea of chosen) {
      let key = slug(idea.label), k = 2;
      while (next.some(c => c.key === key)) key = slug(idea.label) + "-" + k++;
      const at = next.map(c => c.kind).lastIndexOf(idea.kind);  // keep the catch-all folder last
      next.splice(Math.max(0, at), 0, { key, kind: idea.kind, label: idea.label, emoji: idea.emoji || (idea.kind === "photo" ? "📁" : "🎬"), rule: idea.rule });
    }
    await saveCats(next);
    closeAll();
    pendingResort = true; suggestions = null;
    fillStatic(); showDone(false);
    toast(`Added ${chosen.length} folder${chosen.length === 1 ? "" : "s"}. Sort again to fill ${chosen.length === 1 ? "it" : "them"}.`);
  }
  foot.onclick = add; sync();
  overlay(el("div", { class: "fb-scrim", onclick: e => e.target === e.currentTarget && closeAll() },
    el("div", { class: "fb-dialog", role: "dialog", "aria-label": "Folder ideas" },
      el("div", { class: "fb-head" }, el("h2", {}, "Folder ideas"), el("button", { class: "mx-icon", onclick: closeAll, "aria-label": "Close" }, icon("x"))),
      el("div", { class: "fb-rows ideas" }, ideas.map(row),
        el("p", { class: "note" }, `Claude looked at ${fmt(suggestions.looked_at)} files: the ones in the catch-all folders, the ones the sorter was unsure about, and a sample of your biggest folders.`)),
      el("div", { class: "fb-foot" },
        el("small", { class: "foot-note" }, "Nothing moves until you sort again."),
        el("span", { class: "spacer" }),
        el("button", { class: "mx-btn ghost", onclick: closeAll }, "Not now"),
        foot))));
}
async function resort() {
  pick.sources = sourcesNow(); pick.ready = true; pick.dest = S.sorted;
  const ph = allItems.filter(i => i.kind === "photo").length;
  pick.peek = { photos: ph, videos: allItems.length - ph, bytes: allItems.reduce((s, r) => s + r.bytes, 0), folders: [] };
  const was = pendingResort;
  pendingResort = false;
  await startSorting();
  if (mode !== "running") { pendingResort = was; renderSuggest(); }
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- who sorts: Claude or Jev, and the Jev key ---------- */
async function setLabeler(k) {
  if (k === "jev" && !S.jev_key && mode !== "setup" && !await askKey()) return renderWho();
  pick.labeler = k;
  try { localStorage.setItem("labeler", k); } catch (e) {}
  renderPanel(); setHeader();
}
/* top bar: who sorts the next run. Shown whenever a sort can start (setup and after sorting). */
function renderWho() {
  const box = $("who");
  box.hidden = DEMO || mode === "running" || mode === "loading";
  if (box.hidden) return box.replaceChildren();
  const opt = (k, label) => el("button", { role: "radio", "aria-checked": pick.labeler === k, "aria-pressed": pick.labeler === k,
    title: k === "jev" ? "TypeSafe's image model, billed per file" : "Uses your Claude plan", onclick: () => setLabeler(k) }, label);
  box.replaceChildren(el("span", { class: "who-l", id: "who-l" }, "Sorted by"),
    el("div", { class: "mx-seg", role: "radiogroup", "aria-labelledby": "who-l" }, opt("claude", "Claude"), opt("jev", "Jev")));
}
function labelerPick(files) {
  const opt = (k, label) => el("button", { role: "radio", "aria-checked": pick.labeler === k, "aria-pressed": pick.labeler === k,
    onclick: () => setLabeler(k) }, label, k === "jev" ? el("span", { class: "paid" }, "PAID") : null);
  const note = pick.labeler === "claude" ? "Uses your Claude plan. No key needed."
    : S.jev_key ? `TypeSafe's image model. About ${fmt(files * tokensPerFile())} tokens for ${plural(files, "file")}; you confirm first.`
    : "TypeSafe's image model, billed per file. It needs your API key.";
  return el("div", { class: "labeler" },
    el("div", { class: "labeler-r" }, el("span", { class: "labeler-l", id: "lab-l" }, "Sorted by"),
      el("div", { class: "mx-seg", role: "radiogroup", "aria-labelledby": "lab-l" }, opt("claude", "Claude"), opt("jev", "Jev"))),
    el("p", { class: "meta" }, note));
}
function keyForm(onSaved) {
  const id = "jevkey-" + Math.random().toString(36).slice(2, 7);
  const input = el("input", { id, class: "field", type: "password", autocomplete: "off", spellcheck: "false", placeholder: "Paste your Jev API key" });
  const save = el("button", { class: "mx-btn small solid", onclick: async () => {
    const key = input.value.trim();
    if (!key) return input.focus();
    save.disabled = true;
    try { S = await api("/api/jev-key", { key }); } catch (e) { save.disabled = false; input.focus(); return; }
    input.value = "";
    toast("Jev key saved on this computer.");
    onSaved();
  } }, icon("key"), "Save key");
  input.onkeydown = e => { if (e.key === "Enter") save.click(); };
  setTimeout(() => input.focus(), 30);
  return el("div", { class: "keybox" },
    el("label", { for: id }, "Jev API key"),
    el("div", { class: "keybox-r" }, input, save),
    el("small", {}, "Kept in the .env file in the sorter's folder, on this computer only. Get a key at console.typesafe.ai."));
}
function askKey() {
  return new Promise(res => {
    const done = v => { closeAll(); res(v); };
    overlay(el("div", { class: "fb-scrim", onclick: e => e.target === e.currentTarget && done(false) },
      el("div", { class: "fb-dialog pc", role: "dialog", "aria-label": "Add your Jev key" },
        el("div", { class: "fb-head" }, el("h2", {}, "Add your Jev key"), el("button", { class: "mx-icon", onclick: () => done(false), "aria-label": "Close" }, icon("x"))),
        el("div", { class: "fb-rows" }, keyForm(() => done(true))))));
  });
}

/* ---------- tabs: Folders | By date | Highlights ---------- */
let tab = ["date", "highlights", "picks"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "folders";
function renderTabs() {
  const box = $("tabs");
  box.hidden = mode !== "done" || DEMO;
  document.body.dataset.tab = box.hidden ? "folders" : tab;
  if (box.hidden) return box.replaceChildren();
  const h = S.highlights;
  const t = (k, label, ic, n) => el("button", { role: "tab", id: "tab-" + k, "aria-selected": tab === k, "aria-pressed": tab === k, "aria-controls": "pane",
    onclick: () => showTab(k) }, icon(ic), label, n ? el("em", {}, fmt(n)) : null);
  const hlTab = t("highlights", "Highlights", "film", hlRunning() ? null : h && h.kept);
  if (hlRunning()) hlTab.append(el("em", { class: "tab-run" }, el("span", { class: "spin", "aria-hidden": "true" }), `${hlProgress().pct}%`));
  const pkTab = t("picks", "Picks", "star", exRunning() ? null : S.extras && S.extras.ai && ex ? Object.values(ex).filter(e => e.k === "good").length : null);
  if (exRunning()) pkTab.append(el("em", { class: "tab-run" }, el("span", { class: "spin", "aria-hidden": "true" }), `${exProgress().pct}%`));
  box.replaceChildren(t("folders", "Folders", "folder"), pkTab, t("date", "By date", "calendar"), hlTab);
}
function showTab(k) {
  tab = k;
  history.replaceState(null, "", location.pathname + location.search + (k === "folders" ? "" : "#" + k));
  renderTabs();
  $("pane").setAttribute("aria-labelledby", "tab-" + k);
  if (k === "date") renderDates();
  else if (k === "highlights") renderHighlights();
  else if (k === "picks") renderPicks();
  else $("pane").replaceChildren();
  if (k !== "picks") { picksPaint = null; document.querySelector(".picks-menu")?.remove(); }
}
addEventListener("keydown", e => {  // arrow keys move between tabs
  if (!e.target.closest || !e.target.closest("#tabs") || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const order = ["folders", "picks", "date", "highlights"], next = order[(order.indexOf(tab) + (e.key === "ArrowRight" ? 1 : 3)) % 4];
  showTab(next); $("tab-" + next).focus();
});

/* ---------- By date: every file on the day it was taken ---------- */
let dates = null, datesPoll = null, dateKind = "all";
const dayName = (d, years) => new Date(d + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(years > 1 ? { year: "numeric" } : {}) });
const longDay = d => new Date(d + "T12:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
async function fetchDates() {
  const j = await fetch("/api/dates", { cache: "no-store" }).then(r => r.json()).catch(() => null);
  if (j) dates = j;
  return j;
}
function datesLoading() {
  const d = dates || { done: 0, total: 0 };
  return el("div", { class: "pane-wait" },
    el("div", { class: "spin", "aria-hidden": "true" }),
    el("b", {}, "Reading when each file was taken"),
    el("small", {}, d.total ? `${fmt(d.done)} of ${fmt(d.total)} files. This happens once.` : "This happens once."),
    el("div", { class: "pbar" }, el("i", { style: `width:${d.total ? Math.round(d.done / d.total * 100) : 4}%` })));
}
async function renderDates() {
  const pane = $("pane");
  if (!dates || !dates.ready) {
    pane.replaceChildren(datesLoading());
    await fetchDates();
    if (!dates) return pane.replaceChildren(el("p", { class: "mx-empty" }, "Couldn't read the dates. Reload the page to try again."));
    if (!dates.ready) {
      clearInterval(datesPoll);
      datesPoll = setInterval(async () => {
        await fetchDates();
        if (tab !== "date") return;
        if (dates.ready) { clearInterval(datesPoll); datesPoll = null; renderDates(); }
        else pane.replaceChildren(datesLoading());
      }, 1000);
      return;
    }
  }
  if (tab !== "date") return;
  const when = id => dates.dates[id];
  const shown = items.filter(it => !it.dupe && (dateKind === "all" || it.kind === dateKind));
  const groups = new Map();
  for (const it of shown) {
    const w = when(it.id); it.taken = w ? Date.parse(w) / 1000 : null;
    const day = w ? w.slice(0, 10) : "none";
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(it);
  }
  const days = [...groups.keys()].sort((a, b) => a === "none" ? 1 : b === "none" ? -1 : a < b ? -1 : 1);
  days.forEach(d => groups.get(d).sort((a, b) => (when(a.id) || "").localeCompare(when(b.id) || "") || a.name.localeCompare(b.name)));
  const real = days.filter(d => d !== "none"), years = new Set(real.map(d => d.slice(0, 4))).size;
  const ph = items.filter(it => !it.dupe && it.kind === "photo").length, vi = items.filter(it => !it.dupe && it.kind === "video").length;
  const kind = (k, label, n) => el("button", { "aria-pressed": dateKind === k, onclick: () => { dateKind = k; renderDates(); } }, label, el("em", {}, fmt(n)));
  const range = real.length ? `${plural(real.length, "day")}, ${dayName(real[0], 2)} to ${dayName(real[real.length - 1], 2)}` : "No dates found";

  const body = el("div", { class: "days-body", tabindex: "-1" });
  const rail = el("nav", { class: "days-rail", "aria-label": "Jump to a day" });
  const railBtn = {};
  for (const d of days) {
    const its = groups.get(d);
    const p = its.filter(i => i.kind === "photo").length, v = its.length - p;
    const top = Object.entries(its.reduce((m, i) => (m[i.cat] = (m[i.cat] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([k, n]) => catBy[k] ? `${catBy[k].label} ${fmt(n)}` : null).filter(Boolean);
    const sec = el("section", { class: "day", id: "day-" + d, "aria-label": d === "none" ? "No date" : longDay(d) },
      el("header", { class: "day-h" },
        el("h2", {}, d === "none" ? "No date" : dayName(d, years)),
        el("span", { class: "day-meta" }, [p && plural(p, "photo"), v && plural(v, "video")].filter(Boolean).join(" · ")),
        top.length ? el("span", { class: "day-top" }, top.join(" · ")) : null),
      el("div", { class: "day-grid" }, its.map((it, i) => el("button", { class: "tile", onclick: () => lightbox(its, i),
        "aria-label": `${it.name}${when(it.id) ? ", " + when(it.id).slice(11) : ""}` },
        el("img", { src: it.src, alt: "", loading: "lazy", decoding: "async" }),
        it.kind === "video" ? el("span", { class: "vid" }, "▶ " + mmss(it.duration || 0)) : null))));
    body.append(sec);
    const b = el("button", { onclick: () => sec.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }) },
      el("span", {}, d === "none" ? "No date" : dayName(d, years)), el("em", {}, fmt(its.length)));
    railBtn[d] = b;
    rail.append(b);
  }
  pane.replaceChildren(
    el("div", { class: "pane-bar" },
      el("div", { class: "mx-chips sub", role: "group", "aria-label": "Show" }, kind("all", "Everything", ph + vi), kind("photo", "Photos", ph), kind("video", "Videos", vi)),
      el("span", { class: "pane-note" }, range + (dupeIds.size ? " · duplicates left out" : ""))),
    shown.length ? el("div", { class: "days" }, rail, body) : el("p", { class: "mx-empty" }, "Nothing to show here."));
  paintIcons(pane);
  const io = new IntersectionObserver(es => {  // the day in view is marked in the rail
    const top = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!top) return;
    Object.values(railBtn).forEach(b => b.removeAttribute("aria-current"));
    const b = railBtn[top.target.id.slice(4)];
    if (b) { b.setAttribute("aria-current", "true"); b.scrollIntoView({ block: "nearest" }); }
  }, { root: body, rootMargin: "0px 0px -70% 0px" });
  body.querySelectorAll(".day").forEach(s => io.observe(s));
}

/* ---------- Highlights: the best moments of long videos, as clips ---------- */
let hl = null, hlFilter = "all", hlPoll = null;
const HL_NAMES = { hl_find: "Finding the best moments", hl_label: "Jev is sorting the clips", hl_cut: "Saving clips" };
const vidCats = () => cats.filter(c => c.kind === "video");
async function loadHighlights() { hl = S.highlights ? await getJSON("highlights.json") : null; }
function longVideos() { return allItems.filter(it => it.kind === "video" && it.ext !== ".insv" && (it.duration || 0) >= 12); }
async function runHl(step, done) {
  try { S = await api("/api/run", { step }); } catch (e) { return; }
  watchHl(done);
}
const hlRunning = () => !!(S.job && S.job.running && /^hl_/.test(S.job.step || ""));
/* While a highlights step runs, every tab shows it: the top pill, the Highlights tab and its pane. Survives reloads. */
function watchHl(done) {
  clearInterval(hlPoll);
  const paint = () => {
    const p = hlProgress();
    setPill("busy", `${HL_NAMES[S.job.step] || "Working"} · ${p.pct}%`);
    renderTabs();
    if (tab === "highlights") renderHighlights();
  };
  paint();
  hlPoll = setInterval(async () => {
    let s; try { s = await fetch("/api/state", { cache: "no-store" }).then(r => r.json()); } catch (e) { return; }
    S = s;
    if (S.job.running) return paint();
    clearInterval(hlPoll); hlPoll = null;
    setPill("live", "Sorted");
    const lines = (S.job.log || []).filter(l => l && !l.startsWith("$") && !l.startsWith("CLIPS"));
    const last = lines.pop() || "";
    if (S.job.code !== 0) toast(last || "That stopped early. Try again.");
    hl = null;
    await loadHighlights();
    renderTabs();
    if (tab === "highlights") renderHighlights();
    if (S.job.code === 0) (done || (l => toast(l.replace(/^Done: /, ""))))(last);
  }, 1500);
}
/* find has two parts: reading each video (most of the time), then a preview per clip */
function hlProgress() {
  const j = S.job || {};
  const log = j.log || [];
  const clips = +((log.filter(l => /^CLIPS \d+/.test(l)).pop() || "").split(" ")[1] || 0);
  const found = log.find(l => l.startsWith("Found"));
  const previews = j.step === "hl_find" && !!found;
  const frac = j.total ? j.done / j.total : 0;
  const pct = Math.round(j.step === "hl_find" ? (previews ? 85 + frac * 15 : frac * 85) : frac * 100);
  const spent = (j.now || 0) - (j.phase_started || j.now || 0);
  let left = null;
  if (j.step === "hl_find" && !previews && j.done >= 2) left = spent / j.done * (j.total - j.done) + (clips / j.done * j.total) * 0.35;
  else if (previews) left = (j.total - j.done) * 0.35;
  else if (j.done >= 3) left = spent / j.done * (j.total - j.done);
  return { pct: Math.min(99, pct), clips: previews ? +(found.match(/\d+/) || [0])[0] : clips, previews, left, spent };
}
function hlBusy() {
  const j = S.job || {}, p = hlProgress();
  const what = j.step === "hl_find"
    ? (p.previews ? `Making previews: ${fmt(j.done)} of ${fmt(j.total)} clips` : `Reading video ${fmt(j.done)} of ${fmt(j.total)}`)
    : j.total ? `${fmt(j.done)} of ${fmt(j.total)}` : "Starting…";
  const time = [p.spent > 5 ? `${mmss(p.spent)} so far` : null, p.left != null ? (p.left > 50 ? roughly(p.left) + " left" : "almost done") : null].filter(Boolean).join(" · ");
  return el("div", { class: "pane-wait", role: "status" },
    el("div", { class: "spin", "aria-hidden": "true" }),
    el("b", {}, HL_NAMES[j.step] || "Working"),
    el("small", {}, what),
    el("div", { class: "pbar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": p.pct, "aria-label": "Progress" },
      el("i", { style: `width:${Math.max(3, p.pct)}%` })),
    el("div", { class: "hl-stats" },
      el("span", {}, el("b", {}, `${p.pct}%`), " done"),
      j.step === "hl_find" && p.clips ? el("span", {}, el("b", {}, fmt(p.clips)), " moments found so far") : null,
      time ? el("span", {}, time) : null),
    j.step === "hl_find" ? el("small", { class: "soft" }, "Runs on this computer and keeps going if you switch tabs. Your videos are only read.") : null);
}
function hlEmpty() {
  const vids = longVideos(), mins = vids.reduce((s, v) => s + v.duration, 0) / 60;
  const skipped = allItems.filter(it => it.ext === ".insv").length;
  if (!vids.length) return el("div", { class: "pane-empty" }, icon("film"), el("h2", {}, "No long videos here"),
    el("p", {}, "Highlights come from videos of 12 seconds or more. Shorter ones are already in your video folders."));
  return el("div", { class: "pane-empty" }, icon("film"),
    el("h2", {}, "Find the best moments in your videos"),
    el("p", {}, `Looks through ${plural(vids.length, "video")} (${fmt(mins)} minutes) for movement, sudden sound and good light, and picks a few short clips from each. Each clip starts in the folder its video went to.`),
    el("button", { class: "mx-btn solid big-btn", onclick: () => runHl("hl_find") }, icon("sparkles"), "Find highlights"),
    el("small", {}, `Free, on this computer. Usually ${roughly(mins * 1.3 + 15)}.` + (skipped ? ` ${plural(skipped, "360° video")} skipped.` : "")));
}
async function editClips(list, change) {
  try { await api("/api/highlights/edit", { ids: list.map(c => c.id), ...change }); } catch (e) { return false; }
  list.forEach(c => { Object.assign(c, change); if (change.key) c.by = "hand"; });
  S.highlights = { ...S.highlights, kept: hl.items.filter(c => c.keep !== false).length };
  renderTabs();
  return true;
}
function folderSelect(c, onChange, cls = "mx-select") {
  return el("select", { class: cls, "aria-label": `Folder for ${c.name} at ${mmss(c.start)}`, onchange: async e => {
    if (await editClips([c], { key: e.target.value })) onChange(); else e.target.value = c.key;
  } }, vidCats().map(k => el("option", { value: k.key, selected: k.key === c.key }, `${k.emoji || ""} ${k.label}`)));
}
function clipCard(c, list, i, refresh) {
  const off = c.keep === false;
  const keep = el("button", { class: "keep", "aria-pressed": !off, title: off ? "Put this clip back" : "Leave this clip out",
    onclick: async () => { if (await editClips([c], { keep: off })) refresh(); } }, icon(off ? "plus" : "check"), off ? "Left out" : "Keep");
  return el("article", { class: "clip" + (off ? " off" : "") },
    el("button", { class: "clip-f", onclick: () => playClip(list, i, refresh), "aria-label": `Play ${c.name} from ${mmss(c.start)} to ${mmss(c.end)}` },
      el("img", { src: `${BASE}hl/${c.id}.jpg`, alt: "", loading: "lazy", decoding: "async" }),
      el("span", { class: "dur" }, `${c.end - c.start}s`),
      el("span", { class: "playi", "aria-hidden": "true" }, icon("play"))),
    el("div", { class: "clip-b" },
      el("div", { class: "clip-t" }, el("b", { title: c.path }, c.name), el("small", {}, `${mmss(c.start)} to ${mmss(c.end)}`)),
      el("div", { class: "clip-r" }, folderSelect(c, refresh, "mx-select sm"), keep)));
}
function playClip(list, i, refresh) {
  const c = list[i];
  const v = el("video", { src: `/api/file/${c.vid}#t=${c.start},${c.end}`, controls: true, autoplay: true, playsinline: true, poster: `${BASE}hl/${c.id}.jpg` });
  v.addEventListener("timeupdate", () => { if (v.currentTime >= c.end - 0.05) { v.currentTime = c.start; } });
  const media = el("div", { class: "media" }, v);
  v.addEventListener("error", () => media.replaceChildren(el("div", { class: "nope" }, el("img", { src: `${BASE}hl/${c.id}.jpg`, alt: "" }),
    el("p", {}, "This video's format won't play in the browser. Open the original to watch it."))));
  const close = () => { box.remove(); document.removeEventListener("keydown", lbKeys); refresh(); };
  const keep = el("button", { class: "mx-btn small", onclick: async () => { if (await editClips([c], { keep: c.keep === false })) playClip(list, i, refresh); } },
    icon(c.keep === false ? "plus" : "x"), c.keep === false ? "Keep this clip" : "Leave out");
  const box = el("div", { class: "lightbox", role: "dialog", "aria-label": `${c.name} at ${mmss(c.start)}` }, media,
    el("div", { class: "bar" },
      el("b", {}, c.name), el("small", {}, `${mmss(c.start)} to ${mmss(c.end)} · ${i + 1} of ${fmt(list.length)}`),
      el("span", { class: "spacer" }),
      el("small", {}, "Folder"), folderSelect(c, () => {}), keep,
      el("button", { class: "mx-btn small", onclick: () => api("/api/open", { id: c.vid }) }, icon("reveal"), "Show original")),
    el("button", { class: "nav prev", "aria-label": "Previous clip", onclick: () => i > 0 && playClip(list, i - 1, refresh) }, icon("left")),
    el("button", { class: "nav next", "aria-label": "Next clip", onclick: () => i < list.length - 1 && playClip(list, i + 1, refresh) }, icon("right")),
    el("button", { class: "mx-icon close", "aria-label": "Close", onclick: close }, icon("x")));
  document.querySelector(".lightbox")?.remove();
  document.removeEventListener("keydown", lbKeys);
  lbKeys = e => {
    if (e.target.matches && e.target.matches("select")) return;
    if (e.key === "ArrowLeft" && i > 0) playClip(list, i - 1, refresh);
    if (e.key === "ArrowRight" && i < list.length - 1) playClip(list, i + 1, refresh);
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", lbKeys);
  $("overlay").append(box);
  paintIcons(box);
}
async function sortClipsWithJev() {
  const todo = hl.items.filter(c => c.by !== "jev" && c.by !== "hand").length;
  if (!todo) return toast("Jev already sorted every clip.");
  if (!S.jev_key && !await askKey()) return;
  if (!await confirmPaid(todo, "clips", "Sort clips with Jev")) return;
  runHl("hl_label", last => toast(last));
}
async function renderHighlights() {
  const pane = $("pane");
  if (hlRunning()) return pane.replaceChildren(hlBusy());
  if (S.highlights && !hl) { pane.replaceChildren(el("div", { class: "pane-wait" }, el("div", { class: "spin" }))); await loadHighlights(); }
  if (tab !== "highlights") return;
  if (!hl || !hl.items.length) return (pane.replaceChildren(hlEmpty()), paintIcons(pane));
  const all = hl.items.filter(c => view == null || c.root === view);
  const kept = all.filter(c => c.keep !== false);
  const count = k => all.filter(c => c.keep !== false && c.key === k).length;
  const list = hlFilter === "out" ? all.filter(c => c.keep === false) : hlFilter === "all" ? all : all.filter(c => c.keep !== false && c.key === hlFilter);
  const chip = (k, label, n) => el("button", { "aria-pressed": hlFilter === k, onclick: () => { hlFilter = k; renderHighlights(); } }, label, el("em", {}, fmt(n)));
  const refresh = () => { const y = grid.scrollTop; renderHighlights().then(() => { const g = pane.querySelector(".clips"); if (g) g.scrollTop = y; }); };
  const unsorted = hl.items.filter(c => c.by !== "jev" && c.by !== "hand").length;
  const saved = S.highlights && S.highlights.cut;
  const grid = el("div", { class: "clips" }, list.map((c, i) => clipCard(c, list, i, refresh)));
  pane.replaceChildren(
    el("div", { class: "pane-bar" },
      el("div", { class: "mx-chips sub", role: "group", "aria-label": "Show clips" },
        chip("all", "All clips", all.length),
        ...vidCats().filter(k => count(k.key)).map(k => chip(k.key, `${k.emoji || ""} ${k.label}`, count(k.key))),
        all.length - kept.length ? chip("out", "Left out", all.length - kept.length) : null),
      el("span", { class: "spacer" }),
      el("button", { class: "linkish", onclick: () => runHl("hl_find") }, "Look again"),
      unsorted ? el("button", { class: "mx-btn small", onclick: sortClipsWithJev, title: `${fmt(unsorted)} clips are in their video's folder` },
        icon("sparkles"), "Sort clips with Jev", el("span", { class: "paid" }, "PAID")) : null,
      saved ? el("button", { class: "mx-btn small", onclick: () => api("/api/open-highlights", {}).catch(() => {}) }, icon("folder"), "Open clips folder") : null,
      el("button", { class: "mx-btn small solid", disabled: !kept.length, onclick: () => runHl("hl_cut", last => toast(last.replace(/^Done: /, "Saved "))) },
        icon("save"), saved ? `Update ${plural(kept.length, "clip")}` : `Save ${plural(kept.length, "clip")}`)),
    el("p", { class: "pane-note wide" }, saved
      ? `Saved in ${saved}. Left-out clips are removed from there the next time you save; your videos are never touched.`
      : `${plural(all.length, "moment")} from ${plural(hl.videos, "video")}. Clips are new files copied out of your videos at full quality, so they use some disk space.`),
    list.length ? grid : el("p", { class: "mx-empty" }, "No clips here."));
  paintIcons(pane);
}

/* ---------- Picks: the best shots, search, and what to check before posting ---------- */
let ex = null, exPoll = null, picksMode = null, picksQ = "", picksMore = new Set(), picksPaint = null;
const EX_NAMES = { ex_local: "Reading orientation and location", ex_claude: "Claude is looking at your files", ex_redo: "Claude is looking again" };
const exAsk = j => /^ex_(claude|redo)$/.test(j.step || "");
const SHOT = { wide: "Wide shot", medium: "Medium shot", close: "Close-up", pov: "Rider POV", selfie: "Selfie", screen: "Screen" };
const KEEP = { good: "Best", ok: "OK", skip: "Skip" };
const MORE = [
  ["thumb", "Thumbnail picks", e => e.th],
  ["priv", "Check before posting", e => e.p],
  ["vert", "Vertical, for Shorts", e => e.o === "v"],
  ["talk", "Talking to camera", e => e.tk],
  ["pov", "Rider POV", e => e.s === "pov"],
  ["gps", "Has a location", e => e.gps],
];
const exOf = it => (ex && ex[it.id]) || {};
const exRunning = () => !!(S.job && S.job.running && /^ex_/.test(S.job.step || ""));
const aiDone = () => (S.extras && S.extras.ai) || 0;
async function loadExtras() { const j = await fetch("/api/extras", { cache: "no-store" }).then(r => r.json()).catch(() => null); if (j) ex = j; }
async function runEx(step) {
  try { S = await api("/api/run", { step }); } catch (e) { return; }
  watchEx();
}
function exProgress() {
  const j = S.job || {};
  const batches = Math.max(0, (j.total || 1) - 1), done = Math.max(0, (j.done || 0) - 1);
  const spent = (j.now || 0) - (j.phase_started || j.now || 0);
  // time left from batches finished since we first saw one finish (previews take a while first); 3 batches of ~30 s run at once
  if (exAsk(j) && done >= 1 && (!exRate || exRate.started !== j.started)) exRate = { started: j.started, t: j.now, d: done };
  const rate = exRate && done - exRate.d >= 5 ? (j.now - exRate.t) / (done - exRate.d) : 11;
  const left = exAsk(j) && done >= 1 ? rate * (batches - done) : null;
  const pct = Math.min(99, Math.round(j.total ? j.done / j.total * 100 : 0));
  return { pct, batches, done, left, spent };
}
/* new answers since the run started, newest first, for the live strip */
let exSeen = null, exFresh = [], exRate = null, exNew = 0;
function noteFresh() {
  if (!ex) return;
  const byId = new Map(allItems.map(it => [String(it.id), it]));
  if (!exSeen) { exSeen = new Map(Object.entries(ex).filter(([, e]) => e.k).map(([k, e]) => [k, e.c])); exNew = 0; return; }
  for (const [id, e] of Object.entries(ex)) {
    if (!e.k || exSeen.get(id) === e.c) continue;
    exSeen.set(id, e.c); exNew++;
    const it = byId.get(id);
    if (it && e.c) exFresh.unshift({ it, e });
  }
  exFresh = exFresh.slice(0, 40);
}
function watchEx() {
  clearInterval(exPoll);
  let seen = -1;
  exSeen = null; exFresh = []; noteFresh();
  const paint = async () => {
    const p = exProgress();
    setPill("busy", `${EX_NAMES[S.job.step] || "Working"} · ${p.pct}%`);
    renderTabs();
    let changed = false;
    if (S.job.done !== seen) { seen = S.job.done; await loadExtras(); noteFresh(); changed = true; }  // answers arrive batch by batch
    if (tab !== "picks") return;
    const band = $("pane").querySelector(".picks-run");
    if (!band) return renderPicks();
    updateRun(band);  // in place, so search, filters and scroll stay put
    if (changed && picksPaint) picksPaint();
  };
  paint();
  exPoll = setInterval(async () => {
    let s; try { s = await fetch("/api/state", { cache: "no-store" }).then(r => r.json()); } catch (e) { return; }
    S = s;
    if (S.job.running) return paint();
    clearInterval(exPoll); exPoll = null;
    setPill("live", "Sorted");
    const last = (S.job.log || []).filter(l => l && !l.startsWith("$") && !l.startsWith("PROGRESS")).pop() || "";
    await loadExtras();
    if (S.job.code === 0 && picksMode == null) picksMode = "good";
    renderTabs();
    if (tab === "picks") renderPicks();
    toast(S.job.code === 0 ? last.replace(/^Done in \d+s: /, "Done: ") : (last || "That stopped early. Try again."));
  }, 2000);
}
async function setKeep(its, k) {
  try { await api("/api/extras/edit", { ids: its.map(i => i.id), k }); } catch (e) { return false; }
  its.forEach(it => { const e = ex[it.id] = ex[it.id] || {}; e.k = k; e.by = "hand"; if (k === "good") delete e.why; });
  if (picksPaint) picksPaint();
  return true;
}
async function privacyOk(it) {
  try { await api("/api/extras/edit", { ids: [it.id], pok: true }); } catch (e) { return false; }
  delete ex[it.id].p;
  if (picksPaint) picksPaint();
  return true;
}
const mapsUrl = g => `https://www.google.com/maps/search/?api=1&query=${g[0]},${g[1]}`;
/* the extra facts under a photo in the viewer; also used from Folders and By date */
function exInfo(it, list, i, again) {
  const e = exOf(it);
  if (!ex || !Object.keys(e).length) return null;
  const facts = [e.s && SHOT[e.s], e.tk && "Talking to camera", e.o === "v" && "Vertical", e.th && "Thumbnail pick"].filter(Boolean);
  const keep = e.k ? el("div", { class: "mx-seg lb-keep", role: "group", "aria-label": "Keep this?" },
    ...["good", "ok", "skip"].map((k, n) => el("button", { "aria-pressed": e.k === k, title: `${KEEP[k]} (key ${n + 1})`,
      onclick: async () => { if (await setKeep([it], k)) again(); } }, KEEP[k]))) : null;
  return el("div", { class: "lb-info" },
    el("div", { class: "lb-text" },
      e.c ? el("b", {}, e.c) : null,
      el("small", {}, [...facts, e.t && e.t.length ? e.t.join(", ") : null].filter(Boolean).join(" · ")),
      e.why ? el("small", { class: "lb-why" }, (e.by === "hand" ? "" : "Claude: ") + e.why) : null),
    el("span", { class: "spacer" }),
    e.p ? el("span", { class: "lb-priv" }, icon("shield"), `Check before posting: ${e.p}`,
      el("button", { class: "mx-btn small", onclick: async () => { if (await privacyOk(it)) again(); } }, icon("check"), "Looks fine")) : null,
    e.gps ? el("a", { class: "mx-btn small", href: mapsUrl(e.gps), target: "_blank", rel: "noopener noreferrer" }, icon("pin"), "Open in Maps") : null,
    keep);
}
/* the run as a ride: the bike moves along the road, a live tally, and the shots Claude just saw */
/* the road and bike only for ride footage (folder names, or what Claude tagged); everyone else gets a camera on a plain track */
const RIDE = /\b(ride|rides|riding|rider|riders|motorcycle|motorbike|bike|bikes|biker|helmet|handlebar|pov)\b/i;
function looksLikeRide() {
  if (cats.some(c => RIDE.test(c.label + " " + (c.rule || "")))) return true;
  const vals = Object.values(ex || {}).filter(e => e.c);
  return vals.length >= 30 && vals.filter(e => RIDE.test(e.c + " " + (e.t || []).join(" "))).length / vals.length > 0.25;
}
function picksBusy() {
  const ride = looksLikeRide();
  const band = el("div", { class: "picks-run", role: "status" },
    el("div", { class: "road" + (ride ? " ride" : ""), role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": "Progress" },
      el("i", { class: "road-done" }),
      ride ? el("span", { class: "bike", "aria-hidden": "true" }, "🏍️") : el("span", { class: "bike cam", "aria-hidden": "true" }, icon("camera")),
      ride ? el("span", { class: "flag", "aria-hidden": "true" }, "🏁") : null),
    el("div", { class: "picks-run-t" }, el("b", {}), el("small", {})),
    el("div", { class: "tally" }),
    el("div", { class: "fresh", "aria-label": "Just looked at" }));
  band.shown = new Set();
  updateRun(band);
  return band;
}
function updateRun(band) {
  const j = S.job || {}, p = exProgress();
  const prep = exAsk(j) && j.done <= 1;
  const what = exAsk(j) ? (prep ? "Getting previews ready" : `Batch ${fmt(p.done)} of ${fmt(p.batches)}`) : `${fmt(j.done)} of ${fmt(j.total)}`;
  const time = [p.spent > 5 ? `${mmss(p.spent)} so far` : null, p.left != null ? (p.left > 50 ? roughly(p.left) + " left" : "almost done") : null].filter(Boolean).join(" · ");
  const road = band.querySelector(".road");
  road.setAttribute("aria-valuenow", p.pct);
  road.style.setProperty("--p", Math.max(1.5, p.pct));
  road.classList.toggle("idle", prep);
  band.querySelector(".picks-run-t b").textContent = EX_NAMES[j.step] || "Working";
  band.querySelector(".picks-run-t small").textContent = [what, time].filter(Boolean).join(" · ");
  const vals = Object.values(ex || {}), n = k => vals.filter(e => e.k === k).length;
  const looked = j.step === "ex_redo" ? exNew : vals.filter(e => e.k).length;
  band.querySelector(".tally").replaceChildren(...[
    ["seen", fmt(looked), "looked at"], ["good", fmt(n("good")), "best"],
    ["star", fmt(vals.filter(e => e.th).length), "thumbnail picks"], ["skip", fmt(n("skip")), "to skip"]]
    .map(([k, v, label]) => el("span", { class: "t-" + k }, el("b", {}, v), label)));
  const strip = band.querySelector(".fresh");
  const add = exFresh.filter(f => !band.shown.has(f.it.id)).slice(0, 12).reverse();
  for (const { it, e } of add) {
    band.shown.add(it.id);
    strip.prepend(el("figure", { class: "fr" + (e.th ? " th" : "") + (e.k === "skip" ? " sk" : "") },
      el("img", { src: it.src, alt: "", decoding: "async" }),
      e.th ? el("span", { class: "mark star" }, icon("star")) : null,
      el("figcaption", {}, e.k === "skip" ? `Skip: ${e.why || e.c}` : e.c)));
  }
  while (strip.children.length > 14) strip.lastChild.remove();
  if (!strip.children.length) strip.replaceChildren(el("p", {}, prep ? "Captions show up here as Claude finishes each batch." : "First batch on its way…"));
  else strip.querySelector("p")?.remove();
  paintIcons(strip);
}
function picksIntro(left) {
  const n = S.extras ? S.extras.files : allItems.length, first = left === n;
  const mins = Math.max(1, Math.round(left / 48 * 30 / 3 / 60));  // about 30 s a batch of 48, 3 at a time
  return el("div", { class: "picks-intro" },
    el("div", {},
      el("h2", {}, first ? "Let Claude look through everything once" : `${plural(left, "file")} not looked at yet`),
      el("p", {}, first
        ? "It marks the best shots and the ones to skip (blurry, pocket shots, weaker repeats), writes a caption with search words, and points out thumbnail picks and things to check before posting."
        : "New files, or a run that stopped early. Everything already looked at is kept.")),
    el("div", { class: "picks-intro-go" },
      claudeOk() ? el("button", { class: "mx-btn solid", onclick: () => runEx("ex_claude") }, icon("sparkles"), first ? `Look at ${plural(left, "file")}` : `Look at the other ${fmt(left)}`)
        : el("small", {}, "Needs the claude command: install Claude Code, then run it once and type /login."),
      el("small", {}, `Uses your Claude plan, no extra cost. About ${mins} min.`)));
}
const claudeOk = () => S.claude_cli !== false;
function moreMenu(btn) {
  document.querySelector(".picks-menu")?.remove();
  const r = btn.getBoundingClientRect();
  const close = () => { menu.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", esc, true); btn.setAttribute("aria-expanded", "false"); };
  const away = e => { if (!menu.contains(e.target) && !btn.contains(e.target)) close(); };
  const esc = e => { if (e.key === "Escape") { e.stopPropagation(); close(); btn.focus(); } };
  const base = picksFilter(picksBase(), picksMode);  // counts within what is shown now
  const menu = el("div", { class: "mxs-pop picks-menu", role: "menu", "aria-label": "More filters",
    style: `position:fixed;top:${r.bottom + 6}px;right:${Math.max(8, innerWidth - r.right)}px;left:auto` },
    MORE.map(([k, label, test]) => {
      const n = base.filter(it => test(exOf(it))).length;
      return el("button", { role: "menuitemcheckbox", "aria-checked": picksMore.has(k), disabled: !n && !picksMore.has(k),
        onclick: () => { picksMore.has(k) ? picksMore.delete(k) : picksMore.add(k); close(); renderPicks(); } },
        el("span", { class: "chk" }, picksMore.has(k) ? icon("check") : null), el("span", { class: "grow" }, label), el("em", {}, fmt(n)));
    }));
  document.body.append(menu);
  paintIcons(menu);
  btn.setAttribute("aria-expanded", "true");
  addEventListener("pointerdown", away, true);
  addEventListener("keydown", esc, true);
  (menu.querySelector("button:not(:disabled)") || menu).focus();
}
const picksBase = () => items.filter(it => !it.dupe);
function haystack(it) {
  const e = exOf(it);
  return [e.c, ...(e.t || []), e.s && SHOT[e.s], catBy[it.cat] && catBy[it.cat].label, it.name, e.p].filter(Boolean).join(" ").toLowerCase();
}
function picksFilter(list, mode) {
  const words = picksQ.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(it => {
    const e = exOf(it);
    if (mode && mode !== "all" && e.k !== mode) return false;
    for (const k of picksMore) if (!MORE.find(m => m[0] === k)[2](e)) return false;
    if (words.length) { const h = haystack(it); if (!words.every(w => h.includes(w))) return false; }
    return true;
  });
}
function pickTile(it, list, i) {
  const e = exOf(it);
  return el("button", { class: "tile pick" + (e.k === "skip" ? " is-skip" : ""), onclick: () => lightbox(list, i), "aria-label": e.c || it.name },
    el("img", { src: it.src, alt: "", loading: "lazy", decoding: "async" }),
    e.th ? el("span", { class: "mark star", title: "Thumbnail pick" }, icon("star")) : null,
    e.p ? el("span", { class: "mark priv", title: `Check before posting: ${e.p}` }, icon("shield")) : null,
    it.kind === "video" ? el("span", { class: "vid" }, "▶ " + mmss(it.duration || 0)) : null,
    picksMode === "skip" && e.why ? el("span", { class: "why" }, e.why) : null);
}
async function renderPicks() {
  const pane = $("pane");
  if (!ex) { pane.replaceChildren(el("div", { class: "pane-wait" }, el("div", { class: "spin" }))); await loadExtras(); }
  if (!dates && !DEMO) fetchDates();
  if (tab !== "picks") return;
  const ai = aiDone(), left = (S.extras ? S.extras.files : 0) - ai;
  if (picksMode == null) picksMode = ai ? "good" : "all";
  if (!ai && picksMode !== "all") picksMode = "all";
  const when = it => (dates && dates.dates && dates.dates[it.id]) || "";
  const base = picksBase().sort((a, b) => when(a).localeCompare(when(b)) || a.name.localeCompare(b.name));

  const seg = el("div", { class: "mx-seg", role: "group", "aria-label": "Show" });
  const grid = el("div", { class: "picks-grid" });
  const count = el("span", { class: "pane-note", "aria-live": "polite" });
  const chips = el("div", { class: "picks-on" });
  const moreBtn = el("button", { class: "mx-btn small", "aria-haspopup": "menu", "aria-expanded": "false", onclick: e => moreMenu(e.currentTarget) },
    icon("sliders"), "More filters");
  const search = el("label", { class: "picks-search" }, icon("search"),
    el("input", { type: "search", value: picksQ, placeholder: ai ? "Search: snow, momos, army, river…" : "Search by folder or file name",
      "aria-label": "Search your photos and videos", oninput: e => { picksQ = e.target.value; clearTimeout(search.t); search.t = setTimeout(paint, 120); } }));

  function paint() {
    const modes = ai ? [["good", "Best"], ["all", "All"], ["skip", "Probably skip"]] : [["all", "All"]];
    seg.hidden = !ai;
    seg.replaceChildren(...modes.map(([k, label]) => el("button", { "aria-pressed": picksMode === k, onclick: () => { picksMode = k; paint(); grid.scrollTop = 0; } },
      label, el("em", {}, fmt(picksFilter(base, k).length)))));
    moreBtn.querySelector(".fb-n")?.remove();
    if (picksMore.size) moreBtn.append(el("em", { class: "fb-n" }, picksMore.size));
    chips.replaceChildren(...[...picksMore].map(k => el("span", { class: "fb-chip" }, MORE.find(m => m[0] === k)[1],
      el("button", { "aria-label": "Remove filter " + MORE.find(m => m[0] === k)[1], onclick: () => { picksMore.delete(k); paint(); } }, icon("x")))));
    const list = picksFilter(base, picksMode);
    count.textContent = `${plural(list.length, "file")}` + (picksQ || picksMore.size ? " match" : "");
    const empty = picksQ || picksMore.size
      ? el("div", { class: "pane-empty" }, el("h2", {}, "Nothing matches"), el("p", {}, "Try fewer words or remove a filter."),
          el("button", { class: "mx-btn small", onclick: () => { picksQ = ""; picksMore.clear(); search.querySelector("input").value = ""; paint(); } }, "Clear search and filters"))
      : el("p", { class: "mx-empty" }, picksMode === "skip" ? "Nothing marked to skip." : "Nothing here yet.");
    grid.replaceChildren(...(list.length ? list.map((it, i) => pickTile(it, list, i)) : [empty]));
    paintIcons(grid); paintIcons(chips); paintIcons(moreBtn);
  }
  picksPaint = paint;
  const note = ai && picksMode === "skip" ? "Claude's guess. Nothing is deleted; open a photo and press Best or OK to keep it." : null;
  pane.replaceChildren(...[
    exRunning() ? picksBusy() : left > 0 && !DEMO ? picksIntro(left) : null,
    el("div", { class: "pane-bar picks-bar" }, search, seg, el("span", { class: "spacer" }), count, moreBtn),
    chips,
    note ? el("p", { class: "pane-note wide" }, note) : null,
    grid].filter(Boolean));
  paint();
  paintIcons(pane);
}

/* ---------- start ---------- */
function newSort() {
  showTab("folders");
  mode = "setup";
  pick.sources = []; pick.ready = false; pick.dest = pick.peek = null; pick.typing = null;
  view = null; applyView();
  resetStageForSetup(); setHeader(); renderPanel();
  setPill(null, "Choose your photos");
}
async function init() {
  paintIcons();
  if (DEMO) {
    const c = await getJSON("categories.json"); setCats(c);
    await loadLibrary(true);
    S = { source: "~/Pictures/Camera roll (demo)", platform: "demo" };
  } else {
    try { S = await api("/api/state"); } catch (e) { S = {}; }
    setCats(S.categories);
    let saved = null; try { saved = localStorage.getItem("labeler"); } catch (e) {}
    pick.labeler = saved === "jev" || saved === "claude" ? saved : S.steps && S.steps.jev_labels && S.jev_key ? "jev" : "claude";
  }
  buildCards();
  if (!DEMO && S.job && S.job.running && S.job.step === "sort") {
    pick.sources = sourcesNow(); pick.ready = true;
    runInfo = { files: S.files, bytes: S.bytes };
    beginRunning();
  } else if (DEMO || (S.steps && S.steps.apply)) {
    if (!DEMO) await loadLibrary(true);
    mode = "done"; sphereFromItems(); fillStatic(); showDone(false);
    if (!DEMO) loadSuggestions();
  } else {
    mode = "setup"; setPill(null, "Choose your photos");
  }
  setHeader(); renderPanel();
  requestAnimationFrame(tick);
  if (!DEMO && params.get("source") && mode !== "running") {  // ?source=a&source=b&dest=... fills the folders in, ready to press Start
    if (mode === "done") newSort();
    await peekSources(params.getAll("source"), false);
    if (pick.sources.length) { pick.ready = true; await choose("dest", params.get("dest") || pick.peek.suggested_dest); }
  }
  if (params.has("auto") && mode === "done") setTimeout(replay, 1200);
  if (mode === "done" && tab !== "folders") showTab(tab);
  if (mode === "done" && hlRunning()) watchHl();
  if (mode === "done" && !DEMO) { await loadExtras(); renderTabs(); if (exRunning()) watchEx(); }
}
$("go").onclick = sortWithClaude;
$("btnNew").onclick = newSort;
$("btnFolders").onclick = openFolders;
$("btnOpen").onclick = () => api("/api/open", {}).catch(() => {});
addEventListener("keydown", e => {
  if (e.target.matches("input, textarea, select") || $("overlay").children.length) return;
  if (e.code === "Space" && mode === "done") { e.preventDefault(); replay(); }
});
init();
