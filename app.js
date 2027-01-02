/* GPMB Hiện trường - ứng dụng web (PWA) cho iPhone/Safari. Không phụ thuộc thư viện ngoài, chạy được khi không có mạng. */
(function () {
'use strict';
var R = 6378137, TWO = 2 * Math.PI * R;
var ST = ['Chưa kiểm kê', 'Đã kiểm kê', 'Đã họp dân', 'Đã chi trả', 'Đã bàn giao'];
var COL = ['#9aa5b1', '#3b82f6', '#f59e0b', '#a855f7', '#22c55e'];
var PIN_TYPES = ['Không hợp tác', 'Tranh chấp', 'Thiếu hồ sơ', 'Vướng tài sản / mồ mả', 'Khác'];
var $ = function (id) { return document.getElementById(id); };

// ---------------------------------------------------------------- tiện ích
function merc(lon, lat) { return [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))]; }
function unmerc(x, y) { return [x / R * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI]; }
function norm(s) { return String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function f1(v) { return (Math.round((+v || 0) * 10) / 10).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
var toastT = 0;
function toast(m) { var t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, 2600); }
function stamp() { var d = new Date(); function z(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); }
function fileStamp() { return stamp().replace(/[- :]/g, function (c) { return c === ' ' ? '_' : c === ':' ? '' : ''; }); }

// ---------------------------------------------------------------- lưu trữ (IndexedDB, nếu lỗi thì chỉ giữ trong bộ nhớ)
var dbp = null, memKv = {}, memPhotos = [], noDb = false;
function db() {
  if (dbp) return dbp;
  dbp = new Promise(function (ok, err) {
    try {
      var q = indexedDB.open('gpmb-field', 1);
      q.onupgradeneeded = function () { var d = q.result; d.createObjectStore('kv'); var p = d.createObjectStore('photos', { keyPath: 'id', autoIncrement: true }); p.createIndex('parcel', 'parcel'); };
      q.onsuccess = function () { ok(q.result); }; q.onerror = function () { err(q.error); };
    } catch (e) { err(e); }
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then(function (d) { return new Promise(function (ok, err) { var t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = function () { ok(r && r.result); }; t.onerror = function () { err(t.error); }; }); });
}
var curProj = 'default', projs = [{ id: 'default', name: 'Dự án 1' }], PKEYS = { dxfcfg: 1, pkg: 1, edits: 1, pins: 1, shapes: 1, tomb: 1, splits: 1, hist: 1, dxf: 1, cm: 1, bld: 1, layers: 1 };
try { curProj = localStorage.getItem('gpmb.proj') || 'default'; var pj = JSON.parse(localStorage.getItem('gpmb.projs') || 'null'); if (pj && pj.length) projs = pj; if (!projs.some(function (q) { return q.id === curProj; })) curProj = projs[0].id; } catch (e) { }
function projSave() { try { localStorage.setItem('gpmb.projs', JSON.stringify(projs)); localStorage.setItem('gpmb.proj', curProj); } catch (e) { } }
function rk(k, pid) { pid = pid || curProj; return PKEYS[k] && pid !== 'default' ? 'p:' + pid + ':' + k : k; }
function kvGet(k) { k = rk(k); return tx('kv', 'readonly', function (s) { return s.get(k); }).catch(function () { noDb = true; return memKv[k]; }); }
function kvSet(k, v) { k = rk(k); memKv[k] = v; return tx('kv', 'readwrite', function (s) { return s.put(v, k); }).catch(function () { noDb = true; }); }
function kvDelProj(pid) { return Promise.all(Object.keys(PKEYS).map(function (k) { var kk = rk(k, pid); return tx('kv', 'readwrite', function (s) { return s.delete(kk); }).catch(function () { }); })); }
function photoAdd(o) { o.proj = o.proj || curProj; return tx('photos', 'readwrite', function (s) { return s.add(o); }).catch(function () { noDb = true; memPhotos.push(o); o.id = memPhotos.length; }); }
function photoAllRaw() { return tx('photos', 'readonly', function (s) { return s.getAll(); }).then(function (r) { return r || []; }).catch(function () { return memPhotos.slice(); }); }
function photoAll() { return photoAllRaw().then(function (r) { return r.filter(function (x) { return (x.proj || 'default') === curProj; }); }); }
function photoPut(o) { o.proj = o.proj || curProj; return tx('photos', 'readwrite', function (s) { return s.put(o); }).catch(function () { }); }
function photoDel(id) { return tx('photos', 'readwrite', function (s) { return s.delete(id); }).catch(function () { memPhotos = memPhotos.filter(function (p) { return p.id !== id; }); }); }
function photoClear(pid) { pid = pid || curProj; memPhotos = memPhotos.filter(function (x) { return (x.proj || 'default') !== pid; }); return photoAllRaw().then(function (r) { return Promise.all(r.filter(function (x) { return (x.proj || 'default') === pid; }).map(function (x) { return photoDel(x.id); })); }); }

// ---------------------------------------------------------------- trạng thái
var blds = [], bldSrc = '', bldOn = true, cutMode = 'on', dxf2 = null, cmp = { on: false, pos: 0.5, A: 'sat', B: 'cad', mode: 'swipe' }, chg = null, pdiff = null;
var pkg = null, edits = {}, pins = [], shapes = [], splits = [], tomb = [], sel = null, selPin = null, selShape = null, tool = null, filt = [true, true, true, true, true];
var dirtySeq = 0;
var layers = [{ n: '0', c: '#22d3ee', on: true, lock: false }], curLayer = '0', lyr = { parcel: true, label: true, pins: true }, dxfOff = [];
var ED_SET = { cmap: 'none', bg: 'black', mono: false, ccol: '', lu: 'm', lp: 'auto', au: 'm2', ap: 'auto', cp: '3' };
try { var _es = JSON.parse(localStorage.getItem('gpmb.edset') || 'null'); if (_es) for (var _ek in _es) ED_SET[_ek] = _es[_ek]; } catch (e) { }
function edCol(c) {   // màu hiển thị bản vẽ theo cài đặt nền / đen-trắng
  if (!cadView) return c; var wh = ED_SET.bg === 'white';
  if (ED_SET.mono) return wh ? '#000' : '#fff';
  if (wh && /^#/.test(c)) { var h = c.length === 4 ? '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c, v = parseInt(h.slice(1), 16), L = ((v >> 16) & 255) * .3 + ((v >> 8) & 255) * .59 + (v & 255) * .11; if (L > 200) return '#000'; }
  return c;
}
var opts = { photoLoc: false, photoStamp: false, snap: true };
try { var _o = JSON.parse(localStorage.getItem('gpmb.opts') || 'null'); if (_o) for (var _k in _o) opts[_k] = _o[_k]; } catch (e) { }
function saveOpts() { try { localStorage.setItem('gpmb.opts', JSON.stringify(opts)); } catch (e) { } }
var byId = {};
var view = { cx: 0, cy: 0, s: 1 }, W = 0, H = 0, dpr = 1;
var cv = $('map'), g = cv.getContext('2d');
var base = localStorage.getItem('gpmb.base') || 'sat';   // none | sat | osm
var me = null, watchId = null;

function stOf(p) { var e = edits[p.id]; return e && e.status != null ? e.status : (p.status | 0); }
function noteOf(p) { var e = edits[p.id]; return e && e.note != null ? e.note : (p.note || ''); }
function ownerOf(p) { var e = edits[p.id]; return e && e.owner != null ? e.owner : (p.owner || ''); }
function stripE(e) { return { cut: e.cut, cutSrc: e.cutSrc, thua: e.thua, status: e.status, note: e.note, owner: e.owner, phone: e.phone, cccd: e.cccd, addr: e.addr, time: e.time }; }
function rekey(p) { var e = edits[p.id] || {}; if (p.thua0 === undefined) p.thua0 = p.thua; p.thua = e.thua ? e.thua : p.thua0; if (p.cut0 === undefined) { p.cut0 = p.dtThuHoi; p.rest0 = p.dtConLai; } if (e.cut !== undefined && e.cut !== null) { p.dtThuHoi = e.cut; p.dtConLai = Math.max(0, Math.round(((p.dtNhan || 0) - e.cut) * 10) / 10); } else { p.dtThuHoi = p.cut0; p.dtConLai = p.rest0; } p.key = norm(p.id + ' ' + p.to + ' ' + p.thua + ' ' + ownerOf(p) + ' ' + p.loai + ' ' + (e.phone || '')); }

function prep(p) {
  var r = p.ring || [], n = r.length; if (n && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1]) n--;
  var a = new Float64Array(n * 2), x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18, A = 0, cxs = 0, cys = 0;
  for (var i = 0; i < n; i++) { var m = merc(r[i][0], r[i][1]); a[2 * i] = m[0]; a[2 * i + 1] = m[1]; x0 = Math.min(x0, m[0]); x1 = Math.max(x1, m[0]); y0 = Math.min(y0, m[1]); y1 = Math.max(y1, m[1]); }
  for (var j = 0; j < n; j++) {
    var k = (j + 1) % n, ax = a[2 * j] - x0, ay = a[2 * j + 1] - y0, bx = a[2 * k] - x0, by = a[2 * k + 1] - y0, cr = ax * by - bx * ay;
    A += cr; cxs += (ax + bx) * cr; cys += (ay + by) * cr;
  }
  p.pts = a; p.bb = [x0, y0, x1, y1];
  p.c = Math.abs(A) > 1e-6 ? [x0 + cxs / (3 * A), y0 + cys / (3 * A)] : [(x0 + x1) / 2, (y0 + y1) / 2];
  p.c = labelPt(p, p.c);
  rekey(p);
}
function segD(px, py, ax, ay, bx, by) { var dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); }
function ptDist(p, x, y) { var a = p.pts, n = a.length / 2, d = 1e18; for (var i = 0, j = n - 1; i < n; j = i++) d = Math.min(d, segD(x, y, a[2 * i], a[2 * i + 1], a[2 * j], a[2 * j + 1])); return pip(p, x, y) ? d : -d; }
// điểm đặt nhãn: điểm trong thửa cách ranh xa nhất (grid + thu nhỏ dần), ưu tiên trọng tâm nếu nằm trong và đủ sâu
function labelPt(p, c0) {
  var b = p.bb, w = b[2] - b[0], h = b[3] - b[1], best = null, bd = -1e18;
  var dc = pip(p, c0[0], c0[1]) ? ptDist(p, c0[0], c0[1]) : -1;
  var N = 10, st = Math.max(w, h) / N, x, y, d, r;
  for (x = b[0] + st / 2; x < b[2]; x += st) for (y = b[1] + st / 2; y < b[3]; y += st) { d = ptDist(p, x, y); if (d > bd) { bd = d; best = [x, y]; } }
  if (!best) return c0;
  for (r = 0; r < 5; r++) { st /= 2; var cx = best[0], cy = best[1]; for (var i = -2; i <= 2; i++) for (var j = -2; j <= 2; j++) { x = cx + i * st; y = cy + j * st; d = ptDist(p, x, y); if (d > bd) { bd = d; best = [x, y]; } } }
  return dc >= bd * 0.6 ? c0 : best;
}
function pip(p, x, y) {
  var a = p.pts, n = a.length / 2, c = false;
  for (var i = 0, j = n - 1; i < n; j = i++) {
    var xi = a[2 * i], yi = a[2 * i + 1], xj = a[2 * j], yj = a[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function setPkg(p) {
  if (typeof kvGet === 'function') kvGet('cm').then(function (v) { if (v) cmKnown = +v; });
  pkg = p; byId = {};
  if (p.steps && p.steps.length === 5) ST = p.steps.map(String); else ST = ['Chưa kiểm kê', 'Đã kiểm kê', 'Đã họp dân', 'Đã chi trả', 'Đã bàn giao'];
  (pkg.parcels || []).forEach(function (q) { q.id = String(q.id); prep(q); q.cutm = (q.cut || []).map(function (rg) { return rg.map(function (c) { return merc(c[0], c[1]); }); }); });
  pkg.all = (pkg.parcels || []).filter(function (q) { return q.pts.length >= 6; }); applySplits(true);
  (pkg.ranh || []).forEach(function (rg, i) { var a = []; rg.forEach(function (pt) { a.push(merc(pt[0], pt[1])); }); pkg.ranh[i] = { pts: a }; });
  $('pkgName').textContent = pkg.name || 'Gói dữ liệu';
  sel = null; hideSheet(); chips(); fit(); header();
}
function header() { header0(); if (projs.length > 1) $('pkgSub').textContent = '[' + projName() + '] ' + $('pkgSub').textContent; }
function header0() {
  var n = pkg ? pkg.parcels.length : 0;
  $('pkgSub').textContent = pkg ? n + ' thửa' + (pkg.created ? ' · gói ' + pkg.created : '') + (pins.length ? ' · ' + pins.length + ' ghim' : '') + (sync && sync.on ? ' · ' + cloudText() : '') : 'Chưa có dữ liệu - mở menu để nạp gói';
}
function chips() {
  var c = $('chips'); c.innerHTML = ''; if (!pkg) return;
  var cnt = [0, 0, 0, 0, 0]; pkg.parcels.forEach(function (p) { cnt[stOf(p)]++; });
  ST.forEach(function (s, i) {
    var d = document.createElement('div'); d.className = 'chip' + (filt[i] ? '' : ' off');
    d.innerHTML = '<i style="background:' + COL[i] + '"></i>' + s + ' <b>' + cnt[i] + '</b>';
    d.onclick = function () { filt[i] = !filt[i]; chips(); draw(); };
    c.appendChild(d);
  });
}

// ---------------------------------------------------------------- khung nhìn
function resize() {
  dpr = Math.min(3, window.devicePixelRatio || 1); W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw();
}
function X(x) { return (x - view.cx) * view.s + W / 2; }
function Y(y) { return H / 2 - (y - view.cy) * view.s; }
function wx(px) { return (px - W / 2) / view.s + view.cx; }
function wy(py) { return view.cy - (py - H / 2) / view.s; }
function zoomBox(x0, y0, x1, y1, k, up) {
  var w = Math.max(x1 - x0, 8), h = Math.max(y1 - y0, 8);
  view.cx = (x0 + x1) / 2; view.cy = (y0 + y1) / 2; view.s = Math.min(W / w, (H * (up ? 0.26 : 0.55)) / h) * (k || 0.9); if (up) view.cy -= 0.22 * H / view.s; draw();
}
function fit() {
  if (!pkg || !pkg.parcels.length) { view = { cx: merc(106.06, 21.18)[0], cy: merc(106.06, 21.18)[1], s: 0.5 }; draw(); return; }
  var b = [1e18, 1e18, -1e18, -1e18]; pkg.parcels.forEach(function (p) { b[0] = Math.min(b[0], p.bb[0]); b[1] = Math.min(b[1], p.bb[1]); b[2] = Math.max(b[2], p.bb[2]); b[3] = Math.max(b[3], p.bb[3]); });
  var w = Math.max(b[2] - b[0], 8), h = Math.max(b[3] - b[1], 8);
  view.cx = (b[0] + b[2]) / 2; view.cy = (b[1] + b[3]) / 2; view.s = Math.min((W - 20) / w, (H - 260) / h); draw();
}

// ---------------------------------------------------------------- nền bản đồ (ô ảnh, tải khi có mạng, lưu đệm để dùng lại)
var SRC = {
  sat: { u: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', a: 'Ảnh: Esri World Imagery' },
  osm: { u: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', a: '© OpenStreetMap' }
};
var tiles = {}, tileN = 0;
function tile(z, x, y) {
  var k = base + '/' + z + '/' + x + '/' + y, t = tiles[k]; if (t) return t.ok ? t.img : null;
  if (tileN > 500) { tiles = {}; tileN = 0; }
  var img = new Image(); t = tiles[k] = { img: img, ok: false }; tileN++;
  img.onload = function () { t.ok = true; scheduleDraw(); };
  img.src = SRC[base].u.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  return null;
}
function drawTiles() {
  if (base === 'none' || !SRC[base]) return;
  var z = Math.max(3, Math.min(19, Math.round(Math.log(TWO * view.s / 256) / Math.LN2))), n = Math.pow(2, z), tm = TWO / n;
  var x0 = Math.floor((wx(0) + TWO / 2) / tm), x1 = Math.floor((wx(W) + TWO / 2) / tm), y0 = Math.floor((TWO / 2 - wy(0)) / tm), y1 = Math.floor((TWO / 2 - wy(H)) / tm);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 60) return;
  for (var ty = y0; ty <= y1; ty++) for (var tx2 = x0; tx2 <= x1; tx2++) {
    if (ty < 0 || ty >= n) continue; var xx = ((tx2 % n) + n) % n, img = tile(z, xx, ty); if (!img) continue;
    var sx = X(tx2 * tm - TWO / 2), sy = Y(TWO / 2 - ty * tm), sz = tm * view.s;
    g.drawImage(img, Math.floor(sx), Math.floor(sy), Math.ceil(sz) + 1, Math.ceil(sz) + 1);
  }
}

// ---------------------------------------------------------------- vẽ
var rq = 0; function scheduleDraw() { if (!rq) rq = requestAnimationFrame(function () { rq = 0; draw(); }); }
function drawCut(p) {   // phần thửa nằm trong ranh thu hồi: tô xanh dương
  g.beginPath(); p.cutm.forEach(function (rg) { rg.forEach(function (m, i) { var px = X(m[0]), py = Y(m[1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath(); });
  g.globalAlpha = 0.6; g.fillStyle = '#38bdf8'; g.fill(); g.globalAlpha = 1;
}
function drawScene() {
  g.setTransform(dpr, 0, 0, dpr, 0, 0); var cadOn = cadView && dxf; g.fillStyle = cadOn ? (ED_SET.bg === 'white' ? '#fff' : '#000') : (base === 'none' ? '#1b2128' : '#202a33'); g.fillRect(0, 0, W, H);
  if (!cadOn) drawTiles(); else if (ED_SET.cmap !== 'none' && SRC[ED_SET.cmap]) { var _b = base; base = ED_SET.cmap; try { drawTiles(); } finally { base = _b; } g.fillStyle = ED_SET.bg === 'white' ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.35)'; g.fillRect(0, 0, W, H); }
  drawDxf(); if (!cmp.on) $('attr').textContent = !cadOn && base !== 'none' && SRC[base] ? SRC[base].a : (cadOn && SRC[ED_SET.cmap] ? SRC[ED_SET.cmap].a : '');
  if (!pkg && cadOn) { drawShapes(); return; }
  if (!pkg) { if (!tool && !shapes.length) { g.fillStyle = '#9aa0b8'; g.font = '16px sans-serif'; g.textAlign = 'center'; g.fillText('Chưa có dữ liệu. Mở menu để nạp gói hoặc xem dữ liệu mẫu.', W / 2, H / 2); } drawShapes(); return; }
  var vx0 = wx(-20), vx1 = wx(W + 20), vy0 = wy(H + 20), vy1 = wy(-20);
  g.lineJoin = 'round';
  if (pkg.ranh && cutMode !== 'off') { g.setLineDash([8, 6]); g.strokeStyle = '#38bdf8'; g.lineWidth = 2.2; pkg.ranh.forEach(function (rg) { g.beginPath(); rg.pts.forEach(function (m, i) { var px = X(m[0]), py = Y(m[1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath(); g.stroke(); }); g.setLineDash([]); }
  var vis = [];
  pkg.parcels.forEach(function (p) {
    if (!lyr.parcel) return;
    if (p.bb[2] < vx0 || p.bb[0] > vx1 || p.bb[3] < vy0 || p.bb[1] > vy1) return;
    var s = stOf(p); if (!filt[s]) return; vis.push(p);
    g.beginPath(); var a = p.pts; for (var i = 0; i < a.length; i += 2) { var px = X(a[i]), py = Y(a[i + 1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath();
    var hasCut = cutMode !== 'off' && p.cutm && p.cutm.length;
    if (cadOn) { g.globalAlpha = hasCut ? 0.1 : (s > 0 ? 0.35 : 0.3); g.fillStyle = s > 0 ? COL[s] : '#38bdf8'; g.fill(); g.globalAlpha = 1; g.strokeStyle = s > 0 ? COL[s] : '#38bdf8'; g.lineWidth = 1.6; g.stroke(); if (hasCut) drawCut(p); return; }   // tô cả thửa chưa kiểm kê để thấy thửa đã dựng
    g.globalAlpha = hasCut ? 0.15 : (base === 'none' ? 0.7 : 0.5); g.fillStyle = COL[s]; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#ffffffcc'; g.lineWidth = 1.2; g.stroke(); if (hasCut) drawCut(p);
  });
  drawBlds(vx0, vx1, vy0, vy1);
  if (sel && filt[stOf(sel)]) {
    g.beginPath(); var b = sel.pts; for (var j = 0; j < b.length; j += 2) { var qx = X(b[j]), qy = Y(b[j + 1]); if (j) g.lineTo(qx, qy); else g.moveTo(qx, qy); } g.closePath();
    g.fillStyle = '#facc1555'; g.fill(); g.strokeStyle = '#facc15'; g.lineWidth = 3.5; g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'middle'; var cntL = 0;
  if (!cadOn && lyr.label) vis.forEach(function (p) {
    var w = (p.bb[2] - p.bb[0]) * view.s, h = (p.bb[3] - p.bb[1]) * view.s, m = Math.min(w, h); if (m < 26 || cntL > 400) return; cntL++;
    var px = X(p.c[0]), py = Y(p.c[1]); g.font = 'bold 12px -apple-system,sans-serif'; g.lineWidth = 3; g.strokeStyle = '#000b'; g.fillStyle = '#fff';
    g.strokeText(p.thua || p.id, px, py); g.fillText(p.thua || p.id, px, py);
    var ow = ownerOf(p); if (m > 70 && ow) { g.font = '11px -apple-system,sans-serif'; var o = ow.length > 22 ? ow.slice(0, 21) + '…' : ow; g.strokeText(o, px, py + 15); g.fillStyle = '#e5e7eb'; g.fillText(o, px, py + 15); }
  });
  // ghim vướng mắc
  if (lyr.pins) pins.forEach(function (q) {
    var m = merc(q.lon, q.lat), px = X(m[0]), py = Y(m[1]); if (px < -20 || px > W + 20 || py < -30 || py > H + 20) return;
    g.fillStyle = q === selPin ? '#facc15' : '#ef4444'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(px, py); g.bezierCurveTo(px - 15, py - 14, px - 11, py - 32, px, py - 32); g.bezierCurveTo(px + 11, py - 32, px + 15, py - 14, px, py); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(px, py - 21, 4, 0, 7); g.fill();
  });
  drawShapes();
  // vị trí GPS
  if (me) {
    var mm = merc(me.lon, me.lat), mx = X(mm[0]), my = Y(mm[1]), ar = Math.max(8, me.acc * view.s);
    g.fillStyle = '#3b82f633'; g.strokeStyle = '#3b82f6'; g.lineWidth = 1; g.beginPath(); g.arc(mx, my, ar, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#2563eb'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(mx, my, 8, 0, 7); g.fill(); g.stroke();
  }
}



// ---------------------------------------------------------------- lớp nhà (Microsoft Building Footprints / OpenStreetMap)
var bldItems = [];
function bldAdd(items, src) {   // bổ sung (không ghi đè), bỏ nhà trùng
  var seen = {}, all = []; bldItems.concat(items).forEach(function (f) { var k = f[0] + ',' + f[1] + ',' + f.length; if (!seen[k]) { seen[k] = 1; all.push(f); } });
  var add = all.length - bldItems.length; bldSet(all, bldSrc && bldSrc.indexOf(src) < 0 ? bldSrc + ' + ' + src : (bldSrc || src)); return add;
}
function bldSet(items, src, quiet) {
  bldItems = items;   // items: [[lon,lat,lon,lat,...]] (vòng ngoài, không lặp điểm đầu)
  blds = []; bldSrc = src || '';
  items.forEach(function (f) {
    var n = f.length / 2; if (n < 3) return; var a = new Float64Array(n * 2), x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18, i;
    for (i = 0; i < n; i++) { var m = merc(f[2 * i], f[2 * i + 1]); a[2 * i] = m[0]; a[2 * i + 1] = m[1]; x0 = Math.min(x0, m[0]); x1 = Math.max(x1, m[0]); y0 = Math.min(y0, m[1]); y1 = Math.max(y1, m[1]); }
    var A = 0, cx = 0, cy = 0; for (i = 0; i < n; i++) { var k = (i + 1) % n, ax = a[2 * i] - x0, ay = a[2 * i + 1] - y0, bx = a[2 * k] - x0, by = a[2 * k + 1] - y0, cr = ax * by - bx * ay; A += cr; cx += (ax + bx) * cr; cy += (ay + by) * cr; }
    var c = Math.abs(A) > 1e-9 ? [x0 + cx / (3 * A), y0 + cy / (3 * A)] : [(x0 + x1) / 2, (y0 + y1) / 2], lat = f[1] * Math.PI / 180, co = Math.cos(lat);
    blds.push({ a: a, bb: [x0, y0, x1, y1], c: c, ar: Math.abs(A) / 2 * co * co, co2: co * co });
  });
  if (pkg) pkg.parcels.forEach(function (p) { delete p._bs; });
  if (!quiet) kvSet('bld', blds.length ? { items: items, src: bldSrc } : null);
}
function drawBlds(vx0, vx1, vy0, vy1) {
  if (!bldOn || !blds.length) return;
  g.lineWidth = 1; g.strokeStyle = '#fde047'; g.fillStyle = 'rgba(180,83,9,0.55)';
  var small = view.s < 0.15; g.beginPath();
  for (var i = 0; i < blds.length; i++) {
    var b = blds[i]; if (b.bb[2] < vx0 || b.bb[0] > vx1 || b.bb[3] < vy0 || b.bb[1] > vy1) continue;
    if (small && (b.bb[2] - b.bb[0]) * view.s < 1.5) { g.rect(X(b.c[0]), Y(b.c[1]), 1.5, 1.5); continue; }
    var a = b.a; for (var j = 0; j < a.length; j += 2) { var px = X(a[j]), py = Y(a[j + 1]); if (j) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath();
  }
  g.fill(); g.stroke();
}
function bStat(p) {
  if (!blds.length) return null; if (p._bs) return p._bs;
  var ox = p.bb[0], oy = p.bb[1], P = [], a = p.pts, i; for (i = 0; i < a.length; i += 2) P.push([a[i] - ox, a[i + 1] - oy]);
  var pieces = (p.cutm || []).map(function (rg) { return rg.map(function (c) { return [c[0] - ox, c[1] - oy]; }); });
  var st = { n: 0, area: 0, nc: 0, areaC: 0, list: [] };
  blds.forEach(function (b) {
    if (b.bb[2] < p.bb[0] || b.bb[0] > p.bb[2] || b.bb[3] < p.bb[1] || b.bb[1] > p.bb[3]) return;
    var B = []; for (var j = 0; j < b.a.length; j += 2) B.push([b.a[j] - ox, b.a[j + 1] - oy]);
    var ia = interArea(B, P) * b.co2; if (ia < 0.5) return;
    var ic = 0; pieces.forEach(function (pc) { if (pc.length > 2) ic += interArea(B, pc) * b.co2; });
    if (pip(p, b.c[0], b.c[1])) st.n++;
    st.area += ia; st.areaC += ic; if (ic > 1) st.nc++;
    st.list.push({ ar: b.ar, ia: ia, ic: ic });
  });
  return (p._bs = st);
}
function bldSheet(p) {
  if (!blds.length) return '';
  var s = bStat(p), h = '<div class="kv"><div><small>Nhà trong thửa (đếm theo tâm)</small><b>' + s.n + ' nhà</b></div><div><small>DT xây dựng trong thửa</small>' + f1(s.area) + ' m²' + (p.dtNhan ? ' (' + Math.round(s.area / (p.dtNhan) * 100) + '%)' : '') + '</div>';
  if (p.cutm && p.cutm.length) h += '<div><small>Nhà vướng thu hồi</small><b>' + s.nc + ' nhà</b></div><div><small>DT nhà trong phần thu hồi</small>' + f1(s.areaC) + ' m²</div>';
  return h + '</div><div class="sub" style="font-size:11px">Nhà lấy từ ' + esc(bldSrc || 'dữ liệu nạp vào') + ' – là dữ liệu ước lượng từ ảnh, cần đối chiếu hiện trường.</div>';
}
function ringsOfGeom(gm, out) {
  if (!gm) return; var t = gm.type, c = gm.coordinates;
  if (t === 'Polygon') { if (c && c[0]) out.push(c[0]); }
  else if (t === 'MultiPolygon') (c || []).forEach(function (pl) { if (pl && pl[0]) out.push(pl[0]); });
  else if (t === 'GeometryCollection') (gm.geometries || []).forEach(function (q) { ringsOfGeom(q, out); });
}
function flatRing(r) {
  var n = r.length; if (n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1]) n--; if (n < 3) return null;
  var f = []; for (var i = 0; i < n; i++) { f.push(Math.round(r[i][0] * 1e7) / 1e7, Math.round(r[i][1] * 1e7) / 1e7); } return f;
}
var bldPend = null;
function bframeStart() {
  closeDlg(); tool = { mode: 'bframe', pts: [], color: lastColor }; sel = null; selPin = null; selShape = null; hideSheet();
  $('mbar').classList.remove('hide'); document.body.classList.add('tl', 'tsplit'); $('tSave').textContent = 'Chọn file nhà';
  Array.prototype.forEach.call($('mbar').querySelectorAll('[data-m]'), function (b) { b.classList.remove('on'); }); toolHud(); draw();
}
function bframeDone() {
  var d = derive(); if (tool.pts.length < 2 || d.length < 4) { toast('Chạm đủ 2 góc của khung'); return; }
  var xs = d.map(function (c) { return c[0]; }), ys = d.map(function (c) { return c[1]; });
  bldPend = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
  toolStop(); $('fBld').click();
}
function bldBound() {
  if (bldPend) { var bp = bldPend; bldPend = null; return bp; }   // khung lọc (lon/lat): vùng gói thửa + 500 m; chưa có gói thì khung nhìn ±2 km
  var x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  if (pkg && pkg.parcels.length) pkg.parcels.forEach(function (p) { x0 = Math.min(x0, p.bb[0]); x1 = Math.max(x1, p.bb[2]); y0 = Math.min(y0, p.bb[1]); y1 = Math.max(y1, p.bb[3]); });
  else { x0 = view.cx - 2000; x1 = view.cx + 2000; y0 = view.cy - 2000; y1 = view.cy + 2000; }
  var a = unmerc(x0 - 500, y0 - 500), b = unmerc(x1 + 500, y1 + 500); return [a[0], a[1], b[0], b[1]];
}
function bldRead(f, bound, prog) {   // đọc .geojson / .geojsonl / .json / .gz (từng đoạn, lọc theo khung ngay khi đọc)
  var items = [], total = 0, tail = '', MAXN = 300000;
  var inb = function (f2) { var lx = 0, ly = 0, n = f2.length / 2; for (var i = 0; i < n; i++) { lx += f2[2 * i]; ly += f2[2 * i + 1]; } lx /= n; ly /= n; return lx >= bound[0] && lx <= bound[2] && ly >= bound[1] && ly <= bound[3]; };
  var addFeat = function (ft) { total++; var rs = []; ringsOfGeom(ft && (ft.geometry || ft), rs); rs.forEach(function (r) { var f2 = flatRing(r); if (f2 && inb(f2) && items.length < MAXN) items.push(f2); }); };
  var line = function (ln) { ln = ln.trim(); if (!ln) return; if (ln.charAt(ln.length - 1) === ',') ln = ln.slice(0, -1); if (ln.charAt(0) !== '{') return; try { var o = JSON.parse(ln); if (o.type === 'FeatureCollection') (o.features || []).forEach(addFeat); else addFeat(o); } catch (e) { } };
  var gz = /\.gz$/i.test(f.name);
  return f.slice(0, 2).arrayBuffer().then(function (ab) {
    var u = new Uint8Array(ab); gz = gz || (u[0] === 0x1f && u[1] === 0x8b);
    if (gz && typeof DecompressionStream === 'undefined') throw new Error('Trình duyệt chưa giải nén được .gz – hãy giải nén file trên máy tính rồi nạp lại');
    var st = f.stream(); if (gz) st = st.pipeThrough(new DecompressionStream('gzip'));
    var rd = st.getReader(), dec = new TextDecoder(), first = true, whole = false, buf = '';
    var step = function () {
      return rd.read().then(function (r) {
        if (r.done) { if (whole) { try { var o = JSON.parse(buf); (o.features || [o]).forEach(addFeat); } catch (e) { throw new Error('File GeoJSON không đọc được'); } } else line(tail); return; }
        var t = dec.decode(r.value, { stream: true });
        if (first) { first = false; var h = t.slice(0, 400); whole = /^\s*\{/.test(h) && /"features"\s*:\s*\[/.test(h) && !/\n\s*\{\s*"type"\s*:\s*"Feature"/.test(t.slice(0, 20000)); }
        if (whole) buf += t; else { t = tail + t; var ls = t.split('\n'); tail = ls.pop(); ls.forEach(line); }
        if (prog) prog(items.length, total); return step();
      });
    };
    return step();
  }).then(function () { return { items: items, total: total }; });
}
function bldDialog() {
  var h = '<h3>Lớp nhà</h3><p style="font-size:13px">' + (blds.length ? 'Đang có <b>' + blds.length + '</b> nhà' + (bldSrc ? ' · ' + esc(bldSrc) : '') + '.' : 'Chưa có dữ liệu nhà.') + ' Nhà là dữ liệu ước lượng từ ảnh/bản đồ cộng đồng (không phải hiện trạng pháp lý) – chỉ dùng để tham khảo và đối chiếu hiện trường.</p>';
  h += '<label style="display:block;padding:6px 0"><input type="checkbox" id="bOn"' + (bldOn ? ' checked' : '') + '> Hiện lớp nhà trên bản đồ</label>';
  h += '<button id="bFrame" class="pri">Chọn khung trên bản vẽ → nạp nhà trong khung</button><button id="bFile">Nạp file (theo vùng gói thửa)</button><button id="bOsm">Tải nhà từ OpenStreetMap (khung nhìn hiện tại)</button>';
  if (blds.length) h += '<button id="bCsv">Thống kê nhà theo thửa (CSV)</button><button id="bDel" class="warn">Xóa lớp nhà</button>';
  h += '<button id="bNo" class="pri">Đóng</button><p style="font-size:11px;color:#9aa0b8">Microsoft Global ML Building Footprints: tải ô (tile) tỉnh/huyện từ GitHub microsoft/GlobalMLBuildingFootprints. App chỉ giữ nhà nằm trong vùng gói thửa (+500 m) để nhẹ máy. Khuyên dùng "Chọn khung trên bản vẽ": chạm 2 góc khung, chỉ nhà trong khung được thêm vào (có thể làm nhiều khung, nhà được bổ sung dần).</p>';
  dialog(h);
  $('bNo').onclick = closeDlg; $('bOn').onchange = function () { bldOn = this.checked; draw(); };
  $('bFile').onclick = function () { bldPend = null; $('fBld').click(); };
  $('bFrame').onclick = bframeStart;
  $('bOsm').onclick = bldOsm;
  if ($('bCsv')) $('bCsv').onclick = bldCsv;
  if ($('bDel')) $('bDel').onclick = function () { if (confirm('Xóa lớp nhà khỏi dự án này?')) { bldSet([], ''); closeDlg(); draw(); if (sel) showSheet(); } };
}
function bldFinish(items, src, total) {
  if (!items.length) { dialog('<h3>Lớp nhà</h3><p style="font-size:13px">Không có nhà nào nằm trong vùng gói thửa (đã đọc ' + total + ' đối tượng). Kiểm tra: file có đúng khu vực (tile) không, và đã nạp gói thửa chưa.</p><button id="bNo" class="pri">Đóng</button>'); $('bNo').onclick = closeDlg; return; }
  var add = bldAdd(items, src); bldOn = true; closeDlg(); draw(); if (sel) showSheet(); toast('Đã bổ sung ' + add + ' nhà (tổng ' + blds.length + ')');
}
$('fBld').onchange = function () {
  var f = this.files && this.files[0]; this.value = ''; if (!f) return;
  var bound = bldBound(); dialog('<h3>Đang đọc file nhà…</h3><p id="bPr" style="font-size:13px">0</p>');
  bldRead(f, bound, function (n, t) { var e = $('bPr'); if (e) e.textContent = 'Đã đọc ' + t + ' đối tượng · giữ ' + n + ' nhà'; })
    .then(function (r) { bldFinish(r.items, 'file ' + f.name, r.total); })
    .catch(function (e) { dialog('<h3>Lớp nhà</h3><p style="font-size:13px">Không đọc được: ' + esc(e.message || e) + '</p><button id="bNo" class="pri">Đóng</button>'); $('bNo').onclick = closeDlg; });
};
function bldOsm() {
  var a = unmerc(wx(0), wy(H)), b = unmerc(wx(W), wy(0));   // [lon0,lat0] góc dưới trái; [lon1,lat1] góc trên phải
  if (b[0] - a[0] > 0.03 || b[1] - a[1] > 0.03) { toast('Khung nhìn quá rộng – hãy phóng to hơn (≤ ~3 km)'); return; }
  dialog('<h3>Đang tải nhà từ OpenStreetMap…</h3>');
  var q = '[out:json][timeout:30];way["building"](' + a[1] + ',' + a[0] + ',' + b[1] + ',' + b[0] + ');out geom;';
  fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    .then(function (r) { if (!r.ok) throw new Error('Máy chủ trả lỗi ' + r.status); return r.json(); })
    .then(function (j) {
      var items = []; (j.elements || []).forEach(function (e) { if (e.type !== 'way' || !e.geometry) return; var r = e.geometry.map(function (p) { return [p.lon, p.lat]; }), f2 = flatRing(r); if (f2) items.push(f2); });
      if (!items.length) { toast('OpenStreetMap chưa có nhà trong khung nhìn này'); closeDlg(); return; }
      bldFinish(items, 'OpenStreetMap (khung nhìn ' + new Date().toISOString().slice(0, 10) + ')', items.length);
    })
    .catch(function (e) { dialog('<h3>Lớp nhà</h3><p style="font-size:13px">Không tải được từ OpenStreetMap (' + esc(e.message || e) + '). Cần có mạng; có thể thử lại sau.</p><button id="bNo" class="pri">Đóng</button>'); $('bNo').onclick = closeDlg; });
}
function bldCsv() {
  if (!pkg) { toast('Chưa có gói thửa'); return; }
  var t = '\ufeffTờ,Thửa,DT nhãn (m2),Thu hồi (m2),Số nhà (tâm trong thửa),DT nhà trong thửa (m2),Số nhà vướng thu hồi,DT nhà trong thu hồi (m2)\r\n';
  pkg.parcels.forEach(function (p) { var s = bStat(p); if (!s || !s.list.length) return; t += [p.to || '', p.thua || p.id, f1(p.dtNhan), f1(p.dtThuHoi), s.n, f1(s.area), s.nc, f1(s.areaC)].join(',') + '\r\n'; });
  saveBlob(new Blob([t], { type: 'text/csv' }), 'nha_theo_thua.csv');
}
$('mBld').onclick = function () { $('menu').classList.add('hide'); bldDialog(); };

// ---------------------------------------------------------------- so sánh bản đồ (thanh trượt)
var CMPV = { sat: 'Ảnh vệ tinh', osm: 'Bản đồ nền', cad: 'Bản vẽ CAD', cad2: 'Bản vẽ thứ hai', before: 'Chưa thu hồi', after: 'Đã thu hồi' };
function cmpCfg(v) {
  var cfg = { base: base, cad: cadView, dxf: dxf, pkg: pkg, cut: 'on' };
  if (v === 'sat' || v === 'osm' || v.indexOf('wb:') === 0) { cfg.base = v; cfg.cad = false; }
  else if (v === 'cad') { cfg.cad = true; }
  else if (v === 'cad2') { cfg.cad = true; cfg.dxf = dxf2; cfg.pkg = null; }
  else if (v === 'before') { cfg.cut = 'off'; if (cfg.base === 'none') cfg.base = 'sat'; cfg.cad = false; }
  else if (v === 'after') { cfg.cut = 'on'; if (cfg.base === 'none') cfg.base = 'sat'; cfg.cad = false; }
  if (cfg.cad && !cfg.dxf) cfg.cad = false;
  return cfg;
}
function withCfg(cfg, fn) {
  var b0 = base, c0 = cadView, d0 = dxf, p0 = pkg, m0 = cutMode;
  base = cfg.base; cadView = cfg.cad; dxf = cfg.dxf; pkg = cfg.pkg; cutMode = cfg.cut;
  try { fn(); } finally { base = b0; cadView = c0; dxf = d0; pkg = p0; cutMode = m0; }
}
function draw() {
  if (!cmp.on) { drawScene(); return; }
  if (cmp.mode === 'change') { drawChangeMode(); return; }
  if (cmp.mode === 'pdiff') { drawPdiffMode(); return; }
  var split = cmp.mode === 'split', x = split ? Math.round(W / 2) : Math.round(cmp.pos * W), ca = cmpCfg(cmp.A), cb = cmpCfg(cmp.B), cx0 = view.cx, sh = split ? (W / 4) / view.s : 0;
  var part = function (cfg, x0, x1, dcx) {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.rect(x0 * dpr, 0, (x1 - x0) * dpr, H * dpr); g.clip(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.cx = cx0 + dcx; try { withCfg(cfg, drawScene); } finally { view.cx = cx0; } g.restore();
  };
  part(ca, 0, x, sh); part(cb, x, W, -sh);   // chia đôi: mỗi bên đặt tâm bản đồ vào giữa nửa màn hình của nó
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#fff'; g.fillRect(x - 1, 0, 2, H);
  var at = function (c) { return !c.cad && c.base !== 'none' && SRC[c.base] ? SRC[c.base].a : ''; }, tx = [at(ca), at(cb)].filter(function (v, i, a) { return v && a.indexOf(v) === i; });
  $('attr').textContent = tx.join(' · ');
  var bar = $('cmpBar'); bar.style.left = (x - 22) + 'px'; bar.classList.toggle('hide', split);
  $('cmpL').textContent = CMPV[cmp.A]; $('cmpR').textContent = CMPV[cmp.B]; $('cmpL').style.maxWidth = Math.max(40, x - 16) + 'px'; $('cmpR').style.maxWidth = Math.max(40, W - x - 16) + 'px';
}
// ---- phát hiện thay đổi giữa hai bản vẽ: nét có ở bản vẽ 1 mà không có ở bản vẽ 2 (đỏ) và ngược lại (xanh lá)
function segsOf(d) {
  var out = []; if (!d) return out;
  Object.keys(d.layers).forEach(function (k) { var ly = d.layers[k]; if (!ly.on) return; ly.L.forEach(function (o) { for (var i = 0; i + 3 < o.p.length; i += 2) out.push(o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3]); }); });
  return out;
}
function diffSegs(A, B, tol) {   // trả về các đoạn của A không có đoạn trùng trong B
  var cell = 4 * tol, grid = {}, key = function (x, y) { return Math.floor(x / cell) + ',' + Math.floor(y / cell); };
  for (var i = 0; i < B.length; i += 4) { var k = key((B[i] + B[i + 2]) / 2, (B[i + 1] + B[i + 3]) / 2); (grid[k] = grid[k] || []).push(i); }
  var near = function (a, b, c, d) { return Math.abs(a - c) < tol && Math.abs(b - d) < tol; }, res = [];
  for (var j = 0; j < A.length; j += 4) {
    var mx = (A[j] + A[j + 2]) / 2, my = (A[j + 1] + A[j + 3]) / 2, cx = Math.floor(mx / cell), cy = Math.floor(my / cell), hit = false;
    for (var dx = -1; dx <= 1 && !hit; dx++) for (var dy = -1; dy <= 1 && !hit; dy++) {
      var arr = grid[(cx + dx) + ',' + (cy + dy)]; if (!arr) continue;
      for (var q = 0; q < arr.length; q++) { var b = arr[q]; if ((near(A[j], A[j + 1], B[b], B[b + 1]) && near(A[j + 2], A[j + 3], B[b + 2], B[b + 3])) || (near(A[j], A[j + 1], B[b + 2], B[b + 3]) && near(A[j + 2], A[j + 3], B[b], B[b + 1]))) { hit = true; break; } }
    }
    if (!hit) res.push(A[j], A[j + 1], A[j + 2], A[j + 3]);
  }
  return res;
}
function computeChange() {
  if (!dxf || !dxf2) { chg = null; return; }
  var tol = 0.4 * 1.07, A = segsOf(dxf), B = segsOf(dxf2);
  chg = { rem: diffSegs(A, B, tol), add: diffSegs(B, A, tol), nA: A.length / 4, nB: B.length / 4 };
  $('cmpInfo').textContent = 'Bỏ (đỏ): ' + (chg.rem.length / 4) + ' đoạn · Thêm (xanh): ' + (chg.add.length / 4) + ' đoạn · tổng ' + chg.nA + ' / ' + chg.nB + ' đoạn';
}
function drawChangeMode() {
  withCfg({ base: base, cad: !!dxf, dxf: dxf, pkg: null, cut: 'on' }, drawScene);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); $('attr').textContent = '';
  if (!chg) { g.fillStyle = '#ffd24a'; g.font = '14px sans-serif'; g.textAlign = 'center'; g.fillText(dxf2 ? 'Đang so sánh…' : 'Chọn bản vẽ thứ hai để phát hiện thay đổi', W / 2, 90); g.textAlign = 'left'; return; }
  var vx0 = wx(-10), vx1 = wx(W + 10), vy0 = wy(H + 10), vy1 = wy(-10);
  var paint = function (arr, col) {
    g.strokeStyle = col; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath();
    for (var i = 0; i < arr.length; i += 4) {
      var a = arr[i], b = arr[i + 1], c = arr[i + 2], d = arr[i + 3];
      if (Math.max(a, c) < vx0 || Math.min(a, c) > vx1 || Math.max(b, d) < vy0 || Math.min(b, d) > vy1) continue;
      g.moveTo(X(a), Y(b)); g.lineTo(X(c), Y(d));
    }
    g.stroke();
  };
  paint(chg.rem, '#ff3b3b'); paint(chg.add, '#22e06b'); g.lineWidth = 1;
}

// ---- so sánh từng thửa giữa hai gói (số thửa, diện tích, loại đất, chủ, hình dạng)
var PD_COL = { add: '#22e06b', del: '#ff3b3b', chg: '#ffb020' };
var PD_TXT = { add: 'Thêm mới', del: 'Bị bỏ', chg: 'Thay đổi' };
function pdKey(p) { return String(p.to || '') + '/' + String(p.thua || p.id || ''); }
function pdNum(a, b, tol) { a = +a || 0; b = +b || 0; return Math.abs(a - b) > tol; }
function pdArea(p) { var a = p.pts, n = a.length / 2, A = 0; for (var i = 0; i < n; i++) { var j = (i + 1) % n; A += a[2 * i] * a[2 * j + 1] - a[2 * j] * a[2 * i + 1]; } return Math.abs(A) / 2 / 1.15; }
function pdiffCompute(pkgB) {
  var mapB = {}; var B = (pkgB.parcels || []).filter(function (q) { return q.pts && q.pts.length >= 6; }); B.forEach(function (q) { if (!mapB[pdKey(q)]) mapB[pdKey(q)] = q; });
  var A = (pkg.parcels || []).filter(function (q) { return q.pts && q.pts.length >= 6; }), seen = {}, rows = [];
  A.forEach(function (a) {
    var k = pdKey(a); if (seen[k]) return; seen[k] = 1; var b = mapB[k];
    if (!b) { rows.push({ k: k, t: 'del', a: a, b: null, d: ['Không còn trong gói mới'] }); return; }
    var d = [];
    if (pdNum(a.dtNhan, b.dtNhan, 0.05)) d.push('DT nhãn ' + f1(+a.dtNhan || 0) + ' → ' + f1(+b.dtNhan || 0) + ' m²');
    if (pdNum(a.dtThuHoi, b.dtThuHoi, 0.05)) d.push('DT thu hồi ' + f1(+a.dtThuHoi || 0) + ' → ' + f1(+b.dtThuHoi || 0) + ' m²');
    if (pdNum(a.dtConLai, b.dtConLai, 0.05)) d.push('DT còn lại ' + f1(+a.dtConLai || 0) + ' → ' + f1(+b.dtConLai || 0) + ' m²');
    if (String(a.loai || '') !== String(b.loai || '')) d.push('Loại đất ' + (a.loai || '(trống)') + ' → ' + (b.loai || '(trống)'));
    if (String(a.owner || '').trim() !== String(b.owner || '').trim()) d.push('Chủ sử dụng đổi');
    var ga = pdArea(a), gb = pdArea(b), sh = Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]) / 1.07;
    if (Math.abs(ga - gb) > Math.max(0.5, 0.005 * ga) || sh > 0.5) d.push('Hình dạng đổi: ' + f1(ga) + ' → ' + f1(gb) + ' m² (hình học)' + (sh > 0.5 ? ', lệch tâm ' + f1(sh) + ' m' : ''));
    if (d.length) rows.push({ k: k, t: 'chg', a: a, b: b, d: d });
    delete mapB[k];
  });
  Object.keys(mapB).forEach(function (k) { rows.push({ k: k, t: 'add', a: null, b: mapB[k], d: ['Chỉ có trong gói mới'] }); });
  var ord = { chg: 0, del: 1, add: 2 }; rows.sort(function (x, y) { return ord[x.t] - ord[y.t] || (x.k < y.k ? -1 : 1); });
  return { rows: rows, nA: A.length, nB: B.length, nameB: pkgB.name || 'gói so sánh' };
}
function pdiffSummary() {
  var n = { add: 0, del: 0, chg: 0 }; pdiff.rows.forEach(function (r) { n[r.t]++; });
  $('cmpInfo').innerHTML = 'Gói cũ ' + pdiff.nA + ' thửa · gói mới ' + pdiff.nB + ' thửa<br><b style="color:' + PD_COL.chg + '">Đổi ' + n.chg + '</b> · <b style="color:' + PD_COL.del + '">Bỏ ' + n.del + '</b> · <b style="color:' + PD_COL.add + '">Thêm ' + n.add + '</b> <button id="cmpList" style="margin-left:6px;padding:4px 10px;border-radius:8px;border:0;background:#7c5cff;color:#fff">Danh sách</button>';
  $('cmpList').onclick = pdiffList;
}
function pdiffList() {
  if (!pdiff) return; var rows = pdiff.rows, h = '<h3>So sánh hai gói: ' + rows.length + ' khác biệt</h3><p style="font-size:12px;color:#9aa0b8">Gói đang mở (cũ) so với «' + esc(pdiff.nameB) + '» (mới). Bấm dòng để xem vị trí.</p><div style="max-height:52vh;overflow:auto">';
  rows.slice(0, 400).forEach(function (r, i) { h += '<div data-pd="' + i + '" style="padding:6px 4px;border-bottom:1px solid #2a2650"><b style="color:' + PD_COL[r.t] + '">' + PD_TXT[r.t] + '</b> <b>' + esc(r.k) + '</b><br><small>' + r.d.map(esc).join('<br>') + '</small></div>'; });
  if (!rows.length) h += '<p>Hai gói giống nhau.</p>';
  dialog(h + '</div><button id="pdCsv">Xuất danh sách (CSV)</button><button id="pdNo" class="pri">Đóng</button>'); $('pdNo').onclick = closeDlg;
  $('pdCsv').onclick = function () { var t = '\ufeffLoại,Tờ/Thửa,Chi tiết\r\n'; rows.forEach(function (r) { t += [PD_TXT[r.t], r.k, '"' + r.d.join('; ').replace(/"/g, '""') + '"'].join(',') + '\r\n'; }); var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' })); a.download = 'khac_biet_hai_goi.csv'; document.body.appendChild(a); a.click(); a.remove(); };
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-pd]'), function (el) { el.onclick = function () { var r = rows[+el.getAttribute('data-pd')], p = r.a || r.b, b = p.bb; closeDlg(); zoomBox(b[0], b[1], b[2], b[3], 0.5, true); draw(); }; });
}
function drawPdiffMode() {
  withCfg({ base: base, cad: cadView, dxf: dxf, pkg: pkg, cut: 'off' }, drawScene);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); $('attr').textContent = '';
  if (!pdiff) { g.fillStyle = '#ffd24a'; g.font = '14px sans-serif'; g.textAlign = 'center'; g.fillText('Chọn file gói thứ hai để so sánh từng thửa', W / 2, 90); g.textAlign = 'left'; return; }
  var vx0 = wx(-10), vx1 = wx(W + 10), vy0 = wy(H + 10), vy1 = wy(-10);
  pdiff.rows.forEach(function (r) {
    var p = r.b && r.t === 'add' ? r.b : r.a, bb = p.bb; if (bb[2] < vx0 || bb[0] > vx1 || bb[3] < vy0 || bb[1] > vy1) return;
    var path = function (q) { g.beginPath(); for (var i = 0; i < q.pts.length; i += 2) { var px = X(q.pts[i]), py = Y(q.pts[i + 1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.closePath(); };
    path(p); g.globalAlpha = 0.45; g.fillStyle = PD_COL[r.t]; g.fill(); g.globalAlpha = 1; g.strokeStyle = PD_COL[r.t]; g.lineWidth = 2.2; g.stroke();
    if (r.t === 'chg' && r.b) { path(r.b); g.setLineDash([6, 4]); g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); }
    if (view.s > 2.5) { g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.fillText(r.k, X(p.c[0]), Y(p.c[1])); g.textAlign = 'left'; }
  });
  g.lineWidth = 1;
}
function pdiffLoad(j) {
  if (!j || j.kind !== 'gpmb-package' || !Array.isArray(j.parcels)) throw new Error('không phải gói dữ liệu GPMB');
  j.parcels.forEach(function (q) { q.id = String(q.id); prep(q); });
  pdiff = pdiffCompute(j); pdiffSummary(); draw(); pdiffList();
}
$('fPkg2').onchange = function () {
  var f = this.files && this.files[0]; this.value = ''; if (!f) return; var rd = new FileReader();
  rd.onload = function () { try { pdiffLoad(JSON.parse(rd.result)); } catch (e) { toast('Không so sánh được: ' + e.message); } };
  rd.readAsText(f, 'utf-8');
};
function cmpStart() {
  if (!pkg && !dxf) { toast('Chưa có dữ liệu để so sánh'); return; }
  cmp.on = true; document.body.classList.add('cmp'); $('cmpPanel').classList.remove('hide'); applyCmpMode(); fillCmpSel(); draw();
}
function applyCmpMode() {
  $('cmpMode').value = cmp.mode; var m = cmp.mode, ch = m === 'change' || m === 'pdiff'; $('cmpBar').classList.toggle('hide', m !== 'swipe'); $('cmpSelA').classList.toggle('hide', ch); $('cmpSelB').classList.toggle('hide', ch); $('cmpSwap').classList.toggle('hide', ch); $('cmpInfo').classList.toggle('hide', !ch);
  document.body.classList.toggle('cmp', !ch && cmp.on);
  if (m === 'change') { $('cmpInfo').textContent = dxf2 ? '' : 'Chọn file bản vẽ thứ hai…'; if (!dxf2) { cmp.second = 'B'; $('fDxf2').click(); } else computeChange(); }
  else if (m === 'pdiff') { if (!pkg) { $('cmpInfo').textContent = 'Cần mở một gói thửa trước.'; } else if (!pdiff) { $('cmpInfo').textContent = 'Chọn file gói thứ hai (.json)…'; $('fPkg2').click(); } else pdiffSummary(); }
}
function cmpStop() { cmp.on = false; chg = null; pdiff = null; document.body.classList.remove('cmp'); $('cmpBar').classList.add('hide'); $('cmpPanel').classList.add('hide'); draw(); }

// ---------------------------------------------------------------- ảnh vệ tinh lưu trữ theo ngày (Esri World Imagery Wayback)
var WBCFG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json', wbList = null;
function wbLoad() {
  if (wbList) return Promise.resolve(wbList);
  return fetch(WBCFG).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
    var a = Object.keys(j).map(function (k) {
      var it = j[k] || {}, m = /(\d{4}-\d{2}-\d{2})/.exec(String(it.itemTitle || it.releaseDateLabel || '')), d = m ? m[1] : (it.releaseDatetime ? new Date(+it.releaseDatetime).toISOString().slice(0, 10) : '');
      var u = String(it.itemURL || '').replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}').replace('{releaseNum}', k);
      if (u.indexOf('{z}') < 0) u = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/' + k + '/{z}/{y}/{x}';
      return { k: k, d: d, u: u };
    }).filter(function (e) { return e.d; }).sort(function (x, y) { return x.d < y.d ? 1 : x.d > y.d ? -1 : 0; });
    if (!a.length) throw new Error('danh sách rỗng'); wbList = a; return a;
  });
}
function wbUse(e, which) {
  var key = 'wb:' + e.k; SRC[key] = { u: e.u, a: 'Ảnh: Esri Wayback ' + e.d }; CMPV[key] = 'Ảnh vệ tinh ' + e.d;
  cmp[which] = key; fillCmpSel(); draw();
}
function wbDialog(which) {
  dialog('<h3>Ảnh vệ tinh theo ngày</h3><p id="wbMsg" style="font-size:13px">Đang tải danh sách các lần chụp (cần có mạng)…</p>');
  wbLoad().then(function (a) {
    var seen = {}, opts = a.filter(function (e) { if (seen[e.d]) return false; seen[e.d] = 1; return true; });
    var h = '<h3>Ảnh vệ tinh theo ngày</h3><p style="font-size:13px">Chọn ngày phát hành ảnh lưu trữ. Nhiều bản phát hành có thể giống nhau tại khu vực của bạn – thử các ngày cách nhau vài tháng đến vài năm. Ngày là ngày phát hành, không phải ngày chụp.</p><select id="wbSel" style="width:100%;font-size:16px;padding:8px">';
    opts.forEach(function (e) { h += '<option value="' + e.k + '">' + e.d + '</option>'; });
    h += '</select><button id="wbOk" class="pri">Dùng ảnh này</button><button id="wbNo">Hủy</button>';
    dialog(h); $('wbNo').onclick = function () { closeDlg(); fillCmpSel(); };
    $('wbOk').onclick = function () { var k = $('wbSel').value, e = a.filter(function (x) { return x.k === k; })[0]; closeDlg(); wbUse(e, which); };
  }).catch(function (e) {
    dialog('<h3>Ảnh vệ tinh theo ngày</h3><p style="font-size:13px">Không tải được danh sách (' + esc(e.message || e) + '). Cần có mạng và nguồn Esri Wayback truy cập được.</p><button id="wbNo" class="pri">Đóng</button>'); $('wbNo').onclick = function () { closeDlg(); fillCmpSel(); };
  });
}
function fillCmpSel() {
  ['cmpSelA', 'cmpSelB'].forEach(function (id, i) {
    var el = $(id), cur = i ? cmp.B : cmp.A; el.innerHTML = '';
    Object.keys(CMPV).forEach(function (k) { if (k === 'wbpick') return; var o = document.createElement('option'); o.value = k; o.textContent = CMPV[k] + ((k === 'cad' && !dxf) || (k === 'cad2' && !dxf2) ? ' (chưa có)' : '') + ((k === 'before' || k === 'after') && !(pkg && pkg.parcels) ? ' (chưa có thửa)' : ''); el.appendChild(o); });
    var o2 = document.createElement('option'); o2.value = 'wbpick'; o2.textContent = '＋ Ảnh vệ tinh lưu trữ theo ngày…'; el.appendChild(o2);
    el.value = CMPV[cur] ? cur : 'sat';
  });
}
function cmpPick(which, v) {
  if (v === 'wbpick') { wbDialog(which); return; }
  if (v === 'cad2' && !dxf2) { cmp.second = which; $('fDxf2').click(); fillCmpSel(); return; }
  if (v === 'cad' && !dxf) { toast('Chưa có bản vẽ nền. Mở DXF/DWG ở menu trước'); fillCmpSel(); return; }
  cmp[which] = v; draw();
}
$('cmpMode').value = 'swipe'; $('cmpMode').onchange = function () { cmp.mode = this.value; applyCmpMode(); draw(); };
$('cmpSelA').onchange = function () { cmpPick('A', this.value); };
$('cmpSelB').onchange = function () { cmpPick('B', this.value); };
$('cmpSwap').onclick = function () { var t = cmp.A; cmp.A = cmp.B; cmp.B = t; fillCmpSel(); draw(); };
$('cmpX').onclick = cmpStop;
$('fDxf2').onchange = function () { var f = this.files && this.files[0]; this.value = ''; if (f) dxfOpen(f, true); };
(function () {
  var bar = $('cmpBar'), drag = false;
  var mv = function (e) { if (!drag) return; cmp.pos = Math.max(0.04, Math.min(0.96, e.clientX / W)); draw(); e.preventDefault(); };
  bar.addEventListener('pointerdown', function (e) { drag = true; try { bar.setPointerCapture(e.pointerId); } catch (x) { } e.preventDefault(); });
  bar.addEventListener('pointermove', mv);
  bar.addEventListener('pointerup', function () { drag = false; }); bar.addEventListener('pointercancel', function () { drag = false; });
})();


// ---------------------------------------------------------------- đo / vẽ (khoảng cách, chu vi, diện tích)
var RE = 6371008.8, D2R = Math.PI / 180;
function hav(a, b) {
  var dLa = (b[1] - a[1]) * D2R, dLo = (b[0] - a[0]) * D2R, h = Math.pow(Math.sin(dLa / 2), 2) + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.pow(Math.sin(dLo / 2), 2);
  return 2 * RE * Math.asin(Math.min(1, Math.sqrt(h)));
}
function lenOf(ll, closed) { var t = 0; for (var i = 1; i < ll.length; i++) t += hav(ll[i - 1], ll[i]); if (closed && ll.length > 2) t += hav(ll[ll.length - 1], ll[0]); return t; }
function areaOf(ll) {
  if (ll.length < 3) return 0; var la0 = 0, lo0 = 0; ll.forEach(function (p) { la0 += p[1]; lo0 += p[0]; }); la0 /= ll.length; lo0 /= ll.length;
  var k = Math.cos(la0 * D2R), pts2 = ll.map(function (p) { return [(p[0] - lo0) * D2R * RE * k, (p[1] - la0) * D2R * RE]; }), a = 0;
  for (var i = 0; i < pts2.length; i++) { var j = (i + 1) % pts2.length; a += pts2[i][0] * pts2[j][1] - pts2[j][0] * pts2[i][1]; }
  return Math.abs(a) / 2;
}
function fm(v) { return v >= 1000 ? (v / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 }) + ' km' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' m'; }
function fa(v) { return v >= 10000 ? v.toLocaleString('vi-VN', { maximumFractionDigits: 0 }) + ' m² (' + (v / 10000).toLocaleString('vi-VN', { maximumFractionDigits: 3 }) + ' ha)' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' m²'; }
var lastColor = '';
function toolStart(mode) {
  if (ed) edStop();
  tool = { mode: mode, pts: [], color: lastColor }; sel = null; selPin = null; selShape = null; hideSheet(); $('mbar').classList.remove('hide'); document.body.classList.add('tl'); toolHud(); draw();
}
function toolStop() { if (tool && tool.color) lastColor = tool.color; tool = null; $('mbar').classList.add('hide'); document.body.classList.remove('tl', 'tsplit', 'thouse'); $('hRow').style.display = 'none'; $('tSave').textContent = 'Lưu'; draw(); }
function toolHud() {
  if (!tool) return; var n = tool.pts.length, t = '';
  $('tNext').style.display = tool.mode === 'split' ? 'block' : 'none';
  Array.prototype.forEach.call($('mbar').querySelectorAll('[data-m]'), function (b) { b.classList.toggle('on', b.getAttribute('data-m') === tool.mode); });
  var hs = tool.mode === 'house'; $('hRow').style.display = hs ? 'flex' : 'none'; document.body.classList.toggle('thouse', hs); $('hOrt').classList.toggle('on', !!tool.ortho);
  if (hs) { tool._ht = null; return; }
  if (tool.mode === 'split' && (tool.cuts || []).length) t = 'Tách thửa <b>' + esc(tool.parcel.thua || tool.parcel.id) + '</b>: đã có <b>' + tool.cuts.length + '</b> đường cắt' + (n >= 2 ? ' + 1 đường đang vẽ' : '') + '. Chạm để vẽ đường cắt tiếp theo, bấm <b>+ Đường</b> để chốt từng đường, rồi bấm <b>Tách</b>';
  else if (tool.mode === 'split') t = n < 2 ? 'Tách thửa <b>' + esc(tool.parcel.thua || tool.parcel.id) + '</b>: chạm ' + (n ? 'thêm điểm' : 'từ 2 điểm trở lên') + ' để vẽ đường cắt qua thửa (có thể kéo dài ra ngoài ranh), (giữ và kéo một điểm để chỉnh vị trí), rồi bấm Tách. Muốn chia nhiều thửa: vẽ xong một đường bấm <b>+ Đường</b> rồi vẽ đường khác' : 'Đường cắt dài <b>' + fm(lenOf(tool.pts, false)) + '</b> · ' + n + ' điểm · bấm <b>+ Đường</b> để thêm đường cắt khác, hoặc <b>Tách</b>';
  else if (tool.mode === 'merge') { var mp = tool.parcels || []; t = 'Nhập thửa: đang chọn <b>' + mp.map(function (q) { return esc(q.thua || q.id); }).join(' + ') + '</b>. Chạm thêm thửa liền kề để chọn (chạm lại để bỏ), rồi bấm Nhập'; }
  else if (tool.mode === 'rect' || tool.mode === 'circ') {
    var dp = derive();
    if (!n) t = tool.mode === 'rect' ? 'Chạm 2 góc đối diện của hình chữ nhật' : 'Chạm tâm rồi chạm một điểm trên đường tròn';
    else if (n < 2) t = tool.mode === 'rect' ? 'Chạm góc đối diện' : 'Chạm điểm trên đường tròn';
    else t = tool.mode === 'rect' ? 'Chu vi <b>' + fm(lenOf(dp, true)) + '</b> · Diện tích <b>' + fa(areaOf(dp)) + '</b>' : 'Bán kính <b>' + fm(hav(tool.pts[0], tool.pts[1])) + '</b> · Diện tích <b>' + fa(areaOf(dp)) + '</b>';
  }
  else if (tool.mode === 'bframe') t = n < 2 ? 'Khung lấy nhà: chạm ' + (n ? 'góc đối diện' : '2 góc đối diện của khung') + ' (chạm lại để chọn khung khác)' : 'Khung <b>' + fa(areaOf(derive())) + '</b>. Bấm <b>Chọn file nhà</b> để lấy nhà trong khung này';
  else if (tool.mode === 'text') t = 'Chạm vào bản đồ nơi cần đặt chữ';
  else if (!n) t = tool.mode === 'poly' ? 'Chạm lên bản đồ để chấm các đỉnh của vùng' : 'Chạm lên bản đồ để chấm các điểm của đường';
  else if (tool.mode === 'poly') t = 'Chu vi <b>' + fm(lenOf(tool.pts, true)) + '</b>' + (n >= 3 ? ' · Diện tích <b>' + fa(areaOf(tool.pts)) + '</b>' : ' · cần thêm ' + (3 - n) + ' điểm');
  else t = 'Dài <b>' + fm(lenOf(tool.pts, false)) + '</b> · ' + n + ' điểm';
  $('mHud').innerHTML = t;
}
function derive() {   // điểm (kinh, vĩ) của hình đang vẽ: chữ nhật / tròn suy ra từ 2 điểm chạm
  var a = tool.pts; if ((tool.mode === 'rect' || tool.mode === 'bframe') && a.length > 1) { var m0 = merc(a[0][0], a[0][1]), m1 = merc(a[1][0], a[1][1]); return [unmerc(m0[0], m0[1]), unmerc(m1[0], m0[1]), unmerc(m1[0], m1[1]), unmerc(m0[0], m1[1])]; }
  if (tool.mode === 'circ' && a.length > 1) { var c = merc(a[0][0], a[0][1]), e = merc(a[1][0], a[1][1]), r = Math.hypot(e[0] - c[0], e[1] - c[1]), o = []; for (var i = 0; i < 48; i++) { var t = i / 48 * 2 * Math.PI; o.push(unmerc(c[0] + r * Math.cos(t), c[1] + r * Math.sin(t))); } return o; }
  return a;
}
function snapW(px, py) {
  var x = wx(px), y = wy(py);
  if (opts.snap && pkg) {   // hút vào đỉnh thửa gần nhất (trong 14 px)
    var best = null, bd = 14 * 14;
    pkg.parcels.forEach(function (p) {
      if (x < p.bb[0] - 40 / view.s || x > p.bb[2] + 40 / view.s || y < p.bb[1] - 40 / view.s || y > p.bb[3] + 40 / view.s) return;
      for (var i = 0; i < p.pts.length; i += 2) { var dx = X(p.pts[i]) - px, dy = Y(p.pts[i + 1]) - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = [p.pts[i], p.pts[i + 1]]; } }
    });
    if (best) { x = best[0]; y = best[1]; }
  }
  return [x, y];
}
function toolAdd(px, py) {
  if (tool.mode === 'merge') { mergeToggle(px, py); return; }
  var sp0 = snapW(px, py), x = sp0[0], y = sp0[1];
  if ((tool.mode === 'rect' || tool.mode === 'circ' || tool.mode === 'bframe') && tool.pts.length >= 2) tool.pts = [];
  if (tool.mode === 'text') { tool.pts = [unmerc(x, y)]; toolHud(); draw(); toolSave(); return; }
  tool.pts.push(unmerc(x, y)); toolHud(); draw();
}
function textSave() {
  var pt = tool.pts[0]; if (!pt) return; if (!lyCanDraw()) return;
  dialog('<h3>Đặt chữ trên bản đồ</h3><input id="shl" placeholder="Nội dung chữ" style="padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px"><button id="shOk" class="pri">Lưu</button><button id="shNo">Hủy</button>');
  $('shNo').onclick = function () { closeDlg(); tool.pts = []; toolHud(); draw(); };
  $('shOk').onclick = function () {
    var v = $('shl').value.trim(); if (!v) { toast('Chưa nhập chữ'); return; }
    shapes.push({ id: 'S' + Date.now() + Math.floor(Math.random() * 1000), kind: 'text', pts: [pt], color: tool.color || '', layer: curLayer, label: v, time: stamp(), _d: ++dirtySeq });
    kvSet('shapes', shapes); closeDlg(); tool.pts = []; toolHud(); draw(); toast('Đã đặt chữ'); header(); schedulePush();
  };
}
function toolSave() {
  if (!tool) return; if (tool.mode === 'split') { splitPreview(); return; } if (tool.mode === 'merge') { mergePreview(); return; }
  if (tool.mode === 'text') { textSave(); return; }
  if (tool.mode === 'bframe') { bframeDone(); return; }
  if (!lyCanDraw()) return;
  var poly = tool.mode === 'poly' || tool.mode === 'rect' || tool.mode === 'circ' || tool.mode === 'house', n = tool.pts.length, pp = derive();
  if ((tool.mode === 'rect' || tool.mode === 'circ') && n < 2) { toast('Chưa đủ điểm để lưu'); return; }
  if (pp.length < (poly ? 3 : 2)) { toast('Chưa đủ điểm để lưu'); return; }
  dialog('<h3>Lưu ' + (poly ? 'vùng' : 'đường') + ' vừa vẽ</h3><p>' + (poly ? 'Chu vi ' + fm(lenOf(pp, true)) + ' · Diện tích ' + fa(areaOf(pp)) : 'Chiều dài ' + fm(lenOf(pp, false))) + '</p><input id="shl" placeholder="Nhãn (ví dụ: Đường tạm, Ranh sửa…)" style="padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px"><button id="shOk" class="pri">Lưu</button><button id="shNo">Hủy</button>');
  if (tool.mode === 'house') $('shl').placeholder = 'Tên (ví dụ: Nhà ông Nguyễn Văn A)';
  $('shNo').onclick = closeDlg;
  var isH = tool.mode === 'house';
  $('shOk').onclick = function () {
    var sh = { id: 'S' + Date.now() + Math.floor(Math.random() * 1000), kind: poly ? 'poly' : 'line', pts: pp.slice(), color: tool.color || '', layer: curLayer, label: $('shl').value, time: stamp(), _d: ++dirtySeq };
    if (isH) sh.house = 1;
    shapes.push(sh); kvSet('shapes', shapes); closeDlg(); var m0 = tool.mode, c0 = tool.color; toolStop(); if (m0 === 'rect' || m0 === 'circ' || m0 === 'house') { toolStart(m0); tool.color = c0; } toast('Đã lưu hình vẽ'); header(); schedulePush();
  };
}
$('bTool').onclick = function () { if (ed) { edStop(); toast('Đã đóng bộ công cụ bản vẽ'); } else edStart(); };
Array.prototype.forEach.call($('mbar').querySelectorAll('[data-m]'), function (b) { b.onclick = function () { var m = b.getAttribute('data-m'); if (tool.mode !== m) { tool.mode = m; tool.pts = []; } toolHud(); draw(); }; });
$('tUndo').onclick = function () { if (!tool) return; if (!tool.pts.length && tool.cuts && tool.cuts.length) tool.pts = tool.cuts.pop(); else tool.pts.pop(); toolHud(); draw(); };
$('tNext').onclick = function () { if (!tool || tool.mode !== 'split') return; if (tool.pts.length < 2) { toast('Đường cắt cần ít nhất 2 điểm'); return; } (tool.cuts = tool.cuts || []).push(tool.pts); tool.pts = []; toolHud(); draw(); };
$('tClr').onclick = function () { if (tool) { tool.pts = []; tool.cuts = []; toolHud(); draw(); } };
$('tSave').onclick = toolSave;
$('tEnd').onclick = toolStop;

$('hPt').onclick = function () {
  if (!tool || tool.mode !== 'house') return; var p = hcPoint(), n = tool.pts.length;
  if (n && hav(tool.pts[n - 1], p) < 0.05) { toast('Trùng điểm vừa chốt, hãy di bản đồ'); return; }
  tool.pts.push(p); toolHud(); draw(); if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { } }
};
$('hOrt').onclick = function () { if (!tool) return; tool.ortho = !tool.ortho; toolHud(); draw(); toast(tool.ortho ? 'Khóa vuông góc với cạnh trước (cần có 2 điểm)' : 'Tắt khóa vuông góc'); };
$('hLen').onclick = function () {
  if (!tool || tool.mode !== 'house') return; var n = tool.pts.length;
  if (!n) { toast('Hãy chốt điểm P1 trước, rồi nhập dài + hướng cho cạnh tiếp theo'); return; }
  var last = tool.pts[n - 1], lv = hcPoint(), L0 = hav(last, lv), A0 = azOf(last, lv);
  dialog('<h3>Thêm điểm P' + (n + 1) + ' theo dài + phương vị</h3><div style="display:flex;gap:8px"><label style="flex:1;font-size:13px">Dài (m)<input id="hdL" inputmode="decimal" value="' + L0.toFixed(2) + '" style="' + INP + '"></label><label style="flex:1;font-size:13px">Phương vị (°)<input id="hdA" inputmode="decimal" value="' + A0.toFixed(1) + '" style="' + INP + '"></label></div><p style="font-size:12.5px;color:#9aa0b8;margin:0 0 6px">Phương vị tính từ hướng Bắc theo chiều kim đồng hồ (Đông = 90°). Số ban đầu lấy theo vị trí tâm ngắm hiện tại.</p><button id="hdOk" class="pri">Thêm điểm</button><button id="hdNo">Hủy</button>');
  $('hdNo').onclick = closeDlg;
  $('hdOk').onclick = function () {
    var L = parseFloat(String($('hdL').value).replace(',', '.')), A = parseFloat(String($('hdA').value).replace(',', '.'));
    if (!(L > 0) || !isFinite(A)) { toast('Nhập chiều dài > 0 và phương vị'); return; }
    tool.pts.push(fromAz(last, L, A)); closeDlg(); toolHud(); draw();
  };
};
$('tSnap').onchange = function () { opts.snap = this.checked; saveOpts(); };
$('tSnap').checked = !!opts.snap;
Array.prototype.forEach.call($('mbar').querySelectorAll('[data-c]'), function (b) { b.style.background = b.getAttribute('data-c'); b.onclick = function () { if (tool) tool.color = b.getAttribute('data-c'); Array.prototype.forEach.call($('mbar').querySelectorAll('[data-c]'), function (x) { x.classList.toggle('on', x === b); }); }; });


// ---------------------------------------------------------------- VẼ NHÀ BẰNG TÂM NGẮM (v64)
// Di bản đồ cho dấu + ở giữa màn hình trùng góc nhà, bấm "Chốt điểm". App hiện chiều dài từng cạnh, số đỉnh và diện tích.
function f2n(v) { return (+v).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function azOf(a, b) { var la = (a[1] + b[1]) / 2 * D2R, dx = (b[0] - a[0]) * D2R * Math.cos(la), dy = (b[1] - a[1]) * D2R; return (Math.atan2(dx, dy) / D2R + 360) % 360; }
function fromAz(a, L, az) { var t = az * D2R; return [a[0] + L * Math.sin(t) / (RE * Math.cos(a[1] * D2R)) / D2R, a[1] + L * Math.cos(t) / RE / D2R]; }
function hcPoint() {   // điểm đang ngắm (tâm màn hình), có hút đỉnh thửa và khóa vuông góc với cạnh trước
  var sp = snapW(W / 2, H / 2), x = sp[0], y = sp[1], n = tool.pts.length;
  if (tool.ortho && n >= 2) {
    var a = merc(tool.pts[n - 2][0], tool.pts[n - 2][1]), b = merc(tool.pts[n - 1][0], tool.pts[n - 1][1]), dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    if (d > 0) { var ux = -dy / d, uy = dx / d, t = (x - b[0]) * ux + (y - b[1]) * uy; x = b[0] + t * ux; y = b[1] + t * uy; }
  }
  return unmerc(x, y);
}
function drawHouse(ll, o) {   // vẽ nhà: tô vùng, cạnh có số đo (xoay theo cạnh), số đỉnh, diện tích
  var pts = o.live ? ll.concat([o.live]) : ll, n = pts.length; if (!n) return;
  var sc = pts.map(function (p) { var m = merc(p[0], p[1]); return [X(m[0]), Y(m[1])]; }), col = o.col || '#22d3ee', i;
  g.lineJoin = 'round'; g.lineCap = 'round';
  if (n >= 3) { g.beginPath(); sc.forEach(function (q, k) { if (k) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.closePath(); g.globalAlpha = 0.22; g.fillStyle = col; g.fill(); g.globalAlpha = 1; }
  var ne = n >= 3 ? n : n - 1, gx = 0, gy = 0; sc.forEach(function (q) { gx += q[0]; gy += q[1]; }); gx /= n; gy /= n;
  g.font = 'bold 12px -apple-system,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (i = 0; i < ne; i++) {
    var j = (i + 1) % n, a = sc[i], b = sc[j], lv = o.live && i >= n - 2;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.setLineDash(lv ? [7, 5] : []); g.strokeStyle = lv ? '#fb923c' : col; g.lineWidth = 2.5; g.stroke(); g.setLineDash([]);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 30) {
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
      var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, up = n >= 3 ? (Math.sin(ang) * (mx - gx) - Math.cos(ang) * (my - gy)) : 1, ty = up >= 0 ? -6 : 15;   // chữ nằm phía ngoài hình
      g.save(); g.translate(mx, my); g.rotate(ang); g.lineWidth = 3; g.strokeStyle = '#000d'; g.fillStyle = lv ? '#fed7aa' : '#fff';
      var tx = f2n(hav(pts[i], pts[j])); g.strokeText(tx, 0, ty); g.fillText(tx, 0, ty); g.restore();
    }
  }
  if (o.num !== false) for (i = 0; i < ll.length; i++) {
    g.fillStyle = '#fff'; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(sc[i][0], sc[i][1], 4.5, 0, 7); g.fill(); g.stroke();
    g.font = 'bold 13px -apple-system,sans-serif'; g.lineWidth = 3; g.strokeStyle = '#fffd'; g.fillStyle = '#dc2626'; g.textAlign = 'left'; g.strokeText(String(i + 1), sc[i][0] + 7, sc[i][1] - 7); g.fillText(String(i + 1), sc[i][0] + 7, sc[i][1] - 7); g.textAlign = 'center';
  }
  if (n >= 3) {
    var cx = 0, cy = 0; sc.forEach(function (q) { cx += q[0]; cy += q[1]; }); cx /= n; cy /= n;
    g.font = 'bold 16px -apple-system,sans-serif'; g.lineWidth = 4; g.strokeStyle = '#fffe'; g.fillStyle = '#dc2626'; var at = f2n(areaOf(pts)) + ' m²'; g.strokeText(at, cx, cy + 5); g.fillText(at, cx, cy + 5);
    if (o.label) { g.font = 'bold 13px -apple-system,sans-serif'; g.strokeStyle = '#000d'; g.fillStyle = '#fff'; g.strokeText(o.label, cx, cy - 14); g.fillText(o.label, cx, cy - 14); }
  }
}
function drawCross() {
  var cx = W / 2, cy = H / 2; g.setLineDash([]); g.lineCap = 'butt';
  [[5, '#000c'], [2.2, '#fff']].forEach(function (st) {
    g.lineWidth = st[0]; g.strokeStyle = st[1]; g.beginPath();
    g.moveTo(cx - 26, cy); g.lineTo(cx - 7, cy); g.moveTo(cx + 7, cy); g.lineTo(cx + 26, cy); g.moveTo(cx, cy - 26); g.lineTo(cx, cy - 7); g.moveTo(cx, cy + 7); g.lineTo(cx, cy + 26); g.stroke();
  });
  g.fillStyle = '#ef4444'; g.beginPath(); g.arc(cx, cy, 2.6, 0, 7); g.fill();
}
function houseHud(lv) {
  var n = tool.pts.length, t;
  if (!n) t = 'Đưa dấu <b>+</b> vào góc nhà đầu tiên rồi bấm <b>Chốt điểm</b> (P1)';
  else { var last = tool.pts[n - 1]; t = 'P' + (n + 1) + ': cạnh <b>' + f2n(hav(last, lv)) + ' m</b> · hướng <b>' + azOf(last, lv).toFixed(1).replace('.', ',') + '°</b>' + (n >= 2 ? ' · Diện tích <b>' + fa(areaOf(tool.pts.concat([lv]))) + '</b>' : ''); }
  if (tool.ortho) t += ' · ⊥';
  if (t !== tool._ht) { tool._ht = t; $('mHud').innerHTML = t; }
}
function houseEdges(sh) { var h = '', n = sh.pts.length; for (var i = 0; i < n; i++) { var j = (i + 1) % n; h += '<span style="white-space:nowrap">' + (i + 1) + '–' + (j + 1) + ': <b>' + f2n(hav(sh.pts[i], sh.pts[j])) + '</b> m</span> &nbsp; '; } return '<p style="font-size:13px;line-height:1.7;margin:6px 0">' + h + '</p>'; }
function pathLL(ll, closed) { g.beginPath(); ll.forEach(function (p, i) { var m = merc(p[0], p[1]), px = X(m[0]), py = Y(m[1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); if (closed) g.closePath(); }
function drawShapes() {
  g.lineJoin = 'round'; g.setLineDash([]);
  shapes.forEach(function (sh) {
    if (!lyShow(sh)) return;
    var poly = sh.kind === 'poly', on = sh === selShape, col = sh.color || lyCol(sh);
    if (sh.kind === 'text') {
      var tm = merc(sh.pts[0][0], sh.pts[0][1]); g.font = 'bold 15px -apple-system,sans-serif'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000c'; g.fillStyle = on ? '#facc15' : col;
      g.strokeText(sh.label || '', X(tm[0]), Y(tm[1])); g.fillText(sh.label || '', X(tm[0]), Y(tm[1])); return;
    }
    if (sh.house) { drawHouse(sh.pts, { col: on ? '#facc15' : col, label: sh.label }); return; }
    pathLL(sh.pts, poly);
    if (poly) { g.globalAlpha = 0.2; g.fillStyle = on ? '#facc15' : col; g.fill(); g.globalAlpha = 1; }
    g.strokeStyle = on ? '#facc15' : col; g.lineWidth = on ? 3.5 : 2.5; g.stroke();
    var c = sh.pts[Math.floor(sh.pts.length / 2)], m = merc(c[0], c[1]);
    var txt = (sh.label ? sh.label + ' · ' : '') + (poly ? fa(areaOf(sh.pts)) : fm(lenOf(sh.pts, false)));
    g.font = 'bold 12px -apple-system,sans-serif'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#000b'; g.fillStyle = '#e0f2fe'; g.strokeText(txt, X(m[0]), Y(m[1]) - 8); g.fillText(txt, X(m[0]), Y(m[1]) - 8);
  });
  if (tool && tool.parcels) tool.parcels.forEach(function (q) { var qa = q.pts; g.beginPath(); for (var qi = 0; qi < qa.length; qi += 2) { var qx = X(qa[qi]), qy = Y(qa[qi + 1]); if (qi) g.lineTo(qx, qy); else g.moveTo(qx, qy); } g.closePath(); g.fillStyle = '#f9731655'; g.fill(); g.strokeStyle = '#fb923c'; g.lineWidth = 3; g.stroke(); });
  if (tool && tool.parcel) { var qa = tool.parcel.pts; g.beginPath(); for (var qi = 0; qi < qa.length; qi += 2) { var qx = X(qa[qi]), qy = Y(qa[qi + 1]); if (qi) g.lineTo(qx, qy); else g.moveTo(qx, qy); } g.closePath(); g.fillStyle = '#facc1530'; g.fill(); g.strokeStyle = '#facc15'; g.lineWidth = 3; g.stroke(); }
  if (tool && tool.cuts && tool.cuts.length) { tool.cuts.forEach(function (c) { pathLL(c, false); g.strokeStyle = '#f43f5e'; g.lineWidth = 3; g.setLineDash([7, 5]); g.stroke(); g.setLineDash([]); }); }
  if (tool && tool.pts.length && tool.mode !== 'house') {
    var poly2 = tool.mode === 'poly' || tool.mode === 'rect' || tool.mode === 'circ' || tool.mode === 'bframe', dpv = derive(); pathLL(dpv, poly2 && dpv.length > 2);
    if (poly2 && dpv.length > 2) { g.fillStyle = '#f9731633'; g.fill(); }
    g.strokeStyle = '#fb923c'; g.lineWidth = 2.5; g.setLineDash([7, 5]); g.stroke(); g.setLineDash([]);
    g.font = 'bold 11px -apple-system,sans-serif'; g.textAlign = 'center';
    tool.pts.forEach(function (p, i) {
      var m = merc(p[0], p[1]), px = X(m[0]), py = Y(m[1]);
      if (i && tool.mode !== 'circ' && tool.mode !== 'rect') { var q = tool.pts[i - 1], mq = merc(q[0], q[1]), mx = (px + X(mq[0])) / 2, my = (py + Y(mq[1])) / 2, t = fm(hav(q, p)); g.lineWidth = 3; g.strokeStyle = '#000b'; g.fillStyle = '#fed7aa'; g.strokeText(t, mx, my - 6); g.fillText(t, mx, my - 6); }
      g.fillStyle = i === tool.pts.length - 1 ? '#ef4444' : '#fff'; g.strokeStyle = '#ea580c'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, tool.mode === 'split' ? 8 : 6, 0, 7); g.fill(); g.stroke();
    });
  }
  if (ed) edDraw();
  if (tool && tool.mode === 'house') { var hl = hcPoint(); drawHouse(tool.pts, { col: tool.color || '#22d3ee', live: tool.pts.length ? hl : null }); drawCross(); houseHud(hl); }
  if (tool && tool.cuts) tool.cuts.forEach(function (c) { c.forEach(function (p) { var m = merc(p[0], p[1]); g.fillStyle = '#fff'; g.strokeStyle = '#f43f5e'; g.lineWidth = 2; g.beginPath(); g.arc(X(m[0]), Y(m[1]), 8, 0, 7); g.fill(); g.stroke(); }); });
}
function distSeg(px, py, ax, ay, bx, by) { var dx = bx - ax, dy = by - ay, t = dx * dx + dy * dy ? ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy) : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)); }
function hitShape(px, py) {
  for (var i = shapes.length - 1; i >= 0; i--) {
    var sh = shapes[i]; if (!lyShow(sh) || lyLocked(sh)) continue; if (sh.kind === 'text') { var tm = merc(sh.pts[0][0], sh.pts[0][1]); if (Math.abs(px - X(tm[0])) < 6 * (sh.label || '').length + 10 && Math.abs(py - Y(tm[1])) < 16) return sh; continue; }
    var poly = sh.kind === 'poly', sc = sh.pts.map(function (p) { var m = merc(p[0], p[1]); return [X(m[0]), Y(m[1])]; }), n = sc.length;
    for (var j = 0; j < n - (poly ? 0 : 1); j++) { var a = sc[j], b = sc[(j + 1) % n]; if (distSeg(px, py, a[0], a[1], b[0], b[1]) < 14) return sh; }
  }
  return null;
}
function showShape(sh) {
  selShape = sh; sel = null; selPin = null; draw(); var poly = sh.kind === 'poly';
  if (sh.kind === 'text') { var h0 = '<h2>&#9998; Chữ ghi chú</h2><div class="sub">' + esc(sh.time) + '</div>' + lySel(sh) + '<textarea id="shn">' + esc(sh.label || '') + '</textarea><div class="acts"><button id="shDel" class="warn">Xóa</button></div>'; $('sBody').innerHTML = h0; openSheet(); $('shn').onchange = function () { sh.label = this.value; sh._d = ++dirtySeq; kvSet('shapes', shapes); draw(); schedulePush(); toast('Đã lưu'); }; $('shDel').onclick = function () { if (confirm('Xóa chữ này?')) { shapes.splice(shapes.indexOf(sh), 1); tomb.push({ kind: 'shape', id: sh.id }); kvSet('shapes', shapes); kvSet('tomb', tomb); selShape = null; hideSheet(); draw(); schedulePush(); } }; return; }
  var h = '<h2>' + (poly ? '&#9645; Vùng vẽ' : '&#9473; Đường vẽ') + '</h2><div class="sub">' + esc(sh.time) + '</div><div class="kv">' + (poly ? '<div><small>Diện tích</small><b>' + fa(areaOf(sh.pts)) + '</b></div><div><small>Chu vi</small>' + fm(lenOf(sh.pts, true)) + '</div>' : '<div><small>Chiều dài</small><b>' + fm(lenOf(sh.pts, false)) + '</b></div><div><small>Số điểm</small>' + sh.pts.length + '</div>') + '</div>';
  if (sh.house) h += houseEdges(sh);
  h += lySel(sh) + '<textarea id="shn" placeholder="Nhãn / ghi chú">' + esc(sh.label || '') + '</textarea><div class="acts"><button id="shDel" class="warn">Xóa</button><button id="shZ">Xem trên bản đồ</button></div>';
  $('sBody').innerHTML = h; openSheet();
  $('shn').onchange = function () { sh.label = this.value; sh._d = ++dirtySeq; kvSet('shapes', shapes); draw(); schedulePush(); toast('Đã lưu'); };
  $('shDel').onclick = function () { if (confirm('Xóa hình vẽ này?')) { shapes.splice(shapes.indexOf(sh), 1); tomb.push({ kind: 'shape', id: sh.id }); kvSet('shapes', shapes); kvSet('tomb', tomb); selShape = null; hideSheet(); draw(); schedulePush(); } };
  $('shZ').onclick = function () { var b = [1e18, 1e18, -1e18, -1e18]; sh.pts.forEach(function (p) { var m = merc(p[0], p[1]); b[0] = Math.min(b[0], m[0]); b[1] = Math.min(b[1], m[1]); b[2] = Math.max(b[2], m[0]); b[3] = Math.max(b[3], m[1]); }); zoomBox(b[0], b[1], b[2], b[3], 0.7); };
}

// ---------------------------------------------------------------- cử chỉ (kéo, chụm hai ngón, chạm chọn thửa)
var ptrs = {}, anchor = null, tapInfo = null, drag = null;
function vertexAt(px, py) {   // đỉnh của đường đang vẽ / đã chốt gần điểm chạm (trong 24 px)
  if (!tool || tool.parcels || tool.mode === 'text' || tool.mode === 'house') return null;
  var lists = [tool.pts].concat(tool.cuts || []), best = null, bd = 24 * 24;
  lists.forEach(function (arr) { arr.forEach(function (q, i) { var m = merc(q[0], q[1]), dx = X(m[0]) - px, dy = Y(m[1]) - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = { arr: arr, i: i }; } }); });
  return best;
}
function pts() { return Object.keys(ptrs).map(function (k) { return ptrs[k]; }); }
function reAnchor() {
  var a = pts(); if (!a.length) { anchor = null; return; }
  var mx = 0, my = 0; a.forEach(function (p) { mx += p.x; my += p.y; }); mx /= a.length; my /= a.length;
  var d = a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0;
  anchor = { wx: wx(mx), wy: wy(my), s: view.s, d: d };
}
cv.addEventListener('pointerdown', function (e) {
  cv.setPointerCapture(e.pointerId); ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
  tapInfo = Object.keys(ptrs).length === 1 ? { x: e.clientX, y: e.clientY, t: Date.now(), moved: false } : (tapInfo && (tapInfo.moved = true, tapInfo));
  if (tool && Object.keys(ptrs).length === 1) { var vh = vertexAt(e.clientX, e.clientY); if (vh) { drag = vh; tapInfo.moved = true; } } else drag = null;
  if (ed) { if (Object.keys(ptrs).length > 1) { if (edDrag && edDrag.k === 'box') ed.box = null; edDrag = null; } else { edDrag = edBegin(e.clientX, e.clientY); if (edDrag && tapInfo) tapInfo.moved = true; } }
  reAnchor(); $('res').style.display = 'none'; $('q').blur();
});
cv.addEventListener('pointermove', function (e) {
  if (!ptrs[e.pointerId]) return; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
  if (tapInfo && Math.hypot(e.clientX - tapInfo.x, e.clientY - tapInfo.y) > 8) tapInfo.moved = true;
  if (edDrag) { edMove(e.clientX, e.clientY); scheduleDraw(); return; }
  if (drag && tool) { var sw = snapW(e.clientX, e.clientY); drag.arr[drag.i] = unmerc(sw[0], sw[1]); toolHud(); scheduleDraw(); return; }
  var a = pts(); if (!anchor || !a.length) return;
  var mx = 0, my = 0; a.forEach(function (p) { mx += p.x; my += p.y; }); mx /= a.length; my /= a.length;
  if (a.length > 1 && anchor.d > 0) { var d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); view.s = Math.max(0.02, Math.min(400, anchor.s * d / anchor.d)); }
  view.cx = anchor.wx - (mx - W / 2) / view.s; view.cy = anchor.wy + (my - H / 2) / view.s; scheduleDraw();
});
function up(e) {
  var was = Object.keys(ptrs).length; delete ptrs[e.pointerId]; if (edDrag) { edEnd(e.clientX, e.clientY); edDrag = null; if (tapInfo) tapInfo.moved = true; draw(); }
  if (drag) { drag = null; if (tapInfo) tapInfo.moved = true; draw(); }
  if (was === 1 && tapInfo && !tapInfo.moved && Date.now() - tapInfo.t < 600) tap(e.clientX, e.clientY);
  if (!Object.keys(ptrs).length) tapInfo = null; reAnchor();
}
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', function (e) {
  e.preventDefault(); var k = e.deltaY < 0 ? 1.25 : 0.8, ax = wx(e.clientX), ay = wy(e.clientY);
  view.s = Math.max(0.02, Math.min(400, view.s * k)); view.cx = ax - (e.clientX - W / 2) / view.s; view.cy = ay + (e.clientY - H / 2) / view.s; draw();
}, { passive: false });

function tap(px, py) {
  if (ed) { edTap(px, py); return; }
  if (tool) { if (tool.mode !== 'house') toolAdd(px, py); return; }
  var hs = hitShape(px, py); if (hs) { showShape(hs); return; }
  if (!pkg) return;
  // ghim trước
  for (var i = lyr.pins ? pins.length - 1 : -1; i >= 0; i--) {
    var m = merc(pins[i].lon, pins[i].lat), dx = X(m[0]) - px, dy = Y(m[1]) - 18 - py; if (dx * dx + dy * dy < 24 * 24) { showPin(pins[i]); return; }
  }
  var x = wx(px), y = wy(py), best = null, ba = 1e30;
  pkg.parcels.forEach(function (p) { if (!lyr.parcel || !filt[stOf(p)] || x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3]) return; if (pip(p, x, y)) { var a = (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]); if (a < ba) { ba = a; best = p; } } });
  if (best) select(best, false); else { sel = null; selPin = null; hideSheet(); draw(); }
}

// ---------------------------------------------------------------- bảng thông tin thửa
function select(p, zoom) {
  sel = p; selPin = null; if (zoom) zoomBox(p.bb[0], p.bb[1], p.bb[2], p.bb[3], 0.8, true); else draw(); showSheet();
}
function hideSheet() { $('sheet').classList.add('hide'); document.body.classList.remove('sh'); }
function openSheet() { $('sheet').classList.remove('hide'); document.body.classList.add('sh'); }
$('sClose').onclick = function () { sel = null; selPin = null; hideSheet(); draw(); };
function showSheet() {
  var p = sel; if (!p) return; var s = stOf(p), h = '', e0 = edits[p.id] || {}, rl = ringLL(p), gA = gAreaOf(rl), gP = gLenOf(rl), ap = p.split ? ' ≈' : '';
  h += '<h2>Thửa ' + esc(p.thua || p.id) + (p.to ? ' · Tờ ' + esc(p.to) : '') + (p.split ? ' <small style="color:#fbbf24">(thửa tách)</small>' : '') + '</h2><div class="sub">' + esc(ownerOf(p) || '(chưa rõ chủ)') +
       (e0.phone ? ' · <a href="tel:' + esc(e0.phone) + '" style="color:#93c5fd">' + esc(e0.phone) + '</a>' : '') + '</div>';
  if (e0.cccd || e0.addr) h += '<div class="sub">' + (e0.cccd ? 'CCCD ' + esc(e0.cccd) : '') + (e0.cccd && e0.addr ? ' · ' : '') + esc(e0.addr || '') + '</div>';
  h += '<div class="kv"><div><small>Loại đất</small>' + esc(p.loai || '-') + '</div><div><small>DT nhãn' + (p.split ? ' (tạm tính)' : '') + '</small>' + ap + f1(p.dtNhan) + ' m²</div>';
  h += '<div><small>Thu hồi' + (p.split ? ' (tạm tính)' : '') + '</small><b>' + ap + f1(p.dtThuHoi) + ' m²</b></div><div><small>Còn lại</small>' + ap + f1(p.dtConLai) + ' m²</div>';
  h += '<div><small>DT theo ranh bản đồ' + (cmNow() ? ' (VN-2000)' : '') + '</small>' + f1(gA) + ' m²</div><div><small>Chu vi</small>' + f1(gP) + ' m</div></div>' + bldSheet(p);
  h += '<div class="seg">' + ST.map(function (t, i) { return '<button data-s="' + i + '" class="' + (i === s ? 'on' : '') + '" style="background:' + COL[i] + (i === s ? '' : '55') + '">' + t + '</button>'; }).join('') + '</div>';
  h += '<textarea id="note" placeholder="Ghi chú hiện trường…">' + esc(noteOf(p)) + '</textarea>';
  h += '<div class="acts"><button id="aPhoto">&#128247; Chụp ảnh</button><button id="aGallery">&#128193; Ảnh từ máy</button></div><div class="acts"><button id="aPin">&#9873; Ghim vướng mắc</button><button id="aGo">&#10148; Chỉ đường</button><button id="aGg">&#127758; Google Maps</button></div>';
  h += '<div class="acts"><button id="aOwner">&#9998; Chủ hộ</button><button id="aName">&#127991; Số thửa</button><button id="aSplit">&#9988; Tách thửa</button><button id="aMeasure">&#128207; Đo</button></div><div class="acts"><button id="aMerge">&#10010; Nhập thửa</button><button id="aSaveAll">&#11015; Tải ảnh về máy</button></div><div class="acts"><button id="aDossier" class="pri">&#128196; Xuất hồ sơ thửa đất</button></div>';
  if (p.split) h += '<div class="acts"><button id="aUnsplit" class="warn">Hoàn tác tách/nhập thửa</button></div>';
  h += '<div class="popt"><label><input type="checkbox" id="oLoc"' + (opts.photoLoc ? ' checked' : '') + '> Ghi vị trí GPS (tọa độ) của ảnh</label><label><input type="checkbox" id="oStamp"' + (opts.photoStamp ? ' checked' : '') + '> In chữ (thửa, giờ, tọa độ) lên ảnh</label></div>';
  h += '<div class="thumbs" id="thumbs"></div>';
  $('sBody').innerHTML = h; openSheet();
  Array.prototype.forEach.call($('sBody').querySelectorAll('.seg button'), function (b) { b.onclick = function () { setEdit(p, { status: +b.getAttribute('data-s') }); showSheet(); }; });
  $('note').onchange = function () { setEdit(p, { note: this.value }); toast('Đã lưu ghi chú'); };
  $('oLoc').onchange = function () { opts.photoLoc = this.checked; saveOpts(); if (this.checked && watchId == null) $('bLoc').click(); };
  $('oStamp').onchange = function () { opts.photoStamp = this.checked; saveOpts(); };
  $('aPhoto').onclick = function () { $('fPhoto').click(); };
  $('aGallery').onclick = function () { $('fGallery').click(); };
  $('aPin').onclick = function () { pinDialog(p); };
  $('aOwner').onclick = function () { ownerDialog(p); };
  $('aName').onclick = function () { nameDialog(p); };
  $('aDossier').onclick = function () { dossierDialog(p); };
  $('aSaveAll').onclick = function () { savePhotos(p); };
  $('aSplit').onclick = function () { splitStart(p); };
  $('aMeasure').onclick = function () { zoomBox(p.bb[0], p.bb[1], p.bb[2], p.bb[3], 0.6); toolStart('line'); };
  $('aMerge').onclick = function () { mergeStart(p); };
  if (p.split) $('aUnsplit').onclick = function () { unsplit(p); };
  $('aGo').onclick = function () { var ll = unmerc(p.c[0], p.c[1]); window.open('https://maps.apple.com/?daddr=' + ll[1] + ',' + ll[0] + '&dirflg=d', '_blank'); };
  $('aGg').onclick = function () { window.open(googleUrl(unmerc(p.c[0], p.c[1])), '_blank'); };
  loadThumbs(p);
}
function loadThumbs(p) {
  photoAll().then(function (all) {
    var mine = all.filter(function (x) { return x.parcel === p.id || (p.anc || []).indexOf(x.parcel) >= 0; }), t = $('thumbs'); if (!t || sel !== p) return; t.innerHTML = '';
    mine.forEach(function (x) {
      var im = new Image(); im.className = x.loc ? 'geo' : ''; im.alt = '';
      if (x.data) im.src = x.data; else { im.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="86" height="64"><rect width="86" height="64" fill="#2a2650"/><text x="43" y="36" font-size="11" fill="#9aa0b8" text-anchor="middle">đang tải…</text></svg>'); fetchPhotoData(x).then(function () { if (sel === p) loadThumbs(p); }).catch(function () { }); }
      im.onclick = function () { photoView(x, p); }; t.appendChild(im);
    });
  });
}
function photoView(x, p) {
  var l = x.loc, h = '<h3>Ảnh thửa ' + esc(p.thua || p.id) + '</h3>' + (x.data ? '<img src="' + x.data + '" style="width:100%;border-radius:10px">' : '<p>Chưa tải được ảnh (cần mạng).</p>');
  h += '<p>' + esc(x.time) + (l ? ' · <b>' + l.lat.toFixed(6) + ', ' + l.lon.toFixed(6) + '</b> (±' + Math.round(l.acc || 0) + ' m' + (l.src === 'parcel' ? ', ước lượng theo tâm thửa' : ', GPS') + ')' : ' · không ghi vị trí') + (x.by ? ' · ' + esc(x.by) : '') + '</p>';
  if (l) h += '<button id="phMap">Xem vị trí chụp trên bản đồ</button>';
  if (x.data) h += '<button id="phSave" class="pri">Tải ảnh về máy</button>';
  h += '<button id="phDel" class="warn">Xóa ảnh</button><button id="phNo">Đóng</button>'; dialog(h); $('phNo').onclick = closeDlg;
  if (x.data) $('phSave').onclick = function () { saveBlob(dataToBlob(x.data), x.name || 'anh.jpg'); };
  if (l) $('phMap').onclick = function () { closeDlg(); var m = merc(l.lon, l.lat); view.cx = m[0]; view.cy = m[1]; view.s = Math.max(view.s, 3); draw(); };
  $('phDel').onclick = function () { if (confirm('Xóa ảnh này?')) { if (x.uid) { tomb.push({ kind: 'photo', id: x.uid, path: x.path }); kvSet('tomb', tomb); schedulePush(); } photoDel(x.id).then(function () { closeDlg(); loadThumbs(p); }); } };
}
var hist = [], FLD = { status: 'Tiến độ', note: 'Ghi chú', owner: 'Chủ hộ', cut: 'DT thu hồi', phone: 'Điện thoại', cccd: 'CCCD', addr: 'Địa chỉ', thua: 'Số thửa' };
function histAdd(p, o, e) {   // nhật ký: lưu giá trị cũ để hoàn tác
  var by = (typeof sync !== 'undefined' && sync && sync.email) || 'máy này';
  for (var k in o) { if (!FLD[k]) continue; var ov = e[k] === undefined ? null : e[k], nv = o[k] === undefined ? null : o[k]; if (ov === nv || (ov === null && nv === '') || (ov === '' && nv === null)) continue;
    hist.unshift({ t: stamp(), pid: p.id, thua: p.thua || p.id, to: p.to || '', k: k, o: ov, n: nv, by: by }); }
  if (hist.length > 400) hist.length = 400; kvSet('hist', hist);
}
function setEdit(p, o, noLog) {
  var e = edits[p.id] || (edits[p.id] = {}); if (!noLog) histAdd(p, o, e); for (var k in o) e[k] = o[k]; e.time = stamp(); e._d = ++dirtySeq;
  rekey(p); kvSet('edits', edits); chips(); draw(); schedulePush();
}
function showPin(q) {
  selPin = q; sel = null; draw();
  var h = '<h2>&#9873; ' + esc(q.type) + '</h2><div class="sub">' + esc(q.time) + (q.parcel ? ' · thửa ' + esc(q.parcel) : '') + '</div><textarea id="pnote">' + esc(q.note || '') + '</textarea>';
  h += '<div class="acts"><button id="pDel" class="warn">Xóa ghim</button><button id="pZoom">Xem trên bản đồ</button></div>';
  $('sBody').innerHTML = h; openSheet();
  $('pnote').onchange = function () { q.note = this.value; q._d = ++dirtySeq; kvSet('pins', pins); schedulePush(); toast('Đã lưu'); };
  $('pDel').onclick = function () { if (confirm('Xóa ghim này?')) { pins.splice(pins.indexOf(q), 1); tomb.push({ kind: 'pin', id: q.id }); kvSet('pins', pins); kvSet('tomb', tomb); schedulePush(); selPin = null; hideSheet(); header(); draw(); } };
  $('pZoom').onclick = function () { var m = merc(q.lon, q.lat); view.cx = m[0]; view.cy = m[1]; view.s = Math.max(view.s, 2); draw(); };
}

// ---------------------------------------------------------------- thông tin chủ hộ
var INP = 'padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px;width:100%;box-sizing:border-box;margin-bottom:8px';
function ownerDialog(p) {
  var e = edits[p.id] || {};
  var h = '<h3>Chủ hộ · thửa ' + esc(p.thua || p.id) + '</h3>';
  h += '<input id="owN" style="' + INP + '" placeholder="Họ tên chủ hộ / chủ sử dụng" value="' + esc(ownerOf(p)) + '" autocomplete="off">';
  h += '<input id="owP" style="' + INP + '" placeholder="Số điện thoại" inputmode="tel" value="' + esc(e.phone || '') + '" autocomplete="off">';
  h += '<input id="owC" style="' + INP + '" placeholder="Số CCCD / CMND" inputmode="numeric" value="' + esc(e.cccd || '') + '" autocomplete="off">';
  h += '<input id="owA" style="' + INP + '" placeholder="Địa chỉ thường trú" value="' + esc(e.addr || '') + '" autocomplete="off">';
  if (p.owner) h += '<p>Tên trong hồ sơ gốc: <b>' + esc(p.owner) + '</b></p>';
  h += '<button id="owOk" class="pri">Lưu</button>' + (p.owner && e.owner != null && e.owner !== p.owner ? '<button id="owRs">Dùng lại tên gốc</button>' : '') + '<button id="owNo">Hủy</button>';
  dialog(h); $('owNo').onclick = closeDlg;
  $('owOk').onclick = function () {
    var nm = $('owN').value.trim();
    setEdit(p, { owner: nm === (p.owner || '') ? null : nm, phone: $('owP').value.trim(), cccd: $('owC').value.trim(), addr: $('owA').value.trim() });
    closeDlg(); if (sel === p) showSheet(); toast('Đã lưu thông tin chủ hộ');
  };
  if ($('owRs')) $('owRs').onclick = function () { setEdit(p, { owner: null }); closeDlg(); if (sel === p) showSheet(); };
}

// ---------------------------------------------------------------- tách thửa (210 -> 210(1), 210(2))
function ringLL(p) { var r = p.ring || []; return r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r; }
function segInt(a, b, c, d) {
  var r1x = b[0] - a[0], r1y = b[1] - a[1], r2x = d[0] - c[0], r2y = d[1] - c[1], den = r1x * r2y - r1y * r2x;
  if (Math.abs(den) < 1e-12) return null;
  var t = ((c[0] - a[0]) * r2y - (c[1] - a[1]) * r2x) / den, u = ((c[0] - a[0]) * r1y - (c[1] - a[1]) * r1x) / den;
  if (t < 0 || t > 1 || u < 0 || u >= 1) return null; return [t, u];
}
function splitCalc(p, path) {   // path: các điểm [x,y] theo toạ độ Mercator; trả về { r1, r2 } (vòng toạ độ Mercator) hoặc { err }
  var n = p.pts.length / 2, P = [], i, k; for (i = 0; i < n; i++) P.push([p.pts[2 * i], p.pts[2 * i + 1]]);
  var L = Math.hypot(p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]) * 2 + 10, q = path.slice();
  function ext(a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [b[0] + dx / l * L, b[1] + dy / l * L]; }
  if (pip(p, q[0][0], q[0][1])) q.unshift(ext(q[1], q[0]));
  if (pip(p, q[q.length - 1][0], q[q.length - 1][1])) q.push(ext(q[q.length - 2], q[q.length - 1]));
  var hits = [];
  for (k = 0; k < q.length - 1; k++) for (i = 0; i < n; i++) {
    var h = segInt(q[k], q[k + 1], P[i], P[(i + 1) % n]); if (!h) continue;
    var x = q[k][0] + h[0] * (q[k + 1][0] - q[k][0]), y = q[k][1] + h[0] * (q[k + 1][1] - q[k][1]);
    hits.push({ k: k, s: k + h[0], i: i, u: h[1], x: x, y: y });
  }
  hits.sort(function (a, b) { return a.s - b.s; });
  var uq = []; hits.forEach(function (h) { if (!uq.length || Math.hypot(h.x - uq[uq.length - 1].x, h.y - uq[uq.length - 1].y) > 1e-6) uq.push(h); });
  if (uq.length !== 2) return { err: uq.length < 2 ? 'Đường cắt chưa cắt qua hết thửa (mới ' + uq.length + ' giao điểm). Hãy vẽ lại, kéo dài hai đầu ra ngoài ranh thửa.' : 'Đường cắt cắt ranh thửa ' + uq.length + ' lần. Hãy vẽ lại sao cho chỉ cắt đúng 2 điểm.' };
  var A = uq[0], B = uq[1], sA = A.i + A.u, sB = B.i + B.u, d = (((sB - sA) % n) + n) % n;
  if (d < 1e-9 || n - d < 1e-9) return { err: 'Đường cắt trùng với ranh thửa. Hãy vẽ lại.' };
  function walk(s0, len) { var a = []; for (var j = 0; j < n; j++) { var o = (((j - s0) % n) + n) % n; if (o > 1e-9 && o < len) a.push([o, P[j]]); } a.sort(function (x1, x2) { return x1[0] - x2[0]; }); return a.map(function (z) { return z[1]; }); }
  var inner = q.slice(A.k + 1, B.k + 1), Ap = [A.x, A.y], Bp = [B.x, B.y];
  var r1 = [Ap].concat(walk(sA, d), [Bp], inner.slice().reverse()), r2 = [Bp].concat(walk(sB, n - d), [Ap], inner);
  return { r1: r1, r2: r2 };
}
function kidNames(p, n) {
  n = n || 2; var t = String(p.thua || p.id), m = /^(.*)\((\d+(?:\.\d+)*)\)$/.exec(t), o = [];
  for (var i = 1; i <= n; i++) o.push(m ? m[1] + '(' + m[2] + '.' + i + ')' : t + '(' + i + ')');
  return o;
}
function mkPoly(ring) {   // vòng Mercator -> đối tượng đủ trường cho pip/splitCalc
  var pts = new Float64Array(ring.length * 2), x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  ring.forEach(function (q, i) { pts[2 * i] = q[0]; pts[2 * i + 1] = q[1]; x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
  return { pts: pts, bb: [x0, y0, x1, y1] };
}
function splitMany(p, paths) {   // nhiều đường cắt: mỗi đường cắt đôi mọi mảnh mà nó cắt qua đúng 2 giao điểm
  var P = []; for (var i = 0; i < p.pts.length; i += 2) P.push([p.pts[i], p.pts[i + 1]]);
  var pieces = [P];
  for (var k = 0; k < paths.length; k++) {
    var np = [], did = false, lastErr = '';
    pieces.forEach(function (pc) {
      var r = splitCalc(mkPoly(pc), paths[k]);
      if (r.err) { lastErr = r.err; np.push(pc); } else { np.push(r.r1, r.r2); did = true; }
    });
    if (!did) return { err: 'Đường cắt số ' + (k + 1) + ' không cắt được mảnh nào. ' + lastErr };
    pieces = np;
  }
  return { rings: pieces };
}
function splitStart(p) {
  tool = { mode: 'split', pts: [], parcel: p }; sel = null; selPin = null; selShape = null; hideSheet();
  $('mbar').classList.remove('hide'); document.body.classList.add('tl', 'tsplit'); $('tSave').textContent = 'Tách';
  Array.prototype.forEach.call($('mbar').querySelectorAll('[data-m]'), function (b) { b.classList.remove('on'); });
  toolHud(); zoomBox(p.bb[0], p.bb[1], p.bb[2], p.bb[3], 0.5);
}
function splitPreview() {
  var p = tool.parcel, paths = (tool.cuts || []).concat(tool.pts.length >= 2 ? [tool.pts] : []).map(function (c) { return c.map(function (q) { return merc(q[0], q[1]); }); });
  if (!paths.length) { toast('Chấm ít nhất 2 điểm để vẽ đường cắt'); return; }
  var r = splitMany(p, paths); if (r.err) { toast(r.err); return; }
  var rings = r.rings.map(function (a) { return a.map(function (m) { return unmerc(m[0], m[1]); }); }), geo = rings.map(areaOf), tot = geo.reduce(function (x, y) { return x + y; }, 0), names = kidNames(p, rings.length), NK = rings.length;
  if (geo.some(function (v) { return v < 0.5; })) { toast('Có phần tách quá nhỏ (dưới 0,5 m²). Hãy vẽ lại đường cắt.'); return; }
  var kids = rings.map(function (ring, i) {
    var f = geo[i] / tot, rd = function (v) { return Math.round(v * f * 10) / 10; };
    return { id: p.id + '#' + (i + 1), thua: names[i], ring: ring, geo: Math.round(geo[i] * 10) / 10, dtNhan: rd(p.dtNhan || 0), dtThuHoi: rd(p.dtThuHoi || 0), dtConLai: rd(p.dtConLai || 0), owner: ownerOf(p), status: stOf(p) };
  });
  var h = '<h3>Tách thửa ' + esc(p.thua || p.id) + '</h3><p>Diện tích theo ranh trên bản đồ: ' + f1(tot) + ' m²</p>';
  kids.forEach(function (k) { h += '<div class="pinrow"><div><b>' + esc(k.thua) + '</b><small>DT theo ranh ' + f1(k.geo) + ' m² · DT nhãn tạm tính ' + f1(k.dtNhan) + ' m² (chia theo tỷ lệ diện tích)</small></div></div>'; });
  h += '<p>Mỗi thửa mới giữ chủ, loại đất, trạng thái của thửa gốc và có ghi chú, ảnh, trạng thái riêng. Diện tích chính thức sẽ tính lại trên máy tính.</p>' + bakeBox(p) + '<button id="spOk" class="pri">Xác nhận tách thành ' + NK + ' thửa</button><button id="spRe">Vẽ lại đường cắt</button><button id="spNo">Hủy tách</button>';
  dialog(h);
  $('spNo').onclick = function () { closeDlg(); toolStop(); };
  $('spRe').onclick = function () { closeDlg(); tool.pts = []; toolHud(); draw(); };
  $('spOk').onclick = function () {
    var e0 = edits[p.id], sp = { id: 'T' + Date.now() + Math.floor(Math.random() * 1000), parent: p.id, line: (paths[0] || []).map(function (m) { return unmerc(m[0], m[1]); }), lines: paths.map(function (c) { return c.map(function (m) { return unmerc(m[0], m[1]); }); }), time: stamp(), kids: kids, _d: ++dirtySeq };
    splits.push(sp);
    if (e0 && (e0.phone || e0.cccd || e0.addr)) kids.forEach(function (k) { edits[k.id] = { phone: e0.phone, cccd: e0.cccd, addr: e0.addr, time: stamp(), _d: ++dirtySeq }; });
    var bk = !!($('bake') && $('bake').checked);
    kvSet('splits', splits); kvSet('edits', edits); closeDlg(); toolStop(); applySplits(); chips(); header(); draw(); schedulePush();
    var fin = function () { toast('Đã tách thành ' + kids.map(function (k) { return k.thua; }).join(', ') + (bk ? ' (đã ghi vào gói gốc)' : '')); if (byId[kids[0].id]) select(byId[kids[0].id], false); };
    if (bk) bake(sp, [p.id]).then(fin); else fin();
  };
}
function applySplits(first) {
  if (!pkg) return; var selId = sel ? sel.id : null, all = (pkg.all || []).slice(), hidden = {}; byId = {};
  all.forEach(function (q) { byId[q.id] = q; });
  var pend = splits.slice(), prog = true;
  function mkKids(s, par, anc) {
    (s.kids || []).forEach(function (k) {
      var q = { id: k.id, to: par.to, thua: k.thua, loai: par.loai, owner: k.owner || par.owner, dtNhan: k.dtNhan, dtThuHoi: k.dtThuHoi, dtConLai: k.dtConLai, status: k.status | 0, note: '', ring: k.ring, split: true, parent: par.id, anc: anc };
      prep(q); byId[q.id] = q; all.push(q);
    });
  }
  while (pend.length && prog) {
    prog = false;
    pend = pend.filter(function (s) {
      if (s.merge) {
        var ps = (s.parents || []).map(function (id) { return byId[id]; }); if (!ps.length || ps.some(function (q) { return !q; })) return true;
        prog = true; if (ps.some(function (q) { return hidden[q.id]; })) return false;
        var anc = []; ps.forEach(function (q) { anc.push(q.id); (q.anc || []).forEach(function (a) { anc.push(a); }); hidden[q.id] = 1; });
        mkKids(s, ps[0], anc); return false;
      }
      var par = byId[s.parent]; if (!par) return true;
      prog = true; if (hidden[par.id]) return false;   // thửa đã bị tách bởi bản ghi khác: bỏ qua bản ghi trùng
      hidden[par.id] = 1; mkKids(s, par, [par.id].concat(par.anc || []));
      return false;
    });
  }
  pkg.parcels = all.filter(function (q) { return !hidden[q.id]; });
  sel = selId && byId[selId] && !hidden[selId] ? byId[selId] : null; if (!sel && selId && !first) hideSheet();
}
function removeSplit(s) {
  var i = splits.indexOf(s); if (i < 0) return; splits.splice(i, 1); tomb.push({ kind: 'split', id: s.id });
  (s.kids || []).forEach(function (k) { splits.filter(function (x) { return x.parent === k.id || (x.parents || []).indexOf(k.id) >= 0; }).forEach(removeSplit); });
}
function unsplit(p) {
  var s = null; splits.forEach(function (x) { (x.kids || []).forEach(function (k) { if (k.id === p.id) s = x; }); }); if (!s) return;
  if (!confirm(s.merge ? 'Hoàn tác việc nhập thửa ' + p.thua + '? Thửa nhập (kể cả ghi chú, trạng thái riêng) sẽ mất và các thửa gốc hiện lại.' : 'Hoàn tác việc tách thửa ' + (byId[s.parent] ? byId[s.parent].thua : '') + '? Hai thửa con (kể cả ghi chú, trạng thái riêng của chúng) sẽ mất và thửa gốc hiện lại.')) return;
  var par = s.parent; removeSplit(s); kvSet('splits', splits); kvSet('tomb', tomb); applySplits(); chips(); header(); draw(); schedulePush();
  if (byId[par]) select(byId[par], true); else hideSheet();
}

// ---------------------------------------------------------------- nhập thửa + ghi vào gói gốc
function bakeBox(p) {
  var anc = p && (p.split || (p.parts || []).some(function (q) { return q.split; }));
  return anc ? '' : '<label class="popt" style="display:block;margin:8px 0"><input type="checkbox" id="bake"> Ghi vào gói gốc trên máy (thửa cũ được thay hẳn bằng thửa mới, không hoàn tác được; vẫn gửi về máy tính qua file kết quả)</label>';
}
function bake(sp, parentIds) {   // thay thửa cũ bằng thửa mới trong gói gốc lưu trên máy (và đưa lên nhóm nếu đang đồng bộ)
  return kvGet('pkg').then(function (j) {
    if (!j) return;
    var gone = {}; parentIds.forEach(function (id) { gone[String(id)] = 1; });
    var base = {}; (j.parcels || []).forEach(function (q) { base[String(q.id)] = q; });
    if (!parentIds.every(function (id) { return base[String(id)]; })) { toast('Không ghi được vào gói gốc (thửa không nằm trong gói gốc)'); return; }
    var par = base[String(parentIds[0])];
    j.parcels = j.parcels.filter(function (q) { return !gone[String(q.id)]; });
    sp.kids.forEach(function (k) { j.parcels.push({ id: k.id, to: par.to, thua: k.thua, loai: par.loai, owner: k.owner || par.owner, dtNhan: k.dtNhan, dtThuHoi: k.dtThuHoi, dtConLai: k.dtConLai, status: k.status | 0, note: '', ring: k.ring }); });
    sp.baked = true; sp._d = ++dirtySeq; kvSet('splits', splits);
    return kvSet('pkg', j).then(function () {
      var v = { cx: view.cx, cy: view.cy, s: view.s }; setPkg(JSON.parse(JSON.stringify(j))); view = v; chips(); header(); draw();
      if (sync && sync.on) return req('/rest/v1/records?on_conflict=project,kind,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ project: sync.project, kind: 'package', id: 'main', data: j, deleted: false }]) }).then(chk).catch(function (e) { toast('Gói gốc đã sửa trên máy; chưa đưa lên nhóm được: ' + e.message); });
    });
  });
}
function mergeStart(p) {
  tool = { mode: 'merge', pts: [], parcels: [p], parcel: null }; sel = null; selPin = null; selShape = null; hideSheet();
  $('mbar').classList.remove('hide'); document.body.classList.add('tl', 'tsplit'); $('tSave').textContent = 'Nhập';
  Array.prototype.forEach.call($('mbar').querySelectorAll('[data-m]'), function (b) { b.classList.remove('on'); });
  toolHud(); draw();
}
function mergeToggle(px, py) {
  var x = wx(px), y = wy(py), best = null, ba = 1e30;
  pkg.parcels.forEach(function (p) { if (x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3]) return; if (pip(p, x, y)) { var a = (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]); if (a < ba) { ba = a; best = p; } } });
  if (!best) return; var i = tool.parcels.indexOf(best);
  if (i === 0) { toast('Đây là thửa đang nhập'); return; }
  if (i > 0) tool.parcels.splice(i, 1); else tool.parcels.push(best);
  toolHud(); draw();
}
function unionRings(A, B) {   // A, B: mảng [x,y] (Mercator). Trả về vòng hợp hoặc { err }
  var T = 0.04, key = function (p) { return Math.round(p[0] / T) + ',' + Math.round(p[1] / T); };
  var area = function (r) { var a = 0; for (var i = 0; i < r.length; i++) { var j = (i + 1) % r.length; a += r[i][0] * r[j][1] - r[j][0] * r[i][1]; } return a / 2; };
  var ccw = function (r) { return area(r) < 0 ? r.slice().reverse() : r; };
  var dens = function (r, o) {   // chèn đỉnh của vòng kia nằm trên cạnh
    var out = [];
    for (var i = 0; i < r.length; i++) {
      var a = r[i], b = r[(i + 1) % r.length]; out.push(a); var ins = [];
      o.forEach(function (q) { var dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; if (!L) return; var t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L; if (t <= 0.0001 || t >= 0.9999) return; if (Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) < 0.1) ins.push([t, q]); });
      ins.sort(function (u, v) { return u[0] - v[0]; }).forEach(function (u) { out.push(u[1]); });
    }
    return out;
  };
  A = ccw(A); B = ccw(B); var A2 = dens(A, B), B2 = dens(B, A), edges = {}, list = [];
  var add = function (r) { for (var i = 0; i < r.length; i++) { var a = r[i], b = r[(i + 1) % r.length]; if (key(a) === key(b)) continue; list.push({ a: a, b: b, ka: key(a), kb: key(b), dead: false }); } };
  add(A2); add(B2); list.forEach(function (e) { edges[e.ka + '>' + e.kb] = e; });
  var cancel = 0; list.forEach(function (e) { var r = edges[e.kb + '>' + e.ka]; if (r && !r.dead && !e.dead) { r.dead = e.dead = true; cancel++; } });
  if (!cancel) return { err: 'Hai thửa không có cạnh chung trùng khít, không nhập được' };
  var left = list.filter(function (e) { return !e.dead; }), start = {}; left.forEach(function (e) { (start[e.ka] = start[e.ka] || []).push(e); });
  var ring = [], cur = left[0], used = 0, guard = 0;
  while (cur && guard++ < 100000) {
    ring.push(cur.a); used++; cur.dead = true; var nx = (start[cur.kb] || []).filter(function (e) { return !e.dead; })[0];
    if (!nx) break; cur = nx;
  }
  if (used !== left.length) return { err: 'Kết quả nhập có lỗ hổng hoặc hai phần rời nhau. Chỉ nhập các thửa liền kề nhau' };
  return { ring: ring };
}
function mergePreview() {
  var ps = tool.parcels; if (ps.length < 2) { toast('Chạm thêm ít nhất 1 thửa liền kề để nhập'); return; }
  var ring = ps[0] ? Array.prototype.slice.call(ps[0].pts) : [], acc = []; for (var i = 0; i < ring.length; i += 2) acc.push([ring[i], ring[i + 1]]);
  var rest = ps.slice(1), prog = true;
  while (rest.length && prog) {
    prog = false;
    for (var k = 0; k < rest.length; k++) {
      var q = rest[k], qr = []; for (var j = 0; j < q.pts.length; j += 2) qr.push([q.pts[j], q.pts[j + 1]]);
      var u = unionSafe(acc, qr); if (u.ring) { acc = u.ring; rest.splice(k, 1); prog = true; break; }
    }
  }
  if (rest.length) { var u2 = unionRings(acc, (function () { var q = rest[0], qr = []; for (var j = 0; j < q.pts.length; j += 2) qr.push([q.pts[j], q.pts[j + 1]]); return qr; })()); toast(u2.err || 'Có thửa không liền kề'); return; }
  var ll = acc.map(function (m) { return unmerc(m[0], m[1]); }), geo = areaOf(ll), sum = function (f) { return Math.round(ps.reduce(function (a, q) { return a + (q[f] || 0); }, 0) * 10) / 10; };
  var name = ps.map(function (q) { return q.thua || q.id; }).join('+'), p0 = ps[0];
  var h = '<h3>Nhập ' + ps.length + ' thửa</h3><p>Diện tích theo ranh: ' + f1(geo) + ' m² · DT nhãn cộng: ' + f1(sum('dtNhan')) + ' m² · DT thu hồi cộng: ' + f1(sum('dtThuHoi')) + ' m²</p>' +
    '<input id="mgN" value="' + esc(name) + '" placeholder="Số thửa mới" style="padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px">' +
    '<input id="mgO" value="' + esc(ownerOf(p0)) + '" placeholder="Chủ sử dụng" style="padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px;margin-top:8px">' +
    bakeBox({ parts: ps }) + '<button id="mgOk" class="pri">Xác nhận nhập thành 1 thửa</button><button id="mgNo">Hủy</button>';
  dialog(h); $('mgNo').onclick = function () { closeDlg(); };
  $('mgOk').onclick = function () {
    var nm = $('mgN').value.trim() || name, bk = !!($('bake') && $('bake').checked), id = 'G' + Date.now() + Math.floor(Math.random() * 1000);
    var kid = { id: id + '#1', thua: nm, ring: ll, geo: Math.round(geo * 10) / 10, dtNhan: sum('dtNhan'), dtThuHoi: sum('dtThuHoi'), dtConLai: sum('dtConLai'), owner: $('mgO').value.trim() || ownerOf(p0), status: stOf(p0) };
    var sp = { id: id, merge: true, parent: p0.id, parents: ps.map(function (q) { return q.id; }), line: [], time: stamp(), kids: [kid], _d: ++dirtySeq };
    splits.push(sp); var e0 = edits[p0.id]; if (e0 && (e0.phone || e0.cccd || e0.addr)) edits[kid.id] = { phone: e0.phone, cccd: e0.cccd, addr: e0.addr, time: stamp(), _d: ++dirtySeq };
    kvSet('splits', splits); kvSet('edits', edits); closeDlg(); toolStop(); applySplits(); chips(); header(); draw(); schedulePush();
    var fin = function () { toast('Đã nhập thành thửa ' + nm + (bk ? ' (đã ghi vào gói gốc)' : '')); if (byId[kid.id]) select(byId[kid.id], false); };
    if (bk) bake(sp, sp.parents).then(fin); else fin();
  };
}
function unionSafe(a, b) { try { return unionRings(a, b); } catch (e) { return { err: String(e) }; } }

// ---------------------------------------------------------------- VN-2000 (cùng công thức với máy tính: Helmert 7 tham số + Transverse Mercator k=0,9999)
var VN = (function () {
  var A = 6378137.0, F = 1 / 298.257223563, K0 = 0.9999, FE = 500000, AS = Math.PI / 180 / 3600, E2 = F * (2 - F);
  var TX = -191.90441429, TY = -39.30318279, TZ = -111.45032835, RX = 0.00928836 * AS, RY = -0.01975479 * AS, RZ = 0.00427372 * AS, SC = 0.252906278e-6;
  var N3 = F / (2 - F), AA = A / (1 + N3) * (1 + N3 * N3 / 4 + Math.pow(N3, 4) / 64);
  var Al = [N3 / 2 - 2 * N3 * N3 / 3 + 5 * Math.pow(N3, 3) / 16 + 41 * Math.pow(N3, 4) / 180, 13 * N3 * N3 / 48 - 3 * Math.pow(N3, 3) / 5 + 557 * Math.pow(N3, 4) / 1440, 61 * Math.pow(N3, 3) / 240 - 103 * Math.pow(N3, 4) / 140, 49561 * Math.pow(N3, 4) / 161280];
  function atanh(x) { return 0.5 * Math.log((1 + x) / (1 - x)); }
  function ecef(lat, lon) { var s = Math.sin(lat), c = Math.cos(lat), n = A / Math.sqrt(1 - E2 * s * s); return [n * c * Math.cos(lon), n * c * Math.sin(lon), n * (1 - E2) * s]; }
  function fromEcef(x, y, z) { var lon = Math.atan2(y, x), p = Math.sqrt(x * x + y * y), lat = Math.atan2(z, p * (1 - E2)); for (var i = 0; i < 8; i++) { var s = Math.sin(lat), n = A / Math.sqrt(1 - E2 * s * s); lat = Math.atan2(z + E2 * n * s, p); } return [lat, lon]; }
  // WGS84 (độ) -> { x: Bắc (X, 7 chữ số), y: Đông (Y, 6 chữ số) } theo kinh tuyến trục cm (độ)
  function fromWgs(latDeg, lonDeg, cm) {
    var e = ecef(latDeg * Math.PI / 180, lonDeg * Math.PI / 180), x1 = (e[0] - TX) / (1 + SC), y1 = (e[1] - TY) / (1 + SC), z1 = (e[2] - TZ) / (1 + SC);
    var g = fromEcef(x1 + RZ * y1 - RY * z1, -RZ * x1 + y1 + RX * z1, RY * x1 - RX * y1 + z1), lat = g[0], lon = g[1];
    var dl = lon - cm * Math.PI / 180, sn = Math.sin(lat), q = 2 * Math.sqrt(N3) / (1 + N3), t = Math.sinh(atanh(sn) - q * atanh(q * sn)), xi1 = Math.atan2(t, Math.cos(dl)), eta1 = atanh(Math.sin(dl) / Math.sqrt(1 + t * t)), xi = xi1, eta = eta1;
    for (var j = 1; j <= 4; j++) { xi += Al[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1); eta += Al[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1); }
    return { y: FE + K0 * AA * eta, x: K0 * AA * xi };   // Y = Đông, X = Bắc (quy ước VN-2000 ngược với bản vẽ CAD)
  }
  return { fromWgs: fromWgs };
})();
var cmKnown = null;
function cmNow() { return pkg && pkg.cm ? +pkg.cm : cmKnown; }
function vnPts(ll, cm) { return ll.map(function (c) { var r = VN.fromWgs(c[1], c[0], cm); return [r.y, r.x]; }); }
function areaVN(ll, cm) { var q = vnPts(ll, cm), a = 0; for (var i = 0; i < q.length; i++) { var j = (i + 1) % q.length; a += q[i][0] * q[j][1] - q[j][0] * q[i][1]; } return Math.abs(a) / 2; }
function lenVN(ll, cm) { var q = vnPts(ll, cm), t = 0; for (var i = 0; i < q.length; i++) { var j = (i + 1) % q.length; t += Math.hypot(q[j][0] - q[i][0], q[j][1] - q[i][1]); } return t; }
function gAreaOf(rl) { if (rl.length < 3) return 0; var cm = cmNow(); return cm ? areaVN(rl, cm) : areaOf(rl); }
function gLenOf(rl) { if (rl.length < 3) return 0; var cm = cmNow(); return cm ? lenVN(rl, cm) : lenOf(rl, true); }
function googleUrl(ll) { return 'https://www.google.com/maps?q=' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6); }
var PROV = [['An Giang',104.75],['Bạc Liêu',105],['Bắc Giang',107],['Bắc Kạn',106.5],['Bắc Ninh',105.5],['Bến Tre',105.75],['Bình Định',108.25],['Bình Dương',105.75],['Bình Phước',106.25],['Bình Thuận',108.5],['Bà Rịa - Vũng Tàu',107.75],['Cà Mau',104.5],['Cần Thơ',105],['Cao Bằng',105.75],['Đà Nẵng',107.75],['Đắk Lắk',108.5],['Đắk Nông',107.5],['Điện Biên',103],['Đồng Nai',107.75],['Đồng Tháp',105],['Gia Lai',108.5],['Hà Giang',105.5],['Hà Nam',105],['Hà Nội (gồm Hà Tây cũ)',105],['Hà Tĩnh',105.5],['Hải Dương',105.5],['Hải Phòng',105.75],['Hậu Giang',105],['Hòa Bình',106],['Hưng Yên',105.5],['Khánh Hòa',108.25],['Kiên Giang',104.5],['Kon Tum',107.5],['Lai Châu',103],['Lâm Đồng',107.75],['Lạng Sơn',107.25],['Lào Cai',104.75],['Long An',105.75],['Nam Định',105.5],['Nghệ An',104.75],['Ninh Bình',105],['Ninh Thuận',108.25],['Phú Thọ',104.75],['Phú Yên',108.5],['Quảng Bình',106],['Quảng Nam',107.75],['Quảng Ngãi',108],['Quảng Ninh',107.75],['Quảng Trị',106.25],['Sóc Trăng',105.5],['Sơn La',104],['Tây Ninh',105.5],['Thái Bình',105.5],['Thái Nguyên',106.5],['Thanh Hóa',105],['Thừa Thiên Huế',107],['Tiền Giang',105.75],['TP. Hồ Chí Minh',105.75],['Trà Vinh',105.5],['Tuyên Quang',106],['Vĩnh Long',105.5],['Vĩnh Phúc',105],['Yên Bái',104.75]];
function noAcc(t) { return String(t).toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function cmDialog() {   // chọn tỉnh để lấy kinh tuyến trục VN-2000 (bảng theo văn bản gốc); trả Promise<số|null>
  return new Promise(function (res) {
    var ov = document.createElement('div'); ov.id = 'cmDlg'; ov.style.cssText = 'position:fixed;inset:0;z-index:40;background:#000b;display:flex;align-items:flex-end;justify-content:center';
    var h = '<div class="mbox"><div class="mhead"><h3>Chọn tỉnh / thành phố</h3><button class="xbtn" id="cmX" aria-label="Đóng">&#10005;</button></div><p style="margin:0">Dùng để đổi tọa độ VN-2000 chính xác (kinh tuyến trục theo tỉnh). Chọn tỉnh <b>cũ</b> nơi dự án nằm (trước sáp nhập).</p>';
    h += '<input id="cmQ" placeholder="Gõ tên tỉnh để lọc…" style="width:100%;padding:11px;border-radius:10px;border:0;background:#ffffff14;color:var(--tx);font-size:16px"><div id="cmL" class="mgrid" style="grid-template-columns:repeat(2,1fr);max-height:46vh;overflow:auto"></div>';
    h += '<div style="display:flex;gap:8px;align-items:center"><span style="font-size:13px;color:var(--mut)">Hoặc nhập số độ:</span><input id="cmN" inputmode="decimal" placeholder="105.5" style="flex:1;padding:10px;border-radius:10px;border:0;background:#ffffff14;color:var(--tx);font-size:16px"><button id="cmOk">Dùng</button></div></div>';
    ov.innerHTML = h; document.body.appendChild(ov);
    var done = function (v) { ov.remove(); res(v); };
    var fill = function (q) {
      var L = ov.querySelector('#cmL'), k = noAcc(q || ''); L.innerHTML = '';
      PROV.forEach(function (p) { if (k && noAcc(p[0]).indexOf(k) < 0) return; var b = document.createElement('button'); b.className = 'tile'; b.style.minHeight = '54px'; b.innerHTML = '<span><b>' + p[0] + '</b><br><small style="color:var(--mut)">' + p[1] + '°</small></span>'; b.onclick = function () { done(p[1]); }; L.appendChild(b); });
      if (!L.children.length) L.innerHTML = '<p style="grid-column:1/-1">Không có tỉnh nào khớp.</p>';
    };
    fill(''); ov.querySelector('#cmQ').oninput = function () { fill(this.value); };
    ov.querySelector('#cmX').onclick = function () { done(null); };
    ov.querySelector('#cmOk').onclick = function () { var n = parseFloat(String(ov.querySelector('#cmN').value).replace(',', '.')); if (n > 100 && n < 112) done(n); else toast('Nhập số độ từ 100 đến 112'); };
  });
}
function getCm() {   // kinh tuyến trục: lấy từ gói (máy tính xuất), nếu gói cũ thì cho chọn tỉnh một lần
  if (pkg && pkg.cm) { cmKnown = +pkg.cm; return Promise.resolve(+pkg.cm); }
  return kvGet('cm').then(function (v) {
    if (v) { cmKnown = +v; return +v; }
    return cmDialog().then(function (n) { if (!(n > 100 && n < 112)) return null; kvSet('cm', n); cmKnown = n; return n; });
  });
}
function vnStr(c, cm) { var r = VN.fromWgs(c[1], c[0], cm); return { x: r.x.toFixed(3), y: r.y.toFixed(3) }; }

// ---------------------------------------------------------------- sửa số thửa, tải ảnh, xuất hồ sơ
function nameDialog(p) {
  var h = '<h3>Sửa số thửa</h3><p>Số thửa trong hồ sơ gốc: <b>' + esc(p.thua0 !== undefined ? p.thua0 : p.thua) + '</b></p>';
  h += '<input id="nmV" style="' + INP + '" placeholder="Số thửa mới" value="' + esc(p.thua || '') + '" autocomplete="off">';
  h += '<button id="nmOk" class="pri">Lưu</button>' + (p.thua0 !== undefined && p.thua !== p.thua0 ? '<button id="nmRs">Dùng lại số gốc</button>' : '') + '<button id="nmNo">Hủy</button>';
  dialog(h); $('nmNo').onclick = closeDlg;
  var go = function (v) { setEdit(p, { thua: v === p.thua0 ? null : v }); closeDlg(); if (sel === p) showSheet(); toast('Đã đổi số thửa'); };
  $('nmOk').onclick = function () {
    var v = $('nmV').value.trim(); if (!v) { toast('Chưa nhập số thửa'); return; }
    var dup = pkg.parcels.some(function (q) { return q !== p && String(q.thua) === v && String(q.to || '') === String(p.to || ''); });
    if (dup && !confirm('Đã có thửa số ' + v + ' trong tờ này. Vẫn dùng số này?')) return;
    go(v);
  };
  if ($('nmRs')) $('nmRs').onclick = function () { go(p.thua0); };
}
function saveBlob(blob, name) {
  try {
    var f = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], title: name }).catch(function () { });
  } catch (e) { }
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); return Promise.resolve();
}
function photosOf(p) {
  return photoAll().then(function (all) {
    var mine = all.filter(function (x) { return x.parcel === p.id || (p.anc || []).indexOf(x.parcel) >= 0; });
    return Promise.all(mine.map(function (x) { return x.data ? x : fetchPhotoData(x).catch(function () { return x; }); })).then(function () { return photoAll(); }).then(function (a2) {
      return a2.filter(function (x) { return (x.parcel === p.id || (p.anc || []).indexOf(x.parcel) >= 0) && x.data; });
    });
  });
}
function dataBlob(d) { return dataToBlob(d); }
function savePhotos(p) {
  photosOf(p).then(function (ph) {
    if (!ph.length) { toast('Thửa này chưa có ảnh'); return; }
    var files = ph.map(function (x, i) { return new File([dataBlob(x.data)], x.name || ('anh_' + (i + 1) + '.jpg'), { type: 'image/jpeg' }); });
    if (navigator.canShare && navigator.canShare({ files: files })) { navigator.share({ files: files, title: 'Ảnh thửa ' + (p.thua || p.id) }).catch(function () { }); return; }
    files.forEach(function (f, i) { setTimeout(function () { saveBlob(f, f.name); }, i * 400); });
    toast('Đang tải ' + files.length + ' ảnh…');
  });
}
var SK = { W: 480, H: 360 };
function sketchView(p) {   // khung nhìn chung cho sơ đồ thường và sơ đồ ảnh vệ tinh (mét Web-Mercator)
  var W = SK.W, H = SK.H, w = Math.max(p.bb[2] - p.bb[0], 4), h = Math.max(p.bb[3] - p.bb[1], 4), mg = 0.45;
  var cx = (p.bb[0] + p.bb[2]) / 2, cy = (p.bb[1] + p.bb[3]) / 2, k = Math.min(W / (w * (1 + 2 * mg)), H / (h * (1 + 2 * mg)));
  return { cx: cx, cy: cy, k: k, x0: cx - W / 2 / k, x1: cx + W / 2 / k, y0: cy - H / 2 / k, y1: cy + H / 2 / k };
}
function satImage(p) {   // ghép các ô ảnh vệ tinh thành 1 ảnh (data URL) đúng khung nhìn của sơ đồ; null nếu không tải được
  var v = sketchView(p), W = SK.W, H = SK.H, sc = 2;
  var z = Math.max(3, Math.min(19, Math.round(Math.log(TWO * v.k / 256) / Math.LN2))), n = Math.pow(2, z), tm = TWO / n;
  var tx0 = Math.floor((v.x0 + TWO / 2) / tm), tx1 = Math.floor((v.x1 + TWO / 2) / tm), ty0 = Math.floor((TWO / 2 - v.y1) / tm), ty1 = Math.floor((TWO / 2 - v.y0) / tm);
  while ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 30 && z > 3) { z--; n = Math.pow(2, z); tm = TWO / n; tx0 = Math.floor((v.x0 + TWO / 2) / tm); tx1 = Math.floor((v.x1 + TWO / 2) / tm); ty0 = Math.floor((TWO / 2 - v.y1) / tm); ty1 = Math.floor((TWO / 2 - v.y0) / tm); }
  var cv = document.createElement('canvas'); cv.width = W * sc; cv.height = H * sc; var c = cv.getContext('2d'); c.fillStyle = '#222'; c.fillRect(0, 0, cv.width, cv.height);
  var jobs = [], got = 0;
  for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++) (function (tx, ty) {
    if (ty < 0 || ty >= n) return; var xx = ((tx % n) + n) % n;
    jobs.push(new Promise(function (res) {
      var im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = function () { try { var sx = (tx * tm - TWO / 2 - v.x0) * v.k * sc, sy = (v.y1 - (TWO / 2 - ty * tm)) * v.k * sc, sz = tm * v.k * sc; c.drawImage(im, Math.floor(sx), Math.floor(sy), Math.ceil(sz) + 1, Math.ceil(sz) + 1); got++; } catch (e) { } res(); };
      im.onerror = function () { res(); }; setTimeout(res, 12000);
      im.src = SRC.sat.u.replace('{z}', z).replace('{x}', xx).replace('{y}', ty);
    }));
  })(tx, ty);
  return Promise.all(jobs).then(function () { if (!got) return null; try { return cv.toDataURL('image/jpeg', 0.82); } catch (e) { return null; } });
}
function sketchSvg(p, bg) {
  var r = ringLL(p); if (r.length < 3) return '';
  var v = sketchView(p), W = SK.W, H = SK.H, X = function (x) { return (x - v.x0) * v.k; }, Y = function (y) { return (v.y1 - y) * v.k; }, sat = !!bg;
  var path = function (pts) { var d = ''; for (var i = 0; i < pts.length; i += 2) d += (i ? 'L' : 'M') + X(pts[i]).toFixed(1) + ' ' + Y(pts[i + 1]).toFixed(1); return d + 'Z'; };
  var nb = '', nt = '';
  (pkg.parcels || []).forEach(function (q) {
    if (q === p || q.bb[2] < v.x0 || q.bb[0] > v.x1 || q.bb[3] < v.y0 || q.bb[1] > v.y1) return;
    nb += '<path d="' + path(q.pts) + '" fill="' + (sat ? '#ffffff' : '#9ca3af') + '" fill-opacity="' + (sat ? '.12' : '.25') + '" stroke="' + (sat ? '#fff' : '#6b7280') + '" stroke-width="1"/>';
    var qx = X(q.c[0]), qy = Y(q.c[1]); if (qx > 8 && qx < W - 8 && qy > 8 && qy < H - 8 && Math.min(q.bb[2] - q.bb[0], q.bb[3] - q.bb[1]) * v.k > 22)
      nt += '<text x="' + qx.toFixed(1) + '" y="' + qy.toFixed(1) + '" font-size="11" fill="' + (sat ? '#fff' : '#374151') + '" text-anchor="middle" stroke="' + (sat ? '#000' : '#fff') + '" stroke-width="2.5" paint-order="stroke">' + esc(q.thua || q.id) + '</text>';
  });
  var m = r.map(function (c) { return merc(c[0], c[1]); }), pp = []; m.forEach(function (q) { pp.push(q[0], q[1]); });
  var t = '', dots = '', lc = sat ? '#fff' : '#b45309', ec = sat ? '#fde047' : '#b45309';
  for (var i = 0; i < r.length; i++) {
    var j = (i + 1) % r.length, len = lenOf([r[i], r[j]], false); if (len < 1) continue;
    var ax = X(m[i][0]), ay = Y(m[i][1]), bx = X(m[j][0]), by = Y(m[j][1]), mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (Math.hypot(bx - ax, by - ay) < 26) continue;
    t += '<text x="' + mx.toFixed(1) + '" y="' + my.toFixed(1) + '" font-size="10" fill="' + (sat ? '#fde047' : '#b45309') + '" text-anchor="middle" stroke="' + (sat ? '#000' : '#fff') + '" stroke-width="3" paint-order="stroke">' + len.toFixed(1) + '</text>';
  }
  var cxm = 0, cym = 0; m.forEach(function (q) { cxm += q[0]; cym += q[1]; }); cxm /= m.length; cym /= m.length;
  m.forEach(function (q, i) {
    var x = X(q[0]), y = Y(q[1]), dx = x - X(cxm), dy = y - Y(cym), dl = Math.hypot(dx, dy) || 1, lx = x + dx / dl * 11, ly = y + dy / dl * 11 + 3.5;
    dots += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="#dc2626" stroke="#fff" stroke-width="1"/><text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="12" font-weight="700" fill="#dc2626" text-anchor="middle" stroke="#fff" stroke-width="3" paint-order="stroke">' + (i + 1) + '</text>';
  });
  var ctr = '<text x="' + X(p.c[0]).toFixed(1) + '" y="' + Y(p.c[1]).toFixed(1) + '" font-size="15" font-weight="700" fill="#111" text-anchor="middle" stroke="#fff" stroke-width="3.5" paint-order="stroke">' + esc(p.thua || p.id) + '</text>';
  if (sat) ctr = ctr.replace('fill="#111"', 'fill="#fff"').replace('stroke="#fff"', 'stroke="#000"');
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:560px;border:1px solid #ccc;background:#fafafa;display:block"' + ' xmlns="http://www.w3.org/2000/svg">' + (sat ? '<image href="' + bg + '" x="0" y="0" width="' + W + '" height="' + H + '"/>' : '') + nb + nt +
    '<path d="' + path(pp) + '" fill="' + (sat ? '#facc15' : '#fde68a') + '" fill-opacity="' + (sat ? '.25' : '.6') + '" stroke="' + lc + '" stroke-width="2.2"/>' + t + dots + ctr +
    '<text x="' + (W - 22) + '" y="22" font-size="13" text-anchor="middle" fill="' + (sat ? '#fff' : '#333') + '">&#8593;B</text><text x="8" y="' + (H - 8) + '" font-size="10" fill="' + (sat ? '#fff' : '#555') + '" stroke="' + (sat ? '#000' : 'none') + '" stroke-width="2" paint-order="stroke">Số đỏ: số điểm ranh (khớp bảng tọa độ) · số cạnh: chiều dài (m) · xám/trắng: thửa liền kề' + (sat ? ' · Ảnh: Esri' : '') + '</text></svg>';
}
function dossierHtml(p, ph, cm, bg) {
  if (cm) cmKnown = cm;
  var e = edits[p.id] || {}, rl = ringLL(p), gA = gAreaOf(rl), gP = gLenOf(rl), ll = unmerc(p.c[0], p.c[1]), s = stOf(p);
  var my = pins.filter(function (q) { return q.parcel === p.id || q.parcel === (p.thua0 !== undefined ? p.thua0 : p.thua) && false; });
  var row = function (a, b) { return '<tr><th>' + a + '</th><td>' + b + '</td></tr>'; };
  var h = '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hồ sơ thửa ' + esc(p.thua || p.id) + '</title><style>' +
    'body{font:14px/1.45 -apple-system,Segoe UI,Arial,sans-serif;max-width:780px;margin:0 auto;padding:18px;color:#111}h1{font-size:20px;text-align:center;margin:4px 0}h2{font-size:15px;border-bottom:2px solid #6d28d9;padding-bottom:3px;margin:18px 0 8px;color:#4c1d95}' +
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top}th{width:34%;background:#f3f0ff;font-weight:600}.st span{display:inline-block;padding:4px 10px;margin:2px;border-radius:14px;background:#eee;color:#666}.st span.on{background:#6d28d9;color:#fff;font-weight:700}' +
    '.ph{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.ph figure{margin:0;break-inside:avoid}.ph img{width:100%;border-radius:6px}figcaption{font-size:12px;color:#555}.sub{text-align:center;color:#555}@media print{body{padding:0}}</style></head><body>';
  h += '<h1>HỒ SƠ THỬA ĐẤT</h1><div class="sub">Tờ ' + esc(p.to || '-') + ' · Thửa <b>' + esc(p.thua || p.id) + '</b>' + (p.thua0 !== undefined && p.thua !== p.thua0 ? ' (số gốc ' + esc(p.thua0) + ')' : '') + (p.split ? ' · thửa tách/nhập' : '') + '</div>';
  h += '<h2>1. Chủ sử dụng</h2><table>' + row('Họ tên', esc(ownerOf(p) || '(chưa rõ)')) + row('Số điện thoại', esc(e.phone || '')) + row('CCCD / CMND', esc(e.cccd || '')) + row('Địa chỉ thường trú', esc(e.addr || '')) + '</table>';
  h += '<h2>2. Thửa đất</h2><table>' + row('Loại đất', esc(p.loai || '-')) + row('Diện tích theo hồ sơ (nhãn)', f1(p.dtNhan) + ' m²') + row('Diện tích thu hồi', '<b>' + f1(p.dtThuHoi) + ' m²</b>') + row('Diện tích còn lại', f1(p.dtConLai) + ' m²') +
    row('Diện tích theo ranh trên bản đồ' + (cm ? ' (tính theo VN-2000)' : ''), f1(gA) + ' m²' + (p.dtNhan > 0 ? ' <small>(chênh so với hồ sơ ' + (gA - p.dtNhan >= 0 ? '+' : '') + f1(gA - p.dtNhan) + ' m²; diện tích pháp lý lấy theo hồ sơ/nhãn)</small>' : '')) + row('Chu vi', f1(gP) + ' m') + (cm ? row('Tọa độ tâm thửa VN-2000 (KTT ' + cm + '°)', 'X = ' + vnStr(ll, cm).x + ' m<br>Y = ' + vnStr(ll, cm).y + ' m') : '') + row('Vị trí (WGS84)', ll[1].toFixed(6) + ', ' + ll[0].toFixed(6)) + row('Bản đồ Google', '<a href="' + googleUrl(ll) + '">Mở vị trí thửa trên Google Maps</a><br><a href="https://www.google.com/maps/dir/?api=1&destination=' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6) + '">Chỉ đường đến thửa</a>') + '</table>';
  if (cm && rl.length > 2) { h += '<h2>2b. Tọa độ các điểm ranh (VN-2000, KTT ' + cm + '°, múi chiếu 3°, k = 0,9999)</h2><table><tr><th style="width:18%">Điểm</th><th>X (Bắc) m</th><th>Y (Đông) m</th></tr>' + rl.map(function (c, i) { var v = vnStr(c, cm); return '<tr><td>' + (i + 1) + '</td><td>' + v.x + '</td><td>' + v.y + '</td></tr>'; }).join('') + '</table>'; }
  h += '<h2>3. Sơ đồ thửa (có số điểm và thửa liền kề)</h2>' + sketchSvg(p) + (bg ? '<h2>3b. Sơ đồ thửa trên ảnh vệ tinh</h2>' + sketchSvg(p, bg) : '');
  h += '<h2>4. Tiến độ</h2><div class="st">' + ST.map(function (t, i) { return '<span class="' + (i === s ? 'on' : '') + '">' + esc(t) + '</span>'; }).join('') + '</div><p>Ghi chú: ' + (esc(noteOf(p)) || '<i>không</i>') + '</p>' + (e.time ? '<p style="color:#666">Cập nhật lần cuối: ' + esc(e.time) + '</p>' : '');
  if (my.length) h += '<h2>5. Vướng mắc</h2><table>' + my.map(function (q) { return row(esc(q.type) + '<br><small>' + esc(q.time) + '</small>', esc(q.note || '')); }).join('') + '</table>';
  h += '<h2>' + (my.length ? '6' : '5') + '. Ảnh hiện trường (' + ph.length + ')</h2>' + (ph.length ? '<div class="ph">' + ph.map(function (x) { var l = x.loc; return '<figure><img src="' + x.data + '"><figcaption>' + esc(x.time) + (l ? ' · ' + l.lat.toFixed(6) + ', ' + l.lon.toFixed(6) : '') + '</figcaption></figure>'; }).join('') + '</div>' : '<p><i>Chưa có ảnh.</i></p>');
  h += '<p style="margin-top:24px;color:#777;font-size:12px">Xuất ngày ' + esc(stamp()) + ' từ ứng dụng GPMB hiện trường. Số liệu diện tích theo ranh chỉ mang tính tham khảo, không thay thế số liệu đo đạc chính thức.</p></body></html>';
  return h;
}
function dossierDialog(p) {
  toast('Đang tạo hồ sơ…');
  photosOf(p).then(function (ph) { return getCm().then(function (cm) { return satImage(p).catch(function () { return null; }).then(function (bg) { return [ph, cm, bg]; }); }); }).then(function (r) {
    var ph = r[0], cm = r[1], bg = r[2];
    var html = dossierHtml(p, ph, cm, bg), blob = new Blob([html], { type: 'text/html' }), nm = 'HoSo_To' + (p.to || 'x') + '_Thua' + String(p.thua || p.id).replace(/[^\w.-]/g, '_') + '.html';
    dialog('<h3>Hồ sơ thửa ' + esc(p.thua || p.id) + '</h3><p>Gồm thông tin chủ hộ, diện tích, sơ đồ thửa có số điểm, thửa liền kề và ảnh vệ tinh' + (bg ? '' : ' (chưa tải được ảnh vệ tinh — cần có mạng)') + ', link Google Maps, tiến độ, ghi chú và ' + ph.length + ' ảnh.</p><button id="dsSave" class="pri">Lưu / chia sẻ file hồ sơ (.html)</button><button id="dsOpen">Mở để in hoặc lưu PDF</button><button id="dsNo">Đóng</button>');
    $('dsNo').onclick = closeDlg;
    $('dsSave').onclick = function () { saveBlob(blob, nm); };
    $('dsOpen').onclick = function () { var u = URL.createObjectURL(blob), w = window.open(u, '_blank'); if (!w) saveBlob(blob, nm); };
  });
}

// ---------------------------------------------------------------- ảnh
function getLoc(p, cb) {
  if (!opts.photoLoc) { cb(null); return; }
  var parcelLoc = function () { var ll = unmerc(p.c[0], p.c[1]); return { lat: ll[1], lon: ll[0], acc: 0, src: 'parcel' }; };
  if (me && Date.now() - (me.t || 0) < 15000) { cb({ lat: me.lat, lon: me.lon, acc: me.acc, src: 'gps' }); return; }
  if (!navigator.geolocation) { cb(parcelLoc()); return; }
  var done = false, tm = setTimeout(function () { if (!done) { done = true; cb(parcelLoc()); } }, 7000);
  navigator.geolocation.getCurrentPosition(function (pos) { if (done) return; done = true; clearTimeout(tm); cb({ lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy || 0, src: 'gps' }); },
    function () { if (done) return; done = true; clearTimeout(tm); cb(parcelLoc()); }, { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 });
}
function addPhotoFile(p, f, done) {
  var rd = new FileReader();
  rd.onload = function () {
    var im = new Image(); im.onload = function () {
      getLoc(p, function (loc) {
        var k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        var cx2 = c.getContext('2d'); cx2.drawImage(im, 0, 0, c.width, c.height); var t = stamp();
        if (opts.photoStamp) {
          var lines = ['Tờ ' + (p.to || '-') + ' / Thửa ' + (p.thua || p.id) + '   ' + t]; if (loc) lines.push(loc.lat.toFixed(6) + ', ' + loc.lon.toFixed(6) + (loc.src === 'parcel' ? ' (ước lượng)' : ' (±' + Math.round(loc.acc) + ' m)'));
          var fs = Math.max(14, Math.round(c.width / 38)), hh = fs * 1.5 * lines.length + 8; cx2.fillStyle = 'rgba(0,0,0,.55)'; cx2.fillRect(0, c.height - hh, c.width, hh);
          cx2.fillStyle = '#fff'; cx2.font = 'bold ' + fs + 'px sans-serif'; cx2.textBaseline = 'top'; lines.forEach(function (ln, i) { cx2.fillText(ln, 8, c.height - hh + 6 + i * fs * 1.5); });
        }
        var uid = 'ph' + Date.now() + Math.floor(Math.random() * 1000);
        photoAdd({ uid: uid, parcel: p.id, time: t, name: 'anh_' + p.id.replace(/[^\w]/g, '_') + '_' + uid + '.jpg', data: c.toDataURL('image/jpeg', 0.72), loc: loc, up: 0 }).then(function () { done(); });
      });
    }; im.src = rd.result;
  };
  rd.readAsDataURL(f);
}
$('fPhoto').onchange = function () {
  var fs = Array.prototype.slice.call(this.files || []); this.value = ''; if (!fs.length || !sel) return; var p = sel, n = 0;
  toast((opts.photoLoc ? 'Đang lấy vị trí và lưu ' : 'Đang lưu ') + fs.length + ' ảnh…');
  var chain = Promise.resolve();
  fs.forEach(function (f) { chain = chain.then(function () { return new Promise(function (ok) { addPhotoFile(p, f, function () { n++; ok(); }); }); }); });
  chain.then(function () { toast('Đã lưu ' + n + ' ảnh' + (opts.photoLoc ? ' kèm vị trí' : '')); if (sel === p) loadThumbs(p); schedulePush(); });
};
$('fGallery').onchange = $('fPhoto').onchange;

// ---------------------------------------------------------------- ghim vướng mắc
function pinDialog(p) {
  var h = '<h3>Ghim vướng mắc</h3><select id="pt">' + PIN_TYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select><textarea id="pn" placeholder="Mô tả vướng mắc…"></textarea>';
  h += '<p>' + (me ? 'Ghim tại vị trí GPS hiện tại (±' + Math.round(me.acc) + ' m).' : (p ? 'Chưa có GPS: ghim tại tâm thửa.' : 'Chưa có GPS: ghim tại giữa màn hình.')) + '</p><button id="pOk" class="pri">Ghim</button><button id="pNo">Hủy</button>';
  dialog(h);
  $('pNo').onclick = closeDlg;
  $('pOk').onclick = function () {
    var ll = me ? [me.lon, me.lat] : (p ? unmerc(p.c[0], p.c[1]) : unmerc(view.cx, view.cy));
    pins.push({ id: 'P' + Date.now(), lon: ll[0], lat: ll[1], type: $('pt').value, note: $('pn').value, time: stamp(), parcel: p ? p.id : '', _d: ++dirtySeq });
    kvSet('pins', pins); schedulePush(); closeDlg(); header(); draw(); toast('Đã ghim vướng mắc');
  };
}
$('bPin').onclick = function () { pinDialog(sel); };
function dialog(h) {
  var b = $('dBody'), open = !$('dlg').classList.contains('hide'); b.classList.toggle('re', open);   // vẽ lại khi đang mở: không chạy lại hiệu ứng vào
  b.innerHTML = h; $('dlg').classList.remove('hide');
  Array.prototype.forEach.call(b.querySelectorAll('button'), function (x) { var t = (x.textContent || '').replace(/^[^A-Za-zÀ-ỹ]+/, ''); if (/^(Xóa|Xoá|Xoa)\b/.test(t) || /Del/.test(x.id || '')) x.classList.add('dng'); });
}
function closeDlg() { $('dlg').classList.add('hide'); }
$('dlg').onclick = function (e) { if (e.target === this) closeDlg(); };

// ---------------------------------------------------------------- GPS
$('bLoc').onclick = function () {
  if (!navigator.geolocation) { toast('Thiết bị không hỗ trợ GPS'); return; }
  if (watchId == null) {
    watchId = navigator.geolocation.watchPosition(function (pos) {
      var first = !me; me = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy || 20, t: Date.now() };
      $('bLoc').classList.add('on'); if (first) { var m = merc(me.lon, me.lat); view.cx = m[0]; view.cy = m[1]; view.s = Math.max(view.s, 1.5); } draw();
    }, function (err) { toast(err.code === 1 ? 'Chưa cho phép định vị: Cài đặt > Safari > Vị trí' : 'Không lấy được vị trí'); watchId = null; $('bLoc').classList.remove('on'); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    toast('Đang lấy vị trí…');
  } else if (me) { var m = merc(me.lon, me.lat); view.cx = m[0]; view.cy = m[1]; draw(); }
};
$('bFit').onclick = fit;
$('bBase').onclick = function () { if (cadView && dxf) { ED_SET.cmap = ED_SET.cmap === 'none' ? 'sat' : ED_SET.cmap === 'sat' ? 'osm' : 'none'; edSetSave(); toast('Ảnh nền bản vẽ: ' + (ED_SET.cmap === 'sat' ? 'vệ tinh' : ED_SET.cmap === 'osm' ? 'đường phố' : 'không (nền đen/trắng)')); return; } base = base === 'sat' ? 'osm' : base === 'osm' ? 'none' : 'sat'; localStorage.setItem('gpmb.base', base); tiles = {}; tileN = 0; draw(); toast('Nền: ' + (base === 'sat' ? 'ảnh vệ tinh' : base === 'osm' ? 'bản đồ đường' : 'không nền')); };

// ---------------------------------------------------------------- tìm kiếm
$('q').addEventListener('input', function () {
  var k = norm(this.value).trim(), r = $('res'); r.innerHTML = ''; if (!k || !pkg) { r.style.display = 'none'; return; }
  var ks = k.split(/\s+/), found = pkg.parcels.filter(function (p) { return ks.every(function (t) { return p.key.indexOf(t) >= 0; }); }).slice(0, 12);
  if (!found.length) { r.innerHTML = '<div>Không tìm thấy</div>'; r.style.display = 'block'; return; }
  found.forEach(function (p) { var d = document.createElement('div'); d.innerHTML = '<b>' + esc((p.to ? p.to + '/' : '') + (p.thua || p.id)) + '</b> · ' + esc(ownerOf(p)) + '<small>' + esc(p.loai) + ' · ' + ST[stOf(p)] + '</small>'; d.onclick = function () { r.style.display = 'none'; $('q').value = ''; $('q').blur(); select(p, true); }; r.appendChild(d); });
  r.style.display = 'block';
});

// ---------------------------------------------------------------- menu: nạp / gửi / xóa
$('bMenu').onclick = function () { menuInfo(); $('menu').classList.remove('hide'); };
$('mClose').onclick = function () { $('menu').classList.add('hide'); };
$('menu').onclick = function (e) { if (e.target === this) this.classList.add('hide'); };
function menuInfo() {
  var ne = Object.keys(edits).length; $('mInfo').textContent = (pkg ? 'Gói: ' + (pkg.name || '') + ' · ' + pkg.parcels.length + ' thửa. ' : 'Chưa có gói. ') + 'Đã cập nhật ' + ne + ' thửa, ' + pins.length + ' ghim, ' + shapes.length + ' hình vẽ, ' + splits.length + ' lần tách thửa. ' + cloudText() + ' ' + (noDb ? ' (Máy không cho lưu lâu dài - dữ liệu mất khi đóng ứng dụng.)' : '');
}
$('mLoad').onclick = function () { $('fLoad').click(); };
$('fLoad').onchange = function () {
  var f = this.files && this.files[0]; this.value = ''; if (!f) return; var rd = new FileReader();
  rd.onload = function () { try { loadPackage(JSON.parse(rd.result)); } catch (e) { toast('File không đọc được: ' + e.message); } };
  rd.readAsText(f, 'utf-8');
};
$('mUrl').onclick = function () {
  var u = prompt('Dán đường dẫn (link) tới file gói dữ liệu .json:'); if (!u) return;
  fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(loadPackage).catch(function (e) { toast('Không tải được: ' + e.message); });
};
function loadPackage(j) {
  if (!j || j.kind !== 'gpmb-package' || !Array.isArray(j.parcels)) throw new Error('không phải gói dữ liệu GPMB');
  var had = Object.keys(edits).length + pins.length + shapes.length + splits.length; var same = !pkg || pkg.name === j.name;   // chưa có gói nào: giữ các cập nhật đã nhận từ nhóm
  if (had && !same && !confirm('Máy đang có ' + had + ' cập nhật/ghim chưa gửi về. Nạp gói khác sẽ XÓA chúng. Tiếp tục?')) return;
  if (!same) { edits = {}; pins = []; shapes = []; splits = []; tomb = []; photoClear(); kvSet('edits', edits); kvSet('pins', pins); kvSet('shapes', shapes); kvSet('splits', splits); kvSet('tomb', tomb); }
  // trạng thái trong gói chỉ là mốc ban đầu; cập nhật đã làm trên máy được giữ nguyên khi nạp lại cùng gói
  // lưu bản gốc, vì setPkg sẽ biến đổi j (mảng toạ độ -> typed array)
  kvSet('pkg', JSON.parse(JSON.stringify(j))); setPkg(j); $('menu').classList.add('hide'); toast('Đã nạp ' + pkg.parcels.length + ' thửa');
}
$('mDemo').onclick = function () { loadPackage(demo()); };
$('mClear').onclick = function () {
  if (!confirm('Xóa toàn bộ gói dữ liệu, cập nhật, ghim và ảnh trên máy này?')) return;
  pkg = null; edits = {}; pins = []; shapes = []; splits = []; tomb = []; hist = []; sel = null; byId = {}; Promise.all([kvSet('pkg', null), kvSet('edits', {}), kvSet('pins', []), kvSet('shapes', []), kvSet('splits', []), kvSet('tomb', []), kvSet('hist', []), photoClear()]).then(function () { $('chips').innerHTML = ''; $('pkgName').textContent = 'GPMB Hiện trường'; hideSheet(); header(); fit(); $('menu').classList.add('hide'); toast('Đã xóa'); });
};
function hv(k, v) { if (v === null || v === undefined || v === '') return '<i>(trống)</i>'; if (k === 'cut') return f1(+v) + ' m²'; return k === 'status' ? esc(ST[+v] || v) : esc(String(v).length > 60 ? String(v).slice(0, 59) + '…' : v); }
$('mHist').onclick = function () {
  $('menu').classList.add('hide');
  var h = '<h3>Nhật ký thay đổi</h3><p>' + hist.length + ' thay đổi gần nhất trên máy này. Bấm <b>Hoàn tác</b> để trả về giá trị cũ.</p><div style="max-height:55vh;overflow:auto">';
  if (!hist.length) h += '<p><i>Chưa có thay đổi.</i></p>';
  hist.slice(0, 60).forEach(function (x, i) {
    h += '<div style="border-bottom:1px solid #334;padding:6px 0;font-size:13px"><b>Thửa ' + esc(x.thua) + '</b>' + (x.to ? ' (tờ ' + esc(x.to) + ')' : '') + ' · ' + esc(FLD[x.k] || x.k) + '<br><span style="color:#9aa0b8">' + esc(x.t) + ' · ' + esc(x.by || '') + '</span><br>' + hv(x.k, x.o) + ' &rarr; <b>' + hv(x.k, x.n) + '</b> <button data-u="' + i + '" style="float:right;padding:2px 10px">Hoàn tác</button></div>';
  });
  dialog(h + '</div><button id="hClose">Đóng</button>'); $('hClose').onclick = closeDlg;
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-u]'), function (b) {
    b.onclick = function () {
      var x = hist[+b.getAttribute('data-u')], p = byId[x.pid]; if (!p) { toast('Không tìm thấy thửa'); return; }
      var o = {}; o[x.k] = x.o; setEdit(p, o, true); hist.splice(+b.getAttribute('data-u'), 1); kvSet('hist', hist); toast('Đã hoàn tác'); if (sel === p) showSheet(); $('mHist').onclick();
    };
  });
};

// ---------------------------------------------------------------- nhiều dự án trên máy
function projName() { var q = projs.filter(function (x) { return x.id === curProj; })[0]; return q ? q.name : ''; }
function projDialog() {
  var h = '<h3>Dự án trên máy</h3><p>Mỗi dự án có gói thửa, cập nhật, ghim, hình vẽ, ảnh và bản vẽ nền riêng.</p><div style="max-height:45vh;overflow:auto">';
  projs.forEach(function (q) {
    h += '<div style="border-bottom:1px solid #334;padding:8px 0"><b>' + esc(q.name) + '</b>' + (q.id === curProj ? ' <span style="color:#4ade80">(đang mở)</span>' : '') + '<div style="margin-top:5px">' +
      (q.id === curProj ? '' : '<button data-o="' + q.id + '" style="padding:3px 12px">Mở</button> ') + '<button data-r="' + q.id + '" style="padding:3px 12px">Đổi tên</button> ' + (projs.length > 1 ? '<button data-d="' + q.id + '" class="warn" style="padding:3px 12px">Xóa</button>' : '') + '</div></div>';
  });
  dialog(h + '</div><button id="pjNew" class="pri">+ Dự án mới</button><button id="pjNo">Đóng</button>');
  $('pjNo').onclick = closeDlg;
  $('pjNew').onclick = function () { var n = prompt('Tên dự án mới:', 'Dự án ' + (projs.length + 1)); if (!n || !n.trim()) return; var id = 'p' + Date.now().toString(36); projs.push({ id: id, name: n.trim() }); curProj = id; projSave(); location.reload(); };
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-o]'), function (b) { b.onclick = function () { curProj = b.getAttribute('data-o'); projSave(); location.reload(); }; });
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-r]'), function (b) { b.onclick = function () { var q = projs.filter(function (x) { return x.id === b.getAttribute('data-r'); })[0], n = prompt('Tên dự án:', q.name); if (n && n.trim()) { q.name = n.trim(); projSave(); header(); projDialog(); } }; });
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-d]'), function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-d'), q = projs.filter(function (x) { return x.id === id; })[0];
      if (!confirm('Xóa dự án "' + q.name + '" khỏi máy này (gói, cập nhật, ghim, ảnh)? Không hoàn tác được.')) return;
      projs = projs.filter(function (x) { return x.id !== id; }); kvDelProj(id).then(function () { return photoClear(id); }).then(function () { if (curProj === id) curProj = projs[0].id; projSave(); location.reload(); });
    };
  });
}

// ---------------------------------------------------------------- bản vẽ nền DXF (đọc trực tiếp trên điện thoại)
var dxf = null;   // { name, layers: { ten: { c, on, L: [{b, p}], T: [{x,y,t,h}] } } } - tọa độ Web-Mercator
var ACI = { 1: '#ff3b30', 2: '#ffd60a', 3: '#30d158', 4: '#64d2ff', 5: '#0a84ff', 6: '#bf5af2', 7: '#ffffff', 8: '#8e8e93', 9: '#c7c7cc' };
function aciRgb(n) {
  n = Math.abs(n | 0); if (n >= 250 && n <= 255) { var gy = [51, 91, 132, 173, 214, 255][n - 250]; return 'rgb(' + gy + ',' + gy + ',' + gy + ')'; }
  var i = n - 10, h = Math.floor(i / 10) * 15, k = i % 10, sat = k % 2 ? 0.5 : 1, val = [1, 1, 0.65, 0.65, 0.5, 0.5, 0.3, 0.3, 0.15, 0.15][k], c = val * sat, hh = h / 60, x = c * (1 - Math.abs(hh % 2 - 1)), m = val - c, r = 0, gg = 0, b = 0;
  if (hh < 1) { r = c; gg = x; } else if (hh < 2) { r = x; gg = c; } else if (hh < 3) { gg = c; b = x; } else if (hh < 4) { gg = x; b = c; } else if (hh < 5) { r = x; b = c; } else { r = c; b = x; }
  return 'rgb(' + Math.round((r + m) * 255) + ',' + Math.round((gg + m) * 255) + ',' + Math.round((b + m) * 255) + ')';
}
function aciCol(n) { return ACI[n] || (n >= 10 && n <= 255 ? aciRgb(n) : null) || ['#ffffff', '#ff9f0a', '#a3e635', '#2dd4bf', '#f472b6', '#60a5fa'][Math.abs(n | 0) % 6]; }
function parseDxf(txt) {
  var ln = txt.split(/\r?\n/), n = ln.length, i = 0, sec = '', ents = [], cur = null, poly = null, lay = null, lcol = {}, llt = {}, wantSec = false;
  function flush() { if (cur && cur.t !== 'VERTEX') ents.push(cur); cur = null; }
  while (i + 1 < n) {
    var c = parseInt(ln[i], 10), v = ln[i + 1]; i += 2; if (isNaN(c)) continue;
    if (c === 0) {
      v = v.trim(); flush(); lay = null;
      if (v === 'SECTION') { wantSec = true; continue; } if (v === 'ENDSEC') { sec = ''; continue; } if (v === 'EOF') break;
      if (sec === 'TABLES' && v === 'LAYER') { lay = { n: '', c: 7, lt: '' }; continue; }
      if (sec !== 'ENTITIES') continue;
      if (v === 'SEQEND') { if (poly) { ents.push(poly); poly = null; } continue; }
      if (v === 'VERTEX') { cur = { t: 'VERTEX', x: [], y: [] }; continue; }
      cur = { t: v, l: '0', x: [], y: [], f: 0 }; if (v === 'POLYLINE') { poly = cur; cur = null; }
      continue;
    }
    if (wantSec && c === 2) { sec = v.trim(); wantSec = false; continue; }
    if (lay) { if (c === 2) lay.n = v.trim(); else if (c === 62) lay.c = Math.abs(parseInt(v, 10)) || 7; else if (c === 6) lay.lt = v.trim(); if (lay.n) { lcol[lay.n] = lay.c; llt[lay.n] = lay.lt; } continue; }
    if (!cur) { if (poly && c === 70) poly.f = parseInt(v, 10) || 0; else if (poly && c === 8) poly.l = v.trim(); continue; }
    if (cur.t === 'VERTEX') { if (c === 10) poly.x.push(parseFloat(v)); else if (c === 20) poly.y.push(parseFloat(v)); continue; }
    if (c === 8) cur.l = v.trim(); else if (c === 2 && cur.t === 'INSERT') cur.nm = v.trim(); else if (c === 10) cur.x.push(parseFloat(v)); else if (c === 20) cur.y.push(parseFloat(v)); else if (c === 11) cur.x1 = parseFloat(v); else if (c === 21) cur.y1 = parseFloat(v);
    else if (c === 70) cur.f = parseInt(v, 10) || 0; else if (c === 6) cur.lt = v.trim(); else if (c === 62) cur.col = parseInt(v, 10); else if (c === 72) cur.ha = parseInt(v, 10) || 0; else if (c === 73) cur.va = parseInt(v, 10) || 0; else if (c === 71) cur.at = parseInt(v, 10) || 0; else if (c === 40) cur.h = parseFloat(v); else if (c === 1 || c === 3) cur.s = (c === 3 ? (cur.s || '') : '') + v; else if (c === 50) cur.a0 = parseFloat(v); else if (c === 51) cur.a1 = parseFloat(v);
  }
  flush(); if (poly) ents.push(poly); return { ents: ents, lcol: lcol, llt: llt };
}

// ---- sửa lỗi font tiếng Việt TCVN3 (ABC) trong bản vẽ cũ: chữ hiện “NguyÔn”, “§ç ThÞ”…
var TCVN_MAP = (function () {
  var t = 'A1Ă A2Â A3Ê A4Ô A5Ơ A6Ư A7Đ A8ă A9â AAê ABô ACơ ADư AEđ B5à B6ả B7ã B8á B9ạ BBằ BCẳ BDẵ BEắ C6ặ C7ầ C8ẩ C9ẫ CAấ CBậ CCè CEẻ CFẽ D0é D1ẹ D2ề D3ể D4ễ D5ế D6ệ D7ì D8ỉ DCĩ DDí DEị DFò E1ỏ E2õ E3ó E4ọ E5ồ E6ổ E7ỗ E8ố E9ộ EAờ EBở ECỡ EDớ EEợ EFù F1ủ F2ũ F3ú F4ụ F5ừ F6ử F7ữ F8ứ F9ự FAỳ FBỷ FCỹ FDý FEỵ'.split(' '), m = {};
  t.forEach(function (x) { m[String.fromCharCode(parseInt(x.slice(0, 2), 16))] = x.charAt(2); }); return m;
})();
var TCVN_KEY = new RegExp('[' + Object.keys(TCVN_MAP).join('') + ']'), TCVN_ALL = new RegExp('[' + Object.keys(TCVN_MAP).join('') + ']', 'g');
var TCVN_OK = 'ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúý';
function tcvnFix(t, force) {
  t = String(t == null ? '' : t); if (!TCVN_KEY.test(t)) return t;
  if (!force && /[Ā-ỿ]/.test(t)) return t;      // đã là Unicode tiếng Việt
  if (force && /[Ā-ỿ]/.test(t) && !/[¡-þ]/.test(t)) return t;
  var ind = false; for (var i = 0; i < t.length; i++) { var c = t.charAt(i); if (TCVN_MAP[c] && TCVN_OK.indexOf(c) < 0) { ind = true; break; } }
  if (!ind && !force) return t;
  var r = t.replace(TCVN_ALL, function (c) { return TCVN_MAP[c]; });
  if (!/[a-z]/.test(t) && /[A-Z]/.test(t)) r = r.toUpperCase();   // font hoa TCVN3 (.VnH…) chỉ có chữ in hoa
  return r;
}
function dxfFixFonts(d) {
  if (!d || d.tcv) return; var n = 0; Object.keys(d.layers).forEach(function (k) { d.layers[k].T.forEach(function (o) { var v = tcvnFix(o.t, false); if (v !== o.t) { o.t = v; n++; } }); }); d.tcv = 1; if (n) kvSet('dxf', d);
}
function dxfDecode(buf) { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { try { return new TextDecoder('windows-1252').decode(buf); } catch (e2) { return new TextDecoder('latin1').decode(buf); } } }
function dxfText(s) { return tcvnFix(String(s || '').replace(/\\U\+([0-9A-Fa-f]{4})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/\\P/g, ' ').replace(/\{?\\[A-Za-z][^;]*;/g, '').replace(/[{}]/g, '').replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').trim(), false); }
// VN-2000 -> WGS84 bằng lặp Newton (dùng chính hàm thuận VN.fromWgs đã kiểm chứng)
function vnToWgs(N, E, cm, ref) {
  var lat = ref.lat, lon = ref.lon, J = ref.J;
  for (var it = 0; it < 8; it++) {
    var f = VN.fromWgs(lat, lon, cm), dn = N - f.x, de = E - f.y; if (Math.abs(dn) < 0.002 && Math.abs(de) < 0.002) break;
    lat += J[0] * dn + J[1] * de; lon += J[2] * dn + J[3] * de;
  }
  return [lon, lat];
}
function vnRef(N, E, cm) {   // điểm xuất phát và ma trận ngược (đạo hàm số)
  var lat = N / 110574, lon = cm + (E - 500000) / (111320 * Math.cos(lat * D2R)), h = 1e-5, f0 = VN.fromWgs(lat, lon, cm), fa = VN.fromWgs(lat + h, lon, cm), fo = VN.fromWgs(lat, lon + h, cm);
  var a = (fa.x - f0.x) / h, b = (fo.x - f0.x) / h, c = (fa.y - f0.y) / h, d = (fo.y - f0.y) / h, det = a * d - b * c;
  return { lat: lat, lon: lon, J: [d / det, -b / det, -c / det, a / det] };
}
function buildDxf(name, txt, cm) { return buildFromEnts(name, parseDxf(txt), cm); }
function buildFromEnts(name, P, cm) {
  var E = P.ents, xs = [], ys = [];
  E.forEach(function (e) { for (var k = 0; k < e.x.length && xs.length < 4000; k++) { xs.push(e.x[k]); ys.push(e.y[k]); } });
  if (!xs.length) throw new Error('Không thấy đối tượng nào (file DXF dạng nhị phân hoặc rỗng?)');
  var mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length, mode, ref = null;
  if (mx > 90 && mx < 120 && my > 5 && my < 25) mode = 'wgs';
  else { mode = (my > 1e6 && mx < 1e6) ? 'en' : (mx > 1e6 && my < 1e6) ? 'ne' : ''; if (!mode) throw new Error('Không nhận ra hệ tọa độ (cần VN-2000 hoặc kinh/vĩ độ)'); if (!cm) { var er = new Error('Cần kinh tuyến trục VN-2000'); er.needCm = true; throw er; } }
  if (mode !== 'wgs') ref = vnRef(mode === 'en' ? my : mx, mode === 'en' ? mx : my, cm);
  var cv = function (x, y) { var ll = mode === 'wgs' ? [x, y] : (mode === 'en' ? vnToWgs(y, x, cm, ref) : vnToWgs(x, y, cm, ref)); return merc(ll[0], ll[1]); };
  var layers = {}, ent = 0, leaders = [], insRaw = P.ins0 || E.filter(function (e) { return e.t === 'INSERT' && e.x.length; }).map(function (e) { return { x: e.x[0], y: e.y[0], l: e.l || '0', n: e.nm || '' }; });
  var get = function (l) { return layers[l] || (layers[l] = { c: aciCol(P.lcol[l] || 7), on: true, L: [], T: [] }); };
  var sc = 1; try { var q0 = cv(xs[0], ys[0]), l0 = unmerc(q0[0], q0[1]); sc = 1 / Math.cos(l0[1] * D2R); } catch (e0) { }
  var curDash = 0, DASHRX = /dash|hidden|center|phantom|dot|divide|border|iso0[2-9]|iso1/i;
  var addL = function (l, pts, col) { if (pts.length < 4) return; var b = [1e18, 1e18, -1e18, -1e18]; for (var k = 0; k < pts.length; k += 2) { b[0] = Math.min(b[0], pts[k]); b[2] = Math.max(b[2], pts[k]); b[1] = Math.min(b[1], pts[k + 1]); b[3] = Math.max(b[3], pts[k + 1]); } var ob = { b: b, p: pts }; if (curDash) ob.d = 1; if (col > 0 && col < 256) ob.k = aciCol(col); get(l).L.push(ob); ent++; };
  E.forEach(function (e) {
    var t = e.t, l = e.l || '0', k, q, a;
    var ltn = e.lt && !/bylayer/i.test(e.lt) ? e.lt : ((P.llt && P.llt[l]) || ''); curDash = DASHRX.test(ltn) ? 1 : 0;
    if (t === 'LINE' && e.x.length && e.x1 !== undefined) { var A = cv(e.x[0], e.y[0]), B = cv(e.x1, e.y1); addL(l, [A[0], A[1], B[0], B[1]], e.col); }
    else if (t === 'LWPOLYLINE' || t === 'POLYLINE') { var pts = []; for (k = 0; k < e.x.length; k++) { q = cv(e.x[k], e.y[k]); pts.push(q[0], q[1]); } if ((e.f & 1) && pts.length > 2) pts.push(pts[0], pts[1]); addL(l, pts, e.col); }
    else if (t === 'LEADER' && e.x.length >= 2) { var lp = [], lq; for (k = 0; k < e.x.length; k++) { lq = cv(e.x[k], e.y[k]); lp.push(lq[0], lq[1]); } addL(l, lp, e.col); leaders.push({ tip: [lp[0], lp[1]], tail: [lp[lp.length - 2], lp[lp.length - 1]] }); }
    else if (t === 'CIRCLE' && e.x.length && e.h > 0) { var cp = []; for (k = 0; k <= 24; k++) { a = k / 24 * 2 * Math.PI; q = cv(e.x[0] + e.h * Math.cos(a), e.y[0] + e.h * Math.sin(a)); cp.push(q[0], q[1]); } addL(l, cp, e.col); }
    else if (t === 'ARC' && e.x.length && e.h > 0) { var a0 = (e.a0 || 0) * D2R, a1 = (e.a1 || 0) * D2R; if (a1 <= a0) a1 += 2 * Math.PI; var ap = [], m = Math.max(6, Math.ceil((a1 - a0) / (Math.PI / 12))); for (k = 0; k <= m; k++) { a = a0 + (a1 - a0) * k / m; q = cv(e.x[0] + e.h * Math.cos(a), e.y[0] + e.h * Math.sin(a)); ap.push(q[0], q[1]); } addL(l, ap, e.col); }
    else if ((t === 'TEXT' || t === 'MTEXT') && e.x.length && e.s) {
      var ax = e.x[0], ay = e.y[0], ha = 0, va = 0, rot = 0;
      if (t === 'TEXT') { rot = e.a0 || 0; if ((e.ha || e.va) && e.x1 !== undefined && e.ha !== 3 && e.ha !== 5) { ax = e.x1; ay = e.y1; ha = e.ha === 4 ? 1 : (e.ha || 0); va = e.ha === 4 ? 2 : (e.va || 0); } }
      else { if (e.at) { ha = (e.at - 1) % 3; va = [3, 2, 1][Math.floor((e.at - 1) / 3)]; } if (e.x1 !== undefined && (e.x1 || e.y1)) rot = Math.atan2(e.y1, e.x1) / D2R; else rot = e.a0 || 0; }
      q = cv(ax, ay); var tx = dxfText(e.s); if (tx) { var to = { x: q[0], y: q[1], t: tx.slice(0, 60), h: (e.h || 1) * sc }; if (rot) to.r = Math.round(rot * 10) / 10; if (ha) to.ha = ha; if (va) to.va = va; if (e.col > 0 && e.col < 256) to.k = aciCol(e.col); get(l).T.push(to); ent++; }
    }
  });
  var ins = []; insRaw.slice(0, 60000).forEach(function (e) { try { var q = cv(e.x, e.y); ins.push({ x: q[0], y: q[1], l: e.l, n: e.n }); } catch (e1) { } });
  return { name: name, mode: mode, cm: cm || null, n: ent, layers: layers, leaders: leaders, ins: ins };
}

// ---------------------------------------------------------------- đọc DWG / DGN (V7, V8) / DXF nhị phân ngay trong trình duyệt bằng cadkit-wasm
// cadkit: bộ đọc CAD thuần Rust (giấy phép MIT hoặc Apache-2.0), chạy bằng WebAssembly, file không rời khỏi máy.
// Thư viện được tải từ jsDelivr ở lần dùng đầu rồi lưu đệm (sw.js) để dùng lại khi mất mạng.
var CADKIT = ['0.5.8', '0.5.4'], cadLib = null;
function loadCadkit() {
  if (cadLib) return cadLib;
  var tryVer = function (i) {
    var base = 'https://cdn.jsdelivr.net/npm/cadkit-wasm@' + CADKIT[i] + '/web/';
    return import(base + 'cadkit_wasm.js').then(function (m) { return Promise.resolve(m.default({ module_or_path: base + 'cadkit_wasm_bg.wasm' })).then(function () { if (typeof m.read !== 'function') throw new Error('thư viện thiếu hàm read'); return m; }); })
      .catch(function (e) { if (i + 1 < CADKIT.length) return tryVer(i + 1); throw e; });
  };
  cadLib = tryVer(0).catch(function (e) { cadLib = null; throw e; });
  return cadLib;
}
var cadPre = null;
function scanInserts(t) {   // đọc nhanh các INSERT (tâm thửa CENTRD…) từ DXF trước khi nổ block
  var out = [], i = 0, k = t.indexOf('\nINSERT'), cur;
  while (k >= 0 && out.length < 60000) {
    var end = t.indexOf('\n  0\n', k + 8); if (end < 0) end = t.indexOf('\n0\n', k + 8); if (end < 0) end = Math.min(t.length, k + 600);
    var seg = t.slice(k + 8, end).split(/\r?\n/), o = { x: NaN, y: NaN, l: '0', n: '' };
    for (i = 0; i + 1 < seg.length; i += 2) { var c = parseInt(seg[i], 10), v = seg[i + 1]; if (c === 8) o.l = v.trim(); else if (c === 2) o.n = v.trim(); else if (c === 10) o.x = parseFloat(v); else if (c === 20) o.y = parseFloat(v); }
    if (isFinite(o.x) && isFinite(o.y)) out.push(o); k = t.indexOf('\nINSERT', end);
  }
  return out;
}
function cadToDxfText(buf) {   // bất kỳ định dạng cadkit đọc được -> văn bản DXF ASCII để dùng chung bộ dựng
  return loadCadkit().then(function (m) {
    var doc = m.read(new Uint8Array(buf));
    cadPre = null; try { if (typeof doc.explodeInserts === 'function') { var t0 = doc.toDxf(); t0 = typeof t0 === 'string' ? t0 : (t0 && t0.text) || String(t0); cadPre = scanInserts(t0); } } catch (e0) { cadPre = null; }
    try { try { if (typeof doc.explodeInserts === 'function') doc.explodeInserts(); } catch (e) { } var t = doc.toDxf(); return typeof t === 'string' ? t : (t && t.text) || String(t); }
    finally { try { doc.free(); } catch (e) { } }
  });
}
function dxfBounds(d) { var b = [1e18, 1e18, -1e18, -1e18]; Object.keys(d.layers).forEach(function (k) { d.layers[k].L.forEach(function (o) { b[0] = Math.min(b[0], o.b[0]); b[1] = Math.min(b[1], o.b[1]); b[2] = Math.max(b[2], o.b[2]); b[3] = Math.max(b[3], o.b[3]); }); }); return b; }
var cadView = false; try { cadView = localStorage.getItem('gpmb.cad.' + curProj) === '1'; } catch (e) { }
function setCad(v) { cadView = !!v; try { localStorage.setItem('gpmb.cad.' + curProj, cadView ? '1' : '0'); } catch (e) { } draw(); }
function drawDxf() {
  if (!dxf) return; var vx0 = wx(-10), vx1 = wx(W + 10), vy0 = wy(H + 10), vy1 = wy(-10), nt = 0, cad = cadView, TMAX = cad ? 3000 : 250;
  g.lineWidth = 1; g.lineJoin = 'round'; g.lineCap = 'round';
  Object.keys(dxf.layers).forEach(function (k) {
    var ly = dxf.layers[k]; if (!ly.on) return; var cur = ''; g.globalAlpha = cad ? 1 : 0.9;
    ly.L.forEach(function (o) {
      if (o.b[2] < vx0 || o.b[0] > vx1 || o.b[3] < vy0 || o.b[1] > vy1) return;
      if ((o.b[2] - o.b[0]) * view.s < 1.2 && (o.b[3] - o.b[1]) * view.s < 1.2) return;
      var col = edCol((cad && o.k) || ly.c); if (col !== cur) { g.strokeStyle = col; cur = col; }
      g.beginPath(); for (var i = 0; i < o.p.length; i += 2) { var px = X(o.p[i]), py = Y(o.p[i + 1]); if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke();
    });
    g.globalAlpha = 1;
    if (cad || view.s > 1.2) ly.T.forEach(function (o) {
      if (o.x < vx0 || o.x > vx1 || o.y < vy0 || o.y > vy1 || nt > TMAX) return;
      var fs = cad ? o.h * view.s : Math.max(9, Math.min(16, o.h * view.s)); if (fs < (cad ? 4.5 : 0)) return; nt++;
      g.fillStyle = edCol((cad && o.k) || ly.c); g.font = fs.toFixed(1) + 'px sans-serif';
      g.textAlign = o.ha === 1 ? 'center' : o.ha === 2 ? 'right' : 'left'; g.textBaseline = o.va === 3 ? 'top' : o.va === 2 ? 'middle' : o.va === 1 ? 'bottom' : 'alphabetic';
      if (cad && o.r) { g.save(); g.translate(X(o.x), Y(o.y)); g.rotate(-o.r * D2R); g.fillText(o.t, 0, 0); g.restore(); } else g.fillText(o.t, X(o.x), Y(o.y));
    });
  });
  g.textBaseline = 'alphabetic';
}
function dxfOpen(f, second) {
  var ext = (f.name.split('.').pop() || '').toLowerCase(), cad = ext === 'dwg' || ext === 'dgn';
  if (f.size > 120 * 1048576) { toast('File quá lớn (trên 120 MB)'); return; }
  toast(cad ? 'Đang đọc ' + ext.toUpperCase() + ' (lần đầu cần mạng để tải bộ đọc)…' : 'Đang đọc bản vẽ…'); var rd = new FileReader();
  var fin = function (d) { if (second) { dxf2 = d; if (cmp.second === 'A' || cmp.second === 'B') cmp[cmp.second] = 'cad2'; cmp.second = null; fillCmpSel(); if (cmp.mode === 'change') computeChange(); draw(); toast('Đã nạp bản vẽ thứ hai: ' + d.n + ' đối tượng'); return; } if (ed) edStop(); dxf = d; kvSet('dxf', dxf); setCad(true); var b = dxfBounds(dxf); if (b[0] < 1e17) zoomBox(b[0], b[1], b[2], b[3], 0.9, true); draw(); toast('Đã mở bản vẽ: ' + dxf.n + ' đối tượng, ' + Object.keys(dxf.layers).length + ' layer. Có thể sửa trực tiếp; tính thu hồi ở Menu > Thu hồi đất'); edStart(); };
  var build = function (P) {
    try { fin(buildFromEnts(f.name, P, cmNow())); }
    catch (e) { if (!e.needCm) { toast(e.message); return; } getCm().then(function (cm) { try { fin(buildFromEnts(f.name, P, cm)); } catch (e2) { toast(e2.message); } }); }
  };
  var fail = function (e) {
    dialog('<h3>Chưa mở được ' + esc(ext.toUpperCase()) + ' trên điện thoại</h3><p>' + esc((e && e.message) || String(e)) + '</p><p>Bộ đọc cần mạng ở lần đầu (tải từ jsDelivr). Nếu vẫn lỗi, hãy dùng GPMB trên máy tính: khi xuất gói iPhone chọn xuất kèm bản vẽ nền DXF, rồi mở file .dxf ở đây.</p><button id="xOk" class="pri">Đóng</button>'); $('xOk').onclick = closeDlg;
  };
  if (cad) { rd.onload = function () { cadToDxfText(rd.result).then(function (t) { var P = parseDxf(t); if (cadPre && cadPre.length) P.ins0 = cadPre; build(P); }).catch(fail); }; rd.onerror = function () { toast('Không đọc được file'); }; rd.readAsArrayBuffer(f); return; }
  rd.onload = function () {
    var txt = dxfDecode(rd.result);
    if (/^AutoCAD Binary DXF/.test(txt)) { var rb = new FileReader(); rb.onload = function () { cadToDxfText(rb.result).then(function (t) { var P = parseDxf(t); if (cadPre && cadPre.length) P.ins0 = cadPre; build(P); }).catch(fail); }; rb.readAsArrayBuffer(f); return; }
    setTimeout(function () { try { build(parseDxf(txt)); } catch (e) { toast(e.message); } }, 30);
  };
  rd.onerror = function () { toast('Không đọc được file'); }; rd.readAsArrayBuffer(f);
}
function dxfDialog() {
  if (!dxf) { dialog('<h3>Bản vẽ nền (DXF)</h3><p>Mở file <b>.dxf</b>, <b>.dwg</b> hoặc <b>.dgn</b> (tọa độ VN-2000 hoặc kinh/vĩ độ) để xem ranh, số thửa, đường… ngay trên bản đồ. DWG/DGN cần mạng ở lần đầu để tải bộ đọc.</p><button id="xOpen" class="pri">Chọn file bản vẽ…</button><button id="xNo">Đóng</button>'); $('xNo').onclick = closeDlg; $('xOpen').onclick = function () { $('fDxf').click(); }; return; }
  var h = '<h3>Bản vẽ nền: ' + esc(dxf.name) + '</h3><p>' + dxf.n + ' đối tượng. Chọn layer cần hiện:</p><div style="max-height:45vh;overflow:auto">';
  Object.keys(dxf.layers).sort().forEach(function (k) { var ly = dxf.layers[k]; h += '<label style="display:block;padding:5px 0"><input type="checkbox" data-l="' + esc(k) + '"' + (ly.on ? ' checked' : '') + '> <span style="display:inline-block;width:12px;height:12px;background:' + ly.c + ';border:1px solid #888"></span> ' + esc(k) + ' <small style="color:#9aa0b8">(' + ly.L.length + ' nét' + (ly.T.length ? ', ' + ly.T.length + ' chữ' : '') + ')</small></label>'; });
  dialog(h + '</div><button id="xOpen">Mở file khác…</button><button id="xLay" class="pri">Chọn layer, dựng thửa, tính thu hồi…</button><button id="xZoom">Phóng tới bản vẽ</button><button id="xDel" class="warn">Gỡ bản vẽ nền</button><button id="xNo" class="pri">Đóng</button>');
  $('xNo').onclick = closeDlg; $('xOpen').onclick = function () { $('fDxf').click(); }; $('xLay').onclick = function () { layerDialog(); };
  $('xZoom').onclick = function () { var b = dxfBounds(dxf); if (b[0] < 1e17) zoomBox(b[0], b[1], b[2], b[3], 0.9, true); closeDlg(); };
  $('xDel').onclick = function () { if (confirm('Gỡ bản vẽ nền khỏi dự án này?')) { if (ed) edStop(); dxf = null; kvSet('dxf', null); draw(); closeDlg(); } };
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-l]'), function (c) { c.onchange = function () { dxf.layers[c.getAttribute('data-l')].on = c.checked; kvSet('dxf', dxf); draw(); }; });
}
$('fDxf').onchange = function () { var f = this.files && this.files[0]; this.value = ''; if (f) dxfOpen(f); };
$('mCmp').onclick = function () { $('menu').classList.add('hide'); cmpStart(); };
$('mCm').onclick = function () { $('menu').classList.add('hide'); cmDialog().then(function (n) { if (n > 100 && n < 112) { kvSet('cm', n); cmKnown = n; toast('Kinh tuyến trục: ' + n + '°'); } }); };
$('mView').onclick = function () { $('menu').classList.add('hide'); setCad(!cadView); toast(cadView ? 'Xem như bản vẽ gốc (nền đen)' : 'Xem trên bản đồ nền'); };
$('mDxf').onclick = function () { $('menu').classList.add('hide'); dxfDialog(); };
$('mProj').onclick = function () { $('menu').classList.add('hide'); projDialog(); };


// ---------------------------------------------------------------- tính diện tích thu hồi từ bản vẽ trên điện thoại
// Vùng thu hồi = các polyline kín trong layer đã chọn của bản vẽ nền (DXF/DWG/DGN) và/hoặc vùng vẽ tay. Diện tích = phần giao với từng thửa.
function planar(ll, cm) {   // (kinh, vĩ) -> mét phẳng: VN-2000 nếu có kinh tuyến trục, ngược lại xấp xỉ tại chỗ
  if (cm) return vnPts(ll, cm);
  var la0 = ll[0][1] * D2R, k = Math.cos(la0) * 111320; return ll.map(function (c) { return [(c[0] - ll[0][0]) * k, (c[1] - ll[0][1]) * 110574]; });
}
function sArea(q) { var a = 0; for (var i = 0; i < q.length; i++) { var j = (i + 1) % q.length; a += q[i][0] * q[j][1] - q[j][0] * q[i][1]; } return a / 2; }
function earClip(P) {   // chia đa giác (ngược chiều kim đồng hồ) thành tam giác
  var idx = P.map(function (_, i) { return i; }), out = [], guard = 0;
  var cp = function (A, B, C) { return (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); };
  var cr = function (a, b, c) { return cp(P[a], P[b], P[c]); };
  var inT = function (p, a, b, c) { var d1 = cp(P[a], P[b], p), d2 = cp(P[b], P[c], p), d3 = cp(P[c], P[a], p); return d1 >= -1e-12 && d2 >= -1e-12 && d3 >= -1e-12; };
  while (idx.length > 3 && guard++ < 20000) {
    var cut = false;
    for (var i = 0; i < idx.length; i++) {
      var a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr(a, b, c) <= 1e-12) continue; var ok = true;
      for (var j = 0; j < idx.length; j++) { var v = idx[j]; if (v === a || v === b || v === c) continue; if (inT(P[v], a, b, c)) { ok = false; break; } }
      if (ok) { out.push([P[a], P[b], P[c]]); idx.splice(i, 1); cut = true; break; }
    }
    if (!cut) { idx.splice(0, 1); }   // đa giác suy biến: bỏ bớt điểm để thoát
  }
  if (idx.length === 3) out.push([P[idx[0]], P[idx[1]], P[idx[2]]]);
  return out;
}
function clipConvex(subj, tri) {   // Sutherland–Hodgman: cắt đa giác bất kỳ bằng tam giác (lồi, ngược chiều kim đồng hồ)
  var out = subj;
  for (var e = 0; e < 3 && out.length; e++) {
    var A = tri[e], B = tri[(e + 1) % 3], inp = out; out = [];
    var side = function (p) { return (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]); };
    for (var i = 0; i < inp.length; i++) {
      var P = inp[i], Q = inp[(i + 1) % inp.length], sp = side(P), sq = side(Q);
      if (sp >= 0) { out.push(P); if (sq < 0) out.push(isect(P, Q, sp, sq)); } else if (sq >= 0) out.push(isect(P, Q, sp, sq));
    }
  }
  return out;
}
function isect(P, Q, sp, sq) { var t = sp / (sp - sq); return [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]; }
function interArea(subj, clip) {   // diện tích phần giao của hai đa giác đơn (vùng thu hồi có thể lõm)
  if (subj.length < 3 || clip.length < 3) return 0;
  if (sArea(subj) < 0) subj = subj.slice().reverse(); if (sArea(clip) < 0) clip = clip.slice().reverse();
  var tris = earClip(clip), t = 0; tris.forEach(function (tr) { var r = clipConvex(subj, tr); if (r.length > 2) t += Math.abs(sArea(r)); }); return t;
}
function cutRegions(layerNames, useShapes) {   // trả về [{name, ll:[[lon,lat]...]}]
  var R = [];
  if (dxf) layerNames.forEach(function (k) {
    var ly = dxf.layers[k]; if (!ly) return;
    ly.L.forEach(function (o) {
      var n = o.p.length / 2; if (n < 4) return; if (Math.hypot(o.p[0] - o.p[o.p.length - 2], o.p[1] - o.p[o.p.length - 1]) > 0.05) return;   // chỉ lấy polyline kín
      var ll = []; for (var i = 0; i < n - 1; i++) ll.push(unmerc(o.p[2 * i], o.p[2 * i + 1])); R.push({ name: k, ll: ll, b: o.b });
    });
  });
  if (useShapes) shapes.forEach(function (sh) { if (sh.kind === 'poly' && !sh.house && sh.pts.length > 2) { var m = sh.pts.map(function (c) { return merc(c[0], c[1]); }), b = [1e18, 1e18, -1e18, -1e18]; m.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[2] = Math.max(b[2], q[0]); b[1] = Math.min(b[1], q[1]); b[3] = Math.max(b[3], q[1]); }); R.push({ name: 'Vẽ tay' + (sh.label ? ': ' + sh.label : ''), ll: sh.pts.slice(), b: b }); } });
  return R;
}

// ---------------------------------------------------------------- dựng thửa ngay từ bản vẽ (khi chưa có gói thửa từ máy tính)
function bridgeSegs(segs, g, tol, dl) {   // nối đầu cụt với nét gần nhất trong dung sai (như Connectors của engine)
  var CS = 25, grid = {}, out = [];
  segs.forEach(function (sg, i) { var x0 = Math.floor((Math.min(sg[0], sg[2]) - tol) / CS), x1 = Math.floor((Math.max(sg[0], sg[2]) + tol) / CS), y0 = Math.floor((Math.min(sg[1], sg[3]) - tol) / CS), y1 = Math.floor((Math.max(sg[1], sg[3]) + tol) / CS); for (var a = x0; a <= x1; a++) for (var b = y0; b <= y1; b++) (grid[a + ',' + b] || (grid[a + ',' + b] = [])).push(i); });
  dl.forEach(function (v) {
    var c = grid[Math.floor(v[0] / CS) + ',' + Math.floor(v[1] / CS)] || [], best = tol + 1, bp = null;
    c.forEach(function (i) {
      var sg = segs[i], dx = sg[2] - sg[0], dy = sg[3] - sg[1], L = dx * dx + dy * dy; if (L < 1e-18) return;
      var t = Math.max(0, Math.min(1, ((v[0] - sg[0]) * dx + (v[1] - sg[1]) * dy) / L)), px = sg[0] + dx * t, py = sg[1] + dy * t, d = Math.hypot(px - v[0], py - v[1]);
      if (Math.hypot(sg[0] - v[0], sg[1] - v[1]) < g * 1.5 || Math.hypot(sg[2] - v[0], sg[3] - v[1]) < g * 1.5) return;   // chính nét chứa đầu cụt
      if (d < best) { best = d; bp = [px, py]; }
    });
    if (bp && best <= tol) out.push([v[0], v[1], bp[0], bp[1]]);
  });
  return out;
}
function drawFaces(segs, g, tol, dangleOnly) {
  if (tol > g * 2 && !dangleOnly) { var dg = drawFaces(segs, g, 0, true), br = bridgeSegs(segs, g, tol, dg); if (br.length) segs = segs.concat(br); }   // segs: [[x0,y0,x1,y1]] -> các mặt kín [[x,y]...] (ngược chiều kim đồng hồ), nút giao tại điểm cắt/chữ T, gộp điểm theo lưới g
  var key = function (x, y) { return Math.round(x / g) + ',' + Math.round(y / g); }, vid = {}, V = [];
  var vtx = function (x, y) { var k = key(x, y), i = vid[k]; if (i === undefined) { i = V.length; vid[k] = i; V.push([Math.round(x / g) * g, Math.round(y / g) * g]); } return i; };
  var CS = 25, grid = {}, n = segs.length, i, j;
  var cells = function (s, f) { var x0 = Math.floor(Math.min(s[0], s[2]) / CS), x1 = Math.floor(Math.max(s[0], s[2]) / CS), y0 = Math.floor(Math.min(s[1], s[3]) / CS), y1 = Math.floor(Math.max(s[1], s[3]) / CS); for (var a = x0; a <= x1; a++) for (var b = y0; b <= y1; b++) f(a + ',' + b); };
  for (i = 0; i < n; i++) (function (i) { cells(segs[i], function (c) { (grid[c] || (grid[c] = [])).push(i); }); })(i);
  var splits = segs.map(function () { return []; });
  var dpt = function (px, py, s) { var dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy; if (L < 1e-18) return [1e9, 0]; var t = ((px - s[0]) * dx + (py - s[1]) * dy) / L; t = Math.max(0, Math.min(1, t)); return [Math.hypot(s[0] + dx * t - px, s[1] + dy * t - py), t]; };
  for (i = 0; i < n; i++) {
    var A = segs[i], seen = {};
    cells(A, function (c) { (grid[c] || []).forEach(function (j) {
      if (j <= i || seen[j]) return; seen[j] = 1; var B = segs[j];
      var r1x = A[2] - A[0], r1y = A[3] - A[1], r2x = B[2] - B[0], r2y = B[3] - B[1], den = r1x * r2y - r1y * r2x;
      if (Math.abs(den) > 1e-12) { var t = ((B[0] - A[0]) * r2y - (B[1] - A[1]) * r2x) / den, u = ((B[0] - A[0]) * r1y - (B[1] - A[1]) * r1x) / den, e1 = g / Math.hypot(r1x, r1y), e2 = g / Math.hypot(r2x, r2y);
        if (t > -e1 && t < 1 + e1 && u > -e2 && u < 1 + e2) { t = Math.max(0, Math.min(1, t)); u = Math.max(0, Math.min(1, u)); splits[i].push(t); splits[j].push(u); } }
      [[A[0], A[1]], [A[2], A[3]]].forEach(function (p) { var d = dpt(p[0], p[1], B); if (d[0] < g * 1.5) splits[j].push(d[1]); });
      [[B[0], B[1]], [B[2], B[3]]].forEach(function (p) { var d = dpt(p[0], p[1], A); if (d[0] < g * 1.5) splits[i].push(d[1]); });
    }); });
  }
  var adj = [], E = {}, addE = function (a, b) { if (a === b) return; var k = a < b ? a + '-' + b : b + '-' + a; if (E[k]) return; E[k] = 1; (adj[a] || (adj[a] = [])).push(b); (adj[b] || (adj[b] = [])).push(a); };
  for (i = 0; i < n; i++) {
    var S = segs[i], ts = [0, 1].concat(splits[i]).sort(function (a, b) { return a - b; }), prev = null;
    ts.forEach(function (t) { var id = vtx(S[0] + (S[2] - S[0]) * t, S[1] + (S[3] - S[1]) * t); if (prev !== null) addE(prev, id); prev = id; });
  }
  if (dangleOnly) { var dl = []; for (i = 0; i < V.length; i++) if (adj[i] && adj[i].length === 1) dl.push(V[i]); return dl; }
  // cắt cành cụt
  var deg = function (v) { return adj[v] ? adj[v].length : 0; }, stack = []; for (i = 0; i < V.length; i++) if (deg(i) === 1) stack.push(i);
  while (stack.length) { var v = stack.pop(); if (deg(v) !== 1) continue; var w = adj[v][0]; adj[v] = []; adj[w].splice(adj[w].indexOf(v), 1); if (deg(w) === 1) stack.push(w); }
  for (i = 0; i < V.length; i++) if (adj[i] && adj[i].length) adj[i].sort(function (a, b) { return Math.atan2(V[a][1] - V[i][1], V[a][0] - V[i][0]) - Math.atan2(V[b][1] - V[i][1], V[b][0] - V[i][0]); });
  var used = {}, faces = [];
  for (i = 0; i < V.length; i++) (adj[i] || []).forEach(function (j0) {
    if (used[i + '>' + j0]) return; var ring = [], u = i, v2 = j0, guard = 0;
    while (!used[u + '>' + v2] && guard++ < 100000) { used[u + '>' + v2] = 1; ring.push(V[u]); var a = adj[v2], k = a.indexOf(u), nx = a[(k - 1 + a.length) % a.length]; u = v2; v2 = nx; }
    if (ring.length >= 3) { var A2 = 0; for (var q = 0; q < ring.length; q++) { var r = ring[(q + 1) % ring.length]; A2 += ring[q][0] * r[1] - r[0] * ring[q][1]; } if (A2 > 0) faces.push(ring); }
  });
  return faces;
}
function inRing(x, y, r) { var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }
function buildParcelsFromDrawing(o, cm) {
  // Thuật toán theo Engine.cs của bản độc lập: dựng các ô kín nhiều phương án khe hở -> đi từ NHÃN, chọn ô chứa điểm nhãn có DT khớp nhãn
  // (<=6% hoặc 2,5 m²) -> quét rộng 40 m cho nhãn nằm NGOÀI thửa -> thử đảo số thửa/diện tích -> ô "cần kiểm tra" -> báo lỗi.
  var segs = []; o.lines.concat(o.extra ? [o.extra] : []).forEach(function (k) { dxf.layers[k].L.forEach(function (ob) { for (var i = 0; i + 3 < ob.p.length; i += 2) segs.push([ob.p[i], ob.p[i + 1], ob.p[i + 2], ob.p[i + 3], ob.d ? 1 : 0]); }); });
  if (!segs.length) throw new Error('Layer ranh thửa không có nét nào');
  // RANH THU HỒI TRƯỚC: chỉ dựng thửa quanh ranh dự án (như Engine: lọc nhãn "chạm ranh", chỉ đọc ranh thửa trong khung dự án + vùng đệm) rồi tính thu hồi ngay
  var regs = o.ranh ? cutRegions([o.ranh], false) : [], rbb = null, scx = 1 / Math.cos(0.37);
  if (o.ranh && !cm) throw new Error('Cần kinh tuyến trục VN-2000 để tính thu hồi (nhập khi được hỏi)');
  if (o.ranh && !regs.length) throw new Error('Layer ranh thu hồi "' + o.ranh + '" không có polyline kín nào');
  if (regs.length) {
    regs.forEach(function (r) { r.m = r.ll.map(function (c) { return merc(c[0], c[1]); }); r.q = cm ? vnPts(r.ll, cm) : null; rbb = rbb ? [Math.min(rbb[0], r.b[0]), Math.min(rbb[1], r.b[1]), Math.max(rbb[2], r.b[2]), Math.max(rbb[3], r.b[3])] : r.b.slice(); });
    var cm0 = 600 * scx, cb = [rbb[0] - cm0, rbb[1] - cm0, rbb[2] + cm0, rbb[3] + cm0], n0 = segs.length;
    segs = segs.filter(function (g) { return Math.max(g[0], g[2]) >= cb[0] && Math.min(g[0], g[2]) <= cb[2] && Math.max(g[1], g[3]) >= cb[1] && Math.min(g[1], g[3]) <= cb[3]; });
  }
  // ranh bổ sung tự động (layer đường nét khác như mép đường/kênh): chỉ dùng ở các phương án dự phòng "+ranh bổ sung"
  var exSegs = [], usedL = {}; [o.lines[0], o.extra, o.num, o.land, o.area, o.ranh].forEach(function (k) { if (k) usedL[k] = 1; });
  Object.keys(dxf.layers).forEach(function (k) { var L = dxf.layers[k].L; if (usedL[k] || L.length < 20) return; L.forEach(function (ob) { for (var i = 0; i + 3 < ob.p.length; i += 2) { var g = [ob.p[i], ob.p[i + 1], ob.p[i + 2], ob.p[i + 3], ob.d ? 1 : 0]; if (!rbb || (Math.max(g[0], g[2]) >= rbb[0] - 600 * scx && Math.min(g[0], g[2]) <= rbb[2] + 600 * scx && Math.max(g[1], g[3]) >= rbb[1] - 600 * scx && Math.min(g[1], g[3]) <= rbb[3] + 600 * scx)) exSegs.push(g); } }); });
  if (exSegs.length > 60000) exSegs = [];
  var distReg = function (x, y) { var d = 1e18; regs.forEach(function (r) { if (inRing(x, y, r.m)) d = 0; if (d === 0) return; var m = r.m; for (var i = 0, j = m.length - 1; i < m.length; j = i++) d = Math.min(d, segD(x, y, m[i][0], m[i][1], m[j][0], m[j][1])); }); return d; };
  if (segs.length > 60000) throw new Error('Quá nhiều nét (' + segs.length + ') - hãy chọn đúng layer ranh thửa');
  var pool = [], seen = {};
  [o.num, o.land, o.area].forEach(function (k, ri) { if (k && dxf.layers[k] && !seen[k + ri]) { seen[k + ri] = 1; dxf.layers[k].T.forEach(function (t) { pool.push({ x: t.x, y: t.y, t: String(t.t).trim(), r: ri, ly: k }); }); } });
  var uniq = {}; pool = pool.filter(function (t) { var k = t.ly + '|' + t.x.toFixed(2) + '|' + t.y.toFixed(2) + '|' + t.t; if (uniq[k]) return false; uniq[k] = 1; return true; });
  pool.forEach(function (t, i) { t.i = i; });
  var TAG = /^(\d+)\s*[\/ ]\s*(\d+)\s+([A-Z+]{2,8})\s+(\d+(?:[.,]\d+)?)\s*(.*)$/;
  var num = function (v) { return parseFloat(String(v).replace(',', '.')); };
  var sameLy = !(o.num && o.area && o.num !== o.area);
  var sc = 1 / Math.cos(0.37), M = function (m) { return m * sc; };
  // ---- 1. dựng danh sách nhãn
  var labels = [], taken = {}, m;
  pool.forEach(function (t) {
    if ((m = TAG.exec(t.t))) { taken[t.i] = 1; labels.push({ x: t.x, y: t.y, to: m[1], thua: m[2], land: m[3], area: num(m[4]), owner: (m[5] || '').trim(), src: [t.i] }); }
    else if ((m = COMB.exec(t.t))) { taken[t.i] = 1; labels.push({ x: t.x, y: t.y, to: o.to || '', thua: m[2], land: m[1], area: num(m[3]), owner: '', src: [t.i] }); }
  });
  var cand = pool.filter(function (t) { return !taken[t.i] && (INTRX.test(t.t) || DECRX.test(t.t)); }), pairs = [];
  if (sameLy) {
    var tops = cand.filter(function (t) { return INTRX.test(t.t); });
    tops.forEach(function (T) { cand.forEach(function (B) { if (B === T) return; var dy = T.y - B.y, dx = Math.abs(T.x - B.x); if (dy > M(0.3) && dy < M(16) && dx < M(6)) pairs.push([Math.hypot(dx, dy * 1.5), T, B]); }); });
  } else {
    cand.filter(function (t) { return t.r === 0 && INTRX.test(t.t); }).forEach(function (T) { cand.filter(function (t) { return t.r === 2; }).forEach(function (B) { var d = Math.hypot(T.x - B.x, T.y - B.y); if (d < M(14)) pairs.push([d, T, B]); }); });
  }
  pairs.sort(function (a, b) { return a[0] - b[0]; });
  pairs.forEach(function (p) { var T = p[1], B = p[2]; if (taken[T.i] || taken[B.i]) return; taken[T.i] = taken[B.i] = 1; var alt = INTRX.test(B.t);
    labels.push({ x: (T.x + B.x) / 2, y: (T.y + B.y) / 2, to: o.to || '', thua: T.t, land: '', area: num(B.t), owner: '', src: [T.i, B.i], alt: alt ? { thua: B.t, area: num(T.t) } : null }); });
  (sameLy ? cand.filter(function (t) { return INTRX.test(t.t); }) : cand.filter(function (t) { return t.r === 0 && INTRX.test(t.t); })).forEach(function (T) { if (taken[T.i]) return; taken[T.i] = 1; labels.push({ x: T.x, y: T.y, to: o.to || '', thua: T.t, land: '', area: 0, owner: '', src: [T.i], bare: true }); });
  var words = pool.filter(function (t) { return LANDRX.test(t.t); });
  labels.forEach(function (l) { if (!l.land) { var b = null, bd = M(12); words.forEach(function (w) { var d = Math.hypot(w.x - l.x, w.y - l.y); if (d < bd) { bd = d; b = w; } }); if (b) l.land = b.t; } if (!l.to) l.to = o.to || ''; });
  // thẻ tâm thửa "tờ thửa LOẠI DT chủ" (chữ đặt tại điểm CENTRD, luôn nằm TRONG thửa) ở BẤT KỲ layer nào: dùng làm điểm đặt nhãn, ghép với nhãn lớn theo số thửa
  var ntag = 0, tags = [];
  Object.keys(dxf.layers).forEach(function (k) { dxf.layers[k].T.forEach(function (t) { var v = String(t.t).trim(), mm = TAG.exec(v); if (mm) tags.push({ x: t.x, y: t.y, to: mm[1], thua: mm[2], land: mm[3], area: num(mm[4]), owner: (mm[5] || '').trim() }); }); });
  var tuniq = {}; tags = tags.filter(function (g) { var k = g.to + '/' + g.thua + '|' + g.x.toFixed(1) + '|' + g.y.toFixed(1); if (tuniq[k]) return false; tuniq[k] = 1; return true; });
  tags.forEach(function (g) {
    var b = null, bd = M(80); labels.forEach(function (l) { if (l.thua !== g.thua || l.tp) return; var d = Math.hypot(l.x - g.x, l.y - g.y); if (d < bd) { bd = d; b = l; } });
    if (b) { b.tp = [g.x, g.y]; b.x = g.x; b.y = g.y; b.area2 = g.area; if (!b.owner) b.owner = g.owner; if (!b.land) b.land = g.land; if (!(b.area > 0)) b.area = g.area; b.to = g.to || b.to; }
    else { labels.push({ x: g.x, y: g.y, to: g.to, thua: g.thua, land: g.land, area: g.area, owner: g.owner, src: [], tp: [g.x, g.y] }); }
    ntag++;
  });
  // mũi tên (LEADER): nhãn có mũi tên là nhãn của thửa Ở ĐẦU MŨI TÊN
  var lds = (dxf && dxf.leaders) || [], nlead = 0;
  labels.forEach(function (l) { if (l.tp) return; var b = null, bd = M(10); lds.forEach(function (d) { var e = Math.hypot(d.tail[0] - l.x, d.tail[1] - l.y); if (e < bd) { bd = e; b = d; } }); if (b) { l.tip = b.tip; nlead++; } });
  // tâm thửa CENTRD (block): ghép nhãn <-> CENTRD gần nhất (<= 8 m, mỗi CENTRD dùng 1 lần) như Engine.cs bước 4
  var cl = o.cent, ins = (dxf && dxf.ins) || [], ncent = 0;
  if (cl === undefined) cl = detectCent();
  if (cl) {
    var cs = ins.filter(function (e) { return e.l === cl; }), cprs = [];
    labels.forEach(function (l) { if (l.tip) return; cs.forEach(function (c, ci) { var d = Math.hypot(c.x - l.x, c.y - l.y); if (d <= M(8)) cprs.push([d, l, ci]); }); });
    cprs.sort(function (a, b) { return a[0] - b[0]; }); var cuse = {};
    cprs.forEach(function (p) { if (p[1].cent || cuse[p[2]]) return; cuse[p[2]] = 1; p[1].cent = [cs[p[2]].x, cs[p[2]].y]; ncent++; });
  }
  // đường line gần nhãn (thay mũi tên): đầu kia của nét ngắn có một đầu sát nhãn = điểm chỉ vào thửa
  var ltips = [], lsk = {}; lsk[o.lines[0]] = 1; if (o.extra) lsk[o.extra] = 1;
  [o.num, o.land, o.area].forEach(function (k) { if (!k || lsk[k] || !dxf.layers[k]) return; lsk[k] = 1; dxf.layers[k].L.forEach(function (ob) { var n = ob.p.length; if (n < 4) return; var a = [ob.p[0], ob.p[1]], b = [ob.p[n - 2], ob.p[n - 1]]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > M(40) || (ob.b[2] - ob.b[0]) + (ob.b[3] - ob.b[1]) > M(60)) return; ltips.push([a, b]); }); });
  if (ltips.length) labels.forEach(function (l) {
    if (l.tip || l.tp) return; var tips = [];
    ltips.forEach(function (t) { for (var e = 0; e < 2; e++) { var near0 = t[e], far = t[1 - e], d0 = Math.hypot(near0[0] - l.x, near0[1] - l.y), d1 = Math.hypot(far[0] - l.x, far[1] - l.y); if (d0 <= M(4) && d1 > d0 + M(1.5)) { tips.push([d0, far]); break; } } });
    tips.sort(function (a, b) { return a[0] - b[0]; }); if (tips.length) l.ltip = tips.slice(0, 3).map(function (x) { return x[1]; });
  });
  // ---- 2. các phương án ô kín
  var planDefs = [{ tm: 0 }, { tm: 0.4 }, { tm: 1.2 }, { tm: 2.5 }, { tm: 0.4, nd: 1 }, { tm: 1.2, nd: 1 }, { tm: 0, ex: 1 }, { tm: 1.2, ex: 1 }, { tm: 1.2, nd: 1, ex: 1 }], plans = [];
  if (!exSegs.length) planDefs = planDefs.filter(function (d) { return !d.ex; });
  planDefs.forEach(function (pd) {
    var tm = pd.tm, sg = pd.nd ? segs.filter(function (g) { return !g[4]; }) : segs; if (pd.ex) sg = sg.concat(exSegs);
    var faces = drawFaces(sg, 0.03, tm * 1.08, false), list = [];
    faces.forEach(function (f) {
      var xs = f.map(function (q) { return q[0]; }), ys = f.map(function (q) { return q[1]; });
      var ll = f.map(function (q) { return unmerc(q[0], q[1]); }), geo = Math.abs(sArea(planar(ll, cm)));
      if (geo < (o.minArea || 2) || geo > 300000) return;
      if (regs.length && regs.some(function (r) { return Math.abs(geo - Math.abs(sArea(r.q || planar(r.ll, cm)))) <= 0.03 * geo && Math.abs(Math.min.apply(null, xs) - r.b[0]) < M(3) && Math.abs(Math.max.apply(null, xs) - r.b[2]) < M(3); })) return;   // chính ranh dự án, không phải thửa
      var q = { ring: f, ll: ll, a: geo, b: [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)] };
      q.key = Math.round(geo * 100) + '|' + Math.round((q.b[0] + q.b[2]) / 2 * 10) / 10 + '|' + Math.round((q.b[1] + q.b[3]) / 2 * 10) / 10;
      list.push(q);
    });
    var G = {}, CS = 40; list.forEach(function (q, i) { for (var a = Math.floor(q.b[0] / CS); a <= Math.floor(q.b[2] / CS); a++) for (var b = Math.floor(q.b[1] / CS); b <= Math.floor(q.b[3] / CS); b++) (G[a + ',' + b] || (G[a + ',' + b] = [])).push(q); });
    plans.push({ tm: tm, nd: pd.nd, ex: pd.ex, list: list, G: G, CS: CS });
  });
  var near = function (pl, x, y, R) { var out = [], seenq = {}; for (var a = Math.floor((x - R) / pl.CS); a <= Math.floor((x + R) / pl.CS); a++) for (var b = Math.floor((y - R) / pl.CS); b <= Math.floor((y + R) / pl.CS); b++) (pl.G[a + ',' + b] || []).forEach(function (q) { if (seenq[q.key + q.a]) return; seenq[q.key + q.a] = 1; if (x + R >= q.b[0] && x - R <= q.b[2] && y + R >= q.b[1] && y - R <= q.b[3]) out.push(q); }); return out; };
  var ringDist = function (q, x, y) { if (inRing(x, y, q.ring)) return 0; var d = 1e18, r = q.ring; for (var i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, segD(x, y, r[i][0], r[i][1], r[j][0], r[j][1])); return d; };
  var findIn = function (pl, x, y) { var best = null; near(pl, x, y, 0).forEach(function (q) { if (x > q.b[0] && x < q.b[2] && y > q.b[1] && y < q.b[3] && inRing(x, y, q.ring) && (!best || q.a < best.a)) best = q; }); return best; };
  var classify = function (a, lab) {
    if (lab <= 0) return a <= 15000 ? 2 : 0;
    if (Math.abs(a - lab) <= Math.max(0.06 * lab, 2.5)) return 2;
    var fs = [10, 100, 0.1, 0.01]; for (var i = 0; i < fs.length; i++) if (Math.abs(a - lab * fs[i]) <= Math.max(0.06 * lab * fs[i], 2.5)) return 3;
    var up = lab >= 1000 ? 1.25 : 3; if (a > 0.25 * lab && a < up * lab) return 1;
    if (lab < 20 && a <= Math.max(10 * lab, 50)) return 1; return 0;
  };
  // ---- 3. chọn ô cho từng nhãn
  var OFF = [[0, 0]]; [0.15, 0.3, 0.5, 0.8, 1.5, 3.5, 5.5].forEach(function (r) { for (var k = 0; k < 8; k++) OFF.push([r * Math.cos(k * Math.PI / 4), r * Math.sin(k * Math.PI / 4)]); });
  var lgrid = {}, LC = 30; labels.forEach(function (l) { var k = Math.floor(l.x / LC) + ',' + Math.floor(l.y / LC); (lgrid[k] || (lgrid[k] = [])).push(l); });
  var labelsIn = function (q, except) { var out = []; for (var a = Math.floor(q.b[0] / LC); a <= Math.floor(q.b[2] / LC); a++) for (var b = Math.floor(q.b[1] / LC); b <= Math.floor(q.b[3] / LC); b++) (lgrid[a + ',' + b] || []).forEach(function (l) { if (l !== except && l.x > q.b[0] && l.x < q.b[2] && l.y > q.b[1] && l.y < q.b[3] && inRing(l.x, l.y, q.ring)) out.push(l); }); return out; };
  var claimed = {}, accepted = [], rows = [];
  var ip = function (q) { if (!q.ip) { var p = { pts: new Float64Array(q.ring.length * 2), bb: q.b }; q.ring.forEach(function (c, i) { p.pts[2 * i] = c[0]; p.pts[2 * i + 1] = c[1]; }); q.ip = labelPt(p, [(q.b[0] + q.b[2]) / 2, (q.b[1] + q.b[3]) / 2]); } return q.ip; };
  var plr = function (q) { if (!q.pl) q.pl = (cm ? vnPts(q.ll, cm) : planar(q.ll, 0)); return q.pl; };
  var ovMemo = {};
  var overlaps = function (q) { var P = ip(q); return accepted.some(function (a) {
    if (P[0] > a.b[0] && P[0] < a.b[2] && P[1] > a.b[1] && P[1] < a.b[3] && inRing(P[0], P[1], a.ring)) return true;
    if (a.ip[0] > q.b[0] && a.ip[0] < q.b[2] && a.ip[1] > q.b[1] && a.ip[1] < q.b[3] && inRing(a.ip[0], a.ip[1], q.ring)) return true;
    if (q.b[2] < a.b[0] || q.b[0] > a.b[2] || q.b[3] < a.b[1] || q.b[1] > a.b[3]) return false;
    var k = q.key + '#' + a.key; if (ovMemo[k] === undefined) { var ia = 0; try { ia = interArea(plr(q), plr(a)); } catch (e) { } ovMemo[k] = ia > Math.max(1, 0.2 * Math.min(q.a, a.a)); }   // như Engine.Overlaps: giao > max(1, 20% ô nhỏ hơn)
    return ovMemo[k]; }); };
  // ô chứa nhãn khác chỉ coi là "của thửa khác" khi DT ô khớp DT của nhãn đó (nếu không khớp thì nhãn kia không thể là chủ ô này)
  var clsL = function (a, l) { var c = classify(a, l.area); if (l.area2 > 0) { var c2 = classify(a, l.area2); if (c2 === 2 || (c !== 2 && c2 > c)) c = c2; } return c; };
  var foreign = function (q, l, viaPos) { if (l.tip) return false; if (!viaPos) return false; if (inRing(l.x, l.y, q.ring)) return false; return labelsIn(q, l).some(function (m) { return !m.tip && (m.area > 0 ? clsL(q.a, m) === 2 : false); }); };
  var seedsOf = function (l) { if (l.tip) return [l.tip]; var a = []; if (l.cent) a.push(l.cent); a.push([l.x, l.y]); if (l.ltip) l.ltip.forEach(function (t) { a.push(t); }); return a; };
  var findFor = function (l) {
    var bestChk = null, seenq = {};
    for (var pi = 0; pi < plans.length; pi++) {
      for (var oi = 0; oi < OFF.length * seedsOf(l).length; oi++) {
        var sd = seedsOf(l)[Math.floor(oi / OFF.length)], of = OFF[oi % OFF.length];
        var q = findIn(plans[pi], sd[0] + M(of[0]), sd[1] + M(of[1])); if (!q || seenq[pi + q.key]) continue; seenq[pi + q.key] = 1; var viaPos = Math.floor(oi / OFF.length) === (l.cent ? 1 : 0);
        var c = clsL(q.a, l); if (!c) continue; if (claimed[q.key] || overlaps(q)) continue; if (foreign(q, l, viaPos)) continue;
        if (c === 2) return { q: q, c: 2 };
        var err = Math.abs(Math.log(Math.max(q.a, 1e-6) / Math.max(l.area, 1e-6))); if (!bestChk || err < bestChk.err) bestChk = { q: q, c: c, err: err };
      }
    }
    return { chk: bestChk };
  };
  var findWide = function (l) {
    if (!(l.area > 0)) return null; var R = M(l.tip ? 12 : 40), sd = seedsOf(l)[0];
    for (var pi = 0; pi < plans.length; pi++) {
      var best = null, bd = 1e18;
      near(plans[pi], sd[0], sd[1], R).forEach(function (q) { var d = ringDist(q, sd[0], sd[1]); if (d > R || d >= bd) return; if (clsL(q.a, l) !== 2 || claimed[q.key] || overlaps(q) || foreign(q, l, true)) return; best = q; bd = d; });
      if (best) return { q: best, c: 2 };
    }
    return null;
  };
  var accept = function (l, r, how) { claimed[r.q.key] = 1; ip(r.q); accepted.push(r.q); rows.push({ l: l, q: r.q, c: r.c, how: how }); };
  var consL = regs.length ? labels.filter(function (l) { var reach = (60 + (l.area > 0 ? l.area / 2 : 0)) * scx, ok = distReg(l.x, l.y) <= reach; if (!ok && l.cent) ok = distReg(l.cent[0], l.cent[1]) <= reach; if (!ok && l.tip) ok = distReg(l.tip[0], l.tip[1]) <= reach; return ok; }) : labels;
  var order = consL.filter(function (l) { return l.area > 0; }).concat(consL.filter(function (l) { return !(l.area > 0); }));
  var unres = [], checks = new Map();
  order.forEach(function (l) { var r = findFor(l); if (r.q) accept(l, r, ''); else { unres.push(l); if (r.chk) checks.set(l, r.chk); } });
  // ghép toàn cục theo diện tích: mọi cặp (nhãn, ô) trong 40 m có DT khớp, chi phí = khoảng cách + sai số DT; chọn cặp rẻ nhất trước (mỗi nhãn / ô dùng 1 lần)
  var globalAssign = function (list, how) {
    var prs = [], R = M(40);
    list.forEach(function (l) {
      if (!(l.area > 0 || l.area2 > 0)) return; var RR = l.tip ? M(12) : R;
      plans.forEach(function (pl, pi) { var cq = {}; seedsOf(l).forEach(function (sd) { near(pl, sd[0], sd[1], RR).forEach(function (q) { cq[q.key + '|' + q.a] = q; }); }); Object.keys(cq).forEach(function (kq) { var q = cq[kq];
        var c = clsL(q.a, l); if (c !== 2) return; var d = 1e18; seedsOf(l).forEach(function (sd) { d = Math.min(d, ringDist(q, sd[0], sd[1])); }); if (d > RR) return;
        var ref = Math.abs(q.a - l.area) < Math.abs(q.a - (l.area2 || 1e18)) ? l.area : l.area2, rel = Math.abs(q.a - ref) / Math.max(ref, 1), pen = 0;
        if (d > 0) labelsIn(q, l).forEach(function (m) { if (!m.tip && m.area > 0 && clsL(q.a, m) === 2) pen += 30 * sc; });
        prs.push({ l: l, q: q, cost: d / sc + rel * 100 + pen + pi * 0.5 });
      }); });
    });
    prs.sort(function (a, b) { return a.cost - b.cost; });
    var done = new Set(), got = [];
    prs.forEach(function (p) { if (done.has(p.l) || claimed[p.q.key] || overlaps(p.q)) return; done.add(p.l); accept(p.l, { q: p.q, c: 2 }, how); got.push(p.l); });
    return got;
  };
  var gotG = globalAssign(unres, 'nhãn nằm ngoài/lẫn vào ô khác: ghép theo diện tích với ô lân cận'); gotG.forEach(function (l) { checks.delete(l); });
  unres = unres.filter(function (l) { return gotG.indexOf(l) < 0; });
  var still = []; unres.forEach(function (l) { var w = null; if (w) { accept(l, w, 'nhãn nằm ngoài thửa: lấy ô gần nhất có DT khớp'); checks.delete(l); } else still.push(l); }); unres = still;
  still = []; unres.forEach(function (l) {
    if (!l.alt) { still.push(l); return; }
    var t0 = l.thua, a0 = l.area; l.thua = l.alt.thua; l.area = l.alt.area;
    var r = findFor(l); var ok = false; if (r.q && r.c === 2) { accept(l, r, 'số thửa và diện tích bị đọc ngược'); ok = true; } else ok = globalAssign([l], 'số thửa và diện tích bị đọc ngược').length > 0;
    if (ok) checks.delete(l); else { l.thua = t0; l.area = a0; still.push(l); }
  }); unres = still;
  var diagnose = function (l) {   // như Engine.Diagnose: vì sao nhãn không có thửa
    var sd = seedsOf(l)[0], best = null, bi = -1;
    for (var pi = 0; pi < plans.length; pi++) { var q = findIn(plans[pi], sd[0], sd[1]); if (q) { best = q; bi = pi; break; } }
    if (!best) return 'out';
    var others = labelsIn(best, l).length, lastQ = findIn(plans[plans.length - 1], sd[0], sd[1]) || best, oth2 = labelsIn(lastQ, l).length;
    if (oth2 > 0) return 'multi:' + oth2 + ':' + lastQ.a.toFixed(0);
    if (claimed[lastQ.key] || overlaps(lastQ)) return 'taken:' + lastQ.a.toFixed(0);
    return 'area:' + lastQ.a.toFixed(0);
  };
  var failed = [], nskipOut = 0, nskipDup = 0;
  unres.forEach(function (l) {
    var c = checks.get(l);
    if (c && !claimed[c.q.key] && !overlaps(c.q)) { accept(l, c, c.c === 3 ? 'Nghi nhãn sai dấu phẩy: DT ranh ' + c.q.a.toFixed(1) + ' / DT nhãn ' + l.area : 'Cần kiểm tra: DT ranh ' + c.q.a.toFixed(1) + ' m² khác DT nhãn ' + l.area + ' m²'); return; }
    if (l.bare && !l.land) return;   // số lẻ không kèm loại đất: có thể là số phụ, không báo lỗi
    // như Engine.cs: nhãn nằm ngoài ranh dự án (> 60 m) hoặc nhãn lặp nằm chồng trong thửa đã dựng thì bỏ qua, không phải lỗi
    if (regs.length && distReg(l.x, l.y) > 60 * scx && !(l.cent && distReg(l.cent[0], l.cent[1]) <= 60 * scx)) { nskipOut++; return; }
    if (!l.tip && accepted.some(function (a) { return l.x > a.b[0] && l.x < a.b[2] && l.y > a.b[1] && l.y < a.b[3] && inRing(l.x, l.y, a.ring); })) { nskipDup++; return; }
    if (regs.length) {   // ô chứa nhãn không chạm ranh thu hồi -> không cần dựng (không phát sinh thu hồi)
      var sd0 = seedsOf(l)[0], fq = null; for (var pj = 0; pj < plans.length && !fq; pj++) fq = findIn(plans[pj], sd0[0], sd0[1]);
      if (fq) { var touch = regs.some(function (r) { if (r.b[2] < fq.b[0] || r.b[0] > fq.b[2] || r.b[3] < fq.b[1] || r.b[1] > fq.b[3]) return false; var ia = 0; try { ia = interArea(plr(fq), r.q); } catch (e) { ia = 1; } return ia > 0.01; }); if (!touch) { nskipOut++; return; } }
    }
    // đất giao thông (đường/mương) là mạng nối liền bao quanh nhiều thửa khác nên không xét chồng lấn; (đường/mương) thường là một mạng nối liền: AutoCAD nhận cả ô gộp và chỉ tính phần ô nằm trong ranh
    if (/^DGT$/i.test(l.land || '') && l.area > 0) {
      var sd1 = seedsOf(l)[0], gq = null; for (var pk = 0; pk < plans.length && !gq; pk++) gq = findIn(plans[pk], sd1[0], sd1[1]);
      if (gq && gq.a > l.area && !claimed[gq.key]) {   accept(l, { q: gq, c: 1 }, 'Cần kiểm tra: đường/mương nối liền nhiều thửa (ô ' + gq.a.toFixed(0) + ' m² > DT nhãn ' + l.area + ' m²), thu hồi = phần ô nằm trong ranh'); return; }
    }
    var u = unmerc(l.x, l.y); failed.push({ thua: l.thua, lon: u[0], lat: u[1], why: diagnose(l), area: l.area });
  });
  // ---- 4. xuất thửa
  plans.forEach(function (pl) { pl.list.forEach(function (q) { q.tm = pl.tm; q.nd = pl.nd; q.ex = pl.ex; }); });
  var parcels = [], ids = {}, nolab = 0, nmerged = 0, ownT = pool.filter(function (t) { return !taken[t.i] && /[A-Za-zÀ-ỹ]/.test(t.t) && !/\d/.test(t.t) && t.t.length >= 5 && t.t.indexOf(' ') > 0; });
  rows.forEach(function (r) {
    var l = r.l, q = r.q, owner = l.owner;
    if (!owner) { var tt = ownT.filter(function (t) { return t.x > q.b[0] && t.x < q.b[2] && t.y > q.b[1] && t.y < q.b[3] && inRing(t.x, t.y, q.ring); }); if (tt.length) owner = tt[0].t; }
    var dt = l.area > 0 ? l.area : Math.round(q.a * 10) / 10, id = (l.to ? l.to + '/' : '') + l.thua; if (ids[id]) { ids[id]++; id = id + '(' + ids[id] + ')'; } else ids[id] = 1;
    var notes = []; if (r.how) notes.push(r.how); if (q.tm > 0) notes.push('dựng với khe hở ' + q.tm + ' m'); if (q.nd) notes.push('bỏ nét đứt'); if (q.ex) notes.push('+ranh bổ sung (đường/kênh)');
    parcels.push({ id: id, to: l.to, thua: l.thua, loai: l.land, owner: owner, dtNhan: dt, dtThuHoi: 0, dtConLai: dt, status: 0, note: notes.join('; '), ring: q.ll.concat([q.ll[0]]), _c: r.c, _ar: q.a, _lab: l.area, _seq: parcels.length });
  });
  if (o.unl) {   // ô không có nhãn (kênh/đường/phần còn lại)
    var inAcc = function (x, y) { return accepted.some(function (a) { return x > a.b[0] && x < a.b[2] && y > a.b[1] && y < a.b[3] && inRing(x, y, a.ring); }); };
    var mx = 0; labels.forEach(function (l) { var n = parseInt(l.thua, 10); if (n > mx) mx = n; });
    var made = [];
    plans.forEach(function (pl) { pl.list.forEach(function (q) {
      if (q.a < (o.minArea || 2) || q.a > 15000) return; var P = ip(q); if (inAcc(P[0], P[1]) || labelsIn(q, null).length) return;
      if (made.some(function (a) { return P[0] > a.b[0] && P[0] < a.b[2] && P[1] > a.b[1] && P[1] < a.b[3] && inRing(P[0], P[1], a.ring); })) return;
      made.push(q); nolab++; mx++; var id2 = (o.to ? o.to + '/' : '') + mx;
      parcels.push({ id: id2, to: o.to || '', thua: String(mx), loai: '', owner: '', dtNhan: Math.round(q.a * 10) / 10, dtThuHoi: 0, dtConLai: Math.round(q.a * 10) / 10, status: 0, note: 'Không có nhãn số thửa trong bản vẽ' + (pl.tm > 0 ? '; dựng với khe hở ' + pl.tm + ' m' : ''), ring: q.ll.concat([q.ll[0]]) });
    }); });
  }
  var info = 'v64 · Ranh thửa: ' + (o.lines[0] || '?') + ' (' + segs.length + ' nét)' + (o.ranh ? ' · Ranh thu hồi: ' + o.ranh + ' (' + regs.length + ' vùng)' : '') + ' · nhãn xét ' + consL.length + '/' + labels.length;
  if (parcels.length <= 2 && consL.length >= 10) throw new Error('Chỉ dựng được ' + parcels.length + ' thửa trong khi có ' + consL.length + ' nhãn cần xét. ' + info + '. Hãy kiểm tra: "Ranh thửa" phải là layer chứa ranh các thửa (nhiều nét), KHÔNG phải layer ranh dự án; ranh dự án chọn ở dòng "Ranh thu hồi / dự án".');
  var ncut = 0, tcut = 0;
  if (regs.length && cm) {
    parcels = parcels.filter(function (p) {
      var rl = p.ring.slice(0, -1), pq = vnPts(rl, cm), geo = Math.abs(sArea(pq)), mb = [1e18, 1e18, -1e18, -1e18];
      rl.forEach(function (c) { var m = merc(c[0], c[1]); mb[0] = Math.min(mb[0], m[0]); mb[2] = Math.max(mb[2], m[0]); mb[1] = Math.min(mb[1], m[1]); mb[3] = Math.max(mb[3], m[1]); });
      var c = 0; regs.forEach(function (r) { if (r.b[2] < mb[0] || r.b[0] > mb[2] || r.b[3] < mb[1] || r.b[1] > mb[3]) return; c += interArea(pq, r.q); }); c = Math.min(c, geo);
      if (c <= 0.01) return false;
      if (/^Không có nhãn/.test(p.note || '') && c < 5) return false;   // như MinFill của Engine: mảnh không nhãn < 5 m² bỏ   // như AddRow: giao <= 0.01 m² thì bỏ
      var pcs = []; regs.forEach(function (r) { if (r.b[2] < mb[0] || r.b[0] > mb[2] || r.b[3] < mb[1] || r.b[1] > mb[3]) return; var sj = rl.map(function (c0) { return merc(c0[0], c0[1]); }), cl = r.m.slice(); if (sArea(sj) < 0) sj.reverse(); if (sArea(cl) < 0) cl.reverse(); earClip(cl).forEach(function (tr) { var pc = clipConvex(sj, tr); if (pc.length > 2) pcs.push(pc.map(function (m) { return unmerc(m[0], m[1]); })); }); });
      p.cut = pcs;   // phần nằm trong ranh thu hồi (để tô riêng)
      var ar = p._ar || geo, lab = p._lab || 0, cc = Math.min(c, ar);
      if (p._c === 1 && lab > 0 && ar > lab) cc = Math.min(cc, lab);
      var basis = (p._c === 1 && lab > 0) ? lab : ar, adj = Math.round(cc * 10) / 10;
      p.dtThuHoi = adj; p.dtConLai = Math.max(0, Math.round((basis - cc) * 10) / 10);
      if (p._c === 1) p.note = (p.note ? p.note + '; ' : '') + 'Cần kiểm tra: DT ranh ' + ar.toFixed(1) + ' m² ' + (ar > lab ? '>' : '<') + ' DT nhãn ' + lab.toFixed(1) + ' m²';
      else if (p._c === 3) p.note = (p.note ? p.note + '; ' : '') + 'Nghi nhãn sai dấu phẩy: DT ranh ' + ar.toFixed(1) + ' / DT nhãn ' + lab.toFixed(1);
      ncut++; tcut += adj; return true;
    });
  }
  // 8b. như Engine: thửa trùng số (cùng tờ) -> giữ thửa đầu, các thửa sau đánh số mới = số lớn nhất của tờ + 1
  var leadNum = function (t) { var m = /^\d+/.exec(String(t || '')); return m ? parseInt(m[0], 10) : 1e15; };
  var seenNo = {}, maxNo = {}; parcels.forEach(function (p) { var n = leadNum(p.thua); if (n === 1e15) return; var tk = p.to || ''; if (maxNo[tk] === undefined || n > maxNo[tk]) maxNo[tk] = n; });
  parcels.slice().sort(function (a, b) { return (a._seq === undefined ? 1e9 : a._seq) - (b._seq === undefined ? 1e9 : b._seq); }).forEach(function (p) {
    var tk = p.to || '', k = tk + '|' + String(p.thua).replace(/\(\d+\)$/, ''); if (!seenNo[k]) { seenNo[k] = 1; return; }
    var old = p.thua.replace(/\(\d+\)$/, ''), nw = String((maxNo[tk] || 0) + 1); maxNo[tk]++; p.thua = nw; seenNo[tk + '|' + nw] = 1; p.id = (p.to ? p.to + '/' : '') + nw;
    p.note = (p.note ? p.note + '; ' : '') + 'Trùng số thửa ' + old + ' -> đổi thành ' + nw;
  });
  parcels.sort(function (a, b) { return (leadNum(a.to) - leadNum(b.to)) || (leadNum(a.thua) - leadNum(b.thua)) || (a.thua < b.thua ? -1 : a.thua > b.thua ? 1 : 0); });
  parcels.forEach(function (p) { delete p._c; delete p._ar; delete p._lab; delete p._seq; });
  return { v: 1, kind: 'gpmb-package', info: info, ncut: ncut, tcut: tcut, skipOut: nskipOut, skipDup: nskipDup, name: (dxf.name || 'Bản vẽ').replace(/\.[^.]+$/, ''), created: stamp(), cm: cm, parcels: parcels, ranh: regs.map(function (r) { return r.ll; }), nolab: nolab, nmerged: nmerged, failed: failed };
}
var COMB = /^\s*([A-Z+]{2,8})\s*(\d+)\s*\/\s*(\d+(?:[.,]\d+)?)\s*$/, LANDRX = /^[A-Z+]{2,8}$/, INTRX = /^\d+$/, DECRX = /^\d+[.,]\d+$/;
function isFrameName(n) { return /KHUNG|FRAME|GRID|LUOI|TITLE|TIEUDE|VIEWPORT|DEFPOINTS|KICHTHUOC|DIM|GACHNGANG/i.test(n || ''); }
function layerStats() {   // đếm theo nội dung từng layer (giống LayerDetect của bản độc lập)
  var st = {};
  Object.keys(dxf.layers).forEach(function (k) {
    var ly = dxf.layers[k], x = { name: k, lines: 0, closed: 0, texts: ly.T.length, comb: 0, ints: 0, land: 0, dec: 0 };
    ly.L.forEach(function (o) { x.lines += Math.max(1, o.p.length / 2 - 1); if (o.p.length >= 8 && Math.hypot(o.p[0] - o.p[o.p.length - 2], o.p[1] - o.p[o.p.length - 1]) < 0.05) x.closed++; });
    ly.T.forEach(function (t) { var v = String(t.t).trim(); if (COMB.test(v)) x.comb++; else if (INTRX.test(v)) x.ints++; else if (LANDRX.test(v)) x.land++; else if (DECRX.test(v)) x.dec++; });
    st[k] = x;
  });
  return st;
}
function detectLayers() {
  var st = layerStats(), all = Object.keys(st).map(function (k) { return st[k]; }), r = { line: '', num: '', land: '', area: '', extra: '', ranh: '' };
  var best = function (f) { var b = null, bv = 0; all.forEach(function (x) { var v = f(x); if (v > bv) { bv = v; b = x; } }); return b; };
  var ln = best(function (x) { return isFrameName(x.name) ? x.lines * 0.05 : x.lines; }); if (ln && ln.lines >= 20) r.line = ln.name;
  var cb = best(function (x) { return x.comb; });
  if (cb && cb.comb >= 3) r.num = cb.name;
  else {
    var ld = best(function (x) { return x.land; }), ar = best(function (x) { return x.dec + (/dien.?tich|^dt$/i.test(x.name) ? 1000 : 0); }), nm = best(function (x) { return x.ints + (/so.?thua|^thua$|^sht$/i.test(x.name) ? 1000 : 0) - (ar && x.name === ar.name ? 1e9 : 0); });
    if (ld && ld.land >= 5) r.land = ld.name; if (ar && ar.dec + ar.ints >= 5) r.area = ar.name; if (nm && nm.ints >= 5) r.num = nm.name;
    if (!r.area) { var a2 = best(function (x) { return /dien.?tich|^dt$/i.test(x.name) ? x.texts : 0; }); if (a2) r.area = a2.name; }
  }
  var rg = best(function (x) { return x.closed >= 1 && x.lines <= 2000 && !isFrameName(x.name) && /^rg$|ranh.?du.?an|thu.?hoi|gpmb|du.?an|ranh.?gioi/i.test(x.name) ? x.closed : 0; });
  if (!rg) rg = best(function (x) { return x.closed >= 1 && x.lines <= 60 && !isFrameName(x.name) && x.name !== r.line ? x.closed : 0; });
  if (rg) r.ranh = rg.name;
  return r;
}
var layerCfg = null;
function insLayers() { var c = {}; ((dxf && dxf.ins) || []).forEach(function (e) { c[e.l] = (c[e.l] || 0) + 1; }); return c; }
function detectCent() {   // layer chứa block tâm thửa (CENTRD): theo tên (Level 11 / CENT / TÂM) rồi đến layer nhiều block nhất
  var c = insLayers(), ks = Object.keys(c); if (!ks.length) return '';
  var byName = ks.filter(function (k) { return /cent|t[aâ]m|^level 11$|^11$/i.test(k) && c[k] >= 5; }); if (byName.length) return byName.sort(function (a, b) { return c[b] - c[a]; })[0];
  var big = ks.sort(function (a, b) { return c[b] - c[a]; })[0]; return c[big] >= 30 ? big : '';
}
function layerDialog(goCut) {
  if (!dxf) { toast('Hãy mở bản vẽ nền trước'); return; }
  var st = layerStats(), d = detectLayers(), cfg = layerCfg && dxf && layerCfg.name === dxf.name ? layerCfg : null, ls = Object.keys(dxf.layers).sort();
  var v = function (k) { return cfg && cfg[k] !== undefined ? cfg[k] : d[k]; };
  var opt = function (sel) { var o = '<option value=""></option>'; ls.forEach(function (k) { var x = st[k]; o += '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(k) + '</option>'; }); return o + '</select>'; };
  var row = function (id, cap, key) { return '<div style="display:flex;align-items:center;gap:6px;padding:4px 0"><span style="flex:0 0 42%;font-size:13px">' + cap + '</span><select id="' + id + '" style="flex:1;min-width:0">' + opt(v(key)) + '</div>'; };
  var centRow = function (v) { var il = insLayers(), cur = cfg && cfg.cent !== undefined ? cfg.cent : detectCent(), o = '<option value=""></option>'; Object.keys(il).sort().forEach(function (k) { o += '<option value="' + esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + esc(k) + ' (' + il[k] + ' block)</option>'; }); return '<div style="display:flex;align-items:center;gap:6px;padding:4px 0"><span style="flex:0 0 42%;font-size:13px">Tâm thửa CENTRD (block)</span><select id="lyCent" style="flex:1;min-width:0">' + o + '</select></div>'; };
  var tot = 0; ls.forEach(function (k) { tot += dxf.layers[k].L.length + dxf.layers[k].T.length; });
  dialog('<h3>Chọn layer trong bản vẽ <small style="font-weight:400;font-size:12px;color:#9aa0b8">· app v64</small></h3><p style="font-size:13px">' + esc(dxf.name) + ' (' + tot + ' đối tượng). Đã tự nhận dạng theo nội dung layer; sửa nếu cần. Để trống = bỏ qua.</p>' +
    row('lyLine', 'Ranh thửa', 'line') + row('lyNum', 'Nhãn / số thửa', 'num') + row('lyLand', 'Loại đất', 'land') + row('lyArea', 'Diện tích', 'area') + row('lyExtra', 'Ranh bổ sung (khi thửa hở)', 'extra') + row('lyRanh', 'Ranh thu hồi / dự án (polyline kín)', 'ranh') + centRow(v) +
    '<div style="padding:6px 0">Số tờ (tùy chọn): <input id="lyTo" style="width:70px" value="' + esc(cfg && cfg.to || '') + '"></div><label style="display:block;padding:4px 0;font-size:13px"><input type="checkbox" id="lyUnl"' + (cfg && cfg.unl ? ' checked' : '') + '> Tạo cả ô không có số thửa (đặt tên K1, K2…)</label><div id="lyOut"></div>' +
    '<p style="font-size:12px;color:#9aa0b8">Nếu chọn <b>Ranh thu hồi / dự án</b>: chỉ dựng các thửa nằm gần ranh đó và tính luôn diện tích thu hồi (nhanh và chính xác hơn dựng cả bản vẽ). Ranh thu hồi phải là layer riêng, không trùng layer ranh thửa.</p><button id="lyBuild" class="pri">' + (pkg ? 'Dựng lại thửa từ bản vẽ' : 'Dựng thửa') + '</button><button id="lyCut"' + '>Tính thu hồi</button><button id="lyNo">Đóng</button>');
  var read = function () { var g = function (i) { return $(i).value; }; layerCfg = { name: dxf.name, line: g('lyLine'), num: g('lyNum'), land: g('lyLand'), area: g('lyArea'), extra: g('lyExtra'), ranh: g('lyRanh'), cent: g('lyCent'), to: $('lyTo').value.trim(), unl: $('lyUnl').checked }; kvSet('dxfcfg', layerCfg); return layerCfg; };
  var build = function (c, done) {
    if (!c.line) { $('lyOut').innerHTML = '<p style="color:#fbbf24">Chưa chọn layer ranh thửa.</p>'; return; }
    $('lyOut').innerHTML = '<p>Đang dựng thửa…</p>';
    getCm().then(function (cm) { setTimeout(function () {
      try {
        var j = buildParcelsFromDrawing({ lines: [c.line], extra: c.extra, num: c.num, land: c.land, area: c.area, cent: c.cent, ranh: c.ranh && c.ranh !== c.line ? c.ranh : '', to: c.to, unl: c.unl }, cm);
        if (!j.parcels.length) { $('lyOut').innerHTML = '<p style="color:#fbbf24">Không dựng được thửa nào. Kiểm tra lại layer ranh thửa và layer nhãn.</p>'; return; }
        closeDlg(); loadPackage(j); toast(((j.info && j.ncut) ? '[' + j.info + '] ' : '') + (j.ncut ? 'Thu hồi: ' + j.ncut + ' thửa chạm ranh, tổng ' + f1(j.tcut) + ' m² · ' + ((j.skipOut || j.skipDup) ? '(bỏ qua ' + (j.skipOut || 0) + ' nhãn ngoài ranh, ' + (j.skipDup || 0) + ' nhãn lặp) · ' : '') : 'Dựng được ') + j.parcels.length + ' thửa' + (j.nolab ? ', ' + j.nolab + ' ô không nhãn (K1, K2…)' : '') + (j.failed && j.failed.length ? ' · ' + j.failed.length + ' thửa CHƯA dựng được (ranh hở)' : ''));
        if (j.failed && j.failed.length) failDialog(j.failed, j.info); if (done) done();
      } catch (e) { $('lyOut').innerHTML = '<p style="color:#fbbf24">' + esc(e.message) + '</p>'; }
    }, 30); });
  };
  $('lyNo').onclick = closeDlg;
  $('lyBuild').onclick = function () { build(read()); };
  $('lyCut').onclick = function () {
    var c = read(), go = function () { cutPreset = c.ranh ? [c.ranh] : []; closeDlg(); cutDialog(); if (c.ranh) { var b = $('cutGo'); if (b) b.click(); } };
    if (!c.ranh) { $('lyOut').innerHTML = '<p style="color:#fbbf24">Chọn layer ranh thu hồi / dự án (polyline kín).</p>'; return; }
    if (pkg) go(); else build(c, go);
  };
}
function failDialog(list, info) {
  var cnt = { out: 0, multi: 0, taken: 0, area: 0 };
  list.forEach(function (x) { var k = String(x.why || '').split(':')[0]; if (cnt[k] !== undefined) cnt[k]++; });
  var txt = function (x) { var w = String(x.why || '').split(':'); if (w[0] === 'out') return 'nhãn không nằm trong ô kín nào (ranh hở)'; if (w[0] === 'multi') return 'ô kín chứa thêm ' + w[1] + ' nhãn khác (thiếu đường ngăn), DT ô ' + w[2] + ' m²'; if (w[0] === 'taken') return 'ô DT ' + w[1] + ' m² đã gán cho thửa khác'; if (w[0] === 'area') return 'ô DT ' + w[1] + ' m² lệch DT nhãn ' + x.area + ' m²'; return ''; };
  var h = '<h3>' + list.length + ' thửa chưa dựng được</h3><p style="font-size:11px;color:#9aa0b8">' + esc(info || '') + '</p><p>Ranh hở: <b>' + cnt.out + '</b> · thiếu đường ngăn (ô chứa nhiều nhãn): <b>' + cnt.multi + '</b> · ô đã giao thửa khác: <b>' + cnt.taken + '</b> · lệch diện tích: <b>' + cnt.area + '</b>. Bấm vào dòng để xem vị trí.</p><div style="max-height:44vh;overflow:auto">';
  list.slice(0, 300).forEach(function (x, i) { h += '<div data-f="' + i + '" style="padding:5px 4px;border-bottom:1px solid #2a2650"><b>' + esc(x.thua) + '</b> <small>' + esc(txt(x)) + '</small></div>'; });
  dialog(h + '</div><button id="fdCsv">Xuất danh sách (CSV)</button><button id="fdNo" class="pri">Đóng</button>'); $('fdNo').onclick = closeDlg;
  $('fdCsv').onclick = function () { var c = '\ufeffThửa,Lý do,DT nhãn\r\n'; list.forEach(function (x) { c += [x.thua, '"' + txt(x) + '"', x.area || ''].join(',') + '\r\n'; }); var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c], { type: 'text/csv' })); a.download = 'thua_chua_dung_duoc.csv'; a.click(); };
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-f]'), function (b) { b.onclick = function () { var x = list[+b.getAttribute('data-f')], m = merc(x.lon, x.lat); view.cx = m[0]; view.cy = m[1]; view.s = Math.max(view.s, 4); closeDlg(); draw(); }; });
}
function drawBuildDialog() { layerDialog(); }
var cutPreset = null;
var cutRes = null;
function cutCompute(layerNames, useShapes, scaleLabel) {
  var cm = cmNow(), regs = cutRegions(layerNames, useShapes), rows = [];
  if (!regs.length) return { err: 'Chưa có vùng thu hồi (cần polyline kín trong layer đã chọn hoặc vùng vẽ tay).' };
  // đưa các vùng về mét phẳng cùng hệ với thửa
  var org = regs[0].ll[0]; regs.forEach(function (r) { r.q = planar([org].concat(r.ll), cm).slice(1); if (!cm) { var k = Math.cos(org[1] * D2R) * 111320; r.q = r.ll.map(function (c) { return [(c[0] - org[0]) * k, (c[1] - org[1]) * 110574]; }); } });
  (pkg.parcels || []).forEach(function (p) {
    var hit = regs.filter(function (r) { return !(r.b[2] < p.bb[0] || r.b[0] > p.bb[2] || r.b[3] < p.bb[1] || r.b[1] > p.bb[3]); }); if (!hit.length) return;
    var rl = ringLL(p); if (rl.length < 3) return;
    var pq = cm ? vnPts(rl, cm) : (function () { var k = Math.cos(org[1] * D2R) * 111320; return rl.map(function (c) { return [(c[0] - org[0]) * k, (c[1] - org[1]) * 110574]; }); })();
    var geo = Math.abs(sArea(pq)), c = 0; hit.forEach(function (r) { c += interArea(pq, r.q); }); c = Math.min(c, geo);
    if (c < 0.05) return;
    var adj = scaleLabel && p.dtNhan > 0 && geo > 0 ? Math.min(p.dtNhan, c * p.dtNhan / geo) : c;
    rows.push({ p: p, geo: geo, cut: c, adj: Math.round(adj * 10) / 10 });
  });
  rows.sort(function (a, b) { return b.cut - a.cut; });
  return { rows: rows, nreg: regs.length };
}
function cutDialog() {
  if (!pkg) {
    dialog('<h3>Chưa có gói thửa</h3><p><b>Cách 1:</b> Menu (&#9776;) → <b>Nạp gói dữ liệu từ máy tính…</b> và chọn file gói <code>.json</code> do GPMB trên máy tính xuất (Xuất gói iPhone), hoặc dán link gói.</p><p><b>Cách 2:</b> ' + (dxf ? 'dựng thửa ngay từ bản vẽ đang mở (ranh thửa + số thửa + diện tích).' : 'mở bản vẽ nền (DXF/DWG/DGN) rồi dựng thửa từ bản vẽ.') + '</p>' + (dxf ? '<button id="cdBuild" class="pri">Dựng thửa từ bản vẽ…</button>' : '') + '<button id="cdNo">Đóng</button>');
    $('cdNo').onclick = closeDlg; if (dxf) $('cdBuild').onclick = drawBuildDialog; return;
  }
  var layers = []; if (dxf) Object.keys(dxf.layers).sort().forEach(function (k) { var n = 0; dxf.layers[k].L.forEach(function (o) { if (o.p.length >= 8 && Math.hypot(o.p[0] - o.p[o.p.length - 2], o.p[1] - o.p[o.p.length - 1]) < 0.05) n++; }); if (n) layers.push([k, n]); });
  var nsh = shapes.filter(function (x) { return x.kind === 'poly' && !x.house; }).length;
  var h = '<h3>Tính diện tích thu hồi từ bản vẽ</h3><p>Chọn vùng thu hồi (ranh dự án / ranh giải phóng mặt bằng là <b>polyline kín</b>). App cắt vùng này với từng thửa và tính phần giao.</p>';
  if (!layers.length && !nsh) h += '<p style="color:#fbbf24">Chưa có vùng nào: hãy mở bản vẽ nền (DXF/DWG/DGN) có polyline kín, hoặc vẽ vùng bằng công cụ vẽ.</p>';
  layers.forEach(function (l) { h += '<label style="display:block;padding:4px 0"><input type="checkbox" data-cl="' + esc(l[0]) + '"' + (cutPreset && cutPreset.indexOf(l[0]) >= 0 ? ' checked' : '') + '> Layer <b>' + esc(l[0]) + '</b> <small>(' + l[1] + ' vùng kín)</small></label>'; });
  if (nsh) h += '<label style="display:block;padding:4px 0"><input type="checkbox" id="cutSh"> Vùng vẽ tay <small>(' + nsh + ' vùng)</small></label>';
  h += '<label style="display:block;padding:6px 0"><input type="checkbox" id="cutLb" checked> Quy theo diện tích nhãn (hồ sơ) <small>– nhân tỷ lệ DT nhãn / DT ranh của thửa</small></label><div id="cutOut"></div>';
  dialog(h + '<button id="cutGo" class="pri">Tính</button><button id="cutNo">Đóng</button>');
  $('cutNo').onclick = closeDlg; cutPreset = null;
  $('cutGo').onclick = function () {
    var names = Array.prototype.map.call($('dBody').querySelectorAll('[data-cl]:checked'), function (c) { return c.getAttribute('data-cl'); });
    var r = cutCompute(names, $('cutSh') && $('cutSh').checked, $('cutLb').checked); if (r.err) { $('cutOut').innerHTML = '<p style="color:#fbbf24">' + esc(r.err) + '</p>'; return; }
    cutRes = r; var T = 0, TG = 0; r.rows.forEach(function (x) { T += x.adj; TG += x.cut; });
    var o = '<p><b>' + r.rows.length + ' thửa</b> giao với ' + r.nreg + ' vùng · Tổng thu hồi <b>' + f1(T) + ' m²</b>' + ($('cutLb').checked ? ' <small>(theo ranh: ' + f1(TG) + ' m²)</small>' : '') + '</p><div style="max-height:34vh;overflow:auto"><table style="width:100%;font-size:12px"><tr><th>Thửa</th><th>DT ranh</th><th>Thu hồi</th><th>Đang có</th></tr>';
    r.rows.slice(0, 150).forEach(function (x) { var d = Math.abs(x.adj - (x.p.dtThuHoi || 0)) > 1; o += '<tr><td>' + esc((x.p.to ? x.p.to + '/' : '') + x.p.thua) + '</td><td>' + f1(x.geo) + '</td><td><b>' + f1(x.adj) + '</b></td><td' + (d ? ' style="color:#fbbf24"' : '') + '>' + f1(x.p.dtThuHoi || 0) + '</td></tr>'; });
    o += '</table></div>' + (r.rows.length > 150 ? '<small>Hiện 150 thửa đầu; xuất CSV để xem đủ.</small>' : '') + '<button id="cutApply" class="pri">Áp dụng vào ' + r.rows.length + ' thửa</button><button id="cutCsv">Xuất CSV</button>';
    $('cutOut').innerHTML = o;
    $('cutApply').onclick = function () {
      if (!confirm('Ghi diện tích thu hồi mới cho ' + r.rows.length + ' thửa? (có thể hoàn tác từng thửa ở Nhật ký)')) return;
      r.rows.forEach(function (x) { setEdit(x.p, { cut: x.adj, cutSrc: 'bản vẽ trên điện thoại' }); rekey(x.p); }); kvSet('edits', edits); schedulePush(); toast('Đã áp dụng ' + r.rows.length + ' thửa'); draw(); closeDlg();
    };
    $('cutCsv').onclick = function () {
      var c = '\ufeffTờ,Thửa,Chủ,DT nhãn,DT ranh,Thu hồi (bản vẽ),Thu hồi (đang có)\r\n'; r.rows.forEach(function (x) { c += [x.p.to, x.p.thua, '"' + String(ownerOf(x.p) || '').replace(/"/g, '""') + '"', x.p.dtNhan, f1(x.geo).replace(',', '.'), String(x.adj), x.p.dtThuHoi || 0].join(',') + '\r\n'; });
      saveBlob(new Blob([c], { type: 'text/csv' }), 'thu_hoi_tu_ban_ve.csv');
    };
  };
}
$('mCut').onclick = function () { $('menu').classList.add('hide'); cutDialog(); };
$('mBuildP').onclick = function () { $('menu').classList.add('hide'); if (!dxf) { toast('Chưa có bản vẽ: mở file DXF/DWG trước'); return; } layerDialog(); };
$('mHouse').onclick = function () { $('menu').classList.add('hide'); toolStart('house'); };

$('mPins').onclick = function () {
  $('menu').classList.add('hide');
  var h = '<h3>Điểm vướng mắc (' + pins.length + ')</h3>';
  if (!pins.length) h += '<p>Chưa có ghim nào.</p>';
  pins.forEach(function (q, i) { h += '<div class="pinrow" data-i="' + i + '"><div><b>' + esc(q.type) + '</b>' + (q.parcel ? ' · thửa ' + esc(q.parcel) : '') + '<small>' + esc(q.time) + ' · ' + esc(q.note || '') + '</small></div><button>Xem</button></div>'; });
  h += '<button id="pk">Đóng</button>'; dialog(h); $('pk').onclick = closeDlg;
  Array.prototype.forEach.call($('dBody').querySelectorAll('.pinrow'), function (r) { r.querySelector('button').onclick = function () { var q = pins[+r.getAttribute('data-i')]; closeDlg(); var m = merc(q.lon, q.lat); view.cx = m[0]; view.cy = m[1]; view.s = Math.max(view.s, 2); showPin(q); }; });
};
$('mSend').onclick = function () {
  $('menu').classList.add('hide'); toast('Đang chuẩn bị kết quả…');
  photoAll().then(function (ph) {
    return Promise.all(ph.map(function (x) { return x.data ? x : fetchPhotoData(x).catch(function () { return x; }); })).then(function () { return photoAll(); });
  }).then(function (ph) {
    var out = {
      v: 1, kind: 'gpmb-changes', pkg: pkg ? pkg.name : '', created: stamp(), device: (navigator.userAgent.match(/\(([^)]*)\)/) || [0, ''])[1],
      edits: Object.keys(edits).map(function (k) { var o = stripE(edits[k]); o.id = k; return o; }),
      pins: pins.map(strip), shapes: shapes.map(strip), splits: splits.map(strip),
      photos: ph.filter(function (p) { return p.data; }).map(function (p) { return { parcel: p.parcel, time: p.time, name: p.name, data: p.data, loc: p.loc || null, by: p.by || '' }; })
    };
    var name = 'gpmb_ketqua_' + fileStamp() + '.json', blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    var file; try { file = new File([blob], name, { type: 'application/json' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'Kết quả GPMB hiện trường' }).catch(function () { });
    else { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast('Đã tạo file ' + name); }
  });
};

// ---------------------------------------------------------------- đồng bộ trực tuyến (Supabase: đăng nhập + bảng records + Storage ảnh)
var sync = null; try { sync = JSON.parse(localStorage.getItem('gpmb.sync') || 'null'); } catch (e) { }
var syncSt = { busy: false, last: '', err: '' }, pushT = 0, pullT = 0;
function sset() { try { localStorage.setItem('gpmb.sync', JSON.stringify(sync)); } catch (e) { } }
function strip(o) { var c = {}; for (var k in o) if (k.charAt(0) !== '_') c[k] = o[k]; return c; }
function safeProj(v) { return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); }
function pendingN() {
  var n = tomb.length; Object.keys(edits).forEach(function (k) { if (edits[k]._d) n++; }); pins.forEach(function (q) { if (q._d) n++; }); shapes.forEach(function (q) { if (q._d) n++; }); splits.forEach(function (q) { if (q._d) n++; }); return n + (syncSt.photoPending || 0);
}
function cloudText() {
  if (!sync || !sync.on) return '';
  if ((sync.local || 'default') !== curProj) return '☁ đồng bộ gắn với dự án khác';
  var p = pendingN(), t = syncSt.busy ? 'đang đồng bộ…' : syncSt.err ? 'lỗi đồng bộ' : (!navigator.onLine ? 'ngoại tuyến' : syncSt.last ? 'đã đồng bộ ' + syncSt.last : 'chưa đồng bộ');
  return '☁ ' + t + (p ? ' · chờ gửi ' + p : '');
}
function authReq(grant, body) {
  return fetch(sync.url + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: sync.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error_description || j.msg || j.error || ('HTTP ' + r.status)); return j; }); })
    .then(function (j) { sync.access = j.access_token; sync.refresh = j.refresh_token; sync.exp = Date.now() + (j.expires_in || 3600) * 1000 - 60000; sync.email = (j.user && j.user.email) || sync.email; sset(); return j; });
}
function ensureAuth() {
  if (!sync || !sync.on) return Promise.reject(new Error('Chưa bật đồng bộ'));
  if (sync.access && Date.now() < sync.exp) return Promise.resolve();
  if (!sync.refresh) return Promise.reject(new Error('Cần đăng nhập lại'));
  return authReq('refresh_token', { refresh_token: sync.refresh });
}
function req(path, opt) {
  opt = opt || {};
  return ensureAuth().then(function () {
    var h = { apikey: sync.key, Authorization: 'Bearer ' + sync.access }; if (opt.json !== false) h['Content-Type'] = 'application/json'; for (var k in opt.headers || {}) h[k] = opt.headers[k];
    return fetch(sync.url + path, { method: opt.method || 'GET', headers: h, body: opt.body }).then(function (r) {
      if (r.status === 401 && !opt._r) { sync.exp = 0; opt._r = 1; return req(path, opt); }
      return r;
    });
  });
}
function chk(r) { if (r.ok) return r; return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 160)); }); }
function dataToBlob(u) { var m = /^data:([^;]+);base64,(.*)$/.exec(u), bin = atob(m[2]), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m[1] }); }
function blobToData(b) { return new Promise(function (ok, err) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { err(r.error); }; r.readAsDataURL(b); }); }
function fetchPhotoData(x) {
  if (!x.path) return Promise.reject(new Error('ảnh không có đường dẫn'));
  return req('/storage/v1/object/authenticated/photos/' + x.path, { json: false }).then(chk).then(function (r) { return r.blob(); }).then(blobToData).then(function (d) { x.data = d; return photoPut(x).then(function () { return x; }); });
}
function schedulePush() { if (!sync || !sync.on || (sync.local || 'default') !== curProj) { header(); return; } clearTimeout(pushT); pushT = setTimeout(function () { syncNow(); }, 1500); header(); }

function pushAll() {
  var P = sync.project, rows = [], done = [];
  Object.keys(edits).forEach(function (k) { var e = edits[k]; if (e._d) { var v = e._d; rows.push({ project: P, kind: 'edit', id: k, data: stripE(e), deleted: false }); done.push(function () { if (e._d === v) delete e._d; }); } });
  pins.forEach(function (q) { if (q._d) { var v = q._d; rows.push({ project: P, kind: 'pin', id: q.id, data: strip(q), deleted: false }); done.push(function () { if (q._d === v) delete q._d; }); } });
  shapes.forEach(function (q) { if (q._d) { var v = q._d; rows.push({ project: P, kind: 'shape', id: q.id, data: strip(q), deleted: false }); done.push(function () { if (q._d === v) delete q._d; }); } });
  splits.forEach(function (q) { if (q._d) { var v = q._d; rows.push({ project: P, kind: 'split', id: q.id, data: strip(q), deleted: false }); done.push(function () { if (q._d === v) delete q._d; }); } });
  var tb = tomb.slice(); tb.forEach(function (t) { rows.push({ project: P, kind: t.kind, id: t.id, data: {}, deleted: true }); });
  return photoAll().then(function (all) {
    var todo = all.filter(function (x) { return x.uid && !x.up && x.data; }); syncSt.photoPending = todo.length; var chain = Promise.resolve();
    todo.forEach(function (x) {
      chain = chain.then(function () {
        var path = P + '/' + x.uid + '.jpg';
        return req('/storage/v1/object/photos/' + path, { method: 'POST', json: false, headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: dataToBlob(x.data) }).then(chk).then(function () {
          x.path = path; rows.push({ project: P, kind: 'photo', id: x.uid, data: { parcel: x.parcel, time: x.time, name: x.name, loc: x.loc || null, path: path }, deleted: false });
          done.push(function () { x.up = 1; return photoPut(x); });
        });
      });
    });
    return chain;
  }).then(function () {
    var chain = Promise.resolve();
    for (var i = 0; i < rows.length; i += 150) (function (part) {
      chain = chain.then(function () { return req('/rest/v1/records?on_conflict=project,kind,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(part) }).then(chk); });
    })(rows.slice(i, i + 150));
    return chain;
  }).then(function () {
    return Promise.all(done.map(function (f) { return f(); }));
  }).then(function () {
    tomb = tomb.filter(function (t) { return tb.indexOf(t) < 0; }); syncSt.photoPending = 0;
    tb.forEach(function (t) { if (t.kind === 'photo' && t.path) req('/storage/v1/object/photos/' + t.path, { method: 'DELETE', json: false }).catch(function () { }); });
    return Promise.all([kvSet('edits', edits), kvSet('pins', pins), kvSet('shapes', shapes), kvSet('splits', splits), kvSet('tomb', tomb)]);
  });
}

function pullAll() {
  var P = sync.project, changed = 0, maxTs = sync.since || '', splitChg = false;
  return photoAll().then(function (all) {
    var have = {}; all.forEach(function (x) { if (x.uid) have[x.uid] = x; }); var photoJobs = [];
    function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    function apply(r) {
      var d = r.data || {}, i;
      if (r.kind === 'edit') { var e = edits[r.id]; if (e && e._d) return; if (r.deleted) return; var n = { thua: d.thua, status: d.status, note: d.note, owner: d.owner, phone: d.phone, cccd: d.cccd, addr: d.addr, time: d.time, by: r.updated_by }; if (!e || e.status !== n.status || e.thua !== n.thua || e.note !== n.note || e.owner !== n.owner || e.phone !== n.phone || e.cccd !== n.cccd || e.addr !== n.addr) changed++; edits[r.id] = n; if (byId[r.id]) rekey(byId[r.id]); }
      else if (r.kind === 'pin' || r.kind === 'shape' || r.kind === 'split') {
        var arr = r.kind === 'pin' ? pins : r.kind === 'shape' ? shapes : splits, k = -1; if (r.kind === 'split') splitChg = true; for (i = 0; i < arr.length; i++) if (arr[i].id === r.id) k = i;
        if (k >= 0 && arr[k]._d) return;
        if (r.deleted) { if (k >= 0) { arr.splice(k, 1); changed++; } return; }
        d.by = r.updated_by; if (k >= 0) { if (!eq(strip(arr[k]), d)) changed++; arr[k] = d; } else { arr.push(d); changed++; }
      } else if (r.kind === 'photo') {
        var x = have[r.id];
        if (r.deleted) { if (x) { photoJobs.push(photoDel(x.id)); delete have[r.id]; changed++; } return; }
        if (!x) { var rec = { uid: r.id, parcel: d.parcel, time: d.time, name: d.name, data: null, loc: d.loc || null, up: 1, path: d.path, by: r.updated_by }; have[r.id] = rec; photoJobs.push(photoAdd(rec)); changed++; }
      }
    }
    function page(cur) {
      return req('/rest/v1/records?project=eq.' + encodeURIComponent(P) + '&kind=neq.package&updated_at=gt.' + encodeURIComponent(cur) + '&order=updated_at.asc&limit=500').then(chk).then(function (r) { return r.json(); }).then(function (rows) {
        rows.forEach(apply); if (rows.length) maxTs = rows[rows.length - 1].updated_at;
        if (rows.length >= 500) return page(maxTs);
      });
    }
    var start = sync.since ? new Date(Date.parse(sync.since) - 5000).toISOString() : '1970-01-01T00:00:00+00:00';
    return page(start).then(function () { return Promise.all(photoJobs); });
  }).then(function () {
    sync.since = maxTs; sset();
    return Promise.all([kvSet('edits', edits), kvSet('pins', pins), kvSet('shapes', shapes), kvSet('splits', splits)]);
  }).then(function () {
    if (splitChg) { var si = sel ? sel.id : null; applySplits(); if (si && byId[si]) sel = byId[si]; else if (si) { sel = null; hideSheet(); } }
    if (changed) { chips(); draw(); var ta = document.activeElement; if (sel && !(ta && ta.tagName === 'TEXTAREA')) showSheet(); }
    return changed;
  });
}
function two(n) { return (n < 10 ? '0' : '') + n; }
function roleCheck() {   // vai trò của tài khoản trong dự án: view (chỉ xem) | edit | admin; lỗi mạng thì giữ vai trò đã biết
  if (sync.roleAt && Date.now() - sync.roleAt < 300000) return Promise.resolve();
  return req('/rest/v1/members?select=role&project=eq.' + encodeURIComponent(sync.project)).then(chk).then(function (r) { return r.json(); }).then(function (a) {
    sync.role = (a && a[0] && a[0].role) || 'edit'; sync.roleAt = Date.now(); sset();
  }).catch(function () { });
}
function roleName(r) { return r === 'view' ? 'chỉ xem' : r === 'admin' ? 'quản trị' : 'được sửa'; }
function syncNow(manual) {
  if (!sync || !sync.on || syncSt.busy || (sync.local || 'default') !== curProj) return Promise.resolve();
  if (!navigator.onLine) { header(); if (manual) toast('Đang ngoại tuyến'); return Promise.resolve(); }
  syncSt.busy = true; header();
  return roleCheck().then(function () { if (sync.role === 'view') return 0; return pushAll(); }).then(pullAll).then(function (n) { var d = new Date(); syncSt.last = two(d.getHours()) + ':' + two(d.getMinutes()); syncSt.err = ''; if (manual) toast('Đã đồng bộ' + (n ? ' · ' + n + ' thay đổi từ máy khác' : '')); })
    .catch(function (e) { syncSt.err = e.message; if (manual) toast('Lỗi đồng bộ: ' + e.message); })
    .then(function () { syncSt.busy = false; header(); });
}
function syncBoot() {
  setInterval(function () { if (!document.hidden) syncNow(); }, 25000);
  window.addEventListener('online', function () { syncNow(); }); window.addEventListener('offline', header);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) syncNow(); });
  if (sync && sync.on) setTimeout(function () { syncNow(); }, 1200);
  var m = /#cfg=([^&]+)/.exec(location.hash || '');
  if (m) { try { var c = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1]))))); history.replaceState(null, '', location.pathname + location.search); syncDialog({ url: c.u, key: c.k, project: c.p }); } catch (e) { toast('Liên kết cấu hình không hợp lệ'); } }
}
function syncDialog(pre) {
  var on = sync && sync.on, v = pre || sync || {};
  var h = '<h3>Đồng bộ trực tuyến</h3>';
  if (on) {
    h += '<p>Dự án: <b>' + esc(sync.project) + '</b> · tài khoản ' + esc(sync.email || '') + (sync.role ? ' (' + roleName(sync.role) + ')' : '') + (sync.role === 'view' ? '<br><b style="color:#fbbf24">Tài khoản chỉ xem: thay đổi trên máy này sẽ không được gửi lên nhóm.</b>' : '') + '<br>' + esc(cloudText()) + (syncSt.err ? '<br>Lỗi: ' + esc(syncSt.err) : '') + '</p>';
    h += '<button id="yNow" class="pri">Đồng bộ ngay</button><button id="yUp">Đưa gói đang mở lên nhóm</button><button id="yDown">Nạp gói từ nhóm</button><button id="yOff" class="warn">Tắt đồng bộ và đăng xuất</button><button id="yNo">Đóng</button>';
  } else {
    var st = 'padding:11px;border-radius:10px;border:0;background:#ffffff14;color:#fff;font-size:16px;width:100%';
    h += '<p>Nhập thông tin do quản trị nhóm cung cấp (hoặc mở liên kết cấu hình để tự điền).</p>';
    h += '<input id="yu" style="' + st + '" placeholder="Địa chỉ máy chủ (https://xxxx.supabase.co)" value="' + esc(v.url || '') + '" autocapitalize="off" autocorrect="off">';
    h += '<input id="yk" style="' + st + '" placeholder="Khóa công khai (anon key)" value="' + esc(v.key || '') + '" autocapitalize="off" autocorrect="off">';
    h += '<input id="yp" style="' + st + '" placeholder="Mã dự án (ví dụ DOIUNG2)" value="' + esc(v.project || '') + '" autocapitalize="off">';
    h += '<input id="ye" type="email" style="' + st + '" placeholder="Email đăng nhập" value="' + esc(v.email || '') + '" autocapitalize="off">';
    h += '<input id="yw" type="password" style="' + st + '" placeholder="Mật khẩu">';
    h += '<button id="yOn" class="pri">Đăng nhập và bật đồng bộ</button><button id="yNo">Hủy</button>';
  }
  dialog(h); $('yNo').onclick = closeDlg;
  if (on) {
    $('yNow').onclick = function () { closeDlg(); syncNow(true); };
    $('yOff').onclick = function () { if (confirm('Tắt đồng bộ? Dữ liệu trên máy vẫn giữ nguyên.')) { sync.on = false; sync.access = sync.refresh = ''; sset(); closeDlg(); header(); toast('Đã tắt đồng bộ'); } };
    $('yUp').onclick = function () {
      kvGet('pkg').then(function (j) { if (!j) throw new Error('chưa mở gói nào'); return req('/rest/v1/records?on_conflict=project,kind,id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ project: sync.project, kind: 'package', id: 'main', data: j, deleted: false }]) }).then(chk); })
        .then(function () { closeDlg(); toast('Đã đưa gói lên nhóm'); }).catch(function (e) { toast('Lỗi: ' + e.message); });
    };
    $('yDown').onclick = function () {
      req('/rest/v1/records?project=eq.' + encodeURIComponent(sync.project) + '&kind=eq.package&id=eq.main&select=data').then(chk).then(function (r) { return r.json(); })
        .then(function (rows) { if (!rows.length) throw new Error('nhóm chưa có gói'); closeDlg(); loadPackage(rows[0].data); }).catch(function (e) { toast('Lỗi: ' + e.message); });
    };
  } else {
    $('yOn').onclick = function () {
      var u = $('yu').value.trim().replace(/\/+$/, ''), k = $('yk').value.trim(), p = safeProj($('yp').value), em = $('ye').value.trim(), pw = $('yw').value;
      if (!(/^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)/.test(u)) || !k || !p || !em || !pw) { toast('Điền đủ 5 mục (địa chỉ phải bắt đầu bằng https://)'); return; }
      var old = sync; sync = { url: u, key: k, project: p, email: em, on: false, local: curProj, since: (old && old.project === p && old.url === u) ? old.since : '' };
      toast('Đang đăng nhập…');
      authReq('password', { email: em, password: pw }).then(function () { sync.on = true; sset(); closeDlg(); header(); toast('Đã bật đồng bộ'); return syncNow(true); })
        .catch(function (e) { sync = old; toast('Đăng nhập lỗi: ' + e.message); });
    };
  }
}
$('mSync').onclick = function () { $('menu').classList.add('hide'); syncDialog(); };

// ---------------------------------------------------------------- dữ liệu mẫu (khu vực giả định, chỉ để thử ứng dụng)
function demo() {
  var lat0 = 21.1850, lon0 = 106.0520, dl = 1 / 111320, dn = 1 / (111320 * Math.cos(lat0 * Math.PI / 180));
  var names = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Văn Cường', 'Phạm Thị Dung', 'Hoàng Văn Em', 'Ngô Thị Phương', 'Đỗ Văn Giang', 'Bùi Thị Hà', 'Dương Văn Hùng', 'Vũ Thị Lan', 'Đặng Văn Minh', 'Nguyễn Thị Nga'];
  var loai = ['LUC', 'LUC', 'LUC', 'ONT', 'CLN', 'DGT'], list = [], n = 0;
  function P(x0, y0, x1, y1, j) { return [[lon0 + (x0 + j) * dn, lat0 + y0 * dl], [lon0 + (x1 - j) * dn, lat0 + (y0 + j) * dl], [lon0 + x1 * dn, lat0 + y1 * dl], [lon0 + (x0 + j) * dn, lat0 + (y1 - j) * dl]]; }
  for (var r = 0; r < 4; r++) for (var c = 0; c < 8; c++) {
    n++; var w = 11 + (c * 7 + r * 3) % 6, h = 30 + (c * 5 + r * 11) % 12, x0 = c * 14, y0 = r * 46, area = Math.round(w * h * 10) / 10, cut = Math.round(area * (0.15 + ((n * 37) % 60) / 100) * 10) / 10;
    var ring = P(x0, y0, x0 + w, y0 + h, (n % 3));
    list.push({ id: '28/' + (400 + n), to: '28', thua: String(400 + n), loai: loai[n % loai.length], owner: names[n % names.length], dtNhan: area, dtThuHoi: cut, dtConLai: Math.round((area - cut) * 10) / 10, status: n % 7 === 0 ? 2 : n % 5 === 0 ? 1 : 0, ring: ring });
  }
  return { v: 1, kind: 'gpmb-package', name: 'Dữ liệu mẫu (thử ứng dụng)', created: stamp(), parcels: list, ranh: [P(-6, -8, 118, 190, 0)] };
}

// ---------------------------------------------------------------- khởi động
window.addEventListener('resize', resize); window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });
resize();
Promise.all([kvGet('pkg'), kvGet('edits'), kvGet('pins'), kvGet('shapes'), kvGet('tomb'), kvGet('splits'), kvGet('hist'), kvGet('dxf'), kvGet('dxfcfg'), kvGet('bld'), kvGet('layers')]).then(function (r) {
  if (r[9] && r[9].items) bldSet(r[9].items, r[9].src, true);
  hist = r[6] || []; dxf = r[7] || null; layerCfg = r[8] || null; edits = r[1] || {}; pins = r[2] || []; shapes = r[3] || []; tomb = r[4] || []; splits = r[5] || [];
  var LY = r[10]; if (LY) { if (LY.u && LY.u.length) layers = LY.u; curLayer = LY.cur || '0'; for (var lk in (LY.sys || {})) lyr[lk] = LY.sys[lk]; dxfOff = LY.dxfOff || []; } lyEnsure(); dxfApply(); lyBtnText(); if (dxf) dxfFixFonts(dxf);
  if (r[0] && r[0].parcels) { try { setPkg(r[0]); } catch (e) { toast('Gói lưu trên máy bị lỗi'); } } else { header(); fit(); }
});

// ================================================================ QUẢN LÝ LỚP (v64) – như bản vẽ AutoCAD
// Lớp bản vẽ (người dùng): bật/tắt, khóa, màu theo lớp, lớp hiện hành, thêm/đổi tên/xóa, chuyển đối tượng sang lớp khác.
// Lớp hệ thống: thửa, số thửa + tên chủ, ghim vướng mắc, nhà, ranh thu hồi. Lớp DXF nền: bật/tắt từng layer.
var LY_COL = ['#22d3ee', '#f43f5e', '#facc15', '#22c55e', '#f97316', '#a78bfa', '#ffffff', '#38bdf8'];
function lyGet(n) { n = n || '0'; for (var i = 0; i < layers.length; i++) if (layers[i].n === n) return layers[i]; return null; }
function lyEnsure() {
  if (!lyGet('0')) layers.unshift({ n: '0', c: '#22d3ee', on: true, lock: false });
  shapes.forEach(function (sh) { var n = sh.layer || '0'; if (!lyGet(n)) layers.push({ n: n, c: LY_COL[layers.length % LY_COL.length], on: true, lock: false }); });
  if (!lyGet(curLayer)) curLayer = '0';
}
function lySave() { kvSet('layers', { u: layers, cur: curLayer, sys: lyr, dxfOff: dxfOff }); }
function lyShow(sh) { var l = lyGet(sh.layer); return !l || l.on; }
function lyLocked(sh) { var l = lyGet(sh.layer); return !!(l && l.lock); }
function lyCol(sh) { var l = lyGet(sh.layer); return (l && l.c) || '#22d3ee'; }
function lyCount(n) { var c = 0; shapes.forEach(function (sh) { if ((sh.layer || '0') === n) c++; }); return c; }
function lyCanDraw() {
  var l = lyGet(curLayer); if (!l) return true;
  if (!l.on) { toast('Lớp hiện hành "' + l.n + '" đang tắt: bật lớp hoặc chọn lớp khác'); return false; }
  if (l.lock) { toast('Lớp hiện hành "' + l.n + '" đang khóa'); return false; }
  return true;
}
function dxfApply() { dxfOff = []; }   // trạng thái bật/tắt layer bản vẽ nay lưu ngay trong bản vẽ (dxf.layers[].on)
function lySel(sh) {
  return '<label style="display:block;font-size:12.5px;color:#9aa0b8;margin:6px 0 2px">Lớp<select id="shLy" style="' + INP + '">' + layers.map(function (l) { return '<option value="' + esc(l.n) + '"' + (l.n === (sh.layer || '0') ? ' selected' : '') + '>' + esc(l.n) + '</option>'; }).join('') + '</select></label>';
}
$('sBody').addEventListener('change', function (e) {
  if (!e.target || e.target.id !== 'shLy' || !selShape) return;
  selShape.layer = e.target.value; selShape._d = ++dirtySeq; kvSet('shapes', shapes); schedulePush(); draw(); toast('Đã chuyển sang lớp ' + selShape.layer);
});
function lyTouch() { lySave(); draw(); }
function lyBtnText() { var b = $('tLay'); if (b) b.textContent = 'Lớp: ' + curLayer; }
function lyName(def, cb) {
  dialog('<h3>' + (def ? 'Đổi tên lớp' : 'Thêm lớp mới') + '</h3><input id="lnN" value="' + esc(def || '') + '" placeholder="Tên lớp (ví dụ: NHA, RANH, TUONG RAO)" style="' + INP + '"><button id="lnOk" class="pri">' + (def ? 'Lưu' : 'Thêm lớp') + '</button><button id="lnNo">Hủy</button>');
  $('lnNo').onclick = layerMgr;
  $('lnOk').onclick = function () { var v = $('lnN').value.trim().slice(0, 40); if (!v) { toast('Chưa nhập tên lớp'); return; } if (v !== def && lyGet(v)) { toast('Đã có lớp tên này'); return; } cb(v); };
}
function layerMgr() {
  lyEnsure(); var h = '<h3>Quản lý lớp</h3><div style="max-height:64vh;overflow:auto;-webkit-overflow-scrolling:touch">';
  h += '<div style="font-size:12.5px;color:#9aa0b8;margin:2px 0 6px">LỚP BẢN VẼ (hình vẽ, nhà vẽ, chữ)</div>';
  layers.forEach(function (l, i) {
    h += '<div class="lyrow" style="display:flex;align-items:center;gap:6px;padding:5px 0;border-bottom:1px solid #ffffff14">' +
      '<button data-lv="' + i + '" title="Bật/tắt" style="width:38px;padding:8px 0">' + (l.on ? '&#128065;' : '&#8856;') + '</button>' +
      '<button data-ll="' + i + '" title="Khóa" style="width:38px;padding:8px 0">' + (l.lock ? '&#128274;' : '&#128275;') + '</button>' +
      '<input type="color" data-lc="' + i + '" value="' + l.c + '" style="width:34px;height:34px;border:0;padding:0;background:none">' +
      '<button data-lu="' + i + '" style="flex:1;text-align:left;padding:8px;' + (l.n === curLayer ? 'border:2px solid var(--acc);background:#3b2f8f' : '') + '">' + (l.n === curLayer ? '&#9679; ' : '') + esc(l.n) + ' <small style="opacity:.7">(' + lyCount(l.n) + ')</small></button>' +
      '<button data-le="' + i + '" style="width:38px;padding:8px 0">&#9998;</button>' +
      (l.n === '0' ? '' : '<button data-ld="' + i + '" style="width:38px;padding:8px 0">&#128465;</button>') + '</div>';
  });
  h += '<div style="display:flex;gap:6px;margin:8px 0"><button id="lyAdd" class="pri" style="flex:1">+ Lớp mới</button><button id="lyAll" style="flex:1">Bật tất cả</button><button id="lyIso" style="flex:1">Chỉ lớp hiện hành</button></div>';
  h += '<p style="font-size:12px;color:#9aa0b8;margin:0 0 10px">&#9679; = lớp hiện hành (hình vẽ mới nằm trong lớp này). Chạm tên lớp để chọn làm hiện hành. Lớp khóa vẫn hiện nhưng không chọn/sửa được. Hình không đặt màu riêng sẽ lấy màu theo lớp.</p>';
  h += '<div style="font-size:12.5px;color:#9aa0b8;margin:10px 0 4px">LỚP HỆ THỐNG</div>';
  [['parcel', 'Thửa đất'], ['label', 'Số thửa + tên chủ'], ['pins', 'Ghim vướng mắc'], ['bld', 'Lớp nhà (' + blds.length + ')'], ['ranh', 'Ranh thu hồi / phần thu hồi']].forEach(function (a) {
    var on = a[0] === 'bld' ? bldOn : a[0] === 'ranh' ? cutMode !== 'off' : lyr[a[0]];
    h += '<label style="display:flex;align-items:center;gap:10px;padding:7px 0"><input type="checkbox" data-sy="' + a[0] + '"' + (on ? ' checked' : '') + ' style="width:20px;height:20px"> ' + a[1] + '</label>';
  });
  if (dxf) h += '<button id="dxEd" style="margin-top:10px">Layer của file DXF/DWG đang mở → dùng bộ công cụ ✏️ &gt; tab Layer</button>';
  h += '</div><button id="lyClose" class="pri" style="margin-top:8px">Xong</button>';
  dialog(h); var q = function (a) { return Array.prototype.slice.call($('dBody').querySelectorAll(a)); };
  q('[data-lv]').forEach(function (b) { b.onclick = function () { var l = layers[+b.getAttribute('data-lv')]; l.on = !l.on; lyTouch(); layerMgr(); }; });
  q('[data-ll]').forEach(function (b) { b.onclick = function () { var l = layers[+b.getAttribute('data-ll')]; l.lock = !l.lock; if (selShape && (selShape.layer || '0') === l.n && l.lock) { selShape = null; hideSheet(); } lyTouch(); layerMgr(); }; });
  q('[data-lc]').forEach(function (b) { b.onchange = function () { layers[+b.getAttribute('data-lc')].c = b.value; lyTouch(); }; });
  q('[data-lu]').forEach(function (b) { b.onclick = function () { curLayer = layers[+b.getAttribute('data-lu')].n; lySave(); lyBtnText(); layerMgr(); }; });
  q('[data-le]').forEach(function (b) { b.onclick = function () { var l = layers[+b.getAttribute('data-le')], old = l.n; lyName(old, function (v) { if (v !== old) { shapes.forEach(function (sh) { if ((sh.layer || '0') === old) { sh.layer = v; sh._d = ++dirtySeq; } }); if (curLayer === old) curLayer = v; l.n = v; kvSet('shapes', shapes); schedulePush(); } lyTouch(); lyBtnText(); layerMgr(); }); }; });
  q('[data-ld]').forEach(function (b) {
    b.onclick = function () {
      var i = +b.getAttribute('data-ld'), l = layers[i], c = lyCount(l.n);
      if (!confirm('Xóa lớp "' + l.n + '"' + (c ? ' và ' + c + ' đối tượng trong lớp?\n(Bấm Hủy để giữ lại, rồi chuyển đối tượng sang lớp khác trước)' : '?'))) return;
      var rm = shapes.filter(function (sh) { return (sh.layer || '0') === l.n; });
      rm.forEach(function (sh) { tomb.push({ kind: 'shape', id: sh.id }); }); shapes = shapes.filter(function (sh) { return (sh.layer || '0') !== l.n; });
      layers.splice(i, 1); if (curLayer === l.n) curLayer = '0'; selShape = null; kvSet('shapes', shapes); kvSet('tomb', tomb); schedulePush(); lyTouch(); lyBtnText(); layerMgr();
    };
  });
  $('lyAdd').onclick = function () { lyName('', function (v) { layers.push({ n: v, c: LY_COL[layers.length % LY_COL.length], on: true, lock: false }); curLayer = v; lyTouch(); lyBtnText(); layerMgr(); }); };
  $('lyAll').onclick = function () { layers.forEach(function (l) { l.on = true; }); lyr.parcel = lyr.label = lyr.pins = true; lyTouch(); layerMgr(); };
  $('lyIso').onclick = function () { layers.forEach(function (l) { l.on = l.n === curLayer; }); lyTouch(); layerMgr(); };
  q('[data-sy]').forEach(function (b) {
    b.onchange = function () { var k = b.getAttribute('data-sy'); if (k === 'bld') bldOn = b.checked; else if (k === 'ranh') cutMode = b.checked ? 'on' : 'off'; else lyr[k] = b.checked; if (!lyr.parcel) { sel = null; hideSheet(); } lyTouch(); };
  });
  q('[data-dx]').forEach(function (b) { b.onchange = function () { var k = b.getAttribute('data-dx'); dxf.layers[k].on = b.checked; dxfOff = dxfOff.filter(function (x) { return x !== k; }); if (!b.checked) dxfOff.push(k); lyTouch(); }; });
  if ($('dxEd')) $('dxEd').onclick = function () { closeDlg(); if (!ed) edStart(); };
  $('lyClose').onclick = closeDlg;
}
$('mLayer').onclick = function () { $('menu').classList.add('hide'); layerMgr(); };
$('tLay').onclick = layerMgr; lyBtnText();


// ================================================================ SỬA BẢN VẼ TRỰC TIẾP (v64) – như AutoCAD
// Làm việc ngay trên bản vẽ DXF/DWG đã mở: chọn (chạm / khung), xóa, di chuyển, sao chép, xoay, tỉ lệ, offset, cắt, nối,
// sửa đỉnh, vẽ thêm (đoạn, polyline, chữ nhật, tròn, chữ) vào layer chọn, quản lý layer, hoàn tác/làm lại, xuất lại DXF.
// Tính thu hồi đất là chức năng riêng (Menu > Thu hồi đất), không tự chạy khi mở bản vẽ.
var ed = null, edDrag = null, edSaveT = 0, edLastDist = 1, edLastTxt = 2;
var ED_COL = ['#ffffff', '#ff3b30', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ff9f0a', '#64d2ff'];
function edK(x, y) {   // đơn vị merc ứng với 1 m mặt đất tại (x, y)
  var cm = cmNow(), a = unmerc(x, y), b = unmerc(x + 100, y);
  if (cm) { var q = vnPts([a, b], cm), d = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (d > 1) return 100 / d; }
  return 1 / Math.cos(a[1] * D2R);
}
function edPairs(p) { var r = []; for (var i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; }
function edFlat(P) { var r = []; P.forEach(function (q) { r.push(q[0], q[1]); }); return r; }
function edBB(o) { var b = [1e18, 1e18, -1e18, -1e18]; for (var k = 0; k < o.p.length; k += 2) { b[0] = Math.min(b[0], o.p[k]); b[2] = Math.max(b[2], o.p[k]); b[1] = Math.min(b[1], o.p[k + 1]); b[3] = Math.max(b[3], o.p[k + 1]); } o.b = b; }
function edClosed(p) { return p.length >= 8 && Math.abs(p[0] - p[p.length - 2]) < 1e-6 && Math.abs(p[1] - p[p.length - 1]) < 1e-6; }
function edArr(ly, t) { var l = dxf.layers[ly]; return t === 'T' ? l.T : l.L; }
function edDefLayer() { var ks = Object.keys(dxf.layers); return ks.indexOf('0') >= 0 ? '0' : ks[0]; }
function edIsPick(m) { return ['dim', 'mir', 'arrc', 'move', 'copy', 'rot', 'scale', 'line', 'pl', 'rect', 'circ', 'text', 'offside', 'trim', 'cloud', 'leader', 'ell', 'seq', 'mdist', 'mcont', 'marea', 'mang', 'mrad', 'mcoord'].indexOf(m) >= 0; }
function edRefSnap(r) { var o = r.o; return r.t === 'T' ? { x: o.x, y: o.y, r: o.r, h: o.h } : { p: o.p.slice() }; }
function edRefSet(r, s) { var o = r.o; if (r.t === 'T') { o.x = s.x; o.y = s.y; o.r = s.r; o.h = s.h; if (!o.r) delete o.r; } else { o.p = s.p.slice(); edBB(o); } }
function edChanged() {
  dxf.mod = Date.now(); var c = 0; Object.keys(dxf.layers).forEach(function (k) { c += dxf.layers[k].L.length + dxf.layers[k].T.length; }); dxf.n = c;
  if (ed) ed.sel = ed.sel.filter(function (r) { return dxf.layers[r.ly] && edArr(r.ly, r.t).indexOf(r.o) >= 0; });
  clearTimeout(edSaveT); edSaveT = setTimeout(function () { kvSet('dxf', dxf); }, 1500); edUI(); draw();
}
function edDo(name, u, r) { r(); ed.undo.push({ n: name, u: u, r: r }); ed.redo = []; if (ed.undo.length > 200) ed.undo.shift(); edChanged(); }
function edGeomOp(name, refs, fn) {
  var bef = refs.map(edRefSnap); refs.forEach(function (r) { fn(r); if (r.t === 'L') edBB(r.o); }); var aft = refs.map(edRefSnap);
  ed.undo.push({ n: name, u: function () { refs.forEach(function (r, i) { edRefSet(r, bef[i]); }); }, r: function () { refs.forEach(function (r, i) { edRefSet(r, aft[i]); }); } }); ed.redo = []; edChanged();
}
function edReplace(dels, adds, name) {
  var recs = dels.map(function (r) { var a = edArr(r.ly, r.t); return { r: r, a: a, i: a.indexOf(r.o) }; }).filter(function (x) { return x.i >= 0; }).sort(function (p, q) { return p.i - q.i; });
  edDo(name, function () {
    adds.forEach(function (r) { var a = edArr(r.ly, r.t), j = a.indexOf(r.o); if (j >= 0) a.splice(j, 1); });
    recs.forEach(function (c) { c.a.splice(Math.min(c.i, c.a.length), 0, c.r.o); });
  }, function () {
    recs.forEach(function (c) { var j = c.a.indexOf(c.r.o); if (j >= 0) c.a.splice(j, 1); });
    adds.forEach(function (r) { edArr(r.ly, r.t).push(r.o); });
  });
}
function edNewL(P, ly, from) { var o = { b: [0, 0, 0, 0], p: edFlat(P) }; edBB(o); if (from) { if (from.k) o.k = from.k; if (from.d) o.d = 1; } else if (ED_SET.ccol) o.k = ED_SET.ccol; return { ly: ly, t: 'L', o: o }; }

// ---------------------------------------------------------------- chọn, bắt điểm
function edVisLayers() { return Object.keys(dxf.layers).filter(function (k) { return dxf.layers[k].on; }); }
function edTextRect(o) {
  var fs = cadView ? o.h * view.s : Math.max(9, Math.min(16, o.h * view.s)), w = Math.max(fs * 0.55 * (o.t || '').length, 10), x = X(o.x), y = Y(o.y), x0 = o.ha === 1 ? x - w / 2 : o.ha === 2 ? x - w : x, y0 = o.va === 3 ? y : o.va === 2 ? y - fs / 2 : y - fs;
  return [x0, y0, x0 + w, y0 + Math.max(fs, 10)];
}
function edHit(px, py, only) {
  var best = null, bd = 16, x = wx(px), y = wy(py), m = 18 / view.s;
  edVisLayers().forEach(function (k) {
    var ly = dxf.layers[k];
    if (only !== 'T') ly.L.forEach(function (o) {
      if (x < o.b[0] - m || x > o.b[2] + m || y < o.b[1] - m || y > o.b[3] + m) return;
      for (var i = 0; i + 3 < o.p.length; i += 2) { var d = distSeg(px, py, X(o.p[i]), Y(o.p[i + 1]), X(o.p[i + 2]), Y(o.p[i + 3])); if (d < bd) { bd = d; best = { ly: k, t: 'L', o: o }; } }
    });
    if (only !== 'L') ly.T.forEach(function (o) {
      if (Math.abs(o.x - x) > 400 / view.s + o.h * 40 || Math.abs(o.y - y) > 400 / view.s + o.h * 40) return;
      var r = edTextRect(o), d = (px >= r[0] - 6 && px <= r[2] + 6 && py >= r[1] - 6 && py <= r[3] + 6) ? 8 : 1e9; if (d < bd) { bd = d; best = { ly: k, t: 'T', o: o }; }
    });
  });
  return best;
}
function edSnapPt(px, py) {   // hút vào đỉnh / trung điểm của nét trên bản vẽ (14 px), nếu không thì đỉnh thửa
  var x = wx(px), y = wy(py), m = 16 / view.s, bv = null, bvd = 14 * 14, bm = null, bmd = 14 * 14; ed.snap = null;
  edVisLayers().forEach(function (k) {
    dxf.layers[k].L.forEach(function (o) {
      if (x < o.b[0] - m || x > o.b[2] + m || y < o.b[1] - m || y > o.b[3] + m) return;
      for (var i = 0; i < o.p.length; i += 2) {
        var dx = X(o.p[i]) - px, dy = Y(o.p[i + 1]) - py, d = dx * dx + dy * dy; if (d < bvd) { bvd = d; bv = [o.p[i], o.p[i + 1]]; }
        if (i + 3 < o.p.length) { var mx = (o.p[i] + o.p[i + 2]) / 2, my = (o.p[i + 1] + o.p[i + 3]) / 2, ex = X(mx) - px, ey = Y(my) - py, e = ex * ex + ey * ey; if (e < bmd) { bmd = e; bm = [mx, my]; } }
      }
    });
  });
  if (bv) { ed.snap = { p: bv, k: 'v' }; return bv.slice(); }
  if (bm) { ed.snap = { p: bm, k: 'm' }; return bm.slice(); }
  var sp = snapW(px, py); return [sp[0], sp[1]];
}
function edPoint(px, py) {   // điểm nhập: bắt điểm + khóa vuông góc (nếu bật)
  var p = edSnapPt(px, py), ref = ed.base || (ed.pts.length ? ed.pts[ed.pts.length - 1] : null);
  if (ed.ortho && ref && !ed.snap) { if (Math.abs(p[0] - ref[0]) > Math.abs(p[1] - ref[1])) p[1] = ref[1]; else p[0] = ref[0]; }
  return p;
}
function edSegRect(ax, ay, bx, by, r) {   // đoạn thẳng cắt/nằm trong hình chữ nhật (Liang–Barsky)
  var t0 = 0, t1 = 1, dx = bx - ax, dy = by - ay, P = [-dx, dx, -dy, dy], Q = [ax - r[0], r[2] - ax, ay - r[1], r[3] - ay];
  for (var i = 0; i < 4; i++) { if (P[i] === 0) { if (Q[i] < 0) return false; } else { var t = Q[i] / P[i]; if (P[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } } }
  return true;
}
function edBoxSel(b, crossing) {
  var r = [Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.max(b.x0, b.x1), Math.max(b.y0, b.y1)], x0 = wx(r[0]), x1 = wx(r[2]), y0 = wy(r[3]), y1 = wy(r[1]), w = [x0, y0, x1, y1], n = 0;
  edVisLayers().forEach(function (k) {
    var ly = dxf.layers[k];
    ly.L.forEach(function (o) {
      if (o.b[2] < x0 || o.b[0] > x1 || o.b[3] < y0 || o.b[1] > y1) return;
      var ok = !crossing ? (o.b[0] >= x0 && o.b[2] <= x1 && o.b[1] >= y0 && o.b[3] <= y1) : (function () { for (var i = 0; i + 3 < o.p.length; i += 2) if (edSegRect(o.p[i], o.p[i + 1], o.p[i + 2], o.p[i + 3], w)) return true; return false; })();
      if (ok && !ed.sel.some(function (s) { return s.o === o; })) { ed.sel.push({ ly: k, t: 'L', o: o }); n++; }
    });
    ly.T.forEach(function (o) { if (o.x >= x0 && o.x <= x1 && o.y >= y0 && o.y <= y1 && !ed.sel.some(function (s) { return s.o === o; })) { ed.sel.push({ ly: k, t: 'T', o: o }); n++; } });
  });
  return n;
}

// ---------------------------------------------------------------- khởi động / thoát
function edStart() {
  if (!dxf) { edNoFile(); return; }
  if (tool) toolStop(); sel = null; selPin = null; selShape = null; hideSheet();
  ed = { mode: 'sel', sel: [], pts: [], base: null, cur: edDefLayer(), cross: false, ortho: false, vsel: -1, box: null, undo: [], redo: [], snap: null, _h: '', tab: 'edit', collapsed: false, seqN: 1, on0: (function () { var o = {}; Object.keys(dxf.layers).forEach(function (k) { o[k] = dxf.layers[k].on; }); return o; })() };
  edRenderTabs(); edRenderTools(); $('ebar').classList.remove('hide'); document.body.classList.add('ted'); edUI(); draw();
}
function edStop() { if (!ed) return; clearTimeout(edSaveT); if (dxf) kvSet('dxf', dxf); ed = null; edDrag = null; $('ebar').classList.add('hide'); document.body.classList.remove('ted'); draw(); }
function edNoFile() {
  dialog('<h3>Sửa bản vẽ</h3><p>Chưa có bản vẽ. Mở file <b>DXF / DWG / DGN</b> để sửa trực tiếp như AutoCAD, hoặc tạo bản vẽ trống để vẽ mới.</p><button id="enOpen" class="pri">Mở file bản vẽ…</button><button id="enNew">Tạo bản vẽ trống</button><button id="enNo">Đóng</button>');
  $('enNo').onclick = closeDlg; $('enOpen').onclick = function () { closeDlg(); $('fDxf').click(); };
  $('enNew').onclick = function () {
    var cm = cmNow(); dxf = { name: 'BanVe_moi.dxf', mode: cm ? 'en' : 'wgs', cm: cm || null, n: 0, layers: { '0': { c: '#ffffff', on: true, L: [], T: [] } }, leaders: [], ins: [] };
    kvSet('dxf', dxf); closeDlg(); edStart(); toast(cm ? 'Bản vẽ trống (hệ VN-2000, KTT ' + cm + '°)' : 'Bản vẽ trống (hệ kinh/vĩ độ). Đặt kinh tuyến trục ở Menu để xuất VN-2000');
  };
}

// ---------------------------------------------------------------- thao tác
function edSelRefs(min) { if (ed.sel.length < (min || 1)) { toast('Hãy chạm chọn đối tượng trước (hoặc dùng Khung)'); return null; } return ed.sel.slice(); }
function edTranslate(dx, dy, copy) {
  var refs = ed.sel.slice(); if (!refs.length) return;
  if (!copy) { edGeomOp('Di chuyển', refs, function (r) { if (r.t === 'T') { r.o.x += dx; r.o.y += dy; } else { for (var i = 0; i < r.o.p.length; i += 2) { r.o.p[i] += dx; r.o.p[i + 1] += dy; } } }); return; }
  var adds = refs.map(function (r) {
    if (r.t === 'T') { var o = {}; for (var k in r.o) o[k] = r.o[k]; o.x += dx; o.y += dy; return { ly: r.ly, t: 'T', o: o }; }
    var n = { b: r.o.b.slice(), p: r.o.p.slice() }; if (r.o.k) n.k = r.o.k; if (r.o.d) n.d = 1; for (var i = 0; i < n.p.length; i += 2) { n.p[i] += dx; n.p[i + 1] += dy; } edBB(n); return { ly: r.ly, t: 'L', o: n };
  });
  edReplace([], adds, 'Sao chép');
}
function edRotScale(kind, v) {
  var refs = ed.sel.slice(), b = ed.base; if (!refs.length || !b) return;
  if (kind === 'rot') {
    var a = v * D2R, c = Math.cos(a), s = Math.sin(a), rp = function (x, y) { return [b[0] + (x - b[0]) * c - (y - b[1]) * s, b[1] + (x - b[0]) * s + (y - b[1]) * c]; };
    edGeomOp('Xoay', refs, function (r) { if (r.t === 'T') { var q = rp(r.o.x, r.o.y); r.o.x = q[0]; r.o.y = q[1]; r.o.r = Math.round((((r.o.r || 0) + v) % 360) * 10) / 10; if (!r.o.r) delete r.o.r; } else for (var i = 0; i < r.o.p.length; i += 2) { var q2 = rp(r.o.p[i], r.o.p[i + 1]); r.o.p[i] = q2[0]; r.o.p[i + 1] = q2[1]; } });
  } else {
    edGeomOp('Tỉ lệ', refs, function (r) { if (r.t === 'T') { r.o.x = b[0] + (r.o.x - b[0]) * v; r.o.y = b[1] + (r.o.y - b[1]) * v; r.o.h *= v; } else for (var i = 0; i < r.o.p.length; i += 2) { r.o.p[i] = b[0] + (r.o.p[i] - b[0]) * v; r.o.p[i + 1] = b[1] + (r.o.p[i + 1] - b[1]) * v; } });
  }
}
function edSelCenter() {
  var x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18; ed.sel.forEach(function (r) { if (r.t === 'T') { x0 = Math.min(x0, r.o.x); x1 = Math.max(x1, r.o.x); y0 = Math.min(y0, r.o.y); y1 = Math.max(y1, r.o.y); } else { x0 = Math.min(x0, r.o.b[0]); x1 = Math.max(x1, r.o.b[2]); y0 = Math.min(y0, r.o.b[1]); y1 = Math.max(y1, r.o.b[3]); } });
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
function edRotApply(refs, snaps, b, deg) {   // đặt lại từ ảnh chụp gốc rồi xoay deg độ quanh b
  var a = deg * D2R, c = Math.cos(a), sn = Math.sin(a), rp = function (x, y) { return [b[0] + (x - b[0]) * c - (y - b[1]) * sn, b[1] + (x - b[0]) * sn + (y - b[1]) * c]; };
  refs.forEach(function (r, k) {
    var sp = snaps[k], o = r.o;
    if (r.t === 'T') { var q = rp(sp.x, sp.y); o.x = q[0]; o.y = q[1]; o.r = Math.round((((sp.r || 0) + deg) % 360) * 10) / 10; if (!o.r) delete o.r; }
    else { var p = sp.p.slice(); for (var i = 0; i < p.length; i += 2) { var q2 = rp(p[i], p[i + 1]); p[i] = q2[0]; p[i + 1] = q2[1]; } o.p = p; edBB(o); }
  });
}
function edNum(kind) {
  var ttl = kind === 'rot' ? 'Xoay quanh điểm gốc' : 'Tỉ lệ quanh điểm gốc', lab = kind === 'rot' ? 'Góc xoay (độ, dương = ngược chiều kim đồng hồ)' : 'Hệ số tỉ lệ (ví dụ 2 = phóng gấp đôi)', def = kind === 'rot' ? '90' : '1';
  dialog('<h3>' + ttl + '</h3><label style="font-size:13px">' + lab + '<input id="enV" inputmode="decimal" value="' + def + '" style="' + INP + '"></label><button id="enOk" class="pri">Thực hiện</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = function () { closeDlg(); ed.base = null; edUI(); draw(); };
  $('enOk').onclick = function () { var v = parseFloat(String($('enV').value).replace(',', '.')); if (!isFinite(v) || (kind === 'scale' && v <= 0)) { toast('Giá trị không hợp lệ'); return; } closeDlg(); edRotScale(kind, v); ed.base = null; ed.mode = 'sel'; edUI(); draw(); };
}
function edOffsetPath(P0, d, closed) {
  var P = []; P0.forEach(function (p) { if (!P.length || Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]) > 1e-6) P.push(p); });
  if (closed && P.length > 1 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-6) P.pop();
  var n = P.length; if (n < 2) return null; var segN = closed ? n : n - 1, ns = [], i;
  for (i = 0; i < segN; i++) { var a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); ns.push([-dy / L, dx / L, dx / L, dy / L]); }
  var line = function (k) { var a = P[k % n], q = ns[k]; return [a[0] + q[0] * d, a[1] + q[1] * d, q[2], q[3]]; }, out = [];
  if (!closed) out.push([P[0][0] + ns[0][0] * d, P[0][1] + ns[0][1] * d]);
  for (i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    var s0 = closed ? (i - 1 + n) % n : i - 1, s1 = i, A = line(s0), B = line(s1), den = A[2] * B[3] - A[3] * B[2];
    if (Math.abs(den) < 1e-9) out.push([P[i][0] + ns[s1][0] * d, P[i][1] + ns[s1][1] * d]);
    else { var t = ((B[0] - A[0]) * B[3] - (B[1] - A[1]) * B[2]) / den, x = A[0] + A[2] * t, y = A[1] + A[3] * t; if (Math.hypot(x - P[i][0], y - P[i][1]) > 4 * Math.abs(d)) { out.push([P[i][0] + ns[s0][0] * d, P[i][1] + ns[s0][1] * d]); out.push([P[i][0] + ns[s1][0] * d, P[i][1] + ns[s1][1] * d]); } else out.push([x, y]); }
  }
  if (!closed) out.push([P[n - 1][0] + ns[n - 2][0] * d, P[n - 1][1] + ns[n - 2][1] * d]); else out.push(out[0].slice());
  return out;
}
function edOffsetStart() {
  var r = ed.sel.length === 1 && ed.sel[0].t === 'L' ? ed.sel[0] : null; if (!r) { toast('Offset: hãy chọn đúng 1 đường'); return; }
  dialog('<h3>Offset (song song)</h3><label style="font-size:13px">Khoảng cách (m)<input id="enV" inputmode="decimal" value="' + edLastDist + '" style="' + INP + '"></label><button id="enOk" class="pri">Tiếp tục</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () { var v = parseFloat(String($('enV').value).replace(',', '.')); if (!(v > 0)) { toast('Nhập khoảng cách > 0'); return; } edLastDist = v; closeDlg(); ed.mode = 'offside'; ed.off = { r: r, d: v }; edUI(); draw(); };
}
function edOffsetAt(w) {   // w: điểm chạm (merc) cho biết phía cần offset
  var r = ed.off.r, P = edPairs(r.o.p), best = 1e30, sg = 1;
  for (var i = 0; i + 1 < P.length; i++) {
    var a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((w[0] - a[0]) * dx + (w[1] - a[1]) * dy) / L2)) : 0, qx = a[0] + t * dx, qy = a[1] + t * dy, dd = Math.hypot(w[0] - qx, w[1] - qy);
    if (dd < best) { best = dd; sg = (dx * (w[1] - a[1]) - dy * (w[0] - a[0])) >= 0 ? 1 : -1; }
  }
  var dm = ed.off.d * edK(P[0][0], P[0][1]) * sg, out = edOffsetPath(P, dm, edClosed(r.o.p));
  if (!out) { toast('Không offset được đường này'); return; }
  var nr = edNewL(out, r.ly, r.o); edReplace([], [nr], 'Offset'); ed.sel = [nr]; ed.mode = 'sel'; ed.off = null; edUI(); draw();
}
function edSegT(a, b, c, d) {
  var rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-12) return null;
  var qx = c[0] - a[0], qy = c[1] - a[1], t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null; return t;
}
function edTrimAt(w) {
  var px = X(w[0]), py = Y(w[1]), h = edHit(px, py, 'L'); if (!h) { toast('Chạm vào nét cần cắt'); return; }
  var o = h.o, P = edPairs(o.p), segs = P.length - 1, closed = edClosed(o.p), S = [], i, j;
  var tolb = 1e-6;
  edVisLayers().forEach(function (k) {
    dxf.layers[k].L.forEach(function (q) {
      if (q === o || q.b[2] < o.b[0] - tolb || q.b[0] > o.b[2] + tolb || q.b[3] < o.b[1] - tolb || q.b[1] > o.b[3] + tolb) return;
      for (i = 0; i < segs; i++) for (j = 0; j + 3 < q.p.length; j += 2) { var t = edSegT(P[i], P[i + 1], [q.p[j], q.p[j + 1]], [q.p[j + 2], q.p[j + 3]]); if (t !== null) S.push(i + t); }
    });
  });
  S.sort(function (a, b) { return a - b; }); S = S.filter(function (v, k) { return !k || v - S[k - 1] > 1e-7; });
  var sc = 0, bd = 1e30; for (i = 0; i < segs; i++) { var a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, t2 = L2 ? Math.max(0, Math.min(1, ((w[0] - a[0]) * dx + (w[1] - a[1]) * dy) / L2)) : 0, d2 = Math.hypot(w[0] - a[0] - t2 * dx, w[1] - a[1] - t2 * dy); if (d2 < bd) { bd = d2; sc = i + t2; } }
  var ptAt = function (s) { var k = Math.min(Math.floor(s + 1e-12), segs - 1), t = s - k; return [P[k][0] + t * (P[k + 1][0] - P[k][0]), P[k][1] + t * (P[k + 1][1] - P[k][1])]; };
  var sub = function (sa, sb) {
    if (sb - sa < 1e-9) return null; var r = [ptAt(sa)]; for (var k = Math.floor(sa) + 1; k < sb - 1e-9; k++) r.push(P[k]); r.push(ptAt(sb));
    var u = []; r.forEach(function (q) { if (!u.length || Math.hypot(q[0] - u[u.length - 1][0], q[1] - u[u.length - 1][1]) > 1e-7) u.push(q); }); return u.length >= 2 ? u : null;
  };
  var pieces = [], lo = null, hi = null;
  S.forEach(function (v) { if (v < sc - 1e-9) lo = v; });
  for (i = 0; i < S.length; i++) if (S[i] > sc + 1e-9) { hi = S[i]; break; }
  if (closed) {
    if (S.length < 2) { toast('Hình kín cần ít nhất 2 giao điểm để cắt'); return; }
    if (lo === null) lo = S[S.length - 1]; if (hi === null) hi = S[0];
    if (lo < hi) { var A = sub(hi, segs), B = sub(0, lo); var m = []; if (A) m = m.concat(A); if (B) m = m.concat(m.length ? B.slice(1) : B); if (m.length >= 2) pieces.push(m); }
    else { var C = sub(hi, lo); if (C) pieces.push(C); }
  } else {
    if (!S.length) { toast('Không có giao điểm với nét khác để cắt'); return; }
    if (lo !== null) { var A2 = sub(0, lo); if (A2) pieces.push(A2); }
    if (hi !== null) { var B2 = sub(hi, segs); if (B2) pieces.push(B2); }
  }
  var adds = pieces.map(function (pp) { return edNewL(pp, h.ly, o); });
  edReplace([h], adds, 'Cắt'); ed.sel = []; edUI(); draw();
}
function edJoin() {
  var refs = ed.sel.filter(function (r) { return r.t === 'L' && r.o.p.length >= 4; }); if (refs.length < 2) { toast('Nối: chọn từ 2 đường trở lên'); return; }
  var tol = 0.05 * edK(refs[0].o.p[0], refs[0].o.p[1]), dd = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  var items = refs.map(function (r) { return { r: r, P: edPairs(r.o.p), used: false }; }), dels = [], adds = [];
  items.forEach(function (it) {
    if (it.used) return; it.used = true; var chain = it.P.slice(), mem = [it], again = true;
    while (again) {
      again = false;
      for (var k = 0; k < items.length; k++) {
        var q = items[k]; if (q.used) continue; var s = chain[0], e = chain[chain.length - 1], qa = q.P[0], qb = q.P[q.P.length - 1];
        if (dd(e, qa) <= tol) chain = chain.concat(q.P.slice(1)); else if (dd(e, qb) <= tol) chain = chain.concat(q.P.slice().reverse().slice(1));
        else if (dd(s, qb) <= tol) chain = q.P.slice(0, -1).concat(chain); else if (dd(s, qa) <= tol) chain = q.P.slice().reverse().slice(0, -1).concat(chain); else continue;
        q.used = true; mem.push(q); again = true; break;
      }
    }
    if (mem.length > 1) { if (dd(chain[0], chain[chain.length - 1]) <= tol && chain.length > 3) chain[chain.length - 1] = chain[0].slice(); mem.forEach(function (m) { dels.push(m.r); }); adds.push(edNewL(chain, mem[0].r.ly, mem[0].r.o)); }
  });
  if (!adds.length) { toast('Không có đầu nút nào trùng nhau (sai lệch tối đa 5 cm)'); return; }
  edReplace(dels, adds, 'Nối'); ed.sel = adds; edUI(); draw(); toast('Đã nối thành ' + adds.length + ' đường');
}
function edDelete() { var refs = edSelRefs(); if (!refs) return; edReplace(refs, [], 'Xóa'); ed.sel = []; edUI(); draw(); toast('Đã xóa ' + refs.length + ' đối tượng'); }
function edAddPoly(P, closed) { if (!edLayerOk()) return; if (closed && (P[0][0] !== P[P.length - 1][0] || P[0][1] !== P[P.length - 1][1])) P = P.concat([P[0].slice()]); var nr = edNewL(P, ed.cur); edReplace([], [nr], 'Vẽ'); }
function edLayerOk() { var ly = dxf.layers[ed.cur]; if (!ly) { ed.cur = edDefLayer(); ly = dxf.layers[ed.cur]; } if (!ly.on) { ly.on = true; toast('Đã bật layer "' + ed.cur + '" để vẽ'); } return true; }
function edText(pt) {
  if (!edLayerOk()) return;
  dialog('<h3>Chữ trên bản vẽ</h3><input id="enT" placeholder="Nội dung chữ" style="' + INP + '"><label style="font-size:13px">Chiều cao chữ (m)<input id="enH" inputmode="decimal" value="' + edLastTxt + '" style="' + INP + '"></label><button id="enOk" class="pri">Đặt chữ</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () {
    var t = $('enT').value.trim().slice(0, 120), h = parseFloat(String($('enH').value).replace(',', '.')); if (!t) { toast('Chưa nhập chữ'); return; } if (!(h > 0)) h = 2; edLastTxt = h;
    var o = { x: pt[0], y: pt[1], t: t, h: h * edK(pt[0], pt[1]) }; if (ED_SET.ccol) o.k = ED_SET.ccol; closeDlg(); var nr = { ly: ed.cur, t: 'T', o: o }; edReplace([], [nr], 'Chữ');
  };
}
function edPick(pt, raw) {
  var m = ed.mode;
  if (m === 'move' || m === 'copy') {
    if (!ed.sel.length) { toast('Hãy chọn đối tượng trước'); ed.mode = 'sel'; return; }
    if (!ed.base) ed.base = pt; else { edTranslate(pt[0] - ed.base[0], pt[1] - ed.base[1], m === 'copy'); if (m === 'move') { ed.base = null; ed.mode = 'sel'; } }
  } else if (m === 'rot') { if (ed.pickPivot) { ed.base = pt; ed.pickPivot = false; toast('Đã đặt tâm xoay. Vuốt ngón tay để xoay'); } else toast('Đặt ngón tay lên bản đồ rồi vuốt quanh tâm (chấm đỏ) để xoay'); }
  else if (m === 'scale') { ed.base = pt; edNum(m); }
  else if (edNeed(m)) { if (ed.pts.length >= edNeed(m)) { edCommitPending(); ed.pts = [pt]; } else ed.pts.push(pt); }
  else if (m === 'arrc') edArrayPolar(pt);
  else if (m === 'pl') ed.pts.push(pt);
  else if (m === 'text') edText(pt);
  else if (m === 'cloud') ed.pts.push(pt);
  else if (m === 'leader') { if (!ed.pts.length) ed.pts = [pt]; else { var tp = ed.pts[0]; ed.pts = []; edLeader(tp, pt); } }
  else if (m === 'seq') edSeq(pt);
  else if (m === 'mdist') { if (ed.pts.length >= 2) ed.pts = []; ed.pts.push(pt); }
  else if (m === 'mang' || m === 'mrad') { if (ed.pts.length >= 3) ed.pts = []; ed.pts.push(pt); }
  else if (m === 'mcoord') ed.pts = [pt];
  else if (m === 'mcont' || m === 'marea') ed.pts.push(pt);
  else if (m === 'offside') edOffsetAt(raw || pt);
  else if (m === 'trim') edTrimAt(raw || pt);
  edUI(); draw();
}
function edCommitPending() {   // hình 2 điểm (đoạn, chữ nhật, tròn, elip) đang chờ chỉnh → ghi vào bản vẽ
  if (!ed || !edNeed(ed.mode) || ed.pts.length < edNeed(ed.mode)) return false;
  var m = ed.mode, a = ed.pts[0], pt = ed.pts[1], p3 = ed.pts[2]; ed.pts = [];
  if (m === 'dim') edDimCommit(a, pt, p3);
  else if (m === 'mir') edMirCommit(a, pt);
  else if (m === 'line') edAddPoly([a, pt], false);
  else if (m === 'rect') edAddPoly([a, [pt[0], a[1]], pt, [a[0], pt[1]], a], true);
  else if (m === 'ell') edEllipse(a, pt);
  else { var r = Math.hypot(pt[0] - a[0], pt[1] - a[1]), P = []; if (r > 1e-6) { for (var i = 0; i <= 64; i++) { var t = i / 64 * 2 * Math.PI; P.push([a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]); } edAddPoly(P, true); } }
  return true;
}
function edFinishCloud() { if (ed.mode !== 'cloud') return; if (ed.pts.length < 3) { toast('Cần ít nhất 3 điểm'); return; } var P = edCloud(ed.pts.concat([ed.pts[0]]).slice(0, -1), 22 / view.s); ed.pts = []; edAddPoly(P, true); edUI(); draw(); }
function edFinishPl(close) {
  if (ed.mode !== 'pl') return; if (ed.pts.length < 2) { ed.pts = []; edUI(); draw(); return; }
  edAddPoly(ed.pts.slice(), close && ed.pts.length >= 3); ed.pts = []; edUI(); draw();
}

// ---------------------------------------------------------------- sửa đỉnh
function edVRef() { return ed.sel.length === 1 && ed.sel[0].t === 'L' ? ed.sel[0] : null; }
function edVtxAt(px, py, r) {
  var p = r.o.p, bi = -1, bd = 22 * 22, mi = -1, md = 18 * 18, last = edClosed(p) ? p.length - 2 : p.length;
  for (var i = 0; i < last; i += 2) { var dx = X(p[i]) - px, dy = Y(p[i + 1]) - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
  if (bi >= 0) return { k: 'v', i: bi };
  for (var j = 0; j + 3 < p.length; j += 2) { var mx = X((p[j] + p[j + 2]) / 2) - px, my = Y((p[j + 1] + p[j + 3]) / 2) - py, e = mx * mx + my * my; if (e < md) { md = e; mi = j; } }
  return mi >= 0 ? { k: 'm', i: mi } : null;
}
function edVtxDel() {
  var r = edVRef(); if (!r || ed.vsel < 0) { toast('Chạm vào một ô vuông (đỉnh) trước'); return; }
  var P = edPairs(r.o.p), closed = edClosed(r.o.p), i = ed.vsel / 2; if (closed) P.pop(); if (P.length <= (closed ? 3 : 2)) { toast('Không thể xóa: không đủ đỉnh'); return; }
  P.splice(i, 1); if (closed) P.push(P[0].slice()); var bef = r.o.p.slice(), aft = edFlat(P);
  edDo('Xóa đỉnh', function () { r.o.p = bef.slice(); edBB(r.o); }, function () { r.o.p = aft.slice(); edBB(r.o); }); ed.vsel = -1; edUI(); draw();
}
function edVtxClose() {
  var r = edVRef(); if (!r) { toast('Chọn 1 đường trước'); return; } var p = r.o.p, bef = p.slice(), aft;
  if (edClosed(p)) aft = p.slice(0, -2); else { if (p.length < 6) { toast('Cần ít nhất 3 đỉnh để đóng'); return; } aft = p.concat([p[0], p[1]]); }
  edDo(edClosed(p) ? 'Mở đường' : 'Đóng đường', function () { r.o.p = bef.slice(); edBB(r.o); }, function () { r.o.p = aft.slice(); edBB(r.o); }); ed.vsel = -1; edUI(); draw();
}

// ---------------------------------------------------------------- cử chỉ
function edBegin(px, py) {
  if (ed.mode === 'box') { ed.box = { x0: px, y0: py, x1: px, y1: py }; return { k: 'box' }; }
  if (ed.mode === 'sketch') { return { k: 'sk', pts: [[wx(px), wy(py)]] }; }
  if (ed.mode === 'rot' && ed.base && !ed.pickPivot && ed.sel.length) {   // vuốt ngón tay quanh tâm để xoay
    var bx = X(ed.base[0]), by = Y(ed.base[1]); if (Math.hypot(px - bx, py - by) < 12) { toast('Chạm xa tâm xoay hơn một chút rồi vuốt'); return null; }
    return { k: 'rot', refs: ed.sel.slice(), snaps: ed.sel.map(edRefSnap), a0: Math.atan2(-(py - by), px - bx) / D2R, ang: 0, px: px, py: py };
  }
  if (edIsPick(ed.mode) && ed.pts.length && !ed.cross) {   // kéo đổi vị trí điểm đang vẽ / đo (như trong công cụ thu hồi)
    var bi = -1, bd = 26 * 26; ed.pts.forEach(function (q, i) { var dx = X(q[0]) - px, dy = Y(q[1]) - py, d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0) return { k: 'pt', i: bi };
  }
  if (ed.mode === 'vtx') { var r = edVRef(); if (r) { var h = edVtxAt(px, py, r); if (h && h.k === 'v') { ed.vsel = h.i; return { k: 'vtx', r: r, i: h.i, bef: r.o.p.slice(), moved: false }; } } }
  return null;
}
function edMove(px, py) {
  if (edDrag.k === 'box') { ed.box.x1 = px; ed.box.y1 = py; return; }
  if (edDrag.k === 'pt') { ed.pts[edDrag.i] = edSnapPt(px, py); return; }
  if (edDrag.k === 'rot') {
    var bb = ed.base, d = Math.atan2(-(py - Y(bb[1])), px - X(bb[0])) / D2R - edDrag.a0; d = ((d + 540) % 360) - 180;
    var prev = edDrag.last === undefined ? 0 : edDrag.last; if (Math.abs(d - prev) > 180) d += d < prev ? 360 : -360; edDrag.last = d;   // liên tục qua ±180°
    var ang = Math.round(d * 2) / 2; if (Math.abs(ang - Math.round(ang / 15) * 15) < 2) ang = Math.round(ang / 15) * 15;   // hút mốc 15°
    edDrag.ang = ang; edDrag.px = px; edDrag.py = py; edRotApply(edDrag.refs, edDrag.snaps, bb, ang); ed.rotAng = ang; return;
  }
  if (edDrag.k === 'sk') { var lq = edDrag.pts[edDrag.pts.length - 1], nq = [wx(px), wy(py)]; if (Math.hypot(X(nq[0]) - X(lq[0]), Y(nq[1]) - Y(lq[1])) > 3) edDrag.pts.push(nq); return; }
  if (edDrag.k === 'vtx') {
    var p = edSnapPt(px, py), o = edDrag.r.o, cl = edClosed(edDrag.bef), n = o.p.length; edDrag.moved = true;
    o.p[edDrag.i] = p[0]; o.p[edDrag.i + 1] = p[1]; if (cl && edDrag.i === 0) { o.p[n - 2] = p[0]; o.p[n - 1] = p[1]; } edBB(o);
  }
}
function edEnd(px, py) {
  if (edDrag.k === 'pt') { edUI(); return; }
  if (edDrag.k === 'rot') {
    var rd = edDrag, aft = rd.refs.map(edRefSnap), bef = rd.snaps, rf = rd.refs, deg = rd.ang; ed.rotAng = null;
    if (!deg) { edRotApply(rf, bef, ed.base, 0); return; }
    ed.undo.push({ n: 'Xoay ' + deg + '°', u: function () { rf.forEach(function (r, k) { edRefSet(r, bef[k]); }); }, r: function () { rf.forEach(function (r, k) { edRefSet(r, aft[k]); }); } }); ed.redo = []; edChanged(); toast('Đã xoay ' + edNumFmt(deg, 1) + '°'); return;
  }
  if (edDrag.k === 'sk') { edSketchEnd(edDrag.pts); edUI(); return; }
  if (edDrag.k === 'box') {
    var b = ed.box; ed.box = null; if (Math.abs(b.x1 - b.x0) < 6 && Math.abs(b.y1 - b.y0) < 6) return;
    var n = edBoxSel(b, b.x1 < b.x0); toast(n ? 'Chọn thêm ' + n + ' đối tượng' : 'Không có đối tượng trong khung'); edUI(); return;
  }
  if (edDrag.k === 'vtx') {
    if (!edDrag.moved) return; var r = edDrag.r, bef = edDrag.bef, aft = r.o.p.slice();
    ed.undo.push({ n: 'Sửa đỉnh', u: function () { r.o.p = bef.slice(); edBB(r.o); }, r: function () { r.o.p = aft.slice(); edBB(r.o); } }); ed.redo = []; edChanged();
  }
}
function edTap(px, py) {
  var m = ed.mode;
  if (edIsPick(m)) {
    if (ed.cross) { toast('Đang ở chế độ tâm ngắm: di bản đồ rồi bấm Chốt'); return; }
    var raw = [wx(px), wy(py)]; edPick(m === 'trim' || m === 'offside' ? raw : edPoint(px, py), raw); return;
  }
  if (m === 'vtx') {
    var vr = edVRef(); if (vr) { var h = edVtxAt(px, py, vr); if (h) { if (h.k === 'v') ed.vsel = h.i; else { var p = vr.o.p, bef = p.slice(), mx = (p[h.i] + p[h.i + 2]) / 2, my = (p[h.i + 1] + p[h.i + 3]) / 2, aft = p.slice(0, h.i + 2).concat([mx, my], p.slice(h.i + 2)); edDo('Thêm đỉnh', function () { vr.o.p = bef.slice(); edBB(vr.o); }, function () { vr.o.p = aft.slice(); edBB(vr.o); }); ed.vsel = h.i + 2; } edUI(); draw(); return; } }
  }
  if (m === 'sketch') return;
  if (m === 'hatch' || m === 'ext' || m === 'fil') { edNewToolTap(m, px, py); return; }
  if (m === 'marc' || m === 'mdiv') { var mh = edHit(px, py); if (mh && mh.t === 'L') { if (m === 'marc') edMeasObj(mh); else edDivide(mh); } else toast('Chạm vào một nét (đường) trên bản vẽ'); return; }
  var hit = edHit(px, py);
  if (!hit) { if (ed.sel.length) { ed.sel = []; ed.vsel = -1; } edUI(); draw(); return; }
  var k = -1; ed.sel.forEach(function (s, i) { if (s.o === hit.o) k = i; });
  if (m === 'vtx') { ed.sel = [hit]; ed.vsel = -1; } else if (k >= 0) ed.sel.splice(k, 1); else ed.sel.push(hit);
  edUI(); draw();
}

// ---------------------------------------------------------------- vẽ lên bản đồ + thanh trạng thái
function edInfo() {
  if (!ed.sel.length) return 'Chạm vào nét hoặc chữ để chọn (chạm lại để bỏ chọn, chạm vùng trống để bỏ hết)';
  var t = 'Đã chọn <b>' + ed.sel.length + '</b> đối tượng';
  if (ed.sel.length === 1) {
    var r = ed.sel[0], o = r.o; t += ' · layer <b>' + esc(r.ly) + '</b>';
    if (r.t === 'T') t += ' · chữ “' + esc((o.t || '').slice(0, 30)) + '”';
    else { var P = edPairs(o.p), k = edK(P[0][0], P[0][1]), L = 0, i; for (i = 0; i + 1 < P.length; i++) L += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); t += ' · dài <b>' + edLs(L / k) + '</b>'; if (edClosed(o.p)) { var A = 0; for (i = 0; i + 1 < P.length; i++) A += P[i][0] * P[i + 1][1] - P[i + 1][0] * P[i][1]; t += ' · DT <b>' + edAs(Math.abs(A) / 2 / (k * k)) + '</b>'; } }
  }
  return t;
}
function edHudText(live) {
  var m = ed.mode, t = '', st = ed.pts.length, k = live ? edK(live[0], live[1]) : 1, dm = function (a, b) { return f2n(Math.hypot(b[0] - a[0], b[1] - a[1]) / k) + ' m'; };
  if (m === 'sel') t = edInfo();
  else if (m === 'box') t = 'Kéo khung trên bản đồ. Trái→phải: chọn đối tượng nằm trọn trong khung. Phải→trái: chọn cả đối tượng chạm khung. ' + (ed.sel.length ? 'Đang chọn ' + ed.sel.length : '');
  else if (m === 'move' || m === 'copy') t = (m === 'move' ? 'Di chuyển ' : 'Sao chép ') + ed.sel.length + ' đối tượng: ' + (ed.base ? 'chọn điểm đến' + (live ? ' · ' + dm(ed.base, live) : '') : 'chọn điểm gốc');
  else if (m === 'rot') t = ed.pickPivot ? 'Xoay: chạm vị trí tâm xoay mới' : 'Xoay ' + ed.sel.length + ' đối tượng: đặt ngón tay lên bản đồ rồi <b>vuốt quanh tâm</b> (chấm đỏ)' + (ed.rotAng != null ? ' · góc <b>' + edNumFmt(ed.rotAng, 1) + '°</b>' : '');
  else if (m === 'scale') t = 'Tỉ lệ: chọn điểm gốc (tâm)';
  else if (m === 'offside') t = 'Offset ' + f2n(ed.off.d) + ' m: chạm vào phía cần offset';
  else if (m === 'trim') t = 'Cắt: chạm vào đoạn cần bỏ (cắt tới giao điểm với nét khác)';
  else if (m === 'vtx') t = edVRef() ? 'Sửa đỉnh: kéo ô vuông để dời, chạm chấm tròn để thêm đỉnh, chạm ô vuông rồi bấm Xóa đỉnh' : 'Sửa đỉnh: chạm chọn 1 đường trước';
  else if (m === 'dim' && st < 3) t = ['Kích thước: chọn điểm đầu', 'Kích thước: chọn điểm cuối', 'Kích thước: chọn vị trí đặt đường kích thước (kéo ra xa nét)'][st];
  else if (m === 'mir' && st < 2) t = st ? 'Đối xứng: chọn điểm thứ hai của trục' : 'Đối xứng ' + ed.sel.length + ' đối tượng: chọn điểm thứ nhất của trục';
  else if (m === 'hatch') t = 'Tô vân: chạm vào đường kín cần tô (layer ' + esc(ed.cur) + ')';
  else if (m === 'ext') t = 'Kéo dài: chạm gần ĐẦU nét hở cần kéo dài tới nét kế tiếp';
  else if (m === 'fil') t = ed.fil ? 'Bo góc: chọn nét thứ hai' : 'Bo góc: chọn nét thứ nhất (đoạn ở đầu nét hở)';
  else if (m === 'arrc') t = 'Nhân dãy tròn: chạm điểm làm tâm';
  else if (st >= edNeed(m) && edNeed(m)) t = 'Kéo các điểm để chỉnh hình · bấm <b>Xong</b> để ghi (hoặc chạm chỗ khác để ghi và vẽ hình mới)';
  else if (m === 'line') t = st ? 'Đoạn thẳng: chọn điểm cuối' + (live ? ' · ' + dm(ed.pts[0], live) : '') : 'Đoạn thẳng: chọn điểm đầu';
  else if (m === 'pl') { var L = 0, i; for (i = 1; i < st; i++) L += Math.hypot(ed.pts[i][0] - ed.pts[i - 1][0], ed.pts[i][1] - ed.pts[i - 1][1]); if (live && st) L += Math.hypot(live[0] - ed.pts[st - 1][0], live[1] - ed.pts[st - 1][1]); t = 'Polyline: ' + st + ' điểm' + (st ? ' · dài ' + f2n(L / k) + ' m' : '') + ' · chọn điểm tiếp, bấm Xong khi kết thúc'; }
  else if (m === 'rect') t = st ? 'Chữ nhật: chọn góc đối diện' + (live ? ' · ' + f2n(Math.abs(live[0] - ed.pts[0][0]) / k) + ' × ' + f2n(Math.abs(live[1] - ed.pts[0][1]) / k) + ' m' : '') : 'Chữ nhật: chọn góc thứ nhất';
  else if (m === 'circ') t = st ? 'Tròn: chọn điểm trên đường tròn' + (live ? ' · bán kính ' + dm(ed.pts[0], live) : '') : 'Tròn: chọn tâm';
  else if (m === 'text') t = 'Chữ: chọn vị trí đặt chữ';
  else if (m === 'cloud') t = 'Mây (khoanh vùng sửa): ' + st + ' điểm · chọn các đỉnh, bấm Xong để vẽ mây';
  else if (m === 'leader') t = st ? 'Chú thích: chọn điểm đặt chữ' : 'Chú thích: chọn điểm mũi tên chỉ vào';
  else if (m === 'ell') t = st ? 'Elip: chọn góc đối diện của khung bao' : 'Elip: chọn góc thứ nhất của khung bao';
  else if (m === 'sketch') t = 'Phác thảo: vuốt ngón tay trên bản đồ để vẽ tự do (tự làm trơn thành đường gấp khúc)';
  else if (m === 'seq') t = 'Đánh số: chạm vị trí đặt số <b>' + (ed.seqN || 1) + '</b>, các số sau tự tăng';
  else if (m.charAt(0) === 'm' && ['mdist', 'mcont', 'marea', 'mang', 'marc', 'mrad', 'mcoord', 'mdiv'].indexOf(m) >= 0) t = edMeasHud(m, live);
  if (ed.cross && edIsPick(m)) t += ' · bấm <b>Chốt</b>';
  if (ed.ortho && edIsPick(m)) t += ' · ⊥';
  return t + ' <small style="opacity:.7">[layer ' + esc(ed.cur) + ']</small>';
}
function edDraw() {
  if (!ed || !dxf) return; g.save(); g.setLineDash([]); g.lineJoin = 'round'; g.lineCap = 'round'; g.textBaseline = 'alphabetic';
  var pickM = edIsPick(ed.mode), live = null; if (ed.cross && pickM) live = edPoint(W / 2, H / 2); else ed.snap = null;
  // đối tượng đang chọn
  g.strokeStyle = '#facc15'; g.fillStyle = '#facc15'; g.lineWidth = 3;
  ed.sel.forEach(function (r) {
    if (r.t === 'T') { var q = edTextRect(r.o); g.strokeRect(q[0] - 3, q[1] - 3, q[2] - q[0] + 6, q[3] - q[1] + 6); return; }
    var p = r.o.p; g.beginPath(); for (var i = 0; i < p.length; i += 2) { var x = X(p[i]), y = Y(p[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
  });
  // ô vuông tay nắm / sửa đỉnh
  var vr = ed.mode === 'vtx' ? edVRef() : null;
  if (vr) {
    var p2 = vr.o.p, cl = edClosed(p2), last = cl ? p2.length - 2 : p2.length, i2;
    for (i2 = 0; i2 + 3 < p2.length; i2 += 2) { var mx = X((p2[i2] + p2[i2 + 2]) / 2), my = Y((p2[i2 + 1] + p2[i2 + 3]) / 2); g.fillStyle = '#22c55e'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(mx, my, 5, 0, 7); g.fill(); g.stroke(); }
    for (i2 = 0; i2 < last; i2 += 2) { var sx = X(p2[i2]), sy = Y(p2[i2 + 1]); g.fillStyle = i2 === ed.vsel ? '#ef4444' : '#3b82f6'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.fillRect(sx - 7, sy - 7, 14, 14); g.strokeRect(sx - 7, sy - 7, 14, 14); }
  } else if (ed.sel.length && ed.sel.length <= 20) ed.sel.forEach(function (r) { if (r.t !== 'L' || r.o.p.length > 120) return; g.fillStyle = '#3b82f6'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; for (var i = 0; i < r.o.p.length; i += 2) { var sx = X(r.o.p[i]), sy = Y(r.o.p[i + 1]); g.fillRect(sx - 4, sy - 4, 8, 8); g.strokeRect(sx - 4, sy - 4, 8, 8); } });
  // xem trước khi di chuyển / sao chép
  if ((ed.mode === 'move' || ed.mode === 'copy') && ed.base && live) {
    var dx = live[0] - ed.base[0], dy = live[1] - ed.base[1]; g.strokeStyle = '#38bdf8'; g.lineWidth = 2; g.setLineDash([6, 4]);
    ed.sel.forEach(function (r) { if (r.t !== 'L') return; var p = r.o.p; g.beginPath(); for (var i = 0; i < p.length; i += 2) { var x = X(p[i] + dx), y = Y(p[i + 1] + dy); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); });
    g.beginPath(); g.moveTo(X(ed.base[0]), Y(ed.base[1])); g.lineTo(X(live[0]), Y(live[1])); g.stroke(); g.setLineDash([]);
  }
  if (ed.base) { var bx = X(ed.base[0]), by = Y(ed.base[1]); g.strokeStyle = '#ef4444'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(bx - 9, by); g.lineTo(bx + 9, by); g.moveTo(bx, by - 9); g.lineTo(bx, by + 9); g.stroke(); }
  // hình đang vẽ
  var cur = ed.pts.slice(); if (live && cur.length && (ed.mode === 'pl' || (ed.mode === 'line' && cur.length < 2))) cur.push(live);
  if (cur.length && ['line', 'pl', 'rect', 'circ'].indexOf(ed.mode) >= 0) {
    g.strokeStyle = '#fb923c'; g.lineWidth = 2.5; g.setLineDash([7, 5]);
    if (ed.mode === 'rect' && (ed.pts[1] || live) && ed.pts.length) { var a = ed.pts[0], lv = ed.pts[1] || live; g.beginPath(); g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(lv[0]), Y(a[1])); g.lineTo(X(lv[0]), Y(lv[1])); g.lineTo(X(a[0]), Y(lv[1])); g.closePath(); g.stroke(); }
    else if (ed.mode === 'circ' && (ed.pts[1] || live) && ed.pts.length) { var c = ed.pts[0], lc = ed.pts[1] || live; g.beginPath(); g.arc(X(c[0]), Y(c[1]), Math.hypot(lc[0] - c[0], lc[1] - c[1]) * view.s, 0, 7); g.stroke(); }
    else { g.beginPath(); cur.forEach(function (q, i) { var x = X(q[0]), y = Y(q[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); }
    g.setLineDash([]); ed.pts.forEach(function (q) { g.fillStyle = '#fff'; g.strokeStyle = '#ea580c'; g.lineWidth = 2; g.beginPath(); g.arc(X(q[0]), Y(q[1]), 5, 0, 7); g.fill(); g.stroke(); });
  }
  if (ed.box) { var b = ed.box, cr = b.x1 < b.x0; g.lineWidth = 1.5; g.strokeStyle = cr ? '#22c55e' : '#38bdf8'; g.fillStyle = cr ? '#22c55e22' : '#38bdf822'; g.setLineDash(cr ? [6, 4] : []); g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); g.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); g.setLineDash([]); }
  if (ed.snap && pickM) { var sx2 = X(ed.snap.p[0]), sy2 = Y(ed.snap.p[1]); g.strokeStyle = '#facc15'; g.lineWidth = 2.5; if (ed.snap.k === 'v') g.strokeRect(sx2 - 7, sy2 - 7, 14, 14); else { g.beginPath(); g.moveTo(sx2, sy2 - 8); g.lineTo(sx2 + 8, sy2 + 6); g.lineTo(sx2 - 8, sy2 + 6); g.closePath(); g.stroke(); } }
  if (['cloud', 'leader', 'ell', 'dim', 'mir'].indexOf(ed.mode) >= 0) ed.pts.forEach(function (q) { g.fillStyle = '#fff'; g.strokeStyle = '#ea580c'; g.lineWidth = 2; g.beginPath(); g.arc(X(q[0]), Y(q[1]), 5, 0, 7); g.fill(); g.stroke(); });
  edExtraDraw(live);
  g.restore();
  if (ed.cross && pickM) drawCross();
  var h = edHudText(live); if (h !== ed._h) { ed._h = h; $('eHud').innerHTML = h; }
}

// ---------------------------------------------------------------- cài đặt hiển thị (giống màn Settings của app tham chiếu)
function edSetSave() { try { localStorage.setItem('gpmb.edset', JSON.stringify(ED_SET)); } catch (e) { } draw(); }
function edNumFmt(v, d) { return (+v).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function edL(m) { var u = ED_SET.lu, v = u === 'cm' ? m * 100 : u === 'mm' ? m * 1000 : m, d = ED_SET.lp === 'auto' ? (u === 'm' ? 2 : u === 'cm' ? 1 : 0) : +ED_SET.lp; return edNumFmt(v, d); }
function edLs(m) { return edL(m) + ' ' + ED_SET.lu; }
function edAs(m2) { var u = ED_SET.au, v = u === 'ha' ? m2 / 10000 : m2, d = ED_SET.ap === 'auto' ? (u === 'ha' ? 4 : 2) : +ED_SET.ap; return edNumFmt(v, d) + (u === 'ha' ? ' ha' : ' m²'); }
var ED_CC = ['', '#ff3b30', '#30d158', '#ff9f0a', '#ffffff', '#5b8bd0', '#c2185b', '#f0a030', '#1040c0'];
function edSettings(tab) {
  tab = tab || 'col'; var sw = function (n, v, t) { return '<button data-st="' + n + '" data-v="' + v + '" class="' + (String(ED_SET[n]) === String(v) ? 'on' : '') + '" style="flex:1;padding:9px 4px">' + t + '</button>'; };
  var sel = function (n, opts) { return '<select data-ss="' + n + '" style="' + INP + ';margin:4px 0">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(ED_SET[n]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>'; };
  var h = '<h3>Cài đặt</h3><div class="eseg"><button data-tab="col" class="' + (tab === 'col' ? 'on' : '') + '">Màu</button><button data-tab="dsp" class="' + (tab === 'dsp' ? 'on' : '') + '">Hiển thị &amp; độ chính xác</button></div><div style="max-height:56vh;overflow:auto;margin-top:8px">';
  if (tab === 'col') {
    h += '<div class="sh">Màu nét vẽ / chú thích mới</div><div style="display:flex;gap:10px;flex-wrap:wrap;padding:8px 2px">' + ED_CC.map(function (c) { return '<button data-cc="' + c + '" style="width:44px;height:44px;border-radius:50%;padding:0;background:' + (c || 'transparent') + ';border:3px solid ' + (ED_SET.ccol === c ? '#fff' : (c ? 'transparent' : '#888')) + ';font-size:10px;color:#ccc">' + (c ? '' : 'Layer') + '</button>'; }).join('') + '</div>';
    h += '<div class="sh">Ảnh nền dưới bản vẽ</div><div style="display:flex;gap:6px">' + sw('cmap', 'none', 'Không') + sw('cmap', 'sat', 'Vệ tinh') + sw('cmap', 'osm', 'Đường phố') + '</div>';
    h += '<div class="sh">Màu nền bản vẽ</div><div style="display:flex;gap:6px">' + sw('bg', 'black', 'Đen') + sw('bg', 'white', 'Trắng') + '</div>';
    h += '<div class="sh">Màu nét bản vẽ</div><div style="display:flex;gap:6px">' + sw('mono', 'false', 'Màu gốc') + sw('mono', 'true', 'Đen / Trắng') + '</div>';
  } else {
    h += '<div class="sh">Chiều dài</div><div style="display:flex;gap:6px">' + sw('lu', 'm', 'm') + sw('lu', 'cm', 'cm') + sw('lu', 'mm', 'mm') + '</div>' + sel('lp', [['auto', 'Tự động'], ['0', '0'], ['1', '0.0'], ['2', '0.00'], ['3', '0.000'], ['4', '0.0000']]);
    h += '<div class="sh">Diện tích</div><div style="display:flex;gap:6px">' + sw('au', 'm2', 'm²') + sw('au', 'ha', 'ha') + '</div>' + sel('ap', [['auto', 'Tự động'], ['0', '0'], ['1', '0.0'], ['2', '0.00'], ['3', '0.000'], ['4', '0.0000']]);
    h += '<div class="sh">Tọa độ</div>' + sel('cp', [['0', '0'], ['1', '0.0'], ['2', '0.00'], ['3', '0.000'], ['4', '0.0000']]);
    h += '<div class="sh">Chữ trong bản vẽ</div><button id="stFont" style="margin-top:4px">Sửa lỗi font chữ tiếng Việt (TCVN3)</button><p style="font-size:12px;color:#9aa0b8;margin:4px 0">Dùng khi chữ hiện thành ký tự lạ như “NguyÔn”, “§ç ThÞ”. Có thể hoàn tác bằng ↶.</p>';
  }
  h += '</div><button id="stOk" class="pri" style="margin-top:8px">Xong</button>'; dialog(h);
  var q = function (a) { return Array.prototype.slice.call($('dBody').querySelectorAll(a)); };
  q('[data-tab]').forEach(function (b) { b.onclick = function () { edSettings(b.getAttribute('data-tab')); }; });
  q('[data-st]').forEach(function (b) { b.onclick = function () { var n = b.getAttribute('data-st'), v = b.getAttribute('data-v'); ED_SET[n] = (n === 'mono') ? v === 'true' : v; edSetSave(); edSettings(tab); }; });
  q('[data-cc]').forEach(function (b) { b.onclick = function () { ED_SET.ccol = b.getAttribute('data-cc'); edSetSave(); edSettings(tab); }; });
  q('[data-ss]').forEach(function (b) { b.onchange = function () { ED_SET[b.getAttribute('data-ss')] = b.value; edSetSave(); if (ed) { ed._h = ''; draw(); } }; });
  if ($('stFont')) $('stFont').onclick = function () { closeDlg(); edFixFont(true); };
  $('stOk').onclick = closeDlg;
}
function edFixFont(force) {
  var ch = [];
  Object.keys(dxf.layers).forEach(function (k) { dxf.layers[k].T.forEach(function (o) { var n = tcvnFix(o.t, force); if (n !== o.t) ch.push({ o: o, a: o.t, b: n }); }); });
  if (!ch.length) { toast('Không thấy chữ nào bị lỗi font TCVN3'); return; }
  edDo('Sửa font', function () { ch.forEach(function (c) { c.o.t = c.a; }); }, function () { ch.forEach(function (c) { c.o.t = c.b; }); });
  toast('Đã sửa font ' + ch.length + ' chữ');
}

// ---------------------------------------------------------------- vẽ thêm: mây, chú thích, elip, phác thảo, đánh số
function edCloud(P, size) {
  var n = P.length, A = 0, i, j, k, out = []; for (i = 0; i < n; i++) { var a = P[i], b = P[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; } var sg = A >= 0 ? 1 : -1;
  for (i = 0; i < n; i++) {
    var p0 = P[i], p1 = P[(i + 1) % n], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy); if (L < 1e-9) continue;
    var m = Math.max(1, Math.round(L / size)), ux = dx / L, uy = dy / L, vx = sg * uy, vy = -sg * ux;
    for (j = 0; j < m; j++) {
      var c0 = [p0[0] + dx * j / m, p0[1] + dy * j / m], r = L / m / 2, cx = c0[0] + ux * r, cy = c0[1] + uy * r;
      for (k = (out.length ? 1 : 0); k <= 8; k++) { var t = k * Math.PI / 8; out.push([cx - ux * r * Math.cos(t) + vx * r * Math.sin(t), cy - uy * r * Math.cos(t) + vy * r * Math.sin(t)]); }
    }
  }
  return out;
}
function edLeader(tip, tail) {
  if (!edLayerOk()) return;
  dialog('<h3>Chú thích (đường dẫn)</h3><input id="enT" placeholder="Nội dung chú thích" style="' + INP + '"><label style="font-size:13px">Chiều cao chữ (m)<input id="enH" inputmode="decimal" value="' + edLastTxt + '" style="' + INP + '"></label><button id="enOk" class="pri">Đặt</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () {
    var t = $('enT').value.trim().slice(0, 120), h = parseFloat(String($('enH').value).replace(',', '.')); if (!t) { toast('Chưa nhập chú thích'); return; } if (!(h > 0)) h = 2; edLastTxt = h; closeDlg();
    var dx = tail[0] - tip[0], dy = tail[1] - tip[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, ah = Math.min(L * 0.4, 16 / view.s), rot = function (a) { var c = Math.cos(a), s = Math.sin(a); return [tip[0] + (ux * c - uy * s) * ah, tip[1] + (ux * s + uy * c) * ah]; };
    var o = { x: tail[0], y: tail[1], t: t, h: h * edK(tail[0], tail[1]), ha: dx >= 0 ? 0 : 2, va: 2 }; if (ED_SET.ccol) o.k = ED_SET.ccol;
    edReplace([], [edNewL([tip, tail], ed.cur), edNewL([rot(0.45), tip, rot(-0.45)], ed.cur), { ly: ed.cur, t: 'T', o: o }], 'Chú thích');
  };
}
function edEllipse(a, b) {
  var cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2, P = []; if (rx < 1e-9 || ry < 1e-9) return;
  for (var i = 0; i <= 72; i++) { var t = i / 72 * 2 * Math.PI; P.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); } edAddPoly(P, true);
}
function edRdp(P, tol) {
  if (P.length < 3) return P; var a = P[0], b = P[P.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), dm = 0, ix = 0, i;
  for (i = 1; i < P.length - 1; i++) { var d = L ? Math.abs((P[i][0] - a[0]) * dy - (P[i][1] - a[1]) * dx) / L : Math.hypot(P[i][0] - a[0], P[i][1] - a[1]); if (d > dm) { dm = d; ix = i; } }
  if (dm > tol) { var l = edRdp(P.slice(0, ix + 1), tol), r = edRdp(P.slice(ix), tol); return l.slice(0, -1).concat(r); } return [a, b];
}
function edSketchEnd(P) { if (P.length < 2) return; var s = edRdp(P, 1.6 / view.s); if (s.length >= 2) edAddPoly(s, false); }
function edSeq(pt) {
  if (!edLayerOk()) return; var n = ed.seqN || 1, t = String(n); while (t.length < 2) t = '0' + t;
  var o = { x: pt[0], y: pt[1], t: t, h: edLastTxt * edK(pt[0], pt[1]), ha: 1, va: 2 }; if (ED_SET.ccol) o.k = ED_SET.ccol; ed.seqN = n + 1; edReplace([], [{ ly: ed.cur, t: 'T', o: o }], 'Đánh số');
}
function edSeqDlg() {
  dialog('<h3>Đánh số thứ tự</h3><label style="font-size:13px">Số tiếp theo<input id="enV" inputmode="numeric" value="' + (ed.seqN || 1) + '" style="' + INP + '"></label><button id="enOk" class="pri">Đặt</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg; $('enOk').onclick = function () { var v = parseInt($('enV').value, 10); if (!(v >= 0)) { toast('Nhập số nguyên'); return; } ed.seqN = v; closeDlg(); edUI(); draw(); };
}

// ---------------------------------------------------------------- đo trên bản vẽ (khoảng cách, liên tục, diện tích, góc, bán kính, tọa độ, chia đều)
function edDm(a, b) { var cm = cmNow(); if (cm) { var q = vnPts([unmerc(a[0], a[1]), unmerc(b[0], b[1])], cm); return Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); } return Math.hypot(b[0] - a[0], b[1] - a[1]) / edK(a[0], a[1]); }
function edPathM(P) { var t = 0; for (var i = 0; i + 1 < P.length; i++) t += edDm(P[i], P[i + 1]); return t; }
function edAreaM(P) { var ll = P.map(function (p) { return unmerc(p[0], p[1]); }), cm = cmNow(); return cm ? areaVN(ll, cm) : areaOf(ll); }
function edAng(a, b, c) { var v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]], d = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]); if (!d) return 0; return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / d))) / D2R; }
function edCirc(a, b, c) {
  var bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1], d = 2 * (bx * cy - by * cx); if (Math.abs(d) < 1e-9) return null;
  var ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d; return { c: [a[0] + ux, a[1] + uy], r: Math.hypot(ux, uy) };
}
function edDeltaNE(a, b) { var cm = cmNow(); if (cm) { var q = vnPts([unmerc(a[0], a[1]), unmerc(b[0], b[1])], cm); return [q[1][1] - q[0][1], q[1][0] - q[0][0]]; } var k = edK(a[0], a[1]); return [(b[1] - a[1]) / k, (b[0] - a[0]) / k]; }
function edCoordTxt(p) {
  var ll = unmerc(p[0], p[1]), cm = cmNow(), d = +ED_SET.cp;
  if (cm) { var r = VN.fromWgs(ll[1], ll[0], cm); return { t: 'X (Bắc) <b>' + edNumFmt(r.x, d) + '</b> · Y (Đông) <b>' + edNumFmt(r.y, d) + '</b>', w: 'X=' + r.x.toFixed(d) + '; Y=' + r.y.toFixed(d) }; }
  return { t: 'Kinh độ <b>' + ll[0].toFixed(7) + '</b> · Vĩ độ <b>' + ll[1].toFixed(7) + '</b>', w: ll[0].toFixed(7) + '; ' + ll[1].toFixed(7) };
}
function edMeasCalc(m, live) {
  var P = ed.pts.slice(), lim = m === 'mdist' ? 2 : (m === 'mang' || m === 'mrad') ? 3 : (m === 'mcoord' ? 1 : 1e9), r = { t: '', w: null, at: null };
  if (live && P.length < lim) P.push(live);
  if (m === 'mdist') {
    if (P.length < 2) { r.t = P.length ? 'Chọn điểm cuối' : 'Chọn điểm đầu'; return r; }
    var d = edDm(P[0], P[1]), de = edDeltaNE(P[0], P[1]), az = (Math.atan2(de[0], de[1]) / D2R + 360) % 360;
    r.t = 'Dài <b>' + edLs(d) + '</b> · ΔBắc ' + edLs(de[1]) + ' · ΔĐông ' + edLs(de[0]) + ' · phương vị ' + edNumFmt(az, 2) + '°'; r.w = edLs(d); r.at = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2];
  } else if (m === 'mcont') {
    if (P.length < 2) { r.t = P.length ? 'Chọn điểm tiếp theo' : 'Chọn điểm đầu'; return r; }
    var L = edPathM(P), sg = edDm(P[P.length - 2], P[P.length - 1]); r.t = P.length + ' điểm · đoạn cuối ' + edLs(sg) + ' · tổng <b>' + edLs(L) + '</b>'; r.w = edLs(L); r.at = P[P.length - 1];
  } else if (m === 'marea') {
    if (P.length < 3) { r.t = 'Chọn các đỉnh vùng cần đo (từ 3 điểm)'; return r; }
    var A = edAreaM(P), pr = edPathM(P.concat([P[0]])); r.t = P.length + ' đỉnh · diện tích <b>' + edAs(A) + '</b> · chu vi ' + edLs(pr); r.w = edAs(A); var cx = 0, cy = 0; P.forEach(function (q) { cx += q[0]; cy += q[1]; }); r.at = [cx / P.length, cy / P.length];
  } else if (m === 'mang') {
    if (P.length < 3) { r.t = ['Chọn điểm thứ nhất', 'Chọn đỉnh góc (điểm giữa)', 'Chọn điểm thứ ba'][P.length]; return r; }
    var an = edAng(P[0], P[1], P[2]); r.t = 'Góc <b>' + edNumFmt(an, 2) + '°</b>'; r.w = edNumFmt(an, 2) + '°'; r.at = P[1];
  } else if (m === 'mrad') {
    if (P.length < 3) { r.t = 'Chọn 3 điểm trên cung / đường tròn (' + P.length + '/3)'; return r; }
    var c = edCirc(P[0], P[1], P[2]); if (!c) { r.t = 'Ba điểm thẳng hàng, không có đường tròn'; return r; }
    var R = edDm(c.c, P[0]); r.t = 'Bán kính <b>' + edLs(R) + '</b> · đường kính ' + edLs(2 * R); r.w = 'R=' + edLs(R); r.at = c.c; r.circ = c;
  } else if (m === 'mcoord') {
    if (!P.length) { r.t = 'Chọn điểm cần lấy tọa độ'; return r; } var ct = edCoordTxt(P[0]); r.t = ct.t; r.w = ct.w; r.at = P[0];
  }
  return r;
}
function edMeasHud(m, live) {
  if (m === 'marc') return ed.mmsg || 'Chạm vào một nét để đo chiều dài (hình kín: thêm diện tích)';
  if (m === 'mdiv') return ed.div ? 'Chia ' + ed.div.n + ' đoạn · mỗi đoạn <b>' + edLs(ed.div.step) + '</b>' : 'Chạm vào một đường để chia đều';
  return edMeasCalc(m, live).t;
}
function edMeasObj(hit) {
  var P = edPairs(hit.o.p); ed.sel = [hit]; var L = edPathM(P), t = 'Dài <b>' + edLs(L) + '</b>', w = edLs(L);
  if (edClosed(hit.o.p)) { var A = edAreaM(P.slice(0, -1)); t += ' · diện tích <b>' + edAs(A) + '</b>'; w = edAs(A); }
  ed.mmsg = t; ed.mtxt = w; ed.mat = P[Math.floor(P.length / 2)]; edUI(); draw();
}
function edDivide(hit) {
  dialog('<h3>Chia đều</h3><label style="font-size:13px">Chia thành bao nhiêu đoạn?<input id="enV" inputmode="numeric" value="5" style="' + INP + '"></label><button id="enOk" class="pri">Chia</button><button id="enNo">Hủy</button>'); $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () {
    var n = parseInt($('enV').value, 10); if (!(n >= 2 && n <= 500)) { toast('Nhập số đoạn từ 2 đến 500'); return; } closeDlg();
    var P = edPairs(hit.o.p), cum = [0], i; for (i = 0; i + 1 < P.length; i++) cum.push(cum[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])); var T = cum[cum.length - 1], pts = [];
    for (var k = 0; k <= n; k++) { var s = T * k / n, j = 0; while (j + 2 < cum.length && cum[j + 1] < s) j++; var f = (cum[j + 1] - cum[j]) ? (s - cum[j]) / (cum[j + 1] - cum[j]) : 0; pts.push([P[j][0] + f * (P[j + 1][0] - P[j][0]), P[j][1] + f * (P[j + 1][1] - P[j][1])]); }
    ed.sel = [hit]; ed.div = { pts: pts, n: n, step: edPathM(P) / n }; edUI(); draw();
  };
}
function edMeasWrite() {
  if (!edLayerOk()) return; var m = ed.mode;
  if (m === 'mdiv' && ed.div) {
    var s = 10 / view.s, adds = []; ed.div.pts.forEach(function (p) { adds.push(edNewL([[p[0] - s, p[1]], [p[0] + s, p[1]]], ed.cur)); adds.push(edNewL([[p[0], p[1] - s], [p[0], p[1] + s]], ed.cur)); }); edReplace([], adds, 'Điểm chia'); ed.div = null; edUI(); draw(); toast('Đã ghi ' + (adds.length / 2) + ' điểm chia'); return;
  }
  var w = null, at = null; if (m === 'marc') { w = ed.mtxt; at = ed.mat; } else { var r = edMeasCalc(m, null); w = r.w; at = r.at; }
  if (!w || !at) { toast('Chưa có kết quả để ghi'); return; }
  var o = { x: at[0], y: at[1], t: String(w).replace(/<[^>]+>/g, ''), h: edLastTxt * edK(at[0], at[1]), ha: 1, va: 2 }; if (ED_SET.ccol) o.k = ED_SET.ccol; edReplace([], [{ ly: ed.cur, t: 'T', o: o }], 'Ghi số đo'); toast('Đã ghi vào bản vẽ');
}
function edLbl(x, y, t, col) { g.font = 'bold 12px -apple-system,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineWidth = 3; g.strokeStyle = '#000d'; g.fillStyle = col || '#fde68a'; g.strokeText(t, x, y); g.fillText(t, x, y); }
function edExtraDraw(live) {
  var m = ed.mode, P, i;
  if (m === 'mir' && ed.pts.length) { var ma = ed.pts[0], mb = ed.pts[1] || live; if (mb) edMirPreview(ma, mb); }
  if (m === 'dim' && ed.pts.length) { var Q = ed.pts.slice(); if (live && Q.length < 3) Q.push(live); if (Q.length >= 2) { g.strokeStyle = '#fb923c'; g.lineWidth = 2; g.setLineDash([6, 4]); if (Q.length === 2) { g.beginPath(); g.moveTo(X(Q[0][0]), Y(Q[0][1])); g.lineTo(X(Q[1][0]), Y(Q[1][1])); g.stroke(); } else { var gm = edDimGeom(Q[0], Q[1], Q[2]); gm.lines.forEach(function (l) { g.beginPath(); g.moveTo(X(l[0][0]), Y(l[0][1])); g.lineTo(X(l[1][0]), Y(l[1][1])); g.stroke(); }); edLbl(X(gm.text.x), Y(gm.text.y), gm.text.t); } g.setLineDash([]); } }
  if (m === 'fil' && ed.fil) { var fr = ed.fil.h.o.p, fi = ed.fil.i; g.strokeStyle = '#38bdf8'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(X(fr[fi]), Y(fr[fi + 1])); g.lineTo(X(fr[fi + 2]), Y(fr[fi + 3])); g.stroke(); }
  if (edDrag && edDrag.k === 'rot' && ed.base) { var rbx = X(ed.base[0]), rby = Y(ed.base[1]); g.strokeStyle = '#38bdf8'; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(rbx, rby); g.lineTo(edDrag.px, edDrag.py); g.stroke(); g.setLineDash([]); edLbl(rbx, rby - 16, edNumFmt(edDrag.ang, 1) + '°'); }
  if (edDrag && edDrag.k === 'sk' && edDrag.pts.length > 1) { g.strokeStyle = '#fb923c'; g.lineWidth = 2.5; g.beginPath(); edDrag.pts.forEach(function (q, k) { var x = X(q[0]), y = Y(q[1]); if (k) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); }
  if (m === 'ell' && (ed.pts[1] || live) && ed.pts.length) { var a = ed.pts[0], lv = ed.pts[1] || live, cx = X((a[0] + lv[0]) / 2), cy = Y((a[1] + lv[1]) / 2); g.strokeStyle = '#fb923c'; g.lineWidth = 2.5; g.setLineDash([7, 5]); g.beginPath(); g.ellipse(cx, cy, Math.abs(X(lv[0]) - X(a[0])) / 2, Math.abs(Y(lv[1]) - Y(a[1])) / 2, 0, 0, 7); g.stroke(); g.setLineDash([]); }
  if (m === 'cloud' && ed.pts.length >= 2) { var CP = ed.pts.slice(); if (live) CP.push(live); if (CP.length >= 3) { var cl = edCloud(CP, 22 / view.s); g.strokeStyle = '#fb923c'; g.lineWidth = 2; g.beginPath(); cl.forEach(function (q, k) { var x = X(q[0]), y = Y(q[1]); if (k) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.stroke(); } }
  if (['mdist', 'mcont', 'marea', 'mang', 'mrad', 'mcoord'].indexOf(m) >= 0) {
    var lim = m === 'mdist' ? 2 : (m === 'mang' || m === 'mrad') ? 3 : (m === 'mcoord' ? 1 : 1e9); P = ed.pts.slice(); if (live && P.length < lim) P.push(live);
    if (m === 'marea' && P.length >= 3) { g.fillStyle = '#fb923c33'; g.beginPath(); P.forEach(function (q, k) { var x = X(q[0]), y = Y(q[1]); if (k) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.fill(); }
    if (m === 'mdist' || m === 'mcont' || m === 'marea') for (i = 0; i + 1 < P.length || (m === 'marea' && P.length >= 3 && i < P.length); i++) { var b = P[(i + 1) % P.length], a = P[i]; if (m !== 'marea' && i + 1 >= P.length) break; edLbl((X(a[0]) + X(b[0])) / 2, (Y(a[1]) + Y(b[1])) / 2 - 6, edLs(edDm(a, b))); }
    if (m === 'mang' && P.length >= 3) { var an = edAng(P[0], P[1], P[2]); edLbl(X(P[1][0]) + 6, Y(P[1][1]) - 12, edNumFmt(an, 2) + '°'); g.strokeStyle = '#fb923c'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(P[0][0]), Y(P[0][1])); g.lineTo(X(P[1][0]), Y(P[1][1])); g.lineTo(X(P[2][0]), Y(P[2][1])); g.stroke(); }
    if (m === 'mrad' && P.length >= 3) { var c = edCirc(P[0], P[1], P[2]); if (c) { g.strokeStyle = '#fb923c'; g.lineWidth = 2; g.beginPath(); g.arc(X(c.c[0]), Y(c.c[1]), c.r * view.s, 0, 7); g.stroke(); edLbl(X(c.c[0]), Y(c.c[1]) - 8, 'R = ' + edLs(edDm(c.c, P[0]))); } }
    P.forEach(function (q) { g.fillStyle = '#fff'; g.strokeStyle = '#ea580c'; g.lineWidth = 2; g.beginPath(); g.arc(X(q[0]), Y(q[1]), 5, 0, 7); g.fill(); g.stroke(); });
    if (m === 'mcoord' && P.length) { var cp = P[0], x = X(cp[0]), y = Y(cp[1]); g.strokeStyle = '#ef4444'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 12, y); g.lineTo(x + 12, y); g.moveTo(x, y - 12); g.lineTo(x, y + 12); g.stroke(); }
  }
  if (ed.div) ed.div.pts.forEach(function (q) { var x = X(q[0]), y = Y(q[1]); g.fillStyle = '#ef4444'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill(); g.stroke(); });
}

// ---------------------------------------------------------------- tìm / trích chữ
function edTextDlg(q) {
  var all = []; Object.keys(dxf.layers).forEach(function (k) { dxf.layers[k].T.forEach(function (o) { all.push({ ly: k, o: o }); }); });
  var nq = norm(q || ''), hit = nq ? all.filter(function (r) { return norm(r.o.t).indexOf(nq) >= 0; }) : all;
  dialog('<h3>Trích / tìm chữ</h3><div style="display:flex;gap:6px"><input id="etQ" value="' + esc(q || '') + '" placeholder="Tìm chữ trong bản vẽ…" style="' + INP + ';flex:1"><button id="etGo" class="pri" style="flex:0 0 70px">Tìm</button></div><p style="font-size:12.5px;color:#9aa0b8;margin:6px 0">' + hit.length + ' / ' + all.length + ' chữ' + (hit.length > 150 ? ' (hiện 150 đầu)' : '') + '</p><div style="max-height:42vh;overflow:auto">' +
    hit.slice(0, 150).map(function (r, i) { return '<button data-ti="' + i + '" style="display:block;text-align:left;width:100%;margin:3px 0;padding:8px">' + esc(String(r.o.t).slice(0, 60)) + ' <small style="opacity:.6">' + esc(r.ly) + '</small></button>'; }).join('') +
    '</div><div style="display:flex;gap:6px;margin-top:8px"><button id="etCsv" style="flex:1">Xuất CSV</button><button id="etX" class="pri" style="flex:1">Đóng</button></div>');
  $('etX').onclick = closeDlg; $('etGo').onclick = function () { edTextDlg($('etQ').value); }; $('etQ').onkeydown = function (e) { if (e.key === 'Enter') edTextDlg($('etQ').value); };
  Array.prototype.forEach.call($('dBody').querySelectorAll('[data-ti]'), function (b) { b.onclick = function () { var r = hit[+b.getAttribute('data-ti')]; closeDlg(); view.cx = r.o.x; view.cy = r.o.y; view.s = Math.min(Math.max(view.s, 14 / Math.max(r.o.h, 1e-6)), 1e5); ed.sel = [{ ly: r.ly, t: 'T', o: r.o }]; edUI(); draw(); }; });
  $('etCsv').onclick = function () {
    var L = ['sep=;', 'Layer;Chữ;X;Y']; hit.forEach(function (r) { var c = edInv(r.o.x, r.o.y); L.push([r.ly, '"' + String(r.o.t).replace(/"/g, '""') + '"', c[0], c[1]].join(';')); });
    saveBlob(new Blob(['﻿' + L.join('\r\n')], { type: 'text/csv' }), String(dxf.name || 'BanVe').replace(/\.[a-z]+$/i, '') + '_chu.csv'); toast('Đã xuất ' + hit.length + ' chữ');
  };
}
function edPng() { var cv = $('map'); try { cv.toBlob(function (b) { if (b) saveBlob(b, String(dxf.name || 'BanVe').replace(/\.[a-z]+$/i, '') + '.png'); }, 'image/png'); } catch (e) { toast('Không xuất được ảnh'); } }

// ---------------------------------------------------------------- thanh công cụ dạng tab (Vẽ / Sửa / Đo / Ảnh / Layer / Công cụ / Cài đặt)
var ED_IC = {
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>', cursor: '<path d="M5 3l12 8-5 2-2 5z"/>', ruler: '<rect x="3" y="9" width="18" height="6" rx="1"/><path d="M7 9v3M11 9v2M15 9v3M19 9v2"/>',
  cam: '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M9 7l1.5-2h3L15 7"/>', layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  box: '<rect x="4" y="8" width="16" height="12" rx="1"/><path d="M3 4h18v4H3zM10 13h4"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  dim2: '<path d="M4 8v8M20 8v8M4 12h16M4 12l3-2M4 12l3 2M20 12l-3-2M20 12l-3 2"/>', hatch: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 14L14 5M4 19L20 5M10 19L20 10M16 19l4-4"/>', mir: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7L4 17h5zM15 7l5 10h-5z"/>', ext: '<path d="M3 12h10"/><path d="M13 12h4" stroke-dasharray="2 2"/><path d="M20 4v16"/>', fil: '<path d="M4 4v10a6 6 0 006 6h10"/>', arr: '<rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6" stroke-dasharray="2 2"/><rect x="3" y="15" width="6" height="6" stroke-dasharray="2 2"/><rect x="15" y="15" width="6" height="6" stroke-dasharray="2 2"/>',
  line: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.5"/><circle cx="19" cy="5" r="1.5"/>', poly: '<path d="M4 17l5-8 5 6 6-9"/>', cloud: '<path d="M7 18a4 4 0 010-8 5 5 0 019-1 4 4 0 011 9z"/>',
  leader: '<path d="M4 20l8-8h6"/><path d="M4 20l1-4M4 20l4-1"/><rect x="15" y="9" width="6" height="6" rx="1"/>', rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>', circ: '<circle cx="12" cy="12" r="8"/>',
  ell: '<ellipse cx="12" cy="12" rx="9" ry="5.5"/>', sketch: '<path d="M3 17c3-8 5 2 8-4s4 5 9-5"/>', text: '<path d="M5 6h14M12 6v13M9 19h6"/>', seq: '<path d="M5 6h8M9 6v9"/><path d="M15 12h5M15 17h5"/>',
  boxsel: '<rect x="4" y="5" width="16" height="14" stroke-dasharray="3 2"/>', del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>', rot: '<path d="M20 12a8 8 0 11-3-6.2"/><path d="M20 4v4h-4"/>', scale: '<path d="M5 19V9h10v10zM15 9l5-5M16 4h4v4"/>',
  off: '<path d="M4 8h16M4 16h16"/><path d="M12 8v8" stroke-dasharray="2 2"/>', trim: '<circle cx="6" cy="7" r="2.5"/><circle cx="6" cy="17" r="2.5"/><path d="M8 8.5L20 18M8 15.5L20 6"/>', join: '<path d="M3 12h7M14 12h7"/><path d="M9 9l-3 3 3 3M15 9l3 3-3 3"/>',
  vtx: '<path d="M5 18l5-10 5 6 4-8"/><rect x="3.5" y="16.5" width="3" height="3"/><rect x="8.5" y="6.5" width="3" height="3"/><rect x="17.5" y="4.5" width="3" height="3"/>',
  dist: '<path d="M4 12h16M4 8v8M20 8v8"/>', cont: '<path d="M4 18l5-9 5 5 6-9"/><circle cx="4" cy="18" r="1.3"/><circle cx="9" cy="9" r="1.3"/><circle cx="14" cy="14" r="1.3"/><circle cx="20" cy="5" r="1.3"/>',
  area: '<path d="M5 18V8l8-3 6 6v7z"/><path d="M8 17l8-8"/>', ang: '<path d="M4 19h16M4 19L16 7"/><path d="M11 19a7 7 0 00-2.5-5.2"/>', arc: '<path d="M5 19a14 14 0 0114-14"/><path d="M16 5h3v3"/>', rad: '<circle cx="12" cy="12" r="8"/><path d="M12 12l5-5"/>',
  coord: '<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="3"/>', div: '<path d="M3 12h18M6 8v8M12 8v8M18 8v8"/>', pin: '<path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  hide: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5M4 4l16 16"/>', keep: '<path d="M12 3l9 5-9 5-9-5z" fill="currentColor" fill-opacity=".35"/><path d="M3 13l9 5 9-5"/>', showall: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5M3 17l9 5 9-5"/>',
  hideall: '<path d="M12 3l9 5-9 5-9-5z" stroke-dasharray="3 2"/><path d="M3 13l9 5 9-5" stroke-dasharray="3 2"/>', reset: '<path d="M5 12a7 7 0 107-7H8"/><path d="M8 2v6H2"/>', send: '<path d="M21 4L3 11l7 3 3 7z"/><path d="M10 14l11-10"/>',
  img: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>', extract: '<path d="M4 6h10M9 6v10"/><path d="M14 12l7 4-3 1-1 3z"/>', find: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L21 21"/>'
};
function edSvg(n, sz) { return '<svg viewBox="0 0 24 24" width="' + (sz || 26) + '" height="' + (sz || 26) + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ED_IC[n] || '') + '</svg>'; }
var ED_TABS = [
  { id: 'draw', t: 'Vẽ', ic: 'pen', tools: [['line', 'Đoạn thẳng', 'line'], ['pl', 'Polyline', 'poly'], ['cloud', 'Mây', 'cloud'], ['leader', 'Chú thích', 'leader'], ['rect', 'Chữ nhật', 'rect'], ['circ', 'Tròn', 'circ'], ['ell', 'Elip', 'ell'], ['sketch', 'Phác thảo', 'sketch'], ['text', 'Chữ', 'text'], ['seq', 'Đánh số', 'seq'], ['dim', 'Kích thước', 'dim2'], ['hatch', 'Tô vân', 'hatch']] },
  { id: 'edit', t: 'Sửa', ic: 'cursor', tools: [['sel', 'Chọn', 'cursor'], ['box', 'Khung', 'boxsel'], ['del', 'Xóa', 'del'], ['move', 'Di chuyển', 'move'], ['copy', 'Sao chép', 'copy'], ['rot', 'Xoay', 'rot'], ['scale', 'Tỉ lệ', 'scale'], ['off', 'Offset', 'off'], ['trim', 'Cắt', 'trim'], ['ext', 'Kéo dài', 'ext'], ['fil', 'Bo góc', 'fil'], ['mir', 'Đối xứng', 'mir'], ['arr', 'Nhân dãy', 'arr'], ['join', 'Nối', 'join'], ['vtx', 'Sửa đỉnh', 'vtx'], ['lay', 'Đổi layer', 'layers']] },
  { id: 'meas', t: 'Đo', ic: 'ruler', tools: [['mdist', 'Khoảng cách', 'dist'], ['mcont', 'Liên tục', 'cont'], ['marea', 'Diện tích', 'area'], ['mang', 'Góc', 'ang'], ['marc', 'Dài nét', 'arc'], ['mrad', 'Bán kính', 'rad'], ['mcoord', 'Tọa độ', 'coord'], ['mdiv', 'Chia đều', 'div']] },
  { id: 'photo', t: 'Ảnh', ic: 'cam', tools: [['pin', 'Ghim ảnh / vướng mắc', 'pin']] },
  { id: 'layer', t: 'Layer', ic: 'layers', tools: [['layers', 'Layers', 'layers'], ['hidesel', 'Ẩn đã chọn', 'hide'], ['keepsel', 'Giữ đã chọn', 'keep'], ['showall', 'Hiện tất cả', 'showall'], ['hideall', 'Ẩn tất cả', 'hideall'], ['lyreset', 'Đặt lại', 'reset']] },
  { id: 'tool', t: 'Công cụ', ic: 'box', tools: [['export', 'Xuất DXF', 'send'], ['png', 'Xuất ảnh', 'img'], ['extract', 'Trích chữ', 'extract']] },
  { id: 'set', t: 'Cài đặt', ic: 'gear', tools: [] }
];
function edRenderTabs() {
  $('eTabs').innerHTML = ED_TABS.map(function (t) { return '<button data-et="' + t.id + '">' + edSvg(t.ic, 24) + '<span>' + t.t + '</span></button>'; }).join('');
  Array.prototype.forEach.call($('eTabs').querySelectorAll('[data-et]'), function (b) { b.onclick = function () { edTab(b.getAttribute('data-et')); }; });
}
function edRenderTools() {
  var t = ED_TABS.filter(function (x) { return x.id === ed.tab; })[0], box = $('eTools');
  if (!t || !t.tools.length || ed.collapsed) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = 'flex'; box.innerHTML = t.tools.map(function (a) { return '<button class="etool" data-e="' + a[0] + '">' + edSvg(a[2], 26) + '<span>' + a[1] + '</span></button>'; }).join('');
  Array.prototype.forEach.call(box.querySelectorAll('[data-e]'), function (b) { b.onclick = function () { edMode(b.getAttribute('data-e')); }; });
}
function edTab(id) {
  if (id === 'set') { edSettings('col'); return; }
  if (ed.tab === id) ed.collapsed = !ed.collapsed; else { ed.tab = id; ed.collapsed = false; var t = ED_TABS.filter(function (x) { return x.id === id; })[0]; if (t.tools.map(function (a) { return a[0]; }).indexOf(ed.mode) < 0) { ed.mode = 'sel'; ed.pts = []; ed.base = null; ed.box = null; ed.off = null; ed.div = null; ed.vsel = -1; } }
  edRenderTools(); edUI(); draw();
}
function edAction(m) {
  var vis = function (fn) { Object.keys(dxf.layers).forEach(function (k) { dxf.layers[k].on = fn(k); }); edChanged(); };
  if (m === 'pin') { pinDialog(null); return; }
  if (m === 'layers') { edLayerDlg(false); return; }
  if (m === 'hidesel' || m === 'keepsel') {
    if (!ed.sel.length) { toast('Hãy chọn đối tượng trước (tab Sửa)'); return; } var ks = {}; ed.sel.forEach(function (r) { ks[r.ly] = 1; });
    if (m === 'hidesel') { vis(function (k) { return ks[k] ? false : dxf.layers[k].on; }); ed.sel = []; toast('Đã ẩn ' + Object.keys(ks).length + ' layer của đối tượng chọn'); } else { vis(function (k) { return !!ks[k]; }); toast('Chỉ giữ ' + Object.keys(ks).length + ' layer của đối tượng chọn'); }
    edUI(); return;
  }
  if (m === 'showall') { vis(function () { return true; }); toast('Đã hiện tất cả layer'); return; }
  if (m === 'hideall') { vis(function () { return false; }); ed.sel = []; toast('Đã ẩn tất cả layer'); edUI(); return; }
  if (m === 'lyreset') { vis(function (k) { return ed.on0[k] !== false; }); toast('Đã đặt lại hiển thị layer như lúc mở'); return; }
  if (m === 'export') { edSaveDlg(); return; } if (m === 'png') { edPng(); return; } if (m === 'extract') { edTextDlg(''); return; }
}

// ---------------------------------------------------------------- v64: lệnh CAD bổ sung (kích thước, tô vân, đối xứng, kéo dài, bo góc, nhân dãy)
function edNeed(m) { return m === 'dim' ? 3 : (m === 'line' || m === 'rect' || m === 'circ' || m === 'ell' || m === 'mir') ? 2 : 0; }
function edUnit(a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L, L]; }
function edDimGeom(a, b, c) {
  var u = edUnit(a, b), n = [-u[1], u[0]], off = (c[0] - a[0]) * n[0] + (c[1] - a[1]) * n[1], sg = off >= 0 ? 1 : -1, k = edK(a[0], a[1]), h = edLastTxt * k;
  var A = [a[0] + n[0] * off, a[1] + n[1] * off], B = [b[0] + n[0] * off, b[1] + n[1] * off], e = 0.5 * h * sg, ar = 1.0 * h, ca = Math.cos(0.35), sa = Math.sin(0.35), L = [];
  L.push([[a[0] + n[0] * 0.2 * h * sg, a[1] + n[1] * 0.2 * h * sg], [A[0] + n[0] * e, A[1] + n[1] * e]]);
  L.push([[b[0] + n[0] * 0.2 * h * sg, b[1] + n[1] * 0.2 * h * sg], [B[0] + n[0] * e, B[1] + n[1] * e]]);
  L.push([A, B]);
  [[A, 1], [B, -1]].forEach(function (q) { var d = [u[0] * q[1], u[1] * q[1]]; [sa, -sa].forEach(function (s) { L.push([q[0], [q[0][0] + (d[0] * ca - d[1] * s) * ar, q[0][1] + (d[0] * s + d[1] * ca) * ar]]); }); });
  var ang = Math.atan2(u[1], u[0]) / D2R; if (ang > 90) ang -= 180; if (ang <= -90) ang += 180;
  var tx = (A[0] + B[0]) / 2 + n[0] * 0.6 * h * sg, ty = (A[1] + B[1]) / 2 + n[1] * 0.6 * h * sg;
  var o = { x: tx, y: ty, t: edLs(edDm(a, b)), h: h, ha: 1, va: 2 }; if (Math.abs(ang) > 0.05) o.r = Math.round(ang * 10) / 10; if (ED_SET.ccol) o.k = ED_SET.ccol;
  return { lines: L, text: o };
}
function edDimCommit(a, b, c) {
  if (!edLayerOk()) return; var gm = edDimGeom(a, b, c), adds = gm.lines.map(function (l) { return edNewL(l, ed.cur); }); adds.push({ ly: ed.cur, t: 'T', o: gm.text }); edReplace([], adds, 'Kích thước');
}
function edMirPt(p, a, d) { var vx = p[0] - a[0], vy = p[1] - a[1], t = vx * d[0] + vy * d[1]; return [2 * (a[0] + t * d[0]) - p[0], 2 * (a[1] + t * d[1]) - p[1]]; }
function edMirCommit(a, b) {
  var refs = ed.sel.slice(); if (!refs.length) { toast('Chưa chọn đối tượng'); return; } var d = edUnit(a, b); if (d[2] < 1e-9) { toast('Hai điểm trục trùng nhau'); return; }
  var axA = Math.atan2(d[1], d[0]) / D2R;
  if (ed.mirKeep === false) { edGeomOp('Đối xứng', refs, function (r) { if (r.t === 'T') { var q = edMirPt([r.o.x, r.o.y], a, d); r.o.x = q[0]; r.o.y = q[1]; if (r.o.r) r.o.r = Math.round((2 * axA - r.o.r) * 10) / 10; } else for (var i = 0; i < r.o.p.length; i += 2) { var q2 = edMirPt([r.o.p[i], r.o.p[i + 1]], a, d); r.o.p[i] = q2[0]; r.o.p[i + 1] = q2[1]; } }); return; }
  edReplace([], refs.map(function (r) {
    if (r.t === 'T') { var o = {}; for (var kk in r.o) o[kk] = r.o[kk]; var q = edMirPt([o.x, o.y], a, d); o.x = q[0]; o.y = q[1]; if (o.r) o.r = Math.round((2 * axA - o.r) * 10) / 10; return { ly: r.ly, t: 'T', o: o }; }
    var n = { b: [0, 0, 0, 0], p: r.o.p.slice() }; if (r.o.k) n.k = r.o.k; if (r.o.d) n.d = 1; for (var i = 0; i < n.p.length; i += 2) { var q2 = edMirPt([n.p[i], n.p[i + 1]], a, d); n.p[i] = q2[0]; n.p[i + 1] = q2[1]; } edBB(n); return { ly: r.ly, t: 'L', o: n };
  }), 'Đối xứng');
}
// tô vân: các đường song song cắt theo đường kín (quy tắc chẵn-lẻ)
function edHatchLines(P, deg, sp) {
  var th = deg * D2R, u = [Math.cos(th), Math.sin(th)], n = [-u[1], u[0]], nm = 1e18, nx = -1e18, i, out = [];
  P.forEach(function (q) { var v = q[0] * n[0] + q[1] * n[1]; nm = Math.min(nm, v); nx = Math.max(nx, v); });
  var c0 = Math.ceil(nm / sp) * sp, cnt = Math.floor((nx - c0) / sp) + 1; if (cnt > 1500) return null;
  for (var c = c0 + sp * 0.001; c <= nx; c += sp) {
    var ts = []; for (i = 0; i + 1 < P.length; i++) { var a = P[i], b = P[i + 1], da = a[0] * n[0] + a[1] * n[1] - c, db = b[0] * n[0] + b[1] * n[1] - c; if ((da < 0) !== (db < 0)) { var f = da / (da - db), x = a[0] + f * (b[0] - a[0]), y = a[1] + f * (b[1] - a[1]); ts.push(x * u[0] + y * u[1]); } }
    ts.sort(function (p, q) { return p - q; });
    for (i = 0; i + 1 < ts.length; i += 2) out.push([[c * n[0] + ts[i] * u[0], c * n[1] + ts[i] * u[1]], [c * n[0] + ts[i + 1] * u[0], c * n[1] + ts[i + 1] * u[1]]]);
  }
  return out;
}
function edHatchDlg(hit) {
  var P = edPairs(hit.o.p), k = edK(P[0][0], P[0][1]), nice = function (v) { var e = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), m = v / e; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e; }, dsp = nice(Math.max(0.05, 14 / view.s / k));
  dialog('<h3>Tô vân (hatch)</h3><label style="font-size:13px">Khoảng cách giữa các nét (m)<input id="hS" inputmode="decimal" value="' + dsp + '" style="' + INP + '"></label><label style="font-size:13px">Góc nghiêng (độ)<input id="hA" inputmode="decimal" value="45" style="' + INP + '"></label><label style="font-size:14px;display:block;margin:8px 0"><input type="checkbox" id="hX"> Kẻ chéo hai chiều</label><button id="enOk" class="pri">Tô vân</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () {
    var sp = parseFloat(String($('hS').value).replace(',', '.')), an = parseFloat(String($('hA').value).replace(',', '.')); if (!(sp > 0) || !isFinite(an)) { toast('Giá trị không hợp lệ'); return; }
    var cross = $('hX').checked; closeDlg(); if (!edLayerOk()) return;
    var L = edHatchLines(P, an, sp * k); if (cross && L) { var L2 = edHatchLines(P, an + 90, sp * k); L = L2 ? L.concat(L2) : null; }
    if (!L) { toast('Quá nhiều nét — tăng khoảng cách'); return; } if (!L.length) { toast('Không tạo được nét tô vân'); return; }
    var adds = L.map(function (l) { return edNewL(l, ed.cur); }); edReplace([], adds, 'Tô vân'); toast('Đã tô vân ' + adds.length + ' nét (layer ' + ed.cur + ')');
  };
}
// kéo dài: đầu nét gần chỗ chạm → giao điểm gần nhất với nét khác
function edExtendEnd(hit, px, py) {
  var p = hit.o.p, n = p.length; if (n < 4 || edClosed(p)) { toast('Chỉ kéo dài được nét hở'); return; }
  var d0 = Math.hypot(X(p[0]) - px, Y(p[1]) - py), d1 = Math.hypot(X(p[n - 2]) - px, Y(p[n - 1]) - py), atEnd = d1 < d0;
  var e = atEnd ? [p[n - 2], p[n - 1]] : [p[0], p[1]], f = atEnd ? [p[n - 4], p[n - 3]] : [p[2], p[3]], u = edUnit(f, e), best = 1e18, hitp = null;
  edVisLayers().forEach(function (kk) { dxf.layers[kk].L.forEach(function (o) {
    for (var i = 0; i + 3 < o.p.length; i += 2) {
      if (o === hit.o && (atEnd ? i >= n - 6 : i <= 2)) continue;
      var ax = o.p[i], ay = o.p[i + 1], bx = o.p[i + 2], by = o.p[i + 3], sx = bx - ax, sy = by - ay, den = u[0] * sy - u[1] * sx; if (Math.abs(den) < 1e-12) continue;
      var t = ((ax - e[0]) * sy - (ay - e[1]) * sx) / den, s = ((ax - e[0]) * u[1] - (ay - e[1]) * u[0]) / den;
      if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) { best = t; hitp = [e[0] + u[0] * t, e[1] + u[1] * t]; }
    }
  }); });
  if (!hitp) { toast('Không có nét nào phía trước để kéo dài tới'); return; }
  edGeomOp('Kéo dài', [hit], function (r) { var q = r.o.p; if (atEnd) { q[n - 2] = hitp[0]; q[n - 1] = hitp[1]; } else { q[0] = hitp[0]; q[1] = hitp[1]; } }); toast('Đã kéo dài ' + edLs(best / edK(e[0], e[1])));
}
// bo góc: chạm 2 nét (đoạn ở đầu nét hở), nhập bán kính (0 = nối góc nhọn)
function edNearSeg(hit, px, py) { var p = hit.o.p, bi = 0, bd = 1e18; for (var i = 0; i + 3 < p.length; i += 2) { var d = distSeg(px, py, X(p[i]), Y(p[i + 1]), X(p[i + 2]), Y(p[i + 3])); if (d < bd) { bd = d; bi = i; } } return bi; }
function edFilletTap(px, py) {
  var h = edHit(px, py); if (!h || h.t !== 'L') { toast('Chạm vào một nét'); return; }
  if (!ed.fil) { ed.fil = { h: h, i: edNearSeg(h, px, py) }; toast('Chọn nét thứ hai'); edUI(); return; }
  var f1 = ed.fil; if (f1.h.o === h.o) { toast('Chọn nét khác'); return; } var i2 = edNearSeg(h, px, py); ed.fil = null; edUI();
  dialog('<h3>Bo góc</h3><label style="font-size:13px">Bán kính (m) — 0 = nối góc nhọn<input id="enV" inputmode="decimal" value="' + (ed.filR || 0) + '" style="' + INP + '"></label><button id="enOk" class="pri">Thực hiện</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg;
  $('enOk').onclick = function () { var r = parseFloat(String($('enV').value).replace(',', '.')); if (!(r >= 0)) { toast('Giá trị không hợp lệ'); return; } closeDlg(); ed.filR = r; edFilletDo(f1.h, f1.i, h, i2, r); };
}
function edFilletDo(h1, i1, h2, i2, r) {
  var p1 = h1.o.p, p2 = h2.o.p, A = [p1[i1], p1[i1 + 1]], B = [p1[i1 + 2], p1[i1 + 3]], C = [p2[i2], p2[i2 + 1]], D = [p2[i2 + 2], p2[i2 + 3]];
  var u1 = [B[0] - A[0], B[1] - A[1]], u2 = [D[0] - C[0], D[1] - C[1]], den = u1[0] * u2[1] - u1[1] * u2[0]; if (Math.abs(den) < 1e-12) { toast('Hai nét song song'); return; }
  var t = ((C[0] - A[0]) * u2[1] - (C[1] - A[1]) * u2[0]) / den, I = [A[0] + u1[0] * t, A[1] + u1[1] * t];
  function endInfo(p, i) {   // đầu nét (đỉnh) cần cắt/kéo; F = đỉnh còn lại của đoạn
    var n = p.length, ns = n / 2 - 1, v0 = [p[i], p[i + 1]], v1 = [p[i + 2], p[i + 3]], dI0 = Math.hypot(v0[0] - I[0], v0[1] - I[1]), dI1 = Math.hypot(v1[0] - I[0], v1[1] - I[1]);
    if (edClosed(p)) return null;
    var canStart = i === 0, canEnd = i === n - 4; if (!canStart && !canEnd) return null;
    var useStart = canStart && canEnd ? dI0 < dI1 : canStart; return useStart ? { vi: 0, fi: 2, V: v0, F: v1 } : { vi: n - 2, fi: n - 4, V: v1, F: v0 };
  }
  var e1 = endInfo(p1, i1), e2 = endInfo(p2, i2); if (!e1 || !e2) { toast('Chỉ bo góc được ở đầu của nét hở (đoạn đầu hoặc đoạn cuối)'); return; }
  var w1 = edUnit(I, e1.F), w2 = edUnit(I, e2.F), np1 = p1.slice(), np2 = p2.slice(), arc = null;
  if (r <= 0) { np1[e1.vi] = I[0]; np1[e1.vi + 1] = I[1]; np2[e2.vi] = I[0]; np2[e2.vi + 1] = I[1]; }
  else {
    var cosT = w1[0] * w2[0] + w1[1] * w2[1], th = Math.acos(Math.max(-1, Math.min(1, cosT))); if (th < 0.02 || th > Math.PI - 0.02) { toast('Hai nét gần thẳng hàng, không bo được'); return; }
    var k = edK(I[0], I[1]), R = r * k, dT = R / Math.tan(th / 2);
    if (dT > w1[2] || dT > w2[2]) { toast('Bán kính quá lớn so với độ dài nét'); return; }
    var T1 = [I[0] + w1[0] * dT, I[1] + w1[1] * dT], T2 = [I[0] + w2[0] * dT, I[1] + w2[1] * dT], bs = edUnit([0, 0], [w1[0] + w2[0], w1[1] + w2[1]]), cd = R / Math.sin(th / 2), C0 = [I[0] + bs[0] * cd, I[1] + bs[1] * cd];
    np1[e1.vi] = T1[0]; np1[e1.vi + 1] = T1[1]; np2[e2.vi] = T2[0]; np2[e2.vi + 1] = T2[1];
    var a1 = Math.atan2(T1[1] - C0[1], T1[0] - C0[0]), a2 = Math.atan2(T2[1] - C0[1], T2[0] - C0[0]), da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    var AP = []; for (var s = 0; s <= 16; s++) { var aa = a1 + da * s / 16; AP.push([C0[0] + R * Math.cos(aa), C0[1] + R * Math.sin(aa)]); } arc = edNewL(AP, h1.ly, h1.o);
  }
  var b1 = p1.slice(), b2 = p2.slice();
  edDo(r > 0 ? 'Bo góc' : 'Nối góc', function () { edRefSet(h1, { p: b1 }); edRefSet(h2, { p: b2 }); if (arc) { var a = edArr(arc.ly, 'L'), j = a.indexOf(arc.o); if (j >= 0) a.splice(j, 1); } },
    function () { edRefSet(h1, { p: np1 }); edRefSet(h2, { p: np2 }); if (arc) { var a = edArr(arc.ly, 'L'); if (a.indexOf(arc.o) < 0) a.push(arc.o); } });
}
// nhân dãy
function edCopyRefs(refs, fn, dRot) {
  return refs.map(function (r) {
    if (r.t === 'T') { var o = {}; for (var kk in r.o) o[kk] = r.o[kk]; var q = fn(o.x, o.y); o.x = q[0]; o.y = q[1]; if (dRot) { o.r = Math.round((((o.r || 0) + dRot) % 360) * 10) / 10; if (!o.r) delete o.r; } return { ly: r.ly, t: 'T', o: o }; }
    var n = { b: [0, 0, 0, 0], p: r.o.p.slice() }; if (r.o.k) n.k = r.o.k; if (r.o.d) n.d = 1; for (var i = 0; i < n.p.length; i += 2) { var q2 = fn(n.p[i], n.p[i + 1]); n.p[i] = q2[0]; n.p[i + 1] = q2[1]; } edBB(n); return { ly: r.ly, t: 'L', o: n };
  });
}
function edArrayDlg() {
  var refs = edSelRefs(); if (!refs) return; var typ = (ed.arrT || 'rect');
  dialog('<h3>Nhân dãy (array)</h3><div class="eseg"><button id="arR" class="' + (typ === 'rect' ? 'on' : '') + '">Hàng × cột</button><button id="arP" class="' + (typ === 'pol' ? 'on' : '') + '">Quanh tâm</button></div>' +
    (typ === 'rect' ? '<label style="font-size:13px">Số hàng<input id="aR" inputmode="numeric" value="1" style="' + INP + '"></label><label style="font-size:13px">Số cột<input id="aC" inputmode="numeric" value="3" style="' + INP + '"></label><label style="font-size:13px">Khoảng cách hàng (m, âm = xuống)<input id="aDy" inputmode="decimal" value="5" style="' + INP + '"></label><label style="font-size:13px">Khoảng cách cột (m, âm = sang trái)<input id="aDx" inputmode="decimal" value="5" style="' + INP + '"></label>'
      : '<label style="font-size:13px">Tổng số đối tượng (kể cả bản gốc)<input id="aN" inputmode="numeric" value="6" style="' + INP + '"></label><label style="font-size:13px">Góc trải (độ, 360 = trọn vòng)<input id="aA" inputmode="decimal" value="360" style="' + INP + '"></label><p style="font-size:12px;color:#9aa0b8">Sau khi bấm, chạm điểm làm tâm.</p>') +
    '<button id="enOk" class="pri">' + (typ === 'rect' ? 'Tạo dãy' : 'Chọn tâm') + '</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg; $('arR').onclick = function () { ed.arrT = 'rect'; edArrayDlg(); }; $('arP').onclick = function () { ed.arrT = 'pol'; edArrayDlg(); };
  $('enOk').onclick = function () {
    var num = function (id) { return parseFloat(String($(id).value).replace(',', '.')); };
    if (typ === 'rect') {
      var R = Math.round(num('aR')), C = Math.round(num('aC')), dy = num('aDy'), dx = num('aDx'); if (!(R >= 1 && C >= 1 && R * C > 1) || !isFinite(dx) || !isFinite(dy)) { toast('Nhập số hàng / cột và khoảng cách'); return; } if (R * C * refs.length > 3000) { toast('Quá nhiều đối tượng (tối đa 3000)'); return; }
      closeDlg(); var c0 = edSelCenter(), k = edK(c0[0], c0[1]), adds = []; for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) if (r || c) adds = adds.concat(edCopyRefs(refs, function (x, y) { return [x + c * dx * k, y + r * dy * k]; }, 0));
      edReplace([], adds, 'Nhân dãy'); toast('Đã tạo ' + (R * C - 1) + ' bản sao');
    } else {
      var N = Math.round(num('aN')), A = num('aA'); if (!(N >= 2) || !isFinite(A) || A === 0) { toast('Nhập số lượng ≥ 2 và góc'); return; } if (N * refs.length > 3000) { toast('Quá nhiều đối tượng (tối đa 3000)'); return; }
      closeDlg(); ed.arr = { n: N, ang: A }; ed.mode = 'arrc'; ed.pts = []; edUI(); draw();
    }
  };
}
function edArrayPolar(c) {
  var refs = ed.sel.slice(), N = ed.arr.n, A = ed.arr.ang, step = Math.abs(A) >= 360 ? A / N : A / (N - 1), adds = [];
  for (var i = 1; i < N; i++) { (function (deg) { var a = deg * D2R, co = Math.cos(a), si = Math.sin(a); adds = adds.concat(edCopyRefs(refs, function (x, y) { return [c[0] + (x - c[0]) * co - (y - c[1]) * si, c[1] + (x - c[0]) * si + (y - c[1]) * co]; }, deg)); })(step * i); }
  ed.mode = 'sel'; ed.arr = null; edReplace([], adds, 'Nhân dãy tròn'); toast('Đã tạo ' + (N - 1) + ' bản sao');
}
function edMirPreview(a, b) {
  var d = edUnit(a, b); if (d[2] < 1e-12) return; g.strokeStyle = '#38bdf8'; g.lineWidth = 1.6; g.setLineDash([5, 4]);
  g.beginPath(); g.moveTo(X(a[0] - d[0] * 1e4 / view.s), Y(a[1] - d[1] * 1e4 / view.s)); g.lineTo(X(a[0] + d[0] * 1e4 / view.s), Y(a[1] + d[1] * 1e4 / view.s)); g.stroke();
  g.strokeStyle = '#fb923c'; g.lineWidth = 2;
  ed.sel.forEach(function (r) { if (r.t === 'T') { var q = edMirPt([r.o.x, r.o.y], a, d); g.beginPath(); g.arc(X(q[0]), Y(q[1]), 3, 0, 7); g.stroke(); return; } g.beginPath(); for (var i = 0; i < r.o.p.length; i += 2) { var q2 = edMirPt([r.o.p[i], r.o.p[i + 1]], a, d), x = X(q2[0]), y = Y(q2[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); });
  g.setLineDash([]);
}
function edNewToolTap(m, px, py) {
  if (m === 'fil') { edFilletTap(px, py); return; }
  var h = edHit(px, py); if (!h || h.t !== 'L') { toast(m === 'hatch' ? 'Chạm vào đường kín cần tô vân' : 'Chạm gần đầu nét cần kéo dài'); return; }
  if (m === 'hatch') { if (!edClosed(h.o.p)) { toast('Đường này chưa kín — dùng đường kín (polyline đóng, chữ nhật, tròn…)'); return; } edHatchDlg(h); }
  else edExtendEnd(h, px, py);
}

// ---------------------------------------------------------------- giao diện
function edUI() {
  if (!ed) return;
  Array.prototype.forEach.call($('ebar').querySelectorAll('[data-e]'), function (b) { var m = b.getAttribute('data-e'); b.classList.toggle('on', m === ed.mode || (m === 'off' && ed.mode === 'offside')); });
  $('eUn').disabled = !ed.undo.length; $('eRe').disabled = !ed.redo.length; $('eUn').style.opacity = ed.undo.length ? 1 : 0.4; $('eRe').style.opacity = ed.redo.length ? 1 : 0.4;
  $('eCross').classList.toggle('on', ed.cross); $('eOrt').classList.toggle('on', ed.ortho); $('eFix').style.display = ed.cross ? '' : 'none'; $('eLay').textContent = '▦ ' + ed.cur;
  Array.prototype.forEach.call($('eTabs').querySelectorAll('[data-et]'), function (b) { b.classList.toggle('on', b.getAttribute('data-et') === ed.tab && !ed.collapsed); });
  var c = $('eCtx'), m = ed.mode, bs = [];
  if (m === 'pl') bs = [['Xong', function () { edFinishPl(false); }], ['Đóng hình', function () { edFinishPl(true); }], ['Bỏ điểm', function () { ed.pts.pop(); edUI(); draw(); }]];
  else if (m === 'vtx') bs = [['Xóa đỉnh', edVtxDel], ['Đóng / Mở đường', edVtxClose]];
  else if (m === 'copy' || m === 'move') bs = [['Điểm gốc khác', function () { ed.base = null; edUI(); draw(); }]];
  else if (m === 'mir') { bs = [[ed.mirKeep === false ? 'Xóa bản gốc' : 'Giữ bản gốc', function () { ed.mirKeep = ed.mirKeep === false; edUI(); }]]; if (ed.pts.length >= 2) bs.unshift(['Xong', function () { edCommitPending(); edUI(); draw(); }], ['Hủy', function () { ed.pts = []; edUI(); draw(); }]); }
  else if (m === 'dim' || m === 'line' || m === 'rect' || m === 'circ' || m === 'ell') { if (ed.pts.length >= edNeed(m)) bs = [['Xong', function () { edCommitPending(); edUI(); draw(); }], ['Hủy hình', function () { ed.pts = []; edUI(); draw(); }]]; }
  else if (m === 'cloud') bs = [['Xong', edFinishCloud], ['Bỏ điểm', function () { ed.pts.pop(); edUI(); draw(); }]];
  else if (m === 'seq') bs = [['Số bắt đầu…', edSeqDlg]];
  else if (m === 'rot') bs = [['Tâm xoay khác', function () { ed.pickPivot = true; edUI(); draw(); }], ['Tâm = giữa đối tượng', function () { ed.base = edSelCenter(); ed.pickPivot = false; edUI(); draw(); }], ['Nhập góc…', function () { edNum('rot'); }]];
  else if (['mdist', 'mcont', 'marea', 'mang', 'mrad', 'mcoord', 'marc', 'mdiv'].indexOf(m) >= 0) { bs = [['Ghi vào bản vẽ', edMeasWrite], ['Xóa kết quả', function () { ed.pts = []; ed.sel = []; ed.div = null; ed.mmsg = ''; ed.mtxt = null; edUI(); draw(); }]]; if (m === 'mcont' || m === 'marea') bs.unshift(['Bỏ điểm', function () { ed.pts.pop(); edUI(); draw(); }]); }
  c.style.display = bs.length ? 'flex' : 'none'; c.innerHTML = ''; bs.forEach(function (a) { var b = document.createElement('button'); b.textContent = a[0]; b.onclick = a[1]; c.appendChild(b); });
}
function edMode(m) {
  if (!ed) return; if (['pin', 'layers', 'hidesel', 'keepsel', 'showall', 'hideall', 'lyreset', 'export', 'png', 'extract'].indexOf(m) >= 0) { edAction(m); return; }
  edCommitPending(); ed.pts = []; ed.base = null; ed.box = null; ed.off = null; ed.vsel = -1; ed.div = null; ed.mmsg = ''; ed.mtxt = null;
  if (['del', 'join', 'lay', 'off'].indexOf(m) >= 0) {
    if (m === 'del') edDelete(); else if (m === 'join') edJoin(); else if (m === 'off') edOffsetStart(); else if (edSelRefs()) edLayerDlg(true);
    edUI(); draw(); return;
  }
  if (m === 'arr') { edArrayDlg(); return; }
  ed.fil = null;
  if (['move', 'copy', 'rot', 'scale', 'mir'].indexOf(m) >= 0 && !ed.sel.length) { toast('Hãy chạm chọn đối tượng (hoặc dùng Khung) trước, rồi bấm lại'); return; }
  if (m === 'rot') { ed.base = edSelCenter(); ed.pickPivot = false; ed.rotAng = null; }
  ed.mode = m; edUI(); draw();
}
function edLayerDlg(moveSel) {
  var ks = Object.keys(dxf.layers).sort(), h = '<h3>' + (moveSel ? 'Chuyển ' + ed.sel.length + ' đối tượng sang layer' : 'Layer bản vẽ') + '</h3><div style="max-height:56vh;overflow:auto">';
  ks.forEach(function (k, i) {
    var ly = dxf.layers[k], n = ly.L.length + ly.T.length;
    h += '<div style="display:flex;align-items:center;gap:6px;padding:5px 0;border-bottom:1px solid #ffffff14">' + (moveSel ? '' : '<button data-xv="' + i + '" style="width:38px;padding:8px 0">' + (ly.on ? '&#128065;' : '&#8856;') + '</button><input type="color" data-xc="' + i + '" value="' + (/^#[0-9a-f]{6}$/i.test(ly.c) ? ly.c : '#ffffff') + '" style="width:34px;height:34px;border:0;padding:0;background:none">') +
      '<button data-xu="' + i + '"' + (!moveSel && k === ed.cur ? ' class="on"' : '') + ' style="flex:1;text-align:left;padding:8px;' + (!moveSel && k === ed.cur ? 'border:2px solid var(--acc);background:#3b2f8f' : '') + '">' + (!moveSel && k === ed.cur ? '&#9679; ' : '') + esc(k) + ' <small style="opacity:.7">(' + n + ')</small></button>' + (moveSel ? '' : '<button data-xe="' + i + '" style="width:38px;padding:8px 0">&#9998;</button><button data-xd="' + i + '" style="width:38px;padding:8px 0">&#128465;</button>') + '</div>';
  });
  h += '</div>' + (moveSel ? '' : '<p style="font-size:12px;color:#9aa0b8;margin:6px 0">&#9679; = layer hiện hành: nét vẽ mới nằm trong layer này. Chạm tên để chọn. Không xóa được layer còn đối tượng (như AutoCAD).</p>') + '<div style="display:flex;gap:6px;margin-top:6px"><button id="xAdd" class="pri" style="flex:1">+ Layer mới</button><button id="xClose" style="flex:1">' + (moveSel ? 'Hủy' : 'Xong') + '</button></div>';
  dialog(h); var q = function (a) { return Array.prototype.slice.call($('dBody').querySelectorAll(a)); };
  q('[data-xv]').forEach(function (b) { b.onclick = function () { var l = dxf.layers[ks[+b.getAttribute('data-xv')]]; l.on = !l.on; edChanged(); edLayerDlg(false); }; });
  q('[data-xc]').forEach(function (b) { b.onchange = function () { dxf.layers[ks[+b.getAttribute('data-xc')]].c = b.value; edChanged(); }; });
  q('[data-xu]').forEach(function (b) {
    b.onclick = function () {
      var k = ks[+b.getAttribute('data-xu')];
      if (moveSel) {
        var refs = ed.sel.filter(function (r) { return r.ly !== k; }), adds = refs.map(function (r) { return { ly: k, t: r.t, o: r.o }; });
        if (refs.length) { edReplace(refs, adds, 'Đổi layer'); ed.sel = adds.slice(); } closeDlg(); toast('Đã chuyển sang layer ' + k); edUI(); draw(); return;
      }
      ed.cur = k; if (!dxf.layers[k].on) dxf.layers[k].on = true; edUI(); edLayerDlg(false);
    };
  });
  q('[data-xe]').forEach(function (b) {
    b.onclick = function () {
      var old = ks[+b.getAttribute('data-xe')]; edLayerName(old, function (v) {
        if (v !== old) { dxf.layers[v] = dxf.layers[old]; delete dxf.layers[old]; if (ed.cur === old) ed.cur = v; ed.sel.forEach(function (r) { if (r.ly === old) r.ly = v; }); ed.undo = []; ed.redo = []; dxfOff = dxfOff.map(function (x) { return x === old ? v : x; }); }
        edChanged(); edLayerDlg(false);
      });
    };
  });
  q('[data-xd]').forEach(function (b) {
    b.onclick = function () {
      var k = ks[+b.getAttribute('data-xd')], ly = dxf.layers[k]; if (k === '0' || k === ed.cur) { toast(k === '0' ? 'Layer 0 không xóa được' : 'Không xóa layer hiện hành'); return; }
      if (ly.L.length + ly.T.length) { toast('Layer còn ' + (ly.L.length + ly.T.length) + ' đối tượng: hãy xóa hoặc chuyển chúng sang layer khác trước'); return; }
      delete dxf.layers[k]; edChanged(); edLayerDlg(false);
    };
  });
  $('xAdd').onclick = function () { edLayerName('', function (v) { dxf.layers[v] = { c: ED_COL[Object.keys(dxf.layers).length % ED_COL.length], on: true, L: [], T: [] }; if (!moveSel) { ed.cur = v; edChanged(); edLayerDlg(false); } else { var refs = ed.sel.filter(function (r) { return r.ly !== v; }), adds = refs.map(function (r) { return { ly: v, t: r.t, o: r.o }; }); edReplace(refs, adds, 'Đổi layer'); ed.sel = adds.slice(); closeDlg(); toast('Đã chuyển sang layer ' + v); edUI(); draw(); } }); };
  $('xClose').onclick = closeDlg;
}
function edLayerName(def, cb) {
  dialog('<h3>' + (def ? 'Đổi tên layer' : 'Layer mới') + '</h3><input id="enN" value="' + esc(def || '') + '" placeholder="Tên layer (ví dụ: NHA, RANH_MOI)" style="' + INP + '"><button id="enOk" class="pri">' + (def ? 'Lưu' : 'Tạo layer') + '</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = function () { edLayerDlg(false); };
  $('enOk').onclick = function () { var v = $('enN').value.trim().replace(/[<>\/\\":;?*|=`]/g, '_').slice(0, 40); if (!v) { toast('Chưa nhập tên'); return; } if (v !== def && dxf.layers[v]) { toast('Đã có layer tên này'); return; } cb(v); };
}

// ---------------------------------------------------------------- xuất lại DXF (R12 ASCII: mở được trong mọi bản AutoCAD)
var edAciCache = null;
function edACI(hex) {
  if (!edAciCache) { edAciCache = []; for (var i = 1; i < 256; i++) { var c = aciCol(i); if (/^#[0-9a-f]{6}$/i.test(c)) edAciCache.push([i, parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]); } }
  hex = String(hex || '#ffffff'); if (/^#[0-9a-f]{3}$/i.test(hex)) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]; if (!/^#[0-9a-f]{6}/i.test(hex)) return 7;
  var r = parseInt(hex.slice(1, 3), 16), gg = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16), best = 7, bd = 1e9;
  edAciCache.forEach(function (a) { var d = (a[1] - r) * (a[1] - r) + (a[2] - gg) * (a[2] - gg) + (a[3] - b) * (a[3] - b); if (d < bd) { bd = d; best = a[0]; } }); return best;
}
function dxfEnc(s) { return String(s).replace(/[^\x20-\x7e]/g, function (ch) { return '\\U+' + ('0000' + ch.charCodeAt(0).toString(16).toUpperCase()).slice(-4); }); }
function edInv(mx, my) {   // merc -> toạ độ file (VN-2000 hoặc kinh/vĩ độ) theo đúng hệ lúc mở
  var ll = unmerc(mx, my); if (dxf.mode === 'wgs') return [ll[0].toFixed(9), ll[1].toFixed(9)];
  var r = VN.fromWgs(ll[1], ll[0], dxf.cm || cmNow()); return dxf.mode === 'en' ? [r.y.toFixed(4), r.x.toFixed(4)] : [r.x.toFixed(4), r.y.toFixed(4)];
}
function edExportText() {
  var L = [], w = function (c, v) { L.push(String(c), String(v)); }, names = Object.keys(dxf.layers); if (names.indexOf('0') < 0) names.unshift('0');
  w(0, 'SECTION'); w(2, 'HEADER'); w(9, '$ACADVER'); w(1, 'AC1009'); w(0, 'ENDSEC');
  w(0, 'SECTION'); w(2, 'TABLES');
  w(0, 'TABLE'); w(2, 'LTYPE'); w(70, 2); w(0, 'LTYPE'); w(2, 'CONTINUOUS'); w(70, 0); w(3, 'Solid line'); w(72, 65); w(73, 0); w(40, 0);
  w(0, 'LTYPE'); w(2, 'DASHED'); w(70, 0); w(3, 'Dashed'); w(72, 65); w(73, 2); w(40, 0.75); w(49, 0.5); w(49, -0.25); w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'LAYER'); w(70, names.length);
  names.forEach(function (k) { var ly = dxf.layers[k] || { c: '#ffffff', on: true }; w(0, 'LAYER'); w(2, dxfEnc(k)); w(70, 0); w(62, (ly.on === false ? -1 : 1) * edACI(ly.c)); w(6, 'CONTINUOUS'); });
  w(0, 'ENDTAB');
  w(0, 'TABLE'); w(2, 'STYLE'); w(70, 1); w(0, 'STYLE'); w(2, 'STANDARD'); w(70, 0); w(40, 0); w(41, 1); w(50, 0); w(71, 0); w(42, 0.2); w(3, 'txt'); w(4, ''); w(0, 'ENDTAB');
  w(0, 'ENDSEC'); w(0, 'SECTION'); w(2, 'ENTITIES');
  var nL = 0, nT = 0;
  names.forEach(function (k) {
    var ly = dxf.layers[k]; if (!ly) return; var ln = dxfEnc(k);
    ly.L.forEach(function (o) {
      var P = edPairs(o.p), q, i; if (P.length < 2) return; nL++;
      var common = function () { w(8, ln); if (o.k) w(62, edACI(o.k)); if (o.d) w(6, 'DASHED'); };
      if (P.length === 2) { w(0, 'LINE'); common(); q = edInv(P[0][0], P[0][1]); w(10, q[0]); w(20, q[1]); w(30, 0); q = edInv(P[1][0], P[1][1]); w(11, q[0]); w(21, q[1]); w(31, 0); return; }
      var cl = edClosed(o.p); if (cl) P.pop();
      w(0, 'POLYLINE'); common(); w(66, 1); w(10, 0); w(20, 0); w(30, 0); w(70, cl ? 1 : 0);
      for (i = 0; i < P.length; i++) { q = edInv(P[i][0], P[i][1]); w(0, 'VERTEX'); w(8, ln); w(10, q[0]); w(20, q[1]); w(30, 0); }
      w(0, 'SEQEND'); w(8, ln);
    });
    ly.T.forEach(function (o) {
      var q = edInv(o.x, o.y); nT++; w(0, 'TEXT'); w(8, ln); if (o.k) w(62, edACI(o.k)); w(10, q[0]); w(20, q[1]); w(30, 0); w(40, (o.h / edK(o.x, o.y)).toFixed(4)); w(1, dxfEnc(o.t || '')); if (o.r) w(50, o.r);
      if (o.ha || o.va) { w(72, o.ha || 0); w(73, o.va || 0); w(11, q[0]); w(21, q[1]); w(31, 0); }
    });
  });
  w(0, 'ENDSEC'); w(0, 'EOF'); return { txt: L.join('\r\n') + '\r\n', nL: nL, nT: nT };
}
function edExport() {
  if (!dxf) return; if (dxf.mode !== 'wgs' && !(dxf.cm || cmNow())) { getCm().then(function (c) { if (c) { dxf.cm = c; edExport(); } }); return; }
  var r; try { r = edExportText(); } catch (e) { toast('Lỗi xuất DXF: ' + e.message); return; }
  var nm = String(dxf.name || 'BanVe').replace(/\.(dxf|dwg|dgn)$/i, '') + '_sua.dxf';
  saveBlob(new Blob([r.txt], { type: 'application/dxf' }), nm); toast('Đã xuất ' + nm + ' (' + r.nL + ' nét, ' + r.nT + ' chữ)');
}
function edSaveDlg() {
  dialog('<h3>Xuất bản vẽ đã sửa (DXF)</h3><p>File DXF mới gồm: đường/polyline (vòng tròn, cung đã chuyển thành polyline), chữ, layer, màu. <b>Không giữ</b>: hatch, block, dimension, ảnh, kiểu đường phức tạp. Tọa độ giữ nguyên hệ ' + (dxf.mode === 'wgs' ? 'kinh/vĩ độ' : 'VN-2000') + ' của bản vẽ gốc. File DWG gốc không bị thay đổi.</p><button id="enOk" class="pri">Xuất file DXF</button><button id="enNo">Hủy</button>');
  $('enNo').onclick = closeDlg; $('enOk').onclick = function () { closeDlg(); edExport(); };
}
$('eFind').onclick = function () { if (ed) edTextDlg(''); };
$('eUn').onclick = function () { if (!ed || !ed.undo.length) return; var o = ed.undo.pop(); o.u(); ed.redo.push(o); edChanged(); toast('Hoàn tác: ' + o.n); };
$('eRe').onclick = function () { if (!ed || !ed.redo.length) return; var o = ed.redo.pop(); o.r(); ed.undo.push(o); edChanged(); toast('Làm lại: ' + o.n); };
$('eCross').onclick = function () { ed.cross = !ed.cross; edUI(); draw(); toast(ed.cross ? 'Tâm ngắm: di bản đồ rồi bấm Chốt' : 'Chạm trực tiếp lên bản đồ'); };
$('eOrt').onclick = function () { ed.ortho = !ed.ortho; edUI(); draw(); toast(ed.ortho ? 'Khóa ngang / dọc (theo điểm trước)' : 'Tắt khóa ngang / dọc'); };
$('eFix').onclick = function () { if (!ed || !ed.cross || !edIsPick(ed.mode)) return; var raw = [wx(W / 2), wy(H / 2)]; edPick(ed.mode === 'trim' || ed.mode === 'offside' ? raw : edPoint(W / 2, H / 2), raw); };
$('eLay').onclick = function () { edLayerDlg(false); };
$('eSave').onclick = edSaveDlg;
$('eX').onclick = edStop;
$('mEdit').onclick = function () { $('menu').classList.add('hide'); edStart(); };

// ================================================================ QUẢ ĐỊA CẦU 3D (v64) — vẽ bằng canvas, không cần thư viện

var G_IC = { back: '<path d="M15 5l-7 7 7 7"/>', map2d: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>', home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>', loc: '<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', comp: '<circle cx="12" cy="12" r="9"/><path d="M12 5l3 7h-6z" fill="#ef4444" stroke="#ef4444"/><path d="M12 19l-3-7h6z"/>', tilt: '<path d="M4 17l8-5 8 5-8 5z"/><path d="M4 12l8-5 8 5"/><path d="M12 2v5"/>', flat: '<path d="M3 15l9-5 9 5-9 5z"/>', layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>' };
function gIcons() { Array.prototype.forEach.call(document.querySelectorAll('.gi[data-i]'), function (e) { e.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + G_IC[e.getAttribute('data-i')] + '</svg>'; }); }
gIcons();
var GT = { m: { sat: new Map(), osm: new Map() }, q: [], busy: 0, bad: 0, cnt: 0 };
var G_TV = Math.tan(22.5 * Math.PI / 180), G_D2R = Math.PI / 180, G_SRC = 'sat';
try { G_SRC = localStorage.getItem('gpmb.gsrc') || 'sat'; } catch (e) { }
if (G_SRC !== 'sat' && G_SRC !== 'osm' && G_SRC !== 'none') G_SRC = 'sat';
function gtKey(z, x, y) { return (y * Math.pow(2, z) + x) * 32 + z; }
function gtGet(s, z, x, y) { var t = GT.m[s].get(gtKey(z, x, y)); if (t && t.d) { t.u = GT.cnt; return t.d; } return null; }
function gtWant(s, list) {
  GT.q = []; list.forEach(function (w) { var k = gtKey(w[0], w[1], w[2]); if (!GT.m[s].has(k)) GT.q.push([s, w[0], w[1], w[2], k]); }); gtPump();
}
function gtPump() {
  while (GT.busy < 8 && GT.q.length) {
    var w = GT.q.shift(), s = w[0], z = w[1], x = w[2], y = w[3], k = w[4]; if (GT.m[s].has(k)) continue;
    var t = { d: null, u: GT.cnt }; GT.m[s].set(k, t); GT.busy++;
    (function (t, s, z, x, y) {
      var im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = function () { try { var c = document.createElement('canvas'); c.width = c.height = 256; var cx = c.getContext('2d'); cx.drawImage(im, 0, 0, 256, 256); t.d = cx.getImageData(0, 0, 256, 256).data; } catch (e) { GT.bad++; t.err = 1; } GT.busy--; gtPump(); gtEvict(s); gDirty(); };
      im.onerror = function () { t.err = 1; GT.busy--; gtPump(); };
      im.src = SRC[s].u.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    })(t, s, z, x, y);
  }
}
function gtEvict(s) {
  var m = GT.m[s]; if (m.size < 260) return; var arr = []; m.forEach(function (v, k) { if (v.d) arr.push([v.u, k]); }); arr.sort(function (a, b) { return a[0] - b[0]; });
  for (var i = 0; i < arr.length - 200; i++) m.delete(arr[i][1]);
}
var G_STARS = null;
function gStars(W, H) {
  if (G_STARS && G_STARS.width === W && G_STARS.height === H) return G_STARS;
  var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d'), gr = x.createRadialGradient(W / 2, H * .45, 10, W / 2, H * .45, Math.max(W, H) * .8); gr.addColorStop(0, '#0a1230'); gr.addColorStop(1, '#010206'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
  var sd = 7, rnd = function () { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (var i = 0; i < 260; i++) { var a = rnd() * .7 + .15, r = rnd() < .08 ? 1.6 : rnd() * .8 + .3; x.fillStyle = 'rgba(' + (200 + rnd() * 55 | 0) + ',' + (210 + rnd() * 45 | 0) + ',255,' + a + ')'; x.beginPath(); x.arc(rnd() * W, rnd() * H, r, 0, 7); x.fill(); }
  G_STARS = c; return c;
}
function gBasis(cam) {
  var la = cam.lat, lo = cam.lon, sl = Math.sin(la), cl = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo), ch = Math.cos(cam.h), sh = Math.sin(cam.h), cp = Math.cos(cam.p), sp = Math.sin(cam.p);
  var E = [-so, co, 0], N = [-sl * co, -sl * so, cl], U = [cl * co, cl * so, sl], Hd = [N[0] * ch + E[0] * sh, N[1] * ch + E[1] * sh, N[2] * ch + E[2] * sh];
  var f = [-U[0] * cp + Hd[0] * sp, -U[1] * cp + Hd[1] * sp, -U[2] * cp + Hd[2] * sp], up = [U[0] * sp + Hd[0] * cp, U[1] * sp + Hd[1] * cp, U[2] * sp + Hd[2] * cp];
  var rt = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  var C = [U[0] - f[0] * cam.a, U[1] - f[1] * cam.a, U[2] - f[2] * cam.a];
  return { C: C, f: f, rt: rt, up: up, U: U };
}
function gMkRender(cv) {
  var o = { cv: cv, ctx: cv.getContext('2d'), off: document.createElement('canvas'), W: 0, H: 0, last: null };
  o.size = function () { var r = cv.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height)); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } o.W = w; o.H = h; };
  o.render = function (cam, sc, src) {
    o.size(); var W = o.W, H = o.H, RW = Math.max(40, Math.round(W * sc)), RH = Math.max(40, Math.round(H * sc)); if (o.off.width !== RW || o.off.height !== RH) { o.off.width = RW; o.off.height = RH; }
    var octx = o.off.getContext('2d'), img = octx.createImageData(RW, RH), dat = img.data, B = gBasis(cam), C = B.C, f = B.f, rt = B.rt, up = B.up, tanH = G_TV * W / H;
    var cc = C[0] * C[0] + C[1] * C[1] + C[2] * C[2] - 1, C2 = cc + 1, Lg = norm3([-f[0] * .75 - rt[0] * .55 + up[0] * .4, -f[1] * .75 - rt[1] * .55 + up[1] * .4, -f[2] * .75 - rt[2] * .55 + up[2] * .4]);
    var mpp = cam.a * 6378137 * 2 * G_TV / RH, z = Math.ceil(Math.log(40075017 * Math.max(.05, Math.cos(cam.lat)) / (256 * Math.max(mpp, .05))) / Math.LN2); z = Math.max(1, Math.min(18, z)); o.z = z;
    var mp = src !== 'none' ? GT.m[src] : null, want = [], seen = {}; GT.cnt++;
    var lastK = -1, lastD = null, PI = Math.PI, TW = 2 * PI, ln = Math.log, tn = Math.tan, at2 = Math.atan2, asn = Math.asin, sq = Math.sqrt, fl = Math.floor;
    var pxa = Math.max(.004, (mpp / 111320) * .8 / 10), nHit = 0;
    for (var j = 0; j < RH; j++) {
      var ny = (1 - (j + .5) / RH * 2) * G_TV;
      for (var i = 0; i < RW; i++) {
        var nx = ((i + .5) / RW * 2 - 1) * tanH, dl = 1 / sq(1 + nx * nx + ny * ny), Dx = (f[0] + nx * rt[0] + ny * up[0]) * dl, Dy = (f[1] + nx * rt[1] + ny * up[1]) * dl, Dz = (f[2] + nx * rt[2] + ny * up[2]) * dl;
        var b = C[0] * Dx + C[1] * Dy + C[2] * Dz, disc = b * b - cc, p = (j * RW + i) * 4;
        if (disc < 0 || b > 0) { if (b < 0) { var dm = sq(Math.max(0, C2 - b * b)) - 1; if (dm < .12) { var gl = Math.exp(-dm * 26); dat[p] = 70; dat[p + 1] = 140; dat[p + 2] = 255; dat[p + 3] = Math.min(255, gl * 230); } } continue; }
        var t = -b - sq(disc), Qx = C[0] + t * Dx, Qy = C[1] + t * Dy, Qz = C[2] + t * Dz, ql = sq(Qx * Qx + Qy * Qy + Qz * Qz); Qx /= ql; Qy /= ql; Qz /= ql;
        var lat = asn(Math.max(-1, Math.min(1, Qz))), lon = at2(Qy, Qx), dif = Math.max(0, Qx * Lg[0] + Qy * Lg[1] + Qz * Lg[2]), sh = .2 + .95 * Math.pow(dif, .75), fr = Math.pow(1 - Math.max(0, -(Qx * Dx + Qy * Dy + Qz * Dz)), 3.2);
        var r, g, bl, got = false, mx = (lon + PI) / TW, my = (1 - ln(tn(PI / 4 + lat / 2)) / PI) / 2;
        if (mp && my >= 0 && my <= 1) {
          for (var zz = z; zz >= 0; zz--) { var n = 1 << zz, X = mx * n, Y = my * n, tx = fl(X), ty = fl(Y), k = gtKey(zz, tx, ty), d;
            if (k === lastK) d = lastD; else { var tt = mp.get(k); d = tt && tt.d ? tt.d : null; if (d) tt.u = GT.cnt; lastK = k; lastD = d; }
            if (d) { var ix = ((X - tx) * 256) | 0, iy = ((Y - ty) * 256) | 0, q = (iy * 256 + ix) * 4; r = d[q]; g = d[q + 1]; bl = d[q + 2]; got = true; break; } }
        }
        if (!got) {   // nền mặc định: đại dương xanh + lưới kinh vĩ tuyến
          var dl2 = lat / G_D2R / 10, dn2 = lon / G_D2R / 10, gl2 = Math.min(Math.abs(dl2 - Math.round(dl2)), Math.abs(dn2 - Math.round(dn2))) * 1; r = 14; g = 52 + 20 * Math.max(0, Qz); bl = 104 + 30 * Math.max(0, Qz);
          if (Math.abs(dl2 - Math.round(dl2)) < pxa * 3 || Math.abs(dn2 - Math.round(dn2)) < pxa * 3) { r += 40; g += 70; bl += 80; }
        }
        r = r * sh + fr * 40; g = g * sh + fr * 110; bl = bl * sh + fr * 255 * .75; dat[p] = r > 255 ? 255 : r; dat[p + 1] = g > 255 ? 255 : g; dat[p + 2] = bl > 255 ? 255 : bl; dat[p + 3] = 255; nHit++;
      }
    }
    octx.putImageData(img, 0, 0);
    // danh sách tile cần tải (lưới mẫu 9×13 tia)
    if (mp) {
      for (var gj = 0; gj <= 12; gj++) for (var gi = 0; gi <= 8; gi++) {
        var ux = ((gi / 8) * 2 - 1) * tanH, uy = (1 - gj / 12 * 2) * G_TV, ul = 1 / sq(1 + ux * ux + uy * uy), ex = (f[0] + ux * rt[0] + uy * up[0]) * ul, ey = (f[1] + ux * rt[1] + uy * up[1]) * ul, ez = (f[2] + ux * rt[2] + uy * up[2]) * ul, bb = C[0] * ex + C[1] * ey + C[2] * ez, ds = bb * bb - cc; if (ds < 0 || bb > 0) continue;
        var tt2 = -bb - sq(ds), wx_ = C[0] + tt2 * ex, wy_ = C[1] + tt2 * ey, wz_ = C[2] + tt2 * ez, wl = sq(wx_ * wx_ + wy_ * wy_ + wz_ * wz_), la2 = asn(wz_ / wl), lo2 = at2(wy_, wx_), m1 = (lo2 + PI) / TW, m2 = (1 - ln(tn(PI / 4 + la2 / 2)) / PI) / 2; if (m2 < 0 || m2 > 1) continue;
        [z, Math.max(1, z - 2), Math.max(0, z - 4)].forEach(function (zq) { var nn = 1 << zq, ax = fl(m1 * nn), ay = fl(m2 * nn), kk = zq + '/' + ax + '/' + ay; if (!seen[kk]) { seen[kk] = 1; want.push([zq, ax, ay, Math.abs(gi - 4) + Math.abs(gj - 6) + (z - zq) * 2]); } });
      }
      want.sort(function (a, b) { return a[3] - b[3]; }); gtWant(src, want.slice(0, 48));
    }
    o.ctx.clearRect(0, 0, W, H); o.ctx.drawImage(gStars(W, H), 0, 0); o.ctx.imageSmoothingEnabled = true; o.ctx.imageSmoothingQuality = 'high'; o.ctx.drawImage(o.off, 0, 0, W, H);
    o.last = { B: B, tanH: tanH, W: W, H: H, cam: cam };
  };
  o.proj = function (lat, lon) {   // toạ độ màn hình của một điểm (null nếu khuất)
    var L = o.last; if (!L) return null; var B = L.B, cl = Math.cos(lat), P = [cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat)];
    if (P[0] * B.C[0] + P[1] * B.C[1] + P[2] * B.C[2] < 1.0000001) return null;   // mặt sau quả cầu
    var v = [P[0] - B.C[0], P[1] - B.C[1], P[2] - B.C[2]], zc = v[0] * B.f[0] + v[1] * B.f[1] + v[2] * B.f[2]; if (zc <= 0) return null;
    return [(v[0] * B.rt[0] + v[1] * B.rt[1] + v[2] * B.rt[2]) / (zc * L.tanH) * L.W / 2 + L.W / 2, -(v[0] * B.up[0] + v[1] * B.up[1] + v[2] * B.up[2]) / (zc * G_TV) * L.H / 2 + L.H / 2];
  };
  o.pick = function (px, py) {
    var L = o.last; if (!L) return null; var B = L.B, nx = (px / L.W * 2 - 1) * L.tanH, ny = (1 - py / L.H * 2) * G_TV, dl = 1 / Math.sqrt(1 + nx * nx + ny * ny), D = [(B.f[0] + nx * B.rt[0] + ny * B.up[0]) * dl, (B.f[1] + nx * B.rt[1] + ny * B.up[1]) * dl, (B.f[2] + nx * B.rt[2] + ny * B.up[2]) * dl], C = B.C;
    var b = C[0] * D[0] + C[1] * D[1] + C[2] * D[2], cc = C[0] * C[0] + C[1] * C[1] + C[2] * C[2] - 1, ds = b * b - cc; if (ds < 0 || b > 0) return null; var t = -b - Math.sqrt(ds), Q = [C[0] + t * D[0], C[1] + t * D[1], C[2] + t * D[2]], ql = Math.hypot(Q[0], Q[1], Q[2]);
    return { lat: Math.asin(Q[2] / ql), lon: Math.atan2(Q[1], Q[0]) };
  };
  return o;
}
function norm3(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

// ---- điều khiển
var G = { on: false, r: null, cam: { lat: 0.37, lon: 1.85, a: 2.4, h: 0, p: 0 }, vel: null, anim: null, dirty: true, inter: 0, ptr: {}, a2d: 0.00005, tap: null, spin: false, raf: 0, ret: null };
function gDirty() { G.dirty = true; if (G.on && !G.raf) G.raf = requestAnimationFrame(gLoop); }
function gAltM(a) { return a * 6378137; }
function gFmtAlt(a) { var m = gAltM(a); return m >= 1e6 ? edNumFmt(m / 1000, 0) + ' km' : m >= 10000 ? edNumFmt(m / 1000, 1) + ' km' : m >= 1000 ? edNumFmt(m / 1000, 2) + ' km' : Math.round(m) + ' m'; }
function gFromView() {
  var ll = unmerc(view.cx, view.cy), lat = ll[1] * G_D2R, wpx = Math.max(200, W), ground = wpx / view.s * Math.cos(lat), tanH = G_TV * (W / Math.max(1, H));
  return { lat: lat, lon: ll[0] * G_D2R, a: Math.max(1e-5, Math.min(6, ground / (2 * tanH) / 6378137)) };
}
function gToView(cam) {
  var m = merc(cam.lon / G_D2R, cam.lat / G_D2R), tanH = G_TV * (W / Math.max(1, H)), ground = cam.a * 6378137 * 2 * tanH;
  view.cx = m[0]; view.cy = m[1]; view.s = Math.max(1e-4, Math.min(3000, Math.max(200, W) * Math.cos(cam.lat) / ground));
}
function gFly(to, dur, done) {
  var c = G.cam, from = { lat: c.lat, lon: c.lon, a: c.a, h: c.h, p: c.p }, dlon = to.lon - from.lon; while (dlon > Math.PI) dlon -= 2 * Math.PI; while (dlon < -Math.PI) dlon += 2 * Math.PI;
  var dist = Math.hypot(to.lat - from.lat, dlon * Math.cos((to.lat + from.lat) / 2)); G.vel = null;
  G.anim = { t0: performance.now(), dur: dur || 1400, from: from, to: { lat: to.lat, lon: from.lon + dlon, a: to.a === undefined ? from.a : to.a, h: to.h === undefined ? from.h : to.h, p: to.p === undefined ? from.p : to.p }, bump: Math.min(1.6, dist * 1.1), done: done }; gDirty();
}
function gStep() {
  var now = performance.now(), c = G.cam;
  if (G.anim) {
    var A = G.anim, t = Math.min(1, (now - A.t0) / A.dur), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; c.lat = A.from.lat + (A.to.lat - A.from.lat) * e; c.lon = A.from.lon + (A.to.lon - A.from.lon) * e; c.h = A.from.h + (A.to.h - A.from.h) * e; c.p = A.from.p + (A.to.p - A.from.p) * e;
    c.a = Math.exp(Math.log(A.from.a) + (Math.log(A.to.a) - Math.log(A.from.a)) * e) + A.bump * Math.sin(Math.PI * e) * .8; G.inter = now; if (t >= 1) { c.a = A.to.a; var dn = A.done; G.anim = null; if (dn) dn(); } G.dirty = true;
  } else if (G.vel && !G.ptr._n) {
    var v = G.vel, dt = Math.min(50, now - v.t); v.t = now; c.lat += v.dlat * dt; c.lon += v.dlon * dt; var dec = Math.pow(.92, dt / 16); v.dlat *= dec; v.dlon *= dec; G.inter = now; G.dirty = true; gClamp(); if (Math.abs(v.dlat) + Math.abs(v.dlon) < 1e-7) G.vel = null;
  } else if (G.spin && !G.ptr._n) { c.lon += 0.00012 * Math.min(50, now - (G.lastT || now)); G.dirty = true; G.inter = now; }
  G.lastT = now;
}
function gClamp() { var c = G.cam; c.lat = Math.max(-1.45, Math.min(1.45, c.lat)); while (c.lon > Math.PI) c.lon -= 2 * Math.PI; while (c.lon < -Math.PI) c.lon += 2 * Math.PI; c.a = Math.max(1.5e-5, Math.min(7, c.a)); c.p = Math.max(0, Math.min(1.3, c.p)); if (c.a > 1.2) c.p = 0; else if (c.a > .4) c.p = Math.min(c.p, 1.3 * (1.2 - c.a) / .8); }
function gLoop() {
  G.raf = 0; if (!G.on) return; gStep(); gClamp(); var now = performance.now(), moving = now - G.inter < 160;
  if (G.dirty) { G.r.render(G.cam, moving ? .42 : .9, G_SRC); G.dirty = false; G.needHQ = moving; gOverlay(); }
  else if (G.needHQ && !moving) { G.r.render(G.cam, .9, G_SRC); G.needHQ = false; gOverlay(); }
  if (G.anim || G.vel || G.spin || G.needHQ || G.dirty || moving) G.raf = requestAnimationFrame(gLoop);
}
function gOverlay() {
  var ctx = G.r.ctx, cam = G.cam;
  var pt = function (lat, lon, col, r, ring, label) { var q = G.r.proj(lat, lon); if (!q) return; ctx.beginPath(); if (ring) { ctx.strokeStyle = col; ctx.lineWidth = 2; var t = (performance.now() % 1600) / 1600; ctx.arc(q[0], q[1], r + t * 12, 0, 7); ctx.globalAlpha = 1 - t; ctx.stroke(); ctx.globalAlpha = 1; ctx.beginPath(); } ctx.fillStyle = col; ctx.arc(q[0], q[1], r, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); if (label) { ctx.font = '600 12px -apple-system,sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000b'; ctx.lineWidth = 3; ctx.strokeText(label, q[0] + 9, q[1] + 4); ctx.fillText(label, q[0] + 9, q[1] + 4); } };
  if (G.home) pt(G.home.lat, G.home.lon, '#22d3ee', 6, true, cam.a < 1.5 ? 'Vị trí làm việc' : '');
  (pins || []).slice(0, 300).forEach(function (p) { pt(p.lat * G_D2R, p.lon * G_D2R, '#ef4444', 4.5, false, ''); });
  if (me) pt(me.lat * G_D2R, me.lon * G_D2R, '#3b82f6', 6, true, '');
  if (G.mark) pt(G.mark.lat, G.mark.lon, '#fbbf24', 6, true, '');
  var la = cam.lat / G_D2R, lo = cam.lon / G_D2R; $('gHud').innerHTML = '<b>' + edNumFmt(Math.abs(la), 4) + '°' + (la >= 0 ? 'B' : 'N') + ' ' + edNumFmt(Math.abs(lo), 4) + '°' + (lo >= 0 ? 'Đ' : 'T') + '</b><span>Độ cao ' + gFmtAlt(cam.a) + (cam.p > .02 ? ' · nghiêng ' + Math.round(cam.p / G_D2R) + '°' : '') + '</span>';
  $('gCompI').style.transform = 'rotate(' + (-cam.h / G_D2R) + 'deg)';
}
function gOpen() {
  if (G.on) return; var f = gFromView(); G.home = { lat: f.lat, lon: f.lon }; G.a2d = f.a; G.mark = null;
  $('globe').classList.remove('hide'); G.on = true; if (!G.r) G.r = gMkRender($('gcv')); G.cam = { lat: f.lat, lon: f.lon, a: f.a, h: 0, p: 0 }; G.needHQ = true; G.dirty = true; G.spin = false; G.inter = performance.now(); document.body.classList.add('gopen'); gSrcLabel();
  G.r.size(); gDirty(); setTimeout(function () { if (G.on) gFly({ lat: f.lat, lon: f.lon, a: 5.2, h: 0, p: 0 }, 2200); }, 60);
}
function gClose(to2d) {
  if (!G.on) return;
  var fin = function () { if (to2d) { gToView(G.cam); } G.on = false; G.anim = null; $('globe').classList.add('hide'); document.body.classList.remove('gopen'); draw(); };
  if (to2d) { var c = G.cam; gFly({ lat: c.lat, lon: c.lon, a: Math.max(G.a2d, 1.5e-4), h: 0, p: 0 }, 1500, fin); } else fin();
}
function gSrcLabel() { $('gSrcB').setAttribute('title', G_SRC === 'sat' ? 'Ảnh vệ tinh' : G_SRC === 'osm' ? 'Bản đồ đường phố' : 'Nền mặc định'); }
function gPtrPts() { var a = []; for (var k in G.ptr) if (k !== '_n') a.push(G.ptr[k]); return a; }
(function () {
  var cv = $('gcv'); if (!cv) return;
  var pinch = null;
  cv.addEventListener('pointerdown', function (e) {
    cv.setPointerCapture(e.pointerId); G.ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; G.ptr._n = (G.ptr._n || 0) + 1; G.vel = null; G.anim = null; G.inter = performance.now(); G.spin = false;
    if (G.ptr._n === 1) G.tap = { x: e.clientX, y: e.clientY, t: performance.now(), mv: 0 }; else { if (G.tap) G.tap.mv = 99; var p = gPtrPts(); pinch = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), ang: Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x) }; }
  });
  cv.addEventListener('pointermove', function (e) {
    var o = G.ptr[e.pointerId]; if (!o) return; var dx = e.clientX - o.x, dy = e.clientY - o.y, c = G.cam, r = cv.getBoundingClientRect(); o.x = e.clientX; o.y = e.clientY; G.inter = performance.now();
    if (G.tap) G.tap.mv += Math.abs(dx) + Math.abs(dy);
    if (G.ptr._n === 1) {
      var k = c.a * 2 * G_TV / r.height, ch = Math.cos(c.h), sh = Math.sin(c.h), de = -dx * k * ch + dy * k * sh, dn = dx * k * sh + dy * k * ch;
      var dlat = dn, dlon = de / Math.max(.05, Math.cos(c.lat)); c.lat += dlat; c.lon += dlon; G.vel = { dlat: dlat / 16, dlon: dlon / 16, t: performance.now() }; gClamp(); G.dirty = true;
    } else if (G.ptr._n === 2 && pinch) {
      var p = gPtrPts(), d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), an = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x); if (pinch.d > 5 && d > 5) c.a *= pinch.d / d; var da = an - pinch.ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; c.h -= da; pinch.d = d; pinch.ang = an; gClamp(); G.dirty = true;
    }
    gDirty();
  });
  var up = function (e) {
    if (!G.ptr[e.pointerId]) return; delete G.ptr[e.pointerId]; G.ptr._n--; pinch = null; var tp = G.tap;
    if (G.ptr._n === 0 && tp && tp.mv < 10 && performance.now() - tp.t < 350) {   // chạm: bay tới điểm; chạm đúp: phóng to
      var rc = cv.getBoundingClientRect(), pk = G.r.pick(e.clientX - rc.left, e.clientY - rc.top); G.vel = null;
      if (pk) { var dbl = G.lastTap && performance.now() - G.lastTap < 320 && Math.hypot(G.lastTapX - e.clientX, G.lastTapY - e.clientY) < 30; G.mark = pk; $('gSub').textContent = edNumFmt(pk.lat / G_D2R, 5) + ', ' + edNumFmt(pk.lon / G_D2R, 5); gFly({ lat: pk.lat, lon: pk.lon, a: dbl ? Math.max(1.5e-5, G.cam.a * .3) : G.cam.a }, dbl ? 900 : 700); }
      G.lastTap = performance.now(); G.lastTapX = e.clientX; G.lastTapY = e.clientY;
    }
    if (G.ptr._n === 1) { var p = gPtrPts()[0]; G.vel = null; }
    if (G.ptr._n === 0 && G.vel && performance.now() - G.inter > 90) G.vel = null;
    gDirty();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', function (e) { e.preventDefault(); G.cam.a *= Math.exp(e.deltaY * .0015); G.anim = null; G.inter = performance.now(); gClamp(); gDirty(); }, { passive: false });
  $('gBack').onclick = function () { gClose(false); };
  $('gMap').onclick = function () { gClose(true); };
  $('gComp').onclick = function () { gFly({ lat: G.cam.lat, lon: G.cam.lon, a: G.cam.a, h: 0, p: 0 }, 600); };
  $('gTiltU').onclick = function () { if (G.cam.a > 1.2) { toast('Phóng to gần mặt đất để nghiêng góc nhìn'); return; } gFly({ lat: G.cam.lat, lon: G.cam.lon, a: G.cam.a, p: Math.min(1.2, G.cam.p + 15 * G_D2R) }, 400); };
  $('gTiltD').onclick = function () { gFly({ lat: G.cam.lat, lon: G.cam.lon, a: G.cam.a, p: Math.max(0, G.cam.p - 15 * G_D2R) }, 400); };
  $('gLocB').onclick = function () { if (!me) { toast('Đang lấy vị trí GPS…'); $('bLoc').click(); setTimeout(function () { if (me && G.on) gFly({ lat: me.lat * G_D2R, lon: me.lon * G_D2R, a: 2e-4, h: 0, p: 0 }, 2000); }, 2500); return; } gFly({ lat: me.lat * G_D2R, lon: me.lon * G_D2R, a: 2e-4, h: 0, p: 0 }, 2000); };
  $('gHomeB').onclick = function () { if (G.home) gFly({ lat: G.home.lat, lon: G.home.lon, a: 1.2e-3, h: 0, p: 0 }, 2000); };
  $('gSrcB').onclick = function () { G_SRC = G_SRC === 'sat' ? 'osm' : G_SRC === 'osm' ? 'none' : 'sat'; try { localStorage.setItem('gpmb.gsrc', G_SRC); } catch (e) { } gSrcLabel(); toast(G_SRC === 'sat' ? 'Ảnh vệ tinh' : G_SRC === 'osm' ? 'Bản đồ đường phố' : 'Nền mặc định (không tải ảnh)'); gDirty(); };
  window.addEventListener('resize', function () { if (G.on) gDirty(); });
})();
$('bGlobe').onclick = gOpen; $('mGlobe').onclick = function () { $('menu').classList.add('hide'); gOpen(); };

// ---- màn hình khởi động: quả địa cầu tự xoay + logo
(function () {
  var sp = $('splash'); if (!sp) return; var seen = false; try { seen = sessionStorage.getItem('gpmb.splash') === '1'; sessionStorage.setItem('gpmb.splash', '1'); } catch (e) { }
  if (seen) { sp.remove(); return; }
  var r = gMkRender($('spcv')), cam = { lat: 0.33, lon: 1.75, a: 5.4, h: 0, p: 0 }, t0 = performance.now(), run = true;
  (function tick() { if (!run) return; var t = performance.now() - t0; cam.lon = 1.75 + t * 0.00028; cam.a = 5.4 - Math.min(1.0, t / 2600); r.render(cam, .4, G_SRC); setTimeout(function () { requestAnimationFrame(tick); }, 30); })();
  setTimeout(function () { sp.classList.add('out'); setTimeout(function () { run = false; sp.remove(); }, 700); }, 2600);
})();

// ================================================================ ĐIỀU KHIỂN BẰNG GIỌNG NÓI (v64)
// Kiến trúc: micro → nhận dạng (Web Speech API của trình duyệt) → bộ phân tích lệnh theo luật (chạy ngay trên máy, không AI/LLM, không server)
// → hành động trên chính các hàm của app. Lệnh GHI dữ liệu luôn hỏi xác nhận; có nhật ký/hoàn tác. Không gửi dữ liệu hộ dân đi đâu.
var VSR = window.SpeechRecognition || window.webkitSpeechRecognition;
var vo = { rec: null, on: false, hands: false, speak: true, pend: null, open: false, lastAlt: [] };
try { var _vo = JSON.parse(localStorage.getItem('gpmb.voice') || 'null'); if (_vo) { vo.hands = !!_vo.hands; vo.speak = _vo.speak !== false; } } catch (e) { }
function voSave() { try { localStorage.setItem('gpmb.voice', JSON.stringify({ hands: vo.hands, speak: vo.speak })); } catch (e) { } }

// --- số tiếng Việt: "một trăm hai mươi lăm" -> 125, "một hai năm" -> 125
var VD = { khong: 0, mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9 };
function voWords(tk) {
  var tot = 0, cur = 0, pend = null;
  tk.forEach(function (t) {
    if (VD[t] != null) pend = VD[t];
    else if (t === 'tram') { cur += (pend == null ? 1 : pend) * 100; pend = null; }
    else if (t === 'muoi') { cur += (pend == null ? 1 : pend) * 10; pend = null; }
    else if (t === 'nghin' || t === 'ngan') { tot += ((cur + (pend || 0)) || 1) * 1000; cur = 0; pend = null; }
  });
  return tot + cur + (pend || 0);
}
function voNums(s) {   // s đã bỏ dấu: đổi cụm chữ số thành chữ số Ả Rập (chỉ khi chắc là số: cụm >= 2 từ, hoặc đứng sau "thửa / tờ / số")
  var tk = s.split(' '), out = [], i = 0, isN = function (t) { return VD[t] != null || t === 'tram' || t === 'muoi' || t === 'nghin' || t === 'ngan' || t === 'linh' || t === 'le'; };
  while (i < tk.length) {
    if (!isN(tk[i])) { out.push(tk[i]); i++; continue; }
    var j = i; while (j < tk.length && isN(tk[j])) j++;
    var run = tk.slice(i, j), prev = out[out.length - 1] || '';
    if (run.length < 2 && !/^(thua|to|so)$/.test(prev) && !/^\d+$/.test(prev)) { out.push(tk[i]); i++; continue; }
    var big = run.some(function (t) { return t === 'tram' || t === 'muoi' || t === 'nghin' || t === 'ngan'; });
    if (big) out.push(String(voWords(run))); else out.push(run.map(function (t) { return t === 'linh' || t === 'le' ? '0' : VD[t]; }).join(''));
    i = j;
  }
  return out.join(' ');
}
function voNorm(raw) {   // chuẩn hoá câu nói: bỏ dấu, bỏ dấu câu, sửa lỗi nhận dạng hay gặp
  var s = ' ' + norm(raw).replace(/[.,;:!?"'()]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  s = s.replace(/ thua so /g, ' thua ').replace(/ (thoa|thuaa|thuat) /g, ' thua ').replace(/ to so /g, ' to ').replace(/ do (?=\d)/g, ' to ');
  s = s.replace(/ kiem ki /g, ' kiem ke ').replace(/ chi cha /g, ' chi tra ').replace(/ ban dao /g, ' ban giao ').replace(/ hop zan /g, ' hop dan ');
  return voNums(s.trim());
}
var VST = [['chua kiem ke', 0], ['da kiem ke', 1], ['kiem ke', 1], ['hop dan', 2], ['chi tra', 3], ['ban giao', 4]];
function voStatus(s) { for (var i = 0; i < VST.length; i++) if (s.indexOf(VST[i][0]) >= 0) return VST[i][1]; return -1; }
function voTitleless(s) { return s.replace(/\b(chu ho|chu su dung|ho gia dinh|ho|ong|ba|anh|chi|co|chu|nha|gia dinh)\b/g, ' ').replace(/\s+/g, ' ').trim(); }

// --- tìm thửa
function voFindParcels(num, to) {
  if (!pkg) return [];
  var n = norm(num).replace(/\s+/g, '');
  return pkg.parcels.filter(function (p) { return norm(String(p.thua || p.id)).replace(/\s+/g, '') === n && (!to || String(p.to) === String(to)); });
}
function voCenter() { if (me) return merc(me.lon, me.lat); return [view.cx, view.cy]; }
function voNearest(st, skip) {
  if (!pkg) return null; var c = voCenter(), best = null, bd = 1e30;
  pkg.parcels.forEach(function (p) { if (p === skip || (st >= 0 && stOf(p) !== st)) return; var dx = p.c[0] - c[0], dy = p.c[1] - c[1], d = dx * dx + dy * dy; if (d < bd) { bd = d; best = p; } });
  return best ? { p: best, d: Math.sqrt(bd) / 1.07 } : null;
}
function voInfoText(p) {
  var s = stOf(p), t = 'Thửa ' + (p.thua || p.id) + (p.to ? ', tờ ' + p.to : '') + '. ' + (ownerOf(p) ? 'Chủ ' + ownerOf(p) + '. ' : '') + 'Diện tích nhãn ' + f1(p.dtNhan) + ' mét vuông, thu hồi ' + f1(p.dtThuHoi) + ', còn lại ' + f1(p.dtConLai) + '. Trạng thái: ' + ST[s] + '.';
  return t;
}
function voStats(only) {
  if (!pkg) return 'Chưa có dữ liệu thửa.';
  var cnt = [0, 0, 0, 0, 0], thu = [0, 0, 0, 0, 0], tot = 0, tt = 0;
  pkg.parcels.forEach(function (p) { var s = stOf(p); cnt[s]++; thu[s] += +p.dtThuHoi || 0; tot++; tt += +p.dtThuHoi || 0; });
  if (only >= 0) return cnt[only] + ' thửa ' + ST[only].toLowerCase() + ' trên tổng ' + tot + ' thửa, diện tích thu hồi ' + f1(thu[only]) + ' mét vuông.';
  return 'Tổng ' + tot + ' thửa, thu hồi ' + f1(tt) + ' mét vuông. ' + ST.map(function (n, i) { return n.toLowerCase() + ' ' + cnt[i]; }).join(', ') + '.';
}

// --- hàm trả lời: panel + đọc
function voSay(msg, speak) {
  $('vRes').textContent = msg; $('vRes').classList.remove('err');
  if (speak !== false && vo.speak && window.speechSynthesis) {
    try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(msg); u.lang = 'vi-VN'; u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { }
  }
}
function voErr(msg) { $('vRes').textContent = msg; $('vRes').classList.add('err'); }
function voList(title, items) {   // items: [{label, fn}]
  var box = $('vList'); box.innerHTML = '<small>' + esc(title) + '</small>';
  items.slice(0, 8).forEach(function (it) { var b = document.createElement('button'); b.textContent = it.label; b.onclick = function () { box.innerHTML = ''; it.fn(); }; box.appendChild(b); });
}
function voConfirm(text, fn) {
  vo.pend = { text: text, fn: fn }; var box = $('vList'); box.innerHTML = '<small>Xác nhận? Nói “đồng ý” hoặc “hủy”</small>';
  var y = document.createElement('button'); y.className = 'pri'; y.textContent = '✓ Đồng ý'; y.onclick = function () { voYes(); };
  var n = document.createElement('button'); n.textContent = '✕ Hủy'; n.onclick = function () { voNo(); };
  box.appendChild(y); box.appendChild(n); voSay(text + ' Đồng ý không?');
}
function voYes() { var p = vo.pend; vo.pend = null; $('vList').innerHTML = ''; if (p) { p.fn(); } else voErr('Không có thao tác nào đang chờ.'); }
function voNo() { if (vo.pend) { vo.pend = null; $('vList').innerHTML = ''; voSay('Đã hủy.', false); } else voErr('Không có thao tác nào đang chờ.'); }
function voPick(list, label) {
  if (!list.length) return false;
  if (list.length === 1) { select(list[0], true); return list[0]; }
  voList(label || 'Có nhiều kết quả, chọn một:', list.map(function (p) { return { label: 'Thửa ' + (p.thua || p.id) + (p.to ? ' · tờ ' + p.to : '') + ' · ' + (ownerOf(p) || '?') + ' · ' + ST[stOf(p)], fn: function () { select(p, true); voSay('Đã mở thửa ' + (p.thua || p.id) + '.', false); } }; }));
  voSay('Có ' + list.length + ' kết quả, hãy chọn một thửa trong danh sách.', false); return true;
}
function voSetStatus(p, s) {
  voConfirm('Đặt thửa ' + (p.thua || p.id) + (p.to ? ' tờ ' + p.to : '') + ' sang trạng thái “' + ST[s] + '”.', function () {
    setEdit(p, { status: s }); if (sel === p) showSheet(); voSay('Đã đặt thửa ' + (p.thua || p.id) + ' là ' + ST[s].toLowerCase() + '. Nói “hoàn tác” để quay lại.', true);
  });
}

// --- bộ phân tích lệnh: trả về hàm thực thi (hoặc null nếu không hiểu)
function voParse(raw, rawFull) {
  var s = voNorm(raw), m, st = voStatus(s), num = null, to = null;
  if (!s) return null;
  if (m = s.match(/\bthua (?:dat )?(\d+(?: \d+)*)(?: ?([a-z])\b)?/)) { num = m[1].replace(/ /g, '') + (m[2] && m[2] !== 't' ? m[2] : ''); }
  if (m = s.match(/\bto (?:ban do )?(?:so )?(\d+)/)) to = m[1];
  var has = function (re) { return re.test(s); };
  // 1. xác nhận / huỷ
  if (has(/^(dong y|xac nhan|ok|oke|co|vang|u|chuan|duoc|thuc hien)$/)) return function () { voYes(); };
  if (has(/^(huy|khong|thoi|bo qua|dung|khong dong y|khong can)$/)) return function () { voNo(); };
  // 2. trợ giúp, đóng
  if (has(/^(quan ly lop|mo lop|bang lop|layer|cac lop)$/)) return function () { voClose(); layerMgr(); };
  if (m = s.match(/^(bat|hien|tat|an) lop (.+)$/)) { var lon = /^(bat|hien)$/.test(m[1]), lnm = m[2].trim(); return function () { var f = layers.filter(function (l) { return norm(l.n) === lnm || norm(l.n).indexOf(lnm) >= 0; })[0]; if (!f) { voErr('Không thấy lớp “' + lnm + '”'); return; } f.on = lon; lyTouch(); voSay((lon ? 'Đã bật lớp ' : 'Đã tắt lớp ') + f.n); }; }
  if (has(/^(sua ban ve|chinh sua ban ve|mo che do sua)$/)) return function () { voClose(); edStart(); };
  if (has(/\bve nha\b/)) return function () { voClose(); toolStart('house'); };
  if (has(/^(tro giup|huong dan|lenh|cac lenh|help|lam duoc gi)$/)) return function () { vHelp(true); voSay('Mời xem danh sách lệnh mẫu trên màn hình.', true); };
  if (has(/^(thoat|ket thuc|tat mic|tat giong noi|dong giong noi)$/)) return function () { voClose(); };
  if (has(/^(dong|an|tat) (bang|thong tin|thua|bang thong tin|tab)$|^dong$/)) return function () { sel = null; selPin = null; hideSheet(); draw(); voSay('Đã đóng.', false); };
  // 3. hoàn tác
  if (has(/^(hoan tac|quay lai|undo|huy thay doi)( lan cuoi| thay doi cuoi)?$/)) return function () {
    var x = hist[0]; if (!x) { voErr('Chưa có thay đổi nào để hoàn tác.'); return; } var p = byId[x.pid]; if (!p) { voErr('Không tìm thấy thửa của thay đổi gần nhất.'); return; }
    voConfirm('Hoàn tác thay đổi gần nhất: thửa ' + x.thua + ', ' + (FLD[x.k] || x.k) + '.', function () { var o = {}; o[x.k] = x.o; setEdit(p, o, true); hist.splice(0, 1); kvSet('hist', hist); if (sel === p) showSheet(); voSay('Đã hoàn tác.', false); });
  };
  // 4. ghi chú (giữ nguyên chữ có dấu)
  var rt = (rawFull || raw).trim().split(/\s+/), nt = rt.map(function (x) { return norm(x).replace(/[:,.;]/g, ''); }), k = 0;
  if (nt[0] === 'them' && nt[1] === 'ghi' && nt[2] === 'chu') k = 3; else if (nt[0] === 'ghi' && nt[1] === 'chu') k = 2; else if (nt[0] === 'ghi' && nt.length > 2 && nt[1] !== 'nhan') k = 1;
  if (k && nt.length > k) {
    var txt = rt.slice(k).join(' ').replace(/^[:：,]\s*/, '').replace(/^(la|rang)\s+/i, '').trim(); txt = txt.charAt(0).toUpperCase() + txt.slice(1);
    return function () {
      var p = sel || (num && voFindParcels(num, to)[0]); if (!p) { voErr('Hãy chọn một thửa trước khi ghi chú.'); return; }
      voConfirm('Thêm ghi chú vào thửa ' + (p.thua || p.id) + ': “' + txt + '”.', function () { var old = noteOf(p); setEdit(p, { note: old ? old + '\n' + txt : txt }); if (sel === p) showSheet(); voSay('Đã lưu ghi chú.', false); });
    };
  }
  // 5. ghim vướng mắc / ghim / chỉ đường / định vị
  if (has(/^(mo |xem |hien )?(danh sach )?(cac )?ghim( vuong mac)?$/) && has(/danh sach|xem|mo|hien|^cac/)) return function () { $('mPins').onclick(); voSay('Danh sách ghim vướng mắc.', false); };
  if (has(/\b(ghim|them diem|danh dau) (diem )?vuong mac\b|^ghim( o day| tai day)?$/)) return function () { pinDialog(sel); voSay('Mở hộp ghim vướng mắc.', false); };
  if (has(/\b(chi duong|dan duong|dan toi|di toi do|di den thua)\b/) && !num) return function () { if (!sel) { voErr('Hãy chọn một thửa trước, rồi nói “chỉ đường”.'); return; } var ll = unmerc(sel.c[0], sel.c[1]); window.open('https://maps.apple.com/?daddr=' + ll[1] + ',' + ll[0] + '&dirflg=d', '_blank'); voSay('Mở chỉ đường tới thửa ' + (sel.thua || sel.id) + '.', false); };
  if (has(/\b(vi tri cua toi|toi dang o dau|dinh vi|bat gps|ve cho toi|ve vi tri)\b/)) return function () { $('bLoc').onclick(); voSay('Đang định vị.', false); };
  // 6. thống kê
  if (has(/\b(thong ke|tong hop|bao cao|tien do|tinh hinh)\b/) || (has(/\bbao nhieu\b/) && has(/\bthua\b/) && !num)) return function () { voSay(voStats(st), true); };
  // 7. bộ lọc theo trạng thái
  var fs = st, fx = has(/^(chi hien|chi xem|loc|chi hien thi)\b/), fshow = has(/^(hien|bat|bo an|xem)\b/), fhide = has(/^(an|tat|bo)\b/);
  if (has(/^(hien|xem|bo loc|xoa loc|reset loc)( lai)? (tat ca|het|moi thu|toan bo cac thua)( cac)?( thua)?$|^(bo loc|xoa loc)$/)) return function () { filt = [true, true, true, true, true]; chips(); draw(); voSay('Hiện tất cả các thửa.', false); };
  if (fs >= 0 && !num && (fx || fshow || fhide)) return function () {
    if (fx) { filt = [false, false, false, false, false]; filt[fs] = true; } else filt[fs] = !fhide;
    chips(); draw(); var c = 0; pkg && pkg.parcels.forEach(function (p) { if (stOf(p) === fs) c++; });
    voSay((fx ? 'Chỉ hiện ' : fhide ? 'Ẩn ' : 'Hiện ') + ST[fs].toLowerCase() + (fx || !fhide ? ': ' + c + ' thửa.' : '.'), false);
  };
  // 8. đổi trạng thái thửa: "đánh dấu [thửa N] đã bàn giao" hoặc "thửa N đã bàn giao"
  if (fs >= 0 && (num || has(/^(danh dau|chuyen|dat|cap nhat|ghi nhan|xac nhan|doi|chinh)\b/))) {
    if (has(/\bchua (hop dan|chi tra|ban giao)\b/)) return function () { voErr('Không có trạng thái “chưa họp dân / chưa chi trả / chưa bàn giao”. Dùng “chưa kiểm kê” để đưa về ban đầu.'); };
    return function () {
      var p = null;
      if (num) { var l = voFindParcels(num, to); if (l.length > 1) { voList('Thửa ' + num + ' có ở nhiều tờ, chọn:', l.map(function (q) { return { label: 'Thửa ' + (q.thua || q.id) + ' · tờ ' + q.to + ' · ' + (ownerOf(q) || '?'), fn: function () { voSetStatus(q, fs); } }; })); voSay('Thửa ' + num + ' có ở ' + l.length + ' tờ. Chọn đúng tờ.', false); return; } p = l[0]; if (!p) { voErr('Không thấy thửa ' + num + (to ? ' tờ ' + to : '') + '.'); return; } }
      else p = sel;
      if (!p) { voErr('Chưa chọn thửa. Nói “thửa 125” trước, hoặc “đánh dấu thửa 125 đã kiểm kê”.'); return; }
      voSetStatus(p, fs);
    };
  }
  // 9. thửa gần nhất / tiếp theo
  if (has(/\bthua\b/) && has(/\b(gan nhat|gan day|gan toi|ke ben|ke tiep|tiep theo|tiep)\b/) && !num) return function () {
    var want = st >= 0 ? st : (has(/tiep|ke tiep/) ? 0 : -1), r = voNearest(want, sel);
    if (!r) { voErr('Không có thửa phù hợp.'); return; } select(r.p, true);
    voSay('Thửa ' + (r.p.thua || r.p.id) + (r.p.to ? ' tờ ' + r.p.to : '') + ', cách khoảng ' + Math.round(r.d) + ' mét, ' + ST[stOf(r.p)].toLowerCase() + '.', true);
  };
  // 10. tìm chủ hộ
  if (m = s.match(/^(?:tim|tra cuu|mo|xem|tim kiem|cho toi biet)\s+(?:thong tin\s+)?(?:chu ho|chu su dung|chu|ho gia dinh|ho|ong|ba|anh|chi|co)\s+(.+)$/)) {
    var q = voTitleless(m[1]).split(' ').filter(Boolean);
    if (q.length) return function () {
      if (!pkg) { voErr('Chưa có dữ liệu thửa.'); return; }
      var r = pkg.parcels.filter(function (p) { var o = norm(ownerOf(p)); return q.every(function (t) { return o.indexOf(t) >= 0; }); });
      if (!r.length) { voErr('Không thấy chủ hộ “' + q.join(' ') + '”.'); return; }
      var one = voPick(r, 'Có ' + r.length + ' hộ trùng, chọn một:'); if (one && one !== true) voSay('Thửa ' + (one.thua || one.id) + (one.to ? ' tờ ' + one.to : '') + ', chủ ' + ownerOf(one) + '.', true);
    };
  }
  // 11. tìm / mở thửa số N (tờ M); kèm "đọc / thu hồi / diện tích / chủ" thì đọc luôn thông tin
  if (num) {
    var rd = has(/\b(doc|cho biet|dien tich|thu hoi|con lai|chu|noi|thong tin)\b/);
    return function () {
      var l = voFindParcels(num, to); if (!l.length) { voErr('Không thấy thửa ' + num + (to ? ' tờ ' + to : '') + '.'); return; }
      var one = voPick(l, 'Thửa ' + num + ' có ở ' + l.length + ' tờ, chọn:'); if (one && one !== true) voSay(rd ? voInfoText(one) : 'Đã mở thửa ' + (one.thua || one.id) + (one.to ? ' tờ ' + one.to : '') + '.', rd);
    };
  }
  // 12. thông tin thửa đang chọn
  if (has(/\b(doc|cho biet|noi|thong tin|dien tich|thu hoi|con lai|chu ho|chu la ai|trang thai)\b/) && !has(/^(hien|an|tat)\b/)) return function () {
    if (!sel) { voErr('Chưa chọn thửa. Nói “thửa 125 tờ 3” để chọn.'); return; }
    if (has(/\bthu hoi\b/)) voSay('Thửa ' + (sel.thua || sel.id) + ' thu hồi ' + f1(sel.dtThuHoi) + ' mét vuông, còn lại ' + f1(sel.dtConLai) + '.', true);
    else if (has(/\bchu\b/)) voSay('Chủ ' + (ownerOf(sel) || 'chưa rõ') + '.', true);
    else voSay(voInfoText(sel), true);
  };
  // 13. bản đồ: zoom, toàn cảnh, nền, lớp
  if (has(/\b(phong to|zoom in|zum|lai gan|gan hon|to hon)\b/)) return function () { view.s *= 2; draw(); voSay('Phóng to.', false); };
  if (has(/\b(thu nho|zoom out|xa ra|xa hon|ra xa)\b/)) return function () { view.s /= 2; draw(); voSay('Thu nhỏ.', false); };
  if (has(/\b(toan bo|toan canh|xem het|ve ban dau|vua khung|tat ca khu vuc|fit)\b/) && !has(/ranh|nha/)) return function () { sel = null; hideSheet(); fit(); voSay('Xem toàn bộ khu vực.', false); };
  if (has(/\bnen\b|\bban do\b|\bve tinh\b/) && !has(/ranh|thu hoi/)) {
    if (has(/\b(bo|tat|an|khong|xoa)\b.*\b(nen)\b|\bnen (trang|trong)\b|^khong nen$/)) return function () { base = 'none'; voBase(); };
    if (has(/\b(osm|open street|duong pho|ban do duong|ban do thuong)\b/)) return function () { base = 'osm'; voBase(); };
    if (has(/\b(ve tinh|anh|anh ve tinh)\b/)) return function () { base = 'sat'; voBase(); };
  }
  if (has(/\branh thu hoi\b|\bthu hoi\b/) && has(/^(hien|bat|mo|xem|an|tat|bo|dong)\b/)) { var on = has(/^(hien|bat|mo|xem)\b/); return function () { cutMode = on ? 'on' : 'off'; draw(); voSay((on ? 'Hiện' : 'Ẩn') + ' ranh thu hồi.', false); }; }
  if (has(/\b(nha|cong trinh|nha cua)\b/) && has(/^(hien|bat|mo|xem|an|tat|bo|dong)\b/)) { var on2 = has(/^(hien|bat|mo|xem)\b/); return function () { if (!blds.length) { voErr('Chưa nạp dữ liệu nhà (Menu → Nhà trên bản vẽ).'); return; } bldOn = on2; draw(); voSay((on2 ? 'Hiện' : 'Ẩn') + ' lớp nhà.', false); }; }
  // 14. so sánh ảnh theo thời gian
  if (has(/\b(so sanh)\b.*\b(anh|ve tinh|thoi diem|truoc sau)\b|\banh cu\b/)) return function () { cmpStart(); voSay('Mở so sánh ảnh.', false); };
  if (has(/\b(dong|tat|thoat|ket thuc)\b.*\bso sanh\b/)) return function () { cmpStop(); voSay('Đã đóng so sánh.', false); };
  if (has(/\b(mo|vao)\b.*\bmenu\b|^menu$/)) return function () { $('menu').classList.remove('hide'); voClose(); };
  return null;
}
function voBase() { localStorage.setItem('gpmb.base', base); tiles = {}; tileN = 0; draw(); voSay('Nền: ' + (base === 'sat' ? 'ảnh vệ tinh' : base === 'osm' ? 'bản đồ đường phố' : 'không nền') + '.', false); }

// --- chạy một câu lệnh (từ giọng nói hoặc gõ)
function voRun(alts, typed) {
  alts = (alts || []).filter(Boolean); if (!alts.length) return;
  $('vHeard').textContent = '“' + alts[0] + '”'; $('vList').innerHTML = ''; var fn = null, i;
  if (vo.pend) { var t = voNorm(alts[0]); if (/^(dong y|xac nhan|ok|oke|co|vang|u|chuan|duoc|thuc hien)$/.test(t)) { voYes(); return; } if (/^(huy|khong|thoi|bo qua|dung|khong dong y|khong can)$/.test(t)) { voNo(); return; } vo.pend = null; }
  for (i = 0; i < alts.length && !fn; i++) { try { fn = voParse(alts[i], alts[i]); } catch (e) { fn = null; } }
  if (!fn) { voErr('Chưa hiểu lệnh. Thử: “thửa 125 tờ 3”, “thống kê”, “đánh dấu thửa 125 đã kiểm kê”… (bấm ? để xem các lệnh).'); return; }
  try { fn(); } catch (e) { voErr('Lỗi khi thực hiện lệnh: ' + e.message); }
}

// --- nhận dạng giọng nói
function voMic() {
  if (vo.on) { voStop(); return; }
  if (!VSR) { voErr('Trình duyệt này không có nhận dạng giọng nói. Hãy gõ lệnh vào ô bên dưới, hoặc bấm biểu tượng micro trên bàn phím iPhone để đọc.'); $('vTxt').focus(); return; }
  try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { }
  var r = new VSR(); r.lang = 'vi-VN'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 4; vo.rec = r; var got = false, fatal = false;
  r.onstart = function () { vo.on = true; $('vMic').classList.add('rec'); $('bVoice').classList.add('on'); $('vHeard').textContent = 'Đang nghe…'; };
  r.onresult = function (ev) {
    var res = ev.results[ev.results.length - 1], alts = []; for (var i = 0; i < res.length; i++) alts.push(res[i].transcript);
    if (!res.isFinal) { $('vHeard').textContent = '“' + alts[0] + '…”'; return; }
    got = true; vo.lastAlt = alts; voRun(alts);
  };
  r.onerror = function (ev) {
    var e = ev.error; if (e === 'no-speech' || e === 'aborted') return; fatal = true;
    var inApp = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    voErr(e === 'not-allowed' || e === 'service-not-allowed' ? 'Chưa được phép dùng micro / nhận dạng giọng nói' + (inApp ? ' trong ứng dụng đã thêm vào Màn hình chính. Hãy thử mở app bằng Safari, hoặc dùng ô gõ lệnh + micro trên bàn phím.' : '. Vào Cài đặt > Safari > Micro, và Cài đặt > Cài đặt chung > Bàn phím > Bật Đọc chính tả.') :
          e === 'network' ? 'Nhận dạng giọng nói cần có mạng (dữ liệu âm thanh được xử lý bởi dịch vụ của Apple/Google). Hãy dùng ô gõ lệnh khi mất mạng.' :
          e === 'language-not-supported' ? 'Thiết bị chưa hỗ trợ tiếng Việt cho nhận dạng giọng nói.' : 'Lỗi nhận dạng giọng nói: ' + e);
  };
  r.onend = function () {
    vo.on = false; $('vMic').classList.remove('rec'); $('bVoice').classList.remove('on');
    if (vo.hands && vo.open && !fatal && !vo.pendStop) setTimeout(function () { if (vo.hands && vo.open && !vo.on) voMic(); }, got ? 1800 : 250);
    else if (!got && !fatal) $('vHeard').textContent = 'Không nghe thấy gì. Bấm micro để nói lại.';
    vo.pendStop = false;
  };
  try { r.start(); } catch (e) { voErr('Không bật được micro: ' + e.message); }
}
function voStop() { vo.pendStop = true; try { vo.rec && vo.rec.stop(); } catch (e) { } }
function voOpen() { vo.open = true; $('vp').classList.remove('hide'); document.body.classList.add('vp'); }
function voClose() { vo.open = false; voStop(); try { speechSynthesis.cancel(); } catch (e) { } $('vp').classList.add('hide'); document.body.classList.remove('vp'); }
function vHelp(show) {
  var h = $('vHelp'); if (show === undefined) show = h.classList.contains('hide'); h.classList.toggle('hide', !show); if (!show) return;
  var ex = [['Tìm', ['thửa 125 tờ 3', 'tìm hộ ông Nguyễn Văn A', 'thửa chưa kiểm kê gần nhất', 'thửa tiếp theo']],
    ['Cập nhật (có xác nhận)', ['đánh dấu thửa 125 đã kiểm kê', 'đã họp dân', 'đã chi trả', 'đã bàn giao', 'ghi chú: chủ nhà vắng', 'hoàn tác']],
    ['Thông tin', ['thống kê', 'bao nhiêu thửa chưa kiểm kê', 'đọc thông tin', 'diện tích thu hồi']],
    ['Bản đồ', ['phóng to', 'thu nhỏ', 'xem toàn bộ', 'vị trí của tôi', 'chỉ đường', 'nền vệ tinh', 'nền đường phố', 'ẩn ranh thu hồi', 'hiện nhà', 'so sánh ảnh']],
    ['Lọc', ['chỉ hiện chưa kiểm kê', 'ẩn đã bàn giao', 'hiện tất cả']], ['Khác', ['quản lý lớp', 'tắt lớp <tên>', 'vẽ nhà', 'ghim vướng mắc', 'danh sách ghim', 'đóng']]];
  h.innerHTML = ex.map(function (g) { return '<div><b>' + g[0] + '</b>' + g[1].map(function (t) { return '<span class="vx">' + esc(t) + '</span>'; }).join('') + '</div>'; }).join('') + '<small>Bấm vào một câu để chạy thử. Nói rõ số thửa / số tờ. Lệnh ghi dữ liệu luôn hỏi “đồng ý không?”.</small>';
  Array.prototype.forEach.call(h.querySelectorAll('.vx'), function (b) { b.onclick = function () { voRun([b.textContent]); }; });
}
$('bVoice').onclick = function () { if (!vo.open) { voOpen(); if (VSR) voMic(); else { voErr('Trình duyệt này không có nhận dạng giọng nói. Hãy gõ lệnh, hoặc dùng micro trên bàn phím iPhone.'); } } else voClose(); };
$('vMic').onclick = voMic;
$('vX').onclick = voClose;
$('vQ').onclick = function () { vHelp(); };
$('vSend').onclick = function () { var t = $('vTxt').value.trim(); if (!t) return; $('vTxt').value = ''; voRun([t], true); };
$('vTxt').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('vSend').onclick(); } };
$('vSpk').checked = vo.speak; $('vSpk').onchange = function () { vo.speak = this.checked; voSave(); if (!this.checked) try { speechSynthesis.cancel(); } catch (e) { } };
$('vHf').checked = vo.hands; $('vHf').onchange = function () { vo.hands = this.checked; voSave(); if (this.checked && vo.open && !vo.on) voMic(); };
if (!VSR) $('vMic').classList.add('na');


syncBoot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { });
})();
