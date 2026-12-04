# WP-19 / E1 — Aktivierungsliste der zwölf Branchenmodule und Browser-E2E der Bedienwege

Stand: 2026-11-30 · Branch `acc45/module-e2e` gegen `integration/release-v4` (R2). Basis `a90204c1`.

**Kein Modulstatus geändert, keine `abnahme` gesetzt.** Alle zwölf Module stehen in `server/lib/branchenmodule.mjs` weiter auf
`geplant` (Vorgabe `:168`), ohne `abnahme`. Status und `abnahme { datum, nachweis }` sind Betreiberentscheidung (G8, WP-19.13,
`pruefeModulStatus` `:1153`). Die Browser-E2E dieses Schnitts laufen gegen einen Wegwerf-Testserver, der die Module NUR dort auf
`vorlaeufig` hebt (Abschnitt 3); sie sind keine fachliche Abnahme.

## 1 Was ein Statuswechsel technisch bedeutet

| Frage | Antwort (belegt) |
|---|---|
| Wo steht der Status? | Als Konstante in der Registry, je Modul (`modul({ id: …, status, abnahme })`, `branchenmodule.mjs:166-266`). Keine Betriebseinstellung, keine Umgebungsvariable. Die Oberfläche liest dieselbe Datei (`src/module/kern.jsx:27`, `src/module/index.js:26`), also wirkt ein Wechsel erst mit neuem Bau und Release (Server und Oberfläche). |
| Was braucht ein Wechsel auf `vorlaeufig`? | `status: "vorlaeufig"` UND `abnahme: { datum: "JJJJ-MM-TT", nachweis: "<Dokument>" }` im Moduleintrag; `pruefeModulStatus` meldet sonst einen Blocker. Technische Blocker (Datenfelder eingeordnet, `ausnahmeUi`, Wertschema je Personenfeld) meldet `pruefeModulStatus` im Prüfmodus für keines der zwölf Module mehr (`wp19-modul-rest-nachweis.md` §2a). |
| Welche Prüfungen sind nachzuführen? | Rund zwanzig Prüfungen schreiben „alle zwölf `geplant`“ fest (u. a. `modul-inert`, `modul-kern`, `modulaktiv-allowlist`, `modul-abnahme*`, `abnahme-c-module`, `g9-verkauf`, `e2e-module-testumgebung` A). Der Wechsel-PR führt sie für das betroffene Modul bewusst nach (Erwartung umdrehen, nicht löschen). |
| Wirkt das Modul danach sofort? | Nein. Zusätzlich nötig: (1) Paket im Betrieb gebucht (Vertragsfeld, nur Betreiber). Zubuchen geht nur bei Paketzustand 5 oder mit Pilot (`server/lib/paketstand.mjs` `paketeNachServerregel`, `paketZubuchenErlaubt`). Zustand 1 gilt, solange IRGENDEIN Modul des Pakets `geplant` ist (`paketZustand`); Zustand 5 braucht alle Module des Pakets mit Abnahme und eine Betreiberfreigabe in `PAKET_FREIGABEN` (heute leer). Für Testbetriebe bleibt der Pilot-Weg. (2) Die Leitung schaltet das Modul im Betrieb ein (Ansicht Betrieb → Branchenmodule; `branchenmoduleZusammen`), bei Wachbuch und Objektbericht nur mit Grundlage und Bestätigung der Mitbestimmung (G6). (3) Abhängigkeit aktiv: Objektbericht braucht Posten, Maschinenqualifikation braucht Anlagen (`abhaengigVon`). |
| G3 / `RELEASE-UNFERTIG.json` / `QT_AUS`? | Die Module sind KEINE Notschalter-Konstante im Sinn von RELEASE-PROZESS §10.1 (`QT_AUS` in `pruefungen/release-pruefung.test.js` kennt nur `IMPORT_DATEI_AKTIV`, `LOHNEXPORT_AN`, `PLANER_AN`, `PLANER_AGGREGATE_AN`; `RELEASE-UNFERTIG.json` hat keinen Moduleintrag). Ein Statuswechsel braucht dort keinen Eintrag. Ob der Betreiber einen G3-Sollwert je Modul will (Schutz gegen versehentliches Zurückfallen), ist eine eigene Entscheidung (siehe 5). |
| Rückweg | (a) Betrieblich, ohne Release: Die Leitung schaltet aus (`{ an: false }`); die Daten bleiben nur lesbar, Berichtigung/Löschung nach Art. 16/17 über den Ausnahmeweg (G3; im Browser belegt, Abschnitt 3). (b) Im Code: Status zurück auf `geplant` (eigener Release); das Modul wirkt dann in keinem Betrieb, gespeicherte Daten bleiben unberührt (`modulNurLesen`, G10). |

