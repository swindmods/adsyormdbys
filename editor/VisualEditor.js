/*!
 * Kurye Görsel Editör — VisualEditor.js
 * Üç panelli (palet+ağaç / tuval / özellikler) görsel tasarım editörü kabuğu.
 *
 * Tuval, GERÇEK uygulama sayfasının DOM kopyasını içeren bir iframe'dir
 * (uygulamanın kendi CSS'iyle birebir görünür). Düzenlemeler bileşen ağacı
 * modeline yazılır, LayoutRenderer ile tuvale anında uygulanır; "Kaydet"
 * JSON olarak saklar ve gerçek uygulamaya DesignRuntime ile uygulanır.
 * Gerçek sayfadaki olay dinleyicileri / id'ler / Firebase / Android köprüsü
 * editörce hiç değiştirilmez.
 *
 * Bu dosya Sketchware Pro kaynak kodundan kopyalanmamıştır (bkz. LICENSE-ATIF.md).
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});
  var R = KV.Registry;

  var PAGES = {
    waiting:   { label: "Bekleyen Siparişler",   track: 0, sample: "waiting",   dyn: "#bekleyenOrders",    scene: ['[data-ds-id="app-topbar"]', "#pageDots", "#pager", "#bottomNav"], chrome: ['[data-ds-id="app-topbar"]', "#pageDots", "#bottomNav"], page: '#pagerTrack > .page[data-page="0"]' },
    active:    { label: "Süreçteki Siparişler",  track: 1, sample: "active",    dyn: "#surecteOrders",     scene: ['[data-ds-id="app-topbar"]', "#pageDots", "#pager", "#bottomNav"], chrome: ['[data-ds-id="app-topbar"]', "#pageDots", "#bottomNav"], page: '#pagerTrack > .page[data-page="1"]' },
    completed: { label: "Tamamlanan Siparişler", track: 3, sample: "completed", dyn: "#tamamlananOrders",  scene: ['[data-ds-id="app-topbar"]', "#pageDots", "#pager", "#bottomNav"], chrome: ['[data-ds-id="app-topbar"]', "#pageDots", "#bottomNav"], page: '#pagerTrack > .page[data-page="2"]' },
    sales:     { label: "Satışlar",              body: "sales-open",    scene: ["#bottomNav", "#salesView"],    chrome: ["#bottomNav"], page: "#salesView" },
    settings:  { label: "Ayarlar",               body: "settings-open", scene: ["#bottomNav", "#settingsView"], chrome: ["#bottomNav"], page: "#settingsView" }
  };
  var PAGE_ORDER = ["waiting", "active", "completed", "sales", "settings"];

  var DEVICES = [
    ["auto", "Otomatik (ekran)", 0, 0], ["360x780", "Telefon 360×780", 360, 780], ["412x915", "Telefon 412×915", 412, 915],
    ["768x1024", "Tablet 768×1024", 768, 1024], ["1024x768", "Yatay 1024×768", 1024, 768]
  ];

  var ed = null; // tekil editör durumu

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cssq(k) { return String(k).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }

  function isMobile() { return window.matchMedia("(max-width: 899px)").matches; }

  // ------------------------------------------------------------------
  // Arayüz iskeleti
  // ------------------------------------------------------------------
  function buildUI() {
    var root = document.createElement("div");
    root.id = "kvEditor";
    root.className = "kv-root";
    root.setAttribute("data-kv-ignore", "1");
    root.hidden = true;
    var I = R.icon;
    root.innerHTML =
      '<header class="kv-toolbar">' +
        '<button type="button" class="kv-btn" data-act="close" title="Kapat">' + I("close", 20) + "</button>" +
        '<select class="kv-select kv-page-sel" aria-label="Sayfa">' + PAGE_ORDER.map(function (p) { return '<option value="' + p + '">' + esc(PAGES[p].label) + "</option>"; }).join("") + "</select>" +
        '<span class="kv-sp"></span>' +
        '<label class="kv-prev" title="Önizleme: açıkken butonlara basıp test edebilirsin"><span class="kv-prev-t kv-hide-sm">Önizleme</span><input type="checkbox" class="kv-prev-cb" aria-label="Önizleme"><span class="kv-sw"></span></label>' +
        '<button type="button" class="kv-btn" data-act="undo" title="Geri al">' + I("undo", 20) + "</button>" +
        '<button type="button" class="kv-btn" data-act="redo" title="Yinele">' + I("redo", 20) + "</button>" +
        '<select class="kv-select kv-dev-sel kv-hide-sm" aria-label="Cihaz boyutu">' + DEVICES.map(function (d) { return '<option value="' + d[0] + '">' + esc(d[1]) + "</option>"; }).join("") + "</select>" +
        '<button type="button" class="kv-btn kv-save" data-act="save" title="Kaydet">' + I("save", 20) + '<span class="kv-dot"></span></button>' +
        '<button type="button" class="kv-btn" data-act="menu" title="Menü">' + I("menu", 20) + "</button>" +
      "</header>" +
      '<div class="kv-body">' +
        '<aside class="kv-left"><div class="kv-tabs"><button type="button" class="on" data-tab="pal">Bileşenler</button><button type="button" data-tab="tree">Ağaç</button></div>' +
          '<div class="kv-pal kv-scroll"></div><div class="kv-tree kv-scroll" hidden></div></aside>' +
        '<main class="kv-canvas"><div class="kv-canvas-scroll"><div class="kv-stage"><iframe class="kv-frame" title="Tasarım tuvali"></iframe></div></div>' +
          '<div class="kv-overlay">' +
            '<div class="kv-sel" hidden><span class="kv-sel-label"></span></div>' +
            '<div class="kv-drop-box" hidden></div><div class="kv-drop-line" hidden></div><div class="kv-drop-msg" hidden></div>' +
            '<div class="kv-ghost" hidden></div>' +
            '<div class="kv-selbar" hidden>' +
              '<button type="button" data-sb="parent" title="Üst bileşeni seç">' + I("parent", 18) + "</button>" +
              '<button type="button" data-sb="up" title="Yukarı / sola">' + I("up", 18) + "</button>" +
              '<button type="button" data-sb="down" title="Aşağı / sağa">' + I("down", 18) + "</button>" +
              '<button type="button" data-sb="dup" title="Kopyala">' + I("copy", 18) + "</button>" +
              '<button type="button" data-sb="del" title="Sil / gizle">' + I("trash", 18) + "</button>" +
              '<button type="button" data-sb="props" class="kv-sb-props" title="Özellikler">' + I("sliders", 18) + "</button>" +
            "</div>" +
          "</div>" +
          '<button type="button" class="kv-fab kv-fab-l" data-act="toggle-left" title="Bileşenler">' + I("layers", 22) + "</button>" +
          '<button type="button" class="kv-fab kv-fab-r" data-act="toggle-right" title="Özellikler">' + I("sliders", 22) + "</button>" +
          '<div class="kv-loading" hidden>Sayfa yükleniyor…</div>' +
        "</main>" +
        '<aside class="kv-right"><div class="kv-right-h">Özellikler<button type="button" class="kv-btn kv-hide-lg" data-act="toggle-right">' + I("close", 18) + '</button></div><div class="kv-props kv-scroll"></div></aside>' +
      "</div>" +
      '<div class="kv-scrim" data-act="scrim"></div>' +
      '<div class="kv-toast" hidden></div>' +
      '<div class="kv-modal" hidden><div class="kv-modal-card"></div></div>';
    document.body.appendChild(root);
    return root;
  }

  function q(sel) { return ed.root.querySelector(sel); }

  // ------------------------------------------------------------------
  // Yardımcılar: toast, modal
  // ------------------------------------------------------------------
  function toast(msg, ms) {
    var t = q(".kv-toast");
    t.textContent = msg; t.hidden = false;
    clearTimeout(ed.toastTm);
    ed.toastTm = setTimeout(function () { t.hidden = true; }, ms || 2200);
  }

  function modal(opts) {
    var m = q(".kv-modal"), card = m.querySelector(".kv-modal-card");
    card.innerHTML = "<h3>" + esc(opts.title || "") + "</h3><div class=\"kv-modal-b\">" + (opts.html || "") + "</div><div class=\"kv-modal-f\"></div>";
    var f = card.querySelector(".kv-modal-f");
    (opts.buttons || [{ label: "Tamam" }]).forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button"; btn.textContent = b.label; if (b.primary) btn.className = "primary"; if (b.danger) btn.className = "danger";
      btn.addEventListener("click", function () { if (!b.keep) hideModal(); if (b.onClick) b.onClick(card); });
      f.appendChild(btn);
    });
    m.hidden = false;
    return card;
  }
  function hideModal() { q(".kv-modal").hidden = true; }

  // ------------------------------------------------------------------
  // Sahne (iframe) oluşturma — gerçek sayfanın DOM kopyası
  // ------------------------------------------------------------------
  function sceneHTML(cfg, name) {
    var de = document.documentElement;
    var head = ['<meta charset="utf-8">', '<meta name="viewport" content="width=device-width,initial-scale=1">'];
    [].forEach.call(document.head.children, function (n) {
      if (n.tagName === "LINK" && /stylesheet/i.test(n.rel) && !/visual-editor/.test(n.getAttribute("href") || "")) head.push(n.outerHTML);
      else if (n.tagName === "STYLE" && n.id !== "kv-overrides" && n.id !== "kv-base") head.push(n.outerHTML);
    });
    head.push('<style id="kv-frame-style" data-kv-ignore="1">' + FRAME_CSS + "</style>");
    var els = [];
    cfg.scene.forEach(function (sel) { var e = document.querySelector(sel); if (e) els.push(e); });
    els.sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
    var body = els.map(function (e) {
      var c = e.cloneNode(true);
      c.removeAttribute("hidden");
      [].forEach.call(c.querySelectorAll("[data-kv-custom]"), function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
      if (c.id === "pager") {
        var tr = c.querySelector("#pagerTrack");
        if (tr) tr.setAttribute("style", "transition:none!important;transform:translateX(-" + (cfg.track * 100 / 4) + "%)!important");
      }
      return c.outerHTML;
    }).join("\n");
    var bc = (document.body.className || "").split(/\s+/).filter(function (c) { return c && !/^(login-active|kv-editing|ds-)/.test(c); });
    if (cfg.body) bc.push(cfg.body);
    bc.push("kv-scene");
    return "<!DOCTYPE html><html lang=\"tr\" class=\"" + esc(de.className) + "\"" + (de.getAttribute("style") ? ' style="' + esc(de.getAttribute("style")) + '"' : "") +
      "><head>" + head.join("\n") + "</head><body class=\"" + esc(bc.join(" ")) + "\">" + body + "</body></html>";
  }

  var FRAME_CSS = [
    "*{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;-webkit-tap-highlight-color:transparent}",
    "html{scroll-behavior:auto!important}",
    "[data-kv-custom]:empty{min-height:44px;outline:1px dashed rgba(40,104,232,.75);outline-offset:-1px}",
    "[data-kv-sample]{position:relative}",
    "[data-kv-sample]::after{content:'ÖRNEK KART';position:absolute;right:8px;top:6px;font:700 9px/1 system-ui,sans-serif;letter-spacing:.08em;color:#fff;background:rgba(40,104,232,.9);padding:3px 6px;border-radius:99px;z-index:5;pointer-events:none}",
    "*{caret-color:transparent}",
    "html,body{touch-action:pan-x pan-y}",
    "body.kv-pv [data-kv-sample]::after{display:none!important}",
    "body.kv-pv [data-kv-custom]:empty{outline:none!important;min-height:0!important}",
    "body.kv-pv .slide-thumb{touch-action:none!important}",
    "body.kv-pv *{-webkit-tap-highlight-color:rgba(0,0,0,.08)}"
  ].join("\n");

  function waitStyles(doc) {
    var links = [].slice.call(doc.querySelectorAll('link[rel~="stylesheet"]'));
    return Promise.race([
      Promise.all(links.map(function (l) {
        return new Promise(function (res) { if (l.sheet) res(); else { l.addEventListener("load", res); l.addEventListener("error", res); } });
      })),
      new Promise(function (res) { setTimeout(res, 4000); })
    ]);
  }

  // Örnek kart: uygulamanın KENDİ kart çizicisiyle (veri yoksa, yalnızca tuvalde)
  function injectSample(doc, cfg) {
    if (!cfg.sample || !cfg.dyn) return;
    var cont = doc.querySelector(cfg.dyn);
    if (!cont || cont.querySelector(".order-card")) return;
    var html = window.KuryeApp && KuryeApp.sampleCard ? KuryeApp.sampleCard(cfg.sample) : "";
    if (!html) return;
    var tmp = document.createElement("div");
    tmp.setAttribute("data-kv-ignore", "1");
    tmp.style.cssText = "position:fixed;left:-9999px;top:0;width:360px;visibility:hidden";
    tmp.innerHTML = html;
    document.body.appendChild(tmp);
    try { if (window.lucide && lucide.createIcons) lucide.createIcons(); } catch (e) {}
    var out = tmp.innerHTML;
    document.body.removeChild(tmp);
    cont.innerHTML = out;
    KV.Mapper.stamp(cont);
  }

  // ------------------------------------------------------------------
  // Sayfa yükleme
  // ------------------------------------------------------------------
  // Kart şablonunun (item) serileştirilmiş hali — değişiklik tespiti için
  function cardJson(root) {
    if (!root || !KV.Cards) return "";
    var f = KV.Cards.findItem([KV.serializeNode(root)]);
    return f ? JSON.stringify(f.node) : "";
  }

  function loadPage(name) {
    var cfg = PAGES[name];
    var token = ++ed.loadToken;
    q(".kv-loading").hidden = false;
    KV.Mapper.stamp(document.body); // canlı DOM'da anahtarlar güncel olsun
    var iframe = ed.iframe;
    var doc = iframe.contentDocument;
    doc.open(); doc.write(sceneHTML(cfg, name)); doc.close();
    return waitStyles(doc).then(function () {
      if (token !== ed.loadToken) return;
      injectSample(doc, cfg);
      // Sahne kök öğeleri
      var chromeEls = cfg.chrome.map(function (s) { return doc.querySelector(s); }).filter(Boolean);
      var pageEl = doc.querySelector(cfg.page);
      var sceneEls = chromeEls.concat(pageEl ? [pageEl] : []);
      sceneEls.sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
      var scanned = KV.Mapper.scan(doc, sceneEls);
      var saved = KV.Storage.loadAll();
      var freshKeys = {}, fresh = [];
      var cached = ed.pages[name];
      var roots = scanned.map(function (r) {
        var isPage = pageEl && r.key === pageEl.getAttribute("data-kv");
        if (!isPage && ed.chrome[r.key]) return ed.chrome[r.key];
        if (isPage && cached && cached.pageRoot) return cached.pageRoot;
        r.owner = isPage ? name : "chrome";
        ed.native[r.key] = KV.serializeNode(r);
        freshKeys[r.key] = true; fresh.push(r);
        return r;
      });
      if (fresh.length) {
        var sv = {};
        ["chrome", name].forEach(function (o) {
          var rec = saved[o];
          var list = KV.Storage.treeOf(rec).filter(function (sr) { return freshKeys[sr.key]; });
          if (list.length) sv[o] = list;
        });
        // Bekleyen + Süreçteki kart şablonu ortaktır: diğer sayfada düzenlenmiş şablon bu sayfaya da uygulanır
        if (KV.Cards && KV.Cards.OWNERS.indexOf(name) >= 0) {
          var nw = KV.Cards.newest(saved);
          if (nw && nw.owner !== name) {
            var lst = sv[name];
            if (!(lst && KV.Cards.replaceItem(lst, nw.item))) {
              var pr = fresh.filter(function (r) { return r.owner === name; })[0];
              if (pr) { var ser = [KV.serializeNode(pr)]; if (KV.Cards.replaceItem(ser, nw.item)) sv[name] = ser; }
            }
          }
        }
        DM().reconcile(fresh, sv);
        fresh.forEach(function (r) { if (r.owner === "chrome") ed.chrome[r.key] = r; });
      }
      var model = new (DM())(roots);
      model.captureFlags();
      ed.model = model;
      ed.renderer = new KV.Renderer(doc);
      var hist = cached ? cached.history : null;
      if (!hist) hist = new KV.UndoRedoManager(model, onHistory);
      hist.model = model;
      ed.history = hist;
      ed.pages[name] = { pageRoot: roots.filter(function (r) { return r.owner === name; })[0] || null, history: hist };
      ed.cardSnap = ed.cardSnap || {};
      if (!cached && ed.pages[name].pageRoot) ed.cardSnap[name] = cardJson(ed.pages[name].pageRoot);
      ed.doc = doc;
      ed.sel = null;
      ed.renderer.render(model.roots);
      ed.dnd.bindFrame(doc);
      bindPreview(doc);
      if (doc.body) doc.body.classList.toggle("kv-pv", !!ed.preview);
      doc.addEventListener("scroll", scheduleOverlay, true);
      doc.defaultView.addEventListener("resize", scheduleOverlay);
      doc.addEventListener("pointerdown", function (e) {
        // boşluğa dokunma: seçimi kaldır (bileşen yoksa)
        if (ed.preview) return;
        if (!e.target.closest || !e.target.closest("[data-kv]")) select(null);
      }, true);
      applyDevice();
      ed.tree.render();
      ed.props.show(null);
      updateToolbar();
      scheduleOverlay();
      q(".kv-loading").hidden = true;
      try { sessionStorage.setItem("kv_last_page", name); } catch (e) {}
    });
  }

  // ------------------------------------------------------------------
  // Önizleme modu: düzenleme kapalı, butonlar test edilir
  // ------------------------------------------------------------------
  var PREVIEW_PAGES = ["waiting", "active", "completed"];

  function switchPage(name) {
    if (!PAGES[name] || name === ed.page) return;
    ed.page = name;
    q(".kv-page-sel").value = name;
    loadPage(name);
  }

  function setPreview(on) {
    ed.preview = !!on;
    ed.root.classList.toggle("kv-preview", ed.preview);
    var cb = q(".kv-prev-cb");
    if (cb) cb.checked = ed.preview;
    if (ed.preview) {
      try { if (ed.dnd && ed.dnd._end) ed.dnd._end(true); } catch (e) {}
      select(null);
      setPanel("left", false); setPanel("right", false);
    }
    if (ed.doc && ed.doc.body) ed.doc.body.classList.toggle("kv-pv", ed.preview);
    scheduleOverlay();
    toast(ed.preview ? "Önizleme açık: butonlara basıp test edebilirsin" : "Önizleme kapalı: düzenleme modu", 2400);
  }

  var kvThumbX = function (thumb, px) {
    if (!thumb) return;
    if (!px) {
      // Başlangıç/sıfırlama: inline değerleri kaldır, editörün kendi transform'u (ör. translateY(-50%)) aynen kalsın
      thumb.style.removeProperty("translate");
      thumb.style.removeProperty("transform");
      thumb.style.removeProperty("transition");
      thumb.__kvBase = null;
      return;
    }
    thumb.style.setProperty("transition", "none", "important");
    if (window.CSS && CSS.supports && CSS.supports("translate", "1px 0px")) {
      // "translate" ayrı bir özellik: editörün transform'uyla birleşir, onu bozmaz
      thumb.style.setProperty("translate", px + "px 0px", "important");
    } else {
      // Yedek: editörün mevcut transform'unu koruyup yatay kaydırmayı üstüne ekle
      if (thumb.__kvBase == null) {
        thumb.style.removeProperty("transform");
        var b = getComputedStyle(thumb).transform;
        thumb.__kvBase = (b && b !== "none") ? b : "";
      }
      thumb.style.setProperty("transform", "translateX(" + px + "px) " + thumb.__kvBase, "important");
    }
  };

  function bindPreview(doc) {
    // Kaydırarak teslim et çubuğu
    doc.addEventListener("pointerdown", function (e) {
      if (!ed.preview) return;
      var thumb = e.target.closest && e.target.closest(".slide-thumb");
      if (!thumb) return;
      var track = thumb.closest(".slide-track");
      if (!track || track.classList.contains("is-complete")) return;
      e.preventDefault();
      var label = track.querySelector(".slide-label");
      var orig = label ? label.textContent : "";
      var max = Math.max(0, track.getBoundingClientRect().width - thumb.getBoundingClientRect().width - 8);
      var start = e.clientX, cur = 0, id = e.pointerId;
      try { thumb.setPointerCapture(id); } catch (x) {}
      function reset() {
        track.classList.remove("is-complete");
        kvThumbX(thumb, 0);
        track.style.setProperty("--slide-progress", "0%");
        if (label) label.textContent = orig;
      }
      function mv(ev) {
        if (ev.pointerId !== id) return;
        cur = Math.max(0, Math.min(max, ev.clientX - start));
        kvThumbX(thumb, cur);
        track.style.setProperty("--slide-progress", (cur / (max || 1) * 100) + "%");
        if (label) label.textContent = cur / (max || 1) >= 0.9 ? "Bırak ve teslim et" : orig;
      }
      function up(ev) {
        if (ev.pointerId !== id) return;
        thumb.removeEventListener("pointermove", mv);
        thumb.removeEventListener("pointerup", up);
        thumb.removeEventListener("pointercancel", up);
        if (cur >= max * 0.9 && max > 0) {
          track.classList.add("is-complete");
          kvThumbX(thumb, max);
          track.style.setProperty("--slide-progress", "100%");
          if (label) label.textContent = "Teslim edildi";
          setTimeout(reset, 1500);
        } else reset();
      }
      thumb.addEventListener("pointermove", mv);
      thumb.addEventListener("pointerup", up);
      thumb.addEventListener("pointercancel", up);
    }, true);

    doc.addEventListener("click", function (e) {
      if (!ed.preview) return;
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest(".slide-track")) { e.preventDefault(); return; }

      var nav = t.closest("[data-bottom]");
      if (nav) {
        e.preventDefault();
        var d = nav.getAttribute("data-bottom");
        if (d === "sales") switchPage("sales");
        else if (d === "settings") switchPage("settings");
        else if (PREVIEW_PAGES.indexOf(ed.page) < 0) switchPage("waiting");
        return;
      }
      var dot = t.closest(".page-dot[data-page], .tab[data-page]");
      if (dot) {
        e.preventDefault();
        var pg = PREVIEW_PAGES[Number(dot.getAttribute("data-page"))];
        if (pg) switchPage(pg);
        return;
      }
      var tog = t.closest("[data-customer-toggle]");
      if (tog) {
        e.preventDefault();
        var det = doc.querySelector('[data-customer-details="' + cssq(tog.getAttribute("data-customer-toggle")) + '"]');
        if (det) { det.hidden = !det.hidden; tog.classList.toggle("expanded", !det.hidden); }
        return;
      }
      var take = t.closest("[data-take-id]");
      if (take) {
        e.preventDefault();
        if (take.getAttribute("data-kv-busy")) return;
        var html = take.innerHTML;
        take.setAttribute("data-kv-busy", "1");
        take.innerHTML = "<span>İşleniyor...</span>";
        setTimeout(function () { take.innerHTML = html; take.removeAttribute("data-kv-busy"); }, 1100);
        return;
      }
      var btn = t.closest("button, a, [role=button], [data-phone], [data-nav], [data-coordinate], [data-support], [data-notifications], [data-refresh], .settings-item, .icon-btn");
      if (btn) {
        e.preventDefault();
        var name = btn.getAttribute("aria-label") || btn.getAttribute("title") || (btn.textContent || "").replace(/\s+/g, " ").trim().slice(0, 28) || "Buton";
        toast("Önizleme: " + name, 1400);
      }
    }, true);
  }

  function DM() { return KV.DesignModel; }

  // ------------------------------------------------------------------
  // Cihaz boyutu / ölçek
  // ------------------------------------------------------------------
  function applyDevice() {
    if (!ed.iframe) return;
    var sc = q(".kv-canvas-scroll");
    var cw = sc.clientWidth, ch = sc.clientHeight;
    var d = DEVICES.filter(function (x) { return x[0] === ed.device; })[0] || DEVICES[0];
    var W, H, s = 1;
    if (!d[2]) { W = cw; H = ch; }
    else {
      W = d[2]; H = d[3];
      s = Math.min(1, (cw - 16) / W, (ch - 16) / H);
      if (s <= 0 || !isFinite(s)) s = 1;
    }
    var st = q(".kv-stage");
    st.style.width = Math.round(W * s) + "px";
    st.style.height = Math.round(H * s) + "px";
    ed.iframe.style.width = W + "px";
    ed.iframe.style.height = H + "px";
    ed.iframe.style.transform = s === 1 ? "none" : "scale(" + s + ")";
    ed.scale = s;
    scheduleOverlay();
  }

  // ------------------------------------------------------------------
  // Kaplama (seçim kutusu, seçim çubuğu)
  // ------------------------------------------------------------------
  function toMain(r) {
    var fr = ed.iframe.getBoundingClientRect(), cv = q(".kv-canvas").getBoundingClientRect(), s = ed.scale || 1;
    return { left: fr.left - cv.left + r.left * s, top: fr.top - cv.top + r.top * s, width: r.width * s, height: r.height * s };
  }

  function elFor(key) {
    if (!key || !ed.renderer) return null;
    return ed.renderer.find(key);
  }

  function scheduleOverlay() {
    if (ed.ovRaf) return;
    ed.ovRaf = requestAnimationFrame(function () { ed.ovRaf = 0; updateOverlay(); });
  }

  function updateOverlay() {
    var sel = q(".kv-sel"), bar = q(".kv-selbar");
    var el = elFor(ed.sel);
    if (!el || ed.dragging) { sel.hidden = true; bar.hidden = true; return; }
    var r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) { sel.hidden = true; bar.hidden = true; return; }
    var m = toMain(r);
    sel.hidden = false;
    sel.style.cssText = "left:" + m.left + "px;top:" + m.top + "px;width:" + m.width + "px;height:" + m.height + "px";
    var node = ed.model.find(ed.sel);
    q(".kv-sel-label").textContent = (node && (node.name || node.type)) || "";
    sel.classList.toggle("top-in", m.top < 22);
    bar.hidden = false;
    var cv = q(".kv-canvas").getBoundingClientRect();
    var bw = bar.offsetWidth || 240, bh = bar.offsetHeight || 36;
    var top = m.top - bh - 6 - (m.top < 22 ? 0 : 16);
    if (top < 4) top = Math.min(m.top + m.height + 6, cv.height - bh - 4);
    if (top < 4) top = 4;
    var left = Math.max(4, Math.min(m.left, cv.width - bw - 4));
    bar.style.left = left + "px"; bar.style.top = top + "px";
    // bar düğme durumları
    var can = ed.host.canMove(ed.sel);
    bar.querySelector('[data-sb="up"]').disabled = !can;
    bar.querySelector('[data-sb="down"]').disabled = !can;
    bar.querySelector('[data-sb="dup"]').disabled = !(node && !(node.flags && (node.flags.item || node.flags.locked)) && ed.model.parentOf(ed.sel));
    bar.querySelector('[data-sb="parent"]').disabled = !ed.model.parentOf(ed.sel);
  }

  // ------------------------------------------------------------------
  // Seçim
  // ------------------------------------------------------------------
  function select(key, opts) {
    opts = opts || {};
    if (key && !ed.model.find(key)) key = null;
    ed.sel = key;
    if (key && ed.tree.reveal(key)) { /* ağaç genişledi */ }
    ed.tree.render();
    if (key) ed.tree.scrollToSelected();
    ed.props.show(key);
    var el = elFor(key);
    if (el && opts.from === "tree" && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {} }
    if (key && isMobile() && opts.from === "tree") setPanel("left", false);
    scheduleOverlay();
  }

  // ------------------------------------------------------------------
  // Değişiklik işlemleri
  // ------------------------------------------------------------------
  function rerender(structural) {
    ed.renderer.render(ed.model.roots);
    if (structural) ed.tree.render();
    scheduleOverlay();
  }

  function onHistory(kind, action) {
    ed.dirty = true;
    updateToolbar();
    if (kind === "undo" || kind === "redo") {
      ed.renderer.render(ed.model.roots);
      if (ed.sel && !ed.model.find(ed.sel)) ed.sel = null;
      ed.tree.render();
      ed.props.show(ed.sel);
      scheduleOverlay();
    }
  }

  function updateToolbar() {
    if (!ed) return;
    q('[data-act="undo"]').disabled = !(ed.history && ed.history.canUndo());
    q('[data-act="redo"]').disabled = !(ed.history && ed.history.canRedo());
    q(".kv-save").classList.toggle("dirty", !!ed.dirty);
  }

  function applyChanges(key, changes) {
    var action = ed.model.update(key, changes);
    if (!action) return;
    ed.history.record(action);
    var structural = !!(changes.name !== undefined || ("visibility" in changes));
    rerender(structural);
    if (changes.name !== undefined) q(".kv-sel-label").textContent = changes.name || "";
  }

  function addNew(paletteId, parentKey, index) {
    var node = R.createNodeData(paletteId);
    if (!node) return;
    var parent = ed.model.find(parentKey);
    node.flags = { inItem: !!(parent && parent.flags && parent.flags.inItem) };
    var action = ed.model.add(node, parentKey, index);
    ed.history.record(action);
    rerender(true);
    select(node.key);
  }

  function moveNode(key, parentKey, index) {
    var action = ed.model.move(key, parentKey, index);
    if (!action) { toast("Konum değişmedi"); return; }
    ed.history.record(action);
    rerender(true);
    select(key);
  }

  function deleteSel() {
    var key = ed.sel; if (!key) return;
    var node = ed.model.find(key);
    if (!node) return;
    if (node.flags && node.flags.locked) { toast("Yapısal öğe: silinemez"); return; }
    if (node.flags && node.flags.item) { toast("Kart şablonu silinemez (gizlemek için göz simgesi)"); return; }
    if (node.kind === "custom") {
      var chk = ed.model.canRemove(key);
      if (!chk.ok) { toast(chk.reason || "Silinemez", 3200); return; }
      var parent = ed.model.parentOf(key);
      var action = ed.model.remove(key);
      ed.history.record(action);
      rerender(true);
      select(parent ? parent.key : null);
    } else {
      applyChanges(key, { visibility: "gone" });
      toast("Uygulama bileşeni silinmez, gizlendi (geri alınabilir)", 2800);
      ed.tree.render();
    }
  }

  function duplicateSel() {
    var key = ed.sel; if (!key) return;
    var action = ed.model.duplicate(key);
    if (!action) { toast("Bu bileşen kopyalanamaz"); return; }
    ed.history.record(action);
    rerender(true);
    select(action.node.key);
    if (ed.model.find(action.node.key) && ed.model.find(key).kind === "native") toast("Kopya yalnızca görseldir; düğme işlevleri kopyalanmaz", 3000);
  }

  function shift(delta) {
    var key = ed.sel; if (!key) return;
    var parent = ed.model.parentOf(key); if (!parent) return;
    if (!ed.host.canMove(key)) { toast("Bu bileşen taşınamaz"); return; }
    var idx = ed.model.indexOf(key), n = parent.children.length;
    var to = idx + delta;
    if (to < 0 || to >= n) { toast("Başka yere taşımak için sürükleyin"); return; }
    moveNode(key, parent.key, delta > 0 ? idx + 2 : idx - 1);
  }

  function toggleHidden(key) {
    var node = ed.model.find(key); if (!node) return;
    applyChanges(key, { visibility: node.props.visibility === "gone" ? undefined : "gone" });
    ed.tree.render();
    if (ed.sel === key) ed.props.show(key);
  }

  // ------------------------------------------------------------------
  // Panel (mobil çekmece) yönetimi
  // ------------------------------------------------------------------
  function setPanel(side, open) {
    var el = q(side === "left" ? ".kv-left" : ".kv-right");
    if (!isMobile()) { el.classList.remove("open"); return; }
    el.classList.toggle("open", open);
    if (open) q(side === "left" ? ".kv-right" : ".kv-left").classList.remove("open");
    q(".kv-scrim").classList.toggle("on", open);
  }
  function togglePanel(side) {
    var el = q(side === "left" ? ".kv-left" : ".kv-right");
    setPanel(side, !el.classList.contains("open"));
  }

  // ------------------------------------------------------------------
  // Kaydet / sıfırla / dışa-içe aktar
  // ------------------------------------------------------------------
  function save() {
    var owners = {};
    var seen = {};
    // chrome kökleri (tüm sayfalarda ortak)
    var chromeRoots = [];
    Object.keys(ed.chrome).forEach(function (k) { chromeRoots.push(ed.chrome[k]); });
    if (chromeRoots.length || Object.keys(KV.Storage.loadAll()).indexOf("chrome") >= 0) {
      var prev = KV.Storage.treeOf(KV.Storage.loadAll().chrome);
      var keep = prev.filter(function (sr) { return !ed.chrome[sr.key]; });
      owners.chrome = keep.concat(chromeRoots.map(KV.serializeNode));
    }
    Object.keys(ed.pages).forEach(function (p) {
      var pr = ed.pages[p].pageRoot;
      if (pr) owners[p] = [KV.serializeNode(pr)];
    });
    // Kart şablonu ortak: en son düzenlenen sayfadaki kart tasarımı diğer kart sayfasına da yazılır
    var cardMeta = {}, stale = [];
    if (KV.Cards) {
      ed.cardSnap = ed.cardSnap || {};
      var cp = KV.Cards.OWNERS.filter(function (p) { return ed.pages[p] && ed.pages[p].pageRoot; });
      var changed = cp.filter(function (p) { return cardJson(ed.pages[p].pageRoot) !== ed.cardSnap[p]; });
      if (changed.length) {
        var src = changed.indexOf(ed.page) >= 0 ? ed.page : changed[0];
        var fi = KV.Cards.findItem(owners[src]);
        if (fi) {
          var now = Date.now();
          cardMeta[src] = now;
          ed.cardSnap[src] = cardJson(ed.pages[src].pageRoot);
          cp.forEach(function (p) {
            if (p !== src && owners[p] && KV.Cards.replaceItem(owners[p], fi.node)) { cardMeta[p] = now; stale.push(p); }
          });
        }
      }
    }
    var ok = KV.Storage.saveOwners(owners, cardMeta);
    ed.dirty = false;
    updateToolbar();
    KV.Runtime.reload();
    stale.forEach(function (p) { delete ed.pages[p]; delete ed.cardSnap[p]; });
    if (stale.indexOf(ed.page) >= 0) loadPage(ed.page);
    toast(ok ? "Tasarım kaydedildi" : "Kaydedilemedi (depolama kullanılamıyor)", 2200);
    return ok;
  }

  function resetPage() {
    modal({
      title: "Sayfayı sıfırla",
      html: "<p>Bu sayfadaki tüm düzen ve özellik değişiklikleri uygulamanın özgün görünümüne döner. Geri alınabilir; <b>Kaydet</b>'e basana kadar kalıcı olmaz.</p>",
      buttons: [{ label: "Vazgeç" }, { label: "Sıfırla", danger: true, onClick: function () {
        var page = ed.page, model = ed.model;
        var snapRoots = model.roots.filter(function (r) { return r.owner === page; }).map(function (r) { return ed.native[r.key]; }).filter(Boolean);
        if (!snapRoots.length) return;
        var fi = model._flagIndex || {};
        var fresh = snapRoots.map(function (s) {
          var n = KV.deserializeNode(s); n.owner = page;
          (function fill(x) { var f = fi[x.key]; if (f) { x.flags = f.flags; x.native = f.native; } x.children.forEach(fill); })(n);
          return n;
        });
        var action = model.override(page, fresh, "Sayfayı sıfırla");
        ed.history.record(action);
        rerender(true); select(null);
        toast("Sayfa varsayılana döndü");
      } }]
    });
  }

  function download(name, text) {
    try {
      var blob = new Blob([text], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    } catch (e) { toast("İndirme desteklenmiyor; metni kopyalayın"); }
  }

  function exportDlg(all) {
    // dışa aktarma kaydedilmiş tasarımı verir; bekleyen değişiklik varsa uyar
    var text = all ? KV.Storage.exportAll() : KV.Storage.exportOwner(ed.page);
    var fname = all ? "kurye-tasarim.json" : ed.page + ".json";
    var card = modal({
      title: all ? "Tüm tasarımları dışa aktar" : fname + " (kayıtlı sürüm)",
      html: (ed.dirty ? '<p class="kv-warn">Kaydedilmemiş değişiklikler var; önce Kaydet\'e basın.</p>' : "") + '<textarea class="kv-in kv-ta kv-export" readonly rows="10"></textarea>',
      buttons: [{ label: "Kopyala", keep: true, onClick: function (c) {
        var ta = c.querySelector("textarea"); ta.select();
        try { (navigator.clipboard && navigator.clipboard.writeText(text)) || document.execCommand("copy"); } catch (e) { try { document.execCommand("copy"); } catch (e2) {} }
        toast("Kopyalandı");
      } }, { label: "İndir", keep: true, onClick: function () { download(fname, text); } }, { label: "Kapat", primary: true }]
    });
    card.querySelector("textarea").value = text;
  }

  function importDlg() {
    var card = modal({
      title: "Tasarım içe aktar",
      html: '<p>Dışa aktarılmış JSON\'u yapıştırın veya dosya seçin. Aynı sahibin kayıtlı tasarımı <b>üzerine yazılır</b>.</p><textarea class="kv-in kv-ta" rows="8" placeholder="{ ... }"></textarea><input type="file" accept="application/json,.json" class="kv-file">',
      buttons: [{ label: "Vazgeç" }, { label: "İçe aktar", primary: true, keep: true, onClick: function (c) {
        try {
          var designs = KV.Storage.parseImport(c.querySelector("textarea").value);
          var owners = {};
          Object.keys(designs).forEach(function (o) { owners[o] = KV.Storage.treeOf(designs[o]); });
          KV.Storage.saveOwners(owners);
          hideModal();
          resetSession();
          KV.Runtime.reload();
          loadPage(ed.page).then(function () { toast("İçe aktarıldı"); });
        } catch (e) { toast("Geçersiz dosya: " + e.message, 3500); }
      } }]
    });
    card.querySelector(".kv-file").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var rd = new FileReader(); rd.onload = function () { card.querySelector("textarea").value = String(rd.result); }; rd.readAsText(f);
    });
  }

  function helpDlg() {
    modal({
      title: "Kullanım",
      html: "<ul class=\"kv-help\"><li><b>Seç:</b> tuvalde bileşene dokunun.</li><li><b>Ekle:</b> paletten tuvale sürükleyin (dokunmatikte uzun basın) ya da bir kapsayıcı seçip palet öğesine dokunun.</li><li><b>Taşı / sırala:</b> bileşene uzun basıp başka kapsayıcıya bırakın; ya da ↑ ↓ düğmeleri.</li><li><b>İç içe:</b> LinearLayout, CardView vb. içine bırakın. Hedef çerçevesi ve ekleme çizgisi gösterilir.</li><li><b>Özellikler:</b> sağ panel (mobilde ⚙ düğmesi). Değerler anında uygulanır; × yerel değere döndürür.</li><li><b>Uygulama bileşenleri</b> silinmez, gizlenir; işlevleri ve id'leri korunur.</li><li><b>Sipariş kartları</b> şablondur: bir kartta yapılan değişiklik tüm kartlara uygulanır.</li><li>Kısayollar: Ctrl+Z / Ctrl+Y / Ctrl+S / Delete.</li></ul>",
      buttons: [{ label: "Tamam", primary: true }]
    });
  }

  function menu() {
    var card = modal({
      title: "Menü",
      html: '<div class="kv-menu"><button data-m="reset">Bu sayfayı sıfırla</button><button data-m="exp">Bu sayfayı dışa aktar (JSON)</button><button data-m="expall">Tümünü dışa aktar</button><button data-m="imp">İçe aktar…</button><button data-m="theme">Temalar (10 hazır tema)</button><button data-m="help">Kullanım</button></div>',
      buttons: [{ label: "Kapat" }]
    });
    card.querySelector(".kv-menu").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      hideModal();
      var m = b.getAttribute("data-m");
      setTimeout(function () { ({ reset: resetPage, exp: function () { exportDlg(false); }, expall: function () { exportDlg(true); }, imp: importDlg, help: helpDlg, theme: function () { if (KV.Theme) KV.Theme.openPicker(); } })[m](); }, 0);
    });
  }

  // ------------------------------------------------------------------
  // Aç / kapat
  // ------------------------------------------------------------------
  function resetSession() {
    ed.pages = {}; ed.chrome = {}; ed.native = {}; ed.dirty = false; ed.history = null; ed.model = null;
  }

  function open(page) {
    if (!ed) init();
    if (!ed.root.hidden) return;
    resetSession();
    document.body.classList.add("kv-editing");
    ed.root.hidden = false;
    KV.Runtime.pause(true);
    var start = page || (function () { try { return sessionStorage.getItem("kv_last_page"); } catch (e) { return null; } })() || "settings";
    if (!PAGES[start]) start = "settings";
    ed.page = start;
    q(".kv-page-sel").value = start;
    setPanel("left", false); setPanel("right", false);
    // tuval boyutu görünür olduktan sonra hesaplanır
    requestAnimationFrame(function () { loadPage(start); });
  }

  function doClose() {
    ed.root.hidden = true;
    document.body.classList.remove("kv-editing");
    ed.preview = false; ed.root.classList.remove("kv-preview"); var pcb = q(".kv-prev-cb"); if (pcb) pcb.checked = false;
    ed.loadToken++;
    ed.dirty = false;
    KV.Runtime.pause(false);
    try { ed.iframe.contentDocument.open(); ed.iframe.contentDocument.write(""); ed.iframe.contentDocument.close(); } catch (e) {}
  }

  function close(force) {
    if (!ed || ed.root.hidden) return;
    if (!force && ed.dirty) {
      modal({
        title: "Kaydedilmemiş değişiklikler",
        html: "<p>Çıkmadan önce tasarım kaydedilsin mi?</p>",
        buttons: [{ label: "Vazgeç" }, { label: "Kaydetme", danger: true, onClick: doClose }, { label: "Kaydet", primary: true, onClick: function () { save(); doClose(); } }]
      });
      return;
    }
    doClose();
  }

  // ------------------------------------------------------------------
  // Başlatma
  // ------------------------------------------------------------------
  function init() {
    var root = buildUI();
    ed = {
      root: root, iframe: root.querySelector(".kv-frame"), pages: {}, chrome: {}, native: {}, device: "auto", scale: 1,
      sel: null, model: null, history: null, renderer: null, doc: null, loadToken: 0, dirty: false, page: "settings", dragging: false
    };

    // Ağaç / özellik / sürükle-bırak için "host" arayüzü
    var host = ed.host = {
      model: function () { return ed.model; },
      selected: function () { return ed.sel; },
      select: select,
      toggleHidden: toggleHidden,
      applyChanges: applyChanges,
      elementFor: elFor,
      canMove: function (key) {
        var n = ed.model && ed.model.find(key);
        if (!n || !ed.model.parentOf(key)) return false;
        if (n.flags && (n.flags.locked || n.flags.item)) return false;
        return true;
      },
      // DragDropManager arayüzü
      isPreview: function () { return !!ed.preview; },
      frame: function () { return { iframe: ed.iframe, doc: ed.doc, scale: ed.scale || 1 }; },
      canvasScroller: function () { return q(".kv-canvas-scroll"); },
      keyFor: function (el) {
        while (el && el.nodeType === 1) {
          var k = el.getAttribute && el.getAttribute("data-kv");
          if (k && ed.model.find(k)) return k;
          el = el.parentElement;
        }
        return null;
      },
      labelFor: function (key) { var n = ed.model.find(key); return n ? (n.name || n.type) : ""; },
      iconFor: function (key) { var n = ed.model.find(key); return n && R.TYPES[n.type] ? R.TYPES[n.type].icon : "layers"; },
      onTap: function (key) { select(key); },
      onBlocked: function (ctx) { toast(ctx.key ? "Bu bileşen taşınamaz (yapısal / kart şablonu)" : "Taşınacak bileşen yok"); },
      onPaletteTap: function (id) {
        var key = ed.sel, model = ed.model;
        if (!key) { toast("Önce bir kapsayıcı seçin ya da bileşeni tuvale sürükleyin", 2800); return; }
        var node = model.find(key), target = key, index;
        if (!R.isContainerType(node.type)) { var p = model.parentOf(key); if (!p) return; target = p.key; index = model.indexOf(key) + 1; }
        else index = node.children.length;
        var chk = model.canDrop(null, target, true);
        if (!chk.ok) { toast(chk.reason, 3000); return; }
        addNew(id, target, index);
        if (isMobile()) setPanel("left", false);
      },
      onDragStart: function (s) {
        ed.dragging = true;
        ed.root.classList.add("kv-dragging");
        var g = q(".kv-ghost");
        g.innerHTML = R.icon(s.icon || "layers", 18) + "<span>" + esc(s.label) + "</span>";
        g.hidden = false;
        if (isMobile()) { setPanel("left", false); setPanel("right", false); }
        updateOverlay();
      },
      moveGhost: function (s) {
        var cv = q(".kv-canvas").getBoundingClientRect();
        var g = q(".kv-ghost");
        g.style.transform = "translate(" + Math.round(s.x - cv.left + 14) + "px," + Math.round(s.y - cv.top - 44) + "px)";
      },
      showDrop: function (info) {
        var box = q(".kv-drop-box"), line = q(".kv-drop-line"), msg = q(".kv-drop-msg");
        var r = info.el.getBoundingClientRect(), m = toMain(r);
        box.hidden = false;
        box.className = "kv-drop-box " + (info.valid ? "ok" : "bad") + (info.empty ? " empty" : "");
        box.style.cssText = "left:" + m.left + "px;top:" + m.top + "px;width:" + m.width + "px;height:" + m.height + "px";
        box.setAttribute("data-label", info.empty ? "Buraya bırak" : "");
        if (info.valid && info.line) {
          var l = info.line, ml = toMain({ left: l.x, top: l.y, width: l.w, height: l.h });
          line.hidden = false;
          line.className = "kv-drop-line" + (l.vertical ? " v" : "");
          line.style.cssText = "left:" + ml.left + "px;top:" + ml.top + "px;" + (l.vertical ? "height:" + ml.height + "px" : "width:" + ml.width + "px");
        } else line.hidden = true;
        if (!info.valid && info.reason) {
          msg.hidden = false; msg.textContent = info.reason;
          msg.style.left = Math.max(6, m.left) + "px"; msg.style.top = Math.max(6, m.top - 28) + "px";
        } else msg.hidden = true;
      },
      clearIndicators: function (keepGhost) {
        q(".kv-drop-box").hidden = true; q(".kv-drop-line").hidden = true; q(".kv-drop-msg").hidden = true;
        if (!keepGhost) q(".kv-ghost").hidden = true;
      },
      onDragEnd: function () { ed.dragging = false; ed.root.classList.remove("kv-dragging"); scheduleOverlay(); },
      onDrop: function (s) {
        if (s.kind === "new") addNew(s.paletteId, s.target, s.index);
        else moveNode(s.key, s.target, s.index);
      }
    };

    ed.tree = new KV.ComponentTree(q(".kv-tree"), host);
    ed.props = new KV.PropertyEditor(q(".kv-props"), host);
    ed.dnd = new KV.DragDropManager(host);

    // Palet
    var pal = q(".kv-pal");
    pal.innerHTML = R.PALETTE.map(function (c) {
      return '<section class="kv-cat open"><button type="button" class="kv-cat-h">' + esc(c.label) + R.icon("chevdown", 16) + '</button><div class="kv-cat-b">' +
        c.items.map(function (it) {
          return '<div class="kv-pal-item" data-pal="' + it.id + '" data-label="' + esc(it.label) + '" data-icon="' + it.icon + '">' + R.icon(it.icon, 26) + "<span>" + esc(it.label) + "</span></div>";
        }).join("") + "</div></section>";
    }).join("") + '<p class="kv-pal-hint">Tuvale sürükleyin (dokunmatikte uzun basın) ya da kapsayıcı seçip dokunun.</p>';
    ed.dnd.bindPalette(pal);
    pal.addEventListener("click", function (e) {
      var h = e.target.closest(".kv-cat-h"); if (h) h.parentNode.classList.toggle("open");
    });

    // Sekmeler
    root.querySelector(".kv-tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var t = b.getAttribute("data-tab");
      [].forEach.call(root.querySelectorAll(".kv-tabs button"), function (x) { x.classList.toggle("on", x === b); });
      q(".kv-pal").hidden = t !== "pal"; q(".kv-tree").hidden = t !== "tree";
      if (t === "tree") { ed.tree.render(); ed.tree.scrollToSelected(); }
    });

    // Araç çubuğu ve seçim çubuğu
    root.addEventListener("click", function (e) {
      var a = e.target.closest("[data-act]");
      if (a) {
        var act = a.getAttribute("data-act");
        if (act === "close") close();
        else if (act === "undo") ed.history && ed.history.undo();
        else if (act === "redo") ed.history && ed.history.redo();
        else if (act === "save") save();
        else if (act === "menu") menu();
        else if (act === "toggle-left") togglePanel("left");
        else if (act === "toggle-right") togglePanel("right");
        else if (act === "scrim") { setPanel("left", false); setPanel("right", false); }
        return;
      }
      var sb = e.target.closest("[data-sb]");
      if (sb) {
        var s = sb.getAttribute("data-sb");
        if (s === "parent") { var p = ed.model.parentOf(ed.sel); if (p) select(p.key); }
        else if (s === "up") shift(-1);
        else if (s === "down") shift(1);
        else if (s === "dup") duplicateSel();
        else if (s === "del") deleteSel();
        else if (s === "props") setPanel("right", true);
      }
    });
    q(".kv-page-sel").addEventListener("change", function (e) { ed.page = e.target.value; loadPage(ed.page); });
    q(".kv-prev-cb").addEventListener("change", function (e) { setPreview(e.target.checked); });
    q(".kv-dev-sel").addEventListener("change", function (e) { ed.device = e.target.value; applyDevice(); });
    q(".kv-canvas-scroll").addEventListener("scroll", scheduleOverlay);
    q(".kv-canvas-scroll").addEventListener("pointerdown", function (e) {
      if (e.target.classList.contains("kv-canvas-scroll")) select(null);
    });
    window.addEventListener("resize", function () { if (!ed.root.hidden) applyDevice(); });
    if (window.ResizeObserver) new ResizeObserver(function () { if (!ed.root.hidden) applyDevice(); }).observe(q(".kv-canvas-scroll"));

    document.addEventListener("keydown", function (e) {
      if (ed.root.hidden || !q(".kv-modal").hidden) return;
      var tag = (e.target.tagName || "").toLowerCase();
      var typing = tag === "input" || tag === "textarea" || tag === "select";
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? ed.history.redo() : ed.history.undo(); }
      else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); ed.history.redo(); }
      else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
      else if (!typing && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); deleteSel(); }
      else if (!typing && e.key === "Escape") select(null);
    });
  }

  KV.Editor = {
    open: open, close: close,
    isOpen: function () { return !!(ed && !ed.root.hidden); },
    // Android onBackPressed için: true dönerse geri tuşu editör tarafından işlendi
    handleBack: function () {
      if (!this.isOpen()) return false;
      var m = q(".kv-modal");
      if (!m.hidden) { hideModal(); return true; }
      if (q(".kv-left").classList.contains("open") || q(".kv-right").classList.contains("open")) { setPanel("left", false); setPanel("right", false); return true; }
      close(); return true;
    },
    _state: function () { return ed; }
  };
})();
