/* يجعل التطبيق يعمل دون إنترنت. الشبكة أولًا حتى تصل التحديثات فورًا. */
const C = 'mishkat-v3';
const FILES = ['./', 'index.html', 'privacy.html', 'styles.css', 'config.js', 'voices.js', 'store.js', 'app.js', 'engine.js', 'worker.js', 'vendor/lame.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'fonts/noto-naskh-arabic-arabic-400-normal.woff2', 'fonts/scheherazade-new-arabic-400-normal.woff2', 'fonts/cairo-arabic-400-normal.woff2', 'fonts/el-messiri-arabic-700-normal.woff2', 'fonts/amiri-arabic-400-normal.woff2', 'fonts/amiri-latin-400-normal.woff2', 'fonts/readex-pro-arabic-wght-normal.woff2', 'fonts/readex-pro-latin-wght-normal.woff2'];
addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
