/* =====================================================================
 * KURYE HARİTASI  (Süreçte ↔ Tamamlanan arasındaki sayfa)
 *  - Yandex Maps JS API v3 (vektör harita, eğim + dönüş) — Java tarafına kütüphane eklemek gerekmez
 *  - Yüksek doğruluklu konum + Kalman filtresi + tahmin (dead-reckoning)
 *    + rotaya yapışma + 60fps yumuşatma  => "yağ gibi" akan konum noktası
 *  - Kuryenin üzerindeki siparişler TOPLAM YOLU EN KISA olacak sırada gezilir, tek rota çizilir
 *  - Rotadan 10 m sapınca otomatik yeniden rota
 *  - Duraklarda müşteri adı + sipariş no, dokununca adres detayı
 *
 *  Ayarlar window.KV_MAP_CONFIG ile değiştirilebilir (stil, rota sunucusu, eşikler).
 * ===================================================================== */
(function () {
  "use strict";

  var CFG = {
    // ===== YANDEX =====
    // developer.tech.yandex.com → "JavaScript API ve HTTP Geocoder" tipinde anahtar oluşturun ve buraya yazın.
    // (Native MapKit anahtarı DEĞİL. "HTTP Referer" kısıtını boş bırakın; file:// sayfası referer göndermez.)
    yandexApiKey: "8df45b4c-7f93-4e5d-bb14-a66556dc6277",
    apiUrl: "https://api-maps.yandex.ru/v3/",
    lang: "tr_TR",           // harita yazıları Türkçe
    // Eski koddaki tüm zoom değerleri MapLibre ölçeğindeydi (512 px dünya). Yandex 256 px dünya kullanır,
    // aynı görüntü için +1 eklenir. Kamera davranışı (17.6, 17.1 ... zoomları) bu sayede birebir korunur.
    zoomOffset: 1,
    // Dönüş yönü ters çıkarsa (harita sağa dönerken sola dönüyorsa) -1 yapın.
    azimuthSign: -1,
    libTimeoutMs: 15000,
    debug: false,             // haritanın üstünde küçük teşhis satırı (sorun çözülünce false yapın)
    // OSRM (halka açık demo). Kendi sunucunuz/Valhalla varsa buradan değiştirin.
    router: "https://router.project-osrm.org/route/v1/driving/",
    offRouteMeters: 10,      // rotadan bu kadar sapınca yeniden rota
    arriveMeters: 30,        // durağa bu kadar yaklaşınca "vardınız"
    maxAccuracyFix: 60,      // bundan kötü doğruluktaki konumlar (ilk hariç) yok sayılır
    startCenter: [35.2433, 38.9637], // Türkiye (konum gelene kadar)
    startZoom: 5.2
  };
  if (window.KV_MAP_CONFIG) for (var ck in window.KV_MAP_CONFIG) CFG[ck] = window.KV_MAP_CONFIG[ck];

  var PAGE_INDEX = 2;
  var ym = null, map = null, root = null, ui = {};
  var mapReady = false, started = false, visible = false, rafId = 0;
  var mode = "heading";           // free | follow | heading
  var userZoomUntil = 0;

  // ---------------------------------------------------------------- yardımcılar
  var R = 6371000, D2R = Math.PI / 180;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hav(a, b) { // metre; a,b = [lng,lat]
    var dLat = (b[1] - a[1]) * D2R, dLng = (b[0] - a[0]) * D2R;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function brg(a, b) { // derece 0..360
    var y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R);
    var x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R);
    return (Math.atan2(y, x) / D2R + 360) % 360;
  }
  function angDiff(a, b) { var d = ((b - a + 540) % 360) - 180; return d; }
  function lerpAngle(a, b, t) { return (a + angDiff(a, b) * t + 360) % 360; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fmtDist(m) { return m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(m < 10000 ? 1 : 0) + " km"; }
  function fmtDur(s) { var m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + " dk" : Math.floor(m / 60) + " sa " + (m % 60) + " dk"; }

  // Sipariş koordinatı: "lat,lng" (veya lat/lng alanları)
  function parseCoord(o) {
    var lat = o.lat != null ? o.lat : o.latitude, lng = o.lng != null ? o.lng : (o.lon != null ? o.lon : o.longitude);
    if (lat != null && lng != null && isFinite(+lat) && isFinite(+lng)) return norm(+lat, +lng);
    var m = String(o.coordinate || "").replace(",", ".").match(/-?\d+(?:\.\d+)?/g);
    var s = String(o.coordinate || "").match(/-?\d+(?:[.,]\d+)?/g);
    if (s && s.length >= 2) m = s.map(function (x) { return x.replace(",", "."); });
    if (!m || m.length < 2) return null;
    return norm(parseFloat(m[0]), parseFloat(m[1]));
  }
  function norm(a, b) {
    if (!isFinite(a) || !isFinite(b)) return null;
    if (Math.abs(a) > 90 || (a > 43 && a <= 180 && Math.abs(b) <= 43)) { var t = a; a = b; b = t; } // lng,lat gelmişse çevir
    if (Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return null;
    return [b, a]; // [lng,lat]
  }

  // Poliline üzerinde en yakın nokta (yerel düzlemsel yaklaşım)
  function nearestOnLine(p, line, startIdx) {
    var best = { d: Infinity, i: 0, t: 0, pt: null };
    var kx = Math.cos(p[1] * D2R) * 111320, ky = 110540;
    for (var i = Math.max(0, startIdx || 0); i < line.length - 1; i++) {
      var ax = (line[i][0] - p[0]) * kx, ay = (line[i][1] - p[1]) * ky;
      var bx = (line[i + 1][0] - p[0]) * kx, by = (line[i + 1][1] - p[1]) * ky;
      var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      var t = l2 ? clamp(-(ax * dx + ay * dy) / l2, 0, 1) : 0;
      var px = ax + dx * t, py = ay + dy * t, d = Math.sqrt(px * px + py * py);
      if (d < best.d) best = { d: d, i: i, t: t, pt: [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t] };
    }
    return best;
  }

  // ---------------------------------------------------------------- yükleme
  // Yandex JS API v3 klasik <script> ile yüklenir (file:// sayfasında dinamik import() kullanmıyoruz).
  // Yükleyince ymaps3.ready beklenir; sınıflar window.ymaps3 üzerinden alınır.
  var libPromise = null, libErrors = [];
  function loadLib() {
    if (window.ymaps3 && window.ymaps3.YMap) return Promise.resolve(window.ymaps3);
    if (libPromise) return libPromise;
    var key = String(CFG.yandexApiKey || "").trim();
    if (!key || /BURAYA/i.test(key)) {
      libErrors.push("Yandex API anahtarı yazılmamış (map.js → CFG.yandexApiKey)");
      libPromise = Promise.reject(new Error(libErrors[libErrors.length - 1]));
      libPromise.catch(function () { libPromise = null; });
      return libPromise;
    }
    var lang = String(CFG.lang || "tr_TR");
    var url = CFG.apiUrl + "?apikey=" + encodeURIComponent(key) + "&lang=" + encodeURIComponent(lang);
    var pageOrigin = (window.location && window.location.origin) || "origin-bilinmiyor";
    diag("<b>Yandex API bağlantısı deneniyor…</b><span>Origin: " + esc(pageOrigin)
      + " | Dil: " + esc(lang) + " | Anahtar: mevcut</span>");
    console.info("[YandexMap] API isteği başlıyor. origin=" + pageOrigin + " lang=" + lang);
    libPromise = new Promise(function (resolve, reject) {
      var done = false, s = document.createElement("script"), timer = 0;
      function fail(msg) {
        if (done) return; done = true; clearTimeout(timer);
        try { s.remove(); } catch (e) {}
        libErrors.push(msg);
        console.error("[YandexMap] " + msg + " | origin=" + pageOrigin + " | lang=" + lang);
        reject(new Error(msg));
      }
      var n = document.querySelector("script[nonce]");
      if (n && (n.nonce || n.getAttribute("nonce"))) s.setAttribute("nonce", n.nonce || n.getAttribute("nonce"));
      s.async = true;
      // Cross-origin HTTPS isteğinde yalnızca origin gönderilsin.
      s.referrerPolicy = "origin";
      s.src = url;
      s.onload = function () {
        if (done) return;
        if (!window.ymaps3 || !window.ymaps3.ready) {
          return fail("Script indirildi fakat ymaps3 global oluşmadı. Anahtar/ürün yetkisini kontrol edin.");
        }
        window.ymaps3.ready.then(function () {
          if (done) return; done = true; clearTimeout(timer);
          console.info("[YandexMap] ymaps3.ready başarılı.");
          resolve(window.ymaps3);
        }, function (e) {
          fail("ymaps3.ready reddedildi: " + (e && e.message || e));
        });
      };
      s.onerror = function () {
        fail("Yandex JS dosyası yüklenemedi. HTTP kodu WebView logunda KV_WEB_HTTP etiketiyle aranmalı; ağ hataları KV_WEB_NET. Origin="
          + pageOrigin + " | lang=" + lang);
      };
      timer = setTimeout(function () {
        fail("Yandex JS API zaman aşımı (" + CFG.libTimeoutMs + " ms). Ağ/DNS/TLS veya sunucu yanıtını KV_WEB_NET/KV_WEB_HTTP loglarından kontrol edin.");
      }, CFG.libTimeoutMs);
      document.head.appendChild(s);
    });
    libPromise.catch(function () { libPromise = null; });
    return libPromise;
  }

  // ---------------------------------------------------------------- konum durumu
  var K = null;                 // Kalman durumu {lat,lng,v,t}
  var lastK = null;             // önceki filtreli konum
  var fixInfo = { acc: 0, speed: 0, heading: null, t: 0, has: false };
  var vel = 0, velHd = 0;       // filtreli hız (m/s) ve yön
  var disp = { lat: null, lng: null, hd: 0, ready: false }; // ekranda gösterilen
  var snappedHd = null, snapInfo = null;
  var watchId = null, gpsError = "";
  var nativeStatus = "";        // Java'dan: ok | gpsoff | approx | denied | unsupported
  var lastNativeAt = 0;         // son native (gerçek GPS) konumun zamanı
  var hasNative = !!(window.Android && typeof window.Android.kvStartLocation === "function");
  function nativeFresh() { return Date.now() - lastNativeAt < 6000; }

  function pushFix(lat, lng, acc, speed, heading, ts) {
    lat = +lat; lng = +lng; acc = +acc || 20; ts = ts || Date.now();
    if (!isFinite(lat) || !isFinite(lng)) return;
    acc = Math.max(acc, 3);
    var first = !K;
    // çok kötü okuma yok sayılır — ama 15 sn'dir hiç konum gelmediyse (tünel vb.) kabul et
    if (!first && acc > CFG.maxAccuracyFix && (ts - K.t) < 15000) return;
    if (!first) {                                                         // ışınlanma filtresi
      var dtj = Math.max(0.2, (ts - K.t) / 1000), dj = hav([K.lng, K.lat], [lng, lat]);
      if (dj / dtj > 70 && acc > 15) return;
    }
    // DURUŞ KİLİDİ: GPS'in Doppler hızı ~0 ise ve yeni nokta belirsizlik dairesi içindeyse konumu sabit tut.
    // (Dururken GPS ±5–10 m "titrer"; bu titreme noktayı ve kamerayı zıplatıyordu.)
    if (!first) {
      var rawSp = (speed != null && isFinite(speed) && speed >= 0) ? +speed : null;
      var still = rawSp != null ? rawSp < 0.7 : vel === 0;
      var holdR = Math.max(acc * 1.3, 8);
      if (still && hav([K.lng, K.lat], [lng, lat]) < holdR) {
        K.t = ts; vel = 0;
        fixInfo = { acc: acc, speed: 0, heading: null, t: ts, has: true };
        gpsError = "";
        onFilteredFix(); updateStatus();
        return;
      }
    }
    if (first) { K = { lat: lat, lng: lng, v: acc * acc, t: ts }; }
    else {
      var dt = Math.max(0, (ts - K.t) / 1000);
      K.v += dt * 9;                                                      // süreç gürültüsü (3 m/s)^2
      var g = K.v / (K.v + acc * acc);
      lastK = { lat: K.lat, lng: K.lng, t: K.t };
      K.lat += g * (lat - K.lat); K.lng += g * (lng - K.lng); K.v = (1 - g) * K.v; K.t = ts;
    }
    // hız ve yön
    var sp = (speed != null && isFinite(speed) && speed >= 0) ? +speed : null;
    if (sp == null && lastK) {
      var dd = hav([lastK.lng, lastK.lat], [K.lng, K.lat]), ddt = (K.t - lastK.t) / 1000;
      if (ddt > 0.3) sp = dd / ddt;
    }
    if (sp == null) sp = 0;
    vel = vel + (sp - vel) * (first ? 1 : 0.5);
    if (vel < 0.6) vel = 0;
    var hd = (heading != null && isFinite(heading) && vel > 1.0) ? +heading : null;
    if (hd == null && lastK && vel > 1.2 && hav([lastK.lng, lastK.lat], [K.lng, K.lat]) > 2.5) hd = brg([lastK.lng, lastK.lat], [K.lng, K.lat]);
    if (hd != null) velHd = first ? hd : lerpAngle(velHd, hd, 0.6);
    fixInfo = { acc: acc, speed: vel, heading: hd, t: ts, has: true };
    gpsError = "";
    if (!disp.ready) { disp.lat = K.lat; disp.lng = K.lng; disp.hd = velHd; disp.ready = true; firstFix(); }
    onFilteredFix();
    updateStatus();
  }

  // WebView'ın kendi konumu (yedek). Native GPS geliyorsa onu kullanırız, bu sadece yedektir.
  function startWebGps() {
    if (watchId != null) return;
    if (!navigator.geolocation) { if (!nativeFresh()) { gpsError = "Bu cihazda konum desteklenmiyor"; updateStatus(); } return; }
    try {
      watchId = navigator.geolocation.watchPosition(function (p) {
        if (nativeFresh()) return;                                         // gerçek GPS varken ağ konumunu karıştırma
        var c = p.coords;
        pushFix(c.latitude, c.longitude, c.accuracy, c.speed, c.heading, p.timestamp);
      }, function (err) {
        if (nativeFresh()) return;
        gpsError = err && err.code === 1 ? "Konum izni verilmedi" : (err && err.code === 3 ? "Konum alınamıyor (zaman aşımı)" : "Konum alınamıyor");
        updateStatus();
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch (e) { gpsError = "Konum başlatılamadı"; updateStatus(); }
  }
  function startGps() {
    hasNative = !!(window.Android && typeof window.Android.kvStartLocation === "function");
    if (hasNative) {
      try { window.Android.kvStartLocation(); } catch (e) {}
      setTimeout(function () { if (!nativeFresh()) startWebGps(); }, 6000);   // native 6 sn'de gelmezse yedeğe geç
    } else startWebGps();
  }
  // Java (LocationManager / GPS_PROVIDER) konumu buraya iter: ≈3–10 m doğruluk
  window.kvOnNativeLocation = function (lat, lng, acc, speed, heading, ts) {
    lastNativeAt = Date.now(); gpsError = "";
    pushFix(lat, lng, acc, speed, heading, ts);
  };
  window.kvOnNativeStatus = function (st) {
    nativeStatus = st || "";
    if (nativeStatus === "ok" || nativeStatus === "approx") gpsError = "";
    if (nativeStatus === "denied" && !K) { startWebGps(); }
    updateStatus();
  };
  function onChipTap() {
    var A = window.Android; if (!A) return;
    try {
      if (nativeStatus === "gpsoff" && A.kvOpenLocationSettings) A.kvOpenLocationSettings();
      else if (nativeStatus === "denied" && A.kvOpenAppSettings) A.kvOpenAppSettings();
      else if (nativeStatus === "approx" && A.kvOpenAppSettings) A.kvOpenAppSettings();
      else if (A.kvStartLocation) A.kvStartLocation();
    } catch (e) {}
  }

  // ---------------------------------------------------------------- kamera adaptörü (Yandex v3)
  // Eski kodun kullandığı birimler korunur: zoom = MapLibre ölçeği, bearing/pitch = derece.
  // Yandex'e giderken zoom + zoomOffset, açılar radyana çevrilir.
  function ZO() { return +CFG.zoomOffset || 0; }
  function mlZoom() { return map.zoom - ZO(); }
  function camBearing() { return (((map.azimuth * (CFG.azimuthSign || 1)) / D2R) % 360 + 360) % 360; }
  function camPitch() { return map.tilt / D2R; }
  function toAz(deg) { return ((((deg + 180) % 360) + 360) % 360 - 180) * D2R * (CFG.azimuthSign || 1); }
  function maxTiltRad() {
    try {
      var r = map.tiltRange, mx = Array.isArray(r) ? r[1] : (r && r.max);
      if (isFinite(mx) && mx > 0) return mx;
    } catch (e) {}
    return 50 * D2R;                                       // Yandex v3 en fazla 50° eğime izin verir
  }
  // o: {center:[lng,lat], zoom, bearing, pitch, duration(ms)}  — yalnızca verilen alanlar değişir
  function camSet(o) {
    if (!map) return;
    var d = o.duration || 0, req = {}, loc = null, cam = null;
    if (o.center) { loc = loc || {}; loc.center = o.center; }
    if (o.zoom != null) { loc = loc || {}; loc.zoom = clamp(o.zoom + ZO(), 0, 21); }
    if (loc) { loc.duration = d; req.location = loc; }
    if (o.bearing != null) { cam = cam || {}; cam.azimuth = toAz(o.bearing); }
    if (o.pitch != null) { cam = cam || {}; cam.tilt = clamp(o.pitch * D2R, 0, maxTiltRad()); }
    if (cam) {
      // KAMERA AÇISINI KORU: Yandex, camera nesnesinde verilmeyen alanı varsayılana (azimut=0 → kuzey yukarı) çeker.
      // Dururken yalnızca tilt gönderildiği için harita kuzeye dönüyordu. Verilmeyen alan mevcut değeriyle tamamlanır.
      try {
        if (cam.azimuth == null && isFinite(map.azimuth)) cam.azimuth = map.azimuth;
        if (cam.tilt == null && isFinite(map.tilt)) cam.tilt = map.tilt;
      } catch (e) {}
      cam.duration = d; req.camera = cam;
    }
    try { map.update(req); } catch (e) {}
  }
  // Google'daki "padding" karşılığı: kamera merkezini üst/alt boşluğa göre kaydırır (eğimli bakışta da doğru çalışır)
  var marginT = 0, marginB = 0;
  function setPad(t, b) {
    marginT = t; marginB = b;
    try { map.setMargin([t, 0, b, 0]); } catch (e) {}
  }
  // Web Mercator (Yandex: 256 px dünya). Yalnızca eğim=0, yön=0 olan "sığdır / odakla" hareketlerinde kullanılır.
  function mx(lng) { return (lng + 180) / 360; }
  function my(lat) { var s = Math.sin(clamp(lat, -85.05, 85.05) * D2R); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); }
  function ux(x) { return x * 360 - 180; }
  function uy(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / D2R; }
  function worldPx(z) { return 256 * Math.pow(2, z + ZO()); }
  // ll noktası, ekranda (scrX, scrY) piksel konumunda görünsün diye gereken harita merkezi
  function centerFor(ll, z, scrX, scrY) {
    var W = ui.canvas.clientWidth || 360, H = ui.canvas.clientHeight || 640, wp = worldPx(z);
    var eyo = (marginT - marginB) / 2;                      // mevcut margin yüzünden merkezin ekrandaki yeri
    var sx = scrX - W / 2, sy = scrY - (H / 2 + eyo);
    return [ux(mx(ll[0]) - sx / wp), uy(my(ll[1]) - sy / wp)];
  }

  // ---------------------------------------------------------------- rota çizgisi (YMapFeature)
  var routeFeats = [];            // [{f, key}]
  function lineW(z) { return z < 10 ? 3 : z < 14 ? 3 + (z - 10) * 0.75 : z < 17 ? 6 + (z - 14) * (5 / 3) : 11 + Math.min(3, z - 17) * 3; }
  function lineWC(z) { return z < 10 ? 5 : z < 14 ? 5 + (z - 10) * 1 : z < 17 ? 9 + (z - 14) * 2 : 15 + Math.min(3, z - 17) * (11 / 3); }
  // Google Maps benzeri rota renkleri: açık temada mavi/beyaz, koyu temada turkuaz/lacivert.
  function routeStyle(p, z) {
    var w = lineW(z), wc = lineWC(z), dark = effectiveTheme() === "dark", P = pal;
    var casing = dark ? "#0A4F80" : "#1B0A7A";
    var primary = p && p.leg === 0;
    if (P) {                                                 // temanın kendi harita paleti
      if (p && p.walk) return { simplificationRate: 0, stroke: [{ color: P.route, width: 5, dash: [2, 9] }] };
      if (p && p.dashed) return { simplificationRate: 0, stroke: [{ color: P.route, width: 4, dash: [6, 6] }, { color: P.casing, width: Math.max(wc, 8) }] };
      return { simplificationRate: 0, stroke: [
        { color: primary ? P.route : P.next, width: Math.round(w * 10) / 10 },
        { color: primary ? P.casing : P.nextCasing, width: Math.round(wc * 10) / 10 }
      ]};
    }
    if (p && p.walk) {
      return { simplificationRate: 0, stroke: [{ color: dark ? "#02E8FF" : "#4611F5", width: 5, dash: [2, 9] }] };
    }
    if (p && p.dashed) {
      return { simplificationRate: 0, stroke: [
        { color: dark ? "#00BFFF" : "#4611F5", width: 4, dash: [6, 6] },
        { color: dark ? casing : "#FFFFFF", width: Math.max(wc, 8) }
      ]};
    }
    return { simplificationRate: 0, stroke: [
      { color: primary ? (dark ? "#02E8FF" : "#4611F5") : (dark ? "#448CBE" : "#B7C8FF"), width: Math.round(w * 10) / 10 },
      { color: primary ? casing : (dark ? "#00227A" : "#2F4BE0"), width: Math.round(wc * 10) / 10 }
    ]};
  }
  function styleKey(p, z) { return themeKey() + (p && p.walk ? "w" : p && p.dashed ? "d" : "s") + (p && p.leg === 0 ? "0" : "n") + Math.round(z * 4); }
  function setRouteFeatures(feats) {
    if (!mapReady) return;
    var z = mlZoom();
    for (var i = 0; i < feats.length; i++) {
      var ft = feats[i], geom = { type: "LineString", coordinates: ft.geometry.coordinates }, key = styleKey(ft.properties, z);
      if (routeFeats[i]) {
        var u = { geometry: geom };
        if (routeFeats[i].key !== key) { u.style = routeStyle(ft.properties, z); routeFeats[i].key = key; }
        try { routeFeats[i].f.update(u); } catch (e) {}
      } else {
        var f = new ym.YMapFeature({ geometry: geom, style: routeStyle(ft.properties, z) });
        map.addChild(f);
        routeFeats[i] = { f: f, key: key, props: ft.properties };
      }
      routeFeats[i].props = ft.properties;
    }
    while (routeFeats.length > feats.length) { try { map.removeChild(routeFeats.pop().f); } catch (e) {} }
  }
  // Zoom değişince çizgi kalınlıklarını güncelle (kare başına en fazla bir kez, kovası değişince)
  var lastWidthBucket = -1;
  function refreshRouteWidths() {
    var z = mlZoom(), b = Math.round(z * 4);
    if (b === lastWidthBucket) return; lastWidthBucket = b;
    routeFeats.forEach(function (r) {
      var k = styleKey(r.props, z);
      if (r.key !== k) { r.key = k; try { r.f.update({ style: routeStyle(r.props, z) }); } catch (e) {} }
    });
  }

  // ---------------------------------------------------------------- duraklar & rota
  var orders = [];              // ham aktif siparişler
  var stops = [];               // sıralı duraklar [{o,ll,dist,idx}]
  var noCoord = [];
  var stopMarkers = [];
  var route = null;             // {coords,cum,legEnd,legs[],total,dur}
  var routeSeq = 0, routeTimer = 0, routeBackoff = 0, lastRouteAt = 0, offCount = 0, routing = false;
  var plannedKey = "", plannedWithPos = false, optimized = false;

  function myPos() { return K ? [K.lng, K.lat] : null; }

  function planStops(force) {
    var pos = myPos();
    var withC = [], without = [];
    orders.forEach(function (o) { var ll = parseCoord(o); (ll ? withC : without).push({ o: o, ll: ll }); });
    noCoord = without.map(function (x) { return x.o; });
    var key = withC.map(function (x) { return x.o.id + "@" + x.ll.join(); }).sort().join("|");
    if (!force && key === plannedKey && stops.length === withC.length) { refreshStopMeta(); return false; }
    plannedKey = key; plannedWithPos = !!pos;
    withC.forEach(function (s) { s.dist = pos ? hav(pos, s.ll) : 0; });
    if (pos) withC.sort(function (a, b) { return a.dist - b.dist; });         // geçici sıra; asıl sırayı optimizeStops belirler
    optimized = false;
    withC = applyManual(withC, pos);
    withC.forEach(function (s, i) { s.idx = i + 1; });
    stops = withC;
    renderStopMarkers();
    renderPanel();
    return true;
  }
  // ---- Kuryenin elle verdiği sıra (sipariş numaraları). null = uygulama en kısa sırayı seçer ----
  var ORDER_KEY = "kv_manual_order_v1", manual = null;
  try { var om = JSON.parse(localStorage.getItem(ORDER_KEY)); if (om && Date.now() - om.at < 12 * 36e5) manual = om.ids; } catch (e) {}
  function setManual(ids) {
    manual = ids;
    try { if (ids) localStorage.setItem(ORDER_KEY, JSON.stringify({ ids: ids, at: Date.now() })); else localStorage.removeItem(ORDER_KEY); } catch (e) {}
  }
  // Verilen sıra korunur; sonradan gelen sipariş yolu en az uzatan yere girer
  function applyManual(list, pos) {
    if (!manual) return list;
    var at = {}; manual.forEach(function (id, i) { at[id] = i; });
    var kept = list.filter(function (s) { return at[String(s.o.id)] != null; }), fresh = list.filter(function (s) { return at[String(s.o.id)] == null; });
    if (kept.length < 2) { if (list.length) setManual(null); return list; }
    kept.sort(function (a, b) { return at[String(a.o.id)] - at[String(b.o.id)]; });
    fresh.forEach(function (s) {
      var best = kept.length, cost = Infinity;
      for (var i = 0; i <= kept.length; i++) {
        var a = i ? kept[i - 1].ll : pos, b = i < kept.length ? kept[i].ll : null;
        var c = (a ? hav(a, s.ll) : 0) + (b ? hav(s.ll, b) : 0) - (a && b ? hav(a, b) : 0);
        if (c < cost) { cost = c; best = i; }
      }
      kept.splice(best, 0, s);
    });
    if (fresh.length) setManual(kept.map(function (s) { return String(s.o.id); }));
    optimized = true;
    return kept;
  }
  function moveStop(from, to) {
    if (from === to || !stops[from] || !stops[to]) return;
    var list = stops.slice(); list.splice(to, 0, list.splice(from, 1)[0]);
    list.forEach(function (s, i) { s.idx = i + 1; });
    stops = list; optimized = true; setManual(list.map(function (s) { return String(s.o.id); }));
    route = null; renderStopMarkers();
    if (window.KVDiag) KVDiag.step("durak sırasını değiştirdi");
    requestRoute("reorder");
  }
  function autoOrder() { setManual(null); planStops(true); requestRoute("orders"); }

  function refreshStopMeta() {
    var pos = myPos();
    stops.forEach(function (s) { if (pos) s.dist = hav(pos, s.ll); });
    renderPanel();
  }

  // ---- Rota servisi: "auto" | "valhalla" | "osrm". Seçilen önce denenir, cevap vermezse öteki devreye girer ----
  var SVC_KEY = "kv_route_service_v1", svc = "auto", vhBadUntil = 0, routeFails = 0;
  try { svc = localStorage.getItem(SVC_KEY) || "auto"; } catch (e) {}
  function either(vh, os) {
    function v() { return vh().catch(function (e) { vhBadUntil = Date.now() + 300000; throw e; }); }   // otomatikte 5 dakika öteki önce denenir
    return svc === "osrm" || svc === "auto" && Date.now() < vhBadUntil ? os().catch(v) : v().catch(os);
  }
  function setService(v) {
    if (v !== "valhalla" && v !== "osrm") v = "auto";
    svc = v; vhBadUntil = 0; try { localStorage.setItem(SVC_KEY, v); } catch (e) {}
    if (window.KVDiag) KVDiag.step("rota servisi: " + v);
    if (!manual) optimized = false;
    renderPanel(); if (stops.length) requestRoute("service");
  }

  // ---- Valhalla: motorlu kısım "motor_scooter", yoldan kapıya "pedestrian" ----
  var VALHALLA = "https://valhalla1.openstreetmap.de/route?json=";
  var vhNext = 0, walkCache = {};
  var SHORTEST = { motor_scooter: { shortest: true } };   // süreye değil mesafeye göre
  function decode6(str) {
    var out = [], i = 0, lat = 0, lng = 0;
    function num() { var r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }
    while (i < str.length) { lat += num(); lng += num(); out.push([lng / 1e6, lat / 1e6]); }
    return out;
  }
  // Deneme sunucusu sınırı: saniyede en fazla 1 istek
  function valhalla(body, api) {
    var at = Math.max(Date.now(), vhNext); vhNext = at + 1100;
    return new Promise(function (ok) { setTimeout(ok, at - Date.now()); }).then(function () {
      var ctl = window.AbortController ? new AbortController() : null;
      var to = setTimeout(function () { if (ctl) ctl.abort(); }, 4000);
      return fetch((api ? VALHALLA.replace("/route?", "/" + api + "?") : VALHALLA) + encodeURIComponent(JSON.stringify(body)), ctl ? { signal: ctl.signal } : undefined)
        .then(function (r) { return r.json(); })
        .then(function (j) { clearTimeout(to); if (api) { if (!j || !j[api]) throw new Error("valhalla"); return j; }
          if (!j || !j.trip || !j.trip.legs) throw new Error("valhalla"); return j.trip; });
    });
  }
  // ---- durak sırası: gerçek yol mesafesine göre toplamı en kısa olan ----
  // d[i][j]: metre; 0 = kurye, 1..n = duraklar. Dönen dizi: ziyaret sırası (1..n)
  function bestOrder(d) {
    var n = d.length - 1, i, j, m;
    function len(o) { var t = 0, p = 0; o.forEach(function (x) { t += d[p][x]; p = x; }); return t; }
    if (n <= 12) {                                                // kesin çözüm (dinamik programlama)
      var N = 1 << n, best = [], prev = [];
      for (m = 0; m < N; m++) { best.push(new Array(n).fill(Infinity)); prev.push(new Array(n).fill(-1)); }
      for (i = 0; i < n; i++) best[1 << i][i] = d[0][i + 1];
      for (m = 1; m < N; m++) for (i = 0; i < n; i++) {
        if (best[m][i] === Infinity) continue;
        for (j = 0; j < n; j++) {
          if (m & (1 << j)) continue;
          var mm = m | (1 << j), v = best[m][i] + d[i + 1][j + 1];
          if (v < best[mm][j]) { best[mm][j] = v; prev[mm][j] = i; }
        }
      }
      var end = 0, out = [];
      for (i = 1; i < n; i++) if (best[N - 1][i] < best[N - 1][end]) end = i;
      for (m = N - 1; end >= 0;) { out.unshift(end + 1); var p = prev[m][end]; m &= ~(1 << end); end = p; }
      return out;
    }
    // 12'den fazla durak: en yakın komşu + tek durak taşıma / parça ters çevirme (yaklaşık çözüm)
    var order = [], left = [], cur = 0;
    for (i = 1; i <= n; i++) left.push(i);
    while (left.length) {
      var k = 0;
      for (i = 1; i < left.length; i++) if (d[cur][left[i]] < d[cur][left[k]]) k = i;
      cur = left.splice(k, 1)[0]; order.push(cur);
    }
    for (var better = true, total = len(order); better;) {
      better = false;
      for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
        if (i === j) continue;
        var a = order.slice(); a.splice(j, 0, a.splice(i, 1)[0]);
        var c = [a];
        if (i < j) c.push(order.slice(0, i).concat(order.slice(i, j + 1).reverse(), order.slice(j + 1)));
        c.forEach(function (o) { var t = len(o); if (t < total - 0.5) { total = t; order = o; better = true; } });
      }
    }
    return order;
  }
  // Tüm noktalar arası yol mesafesi: önce Valhalla, olmazsa OSRM table
  function distMatrix(pts) {
    var locs = pts.map(function (p) { return { lat: p[1], lon: p[0] }; });
    return either(function () { return valhalla({ sources: locs, targets: locs, costing: "motor_scooter", costing_options: SHORTEST, units: "kilometers" }, "sources_to_targets")
      .then(function (j) {
        return j.sources_to_targets.map(function (row) { return row.map(function (c) { return c.distance == null ? 1e9 : c.distance * 1000; }); });
      }); }, function () {
        var url = CFG.router.replace("/route/", "/table/") + pts.map(function (p) { return p[0].toFixed(6) + "," + p[1].toFixed(6); }).join(";") + "?annotations=distance";
        var ctl = window.AbortController ? new AbortController() : null;
        var to = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
        return fetch(url, ctl ? { signal: ctl.signal } : undefined).then(function (r) { return r.json(); }).then(function (j) {
          clearTimeout(to);
          if (!j || j.code !== "Ok" || !j.distances) throw new Error("table");
          return j.distances.map(function (row) { return row.map(function (v) { return v == null ? 1e9 : v; }); });
        });
      });
  }

  // Sonucu mevcut kodun beklediği OSRM biçimine çevirir
  function motorRoute(pts, heading) {
    var locs = pts.map(function (p) { return { lat: p[1], lon: p[0] }; });
    if (heading != null) { locs[0].heading = Math.round(heading); locs[0].heading_tolerance = 60; }
    return valhalla({ locations: locs, costing: "motor_scooter", costing_options: SHORTEST, units: "kilometers" }).then(function (t) {
      return { code: "Ok", routes: [{ src: "V", distance: t.summary.length * 1000, duration: t.summary.time,
        legs: t.legs.map(function (l) { return { distance: l.summary.length * 1000, duration: l.summary.time, steps: [{ geometry: { coordinates: decode6(l.shape) } }] }; }) }] };
    });
  }
  // Yolun bittiği noktadan apartmana kesik çizgili yaya yolu
  function addWalks(r) {
    r.walks = [];
    r.legEnd.forEach(function (end, l) {
      var from = r.coords[end], to = stops[l] && stops[l].ll;
      if (!from || !to) return;
      var gap = hav(from, to);
      if (gap < 8 || gap > 400) return;
      var key = from.join() + ";" + to.join();
      r.walks[l] = walkCache[key] || [from, to];
      if (walkCache[key]) return;
      valhalla({ locations: [{ lat: from[1], lon: from[0] }, { lat: to[1], lon: to[0] }], costing: "pedestrian", units: "kilometers" }).then(function (t) {
        if (t.summary.length * 1000 > gap * 4 + 50) return;          // aşırı dolaşıyorsa düz çizgi kalsın
        walkCache[key] = r.walks[l] = [from].concat(decode6(t.legs[0].shape), [to]);
        if (route === r) drawRoute(r.idx || 0, null);
      }).catch(function () {});
    });
  }

  function requestRoute(reason, noBearing, skipOpt) {
    var pos = myPos();
    if (!mapReady || !stops.length) { clearRoute(); return; }
    if (!pos) { setHint("Konum bekleniyor…"); return; }
    var seq = ++routeSeq; routing = true; lastRouteAt = Date.now();
    var pts = [pos].concat(stops.map(function (s) { return s.ll; }));
    if (!optimized && !skipOpt && stops.length > 1) {           // önce durak sırasını belirle, sonra rota çiz
      var list = stops;
      distMatrix(pts).then(function (d) {
        if (seq !== routeSeq || list !== stops) return;
        stops = bestOrder(d).map(function (i) { return list[i - 1]; });
        stops.forEach(function (s, i) { s.idx = i + 1; });
        optimized = true; route = null;
        renderStopMarkers(); renderPanel();
        requestRoute(reason, noBearing);
      }).catch(function () {
        if (seq === routeSeq) requestRoute(reason, noBearing, true);
      });
      return;
    }
    // Hareket halindeysek başlangıç noktasını GİDİŞ YÖNÜNE göre yola oturt: yoksa OSRM yolun iki yönünden
    // birini seçip bizi geri döndüren (U-dönüşü) rota çizebiliyor ve yeni rota ancak bir köşede "düzeliyordu".
    var useBearing = !noBearing && vel > 2 && isFinite(velHd);
    var url = CFG.router + pts.map(function (p) { return p[0].toFixed(6) + "," + p[1].toFixed(6); }).join(";") + "?overview=false&steps=true&geometries=geojson&continue_straight=false" +
      (useBearing ? "&bearings=" + Math.round(velHd) + ",60" + new Array(stops.length + 1).join(";") : "");
    var ctl = window.AbortController ? new AbortController() : null;
    var to = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    either(function () { return motorRoute(pts, useBearing ? velHd : null); }, function () {
      return fetch(url, ctl ? { signal: ctl.signal } : undefined).then(function (r) { return r.json(); }).then(function (j) {
        if (!j || j.code !== "Ok" || !j.routes || !j.routes[0]) throw new Error(j && j.code || "rota yok");
        return j;
      });
    }).then(function (j) {
      clearTimeout(to);
      if (seq !== routeSeq) return;
      if (!j || j.code !== "Ok" || !j.routes || !j.routes[0]) throw new Error(j && j.code || "rota yok");
      buildRoute(j.routes[0], reason);
      routeBackoff = 0; routing = false; offCount = 0; routeFails = 0;
      setHint("");
    }).catch(function () {
      clearTimeout(to);
      if (seq !== routeSeq) return;
      routing = false;
      if (useBearing) { requestRoute(reason, true, true); return; }            // yönlü istek sonuç vermediyse yönsüz tekrar dene
      routeBackoff = Math.min(30000, (routeBackoff || 2000) * 2);
      drawStraight();
      if (++routeFails === 2 && navigator.onLine !== false && window.KVDiag) KVDiag.report("rota", "Rota servislerinin ikisi de cevap vermedi (seçim: " + svc + ")");
      setHint("Rota servisine ulaşılamadı, tekrar denenecek");
      clearTimeout(routeTimer);
      routeTimer = setTimeout(function () { requestRoute("retry"); }, routeBackoff);
    });
  }

  function buildRoute(r, reason) {
    var coords = [], legEnd = [], legs = [];
    r.legs.forEach(function (lg) {
      var lc = [];
      lg.steps.forEach(function (st) {
        (st.geometry.coordinates || []).forEach(function (c) {
          var l = lc[lc.length - 1];
          if (!l || l[0] !== c[0] || l[1] !== c[1]) lc.push(c);
        });
      });
      lc.forEach(function (c) { var l = coords[coords.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) coords.push(c); });
      legEnd.push(coords.length - 1);
      legs.push({ dist: lg.distance, dur: lg.duration });
    });
    var cum = [0];
    for (var i = 1; i < coords.length; i++) cum.push(cum[i - 1] + hav(coords[i - 1], coords[i]));
    route = { coords: coords, cum: cum, legEnd: legEnd, legs: legs, total: r.distance || cum[cum.length - 1], dur: r.duration, prog: 0, idx: 0, src: r.src === "V" ? "Valhalla" : "OSRM" };
    addWalks(route);
    setRouteSrc(r.src || "O");                                  // V = Valhalla, O = OSRM
    drawRoute(0, null);
    renderPanel();
    // Yeni durak seti için tüm rotayı göster (yürüyüş/sürüş sırasında veya sapma yeniden rotasında kamera oynamaz)
    if (visible && reason !== "offroute" && reason !== "retry" && reason !== "reorder" && reason !== "service" && !(mode !== "free" && vel > 1.5)) fitAll();
  }
  var userMovedAfterRoute = false;

  function clearRoute() {
    route = null; routeSeq++;
    setSrc("kv-route", []);
    setRouteSrc("");
    renderPanel();
  }

  // Kalan rota: geçilen kısım silinir, bacaklar (duraklar arası) ayrı özellik olur
  function legFeatures(fromIdx, fromPt) {
    var feats = [], start = 0;
    for (var l = 0; l < route.legEnd.length; l++) {
      var end = route.legEnd[l], line = null;
      if (end <= fromIdx) { start = end; continue; }                       // bu bacak tamamen geçildi
      if (start <= fromIdx) line = (fromPt ? [fromPt] : [route.coords[fromIdx]]).concat(route.coords.slice(fromIdx + 1, end + 1));
      else line = route.coords.slice(start, end + 1);
      if (line.length >= 2) feats.push({ type: "Feature", properties: { leg: l }, geometry: { type: "LineString", coordinates: line } });
      start = end;
    }
    (route.walks || []).forEach(function (w, l) {
      if (w) feats.push({ type: "Feature", properties: { leg: l, walk: 1 }, geometry: { type: "LineString", coordinates: w } });
    });
    return feats;
  }
  function drawRoute(fromIdx, fromPt) { if (route) setSrc("kv-route", legFeatures(fromIdx, fromPt)); }
  function setRouteSrc(t) { var el = root.querySelector("#kvSrc"); if (el) { el.textContent = t; el.hidden = !t; } }
  function drawStraight() {
    setRouteSrc("");
    var pos = myPos(); if (!pos || !stops.length) return;
    var feats = [], prev = pos;
    stops.forEach(function (s, i) { feats.push({ type: "Feature", properties: { leg: i, dashed: 1 }, geometry: { type: "LineString", coordinates: [prev, s.ll] } }); prev = s.ll; });
    setSrc("kv-route", feats);
  }
  function setSrc(id, feats) { if (id === "kv-route") setRouteFeatures(feats); }

  // Filtreli her konumdan sonra: rotaya yapışma + sapma kontrolü + varış
  var lastTrim = 0, wrongCount = 0;
  // Rotadan sapma eşiği ve rotaya yapışma yarıçapı. Yapışma yarıçapı eşiği AŞMAZ: sapma sayılan konumda nokta/yön eski
  // rotaya zorlanmaz (önceden 25 m'ye kadar zorluyordu → sapınca uzun süre eski rotaya yapışık kalıyordu).
  function offThr() { return fixInfo.acc > 20 ? Math.max(CFG.offRouteMeters, fixInfo.acc * 0.8) : CFG.offRouteMeters; }
  function snapR() { return offThr() * 0.9; }
  function onFilteredFix() {
    var pos = myPos();
    if (!pos) return;
    if (mapReady && orders.length && !plannedWithPos) planStops(true);   // ilk konum gelince en yakından sırala
    if (stops.length && !route && !routing && mapReady && Date.now() - lastRouteAt > 1500) requestRoute("first");
    if (route) {
      var nr = nearestOnLine(pos, route.coords, Math.max(0, route.idx - 3));
      var full = nearestOnLine(pos, route.coords, 0);
      var best = nr.d <= full.d ? nr : full;
      var d = best.d;
      var thr = offThr();
      // Yolun o noktadaki yönü ile gerçek gidiş yönümüz
      var segHd = brg(route.coords[best.i], route.coords[Math.min(route.coords.length - 1, best.i + 1)]);
      var movingHd = (vel > 2.2 && fixInfo.heading != null) ? velHd : null;
      var diff = movingHd != null ? Math.abs(angDiff(segHd, movingHd)) : 0;
      if (d > thr && !routing && fixInfo.acc <= 40) offCount++; else if (d <= thr) offCount = 0;
      // Rotanın üzerindeyiz ama TERS yöne gidiyoruz (rotadan sapıp aynı yolda geri gidiyorsak mesafe ~0 kalır)
      if (movingHd != null && d <= thr * 2.5 && diff > 120) wrongCount++; else if (movingHd == null || diff < 80) wrongCount = 0;
      if ((offCount >= 2 || wrongCount >= 3) && Date.now() - lastRouteAt > 2500 && !routing) {      // ROTADAN SAPTI → HEMEN yeniden hesapla
        offCount = 0; wrongCount = 0; snapInfo = null; snappedHd = null;
        setHint("Yeniden rota hesaplanıyor…");
        requestRoute("offroute");
      } else if (nr.d <= snapR() && diff <= 90) {
        route.idx = nr.i; route.prog = route.cum[nr.i] + hav(route.coords[nr.i], nr.pt);
        snapInfo = { pt: nr.pt, i: nr.i };
        var seg = [route.coords[nr.i], route.coords[Math.min(route.coords.length - 1, nr.i + 1)]];
        snappedHd = brg(seg[0], seg[1]);
        // yol kenarını yiyen çizgi (en çok 4 Hz)
        if (Date.now() - lastTrim > 250) { lastTrim = Date.now(); drawRoute(nr.i, nr.pt); }
      } else { snapInfo = null; snappedHd = null; }
    }
    // varış
    if (stops[0]) {
      var arrived = hav(pos, stops[0].ll) <= CFG.arriveMeters;
      var el = stopEls[0];
      if (el) el.classList.toggle("kv-stop-near", arrived);
    }
    refreshPanelEta();
  }

  // ---------------------------------------------------------------- çizim döngüsü
  var padCur = { top: 0, bottom: 0 }, lastPadT = -1, lastPadB = -1, recenter = false;
  var touching = false, lastTouchEvt = 0, touchN = 0, gestStart = null, everMoved = false;
  function touchingNow() { return touching && Date.now() - lastTouchEvt < 1500; }
  var justShown = true, lastFrame = 0, lastCam = { lat: 0, lng: 0, b: 0, z: 0, p: 0 }, meEl = null, meMarker = null, lastAccPx = -1, lastPxT = 0, camZoom = 0, lastMoveTs = 0;
  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    if (!visible || !mapReady) return;
    if (lastFrame && ts - lastFrame < (vel > 1 ? 33 : 100)) return;
    var dt = lastFrame ? Math.min(0.1, (ts - lastFrame) / 1000) : 0.016; lastFrame = ts;
    if (!disp.ready || !K || !meMarker) return;
    if (meEl.style.visibility === "hidden") meEl.style.visibility = "visible";

    // Hedef: son filtreli konum + hız * geçen süre (en fazla 1.3 sn tahmin)
    var tgt = { lat: K.lat, lng: K.lng };
    var age = clamp((Date.now() - fixInfo.t) / 1000, 0, 1.3);
    var hdTarget = velHd;
    if (vel > 1.2) {
      var hr = velHd * D2R, adv = vel * age;
      tgt.lat += (adv * Math.cos(hr)) / 111320;
      tgt.lng += (adv * Math.sin(hr)) / (111320 * Math.cos(K.lat * D2R));
    }
    // Rotaya yapışma: çizgiyi takip eden akıcı hareket
    if (route && vel > 0.8 && snapInfo) {
      var np = nearestOnLine([tgt.lng, tgt.lat], route.coords, Math.max(0, snapInfo.i - 2));
      var okDir = vel < 2.2 || fixInfo.heading == null || snappedHd == null || Math.abs(angDiff(snappedHd, velHd)) <= 90;
      if (okDir && np.d < snapR() && np.pt) { tgt.lng = np.pt[0]; tgt.lat = np.pt[1]; if (snappedHd != null) hdTarget = snappedHd; }
    }
    // Üstel yumuşatma (kare hızından bağımsız)
    var a = 1 - Math.exp(-dt / (vel > 1 ? 0.16 : 0.35));
    if (justShown) { disp.lat = tgt.lat; disp.lng = tgt.lng; justShown = false; a = 1; }
    disp.lat += (tgt.lat - disp.lat) * a; disp.lng += (tgt.lng - disp.lng) * a;
    if (vel > 1.0 || fixInfo.heading != null) disp.hd = lerpAngle(disp.hd, hdTarget, 1 - Math.exp(-dt / 0.28));

    meMarker.update({ coordinates: [disp.lng, disp.lat] });
    var bearing = camBearing();
    meEl.firstChild.style.transform = "rotate(" + (disp.hd - bearing).toFixed(1) + "deg)";
    // Hareket halinde Google tarzı ok; kısa duruşlarda (kırmızı ışık vb.) 5 sn daha kalır
    if (vel > 1.2) lastMoveTs = ts;
    var moving = lastMoveTs > 0 && ts - lastMoveTs < 5000;
    meEl.classList.toggle("kv-me-moving", moving);
    if (moving) {
      var sq = Math.cos(camPitch() * D2R).toFixed(3);      // harita eğimine göre yere yatır
      meEl.querySelector(".kv-me-disk").style.transform = "scaleY(" + sq + ")";
      meEl.querySelector(".kv-me-arrow").style.transform = "scaleY(" + sq + ") rotate(" + (disp.hd - bearing).toFixed(1) + "deg)";
    }

    // Doğruluk halkası (200 ms'de bir)
    if (ts - lastPxT > 200) {
      lastPxT = ts;
      var mpp = 156543.03392 * Math.cos(disp.lat * D2R) / Math.pow(2, map.zoom);
      var px = clamp((fixInfo.acc || 10) / mpp * 2, 24, 360);
      if (Math.abs(px - lastAccPx) > 1) { lastAccPx = px; meEl.querySelector(".kv-me-acc").style.cssText = "width:" + px + "px;height:" + px + "px"; }
    }

    // Kamera. Parmak ekrandayken kamerayı SÜRME (kullanıcının kaydırması ezilmesin); sürükleme
    // başlayınca zaten "serbest" moda geçilir.
    if (mode !== "free" && !touchingNow()) {
      var cam = {};
      var mc = map.center, cc = { lng: mc[0], lat: mc[1] };
      var H = ui.canvas.clientHeight || 600;
      var tgtTop = 0, tgtBot = 0;
      if (mode === "heading") {
        var tz = vel < 1.5 ? 16.9 : vel < 6 ? 16.6 : vel < 12 ? 16.1 : vel < 20 ? 15.5 : 14.9;
        if (Date.now() > userZoomUntil) { camZoom += (tz - camZoom) * (1 - Math.exp(-dt / 1.0)); cam.zoom = camZoom; } else camZoom = mlZoom();
        // Yön: hareket ederken gidiş yönüne YUMUŞAK dön (sağa/sola dönüşte harita akıcı döner)
        if (vel > 1.5 || fixInfo.heading != null) { cam.bearing = lerpAngleCam(bearing, disp.hd, dt); }
        var cp = camPitch();
        if (vel > 1.5) everMoved = true;
        // Dururken eğimi de değiştirme: ilk hareketten sonra kamera açısı olduğu gibi kalır
        var pt = 50;   // navigasyon modunda dururken de perspektif
        cam.pitch = clamp(cp + (pt - cp) * (1 - Math.exp(-dt / 0.6)), 0, 62);
        var panelH = (ui.panel && !ui.panel.classList.contains("hide")) ? Math.min(ui.panel.offsetHeight || 0, H * 0.45) : 0;
        tgtTop = Math.max(0, H * 0.36 - panelH * 0.2); tgtBot = panelH * 0.55;
      } else {   // follow: kuzey yukarı, düz bakış
        cam.pitch = clamp(camPitch() * Math.exp(-dt / 0.35), 0, 62);
        var zf = mlZoom();
        if (zf < 15.5 && Date.now() > userZoomUntil) cam.zoom = zf + (16.5 - zf) * (1 - Math.exp(-dt / 0.4));
      }
      // Merkez: serbest moddan dönüşte Google gibi yumuşak kay, sonra birebir takip
      if (recenter) {
        var kc = 1 - Math.exp(-dt / 0.14);
        cam.center = [cc.lng + (disp.lng - cc.lng) * kc, cc.lat + (disp.lat - cc.lat) * kc];
        if (hav([cc.lng, cc.lat], [disp.lng, disp.lat]) < 1.5) recenter = false;
      } else cam.center = [disp.lng, disp.lat];
      // Padding'i de yumuşat (mod değişince görüntü sıçramasın), sadece değişince ver
      var kp = 1 - Math.exp(-dt / 0.25);
      padCur.top += (tgtTop - padCur.top) * kp; padCur.bottom += (tgtBot - padCur.bottom) * kp;
      var pT = Math.round(padCur.top), pB = Math.round(padCur.bottom);
      if (pT !== lastPadT || pB !== lastPadB) { setPad(pT, pB); lastPadT = pT; lastPadB = pB; }
      camSet(cam);
    }
    updateCompass();
  }
  function lerpAngleCam(cur, target, dt) { return lerpAngle(((cur % 360) + 360) % 360, target, 1 - Math.exp(-dt / 0.35)); }

  // ---------------------------------------------------------------- arayüz
  function buildUI() {
    root.innerHTML =
      '<div class="kv-map-canvas" id="kvMapCanvas"></div>' +
      '<div class="kv-swipe" id="kvSwipe" aria-hidden="true"></div>' +
      '<div class="kv-edge kv-edge-l" aria-hidden="true"></div><div class="kv-edge kv-edge-r" aria-hidden="true"></div>' +
      '<div class="kv-map-top"><div class="kv-chip" id="kvChip"><span class="kv-chip-main">Harita</span><span class="kv-chip-sub" id="kvGps"></span><span id="kvSrc" hidden style="margin-left:8px;font-weight:700;color:#fff"></span></div></div>' +
      '<div class="kv-map-hint" id="kvHint" hidden></div>' +
      '<div class="kv-diag" id="kvDiag" hidden></div>' +
      '<div class="kv-dbg" id="kvDbg" hidden></div>' +
      '<div class="kv-map-btns">' +
      '  <button type="button" class="kv-fab kv-compass" id="kvCompass" aria-label="Kuzeye çevir" hidden><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3l4 9h-8z" style="fill:var(--kv-pin-next,#e5484d)"/><path d="M12 21l-4-9h8z" style="fill:var(--kv-sub,#8b95a5)"/></svg></button>' +
      '  <button type="button" class="kv-fab" id="kvFit" aria-label="Tüm rotayı göster"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg></button>' +
      '  <button type="button" class="kv-fab kv-fab-loc" id="kvLoc" aria-label="Konumum"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" id="kvLocIcon"></svg></button>' +
      '</div>' +
      '<div class="kv-panel" id="kvPanel"><button type="button" class="kv-panel-grip" id="kvGrip" aria-label="Durak listesi"></button><div class="kv-panel-body" id="kvPanelBody"></div></div>' +
      '<div class="kv-sheet" id="kvSheet" hidden></div>' +
      '<div class="kv-map-msg" id="kvMsg" hidden></div>';
    ui.canvas = root.querySelector("#kvMapCanvas"); ui.chip = root.querySelector("#kvChip"); ui.gps = root.querySelector("#kvGps");
    ui.hint = root.querySelector("#kvHint"); ui.diag = root.querySelector("#kvDiag"); ui.dbg = root.querySelector("#kvDbg"); ui.compass = root.querySelector("#kvCompass"); ui.loc = root.querySelector("#kvLoc");
    ui.panel = root.querySelector("#kvPanel"); ui.body = root.querySelector("#kvPanelBody"); ui.sheet = root.querySelector("#kvSheet"); ui.msg = root.querySelector("#kvMsg");
    setLocIcon();
    // Sağdaki düğmeler alt panelin/detay kartının hemen üstünde dursun (panel yüksekliği değişince takip eder)
    if (window.ResizeObserver) {
      try { var dro = new ResizeObserver(updateDock); dro.observe(ui.panel); dro.observe(ui.sheet); } catch (e) {}
    }
    updateDock();
    ui.chip.addEventListener("click", onChipTap);
    ui.loc.addEventListener("click", function () {
      if (mode === "free") setMode("heading"); else if (mode === "heading") setMode("follow"); else setMode("heading");
      if (!disp.ready) toast("Konum bekleniyor…");
    });
    root.querySelector("#kvFit").addEventListener("click", function () { fitAll(); });
    ui.compass.addEventListener("click", function () { camSet({ bearing: 0, pitch: 0, duration: 350 }); if (mode === "heading") setMode("follow"); });
    root.querySelector("#kvGrip").addEventListener("click", function () { ui.panel.classList.toggle("open"); setTimeout(updateDock, 30); });
    initReorder();
    ui.panel.addEventListener("click", function (e) {
      if (Date.now() - droppedAt < 400) return;              // sürükleyip bırakmak dokunma sayılmasın
      var sv = e.target.closest("[data-svc]"); if (sv) return setService(sv.getAttribute("data-svc"));
      if (e.target.closest("[data-auto-order]")) return autoOrder();
      var row = e.target.closest("[data-stop]"); if (!row) return;
      var s = stops[+row.getAttribute("data-stop")]; if (s) focusStop(s);
    });
    ui.sheet.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) closeSheet(); if (e.target.closest("[data-zoom]")) { var s = stops[+e.target.closest("[data-zoom]").getAttribute("data-zoom")]; if (s) { setMode("free"); camSet({ center: s.ll, zoom: 17, bearing: 0, pitch: 0, duration: 450 }); } } });
  }
  // ---- Durak listesinde basılı tutup kaydırarak sıralama ----
  var hold = null, droppedAt = 0, skipped = false;
  function initReorder() {
    var box = ui.body;
    function rowsNow() { return Array.prototype.slice.call(box.querySelectorAll("[data-stop]")); }
    function cancel() {
      if (!hold) return; clearTimeout(hold.timer);
      if (hold.on) hold.rows.forEach(function (r) { r.style.transform = ""; r.classList.remove("kv-drag"); });
      box.classList.remove("kv-sorting"); hold = null;
      if (skipped) setTimeout(renderPanel, 400);            // hemen yenilersek dokunulan satır silinir, dokunma kaybolur
    }
    function move(y) {
      var h = hold, dy = (y - h.y) / h.zoom + box.scrollTop - h.scroll, b = box.getBoundingClientRect();
      if (y > b.bottom - 40) box.scrollTop += 8; else if (y < b.top + 40) box.scrollTop -= 8;
      h.row.style.transform = "translateY(" + dy + "px)";
      var c = h.mid[h.from] + dy, to = 0;
      h.mid.forEach(function (m, i) { if (i !== h.from && c > m) to++; });
      if (to === h.to) return; h.to = to;
      h.rows.forEach(function (r, i) {
        if (i === h.from) return;
        var d = i > h.from && i <= to ? -h.height : i < h.from && i >= to ? h.height : 0;
        r.style.transform = d ? "translateY(" + d + "px)" : "";
      });
    }
    box.addEventListener("pointerdown", function (e) {
      var row = e.target.closest("[data-stop]"); if (!row || stops.length < 2 || e.isPrimary === false || e.button) return;
      cancel();
      var h = hold = { row: row, id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
      h.timer = setTimeout(function () {
        if (hold !== h) return;
        h.rows = rowsNow(); h.from = h.to = h.rows.indexOf(row); if (h.from < 0) return cancel();
        h.on = true; h.height = row.offsetHeight; h.zoom = row.getBoundingClientRect().height / (row.offsetHeight || 1) || 1; h.scroll = box.scrollTop;
        h.mid = h.rows.map(function (r) { return r.offsetTop + r.offsetHeight / 2; });
        row.classList.add("kv-drag"); box.classList.add("kv-sorting");
        try { navigator.vibrate && navigator.vibrate(15); } catch (x) {}
      }, 350);
    });
    window.addEventListener("pointermove", function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      if (hold.on) move(e.clientY); else if (Math.abs(e.clientY - hold.y) > 9 || Math.abs(e.clientX - hold.x) > 9) cancel();
    });
    window.addEventListener("pointerup", function (e) {
      if (!hold || e.pointerId !== hold.id) return;
      var on = hold.on, from = hold.from, to = hold.to;
      if (on) { droppedAt = Date.now(); moveStopAfter(from, to); } else cancel();
    });
    window.addEventListener("pointercancel", function (e) { if (hold && e.pointerId === hold.id) cancel(); });
    function moveStopAfter(from, to) {
      var ids = hold.rows.map(function (r) { return +r.getAttribute("data-stop"); });
      var h = hold; hold = null; h.rows.forEach(function (r) { r.style.transform = ""; r.classList.remove("kv-drag"); }); box.classList.remove("kv-sorting");
      moveStop(ids[from], ids[to]); renderPanel();
    }
    // Sürüklerken liste kaymasın, sayfa değişmesin
    box.addEventListener("touchmove", function (e) { if (hold && hold.on) { if (e.cancelable) e.preventDefault(); e.stopPropagation(); } }, { passive: false });
    box.addEventListener("contextmenu", function (e) { if (e.target.closest("[data-stop]")) e.preventDefault(); });
  }
  function updateDock() {
    if (!ui.panel || !root) return;
    var h = 0;
    if (!ui.sheet.hidden) h = ui.sheet.offsetHeight;
    else if (!ui.panel.classList.contains("hide")) h = ui.panel.offsetHeight;
    root.style.setProperty("--kv-dock", Math.round(h + 14) + "px");
  }
  function setLocIcon() {
    var svg = ui.loc.querySelector("svg");
    svg.innerHTML = mode === "heading"
      ? '<path d="M12 3l7 17-7-4-7 4z" fill="currentColor"/>'
      : (mode === "follow" ? '<circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>' : '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>');
    ui.loc.classList.toggle("on", mode !== "free");
  }
  function setMode(m) {
    if (mode === m) return;
    mode = m; setLocIcon();
    if (!map) return;
    if (m !== "free") recenter = true;
    if (m === "heading") { camZoom = mlZoom(); userZoomUntil = 0; }
  }
  function updateCompass() { if (!ui.compass || !map) return; var show = Math.abs(((camBearing() + 540) % 360) - 180) > 2 || camPitch() > 1; if (show === ui.compass.hidden) ui.compass.hidden = !show; }
  function setHint(t) { if (!ui.hint) return; ui.hint.hidden = !t; ui.hint.textContent = t || ""; }
  var toastT = 0;
  function toast(t) { if (!ui.msg) return; ui.msg.textContent = t; ui.msg.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { ui.msg.hidden = true; }, 2200); }
  function updateStatus() {
    if (!ui.gps) return;
    var t = "", warn = false;
    if (nativeStatus === "denied" && !fixInfo.has) { t = "Konum izni yok · dokun"; warn = true; }
    else if (nativeStatus === "gpsoff") { t = fixInfo.has ? "GPS kapalı · dokun" : "GPS kapalı · aç"; warn = true; }
    else if (nativeStatus === "approx") { t = "Yaklaşık konum · Kesin konuma izin ver"; warn = true; }
    else if (gpsError) { t = gpsError; warn = true; }
    else if (!fixInfo.has) t = "Konum aranıyor…";
    else {
      var a = Math.round(fixInfo.acc);
      t = "GPS ±" + a + " m";
      if (fixInfo.acc > 40) warn = true;
    }
    ui.gps.textContent = t;
    ui.chip.classList.toggle("warn", warn);
  }

  // ---------------------------------------------------------------- duraklar (işaretçiler)
  var stopEls = [], lastStopTap = 0;
  // HTML öğesini Yandex işaretçisine sarar. Öğenin kendi transform'u ile "çıpa" ayarlanır (YMapMarker sol-üst köşeyi koordinata koyar).
  function addMarker(el, ll, opt) {
    var host = document.createElement("div");
    host.className = "kv-mk" + (opt && opt.passive ? " kv-mk-passive" : "");
    host.appendChild(el);
    var props = { coordinates: ll, zIndex: (opt && opt.z) || 0 };
    if (opt && opt.onClick) props.onClick = opt.onClick;
    var mk = new ym.YMapMarker(props, host);
    map.addChild(mk);
    return mk;
  }
  // ---------------------------------------------------------------- diğer kuryeler
  var couriers = [], couriersAt = 0, courierMks = {}, COURIER_STALE = 60000, COURIER_GONE = 600000;
  function renderCouriers() {
    if (!mapReady) return;
    var seen = {}, passed = Date.now() - couriersAt;
    couriers.forEach(function (c) {
      var age = c.age + passed;
      if (age > COURIER_GONE) return;
      var m = courierMks[c.id];
      if (!m) {
        var el = document.createElement("div"); el.className = "kv-courier";
        el.innerHTML = '<span class="kv-courier-name"></span><span class="kv-courier-dot"></span>';
        m = courierMks[c.id] = { el: el, mk: addMarker(el, [c.lng, c.lat], { z: 1500, passive: true }) };
      } else m.mk.update({ coordinates: [c.lng, c.lat] });
      var stale = age > COURIER_STALE;
      m.el.classList.toggle("stale", stale);
      m.el.firstChild.textContent = (c.name || "Kurye") + (stale ? " · " + Math.round(age / 60000) + " dk önce" : "");
      seen[c.id] = 1;
    });
    Object.keys(courierMks).forEach(function (id) {
      if (seen[id]) return;
      try { map.removeChild(courierMks[id].mk); } catch (e) {}
      delete courierMks[id];
    });
  }
  window.kvOnCouriers = function (list) { couriers = list || []; couriersAt = Date.now(); renderCouriers(); };
  setInterval(renderCouriers, 15000);
  function tapStop(s) { var n = Date.now(); if (n - lastStopTap < 350) return; lastStopTap = n; focusStop(s); }
  function renderStopMarkers() {
    if (!mapReady) return;
    stopMarkers.forEach(function (m) { try { map.removeChild(m); } catch (e) {} }); stopMarkers = []; stopEls = [];
    stops.forEach(function (s, i) {
      var el = document.createElement("div");
      el.className = "kv-stop" + (i === 0 ? " kv-stop-next" : "");
      el.innerHTML = '<div class="kv-stop-label"><b>' + esc(s.o.name || "Müşteri") + '</b><span>#' + esc(s.o.orderNo || s.o.id || "") + '</span></div>' +
        '<div class="kv-stop-pin"><span>' + s.idx + '</span></div>';
      el.style.transform = "translate(-50%,-100%)";                       // eski anchor:"bottom" karşılığı
      el.addEventListener("click", function (ev) { ev.stopPropagation(); tapStop(s); });
      stopEls.push(el);
      stopMarkers.push(addMarker(el, s.ll, { z: 1000, onClick: function () { tapStop(s); } }));
    });
  }
  function focusStop(s) {
    openSheet(s);
    setMode("free");
    // Eski davranış: alttan 230 px boşluk bırakıp durağı kalan alanın ortasına getir
    var z = Math.max(mlZoom(), 16.2), W = ui.canvas.clientWidth || 360, H = ui.canvas.clientHeight || 640;
    camSet({ center: centerFor(s.ll, z, W / 2, (H - 230) / 2), zoom: z, bearing: 0, pitch: 0, duration: 450 });
  }
  function openSheet(s) {
    var o = s.o, idx = stops.indexOf(s);
    var rows = "";
    if (o.address) rows += '<div class="kv-row"><i>📍</i><span>' + esc(o.address) + '</span></div>';
    if (o.phone) rows += '<div class="kv-row"><i>📞</i><span>' + esc(o.phone) + '</span></div>';
    if (o.customerNote && String(o.customerNote).trim()) rows += '<div class="kv-row note"><i>💬</i><span>' + esc(String(o.customerNote).trim()) + '</span></div>';
    if (o.confirmation) rows += '<div class="kv-row"><i>🔑</i><span>Onay kodu: <b>' + esc(o.confirmation) + '</b></span></div>';
    var pos = myPos(), dist = pos ? hav(pos, s.ll) : null;
    ui.sheet.innerHTML =
      '<div class="kv-sheet-head"><div class="kv-sheet-num">' + s.idx + '</div><div class="kv-sheet-title"><b>' + esc(o.name || "Müşteri") + '</b><span>#' + esc(o.orderNo || o.id || "") + (dist != null ? ' · ' + fmtDist(dist) : '') + '</span></div>' +
      '<div class="kv-sheet-amt">' + (o.amount != null && o.amount !== "" ? "₺" + esc(o.amount) : "") + '<small>' + esc(o.payment || "") + '</small></div>' +
      '<button type="button" class="kv-x" data-close aria-label="Kapat">✕</button></div>' +
      '<div class="kv-sheet-body">' + rows + '</div>' +
      '<div class="kv-sheet-actions">' +
      (o.phone ? '<button type="button" class="kv-act" data-phone="' + esc(o.phone) + '" data-order-no="' + esc(o.orderNo || "") + '" data-app-id="' + esc(o.externalAppId || "") + '">Ara</button>' : '') +
      '<button type="button" class="kv-act kv-act-primary" data-nav="' + esc(o.coordinate || (s.ll[1] + "," + s.ll[0])) + '">Navigasyon</button>' +
      '<button type="button" class="kv-act" data-zoom="' + idx + '">Yakınlaş</button></div>';
    ui.sheet.hidden = false;
    ui.panel.classList.add("hide");
    updateDock();
  }
  function closeSheet() { ui.sheet.hidden = true; ui.panel.classList.remove("hide"); updateDock(); }

  // ---------------------------------------------------------------- alt panel
  function svcHtml() {
    return '<div class="kv-svc"><span>Rota servisi' + (route ? '<small>Şu an ' + route.src + '</small>' : '') + '</span><div role="group" aria-label="Rota servisi">' + [["auto", "Otomatik"], ["valhalla", "Valhalla"], ["osrm", "OSRM"]].map(function (x) {
      return '<button type="button" data-svc="' + x[0] + '" aria-pressed="' + (svc === x[0]) + '">' + x[1] + '</button>'; }).join("") + '</div></div>';
  }
  function renderPanel() {
    if (hold) { skipped = true; return; }
    skipped = false; if (!ui.body) return;                            // sürüklerken liste yenilenmesin
    var html = "";
    if (!orders.length) {
      html = '<div class="kv-empty"><b>Süreçte sipariş yok</b><span>Siparişi teslime aldığında duraklar burada rota ile görünür.</span></div>' + svcHtml();
      ui.panel.classList.remove("open");
    } else {
      var next = stops[0];
      var rem = route ? Math.max(0, route.total - route.prog) : null;
      var eta = route && route.total ? route.dur * (rem / route.total) : null;
      html += '<div class="kv-sum"><div><b>' + stops.length + ' durak</b>' + (noCoord.length ? '<small> · ' + noCoord.length + ' koordinatsız</small>' : '') + '</div>' +
        '<div class="kv-sum-r" id="kvEta">' + (rem != null ? fmtDist(rem) + ' · ' + fmtDur(eta) : (routing ? 'Rota hesaplanıyor…' : '—')) + '</div></div>';
      if (next) html += '<div class="kv-next">Sıradaki: <b>' + esc(next.o.name || "Müşteri") + '</b> #' + esc(next.o.orderNo || "") + '</div>';
      html += '<div class="kv-list">' + (stops.length > 1 ? '<div class="kv-man"><span>' + (manual ? 'Sırayı sen verdin' : 'Sırayı değiştirmek için basılı tutup kaydır') + '</span>' + (manual ? '<button type="button" data-auto-order="1">Otomatik sıraya dön</button>' : '') + '</div>' : '') + stops.map(function (s, i) {
        var legTxt = route && route.legs[i] ? fmtDist(route.legs[i].dist) + ' · ' + fmtDur(route.legs[i].dur) : fmtDist(s.dist || 0);
        return '<button type="button" class="kv-li" data-stop="' + i + '"><span class="kv-li-n">' + s.idx + '</span><span class="kv-li-t"><b>' + esc(s.o.name || "Müşteri") + '</b><small>#' + esc(s.o.orderNo || "") + ' · ' + esc(s.o.address || "") + '</small></span><span class="kv-li-d">' + legTxt + '</span></button>';
      }).join("") + noCoord.map(function (o) { return '<button type="button" class="kv-li kv-li-no" data-loc="' + esc(o.id) + '"><span class="kv-li-n">–</span><span class="kv-li-t"><b>' + esc(o.name || "Müşteri") + '</b><small>#' + esc(o.orderNo || "") + ' · ' + (o._loc === "ask" ? "birden fazla yer var, seç" : o._loc === "busy" ? "konum aranıyor" : "konum yok, elle bul") + '</small></span></button>'; }).join("") + '</div>';
      html += svcHtml();
    }
    ui.body.innerHTML = html;
  }
  var lastEtaPaint = 0;
  function refreshPanelEta() {
    if (!route || Date.now() - lastEtaPaint < 1000) return;
    lastEtaPaint = Date.now();
    var el = ui.body && ui.body.querySelector("#kvEta"); if (!el) return;
    var rem = Math.max(0, route.total - route.prog), eta = route.total ? route.dur * (rem / route.total) : 0;
    el.textContent = fmtDist(rem) + " · " + fmtDur(eta);
  }

  // ---------------------------------------------------------------- kamera yardımcıları
  function fitAll() {
    if (picking) return;                                     // yer işaretlenirken harita yerinden oynamasın
    var pts = stops.map(function (s) { return s.ll; });
    var pos = myPos(); if (pos) pts.push(pos);
    couriers.forEach(function (c) { if (courierMks[c.id]) pts.push([c.lng, c.lat]); });
    if (!pts.length || !map) return;
    setMode("free");
    if (pts.length === 1) { camSet({ center: pts[0], zoom: 16, duration: 500 }); return; }
    // fitBounds karşılığı (eğim 0, yön 0): sınırları Mercator'da ölçüp zoom + merkez hesaplanır
    var x0 = 2, x1 = -1, y0 = 2, y1 = -1;
    pts.forEach(function (p) { var x = mx(p[0]), y = my(p[1]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    var W = ui.canvas.clientWidth || 360, H = ui.canvas.clientHeight || 640, pad = { top: 90, bottom: 190, left: 50, right: 70 };
    var aw = Math.max(50, W - pad.left - pad.right), ah = Math.max(50, H - pad.top - pad.bottom);
    var zy = Math.min(Math.log(aw / (256 * Math.max(x1 - x0, 1e-9))) / Math.LN2, Math.log(ah / (256 * Math.max(y1 - y0, 1e-9))) / Math.LN2);
    var z = clamp(zy - ZO(), 2, 17);
    var c = centerFor([ux((x0 + x1) / 2), uy((y0 + y1) / 2)], z, pad.left + aw / 2, pad.top + ah / 2);
    camSet({ center: c, zoom: z, bearing: 0, pitch: 0, duration: 600 });
  }
  var firstFixDone = false;
  function firstFix() {
    if (firstFixDone || !mapReady) return;
    firstFixDone = true;
    camZoom = 17;
    camSet({ center: [disp.lng, disp.lat], zoom: 17, bearing: 0, pitch: 0 });
    if (!meMarker) return;
    meMarker.update({ coordinates: [disp.lng, disp.lat] });
  }

  // ---------------------------------------------------------------- harita kurulumu
  function isDark() {
    try {
      var c = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255];
      return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 110;
    } catch (e) { return false; }
  }
  // ---- Harita teması: "auto" (uygulama temasını izler) | "light" | "dark" ----
  var THEME_KEY = "kv_map_theme_pref";
  function getThemePref() {
    try { var v = localStorage.getItem(THEME_KEY); if (v === "light" || v === "dark" || v === "auto") return v; } catch (e) {}
    return "auto";
  }
  // Uygulama teması koyu mu? ThemeEngine'in tema listesindeki "dark" bayrağı esas alınır (yoksa arka plan parlaklığına bakılır)
  function appIsDark() {
    try {
      if (window.KV && KV.Theme && KV.Theme.list && KV.Theme.current) {
        var id = KV.Theme.current(), l = KV.Theme.list();
        for (var i = 0; i < l.length; i++) if (l[i].id === id) return !!l[i].dark;
      }
    } catch (e) {}
    return isDark();
  }
  function effectiveTheme() { var p = getThemePref(); return p === "auto" ? (appIsDark() ? "dark" : "light") : p; }
  var appliedTheme = null;       // haritaya en son verdiğimiz tema (themeKey)
  var pal = null;                // seçili uygulama temasının harita paleti (null: özgün renkler)
  function themeKey() { return pal ? pal.key : effectiveTheme() === "dark" ? "D" : "L"; }
  var PAL_VARS = { route: "--kv-route", arrow: "--kv-arrow", disk: "--kv-disk", pin: "--kv-pin", pinText: "--kv-pin-t", pinNext: "--kv-pin-next", pinNextText: "--kv-pin-next-t", accent: "--kv-blue", on: "--kv-on" };
  var UI_VARS = { bg: "--kv-bg", ink: "--kv-ink", sub: "--kv-sub", line: "--kv-line" };
  function setVars(map, src) {
    for (var k in map) {
      if (src && src[k]) root.style.setProperty(map[k], src[k]); else root.style.removeProperty(map[k]);
    }
  }
  function applyTheme() {
    var th = effectiveTheme();
    try { pal = window.KV && KV.Theme && KV.Theme.mapPalette ? KV.Theme.mapPalette(th) : null; } catch (e) { pal = null; }
    if (root) {
      root.classList.toggle("kv-dark", th === "dark"); root.classList.toggle("kv-filter", !!CFG.darkFilter);
      setVars(PAL_VARS, pal); setVars(UI_VARS, pal && pal.ui);
    }
    return th;
  }
  // Haritanın kendi temasını (theme: "dark" | "light") değiştirir.
  // Dönüş: "live" (anında uygulandı) | "restart" (uygulama yeniden başlatılmalı) | "none" (harita henüz açılmadı, açılışta uygulanır)
  function applyMapTheme() {
    var th = applyTheme();
    if (!map || !mapReady) return "none";
    if (appliedTheme === themeKey()) return "live";
    try {
      map.update({ theme: th });
      refreshSchemeLayer(th); // Özel renkler Yandex'in yerleşik temasından bağımsız güncellensin.
      appliedTheme = themeKey();
      // Rota çizgilerini yeni temanın kontrastına göre yeniden çiz.
      routeFeats.forEach(function (r) {
        try { r.f.update({ style: routeStyle(r.props, mlZoom()) }); r.key = styleKey(r.props, mlZoom()); } catch (e) {}
      });
      return "live";
    } catch (e) {}
    return "restart";                                        // API temayı çalışırken değiştirmedi
  }
  function setThemePref(p) {
    if (p !== "light" && p !== "dark") p = "auto";
    try { localStorage.setItem(THEME_KEY, p); } catch (e) {}
    var r = applyMapTheme();
    if (r === "restart") {
      try { document.dispatchEvent(new CustomEvent("kv-restart-needed", { detail: { reason: "map-theme" } })); } catch (e) {}
    }
    return r;
  }
  // Uygulama teması (ThemeEngine) değişince harita da değişsin (açık/koyu sabitlenmişse vurgu rengi uyar)
  document.addEventListener("kv-theme-change", function () {
    setTimeout(function () {
      if (applyMapTheme() === "restart") {
        try { document.dispatchEvent(new CustomEvent("kv-restart-needed", { detail: { reason: "map-theme" } })); } catch (e) {}
      }
    }, 150);                                                  // ThemeEngine arka planı güncellesin diye kısa bekle
  });

  // Tüm dokunmatik hareketler (eski MapLibre ayarlarının karşılığı): tek parmak sürükle, iki parmak
  // yakınlaştır/döndür, iki parmak yukarı-aşağı = eğim, çift dokun = yakınlaş, iki parmakla dokun = uzaklaş,
  // çift dokun + sürükle = tek elle yakınlaştır
  var BEH_FULL = ["drag", "pinchZoom", "scrollZoom", "dblClick", "magnifier", "oneFingerZoom", "pinchRotate", "panTilt"];
  var BEH_SAFE = ["drag", "pinchZoom", "scrollZoom", "dblClick", "pinchRotate", "panTilt"];
  var behaviorsOn = BEH_FULL;
  var ZOOM_ACTS = { pinchZoom: 1, scrollZoom: 1, dblClick: 1, magnifier: 1, oneFingerZoom: 1 };


  // Açık/koyu harita paletleri: Google Maps ekran görüntülerinden uyarlanmıştır.
  function schemeCustomization(theme) {
    var dark = theme === "dark";
    var c = dark ? {
      land:"#1F3C5A", minor:"#647AAC", minorEdge:"#213C59",
      road:"#647AAC", roadEdge:"#213C59", major:"#7187B8",
      majorEdge:"#213C59", building:"#2A4C6F", buildingEdge:"#1B3148",
      park:"#133848", parkEdge:"#133848", vegetation:"#16394C",
      water:"#0E2A47", waterEdge:"#0E2A47", rail:"#404C66",
      railEdge:"#1B2A3F", roadText:"#D5DCEA", roadHalo:"#1B2A3F",
      adminText:"#D5DCEA", adminHalo:"#1B2A3F", poiText:"#B7C0D4",
      greenText:"#7FB5A8"
    } : {
      land:"#F5F5F3", minor:"#BFC7D5", minorEdge:"#BFC7D5",
      road:"#BAC3D3", roadEdge:"#BAC3D3", major:"#AFB9CB",
      majorEdge:"#9DAEC4", building:"#E8E9ED", buildingEdge:"#DADCE3",
      park:"#C9F0C6", parkEdge:"#BCE8B9", vegetation:"#DCF3D8",
      water:"#90DAEE", waterEdge:"#90DAEE", rail:"#C9CED6",
      railEdge:"#B9C0CA", roadText:"#4D5966", roadHalo:"#FFFFFF",
      adminText:"#46545E", adminHalo:"#F8F7F7", poiText:"#5F6B75",
      greenText:"#2E7D55"
    };
    if (pal) c = {
      land: pal.land, minor: pal.minor, minorEdge: pal.edge, road: pal.road, roadEdge: pal.edge, major: pal.major, majorEdge: pal.edge,
      building: pal.building, buildingEdge: pal.edge, park: pal.park, parkEdge: pal.park, vegetation: pal.park, water: pal.water, waterEdge: pal.water,
      rail: pal.edge, railEdge: pal.edge, roadText: pal.text, roadHalo: pal.halo, adminText: pal.text, adminHalo: pal.halo, poiText: pal.text, greenText: pal.text
    };
    function rule(tags, element, color, opacity) {
      var st = { color: color };
      if (opacity !== undefined) st.opacity = opacity;
      return { tags: { any: tags }, elements: element, stylers: [st] };
    }
    return {
      "render-3d": "off",
      style: [
        rule(["land"], "geometry.fill", c.land),
        rule(["road_5","road_6","road_7","road_minor"], "geometry.fill", c.minor),
        rule(["road_5","road_6","road_7","road_minor"], "geometry.outline", c.minorEdge, dark ? 0.9 : 0.8),
        rule(["road_3","road_4"], "geometry.fill", c.road),
        rule(["road_3","road_4"], "geometry.outline", c.roadEdge, dark ? 0.95 : 0.9),
        rule(["road_1","road_2"], "geometry.fill", c.major),
        rule(["road_1","road_2"], "geometry.outline", c.majorEdge, 1),
        rule(["building"], "geometry.fill", c.building),
        rule(["building"], "geometry.outline", c.buildingEdge, 0.9),
        rule(["park"], "geometry.fill", c.park),
        rule(["park"], "geometry.outline", c.parkEdge, 0.9),
        rule(["vegetation"], "geometry.fill", c.vegetation),
        rule(["water"], "geometry.fill", c.water),
        rule(["water"], "geometry.outline", c.waterEdge, 1),
        rule(["railway"], "geometry.fill", c.rail),
        rule(["railway"], "geometry.outline", c.railEdge, 0.9),
        rule(["road"], "label.text.fill", c.roadText),
        rule(["road"], "label.text.outline", c.roadHalo, 1),
        rule(["admin"], "label.text.fill", c.adminText),
        rule(["admin"], "label.text.outline", c.adminHalo, 1),
        rule(["park","water","vegetation"], "label.text.fill", c.greenText),
        rule(["poi"], "label.text.fill", c.poiText),
        // Google navigasyon görünümü: işletme/durak etiketleri ve kesik yaya yolları gizli
        { tags: { any: ["poi", "transit_location"] }, elements: "label", stylers: [{ visibility: "off" }] },
        { tags: { any: ["path"] }, elements: "geometry", stylers: [{ visibility: "off" }] }
      ]
    };
  }
  var schemeLayer = null;
  function createSchemeLayer(theme) {
    return new ym.YMapDefaultSchemeLayer({ customization: schemeCustomization(theme) });
  }
  function refreshSchemeLayer(theme) {
    if (!map || !ym) return;
    try {
      if (schemeLayer) map.removeChild(schemeLayer);
      schemeLayer = createSchemeLayer(theme);
      map.addChild(schemeLayer);
    } catch (e) {}
  }

  function initMap() {
    ym = window.ymaps3;
    // WebGL yoksa (eski/yazılım render) kullanıcıya net mesaj ver
    try {
      var probe = document.createElement("canvas");
      if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) throw new Error("webgl yok");
    } catch (e) { showFatal("Bu cihazda WebGL desteklenmiyor", "Android System WebView / Chrome'u Play Store'dan güncelleyin."); return; }

    var mapTheme = applyTheme();
    appliedTheme = themeKey();
    var props = {
      theme: mapTheme,   // "dark" | "light" — koyu uygulama temasında harita da koyu açılır
      location: { center: CFG.startCenter, zoom: CFG.startZoom + ZO() },
      camera: { tilt: 0, azimuth: 0 },
      mode: "vector",        // eğim + dönüş yalnızca vektör modunda çalışır
      behaviors: BEH_FULL,
      copyrightsPosition: "top left"        // alt paneli ve düğmeleri kapatmasın
    };
    try {
      try { map = new ym.YMap(ui.canvas, props); }
      catch (e1) { behaviorsOn = BEH_SAFE; props.behaviors = BEH_SAFE; map = new ym.YMap(ui.canvas, props); }


schemeLayer = createSchemeLayer(mapTheme);
      map.addChild(schemeLayer);


      map.addChild(new ym.YMapDefaultFeaturesLayer({}));
    } catch (e) { map = null; showFatal("Harita başlatılamadı", String(e && e.message || e)); if (window.KVDiag) KVDiag.report("harita", "Harita başlatılamadı: " + (e && e.message || e), { stack: e && e.stack }); return; }

    // Kenarlardan başlayan dokunuş sayfa geçişi içindir: harita o dokunuşu sahiplenmesin
    var edgeOff = false;
    function edgeRestore() { if (edgeOff) { edgeOff = false; try { map.setBehaviors(behaviorsOn); } catch (e) {} } }
    root.addEventListener("touchstart", function (e) {
      touching = true; lastTouchEvt = Date.now(); touchN = e.touches ? e.touches.length : 1;
      var x = e.touches && e.touches[0] ? e.touches[0].clientX : 100;
      if (map && e.touches.length === 1 && (x < 28 || x > window.innerWidth - 28)) { edgeOff = true; try { map.setBehaviors([]); } catch (x2) {} }
    }, { capture: true, passive: true });
    root.addEventListener("touchmove", function (e) { lastTouchEvt = Date.now(); if (e.touches) touchN = e.touches.length; }, { capture: true, passive: true });
    // Takip/yön modunda iki parmakla zoom yapınca Yandex merkezi parmakların altına kaydırır (eski MapLibre
    // sürümünde zoom ekran merkezi etrafındaydı). Parmak kalkınca kamerayı ani zıplatmadan konuma geri süz.
    function touchEnd(e) {
      touchN = e.touches ? e.touches.length : 0;
      if (!e.touches || e.touches.length === 0) { if (touching && mode !== "free") recenter = true; touching = false; }
      edgeRestore();
    }
    root.addEventListener("touchend", touchEnd, true);
    root.addEventListener("touchcancel", touchEnd, true);

    // Kullanıcı hareketleri: sürükle → serbest mod; döndür/eğ → takip; zoom → 25 sn otomatik zoom durur
    map.addChild(new ym.YMapListener({
      layer: "any",
      onActionStart: function (e) {
        var t = (typeof e === "string") ? e : (e && (e.type || e.behavior));
        try { console.info("[KVMap] action " + t + " touches=" + touchN + " mode=" + mode); } catch (x) {}
        if (t === "drag") {
          // İki parmakla zoom/döndürme sırasında Yandex "drag" da tetikleyebilir: yalnızca tek parmak sürüklemesi serbest moda geçirir
          if (touchN >= 2) return;
          userMovedAfterRoute = true; setMode("free");
        }
        else if (t === "pinchRotate" || t === "panTilt") {
          // Yandex iki parmaklı HER harekette (sadece zoom bile) bu olayları tetikliyor. Hemen takip moduna
          // geçmek yön modunu (haritanın gidiş yönüne dönmesini) bozuyordu: gerçekten döndürme/eğme olursa onUpdate'te anla.
          gestStart = { az: camBearing(), pitch: camPitch() };
        }
        else if (t === "mouseRotate" || t === "mouseTilt") { if (mode === "heading") setMode("follow"); }
        else if (ZOOM_ACTS[t]) userZoomUntil = Date.now() + 25000;
      },
      onActionEnd: function () { gestStart = null; },
      onUpdate: function () {
        refreshRouteWidths(); updateCompass();
        // Parmaklar gerçekten haritayı çevirdi/eğdiyse (eşik 6°) takip moduna geç; sadece zoom ise yön modu sürer
        if (gestStart && mode === "heading") {
          if (Math.abs(angDiff(gestStart.az, camBearing())) > 6 || Math.abs(camPitch() - gestStart.pitch) > 6) { gestStart = null; setMode("follow"); }
        }
      },
      onClick: function (obj, ev) { if (picking) { pickAt(ev && ev.coordinates); return; } if (Date.now() - lastStopTap < 500) return; closeSheet(); ui.panel.classList.remove("open"); }
    }));

    killYandexPromo();

    meEl = document.createElement("div"); meEl.className = "kv-me";
    meEl.innerHTML = '<div class="kv-me-cone-wrap"><div class="kv-me-cone"></div></div><div class="kv-me-acc"></div><div class="kv-me-dot"></div>' +
      '<div class="kv-me-nav"><div class="kv-me-disk"></div><svg class="kv-me-arrow" viewBox="0 0 40 40"><path d="M20 4L35 34L20 27L5 34Z"/></svg></div>';
    meEl.style.transform = "translate(-50%,-50%)";                         // eski anchor:"center" karşılığı
    meMarker = addMarker(meEl, CFG.startCenter, { z: 2000, passive: true });
    meEl.style.visibility = "hidden";
    mapReady = true;
    diag("");
    if (disp.ready) { meEl.style.visibility = "visible"; firstFix(); }
    renderStopMarkers(); renderCouriers(); planStops(true); requestRoute("init");
    resizeSoon();

    try { ui.canvas.addEventListener("webglcontextlost", function (ev) { try { ev.preventDefault(); } catch (x) {} diag("<b>WebGL bağlamı kayboldu</b><span>Haritayı yeniden açın.</span>", true); }, true); } catch (x) {}
    if (CFG.debug && ui.dbg) {
      ui.dbg.hidden = false;
      setInterval(function () {
        if (!map) return;
        try {
          var ct = map.center;
          ui.dbg.textContent = "yandex v3 | z" + mlZoom().toFixed(1) + " (y" + map.zoom.toFixed(1) + ") p" + camPitch().toFixed(0) + " b" + camBearing().toFixed(0) +
            " | ctr " + ct[1].toFixed(4) + "," + ct[0].toFixed(4) + " | ready " + (mapReady ? 1 : 0) + " | mode " + mode + " vis " + (visible ? 1 : 0) +
            " disp " + (disp.ready ? disp.lat.toFixed(4) + "," + disp.lng.toFixed(4) : "-") + " | margin " + marginT + "/" + marginB;
        } catch (x) { ui.dbg.textContent = "dbg: " + x.message; }
      }, 1000);
    }
  }
  // Yandex'in kendi "Открыть Яндекс Карты" (Yandex Haritalar'da aç) butonu: alttaki "Ara" / "Navigasyon"
  // düğmelerinin üstüne biniyor ve dokununca WebView'a intent://maps.yandex.ru... adresi yüklenip
  // "Web sayfası mevcut değil (ERR_UNKNOWN_URL_SCHEME)" hatası çıkıyordu. Butonu kaldırır, o adreslere giden
  // tıklamaları da engeller. (Yandex logosu/telif yazısı yerinde kalır; Java tarafında ayrıca engellenir.)
  var PROMO_RE = /Открыть\s+Яндекс|Open\s+(?:in\s+)?Yandex\s*Maps|Yandex\s*Haritalar.{0,12}\s*a[çc]/i;
  var BAD_HREF = /^\s*(?:intent|yandexmaps|yandexnavi|yandexmaps-?\w*|market):/i;
  var promoTimer = 0, promoObs = null, promoClickBound = false;
  function hidePromoNow() {
    try {
      var list = document.querySelectorAll("a,button,span,div,p");
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.firstElementChild && !(el.tagName === "A" || el.tagName === "BUTTON")) continue;
        if (el.closest && el.closest("#kvMapRoot .kv-sheet, #kvMapRoot .kv-panel, #kvMapRoot .kv-map-btns, #kvMapRoot .kv-chip")) continue;
        var tx = el.textContent || "";
        var bad = tx.length < 60 && PROMO_RE.test(tx);
        if (!bad && el.tagName === "A") bad = BAD_HREF.test(el.getAttribute("href") || "");
        if (!bad) continue;
        var t = el.closest ? (el.closest("a,button,[role='button']") || el) : el;
        // Aynı yazıyı taşıyan sarmalayıcı kapsayıcıları da gizle (boş beyaz hap kalmasın)
        for (var up = 0; up < 4 && t.parentElement && t.parentElement !== document.body && t.parentElement !== root && t.parentElement !== ui.canvas; up++) {
          if ((t.parentElement.textContent || "").trim() === tx.trim()) t = t.parentElement; else break;
        }
        t.style.setProperty("display", "none", "important");
      }
    } catch (e) {}
  }
  function killYandexPromo() {
    if (!promoClickBound) {
      promoClickBound = true;
      document.addEventListener("click", function (e) {
        try {
          var a = e.target && e.target.closest && e.target.closest("a[href]");
          if (a && BAD_HREF.test(a.getAttribute("href") || "")) { e.preventDefault(); e.stopPropagation(); }
        } catch (x) {}
      }, true);
    }
    hidePromoNow();
    if (promoObs || !window.MutationObserver) return;
    promoObs = new MutationObserver(function () {
      if (promoTimer) return;
      promoTimer = setTimeout(function () { promoTimer = 0; hidePromoNow(); }, 250);
    });
    promoObs.observe(document.body, { childList: true, subtree: true });
    setTimeout(hidePromoNow, 800); setTimeout(hidePromoNow, 2500);
  }

  // Ekranın ortasında görünen durum/hata kutusu (alt panel tab çubuğunun altında kalabiliyor)
  function diag(html, retry) {
    if (!ui.diag) return;
    if (!html) { ui.diag.hidden = true; ui.diag.innerHTML = ""; return; }
    ui.diag.innerHTML = html + (retry ? '<button type="button" class="kv-act kv-act-primary kv-retry" id="kvRetry">Tekrar dene</button>' : "");
    ui.diag.hidden = false;
    var b = ui.diag.querySelector("#kvRetry");
    if (b) b.addEventListener("click", function () { diag("<b>Yeniden deneniyor…</b>"); libPromise = null; libErrors = []; started = false; start(); });
  }
  function showFatal(title, sub) {
    diag('<b>' + esc(title) + '</b><span>' + esc(sub || "") + '</span>', true);
  }
  // Tab çubuğu sayfanın üstüne biniyorsa harita alanını onun üstünde bitir
  function fixOverlap() {
    try {
      var nav = document.getElementById("bottomNav"), pg = document.getElementById("kvMapPage");
      if (!nav || !pg || nav.hidden) { root.style.bottom = "0px"; return; }
      var ov = Math.max(0, Math.round(pg.getBoundingClientRect().bottom - nav.getBoundingClientRect().top));
      root.style.bottom = ov + "px";
    } catch (e) {}
  }
  function resizeSoon() { fixOverlap(); setTimeout(fixOverlap, 60); setTimeout(fixOverlap, 340); }  // Yandex kapsayıcı boyutunu kendisi izler

  // ---------------------------------------------------------------- yaşam döngüsü
  function start() {
    if (started) return; started = true;
    root = document.getElementById("kvMapRoot"); if (!root) return;
    buildUI(); applyTheme(); updateStatus();
    ui.body.innerHTML = '<div class="kv-empty"><b>Harita yükleniyor…</b></div>';
    startGps();
    loadLib().then(function () { initMap(); if (map) renderPanel(); }, function () {
      showFatal("Harita kütüphanesi yüklenemedi", libErrors.join("  |  "));
      if (window.KVDiag && navigator.onLine !== false) KVDiag.report("harita", "Yandex haritası yüklenemedi: " + (libErrors[libErrors.length - 1] || ""));
      started = false;
    });
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  document.addEventListener("kv-page-change", function (e) {
    var idx = e.detail && e.detail.index;
    visible = idx === PAGE_INDEX;
    if (visible) { justShown = true; start(); applyTheme(); resizeSoon(); lastFrame = 0; if (!rafId) rafId = requestAnimationFrame(frame); }
  });
  document.addEventListener("kv-active-orders", function (e) {
    orders = (e.detail || []).slice();
    if (!started) return;
    if (!mapReady) { return; }
    var changed = planStops(false);
    if (changed) { clearTimeout(routeTimer); requestRoute("orders"); }
    else renderPanel();
  });
  window.addEventListener("resize", function () { if (map) resizeSoon(); });

  // ---------------------------------------------------------------- haritadan yer işaretleme
  var picking = null;
  function pickAt(ll) {
    if (!picking || !ll) return;
    picking.ll = [ll[0], ll[1]];
    if (picking.mk) picking.mk.update({ coordinates: picking.ll });
    else { var el = document.createElement("div"); el.className = "kv-pick-pin"; el.innerHTML = '<svg viewBox="0 0 24 32" width="34" height="45"><path d="M12 31C12 31 23 19 23 11.5A11 11 0 0 0 1 11.5C1 19 12 31 12 31Z"/><circle cx="12" cy="11.5" r="4.2"/></svg>'; picking.mk = addMarker(el, picking.ll, { z: 5000, passive: true }); }
    picking.bar.querySelector(".ok").disabled = false;
    picking.bar.querySelector("b").textContent = "Doğru yer burası mı?";
  }
  function endPick() {
    if (!picking) return false;
    clearInterval(picking.wait); picking.bar.remove(); root.classList.remove("kv-picking");
    if (picking.mk) try { map.removeChild(picking.mk); } catch (e) {}
    picking = null; return true;
  }
  function pick(o) {
    endPick();
    if (window.KuryeApp) KuryeApp.showPage("map");
    if (!root) return;
    var bar = document.createElement("div"); bar.className = "kv-pick";
    bar.innerHTML = '<b>Haritada yerine dokun</b><p>' + esc(o.title) + '</p><div><button type="button">Vazgeç</button><button type="button" class="ok" disabled>Bu yeri kullan</button></div>';
    picking = { bar: bar, ll: null, mk: null, wait: 0 };
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (!b.classList.contains("ok")) return void endPick();
      var ll = picking.ll; if (o.done(ll) !== false) endPick();
    });
    root.appendChild(bar); root.classList.add("kv-picking");
    var go = function () { if (!mapReady || !picking) return false; closeSheet(); setMode("free"); camSet({ center: o.start, zoom: 16, bearing: 0, pitch: 0, duration: 400 }); return true; };
    if (go()) return;
    var mine = picking;
    mine.wait = setInterval(function () {
      if (picking !== mine) { clearInterval(mine.wait); return; }
      if (go()) { clearInterval(mine.wait); return; }
      if (ui.msg && !ui.msg.hidden) { endPick(); if (window.Android && Android.showMessage) Android.showMessage("Harita açılamadı. Yazarak ara ya da koordinat yapıştır."); }
    }, 300);
  }

  window.KVMap = {
    here: function () { return K ? { ll: [K.lng, K.lat], speed: vel || 0, at: K.t } : null; },   // teslim noktasını öğrenmek için (AddressFinder.js)
    pick: pick,
    cancelPick: endPick,
    pushLocation: pushFix,
    refit: function () { if (map) fitAll(); },
    replan: function () { if (mapReady) { planStops(true); requestRoute("manual"); } },
    config: CFG,
    getThemePref: getThemePref,
    setThemePref: setThemePref,
    _t: { parseCoord: parseCoord, nearestOnLine: nearestOnLine, hav: hav, brg: brg, pushFix: pushFix }
  };
})();


