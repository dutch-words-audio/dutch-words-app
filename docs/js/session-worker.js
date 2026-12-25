/* Haalt de woorden op en zet ze achter elkaar tot één doorlopend MP3-bestand.
   Een categorie is één pakket (alle clips achter elkaar), een mix haalt losse clips op.
   Alles wat goed is binnengekomen blijft op de telefoon bewaard en hoeft daarna niet meer van internet. */
if (typeof AudioCore === "undefined") importScripts("audio-core.js?v=6"); // app.js plakt beide bestanden meestal al aan elkaar
const nap = ms => new Promise(r => setTimeout(r, ms));
const good = (u, size) => u.length === size && u.length % AudioCore.FRAME_BYTES === 0 && u[0] === 0xff;

// De opslag op de telefoon is een extraatje: weigert die of blijft die hangen, dan gaan we zonder verder.
let box = null; const saving = [];
const briefly = p => Promise.race([p, nap(1500)]);
async function openBox(name) {
  try { box = await briefly(caches.open(name)) || null; if (box) caches.keys().then(ks => ks.forEach(k => { if (k.startsWith("dw-audio-") && k !== name) caches.delete(k); })).catch(() => {}); } catch (e) { box = null; }
}

async function once(url, n) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
  try {
    // Bij een nieuwe poging de tussenopslag overslaan: daar kan een kapot antwoord in zitten.
    const r = await fetch(url, { signal: stop.signal, cache: n ? "reload" : "default" });
    if (!r.ok) throw new Error("error " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  } catch (e) { throw stop.signal.aborted ? new Error("too slow") : /^error /.test(e.message) ? e : new Error("no connection: " + e.message); }
  finally { clearTimeout(t); }
}
async function get(url, size) {
  try { const hit = box && await briefly(box.match(url)); if (hit) { const u = new Uint8Array(await hit.arrayBuffer()); if (good(u, size)) return u; } } catch (e) {}
  for (let n = 0; ; n++) {
    try {
      const u = await once(url, n); if (!good(u, size)) throw new Error(`incomplete: ${u.length} of ${size}`);
      if (box) saving.push(box.put(url, new Response(u, { headers: { "Content-Type": "audio/mpeg" } })).catch(() => {}));
      return u;
    } catch (e) { if (n === 3) throw e; await nap(500 * 2 ** n); }
  }
}

async function fromPack(data) {
  const all = await get(data.pack, data.items.reduce((s, i) => s + i.b[0] + i.b[1], 0)); let o = 0;
  const cut = n => { const u = all.subarray(o, o += n); if (u[0] !== 0xff) throw new Error("pack does not match"); return u; };
  return data.items.map(i => ({ en: cut(i.b[0]), nl: cut(i.b[1]) }));
}
async function fromClips(data) {
  const todo = data.items.flatMap((i, w) => [[i.en, i.b[0], w, "en"], [i.nl, i.b[1], w, "nl"]]), out = data.items.map(() => ({})), all = todo.length; let got = 0;
  const lane = async () => { for (let j; (j = todo.shift());) { out[j[2]][j[3]] = await get(j[0], j[1]); postMessage({ progress: ++got / all * 0.9 }); } };
  await Promise.all([1, 2, 3, 4, 5, 6].map(lane)); // zes tegelijk: genoeg voor snelheid, niet te veel voor een telefoon
  return out;
}

onmessage = async ({ data }) => {
  try {
    postMessage({ progress: 0 }); await openBox(data.box);
    let words = null;
    if (data.pack) try { words = await fromPack(data); } catch (e) {}
    if (!words) words = await fromClips(data);
    const s = AudioCore.buildSession(words, data.minutes, data.loop, undefined, p => postMessage({ progress: 0.9 + 0.1 * p }));
    postMessage({ blob: new Blob(s.parts, { type: "audio/mpeg" }), cues: s.cues, duration: s.duration });
    await Promise.all(saving); close(); // eerst opslaan, dan pas stoppen; het geluid speelt dan al
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
