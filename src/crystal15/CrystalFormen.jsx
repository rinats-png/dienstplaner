/* ==========================================================================
   CRYSTAL 1.5 — Wiederverwendbare Form-Bausteine (V3 § 5, CRYSTAL-R2)

   Vorbild: Originalpaket CENTRIC-Crystal-1.5 (vorschau/corners.{css,js},
   v14.{css,js}, v15.{css,js}, bereiche.css). Alle Farben/Schatten nur über
   Variablen (--c15-…, --v4-…) aus crystal-formen.css. SSR-sicher (keine
   ungeprüften Browser-Globals).

   Exportierte Bausteine:
     CrystalKarte          organisch geschwungene / asymmetrische Glaskarte
     CrystalStufenKarte    abgestufte obere Kartenkontur (SVG-S-Kurve, ResizeObserver)
     CrystalAussparung     integrierte seitliche Aussparung + wandernder Pfeilzeiger
     CrystalEinlass        eingelassene Aktionsfläche (recessed well)
     CrystalPfeil          kreisförmig ausgesparte Pfeiltaste
     CrystalKonturReflex   gerichtete Haarlinien-Kontur (SVG) entlang gebogener Pfade
     CrystalHinweisKompakt platzsparender aufklappbarer Hinweis (Details/Summary)
     syncSquircleFallback  Superellipsen-Fallback für Browser ohne corner-shape
   ========================================================================== */
import { createElement, useEffect, useId, useRef, useState } from "react";
import "./crystal-formen.css";
import { Icon } from "../gestalt/icons.jsx";

/** Original-Skalierungsfaktor für Kantenlicht-Sampling entlang geschwungener Konturen (v15.js:160-164). */
export const RIM_SKALIERUNG = 1.11;

const verbinden = (...teile) => teile.filter(Boolean).join(" ");

/** Prüft reduzierte Bewegung (System-Präferenz und In-App-Klasse html.weniger-bewegung, SSR-sicher). */
const wenigerBewegung = () =>
  (typeof document !== "undefined" &&
    !!document.documentElement?.classList?.contains("weniger-bewegung")) ||
  (typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/**
 * Superellipsen-Fallback (corners.js) für Browser ohne `corner-shape: squircle`.
 * Gibt eine Abmelde-Funktion zurück. In Node/SSR oder bei nativem squircle ein No-Op.
 */
export function syncSquircleFallback(selektor = ".c15f-karte") {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("corner-shape", "squircle")) {
    return () => {};
  }
  if (typeof ResizeObserver === "undefined") return () => {};

  const zeichne = (el) => {
    const { width: w, height: h } = el.getBoundingClientRect();
    if (!w || !h) return;
    const raw = parseFloat(getComputedStyle(el).getPropertyValue("--c15f-kurve")) || 24;
    const r = Math.min(w / 2, h / 2, raw * 1.35);
    if (!r) return;
    const pts = [];
    for (const [x, y, a, b] of [[w - r, r, 1, -1], [w - r, h - r, 1, 1], [r, h - r, -1, 1], [r, r, -1, -1]]) {
      for (let j = 0; j <= 24; j++) {
        const t = ((a === b ? j : 24 - j) * Math.PI) / 48;
        pts.push(`${(x + a * r * Math.sqrt(Math.cos(t))).toFixed(2)} ${(y + b * r * Math.sqrt(Math.sin(t))).toFixed(2)}`);
      }
    }
    el.style.setProperty("--c15f-pfad", `path("M${pts.join(" L")} Z")`);
    el.classList.add("c15f-shaped");
  };

  const ro = new ResizeObserver((entries) => entries.forEach(({ target }) => zeichne(target)));
  document.querySelectorAll(selektor).forEach((el) => {
    zeichne(el);
    ro.observe(el);
  });
  return () => ro.disconnect();
}

