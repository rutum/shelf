const CACHE = 'shelf-v30';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'favicon.png',
  'js/app.js', 'js/ui.js', 'js/store.js', 'js/openlibrary.js', 'js/family.js', 'js/firebase-config.js', 'js/gdrive.js', 'js/google-config.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))));
// Same-origin only: network first, fall back to cache so the app opens offline.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // A unique query string gets past the host's 4 hour edge cache, so a new release shows up on the next open.
  const fresh = new URL(url); fresh.searchParams.set('_', Date.now());
  e.respondWith(fetch(fresh.href, { cache: 'no-store' }).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