## 2 Aktivierungsliste je Modul (Code-Sicht)

„Technisch bereit“ heißt: `pruefeModulStatus` meldet im Prüfmodus keinen Blocker, Server- und Oberflächenweg sind vorhanden. Fachliche
Blocker nur, soweit im Repository belegt (Quelle in der Spalte). **Für jedes Modul ist die Statusvergabe Betreiberentscheidung.**

| Modul | Paket | Technisch bereit für `vorlaeufig` | Browser-E2E (dieser Schnitt) | Belegte offene Punkte | Nächster Schritt |
|---|---|---|---|---|---|
| posten | sicherheit | ja (`ausnahmeUi` R2, Wertschema `bekannterPostenOderWechsel`) | **ja**: Einschalten, Objekt/Posten pflegen, Einteilung (Serverstand), Ausschalten, nur lesen, Ausnahmeweg Art. 17 mit Bestätigung, Modulprotokoll ohne Personenbezug — 1024x768 und 390x844, axe | Karte zeigt Posten-Kennungen statt Namen (`kern.jsx` gepinnt, §2a Nachweis); Befunde M-UI-1/-2/-3 (Abschnitt 4) | Betreiberentscheidung Status + `abnahme`; zuerst vor objektbericht |
| objektbericht | sicherheit | ja (keine Datenfelder) | **ja**: Einschalten mit Mitbestimmung vor posten → „wirkt nicht“; nach posten „an“; Vorschau zeigt Objekt | OB-1/3/4 Rechtsgrundlage offen (`wp19-modul-rest-nachweis.md` Tabelle) | erst nach posten; Betreiberentscheidung |
| wachbuch | sicherheit | ja | **ja** (Mitbestimmung): Einschalten erst mit Grundlage und Haken (Knopf vorher gesperrt), Bestätigung gespeichert, Oberfläche sichtbar | Fachfreigabe FN-01/02 (BewachV-Frist) offen; Eingabeweg fehlt (M-UI-4): kein Eintragsformular (`src/module/wachbuch.jsx:7-9` „Eintragen ist noch nicht freigeschaltet“) | Betreiberentscheidung nach FN-01/02; Eingabeweg erst bauen |
| bereichsplan | pflege | ja (`ausnahmeUi`, `bekannterBereich`) | **ja** (`branchenmodule-rest`): Einschalten, Bereich pflegen, Person zuordnen (Serverstand), Übersicht, Änderungsprotokoll, Ausschalten, Ausnahmeweg Art. 17 | — | Betreiberentscheidung |
| pflegequal | pflege | ja | **teilweise**: Einschalten, Leerzustand | Defekt M-PQ1 (Betreuungskraft zählt als Pflegekraft, Fachfrage Q2a) offen; Eingabeweg fehlt (M-UI-4): `pflegeNiveaus` hat in der Anwendung keine Maske | erst nach M-PQ1/Q2a und Eingabeweg |
| bereitschaftsdienst | klinik | ja | **teilweise**: Einschalten, Leerzustand | Fachfragen R3/R4 offen; Eingabeweg fehlt (M-UI-4): `bereitschaftStufen`/`bereitschaft` ohne Maske | Betreiberentscheidung nach R3/R4; Eingabeweg erst bauen |
| geteilterdienst | klinik | ja (keine Datenfelder) | **teilweise**: Einschalten, Oberfläche (leer) | Eingabeweg fehlt (M-UI-4): `zweiterAbschnitt` der Dienstart hat in `src/ansichten/dienstarten.jsx` kein Eingabefeld (nur Vorgabe `null`, `:97`) | Eingabeweg erst bauen |
| funktionsdienst | klinik | ja | **teilweise**: Einschalten, Leerzustand | Eingabeweg fehlt (M-UI-4): `funktionsbereiche`/`funktionsPlan` ohne Maske | Eingabeweg erst bauen |
| rotation | klinik | ja | **teilweise**: Einschalten, Leerzustand | Eingabeweg fehlt (M-UI-4): `rotationen` ohne Maske; RO-1/RO-2 laut Bereitschaftsanalyse 12.11. (nicht neu geprüft) | Eingabeweg erst bauen |
| anlagen | industrie | ja (keine Datenfelder) | **ja**: Einschalten, Oberfläche „Anlagen“ (leer) | Eingabeweg fehlt (M-UI-4): Die Oberfläche verweist auf „Betriebsmittel der Art Anlage“, `MITTEL_ARTEN` (`src/ansichten/betriebsmittel.jsx:17`) kennt keine Art „anlage“; `mindestBesetzung`/`laufzeit` ohne Maske | Eingabeweg erst bauen; zuerst vor maschinenqual |
| maschinenqual | industrie | ja (keine Datenfelder) | **ja**: Einschalten vor anlagen → „wirkt nicht“; nach anlagen „an“, Matrix sichtbar | Matrix bleibt leer, solange in der Anwendung keine Anlage angelegt werden kann (M-UI-4 bei anlagen) | erst nach anlagen |
| kontimodelle | industrie | ja (keine Datenfelder) | **ja** (`branchenmodule-rest`): Einschalten, Assistent rechnet live, ungültige Eingabe benannt, nichts gespeichert | Übernehmen nicht eingehängt (`src/module/index.js`, „hängt WP-19.12 ein“) | Betreiberentscheidung; Übernehmen ist WP-19.12 |

