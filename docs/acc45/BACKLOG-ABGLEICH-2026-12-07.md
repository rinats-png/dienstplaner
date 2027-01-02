# Backlog-Abgleich 07.12.2026 (W222)

> **Momentaufnahme, keine Arbeitsliste:** Den führenden Paketstand hält `work-packages.json` (W229); dort ist dieses Dokument als Nachweis genannt. Einzelne Punkte unter (a) sind inzwischen bearbeitet.

**Stand:** `acc45/steuerung-archiv` `296920aa`, dazu gelesen `origin/w218/n14-schreibwege` und `origin/w219/n14-ui-basis`. Nur lesende Prüfung (Code, `git log`),
keine Tests, kein Produktcode. „Beleg“ nennt, was im heutigen Code nachgesehen wurde.

**Maßstab „jetzt umsetzbar“:** ohne E-8, ohne externe Rechtsprüfung, ohne neue Betreiberentscheidung, ohne Produktionszugang, ohne Aktivierung.

**Nicht neu aufgeführt, weil schon laufend oder eingeplant:** W218 und W219 (Opus-Reviews, Integration), W220 Code Mode, TokenEconomizer und die CLI-Werkzeugprüfungen.

## (a) Jetzt umsetzbar, priorisiert

Aufwand: S bis ½ Tag, M ½ bis 2 Tage (Schätzung).

| Nr | Paket | Nutzen | Aufwand | Dateien | Opus | Beleg |
|---|---|---|---|---|---|---|
| 1 | **N-14: Messlücke aus dem W218-Review schließen** (Protokoll, `stand:`-Vermerke und Stand-Zeiger, Metadaten, Importvorgang, Löschbuch ins Orakel) | hoch: laut Review vor Variante C zu schließen oder bewusst zu entscheiden; eine entfernte Protokollzeile blieb unentdeckt | M | `pruefungen/w218-orakel-schreibwege.test.js`, additive Basis, `N14-ORAKEL.md` | ja (wie W218) | `N14-ORAKEL.md` Abschnitt 5 „Nicht gemessen“ auf `w218` (`123bbe08`). **Erst nach Integration von W218.** |
| 2 | **WP-48.9 lokal: voller Matrixlauf** (60/150/400 × 12/24/36, je dreimal, Nr. 6 und 7, B getrennt) | hoch: Ausgangswert für Variante C; Nr. 6/7 nie gemessen | S Arbeit, Stunden Laufzeit | `werkzeug/wp48-lastlauf.mjs`, `wp48-nachweis.md`, `LASTABNAHME-VORMERKUNG.md` | nein | Vormerkung Abschnitt 1 („Matrixlauf steht aus“); Betreiber 07.12. Ergänzung 2. Nur bei ruhigem Rechner; **ersetzt nicht** die produktionsnahe Messung nach W204. |
| 3 | **N-04 b: Oberfläche für die Kundenleitung** zur Vorbereitung der Zuständigkeiten (dunkel) | hoch: entschieden ist „Kundenleitung verwaltet selbst“; heute nur über die Schnittstelle | M | `src/ansichten/zugangsuebergang.jsx`, `src/speicher.js`, Pins/Nachtrag | ja (Rechte) | Server `daten.mjs:788` (`zugang-br-zustaendigkeit`), kein Aufrufer in `src/`; `N04-VORBEREITUNG.md`: „Eine Oberfläche dazu ist nicht Teil dieses Pakets.“ |
| 4 | **N-05 a: Abruf des Klärungsberichts in der Oberfläche** bei der Lohnfreigabe (unsichtbar, solange der Schalter aus ist) | mittel bis hoch: Die Lohnbuchhaltung kann den Bericht heute nicht ohne Schnittstellenaufruf holen | S–M | `src/ansichten/lohnfreigabe-freigaben.jsx` oder `lohnausgabe.jsx`, `src/speicher.js` | nein, wenn der Server unverändert bleibt | `GET /api/klaerungsbericht` (`daten.mjs:4609`), kein Treffer in `src/` |
| 5 | **E7-W: Liste der Benennungen für die Leitung** (lesender Weg, dunkel) | mittel: Widerspruch ohne Kennung trifft heute alle | S–M | `server/funktionen/vertretung.mjs`, `server/lib/kontowiederherstellung-vertretung.mjs`, Matrix-/Routentests | ja (Kontowiederherstellung) | `vertretung.mjs` kennt nur POST-Wege ohne Liste; `E7-W-EINE-LEITUNG-ENTWURF.md:136`. Die Oberfläche zum Benennen fehlt ebenfalls (eigener Folgeschritt, M). |
| 6 | **N-14 Rest:** 409 nach verlorenem Schreiben, Größengrenzen, abgebrochene Schreibvorgänge; Rollen Betreiber und Konto/Code; weitere Schreibwege (Selbstauskunft entscheiden, Revision nach Lohnexport, Klärungsweg) | mittel | M | wie Nr. 1 | nein (nur Tests; Opus bei Befunden) | `N14-ORAKEL.md` Abschnitt 4 Nr. 3 bis 6 (`w218`) |
| 7 | **WP-40: Textabstand (WCAG 1.4.12) als Browserprüfung** | mittel | S | neue Spec unter `e2e/`, `wp40-nachweis.md` | nein | `wp40-nachweis.md` „Weiterhin offen: 1.4.12“; kein Treffer in `e2e/`, `pruefungen/`, `werkzeug/`. Zoom, Vorlesesoftware und echte Geräte bleiben extern. |
| 8 | **Doku-Nachzug:** überholte Zeilen in `ABSCHLUSS-ABGLEICH.md`; `work-packages.json` (letzte Änderung 30.11.) als historisch kennzeichnen oder nachführen | niedrig; verhindert Scheinpakete und Doppelarbeit | S | `docs/acc45/` | nein | siehe (b) |

