/* Crystal 1.5, Paket „Anträge“: die Fläche der Antragsliste mit der mitwandernden Aussparung und dem Pfeil.

   Das ist eine der ZWEI vereinbarten Asymmetrien des Entwurfs (die andere ist die Planstufe). Die Glasfläche der Liste hat an
   der rechten Kante, zur Detailspalte hin, eine runde Aussparung mit Pfeil. Sie sitzt auf der Mitte der ausgewählten
   Antragszeile und wandert mit der Auswahl (Klick, J/K, Pfeiltasten). Sonst gibt es keine Asymmetrie.

   Reine Optik. Der Baustein
     - kennt keine Antragsdaten und keine Aktion (nichts aus speicher.js, App.jsx oder den Aktionen),
     - hört auf KEIN Zeiger-, Maus-, Berührungs-, Fokus- oder Tastenereignis, nur auf scroll, resize und Medienänderungen,
     - trägt nur Attribute und die Variable --c15-y an die Fläche; Zeiger und Hover können nichts auswählen oder entscheiden.
   Die Auswahl, Tastenkürzel, Rechte und Entscheidungen bleiben in src/ansichten/antraegegeteilt.jsx. Pfeil, Rand und Fläche sind
   aria-hidden und nehmen keine Zeigerereignisse an (pointer-events: none).

   Rückfall ohne Aussparung (dann steht die normale Karte der Liste, nichts ist versteckt): Weniger Bewegung (System und persönliche
   Einstellung, auch die Bewegung selbst), Erhöhter Kontrast (feldmodus, prefers-contrast), forced-colors, reduzierte Transparenz,
   Druck, schmale Liste (unter KERBE.mindestBreite), untereinander stehende Spalten (Aussparung zeigt dann ins Leere) und jede
   Lage, die sich nicht messen lässt (kein ResizeObserver, leere Maße). Liegt nur die Zeile außerhalb der sichtbaren Liste,
   entfällt allein die Aussparung. Die Auswahl bleibt dabei in der Liste (aria-current, linke Kante, Hintergrund) und in der
   Detailspalte erkennbar, nie nur an der Aussparung.

   Farben nur über Variablen (--c15-…, --v4-…), nie als Wert. Die Lage rechnen die reinen Funktionen kerbenLage, kerbenModus und
   sichtbarMachen; kerbeAnbinden liest nur Maße und schreibt nur Attribute (pruefungen/crystal15-antragsglas.test.js). */
import { useLayoutEffect, useEffect, useRef } from "react";
import "./crystal.css";
import { reflexNr } from "./reflex.js";
import { CentricIcon } from "../icons/CentricIcon.jsx";

/** Maße der Aussparung in px. Der Stil unten wird aus denselben Zahlen gebaut (eine Quelle). */
export const KERBE = Object.freeze({
  radius: 25,          // Radius der Aussparung
  mitte: 23,           // Abstand des Mittelpunkts von der rechten Kante der Fläche
  knopf: 40,           // Durchmesser des Pfeilknopfs
  platz: 60,           // Rinne rechts neben der Liste: Aussparung samt Abstand, damit kein Text darunter liegt
  rand: 4,             // Mindestabstand der Aussparung zu Ober- und Unterkante der sichtbaren Liste
  mindestBreite: 360,  // darunter keine Aussparung (Bedienfläche vor Zierde)
  naehe: 8,            // Abstand, mit dem eine per Tastatur gewählte Zeile in die Liste geholt wird
  gleitenMs: 150,      // Dauer der Wanderung bei Wechsel der Auswahl
});

const endlich = (...z) => z.every((x) => typeof x === "number" && Number.isFinite(x));

/**
 * Lage der Aussparung. Alle Maße in derselben Einheit und demselben Koordinatensystem (Viewport-Pixel), y kommt in diesem
 * System zurück.
 *   zeile {oben, unten}  ausgewählte Antragszeile
 *   sicht {oben, unten}  sichtbarer Bereich der scrollenden Liste
 *   breite               Breite der Fläche
 *   nebeneinander        steht die Detailspalte rechts neben der Liste (sonst zeigt der Pfeil ins Leere)
 * Ergebnis: { flaeche, sichtbar, y, grund }. flaeche: Glasfläche mit Rinne statt normaler Karte; sichtbar: Aussparung zeigen.
 * grund (nur bei sichtbar false): "nicht-messbar", "schmal", "untereinander", "zu-niedrig", "ausserhalb".
 */