/** Gerichteter Haarlinien-Lichtreflex + beweglicher Midnight-Flare entlang einer gebogenen SVG-Kontur (v15.js:140-158). */
export function CrystalKonturReflex({ pfad, breite, hoehe, lichtX = null, flare = false, className }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!pfad) return null;
  const pId = `rim-p-${uid}`;
  const gId = `rim-g-${uid}`;
  const fId = `rim-f-${uid}`;
  const cx = typeof lichtX === "number" && Number.isFinite(lichtX) ? lichtX : breite * 0.25;
  return (
    <svg
      className={verbinden("c15f-stufen-rim", className)}
      viewBox={`0 0 ${Math.max(1, breite)} ${Math.max(1, hoehe)}`}
      preserveAspectRatio="none"
      data-c15f-rim-skala={RIM_SKALIERUNG}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path id={pId} d={pfad} />
        <linearGradient id={gId} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--c15-licht)", stopOpacity: 1 }} />
          <stop offset="28%" style={{ stopColor: "var(--c15-licht)", stopOpacity: 0.28 }} />
          <stop offset="68%" style={{ stopColor: "var(--c15-licht)", stopOpacity: 0.14 }} />
          <stop offset="100%" style={{ stopColor: "var(--c15-licht)", stopOpacity: 0.8 }} />
        </linearGradient>
        {flare && (
          <radialGradient id={fId} gradientUnits="userSpaceOnUse" cx={cx} cy={10} r={95}>
            <stop offset="0%" style={{ stopColor: "var(--c15-glanz)", stopOpacity: 1 }} />
            <stop offset="32%" style={{ stopColor: "var(--c15-glanz)", stopOpacity: 0.65 }} />
            <stop offset="100%" style={{ stopColor: "var(--c15-glanz)", stopOpacity: 0 }} />
          </radialGradient>)}
      </defs>
      <use href={`#${pId}`} className="c15f-stufen-kante" style={{ stroke: `url(#${gId})` }} vectorEffect="non-scaling-stroke" />
      {flare && <use href={`#${pId}`} className="c15f-stufen-flare" style={{ stroke: `url(#${fId})` }} vectorEffect="non-scaling-stroke" />}
    </svg>);
}

/** Organisch geschwungene Karte (optional asymmetrische Hauptfläche). */
export function CrystalKarte({ als = "section", asymmetrisch = false, className, children, ...rest }) {
  return createElement(als, {
    ...rest,
    className: verbinden("c15f-karte", asymmetrisch && "c15f-asym", className),
  }, children);
}

/** Eingelassene Aktionsfläche (recessed well). */
export function CrystalEinlass({ als = "div", className, type, children, ...rest }) {
  const props = als === "button" ? { ...rest, type: type || "button" } : rest;
  return createElement(als, {
    ...props,
    className: verbinden("c15f-einlass", className),
  }, children);
}

/** Kreisförmig ausgesparte Pfeiltaste (v14.css .pointer14 / ausgesparte Eckenaktion). */
export function CrystalPfeil({
  variante = "ausgespart",
  icon = "pfeil-rechts",
  size = 18,
  type = "button",
  className,
  ...rest
}) {
  const vKlasse = variante === "akzent" ? "c15f-pfeil--akzent" : "c15f-pfeil--ausgespart";
  return (
    <button
      {...rest}
      type={type}
      className={verbinden("c15f-pfeil", vKlasse, className)}
    >
      <Icon n={icon} size={size} />
    </button>);
}

/** Berechnet den SVG-Pfad der abgestuften oberen Kartenkontur (v15.js .shelf: r=36, b=50, d). */
export function stufenPfad(w, h, links, rechts, d) {
  if (!w || !h) return "";
  const r = Math.min(36, w * 0.08, h * 0.25);
  const b = Math.min(50, Math.max(0, (rechts - links) / 2));
  const x = (links + rechts) / 2;
  const stufe = d > 0 && b > 6
    ? `H${(x - b).toFixed(1)} C${(x + b * 0.24).toFixed(1)} 0 ${(x - b * 0.24).toFixed(1)} ${d.toFixed(1)} ${(x + b).toFixed(1)} ${d.toFixed(1)}`
    : "";
  const dEff = stufe ? d : 0;
  return `M${r.toFixed(1)} 0 ${stufe} H${(w - r).toFixed(1)} Q${w.toFixed(1)} ${dEff.toFixed(1)} ${w.toFixed(1)} ${(dEff + r).toFixed(1)}`
    + ` V${(h - r).toFixed(1)} Q${w.toFixed(1)} ${h.toFixed(1)} ${(w - r).toFixed(1)} ${h.toFixed(1)}`
    + ` H${r.toFixed(1)} Q0 ${h.toFixed(1)} 0 ${(h - r).toFixed(1)} V${r.toFixed(1)} Q0 0 ${r.toFixed(1)} 0 Z`;
}

/** Berechnet die exakte X-Position des Schulter-Lichtpunkts (v15.js:119: x - b * 0.52). */
export function stufenLichtX(links, rechts) {
  const b = Math.min(50, Math.max(0, (rechts - links) / 2));
  const x = (links + rechts) / 2;
  return x - b * 0.52;
}

/**
 * Abgestufte obere Kartenkontur (v15.js .shelf): EINE zusammenhängende Glasfläche
 * mit S-Kurve zwischen oberer linker/rechter Kopfzone und Kartenkörper.
 */
