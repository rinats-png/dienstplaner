/* ==========================================================================
   INTELLIGENCE — ERKLÄRBLATT UND ÄNDERUNGSBLATT (WP-I36)

   Zwei lesende Blätter für Leitung, Planung und Betriebsrat (Muster-BV, Anlage 5: Die Gewichtung des Rechenkerns ist der
   Vertretung offenzulegen). Sie enthalten AUSSCHLIESSLICH Angaben über die Systeme und ihre Einstellungen:
   - keine Personen-, Plan- oder Leistungsdaten, keine Zählwerte aus dem Plan;
   - aus dem Protokoll der Steuerung nur Zeit, Rolle, Art, Ziel und Werte aus einer festen Liste — nie eine Personenkennung,
     nie ein Freitext.
   Rein: bekommt den schon gelesenen Stand (kiSteuerungLesen) und liest keinen Bestand; den Anbieterstatus bezieht
   es über das reine Modul gemini-status.mjs (ohne node:*- oder Gateway-Importe) bzw. über den optionalen Parameter `optionen`.
   Kein neues Recht: dieselben Rollen wie die Transparenzansicht. Die Sätze sind Sachangaben zum Programm, kein geprüfter Rechtstext.
   ========================================================================== */

import { transparenz, TRANSPARENZ_ROLLEN } from "./transparenz.mjs";
import { geminiBetriebsStatus } from "./transport/gemini-status.mjs";

export const GOVERNANCE_STAND = "Sachangaben aus dem Programm. Rechtlich nicht geprüft; keine Betriebsvereinbarung und kein Rechtstext.";

export const GRUNDSATZ_KI_ANBIETER_AUS = "In dieser Programmfassung ist kein externer KI-Anbieter angebunden.";

export const GRUNDSAETZE = Object.freeze([
  "Wen der Planvorschlag einteilt, berechnet ein regelbasierter Rechenkern, kein Sprachmodell.",
  GRUNDSATZ_KI_ANBIETER_AUS,
  "Ein Planvorschlag wird erst wirksam, wenn eine berechtigte Person ihn übernimmt.",
  "Ohne ausdrückliche Einstellung des Betriebs ist jede Funktion aus.",
]);

/**
 * Liefert den wahrheitsgemäßen Grundsatz zum externen KI-Anbieter passend zum realen Gate-Status (`geminiBetriebsStatus`).
 * Bei geschlossenem Gate bleibt der Standardtext unverändert.
 * @param {{ bereit?: boolean, euDatenresidenz?: boolean, region?: string | null } | null | undefined} status
 */
export function kiAnbieterGrundsatz(status) {
  if (status && status.bereit === true) {
    if (status.euDatenresidenz === true && typeof status.region === "string" && status.region) {
      return `Optionale KI-Textfunktionen nutzen den freigegebenen externen Anbieter Google Gemini (EU-Datenresidenz, Region ${status.region}); ohne Betriebs- und Funktionsfreigabe findet kein Abruf statt.`;
    }
    return "Optionale KI-Textfunktionen nutzen den freigegebenen externen Anbieter Google Gemini (global, mit Klarnamen nur bei erfüllten Schutzbedingungen: kein Modelltraining, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus [nur generateContent, kein store], Missbrauchskontrolle ≤ 55 Tage nur bei Google; Gesundheitsdaten ausnahmslos ausgeschlossen); ohne Betriebs- und Funktionsfreigabe findet kein Abruf statt.";
  }
  return GRUNDSATZ_KI_ANBIETER_AUS;
}

export const STUFEN_TEXT = Object.freeze({
  gesetz: "Gesetzliche Regeln",
  besetzung: "Besetzung",
  muss: "Tarif, Betriebsvereinbarung und Muss-Vorgaben",
  soll: "Soll-Vorgaben",
  verteilung: "Verteilung der Nachtdienste je Person",
  wunsch: "Wünsche",
  stabilitaet: "Stabilität des Plans",
});

/* Spiegel von PLANER_GEWICHTE_* / planerGewichte* aus server/lib/ki-steuerung.mjs (dieses Verzeichnis bindet ../ki-steuerung.mjs nicht ein). */
const PLANER_GEWICHTE_SCHLUESSEL = Object.freeze(["besetzung", "sollTreue", "fairness", "wunsch", "stabilitaet", "mehrarbeitScheu"]);
const PLANER_GEWICHTE_STANDARD = Object.freeze({ besetzung: 100, sollTreue: 70, fairness: 60, wunsch: 40, stabilitaet: 50, mehrarbeitScheu: 60 });
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const stempelOk = (s) => istObjekt(s) && typeof s.am === "string" && s.am.length <= 40
  && (s.vonRolle === undefined || typeof s.vonRolle === "string")
  && (s.vonPerson === undefined || s.vonPerson === null || typeof s.vonPerson === "string" || typeof s.vonPerson === "number");
