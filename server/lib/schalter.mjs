/* ==========================================================================
   SCHALTER FÜR ÖFFENTLICHE ZUGANGSWEGE — Vorgabe jeweils AUS

   Gelesen wird bei jeder Anfrage, nicht beim Laden. An ist ein Schalter nur
   bei genau `true`; „1", „yes", „TRUE", leer und alles andere bleiben aus.

   CENTRIC_DEMO  öffentlicher Demozugang (POST /api/demo, GET /api/demos);
                 siehe docs/DEMO-SCHALTER.md. Unabhängig von
                 CENTRIC_SELBSTSTART und CENTRIC_PUBLIC_REGISTRATION.
   CENTRIC_TEILSPEICHERUNG  Teilspeicherung je Segment (WP-48.3, POST /api/bestand/teile und
                 `teile` im GET /api/bestand). Aus: den Weg gibt es nicht (404), GET ohne
                 `teile`, die Oberfläche bleibt beim Voll-PUT. Kein öffentlicher Weg, aber
                 ein neuer Schreibweg — deshalb dieselbe strenge Regel. Die Oberfläche (WP-48.5)
                 ist gebaut und angebunden (src/speicher.js, teilwegUebernehmen in App.jsx; Browser-
                 Abnahme gegen den echten Server unter e2e/). Einschalten erst
                 nach Staging-Messung (WP-48.9), ablage-pruefen auf einer Sicherungskopie,
                 festgelegtem Betriebsumfang und Betreiberfreigabe (docs/acc45/WP48-TEILSPEICHERUNG.md 7.11/7.12).
                 Derselbe Schalter gibt POST /api/loeschlauf frei (WP-48.4, Löschlauf der
                 Leitung als eigener Weg, lib/loeschlauf.mjs); aus: 404, der Löschlauf läuft
                 wie bisher über den Voll-PUT.
   ========================================================================== */

/* --------------------------------------------------------------------------
   AUSNAHMEN VON „NUR GENAU true“ (W71, Auftrag des Koordinators; gepinnt in pruefungen/w71-schalter-ausnahmen.test.js)

   Jeder Schalter (RELEASE-SCHALTER.json, alle Klassen außer „konfiguration“) gilt nur bei genau `true` — außer diesen.
   Sie lesen eine andere Werteform; jede steht mit derselben Form in RELEASE-SCHALTER.json („werteform“) und im
   Betriebshandbuch (Abschnitt 2, „Schalter mit anderer Werteform“). Ein neuer nicht-boolescher Schalter gehört hierher,
   sonst schlägt die Prüfung fehl. Neu in W71: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE (Liste, P6 (1)).
   -------------------------------------------------------------------------- */
export const NICHT_BOOLESCHE_SCHALTER = Object.freeze({
  CENTRIC_HILFE_ASSISTENT: "aus | suche | an (Vorgabe suche)",
  CENTRIC_KALENDER_UMSTELLUNG: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_KI_NOTSCHALTER: "genau false, unbelegt oder leer = frei; Liste <raum>/<betrieb>, getrennt durch Komma oder Leerraum = diese Betriebe aus; jede andere Angabe = alle Betriebe aus (Vorgabe frei)",
  CENTRIC_KONTOWIEDERHERSTELLUNG: "genau 1 (sonst aus)",
  CENTRIC_SCHICHTMODELL_WIRKUNG: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: "Liste <raum>/<betrieb>=JJJJ-MM-01, getrennt durch Komma oder Leerraum; leer, unbelegt oder ungültig = kein Betrieb",
  CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: "Liste <raum>/<betrieb>=JJJJ-MM-TT (frühestens 2026-12-25), getrennt durch Komma oder Leerraum; leer, unbelegt oder ungültig = kein Stichtag",
  CENTRIC_MAILBESTAETIGUNG: "aus | angebot | pflicht (Vorgabe aus)",
  CENTRIC_PLANER_AUTO_SCHEDULER: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_DATENSCHUTZLAUF: "aus | vorschau | an (Vorgabe vorschau)",
  CENTRIC_PRUEFLINK: "genau ja (sonst aus)",
  CENTRIC_QA_MODUS: "genau 1 (isoliertes QA-Opt-In; Vorgabe aus, niemals in Produktion)",
  CENTRIC_TESTRAUM_MAIL: "ja (getrimmt, Kleinschreibung; sonst aus)",
  CENTRIC_PROBECONTAINER: "genau ja (sonst aus)",
  CENTRIC_ZUSTELL_SPERREN_AUFHEBEN: "ja (getrimmt, Kleinschreibung; sonst aus)",
  CENTRIC_KETTE_AUS: "genau 1 schaltet die Kette ab (sonst an)",
  CENTRIC_KI_ANBIETER_LIVE: "nur genau ja aktiviert externen Live-KI-Anbieter (Vorgabe aus)",
  CENTRIC_KI_BQ_NETZ_FREIGABE: "nur genau 1 (sonst aus)",
  CENTRIC_ZEITMODELL: "genau 2 (ohne Leerzeichen; sonst Zeitmodell 1, Vorgabe aus)",
  CENTRIC_AUFRAEUMEN: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_BESTAND_FENSTER: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_UEBERWACHUNG: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_ZUSTELL_TAKT: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_ZUGANG_ZWEITE_LEITUNG: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_KI_BR_PAUSE: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_GUTACHTEN_AN: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_KORREKTUR_KLAERUNGSFRIST: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_KLAERUNGSBERICHT: "an | aus (Vorgabe an; nur aus schaltet ab)",
  CENTRIC_ZWEIFAKTOR_PFLICHT: "genau 1 (getrimmt; sonst aus, in der Produktion immer an)",
  CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "genau 1 (getrimmt; sonst aus)",
  CENTRIC_BETREIBER_WR4_FREIGABE: "genau 1 (getrimmt; sonst aus)",
  CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT: "genau 1 (getrimmt; sonst aus)",
  CENTRIC_PUSH_ANMELDUNG_SPERRE: "unbelegt, leer oder false = erlaubt; jede andere Angabe sperrt neue Push-Anmeldungen (Vorgabe erlaubt)",
  CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "unbelegt, leer oder false = aktiv; jede andere Angabe sperrt die Push-Zustellung und neue Anmeldungen (Vorgabe aktiv)",
  CENTRIC_KI_NACHTLAUF_AN: "nur genau 1 (ohne Leerraum; sonst aus)",
  CENTRIC_PSP_WEBHOOK_AN: "nur genau 1 (sonst aus)",
  CENTRIC_ALTPLAN_UPLOAD_AN: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_AUTO_MAHNUNG_LIVE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_AUTO_RECHNUNGSLAUF_LIVE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_BUCHUNG_AKTIV: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_LIVE_ZAHLUNG_FREIGABE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_LOESCHWIRKUNG_FREIGABE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_REGELREGISTER_WIRKSAM: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_SELBSTBUCHUNG_FREIGABE: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_SELBSTSTART_BUCHT_PAKET: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
  CENTRIC_SEPA_AUTO_EINZUG: "genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort)",
});

export const demoAn = () => process.env.CENTRIC_DEMO === "true";
/* ABN-S2 S2-d: /gesund prüft zusätzlich „anmeldebremse“ (Warnung und Betreiberalarm, wenn die Gesamtgrenze der
   Anmeldung mit Zugangscode abweist). Nur genau `true` (Vorgabe AUS: die Prüfung gibt es nicht). Keine Bremsgrenze ändert sich. */
export const anmeldebremseAlarmAn = () => process.env.CENTRIC_ALARM_ANMELDEBREMSE === "true";
export const teilwegAn = () => process.env.CENTRIC_TEILSPEICHERUNG === "true";
/* VARIANTE C (docs/acc45/VARIANTE-C-PLAN.md, C2) — Vorgabe AUS. CENTRIC_TEILPUT_INKREMENTELL: POST /api/bestand/teile liest,
   prüft und schreibt unter der Raumsperre nur den Kern und die Monatsscherben der Auswahl (lib/teilweg-auswahl.mjs),
   geschrieben über den Segmentschreiber mit Parität. Was nicht gleichwertig nachgewiesen ist, nimmt den heutigen Weg
   (Stufe 1). Dazu im täglichen Lauf der Hinweis auf Altfehler an die Leitung (lib/altfehler-hinweis.mjs, F22 1b). Wirkt nur
   zusammen mit CENTRIC_TEILSPEICHERUNG; aus: Teilweg unverändert, kein Lauf. Nur genau `true`.
   Eingeschaltet wird erst nach Lastabnahme und gesonderter Freigabe (Plan §4, C7). */
export const teilputInkrementellAn = () => teilwegAn() && process.env.CENTRIC_TEILPUT_INKREMENTELL === "true";
/* ANTRÄGE IM SEGMENTWEG (E-K1, Auftrag 18.12.2026) — Vorgabe AUS. CENTRIC_ANTRAG_SEGMENTWEISE: Der Teil-PUT nimmt Änderungen an
   Anträgen (Kernfeld `anfragen`: stellen, zurückziehen, mitzeichnen, entscheiden) je EINTRAG (`eintraege`) statt als ganze Liste:
   Jeder Eintrag wird gegen den erwarteten Stand genau dieses Eintrags geprüft (kein Überschreiben einer fremden Entscheidung, kein
   Konflikt wegen eines anderen Antrags). Eine Anfrage, die nur Anträge ändert, läuft bei CENTRIC_TEILPUT_INKREMENTELL auf dem leichten
   Weg (Kern und Randmonate statt des ganzen Bestands). Wirkt nur zusammen mit CENTRIC_TEILSPEICHERUNG; aus: Anträge gehen wie bisher
   als ganze Liste hinaus (Fähigkeit `teile.eintraege` fehlt im GET, ein Rumpf mit `eintraege` wird abgewiesen). Nur genau `true`. */
export const antragSegmentweiseAn = () => teilwegAn() && process.env.CENTRIC_ANTRAG_SEGMENTWEISE === "true";
/* ZEIT-B Stufe 1 (Plan § 6.4): Zeitmodell 2 für NEUE Stempel nur bei genau "2" (keine Trimmung, keine Kleinschreibung;
   "1", "true", " 2", "2 ", leer = Modell 1). Gelesen bei jeder Anfrage. Ein Ende folgt dem Modell seines Beginns (R-S2),
   nicht diesem Schalter. Vor dem Einschalten: Vorbedingungen in docs/acc45/RELEASE-UNFERTIG.json (zeitmodell-2). */
