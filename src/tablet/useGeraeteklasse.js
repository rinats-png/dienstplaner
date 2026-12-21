/**
 * Adaptive Geräte-, Orientierungs-, Eingabe- und Safe-Area-Erkennung für die Tablet-Shell.
 *
 * Grundsatz: keine reine User-Agent-Erkennung. Ausgewertet werden ausschließlich
 * Media-Queries, Container-Breite (ResizeObserver), Pointer-/Hover-Fähigkeiten,
 * Safe-Area-CSS-Insets und `visualViewport` (für virtuelle Tastaturen).
 *
 * Zustandserhalt: Navigations- und Ansichts-Zustände (z. B. ausgeklappte
 * Beschriftungen, aktiver Bereich, Scrollposition) bleiben bei Orientierungs-,
 * Split-Screen- und Tastaturwechseln stabil und können optional über `sessionStorage`
 * unter einem eigenen Schlüssel gesichert werden.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** Verbindliche Viewport-Grenzen passend zur Matrix 600×960 … 1200×1800 (Hoch-/Querformat). */
export const TABLET_GRENZEN = Object.freeze({
  telefonMax: 599,
  querTelefonHoeheMax: 500,
  tabletKompaktMin: 600,
  tabletKompaktMax: 833,
  tabletMin: 834,
  tabletMax: 1199,
  desktopMin: 1200,
  querTabletBreiteMax: 1376,
  tastaturDeltaPx: 140,
  splitAnteilSchwelle: 0.82,
});

/** Gültige Glasintensitäten der Materialbasis. */
export const GLAS_INTENSITAETEN = Object.freeze(["dezent", "standard", "intensiv"]);

const STANDARD_SAFE_AREA = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

const STANDARD_ZUSTAND = Object.freeze({
  breite: 1024,
  hoehe: 768,
  containerBreite: 1024,
  klasse: "tablet",
  orientierung: "querformat",
  layoutModus: "rail",
  istTablet: true,
  splitScreen: false,
  pointer: "grob",
  hover: false,
  anyHover: false,
  tastaturOffen: false,
  safeArea: STANDARD_SAFE_AREA,
  reduzierteTransparenz: false,
  reduzierteBewegung: false,
  erhoehterKontrast: false,
  forcedColors: false,
});

function match(abfrage) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia(abfrage).matches;
  } catch {
    /* Ältere Browser ohne Unterstützung für einzelne Media-Features */
    return false;
  }
}

