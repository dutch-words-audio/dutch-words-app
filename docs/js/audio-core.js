/* Gedeelde audiofuncties. Werkt in een Web Worker en op de computer (jsc).
   Alles is mono MP3, 24 kHz, 48 kbps: elk blokje (frame) is precies 144 bytes en 24 ms.
   Clips en stiltes kunnen daardoor achter elkaar worden gezet zonder opnieuw te coderen. */
const AudioCore = (() => {
  const SR = 24000, KBPS = 48, FRAME_SAMPLES = 576, FRAME_BYTES = 144, FRAME_SEC = FRAME_SAMPLES / SR;

  function toInt16(f32) {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) out[i] = Math.max(-1, Math.min(1, f32[i])) * 32767;
    return out;
  }

  // Codeer een clip en controleer dat elk frame de vaste grootte heeft.
  function encode(f32) {
    const enc = new lamejs.Mp3Encoder(1, SR, KBPS), pcm = toInt16(f32), parts = [];
    let n = 0;
    const push = b => { if (b.length) { const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice(); parts.push(u); n += u.length; } };
    for (let i = 0; i < pcm.length; i += 1152) push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
    push(enc.flush());
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    if (n % FRAME_BYTES) throw new Error("Onverwachte MP3-lengte " + n);
    for (let i = 0; i < n; i += FRAME_BYTES) if (out[i] !== 0xff || (out[i + 1] & 0xe0) !== 0xe0) throw new Error("MP3-frame klopt niet op " + i);
    return out;
  }

  let silent = null;
  function silence(seconds) {
    if (!silent) silent = encode(new Float32Array(2400)).slice(0, FRAME_BYTES);
    const k = Math.max(0, Math.round(seconds / FRAME_SEC)), out = new Uint8Array(k * FRAME_BYTES);
    for (let i = 0; i < k; i++) out.set(silent, i * FRAME_BYTES);
    return out;
  }

  // Omrekenen naar 24 kHz met een sinc-filter.
  function resample(x, from, to = SR) {
    if (from === to) return x;
    const n = Math.floor(x.length * to / from), out = new Float32Array(n), W = 16, cut = Math.min(1, to / from);
    for (let i = 0; i < n; i++) {
      const p = i * from / to, c = Math.floor(p); let s = 0, ws = 0;
      for (let k = c - W + 1; k <= c + W; k++) {
        const d = p - k, a = Math.PI * d * cut, w = 0.5 + 0.5 * Math.cos(Math.PI * d / W), h = (d === 0 ? 1 : Math.sin(a) / a) * w;
        ws += h; if (k >= 0 && k < x.length) s += x[k] * h;
      }
      out[i] = s / ws;
    }
    return out;
  }

  // Waar begint en eindigt het woord, en zit er een gat in?
  function inspect(a, sr) {
    const w = Math.floor(sr * 0.01), n = Math.floor(a.length / w), e = new Float32Array(n); let max = -120;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i * w; j < (i + 1) * w; j++) s += a[j] * a[j]; e[i] = 20 * Math.log10(Math.max(1e-6, Math.sqrt(s / w))); if (e[i] > max) max = e[i]; }
    let first = -1, last = 0, run = 0, gap = 0;
    for (let i = 0; i < n; i++) if (e[i] > max - 32) { if (first < 0) first = i; else gap = Math.max(gap, i - last - 1); last = i; }
    if (first < 0) first = 0;
    return { start: first * 0.01, end: (last + 1) * 0.01, dur: (last + 1 - first) * 0.01, tail: a.length / sr - (last + 1) * 0.01, gap: gap * 0.01 };
  }

  // Kies uit meerdere opnamen de meest gemiddelde goede, knip stilte weg en maak het volume gelijk.
  function bestTake(takes, sr) {
    const all = takes.map(a => ({ a, i: inspect(a, sr) }));
    const good = all.filter(t => t.i.tail >= 0.03 && t.i.gap <= 0.2), pool = good.length ? good : all;
    const d = pool.map(t => t.i.dur).sort((x, y) => x - y), med = d[d.length >> 1];
    const t = pool.reduce((p, q) => Math.abs(q.i.dur - med) < Math.abs(p.i.dur - med) ? q : p);
    const a = t.a.slice(Math.max(0, Math.floor((t.i.start - 0.06) * sr)), Math.min(t.a.length, Math.floor((t.i.end + 0.12) * sr)));
    const f = Math.floor(0.01 * sr), g = Math.floor(0.04 * sr);
    for (let i = 0; i < f; i++) a[i] *= i / f;
    for (let i = 0; i < g; i++) a[a.length - 1 - i] *= i / g;
    let s = 0, c = 0, pk = 1e-6;
    for (const v of a) { const m = Math.abs(v); if (m > pk) pk = m; if (m > 0.02) { s += v * v; c++; } }
    const k = Math.min(0.1 / Math.sqrt(s / Math.max(1, c) || 1), 0.89 / pk);
    for (let i = 0; i < a.length; i++) a[i] *= k;
    return { audio: a, info: t.i, good: good.length, total: takes.length };
  }

  function shuffle(n) { const r = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }

  // Per woord: één keer Engels, daarna een aantal keer Nederlands. Pauzes in seconden.
  const PATTERN = { repeat: 3, afterEn: 2, between: 1.5, afterWord: 2 };
  function pair(en, nl, pattern = PATTERN) {
    const p = { ...PATTERN, ...pattern }, out = [en, silence(p.afterEn)];
    for (let i = 1; i <= p.repeat; i++) out.push(nl, silence(i < p.repeat ? p.between : p.afterWord));
    return out;
  }

  /* Rondes in steeds een andere volgorde. Nooit twee keer hetzelfde woord achter elkaar,
     ook niet op de overgang van het einde naar het begin bij een loop. */
  function buildSession(words, minutes, loop, pattern = PATTERN, progress = () => {}) {
    const clips = words.map(w => pair(w.en, w.nl, pattern)), target = Math.round(minutes * 60 / FRAME_SEC) * FRAME_BYTES, parts = [], cues = [];
    let bytes = 0, prev = -1, first = -1;
    const add = u => { parts.push(u); bytes += u.length; };
    while (bytes < target) {
      const order = shuffle(words.length);
      if (words.length > 1 && order[0] === prev) order.push(order.shift());
      for (const w of order) {
        if (bytes >= target) break;
        if (first < 0) first = w;
        cues.push({ t: bytes / FRAME_BYTES * FRAME_SEC, w });
        clips[w].forEach(add);
        prev = w;
      }
      progress(Math.min(1, bytes / target));
    }
    if (loop && prev === first && words.length > 2) {
      const last = cues.pop(); bytes = Math.round(last.t / FRAME_SEC) * FRAME_BYTES; parts.length -= clips[last.w].length;
    }
    return { parts, cues, bytes, duration: bytes / FRAME_BYTES * FRAME_SEC };
  }
  return { SR, FRAME_BYTES, FRAME_SEC, encode, silence, resample, inspect, bestTake, pair, buildSession };
})();
