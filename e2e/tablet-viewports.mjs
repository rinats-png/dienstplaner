/* TABLET-17: Kanonische 14-Viewport-Matrix (§ 14), Orientierungen, Breakpoint-Grenzen und
   Abnahmekatalog TEST T01–T18 für die Playwright-Tablet-Abnahmesuite.

   Wichtige Evidenztrennung (gilt für alle abgeleiteten Prüfberichte):
   - Viewportprüfung:    Browserfenster auf w×h gesetzt (Layout, Reflow, Umbruchpunkte).
   - Browser-Emulation:  Chromium mit hasTouch/isMobile/setOffline (keine echte Safari/iOS-Engine).
   - Physisches Echtgerät: Reales iPad/Android-Tablet (OS-Split-Screen, Tastatur, Gesten, GPU/RAM).
   Viewportprüfung ≠ Browser-Emulation ≠ physisches Echtgerät. */

import { UMBRUCH, ZIEL_MINDEST } from "../src/ui/geraete.js";

/** Verbindliche Trennung der Prüfevidenz-Stufen. */
export const EVIDENZ_STUFE = Object.freeze({
  VIEWPORT: "viewport-pruefung",
  EMULATION: "browser-emulation",
  ECHTGERAET: "physisches-echtgeraet",
});

export const EVIDENZ_HINWEIS =
  "Viewportprüfung (Desktop-Chromium) ≠ Browser-Emulation (hasTouch/Offline) ≠ physisches Echtgerät (iOS/Android-Hardware, OS-Split-Screen, Ergonomie).";