export const zeitmodellZwei = () => process.env.CENTRIC_ZEITMODELL === "2";
/* ZEIT-D (P2-38): technische Plausibilität der Gerätezeit im Stempelweg, nur bei genau `true` (Vorgabe AUS). Wirkt nur an
   Stempeln mit Zeitmodell 2 (plaus ist Teil von zeitStart/zeitEnde); ohne Zeitmodell 2 bleibt der Stempelweg unverändert.
   Nie eine Absage wegen der Zeit; neue Gründe markieren GERAETEZEIT_PRUEFEN (Ist-Zeit zur Prüfung). Vor dem Einschalten:
   RELEASE-UNFERTIG.json (zeit-plausibilitaet), insbesondere Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG). */
export const zeitPlausibilitaetAn = () => process.env.CENTRIC_ZEIT_PLAUSIBILITAET === "true";

/* N08C-EINSAETZE (Betreiberentscheidung 2026-12-11, C+): interne zeitabschnittsbezogene Auswertung für die Leitung
   (GET /api/einsatzauswertung; dazu die Nachweise verlängerter Einsätze, lib/einsatz-nachweis.mjs: Erfassen und Entscheiden
   im eigenen Ablageschlüssel). Nur genau "true"; Vorgabe aus (Weg nicht eingehängt). Ist-Zeit, Monatsabschluss
   und Lohnexport bleiben unberührt. Vor dem Einschalten: Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG, fachlich
   zu prüfen) und Betreiberfreigabe. */
export const einsatzAuswertungAn = () => process.env.CENTRIC_EINSATZ_AUSWERTUNG === "true";

/* WP-I19 Teil 3: Vorschau einer Altplan-Tabelle (POST /api/altplan-vorschau, server/funktionen/altplan.mjs), nur genau `true`
   (Vorgabe AUS: den Weg gibt es nicht). Nur Leitung, nur lesen, keine Übernahme, kein Modell. */
export const altplanVorschauAn = () => process.env.CENTRIC_ALTPLAN_VORSCHAU === "true";

/* WP-I4: Plan-Probelauf einer internen Vorgabe (POST /api/vorgaben-probelauf, lib/vorgaben-probelauf.mjs), nur genau `true`
   (Vorgabe AUS: den Weg gibt es nicht). Nur Leitung (org.edit), nur lesen, deterministisch, kein Modell. */
export const vorgabenProbelaufAn = () => process.env.CENTRIC_VORGABEN_PROBELAUF === "true";

/* WP-I7 Rest: Wunsch, Tausche und „nicht im Plan“ im Erfüllungsbericht des Planvorschlags, nur genau `true` (Vorgabe AUS:
   Bericht wie bisher). Nur Zählwerte mit Mindestgruppe, kein neuer Weg, kein neues Recht. */
export const berichtWunschAn = () => process.env.CENTRIC_BERICHT_WUNSCH === "true";

/* WP-I29: Frühwarnungen, Abschluss-Prüfliste und Wochenbriefing ohne KI (POST /api/leitstand-hinweise,
   lib/leitstand-hinweise.mjs), nur genau `true` (Vorgabe AUS: den Weg gibt es nicht). Nur lesen, nur Leitung/Planung. */
export const leitstandHinweiseAn = () => process.env.CENTRIC_LEITSTAND_HINWEISE === "true";

/**
 * Reiner Bereitschaftsstatus der konservativen Opt-in-Schalter (F4/F11/F12,
 * Vorgaben-Probelauf, Wunschbericht, Altplan-Vorschau). Alle stehen per
 * Vorgabe auf AUS; extern blockierte Rechts-/UG-Schalter werden hier bewusst
 * nur als gesperrt dokumentiert und niemals aktiviert.
 */
export function optInBereitschaft() {
  return Object.freeze({
    altplanVorschau: altplanVorschauAn(),
    vorgabenProbelauf: vorgabenProbelaufAn(),
    berichtWunsch: berichtWunschAn(),
    leitstandHinweise: leitstandHinweiseAn(),
    externBlockiert: Object.freeze([
      "F7B_DSFA",
      "buchungAktiv",
      "SELBSTBUCHUNG_FREIGEGEBEN",
      "LOESCHWIRKUNG_FREIGEGEBEN",
    ]),
  });
}

/* --------------------------------------------------------------------------
   EINLADUNG: NACHWEISVERSUCHE OHNE INSTALLATIONSWEITE GESAMTGRENZE (ABN-A2-Folge, Rest R-A2-1R) — Vorgabe AUS

   CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT  Aus (Vorgabe): Fehlversuche beim Nachweis (Zugangscode, Passwort, Code aus
                 der App) zählen je Raum UND installationsweit (40 je 10 Minuten, `einladung-nachweis:gesamt`); die
                 Gesamtgrenze kann von Leitungen aus mindestens vier Räumen gefüllt werden, dann wartet in anderen
                 Betrieben das Ausstellen MIT Nachweis (bis 10 Minuten). An (nur genau `true`): die Gesamtgrenze entfällt,
                 der Rateschutz je Raum (10 je 10 Minuten, Sperre 1800 s steigend, fail-closed) bleibt unverändert.
                 Betreiberentscheidung nötig (Bewertung SICHERHEITSBEWERTUNG-ABN-A2-S2.md §8 Nr. 2, X1): eine Grenze entfällt.
                 Gelesen bei jeder Anfrage.
   -------------------------------------------------------------------------- */
export const einladungNachweisOhneGesamt = () => process.env.CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT === "true";

/* Stapeleinladung (Auftrag 18.12.2026; lib/einladung-stapel.mjs, POST /api/einladung/stapel): Die Leitung wählt mehrere oder
   alle Personen ohne Zugang; der Server arbeitet die Einladungen als Warteschlange im Takt der Bremse `einladung` ab (die
   Schlange hält das Budget ein, die Bremse wird nie ausgelöst) und schickt die Links per E-Mail. In Demo- und Testräumen
   ohne CENTRIC_TESTRAUM_MAIL=ja läuft nur eine Vorschau. Nur genau `true`; Vorgabe AUS (den Weg gibt es nicht, 404).
   Rückweg: Schalter aus; angelegte Stapel bleiben in der Ablage liegen, tun aber nichts. */
export const einladungStapelAn = () => process.env.CENTRIC_EINLADUNG_STAPEL === "true";

/* I.10 (Betreiberentscheidung 12.12.2026: verbindlich): Neuer Zugang (Einladung) für eine Person, deren früherer Zugang
   einen zweiten Faktor hatte, braucht den Zugangscode und frischen Code aus der App einer weiteren Leitung, falls es eine
   gibt (lib/einladungen.mjs). Vorgabe AN; nur genau `aus` schaltet ab (Betreiberweg, wenn keine weitere Leitung mehr
   zustimmen kann — Betriebshandbuch). */
export const zugangZweiteLeitungAn = () => process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG !== "aus";

/* --------------------------------------------------------------------------
   BETRIEBSRAT-PAUSE DER INTELLIGENCE (WP-I16, Betreiberentscheidung P2-8 Variante A) — Vorgabe AN (19.12.2026, § 6.5 ki-br-pause=JA)

   CENTRIC_KI_BR_PAUSE  Schreibrecht des Betriebsrats, die Intelligence-Funktionen seines Betriebs zu PAUSIEREN
                 (nur setzen, nie aufheben; Aufheben hat nur die Leitung). Vorgabe AN; nur genau `aus` schaltet ab
                 (dann 403 wie früher).
   -------------------------------------------------------------------------- */
export const kiBetriebsratPauseAn = () => process.env.CENTRIC_KI_BR_PAUSE !== "aus";

/* Plan-Gutachten (WP-I34, F18): Vorgabe AN (seit 17.12.2026); nur genau `aus` pausiert die Route (404). */
export const gutachtenSchalterAn = () => process.env.CENTRIC_GUTACHTEN_AN !== "aus";

/* --------------------------------------------------------------------------
   MONATSABSCHLUSS SEGMENTWEISE (WP-48.7, Stufe a) — Vorgabe AUS

   CENTRIC_ABSCHLUSS_SEGMENTWEISE  Abschließen, Wiederöffnen und Lohnexport
                 lesen unter der Raumsperre nur den Kern und die Monatsscherben
                 des Jahres bis zum Monat und schreiben Kern + die Scherbe des
                 Monats über den Segmentschreiber (WP-48.2). Ergebnis auf der
                 Platte gleich dem vollen Weg (pruefungen/wp48-7-abschluss-segmentweise.test.js).
                 Aus: der bisherige volle Weg, unverändert. Kein neuer Weg und
                 kein neues Recht; eingeschaltet wird erst nach der Messung auf
                 Staging (WP-48.9) und Betreiberfreigabe.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const abschlussSegmentweiseAn = () => process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE === "true";

/* --------------------------------------------------------------------------
   MONATSABSCHLUSS OHNE SPERRE RECHNEN (WP-48.7, Stufe b) — Vorgabe AUS

   CENTRIC_ABSCHLUSS_OHNE_SPERRE  Nur zusammen mit CENTRIC_ABSCHLUSS_SEGMENTWEISE.
                 Abschließen, Wiederöffnen und Lohnexport lesen Kern + Monate
                 des Jahres bis zum Monat OHNE Raumsperre als Schnappschuss
                 (Stand, Epoche) und rechnen dort; die Sperre gilt nur für
                 „unverändert seit dem Schnappschuss?" und das Schreiben
                 (compare-and-set). Bei Änderung höchstens 3 Versuche, danach
                 der gesperrte Weg der Stufe a. Ergebnis gleich dem vollen Weg
                 (pruefungen/wp48-7-stufe-b.test.js). Aus — oder Stufe a aus —:
                 unverändert. Kein neuer Weg, kein neues Recht.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const abschlussOhneSperreAn = () => abschlussSegmentweiseAn() && process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE === "true";

/* --------------------------------------------------------------------------
   STEMPELN SEGMENTWEISE (W136, Variante a2 aus docs/acc45/STEMPELPFAD.md) — Vorgabe AUS

   CENTRIC_STEMPEL_SEGMENTWEISE  POST /api/stempeln liest unter der Raumsperre
                 nur den Kern und die Monatsscherben des Stempelfensters
                 (laufender Monat und Vormonat, lib/stempel-segmentweise.mjs)
                 und schreibt Kern + berührte Scherben über den Segmentschreiber.
                 Ergebnis auf der Platte gleich dem vollen Weg
                 (pruefungen/w136-stempel-segmentweise.test.js). Die Raumsperre
                 bleibt. Aus: der bisherige volle Weg, unverändert. Kein neuer
                 Weg und kein neues Recht; eingeschaltet wird erst nach Messung
                 und Betreiberfreigabe.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const stempelSegmentweiseAn = () => process.env.CENTRIC_STEMPEL_SEGMENTWEISE === "true";

/* --------------------------------------------------------------------------
   KONTROLLIERTER LÖSCHWEG (F23, W179, docs/acc45/F23-LOESCHWEG.md) — Vorgabe AUS

   CENTRIC_LOESCHWEG_KONTROLLIERT  Löschlauf je Kategorie statt alles oder nichts
                 (gesperrte Kategorie wird mit Grund gemeldet, das Übrige gelöscht),
                 Sperrmenge im Löschbuch für das Nachspielen nach einer
                 Wiederherstellung, später Standort-Löschung und Anonymisierung im
                 abgeschlossenen Monat mit Prüfvermerk. Aus: alles wie bisher.
                 CENTRIC_DATENSCHUTZLAUF bleibt davon unberührt (Vorgabe vorschau).
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const loeschwegKontrolliertAn = () => process.env.CENTRIC_LOESCHWEG_KONTROLLIERT === "true";

/* --------------------------------------------------------------------------
   KLÄRUNGSFRIST FÜR KORREKTURANTRÄGE IN EIGENER SACHE (W193 = F12 Variante C) — Vorgabe AN (19.12.2026, § 6.6 klaerung-zeitablauf=JA)

   CENTRIC_KORREKTUR_KLAERUNGSFRIST  Ein Antrag „offen – Klärung“ (W78 F4) trägt eine
                 Frist bis zum dritten Monatsabschluss ab dem betroffenen Monat; danach
                 nur der nachträgliche Klärungsweg mit Begründung. Kein Zeitablauf
                 genehmigt (GENEHMIGT_DURCH_ZEITABLAUF = false). Der Betreiberweg
                 (/api/korrektur-betreiberfreigabe) ist für gewöhnliche Fälle gesperrt
                 (409 BETREIBERWEG_GESPERRT); es bleibt der Notweg „datenrettung“. Hinweise
                 im Antrag, im Monatsabschluss und bei Lohnexport/Lohnfreigabe
                 (lib/korrektur-klaerungsfrist.mjs).
                 Vorgabe AN; nur genau `aus` schaltet ab (dann alles wie W78 F4).
   -------------------------------------------------------------------------- */
