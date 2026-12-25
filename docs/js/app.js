"use strict";
const V = 6, $ = id => document.getElementById(id), audio = $("audio");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const fmt = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}

/* ---- Woorden en categorieën ----
   Een woord is { id, type: "word" | "sentence", en, nl }. Zinnen komen later; de speler maakt geen verschil. */
const COUNTS = [5, 10, 15, 20], TIMES = [[10, "10 min"], [20, "20 min"], [30, "30 min"], [0, "Endless loop"]], LOOP_MINUTES = 10, MIN = 2;
let lib = null, picked = [], cat = null;
const set = Object.assign({ from: [], count: 10, minutes: 20 }, load("dw-settings", {}));
if (!COUNTS.includes(set.count)) set.count = 10;
if (!TIMES.some(t => t[0] === set.minutes)) set.minutes = 20;
if (!Array.isArray(set.from)) set.from = [];

function choices(box, list, isOn, tap) {
  box.replaceChildren(...list.map(([v, t]) => { const b = el("button", { type: "button", textContent: t, onclick: () => { tap(v); store("dw-settings", set); for (const x of box.children) x.setAttribute("aria-pressed", isOn(x.val)); soon(); } }); b.val = v; b.setAttribute("aria-pressed", isOn(v)); return b; }));
}
const showTimes = () => document.querySelectorAll(".times").forEach(b => choices(b, TIMES, v => v === set.minutes, v => { set.minutes = v; }));
const timeText = m => m ? `${m} min` : "Endless loop";
const words = w => el("div", {}, el("span", { className: "w", lang: "nl", textContent: w.nl }), el("span", { className: "sub", textContent: w.en }));

/* Startscherm: alle categorieën, met hoe vaak ze al is beluisterd. */
function last() {
  const l = load("dw-last", null); if (!l || !Array.isArray(l.ids)) return null;
  const items = l.ids.map(i => lib.byId[i]).filter(Boolean);
  return items.length >= MIN ? { name: l.name, cat: l.cat, items, minutes: TIMES.some(t => t[0] === l.minutes) ? l.minutes : 20 } : null;
}
function showHome() {
  const l = last(), played = load("dw-played", {}), groups = new Map();
  $("repeat").hidden = !l; if (l) $("lastname").textContent = `${l.name}, ${timeText(l.minutes)}`;
  for (const c of lib.categories) {
    const n = played[c.id] || 0, a = el("a", { href: "#c/" + c.id, className: "card" }, el("span", { className: "emoji", textContent: c.icon }), el("span", { className: "w", textContent: c.name }), el("span", { className: "sub", textContent: n ? `Played ${n === 1 ? "once" : n + " times"}` : `${c.words.length} words` }));
    a.querySelector(".emoji").setAttribute("aria-hidden", "true"); if (n) a.classList.add("done");
    if (!groups.has(c.group)) groups.set(c.group, []); groups.get(c.group).push(a);
  }
  $("cats").replaceChildren(...[...groups].map(([g, cards]) => el("section", {}, el("h2", { textContent: g }), el("div", { className: "grid" }, ...cards))));
}
function showCat() {
  $("cname").textContent = cat.name; $("cinfo").replaceChildren(el("span", { lang: "nl", textContent: cat.nl }), `, ${cat.words.length} words`);
  $("cwords").replaceChildren(...cat.words.map(w => el("li", {}, words(w))));
}

/* Tweede tabblad: een willekeurige mix. */
function draw(n, not) {
  const cs = lib.categories.filter(c => !set.from.length || set.from.includes(c.id)), p = [...new Set(cs.flatMap(c => c.words))].filter(w => !not.includes(w)), out = [];
  while (out.length < n && p.length) out.push(p.splice(Math.floor(Math.random() * p.length), 1)[0]);
  return out;
}
function showMix() {
  const label = () => { $("fromtext").textContent = "Words from: " + (set.from.length ? lib.categories.filter(c => set.from.includes(c.id)).map(c => c.name).join(", ") : "all categories"); };
  choices($("themes"), [["", "All"], ...lib.categories.map(c => [c.id, c.name])], v => v ? set.from.includes(v) : !set.from.length, v => {
    set.from = !v ? [] : set.from.includes(v) ? set.from.filter(t => t !== v) : [...set.from, v];
    picked = draw(set.count, []); label(); showList();
  });
  choices($("counts"), COUNTS.map(n => [n, String(n)]), v => v === set.count, v => { set.count = v; picked = picked.slice(0, v); picked.push(...draw(v - picked.length, picked)); showList(); });
  label();
}
const ICON = { swap: "M20 11a8 8 0 0 0-14.3-4M4 4v4h4M4 13a8 8 0 0 0 14.3 4M20 20v-4h-4", drop: "M6 6l12 12M18 6L6 18" };
function icon(d) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); s.append(p); return s; }
function showList() {
  $("picked").textContent = `Your ${picked.length} words`;
  $("list").replaceChildren(...picked.map((w, i) => {
    const swap = el("button", { type: "button", className: "ic", onclick: () => { const n = draw(1, picked)[0]; if (n) picked[i] = n; showList(); $("list").children[i].querySelector(".ic").focus(); } }, icon(ICON.swap));
    const drop = el("button", { type: "button", className: "ic", disabled: picked.length <= MIN, onclick: () => { picked.splice(i, 1); showList(); $("list").children[Math.min(i, picked.length - 1)].querySelector(".ic").focus(); } }, icon(ICON.drop));
    swap.setAttribute("aria-label", `Replace ${w.en}`); drop.setAttribute("aria-label", `Remove ${w.en}`);
    return el("li", {}, words(w), swap, drop);
  }));
  soon();
}