export function kerbenLage({ zeile, sicht, breite, nebeneinander } = {}) {
  const aus = (grund, flaeche = false) => ({ flaeche, sichtbar: false, y: null, grund });
  if (!zeile || !sicht || !endlich(zeile.oben, zeile.unten, sicht.oben, sicht.unten, breite)
    || zeile.unten <= zeile.oben || sicht.unten <= sicht.oben || breite <= 0) return aus("nicht-messbar");
  if (breite < KERBE.mindestBreite) return aus("schmal");
  if (!nebeneinander) return aus("untereinander");
  const bandOben = sicht.oben + KERBE.radius + KERBE.rand, bandUnten = sicht.unten - KERBE.radius - KERBE.rand;
  if (bandOben > bandUnten) return aus("zu-niedrig", true);
  /* Die Aussparung bleibt vollständig in der sichtbaren Liste und, soweit möglich, auf der Zeile. */
  const von = Math.max(zeile.oben, bandOben), bis = Math.min(zeile.unten, bandUnten);
  if (von > bis) return aus("ausserhalb", true);
  const mitte = (zeile.oben + zeile.unten) / 2;
  return { flaeche: true, sichtbar: true, y: Math.min(bis, Math.max(von, mitte)), grund: null };
}

/**
 * Darf die Aussparung erscheinen? Flags aus Systemmedien und persönlichen Einstellungen (alle optional, Standard: nein).
 * Ergebnis { aktiv, grund }.
 */
export function kerbenModus({ farbenErzwungen, kontrastMehr, kontrastmodus, bewegungReduziert, wenigerBewegung, transparenzReduziert, druck } = {}) {
  if (farbenErzwungen) return { aktiv: false, grund: "farben-erzwungen" };
  if (kontrastMehr || kontrastmodus) return { aktiv: false, grund: "kontrast" };
  if (bewegungReduziert || wenigerBewegung) return { aktiv: false, grund: "bewegung" };
  if (transparenzReduziert) return { aktiv: false, grund: "transparenz" };
  if (druck) return { aktiv: false, grund: "druck" };
  return { aktiv: true, grund: null };
}

/**
 * Neuer scrollTop der Liste, damit die gewählte Zeile ganz sichtbar ist (Tastaturwahl mit J/K), sonst null.
 * Ist die Zeile höher als die Liste, steht ihre Oberkante oben.
 */
export function sichtbarMachen({ zeile, sicht, scrollTop, rand = KERBE.naehe } = {}) {
  if (!zeile || !sicht || !endlich(zeile.oben, zeile.unten, sicht.oben, sicht.unten, scrollTop)) return null;
  if (zeile.oben < sicht.oben) return Math.max(0, scrollTop - (sicht.oben - zeile.oben) - rand);
  if (zeile.unten > sicht.unten) {
    if (zeile.unten - zeile.oben >= sicht.unten - sicht.oben) return scrollTop + (zeile.oben - sicht.oben);
    return scrollTop + (zeile.unten - sicht.unten) + rand;
  }
  return null;
}

const MEDIEN = Object.freeze({
  farbenErzwungen: "(forced-colors: active)", kontrastMehr: "(prefers-contrast: more)",
  bewegungReduziert: "(prefers-reduced-motion: reduce)", transparenzReduziert: "(prefers-reduced-transparency: reduce)", druck: "print",
});
const ATTR_FLAECHE = "data-c15-flaeche", ATTR_KERBE = "data-kerbe", ATTR_GLEITET = "data-c15-gleitet", VAR_Y = "--c15-y";

/**
 * Bindet die Messung an die Fläche. umwelt = { fenster, dokument } (Standard: window, document; die Prüfung reicht Nachbildungen).
 * Liest nur Maße und Medien, schreibt nur data-c15-flaeche, data-kerbe, data-c15-gleitet und --c15-y an die Fläche.
 * @returns {{ messen: Function, planen: Function, trennen: Function }}
 */