export const klaerungsfristAn = () => process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST !== "aus";

/* --------------------------------------------------------------------------
   JArbSchG § 13 — FREIZEIT DER JUGENDLICHEN (W205, A-7; E7.2 verbindlich hart) — Vorgabe AUS

   CENTRIC_JARBSCHG13_HINWEIS  Alt-/Kompatibilitätsschalter (nur genau `true`). Der Server meldet ihn weiter im
                 GET /api/bestand (`jugendFreizeitHinweis: true`), die Oberfläche übernimmt ihn (src/speicher.js).
                 Seit Betreiberentscheidung E7.2 (2026-12-31) gilt die konservative 12-Stunden-Grenze (720 min) für
                 Jugendliche (< 18 am Schichttag, Europe/Berlin) dauerhaft HART als Sperre über alle Planungs-, Prüf-,
                 Tausch-, Ersatz-, Selbstplanungs- und Übernahmepfade — unabhängig von diesem Schalter.
                 Lesen in lib/jarbschg13.mjs (läuft auch in der Oberfläche).
   -------------------------------------------------------------------------- */
export { jugendfreizeitAn } from "./jarbschg13.mjs";

/* --------------------------------------------------------------------------
   GESCHÜTZTES REGELREGISTER DER AUFBEWAHRUNGSREGELN (W210, N-07 a) — Vorgabe AUS

   CENTRIC_REGELREGISTER_SCHREIBEN  Öffnet die Betreiber-Endpunkte GET /api/regelregister und POST /api/regelregister-aendern
                 (lib/regelregister.mjs): Ansicht, Auswirkungsvorschau und Änderung der Regelfassungen — nur der Betreiber, frische
                 Sitzung, eingerichteter zweiter Faktor, frischer Code, Pflichtbegründung, Rechtsgrundlage, Karenz von 30 Tagen.
                 Das Register WIRKT NICHT auf `darf`, den Löschlauf oder das Zurückspielen: Eine bestätigte Fassung löscht
                 nichts, solange eine produktive Löschwirkung nicht gesondert freigegeben ist (Konstante in regelregister.mjs, aus).
                 Aus: beide Wege 404.
                 HARTE BEDINGUNG vor LOESCHWIRKUNG_FREIGEGEBEN = true (Review W210 M1): Anker der Hashkette außerhalb der Ablage nach dem
                 Muster kontowiderrufbuch.mjs, samt Test „Register mit 2 Fassungen, Stand mit 1 zurückspielen → 503 oder Anker weicht ab“
                 (docs/acc45/ABSCHLUSS-ABGLEICH.md, Abschnitt N-07). Ohne Anker bringt eine zurückgespielte Sicherung unbemerkt einen älteren Stand.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const regelregisterSchreibenAn = () => process.env.CENTRIC_REGELREGISTER_SCHREIBEN === "true";

/* --------------------------------------------------------------------------
   KLÄRUNGSBERICHT FÜR DIE LOHNBUCHHALTUNG (W212, N-05 a) — Vorgabe AN (19.12.2026, § 6.6 klaerung-zeitablauf=JA)

   CENTRIC_KLAERUNGSBERICHT  Öffnet GET /api/klaerungsbericht?monat=JJJJ-MM (lib/klaerungsbericht.mjs): ein eigener, datensparsamer
                 Bericht der ungeklärten Fälle in eigener Sache (F12 Variante C), dem Exportstand des Monats zugeordnet (Revision,
                 Abdruck, Hash). Nur lesend; nur Personen, die den Lohnexport freigeben dürfen (freigabeBerechtigte, wie die
                 bestehende Lohnfreigabe — keine neuen Rechte); nur der eigene Betrieb. Das DATEV-Exportformat bleibt unverändert.
                 Vorgabe AN; nur genau `aus` schaltet ab (dann 404).
   -------------------------------------------------------------------------- */
export const klaerungsberichtAn = () => process.env.CENTRIC_KLAERUNGSBERICHT !== "aus";

/* --------------------------------------------------------------------------
   VERTRAGSDATEN IN DER BETREIBERKONSOLE (W215, N-07 c) — Vorgabe AUS

   CENTRIC_VERTRAGSDATEN  Öffnet GET /api/vertraege und POST /api/vertrag-aendern (lib/vertragsstatus.mjs, vertragsstatus-ablage.mjs):
                 Lesen der Vertragsdatensätze je Kundenbetrieb und Setzen eines Übergangs (Testbetrieb, aktiv, gekündigt,
                 Vertragsende, Abwicklung, Prüfung, abgeschlossen) — nur der Betreiber, frische Sitzung, eingerichteter zweiter
                 Faktor, frischer Code bei jedem Schreiben, Pflichtvermerk, Hashkette als Historie. Betreiberablage, nicht im
                 Betriebsbestand. Das Vertragsende löst KEINE Löschung aus; die Frist S-9 bleibt eine rechtliche Prüfung.
                 Die Einzelansicht zeigt dazu Laufzeit (Nr. 65/66) Termine nach Vertragsende (Nr. 70) und Zahlungsstufen je Rechnung (Nr. 63) — nur Anzeige.
                 Ebenso nur Anzeige (lib/vertragsankuendigung.mjs): Termine einer Preisankündigung (Nr. 69) und angekündigte
                 Unterauftragsverarbeiter (Nr. 73, heute keine).
                 Nr. 75: GET/POST /api/vertragsunterlagen (Leitung) nur, wenn zusätzlich im Code eine Fassung von AGB und AVV
                 freigegeben ist (lib/vertragsannahme.mjs, heute keine).
                 Nr. 67/WP-I35: GET/POST /api/selbstbuchung (Leitung) nur, wenn zusätzlich die Freigabe im Code steht
                 (lib/selbstbuchung.mjs SELBSTBUCHUNG_FREIGEGEBEN, heute aus).
                 Aus: beide Wege 404.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const vertragsdatenAn = () => process.env.CENTRIC_VERTRAGSDATEN === "true";

/* --------------------------------------------------------------------------
   PLAN-NACHTRAG (F31 b, W189, lib/plan-nachtrag.mjs) — Vorgabe AUS

   CENTRIC_PLAN_NACHTRAG  Vergangene Abweichungen (vor gestern) ändern sich über
                 das Speichern nur mit ausdrücklichem Plan-Nachtrag (Grund je
                 Zelle, Eintrag im Nachtragsprotokoll), in abgeschlossenen Monaten
                 nur über die Korrekturrevision; sonst 409 ABWEICHUNG_VERGANGEN.
                 Aus: alles wie bisher.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const planNachtragAn = () => process.env.CENTRIC_PLAN_NACHTRAG === "true";

/* --------------------------------------------------------------------------
   GET /api/bestand ALS STROM (W144, docs/acc45/TEILPUT-STUFE2.md Abschnitt 9) — Vorgabe AUS

   CENTRIC_BESTAND_STROM  Die Antwort von GET /api/bestand wird in Häppchen
                 serialisiert und als Strom ausgeliefert (lib/nachgeben.mjs,
                 jsonStrom); die Bytezahl für die Lesebremse zählt dieselben
                 Häppchen, ohne den Text zu bauen. Text, Status und Kopfzeilen
                 byte-gleich zum bisherigen Weg (pruefungen/w144-get-strom.test.js).
                 Aus: JSON.stringify in einem Stück wie bisher. Kein neuer Weg,
                 kein neues Recht; eingeschaltet wird erst nach Messung und
                 Betreiberfreigabe.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const bestandStromAn = () => process.env.CENTRIC_BESTAND_STROM === "true";

/* --------------------------------------------------------------------------
   LESEFENSTER (WP-48.8, docs/acc45/WP48-TEILSPEICHERUNG.md 2.5 und 7.13) — Vorgabe AN (19.12.2026, § 7.1)

   CENTRIC_BESTAND_FENSTER  GET /api/bestand?von=JJJJ-MM&bis=JJJJ-MM liefert den Kern und von den Monatsfeldern nur
                 die Monate im Fenster (dazu `fenster` und die Versionen ALLER Segmente in `teile`);
                 GET /api/bestand/monat/JJJJ-MM lädt einen Monat nach. Nur für Rollen, die den Teilweg nutzen, und nur
                 zusammen mit CENTRIC_TEILSPEICHERUNG (sonst ist die Antwort der volle Bestand und trägt kein `fenster`).
                 Der ETag einer Fensterantwort ist kein gültiger Voll-PUT-Stand (Endung „-fenster“).
                 An: `fenster.monate` nennt alle Monate der vollen Sicht, `fensterAngebot: true` steht in jeder Antwort mit
                 `teile`; die Oberfläche (src/app/lesefenster.js, 7.14) lädt damit Fenster und Rest und rechnet nur auf
                 der vollständigen Sicht.
                 Aus: von und bis werden ignoriert, /api/bestand/monat/… antwortet wie jeder unbekannte Pfad (404);
                 alles byte-gleich zum bisherigen Weg.
   Vorgabe AN (W46-Benchmark fenster-c auf realer Prod-Konfiguration); nur genau `aus` schaltet ab.
   -------------------------------------------------------------------------- */
