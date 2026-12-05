/* ==========================================================================
   FRIST JE EINTRAGSART DES MODULPROTOKOLLS (W206, A-8, FN-32) — nur Modell und Vorgabe, OHNE Löschwirkung

   FN-32 (Betreiberentscheidung Abschluss 03.12., vorläufig): personenbezogene Modulprotokolle 24 Monate ab Erfassung;
   nicht personenbezogene Einführungs-, Freigabe- und Mitbestimmungsnachweise für die Nutzungsdauer plus 24 Monate
   (Vorschlag); je Eintragsart. Hier steht nur das Modell:
     anker  "erfassung"     Frist ab dem Zeitpunkt des Eintrags (`am`);
            "nutzungsende"  Frist ab dem Ende der Nutzung — Modul zuletzt ausgeschaltet bzw. Regelwert zuletzt entfernt;
                            solange die Nutzung läuft, gibt es kein Fristende;
            "dauerhaft"     Vermerke des Bereichsprotokolls (A4), nie fristfällig.
   Die Regel ist VORLÄUFIG. Kein Lauf liest dieses Modul: Es löscht nichts und ändert nichts an
   modulprotokollFaellig (branchenmodule.mjs, eine Frist für alle Einträge). Die Übernahme in den Löschlauf kommt erst
   nach fachlicher und rechtlicher Bestätigung der Fristen. Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART } from "./branchenmodule.mjs";

export const EINTRAGSFRISTEN_REGEL = Object.freeze({ regelId: "AUFB-EINTRAGSART-01", pruefstatus: "vorlaeufig",
  quelle: "Art. 5 Abs. 1 lit. e und Abs. 2 DSGVO; § 87 Abs. 1 Nr. 6 BetrVG (Nachweis der Einführung)",
  fundstelle: "FN-32, Vorschlag je Eintragsart", stand: "Entwurfswert, zu bestätigen" });

const frist = (anker, monate, personenbezogen) => Object.freeze({ anker, monate, personenbezogen });
const NACHWEIS = frist("nutzungsende", 24, false);
/** Vorgabe je Eintragsart. Eine Art ohne Eintrag hat keine Regel: Sie bleibt. */
export const EINTRAGSFRISTEN = Object.freeze({
  [BEREICH_PROTOKOLL_ART]: frist("erfassung", 24, true),
  eingeschaltet: NACHWEIS, ausgeschaltet: NACHWEIS, mitbestimmung: NACHWEIS, parameter: NACHWEIS,
  regelwert: NACHWEIS, "regelwert-entfernt": NACHWEIS,
  [BEREICH_ARCHIV_ART]: frist("dauerhaft", null, false),
  [BEREICH_LUECKE_ART]: frist("dauerhaft", null, false),
});

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tag = (am) => {
  const t = typeof am === "string" ? am.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) ? t : null;
};
/** Tag + Monate, am Monatsende gekürzt (29.02. + 24 Monate → 28.02.). */
function plusMonate(t, monate) {
  const [j, mo, d] = t.split("-").map(Number);
  const gesamt = j * 12 + (mo - 1) + monate;
  const jahr = Math.floor(gesamt / 12), monat = gesamt - jahr * 12 + 1;
  const letzter = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}-${String(Math.min(d, letzter)).padStart(2, "0")}`;
}

/** Ende der Nutzung, auf das sich ein Nachweis bezieht (JJJJ-MM-TT), oder null, solange sie läuft bzw. unbekannt ist.
 *  Modul: letzter Schalterereignis „ausgeschaltet“. Regelwert: letztes Ereignis „regelwert-entfernt“.
 *  @param {any[]} liste Modulprotokoll @param {any} x Eintrag */
export function nutzungsende(liste, x) {
  if (!objekt(x) || !Array.isArray(liste)) return null;
  if (x.regelId !== undefined && (x.art === "regelwert" || x.art === "regelwert-entfernt")) {
    const letzte = liste.filter((e) => objekt(e) && String(e.regelId) === String(x.regelId)
      && (e.art === "regelwert" || e.art === "regelwert-entfernt")).at(-1);
    return letzte && letzte.art === "regelwert-entfernt" ? tag(letzte.am) : null;
  }
  if (x.modul === undefined) return null;
  const letzte = liste.filter((e) => objekt(e) && String(e.modul) === String(x.modul)
    && (e.art === "eingeschaltet" || e.art === "ausgeschaltet")).at(-1);
  return letzte && letzte.art === "ausgeschaltet" ? tag(letzte.am) : null;
}

/** Fristende eines Eintrags nach dem Modell, oder null ohne Regel für die Art. `ab`/`ende` null: Nutzung läuft,
 *  Zeitpunkt unlesbar oder dauerhaft. @param {any[]} liste @param {any} x */
export function eintragFristende(liste, x) {
  if (!objekt(x) || typeof x.art !== "string" || !Object.prototype.hasOwnProperty.call(EINTRAGSFRISTEN, x.art)) return null;
  const f = EINTRAGSFRISTEN[/** @type {keyof typeof EINTRAGSFRISTEN} */ (x.art)];
  const ab = f.anker === "erfassung" ? tag(x.am) : f.anker === "nutzungsende" ? nutzungsende(liste, x) : null;
  return { art: x.art, anker: f.anker, ab, ende: ab && f.monate ? plusMonate(ab, f.monate) : null, regelId: EINTRAGSFRISTEN_REGEL.regelId };
}