export function CrystalStufenKarte({ oben, children, className, ...rest }) {
  const ref = useRef(null);
  const obenRef = useRef(null);
  const [form, setForm] = useState({ w: 0, h: 0, pfad: "", lichtX: "18%", lichtPx: null });

  useEffect(() => {
    const el = ref.current, kopf = obenRef.current;
    if (!el || !kopf || typeof ResizeObserver === "undefined") return;
    const miss = () => {
      const w = el.offsetWidth, h = el.offsetHeight;
      const kinder = [...kopf.children];
      if (!w || !h || kinder.length < 2) {
        setForm({ w: 0, h: 0, pfad: "", lichtX: "18%", lichtPx: null });
        return;
      }
      const erst = kinder[0], letzt = kinder[kinder.length - 1];
      const eineZeile = Math.abs(letzt.offsetTop - erst.offsetTop) < 18;
      const d = eineZeile ? Math.max(0, kopf.offsetHeight) : 0;
      const l = erst.offsetLeft + erst.offsetWidth;
      const r = letzt.offsetLeft;
      const pfad = d > 0 ? stufenPfad(w, h, l, r, d) : "";
      const lx = stufenLichtX(l, r);
      setForm({ w, h, pfad, lichtX: pfad ? `${lx.toFixed(1)}px` : "18%", lichtPx: pfad ? lx : null });
    };
    const ro = new ResizeObserver(miss);
    ro.observe(el);
    ro.observe(kopf);
    miss();
    return () => ro.disconnect();
  }, []);

  return (
    <section
      {...rest}
      ref={ref}
      className={verbinden("c15f-stufe", className)}
      data-c15f-pfad={form.pfad ? "1" : undefined}
      style={{ ...rest.style, "--c15f-licht-x": form.lichtX }}
    >
      <div
        className="c15f-stufe-flaeche"
        aria-hidden="true"
        style={form.pfad ? { clipPath: `path("${form.pfad}")` } : undefined}
      />
      <CrystalKonturReflex pfad={form.pfad} breite={form.w} hoehe={form.h} lichtX={form.lichtPx} flare />
      <div ref={obenRef} className="c15f-stufe-oben">{oben}</div>
      <div className="c15f-stufe-koerper">{children}</div>
    </section>);
}

/** Berechnet den SVG-Pfad mit kreisförmiger seitlicher Aussparung (v14.js .cut). */
export function aussparungPfad(w, h, y, rKerbe = 32) {
  if (!w || !h) return "";
  const r = Math.min(26, w * 0.08, h * 0.2);
  const R = Math.min(rKerbe, Math.max(16, (h - 2 * r) / 3));
  const cy = Math.max(r + R + 6, Math.min(h - r - R - 6, y));
  const x = w - R;
  return `M${r.toFixed(1)} 0 H${(w - r).toFixed(1)} Q${w.toFixed(1)} 0 ${w.toFixed(1)} ${r.toFixed(1)}`
    + ` V${(cy - R - 10).toFixed(1)}`
    + ` C${w.toFixed(1)} ${(cy - R + 4).toFixed(1)} ${(x + R * 0.55).toFixed(1)} ${(cy - R).toFixed(1)} ${x.toFixed(1)} ${(cy - R).toFixed(1)}`
    + ` a${R.toFixed(1)} ${R.toFixed(1)} 0 0 0 0 ${(2 * R).toFixed(1)}`
    + ` C${(x + R * 0.55).toFixed(1)} ${(cy + R).toFixed(1)} ${w.toFixed(1)} ${(cy + R - 4).toFixed(1)} ${w.toFixed(1)} ${(cy + R + 10).toFixed(1)}`
    + ` V${(h - r).toFixed(1)} Q${w.toFixed(1)} ${h.toFixed(1)} ${(w - r).toFixed(1)} ${h.toFixed(1)}`
    + ` H${r.toFixed(1)} Q0 ${h.toFixed(1)} 0 ${(h - r).toFixed(1)} V${r.toFixed(1)} Q0 0 ${r.toFixed(1)} 0 Z`;
}

/**
 * Integrierte Aussparung mit kreisförmiger Pfeiltaste (v14.js .cut + .pointer14):
 * Die Kerbe folgt optional dem Zeiger (Hover/Focus/erster Tap auf Touch) entlang
 * von Kind-Elementen mit `data-c15f-zeile`.
 */
