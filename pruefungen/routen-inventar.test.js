/* ==========================================================================
   ROUTEN-INVENTAR — Pflicht-Sondenprüfung (interne Sicherheitsprüfung 2026-11)

   Bis hierher gab es keine Prüfung, die sagt: „Jeder Weg, den der Server
   annimmt, steht in der Rechtematrix und wird von mindestens einer Prüfung
   aufgerufen.“ rechtematrix-zeilen.test.js bindet die Datenklassen (§1) an
   den Code, sitzungsinventar.test.js das Lesen der Sitzung — ein neues
   `if (pfad === "x")` in daten.mjs oder ein neuer `config.path` lief aber
   ohne Zeile und ohne Sonde durch.

   Diese Prüfung liest die Wege aus dem Quelltext (config.path der
   Funktionen und die Wege, die server.mjs selbst beantwortet, z. B.
   /gesund; jeder Vergleich mit `pfad` in jeder Form: `pfad === "…"`,
   `'…' !== pfad`, `switch (pfad) { case "…": }`, `[…].includes(pfad)`,
   die PFADE-Listen und `pfad.startsWith("…")` — nach Entfernen der
   Kommentare, Review S4) und verlangt für JEDEN:
     1. einen Eintrag in INVENTAR unten (neuer Weg ohne Eintrag → rot),
     2. eine Zeile in RECHTEMATRIX.md (Weg in Backticks, auch als
        Platzhalter `…/*`) — oder eine ausdrücklich begründete Lücke,
     3. mindestens eine Datei unter pruefungen/, die den Weg aufruft,
        und die im Inventar genannten Sonden-Dateien müssen ihn enthalten.
   Ein Eintrag im Inventar, den es im Code nicht mehr gibt, ist ebenfalls rot.
   Sonden zählen nur außerhalb von Kommentaren. Zur Laufzeit: Ein unbekannter
   Unterweg jeder Präfix-Funktion antwortet 404 (auch mit gültiger Sitzung)
   — der Rückfall bleibt „gibt es nicht“, nie eine stille Antwort.

   Bekannte Lücken stehen in LUECKEN mit Grund; ihre Zahl ist festgeschrieben,
   damit eine neue Lücke eine bewusste Änderung dieser Datei braucht.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFile, readdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FUNKTIONEN = path.join(WURZEL, "server", "funktionen");

/** Weg → Sonden-Dateien (unter pruefungen/), die ihn aufrufen, auch mit
 *  einer Rolle, die es nicht darf, wo das sinnvoll ist. */
