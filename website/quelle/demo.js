  /* ── Kalender-Sprunglogik (reine Helfer, ohne DOM/Abhängigkeiten) ──
     Hält das Ausgangsdatum als stabiles ankerDatum fest, sodass +10 Jahre und -10 Jahre
     (sowie Legacy-Werte 3650/-3650) kalenderbasiert exakt zur Ausgangswoche zurückführen
     und Schaltjahre wie 29.02.2028 den Anker nicht still verschieben. */
  var demoPlan = (function () {
    var TAG_MS = 86400000;
    var JAHRESWECHSEL = { jahr: 2026, monat: 11, tag: 28 };

    function datumZuMs(d) {
      var t = new Date(0);
      t.setUTCFullYear(d.jahr, d.monat, d.tag);
      t.setUTCHours(0, 0, 0, 0);
      return t.getTime();
    }
    function datumAusMs(ms) {
      var d = new Date(ms);
      return { jahr: d.getUTCFullYear(), monat: d.getUTCMonth(), tag: d.getUTCDate() };
    }
    function montag(ms) {
      return ms - ((new Date(ms).getUTCDay() + 6) % 7) * TAG_MS;
    }
    function kopiereDatum(d) {
      return { jahr: d.jahr, monat: d.monat, tag: d.tag };
    }
    function tageImMonat(jahr, monat) {
      var t = new Date(0);
      t.setUTCFullYear(jahr, monat + 1, 0);
      t.setUTCHours(0, 0, 0, 0);
      return t.getUTCDate();
    }
    function parseIsoDatum(str) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str == null ? "" : str).trim());
      if (!m) return null;
      var jahr = Number(m[1]), monat = Number(m[2]) - 1, tag = Number(m[3]);
      var d = new Date(datumZuMs({ jahr: jahr, monat: monat, tag: tag }));
      if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat || d.getUTCDate() !== tag) return null;
      return { jahr: jahr, monat: monat, tag: tag };
    }
    function verschiebeKalenderJahr(anker, jahre) {
      if (!anker || typeof jahre !== "number" || !isFinite(jahre) || Math.floor(jahre) !== jahre) return null;
      var zielJahr = anker.jahr + jahre;
      if (zielJahr < 1 || zielJahr > 9999) return null;
      return {
        jahr: zielJahr,
        monat: anker.monat,
        tag: Math.min(anker.tag, tageImMonat(zielJahr, anker.monat))
      };
    }
    function berechneStart(ankerDatum, jahrVersatz, tagVersatz) {
      var ziel = verschiebeKalenderJahr(ankerDatum, jahrVersatz);
      if (!ziel) return NaN;
      return montag(datumZuMs(ziel)) + tagVersatz * TAG_MS;
    }
    function erstelleZustand(ankerDatum, jahrVersatz, tagVersatz) {
      var anker = kopiereDatum(ankerDatum || JAHRESWECHSEL);
      var jv = jahrVersatz || 0;
      var tv = tagVersatz || 0;
      return {
        ankerDatum: anker,
        jahrVersatz: jv,
        tagVersatz: tv,
        start: berechneStart(anker, jv, tv)
      };
    }
    function parseSprung(token) {
      var s = String(token == null ? "" : token).trim();
      if (s === "jahreswechsel") return { art: "jahreswechsel" };
      if (s === "heute") return { art: "heute" };
      var mJahr = /^([+-]?\d+)j$/i.exec(s);
      if (mJahr) return { art: "jahr", wert: Number(mJahr[1]) };
      var mWoche = /^([+-]?\d+)w$/i.exec(s);
      if (mWoche) return { art: "tag", wert: Number(mWoche[1]) * 7 };
      if (/^[+-]?\d+$/.test(s)) {
        var n = Number(s);
        if (!isFinite(n)) return null;
        if (n === -3650) return { art: "jahr", wert: -10 };
        if (n === 3650) return { art: "jahr", wert: 10 };
        return { art: "tag", wert: n };
      }
      return null;
    }
    function wendeSprungAn(zustand, token, jetztMs) {
      if (!zustand || !zustand.ankerDatum) return null;
      var aktion = parseSprung(token);
      if (!aktion) return null;
      if (aktion.art === "jahreswechsel") return erstelleZustand(JAHRESWECHSEL, 0, 0);
      if (aktion.art === "heute") {
        var heuteMs = typeof jetztMs === "number" && isFinite(jetztMs) ? jetztMs : Date.now();
        return erstelleZustand(datumAusMs(heuteMs), 0, 0);
      }
      var neu;
      if (aktion.art === "jahr") {
        neu = erstelleZustand(zustand.ankerDatum, zustand.jahrVersatz + aktion.wert, zustand.tagVersatz);
        return isFinite(neu.start) ? neu : null;
      }
      var neuStart = montag(zustand.start + aktion.wert * TAG_MS);
      if (!isFinite(neuStart)) return null;
      var diffTage = Math.round((neuStart - zustand.start) / TAG_MS);
      neu = erstelleZustand(zustand.ankerDatum, zustand.jahrVersatz, zustand.tagVersatz + diffTage);
      return isFinite(neu.start) ? neu : null;
    }
    function wendeWocheAn(zustand, wochen) {
      if (!zustand || !zustand.ankerDatum) return null;
      var s = String(wochen == null ? "" : wochen).trim();
      if (!/^[+-]?\d+$/.test(s)) return null;
      var n = Number(s);
      if (!isFinite(n)) return null;
      var neu = erstelleZustand(zustand.ankerDatum, zustand.jahrVersatz, zustand.tagVersatz + n * 7);
      return isFinite(neu.start) ? neu : null;
    }
    return {
      datumZuMs: datumZuMs,
      datumAusMs: datumAusMs,
      montag: montag,
      tageImMonat: tageImMonat,
      parseIsoDatum: parseIsoDatum,
      verschiebeKalenderJahr: verschiebeKalenderJahr,
      erstelleZustand: erstelleZustand,
      parseSprung: parseSprung,
      wendeSprungAn: wendeSprungAn,
      wendeWocheAn: wendeWocheAn
    };
  })();
  if (typeof globalThis !== "undefined") globalThis.CENTRIC_DEMO_PLAN = demoPlan;
  else if (typeof window !== "undefined") window.CENTRIC_DEMO_PLAN = demoPlan;

  /* ── Wochenplan (Beispieldaten) ──
     Dieselbe Arithmetik wie in der Anwendung: aus Zyklus und Versatz wird jeder Tag gerechnet. Die Woche wechselt nur
     auf Eingabe (Knopf, Tastatur, Berührung); es läuft nichts von selbst. Ohne Skript steht die Woche über Silvester
     fertig im HTML. */
  var plan = typeof document !== "undefined" ? document.querySelector("[data-plan]") : null;
  if (plan) {
    var ZYKLUS = __ZYKLUS__;
    var GRUPPEN = 6, VERSATZ = 4;
    var EPOCHE = Date.UTC(2026, 0, 1);
    var TAG = 86400000;
    var WT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
    var MONAT_KURZ = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];
    var MONAT_LANG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli",
                      "August", "September", "Oktober", "November", "Dezember"];
    var NAME = { F: "Frühdienst", S: "Spätdienst", N: "Nachtdienst", "-": "Frei" };
    var tab = document.getElementById("plan-tab");
    var bereichEl = document.getElementById("plan-bereich");
    var zustand = demoPlan.erstelleZustand(demoPlan.parseIsoDatum(plan.getAttribute("data-plan")), 0, 0);
    var start = zustand.start;

    function chip(code) {
      return '<span class="chip s' + code + '" title="' + NAME[code] + '"><span aria-hidden="true">' +
        (code === "-" ? "–" : code) + '</span><b class="sr">' + NAME[code] + "</b></span>";
    }
    function bereich() {
      var a = new Date(start), e = new Date(start + 6 * TAG);
      if (a.getUTCMonth() === e.getUTCMonth() && a.getUTCFullYear() === e.getUTCFullYear())
        return a.getUTCDate() + ". – " + e.getUTCDate() + ". " + MONAT_LANG[e.getUTCMonth()] + " " + e.getUTCFullYear();
      return a.getUTCDate() + ". " + MONAT_KURZ[a.getUTCMonth()] +
        (a.getUTCFullYear() === e.getUTCFullYear() ? "" : " " + a.getUTCFullYear()) +
        " – " + e.getUTCDate() + ". " + MONAT_KURZ[e.getUTCMonth()] + " " + e.getUTCFullYear();
    }
    function tabelle() {
      var i, g, kopf = "", zeilen = "", tage = [];
      for (i = 0; i < 7; i++) tage.push(start + i * TAG);
      tage.forEach(function (ms, k) {
        kopf += '<th scope="col"><span>' + WT[k] + "</span>" + new Date(ms).getUTCDate() + "</th>";
      });
      for (g = 0; g < GRUPPEN; g++) {
        var z = "";
        tage.forEach(function (ms) {
          var tag = Math.round((ms - EPOCHE) / TAG);
          z += "<td>" + chip(ZYKLUS[(((tag - g * VERSATZ) % 24) + 24) % 24]) + "</td>";
        });
        zeilen += '<tr><th scope="row"><i class="g g' + (g + 1) + '"></i>Gruppe ' + (g + 1) + "</th>" + z + "</tr>";
      }
      return '<table aria-label="Beispiel für einen rotierenden Dienstplan, sechs Gruppen"><thead><tr><th scope="col">Gruppe</th>' +
        kopf + "</tr></thead><tbody>" + zeilen + "</tbody></table>";
    }
    function zeige() {
      tab.innerHTML = tabelle();
      bereichEl.textContent = bereich();
    }
    plan.querySelectorAll("[hidden]").forEach(function (e) { e.hidden = false; });
    plan.addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b || !plan.contains(b)) return;
      var neu = null;
      if (b.hasAttribute("data-woche")) {
        neu = demoPlan.wendeWocheAn(zustand, b.getAttribute("data-woche"));
      } else if (b.hasAttribute("data-sprung")) {
        neu = demoPlan.wendeSprungAn(zustand, b.getAttribute("data-sprung"));
      } else return;
      if (!neu) return;
      zustand = neu;
      start = zustand.start;
      zeige();
      formen();
    });
  }

  /* ── Anträge (Beispieldaten): die seitliche Aussparung folgt der Auswahl ── */
  var antraege = typeof document !== "undefined" ? document.querySelector("[data-antraege]") : null;
  if (antraege) {
    var knoepfe = Array.prototype.slice.call(antraege.querySelectorAll(".antrag"));
    var details = Array.prototype.slice.call(antraege.querySelectorAll(".antrag-detail"));
    var waehle = function (i) {
      knoepfe.forEach(function (k, j) { k.setAttribute("aria-pressed", j === i ? "true" : "false"); });
      details.forEach(function (d, j) { d.hidden = j !== i; });
      formen();
    };
    knoepfe.forEach(function (k, i) {
      k.addEventListener("click", function () { waehle(i); });
      k.addEventListener("focus", function () { waehle(i); });
      k.addEventListener("pointerenter", function (ev) { if (ev.pointerType === "mouse") waehle(i); });
      k.addEventListener("keydown", function (ev) {
        var d = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
        if (d === undefined) return;
        ev.preventDefault();
        knoepfe[(i + d + knoepfe.length) % knoepfe.length].focus();
      });
    });
    waehle(0);
  }

  /* ── Nur auf der Beispielseite: Besetzung filtern, Anträge im Beispiel entscheiden (nichts wird gespeichert oder gesendet) ── */
  var filter = typeof document !== "undefined" ? document.getElementById("nur-luecken") : null;
  if (filter) {
    filter.parentNode.parentNode.hidden = false;
    filter.addEventListener("change", function () {
      document.querySelectorAll(".besetzung-tab tbody tr").forEach(function (tr) {
        tr.hidden = filter.checked && !tr.hasAttribute("data-luecke");
      });
    });
  }
  if (antraege) {
    var TEXT = { genehmigt: "Im Beispiel genehmigt.", abgelehnt: "Im Beispiel abgelehnt.", offen: "" };
    antraege.querySelectorAll(".antrag-aktion").forEach(function (a) { a.hidden = false; });
    antraege.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-entscheid]");
      if (!b) return;
      var n = Number(b.getAttribute("data-nr")), art = b.getAttribute("data-entscheid");
      var st = antraege.querySelector('[data-status="' + n + '"]');
      if (st) st.textContent = art === "offen" ? "" : TEXT[art] + " Es wird nichts gespeichert und nichts gesendet.";
      var klein = antraege.querySelectorAll(".antrag")[n].querySelector("small");
      if (klein) {
        if (!klein.hasAttribute("data-orig")) klein.setAttribute("data-orig", klein.textContent);
        klein.textContent = klein.getAttribute("data-orig") + (art === "offen" ? "" : " · " + TEXT[art].replace(/\.$/, ""));
      }
    });
  }

  /* ── Formen: der Absatz am Wochenplan und die seitliche Aussparung am Antrag ──
     Die beiden vereinbarten Asymmetrien. Alle anderen Flächen sind gleichmäßig gerundet (CSS). Die Platte trägt Glas
     und Rundung; hier wird nur ihr Umriss (clip-path) und die Lichtkante (SVG-Linie) gezeichnet. Ohne Skript bleibt
     die Platte ein gleichmäßig gerundetes Rechteck. */
  function medium(q) {
    try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; }
  }
  /* Wie in der Anwendung: die Aussparung erscheint nur, wenn die Fläche breit genug ist, die Details daneben stehen und
     weder weniger Bewegung, erhöhter Kontrast, erzwungene Farben noch reduzierte Transparenz gewünscht sind; sonst bleibt die
     gleichmäßig gerundete Karte. Die Auswahl bleibt in jedem Fall an Hervorhebung und aria-pressed erkennbar. */
  function kerbeErlaubt(box) {
    if (medium("(prefers-reduced-motion: reduce)") || medium("(forced-colors: active)") ||
        medium("(prefers-contrast: more)") || medium("(prefers-reduced-transparency: reduce)")) return false;
    if (box.offsetWidth < 360) return false;
    var d = box.parentElement && box.parentElement.querySelector(".antr-details");
    return !!d && d.getBoundingClientRect().left >= box.getBoundingClientRect().right - 1;
  }
  function formen() {
    if (typeof document === "undefined") return;
    document.querySelectorAll(".plan, .antr-liste").forEach(function (box) {
      var platte = box.querySelector(":scope > .platte");
      var w = box.offsetWidth, h = box.offsetHeight;
      if (!platte || !w || !h) return;
      var istPlan = box.classList.contains("plan");
      /* Erzwungene Farben: wie in der Anwendung keine Sonderform; der Plan bleibt die gleichmäßig gerundete Karte mit Rahmen. */
      if (istPlan && medium("(forced-colors: active)")) { platte.style.clipPath = ""; platte.innerHTML = ""; return; }
      var R = w < 400 ? 22 : 30, r = R * 0.34, d = "M " + R + " 1 ";
      if (istPlan) {
        var tief = w < 480 ? 66 : 63, a = w < 480 ? w - 168 : w - 153;
        d += "H" + a + " C" + (a + 41) + " 1 " + (a + 21) + " " + tief + " " + (a + 66) + " " + tief +
          " H" + (w - R) + " Q" + (w - 1) + " " + tief + " " + (w - 1) + " " + (tief + R) + " V" + (h - R);
      } else {
        var sel = box.querySelector('[aria-pressed="true"]');
        var wrap = box.closest(".antraege");
        if (!sel || !kerbeErlaubt(box)) {
          if (wrap) wrap.classList.remove("aktiv");
          platte.style.clipPath = ""; platte.innerHTML = "";
          box.style.removeProperty("--pos");
          return;
        }
        if (wrap) wrap.classList.add("aktiv");
        var K = 25, M = 23, E = w - 1;
        var dy = Math.sqrt(K * K - (E - (w - M)) * (E - (w - M)));
        var y = sel.offsetTop + sel.offsetHeight / 2;
        y = Math.min(Math.max(y, R + K + 4), h - R - K - 4);
        box.style.setProperty("--pos", y + "px");
        d += "H" + (w - R) + " Q" + E + " 1 " + E + " " + R + " V" + (y - dy).toFixed(2) +
          " A" + K + " " + K + " 0 1 0 " + E + " " + (y + dy).toFixed(2) + " V" + (h - R);
      }
      d += " Q" + (w - 1) + " " + (h - 1) + " " + (w - R) + " " + (h - 1) +
        " H" + R + " C" + r + " " + (h - 1) + " 1 " + (h - r) + " 1 " + (h - R) +
        " V" + R + " C1 " + r + " " + r + " 1 " + R + " 1 Z";
      var id = "rand-" + (istPlan ? "plan" : "antrag");
      platte.style.clipPath = 'path("' + d + '")';
      var altSvg = platte.querySelector(":scope > svg");
      var neuSvg = document.createRange().createContextualFragment(
        '<svg width="' + w + '" height="' + h + '" aria-hidden="true" focusable="false"><defs>' +
        '<linearGradient id="' + id + '" x1="0" x2="1" y1="0" y2=".6"><stop class="r1"/><stop offset=".25" class="r2"/>' +
        '<stop offset=".54" class="r3"/><stop offset=".72" class="r2"/><stop offset="1" class="r4"/></linearGradient></defs>' +
        '<path d="' + d + '" fill="none" stroke="url(#' + id + ')" stroke-width="3"/></svg>'
      ).firstChild;
      if (altSvg) platte.replaceChild(neuSvg, altSvg);
      else platte.insertBefore(neuSvg, platte.firstChild);
    });
  }
  formen();
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    ["(prefers-reduced-motion: reduce)", "(forced-colors: active)", "(prefers-contrast: more)", "(prefers-reduced-transparency: reduce)"].forEach(function (q) {
      try { var m = window.matchMedia(q); if (m.addEventListener) m.addEventListener("change", formen); } catch (e) { /* ohne matchMedia */ }
    });
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { formen(); });
      document.querySelectorAll(".plan, .antr-liste").forEach(function (b) { ro.observe(b); });
    } else {
      window.addEventListener("resize", formen);
    }
  }