Nr. 3 bis 5 ändern teils gepinnte Dateien (Nachträge nötig). Nach Nr. 1 bis 5 ist wenig Substanzielles ohne Entscheidung übrig.

**Geprüft und nicht empfohlen** (möglich, derzeit ohne erkennbaren Nutzen): FREIGABE-S2 und RST-9 (nicht gebaut; auf den früheren Releaseweg zugeschnitten), V4-3c/V4-3d (Rest braucht Gestaltungsentscheidungen).

## (b) Überholt oder erledigt (trotz anderslautender Dokumentzeile)

| Eintrag | Heutiger Stand (Beleg) |
|---|---|
| `BESTAND-UNABHAENGIG` (d): Rollenname, Raumlöschung im Löschbuch, `testanspruch`, Regelregister-Lesemodell, veraltete Folgemonate, HI-1 | erledigt (W203 `477d35e5`, `e98509b7`; W205 `e548c52b` bis `57d376ac`) |
| (b) dort: Ausgleichsliste, Tarifbindung (Datenfeld), JArbSchG § 13 (Hinweis, dunkel), Diagnosehinweis, Frist je Eintragsart | erledigt (W203, W205, W206) |
| (b) dort: S1-Review, Lokalmessung S2/S5 | erledigt (W206/W208, W217) |
| W207 „gestoppt“: aggregierte BR-Sicht, Differenzschutz | durch N-09 entschieden und gebaut (W211, dunkel) |
| Stopps „Vertragsende“, `mehrschichtig` | entschieden (N-07 c, N-08 b) und gebaut (W209, W210, W215) |
| Wiederanlaufstand Historie „neu zu planen“: N-04, N-05, N-07, N-08 b, N-10 | serverseitig gebaut (W209 bis W215); Oberflächenreste siehe (a) Nr. 3/4 |
| A-3 „keine Oberfläche für Fassungen“, P2-29 B | erledigt (W202 `2b63ebaa`, W201 `7245066e`) |
| A-7 „Tarifbindung fehlt“, „Planung darf `mehrschichtig` setzen“ (`ABSCHLUSS-ABGLEICH.md:170-171`) | überholt (W206 `defba733`, W209 `ee1eb30a`); die Sperre nach R-6 bleibt blockiert |
| F23-Unterlagenpaket | erledigt (W212 `cd1a4f59`); offen ist die Beauftragung |
| WP-40 Befund 2 (Korrekturformular ohne Fehlertext) | erledigt (`2b877b98`, `src/ansichten/korrekturen.jsx`) |
| SSOT RST-3 „READY“ | gebaut (`bc59e919`) |
| SSOT WEBSITE-W3b „READY“ | Nacharbeit in `bc59e919`; Rest sind Workflow-Punkte des Betreibers |
| SSOT ABN-S2-de „READY“ | Repo-Anteil erledigt; Rest Betreiberhandlung (`ABN-S2-de-nachweis.md`) |
| SSOT WP-I9 „PR-C Oberfläche fehlt“ | `src/komponenten/planer-verbessern.jsx` vorhanden |
| `BACKLOG-PHASEN.md` (22.11.) | insgesamt überholt (Basis `integration/release-v4`); nicht mehr als Arbeitsliste verwenden |

