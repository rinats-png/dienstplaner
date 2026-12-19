/* ==========================================================================
   HILFE-SUCHE: GLEICHBEDEUTENDE WÖRTER (regelbasiert, fest)

   Wer fragt, benutzt nicht die Wörter der Hilfetexte: „Mitarbeiter anlegen“ steht dort als „Person hinzufügen“,
   „Urlaub“ als Antrag und Abwesenheit. Diese Gruppen erweitern die Frage um Wörter gleicher Bedeutung, bevor
   gesucht wird. Das ist eine feste Liste im Quelltext: kein Modell, kein Wörterbuchdienst, kein Zufall — dieselbe
   Frage erweitert sich immer gleich. Die Gruppen werden wie jedes Wort zu Stämmen gefaltet (suche.mjs, woerter).

   Eine Gruppe greift, sobald die Frage EIN Wort der Gruppe (nach Stammbildung) enthält; dann kommen die übrigen
   Wörter der Gruppe als zusätzliche Suchwörter hinzu. Die Gruppen sind klein gehalten: Ein breites Wort wie „neu“
   oder „plan“ steht in keiner, sonst treffen sie fast jeden Text.
   ========================================================================== */

/** @type {readonly (readonly string[])[]} */
export const SYNONYM_GRUPPEN = Object.freeze([
  ["mitarbeiter", "mitarbeiterin", "beschaeftigte", "beschaeftigter", "kollege", "kollegin", "angestellte", "person", "personen", "personal"],
  ["anlegen", "anlege", "lege", "legen", "erstellen", "erstelle", "hinzufuegen", "hinzufuege", "eintragen"],
  ["urlaub", "urlaubsantrag", "abwesenheit", "freinehmen", "ferien"],
  ["freigeben", "freigabe", "veroeffentlichen", "veroeffentliche", "publizieren"],
  ["einladen", "einlade", "einladung", "zugangscode", "zugang", "zugaenge"],
  ["branche", "branchen", "branchenmodul", "branchenmodule", "modul", "module"],
  ["demo", "demobetrieb", "testbetrieb", "testzeitraum", "ausprobieren", "probebetrieb"],
  ["loeschen", "loesche", "entfernen", "entferne", "loeschung"],
  ["stempeln", "stempel", "einstempeln", "ausstempeln", "zeiterfassung"],
  ["tauschen", "tausch", "tauschboerse", "diensttausch"],
  ["dienstplan", "schichtplan", "einsatzplan"],
  ["ersten", "erster", "erste", "anfangen", "beginnen", "start", "einrichten", "einrichtung"],
  ["passwort", "kennwort", "anmelden", "anmeldung", "login"],
  ["datenschutz", "dsgvo", "datenmitnahme", "export", "auskunft"],
]);
