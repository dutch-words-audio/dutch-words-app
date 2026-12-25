/* Piper op de telefoon. Eén worker per taal: na afloop sluit de pagina hem af,
   zodat het geheugen vrijkomt voordat de volgende stem wordt geladen.
   onnxruntime-web 1.18.0 heeft nog een versie zonder gedeeld geheugen; nieuwere versies reserveren
   4 GB gedeeld geheugen en dat weigert Safari op de iPhone vaak. */
importScripts("../vendor/ort/ort.wasm.min.js", "../vendor/lamejs/lamejs.js", "audio-core.js?v=3", "../vendor/piper/piper_phonemize.js");
const base = new URL("../", self.location.href).href;
ort.env.wasm.numThreads = 1; ort.env.wasm.simd = true; ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = base + "vendor/ort/";
let stage = "start";
const say = (s, p = null) => { stage = s; postMessage({ stage: s, progress: p }); };

// Bewaren in IndexedDB. De Cache-opslag raakte in WebKit bestanden kwijt na herladen.
const db = new Promise((ok, no) => { const r = indexedDB.open("dutch-words", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const files = async (mode, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction("files", mode), r = f(t.objectStore("files")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error || r.error); }); };

// Haal een bestand één keer op en bewaar het daarna op de telefoon.
async function stored(name, label) {
  let hit = null; try { hit = await files("readonly", s => s.get(name)); } catch (e) {}
  if (hit) return { buf: hit, cached: true };
  const r = await fetch(base + name); if (!r.ok) throw new Error(`${label}: ${r.status}`);
  const total = +r.headers.get("content-length") || 0, rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (total) say(label, Math.min(1, n / total)); }
  const u = new Uint8Array(n); n = 0; while (parts.length) { const p = parts.shift(); u.set(p, n); n += p.length; }
  try { await files("readwrite", s => s.put(u.buffer, name)); } catch (e) { postMessage({ note: "bewaren op de telefoon mislukte (" + (e && e.name) + ")" }); }
  return { buf: u.buffer, cached: false };
}

// Tekst naar klanken (espeak-ng).
async function phonemize(texts, lang) {
  const out = [], err = [];
  const m = await createPiperPhonemize({ print: l => out.push(l), printErr: l => err.push(l), locateFile: f => base + "vendor/piper/" + f });
  m.callMain(["-l", lang, "--input", JSON.stringify(texts.map(t => ({ text: t.trim() }))), "--espeak_data", "/espeak-ng-data"]);
  const rows = out.map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(r => r && r.phonemes);
  if (rows.length !== texts.length) throw new Error(`klanken: ${rows.length} van ${texts.length} ${err.join(" ").slice(0, 200)}`);
  return rows.map(r => r.phonemes);
}

// Klanken naar de nummers van deze stem, inclusief samengevoegde tweeklanken.
function toIds(ph, cfg) {
  const map = cfg.phoneme_id_map, cl = new Set((cfg.vowel_clusters || []).map(c => c.join(""))), ids = [...map["^"], ...map["_"]], missing = [];
  for (let i = 0; i < ph.length; i++) {
    let p = ph[i]; if (i + 1 < ph.length && cl.has(p + ph[i + 1])) p += ph[++i];
    if (!map[p]) { missing.push(p); continue; }
    ids.push(...map[p], ...map["_"]);
  }
  return { ids: [...ids, ...map["$"]], missing };
}

onmessage = async ({ data }) => {
  const t0 = performance.now(), sec = () => (performance.now() - t0) / 1000;
  const { name, tempo } = AudioCore.VOICES[data.lang];
  try {
    say("Instellingen van de stem laden");
    const cfg = JSON.parse(new TextDecoder().decode((await stored(`voices/${name}.onnx.json`, "Instellingen")).buf));
    say("Uitspraak bepalen");
    const ph = await phonemize(data.items.map(i => i.text.replace(/[.\s]+$/, "") + "."), cfg.espeak.voice);
    if (data.onlyPhonemes) { postMessage({ done: true, phonemes: ph.map(p => ({ p, ...toIds(p, cfg) })) }); return; }
    say("Stem laden", 0);
    let model = await stored(`voices/${name}.onnx`, "Stem downloaden (eenmalig, 63 MB)");
    const cached = model.cached, tLoad = sec();
    say("Stem starten");
    const session = await ort.InferenceSession.create(model.buf, { executionProviders: ["wasm"], enableCpuMemArena: false, enableMemPattern: false });
    model = null; const tStart = sec(), sr = cfg.audio.sample_rate;
    for (let n = 0; n < data.items.length; n++) {
      const it = data.items[n], { ids, missing } = toIds(ph[n], cfg), takes = [];
      for (let k = 0; k < (data.takes || 3); k++) {
        say(`Uitspreken: ${it.text}`, (n + k / (data.takes || 3)) / data.items.length);
        const feeds = { input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]), scales: new ort.Tensor("float32", Float32Array.from([0.333, tempo, 0.1]), [3]) };
        const r = await session.run(feeds); takes.push(new Float32Array(r[session.outputNames[0]].data));
      }
      const b = AudioCore.bestTake(takes, sr);
      postMessage({ clip: AudioCore.finish(b.audio, sr, data.lang), key: it.key, info: { duur: +b.info.dur.toFixed(2), goed: `${b.good}/${b.total}`, onbekend: missing } });
    }
    await session.release();
    postMessage({ done: true, cached, times: { laden: tLoad, starten: tStart - tLoad, spreken: sec() - tStart, totaal: sec() } });
  } catch (e) { postMessage({ error: `${stage}: ${e && e.name || "Fout"}: ${e && e.message || e}` }); }
};
