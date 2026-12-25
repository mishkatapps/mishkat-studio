/* محرك الصوت المحلي لمشكاة: يعمل داخل Worker (أو في الصفحة مباشرة عند تعذر ذلك).
   تغيير الطبقة وحجم الصوت بطريقة PSOLA، كل منهما مستقل عن الآخر وعن السرعة. */
(function (root) {
  'use strict';
  const SR = 44100;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- تحليل الطبقة ---------- */
  function trackPitch(x) {
    // تخفيض معدل العينات إلى 11025 مع ترشيح بسيط
    const D = 4, n = Math.floor(x.length / D), y = new Float32Array(n), sr = SR / D;
    let s = 0;
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let j = 0; j < D; j++) a += x[i * D + j];
      s += 0.45 * (a / D - s);
      y[i] = s;
    }
    const hop = 110, win = 380, lo = Math.floor(sr / 480), hi = Math.ceil(sr / 65);
    const frames = Math.max(0, Math.floor((n - win - hi) / hop));
    const f0 = new Float32Array(frames), c = new Float32Array(hi + 2);
    let peakE = 0;
    const en = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let e = 0;
      for (let i = 0, o = f * hop; i < win; i++) e += y[o + i] * y[o + i];
      en[f] = e / win; if (en[f] > peakE) peakE = en[f];
    }
    for (let f = 0; f < frames; f++) {
      if (en[f] < peakE * 0.0008 || en[f] < 1e-7) continue;
      const o = f * hop;
      const e0 = en[f] * win;
      let e1 = 0;
      for (let i = 0; i < win; i++) e1 += y[o + lo + i] ** 2;
      let best = 0;
      for (let L = lo; L <= hi; L++) {
        let r = 0;
        for (let i = 0; i < win; i++) r += y[o + i] * y[o + i + L];
        c[L] = r / Math.sqrt(e0 * e1 + 1e-12);
        e1 += y[o + L + win] ** 2 - y[o + L] ** 2;
        if (c[L] > best) best = c[L];
      }
      if (best < 0.62) continue;
      // أول قمة قريبة من الأعلى: يمنع أخطاء الأوكتاف
      for (let L = lo + 1; L < hi; L++) {
        if (c[L] > best * 0.9 && c[L] >= c[L - 1] && c[L] >= c[L + 1]) {
          const d = c[L - 1] - 2 * c[L] + c[L + 1];
          f0[f] = sr / (L + (d ? 0.5 * (c[L - 1] - c[L + 1]) / d : 0));
          break;
        }
      }
    }
    // مرشح وسيط لإزالة القفزات
    const out = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      const w = [];
      for (let k = -2; k <= 2; k++) w.push(f0[f + k] || 0);
      w.sort((a, b) => a - b);
      out[f] = w[2];
    }
    const at = t => out[clamp(Math.round((t / D - win / 2) / hop), 0, frames - 1)] || 0;
    const v = Array.from(out).filter(Boolean).sort((a, b) => a - b);
    return { at, median: v.length > 8 ? v[v.length >> 1] : 0 };
  }

  /* ---------- PSOLA ---------- */
  function psola(x, p) {
    const N = x.length, track = trackPitch(x), UV = Math.round(SR * 0.006);
    const marks = [], periods = [], voiced = [];
    let t = 0, prevV = false;
    while (t < N) {
      const f = track.at(t);
      if (f) {
        const P = SR / f;
        if (prevV) {
          // تحديد موضع الدورة التالية بأعلى تشابه مع السابقة
          const m0 = marks[marks.length - 1], half = Math.round(P / 2), r = Math.round(P * 0.15);
          let best = -Infinity, bt = Math.round(m0 + P);
          for (let c = Math.round(m0 + P) - r; c <= m0 + P + r; c += 2) {
            let s = 0, e = 1e-9;
            for (let i = -half; i < half; i += 3) { const a = x[m0 + i] || 0, b = x[c + i] || 0; s += a * b; e += b * b; }
            s /= Math.sqrt(e);
            if (s > best) { best = s; bt = c; }
          }
          t = bt;
        } else {
          let best = 0, bt = t;
          for (let i = t; i < Math.min(N, t + P); i++) if (Math.abs(x[i]) > best) { best = Math.abs(x[i]); bt = i; }
          t = bt;
        }
        marks.push(t); periods.push(P); voiced.push(1);
        t += 1; prevV = true;
        // إن انتهى الجزء المجهور ننتقل خطوة كاملة
        if (!track.at(marks[marks.length - 1] + P)) { t = Math.round(marks[marks.length - 1] + P); prevV = false; }
      } else {
        marks.push(t); periods.push(UV); voiced.push(0);
        t += Math.round(UV * (0.8 + Math.random() * 0.4)); prevV = false;
      }
    }
    const M = Math.ceil(N / p.speed), y = new Float32Array(M + 4), w = new Float32Array(M + 4);
    const ratio = 2 ** (p.pitch / 12), fr = 2 ** (p.formant / 12);
    let ts = 0, k = 0;
    while (ts < M && marks.length) {
      const ta = ts * p.speed;
      while (k < marks.length - 1 && Math.abs(marks[k + 1] - ta) <= Math.abs(marks[k] - ta)) k++;
      const P = periods[k], H = P / fr, m = marks[k], a = Math.ceil(ts - H), b = Math.floor(ts + H);
      for (let i = Math.max(0, a); i <= b && i < M; i++) {
        const u = i - ts, g = 0.5 + 0.5 * Math.cos(Math.PI * u / H), q = m + u * fr, qi = Math.floor(q);
        if (qi < 0 || qi + 1 >= N) continue;
        y[i] += g * (x[qi] + (x[qi + 1] - x[qi]) * (q - qi));
        w[i] += g;
      }
      let hop = P;
      if (voiced[k]) {
        let r = ratio;
        if (p.tremor) r *= 2 ** (p.tremor * (Math.sin(ts / SR * 2 * Math.PI * 5.3) + 0.5 * (Math.random() - 0.5)) / 12);
        hop = p.mono ? SR / p.mono : P / r;
      }
      ts += Math.max(16, hop);
    }
    for (let i = 0; i < M; i++) y[i] /= Math.max(w[i], 0.75);
    return y.subarray(0, M);
  }

  /* ---------- الهمس: طيف الكلام نفسه بطور عشوائي ---------- */
  function fft(re, im, inv) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) { let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = 2 * Math.PI / len * (inv ? 1 : -1), h = len >> 1;
      for (let k = 0; k < h; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k);
        for (let i = k; i < n; i += len) {
          const r = re[i + h] * c - im[i + h] * s, m = re[i + h] * s + im[i + h] * c;
          re[i + h] = re[i] - r; im[i + h] = im[i] - m; re[i] += r; im[i] += m;
        }
      }
    }
  }
  function whisper(x) {
    const n = 512, hop = 128, y = new Float32Array(x.length + n), re = new Float32Array(n), im = new Float32Array(n);
    const w = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    for (let o = 0; o < x.length; o += hop) {
      for (let i = 0; i < n; i++) { re[i] = (x[o + i] || 0) * w[i]; im[i] = 0; }
      fft(re, im);
      re[0] = im[0] = re[n / 2] = im[n / 2] = 0;
      for (let k = 1; k < n / 2; k++) {
        const tilt = Math.min(1, k / 14), m = Math.hypot(re[k], im[k]) * tilt, a = Math.random() * 2 * Math.PI;
        re[k] = re[n - k] = m * Math.cos(a); im[k] = m * Math.sin(a); im[n - k] = -im[k];
      }
      fft(re, im, true);
      for (let i = 0; i < n; i++) y[o + i] += re[i] / n * w[i] * 1.1;
    }
    return y.subarray(0, x.length);
  }

  /* ---------- مؤثرات ---------- */
  function biquad(x, type, f, gain, Q) {
    const A = 10 ** ((gain || 0) / 40), w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * (Q || 0.707)), sq = 2 * Math.sqrt(A) * al;
    let b0, b1, b2, a0, a1, a2;
    if (type === 'low') { b0 = A * ((A + 1) - (A - 1) * c + sq); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - sq); a0 = (A + 1) + (A - 1) * c + sq; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - sq; }
    else if (type === 'high') { b0 = A * ((A + 1) + (A - 1) * c + sq); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sq); a0 = (A + 1) - (A - 1) * c + sq; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sq; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; x[i] = v;
    }
    return x;
  }
  function reverb(x, amt) {
    const tail = Math.round(SR * (0.5 + amt * 1.6)), y = new Float32Array(x.length + tail), wet = new Float32Array(y.length);
    y.set(x);
    const fb = 0.72 + amt * 0.17;
    for (const d of [1557, 1617, 1491, 1422, 1277, 1356]) {
      const buf = new Float32Array(d); let j = 0, lp = 0;
      for (let i = 0; i < y.length; i++) { const o = buf[j]; lp = o * 0.7 + lp * 0.3; buf[j] = y[i] + lp * fb; if (++j === d) j = 0; wet[i] += o / 6; }
    }
    for (const d of [225, 556]) {
      const buf = new Float32Array(d); let j = 0;
      for (let i = 0; i < y.length; i++) { const o = buf[j], v = wet[i]; wet[i] = o - 0.5 * v; buf[j] = v + 0.5 * o; if (++j === d) j = 0; }
    }
    for (let i = 0; i < y.length; i++) {
      const fade = Math.min(1, (y.length - i) / (SR * 0.2));
      y[i] = (y[i] * (1 - amt * 0.35) + wet[i] * amt * 0.9) * fade;
    }
    return y;
  }
  function compress(x) {
    let env = 0;
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]);
      env += (a - env) * (a > env ? 0.02 : 0.0004);
      if (env > 0.08) x[i] *= (env / 0.08) ** -0.45;
    }
    return x;
  }
  function trim(x) {
    const b = 441, n = Math.floor(x.length / b), e = new Float32Array(n); let mx = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < b; j++) s += x[i * b + j] ** 2; e[i] = Math.sqrt(s / b); if (e[i] > mx) mx = e[i]; }
    const th = Math.max(mx * 0.025, 0.0015); let a = 0, z = n - 1;
    while (a < n && e[a] < th) a++;
    while (z > a && e[z] < th) z--;
    if (a >= n) return x;
    return x.slice(Math.max(0, (a - 15) * b), Math.min(x.length, (z + 25) * b));
  }
  function level(x) {
    // مستوى موحد مبني على الأجزاء المنطوقة فقط ثم حد للذروة
    let mx = 0; for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i]));
    if (mx < 1e-4) return x;
    let s = 0, n = 0; const b = 1024;
    for (let o = 0; o + b <= x.length; o += b) { let e = 0; for (let i = 0; i < b; i++) e += x[o + i] ** 2; e /= b; if (e > (mx * 0.05) ** 2) { s += e; n++; } }
    const g = Math.min(n ? 0.12 / Math.sqrt(s / n) : 1, 20);
    for (let i = 0; i < x.length; i++) { const v = x[i] * g, a = Math.abs(v); x[i] = a < 0.7 ? v : Math.sign(v) * (0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }
    return x;
  }

  /* ---------- إصلاح القمم المقصوصة ----------
     عندما يعلو الصوت على حد الميكروفون تُقطع قمم الموجة فيُسمع تشويش. نعيد رسم كل قمة بمنحنى
     يتابع ميل الموجة قبل القطع وبعده. القمة السليمة القريبة من الحد يعيد المنحنى رسمها كما هي تقريبًا. */
  function declip(x) {
    const T = 0.95, N = x.length; let bad = 0, runs = 0;
    for (let i = 4; i < N - 4; i++) {
      if (Math.abs(x[i]) < T) continue;
      const s = Math.sign(x[i]); let b = i, gap = 0;
      for (let j = i + 1; j < N - 4 && gap < 3; j++) { if (x[j] * s >= T) { b = j; gap = 0; } else gap++; }
      const a = i, L = b - a + 2, p = x[a - 1] * s, q = x[b + 1] * s;
      i = b;
      if (L < 4 || L > 260) continue;
      // 0.7: أفضل قوة بالقياس، تصلح القص الشديد ولا تبالغ في الخفيف
      const m0 = 0.7 * clamp((p - x[a - 3] * s) / 2, 0, 0.25) * L, m1 = 0.7 * clamp((q - x[b + 3] * s) / 2, 0, 0.25) * L;
      const lim = 1.9; let top = 0;
      const h = t => (2 * t ** 3 - 3 * t * t + 1) * p + (t ** 3 - 2 * t * t + t) * m0 + (3 * t * t - 2 * t ** 3) * q + (t * t - t ** 3) * m1;
      for (let j = a; j <= b; j++) top = Math.max(top, h((j - a + 1) / L));
      if (top < 1.02) continue;
      const base = Math.max(p, q), k = top > lim ? (lim - base) / (top - base) : 1;
      for (let j = a; j <= b; j++) { const v = h((j - a + 1) / L); x[j] = s * Math.max(v > base ? base + (v - base) * k : v, Math.min(x[j] * s, 1)); }
      runs++; if (top > 1.1) bad += L;
    }
    return { bad, runs };
  }
  // خفض هادئ للصوت كله حتى لا تتجاوز ذروته الحد عند الحفظ
  function fit(x) {
    let mx = 0; for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i]));
    if (mx <= 0.97) return x;
    const g = Math.max(0.5, 0.97 / mx);
    for (let i = 0; i < x.length; i++) { const v = x[i] * g, a = Math.abs(v); x[i] = a < 0.97 ? v : Math.sign(v) * 0.97; }
    return x;
  }

  function render(x, p, o) {
    p = Object.assign({ pitch: 0, formant: 0, speed: 1, bass: 0, treble: 0, reverb: 0 }, p); o = o || {};
    x = x.slice(); declip(x);
    if (o.trim) x = trim(x);
    if (o.trim || p.fx) biquad(x, 'hp', 60);
    if (Math.abs(p.pitch) > 0.05 || Math.abs(p.formant) > 0.05 || Math.abs(p.speed - 1) > 0.01 || p.mono || p.tremor) x = psola(x, p);
    if (p.whisper) x = whisper(x);
    if (p.breath) { const w = biquad(whisper(x), 'hp', 900); for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 - p.breath * 0.4) + w[i] * p.breath; }
    if (p.fx === 'radio' || p.fx === 'phone') {
      const [a, b] = p.fx === 'radio' ? [280, 3600] : [420, 2900];
      for (let i = 0; i < 2; i++) { biquad(x, 'hp', a); biquad(x, 'lp', b); }
      const g = p.fx === 'radio' ? 5 : 3;
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * g) / g * 1.6 + (p.fx === 'radio' ? (Math.random() - 0.5) * 0.004 : 0);
    }
    if (p.mono) { const d = 176, y = x.slice(); for (let i = d; i < x.length; i++) x[i] = 0.7 * y[i] + 0.45 * y[i - d]; }
    if (p.fx === 'far') biquad(x, 'lp', 2200);
    if (p.bass) biquad(x, 'low', 180, p.bass);
    if (p.treble) biquad(x, 'high', 3800, p.treble);
    if (p.warm) compress(x);
    if (p.reverb > 0.01) x = reverb(x, Math.min(1, p.reverb));
    if (o.level) level(x); else fit(x);
    return x;
  }

  /* ---------- الفواصل ---------- */
  function separator(type, gap) {
    const g = Math.round(gap * SR);
    const tones = { bell: [2.2, [[880, 1], [1760, .5], [2637, .3], [3951, .12]], 2.4], tone: [0.7, [[523.25, 1], [784, .5]], 5], gong: [3.2, [[110, 1], [164, .7], [233, .5], [311, .3], [466, .2]], 1.4], knock: [0.5, [[190, 1], [410, .5]], 38] };
    const t = tones[type];
    if (!t) return new Float32Array(g);
    const n = Math.round(t[0] * SR), y = new Float32Array(g + n), at = g >> 1;
    const hit = (o, v) => { for (let i = 0; i < n && at + o + i < y.length; i++) { const s = i / SR; let a = 0; for (const [f, m] of t[1]) a += m * Math.sin(2 * Math.PI * f * s) * Math.exp(-s * t[2] * (1 + f / 1500)); y[at + o + i] += a * v * Math.min(1, i / 120) * Math.min(1, (n - i) / 2000); } };
    hit(0, 0.16);
    if (type === 'knock') hit(Math.round(SR * 0.2), 0.16);
    return y;
  }

  /* ---------- الترميز ---------- */
  function toInt16(x) { const o = new Int16Array(x.length); for (let i = 0; i < x.length; i++) o[i] = clamp(x[i], -1, 1) * 32767; return o; }
  function wavHeader(n) {
    const d = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, SR, true); d.setUint32(28, SR * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * 2, true);
    return d.buffer;
  }
  function encoder(format, kbps) {
    const parts = []; let n = 0;
    const enc = format === 'mp3' ? new root.lamejs.Mp3Encoder(1, SR, kbps || 128) : null;
    return {
      add(x) {
        const s = toInt16(x); n += s.length;
        if (!enc) { parts.push(s); return; }
        for (let i = 0; i < s.length; i += 1152 * 40) { const b = enc.encodeBuffer(s.subarray(i, i + 1152 * 40)); if (b.length) parts.push(new Uint8Array(b)); }
      },
      finish() {
        if (enc) { const b = enc.flush(); if (b.length) parts.push(new Uint8Array(b)); }
        else parts.unshift(wavHeader(n));
        return { blob: new Blob(parts, { type: enc ? 'audio/mpeg' : 'audio/wav' }), dur: n / SR };
      }
    };
  }

  function analyze(x) {
    const loud = declip(x).bad / x.length;
    const K = 160, peaks = new Array(K).fill(0), b = x.length / K; let mx = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]), k = Math.min(K - 1, Math.floor(i / b)); if (a > peaks[k]) peaks[k] = a; if (a > mx) mx = a; }
    return { peaks: peaks.map(v => +(v / (mx || 1)).toFixed(3)), peak: mx, loud, f0: trackPitch(x).median, dur: x.length / SR };
  }

  let enc = null, carry = null;
  // جزء من ملف طويل: ما يزيد من الصدى عن طول الجزء يُمزج مع بداية الجزء التالي
  function addPart(y, n) {
    if (carry) { if (carry.length > y.length) { const z = new Float32Array(carry.length); z.set(y); y = z; } for (let i = 0; i < carry.length; i++) y[i] += carry[i]; }
    carry = y.length > n ? y.slice(n) : null; enc.add(y.subarray(0, n)); return n / SR;
  }
  const ops = {
    analyze: m => analyze(m.pcm),
    preview: m => { const e = encoder('wav'); e.add(render(m.pcm, m.voice, m.opts)); return e.finish(); },
    begin: m => { enc = encoder(m.format, m.kbps); carry = null; return true; },
    voice: m => { const y = render(m.pcm, m.voice, m.opts); enc.add(y); return y.length / SR; },
    part: m => { const n = m.pcm.length; if (m.raw) return addPart(m.pcm, n); const y = render(m.pcm, m.voice, m.opts); return addPart(y, Math.min(y.length, Math.ceil(n / (m.voice.speed || 1)))); },
    raw: m => { enc.add(m.pcm); return m.pcm.length / SR; },
    sep: m => { const y = separator(m.type, m.gap); enc.add(y); return y.length / SR; },
    finish: () => { if (carry) { enc.add(carry); carry = null; } const r = enc.finish(); enc = null; return r; }
  };
  root.MishkatEngine = { SR, ops, render, separator, trackPitch, analyze, declip };
})(typeof self !== 'undefined' ? self : globalThis);