Paketfolge: Ein Paket wird für Kunden erst buchbar (Zustand 5), wenn ALLE seine Module abgenommen sind und `PAKET_FREIGABEN` es freigibt
(Abschnitt 1). Für die Reihenfolge-Aktivierung im synthetischen Testbetrieb bucht der Betreiber über den Pilot-Weg.

## 3 Browser-E2E: Wegwerf-Testserver mit Modulen „vorlaeufig“

Muster: die frühere Testfreigabe des Planers (bis `3fbecea8`). Kein Produktionscode kennt sie (Prüfung D).

| Teil | Datei | Was |
|---|---|---|
| Austausch | `e2e/module-freigabe.mjs` | `registryQuelleAnheben`: in einer KOPIE der Registry-Quelle je Modul `status: "vorlaeufig"` vor die Kennung; fail closed, wenn die Vorgabe `status: "geplant"` oder ein Eintrag nicht genau einmal vorkommt. Keine `abnahme`. Voraussetzungen des Test-Einstiegs: nicht production, Marker, Ablage „dateien“, frischer Datenordner direkt im Temp-Verzeichnis mit Präfix und Markerdatei. |
| Server | `e2e/module-testfreigabe.mjs`, `e2e/module-testfreigabe-haken.mjs` | `node --import e2e/uhr-vorlauf.mjs --import e2e/module-testfreigabe.mjs server.mjs`; Lade-Haken nur für `server/lib/branchenmodule.mjs`. |
| Oberfläche | `e2e/module-vite.config.mjs` | eigener Bau mit Vite-Plugin (derselbe Austausch, genau einmal). |
| Seed | `e2e/module-seed.mjs` | je Projekt ein Raum, ein synthetischer Betrieb (alle vier Pakete gebucht, kein Modul an), drei Personen im Frühdienst am Abnahmetag, Zugänge Leitung/Planung/Betriebsrat. |
| Start | `e2e/module-testumgebung.mjs`, `e2e/global-setup.mjs` | vierter Testserver (Port + 3) neben dem regulären, dem Planer- (Port + 1) und dem Teilweg-Testserver (Port + 2, WP-48); nicht gegen einen fremden Container (Staging-Gate). |
| Spec | `e2e/branchenmodule-ablauf.spec.mjs` | sieben Tests je Projekt 1024x768 und 390x844 (serial), sieben axe-Flächen `module-*` (WCAG 2.2 AA, keine Ausnahme). |
| Spec (Rest) | `e2e/branchenmodule-rest.spec.mjs` | vier Tests je Projekt 1024x768 und 390x844 (serial, eigene Räume `e2e-module-rest-<Projekt>`), vier axe-Flächen: Bereichsplan (Pflege, Zuordnung, Protokoll; Ausnahmeweg), Pflege-/Klinikmodule (Leerzustand), Kontimodelle (Assistent). |
| Prüfung | `pruefungen/e2e-module-testumgebung.test.js` | A Registry unverändert, B Austausch/fail closed, C Voraussetzungen, D kein Produktionsweg, E Seed, F Befund M-UI-2, G axe-Flächen. |