export const bestandFensterAn = () => process.env.CENTRIC_BESTAND_FENSTER !== "aus";

/* --------------------------------------------------------------------------
   PERSONALIMPORT (IMP-1…IMP-4) — Vorgabe AUS

   CENTRIC_IMPORT_AKTIV  alle Wege /api/import/* (upload, analyse, vorschau,
                 uebernahme, verwerfen). Aus: server.mjs antwortet 404, bevor
                 ein Rumpf gelesen wird; der Handler selbst prüft denselben
                 Schalter als erste Anweisung (kein Parser-Kindprozess, kein
                 Vorgang, kein Schreiben). Der Schalter der Oberfläche
                 (`IMPORT_DATEI_AKTIV` in src/lib/import-schnittstelle.js) ist
                 nur Anzeige und schützt den Server nicht; GET /api/bestand meldet
                 deshalb `importAktiv: true` bei aktivem Schalter (fail-closed:
                 ImportDatei/ImportSchicht zeigen sonst IMPORT_AUS_TEXT ohne 404).
                 Einschalten erst nach der Prüfung IMP-9 §13 und Betreiberfreigabe.
   Nur genau `true` schaltet ein; „TRUE", „1", „yes", „true " und alles andere bleiben aus.
   -------------------------------------------------------------------------- */
export const importAn = () => process.env.CENTRIC_IMPORT_AKTIV === "true";

/* --------------------------------------------------------------------------
   ANALYSE HISTORISCHER DIENSTPLÄNE (IMP-7) — Vorgabe AUS

   CENTRIC_IMPORT_PLANMUSTER  Importart `planhistorie` in /api/import (nur zusammen mit
                 CENTRIC_IMPORT_AKTIV): Eine Tabelle Personalnummer | Datum | Dienst wird
                 hochgeladen und auf wiederkehrende Muster (Zykluslängen, Modellkandidaten)
                 ausgewertet. Rein lesend: nichts wird gespeichert, kein Plan verändert, die
                 Übernahme antwortet 422. Aus: die Art ist unbekannt (400 ART_UNBEKANNT), ein
                 offener Vorgang dieser Art antwortet 404. Gelesen wird bei jeder Anfrage.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const planmusterAn = () => process.env.CENTRIC_IMPORT_PLANMUSTER === "true";

/* --------------------------------------------------------------------------
   HILFE-ASSISTENT (WP-I23, F9) — Vorgabe SUCHE (19.12.2026, § 6.7)

   CENTRIC_HILFE_ASSISTENT  aus | suche (Vorgabe bei nicht gesetzter Variable) | an
     aus    der Weg /api/hilfe/frage antwortet 404, die Oberfläche zeigt nichts
     suche  die Hilfe-Suche über den festen Hilfekorpus; es wird nie ein Modell
            gefragt und nirgends von „KI“ gesprochen
     an     wie suche; zusätzlich darf das Gateway (WP-I13) eine Antwort aus
            genau diesen Hilfetexten formulieren — nur, wenn dort ein Gateway
            eingehängt ist (Einhängepunkt im Hilfe-Modul der Intelligence; heute keines)
   Gelesen wird bei jeder Anfrage; jeder andere ausdrücklich gesetzte Wert bedeutet aus.
   -------------------------------------------------------------------------- */
export const hilfeModus = () => {
  const w = process.env.CENTRIC_HILFE_ASSISTENT;
  if (w === undefined) return "suche";
  return w === "suche" || w === "an" ? w : "aus";
};

/* --------------------------------------------------------------------------
   PFLEGE DER SCHICHTMODELLE JE PERSON (IMP-6 Oberfläche, P2-24 B, Betreiberentscheidung 2026-11-20) — Vorgabe AUS

   CENTRIC_SCHICHTMODELL_PFLEGE  Nur die Anzeige: Ist er an, meldet GET /api/bestand
                 `schichtmodellPflege: true`, und die Oberfläche zeigt unter „Schichtfolge“
                 den Abschnitt „Schichtmodelle je Person“. Aus: kein Abschnitt; gespeicherte
                 Modelle und Zuordnungen bleiben im Bestand und gehen beim Speichern unverändert
                 mit. Der Schreibweg des Servers (Rechte, Prüfungen, historischer Schutz,
                 Protokoll) ist unabhängig vom Schalter und bleibt unverändert (Begründung:
                 docs/acc45/IMP-6-MEHRFACHMODELLE.md, Abschnitt „Schalter“). Kein neuer Weg,
                 kein neues Recht. Einschalten erst mit Betreiberfreigabe.
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const schichtmodellPflegeAn = () => process.env.CENTRIC_SCHICHTMODELL_PFLEGE === "true";

/* --------------------------------------------------------------------------
   PLANWIRKUNG DER SCHICHTMODELLE JE PERSON (IMP-6, ENTSCHEIDUNGSLISTE P2-4 Punkt 6) — Vorgabe AN (19.12.2026, § 7.3 schichtmodell-wirkung=JA)

   CENTRIC_SCHICHTMODELL_WIRKUNG  Ist er an (Vorgabe; nur genau `aus` schaltet ab), rechnet die Planrechnung je Person und Tag
                 mit dem zugeordneten Schichtmodell (server/lib/fachpruefung.mjs,
                 planDienst): Wechsel am Folgetag mit eigener Zykluslänge und eigenem
                 Versatz, Lücke = kein Dienst aus einem Modell (Q5), Überschneidung =
                 „uneindeutig“ (nie still gewählt). Aus: die Planrechnung bleibt
                 byte-gleich zum Stand ohne Modelle (pruefungen/imp6-planwirkung.test.js).
                 STAND PR 2 (Verdrahtung): verbunden über server/lib/schichtmodell-
                 wirkung.mjs (Planrechnung des Servers, Auslöser der Schutzrechnung,
                 Ersatzvorschlag) und GET /api/bestand `schichtmodellWirkung: true` —
                 nur an Rollen mit vollständiger Sicht (Planung, Leitung, Kundenrolle);
                 die Oberfläche rechnet dann Plan, Aktionen, Urlaubskonto und Änderungen
                 gegenüber der Freigabe nach den Modellen. Teilrollen (Beschäftigte,
                 Schichtverantwortung, Betriebsrat) bekommen den vom Server gerechneten
                 Dienst (`schichtfolgeServer`, lib/schichtfolge-teilrollen.mjs; gebaut, #436).
                 Offline-Merker (Vorbedingung 5) und Wiederherstellen-Bericht (P2-26 A) gebaut.
                 Auskunft P2-25 C gebaut. Stichtag P2-27 B gebaut: CENTRIC_SCHICHTMODELL_WIRKUNG_AB
                 (unten; E-9: Monatserster ab 2027-01-01). P2-28 B gebaut (keine Quote auf das eigene
                 Modell, Teilzeitprofil nach Modell). Gebaut sind auch P2-24 b (Fassungen mit Gültigkeitsbeginn), P2-29 B,
                 P2-30 B und P2-31 B (docs/acc45/ABSCHLUSS-ABGLEICH.md, A-3); offen bleibt nur die Klärung des Restkanals von
                 P2-29 mit dem Datenschutzbeauftragten. Je Betrieb gilt die Freigabeliste (CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE):
                 Ein Betrieb ohne Freigabe oder ohne festgeschriebenen Beginn rechnet in allen Wegen wie bei AUS, auch für
                 Teilrollen (schichtfolge-teilrollen.mjs). Liste: docs/acc45/RELEASE-UNFERTIG.json, Eintrag schichtmodell-wirkung.
                 Deploy-Hinweis „Clients neu laden“.
   Vorgabe AN; nur genau `aus` schaltet ab. Stichtag (_AB >= 2027-01-01) und Freigabeliste (_BETRIEBE) bleiben fail-closed.
   -------------------------------------------------------------------------- */
export const schichtmodellWirkungAn = () => process.env.CENTRIC_SCHICHTMODELL_WIRKUNG !== "aus";

/* --------------------------------------------------------------------------
   STICHTAG DER PLANWIRKUNG (ENTSCHEIDUNGSLISTE P2-27, Betreiberentscheidung 2026-11-25: Variante B)

   CENTRIC_SCHICHTMODELL_WIRKUNG_AB  JJJJ-MM-TT (ein Kalendertag; Leerzeichen am Rand werden entfernt). Die
                 Planwirkung gilt nur für Tage ab diesem Tag; davor rechnet die Planrechnung wie bei AUS
                 (Betriebsfolge). Beim Einschalten frühestens auf den Tag nach dem Einschalten setzen und danach
                 nicht mehr verschieben (ein späteres Vorziehen rechnete Tage zwischen altem und neuem Stichtag um).
                 Fehlt der Wert oder ist er ungültig, wirkt CENTRIC_SCHICHTMODELL_WIRKUNG (Vorgabe an) NICHT (fail-closed):
                 schichtmodellWirkungWirksam ist dann falsch, und /einrichten warnt.
                 Betreiberentscheidung E-9 (2026-12-03): nur zukünftig, frühestens 2027-01-01, ab dem ersten
                 geeigneten Monat — der Stichtag ist deshalb immer der Erste eines Monats und nie vor
                 SCHICHTMODELL_WIRKUNG_FRUEHESTENS; jeder andere Wert gilt als ungültig (fail-closed). Welcher Monat
                 geeignet ist (weder abgeschlossen noch freigegeben noch veröffentlicht), ermittelt vor dem Setzen
                 werkzeug/schichtmodell-wirkungsbeginn.mjs auf einer Datenkopie.
   -------------------------------------------------------------------------- */
