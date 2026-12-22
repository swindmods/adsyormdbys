/*!
 * Kurye Görsel Editör — DragDropManager.js
 * Pointer Events tabanlı sürükle-bırak (HTML5 Drag&Drop kullanılmaz; Android
 * WebView'da dokunmatik için güvenilir değildir).
 *
 *  - Paletten tuvale: yeni bileşen ekleme
 *  - Tuvaldeki bileşeni başka kapsayıcıya taşıma / sıra değiştirme
 *  - En derindeki GEÇERLİ kapsayıcı hedef alınır, ekleme konumu çocukların
 *    ortalarına göre hesaplanır, hedef + konum göstergesi çizilir
 *  - Geçersiz yerleşimler engellenir (kendi içine, yaprak bileşene, dinamik listeye)
 *  - Dokunmatik: uzun basınca sürükleme başlar; o ana kadar sayfa normal kayar,
 *    sonrasında kaydırma touchmove.preventDefault ile engellenir
 *  - Kenarlara yaklaşınca otomatik kaydırma
 *
 * Bu dosya Sketchware Pro kaynak kodundan kopyalanmamıştır (bkz. LICENSE-ATIF.md).
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  var LONG_PRESS = 320;
  var MOVE_SLOP = 9;
  var EDGE = 46;

  function DragDropManager(host) {
    this.host = host;   // editör tarafından sağlanan arayüz
    this.pd = null;     // bekleyen basış
    this.sess = null;   // etkin sürükleme
    this.raf = 0;
    this._tm = this._touchMove.bind(this);
    this._key = this._onKey.bind(this);
  }

  // ---------------- Bağlama ----------------
  // Palet öğeleri: [data-pal] niteliği taşıyan elemanlar
  DragDropManager.prototype.bindPalette = function (container) {
    var self = this;
    container.addEventListener("pointerdown", function (ev) {
      var it = ev.target.closest("[data-pal]");
      if (!it || (ev.pointerType === "mouse" && ev.button !== 0)) return;
      self._down(ev, { kind: "palette", paletteId: it.getAttribute("data-pal"), label: it.getAttribute("data-label") || "", icon: it.getAttribute("data-icon") || "", win: window, doc: document, el: it });
    });
  };

  // Tuval (iframe belgesi): [data-kv] öğeleri
  DragDropManager.prototype.bindFrame = function (doc) {
    var self = this;
    var win = doc.defaultView;
    doc.addEventListener("pointerdown", function (ev) {
      if (self.host.isPreview && self.host.isPreview()) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      var el = ev.target.closest ? ev.target.closest("[data-kv]") : null;
      var key = el ? self.host.keyFor(el) : null;
      self._down(ev, { kind: "frame", key: key, win: win, doc: doc, el: el });
    }, true);
    doc.addEventListener("contextmenu", function (e) { e.preventDefault(); }, true);
    doc.addEventListener("dragstart", function (e) { e.preventDefault(); }, true);
    doc.addEventListener("click", function (e) { if (self.host.isPreview && self.host.isPreview()) return; e.preventDefault(); e.stopPropagation(); }, true);
    doc.addEventListener("submit", function (e) { e.preventDefault(); }, true);
    doc.addEventListener("focusin", function (e) { if (e.target && e.target.blur) e.target.blur(); }, true);
  };

  // ---------------- Basış ----------------
  DragDropManager.prototype._toMain = function (ev, ctx) {
    if (ctx.win === window) return { x: ev.clientX, y: ev.clientY };
    var f = this.host.frame();
    var r = f.iframe.getBoundingClientRect();
    return { x: r.left + ev.clientX * f.scale, y: r.top + ev.clientY * f.scale };
  };

  DragDropManager.prototype._down = function (ev, ctx) {
    if (this.pd || this.sess) return;
    var self = this;
    var p = this._toMain(ev, ctx);
    var touch = ev.pointerType === "touch" || ev.pointerType === "pen";
    var pd = { ctx: ctx, id: ev.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: Date.now(), touch: touch, moved: false, timer: 0, target: ev.target };
    this.pd = pd;
    var win = ctx.win;
    pd.move = function (e) { if (e.pointerId === pd.id) self._move(e); };
    pd.up = function (e) { if (e.pointerId === pd.id) self._up(e, false); };
    pd.cancel = function (e) { if (e.pointerId === pd.id) self._up(e, true); };
    win.addEventListener("pointermove", pd.move, true);
    win.addEventListener("pointerup", pd.up, true);
    win.addEventListener("pointercancel", pd.cancel, true);
    if (touch) {
      pd.timer = setTimeout(function () { pd.timer = 0; self._begin(); }, LONG_PRESS);
    }
    // Paletten fare ile sürükleme: seçme/odaklanma engellenir
    if (ctx.kind === "palette" && !touch) ev.preventDefault();
  };

  DragDropManager.prototype._canDragCtx = function (ctx) {
    if (ctx.kind === "palette") return true;
    return !!(ctx.key && this.host.canMove(ctx.key));
  };

  DragDropManager.prototype._begin = function () {
    var pd = this.pd;
    if (!pd || this.sess) return;
    if (!this._canDragCtx(pd.ctx)) { this.host.onBlocked(pd.ctx); return; }
    var ctx = pd.ctx;
    this.sess = {
      kind: ctx.kind === "palette" ? "new" : "move",
      paletteId: ctx.paletteId, key: ctx.key,
      label: ctx.kind === "palette" ? ctx.label : this.host.labelFor(ctx.key),
      icon: ctx.kind === "palette" ? ctx.icon : this.host.iconFor(ctx.key),
      target: null, index: 0, invalid: null, x: pd.x, y: pd.y
    };
    try { if (ctx.el && ctx.el.setPointerCapture && pd.id != null) ctx.el.setPointerCapture(pd.id); } catch (e) {}
    ctx.doc.addEventListener("touchmove", this._tm, { passive: false, capture: true });
    document.addEventListener("keydown", this._key, true);
    this.host.onDragStart(this.sess);
    this._update();
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {}
    this._loop();
  };

  DragDropManager.prototype._touchMove = function (e) {
    if (this.sess && e.cancelable) e.preventDefault();
  };

  DragDropManager.prototype._onKey = function (e) {
    if (e.key === "Escape" && this.sess) { e.preventDefault(); this._end(true); }
  };

  DragDropManager.prototype._move = function (ev) {
    var pd = this.pd;
    if (!pd) return;
    var p = this._toMain(ev, pd.ctx);
    pd.x = p.x; pd.y = p.y;
    if (this.sess) {
      if (ev.cancelable) ev.preventDefault();
      this.sess.x = p.x; this.sess.y = p.y;
      this._update();
      return;
    }
    var d = Math.hypot(p.x - pd.x0, p.y - pd.y0);
    if (d > MOVE_SLOP) {
      pd.moved = true;
      if (pd.touch) {
        // Uzun basış tamamlanmadan parmak kaydı: kullanıcı sayfayı kaydırıyor
        if (pd.timer) { clearTimeout(pd.timer); pd.timer = 0; }
        this._cleanupPending();
      } else {
        this._begin(); // fare: eşik aşılınca hemen başla
        if (this.sess) { this.sess.x = p.x; this.sess.y = p.y; this._update(); }
      }
    }
  };

  DragDropManager.prototype._cleanupPending = function () {
    var pd = this.pd;
    if (!pd) return;
    if (pd.timer) clearTimeout(pd.timer);
    var win = pd.ctx.win;
    win.removeEventListener("pointermove", pd.move, true);
    win.removeEventListener("pointerup", pd.up, true);
    win.removeEventListener("pointercancel", pd.cancel, true);
    this.pd = null;
  };

  DragDropManager.prototype._up = function (ev, cancelled) {
    var pd = this.pd;
    if (!pd) return;
    if (this.sess) { this._end(cancelled); return; }
    var wasTap = !cancelled && !pd.moved && Date.now() - pd.t0 < 600;
    var ctx = pd.ctx;
    this._cleanupPending();
    if (wasTap && ctx.kind === "frame") this.host.onTap(ctx.key, ev);
    else if (wasTap && ctx.kind === "palette") this.host.onPaletteTap(ctx.paletteId);
  };

  DragDropManager.prototype._end = function (cancel) {
    var s = this.sess, pd = this.pd;
    cancelAnimationFrame(this.raf);
    if (pd) {
      pd.ctx.doc.removeEventListener("touchmove", this._tm, { capture: true });
      try { if (pd.ctx.el && pd.ctx.el.releasePointerCapture) pd.ctx.el.releasePointerCapture(pd.id); } catch (e) {}
    }
    document.removeEventListener("keydown", this._key, true);
    this._cleanupPending();
    this.sess = null;
    this.host.clearIndicators();
    var ok = !cancel && s && s.target;
    this.host.onDragEnd(s, ok);
    if (ok) this.host.onDrop(s);
  };

  // ---------------- Hedef bulma ----------------
  DragDropManager.prototype._update = function () {
    var s = this.sess, h = this.host;
    h.moveGhost(s);
    var hit = this._pick(s);
    s.target = null; s.invalid = null;
    if (hit && hit.key) {
      var idx = this._indexIn(hit, s);
      s.target = hit.key; s.index = idx.index;
      h.showDrop({ valid: true, el: hit.el, line: idx.line, empty: idx.empty, key: hit.key });
    } else if (hit && hit.invalid) {
      s.invalid = hit.invalid;
      h.showDrop({ valid: false, el: hit.invalid.el, reason: hit.invalid.check.reason, key: hit.invalid.key });
    } else {
      h.clearIndicators(true);
    }
  };

  DragDropManager.prototype._pick = function (s) {
    var h = this.host, f = h.frame();
    var r = f.iframe.getBoundingClientRect();
    if (s.x < r.left || s.x > r.right || s.y < r.top || s.y > r.bottom) return null;
    var fx = (s.x - r.left) / f.scale, fy = (s.y - r.top) / f.scale;
    var doc = f.doc;
    var els = doc.elementsFromPoint(fx, fy);
    var model = h.model();
    var firstInvalid = null;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var k = el.getAttribute && el.getAttribute("data-kv");
      if (!k) continue;
      var node = model.find(k);
      if (!node) continue;
      var isNew = s.kind === "new";
      var sameParent = !isNew && model.parentOf(s.key) && model.parentOf(s.key).key === k;
      var cand = KV.Registry.isContainerType(node.type) || sameParent || (node.flags && node.flags.dynamic);
      if (!cand) continue;
      var chk = model.canDrop(s.key, k, isNew, null);
      if (chk.ok) return { key: k, el: el, fx: fx, fy: fy };
      if (!firstInvalid) firstInvalid = { key: k, el: el, check: chk };
    }
    return firstInvalid ? { invalid: firstInvalid } : null;
  };

  // Hedef kapsayıcıda ekleme indeksi + gösterge çizgisi (iframe koordinatları)
  DragDropManager.prototype._indexIn = function (hit, s) {
    var h = this.host, model = h.model();
    var node = model.find(hit.key);
    var el = hit.el;
    var cs = el.ownerDocument.defaultView.getComputedStyle(el);
    var flexRow = /flex/.test(cs.display) && /row/.test(cs.flexDirection);
    var grid = /grid/.test(cs.display) || (/flex/.test(cs.display) && cs.flexWrap !== "nowrap" && flexRow);
    var vis = [];
    node.children.forEach(function (c, i) {
      if (s.kind === "move" && c.key === s.key) return;
      var ce = null;
      for (var j = 0; j < el.children.length; j++) {
        if (el.children[j].getAttribute("data-kv") === c.key) { ce = el.children[j]; break; }
      }
      if (!ce) return;
      var rc = ce.getBoundingClientRect();
      if (rc.width === 0 && rc.height === 0) return;
      vis.push({ i: i, r: rc });
    });
    var px = hit.fx, py = hit.fy;
    var rect = el.getBoundingClientRect();
    if (!vis.length) {
      return { index: node.children.length, empty: true, line: null };
    }
    var idx = node.children.length, before = null, after = null;
    for (var n = 0; n < vis.length; n++) {
      var r = vis[n].r;
      var isBefore;
      if (grid) isBefore = py < r.top || (py <= r.bottom && px < r.left + r.width / 2);
      else if (flexRow) isBefore = px < r.left + r.width / 2;
      else isBefore = py < r.top + r.height / 2;
      if (isBefore) { idx = vis[n].i; before = vis[n]; after = n > 0 ? vis[n - 1] : null; break; }
    }
    if (!before) after = vis[vis.length - 1];
    var line;
    var horizontal = grid || flexRow;
    if (horizontal) {
      var x = before ? before.r.left : after.r.right;
      var ref = before || after;
      line = { x: x, y: ref.r.top, w: 0, h: ref.r.height, vertical: true };
    } else {
      var y = before ? before.r.top : after.r.bottom;
      line = { x: rect.left + 4, y: y, w: Math.max(8, rect.width - 8), h: 0, vertical: false };
    }
    return { index: idx, line: line, empty: false };
  };

  // ---------------- Otomatik kaydırma ----------------
  DragDropManager.prototype._loop = function () {
    var self = this;
    this.raf = requestAnimationFrame(function () {
      if (!self.sess) return;
      self._autoscroll();
      self._loop();
    });
  };

  function scrollableAncestor(el) {
    var w = el.ownerDocument.defaultView;
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = w.getComputedStyle(e);
      if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 2) return e;
    }
    return null;
  }

  DragDropManager.prototype._autoscroll = function () {
    var s = this.sess, h = this.host, f = h.frame();
    var r = f.iframe.getBoundingClientRect();
    // Ana tuval kaydırıcısı
    var cv = h.canvasScroller();
    var cr = cv.getBoundingClientRect();
    if (s.y < cr.top + EDGE && cv.scrollTop > 0) cv.scrollTop -= 10;
    else if (s.y > cr.bottom - EDGE && cv.scrollTop < cv.scrollHeight - cv.clientHeight) cv.scrollTop += 10;
    // İframe içi kaydırıcı
    if (s.x < r.left || s.x > r.right || s.y < r.top || s.y > r.bottom) return;
    var fx = (s.x - r.left) / f.scale, fy = (s.y - r.top) / f.scale;
    var under = f.doc.elementFromPoint(fx, fy);
    var sc = under ? scrollableAncestor(under) : null;
    if (!sc) return;
    var br = sc.getBoundingClientRect();
    var top = br.top * f.scale + r.top, bottom = br.bottom * f.scale + r.top;
    if (s.y < top + EDGE) { sc.scrollTop -= 10; this._update(); }
    else if (s.y > bottom - EDGE) { sc.scrollTop += 10; this._update(); }
  };

  KV.DragDropManager = DragDropManager;
})();
