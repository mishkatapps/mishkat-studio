/* ستوديو مشكاة: منطق الواجهة. كل النصوص والتسجيلات تبقى على جهاز المستخدم. */
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const CFG = window.MISHKAT_CONFIG || {}, VOICES = window.MISHKAT_VOICES, voiceOf = id => VOICES.find(v => v.id === id) || VOICES[0];
const inClaude = !!(window.claude && window.claude.use), view = $('#view'), dlg = $('#dlg'), player = $('#player');
const ADJ = { pitch: 0, formant: 0, speed: 1, bass: 0, treble: 0, reverb: 0 };
const SEPS = [['none', 'بلا فاصل'], ['silence', 'صمت'], ['bell', 'جرس'], ['tone', 'نغمة قصيرة'], ['gong', 'رنين عميق'], ['knock', 'طرقتان'], ['custom', 'ملف صوتي من عندي']];

const S = { user: null, set: { size: 28, font: 'amiri', loudTip: true, favs: [], noise: true, countdown: false, mic: '', clientId: '', gap: null, sep: 'silence' }, tools: false, filesOpen: false, rvOpen: false, saved: null, recOk: null, loud: null, re: null, dirOpen: false, openFiles: null, lib: false, libOpen: true, libPcm: null, p: null, i: 0, tab: 'record', rec: null, playing: null, busy: false, dir: null, dl: null };

/* ---------- أدوات عامة ---------- */
let toastT;
function toast(t, ms = 3800) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms); }
const mmss = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const nf = n => n.toLocaleString('en-US');
const many = (n, one, two, few, lots) => n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${nf(n)} ${few}` : `${nf(n)} ${lots}`;
const parasN = n => many(n, 'فقرة واحدة', 'فقرتان', 'فقرات', 'فقرة');

function dialog(html, onAct) {
  return new Promise(res => {
    if (dlg.open) dlg.close();
    dlg.innerHTML = `<form method="dialog">${html}</form>`;
    dlg.onclick = async e => { const b = e.target.closest('[data-v]'); if (!b) return; e.preventDefault(); const v = b.dataset.v; if (onAct && await onAct(v, dlg) === false) return; dlg.returnValue = v; dlg.close(v); };
    dlg.onsubmit = e => e.preventDefault();
    dlg.returnValue = '';
    dlg.onclose = () => { const v = dlg.returnValue; dlg.onclose = null; res(v || null); };
    dlg.showModal();
  });
}
const ask = (title, body, yes, danger) => dialog(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row"><button type="button" class="${danger ? 'bad' : 'main'}" data-v="yes">${esc(yes)}</button><button type="button" data-v="">إلغاء</button></div>`).then(v => v === 'yes');

/* ---------- إحصاءات النص وتقسيمه ---------- */
function stats(t) {
  const words = (t.match(/\S+/g) || []).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const chars = [...t.replace(/\r?\n/g, '')].length;
  const letters = (t.match(/\p{L}/gu) || []).length;
  return { words, chars, letters, secs: words / 2.1 };
}
function split(t, mode) {
  t = t.replace(/\r\n?/g, '\n').replace(/\u2029/g, '\n\n').replace(/^\uFEFF/, '');
  if (mode === 'auto') mode = /\n[ \t]*\n/.test(t.trim()) ? 'blank' : 'line';
  return t.split(mode === 'blank' ? /\n[ \t]*\n+/ : /\n+/).map(s => s.trim()).filter(Boolean);
}
async function readText(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1256').decode(b); }   // ملفات ويندوز العربية القديمة
}

/* ---------- المحرك ---------- */
const Engine = (() => {
  let w = null, mode = null, n = 0; const wait = new Map();
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('تعذر تحميل ' + src)); document.head.append(s); });
  function spawn() {
    return new Promise(ok => {
      let k; const fail = () => { try { k?.terminate(); } catch { } ok(null); };
      const t = setTimeout(fail, 8000);
      try {
        k = new Worker('worker.js');
        k.onerror = () => { clearTimeout(t); fail(); };
        k.onmessage = () => { clearTimeout(t); k.onerror = null; ok(k); };
        k.postMessage({ id: 0, op: 'analyze', pcm: new Float32Array(2000) });
      } catch { clearTimeout(t); ok(null); }
    });
  }
  async function boot() {
    w = await spawn();
    if (w) { w.onmessage = e => { const q = wait.get(e.data.id); wait.delete(e.data.id); if (q) e.data.err ? q[1](new Error(e.data.err)) : q[0](e.data.ok); }; return; }
    if (!window.MishkatEngine) { await load('vendor/lame.js'); await load('engine.js'); }   // عند فتح الملف مباشرة من القرص
  }
  return {
    async call(op, m = {}) {
      await (mode ||= boot());
      if (!w) { await new Promise(r => setTimeout(r, 20)); return window.MishkatEngine.ops[op](m); }
      return new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); w.postMessage({ ...m, op, id }, m.pcm ? [m.pcm.buffer] : []); });
    },
    kill() { if (w) { w.terminate(); w = null; mode = null; } for (const q of wait.values()) q[1](new Error('cancel')); wait.clear(); }
  };
})();
async function decode(blob) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext, c = new C(1, 1, 44100);
  const ab = await blob.arrayBuffer();
  const b = await new Promise((ok, no) => { const p = c.decodeAudioData(ab, ok, no); p?.catch?.(no); });
  const x = new Float32Array(b.length);
  for (let k = 0; k < b.numberOfChannels; k++) { const d = b.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] += d[i] / b.numberOfChannels; }
  return x;
}

/* ---------- الأصوات ---------- */
const takeOf = q => q.takes.find(t => t.id === q.active) || null;
function baseF0(p) { const a = p.paras.map(takeOf).filter(t => t && t.f0).map(t => t.f0).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; }
function resolve(id, adj, base) {
  const p = { pitch: 0, formant: 0, speed: 1, bass: 0, treble: 0, reverb: 0, ...voiceOf(id).p };
  if (p.target) { const s = 12 * Math.log2(Math.min(2.6, Math.max(0.45, p.target / (base || 150)))); p.pitch += s; p.formant += s * 0.3; delete p.target; }
  if (adj) { p.pitch += adj.pitch; p.formant += adj.formant; p.speed *= adj.speed; p.bass += adj.bass; p.treble += adj.treble; p.reverb = Math.min(1, p.reverb + adj.reverb); }
  return p;
}
const paraVoice = q => q.voice ? resolve(q.voice, null, baseF0(S.p)) : resolve(S.p.voice.id, S.p.voice.adj, baseF0(S.p));
const sign = v => (v > 0 ? '+' : '') + v;
function adjText(a) {
  const o = [];
  if (a.pitch) o.push('طبقة' + sign(a.pitch)); if (a.formant) o.push('ضخامة' + sign(-a.formant));
  if (a.speed !== 1) o.push('سرعة' + Math.round(a.speed * 100)); if (a.bass) o.push('غلظة' + sign(a.bass));
  if (a.treble) o.push('حدة' + sign(a.treble)); if (a.reverb) o.push('صدى' + Math.round(a.reverb * 100));
  return o.join('-');
}
const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u202a-\u202e]+/g, ' ').trim().replace(/\s+/g, '-');
const nameHtml = n => esc(n).replace(/_(\d{4}-[\d_-]+\.\w+)$/, '_<bdi dir="ltr">$1</bdi>');
const nameParts = (p, part, vn, adj, when, ext) => { const z = n => String(n).padStart(2, '0'); return [clean(p.name).slice(0, 80), part, vn, adj, `${when.getFullYear()}-${z(when.getMonth() + 1)}-${z(when.getDate())}_${z(when.getHours())}-${z(when.getMinutes())}-${z(when.getSeconds())}`].filter(Boolean).join('_') + '.' + ext; };
function outName(list, part, when = new Date()) {
  const p = S.p, ids = [...new Set(list.map(q => q.voice || p.voice.id))];
  const usesMain = list.some(q => !q.voice), v = ids.filter(id => id !== 'orig').map(id => clean(voiceOf(id).name));   // الصوت الأصلي لا يُكتب في الاسم
  const vn = v.length > 3 ? 'أصوات-متعددة' : v.join('+');
  return nameParts(p, part, vn, usesMain && adjText(p.voice.adj), when, p.opts.format);
}

// طول الصمت إعداد واحد للتطبيق كله، يُتذكر بين الملفات والجلسات
const gapOf = p => S.set.gap ?? p.sep.gap;

/* ---------- المشاريع ---------- */
const owner = () => S.user ? 'g:' + S.user.sub : 'guest';
let saveChain = Promise.resolve();
function save(p = S.p) {
  p.updated = Date.now();
  const copy = structuredClone(p);
  saveChain = saveChain.then(() => Store.put('projects', copy.id, copy)).catch(() => toast('تعذر الحفظ: مساحة التخزين في المتصفح ممتلئة. احفظ ملفاتك ثم احذف مشروعًا قديمًا.', 8000));
  return saveChain;
}
function newProject(name, texts) {
  return { id: uid(), owner: owner(), name, created: Date.now(), updated: Date.now(), paras: texts.map(t => ({ id: uid(), text: t, takes: [], active: null, voice: null })), voice: { id: 'orig', adj: { ...ADJ } }, sep: { type: S.set.sep, gap: 1.5, blob: null, name: '' }, opts: { format: 'mp3', trim: true, level: true, split: false }, outputs: [], at: 0 };
}
async function dropBlobs(keys) { for (const k of keys) if (k) await Store.del('blobs', k); }

function importDialog(name, text, file) {
  const body = `<h2>إضافة نص للتسجيل</h2>
  <label class="f">اسم الملف<input type="text" id="impName" value="${esc(name)}" placeholder="مثال: الحلقة الأولى"></label>
  <label class="f">النص<textarea id="impText" rows="8" placeholder="الصق النص هنا، واترك سطرًا فارغًا بين كل فقرتين">${esc(text)}</textarea></label>
  <label class="f">تقسيم الفقرات<select id="impMode"><option value="auto">تلقائي</option><option value="blank">عند كل سطر فارغ</option><option value="line">كل سطر فقرة</option></select></label>
  <p class="dim" id="impInfo"></p><div class="row"><button type="button" class="main" data-v="ok">ابدأ التسجيل</button><button type="button" data-v="">إلغاء</button></div>`;
  let made = null;
  const done = dialog(body, async v => {
    if (v !== 'ok') return;
    const t = split($('#impText').value, $('#impMode').value);
    if (!t.length) { $('#impInfo').textContent = 'لا يوجد نص بعد. الصق النص أو اختر ملفًا.'; return false; }
    made = newProject($('#impName').value.trim() || 'نص بلا اسم', t); if (file) made.file = file;
  });
  const info = () => { const t = split($('#impText').value, $('#impMode').value), s = stats(t.join(' ')); $('#impInfo').textContent = t.length ? `${parasN(t.length)}، ${many(s.words, 'كلمة واحدة', 'كلمتان', 'كلمات', 'كلمة')}، مدة القراءة نحو ${mmss(s.secs)}` : 'لا يوجد نص بعد'; };
  dlg.oninput = info; info();
  return done.then(async () => { dlg.oninput = null; if (made) { await save(made); navigator.storage?.persist?.().catch(() => { }); openProject(made); } });
}
async function loadFile(f) {
  if (!f) return;
  if (/\.(docx?|pdf|rtf|odt)$/i.test(f.name)) return toast('هذا ليس ملفًا نصيًا. احفظه بصيغة ‎.txt أو انسخ النص والصقه.', 6000);
  if (f.size > 5e6) return toast('الملف أكبر من 5 ميغابايت. قسّمه إلى ملفات أصغر.');
  importDialog(f.name.replace(/\.[^.]+$/, ''), await readText(f), f.name);
}
function openProject(p) { stopPlay(); S.p = p; S.lib = false; S.saved = null; S.rvOpen = false; S.i = Math.min(p.at || 0, p.paras.length - 1); S.tab = 'record'; render(); }

