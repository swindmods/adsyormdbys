/*!
 * Kurye Görsel Editör — DesignStorage.js
 * JSON tabanlı tasarım kaydı. Her "sahip" (chrome, waiting, active, completed,
 * sales, settings) ayrı bir JSON kaydıdır (waiting.json, active.json ...).
 * Depolama: Android.saveDesign / loadDesign (varsa) + localStorage.
 *
 * ESKİ Design Studio verisi (kurye_design_studio_v1 ve Android'deki profil
 * kayıtları) ASLA silinmez veya üzerine yazılmaz: yeni veri aynı Android
 * kaydı içinde ayrı bir anahtarda (__kurye_visual_v2) tutulur.
 * Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var LS_KEY = "kurye_visual_design_v2";
  var ENV = "__kurye_visual_v2";
  var LEGACY_LS_KEY = "kurye_design_studio_v1";
  var FORMAT = "kurye-visual-design";


  // ------------------------------------------------------------------
  // ORTAK KART ŞABLONU: Bekleyen + Süreçteki siparişler aynı tasarımı paylaşır
  // ------------------------------------------------------------------
  var CARD_OWNERS = ["waiting", "active"];
  var CARD_PREFIX = "#orders>";

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  // Eski kayıtlardaki liste-bağımlı anahtarları ortak anahtara çevirir
  function canonKey(k) {
    return typeof k === "string" ? k.replace(/^#(?:bekleyenOrders|surecteOrders)>/, CARD_PREFIX) : k;
  }
  function canonNode(n) {
    if (!n) return;
    n.key = canonKey(n.key);
    if (n.cloneOf) n.cloneOf = canonKey(n.cloneOf);
    (n.children || []).forEach(canonNode);
  }
  // Kök listesinde kart (item) düğümünü bulur: en dıştaki "#orders>" düğümü
  function findItem(list) {
    var found = null;
    (function walk(nodes, parent) {
      for (var i = 0; i < nodes.length && !found; i++) {
        var n = nodes[i];
        if (typeof n.key === "string" && n.key.indexOf(CARD_PREFIX) === 0) { found = { node: n, parent: parent, index: i }; return; }
        if (n.children && n.children.length) walk(n.children, n);
      }
    })(list || [], null);
    return found;
  }
  function replaceItem(list, item) {
    var f = findItem(list);
    if (!f || !f.parent) return false;
    f.parent.children[f.index] = clone(item);
    return true;
  }
  function cardStamp(rec) { return (rec && (rec.cardsAt || rec.savedAt)) || 0; }
  function propCount(n) {
    var c = n && n.props ? Object.keys(n.props).length : 0;
    (n && n.children || []).forEach(function (k) { c += propCount(k) + (k.kind === "custom" ? 1 : 0); });
    return c;
  }
  // En son düzenlenen kart şablonu: { owner, item } veya null.
  // cardsAt olan kayıt (yeni sürüm) önceliklidir; eski kayıtlarda daha çok düzenlenmiş olan seçilir
  // (düzenlenmemiş varsayılan şablon, düzenlenmişi ezmesin).
  function newest(designs) {
    var best = null;
    CARD_OWNERS.forEach(function (o) {
      var rec = designs && designs[o];
      var f = rec && findItem(rec.tree);
      if (!f) return;
      var cand = { owner: o, item: f.node, ca: rec.cardsAt || 0, pc: propCount(f.node), st: (rec && rec.savedAt) || 0 };
      var better = !best || cand.ca > best.ca ||
        (cand.ca === best.ca && (cand.pc > best.pc || (cand.pc === best.pc && cand.st > best.st)));
      if (better) best = cand;
    });
    return best;
  }
  // Kayıtları normalleştir + iki sahipte de varsa en yeni şablonu ikisine uygula
  function unify(designs) {
    if (!designs) return designs;
    Object.keys(designs).forEach(function (o) { var r = designs[o]; if (r && r.tree) r.tree.forEach(canonNode); });
    var nw = newest(designs);
    if (nw) {
      CARD_OWNERS.forEach(function (o) {
        var rec = designs[o];
        if (o !== nw.owner && rec && findItem(rec.tree)) replaceItem(rec.tree, nw.item);
      });
    }
    return designs;
  }

  function readAndroidRaw() {
    try {
      if (window.Android && typeof window.Android.loadDesign === "function") {
        var raw = window.Android.loadDesign();
        if (raw && raw.length > 2) return JSON.parse(raw);
      }
    } catch (e) {}
    return null;
  }

  function readLocal() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  // Dönen: { owner: { format, version, owner, savedAt, tree:[...] } }
  function loadAll() {
    var a = readAndroidRaw();
    var av = a && a[ENV] && a[ENV].designs ? a[ENV] : null;
    var lv = readLocal();
    var pick = null;
    if (av && lv) pick = (av.updated || 0) >= (lv.updated || 0) ? av : lv;
    else pick = av || lv;
    return pick && pick.designs ? unify(pick.designs) : {};
  }

  function writeAll(designs) {
    var envelope = { version: 2, updated: Date.now(), designs: designs };
    var ok = false;
    try { localStorage.setItem(LS_KEY, JSON.stringify(envelope)); ok = true; } catch (e) {}
    try {
      if (window.Android && typeof window.Android.saveDesign === "function") {
        var base = readAndroidRaw() || {};
        base[ENV] = envelope; // eski profil anahtarları aynen korunur
        window.Android.saveDesign(JSON.stringify(base));
        ok = true;
      }
    } catch (e) {}
    return ok;
  }

  // owners: { owner: [serializedRoot...] }
  // meta: { owner: cardsAt } — kart şablonunun son düzenlenme zamanı (en yeni olan ortak şablon olur)
  function saveOwners(owners, meta) {
    var all = loadAll();
    Object.keys(owners).forEach(function (o) {
      var tree = owners[o];
      if (!tree || !tree.length) { delete all[o]; return; }
      var prev = all[o];
      var rec = { format: FORMAT, version: 2, owner: o, savedAt: Date.now(), tree: tree };
      var ca = (meta && meta[o]) || (prev && prev.cardsAt);
      if (ca) rec.cardsAt = ca;
      all[o] = rec;
    });
    return writeAll(all);
  }

  function treeOf(rec) { return rec && rec.tree ? rec.tree : []; }

  function exportOwner(owner) {
    var rec = loadAll()[owner];
    return JSON.stringify(rec || { format: FORMAT, version: 2, owner: owner, tree: [] }, null, 2);
  }

  function exportAll() {
    return JSON.stringify({ format: FORMAT + "-bundle", version: 2, exportedAt: Date.now(), designs: loadAll() }, null, 2);
  }

  // JSON metni -> { designs: {owner: rec} } ; hatada Error fırlatır
  function parseImport(text) {
    var o = JSON.parse(text);
    if (o && o.format === FORMAT + "-bundle" && o.designs) return o.designs;
    if (o && o.format === FORMAT && o.owner && Array.isArray(o.tree)) { var r = {}; r[o.owner] = o; return r; }
    throw new Error("Tanınmayan tasarım dosyası biçimi");
  }

  function clearOwner(owner) {
    var all = loadAll();
    delete all[owner];
    return writeAll(all);
  }

  // ---- Eski Design Studio verisi (yalnızca OKUNUR) ----
  function readLegacyProfiles() {
    var a = readAndroidRaw();
    if (a) {
      var copy = {};
      Object.keys(a).forEach(function (k) { if (k !== ENV) copy[k] = a[k]; });
      if (copy["default"] && typeof copy["default"] === "object") return copy;
    }
    try {
      var raw = localStorage.getItem(LEGACY_LS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  KV.Storage = {
    loadAll: loadAll, saveOwners: saveOwners, treeOf: treeOf, exportOwner: exportOwner, exportAll: exportAll,
    parseImport: parseImport, clearOwner: clearOwner, readLegacyProfiles: readLegacyProfiles,
    FORMAT: FORMAT
  };
  KV.Cards = { OWNERS: CARD_OWNERS, PREFIX: CARD_PREFIX, canonKey: canonKey, findItem: findItem, replaceItem: replaceItem, newest: newest, unify: unify };
})();
