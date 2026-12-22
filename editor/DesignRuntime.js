/*!
 * Kurye Görsel Editör — DesignRuntime.js
 * Kayıtlı tasarımı GERÇEK uygulamaya uygular (editör kapalıyken de çalışır).
 *
 *  - Tüm öğelere kalıcı anahtar yazar (DomMapper.stamp)
 *  - Kayıtlı JSON ağaçlarını LayoutRenderer ile uygular
 *  - Sipariş listeleri yeniden çizildiğinde (MutationObserver) tasarımı tekrar uygular
 *  - Eski Design Studio'nun kaydettiği görünümü (yalnızca okuyarak) korur
 *
 * Olay dinleyicileri, id'ler, sınıflar ve Android köprüsü değiştirilmez.
 * Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var renderer = null, observer = null, timer = 0, roots = [], started = false, paused = false;
  // Zamanlayıcı bitmeden gelen TÜM eklenen düğümler burada birikir (önceden yalnızca son kayıt grubu işleniyordu)
  var pendingAdded = [];

  // ---- Eski Design Studio override CSS'i (okuma) ----
  function legacyCss() {
    var profiles = KV.Storage.readLegacyProfiles();
    var prof = profiles && profiles["default"];
    var ov = prof && prof.overrides;
    if (!ov) return "";
    var css = "";
    Object.keys(ov).forEach(function (key) {
      var rules = ov[key];
      if (!rules || !Object.keys(rules).length) return;
      var sel;
      if (key.indexOf("id:") === 0) sel = '[data-ds-id="' + key.slice(3) + '"]';
      else if (key.indexOf("part:") === 0) sel = '[data-ds-part="' + key.slice(5) + '"]';
      else if (key.indexOf("class:") === 0) sel = "." + key.slice(6);
      else sel = key;
      var body = "";
      Object.keys(rules).forEach(function (p) {
        var v = String(rules[p]);
        if (KV.Registry.DANGEROUS.test(v) || !/^-?[a-z][a-z0-9-]*$/i.test(p)) return;
        body += p + ":" + v + " !important;";
      });
      if (body) css += sel + "{" + body + "}\n";
    });
    return css;
  }

  function ensureLegacyStyle() {
    var el = document.getElementById("kv-legacy");
    var css = "";
    try { css = legacyCss(); } catch (e) {}
    if (!css) { if (el) el.parentNode.removeChild(el); return; }
    if (!el) {
      el = document.createElement("style");
      el.id = "kv-legacy";
      el.setAttribute("data-kv-ignore", "1");
      document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
  }

  function buildRoots() {
    var designs = KV.Storage.loadAll();
    roots = [];
    Object.keys(designs).forEach(function (owner) {
      KV.Storage.treeOf(designs[owner]).forEach(function (s) {
        var n = KV.deserializeNode(s);
        n.owner = owner;
        roots.push(n);
      });
    });
  }

  function applyNow() {
    if (!renderer) renderer = new KV.Renderer(document);
    // legacy stilden sonra gelmeli: kv-overrides her zaman en sonda
    renderer.render(roots);
    if (observer) observer.takeRecords(); // kendi değişikliklerimizi yok say
  }

  function relevant(records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.target && r.target.closest && r.target.closest("#kvEditor")) continue;
      var lists = [r.addedNodes, r.removedNodes];
      for (var l = 0; l < 2; l++) {
        for (var j = 0; j < lists[l].length; j++) {
          var n = lists[l][j];
          if (n.nodeType === 1 && !(n.hasAttribute && n.hasAttribute("data-kv-ignore")) && n.id !== "kvEditor") return true;
        }
      }
    }
    return false;
  }

  function collectAdded(records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n.nodeType !== 1 || (n.closest && n.closest("#kvEditor"))) continue; // editör arayüzü işaretlenmez
        if (pendingAdded.indexOf(n) < 0) pendingAdded.push(n);
      }
    }
  }

  function flushPending() {
    var list = pendingAdded;
    pendingAdded = [];
    list.forEach(function (n) { if (n.isConnected) KV.Mapper.stamp(n); });
  }

  // MutationObserver geri çağrısı mikro-görev olarak, tarayıcı boyamadan ÖNCE çalışır.
  // Bu yüzden damgalama + tasarım uygulaması burada SENKRON yapılır: yeni çizilen kartlar
  // ilk karede zaten tasarımlı görünür (eskiden 40 ms'lik debounce yüzünden bir an
  // tasarımsız görünüp "oynuyordu").
  function onMutations(records) {
    if (paused || !relevant(records)) return;
    collectAdded(records);
    flushPending();
    applyNow();
  }

  // Uygulama bir listeyi güncelledikten hemen sonra çağırılabilir (beklemeden işle)
  function flush() {
    if (!observer || paused) return;
    var recs = observer.takeRecords();
    if (recs.length) onMutations(recs);
  }

  function start() {
    if (started) return;
    started = true;
    KV.Mapper.stamp(document.body);
    ensureLegacyStyle();
    buildRoots();
    applyNow();
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Editör kaydettikten sonra
  function reload() {
    if (!started) { start(); return; }
    clearTimeout(timer); pendingAdded = [];
    KV.Mapper.stamp(document.body);
    ensureLegacyStyle();
    buildRoots();
    applyNow();
  }

  function pause(on) { paused = !!on; if (!paused) reload(); }

  KV.Runtime = { start: start, reload: reload, pause: pause, flush: flush, legacyCss: legacyCss };

  function boot() { try { start(); } catch (e) { if (window.console) console.error("[KV] çalışma zamanı başlatılamadı", e); } }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
