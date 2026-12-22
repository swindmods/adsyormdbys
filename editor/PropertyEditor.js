/*!
 * Kurye Görsel Editör — PropertyEditor.js
 * Seçili bileşenin özellik denetçisi. Alanlar bileşen TÜRÜNE göre dinamik
 * üretilir (ComponentRegistry.fieldsFor). Her değişiklik anında tuvale uygulanır.
 * Bkz. LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});
  var R = KV.Registry;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function toHex(c) {
    if (!c) return "";
    var m = String(c).match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/);
    if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : (/^#[0-9a-f]{3}$/i.test(c) ? "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : "");
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return "";
    function h(n) { n = parseInt(n, 10); return (n < 16 ? "0" : "") + n.toString(16); }
    return "#" + h(m[1]) + h(m[2]) + h(m[3]);
  }

  function PropertyEditor(container, host) {
    this.el = container;
    this.host = host;
    this.key = null;
    this.groupOpen = { general: true, size: true, layout: true, spacing: true, text: true };
    var self = this;
    container.addEventListener("input", function (e) { self._onInput(e); });
    container.addEventListener("change", function (e) { self._onInput(e, true); });
    container.addEventListener("click", function (e) { self._onClick(e); });
  }

  // Seçili öğenin hesaplanmış (gerçek) değerlerinden ipuçları
  PropertyEditor.prototype._computed = function (id) {
    var el = this.host.elementFor(this.key);
    if (!el) return "";
    var w = el.ownerDocument.defaultView, cs = w.getComputedStyle(el), r = el.getBoundingClientRect();
    var px = function (v) { var n = parseFloat(v); return isFinite(n) ? String(Math.round(n * 10) / 10) : ""; };
    switch (id) {
      case "width": return String(Math.round(r.width));
      case "height": return String(Math.round(r.height));
      case "pl": return px(cs.paddingLeft); case "pt": return px(cs.paddingTop);
      case "pr": return px(cs.paddingRight); case "pb": return px(cs.paddingBottom);
      case "ml": return px(cs.marginLeft); case "mt": return px(cs.marginTop);
      case "mr": return px(cs.marginRight); case "mb": return px(cs.marginBottom);
      case "text_size": return px(cs.fontSize);
      case "radius": return px(cs.borderTopLeftRadius);
      case "border_width": return px(cs.borderTopWidth);
      case "alpha": return cs.opacity;
      case "gap": return px(cs.rowGap === "normal" ? "0" : cs.rowGap);
      case "line_height": var lh = parseFloat(cs.lineHeight), fs = parseFloat(cs.fontSize); return lh && fs ? String(Math.round(lh / fs * 10) / 10) : "";
      case "letter_spacing": return px(cs.letterSpacing === "normal" ? "0" : cs.letterSpacing);
      case "bg_color": return toHex(cs.backgroundColor);
      case "text_color": return toHex(cs.color);
      case "border_color": return toHex(cs.borderTopColor);
      case "font_weight": return cs.fontWeight;
      case "text": return el.children.length ? "" : (el.textContent || "").trim();
      case "hint": return el.getAttribute("placeholder") || "";
    }
    return "";
  };

  PropertyEditor.prototype.show = function (key) {
    this.key = key;
    var model = this.host.model();
    var node = key && model ? model.find(key) : null;
    if (!node) {
      this.el.innerHTML = '<div class="kv-empty">Düzenlemek için tuvalden veya ağaçtan bir bileşen seçin.</div>';
      return;
    }
    var parent = model.parentOf(key);
    var groups = R.fieldsFor(node, parent);
    var info = R.TYPES[node.type] || {};
    var self = this;
    var h = [];
    h.push('<div class="kv-pe-head"><span class="kv-pe-ic">' + R.icon(info.icon || "layers", 22) + '</span><div><div class="kv-pe-type">' + esc(node.type) +
      (node.kind === "custom" ? ' <span class="kv-badge new">yeni</span>' : "") + '</div><div class="kv-pe-key">' + esc(node.key.length > 38 ? "…" + node.key.slice(-36) : node.key) + "</div></div></div>");
    if (node.kind === "native") h.push('<div class="kv-note">Uygulamaya ait bileşen: silinmez, gizlenebilir. İşlevleri korunur.' +
      (node.flags && node.flags.inItem ? " Kart şablonu: değişiklik tüm kartlara uygulanır." : "") + "</div>");
    groups.forEach(function (g) {
      var open = self.groupOpen[g.id] !== false && (g.id in self.groupOpen ? self.groupOpen[g.id] : false);
      h.push('<section class="kv-grp' + (open ? " open" : "") + '" data-grp="' + g.id + '"><button type="button" class="kv-grp-h">' + esc(g.label) + R.icon("chevdown", 16) + '</button><div class="kv-grp-b">');
      g.fields.forEach(function (f) { h.push(self._field(f, node)); });
      h.push("</div></section>");
    });
    this.el.innerHTML = h.join("");
  };

  PropertyEditor.prototype._val = function (node, id) {
    return id === "name" ? node.name : node.props[id];
  };

  PropertyEditor.prototype._field = function (f, node) {
    var id = f.id, v = this._val(node, id), lab = '<label class="kv-lab">' + esc(f.label) + "</label>";
    var clr = '<button type="button" class="kv-clr" title="Yerel değere dön" data-clr="' + id + '">×</button>';
    var set = v !== undefined && v !== null && v !== "";
    switch (f.control) {
      case "size": {
        var ph = this._computed(id);
        var dp = typeof v === "number";
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><div class="kv-seg">' +
          '<button type="button" data-size="match_parent" class="' + (v === "match_parent" ? "on" : "") + '">Eşleş</button>' +
          '<button type="button" data-size="wrap_content" class="' + (v === "wrap_content" ? "on" : "") + '">İçerik</button>' +
          '<button type="button" data-size="dp" class="' + (dp ? "on" : "") + '">dp</button></div>' +
          '<input type="number" inputmode="decimal" class="kv-in kv-dp" data-dp="' + id + '" placeholder="' + esc(ph) + '" value="' + (dp ? v : "") + '">' + clr + "</div></div>";
      }
      case "number":
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><input type="number" inputmode="decimal" class="kv-in" data-num="' + id + '" step="' + (f.step || 1) + '"' +
          (f.min != null ? ' min="' + f.min + '"' : "") + (f.max != null ? ' max="' + f.max + '"' : "") + ' placeholder="' + esc(this._computed(id)) + '" value="' + (set ? esc(v) : "") + '">' + clr + "</div></div>";
      case "color": {
        var shown = toHex(v) || toHex(this._computed(id)) || "#000000";
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><input type="color" class="kv-color" data-color="' + id + '" value="' + shown + '">' +
          '<input type="text" class="kv-in" data-colortext="' + id + '" placeholder="' + esc(this._computed(id) || "otomatik") + '" value="' + (set ? esc(v) : "") + '">' + clr + "</div></div>";
      }
      case "select": {
        var cur = set ? String(v) : "";
        var opts = f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("");
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><select class="kv-in" data-sel="' + id + '">' + opts + "</select>" + clr + "</div></div>";
      }
      case "bool":
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><label class="kv-sw"><input type="checkbox" data-bool="' + id + '"' + (v ? " checked" : "") + '><span></span></label>' + clr + "</div></div>";
      case "text":
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-row"><input type="text" class="kv-in" data-txt="' + id + '" placeholder="' + esc(f.placeholder || this._computed(id)) + '" value="' + esc(set ? v : (id === "name" ? node.name : "")) + '">' + (id === "name" ? "" : clr) + "</div></div>";
      case "css":
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<textarea class="kv-in kv-ta" data-txt="' + id + '" rows="3" placeholder="' + esc(f.placeholder || "") + '">' + esc(set ? v : "") + "</textarea></div>";
      case "chips": {
        var arr = Array.isArray(v) ? v : [];
        return '<div class="kv-f' + (set ? " set" : "") + '" data-prop="' + id + '">' + lab + '<div class="kv-chips">' + f.options.map(function (o) {
          return '<button type="button" data-chip="' + id + '" data-v="' + o[0] + '" class="' + (arr.indexOf(o[0]) >= 0 ? "on" : "") + '">' + esc(o[1]) + "</button>";
        }).join("") + "</div></div>";
      }
      case "sides": {
        var self = this;
        var names = ["Sol", "Üst", "Sağ", "Alt"];
        return '<div class="kv-f" data-prop="' + id + '">' + lab + '<div class="kv-sides">' + f.keys.map(function (k, i) {
          var cv = node.props[k];
          return '<label><span>' + names[i] + '</span><input type="number" inputmode="decimal" class="kv-in" data-side="' + k + '" placeholder="' + esc(self._computed(k)) + '" value="' + (cv !== undefined ? cv : "") + '"></label>';
        }).join("") + '</div><div class="kv-row"><input type="number" inputmode="decimal" class="kv-in" data-all="' + id + '" placeholder="Hepsi"><button type="button" class="kv-clr" data-clr-sides="' + id + '" title="Yerel değerlere dön">×</button></div></div>';
      }
    }
    return "";
  };

  PropertyEditor.prototype._apply = function (changes) {
    if (!this.key) return;
    this.host.applyChanges(this.key, changes);
  };

  function numOrUndef(s) { if (s === "" || s == null) return undefined; var n = parseFloat(s); return isFinite(n) ? n : undefined; }

  PropertyEditor.prototype._onInput = function (e, isChange) {
    var t = e.target, ch = {}, a;
    if ((a = t.getAttribute("data-dp"))) { ch[a] = numOrUndef(t.value); this._apply(ch); this._markSize(a, t.value === "" ? null : "dp"); return; }
    if ((a = t.getAttribute("data-num"))) { ch[a] = numOrUndef(t.value); this._apply(ch); this._markSet(t); return; }
    if ((a = t.getAttribute("data-color"))) {
      ch[a] = t.value; this._apply(ch);
      var tx = this.el.querySelector('[data-colortext="' + a + '"]'); if (tx) tx.value = t.value; this._markSet(t); return;
    }
    if ((a = t.getAttribute("data-colortext"))) {
      var v = t.value.trim(); ch[a] = v || undefined; this._apply(ch);
      var hx = toHex(v), c = this.el.querySelector('[data-color="' + a + '"]'); if (hx && c) c.value = hx; this._markSet(t); return;
    }
    if ((a = t.getAttribute("data-sel"))) {
      var sv = t.value; if (a === "orientation" || a === "scroll") ch[a] = sv; else ch[a] = sv || undefined;
      this._apply(ch); this._markSet(t, sv !== ""); return;
    }
    if ((a = t.getAttribute("data-bool"))) { ch[a] = t.checked ? true : undefined; this._apply(ch); return; }
    if ((a = t.getAttribute("data-txt"))) {
      if (a === "name") ch.name = t.value || undefined;
      else ch[a] = t.tagName === "TEXTAREA" || a !== "text" ? (t.value || undefined) : t.value;
      this._apply(ch); this._markSet(t); return;
    }
    if ((a = t.getAttribute("data-side"))) { ch[a] = numOrUndef(t.value); this._apply(ch); return; }
    if ((a = t.getAttribute("data-all"))) {
      var g = R.PROPS[a], n = numOrUndef(t.value);
      g.keys.forEach(function (k) { ch[k] = n; });
      this._apply(ch);
      var self = this;
      g.keys.forEach(function (k) { var inp = self.el.querySelector('[data-side="' + k + '"]'); if (inp) inp.value = n === undefined ? "" : n; });
    }
  };

  PropertyEditor.prototype._markSet = function (t, on) {
    var f = t.closest(".kv-f"); if (!f) return;
    var any = on !== undefined ? on : (t.value !== "");
    f.classList.toggle("set", !!any);
  };
  PropertyEditor.prototype._markSize = function (id, state) {
    var f = this.el.querySelector('.kv-f[data-prop="' + id + '"]'); if (!f) return;
    f.querySelectorAll("[data-size]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-size") === state); });
    f.classList.toggle("set", !!state);
  };

  PropertyEditor.prototype._onClick = function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    var self = this, ch = {}, a;
    var gh = t.closest(".kv-grp-h");
    if (gh) { var sec = gh.parentNode, id = sec.getAttribute("data-grp"); var o = !sec.classList.contains("open"); sec.classList.toggle("open", o); this.groupOpen[id] = o; return; }
    if ((a = t.getAttribute("data-size"))) {
      var prop = t.closest(".kv-f").getAttribute("data-prop");
      var inp = t.closest(".kv-f").querySelector(".kv-dp");
      if (a === "dp") {
        var cur = numOrUndef(inp.value);
        if (cur === undefined) cur = parseFloat(inp.getAttribute("placeholder")) || 100;
        inp.value = cur; ch[prop] = cur; this._apply(ch); this._markSize(prop, "dp"); inp.focus();
      } else { inp.value = ""; ch[prop] = a; this._apply(ch); this._markSize(prop, a); }
      return;
    }
    if ((a = t.getAttribute("data-clr"))) { ch[a] = undefined; this._apply(ch); this.show(this.key); return; }
    if ((a = t.getAttribute("data-clr-sides"))) {
      R.PROPS[a].keys.forEach(function (k) { ch[k] = undefined; }); this._apply(ch); this.show(this.key); return;
    }
    if ((a = t.getAttribute("data-chip"))) {
      var node = this.host.model().find(this.key), arr = (node.props[a] || []).slice(), v = t.getAttribute("data-v");
      var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v);
      ch[a] = arr.length ? arr : undefined; this._apply(ch); t.classList.toggle("on"); return;
    }
  };

  KV.PropertyEditor = PropertyEditor;
})();
