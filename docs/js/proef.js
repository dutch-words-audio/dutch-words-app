"use strict";
const $ = id => document.getElementById(id), audio = $("audio"), fmt = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const LOG = "proef-log", RUNS = "proef-piper", load = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch (e) { return []; } }, store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const pageId = Date.now(), clock = t => new Date(t).toLocaleTimeString("nl-NL");
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}

const ver = (navigator.userAgent.match(/Version\/([\d.]+)/) || [])[1];
const env = `${standalone ? "Geopend vanaf het beginscherm" : "Geopend in de browser"} · ${ver ? "Safari " + ver : "andere browser"} · scherm ${screen.width}×${screen.height} @${devicePixelRatio} · audioSession ${navigator.audioSession ? "ja" : "nee"}`;
$("env").textContent = env;

/* ---- Speler ---- */
const files = {}; let cur = null, run = null, byUser = false;
function build(n, minutes, loop) {
  const w = new Worker("js/session-worker.js?v=2"), b = $("start" + n), t0 = performance.now();
  w.onmessage = ({ data }) => {
    if (data.progress != null) return void (b.textContent = `Bestand maken… ${Math.round(data.progress * 100)}%`);
    w.terminate();
    if (data.error) { b.textContent = "Bestand maken mislukt"; $("res" + n).innerHTML = ""; return show(n, false, data.error); }
    files[n] = { ...data, loop, url: URL.createObjectURL(data.blob), ms: Math.round(performance.now() - t0) };
    b.disabled = false; b.textContent = "Start";
  };
  w.onerror = e => { b.textContent = "Bestand maken mislukt"; show(n, false, e.message || "onbekende fout"); };
  w.postMessage({ minutes, loop });
}
function show(n, ok, text) { const r = $("res" + n); r.textContent = text; r.className = "result " + (ok === true ? "ok" : ok === false ? "bad" : ""); }

async function start(n) {
  let f = files[n], src = "op de telefoon gemaakt";
  if (n === 1 && $("static").checked && files.static) { f = files.static; src = "kant-en-klaar"; }
  finish("opnieuw gestart"); cur = { ...f, n };
  audio.loop = f.loop; audio.src = f.url;
  run = { n, src, waar: standalone ? "beginscherm" : "browser", began: Date.now(), D: f.duration, played: 0, hidden: 0, loops: 0, stops: [], acts: [], state: "speelt", max: 0 };
  mark.w = null; aim = null; $("player").hidden = false; show(n, null, "Speelt. Vergrendel nu de iPhone.");
  try { await audio.play(); } catch (e) { run.state = "startte niet: " + e.name; show(n, false, run.state); save(); }
}
const mark = { w: null, t: 0, hid: false };
let aim = null; // plek waar we zelf naartoe springen, tot Safari daar is aangekomen
const pos = () => aim == null ? audio.currentTime : aim;
let tries = 0;
function seek(t) { aim = t; tries = 0; mark.w = null; audio.currentTime = t; }
/* Safari negeert een sprong soms als de vorige nog bezig is. Controleer dus of we er zijn. */
function landed() {
  if (aim == null || audio.seeking) return;
  if (Math.abs(audio.currentTime - aim) > 1 && tries < 6) { tries++; audio.currentTime = aim; return; }
  aim = null; mark.t = audio.currentTime; mark.w = audio.paused ? null : Date.now(); if (cur) paint();
}
/* Vergelijk de echte klok met de plek in het bestand. Zo zien we ook achteraf
   of het geluid doorliep terwijl de pagina op de achtergrond stil stond. */