## (c) Blockiert

> Hinweis 11.12.2026: Die Zeilen dieses Abschnitts sind durch den Nachtrag (d) am Ende des Dokuments teilweise überholt (Betreiberauftrag 11.12.2026). Maßgeblich ist der Registerstand in `work-packages.json`.

| Paket | Grund |
|---|---|
| E-8; W204-Auslieferung; produktionsnahe Messung; Variante C | Betreiber am Gerät; verbindliche Reihenfolge E-8 → W204 → N-14/WP-48.9 → Variante C |
| N-13 Actions-Entlastung, Privatisierung | zurückgestellt (07.12.); Integration und Umstellung nur mit Freigabe |
| Alle Aktivierungen dunkler Schalter, Löschwirkung | gesonderte Freigaben; Löschwirkung zusätzlich Anker außerhalb der Ablage und externe Fristprüfung |
| F23 (R-1 bis R-10), F37, N-07-Fristen, S-9, N-08 a endgültig (auch Berücksichtigung im Planer), N-09 d, N-11, N-06 Restkanal, FN-Nachweise aus `WP19-OFFENE-FACHNACHWEISE.md` | externe rechtliche oder fachliche Prüfung |
| N-08 c ungeplante lange Einsätze | vier offene Fragen und gesonderte Risikoprüfung (`N08C-LANGE-EINSAETZE.md` Abschnitt 8); Aufwand L bis XL |
| A-7 aktive Meldung von Ausgleichsverstößen | Empfänger und Weg nicht festgelegt (Liste ist gebaut) |
| A-6 Protokollierung der BR-Lesezugriffe | F18 schließt personenbezogene Leseprotokolle aus (N-09 c: unverändert) |
| A-4 Mitteilung bei nur freien Tagen; Mitwirkungshinweis | Betreiberauslegung; Rechtsprüfung P18 |
| WP-48-GB Rest | P2-9, P2-20, P2-32 (Betreiber) |
| IMP-6 Rest, IMP-8, IMP-7 | Datenmodellentscheidung bzw. bestätigte Fallliste |
| Betreiberweg zu `mehrschichtig` | offene Betreiberfrage (Wiederanlaufstand Nr. 7 c) |
| P2-38 | zurückgestellt bis Kundenbedarf |
| E-7-1-Nachweis auf Kopie, ABN-S2-de, Website-Auslieferung, Staging-/Gerätetests, Pentest | Betreiber oder externe Stelle |
| Intelligence mit Sprachmodell (WP-I18 ff.) | kein Anbieter, AVV und Rechtsprüfung (E-25 bis E-28) |

## (d) Nachtrag 11.12.2026: Auswirkungen des konsolidierten Betreiberauftrags auf die Blockaden aus (c)

Der Wortlaut des Auftrags liegt lokal und vertraulich. Hier stehen nur die Auswirkungen auf Paketstatus und Begründungen. Ein Beschluss ist kein Nachweis: nichts davon ist damit umgesetzt, geprüft, integriert oder ausgeliefert. Die Zuordnung der Zeilen zu Beschlüssen ist die der lokalen Konsolidierung; die Einzelbestätigung durch den Koordinator steht aus.