export const SCHICHTMODELL_WIRKUNG_FRUEHESTENS = "2027-01-01";
/** @typedef {{ wirkungAn: boolean, wirkungAbRoh: string | null, wirkungAb: string | null, wirkungWirksam: boolean, betriebe: { eintraege: Map<string, string>, ungueltig: number } }} SchichtmodellSnapshotDaten */
/** @type {WeakMap<object, SchichtmodellSnapshotDaten>} */
const SNAPSHOT_DATEN = new WeakMap();
/** @type {SchichtmodellSnapshotDaten | null} */
let _schichtmodellAktiv = null;
/** @type {string | undefined | null} */
let _abRohLetzter = null;
/** @type {string | null} */
let _abRohWert = null;
/** @type {string | null} */
let _abWert = null;
const _schichtmodellAbRohLesen = () => {
  const roh = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
  if (roh === _abRohLetzter) return _abRohWert;
  const v = String(roh ?? "").trim();
  /** @type {string | null} */
  let erg = null;
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) {
    const y = Number(v.slice(0, 4));
    const mo = Number(v.slice(5, 7));
    const d = Number(v.slice(8, 10));
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d) erg = v;
  }
  const ab = erg !== null && erg.endsWith("-01") && erg >= SCHICHTMODELL_WIRKUNG_FRUEHESTENS ? erg : null;
  _abRohWert = erg;
  _abWert = ab;
  _abRohLetzter = roh;
  return erg;
};
/** Der Stichtag aus der Umgebung, wenn er zulässig ist (Kalendertag, Erster eines Monats, ≥ 2027-01-01), sonst null. */
export const schichtmodellWirkungAb = () => {
  if (_schichtmodellAktiv !== null) return _schichtmodellAktiv.wirkungAb;
  _schichtmodellAbRohLesen();
  return _abWert;
};
/** Der gesetzte Stichtag als Kalendertag ohne die E-9-Regeln (nur für die Warnung in /einrichten), sonst null. */
export const schichtmodellWirkungAbRoh = () => {
  if (_schichtmodellAktiv !== null) return _schichtmodellAktiv.wirkungAbRoh;
  return _schichtmodellAbRohLesen();
};
/** Wirkt die Planwirkung am Server? Schalter nicht `"aus"` (`!== "aus"`, Vorgabe an) UND gültiger Stichtag. */
export const schichtmodellWirkungWirksam = () => {
  if (_schichtmodellAktiv !== null) return _schichtmodellAktiv.wirkungWirksam;
  return schichtmodellWirkungAn() && schichtmodellWirkungAb() !== null;
};

/* --------------------------------------------------------------------------
   FREIGABE JE BETRIEB (W71 P6 (1) [S]; Betreiberentscheidung 03.12. §3: „Stichtag je Betrieb … Der 01.02.2027 gilt nur
   für Prüfbetrieb A, nicht pauschal“; ABSCHLUSS-ABGLEICH A-3 Nr. 3)

   CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE  Einträge „<raum>/<betrieb>=JJJJ-MM-01“, getrennt durch Komma oder Leerraum.
                 Nur genannte Betriebe werden festgeschrieben und wirken (schichtmodell-sperre.mjs); alle anderen sind
                 gesperrt — auch wenn CENTRIC_SCHICHTMODELL_WIRKUNG (Vorgabe an) und …_AB gesetzt sind. Fehlt die Liste oder ist
                 sie leer, wirkt die Planwirkung in KEINEM Betrieb (fail-closed). Der Stichtag je Eintrag folgt den
                 E-9-Regeln (Erster eines Monats, frühestens SCHICHTMODELL_WIRKUNG_FRUEHESTENS); es gilt der spätere von
                 …_AB und Eintrag. Ungültige Einträge und widersprüchliche Doppelnennungen zählen nicht (/einrichten warnt).
                 Beispiel Prüfbetrieb A: CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<raumA>/<betriebA>=2027-02-01
                 Wird ein Eintrag entfernt, ist der Betrieb wieder gesperrt; sein festgeschriebener Beginn bleibt gespeichert.
   -------------------------------------------------------------------------- */
const FREIGABE_RAUM = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
const FREIGABE_BETRIEB = /^[A-Za-z0-9_.:-]{1,80}$/;
/** @type {string | undefined | null} */
let _betriebeLetzter = null;
/** @type {{ eintraege: Map<string, string>, ungueltig: number }} */
let _betriebeWert = Object.freeze({ eintraege: new Map(), ungueltig: 0 });
const _schichtmodellWirkungBetriebeAusUmgebung = () => {
  const rohUmgebung = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
  if (rohUmgebung === _betriebeLetzter) return _betriebeWert;
  /** @type {Map<string, string>} */ const eintraege = new Map();
  /** @type {Set<string>} */ const fehlerhaft = new Set();
  /** @type {Set<string>} */ const widerspruch = new Set();
  let ungueltig = 0;
  for (const roh of String(rohUmgebung ?? "").split(/[\s,]+/).filter(Boolean)) {
    const m = /^([^/=]+)\/([^/=]+)=(.*)$/.exec(roh);
    const k = m && FREIGABE_RAUM.test(m[1]) && FREIGABE_BETRIEB.test(m[2]) ? `${m[1]}/${m[2]}` : null;
    const tag = m ? m[3] : "";
    const gueltigerTag = /^\d{4}-(0[1-9]|1[0-2])-01$/.test(tag) && tag >= SCHICHTMODELL_WIRKUNG_FRUEHESTENS;
    if (!k || !gueltigerTag) {
      ungueltig++;
      if (k) {
        fehlerhaft.add(k);
        if (eintraege.has(k)) { eintraege.delete(k); widerspruch.add(k); ungueltig++; }
      }
      continue;
    }
    if (widerspruch.has(k)) { ungueltig++; continue; }
    if (fehlerhaft.has(k)) { widerspruch.add(k); ungueltig++; continue; }
    if (eintraege.has(k) && eintraege.get(k) !== tag) { eintraege.delete(k); widerspruch.add(k); ungueltig += 2; continue; }
    eintraege.set(k, tag);
  }
  const erg = Object.freeze({ eintraege, ungueltig });
  _betriebeWert = erg;
  _betriebeLetzter = rohUmgebung;
  return erg;
};
const _schichtmodellWirkungBetriebeLesen = () => (_schichtmodellAktiv !== null ? _schichtmodellAktiv.betriebe : _schichtmodellWirkungBetriebeAusUmgebung());
/** Die gültigen Freigaben je Betrieb ("raum/betrieb" → Stichtag) und die Zahl der verworfenen Einträge. */
export const schichtmodellWirkungBetriebe = () => {
  const c = _schichtmodellWirkungBetriebeLesen();
  return { eintraege: new Map(c.eintraege), ungueltig: c.ungueltig };
};
/** Der Stichtag der Freigabe dieses Betriebs in diesem Raum, sonst null (nicht freigegeben). */
export const schichtmodellWirkungBetriebStichtag = (/** @type {any} */ raum, /** @type {any} */ betrieb) =>
  (typeof raum === "string" && betrieb !== undefined && betrieb !== null
    ? _schichtmodellWirkungBetriebeLesen().eintraege.get(`${raum}/${String(betrieb)}`) ?? null : null);
/** Einmaliges, opakes, fail-closed Snapshot-Token der Schichtmodell-Schalter für einen synchronen Rechenlauf (Nutzdaten liegen privat in SNAPSHOT_DATEN). */
export function schichtmodellSchalterLesen() {
  const wirkungAn = schichtmodellWirkungAn();
  const wirkungAbRoh = _schichtmodellAbRohLesen();
  const wirkungAb = _abWert;
  const betriebe = _schichtmodellWirkungBetriebeAusUmgebung();
  const daten = Object.freeze({
    wirkungAn,
    wirkungAbRoh,
    wirkungAb,
    wirkungWirksam: wirkungAn && wirkungAb !== null,
    betriebe,
  });
  const token = Object.freeze({});
  SNAPSHOT_DATEN.set(token, daten);
  return token;
}
/**
 * Führt `fn` synchron mit einem zuvor per `schichtmodellSchalterLesen()` gelesenen Snapshot-Token aus und stellt danach
 * (auch bei Fehlern) den vorigen Zustand sofort wieder her. Fremde/ungültige Objekte werden fail-closed abgewiesen.
 * @template T
 * @param {ReturnType<typeof schichtmodellSchalterLesen>} snap
 * @param {() => T} fn
 * @returns {T}
 */
export function mitSchichtmodellSchalter(snap, fn) {
  if (!snap || typeof snap !== "object" || !SNAPSHOT_DATEN.has(snap)) throw new TypeError("Ungültiger Schalter-Snapshot.");
  const vor = _schichtmodellAktiv;
  _schichtmodellAktiv = /** @type {SchichtmodellSnapshotDaten} */ (SNAPSHOT_DATEN.get(snap));
  try { return fn(); } finally { _schichtmodellAktiv = vor; }
}
/* --------------------------------------------------------------------------
   KALENDER-FEEDS: UMSTELLUNG DER ALTFEEDS (W80 F6 [S]; Betreiberentscheidung 04.12.2026 15:00, F6) — Vorgabe AN (19.12.2026, § 7.4 kalender-umstellung=JA)

   CENTRIC_KALENDER_UMSTELLUNG  Vorgabe AN (nur genau `aus` schaltet ab): Statusweg GET /kalender/umstellung (Stichtag,
                 Zahl der Altlinks — Hinweis in den Einstellungen mit Wechselweg) und die Sperre der Altfeeds (Feed ohne
                 Herkunft, vor WP-24) ab dem Stichtag ihres Betriebs. Aus: alles wie bisher.
   CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE  Einträge „<raum>/<betrieb>=JJJJ-MM-TT“, getrennt durch Komma oder Leerraum. Ein
                 Stichtag vor KALENDER_UMSTELLUNG_FRUEHESTENS (25.12.2026), ein ungültiger Tag und widersprüchliche
                 Doppelnennungen zählen nicht. Ohne Eintrag hat der Betrieb keinen Stichtag (Altfeeds liefern weiter).
                 Die Sperre löscht nichts: Schalter aus oder Eintrag entfernt = wie vorher.
   -------------------------------------------------------------------------- */
/* W81 F9 [S] (Betreiberentscheidung 04.12.2026 15:00 F9): Berichtigung nach Art. 16 DSGVO für Daten ausgeschalteter
   Branchenmodule als Nachtrag (server/lib/modul-berichtigung.mjs, POST /api/modul-berichtigung). Aus: wie bisher (der
   Ausnahmeweg überschreibt). Nur genau `true`; produktive Freigabe erst nach Datenschutzprüfung. */
export const modulBerichtigungAn = () => process.env.CENTRIC_BERICHTIGUNG_NACHTRAG === "true";

export const KALENDER_UMSTELLUNG_FRUEHESTENS = "2026-12-25"; /* NEU-3B (24.12.2026): rein org. Vorlauf vorgezogen; Altfeeds bleiben bis je-Betrieb-Eintrag aktiv. */
export const kalenderUmstellungAn = () => process.env.CENTRIC_KALENDER_UMSTELLUNG !== "aus";
const kalenderTagGueltig = (/** @type {string} */ v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
};
/** Die gültigen Stichtage je Betrieb ("raum/betrieb" → JJJJ-MM-TT); verworfen: `ungueltig` (alle), davon `form` (Form oder
    Kalendertag), `zuFrueh` (vor KALENDER_UMSTELLUNG_FRUEHESTENS) und die widersprüchlich doppelt genannten Betriebe. */
