/* ==========================================================================
   INTELLIGENCE — ERKLÄRBLATT UND ÄNDERUNGSBLATT (WP-I36)

   Zwei lesende Blätter für Leitung, Planung und Betriebsrat (Muster-BV, Anlage 5: Die Gewichtung des Rechenkerns ist der
   Vertretung offenzulegen). Sie enthalten AUSSCHLIESSLICH Angaben über die Systeme und ihre Einstellungen:
   - keine Personen-, Plan- oder Leistungsdaten, keine Zählwerte aus dem Plan;
   - aus dem Protokoll der Steuerung nur Zeit, Rolle, Art, Ziel und Werte aus einer festen Liste — nie eine Personenkennung,
     nie ein Freitext.
   Rein: bekommt den schon gelesenen Stand (kiSteuerungLesen) und liest weder Bestand noch Umgebung. Kein neues Recht:
   dieselben Rollen wie die Transparenzansicht. Die Sätze sind Sachangaben zum Programm, kein geprüfter Rechtstext.
   ========================================================================== */

import { transparenz, TRANSPARENZ_ROLLEN } from "./transparenz.mjs";

export const GOVERNANCE_STAND = "Sachangaben aus dem Programm. Rechtlich nicht geprüft; keine Betriebsvereinbarung und kein Rechtstext.";

export const GRUNDSAETZE = Object.freeze([
  "Wen der Planvorschlag einteilt, berechnet ein regelbasierter Rechenkern, kein Sprachmodell.",
  "In dieser Programmfassung ist kein externer KI-Anbieter angebunden.",
  "Ein Planvorschlag wird erst wirksam, wenn eine berechtigte Person ihn übernimmt.",
  "Ohne ausdrückliche Einstellung des Betriebs ist jede Funktion aus.",
]);

export const STUFEN_TEXT = Object.freeze({
  gesetz: "Gesetzliche Regeln",
  besetzung: "Besetzung",
  muss: "Tarif, Betriebsvereinbarung und Muss-Vorgaben",
  soll: "Soll-Vorgaben",
  verteilung: "Verteilung der Nachtdienste je Person",
  wunsch: "Wünsche",
  stabilitaet: "Stabilität des Plans",
});

export const GEWICHTUNG_HINWEISE = Object.freeze([
  "Die Stufen gelten streng nacheinander: Eine spätere Stufe gleicht eine frühere nie aus. Zahlengewichte gibt es zwischen den Stufen nicht.",
  "Eine Stufe ohne bewertbare Vorgabe wird nicht bewertet und gilt nicht als erfüllt.",
  "Die Reihenfolge ist fest im Programm und je Betrieb nicht einstellbar.",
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
 * @returns {null | { stand: string, erklaerblatt: any, aenderungsblatt: any[] }}
 */
export function governanceBlaetter(zustand, rolle, rangfolge) {
  if (typeof rolle !== "string" || !TRANSPARENZ_ROLLEN.includes(rolle)) return null;
  const t = transparenz(zustand, rolle, { prozess: "an" });
  if (!t || t.verfuegbar !== true) return null;
  const namen = new Map(t.funktionen.map((f) => [f.id, f.name]));
  return {
    stand: GOVERNANCE_STAND,
    erklaerblatt: {
      grundsaetze: [...GRUNDSAETZE],
      gewichtung: { stufen: rangfolge.map((k) => STUFEN_TEXT[k] || k), hinweise: [...GEWICHTUNG_HINWEISE] },
      funktionen: t.funktionen.map((f) => ({ id: f.id, name: f.name, zweck: f.zweck, an: f.an, gesperrt: f.gesperrt,
        ausloesen: [...f.rollen], personenbezug: f.personenbezug, eingabetext: f.fremdtext,
        daten: f.datenkategorien.map((k) => k.text) })),
    },
    aenderungsblatt: aenderungen(zustand && Array.isArray(zustand.protokoll) ? zustand.protokoll : [], namen),
  };
}