function parsePx(wert) {
  const n = Number.parseFloat(wert);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function leseSafeArea() {
  if (typeof window === "undefined" || typeof document === "undefined") return STANDARD_SAFE_AREA;
  const stil = window.getComputedStyle(document.documentElement);
  return {
    top: parsePx(stil.getPropertyValue("--tc-safe-top")),
    right: parsePx(stil.getPropertyValue("--tc-safe-right")),
    bottom: parsePx(stil.getPropertyValue("--tc-safe-bottom")),
    left: parsePx(stil.getPropertyValue("--tc-safe-left")),
  };
}

/**
 * Reine Klassifizierungsfunktion (auch ohne DOM/React testbar).
 * @param {{ breite: number, hoehe: number, containerBreite?: number, basisHoehe?: number, screenBreite?: number, coarse?: boolean, fine?: boolean, anyCoarse?: boolean, anyFine?: boolean, hover?: boolean, anyHover?: boolean }} eingabe
 */
export function bestimmeGeraeteklasse(eingabe) {
  const breite = Number.isFinite(eingabe.breite) ? Math.max(0, Math.round(eingabe.breite)) : 1024;
  const hoehe = Number.isFinite(eingabe.hoehe) ? Math.max(0, Math.round(eingabe.hoehe)) : 768;
  const containerBreite = Number.isFinite(eingabe.containerBreite) && eingabe.containerBreite > 0
    ? Math.round(eingabe.containerBreite)
    : breite;
  const orientierungsHoehe = Number.isFinite(eingabe.basisHoehe) && eingabe.basisHoehe > 0
    ? Math.round(eingabe.basisHoehe)
    : hoehe;
  const orientierung = containerBreite > orientierungsHoehe ? "querformat" : "hochformat";

  const istQuerTelefon = orientierung === "querformat"
    && hoehe <= TABLET_GRENZEN.querTelefonHoeheMax
    && containerBreite <= TABLET_GRENZEN.tabletMax;

  let klasse = "desktop";
  if (containerBreite <= TABLET_GRENZEN.telefonMax || istQuerTelefon) klasse = "telefon";
  else if (containerBreite <= TABLET_GRENZEN.tabletKompaktMax) klasse = "tablet-kompakt";
  else if (containerBreite <= TABLET_GRENZEN.tabletMax) klasse = "tablet";

  const pointer = (eingabe.anyCoarse && eingabe.anyFine)
    ? "gemischt"
    : eingabe.coarse
      ? "grob"
      : eingabe.fine
        ? "fein"
        : "unbekannt";

  const screenBreite = Number.isFinite(eingabe.screenBreite) && eingabe.screenBreite > 0
    ? eingabe.screenBreite
    : breite;
  const splitScreen = klasse !== "telefon"
    && screenBreite >= TABLET_GRENZEN.tabletMin
    && containerBreite < screenBreite * TABLET_GRENZEN.splitAnteilSchwelle
    && containerBreite >= 320;

  const istTablet = klasse !== "telefon" && (
    klasse === "tablet-kompakt"
    || klasse === "tablet"
    || (containerBreite <= TABLET_GRENZEN.querTabletBreiteMax && (eingabe.coarse || eingabe.anyCoarse || splitScreen))
  );

  /**
   * Layout-Modus für die gemeinsame Shell:
   * - "rail": schwebende vertikale Glas-Seitenleiste im Querformat mit ausreichend Breite
   * - "kompakt": schmale/einblendbare Navigation im Hochformat, Split-Screen oder Telefon
   */
  const layoutModus = klasse !== "telefon" && (
    (orientierung === "querformat" && containerBreite >= 840 && !splitScreen)
    || containerBreite >= TABLET_GRENZEN.desktopMin
  )
    ? "rail"
    : "kompakt";

  return {
    breite,
    hoehe,
    containerBreite,
    klasse,
    orientierung,
    layoutModus,
    istTablet,
    splitScreen,
    pointer,
    hover: Boolean(eingabe.hover),
    anyHover: Boolean(eingabe.anyHover),
  };
}

const NICHT_TASTATUR_INPUT_TYPEN = new Set([
  "button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit",
]);

function istEingabeFokussiert() {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable === true) return true;
  if (tag !== "INPUT") return false;
  const typ = String(el.getAttribute?.("type") ?? el.type ?? "text").toLowerCase();
  return !NICHT_TASTATUR_INPUT_TYPEN.has(typ);
}