export const kalenderUmstellungBetriebe = () => {
  /** @type {Map<string, string>} */ const eintraege = new Map();
  /** @type {Set<string>} */ const fehlerhaft = new Set();
  /** @type {Set<string>} */ const widerspruch = new Set();
  let ungueltig = 0, form = 0, zuFrueh = 0;
  for (const roh of String(process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE ?? "").split(/[\s,]+/).filter(Boolean)) {
    const m = /^([^/=]+)\/([^/=]+)=(.*)$/.exec(roh);
    const k = m && FREIGABE_RAUM.test(m[1]) && FREIGABE_BETRIEB.test(m[2]) ? `${m[1]}/${m[2]}` : null;
    const tag = m ? m[3] : "";
    const formFehler = !k || !kalenderTagGueltig(tag);
    if (formFehler || tag < KALENDER_UMSTELLUNG_FRUEHESTENS) {
      ungueltig++;
      if (formFehler) form++; else zuFrueh++;
      if (k) {
        fehlerhaft.add(k);
        if (eintraege.has(k)) { eintraege.delete(k); widerspruch.add(k); ungueltig++; }
      }
      continue;
    }
    if (widerspruch.has(k)) { ungueltig++; continue; }
    if (fehlerhaft.has(k)) { widerspruch.add(k); ungueltig++; continue; }
    if (eintraege.has(k) && eintraege.get(k) !== tag) { eintraege.delete(k); widerspruch.add(k); ungueltig += 2; continue; }
    eintraege.set(k, tag);
  }
  return { eintraege, ungueltig, form, zuFrueh, widerspruch };
};
/** Nacharbeit W80 (1): Warnungen für /einrichten/umgebung — wie wirkungsfreigabeWarnungen (schichtmodell-sperre.mjs). */
export function kalenderUmstellungWarnungen() {
  const l = kalenderUmstellungBetriebe();
  const aus = [];
  const n = (x) => `${x} ${x === 1 ? "Eintrag" : "Einträge"}`;
  if (l.form > 0)
    aus.push(`${n(l.form)} in CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE ungültig (Form <raum>/<betrieb>=JJJJ-MM-TT mit einem Kalendertag): `
      + "für diese Betriebe gilt kein Stichtag, ihre Altfeeds liefern weiter.");
  if (l.zuFrueh > 0)
    aus.push(`${n(l.zuFrueh)} in CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE vor dem ${KALENDER_UMSTELLUNG_FRUEHESTENS} (frühester Stichtag, `
      + "Betreiberentscheidung F6): zählt nicht, kein Stichtag.");
  if (l.widerspruch.size > 0)
    aus.push(`CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE nennt Betriebe widersprüchlich doppelt (${[...l.widerspruch].join(", ")}): `
      + "für sie gilt kein Stichtag.");
  if (kalenderUmstellungAn() && l.eintraege.size === 0)
    aus.push("CENTRIC_KALENDER_UMSTELLUNG ist an, aber kein Betrieb hat einen Stichtag (CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE leer oder "
      + "ohne gültigen Eintrag): Altfeeds liefern weiter, der Hinweis nennt kein Datum.");
  return aus;
}
/** Der Umstellungsstichtag dieses Betriebs in diesem Raum — nur bei eingeschaltetem Schalter, sonst null. */
export const kalenderUmstellungStichtag = (/** @type {any} */ raum, /** @type {any} */ betrieb) =>
  (kalenderUmstellungAn() && typeof raum === "string" && betrieb !== undefined && betrieb !== null
    ? kalenderUmstellungBetriebe().eintraege.get(`${raum}/${String(betrieb)}`) ?? null : null);

/* Eine Freigabe nur nach Betriebskennung (in irgendeinem Raum) gibt es nicht mehr (Opus-Review W71): Die Laufzeit
   kennt den Raum der Anfrage (wirkungsraum.mjs) und fragt schichtmodellWirkungBetriebStichtag(raum, betrieb). */

/* --------------------------------------------------------------------------
   LOHNVORBEREITUNG (W9-Lohn, Betreiberentscheidung 03.12. §5, Abgleich A-5) — Vorgabe jeweils AUS

   Jeder Schritt, der Verhalten ändert, hat einen eigenen Schalter. Nur genau `true` schaltet ein. Eingeschaltet wird
   erst nach fachlicher Abnahme und Betreiberfreigabe. Gespeicherte Angaben (etwa eine Lohnart mit Quelle) bleiben bei
   AUS im Bestand und wirken weiter, wo sie eingefroren sind — der Schalter steuert nur, ob sie sich neu setzen lassen.

   CENTRIC_LOHNARTEN_EDITOR  Editor der Lohnarten je Betrieb mit Quelle, Gültigkeit und Änderungshistorie; W71 S6: ebenso die Zuschlagsregeln
                             (POST /api/zuschlagsregeln, Verlauf vom Server; der allgemeine Schreibweg ändert sie dann nicht)
                 (POST /api/lohnarten, lib/lohnarten.mjs). Aus: 404, Lohnarten bleiben Betreiberstamm.
   -------------------------------------------------------------------------- */
export const lohnartenEditorAn = () => process.env.CENTRIC_LOHNARTEN_EDITOR === "true";
/** W9-Lohn 3: Lohnart 1200 (Mehrarbeit) wahlweise als Monatszuwachs statt Kontostand. Aus: immer Kontostand. */
export const mehrarbeitWahlAn = () => process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL === "true";
/** W9-Lohn 4: Zuschlagsbasis je Zuschlagsart (Anwesenheit, Arbeitszeit, belegter Tarif). Aus: Anwesenheit wie bisher. */
export const zuschlagsbasisAn = () => process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS === "true";
/** W9-Lohn 5: Zweite Freigabe auch beim ersten Lohnexport (Revision 1). Aus: eine Leitung bestätigt wie bisher. */
export const zweiteFreigabeAn = () => process.env.CENTRIC_LOHN_ZWEITE_FREIGABE === "true";
/** W9-Lohn 6: Storno und Neubuchung als Form des Korrekturexports. Aus: nur die Differenzkorrektur. */
export const stornoAn = () => process.env.CENTRIC_LOHN_STORNO === "true";
/** W9-Lohn 7: Folgemonate mit veraltetem Kontostand nach einer Korrektur kennzeichnen. Nur genau "true". */
export const folgemonateAn = () => process.env.CENTRIC_LOHN_FOLGEMONATE === "true";
/** W9-Lohn 8: Klärungsvorgang für nicht reproduzierbare Zeilen. Nur genau "true". */
export const klaerungAn = () => process.env.CENTRIC_LOHN_KLAERUNG === "true";

/* --------------------------------------------------------------------------
   S7 NACH BETREIBERENTSCHEIDUNG 04.12.2026 NR. 8 (W47) UND 04.12.2026 09:00 NR. 1 (W52) — zweite Freigabe als Standard

   CENTRIC_LOHN_FREIGABE_STANDARD_AB  (Variante C, 01.01.2027: OHNE WIRKUNG, wird nicht mehr gelesen; erzeugt keine Frist.) Das
                 Vier-Augen-Prinzip (zweite Freigabe des ersten Lohnexports, Storno und Neubuchung, Kennzeichnung veralteter
                 Folgemonate) verwaltet der Betrieb selbst — siehe unten. Die Einzelschalter (genau `true`) wirken daneben
                 unverändert für alle Monate.
   CENTRIC_LOHN_AUSNAHME_GESETZLICH  Ausnahmeweg bei genau einer freigabeberechtigten Person: nur für Korrekturrevisionen mit
                 Anlass „gesetzlich“, mit Pflichtbegründung und Protokoll (lib/monatsabschluss.mjs abschliessen). Nur genau
                 `true`; vor der Aktivierung gesonderte sicherheitliche und fachliche Prüfung (Nr. 8).
   CENTRIC_LOHN_FREIGABE_PERSON  Einzelrecht „Lohnfreigabe“ (W52, lib/lohnfreigabe-person.mjs): Die Leitung gibt es einer
                 einzelnen Person der Planung; sie darf dann die zweite Freigabe geben (lohnexport-freigeben,
                 korrektur-freigeben) und zählt zu den Freigabeberechtigten. Nur genau `true`; aus: kein Weg, gespeicherte
                 Rechte wirken nicht.
   -------------------------------------------------------------------------- */
/* Betreiberentscheidung 01.01.2027 (Variante C, ersetzt W52 vom 04.12.2026 Nr. 1): Das Vier-Augen-Prinzip bei der Lohnabrechnung
   verwaltet der Kundenbetrieb selbst (POST /api/lohnfreigabe-vieraugen, lib/lohn-standard.mjs). Es gibt keine Mindestvorankündigung,
   keine Beschränkung auf den 1. Kalendertag, keine Verschiebung auf den übernächsten Monat und keinen Betreiberweg im Kundenprozess.
   Der Umgebungswert CENTRIC_LOHN_FREIGABE_STANDARD_AB erzeugt KEINE Frist mehr und wird nicht mehr gelesen.

   Datenformat (einstellungen.lohnFreigabeStandard, Serverfeld — der Client setzt es nie; lohnfreigabeAusGespeichert):
     { schema: 2, regeln: [{ version, aktiv, wirksamAb (ISO), wirksam, ab?, am, von?, begruendung? }], protokoll: [...], verlauf?: [altes W52-Protokoll] }
   Altformat (lesend weiter gültig): { ab: "JJJJ-MM", eingefuehrtAm, von, verlauf, zurueckgenommen? } = eine Regel „aktiv“ ab dem ersten
   Tag des Monats `ab` (Berlin), Regelversion 0. Eine Regel gilt für Abschlussvorgänge, die ab ihrem Wirksamkeitszeitpunkt BEGINNEN. */
const MONAT_JJJJ_MM = /^\d{4}-(0[1-9]|1[0-2])$/;
const istObjekt_ = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Beginn (00:00 Europe/Berlin) des Kalendertags JJJJ-MM-TT in ms seit 1970 (UTC); NaN bei ungültigem Tag. @param {string} tag */
export function berlinTagBeginnMs(tag) {
  const t = typeof tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tag) ? tag.split("-").map(Number) : null;
  if (!t) return NaN;
  for (const stunden of [1, 2]) {
    const ms = Date.UTC(t[0], t[1] - 1, t[2], 0) - stunden * 3600000;
    if (new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).startsWith(`${tag} 00:00`)) return ms;
  }
  return NaN;
}
/**
 * Die Regeln des Betriebs (Vier-Augen-Prinzip), aufsteigend nach Wirksamkeitszeitpunkt: { version, aktiv, wirksamAbMs, wirksamAb, am, alt? }.
 * Liest das neue Format (regeln) und das Altformat (ab/zurueckgenommen). Ungültige Einträge zählen nicht.
 * @param {any} m
 * @returns {{version: number, aktiv: boolean, wirksamAbMs: number, wirksamAb: string, am: string|null, alt?: boolean, ab?: string}[]}
 */
