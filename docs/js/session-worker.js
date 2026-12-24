/* Zet de woordclips achter elkaar tot één doorlopend MP3-bestand. */
importScripts("../vendor/lamejs/lamejs.js", "audio-core.js");
onmessage = async ({ data }) => {
  try {
    const [idx, bin] = await Promise.all([fetch("../audio/proef.json").then(r => r.json()), fetch("../audio/proef.bin").then(r => r.arrayBuffer())]);
    let o = 0; const cut = n => { const u = new Uint8Array(bin, o, n); o += n; return u; };
    const words = idx.map(w => ({ en: cut(w.len[0]), nl: cut(w.len[1]), slow: cut(w.len[2]) }));
    const s = AudioCore.buildSession(words, data.minutes, data.loop, undefined, p => postMessage({ progress: p }));
    postMessage({ blob: new Blob(s.parts, { type: "audio/mpeg" }), cues: s.cues, duration: s.duration, words: idx.map(w => ({ en: w.en, nl: w.nl })) });
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