/** Vollständige 14-Viewport-Matrix (§ 14) im Hochformat (Breite × Höhe in CSS-px). */
export const TABLET_VIEWPORTS_14 = Object.freeze([
  Object.freeze({ id: "600x960", w: 600, h: 960, klasse: "kompakt-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "720x1280", w: 720, h: 1280, klasse: "kompakt-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "744x1133", w: 744, h: 1133, klasse: "ipad-mini", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "768x1024", w: 768, h: 1024, klasse: "standard-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "800x1280", w: 800, h: 1280, klasse: "android-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "810x1080", w: 810, h: 1080, klasse: "ipad-10-2", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "820x1180", w: 820, h: 1180, klasse: "ipad-air", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "834x1194", w: 834, h: 1194, klasse: "ipad-pro-11", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "834x1210", w: 834, h: 1210, klasse: "ipad-pro-11-m4", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "900x1440", w: 900, h: 1440, klasse: "gross-android", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "960x1536", w: 960, h: 1536, klasse: "gross-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "1024x1366", w: 1024, h: 1366, klasse: "ipad-pro-12-9", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "1032x1376", w: 1032, h: 1376, klasse: "ipad-pro-13-m4", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "1200x1800", w: 1200, h: 1800, klasse: "xl-tablet", orientierung: "hoch", hasTouch: true }),
]);

/** Dreht einen Viewport um 90° (Hochformat ↔ Querformat). */
export function orientierungDrehen(vp) {
  const orientierung = vp.w <= vp.h ? "quer" : "hoch";
  return Object.freeze({
    id: `${vp.h}x${vp.w}`,
    w: vp.h,
    h: vp.w,
    klasse: vp.klasse,
    orientierung,
    hasTouch: vp.hasTouch ?? true,
  });
}

/** Alle 14 Basis-Viewports im Querformat (90° gedreht). */
export const TABLET_VIEWPORTS_QUER_14 = Object.freeze(TABLET_VIEWPORTS_14.map(orientierungDrehen));

/** Alle 28 Orientierungen (14 Hochformat + 14 Querformat). */
export const TABLET_VIEWPORTS_HOCH_UND_QUER = Object.freeze([
  ...TABLET_VIEWPORTS_14,
  ...TABLET_VIEWPORTS_QUER_14,
]);

/** Kritische Breakpoint-Grenzen rund um die App-Umbruchpunkte (src/ui/geraete.js). */
export const TABLET_BREAKPOINT_GRENZEN = Object.freeze([
  Object.freeze({ id: "telefon-minus-1", w: UMBRUCH.telefon - 1, h: 900, umbruch: "telefon", seite: "unter", hasTouch: true }),
  Object.freeze({ id: "telefon-exakt", w: UMBRUCH.telefon, h: 900, umbruch: "telefon", seite: "exakt", hasTouch: true }),
  Object.freeze({ id: "telefon-plus-1", w: UMBRUCH.telefon + 1, h: 900, umbruch: "telefon", seite: "ueber", hasTouch: true }),
  Object.freeze({ id: "schmal-minus-1", w: UMBRUCH.schmal - 1, h: 1180, umbruch: "schmal", seite: "unter", hasTouch: true }),
  Object.freeze({ id: "schmal-exakt", w: UMBRUCH.schmal, h: 1180, umbruch: "schmal", seite: "exakt", hasTouch: true }),
  Object.freeze({ id: "schmal-plus-1", w: UMBRUCH.schmal + 1, h: 1180, umbruch: "schmal", seite: "ueber", hasTouch: true }),
  Object.freeze({ id: "seitenleiste-minus-1", w: UMBRUCH.seitenleiste - 1, h: 768, umbruch: "seitenleiste", seite: "unter", hasTouch: true }),
  Object.freeze({ id: "seitenleiste-exakt", w: UMBRUCH.seitenleiste, h: 768, umbruch: "seitenleiste", seite: "exakt", hasTouch: true }),
  Object.freeze({ id: "seitenleiste-plus-1", w: UMBRUCH.seitenleiste + 1, h: 768, umbruch: "seitenleiste", seite: "ueber", hasTouch: true }),
]);

/** Typische Tablet-Split-Screen-/Slide-Over-Breiten (nur Viewport-Simulation, kein OS-Multitasking). */
export const TABLET_SPLIT_VIEWPORTS = Object.freeze([
  Object.freeze({ id: "split-slideover-375x812", w: 375, h: 812, klasse: "slide-over", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "split-50-50-ipad-507x1024", w: 507, h: 1024, klasse: "split-50-50", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "split-2-3-ipad-678x1024", w: 678, h: 1024, klasse: "split-2-3", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "split-1-2-pro-683x1024", w: 683, h: 1024, klasse: "split-pro-50", orientierung: "hoch", hasTouch: true }),
]);

/** 3 Kern-Viewports für den schnellen Smoke-Lauf (deckt schmal, seitenleiste-exakt und Desktop-Kopfnavigation ab). */
export const TABLET_SMOKE_VIEWPORTS = Object.freeze([
  Object.freeze({ id: "768x1024", w: 768, h: 1024, klasse: "standard-tablet", orientierung: "hoch", hasTouch: true }),
  Object.freeze({ id: "1024x768", w: 1024, h: 768, klasse: "standard-tablet", orientierung: "quer", hasTouch: true }),
  Object.freeze({ id: "1194x834", w: 1194, h: 834, klasse: "ipad-pro-11", orientierung: "quer", hasTouch: true }),
]);

/** Katalog der Tablet-Abnahmetests TEST T01–T18. */
export const TABLET_TESTKATALOG = Object.freeze([
  { id: "T01", titel: "Einrichtung", rolle: "leitung", ansicht: "Einrichtung", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T02", titel: "Import 200 MA", rolle: "leitung", ansicht: "Einrichtung", evidenz: EVIDENZ_STUFE.EMULATION, modus: "opt-in", env: "E2E_TABLET_IMPORT_200" },
  { id: "T03", titel: "Dienstmodell 75 MA", rolle: "leitung", ansicht: "Dienstarten", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T04", titel: "Autonome Planung", rolle: "leitung", ansicht: "Monatsplan", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T05", titel: "Manuell 200 MA", rolle: "leitung", ansicht: "Monatsplan", evidenz: EVIDENZ_STUFE.EMULATION, modus: "opt-in", env: "E2E_TABLET_MANUELL_200" },
  { id: "T06", titel: "Nachbesetzung", rolle: "planer", ansicht: "Offene Schichten", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T07", titel: "Personal", rolle: "leitung", ansicht: "Personal", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T08", titel: "Urlaub", rolle: "planer", ansicht: "Anträge", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T09", titel: "Tausch", rolle: "mitarbeiter", ansicht: "Tauschbörse", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T10", titel: "Zeiterfassung/Abschluss/Export", rolle: "leitung", ansicht: "Abrechnungsdaten", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T11", titel: "12 Module", rolle: "leitung", ansicht: "Betrieb", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T12", titel: "Betreiber", rolle: "betreiber", ansicht: "Mandanten", evidenz: EVIDENZ_STUFE.EMULATION, modus: "opt-in", env: "E2E_TABLET_BETREIBER" },
  { id: "T13", titel: "Orientierung", rolle: "leitung", ansicht: "Monatsplan", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv" },
  { id: "T14", titel: "Split-Screen", rolle: "leitung", ansicht: "Start", evidenz: EVIDENZ_STUFE.VIEWPORT, modus: "aktiv", echtgeraetNoetig: true },
  { id: "T15", titel: "Offline", rolle: "leitung", ansicht: "Start", evidenz: EVIDENZ_STUFE.EMULATION, modus: "aktiv", echtgeraetNoetig: true },
  { id: "T16", titel: "Mehrgeräte", rolle: "leitung", ansicht: "Start", evidenz: EVIDENZ_STUFE.EMULATION, modus: "aktiv", echtgeraetNoetig: true },
  { id: "T17", titel: "Ein-/Zweihand", rolle: "mitarbeiter", ansicht: "Mein Plan", evidenz: EVIDENZ_STUFE.EMULATION, modus: "aktiv", echtgeraetNoetig: true },
  { id: "T18", titel: "500/1.000 MA", rolle: "leitung", ansicht: "Monatsplan", evidenz: EVIDENZ_STUFE.EMULATION, modus: "opt-in", env: "E2E_TABLET_LAST", echtgeraetNoetig: true },
]);

/** Misst den horizontalen Dokument-Überlauf (in CSS-px; 1 px Rundungstoleranz). */
export async function ueberlaufMessen(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    ueberlaufX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  }));
}

/** Kurzmessung für sichtbare Bedienziele unter minPx (Standard: WCAG 2.5.8 = ZIEL_MINDEST). */
export async function zielgroessenKurzmessung(page, minPx = ZIEL_MINDEST) {
  return page.evaluate((grenze) => {
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"]';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const befunde = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0 || s.pointerEvents === "none") continue;
      if (el.closest("[inert], [aria-hidden='true']")) continue;
      if (s.display === "inline") continue;
      if (r.width < grenze - 0.5 || r.height < grenze - 0.5) {
        const name = (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 32);
        befunde.push(`${el.tagName.toLowerCase()} „${name}“ ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    return { anzahlUnterGrenze: befunde.length, beispiele: [...new Set(befunde)].slice(0, 12) };
  }, minPx);
}

/** Wählt die aktive Viewport-Liste aus der Umgebung (Smoke vs. Voll vs. Standard-14). */
export function aktiveMatrixAusUmgebung(env = process.env) {
  if (env.E2E_TABLET_SMOKE === "1") {
    return { modus: "smoke-3", liste: TABLET_SMOKE_VIEWPORTS };
  }
  if (env.E2E_TABLET_VOLL === "1") {
    return {
      modus: "voll-28-plus-grenzen",
      liste: [...TABLET_VIEWPORTS_HOCH_UND_QUER, ...TABLET_BREAKPOINT_GRENZEN],
    };
  }
  return { modus: "matrix-14-hoch", liste: TABLET_VIEWPORTS_14 };
}

export { UMBRUCH, ZIEL_MINDEST };
