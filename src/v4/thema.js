import { C } from "../farben.js";
import { v4AlsAltePalette, V4_FARBEN } from "./tokens.js";
import { v4Stil } from "./stil.js";

/* ==========================================================================
   V4 GLASS — THEMAWAHL

   Reihenfolge: Nutzereinstellung > Systemeinstellung (prefers-color-scheme)
   > heller Fallback. Die Nutzereinstellung ist die Wahl „hell", „dunkel"
   oder „auto" aus den Einstellungen; die Anwendung legt sie nach dem
   Anmelden pro Gerät ab (v4ThemaMerken), damit Anmeldung, Registrierung,
   Fehler- und Ladezustände davor dieselbe Wahl zeigen. „auto" und keine
   Wahl bedeuten: dem System folgen.
   ========================================================================== */

const SCHLUESSEL = "centric.thema";
const WAHL = ["hell", "dunkel", "auto"];

const GLAS_SCHLUESSEL = "centric.glas";
const GLAS_WAHL = ["dezent", "standard", "intensiv"];

/** Die gemerkte Glasintensität dieses Geräts, oder null. */
export function v4GlasGemerkt() {
  try {
    const w = localStorage.getItem(GLAS_SCHLUESSEL);
    return GLAS_WAHL.includes(w) ? w : null;
  } catch { return null; }
}

/** Die gewählte Glasintensität für dieses Gerät merken. Unbekanntes wird ignoriert. */
export function v4GlasMerken(wahl) {
  if (!GLAS_WAHL.includes(wahl)) return;
  try { localStorage.setItem(GLAS_SCHLUESSEL, wahl); } catch { /* privater Modus: ohne Merken */ }
}

/**
 * Reine Auflösung, ohne Browser: welche Glasintensität gilt?
 * @param {string|null|undefined} wahl
 * @returns {"dezent"|"standard"|"intensiv"}
 */
export function v4GlasAufloesen(wahl) {
  return GLAS_WAHL.includes(wahl) ? wahl : "standard";
}

/** Setzt data-c15-glas am Wurzelelement für „dezent“/„intensiv“, entfernt es für „standard“. */
export function v4GlasAnwenden(wahl) {
  const stufe = v4GlasAufloesen(wahl !== undefined ? wahl : v4GlasGemerkt());
  try {
    const wurzel = document.documentElement;
    if (stufe === "dezent" || stufe === "intensiv") wurzel.setAttribute("data-c15-glas", stufe);
    else wurzel.removeAttribute("data-c15-glas");
  } catch { /* ohne DOM */ }
  return stufe;
}

/** Die gemerkte Wahl dieses Geräts, oder null. */
export function v4ThemaGemerkt() {
  try {
    const w = localStorage.getItem(SCHLUESSEL);
    return WAHL.includes(w) ? w : null;
  } catch { return null; }
}

/** Die Wahl der angemeldeten Person für dieses Gerät merken. Unbekanntes wird ignoriert. */
export function v4ThemaMerken(wahl) {
  if (!WAHL.includes(wahl)) return;
  try { localStorage.setItem(SCHLUESSEL, wahl); } catch { /* privater Modus: ohne Merken */ }
}

function systemDunkel() {
  try { return !!window.matchMedia("(prefers-color-scheme: dark)").matches; }
  catch { return false; }
}

/**
 * Reine Auflösung, ohne Browser: welches Erscheinungsbild gilt?
 * @param {string|null|undefined} wahl  Nutzereinstellung (hell|dunkel|auto)
 * @param {boolean|null|undefined} systemIstDunkel  Systemeinstellung, falls bekannt
 * @returns {"hell"|"dunkel"}
 */
export function v4ThemaAufloesen(wahl, systemIstDunkel) {
  if (wahl === "hell") return "hell";
  if (wahl === "dunkel") return "dunkel";
  return systemIstDunkel === true ? "dunkel" : "hell";
}

/** Das für den Einstieg gültige Erscheinungsbild dieses Geräts. */
export const v4ThemaEinstieg = () => v4ThemaAufloesen(v4ThemaGemerkt(), systemDunkel());

/** Setzt theme-color-Metas ohne im Auto-Modus das Gegen-Schema zu überschreiben. */
export function v4ThemeColorMetasSetzen(dunkel, { folgtSystem = false } = {}) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    const media = String(meta.getAttribute("media") || "").toLowerCase();
    if (folgtSystem && media.includes("dark")) meta.setAttribute("content", V4_FARBEN.dunkel.bg);
    else if (folgtSystem && media.includes("light")) meta.setAttribute("content", V4_FARBEN.hell.bg);
    else meta.setAttribute("content", dunkel ? V4_FARBEN.dunkel.bg : V4_FARBEN.hell.bg);
  });
}

/**
 * Den Einstieg in dieses Erscheinungsbild setzen: Stil einhängen, Attribute am
 * Wurzelelement, Grundfarbe, theme-color, und die gemeinsame Palette C auf V4
 * umstellen (die Einstiegsseiten lesen C beim Zeichnen).
 */
export function v4EinstiegAnwenden() {
  const thema = v4ThemaEinstieg();
  Object.assign(C, v4AlsAltePalette(thema));
  try {
    const wurzel = document.documentElement;
    if (!document.getElementById("v4-stil")) {
      const s = document.createElement("style");
      s.id = "v4-stil";
      s.textContent = v4Stil();
      document.head.appendChild(s);
    }
    wurzel.setAttribute("data-v4-aktiv", "");
    wurzel.setAttribute("data-v4-thema", thema);
    v4GlasAnwenden();
    wurzel.style.colorScheme = thema === "dunkel" ? "dark" : "light";
    document.body.style.backgroundColor = V4_FARBEN[thema].bg;
    document.body.style.backgroundImage = "";
    document.body.style.margin = "0";
    const gemerkt = v4ThemaGemerkt();
    v4ThemeColorMetasSetzen(thema === "dunkel", { folgtSystem: gemerkt === null || gemerkt === "auto" });
  } catch { /* ohne DOM: nur die Palette */ }
  return thema;
}

/** Den Einstieg verlassen: Markierung weg, damit die Anwendung ihr eigenes Thema setzt. */
export function v4EinstiegVerlassen() {
  try {
    const wurzel = document.documentElement;
    wurzel.removeAttribute("data-v4-aktiv");
    wurzel.removeAttribute("data-v4-thema");
  } catch { /* egal */ }
}

/** Auf Umstellung des Systemthemas hören (nur sinnvoll ohne feste Wahl). Gibt die Abmeldefunktion zurück. */
export function v4SystemthemaBeobachten(beiAenderung) {
  try {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", beiAenderung);
    return () => mq.removeEventListener("change", beiAenderung);
  } catch { return () => {}; }
}
