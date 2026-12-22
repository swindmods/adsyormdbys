/*!
 * Kurye Görsel Editör — ComponentRegistry.js
 * Bileşen türleri, palet, özellik şeması ve özellik -> CSS dönüşümü.
 *
 * Bu dosya Sketchware Pro kaynak kodundan kopyalanmamıştır. Sketchware Pro'nun
 * kullanıcıya gösterdiği çalışma mantığından (bileşen paleti, tür başına özellik
 * listesi, LinearLayout / match_parent / wrap_content / weight / gravity kavramları)
 * esinlenilmiş, tamamen bağımsız olarak web için yeniden yazılmıştır.
 * Ayrıntı: LICENSE-ATIF.md
 */
(function () {
  "use strict";
  var KV = (window.KV = window.KV || {});

  // ---------------------------------------------------------------
  // Basit SVG simge kümesi (harici bağımlılık yok)
  // ---------------------------------------------------------------
  var ICON_PATHS = {
    close: "M6 6l12 12M18 6L6 18",
    undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
    redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
    save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
    menu: "M12 5v.01M12 12v.01M12 19v.01",
    plus: "M12 5v14M5 12h14",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    copy: "M9 9h11v11H9zM5 15V4h11",
    up: "M12 19V5M6 11l6-6 6 6",
    down: "M12 5v14M6 13l6 6 6-6",
    left: "M19 12H5M11 6l-6 6 6 6",
    right: "M5 12h14M13 6l6 6-6 6",
    parent: "M5 19V9h14M5 9l5-5M5 9l5 5",
    chevron: "M9 6l6 6-6 6",
    chevdown: "M6 9l6 6 6-6",
    layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
    sliders: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
    eyeoff: "M3 3l18 18M10 6.2A9 9 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.8M6.5 7.6C3.9 9.4 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1",
    device: "M7 3h10a1 1 0 011 1v16a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2",
    grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    // bileşen simgeleri
    c_linear_v: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h8",
    c_linear_h: "M4 5h16v14H4zM8 8v8M12 8v8M16 8v8",
    c_relative: "M4 4h16v16H4zM7 7h5v4H7zM13 13h4v4h-4z",
    c_card: "M4 6h16v12H4zM7 10h10M7 14h6",
    c_scroll: "M5 4h12v16H5zM20 7v10M8 8h6M8 12h6",
    c_text: "M5 6h14M12 6v13M9 19h6",
    c_button: "M4 8h16v8H4zM9 12h6",
    c_image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5v.01",
    c_edit: "M4 7h16v10H4zM7 10v4",
    c_check: "M5 5h14v14H5zM8 12l3 3 5-6",
    c_switch: "M3 8h18v8H3zM15 12a2 2 0 100.01 0",
    c_progress: "M3 10h18v4H3zM3 10h10v4H3z",
    c_space: "M4 12h16M4 8v8M20 8v8",
    c_divider: "M3 12h18",
    c_web: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
    c_grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"
  };

  function icon(name, size, cls) {
    var d = ICON_PATHS[name] || ICON_PATHS.layers;
    var s = size || 20;
    return '<svg class="kv-ic' + (cls ? " " + cls : "") + '" width="' + s + '" height="' + s +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  // ---------------------------------------------------------------
  // Bileşen türleri
  // ---------------------------------------------------------------
  // container: çocuk kabul eder. text: metin içeriği taşır.
  var TYPES = {
    LinearLayout: { label: "LinearLayout", container: true, icon: "c_linear_v" },
    RelativeLayout: { label: "RelativeLayout", container: true, icon: "c_relative" },
    GridLayout: { label: "GridLayout", container: true, icon: "c_grid" },
    CardView: { label: "CardView", container: true, icon: "c_card" },
    ScrollView: { label: "ScrollView", container: true, icon: "c_scroll" },
    TextView: { label: "TextView", text: true, icon: "c_text" },
    Button: { label: "Button", text: true, icon: "c_button" },
    ImageView: { label: "ImageView", icon: "c_image" },
    EditText: { label: "EditText", icon: "c_edit" },
    CheckBox: { label: "CheckBox", text: true, icon: "c_check" },
    Switch: { label: "Switch", text: true, icon: "c_switch" },
    ProgressBar: { label: "ProgressBar", icon: "c_progress" },
    Space: { label: "Space", icon: "c_space" },
    Divider: { label: "Divider", icon: "c_divider" },
    WebView: { label: "WebView", icon: "c_web" }
  };

  // Palet (kategoriler). Sketchware'deki gibi iki ayrı LinearLayout (yatay / dikey).
  var PALETTE = [
    {
      id: "layouts", label: "Yerleşimler", items: [
        { id: "linear-v", type: "LinearLayout", label: "LinearLayout ↕", icon: "c_linear_v",
          props: { orientation: "vertical", width: "match_parent", height: "wrap_content", pl: 8, pt: 8, pr: 8, pb: 8 } },
        { id: "linear-h", type: "LinearLayout", label: "LinearLayout ↔", icon: "c_linear_h",
          props: { orientation: "horizontal", width: "match_parent", height: "wrap_content", pl: 8, pt: 8, pr: 8, pb: 8 } },
        { id: "relative", type: "RelativeLayout", label: "RelativeLayout", icon: "c_relative",
          props: { width: "match_parent", height: 120 } },
        { id: "card", type: "CardView", label: "CardView", icon: "c_card",
          props: { width: "match_parent", height: "wrap_content", bg_color: "#ffffff", radius: 14, elevation: 4, pl: 12, pt: 12, pr: 12, pb: 12, orientation: "vertical" } },
        { id: "scroll", type: "ScrollView", label: "ScrollView", icon: "c_scroll",
          props: { width: "match_parent", height: 160, scroll: "vertical" } }
      ]
    },
    {
      id: "widgets", label: "Bileşenler", items: [
        { id: "text", type: "TextView", label: "TextView", icon: "c_text",
          props: { text: "TextView", width: "wrap_content", height: "wrap_content", text_size: 16, text_color: "#1f2937" } },
        { id: "button", type: "Button", label: "Button", icon: "c_button",
          props: { text: "Button", width: "wrap_content", height: "wrap_content", bg_color: "#2b2f3a", text_color: "#ffffff", text_size: 15, font_weight: "600", radius: 10, pl: 16, pt: 10, pr: 16, pb: 10 } },
        { id: "image", type: "ImageView", label: "ImageView", icon: "c_image",
          props: { width: 72, height: 72, scale_type: "cover", radius: 8 } },
        { id: "edit", type: "EditText", label: "EditText", icon: "c_edit",
          props: { hint: "EditText", width: "match_parent", height: "wrap_content", text_size: 15, pl: 12, pt: 10, pr: 12, pb: 10, radius: 8, border_width: 1, border_color: "#cbd5e1" } },
        { id: "checkbox", type: "CheckBox", label: "CheckBox", icon: "c_check",
          props: { text: "CheckBox", width: "wrap_content", height: "wrap_content", text_size: 15 } },
        { id: "switch", type: "Switch", label: "Switch", icon: "c_switch",
          props: { text: "Switch", width: "wrap_content", height: "wrap_content", text_size: 15 } },
        { id: "progress", type: "ProgressBar", label: "ProgressBar", icon: "c_progress",
          props: { width: "match_parent", height: 8, progress: 40, max: 100 } }
      ]
    },
    {
      id: "others", label: "Diğer", items: [
        { id: "space", type: "Space", label: "Space", icon: "c_space", props: { width: "match_parent", height: 16 } },
        { id: "divider", type: "Divider", label: "Divider", icon: "c_divider",
          props: { width: "match_parent", height: 1, bg_color: "#e2e6ec" } },
        { id: "webview", type: "WebView", label: "WebView", icon: "c_web",
          props: { width: "match_parent", height: 180, url: "" } }
      ]
    }
  ];

  function isContainerType(t) { return !!(TYPES[t] && TYPES[t].container); }

  // ---------------------------------------------------------------
  // Özellik tanımları
  //   control: size | number | color | text | select | bool | chips | css | sides
  // ---------------------------------------------------------------
  var OPT = {
    orientation: [["vertical", "Dikey"], ["horizontal", "Yatay"]],
    gx: [["", "—"], ["left", "Sol"], ["center", "Orta"], ["right", "Sağ"], ["fill", "Doldur"]],
    gy: [["", "—"], ["top", "Üst"], ["center", "Orta"], ["bottom", "Alt"], ["fill", "Doldur"]],
    distribute: [["", "—"], ["space-between", "Aralarda"], ["space-around", "Çevresinde"], ["space-evenly", "Eşit"]],
    lg: [["", "—"], ["start", "Başlangıç"], ["center", "Orta"], ["end", "Son"], ["fill", "Doldur"]],
    visibility: [["visible", "Görünür"], ["invisible", "Görünmez (yer tutar)"], ["gone", "Gizli (yer tutmaz)"]],
    weight: [["", "Normal"], ["100", "100"], ["300", "300"], ["400", "400"], ["500", "500"], ["600", "600"], ["700", "Kalın"], ["800", "800"], ["900", "900"]],
    fstyle: [["", "Normal"], ["italic", "İtalik"]],
    talign: [["", "—"], ["left", "Sol"], ["center", "Orta"], ["right", "Sağ"], ["justify", "İki yana"]],
    family: [["", "Varsayılan"], ["sans-serif", "Sans"], ["serif", "Serif"], ["monospace", "Mono"], ["cursive", "El yazısı"]],
    ttransform: [["", "—"], ["uppercase", "BÜYÜK"], ["lowercase", "küçük"], ["capitalize", "Başlık"]],
    tdeco: [["", "—"], ["underline", "Altı çizili"], ["line-through", "Üstü çizili"]],
    wspace: [["", "—"], ["nowrap", "Tek satır"], ["normal", "Normal"], ["pre-wrap", "Satır sonlarını koru"]],
    scale: [["", "—"], ["cover", "Kırp (cover)"], ["contain", "Sığdır (contain)"], ["fill", "Doldur (fill)"], ["none", "Orijinal"]],
    bstyle: [["solid", "Düz"], ["dashed", "Kesikli"], ["dotted", "Noktalı"]],
    overflow: [["", "—"], ["visible", "Görünür"], ["hidden", "Kırp"], ["auto", "Kaydır (otomatik)"], ["scroll", "Kaydır"]],
    scroll: [["vertical", "Dikey"], ["horizontal", "Yatay"]],
    rel: [["parentTop", "Üst"], ["parentBottom", "Alt"], ["parentStart", "Sol"], ["parentEnd", "Sağ"], ["centerH", "Yatay orta"], ["centerV", "Dikey orta"]]
  };

  var P = {}; // id -> def
  function def(id, d) { d.id = id; P[id] = d; }

  def("name", { label: "Ad (ağaçta görünür)", group: "general", control: "text", meta: true });
  def("width", { label: "Genişlik (width)", group: "size", control: "size" });
  def("height", { label: "Yükseklik (height)", group: "size", control: "size" });
  def("weight", { label: "Ağırlık (weight)", group: "size", control: "number", min: 0, step: 1, flexOnly: true });
  def("orientation", { label: "Yön (orientation)", group: "layout", control: "select", options: OPT.orientation, only: ["LinearLayout", "CardView"] });
  def("scroll", { label: "Kaydırma yönü", group: "layout", control: "select", options: OPT.scroll, only: ["ScrollView"] });
  def("gravity_x", { label: "Hizalama yatay (gravity)", group: "layout", control: "select", options: OPT.gx, container: true });
  def("gravity_y", { label: "Hizalama dikey (gravity)", group: "layout", control: "select", options: OPT.gy, container: true });
  def("distribute", { label: "Dağıtım", group: "layout", control: "select", options: OPT.distribute, container: true });
  def("gap", { label: "Çocuklar arası boşluk (gap)", group: "layout", control: "number", min: 0, step: 1, container: true });
  def("layout_gravity", { label: "Üst kapsayıcıda hizalama (layout_gravity)", group: "layout", control: "select", options: OPT.lg, child: true });
  def("rel", { label: "RelativeLayout konumu", group: "layout", control: "chips", options: OPT.rel, relChild: true });

  def("margin", { label: "Dış boşluk (margin)", group: "spacing", control: "sides", keys: ["ml", "mt", "mr", "mb"] });
  def("padding", { label: "İç boşluk (padding)", group: "spacing", control: "sides", keys: ["pl", "pt", "pr", "pb"] });

  def("bg_color", { label: "Arka plan rengi", group: "bg", control: "color" });
  def("bg_image", { label: "Arka plan görseli / gradient", group: "bg", control: "text", placeholder: "url(...) veya linear-gradient(...)" });
  def("radius", { label: "Köşe yarıçapı (radius)", group: "bg", control: "number", min: 0, step: 1 });
  def("border_width", { label: "Kenarlık kalınlığı", group: "bg", control: "number", min: 0, step: 1 });
  def("border_color", { label: "Kenarlık rengi", group: "bg", control: "color" });
  def("border_style", { label: "Kenarlık stili", group: "bg", control: "select", options: OPT.bstyle });
  def("elevation", { label: "Yükseklik / gölge (elevation)", group: "bg", control: "number", min: 0, max: 40, step: 1 });

  def("text", { label: "Metin (text)", group: "text", control: "text", content: true, textOnly: true });
  def("hint", { label: "İpucu (hint)", group: "text", control: "text", content: true, only: ["EditText"] });
  def("text_size", { label: "Yazı boyutu (textSize)", group: "text", control: "number", min: 6, max: 96, step: 1 });
  def("text_color", { label: "Yazı rengi (textColor)", group: "text", control: "color" });
  def("font_weight", { label: "Kalınlık", group: "text", control: "select", options: OPT.weight });
  def("font_style", { label: "Stil", group: "text", control: "select", options: OPT.fstyle });
  def("text_align", { label: "Metin hizası", group: "text", control: "select", options: OPT.talign });
  def("font_family", { label: "Yazı tipi", group: "text", control: "select", options: OPT.family });
  def("line_height", { label: "Satır yüksekliği (çarpan)", group: "text", control: "number", min: 0.8, max: 3, step: 0.1 });
  def("letter_spacing", { label: "Harf aralığı", group: "text", control: "number", min: -2, max: 20, step: 0.1 });
  def("text_transform", { label: "Büyük/küçük harf", group: "text", control: "select", options: OPT.ttransform });
  def("text_decoration", { label: "Çizgi", group: "text", control: "select", options: OPT.tdeco });
  def("white_space", { label: "Satır sonu", group: "text", control: "select", options: OPT.wspace });
  def("max_lines", { label: "En fazla satır (maxLines)", group: "text", control: "number", min: 0, step: 1 });

  def("img_src", { label: "Görsel adresi (src)", group: "image", control: "text", content: true, only: ["ImageView"], placeholder: "images/ornek.png veya https://..." });
  def("scale_type", { label: "Ölçek (scaleType)", group: "image", control: "select", options: OPT.scale, only: ["ImageView"] });
  def("checked", { label: "İşaretli (checked)", group: "state", control: "bool", content: true, only: ["CheckBox", "Switch"] });
  def("progress", { label: "İlerleme (progress)", group: "state", control: "number", min: 0, step: 1, content: true, only: ["ProgressBar"] });
  def("max", { label: "En büyük değer (max)", group: "state", control: "number", min: 1, step: 1, content: true, only: ["ProgressBar"] });
  def("url", { label: "Adres (url, https://)", group: "state", control: "text", content: true, only: ["WebView"], placeholder: "https://..." });

  def("visibility", { label: "Görünürlük (visibility)", group: "view", control: "select", options: OPT.visibility });
  def("alpha", { label: "Saydamlık (alpha 0-1)", group: "view", control: "number", min: 0, max: 1, step: 0.05 });
  def("rotation", { label: "Döndürme (derece)", group: "view", control: "number", min: -360, max: 360, step: 1 });
  def("overflow", { label: "Taşma (overflow)", group: "view", control: "select", options: OPT.overflow });
  def("z_index", { label: "Katman sırası (z-index)", group: "view", control: "number", step: 1 });
  def("css", { label: "Özel CSS (a:b; c:d)", group: "advanced", control: "css", placeholder: "ör. letter-spacing:.5px; filter:blur(1px)" });

  var GROUPS = [
    ["general", "Genel"], ["size", "Boyut"], ["layout", "Yerleşim"], ["spacing", "Boşluklar"],
    ["bg", "Arka plan ve kenarlık"], ["text", "Yazı"], ["image", "Görsel"], ["state", "Durum"],
    ["view", "Görünüm"], ["advanced", "Gelişmiş"]
  ];

  // CSS üretiminde işlenme sırası (sonrakiler öncekini ezer)
  var CSS_ORDER = [
    "orientation", "scroll", "width", "height", "weight", "gravity_x", "gravity_y", "distribute", "gap",
    "layout_gravity", "rel",
    "bg_color", "bg_image", "radius", "border_width", "border_style", "border_color", "elevation",
    "text_size", "text_color", "font_weight", "font_style", "text_align", "font_family", "line_height",
    "letter_spacing", "text_transform", "text_decoration", "white_space", "max_lines", "scale_type",
    "visibility", "alpha", "overflow", "z_index", "rotation", "padding", "margin", "css"
  ];

  // ---------------------------------------------------------------
  // Yardımcılar
  // ---------------------------------------------------------------
  function num(v) {
    if (v === "" || v == null) return null;
    var n = typeof v === "number" ? v : parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function px(v) { var n = num(v); return n == null ? null : (Math.round(n * 100) / 100) + "px"; }

  var DANGEROUS = /(@import|expression\s*\(|behavior\s*:|javascript:|vbscript:|<\/?script|-moz-binding|[{}<>]|url\(\s*['"]?\s*(javascript|data:text\/html))/i;

  function parseCssDecls(text) {
    var out = [];
    String(text || "").split(";").forEach(function (part) {
      var i = part.indexOf(":");
      if (i < 1) return;
      var k = part.slice(0, i).trim().toLowerCase();
      var v = part.slice(i + 1).trim().replace(/!important\s*$/i, "").trim();
      if (!/^-?[a-z][a-z0-9-]*$/.test(k) || !v) return;
      if (DANGEROUS.test(v) || /^(position)$/.test(k) && /fixed/.test(v)) return;
      out.push([k, v]);
    });
    return out;
  }

  // Üst kapsayıcının yerleşim bağlamı
  // ctx = { flex: bool, dir: 'row'|'column' }
  function selfDir(node) {
    var o = node.props && node.props.orientation;
    if (o === "horizontal") return "row";
    if (o === "vertical") return "column";
    var n = node.native || {};
    return n.orientation || "column";
  }
  function selfIsFlex(node) {
    if (node.props && node.props.orientation) return true;
    return !!(node.native && node.native.flex);
  }
  function parentCtx(parent) {
    if (!parent) return { flex: false, dir: "column", rel: false };
    return {
      flex: selfIsFlex(parent) || (parent.props && (parent.props.gravity_x || parent.props.gravity_y || parent.props.distribute)) ? true : false,
      dir: selfDir(parent),
      rel: parent.type === "RelativeLayout"
    };
  }

  var GMAP_MAIN = { left: "flex-start", top: "flex-start", center: "center", right: "flex-end", bottom: "flex-end", fill: "space-between" };
  var GMAP_CROSS = { left: "flex-start", top: "flex-start", center: "center", right: "flex-end", bottom: "flex-end", fill: "stretch" };

  // prop -> css bildirimleri. out: düz nesne. node: model düğümü. pc: üst bağlam.
  function cssFor(id, v, node, pc, out) {
    var n;
    switch (id) {
      case "orientation":
        out["display"] = "flex";
        out["flex-direction"] = v === "horizontal" ? "row" : "column";
        break;
      case "scroll":
        if (v === "horizontal") { out["overflow-x"] = "auto"; out["overflow-y"] = "hidden"; }
        else { out["overflow-y"] = "auto"; out["overflow-x"] = "hidden"; }
        break;
      case "width":
      case "height": {
        var isW = id === "width";
        var main = pc.flex && ((isW && pc.dir === "row") || (!isW && pc.dir === "column"));
        var dim = isW ? "width" : "height";
        if (v === "match_parent") {
          if (main) {
            out["flex"] = "1 1 0%";
            out[isW ? "min-width" : "min-height"] = "0";
          } else {
            out[dim] = "100%";
            out["box-sizing"] = "border-box";
            if (pc.flex) out["align-self"] = "stretch";
          }
        } else if (v === "wrap_content") {
          out[dim] = isW ? "fit-content" : "auto";
          if (main) out["flex"] = "0 0 auto";
        } else if ((n = num(v)) != null) {
          out[dim] = n + "px";
          out["box-sizing"] = "border-box";
          if (main) out["flex"] = "0 0 auto";
        }
        break;
      }
      case "weight":
        if ((n = num(v)) != null && n > 0 && pc.flex) {
          out["flex"] = n + " 1 0%";
          out[pc.dir === "row" ? "min-width" : "min-height"] = "0";
        }
        break;
      case "gravity_x":
      case "gravity_y": {
        if (!v) break;
        out["display"] = "flex";
        var dir = selfDir(node);
        if (!out["flex-direction"]) out["flex-direction"] = dir;
        var horiz = id === "gravity_x";
        var isMain = (dir === "row") === horiz;
        if (isMain) out["justify-content"] = GMAP_MAIN[v];
        else out["align-items"] = GMAP_CROSS[v];
        break;
      }
      case "distribute":
        if (v) { out["display"] = "flex"; if (!out["flex-direction"]) out["flex-direction"] = selfDir(node); out["justify-content"] = v; }
        break;
      case "gap":
        if ((n = num(v)) != null) { out["display"] = "flex"; if (!out["flex-direction"]) out["flex-direction"] = selfDir(node); out["gap"] = n + "px"; }
        break;
      case "layout_gravity":
        if (!v) break;
        if (pc.flex) {
          out["align-self"] = { start: "flex-start", center: "center", end: "flex-end", fill: "stretch" }[v];
        } else {
          out["margin-left"] = v === "start" ? "0" : "auto";
          out["margin-right"] = v === "end" ? "0" : "auto";
          if (v === "fill") { out["margin-left"] = "0"; out["margin-right"] = "0"; out["width"] = "100%"; }
        }
        break;
      case "rel":
        if (pc.rel && v && v.length) {
          out["position"] = "absolute";
          var tx = [];
          v.forEach(function (r) {
            if (r === "parentTop") out["top"] = "0";
            else if (r === "parentBottom") out["bottom"] = "0";
            else if (r === "parentStart") out["left"] = "0";
            else if (r === "parentEnd") out["right"] = "0";
            else if (r === "centerH") { out["left"] = "50%"; tx.push("translateX(-50%)"); }
            else if (r === "centerV") { out["top"] = "50%"; tx.push("translateY(-50%)"); }
          });
          if (tx.length) out["--kv-tx"] = tx.join(" ");
        }
        break;
      case "bg_color": if (v) out["background-color"] = v; break;
      case "bg_image":
        if (v && !DANGEROUS.test(v)) {
          out["background-image"] = /^(url|linear-gradient|radial-gradient|conic-gradient)\(/i.test(v) ? v : "url('" + String(v).replace(/'/g, "%27") + "')";
          out["background-size"] = "cover";
          out["background-position"] = "center";
        }
        break;
      case "radius":
        if ((n = num(v)) != null) {
          out["border-radius"] = n + "px";
          if (node.type === "CardView" || node.type === "ImageView" || node.type === "ScrollView") out["overflow"] = "hidden";
        }
        break;
      case "border_width":
        if ((n = num(v)) != null) { out["border-width"] = n + "px"; out["border-style"] = out["border-style"] || "solid"; }
        break;
      case "border_style": if (v) out["border-style"] = v; break;
      case "border_color": if (v) out["border-color"] = v; break;
      case "elevation":
        if ((n = num(v)) != null) {
          out["box-shadow"] = n <= 0 ? "none" :
            "0 " + (n * 0.5) + "px " + (n * 2) + "px rgba(16,24,40," + Math.min(0.38, 0.06 + n * 0.012).toFixed(3) + ")";
        }
        break;
      case "text_size": if ((n = num(v)) != null) out["font-size"] = n + "px"; break;
      case "text_color": if (v) out["color"] = v; break;
      case "font_weight": if (v) out["font-weight"] = v; break;
      case "font_style": if (v) out["font-style"] = v; break;
      case "text_align": if (v) out["text-align"] = v; break;
      case "font_family": if (v) out["font-family"] = v; break;
      case "line_height": if ((n = num(v)) != null) out["line-height"] = String(n); break;
      case "letter_spacing": if ((n = num(v)) != null) out["letter-spacing"] = n + "px"; break;
      case "text_transform": if (v) out["text-transform"] = v; break;
      case "text_decoration": if (v) out["text-decoration"] = v; break;
      case "white_space": if (v) out["white-space"] = v; break;
      case "max_lines":
        if ((n = num(v)) != null && n > 0) {
          out["display"] = "-webkit-box"; out["-webkit-line-clamp"] = String(n);
          out["-webkit-box-orient"] = "vertical"; out["overflow"] = "hidden";
        }
        break;
      case "scale_type": if (v) out["object-fit"] = v; break;
      case "visibility":
        if (v === "gone") out["display"] = "none";
        else if (v === "invisible") out["visibility"] = "hidden";
        break;
      case "alpha": if ((n = num(v)) != null) out["opacity"] = String(n); break;
      case "overflow": if (v) out["overflow"] = v; break;
      case "z_index": if ((n = num(v)) != null) { out["z-index"] = String(n); if (!out["position"]) out["position"] = "relative"; } break;
      case "rotation": if ((n = num(v)) != null && n !== 0) out["--kv-rot"] = "rotate(" + n + "deg)"; break;
      case "padding":
      case "margin": break; // yanlar ayrı ele alınır
      case "css":
        parseCssDecls(v).forEach(function (kv) { out[kv[0]] = kv[1]; });
        break;
    }
  }

  // Bir düğümün tüm CSS bildirimlerini üretir. Sonuç: { prop: value }
  function buildDecls(node, parent) {
    var props = node.props || {};
    var out = {};
    var pc = parentCtx(parent);
    CSS_ORDER.forEach(function (id) {
      if (id === "padding") {
        ["pl", "pt", "pr", "pb"].forEach(function (k, i) {
          var s = px(props[k]);
          if (s != null) out["padding-" + ["left", "top", "right", "bottom"][i]] = s;
        });
        return;
      }
      if (id === "margin") {
        ["ml", "mt", "mr", "mb"].forEach(function (k, i) {
          var s = px(props[k]);
          if (s != null) out["margin-" + ["left", "top", "right", "bottom"][i]] = s;
        });
        return;
      }
      var v = props[id];
      if (v === undefined || v === null || v === "") return;
      cssFor(id, v, node, pc, out);
    });
    // transform birleştirme
    var tr = [];
    if (out["--kv-tx"]) tr.push(out["--kv-tx"]);
    if (out["--kv-rot"]) tr.push(out["--kv-rot"]);
    delete out["--kv-tx"]; delete out["--kv-rot"];
    if (tr.length) out["transform"] = tr.join(" ");
    return out;
  }

  // ---------------------------------------------------------------
  // Düğüm için hangi alanlar gösterilir?
  // ---------------------------------------------------------------
  function canEditText(node) {
    if (!node) return false;
    if (node.kind === "custom") {
      var tt = TYPES[node.type] || {};
      return !!(tt.text || (node.cloneOf && node.native && node.native.leafText));
    }
    var f = node.flags || {};
    return !!(node.native && node.native.leafText && !f.hasId && !f.inItem);
  }

  function fieldsFor(node, parent) {
    var t = TYPES[node.type] || {};
    var groups = {};
    var list = [];
    Object.keys(P).forEach(function (id) {
      var d = P[id];
      if (d.only && d.only.indexOf(node.type) < 0) return;
      if (d.textOnly && !(t.text || canEditText(node))) return;
      if (id === "text" && !canEditText(node)) return;
      if (d.container && !(t.container || (node.children && node.children.length))) return;
      if (d.child && !parent) return;
      if (d.relChild && !(parent && parent.type === "RelativeLayout")) return;
      if (d.flexOnly && !(parentCtx(parent).flex)) return;
      if (id === "orientation" && !(t.container || selfIsFlex(node))) {
        if (node.type !== "LinearLayout" && node.type !== "CardView") return;
      }
      (groups[d.group] = groups[d.group] || []).push(d);
    });
    GROUPS.forEach(function (g) {
      if (groups[g[0]] && groups[g[0]].length) list.push({ id: g[0], label: g[1], fields: groups[g[0]] });
    });
    return list;
  }

  // ---------------------------------------------------------------
  // Yeni (özel) bileşen düğümü verisi
  // ---------------------------------------------------------------
  var uidSeq = 0;
  function newKey() {
    uidSeq += 1;
    return "c:" + Date.now().toString(36) + uidSeq.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  function createNodeData(paletteId) {
    var item = null;
    PALETTE.forEach(function (c) { c.items.forEach(function (it) { if (it.id === paletteId) item = it; }); });
    if (!item) return null;
    return {
      key: newKey(), kind: "custom", type: item.type, name: item.label.replace(/ [↕↔]$/, ""),
      props: JSON.parse(JSON.stringify(item.props || {})), children: [], flags: {}, native: null
    };
  }

  KV.Registry = {
    icon: icon, TYPES: TYPES, PALETTE: PALETTE, GROUPS: GROUPS, PROPS: P, CSS_ORDER: CSS_ORDER,
    isContainerType: isContainerType, fieldsFor: fieldsFor, buildDecls: buildDecls,
    parseCssDecls: parseCssDecls, createNodeData: createNodeData, newKey: newKey,
    canEditText: canEditText, parentCtx: parentCtx, selfDir: selfDir, selfIsFlex: selfIsFlex, DANGEROUS: DANGEROUS
  };
})();
