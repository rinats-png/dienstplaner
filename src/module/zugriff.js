/* ==========================================================================
   ZUGRIFF DER BRANCHENMODULE-OBERFLÄCHEN (WP-19, Rechte)

   Der Basiskontext, den kern.jsx den Moduloberflächen gibt. Alles hier ist
   fail-closed: Eine unbekannte Rolle, eine fehlende Person oder eine fehlende
   Quelle ergibt „keiner“, null oder eine leere Angabe — nie mehr Sicht.

   Maßgeblich bleibt der Server (sicht.mjs liefert der Rolle nur ihre Daten);
   diese Stufen steuern nur, was die Ansicht aus dem Gelieferten zeigt.

   „Auftraggeber“ ist der externe Auftraggeber im Wachbuch (WACHBUCH_ZUGRIFF,
   WB-2) und keine Betriebsrolle; er hat keinen Zugang zur Anwendung. Die
   frühere Serverrolle „kunde“ (Betreiberentscheidung 2026-11-07: abgelöst,
   wird nicht mehr vergeben) ist hier nicht abgebildet — eine solche Sitzung
   erhält in den Modulansichten „keiner“ (fail-closed, wie bisher).
   ========================================================================== */
import { WACHBUCH_ZUGRIFF, WACHBUCH_NACHTRAG_SPAET_ROLLEN } from "../../server/lib/modul-wachbuch.mjs";
import { qualGueltig } from "../../server/lib/fachpruefung.mjs";
import { nachweiseVollstaendigFuer } from "../../server/lib/modul-maschinenqual.mjs";
import { BRANCHENMODULE, modulAktiv } from "../../server/lib/branchenmodule.mjs";

/** Serverrolle → Kürzel der Zugriffstabellen. */
export const ROLLE_KUERZEL = Object.freeze({ leitung: "LT", planer: "PL", subplaner: "SV", mitarbeiter: "MA", betriebsrat: "BR" });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Zugriffsstufe des Wachbuchs für eine Rolle: voll | einheit | eigene | keiner (W4). @param {any} rolle */
export function wachbuchZugriffFuer(rolle) {
  const k = typeof rolle === "string" && Object.prototype.hasOwnProperty.call(ROLLE_KUERZEL, rolle) ? ROLLE_KUERZEL[rolle] : null;
  return (k && WACHBUCH_ZUGRIFF[k]) || "keiner";
}

/**
 * Eintragen ins Wachbuch (WB-1, POST /api/wachbuch): wie am Server (server/lib/modul-wachbuchweg.mjs WACHBUCH_EINTRAG_ROLLEN) nur
 * Leitung, Planung und Beschäftigte — nie in einer Demo-Sitzung. Die Posten-Einteilung am Tag prüft die Oberfläche zusätzlich
 * (wachbuch-eintrag.js); maßgeblich bleibt der Server. Alles andere: nein (fail-closed).
 * @param {any} rolle @param {{ demo?: boolean }} [o]
 */
export function wachbuchEintragenFuer(rolle, { demo = false } = {}) {
  return demo !== true && (rolle === "leitung" || rolle === "planer" || rolle === "mitarbeiter");
}

/** Zugriff auf den Objektbericht: „voll“ nur für Planung und Leitung (O1, Plan: „nur Leitung/Planung“). @param {any} rolle */
export function berichtZugriffFuer(rolle) {
  return rolle === "leitung" || rolle === "planer" ? "voll" : "keiner";
}

/** Schreibweg der Posten-Oberfläche (Objekte, Einteilung): wie am Server nur Leitung und Planung. Alles andere: nein (fail-closed). @param {any} rolle */
export function postenSchreibenFuer(rolle) {
  return rolle === "leitung" || rolle === "planer";
}

/** Schreibweg der Bereichs-Oberfläche: "voll" (Zuordnung und Pflege) für Leitung und Planung, "einheit" (nur Zuordnung, nur eigene Einheit) für die Schichtverantwortung, sonst null (fail-closed). @param {any} rolle */
export function bereichSchreibenFuer(rolle) {
  if (rolle === "leitung" || rolle === "planer") return "voll";
  return rolle === "subplaner" ? "einheit" : null;
}

/** Archivierung des Änderungsprotokolls der Zuordnungen: wie am Server (A7) nur die Rolle Leitung — nicht Planung, nicht Schichtverantwortung; alles andere: nein (fail-closed). @param {any} rolle */
export function protokollArchivFuer(rolle) {
  return rolle === "leitung";
}