/* ---------- العرض ---------- */
// خطوط النص المقروء. الأرقام واللاتيني من Readex في الخطوط التي لا تحتويها
const FONTS = [['amiri', 'أميري', 'Amiri,"Traditional Arabic",serif'], ['naskh', 'نسخ', 'Naskh,Readex,serif'], ['shahrazad', 'شهرزاد', 'Shahrazad,Readex,serif'], ['cairo', 'القاهرة', 'Cairo,Readex,sans-serif'], ['messiri', 'المسيري', 'Messiri,Readex,sans-serif'], ['readex', 'ريدكس', 'Readex,sans-serif']];
const fontOf = id => (FONTS.find(f => f[0] === id) || FONTS[0])[2].replace(/"/g, "'");
const fontOpts = (pre = '') => FONTS.map(([k, n]) => `<option value="${k}" ${k === S.set.font ? 'selected' : ''}>${pre}${n}</option>`).join('');
const LAMP = `<div class="lampbox" aria-hidden="true"><svg viewBox="0 0 118 176"><path d="M59 0v44M59 44 34 84M59 44l25 40" stroke="var(--dim)" stroke-width="2" fill="none"/><circle cx="59" cy="44" r="4" fill="var(--dim)"/><path d="M34 82h50l-9 22c14 7 20 20 16 34-4 13-17 20-32 20s-28-7-32-20c-4-14 2-27 16-34z" fill="var(--lamp)"/><path d="M59 82h25l-9 22c14 7 20 20 16 34-4 13-17 20-32 20z" fill="#dca51c" opacity=".55"/><path d="M34 82h50l-3 8H37z" fill="var(--main)"/><path d="M29 124h60" stroke="var(--main)" stroke-width="7"/><path d="M59 110c7 8 9 13 9 18a9 9 0 0 1-18 0c0-5 2-10 9-18z" fill="#fff8dc"/><path d="M46 158h26l4 9H42z" fill="var(--main)"/></svg></div>`;
const I = { mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>', stop: '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2.500" fill="currentColor"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4.200"/><path d="M3.800 21c.8-4.500 4-6.500 8.200-6.500s7.400 2 8.200 6.500"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13a1 1 0 0 0 1.500.850l10.500-6.500a1 1 0 0 0 0-1.700L9.500 4.650A1 1 0 0 0 8 5.500z" fill="currentColor"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#0b7a53"/><path d="m7 12.500 3.500 3.500L17 9" fill="none" stroke="#fff" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/></svg>' };
// قائمة تبدأ مدمجة وتُفرد بالضغط على عنوانها. حالتها محفوظة في S[key]
const fold = (key, title, info, body) => `<h2><button class="fold" data-act="fold" data-k="${key}" aria-expanded="${!!S[key]}">${title}<span class="num">${info}</span>${I.chev}</button></h2><div ${S[key] ? '' : 'hidden'}>${body}</div>`;
const countFiles = n => n === 1 ? 'ملف واحد' : n === 2 ? 'ملفان' : n <= 10 ? `${n} ملفات` : `${n} ملفًا`;
const clock = t => new Date(t).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });

function render() {
  document.body.classList.toggle('reading', !!S.p && S.tab === 'record');
  document.body.classList.toggle('live', !!S.rec);
  $('#tabs').hidden = false; const out = !S.p || S.p.kind === 'lib';   // خارج أي نص: الرئيسية والأصوات فقط
  $$('#tabs button').forEach(b => { const t = b.dataset.tab, on = t === (out ? (S.p || S.lib ? 'voice' : 'home') : S.tab === 'revoice' ? 'voice' : S.tab); b.hidden = out ? t === 'record' || t === 'export' : t === 'home'; b.toggleAttribute('aria-current', on); if (on) b.setAttribute('aria-current', 'page'); });
  const a = $('#account');
  const who = S.user ? `حسابك: ${S.user.name || S.user.email}` : 'الدخول بحساب Google';
  a.innerHTML = /^https:/.test(S.user?.picture || '') ? `<img src="${esc(S.user.picture)}" alt="" referrerpolicy="no-referrer">` : I.user;
  a.title = who; a.setAttribute('aria-label', who); a.classList.toggle('in', !!S.user);
  if (CFG.requireLogin && !S.user) { $('#tabs').hidden = true; view.innerHTML = `<section class="arch drop" style="max-width:520px;margin:auto;padding-bottom:40px">${LAMP}<h2>سجّل الدخول للبدء</h2><p class="dim">يحتاج هذا الاستوديو إلى حساب Google.</p><button class="main" data-act="login">الدخول بحساب Google</button></section>`; return; }
  if (!S.p) return S.lib ? renderLib() : renderHome();
  ({ record: renderRecord, voice: renderVoice, export: renderExport, revoice: renderRevoice })[S.tab]();
}