export const INVENTAR = {
  "/api/zugaenge": ["pentest.mjs", "sicherheit-intern.test.js"],
  "/api/raum-loeschen": ["pentest.mjs"],
  "/api/raum-loeschen-vorschau": ["w14-loeschvorschau.test.js"],   // W14: nur Betreiber, frisch, nur lesend
  "/api/zugaenge-uebersicht": ["rechte.mjs", "server.test.js", "si-p5-sonden.test.js"],
  "/api/zugaenge-gemeinsam": ["w61-b3-2-zugangsuebergang.test.js"],
  "/api/zugang-br-zustaendigkeit": ["w213-vorbereitung.test.js"],   // W213 (N-04 b): nur mit CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG (sonst 404); nur Leitung persönlich, eigener Betrieb, BR-Code ohne Person
  "/api/zugang-br-einheit": ["w198-br-einheit.test.js"],   // W198 (F32): nur mit CENTRIC_BR_GELTUNG_SERVER (sonst 404); nur Leitung persönlich, eigener Betrieb, BR-Code ohne Person; protokolliert   // B3-2 (Entscheidung 04.12. 11:00 Nr. 4): nur Leitung als Person, eigener Betrieb, nur lesend; alle anderen 403, ohne Sitzung 401
  "/api/zugang-sperren": ["rechte.mjs", "sitzungsbindung.test.js"],
  "/api/einladung": ["einladungen.test.js"],            // WP-18: Leitung stellt aus; Planung, Beschäftigte, Demo 403
  "/api/einladung/annehmen": ["einladungen.test.js"],   // WP-18: ohne Sitzung, einmalig
  "/api/einladung/liste": ["einladungen.test.js"],      // WP-18 (B2): nur Metadaten, nie das Token
  "/api/einladung/zugaenge": ["zugangsliste.test.js"],  // Entscheidung 12.12.2026 19:00 Nr. 6: Zugangsliste der Leitung, nur lesend; mit Identitätsklärung (Variante A)
  "/api/einladung/widerrufen": ["einladungen.test.js"], // WP-18 (B2): sperrt dauerhaft, Einlösen danach 410
  "/api/einladung/stapel": ["einladung-stapel.test.js"],   // Stapeleinladung der Leitung (nur mit CENTRIC_EINLADUNG_STAPEL, sonst 404); Rechte, Mandantentrennung, Bremse im Test
  "/api/einladung/faktorcode": ["e16-zweifaktor-pflicht.test.js"], // E-16: Ersteinrichtungscode für ein Konto des Betriebs
  "/api/vertretung/benennen": ["e7w-vertretung-http.test.js"],      // E7-W: Leitung benennt eine Vertretung (Schalter aus: 404)
  "/api/vertretung/bestaetigen": ["e7w-vertretung-http.test.js"],   // E7-W: immer 409 — nur verifizierter Rückruf (Betreiberentscheidung 03.12. abends)
  "/api/vertretung/widersprechen": ["e7w-vertretung-http.test.js"], // E7-W: jede Leitung des Betriebs; Betreiber 403
  "/api/vertretung/liste": ["e7w-vertretung-liste.test.js"],         // E7W-LISTE: Leitung liest die Benennungen des eigenen Betriebs
  "/api/vertretung/rueckrufweg-hinterlegen": ["e7w-nr1-rueckruf.test.js"], // Nr. 1: nur der einzige Betreiber, frischer Code
  "/api/vertretung/rueckrufweg-bestaetigen": ["e7w-nr1-rueckruf.test.js"],  // Nr. 1: Leitung des Betriebs, frische Bestätigung
  "/api/vertretung/rueckruf-vermerken": ["e7w-nr1-rueckruf.test.js"],       // Nr. 1: Betreiber vermerkt den Rückruf
  "/api/vertretung/gegenzeichnen": ["e7w-nr1-rueckruf.test.js"],            // Nr. 1: andere Leitung zeichnet gegen
  "/einladung": ["einladungen-oberflaeche.test.js"],    // WP-18 (B4): Einlöseseite, Referrer-Policy no-referrer
  "/einladung/": ["einladungen-oberflaeche.test.js"],   // W20 (B4): trailing-slash Variante, identisches no-referrer
  "/api/bestand-anlegen": ["rechte.mjs"],
  "/api/demos": ["demozugang.mjs"],
  "/api/demo": ["demozugang.mjs", "rollen-eintritt.test.js"],
  "/api/anmelden": ["betreiber-zweifaktor.test.js", "bremse-lokal.test.js"],
  "/api/abmelden": ["pentest.mjs", "rollen-failclosed.test.js"],
  "/api/bestand": ["abnahme-409.test.js", "pentest.mjs"],   // rechtematrix.test.js nannte den Weg nur im Kommentar (S4)
  "/api/bestand/monat": ["wp48-8-lesefenster.test.js"],   // WP-48.8: GET /api/bestand/monat/JJJJ-MM, nur lesend, Sicht der Rolle, eigene Lesebremse; Schalter CENTRIC_BESTAND_FENSTER (Vorgabe aus: 404)
  "/api/bestand/teile": ["wp48-teilweg.test.js"],   // WP-48.3 Teilspeicherung; Schalter CENTRIC_TEILSPEICHERUNG (Vorgabe aus: 404)
  "/api/loeschlauf": ["wp48-loeschlauf.test.js"],   // WP-48.4 Löschlauf der Leitung; Schalter CENTRIC_TEILSPEICHERUNG (Vorgabe aus: 404)
  "/api/br-auswertung": ["br-auswertung.test.js"],
  "/api/stempeln": ["datenintegritaet.test.js", "bremse-wp47.test.js"],   // stempel-datenschutz: nur Kommentar (S4)
  "/api/stempel-korrektur": ["korrekturworkflow.test.js", "rollen-failclosed.test.js"],
  "/api/korrektur-antrag": ["rollen-failclosed.test.js", "si-p5-sonden.test.js"],
  "/api/korrektur-entscheiden": ["rollen-failclosed.test.js"],
  "/api/korrektur-betreiberfreigabe": ["w78-f4-selbstkorrektur.test.js"],
  "/api/korrektur-datenrettungsauftrag": ["w193-klaerungsfrist.test.js"],   // W193 Nacharbeit: nur mit CENTRIC_KORREKTUR_KLAERUNGSFRIST (sonst 404); nur Leitung, Kennzeichen am Klärungsfall, kein Entscheid   // W78 F4: Antrag in eigener Sache im Ein-Personen-Betrieb; nur Betreiber, frischer Code, Grund, einmalig
  "/api/krankmeldung": ["rb2-krankmeldung.test.js"],                // RB-2: melden, vorläufig (SV), endgültig (Planung/Leitung)
  "/api/wachbuch": ["wachbuch-endpunkt.test.js", "wachbuch-endpunkt-registry.test.js"],   // WB-1: nur anhängen; LT/PL/MA mit Posten am Tag; Modul „geplant“ → 403
  "/api/objektbericht": ["objektbericht-endpunkt.test.js"],   // WP-19.3 M-OB1: nur lesend; nur Leitung und Planung (wirksame Rolle), nur bei wirkendem Modul (sonst 403), Betrieb aus der Sitzung; keine Personenfelder, kein Text; PDF/Weitergabe nicht
  "/api/zweiter-abschnitt-offen": ["gdalt-zweiter-abschnitt.test.js"],   // GD2-Altbestand: nur lesend, staff.edit, eigener Betrieb
  "/api/selbstauskunft-entscheiden": ["rollen-failclosed.test.js", "selbstauskunft.test.js"],   // WP-15
  "/api/bereichsprotokoll-archivieren": ["modul-bereichsplan-archiv.test.js", "modul-bereichsplan-archiv-sperre.test.js"],   // WP-19.4 E7: nur Leitung, frisch, nach Export (Prüfsumme); Entfernen gesperrt (423), solange ARCHIV_ENTFERNEN_FREIGEGEBEN nicht true
  "/api/lohnfreigabe-recht": ["s7-person-lohnfreigabe.test.js"],   // S7, W52: Einzelrecht Lohnfreigabe nur durch die Leitung (Person, zweiter Faktor, frisch), nur mit Schalter (sonst 404)
  "/api/modul-berichtigung": ["w81-f9-berichtigung.test.js"],   // W81 F9: Art. 16 als Nachtrag; nur Leitung mit zweitem Faktor und frischem Code, Betreiber 403; nur mit Schalter (sonst 404)
  "/api/regelregister": ["w210-regelregister-endpunkt.test.js"],   // W210 (N-07 a), dunkel (CENTRIC_REGELREGISTER_SCHREIBEN): aus 404; an: nur Betreiber mit zweitem Faktor, nur lesend, no-store
  "/api/regelregister-aendern": ["w210-regelregister-endpunkt.test.js"],   // W210 (N-07 a), dunkel wie regelregister; vorschau (nur Zahlen) und aendern (frischer Code, Vorschau-Hash, Pflichtbegründung, Rechtsgrundlage, Karenz 30 Tage); keine Löschwirkung
  "/api/vertraege": ["w215-vertraege-endpunkt.test.js"],   // W215 (N-07 c), dunkel (CENTRIC_VERTRAGSDATEN): aus 404; an: nur Betreiber mit zweitem Faktor, lesend
  "/api/vertragsunterlagen": ["vertrag-annahme-1213.test.js"],   // Nr. 75, dunkel (CENTRIC_VERTRAGSDATEN und freigegebene Fassung im Code): sonst 404; an: nur Leitung mit zweitem Faktor, eigener Betrieb
  "/api/selbstbuchung": ["selbstbuchung-1213.test.js"],   // Nr. 67/WP-I35, dunkel (CENTRIC_VERTRAGSDATEN und Freigabe im Code): sonst 404; an: nur Leitung mit zweitem Faktor, eigener Betrieb
  "/api/vertrag-aendern": ["w215-vertraege-endpunkt.test.js"],   // W215 (N-07 c), dunkel wie /api/vertraege: Anlegen und Übergang, frischer Code, Pflichtvermerk
  "/api/klaerungsbericht": ["w212-klaerungsbericht-endpunkt.test.js"],   // W212 N-05 a, dunkel (CENTRIC_KLAERUNGSBERICHT): aus 404; an: nur wer den Lohnexport freigeben darf, eigener Betrieb, nur lesend
  "/api/lohnfreigabe-wartend": ["w72-freigabeansicht.test.js"],
  "/api/identitaetsklaerungen": ["identitaetsklaerung.test.js", "identitaetsklaerung-raeume.test.js"],   // Variante A (12.12.2026 19:00 Nr. 6): offene Klärungen je Betrieb, auch in eigenen Räumen (Liste selbststarts), nur Betreiber mit zweitem Faktor
  "/api/identitaetsklaerung-oeffnen": ["identitaetsklaerung-raeume.test.js"],   // Liste ohne Namen (wie W72): Namen und Stände EINES Betriebs erst nach Öffnen mit frischem Code, Raum nur aus der Liste
  "/api/personentrennung": ["identitaetsklaerung.test.js", "identitaetsklaerung-raeume.test.js"],   // Variante A: Betreiber trennt verknüpfte Einträge, feste Auswahl, frischer Code
  "/api/identitaetsklaerung": ["identitaetsklaerung.test.js", "identitaetsklaerung-raeume.test.js"],     // Variante A: Bestätigen/Zurücknehmen, feste Auswahl, frischer Code   // W72: Liste der wartenden Vergaben ohne Namen, nur Betreiber mit zweitem Faktor, nur lesend, no-store; nur mit Schalter (sonst 404)
  "/api/lohnfreigabe-freigabeansicht": ["w62-w59-nacharbeit.test.js"],   // W62 (Nacharbeit W59 Nr. 1): Name und selbst bestätigter Kontakt der Zielperson, nur Betreiber mit frischem Code, nur lesend
  "/api/lohnfreigabe-betreiberfreigabe": ["w59-lohnrecht-betreiber.test.js"],   // W59 (Entscheidung 04.12. 11:00 Nr. 1): Betreiberfreigabe des Einzelrechts bei genau einer Leitung; nur Betreiber, frischer Code, vermerkter Nachweis; nur mit Schalter (sonst 404)
  "/api/lohnfreigabe-vieraugen": ["s7-person-lohnfreigabe.test.js"],   // Variante C (01.01.2027): Selbstverwaltung des Vier-Augen-Prinzips durch den Betrieb (org.edit, personengebunden, 2FA, frisch)
  "/api/lohnfreigabe-standard": ["s7-person-lohnfreigabe.test.js"],   // Variante C: nur noch Wiederherstellung aus signierter Quittung durch den Betreiber (2FA, frisch); Einführen/Zurücknehmen 409 STANDARD_KUNDENWEG
  "/api/preisversion": ["preise-wechselweg.test.js"],
  "/api/tarifwechsel": ["w85-f2-tarifwechsel.test.js"],   // W85 F2, dunkel (CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): nur Betreiber mit zweitem Faktor und frischem Code, Zustimmung Pflicht, ab Folgemonat   // Preisentscheidung 03.12. P-7, W14 M-2: nur Betreiber (frisch), Zustimmung Pflicht, Servertag; alle anderen Rollen 403 ohne Orakel, ohne Sitzung 401
  "/api/planer-vorschlag": ["intelligence-planer-uebernahme-aktion.test.js"],     // WP-I7 Stufe 2: nur Leitung/Planung; Notschalter PLANER_AN aus → planer-nicht-freigegeben
  "/api/planer-uebernahme": ["intelligence-planer-uebernahme-aktion.test.js"],    // WP-I7 Stufe 2: Patch nur abweichungen, ein Schreiben, 409 bei Konflikt
  "/api/planer-rueckgaengig": ["intelligence-planer-uebernahme-aktion.test.js"],  // WP-I7 Stufe 2: einmalig, nur Rechte (C-4)
  "/api/planer-rueckgaengig-liste": ["intelligence-planer-rueckgaengig-liste.test.js"],  // WP-I7 Stufe 3: nur lesen, nur Leitung/Planung, ohne Planer-Freigabe (C-4)
  "/api/planer-verbessern": ["intelligence-planer-verbessern-aktion.test.js"],              // WP-I9 PR-B: nur Leitung/Planung; Notschalter PLANER_AN aus → planer-nicht-freigegeben
  "/api/planer-verbessern-uebernahme": ["intelligence-planer-verbessern-aktion.test.js"],   // WP-I9 PR-B: Teilmenge am Server neu geprüft, ein Schreiben
  "/api/planer-verbessern-rueckgaengig": ["intelligence-planer-verbessern-aktion.test.js"], // WP-I9 PR-B: einmalig, beide Schlüssel unverändert
  "/api/planer-verbessern-ablehnen": ["intelligence-planer-verbessern-aktion.test.js"],     // WP-I9 PR-B: Ablehnung protokolliert, Liste entwertet
  "/api/planer-verbessern-rueckgaengig-liste": ["intelligence-planer-verbessern-rueckliste.test.js"], // WP-I9 PR-C: nur lesen, nur Leitung/Planung, eigener Betrieb, Sichtbarkeitssperre je Eintrag
  "/api/plan-entwurf": ["entwuerfe-p18-routen-sonde.test.js"],          // P18-7, dunkel: ENTWURFSMODELL_AN false → wie unbekannter Weg (404); an: plan.edit.all voll / plan.edit.unit Einheit
  "/api/plan-veroeffentlichen": ["entwuerfe-p18-routen-sonde.test.js"], // P18-3/4, dunkel: wie plan-entwurf; an: nur darfPlanFreigeben (Leitung, Planung)
  "/api/plan-sofort": ["entwuerfe-p18-routen-sonde.test.js"],          // P18-8, dunkel wie plan-entwurf; an: Rechte wie plan-entwurf, Bereichsregel SV und Frische (fachlich entwuerfe-p18-8a-sofort.test.js)
  "/api/plan-mitteilung-bestaetigen": ["w8-e13-bestaetigung.test.js"],  // E-13: nicht dunkel; nur darfPlanFreigeben, eigene Aufgabe, frische Sitzung; Monat ohne Freigabe 409
  "/api/einsatz-zusagen": ["entwuerfe-p18-11d-einsatz-live.test.js"], // P18 Entscheidung 4, ohne Schalter erreichbar (M-12 (a)), versionsbezogen dunkel; Berechtigung: markiertes Angebot der Planung an genau die Person der Sitzung (Herkunftsmarke nur durch den Server, H-3), kein plan.edit; fremd/unmarkiert = unbekannt (404)
  "/api/einsatz-absagen": ["entwuerfe-p18-11d-einsatz-live.test.js", "entwuerfe-p18-11-einsatz-zusagen.test.js"], // Koordinator 03.12., ohne Schalter erreichbar: angebotene Person lehnt ein markiertes Angebot ab; kein Plan, keine Version, kein Orakel (404)
  "/api/ausfallkette-status": ["p0c-ausfallkette.test.js"], // P0-C, dunkel (AUSFALLKETTE_AN false → 404); an: nur plan.edit.*, kein Demo/Sicherung/Intelligence/Platzhalter, ohne ausfallPersonId
  "/api/ausfallkette-steuern": ["p0c-ausfallkette.test.js"], // P0-C, dunkel (AUSFALLKETTE_AN false → 404); an: wie ausfallkette-status, frische Sitzung, Pause/Fortsetzen/Übernehmen/Abbruch/Notfall
  "/api/mitbestimmung": ["pb29-mitbestimmung-workflow-weg.test.js"], // PB-29 (D-04), dunkel (CENTRIC_MITBESTIMMUNG_WORKFLOW nur exakt true → 404); GET lesen: leitung/planer/betriebsrat; POST schreiben: Rollentrennung Leitung ↔ Vertretung (kein Demo/Altrolle kunde/Planer), kein Fristablauf-Ja
  "/api/mitbestimmungsnachweis": ["entwuerfe-p18-routen-sonde.test.js"], // A-4 (W7 c566308f), dunkel wie plan-entwurf; an: nur Leitung (org.edit + plan.publish) mit zweitem Faktor, frische Sitzung; Nachweis je Betrieb als neuer Stand, Verlauf nur angehängt
  "/api/entwurfsmodell-aktivierung": ["entwuerfe-p18-routen-sonde.test.js"], // A-4 (W7 c566308f), dunkel; an: Rechte wie mitbestimmungsnachweis; aktivieren nur mit gültigem Nachweis im genannten Stand und Rechtsgrundlage, zurücknehmen binnen 14 Tagen ohne Version > 1
  "/api/einsatzauswertung-aktivierung": ["e7-einsatzauswertung-optin.test.js"], // E7.3: PB-37-analoge Freischaltung für Einsatzauswertung/Nachweise je Betrieb (2FA, frisch, mit/ohne Vertretung); nur mit CENTRIC_EINSATZ_AUSWERTUNG === "true", sonst 404
  "/api/entwurfsmodell-migration": ["entwuerfe-p18-routen-sonde.test.js", "entwuerfe-p18-11m-migration-handler.test.js"], // P18-11 a/b (W33), dunkel; an: Rechte wie A-4; ohne bestaetigt Trockenlauf (lesend), mit bestaetigt die Migration (3.2/3.3, ENTWURF-E-3), nur aktivierter Betrieb, frische Sitzung
  "/api/entwurfsmodell-migration-rueckweg": ["entwuerfe-p18-routen-sonde.test.js", "entwuerfe-p18-11m-migration-handler.test.js"], // P18-11 c (W33), dunkel; an: Rechte wie A-4, frische Sitzung; 14 Kalendertage, nur ohne Version nach der Migration und ohne entgegenstehende Änderungen
  "/api/planer-auftrag": ["intelligence-planer-auftrag.test.js"],                           // B-4 Schritt 2: Stand/Abbruch nur für den eigenen Auftrag, fremd 404
  "/api/monatsabschluss": ["rollen-failclosed.test.js"],   // WP-16: abschliessen staff.edit, wiederoeffnen/lohnexport org.edit; Matrixzeile §2
  "/api/lohnarten": ["lohnvorbereitung-http-w9.test.js"],       // W9-Lohn 2, dunkel (CENTRIC_LOHNARTEN_EDITOR): aus 404; an: org.edit, sonst 403
  "/api/zuschlagsbasis": ["lohnvorbereitung-http-w9.test.js"],
  "/api/wiedereintritt": ["wiedereintritt-1213.test.js"],   // 13.12. Nr. 7B: nur Leitung und Probierraum; Planung 403, ohne Sitzung 401
  "/api/urlaubskonto": ["urlaubskonto-server.test.js"],  // Betreiberauftrag 13.12.: Rechte je Ereignistyp (org.edit, staff.edit, Person selbst), Verfall fest aus  // W9-Lohn 4, dunkel (CENTRIC_LOHN_ZUSCHLAGSBASIS): aus 404; an: org.edit, sonst 403
  "/api/zuschlagsregeln": ["w71-zuschlagsregeln.test.js"],      // W71 S6, dunkel (CENTRIC_LOHNARTEN_EDITOR): aus 404; an: org.edit, sonst 403
  "/api/zeit-bestaetigen": ["rollen-failclosed.test.js", "zeiterfassung.test.js"],   // stempel-datenschutz: nur Kommentar (S4)
  "/api/auskunft": ["dsgvo-server.test.js"],
  "/api/vollausgabe": ["pentest.mjs", "rollen-failclosed.test.js"],
  "/api/csv-export-audit": ["w42-s219-s311.test.js"],   // S3-11: rein protokollierendes CSV-Export-Audit ohne Nutzdaten/PII
  "/api/sicherungsschluessel": ["verwaltungswege.test.js", "sicherung.mjs", "si-p5-sonden.test.js"],
  "/api/sicherung": ["rollen-failclosed.test.js", "wiederherstellen-ui.test.js", "si-p5-sonden.test.js"],
  "/api/sicherungen": ["rollen-failclosed.test.js", "wiederherstellen-ui.test.js", "si-p5-sonden.test.js"],
  "/api/wiederherstellen": ["wiederherstellen-ui.test.js", "mandanten-session.test.js"],
  "/api/account/anmelden": ["anmeldung-http.test.js"],
  "/api/account/sitzung": ["anmeldung-http.test.js"],
  "/api/account/abmelden": ["anmeldung-http.test.js"],
  "/api/account/mitgliedschaften": ["betriebsauswahl.test.js"],
  "/api/account/betrieb": ["betriebsauswahl.test.js"],
  "/api/account/testbetrieb": ["konto-testbetrieb-http.test.js"],   // W5: Konto ohne Betrieb legt seinen einen Testbetrieb an; Matrixzeile /api/account/*
  "/api/account/passwort-vergessen": ["passwort-zuruecksetzen.test.js"],    // ohne Sitzung, immer gleiche Antwort
  "/api/account/passwort-zuruecksetzen": ["passwort-zuruecksetzen.test.js"], // ohne Sitzung, Einmal-Token
  "/api/registrierung": ["registrierung-http.test.js", "si-p5-sonden.test.js"],
  "/api/registrierung/verifizieren": ["registrierung-http.test.js", "si-p5-sonden.test.js"],
  "/api/registrierung/passwort": ["passwort-http.test.js", "si-p5-sonden.test.js"],
  "/api/registrierung/angebot": ["selbststart-vollstaendig.test.js", "si-p5-sonden.test.js"],   // SELBSTSTART-1: nur lesend; aus oder ohne freigegebenen Rechtstextstand 404
  /* E-10 Kontaktformular der Website (öffentlich, Schalter CENTRIC_KONTAKTFORMULAR, Vorgabe aus). */
  "/api/kontakt": ["kontakt-formular.test.js"],
  "/api/kontakt/marke": ["kontakt-formular.test.js"],
  "/api/kontakt/quittung": ["kontakt-formular.test.js"],
  "/einrichten": ["server.test.js"],
  "/einrichten/verwalter": ["zweifaktor.test.js"],
  "/einrichten/umgebung": ["zweifaktor.test.js"],
  "/einrichten/uebersicht": ["zweifaktor.test.js"],
  "/einrichten/wirkungsbeginn": ["zweifaktor.test.js"],   // M-6 (E-9): Wirkungsbeginn der Schichtmodelle je Betrieb, nur lesend
  "/einrichten/wirkungsvorpruefung": ["zweifaktor.test.js", "w71-p6-freigabe.test.js"],   // W71 P6 (2): Vorprüfung je Betrieb, nur lesend
  "/einrichten/datenrettung": ["w78-p6-restore.test.js"],   // W78 P6 (5): Freigabe EINER Datenrettung (Wiederherstellen ohne Variante B), nur mit eingerichtetem zweiten Faktor und frischem Code, Grund Pflicht, 1 h, einmalig
  "/einrichten/bindung": ["altcodes.test.js"],
  "/einrichten/zweifaktor": ["zweifaktor.test.js"],
  "/kalender/einrichten": ["kalender-rechte.test.js"],
  "/kalender/daten": ["kalender-rechte.test.js"],
  "/kalender/loeschen": ["kalender-rechte.test.js"],
  "/kalender/feed": ["kalender-feed-live.test.js"],
  "/kalender/umstellung": ["w80-f6-kalender-umstellung.test.js"],   // W80 F6: eigene Person, Zahlen; Leitung zusätzlich Zahl im Betrieb; Schalter aus: 404
  "/zustellung/senden": ["zustellung-rechte.test.js"],
  "/zustellung/anmelden": ["zustellung-rechte.test.js", "sicherheit-intern.test.js"],
  "/zustellung/abmelden": ["zustellung-rechte.test.js"],
  "/zustellung/schluessel": ["server.test.js"],
  "/zustellung/mailbestaetigung": ["mailbestaetigung.test.js"],             // E-9: Stand ja/nein; Schalter aus 404
  "/zustellung/mailbestaetigung/anfordern": ["mailbestaetigung.test.js"],   // E-9: nur eigene Adresse, Kontingente
  "/zustellung/mailbestaetigung/bestaetigen": ["mailbestaetigung.test.js"], // E-9: Code einmalig, nur dieselbe Person
  "/zustellung/status": ["mail-push-handler.test.js", "zustellung-rechte.mjs"],   // WP-30, eigener Zustellstatus
  "/zustellung/vertragsbenachrichtigungen": ["gruppe-g-rest.test.js"],   // BE-18/19: GET rein lesend, Betreiber + 2FA (ohne Demo), Schalter CENTRIC_VERTRAGSDATEN aus 404
  "/lage": ["rechte.mjs", "server.test.js", "si-p5-sonden.test.js", "nr32-lage-weg.test.js"],
  "/starten": ["starten.test.js", "si-p5-sonden.test.js"],
  "/starten/neu": ["starten.test.js", "si-p5-sonden.test.js"],
  "/starten/modus": ["w74-selbststart-modus.test.js"],   // W74 Z14/B3-3: nur GET, nur lesend; Selbststart aus 403
  "/gesund": ["prozesssperre.test.js"],
  "/api/import/upload": ["import-endpunkt.test.js", "import-sonden.test.js", "import-rumpfgrenze.test.js"],   // IMP-3: Leitung, Planung; Kunde, Betreiber 403; Rumpf bis 10 MB
  "/api/import/analyse": ["import-sonden.test.js", "import-rumpfgrenze.test.js"],       // IMP-3: fremder Vorgang 404; Rumpf bis 2 MB
  "/api/import/vorschau": ["import-sonden.test.js", "import-rumpfgrenze.test.js"],      // IMP-3: wie analyse
  "/api/import/uebernahme": ["import-sonden.test.js", "import-rumpfgrenze.test.js"],    // IMP-3: wie analyse, plus Bestätigungscode
  "/api/import/verwerfen": ["import-sonden.test.js", "import-rumpfgrenze.test.js"],     // IMP-3: wie analyse
  "/api/rueckmeldungen": ["rueckmeldungen-106-107.test.js"],   // 106/107: nur Pilotbetriebe, jede Person nur eigene; Betreiber zentral
  "/api/planhistorie": ["planhistorie-1b.test.js"],   // 1B: nur Leitung; Speichern nur mit PLANHISTORIE_FREIGEGEBEN und Importschaltern, sonst 404
  "/api/hilfe/status": ["hilfe-assistent-i23.test.js"],    // WP-I23: jede bekannte Rolle außer Betreiber; Schalter CENTRIC_HILFE_ASSISTENT
  "/api/hilfe/frage": ["hilfe-assistent-i23.test.js"],     // WP-I23: wie status, 404 bei Schalter aus; Frage nie gespeichert
  "/api/einsatzauswertung": ["einsatz-auswertung-n08c.test.js"],   // N08C: GET Auswertung nur Leitung persönlich, POST schreibt Nachweise/Bestätigungen; Schalter CENTRIC_EINSATZ_AUSWERTUNG aus: 404; protokolliert
  "/api/altplan-vorschau": ["intelligence-altplan-http.test.js"],   // WP-I19: nur Vorschau, nur Leitung; Schalter CENTRIC_ALTPLAN_VORSCHAU aus: 404
  "/api/altplan-upload/status": ["w-p0a-f7b-upload-http.test.js"],  // F7B: nur Status-Booleans, org.edit/plan.edit.all
  "/api/altplan-upload": ["w-p0a-f7b-upload-http.test.js", "p35-w02-f7b-freigabe-uebernommen.test.js"], // F7B/58: ALTPLAN_UPLOAD_AN=false -> 404 vor Methodenpruefung; umfasst GET/DELETE /:id sowie POST /:id/freigeben und POST /:id/uebernommen
  "/api/tourenplan": ["modul-tourenplan.test.js"],                  // BE-12 Z3: ambulante_pflege
  "/api/lagerwellen": ["modul-lagerwellen.test.js"],                // BE-12 Z3: logistik
  "/api/revierkontrolle": ["modul-revierkontrolle.test.js"],        // BE-12 Z3: werk_objektschutz
  "/api/wechselschicht": ["modul-wechselschicht.test.js"],          // BE-12 Z3: komplexe_wechselschicht
  "/api/vorgaben-probelauf": ["intelligence-vorgaben-probelauf.test.js"],   // WP-I4: nur lesend, nur org.edit; Schalter CENTRIC_VORGABEN_PROBELAUF aus: 404
  "/api/leitstand-hinweise": ["intelligence-leitstand-hinweise.test.js", "wave32-ki-f12.test.js"],   // WP-I29: POST deterministisch; GET ki:nacht:erg:* (54-F12/F11/F4, fail-closed)
  "/api/planaenderungen/status": ["intelligence-aenderungen-http.test.js"],   // WP-I24: Leitung, Planung, Beschäftigte; Konstante AENDERUNGEN_AN aus: 404
  "/api/planaenderungen": ["intelligence-aenderungen-http.test.js"],          // WP-I24: Planungssicht bzw. nur eigene Änderungen; fremde Rollen 403; Betrieb ohne F15 404
  "/api/planaenderungen/gesehen": ["intelligence-aenderungen-http.test.js"],  // WP-I24: legt nur den eigenen Stand ab
  "/api/erklaerer/status": ["intelligence-erklaerer.test.js"],   // WP-I22: nur Leitung, Planung; Konstante ERKLAERER_AN aus: 404
  "/api/erklaerer": ["intelligence-erklaerer.test.js"],          // WP-I22: F1 Planzelle, F2 Befund, nur gerechnet; Betrieb ohne F1/F2 404; nichts geschrieben
  "/api/governance": ["intelligence-governance.test.js"],   // WP-I36: Leitung, Planung, Betriebsrat; Konstante GOVERNANCE_AN aus: 404; nur Systemangaben
  "/api/gutachten/status": ["intelligence-gutachten.test.js"],   // WP-I34: nur Leitung, Planung; Konstante GUTACHTEN_AN aus: 404
  "/api/gutachten": ["intelligence-gutachten.test.js"],          // WP-I34: F18 Plan-Gutachten, nur gerechnet; Betrieb ohne F18 404; nichts geschrieben
  "/api/ausfallvorschlag/status": ["intelligence-ausfall-http.test.js"],   // WP-I20: nur Leitung, Planung; Konstante AUSFALL_AN aus: 404
  "/api/ausfallvorschlag": ["intelligence-ausfall-http.test.js"],          // WP-I20: Kandidaten nur gerechnet; andere Rollen 403; Betrieb ohne F3 404; nichts geschrieben
  "/api/nachrichtenwerkstatt/status": ["intelligence-werkstatt-http.test.js"],   // WP-I30: nur Leitung, Planung; Konstante NACHRICHTENWERKSTATT_AN aus: 404
  "/api/nachrichtenwerkstatt": ["intelligence-werkstatt-http.test.js"],          // WP-I30: Entwurf nur gerechnet, nichts gesendet; andere Rollen 403; Betrieb ohne F5 404
  "/api/fragendaten/status": ["intelligence-werkstatt-http.test.js"],            // WP-I31: nur Leitung, Planung; Konstante FRAGENDATEN_AN aus: 404
  "/api/fragendaten": ["intelligence-werkstatt-http.test.js"],                   // WP-I31: Antwort nur gerechnet; andere Rollen 403; Betrieb ohne F6 404; Frage nie wiederholt
  // W62-RABATTE-AKTIONEN (5 Wege)
  "/api/rabatte": ["w62-rabatte-aktionen.test.js"],
  "/api/rabatte/beenden": ["w62-rabatte-aktionen.test.js"],
  "/api/rabatte/ki-verbrauch": ["w62-rabatte-aktionen.test.js"],
  "/api/rabatte/ablauf-pruefen": ["w62-rabatte-aktionen.test.js"],
  "/api/rabatte/vorschau": ["w62-rabatte-aktionen.test.js"],
  // W62-EINRICHTUNGSZUGRIFF (13 Wege)
  "/api/einrichtungszugriff/anfragen": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/liste": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/detail": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/entscheiden": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/personal": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/schichtplan": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/rollen": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/uebergeben": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/bearbeiten": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/preise": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/uebernehmen": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/widerrufen": ["w62-einrichtungszugriff.test.js"],
  "/api/einrichtungszugriff/audit": ["w62-einrichtungszugriff.test.js"],
  // W63-ZAHLUNG-RECHNUNG (3 Wege)
  "/api/zahlungsstatus": ["w63-zahlung-rechnung.test.js"],
  "/api/zahlungsstatus/ruecklastschrift": ["w63-zahlung-rechnung.test.js"],
  "/api/zahlungsstatus/rechnung-html": ["w63-zahlung-rechnung.test.js"],
  // W34-IMPRESSUM-RECHNUNGEN (anonyme Positivliste, rein lesend)
  "/api/impressum": ["w34-impressum-rechnungen.test.js"],
  // W11-UI / W-R14 Bank- und SEPA-Abgleich (11 Wege; Mandate/Vorankündigungen GET auch Leitung eigener Mandant, sonst nur Betreiber + 2FA)
  "/api/bank-abgleich/uebersicht": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/status": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/import": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/lauf-vorbereiten": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/klaeren": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/mandate": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/mandate/detail": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/vorankuendigungen": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/mandate/status": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/vorankuendigungen/status": ["w11-betreiber-bank-ui.test.js"],
  "/api/bank-abgleich/einreichung": ["w11-betreiber-bank-ui.test.js"],
  // WR-07 / Track B Rechnungsautomatisierung (12 Wege, nur Betreiber + 2FA)
  "/api/abrechnung/uebersicht": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/kunden": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/vertraege": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/angebote": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/rechnungen": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/rechnungslauf": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/dokumente": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/mahnwesen": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/korrekturen": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/ausnahmen": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/excel-import": ["wr07-abrechnung-api-rbac.test.js"],
  "/api/abrechnung/export": ["wr07-abrechnung-api-rbac.test.js"],
  // W64-TARIFWECHSEL-SERVER (5 neue Wege; /api/tarifwechsel bleibt in Z. 109 für W85 F2!)
  "/api/tarifwechsel/status": ["w64-tarifwechsel-server.test.js"],
  "/api/tarifwechsel/vorschau": ["w64-tarifwechsel-server.test.js"],
  "/api/tarifwechsel/vormerken": ["w64-tarifwechsel-server.test.js"],
  "/api/tarifwechsel/zuruecknehmen": ["w64-tarifwechsel-server.test.js"],
  "/api/tarifwechsel/stichtag-pruefen": ["w64-tarifwechsel-server.test.js"],
  // W62-GROSSKUNDEN-ANGEBOT (7 Wege)
  "/api/grosskunden": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/status": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/preisliste": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/rechner": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/angebote": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/angebote/druck": ["w62-grosskunden-angebot.test.js"],
  "/api/grosskunden/angebote/pdf": ["p27-2-konsole-angebote.test.js"],
  "/api/grosskunden/angebote/uebernehmen": ["p27-2-konsole-angebote.test.js"],
  "/api/grosskunden/wiedervorlagen": ["w62-grosskunden-angebot.test.js"],
  // P27-2/P27-5 Preisverwaltung, 7-Zustände-Workflow, öffentlicher Snapshot, Overrides, Individual-Staffeln & Wachstumsschutz (10 Wege)
  "/api/preisverwaltung/snapshot": ["p27-5-dynamic-pricing.test.js"],
  "/api/preisverwaltung/uebersicht": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/versionen": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/versionen/status": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/versionen/auswirkung": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/versionen/veroeffentlichen": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/overrides": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/staffeln": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/wachstumsschutz": ["p27-2-konsole-angebote.test.js"],
  "/api/preisverwaltung/wachstumsschutz/override": ["p27-2-konsole-angebote.test.js"],
  // W67-QA-TESTAUSGANG (3 Wege, hart fail-closed 404 ohne CENTRIC_QA_MODUS=1)
  "/api/qa/testausgang": ["w67-qa-testausgang.test.js"],
  "/api/qa/testausgang/test-eintrag": ["w67-qa-testausgang.test.js"],
  "/api/qa/testausgang/leeren": ["w67-qa-testausgang.test.js"],
  // P0-B Dienstmodellanalyse (3 Wege, auto-geladen aus server/funktionen/dienstmodell.mjs)
  "/api/dienstmodell/vergleichen": ["p0b-dienstmodelle.test.js"],
  "/api/dienstmodell/uebernehmen-vorschau": ["p0b-dienstmodelle.test.js"],
  "/api/dienstmodell/uebernehmen": ["p0b-dienstmodelle.test.js"],
  // P0-A Autonome Planung (3 Wege in server/funktionen/daten.mjs)
  "/api/planer-auto-status": ["p0a-autonome-planung.test.js"],
  "/api/planer-auto-ausloesen": ["p0a-autonome-planung.test.js"],
  "/api/planer-auto-uebernehmen": ["p0a-autonome-planung.test.js"],
  // W13 § 19 Zeitbegrenzter Support-Lesezugriff (3 Wege in server/funktionen/supportzugriff.mjs)
  "/api/support-freigabe": ["w13-supportzugriff.test.js"],
  "/api/support-freigabe/widerrufen": ["w13-supportzugriff.test.js"],
  "/api/support-einsicht": ["w13-supportzugriff.test.js"],
  // W12 PB-35 Branchenregelwerke BDSW & AVR Diakonie (server/funktionen/branchenregelwerke.mjs)
  "/api/branchenregelwerke": ["w12-pb35-branchenregelwerke.test.js"],
  // P31-W17 PSP-Webhook (fail-closed, dunkel ohne CENTRIC_PSP_WEBHOOK_AN=1) & P32-W03 Personalansatz (F10/F14, dunkel ohne CENTRIC_PERSONALANSATZ_AN=true)
  "/api/psp-webhook": ["p31-w17-anker-psp.test.js"],
  "/api/personalansatz": ["p32-w03-ki-f10-f14-nachtlauf.test.js"],
  // W32-KI-F13 (54-F13, PLANERTEXT_AN=true öffnet F13-Gate; Live-LLM hinter CENTRIC_KI_ANBIETER_LIVE=ja + W112-B + Credits)
  "/api/planvorschlag-erklaerung": ["wave32-ki-f13.test.js"],
  // W05c / ID 68 (PR #907): WR-4 Status (rein lesend, Betreiber + unbedingte 2FA, 0 Secrets/Rohdaten)
  "/api/betreiber/wr4/status": ["wave33-wr4-status.test.js"],
  "/api/betreiber/freigaben": ["p0-betreiber-freigaben.test.js"],   // P0-Sperren Bereich H: zentrale 13 Freigabeschalter, nur regulärer Betreiber, frische Sitzung + 2FA, Hashkette, Not-Aus
  "/api/preiswiedervorlage": ["vertrag-ankuendigung-1213.test.js"], // OP-09: persönliche Preisangebote und Wiedervorlagen (404 wenn inaktiv)
  "/api/sla-wartung": ["vertrag-ankuendigung-1213.test.js"],        // OP-09: SLA-Zeiten und Wartungshinweise (404 ohne CENTRIC_VERTRAGSDATEN)
  "/api/pilot-dubletten": ["be22-be25-pilot-dubletten.test.js"],
  "/api/pilot-dubletten-oeffnen": ["be22-be25-pilot-dubletten.test.js"],
  "/api/pilot-dubletten-entscheiden": ["be22-be25-pilot-dubletten.test.js"],
  "/api/s9-genehmigung": ["s9-persistenz.test.js"],
  "/api/s9-nachweis-erfassen": ["s9-persistenz.test.js"],
  "/api/governance/pilot-nachbewilligung": ["be24-pilot-budget.test.js"],
  // E26 / O-3: Dokumentenverarbeitung (§ 7 Betreiberstatus, 2FA-Notschalter & Variante-C-Betriebsschalter)
  "/api/altplan-upload/betrieb-einstellung": ["e26-dokumentenverarbeitung.test.js"],
  "/api/betreiber/dokumentenverarbeitung": ["e26-dokumentenverarbeitung.test.js"],
  "/api/betreiber/dokumentenverarbeitung/notschalter": ["e26-dokumentenverarbeitung.test.js"],
  // S-9: Aufbewahrungs-Selbstverwaltung (Mandant) & §11-Erstfreigabe-Vorlage (Betreiber)
  "/api/aufbewahrung-verwaltung": ["s9-vollstaendig.test.js"],
  "/api/betreiber/s9-erstfreigabe-vorlage": ["s9-vollstaendig.test.js"],
};

