const cacheName = 'pageTurn-v0.3.1';
const assets = [
    './',
    './manifest.json',
    './index.html',
    './app.js',
    './style.css',

    //icons
    './icons/favicon.ico',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-180-maskable.png',
    './icons/icon-512-maskable.png',

    //self-hosting fonts for reliability
    './fonts/eb-garamond-v33-latin-regular.woff2',
    './fonts/eb-garamond-v33-latin-700.woff2',

    //PDF.js assets; only three wasm should be necessary for sheet music
    './pdfjs-wasm-6.5.438/jbig2.wasm',
    './pdfjs-wasm-6.5.438/openjpeg.wasm',
    './pdfjs-wasm-6.5.438/qcms_bg.wasm',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs'
];

//Everything else is taken directly from the tutorial
//Dynamic caching shouldn't be necessary

self.addEventListener('install', function(e) {
    e.waitUntil(
        caches.open(cacheName).then(function(cache) {
            return cache.addAll(assets);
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