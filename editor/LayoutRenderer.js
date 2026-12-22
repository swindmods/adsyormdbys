/*!
 * Kurye Görsel Editör — LayoutRenderer.js
 * Bileşen ağacı modelini (DesignModel kökleri veya kayıtlı JSON) bir belgeye
 * (editör tuvali içindeki iframe VEYA gerçek uygulama) uygular.
 *
 *  - Yapı: çocukların sırası / ebeveyni (gerçek DOM düğümleri taşınır; olay
 *    dinleyicileri, id'ler ve sınıflar korunur)
 *  - Özel bileşenler: oluşturulur / silinir
 *  - Görünüm: tüm özellikler ayrı bir <style id="kv-overrides"> katmanına yazılır
 *    (uygulamanın kendi CSS'ine dokunulmaz; iş mantığından ayrıdır)
 *
 * İşlem idempotenttir: aynı modelle tekrar çağrılması DOM'u değiştirmez.
 * Bu dosya Sketchware Pro kaynak kodundan kopyalanmamıştır (bkz. LICENSE-ATIF.md).
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var BASE_CSS = [
    "[data-kv-custom]{box-sizing:border-box;min-width:0}",
    "[data-kv-type=LinearLayout],[data-kv-type=CardView],[data-kv-type=GridLayout],[data-kv-type=ScrollView]{display:flex;flex-direction:column}",
    "[data-kv-type=GridLayout]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}",
    "[data-kv-type=ScrollView]{overflow-y:auto;overflow-x:hidden}",
    "[data-kv-type=RelativeLayout]{position:relative;display:block}",
    "[data-kv-type=TextView]{display:block}",
    "[data-kv-type=Button]{font:inherit;border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;-webkit-appearance:none;appearance:none}",
    "[data-kv-type=EditText]{font:inherit;display:block;border:1px solid #cbd5e1;background:#fff;color:inherit;outline:0}",
    "[data-kv-type=ImageView]{display:block;object-fit:cover;background:#e5e7eb;flex:none}",
    "[data-kv-type=Space]{display:block;flex:none;height:16px}",
    "[data-kv-type=Divider]{display:block;flex:none;height:1px;background:#e2e6ec}",
    "[data-kv-type=ProgressBar]{display:block;-webkit-appearance:none;appearance:none;border:0;border-radius:99px;background:#e5e7eb;overflow:hidden;height:8px}",
    "[data-kv-type=ProgressBar]::-webkit-progress-bar{background:#e5e7eb}",
    "[data-kv-type=ProgressBar]::-webkit-progress-value{background:#ff6a1a;border-radius:99px}",
    "[data-kv-type=WebView]{display:block;border:0;background:#f1f5f9}",
    "[data-kv-type=CheckBox]{display:inline-flex;align-items:center;gap:8px}",
    "[data-kv-type=Switch]{display:inline-flex;align-items:center;gap:10px}",
    "[data-kv-type=Switch] .kv-sw-track{position:relative;width:42px;height:24px;border-radius:99px;background:#cbd5e1;transition:background .15s;flex:none}",
    "[data-kv-type=Switch] .kv-sw-track::after{content:'';position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}",
    "[data-kv-type=Switch] input{position:absolute;opacity:0;width:0;height:0}",
    "[data-kv-type=Switch] input:checked+.kv-sw-track{background:#ff6a1a}",
    "[data-kv-type=Switch] input:checked+.kv-sw-track::after{transform:translateX(18px)}"
  ].join("\n");

  var PLACEHOLDER_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="#e5e7eb"/><path d="M10 34l9-10 7 8 5-5 7 7z" fill="#cbd5e1"/><circle cx="32" cy="16" r="4" fill="#cbd5e1"/></svg>');

  function esc(k) { return String(k).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }

  function Renderer(doc, opts) {
    this.doc = doc;
    this.opts = opts || {};
    this.applying = false;
    this.styleEl = null;
    this.baseEl = null;
  }

  Renderer.prototype.ensureStyles = function () {
    var d = this.doc;
    if (!this.baseEl || !this.baseEl.isConnected) {
      this.baseEl = d.getElementById("kv-base");
      if (!this.baseEl) {
        this.baseEl = d.createElement("style");
        this.baseEl.id = "kv-base";
        this.baseEl.setAttribute("data-kv-ignore", "1");
        this.baseEl.textContent = BASE_CSS;
        d.head.appendChild(this.baseEl);
      }
    }
    if (!this.styleEl || !this.styleEl.isConnected) {
      this.styleEl = d.getElementById("kv-overrides");
      if (!this.styleEl) {
        this.styleEl = d.createElement("style");
        this.styleEl.id = "kv-overrides";
        this.styleEl.setAttribute("data-kv-ignore", "1");
        d.head.appendChild(this.styleEl); // her zaman en sonda: eski kurallara üstün gelir
      }
    }
  };

  Renderer.prototype.findAll = function (key, scope) {
    return (scope || this.doc).querySelectorAll('[data-kv="' + esc(key) + '"]');
  };
  Renderer.prototype.find = function (key) {
    return this.doc.querySelector('[data-kv="' + esc(key) + '"]');
  };

  // ---------------------------------------------------------------
  // Özel bileşen üretimi
  // ---------------------------------------------------------------
  Renderer.prototype.buildNew = function (node) {
    var d = this.doc, el;
    switch (node.type) {
      case "Button": el = d.createElement("button"); el.type = "button"; break;
      case "EditText": el = d.createElement("input"); el.type = "text"; break;
      case "ImageView": el = d.createElement("img"); el.alt = ""; el.src = PLACEHOLDER_IMG; el.draggable = false; break;
      case "ProgressBar": el = d.createElement("progress"); el.max = 100; el.value = 40; break;
      case "WebView": el = d.createElement("iframe"); el.setAttribute("sandbox", "allow-scripts allow-forms"); el.setAttribute("referrerpolicy", "no-referrer"); break;
      case "CheckBox":
        el = d.createElement("label");
        el.innerHTML = '<input type="checkbox"><span class="kv-lbl"></span>';
        el.setAttribute("data-kv-leaf", "1");
        break;
      case "Switch":
        el = d.createElement("label");
        el.innerHTML = '<input type="checkbox"><span class="kv-sw-track"></span><span class="kv-lbl"></span>';
        el.setAttribute("data-kv-leaf", "1");
        break;
      default: el = d.createElement("div");
    }
    return el;
  };

  // Kaynak öğeyi klonlar (etkileşimsiz, yalnızca görsel kopya)
  Renderer.prototype.cloneFrom = function (node, scope) {
    var src = (scope && scope.querySelector('[data-kv="' + esc(node.cloneOf) + '"]')) || this.find(node.cloneOf);
    if (!src) return null;
    var el = src.cloneNode(true);
    var nodes = [el].concat([].slice.call(el.querySelectorAll("*")));
    var bySrc = {};
    nodes.forEach(function (n) {
      var k = n.getAttribute && n.getAttribute("data-kv");
      if (k && !bySrc[k]) bySrc[k] = n;
    });
    // Tüm data-* (olay yönlendirme) ve id nitelikleri temizlenir
    nodes.forEach(function (n) {
      [].slice.call(n.attributes).forEach(function (a) {
        if ((a.name.indexOf("data-") === 0 && a.name !== "data-lucide") || a.name === "id" || a.name === "name" || a.name === "for") n.removeAttribute(a.name);
      });
      n.setAttribute("data-kv-ignore", "1");
    });
    (function assign(nd) {
      var target = bySrc[nd.cloneOf || ""];
      if (target) {
        target.removeAttribute("data-kv-ignore");
        target.setAttribute("data-kv", nd.key);
        target.setAttribute("data-kv-custom", "1");
        target.setAttribute("data-kv-type", nd.type);
      }
      nd.children.forEach(assign);
    })(node);
    // Çocuk eşleşmesi olmayan klon düğümleri editörde seçilemez; yine de görünür kalır
    return el;
  };

  Renderer.prototype.createCustom = function (node, scope) {
    var el = node.cloneOf ? this.cloneFrom(node, scope) : null;
    if (!el) el = this.buildNew(node);
    el.setAttribute("data-kv", node.key);
    el.setAttribute("data-kv-custom", "1");
    el.setAttribute("data-kv-type", node.type);
    el.removeAttribute("data-kv-ignore");
    return el;
  };

  // ---------------------------------------------------------------
  // Yapı
  // ---------------------------------------------------------------
  function isAfter(a, b) { return !!(a.compareDocumentPosition(b) & 4); }

  Renderer.prototype.place = function (P, elems) {
    var last = null, i, el;
    var firstChildOfP = null;
    for (i = 0; i < elems.length; i++) if (elems[i].parentNode === P) { firstChildOfP = elems[i]; break; }
    for (i = 0; i < elems.length; i++) {
      el = elems[i];
      if (el.parentNode === P && (last === null || isAfter(last, el))) { last = el; continue; }
      if (last) P.insertBefore(el, last.nextSibling);
      else if (firstChildOfP && firstChildOfP !== el) P.insertBefore(el, firstChildOfP);
      else if (el.parentNode !== P) P.appendChild(el);
      last = el;
    }
  };

  Renderer.prototype.resolve = function (child, P) {
    var scope = P.closest ? P.closest("[data-kv-item]") : null;
    var el = (scope || this.doc).querySelector('[data-kv="' + esc(child.key) + '"]');
    if (!el && child.kind === "custom") {
      el = this.createCustom(child, scope);
      this.created = true;
    }
    return el;
  };

  Renderer.prototype.syncStructure = function (node) {
    var self = this;
    var parents = this.findAll(node.key);
    for (var i = 0; i < parents.length; i++) {
      var P = parents[i];
      if (!node.children.length) continue;
      if (P.hasAttribute("data-kv-dynamic")) continue; // dinamik listenin kartları uygulamaya aittir
      var elems = [];
      for (var j = 0; j < node.children.length; j++) {
        var el = this.resolve(node.children[j], P);
        if (el && el !== P && !el.contains(P)) elems.push(el);
      }
      this.place(P, elems);
    }
    node.children.forEach(function (c) { self.syncStructure(c); });
  };

  // ---------------------------------------------------------------
  // İçerik (metin, ipucu, görsel...)
  // ---------------------------------------------------------------
  function setIf(el, prop, val) { if (el[prop] !== val) el[prop] = val; }

  Renderer.prototype.applyContent = function (node) {
    var els = this.findAll(node.key), props = node.props || {};
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var custom = el.hasAttribute("data-kv-custom");
      var T = node.type;
      // --- metin ---
      var leaf = !custom && !el.id && !el.closest("[data-kv-item]") && !el.children.length;
      if (custom && (T === "CheckBox" || T === "Switch")) {
        var lbl = el.querySelector(".kv-lbl");
        if (lbl) setIf(lbl, "textContent", props.text === undefined ? "" : String(props.text));
      } else if (custom && (T === "TextView" || T === "Button")) {
        var tt = props.text === undefined ? "" : String(props.text);
        if (el.textContent !== tt) el.textContent = tt;
      } else if (custom && node.cloneOf && props.text !== undefined && !el.children.length) {
        if (el.textContent !== String(props.text)) el.textContent = String(props.text);
      } else if (leaf && node.kind === "native") {
        if (props.text !== undefined) {
          if (!el.hasAttribute("data-kv-orig-text")) el.setAttribute("data-kv-orig-text", el.textContent);
          if (el.textContent !== String(props.text)) el.textContent = String(props.text);
        } else if (el.hasAttribute("data-kv-orig-text")) {
          el.textContent = el.getAttribute("data-kv-orig-text");
          el.removeAttribute("data-kv-orig-text");
        }
      }
      // --- hint ---
      if (T === "EditText" && "placeholder" in el) {
        if (props.hint !== undefined) {
          if (!el.hasAttribute("data-kv-orig-hint")) el.setAttribute("data-kv-orig-hint", el.getAttribute("placeholder") || "");
          setIf(el, "placeholder", String(props.hint));
        } else if (el.hasAttribute("data-kv-orig-hint")) {
          el.setAttribute("placeholder", el.getAttribute("data-kv-orig-hint"));
          el.removeAttribute("data-kv-orig-hint");
        }
      }
      // --- görsel ---
      if (T === "ImageView" && el.tagName === "IMG" && (custom || !el.id)) {
        if (props.img_src !== undefined && props.img_src !== "") {
          if (!custom && !el.hasAttribute("data-kv-orig-src")) el.setAttribute("data-kv-orig-src", el.getAttribute("src") || "");
          var s = String(props.img_src);
          if (!/^\s*(javascript|vbscript|data:text)/i.test(s) && el.getAttribute("src") !== s) el.setAttribute("src", s);
        } else if (custom) {
          if (el.getAttribute("src") !== PLACEHOLDER_IMG) el.setAttribute("src", PLACEHOLDER_IMG);
        } else if (el.hasAttribute("data-kv-orig-src")) {
          el.setAttribute("src", el.getAttribute("data-kv-orig-src"));
          el.removeAttribute("data-kv-orig-src");
        }
      }
      // --- durum ---
      if (custom) {
        if ((T === "CheckBox" || T === "Switch")) {
          var inp = el.querySelector("input");
          if (inp) setIf(inp, "checked", !!props.checked);
        }
        if (T === "ProgressBar") {
          var mx = Number(props.max) > 0 ? Number(props.max) : 100;
          if (el.max !== mx) el.max = mx;
          var pv = Number(props.progress);
          if (isFinite(pv)) { if (el.value !== pv) el.value = pv; }
        }
        if (T === "WebView") {
          var u = String(props.url || "");
          if (/^https:\/\//i.test(u)) { if (el.getAttribute("src") !== u) el.setAttribute("src", u); }
          else if (el.hasAttribute("src")) el.removeAttribute("src");
        }
      }
    }
  };

  // ---------------------------------------------------------------
  // CSS katmanı
  // ---------------------------------------------------------------
  function declsToText(decls) {
    var t = "";
    Object.keys(decls).forEach(function (k) { t += k + ":" + decls[k] + " !important;"; });
    return t;
  }

  Renderer.prototype.buildCss = function (roots) {
    var css = [];
    function walk(n, parent) {
      var decls = KV.Registry.buildDecls(n, parent);
      var txt = declsToText(decls);
      if (txt) { var sel = '[data-kv="' + esc(n.key) + '"]'; css.push(sel + sel + sel + sel + "{" + txt + "}"); } // yüksek özgüllük: tema katmanına karşı kullanıcı düzenlemesi kazanır
      n.children.forEach(function (c) { walk(c, n); });
    }
    roots.forEach(function (r) { walk(r, null); });
    return css.join("\n");
  };

  // ---------------------------------------------------------------
  // Ana giriş
  // ---------------------------------------------------------------
  // roots: model kök düğümleri dizisi
  Renderer.prototype.render = function (roots) {
    var self = this;
    this.applying = true;
    try {
      this.ensureStyles();
      var customKeys = {};
      (function walk(n) { if (n.kind === "custom") customKeys[n.key] = true; n.children.forEach(walk); })({ kind: "x", children: roots });
      roots.forEach(function (r) { self.syncStructure(r); });
      // modelde olmayan özel öğeleri kaldır
      var all = this.doc.querySelectorAll("[data-kv-custom]");
      for (var i = 0; i < all.length; i++) {
        var k = all[i].getAttribute("data-kv");
        if (!customKeys[k] && all[i].parentNode) all[i].parentNode.removeChild(all[i]);
      }
      roots.forEach(function content(n) { self.applyContent(n); n.children.forEach(content); });
      var css = this.buildCss(roots);
      if (this.styleEl.textContent !== css) this.styleEl.textContent = css;
    } finally {
      this.applying = false;
    }
  };

  KV.Renderer = Renderer;
  KV.PLACEHOLDER_IMG = PLACEHOLDER_IMG;
})();
