  /* ── Wochenplan (Beispieldaten) ──
     Dieselbe Arithmetik wie in der Anwendung: aus Zyklus und Versatz wird jeder Tag gerechnet. Die Woche wechselt nur
     auf Eingabe (Knopf, Tastatur, Berührung); es läuft nichts von selbst. Ohne Skript steht die Woche über Silvester
     fertig im HTML. */
  var plan = document.querySelector("[data-plan]");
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
    var start = Date.parse(plan.getAttribute("data-plan") + "T00:00:00Z");

    function montag(ms) {
      return ms - ((new Date(ms).getUTCDay() + 6) % 7) * TAG;
    }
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
      if (b.hasAttribute("data-woche")) {
        start += Number(b.getAttribute("data-woche")) * 7 * TAG;
      } else if (b.hasAttribute("data-sprung")) {
        var v = b.getAttribute("data-sprung");
        if (v === "jahreswechsel") start = Date.UTC(2026, 11, 28);
        else if (v === "heute") start = montag(Date.now());
        else start = montag(start + Number(v) * TAG);
      } else return;
      zeige();
      formen();
    });
  }

  /* ── Anträge (Beispieldaten): die seitliche Aussparung folgt der Auswahl ── */
  var antraege = document.querySelector("[data-antraege]");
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
  var filter = document.getElementById("nur-luecken");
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
  ["(prefers-reduced-motion: reduce)", "(forced-colors: active)", "(prefers-contrast: more)", "(prefers-reduced-transparency: reduce)"].forEach(function (q) {
    try { var m = window.matchMedia(q); if (m.addEventListener) m.addEventListener("change", formen); } catch (e) { /* ohne matchMedia */ }
  });
  if (window.ResizeObserver) {
    var ro = new ResizeObserver(function () { formen(); });
    document.querySelectorAll(".plan, .antr-liste").forEach(function (b) { ro.observe(b); });
  } else {
    window.addEventListener("resize", formen);
  }

