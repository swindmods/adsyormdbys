/*!
 * Kurye Görsel Editör — DomMapper.js
 * Gerçek uygulama DOM'u ile editör bileşen ağacı arasındaki güvenilir eşleştirme.
 *
 * Her tasarım öğesine kalıcı bir anahtar (data-kv) yazılır. Anahtar, öğenin
 * ORİJİNAL (uygulamanın ürettiği) konumundan türetilir; öğe sonradan başka yere
 * taşınsa bile anahtarı değişmez. Orijinal ebeveyn/sıra data-kv-pk / data-kv-pi
 * niteliklerinde saklanır; böylece "varsayılana dön" her zaman mümkündür.
 *
 * Sipariş kartı gibi dinamik listelerde tüm kartlar aynı anahtarı paylaşır
 * ("şablon" mantığı): bir kartta yapılan değişiklik tüm kartlara uygulanır.
 *
 * Bu dosya Sketchware Pro kaynak kodundan kopyalanmamıştır (bkz. LICENSE-ATIF.md).
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEMPLATE: 1, LINK: 1, META: 1, NOSCRIPT: 1, BR: 1, WBR: 1 };
  var OPAQUE_TAGS = { SVG: 1, SELECT: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1, IFRAME: 1, OBJECT: 1, PICTURE: 0, TEXTAREA: 1 };
  // Bu kapsayıcıların çocukları uygulama tarafından yeniden çizilir (şablon mantığı)
  var DYNAMIC_SELECTORS = "#bekleyenOrders, #surecteOrders, #tamamlananOrders, #salesPayments, #adminUsersList";
  // Taşınamayan / içine bırakılamayan yapısal öğeler
  var LOCKED_SELECTORS = ".pager, .pager-track, .page";

  var PART_LABELS = {
    "order-card": "Sipariş Kartı", "card-head": "Kart Üst Bölümü", "card-footer": "Kart Alt Bölümü",
    "platform": "Platform Logosu", "elapsed": "Geçen Süre", "customer": "Müşteri Bloğu",
    "customer-name": "Müşteri Adı", "order-number": "Sipariş Numarası", "amount": "Tutar", "address": "Adres",
    "phone-row": "Telefon Satırı", "confirmation": "Onay Kodu", "note": "Not", "payment": "Ödeme Bilgisi",
    "distance": "Mesafe", "actions": "Aksiyon Butonları", "btn-phone": "Telefon Butonu",
    "btn-nav": "Navigasyon Butonu", "btn-take": "Teslim Al Butonu", "btn-assign": "Kurye Ata Butonu"
  };

  function sanitize(s) { return String(s).replace(/[^A-Za-z0-9_\-#@~.:>]/g, "_"); }

  function isIgnored(el) {
    return !el || el.nodeType !== 1 || SKIP_TAGS[el.tagName] ||
      el.hasAttribute("data-kv-ignore") || el.id === "kvEditor" || el.id === "dsHighlight";
  }

  function tagUp(el) { return el.tagName.toUpperCase(); }

  // Ağaca girebilecek çocuk öğeler
  function eligibleChildren(parent) {
    var out = [];
    if (!parent || parent.nodeType !== 1) return out;
    if (parent.hasAttribute("data-kv-leaf")) return out;
    var tag = tagUp(parent);
    if (OPAQUE_TAGS[tag]) return out;
    for (var c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (!isIgnored(c)) out.push(c);
    }
    return out;
  }

  function baseSegment(el) {
    if (el.id) return "#" + sanitize(el.id);
    var dsId = el.getAttribute("data-ds-id");
    if (dsId) return "@" + sanitize(dsId);
    var part = el.getAttribute("data-ds-part");
    if (part) return "~" + sanitize(part);
    var cls = "";
    if (el.classList && el.classList.length) {
      // durum sınıflarını (active, hidden, is-*) yok say
      for (var i = 0; i < el.classList.length; i++) {
        var c = el.classList[i];
        if (!/^(active|is-|has-|hidden|open|selected|disabled|ds-|kv-)/.test(c)) { cls = c; break; }
      }
    }
    return el.tagName.toLowerCase() + (cls ? "." + sanitize(cls) : "");
  }

  function stampElement(el, siblings) {
    if (el.hasAttribute("data-kv")) return el.getAttribute("data-kv");
    var parent = el.parentElement;
    var parentKey = parent ? (parent.getAttribute("data-kv") || "") : "";
    var isItem = !!(parent && parent.hasAttribute("data-kv-dynamic"));
    var idx = siblings.indexOf(el);
    var base = baseSegment(el);
    var key;
    if (base.charAt(0) === "#" || base.charAt(0) === "@") {
      key = base;
    } else if (isItem) {
      // Bekleyen + süreçteki sipariş kartları AYNI şablonu paylaşır: anahtar listeden bağımsız ("#orders>")
      var shared = parent.matches && parent.matches("#bekleyenOrders, #surecteOrders");
      key = (shared ? "#orders" : (parentKey || "")) + (shared || parentKey ? ">" : "") + base;
    } else {
      var nth = 1;
      for (var i = 0; i < idx; i++) if (baseSegment(siblings[i]) === base) nth++;
      key = (parentKey ? parentKey + ">" : "") + base + ":" + nth;
    }
    // Aynı belgede yinelenen anahtar (ör. tekrar eden id) olmasın.
    // DİNAMİK LİSTE KARTLARININ İÇİ HARİÇ: kartlar aynı şablonu paylaşır, her kartın içindeki
    // öğe AYNI anahtarı almalı (aksi halde 2. karta "~2" eklenir ve düzenleme yalnızca 1. karta uygulanır).
    var inTemplate = !!(el.closest && el.closest(DYNAMIC_SELECTORS));
    if (!isItem && !inTemplate) {
      var doc = el.ownerDocument, k2 = key, n = 2;
      while (true) {
        var other = doc.querySelector('[data-kv="' + k2 + '"]');
        if (!other || other === el) break;
        k2 = key + "~" + n++;
      }
      key = k2;
    }
    el.setAttribute("data-kv", key);
    el.setAttribute("data-kv-pk", parentKey);
    el.setAttribute("data-kv-pi", String(idx));
    if (isItem) el.setAttribute("data-kv-item", "1");
    return key;
  }

  function stampTree(el) {
    if (isIgnored(el)) return;
    var parent = el.parentElement;
    if (el.matches && el.matches(DYNAMIC_SELECTORS)) el.setAttribute("data-kv-dynamic", "1");
    var sibs = eligibleChildren(parent);
    if (parent && sibs.indexOf(el) < 0) return; // opak üst öğenin içi
    stampElement(el, sibs);
    var kids = eligibleChildren(el);
    for (var i = 0; i < kids.length; i++) stampTree(kids[i]);
  }

  // Belge (veya alt ağaç) için anahtarları üretir. Idempotent.
  function stamp(root) {
    root = root || document.body;
    if (root.nodeType === 9) root = root.body;
    if (root === root.ownerDocument.body) {
      var kids = eligibleChildren(root);
      for (var i = 0; i < kids.length; i++) stampTree(kids[i]);
    } else {
      stampTree(root);
    }
  }

  // ------------------------------------------------------------------
  // Tür çıkarımı
  // ------------------------------------------------------------------
  function hasText(el) {
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    }
    return false;
  }

  function inferType(el, cs, kidCount) {
    var tag = tagUp(el);
    if (tag === "SVG" || tag === "IMG" || tag === "PICTURE" || (tag === "I" && el.hasAttribute("data-lucide"))) return "ImageView";
    if (tag === "BUTTON" || el.getAttribute("role") === "button" || (tag === "INPUT" && /^(button|submit|reset)$/.test(el.type))) return "Button";
    if (tag === "INPUT" && el.type === "checkbox") return "CheckBox";
    if (tag === "INPUT" && el.type === "range") return "ProgressBar";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return "EditText";
    if (tag === "PROGRESS" || tag === "METER") return "ProgressBar";
    if (tag === "IFRAME" || tag === "WEBVIEW") return "WebView";
    if (tag === "HR") return "Divider";
    if (tag === "LABEL" && el.querySelector("input[type=checkbox]") && /switch|toggle/i.test(el.className || "")) return "Switch";
    if (tag === "A" && !kidCount) return "Button";
    if (!kidCount) {
      if (hasText(el)) return "TextView";
      var h = el.getBoundingClientRect ? el.getBoundingClientRect().height : 0;
      if (h > 0 && h <= 3) return "Divider";
      var bg = cs.backgroundImage !== "none" || (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
      if (/divider|separator|line/i.test(el.className || "") && bg) return "Divider";
      return "Space";
    }
    var disp = cs.display || "";
    if (/flex/.test(disp)) return "LinearLayout";
    if (/grid/.test(disp)) return "GridLayout";
    if (cs.position === "relative" || cs.position === "absolute") {
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
        var pos = el.ownerDocument.defaultView.getComputedStyle(c).position;
        if (pos === "absolute") return "RelativeLayout";
      }
    }
    var sc = /(auto|scroll)/;
    if (sc.test(cs.overflowY) || sc.test(cs.overflowX)) return "ScrollView";
    var shadow = cs.boxShadow && cs.boxShadow !== "none";
    var radius = parseFloat(cs.borderTopLeftRadius) > 0;
    if ((shadow || parseFloat(cs.borderTopWidth) > 0) && radius && /card|sheet|panel|tile|box|modal/i.test(el.className || "")) return "CardView";
    return "LinearLayout";
  }

  function textHint(el) {
    var t = "";
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) t += n.nodeValue;
    t = t.replace(/\s+/g, " ").trim();
    if (!t && el.children.length === 1 && !el.firstElementChild.children.length) t = (el.firstElementChild.textContent || "").replace(/\s+/g, " ").trim();
    if (t.length > 22) t = t.slice(0, 21) + "…";
    return t;
  }

  function labelFor(el, type) {
    var part = el.getAttribute("data-ds-part");
    if (part && PART_LABELS[part]) return PART_LABELS[part];
    var dsId = el.getAttribute("data-ds-id");
    if (dsId) return dsId;
    if (el.id) return "#" + el.id;
    var t = textHint(el);
    if (t) return '"' + t + '"';
    if (el.classList && el.classList.length) return "." + el.classList[0];
    return el.tagName.toLowerCase();
  }

  function makeNode(el, win) {
    var cs = win.getComputedStyle(el);
    var elKids = eligibleChildren(el);
    var type = inferType(el, cs, elKids.length);
    var fd = cs.flexDirection || "row";
    var isFlex = /flex/.test(cs.display || "");
    var key = el.getAttribute("data-kv");
    return {
      key: key,
      kind: "native",
      type: type,
      name: labelFor(el, type),
      props: {},
      children: [],
      flags: {
        hasId: !!el.id,
        item: el.hasAttribute("data-kv-item"),
        inItem: !!el.closest("[data-kv-item]"),
        dynamic: el.hasAttribute("data-kv-dynamic"),
        locked: !!(el.matches && el.matches(LOCKED_SELECTORS)),
        hiddenNative: cs.display === "none" || el.hasAttribute("hidden"),
        sample: el.hasAttribute("data-kv-sample"),
        tag: el.tagName.toLowerCase()
      },
      native: {
        flex: isFlex,
        orientation: isFlex ? (/column/.test(fd) ? "column" : "row") : "column",
        leafText: !elKids.length && hasText(el)
      }
    };
  }

  // Belgedeki işaretlenmiş öğelerden yerel (native) ağacı kurar.
  // rootEls: ağaç köklerini oluşturacak öğeler (aynı belgede)
  function scan(doc, rootEls) {
    var win = doc.defaultView;
    var all = [].filter.call(doc.querySelectorAll("[data-kv]"), function (e) {
      // yalnızca sahnenin kök öğeleri içindekiler (diğer sayfaların kartları anahtar paylaştığı için karışmasın)
      for (var q = 0; q < rootEls.length; q++) if (rootEls[q] === e || rootEls[q].contains(e)) return true;
      return false;
    });
    var nodeByKey = {};
    var order = [];
    var i, el, key;
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (el.hasAttribute("data-kv-custom")) continue;
      key = el.getAttribute("data-kv");
      if (nodeByKey[key]) continue; // dinamik listelerde ilk örnek şablon olur
      nodeByKey[key] = makeNode(el, win);
      order.push({ key: key, pk: el.getAttribute("data-kv-pk") || "", pi: parseInt(el.getAttribute("data-kv-pi") || "0", 10) });
    }
    var byParent = {};
    order.forEach(function (o) { (byParent[o.pk] = byParent[o.pk] || []).push(o); });
    function attach(node) {
      var list = (byParent[node.key] || []).slice().sort(function (a, b) { return a.pi - b.pi; });
      list.forEach(function (o) {
        var ch = nodeByKey[o.key];
        if (!ch || ch === node) return;
        node.children.push(ch);
        attach(ch);
      });
    }
    var roots = [];
    rootEls.forEach(function (r) {
      var k = r.getAttribute("data-kv");
      if (k && nodeByKey[k]) { roots.push(nodeByKey[k]); attach(nodeByKey[k]); }
    });
    return roots;
  }

  KV.Mapper = {
    stamp: stamp, scan: scan, eligibleChildren: eligibleChildren, isIgnored: isIgnored,
    DYNAMIC_SELECTORS: DYNAMIC_SELECTORS, LOCKED_SELECTORS: LOCKED_SELECTORS, PART_LABELS: PART_LABELS
  };
})();