Läufe (lokal, 1 Worker, Mutex): siehe PR-Beschreibung.

**Wächter W-1 (Betreiberentscheidung 2026-11-30 19:32, exakt begrenzt):** `pruefungen/intelligence-planer-testumgebung.test.js` verbot jede
Registrierung eines Lade-Hakens in `e2e/`. Jetzt: Ausnahmeliste `ERLAUBTE_HAKEN` mit GENAU einem Eintrag (`module-testfreigabe.mjs` →
`./module-testfreigabe-haken.mjs`); jede andere Datei und jeder weitere Haken bleiben verboten. Der Austausch von `PLANER_AN` bleibt in JEDER
Datei verboten (auch der erlaubten); Textprüfung: Haken, Einstieg und Austausch nennen weder `PLANER_AN`/`PLANER_AGGREGATE_AN` noch
`engine/planer`/`planeraggregate`, der Haken greift nur über `istRegistryModul`, dessen einziges Ziel `server/lib/branchenmodule.mjs` ist.
Mutationsprobe: zweiter Haken, anderes Ziel, andere Datei, `PLANER_AN`-Austausch → rot. **Erweitert durch Betreiberentscheidung 04.12.2026 Nr. 3 (W-1-Ausnahme P18-13, eng
begrenzt):** Die Liste hat seitdem genau zwei Einträge. Dazugekommen ist `entwurf-testfreigabe.mjs` → `./entwurf-testfreigabe-haken.mjs`; der Haken
gilt nur für `ENTWURFSMODELL_AN` und nur in der isolierten Testumgebung `e2e/entwurf-testumgebung.mjs`. Prüfungen wie beim Modul-Haken:
- Text: Das Ziel ist genau `server/lib/entwurfsmodell.mjs`, ersetzt wird genau eine Zeile. Der Planer und die Registry kommen nicht vor.
- Registrierung erst nach `testfreigabeVoraussetzungen`, sonst bricht der Start ab.
- Mutationsproben stehen in `pruefungen/intelligence-planer-testumgebung.test.js`.
- Im Bild nicht enthalten, keine Aktivierung durch Anfragen: Negativ- und Mutationsnachweis in `pruefungen/e2e-entwurf-testumgebung.test.js` G.

Der Modul-Haken ist seit dem 02.12.2026 ein No-op: Die zwölf Module stehen schon im Code auf „vorlaeufig“, und
`registryQuelleAnheben` prüft nur noch die Gestalt. Der Entwurfs-Haken ist damit der einzige Haken, der tatsächlich etwas verändert.
Seit Review W49 prüft eine einzige Regel (`ladewegeFunde`) alle Ladewege in `e2e/` und `playwright.config.mjs` gegen eine
Positivliste: Haken, `registerHooks`, `--loader`, `--import`-Vorläufe und `NODE_OPTIONS`. Produktionswege (C-3): `pruefungen/e2e-module-testumgebung.test.js`
D prüft Dockerfile (auch Vorlauf/Loader), `.dockerignore` (schließt `e2e` aus, kein `!e2e…`), `vite.config.js`, ALLE `package.json`-Skripte,
`.github/workflows/` und `deploy/` mit Negativnachweis und neun Mutationsproben.

## 4 Befunde aus den Browserläufen

