/* CENTRIC — Lokaler Consent-Banner, Basic Consent Mode V2 & Conversion-Engine.
   Laeuft rein lokal ohne Abhaengigkeiten. Bei enabled !== true: kein Banner,
   keine Google-Anfragen, keine Cookies, kein dataLayer. Vor Zustimmung wird
   googletagmanager.com/gtag/js unter keinen Umstaenden geladen. */
(function () {
  "use strict";

  var CONSENT_KEY = "centric_consent_v1";
  var CONSENT_VERSION = 1;
  var INFO_VERSION = "2026-12-24";
  var CONSENT_TTL_MS = 180 * 24 * 60 * 60 * 1000;
  var RECEIPT_KEY = "centric_anfrage_quittung";
  var RECEIPT_TTL_MS = 5 * 60 * 1000;
  var FIRED_KEY = "centric_ads_fired";
  var FIRED_MAX = 50;
  var GTAG_SCRIPT_ID = "centric-gtag-js";

  var ID_RE = /^AW-\d{6,14}$/;
  var LABEL_RE = /^[A-Za-z0-9_-]{8,40}$/;
  var QUITTUNG_RE = /^[A-Za-z0-9._-]{16,128}$/;
  var CONVERSION_ANLIEGEN = ["vorfuehrung", "testzugang", "angebot", "kontakt", "av"];
  var ALL_ANLIEGEN = ["vorfuehrung", "testzugang", "angebot", "kontakt", "av", "support"];

  function readConfig() {
    var raw = window.CENTRIC_ADS_CONFIG;
    if (!raw || raw.enabled !== true || typeof raw.id !== "string" || !ID_RE.test(raw.id)) {
      return { enabled: false, id: "", labels: {} };
    }
    var labels = raw.labels && typeof raw.labels === "object" ? raw.labels : {};
    var clean = {};
    for (var i = 0; i < CONVERSION_ANLIEGEN.length; i++) {
      var k = CONVERSION_ANLIEGEN[i];
      if (typeof labels[k] !== "string" || !LABEL_RE.test(labels[k])) {
        return { enabled: false, id: "", labels: {} };
      }
      clean[k] = labels[k];
    }
    return { enabled: true, id: raw.id, labels: clean };
  }

  var CFG = readConfig();
  var defaultsInitialized = false;
  var gtagLoaded = false;
  var scriptInjected = false;
  var dialogBackdrop = null;
  var dialogEl = null;
  var bannerEl = null;
  var lastFocus = null;

  function storageGet(kind, key) {
    try {
      var s = window[kind];
      return s ? s.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function storageSet(kind, key, val) {
    try {
      var s = window[kind];
      if (!s) return false;
      s.setItem(key, val);
      return true;
    } catch (e) {
      return false;
    }
  }

  function storageRemove(kind, key) {
    try {
      var s = window[kind];
      if (!s || typeof s.removeItem !== "function") return;
      s.removeItem(key);
    } catch (e) {
      /* Storage gesperrt */
    }
  }

  function parseJson(raw) {
    if (typeof raw !== "string" || !raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function readConsent() {
    var rec = parseJson(storageGet("localStorage", CONSENT_KEY));
    if (!rec || typeof rec !== "object") return null;
    if (rec.version !== CONSENT_VERSION || rec.infoVersion !== INFO_VERSION) return null;
    if (typeof rec.ts !== "number" || !isFinite(rec.ts)) return null;
    if (typeof rec.expiresAt !== "number" || !isFinite(rec.expiresAt)) return null;
    var now = Date.now();
    if (now < rec.ts || now >= rec.expiresAt) return null;
    if (!rec.categories || typeof rec.categories !== "object") return null;
    if (typeof rec.categories.ads !== "boolean") return null;
    return rec;
  }

  function saveConsent(adsGranted) {
    var now = Date.now();
    var rec = {
      version: CONSENT_VERSION,
      infoVersion: INFO_VERSION,
      ts: now,
      expiresAt: now + CONSENT_TTL_MS,
      categories: { ads: !!adsGranted }
    };
    storageSet("localStorage", CONSENT_KEY, JSON.stringify(rec));
    return rec;
  }

  function hasAdsConsent() {
    if (!CFG.enabled) return false;
    var c = readConsent();
    return !!(c && c.categories.ads === true);
  }

  function readReceipt() {
    var rec = parseJson(storageGet("sessionStorage", RECEIPT_KEY));
    if (!rec || typeof rec !== "object") return null;
    if (typeof rec.q !== "string" || !QUITTUNG_RE.test(rec.q)) return null;
    if (typeof rec.a !== "string" || ALL_ANLIEGEN.indexOf(rec.a) < 0) return null;
    if (typeof rec.ts !== "number" || !isFinite(rec.ts)) return null;
    var age = Date.now() - rec.ts;
    if (age < 0 || age >= RECEIPT_TTL_MS) return null;
    var z = typeof rec.z === "string" ? rec.z : "";
    return {
      q: rec.q,
      a: rec.a,
      z: z,
      ts: rec.ts,
      c: rec.c === true,
      consentAtSubmit: rec.consentAtSubmit === true
    };
  }

  function readFiredList() {
    var arr = parseJson(storageGet("sessionStorage", FIRED_KEY));
    if (!Array.isArray(arr)) return [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (typeof arr[i] === "string" && QUITTUNG_RE.test(arr[i]) && out.indexOf(arr[i]) < 0) {
        out.push(arr[i]);
      }
    }
    return out;
  }

  function writeFiredList(list) {
    var trimmed = list.length > FIRED_MAX ? list.slice(list.length - FIRED_MAX) : list;
    storageSet("sessionStorage", FIRED_KEY, JSON.stringify(trimmed));
  }

  function ensureGtagQueue() {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== "function") {
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
    }
  }

  function initDefaultConsentMode() {
    if (!CFG.enabled || defaultsInitialized) return;
    ensureGtagQueue();
    window.gtag("consent", "default", {
      ad_storage: "denied",
      analytics_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    window.gtag("set", "allow_google_signals", false);
    window.gtag("set", "allow_ad_personalization_signals", false);
    window.gtag("set", "allow_enhanced_conversions", false);
    defaultsInitialized = true;
  }

  function loadGoogleAds() {
    if (!CFG.enabled || !hasAdsConsent()) return false;
    initDefaultConsentMode();
    window["ga-disable-" + CFG.id] = false;
    if (!gtagLoaded) {
      window.gtag("consent", "update", {
        ad_storage: "granted",
        ad_user_data: "granted",
        analytics_storage: "denied",
        ad_personalization: "denied"
      });
      window.gtag("js", new Date());
      window.gtag("config", CFG.id, {
        cookie_domain: window.location.hostname,
        cookie_flags: "SameSite=Lax;Secure",
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        allow_enhanced_conversions: false
      });
      gtagLoaded = true;
    }
    if (!document.getElementById(GTAG_SCRIPT_ID)) {
      var s = document.createElement("script");
      s.id = GTAG_SCRIPT_ID;
      s.async = true;
      s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(CFG.id);
      var target = document.head || document.documentElement;
      if (target) {
        target.appendChild(s);
        scriptInjected = true;
      }
    }
    return true;
  }

  function deleteGclCookies() {
    var raw = "";
    try {
      raw = document.cookie || "";
    } catch (e) {
      return;
    }
    if (!raw) return;
    var host = window.location && window.location.hostname ? window.location.hostname : "";
    var parts = raw.split(";");
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf("=");
      var name = (eq >= 0 ? parts[i].slice(0, eq) : parts[i]).trim();
      if (name.indexOf("_gcl_") !== 0) continue;
      var tail = "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;Max-Age=0;path=/";
      try {
        document.cookie = name + tail;
        if (host) {
          document.cookie = name + tail + ";domain=" + host;
          document.cookie = name + tail + ";domain=." + host;
        }
      } catch (e) {
        /* Cookie-Zugriff blockiert */
      }
    }
  }

  function removeGtagScripts() {
    var byId = document.getElementById(GTAG_SCRIPT_ID);
    if (byId && byId.parentNode) byId.parentNode.removeChild(byId);
    var scripts = document.querySelectorAll('script[src*="googletagmanager.com/gtag/js"]');
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].parentNode) scripts[i].parentNode.removeChild(scripts[i]);
    }
  }

  function revokeGoogleAds(reloadIfLoaded) {
    if (!CFG.enabled) return;
    window["ga-disable-" + CFG.id] = true;
    var hadScript = scriptInjected || !!document.getElementById(GTAG_SCRIPT_ID);
    if (Array.isArray(window.dataLayer)) {
      window.dataLayer.length = 0;
    }
    ensureGtagQueue();
    window.gtag("consent", "update", {
      ad_storage: "denied",
      analytics_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    deleteGclCookies();
    removeGtagScripts();
    gtagLoaded = false;
    if (reloadIfLoaded && hadScript) {
      scriptInjected = false;
      if (window.location && typeof window.location.reload === "function") {
        window.location.reload();
      }
    }
  }

  var SERVER_ZUSTELLUNGEN = ["zugestellt", "gespeichert"];

  function clearDankeFallbackHinweis() {
    var alt = document.getElementById("danke-quittung-hinweis");
    if (alt && alt.parentNode) alt.parentNode.removeChild(alt);
  }

  function setDankeLeer(titel, leer, ok) {
    clearDankeFallbackHinweis();
    if (titel) titel.textContent = "Keine aktuelle Anfrage übermittelt.";
    if (leer) leer.hidden = false;
    if (ok) ok.hidden = true;
  }

  function setDankeChecking(titel, leer, ok) {
    clearDankeFallbackHinweis();
    if (titel) titel.textContent = "Bestätigung wird geprüft …";
    if (leer) leer.hidden = true;
    if (ok) ok.hidden = true;
  }

  function setDankeTransient(titel, leer, ok) {
    clearDankeFallbackHinweis();
    if (titel) {
      titel.textContent = "Ihre Anfrage wurde bereits übermittelt; der Bestätigungsstatus konnte gerade nicht geladen werden. "
        + "Bitte senden Sie das Formular nicht erneut ab — laden Sie diese Seite innerhalb von 5 Minuten erneut.";
    }
    if (leer) leer.hidden = true;
    if (ok) ok.hidden = true;
  }

  function applyDankeReceiptBody(container, titel, leer, ok, receipt, clientFallback) {
    if (titel) titel.textContent = "Vielen Dank für Ihre Anfrage.";
    if (leer) leer.hidden = true;
    if (ok) ok.hidden = false;
    var arten = container.querySelectorAll("[data-danke-art]");
    for (var i = 0; i < arten.length; i++) {
      arten[i].hidden = arten[i].getAttribute("data-danke-art") !== receipt.a;
    }
    var zWeiter = document.getElementById("danke-zustellung-weitergeleitet");
    var zZwischen = document.getElementById("danke-zustellung-zwischengespeichert");
    if (clientFallback) {
      if (zWeiter) zWeiter.hidden = true;
      if (zZwischen) zZwischen.hidden = true;
    } else {
      var gespeichert = receipt.z === "gespeichert";
      if (zWeiter) zWeiter.hidden = gespeichert;
      if (zZwischen) zZwischen.hidden = !gespeichert;
    }
  }

  function applyDankeVerified(container, titel, leer, ok, receipt) {
    clearDankeFallbackHinweis();
    applyDankeReceiptBody(container, titel, leer, ok, receipt, false);
  }

  function applyDankeUnverified(container, titel, leer, ok, receipt) {
    applyDankeReceiptBody(container, titel, leer, ok, receipt, true);
    clearDankeFallbackHinweis();
    if (ok) {
      ok.appendChild(el("p", {
        id: "danke-quittung-hinweis",
        "class": "danke-zustellung",
        role: "status"
      }, "Hinweis: Die serverseitige Einmal-Bestätigung konnte derzeit nicht abgerufen werden (Status 404). Ihre Bestätigung wird daher auf Grundlage dieser Browser-Sitzung angezeigt."));
    }
  }

  /* Serverseitige Einmal-Entwertung (M02). Hinweis: Offene 5-Min.-Quittungen liegen nur im Arbeitsspeicher;
     ein Server-Neustart verwirft sie fail-closed (keine Doppel-Conversion, keine unbestätigte Anzeige). */
  function consumeServerReceipt(container, receipt, onDone) {
    var fetchFn = typeof fetch === "function" ? fetch : (window && typeof window.fetch === "function" ? window.fetch : null);
    if (!receipt || !fetchFn) {
      onDone({ status: "transient", receipt: null });
      return;
    }
    var ziel = container.getAttribute("data-quittung-ziel") || "/api/kontakt/quittung";
    var resStatus = 0;
    try {
      Promise.resolve(fetchFn(ziel, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quittung: receipt.q }),
        credentials: "same-origin",
        keepalive: true
      })).then(function (res) {
        resStatus = res ? res.status : 0;
        if (!res || !res.ok) {
          if (resStatus === 400) {
            storageRemove("sessionStorage", RECEIPT_KEY);
            onDone({ status: "rejected", receipt: null });
          } else if (resStatus === 404) {
            /* Nur explizite M02-Ablehnung des Backends ({ ok: false, consumed: false }) verwirft die Quittung fail-closed.
               Fehlt die Route (z. B. HTML-/Leer-404 vor Proxy-Freischaltung), bleibt die lokale Bestätigung erhalten
               (ohne Conversion-Feuerung). */
            if (typeof res.json !== "function") {
              onDone({ status: "unavailable", receipt: receipt });
              return null;
            }
            var jsonPromise;
            try {
              jsonPromise = Promise.resolve(res.json());
            } catch (e) {
              onDone({ status: "unavailable", receipt: receipt });
              return null;
            }
            return jsonPromise.then(function (data) {
              if (data && typeof data === "object" && data.ok === false && data.consumed === false) {
                storageRemove("sessionStorage", RECEIPT_KEY);
                onDone({ status: "rejected", receipt: null });
              } else {
                onDone({ status: "unavailable", receipt: receipt });
              }
            }, function () {
              onDone({ status: "unavailable", receipt: receipt });
            });
          } else {
            onDone({ status: "transient", receipt: null });
          }
          return null;
        }
        if (typeof res.json !== "function") {
          onDone({ status: "transient", receipt: null });
          return null;
        }
        return Promise.resolve(res.json()).then(function (data) {
          if (!data || data.ok !== true || data.consumed !== true ||
              typeof data.anliegen !== "string" || ALL_ANLIEGEN.indexOf(data.anliegen) < 0 ||
              typeof data.zustellung !== "string" || SERVER_ZUSTELLUNGEN.indexOf(data.zustellung) < 0) {
            storageRemove("sessionStorage", RECEIPT_KEY);
            onDone({ status: "rejected", receipt: null });
            return;
          }
          storageRemove("sessionStorage", RECEIPT_KEY);
          onDone({
            status: "ok",
            receipt: {
              q: receipt.q,
              a: data.anliegen,
              z: data.zustellung,
              ts: receipt.ts,
              c: receipt.c,
              consentAtSubmit: receipt.consentAtSubmit
            }
          });
        }, function () {
          onDone({ status: "transient", receipt: null });
        });
      }).catch(function () {
        onDone({ status: "transient", receipt: null });
      });
    } catch (e) {
      onDone({ status: "transient", receipt: null });
    }
  }

  function verifyAndRenderDanke(onVerified) {
    var container = document.querySelector("[data-danke-seite]");
    if (!container) return;
    var titel = document.getElementById("danke-titel");
    var leer = document.getElementById("danke-leer");
    var ok = document.getElementById("danke-ok");
    var receipt = readReceipt();
    if (!receipt) {
      setDankeLeer(titel, leer, ok);
      return;
    }
    /* Während der laufenden Prüfung neutralen Wartezustand zeigen (kein Flackern von „Keine aktuelle Anfrage“). */
    setDankeChecking(titel, leer, ok);
    consumeServerReceipt(container, receipt, function (result) {
      if (!result || result.status !== "ok" || !result.receipt) {
        if (result && result.status === "transient") setDankeTransient(titel, leer, ok);
        else if (result && result.status === "unavailable" && result.receipt) applyDankeUnverified(container, titel, leer, ok, result.receipt);
        else setDankeLeer(titel, leer, ok);
        return;
      }
      applyDankeVerified(container, titel, leer, ok, result.receipt);
      if (typeof onVerified === "function") onVerified(result.receipt);
    });
  }

  function maybeFireConversion(receipt) {
    if (!CFG.enabled || !hasAdsConsent() || !receipt) return false;
    if (receipt.consentAtSubmit !== true || receipt.c === true) return false;
    if (receipt.a === "support") return false;
    var label = CFG.labels[receipt.a];
    if (typeof label !== "string" || !LABEL_RE.test(label)) return false;
    var fired = readFiredList();
    if (fired.indexOf(receipt.q) >= 0) return false;
    if (!loadGoogleAds()) return false;

    receipt.c = true;
    fired.push(receipt.q);
    writeFiredList(fired);
    window.gtag("event", "conversion", {
      send_to: CFG.id + "/" + label,
      transaction_id: receipt.q
    });
    return true;
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== null && attrs[k] !== undefined) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function removeBanner() {
    if (bannerEl && bannerEl.parentNode) {
      bannerEl.parentNode.removeChild(bannerEl);
    }
    bannerEl = null;
  }

  function applyChoice(adsGranted) {
    var prev = readConsent();
    var wasGranted = !!(prev && prev.categories.ads === true);
    saveConsent(adsGranted);
    removeBanner();
    closeDialog(false);
    if (adsGranted) {
      loadGoogleAds();
    } else {
      revokeGoogleAds(wasGranted || scriptInjected);
    }
  }

  function showBanner() {
    if (!CFG.enabled || bannerEl || readConsent() !== null) return;
    var aside = el("aside", {
      id: "consent-banner",
      "class": "consent-banner",
      role: "region",
      "aria-label": "Datenschutzeinstellungen"
    });
    var inner = el("div", { "class": "consent-banner-in" });
    var copy = el("div", { "class": "consent-text" });
    copy.appendChild(el("p", { "class": "consent-titel" }, "Datenschutzeinstellungen"));
    var desc = el("p", null, "Diese Marketingwebsite nutzt technisch erforderliche Funktionen. Optional möchten wir mit Google Ads messen, ob Anfragen über Anzeigen das Kontaktformular abschließen (Basic Consent Mode V2: Vor Ihrer Einwilligung werden keine Anfragen an Google gesendet und keine Werbe-Cookies gesetzt). Die Anwendung CENTRIC bleibt vollständig trackingfrei. ");
    var links = el("span", { "class": "consent-links" });
    links.appendChild(el("a", { href: "datenschutz.html" }, "Datenschutz"));
    links.appendChild(document.createTextNode(" · "));
    links.appendChild(el("a", { href: "impressum.html" }, "Impressum"));
    desc.appendChild(links);
    copy.appendChild(desc);

    var actions = el("div", { "class": "consent-actions" });
    var bAccept = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "accept" }, "Alle akzeptieren");
    var bReject = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "reject" }, "Alle ablehnen");
    var bSettings = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "settings" }, "Einstellungen");
    bAccept.addEventListener("click", function () { applyChoice(true); });
    bReject.addEventListener("click", function () { applyChoice(false); });
    bSettings.addEventListener("click", function () { openSettings(bSettings); });
    actions.appendChild(bAccept);
    actions.appendChild(bReject);
    actions.appendChild(bSettings);

    inner.appendChild(copy);
    inner.appendChild(actions);
    aside.appendChild(inner);
    if (document.body) {
      document.body.appendChild(aside);
      bannerEl = aside;
    }
  }

  function focusableIn(root) {
    var nodes = root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      if (!nodes[i].hidden && nodes[i].offsetParent !== null) out.push(nodes[i]);
    }
    return out;
  }

  function onDialogKeydown(ev) {
    if (!dialogBackdrop || !dialogEl) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeDialog(true);
      return;
    }
    if (ev.key === "Tab") {
      var list = focusableIn(dialogEl);
      if (!list.length) {
        ev.preventDefault();
        dialogEl.focus();
        return;
      }
      var first = list[0];
      var last = list[list.length - 1];
      var active = document.activeElement;
      if (ev.shiftKey && (active === first || !dialogEl.contains(active))) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && active === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  }

  function closeDialog(restoreFocus) {
    document.removeEventListener("keydown", onDialogKeydown);
    if (dialogBackdrop && dialogBackdrop.parentNode) {
      dialogBackdrop.parentNode.removeChild(dialogBackdrop);
    }
    dialogBackdrop = null;
    dialogEl = null;
    if (restoreFocus && lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
    }
    lastFocus = null;
  }

  function buildDialog() {
    var backdrop = el("div", { id: "consent-backdrop", "class": "consent-backdrop" });
    var dialog = el("div", {
      id: "consent-dialog",
      "class": "consent-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "consent-dlg-titel",
      tabindex: "-1"
    });
    var head = el("div", { "class": "consent-dlg-kopf" });
    head.appendChild(el("h2", { id: "consent-dlg-titel" }, "Datenschutzeinstellungen"));
    dialog.appendChild(head);

    if (!CFG.enabled) {
      dialog.appendChild(el("p", null, "Auf dieser Website ist aktuell kein optionales Tracking und kein Werbe-Cookie aktiv. Es werden keine Daten an Werbedienste wie Google Ads übertragen."));
      dialog.appendChild(el("p", { "class": "klein" }, "Ausschließlich technisch erforderliche Funktionen sowie — nur bei ausdrücklicher Wahl im Darstellungsschalter — Ihre Hell-/Dunkel-Einstellung („centric.thema“) und eine kurzzeitige, personenfreie Formular-Quittung („centric_anfrage_quittung“, 5 Minuten im Sitzungsspeicher) werden lokal im Browser genutzt. Die Anwendung CENTRIC (app.centric-dienstplanung.de) bleibt vollständig trackingfrei."));
      var pLink = el("p", { "class": "klein" });
      pLink.appendChild(el("a", { href: "datenschutz.html" }, "Zur Datenschutzerklärung"));
      dialog.appendChild(pLink);
      var closeRow = el("div", { "class": "consent-actions" });
      var bClose = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "close" }, "Schließen");
      bClose.addEventListener("click", function () { closeDialog(true); });
      closeRow.appendChild(bClose);
      dialog.appendChild(closeRow);
    } else {
      var saved = readConsent();
      var adsChecked = !!(saved && saved.categories.ads === true);

      dialog.appendChild(el("p", { "class": "klein" }, "Verwalten Sie Ihre Einwilligung für diese Marketingwebsite (centric-dienstplanung.de). Die Anwendung CENTRIC (app.centric-dienstplanung.de) bleibt vollständig trackingfrei. Ihre Entscheidung wird datensparsam lokal für 180 Tage gespeichert."));

      var catReq = el("section", { "class": "consent-kat", "aria-labelledby": "consent-kat-req" });
      var labelReq = el("label", { "class": "consent-check" });
      var cbReq = el("input", { type: "checkbox", checked: "checked", disabled: "disabled" });
      labelReq.appendChild(cbReq);
      labelReq.appendChild(el("span", { id: "consent-kat-req" }, "Technisch erforderlich (immer aktiv)"));
      catReq.appendChild(labelReq);
      catReq.appendChild(el("p", { "class": "klein" }, "Notwendig für Darstellungsschalter („centric.thema“), Einwilligungsstatus („centric_consent_v1“) und kurzzeitige Formular-Quittung („centric_anfrage_quittung“, 5 Minuten, ohne personenbezogene Daten). Keine Werbe-Cookies."));
      dialog.appendChild(catReq);

      var catAds = el("section", { "class": "consent-kat", "aria-labelledby": "consent-kat-ads" });
      var labelAds = el("label", { "class": "consent-check" });
      var cbAds = el("input", { type: "checkbox", id: "consent-ads-toggle" });
      cbAds.checked = adsChecked;
      labelAds.appendChild(cbAds);
      labelAds.appendChild(el("span", { id: "consent-kat-ads" }, "Google Ads – Erfolgsmessung"));
      catAds.appendChild(labelAds);

      var info = el("dl", { "class": "consent-info klein" });
      var rows = [
        ["Verantwortlicher", "Rinat Schmidt, Berliner Straße 49, 64839 Münster, Deutschland."],
        ["Zweck", "Messung, ob eine über eine Google-Ads-Anzeige ausgelöste Anfrage das Kontaktformular erfolgreich abschließt (keine Support-Anfragen, keine Nutzerprofile)."],
        ["Anbieter / Empfänger", "Google Ireland Limited (Gordon House, Barrow Street, Dublin 4, Irland) sowie ggf. Google LLC (USA)."],
        ["Daten", "Anonyme Quittungskennung (transaction_id), Anfrageart ohne Support, ggf. Werbe-Klick-Parameter (_gcl_aw) und technische Verbindungsdaten. Keine Namen, E-Mail-Adressen oder Nachrichteninhalte."],
        ["Speicherdauer", "Einwilligung lokal 180 Tage; Google-Ads-Cookie (nur auf diesem Host) in der Regel bis zu 90 Tage."],
        ["Drittland", "Eine Übermittlung in die USA (Google LLC) ist möglich (EU-US Data Privacy Framework / Standardvertragsklauseln)."],
        ["Freiwilligkeit & Widerruf", "Die Einwilligung ist freiwillig (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG); das Formular funktioniert vollständig ohne Zustimmung. Widerruf jederzeit über „Datenschutzeinstellungen“ im Footer mit Wirkung für die Zukunft."]
      ];
      for (var i = 0; i < rows.length; i++) {
        info.appendChild(el("dt", null, rows[i][0]));
        info.appendChild(el("dd", null, rows[i][1]));
      }
      catAds.appendChild(info);
      var pDs = el("p", { "class": "klein" });
      pDs.appendChild(el("a", { href: "datenschutz.html#cookies" }, "Zur Datenschutzerklärung"));
      catAds.appendChild(pDs);
      dialog.appendChild(catAds);

      var actions = el("div", { "class": "consent-actions" });
      var bReject = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "reject" }, "Alle ablehnen");
      var bSave = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "save" }, "Auswahl speichern");
      var bAccept = el("button", { type: "button", "class": "consent-btn", "data-consent-action": "accept" }, "Alle akzeptieren");
      bReject.addEventListener("click", function () { applyChoice(false); });
      bSave.addEventListener("click", function () { applyChoice(!!cbAds.checked); });
      bAccept.addEventListener("click", function () { applyChoice(true); });
      actions.appendChild(bReject);
      actions.appendChild(bSave);
      actions.appendChild(bAccept);
      dialog.appendChild(actions);
    }

    backdrop.appendChild(dialog);
    backdrop.addEventListener("click", function (ev) {
      if (ev.target === backdrop) closeDialog(true);
    });
    return { backdrop: backdrop, dialog: dialog };
  }

  function openSettings(trigger) {
    if (dialogBackdrop) return;
    lastFocus = trigger || document.activeElement;
    var built = buildDialog();
    dialogBackdrop = built.backdrop;
    dialogEl = built.dialog;
    if (document.body) {
      document.body.appendChild(dialogBackdrop);
    }
    document.addEventListener("keydown", onDialogKeydown);
    var focusList = focusableIn(dialogEl);
    if (focusList.length) focusList[0].focus();
    else dialogEl.focus();
  }

  function bindTriggers() {
    document.addEventListener("click", function (ev) {
      var target = ev.target;
      if (!target || !target.closest) return;
      var opener = target.closest("[data-consent-open]");
      if (!opener) return;
      ev.preventDefault();
      openSettings(opener);
    });
  }

  function init() {
    bindTriggers();
    if (CFG.enabled) {
      initDefaultConsentMode();
      var saved = readConsent();
      if (saved && saved.categories.ads === true) {
        loadGoogleAds();
      } else if (saved === null) {
        showBanner();
      }
    }
    verifyAndRenderDanke(function (verified) {
      if (CFG.enabled && hasAdsConsent()) {
        maybeFireConversion(verified);
      }
    });
  }

  window.CENTRIC_CONSENT = Object.freeze({
    hasAdsConsent: hasAdsConsent,
    isAdsEnabled: function () { return CFG.enabled; },
    openSettings: function () { openSettings(document.activeElement); }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