const gewichtWertOk = (k, v) => Number.isInteger(v) && v >= (k === "besetzung" ? 1 : 0) && v <= 100;
function planerGewichteOk(x) {
  if (!istObjekt(x) || !stempelOk(x)) return false;
  let mindestEins = false;
  for (const k of PLANER_GEWICHTE_SCHLUESSEL) {
    if (!hat(x, k)) continue;
    if (!gewichtWertOk(k, x[k])) return false;
    mindestEins = true;
  }
  return mindestEins;
}
function planerGewichteNormalisieren(x) {
  const o = istObjekt(x) ? x : {};
  /** @type {Record<string, number>} */
  const aus = {};
  for (const k of PLANER_GEWICHTE_SCHLUESSEL) aus[k] = gewichtWertOk(k, o[k]) ? o[k] : PLANER_GEWICHTE_STANDARD[k];
  return Object.freeze(aus);
}

/* Spiegel von WEICHE_STUFEN in server/lib/engine/planer.mjs (per Test gegen rangVergleich abgeglichen; dieses Verzeichnis bindet den Planer nicht ein). */
const WEICHE_GEWICHT_STUFEN = Object.freeze([
  Object.freeze({ stufe: "soll", schluessel: "sollTreue", basisRang: 0 }),
  Object.freeze({ stufe: "verteilung", schluessel: "fairness", basisRang: 1 }),
  Object.freeze({ stufe: "wunsch", schluessel: "wunsch", basisRang: 2 }),
  Object.freeze({ stufe: "stabilitaet", schluessel: "stabilitaet", basisRang: 3 }),
]);

export const GEWICHTUNG_HINWEISE = Object.freeze([
  "Die Stufen gelten streng nacheinander: Eine spätere Stufe gleicht eine frühere nie aus. Eine Verrechnung (gewichtete Summe) zwischen den Stufen gibt es nicht.",
  "Eine Stufe ohne bewertbare Vorgabe wird nicht bewertet und gilt nicht als erfüllt.",
  "Die harten Stufen (Gesetzliche Regeln, Besetzung sowie ggf. Fachkraftquote und Bedarf je Einheit, und Tarif, Betriebsvereinbarung und Muss-Vorgaben) sind fest im Programm und je Betrieb weder verschiebbar noch aufweichbar.",
  "Ohne gespeicherte Optimierungsgewichte folgen auch die vier weichen Stufen (Soll-Vorgaben, Verteilung der Nachtdienste je Person, Wünsche, Stabilität des Plans) der Programmreihenfolge. Über die Steuerungsschnittstelle (PUT /api/bestand, derzeit ohne eigene Eingabemaske) kann die Leitung ganze Zahlen in planerGewichte speichern: Sie sortieren ausschließlich diese vier weichen Stufen absteigend nach Gewicht (0 bis 100; Gleichstand: Programmreihenfolge). Die ebenfalls gespeicherten Werte für besetzung (1 bis 100) und mehrarbeitScheu (0 bis 100) verändern den Stufenvergleich im Planvorschlag nicht; das Änderungsblatt vermerkt die Änderung ohne Einzelwerte.",
  "Im Erfüllungsbericht und beim Verbessern eines bestehenden Plans wird die Qualifikation als eigene Stufe zwischen Gesetz und Besetzung geführt; beim Aufbau des Planvorschlags zählt sie zur Besetzung.",
]);

const AENDERUNG_TEXT = Object.freeze({
  "betrieb-an": "Intelligence für den Betrieb eingeschaltet",
  "betrieb-aus": "Intelligence für den Betrieb ausgeschaltet",
  "funktion-an": "Funktion eingeschaltet",
  "funktion-aus": "Funktion ausgeschaltet",
  "planer-an": "Planer eingeschaltet",
  "planer-aus": "Planer ausgeschaltet",
  "planermodus": "Modus des automatischen Vorschlags geändert",
  "planer-mehrarbeit": "Mehrarbeit im Planvorschlag geändert",
  "planer-gewichte": "Optimierungsgewichte des Planers geändert",
  "frage": "Frage nach der Mitbestimmungsvertretung beantwortet",
  "pause-gesetzt": "Pause der Vertretung gesetzt",
  "pause-aufgehoben": "Pause der Vertretung aufgehoben",
  "leitungspause-gesetzt": "Pause der Leitung gesetzt",
  "leitungspause-aufgehoben": "Pause der Leitung aufgehoben",
  "pause-verlangt": "Pausierung verlangt",
  "pause-verlangen-pausiert": "Verlangte Pausierung umgesetzt",
  "pause-verlangen-abgelehnt": "Verlangte Pausierung abgelehnt",
  "system-sperre": "Sperre durch das System",
  "system-sperre-aufgehoben": "Sperre durch das System aufgehoben",
});
/* Werte gehen nur aus diesen festen Listen hinaus. */
const WERT_TEXT = Object.freeze({
  planermodus: Object.freeze({ aus: "aus", knopfdruck: "nur auf Knopfdruck", automatisch: "automatisch" }),
  frage: Object.freeze({ ja: "Ja", nein: "Nein" }),
});
const ROLLEN = Object.freeze(["leitung", "planer", "betriebsrat", "system"]);
const eigen = (o, k) => (typeof k === "string" && Object.hasOwn(o, k) ? o[k] : null);