| Kennung | Befund (belegt) | Wirkung | Stand |
|---|---|---|---|
| M-UI-2 | `src/module/zugriff.js` `modulKontext` las `sitz.rolle`; die App setzt für jede Betriebssitzung `sitz.rolle = "kunde"` (`src/App.jsx:1343`, RB-3), die Rolle des Zugangs steht in `sitz.zugangRolle`. Ebenso `src/module/dienstzeit.js` `dienstzeitStand`. | Auch die Leitung bekam „keiner“: Posten-Pflege und -Einteilung („Objekte und Posten pflegt die Leitung oder die Planung.“), Wachbuchzugriff, Objektbericht „voll“, Bereichsplan-Schreiben — jede rollenabhängige Moduloberfläche war in der echten App gesperrt. Die Unit-Prüfungen übergaben `{ rolle: "leitung" }` und sahen es nicht. | **behoben** in diesem Schnitt (nicht gepinnte Dateien): `sitzungsRolle(sitz)` = Zugangsrolle, sonst `sitz.rolle`; nie die Rolle der Person; „kunde“, Betreiber, fehlend bleiben „keiner“. Prüfung F, Browser-Test 3. |
| M-UI-1 | Nach dem Einschalten eines mitbestimmungsrelevanten Moduls übernimmt die Oberfläche nur den ETag, nicht den vom Server gesetzten `bestaetigtAm` (`src/speicher.js` nach 200). Bis zum Neuladen zeigt die Zeile „eingeschaltet, aber ohne Bestätigung der Mitbestimmung — wirkt nicht“, die Oberfläche des Moduls fehlt. | Irreführende Anzeige; Server wirkt richtig. | offen. Pin vom Betreiber genehmigt (30.11. 19:32): `kern.jsx:323` `setze` → neue Aktion `branchenmoduleSetzen` (`src/app/aktionen/betrieb.js`: speichern, dann Serverstand nachladen). Die Änderung an der gepinnten Datei wurde in diesem Lauf von der Rechteprüfung der Arbeitsumgebung abgewiesen und ist NICHT umgesetzt; der Test lädt weiter neu und hält den Befund als Anmerkung fest. |
| M-UI-3 | Die Ansicht „Betrieb“ steht in der Navigation nur mit `org.edit` (`src/app/navigation.js:77`); `src/App.jsx:690-699` sieht für die Planung eine eigene Betriebsansicht mit den Branchenmodulen vor („nutzt eingeschaltete Module“). | Die Planung erreicht die Moduloberflächen (u. a. Posten-Einteilung, die ihr laut `zugriff.js` und Server zusteht) in der Oberfläche nicht. | **behoben** (Betreiberentscheidung 30.11. 19:32): `src/app/navigation.js` Eintrag „Betrieb“ mit `BETRIEB` → `betriebAnsichtErlaubt`: `org.edit` wie bisher, dazu Person UND Zugang „planer“ (wie die Abzweigung in `App.jsx`); kein neues Recht, Schalten bleibt `org.edit`, der Server entscheidet. Prüfung H, Browser-Test 8 (axe `module-planung-betrieb`). |
| M-UI-4 | Für die Daten von wachbuch, pflegequal, bereitschaftsdienst, funktionsdienst, rotation, anlagen (Art „anlage“, Mindestbesetzung, Laufzeit) und geteilterdienst (`zweiterAbschnitt`) gibt es in der Anwendung keine Eingabemaske (Belege in Tabelle 2; Suche in `src/` außerhalb `src/module/` nur Feldbezeichnungen). | Ein eingeschaltetes Modul zeigt im Betrieb nur den Leerzustand; Daten entstehen nur über die Programmschnittstelle (Server prüft den Schreibweg). Eine Aktivierung bloß per Status brächte keine nutzbare Funktion. | offen, **Betreiberentscheidung**: Eingabewege je Modul bauen (Reihenfolge, Umfang) oder Modul bis dahin nicht aktivieren. Browser-Test „Pflege- und Klinikmodule“ hält die Zahl der Eingabefelder als Anmerkung fest. |

## 5 Betreiberentscheidungen

Getroffen 2026-11-30 19:32: W-1 (umgesetzt), M-UI-3 (umgesetzt), Pin M-UI-1 (genehmigt, Umsetzung in diesem Lauf blockiert), G3-Sollwerte je Modul (eigener PR). Offen:

1. Status `vorlaeufig` + `abnahme { datum, nachweis }` je Modul, in der Reihenfolge posten → objektbericht, anlagen → maschinenqual;
   fachlich zuerst die offenen Punkte der Tabelle 2 (FN-01/02, OB-1/3/4, M-PQ1/Q2a, R3/R4).
2. Buchung im Testbetrieb über Pilot oder später `PAKET_FREIGABEN` (Zustand 5) je Paket.
3. M-UI-1: Freigabe der Dateiänderung an `src/module/kern.jsx:323` in der Arbeitsumgebung (Rechteprüfung).

## 6 M-UI-4: Eingabemasken der Moduldaten (R2, Entscheidung 30.11.2026)

Befund: Für mehrere Module gab es in der App keine Maske für ihre Daten. Umgesetzt in NICHT gepinnten Dateien (Masken ohne JSX unter
`src/module/*-pflege.js`, eingehängt über `src/module/index.js`; die Übersichten `*.jsx`, `kern.jsx`, `betriebsmittel.jsx`, `dienstarten.jsx`
bleiben byte-gleich). Gemeinsamer Schreibweg `src/module/modul-pflege.js` `modulSchreibeVon`: nur mit Pflegestufe der Zugangsrolle
(`zugriff.js` `modulPflegeFuer`: Leitung „leitung“, Planung „planung“, sonst null — fail-closed, Kundenrolle/Betreiber null), nur bei wirkendem
Modul (`modulAktiv`, ausgeschaltet = nur lesen) und nur für die Felder der Maske. Der Server bleibt maßgeblich. **Kein Status, keine `abnahme`,
kein Schalter geändert.**