export function kerbeAnbinden({ wurzel, liste, umwelt } = {}) {
  const fenster = (umwelt && umwelt.fenster) || (typeof window !== "undefined" ? window : null);
  const dokument = (umwelt && umwelt.dokument) || (typeof document !== "undefined" ? document : null);
  const nichts = { messen() {}, planen() {}, trennen() {} };
  if (!wurzel || !liste || !fenster || !dokument) return nichts;

  const messbar = typeof fenster.ResizeObserver === "function" && typeof wurzel.getBoundingClientRect === "function"
    && typeof liste.getBoundingClientRect === "function";
  let geplant = 0, timer = 0, getrennt = false;
  const abgemeldet = [];

  const medium = (q) => { try { const m = fenster.matchMedia && fenster.matchMedia(q); return !!(m && m.matches); } catch { return false; } };
  const modus = () => kerbenModus({
    farbenErzwungen: medium(MEDIEN.farbenErzwungen), kontrastMehr: medium(MEDIEN.kontrastMehr),
    bewegungReduziert: medium(MEDIEN.bewegungReduziert), transparenzReduziert: medium(MEDIEN.transparenzReduziert),
    druck: medium(MEDIEN.druck),
    wenigerBewegung: !!(dokument.documentElement && dokument.documentElement.classList.contains("weniger-bewegung")),
    kontrastmodus: !!(wurzel.closest && wurzel.closest(".feldmodus")),
  });

  let letztesY = null;
  const setzeAttrWennNeu = (name, wert) => {
    if (wurzel.getAttribute(name) !== wert) wurzel.setAttribute(name, wert);
  };
  const loescheAttrWennDa = (name) => {
    if (wurzel.hasAttribute(name)) wurzel.removeAttribute(name);
  };
  const setzeYWennNeu = (wert) => {
    if (letztesY === wert && (!wurzel.style.getPropertyValue || wurzel.style.getPropertyValue(VAR_Y) === wert)) return;
    letztesY = wert;
    wurzel.style.setProperty(VAR_Y, wert);
  };
  const loescheYWennDa = () => {
    if (letztesY === null && (!wurzel.style.getPropertyValue || !wurzel.style.getPropertyValue(VAR_Y))) return;
    letztesY = null;
    wurzel.style.removeProperty(VAR_Y);
  };
  const aus = () => {
    loescheAttrWennDa(ATTR_FLAECHE); loescheAttrWennDa(ATTR_KERBE); loescheAttrWennDa(ATTR_GLEITET);
    loescheYWennDa();
  };
  const rechteck = (e) => { const r = e.getBoundingClientRect(); return { oben: r.top, unten: r.bottom, links: r.left, rechts: r.right, breite: r.width }; };

  /** gleiten: Auswahl hat gewechselt, die Aussparung wandert (sonst springt sie nicht animiert nach, z. B. beim Scrollen).
   *  nachfuehren: die gewählte Zeile vorher in die sichtbare Liste holen (Tastaturwahl). */
  function messen({ gleiten = false, nachfuehren = false } = {}) {
    if (getrennt) return;
    if (!messbar || !modus().aktiv) return aus();
    const zeile = liste.querySelector('[data-c15-aktuell="ja"]');
    if (!zeile) return aus();
    if (nachfuehren) {
      const neu = sichtbarMachen({ zeile: rechteck(zeile), sicht: rechteck(liste), scrollTop: liste.scrollTop });
      if (neu !== null) {
        const vorher = liste.scrollTop;
        liste.scrollTop = neu;
        if (liste.scrollTop !== vorher) planen();
      }
    }
    const w = rechteck(wurzel), nachbar = wurzel.nextElementSibling ? rechteck(wurzel.nextElementSibling) : null;
    const lage = kerbenLage({ zeile: rechteck(zeile), sicht: rechteck(liste), breite: w.breite,
      nebeneinander: !!nachbar && nachbar.links >= w.rechts - 1 });
    if (!lage.flaeche) return aus();
    setzeAttrWennNeu(ATTR_FLAECHE, "");
    if (!lage.sichtbar) { loescheAttrWennDa(ATTR_KERBE); loescheAttrWennDa(ATTR_GLEITET); loescheYWennDa(); return; }
    const yWert = `${Math.round((lage.y - w.oben) * 100) / 100}px`;
    if (gleiten && wurzel.hasAttribute(ATTR_KERBE)) {
      setzeAttrWennNeu(ATTR_GLEITET, "");
      if (timer) fenster.clearTimeout(timer);
      timer = fenster.setTimeout(() => { timer = 0; loescheAttrWennDa(ATTR_GLEITET); messen(); }, KERBE.gleitenMs + 60);
    } else if (!gleiten && wurzel.hasAttribute(ATTR_GLEITET) && yWert !== letztesY) {
      if (timer) { fenster.clearTimeout(timer); timer = 0; }
      loescheAttrWennDa(ATTR_GLEITET);
    }
    setzeYWennNeu(yWert);
    setzeAttrWennNeu(ATTR_KERBE, "");
  }

  /** Höchstens eine Messung je Bild (Scroll, Größenänderung, Medienwechsel). */
  function planen() {
    if (geplant || getrennt) return;
    geplant = fenster.requestAnimationFrame(() => { geplant = 0; messen(); });
  }

  const hoere = (ziel, art, fn, opt) => { ziel.addEventListener(art, fn, opt); abgemeldet.push(() => ziel.removeEventListener(art, fn, opt)); };
  hoere(liste, "scroll", planen, { passive: true });
  hoere(fenster, "resize", planen);
  for (const q of Object.values(MEDIEN)) {
    let m = null;
    try { m = fenster.matchMedia && fenster.matchMedia(q); } catch { m = null; }
    if (m && m.addEventListener) hoere(m, "change", planen);
  }

  let ro = null, mo = null, moKlassen = null;
  if (messbar) {
    ro = new fenster.ResizeObserver(planen);
    const zeilen = () => { for (const z of liste.querySelectorAll ? liste.querySelectorAll(".c15-antrag") : []) ro.observe(z); };
    ro.observe(wurzel); ro.observe(liste); zeilen();
    if (typeof fenster.MutationObserver === "function") {
      mo = new fenster.MutationObserver(() => { zeilen(); planen(); });
      mo.observe(liste, { childList: true });
      /* Persönliche Einstellungen (Weniger Bewegung an <html>, Erhöhter Kontrast an .sw-root) wirken sofort. */
      moKlassen = new fenster.MutationObserver(planen);
      if (dokument.documentElement) moKlassen.observe(dokument.documentElement, { attributes: true, attributeFilter: ["class"] });
      const wurzelApp = wurzel.closest && wurzel.closest(".sw-root");
      if (wurzelApp) moKlassen.observe(wurzelApp, { attributes: true, attributeFilter: ["class"] });
    }
  }

  return {
    messen, planen,
    trennen() {
      getrennt = true;
      for (const f of abgemeldet.splice(0)) f();
      if (ro) ro.disconnect();
      if (mo) mo.disconnect();
      if (moKlassen) moKlassen.disconnect();
      if (geplant && fenster.cancelAnimationFrame) fenster.cancelAnimationFrame(geplant);
      if (timer) fenster.clearTimeout(timer);
      aus();
    },
  };
}