/* ---- Schermen ----
   Het adres bepaalt het scherm: # = categorieën, #c/food = één categorie, #mix = mix, #playing = speler.
   Zo werkt ook terugvegen in Safari. */
let view = "";
function route() {
  if (!lib) return;
  let h = location.hash.slice(1); $("msg").textContent = "";
  if (h !== "playing" && cur) stop();
  if (h === "playing" && !cur) { history.replaceState(null, "", "#"); h = ""; }
  cat = h.startsWith("c/") ? lib.categories.find(c => c.id === h.slice(2)) || null : null;
  view = h === "playing" ? "player" : cat ? "cat" : h === "mix" ? "mix" : "home";
  for (const v of ["home", "cat", "mix", "player"]) $(v).hidden = v !== view;
  $("bar").hidden = view === "player"; $("go").hidden = view === "home" && !$("msg").textContent; $("play").hidden = view === "home"; $("tabs").hidden = view === "cat";
  for (const [t, v] of [["tab-home", "home"], ["tab-mix", "mix"]]) view === v ? $(t).setAttribute("aria-current", "page") : $(t).removeAttribute("aria-current");
  if (view === "home") showHome(); if (view === "cat") showCat();
  if (view !== "player") soon();
  scrollTo(0, view === "home" ? homeY : 0);
}
let homeY = 0; addEventListener("scroll", () => { if (view === "home") homeY = scrollY; }, { passive: true });
addEventListener("hashchange", route);
/* Wat er klinkt als ze nu op Play of Repeat tikt. */
function choice() {
  if (view === "cat") return { name: cat.name, cat: cat.id, items: cat.words, minutes: set.minutes };
  if (view === "mix") return { name: "Surprise me", cat: null, items: picked, minutes: set.minutes };
  return last();
}
function say(m) { $("msg").textContent = m; if (view === "home") $("go").hidden = !m; }

/* ---- Geluidsbestand maken ----
   Dit begint al terwijl zij de woorden bekijkt. Daardoor start het geluid meteen na een tik op Play. */
let prep = null, timer = 0, loader = null;
const keyOf = (items, minutes) => minutes + "|" + items.map(i => i.id).join();
const urlOf = p => new URL(`${p}?v=${lib.v}`, location.href).href;
function prepare(items, minutes) {
  const key = keyOf(items, minutes);
  if (prep && prep.key === key && !prep.failed) return prep;
  drop();
  // Zijn dit precies de woorden van één categorie, dan is er één pakket voor.
  const c = lib.categories.find(c => c.words.length === items.length && c.words.every((w, i) => w === items[i]));
  const job = { box: "dw-audio-" + lib.v, pack: c ? urlOf(`packs/${c.id}.mp3`) : null, items: items.map(i => ({ en: urlOf(`clips/${i.id}.en.mp3`), nl: urlOf(`clips/${i.id}.nl.mp3`), b: i.b })), minutes: minutes || LOOP_MINUTES, loop: !minutes };
  let w = null, watch = 0, off = false; const end = () => { clearTimeout(watch); if (w) w.terminate(); w = null; };
  const me = prep = { key, items: [...items], minutes, data: null, failed: false, progress: 0, stop: () => { off = true; if (!me.data) end(); } }; // is het geluid klaar, dan slaat de lader nog op en stopt hij zelf
  me.promise = new Promise((ok, no) => {
    const start = n => {
      if (off) return;
      const fail = m => { end(); if (off) return; if (n < 2) return setTimeout(start, 600, n + 1); me.failed = true; no(new Error(m)); };
      w = new Worker(loader && n < 2 ? loader : `js/session-worker.js?v=${V}`); watch = setTimeout(fail, 12000, "loader did not start");
      w.onmessage = ({ data }) => {
        clearTimeout(watch);
        if (data.progress != null) { me.progress = data.progress; if (me.onprogress) me.onprogress(); return; }
        if (data.error) { end(); me.failed = true; return no(new Error(data.error)); }
        me.data = { ...data, items: me.items, minutes, loop: !minutes, url: URL.createObjectURL(data.blob) }; ok(me.data);
      };
      w.onerror = e => { e.preventDefault(); fail("loader: " + (e.message || "did not start")); };
      w.postMessage(job);
    };
    start(0);
  });
  me.promise.catch(() => {});
  return me;
}
function drop() { if (!prep) return; prep.stop(); if (prep.data && prep.data !== cur) URL.revokeObjectURL(prep.data.url); prep = null; }
function soon() { clearTimeout(timer); timer = setTimeout(() => { const c = lib && !cur && !waiting && choice(); if (c) prepare(c.items, c.minutes); }, 300); }