export function CrystalAussparung({
  aktiv = true,
  zeigerIcon = "pfeil-rechts",
  zeigerVariante = "akzent",
  className,
  children,
  ...rest
}) {
  const ref = useRef(null);
  const inhaltRef = useRef(null);
  const frameRef = useRef(0);
  const [form, setForm] = useState({ w: 0, h: 0, y: 0, pfad: "" });

  useEffect(() => {
    if (!aktiv) return;
    const el = ref.current, inhalt = inhaltRef.current;
    if (!el || !inhalt || typeof ResizeObserver === "undefined") return;
    let aktuellY = null;

    const zeichne = (yZiel) => {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      const pfad = aussparungPfad(w, h, yZiel, w >= 360 ? 32 : 24);
      setForm({ w, h, y: yZiel, pfad });
    };

    const waehle = (zeile, sofort = false) => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameRef.current);
      const ziel = zeile
        ? zeile.offsetTop + zeile.offsetHeight / 2
        : el.offsetHeight / 2;
      const start = aktuellY ?? ziel;
      if (sofort || wenigerBewegung() || typeof requestAnimationFrame === "undefined") {
        aktuellY = ziel;
        zeichne(ziel);
        return;
      }
      const t0 = performance.now();
      const schritt = (jetzt) => {
        if (!el.isConnected) return;
        const k = Math.min(1, Math.max(0, (jetzt - t0) / 240));
        const ease = 1 - (1 - k) ** 3;
        aktuellY = start + (ziel - start) * ease;
        zeichne(aktuellY);
        if (k < 1) frameRef.current = requestAnimationFrame(schritt);
      };
      frameRef.current = requestAnimationFrame(schritt);
    };

    const zeilen = () => [...inhalt.querySelectorAll("[data-c15f-zeile]")];
    const onEnter = (e) => { if (e.pointerType !== "touch") waehle(e.currentTarget); };
    const onFocus = (e) => waehle(e.currentTarget);
    const gebunden = new Map();
    const binden = () => {
      const aktuell = new Set(zeilen());
      for (const [k, off] of gebunden) {
        if (!aktuell.has(k)) { off(); gebunden.delete(k); }
      }
      for (const z of aktuell) {
        if (gebunden.has(z)) continue;
        z.addEventListener("pointerenter", onEnter);
        z.addEventListener("focus", onFocus);
        gebunden.set(z, () => {
          z.removeEventListener("pointerenter", onEnter);
          z.removeEventListener("focus", onFocus);
        });
      }
    };
    binden();

    const mo = typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => { binden(); waehle(zeilen()[0] || null, true); })
      : null;
    if (mo) mo.observe(inhalt, { childList: true, subtree: true });

    const ro = new ResizeObserver(() => waehle(zeilen()[0] || null, true));
    ro.observe(el);
    waehle(zeilen()[0] || null, true);

    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameRef.current);
      if (mo) mo.disconnect();
      ro.disconnect();
      gebunden.forEach((fn) => fn());
      gebunden.clear();
    };
  }, [aktiv]);

  return (
    <section
      {...rest}
      ref={ref}
      className={verbinden("c15f-aussparung", className)}
      data-c15f-pfad={aktiv && form.pfad ? "1" : undefined}
      style={{ ...rest.style, "--c15f-zeiger-y": form.y ? `${form.y.toFixed(1)}px` : "50%" }}
    >
      <div
        className="c15f-aussparung-flaeche"
        aria-hidden="true"
        style={aktiv && form.pfad ? { clipPath: `path("${form.pfad}")` } : undefined}
      />
      {aktiv && <CrystalKonturReflex className="c15f-aussparung-rim" pfad={form.pfad} breite={form.w} hoehe={form.h} lichtX={form.w ? form.w - 32 : null} flare />}
      {aktiv && (
        <span className="c15f-zeiger" aria-hidden="true">
          <span className={verbinden("c15f-pfeil", zeigerVariante === "akzent" ? "c15f-pfeil--akzent" : "c15f-pfeil--ausgespart")}>
            <Icon n={zeigerIcon} size={18} />
          </span>
        </span>)}
      <div ref={inhaltRef} className="c15f-aussparung-inhalt">{children}</div>
    </section>);
}

/**
 * Kompakter, aufklappbarer Hinweis (für nichtkritische Meldungen wie Resturlaub):
 * Kennzahl/Titel und Aktion bleiben sofort sichtbar; die ausführliche Erklärung
 * öffnet über natives <details>/<summary> (ohne JS, vollständig tastaturbedienbar).
 */
export function CrystalHinweisKompakt({ titel, detailsLabel = "Details", aktion = null, className, children, ...rest }) {
  return (
    <div {...rest} className={verbinden("c15f-karte c15f-hinweis-kompakt", className)}>
      <div className="c15f-hinweis-zeile">
        <div className="c15f-hinweis-titel">{titel}</div>
        {children && (
          <details className="c15f-hinweis-details">
            <summary>{detailsLabel}</summary>
            <div className="c15f-hinweis-text">{children}</div>
          </details>)}
        {aktion}
      </div>
    </div>);
}