/* Stil. Nur Variablen, kein Farbwert. Die Aussparung gilt nur unter den Bedingungen unten; sonst bleibt die normale Karte. */
const AKTIV = "html:not(.weniger-bewegung) .sw-root:not(.feldmodus) .c15-antragsglas[data-c15-flaeche]";
const MASKE = `radial-gradient(circle at calc(100% - ${KERBE.mitte}px) var(--c15-y), transparent ${KERBE.radius}px, currentColor ${KERBE.radius + 1}px)`;
const RING = (KERBE.radius + 1) * 2;
export const ANTRAGSGLAS_STIL = `
@property --c15-y { syntax: "<length>"; inherits: true; initial-value: 0px; }
.c15-antragsglas { position: relative; isolation: isolate; min-width: 0; }
.c15-antragsglas .c15-antrag .pille { white-space: normal; max-width: 100%; height: auto; text-align: left; }
.c15-antragsglas[data-c15-flaeche] .c15-antrag { border-radius: var(--v4-r-mittel); }
.c15-antragsglas > .c15-antragsglas__schatten, .c15-antragsglas > .c15-antragsglas__flaeche,
.c15-antragsglas > .c15-antragsglas__rand, .c15-antragsglas > .c15-antragsglas__pfeil { display: none; }
@media screen and (forced-colors: none) and (prefers-reduced-motion: no-preference) and (prefers-contrast: no-preference) {
  ${AKTIV} > .karte { background: transparent; border-color: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
  ${AKTIV} [data-c15-liste] { margin-right: ${KERBE.platz}px; }
  ${AKTIV} > .c15-antragsglas__schatten { display: block; position: absolute; inset: 0; z-index: -2; border-radius: var(--c15-radius);
    box-shadow: var(--c15-tiefe); pointer-events: none; }
  ${AKTIV} > .c15-antragsglas__flaeche.c15-glas { display: block; position: absolute; inset: 0; z-index: -1; pointer-events: none;
    --c15-glasfuellung: var(--c15-glas-stark); box-shadow: none; }   /* Rand = Rahmen + Lichtring; keine zweite Innenkante */
  @supports ((mask-image: radial-gradient(circle, transparent, currentColor)) or (-webkit-mask-image: radial-gradient(circle, transparent, currentColor))) {
    ${AKTIV}[data-kerbe] > .c15-antragsglas__flaeche { -webkit-mask-image: ${MASKE}; mask-image: ${MASKE}; }
    ${AKTIV}[data-kerbe] > .c15-antragsglas__rand { display: block; position: absolute; z-index: 1; top: var(--c15-y);
      right: ${KERBE.mitte - RING / 2}px; width: ${RING}px; height: ${RING}px; margin-top: ${-RING / 2}px; box-sizing: border-box; border-radius: 50%;
      border: var(--c15-kantenbreite) solid var(--c15-licht); box-shadow: none;
      clip-path: inset(-2px ${RING / 2 - KERBE.mitte}px -2px -2px); pointer-events: none; }
    ${AKTIV}[data-kerbe] > .c15-antragsglas__pfeil { display: grid; place-items: center; position: absolute; z-index: 2; top: var(--c15-y);
      right: ${KERBE.mitte - KERBE.knopf / 2}px; width: ${KERBE.knopf}px; height: ${KERBE.knopf}px; margin-top: ${-KERBE.knopf / 2}px;
      box-sizing: border-box; border-radius: 50%; color: var(--c15-knopf); background: var(--c15-akzent-flaeche);
      border: var(--c15-kantenbreite) solid var(--c15-licht); box-shadow: var(--c15-kante); pointer-events: none; }
    ${AKTIV}[data-c15-gleitet] { transition: --c15-y ${KERBE.gleitenMs}ms cubic-bezier(.2, .8, .25, 1); }
  }
}
@media print { .c15-antragsglas > .c15-antragsglas__schatten, .c15-antragsglas > .c15-antragsglas__flaeche,
  .c15-antragsglas > .c15-antragsglas__rand, .c15-antragsglas > .c15-antragsglas__pfeil { display: none !important; } }
`;

const nutzeLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Fläche der Antragsliste. children: die Karte der Liste (Card), darin ein scrollender Bereich mit data-c15-liste (oder `liste` als
 * Ref) und Zeilen mit className "c15-antrag" und data-c15-aktuell="ja" an der ausgewählten Zeile.
 * aktiv: Kennung der ausgewählten Zeile (Wechsel lässt die Aussparung wandern und holt die Zeile in die Liste).
 * Rechts neben dem Baustein (nächstes Geschwister) steht die Detailspalte, auf die der Pfeil zeigt.
 */
export function Antragsglas({ liste, aktiv, children }) {
  const wurzel = useRef(null);
  const steuerung = useRef(null);
  const letzte = useRef(undefined);

  nutzeLayoutEffect(() => {
    const w = wurzel.current;
    const l = (liste && liste.current) || (w && w.querySelector("[data-c15-liste]"));
    if (!w || !l) return undefined;
    const s = kerbeAnbinden({ wurzel: w, liste: l });
    steuerung.current = s;
    return () => { s.trennen(); steuerung.current = null; letzte.current = undefined; };
  }, [liste]);

  /* Nach jeder Darstellung: Lage neu lesen. Wechselt die Auswahl, wandert die Aussparung (und die Zeile wird in die Liste geholt). */
  nutzeLayoutEffect(() => {
    const s = steuerung.current;
    if (!s) return;
    const wechsel = letzte.current !== undefined && letzte.current !== aktiv;
    letzte.current = aktiv;
    s.messen({ gleiten: wechsel, nachfuehren: wechsel });
  });

  return (
    <div ref={wurzel} className="c15-antragsglas" style={{ minWidth: 0 }}>
      <style>{ANTRAGSGLAS_STIL}</style>
      <span aria-hidden="true" className="c15-antragsglas__schatten" />
      <span aria-hidden="true" className="c15-glas c15-antragsglas__flaeche" data-c15-reflex={reflexNr("antraege")} />
      {children}
      <span aria-hidden="true" className="c15-antragsglas__rand" />
      <span aria-hidden="true" className="c15-antragsglas__pfeil">
        <CentricIcon name="arrow-right" size={22} strokeWidth={1.7} />
      </span>
    </div>
  );
}
