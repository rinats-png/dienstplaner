/* ==========================================================================
   PROD-18: Demo-Auswahl, klare deutsche Fehlermeldungen & sauberes Abmelden

   Reine Hilfsfunktionen fuer den Einstieg (src/main.jsx), Abmelden
   (src/app/abmelden.js) und Sitzungsende (src/app/sitzungsende.js):
   - Kanonische Gruppierung aller 8 Live-Demos (5 demo-klinik + 3 demo-schau)
     in fester Reihenfolge: Klinik, Pflege, Produktion, Sicherheitsdienst.
   - Tastaturnavigation (Pfeiltasten, Pos1, Ende) ueber die Demo-Karten.
   - Verstaendliche deutsche Fehlermeldungen (nie rohe Statuscodes, JSON
     oder englische Browserfehler).
   - Synchrones Raeumen von Sitzungsresten und Ansicht vor dem Neuladen,
     damit nach dem Abmelden keine Altdaten aufblitzen.
   ========================================================================== */

import { ANMELDEWEG_SCHLUESSEL } from "./konto-api.js";

export const DEMO_GRUPPEN_REIHENFOLGE = Object.freeze([
  "Klinik",
  "Pflege",
  "Produktion",
  "Sicherheitsdienst",
]);

export const DEMO_ROLLEN_REIHENFOLGE = Object.freeze([
  "leitung",
  "planer",
  "subplaner",
  "mitarbeiter",
  "betriebsrat",
  "kunde",
]);

const STANDARDFEHLER = "Das hat leider nicht geklappt. Bitte versuche es erneut.";
const NETZFEHLER = "Keine Verbindung zum Server. Bitte prüfe deine Verbindung und versuche es erneut.";
const SITZUNGSFEHLER = "Deine Sitzung ist beendet. Bitte melde dich erneut an.";

const gruppenRang = (gruppe) => {
  if (gruppe === "Weitere") return 1000;
  const i = DEMO_GRUPPEN_REIHENFOLGE.indexOf(gruppe);
  return i >= 0 ? i : 500;
};

const rollenRang = (rolle) => {
  const i = DEMO_ROLLEN_REIHENFOLGE.indexOf(rolle);
  return i >= 0 ? i : 99;
};

/**
 * Gruppiert und sortiert Demozugaenge deterministisch fuer die Startseite.
 * @param {Array<Record<string, any>> | null | undefined} demos
 * @returns {Array<[string, Array<Record<string, any>>]>}
 */
export function demosGruppieren(demos) {
  if (!Array.isArray(demos) || demos.length === 0) return [];
  /** @type {Map<string, Array<Record<string, any>>>} */
  const map = new Map();
  for (const d of demos) {
    if (!d || typeof d !== "object") continue;
    const g = typeof d.gruppe === "string" && d.gruppe.trim() ? d.gruppe.trim() : "Weitere";
    const liste = map.get(g) || [];
    liste.push(d);
    map.set(g, liste);
  }
  return [...map.entries()]
    .sort(([a], [b]) => gruppenRang(a) - gruppenRang(b))
    .map(([gruppe, liste]) => [
      gruppe,
      [...liste].sort((a, b) => (
        (rollenRang(a.rolle) - rollenRang(b.rolle))
        || String(a.name || "").localeCompare(String(b.name || ""), "de")
        || String(a.id || "").localeCompare(String(b.id || ""), "de")
      )),
    ]);
}

/**
 * Tastaturnavigation (ArrowDown/ArrowRight/ArrowUp/ArrowLeft/Home/End)
 * zwischen allen aktivierten Demo-Karten auf der Einstiegsseite.
 * @param {KeyboardEvent | { key: string, currentTarget: any, preventDefault: () => void }} e
 */
export function demoKartenTastatur(e) {
  if (!e || !e.currentTarget) return;
  const taste = e.key;
  if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(taste)) return;
  const wurzel = typeof e.currentTarget.closest === "function"
    ? (e.currentTarget.closest("main") || e.currentTarget.parentElement)
    : null;
  if (!wurzel || typeof wurzel.querySelectorAll !== "function") return;
  const karten = [...wurzel.querySelectorAll("button[data-demo-id]:not(:disabled)")];
  if (karten.length < 2) return;
  const idx = karten.indexOf(e.currentTarget);
  if (idx < 0) return;
  let ziel = idx;
  if (taste === "ArrowDown" || taste === "ArrowRight") ziel = (idx + 1) % karten.length;
  else if (taste === "ArrowUp" || taste === "ArrowLeft") ziel = (idx - 1 + karten.length) % karten.length;
  else if (taste === "Home") ziel = 0;
  else if (taste === "End") ziel = karten.length - 1;
  if (ziel === idx) return;
  e.preventDefault();
  if (typeof karten[ziel].focus === "function") karten[ziel].focus();
}

/**
 * Stellt sicher, dass Nutzermeldungen im Einstieg/Login immer klares Deutsch
 * sind — niemals rohe HTTP-Codes, JSON-Fragmente, SyntaxError oder englische
 * Browser-Netzwerkfehler.
 * @param {unknown} fehler
 * @param {string} [vorgabe]
 * @returns {string}
 */
export function demoFehlerMeldung(fehler, vorgabe = STANDARDFEHLER) {
  const roh = typeof fehler === "string"
    ? fehler
    : (fehler && typeof fehler === "object" && typeof /** @type {any} */ (fehler).message === "string"
      ? /** @type {any} */ (fehler).message
      : "");
  const text = roh.trim();
  if (!text) return vorgabe;
  if (/^nicht[-_ ]angemeldet$/i.test(text)) return SITZUNGSFEHLER;
  if (/^(?:failed to fetch|load failed|networkerror|the internet connection appears to be offline|typeerror:)/i.test(text)) {
    return NETZFEHLER;
  }
  if (/^(?:unexpected token|syntaxerror:|json\.parse)/i.test(text)) return vorgabe;
  if (/^\s*[[{]/.test(text) && /[\]}]\s*$/.test(text)) return vorgabe;
  if (/^(?:http\s*)?(?:fehler\s*)?\d{3}$/i.test(text)) return vorgabe;
  if (/^[A-Z0-9_-]{3,}$/.test(text)) return vorgabe;
  return text;
}

/**
 * Entfernt sitzungsgebundene Reiter-Merker (Anmeldeweg, Sitzungsende) beim
 * bewussten Abmelden, damit die naechste Anmeldung sauber im Grundzustand startet.
 * @param {Storage | null} [ablage]
 */
export function sitzungsResteLeeren(ablage) {
  const speicher = ablage !== undefined
    ? ablage
    : (() => { try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; } })();
  if (!speicher) return;
  try {
    speicher.removeItem(ANMELDEWEG_SCHLUESSEL);
    speicher.removeItem("centric:sitzungsende");
    speicher.removeItem("centric:arbeitsbereich-wechsel");
  } catch { /* privater Modus */ }
}

/**
 * Blendet den Anwendungsbaum vor einem Neuladen nach Abmeldung oder
 * Sitzungsende synchron aus, damit keine Altdaten bis zum Neuladen sichtbar
 * bleiben.
 * @param {Document | null} [doc]
 */
export function ansichtVorNeuladenLeeren(doc) {
  const d = doc !== undefined ? doc : (typeof document === "undefined" ? null : document);
  if (!d || typeof d.getElementById !== "function") return;
  try {
    const wurzel = d.getElementById("root");
    if (wurzel) {
      wurzel.setAttribute("aria-busy", "true");
      wurzel.style.visibility = "hidden";
      wurzel.textContent = "";
    }
  } catch { /* egal */ }
}
