"use strict";
const V = 3, $ = id => document.getElementById(id), audio = $("audio");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const fmt = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}

/* ---- Woorden kiezen ----
   Een item is { id, type: "word" | "sentence", en, nl }. Zinnen komen later; de speler maakt geen verschil. */
const COUNTS = [5, 10, 15, 20], TIMES = [[10, "10 min"], [20, "20 min"], [30, "30 min"], [0, "Endless loop"]], LOOP_MINUTES = 10, MIN = 2;
let lib = null, picked = [];
const set = Object.assign({ themes: [], count: 10, minutes: 20 }, load("dw-settings", {}));
if (!COUNTS.includes(set.count)) set.count = 10;
if (!TIMES.some(t => t[0] === set.minutes)) set.minutes = 20;

const pool = () => lib.words.filter(w => !set.themes.length || set.themes.includes(w.theme));
function draw(n, not) {
  const p = pool().filter(w => !not.includes(w)), out = [];
  while (out.length < n && p.length) out.push(p.splice(Math.floor(Math.random() * p.length), 1)[0]);
  return out;
}
function choices(box, list, isOn, tap) {
  box.replaceChildren(...list.map(([v, t]) => { const b = el("button", { type: "button", textContent: t, onclick: () => { tap(v); store("dw-settings", set); for (const x of box.children) x.setAttribute("aria-pressed", isOn(x.val)); showList(); } }); b.val = v; b.setAttribute("aria-pressed", isOn(v)); return b; }));
}
function showChoices() {
  choices($("themes"), [["", "All"], ...lib.themes.map(t => [t, t])], v => v ? set.themes.includes(v) : !set.themes.length, v => {
    set.themes = !v ? [] : set.themes.includes(v) ? set.themes.filter(t => t !== v) : [...set.themes, v];
    picked = draw(set.count, []);
  });
  choices($("counts"), COUNTS.map(n => [n, String(n)]), v => v === set.count, v => { set.count = v; picked = picked.slice(0, v); picked.push(...draw(v - picked.length, picked)); });
  choices($("times"), TIMES, v => v === set.minutes, v => { set.minutes = v; });
}
const ICON = { swap: "M20 11a8 8 0 0 0-14.3-4M4 4v4h4M4 13a8 8 0 0 0 14.3 4M20 20v-4h-4", drop: "M6 6l12 12M18 6L6 18" };
function icon(d) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); s.append(p); return s; }
function showList() {
  $("picked").textContent = `Your ${picked.length} words`;
  $("list").replaceChildren(...picked.map((w, i) => {
    const swap = el("button", { type: "button", className: "ic", onclick: () => { const n = draw(1, picked)[0]; if (n) picked[i] = n; showList(); $("list").children[i].querySelector(".ic").focus(); } }, icon(ICON.swap));
    const drop = el("button", { type: "button", className: "ic", disabled: picked.length <= MIN, onclick: () => { picked.splice(i, 1); showList(); $("list").children[Math.min(i, picked.length - 1)].querySelector(".ic").focus(); } }, icon(ICON.drop));
    swap.setAttribute("aria-label", `Replace ${w.en}`); drop.setAttribute("aria-label", `Remove ${w.en}`);
    return el("li", {}, el("div", {}, el("span", { className: "w", lang: "nl", textContent: w.nl }), el("span", { className: "sub", textContent: w.en })), swap, drop);
  }));
  soon();
}
function showRepeat() {
  const l = load("dw-last", null), b = $("repeat"); b.hidden = !(l && l.items && l.items.length >= MIN);
  if (!b.hidden) b.textContent = `Repeat last session (${l.items.length} words, ${l.minutes ? l.minutes + " min" : "endless"})`;
}

/* ---- Geluidsbestand maken ----
   Dit begint al terwijl zij de woorden bekijkt. Daardoor start het geluid meteen na een tik op Play. */
let prep = null, timer = 0;
const keyOf = (items, minutes) => minutes + "|" + items.map(i => i.id).join();
const clipUrl = (i, l) => new URL(`clips/${i.id}.${l}.mp3?v=${lib.v}`, location.href).href;
function prepare(items, minutes) {
  const key = keyOf(items, minutes);
  if (prep && prep.key === key && !prep.failed) return prep;
  drop(); const w = new Worker(`js/session-worker.js?v=${V}`), me = prep = { key, items: [...items], minutes, data: null, failed: false, progress: 0, stop: () => w.terminate() };
  me.promise = new Promise((ok, no) => {
    const fail = m => { w.terminate(); me.failed = true; no(new Error(m)); };
    w.onmessage = ({ data }) => {
      if (data.progress != null) { me.progress = data.progress; if (me.onprogress) me.onprogress(); return; }
      if (data.error) return fail(data.error);
      w.terminate(); me.data = { ...data, items: me.items, minutes, loop: !minutes, url: URL.createObjectURL(data.blob) }; ok(me.data);
    };
    w.onerror = e => fail(e.message || "worker");
    w.postMessage({ items: items.map(i => ({ en: clipUrl(i, "en"), nl: clipUrl(i, "nl") })), minutes: minutes || LOOP_MINUTES, loop: !minutes });
  });
  me.promise.catch(() => {});
  return me;
}
function drop() { if (!prep) return; prep.stop(); if (prep.data && prep.data !== cur) URL.revokeObjectURL(prep.data.url); prep = null; }
function soon() { clearTimeout(timer); timer = setTimeout(() => { if (!cur && !waiting) prepare(picked, set.minutes); }, 300); }

