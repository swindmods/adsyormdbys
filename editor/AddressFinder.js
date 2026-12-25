/*
 * AddressFinder — koordinatsız siparişin yerini adres satırından bulur.
 *  1) Adresi parçalar: mahalle, sokak/cadde, bina no, işletme ya da bina adı.
 *  2) Google Geocoding (sokak + no) ve Google Places (işletme, bina adı) ile arar.
 *  3) Dükkândan 9 km'den uzak sonuçları yok sayar.
 *  4) Tek ve net sonuç varsa kullanır; birden fazla olasılık varsa kuryeye sorar.
 * Google sonuçları yalnızca uygulama açıkken bellekte durur, kaydedilmez.
 * Kuryenin haritadan elle işaretlediği yerler telefonda saklanır.
 */
(function () {
  "use strict";
  var CFG = {
    googleKey: "AIzaSyC0XcCpZSb4dYt5wJowwt3WBx5CI0yllZk",
    shop: [39.491511, 39.753373],      // dükkân [boylam, enlem]
    city: "Erzincan",
    radius: 9000,                      // metre, kuş uçuşu
    // "Şok Market Kızılay Mah." gibi yazımda işletmeyi mahalleden ayırmak için
    quarters: "Akyazı Fatih,Akyazı Yunus Emre,Akşemsettin,Arslanlı,Atatürk,Bahçelievler,Barbaros,Başbağlar,Cumhuriyet,Çarşı,Çukurkuyu Bozyazı,Çukurkuyu Hancı,Demirkent,Ergenekon,Ersevenler,Fatih,Gazi,Gölcük,Gülabibey,Halitpaşa,Hocabey,İnönü,İzzetpaşa,Karaağaç,Kavakyolu Akşemsettin,Kavakyolu Hamidiye,Kavakyolu Terzibaba,Kızılay,Mahmutlu,Menderes,Mengüceli,Mimar Sinan,Taksim,Ulalar Atatürk,Ulalar Barış,Ulalar Cemal Gürsel,Ulalar Cumhuriyet,Ulalar Üçkonak,Ulalar İnönü,Yalnızbağ Hürrempalangası,Yalnızbağ Yeni,Yavuz Selim,Yenidoğan,Yenimahalle,Yoğurtlu Sancak,Yunus Emre".split(","),
    // Sonuna "cadde" yazılmadan da kullanılan ana yollar: "ordu çiğköftem", "halitpaşa 17"
    mains: ["Ordu Caddesi", "13 Şubat Caddesi", "Halit Paşa Caddesi", "Ali Kemali Caddesi", "Osman Pelen Caddesi", "Ali Ekber Çiçek Caddesi", "Fevzi Paşa Caddesi", "Recep Tayyip Erdoğan Bulvarı"]
  };
  var PINS = "kv_address_pins_v1";

  // ------------------------------------------------------------------ yazı
  var FOLD = { "ı": "i", "ş": "s", "ğ": "g", "ü": "u", "ö": "o", "ç": "c", "â": "a", "î": "i", "û": "u" };
  // Harf sayısını değiştirmeden küçük harfe ve Türkçe işaretsiz hale çevirir
  function fold(s) {
    var out = "", str = String(s || "");
    for (var i = 0; i < str.length; i++) {
      var c = str.charAt(i).toLocaleLowerCase("tr-TR").charAt(0) || " ";
      out += FOLD[c] || c;
    }
    return out;
  }
  function plain(s) { return fold(s).replace(/[^a-z0-9]+/g, " ").trim(); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lev(a, b) {                                          // harf hatası sayısı; yan yana iki harfin yer değişmesi tek hatadır
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; for (j = 1; j <= b.length; j++) d[i][j] = i ? 0 : j; }
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  function near1(a, b) {                                       // iki kelimenin benzerliği; sayılar birebir tutmalı
    if (a === b) return 1;
    if (/\d/.test(a) || /\d/.test(b)) return 0;
    if (a.length >= 4 && b.indexOf(a) === 0 || b.length >= 4 && a.indexOf(b) === 0) return 0.9;
    var n = Math.max(a.length, b.length), r = 1 - lev(a, b) / n;
    return n < 4 || r < 0.7 ? 0 : r;
  }
  var KINDW = /^(mahallesi|mahalle|mah|mh|caddesi|cadde|cad|cd|sokagi|sokak|sok|sk|bulvari|bulvar|bulv|bul|blv|yolu|cikmazi|araligi|gecidi|yokusu|apartmani|apartman|apt|sitesi|site|ve|the)$/;
  function words(s) {
    var w = plain(s).split(" ").filter(Boolean), c = w.filter(function (x) { return !KINDW.test(x); }), city = plain(CFG.city), d = c.filter(function (x) { return x !== city && x !== "merkez"; });
    return d.length ? d : c.length ? c : w;
  }
  // aranan ad (q) bulunan adda (t) ne kadar geçiyor: 0..1
  function sim(q, t, whole) {
    var a = words(q), b = words(t);
    if (!a.length || !b.length) return 0;
    if (a.join("") === b.join("")) return 1;
    var hit = 0;
    a.forEach(function (x) { hit += Math.max.apply(null, b.map(function (y) { return near1(x, y); })); });
    var cover = hit / a.length;
    if (cover < 0.95 && !/\d/.test(a.join(""))) {
      var j = a.join("");
      for (var from = 0; from < b.length; from++) for (var to = from + 1, w = ""; to <= Math.min(b.length, from + a.length + 2); to++) {
        w = b.slice(from, to).join("");
        if (j.length > 5 && Math.abs(w.length - j.length) < 3) { var near = 1 - lev(j, w) / Math.max(j.length, w.length); if (near >= 0.85 && near > cover) cover = near; }
      }
    }
    return whole ? cover * (0.7 + 0.3 * Math.min(1, a.length / b.length)) : cover;
  }
  function roadType(s) {
    var f = " " + plain(s) + " ";
    return / (sokag\w*|sokak\w*|sok|sk) /.test(f) ? "s" : / (cadde\w*|cadd|cad|cdd|cd) /.test(f) ? "c" : / (bulvar\w*|bulv|bul|blvd|blv) /.test(f) ? "b" : / (cikmazi?|cikm|ckm) /.test(f) ? "x" :
      / (araligi|aralik) /.test(f) ? "a" : / (gecidi|gecit) /.test(f) ? "g" : / (yokusu|yokus) /.test(f) ? "y" : / kume ev\w* /.test(f) ? "k" : "";
  }

  // Yazının sonundaki (tail) ya da başındaki bilinen mahalle: { name, rest }
  function quarter(text, tail) {
    var w = String(text).trim().split(/\s+/), best = null;
    for (var n = 1; n <= Math.min(3, w.length); n++) {
      var part = tail ? w.slice(w.length - n) : w.slice(0, n), key = plain(part.join(" ")).replace(/ /g, "");
      CFG.quarters.forEach(function (q) {
        var k = plain(q).replace(/ /g, "");
        if (k === key || k.length > 5 && Math.abs(k.length - key.length) < 2 && lev(k, key) <= 1) best = { name: q, rest: (tail ? w.slice(0, w.length - n) : w.slice(n)).join(" ") };
      });
    }
    return best;
  }

  // "cumh", "Ata", "kızıl" gibi kısaltılmış mahalle: tek bir mahalle öyle başlıyorsa tam adı
  function fullQuarter(mah) {
    var k = plain(mah).replace(/ /g, ""), q = quarter(mah);
    if (q && !q.rest) return q.name;
    var l = k.length < 3 ? [] : CFG.quarters.filter(function (x) { return plain(x).replace(/ /g, "").indexOf(k) === 0; });
    return l.length === 1 ? l[0] : "";
  }

  // ------------------------------------------------------------------ adresi parçala
  // Bütün kalıplar fold() edilmiş (küçük harf, Türkçe işaretsiz) yazıda aranır.
  var MAH = "(?:mahallesi(?:nde|ndeki)?|mahalle|mahl|mhl|mah|mh)";
  var ROAD = "(?:cadde(?:si(?:nde(?:ki)?|nin|ne)?|nin|de)?|cadd|cad|cdd|cd|sokag(?:i(?:nda(?:ki)?|nin|na)?|in|a)|sokak(?:ta(?:ki)?)?|sok|sk|bulvar(?:i(?:nda(?:ki)?|nin)?)?|bulv|bul|blvd|blv)";
  // Yalnızca adreste başka yol yoksa yol sayılır: "29 Aralık", "Geçit Cafe" gibi adlar da var
  var ROAD2 = "(?:cikmazi|cikmaz|cikm|ckm|araligi|aralik|gecidi|gecit|yokusu|yokus|kume evleri|kume evler|kume evl|kume ev)";
  var LONG = { s: "Sokak", c: "Caddesi", b: "Bulvarı", x: "Çıkmazı", a: "Aralığı", g: "Geçidi", y: "Yokuşu", k: "Küme Evler" };
  // Bir yeri başka bir yere göre anlatan kelimeler
  var LOC = "(?:tam karsisi|karsisi(?:nda|ndaki)?|capraz karsisi|caprazi(?:nda|ndaki)?|hemen yani|yani(?:nda|ndaki)?|bitisigi(?:nde|ndeki)?|dibi(?:nde|ndeki)?|bir arkasi|arkasi(?:nda|ndaki)?|onu(?:nde|ndeki)?|ust kati|alt kati|ustu(?:nde|ndeki)?|uzeri(?:nde|ndeki)?|alti(?:nda|ndaki)?|yakini(?:nda|ndaki)?|civari(?:nda|ndaki)?|cevresi(?:nde)?|hizasi(?:nda)?|sirasi(?:nda|ndaki)?|arasi(?:nda|ndaki)?|ortasi(?:nda)?|kosesi(?:nde|ndeki)?|kose basi|ilerisi(?:nde|ndeki)?|gerisi(?:nde)?|asagisi(?:nda|ndaki)?|yukarisi(?:nda|ndaki)?|girisi(?:nde|ndeki)?|cikisi(?:nda)?|bitimi(?:nde)?|sonu(?:nda|ndaki)?|basi(?:nda|ndaki)?|ici(?:nde|ndeki)?|(?:arka|ust|alt|yan|on|karsi) sokagi(?:nda|ndaki)?|gecince|gectikten sonra|gecmeden|gelmeden(?: once)?|(?:oldugu|bulundugu)(?: (?:bina|apartman|apt|yer|sokak|site|blok)(?:da|nin)?)?)";
  // Kapının içini anlatan, yeri değiştirmeyen ayrıntılar: kat, daire, blok, giriş, ada/parsel, posta kodu
  var FLOOR = "(?:en ust|en alt|yuksek giris|zemin|giris|bodrum|asma|cati|teras|son|ara|ust|alt|z)";
  var INNER = [
    /\bk\s*[:.]?\s*-?\d+\s*[,\/\-]?\s*d\s*[:.]?\s*\d+\b/,
    /\bkat\s*[:.\/]?\s*(?:zemin|giris|bodrum|cati|son|z|b)\b/,
    /\bkat\s*[:.\/]?\s*(?:daire)?\s*[:.]?\s*-?\d+(?:\s*\/\s*\d+)?(?![\d])/,
    new RegExp("\\b" + FLOOR + "\\s*[.]?\\s*kat(?:i|ta|inda)?\\b"),
    /\b\d+\s*[.]?\s*kat(?:i|ta|inda|taki)?\b/,
    /\bk\s*[:.]?\s*-?\d+\b(?!\s*[\-\/]\s*\d)(?!\s*[.]?\s*tip)/,
    /\b(?:daire|dair|dai|dre|ic kapi|ickapi|d(?!\s*-?\s*(?:100|400)\b))\s*(?:numarasi|numara|no)?\s*[:.]?\s*(?:[zb]\s*)?\d+(?:\s*\/?\s*[a-z]\b)?(?![\d\-])/,
    /\b\d+\s*(?:nolu|no lu|no'lu|numarali|[.])\s*daire\b/,
    /\b(?:[a-z]\d{0,2}|\d{1,3}[a-z]?)\s*[.\-]?\s*blo(?:k|gu)\b/, /\bblok\s*[:.]?\s*(?:[a-z]?\d{1,3}|[a-z])\b/, /\bblok\b/,
    /\b[a-z]\s*girisi?\b/, /\bgiris\s*[:.]?\s*(?:[a-z]|\d{1,2})\b/,
    /\b(?:zemin|bodrum|dubleks|cati kati)\s*(?=$|[,;.\/()])/,
    /\b24\d{3}\b(?!\s*[.\/]?\s*(?:\d|sk\b|sok))/
  ], PARCEL = /\b(?:ada|parsel|pafta)\s*(?:no)?\s*[:.]?\s*\d+\b|\b\d+\s*(?:ada|parsel|pafta)\b/;
  function without(s, list) {
    list.forEach(function (x) { for (var m, n = 0; n < 9 && (m = x.exec(fold(s))); n++) s = s.slice(0, m.index) + " , " + s.slice(m.index + m[0].length); });
    return s;
  }
  // Kuryeye yazılmış notlar adres değildir: "zil çalmayın", "gelince arayın", "kapıya bırakın"...
  var NOTES = [
    /\b(?:lutfen\s+)?(?:kapi\s+)?zil(?:i|e|imiz|ler|leri)?\s*(?:lutfen\s+)?(?:calma\w*|calmay\w*|basma\w*|bozuk|calismiyor|calismaz|yok|cal(?:in|iniz)?|bas(?:in|iniz)?)\b(?:\s+(?:lutfen|bebek\s+\w+|telefonla))?/,
    /\bzilde\s+[^,;.]*?(?:yaziyor|yazar|yazili)\b/, /\bzil\s*[:=]\s*[^,;.]+/,
    /\b(?:(?:kapiya|binaya|adrese|siteye|asagiya|oraya)\s+)?(?:gelince|varinca|gelmeden(?:\s+once)?|gelirken|geldiginde|geldiginizde|yaklasinca|cikinca)\s+(?:lutfen\s+|beni\s+|bizi\s+|telefonla\s+)?(?:ara\w*|cal\w*|haber\s+\w+|mesaj\s+\w+|telefon\s+\w+)\b/,
    /\b(?:lutfen\s+)?(?:telefonla\s+|once\s+|beni\s+)*(?:arayin(?:iz)?|ararsaniz|arar\s*misin(?:iz)?|aramayin(?:iz)?|haber\s+ver\w*|telefon\s+ed\w*)\b/,
    /\b(?:kapiya|kapinin\s+onune|kapi\s+onune|kapi\s+koluna|kapida|guvenlige|guvenlikte|resepsiyona|danismaya|kapiciya|gorevliye|komsuya|posta\s+kutusuna|merdivene)\s+(?:lutfen\s+)?(?:birak\w*|as(?:in|iniz)?|koy\w*|teslim\s*\w*|ver\w*)\b/,
    /\b(?:ben\s+)?(?:asagi(?:ya|da)?|kapiya|kapida)\s+(?:inecegim|iniyorum|inerim|iniyoruz|ineriz|cikacagim|cikarim|alacagim|alirim|bekliyorum|bekleyecegim)\b/,
    /\b(?:asansor|bina\s+kapisi|dis\s+kapi)\s+(?:yok|bozuk|calismiyor|kapali|kilitli|acik)\b/, /\b(?:kopek|bebek|hasta|cocuk)\s+(?:var|uyuyor|uyuyo)\b/,
    /\b(?:\d+\s*(?:tl|lira)(?:ye|lik|yi)?\s*)?(?:bozuk\s+para|para\s*ustu|bozuk)\s*(?:getir\w*|olsun|lazim|alin|yok|var)?\b/, /\b\d+\s*(?:tl|lira)\s+(?:verecegim|var|uzeri)\b/,
    /\b(?:kapi\s+)?sifre(?:si|miz)?\s*[:=]?\s*[#*\d]+/, /\b(?:pos(?:\s+cihazi)?|temassiz|kredi\s+karti\s+ile|kartla|nakit)\s*(?:getir\w*|odeme\w*|olacak|odeyecegim)\b/,
    /\b(?:acele\s+(?:lutfen|edin|olsun)|sicak\s+gelsin|hizli\s+olsun|kolay\s+gelsin|tesekkurler|tesekkur\s+eder\w*|simdiden\s+\w+|lutfen|rica\s+ederim|(?:sessiz|yavas)\s+(?:olun|olalim))\b/
  ];
  // Görünüş ve yön sözleri: aranacak ad değil
  var DESC = [
    /\b(?:mavi|beyaz|sari|yesil|kirmizi|kahverengi|gri|siyah|pembe|turuncu|bej|krem|mor|lacivert|demir|ahsap|cam|koyu|acik)(?:\s+renkli)?\s+(?:binasi|bina|kapili|kapi|evin|ev|boyali)(?:\s+(?:bina|ev|apartman))?\b/,
    /\b(?:kosedeki|kose|ilk|son|tek|sagdaki|soldaki|karsidaki|arkadaki|ondeki|sondan\s+\w+|bastan\s+\w+|eski|yeni\s+yapilan|yeni|buyuk|kucuk|yuksek|\d+\s*[.])\s+(?:bina|binanin|kapi|ev|dukkan)\b/,
    /\b\d+\s*katli(?:\s+(?:bina|ev|apartman))?\b/, /\bmustakil(?:\s+ev)?\b/,
    /\b(?:isiklar(?:dan|da|i)?|kavsak(?:tan|ta)?|gobek(?:ten|te)?|koseden|oradan|ordan|sonra|ilk|ikinci|ucuncu|\d+[.])?\s*(?:saga|sola|sagdan|soldan)\s+(?:don\w*|sap\w*|gir\w*|devam\w*)\b/, /\b(?:dumduz|duz)\s+(?:git\w*|devam\w*|ileri\w*)\b/,
    /\b\d+\s*(?:metre|mt|m)\s*(?:ileri\w*|sonra|asagi\w*|yukari\w*|geri\w*|once|arka\w*)\b/, /\b(?:sagda|solda|sagdaki|soldaki|ileride|ilerde|asagida|yukarida)\b/,
    /\b(?:isyeri|is yeri)\s*[:.]?\s*$/
  ];
  // "arka sokağı", "ikinci sokak", "geçince 2. sokak": yön anlatır, sokak adı değildir
  var NOTROAD = /(?:^|\s)(?:arka|ust|alt|yan|ara|on|ilk|son|karsi|sonraki|onceki|ayni|diger|capraz|hangi|bu)$|(?:^|\s)(?:sonra(?:ki)?|sagdan|soldan|sagdaki|soldaki|sagda|solda|gecince|ileride(?:ki)?|ilerde(?:ki)?)\s+\d+[.]?$/;
  // Yapışık ve eksik yazımlar
  function tidy(raw) {
    var s = String(raw || "").replace(/[\r\n]+/g, ", ").replace(/[“”"]/g, " ").replace(/\s+/g, " ").trim();
    s = s.replace(/(\d)(?=(?:sokak|sokağı|sokagi|sok|sk|cadde|caddesi|cad|cd|mahallesi|mah|mh|daire|kat)(?![a-zçğıöşü]))/gi, "$1 ");
    s = s.replace(/(^|[\s,.;:\/])(mahallesi|mah|mh|caddesi|cad|cd|sokağı|sokagi|sokak|sok|sk|bulvarı|bulvari|blv|apt|kat|daire|no|numara|nu)\.?(?=\d)/gi, "$1$2 ");
    s = s.replace(/(caddesi|sokağı|sokagi|sokak|mahallesi|bulvarı)(?=no\s*[:.]?\s*\d)/gi, "$1 ");
    s = s.replace(/(^|[\s,])r\s*\.?\s*t\s*\.?\s*e(?:rdoğan)?(?=$|[\s.,])\.?/i, "$1Recep Tayyip Erdoğan");
    return without(s, NOTES).replace(/(?:\s*,\s*)+/g, ", ").replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, "");
  }
  // "yufkanın" -> "yufka", "migros'un" -> "migros"
  function owner(s) {
    return s.replace(/['’](?:n?[ıiuü]n)$/i, "").replace(/(\S+?)(n?)([ıiuüIİUÜ])([nN])$/, function (all, w, n) {
      var f = fold(w), x = f.slice(-1), vowel = /[aeiou]/.test(x);
      if (plain(all).length < 5) return all;
      if (n && KNOWN.some(function (z) { return z.k.indexOf(f + "n") === 0; })) return w + n;      // "fırının" -> "fırın"
      return n ? (vowel ? w : w + n) : vowel ? all : w;
    });
  }
  // İşletme / bina adını tarif sözlerinden arındırır: { name, beside }
  function placeName(x) {
    var o = { name: without(x, DESC).replace(/\s*,\s*/g, " ").replace(/\s+/g, " ").trim(), beside: false }, tail = new RegExp("(^|\\s)" + LOC + "[\\s.]*$"), head = new RegExp("^" + LOC + "(?=\\s|$)[\\s.]*"), m, n = 0;
    while (n++ < 4 && (m = tail.exec(fold(o.name)))) { o.name = o.name.slice(0, m.index).trim(); o.beside = true; o.name = owner(o.name); }
    if ((m = head.exec(fold(o.name)))) o.name = o.name.slice(m[0].length).trim();
    o.name = o.name.replace(/^[\s.:\-]+|[\s.:\-]+$/g, "");
    return o;
  }
  var BUILD = /\b(apt|apartman|apartmani|site|sitesi|plaza|rezidans|residence|market|otel|hotel|hastane|hastanesi|okul|okulu|lisesi|ilkokulu|ortaokulu|universite|universitesi|yurdu|yurt|avm|cafe|kafe|eczane|eczanesi|kuafor|oto|is merkezi|is hani|han|hani|pasaji|konutlari|lojmanlari|camii|cami)\b/;
  var EMPTY = /^(?:merkez|turkiye|tr|adres|adresim|tarif|adres tarifi|kapi|zemin|giris|daire|kat|bina|binasi|ev|evim|is|isyeri|is yeri|numara|numarali|nolu|no|apt|apartman|apartmani|site|sitesi|mahalle|sokak|cadde|kume evler|kume evleri|ilce|il|ve|ile|yani|karsisi|dukkan|ofis|depo)$/;
  function parse(raw) {
    var s = tidy(raw), out = { raw: s, mah: "", road: "", no: "", place: "", roads: [] }, used = [], m, re, city = plain(CFG.city);
    s = without(s, /parsel|pafta/.test(fold(s)) ? [PARCEL].concat(INNER) : INNER);
    s = without(s, DESC);
    var f = fold(s);
    function cut(from, to) { used.push([from, to]); }
    // Bir ekin (Mah., Sk.) solundaki ad: ayırıcıya ya da önceki parçaya kadar, en çok 4 kelime
    function before(end, floor) {
      var i = end, spaces = 0;
      while (i > floor) {
        var c = f.charAt(i - 1);
        if (/[,;()\/\-–:]/.test(c) && !(/[\/\-]/.test(c) && /\d/.test(f.charAt(i - 2)) && /\d/.test(f.charAt(i)))) break;
        if (c === "." && !/\d/.test(f.charAt(i - 2) || "")) break;
        if (c === " " && i < end && ++spaces > 4) break;
        i--;
      }
      // "migros karşısı ordu cad": yol adı tarif sözünden sonra başlar
      var l = new RegExp("(?:^|\\s)" + LOC + "\\s+(?=\\S)", "g"), k, at = 0, part = f.slice(i, end);
      while ((k = l.exec(part))) { at = k.index + k[0].length; l.lastIndex = at - 1; }
      i += at; part = f.slice(i, end);
      // "Beyaz Konak Apt Ordu Cd", "Arda Kasap Ordu Cad": önündeki bina ya da işletme adı yola ait değil
      k = new RegExp("^.*" + BUILD.source.replace("\\b(", "\\b(?:") + "[\\s.]+(?=\\S)").exec(part);
      if (k && !/^(?:yolu|onu|arkasi|karsisi|yani)\b/.test(part.slice(k[0].length))) { i += k[0].length; part = f.slice(i, end); }
      CFG.mains.forEach(function (x) { var z = new RegExp("^.*\\s(?=" + words(x).join("\\s*") + "\\s*$)").exec(part); if (z) { i += z[0].length; part = f.slice(i, end); } });
      return [i, s.slice(i, end).replace(/^[\s.]+|\s+$/g, "")];
    }
    var floor = 0;
    re = new RegExp("\\b" + MAH + "\\b\\.?", "g");
    if ((m = re.exec(f))) {
      var b = before(m.index, 0), name = b[1];
      if (name) { out.mah = name; floor = m.index + m[0].length; cut(b[0], floor); }
    }
    var end = 0;
    function roadsBy(pattern) {
      re = new RegExp("\\b" + pattern + "\\b\\.?", "g");
      while ((m = re.exec(f))) {
        var fl = m.index >= floor ? Math.max(floor, end) : end, r = before(m.index, fl), nm = r[1].replace(/^(?:no|\d+\s*(?:kat|daire))\s+/i, "");
        if (!plain(nm) || NOTROAD.test(plain(nm).replace(/(\d)$/, "$1"))) continue;
        end = m.index + m[0].length;
        out.roads.push({ name: nm.replace(/\.$/, "").trim(), type: roadType(m[0]), end: end });
        cut(r[0], end);
      }
    }
    roadsBy(ROAD);
    if (!out.roads.length) roadsBy(ROAD2);
    if (out.roads.length) {
      // "Ordu Cad. 512. Sok. No 5": numara en son yazılan yola aittir
      var last = out.roads[out.roads.length - 1], nameOnly = last.name;
      if (/^[\d\/\-]+$/.test(nameOnly)) nameOnly += ".";
      out.road = nameOnly + " " + LONG[last.type]; out.roadName = last.name; out.roadType = last.type;
    }
    // Bina numarası: "No:12/A", "n 12", "#12", "kapı no 12", "12/3" (bina 12, daire 3), "12-14"
    var LET = "(?:\\s*[\\/\\-]?\\s*([a-z])\\b(?!\\s*[.:]?\\s*(?:kat|blok|\\d)))?";
    m = new RegExp("(?:\\b(?:dis kapi no|dis kapi|bina no|bina numarasi|kapi no|kapi numarasi|apartman no|apt no|bina|kapi|apt|apartman|numarasi|numara|num|no|nu|nr|n)(?![a-z])|#)\\s*[:.=\\-]*\\s*(\\d+)" + LET).exec(f);
    if (m && out.roads.some(function (x) { return m.index < x.end && m.index + m[0].length > x.end - x.name.length - 1; })) m = null;
    if (!m && out.roads.length) {
      var tail = f.slice(last.end), t = new RegExp("^[\\s,.:\\-]*(\\d+)(?!\\d)" + LET + "(?!\\s*[.]?\\s*(?:kat|daire|metre|mt|m|tl|lira|etap|tip)\\b)").exec(tail);
      if (t) { m = t; m.index = last.end; }
    }
    if (m) { out.no = m[1] + (m[2] && !/^[dkz]$/.test(m[2]) ? "/" + m[2].toUpperCase() : ""); cut(m.index, m.index + m[0].length); }
    // Kalan: işletme / bina adı
    var chars = s.split("");
    used.forEach(function (u) { for (var i = u[0]; i < u[1]; i++) chars[i] = ","; });
    var rest = chars.join("").split(/[,;()\/]+|\s-\s/).map(function (x) {
      x = x.replace(/^[\s.:\-]+|[\s.:\-]+$/g, "").replace(new RegExp("\\s+" + CFG.city + "$", "i"), "");
      return placeName(x);
    }).filter(function (o) {
      var p = plain(o.name).replace(/^(?:merkez )?erzincan$|^erzincan merkez$/, "");
      return p.replace(/[^a-z]/g, "").length >= 3 && p !== city && !EMPTY.test(p) && !new RegExp("^" + LOC + "$").test(p);
    });
    if (!out.mah && out.road) rest = rest.filter(function (o) {  // "Kızılay Ordu Cad.", "Ordu Cad. No 5 Kızılay"
      var z = !out.mah && !o.beside && quarter(o.name, false); if (z && !z.rest && plain(z.name) !== plain(out.roadName)) { out.mah = z.name; return false; } return true;
    });
    if (out.mah) {                                              // "Şok Market Kızılay Mah."
      var qm = quarter(out.mah, true);
      if (qm) { out.mah = qm.name; if (plain(qm.rest).length > 1) { var pm = placeName(qm.rest); if (pm.name) rest.unshift(pm); } }
      else out.mah = fullQuarter(out.mah) || out.mah;
    } else if (out.roadName) {                                   // "Kızılay 512. Sokak", "Kızılay Ordu Cad."
      var qr = quarter(out.roadName, false), rn = qr && qr.rest;
      if (rn && (/^\d/.test(rn) || mainOf(rn))) { out.mah = qr.name; out.roadName = rn.replace(/\.$/, ""); out.road = out.roadName + (/^[\d\/\-]+$/.test(out.roadName) ? ". " : " ") + LONG[out.roadType]; }
    }
    var best = rest.filter(function (o) { return BUILD.test(plain(o.name)) && !o.beside; })[0] || rest.filter(function (o) { return !o.beside; })[0] || rest[0];
    if (best) {
      out.place = best.name; out.beside = best.beside;
      // "ptt karşısı oses": yol yazıyorsa aranan yer sondaki, öndeki yalnız tarif
      var mid = new RegExp("\\s" + LOC + "\\s+(?=\\S)").exec(fold(out.place));
      if (out.road && mid) { var to = out.place.slice(mid.index + mid[0].length).trim(); if (plain(to).length > 2 && !EMPTY.test(plain(to))) out.place = to; }
    }
    // Uzun tarifler ("köprüyü geçince sağdaki mavi kapı") işletme adı sayılmaz
    if (out.road && plain(out.place).split(" ").length > 5) out.place = "";
    return out;
  }
  function mainOf(name) {                                       // ana yol adıysa listedeki yazılışı
    var k = plain(name).replace(/ /g, "");
    return CFG.mains.filter(function (x) { var w = words(x).join(""); return w === k || w.length > 6 && lev(w, k) <= 1; })[0] || "";
  }

  // ------------------------------------------------------------------ uzaklık
  function hav(a, b) {
    var D = Math.PI / 180, x = Math.sin((b[1] - a[1]) * D / 2), y = Math.sin((b[0] - a[0]) * D / 2);
    return 12742000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a[1] * D) * Math.cos(b[1] * D) * y * y)));
  }
  function inside(ll) { return !!ll && hav(CFG.shop, ll) <= CFG.radius; }
  function dist(m) { return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + " m" : (m / 1000).toFixed(1).replace(".", ",") + " km"; }
  function box() {
    var dy = CFG.radius / 110540, dx = CFG.radius / (111320 * Math.cos(CFG.shop[1] * Math.PI / 180));
    return [CFG.shop[0] - dx, CFG.shop[1] - dy, CFG.shop[0] + dx, CFG.shop[1] + dy].map(function (v) { return v.toFixed(5); });
  }

  // ------------------------------------------------------------------ istek
  // Google'a doğrudan sorulur (anahtar uygulamanın adresine kısıtlı, o yüzden Java üzerinden gitmez)
  var memo = {}, memoN = 0, budget = 99;
  function http(url, mask, body) {                              // aynı soru oturumda bir kez sorulur; tek adres günlük hakkı bitiremez
    var k = url + (body ? JSON.stringify(body) : "");
    if (memo[k]) return memo[k];
    if (budget <= 0) return Promise.reject(fail("budget"));
    budget--;
    if (++memoN > 400) { memo = {}; memoN = 1; }
    var p = memo[k] = send(url, mask, body); p.catch(function () { delete memo[k]; });
    return p;
  }
  function send(url, mask, body) {
    var ctl = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 12000);
    var h = { "X-Goog-Api-Key": CFG.googleKey, "X-Goog-FieldMask": mask }; if (body) h["Content-Type"] = "application/json";
    return fetch(url, { method: body ? "POST" : "GET", headers: h, body: body ? JSON.stringify(body) : undefined, credentials: "omit", signal: ctl ? ctl.signal : undefined }).then(function (r) {
      return r.text().then(function (x) {
        clearTimeout(t); var j = null; try { j = JSON.parse(x); } catch (e) {}
        if (r.ok && j) return j;
        var e = fail(r.status === 401 || r.status === 403 ? "key" : r.status === 429 ? "limit" : r.status === 404 ? "none" : "net");
        e.code = r.status; e.text = j && j.error && j.error.message || "";
        if (e.kind === "key" && window.KVDiag) KVDiag.report("adres", "Google anahtarı reddedildi (HTTP " + r.status + ")");
        throw e;
      });
    }).catch(function (e) { clearTimeout(t); if (e.kind === "none") return {}; throw e.kind ? e : fail("net"); });
  }
  function fail(kind) { var e = new Error(kind); e.kind = kind; return e; }
  function q(o) { return Object.keys(o).map(function (k) { return k + "=" + encodeURIComponent(o[k]); }).join("&"); }

  var PARTS = "location,formattedAddress,addressComponents,types";
  // Google cevabını kodun kalanının kullandığı biçime çevirir. kind: house | street | district | other
  function place(g) {
    var c = g.addressComponents || [], ty = g.types || [], l = g.location;
    function part(t) { var h = c.filter(function (x) { return (x.types || []).indexOf(t) >= 0; })[0]; return h ? h.longText || h.shortText : ""; }
    var street = part("route"), house = part("street_number").replace(/^\s*no\s*[:.]?\s*/i, "").replace(/(\d)\s+([A-Za-z])$/, "$1$2"), dis = [part("administrative_area_level_4"), part("neighborhood")].filter(Boolean);
    var broad = ty.some(function (t) { return /^(locality|political|country|postal_code|administrative_area.*|neighborhood)$/.test(t); });
    var kind = house && street ? "house" : ty.indexOf("route") >= 0 ? "street" : broad ? "district" : "other";
    return { title: street ? street + (house ? ", No:" + house : "") : String(g.formattedAddress || "").split(",")[0], sub: (dis[0] ? dis[0] + " Mah." : "") || g.formattedAddress || "", districts: dis, street: street, house: house,
      kind: kind, guess: kind === "house" && g.granularity !== "ROOFTOP", ll: l && isFinite(l.latitude) ? [l.longitude, l.latitude] : null };
  }
  // param: { geocode: metin | "lng,lat" } ya da { uri: Google yer kimliği }
  function geocode(param) {
    var b = box(), t = param.geocode, m = /^(-?\d+\.\d+),(-?\d+\.\d+)$/.exec(t || "");
    if (param.uri) return http("https://places.googleapis.com/v1/places/" + encodeURIComponent(param.uri) + "?languageCode=tr", PARTS).then(function (j) { return j.location ? [place(Object.assign({ granularity: "ROOFTOP" }, j))].filter(function (r) { return inside(r.ll); }) : []; });
    var url = m ? "location/" + m[2] + "," + m[1] + "?languageCode=tr" : "address/" + encodeURIComponent(t) + "?languageCode=tr&regionCode=TR&locationBias.rectangle.low.latitude=" + b[1] + "&locationBias.rectangle.low.longitude=" + b[0] + "&locationBias.rectangle.high.latitude=" + b[3] + "&locationBias.rectangle.high.longitude=" + b[2];
    return http("https://geocode.googleapis.com/v4/geocode/" + url, PARTS.split(",").concat("granularity").map(function (x) { return "results." + x; }).join(",")).then(function (j) {
      return (j.results || []).map(place).filter(function (r) { return m || inside(r.ll); });
    });
  }
  // types: "biz" işletme, "street" / "street,house" yol ve kapı, boş: hepsi
  function suggest(text, types) {
    var kinds = types === "biz" ? ["establishment"] : types ? (/house/.test(types) ? ["route", "street_address", "premise"] : ["route"]) : null, at = { latitude: CFG.shop[1], longitude: CFG.shop[0] };
    var body = { input: text, languageCode: "tr", regionCode: "TR", origin: at, locationRestriction: { circle: { center: at, radius: CFG.radius } } };
    if (kinds) body.includedPrimaryTypes = kinds;
    var f = "suggestions.placePrediction.";
    return http("https://places.googleapis.com/v1/places:autocomplete", f + "placeId," + f + "structuredFormat.mainText.text," + f + "structuredFormat.secondaryText.text," + f + "types," + f + "distanceMeters", body).then(function (j) {
      return (j.suggestions || []).map(function (s) {
        var p = s.placePrediction || {}, sf = p.structuredFormat || {}, main = sf.mainText && sf.mainText.text || "", sub = sf.secondaryText && sf.secondaryText.text || "", ty = p.types || [];
        var biz = ty.indexOf("establishment") >= 0 || ty.indexOf("point_of_interest") >= 0, bits = (biz ? sub : main + ", " + sub).split(",").map(function (x) { return x.trim(); });
        var ri = -1; bits.some(function (x, i) { if (/(cad|cd|sok|sk|bulv|blv|bul)[a-zığüşöç]*\.?(\s|$)/i.test(x) && !/mah(\.|alle)/i.test(x)) { ri = i; return true; } });
        if (ri < 0 && ty.indexOf("route") >= 0) ri = 0;
        var rd = ri >= 0 ? bits[ri] : "", no = /\s*no\s*[:.]?\s*(\d[\w\/ -]*)$/i.exec(rd), nx = bits[ri + 1] || "";
        var house = no ? no[1].trim() : /^(no\s*[:.]?\s*)?\d+[a-z]?(\/\w+)?$/i.test(nx) ? nx.replace(/^no\s*[:.]?\s*/i, "") : "";
        var mah = bits.filter(function (x, i) { return i !== ri && i !== ri + 1 && x !== main && !/\/|erzincan/i.test(x) && !/\d/.test(x); })[0] || "";
        return { title: main, sub: sub.replace(/,?\s*(\d{5}\s*)?[^,]*\/\s*Erzincan.*$/i, "") || sub, uri: p.placeId || "", biz: biz, area: !biz && ty.some(function (t) { return /^(locality|political|country|administrative_area.*|neighborhood|postal_code)$/.test(t); }),
          m: isFinite(p.distanceMeters) ? p.distanceMeters : null, street: no ? rd.slice(0, no.index).trim() : rd, house: house, districts: mah ? [mah.replace(/\s+mah(\.|allesi)?$/i, "")] : [] };
      }).filter(function (r) { return r.title && !r.area && (r.m == null || r.m <= CFG.radius); });
    });
  }
  // Önerinin koordinatı ancak seçilince alınır (kota boşa gitmesin)
  function resolve(c) {
    if (c.ll) return Promise.resolve(c);
    var first = c.uri ? geocode({ uri: c.uri, results: 1 }).catch(function (e) { if (e.kind === "net") return []; throw e; }) : Promise.resolve([]);
    return first.then(function (r) {
      if (r[0]) return r[0];
      var a = c.sub || c.title;
      return geocode({ geocode: plain(a).indexOf(plain(CFG.city)) < 0 ? CFG.city + ", " + a : a, results: 1 }).then(function (x) {
        if (!x[0] || !/^(house|street|other|entrance)$/.test(x[0].kind)) return null;
        x[0].loose = x[0].kind !== "house"; return x[0];
      });
    }).then(function (r) { if (!r) return null; c.ll = r.ll; c.near = c.near || !!r.loose; return c; });
  }

  // ------------------------------------------------------------------ karar
  function uniq(list) {
    var out = [];
    list.forEach(function (c) {
      if (!out.some(function (o) { return o.ll && c.ll ? hav(o.ll, c.ll) < 120 : plain(o.title + o.sub) === plain(c.title + c.sub) && (o.m == null || c.m == null || Math.abs(o.m - c.m) < 25); })) out.push(c);
    });
    return out;
  }
  // Yazılan yol adı (a) ile Google'ın yol adı aynı mı: 0 değil, 1 birebir, arası benzer
  function sameRoad(a, street) {
    var A = words(a.roadName), B = words(street), num = function (x) { return /\d/.test(x); }, mah = a.mah ? words(a.mah) : [];
    if (!B.length || A.filter(num).join() !== B.filter(num).join()) return 0;      // 1. Sokak ile 186/1. Sokak ayrı yerler
    var x = A.filter(function (w) { return !num(w); }), y = B.filter(function (w) { return !num(w); }), s = 1, ty = roadType(street);
    if (x.join("") !== y.join("")) {
      if (x.length) { s = sim(x.join(" "), y.join(" ")); if (s < 0.8) return 0; }
      var extra = y.filter(function (w) { return !x.concat(mah).some(function (v) { return near1(v, w) >= 0.8; }); });   // "İzzetpaşa 21. Sokak"taki mahalle adı fazlalık sayılmaz
      if (extra.length) { if (!x.length) return 0; s = Math.min(s, 0.9); }
    }
    if (ty && ty !== a.roadType) { if (A.some(num)) return 0; s = Math.min(s, 0.85); }
    return s;
  }
  function houseNo(s) { return plain(String(s || "").replace(/^\s*no\s*:?/i, "")).replace(/ /g, "/"); }
  // 3: aynı bina, 2: yakın bina, 1: yalnız sokak
  function rank(c, a) {
    var h = houseNo(c.house), w = plain(a.no).replace(/ /g, "/");
    if (!h) return 1;
    if (!w) return 1;
    if (h === w || h.replace(/\/?[a-z]+$/, "") === w.replace(/\/?[a-z]+$/, "")) return 3;
    return Math.abs(parseInt(h, 10) - parseInt(w, 10)) <= 8 ? 2 : 1;
  }
  function searchRoad(a) {
    var all = [], raw = [];
    function add(list) {
      list.forEach(function (c) {
        var st = c.street || (c.kind === "street" ? c.title : "");
        if (c.biz || !st) return;
        c.s = sameRoad(a, st); if (!c.s) return;
        c.road = st; c.t = rank(c, a); if (c.guess && c.t === 3) { c.t = 2.9; c.mid = true; c.how = "Kapı numarası tahmini"; } all.push(c);
      });
    }
    function where(c) {                                         // 1: yazılan mahalle, 0: Google mahalle vermiyor (ana cadde), -1: başka mahalle
      if (!a.mah || !c.districts.length) return a.mah ? 0 : 1;
      var w = words(a.mah).join("");
      return Math.max.apply(null, c.districts.map(function (d) { return words(d).join("") === w ? 1 : sim(a.mah, d) >= 0.85 ? 0.5 : -1; }));   // Atatürk ile Ulalar Atatürk ayrı
    }
    function good() { return all.some(function (c) { return c.t >= 2.9 && c.s >= 0.95 && where(c) >= 0; }); }
    function ask1(text) { return geocode({ geocode: text }).then(function (r) { raw.push(r); add(r); }); }
    // Kapı no Google'da yoksa caddenin ortasını değil, aynı taraftaki komşu numaraların arasını ver
    function neighbours() {
      var n = parseInt(a.no, 10), hits = [];
      if (!n || !all.length && !raw.length || all.some(function (c) { return c.t >= 2.9 && where(c) >= 0; })) return;
      function batch(steps) {
        return Promise.all(steps.filter(function (d) { return n + d > 0; }).map(function (d) {
          return geocode({ geocode: [CFG.city, a.mah && a.mah + " Mahallesi", a.road, n + d].filter(Boolean).join(", "), results: 5 }).then(function (l) {
            l.forEach(function (c) { if (c.kind === "house" && parseInt(houseNo(c.house), 10) === n + d && sameRoad(a, c.street) >= 0.85 && where(c) >= 0) hits.push({ d: d, c: c }); });
          }, function (e) { if (e.kind !== "net" && e.kind !== "budget") throw e; });
        }));
      }
      return batch([2, -2]).then(function () { return hits.length ? null : batch([4, -4]); }).then(function () { return hits.length ? null : batch([8, -8]); }).then(function () {
        if (!hits.length) return;
        hits.sort(function (x, y) { return Math.abs(x.d) - Math.abs(y.d); });
        var up = hits.filter(function (h) { return h.d > 0; })[0], down = hits.filter(function (h) { return h.d < 0; })[0], h = hits[0], c = Object.assign({}, h.c);
        c.how = a.no + " numara Google'da yok, en yakını No:" + (n + h.d);
        if (up && down && hav(up.c.ll, down.c.ll) < 250) {
          var k = -down.d / (up.d - down.d); c.ll = [0, 1].map(function (i) { return down.c.ll[i] + (up.c.ll[i] - down.c.ll[i]) * k; });
          c.how = (n + down.d) + " ile " + (n + up.d) + " numara arası"; c.title = c.street + ", No:" + a.no + " civarı";
        }
        c.s = sameRoad(a, c.street); c.road = c.street; c.t = 2.9; c.mid = true; all.push(c);
      });
    }
    var bare = [CFG.city, a.road, a.no].filter(Boolean).join(", ");
    return ask1([CFG.city, a.mah && a.mah + " Mahallesi", a.road, a.no].filter(Boolean).join(", ")).then(function () {
      if (a.mah && !good()) return ask1(bare);
    }).then(function () {
      // Mahalle yazmıyorsa aynı adlı başka sokak var mı; bina bulunamadıysa yakınındaki bina hangisi
      if (a.mah && good()) return;
      var near = a.no && !good();
      return suggest((a.mah ? a.mah + " mah " : "") + a.road + (near ? " " + a.no : ""), "street,house").then(function (r) { add(r); if (near && a.mah && !all.length) return suggest(a.road + " " + a.no, "street,house").then(add); }, function () {});
    }).then(neighbours).then(function () {
      if (a.no && !all.length) return ask1([CFG.city, a.road].join(", "));
    }).then(function () {
      var out = { doubt: false, why: "" };
      if (!all.length) {
        // Cadde Google'da başka adla kayıtlı olabilir (Fevzipaşa Cad. -> Recep Tayyip Erdoğan Bul.): kendiliğinden kullanma, sor
        // "Migros Halitpaşa Cad": yol adının önünde işletme adı kalmış olabilir
        var w0 = a.roadName.split(/\s+/);
        for (var i = 1; i < w0.length && !a.again; i++) {
          var end = plain(w0.slice(i).join(" ")).replace(/ /g, "");
          if (raw.some(function (l) { return l.some(function (c) { return c.street && words(c.street).join("") === end; }); })) {
            a.again = true; a.place = a.place || w0.slice(0, i).join(" "); a.roadName = w0.slice(i).join(" "); a.road = a.roadName + " " + LONG[a.roadType];
            return searchRoad(a);
          }
        }
        if (/\d/.test(a.roadName)) return null;
        out.list = uniq((raw[a.mah ? 1 : 0] || []).filter(function (c) { return c.street && (a.no ? c.kind === "house" && houseNo(c.house) === houseNo(a.no) : c.kind === "street"); })).slice(0, 3);
        out.list.forEach(function (c) { c.near = !a.no; c.how = "Google bu adı buraya bağlıyor"; });
        out.doubt = true; out.why = "Bu cadde Google'da başka adla kayıtlı olabilir";
        return out.list.length ? out : null;
      }
      var w = Math.max.apply(null, all.map(where)), list = all.filter(function (c) { return where(c) === w; });
      if (w < 0) { out.doubt = true; out.why = "Yazılan mahallede yok, başka mahallede var"; }
      var top = Math.max.apply(null, list.map(function (c) { return c.s; }));
      if (top >= 0.95) list = list.filter(function (c) { return c.s >= 0.95; }); else if (top < 0.87) { out.doubt = true; out.why = out.why || "Adı tam tutmuyor"; }
      // Kapısı bulunan sokağın "yalnız sokak" hali ayrı seçenek sayılmaz
      list = list.filter(function (c) { return c.t >= 2.9 || !list.some(function (d) { return d.t >= 2.9 && plain(d.road) === plain(c.road) && (!c.districts.length || !d.districts.length || d.districts.some(function (x) { return plain(c.districts.join(" ")).indexOf(plain(x)) >= 0; })); }); });
      // Mahalle başına en iyi sonuç. Mahallesi verilmeyen sonuç ana caddedir, tek yer sayılır.
      var groups = {}, order = [], main = !/\d/.test(a.roadName) && list.some(function (c) { return !c.districts.length; });
      list.forEach(function (c) { var k = main ? plain(c.road) : plain(c.districts.join(" ")) || "-"; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(c); });
      out.list = order.map(function (k) {
        return groups[k].sort(function (x, y) { return y.t - x.t || (x.t === 2 ? Math.abs(parseInt(houseNo(x.house), 10) - parseInt(a.no, 10)) - Math.abs(parseInt(houseNo(y.house), 10) - parseInt(a.no, 10)) : 0) || (x.house ? 1 : 0) - (y.house ? 1 : 0) || (y.ll ? 1 : 0) - (x.ll ? 1 : 0); })[0];
      }).sort(function (x, y) { return y.t - x.t; });
      out.list.forEach(function (c) {
        c.near = c.t < 3; if (c.districts.length) c.sub = c.districts[0];
        c.how = c.mid ? c.how : c.t === 3 ? "Tam adres" : c.t === 2 ? "Yakındaki bina" : a.no ? "Bina no bulunamadı, sokağın bir noktası" : "Bina no yok, sokağın bir noktası";
      });
      // Uzun caddede numara bulunamadıysa ortasına kendiliğinden gönderme: her numara aynı noktaya çıkar
      if (a.no && out.list.length === 1 && out.list[0].t === 1 && /[cb]/.test(a.roadType) && !out.doubt) {
        out.doubt = true; out.why = a.no + " numara Google'da bulunamadı"; out.list[0].sub = "Caddenin ortası, kapıyı müşteriye sor"; out.list[0].how = "";
      }
      // Yakın numara karşı tarafta ya da ekli bir dükkânsa ("150" yerine "149A") uzun caddede yeri tutmayabilir: sor
      if (a.no && out.list.length === 1 && out.list[0].t === 2 && /[cb]/.test(a.roadType) && !out.doubt && (parseInt(houseNo(out.list[0].house), 10) - parseInt(a.no, 10)) % 2) {
        out.doubt = true; out.why = a.no + " numara Google'da bulunamadı"; out.list[0].how = "Yakın numara, emin değil";
      }
      if (out.list.length > 1 || out.list[0].ll) return out;
      return resolve(out.list[0]).then(function (c) { if (!c || !inside(c.ll)) return null; return out; });
    });
  }
  // Noktanın bulunduğu mahalle
  function at(ll) { return geocode({ geocode: ll[0].toFixed(6) + "," + ll[1].toFixed(6), kind: "district", results: 1 }).then(function (l) { return l[0] && l[0].districts || []; }, function (e) { if (e.kind === "net" || e.kind === "budget") return []; throw e; }); }
  function inQuarter(mah, d) { return d.some(function (x) { return sim(mah, x) >= 0.85; }); }
  // Google'ın kapı numaraları bazı caddelerde karışık. 44 ile 45 karşılıklı olmalı: aralarında 250 m'den fazla varsa numaraya güvenme.
  function opposite(road, a) {
    var c = road && road.list.length === 1 && !road.doubt ? road.list[0] : null, n = parseInt(a.no, 10);
    if (!c || !c.ll || !(c.t > 2.5) || !n || !/[cb]/.test(a.roadType)) return Promise.resolve(road);
    function side(k) {
      return k < 1 ? Promise.resolve(null) : geocode({ geocode: [CFG.city, a.road, k].join(", "), results: 5 }).then(function (l) {
        return l.filter(function (v) { return v.kind === "house" && parseInt(houseNo(v.house), 10) === k && sameRoad(a, v.street) >= 0.85; })[0] || null;
      }, function (e) { if (e.kind === "net" || e.kind === "budget") return null; throw e; });
    }
    return side(n + 1).then(function (o) { return o || side(n - 1); }).then(function (o) {
      var far = o && hav(o.ll, c.ll); if (!o || far < 250) return road;
      var on = houseNo(o.house), alt = { title: o.street + ", No:" + a.no + " civarı", sub: "No:" + on + " ile karşılıklı olmalı", ll: o.ll, near: true, how: "Karşısındaki No:" + on + "'e göre", t: 2.8, districts: [], street: o.street };
      function both() {
        c.sub = "Google'ın gösterdiği yer"; c.how = "";
        road.list = [alt, c]; road.doubt = true; road.why = "Google'da " + a.no + " ile " + on + " numara birbirinden " + dist(far) + " uzak, biri yanlış";
        return road;
      }
      var mah = a.mah && fullQuarter(a.mah); if (!mah) return both();
      return Promise.all([at(alt.ll), at(c.ll)]).then(function (d) {   // yazılan mahalle hangisini tutuyor?
        var x = inQuarter(mah, d[0]), y = inQuarter(mah, d[1]);
        if (x === y) return both();
        if (x) road.list = [alt];
        return road;
      });
    });
  }
  // Google ana caddelerde mahalle vermez, aynı numara caddenin başka mahalledeki ucunda çıkabilir.
  // Bulunan noktanın mahallesi yazılanla tutmuyorsa (120 m çevresi dahil) kendiliğinden kullanma, sor.
  function sameQuarter(road, a) {
    var c = road && road.list.length === 1 && !road.doubt ? road.list[0] : null, mah = a.mah && fullQuarter(a.mah);
    if (!c || !mah || !c.ll || c.districts.length) return Promise.resolve(road);
    function ok(d) { return inQuarter(mah, d); }
    return at(c.ll).then(function (d) {
      if (!d.length || ok(d)) return road;
      var x = c.ll[0], y = c.ll[1], dx = 120 / 85580, dy = 120 / 110540;
      return Promise.all([[x + dx, y], [x - dx, y], [x, y + dy], [x, y - dy]].map(at)).then(function (n) {
        if (n.some(ok)) return road;                             // iki mahallenin sınırında
        var other = d[d.length - 1];
        return geocode({ geocode: [CFG.city, a.road].join(", ") }).catch(function () { return []; }).then(function (l) {
          var s = l.filter(function (v) { return v.kind === "street" && v.ll && inside(v.ll) && sameRoad(a, v.street || v.title) >= 0.85; })[0];
          return s ? at(s.ll).then(function (sd) { return ok(sd) ? s : null; }) : null;
        }).then(function (s) {
          c.sub = other + " tarafında"; c.how = "";
          road.list = s ? [Object.assign({}, s, { title: (s.title || a.road) + ", " + mah + " Mah. kısmı", sub: "Kapı no kesin değil, müşteriye sor", near: true, how: "" }), c] : [c];
          road.doubt = true; road.why = (a.no ? a.no + " numara " : "Bulunan yer ") + other + "'de çıkıyor, adreste " + mah + " yazıyor";
          return road;
        });
      });
    });
  }
  function searchPlace(name, a) {
    var core = name.split(/\s+/).filter(function (w) { return !/^(market|marketi|supermarket|magaza|magazasi|sube|subesi)$/.test(plain(w)); }).join(" ") || name;   // "Şok Market" ile "Şok" aynı
    var near = a && (a.road || a.mah && a.mah + " Mah");
    // Adreste mahalle ya da yol da yazıyorsa sonuç ona uymalı
    function fits(c) {
      if (a && a.road && c.street && sameRoad(a, c.street) >= 0.85) return true;
      return !!(a && a.mah) && (c.districts.length ? c.districts : [c.sub]).some(function (d) { return sim(a.mah, d) >= 0.85; });
    }
    function strongIn(r) { return r.some(function (c) { return sim(core, c.title) >= 0.85 && (!near || fits(c)); }); }
    return suggest(near ? core + ", " + near : name).then(function (r) {
      return near && !strongIn(r) ? suggest(name).then(function (x) { return r.concat(x); }) : r;
    }).then(function (r) {
      return near && core !== name && !strongIn(r) ? suggest(core).then(function (x) { return r.concat(x); }) : r;
    }).then(function (r) {
      r.forEach(function (c) { c.s = Math.max(sim(name, c.title, true), sim(core, c.title, true)); c.cover = Math.max(sim(name, c.title), sim(core, c.title)); if (!c.biz && words(name).some(function (w) { return words(c.title).some(function (x) { return near1(w, x) >= 0.85; }); })) c.cover = Math.max(c.cover, sim(name, c.title + " " + c.districts.join(" "))); });
      var strong = r.filter(function (c) { return c.cover >= 0.85; }), weak = r.filter(function (c) { return c.cover >= 0.45; });
      var sure = !near, match = near ? strong.filter(fits) : [];
      if (match.length) { strong = match; sure = true; }
      function best(x, y) { return y.s - x.s || (x.m || 0) - (y.m || 0); }
      return { strong: uniq(strong).sort(best), weak: uniq(weak).sort(best), sure: sure };
    });
  }
  function one(c, near, label) { return { st: near || c.near ? "near" : "found", ll: c.ll, title: c.title, how: label || c.how || "" }; }
  function ask(list, why) { list = oneRow(list); return { st: "ask", list: list.slice(0, 10), why: why }; }
  function settle(c, others) {                                  // tek işletme adayı: koordinatını al
    return resolve(c).then(function (r) { return r && inside(r.ll) ? one(r, false, r.near ? "İşletmenin sokağı" : "İşletme adından bulundu") : others.length ? ask(others, "Emin olamadım, seç") : { st: "none" }; });
  }
  function loose(list) { var r = ask(list, "Tam eşleşme yok, benzerleri"); r.weak = true; return r; }

  // ------------------------------------------------------------------ imla düzeltme
  var SHORT = { etp: "etap", etab: "etap", blk: "blok", mrkz: "merkez", mrkezi: "merkezi", hst: "hastanesi", hast: "hastanesi", cadde: "caddesi", soka: "sokak", skk: "sokak", aprt: "apt", aptt: "apt", dai: "daire", tki: "toki", cadd: "cad", cdd: "cad", cadesi: "caddesi", mhl: "mah", mahl: "mah", mhll: "mah", mhlesi: "mahallesi", skak: "sokak", sokk: "sokak", apr: "apt", ecz: "eczanesi", eczne: "eczanesi", unv: "üniversitesi", krsi: "karşısı", krsisi: "karşısı", yanii: "yanı", kt: "kat", dre: "daire", numra: "numara", nmra: "numara", bulvr: "bulvarı", sitsi: "sitesi", hstn: "hastanesi", okl: "okulu", krs: "karşısı", yni: "yeni" };
  var KNOWN = ("adliye adliyesi hastanesi hastahanesi=hastanesi hastane ilkokulu ortaokulu lisesi okulu üniversitesi yurdu eczanesi merkezi konutları apartmanı sitesi caddesi sokak sokağı bulvarı mahallesi daire karşısı arkası bitişiği üstü " +
    "belediyesi valiliği müdürlüğü emniyet jandarma karakolu postane itfaiye otogar terminal stadyum pazarı çarşısı market mağazası restoran lokantası pastanesi fırını kasabı kuaför kuaförü berber lastik mobilya mermer inşaat elektrik " +
    "petrol galeri servisi sanayi fabrika camii kursu kreş anaokulu kütüphane öğretmenevi mezarlığı kavşağı köprüsü istasyonu benzinlik lojmanları muhtarlığı sigorta emlak çıkmazı kargo stadı köşesi yakınında yanında karşısında arkasında çaprazı misafirhane otel düğün salonu durağı etap blok").split(" ").map(function (x) { var p = x.split("="); return { k: fold(p[0]), v: p[1] || p[0], alias: !!p[1] }; })
    .concat(CFG.quarters.join(" ").split(" ").filter(function (x) { return x.length > 5; }).map(function (x) { return { k: fold(x), v: x, q: true }; }));   // kısa mahalle adları kişi adına benzer: "Kemal" -> "Cemal" olmasın
  var ORDER = { birinci: 1, ikinci: 2, ucuncu: 3, dorduncu: 4, besinci: 5, altinci: 6, yedinci: 7, sekizinci: 8, dokuzuncu: 9, onuncu: 10 };
  // Yalnız genel kelimeleri ve mahalle adlarını düzeltir; işletme ve kişi adlarına dokunmaz
  function correct(raw) {
    var s = String(raw || "");
    s = s.replace(/(\d+)\s*['’.]?\s*(?:inci|ıncı|nci|ncı|uncu|üncü|ncu|ncü)(?=\s|$)/gi, "$1.");
    s = s.replace(/(\d+)\s*(?:numara|nolu|no'lu|numaralı|nr)(?=\s|$|[,.])/gi, "No $1 ");
    s = s.replace(/([a-zçğıöşü]{4,})(mahallesi|mah|mh)\.?(?=\s|$)/gi, "$1 $2.");
    s = s.replace(/([a-zçğıöşü]{4,})(caddesi|cad|sokağı|sokak)\.?(?=\s|$|\d)/gi, "$1 $2 ");
    return s.split(/(\s+|[,;()\/])/).map(function (tok, at, all) {
      var k = fold(tok).replace(/[^a-z0-9]/g, "");
      if (ORDER[k]) return ORDER[k] + ".";
      if (SHORT[k]) return SHORT[k];
      if (k.length < 4 || /\d/.test(k)) return tok;
      var own = fold(owner(tok)); if (own !== fold(tok) && own.length > 3 && KNOWN.some(function (w) { return w.k.indexOf(own) === 0; })) return tok;   // "fırının", "eczanenin"
      var best = null;
      for (var i = 0; i < KNOWN.length; i++) {
        var w = KNOWN[i]; if (w.k === k) return w.alias ? w.v : tok;
        if (w.k.indexOf(k) === 0 && k.length > 4 && w.k.length - k.length < 3) return tok;      // "eczane", "fırın", "apartman" zaten doğru
        var lim = w.k.length >= 8 ? 2 : 1; if (w.k.length < 5 || Math.abs(w.k.length - k.length) > lim) continue;
        var d = lev(k, w.k); if (d <= lim && (d < 2 || k.charAt(0) === w.k.charAt(0)) && (!best || d < best.d)) best = { d: d, v: w.v, q: w.q };
      }
      // "Kasap Sokak", "Yurt Apt": ekin önündeki kelime özel addır, genel kelimeye çevirme (mahalle adları hariç)
      var next = ""; for (var j = at + 1; j < all.length && !next; j++) next = plain(all[j]);
      if (best && !best.q && KINDW.test(next) && !KINDW.test(plain(best.v))) return tok;
      return best ? best.v : tok;
    }).join("").replace(/\s+/g, " ").trim();
  }

  // ------------------------------------------------------------------ adresin tamamı tutmazsa parça parça dene
  // Bu kalıplar fold() edilmiş yazıda aranır (DAİRE, KARŞISI gibi büyük harfler de tutsun diye)
  var BESIDE = new RegExp("\\s" + LOC + "(?=\\s|$|[.,])[\\s.,]*");
  var COMMON = /^(yeni|eski|buyuk|kucuk|merkez|toki|etap|blok|site|sitesi|apt|apartmani|konutlari|evleri|ev|is|isyeri|merkezi|hani|kapi|giris|zemin|bina|binasi|market|bakkal|okul|okulu|camii|cami|hastane|hastanesi|sanayi|carsi|pasaj|pasaji|oto|usta|bey|hanim|nolu|numara|no|ve|ile)$/;
  function detail(s) {                                          // kapı içi ayrıntılar yeri değiştirmez
    s = String(s);
    [/(?:^|[\s,;\/])(?:daire|dai|da|d|ic kapi)\s*[:.]?\s*(?:no\s*[:.]?\s*)?(?:z\s*)?\d+(?![\d\-\/])/, new RegExp("(?:^|[\\s,;\\/])(?:kat\\s*[:.]?\\s*(?:-?\\d+|zemin|z)|\\d+\\s*[.]?\\s*kat|" + FLOOR + "\\s*[.]?\\s*kati?)(?=\\s|$|[,.])")].forEach(function (x) {
      for (var m; (m = x.exec(fold(s)));) s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
    });
    return s.replace(/\s+/g, " ").trim();
  }
  function numbers(s) { return (fold(s).match(/\d+/g) || []).map(Number); }
  function oneRow(list) {                                       // aynı sokağın her kapısını ayrı seçenek yapma
    var seen = {};
    return list.filter(function (c) { var k = c.street && !c.biz && !c.ll ? plain(c.street + c.districts.join("")) : plain(c.title + c.sub); if (seen[k]) return false; seen[k] = 1; return true; });
  }
  function relax(a) {
    if (a.road && !a.place) return Promise.resolve(null);       // sokak yazıyor ama Google'da yok: ilgisiz yer önerme
    var full = detail(a.raw), tries = 0;
    // 1) Site / TOKİ blokları: "Taksim Toki 1.Etap K6-3" -> Google "K 6. Tipi 1. Etap, No:3"
    function blocks() {
      var want = numbers(full); if (!want.length || a.road) return Promise.resolve(null);
      return geocode({ geocode: CFG.city + ", " + full }).then(function (r) {
        var skip = words(CFG.city), ok = r.filter(function (c) {
          if (c.kind !== "house") return false;
          var all = c.title + " " + c.districts.join(" "), have = numbers(all), by = function (x, y) { return x - y; };
          return want.slice().sort(by).join() === have.sort(by).join() && words(full).some(function (w) { return !/\d/.test(w) && skip.indexOf(w) < 0 && words(all).some(function (x) { return near1(w, x) >= 0.85; }); });
        });
        ok = uniq(ok);
        var etap = /(\d+)\s*\.?\s*etap/.exec(fold(full));
        if (etap) ok = ok.filter(function (c) { var e = /(\d+)\s*\.?\s*etap/.exec(fold(c.title)); return e && e[1] === etap[1]; });
        if (etap && !ok.length) {                                // blok bilinmiyor: en azından doğru etap
          return suggest(etap[1] + ". etap küme evler", "street").then(function (l) {
            l = oneRow(l.filter(function (c) { var e = /(\d+)\s*\.?\s*etap/.exec(fold(c.title)); return e && e[1] === etap[1] && (!a.mah || c.districts.some(function (d) { return sim(a.mah, d) >= 0.85; })); }));
            if (l.length !== 1) return l.length ? ask(l, "Blok bulunamadı, etabı seç") : null;
            return resolve(l[0]).then(function (c) { return c && inside(c.ll) ? one(c, true, "Blok bulunamadı, etabın bir noktası") : null; });
          });
        }
        if (ok.length === 1) { ok[0].near = false; return one(ok[0], false, "Blok ve kapı tuttu"); }
        return ok.length ? ask(ok, "Aynı adda birden fazla yer var") : null;
      });
    }
    // Bir adı ara: tek güçlü sonuç -> kullan, birden çok -> sor
    function name(text, sure, how) {
      if (plain(text).length < 3 || tries >= 5) return Promise.resolve(null);
      tries++;
      return searchPlace(text, null).then(function (p) {
        var st = oneRow(p.strong);
        if (!st.length) return null;
        if (st.length === 1 && st[0].biz && st[0].s >= 0.88 && sure) return resolve(st[0]).then(function (r) { return r && inside(r.ll) ? one(r, how === "near", how === "near" ? "Tarifteki yer: " + r.title : "İşletme adından bulundu") : null; });
        return ask(st, "\"" + text + "\" için bulunanlar");
      });
    }
    // 2) "Yeni adliye yanı Turan Mermer": asıl yer tarif kelimesinden sonra, komşusu önce
    function beside() {
      var m = BESIDE.exec(fold(full)); if (!m) return Promise.resolve(null);
      var target = placeName(full.slice(m.index + m[0].length)).name, mark = owner(full.slice(0, m.index).trim());
      return (target ? name(target, true) : Promise.resolve(null)).then(function (r) {
        return r || name(mark, true, "near").then(function (x) {
          return x || !/\s/.test(mark) ? x : suggest(mark).then(function (l) {   // "yeni adliye" -> "Erzincan Adalet Sarayı": adı tutmuyor ama Google tek sonuç veriyor
            l = l.filter(function (c) { return c.biz; }); return l.length && l.length < 4 ? ask(l, "\"" + mark + "\" için bulunanlar") : null;
          });
        });
      });
    }
    // 3) Kod ve ekleri at, sonra sondan ve baştan kısalt: "Taksim Toki 1. Etap K6-3" -> "Taksim Toki"
    function shorter() {
      var w = without(full, DESC).split(/[\s,;()]+/).filter(function (x) { return plain(x) && !/\d/.test(x) && !/^(etap|blok|no|numara|daire|kat)$/.test(plain(x)) && !BESIDE.test(" " + fold(x)); });
      var list = [], city = plain(CFG.city);
      w = w.filter(function (x) { return plain(x) !== city; });
      if (w.length > 6) w = w.slice(0, 6);
      function add(x) {
        var s = x.join(" "), real = x.filter(function (y) { return plain(y).length > 3 && !COMMON.test(plain(y)); });
        if (real.length && list.indexOf(s) < 0 && plain(s) !== plain(a.place || a.raw)) list.push(s);
      }
      add(w);
      for (var n = w.length - 1; n >= 2; n--) { add(w.slice(0, n)); add(w.slice(w.length - n)); }
      var i = 0;
      return (function next() { return i >= list.length ? Promise.resolve(null) : name(list[i++], false).then(function (r) { return r || next(); }); })();
    }
    // Kelime kelime sor, bulunanları adın tamamına göre puanla: Google'ın tanımadığı yazım hataları için
    function pieces() {
      var text = without(full, DESC).replace(/\s*,\s*/g, " ").replace(/\S*\d\S*/g, " ").replace(/\s+/g, " ").trim(), w = text.split(/[\s,;()]+/).filter(function (x) { return plain(x).length > 3; });
      if (w.length < 2 || w.length > 5) return Promise.resolve(null);
      w.sort(function (x, y) { return (COMMON.test(plain(x)) ? 1 : 0) - (COMMON.test(plain(y)) ? 1 : 0) || y.length - x.length; });
      return Promise.all(w.slice(0, 3).map(function (x) { return suggest(x, "biz").catch(function () { return []; }); })).then(function (ls) {
        var l = [].concat.apply([], ls); l.forEach(function (c) { c.s = sim(text, c.title, true); c.cover = sim(text, c.title); });
        l = uniq(l.filter(function (c) { return c.cover >= 0.78; })).sort(function (x, y) { return y.s - x.s; });
        return l.length ? ask(l, "Bunu mu demek istedi?") : null;
      });
    }
    // 4) Halk adı: "yeni adliye" -> "Erzincan Adalet Sarayı". Adı tutmadığı için yalnızca sorulur.
    function alias() {
      return suggest(full).then(function (l) { l = l.filter(function (c) { return c.biz; }); return l.length && l.length < 4 ? ask(l, "Bunu mu demek istedi?") : null; });
    }
    return blocks().then(function (r) { return r || beside(); }).then(function (r) { return r || alias(); }).then(function (r) { return r || pieces(); }).then(function (r) { return r || shorter().then(function (x) { if (x) x.weak = true; return x; }); });
  }
  function score(r) { return !r ? -1 : { found: 5, near: 4, ask: r.weak ? 1 : 3, none: 0 }[r.st] || 0; }
  function once(a) {
    return look(a).then(function (r) {
      if (r.st === "none" && a.road && !r.why) r.why = "Bu sokak Google'da bulunamadı.";
      return r.st === "none" || r.weak ? relax(a).then(function (x) {
        if (x && x.ll && a.road && a.no) x = ask([{ title: x.title, sub: x.how || "", ll: x.ll, past: true }], "Yazılan cadde bulunamadı, tarifteki yer bu olabilir");   // açık adres dururken işletmeye kendiliğinden gitme
        if (!(score(x) > score(r))) return r; if (r.only && x.st === "ask") x.list = x.list.slice(0, 9).concat(r.only); return x; }) : r;
    }).then(function (r) { if (r.st === "found" && a.beside && !a.no) { r.st = "near"; r.how = "Tarifteki yer: " + r.title; } return r; }).then(function (r) {
      // Bulunan yer yazılan mahallede mi? (yol sonuçları sameQuarter içinde bakıldı)
      var mah = a.mah && fullQuarter(a.mah);
      if (!r.ll || !mah || a.checked) return r;
      return geocode({ geocode: r.ll[0].toFixed(6) + "," + r.ll[1].toFixed(6), kind: "district", results: 1 }).then(function (l) {
        var d = l[0] && l[0].districts || [];
        if (!d.length || d.some(function (x) { return sim(mah, x) >= 0.85; })) return r;
        return ask([{ title: r.title, sub: d[d.length - 1] + " tarafında", ll: r.ll, past: true }], "Adreste " + mah + " yazıyor, bulunan yer " + d[d.length - 1] + "'de");
      }, function (e) { if (e.kind === "net" || e.kind === "budget") return r; throw e; });
    });
  }
  // Adresin farklı okunuşlarını sırayla dener; ilk kesin sonuçta durur
  function find(raw, customer) {
    budget = 24;
    var forms = [parse(raw)], fixed = correct(raw);
    if (plain(fixed) !== plain(raw)) forms[forms.length ? 1 : 0] = parse(fixed);
    var a = forms[forms.length - 1];
    if (!a.mah && !a.road && a.place) {                         // "Şok Kızılay"
      var qt = quarter(a.place, true);
      if (qt && plain(qt.rest).length > 1) { var b = parse(fixed); b.mah = qt.name; b.place = qt.rest; forms.push(b); }
    }
    // Yol eki yazılmamış: "ordu çiğköftem", "halitpaşa no 17", "kızılay 512 no 5"
    if (!a.road && !/\b(?:etap|toki|blok|site|sitesi|koyu)\b/.test(plain(fixed))) {
      var ft = fold(fixed), im = null, main = "";
      CFG.mains.forEach(function (x) {
        var w = words(x), z = new RegExp("(?:^|[\\s,.])(" + w.join("\\s*") + ")(?=[\\s,.]|$)").exec(ft), left = z && plain(fixed.slice(z.index + z[0].length));
        if (z && !main && (a.no || left && !COMMON.test(left) && !KNOWN.some(function (k) { return k.k === left; }) && left.length > 3)) { im = z; main = x; }
      });
      if (im) forms.push(parse(fixed.slice(0, im.index) + " " + main + " " + fixed.slice(im.index + im[0].length)));
      else if ((im = /(^|[\s,.])(\d{2,4}(?:\/\d{1,3})?)[\s.,]+(?=(?:no|n|numara)\b)/.exec(ft))) forms.push(parse(fixed.slice(0, im.index) + " " + im[2] + ". Sokak " + fixed.slice(im.index + im[0].length)));
      if (im) forms.unshift(forms.pop());
    }
    // İmla düzeltildiyse önce düzeltilmişi dene: hem daha doğru hem daha az istek
    if (forms.length > 1 && plain(fixed) !== plain(raw) && !im) forms.push(forms.shift());
    var best = null, i = 0;
    function spent(e) { if (e.kind === "budget") return best || { st: "none" }; throw e; }
    return (function next() {
      if (i >= forms.length) return Promise.resolve(best);
      return once(forms[i++]).catch(spent).then(function (r) { if (score(r) > score(best)) best = r; return score(best) >= 4 ? best : next(); });
    })().then(function (r) {
      // Son çare: sipariş adı bir işletme olabilir. Kendiliğinden kullanılmaz, sorulur.
      var n = String(customer || "").trim(), w = plain(n).split(" ");
      if (score(r) > 0 || w.length < 2 || /\b(bey|hanim|hnm|abi|abla|hoca)\b/.test(plain(n))) return r;
      return searchPlace(n, null).then(function (p) { var s = p.strong.filter(function (c) { return c.biz; }); return s.length && s.length < 5 ? ask(s, "Sipariş adından bulundu") : r; }).catch(spent);
    }).then(function (r) { budget = 99; return r; }, function (e) { budget = 99; throw e; });
  }
  function look(a) {
    return (a.road ? searchRoad(a).then(function (x) { if (x) a.checked = true; return opposite(x, a); }).then(function (x) { return sameQuarter(x, a); }) : Promise.resolve(null)).then(function (road) {
      var name = a.place || (!a.road && !a.mah ? a.raw : "");
      if (road && road.list.length === 1 && !road.doubt && !road.list[0].near) return one(road.list[0]);
      // Açık adres (cadde + kapı no) yazıyorsa yer o adrestir: yanındaki işletme adı ancak tariftir, aramaya karışmaz
      if (road && a.no && (road.doubt || road.list.length > 1)) return ask(road.list, road.why || "Aynı adda birden fazla yer var");
      if (!name) {
        if (!road) return { st: "none", why: a.mah && !a.road ? "Adreste yalnızca mahalle yazıyor." : "" };
        return road.list.length === 1 && !road.doubt ? one(road.list[0]) : ask(road.list, road.why || "Aynı adda birden fazla yer var");
      }
      return searchPlace(name, a).catch(function (e) { if (road) return { strong: [], weak: [] }; throw e; }).then(function (p) {
        var rl = road ? road.list : [];
        if (!road) {
          // Adında fazladan kelimeler varsa ("... Hastanesi İnşaatı") kendiliğinden seçme
          if (p.strong.length === 1 && p.strong[0].s >= 0.88 && p.sure) return settle(p.strong[0], p.weak);
          if (!p.sure && p.strong.length) return ask(p.strong, "Yazılan mahalle ya da sokakta bulunamadı, başka yerde var");
          if (p.strong.length === 1) return loose(p.weak);
          if (p.strong.length) return ask(p.strong, "Aynı adda birden fazla yer var");
          return p.weak.length ? loose(p.weak) : { st: "none" };
        }
        // İşletme yazılan caddenin üstündeyse caddenin ortası değil işletmenin kendisi kullanılır
        var on = uniq(p.strong.filter(function (c) { return c.biz && c.street && sameRoad(a, c.street) >= 0.85; }));
        if (on.length === 1 && on[0].s >= 0.88) return resolve(on[0]).then(function (r) { return r && inside(r.ll) ? one(r, false, "Sokak ve işletme adı tuttu") : ask(on.concat(rl), "Emin olamadım, seç"); });
        if (on.length) return ask(on, on.length > 1 ? "Bu caddede birden fazla var" : "Adı tam tutmuyor, burası mı?");
        if (a.no) return one(rl[0]);                             // kapı no Google'da yok: en yakın bina, başka yerdeki işletme değil
        if (p.strong.length === 1 && p.strong[0].s >= 0.88 && rl.length === 1 && !road.doubt) {
          return resolve(p.strong[0]).then(function (r) {        // sokak ile işletme aynı yerdeyse işletmenin noktası daha kesin
            return r && inside(r.ll) && hav(r.ll, rl[0].ll) < 700 ? one(r, false, "Sokak ve işletme adı tuttu") : r && inside(r.ll) ? ask([rl[0], r], "Sokak ve işletme farklı yerlerde") : one(rl[0]);
          });
        }
        if (rl.length === 1 && !road.doubt) {
          if (a.no) return one(rl[0]);
          // İşletme o caddede yok, bina no da yazmıyor: caddenin rastgele bir noktasına kendiliğinden gönderme
          var only = Object.assign({}, rl[0], { sub: "Yalnız cadde biliniyor, kapısını müşteriye sor", how: "" });
          var q = ask(p.strong.concat(only), p.strong.length ? "\"" + name + "\" bu caddede bulunamadı, başka yerdekiler" : "\"" + name + "\" bulunamadı");
          if (!p.strong.length) { q.weak = true; q.only = only; }
          return q;
        }
        return ask(rl.concat(p.strong), road.why || "Aynı adda birden fazla yer var");
      });
    });
  }

  // ------------------------------------------------------------------ durum
  var res = {}, queue = [], running = false, stopUntil = 0, pins = {}, dists = {};
  try { pins = JSON.parse(localStorage.getItem(PINS) || "{}") || {}; } catch (e) {}
  function keyOf(o) { return plain(o && o.address); }
  function hasCoord(o) {
    var p = String(o && o.coordinate || "").split("|"), a = parseFloat(String(p[0]).replace(",", ".")), b = parseFloat(String(p[1]).replace(",", "."));
    return p.length === 2 && isFinite(a) && isFinite(b) && !(a === 0 && b === 0);
  }
  function changed() { try { document.dispatchEvent(new CustomEvent("kv-address")); } catch (e) {} }
  function put(k, r) { r.at = Date.now(); res[k] = r; changed(); if (sheet && sheet.key === k) paint(); }
  function start(k, text, customer) {
    var c = res[k];
    if (c && c.st !== "err" || !k) return;
    res[k] = { st: "busy" }; queue.push([k, text, customer]); pump();
  }
  function pump() {
    if (running || !queue.length) return;
    var wait = stopUntil - Date.now(); if (wait > 0) { setTimeout(pump, wait + 50); return; }
    running = true; var it = queue.shift();
    search(it[1], it[2]).then(function (r) { put(it[0], r); }, function (e) {
      if (e.kind === "limit") stopUntil = Date.now() + 300000;
      put(it[0], { st: "err", kind: e.kind || "net" });
      if (!e.kind) try { console.error("[Adres]", e); } catch (x) {}
    }).then(function () { running = false; setTimeout(pump, 150); });
  }
  // Kendi teslimatlarından öğrenir: müşterinin gönderdiği konum ve kuryenin teslim ettiği nokta. Google sonucu yazılmaz.
  var LEARN = "kv_address_learn_v1", seen = {}, known = {};
  try { known = JSON.parse(localStorage.getItem(LEARN) || "{}") || {}; } catch (e) {}
  function oldKey(text) { return plain(detail(text)).replace(/ /g, ""); }
  // Aynı kapının farklı yazılışları aynı anahtara düşsün: "790. Sokak No:3" = "790 sk 3"
  var CANON = { mahallesi: "mah", mahalle: "mah", mh: "mah", caddesi: "cad", cadde: "cad", cd: "cad", sokagi: "sk", sokak: "sk", sok: "sk", bulvari: "bul", bulvar: "bul", bulv: "bul", blv: "bul", apartmani: "apt", apartman: "apt", no: "", numara: "", bina: "", kapi: "", merkez: "", nolu: "" };
  function keyWords(text) {
    var city = plain(CFG.city);
    return plain(detail(correct(tidy(noPhone(text))))).replace(/(\d)([a-z])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2").split(" ").map(function (w) { return w === city ? "" : CANON[w] != null ? CANON[w] : w; }).filter(Boolean);
  }
  function doorKey(text) { return keyWords(text).join("_").slice(0, 120); }
  // "Migros" gibi birden çok yeri olabilecek kısa adlar kendiliğinden kullanılmaz, önerilir
  function noPhone(s) { return String(s || "").replace(/(?:\+?90|0)?[\s\-(]*5\d{2}[\s\-)]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}/g, " ").replace(/\d{7,}/g, " ").replace(/\s+/g, " ").trim(); }   // adrese yazılmış telefon ortak kayda gitmez
  function vague(text) { var w = keyWords(text); return !/\d/.test(w.join("")) && w.length < 3; }   // aynı binanın farklı daireleri aynı kayıt
  function learn(text, ll, strong) {
    var k = doorKey(text); if (k.length < 6 || !inside(ll) || hav(CFG.shop, ll) < 120) return;
    var o = known[k], now = Date.now();
    if (o && hav(o.ll, ll) < 90) { var n = Math.min(o.n, 8); o.ll = [(o.ll[0] * n + ll[0]) / (n + 1), (o.ll[1] * n + ll[1]) / (n + 1)]; o.n += 1; if (strong) o.s = 1; o.t = now; }
    else if (!o || o.n < 2 || strong && !o.s) known[k] = { ll: ll, n: 1, s: strong ? 1 : 0, t: now };
    else o.n -= 1;                                              // başka yerde teslim edildi: eski kayda güven azalsın
    known[k].ll = known[k].ll.map(function (v) { return +v.toFixed(6); });
    var ks = Object.keys(known); if (ks.length > 1500) ks.sort(function (a, b) { return known[a].t - known[b].t; }).slice(0, 150).forEach(function (x) { delete known[x]; });
    try { localStorage.setItem(LEARN, JSON.stringify(known)); } catch (e) {}
  }
  function recall(text) {
    var k = doorKey(text), o = known[k] || known[oldKey(text)];
    if (!o && k.length > 9) {                                   // "taksimtoki1etapk63" ile bir harf farklı yazım; sayılar aynı olmalı
      var num = numbers(k).join();
      Object.keys(known).some(function (x) { if (Math.abs(x.length - k.length) < 3 && numbers(x).join() === num && 1 - lev(x, k) / Math.max(x.length, k.length) >= 0.92) { o = known[x]; return true; } return false; });
    }
    return o && inside(o.ll) ? o : null;
  }
  // Kuryelerin ortak kayıtları (Firebase places/)
  var waitPlace = {}, placeSeq = 0;
  window.kvPlaceResult = function (id, json) { var w = waitPlace[id]; if (!w) return; delete waitPlace[id]; try { w(JSON.parse(json) || []); } catch (e) { w([]); } };
  function shared(text) {
    var k = doorKey(text);
    if (k.length < 6 || !window.Android || typeof Android.placeGet !== "function") return Promise.resolve([]);
    return new Promise(function (ok) {
      var id = "p" + (++placeSeq); waitPlace[id] = ok;
      setTimeout(function () { if (waitPlace[id]) { delete waitPlace[id]; ok([]); } }, 4000);
      Android.placeGet(id, k);
    }).then(function (l) { return l.map(function (e) { e.ll = [Number(e.lng), Number(e.lat)]; return e; }).filter(function (e) { return inside(e.ll); }); });
  }
  // Farklı kuryelerin kayıtlarını yerlerine göre toplar; bir kurye kaç kez teslim etmiş olursa olsun bir sayılır
  function judge(list) {
    var g = [];
    list.sort(function (a, b) { return b.n - a.n; }).forEach(function (e) {
      var c = g.filter(function (x) { return hav(x.ll, e.ll) < 90; })[0];
      if (c) c.who.push(e); else g.push({ ll: e.ll, who: [e] });
    });
    g.sort(function (a, b) { return b.who.length - a.who.length || b.who[0].t - a.who[0].t; });
    var mine = g.filter(function (c) { return c.who.some(function (e) { return e.me && (e.fix || e.n >= 2); }); })[0];
    var sure = g[0] && g[0].who.length >= 2 && !(g[1] && g[1].who.length >= g[0].who.length) ? g[0] : null;
    return { groups: g, sure: sure || mine || null, mine: !sure && !!mine };
  }
  function whoText(c) { return c.who.length > 1 ? c.who.length + " kurye burada teslim etti" : (c.who[0].me ? "Sen" : c.who[0].by) + (c.who[0].me ? " burada teslim ettin" : " burada teslim etti"); }
  // Önce ortak kayıt, sonra Google; ikisi uyuşmazsa sorulur
  function search(text, customer) {
    return shared(text).then(function (l) {
      var j = judge(l);
      if (j.sure && !vague(text)) return { st: "known", ll: j.sure.ll, title: "", how: whoText(j.sure) };
      var opts = j.groups.slice(0, 4).map(function (c) { return { title: whoText(c), sub: "", ll: c.ll, past: true, fix: c.who.some(function (e) { return e.fix; }) }; });
      return find(text, customer).then(function (r) {
        if (!opts.length) return r;
        if (r.ll) {
          if (opts.some(function (o) { return hav(o.ll, r.ll) < 120; }) || !opts.some(function (o) { return o.fix; }) && r.st === "found") return r;
          return ask(opts.concat({ title: r.title || "Google'ın bulduğu yer", sub: "", how: r.how, ll: r.ll, past: true }), "Kuryenin teslim ettiği yer farklı");
        }
        return ask(opts.concat(r.list || []), r.why || "Kuryelerin teslim ettiği yer");
      });
    });
  }
  function delivered(o) {                                       // teslim kaydırıcısı tamamlandı: telefon kapıdaysa yeri öğren
    var h = o && window.KVMap && KVMap.here && KVMap.here(); if (!h || h.speed > 2.5 || Date.now() - h.at > 30000) return;
    var c = hasCoord(o) ? String(o.coordinate).split("|").map(Number) : null;
    if (c && hav([c[1], c[0]], h.ll) > 400) return;             // siparişin yerinden uzakta teslim basılmış
    var k = keyOf(o), r = res[k], set = pins[k] ? pins[k].ll : r && r.how === "Sen seçtin" ? r.ll : null;
    var fix = !!set && hav(set, h.ll) < 150;                    // yeri kendisi düzeltip orada teslim etti: tek sefer yeter
    learn(o.address, h.ll, fix);
    var dk = doorKey(o.address);
    if (window.Android && typeof Android.placeSave === "function" && dk.length >= 6 && hav(CFG.shop, h.ll) >= 120 && inside(h.ll))
      Android.placeSave(JSON.stringify({ key: dk, a: detail(noPhone(o.address)).slice(0, 160), lat: +h.ll[1].toFixed(6), lng: +h.ll[0].toFixed(6), fix: fix }));
  }
  function current(o) {
    var k = keyOf(o), pin = pins[k], r = res[k];
    if (pin && inside(pin.ll)) return { st: "pin", ll: pin.ll, title: "", how: "Senin işaretlediğin yer" };
    if (r && r.how === "Sen seçtin") return r;
    var m = recall(o.address);
    if (m && (m.s || m.n >= 2) && !vague(o.address)) return { st: "known", ll: m.ll, title: "", how: "Önceki siparişlerden biliniyor" };
    if (m && r && (r.st === "none" || r.st === "ask" && !(r.list[0] && r.list[0].past))) {   // bir kez teslim edilmiş: seçenek olarak öner
      r = res[k] = ask([{ title: "Geçen sefer teslim edilen yer", sub: "", ll: m.ll, past: true }].concat(r.list || []), r.why || "Adresten tam bulunamadı"); r.at = Date.now();
    }
    return r || null;
  }
  function road(ll) {                                           // dükkândan yol mesafesi (diğer siparişlerdeki hesapla aynı)
    return "~" + dist(hav(CFG.shop, ll) * 1.3);
  }
  // Sipariş listesini koordinatla tamamlar. auto: aranmamışları kendiliğinden ara
  function fill(orders, auto) {
    return (orders || []).map(function (o) {
      if (!o) return o;
      if (hasCoord(o)) {
        if (o.address && !seen[o.id]) { seen[o.id] = 1; var q0 = String(o.coordinate).split("|"); learn(o.address, [parseFloat(q0[1].replace(",", ".")), parseFloat(q0[0].replace(",", "."))], true); }
        return o;
      }
      var c = Object.assign({}, o), r, k = keyOf(o);
      if (!k) { c.distance = "Adres yok"; return c; }
      r = current(o);
      if (auto && (!r || r.st === "err" && r.kind === "net" && Date.now() - r.at > 60000)) { start(k, o.address, o.name); r = res[k]; }
      c._loc = r ? r.st : "idle"; c._locHow = r && r.how || ""; c._locN = r && r.list ? r.list.length : 0; c._locErr = r && r.kind || "";
      if (r && r.ll) { c.coordinate = r.ll[1].toFixed(6) + "|" + r.ll[0].toFixed(6); c.distance = road(r.ll); }
      else c.distance = "Konum yok";
      return c;
    });
  }
  // Karttaki satır
  function row(o) {
    if (!o._loc) return "";
    var t = { idle: ["Bu siparişte konum yok", "Konumu bul"], busy: ["Konum adresten aranıyor", ""], found: ["Konum adresten bulundu", "Değiştir"], pin: ["Senin işaretlediğin yer", "Değiştir"], known: [o._locHow || "Önceki siparişlerden biliniyor", "Değiştir"],
      near: ["Yaklaşık konum. " + (o._locHow || ""), "Değiştir"], ask: [o._locN + " olası yer var", "Birini seç"], none: ["Adresten konum bulunamadı", "Elle bul"],
      err: [o._locErr === "key" ? "Google anahtarı çalışmıyor" : o._locErr === "limit" ? "Günlük arama sınırı doldu" : "Konum aranamadı, internet yok", "Elle bul"] }[o._loc];
    return '<div class="kv-loc kv-loc-' + o._loc + '"><span>' + esc(t[0]) + "</span>" + (t[1] ? '<button type="button" data-loc="' + esc(o.id) + '">' + t[1] + "</button>" : "") + "</div>";
  }

  // ------------------------------------------------------------------ seçim penceresi
  var sheet = null, typed = 0;
  function msg(t) { if (window.Android && Android.showMessage) Android.showMessage(t); }
  function point(text) {                                         // "39.75, 39.49" ya da Google Haritalar bağlantısı
    var s = String(text || ""), m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s) || /[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(s) || /^\s*(-?\d{1,2}[.,]\d{3,})\s*[,;|\s]\s*(-?\d{1,3}[.,]\d{3,})\s*$/.exec(s);
    return m ? [parseFloat(m[2].replace(",", ".")), parseFloat(m[1].replace(",", "."))] : null;
  }
  function savePin(k, ll) {
    pins[k] = { ll: [+ll[0].toFixed(6), +ll[1].toFixed(6)], t: Date.now() };
    var ks = Object.keys(pins); if (ks.length > 300) ks.sort(function (a, b) { return pins[a].t - pins[b].t; }).slice(0, ks.length - 300).forEach(function (x) { delete pins[x]; });
    try { localStorage.setItem(PINS, JSON.stringify(pins)); } catch (e) {}
    changed();
  }
  function dropPin(k) { if (!pins[k]) return; delete pins[k]; try { localStorage.setItem(PINS, JSON.stringify(pins)); } catch (e) {} }
  function rows(list) {
    return list.map(function (c, i) {
      var m = c.ll ? hav(CFG.shop, c.ll) : c.m;
      return '<button type="button" class="courier-row" data-i="' + i + '"><span class="courier-copy"><b>' + esc(c.title) + "</b><small>" + esc([c.sub && c.sub !== c.title ? c.sub : "", c.how].filter(Boolean).join(". ")) + "</small></span>" +
        (m != null ? '<span class="kv-loc-m">' + dist(m) + "</span>" : "") + "</button>";
    }).join("");
  }
  function paint() {
    if (!sheet) return;
    var r = res[sheet.key], box = sheet.el.querySelector(".courier-list"), note = "";
    if (sheet.list) { box.innerHTML = rows(sheet.list) || '<p class="courier-empty">9 km içinde böyle bir yer yok. Haritadan işaretleyebilirsin.</p>'; return; }
    if (!r || r.st === "busy") note = "Adresten aranıyor...";
    else if (r.list) { box.innerHTML = '<p class="kv-loc-why">' + esc(r.why) + "</p>" + rows(r.list); return; }
    else if (r.st === "err") note = r.kind === "key" ? "Google anahtarı kabul edilmedi. Haritadan işaretleyebilirsin." : r.kind === "limit" ? "Google'ın günlük arama sınırı doldu. Haritadan işaretleyebilirsin." : "İnternet bağlantısı yok ya da Google'a ulaşılamadı.";
    else if (r.st === "none") note = (r.why || "Adresten bulunamadı.") + " Yukarıya yazarak ara ya da haritadan işaretle.";
    else note = "Şu an kullanılan: " + (r.title || "") + (r.how ? " (" + r.how + ")" : "") + ". Doğru değilse yukarıya yazıp ara.";
    box.innerHTML = '<p class="courier-empty">' + esc(note) + "</p>";
  }
  function close() { if (!sheet) return false; clearTimeout(typed); sheet.el.remove(); sheet = null; return true; }
  function choose(c) {
    if (c.past) { var pk = sheet.key; close(); put(pk, { st: "near", ll: c.ll, title: c.title, how: "Sen seçtin" }); return msg("Konum ayarlandı."); }
    var s = sheet, k = s.key; if (s.busy) return; s.busy = true; s.el.classList.add("is-busy");
    resolve(c).then(function (r) {
      if (sheet !== s) return;
      s.busy = false; s.el.classList.remove("is-busy");
      if (!r || !inside(r.ll)) return msg("Bu yerin konumu alınamadı. Başka birini seç ya da haritadan işaretle.");
      dropPin(k); close(); put(k, one(r, false, "Sen seçtin")); msg("Konum ayarlandı: " + r.title);
    }, function () { if (sheet === s) { s.busy = false; s.el.classList.remove("is-busy"); } msg("Konum alınamadı, tekrar dene."); });
  }
  function onMap(k, title, ll) {
    if (!window.KVMap || !KVMap.pick) return msg("Harita açılamadı.");
    KVMap.pick({ title: title, start: ll || CFG.shop, done: function (p) {
      if (!inside(p)) { msg("Bu nokta dükkândan 9 km'den uzak."); return false; }
      savePin(k, p); msg("Konum kaydedildi."); return true;
    } });
  }
  function type(v) {
    budget = 99;
    clearTimeout(typed); v = v.trim(); var s = sheet, ll = point(v);
    if (ll) { s.list = inside(ll) ? [{ title: "Bu noktayı kullan", sub: ll[1].toFixed(5) + ", " + ll[0].toFixed(5), ll: ll, own: true }] : []; return paint(); }
    if (v.length < 3) { s.list = null; return paint(); }
    typed = setTimeout(function () {
      suggest(v).then(function (r) { if (sheet === s && s.input.value.trim() === v) { s.list = r; paint(); } }, function (e) { if (sheet === s) { s.list = null; s.el.querySelector(".courier-list").innerHTML = '<p class="courier-empty">' + (e.kind === "key" ? "Geosuggest anahtarı kabul edilmedi." : "Arama yapılamadı, tekrar dene.") + "</p>"; } });
    }, 450);
  }
  function openSheet(o) {
    close(); var k = keyOf(o); if (!k) return msg("Bu siparişte adres yazmıyor.");
    if (!res[k] || res[k].st === "err") start(k, o.address, o.name);
    var el = document.createElement("div"); el.id = "addressSheet"; el.className = "courier-backdrop";
    el.innerHTML = '<section class="courier-sheet" role="dialog" aria-modal="true" aria-label="Konumu bul"><div class="courier-head"><div><h2>Hangisine gideceksin?</h2><p>' + esc(o.address) + "</p></div>" +
      '<button type="button" class="courier-close" aria-label="Kapat">✕</button></div>' +
      '<input class="kv-loc-q" id="kvLocQ" autocomplete="off" placeholder="İşletme, sokak ya da koordinat yaz" aria-label="Yer ara"><div class="courier-list"></div>' +
      '<div class="kv-loc-more"><button type="button" data-map="1">Haritadan işaretle</button><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(o.address + " " + CFG.city) + '">Google\'da ara</a></div></section>';
    sheet = { el: el, key: k, list: null, input: el.querySelector("input") };
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".courier-close")) return close();
      if (e.target.closest("[data-map]")) { var r = current(o); close(); return onMap(k, o.address, r && r.ll); }
      var b = e.target.closest("[data-i]"); if (!b) return;
      var c = (sheet.list || res[k].list)[+b.getAttribute("data-i")];
      if (c.own) { close(); savePin(k, c.ll); msg("Konum kaydedildi."); } else choose(c);
    });
    sheet.input.addEventListener("input", function () { type(this.value); });
    document.body.appendChild(el); paint();
  }

  // ------------------------------------------------------------------ Ayarlar > Öğrenilen yerler (yönetici)
  var places = null;
  window.kvPlaceList = function (json) { if (!sheet || !sheet.places) return; places = json == null ? null : JSON.parse(json).sort(function (a, b) { return b.t - a.t; }); sheet.places(); };
  function openPlaces() {
    close(); places = undefined;
    if (!window.Android || typeof Android.placeList !== "function") return msg("Bunun için yeni APK gerekiyor.");
    var el = document.createElement("div"); el.id = "addressSheet"; el.className = "courier-backdrop";
    el.innerHTML = '<section class="courier-sheet" role="dialog" aria-modal="true" aria-label="Öğrenilen yerler"><div class="courier-head"><div><h2>Öğrenilen yerler</h2><p>Kuryelerin teslim ettiği yerler. Yanlış olanı sil, kimse görmez.</p></div>' +
      '<button type="button" class="courier-close" aria-label="Kapat">✕</button></div><input class="kv-loc-q" id="kvLocP" autocomplete="off" placeholder="Adres ya da kurye ara" aria-label="Ara"><div class="courier-list"></div><div class="kv-loc-more" style="display:none"><button type="button" data-all="1"></button></div></section>';
    var input = el.querySelector("input"), box = el.querySelector(".courier-list"), more = el.querySelector(".kv-loc-more"), shown = [], armed = false;
    function draw() {
      if (sheet && sheet.el !== el) return;
      armed = false;
      if (!places) { box.innerHTML = '<p class="courier-empty">' + (places === null ? "Okunamadı. Yeni Firebase kurallarının yayında olduğunu kontrol et." : "Yükleniyor...") + "</p>"; more.style.display = "none"; return; }
      var v = plain(input.value);
      shown = places.filter(function (e) { return !v || plain(e.a + " " + e.by).indexOf(v) >= 0; });
      box.innerHTML = shown.slice(0, 100).map(function (e, i) {
        return '<div class="courier-admin"><span class="courier-copy"><b>' + esc(e.a) + "</b><small>" + esc(e.by) + ", " + e.n + " teslim" + (e.fix ? ", yeri düzeltti" : "") + ", " + new Date(e.t).toLocaleDateString("tr-TR") +
          ' <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + Number(e.lat) + "," + Number(e.lng) + '">haritada gör</a></small></span><button type="button" data-del="' + i + '">Sil</button></div>';
      }).join("") || '<p class="courier-empty">' + (v ? "Bulunamadı." : "Henüz kayıt yok. Kuryeler teslim ettikçe burada birikir.") + "</p>";
      var by = shown[0] && shown[0].by, same = v && shown.length > 1 && shown.every(function (e) { return e.by === by; });
      more.style.display = same ? "" : "none"; if (same) more.querySelector("button").textContent = by + ": " + shown.length + " kaydın hepsini sil";
    }
    function drop(list) { Android.placeRemove(JSON.stringify(list.map(function (e) { return [e.key, e.uid]; }))); places = places.filter(function (e) { return list.indexOf(e) < 0; }); draw(); }
    sheet = { el: el, key: "", list: null, input: input, places: draw };
    input.addEventListener("input", draw);
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".courier-close")) return close();
      var d = e.target.closest("[data-del]"), all = e.target.closest("[data-all]");
      if (d) drop([shown[+d.getAttribute("data-del")]]);
      if (all) { if (!armed) { armed = true; all.textContent = "Emin misin? Silmek için tekrar bas"; } else drop(shown.slice()); }
    });
    document.body.appendChild(el); draw(); Android.placeList();
  }

  // ------------------------------------------------------------------ Ayarlar > Adres dene (yönetici): siparişsiz deneme
  function openTest() {
    close(); budget = 99; memo = {};
    var el = document.createElement("div"); el.id = "addressSheet"; el.className = "courier-backdrop";
    el.innerHTML = '<section class="courier-sheet" role="dialog" aria-modal="true" aria-label="Adres dene"><div class="courier-head"><div><h2>Adres dene</h2><p>Siparişlere dokunmaz. Uygulamanın kullandığı yoldan gerçek Google\'e sorar.</p></div>' +
      '<button type="button" class="courier-close" aria-label="Kapat">✕</button></div><div class="kv-loc-keys"><p data-k="g">Geocoder anahtarı: deneniyor</p><p data-k="s">Geosuggest anahtarı: deneniyor</p></div>' +
      '<form><input class="kv-loc-q" id="kvLocT" autocomplete="off" placeholder="Örnek: İnönü Mah. Ordu Cad. No 14" aria-label="Adres"><button class="kv-loc-go" type="submit">Konumu bul</button></form><div class="courier-list"></div></section>';
    var me = sheet = { el: el, key: "", list: null, input: el.querySelector("input") }, out = el.querySelector(".courier-list"), go = el.querySelector(".kv-loc-go");
    function why(e) {
      return (e.kind === "key" ? "Google kabul etmedi" : e.kind === "limit" ? "Günlük sınır dolmuş" : "Google'a ulaşılamadı") + (e.code ? " (" + e.code + (e.text ? ", " + e.text : "") + ")" : "");
    }
    function key(k, name, p) {
      var row = el.querySelector('[data-k="' + k + '"]');
      p.then(function (r) { row.className = "ok"; row.textContent = name + ": çalışıyor"; }, function (e) { row.className = "bad"; row.textContent = name + ": " + why(e); });
    }
    key("g", "Adres araması", geocode({ geocode: CFG.city, results: 1 })); key("s", "İşletme araması", suggest("market"));
    el.addEventListener("click", function (e) { if (e.target === el || e.target.closest(".courier-close")) close(); });
    el.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault(); var v = me.input.value.trim(); if (!v || go.disabled) return;
      me.input.blur(); go.disabled = true; out.innerHTML = '<p class="courier-empty">Aranıyor...</p>';
      var a = parse(v), parts = [a.mah && "mahalle: " + a.mah, a.road && "yol: " + a.road, a.no && "no: " + a.no, a.place && "yer adı: " + a.place].filter(Boolean).join(", ") || "parçalanamadı";
      function link(c) {
        return '<a class="courier-row" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + (c.ll ? c.ll[1] + "," + c.ll[0] : encodeURIComponent(c.title + " " + (c.sub || CFG.city))) + '"><span class="courier-copy"><b>' + esc(c.title) + "</b><small>" + esc([c.sub, c.how].filter(Boolean).join(". ")) + '</small></span><span class="kv-loc-m">' + (c.ll ? dist(hav(CFG.shop, c.ll)) : c.m != null ? dist(c.m) : "") + "</span></a>";
      }
      find(v).then(function (r) {
        var head = { found: "Bulundu", near: "Yaklaşık bulundu", ask: "Kuryeye sorar: " + (r.why || ""), none: r.why || "Bulunamadı" }[r.st];
        return "<b>" + esc(head) + "</b><small>Anladığı: " + esc(parts) + "</small>" + (r.list || (r.ll ? [r] : [])).map(link).join("") + (r.ll || r.list ? "<small>Birine dokununca Google Haritalar'da açılır, doğru yer mi bak.</small>" : "");
      }, function (e) { return "<b>" + esc(why(e)) + "</b><small>Anladığı: " + esc(parts) + "</small>"; }).then(function (h) { if (sheet !== me) return; out.innerHTML = '<div class="kv-loc-res">' + h + "</div>"; go.disabled = false; });
    });
    document.body.appendChild(el);
  }

  window.KVAddress = {
    test: openTest, places: openPlaces, _key: doorKey, _judge: judge, _search: search, delivered: delivered, correct: correct, fill: fill, row: row, open: openSheet, close: close, parse: parse, config: CFG, _find: find };
})();