let waiting = false;
async function play(c) {
  if (waiting || !c) return;
  clearTimeout(timer); say("");
  const p = prepare(c.items, c.minutes);
  if (p.data) return begin(p.data, c); // direct in de tik, anders weigert Safari het geluid
  waiting = true; busy(true);
  // Nog niet klaar: speel stilte binnen de tik, dan mag het echte bestand straks zonder nieuwe tik starten.
  audio.loop = true; audio.src = `audio/stilte.mp3?v=${V}`; audio.play().catch(() => {});
  p.onprogress = () => { $("play").textContent = $("lastname").textContent = "Getting ready…" + (p.progress ? ` ${Math.round(p.progress * 100)}%` : ""); }; p.onprogress();
  let d = null, why = "";
  try { d = await p.promise; } catch (e) { why = e.message; }
  waiting = false; busy(false);
  if (d) try { return begin(d, c); } catch (e) { why = "player: " + e.message; if (cur) stop(); }
  audio.pause(); audio.removeAttribute("src"); if (view === "home") showHome();
  say(navigator.onLine === false ? "You are offline. Connect to the internet and try again." : `The words didn't load. Please try again. (${why}, version ${V})`);
}
function busy(on) { $("play").disabled = $("repeat").disabled = on; if (!on) $("play").textContent = "Play"; }

