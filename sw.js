const cacheName = 'pageTurn-v0.3.0';
const assets = [
    './',
    './index.html',
    './app.js',
    './style.css'
];

self.addEventListener('install', function(e) {
    e.waitUntil(
        caches.open('pageTurnCache').then(function(cache) {
            return caches.addAll(assets);
        })
    );
});

self.addEventListener('activate', function(e) {
    e.waitUntil(
        caches.keys().then(function(keys) {
            return Promise.all(keys
                .filter(function(key) {
                    return key !== cacheName;
                })
                .map(function(key) {
                    return caches.delete(key);
                })
            )
        })
    );
});

self.addEventListener('fetch', function(e) {
    e.respondWith(
        caches.match(e.request).then(function(response) {
            return response || fetch(e.request);
        })
    );
});