let waiting = false;
async function play(items, minutes) {
  if (waiting) return;
  clearTimeout(timer); $("msg").textContent = "";
  const p = prepare(items, minutes);
  if (p.data) return begin(p.data); // direct in de tik, anders weigert Safari het geluid
  waiting = true; busy(true);
  // Nog niet klaar: speel stilte binnen de tik, dan mag het echte bestand straks zonder nieuwe tik starten.
  audio.loop = true; audio.src = `audio/stilte.mp3?v=${V}`; audio.play().catch(() => {});
  p.onprogress = () => { $("play").textContent = `Getting ready… ${Math.round(p.progress * 100)}%`; }; p.onprogress();
  try { const d = await p.promise; waiting = false; busy(false); begin(d); }
  catch (e) { waiting = false; busy(false); audio.pause(); audio.removeAttribute("src"); $("msg").textContent = "The words didn't load. Check your internet connection and press Play again."; }
}
function busy(on) { $("play").disabled = $("repeat").disabled = on; if (!on) $("play").textContent = "Play"; }

/* ---- Speler ---- */
let cur = null, done = false, lastCue = -1, saveUrl = null;
function begin(d) {
  cur = d; prep = null; done = false; aim = null; lastCue = -1;
  store("dw-last", { items: d.items.map(({ id, type, en, nl }) => ({ id, type, en, nl })), minutes: d.minutes });
  audio.loop = d.loop; audio.src = d.url;
  $("note").textContent = ""; $("listen").hidden = $("bar").hidden = true; $("player").hidden = false; scrollTo(0, 0); paint(); face();
  audio.play().catch(() => face());
}
function close() {
  audio.pause(); audio.removeAttribute("src"); audio.load(); if (cur) URL.revokeObjectURL(cur.url); cur = null; aim = null;
  if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; try { navigator.mediaSession.playbackState = "none"; } catch (e) {} }
  $("player").hidden = true; $("listen").hidden = $("bar").hidden = false; showRepeat(); soon(); $("play").focus();
}
let aim = null, tries = 0; // plek waar we naartoe springen, tot Safari daar echt is
const pos = () => aim == null ? audio.currentTime : aim;
function seek(t) { aim = t; tries = 0; audio.currentTime = t; }
/* Safari negeert een sprong soms als de vorige nog bezig is. Controleer dus of we er zijn. */
function landed() {
  if (aim == null || audio.seeking) return;
  if (Math.abs(audio.currentTime - aim) > 1 && tries < 6) { tries++; audio.currentTime = aim; return; }
  aim = null; paint();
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
  navigator.mediaSession.metadata = new MediaMetadata({ title: w.nl, artist: w.en, album: "Dutch words", artwork: [{ src: new URL("icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }] });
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
audio.addEventListener("timeupdate", () => { if (!cur) return; aim != null ? landed() : paint(); });
audio.addEventListener("ended", () => { if (!cur) return; done = true; paint(); face(); });
audio.addEventListener("error", () => { if (cur && audio.error) $("note").textContent = "The sound stopped working. Go back and press Play again."; });
document.addEventListener("visibilitychange", () => { if (!document.hidden && cur) { paint(); face(); } });

$("toggle").onclick = () => audio.paused ? resume() : audio.pause();
$("prev").onclick = () => jump(-1); $("next").onclick = () => jump(1); $("close").onclick = close;
$("play").onclick = () => play(picked, set.minutes);
$("again").onclick = () => { picked = draw(set.count, []); showList(); };
$("repeat").onclick = () => { const l = load("dw-last", null); if (l) play(l.items, l.minutes); };
$("save").onclick = async () => {
  const f = new File([cur.blob], `dutch-words-${new Date().toISOString().slice(0, 10)}-${cur.items.length}-words.mp3`, { type: "audio/mpeg" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) { $("note").textContent = "Choose “Save to Files”."; await navigator.share({ files: [f] }); }
    else { if (saveUrl) URL.revokeObjectURL(saveUrl); saveUrl = URL.createObjectURL(f); el("a", { href: saveUrl, download: f.name }).click(); }
    $("note").textContent = "";
  } catch (e) { $("note").textContent = e.name === "AbortError" ? "" : "Saving didn't work. Please try again."; }
};

async function boot() {
  $("msg").textContent = "";
  try {
    const r = await fetch(`words.json?v=${V}`); if (!r.ok) throw new Error(r.status); lib = await r.json();
    set.themes = set.themes.filter(t => lib.themes.includes(t));
    picked = draw(set.count, []); showChoices(); showList(); showRepeat(); $("play").disabled = false; $("play").textContent = "Play"; $("play").onclick = () => play(picked, set.minutes);
  } catch (e) { $("msg").textContent = "The app didn't load. Check your internet connection."; $("play").disabled = false; $("play").textContent = "Try again"; $("play").onclick = boot; }
}
boot();