| Zeile in (c) | Stand 07.12. | Stand 11.12.2026 |
|---|---|---|
| E-8; W204-Auslieferung; produktionsnahe Messung; Variante C | Betreiber am Gerät | Zwischenabnahmen laufen autonom; persönlich bleibt nur die Endabnahme nach vollständiger Fertigstellung. Variante C: Aktivierung nach vollständigem Nachweis eigenständig (VARIANTE-C-AKTIV), Reihenfolge der Pakete unverändert (WP48-9-MATRIX, N14-REST vor VARIANTE-C) |
| N-13 Actions-Entlastung, Privatisierung | zurückgestellt | Repository bleibt während der Entwicklung öffentlich mit kostenlosen Standard-Actions; Privatstellung erst nach Nachweisen (Kostenfreiheit, Runner-Isolation, Branch-Schutz); Umstellung weiter nur mit Freigabe |
| Aktivierungen dunkler Schalter | gesonderte Freigaben | Aktivierung ausgereifter Funktionen nach vollständiger Prüfung durch den Koordinator; gesonderte Sperren, Selbstregistrierung und Löschwirkungen ausgenommen (siehe AKTIVIERUNGEN) |
| F23, F37, N-07-Fristen, S-9, N-09 d, N-11, N-06 Restkanal, FN-Nachweise | externe Prüfung | unverändert offen; externe anwaltliche Prüfung ist bis zur vollständigen Fertigstellung zurückgestellt; die Fachnachweise werden intern bearbeitet (externe/rechtliche Reste bleiben Freigabevoraussetzungen) |
| N-08 c ungeplante lange Einsätze | vier offene Fragen | entschieden und zu entwickeln (Paket N08C-EINSAETZE, READY) |
| A-7, A-6, A-4 | Betreiberauslegung | A-6: abgestuftes Berechtigungsmodell für Betriebsräte entschieden (Mindestgruppe, keine personenbezogenen Intelligence-Auswertungen), Protokollaufbewahrung und weitere Rechtsfragen im Rechtsregister; A-4 und A-7 sind vom Koordinator zu beantworten |
| WP-48-GB Rest | P2-9, P2-20, P2-32 | unverändert |
| IMP-6 Rest, IMP-8, IMP-7 | Datenmodellentscheidung | Datenmodell- und Fallfragen entscheidet der Koordinator; IMP-7 im Umfang (UMFANG-2), formal an IMP-6 gebunden |
| Betreiberweg zu `mehrschichtig` | offene Betreiberfrage | im Umfang (UMFANG-2); Gegenstand zuerst zu klären (Paket MEHRSCHICHTIG-BETREIBER, READY) |
| P2-38 | zurückgestellt bis Kundenbedarf | überholt: ZEIT-B und ZEIT-D sind im Umfang (UMFANG-2); ZEIT-D wird erst nach Betriebsrats- und Rechtsklärung produktiv gesetzt |
| E-7-1-Nachweis auf Kopie, ABN-S2-de, Website-Auslieferung, Staging-/Gerätetests, Pentest | Betreiber oder externe Stelle | E-7-1 auf isolierter Kopie durch den Koordinator; Staging- und Gerätetests ohne dauerhafte Staging-Umgebung über lokale/isolierte Umgebungen (STAGING-1); ein kostenpflichtiger externer Penetrationstest entfällt, stattdessen interne Sicherheitsprüfungen (keine Zertifizierung) |
| Intelligence mit Sprachmodell (WP-I18 ff.) | kein Anbieter, AVV und Rechtsprüfung | technische Anbindung ist vollständig zu entwickeln und zu testen; produktive Aktivierung erst nach kommerziellem Zugang, Auftragsverarbeitungsvertrag, Datenschutz, Budget und rechtlicher Freigabe |

Zurückgestellte Pakete, die nach dem Auftrag vor der Markteinführung vollständig zu entwickeln und zu testen sind (UMFANG-2): IMP-7, WP-I30, WP-I31, WP-I35, DEP-3 (und DEP-4), V4-4c, ZEIT-B, ZEIT-D, WP-19.R, MEHRSCHICHTIG-BETREIBER, BETREIBERSITZUNG sowie die weiteren im Register als zurückgestellt geführten Pakete. Aktivierungen, rechtliche Freigaben und Kostengrenzen bleiben davon unberührt.