export function lohnRegeln(m) {
  const e = m && typeof m === "object" && istObjekt_(m.einstellungen) ? m.einstellungen.lohnFreigabeStandard : null;
  if (!istObjekt_(e)) return [];
  if (Array.isArray(e.regeln)) {
    return e.regeln.filter((r) => istObjekt_(r) && Number.isInteger(r.version) && r.version >= 0 && typeof r.aktiv === "boolean"
      && typeof r.wirksamAb === "string" && Number.isFinite(Date.parse(r.wirksamAb)))
      .map((r) => ({ version: r.version, aktiv: r.aktiv, wirksamAbMs: Date.parse(r.wirksamAb), wirksamAb: r.wirksamAb, am: typeof r.am === "string" ? r.am : null,
        ...(r.wirksam === "altformat" && typeof r.ab === "string" && MONAT_JJJJ_MM.test(r.ab) ? { alt: true, ab: r.ab } : {}) }))
      .sort((a, b) => a.wirksamAbMs - b.wirksamAbMs || a.version - b.version);
  }
  if (istObjekt_(e.zurueckgenommen) || typeof e.ab !== "string" || !MONAT_JJJJ_MM.test(e.ab)) return [];
  const ms = berlinTagBeginnMs(`${e.ab}-01`);
  return Number.isFinite(ms)
    ? [{ version: 0, aktiv: true, wirksamAbMs: ms, wirksamAb: new Date(ms).toISOString(), am: typeof e.eingefuehrtAm === "string" ? e.eingefuehrtAm : null, alt: true, ab: e.ab }]
    : [];
}
/** Die Regel, die zum Zeitpunkt `ms` (ms seit 1970) galt: { aktiv, version, seit }. Ohne Regel: nicht aktiv, Version 0.
    Eine Einführung im Altformat (W52, `ab`) gilt wie bisher für Abrechnungsmonate ab `ab` (mit `monat`); ohne Monat nach dem Zeitpunkt.
    @param {any} m @param {number} ms @param {any} [monat] Abrechnungsmonat JJJJ-MM, wenn bekannt */
function lohnRegelEintragZu(m, ms, monat) {
  let gilt = null;
  for (const r of lohnRegeln(m)) {
    const wirkt = r.alt === true && typeof monat === "string" && MONAT_JJJJ_MM.test(monat) && r.ab ? monat >= r.ab : r.wirksamAbMs <= ms;
    if (wirkt) gilt = r;
  }
  return gilt;
}
export function lohnRegelZu(m, ms, monat) {
  const gilt = lohnRegelEintragZu(m, ms, monat);
  return gilt ? { aktiv: gilt.aktiv, version: gilt.version, seit: gilt.wirksamAb } : { aktiv: false, version: 0, seit: null };
}
/**
 * Hat der Betrieb eine bereits wirksame, explizite Variante-C-Regel (`einstellungen.lohnFreigabeStandard.regeln`, kein Altformat)?
 * Dann bestimmt diese kundenseitige Entscheidung neue Abschlussvorgänge — globale Einzelschalter (ZWEITE_FREIGABE, STORNO,
 * FOLGEMONATE) erzeugen keine Zwangssperre dagegen. Ohne explizite Kundenregel bleiben Einzelschalter abwärtskompatibel wirksam.
 * @param {any} m @param {Date|number} [jetzt] @param {any} [monat]
 */
export function hatExpliziteWirksameLohnRegel(m, jetzt = new Date(), monat) {
  const ms = jetzt instanceof Date ? jetzt.getTime() : Number(jetzt);
  const gilt = lohnRegelEintragZu(m, ms, monat);
  return !!gilt && gilt.alt !== true;
}
/**
 * Effektiv für neue Vorgänge geltender Stand (Variante C + Abwärtskompatibilität für Betriebe ohne explizite Regel):
 * { aktiv, version, seit, explizit }.
 * @param {any} m @param {Date} [jetzt] @param {any} [monat]
 */
export function lohnRegelEffektiv(m, jetzt = new Date(), monat) {
  const ms = jetzt.getTime();
  const gilt = lohnRegelEintragZu(m, ms, monat);
  if (gilt && gilt.alt !== true) return { aktiv: gilt.aktiv, version: gilt.version, seit: gilt.wirksamAb, explizit: true };
  const basis = gilt ? { aktiv: gilt.aktiv, version: gilt.version, seit: gilt.wirksamAb } : { aktiv: false, version: 0, seit: null };
  return { ...basis, aktiv: basis.aktiv || zweiteFreigabeAn(), explizit: false };
}
/** Die heute (jetzt) geltende Regel. @param {any} m @param {Date} [jetzt] @param {any} [monat] */
export const lohnRegelJetzt = (m, jetzt = new Date(), monat = undefined) => lohnRegelZu(m, jetzt.getTime(), monat);
/** Gilt das Vier-Augen-Prinzip im Betrieb für NEUE Abschlussvorgänge jetzt? (Die Regel hängt am Vorgangsbeginn; `monat` zählt nur für Einführungen im Altformat, die wie bisher nach Abrechnungsmonat wirken.)
    @param {any} m @param {any} [monat] @param {Date} [jetzt] */
export const lohnStandardFuer = (m, monat, jetzt = new Date()) => lohnRegelJetzt(m, jetzt, monat).aktiv;
const abschlussEintragVon = (m, monat) => {
  const a = m && typeof m === "object" && istObjekt_(m.monatsabschluss) && typeof monat === "string" ? m.monatsabschluss[monat] : null;
  return istObjekt_(a) ? a : null;
};
/**
 * Die Regel eines bestehenden Abschlussvorgangs: die beim Beginn festgeschriebene (eintrag.regel); ein Vorgang ohne Festschreibung
 * (vor Variante C begonnen) bekommt die Regel, die zu seinem Beginn galt (Zeitpunkt des Eintrags). Null ohne Vorgang.
 * @param {any} m @param {any} monat @returns {{zweiteFreigabe: boolean, version: number, festgeschrieben: boolean}|null}
 */
export function vorgangsRegel(m, monat) {
  const e = abschlussEintragVon(m, monat);
  if (!e) return null;
  if (istObjekt_(e.regel) && typeof e.regel.zweiteFreigabe === "boolean")
    return { zweiteFreigabe: e.regel.zweiteFreigabe, version: Number.isInteger(e.regel.version) ? e.regel.version : 0, festgeschrieben: true };
  const t = Date.parse(String(e.am));
  const r = Number.isFinite(t) ? lohnRegelZu(m, t, monat) : { aktiv: true, version: 0 };   // ohne lesbaren Beginn: streng
  return { zweiteFreigabe: r.aktiv, version: r.version, festgeschrieben: false };
}
/**
 * Läuft im Betrieb ein Vorgang, der die zweite Freigabe verlangt (abgeschlossen oder offen, Lohnexport noch nicht bestätigt)?
 * Solange das so ist, darf der Rangschutz nicht fallen (Rollenwechsel, Austritte) — auch nach einer Deaktivierung.
 * @param {any} m
 */
export function zweiteFreigabeLaeuft(m) {
  const a = m && typeof m === "object" && istObjekt_(m.monatsabschluss) ? m.monatsabschluss : {};
  return Object.keys(a).some((monat) => {
    const e = a[monat];
    if (!istObjekt_(e) || istObjekt_(e.lohnexport) || e.lohnexportiert === true) return false;
    const v = vorgangsRegel(m, monat);
    return v !== null && v.zweiteFreigabe === true;
  });
}
/** Gilt das Vier-Augen-Prinzip im Betrieb jetzt oder trägt es ein laufender Vorgang? Für monatsunabhängige Wege (Oberfläche, Personenpflege). @param {any} m */
export const lohnStandardJetzt = (m) => lohnStandardFuer(m, undefined) || zweiteFreigabeLaeuft(m);
/**
 * Verlangt der BESTEHENDE Vorgang des Monats (Lohnexport bestätigen/freigeben) die zweite Freigabe? Die festgeschriebene Regel
 * des Vorgangs hat Vorrang (Umgehungsschutz: eine spätere Deaktivierung nimmt die zweite Freigabe nie; eine explizite Kundenregel
 * wird durch globale Einzelschalter nicht nachträglich übersteuert). Ohne Vorgang gilt bei expliziter wirksamer Kundenregel diese,
 * sonst Einzelschalter oder Altformat.
 * @param {any} m @param {any} monat
 */
export const zweiteFreigabeFuer = (m, monat) => {
  const v = vorgangsRegel(m, monat);
  if (v !== null) {
    if (v.festgeschrieben && (v.zweiteFreigabe === true || v.version > 0)) return v.zweiteFreigabe;
    return zweiteFreigabeAn() ? true : v.zweiteFreigabe;
  }
  if (hatExpliziteWirksameLohnRegel(m, new Date(), monat)) return lohnStandardFuer(m, monat);
  return zweiteFreigabeAn() || lohnStandardFuer(m, monat);
};
/**
 * Beginnt jetzt ein Abschluss: Ein noch nicht exportierter, wiedergeöffneter Vorgang mit zweiter Freigabe behält sie immer
 * (nie absenkbar). Sonst gilt eine explizite wirksame Kundenregel vor dem globalen Einzelschalter; ohne sie bleibt der Einzelschalter
 * abwärtskompatibel wirksam. @param {any} m @param {any} monat @param {Date} [jetzt]
 */
export const zweiteFreigabeBeiAbschluss = (m, monat, jetzt = new Date()) => {
  const v = vorgangsRegel(m, monat);
  if (v !== null && v.zweiteFreigabe === true) return true;
  if (hatExpliziteWirksameLohnRegel(m, jetzt, monat)) return lohnStandardFuer(m, monat, jetzt);
  return zweiteFreigabeAn() || lohnStandardFuer(m, monat, jetzt);
};
/** Die Regel, die ein Abschluss/eine Korrektur beim Beginn festschreibt: { version, zweiteFreigabe, am }. @param {any} m @param {any} monat @param {Date} [jetzt] */
export function regelFuerBeginn(m, monat, jetzt = new Date()) {
  return { version: lohnRegelJetzt(m, jetzt, monat).version, zweiteFreigabe: zweiteFreigabeBeiAbschluss(m, monat, jetzt), am: jetzt.toISOString() };
}
/** @param {any} m @param {any} monat */
export const stornoFuer = (m, monat) => (hatExpliziteWirksameLohnRegel(m, new Date(), monat)
  ? lohnStandardFuer(m, monat) : (stornoAn() || lohnStandardFuer(m, monat)));
/** @param {any} m @param {any} monat */
export const folgemonateFuer = (m, monat) => (hatExpliziteWirksameLohnRegel(m, new Date(), monat)
  ? lohnStandardFuer(m, monat) : (folgemonateAn() || lohnStandardFuer(m, monat)));
