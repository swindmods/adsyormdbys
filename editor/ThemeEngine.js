/*
 * ThemeEngine — tek dokunuşla uygulanan temalar: 10 renk teması + DesignThemes.js içindeki tasarım temaları.
 * style.css'in renk rolleri (ThemeData.js, build/gen_theme.py ile üretilir) seçilen temanın
 * renkleriyle yeniden yazılır ve <style id="kv-theme"> içinde uygulanır. HTML/ID/olay
 * dinleyicilerine dokunulmaz. Harita renkleri de buradan alınır (KV.Theme.mapPalette). Seçim kalıcıdır.
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var LS_KEY = "kurye_theme_v1";
  var ENV = "__kurye_theme_v1";

  // Roller: A=vurgu, AN=alt menü aktif, BG=sayfa zemini, S=kart yüzeyi, S2=ikincil dolgu,
  //        L=çizgi/kenarlık, I=ana metin, M=ikincil metin. Eksik rol = orijinal renk korunur.
  var THEMES = [
    { id: "default", name: "Varsayılan", dark: false, t: null, pv: { bg: "#f7f8fa", s: "#ffffff", a: "#4b96d8", n: "#b45d5d" } },
    { id: "okyanus", name: "Okyanus", dark: false, t: { A: "#2563eb", AN: "#2563eb", BG: "#eef4ff" } },
    { id: "zumrut", name: "Zümrüt", dark: false, t: { A: "#12a06a", AN: "#12a06a", BG: "#eff8f4" } },
    { id: "gunbatimi", name: "Gün Batımı", dark: false, t: { A: "#f07a1a", AN: "#e5600c", BG: "#fdf5ee" } },
    { id: "gul", name: "Gül", dark: false, t: { A: "#e0457b", AN: "#e0457b", BG: "#fdf1f6" } },
    { id: "lavanta", name: "Lavanta", dark: false, t: { A: "#7358e8", AN: "#7358e8", BG: "#f4f1fc" } },
    { id: "gece", name: "Gece Mavisi", dark: true,
      t: { A: "#4f8cff", AN: "#6ea1ff", BG: "#0b1220", S: "#151f33", S2: "#1d2a42", L: "#263754", I: "#e5ecf8", M: "#93a4c1", G: "#5fd99a", GB: "#13281f" } },
    { id: "amoled", name: "Siyah", dark: true,
      t: { A: "#34d27b", AN: "#34d27b", BG: "#000000", S: "#101010", S2: "#1a1a1a", L: "#262626", I: "#f2f2f2", M: "#9b9b9b", G: "#5fd99a", GB: "#0f1f17" } },
    { id: "morgece", name: "Mor Gece", dark: true,
      t: { A: "#9d7bff", AN: "#b49bff", BG: "#16122b", S: "#211b3d", S2: "#2c2550", L: "#3a3163", I: "#eeeaff", M: "#a8a0d3", G: "#5fd99a", GB: "#18283a" } },
    { id: "orman", name: "Orman", dark: true,
      t: { A: "#4cc38a", AN: "#6fd7a3", BG: "#0e1a15", S: "#16261f", S2: "#1e3329", L: "#2a4437", I: "#e4f3ea", M: "#97b5a5", G: "#7be0b0", GB: "#1c3a2c" } }
  ];
  THEMES = THEMES.concat(KV.Designs || []);
  THEMES.forEach(function (th) {
    if (th.t && !th.pv) th.pv = { bg: th.t.BG, s: th.t.S || "#ffffff", a: th.t.A, n: th.t.AN };
  });

  var current = "default";

  function hex2rgb(h) {
    h = h.replace("#", "");
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  }
  function mix(a, b, w) {
    var x = hex2rgb(a), y = hex2rgb(b);
    function c(i) { var v = Math.round(x[i] * w + y[i] * (1 - w)); return ("0" + v.toString(16)).slice(-2); }
    return "#" + c(0) + c(1) + c(2);
  }
  function find(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return THEMES[0];
  }

  // Sipariş kaybolma animasyonundaki onay rengi: temaya göre otomatik
  function okVars(th) {
    var bg, fg;
    if (th.t && th.dark) {
      var g = th.t.G || "#5fd99a";
      bg = mix(g, th.t.S || "#151f33", 0.22); // koyu temada yüzeye karışan koyu yeşil
      fg = g;                                  // onay işareti temanın yeşili
    } else {
      var base = "#16a34a";
      bg = th.t && th.t.A ? mix(base, th.t.A, 0.88) : base; // vurgu rengine hafif yaklaşır
      fg = "#ffffff";
    }
    return ":root{--kv-ok-bg:" + bg + ";--kv-ok-fg:" + fg + "}";
  }

  function cssFor(id) {
    var th = find(id);
    var okCss = okVars(th);
    if (!th.t || !KV.ThemeData) return okCss;
    var t = {}, k;
    for (k in th.t) t[k] = th.t[k];
    t.A_RGB = hex2rgb(t.A).join(",");
    t.AS = mix(t.A, t.S || "#ffffff", th.dark ? 0.18 : 0.13);
    t.AL = mix(t.A, t.S || "#ffffff", th.dark ? 0.35 : 0.40);
    if (t.S) t.S_RGB = hex2rgb(t.S).join(",");
    var out = [];
    var groups = {};
    KV.ThemeData.forEach(function (r) {
      var parts = [];
      r[2].forEach(function (d) {
        var ok = true;
        var v = d[1].replace(/\{([A-Z0-9_]+)\}/g, function (m, role) {
          if (t[role] == null) { ok = false; return m; }
          return t[role];
        });
        if (ok) parts.push(d[0] + ":" + v + " !important");
      });
      if (!parts.length) return;
      var ctx = r[0] || "";
      (groups[ctx] = groups[ctx] || []).push(r[1] + "{" + parts.join(";") + "}");
    });
    for (k in groups) out.push(k ? k + "{" + groups[k].join("\n") + "}" : groups[k].join("\n"));
    if (th.dark) out.push("html,body{color-scheme:dark}.login-logo-img{background:#fff;border-radius:14px;padding:10px 16px}");
    out.push(okCss);
    if (th.css) {
      out.unshift("@import url(\"editor/font-" + th.font + ".css\");"); // @import en başta olmalı
      out.push(th.css);
    }
    return out.join("\n");
  }

  // ---------------- Harita paleti ----------------
  // Tasarım temalarının haritası elle seçilmiştir (m); renk temalarınınki temanın renklerinden türetilir.
  // Kullanıcı haritayı temanın tersine (açık/koyu) sabitlediyse yalnızca vurgu rengi korunur.
  function deriveMap(t, dark) {
    var A = t.A;
    if (dark) return {
      land: mix(t.S, t.BG, 0.6), building: t.S2, park: mix("#2f8f5b", t.S, 0.28), water: mix("#1c6fb5", t.BG, 0.32),
      minor: mix(t.M, t.S, 0.32), road: mix(t.M, t.S, 0.42), major: mix(t.M, t.S, 0.62), edge: t.BG, text: t.I, halo: t.BG,
      route: A, casing: mix(A, "#000000", 0.4), next: mix(A, t.M, 0.45), nextCasing: mix(A, "#000000", 0.25),
      arrow: "#ffffff", disk: mix(A, "#000000", 0.8), pin: mix(t.M, "#000000", 0.6), pinNext: mix(A, "#000000", 0.8)
    };
    return {
      land: mix(t.BG, "#f2f3f3", 0.55), building: mix(A, "#e6e8ea", 0.08), park: mix(A, "#cbe8c6", 0.07), water: mix(A, "#a4d8ea", 0.12),
      minor: "#ffffff", road: "#ffffff", major: mix(A, "#ffffff", 0.24), edge: mix(A, "#c2c9d1", 0.18), text: mix(A, "#2b343d", 0.25), halo: "#ffffff",
      route: A, casing: mix(A, "#000000", 0.55), next: mix(A, "#ffffff", 0.5), nextCasing: mix(A, "#000000", 0.75),
      arrow: "#ffffff", disk: A, pin: mix(A, "#1d2430", 0.2), pinNext: A
    };
  }
  function mapPalette(mode) {
    var th = find(current), dark = mode === "dark", p, k, ui;
    if (!th.t && !dark) return null;                       // Varsayılan tema: haritanın özgün renkleri
    if (!th.t) return null;
    if (dark === !!th.dark) {
      p = {};
      var src = th.m || deriveMap(th.t, dark);
      for (k in src) p[k] = src[k];
      ui = { bg: th.t.S || "#ffffff", ink: th.t.I || "#1f2430", sub: th.t.M || "#5f6875", line: th.t.L || "rgba(0,0,0,.1)" };
    } else if (dark) {
      p = deriveMap({ A: mix(th.t.A, "#ffffff", 0.62), BG: "#141a26", S: "#1e2635", S2: "#293346", I: "#eef1f8", M: "#9aa4b8" }, true);
    } else {
      p = deriveMap({ A: mix(th.t.A, "#000000", 0.72), BG: "#f1f3f5" }, false);
    }
    p.ui = ui || null;                                     // null: panel haritanın kendi açık/koyu renklerini kullanır
    p.accent = ui ? th.t.A : p.route;
    p.on = ui ? th.t.AT || "#ffffff" : "#ffffff";
    p.pinNextText = th.m && ui && th.dark ? p.on : "#ffffff";
    p.key = th.id + (dark ? "D" : "L");
    return p;
  }

  function styleEl(doc) {
    var el = doc.getElementById("kv-theme");
    if (!el) {
      el = doc.createElement("style");
      el.id = "kv-theme";
      el.setAttribute("data-kv-ignore", "1");
      (doc.head || doc.documentElement).appendChild(el);
    }
    return el;
  }

  function paint(doc, id) {
    try {
      var el = styleEl(doc), css = cssFor(id);
      if (el.textContent !== css) el.textContent = css; // aynı içerik tekrar yazılırsa stil yeniden hesaplanmasın
    } catch (e) {}
  }

  function applyNative(id) {
    var th = find(id);
    var color = th.bar || (th.t ? th.t.S || "#ffffff" : "#ffffff");
    try {
      var meta = document.querySelector('meta[name="theme-color"]');
      if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.appendChild(meta); }
      meta.content = color;
    } catch (e) {}
    try {
      if (window.Android && typeof window.Android.setStatusBarColor === "function") window.Android.setStatusBarColor(color, !th.dark);
    } catch (e) {}
  }

  function readEnv() {
    try {
      if (window.Android && typeof window.Android.loadDesign === "function") {
        var raw = window.Android.loadDesign();
        if (raw && raw.length > 2) { var o = JSON.parse(raw); if (o && o[ENV]) return o[ENV]; }
      }
    } catch (e) {}
    return null;
  }
  function readLocal() {
    try { var r = localStorage.getItem(LS_KEY); if (r) return JSON.parse(r); } catch (e) {}
    return null;
  }
  function persist(id) {
    var rec = { id: id, updated: Date.now() };
    try { localStorage.setItem(LS_KEY, JSON.stringify(rec)); } catch (e) {}
    try {
      if (window.Android && typeof window.Android.saveDesign === "function" && typeof window.Android.loadDesign === "function") {
        var raw = window.Android.loadDesign(), base = {};
        try { base = raw && raw.length > 2 ? JSON.parse(raw) || {} : {}; } catch (e) { base = {}; }
        base[ENV] = rec; // diğer anahtarlar (eski profil, görsel tasarım) aynen korunur
        window.Android.saveDesign(JSON.stringify(base));
      }
    } catch (e) {}
  }

  function apply(id, save) {
    id = find(id).id;                                        // kaldırılmış bir tema kayıtlıysa Varsayılan'a döner
    if (!find(id)) id = "default";
    current = id;
    paint(document, id);
    paintUi(); // okunabilirlik paleti temanın açık/koyu durumuna bağlı
    applyNative(id);
    document.body && document.body.setAttribute("data-kv-theme", id);
    if (save !== false) persist(id);
    try { document.dispatchEvent(new CustomEvent("kv-theme-change", { detail: { id: id } })); } catch (e) {}
    // Açık editör karesi varsa onu da boya
    try {
      var fr = document.querySelector(".kv-frame");
      if (fr && fr.contentDocument) paint(fr.contentDocument, id);
    } catch (e) {}
    refreshPicker();
  }

  // ---------------- Seçici (modal) ----------------
  var picker = null;
  function refreshPicker() {
    if (!picker) return;
    [].forEach.call(picker.querySelectorAll(".kv-th-card"), function (c) {
      c.classList.toggle("sel", c.getAttribute("data-id") === current);
    });
  }
  function openPicker() {
    if (picker) { picker.hidden = false; refreshPicker(); return; }
    picker = document.createElement("div");
    picker.className = "kv-th-ov";
    function colorCard(th) {
      var p = th.pv;
      return '<button type="button" class="kv-th-card" data-id="' + th.id + '">' +
        '<span class="kv-th-pv" style="background:' + p.bg + '">' +
        '<span class="kv-th-top" style="background:' + p.s + '"></span>' +
        '<span class="kv-th-card1" style="background:' + p.s + '"><i style="background:' + p.a + '"></i></span>' +
        '<span class="kv-th-btn" style="background:' + p.a + '"></span>' +
        '<span class="kv-th-nav" style="background:' + p.s + '"><i style="background:' + p.n + '"></i><i></i><i></i></span>' +
        '</span><span class="kv-th-name">' + th.name + (th.dark ? " ☾" : "") + '</span><span class="kv-th-ck">✓</span></button>';
    }
    // Tasarım kartı: üstte arayüz, altta temanın harita görünümü
    function designCard(th) {
      var t = th.t, m = th.m;
      return '<button type="button" class="kv-th-card" data-id="' + th.id + '">' +
        '<span class="kv-th-pv kv-th-design" style="background:' + t.BG + '">' +
        '<span class="kv-th-bar" style="background:' + th.bar + '"></span>' +
        '<span class="kv-th-box" style="background:' + t.S + ";border-radius:" + th.pr + ";border-color:" + t.L + '">' +
        '<i style="background:' + t.I + '"></i><i style="background:' + t.M + '"></i>' +
        '<b style="background:' + t.A + ";border-radius:" + th.pb + '"></b></span>' +
        '<svg viewBox="0 0 160 62" preserveAspectRatio="xMidYMid slice" style="background:' + m.land + '" aria-hidden="true">' +
        '<path d="M-5 50C30 38 40 70 80 66L-5 70Z" fill="' + m.water + '"/><path d="M104 4h38v20h-38z" fill="' + m.park + '"/>' +
        '<g fill="' + m.building + '"><path d="M12 6h22v14H12zM42 6h14v14H42zM104 38h20v16h-20zM132 38h18v16h-18z"/></g>' +
        '<g fill="none" stroke="' + m.edge + '" stroke-width="8"><path d="M-5 29H165M68-5V67M95-5V67"/></g>' +
        '<g fill="none" stroke="' + m.road + '" stroke-width="6"><path d="M-5 29H165M68-5V67M95-5V67"/></g>' +
        '<path d="M24 29H95V8" fill="none" stroke="' + m.casing + '" stroke-width="6.5" stroke-linejoin="round"/>' +
        '<path d="M24 29H95V8" fill="none" stroke="' + m.route + '" stroke-width="4" stroke-linejoin="round"/>' +
        '<circle cx="24" cy="29" r="9" fill="' + m.disk + '"/><path d="M30 29l-10-5 3 5-3 5z" fill="' + m.arrow + '"/>' +
        '<circle cx="95" cy="9" r="6" fill="' + m.pinNext + '" stroke="#fff" stroke-width="1.5"/></svg>' +
        '</span><span class="kv-th-name">' + th.name + (th.dark ? " ☾" : "") + '</span><span class="kv-th-ck">✓</span></button>';
    }
    var designs = THEMES.filter(function (th) { return th.css; }), colors = THEMES.filter(function (th) { return !th.css; });
    picker.innerHTML = '<div class="kv-th-sheet" role="dialog" aria-label="Temalar"><div class="kv-th-h"><b>Temalar</b>' +
      '<button type="button" class="kv-th-x" aria-label="Kapat">✕</button></div>' +
      (designs.length ? '<p class="kv-th-sub"><b>Tasarım temaları</b> Yazı, şekil, düzen ve harita birlikte değişir</p>' +
      '<div class="kv-th-grid">' + designs.map(designCard).join("") + "</div>" : "") +
      '<p class="kv-th-sub"><b>Renk temaları</b> Yalnızca renkler değişir, harita da uyum sağlar</p>' +
      '<div class="kv-th-grid">' + colors.map(colorCard).join("") + "</div>" +
      '<p class="kv-th-note">Bir temaya dokunun, anında uygulanır ve kaydedilir.</p></div>';
    document.body.appendChild(picker);
    picker.addEventListener("click", function (e) {
      if (e.target === picker || e.target.closest(".kv-th-x")) { picker.hidden = true; return; }
      var c = e.target.closest(".kv-th-card");
      if (c) apply(c.getAttribute("data-id"), true);
    });
    refreshPicker();
  }

  // ---------------- Arayüz tercihleri: boyut + yazı okunabilirliği ----------------
  // scale: 80-130 (%). Tüm görünür öğeler CSS "zoom" ile ölçeklenir; sipariş kartları ekran genişliğinde
  // KALIR (kenar boşlukları 1/ölçek ile dengelenir, kart içi yazı/ikonlar büyür-küçülür).
  // read: 0 normal, 1 okunaklı, 2 yüksek. Yazı renkleri (ThemeData'daki {I} ana, {M} ikincil metin
  // kuralları) temaya göre koyulaştırılır (açık tema) veya açılır (koyu tema). Kullanıcının Görsel
  // Editör ile verdiği özel renkler (kv-overrides) bu katmanın üstündedir ve korunur.
  var UI_LS = "kurye_ui_prefs_v1";
  var UI_ENV = "__kurye_ui_v1";
  var UI_DEFAULT = { scale: 100, read: 0 };
  var uiPrefs = { scale: 100, read: 0 };
  var textSel = null;

  function uiClamp(p) {
    var sc = Math.round(Number(p && p.scale));
    if (!isFinite(sc)) sc = 100;
    sc = Math.max(80, Math.min(130, Math.round(sc / 5) * 5));
    var rd = Math.round(Number(p && p.read));
    if (!(rd >= 0 && rd <= 2)) rd = 0;
    return { scale: sc, read: rd };
  }

  function androidGet(key) {
    try {
      if (window.Android && typeof window.Android.loadDesign === "function") {
        var raw = window.Android.loadDesign();
        if (raw && raw.length > 2) { var o = JSON.parse(raw); if (o && o[key]) return o[key]; }
      }
    } catch (e) {}
    return null;
  }
  function androidSet(key, val) {
    try {
      if (window.Android && typeof window.Android.saveDesign === "function" && typeof window.Android.loadDesign === "function") {
        var raw = window.Android.loadDesign(), base = {};
        try { base = raw && raw.length > 2 ? JSON.parse(raw) || {} : {}; } catch (e) { base = {}; }
        base[key] = val; // diğer anahtarlar aynen korunur
        window.Android.saveDesign(JSON.stringify(base));
      }
    } catch (e) {}
  }

  function uiLoad() {
    var rec = null, env = androidGet(UI_ENV);
    try { var r = localStorage.getItem(UI_LS); if (r) rec = JSON.parse(r); } catch (e) {}
    var pick = rec;
    if (env && (!rec || (env.updated || 0) > (rec.updated || 0))) pick = env;
    uiPrefs = uiClamp(pick || UI_DEFAULT);
  }

  // Seviye -> {I, M} metin renkleri (null = temanın kendi renkleri)
  function readPalette(level, dark) {
    if (!level) return null;
    if (dark) return level === 1 ? { I: "#ffffff", M: "#c3cde0" } : { I: "#ffffff", M: "#e6ebf6" };
    return level === 1 ? { I: "#111827", M: "#4b5563" } : { I: "#000000", M: "#2b3340" };
  }

  function collectTextSelectors() {
    if (textSel) return textSel;
    textSel = { I: [], M: [] };
    (KV.ThemeData || []).forEach(function (r) {
      if (r[0]) return; // yalnızca bağlamsız (düz) kurallar
      r[2].forEach(function (d) {
        if (d[0] !== "color") return;
        if (d[1] === "{I}") textSel.I.push(r[1]);
        else if (d[1] === "{M}") textSel.M.push(r[1]);
      });
    });
    return textSel;
  }

  function uiCss() {
    var css = [], p = uiPrefs;
    if (p.scale !== 100) {
      var S = (p.scale / 100).toFixed(3);
      css.push("body{zoom:" + S + " !important}");
      css.push("body.kv-editing{zoom:1 !important}"); // görsel editör açıkken ölçek yok (sürükle-bırak doğruluğu)
      // Sipariş kartı genişliği sabit: zoom yan boşlukları da büyüteceği için 1/ölçek ile dengele
      css.push("body:not(.kv-editing) .screen{padding-left:calc(13px / " + S + ") !important;padding-right:calc(13px / " + S + ") !important}");
      css.push("body:not(.kv-editing) .orders{padding-left:calc(1px / " + S + ") !important;padding-right:calc(1px / " + S + ") !important}");
    }
    var pal = readPalette(p.read, find(current).dark);
    if (pal) {
      var t = collectTextSelectors();
      if (t.I.length) css.push(t.I.join(",") + "{color:" + pal.I + " !important}");
      if (t.M.length) css.push(t.M.join(",") + "{color:" + pal.M + " !important}");
    }
    return css.join("\n");
  }

  function paintUi() {
    try {
      var el = document.getElementById("kv-ui");
      var css = uiCss();
      if (!el) {
        if (!css) return;
        el = document.createElement("style");
        el.id = "kv-ui";
        el.setAttribute("data-kv-ignore", "1");
        (document.head || document.documentElement).appendChild(el);
      }
      if (el.textContent !== css) el.textContent = css;
    } catch (e) {}
  }

  function uiSave(p) {
    uiPrefs = uiClamp(p);
    var rec = { scale: uiPrefs.scale, read: uiPrefs.read, updated: Date.now() };
    try { localStorage.setItem(UI_LS, JSON.stringify(rec)); } catch (e) {}
    androidSet(UI_ENV, rec);
    paintUi();
    try { document.dispatchEvent(new CustomEvent("kv-ui-change", { detail: uiClamp(uiPrefs) })); } catch (e) {}
  }

  // ---------------- Açılış ----------------
  function pickSaved() {
    var rec = readLocal();
    var env = readEnv();
    var pick = rec;
    if (env && (!rec || (env.updated || 0) > (rec.updated || 0))) pick = env;
    return pick;
  }

  function boot() {
    var pick = pickSaved();
    if (pick && pick.id) apply(pick.id, false);
  }

  KV.UiPrefs = {
    get: function () { return { scale: uiPrefs.scale, read: uiPrefs.read }; },
    save: uiSave,
    palette: function (level) { return readPalette(level, find(current).dark); },
    defaults: function () { return { scale: UI_DEFAULT.scale, read: UI_DEFAULT.read }; }
  };

  KV.Theme = {
    list: function () { return THEMES.map(function (t) { return { id: t.id, name: t.name, dark: t.dark, design: !!t.css }; }); },
    mapPalette: mapPalette,
    apply: function (id) { apply(id, true); },
    current: function () { return current; },
    css: function () { return cssFor(current); },
    openPicker: openPicker,
    paint: paint
  };

  // Mümkün olan en erken anda: bu dosya <head> içinde bloklayıcı yüklenir, <body> daha yokken
  // kayıtlı tema (localStorage + Android kaydı) hemen boyanır -> varsayılan temanın "parlaması" olmaz.
  try {
    if (document.head) {
      uiLoad();
      paintUi();
      var early = pickSaved();
      if (early && early.id && early.id !== "default") apply(early.id, false);
    }
  } catch (e) {}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