/**
 * Stufe der Pflegemasken der Branchenmodule (M-UI-4) — dieselbe Zuordnung wie der Server (modul-wege.mjs, rechte.mjs):
 *   "leitung"  Organisationsleitung: alles, auch Sachfelder mit Regel-, Tarif- oder Zugehörigkeitsbezug (funktionsbereiche,
 *              bereitschaftStufen, pflegeNiveaus, rotationen) — Server: nur org.edit;
 *   "planung"  Planung: Anlagen (betriebsmittel der Art „anlage“), Maschinenkompetenzen, zweiter Abschnitt der Dienstart,
 *              funktionsPlan, bereitschaft — Server: Voll-Schreibweg bzw. org.edit/pattern.edit;
 *   null       alle anderen (Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber, unbekannt) — fail-closed.
 * Maßgeblich bleibt der Server; die Stufe steuert nur, welche Eingabefelder die Ansicht zeigt.
 * @param {any} rolle
 * @returns {"leitung" | "planung" | null}
 */
export function modulPflegeFuer(rolle) {
  if (rolle === "leitung") return "leitung";
  return rolle === "planer" ? "planung" : null;
}

/**
 * Die Rolle der Sitzung, nach der der Server entscheidet: die des Zugangs (`sitz.zugangRolle` = sitzung.rolle), sonst `sitz.rolle`
 * (Betreiber, Prüfungen) — nie die Rollenangabe der Person.
 * Befund M-UI-2 (Browser-E2E E1, e2e/branchenmodule-ablauf.spec.mjs): In der App trägt `sitz.rolle` für jede Betriebssitzung „kunde“
 * (App.jsx, RB-3); die Rolle des Zugangs steht in `sitz.zugangRolle` (wie sitzRolle in src/lib/planer-oberflaeche.js). Wer nur
 * `sitz.rolle` las, gab auch der Leitung überall „keiner“ (Posten-Pflege, Wachbuch, Objektbericht, Bereichsplan).
 * @param {any} sitz
 * @returns {string | null}
 */
export function sitzungsRolle(sitz) {
  if (!sitz) return null;
  if (typeof sitz.zugangRolle === "string" && sitz.zugangRolle) return sitz.zugangRolle;
  return typeof sitz.rolle === "string" ? sitz.rolle : null;
}

/**
 * Wirkt ein Modul laut der Sicht, die der Server dieser Rolle liefert? Beschäftigte und Schichtverantwortung bekommen die
 * Moduleinstellungen gekürzt (moduleinstellungenSicht: Mitbestimmung nur mit `bestaetigtAm`, ohne Grundlage). modulAktiv
 * verlangt die Grundlage und meldete ein bestätigtes Wachbuch dort als aus. Hier zählt ein vom Server gelieferter
 * Bestätigungszeitpunkt als Bestätigung; den setzt nur der Server, und nur zusammen mit der Grundlage. Nur Anzeige (welche
 * Oberfläche erscheint); die ergänzte Kopie wird nie gespeichert, der Server prüft jeden Schreibweg mit dem vollen Stand.
 * @param {any} m @param {string} id @param {readonly any[]} [liste]
 */
export function modulWirktLautSicht(m, id, liste = BRANCHENMODULE) {
  if (modulAktiv(m, id, liste)) return true;
  const bm = istObjekt(m) && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.branchenmodule) ? m.einstellungen.branchenmodule : null;
  if (!bm) return false;
  const ergaenzt = Object.fromEntries(Object.entries(bm).map(([k, e]) => {
    const b = istObjekt(e) && istObjekt(e.mitbestimmung) ? e.mitbestimmung : null;
    return [k, b && typeof b.bestaetigtAm === "string" && b.bestaetigtAm && !("grundlage" in b)
      ? { ...e, mitbestimmung: { ...b, grundlage: "(laut Server bestätigt)" } } : e];
  }));
  return modulAktiv({ ...m, einstellungen: { ...m.einstellungen, branchenmodule: ergaenzt } }, id, liste);
}

/**
 * Module der Ansicht „Branchenmodule“ (src/module/arbeitsplatz.js) für Beschäftigte und Schichtverantwortung — genau der
 * Umfang, den Zugriffstabellen und Server ihnen geben: Wachbuch (Beschäftigte: eigene Einträge und Eintragen; Schicht-
 * verantwortung: eigene Einheit, lesen) und Bereichszuordnung (nur Schichtverantwortung, eigene Einheit). Leitung und Planung
 * arbeiten in „Betrieb“; alle anderen Rollen, der Betreiber und Unbekanntes: leer (fail-closed). Nur wirkende Module.
 * @param {any} sitz @param {readonly any[]} [liste]
 * @returns {("wachbuch" | "bereichsplan")[]}
 */
