"use strict";
/* Test of Piper op deze telefoon werkt, ook na herladen. */
const $ = id => document.getElementById(id), audio = $("audio"), RUNS = "proef-piper", pageId = Date.now();
const load = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch (e) { return []; } }, store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true, ver = (navigator.userAgent.match(/Version\/([\d.]+)/) || [])[1];
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
const env = `${standalone ? "Geopend vanaf het beginscherm" : "Geopend in de browser"} · ${ver ? "Safari " + ver : "andere browser"} · scherm ${screen.width}×${screen.height} @${devicePixelRatio}`;
$("env").textContent = env;
let silence = null, url = null;
function show(ok, text) { $("res").textContent = text; $("res").className = "result " + (ok === true ? "ok" : ok === false ? "bad" : ""); }
function speak(lang, text, base) {
  return new Promise((ok, no) => {
    const w = new Worker("js/piper-worker.js?v=6"), notes = []; let clip, info, t;
    const end = f => { clearTimeout(t); w.terminate(); f(); }, alive = () => { clearTimeout(t); t = setTimeout(() => end(() => no(new Error("geen antwoord binnen 3 minuten"))), 180000); };
    alive();
    w.onmessage = ({ data }) => {
      alive();
      if (data.note) notes.push(data.note);
      if (data.stage) { $("stage").textContent = data.stage; data.progress == null ? $("bar2").removeAttribute("value") : $("bar2").value = base + 0.5 * data.progress; }
      if (data.clip) { clip = data.clip; info = data.info; }
      if (data.error) end(() => no(new Error(data.error)));
      if (data.done) end(() => ok({ clip, info, sec: data.times.totaal, cached: data.cached, notes }));
    };
    w.onerror = e => end(() => no(new Error(e.message || "de worker is gestopt")));
    w.postMessage({ lang, items: [{ key: lang, text }], takes: 3 });
  });
}
$("make").onclick = async () => {
  const en = $("en").value.trim(), nl = $("nl").value.trim(); if (!en || !nl) return show(false, "Vul beide woorden in.");
  $("make").disabled = true; $("listen2").hidden = true; $("prog").hidden = false; show(null, "");
  const rec = { page: pageId, at: Date.now(), waar: standalone ? "beginscherm" : "browser", en, nl };
  try {
    const a = await speak("en", en, 0), b = await speak("nl", nl, 0.5), gap = s => silence.subarray(0, Math.round(s / 0.024) * 144);
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([a.clip, gap(2), b.clip, gap(0.8), b.clip, gap(0.8), b.clip, gap(0.5)], { type: "audio/mpeg" }));
    rec.ok = true; rec.cached = a.cached && b.cached; rec.en_s = +a.sec.toFixed(1); rec.nl_s = +b.sec.toFixed(1); rec.let_op = [...a.notes, ...b.notes].join("; "); rec.info = { en: a.info, nl: b.info };
    show(true, `Gelukt in ${Math.round(a.sec + b.sec)} seconden${rec.cached ? ", stemmen stonden al op de telefoon" : ", inclusief downloaden"}.`); $("listen2").hidden = false;
  } catch (e) { rec.ok = false; rec.fout = e.message; show(false, "Mislukt. " + e.message); }
  $("prog").hidden = true; $("make").disabled = false;
  const l = load(RUNS); l.push(rec); store(RUNS, l.slice(-15)); report();
};
$("listen2").onclick = () => { audio.src = url; audio.play().catch(e => show(false, "Afspelen mislukt: " + e.name)); };
$("reload").onclick = () => location.reload();
function report() {
  const p = load(RUNS), pages = new Set(p.filter(r => r.ok).map(r => r.page)).size;
  $("count").textContent = `Gelukt na vers laden: ${Math.min(pages, 4)} van 4.`;
  $("log").textContent = [env, ...p.map(r => `Test 3 (${r.waar}) ${new Date(r.at).toLocaleString("nl-NL")}: ${r.ok ? `gelukt, Engels ${r.en_s} s, Nederlands ${r.nl_s} s${r.cached ? "" : ", met download"}${r.let_op ? ", let op: " + r.let_op : ""}` : "mislukt, " + r.fout}`)].join("\n\n");
}
$("copy").onclick = async () => { try { await navigator.clipboard.writeText($("log").textContent); $("copied").textContent = "Gekopieerd. Plak het in een bericht."; } catch (e) { $("copied").textContent = "Kopiëren lukt niet. Selecteer de tekst hieronder."; } };
fetch("audio/stilte.mp3").then(r => r.arrayBuffer()).then(b => silence = new Uint8Array(b));
report();
