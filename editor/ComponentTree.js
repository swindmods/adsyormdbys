/*!
 * Kurye Görsel Editör — ComponentTree.js
 * Gerçek hiyerarşik bileşen ağacı paneli (model kökleri -> çocuklar).
 * Seçim, aç/kapat, gizle/göster. Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});
  var R = KV.Registry;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function ComponentTree(container, host) {
    this.el = container;
    this.host = host;
    this.open = {};      // key -> bool (kullanıcının açıp kapattıkları)
    var self = this;
    container.addEventListener("click", function (e) {
      var tg = e.target.closest(".kv-tr-toggle");
      var row = e.target.closest(".kv-tr-row");
      if (!row) return;
      var key = row.getAttribute("data-key");
      if (tg) { self.open[key] = !self.isOpen(key, +row.getAttribute("data-depth")); self.render(); return; }
      if (e.target.closest(".kv-tr-eye")) { host.toggleHidden(key); return; }
      host.select(key, { from: "tree" });
    });
  }

  ComponentTree.prototype.isOpen = function (key, depth) {
    if (key in this.open) return this.open[key];
    return depth < 2;
  };

  ComponentTree.prototype.reveal = function (key) {
    var model = this.host.model();
    var p = model.parentOf(key);
    var changed = false, self = this;
    while (p) { if (!self.open[p.key]) { self.open[p.key] = true; changed = true; } p = model.parentOf(p.key); }
    return changed;
  };

  ComponentTree.prototype.render = function () {
    var model = this.host.model();
    if (!model) { this.el.innerHTML = ""; return; }
    var sel = this.host.selected();
    var self = this, html = [];
    function walk(n, depth) {
      var info = R.TYPES[n.type] || {};
      var hasKids = n.children.length > 0;
      var open = hasKids && self.isOpen(n.key, depth);
      var hidden = n.props && n.props.visibility === "gone";
      var cls = "kv-tr-row" + (n.key === sel ? " sel" : "") + (hidden ? " dim" : "") + (n.flags && n.flags.hiddenNative ? " nhid" : "");
      var badge = "";
      if (n.kind === "custom") badge += '<span class="kv-badge new">yeni</span>';
      if (n.flags && n.flags.dynamic) badge += '<span class="kv-badge dyn">liste</span>';
      if (n.flags && n.flags.item) badge += '<span class="kv-badge dyn">şablon</span>';
      html.push('<div class="' + cls + '" data-key="' + esc(n.key) + '" data-depth="' + depth + '" style="padding-left:' + (6 + depth * 14) + 'px">' +
        '<span class="kv-tr-toggle' + (hasKids ? "" : " empty") + (open ? " open" : "") + '">' + (hasKids ? R.icon("chevron", 14) : "") + '</span>' +
        '<span class="kv-tr-ic">' + R.icon(info.icon || "layers", 16) + '</span>' +
        '<span class="kv-tr-name">' + esc(n.name || n.type) + '</span>' +
        '<span class="kv-tr-type">' + esc(n.type) + '</span>' + badge +
        '<button type="button" class="kv-tr-eye" title="Göster / gizle">' + R.icon(hidden ? "eyeoff" : "eye", 15) + '</button></div>');
      if (open) n.children.forEach(function (c) { walk(c, depth + 1); });
    }
    model.roots.forEach(function (r) { walk(r, 0); });
    var st = this.el.scrollTop;
    this.el.innerHTML = html.join("");
    this.el.scrollTop = st;
  };

  ComponentTree.prototype.scrollToSelected = function () {
    var r = this.el.querySelector(".kv-tr-row.sel");
    if (r && r.scrollIntoView) r.scrollIntoView({ block: "nearest" });
  };

  KV.ComponentTree = ComponentTree;
})();