function messeZustand(containerEl, basisHoeheRef) {
  if (typeof window === "undefined") return STANDARD_ZUSTAND;
  const breite = window.innerWidth || 1024;
  const hoehe = window.innerHeight || 768;
  const containerBreite = containerEl && typeof containerEl.getBoundingClientRect === "function"
    ? (containerEl.getBoundingClientRect().width || breite)
    : breite;

  const screenBreite = typeof window.screen?.width === "number" ? window.screen.width : breite;
  const coarse = match("(pointer: coarse)");
  const fine = match("(pointer: fine)");
  const anyCoarse = match("(any-pointer: coarse)");
  const anyFine = match("(any-pointer: fine)");
  const hover = match("(hover: hover)");
  const anyHover = match("(any-hover: hover)");

  // Virtuelle Tastatur über visualViewport erkennen (auch bei interactive-widget=resizes-content),
  // konsistent nach containerBreite gruppiert; ohne Eingabefokus senkt eine Verkleinerung maxHoehe wieder ab.
  const vv = window.visualViewport;
  const eingabeFokussiert = istEingabeFokussiert();
  let tastaturOffen = false;
  /** @type {number | undefined} */
  let basisHoehe = undefined;

  if (vv && typeof vv.height === "number" && Number.isFinite(vv.height)) {
    const breitenSchluessel = Math.round(containerBreite / 50);
    const aktuellHoehe = Math.max(hoehe, vv.height);
    if (!basisHoeheRef.current || basisHoeheRef.current.schluessel !== breitenSchluessel) {
      basisHoeheRef.current = { schluessel: breitenSchluessel, maxHoehe: aktuellHoehe };
    } else if (aktuellHoehe > basisHoeheRef.current.maxHoehe || !eingabeFokussiert) {
      basisHoeheRef.current.maxHoehe = aktuellHoehe;
    }
    const delta = basisHoeheRef.current.maxHoehe - vv.height;
    tastaturOffen = delta >= TABLET_GRENZEN.tastaturDeltaPx && eingabeFokussiert;
    if (tastaturOffen && basisHoeheRef.current.maxHoehe > hoehe) {
      basisHoehe = basisHoeheRef.current.maxHoehe;
    }
  } else {
    basisHoeheRef.current = null;
  }

  const basis = bestimmeGeraeteklasse({
    breite,
    hoehe,
    containerBreite,
    basisHoehe,
    screenBreite,
    coarse,
    fine,
    anyCoarse,
    anyFine,
    hover,
    anyHover,
  });

  return {
    ...basis,
    tastaturOffen,
    safeArea: leseSafeArea(),
    reduzierteTransparenz: match("(prefers-reduced-transparency: reduce)"),
    reduzierteBewegung: match("(prefers-reduced-motion: reduce)"),
    erhoehterKontrast: match("(prefers-contrast: more)"),
    forcedColors: match("(forced-colors: active)"),
  };
}

function leseSpeicher(schluessel, fallback) {
  if (!schluessel || typeof window === "undefined") return fallback;
  try {
    const roh = window.sessionStorage.getItem(schluessel);
    if (!roh) return fallback;
    const geparst = JSON.parse(roh);
    return geparst && typeof geparst === "object" ? { ...fallback, ...geparst } : fallback;
  } catch {
    /* sessionStorage kann in privaten Kontexten gesperrt sein */
    return fallback;
  }
}

function schreibeSpeicher(schluessel, wert) {
  if (!schluessel || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(schluessel, JSON.stringify(wert));
  } catch {
    /* Speicherlimit oder privater Modus: Zustand bleibt im Arbeitsspeicher erhalten */
  }
}

const MEDIA_ABFRAGEN = [
  "(orientation: landscape)",
  "(pointer: coarse)",
  "(pointer: fine)",
  "(any-pointer: coarse)",
  "(any-pointer: fine)",
  "(hover: hover)",
  "(any-hover: hover)",
  "(prefers-reduced-transparency: reduce)",
  "(prefers-reduced-motion: reduce)",
  "(prefers-contrast: more)",
  "(forced-colors: active)",
];

/**
 * Hook für adaptive Tablet-Shells.
 * @param {{ containerRef?: { current: HTMLElement | null }, zustandSchluessel?: string, initialShellZustand?: Record<string, any> }} [optionen]
 */