/* ---- Speler ---- */
let cur = null, done = false, lastCue = -1, saveUrl = null, counted = false;
function begin(d, c) {
  cur = d; cur.name = c.name; cur.cat = c.cat; prep = null; done = false; aim = null; lastCue = -1; counted = false; heard = 0; tickAt = 0;
  store("dw-last", { name: c.name, cat: c.cat, ids: d.items.map(w => w.id), minutes: d.minutes });
  audio.loop = d.loop; audio.src = d.url;
  audio.play().catch(() => face());
  $("note").textContent = ""; $("what").textContent = c.name; paint(); face(); location.hash = "playing";
}
function stop() {
  const c = cur; cur = null; aim = null; audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(c.url);
  if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; try { navigator.mediaSession.playbackState = "none"; } catch (e) {} }
}
/* Telt een categorie als beluisterd na een minuut geluid. */
let heard = 0, tickAt = 0;
function count() {
  const t = audio.currentTime; if (aim == null && t > tickAt) heard += t - tickAt; tickAt = t;
  if (!counted && heard > 60) { counted = true; if (cur.cat) { const p = load("dw-played", {}); p[cur.cat] = (p[cur.cat] || 0) + 1; store("dw-played", p); } }
}
let aim = null, tries = 0; // plek waar we naartoe springen, tot Safari daar echt is
const pos = () => aim == null ? audio.currentTime : aim;
function seek(t) { aim = t; tries = 0; audio.currentTime = t; }
/* Safari negeert een sprong soms als de vorige nog bezig is. Controleer dus of we er zijn. */
function landed() {
  if (aim == null || audio.seeking) return;
  if (Math.abs(audio.currentTime - aim) > 1 && tries < 6) { tries++; audio.currentTime = aim; return; }
  aim = null; tickAt = audio.currentTime; paint();
}
function cueAt(t) { let a = 0, b = cur.cues.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (cur.cues[m].t <= t + 0.01) a = m; else b = m - 1; } return a; }
function paint() {
  if (!cur) return;
  const i = cueAt(pos()), w = cur.items[cur.cues[i].w];
  $("left").textContent = done ? "Finished. Well done!" : cur.loop ? "Endless loop" : `${fmt(cur.duration - pos())} left`;
  $("fill").style.transform = `scaleX(${done ? 1 : Math.min(1, pos() / cur.duration)})`;
  if (i !== lastCue) { lastCue = i; $("en").textContent = w.en; $("nl").textContent = w.nl; $("nl").style.setProperty("--n", Math.max(6, ...w.nl.split(" ").map(x => x.length))); meta(w); }
}
function meta(w) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: w.nl, artist: w.en, album: cur.name, artwork: [{ src: new URL("icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }] });
  try { navigator.mediaSession.setPositionState({ duration: cur.duration, position: Math.min(pos(), cur.duration), playbackRate: 1 }); } catch (e) {}
}
function face() { const p = audio.paused; $("icon").setAttribute("d", p ? "M8 5v14l11-7z" : "M8 5v14M16 5v14"); $("toggle").setAttribute("aria-label", p ? "Play" : "Pause"); $("toggle").classList.toggle("paused", p); }
function jump(d) {
  if (!cur) return; done = false;
  let i = cueAt(pos()); const n = cur.cues.length;
  if (d > 0) i = i + 1 < n ? i + 1 : cur.loop ? 0 : i; else if (pos() - cur.cues[i].t < 3) i = i > 0 ? i - 1 : cur.loop ? n - 1 : 0;
  seek(cur.cues[i].t); paint();
}
function resume() { if (!cur) return; if (done) { done = false; seek(0); } audio.play().catch(() => face()); }
/* iOS negeert knoppen die te vroeg zijn aangemeld; daarom bij elke start opnieuw. */
function handlers() {
  if (!("mediaSession" in navigator)) return;
  const h = (k, f) => { try { navigator.mediaSession.setActionHandler(k, f); } catch (e) {} };
  h("play", resume); h("pause", () => audio.pause()); h("previoustrack", () => jump(-1)); h("nexttrack", () => jump(1)); h("seekbackward", null); h("seekforward", null);
}
audio.addEventListener("playing", () => { if (!cur) return; handlers(); lastCue = -1; paint(); face(); });
audio.addEventListener("pause", face);
audio.addEventListener("seeked", landed);
audio.addEventListener("timeupdate", () => { if (!cur) return; count(); aim != null ? landed() : paint(); });
audio.addEventListener("ended", () => { if (!cur) return; done = true; paint(); face(); });
audio.addEventListener("error", () => { if (cur && audio.error) $("note").textContent = "The sound stopped working. Go back and press Play again."; });
document.addEventListener("visibilitychange", () => { if (!document.hidden && cur) { paint(); face(); } });

$("toggle").onclick = () => audio.paused ? resume() : audio.pause();
$("prev").onclick = () => jump(-1); $("next").onclick = () => jump(1); $("close").onclick = () => history.back();
$("play").onclick = $("repeat").onclick = () => play(choice());
$("again").onclick = () => { picked = draw(set.count, []); showList(); };
$("save").onclick = async () => {
  const f = new File([cur.blob], `dutch-${cur.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "").replace(/ +/g, "-")}-${cur.minutes || LOOP_MINUTES}min.mp3`, { type: "audio/mpeg" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) { $("note").textContent = "Choose “Save to Files”."; await navigator.share({ files: [f] }); }
    else { if (saveUrl) URL.revokeObjectURL(saveUrl); saveUrl = URL.createObjectURL(f); el("a", { href: saveUrl, download: f.name }).click(); }
    $("note").textContent = "";
  } catch (e) { $("note").textContent = e.name === "AbortError" ? "" : "Saving didn't work. Please try again."; }
};

async function boot() {
  $("msg").textContent = "";
  try {
    const text = async (u, n = 0) => { try { const r = await fetch(u, { cache: n ? "reload" : "default" }); if (!r.ok) throw new Error("error " + r.status); return await r.text(); } catch (e) { if (n === 3) throw e; await new Promise(r => setTimeout(r, 500 * 2 ** n)); return text(u, n + 1); } };
    // De lader één keer ophalen en in het geheugen houden; lukt dat niet, dan pakt prepare() het losse bestand.
    const code = loader ? null : Promise.all([text(`js/audio-core.js?v=${V}`), text(`js/session-worker.js?v=${V}`)]).then(t => { loader = URL.createObjectURL(new Blob([t.join("\n")], { type: "text/javascript" })); }).catch(() => {});
    const d = JSON.parse(await text(`words.json?v=${V}`)); await code;
    d.byId = Object.fromEntries(d.words.map(w => [w.id, w])); for (const c of d.categories) c.words = c.words.map(i => d.byId[i]);
    lib = d; set.from = set.from.filter(t => lib.categories.some(c => c.id === t)); picked = draw(set.count, []);
    showTimes(); showMix(); showList(); busy(false); $("play").onclick = () => play(choice()); route();
  } catch (e) { $("msg").textContent = `The app didn't load. Check your internet connection. (${e.message}, version ${V})`; $("play").disabled = false; $("play").textContent = "Try again"; $("play").onclick = boot; }
}
boot();