/** @param {any[]} protokoll @param {Map<string, string>} namen Kennung → Name der Funktion */
function aenderungen(protokoll, namen) {
  return protokoll.map((e) => {
    const text = eigen(AENDERUNG_TEXT, e && e.art) || "Sonstige Änderung der Steuerung";
    const name = e && namen.get(e.ziel);
    const werte = eigen(WERT_TEXT, e && e.art);
    return {
      am: e && typeof e.am === "string" && /^\d{4}-\d{2}-\d{2}/.test(e.am) ? e.am.slice(0, 10) : null,
      vonRolle: e && ROLLEN.includes(e.vonRolle) ? e.vonRolle : null,
      text,
      funktion: name ? `${e.ziel} ${name}` : null,
      wert: werte ? eigen(werte, e.wert) : null,
    };
  }).reverse();
}

/**
 * @param {Parameters<typeof transparenz>[0]} zustand Ergebnis von kiSteuerungLesen
 * @param {string} rolle
 * @param {readonly string[]} rangfolge RANGFOLGE des Rechenkerns (vom Aufrufer; dieses Verzeichnis bindet den Planer nicht ein)
 * @param {{ kiAnbieterBereit?: boolean, euDatenresidenz?: boolean, region?: string | null, env?: Record<string, string | undefined> }} [optionen]
 * @returns {null | { stand: string, erklaerblatt: any, aenderungsblatt: any[] }}
 */
export function governanceBlaetter(zustand, rolle, rangfolge, optionen) {
  if (typeof rolle !== "string" || !TRANSPARENZ_ROLLEN.includes(rolle)) return null;
  const t = transparenz(zustand, rolle, { prozess: "an" });
  if (!t || t.verfuegbar !== true) return null;
  const namen = new Map(t.funktionen.map((f) => [f.id, f.name]));
  const anbieterStatus = (optionen && typeof optionen === "object" && typeof optionen.kiAnbieterBereit === "boolean")
    ? {
      bereit: optionen.kiAnbieterBereit,
      euDatenresidenz: optionen.euDatenresidenz === true,
      region: typeof optionen.region === "string" && optionen.region ? optionen.region : null,
    }
    : geminiBetriebsStatus(
      optionen && typeof optionen === "object" && optionen.env && typeof optionen.env === "object"
        ? optionen.env
        : {},
    );
  const grundsaetze = GRUNDSAETZE.map((satz, i) => (i === 1 ? kiAnbieterGrundsatz(anbieterStatus) : satz));
  const hatGewichte = !!(zustand && planerGewichteOk(zustand.planerGewichte));
  const werte = hatGewichte ? planerGewichteNormalisieren(zustand.planerGewichte) : null;
  const weicheReihenfolge = (werte
    ? [...WEICHE_GEWICHT_STUFEN].sort((a, b) => (werte[b.schluessel] - werte[a.schluessel]) || (a.basisRang - b.basisRang))
    : WEICHE_GEWICHT_STUFEN).map((s) => STUFEN_TEXT[s.stufe]);
  return {
    stand: GOVERNANCE_STAND,
    erklaerblatt: {
      grundsaetze,
      gewichtung: {
        stufen: rangfolge.map((k) => STUFEN_TEXT[k] || k),
        hinweise: [...GEWICHTUNG_HINWEISE],
        optimierungsgewichte: { aktiv: hatGewichte, werte, weicheReihenfolge },
      },
      funktionen: t.funktionen.map((f) => ({ id: f.id, name: f.name, zweck: f.zweck, an: f.an, gesperrt: f.gesperrt,
        ausloesen: [...f.rollen], personenbezug: f.personenbezug, eingabetext: f.fremdtext,
        daten: f.datenkategorien.map((k) => k.text) })),
    },
    aenderungsblatt: aenderungen(zustand && Array.isArray(zustand.protokoll) ? zustand.protokoll : [], namen),
  };
}