| Modul | Server-Schreibweg vorher | Rechte (Server = Maske) | Maske neu | Server ergänzt | Offen (fachlich/sicherheitlich) |
|---|---|---|---|---|---|
| posten / objektbericht | vorhanden / keine Daten | — | bestand schon (`posten-pflege.js`) | — | wie Tabelle 2 |
| anlagen | ja (Betriebsmittel, `anlagenZusammen`, Altmodulwache) | Leitung, Planung | `anlagen-pflege.js`: Anlage anlegen/entfernen, Name, Mindestbesetzung je Dienst, Laufzeit (Wochentage, Ausnahmen) | **Waisenschutz** `anlagenWaisenschutz` (Anlage mit Kompetenz nicht entfernbar, auch nicht durch Artwechsel; in `rechte.mjs` nach den Modulschreibwegen) | Betriebsmittelansicht zeigt bei Art „anlage“ kein Artenschild (`MITTEL_ARTEN`, gepinnt) — kosmetisch, optionaler Pin `betriebsmittel.jsx:17`; Übersichtstext „als Betriebsmittel der Art Anlage anlegen“ (gepinnt `anlagen.jsx:18`) verweist auf den alten Weg |
| maschinenqual | ja (Kompetenzen, `maschinenqualZusammen`) | Leitung, Planung | `maschinenqual-pflege.js`: Bedienung / befähigte Person je Anlage aus `maschinenKompetenzVorlage` (je einmal) | — | Nachweise je Person weiter in der Ansicht Kompetenzen; M2 a/M3 a (BetrSichV, TRBS) „zu prüfen“; **Befund M-MQ-1** (Browserlauf): Personen ohne Feld `kompetenzNachweise` (etwa frisch angelegte) stehen in der Matrix auch für die Leitung als „nicht bewertbar“, nicht „fehlt“ (`modul-maschinenqual.mjs` `nachweiseBekannt` unterscheidet „nicht ausgeliefert“ nicht von „keine Nachweise“) — **behoben in integration (#706)**; nach dem Abgleich wirkt `mitVollstaendigenNachweisen` in `maschinenqual-pflege.js` nur auf die Anzeige der Matrix |
| geteilterdienst | ja (Dienstarten, `geteilterdienstZusammen`) | Leitung, Planung (org.edit/pattern.edit) | `geteilterdienst-pflege.js` am Ort „dienstart“: zweiten Abschnitt anlegen/bearbeiten/entfernen | — | Stempeln je Abschnitt nicht angebunden (T3 a) |
| funktionsdienst | ja (`modul-wege.mjs`) | Bereiche: nur Leitung; Einteilung: Leitung, Planung | `funktionsdienst-pflege.js`: Bereiche (Name, Soll, Qualifikationen), Einteilung je Person im Dienst | **Waisenschutz** in `funktionsZusammen` (Bereich mit Einteilung nicht entfernbar; aus nur bei der Löschung auf dem Ausnahmeweg dieses Moduls, nicht bei einer Berichtigung). Hinweis: Der Schutz zählt auch Einteilungen früherer Tage; ein einmal genutzter Bereich lässt sich deshalb praktisch nur über den Ausnahmeweg (Löschung der Einteilungen, dann des Bereichs) entfernen | — |
| bereitschaftsdienst | ja | Stufen: nur Leitung; Dienste: Leitung, Planung | `bereitschaft-pflege.js`: Stufen (Art, Faktor leer = ungeklärt, Quelle; gebundene Stufe gesperrt), Dienst je Person/Tag mit Inanspruchnahmen, Entfernen | — (Waisenschutz bestand: „Stufe unbekannt“) | R3 (Opt-out), R4 (Ruhezeit) offen |
| pflegequal | ja | nur Leitung | `pflegequal-pflege.js`: Niveaus (Gruppe, Versorgung, Qualifikationen) | — | M-PQ1/Q2a, Q3 b offen |
| rotation | ja | nur Leitung | `rotation-pflege.js`: Einsatz/Zugehörigkeit/Ziel eintragen, entfernen | — | RO-1/RO-2 (§ 99 BetrVG) nicht neu geprüft; Löschschutz der Einheiten bei Rotationsverweisen seit #706 in integration (`rotationEinheitenSchutz`, läuft in `rechte.mjs` neben dem Waisenschutz der Anlagen) |
| wachbuch | seit #704 eigener Weg `POST /api/wachbuch` (WB-1, nur anhängen, Verfasser/Zeit vom Server) | Leitung, Planung, Beschäftigte — jeweils nur am Tag auf einem Posten des Objekts eingeteilt; nicht SV/BR/Kundenrolle | in integration: `src/module/wachbuch-eintrag.js` (Tagesansicht) | — | SV-Eintragsrecht (R-1) und Rückreichweite des Eintragstags offen (Betreiber); FN-01/02 |

**Wachbuch — Stand 2026-12-01:** Der unten beschriebene STOPP ist durch #704 (WB-1, `POST /api/wachbuch` und `wachbuch-eintrag.js`) aufgelöst; der Absatz bleibt als Begründung stehen. Ursprünglicher Befund (30.11.): (1) Wer eintragen soll (Wachpersonal = Beschäftigte), hat keinen
Schreibweg; ein eigener Endpunkt ist offen (WB-1, `modul-wege.mjs` Kopf, RECHTEMATRIX ²⁹). (2) Der bestehende Weg über den Voll-PUT setzt
`vonId` und `erfasst` am Server; die Oberfläche übernimmt nach 200 nur den ETag (wie M-UI-1). Das nächste Speichern derselben Seite schickte den
Eintrag ohne diese Felder und würde mit „ein gespeicherter Eintrag wird nicht geändert“ abgewiesen — ein Formular auf diesem Weg wäre ohne
Neuladen-Mechanik (gepinnte `kern.jsx`/`App.jsx` bzw. neuer Endpunkt) nicht verlässlich bedienbar. Vorschlag: eigener Endpunkt
`POST /api/wachbuch` (nur anhängen, Verfasser/Zeit vom Server, Rechte nach WB-1), Antwort mit dem gespeicherten Eintrag.

Prüfungen: `pruefungen/modul-masken-industrie.test.js`, `pruefungen/modul-masken-klinik-pflege.test.js` (Rollen am Server LT/PL/SV/MA/BR,
Modul aus/„geplant“, Form, Waisenschutz, Masken je Rolle; Mutationsproben siehe PR); Browser-E2E Tests 9–11 in
`e2e/branchenmodule-ablauf.spec.mjs` (axe `module-industrie-masken`, `module-klinik-masken`, `module-planung-masken`).
