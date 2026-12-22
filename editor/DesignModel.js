/*!
 * Kurye Görsel Editör — DesignModel.js
 * Hiyerarşik bileşen ağacı modeli: ekleme, silme, taşıma, sıralama, kopyalama,
 * özellik değiştirme ve her işlem için geri alınabilir "eylem" kaydı.
 *
 * Eylem türleri (ADD / UPDATE / REMOVE / MOVE / OVERRIDE) Sketchware'in geçmiş
 * sisteminin kavramsal karşılığıdır; uygulama bağımsız olarak yazılmıştır.
 * Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Düğüm -> kalıcı biçim (JSON)
  function serializeNode(n) {
    var o = { key: n.key, kind: n.kind, type: n.type };
    if (n.cloneOf) o.cloneOf = n.cloneOf;
    if (n.name != null) o.name = n.name;
    // Çalışma zamanında (tarama olmadan) doğru CSS üretmek için yerleşim ipuçları
    if (n.native) o.n = { f: n.native.flex ? 1 : 0, o: n.native.orientation === "row" ? "row" : "column", t: n.native.leafText ? 1 : 0 };
    if (n.props && Object.keys(n.props).length) o.props = clone(n.props);
    if (n.children && n.children.length) o.children = n.children.map(serializeNode);
    return o;
  }

  function deserializeNode(s) {
    var n = {
      key: s.key, kind: s.kind || "native", type: s.type, name: s.name,
      props: s.props ? clone(s.props) : {}, flags: {}, native: null,
      children: (s.children || []).map(deserializeNode)
    };
    if (s.cloneOf) n.cloneOf = s.cloneOf;
    if (s.n) n.native = { flex: !!s.n.f, orientation: s.n.o === "row" ? "row" : "column", leafText: !!s.n.t };
    return n;
  }

  function DesignModel(roots) {
    this.roots = roots || [];
    this.reindex();
  }

  DesignModel.prototype.reindex = function () {
    var map = {};
    function walk(n, parent, idx) {
      map[n.key] = { node: n, parent: parent, index: idx };
      n.children.forEach(function (c, i) { walk(c, n, i); });
    }
    this.roots.forEach(function (r, i) { walk(r, null, i); });
    this._map = map;
  };

  DesignModel.prototype.find = function (key) { var e = this._map[key]; return e ? e.node : null; };
  DesignModel.prototype.parentOf = function (key) { var e = this._map[key]; return e ? e.parent : null; };
  DesignModel.prototype.indexOf = function (key) { var e = this._map[key]; return e ? e.index : -1; };

  DesignModel.prototype.rootOf = function (key) {
    var e = this._map[key];
    while (e && e.parent) e = this._map[e.parent.key];
    return e ? e.node : null;
  };

  DesignModel.prototype.walk = function (fn) {
    function w(n, parent) { fn(n, parent); n.children.forEach(function (c) { w(c, n); }); }
    this.roots.forEach(function (r) { w(r, null); });
  };

  DesignModel.prototype.isDescendant = function (key, ancestorKey) {
    var e = this._map[key];
    while (e) {
      if (e.node.key === ancestorKey) return true;
      e = e.parent ? this._map[e.parent.key] : null;
    }
    return false;
  };

  // --- Düşük seviye yardımcılar (eylem uygulama) ---
  DesignModel.prototype._detach = function (key) {
    var e = this._map[key];
    if (!e) return null;
    if (e.parent) e.parent.children.splice(e.index, 1);
    else this.roots.splice(e.index, 1);
    this.reindex();
    return e.node;
  };

  DesignModel.prototype._attach = function (node, parentKey, index) {
    var p = parentKey ? this.find(parentKey) : null;
    var list = p ? p.children : this.roots;
    if (index == null || index > list.length || index < 0) index = list.length;
    list.splice(index, 0, node);
    this.reindex();
  };

  // ---- Kurallar: bir düğüm nereye bırakılabilir? ----
  // Dönen: { ok: bool, reason: string }
  DesignModel.prototype.canDrop = function (dragKey, targetKey, isNew, newType) {
    var target = this.find(targetKey);
    if (!target) return { ok: false, reason: "Hedef bulunamadı" };
    if (target.flags && (target.flags.dynamic)) return { ok: false, reason: "Dinamik liste: kartlar uygulama tarafından çizilir" };
    if (target.flags && target.flags.locked) return { ok: false, reason: "Yapısal öğe kilitli" };
    var tinfo = KV.Registry.TYPES[target.type] || {};
    if (!isNew) {
      var drag = this.find(dragKey);
      if (!drag) return { ok: false, reason: "Taşınacak bileşen yok" };
      if (drag.flags && (drag.flags.locked || drag.flags.item)) return { ok: false, reason: "Bu öğe taşınamaz" };
      if (!this.parentOf(dragKey)) return { ok: false, reason: "Kök bileşenler taşınamaz" };
      if (this.isDescendant(targetKey, dragKey)) return { ok: false, reason: "Bileşen kendi içine bırakılamaz" };
      var ro = this.rootOf(dragKey), rt = this.rootOf(targetKey);
      if (ro && rt && ro.owner !== rt.owner) return { ok: false, reason: "Başka sayfaya / üst çubuğa taşınamaz" };
      var inItemDrag = !!(drag.flags && drag.flags.inItem);
      var inItemTarget = !!(target.flags && target.flags.inItem);
      if (inItemDrag !== inItemTarget) return { ok: false, reason: "Kart şablonu içi ile dışı arasında taşınamaz" };
      var sameParent = this.parentOf(dragKey) && this.parentOf(dragKey).key === targetKey;
      if (!tinfo.container && !sameParent) return { ok: false, reason: tinfo.label + " içine bileşen eklenemez" };
    } else {
      if (!tinfo.container) return { ok: false, reason: (tinfo.label || target.type) + " içine bileşen eklenemez" };
    }
    if (target.type === "ScrollView" && target.kind === "custom" && (target.children.length >= 1) && !(dragKey && this.parentOf(dragKey) && this.parentOf(dragKey).key === targetKey)) {
      return { ok: false, reason: "ScrollView yalnızca tek bir çocuk alır" };
    }
    return { ok: true, reason: "" };
  };

  // ---- Eylemler ----
  DesignModel.prototype.add = function (nodeData, parentKey, index) {
    nodeData.flags = nodeData.flags || {};
    this._attach(nodeData, parentKey, index);
    return { type: "add", node: serializeNode(nodeData), parent: parentKey, index: this.indexOf(nodeData.key), label: "Bileşen ekle" };
  };

  DesignModel.prototype.remove = function (key) {
    var e = this._map[key];
    if (!e) return null;
    var snap = serializeNode(e.node);
    var parentKey = e.parent ? e.parent.key : null;
    var idx = e.index;
    this._detach(key);
    return { type: "remove", node: snap, parent: parentKey, index: idx, label: "Bileşen sil" };
  };

  DesignModel.prototype.move = function (key, parentKey, index) {
    var e = this._map[key];
    if (!e) return null;
    var from = { parent: e.parent ? e.parent.key : null, index: e.index };
    var node = this._detach(key);
    // aynı üst öğede aşağı taşırken indeks kayması
    if (from.parent === parentKey && index > from.index) index -= 1;
    this._attach(node, parentKey, index);
    var to = { parent: parentKey, index: this.indexOf(key) };
    if (from.parent === to.parent && from.index === to.index) return null;
    return { type: "move", key: key, from: from, to: to, label: "Bileşen taşı" };
  };

  DesignModel.prototype.update = function (key, changes) {
    // changes: { prop: newValue | undefined }  (prop "name" özel)
    var node = this.find(key);
    if (!node) return null;
    var rec = {}, any = false;
    Object.keys(changes).forEach(function (p) {
      var nv = changes[p];
      if (nv === "" || nv === null || (typeof nv === "number" && !isFinite(nv))) nv = undefined;
      var before = p === "name" ? node.name : node.props[p];
      if (JSON.stringify(before) === JSON.stringify(nv)) return;
      rec[p] = [before === undefined ? null : clone(before), nv === undefined ? null : clone(nv)];
      any = true;
      if (p === "name") node.name = nv === undefined ? node.name : nv;
      else if (nv === undefined) delete node.props[p];
      else node.props[p] = nv;
    });
    if (!any) return null;
    return { type: "update", key: key, changes: rec, label: "Özellik değiştir" };
  };

  DesignModel.prototype.duplicate = function (key) {
    var e = this._map[key];
    if (!e || !e.parent) return null;
    if (e.node.flags && (e.node.flags.item || e.node.flags.locked)) return null;
    // Kopya, kaynak alt ağacın "özel" bir kopyasıdır; DOM karşılığı kaynak öğenin
    // klonlanmasıyla (etkileşimsiz, yalnızca görsel) üretilir.
    function copyOf(src) {
      return {
        key: KV.Registry.newKey(), kind: "custom", type: src.type, name: src.name,
        props: clone(src.props || {}), cloneOf: src.cloneOf || src.key,
        flags: { copy: true, inItem: !!(src.flags && src.flags.inItem) },
        native: src.native ? clone(src.native) : null,
        children: src.children.map(copyOf)
      };
    }
    var node = copyOf(e.node);
    node.name = (node.name || "") + " (kopya)";
    this._attach(node, e.parent.key, e.index + 1);
    return { type: "add", node: serializeNode(node), parent: e.parent.key, index: e.index + 1, label: "Bileşeni kopyala" };
  };

  // Bir özel düğüm silinebilir mi? (içinde yerel bileşen varsa silinemez)
  DesignModel.prototype.canRemove = function (key) {
    var n = this.find(key);
    if (!n) return { ok: false, reason: "" };
    if (n.kind !== "custom") return { ok: false, reason: "native" };
    var bad = false;
    (function w(x) { x.children.forEach(function (c) { if (c.kind === "native") bad = true; w(c); }); })(n);
    if (bad) return { ok: false, reason: "İçinde uygulamaya ait bileşenler var. Önce onları başka yere taşıyın." };
    return { ok: true, reason: "" };
  };

  // Bir sahibin (owner) köklerini topluca değiştirir (sayfayı varsayılana döndür)
  DesignModel.prototype.override = function (owner, newRoots, label) {
    var before = this.roots.filter(function (r) { return r.owner === owner; }).map(serializeNode);
    replaceOwner(this, owner, newRoots);
    return { type: "override", owner: owner, before: before, after: newRoots.map(serializeNode), label: label || "Sayfayı sıfırla" };
  };

  function replaceOwner(model, owner, newRoots) {
    var i = 0;
    model.roots = model.roots.map(function (r) {
      if (r.owner !== owner) return r;
      var nr = newRoots[i++];
      return nr || r;
    });
    model.reindex();
  }

  // Eylemi uygula (undo=true ise tersini)
  DesignModel.prototype.applyAction = function (a, undo) {
    var self = this;
    switch (a.type) {
      case "add":
        if (!undo) { this._attach(deserializeNode(a.node), a.parent, a.index); }
        else this._detach(a.node.key);
        break;
      case "remove":
        if (!undo) this._detach(a.node.key);
        else this._attach(deserializeNode(a.node), a.parent, a.index);
        break;
      case "move":
        var pos = undo ? a.from : a.to;
        var node = this._detach(a.key);
        this._attach(node, pos.parent, pos.index);
        break;
      case "update":
        var nd = this.find(a.key);
        if (!nd) break;
        Object.keys(a.changes).forEach(function (p) {
          var v = a.changes[p][undo ? 0 : 1];
          if (p === "name") { if (v != null) nd.name = v; }
          else if (v === null || v === undefined) delete nd.props[p];
          else nd.props[p] = clone(v);
        });
        break;
      case "override":
        var snap = undo ? a.before : a.after;
        var fi = this._flagIndex || {};
        replaceOwner(this, a.owner, snap.map(function (x) { var n = rebuild(x, fi); n.owner = a.owner; return n; }));
        break;
    }
  };

  // override geri yüklemede native bayraklarını (flags/native) koru
  function rebuild(s, flagIndex) {
    var n = deserializeNode(s);
    (function fill(x) {
      var f = flagIndex[x.key];
      if (f) { x.flags = f.flags; x.native = f.native; x.owner = f.owner; }
      x.children.forEach(fill);
    })(n);
    return n;
  }

  // Native bayrak dizinini kaydet (override geri yükleme için)
  DesignModel.prototype.captureFlags = function () {
    var idx = this._flagIndex || {};
    this.walk(function (n) { if (n.kind === "native") idx[n.key] = { flags: n.flags, native: n.native, owner: idx[n.key] && idx[n.key].owner || n.owner }; });
    // kök sahipleri
    this._flagIndex = idx;
  };

  // ---- Sahip (owner) bazlı serileştirme ----
  DesignModel.prototype.serializeOwner = function (owner) {
    var roots = this.roots.filter(function (r) { return r.owner === owner; });
    return roots.map(serializeNode);
  };
  DesignModel.prototype.owners = function () {
    var o = {};
    this.roots.forEach(function (r) { o[r.owner || "page"] = true; });
    return Object.keys(o);
  };

  // ---- Kayıtlı tasarımla uzlaştırma ----
  // nativeRoots: taranmış yerel kökler (owner atanmış). saved: { owner: [serializedRoot...] }
  DesignModel.reconcile = function (nativeRoots, saved) {
    var model = new DesignModel(nativeRoots);
    var savedNodes = {};      // key -> saved node
    var desiredParent = {};   // key -> parent key
    var savedOrder = {};      // containerKey -> [child keys]
    var savedRoots = {};
    Object.keys(saved || {}).forEach(function (owner) {
      (saved[owner] || []).forEach(function (sr) {
        savedRoots[sr.key] = true;
        (function walk(s, pk) {
          savedNodes[s.key] = s;
          if (pk) desiredParent[s.key] = pk;
          savedOrder[s.key] = (s.children || []).map(function (c) { return c.key; });
          (s.children || []).forEach(function (c) { walk(c, s.key); });
        })(sr, null);
      });
    });

    // A) özellikler + ad
    Object.keys(savedNodes).forEach(function (key) {
      var s = savedNodes[key];
      var n = model.find(key);
      if (n) {
        if (s.props) n.props = clone(s.props);
        if (s.name) n.name = s.name;
      }
    });

    // B) özel düğümleri oluştur (ayrık)
    var detached = {};
    Object.keys(savedNodes).forEach(function (key) {
      var s = savedNodes[key];
      if (s.kind === "custom" && !model.find(key)) {
        var n = { key: s.key, kind: "custom", type: s.type, name: s.name, props: s.props ? clone(s.props) : {}, flags: {}, native: null, children: [] };
        if (s.cloneOf) n.cloneOf = s.cloneOf;
        if (s.n) n.native = { flex: !!s.n.f, orientation: s.n.o === "row" ? "row" : "column", leafText: !!s.n.t };
        detached[key] = n;
      }
    });

    // C) yerleşimi uygula
    function ensurePlaced(key) {
      var n = model.find(key) || detached[key];
      var pk = desiredParent[key];
      if (!n || !pk) return;
      var parent = model.find(pk) || detached[pk];
      if (!parent) {
        // ebeveyn kayıp: ilk köke ekle
        if (detached[key] && model.roots[0]) { model.roots[0].children.push(n); delete detached[key]; model.reindex(); }
        return;
      }
      var cur = model.parentOf(key);
      var alreadyChild = parent.children.indexOf(n) >= 0;
      if (alreadyChild) return;
      if (model.find(key)) model._detach(key);
      parent.children.push(n);
      delete detached[key];
      model.reindex();
    }
    // ebeveynler önce: derinlik sırası için ağaç sırasında dolaş
    var queue = [];
    Object.keys(saved || {}).forEach(function (owner) {
      (saved[owner] || []).forEach(function (sr) {
        (function w(s) { queue.push(s.key); (s.children || []).forEach(w); })(sr);
      });
    });
    queue.forEach(ensurePlaced);
    // C2) çocuk sırası
    queue.forEach(function (key) {
      var n = model.find(key);
      var order = savedOrder[key];
      if (!n || !order || !order.length) return;
      var map = {};
      n.children.forEach(function (c) { map[c.key] = c; });
      var first = [], used = {};
      order.forEach(function (k) { if (map[k]) { first.push(map[k]); used[k] = true; } });
      var rest = n.children.filter(function (c) { return !used[c.key]; });
      n.children = first.concat(rest);
    });
    model.reindex();
    return model;
  };

  KV.DesignModel = DesignModel;
  KV.serializeNode = serializeNode;
  KV.deserializeNode = deserializeNode;
  KV.cloneJSON = clone;
})();
