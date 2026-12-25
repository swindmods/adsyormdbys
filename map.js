/* =====================================================================
 * KURYE HARİTASI  (Süreçte ↔ Tamamlanan arasındaki sayfa)
 *  - Google Maps JavaScript API (vektör harita, eğim + dönüş) — Java tarafına kütüphane eklemek gerekmez
 *  - Yüksek doğruluklu konum + Kalman filtresi + tahmin (dead-reckoning)
 *    + rotaya yapışma + 60fps yumuşatma  => "yağ gibi" akan konum noktası
 *  - Kuryenin üzerindeki siparişler TOPLAM YOLU EN KISA olacak sırada gezilir, tek rota çizilir
 *  - Rotadan çıkınca yeniden rota (günlük bedava hakkı korumak için sayılı)
 *  - Duraklarda müşteri adı + sipariş no, dokununca adres detayı
 *
 *  Ayarlar window.KV_MAP_CONFIG ile değiştirilebilir (stil, rota sunucusu, eşikler).
 * ===================================================================== */
(function () {
  "use strict";

  var CFG = {
    // ===== GOOGLE =====
    // Anahtar Google Cloud > Credentials altında. Web sitesi kısıtı: https://appassets.androidplatform.net/* ve web adresi.
    googleKey: "AIzaSyC0XcCpZSb4dYt5wJowwt3WBx5CI0yllZk",
    lang: "tr_TR",           // harita yazıları Türkçe
    // Eski koddaki tüm zoom değerleri MapLibre ölçeğindeydi (512 px dünya). Yandex 256 px dünya kullanır,
    // aynı görüntü için +1 eklenir. Kamera davranışı (17.6, 17.1 ... zoomları) bu sayede birebir korunur.
    zoomOffset: 1,
    // Dönüş yönü ters çıkarsa (harita sağa dönerken sola dönüyorsa) -1 yapın.
    azimuthSign: 1,
    focal: 2.29,              // kamera odak uzaklığı / harita yüksekliği (eğimli bakışta boşluk hesabı)
    declination: 6,          // Erzincan'da pusula ile gerçek kuzey arasındaki fark (derece)
    libTimeoutMs: 15000,
    debug: false,             // haritanın üstünde küçük teşhis satırı (sorun çözülünce false yapın)
    offRouteMeters: 30,      // rotadan bu kadar sapınca yeniden rota
    arriveMeters: 30,        // durağa bu kadar yaklaşınca "vardınız"
    maxAccuracyFix: 60,      // bundan kötü doğruluktaki konumlar (ilk hariç) yok sayılır
    // Harita yalnız Erzincan ili ve ilçelerinde gezer (Kemaliye, İliç, Refahiye, Tercan, Çayırlı, Otlukbeli, Kemah, Üzümlü). null: sınırsız
    bounds: { south: 38.95, west: 38.15, north: 40.2, east: 40.85 },
    startCenter: [39.4915, 39.7534], // Erzincan merkez (konum gelene kadar)
    startZoom: 11.5
  };
  if (window.KV_MAP_CONFIG) for (var ck in window.KV_MAP_CONFIG) CFG[ck] = window.KV_MAP_CONFIG[ck];

  var PAGE_INDEX = 2;
  var ym = null, map = null, root = null, ui = {};
  var mapReady = false, started = false, visible = false, rafId = 0;
  var mode = "follow";            // free | follow | heading  (Google: açılışta kuzey yukarı, sipariş üstüne düşünce sürüş görünümü kendiliğinden başlar)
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
  // Google Maps JavaScript API klasik <script> ile yüklenir; hazır olunca callback çağrılır.
  var libPromise = null, libErrors = [];
  window.gm_authFailure = function () {                        // anahtar reddedilirse Google bunu çağırır
    libErrors.push("Google anahtarı bu uygulamada kabul edilmedi");
    if (window.KVDiag) KVDiag.report("harita", "Google harita anahtarı reddedildi (kısıt ya da faturalandırma)");
    if (root) showFatal("Google haritası açılmadı", "Anahtar kabul edilmedi. Yöneticiye haber ver.");
  };
  // Ekran 2,5-3 kat yoğunlukta çizilince grafik işi ikiye katlanıyor: 2 kat gözle aynı. Telefon yavaş çıkarsa 1,5.
  var PERF_KEY = "kv_map_perf_v1", perf = 0;
  try { perf = +localStorage.getItem(PERF_KEY) || 0; } catch (e) {}
  function capPixels() {
    var real = window.devicePixelRatio || 1, cap = perf >= 2 ? 1.5 : 2;
    if (real > cap) try { Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: function () { return cap; } }); } catch (e) {}
  }
  function loadLib() {
    if (ym) return Promise.resolve(ym);
    if (libPromise) return libPromise;
    diag("<b>Harita yükleniyor…</b>"); capPixels();
    libPromise = new Promise(function (resolve, reject) {
      var done = false, s = document.createElement("script"), timer = 0;
      function fail(msg) {
        if (done) return; done = true; clearTimeout(timer);
        try { s.remove(); } catch (e) {}
        libErrors.push(msg); console.error("[GoogleMap] " + msg); reject(new Error(msg));
      }
      window.kvGoogleReady = function () {
        if (done) return; done = true; clearTimeout(timer);
        try { resolve(ym = googleEngine()); } catch (e) { reject(e); }
      };
      if (window.google && google.maps && google.maps.Map) return window.kvGoogleReady();
      var n = document.querySelector("script[nonce]");
      if (n && (n.nonce || n.getAttribute("nonce"))) s.setAttribute("nonce", n.nonce || n.getAttribute("nonce"));
      s.async = true; s.referrerPolicy = "origin";
      s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(CFG.googleKey) + "&v=quarterly&language=tr&region=TR&loading=async&callback=kvGoogleReady";
      s.onerror = function () { fail("Google harita dosyası indirilemedi"); };
      timer = setTimeout(function () { fail("Google haritası " + CFG.libTimeoutMs / 1000 + " saniyede açılmadı"); }, CFG.libTimeoutMs);
      document.head.appendChild(s);
    });
    libPromise.catch(function () { libPromise = null; });
    return libPromise;
  }

  // ---------------------------------------------------------------- Google Maps motoru
  // Google haritasını, aşağıdaki kodun kullandığı küçük arayüze (YMap, YMapFeature, YMapMarker, YMapListener) uyarlar.
  // center = [lng,lat], azimuth ve tilt radyan. Alt/üst boşluk (setMargin) kamerayı kaydırarak uygulanır.
  function googleEngine() {
    var gm = google.maps;
    function mercX(l) { return (l + 180) / 360; }
    function mercY(a) { var s = Math.sin(clamp(a, -85, 85) * D2R); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); }
    function invX(x) { return x * 360 - 180; }
    function invY(y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / D2R; }

    function YMap(el, p) {
      var self = this;
      this.el = el; this.kids = []; this.lines = []; this.marks = []; this.tw = {}; this.eyo = 0; this.own = 0;
      this.center = p.location.center.slice(); this.zoom = p.location.zoom; this.azimuth = 0; this.tilt = 0;
      this.tiltRange = [0, 60 * D2R];
      this.g = new gm.Map(el, {
        center: { lat: this.center[1], lng: this.center[0] }, zoom: this.zoom, heading: 0, tilt: 0,
        renderingType: gm.RenderingType ? gm.RenderingType.VECTOR : "VECTOR",
        mapTypeId: "kurye", restriction: CFG.bounds ? { latLngBounds: CFG.bounds, strictBounds: false } : null, disableDefaultUI: true, clickableIcons: false, keyboardShortcuts: false, gestureHandling: "greedy", isFractionalZoomEnabled: true,
        headingInteractionEnabled: true, tiltInteractionEnabled: true, backgroundColor: p.dark ? "#1f2733" : "#f1f3f4", colorScheme: p.dark ? "DARK" : "LIGHT"
      });
      // 3 boyutlu binalar kapalı: hem sade hem telefonu yormuyor
      this.g.mapTypes.set("kurye", new gm.StyledMapType([{ featureType: "landscape.natural", elementType: "geometry.fill", stylers: [{ color: p.dark ? "#1f2a38" : "#f3f4f6" }] }, { featureType: "landscape.man_made", elementType: "geometry", stylers: [{ visibility: "off" }] }], { name: "Kurye" }));
      this.hud = document.createElement("div"); this.hud.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:1;pointer-events:none"; el.parentNode.insertBefore(this.hud, el.nextSibling);
      // İğneler tek katmanda durur; harita her kıpırdadığında yerleri birlikte güncellenir
      var O = function () {}; O.prototype = new gm.OverlayView();
      O.prototype.onAdd = function () { self.pane = this.getPanes().overlayMouseTarget; self.marks.forEach(function (m) { if (!m.pinned) self.pane.appendChild(m.host); }); };
      O.prototype.draw = function () { self.placeAll(); };
      O.prototype.onRemove = function () {};
      this.ov = new O(); this.ov.setMap(this.g);
      ["center_changed", "zoom_changed", "heading_changed", "tilt_changed"].forEach(function (n) { self.g.addListener(n, function () { self.read(); }); });
      this.g.addListener("dragstart", function () { self.stop(); self.fire("onActionStart", "drag"); });
      this.g.addListener("dragend", function () { self.fire("onActionEnd", "drag"); });
      this.g.addListener("click", function (e) { if (e.latLng) self.fire("onClick", null, { coordinates: [e.latLng.lng(), e.latLng.lat()] }); });
      el.addEventListener("touchstart", function (e) { if (e.touches.length === 2) { self.stop(); self.pinch = self.zoom; self.fire("onActionStart", "pinchRotate"); } }, { passive: true, capture: true });
      function up(e) { if (self.pinch != null && e.touches.length < 2) { self.pinch = null; self.fire("onActionEnd", "pinchRotate"); } }
      el.addEventListener("touchend", up, { passive: true, capture: true }); el.addEventListener("touchcancel", up, { passive: true, capture: true });
      el.addEventListener("wheel", function () { self.stop(); self.fire("onActionStart", "scrollZoom"); }, { passive: true, capture: true });
    }
    YMap.prototype = {
      fire: function (n, a, b) { this.kids.forEach(function (k) { if (k.ls && k.ls[n]) k.ls[n](a, b); }); },
      stop: function () { this.tw = {}; if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; },
      // Ekranda merkezin eyo piksel altındaki yer noktası: dünya koordinatında kayma (eğim dahil)
      shift: function (z, az, tilt) {
        var v = this.eyo; if (!v) return [0, 0];
        var f = CFG.focal * (this.el.clientHeight || 640), g = v * f / (f * Math.cos(tilt) + v * Math.sin(tilt)), w = 256 * Math.pow(2, z);
        return [-g * Math.sin(az) / w, g * Math.cos(az) / w];
      },
      read: function () {                                       // kullanıcının oynattığı kamerayı oku
        if (this.own) return;
        this.sent = null;
        var c = this.g.getCenter(), z = this.g.getZoom(); if (!c || z == null) return;
        this.zoom = z; this.azimuth = (this.g.getHeading() || 0) * D2R; this.tilt = (this.g.getTilt() || 0) * D2R;
        var s = this.shift(z, this.azimuth, this.tilt);
        this.center = [invX(mercX(c.lng()) + s[0]), invY(mercY(c.lat()) + s[1])];
        if (this.pinch != null && Math.abs(z - this.pinch) > 0.05) { this.pinch = z; this.fire("onActionStart", "pinchZoom"); }
        this.fire("onUpdate");
      },
      push: function () {
        var q = this.sent, H = this.el.clientHeight, w = 256 * Math.pow(2, this.zoom), da = q && Math.abs(q.a - this.azimuth) % (2 * Math.PI);
        if (q && q.H === H && q.e === this.eyo && Math.abs(q.z - this.zoom) < 0.0015 && Math.min(da, 2 * Math.PI - da) < 0.0012 && Math.abs(q.t - this.tilt) < 0.0012
          && Math.abs(mercX(q.c[0]) - mercX(this.center[0])) * w < 0.12 && Math.abs(mercY(q.c[1]) - mercY(this.center[1])) * w < 0.12) return;
        this.sent = { c: this.center.slice(), z: this.zoom, a: this.azimuth, t: this.tilt, e: this.eyo, H: H };
        var s = this.shift(this.zoom, this.azimuth, this.tilt);
        this.own = 1;
        try {
          this.g.moveCamera({ center: { lat: invY(mercY(this.center[1]) - s[1]), lng: invX(mercX(this.center[0]) - s[0]) }, zoom: this.zoom, heading: ((this.azimuth / D2R) % 360 + 360) % 360, tilt: this.tilt / D2R });
        } finally { this.own = 0; }
        this.fire("onUpdate");
      },
      step: function () {
        var now = performance.now(), live = false, self = this;
        Object.keys(this.tw).forEach(function (k) {
          var w = self.tw[k], f = Math.min(1, (now - w.t) / w.d), e = 1 - Math.pow(1 - f, 3);
          self[k] = k === "center" ? [w.a[0] + (w.b[0] - w.a[0]) * e, w.a[1] + (w.b[1] - w.a[1]) * e] : w.a + (w.b - w.a) * e;
          if (f >= 1) delete self.tw[k]; else live = true;
        });
        this.push(); this.raf = live ? requestAnimationFrame(function () { self.step(); }) : 0;
      },
      put: function (k, v, d) {
        if (d > 30) {
          if (k === "azimuth") { var a = this.azimuth, df = (v - a) % (2 * Math.PI); v = a + (df > Math.PI ? df - 2 * Math.PI : df < -Math.PI ? df + 2 * Math.PI : df); }
          this.tw[k] = { a: k === "center" ? this.center.slice() : this[k], b: v, t: performance.now(), d: d };
        } else { delete this.tw[k]; this[k] = v; }
      },
      update: function (o) {
        var l = o.location, c = o.camera, self = this;
        if (l) { if (l.center) this.put("center", l.center, l.duration || 0); if (l.zoom != null) this.put("zoom", l.zoom, l.duration || 0); }
        if (c) { if (c.azimuth != null) this.put("azimuth", c.azimuth, c.duration || 0); if (c.tilt != null) this.put("tilt", c.tilt, c.duration || 0); }
        if (!l && !c) return;
        if (!Object.keys(this.tw).length) this.push(); else if (!this.raf) this.raf = requestAnimationFrame(function () { self.step(); });
      },
      setMargin: function (m) { this.eyo = (m[0] - m[2]) / 2; },
      setBehaviors: function (b) { this.g.setOptions({ gestureHandling: b.length ? "greedy" : "none" }); },
      placeAll: function () { var p = this.ov.getProjection(); if (p) for (var i = 0; i < this.marks.length; i++) this.marks[i].place(p); },
      addChild: function (k) { k.attach(this); return this; },
      removeChild: function (k) { k.detach(this); return this; }
    };

    function YMapMarker(p, host) {
      this.p = p; this.host = host;
      host.style.cssText += ";position:absolute;left:0;top:0;will-change:transform";
      if (!p.onClick) return;
      // Google dokunuşun "click" olayını bazen yutuyor: kısa ve kıpırtısız dokunuş da tıklama sayılır
      var d = null, last = 0;
      function hit(e) { if (Date.now() - last < 500) return; last = Date.now(); p.onClick(e); }
      host.addEventListener("pointerdown", function (e) { d = { x: e.clientX, y: e.clientY, t: Date.now() }; });
      host.addEventListener("pointerup", function (e) { if (d && Date.now() - d.t < 600 && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 14) hit(e); d = null; });
      host.addEventListener("click", function (e) { e.stopPropagation(); hit(e); });
    }
    YMapMarker.prototype = {
      attach: function (m) { this.m = m; this.host.style.zIndex = this.p.zIndex || 0; m.marks.push(this); if (m.pane) m.pane.appendChild(this.host); this.move(); },
      detach: function (m) { var i = m.marks.indexOf(this); if (i >= 0) m.marks.splice(i, 1); this.host.remove(); this.m = null; },
      update: function (o) { if (o.coordinates) { this.p.coordinates = o.coordinates; if (!this.pinned) this.move(); } },
      pin: function (on) {
        var m = this.m; if (!m) return;
        if (on !== !!this.pinned) {
          this.pinned = on;
          if (on) m.hud.appendChild(this.host); else if (m.pane) { m.pane.appendChild(this.host); this.at = ""; this.move(); }
        }
        if (on) { var t = "translate3d(" + (m.el.clientWidth / 2).toFixed(1) + "px," + (m.el.clientHeight / 2 + m.eyo).toFixed(1) + "px,0)"; if (t !== this.at) this.host.style.transform = this.at = t; }
      },
      move: function () { var p = this.m && this.m.ov.getProjection(); if (p) this.place(p); },
      place: function (p) {
        if (this.pinned) return;
        var c = this.p.coordinates, q = p.fromLatLngToDivPixel(new gm.LatLng(c[1], c[0])), t = q && "translate3d(" + q.x.toFixed(1) + "px," + q.y.toFixed(1) + "px,0)";
        if (t && t !== this.at) this.host.style.transform = this.at = t;
      }
    };

    var zSeq = 1;
    function YMapFeature(o) { this.geometry = o.geometry; this.style = o.style; this.onClick = o.onClick; this.base = o.base || 100; this.z = zSeq++; this.ln = []; }
    YMapFeature.prototype = {
      path: function () { return this.geometry.coordinates.map(function (c) { return { lat: c[1], lng: c[0] }; }); },
      paint: function () {
        var self = this, st = this.style.stroke, path = this.path();
        // Dizide ilk çizgi üstte, ikincisi kenarlık
        while (this.ln.length > st.length) this.ln.pop().setMap(null);
        st.forEach(function (s, i) {
          var o = { path: path, clickable: !!self.onClick, zIndex: self.base - (self.z % 40) + (i ? 0 : 50), strokeColor: s.color, strokeWeight: s.width, strokeOpacity: 1, icons: [] };
          if (s.dash) {
            o.strokeOpacity = 0;
            o.icons = [{ icon: s.dash[0] < 4 ? { path: gm.SymbolPath.CIRCLE, scale: s.width / 2, fillOpacity: 1, fillColor: s.color, strokeOpacity: 0 } : { path: "M 0,-1 0,1", scale: s.width * 0.75, strokeOpacity: 1, strokeColor: s.color, strokeWeight: s.width }, offset: "0", repeat: (s.dash[0] + s.dash[1] + 4) + "px" }];
          }
          if (self.ln[i]) self.ln[i].setOptions(o); else { self.ln[i] = new gm.Polyline(o); if (self.onClick) self.ln[i].addListener("click", self.onClick); if (self.m) self.ln[i].setMap(self.m.g); }
        });
      },
      attach: function (m) { this.m = m; this.paint(); },
      detach: function () { this.ln.forEach(function (l) { l.setMap(null); }); this.ln = []; this.m = null; },
      update: function (u) {
        if (u.geometry) this.geometry = u.geometry;
        if (u.style) { this.style = u.style; return this.paint(); }
        if (!u.geometry) return;
        var old = this.ln; this.ln = []; this.paint();
        setTimeout(function () { old.forEach(function (l) { l.setMap(null); }); }, 220);
      }
    };
    function YMapListener(o) { this.ls = o; }
    YMapListener.prototype = { attach: function (m) { m.kids.push(this); }, detach: function (m) { m.kids.splice(m.kids.indexOf(this), 1); } };
    return { YMap: YMap, YMapFeature: YMapFeature, YMapMarker: YMapMarker, YMapListener: YMapListener };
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
  // Kalınlık üç basamak: her yakınlaşmada çizgileri yeniden çizdirmek telefonu kastırıyor
  function lineW(z) { return z < 12.5 ? 5 : z < 15.5 ? 7 : 11; }
  function lineWC(z) { return lineW(z) + 4; }
  // Google Maps benzeri rota renkleri: açık temada mavi/beyaz, koyu temada turkuaz/lacivert.
  function routeStyle(p, z) {                                 // renkler Google Haritalar'daki gibi, temadan bağımsız
    var dark = effectiveTheme() === "dark", main = dark ? "#4C8DFF" : "#0F53FF", edge = dark ? "#1B3F94" : "#0A11D8", w = lineW(z), wc = lineWC(z);
    if (p && p.walk) return { stroke: [{ color: main, width: 7, dash: [2, 6] }] };
    if (p && p.dashed) return { stroke: [{ color: main, width: 4, dash: [6, 6] }] };
    return { stroke: [{ color: main, width: Math.round(w * 10) / 10 }, { color: edge, width: Math.round((w + Math.min(4, wc - w)) * 10) / 10 }] };
  }
  function styleKey(p, z) { return effectiveTheme() + (p && p.walk ? "w" : p && p.dashed ? "d" : "s") + lineW(z); }
  function sameLine(a, b) { return a === b || !!a && a.length === b.length && String(a[0]) === String(b[0]) && String(a[a.length - 1]) === String(b[b.length - 1]); }
  function setRouteFeatures(feats) {
    if (!mapReady) return;
    var z = mlZoom();
    for (var i = 0; i < feats.length; i++) {
      var ft = feats[i], geom = { type: "LineString", coordinates: ft.geometry.coordinates }, key = styleKey(ft.properties, z);
      if (routeFeats[i]) {
        var u = {}, chg = false;
        if (!sameLine(routeFeats[i].line, geom.coordinates)) { u.geometry = geom; chg = true; }          // değişmeyen çizgiye dokunma
        if (routeFeats[i].key !== key) { u.style = routeStyle(ft.properties, z); routeFeats[i].key = key; chg = true; }
        if (chg) try { routeFeats[i].f.update(u); } catch (e) {}
      } else {
        var f = new ym.YMapFeature({ geometry: geom, style: routeStyle(ft.properties, z) });
        map.addChild(f);
        routeFeats[i] = { f: f, key: key, props: ft.properties };
      }
      routeFeats[i].props = ft.properties; routeFeats[i].line = geom.coordinates;
    }
    while (routeFeats.length > feats.length) { try { map.removeChild(routeFeats.pop().f); } catch (e) {} }
  }
  // Zoom değişince çizgi kalınlıklarını güncelle (kare başına en fazla bir kez, kovası değişince)
  var lastWidthBucket = -1;
  function refreshRouteWidths() {
    var z = mlZoom(), b = lineW(z);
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

  // ---- Google Routes ----
  // Bedava sınıfta kalmak için: araba rotası, trafik kapalı, tek istekte en fazla 11 durak.
  var routeFails = 0, DAY_KEY = "kv_google_routes_v1", DAY_MAX = 160, DAY_AUTO = 110;   // telefon başına günlük; AUTO: sapınca yenilemenin durduğu yer
  function usedToday() {
    var d = new Date(), k = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(), v = {};
    try { v = JSON.parse(localStorage.getItem(DAY_KEY) || "{}"); } catch (e) {}
    return v.d === k ? v : { d: k, n: 0 };
  }
  function countRoute() { var v = usedToday(); v.n++; try { localStorage.setItem(DAY_KEY, JSON.stringify(v)); } catch (e) {} }
  function decode5(str) {
    var out = [], i = 0, lat = 0, lng = 0;
    function num() { var r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }
    while (i < str.length) { lat += num(); lng += num(); out.push([lng / 1e5, lat / 1e5]); }
    return out;
  }
  function wp(p) { return { location: { latLng: { latitude: p[1], longitude: p[0] } } }; }
  function routePart(pts) {
    if (usedToday().n >= DAY_MAX) return Promise.reject(new Error("limit"));
    countRoute();
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    var body = { origin: wp(pts[0]), destination: wp(pts[pts.length - 1]), intermediates: pts.slice(1, -1).map(wp), travelMode: "DRIVE", routingPreference: "TRAFFIC_UNAWARE", polylineQuality: "HIGH_QUALITY", languageCode: "tr" };
    if (pts.length === 2) body.computeAlternativeRoutes = true;    // Google birden fazla yol yalnız tek durakta veriyor
    return fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST", body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined,
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": CFG.googleKey, "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.legs.distanceMeters,routes.legs.duration,routes.legs.polyline.encodedPolyline" }
    }).then(function (r) {
      return r.json().then(function (j) {
        clearTimeout(to);
        if (!r.ok) throw new Error(r.status === 429 ? "limit" : r.status === 403 ? "key" : "HTTP " + r.status);
        if (!j.routes || !j.routes[0] || !j.routes[0].legs) throw new Error("rota yok");
        var all = j.routes.map(function (x) { return x.legs.map(function (l) { return { distance: l.distanceMeters || 0, duration: parseFloat(l.duration) || 0, steps: [{ geometry: { coordinates: l.polyline ? decode5(l.polyline.encodedPolyline) : [] } }] }; }); });
        all[0].alts = pts.length === 2 ? all.slice(1).map(function (x) { return x[0]; }) : [];
        return all[0];
      });
    }, function (e) { clearTimeout(to); throw e; });
  }
  function googleRoute(pts) {
    var legs = [], i = 0, alts = [];
    function next() {
      if (i >= pts.length - 1) {
        return { alts: alts, distance: legs.reduce(function (t, l) { return t + l.distance; }, 0), duration: legs.reduce(function (t, l) { return t + l.duration; }, 0), legs: legs };
      }
      var part = pts.slice(i, i + 12); i += 11;
      return routePart(part).then(function (l) { if (pts.length === 2) alts = l.alts; legs = legs.concat(l); return next(); });
    }
    return Promise.resolve().then(next);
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
  // Sıralama için kuş uçuşu mesafe: Google'ın mesafe tablosu her nokta çiftini ayrı ücretlendiriyor
  function distMatrix(pts) { return Promise.resolve(pts.map(function (a) { return pts.map(function (b) { return hav(a, b); }); })); }
  // Yolun bittiği noktadan kapıya kesik çizgi
  function addWalks(r) {
    r.walks = [];
    r.legEnd.forEach(function (end, l) {
      var from = r.coords[end], to = stops[l] && stops[l].ll; if (!from || !to) return;
      var gap = hav(from, to); if (gap >= 8 && gap <= 400) r.walks[l] = [from, to];
    });
  }

  var limitedUntil = 0;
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
    googleRoute(pts).then(function (r) {
      if (seq !== routeSeq) return;
      buildRoute(r, reason);
      routeBackoff = 0; routing = false; offCount = 0; routeFails = 0;
      setHint("");
    }).catch(function (e) {
      if (seq !== routeSeq) return;
      routing = false;
      var why = e && e.message; drawStraight();
      if (++routeFails === 2 && navigator.onLine !== false && window.KVDiag) KVDiag.report("rota", "Google rota vermedi: " + why);
      clearTimeout(routeTimer);
      if (why === "limit" || why === "key") { limitedUntil = Date.now() + 600000; setHint(why === "limit" ? "Bugünkü rota hakkı doldu, düz çizgi gösteriliyor" : "Google rota anahtarı kabul edilmedi"); return; }
      routeBackoff = Math.min(60000, (routeBackoff || 4000) * 2);
      setHint("Rota alınamadı, tekrar denenecek");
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
    route = { coords: coords, cum: cum, legEnd: legEnd, legs: legs, total: r.distance || cum[cum.length - 1], dur: r.duration, prog: 0, idx: 0, src: "Google", raw: r };
    addWalks(route);
    drawRoute(0, null); drawAlts();
    renderPanel(); updateGo();
    // Teslim sürecine sipariş düştü: sürüş görünümü kendiliğinden başlar (kurye haritayı elle gezdiriyorsa dokunma)
    if (!navOn && reason !== "pick") setMode("heading");
  }
  var userMovedAfterRoute = false;

  // ---- Başka yollar: gri çizgi ya da üstündeki süreye dokununca o yola geçilir ----
  var altFeats = [], altMks = [];
  function lineOf(leg) { return leg.steps[0].geometry.coordinates; }
  function wipeAlts() {
    altFeats.concat(altMks).forEach(function (x) { try { map.removeChild(x); } catch (e) {} }); altFeats = []; altMks = [];
  }
  // İki yolun birbirinden en uzak olduğu nokta: süre etiketi orada okunur
  function apart(line, others) {
    var best = line[line.length >> 1], bd = -1, st = Math.max(1, Math.floor(line.length / 40));
    for (var i = 0; i < line.length; i += st) {
      var d = Math.min.apply(null, others.map(function (o) { return nearestOnLine(line[i], o, 0).d; })); if (d > bd) { bd = d; best = line[i]; }
    }
    return best;
  }
  function altStyle() {
    var dark = effectiveTheme() === "dark", z = mlZoom();
    return { stroke: [{ color: dark ? "#51679C" : "#BCCEFB", width: lineW(z) }, { color: dark ? "#36466E" : "#6A83D7", width: lineW(z) + 3 }] };
  }
  function drawAlts() {
    wipeAlts();
    var r = route && route.raw; if (!mapReady || !r || !r.alts || !r.alts.length) return;
    var lines = [r.legs[0]].concat(r.alts);
    lines.forEach(function (leg, i) {
      var pick = function () { chooseAlt(i - 1); };
      if (i) { var f = new ym.YMapFeature({ geometry: { type: "LineString", coordinates: lineOf(leg) }, style: altStyle(), base: 45, onClick: pick }); map.addChild(f); altFeats.push(f); }
      var el = document.createElement("div"), diff = Math.round((leg.duration - r.legs[0].duration) / 60); el.className = "kv-alt" + (i ? "" : " on");
      el.innerHTML = "<b>" + fmtDur(leg.duration) + "</b><small>" + fmtDist(leg.distance) + (i && diff ? " · " + (diff > 0 ? "+" : "") + diff + " dk" : "") + "</small>";
      altMks.push(addMarker(el, apart(lineOf(leg), lines.filter(function (x) { return x !== leg; }).map(lineOf)), { z: i ? 900 : 901, passive: !i, onClick: i ? pick : null }));
    });
  }
  function chooseAlt(i) {
    var r = route && route.raw; if (!r || !r.alts[i] || Date.now() - lastStopTap < 500) return;
    var old = r.legs[0]; r.legs[0] = r.alts[i]; r.alts[i] = old;
    r.distance = r.legs.reduce(function (t, l) { return t + l.distance; }, 0); r.duration = r.legs.reduce(function (t, l) { return t + l.duration; }, 0);
    lastStopTap = Date.now(); snapInfo = null; snappedHd = null; offCount = 0;
    if (window.KVDiag) KVDiag.step("başka yol seçti");
    buildRoute(r, "pick");
  }
  // Birden çok durakta yalnız sıradaki durağa giden başka yollar istenir (1 istek)
  var altBusy = false;
  function askAlts() {
    var r = route && route.raw, pos = myPos(); if (!r || !pos || !stops[0] || altBusy) return;
    altBusy = true; renderPanel();
    routePart([pos, stops[0].ll]).then(function (l) {
      altBusy = false; if (!route || route.raw !== r) return renderPanel();
      r.alts = [l[0]].concat(l.alts).filter(function (x) {          // şimdiki yolun aynısını gösterme
        var li = lineOf(x); return li.length > 1 && nearestOnLine(apart(li, [lineOf(r.legs[0])]), lineOf(r.legs[0]), 0).d > 40;
      }).slice(0, 2); r.asked = true;
      drawAlts(); renderPanel(); if (r.alts.length) fitAll(); else toast("Başka uygun yol yok");
    }, function (e) { altBusy = false; renderPanel(); toast(e && e.message === "limit" ? "Bugünkü rota hakkı doldu" : "Başka yol alınamadı"); });
  }
  function clearRoute() {
    route = null; routeSeq++; wipeAlts(); navOn = false; if (mode === "heading" && mapReady) setMode("follow"); updateGo();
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
      if (start <= fromIdx) {                                    // sürerken yalnız öndeki kısa parça kısalır, uzun kalan kısım sabit durur
        var cut = route.cut || 0;
        if (cut <= fromIdx + 1 || route.cum[cut] - route.prog < 25) { cut = fromIdx + 1; while (cut < end && route.cum[cut] - route.prog < 220) cut++; route.cut = cut; }
        cut = Math.min(cut, end);
        feats.push({ type: "Feature", properties: { leg: l }, geometry: { type: "LineString", coordinates: [line[0]].concat(route.coords.slice(fromIdx + 1, cut + 1)) } });
        line = route.coords.slice(cut, end + 1); if (line.length < 2) line = [route.coords[end], route.coords[end]];
      }
      if (line.length >= 2) feats.push({ type: "Feature", properties: { leg: l }, geometry: { type: "LineString", coordinates: line } });
      start = end;
    }
    (route.walks || []).forEach(function (w, l) {
      if (w) feats.push({ type: "Feature", properties: { leg: l, walk: 1 }, geometry: { type: "LineString", coordinates: w } });
    });
    return feats;
  }
  // Rota üzerinde m metre ilerideki nokta: çizginin ucu okun arkasında kalmasın
  function ahead(i, pt, m) {
    var c = route.coords, end = route.legEnd[0];
    while (i < end - 1 && i < c.length - 2) { var d = hav(pt, c[i + 1]); if (d >= m) break; m -= d; i++; pt = c[i]; }
    var L = hav(pt, c[i + 1]), k = L > 0 ? Math.min(0.98, m / L) : 0;
    return { i: i, pt: [pt[0] + (c[i + 1][0] - pt[0]) * k, pt[1] + (c[i + 1][1] - pt[1]) * k] };
  }
  function drawRoute(fromIdx, fromPt) { if (route) setSrc("kv-route", legFeatures(fromIdx, fromPt)); }
  function setRouteSrc(t) { var el = root.querySelector("#kvSrc"); if (el) { el.textContent = t; el.hidden = !t; } }
  function drawStraight() {
    setRouteSrc(""); wipeAlts();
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
    if (stops.length && !route && !routing && mapReady && !routeBackoff && Date.now() > limitedUntil && Date.now() - lastRouteAt > 1500) requestRoute("first");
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
      if ((offCount >= 4 || wrongCount >= 6) && Date.now() - lastRouteAt > 20000 && !routing && usedToday().n < DAY_AUTO) {      // ROTADAN SAPTI → HEMEN yeniden hesapla
        offCount = 0; wrongCount = 0; snapInfo = null; snappedHd = null;
        var on = -1; (route.raw && route.raw.alts || []).forEach(function (x, i) { if (on < 0 && nearestOnLine(pos, lineOf(x), 0).d <= thr) on = i; });
        if (on >= 0 && wrongCount === 0 && d > thr) chooseAlt(on);     // öteki yola saptı: yeni istek harcamadan ona geç
        else { setHint("Yeniden rota hesaplanıyor…"); requestRoute("offroute"); }
      } else if (nr.d <= snapR() && diff <= 90) {
        route.idx = nr.i; route.prog = route.cum[nr.i] + hav(route.coords[nr.i], nr.pt);
        snapInfo = { pt: nr.pt, i: nr.i };
        var seg = [route.coords[nr.i], route.coords[Math.min(route.coords.length - 1, nr.i + 1)]];
        snappedHd = brg(seg[0], seg[1]);
        // yol kenarını yiyen çizgi (en çok 4 Hz)
        if (Date.now() - lastTrim > 900) { lastTrim = Date.now(); var hd0 = ahead(nr.i, nr.pt, vel * 0.8); drawRoute(hd0.i, hd0.pt); }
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
  var slowPhone = perf >= 1, slowN = 0;                      // telefon 60 kareyi taşıyamıyorsa 30 kareye in, onu da taşıyamıyorsa bir sonraki açılışta görüntüyü hafiflet
  function lighter(n) { if (perf >= n) return; perf = n; slowN = 0; try { localStorage.setItem(PERF_KEY, String(n)); } catch (e) {} }
  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    if (!visible || !mapReady) return;
    if (lastFrame && ts - lastFrame < (vel > 1 || compassOn() ? slowPhone ? 32 : 15 : 90)) return;
    var dt = lastFrame ? Math.min(0.1, (ts - lastFrame) / 1000) : 0.016; lastFrame = ts;
    if (perf < 2 && (vel > 1 || compassOn())) {
      slowN = dt > (slowPhone ? 0.055 : 0.026) ? slowN + 1 : Math.max(0, slowN - 1);
      if (slowN > 45) { lighter(slowPhone ? 2 : 1); slowPhone = true; }
    }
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
    var onRoad = lastMoveTs > 0 && ts - lastMoveTs < 20000 && stops.length > 0;
    var live = vel < 1.5 && compassOn() && !onRoad;                       // yavaşken yönü telefonun kendisi söyler
    if (live) hdTarget = compass.hd;
    var still = !live && !(vel > 1.0 || fixInfo.heading != null);
    if (still && onRoad) { hdTarget = disp.hd; still = false; }
    if (still && mode === "heading" && route && route.coords.length > 1) {       // dururken yön bilinmiyor: Google gibi rotanın gidiş yönüne bak
      var ri = Math.min(route.idx, route.coords.length - 2), rj = ri + 1; while (rj < route.coords.length - 1 && hav(route.coords[ri], route.coords[rj]) < 15) rj++;
      hdTarget = brg(route.coords[ri], route.coords[rj]); still = false;
    }
    if (!still) disp.hd = lerpAngle(disp.hd, hdTarget, 1 - Math.exp(-dt / (live ? 0.09 : 0.28)));
    meEl.classList.toggle("kv-me-dir", live || !still);

    meMarker.update({ coordinates: [disp.lng, disp.lat] });
    var bearing = camBearing();
    meEl.firstChild.style.transform = "rotate(" + (disp.hd - bearing).toFixed(1) + "deg)";
    // Hareket halinde Google tarzı ok; kısa duruşlarda (kırmızı ışık vb.) 5 sn daha kalır
    if (vel > 1.2) lastMoveTs = ts;
    var moving = mode === "heading" || navOn && stops.length > 0;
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
        var tz = Math.max(vel < 6 ? 17.1 : vel < 12 ? 16.7 : vel < 20 ? 16 : 15.2, closeUp());
        if (Date.now() > userZoomUntil) { camZoom += (tz - camZoom) * (1 - Math.exp(-dt / 1.0)); cam.zoom = camZoom; } else camZoom = mlZoom();
        // Yön: hareket ederken gidiş yönüne YUMUŞAK dön (sağa/sola dönüşte harita akıcı döner)
        if (vel > 1.5 || fixInfo.heading != null || !still) cam.bearing = live ? lerpAngle(bearing, disp.hd, 1 - Math.exp(-dt / 0.18)) : lerpAngleCam(bearing, disp.hd, dt);
        var cp = camPitch();
        if (vel > 1.5) everMoved = true;
        // Dururken eğimi de değiştirme: ilk hareketten sonra kamera açısı olduğu gibi kalır
        var pt = nearEnd > 0 ? 38 + 17 * clamp((nearEnd - 40) / 160, 0, 1) : 55;   // navigasyon modunda dururken de perspektif
        cam.pitch = clamp(cp + (pt - cp) * (1 - Math.exp(-dt / 0.6)), 0, 62);
        var panelH = (ui.panel && !ui.panel.classList.contains("hide")) ? clamp((ui.panel.offsetHeight || 0) - gap, 0, H * 0.45) : 0;
        if (!ui.sheet.hidden) panelH = clamp((ui.sheet.offsetHeight || 0) + 12 - gap, 0, H * 0.6);   // kart açıkken ok kartın üstünde kalır, açı ve yakınlık değişmez
        tgtTop = H * 0.44; tgtBot = panelH;                  // ok ekranın alt dörtte birinde, önü açık
      } else {   // follow: kuzey yukarı, düz bakış
        cam.pitch = clamp(camPitch() * Math.exp(-dt / 0.35), 0, 62);
        if (Math.abs(angDiff(0, bearing)) > 0.1) cam.bearing = lerpAngleCam(bearing, 0, dt);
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
    meMarker.pin(mode !== "free" && !recenter && !touchingNow());
    updateCompass();
  }
  // Dönüşe ya da kapıya yaklaşınca yakınlaş (saniyede en çok 2 kez hesaplanır)
  var closeAt = 0, closeZ = 0, closeHold = 0, nearEnd = 0;   // nearEnd: kapıya kalan metre (200 altındaysa)
  function closeUp() {
    if (Date.now() - closeAt < 500) return closeZ;
    closeAt = Date.now();
    if (!route) { nearEnd = 0; return closeZ = 0; }
    if (!snapInfo && vel > 1.5 || Date.now() < closeHold) return closeZ;      // bir an rotadan kaysa da yakınlık gidip gelmesin
    var c = route.coords, i = route.idx, look = Math.max(70, vel * 9), end = route.legEnd[0], left = (route.cum[end] || 0) - route.prog;
    var gate = stops[0] && myPos() ? hav(myPos(), stops[0].ll) : left; left = Math.max(left, Math.min(gate, 400));
    nearEnd = left < 200 ? Math.max(1, left) : 0;
    // Rota biterken Google gibi yakınlaş: ok ile kapı ekranda birlikte dursun
    if (nearEnd) return closeZ = clamp(Math.log((ui.canvas.clientHeight || 600) * 0.6 * 156543 * Math.cos(disp.lat * D2R) / Math.max(nearEnd, 30)) / Math.LN2 - ZO(), 17.1, 18.6);
    for (var k = i + 1; k < c.length - 1 && route.cum[k] - route.prog < look; k++) {
      var a = k; while (a > 0 && hav(c[a], c[k]) < 12) a--;
      var b = k; while (b < c.length - 1 && hav(c[b], c[k]) < 12) b++;
      if (Math.abs(angDiff(brg(c[a], c[k]), brg(c[k], c[b]))) > 40) { closeHold = Date.now() + 4000; return closeZ = 17.7; }
    }
    return closeZ = 0;
  }
  // ---- Pusula: telefon sağa sola çevrilince konum ışığı (sürüşte ok ve harita) anında döner ----
  var compass = { hd: 0, at: 0, bad: 0 };
  function onTilt(e) {
    var hd = null;
    if (e.webkitCompassHeading != null && isFinite(e.webkitCompassHeading)) hd = e.webkitCompassHeading;       // iPhone
    else if (e.absolute && e.alpha != null) {
      // Yatay tutuluyorsa telefonun üst kenarı, dik tutuluyorsa arkasının baktığı yön
      var a = e.alpha * D2R, b = (e.beta || 0) * D2R, g = (e.gamma || 0) * D2R;
      var E = -Math.cos(b) * Math.sin(a) - (Math.cos(a) * Math.sin(g) + Math.cos(g) * Math.sin(a) * Math.sin(b));
      var N = Math.cos(a) * Math.cos(b) - (Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b));
      if (Math.abs(E) + Math.abs(N) < 0.15) return;
      hd = Math.atan2(E, N) / D2R + CFG.declination;
    }
    if (hd == null) return;
    hd += (window.screen && screen.orientation && screen.orientation.angle) || 0;
    hd = (hd % 360 + 360) % 360;
    if (Date.now() - compass.at > 3000) compass.hd = hd;
    else if (Math.abs(angDiff(compass.hd, hd)) > 1.5) compass.hd = lerpAngle(compass.hd, hd, 0.5);          // titremeyi yut
    compass.at = Date.now();
  }
  window.addEventListener("deviceorientationabsolute", onTilt, true);
  window.addEventListener("deviceorientation", onTilt, true);
  function compassOn() { return Date.now() - compass.at < 3000; }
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
      '<button type="button" class="kv-go" id="kvGo" hidden><svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 2.5l7.5 18.5-7.5-4-7.5 4z" fill="currentColor"/></svg><span>Ortala</span></button>' +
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
    ui.go = root.querySelector("#kvGo"); ui.go.addEventListener("click", function () { setMode(stops.length ? "heading" : "follow"); });
    updateDock();
    ui.chip.addEventListener("click", onChipTap);
    ui.loc.addEventListener("click", function () {
      setMode(mode === "follow" ? "heading" : "follow");       // 1. dokunuş ortala, 2. dokunuş yöne göre çevir
      if (!disp.ready) toast("Konum bekleniyor…");
    });
    root.querySelector("#kvFit").addEventListener("click", function () { fitAll(); });
    ui.compass.addEventListener("click", function () { camSet({ bearing: 0, pitch: 0, duration: 350 }); if (mode === "heading") setMode("follow"); });
    root.querySelector("#kvGrip").addEventListener("click", function () { ui.panel.classList.toggle("open"); setTimeout(updateDock, 30); });
    initReorder();
    ui.panel.addEventListener("click", function (e) {
      if (Date.now() - droppedAt < 400) return;              // sürükleyip bırakmak dokunma sayılmasın
      if (e.target.closest("[data-alts]")) return askAlts();
      if (e.target.closest("[data-auto-order]")) return autoOrder();
      var row = e.target.closest("[data-stop]"); if (!row) return;
      var s = stops[+row.getAttribute("data-stop")]; if (s) focusStop(s, true);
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
  var gap = 0;
  function updateDock() {
    if (!ui.panel || !root) return;
    var h = 0, ph = ui.panel.offsetHeight;
    if (ph && !ui.panel.classList.contains("open") && !ui.panel.classList.contains("hide") && Math.abs(ph - 2 - gap) > 2) { gap = Math.min(180, ph - 2); ui.canvas.style.setProperty("height", "calc(100% - " + gap + "px)", "important"); }
    if (!ui.sheet.hidden) h = ui.sheet.offsetHeight;
    else if (!ui.panel.classList.contains("hide")) h = ui.panel.offsetHeight;
    root.style.setProperty("--kv-dock", Math.round(h + 14) + "px"); updateGo();
  }
  function setLocIcon() {
    ui.loc.querySelector("svg").innerHTML = mode === "heading" ? '<path d="M12 3l7 17-7-4-7 4z" fill="currentColor"/>' : '<circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>';
    ui.loc.classList.toggle("on", mode !== "free");
  }
  // Google'daki mavi düğme: harita elle kaydırılıp ortalama bozulunca "Ortala" çıkar
  var navOn = false;
  function updateGo() {
    if (!ui.go) return;
    var show = mapReady && disp.ready && mode === "free" && !picking && ui.sheet.hidden;
    ui.go.hidden = !show;
    root.classList.toggle("kv-nav", mode === "heading");
  }
  function setMode(m) {
    if (mode === m) return;
    mode = m; if (m === "heading") navOn = true; setLocIcon(); updateGo();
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
  // Müşteri seçilince kameranın yakınlığı, eğimi, yönü ve takibi değişmez. Yalnız serbest gezerken durak görünmüyorsa oraya kayılır.
  function focusStop(s, fromList) {
    openSheet(s);
    var el = stopEls[stops.indexOf(s)], c = ui.canvas.getBoundingClientRect(), r = el && el.getBoundingClientRect(), low = Math.min(c.bottom, window.innerHeight);
    if (!ui.sheet.hidden) low = Math.min(low, ui.sheet.getBoundingClientRect().top);
    var seen = r && r.left > c.left && r.right < c.right && r.top > c.top + 40 && r.bottom < low;
    if (seen || mode !== "free" && !fromList) return;
    setMode("free");
    setPad(0, Math.max(0, c.bottom - low)); lastPadT = lastPadB = -1; padCur = { top: 0, bottom: Math.max(0, c.bottom - low) };
    camSet({ center: s.ll, duration: 450 });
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
  function renderPanel() {
    if (hold) { skipped = true; return; }
    skipped = false; if (!ui.body) return;                            // sürüklerken liste yenilenmesin
    var html = "";
    if (!orders.length) {
      html = '<div class="kv-empty"><b>Süreçte sipariş yok</b><span>Siparişi teslime aldığında duraklar burada rota ile görünür.</span></div>';
      ui.panel.classList.remove("open");
    } else {
      var next = stops[0];
      var rem = route ? Math.max(0, route.total - route.prog) : null;
      var eta = route && route.total ? route.dur * (rem / route.total) : null;
      html += '<div class="kv-sum"><div><b>' + stops.length + ' durak</b>' + (noCoord.length ? '<small> · ' + noCoord.length + ' koordinatsız</small>' : '') + '</div>' +
        '<div class="kv-sum-r" id="kvEta">' + (rem != null ? fmtDist(rem) + ' · ' + fmtDur(eta) : (routing ? 'Rota hesaplanıyor…' : '—')) + '</div></div>';
      if (next) html += '<div class="kv-next"><span>Sıradaki: <b>' + esc(next.o.name || "Müşteri") + '</b> #' + esc(next.o.orderNo || "") + '</span>' + (route && stops.length > 1 && !route.raw.asked ? '<button type="button" data-alts="1"' + (altBusy ? ' disabled' : '') + '>' + (altBusy ? 'Aranıyor…' : 'Başka yollar') + '</button>' : '') + '</div>';
      html += '<div class="kv-list">' + (stops.length > 1 ? '<div class="kv-man"><span>' + (manual ? 'Sırayı sen verdin' : 'Sırayı değiştirmek için basılı tutup kaydır') + '</span>' + (manual ? '<button type="button" data-auto-order="1">Otomatik sıraya dön</button>' : '') + '</div>' : '') + stops.map(function (s, i) {
        var legTxt = route && route.legs[i] ? fmtDist(route.legs[i].dist) + ' · ' + fmtDur(route.legs[i].dur) : fmtDist(s.dist || 0);
        return '<button type="button" class="kv-li" data-stop="' + i + '"><span class="kv-li-n">' + s.idx + '</span><span class="kv-li-t"><b>' + esc(s.o.name || "Müşteri") + '</b><small>#' + esc(s.o.orderNo || "") + ' · ' + esc(s.o.address || "") + '</small></span><span class="kv-li-d">' + legTxt + '</span></button>';
      }).join("") + noCoord.map(function (o) { return '<button type="button" class="kv-li kv-li-no" data-loc="' + esc(o.id) + '"><span class="kv-li-n">–</span><span class="kv-li-t"><b>' + esc(o.name || "Müşteri") + '</b><small>#' + esc(o.orderNo || "") + ' · ' + (o._loc === "ask" ? "birden fazla yer var, seç" : o._loc === "busy" ? "konum aranıyor" : "konum yok, elle bul") + '</small></span></button>'; }).join("") + '</div>';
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
    (route && route.raw && route.raw.alts || []).forEach(function (l) { pts = pts.concat(lineOf(l)); });   // başka yollar da ekrana sığsın
    if (!pts.length || !map) return;
    setMode("free");
    if (pts.length === 1) { camSet({ center: pts[0], zoom: 16, duration: 500 }); return; }
    // fitBounds karşılığı (eğim 0, yön 0): sınırları Mercator'da ölçüp zoom + merkez hesaplanır
    var x0 = 2, x1 = -1, y0 = 2, y1 = -1;
    pts.forEach(function (p) { var x = mx(p[0]), y = my(p[1]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    var W = ui.canvas.clientWidth || 360, H = ui.canvas.clientHeight || 640, pad = { top: 110, bottom: 50, left: 55, right: 70 };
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
      if (th !== builtTheme) return "restart";               // açık/koyu Google haritasında yalnız kurulurken seçilebiliyor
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


  var builtTheme = null;
  function initMap() {
    // WebGL yoksa (eski/yazılım render) kullanıcıya net mesaj ver
    try {
      var probe = document.createElement("canvas");
      if (!(probe.getContext("webgl2") || probe.getContext("webgl"))) throw new Error("webgl yok");
    } catch (e) { showFatal("Bu cihazda WebGL desteklenmiyor", "Android System WebView / Chrome'u Play Store'dan güncelleyin."); return; }

    var mapTheme = applyTheme();
    appliedTheme = themeKey();
    try {
      map = new ym.YMap(ui.canvas, { location: { center: CFG.startCenter, zoom: CFG.startZoom + ZO() }, dark: mapTheme === "dark" }); builtTheme = mapTheme;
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
      // Google gibi: kaydırınca takip bırakılır; sürüş görünümünde yakınlaştırmak da bırakır, "Ortala" ile dönülür
      onActionStart: function (t) {
        if (t === "drag") { if (touchN < 2) { userMovedAfterRoute = true; setMode("free"); } }
        else if (t === "pinchRotate") gestStart = { az: camBearing(), pitch: camPitch() };
        else if (ZOOM_ACTS[t] && mode === "heading") setMode("free");
      },
      onActionEnd: function () { gestStart = null; },
      onUpdate: function () {
        refreshRouteWidths(); updateCompass();
        if (gestStart && touchingNow() && mode !== "free" && (Math.abs(angDiff(gestStart.az, camBearing())) > 8 || Math.abs(camPitch() - gestStart.pitch) > 8)) { gestStart = null; setMode("free"); }
      },
      onClick: function (obj, ev) { if (picking) { pickAt(ev && ev.coordinates); return; } if (Date.now() - lastStopTap < 500) return; closeSheet(); ui.panel.classList.remove("open"); }
    }));

    meEl = document.createElement("div"); meEl.className = "kv-me";
    meEl.innerHTML = '<div class="kv-me-cone-wrap"><div class="kv-me-cone"></div></div><div class="kv-me-acc"></div><div class="kv-me-dot"></div>' +
      '<div class="kv-me-nav"><div class="kv-me-disk"></div><svg class="kv-me-arrow" viewBox="0 0 40 40"><path d="M20 3L35 35L20 28L5 35Z"/></svg></div>';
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
          ui.dbg.textContent = "google | z" + mlZoom().toFixed(1) + " (y" + map.zoom.toFixed(1) + ") p" + camPitch().toFixed(0) + " b" + camBearing().toFixed(0) +
            " | ctr " + ct[1].toFixed(4) + "," + ct[0].toFixed(4) + " | ready " + (mapReady ? 1 : 0) + " | mode " + mode + " vis " + (visible ? 1 : 0) +
            " disp " + (disp.ready ? disp.lat.toFixed(4) + "," + disp.lng.toFixed(4) : "-") + " | margin " + marginT + "/" + marginB;
        } catch (x) { ui.dbg.textContent = "dbg: " + x.message; }
      }, 1000);
    }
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
      if (window.KVDiag && navigator.onLine !== false) KVDiag.report("harita", "Google haritası yüklenemedi: " + (libErrors[libErrors.length - 1] || ""));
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