async function renderHome() {
  const ps = (await Store.all('projects').catch(() => [])).filter(p => p.owner === owner()).sort((a, b) => b.updated - a.updated);
  for (const p of ps) if (p.kind === 'lib' && !p.outputs.length) ps.splice(ps.indexOf(p), 1);
  const folder = await dirCard(ps); if (S.p || S.lib) return;
  view.innerHTML = `<div class="start"><div><h1>اقرأ النص وسجّله فقرة فقرة</h1><p class="lead">حمّل ملفًا نصيًا، وسجّل كل فقرة على حدة، وأعد ما لا يعجبك، ثم اختر الصوت واجمع الكل في ملف واحد. تسجيلاتك تبقى على جهازك.</p></div>
  <section class="arch drop" id="drop">${LAMP}<h2>ابدأ بملف نصي</h2><p class="dim">${matchMedia('(pointer:coarse)').matches ? 'اختر ملف ‎.txt من جهازك' : 'اسحب ملف ‎.txt إلى هنا أو اختره من جهازك'}</p><button class="lamp" data-act="pick">اختيار ملف</button><button class="link" data-act="paste">أو الصق النص مباشرة</button></section></div>
  ${folder}${ps.length ? `<section class="list">${fold('filesOpen', 'ملفاتي', countFiles(ps.length), ps.map(p => { const d = p.paras.filter(takeOf).length, n = p.paras.length; return `<div class="item">${p.kind === 'lib' ? `<div class="open"><b>${esc(p.name)}</b></div><span></span>` : `<button class="open" data-act="open" data-id="${p.id}"><b>${esc(p.name)}</b><span class="small dim">سُجّل ${d} من ${n}، آخر تعديل ${new Date(p.updated).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' })}</span></button><span class="bar"><i style="width:${d / n * 100}%"></i></span>`}<button class="bad" data-act="delProject" data-id="${p.id}">حذف</button>${p.outputs.length ? `<details class="files" ${S.openFiles === p.id ? 'open' : ''}><summary>الملفات الصوتية <span class="num">${p.outputs.length}</span></summary>${p.outputs.map(o => `<div class="file"><div><div class="fn">${nameHtml(o.name)}</div><div class="small dim num">${mmss(o.dur)}، ${(o.size / 1048576).toFixed(1)} م.ب</div></div><button data-act="revoice" data-id="${o.id}" data-p="${p.id}">تغيير الصوت</button><button class="bad" data-act="delOut" data-id="${o.id}" data-p="${p.id}">حذف</button></div>`).join('')}</details>` : ''}</div>`; }).join(''))}</section>` : ''}${inClaude ? '' : '<p style="margin-top:28px"><a href="privacy.html" style="color:var(--onsoft)">سياسة الخصوصية</a></p>'}`;
}

const wavePath = pk => { let d = ''; const n = pk.length; pk.forEach((v, i) => { const h = Math.max(2, v * 92); d += `M${n - 1 - i} ${50 - h / 2}h.62v${h}h-.62z`; }); return `<svg class="wave" data-act="seek" viewBox="0 0 ${n} 100" preserveAspectRatio="none" role="img" aria-label="موجة التسجيل"><path d="${d}"/><rect id="ph" x="${n}" y="0" width="1" height="100" fill="var(--rec)"/></svg>`; };

function renderRecord() {
  const p = S.p, q = p.paras[S.i], s = stats(q.text), t = takeOf(q), all = stats(p.paras.map(x => x.text).join(' ')), done = p.paras.filter(takeOf).length, r = S.rec;
  const keep = $('.paras')?.scrollTop || 0;
  view.innerHTML = `<div class="studio"><aside class="side"><h2>${esc(p.name)}</h2><div class="facts"><div>${nf(all.words)} كلمة، ${nf(all.chars)} حرف</div><div>سُجّل ${done} من ${p.paras.length}</div></div>
  <div class="paras">${p.paras.map((x, i) => `<button data-act="go" data-i="${i}" ${i === S.i ? 'aria-current="true"' : ''} aria-label="الفقرة ${i + 1}${takeOf(x) ? '، مسجلة' : ''}" ${r ? 'disabled' : ''}><span class="dot ${takeOf(x) ? 'done' : ''}">${i + 1}</span><span class="t">${esc(x.text.slice(0, 60))}</span></button>`).join('')}</div></aside>
  <section class="arch stage">${LAMP}
  <div class="meta num"><button class="gear" data-act="tools" aria-expanded="${S.tools}">إعدادات</button><span class="pn">الفقرة <b>${S.i + 1}</b> من ${p.paras.length}</span><span>الكلمات <b>${nf(s.words)}</b></span><span>الأحرف <b>${nf(s.chars)}</b> <span class="small lt">(بلا مسافات وتشكيل ${nf(s.letters)})</span></span><span><i class="lt">المدة المتوقعة</i> <b>${mmss(s.secs)}</b></span></div>
  <div class="text" style="font-size:${S.set.size}px;font-family:${fontOf(S.set.font)}">${esc(q.text)}</div>
  <div class="row tools ${S.tools ? 'open' : ''}" ${r ? 'hidden' : ''}><button data-act="size" data-d="-3" aria-label="تصغير الخط">خط أصغر</button><button data-act="size" data-d="3" aria-label="تكبير الخط">خط أكبر</button><button data-act="edit">تعديل النص</button>
  <select id="tf" style="width:auto" aria-label="نوع الخط">${fontOpts('خط ')}</select>
  <label class="row"><span class="small">صوت الفقرة</span><select id="pv" style="width:auto">${`<option value="">صوت الملف (${esc(voiceOf(p.voice.id).name)})</option>` + [...new Set(VOICES.map(v => v.group))].map(g => `<optgroup label="${g}">${VOICES.filter(v => v.group === g).map(v => `<option value="${v.id}" ${q.voice === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</optgroup>`).join('')}</select></label></div>
  <div class="dock">${dock(q, t, r)}</div></section></div>`;
  $('.paras').scrollTop = keep;
  const cur = $('.paras [aria-current]'), box = $('.paras'), cr = cur.getBoundingClientRect(), br = box.getBoundingClientRect();
  if (cr.top < br.top || cr.bottom > br.bottom) box.scrollTop += cr.top - br.top - br.height / 2;
  if (cr.left < br.left || cr.right > br.right) box.scrollLeft += cr.left - br.left - br.width / 2;
}
function dock(q, t, r) {
  if (r) return `<div class="ctl"><button data-act="cancelRec" ${r.state === 'saving' ? 'disabled' : ''}>إلغاء</button><span class="clock num" id="clock">${mmss(r.ms / 1000)}</span><button data-act="pauseRec" ${r.state !== 'on' ? 'disabled' : ''}>${r.paused ? 'متابعة' : 'إيقاف مؤقت'}</button></div>
  <button class="rec ${/on|saving/.test(r.state) ? 'on' : ''}" data-act="rec" ${r.state !== 'on' ? 'disabled' : ''}>${I.stop}<span id="recHint">${{ wait: 'جارٍ تشغيل الميكروفون', count: 'استعد', saving: 'جارٍ حفظ التسجيل' }[r.state] || (r.paused ? 'إنهاء (متوقف مؤقتًا)' : 'إنهاء التسجيل')}</span></button>`;
  const v = voiceOf(q.voice || S.p.voice.id), plain = v.id === 'orig' && (q.voice || !adjText(S.p.voice.adj));
  return `${S.recOk === q.id ? `<div class="pill" role="status">${I.ok}<b>حُفظ تسجيل الفقرة ${S.i + 1}</b></div>` : ''}${S.loud === q.id ? `<div class="tip" role="status"><p>كان صوتك عاليًا جدًا، وأصلحه التطبيق قدر الإمكان. لصوت أنقى ابتعد قليلًا عن الميكروفون.</p><div class="row"><button data-act="loudOk">حسنًا</button><button class="link" data-act="loudOff">عدم الإظهار مرة أخرى</button></div></div>` : ''}${t ? `<div class="take"><button class="main" data-act="play">${S.playing ? 'إيقاف' : 'استماع'}</button>${wavePath(t.peaks)}<span class="num small">${mmss(t.dur)}</span></div>` : ''}
  ${q.takes.length ? `<div class="takes"><span class="dim">المحاولات</span>${q.takes.map((k, i) => `<button data-act="take" data-id="${k.id}" aria-pressed="${k.id === q.active}">${i + 1}، ${mmss(k.dur)}</button>`).join('')}<button class="bad" data-act="delTake">حذف المحاولة المختارة</button></div>` : ''}
  <div class="ctl"><button data-act="prev" ${S.i ? '' : 'disabled'}>السابقة</button>${t && !plain ? `<button data-act="playV">بصوت ${esc(v.name)}</button>` : ''}<button data-act="next" ${S.i < S.p.paras.length - 1 ? '' : 'disabled'} class="${t ? 'lamp' : ''}">التالية</button></div>
  <button class="rec" data-act="rec">${I.mic}<span>${t ? 'إعادة التسجيل' : 'تسجيل'}</span></button>`;
}

// الصوت الجاري ضبطه: صوت المشروع، أو الصوت المختار لملف ناتج
const V = () => S.tab === 'revoice' ? S.re.voice : S.p.voice;
function voiceList(sel, now) {   // now: الضغط على الصوت يغيّر الملف ويحفظه مباشرة
  const all = VOICES.filter(v => !now || v.id !== 'orig'), groups = [...new Set(VOICES.map(v => v.group))], favs = all.filter(v => S.set.favs.includes(v.id));
  const card = v => { const f = S.set.favs.includes(v.id); return `<div class="vcard ${now ? 'now' : ''}"><button class="voice" data-act="${now ? 'applyVoice' : 'voice'}" data-id="${v.id}" aria-pressed="${v.id === sel}"><b>${esc(v.name)}</b><small>${esc(v.note)}</small></button>${now ? `<button class="hear" data-act="preVoice" data-id="${v.id}" aria-label="${S.playing === 're' + v.id ? 'إيقاف' : 'معاينة'}: ${esc(v.name)}">${S.playing === 're' + v.id ? I.stop : I.play}</button>` : ''}<button class="star" data-act="fav" data-id="${v.id}" aria-pressed="${f}" aria-label="${f ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}: ${esc(v.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"/></svg></button></div>`; };
  const group = (key, name, list, empty) => { const on = list.find(v => v.id === sel); return `<div class="vgroup">${fold(key, name, on && !now ? `المختار: ${esc(on.name)}` : ['', 'صوت واحد', 'صوتان'][list.length] ?? `${list.length} ${list.length > 10 ? 'صوتًا' : 'أصوات'}`, list.length ? `<div class="vgrid">${list.map(card).join('')}</div>` : `<p class="small dim">${empty}</p>`)}</div>`; };
  return `<div class="vgroups">${group('vgF', 'المفضلة', favs, 'اضغط النجمة بجانب أي صوت ليظهر هنا.')}${groups.map((g, i) => group('vg' + i, g, all.filter(v => v.group === g))).join('')}</div>`;
}
function sliders(a) {
  const sl = (k, name, min, max, step, txt) => `<label class="sl"><span>${name}</span><b class="num" id="o_${k}">${txt(a[k])}</b><input type="range" id="s_${k}" data-adj="${k}" min="${min}" max="${max}" step="${step}" value="${a[k]}"></label>`;
  return `${sl('pitch', 'الطبقة', -8, 8, 1, FMT.pitch)}${sl('formant', 'ضخامة الصوت', -6, 6, 1, FMT.formant)}${sl('speed', 'السرعة', 0.7, 1.4, 0.05, FMT.speed)}${sl('bass', 'الغلظة', -8, 8, 1, FMT.bass)}${sl('treble', 'الحدة', -8, 8, 1, FMT.treble)}${sl('reverb', 'الصدى', 0, 1, 0.05, FMT.reverb)}
  <button data-act="resetAdj">إعادة الضبط</button>`;
}
function renderVoice() {
  const p = S.p, b = baseF0(p);
  view.innerHTML = `<div class="two"><section class="sheet up"><div><h2>تغيير صوت ملف من جهازك</h2><p class="small dim">ارفع أي ملف صوتي، ثم اختر الصوت الجديد فيُحفظ مباشرة.</p></div><button class="main" data-act="upload">رفع ملف صوتي</button></section>
  <section class="sheet"><div><h2>صوت الملف: ${esc(voiceOf(p.voice.id).name)}</h2><p class="dim">يُطبّق عند التجميع على كل الفقرات، إلا فقرة اخترت لها صوتًا خاصًا من شاشة التسجيل. تسجيلك الأصلي لا يتغير.</p></div>
  ${voiceList(p.voice.id)}</section>
  <section class="sheet stick"><div class="row"><button class="lamp grow" data-act="tryVoice" id="try">${S.playing ? 'إيقاف' : 'تجربة الصوت المختار'}</button></div>
  <p class="small dim">${b ? `طبقة صوتك نحو ${Math.round(b)} هرتز، وتُضبط الشخصيات بناءً عليها.` : 'سجّل فقرة واحدة على الأقل لتجرب الأصوات على صوتك.'}</p>
  <h3>ضبط دقيق</h3>${sliders(p.voice.adj)}</section></div>`;
}
const zero = (f) => v => +v ? f(+v) : 'كما هي';
const FMT = { pitch: zero(v => v > 0 ? `أعلى ${v}` : `أخفض ${-v}`), formant: zero(v => v > 0 ? `أنحف ${v}` : `أضخم ${-v}`), speed: v => Math.round(v * 100) + '%', bass: zero(v => v > 0 ? `أكثر ${v}` : `أقل ${-v}`), treble: zero(v => v > 0 ? `أكثر ${v}` : `أقل ${-v}`), reverb: v => +v ? Math.round(v * 100) + '%' : 'بلا صدى' };

let urls = [];
const savedBox = () => S.saved ? `<div class="okbox" id="saved" role="status">${I.ok}<b>${S.saved.title}</b><span>${esc(S.saved.where)}، الساعة ${clock(S.saved.at)}</span></div>` : '';
const outRow = o => `<div class="out"><b>${nameHtml(o.name)}</b><span class="small dim num">${mmss(o.dur)}، ${(o.size / 1048576).toFixed(1)} م.ب</span>${o.saved ? `<span class="small oktxt">${esc(o.saved.where)}، ${clock(o.saved.at)}</span>` : ''}<audio controls preload="metadata" data-k="${o.blob}"></audio><div class="outacts"><button class="${o.saved ? '' : 'main'}" data-act="saveOut" data-id="${o.id}">${o.saved ? 'حفظ مرة أخرى' : 'حفظ'}</button><button class="bad" data-act="delOut" data-id="${o.id}">حذف</button>${inClaude ? '' : `<button class="lamp" data-act="share" data-id="${o.id}">مشاركة</button>`}${S.tab === 'export' ? `<button class="wide" data-act="revoice" data-id="${o.id}">تغيير الصوت</button>` : ''}</div></div>`;
async function renderExport() {
  const p = S.p, rec = p.paras.filter(takeOf), secs = rec.reduce((s, q) => s + takeOf(q).dur, 0), canDir = canPickDir();
  urls.forEach(URL.revokeObjectURL); urls = [];
  view.innerHTML = `<div class="two"><section class="sheet">${fold('rvOpen', 'الفقرات', `سُجّل ${rec.length} من ${p.paras.length}، المدة ${mmss(secs)}`, p.paras.map((q, i) => { const t = takeOf(q); return `<div class="rv"><span class="dot ${t ? 'done' : ''}">${i + 1}</span><div><div class="t">${esc(q.text.slice(0, 120))}</div><div class="small dim num">${t ? `${mmss(t.dur)}، ${esc(voiceOf(q.voice || p.voice.id).name)}` : 'لم تُسجّل بعد'}</div></div><div class="row">${t ? `<button data-act="rvPlay" data-i="${i}">${S.playing === 'rv' + i ? 'إيقاف' : 'استماع'}</button>` : ''}<button data-act="go" data-i="${i}">${t ? 'إعادة التسجيل' : 'تسجيل'}</button></div></div>`; }).join(''))}</section>
  <section class="sheet stick"><h2>التجميع</h2>
  <label class="f">الناتج<select id="xSplit"><option value="">ملف واحد لكل الفقرات</option><option value="1" ${p.opts.split ? 'selected' : ''}>ملف مستقل لكل فقرة</option></select></label>
  <div id="sepBox" ${p.opts.split ? 'hidden' : ''}><div style="font-size:15px;margin-bottom:6px">الفاصل بين الفقرات</div><div class="seps">${SEPS.map(([k, n]) => `<button data-act="sep" data-k="${k}" aria-pressed="${p.sep.type === k}">${n}</button>`).join('')}</div>
  ${p.sep.type === 'custom' ? `<p class="small dim">${esc(p.sep.name)}</p>` : ''}${p.sep.type === 'none' ? '' : `<label class="sl" style="margin-top:12px"><span>${p.sep.type === 'silence' ? 'طول الصمت بين الفقرات' : 'طول الصمت حول الفاصل'}</span><b class="num" id="gapO">${gapOf(p)} ث</b></label><div class="gap"><button data-act="gapStep" data-d="-0.5" aria-label="صمت أقصر">−</button><input type="range" id="gap" aria-label="طول الصمت بالثواني" min="0.5" max="15" step="0.5" value="${gapOf(p)}"><button data-act="gapStep" data-d="0.5" aria-label="صمت أطول">+</button></div><button class="link" data-act="trySep">استماع للفاصل</button>`}</div>
  <div><label class="c"><input type="checkbox" id="xTrim" ${p.opts.trim ? 'checked' : ''}>قص الصمت من بداية كل فقرة ونهايتها</label><label class="c"><input type="checkbox" id="xLevel" ${p.opts.level ? 'checked' : ''}>توحيد مستوى الصوت بين الفقرات</label></div>
  <label class="f">الصيغة<select id="xFormat"><option value="mp3">MP3، حجم صغير ومناسب للمشاركة</option><option value="wav" ${p.opts.format === 'wav' ? 'selected' : ''}>WAV، أعلى جودة للمونتاج</option></select></label>
  <div class="f"><span style="font-size:15px">اسم الملف</span><div class="fname">${nameHtml(outName(rec.length ? rec : p.paras, p.opts.split ? 'فقرة-01' : ''))}</div></div>
  ${canDir ? `<div class="row"><span class="grow small">${S.dir ? `المجلد المفضل: <b>${esc(S.dir.name)}</b>` : 'لم تختر مجلدك المفضل بعد'}</span><button data-act="dir">${S.dir ? 'تغيير المجلد' : 'اختيار مجلد الحفظ'}</button></div>` : inClaude ? '' : '<p class="small dim">هذا المتصفح لا يسمح للمواقع باختيار مجلد، فيُحفظ الملف في مجلد التنزيلات. اختيار المجلد متاح في Chrome وEdge على الحاسب.</p>'}
  <button class="main" data-act="build" ${rec.length ? '' : 'disabled'}>إنشاء الملف الصوتي</button>
  <div id="outs">${p.outputs.length ? '<h2>الملفات الناتجة</h2>' : ''}${savedBox()}${p.outputs.map(o => outRow(o)).join('')}${p.outputs.some(o => o.saved) ? '<div class="after"><button class="main" data-act="pick">فتح ملف نص جديد</button><button data-act="home">الصفحة الرئيسية</button></div>' : ''}</div></section></div>`;
  loadAudios();
}
async function loadAudios() {
  for (const a of $$('audio[data-k]')) { const b = await Store.get('blobs', a.dataset.k); if (b && a.isConnected) { const u = URL.createObjectURL(b); urls.push(u); a.src = u; } }
}

/* ---------- تغيير صوت ملف ناتج ---------- */
// الملف المُغيَّر من قبل يُعاد تغييره من أصله إن كان موجودًا، حتى لا تتراكم المعالجة
async function uploadAudio(f) {
  const from = S.p; if (!f || S.busy) return;
  if (f.size > 100e6) return toast('الملف أكبر من 100 ميغابايت. اختر ملفًا أصغر.', 6000);
  S.busy = true; stopPlay(); toast('جارٍ قراءة الملف الصوتي…', 60000);
  try {
    const url = URL.createObjectURL(f), secs = await new Promise(ok => { const m = new Audio(); m.onloadedmetadata = () => ok(m.duration); m.onerror = () => ok(0); setTimeout(() => ok(0), 5000); m.src = url; }); URL.revokeObjectURL(url);
    if (isFinite(secs) && secs > 2400) { S.busy = false; return toast('الملف أطول من 40 دقيقة. قسّمه إلى ملفات أقصر.', 6000); }
    const blob = new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' }), x = await decode(blob);
    if (x.length < 4410) throw new Error('short');
    const id = uid(); await Store.put('blobs', id, blob);
    const o = { id, blob: id, name: f.name, base: f.name.replace(/\.[^.]+$/, ''), up: true, dur: x.length / 44100, size: f.size, at: Date.now() };
    let p = from;
    if (!p) { p = (await myProjects()).find(q => q.kind === 'lib'); if (!p) { p = newProject('ملفات صوتية مرفوعة', []); p.kind = 'lib'; } }
    p.outputs.unshift(o); await save(p); navigator.storage?.persist?.().catch(() => { }); S.busy = false; $('#toast').classList.remove('on');
    if (S.p === from) { openRevoice(o, p); S.re.pcm = null; }
  } catch (e) { S.busy = false; toast(e.name === 'QuotaExceededError' ? 'مساحة التخزين ممتلئة. احذف ملفات قديمة ثم أعد المحاولة.' : 'تعذر قراءة هذا الملف. استخدم ملفًا بصيغة MP3 أو WAV أو M4A.', 6000); }
}
const rootOf = (p, o) => p.outputs.find(x => x.id === o.root) || o;
const foldVoices = () => { Object.keys(S).filter(k => /^vg/.test(k)).forEach(k => S[k] = false); S.vgF = !!S.set.favs.length; S.reAdj = false; };
// شاشة الأصوات من الرئيسية مباشرة، دون فتح نص
function openLib() { stopPlay(); S.p = S.saved = S.re = null; S.lib = S.libOpen = true; foldVoices(); render(); scrollTo(0, 0); }
const myProjects = async () => (await Store.all('projects').catch(() => [])).filter(p => p.owner === owner());
const allAudio = async () => (await myProjects()).flatMap(p => p.outputs.map(o => ({ p, o }))).sort((x, y) => (y.o.at || 0) - (x.o.at || 0));
async function renderLib() {
  const l = await allAudio(); if (S.p || !S.lib) return;
  view.innerHTML = `<div class="re"><section class="sheet up"><div><h2>تغيير صوت ملف من جهازك</h2><p class="small dim">ارفع أي ملف صوتي، ثم اضغط الصوت الجديد فيُحفظ مباشرة.</p></div><button class="main" data-act="upload">رفع ملف صوتي</button></section>
  ${l.length ? `<section class="sheet"><div class="vgroup">${fold('libOpen', 'ملفاتك الصوتية', countFiles(l.length), l.map(({ p, o }) => `<div class="file"><div><div class="fn">${nameHtml(o.name)}</div><div class="small dim num">${mmss(o.dur)}</div></div><button data-act="revoice" data-id="${o.id}" data-p="${p.id}">تغيير الصوت</button><button class="bad" data-act="delOut" data-id="${o.id}" data-p="${p.id}">حذف</button></div>`).join(''))}</div></section>` : ''}
  <section class="sheet"><div><h2>الأصوات المتاحة</h2><p class="small dim">${l.length ? 'اضغط أي صوت لتسمعه على آخر ملف صوتي لديك.' : 'ارفع ملفًا صوتيًا أولًا لتسمع الأصوات عليه.'} واضغط النجمة لإضافته إلى المفضلة.</p></div>${voiceList(S.playing?.startsWith('lib') ? S.playing.slice(3) : null)}</section></div>`;
}
async function tryLib(id) {
  const x = (await allAudio())[0]; if (!x) return toast('ارفع ملفًا صوتيًا أولًا لتسمع هذا الصوت عليه.');
  play('lib' + id, async () => {
    if (S.libPcm?.id !== x.o.id) { const src = rootOf(x.p, x.o), pcm = await decode(await Store.get('blobs', src.blob)); S.libPcm = { id: x.o.id, pcm: pcm.slice(0, 12 * 44100), f0: (await Engine.call('analyze', { pcm: pcm.slice(0, 40 * 44100) })).f0 }; }
    const c = S.libPcm; let a = 0; while (a < c.pcm.length && Math.abs(c.pcm[a]) < 0.03) a++;
    a = Math.max(0, a - 4000); if (a > c.pcm.length - 44100) a = 0;
    return (await Engine.call('preview', { pcm: c.pcm.slice(a, a + 10 * 44100), voice: resolve(id, { ...ADJ }, c.f0), opts: { level: true } })).blob;
  });
}
async function openRevoice(o, p) {
  stopPlay(); S.p = p; S.lib = false; S.i = Math.min(p.at || 0, p.paras.length - 1); S.tab = 'revoice'; S.saved = null;
  foldVoices();
  S.re = { id: o.id, made: null, voice: { id: null, adj: { ...ADJ } }, pcm: null, f0: 0 }; render(); scrollTo(0, 0);
}
function renderRevoice() {
  const p = S.p, o = p.outputs.find(x => x.id === S.re.id), m = p.outputs.find(x => x.id === S.re.made), v = S.re.voice.id;
  if (!o) { if (p.kind === 'lib') return openLib(); S.tab = 'export'; return render(); }
  urls.forEach(URL.revokeObjectURL); urls = [];
  view.innerHTML = `<div class="re">${m ? `<section class="sheet">${savedBox()}${outRow(m)}<div class="after"><button data-act="home">الصفحة الرئيسية</button></div></section>` : ''}
  <section class="sheet"><h2>تغيير صوت الملف</h2><div><b class="fn">${nameHtml(o.name)}</b><div class="small dim num">${mmss(o.dur)}</div></div><audio controls preload="metadata" data-k="${o.blob}"></audio>
  ${rootOf(p, o) !== o ? '<p class="small dim">هذا الملف غُيّر صوته من قبل. يُطبّق الصوت الجديد على الملف الأصلي للحفاظ على الجودة.</p>' : '<p class="small dim">يُنشأ ملف جديد، ويبقى هذا الملف كما هو.</p>'}</section>
  <section class="sheet"><div><h2>اضغط الصوت المطلوب</h2><p class="small dim">يتغير الملف ويُحفظ مباشرة${S.dir ? ` في «${esc(S.dir.name)}»` : canPickDir() && !S.set.dirFail ? ' في مجلدك المفضل' : ' في مجلد التنزيلات'}. للمعاينة أولًا اضغط السهم.</p></div>${voiceList(v, true)}<div class="vgroup">${fold('reAdj', 'ضبط دقيق قبل التغيير', adjText(S.re.voice.adj) ? 'معدّل' : '', sliders(S.re.voice.adj))}</div></section></div>`;
  loadAudios();
}
async function rePcm() {
  const re = S.re;
  if (!re.pcm) { const o = rootOf(S.p, S.p.outputs.find(x => x.id === re.id)), x = await decode(await Store.get('blobs', o.blob)); re.f0 = (await Engine.call('analyze', { pcm: x.slice(0, 40 * 44100) })).f0; re.pcm = x; }
  return re.pcm;
}
function tryRe() {
  const re = S.re;
  play('re' + re.voice.id, async () => {
    const x = await rePcm(); let a = 0; while (a < x.length && Math.abs(x[a]) < 0.03) a++;
    a = Math.max(0, a - 4000); if (a > x.length - 44100) a = 0;
    return (await Engine.call('preview', { pcm: x.slice(a, a + 10 * 44100), voice: resolve(re.voice.id, re.voice.adj, re.f0), opts: { level: S.p.opts.level } })).blob;
  });
}
// تقسيم الملف إلى أجزاء قصيرة عند أهدأ موضع، مع ترك أصوات الفواصل دون تغيير
function cutParts(x, seps) {
  const R = 44100, out = [];
  const speech = (a, b) => {
    while (b - a > 32 * R) {
      let best = Infinity, at = a + 25 * R;
      for (let i = a + 18 * R; i < a + 30 * R; i += 1100) { let e = 0; for (let k = 0; k < 2200; k += 2) e += x[i + k] ** 2; if (e < best) { best = e; at = i + 1100; } }
      out.push([a, at]); a = at;
    }
    if (b > a) out.push([a, b]);
  };
  let t = 0;
  for (const [s, e] of seps || []) { const a = Math.max(t, Math.round(s * R)), b = Math.min(x.length, Math.round(e * R)); if (b <= a) continue; speech(t, a); out.push([a, b, true]); t = b; }
  speech(t, x.length); return out;
}
async function applyVoice(b) {
  if (S.busy) return; S.re.voice.id = b.dataset.id;
  const p = S.p, re = S.re, src = p.outputs.find(o => o.id === re.id);
  if (S.busy || !src || !re.voice.id || !await readyDir() || S.busy) return;
  const root = rootOf(p, src), when = new Date(), ext = root.up ? p.opts.format : /\.wav$/i.test(root.name) ? 'wav' : 'mp3', part = root.up ? '' : root.part || (root.name.match(/_(فقرة-\d+)_/) || [])[1] || '';
  const name = nameParts(root.base ? { name: root.base } : p, part, clean(voiceOf(re.voice.id).name), adjText(re.voice.adj), when, ext);
  stopPlay(); S.busy = true; let stop = false, o = null;
  const inDir = await dirReady();
  dialog(`<h2>جارٍ تغيير الصوت</h2><dl class="info"><dt>اسم الملف الجديد</dt><dd>${nameHtml(name)}</dd><dt>مجلد الحفظ</dt><dd><b>${inDir ? esc(S.dir.name) : inClaude ? 'على جهازك' : 'التنزيلات'}</b></dd></dl><progress id="pg" max="1" value="0"></progress><div class="row"><button type="button" data-v="stop">إيقاف</button></div>`).then(() => { if (S.busy) { stop = true; Engine.kill(); } });
  try {
    const x = await rePcm(), parts = cutParts(x, root.seps), voice = resolve(re.voice.id, re.voice.adj, re.f0), seps = []; let at = 0;
    await Engine.call('begin', { format: ext === 'wav' ? 'wav' : 'mp3', kbps: 160 });
    for (const [a, b, raw] of parts) {
      if (stop) throw new Error('cancel');
      const d = await Engine.call('part', { pcm: x.slice(a, b), raw, voice, opts: { level: p.opts.level } }); if (raw) seps.push([at, at + d]); at += d;
      const g = $('#pg'); if (g) g.value = b / x.length;
    }
    const f = await Engine.call('finish'), id = uid(); if (stop) throw new Error('cancel');
    await Store.put('blobs', id, f.blob); o = { id, blob: id, name, dur: f.dur, size: f.blob.size, at: Date.now(), root: root.id, part, seps, ...(root.base && { base: root.base }) };
    p.outputs.unshift(o); await save(p); re.made = id; S.saved = null; S.busy = false; dlg.close(); render(); scrollTo(0, 0);
  } catch (e) {
    S.busy = false; if (dlg.open) dlg.close(); render();
    return toast(stop ? 'أُوقف تغيير الصوت.' : e.name === 'QuotaExceededError' ? 'مساحة التخزين ممتلئة. احذف ملفات ناتجة قديمة ثم أعد المحاولة.' : 'تعذر تغيير الصوت. أعد المحاولة.', 6000);
  }
  if (inDir) { try { await writeDir(o); return markSaved(p, [o], `في المجلد «${S.dir.name}»`); } catch { return toast('الملف جاهز، لكن تعذر حفظه في المجلد. اختر مجلدًا آخر من شاشة التجميع ثم اضغط «حفظ».', 7000); } }
  if (inClaude) return saveOut(o);
  download(await Store.get('blobs', o.blob), o.name); markSaved(p, [o], 'في مجلد التنزيلات');
}

/* ---------- الاستماع ---------- */
let playSeq = 0, playUrl = null, cache = { k: null, b: null };
const SILENT = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==';
function stopPlay() { playSeq++; player.pause(); S.playing = null; }
async function play(tag, get) {
  if (S.playing === tag) { stopPlay(); render(); return; }
  stopPlay(); const seq = playSeq;
  player.src = SILENT; player.play().catch(() => { });           // فتح قفل الصوت في iOS أثناء اللمسة
  S.playing = tag; render();
  try {
    const b = await get(); if (seq !== playSeq) return;
    if (playUrl) URL.revokeObjectURL(playUrl);
    player.src = playUrl = URL.createObjectURL(b);
    player.onended = () => { if (seq === playSeq) { S.playing = null; render(); } };
    await player.play();
    const tick = () => { if (seq !== playSeq || !S.playing) return; const h = $('#ph'), svg = $('.wave'); if (h && svg && tag === 'raw') { const n = svg.viewBox.baseVal.width; h.setAttribute('x', n - n * (player.currentTime / (player.duration || 1))); } requestAnimationFrame(tick); };
    tick();
  } catch (e) { if (seq === playSeq) { S.playing = null; render(); toast('تعذر تشغيل الصوت. حاول مرة أخرى.'); } }
}
async function rendered(q, voice, opts, limit) {
  const t = takeOf(q), k = [t.id, JSON.stringify(voice), JSON.stringify(opts), limit].join();
  if (cache.k === k) return cache.b;
  let x = await decode(await Store.get('blobs', t.blob));
  if (limit && x.length > limit * 44100) x = x.slice(0, limit * 44100);
  const r = await Engine.call('preview', { pcm: x, voice, opts }); cache = { k, b: r.blob }; return r.blob;
}
function tryVoice() {
  const q = takeOf(S.p.paras[S.i]) ? S.p.paras[S.i] : S.p.paras.find(takeOf);
  if (!q) return toast('سجّل فقرة واحدة أولًا ثم جرّب الأصوات عليها.');
  play('try', () => rendered(q, resolve(S.p.voice.id, S.p.voice.adj, baseF0(S.p)), { trim: true, level: true }, 10));
}

/* ---------- التسجيل ---------- */
async function startRec() {
  if (S.rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast(isSecureContext ? 'هذا المتصفح لا يدعم التسجيل. استخدم إصدارًا حديثًا من Chrome أو Safari.' : 'الميكروفون يعمل فقط عبر رابط آمن يبدأ بـ https.', 7000);
  stopPlay(); S.recOk = S.loud = null;
  const r = S.rec = { state: 'wait', ms: 0, paused: false, q: S.p.paras[S.i], p: S.p, chunks: [] }; render(); if (innerWidth <= 860) scrollTo(0, 0);
  const AC = window.AudioContext || window.webkitAudioContext; r.ac = new AC(); r.ac.resume?.();
  try {
    const audio = { channelCount: 1, noiseSuppression: S.set.noise, echoCancellation: false, autoGainControl: S.set.noise };
    if (S.set.mic) audio.deviceId = { ideal: S.set.mic };
    r.stream = await navigator.mediaDevices.getUserMedia({ audio });
  } catch (e) {
    endRec(r);
    const m = { NotAllowedError: inClaude ? 'لم يُسمح بالميكروفون. إن ظهر طلب الإذن فاقبله ثم اضغط التسجيل ثانية. على الهاتف استخدم نسخة التطبيق الكاملة.' : 'لم يُسمح باستخدام الميكروفون. اسمح به من إعدادات الموقع في المتصفح ثم أعد المحاولة.', NotFoundError: 'لا يوجد ميكروفون متصل بالجهاز.', NotReadableError: 'الميكروفون مشغول ببرنامج آخر. أغلقه ثم أعد المحاولة.' };
    return toast(m[e.name] || 'تعذر تشغيل الميكروفون.', 8000);
  }
  if (S.rec !== r) { r.stream.getTracks().forEach(t => t.stop()); return; }
  const an = r.ac.createAnalyser(); an.fftSize = 1024; r.ac.createMediaStreamSource(r.stream).connect(an);
  const buf = new Float32Array(1024); let lv = 0, last = performance.now();
  const loop = now => {
    if (S.rec !== r) return;
    an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
    lv += (Math.min(1, Math.sqrt(s / 1024) * 7) - lv) * 0.25;
    if (r.state === 'on' && !r.paused) r.ms += now - last; last = now;
    $('.lampbox')?.style.setProperty('--lvl', r.paused ? 0 : lv.toFixed(3));
    const c = $('#clock'); if (c) c.textContent = mmss(Math.floor(r.ms / 1000));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  if (S.set.countdown) {
    r.state = 'count'; render();
    for (let k = 3; k; k--) { if (S.rec !== r) return; const h = $('#recHint'); if (h) h.textContent = `يبدأ التسجيل بعد ${k}`; await new Promise(z => setTimeout(z, 900)); }
    if (S.rec !== r) return;
  }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
  r.mr = new MediaRecorder(r.stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 160000 });
  r.mr.ondataavailable = e => e.data.size && r.chunks.push(e.data);
  r.mr.onstop = () => r.cancel ? endRec(r) : finishRec(r);
  r.stream.getAudioTracks()[0].onended = () => { if (S.rec === r && r.state === 'on') { toast('انقطع الميكروفون، وحُفظ ما سُجّل حتى الآن.'); stopRec(); } };
  r.mr.start(1000); r.state = 'on'; render();
  navigator.wakeLock?.request('screen').then(l => { if (S.rec === r) r.lock = l; else l.release(); }).catch(() => { });
}
function stopRec() { const r = S.rec; if (!r || r.state !== 'on') return; r.state = 'saving'; render(); if (r.mr.state !== 'inactive') r.mr.stop(); }
function cancelRec() { const r = S.rec; if (!r) return; r.cancel = true; if (r.mr && r.mr.state !== 'inactive') r.mr.stop(); else endRec(r); }
function endRec(r) { r.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); r.ac?.close().catch(() => { }); r.lock?.release().catch(() => { }); if (S.rec === r) S.rec = null; render(); }
let okT;
async function finishRec(r) {
  try {
    const blob = new Blob(r.chunks, { type: r.mr.mimeType });
    const a = await Engine.call('analyze', { pcm: await decode(blob) });
    if (a.dur < 0.3) throw new Error('short');
    const id = uid(); await Store.put('blobs', id, blob);
    r.q.takes.push({ id, blob: id, dur: a.dur, peaks: a.peaks, f0: a.f0, peak: a.peak, at: Date.now() }); r.q.active = id;
    await save(r.p);
    S.recOk = r.q.id; clearTimeout(okT); okT = setTimeout(() => { S.recOk = null; $('.pill')?.remove(); }, 5000);
    if (a.peak < 0.012) toast('التسجيل شبه صامت. تأكد من الميكروفون ثم أعد المحاولة.', 7000);
    else if (a.loud > 0.04 && S.set.loudTip) S.loud = r.q.id;   // علو شديد فقط، فالخفيف يُصلح دون تنبيه
  } catch (e) { toast(e.message === 'short' ? 'التسجيل قصير جدًا ولم يُحفظ.' : 'تعذر حفظ التسجيل: ' + (e.name === 'QuotaExceededError' ? 'مساحة التخزين ممتلئة.' : 'أعد المحاولة.'), 7000); }
  endRec(r);
}

/* ---------- التجميع والحفظ والمشاركة ---------- */
const canPickDir = () => !!window.showDirectoryPicker && !inClaude;
async function pickDir() {
  let d;
  try { d = await showDirectoryPicker({ id: 'mishkat', mode: 'readwrite' }); }
  catch (e) {
    if (e.name === 'AbortError') return false;
    S.set.dirFail = true; saveSet(); toast('هذا المتصفح لم يسمح باستخدام المجلد. ستُحفظ ملفاتك في مجلد التنزيلات.', 6000); return true;   // لا نسأل مرة أخرى
  }
  S.dir = d; S.set.dirFail = false; saveSet(); navigator.storage?.persist?.().catch(() => { });
  await Store.put('kv', 'dir', d).catch(() => toast('اختير المجلد، لكن المتصفح لم يستطع تذكره بعد إغلاق الصفحة.', 6000));
  return true;
}
const grantDir = async () => { try { return await S.dir.requestPermission({ mode: 'readwrite' }) === 'granted'; } catch { return false; } };
// المجلد المفضل يُختار مرة واحدة. بعدها لا يسأل التطبيق عنه، وقد يطلب المتصفح نفسه تأكيد الإذن
async function readyDir() {
  if (!canPickDir()) return true;
  if (S.dir) { if (!await dirReady() && !await grantDir()) toast('لم يُسمح بالكتابة في المجلد المفضل. سيبقى الملف داخل التطبيق.', 6000); return true; }
  if (S.set.dirFail) return true;
  return !!await dialog('<h2>اختر مجلدك المفضل</h2><p>ضع فيه ملفات النصوص، وسيحفظ التطبيق فيه كل الملفات الصوتية. تختاره مرة واحدة فقط.</p><div class="row"><button type="button" class="main" data-v="pick">اختيار المجلد</button><button type="button" data-v="">إلغاء</button></div>', v => v === 'pick' ? pickDir() : true);
}
// ملفات النصوص الموجودة في المجلد المفضل
async function dirTexts() {
  const l = []; for await (const h of S.dir.values()) if (h.kind === 'file' && /\.(txt|text|md)$/i.test(h.name)) l.push(h.name);
  return l.sort((x, y) => x.localeCompare(y, 'ar', { numeric: true }));
}
async function dirCard(ps) {
  if (!canPickDir()) return '';
  const card = (t, b, act, extra = '') => `<section class="list setup"><h2>${t}</h2><p class="small dim">${b}</p><button class="main" data-act="${act}">${extra}</button></section>`;
  if (!S.dir) return S.set.dirFail ? '' : card('مجلدك المفضل', 'اختر مجلدًا تضع فيه ملفات النصوص، وتُحفظ فيه الملفات الصوتية. تختاره مرة واحدة فقط.', 'dir', 'اختيار المجلد المفضل');
  if (!await dirReady()) return card(`المجلد المفضل: ${esc(S.dir.name)}`, 'المتصفح يطلب تأكيد الإذن. اختر «السماح في كل زيارة» إن ظهرت حتى لا يسألك مجددًا.', 'grantDir', 'فتح المجلد');
  let l; try { l = await dirTexts(); } catch { return card(`المجلد المفضل: ${esc(S.dir.name)}`, 'تعذر فتح المجلد. ربما نُقل أو حُذف.', 'dir', 'اختيار مجلد آخر'); }
  const n = l.length;
  return `<section class="list">${fold('dirOpen', 'المجلد المفضل', `${esc(S.dir.name)}، ${n ? many(n, 'نص واحد', 'نصان', 'نصوص', 'نصًا') : 'لا توجد نصوص'}`, `${l.map(f => { const p = ps.find(x => x.file === f); return `<div class="file"><div class="fn">${esc(f.replace(/\.[^.]+$/, ""))}</div>${p ? `<button data-act="open" data-id="${p.id}">متابعة</button>` : `<button data-act="openText" data-f="${esc(f)}">فتح</button>`}</div>`; }).join('') || '<p class="small dim">ضع ملفات ‎.txt في هذا المجلد لتظهر هنا.</p>'}<div class="row" style="padding:10px 0"><button data-act="refresh">تحديث</button><button data-act="dir">تغيير المجلد</button></div>`)}</section>`;
}
const dirReady = async () => !!S.dir && await S.dir.queryPermission({ mode: 'readwrite' }).catch(() => '') === 'granted';
async function build() {
  const p = S.p, list = p.paras.filter(takeOf), miss = p.paras.map((q, i) => takeOf(q) ? 0 : i + 1).filter(Boolean);
  if (S.busy || !list.length) return;
  if (miss.length && !await ask('توجد فقرات غير مسجلة', `الفقرات: ${miss.slice(0, 15).join('، ')}${miss.length > 15 ? ' وغيرها' : ''}. سيُنشأ الملف من الفقرات المسجلة فقط.`, 'متابعة بدونها')) return;
  if (!await readyDir() || S.busy) return;
  stopPlay(); S.busy = true; let stop = false, done = false; const when = new Date(), made = [];
  const nameOf = q => p.opts.split ? outName([q], 'فقرة-' + String(p.paras.indexOf(q) + 1).padStart(2, '0'), when) : outName(list, '', when);
  const inDir = await dirReady();
  const where = inDir ? `<b>${esc(S.dir.name)}</b>` : window.showSaveFilePicker && !inClaude ? 'تختاره عند الضغط على «حفظ»' : inClaude ? 'على جهازك، بعد الضغط على «حفظ»' : '<b>التنزيلات</b>، بعد الضغط على «حفظ»';
  dialog(`<h2>جارٍ إنشاء الملف الصوتي</h2><dl class="info"><dt>اسم الملف</dt><dd id="pgN">${nameHtml(nameOf(list[0]))}</dd><dt>مجلد الحفظ</dt><dd>${where}</dd></dl><progress id="pg" max="1" value="0"></progress><p class="dim num" id="pgT"></p><div class="row"><button type="button" data-v="stop">إيقاف</button></div>`).then(v => { if (S.busy) { stop = true; Engine.kill(); } });
  const step = (i, n) => { const g = $('#pg'); if (g) { g.value = i / n; $('#pgT').textContent = `الفقرة ${Math.min(i + 1, n)} من ${n}`; $('#pgN').innerHTML = nameHtml(nameOf(list[i])); } };
  let at = 0; const seps = [];   // مواضع أصوات الفواصل، حتى لا يغيّرها «تغيير الصوت» لاحقًا
  const add = async (r, name, part = '') => { const id = uid(); await Store.put('blobs', id, r.blob); made.push({ id, blob: id, name, dur: r.dur, size: r.blob.size, at: Date.now(), part, seps: part ? [] : seps }); };
  try {
    const o = { trim: p.opts.trim, level: p.opts.level }, start = () => Engine.call('begin', { format: p.opts.format, kbps: 160 });
    let custom = p.sep.type === 'custom' && p.sep.blob && !p.opts.split ? await decode(await Store.get('blobs', p.sep.blob)) : null;
    if (!p.opts.split) await start();
    for (let i = 0; i < list.length; i++) {
      if (stop) throw new Error('cancel');
      step(i, list.length); const q = list[i];
      if (p.opts.split) await start();
      else if (i && p.sep.type !== 'none') {
        const half = custom ? gapOf(p) / 2 : gapOf(p);
        const d = await Engine.call('sep', { type: 'silence' === p.sep.type || custom ? 'silence' : p.sep.type, gap: half });
        if (custom) { at += d; const c = await Engine.call('raw', { pcm: custom.slice() }); seps.push([at, at + c]); at += c + await Engine.call('sep', { type: 'silence', gap: half }); }
        else { if (p.sep.type !== 'silence') seps.push([at, at + d]); at += d; }
      }
      at += await Engine.call('voice', { pcm: await decode(await Store.get('blobs', takeOf(q).blob)), voice: paraVoice(q), opts: o });
      if (p.opts.split) await add(await Engine.call('finish'), nameOf(q), 'فقرة-' + String(p.paras.indexOf(q) + 1).padStart(2, '0'));
    }
    if (!p.opts.split) await add(await Engine.call('finish'), nameOf());
    if (stop) throw new Error('cancel');
    S.saved = null; p.outputs.unshift(...made); await save(p);
    S.busy = false; dlg.close(); render();
    done = true;
  } catch (e) {
    S.busy = false; if (dlg.open) dlg.close(); await dropBlobs(made.map(m => m.blob)); render();
    toast(stop ? 'أُوقف الإنشاء.' : e.name === 'QuotaExceededError' ? 'مساحة التخزين ممتلئة. احذف ملفات ناتجة قديمة ثم أعد المحاولة.' : 'تعذر إنشاء الملف. أعد المحاولة.', 6000);
  }
  if (!done) return;
  // الحفظ خطوة مستقلة: فشلها لا يحذف الملف الناتج من التطبيق
  try {
    if (S.dir && await S.dir.queryPermission({ mode: 'readwrite' }) === 'granted') { for (const m of made) await writeDir(m); return markSaved(p, made, `في المجلد «${S.dir.name}»`); }
  } catch { return toast('الملف جاهز، لكن تعذر حفظه في المجلد. ربما نُقل أو حُذف، فاختر مجلدًا آخر ثم اضغط «حفظ».', 7000); }
  toast('الملف جاهز. استمع إليه ثم احفظه أو شاركه.'); $('#outs')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
// إفادة الحفظ: تبقى مكتوبة مع الملف، وتظهر بارزة فور الحفظ
async function markSaved(p, outs, where, title = outs.length > 1 ? `حُفظت الملفات الصوتية (${outs.length})` : 'حُفظ الملف الصوتي') {
  const at = Date.now(); outs.forEach(o => o.saved = { where, at }); await save(p);
  if (S.p !== p || !/^(export|revoice)$/.test(S.tab)) return toast(title + '.');
  $('#toast').classList.remove('on'); S.saved = { title, where, at }; render(); $('#saved')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
async function writeDir(o) { const f = await S.dir.getFileHandle(o.name, { create: true }), w = await f.createWritable(); await w.write(await Store.get('blobs', o.blob)); await w.close(); }
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function saveOut(o) {
  const p = S.p;
  if (inClaude) { if (!S.dl) return toast('الحفظ غير متاح في هذا العرض. استخدم نسخة التطبيق الكاملة.', 6000); try { await S.dl.save({ filename: o.name, data: await Store.get('blobs', o.blob) }); await markSaved(p, [o], 'على جهازك'); } catch { toast('لم يُحفظ الملف.'); } return; }
  if (S.dir) {
    try { if (await S.dir.requestPermission({ mode: 'readwrite' }) !== 'granted') return toast('لم يُسمح بالكتابة في المجلد.'); await writeDir(o); return markSaved(p, [o], `في المجلد «${S.dir.name}»`); }
    catch { toast('تعذر الحفظ في المجلد المحدد. ربما نُقل أو حُذف، فاختر مجلدًا آخر.', 6000); return; }
  }
  if (window.showSaveFilePicker) {
    try { const h = await showSaveFilePicker({ suggestedName: o.name }); const w = await h.createWritable(); await w.write(await Store.get('blobs', o.blob)); await w.close(); return markSaved(p, [o], 'في المكان الذي اخترته'); }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(await Store.get('blobs', o.blob), o.name); await markSaved(p, [o], 'في مجلد التنزيلات');
}
async function share(o) {
  const b = await Store.get('blobs', o.blob), f = new File([b], o.name, { type: b.type });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: S.p.name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  download(b, o.name); toast('المشاركة المباشرة غير مدعومة في هذا المتصفح. نُزّل الملف لترفقه بنفسك.', 6500);
}

/* ---------- حساب Google ---------- */
const clientId = () => CFG.googleClientId || S.set.clientId;
async function login() {
  if (S.user) {
    if (await dialog(`<h2>${esc(S.user.name)}</h2><p class="dim">${esc(S.user.email)}</p><div class="row"><button type="button" class="main" data-v="out">تسجيل الخروج</button><button type="button" data-v="">إغلاق</button></div>`) === 'out') { window.google?.accounts?.id?.disableAutoSelect(); await Store.del('kv', 'user'); S.user = null; S.p = null; render(); }
    return;
  }
  if (inClaude) return dialog('<h2>الدخول بحساب Google</h2><p>هذه نسخة تجربة، والدخول بحساب Google يعمل في نسخة التطبيق الكاملة بعد رفعها على موقعكم. يمكنك هنا التسجيل مباشرة دون حساب.</p><div class="row"><button type="button" class="main" data-v="">حسنًا</button></div>');
  if (!clientId() || !/^https?:$/.test(location.protocol)) return dialog(`<h2>تفعيل الدخول بحساب Google</h2><p>يحتاج التطبيق إلى معرّف عميل مجاني من Google، ويُضبط مرة واحدة.</p><ol><li>انشر التطبيق على رابط https.</li><li>من Google Cloud Console أنشئ OAuth Client ID من نوع Web application.</li><li>أضف رابط الموقع في Authorized JavaScript origins.</li><li>الصق المعرّف في ملف <code>config.js</code>، أو في الإعدادات لتجربته على هذا الجهاز.</li></ol><p class="dim">يمكنك التسجيل الآن دون حساب.</p><div class="row"><button type="button" class="main" data-v="">حسنًا</button></div>`);
  dialog('<h2>الدخول بحساب Google</h2><div id="gbtn" style="min-height:44px"></div><p class="small dim" id="gmsg">يُستخدم الحساب لتعريفك وفصل ملفاتك عن غيرك على هذا الجهاز. لا تُرفع تسجيلاتك إلى أي مكان.</p><div class="row"><button type="button" data-v="">إلغاء</button></div>');
  try {
    if (!window.google?.accounts) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = no; document.head.append(s); });
    google.accounts.id.initialize({ client_id: clientId(), callback: onGoogle });
    google.accounts.id.renderButton($('#gbtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', locale: 'ar' });
  } catch { const m = $('#gmsg'); if (m) m.textContent = 'تعذر الاتصال بخدمة Google. تحقق من الإنترنت ثم أعد المحاولة.'; }
}
async function onGoogle(res) {
  try {
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(res.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
    if (j.aud !== clientId() || j.exp * 1000 < Date.now()) throw 0;
    S.user = { sub: j.sub, name: j.name || j.email, email: j.email, picture: j.picture };
  } catch { return toast('تعذر التحقق من حساب Google.'); }
  await Store.put('kv', 'user', S.user); if (dlg.open) dlg.close();
  const guest = (await Store.all('projects')).filter(p => p.owner === 'guest');
  if (guest.length && await ask('نقل الملفات السابقة', 'توجد على هذا الجهاز ملفات أُنشئت قبل الدخول. هل تنقلها إلى حسابك؟', 'نقلها إلى حسابي')) for (const g of guest) { g.owner = owner(); await Store.put('projects', g.id, g); if (S.p?.id === g.id) S.p.owner = g.owner; }
  if (S.p && S.p.owner !== owner()) S.p = null;
  render(); toast('أهلًا ' + S.user.name);
}

async function settings() {
  const mics = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || []).filter(d => d.kind === 'audioinput' && d.label);
  const done = dialog(`<h2>الإعدادات</h2>
  <h3>نص القراءة</h3>
  <label class="f">نوع الخط<select id="stFont">${fontOpts()}</select></label>
  <label class="sl"><span>حجم الخط</span><b class="num" id="stSizeO">${S.set.size}</b><input type="range" id="stSize" min="19" max="58" step="1" value="${S.set.size}"></label>
  <div class="sample" id="stSample">${esc((S.p?.paras[S.i]?.text || 'كان يا ما كان، في قديم الزمان، مصباحٌ صغيرٌ يضيء بيتًا على سفح الجبل.').slice(0, 90))}</div>
  <h3>التسجيل</h3>
  <label class="f">الميكروفون<select id="stMic"><option value="">الافتراضي</option>${mics.map(d => `<option value="${esc(d.deviceId)}" ${d.deviceId === S.set.mic ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select>${mics.length ? '' : '<span class="small dim">تظهر الميكروفونات المتاحة بعد أول تسجيل.</span>'}</label>
  <label class="c"><input type="checkbox" id="stNoise" ${S.set.noise ? 'checked' : ''}>تنقية ضوضاء المكان أثناء التسجيل</label>
  <label class="c"><input type="checkbox" id="stCount" ${S.set.countdown ? 'checked' : ''}>عد تنازلي من 3 قبل التسجيل</label>
  <label class="c"><input type="checkbox" id="stLoud" ${S.set.loudTip ? 'checked' : ''}>تنبيهي عندما يكون صوتي عاليًا جدًا</label>
  ${CFG.googleClientId || inClaude ? '' : `<label class="f">معرّف عميل Google (لصاحب الموقع)<input type="text" id="stCid" dir="ltr" value="${esc(S.set.clientId)}" placeholder="xxxx.apps.googleusercontent.com"></label>`}
  <p class="small dim">اختصارات لوحة المفاتيح: المسافة للتسجيل والإيقاف، السهمان للتنقل بين الفقرات، Enter للاستماع.</p>
  <div class="row"><button type="button" class="main" data-v="ok">حفظ الإعدادات</button><button type="button" data-v="">إلغاء</button></div>`, v => {
    if (v !== 'ok') return;
    Object.assign(S.set, { font: $('#stFont').value, size: +$('#stSize').value, mic: $('#stMic').value, noise: $('#stNoise').checked, countdown: $('#stCount').checked, loudTip: $('#stLoud').checked }); if ($('#stCid')) S.set.clientId = $('#stCid').value.trim();
    saveSet(); if (S.p) { stopPlay(); render(); } toast('حُفظت الإعدادات.');
  });
  const show = () => { const s = $('#stSample').style; s.fontFamily = fontOf($('#stFont').value); s.fontSize = $('#stSize').value + 'px'; $('#stSizeO').textContent = $('#stSize').value; };
  $('#stFont').onchange = $('#stSize').oninput = show; show();
  await done;
}
const saveSet = () => Store.put('kv', 'settings', { ...S.set }).catch(() => { });

async function editText() {
  const p = S.p, q = p.paras[S.i];
  const v = await dialog(`<h2>تعديل الفقرة ${S.i + 1}</h2><label class="f">النص<textarea id="edT" rows="9">${esc(q.text)}</textarea><span class="small dim">اترك سطرًا فارغًا لتقسيم الفقرة إلى فقرتين.</span></label><div class="row"><button type="button" class="main" data-v="ok">حفظ</button><button type="button" data-v="">إلغاء</button>${p.paras.length > 1 ? '<button type="button" class="bad" data-v="del">حذف الفقرة</button>' : ''}</div>`,
    v => { if (v === 'ok' && !$('#edT').value.trim()) return false; });
  if (v === 'ok') { const t = split($('#edT').value, 'blank'); q.text = t[0]; p.paras.splice(S.i + 1, 0, ...t.slice(1).map(x => ({ id: uid(), text: x, takes: [], active: null, voice: q.voice }))); await save(); render(); }
  if (v === 'del' && (!q.takes.length || await ask('حذف الفقرة وتسجيلاتها؟', 'لا يمكن التراجع عن الحذف.', 'حذف الفقرة', true))) { p.paras.splice(S.i, 1); S.i = Math.min(S.i, p.paras.length - 1); await save(); await dropBlobs(q.takes.map(t => t.blob)); render(); }
}

/* ---------- الأحداث ---------- */
const go = i => { if (S.rec || i < 0 || i >= S.p.paras.length) return; S.loud = null; stopPlay(); S.i = S.p.at = i; S.tab = 'record'; save(); render(); if (innerWidth < 860) scrollTo(0, 0); };
const setGap = v => { S.set.gap = v; $('#gapO').textContent = v + ' ث'; };
const act = {
  pick: async () => {
    if (S.dir && window.showOpenFilePicker) {
      try { const [h] = await showOpenFilePicker({ startIn: S.dir, types: [{ description: 'ملفات نصية', accept: { 'text/plain': ['.txt', '.text', '.md'] } }] }); return loadFile(await h.getFile()); }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    $('#fileText').click();
  }, paste: () => importDialog('', ''), login,
  open: async b => { const p = await Store.get('projects', b.dataset.id); if (p) openProject(p); },
  delProject: async b => { const p = await Store.get('projects', b.dataset.id); if (p && await ask('حذف الملف وكل تسجيلاته؟', `سيُحذف «${p.name}» من هذا الجهاز ولا يمكن استرجاعه.`, 'حذف الملف', true)) { await Store.del('projects', p.id); await dropBlobs([...p.paras.flatMap(q => q.takes.map(t => t.blob)), ...p.outputs.map(o => o.blob), p.sep.blob]); render(); } },
  go: b => go(+b.dataset.i), prev: () => go(S.i - 1), next: () => go(S.i + 1),
  size: b => { S.set.size = Math.min(58, Math.max(19, S.set.size + +b.dataset.d)); $('.text').style.fontSize = S.set.size + 'px'; saveSet(); },
  tools: b => { S.tools = !S.tools; b.setAttribute('aria-expanded', S.tools); $('.tools').classList.toggle('open', S.tools); },
  fold: b => { const v = S[b.dataset.k] = !S[b.dataset.k]; b.setAttribute('aria-expanded', v); b.parentNode.nextElementSibling.hidden = !v; },
  home: () => goHome(),
  loudOk: () => { S.loud = null; $('.tip')?.remove(); },
  loudOff: () => { S.set.loudTip = false; saveSet(); act.loudOk(); toast('لن تظهر مرة أخرى. يمكنك إعادتها من الإعدادات.'); },
  edit: editText, rec: () => S.rec ? stopRec() : startRec(), cancelRec,
  pauseRec: () => { const r = S.rec; if (r?.state !== 'on') return; r.paused = !r.paused; r.paused ? r.mr.pause() : r.mr.resume(); render(); },
  play: () => S.playing ? (stopPlay(), render()) : play('raw', () => rendered(S.p.paras[S.i], {}, {})),
  playV: () => play('v', () => rendered(S.p.paras[S.i], paraVoice(S.p.paras[S.i]), { trim: S.p.opts.trim, level: S.p.opts.level })),
  seek: (b, e) => { if (S.playing !== 'raw' || !player.duration) return; const r = b.getBoundingClientRect(); player.currentTime = Math.max(0, (r.right - e.clientX) / r.width) * player.duration; },
  take: b => { stopPlay(); S.p.paras[S.i].active = b.dataset.id; save(); render(); },
  delTake: async () => { const q = S.p.paras[S.i], t = takeOf(q); if (!t || !await ask('حذف هذه المحاولة؟', 'لا يمكن التراجع عن الحذف.', 'حذف المحاولة', true)) return; stopPlay(); q.takes = q.takes.filter(x => x !== t); q.active = q.takes.at(-1)?.id || null; await save(); await dropBlobs([t.blob]); render(); },
  voice: b => { if (!S.p) return tryLib(b.dataset.id); S.p.voice.id = b.dataset.id; save(); stopPlay(); render(); if (S.p.paras.some(takeOf)) tryVoice(); },
  fav: b => { const f = S.set.favs, id = b.dataset.id; S.set.favs = f.includes(id) ? f.filter(x => x !== id) : [...f, id]; if (!f.length) S.vgF = true; saveSet(); const y = b.getBoundingClientRect().top, g = b.closest('.vgroup').querySelector('.fold').dataset.k; render(); const n = $$(`.star[data-id="${id}"]`).find(s => s.closest('.vgroup').querySelector('.fold').dataset.k === g); if (n) { scrollBy(0, n.getBoundingClientRect().top - y); n.focus({ preventScroll: true }); } },
  revoice: async b => { const p = b.dataset.p ? await Store.get('projects', b.dataset.p) : S.p, o = p?.outputs.find(x => x.id === b.dataset.id); if (o) openRevoice(o, p); },
  applyVoice, upload: () => $('#fileAudio').click(), preVoice: b => { S.re.voice.id = b.dataset.id; tryRe(); },
  tryVoice, resetAdj: () => { V().adj = { ...ADJ }; save(); render(); },
  rvPlay: b => { const q = S.p.paras[+b.dataset.i]; play('rv' + b.dataset.i, () => rendered(q, paraVoice(q), { trim: S.p.opts.trim, level: S.p.opts.level })); },
  sep: b => { if (b.dataset.k === 'custom') return $('#fileSep').click(); S.p.sep.type = S.set.sep = b.dataset.k; saveSet(); save(); render(); },
  gapStep: b => { const v = Math.min(15, Math.max(0.5, gapOf(S.p) + +b.dataset.d)); $('#gap').value = v; setGap(v); saveSet(); },
  trySep: async () => play('sep', async () => { if (S.p.sep.type === 'custom') return Store.get('blobs', S.p.sep.blob); await Engine.call('begin', { format: 'wav' }); await Engine.call('sep', { type: S.p.sep.type, gap: gapOf(S.p) }); return (await Engine.call('finish')).blob; }),
  dir: async () => { if (await pickDir()) { S.dirOpen = true; render(); } },
  grantDir: async () => { if (await grantDir()) { S.dirOpen = true; render(); } else toast('لم يُسمح بفتح المجلد.'); },
  refresh: () => render(),
  openText: async b => { try { loadFile(await (await S.dir.getFileHandle(b.dataset.f)).getFile()); } catch { toast('تعذر فتح هذا الملف. اضغط «تحديث».'); } },
  build, saveOut: b => saveOut(S.p.outputs.find(o => o.id === b.dataset.id)), share: b => share(S.p.outputs.find(o => o.id === b.dataset.id)),
  delOut: async b => {
    const p = b.dataset.p ? await Store.get('projects', b.dataset.p) : S.p, o = p?.outputs.find(x => x.id === b.dataset.id); if (!o) return;
    if (!await ask('حذف الملف الصوتي؟', `سيُحذف «${o.name}» من التطبيق. ${o.saved || o.up ? 'النسخة الموجودة على جهازك تبقى كما هي.' : 'لم تُحفظ منه نسخة على جهازك.'} تسجيلات الفقرات لا تتأثر.`, 'حذف', true)) return;
    p.outputs = p.outputs.filter(x => x !== o); S.saved = null; S.openFiles = p.id; await save(p); await dropBlobs([o.blob]); render(); toast('حُذف الملف.');
  }
};
view.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) act[b.dataset.act]?.(b, e); });
view.addEventListener('input', e => {
  const t = e.target, p = S.p;
  if (t.dataset.adj) { V().adj[t.dataset.adj] = +t.value; $('#o_' + t.dataset.adj).textContent = FMT[t.dataset.adj](+t.value); }
  if (t.id === 'gap') setGap(+t.value);
});
view.addEventListener('change', e => {
  const t = e.target, p = S.p; if (!p) return;
  if (t.id === 'tf') { S.set.font = t.value; $('.text').style.fontFamily = fontOf(t.value); saveSet(); return; }
  if (t.id === 'pv') { p.paras[S.i].voice = t.value || null; stopPlay(); }
  else if (t.id === 'xSplit') p.opts.split = !!t.value; else if (t.id === 'xFormat') p.opts.format = t.value;
  else if (t.id === 'xTrim') p.opts.trim = t.checked; else if (t.id === 'xLevel') p.opts.level = t.checked;
  if (t.id === 'gap') saveSet();
  save(); if (/^(pv|x(Split|Format))$/.test(t.id)) render();
});
$('#fileText').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
$('#fileAudio').onchange = e => { const f = e.target.files[0]; e.target.value = ''; uploadAudio(f); };
$('#fileSep').onchange = async e => {
  const f = e.target.files[0], p = S.p; e.target.value = ''; if (!f || !p) return;
  try { const x = await decode(f); if (x.length > 60 * 44100) return toast('اختر فاصلًا أقصر من دقيقة.'); } catch { return toast('تعذر قراءة هذا الملف الصوتي.'); }
  const id = uid(), old = p.sep.blob; await Store.put('blobs', id, new Blob([await f.arrayBuffer()], { type: f.type })); Object.assign(p.sep, { type: 'custom', blob: id, name: f.name }); await save(p); await dropBlobs([old]); render();
};
const locked = () => S.rec && (toast('أوقف التسجيل أولًا.'), true);
const goHome = () => { if (locked()) return; stopPlay(); S.p = S.saved = S.re = S.libPcm = null; S.lib = false; S.filesOpen = S.dirOpen = false; S.openFiles = null; render(); scrollTo(0, 0); };
$('#home').onclick = goHome;
$('#settings').onclick = () => locked() || settings();
$('#account').onclick = () => locked() || login();
$('#tabs').onclick = e => { const t = e.target.closest('[data-tab]'); if (!t || locked()) return;
  if (t.dataset.tab === 'home') return goHome(); if (!S.p || S.p.kind === 'lib') return openLib();
  stopPlay(); S.tab = t.dataset.tab; S.rvOpen = false; S.saved = S.re = null; foldVoices(); render(); scrollTo(0, 0); };
addEventListener('dragover', e => { e.preventDefault(); $('#drop')?.classList.add('over'); });
addEventListener('dragleave', () => $('#drop')?.classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); $('#drop')?.classList.remove('over'); const f = e.dataTransfer.files[0]; if (S.p || !f) return; /^audio\//.test(f.type) ? uploadAudio(f) : S.lib || loadFile(f); });
addEventListener('keydown', e => {
  if (!S.p || S.tab !== 'record' || dlg.open || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) act.rec(); }
  else if (e.key === 'ArrowLeft') go(S.i + 1); else if (e.key === 'ArrowRight') go(S.i - 1);
  else if (e.key === 'Enter' && !S.rec && takeOf(S.p.paras[S.i])) act.play();
});
addEventListener('beforeunload', e => { if (S.rec || S.busy) e.preventDefault(); });

(async () => {
  try {
    Object.assign(S.set, await Store.get('kv', 'settings')); S.user = await Store.get('kv', 'user') || null; S.dir = await Store.get('kv', 'dir') || null;
  } catch { }
  if (Store.isVolatile()) toast('التخزين محجوب في هذا المتصفح. احفظ ملفاتك قبل إغلاق الصفحة.', 8000);
  render();
  if (inClaude) window.claude.use('downloads').then(d => { S.dl = d; }).catch(() => { });
  else if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