export function useGeraeteklasse(optionen = {}) {
  const { containerRef, zustandSchluessel = "", initialShellZustand = {} } = optionen;
  const basisHoeheRef = useRef(null);
  const [zustand, setZustand] = useState(() => messeZustand(containerRef?.current || null, basisHoeheRef));

  // Persistenter UI-Zustand (überlebt Orientierungs-, Split-Screen- und Tastaturwechsel).
  const initialRef = useRef(initialShellZustand);
  const [shellZustand, setShellZustandIntern] = useState(() =>
    leseSpeicher(zustandSchluessel, initialRef.current)
  );

  const aktualisiereShellZustand = useCallback((aenderung) => {
    setShellZustandIntern((vorher) => {
      const neu = typeof aenderung === "function" ? aenderung(vorher) : { ...vorher, ...aenderung };
      schreibeSpeicher(zustandSchluessel, neu);
      return neu;
    });
  }, [zustandSchluessel]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    let rafId = 0;
    const aktualisieren = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setZustand((alt) => {
          const neu = messeZustand(containerRef?.current || null, basisHoeheRef);
          if (
            alt.breite === neu.breite
            && alt.hoehe === neu.hoehe
            && alt.containerBreite === neu.containerBreite
            && alt.klasse === neu.klasse
            && alt.orientierung === neu.orientierung
            && alt.layoutModus === neu.layoutModus
            && alt.istTablet === neu.istTablet
            && alt.splitScreen === neu.splitScreen
            && alt.pointer === neu.pointer
            && alt.hover === neu.hover
            && alt.anyHover === neu.anyHover
            && alt.tastaturOffen === neu.tastaturOffen
            && alt.reduzierteTransparenz === neu.reduzierteTransparenz
            && alt.reduzierteBewegung === neu.reduzierteBewegung
            && alt.erhoehterKontrast === neu.erhoehterKontrast
            && alt.forcedColors === neu.forcedColors
            && alt.safeArea.top === neu.safeArea.top
            && alt.safeArea.right === neu.safeArea.right
            && alt.safeArea.bottom === neu.safeArea.bottom
            && alt.safeArea.left === neu.safeArea.left
          ) {
            return alt;
          }
          return neu;
        });
      });
    };

    aktualisieren();
    window.addEventListener("resize", aktualisieren, { passive: true });
    window.addEventListener("orientationchange", aktualisieren, { passive: true });
    window.addEventListener("focusin", aktualisieren, { passive: true });
    window.addEventListener("focusout", aktualisieren, { passive: true });

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener("resize", aktualisieren, { passive: true });
      vv.addEventListener("scroll", aktualisieren, { passive: true });
    }

    const listen = [];
    if (typeof window.matchMedia === "function") {
      for (const abfrage of MEDIA_ABFRAGEN) {
        try {
          const mql = window.matchMedia(abfrage);
          if (typeof mql.addEventListener === "function") {
            mql.addEventListener("change", aktualisieren);
            listen.push(mql);
          }
        } catch {
          /* Nicht unterstützte Media-Query überspringen */
        }
      }
    }

    let beobachter = null;
    const el = containerRef?.current;
    if (el && typeof ResizeObserver !== "undefined") {
      beobachter = new ResizeObserver(aktualisieren);
      beobachter.observe(el);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", aktualisieren);
      window.removeEventListener("orientationchange", aktualisieren);
      window.removeEventListener("focusin", aktualisieren);
      window.removeEventListener("focusout", aktualisieren);
      if (vv) {
        vv.removeEventListener("resize", aktualisieren);
        vv.removeEventListener("scroll", aktualisieren);
      }
      for (const mql of listen) {
        if (typeof mql.removeEventListener === "function") mql.removeEventListener("change", aktualisieren);
      }
      if (beobachter) beobachter.disconnect();
    };
  }, [containerRef]);

  const dataAttribute = useMemo(() => ({
    "data-geraet": zustand.klasse,
    "data-orientierung": zustand.orientierung,
    "data-layout": zustand.layoutModus,
    "data-pointer": zustand.pointer,
    "data-split": zustand.splitScreen ? "ja" : "nein",
    "data-tastatur": zustand.tastaturOffen ? "offen" : "zu",
  }), [zustand]);

  return {
    ...zustand,
    dataAttribute,
    shellZustand,
    setShellZustand: aktualisiereShellZustand,
  };
}

export default useGeraeteklasse;