export function arbeitsplatzModule(sitz, liste = BRANCHENMODULE) {
  if (!istObjekt(sitz) || sitz.rolle === "betreiber" || !istObjekt(sitz.mandant) || !istObjekt(sitz.person)) return [];
  const rolle = sitzungsRolle(sitz);
  if (rolle !== "mitarbeiter" && rolle !== "subplaner") return [];
  /** @type {("wachbuch" | "bereichsplan")[]} */
  const aus = [];
  if (wachbuchZugriffFuer(rolle) !== "keiner" && modulWirktLautSicht(sitz.mandant, "wachbuch", liste)) aus.push("wachbuch");
  if (bereichSchreibenFuer(rolle) === "einheit" && modulWirktLautSicht(sitz.mandant, "bereichsplan", liste)) aus.push("bereichsplan");
  return aus;
}

/**
 * Die Module, die in der Planungsansicht „Branchenmodule“ (Planen, src/module/planung-ansicht.js) für Leitung und Planung
 * erscheinen: die im Betrieb wirkenden (modulAktiv) und die ausgeschalteten mit Daten, deren Einsicht nur Rollen mit
 * Export-Recht bekommen (oberflaechenFuer prüft das). Betriebsrat, Schichtverantwortung, Beschäftigte, Betreiber und
 * Unbekanntes: leer (fail-closed). Nur Anzeige und Navigation; der Server prüft jeden Schreibweg.
 * @param {any} sitz @param {readonly any[]} [liste]
 * @returns {any[]}
 */
export function planungsModule(sitz, liste = BRANCHENMODULE) {
  if (!istObjekt(sitz) || sitz.rolle === "betreiber" || !istObjekt(sitz.mandant) || !istObjekt(sitz.person)) return [];
  const rolle = sitzungsRolle(sitz);
  if (rolle !== "leitung" && rolle !== "planer") return [];
  return liste.filter((x) => modulAktiv(sitz.mandant, x.id, liste));
}

/**
 * Der Basiskontext für die Moduloberflächen.
 * @param {{ sitz?: any, kontext?: any }} o
 */
export function modulKontext({ sitz, kontext } = {}) {
  const person = sitz && istObjekt(sitz.person) ? sitz.person : null;
  /* Die Rolle der Sitzung (wie der Server), nicht die Rollenangabe der Person: Betreiber und Unbekanntes ergeben „keiner“. */
  const rolle = sitzungsRolle(sitz);
  const eigene = person && typeof person.bereich === "string" && person.bereich && person.bereich !== "ALLE" ? person.bereich : null;
  const m = sitz && istObjekt(sitz.mandant) ? sitz.mandant : null;
  const k = istObjekt(kontext) ? kontext : {};
  const berichtZugriff = berichtZugriffFuer(rolle);
  return {
    wachbuchZugriff: wachbuchZugriffFuer(rolle),
    wachbuchEintragen: wachbuchEintragenFuer(rolle, { demo: !!(sitz && sitz.demo === true) }),
    berichtZugriff,
    demo: !!(sitz && sitz.demo === true),
    postenSchreiben: postenSchreibenFuer(rolle),
    /* Postenwechsel (WP-19.1, W3): wie der Server nur Leitung und Planung und nie in einer Demo-Sitzung (Server 403 bleibt). */
    postenWechsel: postenSchreibenFuer(rolle) && !(sitz && sitz.demo === true),
    bereichSchreiben: bereichSchreibenFuer(rolle),
    protokollArchiv: protokollArchivFuer(rolle),
    /* Pflegemasken der übrigen Branchenmodule (M-UI-4, src/module/modul-pflege.js): "leitung" | "planung" | null. */
    modulPflege: modulPflegeFuer(rolle),
    person: person && person.id !== undefined && person.id !== null ? String(person.id) : null,
    eigeneEinheit: eigene,
    personen: m && Array.isArray(m.personen) ? m.personen.filter(istObjekt) : [],
    qualGueltig,
    /* M-MQ-1: bekommt die Rolle die Kompetenznachweise aller Personen vollständig (Planung, Leitung, Betriebsrat)? Sonst false. */
    nachweiseVollstaendig: nachweiseVollstaendigFuer(rolle),
    /* Bestätigte Ist-Zeiten (OB-2, src/module/dienstzeit.js): nur mit Berichtszugriff „voll“ (Planung, Leitung);
       ohne Quelle des Aufrufers oder ohne diesen Zugriff „ungeklärt“ (null), nie die Planzeit. */
    dienstzeit: berichtZugriff === "voll" && typeof k.dienstzeit === "function" ? k.dienstzeit : () => null,
    /* Wachbuch: Nachtrag nach Ablauf der Frist (7 Tage) nur die Leitung, mit Begründung (wie der Server, WACHBUCH_NACHTRAG_SPAET_ROLLEN). */
    wachbuchNachtragSpaet: wachbuchEintragenFuer(rolle, { demo: !!(sitz && sitz.demo === true) })
      && WACHBUCH_NACHTRAG_SPAET_ROLLEN.includes(String(rolle)),
  };
}
