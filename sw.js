// Offline-Speicher der App. Bei Änderungen an app.css, Schriften oder Symbolen VERSION erhöhen.
const VERSION = 'v46';
const APP = 'gourmetchef-app-' + VERSION;
const PHOTOS = 'gourmetchef-fotos';
const EXPIRY = 'gourmetchef-haltbarkeit';
const MAX_PHOTOS = 300;
// ?v= sorgt dafür, dass nach einem Update nie die alte Gestaltung zur neuen Seite geladen wird
const FILES = ['./', 'app.css?' + VERSION.replace('v', 'v='), 'manifest.webmanifest', 'lizenzen.html', 'icon-192.png', 'icon-512.png',
    'schrift.woff2', 'schrift-ext.woff2', 'symbole.woff2', 'symbole-duenn.woff2',
    'firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'];
const PHOTO_HOSTS = ['thumb.wikimedia.org', 'upload.wikimedia.org', 'images.unsplash.com'];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(APP);
        await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith('gourmetchef-') && name !== APP && name !== PHOTOS && name !== EXPIRY) await caches.delete(name);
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
        if (url.pathname.endsWith('/lizenzen.html')) event.respondWith(caches.open(APP).then(c => c.match('lizenzen.html')).then(saved => saved || fetch(request)));
        else if (url.href.startsWith(self.registration.scope)) event.respondWith(page(event));
    } else if (PHOTO_HOSTS.includes(url.hostname)) {
        event.respondWith(photo(request));
    } else if (url.origin === self.location.origin) {
        event.respondWith(caches.open(APP).then(c => c.match(request.url)).then(saved => saved || fetch(request)));
    }
});

// ---------- Erinnerung an die Haltbarkeit ----------
// Die App legt die Liste bereit, das Gerät weckt diesen Dienst ab und zu auf.
// Je Produkt höchstens zwei Meldungen: einmal zur Vorwarnung, einmal am letzten Tag.
async function checkExpiry() {
    if (!(await caches.has(EXPIRY)) || Notification.permission !== 'granted') return;
    const cache = await caches.open(EXPIRY);
    const read = async (name, empty) => { const r = await cache.match(name); return r ? r.json() : empty; };
    const { lead, items } = await read('liste.json', { lead: 3, items: [] }), told = await read('gemeldet.json', {});
    const now = new Date(), today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const due = items.map(x => ({ ...x, days: Math.round((Date.parse(x.best) - today) / 864e5) })).filter(x => x.days <= lead).sort((a, b) => a.days - b.days);
    const mark = x => x.best + (x.days <= 0 ? ' heute' : ' bald');
    const fresh = due.filter(x => told[x.id] !== mark(x));
    if (!fresh.length) return;
    const when = d => d < 0 ? 'abgelaufen' : d === 0 ? 'nur noch heute' : d === 1 ? 'bis morgen' : `noch ${d} Tage`;
    await self.registration.showNotification(fresh.length === 1 ? 'Bald aufbrauchen' : `${fresh.length} Produkte bald aufbrauchen`, {
        body: fresh.slice(0, 5).map(x => `${x.name}: ${when(x.days)}`).join('\n') + (fresh.length > 5 ? '\n…' : ''),
        icon: 'icon-192.png', tag: 'haltbarkeit', renotify: true, lang: 'de'
    });
    await cache.put('gemeldet.json', new Response(JSON.stringify(Object.fromEntries(due.map(x => [x.id, mark(x)])))));
}

self.addEventListener('periodicsync', event => {
    if (event.tag === 'haltbarkeit') event.waitUntil(checkExpiry());
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const larder = event.notification.tag === 'haltbarkeit';
    event.waitUntil((async () => {
        const open = (await self.clients.matchAll({ type: 'window' }))[0];
        if (!open) return self.clients.openWindow(larder ? './?ansicht=vorrat' : './');
        if (larder) open.postMessage('vorrat');
        return open.focus();
    })());
});