/** Wege ohne eigene Zeile in RECHTEMATRIX.md — bewusst, mit Grund. */
export const LUECKEN = {};   // SI-P5: alle Wege haben eine Matrixzeile in §2
const LUECKEN_ANZAHL = 0;

/* ---------------------------------------------------------------- Quelltext */
/* Review S4: Kommentare werden vor jeder Suche entfernt (im Code UND in den
   Sonden — ein Weg nur im Kommentar ist weder Route noch Sonde). Ein kleiner
   Leser statt eines Musters, damit "/api/*" in einer Zeichenkette oder ein
   regulärer Ausdruck nicht als Kommentaranfang gilt. Zeichenketten bleiben
   unverändert stehen. */
export function ohneKommentare(t) {
  let aus = "", i = 0, letztes = "";
  const regexDavor = /[(,=:[!&|?{};+\-*%<>~^]|^$/;
  while (i < t.length) {
    const c = t[i], n = t[i + 1];
    if (c === "/" && n === "/") { while (i < t.length && t[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const j = t.indexOf("*/", i + 2); i = j < 0 ? t.length : j + 2; aus += " "; continue; }
    if (c === "\"" || c === "'" || c === "`") {
      let j = i + 1;
      while (j < t.length && t[j] !== c) { if (t[j] === "\\") j++; j++; }
      aus += t.slice(i, j + 1); i = j + 1; letztes = c; continue;
    }
    if (c === "/" && (regexDavor.test(letztes) || /\b(return|typeof|case|in|of)\s*$/.test(aus.slice(-12)))) {
      let j = i + 1, klasse = false;
      while (j < t.length && t[j] !== "\n") {
        if (t[j] === "\\") { j += 2; continue; }
        if (t[j] === "[") klasse = true; else if (t[j] === "]") klasse = false;
        else if (t[j] === "/" && !klasse) break;
        j++;
      }
      aus += t.slice(i, j + 1); i = j + 1; letztes = "/"; continue;
    }
    aus += c; if (!/\s/.test(c)) letztes = c; i++;
  }
  return aus;
}

const Q = String.raw`(["'\x60])([^"'\x60\n]*)\1`;
/** Alle Vergleichsformen mit `pfad`: pfad === "x", "x" === pfad (je ! / einfache
 *  oder doppelte Gleichheit, jede Anführung), pfad.startsWith("x"),
 *  switch (pfad) { case "x": }, [..].includes(pfad) und …PFADE = [..].
 *  Erwartet Text ohne Kommentare.
 *  @param {string} text @returns {Set<string>} */
export function pfadVergleiche(text) {
  const teile = new Set();
  for (const m of text.matchAll(new RegExp(String.raw`\bpfad\s*[!=]==?\s*` + Q, "g"))) teile.add(m[2]);
  for (const m of text.matchAll(new RegExp(Q + String.raw`\s*[!=]==?\s*pfad\b`, "g"))) teile.add(m[2]);
  for (const m of text.matchAll(new RegExp(String.raw`\bpfad\.startsWith\(\s*` + Q, "g"))) teile.add(m[2].replace(/\/$/, ""));
  for (const m of text.matchAll(/\bswitch\s*\(\s*pfad\s*\)\s*\{/g)) {
    let tiefe = 1, j = m.index + m[0].length;
    while (j < text.length && tiefe > 0) { if (text[j] === "{") tiefe++; else if (text[j] === "}") tiefe--; j++; }
    for (const c of text.slice(m.index, j).matchAll(new RegExp(String.raw`\bcase\s+` + Q + String.raw`\s*:`, "g"))) teile.add(c[2]);
  }
  /* AU-Nachtrag (V-5): Weg mit festem Anfang und einem Parameter als Regex: `/^bestand\/monat\/(…)$/.exec(pfad)` zählt als der
     Weg `bestand/monat` (in Matrix und Inventar mit Platzhalter `…/monat/<JJJJ-MM>`). */
  for (const m of text.matchAll(/\/\^([\w\\/-]+?)\\\/\(.*?\/\.(?:exec|test)\(\s*pfad\s*\)/g)) teile.add(m[1].replace(/\\\//g, "/"));
  const listen = [...text.matchAll(/\[([^[\]]*)\]\s*\.includes\(\s*pfad\s*\)/g), ...text.matchAll(/[A-Z_]*PFADE\s*=\s*\[([\s\S]*?)\]/g)];
  for (const m of listen) for (const n of m[1].matchAll(new RegExp(Q, "g"))) teile.add(n[2]);
  return teile;
}

/** Wege aus dem Text einer Funktionsdatei (config.path + Vergleiche). */
export function wegeAusFunktion(roh) {
  const wege = new Set();
  const text = ohneKommentare(roh);
  const cfg = (text.match(/export const config = \{[\s\S]*?\};/) || [""])[0];
  const muster = [...cfg.matchAll(new RegExp(Q, "g"))].map((m) => m[2]).filter((p) => p.startsWith("/"));
  const praefixe = muster.filter((p) => p.endsWith("/*")).map((p) => p.slice(0, -1));
  for (const p of muster) if (!p.endsWith("/*")) wege.add(p);
  const teile = pfadVergleiche(text);
  for (const t of teile) {
    if (t === "") continue;                                   // Wurzel des Präfixes, steht als config.path
    if (t.startsWith("/")) { wege.add(t); continue; }        // absolute Pfade (anmeldung, registrierung)
    for (const p of praefixe) wege.add(p + t);
  }
  /* Nur Präfix ohne Unterwege (z. B. /starten/*): der Präfix selbst ist ein Weg. */
  if (praefixe.length && !teile.size) for (const p of praefixe) wege.add(p.replace(/\/$/, ""));
  return wege;
}

async function wegeAusQuelltext() {
  const wege = new Set();
  for (const datei of (await readdir(FUNKTIONEN)).filter((d) => d.endsWith(".mjs")))
    for (const w of wegeAusFunktion(await readFile(path.join(FUNKTIONEN, datei), "utf8"))) wege.add(w);
  /* Wege, die server.mjs selbst beantwortet (/gesund) — nur absolute Pfade. */
  const server = ohneKommentare(await readFile(path.join(WURZEL, "server.mjs"), "utf8"));
  for (const t of pfadVergleiche(server)) if (t.startsWith("/")) wege.add(t);
  return wege;
}

function matrixHat(matrix, weg) {
  const spannen = [...matrix.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
  return spannen.some((s) => s.split(/[\s,]+/).some((wort) => {
    const w = wort.replace(/^(GET|PUT|POST|DELETE)\s*/, "");
    if (w === weg) return true;
    if (w.endsWith("/*")) return weg.startsWith(w.slice(0, -1)) || weg === w.slice(0, -2);
    if (w.startsWith(weg + "/<") || w.startsWith(weg + "?")) return true;   // /kalender/feed/<geheim>.ics
    return false;
  }));
}

describe("Routen-Inventar: jeder Weg hat Matrixzeile und Sonde", () => {
  let wege, matrix, sonden;
  beforeAll(async () => {
    wege = await wegeAusQuelltext();
    matrix = await readFile(path.join(WURZEL, "RECHTEMATRIX.md"), "utf8");
    const pdir = path.join(WURZEL, "pruefungen");
    sonden = {};
    for (const f of (await readdir(pdir)).filter((d) => /\.m?js$/.test(d) && d !== "routen-inventar.test.js"))
      sonden[f] = ohneKommentare(await readFile(path.join(pdir, f), "utf8"));   // ein Kommentar ist keine Sonde
  });

  it("der Quelltext liefert eine plausible Zahl an Wegen", () => {
    expect(wege.size).toBeGreaterThanOrEqual(40);
  });

  it("jeder Weg im Code steht im Inventar (neuer Weg → Eintrag, Matrixzeile, Sonde)", () => {
    const fehlt = [...wege].filter((w) => !(w in INVENTAR));
    expect(fehlt, "Wege ohne Inventareintrag").toEqual([]);
  });

  it("jeder Inventareintrag gibt es im Code noch", () => {
    const veraltet = Object.keys(INVENTAR).filter((w) => !wege.has(w));
    expect(veraltet, "Inventar enthält Wege, die es nicht mehr gibt").toEqual([]);
  });

  it("jeder Weg hat eine Zeile in RECHTEMATRIX.md oder eine begründete Lücke", () => {
    const ohne = Object.keys(INVENTAR).filter((w) => !matrixHat(matrix, w) && !LUECKEN[w]);
    expect(ohne, "Wege ohne Matrixzeile").toEqual([]);
    const ueberholt = Object.keys(LUECKEN).filter((w) => matrixHat(matrix, w));
    expect(ueberholt, "Lücke geschlossen — aus LUECKEN streichen").toEqual([]);
    expect(Object.keys(LUECKEN).length).toBe(LUECKEN_ANZAHL);
  });

  it("jede genannte Sonde existiert und ruft den Weg auf", () => {
    const fehler = [];
    for (const [weg, dateien] of Object.entries(INVENTAR)) {
      expect(dateien.length, weg).toBeGreaterThan(0);
      const re = new RegExp(weg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w-])");
      for (const d of dateien) if (!sonden[d] || !re.test(sonden[d])) fehler.push(`${weg} → ${d}`);
    }
    expect(fehler, "Sonde fehlt oder ruft den Weg nicht auf").toEqual([]);
  });
});

/* Review S4: Die Erkennung selbst — jede Vergleichsform zählt, Kommentare nie. */
describe("Routen-Inventar: die Erkennung ist nicht umgehbar", () => {
  const funktion = (rumpf) => `${rumpf}\nexport const config = { path: ["/probe/*"] };\n`;
  it("alle Vergleichsformen und Anführungen werden erkannt", () => {
    const w = wegeAusFunktion(funktion(`
      if (pfad === "a") {}
      if (pfad == 'b') {}
      if ("c" === pfad) {}
      if ('d' !== pfad) {}
      if (\`e\` === pfad) {}
      switch (pfad) { case "f": break; case 'g': { break; } default: }
      if (["h", 'i'].includes(pfad)) {}
      const OFFENE_PFADE = ["j"];
      if (pfad.startsWith('k/')) {}
    `));
    for (const t of "abcdefghijk") expect(w.has(`/probe/${t}`), t).toBe(true);
  });
  it("ein Weg mit Parameter als Regex (`/^a\\/b\\/(…)$/.exec(pfad)`) wird als a/b erkannt", () => {
    const w = wegeAusFunktion(funktion("const m = /^bestand\\/monat\\/(\\d{4}-(?:0[1-9]|1[0-2]))$/.exec(pfad);"));
    expect(w.has("/probe/bestand/monat")).toBe(true);
  });
  it("Wege nur im Kommentar sind keine Wege, Zeichenketten mit /* oder // bleiben", () => {
    const w = wegeAusFunktion(funktion(`
      // if (pfad === "kommentar1") {}
      /* if (pfad === "kommentar2") {} */
      const muster = /^\\/probe\\/?/;   // regulärer Ausdruck mit Schrägstrichen
      const s = "x/*y"; if (pfad === "echt") {}
      const u = "http://beispiel/"; if ('zwei' === pfad) {} /* */
    `));
    expect(w.has("/probe/kommentar1")).toBe(false);
    expect(w.has("/probe/kommentar2")).toBe(false);
    expect(w.has("/probe/echt")).toBe(true);
    expect(w.has("/probe/zwei")).toBe(true);
  });
  it("ohneKommentare: ein Weg in einem Kommentar einer Sonde zählt nicht", () => {
    expect(ohneKommentare(`// fetch("/api/geheim")\n/* "/api/auch" */ fetch("/api/echt")`)).not.toMatch(/geheim|auch/);
    expect(ohneKommentare(`const a = "/api/*"; fetch("/api/echt") // x`)).toMatch(/"\/api\/\*"; fetch\("\/api\/echt"\)/);
  });
  it("server.mjs: /gesund wird erkannt", async () => {
    expect((await wegeAusQuelltext()).has("/gesund")).toBe(true);
  });
});

/* Laufzeit: Unbekannte Unterwege jeder Präfix-Funktion antworten mit gültiger
   Sitzung 404 (ohne Sitzung 401 oder 404), für GET und POST. */
describe("Routen-Inventar zur Laufzeit: unbekannte Wege → 404", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, token;
  const frage = async (handler, pfad, methode, t) => {
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.9.9.8" };
    if (t) kopf.authorization = `Bearer ${t}`;
    const a = await handler(new Request(`http://${WIRT}${pfad}`,
      { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: "{}" }) }), {});
    return a.status;
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-routen-inventar-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const laden = () => getStore({ name: "centric", consistency: "strong" });
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), "ri", { version: 9, mandanten: [{ id: "m-a", name: "A", einheiten: [{ id: "e1" }],
      personen: [{ id: "l1", vorname: "V", nachname: "N", rolle: "leitung", bereich: "ALLE",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }], nachrichten: [], notrufe: [], anfragen: [] }] }, { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("RIRI-LLLL-0001"), { name: "leitung l1", bestand: "ri", rolle: "leitung",
      person: "l1", betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.9.9.8" },
      body: JSON.stringify({ zugangscode: "RIRI-LLLL-0001" }) }), {});
    token = (await a.json()).token;
    expect(token).toBeTruthy();
  }, 120000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("jede Präfix-Funktion: GET/POST auf einen unbekannten Unterweg → 404 (ohne Sitzung 401/404)", async () => {
    const abweichend = [];
    for (const datei of (await readdir(FUNKTIONEN)).filter((d) => d.endsWith(".mjs")).sort()) {
      const modul = await import(pathToFileURL(path.join(FUNKTIONEN, datei)).href);
      const praefixe = [].concat(modul.config.path).filter((p) => p.endsWith("/*")).map((p) => p.slice(0, -1));
      for (const p of praefixe)
        for (const methode of ["GET", "POST"])
          for (const t of [null, token]) {
            const status = await frage(modul.default, `${p}gibt-es-nicht-zz9`, methode, t);
            /* Ohne Sitzung darf die Anmeldung zuerst greifen (401 verrät nicht, welche
               Wege es gibt); mit gültiger Sitzung muss es 404 sein. */
            if (t ? status !== 404 : ![401, 404].includes(status)) abweichend.push(`${methode} ${p}gibt-es-nicht-zz9 ${t ? "mit" : "ohne"} Sitzung → ${status}`);
          }
    }
    expect(abweichend).toEqual([]);
  }, 120000);
});
