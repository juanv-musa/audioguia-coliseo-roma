const CACHE_NAME = "audioguia-roma-v13";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=12",
  "./vendor/leaflet/leaflet.css?v=12",
  "./vendor/leaflet/leaflet.js?v=12",
  "./app.js?v=12",
  "./qr.js?v=12",
  "./manifest.json",
  "./data/tour-data.js?v=12",
  "./assets/img/coliseo-exterior.jpg",
  "./assets/img/coliseo-pasaje.jpg",
  "./assets/img/coliseo-bovedas.jpg",
  "./assets/img/coliseo-hipogeo.jpg",
  "./assets/img/coliseo-interior-panoramica.jpg",
  "./assets/img/coliseo-naumaquias.jpg",
  "./assets/img/coliseo-restauracion.jpg",
  "./assets/img/coliseo-ludus.jpg",
  "./assets/img/arco-constantino.jpg",
  "./assets/img/san-clemente.jpg",
  "./assets/img/termas-caracalla.jpg",
  "./assets/img/domus-aurea.jpg",
  "./assets/img/san-pietro-vincoli-moises.jpg",
  "./assets/img/foro-romano.jpg",
  "./assets/img/columna-trajano.jpg",
  "./assets/img/loba-capitolina.jpg",
  "./assets/img/palazzo-eur.jpg",
  "./assets/img/borghese-bernini.jpg",
  "./assets/img/borghese-caravaggio.jpg",
  "./assets/img/mirador-pincio.jpg",
  "./assets/img/piazza-del-popolo.jpg",
  "./assets/img/plaza-espana.jpg",
  "./assets/img/santa-teresa-bernini.jpg",
  "./assets/img/fontana-trevi.jpg",
  "./assets/img/san-ignacio-cupula.jpg",
  "./assets/img/torre-argentina-cesar.jpg",
  "./assets/img/panteon-oculo.jpg",
  "./assets/img/piazza-navona.jpg",
  "./assets/img/teatro-marcelo.jpg",
  "./assets/img/santa-cecilia.jpg",
  "./assets/img/tempietto-bramante.jpg",
  "./assets/img/castel-sant-angelo.jpg",
  "./assets/img/plaza-vaticano.jpg",
  "./assets/img/san-pedro-interior.jpg",
  "./assets/img/san-pedro-cupula.jpg",
  "./assets/img/vaticano-pinacoteca.jpg",
  "./assets/img/vaticano-etrusco.jpg",
  "./assets/img/vaticano-laocoonte.jpg",
  "./assets/img/vaticano-augusto.jpg",
  "./assets/img/vaticano-mapas.jpg",
  "./assets/img/vaticano-rafael.jpg",
  "./assets/img/capilla-sixtina.jpg",
  "./assets/img/icon-192.png",
  "./assets/img/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Handle Range requests cleanly for cached MP3 files on iOS/Android
  if (req.headers.has("range")) {
    event.respondWith(
      caches.match(req.url).then(async (cached) => {
        if (!cached) return fetch(req);
        const buf = await cached.arrayBuffer();
        const rangeHeader = req.headers.get("range") || "";
        const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
        if (!match) return cached;
        const start = parseInt(match[1], 10);
        const end = match[2] ? Math.min(parseInt(match[2], 10), buf.byteLength - 1) : buf.byteLength - 1;
        return new Response(buf.slice(start, end + 1), {
          status: 206,
          statusText: "Partial Content",
          headers: {
            "Content-Type": cached.headers.get("Content-Type") || "audio/mpeg",
            "Content-Range": `bytes ${start}-${end}/${buf.byteLength}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(end - start + 1)
          }
        });
      })
    );
    return;
  }

  const isAppShell =
    req.mode === "navigate" ||
    /\.(html|js|css|json)$/.test(url.pathname) ||
    url.pathname.endsWith("/");

  if (isAppShell) {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
});