function tick() {
  if (!run || !cur) return;
  const now = Date.now(), t = audio.currentTime;
  if (aim != null) { landed(); return paint(); }
  if (mark.w != null && !audio.paused) {
    const dw = (now - mark.w) / 1000; let dc = t - mark.t;
    if (cur.loop) { const k = Math.max(0, Math.round((dw - dc) / run.D)); dc += k * run.D; run.loops += k; }
    if (dc - dw > 2) dc = dw;
    if (dc > 0) { run.played += dc; if (document.hidden || mark.hid) run.hidden += dc; }
    if (dw - dc > 2) run.stops.push(`${clock(now)}: ${Math.round(dw - dc)} s stil`);
  }
  mark.w = audio.paused ? null : now; mark.t = t; mark.hid = document.hidden; paint();
}
function cueAt(t) { let a = 0, b = cur.cues.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (cur.cues[m].t <= t + 0.01) a = m; else b = m - 1; } return a; }
let lastCue = -1;
function paint() {
  const i = cueAt(pos()), w = cur.words[cur.cues[i].w];
  $("word").textContent = `${w.en} – ${w.nl}`;
  $("time").textContent = cur.loop ? `Herhaalt · ${fmt(run.played)} gespeeld` : `Nog ${fmt(cur.duration - pos())}`;
  if (i !== lastCue) { lastCue = i; meta(w); }
}
function meta(w) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: `${w.en} – ${w.nl}`, artist: "Dutch words", artwork: [{ src: new URL("icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }] });
  try { navigator.mediaSession.setPositionState({ duration: cur.duration, position: Math.min(pos(), cur.duration), playbackRate: 1 }); } catch (e) {}
}
function jump(d, from) {
  if (!cur) return; tick();
  let i = cueAt(pos());
  if (d > 0) i = (i + 1) % cur.cues.length; else if (pos() - cur.cues[i].t < 3) i = (i - 1 + cur.cues.length) % cur.cues.length;
  seek(cur.cues[i].t); paint(); act(d > 0 ? "volgende" : "vorige", from);
}
function act(a, from) { if (run && run.acts.length < 40) run.acts.push(`${clock(Date.now())} ${a} (${from})`); }
function pause(from) { tick(); byUser = true; act("pauze", from); audio.pause(); }
function play(from) { act("verder", from); audio.play().catch(e => { if (run) run.stops.push(`${clock(Date.now())}: verder spelen geweigerd (${e.name})`); save(); }); }
/* iOS negeert knoppen die te vroeg zijn aangemeld; daarom bij elke start opnieuw. */
function handlers() {
  if (!("mediaSession" in navigator)) return;
  const set = (k, f) => { try { navigator.mediaSession.setActionHandler(k, f); } catch (e) {} }, v = "vergrendelscherm";
  set("play", () => play(v)); set("pause", () => pause(v)); set("previoustrack", () => jump(-1, v)); set("nexttrack", () => jump(1, v)); set("seekbackward", null); set("seekforward", null);
}
audio.addEventListener("playing", () => { handlers(); byUser = false; if (run) run.state = "speelt"; mark.w = Date.now(); mark.t = audio.currentTime; $("toggle").textContent = "Pauze"; lastCue = -1; if (cur) paint(); });
audio.addEventListener("seeked", landed); // een loop springt zelf terug; die telt tick()
audio.addEventListener("timeupdate", tick);
audio.addEventListener("pause", () => { $("toggle").textContent = "Verder"; if (!run) return; if (!audio.ended && !byUser) run.stops.push(`${clock(Date.now())}: gestopt buiten de knoppen om`); run.state = audio.ended ? "klaar" : "gepauzeerd"; mark.w = null; verdict(); });
audio.addEventListener("ended", () => { run.max = 1; run.played = Math.max(run.played, 0); run.state = "klaar"; verdict(); });
audio.addEventListener("error", () => { if (run && audio.error) { run.state = "fout " + audio.error.code; verdict(); } });
document.addEventListener("visibilitychange", () => { tick(); if (!document.hidden) verdict(); });
setInterval(() => { if (run && !audio.paused) { tick(); save(); } }, 5000);
$("toggle").onclick = () => audio.paused ? play("scherm") : pause("scherm");
$("prev").onclick = () => jump(-1, "scherm"); $("next").onclick = () => jump(1, "scherm");
$("start1").onclick = () => start(1); $("start2").onclick = () => start(2);

function good(r) { return !r.stops.length && r.hidden >= (r.n === 1 ? 15 : 40) * 60 && (r.n === 1 ? r.state === "klaar" : r.played >= 45 * 60); }
function line(r) { return `Test ${r.n} (${r.waar}, ${r.src}), ${new Date(r.began).toLocaleString("nl-NL")}: ${r.state}, ${fmt(r.played)} gespeeld, waarvan ${fmt(r.hidden)} vergrendeld of op de achtergrond${r.n === 2 ? `, ${r.loops}× opnieuw begonnen` : ""}. ${r.stops.length ? "Onderbrekingen: " + r.stops.slice(0, 8).join("; ") : "Geen onderbrekingen"}.${r.acts.length ? " Knoppen: " + r.acts.slice(0, 12).join("; ") + "." : ""}`; }
function verdict() {
  if (!run) return; save();
  const g = good(run), t = `${fmt(run.played)} gespeeld, waarvan ${fmt(run.hidden)} vergrendeld.`;
  show(run.n, g ? true : run.stops.length ? false : null, g ? `Gelukt. ${t} Geen onderbrekingen.` : run.stops.length ? `${t} Onderbroken: ${run.stops.slice(-3).join("; ")}` : t);
}
function save() { if (!run) return; const l = load(LOG).filter(r => r.began !== run.began); l.push(run); store(LOG, l.slice(-12)); report(); }
function finish(why) { if (run && (run.state === "speelt" || run.state === "gepauzeerd")) { tick(); run.state = why; save(); } }

/* ---- Piper ---- */
let listenUrl = null;
function speak(voice, items, base, span) {
  return new Promise((ok, no) => {
    const w = new Worker("js/piper-worker.js?v=2"), clips = {}, info = {}, notes = []; let t;
    const end = f => { clearTimeout(t); w.terminate(); f(); }, alive = () => { clearTimeout(t); t = setTimeout(() => end(() => no(new Error("geen antwoord binnen 3 minuten"))), 180000); };
    alive();
    w.onmessage = ({ data }) => {
      alive();
      if (data.note) notes.push(data.note);
      if (data.stage) { $("stage").textContent = data.stage; data.progress == null ? $("bar").removeAttribute("value") : $("bar").value = base + span * data.progress; }
      if (data.clip) { clips[data.key] = data.clip; info[data.key] = data.info; }
      if (data.error) end(() => no(new Error(data.error)));
      if (data.done) end(() => ok({ clips, info, times: data.times, cached: data.cached, notes }));
    };
    w.onerror = e => end(() => no(new Error(e.message || "de worker is gestopt")));
    w.postMessage({ voice, items, takes: 3 });
  });
}
$("make").onclick = async () => {
  const en = $("en").value.trim(), nl = $("nl").value.trim(); if (!en || !nl) return show(3, false, "Vul beide woorden in.");
  $("make").disabled = true; $("listen").hidden = true; $("prog").hidden = false; show(3, null, "");
  const rec = { page: pageId, at: Date.now(), waar: standalone ? "beginscherm" : "browser", en, nl };
  try {
    const a = await speak("en_US-bryce-medium", [{ key: "en", text: en }], 0, 0.5);
    const b = await speak("nl_NL-alex-medium", [{ key: "nl", text: nl }], 0.5, 0.5);
    const gap = s => files.silence.subarray(0, Math.round(s / 0.024) * 144);
    if (listenUrl) URL.revokeObjectURL(listenUrl);
    listenUrl = URL.createObjectURL(new Blob([a.clips.en, gap(2), b.clips.nl, gap(1.5), b.clips.nl, gap(1.5), b.clips.nl, gap(0.5)], { type: "audio/mpeg" }));
    rec.ok = true; rec.cached = a.cached && b.cached; rec.en_s = +a.times.totaal.toFixed(1); rec.nl_s = +b.times.totaal.toFixed(1); rec.let_op = [...a.notes, ...b.notes].join("; "); rec.info = { ...a.info, ...b.info };
    show(3, true, `Gelukt in ${Math.round(a.times.totaal + b.times.totaal)} seconden${rec.cached ? ", stemmen stonden al op de telefoon" : ", inclusief downloaden"}.`); $("listen").hidden = false;
  } catch (e) { rec.ok = false; rec.fout = e.message; show(3, false, "Mislukt. " + e.message); }
  $("prog").hidden = true; $("make").disabled = false;
  const l = load(RUNS); l.push(rec); store(RUNS, l.slice(-15)); report();
};
$("listen").onclick = () => { finish("gestopt voor test 3"); run = null; cur = null; $("player").hidden = true; audio.loop = false; audio.src = listenUrl; audio.play().catch(e => show(3, false, "Afspelen mislukt: " + e.name)); };
$("reload").onclick = () => location.reload();

/* ---- Uitslag ---- */
function report() {
  const p = load(RUNS), pages = new Set(p.filter(r => r.ok).map(r => r.page)).size;
  $("count").textContent = `Gelukt na vers laden: ${Math.min(pages, 4)} van 4.`;
  $("log").textContent = [env, ...load(LOG).map(line), ...p.map(r => `Test 3 (${r.waar}) ${clock(r.at)}: ${r.ok ? `gelukt, Engels ${r.en_s} s, Nederlands ${r.nl_s} s${r.cached ? "" : ", met download"}${r.let_op ? ", let op: " + r.let_op : ""}` : "mislukt, " + r.fout}`)].join("\n\n");
}
$("copy").onclick = async () => { try { await navigator.clipboard.writeText($("log").textContent); $("copied").textContent = "Gekopieerd. Plak het in een bericht."; } catch (e) { $("copied").textContent = "Kopiëren lukt niet. Selecteer de tekst hieronder."; } };
$("save").onclick = async () => {
  const f = new File([files[1].blob], "dutch-words-20min.mp3", { type: "audio/mpeg" });
  try { if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] }); else { const a = document.createElement("a"); a.href = files[1].url; a.download = f.name; a.click(); } } catch (e) { if (e.name !== "AbortError") $("copied").textContent = "Bewaren mislukt: " + e.name; }
};
addEventListener("pagehide", () => { if (run && run.state === "speelt") { tick(); save(); } });
{ const l = load(LOG), r = l[l.length - 1]; if (r && r.state === "speelt") { r.state = "pagina werd afgesloten"; store(LOG, l); show(r.n, false, `Vorige keer: ${fmt(r.played)} gespeeld en daarna werd de pagina afgesloten.`); } }
fetch("audio/stilte.mp3").then(r => r.arrayBuffer()).then(b => files.silence = new Uint8Array(b));
fetch("audio/proef-20min.json?v=2").then(r => r.json()).then(async j => { files.static = { ...j, loop: false, url: "audio/proef-20min.mp3?v=2", words: (await (await fetch("audio/proef.json?v=2")).json()).map(w => ({ en: w.en, nl: w.nl })) }; });
build(1, 20, false); build(2, 10, true); report();
