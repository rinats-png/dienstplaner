/* CENTRIC — Crystal 1.5 Lichtbrechung für die zentrale Wochenplankarte (.plan > .platte).
   Reines Browser-JS ohne Abhängigkeiten, ohne Tracking, ohne WebGL.
   Respektiert prefers-reduced-motion, prefers-reduced-transparency, prefers-contrast,
   forced-colors, Touch (kein Hover-Zwang) und fehlenden backdrop-filter-Support. */
(function () {
  "use strict";
  var root = document.documentElement;
  var nodes = [].slice.call(document.querySelectorAll(".plan > .platte"));
  var qs = [
    "(prefers-color-scheme:dark)",
    "(forced-colors:active)",
    "(prefers-contrast:more)",
    "(prefers-reduced-transparency:reduce)",
    "(prefers-reduced-motion:reduce)"
  ].map(function (s) { return window.matchMedia(s); });
  var NS = "http://www.w3.org/2000/svg";
  var defs = null;
  function ensureDefs() {
    return defs || (defs = sa(document.createElementNS(NS, "svg"), { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute" }), document.body.appendChild(defs));
  }
  function sa(el, o) { for (var p in o) el.setAttribute(p, o[p]); return el; }
  function clearNode(e, i) {
    ["backdrop-filter", "-webkit-backdrop-filter", "--licht"].forEach(function (p) { e.style.removeProperty(p); });
    delete e.dataset.lens;
    e.querySelectorAll(".linse,.glaslicht").forEach(function (n) { n.remove(); });
    var old = document.getElementById("cGlass" + i);
    if (old) old.remove();
  }
  function draw(e, i) {
    var w = e.clientWidth, h = e.clientHeight;
    if (!w || !h || w * h > 1300000) return;
    var pathEl = e.querySelector(":scope > svg path"), d = pathEl ? pathEl.getAttribute("d") : "";
    var key = w + "|" + h + "|" + d;
    if (e.dataset.lens === key && e.querySelector(".linse")) return;
    e.dataset.lens = key;
    e.querySelectorAll(".linse,.glaslicht").forEach(function (n) { n.remove(); });
    var c = document.createElement("canvas"), m = document.createElement("canvas");
    c.width = m.width = w; c.height = m.height = h;
    sa(c, { "class": "linse", "aria-hidden": "true" });
    var g = c.getContext("2d", { willReadFrequently: true }), a = m.getContext("2d");
    if (!g || !a) return;
    if (d && typeof Path2D !== "undefined") g.fill(new Path2D(d));
    else {
      var r = Math.max(1, (parseFloat(getComputedStyle(e).borderRadius) || 28) - 1);
      g.beginPath(); if (g.roundRect) g.roundRect(0, 0, w, h, r); else g.rect(0, 0, w, h); g.fill();
    }
    var img = g.getImageData(0, 0, w, h), v = img.data, map = a.createImageData(w, h), u = map.data;
    var N = w * h, D = new Float32Array(N), k;
    for (k = 0; k < N; k++) D[k] = v[k * 4 + 3] < 110 ? 0 : Math.min(k % w + 1, w - k % w, (k / w | 0) + 1, h - (k / w | 0), 29);
    for (k = w + 1; k < N - 1; k++) if (D[k]) D[k] = Math.min(D[k], D[k - 1] + 1, D[k - w] + 1, D[k - w - 1] + 1.414, D[k - w + 1] + 1.414);
    for (k = N - w - 2; k > 0; k--) if (D[k]) D[k] = Math.min(D[k], D[k + 1] + 1, D[k + w] + 1, D[k + w + 1] + 1.414, D[k + w - 1] + 1.414);
    for (k = 0; k < N; k++) {
      var j = k * 4, x = k % w, y = k / w | 0, t = D[k];
      u[j] = u[j + 1] = 128; u[j + 3] = 255; v[j + 3] = 0;
      if (!t || t >= 25) continue;
      var nx = (x < w - 2 ? D[k + 2] : 0) - (x > 1 ? D[k - 2] : 0), ny = (y < h - 2 ? D[k + 2 * w] : 0) - (y > 1 ? D[k - 2 * w] : 0);
      var len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
      var slope = Math.pow(1 - t / 25, 2.4), th = Math.atan(slope * 3.1);
      var off = 75 * Math.tan(th - Math.asin(Math.sin(th) / 1.48));
      u[j] = 128 + off * nx * 2.7; u[j + 1] = 128 + off * ny * 2.7;
      var f = nx * .58 + ny * .815, edge = Math.exp(-.65 * (t - 1)), band = Math.exp(-((t - 4) * (t - 4)) / 5), bnc = Math.exp(-((t - 8) * (t - 8)) / 19);
      var lit = edge * (.68 + .46 * f) - band * (.11 + .045 * f) + bnc * (.09 - .12 * f) + Math.pow(Math.max(0, f), 8) * .44 * slope;
      v[j] = lit > 0 ? 255 : 95; v[j + 1] = lit > 0 ? 255 : 61; v[j + 2] = lit > 0 ? 255 : 51; v[j + 3] = 255 * Math.abs(lit);
    }
    g.putImageData(img, 0, 0); a.putImageData(map, 0, 0);
    var id = "cGlass" + i, old = document.getElementById(id); if (old) old.remove();
    var flt = sa(document.createElementNS(NS, "filter"), { id: id, "color-interpolation-filters": "sRGB", filterUnits: "userSpaceOnUse", x: 0, y: 0, width: w, height: h });
    flt.appendChild(sa(document.createElementNS(NS, "feImage"), { x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", href: m.toDataURL(), result: "bend" }));
    flt.appendChild(sa(document.createElementNS(NS, "feDisplacementMap"), { "in": "SourceGraphic", in2: "bend", scale: 94, xChannelSelector: "R", yChannelSelector: "G" }));
    ensureDefs().appendChild(flt); e.appendChild(c);
    var sh = document.createElement("span"); sa(sh, { "class": "glaslicht", "aria-hidden": "true" }); e.appendChild(sh);
  }
  var visible = new Set(), uF = typeof CSS !== "undefined" && CSS.supports && CSS.supports("backdrop-filter", "url(#test)");
  function render(e) {
    if (!root.classList.contains("optik")) return;
    var i = nodes.indexOf(e);
    if (i < 0) return;
    draw(e, i);
    if (e.querySelector(".linse") && uF) e.style.backdropFilter = "blur(11px) saturate(109%) url(#cGlass" + i + ")";
  }
  function update() {
    var on = (root.dataset.thema === "hell" || (!root.dataset.thema && !qs[0].matches)) && !qs.slice(1, 4).some(function (m) { return m.matches; });
    root.classList.toggle("optik", on);
    nodes.forEach(function (e, i) { if (!on) clearNode(e, i); else if (visible.has(e)) render(e); });
  }
  if (nodes.length && typeof IntersectionObserver !== "undefined") {
    var io = new IntersectionObserver(function (ens) {
      ens.forEach(function (en) { if (en.isIntersecting) { visible.add(en.target); render(en.target); } else visible.delete(en.target); });
    }, { rootMargin: "100px" });
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(function (ens) {
      ens.forEach(function (en) { if (visible.has(en.target)) render(en.target); });
    }) : null;
    var mo = new MutationObserver(function (ms) {
      ms.forEach(function (mu) {
        if (mu.type === "childList" && visible.has(mu.target) && [].some.call(mu.addedNodes, function (n) { return n.tagName === "svg" || n.tagName === "SVG"; })) render(mu.target);
      });
    });
    nodes.forEach(function (e) { io.observe(e); if (ro) ro.observe(e); mo.observe(e, { childList: true }); });
    var frame = 0;
    window.addEventListener("pointermove", function (ev) {
      if (ev.pointerType === "touch" || frame || qs[4].matches || !root.classList.contains("optik") || !visible.size) return;
      frame = window.requestAnimationFrame(function () {
        frame = 0;
        visible.forEach(function (e) {
          var b = e.getBoundingClientRect();
          if (!b.width) return;
          var p = Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width));
          e.style.setProperty("--licht", (9 + p * 82) + "%");
        });
      });
    }, { passive: true });
  }
  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ["data-thema"] });
  qs.forEach(function (q) { if (q.addEventListener) q.addEventListener("change", update); });
  update();

  /* ── Erweitertes Mobilmenü (§ 6): Linkwahl, Außenklick/Scrim ohne Durchklicken, Querformat-Reset ── */
  var bg = document.getElementById("burger"), nv = document.getElementById("nav");
  if (bg && nv) {
    var dm = window.matchMedia ? window.matchMedia("(min-width: 901px)") : null;
    var zu = function (f) {
      if (!nv.classList.contains("offen")) return;
      nv.classList.remove("offen");
      bg.setAttribute("aria-expanded", "false");
      bg.setAttribute("aria-label", "Navigation öffnen");
      if (f) bg.focus();
    };
    nv.addEventListener("click", function (e) { if (e.target && e.target.closest && e.target.closest("a")) zu(false); });
    document.addEventListener("click", function (e) {
      if (!nv.classList.contains("offen") || nv.contains(e.target) || bg.contains(e.target)) return;
      if (e.target && e.target.closest && e.target.closest(".kopf") && !e.target.closest(".kopf-akt")) { e.preventDefault(); zu(true); return; }
      zu(false);
    });
    var qr = function () { if (window.innerWidth > 900 || (dm && dm.matches)) zu(false); };
    if (dm) { if (dm.addEventListener) dm.addEventListener("change", qr); else if (dm.addListener) dm.addListener(qr); }
    window.addEventListener("resize", qr);
    window.addEventListener("orientationchange", qr);
  }
})();
