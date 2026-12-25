/* Haalt de woordclips op en zet ze achter elkaar tot één doorlopend MP3-bestand. */
importScripts("../vendor/lamejs/lamejs.js", "audio-core.js?v=3");
onmessage = async ({ data }) => {
  try {
    let got = 0;
    const once = async url => {
      const r = await fetch(url); if (!r.ok) throw new Error(`clip ${r.status}`);
      const u = new Uint8Array(await r.arrayBuffer());
      if (!u.length || u.length % AudioCore.FRAME_BYTES || u[0] !== 0xff) throw new Error("clip is damaged");
      return u;
    };
    // Een korte hapering van het internet of de website mag de sessie niet laten mislukken.
    const clip = async url => {
      for (let n = 0; ; n++) {
        try { const u = await once(url); postMessage({ progress: ++got / data.items.length * 0.45 }); return u; }
        catch (e) { if (n === 3 || e.message === "clip 404") throw e; await new Promise(r => setTimeout(r, 400 * 2 ** n)); }
      }
    };
    const words = await Promise.all(data.items.map(async i => { const [en, nl] = await Promise.all([clip(i.en), clip(i.nl)]); return { en, nl }; }));
    const s = AudioCore.buildSession(words, data.minutes, data.loop, undefined, p => postMessage({ progress: 0.9 + 0.1 * p }));
    postMessage({ blob: new Blob(s.parts, { type: "audio/mpeg" }), cues: s.cues, duration: s.duration });
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
