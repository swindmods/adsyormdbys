(function () {
  "use strict";

  // =====================================================
  // PAGER
  // =====================================================
  var currentPage = 0;
  var startX = 0;
  var startY = 0;
  var currentX = 0;
  var currentY = 0;
  var isDragging = false;
  var isHorizontalGesture = false;
  var startTime = 0;
  var pagerTrack = null;
  var pager = null;
  var pageWidth = 0;
  var sliderActive = false;

  function byId(id) {
    return document.getElementById(id);
  }

  // =====================================================
  // LOGIN EKRANI
  // =====================================================
  var isLoggedIn = false;

  function showAppUI() {
    var login = byId("loginScreen");
    if (login) {
      login.classList.add("hidden");
      login.setAttribute("hidden", "");
    }
    document.body.classList.remove("login-active");

    ["app-topbar", "pageDots", "pager", "bottomNav"].forEach(function (id) {
      var el = document.querySelector('[data-ds-id="' + id + '"]') || byId(id);
      if (el) {
        el.removeAttribute("hidden");
        el.hidden = false;
      }
    });

    // header class
    var topbar = document.querySelector(".app-topbar");
    if (topbar) {
      topbar.removeAttribute("hidden");
      topbar.hidden = false;
    }

    isLoggedIn = true;

    // Lucide ikonlarını yenile
    if (window.lucide && typeof lucide.createIcons === "function") {
      try { lucide.createIcons(); } catch (e) {}
    }
  }

  function showLoginError(msg) {
    var err = byId("loginError");
    if (err) {
      err.textContent = msg || "Giriş başarısız";
      err.hidden = false;
    }
  }

  function setLoginLoading(loading) {
    var btn = byId("loginSubmit");
    var text = btn && btn.querySelector(".login-submit-text");
    var spin = btn && btn.querySelector(".login-submit-loading");
    if (!btn) return;
    btn.disabled = !!loading;
    if (text) text.hidden = !!loading;
    if (spin) spin.hidden = !loading;
  }

  function initLogin() {
    document.body.classList.add("login-active");

    var form = byId("loginForm");
    var phoneInput = byId("loginPhone");
    var passInput = byId("loginPassword");
    var remember = byId("loginRemember");
    var toggleBtn = byId("togglePassword");
    var forgotBtn = byId("loginForgot");

    // Kayıtlı bilgileri doldur + varsa otomatik giriş
    var autoLoginPhone = "";
    var autoLoginPass = "";
    var shouldAutoLogin = false;

    try {
      var saved = localStorage.getItem("adisyo_login");
      if (saved) {
        var data = JSON.parse(saved);
        if (data.phone && phoneInput) {
          phoneInput.value = data.phone;
          autoLoginPhone = data.phone;
        }
        if (data.password && passInput) {
          passInput.value = data.password;
          autoLoginPass = data.password;
        }
        if (remember && typeof data.remember === "boolean") {
          remember.checked = data.remember;
        }
        if (data.remember && data.phone && data.password) {
          shouldAutoLogin = true;
        }
      }
    } catch (e) {}

    // Android SharedPreferences'tan da dene
    try {
      if (window.Android && typeof Android.getSavedLogin === "function") {
        var nativeSaved = Android.getSavedLogin();
        if (nativeSaved) {
          var nd = JSON.parse(nativeSaved);
          if (nd.phone && phoneInput && !phoneInput.value) {
            phoneInput.value = nd.phone;
            autoLoginPhone = nd.phone;
          }
          if (nd.password && passInput && !passInput.value) {
            passInput.value = nd.password;
            autoLoginPass = nd.password;
          }
          if (nd.remember && nd.phone && nd.password) {
            shouldAutoLogin = true;
            if (remember) remember.checked = true;
          }
        }
      }
    } catch (e) {}

    // Şifre göster/gizle
    if (toggleBtn && passInput) {
      toggleBtn.addEventListener("click", function () {
        var isPass = passInput.type === "password";
        passInput.type = isPass ? "text" : "password";
        var eye = toggleBtn.querySelector(".eye-icon");
        var eyeOff = toggleBtn.querySelector(".eye-off-icon");
        if (eye) eye.style.display = isPass ? "none" : "";
        if (eyeOff) eyeOff.style.display = isPass ? "" : "none";
        toggleBtn.setAttribute("aria-label", isPass ? "Şifreyi gizle" : "Şifreyi göster");
      });
    }

    if (forgotBtn) {
      forgotBtn.addEventListener("click", function () {
        if (window.Android && Android.showMessage) {
          Android.showMessage("Şifre sıfırlama için Adisyo uygulamasını kullanın.");
        } else {
          alert("Şifre sıfırlama için Adisyo uygulamasını kullanın.");
        }
      });
    }

    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var phone = (phoneInput && phoneInput.value || "").trim();
        var password = (passInput && passInput.value || "").trim();
        var doRemember = remember ? remember.checked : true;

        if (!phone || !password) {
          showLoginError("Telefon/E-posta ve şifre gerekli.");
          return;
        }

        var errEl = byId("loginError");
        if (errEl) errEl.hidden = true;

        setLoginLoading(true);

        // Android bridge varsa native login yap
        if (window.Android && typeof Android.performLogin === "function") {
          try {
            Android.performLogin(phone, password, doRemember ? "1" : "0");
          } catch (err) {
            setLoginLoading(false);
            showLoginError("Giriş isteği gönderilemedi.");
          }
        } else {
          // Tarayıcıda test için sahte başarı
          setTimeout(function () {
            try {
              if (doRemember) {
                localStorage.setItem("adisyo_login", JSON.stringify({
                  phone: phone,
                  password: window.Android ? "" : password,
                  remember: true
                }));
              } else {
                localStorage.removeItem("adisyo_login");
              }
            } catch (e) {}
            setLoginLoading(false);
            showAppUI();
          }, 600);
        }
      });
    }

    // Native'den çağrılacak global callback'ler
    window.onLoginSuccess = function () {
      if (window.KVDiag) KVDiag.login();
      setLoginLoading(false);
      // Remember me kaydet
      try {
        var phone = (phoneInput && phoneInput.value || "").trim();
        var password = (passInput && passInput.value || "").trim();
        var doRemember = remember ? remember.checked : true;
        if (doRemember) {
          localStorage.setItem("adisyo_login", JSON.stringify({
            phone: phone,
            password: window.Android ? "" : password,
            remember: true
          }));
        } else {
          localStorage.removeItem("adisyo_login");
        }
      } catch (e) {}
      showAppUI();
    };

    window.onLoginError = function (message) {
      if (window.KVDiag && (/yazılamadı/.test(message || "") || !/şifre|parola|hatalı|kullanıcı|bilgi|geçersiz|engel/i.test(message || ""))) KVDiag.report("giris", message);
      setLoginLoading(false);
      // Sürüm kuralına takılan eski uygulama bu hatayı alır
      if (/Kullanıcı kaydı yazılamadı/.test(message || "") && /permission denied/i.test(message)) {
        message = "Uygulamanın eski sürümünü kullanıyorsun. Giriş için güncellemen gerekiyor, yöneticinle iletişime geç.";
      }
      showLoginError(message || "Giriş başarısız. Bilgilerinizi kontrol edin.");
    };

    // ---- Genel uygulama modalı (çıkış dialogu stili) ----
    function showAppModal(opts) {
      opts = opts || {};
      var modal = byId("appModal");
      var titleEl = byId("appModalTitle");
      var msgEl = byId("appModalMessage");
      var cancelBtn = byId("appModalCancel");
      var confirmBtn = byId("appModalConfirm");
      if (!modal || !titleEl || !msgEl || !confirmBtn) {
        // Fallback
        if (opts.onConfirm && !opts.showCancel) {
          alert(opts.message || "");
          if (typeof opts.onConfirm === "function") opts.onConfirm();
        } else if (opts.onConfirm) {
          if (confirm((opts.title ? opts.title + "\n\n" : "") + (opts.message || ""))) {
            opts.onConfirm();
          } else if (typeof opts.onCancel === "function") {
            opts.onCancel();
          }
        } else {
          alert(opts.message || "");
        }
        return;
      }

      titleEl.textContent = opts.title || "Bilgi";
      msgEl.innerHTML = safe(opts.message || "").replace(/\n/g, "<br>");
      confirmBtn.textContent = opts.confirmText || "Tamam";
      if (cancelBtn) cancelBtn.textContent = opts.cancelText || "İptal";

      // varyant
      confirmBtn.classList.remove("app-modal-primary", "app-modal-danger", "app-modal-success");
      if (opts.variant === "danger") confirmBtn.classList.add("app-modal-danger");
      else if (opts.variant === "success") confirmBtn.classList.add("app-modal-success");
      else confirmBtn.classList.add("app-modal-primary");

      var showCancel = !!opts.showCancel;
      modal.classList.toggle("single-action", !showCancel);
      if (cancelBtn) cancelBtn.style.display = showCancel ? "" : "none";

      function closeModal() {
        modal.hidden = true;
        modal.setAttribute("aria-hidden", "true");
        confirmBtn.onclick = null;
        modal.querySelectorAll("[data-app-modal-cancel]").forEach(function (el) {
          el.onclick = null;
        });
      }

      confirmBtn.onclick = function () {
        closeModal();
        if (typeof opts.onConfirm === "function") opts.onConfirm();
      };

      modal.querySelectorAll("[data-app-modal-cancel]").forEach(function (el) {
        el.onclick = function () {
          closeModal();
          if (typeof opts.onCancel === "function") opts.onCancel();
        };
      });

      modal.hidden = false;
      modal.setAttribute("aria-hidden", "false");
    }

    window.onAccountBlocked = function (message) {
      var msg = message || "Hesabınız yönetici tarafından erişime kapatılmıştır.";
      // Kayıtlı oturumu temizle (otomatik girişi engeller)
      try { localStorage.removeItem("adisyo_login"); } catch (e) {}
      try {
        if (window.Android && typeof Android.clearSavedLogin === "function") Android.clearSavedLogin();
      } catch (e) {}

      // Açık paneller/editör kapansın, uygulama arayüzü gizlensin
      isLoggedIn = false;
      try { closeSettings(); } catch (e) {}
      try { closeSales(); } catch (e) {}
      try { if (window.KV && KV.Editor && KV.Editor.isOpen && KV.Editor.isOpen()) KV.Editor.close(true); } catch (e) {}
      ["app-topbar", "pageDots", "pager", "bottomNav"].forEach(function (id) {
        var el = document.querySelector('[data-ds-id="' + id + '"]') || byId(id);
        if (el) el.hidden = true;
      });
      var tb = document.querySelector(".app-topbar");
      if (tb) tb.hidden = true;

      // Giriş ekranına dön
      var login = byId("loginScreen");
      if (login) {
        login.hidden = false;
        login.removeAttribute("hidden");
        login.classList.remove("hidden");
      }
      document.body.classList.add("login-active");
      document.body.classList.remove("app-ready");
      var pw = byId("loginPassword");
      if (pw) pw.value = "";
      setLoginLoading(false);
      showLoginError(msg);
      showAppModal({
        title: "Hesap Engellendi",
        message: msg,
        confirmText: "Tamam",
        showCancel: false,
        variant: "danger"
      });
    };

    window.onAdminStatus = function (isAdmin) {
      if (window.KVDiag) KVDiag.admin(isAdmin);
      var sec = byId("adminSection");
      if (sec) sec.hidden = !isAdmin;
      if (isAdmin) {
        // Otomatik listeyi çek
        setTimeout(function () {
          if (window.Android && typeof Android.fetchAllUsers === "function") {
            Android.fetchAllUsers();
          }
        }, 500);
      }
    };

    window.onUsersList = function (usersJson, statsOrError) {
      var listEl = byId("adminUsersList");
      if (!listEl) return;
      listEl.innerHTML = "";
      try {
        if (statsOrError && statsOrError.charAt(0) === "{") {
          var st = JSON.parse(statsOrError);
          if (byId("statTotal")) byId("statTotal").textContent = st.total || 0;
          if (byId("statActive")) byId("statActive").textContent = st.active || 0;
          if (byId("statBlocked")) byId("statBlocked").textContent = st.blocked || 0;
        }
        var users = JSON.parse(usersJson || "[]");
        if (!users.length) {
          listEl.innerHTML = "<p style=\"padding:12px;color:#666;\">Kullanıcı bulunamadı veya yetki yok.</p>";
          return;
        }
        users.forEach(function (u) {
          var card = document.createElement("div");
          card.className = "admin-user-card" + (u.blocked ? " blocked" : "");
          var status = u.blocked ? "Engelli" : "Aktif";
          var name = courierNameById(u.courierId) || u.courierName || ("Kurye #" + (u.courierId || "-"));
          var phone = u.phone || "-";
          var hasApp = !!(u.deviceId && String(u.deviceId).length > 0);
          var hasWeb = !!(u.deviceIdWeb && String(u.deviceIdWeb).length > 0);
          var hasDevice = hasApp || hasWeb;
          var deviceText = hasApp && hasWeb ? "Bağlı cihaz: Uygulama + Web"
            : hasApp ? "Bağlı cihaz: Uygulama"
            : hasWeb ? "Bağlı cihaz: Web"
            : "Cihaz bağlı değil";
          var lastLoginText = "-";
          var ll = Number(u.lastLogin);
          if (ll > 0) {
            try {
              lastLoginText = new Date(ll).toLocaleString("tr-TR", {
                timeZone: "Europe/Istanbul",
                day: "2-digit", month: "2-digit", year: "numeric",
                hour: "2-digit", minute: "2-digit", hour12: false
              });
            } catch (e) { lastLoginText = String(ll); }
          }
          // Alan yoksa veya true ise tablo izni açık
          var tableAllowed = u.courierTableAllowed !== false;
          card.innerHTML =
            "<div class=\"admin-user-name\">" + safe(name) + "</div>" +
            "<div class=\"admin-user-phone\">" + safe(phone) + "</div>" +
            "<div class=\"admin-user-meta\">Kurye #" + safe(u.courierId || "-") + " · " + status +
              " · Tablo: " + (tableAllowed ? "Açık" : "Kapalı") + "</div>" +
            "<div class=\"admin-user-device\">" + deviceText + "</div>" +
            "<div class=\"admin-user-meta\">Son giriş: " + lastLoginText + "</div>" +
            "<div class=\"admin-user-actions\">" +
            (u.blocked
              ? "<button type=\"button\" class=\"admin-btn-unblock\" data-uid=\"" + safe(u.uid) + "\" data-block=\"0\">Engelini Kaldır</button>"
              : "<button type=\"button\" class=\"admin-btn-block\" data-uid=\"" + safe(u.uid) + "\" data-block=\"1\">Engelle</button>") +
            (hasDevice
              ? "<button type=\"button\" class=\"admin-btn-reset-device\" data-reset-uid=\"" + safe(u.uid) + "\">Cihazı Sıfırla</button>"
              : "") +
            (tableAllowed
              ? "<button type=\"button\" class=\"admin-btn-table-off\" data-table-uid=\"" + safe(u.uid) + "\" data-table=\"0\">Tabloyu Kapat</button>"
              : "<button type=\"button\" class=\"admin-btn-table-on\" data-table-uid=\"" + safe(u.uid) + "\" data-table=\"1\">Tabloyu Aç</button>") +
            "</div>";
          listEl.appendChild(card);
        });
        listEl.querySelectorAll("button[data-uid]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var uid = btn.getAttribute("data-uid");
            var block = btn.getAttribute("data-block");
            if (window.Android && typeof Android.setUserBlocked === "function") {
              Android.setUserBlocked(uid, block);
            }
          });
        });
        listEl.querySelectorAll("button[data-reset-uid]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var uid = btn.getAttribute("data-reset-uid");
            showAppModal({
              title: "Cihazı Sıfırla",
              message: "Bu kullanıcının cihaz bağlantısı (uygulama ve web) kaldırılacak.\nBaşka bir cihazdan tekrar giriş yapabilecek.",
              confirmText: "Sıfırla",
              cancelText: "Vazgeç",
              showCancel: true,
              variant: "primary",
              onConfirm: function () {
                if (window.Android && typeof Android.resetUserDevice === "function") {
                  Android.resetUserDevice(uid);
                }
              }
            });
          });
        });
        listEl.querySelectorAll("button[data-table-uid]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var uid = btn.getAttribute("data-table-uid");
            var allowed = btn.getAttribute("data-table");
            if (window.Android && typeof Android.setUserCourierTableAllowed === "function") {
              Android.setUserCourierTableAllowed(uid, allowed);
            }
          });
        });
      } catch (e) {
        listEl.innerHTML = "<p style=\"padding:12px;color:#c00;\">Liste yüklenemedi: " + safe(statsOrError || e.message) + "</p>";
      }
    };

    window.onUpdateAvailable = function (version, notes, mandatory) {
      var msg = "Yeni sürüm mevcut: " + version +
        (notes ? "\n\n" + notes : "") +
        (mandatory ? "\n\nBu güncelleme zorunludur." : "\n\nŞimdi güncellemek ister misiniz?");
      showAppModal({
        title: mandatory ? "Zorunlu Güncelleme" : "Güncelleme Mevcut",
        message: msg,
        confirmText: mandatory ? "Güncelle" : "Tamam",
        cancelText: "İptal",
        showCancel: !mandatory,
        variant: "primary",
        onConfirm: function () {
          if (window.Android && typeof Android.requestAppUpdate === "function") {
            Android.requestAppUpdate();
          }
        }
      });
    };

    window.onUpdateFailed = function (msg) {
      showAppModal({
        title: "Güncelleme Başarısız",
        message: msg || "Güncelleme sırasında bir hata oluştu.",
        confirmText: "Tamam",
        showCancel: false,
        variant: "danger"
      });
    };

    // Kayıtlı bilgi varsa otomatik giriş dene
    if (shouldAutoLogin && autoLoginPhone && autoLoginPass && form) {
      setTimeout(function () {
        if (isLoggedIn) return;
        try {
          form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        } catch (e) {
          // Eski WebView fallback
          var btn = byId("loginSubmit");
          if (btn) btn.click();
        }
      }, 350);
    }
  }

  function updateTabs(index) {
    document.querySelectorAll(".page-dot").forEach(function (dot) {
      var active = Number(dot.getAttribute("data-page")) === index;
      dot.classList.toggle("active", active);
      dot.setAttribute("aria-current", active ? "page" : "false");
    });
  }

  // ---- Sayfa geçiş animasyonu (Ayarlar > Sayfa Animasyonu ile aç/kapa) ----
  // Anahtarlar: page (sayfa geçişi + sayaçlar), neworder, screen, micro
  var ANIM_KEYS = ["page", "neworder", "screen", "micro"];
  var ANIM_LABELS = {
    page: "Sayfa animasyonu",
    neworder: "Yeni sipariş vurgusu",
    screen: "Ekran ve pencere geçişleri",
    micro: "Küçük efektler"
  };

  function animStorageKey(key) {
    return key === "page" ? "kurye_page_anim" : "kurye_anim_" + key; // page: eski anahtar korunur
  }

  function isAnimOn(key) {
    try {
      return localStorage.getItem(animStorageKey(key)) !== "0"; // varsayılan: açık
    } catch (e) {
      return true;
    }
  }

  function setAnimOn(key, on) {
    try {
      localStorage.setItem(animStorageKey(key), on ? "1" : "0");
    } catch (e) {}
  }

  function isPageAnimOn() { return isAnimOn("page"); }

  // CSS tarafı body üzerindeki anim-off-* sınıflarına bakar
  function syncAnimToggles() {
    ANIM_KEYS.forEach(function (k) {
      document.body.classList.toggle("anim-off-" + k, !isAnimOn(k));
    });
    var btns = document.querySelectorAll("[data-anim-key]");
    for (var i = 0; i < btns.length; i++) {
      var on = isAnimOn(btns[i].getAttribute("data-anim-key"));
      btns[i].setAttribute("aria-checked", on ? "true" : "false");
      btns[i].classList.toggle("is-on", on);
    }
    try { updateDotPill(currentPage, false); } catch (e) {}
  }

  // ---- Sayaç: değeri 0'dan (veya önceki değerden) sayarak yükselt ----
  function fmtInt(v) { return String(Math.round(v)); }

  function animateNumber(el, from, to, fmt, dur) {
    if (!el) return;
    if (el._cuRaf) cancelAnimationFrame(el._cuRaf);
    if (from === to) { el.textContent = fmt(to); el._cuRaf = 0; return; }
    var start = null;
    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(p >= 1 ? to : from + (to - from) * eased);
      el._cuRaf = p < 1 ? requestAnimationFrame(step) : 0;
    }
    el._cuRaf = requestAnimationFrame(step);
  }

  // Sipariş adedi rozetleri (sayfa animasyonuna bağlı)
  function setCount(el, n) {
    if (!el) return;
    var prev = el._cv;
    el._cv = n;
    if (!isAnimOn("page")) {
      if (el._cuRaf) { cancelAnimationFrame(el._cuRaf); el._cuRaf = 0; }
      el.textContent = String(n);
      return;
    }
    if (prev === n) return;
    animateNumber(el, prev === undefined ? 0 : prev, n, fmtInt, 600);
  }

  // Satışlar ekranındaki rakamlar (küçük efektlere bağlı)
  function setAnimatedValue(el, value, fmt) {
    if (!el) return;
    var to = Number(value) || 0;
    var prev = el._cv;
    el._cv = to;
    if (!isAnimOn("micro")) {
      if (el._cuRaf) { cancelAnimationFrame(el._cuRaf); el._cuRaf = 0; }
      el.textContent = fmt(to);
      return;
    }
    animateNumber(el, prev === undefined ? 0 : prev, to, fmt, 700);
  }

  // Açılan sayfadaki sipariş kartlarını sırayla yukarı doğru belirt
  function playPageAnim(index) {
    if (!isPageAnimOn() || !pagerTrack) return;
    var page = pagerTrack.children[index];
    if (!page) return;

    var cards = page.querySelectorAll(".order-card");
    for (var i = 0; i < cards.length; i++) {
      cards[i].style.setProperty("--i", String(Math.min(i, 6)));
    }

    page.classList.remove("pg-anim");
    void page.offsetWidth; // animasyonu baştan başlat
    page.classList.add("pg-anim");

    var countEl = page.querySelector(".section-count");
    if (countEl && countEl._cv !== undefined) {
      animateNumber(countEl, 0, countEl._cv, fmtInt, 600);
    }

    if (page._animTimer) clearTimeout(page._animTimer);
    page._animTimer = setTimeout(function () {
      page.classList.remove("pg-anim");
    }, 1300);
  }

  // ---- Sayfa noktaları: mavi gösterge uzayıp yeni noktaya kayar ----
  // Konum ölçülerek hesaplanır; böylece tema/ekran boyutu ne olursa olsun noktalarla hizalı kalır.
  // Arayüz boyutu (CSS zoom) açıkken getBoundingClientRect / clientX "görsel" px verir,
  // offsetWidth ve style.left gibi değerler ise yerel (zoom öncesi) px'tir.
  // Oran: görsel / yerel. Zoom yoksa 1.
  function uiZoomOf(el) {
    try {
      var w = el.offsetWidth, r = el.getBoundingClientRect().width;
      if (w > 0 && r > 0) return r / w;
    } catch (e) {}
    return 1;
  }

  function updateDotPill(index, animate) {
    var dots = byId("pageDots");
    if (!dots) return;
    var btns = dots.querySelectorAll(".page-dot");
    if (!btns.length || !btns[index]) return;

    var pill = dots._pill;

    if (!isAnimOn("page")) {
      dots.classList.remove("dots-slide");
      return;
    }

    var rc = dots.getBoundingClientRect();
    if (!rc.width) {
      // Noktalar gizliyken (ör. satışlar açık) ölçülemez; eski görünüm kalsın
      dots.classList.remove("dots-slide");
      if (pill) pill._x = undefined;
      return;
    }

    // Aktif olmayan bir noktadan renk ve boyut referansı al
    var ref = null;
    for (var i = 0; i < btns.length; i++) {
      if (i !== index) { ref = btns[i]; break; }
    }
    if (!ref) return;
    dots.style.setProperty("--kv-dot-off", getComputedStyle(ref).backgroundColor);
    dots.style.setProperty("--kv-dot-w", ref.offsetWidth + "px");
    dots.classList.add("dots-slide");

    if (!pill) {
      pill = document.createElement("span");
      pill.className = "page-dot-pill";
      pill.setAttribute("aria-hidden", "true");
      dots.appendChild(pill);
      dots._pill = pill;
    }

    var z = uiZoomOf(dots);
    var br = btns[index].getBoundingClientRect(); // sınıf uygulandıktan sonra ölç
    var to = (br.left - rc.left) / z;
    var brw = br.width / z;
    var from = pill._x;
    pill._x = to;

    if (pill._t) { clearTimeout(pill._t); pill._t = null; }

    if (!animate || from === undefined || from === to) {
      pill.style.transition = "none";
      pill.style.left = to + "px";
      pill.style.width = brw + "px";
      return;
    }

    // 1. adım: eski ve yeni noktayı kaplayacak kadar uza, 2. adım: yeni noktada küçül
    pill.style.transition = "";
    pill.style.left = Math.min(from, to) + "px";
    pill.style.width = (Math.abs(to - from) + brw) + "px";
    pill._t = setTimeout(function () {
      pill.style.left = to + "px";
      pill.style.width = brw + "px";
      pill._t = null;
    }, 160);
  }

  function goToPage(index, animate) {
    index = Math.max(0, Math.min(3, index));
    var previousPage = currentPage;
    currentPage = index;

    if (!pagerTrack || !pager) return;

    pageWidth = pager.clientWidth || window.innerWidth;

    pagerTrack.style.transition = animate === false
      ? "none"
      : "transform 0.28s cubic-bezier(0.25, 0.8, 0.25, 1)";

    pagerTrack.style.transform =
      "translate3d(" + (-index * pageWidth) + "px, 0, 0)";

    updateTabs(index);
    updateDotPill(index, animate !== false && index !== previousPage);
    try { document.dispatchEvent(new CustomEvent("kv-page-change", { detail: { index: index, previous: previousPage } })); } catch (e) {}

    // Sadece gerçekten sayfa değişince oynat (geri sekme / yenileme tetiklemez)
    if (animate !== false && index !== previousPage) {
      playPageAnim(index);
    }
  }

  function initPager() {
    pager = byId("pager");
    pagerTrack = byId("pagerTrack");

    if (!pager || !pagerTrack) return;

    pageWidth = pager.clientWidth || window.innerWidth;

    var dots = byId("pageDots");
    var dragZoom = 1;

    // Arayüz boyutu kaydedilince sayfa genişliği ve nokta göstergesi yeniden ölçülsün
    document.addEventListener("kv-ui-change", function () {
      requestAnimationFrame(function () {
        pageWidth = pager.clientWidth || window.innerWidth;
        goToPage(currentPage, false);
      });
    });

    if (dots && window.ResizeObserver) {
      try {
        new ResizeObserver(function () { updateDotPill(currentPage, false); }).observe(dots);
      } catch (e) {}
    }
    document.addEventListener("kv-theme-change", function () {
      setTimeout(function () { updateDotPill(currentPage, false); }, 80);
    });

    if (dots) {
      dots.addEventListener("click", function (e) {
        var dot = e.target.closest(".page-dot");
        if (!dot) return;
        goToPage(Number(dot.getAttribute("data-page")));
      });
    }

    pager.addEventListener("touchstart", function (e) {
      if (!e.touches || e.touches.length !== 1) return;

      var target = e.target;

      if (
        target.closest(".slide-track") ||
        target.closest(".slide-thumb") ||
        (target.closest(".kv-map-page") && !(target.closest(".kv-edge") || target.closest(".kv-swipe") || target.closest(".kv-panel") || e.touches[0].clientX < 28 || e.touches[0].clientX > window.innerWidth - 28)) ||
        target.closest("#bottomBar") ||
        target.closest(".mapButton") ||
        target.closest("button") ||
        target.closest("input") ||
        target.closest("textarea") ||
        target.closest("select")
      ) {
        isDragging = false;
        return;
      }

      isDragging = true;
      isHorizontalGesture = false;

      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;

      currentX = startX;
      currentY = startY;

      startTime = Date.now();
      dragZoom = uiZoomOf(pager);
    }, { passive: true });

    pager.addEventListener("touchmove", function (e) {
      if (!isDragging || !e.touches || e.touches.length !== 1) return;

      currentX = e.touches[0].clientX;
      currentY = e.touches[0].clientY;

      var deltaX = (currentX - startX) / dragZoom;
      var deltaY = (currentY - startY) / dragZoom;

      if (!isHorizontalGesture) {
        if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;

        if (Math.abs(deltaY) > Math.abs(deltaX)) {
          isDragging = false;
          return;
        }

        isHorizontalGesture = true;
      }

      if (e.cancelable) e.preventDefault();

      var offset = -currentPage * pageWidth + deltaX;

      if (currentPage === 0 && deltaX > 0) {
        offset = -currentPage * pageWidth + deltaX * 0.3;
      }

      if (currentPage === 3 && deltaX < 0) {
        offset = -currentPage * pageWidth + deltaX * 0.3;
      }

      pagerTrack.style.transition = "none";
      pagerTrack.style.transform =
        "translate3d(" + offset + "px, 0, 0)";
    }, { passive: false });

    function endTouch() {
      if (!isDragging) return;

      isDragging = false;

      if (!isHorizontalGesture) return;

      var delta = (currentX - startX) / dragZoom;
      var elapsed = Math.max(1, Date.now() - startTime);
      var velocity = Math.abs(delta) / elapsed;

      var threshold = pageWidth * 0.18;

      if (Math.abs(delta) > threshold || velocity > 0.45) {
        if (delta < 0 && currentPage < 3) {
          goToPage(currentPage + 1);
        } else if (delta > 0 && currentPage > 0) {
          goToPage(currentPage - 1);
        } else {
          goToPage(currentPage);
        }
      } else {
        goToPage(currentPage);
      }

      isHorizontalGesture = false;
    }

    pager.addEventListener("touchend", endTouch, { passive: true });
    pager.addEventListener("touchcancel", endTouch, { passive: true });

    pager.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "touch") return;

      if (
        e.target.closest(".slide-track") ||
        e.target.closest("button")
      ) return;

      isDragging = true;
      isHorizontalGesture = true;
      startX = currentX = e.clientX;
      startY = currentY = e.clientY;
      startTime = Date.now();
      dragZoom = uiZoomOf(pager);

      pagerTrack.style.transition = "none";
    });

    pager.addEventListener("pointermove", function (e) {
      if (!isDragging || e.pointerType === "touch") return;

      currentX = e.clientX;

      var delta = (currentX - startX) / dragZoom;

      pagerTrack.style.transform =
        "translate3d(" + (-currentPage * pageWidth + delta) + "px, 0, 0)";
    });

    pager.addEventListener("pointerup", function (e) {
      if (e.pointerType === "touch") return;
      endTouch();
    });

    pager.addEventListener("pointercancel", function (e) {
      if (e.pointerType === "touch") return;
      endTouch();
    });

    window.addEventListener("resize", function () {
      pageWidth = pager.clientWidth || window.innerWidth;
      goToPage(currentPage, false);
    });

    goToPage(0, false);
  }

  // =====================================================
  // ORTAK YARDIMCILAR
  // =====================================================

  function safe(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[ch];
    });
  }

  function icon(name) {
    return '<i data-lucide="' + name + '"></i>';
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  // ---------------------------------------------------------------
  // Anahtarlı (keyed) liste güncelleme
  // Eskiden her güncellemede (~10 sn) liste innerHTML ile komple silinip yeniden
  // çiziliyordu: kartlar bir an tasarımsız/ikonsuz görünüyor, görseller yeniden
  // yükleniyor, açık kart/animasyon durumları sıfırlanıyordu. Şimdi yalnızca
  // DEĞİŞEN kartlar yeniden kurulur; aynı kalanlara hiç dokunulmaz.
  // ---------------------------------------------------------------
  var ELAPSED_RE = /(class="elapsed-value"[^>]*>)[^<]*/g;

  // ---- Skeleton (ilk veri gelene kadar kart iskeleti) ----
  var kvLoaded = { bekleyen: false, surecte: false, tamamlanan: false };

  function skeletonCard() {
    return '<article class="order-card kv-skel" data-kv-ignore="1" aria-hidden="true">'
      + '<div class="kv-skel-head"><i class="kv-sk kv-sk-logo"></i>'
      + '<div class="kv-skel-col"><i class="kv-sk" style="width:58%;height:14px"></i><i class="kv-sk" style="width:32%;height:11px"></i></div>'
      + '<i class="kv-sk" style="width:54px;height:18px"></i></div>'
      + '<i class="kv-sk" style="width:92%;height:12px"></i>'
      + '<i class="kv-sk" style="width:68%;height:12px"></i>'
      + '<div class="kv-skel-foot"><i class="kv-sk" style="width:34%;height:12px"></i><i class="kv-sk" style="width:22%;height:12px"></i></div>'
      + '<div class="kv-skel-actions"><i class="kv-sk kv-sk-btn"></i><i class="kv-sk kv-sk-btn"></i><i class="kv-sk kv-sk-take"></i></div>'
      + '</article>';
  }

  function showSkeleton(root, n) {
    if (root._kvEmpty === "skel") return;
    var h = "";
    for (var i = 0; i < n; i++) h += skeletonCard();
    root.innerHTML = h;
    root._kvEmpty = "skel";
  }

  function setEmptyOnce(root, key, html) {
    if (root._kvEmpty === key && root.firstElementChild && root.firstElementChild.classList.contains("empty-state")) return;
    root.innerHTML = html;
    root._kvEmpty = key;
  }

  function patchOrderList(root, orders, build) {
    var fromSkel = root._kvEmpty === "skel";
    root._kvEmpty = null;
    var old = {}, kids = Array.prototype.slice.call(root.children), now = Date.now(), i;
    for (i = 0; i < kids.length; i++) {
      if (kids[i]._kvKey) old[kids[i]._kvKey] = kids[i];
      else root.removeChild(kids[i]); // boş durum ekranı vb.
    }
    var seen = {}, want = [], built = false;
    orders.forEach(function (o) {
      var base = String(o && o.id);
      seen[base] = (seen[base] || 0) + 1;
      var key = base + "#" + seen[base];
      var html = build(o);
      var sig = html.replace(ELAPSED_RE, "$1"); // geçen süre her saniye değişir; imzaya katılmaz
      var cur = old[key];
      if (cur && cur._kvSig === sig) {
        // "İşleniyor..." durumunda takılı kalan buton (istek başarısız olduysa) 8 sn sonra yenilenir
        var busy = cur.querySelector("[data-kv-busy]");
        if (!busy || now - Number(busy.getAttribute("data-kv-busy")) < 8000) {
          want.push(cur); delete old[key]; return;
        }
      }
      var tpl = document.createElement("template");
      tpl.innerHTML = html.trim();
      var nu = tpl.content.firstElementChild;
      if (!nu) { if (cur) { want.push(cur); delete old[key]; } return; }
      nu._kvKey = key; nu._kvSig = sig;
      want.push(nu); built = true;
    });
    Object.keys(old).forEach(function (k) { if (old[k].parentNode === root) root.removeChild(old[k]); });
    var ref = root.firstElementChild;
    want.forEach(function (el) {
      if (el === ref) ref = ref.nextElementSibling;
      else root.insertBefore(el, ref);
    });
    if (built && fromSkel) {
      // iskeletten gerçek kartlara yumuşak geçiş (kademeli)
      want.forEach(function (el, i) {
        el.style.animationDelay = (i * 70) + "ms";
        el.classList.add("kv-reveal");
        setTimeout(function () { el.classList.remove("kv-reveal"); el.style.animationDelay = ""; }, 600 + i * 70);
      });
    }
    if (built) {
      refreshIcons();
      // tasarım katmanı (Görsel Editör) yeni kartlara aynı karede uygulansın
      try { if (window.KV && KV.Runtime && KV.Runtime.flush) KV.Runtime.flush(); } catch (e) {}
    }
    return built;
  }

  function getOrderStart(order) {
    var source = String(
      order.status === "0" || order.status === 0
        ? (order.insertDate || "")
        : (order.deliveryDate || order.insertDate || "")
    ).trim();

    if (!source) return NaN;

    var normalized = source.replace(" ", "T");

    if (!/[zZ]|[+-]\d\d:\d\d$/.test(normalized)) {
      normalized += "Z";
    }

    var ts = new Date(normalized).getTime();

    return isFinite(ts) ? ts : NaN;
  }

  function elapsedTextBekleyen(order) {
    var start = getOrderStart(order);

    if (!isFinite(start)) return "00:00";

    var total = Math.max(0, Math.floor((Date.now() - start) / 1000));
    var m = Math.floor(total / 60);
    var s = total % 60;

    return String(m).padStart(2, "0") + ":" +
      String(s).padStart(2, "0");
  }

  function summaryDuration(order) {
    var start = getOrderStart(order);

    if (!isFinite(start)) return "--";

    var seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    var minutes = Math.floor(seconds / 60);
    var hours = Math.floor(minutes / 60);
    var rem = minutes % 60;

    if (hours > 0) return hours + " sa " + rem + " dk";
    if (minutes > 0) return minutes + " dk";

    return seconds + " sn";
  }

  // =====================================================
  // BEKLEYEN
  // =====================================================

  var bekleyenOrders = [];
  var bekleyenTimer = null;

  function platformInfoBekleyen(id) {
    var map = {
      "9":  ["app-9",  "restorangetirsin.png"],
      "15": ["app-15", "logotrk_1.png"],
      "20": ["app-20", "migrosyemek.png"],
      "21": ["app-21", "dhc.png"]
    };

    return map[String(id)] || ["app-default", "paket_siparisi.png"];
  }

  // Haritada ve üzerinde sipariş varken Süreçte sayfasında ekran kendiliğinden kapanmasın
  var wake = { lock: null, on: false, busy: false };
  function wakeWanted() {
    var login = byId("loginScreen"), cl = document.body.classList;
    return !document.hidden && !(login && !login.hidden) && !cl.contains("settings-open") && !cl.contains("sales-open") && (currentPage === 2 || currentPage === 1 && surecteOrders.length > 0);
  }
  function wakeCheck() {
    var want = wakeWanted();
    if (window.Android && !window.PWA_MODE && typeof Android.keepScreenOn === "function") {      // yeni APK: doğrudan Android'e söyle
      if (want !== wake.on) { wake.on = want; Android.keepScreenOn(want); }
      return;
    }
    if (!navigator.wakeLock) return;
    if (!want) { if (wake.lock) { wake.lock.release().catch(function () {}); wake.lock = null; } return; }
    if (wake.lock || wake.busy) return;
    wake.busy = true;
    navigator.wakeLock.request("screen").then(function (l) {
      wake.busy = false; wake.lock = l;
      l.addEventListener("release", function () { if (wake.lock === l) wake.lock = null; });
      if (!wakeWanted()) wakeCheck();
    }, function () { wake.busy = false; });
  }
  document.addEventListener("kv-page-change", wakeCheck);
  document.addEventListener("visibilitychange", wakeCheck);
  setInterval(wakeCheck, 5000);

  // Koordinatsız sipariş: konum durumu ve düzeltme düğmesi (editor/AddressFinder.js)
  var rawWaiting = null, rawActive = null;
  function locationRow(order) { return window.KVAddress ? KVAddress.row(order) : ""; }
  function withLocation(orders, auto) { return window.KVAddress ? KVAddress.fill(orders, auto) : orders; }
  document.addEventListener("kv-address", function () {
    if (rawActive) window.setSurecteOrders(rawActive);
    if (rawWaiting) window.setBekleyenOrders(rawWaiting);
  });
  document.addEventListener("click", function (e) {
    if (window.KVAddress && e.target.closest && e.target.closest("#adminAddressTest")) { KVAddress.test(); return; }
    if (window.KVAddress && e.target.closest && e.target.closest("#adminPlaces")) { KVAddress.places(); return; }
    var b = e.target.closest && e.target.closest("[data-loc]");
    if (!b || !window.KVAddress) return;
    var id = b.getAttribute("data-loc");
    var o = surecteOrders.concat(bekleyenOrders).filter(function (x) { return String(x.id) === id; })[0];
    if (o) KVAddress.open(o);
  });

  function cardHtmlBekleyen(order) {
    var app = platformInfoBekleyen(order.externalAppId);
    var name = safe(order.name || "Müşteri");
    var orderNo = safe(order.orderNo);
    var address = safe(order.address || "Adres bilgisi bulunamadı");
    var phone = safe(order.phone);
    var amount = safe(order.amount);
    var payment = safe(order.payment || "Ödeme bilgisi yok");
    var note = String(order.customerNote || "").trim();
    var distance = safe(order.distance || "Mesafe hesaplanıyor...");
    var id = safe(order.id);
    var coordinate = safe(order.coordinate);
    var confirmation = safe(order.confirmation || "");

    var blocks = {
      head:
        '<div class="reference-card-head" data-ds-part="card-head">'
        + '<div class="reference-platform" data-ds-part="platform"><div class="platform ' + app[0] + '"><img src="images/' + safe(app[1]) + '" alt="Platform" draggable="false"></div>'
        + '<div class="elapsed-value" data-ds-part="elapsed">' + elapsedTextBekleyen(order) + '</div></div>'
        + '<div class="reference-customer" data-ds-part="customer"><div class="customer-name" data-ds-part="customer-name">' + name + '</div><div class="order-number" data-ds-part="order-number">#' + orderNo + '</div></div>'
        + '<div class="reference-amount" data-ds-part="amount">₺' + amount + '</div></div>',
      address:
        '<div class="reference-address" data-ds-part="address">' + icon("map-pin") + '<span>' + address + '</span></div>' + locationRow(order),
      phone:
        phone ? '<div class="reference-detail" data-ds-part="phone-row">' + icon("phone") + '<span>' + phone + '</span></div>' : '',
      confirmation:
        confirmation ? '<div class="reference-detail confirmation-row" data-ds-part="confirmation"><strong>Onay Kodu</strong><span>' + confirmation + '</span></div>' : '',
      note:
        note ? '<div class="note" data-ds-part="note">' + icon("message-circle") + '<span>' + safe(note) + '</span></div>' : '',
      footer:
        '<div class="reference-card-footer" data-ds-part="card-footer"><span class="reference-payment" data-ds-part="payment">' + icon("wallet") + payment + '</span>'
        + '<span class="reference-distance" data-ds-part="distance" data-distance-id="' + id + '">' + icon("route") + distance + '</span></div>',
      actions:
        '<div class="reference-actions" data-ds-part="actions">'
        + (phone ? '<button class="reference-action" type="button" data-ds-part="btn-phone" data-phone="' + phone + '">' + icon("phone") + '</button>' : '')
        + (coordinate ? '<button class="reference-action" type="button" data-ds-part="btn-nav" data-coordinate="' + coordinate + '">' + icon("navigation") + '</button>' : '')
        + '<button class="reference-take" type="button" data-ds-part="btn-take" data-take-id="' + id + '">' + icon("bike") + '<span>Siparişi teslim al</span></button>'
        + '</div>'
    };

    var html = '<article class="order-card reference-card" data-order-id="' + id + '" data-ds-part="order-card">';
    getCardLayout().forEach(function (key) {
      if (blocks[key]) html += blocks[key];
    });
    html += '</article>';
    return html;
  }

  function renderBekleyen() {
    var root = byId("bekleyenOrders");
    if (!root) return;

    setCount(byId("bekleyenCount"), bekleyenOrders.length);

    if (!bekleyenOrders.length) {
      if (!kvLoaded.bekleyen) { showSkeleton(root, 3); return; }
      setEmptyOnce(root, "waiting",
        '<div class="empty-state"><div class="empty-icon empty-art">' +
        emptyArt("waiting") +
        '</div><h2>Şimdilik sipariş yok</h2>' +
        '<p>Yeni sipariş geldiğinde burada görünecek.</p></div>');

      byId("bekleyenSummaryTime").textContent = "--";
      refreshIcons();
      return;
    }

    patchOrderList(root, bekleyenOrders, cardHtmlBekleyen);

    var oldest = bekleyenOrders.reduce(function (a, b) {
      return getOrderStart(a) < getOrderStart(b) ? a : b;
    });

    byId("bekleyenSummaryTime").textContent = summaryDuration(oldest);

    refreshIcons();
  }

  var applyBekleyenOrders = function (orders) {
    rawWaiting = Array.isArray(orders) ? orders : [];
    bekleyenOrders = withLocation(rawWaiting, false);
    kvLoaded.bekleyen = true;

    renderBekleyen();
    markNewOrders("bekleyenOrders", "bekleyen", bekleyenOrders);

    if (bekleyenTimer) clearInterval(bekleyenTimer);

    bekleyenTimer = setInterval(function () {
      document.querySelectorAll("#bekleyenOrders .elapsed-value").forEach(function (node) {
        var card = node.closest(".order-card");
        if (!card) return;

        var id = card.getAttribute("data-order-id");

        var order = bekleyenOrders.find(function (o) {
          return String(o.id) === String(id);
        });

        if (order) node.textContent = elapsedTextBekleyen(order);
      });

      if (bekleyenOrders.length) {
        var oldest = bekleyenOrders.reduce(function (a, b) {
          return getOrderStart(a) < getOrderStart(b) ? a : b;
        });

        byId("bekleyenSummaryTime").textContent = summaryDuration(oldest);
      }
    }, 1000);
  };

  // =====================================================
  // SÜREÇTE
  // =====================================================

  var surecteOrders = [];
  var surecteTimer = null;

  // =====================================================
  // BOŞ DURUM İLLÜSTRASYONLARI
  // =====================================================
  function emptyArt(kind) {
    var A = 'style="fill:var(--blue,#4b94d8)"';
    var AL = 'style="fill:var(--blue,#4b94d8);opacity:.16"';
    var AS = 'style="stroke:var(--blue,#4b94d8)"';
    var ground = '<ellipse cx="80" cy="118" rx="56" ry="6" fill="#8a94a6" opacity=".16"/>';
    if (kind === "waiting") {
      return '<svg viewBox="0 0 160 130" aria-hidden="true">' + ground
        + '<circle cx="80" cy="64" r="46" ' + AL + '/>'
        + '<g class="art-steam" fill="none" stroke-width="3.5" stroke-linecap="round" ' + AS + ' opacity=".55">'
        +   '<path d="M64 46c-6-7 6-11 0-18"/><path d="M80 44c-6-8 6-12 0-20"/><path d="M96 46c-6-7 6-11 0-18"/></g>'
        + '<path d="M50 58h60v22a26 26 0 0 1-26 26h-8a26 26 0 0 1-26-26z" fill="#fff" stroke="#cfd8e6" stroke-width="2.5"/>'
        + '<path d="M50 70h60v10a26 26 0 0 1-26 26h-8a26 26 0 0 1-26-26z" ' + A + ' opacity=".9"/>'
        + '<path d="M110 66h8a10 10 0 0 1 0 20h-9" fill="none" stroke="#cfd8e6" stroke-width="5" stroke-linecap="round"/>'
        + '<rect x="42" y="106" width="76" height="6" rx="3" fill="#dfe6f1"/>'
        + '<g class="art-zz" fill="#9aa8bd" font-family="Arial,sans-serif" font-weight="700"><text x="122" y="40" font-size="14">z</text><text x="132" y="28" font-size="11">z</text></g>'
        + '</svg>';
    }
    if (kind === "active") {
      // Motokurye: arkada teslimat kutusu, kasklı sürücü, scooter tipi motor
      return '<svg viewBox="0 0 160 130" aria-hidden="true">' + ground
        + '<circle cx="82" cy="62" r="46" ' + AL + '/>'
        + '<g class="art-speed" stroke-linecap="round" stroke-width="3" ' + AS + ' opacity=".4"><path d="M6 70h20"/><path d="M12 82h16"/><path d="M4 94h18"/></g>'
        // teslimat kutusu
        + '<rect x="26" y="50" width="32" height="26" rx="5" ' + A + '/>'
        + '<rect x="26" y="58" width="32" height="4" fill="#fff" opacity=".35"/>'
        + '<path d="M36 69h12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".85"/>'
        + '<path d="M34 76v6h16v-6" fill="none" stroke="#64748b" stroke-width="3" stroke-linejoin="round"/>'
        // motor gövdesi
        + '<path d="M40 84q0-9 11-9h38q8 0 10 8l3 11H60q-14 0-20-10z" fill="#475569"/>'
        + '<path d="M97 83l9-25h7l-4 38h-9z" fill="#64748b"/>'
        + '<path d="M48 73h44q4 0 4 4H44q0-4 4-4z" fill="#1e293b"/>'
        + '<path d="M112 62l6 38" stroke="#334155" stroke-width="5" stroke-linecap="round"/>'
        + '<path d="M104 55l16-2" stroke="#334155" stroke-width="5" stroke-linecap="round"/>'
        + '<circle cx="121" cy="64" r="4" fill="#ffd25a"/>'
        // sürücü
        + '<path d="M72 72l7-24" stroke="#f47712" stroke-width="13" stroke-linecap="round"/>'
        + '<path d="M80 52l24 7" stroke="#f47712" stroke-width="6.5" stroke-linecap="round"/>'
        + '<path d="M72 76l17 7 2 13" fill="none" stroke="#1e293b" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'
        + '<circle cx="79" cy="34" r="11" ' + A + '/>'
        + '<path d="M80 31h10a4 4 0 0 1 0 8h-9z" fill="#e8f1fb" opacity=".95"/>'
        // tekerlekler
        + '<circle cx="52" cy="101" r="13" fill="#fff" stroke="#334155" stroke-width="5.5"/><circle cx="52" cy="101" r="3.5" fill="#334155"/>'
        + '<circle cx="118" cy="101" r="13" fill="#fff" stroke="#334155" stroke-width="5.5"/><circle cx="118" cy="101" r="3.5" fill="#334155"/>'
        + '</svg>';
    }
    return '<svg viewBox="0 0 160 130" aria-hidden="true">' + ground
      + '<circle cx="80" cy="64" r="46" ' + AL + '/>'
      + '<rect x="50" y="22" width="60" height="84" rx="9" fill="#fff" stroke="#cfd8e6" stroke-width="2.5"/>'
      + '<rect x="65" y="15" width="30" height="14" rx="5" ' + A + '/>'
      + '<rect x="60" y="82" width="40" height="5" rx="2.5" fill="#dfe6f1"/><rect x="60" y="92" width="26" height="5" rx="2.5" fill="#dfe6f1"/>'
      + '<circle cx="80" cy="58" r="17" ' + A + '/>'
      + '<path class="art-check" d="M71 58l7 7 12-13" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<g class="art-confetti"><circle cx="30" cy="38" r="3.5" fill="#f2b01e"/><circle cx="132" cy="30" r="3" fill="#e0457b"/><rect x="124" y="70" width="7" height="7" rx="2" fill="#1fa463" transform="rotate(20 127 73)"/><rect x="28" y="76" width="7" height="7" rx="2" ' + A + ' transform="rotate(-20 31 79)"/><circle cx="138" cy="96" r="3" ' + A + '/></g>'
      + '</svg>';
  }

  var activeSlider = null;

  // Thumb konumu: editör "Dikey orta" gibi bir transform yazsa bile bozulmaz.
  var setThumbX = function (thumb, px) {
    if (!thumb) return;
    if (!px) {
      // Başlangıç/sıfırlama: inline değerleri kaldır, editörün kendi transform'u (ör. translateY(-50%)) aynen kalsın
      thumb.style.removeProperty("translate");
      thumb.style.removeProperty("transform");
      thumb.style.removeProperty("transition");
      thumb.__kvBase = null;
      return;
    }
    thumb.style.setProperty("transition", "none", "important");
    if (window.CSS && CSS.supports && CSS.supports("translate", "1px 0px")) {
      // "translate" ayrı bir özellik: editörün transform'uyla birleşir, onu bozmaz
      thumb.style.setProperty("translate", px + "px 0px", "important");
    } else {
      // Yedek: editörün mevcut transform'unu koruyup yatay kaydırmayı üstüne ekle
      if (thumb.__kvBase == null) {
        thumb.style.removeProperty("transform");
        var b = getComputedStyle(thumb).transform;
        thumb.__kvBase = (b && b !== "none") ? b : "";
      }
      thumb.style.setProperty("transform", "translateX(" + px + "px) " + thumb.__kvBase, "important");
    }
  };



  function platformInfoSurecte(id) {
    var map = {
      "9":  ["app-9",  "restorangetirsin.png"],
      "15": ["app-15", "logotrk_1.png"],
      "20": ["app-20", "migrosyemek.png"],
      "21": ["app-21", "dhc.png"]
    };

    return map[String(id)] || ["app-default", "paket_siparisi.png"];
  }

  function elapsedTextSurecte(order) {
    // Bekleyen siparişlerle aynı başlangıç tarihi ve dakika:saniye formatı.
    return elapsedTextBekleyen(order);
  }

  function sliderHtml(id, canDeliver) {
    if (!canDeliver) {
      return '<div class="permission-note">' +
        icon("lock") +
        '<span>Teslim etme işlemi bu kurye hesabına kapalı</span></div>';
    }

    return ''
      + '<div class="slide-wrap">'
      + '<div class="slide-track" data-slider-id="' + id + '">'
      + '<div class="slide-fill"></div>'
      + '<div class="slide-label">Teslim etmek için kaydır</div>'
      + '<button class="slide-thumb" type="button">' + icon("chevrons-right") + '</button>'
      + '</div>'
      + '<div class="slide-hint">Tamamlamak için sağa doğru kaydır</div>'
      + '</div>';
  }

  function cardHtmlSurecte(order) {
    var app = platformInfoSurecte(order.externalAppId);
    var id = safe(order.id);
    var name = safe(order.name || "Müşteri");
    var orderNo = safe(order.orderNo);
    var address = safe(order.address || "Adres bilgisi bulunamadı");
    var phone = safe(order.phone);
    var amount = safe(order.amount);
    var payment = safe(order.payment || "Ödeme bilgisi yok");
    var note = String(order.customerNote || "").trim();
    var distance = safe(order.distance || "Mesafe hesaplanıyor...");
    var coordinate = safe(order.coordinate);
    var confirmation = safe(order.confirmation || "");

    var blocks = {
      head:
        '<div class="reference-card-head" data-ds-part="card-head">'
        + '<div class="reference-platform" data-ds-part="platform"><div class="platform ' + app[0] + '"><img src="images/' + safe(app[1]) + '" alt="Platform" draggable="false"></div>'
        + '<div class="elapsed-value" data-ds-part="elapsed">' + elapsedTextSurecte(order) + '</div></div>'
        + '<div class="reference-customer" data-ds-part="customer"><div class="customer-name" data-ds-part="customer-name">' + name + '</div><div class="order-number" data-ds-part="order-number">#' + orderNo + '</div></div>'
        + '<div class="reference-amount" data-ds-part="amount">₺' + amount + '</div></div>',
      address:
        '<div class="reference-address" data-ds-part="address">' + icon("map-pin") + '<span>' + address + '</span></div>' + locationRow(order),
      phone:
        phone ? '<div class="reference-detail" data-ds-part="phone-row">' + icon("phone") + '<span>' + phone + '</span></div>' : '',
      confirmation:
        confirmation ? '<div class="reference-detail confirmation-row" data-ds-part="confirmation"><strong>Onay Kodu</strong><span>' + confirmation + '</span></div>' : '',
      note:
        note ? '<div class="note" data-ds-part="note">' + icon("message-circle") + '<span>' + safe(note) + '</span></div>' : '',
      footer:
        '<div class="reference-card-footer" data-ds-part="card-footer"><span class="reference-payment" data-ds-part="payment">' + icon("wallet") + payment + '</span>'
        + '<span class="reference-distance" data-ds-part="distance" data-distance-id="' + id + '">' + icon("route") + distance + '</span></div>',
      actions:
        '<div class="reference-actions" data-ds-part="actions">'
        + (phone ? '<button class="reference-action" type="button" data-ds-part="btn-phone" data-phone="' + phone + '" data-order-no="' + orderNo + '" data-app-id="' + safe(order.externalAppId) + '">' + icon("phone") + '</button>' : '')
        + (coordinate ? '<button class="reference-action" type="button" data-ds-part="btn-nav" data-nav="' + coordinate + '">' + icon("navigation") + '</button>' : '')
        + '<button class="reference-action" type="button" data-ds-part="btn-assign" data-assign="' + id + '">' + icon("users-round") + '</button>'
        + '</div>'
        + sliderHtml(id, order.canDeliver === true || order.canDeliver === "true")
    };

    var html = '<article class="order-card reference-card" data-order-id="' + id + '" data-ds-part="order-card">';
    getCardLayout().forEach(function (key) {
      if (blocks[key]) html += blocks[key];
    });
    html += '</article>';
    return html;
  }

  function renderSurecte() {
    var root = byId("surecteOrders");
    if (!root) return;

    setCount(byId("surecteCount"), surecteOrders.length);

    if (!surecteOrders.length) {
      if (!kvLoaded.surecte) { showSkeleton(root, 3); return; }
      setEmptyOnce(root, "active",
        '<div class="empty-state"><div class="empty-icon empty-art">' +
        emptyArt("active") +
        '</div><h2>Aktif teslimat yok</h2>' +
        '<p>Teslim aldığın siparişler burada görünecek.</p></div>');

      byId("surecteSummaryTime").textContent = "--:--";
      refreshIcons();
      return;
    }

    patchOrderList(root, surecteOrders, cardHtmlSurecte);

    var oldest = surecteOrders.reduce(function (a, b) {
      return getOrderStart(a) < getOrderStart(b) ? a : b;
    });
    byId("surecteSummaryTime").textContent = summaryDuration(oldest);

    refreshIcons();
  }

  var applySurecteOrders = function (orders) {
    rawActive = Array.isArray(orders) ? orders : [];
    surecteOrders = withLocation(rawActive, true);
    kvLoaded.surecte = true;
    try { document.dispatchEvent(new CustomEvent("kv-active-orders", { detail: surecteOrders })); } catch (e) {}

    renderSurecte();
    markNewOrders("surecteOrders", "surecte", surecteOrders);

    if (surecteTimer) clearInterval(surecteTimer);

    surecteTimer = setInterval(function () {
      document.querySelectorAll("#surecteOrders .elapsed-value").forEach(function (node) {
        var card = node.closest(".order-card");
        if (!card) return;

        var id = card.getAttribute("data-order-id");

        var order = surecteOrders.find(function (o) {
          return String(o.id) === String(id);
        });

        if (order) node.textContent = elapsedTextSurecte(order);
      });

      if (surecteOrders.length) {
        var oldest = surecteOrders.reduce(function (a, b) {
          return getOrderStart(a) < getOrderStart(b) ? a : b;
        });
        byId("surecteSummaryTime").textContent = summaryDuration(oldest);
      }
    }, 1000);
  };

  // =====================================================
  // TAMAMLANAN
  // =====================================================

  var tamamlananOrders = [];

  function completedDate(order) {
    var raw = String(order.deliveryDate || order.insertDate || "").trim();
    if (!raw) return "";
    // Adisyo tarihi çoğunlukla dd.MM.yyyy HH:mm biçiminde gelir.
    var match = raw.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})[ T]+(\d{1,2}:\d{2})/);
    if (match) return match[1].padStart(2, "0") + "." + match[2].padStart(2, "0") + "." + match[3] + " " + match[4];
    var date = new Date(raw);
    if (!isNaN(date.getTime())) {
      return date.toLocaleDateString("tr-TR") + " " + date.toLocaleTimeString("tr-TR", {hour:"2-digit", minute:"2-digit"});
    }
    return raw;
  }

  function cardHtmlTamamlanan(o, currentCourier) {
      var phone = safe(o.phone || "");
      var amount = safe(o.amount || "0");
      var address = safe(o.address || "Adres bilgisi bulunamadı");
      var payment = safe(o.payment || "Ödeme bilgisi yok");
      var orderNo = safe(o.orderNo || "");
      var app = platformInfoBekleyen(o.externalAppId);
      var date = safe(completedDate(o));
      var distance = safe(o.distance || "");
      var note = String(o.customerNote || "").trim();
      var id = safe(o.id);
      return ''
        + '<article class="order-card reference-card completed-order-card" data-order-id="' + id + '">'
        + '<div class="reference-card-head completed-head">'
        + '<div class="reference-platform"><div class="platform ' + app[0] + '"><img src="images/' + safe(app[1]) + '" alt="Platform" draggable="false"></div>'
        + '<div class="completed-label">' + date + '</div></div>'
        + '<div class="reference-customer"><div class="customer-name">' + safe(o.name || "Müşteri") + '</div><div class="order-number">#' + orderNo + '</div>'
        + '<div class="completed-courier">Kurye Adı <strong>' + currentCourier + '</strong></div>'
        + '<div class="completed-payment">' + payment + '</div></div>'
        + '<div class="reference-amount">₺' + amount + '</div><span class="completed-chevron">' + icon("chevron-right") + '</span></div>'
        + '<div class="completed-contact-row">'
        + (phone ? '<span class="completed-phone">' + icon("phone") + '<span>' + phone + '</span></span>' : '<span class="completed-phone">Telefon bilgisi yok</span>')
        + '<button type="button" class="customer-info-toggle" data-customer-toggle="' + id + '">' + icon("user-round") + '<span>Müşteri Bilgileri</span>' + icon("chevron-down") + '</button>'
        + '</div>'
        + '<div class="completed-extra" data-customer-details="' + id + '" hidden>'
        + '<div class="reference-detail">' + icon("map-pin") + '<span>' + address + '</span></div>'
        + '<div class="reference-detail">' + icon("wallet") + '<span>' + payment + '</span></div>'
        + (distance ? '<div class="reference-detail">' + icon("route") + '<span>' + distance + '</span></div>' : '')
        + (note ? '<div class="note">' + icon("message-circle") + '<span>' + safe(note) + '</span></div>' : '')
        + '</div></article>';
  }

  function renderTamamlanan() {
    var root = byId("tamamlananOrders");
    if (!root) return;

    setCount(byId("tamamlananCount"), tamamlananOrders.length);

    if (!tamamlananOrders.length) {
      if (!kvLoaded.tamamlanan) { showSkeleton(root, 2); return; }
      setEmptyOnce(root, "done",
        '<div class="empty-state"><div class="empty-icon empty-art">' +
        emptyArt("done") +
        '</div><h2>Henüz tamamlanan yok</h2>' +
        '<p>Teslim ettiğin siparişler burada listelenecek.</p></div>');
      refreshIcons();
      return;
    }

    var currentCourier = safe((byId("courierName") && byId("courierName").textContent) || "Kurye");
    patchOrderList(root, tamamlananOrders, function (o) { return cardHtmlTamamlanan(o, currentCourier); });

    refreshIcons();
  }

  window.setTamamlananOrders = function (orders) {
    tamamlananOrders = Array.isArray(orders) ? orders.slice() : [];
    // Sipariş numarası en yüksek olan en üstte (ör. #145 üstte, #123 altta)
    var numOf = function (o) {
      var m = String((o && (o.orderNo != null ? o.orderNo : o.id)) || "").match(/\d+/g);
      return m ? parseInt(m.join(""), 10) : -1;
    };
    tamamlananOrders.sort(function (a, b) { return numOf(b) - numOf(a); });
    kvLoaded.tamamlanan = true;
    renderTamamlanan();
  };

  // =====================================================
  // ANDROID KÖPRÜLERİ
  // =====================================================

  window.setCourierInfo = function (name, id) {
    if (byId("courierName")) {
      byId("courierName").textContent = name || "Kurye";
    }

    if (byId("courierId")) {
      byId("courierId").textContent = id ? "#" + id : "#—";
    }
    // Kurye adı geç gelen native köprüyle güncellendiğinde tamamlanan kartları da yenile.
    if (typeof renderTamamlanan === "function") renderTamamlanan();
  };

  window.updateDistance = function (id, distance) {
    document.querySelectorAll("[data-distance-id]").forEach(function (el) {
      if (el.getAttribute("data-distance-id") === String(id)) {
        var next = String(distance || "");
        if (el.textContent === next) return;
        el.textContent = next;
        if (isAnimOn("micro") && el.animate) {
          el.animate(
            [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
            { duration: 260, easing: "ease-out" }
          );
        }
      }
    });
  };


  // =====================================================
  // SİPARİŞ KAYBOLMA ANİMASYONU (onay işareti)
  // Teslim alınan / teslim edilen kart: yeşil onay -> solma -> yukarı kapanma
  // =====================================================

  var kvAnimBusy = {};

  // ---- Yeni sipariş vurgusu ----
  // İlk yüklemede (liste daha önce hiç gelmediyse) hiçbir kart vurgulanmaz.
  var kvSeenIds = { bekleyen: null, surecte: null };

  function markNewOrders(rootId, key, list) {
    var ids = list.map(function (o) { return String(o.id); });
    var prev = kvSeenIds[key];
    kvSeenIds[key] = ids;
    if (!prev || !isAnimOn("neworder")) return;
    var root = byId(rootId);
    if (!root) return;
    ids.forEach(function (id) {
      if (prev.indexOf(id) !== -1) return;
      var card = root.querySelector('.order-card[data-order-id="' + id + '"]');
      if (!card) return;
      card.classList.add("kv-new");
      setTimeout(function () { card.classList.remove("kv-new"); }, 2700);
    });
  }

  // Bu kuryenin kendi işlemleri (teslim al / teslim et) -> onay işareti
  // İşaretlenmemiş kartlar (başka kurye aldı, iptal vb.) -> sağa savrulur
  var kvMine = {};

  function kvMarkMine(id, kind) {
    id = String(id);
    kvMine[id] = kind || "take";
    setTimeout(function () { delete kvMine[id]; }, 15000);
  }

  function kvCollapse(card) {
    var cs = getComputedStyle(card);
    var h = card.offsetHeight;
    card.style.overflow = "hidden";
    return card.animate([
      { height: h + "px", marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, borderTopWidth: cs.borderTopWidth, borderBottomWidth: cs.borderBottomWidth },
      { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px" }
    ], { duration: 260, easing: "ease-in-out", fill: "forwards" }).finished;
  }

  function kvAnimateOut(cards, done) {
    var finished = false;
    var roots = [];
    function end() {
      if (finished) return;
      finished = true;
      roots.forEach(function (r) { r.style.overflowX = ""; });
      done();
    }
    var left = cards.length;
    function one() { left -= 1; if (left <= 0) end(); }

    setTimeout(end, 1800); // güvenlik: animasyon takılırsa listeyi yine de güncelle

    cards.forEach(function (card) {
      try {
        var kind = kvMine[card.getAttribute("data-order-id")] || "";
        var parent = card.parentNode;
        if (parent && roots.indexOf(parent) === -1) { roots.push(parent); parent.style.overflowX = "clip"; }

        if (kind !== "deliver") {
          // Ben teslim aldım -> sağa savrul; başka kurye aldı / iptal -> sola savrul
          var frames = kind === "take"
            ? [{ transform: "translateX(0) rotate(0deg)", opacity: 1 }, { transform: "translateX(110%) rotate(6deg)", opacity: 0 }]
            : [{ transform: "translateX(0) rotate(0deg)", opacity: 1 }, { transform: "translateX(-110%) rotate(-6deg)", opacity: 0 }];
          card.animate(frames, { duration: 340, easing: "ease-in", fill: "forwards" }).finished
            .then(function () { return kvCollapse(card); })
            .then(one, one);
          return;
        }

        card.style.position = "relative";
        var ov = document.createElement("div");
        ov.className = "kv-done-overlay";
        ov.innerHTML = '<svg viewBox="0 0 52 52" width="44" height="44" aria-hidden="true">' +
          '<circle cx="26" cy="26" r="23" fill="none" stroke="currentColor" stroke-width="3" opacity=".35"/>' +
          '<path class="kv-done-check" d="M15 27 l8 8 l15 -17" fill="none" stroke="currentColor" ' +
          'stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        card.appendChild(ov);

        ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: "forwards" }).finished
          .then(function () { return new Promise(function (r) { setTimeout(r, 380); }); })
          .then(function () {
            return card.animate(
              [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.96)" }],
              { duration: 220, easing: "ease-in", fill: "forwards" }
            ).finished;
          })
          .then(function () { return kvCollapse(card); })
          .then(one, one);
      } catch (err) {
        one();
      }
    });
  }

  function kvWrapOrders(rootId, apply) {
    return function (orders) {
      var list = Array.isArray(orders) ? orders : [];
      var st = kvAnimBusy[rootId];

      // Animasyon sürerken gelen güncelleme beklesin, bitince uygulansın
      if (st) { st.pending = list; return; }

      var root = byId(rootId);
      var newIds = list.map(function (o) { return String(o.id); });
      var gone = root && root.offsetParent && Element.prototype.animate
        ? Array.prototype.filter.call(root.querySelectorAll(".order-card[data-order-id]"), function (card) {
            return newIds.indexOf(card.getAttribute("data-order-id")) === -1;
          })
        : [];

      if (!gone.length) { apply(list); return; }

      st = kvAnimBusy[rootId] = { pending: null };
      kvAnimateOut(gone, function () {
        var next = st.pending || list;
        kvAnimBusy[rootId] = null;
        apply(next);
      });
    };
  }

  window.setBekleyenOrders = kvWrapOrders("bekleyenOrders", applyBekleyenOrders);
  window.setSurecteOrders = kvWrapOrders("surecteOrders", applySurecteOrders);

  window.deliveryResult = function (id, success, message) {
    document.querySelectorAll(".slide-track").forEach(function (track) {
      if (track.getAttribute("data-slider-id") !== String(id)) return;

      track.classList.remove("is-loading");
      track.classList.toggle("is-complete", !!success);

      var thumb = track.querySelector(".slide-thumb");
      var label = track.querySelector(".slide-label");

      if (success) {
        track.style.setProperty("--slide-progress", "100%");
        if (label) label.textContent = "Teslim edildi";
      } else {
        track.style.setProperty("--slide-progress", "0%");
        if (thumb) setThumbX(thumb, 0);
        if (label) label.textContent = "Tekrar kaydır";
      }
    });

    if (message && window.Android && typeof Android.showMessage === "function") {
      Android.showMessage(String(message));
    }
  };

  // =====================================================
  // BUTON OLAYLARI
  // =====================================================

  document.addEventListener("click", function (e) {
    var refreshBtn = e.target.closest("[data-refresh]");
    if (refreshBtn) {
      // Sayfayı yeniden yüklemek oturumu sıfırlıyordu: bunun yerine listeleri API'den tekrar çek
      if (refreshBtn.classList.contains("kv-refreshing")) return;
      var scope = refreshBtn.classList.contains("section-refresh") ? "completed" : "all";
      refreshBtn.classList.add("kv-refreshing");
      if (window.Android && typeof Android.refreshOrders === "function") {
        Android.refreshOrders(scope);
      }
      setTimeout(function () { refreshBtn.classList.remove("kv-refreshing"); }, 1800);
      return;
    }
    if (e.target.closest("[data-support]")) {
      if (window.Android && typeof Android.showMessage === "function") Android.showMessage("Destek için işletme yöneticinizle iletişime geçin.");
      return;
    }
    if (e.target.closest("[data-notifications]")) {
      if (window.Android && typeof Android.showMessage === "function") Android.showMessage("Yeni bildirim bulunmuyor.");
      return;
    }

    var bottomItem = e.target.closest("[data-bottom]");
    if (bottomItem) {
      // Görsel editör açıkken alt gezinmeyi yok say
      if (document.body.classList.contains("kv-editing")) return;

      document.querySelectorAll(".bottom-nav-item").forEach(function (item) {
        item.classList.toggle("active", item === bottomItem);
      });
      var destination = bottomItem.getAttribute("data-bottom");

      if (destination === "settings") {
        openSettings();
        return;
      }

      if (destination === "sales") {
        closeSettings();
        openSales();
        return;
      }

      // orders
      closeSettings();
      closeSales();
      return;
    }

    var customerToggle = e.target.closest("[data-customer-toggle]");
    if (customerToggle) {
      var customerId = customerToggle.getAttribute("data-customer-toggle");
      var details = document.querySelector('[data-customer-details="' + customerId + '"]');
      if (details) {
        if (details._busy) return;
        var opening = details.hidden;
        customerToggle.classList.toggle("expanded", opening);

        if (!isAnimOn("screen") || !details.animate) {
          details.hidden = !opening;
        } else if (opening) {
          details.hidden = false;
          details._busy = true;
          details.style.overflow = "hidden";
          var openAnim = details.animate(
            [{ height: "0px", opacity: 0 }, { height: details.scrollHeight + "px", opacity: 1 }],
            { duration: 260, easing: "cubic-bezier(.25,.8,.25,1)" }
          );
          openAnim.onfinish = openAnim.oncancel = function () {
            details.style.overflow = "";
            details._busy = false;
          };
        } else {
          details._busy = true;
          details.style.overflow = "hidden";
          var closeAnim = details.animate(
            [{ height: details.offsetHeight + "px", opacity: 1 }, { height: "0px", opacity: 0 }],
            { duration: 200, easing: "ease-in" }
          );
          closeAnim.onfinish = closeAnim.oncancel = function () {
            details.hidden = true;
            details.style.overflow = "";
            details._busy = false;
          };
        }
      }
      return;
    }

    var take = e.target.closest("[data-take-id]");

    if (take) {
      var id = take.getAttribute("data-take-id");
      kvMarkMine(id, "take");

      take.disabled = true;
      take.setAttribute("data-kv-busy", String(Date.now()));
      take.innerHTML = "<span>İşleniyor...</span>";

      if (window.Android && typeof Android.sendToDelivery === "function") {
        Android.sendToDelivery(String(id));
      }

      return;
    }

    var phone = e.target.closest("[data-phone]");

    if (phone) {
      if (window.Android && typeof Android.callPhone === "function") {
        Android.callPhone(
          phone.getAttribute("data-phone"),
          phone.getAttribute("data-order-no") || "",
          phone.getAttribute("data-app-id") || ""
        );
      }

      return;
    }

    var nav = e.target.closest("[data-nav], [data-coordinate]");

    if (nav) {
      var coord = nav.getAttribute("data-nav") ||
        nav.getAttribute("data-coordinate");

      if (window.Android && typeof Android.openNavigation === "function") {
        Android.openNavigation(String(coord));
      }

      return;
    }

    var assign = e.target.closest("[data-assign]");

    if (assign) {
      var assignId = assign.getAttribute("data-assign");

      if (window.Android && typeof Android.assignCourier === "function") {
        openAssignSheet(String(assignId));
      } else if (window.Android && typeof Android.showCourierDialog === "function") {
        Android.showCourierDialog(String(assignId));
      } else if (window.Android && typeof Android.showMessage === "function") {
        Android.showMessage("Kurye değiştirme özelliği şu an kullanılamıyor");
      }

      return;
    }
  });

  // =====================================================
  // TESLİMAT SLIDER
  // =====================================================

  document.addEventListener("pointerdown", function (e) {
    var thumb = e.target.closest(".slide-thumb");
    if (!thumb) return;

    var track = thumb.closest(".slide-track");

    if (
      !track ||
      track.classList.contains("is-loading") ||
      track.classList.contains("is-complete")
    ) return;

    var rect = track.getBoundingClientRect();
    var thumbWidth = thumb.getBoundingClientRect().width;
    // Editörde thumb genişliği track'e yakın verilmişse hareket alanı sıfırlanmasın
    if (thumbWidth > rect.width * 0.6) thumbWidth = 44;
    var max = Math.max(0, rect.width - thumbWidth - 8);

    var start = e.clientX;
    var current = 0;
    var moved = false;

    activeSlider = track;
    sliderActive = true;
    try { thumb.setPointerCapture(e.pointerId); } catch (err) {}

    if (e.cancelable) e.preventDefault();

    function move(ev) {
      if (activeSlider !== track) return;

      if (ev.cancelable) ev.preventDefault();

      current = Math.max(0, Math.min(max, ev.clientX - start));

      if (Math.abs(current) > 2) moved = true;

      setThumbX(thumb, current);

      track.style.setProperty(
        "--slide-progress",
        ((current / (max || 1)) * 100) + "%"
      );

      var label = track.querySelector(".slide-label");

      if (label) {
        label.textContent =
          current / (max || 1) >= 0.9
            ? "Bırak ve teslim et"
            : "Teslim etmek için kaydır";
      }
    }

    function finish() {
      if (activeSlider !== track) return;

      activeSlider = null;
      sliderActive = false;

      var id = track.getAttribute("data-slider-id");

      if (current >= max * 0.9 && moved) {
        track.classList.add("is-loading");
        kvMarkMine(id, "deliver");

        var label = track.querySelector(".slide-label");

        if (label) label.textContent = "Teslim ediliyor...";

        if (window.Android && typeof Android.deliverOrder === "function") {
          try { if (window.KVAddress) KVAddress.delivered(surecteOrders.filter(function (x) { return String(x.id) === String(id); })[0]); } catch (e) {}
          Android.deliverOrder(String(id));
        } else {
          track.classList.remove("is-loading");
          setThumbX(thumb, 0);
          track.style.setProperty("--slide-progress", "0%");
        }
      } else {
        setThumbX(thumb, 0);
        track.style.setProperty("--slide-progress", "0%");

        var label = track.querySelector(".slide-label");

        if (label) label.textContent = "Teslim etmek için kaydır";
      }

      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
    }

    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
  }, { passive: false });


  // =====================================================
  // AKSİYON BUTONLARI: her zaman soldan sağa Telefon → Navigasyon → Kurye
  // =====================================================
  var ACTION_ORDER = ["btn-phone", "btn-nav", "btn-assign", "btn-take"];
  var normalizingActions = false;

  function normalizeActionOrder(root) {
    if (normalizingActions) return;
    normalizingActions = true;
    try {
      var rows = (root || document).querySelectorAll(".reference-actions");
      Array.prototype.forEach.call(rows, function (row) {
        var kids = Array.prototype.slice.call(row.children);
        var ranked = kids.map(function (el, i) {
          var p = el.getAttribute("data-ds-part");
          var r = ACTION_ORDER.indexOf(p);
          return { el: el, i: i, r: r < 0 ? 99 : r };
        });
        var sorted = ranked.slice().sort(function (a, b) { return a.r - b.r || a.i - b.i; });
        var same = sorted.every(function (x, k) { return x.el === kids[k]; });
        if (same) return;
        sorted.forEach(function (x) { row.appendChild(x.el); });
      });
    } finally {
      normalizingActions = false;
    }
  }

  (function initActionOrder() {
    function run() { normalizeActionOrder(document); }
    var t = 0;
    var mo = new MutationObserver(function () {
      if (normalizingActions) return;
      clearTimeout(t);
      t = setTimeout(run, 0);
    });
    function start() {
      run();
      mo.observe(document.body, { childList: true, subtree: true });
    }
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start);
  })();

  // =====================================================
  // KART DÜZENİ (eski Design Studio kaydıyla geriye dönük uyum)
  // =====================================================
  // Eski Design Studio kaldırıldı. Kullanıcının daha önce kaydettiği kart parça
  // sırası (varsa) YALNIZCA OKUNUR; hiçbir eski veri silinmez veya değiştirilmez.
  // Yeni sıralama / özelleştirme "Görsel Tasarım Editörü" (editor/*.js) ile yapılır.
  var DEFAULT_CARD_LAYOUT = [
    "head",
    "address",
    "phone",
    "confirmation",
    "note",
    "footer",
    "actions"
  ];
  var legacyCardLayoutCache = null;

  function getCardLayout() {
    if (legacyCardLayoutCache) return legacyCardLayoutCache;
    var layout = null;
    try {
      var raw = null;
      if (window.Android && typeof Android.loadDesign === "function") raw = Android.loadDesign();
      if (!raw || raw.length < 3) raw = localStorage.getItem("kurye_design_studio_v1");
      var data = raw ? JSON.parse(raw) : null;
      var prof = data && data["default"];
      if (prof && Array.isArray(prof.cardLayout) && prof.cardLayout.length) layout = prof.cardLayout.slice();
    } catch (e) {}
    legacyCardLayoutCache = layout || DEFAULT_CARD_LAYOUT.slice();
    return legacyCardLayoutCache;
  }
  window.getCardLayout = getCardLayout;

  // ---- Settings ekranı ----
  // Ayarlardaki sürüm yazısı: APK sürümü + R2'den inen arayüz dosyalarının sürümü
  function updateVersionLabel() {
    var el = byId("appVersionLabel");
    if (!el || !window.Android) return;
    try {
      var apk = typeof Android.getAppVersionName === "function" ? String(Android.getAppVersionName() || "") : "";
      var web = typeof Android.getWebVersionName === "function" ? String(Android.getWebVersionName() || "") : "";
      var parts = [];
      if (apk) parts.push("APK " + apk);
      if (web) parts.push("Arayüz " + web);
      if (parts.length) el.textContent = "Adisyo Remod By Swind : " + parts.join(" · ");
    } catch (e) {}
  }

  function openSettings() {
    updateVersionLabel();
    closeSales();
    var view = byId("settingsView");
    if (view) {
      if (view._leaveT) {
        clearTimeout(view._leaveT);
        view._leaveT = null;
        view.classList.remove("kv-out");
      }
      view.hidden = false;
      document.body.classList.add("settings-open");
    }
    document.querySelectorAll(".bottom-nav-item").forEach(function (item) {
      item.classList.toggle("active", item.getAttribute("data-bottom") === "settings");
    });
    // kurye adını doldur
    var nameEl = byId("courierName");
    var idEl = byId("courierId");
    var sName = byId("settingsCourierName");
    var sId = byId("settingsCourierId");
    if (sName && nameEl) sName.textContent = nameEl.textContent || "Kurye";
    if (sId && idEl) sId.textContent = idEl.textContent || "#—";
    refreshIcons();
  }

  function closeSettings() {
    var view = byId("settingsView");
    document.body.classList.remove("settings-open");
    if (!view || view.hidden) return;

    if (isAnimOn("screen") && view.animate) {
      if (view._leaveT) return; // zaten kapanıyor
      view.classList.add("kv-out");
      view._leaveT = setTimeout(function () {
        view.hidden = true;
        view.classList.remove("kv-out");
        view._leaveT = null;
      }, 200);
    } else {
      view.hidden = true;
    }
  }

  // ---- Satışlar ekranı ----
  var salesStartDate = null;
  var salesEndDate = null;
  var salesPaymentsCache = [];

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function formatTrDate(d) {
    var months = [
      "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
      "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
    ];
    return d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear();
  }

  function toInputDate(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function parseInputDate(s) {
    var p = (s || "").split("-");
    if (p.length !== 3) return null;
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  /** Yerel gün → API ISO (UTC) başlangıç / bitiş */
  function toApiStartIso(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    return x.toISOString();
  }
  function toApiEndIso(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
    return x.toISOString();
  }

  function formatMoney(n) {
    var num = Number(n) || 0;
    try {
      return "₺" + num.toLocaleString("tr-TR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    } catch (e) {
      return "₺" + num.toFixed(2);
    }
  }

  function ensureSalesDefaultDates() {
    if (!salesStartDate || !salesEndDate) {
      var today = new Date();
      today.setHours(0, 0, 0, 0);
      var tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      salesStartDate = today;
      salesEndDate = tomorrow;
    }
  }

  function updateSalesDateLabels() {
    ensureSalesDefaultDates();
    var sBtn = byId("salesStartBtn");
    var eBtn = byId("salesEndBtn");
    var sIn = byId("salesStartInput");
    var eIn = byId("salesEndInput");
    if (sBtn) sBtn.textContent = formatTrDate(salesStartDate);
    if (eBtn) eBtn.textContent = formatTrDate(salesEndDate);
    if (sIn) sIn.value = toInputDate(salesStartDate);
    if (eIn) eIn.value = toInputDate(salesEndDate);
  }

  function setSalesStatus(msg, isError) {
    var el = byId("salesStatus");
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.textContent = msg;
    el.classList.toggle("error", !!isError);
  }

  function renderSalesSummary(data) {
    if (!data) return;
    var r = data.result || data;
    var net = byId("salesNet");
    var count = byId("salesCount");
    var discount = byId("salesDiscount");
    var cancelled = byId("salesCancelled");
    var paid = byId("salesPaid");
    var unpaid = byId("salesUnpaid");
    var total = byId("salesTotal");

    setAnimatedValue(net, r.ordersTotal != null ? r.ordersTotal : r.ordersPaidTotal, formatMoney);
    setAnimatedValue(count, r.orderCount != null ? r.orderCount : 0, fmtInt);
    setAnimatedValue(discount, r.totalDiscount, formatMoney);
    setAnimatedValue(cancelled, r.cancelledOrdersTotal, formatMoney);
    setAnimatedValue(paid, r.ordersPaidTotal, formatMoney);
    setAnimatedValue(unpaid, r.unpaidOrdersTotal, formatMoney);
    setAnimatedValue(total, r.ordersTotal != null ? r.ordersTotal : r.ordersPaidTotal, formatMoney);

    salesPaymentsCache = r.payments || [];
    setSalesStatus("");
    refreshIcons();
  }

  function fillSalesPaymentsList() {
    var payBox = byId("salesPayments");
    if (!payBox) return;
    payBox.innerHTML = "";
    var payments = salesPaymentsCache || [];
    if (!payments.length) {
      var empty = document.createElement("div");
      empty.className = "sales-pay-row";
      empty.innerHTML = "<span>Ödeme kaydı yok</span><span></span>";
      payBox.appendChild(empty);
      return;
    }
    for (var i = 0; i < payments.length; i++) {
      var p = payments[i];
      var row = document.createElement("div");
      row.className = "sales-pay-row";
      var name = p.paymentType || "Ödeme";
      var amt = p.currencyAmount != null ? p.currencyAmount : p.defaultAmount;
      row.innerHTML = "<span>" + safe(name) + "</span><span>" + formatMoney(amt) + "</span>";
      payBox.appendChild(row);
    }
  }

  function openSalesPaymentsSheet() {
    fillSalesPaymentsList();
    var sheet = byId("salesSheet");
    var backdrop = byId("salesSheetBackdrop");
    if (sheet) sheet.hidden = false;
    if (backdrop) backdrop.hidden = false;
    refreshIcons();
  }

  function closeSalesPaymentsSheet() {
    var sheet = byId("salesSheet");
    var backdrop = byId("salesSheetBackdrop");
    if (sheet) sheet.hidden = true;
    if (backdrop) backdrop.hidden = true;
  }

  function fetchSalesSummary() {
    ensureSalesDefaultDates();
    updateSalesDateLabels();
    setSalesStatus("Yükleniyor...");
    var startIso = toApiStartIso(salesStartDate);
    var endIso = toApiEndIso(salesEndDate);

    if (window.Android && typeof Android.fetchSalesSummary === "function") {
      try {
        Android.fetchSalesSummary(startIso, endIso);
      } catch (e) {
        setSalesStatus("İstek gönderilemedi", true);
      }
    } else {
      setSalesStatus("Native köprü yok (test)", true);
    }
  }

  function openSales() {
    closeSettings();
    var view = byId("salesView");
    if (view) view.hidden = false;
    document.body.classList.add("sales-open");

    // ana sipariş UI gizle
    ["pageDots", "pager"].forEach(function (id) {
      var el = byId(id);
      if (el) el.hidden = true;
    });
    var topbar = document.querySelector(".app-topbar");
    if (topbar) topbar.hidden = true;

    document.querySelectorAll(".bottom-nav-item").forEach(function (item) {
      item.classList.toggle("active", item.getAttribute("data-bottom") === "sales");
    });

    ["salesNet", "salesCount", "salesDiscount", "salesCancelled", "salesPaid", "salesUnpaid", "salesTotal"]
      .forEach(function (sid) { var n = byId(sid); if (n) n._cv = undefined; });

    ensureSalesDefaultDates();
    updateSalesDateLabels();
    fetchSalesSummary();
    refreshIcons();
  }

  function closeSales() {
    closeSalesPaymentsSheet();
    var view = byId("salesView");
    if (view) view.hidden = true;
    document.body.classList.remove("sales-open");

    ["pageDots", "pager"].forEach(function (id) {
      var el = byId(id);
      if (el) el.hidden = false;
    });
    var topbar = document.querySelector(".app-topbar");
    if (topbar) topbar.hidden = false;

    document.querySelectorAll(".bottom-nav-item").forEach(function (item) {
      item.classList.toggle("active", item.getAttribute("data-bottom") === "orders");
    });
  }

  function initSales() {
    var sBtn = byId("salesStartBtn");
    var eBtn = byId("salesEndBtn");
    var sIn = byId("salesStartInput");
    var eIn = byId("salesEndInput");
    var refresh1 = byId("salesRefresh");
    var refresh2 = byId("salesDateRefresh");
    var toggle = byId("salesIncomeToggle");

    if (sBtn && sIn) {
      sBtn.addEventListener("click", function () {
        try { sIn.showPicker ? sIn.showPicker() : sIn.click(); } catch (e) { sIn.click(); }
      });
      sIn.addEventListener("change", function () {
        var d = parseInputDate(sIn.value);
        if (d) {
          salesStartDate = d;
          if (salesEndDate && salesStartDate > salesEndDate) salesEndDate = new Date(salesStartDate);
          updateSalesDateLabels();
          fetchSalesSummary();
        }
      });
    }
    if (eBtn && eIn) {
      eBtn.addEventListener("click", function () {
        try { eIn.showPicker ? eIn.showPicker() : eIn.click(); } catch (e) { eIn.click(); }
      });
      eIn.addEventListener("change", function () {
        var d = parseInputDate(eIn.value);
        if (d) {
          salesEndDate = d;
          if (salesStartDate && salesEndDate < salesStartDate) salesStartDate = new Date(salesEndDate);
          updateSalesDateLabels();
          fetchSalesSummary();
        }
      });
    }
    if (refresh1) refresh1.addEventListener("click", fetchSalesSummary);
    if (refresh2) refresh2.addEventListener("click", fetchSalesSummary);

    if (toggle) {
      toggle.addEventListener("click", function () {
        openSalesPaymentsSheet();
      });
    }
    var sheetClose = byId("salesSheetClose");
    var sheetBackdrop = byId("salesSheetBackdrop");
    if (sheetClose) sheetClose.addEventListener("click", closeSalesPaymentsSheet);
    if (sheetBackdrop) sheetBackdrop.addEventListener("click", closeSalesPaymentsSheet);

    // Native callback
    window.onSalesSummary = function (jsonStr) {
      try {
        var data = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
        if (data && (data.isSuccess === false)) {
          setSalesStatus(data.errorMessage || "Veri alınamadı", true);
          return;
        }
        renderSalesSummary(data);
      } catch (e) {
        setSalesStatus("Veri okunamadı", true);
      }
    };
    window.onSalesSummaryError = function (msg) {
      setSalesStatus(msg || "Satış özeti alınamadı", true);
    };
  }

  // ---- Harita teması ayarı + yeniden başlatma bildirimi ----
  function initMapThemeSetting() {
    var seg = byId("mapThemeSeg");
    if (!seg) return;
    function sync() {
      var cur = (window.KVMap && KVMap.getThemePref) ? KVMap.getThemePref() : "auto";
      Array.prototype.forEach.call(seg.querySelectorAll("[data-map-theme]"), function (b) {
        b.classList.toggle("on", b.getAttribute("data-map-theme") === cur);
      });
    }
    sync();
    seg.addEventListener("click", function (e) {
      var b = e.target.closest("[data-map-theme]");
      if (!b) return;
      var val = b.getAttribute("data-map-theme");
      if (window.KVMap && KVMap.setThemePref) KVMap.setThemePref(val);   // gerekirse "kv-restart-needed" olayı tetiklenir
      else try { localStorage.setItem("kv_map_theme_pref", val); } catch (x) {}
      sync();
    });
  }

  // Tema değişikliği canlı uygulanamıyorsa kullanıcıya bildir ve istenirse uygulamayı yeniden başlat
  var restartAsked = false;
  function showRestartDialog(reason) {
    if (restartAsked) return;
    restartAsked = true;
    var wrap = document.createElement("div");
    wrap.className = "kv-restart-backdrop";
    wrap.innerHTML =
      '<div class="kv-restart-box" role="dialog" aria-modal="true">' +
      '<b>Yeniden başlatma gerekiyor</b>' +
      '<p>' + (reason === "map-theme" ? "Harita temasının değişmesi" : "Bu değişikliğin uygulanması") +
      ' için uygulamanın yeniden başlatılması gerekiyor.</p>' +
      '<div class="kv-restart-actions">' +
      '<button type="button" class="kv-ui-btn kv-ui-reset" data-later>Sonra</button>' +
      '<button type="button" class="kv-ui-btn kv-ui-save" data-now>Şimdi yeniden başlat</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    function close() { restartAsked = false; if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.querySelector("[data-later]").addEventListener("click", close);
    wrap.querySelector("[data-now]").addEventListener("click", function () {
      if (window.Android && typeof Android.kvRestartApp === "function") { try { Android.kvRestartApp(); return; } catch (e) {} }
      window.location.reload();     // yedek: Android köprüsü yoksa sayfayı yenile
    });
  }
  document.addEventListener("kv-restart-needed", function (e) { showRestartDialog(e.detail && e.detail.reason); });

  // ---- Event bağlama ----
  function initSettingsPanel() {

    // Settings
    var backBtn = byId("settingsBack");
    if (backBtn) backBtn.addEventListener("click", closeSettings);

    var openThemeBtn = byId("openThemePicker");
    if (openThemeBtn) {
      openThemeBtn.addEventListener("click", function () {
        if (window.KV && KV.Theme && typeof KV.Theme.openPicker === "function") KV.Theme.openPicker();
      });
    }

    initMapThemeSetting();

    syncAnimToggles();
    var animBtns = document.querySelectorAll("[data-anim-key]");
    Array.prototype.forEach.call(animBtns, function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-anim-key");
        setAnimOn(key, !isAnimOn(key));
        syncAnimToggles();
        if (window.Android && typeof Android.showMessage === "function") {
          Android.showMessage(ANIM_LABELS[key] + (isAnimOn(key) ? " açıldı" : " kapatıldı"));
        }
      });
    });

    var openVeBtn = byId("openVisualEditor");
    if (openVeBtn) {
      openVeBtn.addEventListener("click", function () {
        if (window.KV && KV.Editor && typeof KV.Editor.open === "function") KV.Editor.open();
        else if (window.Android && typeof Android.showMessage === "function") Android.showMessage("Görsel editör yüklenemedi");
      });
    }

    // Admin yenile
    var adminRefresh = byId("adminRefreshUsers");
    if (adminRefresh) {
      adminRefresh.addEventListener("click", function () {
        if (window.Android && typeof Android.fetchAllUsers === "function") {
          Android.fetchAllUsers();
        }
      });
    }

    // Güncelleme kontrol
    var checkUpd = byId("checkUpdateBtn");
    if (checkUpd) {
      checkUpd.addEventListener("click", function () {
        if (window.Android && typeof Android.requestAppUpdate === "function") {
          Android.requestAppUpdate();
        } else {
          alert("Güncelleme servisi hazır değil.");
        }
      });
    }

    // Çıkış Yap
    var logoutBtn = byId("settingsLogout");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        var modal = byId("logoutConfirmModal");
        var confirmButton = byId("logoutConfirmButton");
        if (!modal || !confirmButton) return;

        function closeLogoutModal() {
          modal.hidden = true;
          modal.setAttribute("aria-hidden", "true");
          confirmButton.onclick = null;
        }

        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");

        modal.querySelectorAll("[data-logout-cancel]").forEach(function (button) {
          button.onclick = closeLogoutModal;
        });

        confirmButton.onclick = function () {
          closeLogoutModal();

        // Web tarafındaki kayıtlı giriş bilgisini temizle.
        try { localStorage.removeItem("adisyo_login"); } catch (e) {}

        // Native Android tarafında desteklenen oturum/kimlik bilgisi temizleme
        // metotlarını çağır. Bu metotlar yoksa web tarafı yine temizlenir.
        try {
          if (window.Android && typeof Android.clearSavedLogin === "function") {
            Android.clearSavedLogin();
          }
          if (window.Android && typeof Android.kvStopSharing === "function") {
            Android.kvStopSharing();
          }
          if (window.KVDiag) KVDiag.logout();
          if (window.Android && typeof Android.logout === "function") {
            Android.logout();
          }
        } catch (e) {}

        // Giriş ekranına dön ve form alanlarını temizle.
        isLoggedIn = false;
        closeSettings();
        closeSales();

        if (window.KV && KV.Editor && typeof KV.Editor.close === "function") KV.Editor.close(true);

        ["app-topbar", "pageDots", "pager", "bottomNav"].forEach(function (id) {
          var el = document.querySelector('[data-ds-id="' + id + '"]') || byId(id);
          if (el) el.hidden = true;
        });

        var login = byId("loginScreen");
        if (login) {
          login.hidden = false;
          login.classList.remove("hidden");
        }
        document.body.classList.add("login-active");

        var phone = byId("loginPhone");
        var password = byId("loginPassword");
        var remember = byId("loginRemember");
        var error = byId("loginError");
        if (phone) phone.value = "";
        if (password) password.value = "";
        if (remember) remember.checked = false;
        if (error) error.hidden = true;

        var loginBtn = byId("loginSubmit");
        if (loginBtn) loginBtn.disabled = false;
        };
      });
    }
  }

  // =====================================================
  // GÖRSEL EDİTÖR KÖPRÜSÜ (editor/*.js tarafından kullanılır)
  // =====================================================
  // Editör, uygulamanın kendi kart çizicilerini kullanarak (veri yoksa) örnek kart
  // gösterir; sayfa geçişlerini de bu küçük API ile yapar. İş mantığı değişmez.
  window.KuryeApp = {
    version: 2,
    showPage: function (name) {
      try {
        if (name === "sales") { closeSettings(); openSales(); }
        else if (name === "settings") { openSettings(); }
        else {
          closeSettings(); closeSales();
          goToPage({ waiting: 0, active: 1, map: 2, completed: 3 }[name] || 0, false);
        }
      } catch (e) {}
    },
    sampleCard: function (kind) {
      var o = {
        id: "kv-sample", name: "Örnek Müşteri", orderNo: "1234", address: "Örnek Mah. Örnek Sok. No:1 Daire:2",
        phone: "0555 000 00 00", amount: "250,00", payment: "Kapıda Kredi Kartı", customerNote: "Zili çalmayın, kapıya bırakın.",
        distance: "1.2 km", confirmation: "4821", coordinate: "", externalAppId: "", canDeliver: true
      };
      try {
        var html = kind === "active" ? cardHtmlSurecte(o) : kind === "completed" ? cardHtmlTamamlanan(o, "Kurye") : cardHtmlBekleyen(o);
        return html.replace("<article", '<article data-kv-sample="1"');
      } catch (e) { return ""; }
    }
  };

  // =====================================================
  // KURYELER (Adisyo cevaplarından öğrenilir, Firebase'de tutulur)
  // =====================================================
  var couriers = [], courierPreview = 0, courierTableAllowed = true;

  function courierNameById(id) {
    for (var i = 0; i < couriers.length; i++) if (couriers[i].id === Number(id)) return couriers[i].name;
    return "";
  }

  // Java / pwa-bridge çağırır: liste her değiştiğinde
  window.onCourierList = function (json, preview, allowed) {
    try { couriers = JSON.parse(json) || []; } catch (e) { return; }
    courierPreview = Number(preview) || 0;
    courierTableAllowed = allowed !== false;
    var trigger = byId("pwaCourierTrigger");
    if (trigger) trigger.classList.toggle("is-disabled", !courierTableAllowed);
    var open = byId("courierSheet");
    if (open && !courierTableAllowed && open.getAttribute("data-kind") === "table") closeCourierSheet();
    renderAdminCouriers();
  };

  function closeCourierSheet() {
    var el = byId("courierSheet");
    if (el) el.remove();
  }

  function initials(name) {
    return String(name).trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join("").toLocaleUpperCase("tr-TR");
  }

  function courierRow(c, selected) {
    return '<button type="button" class="courier-row' + (selected ? " is-selected" : "") + '" data-courier="' + c.id + '">' +
      '<span class="courier-avatar">' + safe(initials(c.name)) + '</span>' +
      '<span class="courier-copy"><b>' + safe(c.name) + '</b><small>#' + c.id + '</small></span>' +
      (selected ? '<span class="courier-check" aria-hidden="true">✓</span>' : "") + '</button>';
  }

  function openCourierSheet(kind, title, note, rows, onPick) {
    closeCourierSheet();
    var el = document.createElement("div");
    el.id = "courierSheet";
    el.className = "courier-backdrop";
    el.setAttribute("data-kind", kind);
    el.innerHTML = '<section class="courier-sheet" role="dialog" aria-modal="true" aria-label="' + safe(title) + '">' +
      '<div class="courier-head"><div><h2>' + safe(title) + '</h2><p>' + safe(note) + '</p></div>' +
      '<button type="button" class="courier-close" aria-label="Kapat">✕</button></div>' +
      '<div class="courier-list">' + (rows || '<p class="courier-empty">Kurye listesi yükleniyor. Adisyo\'dan ilk siparişler gelince dolar.</p>') + '</div></section>';
    el.addEventListener("click", function (e) {
      var row = e.target.closest("[data-courier]");
      if (!row && e.target !== el && !e.target.closest(".courier-close")) return;
      closeCourierSheet();
      if (row) onPick(row.getAttribute("data-courier"));
    });
    document.body.appendChild(el);
  }

  function visibleCouriers() { return couriers.filter(function (c) { return !c.hidden; }); }

  // Kurye tablosu: APK'da ses açma tuşuna çift basış, webde üst bardaki düğme
  window.kvCourierTable = function () {
    if (!isLoggedIn) return;
    if (byId("courierSheet")) { closeCourierSheet(); return; }
    if (!courierTableAllowed) {
      if (window.Android && Android.showMessage) Android.showMessage("Kurye tablosu bu hesap için kapalı.");
      return;
    }
    openCourierSheet("table", "Kurye tablosu", "Kimin siparişlerini görmek istiyorsun?",
      visibleCouriers().map(function (c) { return courierRow(c, c.id === courierPreview); }).join(""),
      function (id) { Android.selectCourier(id); });
  };

  function openAssignSheet(orderId) {
    var order = surecteOrders.filter(function (o) { return String(o.id) === orderId; })[0];
    openCourierSheet("assign", "Kurye ata", "Sipariş #" + (order && order.orderNo || orderId),
      '<button type="button" class="courier-row courier-release" data-courier="0"><span class="courier-avatar">↺</span>' +
      '<span class="courier-copy"><b>Kuryeden al</b><small>Sipariş bekleyenlere döner</small></span></button>' +
      visibleCouriers().map(function (c) { return courierRow(c, false); }).join(""),
      function (id) { Android.assignCourier(orderId, id); });
  }

  // Ayarlar > yönetici: ayrılan kuryeyi listelerden gizleme
  function renderAdminCouriers() {
    var box = byId("adminCouriers");
    if (!box) return;
    box.innerHTML = couriers.map(function (c) {
      return '<div class="courier-admin' + (c.hidden ? " is-hidden" : "") + '"><span class="courier-copy"><b>' + safe(c.name) + '</b><small>#' + c.id +
        (c.hidden ? " · gizli" : "") + '</small></span><button type="button" data-hide-courier="' + c.id + '" data-value="' + (c.hidden ? 0 : 1) + '">' +
        (c.hidden ? "Göster" : "Gizle") + '</button></div>';
    }).join("");
  }
  document.addEventListener("click", function (e) {
    var hide = e.target.closest && e.target.closest("[data-hide-courier]");
    if (hide && window.Android && Android.setCourierHidden) {
      Android.setCourierHidden(hide.getAttribute("data-hide-courier"), hide.getAttribute("data-value"));
    }
  });

  // Geri tuşu: açık olan en üstteki şeyi kapatır. Kapatacak bir şey yoksa false döner.
  window.kvHandleBack = function () {
    function shown(id) { var el = byId(id); return el && !el.hidden ? el : null; }
    var modal = shown("appModal"), cancel;
    if (modal) {
      cancel = modal.classList.contains("single-action") ? byId("appModalConfirm") : byId("appModalCancel");
      if (cancel) cancel.click();
      return true;
    }
    modal = shown("logoutConfirmModal");
    if (modal) {
      cancel = modal.querySelector("[data-logout-cancel]");
      if (cancel) cancel.click();
      return true;
    }
    if (window.KV && KV.Editor && KV.Editor.isOpen && KV.Editor.isOpen()) return KV.Editor.handleBack();
    var themes = document.querySelector(".kv-th-ov");
    if (themes && !themes.hidden && getComputedStyle(themes).display !== "none") { themes.hidden = true; return true; }
    if (window.KVDiag && KVDiag.close()) return true;
    if (window.KVAddress && KVAddress.close()) return true;
    if (window.KVMap && KVMap.cancelPick && KVMap.cancelPick()) return true;
    if (byId("courierSheet")) { closeCourierSheet(); return true; }
    if (shown("salesSheet")) { closeSalesPaymentsSheet(); return true; }
    if (document.body.classList.contains("settings-open") || document.body.classList.contains("sales-open")) {
      var home = document.querySelector('[data-bottom="orders"]');
      if (home) home.click();
      return true;
    }
    if (isLoggedIn && currentPage > 0) { goToPage(0); return true; }
    return false;
  };

  // ---- Ayarlar: Boyut ve Okunabilirlik (kaydet butonlu) ----
  function initUiPrefs() {
    var card = byId("uiPrefsCard");
    if (!card || !window.KV || !KV.UiPrefs) return;
    var scaleEl = byId("uiScale"), valEl = byId("uiScaleVal"), sample = byId("uiSample");
    var titleEl = byId("uiSampleTitle"), descEl = byId("uiSampleDesc");
    var saveBtn = byId("uiSave"), resetBtn = byId("uiReset");
    var segs = card.querySelectorAll("[data-read]");
    var saved = KV.UiPrefs.get();
    var draft = { scale: saved.scale, read: saved.read };

    function render() {
      valEl.textContent = draft.scale + "%";
      scaleEl.value = String(draft.scale);
      Array.prototype.forEach.call(segs, function (b) {
        b.classList.toggle("on", Number(b.getAttribute("data-read")) === draft.read);
      });
      // Örnek kutu: kayıtlı ölçeğe göre göreli büyür/küçülür, renk seviyesi anında görünür
      sample.style.zoom = String(draft.scale / saved.scale);
      var pal = KV.UiPrefs.palette(draft.read);
      titleEl.style.color = pal ? pal.I : "";
      descEl.style.color = pal ? pal.M : "";
      descEl.style.opacity = pal ? "1" : "";
      saveBtn.disabled = draft.scale === saved.scale && draft.read === saved.read;
    }

    scaleEl.addEventListener("input", function () { draft.scale = Number(scaleEl.value) || 100; render(); });
    Array.prototype.forEach.call(segs, function (b) {
      b.addEventListener("click", function () { draft.read = Number(b.getAttribute("data-read")) || 0; render(); });
    });
    resetBtn.addEventListener("click", function () {
      var d = KV.UiPrefs.defaults();
      draft.scale = d.scale; draft.read = d.read; render();
    });
    saveBtn.addEventListener("click", function () {
      KV.UiPrefs.save(draft);
      saved = KV.UiPrefs.get();
      draft = { scale: saved.scale, read: saved.read };
      render();
      if (window.Android && typeof Android.showMessage === "function") Android.showMessage("Görünüm ayarları kaydedildi");
    });
    document.addEventListener("kv-theme-change", function () { render(); });
    render();
  }

  // =====================================================
  // BAŞLAT
  // =====================================================

  document.addEventListener("DOMContentLoaded", function () {
    updateVersionLabel();
    initLogin();
    initSales();
    initPager();
    renderBekleyen();
    renderSurecte();
    renderTamamlanan();
    initSettingsPanel();
    initUiPrefs();
    refreshIcons();

    // Veri hiç gelmezse (tarayıcı testi / bağlantı sorunu) iskelet sonsuza dek kalmasın
    setTimeout(function () {
      if (kvLoaded.bekleyen && kvLoaded.surecte && kvLoaded.tamamlanan) return;
      kvLoaded.bekleyen = kvLoaded.surecte = kvLoaded.tamamlanan = true;
      renderBekleyen(); renderSurecte(); renderTamamlanan();
    }, 10000);

    // Lucide async yüklenir: ağdan sonra inerse ikonları o an çiz
    if (!window.lucide) {
      var lucideTag = document.querySelector('script[src*="lucide"]');
      if (lucideTag) lucideTag.addEventListener("load", function () { refreshIcons(); });
    }
  });

})();