/** Ausnahmeweg für gesetzliche Berichtigungen (Nr. 8). Nur genau "true"; Vorgabe aus. */
export const ausnahmeGesetzlichAn = () => process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH === "true";
/** Einzelrecht „Lohnfreigabe“ (W52). Nur genau "true"; Vorgabe aus. */
export const lohnfreigabePersonAn = () => process.env.CENTRIC_LOHN_FREIGABE_PERSON === "true";

/**
 * Was GET /api/bestand der Oberfläche über die Lohnschalter sagt — nur die eingeschalteten, sonst null (keine Angabe).
 * Nur für Leitung, Planung und Kundenrolle; die übrigen sehen Lohnarten und Abschlussaktionen ohnehin nicht.
 * W52: Der Standard gilt je Betrieb — `m` ist der eigene Betrieb der Sitzung (ohne: nur die Einzelschalter).
 * @param {string} rolle
 * @param {any} [m]
 * @returns {Record<string, true> | null}
 */
export function lohnSchalterFuer(rolle, m = null) {
  if (!["leitung", "planer", "kunde"].includes(String(rolle))) return null;
  /** @type {Record<string, true>} */
  const aus = {};
  const explizit = m ? hatExpliziteWirksameLohnRegel(m) : false;
  if (lohnartenEditorAn()) aus.lohnartenEditor = true;
  if (mehrarbeitWahlAn()) aus.mehrarbeitWahl = true;
  if (zuschlagsbasisAn()) aus.zuschlagsbasis = true;
  if (explizit ? lohnStandardJetzt(m) : (zweiteFreigabeAn() || lohnStandardJetzt(m))) aus.zweiteFreigabe = true;
  if (explizit ? lohnStandardFuer(m) : (stornoAn() || lohnStandardFuer(m))) aus.storno = true;
  /* Variante C: Die Verwaltung des Vier-Augen-Prinzips steht Rollen mit org.edit immer offen (kein Umgebungsschalter). */
  if (rolle === "leitung" || rolle === "kunde") aus.vierAugen = true;
  if (klaerungAn()) aus.klaerung = true;
  if (ausnahmeGesetzlichAn()) aus.ausnahmeGesetzlich = true;
  if (lohnfreigabePersonAn()) aus.freigabePerson = true;
  return Object.keys(aus).length ? aus : null;
}

/* --------------------------------------------------------------------------
   B3-3 SELBSTSTART PERSONENGEBUNDEN (KENNUNG-E-5, Option A; P18-SCHNITT B-3) — Vorgabe AUS

   CENTRIC_SELBSTSTART_PERSONENGEBUNDEN  POST /starten gibt genau EINEN Code aus: den der Leitung, gebunden an die
                 Leitungsperson. Kein Planungscode und keine weiteren Rollencodes, auch wenn der Rumpf sie verlangt;
                 die Leitung lädt Personen nach ihrer Anmeldung persönlich ein (WP-18, /api/einladung).
                 Aus: unverändert (Leitung, Planung, Zusatzrollen, je Code eine Platzhalterperson, W1-L1).
                 Wirkt nur beim Anlegen; bestehende Codes und Betriebe bleiben unberührt. Nur genau `true`.
   -------------------------------------------------------------------------- */
export const selbststartPersonengebundenAn = () => process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN === "true";

/* --------------------------------------------------------------------------
   KONTOWIEDERHERSTELLUNG MIT HINTERLEGTER VERTRETUNG (E7-W) — Vorgabe AUS

   CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG  Betriebe mit weniger als zwei freigabeberechtigten Leitungen (außer dem
                 Träger) benennen eine Vertretung (Rolle `freigabe`, nur Verlustweg, nie eine Sitzung); Wege
                 /api/vertretung/* (Nr. 1 vom 04.12.2026: Rückrufweg, Betreibervermerk, Gegenzeichnung). Wirkt nur
                 zusammen mit dem Verlustweg samt Ablösebuch (Z10; kontowiederherstellung-zugang.mjs, vertretungswegAn). Aus: die Wege
                 antworten 404, ein Code der Rolle `freigabe` ist unbekannt (403), Fälle wie vor E7-W.
                 docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
/** @param {Record<string, string|undefined>} [env] */
export const kontowiederherstellungVertretungSchalter = (env = process.env) =>
  env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG === "true";

/* --------------------------------------------------------------------------
   TARIFWECHSEL MIT ZUSTIMMUNG (W85 F2) — Vorgabe AUS

   CENTRIC_TARIFWECHSEL_ZUSTIMMUNG  Ein Tarifwechsel geht nur über POST /api/tarifwechsel: Betreiber mit eingerichtetem zweitem
                 Faktor und frischem Code, Bezug auf die Zustimmung des Kunden, wirksam frühestens ab dem Folgemonat, mit
                 Verlauf (`tarifVerlauf`, server/lib/preise.mjs). Der Betreiber-PUT ändert den Tarif nicht mehr (422), ein
                 neuer Betrieb nur mit bekanntem Tarif; Betreiber und Leitung (billing.view) lesen den Verlauf. Aus: der Weg
                 antwortet 404, Tarifwechsel per Betreiber-PUT wie bisher (W62). Rechnungen und Vorgabengrenze lesen den Tarif
                 des Monats in beiden Fällen aus dem Verlauf; ohne Verlauf (jeder Bestand, solange der Schalter nie an war)
                 ist das der vereinbarte Tarif wie bisher. Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const tarifwechselAn = () => process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG === "true";

/** W186 (F32, Opus-Korrektur c): Der Server begrenzt die Daten eines Betriebsrats OHNE Personenbindung auf seinen
    Geltungsbereich (sicht.mjs brGeltungFiltern, brGeltungTagFuer). Vorgabe aus, nur genau „true“: Codes aus der Oberfläche
    tragen `gruppe: null`, „ALLE“ setzt nur der Verwalter (/einrichten) — ohne Inventur verlören bestehende Betriebsratscodes
    sonst sofort alle Einzelpersonendaten (§ 80 BetrVG). Einschaltvoraussetzung: docs/acc45/F32-BR-GELTUNG.md. */
export const brGeltungServerAn = () => process.env.CENTRIC_BR_GELTUNG_SERVER === "true";

/* W211 (N-09 a, Betreiberentscheidung 06.12.2026): aggregierte Standardsicht für die Auswertungen der Vertretung (Betriebsrat,
   Personalrat, Mitarbeitervertretung). Nur genau "true"; Vorgabe aus. Setzt nur das Antwortkennzeichen `sichtStandard` (sicht.mjs);
   keine Erweiterung oder Beschneidung von Rechten, keine pauschale Aggregation des Bestands. Einschalten erst nach E-8. */
export const vertretungAggregiertAn = () => process.env.CENTRIC_VERTRETUNG_AGGREGIERT === "true";

/* W213 (N-04 b, Betreiberentscheidung 06.12.2026): Vorbereitungsschalter für die Zuständigkeiten der Vertretung. Nur genau "true"; Vorgabe aus.
   Erlaubt der Kundenleitung, die Zuständigkeit eines Betriebsratszugangs ohne Person VOR der Aktivierung der serverseitigen Begrenzung
   (CENTRIC_BR_GELTUNG_SERVER) festzulegen (`zustaendigkeitVorbereitet` am Zugang) und zeigt die Inventur. Ändert keine wirksamen Rechte:
   die Anmeldung und die Sicht lesen das Feld nicht; die Begrenzung öffnet er nicht. Einschalten erst nach E-8. */
/* W214 (N-09, Betreiberentscheidung 06.12.2026): Betriebseinstellung „Art der Vertretung“ (Betriebsrat, Personalrat, Mitarbeitervertretung)
   und die danach benannten Texte der Anwendung. Nur genau "true"; Vorgabe aus: Texte und Rechte bleiben byte-gleich, eine gespeicherte
   Einstellung wird weder ausgegeben noch geändert. Nur die Anzeige; Kennung, Rechte und Preis bleiben. Einschalten erst nach E-8. */
export const vertretungArtAn = () => process.env.CENTRIC_VERTRETUNG_ART === "true";

export const brZustaendigkeitVorbereitungAn = () => process.env.CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG === "true";

/* --------------------------------------------------------------------------
   MITBESTIMMUNGS-WORKFLOW (PB-29, M22 W8, § 9 D-04) — Vorgabe AUS

   CENTRIC_MITBESTIMMUNG_WORKFLOW  Öffnet GET und POST /api/mitbestimmung (server/funktionen/mitbestimmung.mjs, lib/mitbestimmung-weg.mjs):
                 formales Vorlage-, Zustimmungs- und Wirksamkeitsverfahren mit Hash-Kette; die Vertretung entscheidet, es gibt keine
                 Zustimmung durch Fristablauf. Technisch betriebsbereit; eingeschaltet wird je Umgebung durch den Betreiber.
                 Aus: der Weg antwortet 404, bevor ein Rumpf gelesen wird. Gelesen bei jeder Anfrage (lib/mitbestimmung-workflow.mjs).
   Nur genau `true` schaltet ein.
   -------------------------------------------------------------------------- */
export const mitbestimmungWorkflowSchalterAn = () => process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW === "true";

/* WP-I16: Betreiber-Notschalter der Intelligence-Funktionen (F1/F2, F3, F5, F6, F15, F18, Altplan-Vorschau F7A;
   beim Hilfe-Assistenten F9 nur das Modell; server/funktionen), alle oder einzelne Betriebe.
   Er sperrt nur, er schaltet nie etwas ein: die Konstanten der Wege und die Steuerung des Betriebs (Pause, Hauptschalter, Funktion)
   gelten unverändert daneben. Unbelegt, leer oder genau `false` = frei. Sonst Liste <raum>/<betrieb>; sobald EIN Eintrag nicht
   diese Form hat (auch `true`, `alle`, ein Tippfehler), sind alle Betriebe aus: ein Notschalter soll an keiner Schreibweise
   scheitern. Gelesen bei jeder Anfrage. Die normale Dienstplanung und der Planer (eigener Notschalter PLANER_AN) bleiben unberührt. */
export function kiNotschalterGreift(raum, betrieb) {
  const roh = String(process.env.CENTRIC_KI_NOTSCHALTER ?? "").trim();
  if (roh === "" || roh === "false") return false;
  const liste = roh.split(/[\s,]+/).filter(Boolean);
  if (!liste.length || !liste.every((e) => /^[^/=]+\/[^/=]+$/.test(e))) return true;
  if (typeof raum !== "string" || !raum.trim()
    || (typeof betrieb === "string" ? !betrieb.trim() : !(typeof betrieb === "number" && Number.isFinite(betrieb)))) return true;
  return liste.includes(`${raum}/${betrieb}`);
}
