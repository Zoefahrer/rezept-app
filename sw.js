// Offline-Speicher der App. Bei Änderungen an app.css, Schriften oder Symbolen VERSION erhöhen.
const VERSION = 'v11';
const APP = 'gourmetchef-app-' + VERSION;
const PHOTOS = 'gourmetchef-fotos';
const MAX_PHOTOS = 300;
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
    'schrift.woff2', 'schrift-ext.woff2', 'symbole.woff2', 'symbole-duenn.woff2'];
// Datenbank-Bausteine: praktisch, aber für das Ansehen nicht zwingend
const EXTRAS = ['https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js'];
const PHOTO_HOSTS = ['thumb.wikimedia.org', 'upload.wikimedia.org', 'images.unsplash.com'];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP);
        await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
        await Promise.allSettled(EXTRAS.map(u => cache.add(u)));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith('gourmetchef-') && name !== APP && name !== PHOTOS) await caches.delete(name);
        }
        await self.clients.claim();
    })());
});

// Seite: immer die neueste Fassung holen, bei fehlendem oder sehr langsamem Netz die gespeicherte
async function page(event) {
    const cache = await caches.open(APP);
    const fresh = fetch('./', { cache: 'no-cache' }).then(async response => {
        if (response.ok) await cache.put('./', response.clone());
        return response;
    });
    event.waitUntil(fresh.catch(() => {}));
    const saved = await cache.match('./');
    if (!saved) return fresh;
    const slow = new Promise(done => setTimeout(() => done(saved), 5000));
    return Promise.race([fresh.then(r => r.ok ? r : saved, () => saved), slow]);
}

async function photo(request) {
    const cache = await caches.open(PHOTOS);
    const saved = await cache.match(request.url);
    if (saved) return saved;
    try {
        const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
        if (response.ok) {
            await cache.put(request.url, response.clone());
            const keys = await cache.keys();
            await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PHOTOS)).map(k => cache.delete(k)));
        }
        return response;
    } catch (e) {
        return fetch(request);
    }
}

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (request.mode === 'navigate') {
        if (url.href.startsWith(self.registration.scope)) event.respondWith(page(event));
    } else if (PHOTO_HOSTS.includes(url.hostname)) {
        event.respondWith(photo(request));
    } else if (url.origin === self.location.origin || EXTRAS.includes(url.href)) {
        event.respondWith(caches.open(APP).then(c => c.match(request.url)).then(saved => saved || fetch(request)));
    }
});
