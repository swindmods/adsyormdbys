/* Hata kayıtları, izin kontrolü, sorun bildirme ve kademeli güncelleme ekranları.
   Kayıtlar önce telefonda bekler, Firebase'e bağlanınca errors/{kurye}/{imza} altına yazılır.
   Şifre, müşteri adı, adres ve telefon kayda girmez: basılan düğmenin yazısı değil adı tutulur, numaralar silinir. */
(function () {
  "use strict";
  if (window.KVDiag) return;
  var QKEY = "kv_diag_queue_v1", SEEN = "kv_diag_seen_v1", QUIET = 600000;
  var steps = [], sent = {}, sheet = null, admin = false, logged = false, infoWait = {}, seq = 0, burst = 0, burstAt = 0;

  function has(n) { return !!window.Android && typeof Android[n] === "function"; }
  function read(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function toast(t) { if (has("showMessage")) Android.showMessage(t); }
  // Adres soruları, anahtarlar, uzun numaralar ve e-postalar kayda girmesin
  function clean(s) {
    return String(s == null ? "" : s).replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1").replace(/Bearer\s+\S+/gi, "Bearer ***")
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-posta]").replace(/\+?\d[\d\s()-]{8,}\d/g, "[numara]").replace(/https:\/\/appassets\.androidplatform\.net\/SwindMods\//g, "");
  }
  function hash(s) { var a = 5381, b = 52711, i; for (i = 0; i < s.length; i++) { a = (a * 33 ^ s.charCodeAt(i)) >>> 0; b = (b * 31 ^ s.charCodeAt(i)) >>> 0; } return a.toString(36) + b.toString(36); }

  // ------------------------------------------------------------------ nerede ve öncesinde ne yaptı
  var PAGES = ["Bekleyen siparişler", "Süreçteki siparişler", "Harita", "Tamamlanan siparişler"], pageNo = 0;
  function page() {
    var c = document.body ? document.body.classList : null;
    if (!logged) return "Giriş ekranı";
    if (c && c.contains("settings-open")) return "Ayarlar";
    if (c && c.contains("sales-open")) return "Satışlar";
    return PAGES[pageNo] || "";
  }
  function step(t) { var d = new Date(); steps.push(("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2) + ":" + ("0" + d.getSeconds()).slice(-2) + " " + t); if (steps.length > 12) steps.shift(); }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("button,a,[role=button],.order-card"); if (!b) return;
    var n = b.id || b.getAttribute("data-action") || b.getAttribute("data-bottom") || String(b.className && b.className.baseVal == null ? b.className : "").split(" ")[0] || b.tagName;
    step("bastı: " + n);
  }, true);
  document.addEventListener("kv-page-change", function (e) { pageNo = e.detail && e.detail.index || 0; step("sayfa: " + PAGES[pageNo]); });
  window.addEventListener("offline", function () { step("internet gitti"); });
  window.addEventListener("online", function () { step("internet geldi"); setTimeout(flush, 1500); });
  document.addEventListener("visibilitychange", function () { step(document.hidden ? "arka plana aldı" : "uygulamaya döndü"); });

  // ------------------------------------------------------------------ hatayı yakala
  function where(stack, file, line) {
    var m, re = /((?:editor\/)?[\w.-]+\.js)(?:\?[^:\s)]*)?:(\d+)/g, java = /swind99\.[\w$.]*\(([\w]+\.java:\d+)\)/.exec(stack || "");
    if (java) return java[1];
    while ((m = re.exec(stack || ""))) if (!/lucide|Diagnostics/.test(m[1])) return m[1] + ":" + m[2];
    m = /((?:editor\/)?[\w.-]+\.(?:js|html|css))(?:\?.*)?$/.exec(file || "");
    return m ? m[1] + (line ? ":" + line : "") : "";
  }
  function report(kind, msg, o) {
    o = o || {}; msg = clean(msg).slice(0, 300); if (!msg) return;
    var now = Date.now();
    if (kind === "internet") {                               // tek kopma hata değil: 1 dakikada 3 kez olursa yaz
      if (now - burstAt > 60000) { burst = 0; burstAt = now; }
      if (++burst < 3) return;
    }
    var stack = clean(o.stack).slice(0, 1500), file = where(stack, o.file, o.line);
    var sig = kind === "not" ? "n" + hash(msg + now) : "e" + hash(kind + "|" + msg.replace(/\d+/g, "#") + "|" + file.replace(/:\d+$/, ""));
    var q = read(QKEY, []), old = q.filter(function (x) { return x.sig === sig; })[0];
    if (old) { old.n++; old.at = now; write(QKEY, q); return; }
    if (sent[sig] && now - sent[sig].at < QUIET) { sent[sig].n++; return; }          // aynı hata 10 dakikada bir gönderilir, arada sayılır
    var e = { sig: sig, kind: kind, msg: msg, file: file, page: o.page || page(), steps: clean(steps.join("\n")).slice(-900), stack: stack, n: 1 + (sent[sig] ? sent[sig].n : 0), at: o.at || now, info: "" };
    delete sent[sig];
    q.push(e); write(QKEY, q.slice(-15));
    if (!has("diagInfo")) return;
    var id = "d" + (++seq);
    infoWait[id] = function (j) {
      try { var i = JSON.parse(j), h = window.KVMap && KVMap.here && KVMap.here(); i.view = innerWidth + "x" + innerHeight; i.wv = (/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || "";
        if (h) i.pos = h.ll[1].toFixed(4) + "," + h.ll[0].toFixed(4); j = JSON.stringify(i); } catch (x) {}
      var q2 = read(QKEY, []); q2.forEach(function (x) { if (x.sig === sig && !x.info) x.info = j; }); write(QKEY, q2); flush();
    };
    setTimeout(function () { if (infoWait[id]) { delete infoWait[id]; flush(); } }, 25000);
    Android.diagInfo(id);
  }
  window.kvDiagInfo = function (id, json) { var w = infoWait[id]; if (!w) return; delete infoWait[id]; w(json); };

  var busy = "", busyAt = 0;
  function flush() {
    if (!logged || !has("errorSave") || busy && Date.now() - busyAt < 20000 || navigator.onLine === false) return;
    var e = read(QKEY, []).filter(function (x) { return x.info || Date.now() - x.at > 25000; })[0]; if (!e) return;
    busy = e.sig; busyAt = Date.now();
    if (!Android.errorSave(JSON.stringify(e))) busy = "";
  }
  window.kvErrorSaved = function (sig, ok) {
    busy = "";
    if (!ok) return;                                         // kurallar yayında değilse ya da engelliyse telefonda bekler
    write(QKEY, read(QKEY, []).filter(function (x) { return x.sig !== sig; }));
    sent[sig] = { at: Date.now(), n: 0 };
    setTimeout(flush, 300);
  };
  setInterval(flush, 60000);

  window.addEventListener("error", function (e) {
    if (e.target && e.target !== window && e.target.tagName) {
      var u = e.target.src || e.target.href || "";
      if (/SCRIPT|LINK/.test(e.target.tagName) && u && !/yandex/.test(u)) report("dosya", "Dosya yüklenemedi: " + u.split("?")[0], { file: u.split("?")[0] });
      return;
    }
    var m = e.message || "";
    if (/ResizeObserver loop/.test(m) || /^Script error\.?$/.test(m) && !e.filename) return;
    report("kod", m, { stack: e.error && e.error.stack, file: e.filename, line: e.lineno });
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason; if (r && (r.name === "AbortError" || /Failed to fetch|Load failed|NetworkError/.test(r.message || ""))) return;
    report("kod", r && r.message || r || "Bilinmeyen söz hatası", { stack: r && r.stack });
  });
  try {
    var crash = has("takeCrash") ? Android.takeCrash() : "";
    if (crash) { crash = JSON.parse(crash); report("cokme", crash.msg, { stack: crash.stack, at: crash.at, page: "Uygulama kapandı" }); }
  } catch (e) {}

  // ------------------------------------------------------------------ pencere
  function close() { if (!sheet) return false; sheet.el.remove(); sheet = null; return true; }
  function open(title, note, body, kind) {
    close();
    var el = document.createElement("div"); el.className = "courier-backdrop"; el.id = "diagSheet";
    el.innerHTML = '<section class="courier-sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="courier-head"><div><h2>' + esc(title) + "</h2><p>" + esc(note) + '</p></div><button type="button" class="courier-close" aria-label="Kapat">✕</button></div><div class="dg-body">' + body + "</div></section>";
    sheet = { el: el, kind: kind, body: el.querySelector(".dg-body") };
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".courier-close")) return close();
      var b = e.target.closest("[data-dg]"); if (b && !b.disabled) act(b.getAttribute("data-dg"), b);
    });
    document.body.appendChild(el);
  }

  // ------------------------------------------------------------------ izinler
  function perms() { if (!has("permInfo")) return null; try { return JSON.parse(Android.permInfo()); } catch (e) { return null; } }
  function permRows(p) {
    var r = [];
    r.push(["loc", "Konum izni", p.loc === "kesin" ? "" : p.loc === "yaklasik" ? "Yalnız yaklaşık konum verilmiş, haritada yerin kayar" : "Harita ve kurye takibi çalışmaz", true]);
    if (p.gps != null) r.push(["gps", "Telefonun konumu (GPS)", p.gps ? "" : "Telefonda konum kapalı", true]);
    if (p.call != null) r.push(["call", "Arama izni", p.call ? "" : "Müşteri doğrudan aranmaz, numara çevirici açılır"]);
    if (p.battery != null) r.push(["battery", "Pil kısıtlaması", p.battery ? "" : "Ekran kapanınca konum gönderimi durabilir. Listede uygulamayı bul, Kısıtlama yok seç"]);
    if (p.notif != null) r.push(["notif", "Bildirimler", p.notif ? "" : "Konum paylaşımı bildirimi görünmez"]);
    if (p.install != null) r.push(["install", "Güncelleme kurma izni", p.install ? "" : "Yeni sürüm kurulamaz"]);
    return r;
  }
  function drawPerms() {
    var p = perms(); if (!sheet || !p) return;
    var rows = permRows(p), bad = rows.filter(function (r) { return r[2]; }).length;
    sheet.body.innerHTML = '<p class="dg-sum ' + (bad ? "bad" : "ok") + '">' + (bad ? bad + " eksik var" : "Hepsi tamam") + "</p>" + rows.map(function (r) {
      return '<div class="courier-admin"><span class="dg-dot ' + (r[2] ? "bad" : "ok") + '">' + (r[2] ? "!" : "✓") + '</span><span class="courier-copy"><b>' + r[1] + "</b><small>" + (r[2] || "Açık") + "</small></span>" + (r[2] && has("permFix") ? '<button type="button" data-dg="fix:' + r[0] + '">Aç</button>' : "") + "</div>";
    }).join("");
  }
  function openPerms() {
    if (!perms()) return toast("Bunun için yeni APK gerekiyor.");
    open("İzin kontrolü", "Eksik olan varsa dokunup açabilirsin.", "", "perm"); drawPerms();
  }
  window.kvPermChanged = function () { if (sheet && sheet.kind === "perm") drawPerms(); };

  // ------------------------------------------------------------------ sorun bildir
  function openNote() {
    open("Sorun bildir", "Kısaca yaz. Telefon, internet ve izin bilgileri kendiliğinden eklenir.",
      '<textarea class="kv-loc-q dg-note" id="dgNote" maxlength="280" placeholder="Örnek: Rota yanlış sokağa götürdü" aria-label="Sorun"></textarea><button type="button" class="kv-loc-go" data-dg="send">Gönder</button>', "note");
    sheet.page = page();
  }

  // ------------------------------------------------------------------ yönetici: hata kayıtları
  var KIND = {
    kod: ["Uygulama hatası", ""], cokme: ["Uygulama kapandı", ""], dosya: ["Dosya eksik", "version.json listesi ve GitHub'daki dosya"],
    siparis: ["Sipariş işlemi", "java/OrderManager.java"], internet: ["İnternet", ""], giris: ["Giriş", "java/LoginManager.java, java/AccountManager.java"],
    harita: ["Harita açılmadı", "map.js (loadLib) ve Yandex harita anahtarı"], rota: ["Rota çizilemedi", "map.js (requestRoute)"],
    adres: ["Adres arama", "editor/AddressFinder.js ve Yandex anahtarları"], konum: ["Konum", "java/LocationController.java"],
    guncelleme: ["Güncelleme", "java/UpdateManager.java ve version.json"], not: ["Kurye bildirdi", ""]
  };
  var rows = null, listing = false;
  function parse(e) { var i = {}; try { i = JSON.parse(e.info || "{}"); } catch (x) {} e.i = i; e.when = Number(e.at) || Number(e.t) || 0; return e; }
  function groups() {
    var g = {}, l = [];
    (rows || []).forEach(function (e) { if (!g[e.sig]) l.push(g[e.sig] = { sig: e.sig, kind: e.kind, msg: e.msg, list: [], n: 0, last: 0 }); var x = g[e.sig]; x.list.push(e); x.n += Number(e.n) || 1; x.last = Math.max(x.last, e.when); });
    l.forEach(function (x) { x.list.sort(function (a, b) { return b.when - a.when; }); x.wide = x.list.length > 1; });
    return l.sort(function (a, b) { return b.wide - a.wide || (b.kind === "not") - (a.kind === "not") || (b.wide ? b.list.length - a.list.length : 0) || b.last - a.last; });
  }
  function files(e) { var k = KIND[e.kind] || ["", ""]; return [e.file, k[1]].filter(Boolean).join(", "); }
  // Yöneticiye en olası sebep: önce telefonun durumu, sonra dosya
  function why(e) {
    var i = e.i, p = i.perm || {};
    if (e.kind === "not") return "";
    if (e.kind === "konum") return p.gps === false ? "Telefonun konumu kapalı. Kuryeye açtır." : p.loc && p.loc !== "kesin" ? "Kurye konum iznini tam vermemiş." : "";
    if (/bellek/.test(e.msg)) return "Telefonun belleği yetmemiş. Kod hatası olmayabilir.";
    if (i.api < 0 && i.wan < 0) return "O anda telefonda internet yoktu. Dosyada sorun olmayabilir.";
    if (i.api < 0 && i.wan >= 0) return "İnternet vardı ama Adisyo cevap vermiyordu.";
    if (e.kind === "rota") return "Ücretsiz rota sunucuları cevap vermemiş olabilir. Birkaç kuryede varsa sunucu sorunudur.";
    if (i.api > 1500 || i.wan > 1500) return "İnternet çok yavaştı.";
    return files(e) ? "Önce yazan dosyaya bak." : "";
  }
  function ms(v) { return v == null ? "bilinmiyor" : v < 0 ? "cevap yok" : v + " ms" + (v > 1500 ? " (çok yavaş)" : v > 500 ? " (yavaş)" : ""); }
  function time(t) { return t ? new Date(t).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; }
  function facts(e) {
    var i = e.i, p = i.perm || {}, yes = function (v) { return v == null ? "bilinmiyor" : v ? "var" : "YOK"; };
    return [["Kurye", e.by], ["Zaman", time(e.when) + (e.n > 1 ? ", " + e.n + " kez" : "")], ["Ekran", e.page], ["Bakılacak dosya", files(e)],
      ["Adisyo gecikmesi", ms(i.api)], ["İnternet gecikmesi", ms(i.wan) + (i.net ? ", " + i.net : "")],
      ["Telefon", [i.model, i.os, i.wv && "WebView " + i.wv].filter(Boolean).join(", ")], ["Sürüm", ["Arayüz " + (i.web || "?"), i.apk && "APK " + i.apk].filter(Boolean).join(", ")],
      ["Konum izni", p.loc === "kesin" ? "var, tam" : p.loc === "yaklasik" ? "yalnız yaklaşık" : p.loc ? "YOK" : "bilinmiyor"], ["GPS", p.gps == null ? "bilinmiyor" : p.gps ? "açık" : "KAPALI"], ["Arama izni", yes(p.call)], ["Bildirim izni", yes(p.notif)],
      ["Pil", i.bat == null ? "" : "%" + i.bat + (i.save ? ", tasarruf açık" : "") + (p.battery === false ? ", uygulama kısıtlı" : "")], ["Boş bellek / alan", i.ram == null ? "" : i.ram + " MB / " + i.disk + " MB"]].filter(function (x) { return x[1]; });
  }
  function text(g) {
    return "HATA: " + (KIND[g.kind] || [g.kind])[0] + "\n" + g.msg + "\n" + g.list.length + " kurye, " + g.n + " kez\n" + g.list.slice(0, 5).map(function (e) {
      return "\n" + facts(e).map(function (f) { return f[0] + ": " + f[1]; }).join("\n") + (e.steps ? "\nÖncesinde:\n" + e.steps : "") + (e.stack ? "\nAyrıntı:\n" + e.stack : "");
    }).join("\n");
  }
  function drawErrors() {
    if (!sheet || sheet.kind !== "err") return;
    if (!rows) { sheet.body.innerHTML = '<p class="courier-empty">' + (rows === null ? "Okunamadı. Yeni Firebase kurallarının yayında olduğunu kontrol et." : "Yükleniyor...") + "</p>"; return; }
    var l = groups(), openSig = sheet.open;
    sheet.body.innerHTML = (l.length ? "" : '<p class="courier-empty">Hata kaydı yok. Bir kurye sorun yaşarsa burada görürsün.</p>') + l.slice(0, 80).map(function (g) {
      var e = g.list[0], w = why(e);
      return '<details class="dg-err' + (g.wide ? " wide" : "") + '" data-sig="' + esc(g.sig) + '"' + (g.sig === openSig ? " open" : "") + '><summary><span class="courier-copy"><b>' + esc((KIND[g.kind] || [g.kind])[0]) + '</b><span class="dg-msg">' + esc(g.msg) + "</span><small>" +
        esc(g.list.slice(0, 3).map(function (x) { return x.by; }).join(", ") + (g.list.length > 3 ? " ve " + (g.list.length - 3) + " kişi" : "") + ", " + time(g.last)) + "</small></span>" + (g.wide ? '<span class="dg-many">' + g.list.length + " kurye</span>" : g.n > 1 ? '<span class="dg-n">' + g.n + " kez</span>" : "") + "</summary>" +
        (w ? '<p class="dg-why">' + esc(w) + "</p>" : "") + g.list.slice(0, 10).map(function (x) {
          return "<dl>" + facts(x).map(function (f) { return "<dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd>"; }).join("") + (/^-?\d+\.\d+,-?\d+\.\d+$/.test(x.i.pos || "") ? '<dt>Yeri</dt><dd><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + x.i.pos + '">haritada gör</a></dd>' : "") + "</dl>" +
            (x.steps ? '<small>Öncesinde</small><pre>' + esc(x.steps) + "</pre>" : "") + (x.stack ? "<small>Ayrıntı</small><pre>" + esc(x.stack) + "</pre>" : "");
        }).join("") + '<div class="kv-loc-more"><button type="button" data-dg="copy:' + esc(g.sig) + '">Kopyala</button><button type="button" data-dg="done:' + esc(g.sig) + '">Çözüldü, sil</button></div></details>';
    }).join("");
  }
  window.kvErrorList = function (json) {
    listing = false; rows = json == null ? null : JSON.parse(json).map(parse);
    if (rows) {
      var old = rows.filter(function (e) { return Date.now() - (Number(e.t) || Date.now()) > 14 * 864e5; });       // 14 günden eskiler kendiliğinden silinir
      if (old.length) drop(old);
      alertAdmin();
    }
    if (sheet && sheet.kind === "err" && rows) { var s = {}; groups().forEach(function (g) { s[g.sig] = 1; }); write(SEEN, s); }
    badge(); drawErrors();
  };
  function drop(l) { if (has("errorRemove")) Android.errorRemove(JSON.stringify(l.map(function (e) { return [e.uid, e.sig]; }))); rows = rows.filter(function (e) { return l.indexOf(e) < 0; }); }
  function mark(g) { return g.sig + ":" + g.list.length; }
  function badge() {
    var b = document.getElementById("adminErrorsBadge"); if (!b) return;
    var seen = read(SEEN, {}), n = groups().filter(function (g) { return !seen[g.sig]; }).length;
    b.hidden = !n; b.textContent = n + " yeni";
  }
  // Aynı hata en az 2 kuryede çıkınca ya da biri sorun bildirince yöneticiye bir kez haber ver
  function alertAdmin() {
    var told = read(SEEN + "_told", []), g = groups().filter(function (x) { return (x.wide || x.kind === "not") && told.indexOf(mark(x)) < 0; });
    if (!g.length) return;
    write(SEEN + "_told", told.concat(g.map(mark)).slice(-200));
    if (sheet && sheet.kind === "err") return;
    toast(g[0].kind === "not" ? g[0].list[0].by + " sorun bildirdi: " + g[0].msg.slice(0, 80) : g[0].list.length + " kuryede aynı hata: " + g[0].msg.slice(0, 80));
  }
  function fetchErrors() { if (!admin || listing && Date.now() - listing < 30000 || !has("errorList")) return; listing = Date.now(); Android.errorList(); }
  setInterval(function () { if (!document.hidden) fetchErrors(); }, 300000);
  function openErrors() {
    if (!has("errorList")) return toast("Bunun için yeni APK gerekiyor.");
    if (!rows) rows = undefined;
    open("Hata kayıtları", "Birden çok kuryede çıkanlar üstte. Çözdüğünü sil; tekrar olursa yeniden gelir.", "", "err");
    drawErrors(); listing = false; fetchErrors();
    var s = {}; groups().forEach(function (g) { s[g.sig] = 1; }); sheet.seen = true; if (rows) write(SEEN, s); badge();
    sheet.body.addEventListener("toggle", function (e) { if (e.target.open && sheet) sheet.open = e.target.getAttribute("data-sig"); }, true);
  }
  function copy(t) {
    function old() { var a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (e) {} a.remove(); toast(ok ? "Kopyalandı" : "Kopyalanamadı"); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast("Kopyalandı"); }, old); else old();
  }

  // ------------------------------------------------------------------ yönetici: güncelleme yayını
  var rel = null;
  window.kvReleaseInfo = function (json) { rel = json == null ? null : JSON.parse(json); if (sheet && sheet.kind === "rel") drawRelease(); };
  function waiting() { return rel && rel.open && (rel.web > rel.open.web || rel.apk > rel.open.apk); }
  function drawRelease() {
    if (rel === null) { sheet.body.innerHTML = '<p class="courier-empty">Sürüm bilgisi alınamadı. İnternetini kontrol edip yeniden aç.</p>'; return; }
    if (!rel) { sheet.body.innerHTML = '<p class="courier-empty">Yükleniyor...</p>'; return; }
    var w = waiting(), on = !!rel.open;
    function line(a, b, c) { return '<div class="courier-admin"><span class="courier-copy"><b>' + a + "</b><small>" + b + "</small></span>" + (c || "") + "</div>"; }
    sheet.body.innerHTML = line("Yeni sürümler onayımı beklesin", on ? "Açık. GitHub'a yüklediğin önce yalnız test telefonuna gelir" : "Kapalı. GitHub'a yüklediğin hemen herkese gider", '<button type="button" data-dg="' + (on ? "relOff" : "relOn") + '">' + (on ? "Kapat" : "Aç") + "</button>") +
      line("Bu telefon test telefonu", rel.tester ? "Evet. Yeni sürüm onaydan önce buraya gelir" : "Hayır", '<button type="button" data-dg="' + (rel.tester ? "testOff" : "testOn") + '">' + (rel.tester ? "Çıkar" : "Yap") + "</button>") +
      line("GitHub'daki sürüm", "Arayüz " + esc(rel.webName) + " (" + rel.web + "), APK " + esc(rel.apkName) + " (" + rel.apk + ")") +
      (on ? line("Herkese açık sürüm", "Arayüz " + rel.open.web + ", APK " + rel.open.apk) : "") + line("Bu telefonda", "Arayüz " + rel.myWeb + ", APK " + rel.myApk) +
      (w ? '<p class="dg-why">Yeni sürüm yalnız test telefonlarında. ' + (rel.myWeb < rel.web || rel.myApk < rel.apk ? "Bu telefon henüz yeni sürümde değil: önce burada kur ve dene." : "Burada sorun yoksa herkese açabilirsin.") + '</p><button type="button" class="kv-loc-go" data-dg="relOpen">Herkese aç</button>' : "");
  }
  function openRelease() {
    if (!has("releaseInfo")) return toast(window.PWA_MODE ? "Bu ekran yalnız APK'da var." : "Bunun için yeni APK gerekiyor.");
    rel = undefined; open("Güncelleme yayını", "Yeni sürümü önce kendinde dene, sonra herkese aç.", "", "rel"); drawRelease(); Android.releaseInfo();
  }

  function act(a, b) {
    var p = a.split(":"), g;
    if (p[0] === "fix") return Android.permFix(p[1]);
    if (p[0] === "send") {
      var t = document.getElementById("dgNote").value.trim(); if (t.length < 3) return toast("Önce sorunu kısaca yaz.");
      var pg = sheet.page; close(); report("not", t, { page: pg });
      return toast(navigator.onLine === false ? "Kaydedildi, internet gelince gönderilecek." : "Teşekkürler, yöneticiye gönderiliyor.");
    }
    if (p[0] === "copy" || p[0] === "done") {
      g = groups().filter(function (x) { return x.sig === p[1]; })[0]; if (!g) return;
      if (p[0] === "copy") return copy(text(g));
      drop(g.list); badge(); return drawErrors();
    }
    b.disabled = true;
    if (p[0] === "relOn") { Android.releaseTester(true); return Android.releaseSet("open", rel.web, rel.apk); }
    if (p[0] === "relOff") return Android.releaseSet("off", 0, 0);
    if (p[0] === "relOpen") return Android.releaseSet("open", rel.web, rel.apk);
    if (p[0] === "testOn" || p[0] === "testOff") return Android.releaseTester(p[0] === "testOn");
  }

  // ------------------------------------------------------------------ giriş sonrası
  function login() {
    logged = true; step("giriş yapıldı"); setTimeout(flush, 5000);
    if (window.PWA_MODE) return;
    setTimeout(function () {
      var p = perms(); if (!p || !logged) return;
      if (p.loc !== "yok" && p.gps !== false) return;
      report("konum", p.loc === "yok" ? "Konum izni verilmemiş" : "Telefonun konumu kapalı");
      var day = new Date().toDateString(), k = "kv_diag_perm_day";
      if (read(k, "") === day || sheet || document.hidden || document.querySelector(".courier-backdrop")) return;
      write(k, day); openPerms();
    }, 45000);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-diag]"); if (!b) return;
    ({ perm: openPerms, note: openNote, err: openErrors, rel: openRelease })[b.getAttribute("data-diag")]();
  });

  window.KVDiag = {
    report: report, step: step, close: close, login: login, logout: function () { logged = false; admin = false; rows = null; },
    admin: function (v) { admin = !!v; if (admin) setTimeout(fetchErrors, 4000); flush(); },
    perms: openPerms, errors: openErrors, _clean: clean, _where: where, _groups: groups, _why: why
  };
})();
