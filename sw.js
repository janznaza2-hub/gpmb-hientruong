/* Service worker: lưu đệm ứng dụng để chạy khi không có mạng; ô bản đồ nền được lưu dần khi đã xem. */
var VER = 'gpmb-field-v25', APP = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(VER).then(function (c) { return c.addAll(APP); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VER && k !== 'gpmb-tiles' && k !== 'gpmb-lib'; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request).then(function (r) { var cp = r.clone(); caches.open(VER).then(function (c) { c.put(e.request, cp); }); return r; }).catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match('index.html'); }); }));
    return;
  }
  if (/(^|\.)jsdelivr\.net$/.test(u.host)) {   // bộ đọc DWG: tải một lần, lưu đệm để dùng khi mất mạng
    e.respondWith(caches.open('gpmb-lib').then(function (c) { return c.match(e.request).then(function (m) { return m || fetch(e.request).then(function (r) { if (r.ok) c.put(e.request, r.clone()); return r; }); }); }));
    return;
  }
  if (/arcgisonline|openstreetmap/.test(u.host)) {
    e.respondWith(caches.open('gpmb-tiles').then(function (c) {
      return c.match(e.request).then(function (m) {
        return m || fetch(e.request).then(function (r) { c.put(e.request, r.clone()); c.keys().then(function (ks) { if (ks.length > 1500) c.delete(ks[0]); }); return r; });
      });
    }));
  }
});
