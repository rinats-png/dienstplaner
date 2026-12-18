/* ==========================================================================
   HILFE: WO FINDE ICH DAS? (feste Zuordnung Hilfetext → Ansicht)

   Zu jedem Hilfetext, der eine eigene Ansicht der Anwendung beschreibt, steht hier der Weg in der Menüsprache der
   Anwendung („Team → Personal“) und die Kennung der Ansicht (src/app/navigation.js). Die Oberfläche zeigt den Weg
   und bietet „Öffnen“ nur an, wenn die Ansicht für die angemeldete Person erreichbar ist; entschieden wird dort
   und im Server nach den Rechten, nicht hier. Kein Modell, keine Berechnung: eine feste Tabelle, gepinnt in
   pruefungen/hilfe-regelbasiert.test.js (jede Ansicht muss in der Navigation vorkommen).
   ========================================================================== */

/** @type {Readonly<Record<string, {pfad: string, ansicht: string}>>} */
export const HILFE_WEGE = Object.freeze({
  "h-mein-plan": { pfad: "Heute → Meine Schichten", ansicht: "meine" },
  "h-hilfe-kontakt": { pfad: "Heute → Hilfe", ansicht: "hilfe" },
  "h-antraege-entscheiden": { pfad: "Entscheiden → Anträge", ansicht: "antraege" },
  "h-ersatz-luecke": { pfad: "Heute → Lagebild", ansicht: "lage" },
  "h-schicht-ausschreiben": { pfad: "Entscheiden → Offene Schichten", ansicht: "offene" },
  "h-plan-pruefung": { pfad: "Prüfung → Prüfung", ansicht: "pruef" },
  "h-plan-freigeben": { pfad: "Planen → Monatsplan", ansicht: "plan" },
  "h-plan-falsch": { pfad: "Planen → Monatsplan", ansicht: "plan" },
  "h-erster-plan": { pfad: "Team → Personal, dann Planen → Schichtfolge und Monatsplan", ansicht: "personal" },
  "h-checklisten": { pfad: "Verwaltung → Dienstarten", ansicht: "dienste" },
  "h-personal-anlegen": { pfad: "Team → Personal", ansicht: "personal" },
  "h-personen-einladen": { pfad: "Team → Personal → Akte der Person → Zugang", ansicht: "personal" },
  "h-zeiten-lohn": { pfad: "Prüfung → Abrechnungsdaten", ansicht: "abrechnung" },
  "h-lohn-korrektur": { pfad: "Prüfung → Abrechnungsdaten", ansicht: "abrechnung" },
  "h-belastbarkeit": { pfad: "Prüfung → Belastbarkeit", ansicht: "belastbarkeit" },
  "h-zugangsarten": { pfad: "Team → Personal", ansicht: "personal" },
  "h-eigenzugang-sperren": { pfad: "Team → Personal", ansicht: "personal" },
  "h-betrieb-regeln": { pfad: "Verwaltung → Betrieb", ansicht: "betrieb" },
  "h-datenmitnahme-auskunft": { pfad: "Verwaltung → Datenmitnahme", ansicht: "mitnahme" },
  "h-demo-betrieb": { pfad: "Verwaltung → Datenmitnahme (Daten mitnehmen)", ansicht: "mitnahme" },
  "h-branche-demo": { pfad: "Verwaltung → Betrieb → Branchenmodule", ansicht: "betrieb" },
  "h-module-schalten": { pfad: "Verwaltung → Betrieb → Branchenmodule", ansicht: "betrieb" },
  "h-module-planung": { pfad: "Planen → Branchenmodule", ansicht: "modulplan" },
  "h-module-betriebsrat": { pfad: "Prüfung → Branchenmodule", ansicht: "brmodule" },
});

/**
 * Der Weg zu einem Hilfetext, oder null.
 * @param {string} id
 * @returns {{pfad: string, ansicht: string}|null}
 */
export const wegZu = (id) => (Object.hasOwn(HILFE_WEGE, id) ? HILFE_WEGE[id] : null);
