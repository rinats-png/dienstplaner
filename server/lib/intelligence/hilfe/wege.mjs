/* ==========================================================================
   HILFE: WO FINDE ICH DAS? (feste Zuordnung Hilfetext → Ansicht)

   Zu jedem Hilfetext, der eine eigene Ansicht der Anwendung beschreibt, steht hier der Weg in der Menüsprache der
   Anwendung („Team → Personal“) und die Kennung der Ansicht (src/app/navigation.js). Die Oberfläche zeigt den Weg
   und bietet „Öffnen“ nur an, wenn die Ansicht für die angemeldete Person erreichbar ist; entschieden wird dort
   und im Server nach den Rechten, nicht hier. Kein Modell, keine Berechnung: eine feste Tabelle, gepinnt in
   pruefungen/hilfe-regelbasiert.test.js (jede Ansicht muss in der Navigation vorkommen).
   ========================================================================== */

/** @type {Readonly<Record<string, {pfad: string, ansicht: string, handbuch: string}>>} */
export const HILFE_WEGE = Object.freeze({
  "h-mein-plan": { pfad: "Heute → Meine Schichten", ansicht: "meine", handbuch: "Handbuch → Für Beschäftigte → Die vier Reiter" },
  "h-standort-privat": { pfad: "Heute → Hilfe", ansicht: "hilfe", handbuch: "Handbuch → Schritt 1 — Den Betrieb einrichten → Standorte anlegen" },
  "h-hilfe-kontakt": { pfad: "Heute → Hilfe", ansicht: "hilfe", handbuch: "Handbuch → Für Beschäftigte → Häufige Fragen" },
  "h-auswertung-protokoll": { pfad: "Prüfung → Auswertung (Betriebsrat)", ansicht: "brauswertung", handbuch: "Handbuch → Daten und Datenschutz → Auskunft und Löschung" },
  "h-stempeln": { pfad: "Heute → Meine Schichten", ansicht: "meine", handbuch: "Handbuch → Für Beschäftigte → Die vier Reiter" },
  "h-tausch": { pfad: "Entscheiden → Tauschbörse", ansicht: "boerse", handbuch: "Handbuch → Für Beschäftigte → Häufige Fragen" },
  "h-antrag-urlaub": { pfad: "Heute → Meine Schichten (Telefon: Anliegen)", ansicht: "meine", handbuch: "Handbuch → Für Beschäftigte → Die vier Reiter" },
  "h-krankmeldung-eigene": { pfad: "Heute → Meine Schichten (Telefon: Anliegen)", ansicht: "meine", handbuch: "Handbuch → Für Beschäftigte → Häufige Fragen" },
  "h-urlaubsrest-konto": { pfad: "Heute → Meine Schichten (Telefon: Anliegen / Mehr)", ansicht: "meine", handbuch: "Handbuch → Für Beschäftigte → Die vier Reiter" },
  "h-antraege-entscheiden": { pfad: "Entscheiden → Anträge", ansicht: "antraege", handbuch: "Handbuch → Der laufende Betrieb → Anträge entscheiden" },
  "h-ersatz-luecke": { pfad: "Heute → Lagebild", ansicht: "lage", handbuch: "Handbuch → Schritt 5 — Prüfen und freigeben → Lücken schließen" },
  "h-ruhezeit-geteilt": { pfad: "Planen → Monatsplan", ansicht: "plan", handbuch: "Handbuch → Schritt 5 — Prüfen und freigeben → Ruhezeit beim geteilten Dienst" },
  "h-schicht-ausschreiben": { pfad: "Entscheiden → Offene Schichten", ansicht: "offene", handbuch: "Handbuch → Der laufende Betrieb → Offene Schichten ausschreiben" },
  "h-krankmeldung-erfassen": { pfad: "Heute → Lagebild", ansicht: "lage", handbuch: "Handbuch → Der laufende Betrieb → Krankmeldung und Ersatz" },
  "h-gleichzeitig-gespeichert": { pfad: "Heute → Hilfe", ansicht: "hilfe", handbuch: "Handbuch → Wenn etwas nicht stimmt → Zwei Personen haben gleichzeitig gespeichert" },
  "h-krankmeldung-endgueltig": { pfad: "Entscheiden → Anträge", ansicht: "antraege", handbuch: "Handbuch → Der laufende Betrieb → Krankmeldung und Ersatz" },
  "h-plan-pruefung": { pfad: "Prüfung → Prüfung", ansicht: "pruef", handbuch: "Handbuch → Schritt 5 — Prüfen und freigeben → Die Prüfung lesen" },
  "h-plan-freigeben": { pfad: "Planen → Monatsplan", ansicht: "plan", handbuch: "Handbuch → Schritt 5 — Prüfen und freigeben → Freigeben" },
  "h-plan-falsch": { pfad: "Planen → Monatsplan", ansicht: "plan", handbuch: "Handbuch → Wenn etwas nicht stimmt → Der Plan sieht falsch aus" },
  "h-erster-plan": { pfad: "Team → Personal, dann Planen → Schichtfolge und Monatsplan", ansicht: "personal", handbuch: "Handbuch → Bevor es losgeht → Was du brauchst" },
  "h-checklisten": { pfad: "Verwaltung → Dienstarten", ansicht: "dienste", handbuch: "Handbuch → Der laufende Betrieb → Checklisten an Schichten" },
  "h-personal-anlegen": { pfad: "Team → Personal", ansicht: "personal", handbuch: "Handbuch → Schritt 2 — Personal anlegen → Einzeln anlegen" },
  "h-personen-einladen": { pfad: "Team → Personal → Akte der Person → Zugang", ansicht: "personal", handbuch: "Handbuch → Schritt 3 — Qualifikationen → Stammdaten und Zugang einer Person" },
  "h-zeiten-lohn": { pfad: "Prüfung → Abrechnungsdaten", ansicht: "abrechnung", handbuch: "Handbuch → Der laufende Betrieb → Zeiten und Zuschläge" },
  "h-lohn-korrektur": { pfad: "Prüfung → Abrechnungsdaten", ansicht: "abrechnung", handbuch: "Handbuch → Der laufende Betrieb → Korrektur nach dem Lohnexport" },
  "h-belastbarkeit": { pfad: "Prüfung → Belastbarkeit", ansicht: "belastbarkeit", handbuch: "Handbuch → Der laufende Betrieb → Belastbarkeit im Blick behalten" },
  "h-zugangsarten": { pfad: "Team → Personal", ansicht: "personal", handbuch: "Handbuch → Schritt 2 — Personal anlegen → Zugangsarten vergeben" },
  "h-eigenzugang-sperren": { pfad: "Team → Personal", ansicht: "personal", handbuch: "Handbuch → Wenn etwas nicht stimmt → Eigenen Leitungszugang sperren" },
  "h-betrieb-regeln": { pfad: "Verwaltung → Betrieb", ansicht: "betrieb", handbuch: "Handbuch → Schritt 1 — Den Betrieb einrichten → Arbeitszeitregeln festlegen" },
  "h-datenmitnahme-auskunft": { pfad: "Verwaltung → Datenmitnahme", ansicht: "mitnahme", handbuch: "Handbuch → Daten und Datenschutz → Datenmitnahme" },
  "h-demo-betrieb": { pfad: "Verwaltung → Datenmitnahme (Daten mitnehmen)", ansicht: "mitnahme", handbuch: "Handbuch → Daten und Datenschutz → Datenmitnahme" },
  "h-branche-demo": { pfad: "Verwaltung → Betrieb → Branchenmodule", ansicht: "betrieb", handbuch: "Handbuch → Branchenmodule → Einschalten und ausschalten" },
  "h-module-schalten": { pfad: "Verwaltung → Betrieb → Branchenmodule", ansicht: "betrieb", handbuch: "Handbuch → Branchenmodule → Einschalten und ausschalten" },
  "h-module-planung": { pfad: "Planen → Branchenmodule", ansicht: "modulplan", handbuch: "Handbuch → Branchenmodule → Arbeiten in den Modulen" },
  "h-wachbuch": { pfad: "Heute → Branchenmodule", ansicht: "module", handbuch: "Handbuch → Branchenmodule → Wachbuch für Beschäftigte" },
  "h-bereiche-zuordnen": { pfad: "Heute → Branchenmodule", ansicht: "module", handbuch: "Handbuch → Branchenmodule → Arbeiten in den Modulen" },
  "h-module-betriebsrat": { pfad: "Prüfung → Branchenmodule", ansicht: "brmodule", handbuch: "Handbuch → Branchenmodule → Für den Betriebsrat" },
});

/**
 * Der Weg zu einem Hilfetext, oder null.
 * @param {string} id
 * @returns {{pfad: string, ansicht: string, handbuch: string}|null}
 */
export const wegZu = (id) => (Object.hasOwn(HILFE_WEGE, id) ? HILFE_WEGE[id] : null);
