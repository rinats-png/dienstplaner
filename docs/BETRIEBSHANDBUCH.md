# Betriebshandbuch CENTRIC

Stand 2027-01-01, Integrationsstand `77a1dc408` (Wave-39-Doku-Parität; ursprüngliche Basis `b84de34`, WP-41). Einstieg für den Betrieb des Dienstes. Dieses
Handbuch verknüpft die Einzeldokumente, statt sie zu wiederholen — maßgeblich ist jeweils das
verlinkte Dokument. Es enthält keine Adressen, Zugangsdaten, Codes oder Schlüssel.

| Thema | Dokument |
|---|---|
| Auslieferung von Hand, Umgebung, erste Einrichtung | [BEREITSTELLUNG.md](../BEREITSTELLUNG.md) |
| Auslieferung automatisiert (deploy.sh, Freigabe) | [DEPLOY-AUTOMATISIERUNG.md](DEPLOY-AUTOMATISIERUNG.md) |
| Sicherung außer Haus, Probe-Restore, Ernstfall | [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) |
| S-9 Erstfreigabe-Vorlage (§11, 01.01.2027) | [S9-ERSTFREIGABE-VORLAGE-2027-01-01.md](acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md) |
| Überwachung, /gesund, Alarm (`D-14`) | [BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md) |
| Host-Alarmierung (`alarm.sh`), externe Dienste (`D-14`) | [BETRIEB-ALARMIERUNG.md](BETRIEB-ALARMIERUNG.md) |
| Sicherungsalarm (`sicherung-alarm.mjs`, IONOS-SMTP) | [BETRIEB-SICHERUNGSALARM.md](BETRIEB-SICHERUNGSALARM.md) |
| Wartungsplan Option A (`D-23` / `BE-05`, `P0-E1`, `BE-3`, Kombi-Probe) | [D23-BE05-WARTUNGSPLAN-RUNBOOK.md](betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md) |
| Gebündelte Betreibersitzung & Mail-/Push-Prüfplan (`D-24`) | [D24-BETREIBERSITZUNG-TESTPLAN.md](betrieb/D24-BETREIBERSITZUNG-TESTPLAN.md) |
| P4-Betriebsmaßnahmen (Vorprüfung `erstleitung-streng`, Anker, A32) | [P4-BETRIEBSMASSNAHMEN-2026-12-19.md](betrieb/P4-BETRIEBSMASSNAHMEN-2026-12-19.md) |
| Störungen Schritt für Schritt | [INCIDENT-RUNBOOK.md](INCIDENT-RUNBOOK.md) |
| Welcher Wiederherstellungsweg wann | [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) |
| Sicherheitsmaßnahmen und Restrisiken | [SICHERHEIT.md](../SICHERHEIT.md) |
| Proxy und X-Forwarded-For | [CADDY-UND-XFF.md](CADDY-UND-XFF.md) |
| Branch-Schutz (Empfehlung) | [BRANCH-SCHUTZ.md](BRANCH-SCHUTZ.md) |
| Wer sieht was | [RECHTEMATRIX.md](../RECHTEMATRIX.md) |
| Handbuch je Rolle | [handbuch/README.md](handbuch/README.md) |
| Vorlage der Laufzeitumgebung | [.env.example](../.env.example) |
| Import von Personal- und Schichtdaten aus Dateien (Funktion bleibt aus) | Abschnitt 6 dieses Handbuchs |
| Freigegebene Bilder | [deploy/FREIGEGEBENE-IMAGES.md](../deploy/FREIGEGEBENE-IMAGES.md) |

## 1. Architektur in Kürze

    Browser ─ HTTPS ─ Caddy (TLS, Sicherheitsköpfe) ─ Netz „proxy“ ─ Container centric-dp-web:3000
                                                                       node server.mjs
                                                                       ├─ dist/ (Oberfläche)
                                                                       ├─ server/funktionen/*.mjs (API)
                                                                       └─ Dateiablage /data (Bind-Mount ./data)

- **Ein Prozess je Ablage.** Die Prozesssperre (`/data/.prozess`) verhindert einen zweiten; nach einem harten
  Abbruch übernimmt der neue Container sie nach bis zu ~50 s.
- **Keine Datenbank.** Stores unter `/data`: `centric` (Betriebe, Konten, Zugänge, Sicherungen),
  `centric-sitzungen`, `centric-accountsitzungen`, `centric-takt` (Bremse), `centric-spur` (Protokoll);
  Punkt-Ordner `.gesund/` für die Probe von /gesund.
- **Bild nur per Digest** (`IMAGE_DIGEST` in der `.env`, Freigabeliste), Basisbild per Digest gepinnt, im Endbild
  kein npm. Kein Port nach außen; Caddy erreicht den Container über das Docker-Netz.
- **Zugänge:** Zugangscodes je Rolle und Betrieb; Konten mit E-Mail und Passwort (öffentliche Registrierung
  vorerst aus); Verwalterschlüssel für `/einrichten` (Skripte des Betreibers); Zwei-Faktor für
  Verwalterschlüssel und Betreibercodes (TOTP).

## 2. Konfiguration

Alle Variablen, die der Code liest (abgeleitet aus `server/`, `server.mjs`, `werkzeug/`), mit Vorgabe. „Vorlage“ =
steht in [.env.example](../.env.example). Werte mit Geheimnischarakter stehen nie im Repository.

### Pflicht und Grundlagen

| Variable | Bedeutung | Vorgabe | Vorlage |
|---|---|---|---|
| `IMAGE_DIGEST` | Bild per Digest (nur Compose) | keine — ohne bricht Compose ab | ja |
| `NODE_ENV` | `production` im Betrieb | — | ja |
| `PORT` | Port im Container | `3000` | ja |
| `CENTRIC_LAUSCHADRESSE` | Adresse, auf der der Server lauscht (W247); im Container leer lassen. Lokale Prüfwege setzen `127.0.0.1` | alle IPv4-Schnittstellen | ja |
| `CENTRIC_DATEN` | Wurzel der Ablage | `/data` | ja |
| `CENTRIC_ABLAGE` | nur `dateien` zulässig | `dateien` | ja |
| `CENTRIC_ZUSTAND` | Schlüsselepoche der Sicherungsschlüssel (Wiederherstellungsschutz), AUSSERHALB von `CENTRIC_DATEN`, nie sichern oder zurückspielen; nicht nutzbar (nicht schreibbar, fehlt und nicht anlegbar, in der Ablage) → `/gesund` 503 (`zustand`), kein Zugang, keine Registrierung, keine Sicherungsschlüssel (BEREITSTELLUNG 5.4, BETRIEB-UEBERWACHUNG) | `<CENTRIC_DATEN>-zustand` (compose: `/zustand`) | ja |
| `CENTRIC_SCHREIBHALT_MAX_MS` | längster Schreib-Halt für die Sicherung unter Last (WP-28c, `server/lib/schreibhalt.mjs`): Die nächtliche Sicherung bittet über `<CENTRIC_ZUSTAND>/schreibhalt` (Dateikanal, kein Netz) um einen kurzen Halt neuer Schreibvorgänge; danach läuft immer alles weiter. Ganze Millisekunden, höchstens `10000`; `0` schaltet den Kanal ab (Sicherung dann nur mit Ruhezeit); Unlesbares → Vorgabe. Nie gehalten: Lesen, Sitzungs- und Bremsdaten, Einmal-Token-Einträge selbst, Schlüsselepoche/`skbindung`. Kurz verzögert (bis zur Freigabe, höchstens bis zur Frist), nie abgewiesen: alles, was gesicherte Daten schreibt oder eine der Reihen betritt — u. a. Stempel, Speichern, Einlösen von Einladungs-/Rücksetz-Token (token.mjs), Zwei-Faktor-Einrichtung und -Anmeldung auch der Betreiber (zweifaktor.mjs), Protokolleinträge (`centric-spur`). **Release-Hinweis (Betreiberfreigabe):** nach der Auslieferung sofort aktiv; während eines Halts (typisch 0,1–0,5 s, höchstens die Frist) dauern Stempel und Speichern entsprechend länger (BETRIEB-SICHERUNG §5) | `3000` | ja |
| `CENTRIC_BASIS` | öffentliche Adresse; Herkunftsprüfung, Links in Mails, Cookie | Adresse der Anwendung | ja |
| `CENTRIC_KONTAKTFORMULAR` | Kontaktformular der Website `POST /api/kontakt` (E-10, `server/funktionen/kontakt.mjs`); an nur bei genau `true`, sonst 404 vor allem anderen (kein Rumpf, keine Bremse, kein Protokoll) | aus | nein |
| `CENTRIC_KONTAKT_POSTFACH` | Zieladresse der Kontaktanfragen; Pflicht, wenn das Formular an ist (sonst 503) | – | nur mit Formular |
| `CENTRIC_KONTAKT_HERKUNFT` | zulässige Herkunft(en) des Formulars, kommagetrennt; nur von dort nimmt der Weg Anfragen an | `https://centric-dienstplanung.de` | nein |
| `CENTRIC_PFEFFER` | Pfeffer für Code- und Konten-Prüfsummen, Schlüssel für Zwei-Faktor-Geheimnisse; **nie ändern** (siehe unten „Pfeffer: Start und Vorabprüfung“) | — (Pflicht) | ja |
| `CENTRIC_PFEFFER_ALT` | **Nur temporär im Prozess-Env** für das Offline-Rotationswerkzeug `server/werkzeug/pfeffer-rotieren.mjs` (OP-13: bisheriger Pfeffer, ausschließlich Offline-Modus `--modus hart-schnitt --bestaetigung JA`; `--modus dual-uebergang` / PR-3 ist deaktiviert, Exit `2`; Ablauf: [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md)); **nie** in die laufende App-`.env` eintragen | — | nein (nur Offline-CLI, nie in .env) |
| `CENTRIC_PFEFFER_NEU` | **Nur temporär im Prozess-Env** für das Offline-Rotationswerkzeug `server/werkzeug/pfeffer-rotieren.mjs` (OP-13: neuer Pfeffer, mind. 32 Zeichen, ausschließlich Offline-Modus `--modus hart-schnitt --bestaetigung JA`; `--modus dual-uebergang` / PR-3 ist deaktiviert; Ablauf: [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md)); **nie** in die laufende App-`.env` eintragen | — | nein (nur Offline-CLI, nie in .env) |
| `CENTRIC_VERTRAUTE_PROXYS` | wem X-Forwarded-For geglaubt wird: **nur Caddys feste Adresse** (das Subnetz ist nicht empfohlen); leer = niemandem, und `deploy.sh` liefert nicht aus; ungültig = kein Start | leer | ja |
| `CENTRIC_ADMIN` | Ursprungsschlüssel für das erste Verwalterkonto. **Produktion:** nach dem ersten benannten Verwalterkonto entfernen. **Staging:** die Gate-Proben brauchen ihn — nur für deren Dauer setzen | — | ja |

**Pfeffer: Start und Vorabprüfung (ABN-C1).** Fehlt `CENTRIC_PFEFFER` oder ist er leer, startet der Server in der Auslieferung (`NODE_ENV=production`) nicht: Meldung „CENTRIC_PFEFFER fehlt oder ist leer … Start verweigert“ auf stderr (ohne Wert), Exit 1, noch vor Ablage und Port. Im Container heißt das: Neustartschleife (Status `restarting`, `restart: unless-stopped`), der Healthcheck wird nie `healthy`. Die Voraussetzung gilt für jeden Start mit `NODE_ENV=production`, also auch für Staging (VPS `deploy/staging-o2/.env`). Vorabprüfung ohne Ausgabe des Wertes: in der `.env` (Produktion und Staging) muss eine Zeile `CENTRIC_PFEFFER=` mit nichtleerem Wert stehen; geprüft wird nur „nicht leer“ (z. B. `grep -Eq '^CENTRIC_PFEFFER=.+' .env && echo vorhanden`; den Wert nie ausgeben oder ins Protokoll schreiben). Den Pfeffer **nie neu erzeugen oder ändern**: Alle bestehenden Codes, Marken und Zwei-Faktor-Geheimnisse wären ungültig; fehlt er, ist das eine Sache für den Betreiber (Wiederherstellung aus der Sicherung der `.env`), kein Fall für einen neuen Wert. Ohne Pfeffer läuft der ungesalzene SHA-256-Weg nur noch in Entwicklung und Test. Hinweis zur Bündelung: `server.mjs` ist Startblockquelle des Release-Gates (`werkzeug/release-pruefung.mjs`, `startblockQuellen`); die Änderung am Start verändert dessen Prüfsumme.

### Funktionen

Die Spalte „Vorgabe“ nennt die Vorgabe des Codes und der Vorlagen. Was in der Produktion tatsächlich an ist, steht je Schalter als „Produktion: an seit …“ in der Beschreibung und gesammelt im Abschnitt „Produktionsstand der am 17.12.2026 zusätzlich freigegebenen Schalter und Konstanten“ weiter unten.

| Variable | Bedeutung | Vorgabe | Vorlage |
|---|---|---|---|
| `CENTRIC_PUBLIC_REGISTRATION` | öffentliche Selbstregistrierung; nur genau `true` schaltet ein | aus | ja (auskommentiert) |
| `CENTRIC_DEMO_REGISTRIERUNG` | Demo-Registrierung (B1, 18.12.2026): ohne freigegebenen Rechtstextstand gilt statt der Rechtstexte der ausdrücklich vorläufige Demo-Stand (zwei kurze Demotexte, kostenloses Demo-Konto ohne Vertrag); öffnet zusammen mit `CENTRIC_PUBLIC_REGISTRATION=true` die Registrierung für beliebige Internetnutzer, verlangt einen eingerichteten Mailweg, Honigtopf und Zeitmarke, höchstens 200 Registrierungen je Tag; nur genau `true` schaltet ein; öffnet den alten Selbststart `/starten` nicht; Aktivierung und Rückweg: `docs/acc45/B-DEMO-AKTIVIERUNG-2026-12-18.md` | aus | ja (auskommentiert) |
| `CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE` | Frist in Tagen (seit der letzten Änderung), nach der der tägliche Aufräumlauf unbestätigte Selbstregistrierungen löscht: selbst registriert, Status „eingeladen“, Adresse unbestätigt, kein Passwort, kein Testbetrieb, keine (auch keine frühere) Mitgliedschaft. Gelöscht werden Datensatz, Kennungszeiger und Versandbuch; die abgelaufenen Token im selben Lauf. Protokoll nur die Anzahl. Eingeladene Konten bleiben immer. Ganze Zahl ≥ 1, sonst Vorgabe (W6e, `lib/accounts.mjs`) | 7 | ja (auskommentiert) |
| `CENTRIC_KONTO_TESTBETRIEBE_JE_TAG` | Höchstzahl der Testbetriebe über Konten (`POST /api/account/testbetrieb`) je Tag (UTC), insgesamt; darüber 429 `tagesgrenze`, der Anspruch bleibt offen. Zähler nicht lesbar: 503, kein Betrieb (fail-closed). Ganze Zahl ≥ 0 (0 = keiner), sonst Vorgabe. Zusätzlich gilt der Anspruch je **Anspruchsadresse** (kleingeschrieben, ohne `+tag`, bei gmail.com/googlemail.com ohne Punkte im lokalen Teil): ein zweites Konto für dasselbe Postfach bekommt keinen Testbetrieb (409). Vermerk `testanspruch:<Prüfwert>` ohne Adresse (W6e, `lib/provisionierung.mjs`) | 50 | ja (auskommentiert) |
| `CENTRIC_SELBSTSTART` | öffentlicher Selbststart (Raum und Betrieb anlegen); nur genau `true` schaltet ein | aus | ja (auskommentiert) |
| `CENTRIC_DEMO` | öffentlicher Demozugang (`/api/demo`, `/api/demos`, Beispielbetriebe auf der Anmeldeseite); nur genau `true` schaltet ein; unabhängig von `CENTRIC_SELBSTSTART` | aus | ja (auskommentiert) |
| `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` | B3-3: Selbststart gibt nur den an die Leitungsperson gebundenen Leitungscode aus (`einladen: true`), keine personenlosen bzw. Platzhalter-Codes für weitere Rollen; nur genau `true` schaltet ein; bestehende Codes bleiben gültig (`docs/SELBSTSTART-SCHALTER.md`) **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Ohne sichtbare Wirkung, solange die öffentliche Anlage geschlossen ist (Rechtstextstand `FREIGEGEBENER_STAND` nicht gesetzt; keine rechtliche Freigabe, Selbstregistrierung und Selbststart öffnen sich dadurch nicht). Später gibt der Selbststart nur den an die Leitungsperson gebundenen Code aus; weitere Personen lädt die Leitung unter Team > Personal > Einladungen ein. | aus | nein |
| `CENTRIC_PLANER_FAEDEN` | Planer-Berechnung im Hintergrund (B-4): Anzahl der Rechenfäden, ganze Zahl 1 bis 8. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 2 | ja (auskommentiert) |
| `CENTRIC_PLANER_WARTESCHLANGE` | Aufträge gesamt (wartend + laufend), 1 bis 1000. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 8 | ja (auskommentiert) |
| `CENTRIC_PLANER_JE_RAUM` | Aufträge je Raum (alle Betriebe darin), 1 bis 1000. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 10 | ja (auskommentiert) |
| `CENTRIC_PLANER_JE_BETRIEB` | Aufträge je Betrieb, 1 bis 100. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 3 | ja (auskommentiert) |
| `CENTRIC_PLANER_JE_PERSON` | Aufträge je Person, 1 bis 20. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 2 | ja (auskommentiert) |
| `CENTRIC_PLANER_LAUFZEIT_MS` | Höchstlaufzeit eines Auftrags in Millisekunden, 50 bis 900000. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 90000 | ja (auskommentiert) |
| `CENTRIC_PLANER_HEAP_MB` | Heap-Grenze je Faden in MB, 16 bis 4096. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 192 | ja (auskommentiert) |
| `CENTRIC_PLANER_JUNG_MB` | Grenze des jungen Heap-Bereichs je Faden in MB, 4 bis 512. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 24 | ja (auskommentiert) |
| `CENTRIC_PLANER_WARTESCHLANGE_MB` | Bytegrenze der wartenden Bestandskopien in MB, 1 bis 4096. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 32 | ja (auskommentiert) |
| `CENTRIC_PLANER_ERGEBNISSE_MB` | Bytegrenze der gehaltenen Ergebnis-Datensätze im Auftragsspeicher in MB, 1 bis 1024. Nur ganze Zahlen im genannten Bereich gelten, ungültige Werte zählen nicht (Standardwert). Grenzen vorläufig bis zur Messung auf der Zielhardware; der Planer selbst bleibt aus (`PLANER_AN` im Code) | 32 | ja (auskommentiert) |
| `CENTRIC_PLANER_AUTO_SCHEDULER` | Hintergrund-Scheduler der autonomen Planung (P0-A, `server/lib/planer-auto.mjs`): nur der Wert `aus` (Groß-/Kleinschreibung egal) schaltet den Scheduler ab; jeder andere Wert lässt ihn aktiv. Pro Betrieb bleibt `"automatisch"` trotzdem striktes Opt-in | an | ja (auskommentiert) |
| `CENTRIC_PLANER_AUTO_DEBOUNCE_MS` | Wartezeit nach einer Planänderung in Millisekunden vor dem automatischen Planungslauf (P0-A, `server/lib/planer-auto.mjs`), ganze Zahl 0 bis 600000; ungültige Werte fallen auf den Standardwert zurück | 30000 | ja (auskommentiert) |
| `CENTRIC_PLANER_AUTO_TAKT_MS` | Prüftakt des Planer-Auto-Schedulers für fällige Aufgaben in Millisekunden (P0-A, `server/lib/planer-auto.mjs`), ganze Zahl 200 bis 300000; ungültige Werte fallen auf den Standardwert zurück | 15000 | ja (auskommentiert) |
| `CENTRIC_PLANER_AUTO_SWEEP_MS` | Zeitraum-Sweep-Takt des Planer-Auto-Schedulers über alle Räume in Millisekunden (P0-A, `server/lib/planer-auto.mjs`), ganze Zahl 200 bis 3600000; ungültige Werte fallen auf den Standardwert zurück | 60000 | ja (auskommentiert) |
| `CENTRIC_AUSFALLKETTE_AN` | Master-Schalter der automatischen Ausfall- und Nachbesetzungskette (P0-C / P02, `server/lib/ausfallkette.mjs`); nur genau `true` schaltet ein. Globaler Code-Default ist `false` (fail-closed). Zusätzlich braucht jeder Pilotbetrieb ein explizites Opt-in (`einstellungen.ausfallkette.an: true`) mit nicht-leerem `freigabeRef` sowie abgeschlossener Zustellprüfung (`zustellpruefungOk: true`, gültigem `zustellpruefungAm`, nicht-leerem `zustellpruefungRef`). In `docs/acc45/RELEASE-SCHALTER.json` als `schalter-aus` geführt. Abwärtskompatibler Alt-Fallback `AUSFALLKETTE_AN` greift nur, wenn `CENTRIC_AUSFALLKETTE_AN` nicht gesetzt ist | `false` (aus) | ja (auskommentiert) |
| `CENTRIC_AUSFALLKETTE_TAKT_MS` | Prüftakt des Ausfallkette-Workers in Millisekunden (P0-C, `server/lib/ausfallkette.mjs`, `server.mjs`); wirkt nur im QA-Modus (`CENTRIC_QA_MODUS=1`, geklemmt auf 200–30000 ms, Vorgabe 500 ms), sonst fest 30000 ms. In `docs/acc45/RELEASE-SCHALTER.json` als `konfiguration` geführt. Abwärtskompatibler Alt-Fallback `AUSFALLKETTE_TAKT_MS` greift nur, wenn `CENTRIC_AUSFALLKETTE_TAKT_MS` nicht gesetzt ist | `30000` (QA: `500`) | ja (auskommentiert) |
| Budget der Planer-Variablen | Fäden × (Heap + 1,5 × Jung + 8 + 48 Grundlast) + 320 (Hauptprozess) + Warteschlange-MB + 8 (Rohergebnisse) + Ergebnisse-MB + 512 (höchstens 2 Import-Kindprozesse × 256 MB Heap; das Adressraumlimit von 1,5 GB je Kind ist virtueller Adressraum, kein RSS) + 410 (Reserve, 20 % des Containers) muss in das Containerlimit 2048 MB passen (Standard: 320 + 32 + 8 + 32 + 2 × (236 + 48) + 512 + 410 = 1882 MB; 166 MB bleiben unverplant). Passt eine Einstellung nicht, gelten für Fäden, Heap und beide Bytegrenzen die Standardwerte. Die Formel steht in `server/lib/planer-auftrag.mjs` (`SPEICHER_BUDGET`) und wird in `pruefungen/intelligence-planer-auftrag.test.js` gegen `deploy/compose.yml` geprüft | – | – |
| Ressourcengrenzen des Containers (`deploy/compose.yml`) | Host (IONOS-VPS): 6 vCPU, 7,7 GiB RAM, rund 6,4 GiB verfügbar, 219 GB Platte frei. Container (Betreiberentscheidung 2026-11-30): Speicher `2048m` (`deploy.resources.limits.memory`), kein Swap (`memswap_limit: 2048m`, gleich dem Speicherlimit), `deploy.resources.limits.pids: 2048` (Fork-/Thread-Sturm-Schutz, großzügig für Node, Planer-Worker und Import-Kindprozesse) und `deploy.resources.limits.cpus: "4"` (4 von 6 vCPU); Reserve für Caddy, Staging-Läufe und Betriebssystem: 2 vCPU und rund 4,4 GiB der verfügbaren 6,4 GiB RAM. Alle vier Grenzen beschränken keine Produktfunktion und keine Mitarbeiterzahl; die Kapazität wird nach dem Deployment unter synthetischer Last gemessen. Übergang für den laufenden Container bis zur Neuerstellung (Betreiberhandlung, wirkt nur bis zur Neuerstellung; das neue Compose übernimmt die Werte): `docker update --memory 2g --memory-swap 2g --pids-limit 2048 --cpus 4 centric-dp-web` | – | – |
| `CENTRIC_TEILSPEICHERUNG` | Teilspeicherung je Segment mit Versionen (WP-48.3: `POST /api/bestand/teile`, `teile` im `GET /api/bestand`) und Löschlauf der Leitung als eigener Weg (WP-48.4: `POST /api/loeschlauf`, Vorschau und bestätigte Ausführung, dieselbe Regel und Schreibkette wie der Löschlauf über das Speichern); nur genau `true` schaltet ein, alles andere bleibt aus (fail-closed: beide Wege 404, GET ohne `teile`, Speichern und Löschlauf über den Voll-PUT wie bisher). Der tägliche Datenschutzlauf (`CENTRIC_DATENSCHUTZLAUF`) ist davon unabhängig. Stand WP-48 (21.12.2026): Server-Teilweg (48.3, #224), Löschlauf-Endpunkt (48.4, #346) und Oberfläche inkl. Löschlauf-Knopf (48.5, #342/#348/#350, `src/speicher.js`, `src/app/aktionen/ausgaben.js`) sind gebaut und angebunden; Code-Default/Vorlagen-Guard bleiben aus, bis Staging-Messung (WP-48.9), `ablage-pruefen` auf einer Sicherungskopie, Betriebsumfang und Betreiberfreigabe vorliegen (`docs/acc45/WP48-TEILSPEICHERUNG.md` 7.2, 7.5, 7.7, 7.11/7.12). WP-48 bleibt `IN_PROGRESS` | aus | ja (auskommentiert) |
| `CENTRIC_TEILPUT_INKREMENTELL` | Teil-PUT inkrementell (Variante C, `docs/acc45/VARIANTE-C-PLAN.md`), **wirkt nur zusammen mit** `CENTRIC_TEILSPEICHERUNG=true`: `POST /api/bestand/teile` liest, prüft und schreibt unter der Raumsperre nur Kern und Monatsscherben der Auswahl; was nicht gleichwertig nachgewiesen ist (z. B. Kernänderung), nimmt den heutigen Weg. Altfehler in früheren Monaten sperren dann nicht; der tägliche Lauf meldet sie der Leitung des Betriebs in der App (ändert und sperrt nichts; Zeile „Hinweislauf Altfehler“ im Protokoll). Aus: Teil-PUT unverändert, kein Lauf. Kein neuer Weg, kein neues Recht. Rückweg: Schalter aus, Container neu erzeugen. Erst nach Lastabnahme und gesonderter Freigabe einschalten | aus | ja (auskommentiert) |
| `CENTRIC_ABSCHLUSS_SEGMENTWEISE` | Monatsabschluss segmentweise (WP-48.7 Stufe a): Abschließen, Wiederöffnen und Lohnexport lesen unter der Raumsperre nur Kern + Monate des Jahres bis zum Monat und schreiben Kern + Monatsscherbe; Ergebnis gleich dem vollen Weg, Rückfall auf den vollen Weg bei Korrektur oder unklarer Platte. Nur genau `true` schaltet ein, alles andere bleibt aus (voller Weg, unverändert). Kein neuer Weg, kein neues Recht. Erst nach der Messung auf Staging (WP-48.9) und Betreiberentscheidung einschalten (`docs/acc45/ENTSCHEIDUNGSLISTE.md` P1-7 (e), `docs/acc45/WP48-TEILSPEICHERUNG.md` 7.3) | aus | ja (auskommentiert) |
| `CENTRIC_ABSCHLUSS_OHNE_SPERRE` | Monatsabschluss ohne Sperre rechnen (WP-48.7 Stufe b), **wirkt nur zusammen mit** `CENTRIC_ABSCHLUSS_SEGMENTWEISE=true`: Abschließen, Wiederöffnen und Lohnexport lesen Kern + Monate des Jahres bis zum Monat ohne Raumsperre als Schnappschuss (Stand, Epoche) und rechnen dort; die Raumsperre gilt nur noch für die Prüfung „unverändert seit dem Schnappschuss“ und das Schreiben (compare-and-set, ein Journal). Hat sich der Raum dazwischen geändert, höchstens 3 Versuche, danach der gesperrte Weg der Stufe a — keine neue Absage. Ergebnis gleich dem vollen Weg. Nur genau `true` schaltet ein, alles andere bleibt aus (unverändert). Kein neuer Weg, kein neues Recht. Erst nach der Messung auf Staging (WP-48.9) und Betreiberentscheidung einschalten (`docs/acc45/WP48-TEILSPEICHERUNG.md` 7.8) | aus | ja (auskommentiert) |
| `CENTRIC_STEMPEL_SEGMENTWEISE` | Stempeln segmentweise (W136, `docs/acc45/STEMPELPFAD.md` Variante a2): `POST /api/stempeln` liest unter der Raumsperre nur Kern + Monatsscherben des Stempelfensters (laufender Monat und Vormonat, bei spät eingehenden Offline-Stempeln weiter zurück) und schreibt Kern + berührte Scherben über den Segmentschreiber; Ergebnis gleich dem vollen Weg (`pruefungen/w136-stempel-segmentweise.test.js`). Die Raumsperre bleibt. Bei Zweifel (Altbestand, Journal, laufende Korrektur) der volle Weg. Vorgabe aus; nur genau `true` schaltet ein. Erst nach Messung (`werkzeug/wp48-messung.mjs --stempel`) und Betreiberfreigabe. | aus | ja (auskommentiert) |
| `CENTRIC_BESTAND_STROM` | GET /api/bestand als Strom (W144, `docs/acc45/TEILPUT-STUFE2.md` Abschnitt 9): Die Antwort wird in Häppchen serialisiert (`server/lib/nachgeben.mjs`, `jsonStrom`) und als Strom ausgeliefert; die Bytezahl für die Lesebremse zählt dieselben Häppchen, ohne den Text zu bauen. Text, Status und Kopfzeilen byte-gleich zum bisherigen Weg (ohne Content-Length wie bisher, „chunked“); bricht das Erzeugen ab, trennt der Server die Verbindung und der Client übernimmt nichts (`pruefungen/w144-get-strom.test.js`). Kein neuer Weg, kein neues Recht. Vorgabe aus; nur genau `true` schaltet ein, alles andere bleibt aus (JSON.stringify in einem Stück, unverändert). Erst nach Messung (`werkzeug/wp48-messung.mjs --teilput`, Abschnitt 9) und Betreiberfreigabe | aus | ja (auskommentiert) |
| `CENTRIC_ANTRAG_SEGMENTWEISE` | Anträge im Segmentweg (E-K1, `docs/acc45/WP48-KONFLIKT-LISTEN.md`, `server/lib/teilweg.mjs`): **wirkt nur zusammen mit** `CENTRIC_TEILSPEICHERUNG=true`. `GET /api/bestand` meldet dann in `teile` die Fähigkeit `eintraege: ["anfragen"]`, und `POST /api/bestand/teile` nimmt Änderungen an Anträgen je Eintrag an (`eintraege: { anfragen: [{ id, alt, neu }] }`, `alt` = erwarteter Stand dieses Antrags, `null` = noch nicht da; `neu` = gewünschter Stand, `null` = entfällt; höchstens 100 je Anfrage). Der Server prüft jeden Antrag gegen seinen eigenen Stand: Anlegen vorn, Ändern an Ort und Stelle, Entfernen; ein anderer Antrag in der Liste löst keinen Konflikt mehr aus. Hat jemand den Antrag inzwischen anders entschieden, antwortet er 409 `TEILE_KONFLIKT` mit `konflikt.eintraege` (dem aktuellen Antrag), schreibt nichts, und die Oberfläche übernimmt den Stand des Servers mit einem Satz („Der Antrag wurde inzwischen abgelehnt (…). Deine Änderung wurde nicht gespeichert; der Stand des Servers ist übernommen.“) — eine Entscheidung der Planung wird nie überschrieben. Die Rechte- und Fachprüfung der Kette ist dieselbe wie beim Voll-PUT (virtueller Rumpf aus Sicht und Änderung); die Antwort 200 nennt die Anträge in der gespeicherten (normalisierten) Fassung. Protokoll (Art `schreiben`, Ausgang `antrag`): je Anfrage Kennung und Vorgang (gestellt, zurückgezogen, Statuswechsel), keine Namen. Zusammen mit `CENTRIC_TEILPUT_INKREMENTELL=true` läuft eine Anfrage, die **nur** Anträge ändert (stellen, zurückziehen, Mitzeichnen), auf dem leichten Weg (Kern und Randmonate statt des ganzen Bestands); Genehmigen und Ablehnen tragen Abwesenheit bzw. Mitteilung als Kernfeld mit und bleiben auf dem heutigen Weg, die Einträge werden trotzdem je Antrag geprüft. Aus (oder nicht genau `true`): kein `eintraege` im GET, ein Rumpf mit `eintraege` wird mit 422 abgewiesen, Anträge gehen als ganze Liste wie bisher. Rückweg: Schalter aus, Container neu erzeugen; gespeicherte Daten sind nicht betroffen | aus | ja (auskommentiert) |
| `CENTRIC_BESTAND_FENSTER` | Lesefenster (WP-48.8, `docs/acc45/WP48-TEILSPEICHERUNG.md` 2.5 und 7.13, `server/lib/lesefenster.mjs`): `GET /api/bestand?von=JJJJ-MM&bis=JJJJ-MM` liefert den Kern und von den Monatsfeldern nur die Monate im Fenster (dazu `fenster` und die Versionen ALLER Segmente in `teile`), `GET /api/bestand/monat/JJJJ-MM` lädt einen Monat nach (Inhalt der Sicht der Rolle und Version des Segments). Wirkt nur zusammen mit `CENTRIC_TEILSPEICHERUNG=true` und nur für Rollen des Teilwegs (nicht Betreiber, nicht Rollen ohne Schreibumfang); sonst bleibt die Antwort der volle Bestand ohne `fenster`, der Monatspfad antwortet 404. Der ETag einer Fensterantwort trägt die Endung `-fenster` und gilt nicht für den Voll-PUT (409, nichts geschrieben). Ungültige oder halbe Angaben: 422. Oberfläche (7.14, `src/app/lesefenster.js`): Nach einer Antwort mit `fensterAngebot` liest sie über das Fenster (Vormonat bis zwei Monate voraus) und lädt den Rest in wenigen Bereichsabrufen nach (`fenster.monate`); die Anwendung rechnet erst auf der vollständigen, standgleichen Sicht (Ladezustand im Ladegerüst), sonst Rückfall auf den vollen GET. Jeder Teilabruf zählt in den Lesebremsen wie ein Bestandsabruf; abgefragte Fensterantworten legt der Dienstarbeiter nicht als Offline-Stand ab. **Vorgabe an seit 19.12.2026 (§ 7.1, W46-Benchmark `fenster-c`)**; nur genau `aus` schaltet ab (von/bis ignoriert, Monatspfad 404, Antwort byte-gleich) | an | ja (auskommentiert) |
| `CENTRIC_ZEIT_PLAUSIBILITAET` | technische Plausibilität der Gerätezeit im Stempelweg (ZEIT-D, P2-38, `server/lib/zeitplausibilitaet.mjs`): nur genau `true` schaltet ein; wirkt nur an Stempeln mit Zeitmodell 2 (`CENTRIC_ZEITMODELL=2`), dort wird bei Auffälligkeit `zeitStart.plaus`/`zeitEnde.plaus` (Gründe, Abweichung in ms) gespeichert und bei den Gründen `VOR_KONTAKT`, `UHRSPRUNG`, `REIHENFOLGE` die Marke `GERAETEZEIT_PRUEFEN` gesetzt (Ist-Zeit zur Prüfung, nie eine Absage wegen der Zeit); ohne Zeitmodell 2 und ohne Schalter bleibt der Stempelweg unverändert; **vor dem Einschalten Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG) und Informationstexte klären**, `docs/acc45/RELEASE-UNFERTIG.json` (`zeit-plausibilitaet`) | aus | nein |
| `CENTRIC_LEITSTAND_HINWEISE` | Leitstand-Hinweise ohne KI (WP-I29, `server/lib/leitstand-hinweise.mjs`): `POST /api/leitstand-hinweise` `{art: "fruehwarnungen" \| "abschluss" \| "briefing", ym}`; gerechnet auf Anforderung (kein Nachtlauf), nur Zählwerte und Tage; Leitung, Planung (ohne Briefing). Aus: den Weg gibt es nicht (404). Oberfläche: Karte „Hinweise auf Abruf“ im Lagebild (Leitung; Planung ohne Wochenbriefing; nur bei eingeschaltetem Schalter) **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Heute > Lagebild, Karte „Hinweise auf Abruf“; Leitung, Planung (Wochenbriefing nur Leitung). | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_ZEITMODELL_SEIT` | Stichtag der Rückfallregel zum Zeitmodell 2 (ZEIT-B, Plan § 10 N4): ein Kalendertag `JJJJ-MM-TT`, der erste Start eines Bildes mit Zeitmodell 2; ohne oder mit ungültigem Wert gilt kein Stichtag. Nur zusammen mit `CENTRIC_ZEITMODELL=2`. |
| `CENTRIC_EINSATZ_AUSWERTUNG` | interne zeitabschnittsbezogene Auswertung der Einsätze einer Person je Monat (N08C, `GET /api/einsatzauswertung?person=…&monat=JJJJ-MM`, `server/lib/einsatz-uebersicht.mjs`): nur genau `true` schaltet ein. **Der Schalter ist nicht nur lesend:** Er gibt auch das Schreiben von Nachweisen und Bestätigungen frei (siehe unten). Die Auswertung selbst: nur Leitung persönlich, liest nur, je Abruf eine Protokollzeile. Ist-Zeit, Monatsabschluss und Lohnexport bleiben in beiden Fällen unberührt. Oberfläche: Karte „Einsätze im Monat“ in der Personalakte (nur Leitung, nur bei eingeschaltetem Schalter). Derselbe Schalter öffnet die Nachweise verlängerter Einsätze (`POST /api/einsatzauswertung`, `server/lib/einsatz-nachweis.mjs`: Erfassen durch die Person oder die Leitung, Entscheiden im Vier-Augen-Prinzip; ändern keine Ist-Zeit). Vor dem Einschalten: Zulässigkeit der Selbstbestätigung, Aufbewahrungsfrist, Auskunft und Betriebssicherung der Nachweise, Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG, fachlich zu prüfen) und Betreiberfreigabe | aus | aus |
| `CENTRIC_BERICHT_WUNSCH` | Erfüllungsbericht des Planvorschlags (WP-I7) zeigt zusätzlich Wunschtage je Wunschvorgabe (Zählwerte, unter der Mindestgruppe des Betriebs keine Zahlen), Zahl der Übergaben/Tausche und aktive Vorgaben ohne Wirkung im Plan. Aus: Bericht wie bisher (Wünsche „nicht bewertet“); kein neuer Weg, kein neues Recht **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Planen > Monatsplan > Planvorschlag, Erfüllungsbericht; Leitung, Planung. | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_VORGABEN_PROBELAUF` | Plan-Probelauf einer internen Vorgabe (WP-I4, `server/lib/vorgaben-probelauf.mjs`): `POST /api/vorgaben-probelauf` `{id, ym}` sagt, was die Vorgabe (auch Entwurf) im Plan des Monats melden würde (Zählwerte und Tage, keine Personen; nur Leitung, nie Demo, nur lesen, kein Modell). Aus: den Weg gibt es nicht (404). Oberfläche: Verwaltung > Einstellungen > Interne Vorgaben, Probelauf einer Vorgabe für einen Monat (Leitung; nur sichtbar, wenn der Server `vorgabenProbelauf` meldet). **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Gerechnet wird auf dem gespeicherten Stand, es wird nichts geändert. | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_ALTPLAN_VORSCHAU` | Vorschau einer Altplan-Tabelle (WP-I19, `server/funktionen/altplan.mjs`): `POST /api/altplan-vorschau` `{tabelle, jahr?}` mit den Zellen eines Tabellenblatts (keine Datei); zeigt Zuordnung, Unterschied zum heutigen Plan und neue Konflikte; nur Leitung, nur lesen, nichts übernommen, kein Modell. Aus: den Weg gibt es nicht (404). Oberfläche: Karte „Altplan prüfen“ im Lagebild der Leitung (Text oder CSV, im Browser gelesen), nur wenn `GET /api/bestand` `altplanVorschau` meldet **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Heute > Lagebild, Karte „Altplan prüfen“; Leitung. | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_ALTPLAN_UPLOAD_LOKAL` | Lokaler 0-€-Altplan-/Dokument-Upload (`E-26`, F7B/58, NEU-2, `server/funktionen/altplan-upload.mjs`): aktiviert `/api/altplan-upload*` ausschließlich für rein lokale Struktur-/Magic-Bytes-/PDF-Aktivinhalt-Prüfung, Klarnamen-Schwärzung und Vorschau-Extraktion ohne externen KI-Anbieter (`pruefart: lokal_struktur`, `clamavAktiv: false`; `ALTPLAN_UPLOAD_AN` / `CENTRIC_ALTPLAN_UPLOAD_AN` ist seit App `#219` dynamisch mit Default `false` und strikt getrennt). Nur genau `true` schaltet ein. Aus: 404 `UPLOAD_AUS`. | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_ALTPLAN_CLAMAV_HOST` | Optionaler Hostname für lokalen ClamAV-Sidecar (`clamd`, TCP `INSTREAM`, `server/lib/intelligence/lokal-dokument/sidecar.mjs`, `F7B`/`58`). Nur zusammen mit lokalem Upload und expliziter Sidecar-Konfiguration; unbelegt = kein ClamAV-Aufruf (`clamavAktiv: false`). | nicht gesetzt | nein |
| `CENTRIC_ALTPLAN_CLAMAV_PORT` | Optionaler TCP-Port des lokalen ClamAV-Sidecars (`1–65535`, Vorgabe `3310` bei gesetztem `CENTRIC_ALTPLAN_CLAMAV_HOST`, `server/lib/intelligence/lokal-dokument/sidecar.mjs`). | nicht gesetzt (`3310`) | nein |
| `CENTRIC_ALTPLAN_OCR_URL` | Optionale interne URL für lokalen OCR-Sidecar (nur Loopback/intern, SSRF-geschützt, `server/lib/intelligence/lokal-dokument/sidecar.mjs`, `F7B`/`58`). Unbelegt = kein OCR-Sidecar-Aufruf. | nicht gesetzt | nein |
| `CENTRIC_CLAMAV_DB_DIR` | Optionaler schreibgeschützter Pfad (`:ro`) zum Offline-ClamAV-Signaturverzeichnis für die Laufzeit-VDB-Frischeprüfung (`> 4 d` Warnung, `> 7 d` Sperre, Zero-`sigtool`-Formatprüfung passend zu `werkzeug/clamav-db-pruefen.mjs`, `E-26` / `O-3`). Leer = keine Laufzeit-Dateiprüfung. | leer | nein |
| `CENTRIC_KETTE_AUS` | Segmentproportionale Schreibkette (WP-48.6): Die Abkürzungen der Stempel- und Abschlussprüfung und die Abdrücke aus dem Lesen laufen immer, ergebnisgleich zum vollen Weg, ohne Betreiberschalter. Nur genau `1` schaltet sie ab und stellt den vollen Weg wieder her — nur für den Differenzialtest oder als Notfall-Rückfall, nicht für den Regelbetrieb (`docs/acc45/WP48-TEILSPEICHERUNG.md` 7.4) | nicht gesetzt (Abkürzungen an) | ja (auskommentiert) |
| `CENTRIC_ABDRUCK_SPEICHER_MAX` | Obergrenze des Abdruckspeichers der Schreibkette (WP-48.6, Zuordnung ETag → Abdruck, FIFO). Nur nach unten verstellbar: eine ganze Zahl von 1 bis 19 999 gilt, alles andere fällt auf die Vorgabe zurück. Nur für Prüfungen gedacht | 20 000 | ja (auskommentiert) |
| `CENTRIC_HILFE_ASSISTENT` | Hilfe-Assistent (WP-I23, Betreiberentscheidung 19.12.2026 § 6.7): `suche` (Vorgabe bei nicht gesetzter Variable: Hilfe-Suche über feste Hilfetexte, kein Modell), `aus` (schaltet ab) oder `an` (zusätzlich eine vom Gateway formulierte Antwort, nur wenn ein Gateway eingehängt ist; heute keines). Jeder andere ausdrücklich gesetzte Wert bedeutet aus. Datenschutz: die Frage wird weder gespeichert noch protokolliert; E-Mail, Telefon und IBAN werden vor dem Gateway entfernt | suche | ja (auskommentiert) |
| `CENTRIC_IMPORT_AKTIV` | Personalimport (IMP-1…IMP-4): alle Wege `/api/import/*` (`upload`, `analyse`, `vorschau`, `uebernahme`, `verwerfen`). Nur genau `true` schaltet ein; alles andere (`TRUE`, `1`, `yes`, `true ` mit Leerzeichen, leer) bleibt aus (fail-closed): jeder Weg antwortet 404, bevor `server.mjs` einen Rumpf liest — kein Parser-Kindprozess, kein Importvorgang, keine Änderung am Bestand, auch nicht für einen vorher offenen Vorgang. Der Schalter der Oberfläche (`IMPORT_DATEI_AKTIV` in `src/lib/import-schnittstelle.js`) ist nur Anzeige und schützt den Server **nicht**. Einschalten erst nach der Prüfung IMP-9 §13 und Betreiberfreigabe (`docs/acc45/IMPORT-VERTRAG.md`); Nachweis `pruefungen/import-schalter.test.js` | aus | ja (auskommentiert) |
| `CENTRIC_IMPORT_PLANMUSTER` | Analyse historischer Dienstpläne (IMP-7): Importart `planhistorie` in `/api/import/*`, **nur zusammen mit** `CENTRIC_IMPORT_AKTIV`. Eine Tabelle `Personalnummer \| Datum \| Dienst` wird auf wiederkehrende Muster (Zykluslängen, Modellkandidaten) ausgewertet; **rein lesend**: nichts wird gespeichert, kein vorhandener Plan verändert, die Übernahme antwortet 422 `NUR_ANALYSE`; ausgewertet werden nur vergangene Tage, fehlende Tage gelten als unbekannt (nie als frei). Nur genau `true` schaltet ein; aus: die Art ist unbekannt (400 `ART_UNBEKANNT`), ein offener Vorgang dieser Art antwortet 404. Nachweis `pruefungen/import-planmuster-imp7.test.js`. Getrennte Ablage historischer Pläne (1B, `/api/planhistorie`, nur Leitung): **seit 18.12.2026 freigegeben** über die Code-Konstante `PLANHISTORIE_FREIGEGEBEN` (`server/lib/planhistorie.mjs`, Betreiberauftrag; kein Umgebungsschalter; Speichern nur mit beiden Importschaltern, Lesen, Auskunft, Ausgabe und Löschen immer); Ansicht, Ausgabe und Löschvorschau unter Verwaltung > Datenschutz; Aufbewahrung 24 Monate vorläufig, je Betrieb einstellbar (`aufbewahrung.planhistorieMonate`, 1 bis 600), nur gekennzeichnet, keine automatische Löschung; gelöscht wird durch die Leitung, mit der Anonymisierung und mit dem Raum; in Auskunft und Vollausgabe enthalten, nicht in der Betriebssicherung. Von Hand gelöschte Einträge stehen im Löschbuch (Art `planhistorie`) und werden mit `CENTRIC_LOESCHBUCH=true` nach dem Zurückspielen einer Serversicherung wieder entfernt; Rückweg: ein älterer Stand kennt die Art nicht und hält ein Buch mit ihr für beschädigt (fail-closed) **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Team > Personal > „Personal importieren“, zusätzliche Art „Historischer Dienstplan“ (nur Analyse); Leitung, Planung. Voraussetzung `CENTRIC_IMPORT_AKTIV` ist an. Die getrennte Ablage historischer Pläne bleibt aus. | aus | ja (auskommentiert) |
| `CENTRIC_SCHICHTMODELL_PFLEGE` | Pflege der Schichtmodelle je Person (IMP-6, P2-24 B, Betreiberentscheidung 2026-11-20): nur die **Anzeige** des Abschnitts „Schichtmodelle je Person“ unter „Schichtfolge“ (`schichtmodellPflege: true` im `GET /api/bestand`). Nur genau `true` schaltet ein. Aus: kein Abschnitt; gespeicherte Modelle und Zuordnungen bleiben im Bestand und gehen beim Speichern unverändert mit. Der Schreibweg des Servers (Rechte, Prüfungen, historischer Schutz, Protokoll) ist unabhängig vom Schalter. Auf den Dienstplan wirken die Modelle nur mit `CENTRIC_SCHICHTMODELL_WIRKUNG` (eigene Zeile). Einschalten erst mit Betreiberfreigabe (`docs/acc45/IMP-6-MEHRFACHMODELLE.md`, Abschnitt „Schalter“). **Hinweis vor dem Pilot:** Bei AUS lässt sich eine Dienstart, die ein gespeichertes Schichtmodell noch nennt, nicht löschen (Server 403 `SCHICHTMODELL_DIENSTART_VERWENDET`, die Oberfläche meldet es vorab) — und das Modell lässt sich in der Oberfläche nicht ändern, weil die Pflege verborgen ist. Auflösen nur durch vorübergehendes Einschalten (Leitung/Planung ändert das Modell) oder über die Schnittstelle | aus | ja (auskommentiert) |
| `CENTRIC_LOHNARTEN_EDITOR` | Lohnarten je Betrieb (W9-Lohn 2): Editor in der Lohnausgabe und `POST /api/lohnarten` (nur Leitung, Recht wie der Lohnexport) mit Quelle (Pflicht), Gültigkeit (Angabe, keine Umrechnung) und Änderungsverlauf, den nur der Server schreibt. Nur genau `true` schaltet ein. Aus: 404, `lohnarten` bleibt Betreiberstamm (allgemeiner Schreibweg unverändert). Startwerte sind keine DATEV- oder Gesetzesvorgabe. W71: Derselbe Schalter führt die Zuschlagsregeln über `POST /api/zuschlagsregeln` (nur Leitung; neue und geänderte Regeln mit Quelle, `gueltigAb` als Angabe, Verlauf `zuschlaegeVerlauf` nur vom Server); an ändert der allgemeine Schreibweg die Regeln nicht mehr, eine Wiederherstellung dreht sie nicht zurück. Einschalten erst nach fachlicher Abnahme und Betreiberfreigabe **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Bedienung: Prüfung > Abrechnungsdaten > Reiter „Lohnausgabe“ (Karte „Lohnarten des Betriebs“) und Reiter „Zuschläge“; Leitung. | aus | ja (auskommentiert) |
| `CENTRIC_LOHN_MEHRARBEIT_WAHL` | Lohnart 1200 (Mehrarbeit) wahlweise als Monatszuwachs statt Kontostand (W9-Lohn 3). Nur genau `true` schaltet ein. An: Die Leitung wählt im Lohnarten-Editor (`CENTRIC_LOHNARTEN_EDITOR`) „Zuwachs“; der Abschluss friert die Wahl und den Zuwachs ein. Der Zuwachs wird direkt als Ist − Soll des Monats gerechnet (W10 L-34), nicht als Konto minus Konto des Vormonats. Übertrag (jährlich gepflegt oder einmaliger Startwert), offene oder später geänderte Vormonate spielen keine Rolle. Eintritt im Monat und Wiedereinstellung brauchen keinen Sonderweg, das Soll rechnet ab Eintritt. Nur ohne rechenbares Ist oder Soll entsteht keine Zeile, sondern der Prüffall „Zuwachs fehlt“. Aus: Die Wahl „Zuwachs“ wird abgewiesen (422), jeder Abschluss rechnet den Kontostand, auch bei gespeicherter Wahl; bereits abgeschlossene Monate behalten ihre eingefrorene Wahl. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Bedienung: Lohnarten-Editor (Prüfung > Abrechnungsdaten > „Lohnausgabe“); Leitung; Vorgabe bleibt der Kontostand. |
| `CENTRIC_LOHN_ZUSCHLAGSBASIS` | Zuschlagsbasis je Zuschlagsart (W9-Lohn 4): `POST /api/zuschlagsbasis` (nur Leitung, Recht wie der Lohnexport) setzt je Art Anwesenheit (Vorgabe), Arbeitszeit (Pause anteilig über die Dienstzeit abgezogen; Editor, Blatt und Lohnausgabe nennen ausdrücklich „Annahme: Pause gleichmäßig über die Dienstzeit verteilt (Lage nicht erfasst)“) oder Tarif (nur mit Quelle, Fundstelle und der Angabe, ob der Beleg Anwesenheit oder Arbeitszeit vorschreibt — CENTRIC kennt keine Tarifinhalte). Verlauf vom Server; der allgemeine Schreibweg ändert das Feld nie, die Wiederherstellung behält den heutigen Stand. Leitung und Planung sehen die Basis, Beschäftigte und Betriebsrat nicht. Der Abschluss friert die Basis ein (`zb`). Nur genau `true` schaltet ein. Aus: 404, jeder Abschluss rechnet die Anwesenheit wie bisher, auch bei gespeicherter Basis; abgeschlossene Monate behalten ihre eingefrorene Basis. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Bedienung: Prüfung > Abrechnungsdaten > „Lohnausgabe“, Karte „Zuschlagsbasis“; Leitung ändert, Leitung und Planung sehen; Vorgabe bleibt die Anwesenheit. |
| `CENTRIC_LOHN_ZWEITE_FREIGABE` | Zweite Freigabe auch beim ersten Lohnexport (W9-Lohn 5): Eine Leitung gibt mit `POST /api/monatsabschluss` (`aktion: "lohnexport-freigeben"`) genau den ausgegebenen Stand frei (Prüfsumme, Abschluss, Revision, Zeilen), eine **andere** Person bestätigt den Export. Ohne passende Freigabe 409 `ZWEITE_FREIGABE_FEHLT`, dieselbe Person 409 `ZWEITE_FREIGABE_SELBST`. Beim ersten Export gibt es seit Betreiberentscheidung 04.12.2026 Nr. 8 **keinen** Ausnahmeweg: `ohneZweiteFreigabe: true` wird abgewiesen (gibt es eine weitere Person: 409 `ZWEITE_FREIGABE_MOEGLICH`, sonst 409 `AUSNAHME_NUR_GESETZLICH`); der Ausnahmeweg gilt nur für gesetzliche Berichtigungen (`CENTRIC_LOHN_AUSNAHME_GESETZLICH`). Exporte, die vorher mit Vermerk „ohne zweite Freigabe“ bestätigt wurden, behalten ihn. Gezählt wird gegen die Liste, die der Abschluss des Monats festhält (`freigabeBerechtigte`, nur mit Schalter): Ein Austritt oder eine Anonymisierung danach zählt nicht; ein Monat, der ohne Schalter abgeschlossen wurde, hat keinen Ausnahmeweg. Austritt und Anonymisierung einer Person mit gleichem oder höherem Rang (auch der eigenen) ändert mit Schalter nur, wer über ihr steht (W10 M-15); ohne Schalter bleibt der Personenpflegeweg unverändert (eine Leitung trägt etwa eine ausscheidende Co-Leitung aus). Wiederöffnen verwirft die Freigabe. Korrekturexporte (ab Revision 2) behalten ihre eigene Freigabe. Aus: die Aktion gibt es nicht (400), eine Leitung bestätigt wie bisher. | aus |
| `CENTRIC_LOHN_STORNO` | Korrekturexport wahlweise als Storno und Neubuchung, zusätzlich zur Differenzkorrektur (W9-Lohn 6). Die Leitung wählt bei `korrektur-beginnen` (`exportform: "storno"`); die Wahl gilt für diese Revision. Je Person mit Netto-Differenz enthält der Export alle Zeilen der exportierten Revision negiert („Storno R2 zu R1: …“) und alle Zeilen des neuen Stands („Neubuchung R2: …“); Personen ohne Differenz kommen nicht vor, ohne jede Differenz gibt es keine Zeile. Netto je Person und Lohnart wie die Differenzform. Die Freigabe der zweiten Person gilt genau diesen Zeilen. Storno-Zeilen tragen die heutigen Namen (aus dem neuen Stand, sonst dem Personenstamm), nicht die Namen zum Zeitpunkt der exportierten Revision; maßgeblich ist die Personalnummer. Mit Schalter halten die Ereignisse `korrektur-beginn` und `lohnexport` (ab Revision 2) die Form fest (`exportform`: `differenz` oder `storno`). Keine DATEV-Vorgabe: ob das Lohnprogramm diese Form erwartet, klärt das Lohnbüro. Nur genau `true` schaltet ein. Aus: `storno` wird abgewiesen (422), Differenzkorrektur wie bisher; eine schon begonnene Storno-Revision behält ihre Form. | aus |
| `CENTRIC_LOHN_FOLGEMONATE` | Veraltete Folgemonate kennzeichnen (W9-Lohn 7). Schließt eine Korrekturrevision eines Monats mit lohnrelevanter Differenz – oder ändert sie nur Kontostände dieses Monats ohne eine Lohnzeile (etwa ein Konto, das vor und nach der Korrektur nicht positiv ist; S7, nur für Korrekturen, die ab dieser Version begonnen werden, weil `korrektur-beginnen` dafür die Kontostände ablegt) –, bekommen die schon exportierten späteren Monate desselben Kalenderjahrs mit Mehrarbeit als Kontostand den Vermerk „Kontostand veraltet“ (Monat und Revision der Korrektur; Verlaufsereignis `konto-veraltet`). Monate mit Mehrarbeit als Zuwachs nicht. Nichts wird umgerechnet: Die Korrekturrevision des Folgemonats rechnet das Konto neu und nimmt den Vermerk weg (Ereignis `konto-neu-gerechnet`). Lohnausgabe und Monatsabschluss nennen den Vermerk. Nur genau `true` schaltet ein. Über den Jahreswechsel gibt es keinen Vermerk: Das Konto rechnet ab Januar mit dem gepflegten Übertrag. Stattdessen nennt der Abschluss der Korrektur eines Dezembers je Person mit geänderter Kontostand-Summe einen nicht sperrenden Hinweis „Übertrag ins Folgejahr prüfen (Δ … h)“ (Antwort `hinweise`, im Verlauf `uebertragFolgejahr` mit Anzahl und Summe). Aus: kein Vermerk; vorhandene Vermerke bleiben sichtbar, bis der Folgemonat korrigiert ist. | aus |
| `CENTRIC_LOHN_KLAERUNG` | Klärungsvorgang für nicht reproduzierbare Lohnzeilen (W9-Lohn 8). `POST /api/monatsabschluss` mit `klaerung-oeffnen`, `klaerung-vermerken`, `klaerung-schliessen` (nur Leitung, org.edit; Text 20–500 Zeichen in `grund`, beim Schließen `ergebnis` `geklaert` oder `nicht-klaerbar`). Eröffnen geht nur, wenn der Server einen Anlass feststellt: Freeze nicht reproduzierbar (unbekannt, gelöscht, älteres Schema), bestätigter Export weicht von den heute erzeugten Zeilen ab, Zeilen fehlen (Lücke, Konto oder Zuwachs nicht rechenbar); sonst 409 `KEIN_KLAERUNGSANLASS`. Der Vorgang dokumentiert nur: Stunden, Zeilen, Freeze und Export bleiben unverändert, maßgeblich bleibt der bestätigte Export. Die Sicht zeigt Status, Anlass-Codes und Ergebnis, keine Texte und keine Personen; die Lohnausgabe nennt den Vorgang. Nur genau `true` schaltet ein. Aus: die Aktionen gibt es nicht (400); ein schon gespeicherter Vorgang bleibt sichtbar. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Bedienung: Prüfung > Abrechnungsdaten > Reiter „Stempelbefunde“, Zeile „Klärung der Lohnzeilen“ (Oberfläche `src/ansichten/monatsklaerung.jsx`, Merker `lohn.klaerung` im Bestand); Leitung, nur abgeschlossene Monate. | aus |
| `CENTRIC_LOHN_FREIGABE_STANDARD_AB` | **Ohne Wirkung seit Variante C (Betreiberentscheidung 01.01.2027; ersetzt S7 Nr. 8 und W52 Nr. 1):** wird nicht mehr gelesen und erzeugt keine Frist. Das Vier-Augen-Prinzip bei der Lohnabrechnung (zweite Freigabe des ersten Lohnexports, Storno und Neubuchung, Kennzeichnung veralteter Folgemonate) verwaltet jeder **Kundenbetrieb selbst** (Lohnabrechnung → „Lohnabrechnung und Freigaben“; `GET`/`POST /api/lohnfreigabe-vieraugen`): Rollen mit `org.edit` als erkennbare Person mit zweitem Faktor und frischer Anmeldung, Wirksamkeit sofort für neue Abschlussvorgänge, ab dem nächsten Abrechnungsmonat oder ab einem frei gewählten künftigen Monat; Aktivieren nur mit mindestens zwei verschiedenen, tatsächlich verfügbaren Freigabeberechtigten. Keine Rückwirkung: Die beim Beginn eines Abschlussvorgangs geltende Regel steht am Monatseintrag (`regel`) und gilt für diesen Vorgang bis zum Lohnexport — eine Deaktivierung nimmt einem laufenden Vorgang die zweite Freigabe nie. Vorgemerkte Änderungen sind bis zum Wirksamwerden änderbar und rücknehmbar; jede Änderung steht im Protokoll (`einstellungen.lohnFreigabeStandard.protokoll`: Person, Zeitpunkt, alt/neu, Wirksamkeit, Regelversion, Begründung). Bestandsbetriebe werden nicht automatisch umgestellt; frühere Einführungen (`ab`) bleiben gültig. Die Einzelschalter wirken daneben unverändert für alle Monate. Der Betreiber sieht den Stand nur lesend (Betreiberdetail). |
| `CENTRIC_LOHN_FREIGABE_PERSON` | Einzelrecht „Lohnfreigabe“ (S7, W52; Entscheidung 04.12.2026 09:00 Nr. 1: die zweite freigebende Person muss keine zweite Leitung sein). Die Leitung (org.edit, als Person mit zweitem Faktor, frisch angemeldet) gibt oder entzieht es **einzeln** einer aktiven, nicht anonymisierten Person der **Planung**: `POST /api/lohnfreigabe-recht { personId, erteilen: true|false }` — nicht sich selbst, keiner zweiten Identität derselben Person (gleiche Personalnummer), keiner Rolle pauschal (409 `EINZELRECHT_ZIEL`). Das Recht erweitert nur um die zweite Freigabe (`lohnexport-freigeben`, `korrektur-freigeben`); Bestätigen, Korrektur beginnen und verwerfen bleiben bei der Leitung. Genutzt wird es nur mit Personensitzung und bestandenem zweitem Faktor (sonst 403); am frischen Stand geprüft (ohne gültiges Recht 403 `EINZELRECHT_FEHLT`). Weiter gilt: keine Selbstfreigabe (Freigabe und Bestätigung von zwei Personen, mit Schalter auch nicht von zwei Kennungen mit derselben Personalnummer — 409 `ZWEITE_FREIGABE_SELBST`), keine Freigabe eigener Lohnzeilen und keiner Korrektur, an der die Person mitgewirkt hat. Personen mit Recht zählen zu den Freigabeberechtigten (Ausnahmeweg `CENTRIC_LOHN_AUSNAHME_GESETZLICH`: eine Leitung plus eine berechtigte Person ist kein Fall für den Ausnahmeweg). Gibt es keine zweite berechtigte Person, bleibt die reguläre Freigabe gesperrt. Rollenwechsel oder Austritt: das Recht wirkt nicht mehr (per `PUT` geändert: es entfällt, Verlauf „entfallen“); `PUT /api/bestand` und die Wiederherstellung setzen oder entfernen es nie. Verlauf am Betrieb (`lohnfreigabeVerlauf`, höchstens 500; voll sperrt nur das Erteilen, Entziehen geht immer), Spur nur mit Kennungen. **Schutz gegen eine Scheinperson (W52-Review):** (a) Die Freigabe hält Person **und** Zugang fest (`wer.zugang`: gekürzte HMAC des Zugangscodes oder Kontos, nie der Code; `wer.einzelrecht`); Freigabe und Bestätigung aus demselben Zugang → 409 `ZWEITE_FREIGABE_SELBST`. **Grenze (Nacharbeit 2):** Ob zwei Zugänge ihren zweiten Faktor auf demselben Telefon tragen, ist technisch nicht unterscheidbar — jede Einrichtung erzeugt ein eigenes Zufallsgeheimnis, auch auf demselben Gerät (etwa über `/api/einladung/faktorcode`). Der frühere Vergleich der TOTP-Geheimnisse ist deshalb entfallen; der Schutz gegen eine Scheinperson liegt in Bindungsalter, Personenalter, Karenz und den Meldungen (b)–(d). (b) **Karenz 14 Tage:** das Recht wirkt erst ab dem 14. Tag nach der Vergabe (vorher 403 `EINZELRECHT_KARENZ`; es zählt auch nicht zu den Freigabeberechtigten). (c) **Mindestalter 30 Tage:** Die Person (Serverstempel `angelegtAm`, **immer** gesetzt, unabhängig vom Schalter) muss bei der Vergabe 30 Tage bestehen (409 `EINZELRECHT_ZU_FRUEH`). Ohne Stempel gilt eine Person als jung (fail-closed); Altbestand bekommt den Stempel beim ersten Vergabeversuch für die Person (Zeitpunkt dieses Versuchs, Antwort 409 `EINZELRECHT_ZU_FRUEH`) — kein erfundenes altes Datum; ein PUT setzt ihn bei unveränderter Person nicht, damit ein unveränderter Rundweg den gespeicherten Stand wertgleich lässt. Neue Personen bekommen ihn immer beim Anlegen. Neu beginnt die Frist bei einem Rollenwechsel in die Planung, einer Namensänderung (Vor- oder Nachname) und dem Leeren eines Austritts; ein Stempel vom Client zählt nie. Der Zugang zählt ab seiner **Bindung an Betrieb und Person** (Zugangscode: Anlage des Codes; Konto: `aktiviertAm` der Mitgliedschaft, sonst `eingeladenAm` — nicht das Alter des Kontos) **und** ab der Einrichtung seines **zweiten Faktors**: beides spätestens 30 Tage vor der Vergabe. Geprüft schon **bei der Vergabe** (die Zielperson braucht einen solchen Zugang, sonst 409 `EINZELRECHT_ZUGANG`) und bei jeder Nutzung (403 `EINZELRECHT_ZUGANG`). Ein altes Zweitkonto, frisch an eine Scheinperson gebunden, oder ein frisch eingerichteter Faktor reicht damit 30 Tage lang nicht. Begründung 30 Tage: ein voller Abrechnungsmonat — eine eigens angelegte Person stünde einen ganzen Monat in Dienstplan, Zeiterfassung und Personalliste aller Leitungen, bevor sie das Recht bekommen kann; länger sperrte neue Planungskräfte ein Quartal aus der Vertretung aus. (d) **Meldungen:** jede Vergabe und jeder Entzug geht an alle aktiven Leitungen und an die betroffene Person (Mitteilung nur in der App, Art `lohnfreigabeRecht`, keine E-Mail, kein Push), ins Betreiberprotokoll (Spur der Art `lohnfreigabe`) und als Betreiberhinweis in die Betriebslage der Betreiberkonsole (`/lage`, Feld `lohnfreigabe`, ohne Personenkennung). (e) **Betreiberfreigabe bei genau einer Leitung (entschieden: Betreiberentscheidung 04.12.2026 11:00 Nr. 1, gebaut W59):** Hat der Betrieb bei der Vergabe genau eine aktive Leitung, wird jede Vergabe — auch an eine andere Person (Personenwechsel) und die Wiedervergabe nach Entzug oder Ablehnung — erst wirksam, wenn der **Betreiber** sie freigibt; bis dahin wirkt das Recht nicht (403 `EINZELRECHT_BETREIBER`), die Leitung und die Person sehen „wartet auf Betreiberfreigabe“ (Mitteilung und Antwort der Vergabe), die Betreiberlage zeigt den Vorgang mit der zufälligen Kennung der Vergabe (`lf-…`), ohne Personenkennung. **Freigabeansicht (W62, Nacharbeit nach dem Opus-Review):** `POST /api/lohnfreigabe-freigabeansicht { mandantId, kennung, zweifaktor }` — nur Betreiber, frisch angemeldet, eingerichteter zweiter Faktor, frischer Code. Sie zeigt zu **einer** wartenden Vergabe den Namen der Zielperson und ihre **selbst bestätigten Kontakte**: die bestätigte Adresse eines eigenen Kontos mit aktiver Mitgliedschaft dieser Person im Betrieb (Konto aktiv, nicht gesperrt; Muster W53 `vertragsKanal`, `lib/lohnfreigabe-eigenkontakt.mjs`) — nie eine Angabe der vergebenden Leitung, nie `person.email` aus dem Bestand. Jeder Kontakt trägt eine Referenz `kw-…` (an Vergabe und Adresse gebunden). Hat die Person keinen solchen Kontakt: leere Liste und „Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen.“ **Datensparsamkeit:** Name und Adresse stehen nur in dieser Antwort; Betriebslage und Spur bleiben ohne Personenkennung (Spur: Vorgang, Betrieb, `lf-…`), am Recht steht nur die Referenz. Freigabe: `POST /api/lohnfreigabe-betreiberfreigabe { mandantId, kennung, entscheidung: "freigeben", nachweis: { art, bezug, kontakt }, zweifaktor }` — nur Betreiber, frisch angemeldet, mit eingerichtetem zweitem Faktor und **frischem Code in derselben Anfrage** (bestehender Betreiberweg; ohne eingerichteten Faktor 403, fail-closed). Der Rumpf wird **vor** dem Code geprüft: eine 400/422 verbraucht keinen Code (W62). **Ohne vermerkten, unabhängigen Nachweis der Identität keine Freigabe** (422 `EINZELRECHT_NACHWEIS`): `art` ist `kontoadresse` (Rückfrage über den gezeigten, von der Person selbst bestätigten Kontakt), seit W65 **mit** `ausweis` (Ausweisprüfung, siehe unten); `rueckruf` entfällt seit W62, weil die Nummer dafür von der Leitung kam. `bezug` ist ein Freitext von 5 bis 200 Zeichen (wer, wann, wie; W65: vorher 300), `kontakt` die Referenz aus der Freigabeansicht. Der Server rechnet die Eigenkontakte am heutigen Stand neu: keiner → 409 `EINZELRECHT_EIGENKONTAKT` (fail-closed), Referenz passt nicht (Adresse geändert, unbestätigt, fremd) → 409 `EINZELRECHT_KONTAKT`. Der Server erfindet oder automatisiert den Nachweis nicht; er hält fest, was der Betreiber vermerkt (am Recht Art, Bezug und Referenz, nie die Adresse; in der Spur nur die Art). **Grenze:** Bestätigt ist eine Adresse, die die Person über ihr Konto selbst bestätigt hat; kontrolliert jemand Konto und Postfach einer Scheinperson, schützen weiter Mindestalter, Karenz und Meldungen. **Unabhängigkeit, Ausweis, Alter (W65, dunkel — mit dem Schalter aus):** (a) Ein Kontakt ist gesperrt, wenn seine Adresse oder ihre Domain (gleich oder Subdomain) zu einem Konto einer Leitung des Betriebs (jede Mitgliedschaft mit Rolle Leitung oder einer Person, die Leitung ist; auch unbestätigt) oder zur Vertragsadresse `kontakt` passt — Freigabe 409 `EINZELRECHT_KONTAKT_LEITUNG` bzw. `EINZELRECHT_KONTAKT_VERTRAG`; die Ansicht zeigt ihn mit `sperre`. Begründung: Wer die Firmendomain betreibt, kann dort ein Postfach für eine Scheinperson anlegen und deren Bestätigung selbst empfangen. Ausnahme allgemeine **Freemail**-Domains (`FREEMAIL_DOMAINS` in `lib/lohnfreigabe-eigenkontakt.mjs`): dort zählt nur die exakt gleiche Adresse, weil jede Person ein Postfach anlegen kann. Ist der Abgleich nicht lesbar: keine Kontakte (fail-closed). (b) Der Nachweis verlangt **zusätzlich** zur Kontoadresse einen Ausweisnachweis: `nachweis: { art: "kontoadresse", bezug, kontakt, ausweis: { art: "ausweis", bezug } }` (sonst 422 `EINZELRECHT_NACHWEIS`). Jeder Bezug: 5 bis 200 Zeichen, eine Zeile, keine E-Mail- oder Webadresse, keine Anschrift, keine Ziffernfolge ab 6 Ziffern, keine Ausweisnummer. (c) Konto **und** Adressbestätigung der Zielperson bestehen seit mindestens 30 Tagen, sonst `sperre: "jung"`, Freigabe 409 `EINZELRECHT_KONTAKT_JUNG`. Die Referenz `kw-…` ist ein HMAC mit `CENTRIC_PFEFFER` (ohne Pfeffer keine Referenz, keine Freigabe). Eine verfallene Vergabe zeigt in der Ansicht weder Namen noch Kontakt (409 `EINZELRECHT_FREIGABE_VERFALLEN`), eine nicht wartende 404. **Offen — A1 (Weg zum Eigenkontakt für Planer):** Wie eine Person der Planung ihren eigenen Kontakt hinterlegt und bestätigt (heute nur über ein Konto mit Mitgliedschaft), ist offen und braucht eine Betreiberentscheidung; bis dahin bleibt der Schalter aus. **Verfall (W62):** Eine wartende Vergabe verfällt nach **30 Tagen** ohne Betreiberfreigabe (Stand „verfallen“, Freigabe 409 `EINZELRECHT_FREIGABE_VERFALLEN`, Ablehnen geht weiter, neue Vergabe möglich); der Aufräumtakt (`lib/lohnfreigabe-verfall.mjs`, nur mit diesem Schalter) entfernt sie, vermerkt „verfallen“ im Verlauf und meldet es Leitung und Person (nur in der App). Begründung: Die Vergabe beruht auf der Lage bei der Vergabe (Rolle, Zugang, Zahl der Leitungen); nach einem vollen Monat ist sie nicht mehr frisch, und ein offener Vorgang soll nicht unbegrenzt in der Betreiberlage stehen. Die Leitung vergibt bei Bedarf neu (neue Kennung, neue Prüfung). Bei der Freigabe gelten Person, Rolle, Widerrufbuch, Zugang und Faktor (30 Tage) erneut; die Karenz von 14 Tagen beginnt mit der Freigabe. `entscheidung: "ablehnen"` wirkt wie ein Entzug (Widerrufbuch zuerst). Der **Entzug** durch die Leitung wirkt weiter sofort, ohne Betreiber. Betriebe mit zwei oder mehr aktiven Leitungen: keine Betreiberfreigabe (die Meldungen erreichen eine zweite Leitung). Maßgeblich ist die Zahl bei der Vergabe; ein Recht, das vergeben wurde, als es zwei Leitungen gab, bleibt wirksam, wenn später nur eine bleibt. Unverändert: keine Scheinperson, keine Selbstfreigabe, keine Umgehung über mehrere Codes derselben Person; gewöhnliche Lohnexporte und Freigaben sind nicht betroffen. **Entzug nach der Freigabe:** Eine Freigabe aus dem Einzelrecht gilt nur, solange die Person das Recht noch hat — Bestätigen danach 409 `FREIGABE_RECHT_ENTZOGEN`, der Abschluss einer Korrektur 409 `KORREKTUR_FREIGABE_ERFORDERLICH`; eine andere Person gibt neu frei. **Eigene Lohnzeilen:** wer das Einzelrecht nutzt, gibt keinen Export frei, der eigene Lohnzeilen enthält (403 `FREIGABE_EIGENE_ZEILEN`; für die Leitung bleibt es wie bisher). **Widerrufbuch:** Jeder Entzug steht zuerst in `<CENTRIC_ZUSTAND>/lohnfreigabe-widerruf.json` (Prüfwerte der zufälligen Vergabekennung, Rechte 600; nicht schreibbar → 503, nichts geändert). Der Zustand wird nie zurückgesichert: nach dem Zurückspielen des ganzen Datenbestands lebt ein danach entzogenes Recht nicht wieder auf; die Leitung kann es neu vergeben (neue Kennung, neue Karenz). Buch nicht lesbar: kein Einzelrecht wirkt (fail-closed). **Hostverlust (Nacharbeit 2, Generationsmarke):** Das Buch trägt eine zufällige Generation, jedes Recht bei der Vergabe die Generation des Buchs (`lohnfreigabe.buch`). Fehlt das Buch (neuer Host, Zustand verloren), legt der Server ein neues mit neuer Generation an — alle bestehenden Einzelrechte wirken dann nicht mehr, bis die Leitung sie neu vergibt (fail-closed, ohne Betreiberschritt; ein verlorener Entzug kann so nie wieder aufleben). Begründung gegenüber einer Betreiberbestätigung: kein Zustand, der „bestätigt“ werden müsste und selbst verloren gehen kann; der Preis ist nur eine erneute Vergabe mit Karenz. Einführungen des Standards bleiben wirksam (strenger); ihre **Wiederherstellung per Quittung** verlangt bei einem Buch, das jünger als die Einführung ist, `bestaetigt: true` nach Abgleich mit `betrieb-protokoll.log` (sonst 409 `STANDARD_BUCH_NEU`), weil eine spätere Rücknahme dann nicht nachweisbar ist. Aus: kein Weg (404), gespeicherte Rechte wirken nicht. | aus |
| `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` | Tarifwechsel mit ausdrücklicher Zustimmung (W85 F2; Betreiberentscheidung: „Ausdrückliche Zustimmung erforderlich. Keine rückwirkenden Änderungen bestehender Abrechnungen.“). `POST /api/tarifwechsel { mandantId, zu, zustimmung, ab?, zweifaktor }` — nur der Betreiber, frisch angemeldet, mit eingerichtetem zweitem Faktor und frischem Code in derselben Anfrage (ohne eingerichteten Faktor 403, fail-closed; falscher oder wiederholter Code 401). Die Angaben werden **vor** dem Code geprüft (422 verbraucht keinen Code): `zustimmung` ist der Bezug auf die Zustimmung des Kunden (Freitext oder Aktenzeichen, 1–120 Zeichen, ohne Steuerzeichen und spitze Klammern; keine Personendaten darüber hinaus), `zu` ein Tarif der aktuellen Preisversion (sonst 422 `TARIF_UNBEKANNT`), `ab` frühestens der Folgemonat und höchstens zwölf Monate danach (Vorgabe: Folgemonat; nie rückwirkend, auch nicht im laufenden Monat). Weiter 422 `TARIF_UNVERAENDERT`, 422 `PREISVERSION_NICHT_AKTUELL` (zuerst die Preisversion wechseln), 409 `TARIFWECHSEL_VORGEMERKT` (ein Wechsel ist schon vorgemerkt), 409 `TARIFVERLAUF_UNLESBAR`. Ergebnis: `tarif` ist sofort der vereinbarte neue Tarif, `tarifVerlauf` am Betrieb hält je Wechsel `ab`, `von_tarif`, `zu_tarif`, `datum` (Server), `von`, `zustimmung`, `preisversion`. **Wirkung:** Rechnungsausgang (Pakete der Stufe), Vorgabengrenze und der Rechner der Konsole lesen den Tarif des jeweiligen Monats aus dem Verlauf; ein Bestand ohne Verlauf hat seinen Tarif „seit jeher“. Gespeicherte Rechnungen bleiben unverändert. Der Betreiber-PUT ändert den Tarif nicht mehr (422 `TARIFWECHSEL_EIGENER_WEG`), ein neuer Betrieb nur mit bekanntem Tarif (422 `TARIF_UNBEKANNT`); den Verlauf schreibt kein anderer Weg (PUT, Teilweg, Wiederherstellen, Anlage). Betreiber und Leitung (billing.view) lesen den Verlauf. Spur ohne den Bezugstext. **Rückweg `5a1dca7b`:** der alte Stand verwirft `tarifVerlauf` nicht (Beleg W85), kennt ihn aber nicht: er liest den vereinbarten Tarif auch für die Monate vor dem Wirkungsbeginn (Preisanzeige, Vorgabengrenze). Vor einem Rückweg mit vorgemerkten Wechseln deshalb keine Rechnung für den laufenden Monat aus dem alten Stand stellen. **Konsole (W89):** Mit Schalter trägt die Betreibersicht den Verlauf (auch leer); in „Mandanten“ ersetzt dann ein Formular (neuer Tarif aus der aktuellen Preisversion, Bezug auf die Zustimmung, Wirkt ab nur Folgemonat bis zwölf Monate danach, frischer Code) die Tarifauswahl; ein vorgemerkter Wechsel steht als Hinweis da. Ohne Schalter bleibt die Konsole wie bisher. Die Vorgabengrenze zeigt die Oberfläche mit dem Tarif des laufenden Monats aus derselben Quelle wie der Server (`vorgaben.mjs` `vorgabenTarifHeute`). **Ausschalten nach der Nutzung ist nicht vorgesehen (W89):** Wird der Schalter ausgeschaltet, nachdem ein Wechsel erfasst wurde, lesen Rechnungsausgang und Vorgabengrenze den gespeicherten Verlauf weiter, während die Sichten ihn ausblenden (Konsole und Leitung sehen dann nur den vereinbarten Tarif, die Anzeige der Leitung kann vom Server abweichen). Ein Tarif-PUT des Betreibers geht dann wieder durch, wirkt aber erst ab dem letzten `ab` des Verlaufs (davor gilt weiter der Verlauf) — ohne Zustimmung und ohne Eintrag im Verlauf. Einmal eingeschaltet und genutzt, bleibt der Schalter an; ein Notaus ist nur der Rückweg mit der oben beschriebenen Folge. Aus (nie genutzt): kein Weg (404), Tarifwechsel per Betreiber-PUT wie bisher (W62); ein gespeicherter Verlauf wirkt weiter in Abrechnung und Grenzen. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Bedienung: Betreiberkonsole > Mandanten, Tarifwechsel-Formular statt der Tarifauswahl; Betreiber mit zweitem Faktor. Nach der Nutzung bleibt der Schalter an (siehe oben „Ausschalten nach der Nutzung ist nicht vorgesehen“). | aus |
| `CENTRIC_LOHN_AUSNAHME_GESETZLICH` | Ausnahmeweg nach Nr. 8 für Betriebe mit **genau einer** freigabeberechtigten Person (Recht der Lohnexport-Bestätigung, nicht ausgetreten, nicht anonymisiert; der Server zählt beim Abschluss am frischen Stand). Nur beim Abschluss einer Korrekturrevision nach dem Lohnexport, deren Anlass bei `korrektur-beginnen` „gesetzlich“ war; gezählt wird gegen die beim Korrekturbeginn festgehaltene Liste (`korrektur.freigabeBerechtigte`, nur mit Schalter) **und** den heutigen Stand, beide müssen genau die abschließende Person nennen. Mit Schalter gilt der Rang in der Personenpflege (Austritt oder Anonymisierung gleich- und höherrangiger Personen nur von oben, W10 M-15) auch ohne zweite Freigabe: `aktion: "abschliessen"` mit `ohneZweiteFreigabe: true` (genau true) und `ohneZweiteFreigabeGrund` (20–500 Zeichen). Abgewiesen: anderer Anlass 409 `AUSNAHME_NUR_GESETZLICH` (ein Anlass im Rumpf des Abschlusses zählt nicht), weitere berechtigte Person 409 `ZWEITE_FREIGABE_MOEGLICH`, Mitwirkung eines Zugangs ohne Personenkennung 403, eigene Lohnzeilen der abschließenden Person in der Differenz 409 `AUSNAHME_EIGENE_ZEILEN`, Begründung fehlt oder Länge falsch 422; beim ersten Export nie. Protokoll: die Begründung steht genau einmal, im Abschlussereignis des Verlaufs (`ohneZweiteFreigabe: { anlass, grund }`); Korrektur (`korrektur.ohneZweiteFreigabe`) und Exportereignis verweisen mit `verlauf: <Kennung>` darauf; Spur ohne Grund; der Korrekturexport trägt `ohneZweiteFreigabe: true, ausnahme: "gesetzlich"`. Die bestätigte Fassung bleibt unverändert in `revisionen`, geschlossen wird eine neue Revision. Aus: die Angabe ändert nichts, die Freigabe einer zweiten Person bleibt Pflicht. **Vor produktiver Aktivierung gesonderte sicherheitliche und fachliche Prüfung.** | aus |
| `CENTRIC_SCHICHTMODELL_WIRKUNG` | Planwirkung der Schichtmodelle je Person (IMP-6, ENTSCHEIDUNGSLISTE P2-4 Punkt 6, Betreiberentscheidung 19.12.2026 § 7.3): Vorgabe AN; nur genau `aus` schaltet ab. An, rechnet die Planrechnung je Person und Tag mit dem zugeordneten Modell (Wechsel am Folgetag, eigene Zykluslänge und eigener Versatz, Lücke ohne Dienst, Überschneidung „uneindeutig“). Aus: Planrechnung byte-gleich wie ohne Modelle. **Stand PR 2 (Verdrahtung): verbunden** auf die Planrechnung des Servers (Stempel, Selbstauskunft, Fachprüfung, Schutzrechnung samt Auslöser bei geänderten Modellen/Zuordnungen, Ersatzvorschlag) und, über `schichtmodellWirkung: true` im `GET /api/bestand`, auf die Oberfläche der Rollen mit vollständiger Sicht (Planung, Leitung, Kundenrolle: Plan, Aktionen, Urlaubskonto, Änderungen gegenüber der Freigabe, Hinweis in Aushang/Monatsplan/Lagebild). **Nur zusammen mit `CENTRIC_SCHICHTMODELL_WIRKUNG_AB=JJJJ-MM-01` (ab 2027-01-01) und betriebsbezogener Freigabe in `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`** (Stichtag, P2-27 Variante B, E-9): Die Wirkung gilt nur für Tage ab dem festgeschriebenen Wirkungsbeginn des Betriebs, davor rechnet alles wie bei AUS; fehlt der Stichtag oder die Freigabe des Betriebs, wirkt der Schalter nicht (fail-closed, Warnung unter `/einrichten/umgebung`). Bereits veröffentlichte oder abgeschlossene Monate bleiben unverändert. Deploy-Hinweis „Clients neu laden“ (`docs/acc45/IMP-6-MEHRFACHMODELLE.md`, Abschnitt „Planwirkung“) | an | ja (auskommentiert) |
| `CENTRIC_SCHICHTMODELL_WIRKUNG_AB` | Stichtag der Planwirkung (IMP-6, P2-27 Variante B), Format `JJJJ-MM-01` (E-9, 2026-12-03): nur der **Erste eines Monats, frühestens 2027-01-01**; jeder andere Wert gilt als ungültig. `CENTRIC_SCHICHTMODELL_WIRKUNG=true` wirkt nur mit einem zulässigen Wert hier. Je Betrieb gilt dessen **Wirkungsbeginn** = max(Stichtag, Erster des Monats nach seinem letzten abgeschlossenen, freigegebenen oder veröffentlichten Monat), beim ersten Schreiben unter Wirkung vom Server festgeschrieben und danach unveränderlich (Abschnitt 8); davor rechnet alles wie bei AUS. Auch die Vorprüfung `wirkungsVorpruefung` und die Klärungsliste zählen nur Tage ab dem Wirkungsbeginn. Fehlt der Wert oder ist er unzulässig, wirkt der Schalter nicht (fail-closed, Warnung unter `/einrichten/umgebung` mit Grund). Nach dem Einschalten nicht mehr ändern. `GET /api/bestand` meldet den Wirkungsbeginn des eigenen Betriebs als `schichtmodellWirkungAb` | leer (keine Wirkung) | ja (auskommentiert) |
| `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` | Freigabe der Planwirkung je Betrieb (W71 P6 (1), fail-closed): Einträge `<Raum>/<Betrieb>=JJJJ-MM-01`, getrennt durch Komma. Nur genannte Betriebe werden festgeschrieben und wirken; fehlt die Liste, wirkt die Planwirkung in keinem Betrieb. Es gilt der spätere Stichtag von `…_AB` und Eintrag (Monatserster, frühestens 2027-01-01). Abschnitt „Freigabe je Betrieb“ unten. |
| `CENTRIC_BERICHTIGUNG_NACHTRAG` | Berichtigung nach Art. 16 DSGVO für Daten **ausgeschalteter** Branchenmodule als Nachtrag (W81 F9, Betreiberentscheidung 04.12.2026 15:00 F9). An: Karte „Berichtigung nach Art. 16 DSGVO“ unter Datenschutz; `POST /api/modul-berichtigung` nur für die Leitung mit eingerichtetem zweitem Faktor und frischem Code, Grund `art16` und Aktenzeichen Pflicht. Das Original bleibt byte-gleich gespeichert, der berichtigte Wert wirkt in Ansichten, Exporten der Oberfläche, Auskunft und Modulberichten; die Vollausgabe (Sicherung) bleibt roh. Abgeschlossene Monate: nur Nachtrag mit Hinweis „Berichtigung nach Abschluss“, keine Neuberechnung. Das Modul bleibt aus. Aus = wie vorher (der Ausnahmeweg überschreibt samt Protokoll). Produktive Freigabe erst nach Datenschutzprüfung. **Ausschalten nach der Freigabe ist nicht vorgesehen:** gespeicherte Nachträge würden dann still unwirksam (Ansichten, Auskunft und Fachprüfung zeigten wieder das Original). W86: Jeder Nachtrag trägt einen Prüfwert des Originals; er wirkt nur, solange der Datensatz noch dieses Original ist. Wird das Modul wieder eingeschaltet und der Datensatz gewöhnlich geändert (auch zurück auf das Original), ist der Nachtrag „überholt“ – gekennzeichnet, ohne Wirkung, nichts wird still zurückgesetzt. Die Fachprüfung (Branchenbefunde) rechnet mit dem Wert, den die Anzeige zeigt. Löschlauf, Datenschutzlauf und Wiederherstellen entfernen Nachträge zu entfernten Datensätzen; die Berichtigung nimmt nur die Rolle Leitung vor (nicht die Altrolle Kunde). | aus | ja (auskommentiert) |
| `CENTRIC_KALENDER_UMSTELLUNG` | Umstellung der Kalender-Altfeeds (W80 F6, Betreiberentscheidung 04.12.2026 15:00 F6, 19.12.2026 § 7.4): Vorgabe AN; nur genau `aus` schaltet ab. Altfeed = Feed ohne Herkunft (eingerichtet vor WP-24). An: `GET /kalender/umstellung` nennt der eigenen Person Stichtag und Zahl ihrer Altlinks, der Leitung zusätzlich die Zahl im eigenen Betrieb (nie ein Geheimnis); die Einstellungen zeigen Hinweis und Wechselweg („Neuen Link erzeugen“ — danach gilt sofort nur der neue Link). Ab dem Stichtag des Betriebs (`CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`, frühestens 25.12.2026) antworten Altlinks wie ein unbekannter Link (404); ohne Eintrag liefern Altfeeds weiter. Gelöscht wird nichts, Schalter `aus` = wie vorher. Ablauf: [acc45/W80-F6-KALENDER-UMSTELLUNG.md](acc45/W80-F6-KALENDER-UMSTELLUNG.md) | an | ja (auskommentiert) |
| `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` | Stichtag der Altfeed-Sperre je Betrieb (W80 F6): Einträge `<Raum>/<Betrieb>=JJJJ-MM-TT`, getrennt durch Komma, **frühestens 2026-12-25**; frühere, ungültige und widersprüchliche Einträge zählen nicht (kein Stichtag, Altfeeds liefern weiter). Wirkt bei eingeschaltetem `CENTRIC_KALENDER_UMSTELLUNG` (Vorgabe an; nur genau `aus` schaltet ab). Betriebe rechtzeitig vorher informieren (Hinweis in den Einstellungen erscheint, sobald der Schalter an ist). | – | ja (auskommentiert) |
| `CENTRIC_KI_NOTSCHALTER` | Betreiber-Notschalter der Intelligence-Funktionen (WP-I16; Ausfall-Vorschlag, Nachrichtenwerkstatt, Fragen an Daten, Änderungsübersicht, Plan- und Regel-Erklärer, Plan-Gutachten, Altplan-Vorschau; beim Hilfe-Assistenten nur die Modellantwort, die Suche in den Hilfetexten bleibt): sperrt alle oder einzelne Betriebe (`<raum>/<betrieb>`), schaltet nie etwas ein. Gesperrt verhält sich wie nicht freigegeben (Status `verfuegbar: false`, Aufruf 404; die Altplan-Vorschau hat keinen Status: die Karte bleibt sichtbar, der Aufruf antwortet 404). Dienstplanung und Planer bleiben unberührt. Wirkt nach Neuerzeugung des Containers. Werteform siehe „Schalter mit anderer Werteform“ | nicht gesetzt (frei) | ja (auskommentiert) |
| `CENTRIC_KI_BR_PAUSE` | Betriebsrat darf die Intelligence-Funktionen seines Betriebs pausieren (WP-I16, Betreiberentscheidung P2-8 Variante A): An, kann der Betriebsrat über `PUT /api/bestand` genau die Pause **setzen** (`einstellungen.kiSteuerung.pause`), nie aufheben; Aufheben kann nur die Leitung (mit dem Stempel der gesehenen Pause). Die Leitung kann außerdem unabhängig von diesem Schalter eine eigene, getrennte Pause (`leitungPause`) setzen und aufheben; sie überschreibt die Pause des Betriebsrats nie, und ihr Aufheben beseitigt sie nicht. Die Konten-Sperre unten löst nur die Betriebsrat-Pause aus. Nur genau `true` schaltet ein. Aus (Vorgabe): die Pause setzt der Betriebsrat nicht (403 wie bisher); er kann nur die Pausierung bei der Leitung **verlangen** (A-6, 03.12.2026: `kiSteuerung.pauseVerlangen`, Mitteilung an die Leitung, die selbst entscheidet; nichts pausiert von allein). Seine Sicht trägt nur den Wahrheitswert `brPauseWirkt`. Bei aktiver Betriebsrat-Pause lassen sich Betriebsrat-Zugänge nicht anlegen, ändern, entfernen oder zurückziehen (`zugang-sperren`, auch „alle des Betriebs“; Ausnahme: der Betreiber darf kompromittierte Betriebsrat-Zugänge als Sicherheitssperre auch bei aktiver Pause sperren, protokolliert) und nicht über Einladungen oder `POST /api/zugaenge` neu anlegen; das gilt auch ohne diesen Schalter. **Die Antwort „ja“ auf die Frage nach Betriebsrat/Personalrat/MAV setzt auch bei Schalter AUS eine Leitung-Pause (`leitungPause`), keine Betriebsrat-Pause — sie pausiert Intelligence, löst diese Konten-Sperre aber nicht aus** (Betreiberentscheidung 2026-11-26); die Leitung hebt sie auf. **Bei Schalter AUS gibt es damit für neue Bestände keinen Auslöser der Konten-Sperre mehr** (nur Altbestand und unlesbarer Pausenstand sperren weiter); das gehört in die rechtliche Prüfung. Eine früher durch „ja“ gesetzte Pause (Altbestand in `pause`) wirkt unverändert als Betriebsrat-Pause weiter, bis die Leitung sie aufhebt. Die normale Dienstplanung läuft weiter. **Stand: gebaut und getestet, nicht freigegeben** — produktive Rechte und Wiederaktivierungsregeln erst nach rechtlicher Prüfung. |
| `CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT` | Einladung ausstellen, Nachweisversuche ohne installationsweite Gesamtgrenze (ABN-A2-Folge, Rest R-A2-1R): Aus (Vorgabe): falsche Nachweise (Zugangscode, Passwort, Code aus der App) zählen je Raum und installationsweit (40 je 10 Minuten); Leitungen aus mindestens vier Räumen können die Gesamtgrenze füllen, dann wartet in anderen Betrieben das Ausstellen mit Nachweis bis zu 10 Minuten (Zurückziehen, Betreiberwege, Anmelden und Einlösen bleiben frei). An: die Gesamtgrenze entfällt; der Rateschutz je Raum (10 je 10 Minuten, Sperre 30 Minuten steigend) bleibt unverändert. Nur genau `true` schaltet ein. Einschalten erst nach Betreiberentscheidung (eine Grenze entfällt), siehe `docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md` §3.6. |
| `CENTRIC_IMPORT_ADRESSRAUM_KB` | Import-Parser (IMP-2): Adressraum-Limit (`ulimit -v`, in KB) für den Kindprozess, der hochgeladene Tabellendateien liest; begrenzt auch Speicher außerhalb des JS-Heaps (Heap selbst: 256 MB). **Wirkt nur unter Linux** (Docker-Image); unter Windows/macOS (Entwicklung) gibt es kein Adressraum-Limit. Werte über 4194304 (4 GB) werden auf 4 GB geklemmt, ungültige Werte führen zur Vorgabe, beides mit Warnung im Protokoll. `0` schaltet das Limit aus, ebenfalls mit Warnung bei jedem Parser-Lauf — nur für Ausnahmefälle (z. B. wenn Node unter dem Limit nicht startet). Lässt sich das Limit nicht setzen, wird die Datei nicht verarbeitet (fail closed). Dass Node im Zielbild (`node:22-alpine`) unter der Vorgabe startet und das Limit greift, ist erst mit dem Linux-Test `H1 (nur Linux) …` in `pruefungen/import-parser.test.js` nachgewiesen; dieser Test ist noch nicht auf Linux gelaufen (docs/acc45/IMPORT-VERTRAG.md §4, docs/acc45/IMP-2-NACHWEIS.md §11) | 1500000 | ja (auskommentiert) |
| `CENTRIC_AUFRAEUMEN` | täglicher Löschlauf abgelaufener Testbetriebe; `aus` schaltet ab — **und mit ihm den Datenschutzlauf** (gleicher Block) | an | ja (auskommentiert) |
| `CENTRIC_DATENSCHUTZLAUF` | Aufbewahrungsfristen auf dem Server (WP-26), täglich mit dem Löschlauf: `aus` — gar nicht; `vorschau` — rechnet und berichtet (Protokoll, Vermerk `datenschutzlauf:letzter`), löscht nichts; `an` — löscht nach den Fristen, vorher je Raum eine automatische Sicherung. Derselbe Lauf räumt die alten, vom Gerät gerechneten Kalender-Termine `feeddaten:*` (WP-24; `vorschau` zählt sie, `an` löscht sie). Erst `an`, wenn der Vorschau-Bericht geprüft und die Fristen mit der Leitung abgestimmt sind. **Achtung beim Zurückschalten:** Nach `an` → `vorschau` (oder `aus`) räumt auch das Zurückspielen einer Sicherung nicht mehr nach Fristen; eine ältere Sicherung bringt damit bereits fristgerecht gelöschte Angaben (z. B. Gründe) zurück, bis wieder `an` gilt (bewusst so, WP-26 N-3; das Ergebnis des Zurückspielens meldet, was fällig wäre). | vorschau | ja (auskommentiert) |
| `CENTRIC_ZWEIFAKTOR_PFLICHT` | `1`: Verwalterschlüssel ohne zweiten Faktor nur zur Einrichtung (ab dem ersten eingerichteten Faktor ohnehin) | aus | ja (auskommentiert) |
| `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` | `1`: Betreibercode ohne zweiten Faktor bekommt keine Sitzung. **Unter `NODE_ENV=production` (Docker-Image) immer Pflicht und nicht abschaltbar (WP-32d)**, ebenso bei fehlender oder unbekannter `NODE_ENV`; Betreibersitzungen ohne bestandenen Faktor gelten dann bei keiner Anfrage; Wiederherstellung offline: `werkzeug/betreiber-2fa-zuruecksetzen.mjs` | aus nur bei `NODE_ENV=development` oder `test` | ja (auskommentiert) |
| `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` | Nur `1` schaltet ein; jeder andere Wert lässt die Pflicht aus und erscheint als Warnung in `/api/einrichten/umgebung`. Mit `1` (SI-P4): (a) Zugangscode der Rolle Leitung, Planung (planer, subplaner) oder Kunde — und Mitarbeitercode, dessen Person im Betrieb Leitung oder Planung ist — ohne eingerichteten zweiten Faktor bekommt keine Sitzung, nur die Einrichtung (403); (b) die Betriebsauswahl über ein Konto (E-Mail und Passwort) öffnet keinen Betrieb, in dem Mitgliedschaft oder Person eine dieser Rollen hat (403, `zweifaktor-pflicht`) — dafür gilt der Zugangscode mit Faktor; die Konto-Anmeldung selbst bleibt eine Identität ohne Rolle. **Achtung, über das Konto angelegte Betriebe** (Testbetrieb aus der Registrierung, `lib/provisionierung.mjs`): Ihre Leitung hat nur die Konto-Mitgliedschaft `leitung` und **keinen Zugangscode** — unter Pflicht ist dieser Betrieb für seine Leitung deshalb **nicht erreichbar** (Betriebsauswahl 403 `zweifaktor-pflicht`, Hinweis auf Zugangscode). Vor dem Einschalten der Pflicht prüfen, ob solche Betriebe genutzt werden; ein Rückweg (Zugangscode anlegen, Zurücksetzen durch den Betreiber) war offen (docs/acc45/SI-P4-NACHWEIS.md, Delta-Auflage 2). Entschieden 2026-11-09 (OPT-1, `lib/zugangscode-ersteinrichtung.mjs`): Die Provisionierung kann auf Wunsch (`ersteinrichtung: true`) einen Ersteinrichtungscode für die Leitung anlegen — einmal angezeigt, nie per E-Mail, 72 Stunden gültig, an Konto, Person und Betrieb gebunden, nach fünf falschen Werten aus der App gesperrt. OPT-1-F (Option A): Der Code richtet zusammen mit Adresse und Passwort den zweiten Faktor **am Konto** ein (`POST /api/account/anmelden`, `zweifaktorAktion` `beginnen`/`bestaetigen`, Feld `ersteinrichtungscode`); Adresse und Passwort allein richten keinen Faktor ein. Danach gilt die Kontoanmeldung mit Passwort und Code aus der App, und die Betriebsauswahl öffnet den Betrieb als Leitung. Auf dem Zugangscode-Weg gilt der Code nie (wie unbekannt). Aufrufer ist allein das Betreiberwerkzeug `werkzeug/testbetrieb-anlegen.mjs --ersteinrichtung` (Server gestoppt, kein Netzweg). Das Werkzeug ist **nicht im Docker-Image** (Dockerfile unverändert; Aufnahme ist eine Betreiber-/Infra-Entscheidung): Aufruf auf dem Host mit Quellstand und `node_modules` in der Fassung des laufenden Bildes, nach `docker compose -f deploy/compose.yml stop centric-dp-web`, mit `CENTRIC_DATEN` = Pfad des Datenvolumes auf dem Host (`deploy/data`), `CENTRIC_PFEFFER` wie im Dienst, als uid 1000, danach `start` — nur mit Betreiberfreigabe; ohne den Schalter bleibt es beim Betrieb ohne Code (docs/acc45/OPT-1-NACHWEIS.md). Hat ein Konto einen aktiven Faktor, gilt keine Kontositzung und keine daraus geöffnete Arbeitssitzung ohne bestandenen Faktor mehr; (c) jede bestehende Sitzung mit einer dieser Rollen ohne bestandenen zweiten Faktor endet bei ihrer nächsten Anfrage (401 `neu-anmelden`, in `/api/…` und in `/zustellung/senden`), auch wenn die Person erst nach der Anmeldung hochgestuft wurde; (d) fehlt `CENTRIC_PFEFFER`, gibt es für diese Rollen 503 statt einer Sitzung. Ausnahmen: öffentlicher Demozugang in `demo-*`-Räumen, Sicherungsschlüssel, Betreiber (eigene Pflicht). Ein eingerichteter Faktor gilt immer, auch ohne Pflicht; fehlt danach der Pfeffer oder wird er gewechselt: 503. „Zugang merken“ ist für diese Rollen ohne Faktor immer gesperrt. Verloren: neuer Zugangscode, alter wird gesperrt | aus | ja (auskommentiert) |
| `CENTRIC_KONTOWIEDERHERSTELLUNG` | Nur `1` schaltet ein (WR-3, `lib/kontowiederherstellung-zugang.mjs`): Verlustfall für Zugangscodes der Rollen Leitung, Planung, Kunde, die Gerät **und** Wiederherstellungscodes verloren haben. Über `/api/anmelden` mit `zweifaktorAktion` `verlust-melden` (Träger, erster Faktor; alle Sitzungen des Zugangs enden), `verlust-freigeben`/`verlust-ablehnen` (zwei verschiedene Leitungen desselben Betriebs, je eigener Zugangscode + frischer Code aus der eigenen App, Verfahren der Identitätsprüfung Pflicht; nicht der Betroffene, nicht dieselbe Person, nicht dieselbe Einheit), `verlust-einloesen` (Träger mit dem Abschlusstoken, 15 min gültig, einmal) und `verlust-zurueckziehen`. Antrag höchstens 24 h offen. Ergebnis ist nie eine Sitzung, sondern eine neue ausstehende Einrichtung des Faktors; danach gewöhnliche Anmeldung mit Code aus der App. Jede Freigabe und Ablehnung verlangt die Personalnummer der geprüften Person (aus den eigenen Unterlagen, nie vom Antragsteller übernehmen); sie muss zur Person des Falls passen. Einen neuen Fall sperrt erst die zweite Ablehnung durch eine andere Person (24 h). Fälle sind an die Schlüsselepoche gebunden. Ausschalten bei laufenden Fällen: alle Verlust-Aktionen 403, Fälle laufen nach 24 h ab; eine abgelaufene Einrichtung aus einem Fall braucht dann einen neuen Zugangscode (docs/acc45/WR-3-NACHWEIS.md, Abschnitt 7). Kein Weg für Betreibercodes, Verwalterschlüssel, Konten (E-Mail/Passwort). Aktivierung ist eine eigene Betreiberfreigabe. Benachrichtigung (I.11, gebaut seit W6c, `lib/verlustbenachrichtigung.mjs`): Der **Träger** erfährt Eröffnung („Verlust des zweiten Faktors gemeldet“, mit Fallkennung) und Einlösung („Zweiter Faktor … ersetzt“) per Mail an die bestätigte Adresse jedes aktiven Kontos mit aktiver Mitgliedschaft für dieselbe Person im selben Betrieb (nie `person.email` aus dem Bestand, nicht bei gesperrtem Konto) und per Push, wenn die Person ein Gerät angemeldet hat — ohne Link, Token oder Code. Ohne zustellbaren Kanal wird der Fall trotzdem eröffnet, im Fall und Protokoll vermerkt, und jede Freigebende erfährt es in der Antwort (`traegerBenachrichtigt: false`, Identität dann über die hinterlegte Nummer prüfen). Die **freigebenden Leitungen** bekommen keine Benachrichtigung; sie handeln, wenn die Person sie anspricht. Nachweis: docs/acc45/WR-3-NACHWEIS.md Abschnitt 10, Mailweg Ende zu Ende über SMTP `pruefungen/mail-ablaeufe-smtp-w5.test.js` | aus | ja (auskommentiert) |
| `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` | Nur genau `true` schaltet ein, und nur zusammen mit `CENTRIC_KONTOWIEDERHERSTELLUNG=1` (E7-W, `lib/schalter.mjs`, `lib/kontowiederherstellung-vertretung.mjs`, `funktionen/vertretung.mjs`): Für Betriebe mit weniger als zwei Leitungen außer dem Träger benennt die Leitung über `POST /api/vertretung/benennen` (frische Bestätigung) eine Vertretung. Sie bekommt einen Zugangscode der Rolle `freigabe`, der nie eine Sitzung öffnet, nur den eigenen zweiten Faktor (`beginnen`/`bestaetigen`) und `verlust-freigeben`/`verlust-ablehnen`. Benennen geht nur, wenn für den Betrieb ein Rückrufweg (Telefon, Bezug in die Vertragsunterlagen) hinterlegt und von einer zweiten Person bestätigt ist, der nicht der Leitung gehört und den sie weder hinterlegt, bestätigt noch geändert hat (sonst 409). Wirksam wird die Benennung erst nach einem protokollierten, verifizierten Rückruf über diesen Weg (vier Augen, innerhalb von 72 h) und frühestens 72 h nach der Benennung (Betreiberentscheidung 03.12.2026 abends; `POST /api/vertretung/bestaetigen` antwortet immer 409). Wer Rückrufwege hinterlegt und Rückrufe vermerkt, ist noch nicht entschieden; bis dahin gibt es dafür keinen Weg und damit keine wirksame Benennung. Jede Leitung kann über `POST /api/vertretung/widersprechen` widersprechen; danach zählt die Vertretung nie. Kennungen und Stand der Benennungen des eigenen Betriebs liest sie über `POST /api/vertretung/liste`. Es gibt höchstens zwei Benennungen je Betrieb; sie sind an die Schlüsselepoche gebunden (nach einer Wiederherstellung neu benennen). Ein Fall in einem solchen Betrieb ist ein Vertretungsfall: 48 h offen, freigegeben frühestens 24 h nach Eröffnung, nur „persönlich“ oder „Rückruf“ (dieser nur mit Angabe eines vor der Eröffnung bestätigten Rückrufwegs, der weder dem Träger noch der Freigebenden gehört), mit zusätzlicher Nachricht an die Vertragsadresse — nur, wenn sie die bestätigte Adresse eines aktiven Kontos mit aktiver Mitgliedschaft im selben Betrieb ist (W53, Mail-Wächter; `kontakt` allein ist nicht bestätigt, der Selbststart übernimmt ihn ungeprüft), über `verlustbenachrichtigung.mjs` (`vertragsKanal`) mit festem Text ohne Link und Code; sonst keine Nachricht, vermerkt im Protokoll. Es zählen genau zwei Freigaben: bei einer weiteren Leitung diese und eine Vertretung, ohne weitere Leitung zwei Vertretungen, bei zwei oder mehr weiteren Leitungen keine Vertretung. Benennung und Faktor der Vertretung müssen vor der Eröffnung wirksam sein. Der Betreiber erreicht keinen dieser Wege. Aus (auch `1`, `TRUE`): Wege 404, Codes der Rolle `freigabe` sind unbekannt (403), Fälle wie bisher. Laufende Vertretungsfälle laufen nach dem Ausschalten nach 48 h ab. Aktivierung ist eine eigene Betreiberfreigabe (docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md). Nachweis `pruefungen/e7w-vertretung-*.test.js` | aus | ja (auskommentiert) |
| `CENTRIC_ABLOESEBUCH` | Nur `true` schaltet die Prüfung des Ablösebuchs ein (E7-1, `lib/zweifaktor.mjs`, Abschnitt `abgeloest` im Konto-Widerrufbuch unter `CENTRIC_ZUSTAND`): Ein abgelöster oder widerrufener zweiter Faktor (Gerätewechsel, Abschalten, Ersatz nach Verlustfall, Übergabe) und ein abgelöster Satz Wiederherstellungscodes gelten auch dann nicht, wenn eine ältere Sicherung sie in die Ablage zurückbringt (Zugangscodes und Konten). Ist das Buch nicht prüfbar (fehlt, beschädigt, gehört nicht zur Ablage): kein Faktor gilt, 503. Eingetragen wird unabhängig vom Schalter, damit das Buch ab Auslieferung vollständig ist. Sicherer Weg nach einem Rücksprung: Verlustfall (WR-3) bzw. Übergabe (Option A). Vorprüfung vor dem Einschalten (nur lesend, zeigt JA/NEIN je Voraussetzung, auch für den Verlustweg): `docker exec -i centric-dp-web node --input-type=module < werkzeug/abloesebuch-vorpruefung.mjs`. Nachweis `pruefungen/e7-abschluss.test.js`, `pruefungen/e7-1-kontofaktor-ruecksprung.test.js`, `pruefungen/abloesebuch-vorpruefung.test.js` | aus | ja (auskommentiert) |
| `CENTRIC_LOESCHBUCH` | Nur `true` schaltet das Anwenden des Löschbuchs ein (S-4, `lib/loeschbuch.mjs`, `loeschungen.json` unter `CENTRIC_ZUSTAND`, eigene Sicherung mit den Widerrufbüchern): Nach jeder Wiederherstellung (in der App, Server-Restore, Start mit älterer Ablage) werden alle dokumentierten Löschungen (Anonymisierung, Löschlauf, gelöschte Konten) angewandt, bevor ein Raum ausgeliefert wird. Buch fehlt, beschädigt, gekürzt, fremd, Widerrufbücher nicht prüfbar oder Rücksprung des Zustands: der Raum antwortet 503 (nie ein stilles Durchlassen). Ausnahme nur durch den Betreiber mit Betreibercode und frischem zweitem Faktor (`werkzeug/loeschbuch-ausnahme.mjs`, höchstens 24 h, protokolliert). Eingetragen wird unabhängig vom Schalter. Die Freigabe gilt auch für Kalender (Feed und Sitzung), Zustellung und Einladung (Einlösen und Wege der Leitung): ein nicht freigegebener Raum antwortet dort 503 (`pruefungen/au3-loeschbuch-wege.test.js`; Schalter aus: keine Wirkung). Die Ablage nur bei gestopptem Dienst zurückspielen und danach neu starten (RESTORE-ANLEITUNG §3); gelöschte Konten wendet nur der Start an. Nachweis `pruefungen/s4-loeschbuch.test.js`, `pruefungen/s5-loeschungen-nach-restore.test.js` | aus | ja (auskommentiert) |
| `CENTRIC_LOESCHWEG_KONTROLLIERT` | Kontrollierter Löschweg (F23, W179, `lib/schalter.mjs`, `docs/acc45/F23-LOESCHWEG.md`): Nur genau `true` schaltet ein. Löschlauf der Leitung je Kategorie statt alles oder nichts (Gesperrtes mit Grund gemeldet, das Übrige gelöscht) und Auswahl der Kategorien `plan`, `stamm`, `grund` im Löschlauf (Verwaltung > Datenschutz; Vorschau und Bestätigung tragen die Auswahl); Sperrmenge im Löschbuch für das Nachspielen nach einer Wiederherstellung; Standort-Ergebnisse mit Prüfvermerk. **Er löscht nichts von selbst**: gelöscht wird nur auf Anforderung der Leitung (Vorschau, dann Bestätigung) oder im täglichen Datenschutzlauf, wenn dieser auf `an` steht (Vorgabe `vorschau`, unberührt). Betreiberentscheidung 18.12.2026: Einschalten für die Demobetriebe der Produktion ([LOESCHWEG-FREISCHALTUNG-1218.md](acc45/LOESCHWEG-FREISCHALTUNG-1218.md): Reihenfolge, Vorprüfungen, Startprotokoll, Rückweg) | aus | ja (auskommentiert) |
| `CENTRIC_KORREKTUR_KLAERUNGSFRIST` | Klärungsfrist für Korrekturanträge in eigener Sache (F12 Variante C, W193, `lib/schalter.mjs`, `lib/korrektur-klaerungsfrist.mjs`, `docs/acc45/F12-KLAERUNGSFRIST.md`): Nur genau `true` schaltet ein. Ein Antrag „offen – Klärung“ trägt eine Frist bis zum dritten Monatsabschluss ab dem betroffenen Monat; danach nur der nachträgliche Klärungsweg mit Begründung (409 `KLAERUNGSFRIST_ABGELAUFEN` ohne). Kein Zeitablauf genehmigt; es zählt der Originalwert. `/api/korrektur-betreiberfreigabe` nur als Notweg `datenrettung` (sonst 409 `BETREIBERWEG_GESPERRT`). Hinweise bei Antrag, Monatsabschluss, Lohnexport und Lohnfreigabe. Aktivierung erst nach fachlicher und rechtlicher Prüfung und Betreiberfreigabe | aus | ja (auskommentiert) |
| `CENTRIC_JARBSCHG13_HINWEIS` | JArbSchG § 13 (W205, A-7, E7.2; `lib/jarbschg13.mjs`): **Alt-/Kompatibilitätsschalter** (nur genau `true`). Seit Betreiberentscheidung **E7.2 (2026-12-31)** gilt die konservative **12-Stunden-Ruhezeit (720 min)** für Jugendliche (< 18 am Schichttag, `Europe/Berlin`) dauerhaft **hart als Sperre** auf allen Planungs-, Prüf-, Tausch-, Ersatz-, Selbstplanungs- und Übernahmepfaden — unabhängig von diesem Schalter. Der Server meldet den Schalter weiter im `GET /api/bestand` (`jugendFreizeitHinweis`), die Oberfläche übernimmt ihn. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). | aus | ja (auskommentiert) |
| `CENTRIC_REGELREGISTER_SCHREIBEN` | Geschütztes Regelregister der Aufbewahrungsregeln (W210, N-07 a, `lib/regelregister.mjs`, `lib/regelregister-ablage.mjs`, `lib/schalter.mjs`): Nur genau `true` schaltet ein. Öffnet `GET /api/regelregister` (Ansicht) und `POST /api/regelregister-aendern` (Aktionen `vorschau` und `aendern`) für den **Betreiber** mit zweitem Faktor, frisch angemeldet; Ändern zusätzlich mit frischem Code in derselben Anfrage, Hash der Auswirkungsvorschau, Pflichtbegründung (20 bis 500 Zeichen), dokumentierter Rechtsgrundlage und mindestens 30 Tagen bis zur Gültigkeit. Fassungen und Historie sind nur anhängend (Hashkette). **Das Register wirkt nicht auf den Löschlauf, `darf` oder das Zurückspielen:** eine bestätigte Fassung löscht nichts, solange eine produktive Löschwirkung nicht gesondert freigegeben ist (Konstante `LOESCHWIRKUNG_FREIGEGEBEN`, aus). Aus: beide Wege 404. Einschalten erst nach Betreiberfreigabe und Sicherheitsreview **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Betreiberkonsole > Selbststarts, Karte Aufbewahrungsregister; Betreiber mit zweitem Faktor. Die Löschwirkung bleibt aus. | aus | ja (auskommentiert) |
| `CENTRIC_KLAERUNGSBERICHT` | Klärungsbericht für die Lohnbuchhaltung (W212, N-05 a, `lib/klaerungsbericht.mjs`): Nur genau `true` öffnet `GET /api/klaerungsbericht?monat=JJJJ-MM` (aus: 404). Der Bericht listet die ungeklärten Fälle in eigener Sache (Korrekturantrag, Selbstauskunft) eines Monats mit Personalnummer statt Name, ohne Texte und beantragte Werte, dem Exportstand zugeordnet (Revision, Abdruck, Hash). Nur lesend, nur Personen, die den Lohnexport freigeben dürfen (Leitung und, mit `CENTRIC_LOHN_FREIGABE_PERSON`, Einzelrecht Lohnfreigabe), nur der eigene Betrieb. Braucht die Klärungsfrist (`CENTRIC_KORREKTUR_KLAERUNGSFRIST`); ohne sie 409 `KLAERUNGSFRIST_AUS` (kein „0 offen“ bei fehlender Kennzeichnung). Weichen die Ist-Daten nach dem Abschluss vom Abdruck ab: 409 `ABDRUCK_ABWEICHEND`; offener Monat: Kennzeichen „kein Exportstand“. Der Hash ist eine Inhaltsprüfsumme, kein Herkunftsnachweis; es gibt keine Erfolgsspur. Das DATEV-Format bleibt unverändert; nichts wird genehmigt. Vorgabe: aus. |
| `CENTRIC_VERTRAGSDATEN` | Vertragsdaten je Kundenbetrieb in der Betreiberkonsole (W215, N-07 c, `lib/vertragsstatus.mjs`, `lib/vertragsstatus-ablage.mjs`): Nur genau `true` öffnet `GET /api/vertraege` und `POST /api/vertrag-aendern` (aus: 404). Nur der Betreiber mit zweitem Faktor und frischer Sitzung; jedes Schreiben (Anlegen, Übergang) braucht einen frischen Code, ein Übergang einen Pflichtvermerk (5 bis 200 Zeichen, ohne Personenangaben). Betreiberablage, nicht im Betriebsbestand; Historie als Hashkette. Das Vertragsende löst keine Löschung aus; die Frist S-9 bleibt eine rechtliche Prüfung. Maske: Betreiberkonsole, Selbststarts. Nur Anzeige: Termine einer Preisankündigung (Nr. 69) und angekündigte Unterauftragsverarbeiter (Nr. 73, `lib/vertragsankuendigung.mjs`, heute keine); kein Versand, keine Preisänderung. Nr. 75: `GET`/`POST /api/vertragsunterlagen` (Leitung persönlich, Zustimmung zu AGB/AVV und Kündigungserklärung, `lib/vertragsannahme.mjs`) öffnet zusätzlich nur, wenn im Code eine Fassung freigegeben ist (`FREIGEGEBENE_UNTERLAGEN`, heute keine); kein Statuswechsel, kein Versand. Vorgabe: aus. Die Selbstbuchung der Leitung (`GET/POST /api/selbstbuchung`, Nr. 67/WP-I35) bleibt auch mit diesem Schalter aus, bis die Freigabe im Code steht (`SELBSTBUCHUNG_FREIGEGEBEN`) oder `CENTRIC_SELBSTBUCHUNG_FREIGABE=true` gesetzt ist. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Betreiberkonsole > Selbststarts, Karte Vertragsdaten je Kundenbetrieb; Betreiber mit zweitem Faktor. Unterlagen- und Buchungswege bleiben aus (Code-Konstanten / fail-closed). |
| `CENTRIC_SELBSTBUCHUNG_FREIGABE` | Selbstbuchung der Leitung (Nr. 67 / WP-I35 / W-KI-06, `lib/selbstbuchung.mjs`, `GET/POST /api/selbstbuchung`): Nur genau `true` öffnet die Selbstbuchung zusätzlich zu `CENTRIC_VERTRAGSDATEN=true` (bei unverändertem Code-Standard `SELBSTBUCHUNG_FREIGEGEBEN = false`); alles andere bleibt fail-closed aus (`404`). Erzwingt für Intelligence-Buchungen eine ausdrückliche Preis- und KI-Datenschutz-Zustimmung (`kiDatenschutzZustimmung`, Hashkette). Vorgabe: aus. |
| `CENTRIC_SLA_WARTUNGSMAIL` | Mailversand für SLA-Wartungsankündigungen und Störungshinweise (`lib/sla-ablage.mjs`, OP-09): Nur genau `true` schaltet ein; benötigt zusätzlich `CENTRIC_VERTRAGSDATEN=true` und deaktivierten QA-Modus (`!qaModusAktiv()`). Sendet ausschließlich an zwei verschiedene, aktiv benannte und per Mail bestätigte Kontakte. Vorgabe: aus. | aus | ja (auskommentiert) |
| `CENTRIC_VERTRAGSBENACHRICHTIGUNG` | Automatischer Versand vertragsbezogener Ereignismeldungen (`lib/vertragsereignis-anschluss.mjs`, `lib/vertrags-benachrichtigung.mjs`, OP-09): Nur genau `true` schaltet ein; benötigt zusätzlich `CENTRIC_VERTRAGSDATEN=true` und deaktivierten QA-Modus (`!qaModusAktiv()`). Kundenmails gehen nur an bestätigte Vertragskontakte, interne Alarme nur an erlaubte Betreiberziele ohne Vertrags- oder Personendaten. Vorgabe: aus. | aus | ja (auskommentiert) |
| `CENTRIC_OP09_RELEASE` | Vollständige Git-Revision der laufenden App aus 40 Hexadezimalzeichen in Kleinschreibung. Bei jedem Versionswechsel einschließlich Rückweg an das tatsächlich freigegebene Image binden. | nicht gesetzt | ja (auskommentiert) |
| `CENTRIC_OP09_HOECHSTSTAND` | Kompakte JSON-Zeile aus dem unabhängigen Export von `hoechststand.py` in einfachen Anführungszeichen. Vor der ersten Zustellung je Prozess müssen Kette, Anzahl, letzte Fassung und null ungeklärte Reservierungen mit der Zustellreferenz übereinstimmen. Fehlt die aktuelle Projektion, bleibt der Versand gesperrt. Die Fassung der letzten Zeile kann vom jetzt gestarteten Release abweichen. Beide Angaben sind Konfiguration und öffnen keinen Versandweg. | nicht gesetzt | ja (auskommentiert) |
| `CENTRIC_BR_GELTUNG_SERVER` | Geltungsbereich des Betriebsrats serverseitig (F32, W186, `lib/schalter.mjs`, `docs/acc45/F32-BR-GELTUNG.md`): Nur genau `true` schaltet ein. Ein Betriebsratszugang ohne Person bekommt dann nur Personen und Tage seiner eingeräumten Einheit (Positivliste der Felder, auch der vom Server gerechnete Dienst); „ALLE“ bleibt betriebsweit, ein Zugang ohne eindeutige Einheit bekommt keine Einzelpersonendaten. Einschaltvoraussetzung: Inventur der Betriebsratscodes ohne Person bzw. Einheit, Einheit oder „ALLE“ gesetzt, Betreiberbestätigung | aus | ja (auskommentiert) |
| `CENTRIC_VERTRETUNG_AGGREGIERT` | Aggregierte Standardsicht der Vertretung (N-09 a, W211, `lib/schalter.mjs`, `lib/sicht.mjs`, `docs/acc45/N09-RUECKSCHLUSS.md`): Nur genau `true` schaltet ein. Die Antwort für den Betriebsrat (Personalrat, Mitarbeitervertretung) trägt dann das Kennzeichen `sichtStandard` (Auswertungen aggregiert, operative Einzelinformationen nach den eingeräumten Rechten); keine Rechteänderung, nie gespeichert. Erst nach E-8. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Keine sichtbare Änderung; die Bestandsantwort der Vertretung trägt das Kennzeichen `sichtStandard`. | aus | nein |
| `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG` | Vorbereitung der Zuständigkeiten der Vertretung (N-04 b, W213, `lib/schalter.mjs`, `lib/br-inventur.mjs`, `lib/br-einheit.mjs`): Nur genau `true` schaltet ein. Die Kundenleitung (Leitung persönlich) legt die Zuständigkeit eines Betriebsratszugangs ohne Person **vor** der Aktivierung von `CENTRIC_BR_GELTUNG_SERVER` fest (`POST /api/zugang-br-zustaendigkeit`, Feld `zustaendigkeitVorbereitet`) und sieht die Inventur samt Vorher-/Nachher-Vergleich (`GET /api/zugaenge-gemeinsam`, Feld `vertretung`). Ändert keine wirksamen Rechte, öffnet die Begrenzung nicht, keine automatische Erweiterung. Erst nach E-8. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Team > Personal, Inventur der Zugänge der Vertretung ohne Person und Vorabfestlegung der Zuständigkeit; Leitung persönlich. `CENTRIC_BR_GELTUNG_SERVER` bleibt aus. | aus | nein |
| `CENTRIC_VERTRETUNG_ART` | Art der Vertretung (N-09, W214, `lib/schalter.mjs`, `lib/rechte.mjs` vertretungArtZusammen, `src/lib/rollen.js`): Nur genau `true` schaltet ein. Die Leitung (`org.edit`) legt `einstellungen.vertretungArt` fest (Betriebsrat, Personalrat, Mitarbeitervertretung); die Texte der Anwendung folgen der Art, ohne Festlegung heißt die Vertretung neutral „Arbeitnehmer-/Mitarbeitervertretung“. Nur Anzeige: Kennung `betriebsrat`, Rechte und Preis bleiben; Normzitate bleiben „fachlich zu prüfen“ (`docs/acc45/N09-TEXTE-VERTRETUNG.md`). Aus: Antwort, Texte und Rechte byte-gleich, eine gespeicherte Einstellung wird weder ausgegeben noch geändert. Erst nach E-8. **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Verwaltung > Betrieb, Karte „Art der Vertretung“; Leitung. | aus | nein |
| `CENTRIC_PLAN_NACHTRAG` | Plan-Nachtrag (F31 b, W189, `lib/schalter.mjs`, `lib/plan-nachtrag.mjs`): Nur genau `true` schaltet ein. Vergangene Abweichungen (vor gestern) ändern sich über das Speichern nur mit Plan-Nachtrag (Grund je Zelle, Eintrag im Nachtragsprotokoll des Betriebs), in abgeschlossenen Monaten nur über die Korrekturrevision; sonst 409 `ABWEICHUNG_VERGANGEN`. Löschlauf, laufende Korrekturrevision und Wiederherstellen bleiben ausgenommen. Aktivierung erst nach Betreiberfreigabe **Produktion: an seit 17.12.2026** (Zeile in der `.env` der Produktion; Vorgabe und Vorlagen bleiben aus; `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Bedienung: Planen > Monatsplan, Dialog „Plan-Nachtrag“ (Grund je Zelle bei Änderungen vor gestern); Leitung, Planung. Die Leitungen sind vorab zu informieren; die Rechtsfragen zu Aufbewahrung und Mitbestimmung klärt der Kundenbetrieb. | aus | ja (auskommentiert) |
| `CENTRIC_ERSTLEITUNG_STRENG` | Strenge Ersteinrichtungsregeln (E-D1/E-D2) für **Bestandsbetriebe** (`server/lib/erstleitung.mjs`). Nur genau `true` schaltet ein; alles andere (`1`, `TRUE`, ` true` und `true ` mit Leerzeichen, leer, ungesetzt) bleibt aus (fail-closed). **Bestandsbetriebe** sind Betriebe, die vor dieser Änderung angelegt wurden und keine Regimemarke tragen; für sie gilt bei ausgeschaltetem Schalter unverändert das alte Verhalten. **Neue Betriebe** sind ab Anlage streng, über eine einmal geschriebene Regimemarke und unabhängig vom Schalter. Mit `true` gelten die strengen Regeln auch für Bestandsbetriebe: Ein Leitungscode ohne Person wird bei der Anmeldung mit 403 abgewiesen, und bestehende Sitzungen, die allein an einem solchen Code hängen, enden. **Nicht einschalten für bestehende Produktionsbetriebe**, bevor die Bestandsanalyse gelaufen ist (Erkennung `werkzeug/erkennung-gestrandete-betriebe.mjs` auf einer **Kopie** eines Backups, `docs/acc45/MIGRATION-ERSTEINRICHTUNGSCODES.md`) und der Betreiber es ausdrücklich freigegeben hat. Rückweg: Zurückstellen auf aus stellt das alte Verhalten nur für Bestandsbetriebe wieder her; schon geschriebene Regimemarken bleiben bestehen (neue und bereits umgestellte Betriebe bleiben streng). Ohne den Schalter werden Bestandsbetriebe nur durch ausdrückliche Betreiberhandlungen streng (Leitungscode ohne Person für einen leeren Betrieb über `/api/zugaenge` oder `/einrichten`, Wiedereinfügen oder Umbenennen per Betreiber-PUT; K1–K4 in `docs/acc45/ABNAHME-V4-A3-BESTAND-GARANTIE.md`). Nachweise: `docs/acc45/ABNAHME-V4-A3-ERSTLEITUNG.md`, `docs/acc45/ABNAHME-V4-A3-BESTAND-GARANTIE.md` | aus | ja (auskommentiert) |
| `RESEND_API_KEY`, `CENTRIC_ABSENDER` | E-Mail-Versand (ohne: Trockenlauf) | aus | ja |
| `CENTRIC_MAIL_WEG` | `smtp` schaltet den IONOS-SMTP-Weg ein (gebaut, ausgeschaltet; docs/MAIL-SMTP-IONOS.md) | aus | nein |
| `CENTRIC_SMTP_HOST`, `CENTRIC_SMTP_BENUTZER`, `CENTRIC_SMTP_ABSENDER` | Server, Anmeldename und Absender des SMTP-Wegs | – | ja |
| `CENTRIC_SMTP_PASSWORT` | Postfach-Passwort des SMTP-Wegs (nur Produktions-`.env`) | – | ja |
| `CENTRIC_SMTP_PORT`, `CENTRIC_SMTP_SICHER` | Port (465/587) und `tls`/`starttls` | 465, tls | nein |
| `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_KONTAKT` | Web-Push (beide Hälften nötig) | aus | ja |
| `CENTRIC_ZUSTELL_BACKOFF` | Mail/Push (WP-30): Wartezeiten in Sekunden vor Wiederholung 2, 3, …, Komma-getrennt; Anzahl + 1 = höchste Versuchszahl | `60,300,1800,7200` | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_PERSON_MAIL`, `CENTRIC_ZUSTELL_PERSON_PUSH` | Tageskontingent je Person und Kanal (dringende Arten ausgenommen); `0` sperrt den Kanal | 10 / 30 | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_BETRIEB_MAIL`, `CENTRIC_ZUSTELL_BETRIEB_PUSH` | Tageskontingent je Betrieb und Kanal (Tag nach Berliner Zeit); erreicht → zurückgestellt bis Mitternacht, nicht verworfen | 200 / 1000 | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_RESERVE_MAIL`, `CENTRIC_ZUSTELL_RESERVE_PUSH` | Teil der Betriebsgrenze nur für echte Notrufe; alle anderen Arten (auch dringende der Planung) belegen höchstens den Rest | ¼ der Betriebsgrenze, höchstens 50 / 250 | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_DRINGEND_PAAR_MAIL`, `CENTRIC_ZUSTELL_DRINGEND_PAAR_PUSH` | dringende Mitteilungen je Empfänger und Quelle und Tag (Flut-Schutz; Notruf darüber zurückgestellt) | 5 / 10 | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_DRINGEND_QUELLE_MAIL`, `CENTRIC_ZUSTELL_DRINGEND_QUELLE_PUSH` | Notrufe einer Person je Tag (gezählt je Notruf, nicht je Mail; darüber zurückgestellt) | 20 / 40 | ja (auskommentiert) |
| `CENTRIC_NOTRUF_JE_STUNDE` | Notrufe je Person und Stunde, die Mitteilungen auslösen (weitere werden gespeichert, nicht zugestellt) | 3 | ja (auskommentiert) |
| `CENTRIC_ZUSTELL_SPERREN_AUFHEBEN` | `ja`: das nächste Zustellaufräumen hebt alle Adresssperren auf (nach einem Konfigurationsfix); danach entfernen | leer | ja (auskommentiert) |
| `CENTRIC_ZUSTELLPROTOKOLL_TAGE` | Aufbewahrung des Zustellprotokolls (1–365); wirkt im Datenschutzlauf (`CENTRIC_DATENSCHUTZLAUF`: `vorschau` zählt, `an` löscht) | 30 | ja (auskommentiert) |
| `CENTRIC_PUSH_HOSTS` | zusätzliche erlaubte Hosts für Push-Endpunkte (Komma; `*.endung`); Vorgabe sind die Dienste von Chrome/Edge, Firefox, Safari, Windows | leer | ja (auskommentiert) |
| `CENTRIC_PUSH_JE_BETRIEB_MAX` | höchste Zahl angemeldeter Geräte je Betrieb | 5000 | ja (auskommentiert) |

**Zuschläge nach bestätigten Ist-Zeiten (Betreiberentscheidung 13.12. Nr. 5B, Rechenstand 5, ohne Schalter):** Nacht-, Sonntags- und Feiertagsanteile liegen auf der bestätigten Ist-Zeit (Beginn, Ende, Pause, zweiter Abschnitt); ohne Bestätigung gilt die Planlage, gekennzeichnet als „nach Plan“ bzw. „vorläufiges Ist“ (Abrechnungsdaten, Lohnausgabe, Blatt; im Abschluss `zh`). Samstag bleibt nach Plan (fachlich offen, gekennzeichnet). Steuerliche Behandlung (§ 3b EStG) rechnet CENTRIC nicht. Abgeschlossene Monate behalten Zuschläge und Rechenstand; Neuberechnung nur über Wiederöffnen bzw. Korrekturrevision. Unauffällige Stempel gelten als bestätigt (nur Prüffälle bleiben offen). Liegt der Ist-Beginn nahe Mitternacht, zählt der Kalendertag, dessen Beginn dem geplanten am nächsten liegt. Rollen ohne Ist-Zugang sehen Zuschläge offener Monate als „nicht verfügbar“ (auch in der CSV). Zuschläge in der Entgeltfortzahlung (Urlaub, Krankheit) berechnet CENTRIC nicht.

**Push-Betrieb: zwei Sperren, drei Zustände (PUSH-1).** Zwei voneinander unabhängige, rein serverseitige Sperren; es gibt
keinen Weg, sie über die Anwendung zu setzen (weder Mandanten noch Leitung noch Betreiber-Sitzung). Wie alle Schalter
werden sie bei jeder Anfrage gelesen; eine Änderung der `.env` wirkt nach Neuerzeugung des Containers. Sicherer Standard:
nicht gesetzt, leer oder genau `false` heißt erlaubt/aktiv (Normalbetrieb wie bisher, keine neue Angabe in der `.env`
nötig); **jede andere Angabe sperrt** (`true`, aber auch `True`, `1`, `ja` — ein Notschalter soll an keiner Schreibweise scheitern).

| Zustand | `CENTRIC_PUSH_ANMELDUNG_SPERRE` | `CENTRIC_PUSH_ZUSTELLUNG_SPERRE` | neue Anmeldungen | Zustellung |
|---|---|---|---|---|
| Normalbetrieb | nicht gesetzt oder `false` | nicht gesetzt oder `false` | erlaubt | aktiv |
| Eingeschränkter Betrieb | `true` | nicht gesetzt oder `false` | gesperrt | aktiv |
| Sicherheitsabschaltung | beliebig | `true` | gesperrt | deaktiviert |

Ist nur die Zustellung gesperrt, gelten auch neue Anmeldungen als gesperrt (Sicherheitsabschaltung). Gesperrt bedeutet:
`POST /zustellung/anmelden` antwortet 423 (bewusst kein 5xx, die Sperre zählt nicht in die 5xx-Warnung und löst keinen Betreiberalarm aus) mit verständlichem Text und speichert nichts (auch keine Erneuerung); die Oberfläche
bietet die Anmeldung nicht an (`pushAnmeldung: false` in `GET /zustellung/schluessel`). **Abmelden bleibt immer möglich.**
Bestehende Anmeldungen bleiben gespeichert. Bei gesperrter Zustellung (Sicherheitsabschaltung) sendet kein Aufrufer Web Push:
**auch Notruf-Pushes und die Benachrichtigung beim Verlustfall des zweiten Faktors kommen dann nur per Mail und in der
Anwendung an** und werden nach der Aufhebung nicht nachgeholt. Gerätemitteilungen dieser Zeit werden als übersprungen
(`push-gesperrt`) vermerkt, in der Anwendung bleiben sie sichtbar. Der Zustand steht im Betreiberdetail von `/gesund`
(`?detail=1`, nur von der eigenen Maschine) unter `zustellung.pushBetrieb` (nur `normal`, `eingeschraenkt` oder
`sicherheitsabschaltung`, nie ein Wert; die Stufe bleibt unberührt, die gewollte Sperre alarmiert nicht).
Mail und die unabhängige Betreiberalarmierung (`CENTRIC_ALARM_WEBHOOK`, Abschnitt Überwachung) sind nicht betroffen.
Jede Zustandsänderung steht einmal im Protokoll (Art `zustellen`, Ausgang `push-betrieb-<zustand>`, ohne Werte und ohne
Empfängerdaten) und im Serverlog. Nicht belegt ist die Zustellung auf echten Geräten (Android, iOS-Startbildschirm-App):
siehe [acc45/PUSH-1-NACHWEIS.md](acc45/PUSH-1-NACHWEIS.md).
| `CENTRIC_MAILBESTAETIGUNG` | E-9: Bestätigung der Personenadresse (`person.email`, nicht die Konto-Adresse). `aus`: kein Bestätigungsweg (`/zustellung/mailbestaetigung*` 404), Versand wie bisher. `angebot`: Personen können ihre Adresse mit einem Code per Mail bestätigen (Mehr › Mitteilungen bzw. Einstellungen › Benachrichtigungen); Versand wie bisher — Übergangsphase. `pflicht`: Benachrichtigungen per Mail nur noch an bestätigte Adressen (sonst übersprungen, Grund „unbestaetigt“; Push und Postfach bleiben). Code 30 min gültig, einmalig, 5 Fehlversuche; je Tag höchstens 3 Codes je Person und je Adresse, 30 je Betrieb (die Grenze je Adresse zählt Plus-Adressen zusammen: `name+x@domain` und `name@domain` sind eine Adresse — ein gemeinsames Postfach mit Plus-Adressen je Person, etwa `station+anna@heim.de`, `station+ben@heim.de`, erreicht die Grenze schon nach 3 Codes am Tag für alle zusammen; Empfehlung: je Person eine eigene Adresse eintragen, sonst die Bestätigungen über mehrere Tage verteilen); in der Auslieferung nur mit `CENTRIC_PFEFFER` (fehlt er, gilt `pflicht` als `angebot`, mit Warnung im Serverprotokoll und unter /einrichten/umgebung). **Reihenfolge:** 1. `CENTRIC_PFEFFER` gesetzt, 2. `angebot`, 3. `pflicht` erst ab gemessener Bestätigungsquote (Leitung, Planung und Kunde mit eigener Personenzuordnung sehen „X von Y Adressen unbestätigt“ in den Einstellungen; Zugänge ohne Person sehen sie nicht; der Wert wird bis zu 60 s gemerkt). **Voraussetzung vor `pflicht`:** `pflicht` gilt auch für Notruf und dringende Arten — wer nur per Mail erreichbar ist, verliert sie bis zur Bestätigung. Vorher für die Notrufkette je Person einen Kanal nachweisen (Push angemeldet oder Adresse bestätigt) | aus | ja (auskommentiert) |
| `CENTRIC_EINLADUNG_STAPEL` | Stapeleinladung der Leitung (`POST /api/einladung/stapel`, Maske „Viele Personen einladen“ im Personalbereich, `server/lib/einladung-stapel.mjs`): Die Leitung wählt mehrere oder alle Personen ohne Zugang und bestätigt einmal (frische Bestätigung wie bei der Einzeleinladung). Eine serverseitige Warteschlange je Betrieb (Ablage `einladungsstapel:`, übersteht den Neustart, höchstens 1000 Personen je Stapel, höchstens ein Stapel gleichzeitig, Takt 10 s) stellt die Einladungen im Rahmen der Bremse `einladung` aus (höchstens neun je Fenster von zehn Minuten, ein Platz bleibt der Leitung; die Bremse wird nie gelockert und nicht ausgelöst) und schickt den Link per Mail (`sendeMail`, `RESEND_API_KEY`/SMTP) an die in der Personalliste hinterlegte Adresse; bei `CENTRIC_MAILBESTAETIGUNG` angebot/pflicht nur an bestätigte Adressen. Fehler je Person (keine Adresse, Versand dauerhaft, zweite Leitung nötig usw.) stehen in der Fehlerübersicht; „Fehler wiederholen“ versucht nur diese Personen erneut, Abbrechen und Fortsetzen sind möglich, doppelt eingeladen wird nie (Personen mit Zugang oder offener Einladung bleiben draußen, die Mail geht je Person einmal). Demo- und Testräume (und Räume ohne eingerichteten Mailweg) erzeugen nur eine Vorschau (Prüfung je Person, verkürzte Adresse, nichts ausgestellt, keine Mail), außer mit `CENTRIC_TESTRAUM_MAIL=ja`. Ein Stapel hält an, wenn die startende Person nicht mehr berechtigt ist, nach 48 Stunden oder bei fehlender Mailkonfiguration. Aus: Weg 404, Takt ruht; gespeicherte Stapel bleiben unberührt (Rückweg: Schalter aus, Container neu erzeugen). Kein Betreiberweg, keine Massenfunktion in Kundenräumen | aus | ja (auskommentiert) |
| `CENTRIC_TESTRAUM_MAIL` | `ja`: Mail auch aus Test- und Demoräumen (Raum `t-…`/`demo-…` oder selbst angelegter Betrieb) — nur mit Freigabe des Betreibers; sonst gehen von dort keine Mails hinaus (Grund „testraum“), Push bleibt (SI-P3) | aus | ja (auskommentiert) |
| `CENTRIC_TESTRAUM_MAIL_TAG_MAX` | bei Freigabe: höchstens so viele Mails je Test-/Demoraum und Tag (1–1000; darüber „testraum-grenze“) | 20 | ja (auskommentiert) |
| `CENTRIC_TESTRAUM_MAIL_GESAMT_MAX` | bei Freigabe: höchstens so viele Mails je Tag über alle Test-/Demoräume zusammen (1–100000) | 200 | ja (auskommentiert) |
| `CENTRIC_PROBECONTAINER` | `ja`: `/gesund` meldet zusätzlich `"probecontainer": true`. Nur im isolierten Probecontainer der Mailprobe setzen, **nie in der Produktion** — die Probe läuft nur gegen einen Server, der das meldet | aus | nein |
| `CENTRIC_ZUSTELL_TAKT` | `aus` stellt den Takt der Zustell-Warteschlange ab (nur Wartung) | an | ja (auskommentiert) |
| `CENTRIC_GESUND_ZUSTELLUNG_WARNUNG` | Warnung, wenn so viele Zustellungen je Kanal in einer Stunde endgültig fehlschlagen und mehr als gelingen | 3 | ja (auskommentiert) |

Einrichtung Schritt für Schritt (DNS, Anbieter, VAPID, Zustelltest, Fehlersuche): [MAIL-PUSH-EINRICHTUNG.md](MAIL-PUSH-EINRICHTUNG.md).

**Mailprobe** (`werkzeug/mailprobe-funktionen.py`, Ende-zu-Ende-Probe von Registrierung, Mailbestätigung und Benachrichtigung):
nur gegen einen frisch angelegten, isolierten Probecontainer mit `CENTRIC_PROBECONTAINER=ja` (die Probe prüft das über
`/gesund` und bricht sonst ab), nie gegen den Produktionsport 3000, nie mit der Produktions-`.env` (`--env` ist Pflicht und
darf nicht `/opt/apps/centric-dienstplanung/.env` sein). **Achtung:** Die Probe meldet sich per IMAP am Postfach
`info@centric-dienstplanung.de` an — mit demselben Passwort (`CENTRIC_SMTP_PASSWORT`), mit dem die Produktion Mail versendet.
Das Passwort wird nur zur Laufzeit gelesen und nie ausgegeben; die `.env` des Probecontainers ist deshalb wie die der
Produktion zu schützen (Rechte 600, nach der Probe löschen). Ein Wechsel des Passworts betrifft Produktion und Probe.
| `REDIS_REST_URL`, `REDIS_REST_TOKEN` | atomare Bremse über Instanzen | aus (Ablage + Prozess) | ja |

### Produktionsstand der am 17.12.2026 zusätzlich freigegebenen Schalter und Konstanten

Stand 17.12.2026, Grundlage: Aktivierungsfreigabe des Betreibers vom 17.12.2026; Prüfung und Begründung in `docs/acc45/PRODUKTIV-SCHALTER-1217.md` und `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`. Die Umgebungsschalter stehen in der `.env` der Produktion; die Vorgaben dieser Tabellen und die Vorlagen (`.env.example`, Compose-Vorlagen, `docs/acc45/RELEASE-SCHALTER.json`) bleiben aus. Rückweg je Schalter: Zeile entfernen oder auf etwas anderes als `true` stellen, den Container neu erzeugen; gespeicherte Daten bleiben gültig. Es wird dadurch keine rechtliche Freigabe behauptet: Selbstregistrierung (`CENTRIC_PUBLIC_REGISTRATION`) und öffentlicher Selbststart bleiben gesperrt (`FREIGEGEBENER_STAND` nicht gesetzt).

Die Zeile je Schalter oben beschreibt Wirkung, Grenzen und Rechte; hier steht nur der Betrieb.

| Name | Art | Produktion | Bedienung (Menüpfad, Rolle) |
|---|---|---|---|
| `AUSFALL_AN` (`server/funktionen/ausfallvorschlag.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit 17.12.2026 | Heute > Start, Karte „Wer kann einspringen?“ (berechnete Kandidatenliste, nichts wird eingeteilt); Leitung, Planung. Je Betrieb zusätzlich Funktion F3 der Intelligence-Steuerung (Hauptschalter, Pause, Mitbestimmungsfrage); `CENTRIC_KI_NOTSCHALTER` wirkt. Kein Modell, kein Netz |
| `AENDERUNGEN_AN` (`server/funktionen/planaenderungen.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit 17.12.2026 | Heute > Start, Karte „Änderungen im Plan“ (Leitung, Planung) und „Was sich an meinen Diensten geändert hat“ (Beschäftigte, nur eigene Änderungen). Je Betrieb zusätzlich Funktion F15 der Intelligence-Steuerung; kein Modell, kein Netz |
| `ERKLAERER_AN` (`server/funktionen/erklaerer.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Planen > Monatsplan > Tag öffnen, Abschnitt „Warum steht das so?“ (F1, Person wählen, berechnete Herkunft der Planzelle); Prüfung > Prüfung, Knopf „Erklären“ am Befund (F2). Leitung, Planung. Je Betrieb zusätzlich Schalter F1 bzw. F2 der Intelligence-Steuerung (Hauptschalter, Pause, Mitbestimmungsfrage; Verwaltung > Einstellungen); `CENTRIC_KI_NOTSCHALTER` wirkt. Kein Modell, kein Netz, kein Schreiben; nie Abwesenheitsart oder Grund |
| `FRAGENDATEN_AN` (`server/funktionen/fragendaten.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Heute > Start, Karte „Fragen an die Daten“ (Frage in einem Satz aus geschlossenem Katalog: Besetzung, freie Personen, Urlaub, Stunden, ablaufende Nachweise; gerechnet auf der Sicht der Rolle). Leitung, Planung. Je Betrieb zusätzlich Schalter F6 der Intelligence-Steuerung; `CENTRIC_KI_NOTSCHALTER` wirkt. Die Frage wird nicht gespeichert oder protokolliert; kein Modell, kein Netz, kein Schreiben |
| `NACHRICHTENWERKSTATT_AN` (`server/funktionen/nachrichtenwerkstatt.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Heute > Start, Karte „Nachricht entwerfen“ (Entwurf einer Mitteilung an Beschäftigte aus geschlossenem Katalog; Empfängerliste). Leitung, Planung. Je Betrieb zusätzlich Schalter F5 der Intelligence-Steuerung (Hauptschalter, Pause, Mitbestimmungsfrage); `CENTRIC_KI_NOTSCHALTER` wirkt. Nichts wird gesendet, gespeichert oder geplant; kein Modell, kein Netz |
| `GUTACHTEN_AN` (`server/funktionen/gutachten.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Planen > Monatsplan, Abschnitt „Plan-Gutachten“ (Knopf „Gutachten erstellen“) (feste Sätze, Zählwerte, Tage zum Plan des Monats). Leitung, Planung. Je Betrieb zusätzlich Schalter F18 der Intelligence-Steuerung; `CENTRIC_KI_NOTSCHALTER` wirkt. Keine Person, kein Name im Gutachten; kein Modell, kein Netz, kein Schreiben. Die externe Einordnung nach der KI-Verordnung steht aus |
| `GOVERNANCE_AN` (`server/funktionen/governance.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Verwaltung > Einstellungen, Erklär- und Änderungsblatt der Intelligence-Funktionen (nur Angaben über Systeme und Einstellungen). Leitung, Planung, Betriebsrat; nur Lesen |
| `VERFALL_FESTSTELLUNG_AN` (`server/lib/urlaubskonto.mjs`) | Code-Konstante, nicht über die Umgebung schaltbar | an (`true`) seit Auslieferung dieses Stands (Betreiberfreigabe 17.12.2026) | Personal > Personalakte > „Resturlaub und Fristen“: Knopf „Verfall feststellen“ je Posten, nur Leitung und nur wenn Frist abgelaufen, Hinweis mit Kenntnisnahme dokumentiert und keine Prüfpunkte offen sind (der Server prüft dasselbe, sonst 409). Rechtsfolge für die Person; aufhebbar nur durch Storno mit Grund. Nichts verfällt automatisch; die Rechtsprüfung der Voraussetzungen steht aus (`docs/acc45/URLAUBSVERFALL-VORAUSSETZUNGEN.md`) |
| `ENTWURFSMODELL_AN` (`server/lib/entwurfsmodell.mjs`) | Code-Konstante, globaler Notaus; Gate G3 (`werkzeug/release-pruefung.mjs`) erwartet `true` | an (`true`) seit 17.12.2026 | Verwaltung > Einstellungen, Abschnitt „Freigabemodell mit Entwurf“; Leitung (mit zweitem Faktor). Je Betrieb bleibt das Modell **aus**, bis die Leitung den Mitbestimmungsnachweis erfasst und das Modell mit dokumentierter Rechtsgrundlage eingeschaltet hat; danach nimmt Planen > Monatsplan Änderungen zuerst in den Entwurf, Beschäftigte sehen nur den veröffentlichten Plan. Rückweg je Betrieb binnen 14 Tagen |
| `CENTRIC_LOHNARTEN_EDITOR`, `CENTRIC_LOHN_MEHRARBEIT_WAHL`, `CENTRIC_LOHN_ZUSCHLAGSBASIS`, `CENTRIC_LOHN_KLAERUNG` | Umgebungsschalter (genau `true`) | an seit 17.12.2026 | Prüfung > Abrechnungsdaten, Reiter „Lohnausgabe“, „Zuschläge“ und „Stempelbefunde“; Leitung (Zuschlagsbasis auch sichtbar für Planung). Die Lohnausgabe bleibt als vorläufig gekennzeichnet (kein DATEV-Versprechen). Die Schalter `CENTRIC_LOHN_ZWEITE_FREIGABE`, `CENTRIC_LOHN_STORNO`, `CENTRIC_LOHN_FOLGEMONATE`, `CENTRIC_LOHN_FREIGABE_PERSON`, `CENTRIC_LOHN_AUSNAHME_GESETZLICH` bleiben als Code-Default/Vorlagen-Guard aus (Standardbündel frühestens ab 01.01.2027 je Betrieb, NEU-3B; in `docs/CENTRIC-STAND.md` vom 18.12.2026 jedoch als in der Prod-`.env` gesetzt vermerkt — `aktiv-env-mit-vorbehalt`, siehe Default-Tabelle unten) |
| `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` | Umgebungsschalter | an seit 17.12.2026 | Betreiberkonsole > Mandanten; Betreiber mit zweitem Faktor. Betreiber-Werkzeuge, die den Tarif per Schreibweg setzen, müssen den neuen Weg nehmen (422 `TARIFWECHSEL_EIGENER_WEG`) |
| `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` | Umgebungsschalter | an seit 17.12.2026 | keine sichtbare Wirkung, solange die öffentliche Anlage geschlossen ist |
| `CENTRIC_IMPORT_PLANMUSTER`, `CENTRIC_ALTPLAN_VORSCHAU`, `CENTRIC_VORGABEN_PROBELAUF`, `CENTRIC_BERICHT_WUNSCH`, `CENTRIC_LEITSTAND_HINWEISE` | Umgebungsschalter | an seit 17.12.2026 | Team > Personal > „Personal importieren“ (Analyse historischer Pläne); Heute > Lagebild (Karten „Altplan prüfen“, „Hinweise auf Abruf“); Verwaltung > Einstellungen > Interne Vorgaben (Probelauf); Planen > Monatsplan > Planvorschlag (Erfüllungsbericht). Alle nur lesend |
| `CENTRIC_PLAN_NACHTRAG` | Umgebungsschalter | an seit 17.12.2026 | Planen > Monatsplan, Dialog „Plan-Nachtrag“; Leitung, Planung. Ohne Grund wird eine Änderung vor gestern mit 409 `ABWEICHUNG_VERGANGEN` abgewiesen |
| `CENTRIC_REGELREGISTER_SCHREIBEN`, `CENTRIC_VERTRAGSDATEN` | Umgebungsschalter | an seit 17.12.2026 | Betreiberkonsole > Selbststarts (Aufbewahrungsregister, Vertragsdaten); Betreiber mit zweitem Faktor und frischem Code je Schreibvorgang |
| `CENTRIC_JARBSCHG13_HINWEIS`, `CENTRIC_VERTRETUNG_AGGREGIERT`, `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG`, `CENTRIC_VERTRETUNG_ART` | Umgebungsschalter | an seit 17.12.2026 | Kompatibilitätsschalter für `jugendFreizeitHinweis` (seit E7.2 2026-12-31 gilt die harte 12-h-Sperre für Jugendliche < 18 nach § 13 JArbSchG dauerhaft unabhängig vom Schalter); Standardsicht der Vertretung (ohne sichtbare Änderung); Team > Personal (Zuständigkeit der Vertretung, Leitung persönlich); Verwaltung > Betrieb (Art der Vertretung, Leitung). `CENTRIC_BR_GELTUNG_SERVER` bleibt im Code-Default/Vorlagen-Guard aus (`aktiv-env-mit-vorbehalt` laut `docs/CENTRIC-STAND.md` 18.12.2026, siehe Default-Tabelle unten) |
| `CENTRIC_KI_ANBIETER_LIVE` | Umgebungsschalter (nur genau `ja` aktiviert externen Live-KI-Anbieter) | aus | BE-02 Google Gemini API (`server/lib/intelligence/transport/gemini-laufzeit.mjs`, Google Cloud EMEA Limited [DE-Ländertabelle] / Google LLC); fail-closed ohne Schlüssel, echtes `CENTRIC_KI_AVV_DATUM` (aktuell nicht befüllt) und Monatsbudget. **`55-F7B` und `58` bleiben dauerhaft lokal ohne externe KI.** |
| `CENTRIC_GEMINI_ENDPUNKT`, `CENTRIC_GEMINI_BASIS_URL`, `CENTRIC_GEMINI_PROJEKT`, `CENTRIC_GEMINI_REGION` | Konfiguration | ungesetzt (Vorgabe `vertex_gemini`, Region `europe-west3`) | Vertex-AI-EU-Endpunkt (optionale spätere Alternative) oder `gemini_generate` (Google Gemini Developer API Paid Services — aktiver Zielpfad; **global inkl. USA, keine EU-Datenresidenz-Garantie**), optionale HTTPS-Basis-URL, Google-Cloud-Projektkennung und Region |
| `CENTRIC_KI_AVV_DATUM`, `CENTRIC_KI_MONATSBUDGET_GESAMT`, `CENTRIC_KI_EUR_JE_USD` | Konfiguration | ungesetzt (Wechselkurs-Vorgabe `1.0`) | Echtes Annahmedatum des Google Data Processing Addendum (`business.safety.google/processorterms/`, `JJJJ-MM-TT`; **aktuell nicht befüllt — niemals erfinden!**), Plattform-Monatsbudget-Obergrenze in EUR und konservativer Wechselkurs EUR/USD |
| `CENTRIC_GEMINI_GLOBAL_FREIGABE`, `CENTRIC_GEMINI_PROFIL` | Konfiguration | ungesetzt (`aus`, `standard`) | `global_pseudonymisiert`-Opt-in für `gemini_generate` (nur genau `ja`, HMAC-Aliase / 0 Klarnamen, keine Gesundheits-/Diagnose-/Patienten-/Bankdaten; **55 Tage Missbrauchsüberwachung, kein belegtes ZDR, keine belegte EWR-only-Residenz, keine 7-Tage-Löschzusage für Google-Prompts/-Antworten**; optionales Projektlogging in Google AI Studio separat/AUS, bei Aktivierung 7/14/28/55 Tage wählbar; `store: false` auf nativem `:generateContent` entfernt) sowie Modellprofil (`qualitaet`: `gemini-3.5-flash-lite` / `gemini-4-neon` / `gemini-4-carbon`; `standard`-Alternative Stufe 2: `gemini-4-hydrogen`). Hilfe-Assistent: BE-10A umgesetzt (`mitarbeiter` und reine `kunde`-Konten nur deterministische Suche, KI F9 nur `leitung`/`planer` in `positivliste.mjs:77`); BE-10B Variante A (keine autonome Entscheidung) |
| `CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO`, `CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO`, `CENTRIC_KI_TAGESBUDGET_GESAMT` | Konfiguration | ungesetzt | Tatsächlich verfügbares Guthaben in EUR, reservierter Entwicklungsanteil (verhindert Doppelverplanung) und hartes plattformweites Tages-Kostendach in EUR |
| `CENTRIC_KI_PROJEKT_OBERGRENZE_EURO`, `CENTRIC_KI_FENSTER_BUDGET_EURO` | Konfiguration | ungesetzt (Code-Vorgabe `2.5` EUR / 10 min; Betriebsvorgabe `0.50` EUR siehe § 14.2) | Google-Projekt-Ausgabenobergrenze in EUR (deckelt Produktivbudget abzüglich 10-Minuten-Verzögerungsmarge) sowie rollierendes 10-Minuten-Kostenfenster vor jedem Gemini-Transport (`CENTRIC_KI_FENSTER_BUDGET_EURO=0.50` laut § 14.2, nicht erhöht; `54-F13` bleibt über `FUNKTIONS_AUSGABE_DECKEL: 4000` + Payload-Reservierung `≤ 0,50 €`; `docs/intelligence/GEMINI-DEVELOPER-API.md`) |
| `CENTRIC_KI_ANBIETER_SCHLUESSEL`, `CENTRIC_KI_ALIAS_SCHLUESSEL`, `CENTRIC_KI_MAC_SCHLUESSEL`, `CENTRIC_KI_MAC_SCHLUESSEL_VORHER` | Geheimnisse (nie in Git/Logs) | ungesetzt | Getrennter Gemini-API-Schlüssel sowie drei unabhängige 32-Byte-Hex-Schlüssel für Alias-Karten, HMAC-Integrität und rotierbaren Vorgänger-MAC (`server/lib/intelligence/gateway/schluessel.mjs`; fail-closed ohne gültige getrennte Werte) |
| `CENTRIC_DOK_FAIL_CLOSED_SCANNER`, `CENTRIC_DOK_ERZWINGE_DSFA` | Umgebungsschalter (nur exakt `true`) | `false` | Lokale Dokumentenpipeline (`dok-lokal`): fail-closed ablehnen, wenn kein Scanner erreichbar ist, bzw. DSFA-Prüfung auch im lokalen Sidecar-Modus erzwingen (`server/funktionen/altplan-upload.mjs`) |
| `CENTRIC_DOK_DSFA_FREIGABE` | Umgebungsschalter (`freigabepflichtig`, Gate `G3`, nur exakt `true`) | `false` | Lokale DSFA-Freigabe (`WP:E-26`, `O-5 Option B`) für den rein lokalen 0-€-Altplan-Upload (`server/funktionen/altplan-upload.mjs`). Öffnet **nicht** `ALTPLAN_UPLOAD_AN` (`CENTRIC_ALTPLAN_UPLOAD_AN`, dynamisch über `betreiber-freigaben.mjs`, Default `false`), **nicht** `CENTRIC_ALTPLAN_UPLOAD_LOKAL` und **keine** externe KI-/Google-Übertragung (`ocrAdapter`/`lokalAdapter` bleiben fest `dsfaFreigabe: false`). Erst nach unterzeichneter DSFA und Abschluss von `O-1` bis `O-6` sowie `freigegebeneSchalter`-Eintrag in Gate `G3` setzen |
| `CENTRIC_DOK_SCANNER_TIMEOUT_MS`, `CENTRIC_DOK_OCR_TIMEOUT_MS` | Konfiguration | `30000` (ms) | Zeitgrenzen für die lokalen Sidecar-Aufrufe von Malware-Scanner und OCR (`server/lib/intelligence/lokal-dokument/sidecar.mjs`) |

Weiter aus (Code-Default, Stand 19.12.2026) bleiben unter anderem `CENTRIC_LOESCHWEG_KONTROLLIERT`, `CENTRIC_EINSATZ_AUSWERTUNG`, `CENTRIC_TEILPUT_INKREMENTELL`, `CENTRIC_STEMPEL_SEGMENTWEISE`, `CENTRIC_BESTAND_STROM`, `CENTRIC_ZEITMODELL`, `CENTRIC_MAILBESTAETIGUNG`, `CENTRIC_ABLOESEBUCH`, `CENTRIC_KONTOWIEDERHERSTELLUNG`, `CENTRIC_KONTAKTFORMULAR`, `CENTRIC_DATENSCHUTZLAUF` (Vorgabe `vorschau`); Gründe je Schalter in den beiden Prüfdokumenten. Seit 19.12.2026 sind hingegen `CENTRIC_HILFE_ASSISTENT=suche`, `CENTRIC_BESTAND_FENSTER`, `CENTRIC_KI_BR_PAUSE`, `CENTRIC_KORREKTUR_KLAERUNGSFRIST`, `CENTRIC_KLAERUNGSBERICHT`, `CENTRIC_SCHICHTMODELL_WIRKUNG` (fail-closed ohne `_AB`/`_BETRIEBE`) und `CENTRIC_KALENDER_UMSTELLUNG` (fail-closed ohne `_BETRIEBE`) als `standard-an` im Code voreingestellt.

### Tatsächliche Default-Schaltertabelle (Abgleich 21.12.2026: FB2-13, FB4-16, FB2-17)

Quellen: `server/lib/schalter.mjs` (exakte Laufzeitauswertung) und `docs/acc45/RELEASE-SCHALTER.json` (Gate-G3-Vorlagen-Guard); ursprüngliche Tabellenbasis `8352487b0` (App `#38` `8aa36380f`, Website `#24` `0ac22bc6`), Sperr- und Ausfallketten-Parität nachgezogen gegen `6bbbbbd4e` (App `#189`, Stand 30.12.2026). Die echte Produktions-`.env` liegt außerhalb des Repositorys; die Spalte „Prod-`.env` laut `CENTRIC-STAND.md`“ dokumentiert lediglich den dort vermerkten Stand (17./18.12.2026). In der Produktions-`.env` sind zusätzlich die drei sicheren Härtungs-/Konfigurationswerte `CENTRIC_LOHN_FREIGABE_STANDARD_AB=2027-02`, `CENTRIC_DOK_FAIL_CLOSED_SCANNER=true` und `CENTRIC_DOK_ERZWINGE_DSFA=true` aktiv (Code-Defaults bleiben unverändert `null` bzw. `false`). Sämtliche 13 Rechts-, Kommerz-, Paket- und Upload-Sperren (`LIVE_ZAHLUNG_FREIGEGEBEN=false`, `BUCHUNG_AKTIV=false`, `SEPA_AUTO_EINZUG_ERLAUBT=false`, `SELBSTBUCHUNG_FREIGEGEBEN=false`, `SELBSTSTART_BUCHT_PAKET=false`, `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false`, `AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false`, `AUTO_MAHNUNG_LIVE_FREIGEGEBEN=false`, `LOESCHWIRKUNG_FREIGEGEBEN=false`, `REGELREGISTER_WIRKSAM=false`, `ALTPLAN_UPLOAD_AN=false`, `FREIGEGEBENE_UNTERLAGEN=null`, `FREIGEGEBENER_STAND=null`; sowie `ART17_VORZEITIG_FREIGEGEBEN=false`) bleiben unverändert geschlossen; für die Ausfallkette ist in der Produktions-`.env` `CENTRIC_AUSFALLKETTE_AN=false` gesetzt (globaler Code-Default `false` in `server/lib/ausfallkette.mjs`, G3-Klasse `schalter-aus`; Alt-Fallback `AUSFALLKETTE_AN` greift nur bei ungesetztem `CENTRIC_AUSFALLKETTE_AN`), wobei je Pilotbetrieb weiterhin das explizite Opt-in (`einstellungen.ausfallkette.an: true`) mit nicht-leerem `freigabeRef` sowie vollständiger Zustellprüfung (`zustellpruefungOk: true`, gültigem `zustellpruefungAm`, nicht-leerem `zustellpruefungRef`) zwingend erforderlich bleibt (ohne Master-Schalter und vollständiges Pilot-Opt-in fail-closed wirkungslos).

| Gruppe | Variable | Code-Default (`server/lib/schalter.mjs`) | G3-Klasse (`RELEASE-SCHALTER.json`) | Prod-`.env` laut `CENTRIC-STAND.md` |
|---|---|---|---|---|
| FB2-13 | `CENTRIC_LOHNARTEN_EDITOR` | aus (`=== "true"`, Z. 587) | `schalter-aus` | `aktiv-env` |
| FB2-13 | `CENTRIC_LOHN_MEHRARBEIT_WAHL` | aus (`=== "true"`, Z. 589) | `schalter-aus` | `aktiv-env` |
| FB2-13 | `CENTRIC_LOHN_ZUSCHLAGSBASIS` | aus (`=== "true"`, Z. 591) | `schalter-aus` | `aktiv-env` |
| FB2-13 | `CENTRIC_LOHN_KLAERUNG` | aus (`=== "true"`, Z. 599) | `schalter-aus` | `aktiv-env` |
| FB2-13 | `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` | aus (`=== "true"`, Z. 712) | `schalter-aus` | `aktiv-env` |
| FB2-13 | `CENTRIC_LOHN_ZWEITE_FREIGABE` | aus (`=== "true"`, Z. 593) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB2-13 | `CENTRIC_LOHN_STORNO` | aus (`=== "true"`, Z. 595) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB2-13 | `CENTRIC_LOHN_FOLGEMONATE` | aus (`=== "true"`, Z. 597) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB2-13 | `CENTRIC_LOHN_FREIGABE_PERSON` | aus (`=== "true"`, Z. 651) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB2-13 | `CENTRIC_LOHN_AUSNAHME_GESETZLICH` | aus (`=== "true"`, Z. 649) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB2-13 | `CENTRIC_LOHN_FREIGABE_STANDARD_AB` | ohne Wirkung (Variante C, 01.01.2027; wird nicht mehr gelesen) | `konfiguration` | nicht als Schalter geführt |
| FB4-16 | `CENTRIC_BERICHT_WUNSCH` | aus (`=== "true"`, Z. 110) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_VORGABEN_PROBELAUF` | aus (`=== "true"`, Z. 106) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_ALTPLAN_VORSCHAU` | aus (`=== "true"`, Z. 102) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_LEITSTAND_HINWEISE` | aus (`=== "true"`, Z. 114) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_REGELREGISTER_SCHREIBEN` | aus (`=== "true"`, Z. 271) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_BR_GELTUNG_SERVER` | aus (`=== "true"`, Z. 718) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| FB4-16 | `CENTRIC_VERTRETUNG_AGGREGIERT` | aus (`=== "true"`, Z. 723) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG` | aus (`=== "true"`, Z. 734) | `schalter-aus` | `aktiv-env` |
| FB4-16 | `CENTRIC_VERTRETUNG_ART` | aus (`=== "true"`, Z. 732) | `schalter-aus` | `aktiv-env` |
| FB2-17 / WP-48 | `CENTRIC_TEILSPEICHERUNG` | aus (`=== "true"`, Z. 68) | `schalter-aus` | `aktiv-env` |
| FB2-17 / WP-48 | `CENTRIC_ABSCHLUSS_SEGMENTWEISE` | aus (`=== "true"`, Z. 185) | `schalter-aus` | `aktiv-env` |
| FB2-17 / WP-48 | `CENTRIC_ABSCHLUSS_OHNE_SPERRE` | aus (`abschlussSegmentweiseAn() && === "true"`, Z. 201) | `schalter-aus` | `aktiv-env` |
| FB2-17 / W136 | `CENTRIC_STEMPEL_SEGMENTWEISE` | aus (`=== "true"`, Z. 217) | `schalter-aus` | `aktiv-env-mit-vorbehalt` |
| Standard-an (19.12.) | `CENTRIC_HILFE_ASSISTENT` | `suche` (Z. 388–392) | `standard-an` | `suche` |
| Standard-an (19.12.) | `CENTRIC_BESTAND_FENSTER` | an (`!== "aus"`, Z. 346; nur mit `CENTRIC_TEILSPEICHERUNG`) | `standard-an` | 18.12. noch aus, ab Deploy `#24` Default an |
| Standard-an (19.12.) | `CENTRIC_KI_BR_PAUSE` | an (`!== "aus"`, Z. 170) | `standard-an` | an (ab Deploy `#23`) |
| Standard-an (19.12.) | `CENTRIC_KORREKTUR_KLAERUNGSFRIST` | an (`!== "aus"`, Z. 245) | `standard-an` | an (ab Deploy `#23`) |
| Standard-an (19.12.) | `CENTRIC_KLAERUNGSBERICHT` | an (`!== "aus"`, Z. 282) | `standard-an` | an (ab Deploy `#23`) |
| Standard-an (19.12.) | `CENTRIC_SCHICHTMODELL_WIRKUNG` | an (`!== "aus"`, Z. 437; fail-closed ohne `_AB`/`_BETRIEBE`) | `standard-an` | an (doppelter `.env`-Eintrag P0-E1 offen) |
| Standard-an (19.12.) | `CENTRIC_KALENDER_UMSTELLUNG` | an (`!== "aus"`, Z. 524; fail-closed ohne `_BETRIEBE`) | `standard-an` | an |

Hinweis: `CENTRIC_SCHICHTMODELL_WIRKUNG` und `CENTRIC_KALENDER_UMSTELLUNG` sind zwar global `standard-an`, bleiben aber ohne gültige betriebsbezogene Stichtage (`CENTRIC_SCHICHTMODELL_WIRKUNG_AB` ≥ `2027-01-01` plus `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` bzw. `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` ≥ `2026-12-25`) fail-closed wirkungslos.

### Schalter mit anderer Werteform

Schalter gelten nur bei genau `true`. Ausnahmen lesen eine andere Werteform. Die Liste ist dieselbe wie
`NICHT_BOOLESCHE_SCHALTER` in `server/lib/schalter.mjs` und `werteform` in `docs/acc45/RELEASE-SCHALTER.json`
(gepinnt in `pruefungen/w71-schalter-ausnahmen.test.js`). Neu in W71: `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`; neu in W80: `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`.

| Variable | Werteform |
|---|---|
| `CENTRIC_HILFE_ASSISTENT` | aus | suche | an (Vorgabe suche) |
| `CENTRIC_KI_NOTSCHALTER` | genau false, unbelegt oder leer = frei; Liste <raum>/<betrieb>, getrennt durch Komma oder Leerraum = diese Betriebe aus; jede andere Angabe = alle Betriebe aus (Vorgabe frei) |
| `CENTRIC_KONTOWIEDERHERSTELLUNG` | genau 1 (sonst aus) |
| `CENTRIC_SCHICHTMODELL_WIRKUNG` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` | Liste <raum>/<betrieb>=JJJJ-MM-01, getrennt durch Komma oder Leerraum; leer, unbelegt oder ungültig = kein Betrieb |
| `CENTRIC_KALENDER_UMSTELLUNG` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` | Liste <raum>/<betrieb>=JJJJ-MM-TT (frühestens 2026-12-25), getrennt durch Komma oder Leerraum; leer, unbelegt oder ungültig = kein Stichtag |
| `CENTRIC_MAILBESTAETIGUNG` | aus | angebot | pflicht (Vorgabe aus) |
| `CENTRIC_DATENSCHUTZLAUF` | aus | vorschau | an (Vorgabe vorschau) |
| `CENTRIC_PRUEFLINK` | genau ja (sonst aus) |
| `CENTRIC_QA_MODUS` | genau 1 (isoliertes QA-Opt-In; Vorgabe aus, niemals in Produktion) |
| `CENTRIC_TESTRAUM_MAIL` | ja (getrimmt, Kleinschreibung; sonst aus) |
| `CENTRIC_PROBECONTAINER` | genau ja (sonst aus) |
| `CENTRIC_ZUSTELL_SPERREN_AUFHEBEN` | ja (getrimmt, Kleinschreibung; sonst aus) |
| `CENTRIC_KETTE_AUS` | genau 1 schaltet die Kette ab (sonst an) |
| `CENTRIC_AUFRAEUMEN` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_BESTAND_FENSTER` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_UEBERWACHUNG` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_ZUSTELL_TAKT` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_PLANER_AUTO_SCHEDULER` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_ZUGANG_ZWEITE_LEITUNG` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_KI_ANBIETER_LIVE` | nur genau ja aktiviert externen Live-KI-Anbieter (Vorgabe aus) |
| `CENTRIC_KI_BQ_NETZ_FREIGABE` | nur genau 1 (sonst aus) |
| `CENTRIC_KI_BR_PAUSE` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_GUTACHTEN_AN` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_KORREKTUR_KLAERUNGSFRIST` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_KLAERUNGSBERICHT` | an | aus (Vorgabe an; nur aus schaltet ab) |
| `CENTRIC_ZWEIFAKTOR_PFLICHT` | genau 1 (getrimmt; sonst aus, in der Produktion immer an) |
| `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` | genau 1 (getrimmt; sonst aus) |
| `CENTRIC_BETREIBER_WR4_FREIGABE` | genau 1 (getrimmt; sonst aus) |
| `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` | genau 1 (getrimmt; sonst aus) |
| `CENTRIC_ZEITMODELL` | genau 2 (ohne Leerzeichen; sonst Zeitmodell 1, Vorgabe aus) |
| `CENTRIC_PUSH_ANMELDUNG_SPERRE` | unbelegt, leer oder false = erlaubt; jede andere Angabe sperrt neue Push-Anmeldungen (Vorgabe erlaubt) |
| `CENTRIC_PUSH_ZUSTELLUNG_SPERRE` | unbelegt, leer oder false = aktiv; jede andere Angabe sperrt die Push-Zustellung und neue Anmeldungen (Vorgabe aktiv) |
| `CENTRIC_KI_NACHTLAUF_AN` | nur genau 1 (ohne Leerraum; sonst aus) |
| `CENTRIC_PSP_WEBHOOK_AN` | nur genau 1 (sonst aus) |
| `CENTRIC_ALTPLAN_UPLOAD_AN` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_AUTO_MAHNUNG_LIVE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_AUTO_RECHNUNGSLAUF_LIVE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_BUCHUNG_AKTIV` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_LIVE_ZAHLUNG_FREIGABE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_LOESCHWIRKUNG_FREIGABE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_REGELREGISTER_WIRKSAM` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_SELBSTBUCHUNG_FREIGABE` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_SELBSTSTART_BUCHT_PAKET` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |
| `CENTRIC_SEPA_AUTO_EINZUG` | genau true (sonst aus; dynamisch über betreiber-freigaben.mjs, Not-Aus sperrt sofort) |

### Weitere Produkt- und Sicherheitsschalter (M22)

| Variable | Bedeutung | Vorgabe |
|---|---|---|
| `CENTRIC_MITBESTIMMUNG_WORKFLOW` | genau `true` aktiviert den BR/PR/MAV-Mitbestimmungs-Workflow (W8, § 9 D-04) | aus (`false`) |
| `CENTRIC_TARIFDURCHSETZUNG` | `protokoll` (Shadow-Mode: nur Header `x-centric-tarif-pruefung: waere-blockiert`) oder `strikt` (`403`) | `protokoll` |

### Überwachung (WP-05, [BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md))

| Variable | Bedeutung | Vorgabe | Vorlage |
|---|---|---|---|
| `CENTRIC_UEBERWACHUNG` | `aus` stellt den Prüftakt ab (/gesund prüft weiter) | an | ja (auskommentiert) |
| `CENTRIC_GESUND_TAKT_S` | Prüftakt | 60 | ja (auskommentiert) |
| `CENTRIC_GESUND_CACHE_MS` | Zwischenspeicher /gesund | 10000 | ja (auskommentiert) |
| `CENTRIC_GESUND_PLATZ_WARNUNG_PROZENT` | freier Platz: Warnung | 15 | ja (auskommentiert) |
| `CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT` | freier Platz: kritisch (auch deploy.sh) | 3 | ja (auskommentiert) |
| `CENTRIC_GESUND_PLATZ_KRITISCH_MB` | freier Platz: kritisch absolut (auch deploy.sh) | 200 | ja (auskommentiert) |
| `CENTRIC_GESUND_SICHERUNG_WARNUNG_STUNDEN` | Alter der letzten Sicherung | 26 | ja (auskommentiert) |
| `CENTRIC_GESUND_LOESCHLAUF_WARNUNG_STUNDEN` | Alter des letzten Löschlaufs | 26 | ja (auskommentiert) |
| `CENTRIC_GESUND_5XX_WARNUNG` | 5xx je 15 min bis zur Warnung | 10 | ja (auskommentiert) |
| `CENTRIC_GESUND_429_WARNUNG` | Abweisungen durch eine **Lastgrenze** (Stempeln je Person/Raum, gelungene Anmeldungen je Betrieb) je 15 min bis zur Warnung — ehrliche Anfragen, die der Server abgewiesen hat; Fehlversuche beim Anmelden zählen nicht | 20 | ja (auskommentiert) |
| `CENTRIC_SICHERUNG_STATUS` | Pfad zur atomaren Projektion der Sicherungs-Statusdatei im Zustandsverzeichnis (`/zustand/sicherung-status/letzte-erfolgreiche.json`, kein weiterer Mount; `werkzeug/sicherung-status-projektion.mjs` über `CENTRIC_ZUSTAND_PFAD` im Host-Job; in `deploy/compose.yml` auskommentiert, bis die Datei existiert; bei fehlender Datei HTTP 200 `warnung`, nicht unhealthy) | leer (Prüfung „nicht eingerichtet“) | ja (auskommentiert) |
| `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` | BE-3: Pfad zur gesiegelten Statusdatei der Sicherung der Widerrufbücher im Zustandsverzeichnis (`/zustand/sicherung-status/widerrufbuch-status.json`, vom Job veröffentlicht; kein weiterer Mount; in der Auslieferung zählt nur eine gültig gesiegelte Datei, `ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md`). Warnung bei gescheitertem Lauf, Rücksprung, älter als 3 h oder ungesicherter Änderung nach 90 min (feste Grenzen, `server/lib/widerrufbuchsicherung.mjs`); sperrt nie eine Anmeldung | leer (Prüfung „nicht eingerichtet“) | ja (auskommentiert) |
| `CENTRIC_ALARM_WEBHOOK` | Alarmkanal (nur https); Geheimnis | aus | ja (auskommentiert) |
| `CENTRIC_ZUGANG_ZWEITE_LEITUNG` | Zweite Leitung beim neuen Zugang (nur `aus` schaltet ab). `POST /api/einladung` für eine Person, die schon einen Zugang mit zweitem Faktor hatte, braucht zusätzlich `zweiteLeitung: {zugangscode, zweifaktor}` einer weiteren Leitung des Betriebs, sofern es eine gibt; sie gibt beides selbst am Gerät der einladenden Leitung ein. Betrieb mit nur einer Leitung: wie bisher, mit Protokollvermerk. Zustimmen kann nur eine aktive Leitung mit nicht gesperrtem Zugang; nach dem Ausscheiden einer Leitung ihren Zugang sperren und sie als ausgeschieden führen. Kann eine aktive weitere Leitung nicht zustimmen (Gerät und Zugang verloren): Identität und Auftrag des Betriebs prüfen, `aus` setzen, Container neu starten, einladen lassen, die Zeile wieder entfernen und neu starten | an | ja (auskommentiert) |
| `CENTRIC_ALARM_ANMELDEBREMSE` | ABN-S2 S2-d: nur genau `true`. `/gesund` prüft zusätzlich `anmeldebremse`: Warnung (nie kritisch), solange in den letzten 15 Minuten eine Anmeldung mit Zugangscode oder das Einlösen einer Einladung an seiner Gesamtgrenze abgewiesen wurde (Zähler `abweisungenGesamt` und `abweisungenEinloesenGesamt`); der Alarm nennt nur `anmeldebremse`. Öffentlich steht dann `{"status":"warnung"}`. Ändert keine Bremsgrenze. Zähler im Prozessspeicher (nach Neustart leer; die Protokollzeile `anmelden · gebremst` bleibt) | nicht gesetzt (aus) | ja (auskommentiert) |
| `CENTRIC_GESUND_ZEITGRENZE_MS` | Zeitgrenze einer Zustandsprüfung (danach „Ablage kritisch: Zeitgrenze“) | 15000 | ja (auskommentiert) |
| `CENTRIC_ALARM_ENTPRELLUNG_S` | Entprellung des Alarms | 120 | ja (auskommentiert) |
| `CENTRIC_ALARM_WIEDERHOLUNG_S` | Erinnerung bei anhaltender Störung | 21600 | ja (auskommentiert) |

**Neueinladung wartet auf eine Leitung, die nicht zustimmen kann.** Als „weitere Leitung“ zählt jede aktive Person mit
Leitungsrolle, deren Zugangscode der Betreiber oder eine Leitung gesperrt hat, weiterhin (auch alte Sperren). Gehört diese
Person nicht mehr zum Betrieb, führt die Leitung sie als ausgeschieden; danach zählt sie nicht mehr. Ist das fachlich
falsch, ist `CENTRIC_ZUGANG_ZWEITE_LEITUNG=aus` der Notweg (Wirkung für alle Betriebe, anschließend wieder entfernen).
Eine selbst vorgenommene Sperrung des eigenen Zugangs zählt nicht; vor dem 12.12.2026 (Nachmittag) vorgenommene
Selbstsperrungen tragen diesen Vermerk noch nicht.

**Zweite Leitung mit E-Mail-Konto (Betreiberentscheidung 12.12.2026, Nachtrag).** Zustimmen kann auch eine Leitung mit
E-Mail-Konto: `zweiteLeitung: {email, passwort, zweifaktor}` statt `{zugangscode, zweifaktor}`. Geprüft wie bei der
Anmeldung (Adresse und Passwort einschließlich Konto-Widerrufbuch, Bremse `anmelden-konto` samt Notbremse, danach nur ein
Code aus der App unter der Bremse `zweifaktor`; gebremst → 429). Als weitere Leitung zählt ein Konto nur, wenn es heute
zustimmen könnte: aktiv, bestätigt, schon einmal angemeldet, zweiter Faktor eingerichtet, aktive Mitgliedschaft genau in
diesem Betrieb (Generation stimmt, nicht im Widerrufbuch), Person laut Personalliste aktive Leitung. Nie benutzte,
faktorlose Konten, Konten anderer Betriebe, Demo und ausgeschiedene Personen zählen nicht. Ein **entzogenes oder gesperrtes
Konto** einer weiterhin aktiven Leitungsperson, das vorher hätte zählen können (bestätigt, angemeldet, Faktor), hält die
Pflicht fest wie ein gesperrter Code, kann aber nicht zustimmen; ausgenommen selbst vorgenommene Sperre/eigener Austritt
und als ausgeschieden geführte Personen. Ausweg wie beim Code: die Person als ausgeschieden führen, wenn sie nicht mehr
zum Betrieb gehört; sonst `CENTRIC_ZUGANG_ZWEITE_LEITUNG=aus` als Notweg. Bei `aus` steht der Entfall ebenfalls an der
Einladung und am Zugang (Grund „Vom Betreiber abgeschaltet“). Unbekannte Adresse und falsches Passwort ergeben dieselbe
Antwort. Dieselbe Person
zählt nie doppelt: nicht die handelnde, nicht die eingeladene Person, auch nicht unter einer zweiten Kennung mit derselben
Personalnummer oder über dasselbe Konto. Entfällt die Zustimmung (keine weitere Leitung), steht das mit Grund in der
Antwort (`ohneZweiteLeitungGrund`), an der Einladung in der Liste (`zweiteLeitung: {stand, grund}`) und am entstandenen
Zugang (`einladung.zweiteLeitung`) — vom Server gesetzt, nicht vom Rumpf. Die Eigensperre zählt Zugänge mit derselben
Personalnummer wie die sperrende Person ebenfalls nicht als „anderen“ Zugang.

**Identitätsklärung der Leitungen (Betreiberentscheidung 12.12.2026 19:00 Nr. 6, Nachtrag: Variante A).** Eine Zustimmung
zählt nur zwischen Leitungspersonen, deren Identität der **Betreiber** bestätigt hat — die auslösende und die zustimmende
Leitung. Eingetragene Personalnummern klären nichts (eine Person könnte sich zwei Einträge mit zwei Nummern anlegen). Die
Pflicht selbst bleibt: Gibt es eine weitere Leitung, die zustimmen könnte, ist aber eine der beiden Seiten ungeklärt, wird
die Einladung abgewiesen (403, `zweiteLeitung: "klaerung"`) und die Antwort nennt im Klartext, was fehlt (eigene Identität
bzw. die offenen Leitungen mit Grund), bevor Code oder Passwort eingegeben werden. Stimmt eine ungeklärte Leitung mit
gültigen Angaben zu, zählt das nicht (403, ohne den Code zu verraten, erst nach bestandener Prüfung). Ohne weitere Leitung
bleibt die Einpersonenausnahme mit Grund am Vorgang, unabhängig von der Klärung.
*Betreiberkonsole* („Selbststarts“, Karte „Identitätsklärung der Leitungen“; `GET /api/identitaetsklaerungen`,
`POST /api/identitaetsklaerung {raum?, mandantId, person, aktion: "bestaetigen"|"zuruecknehmen", art, zweifaktor}`): nur Betreiber
mit eingerichtetem zweitem Faktor, frisch angemeldet, frischer Code je Schritt. Die Liste nennt wie die
Betreiberfreigabe (W72) keine Namen — je Betrieb nur Bezeichnung und Zahl offener Klärungen. Namen, Stände und
Verknüpfungen zeigt erst „Öffnen“ eines Betriebs mit frischem Code (`POST /api/identitaetsklaerung-oeffnen {raum?,
mandantId, zweifaktor}`, dieselben Schranken und dieselbe Raumprüfung, Spur); Bestätigen, Zurücknehmen und Trennen
liefern die geöffnete Ansicht gleich mit, ohne erneutes Öffnen. Je Betrieb erscheinen alle aktiven
Leitungspersonen mit Zugang, offen ab dem ersten Zugang (Einrichtung des Betriebs, neue Leitung). Art des Nachweises aus
fester Auswahl (Ausweis vor Ort, Ausweis im Videogespräch ohne Aufzeichnung, persönlich bekannt, Vertretung laut Vertrag
oder Register mit Rückruf); gespeichert werden nur Art, Datum, Kürzel des Betreiberzugangs und Prüfwerte (Name, Zugänge) —
keine Kopie, kein Freitext, keine Ausweisnummer. Der Vermerk liegt nicht im Bestand: `PUT /api/bestand`, Import,
Rücksicherung des Bestands und die Kopie eines Betriebs setzen oder übertragen ihn nicht. Trägt eine zweite Leitung
denselben Namen, zeigt die Konsole einen Hinweis.
*Betriebe in eigenen Räumen* (Selbststart, Testbetrieb über ein Konto mit Ersteinrichtung): Die Karte zeigt neben dem
eigenen Raum die Räume der serverseitigen Nachfassliste „selbststarts“ (höchstens 500, `server/lib/klaerraeume.mjs`).
Aus diesen Räumen erscheinen nur Betriebe mit tatsächlich offener Klärung (mindestens zwei aktive Leitungen mit Zugang,
mindestens eine offen) oder mit vom Betreiber erledigter Klärung bzw. Trennung, und dort nur die Namen der Leitungen mit
Zugang, ihr Stand und Verknüpfungen zwischen ihnen; Bezeichnung ist der Name aus der Nachfassliste. Keine weiteren
Personen, keine Personalnummern, Adressen oder Zugänge. Die Schreibwege nehmen dafür `raum` an — nur einen Raum aus dieser
Liste, bei jedem Aufruf erneut geprüft (nicht gelistet, Demoraum, begonnene Löschung oder ohne Kern: 404). Die Trennung
gilt dort nur zwischen Leitungen mit Zugang. Ein unlesbarer Raum leert die Liste nicht, er steht als „nicht prüfbar“
(`nichtPruefbar`). Demoräume sind ausgenommen.
*Verfall:* Name (Vor- oder Nachname) geändert; neuer Zugang der Person (Code, Konto oder Kontoeinladung — er könnte von
jemand anderem eingelöst sein; technische Umschlüsselung zählt nicht); Zurücknahme durch den Betreiber bei begründetem
Zweifel. Personalnummer ändern oder entfernen, Rolle, Sperren eines Zugangs: kein Verfall.
*Trennung verknüpfter Einträge* (`POST /api/personentrennung {raum?, mandantId, a, b, aktion: "trennen"|"zuruecknehmen", art,
zweifaktor}`, dieselben Schranken): Einträge gleicher Personalnummer bleiben serverseitig verknüpft (auch nach Ändern der
Nummer) und zählen füreinander nicht als weitere Leitung. War die Nummer nur doppelt vergeben, stellt der Betreiber nach
Prüfung beider Personen (Nachweisart aus derselben Auswahl) fest, dass es verschiedene Personen sind; die Karte zeigt je
Betrieb die verknüpften Einträge mit Stand. Wirkt nur für dieses Paar, auch wenn die gleiche Nummer erneut gespeichert
wird; verfällt wie eine Klärung (Name, neuer Zugang eines der beiden, Zurücknahme). Niemand im Betrieb kann sie setzen.
Ein nur über eine Personalnummer verknüpfter Eintrag einer anderen aktiven Leitung (mit Zugang) kann nicht zustimmen, hält
die Pflicht aber aufrecht und führt nie zur Einpersonenausnahme — auch nicht nach mehreren Nummernänderungen (sonst könnte
eine Leitung die andere mit sich verknüpfen und ohne Zustimmung einladen). Die Absage (403, `zweiteLeitung: "verknuepft"`)
nennt die Auswege: Trennung durch den Betreiber oder, bei einem echten Doppeleintrag derselben Person, den Eintrag als
ausgeschieden führen bzw. entfernen (bekannte, genehmigte Grenze). Ein Betrieb mit nur einem Leitungseintrag bleibt unverändert.
Platzhalternummern (leer, nur Nullen oder Striche) verknüpfen nie. Raumlöschung entfernt Klärungen, Verknüpfungen und
Trennungen des Raums.
*Personalnummer und Pflicht:* Einträge mit gleicher Personalnummer gelten als dieselbe Person; diese Verknüpfung hält der
Server außerhalb des Bestands fest (`server/lib/personenverknuepfung.mjs`, nur Kennungspaare) — bei jedem Schreiben des
Bestands aus dem alten und dem neuen Stand (PUT, Import, Rücksicherung, alle Serverwege) und bei jeder Prüfung der zweiten
Leitung. Spätere Änderung oder Entfernung der Nummer, ein neu gespeicherter oder importierter Eintrag hebt sie nicht auf:
Die Pflicht für die eingeladene Person bleibt, und ein verknüpfter Eintrag der handelnden Leitung zählt nie als weitere
Leitung. Bestandsfälle: Für Verknüpfungen, die bei Auslieferung bestehen, gilt das ab dem ersten Schreiben bzw. der ersten
Prüfung; eine schon vor der Auslieferung entfernte Nummer ist nicht mehr zu sehen. *Leitung:* Die Zugangsliste
zeigt je Leitungsperson „Identität vom Betreiber bestätigt“ oder „Identität offen: Grund“ und darüber die offenen Klärungen.
*Ab Auslieferung für bestehende Betriebe:* Es gibt noch keine Bestätigung; bis der Betreiber klärt, scheitert jede
Neueinladung, die eine Zustimmung braucht, mit dem Klartext oben. Betriebe ohne weitere Leitung und alle anderen Wege sind
nicht betroffen. Deshalb nach der Auslieferung alle offenen Klärungen der Konsole abarbeiten. Notweg wie bisher
`CENTRIC_ZUGANG_ZWEITE_LEITUNG=aus`.

### Anmeldesperre (SI-P7)

Die Anmeldung mit Zugangscode zählt Fehlversuche je Herkunft: acht in fünf Minuten, dann Sperre (verdoppelt sich je Wiederholung bis zwei
Stunden; die Stufe baut sich um eine je Stunde ohne Sperre ab). **Ein gültiger Zugangscode (kein Betreibercode) wird von der Sperre der
Herkunft und von den Grenzen je Betrieb und für den Dienst nicht abgewiesen** — hinter einem Stations-NAT sperrt ein Tippfehler die anderen
nicht mehr aus. Gültige Anmeldungen zählen nicht und nehmen auch keine Fehlversuche zurück.

Wer während einer Sperre weiter rät, wird weiter gezählt: mehr als acht abgewiesene Anfragen in derselben Sperre, und diese Herkunft ist bis
zum Ende der Sperre auch für gültige Codes gesperrt (höchstens 17 Rateversuche je Sperre: acht frei und neun Sperrversuche, deren neunter noch ausgewertet wird; W123). Bei mehr als 1200 abgewiesenen
Anfragen je fünf Minuten im ganzen Dienst (jede Herkunft trägt höchstens neun je Sperre bei, eine einzelne reißt den Deckel nicht: Weist die Bremse über `ziel`, `gesamt` oder die Notbremse ab, endet die gezählte Sperre der Herkunft frühestens nach `GRENZEN.anmelden.sperre` (300 s), auch wenn die Abweisung nur 1 s Wartezeit meldet; W125. NAT bzw. Firmen-WLAN bei voller Gesamtgrenze: hart nach 9 statt 17 eigenen Tippfehlern, höchstens 300 s. Ohne eigene Fehlversuche wird niemand gesperrt.) gilt die
Durchlässigkeit für niemanden mehr, bis das Fenster endet: Der Dienst steht dann unter verteiltem Raten. Betreibercodes behalten die volle
Bremse. Die Last je Code (20 Anmeldungen in fünf Minuten) und je Betrieb bleibt begrenzt. Die Zähler der Sperrversuche liegen im
Prozessspeicher (ein Prozess je Container). Gleichzeitige Anfragen ändern daran nichts: Ein gültiger Code wartet, bis die Fehlversuche, die
vor ihm von derselben Herkunft kamen, gezählt sind (höchstens 10 s; danach geht er den Weg eines Fehlversuchs über die Bremse, mit gleicher Antwort — nicht gleicher Antwortzeit, Restrisiko siehe SI-P7-NACHWEIS), und entscheidet erst dann. Fällt die
Zählerablage aus, weist die Bremse jeden Fehlversuch ab (fail-closed); die Sperrzählung läuft dann in festen Abschnitten von 300 s
(höchstens acht Sperrversuche je Abschnitt, danach bis zu dessen Ende auch für gültige Codes gesperrt). Mehr als 100 000 Herkünfte mit
laufender Zählung (verteiltes Raten über sehr viele /64) schalten die Durchlässigkeit bis zum Ende des Fensters für alle ab. Die
Steigerungsstufe baut sich ab dem Ende einer Sperre ab; wer ohne Pause anrennt, erreicht die zwei Stunden.

**Zählweise (W118):** Die Bremse zählt je Herkunft, je Ziel und gesamt die Versuche der letzten `fenster` Sekunden genau, nach dem
Zeitstempel jedes Vermerks (Ablage und Prozessspeicher). Die dokumentierten Grenzen gelten damit in jedem gleitenden Fenster,
auch über eine volle Stunde oder fünf Minuten hinweg. Bewusst **gewichtet** zählen weiterhin: die `lastbremse` (`stempeln`,
`stempeln-raum`, `anmelden-code`, `anmelden-erfolg`), die Notbremse im Speicher und der atomare Zähler über Redis
(`REDIS_REST_URL`, Vorgabe aus). Sie rechnen das vorige feste Fenster anteilig mit (1 − Anteil). Deshalb lassen sie an der
Fenstergrenze etwas durch: Direkt nach der Grenze geht ein Versuch mehr durch. Bei einem Schub kurz vor der Grenze sind es über ein
gleitendes Fenster im ungünstigsten Fall knapp doppelt so viele, wie die Grenze nennt. Bei gleichmäßigem Aufkommen gilt die Grenze
genau. Für Lastgrenzen und den Notbetrieb ist das hingenommen und wird nicht umgebaut. Gewichtet zählt auch der Dienst-Deckel der
Sperrversuche (1200 je 5 min). Er kommt aber je festem Fenster nicht über seine Grenze, und die Stundensumme bleibt gleich.

W120: Die Lastbremse `anmelden-code` greift erst nach einem gültigen Code. Sie bremst kein Raten, deshalb ist ihre gewichtete Zählung
kein Raterisiko. Die Obergrenzen für das Raten (17 je Sperre und Herkunft, höchstens 19 212 je Stunde im ganzen Dienst; seit W125 auch bei voller Dienstgrenze) und ihre
Einordnung zur Code-Entropie stehen in `SICHERHEIT.md`, „Verbleibende Risiken“ Nr. 6. Gepinnt sind sie durch
`pruefungen/w120-code-raten.test.js`.

**IPv6 zählt je /64** (Geräte wechseln ihre Adresse darin frei). Das gilt für ALLE Bremsen, die je Herkunft zählen — Zugangscode, Konto-Anmeldung,
Registrierung, Einrichten, Demo und der zweite Faktor —, nicht nur für die Anmeldung mit Zugangscode: Ein /64 ist wie eine IPv4-Adresse hinter
einem NAT ein Anschluss. Folge: In einem IPv6-Netz, in dem viele Geräte ein /64 teilen, zählen deren Fehlversuche gemeinsam; die Spur zeigt
das Kürzel des /64, nicht der Einzeladresse. IPv4-gemappte Adressen (auch in Hex-Schreibweise) und NAT64 (64:ff9b::/96) zählen wie die
eingebettete IPv4-Adresse. Hinter dem Proxy muss `CENTRIC_VERTRAUTE_PROXYS` stimmen, sonst teilen sich alle Nutzer eine Herkunft
([CADDY-UND-XFF.md](CADDY-UND-XFF.md)).

### Nur für Prüfungen und Werkzeuge (nicht in die Produktions-.env)

| Variable | Zweck |
|---|---|
| `CENTRIC_STATIK` | anderes Verzeichnis statt `dist/` (Prüfungen; in `.env.example` unter „nie in Produktion“) |
| `CENTRIC_PRUEFLINK` | `ja`: Prüflink in Antworten — nur ohne Versandschlüssel und nie bei `NODE_ENV=production` |
| `CENTRIC_PROBE_BASIS` | wird von den Gate-Proben (`werkzeug/staging-*.mjs`) bewusst **abgelehnt** (feste Adresse) |

Der Umgebungsbericht `GET /einrichten/umgebung` (Verwalterschlüssel) sagt für die wichtigen Variablen „gesetzt
ja/nein“ und warnt, nie mit Wert ([BEREITSTELLUNG.md](../BEREITSTELLUNG.md), Schritt 2a).

Alle Variablen stehen in `.env.example` (die optionalen auskommentiert, Prüf-Variablen unter „nie in Produktion“);
`pruefungen/doku.test.js` hält das fest.

### Nur für deploy.sh (Shell, nicht die .env)

| Variable | Bedeutung | Vorgabe |
|---|---|---|
| `CENTRIC_DEPLOY_BEHALTEN` | vollständige Auslieferungs-Sicherungen, die bleiben (die geschützte immer) | 5 |
| `CENTRIC_DEPLOY_HOECHSTALTER_TAGE` | Alter der Auslieferungs-Sicherungen in Tagen; die des laufenden Deployments bleibt, die geschützte fällt erst nach einer erfolgreichen Auslieferung (W13 D-2, M-1) | leer (aus) |
| `CENTRIC_DEPLOY_SICHERUNGEN` | Verzeichnis der Auslieferungs-Sicherungen | `deploy-sicherungen/` |
| `CENTRIC_DATEN_PFAD` | Datenverzeichnis auf dem Host | `data/` |
| `CENTRIC_WARTEZEIT` | Warten auf healthy (mindestens 90 s) | 150 |
| `CENTRIC_TAKT` | Abfragetakt dabei | 2 |

### Lokale Prüfläufe isolieren (W247)

Pflicht für Browser-, e2e- und Leistungsprüfungen mit ausschließlich lokalem Ziel (Linux/WSL2):

```
werkzeug/isoliert.sh --zeit 1800 -- npx playwright test e2e/<spec> --project=1024x768 --trace off
```

Der Befehl läuft mit der eigenen UID ohne Fähigkeiten in eigenem Netz-, PID- und Mount-Namensraum: nur loopback und die Dummy-Schnittstelle `offline0` (eine Einzeladresse aus dem Dokumentationsbereich ohne Gegenstelle, keine Standardroute, kein Gateway; ohne sie meldet Chromium `navigator.onLine` = false und drei Browsertests schlagen fehl), am Ende
(auch bei Fehler, Zeitgrenze oder Abbruch) keine Restprozesse. Exitcode des Befehls; 124 Zeitgrenze; 97 Isolation nicht
herstellbar — dann läuft nichts, nicht ohne Isolation wiederholen. Playwright-Browser vorher installieren (im Namensraum
gibt es kein Netz). Nicht für Läufe gegen Staging, Produktion oder andere entfernte Ziele.

**Verdeckt (W247b):** `/mnt` (Windows-Laufwerke, WSLg), `/usr/lib/wsl`, 9p-Freigaben, `/run` (Interop-, Docker-, Benutzer-
und Dienst-Sockets), `/tmp`, `/var/tmp`, `/dev/shm`, `/home`, `/root`; `/init` und binfmt_misc (kein Start von
Windows-Programmen); AF_VSOCK und io_uring per seccomp; geerbte Dateideskriptoren ab 3. `HOME` ist ein leeres
Wegwerfverzeichnis (`/tmp/heim`). Aus dem Heimatverzeichnis bleiben nur Repository (samt Hauptbaum eines Worktrees),
Node-Installation und, nur lesbar, die Playwright-Browser.

**Umgebung:** nur `PATH` (ohne Windows-Einträge), `HOME`, `TMPDIR`, `PLAYWRIGHT_BROWSERS_PATH`, `LANG`, `LC_ALL`, `TERM`,
`TZ`, `CI`, `E2E_WORKERS`, `CENTRIC_LAUSCHADRESSE`, `ISOLIERT_MARKE`. Weiteres ausdrücklich mit `--env NAME` (nur
`CENTRIC_*`, `E2E_*`, `PLAYWRIGHT_*`, keine Geheimnisnamen). Dateien in `/tmp` außerhalb sind innen nicht sichtbar, und
Ergebnisse dort gehen verloren; Arbeitsverzeichnis daher im Repository.

**Nicht geschützt:** Das Werkzeug ist keine Sandbox für fremden oder bösartigen Code.
- Das Repository samt `.git` (Hooks, Konfiguration), `node_modules`, allen Worktrees, `.claude/` und etwaigen `.env`-Dateien
  darin ist lesbar und beschreibbar; dort dürfen keine Zugangsdaten liegen. Was dort geschrieben wird, wirkt später außerhalb.
- Die Node-Installation unter dem Heimatverzeichnis ist beschreibbar.
- Gleiche UID: Alles außerhalb der verdeckten Pfade (z. B. `/etc`, `/opt`, `/srv`, `/var`, weitere Einhängungen) bleibt mit
  den Rechten des Aufrufers erreichbar, auch Pfad-Sockets dort. Eigene Ablagen für Geheimnisse außerhalb von `/home` sind
  nicht verdeckt.
- Standardein- und -ausgabe (auch ein Terminal) bleiben die des Aufrufers. Kernel-Schwachstellen sind nicht abgedeckt.

## 3. Routinen

| Wann | Was | Wo |
|---|---|---|
| täglich (automatisch) | Sicherung außer Haus 02:30, Alarm per Totmannschalter, wenn sie ausbleibt | [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §1–3 |
| stündlich (automatisch, nach Freigabe des Speicherziels) | Sicherung der Widerrufbücher (BE-3): eigener Job, Siegel- und Rücksprungprüfung, Nachweis; `/gesund` warnt (`widerrufbuchsicherung`), sperrt aber nie eine Anmeldung | [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §7 |
| täglich (automatisch) | Löschlauf abgelaufener Testbetriebe (Start + 24 h) | `CENTRIC_AUFRAEUMEN` |
| täglich (automatisch) | Datenschutzlauf: Aufbewahrungsfristen; in der Vorgabe `vorschau` nur Bericht, kein Löschen | `CENTRIC_DATENSCHUTZLAUF` |
| bei Bedarf (§11, S-9) | Aufbewahrungs-Selbstverwaltung der Mandantenleitung (`GET/POST /api/aufbewahrung-verwaltung`, `org.edit`, Änderungen mit frischem 2FA, keine Massenlöschung) sowie rein lesende Betreiber-Erstfreigabe-Vorlage (`GET /api/betreiber/s9-erstfreigabe-vorlage`, Betreiber + frisches 2FA, 0 PII): 55 Datenklassen (7 `bestaetigt` inkl. `AUFB-DEMO-INDIVIDUELL-01`, 48 `vorlaeufig`), 23 `FRIST_FELDER`, Staffel Variante 1 als Opt-in via `CENTRIC_RESTIC_STAFFEL` (leer = Standard 90 T. / `RESTIC_AUFBEWAHRUNG=ist`; `variante1` = 30 T. gedeckelt bzw. `--keep-daily 14 --keep-within-weekly 18d`, unbekannte Werte fail-closed; S-2), OP-10 Acronis/IONOS (`Europa`, `BER1-ARP-01`/`FRA2`, Q4/Q5 offen — keine zugesagte 14-/28-/60-Tage-Endlöschfrist). Destruktive Schritte (S-2, S-5, S-6, S-8) bleiben bis zur §11-Erstfreigabe gesperrt (`CENTRIC_DATENSCHUTZLAUF=vorschau`, `CENTRIC_LOESCHWIRKUNG_FREIGABE=false`, `CENTRIC_REGELREGISTER_WIRKSAM=false`). | [S9-ERSTFREIGABE-VORLAGE-2027-01-01.md](acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md) |
| bei Bedarf | **Unvollständige Raumlöschung** (Konsole meldet „Löschung unvollständig – erneut ausführen“, `/api/raum-loeschen` antwortet 500 mit `offen`): Der Mandant bleibt in der Konsole stehen; Ursache in `offen` prüfen (auch unlesbare Einträge anderer Räume zählen, weil sie zu diesem Raum gehören könnten) und die Löschung erneut ausführen. Der Aufruf ist wiederholbar, auch wenn der Kern schon weg ist; jede Wiederholung braucht eine neue Vorschau (`GET /api/raum-loeschen-vorschau?bestand=<raum>`, dann `POST` mit `bestaetigung` und `vorschau` = `stand`). Ein halb gelöschter Raum erscheint dabei in der Regel als Kundenraum (`KUNDENRAUM <raum>`). Der zweite Faktor eines Code-Zugangs (`zweifaktor:<Prüfsumme aus dem Code>`) und eine offene Datenrettungsfreigabe (`datenrettung:<raum>`) gehen mit dem Raum. Scheitert das Entfernen eines Faktors (Meldung `zweifaktor:*` in `offen`), bleiben die Code-Einträge des Raums bis zum Wiederholungslauf stehen, weil nur sie zum Faktor führen; sie sind über das Widerrufbuch trotzdem ungültig (Anmeldung 403). Ein Lesefehler an einem Faktor hält die übrigen nicht auf. Die Zusage „eine Löschung hinterlässt keine Codes“ gilt erst mit dem erfolgreichen Wiederholungslauf. Bis dahin ist der Raumname für neue Zugänge gesperrt (409 `kundenraum_gesperrt`, Marke `loeschung:<raum>`); der Löschlauf greift nur bei `t-…`-Räumen mit Kern. | Betreiberkonsole, `docs/acc45/SI-P6-NACHWEIS.md` §6 |
| laufend (automatisch) | Zustandsprüfung jede Minute, Alarm bei Störung | [BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md) |
| täglich (Blick) | Alarme und externer Check; bei Bedarf Einzelheiten per `docker exec` (nur lesend) | [INCIDENT-RUNBOOK.md](INCIDENT-RUNBOOK.md) |
| wöchentlich | Dependabot-Vorschläge und der Wochenlauf „Lieferkette“ (Trivy); `.trivyignore` auf abgelaufene Ausnahmen prüfen | `.github/dependabot.yml`, `.github/workflows/lieferkette.yml` |
| wöchentlich | `betrieb-protokoll.log` (Auslieferungen, R0, Rücksprung) durchsehen | VPS, Verzeichnis der Anwendung |
| monatlich (automatisch) | Probe-Restore am 3. um 04:15 | [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) |
| monatlich | Ergebnis der Probe lesen (`probe-status.json`); Verwalterkonten und Betreibercodes durchsehen (wer hat Zugang, Zwei-Faktor eingerichtet?) | [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) §4 |
| je Release | Freigabeliste pflegen (aktiv / vorherig / gesperrt mit Grund) | [deploy/FREIGEGEBENE-IMAGES.md](../deploy/FREIGEGEBENE-IMAGES.md) |

**Betriebsfenster und Sperren-Koordination (24/7/365):** Auslieferungen, Wartungseingriffe und manuelle Sicherungsläufe unterliegen keinem pauschalen Uhrzeit-Sperrfenster (die Cron-Zeiten `02:30` und `04:15` sind reguläre Automatiktermine). Nebenläufige Läufe werden ausschließlich über `flock`-Sperren (`lauf.lock`, `widerrufbuch.lock`) koordiniert: Ist eine Sperre belegt, wird der laufende Job abgewartet oder sauber abgebrochen.

### Betriebsregel: frische Betreibersitzung vor Eingriffen (ABN-S2 S2-e)

Vor jedem geplanten Eingriff (Auslieferung, Rückweg, Sperren, Wiederherstellen) meldet sich der Betreiber **zuerst** an und hält die
Sitzung offen: Eine Betreibersitzung gilt höchstens 2 Stunden und endet nach 30 Minuten ohne Nutzung; danach neu anmelden. Eine
Flut falscher Zugangscodes kann eine Neuanmeldung vorübergehend verzögern, eine bestehende Sitzung nicht (Restrisiko:
`docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md`). Die Regel ist organisatorisch, kein technischer Schutz.

## 4. Auslieferung und Rückweg

- **Weg:** nur freigegebene Digests. Von Hand: [BEREITSTELLUNG.md](../BEREITSTELLUNG.md) Schritt 3; automatisiert:
  `deploy/deploy.sh` mit Freigabe in der GitHub-Umgebung `produktion`
  ([DEPLOY-AUTOMATISIERUNG.md](DEPLOY-AUTOMATISIERUNG.md)). Immer zuerst Trockenlauf.
- **Digest-Vorgabe vorläufig ausgesetzt (F14a, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)).**
  Bis zur Umstellung auf reproduzierbare, attestierte Registry-Images wird weiter auf dem VPS gebaut. Jede Auslieferung
  wird mit der Vorlage in [ABLAUF-E8-DEPLOY.md](acc45/ABLAUF-E8-DEPLOY.md) Abschnitt 11 protokolliert (Quellcommit,
  Basisimage, Image-ID, „Registry-Digest: keiner (lokal gebaut)“, Prüfergebnisse, Rückweg). Ein lokal gebautes Bild heißt
  nie „Registry-verifiziert“.
- **Härtung vor der Umschaltung und nach dem Start (F14e):** `deploy/haertung-pruefen.sh config` bzw. `… container`
  gegen `deploy/haertung-soll.json`; `deploy.sh` und `ruecksprung.sh` rufen beides selbst auf (W96: auch im Trockenlauf `config`, nur lesend; weicht der gestartete Container ab, lösen beide selbst R0 aus; `security_opt` exakt, Namensräume nicht `host` oder fremd, keine Geräte). Bei Abweichung keine
  Umschaltung. Alle Skripte laden `compose.yml` und, falls vorhanden, `compose.override.yml` (`compose()` in
  `deploy/freigabe-lib.sh`).
  **Keine Test- oder Debug-Haken im Betrieb (Produktionshärtung):** `haertung-soll.json` führt zusätzlich `umgebung_verboten`
  (u. a. `NODE_OPTIONS`, `VITEST`, `VITEST_*`, `NODE_V8_COVERAGE`, `NODE_TLS_REJECT_UNAUTHORIZED`) und `umgebung_werte`
  (`NODE_ENV` muss `production` sein; im laufenden Container muss die Variable vom Bild gesetzt sein; in der Config-Prüfung gilt auch die Listenform `NODE_ENV` ohne `=` und ohne Wert als Abweichung). Die Prüfung gilt vor der
  Umschaltung (aufgelöste Compose-Konfiguration) wie nach dem Start (Container) und meldet nur Namen, nie Werte. Das Bild und
  `compose.yml` setzen diese Variablen nicht (Test `pruefungen/haertung-produktion-1112.test.js`); wer sie lokal zum Testen braucht,
  setzt sie nur im Prüfprozess, nie in `.env` oder `compose.override.yml`. Fehlen die neuen Felder in einer älteren Sollliste, gilt
  weiter die Namensliste.
- **Vor Deploy prüfen: Offline-Warteschlangen (Stand 181b4fe/ba5f7c5, [WP-18-NACHWEIS.md](acc45/WP-18-NACHWEIS.md) 9.3).**
  Der Inhaber der Offline-Stempel-Warteschlange ändert sich für Konto-Sitzungen mit Funktionsrolle, für alle Sitzungen in
  Betrieben mit rein numerischer Raum-ID und für alte Code-Sitzungen ohne Betriebsnummer. Offline erfasste Stempel mit
  dem alten Inhaber bleiben danach auf dem Gerät liegen (409 `STEMPEL_FREMDE_SITZUNG`). Deshalb: (1) alle Betriebe mit
  Raum-ID `/^\d+$/` auflisten (nur lesend); (2) die Geräte der Betroffenen online bringen, bis keine Stempel ausstehen
  (Warteschlange leeren), oder die Stempel nachtragen; (3) erst dann ausliefern. Empfehlung: leeren lassen.
  **Offen:** Betreiberbestätigung; die Prüfung ist noch nicht gelaufen.
- **Vor und nach Deploy prüfen: zweiter Faktor und Schlüsselepoche (OPT-4/WR-2,
  [OPT-4-WR-2-LUECKEN.md](acc45/OPT-4-WR-2-LUECKEN.md)).**
  (a) `/zustand` (compose: `./zustand:/zustand`) muss existieren, dem Containerbenutzer uid 1000 gehören und
  beschreibbar sein. Sonst antworten Aktivieren eines zweiten Faktors, Neuerzeugen der Wiederherstellungscodes und
  Anmelden mit einem Wiederherstellungscode mit 503 (fail-closed). (b) Nach dem ersten Deploy mit WR-2 gelten alle
  Wiederherstellungscodes ohne Epoche (Altformat v1 und v2 aus der Zeit davor) nicht mehr, bis ihre Inhaber mit dem
  Code aus der App neue erzeugen (Aktion `wiederherstellung-neu`); die Inhaber vorher informieren. (c) Jede neue
  Schlüsselepoche (Vollwiederherstellung, fehlende oder überholte `skbindung`, Verzeichniskopie der Ablage) macht alle
  Wiederherstellungscodes ungültig, ohne Benachrichtigung (Entscheidung E3 offen). (d) Bis zur Freischaltung von WR-3 (`CENTRIC_KONTOWIEDERHERSTELLUNG=1`, nur Zugangscodes) und bis WR-9 (Konten) gibt es keinen
  Rückweg für Inhaber, die Telefon UND Wiederherstellungscodes verlieren. (e) `NODE_ENV` muss in Produktion
  `production` sein (das Docker-Image setzt es); `development` oder `test` schalten die Epochenbindung ab.
  (f) **Nach jeder Wiederherstellung der Ablage (BE-2 A1):** Ein Konto, dessen zweiter Faktor einmal aktiv war, bekommt
  ihn durch keinen Rücksprung „geschenkt“: fehlt er im zurückgespielten Stand, ist die Anmeldung gesperrt (403, gesperrter
  Platzhalter, nie ein zurückgelegtes Geheimnis), und eingelöste Wiederherstellungscodes bleiben verbraucht. Meldet das
  Werkzeug oder der Start gesperrte Faktoren: zuerst eine jüngere Sicherung mit dem Faktor zurückspielen (mit
  `--zustand`); sonst Neueinladung mit neuer Adresse, kein Freischaltweg
  ([ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md](acc45/ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md) §6, BEREITSTELLUNG §5.4).
  (g) **Widerrufbücher zurücklegen = vereinigen, nie ersetzen (BE-3):** Kopie aus der Sicherung der Widerrufbücher
  holen und bei gestopptem Dienst `widerrufbuch-vereinen --zustand /zustand --kopie <Kopie> --daten /data` ausführen;
  bei Hostverlust zusammen mit den Daten `wiederherstellen … --zustand /zustand --widerrufbuch-kopie <Kopie>`. Nie
  eine Datei über `zustand/` kopieren. Meldet `/gesund` `widerrufbuchsicherung` „älterer Stand zurückgelegt“: Dienst
  stoppen, letzte Sicherung der Bücher zurückholen, vereinigen, starten
  ([ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md](acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md) §5, BEREITSTELLUNG §5.4).
  (h) **Abgelöste Passwörter (BE-1 Rest):** Ein nach der Sicherung geändertes Passwort gilt nach keinem Rücksprung
  wieder. Werkzeug (`--zustand`) und Start setzen bei betroffenen Konten `passwort: null` (Ausgabe
  `Passwörter (BE-1): … m Konten … ohne Passwort` bzw. `WARNUNG Konto-Widerrufbuch: m Konto/Konten trugen ein
  abgelöstes Passwort`). Diese Personen kommen weder mit dem alten noch mit dem neuen Passwort hinein; einen
  Rücksetzweg per Mail gibt es noch nicht → Supportfall (Leitung informieren, Vorgang in `betrieb-protokoll.log`).
  Zugleich steigt die Kontoepoche: Kontositzungen, die ein Image mit zurückgebracht hat, gelten für diese Konten nicht
  mehr (auch keine Sitzung eines Kontos ohne Passwort). Heute gibt es keinen produktiven Weg, ein gesetztes Passwort zu
  ändern oder zurückzusetzen; der Mechanismus ist Vorarbeit, und der Supportfall tritt praktisch noch nicht auf.
  Bücher immer vereinigen (g), nie ersetzen, sonst gehen Einträge verloren
  ([ABNAHME-V4-BE1-KONTO-WIDERRUFBUCH.md](acc45/ABNAHME-V4-BE1-KONTO-WIDERRUFBUCH.md) §8).
  (i) **Vier-Augen-Prinzip nach Hostverlust oder Zurückspielen (Variante C, vormals S7/W52):** Regeln, Vormerkung und Protokoll je
  Betrieb stehen im Betrieb selbst (`einstellungen.lohnFreigabeStandard`) und kommen mit derselben Sicherung zurück wie die
  Abschlüsse (und deren festgeschriebene `regel`) — es gibt nichts im Zustand nachzuschreiben. `CENTRIC_LOHN_FREIGABE_STANDARD_AB`
  wird nicht mehr gebraucht. Nach dem Start mit `betrieb-protokoll.log` abgleichen (Einträge „Vier-Augen-Prinzip …“ nach dem
  Sicherungsstand): Eine Aktivierung **nach** dem Sicherungsstand fehlt. Mit der beim Aktivieren ausgestellten **Quittung** stellt der
  Betreiber sie wieder her: `POST /api/lohnfreigabe-standard { mandantId, wiederherstellen: <quittung> }` (Betreiber, zweiter Faktor,
  frisch; die Leitungen bekommen eine Mitteilung in der App; die Wiederherstellung stellt nur Schutz wieder her). Einführen und
  Zurücknehmen durch den Betreiber gibt es nicht mehr (409 `STANDARD_KUNDENWEG`). Unechte oder fremde Quittung 409 `STANDARD_QUITTUNG`;
  eine danach sofort beendete oder zurückgenommene Aktivierung kommt nicht wieder (409 `STANDARD_ZURUECKGENOMMEN`, Widerrufbuch im
  Zustand). Ohne Quittung
  nur neu ankündigen (mindestens ein Monat Vorankündigung, nie rückwirkend). Einzelrechte „Lohnfreigabe“: nach dem
  Sicherungsstand **entzogene** bleiben entzogen (Widerrufbuch); danach **erteilte** fehlen und vergibt die Leitung neu.
- **R0 (Standard bei Fehlern):** `./abschalten.sh` — Dienst kontrolliert anhalten. Lieber kein Dienst als ein
  unsicheres Bild.
- **Rücksprung:** `./ruecksprung.sh` nur auf den Eintrag `vorherig` der Freigabeliste, nie auf ein gesperrtes Bild,
  nie auf ein Kennzeichen. `deploy.sh --bei-fehler=ruecksprung` nur, wenn das neue Bild noch nichts geschrieben hat.
  Beide Skripte prüfen vor jeder Handlung den **Rücksprungschutz** (Stand 15.12.2026, auch bei Aufruf von Hand und im
  Trockenlauf): Ein Abbild ohne den P0-Schutz des Widerrufstands wird nur bei sauberem, eindeutig lesbarem Zustand
  gestartet; zusätzlich gilt die fest eingebaute Sperre (nächster Punkt).
- **Nach jeder Auslieferung:** Freigabeliste nachziehen (`aktiv`, `vorherig`; das Verlassene ggf. `gesperrt` mit
  Grund), Smoke und Alarmruhe abwarten. `deploy.sh` schließt mit einem Hinweis zum bisherigen Abbild: „→ vorherig“ steht nur
  da, wenn es den Rücksprungschutz trägt; sonst lautet der Hinweis, es auf `gesperrt` zu setzen. Diesem Hinweis wird gefolgt;
  ein Abbild ohne Rücksprungschutz wird nie `vorherig`.
- **Rückweg und neue Löschbuch-Arten (13.12.2026):** Das Löschbuch wird auch ohne `CENTRIC_LOESCHBUCH` fortgeschrieben. Nach dem ersten Eintrag der Art `rueckmeldung` (gelöschte Pilot-Rückmeldung) oder `planhistorie` (gelöschter historischer Plan) liest ein Stand ohne diese Art das Buch als beschädigt. Ein Rückweg auf einen solchen Stand ist vorher zu prüfen; ohne eingerichteten Pilotbetrieb und bei gesperrtem Historien-Import entstehen diese Einträge nicht.
- **Rückweg und Löschbuch (W203, Opus-Vermerk):** Nach der ersten Raumlöschung mit einem Stand ab W203 (Löschbuch-Art `raum`) liest der Rückweg-Stand `5a1dca7b` das Löschbuch (`CENTRIC_ZUSTAND/loeschungen.json`) als beschädigt, weil er die Art `raum` nicht kennt. Ohne Schalter `CENTRIC_LOESCHBUCH` sperrt er dadurch keinen Raum. Alle weiteren Löscheinträge (Personen, Löschläufe, Konten) laufen dann aber nur als Nachtrag (`/gesund`: „Nachtrag offen“), bis wieder vorwärts ausgeliefert wird. **Empfehlung:** keine Raumlöschung, solange kein sicherer Vorwärtsstand feststeht.

- **Regel: Kein Abbild-Rückweg auf ein Abbild ohne Rücksprungschutz nach dem ersten relevanten Schreibvorgang (Stand 15.12.2026).**
  Ein Rückweg, der nur das Image zurückstellt, hebt den Schutz des Widerrufstands auf: Ein Abbild vor dem Rücksprungschutz kennt
  weder die Sperre (`zustand/widerrufstand-sperre.json`, Vermerk in der Ablage) noch den Höchststand
  (`zustand/widerrufstand-hoechststand.json`, Ablage `widerrufbuch:hoechststand`) noch die Ruhe von Zugängen (Personenfeld
  `zugangRuht`). Zugänge, die der neuere Stand nur wegen der Sperre oder der Ruhe geschlossen hielt (u. a. die Leitungen),
  würden dort nicht mehr als geschlossen behandelt.
  - **Was die Auslieferung prüft (Code in `deploy.sh` und `ruecksprung.sh`):** Beide Skripte prüfen vor jeder Handlung am Bestand
    (vor Verzeichnissen, Anhalten, Sicherung und `.env`), auch mit `--trocken` und `--bei-fehler=ruecksprung`:
    1. **Eingebaute Sperre:** Abbilder vor dem Rücksprungschutz, die in `ruecksprung.sh` fest eingetragen sind, sind als
       Rücksprungziel gesperrt, unabhängig von Freigabeliste, Spuren und Zustand (Bild-ID, Commit der Listenzeile, Revisions-Label).
       `deploy.sh` fragt sie über `ruecksprung.sh --pruefen=vorab|ausliefern` ab. Die Tabelle steht nur in `ruecksprung.sh`.
    2. **Rücksprungsperre:** `data/` und `zustand/` werden nur lesend untersucht (Pfade `CENTRIC_DATEN_PFAD` und `CENTRIC_ZUSTAND_PFAD`,
       Vorgabe `data/` und `zustand/` neben `compose.yml`). Trägt das Ziel kein `widerrufstand.mjs` und kein `widerrufstand-tor.mjs`
       im Abbild **und** trifft eines der folgenden zu, wird verweigert (Exit 3, nichts geändert; Protokollzeile `verweigert:
       rücksprungsperre` bei `ruecksprung.sh`, bei `deploy.sh` `abgebrochen`; im Trockenlauf keine): Sperrdatei, Sperr-Referenzbücher,
       Höchststand-Spiegel, Widerrufprotokoll (auch das isolierte) im Zustand; Höchststand oder Sperrvermerk in der Ablage;
       `personsperre`/`personfrei` in `konto-widerrufe.json` oder `zugang-widerrufe.json`; eine Person mit `zugangRuht` irgendwo in `data/`.
       **Ebenso, wenn der Zustand nicht eindeutig ist** (fail-closed): `data/` oder `zustand/` fehlt oder ist nicht lesbar, `data/` ist leer,
       eine Datei darin ist nicht lesbar, ein symbolischer Link liegt unterhalb von `data/`, die Schlüsselepoche ist beschädigt oder fehlt
       trotz Bindung in der Ablage, `find` oder `grep` scheitern, oder die Schutzprobe ist nicht möglich. Eine fehlende Epoche **ohne**
       Bindung und ein leeres `zustand/` bei vorhandener Ablage ohne Bindung gelten als unbedenklich. In Meldung und Protokoll stehen nur
       feste Wörter, nie Dateinamen oder Inhalte.
    3. **Ein Abbild mit P0-Schutz wird nie aufgehalten**: jede reguläre Erstinstallation, Wiederherstellung auf einem neuen Host
       (leeres `zustand/`, wiederhergestelltes `data/`, auch vor `widerrufstand-freigeben`) und jeder Folgestand prüft den Widerrufstand
       selbst. Ein Abbild vor dem Rücksprungschutz wird dagegen auch bei leerem `data/` nicht ausgeliefert.
    4. **Schutzprobe:** `docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges
       --entrypoint test <Repo>@<Digest> -f /app/server/lib/widerrufstand.mjs -a -f /app/server/lib/widerrufstand-tor.mjs` (kein Volume;
       Exit 0 = Schutz, Exit 1 = Datei fehlt). Ist der Probelauf technisch nicht möglich (anderer Exit), folgt ein Rückfall ohne Ausführung
       im Abbild (`docker create`, `docker cp` der beiden Module, Behälter nie gestartet und wieder entfernt). Scheitert auch das, meldet
       die Prüfung „nicht feststellbar“; das gilt wie „nicht geschützt“. Der Trockenlauf prüft am lokal vorhandenen Abbild; liegt es nicht
       vor und bestehen Spuren, endet er mit der Aufforderung, das Abbild bewusst per Digest zu holen. Die Schutzprobe läuft nur, wenn eine
       Spur oder Unklarheit besteht.
    5. **Neustart des bisherigen Stands vor dem Wechsel** (die Auslieferung scheitert vor dem Umschalten): kein Rücksprung. Er wird nur
       nach der Prüfung auf Spuren und Zustand (Nr. 2) erlaubt, ohne eingebaute Namenssperre; bei Spuren oder unklarem Zustand und
       ohne Schutz gilt R0.
    6. **Fehler nach dem Umschalten** (das neue Bild lief und hat geschrieben): `--bei-fehler=ruecksprung` verweigert bei Spuren
       ein Abbild ohne Rücksprungschutz; es gilt R0 oder der Datenrückweg unten.
  - **Sperrliste (zusätzliche Betriebsregel):** Die Freigabeliste `FREIGEGEBENE-IMAGES.md` auf dem VPS neben `compose.yml` führt Abbilder
    vor dem Rücksprungschutz auf `gesperrt`; `digest-pruefen.sh`, `deploy.sh` und `ruecksprung.sh` lesen sie bei jedem Aufruf neu und lehnen
    ein gesperrtes Abbild ab (Exit 3). Format genau das der Tabelle (`Digest | Commit | Datum | Abnahmebericht | Status | Grund`): die
    Zelle **Status** wird `gesperrt`, die Zelle **Grund** wird gefüllt (Pflicht, ohne `|`); bei lokal gebauten Abbildern steht in der
    Zelle Digest die Bild-ID (bei `gesperrt` auch ein Präfix von mindestens 8 Hex-Zeichen). Einträge werden nie gelöscht. Keine Zeile
    `aktiv` oder `vorherig` darf denselben Digest oder Commit tragen (die Liste ist sonst fehlerhaft). Kontrolle je Abbild, nichts wird
    verändert: `./digest-pruefen.sh sha256:<alt>` und `./deploy.sh sha256:<alt> --trocken` enden mit Exit 3; `./ruecksprung.sh --trocken`
    findet kein Ziel. Die Auslieferung über das Tor (`vps-deploy.sh`) verlangt ein **nicht gesperrtes Rückwegbild** und prüft Commit und
    Bild-ID des Ziels gegen dieselbe Liste: Der Eintrag für das **laufende** Abbild wird daher unmittelbar **nach** der erfolgreichen
    Auslieferung des Kandidaten gesetzt, Einträge für nicht laufende Abbilder jederzeit. Die Liste im Repository ist nicht die Liste auf
    dem VPS; sie wird als Kopie neben `compose.yml` eingespielt.
  - **Wege, die kein Skript dieses Verzeichnisses durchlaufen** (Handweg nach BEREITSTELLUNG.md, Zurücksetzen von `IMAGE_DIGEST` oder
    der Bildzeile in `.env` bzw. `compose.override.yml`, Zurückspielen von Rückwegsätzen `.env.vor-*` und `compose.override.yml.vor-*`,
    eigene Auslieferungsskripte): Betriebsregel. Vor dem Start eines Abbilds auf diesen Wegen muss
    `./ruecksprung.sh --pruefen=ausliefern sha256:<Digest>` mit Exit 0 enden (nur lesend); ein Rückwegsatz wird nicht ohne diese Prüfung
    des Abbilds zurückgespielt. Wo ein Auslieferungsskript außerhalb des Repositorys einen automatischen Rückweg enthält, ruft es diese
    Prüfung auf oder verzichtet auf den Rückweg (R0). Technisch erzwungen wird die Prüfung nur in `deploy.sh` und `ruecksprung.sh`.
  - **Es gibt keinen Notausstieg** in `ruecksprung.sh` und `deploy.sh` (keine Umgebungsvariable, kein Schalter). Meldet die Prüfung
    „nicht lesbar“, ist die Ursache zu beheben (Aufruf als der Benutzer, der auch `deploy.sh` ausführt; Rechte von `data/` und `zustand/`;
    richtige Pfade), nicht die Prüfung.
  - **Stattdessen: Datenrückweg auf dem neueren Stand (Kandidat).** Das Abbild bleibt, die Daten gehen zurück:
    `wiederherstellen … --widerrufstand <Marke>` (RESTORE-ANLEITUNG.md §3a/§3b); der Server startet gesperrt, danach bei
    gestopptem Dienst `widerrufstand-freigeben` mit der jüngsten Kopie außer Haus (§5.2a unten). `zustand/` nie zurücktauschen.
  - **Bei nicht behebbarem Defekt des neueren Stands: R0** (`./abschalten.sh`), also kein Dienst, statt eines Abbilds ohne Rücksprungschutz.
    Lieber kein Dienst als ein unsicheres Bild.
  - **Ausgeschlossen: die Notfallregel „Zugänge im alten Abbild sperren“.** Sie schriebe dauerhafte Widerrufe in die Bücher
    (`zugang-widerrufe.json`, `konto-widerrufe.json`) und wäre damit eine irreversible Massenwiderrufung; die Betreiberentscheidung
    vom 15.12.2026 untersagt das als Ersatz für eine vorübergehende Sicherheitssperre.
  - Was weiter gilt: Die Widerrufe aus den Büchern in `zustand/` gelten auch im älteren Stand, solange `zustand/` bleibt; wird
    `zustand/` mit zurückgetauscht, sind alle Widerrufe aufgehoben, ohne Hinweis. Kalender-Feeds und Einladungen stehen nur in
    `data/`, nicht in den Büchern: Nach einem Zurücktauschen von `data/` können sie wieder offen sein und sind nachzuführen. Die
    Hinweise zu Löschbuch-Arten und Erstanmeldefrist (oben und §5.1a) betreffen Rückwege, die zulässig sind, etwa auf einen Stand mit
    Rücksprungschutz oder solange der neuere Stand nichts hinterlassen hat. Geht es später wieder vorwärts, meldet der Server auf Daten
    ohne Höchststand `ALARM Widerrufstand: Höchststand fehlt in der Ablage` (Hinweis, keine Sperre); dann `widerrufstand` prüfen
    (§5.2a). Auf einem **neuen Host** braucht `widerrufstand-freigeben` zusätzlich `--ohne-hoechststand`, wenn der Höchststand in
    Ablage und Zustand fehlt.
  - Lokal mit Attrappen und synthetischen Daten geprüft (`pruefungen/ruecksprungsperre.test.js`, `pruefungen/deploy-automatik.test.js`);
    auf dem Produktionshost nicht ausgeführt. Die Prüfung erkennt Spuren in `data/` und `zustand/`. Betriebsregel: Beide Verzeichnisse
    werden nicht von Hand verändert; Änderungen laufen über die dokumentierten Werkzeuge dieses Handbuchs.
  - **Löschschalter bei der lokalen Auslieferung (`werkzeug/ausliefern/`, Vorprüfung `ausliefern.sh vorpruefen`).** Die Rückwegbedingung
    verlangt, dass die Schalter der Liste des Generators (`CENTRIC_LOESCHWEG_KONTROLLIERT`, `CENTRIC_LOESCHBUCH`, gegebenenfalls
    `CENTRIC_PLAN_NACHTRAG`) vor dem Wechsel aus sind, weil ein Abbild, das die Löschbuch-Arten oder die Sperrmenge `ohne` nicht kennt,
    das Buch als beschädigt liest. Für die **zwei Löschschalter** entfällt die Pflicht nur bei **vollständigem Kompatibilitätsnachweis**:
    die Vorprüfung startet an VOR und NEU je einen Wegwerf-Container (`docker run` ohne Netz, schreibgeschützt, ohne Rechte, Uid 1000, nur
    `zustand/` lesend) und verlangt alles zugleich: beide Abbilder kennen den Schalter; VOR schreibt ein Probebuch mit allen seinen Arten und
    der Sperrmenge, NEU liest es, und umgekehrt (NEU schreibt, VOR liest: der Rückweg); beide Abbilder lesen das echte Löschbuch der
    Ablage. Jede Abweichung, jeder Fehler und jede nicht auswertbare Antwort heißt: kein Nachweis, die Schalter bleiben Bedingung wie
    bisher. Der Nachweis gilt nie für `CENTRIC_PLAN_NACHTRAG` und nie für andere Schalter. Er sagt nur etwas über die Löschbuch-Daten;
    die Verträglichkeit anderer Daten bleibt Sache der Prüfung des Rückwegabbilds (R0 nach dem Start von NEU ändert sich nicht).
    Die Vorprüfung ist **ein Bericht** über alle Voraussetzungen (Rückwegbedingung, Härtung NEU und VOR gegen den Ist-Stand der `.env`
    mit den Namen unbekannter Einträge, Schalter, Marken, Rücksprungschutz, Platz, Cron, Sperre): sie endet nicht beim ersten Fehler,
    nennt am Ende alle Mängel und die Schalter, die aus sein müssten, samt Grund, und ändert nichts. Die Sicherung, die
    Wiederherstellungsprobe, der Rücksprungschutz (R0) und der Schutz von `data/` und `zustand/` bleiben unverändert.

## 5. Schlüssel und Codes (ohne Geheimnisse)

| Was | Wo verwahrt | Wechsel / Entzug |
|---|---|---|
| `CENTRIC_PFEFFER` | `.env` (Modus 600) **und** Passwortmanager | nie ändern — alle Codes, Konten-Prüfsummen und Zwei-Faktor-Geheimnisse hängen daran |
| restic-Passwort, Zugang zum Speicherziel | Passwortmanager, Dateien mit Modus 600 auf dem VPS | [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md) §2 |
| Verwalterschlüssel (`/einrichten`) | je Person, nur bei ihr | einzeln sperren (`DELETE /einrichten/verwalter`, mit Code); Zwei-Faktor einrichten. Neu ausgestellte Verwalterschlüssel gelten 90 Tage (W55, Betreiberentscheidung 04.12.2026 Nr. 5; auch wenn `tage` mehr verlangt), bereits ausgestellte behalten ihr gespeichertes Ablaufdatum. Ab 21 Tagen vor Ablauf des am längsten gültigen aktiven Schlüssels: Hinweis in der Betreiberkonsole (Selbststarts), unter den Warnungen von `GET /einrichten/umgebung`, in `/gesund` (Prüfung `verwalter`, nur Warnung) und in `deploy/betreiber/zugaenge-kontrolle.mjs` (zweite Zeile). Rechtzeitig neu ausstellen (docs/BETREIBER-ZUGAENGE-ERNEUERN.md) |
| `CENTRIC_ADMIN` | nur vorübergehend in der `.env` | nach dem ersten Verwalterkonto entfernen |
| Betreibercodes, Zugangscodes | erscheinen genau einmal bei der Anlage | zurückziehen in der Konsole bzw. per Leitung; Sitzungen enden mit |
| Zwei-Faktor-Wiederherstellungscodes | offline bei der Person | jeder gilt einmal; der Server zeigt sie je Einrichtung genau einmal, die Oberfläche bietet dabei zusätzlich Textdatei und „Alle kopieren“ an (bewusste Lockerung, siehe SICHERHEIT.md „Zweiter Faktor: Anzeige und Sicherung“) |
| Sicherungsschlüssel der Leitung (Vollausgabe) | bei der Leitung | Widerruf über die vollständige Kennung; endet endgültig (Widerrufsvermerk `skw:`, kein Wiederaufleben), wenn die Person, die ihn angelegt hat, gesperrt wird, ausscheidet, herabgestuft wird, ihr Passwort ändert oder die Kontosicherheit zurückgesetzt wird (SI-P1; das Skript sieht 401 mit Grund, bei `curl -f` einen Fehlercode). Standard 90 Tage, höchstens 180 (Datensicherung; seit 15.12.2026, früher angelegte behalten ihren Ablauf bis höchstens ein Jahr nach Anlage); höchstens fünf aktive je Betrieb. Erneuerung ohne Unterbrechung und Vorwarnstufen: BEREITSTELLUNG 5.3 („Laufzeit, Vorwarnung und Erneuerung“) Schlüssel aus der Zeit davor tragen keinen Ersteller und gelten nicht mehr: neu anlegen. Umfang und Zweck (BEREITSTELLUNG 5.3): ohne Angabe `umfang: "betrieb"` ohne Personaldaten; `umfang: "personal"` nur mit Exportrecht, Zweck und frischem Code aus der App, Laufzeit je Zweck (Lohnabrechnung 90, Anbieterwechsel 14, Einzelfall 7 Tage), bei einmaligen Zwecken Mitteilung an die Beschäftigten. Skripte prüfen in der Ausgabe `personaldaten` |
| SSH-Schlüssel der Auslieferung, Alarm-Webhook | GitHub-Umgebung bzw. `.env` | [DEPLOY-AUTOMATISIERUNG.md](DEPLOY-AUTOMATISIERUNG.md) §3 |

Der Verlust eines Codes ist kein Notfall: zurückziehen, neu anlegen. Der Verlust des Pfeffers ist einer:
ohne ihn ist keine Sicherung mehr gegenprüfbar und kein Code mehr gültig.

### 5.1 Konto-Faktor: Gerät und Wiederherstellungscodes verloren (Entscheidung 4, Option A)

Wann: Ein **Konto** (Anmeldung mit Adresse und Passwort) hat den zweiten Faktor eingerichtet, die Person hat aber das
Gerät **und** alle Wiederherstellungscodes verloren. Gilt auch, wenn der Faktor nach einer Wiederherstellung fehlt und
die Anmeldung „ruecksprung“ meldet (gesperrter Platzhalter, BE-2 A1). Zugangscodes haben den Verlustweg in der
Anwendung (WR-3); für ein Konto ohne eingerichteten Faktor gilt der Ersteinrichtungscode (Leitung bzw.
`werkzeug/ersteinrichtungscode-neu.mjs`).

Das Werkzeug setzt **nicht** auf „kein Faktor“ zurück: Ein einmal aktiver Kontofaktor bleibt Pflicht
(Konto-Widerrufbuch, unverändert). Es schreibt einen **neuen aktiven Faktor**, markiert „übergeben“: Mit ihm gibt es
keine Sitzung, nur den Gerätewechsel. Erst der Wechsel erzeugt ein Geheimnis, das nur die Person kennt.

1. **Identität prüfen** — persönlich mit amtlichem Lichtbildausweis oder per Rückruf über die beim Betrieb
   hinterlegte Telefonnummer, nie allein per Mail. Bei einer Person mit Leitungsrolle zusätzlich Rücksprache mit einer
   zweiten Leitung oder dem Vertragspartner des Betriebs. Bei Zweifel: abbrechen. Vorgang mit Datum, Prüfweg und
   Prüfendem außerhalb der Anwendung festhalten (keine Codes).
2. **Server stoppen** und das Werkzeug aufrufen (nur mit Serverzugang; ohne `--ja` geschieht nichts):

       docker compose -f deploy/compose.yml stop centric-dp-web
       CENTRIC_DATEN=/pfad/zu/data CENTRIC_ZUSTAND=/pfad/zu/zustand \
         node --env-file=/opt/apps/centric-dienstplanung/.env \
         werkzeug/kontofaktor-uebergeben.mjs --email adresse@example.org --ja
       docker compose -f deploy/compose.yml start centric-dp-web

   Den Pfeffer nie in die Befehlszeile schreiben (Shell-History, Prozessliste): `--env-file` liest ihn aus der `.env`,
   ohne sie als Shellcode auszuführen (die `.env` nie mit `source` bzw. `.` laden). Voraussetzungen:
   - Node ≥ 20.6 (`--env-file`; das Bild bringt Node 22 mit).
   - Das Präfix `CENTRIC_DATEN=…` ist Pflicht (bei `kontofaktor-uebergeben` auch `CENTRIC_ZUSTAND=…`): Vorangestellte
     Werte gelten vor denen der `.env`, und die `.env` nennt die Pfade im Container, nicht die auf dem Host.
   - Der Pfeffer steht in der `.env` ohne `$` und ohne Leerzeichen und ist einheitlich gequotet (alle Werte gleich, z. B.
     ohne Anführungszeichen): Docker Compose und `--env-file` lesen Anführungszeichen und `$` sonst verschieden.

   Das gilt für alle Werkzeuge, die den Pfeffer brauchen (`kontofaktor-uebergeben`, `ersteinrichtungscode-neu`,
   `testbetrieb-anlegen`, `betreiber-2fa-zuruecksetzen`). Jedes prüft den Pfeffer vor dem ersten Schreiben gegen die
   vorhandenen zweiten Faktoren; passt er nicht, bricht es mit „Pfeffer passt nicht zum Betrieb“ ab und schreibt nichts.
   Gibt es noch keinen Faktor, sagt das Werkzeug, dass es den Pfeffer nicht gegenprüfen konnte.

   Wirkung: alle Sitzungen des Kontos enden, die Epoche steigt, der alte Faktor samt Codes gilt nicht mehr. Geheimnis
   und zehn Wiederherstellungscodes stehen **einmal** auf dem Terminal, nicht in einer Datei und nicht im Protokoll.
   Im Protokoll steht eine Zeile `Konto-Faktor · offline übergeben (Werkzeug)` (Art `anmelden-konto`) ohne Geheimnis
   und ohne Adresse.
3. **Persönlich übergeben:** Geheimnis (bzw. die `otpauth`-Adresse als QR-Code auf einem Gerät des Betreibers, nicht
   gespeichert) direkt in die App der Person eintragen lassen. Nichts mailen, nichts fotografieren, das Terminal danach
   leeren. Die Codes von hier verlieren mit dem Wechsel ihre Gültigkeit.
4. **Gerätewechsel erzwingen:** Die Person meldet sich an; der Server antwortet `zweifaktor: "wechseln"`, die
   Anmeldeseite öffnet „Gerät für den zweiten Faktor wechseln“. Mit dem nächsten Code aus der App beginnen, in der App
   einen neuen Eintrag anlegen, mit dessen erstem Code bestätigen. Danach gelten nur das neue Geheimnis und die neuen
   Wiederherstellungscodes; die Person meldet sich normal an.
5. Hat die Person den Wechsel nicht innerhalb eines Tages abgeschlossen, nachfragen. Bis dahin gibt es keine Sitzung.

Restrisiko nach einer Wiederherstellung: siehe [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) §3 (Gerätewechsel seit der
Sicherung werden zurückgenommen; eine Übergabe seit der Sicherung ebenso — dann wiederholen).

### 5.1a Beendeten Zugang neu erteilen (`server/werkzeug/zugang-neu-erteilen.mjs`)

Wofür: Ein früherer Zugang ist beendet (etwa nach einem versehentlich wirksamen Austritt, den der Betrieb schon
zurückgenommen hat, oder nach einer Rücksicherung) und niemand in der Anwendung kann ihn neu vergeben: ein **Leitungscode** (`--art code`) oder die Zuordnung eines
**bestätigten E-Mail-Kontos** (`--art konto`). Nichts Altes wird belebt; es entsteht Neues mit neu eingerichtetem
zweiten Faktor, im früheren Umfang (Rolle, Einheit, Person, Betrieb).

**Austritt, Status und Neuerteilung sind getrennt (Betreiberentscheidung 15.12.2026 Nr. 10).** Das Werkzeug erteilt nur
für eine Person, die laut Personalliste **und** laut Widerrufbuch (§5.2a) im Betrieb gilt. Es hebt nie einen eingetragenen
Austritt auf (Austrittsdatum, Status „ausgeschieden“/„ausgetreten“, Anonymisierung, Austritt im Widerrufbuch) und setzt
auch keinen Status („deaktiviert“) zurück; eine ausgeschiedene Person wird durch bloße Neuerteilung nicht wieder aktiv.
Das gilt für `--art code` wie `--art konto`, für `entsperren`, für Betriebe mit und ohne E-Mail-Konten und über jeden
Kontaktweg (auch `kontakt:…`): Weder Zustimmung noch Rückruf noch `--sperre-uebergehen` ändern daran etwas. Die Vorschau
nennt dann den Grund, und es geschieht nichts. Eine **Wiedereinstellung** ist eine eigene Handlung des Betriebs im
Programm (Datensatz berichtigen, oder Wiedereintritt: Leitung oder Kundenrolle, mit Protokoll; die alten Zugänge enden dabei, die Rolle
beginnt neu als Mitarbeitende). Das Werkzeug stellt nicht wieder ein. Erst danach, wenn die Person wieder gilt, ist
eine Neuerteilung möglich. Der Schalter `--austritt-aufheben` ist entfallen und wird abgewiesen.

Offen (Betreiberfrage, nicht umgesetzt): Ist die einzige Leitung eines Betriebs ausgetreten, kann niemand im Betrieb sie
wieder eintragen; das Werkzeug bietet keinen Weg mehr, und es gibt keine Wiedereinstellung durch den Betreiber. Das ist
bis zu einer ausdrücklichen Entscheidung über eine eigene, autorisierte und protokollierte Handlung so gewollt.

**Zustimmung zuerst klären.** Sie kommt von einer berechtigten Vertretung des Kunden und wird **ausschließlich** über
einen der Wege eingeholt, die die Vorschau nennt. Jeder davon bestand mindestens sieben Tage vor der Anfrage:

- `rueckruf:…` — hinterlegter, bestätigter Rückrufweg: die Nummer aus den Vertragsunterlagen anrufen, nie eine Nummer
  aus der Anfrage. Die angerufene Person darf nicht die betroffene sein.
- `leitung:…` — an die genannte Adresse einer anderen Leitung schreiben (neue Nachricht, nicht auf die Anfrage
  antworten) und die Antwort von genau dieser Adresse abwarten.
- `eigen:…` — nur Betriebe mit einer Leitung: die frühere bestätigte Adresse der Person, ebenso.
- `kontakt:…` — vorab vermerkter Kundenkontakt (auch für Betriebe nur mit Zugangscodes): die in der genannten
  Vertragsunterlage stehende Nummer anrufen und prüfen, dass die angerufene Person den Betrieb vertreten darf. Die
  Ausführung verlangt zusätzlich `--rueckruf-am` und `--nachweis` (Fundstelle der Dokumentation). Ein früherer
  Zugangscode oder neu genannte Kontaktdaten sind nie ein Nachweis.

**Kundenkontakt vorab vermerken** (Server gestoppt), für jeden Betrieb ohne Leitung mit E-Mail-Konto – sobald der
Vertrag vorliegt, nicht erst im Störungsfall. Vermerkt wird nur die Fundstelle, keine Namen und Nummern. Der Vermerk
zählt ausschließlich für Anfragen, die mindestens sieben Tage später liegen; ohne ihn (und ohne anderen Weg) wird nicht
erteilt. Das Vorgangsbuch liegt in `CENTRIC_ZUSTAND` und geht beim Serverwechsel mit; geht es verloren, sind die
Vermerke neu anzulegen (mit neuer Wartezeit).

```bash
docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs kontakt-hinterlegen \
  --raum … --betrieb <Betriebskennung> --bezug <Fundstelle, ohne Namen>
# zurücknehmen: kontakt-widerrufen --raum … --betrieb … --kontakt kontakt:K-…
```

Nennt die Vorschau keinen Weg, ist die Identität unklar oder bleibt die Antwort aus: **nichts erteilen.** Eine Anfrage
über eine neu angegebene Adresse allein genügt nie. Anfrage, Rückfrage und Antwort außerhalb der Anwendung unter dem
Aktenzeichen ablegen (Datum, Weg, wer zugestimmt hat, wer geprüft hat).

**Ablauf** (Server gestoppt; das Werkzeug verweigert sonst). Nötig sind der Betreiberzugangscode **und** ein frischer
Code seines zweiten Faktors; beide werden abgefragt, nie als Argument angegeben.

```bash
docker compose stop centric-dp-web
docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs vorschau \
  --raum t-… --betrieb <Betriebskennung> --person <Personenkennung> --art code --anfrage-am JJJJ-MM-TT
# Zustimmung einholen, dann dieselben Angaben mit:
docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs ausfuehren … \
  --kanal <aus der Vorschau> --zustimmung-am JJJJ-MM-TT --aktenzeichen <ohne Namen> --bestaetigung <Abdruck>
docker compose start centric-dp-web
```

- Vor Vorschau und Ausführung wendet das Werkzeug den Widerrufstand (§5.2a) auf den genannten Raum an. Das schränkt nur
  ein und kann Zugänge ruhen lassen oder beenden; die Ausgabe nennt es dann. Lässt er sich nicht anwenden, wird nichts
  erteilt oder entsperrt: Ursache beheben, dann erneut.
- `--art konto` braucht `--email` (bestehendes, aktives Konto mit bestätigter Adresse). Ein Konto mit einer Rolle in
  einem anderen Raum wird nie zugeordnet; dann ein eigenes Konto für diesen Betrieb.
- Gilt die Person nicht (Austritt, Status, Anonymisierung) oder steht für sie ein Austritt im Widerrufbuch, wird nichts
  erteilt (siehe oben). Das Widerrufbuch entscheidet auch dann, wenn die Ablage (etwa nach einer Rücksicherung) den
  Austritt nicht mehr trägt: Die Vorschau nennt den „eingetragenen Austritt“. Ein erst künftiger Austritt steht der
  Neuerteilung nicht entgegen und bleibt unberührt.
- `--sperre-uebergehen`: Ein Zugang, den nicht die Rückkehr der Person beendet hat (bewusst gesperrt, Betrieb entfernt, oder nach einer
  Rücksicherung ohne erkennbaren Grund), wird sonst nicht neu erteilt. Nur setzen, wenn der Betrieb den Grund der
  Sperre geklärt hat; die Entscheidung steht im Vorgangsbuch und im Protokoll.
- Ändert sich der Stand nach der Vorschau, wird abgewiesen: Vorschau wiederholen. Ein abgeschlossenes Aktenzeichen
  gilt nie wieder; nach einem Abbruch dasselbe Aktenzeichen erneut verwenden.
- Der Betreiberfaktor darf auch ein Wiederherstellungscode sein (er ist danach verbraucht).
- Jeder neue **Leitungscode** (auch außerhalb dieses Werkzeugs) muss binnen **72 Stunden** erstmals benutzt werden;
  danach wird neu erteilt. Die Laufzeit eines benutzten Zugangs bleibt unberührt. Für Abbilder vor der Erstanmeldefrist siehe
  „Vor einem Abbild-Rückweg“ unten. Verfristet der erste Code eines noch leeren neuen Betriebs, wird der Betrieb unter neuer
  Raumkennung angelegt (der Kundenraum bleibt für neue Codes gesperrt).
- Neue Codes und Geheimnisse erscheinen **einmal** auf dem Terminal. Nicht speichern, nicht mailen; persönlich oder
  über den geprüften Weg übergeben. Ging die Ausgabe verloren: ein neuer Code wird mit neuem Vorgang erteilt. Dabei
  sperrt das Werkzeug frühere ungenutzte Codes, die es selbst ausgestellt hat, und die verfristeten, nie benutzten Codes
  **dieser Person**. Andere verfristete Codes bleiben ungesperrt stehen. Bei Konten `ersteinrichtungscode-neu` bzw.
  `kontofaktor-uebergeben` (5.1).
- Der Vermerk „erstmals benutzt“ wird nach der Anmeldung geschrieben; scheitert das Schreiben, meldet die Anmeldung
  nichts. Ohne eingerichteten zweiten Faktor kann ein benutzter Code dann doch verfristen (Abweisung „Die Frist für die
  erste Anmeldung ist abgelaufen“): neu erteilen. Die Frist wird vor den Schritten zum zweiten Faktor geprüft – die
  Einrichtung nicht erst kurz vor Ablauf beginnen.
- Nachweis: `CENTRIC_ZUSTAND/betreiber-wiedererteilungen.jsonl` (verkettet, ohne Namen, Adressen und Codes; nie
  zurückspielen) und eine Protokollzeile. Die Verkettung erkennt Änderungen, **aber keine Kürzung am Ende und keine
  ältere Kopie**. Wurde `zustand/` doch aus einem älteren Stand zurückgeholt: alle seither mit `kontakt-widerrufen`
  zurückgenommenen Kontakte erneut widerrufen und seither benutzte Aktenzeichen nicht wieder verwenden.

**Vor einem Abbild-Rückweg auf ein Abbild vor der Erstanmeldefrist** (nach dem ersten Schreiben des neueren Stands ist ein
Abbild-Rückweg durch die Rücksprungsperre ausgeschlossen, §4, und kommt nur noch davor in Frage): Dort besteht die Frist nicht;
die nie benutzten Leitungscodes werden deshalb vorher aufgelistet und verfristete gesperrt. Solange das neue Abbild läuft,
unmittelbar vor dem Rückweg auflisten (liest nur; gezeigt werden Kennung, Raum, Betrieb, Person und Frist, nie ein Code):

```bash
docker compose run --rm --no-deps centric-dp-web node --input-type=module -e '
import { getStore } from "./server/lib/ablage.mjs";
import { alleKontenStreng } from "./server/lib/konten.mjs";
import { erstanmeldefristVersaeumt } from "./server/lib/codes.mjs";
const alle = await alleKontenStreng(getStore({ name: "centric", consistency: "strong" }));
for (const [s, e] of Object.entries(alle)) {
  if (!e || e.gesperrt || e.ersetztDurch || !e.erstanmeldungBis || e.angemeldetAm || e.zweiterFaktor === true) continue;
  console.log(erstanmeldefristVersaeumt(e) ? "VERFRISTET" : "offen", s.slice(-8), e.bestand, e.mandantId ?? "-", e.person ?? "-", e.erstanmeldungBis);
}'
```

Jede Kennung mit `VERFRISTET` als Betreiber sperren (Zugangscode und Code aus der App werden abgefragt und stehen in
keiner Befehlszeile; die Anmeldung gilt für das Sperren 20 Minuten):

```bash
A=https://<app>
read -rsp 'Betreibercode: ' C; echo; read -rsp 'Code aus der App: ' T; echo
S=$(printf '{"zugangscode":"%s","zweifaktor":"%s"}' "$C" "$T" \
  | curl -sS "$A/api/anmelden" -H 'content-type: application/json' --data @- | sed -n 's/.*"token":"\([^"]*\)".*/\1/p'); unset C T
# je Kennung; die Antwort muss "gesperrt":1 nennen
curl -sS "$A/api/zugang-sperren" -H @<(printf 'authorization: Bearer %s' "$S") -H 'content-type: application/json' \
  --data '{"kennung":"<Kennung>"}'
unset S
```

`offen` heißt: Die Frist läuft noch, entfällt aber mit dem Rückweg – sperren, wenn der Code nicht nachweislich beim
Empfänger ist. Ein so von Hand gesperrter Code gilt dem Werkzeug als **bewusst** gesperrt: Eine spätere Neuerteilung
verlangt `--sperre-uebergehen`. Danach die Auflistung wiederholen (keine Zeile mit `VERFRISTET`).

**Ruhende Zugänge entsperren.** Eine bloße Statussperre (Person deaktiviert, weder ausgetreten noch entfernt) beendet
die Zugänge nicht: Sie ruhen, auch wenn der Status wieder auf „aktiv“ steht. Die Leitung hebt das mit ihren Rechten auf,
indem sie die Person neu einlädt (die alten Zugänge enden dabei endgültig). Sollen die vorhandenen Zugänge wieder
gelten (oder kann niemand einladen), entsperrt der Betreiber; der Betrieb setzt den Status vorher selbst auf „aktiv“.
Zustimmung, Kontaktwege, Faktor, Vorschau, Abdruck und Aktenzeichen wie oben:

```bash
docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs entsperren-vorschau \
  --raum t-… --betrieb <Betriebskennung> --person <Personenkennung> --anfrage-am JJJJ-MM-TT
# Zustimmung einholen, dann dieselben Angaben mit:
docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs entsperren … \
  --kanal <aus der Vorschau> --zustimmung-am JJJJ-MM-TT --aktenzeichen <ohne Namen> --bestaetigung <Abdruck>
```

Alle Sitzungen der Person (und die Anmeldungen ihrer Konten) enden; die Anmeldung ist mit allen Faktoren neu.
Kalender-Feed, Sicherungsschlüssel und Push-Anmeldung richtet sie neu ein. Widerrufenes bleibt widerrufen. Im
Widerrufbuch hebt `entsperren` nur die Ruhe auf, nie einen Austritt; steht dort ein wirksamer Austritt der Person,
weist `entsperren` ab (wie die Neuerteilung).

Noch offene Einladungen und laufende Ersteinrichtungscodes der Person nennt die Vorschau; `entsperren` widerruft sie,
damit nichts Altes wieder einlösbar wird. Ändert sich daran etwas nach der Vorschau, wird abgewiesen (neue Vorschau).
Fehlt danach der zweite Faktor, einen neuen Ersteinrichtungscode ausstellen (Leitung in der Anwendung, für eine Leitung
`werkzeug/ersteinrichtungscode-neu.mjs`).

**Kein Weg nach einem Lauf ohne Widerrufstand (§5.2a).** `entsperren` ist dann für die alten Zugänge gesperrt, und die
Neuerteilung für eine ruhende Leitung wird abgewiesen, wenn
- ihr einziger Zugang ein alter Zugangscode ohne Betriebskennung ist,
- ihre ruhenden Zugänge einander widersprechen (etwa Code und Konto mit verschiedener Einheit),
- ihr einziger Zugang ein Konto ist, dessen Zuordnung nicht aktiv ist.

Auch eine unlesbare Zeile im Protokoll `zustand/widerrufstand-protokoll.jsonl` sperrt `entsperren`, bis sie behandelt ist; die
Vorschau nennt sie dann als Ursache. Reparatur nur mit dem Werkzeug (§5.2a, „Unlesbare Zeile im Protokoll reparieren“), nie durch
Bearbeiten der Datei.

Die Anwendung lässt keine Einladung für die Rolle Leitung zu; eine andere Leitung hilft hier also nicht. Ist es die
einzige Leitung, hat der Betrieb dann keinen Zugang mehr, und das Werkzeug bietet keinen Weg. Außerdem sind auf einem
neuen Server mit leerem `zustand/` die vorab vermerkten Kontakte weg: Ohne Rückrufweg in den Daten den Kontakt neu
vermerken (`kontakt-hinterlegen`); er zählt erst für Anfragen, die mindestens sieben Tage später liegen.

### 5.1b Notweg: Die einzige Leitung eines Betriebs ist ausgetreten (Entscheidung E10, K3-06)

**Stand.** Ist die einzige Leitung eines Betriebs ausgetreten (oder versehentlich entfernt), kann niemand im Betrieb sie wieder eintragen. Das Werkzeug aus §5.1a
hebt einen eingetragenen Austritt nie auf; ein **Wiedereinstellungsbefehl** ist **nicht freigegeben** (Betreiberentscheidung 15./16.12.2026: er wird nach dem
Funktionsfreeze als eigene, autorisierte und protokollierte Handlung entschieden, bis dahin dokumentiert der Betreiber den Notweg für den Einzelfall). Dieser
Abschnitt legt Prüfung, Nachweise, Sicherung und Rückweg fest. Er beschreibt **bewusst keinen Eingriff** in Personenstatus, Widerrufbuch oder Zugangsdateien von
Hand: Dafür gibt es kein geprüftes Werkzeug, und Handarbeit an Zugangsdaten ist fehleranfällig. Ein Echtfall ist bisher nicht belegt (nur Demo-, Prüf- und Testräume).

**Verboten (auch im Notfall):** den Austritt im Widerrufbuch, `CENTRIC_PFEFFER`, `zustand/` oder `data/` von Hand ändern oder aus einer Sicherung darüberlegen;
`--sperre-uebergehen` oder `entsperren` einsetzen, um den Austritt zu umgehen; eine Anfrage allein über eine neu genannte Adresse oder Nummer annehmen.

1. **Lage prüfen (nur lesend; Dienst gestoppt, Werkzeug wie §5.1a).**
   - Gilt die Person wirklich als ausgetreten? Vorschau mit den Angaben aus §5.1a ausführen (`vorschau … --art code`); sie nennt den Grund („eingetragener Austritt“,
     Status, Anonymisierung) und ändert nichts. Nur ein Status „deaktiviert“ ohne Austritt ist **kein** Notfall: dafür `entsperren-vorschau` und `entsperren` (§5.1a).
   - Gibt es im Betrieb eine weitere Person mit Leitungsrecht oder ein Konto, das einladen darf? Dann trägt diese Person die ausgetretene Leitung im Programm wieder
     ein (Wiedereintritt, mit Protokoll; die alten Zugänge enden dabei, die Rolle beginnt neu). Das ist der vorgesehene Weg, kein Notweg.
   - Nur wenn es keine solche Person gibt, weiter mit Schritt 2.
2. **Berechtigung des Antrags klären (wie §5.1a „Zustimmung zuerst klären“).** Der Auftrag kommt schriftlich von einer berechtigten Vertretung des Kunden. Die Prüfung läuft
   **ausschließlich** über einen vorab hinterlegten Rückrufweg (`kontakt:…`, mindestens sieben Tage alt, Nummer aus den Vertragsunterlagen, nie aus der Anfrage). Ohne
   solchen Weg, bei unklarer Identität oder ausbleibender Antwort: **nichts unternehmen**; den Betrieb schriftlich über den Stand informieren.
3. **Entscheidung des Betreibers (nicht des Werkzeugs, nicht eines Mitarbeiters).** Der Betreiber hält schriftlich fest: Anlass (wie kam der Austritt zustande, zurückgenommen oder
   irrtümlich?), geprüfte Berechtigung, gewählte Maßnahme, Datum, Aktenzeichen. Mögliche Maßnahmen, jeweils nur mit dieser Freigabe:
   - **Warten** auf die Entscheidung über den Wiedereinstellungsbefehl (nach dem Freeze); der Betrieb bleibt gesperrt, seine Daten unverändert. Seine Daten bleiben
     gespeichert und in der Sicherung außer Haus.
   - **Eingriff am Server im Einzelfall:** nur nach ausdrücklicher Freigabe des Betreibers **und** eines Reviews des Eingriffs (Wortlaut der Änderung, Probe an einer Kopie). Dieser
     Abschnitt enthält dafür **keine Befehlsfolge**, weil keine freigegeben ist.
4. **Vor jedem Eingriff (Pflicht, auch bei „nur Probe“):** Sicherung außer Haus frisch anstoßen und das Ergebnis lesen ([BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md), „Sicherung von Hand anstoßen“),
   `status.json` und Widerrufbuch-Sicherung (§7 dort) prüfen, Kopie des betroffenen Raums an sicherer Stelle außerhalb von `data/` und `zustand/` ablegen. **Rückweg:** Eine fehlgeschlagene
   oder falsche Änderung wird nie von Hand zurückgedreht, sondern über die Wiederherstellung nach [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) (Dienst stoppen, Stand zurück, Start;
   `zustand/` nur über `widerrufbuch-vereinen`, nie die Bücher zurückdrehen). Die Wiederherstellungsprobe (monatlich, §3) muss vorher ein grünes Ergebnis haben.
5. **Nachweise (ohne Namen, Adressen und Codes):** Aktenzeichen, Datum der Anfrage, Weg und Datum der Rückrufprüfung, Entscheidung des Betreibers, Zeitpunkt der Sicherung, Ergebnis der Vorschau,
   Zeitpunkt der Wiederzulassung (falls erfolgt), Zeitpunkt der Information des Betriebs. Ablage außerhalb des Repositorys (vertraulich).
6. **Dem Betrieb mitteilen:** was geprüft wurde, dass sein Datenstand unverändert und gesichert ist, was als Nächstes geschieht und wann er wieder davon hört.

### 5.2 Ablösebuch und Zustandsverzeichnis: Pflichten (E7-1, Review W13)

- **Einzelner Ausfallpunkt:** Mit `CENTRIC_ABLOESEBUCH=true` ist das Konto-Widerrufbuch (`konto-widerrufe.json` unter
  `CENTRIC_ZUSTAND`) ein einzelner Ausfallpunkt für **jede** Anmeldung mit zweitem Faktor — Zugangscodes, Konten,
  Betreiber und Verwalter. Fehlt es, ist es beschädigt, gehört es nicht zur Ablage oder ist ein Rücksprung des Zustands
  erkannt, gilt kein Faktor (503, nie ein stilles Durchlassen). Vor dem Einschalten: stündliche Sicherung der Bücher
  läuft (`widerrufbuch-sicherung.sh`, `/gesund` „widerrufbuchsicherung“ ok), Rückweg ist das Ausschalten des Schalters.
- **`zustand/` nie aus einer Handkopie zurückspielen.** Ein älterer Stand der Bücher macht abgelöste Faktoren, Codes,
  Sperren und Löschungen wieder gültig. Bücher kommen nur über `node werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen`
  zurück (vereinigt, ersetzt nie; BEREITSTELLUNG.md §5.4).
- **Nach jeder Arbeit am Zustandsverzeichnis** (Umzug, Wiederherstellung, Plattentausch, Hand-Eingriff):
  `widerrufbuch-vereinen` mit der letzten Kopie aus der Sicherung der Bücher ausführen, dann starten.
- **Erkennung:** Der Sicherungsjob legt nach jedem erfolgreichen Lauf eine Kopie der gesicherten Bücher neben seine
  Statusdatei (`widerrufbuch-letzte/`, nur HMAC-Kennungen). Start und `/gesund` vergleichen das Buch damit; fehlen
  Einträge, meldet der Start `FEHLER Rücksprung des Zustands`, `/gesund` warnt, und Ablösebuch und Löschbuch antworten
  503, bis vereinigt ist.
- **Zweiphasig:** Faktorwechsel, neue Codes, Übergabe, Abschalten und Ersatz nach Verlustfall merken die Ablösung vor dem
  Schreiben der Ablage vor und bestätigen sie danach. Scheitert das Schreiben der Ablage, wird die Vormerkung verworfen
  (niemand ausgesperrt); stürzt der Server zwischen Ablage und Bestätigung ab, gilt die Vormerkung nach 10 Minuten.
- **`NODE_ENV`:** Im Betrieb immer `production`. Läuft `development` oder `test` auf einer Ablage, die schon ein
  Konto-Widerrufbuch kennt, warnen Start und `/gesund` (Prüfung „umgebung“): Ablösebuch und Schlüsselepoche sind dann
  nicht gebunden.

### 5.2a Widerrufstand: getrennt sichern und zurückspielen

**Was dazugehört.** Die drei Bücher unter `CENTRIC_ZUSTAND` (`zugang-widerrufe.json`, `konto-widerrufe.json`,
`loeschungen.json`). Im Konto-Widerrufbuch steht auch je Person, ob ihr Zugang ruht oder beendet ist (nur
HMAC-Kennungen, keine Namen). Die Bücher werden nur fortgeschrieben, sind gesiegelt und lassen sich vereinigen. Der
Server trägt Ruhe und Austritt beim Speichern und beim Start ein und wendet sie beim Start und beim Wiederherstellen auf
die Ablage an — immer nur einschränkend.

**Unabhängig vom Produktionsserver festhalten** (vorbereitet, noch nicht eingerichtet; Ort und Takt legt der Betreiber
fest). Zusammen gehören die drei Dateien und ihre Marke:

    node werkzeug/ablage-sicherung.mjs widerrufstand --zustand /zustand
    # WIDERRUFSTAND marke=<24 Zeichen> codes=… konten=… loeschungen=…

Die Kopie liegt außerhalb des Servers und getrennt vom Pfeffer; die Marke wird zusätzlich an anderer Stelle notiert
(Betriebsprotokoll), damit eine vertauschte oder alte Kopie auffällt. Sinnvoller Takt: täglich und nach jedem Entzug mit
Sicherheitsbezug (Ausscheiden, verlorener Code, Vorfall). Nie mit `cp` über `zustand/` zurücklegen (§5.2).

**Wiederherstellen.** `wiederherstellen … --zustand` entscheidet so:

| Lage | Weg | Wirkung |
|---|---|---|
| Ziel mit bisherigem Stand, Bücher gehören dazu und sind nicht kürzer als dort je gesehen | nichts weiter | Sperren und Austritte seit der Sicherung gelten |
| neuer Server oder leeres Ziel, aktuelle Kopie vorhanden | `--widerrufbuch-kopie <Kopie> --widerrufstand <Marke>` | nur wenn die Bücher genau die Marke tragen; der Server startet danach **gesperrt bis `widerrufstand-freigeben`** (unten) |
| kein verlässlicher Stand | `--ohne-widerrufstand <Aktenzeichen>` | Daten zurück, **kein alter Zugang gilt** |

Ohne eine der Angaben bricht das Werkzeug im zweiten und dritten Fall ab. Beim Weg ohne Stand ruhen alle Personen mit
Zugang, offene Einladungen enden, Zugangscodes ohne Person und benannte Verwalterschlüssel sind gesperrt (nicht
umkehrbar); Betreiberzugänge bleiben und sind vor dem Start zu prüfen. Freigabe je Person **nur durch neue Zugänge**:
eine neue Einladung der Leitung oder, für eine Leitung, die Neuerteilung mit dem Betreiberwerkzeug (§5.1a; die ruhenden
Zugänge enden dabei). `entsperren` weist ab, solange ein Zugang der Person aus der Zeit vor dem Lauf stammt, denn ob er
inzwischen widerrufen war, ist unbekannt. Für seither neu Erteiltes gilt `entsperren` wie gewohnt. Jede Entscheidung
steht in `zustand/widerrufstand-protokoll.jsonl`; das Werkzeug liest daraus den Zeitpunkt. Die Sperre gegen
`entsperren` steht zusätzlich an jedem Zugang selbst (in `data/`) und gilt auch, wenn die Datei fehlt. Die Datei
trotzdem mit `zustand/` umziehen (auch auf einen neuen Server) und nie kürzen oder bearbeiten. Eine unlesbare Zeile wird
nie übergangen: Sie sperrt `entsperren` für alle Zugänge, bis sie mit dem Werkzeug der nächsten Anleitung behandelt ist.

**Unlesbare Zeile im Protokoll reparieren** (`server/werkzeug/widerrufprotokoll-reparieren.mjs`). Anlass: `entsperren-vorschau`
weist ab und nennt „eine unlesbare Zeile“. Häufigste Ursache ist ein Abriss nach Absturz oder bei vollem Datenträger (die
letzte Zeile endet ohne Zeilenende); ein Speicherfehler oder eine Veränderung ist ebenfalls möglich. Die Datei **nie von
Hand** bearbeiten, kürzen oder die Zeile löschen: Das wäre eine nicht erkennbare Manipulation des Nachweises und kein
Reparaturweg (siehe „Grenze der Nachweiskraft“ unten). Server stoppen, dann im Bild (Betreibercode und Code aus der App werden abgefragt, wie bei §5.1a):

    docker compose run --rm --no-deps centric-dp-web node server/werkzeug/widerrufprotokoll-reparieren.mjs befund [--kopie <Datei>]
    docker compose run --rm --no-deps centric-dp-web node server/werkzeug/widerrufprotokoll-reparieren.mjs reparieren \
        [--kopie <Datei>] --aktenzeichen … --bestaetigung <Abdruck aus befund>

- `befund` ändert nichts. Er nennt je beschädigter Zeile Nummer, Art (abgerissen, verklebt, ungültig, ungültige Zeichen, Siegel
  falsch), Länge, Prüfsumme und die lesbaren Felder (Zeit, Weg, Befehl; nie den Inhalt), was sich daraus nachweisen lässt,
  und Gegenproben (Widerrufbücher, Vorgangsbuch, Reihenfolge der Zeiten, Kennzeichen „ohne Widerrufstand“ an den Zugängen).
- `reparieren` sichert zuerst die Datei **unverändert** nach `zustand/widerrufprotokoll-isoliert/` (nur lesbar, geprüft;
  gehört mit `zustand/` in die Sicherung). Dann fügt es je beschädigter Zeile einen **gesiegelten Vermerk ans Ende** an:
  Nichts wird gelöscht oder ersetzt. Der Vermerk bindet sich an Zeilennummer und Prüfsumme der Zeile und hält eine
  Obergrenze für den Zeitpunkt eines möglichen Laufs „ohne Widerrufstand“ fest; ältere Zugänge bleiben gesperrt, später
  angelegte sind wieder entsperrbar. Er gilt nur für genau diese Zeile an genau dieser Stelle der Datei (Zeilennummer,
  Prüfsumme der Zeile und des Dateianfangs bis dorthin). Vorgangsbuch (`beginn`, `fertig` oder `abgewiesen`) und Betriebsprotokoll halten es fest.
  Ohne Betreibernachweis (Betreibercode, frischer zweiter Faktor), ohne Terminal, ohne Aktenzeichen oder bei einem anderen
  Abdruck geschieht nichts.
- Grundlagen, in dieser Reihenfolge: **Kopie** (das Protokoll aus der Sicherung; es muss mit allen heilen Zeilen
  byteweise übereinstimmen), **Zeilenanfang** (der abgerissene Anfang nennt Zeit und gegebenenfalls Weg),
  **Folgezeile** (die Zeile entstand vor der nächsten heilen; nur bei geordneten Zeiten; Obergrenze = deren Zeit plus eine
  Minute Toleranz für eine zurückgesprungene Uhr). Nennt der Anfang einen anderen Weg als „ohne“, bleibt der Vermerk ohne
  Wirkung. Eine zu spät gelesene Zeit (nach den Nachbarzeilen) wird nicht verworfen, sondern ist selbst die Obergrenze. Die
  Kopie gilt genau nur, wenn die beschädigten Bytes der Anfang der Kopiezeile sind (und das vollständige Feld Zeit
  enthalten) oder ihr bei gleicher Länge gleichen bis auf höchstens 4 Bytes; Unterschiede in Zeit, Weg oder Befehl nur an
  offensichtlich zerstörten Stellen der beschädigten Zeile (die Kopie bestimmt dort nur diese Bytes), und die Kopiezeile
  muss Zeit, Weg und Befehl tragen. Ergänzt die Kopie ein zerstörtes Byte im Weg, muss sie einen bekannten Weg tragen
  (ohne, marke, bisheriger-stand, keine-alten-zugaenge, freigegeben); ergänzt sie eines in der Zeit, darf ihre Zeit nicht vor der
  vorangehenden Zeile (minus Toleranz) liegen. Sonst gilt sie nur, wenn es eine Folgezeile gibt, und höchstens so mild wie diese; ohne Folgezeile wird eine nicht gebundene Kopie nie verwendet (die Sperre
  bleibt). Widerspricht ein lesbares Feld der beschädigten Zeile (Weg, Zeit, Befehl) der Kopie, oder enthält die Datei
  eine noch offene verklebte Zeile (die Zeilennummern verschieben sich), wird die Kopie abgewiesen. Der Abdruck hängt
  nicht von der Uhrzeit ab.
- **Ohne Nachweis bleibt die Sperre.** Das gilt für eine letzte Zeile ohne lesbaren Anfang, ohne Kopie: Es wird nichts
  angefügt (nur die Sicherung der Datei und der Vermerk `abgewiesen`). Dann eine Kopie des Protokolls aus der Sicherung
  suchen (`--kopie`). Einen Ausweg ohne Nachweis gibt es bewusst nicht.
- **Dateizeit als Obergrenze (BE-E5, Variante A; nur lokal geprüft, noch nicht freigegeben, Vorgabe aus).** Nur mit der ausdrücklichen
  Angabe `--dateizeit` (bei `befund` und `reparieren` gleich; kein Umgebungsschalter, nie im laufenden Server). Betrifft nur eine
  abgerissene **letzte** Zeile ohne lesbare Zeit, hinter der nichts angefügt wurde (kein Zeilenende). Obergrenze = die spätere von Dateizeit
  (mtime, vor dem Isolieren gelesen) und Vorzeile, plus 60 Sekunden; Grundlage `dateizeit`, als vorsorglich vermerkt, die Dateizeit steht
  im Abdruck und im gesiegelten Vermerk. Keine Grenze (die Sperre bleibt), wenn die Dateizeit vor dem 1.1.2026, nach Aufrufzeit plus 60
  Sekunden oder mehr als 60 Sekunden vor der Vorzeile liegt (Uhr vor, zurückgestellt oder ohne Batterie), bei halb gelesener Zeit
  (Bitfehler) und bei Zukunftszeiten. Restgrenze: Lief die Uhr beim Absturz zurück, ohne vor die Vorzeile zu fallen, liegt die Grenze zu
  früh; der Befund nennt die Dateizeit, sie ist gegen die Betriebsprotokolle zu prüfen. Nachweis `pruefungen/widerrufprotokoll-dateizeit-be-e5.test.js`.
- Kein selbsttätiger Weg: **falsches Siegel** (ein Vermerk ist verändert: Ursache klären, Veränderung nicht ausgeschlossen),
  **mehr als zehn** beschädigte Zeilen ohne Kopie (Datenträger und Verlauf prüfen), **Widerrufbücher oder Vorgangsbuch nicht
  prüfbar**. Das Werkzeug ändert dann nichts außer der Sicherung der Datei.
- **Grenzen der Reparatur.** (a) Ist eine Zeile schon vor dem vollständigen Feld Zeit abgerissen oder ändert ein Bitfehler
  gültige Zeichen in Zeit, Weg oder Befehl, gibt es ohne Folgezeile keine Bindung, auch nicht mit Kopie: Die Sperre bleibt, bis
  eine spätere Zeile folgt. (b) Eine Zeit weit in der Zukunft (etwa eine gekippte Jahreszahl) sperrt `entsperren` für alle
  älteren Zugänge bis dahin, ob die Zeile heil oder beschädigt ist; der Befund meldet sie als „Zeit in der Zukunft“. Das
  Werkzeug bietet dafür keinen Weg; er wäre eine gesonderte Betreiberentscheidung (Kopie-Abgleich, der genau die Zeit
  abweichen lässt).
- **Herkunft der Kopie.** Hinter einem Anfangsstück mit vollständigem Feld Zeit bestimmt die Kopie die Fortsetzung der Zeile
  (Weg, Befehl, Rest); das ist nicht prüfbar. Für die Herkunft der Kopie (nur ein Protokoll aus der eigenen Sicherung
  verwenden) ist der Betreiber verantwortlich.
- **Zeilen ohne Weg.** Die Rücksprung-Freigabe (`widerrufstand-freigeben`) schreibt Zeilen ohne Feld Weg. Sie sind heil und
  ohne Wirkung auf die Sperre; ist eine solche Zeile beschädigt, bindet eine Kopiezeile bei gleicher Länge nie (die Kopiezeile
  muss Zeit, Befehl und Weg tragen), das Anfangsstück mit vollständiger Zeit und die Folgezeile bleiben möglich.
- **Grenze der Nachweiskraft.** Die Zeilen der Datei sind nicht gesiegelt und nicht verkettet; das Siegel schützt nur die
  Vermerke. Schreibzugriff auf die Ablage ist gleichbedeutend mit Betreiberrechten: Der Zugriff auf `zustand/` ist
  entsprechend zu beschränken, die Datei gehört mit `zustand/` in die Sicherung. Eine Verkettung der Zeilen wäre eine spätere Betreiberentscheidung.
  Die Auswertung dauert bei sehr vielen beschädigten Zeilen länger; das betrifft nur die Werkzeuge, nicht den Server.
- Danach Server starten. Was später in die Datei geschrieben wird, beginnt nach einem Abriss auf einer eigenen Zeile; die
  beschädigte Zeile bleibt als Zeile mit Vermerk stehen und darf nie nachträglich verändert werden (der Vermerk verfiele).

**Buch verloren auf demselben Server.** `widerrufbuch-neu` und `kontowiderrufbuch-neu` verlangen genau eines von
`--ohne-widerrufstand <Aktenzeichen>` (wie oben) oder `--alte-zugaenge-freigeben <Aktenzeichen>` (alte Zugänge gelten
wieder, auch inzwischen widerrufene). Beim Weg „ohne" werden erst alle Zugänge gesperrt, das neue Buch entsteht zuletzt:
Bricht der Lauf ab (auch mit „Raum/Räume nicht lesbar"), Ursache beheben und **denselben Aufruf wiederholen**; bis dahin
fehlt das Buch, und der Server lässt die betroffenen Zugänge nicht zu.

**Nicht anwendbar beim Start.** Der Server versucht den Abgleich bis zu dreimal und meldet danach
`FEHLER Widerrufstand`. Wie weit die Sperre reicht, hängt davon ab, was nicht prüfbar ist:

- **Alle** – Konto-Widerrufbuch unlesbar oder fehlend (obwohl die Ablage eines kennt) oder Raumliste nicht lesbar: Bis
  zum nächsten Start gilt nur der Betreiberzugang. Konto, Zugangscode, laufende Sitzungen und Kalenderfeeds antworten
  mit 503.
- **Einzelne Räume** – ein Raum ist nicht lesbar oder sein Abgleich scheitert: Nur dort antworten Zugangscode, laufende
  Sitzungen, Betriebsauswahl, Kalenderfeeds, Sicherungsschlüssel, Einladungen und Ersteinrichtung mit 503; wartende
  Mail- und Push-Zustellungen bleiben liegen. Andere Räume, die Kontoanmeldung und der Betreiberzugang gelten weiter.

Nichts wird dabei widerrufen oder entfernt. `/gesund` steht auf Warnung; die Lage `kontowiderrufbuch` nennt nur die
Anzahl der Räume. Ursache beheben (beschädigte Datei beiseitelegen, Kopie zurückholen, §5.2) und **neu starten** —
Reparieren oder Zurücklegen im laufenden Betrieb genügt nicht. Während einer Sperre keine Zugänge in gesperrten Räumen
neu erteilen; sie gälten erst nach dem Neustart und unterliegen dann dem Abgleich. Ein Start ohne Buch, das es nie gab
(neue Installation), sperrt nichts.

**Rücksprung des Widerrufstands: Sperre bis zur Freigabe (P0, Betreiberentscheidung 3).** Trägt ein Buch weniger, als
der Server schon gesehen hat (im Betrieb, gegen den Höchststand in der Ablage und seinen Spiegel
`zustand/widerrufstand-hoechststand.json`, gegen die Statuskopie des Sicherungsjobs), ist der Höchststand nicht lesbar,
fehlt sein Spiegel im Zustand, weicht die Buchlinie ab, oder wurde über eine Marke wiederhergestellt, sperrt der Server
**alle** Zugänge außer dem Betreiberzugang (auch laufende Sitzungen: 503), schreibt `ALARM Widerrufstand` ins Log,
`/gesund` steht auf Warnung (bewusst nicht „kritisch“, damit die Auslieferungskontrolle keinen Abbild-Rückweg auslöst). Nichts wird widerrufen oder entfernt. Die Sperre steht in `zustand/widerrufstand-sperre.json`
und als Vermerk in der Ablage; **ein Neustart hebt sie nicht auf.** Aufheben, bei gestopptem Dienst:

    # 1. jüngste Kopie der Bücher außer Haus holen (BETRIEB-SICHERUNG §7) und, wenn sie mehr trägt, vereinigen
    node werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen --zustand /zustand --daten /data --kopie <Kopie>
    # 2. freigeben: prüft Anker, Höchststand und dass jede festgehaltene Referenz und jede Kopie ganz enthalten ist
    node werkzeug/ablage-sicherung.mjs widerrufstand-freigeben --zustand /zustand --daten /data \
        --aktenzeichen <AZ> --kopie <Kopie>

Die Ablage muss genannt sein: am Host mit `--daten`, im Container genügt `CENTRIC_DATEN=/data` (`docker compose run`);
einen stillen Standard gibt es nicht. Fehlt der Höchststand an beiden Orten (neuer Host mit einer Sicherung, die noch
keinen trug), weist die Freigabe ab; nur bewusst mit `--ohne-hoechststand`. Eine abweichende Buchlinie nur mit
`--linie-uebernehmen` und einer Kopie **der vermerkten (jüngsten) Linie**, die ganz enthalten ist; eine Kopie der
zurückgelegten älteren Linie genügt nicht. Einfacher ist meist, die jüngste Kopie zurückzulegen. Was fehlt und in keiner
Kopie steht, ist nicht nachweisbar — dann bleibt nur `wiederherstellen … --ohne-widerrufstand`. Die Freigabe löscht
zuerst den Sperrvermerk in der Ablage, dann gibt sie die Datei frei; bricht sie dazwischen ab, startet der Server gesperrt,
und dieselbe Freigabe ist zu wiederholen. Ein Vermerk in der Ablage sperrt immer, gleich was die Datei sagt.

**Sperre ohne echten Rücksprung nach „keine alten Zugänge“ (zwei bekannte Fälle).** Der Weg setzt den Höchststand nur dann
neu, wenn das Zustandsverzeichnis vorher wirklich neu war (siehe unten). Gilt es als benutzt, obwohl kein Widerruf verloren
ist, bleibt der Höchststand der Sicherung ohne Spiegel im Zustand, und der Server startet **gesperrt** (`ALARM Widerrufstand`,
Quelle `hoechststand-fehlt`). Das ist die vorsichtige Richtung (nichts wird widerrufen), aber eine Sperre ohne Ursache beim
Betrieb. Die Fälle: (1) ein neuer Host, auf dem der Server vor der Wiederherstellung schon einmal gestartet wurde (er legt
Bücher und den Höchststand-Spiegel an, je nach Einrichtung auch die Schlüsselepoche); (2) die Wiederholung einer abgebrochenen Wiederherstellung (die Schlüsselepoche ist
dann schon erneuert; auch eine leere Protokolldatei zählt als benutzt). Weist `wiederherstellen` im Fall (1) ab („gehört
nicht zu dieser Ablage“), die vom Server selbst angelegten Bücher und den Spiegel (`zugang-widerrufe.json`,
`konto-widerrufe.json`, `widerrufstand-hoechststand.json`) **beiseitelegen, nicht löschen**, und den Aufruf wiederholen; danach
gilt Fall (2). Die Widerrufbuch-Sicherung (`server/lib/widerrufbuchsicherung.mjs`, `deploy/sicherung/widerrufbuch-sicherung.sh`)
umfasst insgesamt **6 Bücher** (Querverweis: im Kern die 3 siegelgebundenen Bücher `zugang-widerrufe.json`, `konto-widerrufe.json`, `loeschungen.json`; `widerrufbuch-sicherung.sh` sichert zusätzlich die 2 Append-Only-Zusatzprotokolle `betreiber-wiederherstellungen.jsonl`, `verlust-eingeloest.jsonl` sowie das JSON-Mengen-Widerrufbuch `lohnfreigabe-widerruf.json`). Weitere Dateien unter `zustand/` außerhalb dieser 6 Bücher sind
`widerrufstand-hoechststand.json`, `widerrufstand-protokoll.jsonl`, `widerrufstand-sperre.json` und `schluessel-epoche.json`
(die Schlüsselepoche liegt bewusst **nie** in der Widerrufbuch-Sicherung). Zu unterscheiden sind die beiden Spiegelordner:
`~/sicherung/widerrufbuch-letzte/` (`$STATUS_VERZEICHNIS/widerrufbuch-letzte/`) enthält nur die bis zu 6 kopierten Bücher (**ohne** `kopien.json`);
das Siegel-Manifest `kopien.json` liegt ausschließlich unter `<CENTRIC_ZUSTAND>/sicherung-status/widerrufbuch-letzte/kopien.json` (dort bis zu 6 Bücher + Manifest = bis zu 7 Dateien). Ausweg bei gestopptem Dienst, in dieser Reihenfolge:

1. Jüngste Kopie der Bücher außer Haus holen und `widerrufstand-freigeben --zustand … --daten … --aktenzeichen <AZ> --kopie <Kopie>`
   (wie oben). Die Freigabe prüft vollständig und weist ab, wenn etwas fehlt (dann erst `widerrufbuch-vereinen`).
   `--ohne-hoechststand` ist hier nicht nötig, weil die Ablage der Sicherung einen Höchststand trägt; nur wenn er an beiden
   Orten fehlt, verlangt die Freigabe es ausdrücklich.
2. Gibt es keine Kopie und meldete die Wiederherstellung „keine-alten-zugaenge“ (die Sicherung trägt keinen Kunden-Zugang), bleibt
   `wiederherstellen … --ersetzen --ohne-widerrufstand <AZ>`; die Folgen stehen oben (Betreiberzugänge und Verwalterschlüssel
   vorher prüfen).

Vorbeugen: Auf einem neuen Host den Server **vor** der Wiederherstellung nicht starten (RESTORE-ANLEITUNG.md §3a). Der Ablauf
(abgebrochene Wiederherstellung, Wiederholung, Sperre, Freigabe mit Kopie ohne `--ohne-hoechststand`) ist lokal mit
synthetischen Daten geprüft (`pruefungen/widerrufstand-ruecksprung-p0r.test.js`, „Ausweg bei Falschsperre“); auf dem
Produktionshost wurde er nicht ausgeführt.

Fehlt nur der Höchststand in der Ablage, prüft der Server gegen den Spiegel, sperrt nicht und meldet
`ALARM Widerrufstand (Hinweis, keine Sperre)`; `/gesund` steht bis zum nächsten Start auf Warnung. Zwei Lagen:
„die Bücher tragen alles aus der Ablage“ — Rückweg (älteres `data/`) oder gelöschter Ablage-Höchststand, unbedenklich;
„Zustand möglicherweise älter als die Ablage“ — die Ablage kannte Widerrufe, die die Bücher nicht trugen (sie sind jetzt
eingesammelt). Dann die Bücher mit `widerrufbuch-pruefen --vorher <jüngste Kopie>` prüfen und, falls etwas fehlt,
`widerrufbuch-vereinen`. Die Unterscheidung beruht darauf, was die Ablage kennt; Widerrufe, die nur in einem Buch stehen
(z. B. abgelöste Passwörter), zeigt sie nicht. Wiederherstellung einer Sicherung **ohne alte Zugänge** (Weg
„keine-alten-zugaenge“): Nur wenn das Zustandsverzeichnis vorher **wirklich neu** war (keine Bücher, kein Spiegel
`widerrufstand-hoechststand.json`, keine Sperrdatei, kein `widerrufstand-protokoll.jsonl`, keine Schlüsselepoche), begründet das Werkzeug den Höchststand mit den Büchern neu, und der
Server startet ohne Sperre. Trug der Zustand schon etwas, bleibt der Höchststand unverändert, und der Server prüft beim
Start dagegen (ein älteres Buch sperrt). „Keine alten Zugänge“ zählt Kunden-Codes und ungesperrte Kundenkonten;
Betreiberkonten und benannte Verwalterschlüssel zählen nicht mit — deren Widerruf aus einem verlorenen Buch ist auf diesem
Weg nicht belegt (Betreiberzugänge vor dem Start prüfen, Verwalterschlüssel bei Zweifel neu ausgeben).

**Laufende Prüfung.** Im Betrieb vergleicht der Server die Bücher fortlaufend in kurzem Takt, das Code-Buch zusätzlich beim
nächsten Lesen (Anmeldung mit Code, Code-Sitzung); beim Start wird immer voll geprüft. Scheitert die laufende Prüfung (z. B.
Ablage oder Zustand nicht beschreibbar), steht `/gesund` nach wiederholten Fehlschlägen auf Warnung („laufende
Rücksprungprüfung nicht möglich“) und es gibt eine `ALARM Widerrufstand`-Zeile; beim ersten Erfolg wieder ok. `zugang-neu-erteilen`
(Wiedererteilung, Entsperren) bricht bei offener Rücksprungsperre oder einem Befund der Startprüfung mit Exit 2 ab; erst freigeben.
`--linie-uebernehmen` verlangt außerdem, dass die Kopie der vermerkten Linie mindestens so viele Einträge trägt wie deren
vermerkter Höchststand. Die lokale Erkennung ergänzt die Kopie außer Haus und ersetzt sie nicht; der Zugriff auf `data/` und
`zustand/` ist auf den Betreiber zu beschränken. Neue Buchlinien beginnen nur die Werkzeuge (`…-neu`, `--ohne-widerrufstand`).

**Person ruht nach einem Neustart erneut.** Das Buch wird beim Start nur ergänzt, nie gelockert. Ließ sich eine
Aufhebung (Entsperren, Rückkehr nach Austritt) nicht ins Buch schreiben (Protokoll: „Widerrufstand der Personen nicht
festgehalten“), oder wird eine Ablage von vor dem Entsperren zurückgespielt, setzt der nächste Start die Person wieder
ruhend bzw. beendet ihre neuen Zugänge. Ursache beheben und erneut entsperren bzw. neu einladen. Das gilt für eine
Sperre oder Ruhe, nicht für einen Austritt: Trägt das Buch für die Person einen wirksamen Austritt (auch ein Entfernen aus
dem Betrieb), weist die neue Einladung der Leitung mit 409 ab (nicht lesbares Buch: 503), ebenso `entsperren` und die
Neuerteilung (§5.1a); das Buch bleibt unverändert. Hier gibt es keine Einladung, sondern die Wiedereinstellung durch die
Leitung (Wiedereintritt im Programm oder berichtigter Datensatz, mit Protokoll); erst danach ist eine Einladung möglich
(Betreiberentscheidung 15.12.2026 Nr. 10).

**Betriebsregeln.** Die getrennte Kopie der Bücher und ihre Marke werden zeitnah und nach jedem Entzug mit Sicherheitsbezug
erneuert; nach einem Totalverlust gilt, was die jüngste Kopie trägt. Für die Wiederherstellung wird die Marke der jüngsten
Kopie angegeben. Wiederherstellen immer **mit** `--zustand` und die Bücher nie von Hand dazulegen: Ohne `--zustand` bleibt auf
einem neuen Server alles gesperrt, solange die Bücher fehlen.

### 5.2b Rückweg nach einer Reparatur mit `--dateizeit` (BE-E5 Variante A, nur lokal geprüft, noch nicht ausgeliefert)

Ein mit `--dateizeit` angefügter Reparaturvermerk trägt die Grundlage `dateizeit`. Ein Stand **ohne** diese Grundlage (etwa der Rückweg auf das Abbild der vorherigen
Auslieferung) kennt sie nicht und liest den Vermerk als **falsches Siegel**: Er wertet die abgerissene Zeile als nicht repariert und sperrt `entsperren`
für alle alten Zugänge (fail-closed, nichts geht verloren). Ein falsches Siegel hat keinen selbsttätigen Reparaturweg (§5.2a). Deshalb:

- `--dateizeit` erst anwenden, wenn feststeht, dass die Auslieferung mit dieser Grundlage bleibt (kein Rückweg auf einen älteren Stand geplant); lieber die Kopie (`--kopie`) suchen.
- Vor einem Rückweg nach einer solchen Reparatur das Protokoll prüfen: `grep -c '"grundlage":"dateizeit"' zustand/widerrufstand-protokoll.jsonl`. Ist die Zahl größer als 0, ist der Rückweg
  nur mit gesperrtem `entsperren` und gesperrter Neuerteilung für die alten Zugänge möglich (§5.2a). Das Beenden bestehender Anmeldungen ist nicht vorgesehen, aber nicht eigens geprüft: nach dem
  Rückweg eine Anmeldeprobe mit einem bekannten synthetischen Zugang. Entscheidung des Betreibers, Vorgang festhalten.
- Nach dem Rückweg die Datei **nicht** ändern. Beim nächsten Vorwärtsstand mit der Grundlage gilt der Vermerk wieder.

### 5.3 Unlesbarer Zugangseintrag

Zeichen: Das Startprotokoll meldet `WARNUNG Zugangseinträge dauerhaft nicht lesbar` mit den ersten Schlüsseln
(gekürzt), `/gesund?detail=1` zeigt unter `zugangseintraege` die Anzahl (`nichtLesbar`). Der Gesamtstatus von `/gesund`
ändert sich dadurch nicht; ein beschädigter `konto:`- oder `mitglied:`-Eintrag meldet sich aber wie bisher über die
Prüfungen der Widerrufbücher als Warnung. Die Datei liegt unter `CENTRIC_DATEN/centric/`, der Name beginnt wie der Schlüssel (`:` steht als `%3A`).
Neue Personen und Rückkehrende anderer Räume werden dadurch nicht aufgehalten.

1. Server anhalten. Dateien nur bei angehaltenem Server anfassen; die beschädigte Datei aufheben, nicht löschen.
2. Rechte und Datenträger prüfen (Benutzer 1000). Ist der Inhalt beschädigt, genau diese Datei aus der Sicherung holen.
3. Server starten. War während des Schadens eine Person zurückgekehrt oder neu angelegt worden, zu der der Eintrag
   gehört, sperrt der Start ihn (`Zugangsvorbehalt: … beendet`). Andere Einträge gelten wie zuvor. Eine Reparatur im
   laufenden Betrieb wird erst beim nächsten Start geprüft.

Ohne Sicherung bleibt der Zugang verloren: die Datei beiseitelegen und den Zugang neu vergeben (Leitung bzw. 5.1a).

### 5.4 Löschbuch: Betriebsregeln (K3-04; Schalter `CENTRIC_LOESCHBUCH`, Vorgabe aus)

Das Löschbuch (`zustand/loeschungen.json`) hält Löschungen (Personen, Löschläufe, Räume, Konten, Rückmeldungen, Pläne) fest, damit eine zurückgespielte ältere Ablage keine gelöschten
Daten wieder ausliefert. Eingetragen wird immer, **angewandt und geprüft nur mit `CENTRIC_LOESCHBUCH=true`**. Störungsfall: [INCIDENT-RUNBOOK.md](INCIDENT-RUNBOOK.md) §17.

**Regeln**

1. **Zurückspielen nur bei gestopptem Dienst, danach immer neu starten** ([RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) §3). Der Start wendet das Löschbuch an, bevor ein Raum ausgeliefert wird (Startprotokoll
   „Löschbuch: N Räume geprüft …“). Steht dort „Raum/Räume nicht freigegeben“, den Raum nicht öffnen. Die Neustartpflicht gilt auch mit der zentralen Prüfung (unten), weil **Löschungen von
   Konten nur der Start anwendet**.
2. **Das Buch nie von Hand ändern.** Es wird nur angehängt; ein gekürztes oder fremdes Buch sperrt den Raum. Ersetzt wird es nur durch die Rückführung der letzten Kopie der Widerrufbücher
   (`widerrufbuch-vereinen`, BEREITSTELLUNG.md §5.4); vorher die vorhandene Datei neben die alte legen, nie darüber.
3. **Das Buch gehört in die Sicherung der Widerrufbücher** (stündlich, BETRIEB-SICHERUNG §7) und **nie in die Sicherung der Ablage** (es darf nicht mit `data/` zurückrollen). Die Wiederherstellung des
   Zustands nur über diesen Weg.
4. **Einschalten (Folge und Bedingungen: `docs/acc45/LOESCHBUCH-AKTIVIERUNG-1217.md`):** Marken prüfen (Regel 6), `CENTRIC_LOESCHBUCH=true` in der `.env`, Dienst neu starten, Startprotokoll lesen, einen Raum öffnen. **Rückweg:** Zeile entfernen oder auf aus setzen,
   Dienst neu starten; das Buch wird weiter fortgeschrieben, nur nicht mehr angewandt. Vorher die Hinweise zu neuen Eintragsarten beim Rückweg lesen (§4, „Rückweg und neue Löschbuch-Arten“, „Rückweg und Löschbuch (W203)“).
5. **Ausnahme (letzter Weg):** `werkzeug/loeschbuch-ausnahme.mjs`, nur Betreiber, höchstens 24 Stunden, protokolliert; vorher immer die Rückführung des Buchs versuchen.
6. **Stand-Marken vor dem ersten Einschalten (Phase D, 17.12.2026):** Ältere Stände konnten eine Marke `loeschbuch:stand:<raum>` mit „vollständig angewandt“ setzen, die die Ablage nicht trägt. Beim **ersten Start mit `CENTRIC_LOESCHBUCH=true`** verwirft der Dienst darum einmal alle Marken (nur bei gesundem Buch und ohne auffällige Marke), wendet das Buch auf jeden Raum an (idempotent), baut die Marken neu auf und schreibt den Vermerk `loeschbuch:marken-neu` in die Ablage; Startprotokoll „Löschbuch: N Stand-Marken einmalig neu aufgebaut“. Eine auffällige Marke (länger als das Buch, fremd, beschädigt) wird nie verworfen: Warnung „Stand-Marken nicht neu aufgebaut“, der Raum bleibt gesperrt (§17 des Störungsblatts). **Vorher lesend prüfen** (Dienst gestoppt, die Ablage gehört einem Prozess; das Werkzeug liegt nicht im Bild, die Datei wird eingehängt):
   `docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true --user 1000:1000 --env-file .env -e CENTRIC_DATEN=/data -e CENTRIC_ZUSTAND=/zustand -v "$PWD/data:/data" -v "$PWD/zustand:/zustand" -v "$PWD/werkzeug/loeschbuch-marken.mjs:/app/werkzeug/loeschbuch-marken.mjs:ro" <Bild@Digest> node /app/werkzeug/loeschbuch-marken.mjs --pruefen`
   (Ausgang 0: Vorhersage „0 gesperrte Räume“; 2: gesperrte Räume vorhergesagt, nicht einschalten; 1: Fehler). Von Hand entfernen und zurückführen: `--entfernen --ja [--sicherung <Datei>]` und `--zurueck <Datei> --ja` (die Liste der Marken wird vorher mit Rechten 0600 gesichert, nie überschrieben). Das Werkzeug ändert nichts außer den Marken. Nachweis `pruefungen/d-loeschbuch-marken.test.js`.
7. **Browser (B5):** Antwortet der Server beim Lesen des Bestands mit 503 `LOESCHBUCH` und Wartezeit bis 15 Sekunden (die erste Anfrage nach dem Anwenden von Löschungen: 2 Sekunden), wiederholt der Browser das Lesen höchstens zweimal nach dieser Wartezeit (zuzüglich bis 20 % Streuung); gelingt es, merkt die Person nichts. Bei einer Sperre (Wartezeit 300 Sekunden: Buch nicht prüfbar, Raum gelöscht) wird **nicht** wiederholt, die Anzeige nennt sofort den Satz des Servers. Schreibende Anfragen (Speichern, Stempeln) sind davon nicht berührt: trifft das Anwenden zufällig ein Speichern, meldet die Oberfläche die Absage mit dem Satz des Servers, nichts wurde geschrieben, ein erneutes Senden gelingt. Nachweis `pruefungen/d-loeschbuch-client-503.test.js`.
8. **Überwachung (Phase E, 17.12.2026):** `/gesund` führt die Prüfung `loeschbuch` (nur `warnung`, nie eine Sperre, nie 503 nach außen; der Alarm kommt über den Webhook und über den Host-Alarm als „gesund-sonstige“). Sie meldet: Löschbuch nicht prüfbar, Löschung wirksam aber nicht im Buch („Nachtrag offen“, auch mit ausgeschaltetem Schalter), mit `CENTRIC_LOESCHBUCH=true` nicht freigegebene Räume (Zahl und Gründe `buch`, `buch-kuerzer`, `buch-fremd`, `raum-geloescht`, `anwenden`, nie eine Raumkennung) und Räume, die nur eine Ausnahme des Betreibers frei hält. **Vor dem Einschalten** zeigt `docker exec <Container> node -e 'fetch("http://127.0.0.1:3000/gesund?detail=1").then(r=>r.json()).then(j=>console.log(JSON.stringify(j.pruefungen.loeschbuch)))'` ohne Dienststopp die Vorhersage: `bereit: true`, `gesperrtVorhersage: 0` (zehn Minuten zwischengespeichert, rein lesend). Mit dem Werkzeug (Regel 6, Dienst gestoppt) nennt `--pruefen` zusätzlich die Zeile „Anwenden des Buchs ändert: N Löschung(en) in M Raum/Räumen“: erwartet **0**, solange seit den Löschungen keine ältere Ablage zurückgespielt wurde; jede Zahl darüber vor dem Einschalten erklären. Nachweis `pruefungen/e-loeschbuch-aktivierung.test.js`.

**Zentrale Prüfung für zwölf weitere Wege (BE-E7b; im Zweig `lokal/k3-fachpunkte-1216`, **noch nicht ausgeliefert**, Vorgabe aus mit dem Schalter).** Mit dem Schalter antworten außer `daten`, `kalender`, `zustellung`,
`einladung`, `planhistorie`, `rueckmeldung` künftig auch `altplan`, `ausfallvorschlag`, `einsatzauswertung`, `erklaerer`, `fragendaten`, `governance`, `gutachten`, `hilfe`, `import`, `nachrichtenwerkstatt`,
`planaenderungen` und `vertretung` (nur der Weg der Leitung) für einen nicht freigegebenen Raum mit 503 `LOESCHBUCH`, ohne den Raum vorher zu lesen. Betreibersitzungen haben keinen Raum und gehen vorbei; `lage`
braucht keinen Raum. Wird die Ablage im laufenden Betrieb getauscht, wendet der erste Aufruf je Raum die Löschungen an und antwortet einmal mit 503 (Wartezeit 2 Sekunden); gleichzeitige Aufrufe desselben Raums teilen dieses Ergebnis (ein Aufruf mit neuerem Buchstand wartet auf den laufenden Abgleich und tritt
dann einem einzigen neuen bei), ein Wiederholungsversuch gelingt. Fehlt die Stand-Marke eines Raums (nach einer Wiederherstellung), wendet die erste Freigabe an und legt sie an; eine neue
Löschung setzt nie von sich aus eine fehlende Marke. Grenzen: (a) `import` liest den Bestand einmal vor dem Tor (der Lader der Sitzung) und nach einem geprüften Tor erneut; geschrieben wird nie vor dem Tor; (b) eine Sitzung, die vor dem Anwenden eines anderen Aufrufs gelesen und erst nach dessen Ende
geprüft wird, wird nicht bedient: Ein Zähler je Raum (im Prozessspeicher, vor dem Lesen der Sitzung gemerkt) lässt das Tor mit 503 (Wartezeit 2 Sekunden) antworten, der nächste Aufruf liest neu; (c) Konten nur beim Start (Regel 1).

### 5.5 Neuen Pflegebetrieb einrichten: Kundeneinrichtung in sieben Schritten

Kurzablauf für einen Kunden mit großer Belegschaft, vom Betreiber begleitet. Jeder Schritt benutzt nur vorhandene Wege; es werden keine Grenzen gelockert.

1. **Betrieb anlegen (Betreiber, frische Sitzung, zweiter Faktor).** Betreiberkonsole > Mandanten > „Neuer Mandant“, Branche „Pflege“. Der Betrieb bringt den Katalog der Pflege mit (Pflegefachkraft `PFK` als Fachkraft, Pflegeassistenz `PA`, Betreuungskraft § 43b `BK`, Hygieneunterweisung `HYG` und weitere). Die Leitung bekommt ihren Code zuerst und löst ihn binnen 72 Stunden ein (Erstanmeldung). Mit der ersten Anmeldung der Leitung (spätestens nach 15 Minuten) ist der Kundenraum geschlossen: Der Betreiber legt in diesem Betrieb keine weiteren Zugänge mehr an (409 `kundenraum_gesperrt`). Alle weiteren Zugänge entstehen durch die Leitung (Schritt 6).
2. **Kontobeginn setzen (Leitung).** Betrieb > Standorte und Schalter > „Beginn der Stundenkonten“ auf den ersten Tag der Zeiterfassung im neuen System. Beim Anlegen steht dort der Tag der Anlage. Resturlaub und Startsaldo gibt die Leitung je Person in der Personalakte an; Importspalten dafür gibt es nicht.
3. **Personal importieren (Leitung oder Planung, nicht der Betreiber).** Team > Personal > „Personal importieren“, CSV oder Excel. Pflichtspalten: Nachname, Vorname, Einheit (der Wohnbereich). Die Spalte „Qualifikation“ muss die Namen oder Kürzel des Katalogs tragen; ein anderer Begriff (zum Beispiel „Fachkraft“) ist unbekannt und würde, mit „Einheiten anlegen“ übernommen, als neue Qualifikation **ohne** Fachkraftkennzeichen entstehen und die Fachkraftquote nicht erfüllen. In der Vorschau prüfen: „neue Qualifikationen“ steht auf 0, die Zahl der neuen Einheiten entspricht den Wohnbereichen, die Dubletten sind entschieden. Die Platzhaltereinheit „Schichtgruppe A“ vorher in den ersten Wohnbereich umbenennen, sonst bleibt sie als zusätzliche Einheit stehen. Fehlt der Eintritt, bleibt er leer; der Wohnbereich gilt dann ab dem Importtag. Dieselbe Datei wird binnen 30 Tagen nicht noch einmal übernommen. Alle Importierten haben die Rolle „Beschäftigte“.
4. **Rollen und Besetzung (Leitung).** Planung, Schichtverantwortung und Vertretung unter Team > Personal je Person vergeben; je Wohnbereich den Bedarf und je Dienstart Mindestbesetzung und Fachkraftquote eintragen; die Intelligence-Steuerung des Betriebs (Hauptschalter, Frage nach der Mitbestimmungsvertretung, Schalter „Planer für diesen Betrieb“) einstellen.
5. **Ersten Monatsplan erstellen (Planung).** Planen > Monatsplan > „Planvorschlag übernehmen“. Der Vorschlag füllt den Monat meist in zwei bis vier Runden („Vorschlag erstellen“, Auswahl prüfen, Übernahme bestätigen, erneut). Danach Planfreigabe; erst dann sehen die Beschäftigten ihre Dienste. Urlaubsantrag, Entscheidung und Tausch einmal mit zwei Testkonten durchspielen.
6. **Zugänge für die Beschäftigten (Leitung).** Team > Personal > Einladungen: eine Einladung je Person (Code, einmal einzulösen). Die Bremse erlaubt je Betrieb zehn Einladungen in zehn Minuten; die elfte wird abgewiesen (429) und sperrt den Weg für 30 Minuten, bei Wiederholung länger. Bei großer Belegschaft deshalb früh beginnen (Tage vor dem Start), in Blöcken von höchstens zehn Einladungen und mit zehn Minuten Abstand, und die Codes an die Beschäftigten persönlich übergeben. Die Grenzwerte sind eine Betreiberentscheidung; ohne diese Entscheidung bleiben sie unverändert.
7. **Abnahme am Starttag.** Einmal mit einem eingeladenen Konto anmelden: eigene Schichten, Urlaubsantrag, Kontostand; als Planung den Monat und die Prüfung öffnen.

## 6. Import von Personal- und Schichtdaten aus Dateien (Funktion bleibt aus)

Produktionsstand (17.12.2026): `CENTRIC_IMPORT_AKTIV` ist an (seit der Bestandsaufnahme vom 14.12.2026), seit 17.12.2026 auch `CENTRIC_IMPORT_PLANMUSTER` (Analyse historischer Dienstpläne, nur lesend); die Überschrift und der Stand 2026-11-12 unten beschreiben den Zustand bei der Auslieferung.

Stand 2026-11-12. Maßgeblich sind der Parser-Vertrag [acc45/IMPORT-VERTRAG.md](acc45/IMPORT-VERTRAG.md), die Testmatrix
[acc45/IMP-8-TESTMATRIX.md](acc45/IMP-8-TESTMATRIX.md) und der Quelltext; dieser Abschnitt fasst nur zusammen, was der Betreiber
zum Ein- und Ausschalten, zu den Grenzen, zum Protokoll und zu den Fehlermeldungen wissen muss. Für die Leitung gibt es ein eigenes
Kapitel im Handbuch der Anwendung („Import von Personal- und Schichtdaten“); es sagt ausdrücklich, dass die Funktion erst mit der
Freigabe des Betreibers zur Verfügung steht.

### 6.1 Was ausgeliefert ist und was nicht

| Baustein | Stand |
|---|---|
| Parser (IMP-2), `server/lib/import/parser*.mjs` | im Server, läuft je Datei in einem eigenen Kindprozess |
| Personalimport (IMP-3, IMP-5), `server/funktionen/import.mjs` | Endpunkte `/api/import/upload`, `analyse`, `vorschau`, `uebernahme`, `verwerfen`; **aus**, solange `CENTRIC_IMPORT_AKTIV` nicht genau `true` ist (jeder Weg antwortet 404) |
| Oberfläche „Personal aus Datei importieren“ (IMP-4), `src/ansichten/import-datei.jsx` | die Anzeigekonstante `IMPORT_DATEI_AKTIV` steht auf `true`; der Server antwortet nur mit `CENTRIC_IMPORT_AKTIV` |
| Schichtmodelle und Schichtzyklen (IMP-6), Art `schichtzyklus` | im Server und in der Oberfläche (`src/ansichten/import-schicht.jsx`), hinter `CENTRIC_IMPORT_AKTIV`: Vorschau mit arbeitszeitrechtlicher Prüfung und bestätigte Übernahme in den Bestand (nur Leitung und Planung). Auf den Dienstplan wirken die Modelle nur mit `CENTRIC_SCHICHTMODELL_WIRKUNG` samt Stichtag |
| Historische Dienstpläne (IMP-7), Art `planhistorie` | nur Analyse, zusätzlich hinter `CENTRIC_IMPORT_PLANMUSTER`; die Übernahme antwortet 422 `NUR_ANALYSE` |
| KI-Unterstützung der Spaltenzuordnung (IMP-9), `ki-schnittstelle.mjs` | nicht verdrahtet; kein Server und kein Import ruft sie auf; der Import arbeitet vollständig ohne KI (IMPORT-VERTRAG §13) |
| Testmatrix (IMP-8) | 20 Fälle mit synthetischen Dateien, `npm run pruefung:imp8-testmatrix`; Browser-Ende-zu-Ende-Prüfung je Fall laut Testmatrix |

**Zwei Schalter, nur einer schützt den Server:** `CENTRIC_IMPORT_AKTIV` ist **der** Serverschalter (Umgebungsvariable, Vorgabe aus,
nur genau `true` schaltet ein, alles andere bleibt aus). Ist er aus, antwortet jeder Weg `/api/import/*` mit 404, bevor ein Rumpf gelesen,
ein Parser gestartet oder etwas gespeichert wird. `IMPORT_DATEI_AKTIV` ist dagegen eine reine Anzeigekonstante im Quelltext
(`src/lib/import-schnittstelle.js`); sie steuert nur, ob die Oberfläche den Dialog zeigt, und schützt den Server **nicht**. Daneben gibt es in
der Oberfläche den bisherigen Weg „Personal importieren“ durch Einfügen von Text aus der Zwischenablage; er ist ein anderer Weg, hat keinen
Dateiupload und wird von diesem Abschnitt nicht berührt.

### 6.2 Schalter und Umgebungsvariablen

| Name | Art | Wirkung | Vorgabe |
|---|---|---|---|
| `CENTRIC_IMPORT_AKTIV` | Umgebungsvariable, **Serverschalter** | Nur genau `true` schaltet alle Wege `/api/import/*` ein; alles andere (`TRUE`, `1`, leer) bleibt aus und ergibt 404. Beschreibung in der Tabelle „Funktionen“ in Abschnitt 2 und in `.env.example` | aus |
| `IMPORT_DATEI_AKTIV` | Quelltextkonstante (`src/lib/import-schnittstelle.js`), nur Anzeige | `true` zeigt in „Personal importieren“ den Weg „aus Datei“ und gibt der Oberfläche die Schnittstelle zu `/api/import`; `false`: keine Aufrufe der Oberfläche. Schützt den Server nicht | `true` |
| `CENTRIC_IMPORT_ADRESSRAUM_KB` | Umgebungsvariable | Adressraum-Limit des Parser-Kindprozesses in KB, **nur Linux**. Beschreibung, Klemmen auf 4 GB, `0` und ungültige Werte siehe Tabelle „Funktionen“ in Abschnitt 2 | `1500000` |

Weitere Umgebungsvariablen für den Import gibt es nicht. Alle übrigen Grenzen sind feste Werte im Code und lassen sich nicht über die Umgebung ändern; der Endpunkt reicht
keine Werte aus der Anfrage an den Parser durch.

### 6.3 Grenzen (fest im Code)

| Grenze | Wert | Folge bei Überschreitung |
|---|---|---|
| Dateigröße | 10 MB (Rumpfgrenze des Servers für `upload` ebenfalls 10 MB) | 413 `DATEI_ZU_GROSS` |
| Entpackte Größe (xlsx ist ein ZIP-Archiv) | 100 MB insgesamt; Kompressionsverhältnis höchstens 100 : 1; höchstens 1000 Archiv-Einträge | `ENTPACKT_ZU_GROSS`, `KOMPRESSION_VERDAECHTIG` |
| Datenzeilen je Blatt | 20.000 ohne Kopfzeile | `ZU_VIELE_ZEILEN` |
| Spalten je Blatt | 200 | `ZU_VIELE_SPALTEN` |
| Tabellenblätter | 20 | `ZU_VIELE_BLAETTER` |
| Zellen insgesamt | 4.000.000 | `ZU_VIELE_ZELLEN` |
| Text je Zelle / Text insgesamt | 32.767 Zeichen / 100 Mio. Zeichen (Blattnamen höchstens 31 Zeichen) | `TEXT_ZU_GROSS` bzw. `BESCHAEDIGT` |
| Verarbeitungszeit je Datei | 20 Sekunden Wandzeit, dann wird der Kindprozess hart beendet | `ZEITLIMIT` |
| Arbeitsspeicher des Kindprozesses | Heap 256 MB; unter Linux zusätzlich Adressraum-Limit (6.2) | `SPEICHERLIMIT` |
| Ergebnis des Kindprozesses | höchstens 128 MB | `TEXT_ZU_GROSS` |
| Gleichzeitige Parser | prozessweit 2, je Betrieb (Raum) 1; weitere Uploads werden sofort abgewiesen, nicht eingereiht | 503 `ZU_VIEL_GLEICHZEITIG` (Header `retry-after: 5`) |
| Offene Importvorgänge | 3 je Betrieb (Raum), 20 insgesamt; der Platz wird vor dem Lesen der Datei belegt | 429 `ZU_VIELE_VORGAENGE` |
| Lebensdauer eines Vorgangs | 30 Minuten ohne Zugriff, höchstens 2 Stunden ab Upload; ein Neustart des Servers verwirft alle offenen Vorgänge | Vorgang „nicht gefunden“ (404), die Datei wird neu hochgeladen |
| JSON-Anfragen (`analyse`, `vorschau`, `uebernahme`, `verwerfen`) | 2 MB | 400 `RUMPF_UNGUELTIG` bzw. 413 aus `server.mjs` |
| Anfragebremse | Art „schreiben“: 120 Anfragen je 60 Sekunden und Kennung, gilt für `upload` und `uebernahme` | 429 „zu viele Anfragen“ |
| Wiederholschutz je Datei und Betrieb | 30 Tage | 409 `DATEI_BEREITS_UEBERNOMMEN` |

**Isolation des Parsers:** Jede Datei wird in einem eigenen Node-Kindprozess gelesen (`--max-old-space-size=256`,
`--disallow-code-generation-from-strings`, ohne Shell-Option, ohne die Umgebungsvariablen des Servers, ohne Netz und ohne Schreiben von
Dateien). Ein Absturz oder Überlauf beendet nur das Kind; der Server läuft weiter und antwortet mit `SPEICHERLIMIT` oder
`VERARBEITUNG_FEHLGESCHLAGEN`. Unter Linux wird das Adressraum-Limit über die Shell (`ulimit -v`, dann `exec node`) gesetzt; lässt es
sich nicht setzen, wird die Datei nicht verarbeitet (fail closed). **Windows und macOS (nur Entwicklung) laufen ohne Adressraum-Limit.**
Pro Datei ist mit etwa 0,3 bis 0,6 s zusätzlicher Startzeit zu rechnen (Messung auf einem Windows-Entwicklungsrechner, IMPORT-VERTRAG §4).
Der Linux-Test für das Adressraum-Limit (`H1 (nur Linux)` in `pruefungen/import-parser.test.js`) ist laut Vertrag noch nicht auf Linux gelaufen.

### 6.4 Voraussetzungen und sicheres Einschalten

Die Funktion wird erst eingeschaltet, wenn **alle** folgenden Punkte erfüllt und beim Betreiber festgehalten sind. Die ersten drei sind
organisatorische Freigaben, die der Code nicht prüft.

1. **Datenschutz:** Die Verarbeitung von Personaldaten aus Dateien ist datenschutzrechtlich freigegeben (Verarbeitungsverzeichnis,
   Auftragsverarbeitung, Bewertung nach Art. 35 DSGVO). Die Entscheidungen **E-25** (Anbieter, Auftragsverarbeitung, Nullspeicherung,
   Drittland) und **E-26** (Datenschutz-Folgenabschätzung) betreffen die KI-Unterstützung (IMP-9) und sind Bedingung jeder produktiven
   Anbindung einer KI. Der deterministische Import braucht keine KI und ruft keinen Anbieter auf; solange E-25 und E-26 nicht erteilt sind,
   bleibt IMP-9 aus.
2. **Mitbestimmung:** Ist ein Betriebsrat vorhanden, ist die Einführung mit ihm geklärt; der Betriebsrat selbst darf den Import nicht
   verwenden (6.5).
3. **IMP-9-Neuprüfung (IMPORT-VERTRAG §13):** Vor jeder Verdrahtung der KI-Schnittstelle und vor jeder Erteilung von E-25 oder E-26 wird
   §13 neu geprüft (Port nur mit Notschalter, Freigabe-Gate und Vermerk zu E-25/E-26; Minimierung; Ergebnis nur als Vorschlag).
4. **Technisch:** Das Image enthält den Stand mit Parser-Kindprozess; unter Linux gilt ein Adressraum-Limit (6.2); die Testmatrix
   (`npm run pruefung:imp8-testmatrix`) und die Importprüfungen sind grün; die Auslieferung folgt dem üblichen Weg (Abschnitt 4).
5. **Probe zuerst mit Testdaten:** erst in einem Testbetrieb mit ausgedachten Personen (zum Beispiel „Testperson 01“), nie mit echten
   Personaldaten.

**Einschalten** erfolgt in zwei getrennten Schritten, beide erst nach den Punkten 1 bis 5: (a) auf dem Server `CENTRIC_IMPORT_AKTIV=true`
in der `.env` und Neustart des Dienstes; erst dann nehmen die Wege `/api/import/*` Anfragen an. (b) Soll die Oberfläche den Weg „aus Datei“ zeigen,
`IMPORT_DATEI_AKTIV` in `src/lib/import-schnittstelle.js` auf `true`, danach der übliche Weg über Prüfung, Image und Freigabe
([DEPLOY-AUTOMATISIERUNG.md](DEPLOY-AUTOMATISIERUNG.md)). Die Quelltext-Prüfungen `pruefungen/import-oberflaeche-imp4.test.js` und
`pruefungen/imp8-testmatrix.test.js` nennen die Anzeigekonstante und sind dabei mit zu beachten; den Serverschalter belegt
`pruefungen/import-schalter.test.js`.

**Ausschalten:** `CENTRIC_IMPORT_AKTIV` entfernen oder auf einen anderen Wert als `true` setzen und den Dienst neu starten; alle Wege antworten wieder 404, auch für einen offenen Vorgang. Die Anzeigekonstante lässt sich zusätzlich auf `false` setzen (neues Image). Bereits übernommene Personen
bleiben, denn sie sind gewöhnliche Einträge im Personalbestand; **eine Funktion „Import rückgängig“ gibt es nicht**. Wer eine Übernahme
korrigieren will, ändert oder löscht die Personen einzeln in der Anwendung oder stellt eine Sicherung wieder her
([RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md)). Die Übernahme selbst ist „ganz oder gar nicht“; bei einem Fehler vor dem Schreiben bleibt
der alte Stand.

### 6.5 Rechte

Nach `RECHTEMATRIX.md` und `server/funktionen/import.mjs` (bei eingeschaltetem Serverschalter): Den Import verwenden dürfen nur **Leitung** und **Planung** (Recht
`staff.edit` mit vollem Schreibumfang). Neue Einheiten, Standorte und Qualifikationen legt der Import zusätzlich nur mit `org.edit` an
(Leitung); ohne dieses Recht antwortet der Server mit 403 `ORG_EDIT_FEHLT` und schreibt davon nichts. Betreiber, die alte Rückfallrolle
„kunde“ (Zugang ohne Person), Schichtverantwortung, Beschäftigte und Betriebsrat erhalten 403 `KEINE_BERECHTIGUNG`; ohne Sitzung 401.
Der Betrieb kommt nur aus der Sitzung; ein Vorgang eines anderen Betriebs, Raums oder einer anderen Person ist „nicht gefunden“ (404).
Fremde Herkunft einer Anfrage: 403 `HERKUNFT`.

### 6.6 Was protokolliert wird (keine Personendaten)

Jeder Schritt schreibt eine Zeile in die Betriebsspur (`protokoll("import", …)`, siehe [BETRIEB-UEBERWACHUNG.md](BETRIEB-UEBERWACHUNG.md)):
Zeit, Art `import`, Ausgang (`hochgeladen`, `abgewiesen`, `verworfen`, `erfolg`, `fehler`), Kennung des Betriebs als Hashwert, Rolle,
betriebsinterne Personenkennung der handelnden Person, Weg (`import/upload` usw.), Herkunft als Kürzel, Betriebs-Id und ein kurzer Text
aus Zahlen und Codes, zum Beispiel „Format xlsx · 1 Blätter · 40 Datenzeilen“, „Datei: ZU_VIELE_ZEILEN“ oder „neu 12 · aktualisiert 3 ·
übersprungen 1 · Einheiten neu 0 · Standorte neu 0“. **Nie** enthalten sind Dateiname, Zellinhalt, Name, E-Mail oder ein Stacktrace;
Fehlermeldungen nennen Felder, keine Werte. Die Datei selbst wird nur im Arbeitsspeicher gelesen und danach verworfen; der Importvorgang
(Rohinhalt, Analyse, Plan) liegt nur im Arbeitsspeicher und wird nach der Übernahme, beim Verwerfen, nach 30 Minuten ohne Zugriff oder
spätestens nach 2 Stunden gelöscht. Dauerhaft bleibt nur der Wiederholschutz: ein Eintrag `importerledigt:…` (30 Tage) mit einem
abgeleiteten Schlüssel aus Betrieb und Hashwert der Datei, dem Zeitpunkt, der Personenkennung und den Zahlen. Die Übernahme erscheint
außerdem im Journal des Bestands mit „durch: Import“.

### 6.7 Fehlercodes, Bedeutung und Abhilfe

Die Meldung zum Code steht im Feld `fehler` der Antwort (Parser-Fehler: der Satz des Parsers) und ist für die Anzeige am Bildschirm
gedacht. Fehlt `code` in der Antwort (z. B. bei der allgemeinen Anfragebremse), zeigt die Oberfläche „Der Import ist fehlgeschlagen.“

**Datei und Parser (HTTP 422, bei Größe 413):**

| Code | Bedeutung | Abhilfe |
|---|---|---|
| `LEER` | Datei leer, nur Leerraum oder ohne Daten | richtige Datei wählen |
| `DATEI_ZU_GROSS` | über 10 MB | Datei teilen oder verkleinern |
| `UNBEKANNTES_FORMAT` | weder xlsx, xls noch lesbarer Text (CSV/TSV); Binärdatei, UTF-16-Text | als xlsx oder als CSV in UTF-8 speichern |
| `NICHT_UNTERSTUETZT` | ODS (OpenDocument), xlsm (Makros), xlsb, Vorlagen, Add-ins, Numbers, ZIP64, mehrteilige Archive, OLE ohne Tabellenstrom | als xlsx (ohne Makros) oder CSV speichern |
| `PASSWORTGESCHUETZT` | Datei verschlüsselt | ohne Passwort speichern |
| `BESCHAEDIGT` | Datei nicht lesbar oder widersprüchlich aufgebaut | in Excel öffnen und neu speichern |
| `ENTPACKT_ZU_GROSS`, `KOMPRESSION_VERDAECHTIG` | Schutzgrenze gegen präparierte Archive (ZIP-Bomben) | Datei prüfen; echte Tabellen erreichen die Grenzen nicht |
| `ZU_VIELE_ZEILEN`, `ZU_VIELE_SPALTEN`, `ZU_VIELE_BLAETTER`, `ZU_VIELE_ZELLEN`, `TEXT_ZU_GROSS` | Grenzen aus 6.3 überschritten | Datei verkleinern oder aufteilen |
| `ZEITLIMIT` | Verarbeitung länger als 20 Sekunden, Kindprozess beendet | kleinere oder einfachere Datei; häufiges Auftreten dem Betreiber melden |
| `SPEICHERLIMIT` | Kindprozess hat sein Speicherlimit erreicht | wie `ZEITLIMIT`; Adressraum-Limit nicht ohne Grund erhöhen |
| `VERARBEITUNG_FEHLGESCHLAGEN` | unklarer Abbruch des Kindprozesses (auch: Adressraum-Limit unter Linux nicht setzbar, fail closed) | Wiederholen; bei Dauerfehler Serverprotokoll und `CENTRIC_IMPORT_ADRESSRAUM_KB` prüfen |
| `EINGABE_UNGUELTIG` | keine Datei übergeben (nur intern) | nicht von der Oberfläche auslösbar |

**Endpunkt (Ablauf und Auslastung):**

| Code (HTTP) | Bedeutung | Abhilfe |
|---|---|---|
| `NICHT_ANGEMELDET` (401) | keine Sitzung | anmelden |
| `HERKUNFT` (403) | Anfrage nicht von der Anwendung | nur über die Anwendung arbeiten |
| `KEINE_BERECHTIGUNG` (403) | Rolle darf nicht importieren, oder die Rolle darf die Übernahme nicht schreiben | mit Leitung oder Planung anmelden |
| `ORG_EDIT_FEHLT` (403) | „Fehlende Einheiten … anlegen“ gewählt ohne Recht `org.edit` | Leitung anlegen lassen oder Häkchen entfernen |
| `NICHT_GEFUNDEN` (404) | Vorgang abgelaufen, fremd oder bereits verworfen | Datei erneut hochladen |
| `ART_UNBEKANNT` (400), `FORMAT_DER_ANFRAGE` (415), `RUMPF_UNGUELTIG` (400) | fehlerhafte Anfrage (nicht von der Oberfläche auslösbar) | Fehler melden |
| `ZU_VIELE_VORGAENGE` (429) | 3 offene Vorgänge im Betrieb oder 20 insgesamt | offene Vorgänge abschließen oder 30 Minuten abwarten |
| `ZU_VIEL_GLEICHZEITIG` (503) | Parser des Betriebs oder des Servers ausgelastet | nach einigen Sekunden erneut |
| `VORUEBERGEHEND` (503) | Ablage kurz nicht erreichbar | nach einigen Sekunden erneut |
| `INTERNER_FEHLER` (500) | unerwarteter Fehler; es wurde nichts übernommen | Serverprotokoll (Eintrag `fehler`, `import`) prüfen |
| `BLATT_UNGUELTIG`, `ZUORDNUNG_UNGUELTIG` (422) | Blatt oder Spaltenzuordnung gibt es nicht | in der Oberfläche neu wählen |
| `ANALYSE_FEHLT` (409), `VORSCHAU_FEHLT` (409), `BESTAETIGUNG_UNGUELTIG` (409) | Reihenfolge Analyse, Vorschau, Übernahme nicht eingehalten | Schritte der Reihe nach ausführen |
| `PFLICHTSPALTE_FEHLT` (422) | Nachname, Vorname oder Einheit nicht zugeordnet | Spalte zuordnen |
| `ENTSCHEIDUNG_UNZULAESSIG` (422) | Wahl bei einem Datensatz nicht erlaubt | Wahl ändern |
| `AKTUALISIERUNG_OHNE_BESTAETIGUNG` (422) | „Aktualisieren“ ohne ausdrückliche Bestätigung je Person | bestätigen oder anders wählen |
| `ZUORDNUNGSKONFLIKT` (422) | Einheit, Standort oder Qualifikation im Betrieb nicht vorhanden | zuordnen, mit Leitung anlegen oder überspringen |
| `ART_NICHT_FREIGEGEBEN` (422) | Schichtzyklen sind nicht übernehmbar | nicht verwendbar |
| `VORSCHAU_VERALTET` (409) | Bestätigung gehört nicht zur aktuellen Vorschau oder der Bestand hat sich geändert; nichts geändert | Vorschau neu erstellen |
| `UEBERNAHME_LAEUFT`, `LAEUFT_BEREITS` (409) | Übernahme läuft schon (Doppelklick, zweiter Tab) | Ergebnis abwarten |
| `BEREITS_UEBERNOMMEN` (409), `DATEI_BEREITS_UEBERNOMMEN` (409) | Vorgang oder Datei in den letzten 30 Tagen für diesen Betrieb schon übernommen | nichts tun; die Antwort nennt Zeit und Zahlen |
| `NICHTS_ZU_UEBERNEHMEN` (422) | nach der Auswahl bleibt kein Datensatz | Wahlen ändern |
| `FACHPRUEFUNG` (409) | die Übernahme würde Prüfbefunde im Plan auslösen | Einteilungen prüfen |
| `STANDORT_UNGUELTIG`, `GESTALT` (422) | Ergebnis wäre ungültig; nichts geändert | Fehler melden |
| `KONFLIKT` (409) | jemand hat inzwischen gespeichert; nichts geändert | Vorschau neu erstellen |
| `SCHREIBEN_FEHLGESCHLAGEN` (503) | Schreiben nicht erfolgt; nichts geändert | später erneut |
| `SCHREIBEN_UNKLAR` (500) | Ausgang des Schreibens ungewiss | **Personalbestand prüfen**, bevor erneut übernommen wird; Hinweis im Protokoll |
| `UEBERNAHME_ABGEBROCHEN`, `INTERNE_PRUEFUNG` (500) | Abbruch vor dem Schreiben bzw. Sicherheitsprüfung hat die Übernahme gestoppt; nichts geändert | Fehler melden |

Hinweise zu Dateien (kein Fehler, die Datei wird gelesen): `ENDUNG_ABWEICHEND`, `ZEICHENSATZ_ERSATZ` (Windows-1252 angenommen),
`DATUMSSYSTEM_1904` (umgerechnet), `LEERE_ZEILEN_ENTFERNT`, `LEERE_SPALTEN_ENTFERNT`, `LEERES_BLATT`, `AUSGEBLENDETES_BLATT`,
`EXTERNE_VERWEISE_IGNORIERT`, `MAKROS_VERWORFEN`, `EINGEBETTETE_OBJEKTE_IGNORIERT`.

### 6.8 Bekannte Abweichungen zwischen Beschreibung und Code

Diese Punkte sind beobachtet, nicht geändert; die Tabellen oben beschreiben das Verhalten des Codes.

- Der Text der Oberfläche (`src/ansichten/import-datei.jsx`) nennt „Excel-, ODS- oder CSV-Datei“ und lässt im Dateidialog `.xlsm` und
  `.ods` zu; der Parser lehnt beide ab (`NICHT_UNTERSTUETZT`, IMPORT-VERTRAG §11).
- Der Kommentar im Quelltext (`import-schnittstelle.js`) beschreibt den Endpunkt als noch nicht integriert; er ist integriert und über `CENTRIC_IMPORT_AKTIV` geschaltet (6.1).
- Die Codes des Endpunkts (6.7, zweite Tabelle) stehen nicht im Parser-Vertrag §9; maßgeblich ist `server/funktionen/import.mjs` mit
  `IMP-3-NACHWEIS.md`.

## 7. Öffentliche Registrierung einschalten, prüfen, Notaus (W6f)

Schalter `CENTRIC_PUBLIC_REGISTRATION`, Vorgabe aus. Er ist nur bei genau `true` an und gilt bei jeder Anfrage. Eine
Änderung an der `.env` braucht trotzdem eine Neuerzeugung des Containers.

**Vor dem Einschalten prüfen.** Das Werkzeug liest nur und gibt nie einen Wert aus der Umgebung aus, nur gesetzt oder
ungesetzt:

```
docker exec centric-dp-web node werkzeug/registrierung-bereit.mjs --erneuert-ab JJJJ-MM-TT
```

Es gibt je Punkt `JA` oder `NEIN` aus und endet mit `Ergebnis: bereit` (Ausgang 0) oder `NICHT bereit` (Ausgang 2).
Ausgang 1 heißt: nicht prüfbar. Geprüft wird:

- **Mailweg:** SMTP ist konfiguriert, oder `RESEND_API_KEY` ist gesetzt und die Absenderadresse ist eine eigene (nicht
  `@resend.dev`).
- **Umgebung:** `CENTRIC_PFEFFER` und `CENTRIC_BASIS` sind gesetzt.
- **Grenzen:** Konto-Testbetriebe je Tag höchstens 50, unbestätigte Konten werden nach höchstens 7 Tagen gelöscht.
  Strengere Werte sind in Ordnung.
- **Ablaufjob:** Der tägliche Aufräumlauf ist an (`CENTRIC_AUFRAEUMEN` nicht `aus`) und hat in den letzten 26 Stunden
  einen Vermerk geschrieben.
- **Ursprungsschlüssel:** `CENTRIC_ADMIN` ist nicht gesetzt.
- **Betreiber-Faktor:** Der zweite Faktor für Betreibercodes ist Pflicht (`NODE_ENV=production`).
- **Verwalterschlüssel und Betreibercodes:** Jeder aktive hat einen zweiten Faktor und ist höchstens 90 Tage alt. Mit
  `--erneuert-ab` muss er außerdem an oder nach diesem Tag angelegt sein (Erneuerung:
  [BETREIBER-ZUGAENGE-ERNEUERN.md](BETREIBER-ZUGAENGE-ERNEUERN.md)).

Die erste Zeile nennt den Stand des Schalters, nur zur Auskunft.

**Einschalten:**

1. Die Prüfung meldet `bereit`.
2. In der `.env` die Zeile `CENTRIC_PUBLIC_REGISTRATION=true` setzen.
3. `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` ausführen (im App-Verzeichnis, W77).
4. Die Prüfung wiederholen. Die erste Zeile meldet jetzt „an“.
5. Mit einer eigenen Testadresse einmal registrieren und bestätigen.

**Überwachen.** Diese Zahlen gibt es nur als Zahlen, ohne Kennungen:

```
docker exec centric-dp-web node werkzeug/registrierung-bereit.mjs --lage
```

Je Tag (heute und gestern) erscheinen:

- Registrierungen: erfolgreich, gebremst (429) und Fehler;
- Bestätigungen;
- Konto-Testbetriebe gegen die Tagesgrenze (`testbetriebe-tag`);
- wie oft die Tagesgrenze abgewiesen hat.

Dieselben Zahlen stehen in der Betreiber-Lage (`/lage`, Feld `registrierung`).

**Warnschwellen** (fest in `server/lib/registrierung-lage.mjs`):

- Konto-Testbetriebe bei mindestens 80 % der Tagesgrenze oder bei der Grenze selbst;
- mindestens 25 gebremste Registrierungen an einem Tag;
- mindestens 5 Registrierungsfehler an einem Tag, etwa durch den Mailweg.

Der tägliche Lauf rechnet den Vortag und legt die Zahlen in seinen Vermerk `aufraeumen:letzter`. Bei einer Warnung
schreibt er zusätzlich eine Zeile `registrierung` / `warnung` ins Betriebsprotokoll; sie ist in der Betreiber-Lage
sichtbar. Es gibt keinen externen Dienst.

**Notaus:**

1. In der `.env` `CENTRIC_PUBLIC_REGISTRATION=false` setzen oder die Zeile entfernen.
2. `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` ausführen (im App-Verzeichnis, W77).
3. Mit dem Werkzeug prüfen. Die erste Zeile meldet „aus“.

Registrierungen, die schon bestehen, bleiben erhalten. Unbestätigte Konten löscht der tägliche Lauf nach Ablauf der Frist.

**Grenze der Selbststart-Tagesgrenze.** Der Tageszähler der Selbstregistrierung (`SELBSTSTART_JE_TAG`, UTC-Tag) ist nur innerhalb eines Serverprozesses
hintereinandergeschaltet. Bei genau einer Container-Instanz (heutiger Betrieb) ist die Grenze damit lückenlos; würden mehrere Instanzen dieselbe
Ablage nutzen, wäre sie nicht atomar und müsste vorher nachgerüstet werden.

## 8. Planwirkung der Schichtmodelle einschalten (E-9, P2-27 B, P2-28 B)

Betreiberentscheidung E-9 (2026-12-03): Die Schichtmodelle je Person wirken nur zukünftig, frühestens ab 01.01.2027, ab dem
ersten geeigneten Monat. Geeignet ist ein Monat, wenn er und alle späteren Monate weder abgeschlossen noch freigegeben noch
veröffentlicht (P18) sind. Pläne, Abrechnung und Urlaubskonten vor dem Wirkungsbeginn ändern sich nicht. Teilzeit: Mit eigenem
Modell wird keine Quote zusätzlich angewendet, das Modell ist die Teilzeit (P2-28 B); feste Wochentage gelten weiter.

**Stichtagsregel.** `CENTRIC_SCHICHTMODELL_WIRKUNG_AB` ist der Erste eines Monats, nicht vor 2027-01-01 und nach dem Tag des
Einschaltens. Jeder Betrieb bekommt seinen eigenen Wirkungsbeginn (M-6). Er ist der späteste von drei Werten:

- der Stichtag,
- der Erste des Monats nach dem letzten abgeschlossenen, freigegebenen oder veröffentlichten Monat des Betriebs,
- der Erste des Monats nach dem Tag, an dem die Wirkung für den Betrieb zum ersten Mal beobachtet wird.

Beobachtet wird die Wirkung bei der ersten Anfrage `GET /api/bestand` des Raums unter Wirkung oder beim ersten Schreibvorgang
unter Wirkung, je nachdem, was zuerst kommt. Dann schreibt der Server den Wert aus dem gespeicherten Stand fest (Feld
`schichtmodellWirkungAb` am Betrieb). Die erste Beobachtung erzeugt dafür einen neuen Stand ohne sonstige Änderung. Geräte, die
den Raum schon offen hatten, bekommen beim nächsten Speichern einmal den Konflikthinweis.

Danach ändert ihn kein Schreibweg mehr: weder PUT noch Teilweg, Rücksicherung oder Import, auch nicht bei abgeschalteter
Wirkung. Er wird beim ersten Einschalten festgeschrieben; Ab- und Wiedereinschalten ändern ihn nicht. Das Feld geht nie an die
Oberfläche, Raum anlegen und Betrieb anlegen verwerfen einen mitgebrachten Wert. Eine Freigabe zwischen Vorprüfung und
Einschalten führt deshalb nie zu einer Neuberechnung.

Je Betrieb fail-closed: Solange ein Betrieb keinen festgeschriebenen Wert hat oder der gespeicherte Wert ungültig ist, wirken die
Modelle in diesem Betrieb nicht. Die Planung rechnet dann wie bei abgeschalteter Wirkung. Einen Ersatzwert berechnet der Server
nie still. Ein ungültiger Wert bleibt so stehen, bis er auf dem Rückweg (Sicherung) bereinigt wird. Räume mit einem noch
unzerlegten Altbestand (`bestand:<Raum>`, ohne Kern) kann die erste Beobachtung nicht festschreiben (I-1). Sie bleiben deshalb
fail-closed gesperrt, bis zum ersten Schreibvorgang im Raum. Dieser zerlegt den Bestand und schreibt den Wirkungsbeginn aus dem
Altbestand fest; ein mitgeschickter Wert zählt dabei nicht (L-16). `/einrichten/wirkungsbeginn` zeigt solche Betriebe als
`offen`.

**Anzeige je Betrieb.** `GET /einrichten/wirkungsbeginn?bestand=<Raum>` (mit Verwalterschlüssel) nennt je Betrieb Kennung, Name
und Stand:

- `festgeschrieben` mit dem Datum,
- `offen`: noch nicht beobachtet; bei eingeschalteter Wirkung mit der Vorschau des Werts, der heute festgeschrieben würde,
- `ungueltig`: gesperrt.

Die Abfrage liest nur und schreibt nichts fest. Seit W71 nennt sie je Betrieb auch `freigabe` (Stichtag aus
`CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` oder `null`) und für freigegebene, offene Betriebe die `vorpruefung`.

**Freigabe je Betrieb** (W71 P6 (1), fail-closed). `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` nennt die Betriebe, in denen die
Planwirkung gilt: Einträge `<Raum>/<Betrieb>=JJJJ-MM-01`, getrennt durch Komma. Nur genannte Betriebe werden festgeschrieben
und wirken; alle anderen rechnen wie AUS, auch wenn `CENTRIC_SCHICHTMODELL_WIRKUNG=true` gesetzt ist. Fehlt die Liste, wirkt
die Planwirkung in keinem Betrieb. Es gilt der spätere Stichtag von `…_AB` und Eintrag. Beispiel nach der Betreiberentscheidung
vom 03.12. („01.02.2027 nur Prüfbetrieb A“): `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<Raum A>/<Betrieb A>=2027-02-01`.
Ein entfernter Eintrag sperrt den Betrieb wieder; sein festgeschriebener Beginn bleibt gespeichert. `/einrichten/umgebung`
warnt bei leerer Liste und bei ungültigen Einträgen. Die Freigabe gilt für Raum **und** Betrieb: Zur Laufzeit zählt der Raum
der Anfrage (`server/lib/wirkungsraum.mjs`); dieselbe Betriebskennung in einem anderen Raum bleibt gesperrt. Ein mitgebrachter
Beginn (Rücksicherung in einen anderen Raum, Raumkopie, Import) wird nur übernommen, wenn der Eintrag für diesen Raum besteht,
und wirkt frühestens ab dem Stichtag des Eintrags (der spätere von festgeschriebenem Beginn und Eintrag).

**Fassungen mit Gültigkeitsbeginn** (W83 P6 (4)). Ein Schichtmodell kann künftige Fassungen bekommen: am Betrieb
`schichtmodellFassungen` = `{ <Modell>: [{ gueltigAb: "JJJJ-MM-01", tage, Wann/Wer/Version }] }` (nicht am Modell: der
Live-Stand 5a1dca7b weist dort ein unbekanntes Feld ab, ein unbekanntes Betriebsfeld behält er bei PUT, Teilweg und
Modelländerung unverändert und liefert es nicht aus — `pruefungen/w83-p6-fassungen-alt.test.js`, W68-Werkzeug Phasen 2–4).
`tage` am Modell bleibt die Grundfassung; an einem Tag gilt die letzte Fassung mit `gueltigAb` ≤ Tag. Eine Fassung ändert die
Dienste je Zyklustag, nicht die Zykluslänge. Schreiben nur Planung, Leitung, Kundenrolle; neu, geändert oder entfernt wird nur
eine Fassung, die an einem **Monatsersten nach heute** beginnt und keinen abgeschlossenen oder freigegebenen Monat berührt
(Codes `SCHICHTMODELL_DATUM`, `…_RUECKWIRKEND`, `…_MONAT_ABGESCHLOSSEN`, `…_MONAT_FREIGEGEBEN`, `…_FASSUNG_LAENGE`,
`…_DIENSTART`, `…_MODELL_UNBEKANNT`). Ohne Feld gilt nur die Grundfassung (keine Migration). Ändert der alte Stand nach einem
Rückweg die Tage eines Modells, ist das die neue Grundfassung; künftige Fassungen gelten weiter. Ändert er die Zykluslänge,
rechnet der neue Stand die Tage einer nicht mehr passenden Fassung als „ungültig“ (Klärung, nie still die Grundfassung), bis
die Leitung die Fassung anpasst.

**Vorprüfung je Betrieb** (W71 P6 (2)). `GET /einrichten/wirkungsvorpruefung?bestand=<Raum>&betrieb=<Kennung>[&ab=JJJJ-MM-01]`
(mit Verwalterschlüssel) prüft einen Betrieb vor seinem Eintrag in die Liste: zulässig, frühester Beginn, Konflikte (geschützte
Monate ab dem Stichtag, mit Art), Zahl der Personen, deren Plan sich an geschützten Tagen änderte, und `passt`. Nur lesend, nur
Zahlen und Monate.

**Vorprüfung auf einer Datenkopie** (nur lesend, nie gegen Livedaten):

1. Die letzte Sicherung in ein Wegwerfverzeichnis zurückspielen (restic, nur lesend aus dem Repository; siehe
   [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md)). Nicht in `data/` und nicht ins Repository.
2. `node werkzeug/schichtmodell-wirkungsbeginn.mjs <Kopie>` meldet den frühesten zulässigen Stichtag für den ganzen Bestand.
3. `node werkzeug/schichtmodell-wirkungsbeginn.mjs <Kopie> --ab JJJJ-MM-01` prüft den gewählten Stichtag. Ausgang 0 heißt passt,
   2 heißt Konflikt oder unzulässig, 1 heißt Fehler. Ausgegeben werden nur Zählungen, Monate und Raum-Pseudonyme. Dazu meldet das
   Werkzeug die Zeile „D-1 geteilte Dienste“: abgeschlossene Monate mit geteilten Diensten vor Schema 3 oder ohne `std`.
4. Die Kopie danach löschen. Nur die Zahlen weitergeben.

Meldet Schritt 3 einen Konflikt, entweder einen späteren Stichtag wählen oder dennoch einschalten. Im zweiten Fall beginnt die
Wirkung in den betroffenen Betrieben automatisch später (Laufzeitsperre).

**Einschalten.**

1. Sicherung ziehen (Rückweg).
2. In der `.env` `CENTRIC_SCHICHTMODELL_WIRKUNG_AB=<Stichtag>`, `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<Raum>/<Betrieb>=<Stichtag>`
   (nur Betriebe mit `passt` aus der Vorprüfung je Betrieb) und `CENTRIC_SCHICHTMODELL_WIRKUNG=true` setzen. Dann den Container
   neu erzeugen (`docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web`).
3. `/einrichten/umgebung` darf keine Warnung zum Stichtag zeigen.
4. Deploy-Hinweis „Clients neu laden“ geben.
5. Für jeden Raum mit `/einrichten/wirkungsbeginn` prüfen, dass jeder **freigegebene** Betrieb nach der ersten Nutzung
   `festgeschrieben` ist. Ein Betrieb bleibt `offen`, bis eine Sitzung einer Kundenrolle den Raum liest (`GET /api/bestand`)
   oder in ihm geschrieben wird; eine Betreibersitzung beobachtet nicht.
6. Den Stichtag danach nicht mehr ändern.

**Genau ein Betrieb (Beispiel: neuer Pflegebetrieb, Kunde startet am 02.01.2027).** Die globalen Werte `CENTRIC_SCHICHTMODELL_WIRKUNG=true`
und `CENTRIC_SCHICHTMODELL_WIRKUNG_AB=2027-01-01` wirken nur in den Betrieben der Liste; jeder andere Betrieb rechnet und antwortet wie bei
AUS (Prüfung: `pruefungen/wirkung-einzelbetrieb-teilrollen.test.js`, `w71-p6-freigabe.test.js`). Die einzige Abweichung in der Antwort anderer
Betriebe: `GET /api/bestand` nennt Planung und Leitung `schichtmodellWirkung: true` mit `schichtmodellWirkungAb: null`; die Oberfläche
schaltet damit nichts ein.

1. Betrieb anlegen und seine Kennung feststellen (`GET /einrichten/wirkungsbeginn?bestand=<Raum>` nennt `id` und Name; bei der Vorlage „leer“
   ist die Betriebskennung gleich der Raumkennung). Der Betrieb muss **vor dem 01.01.2027** bestehen.
2. `GET /einrichten/wirkungsvorpruefung?bestand=<Raum>&betrieb=<Kennung>&ab=2027-01-01`: `passt: true`.
3. Sicherung, dann in der `.env` die drei Werte setzen:
   `CENTRIC_SCHICHTMODELL_WIRKUNG_AB=2027-01-01`, `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<Raum>/<Kennung>=2027-01-01`,
   `CENTRIC_SCHICHTMODELL_WIRKUNG=true`; Container neu erzeugen; „Clients neu laden“.
4. **Die erste Beobachtung muss vor dem 01.01.2027 (Berlin) liegen**: Der Wirkungsbeginn ist der Erste des Monats nach dem Beobachtungstag.
   Wird der Raum erst im Januar gelesen oder beschrieben, beginnt die Wirkung am 01.02.2027 (der Betrieb rechnet im Januar nach der
   Betriebsfolge). Deshalb im Dezember mit einer Kundenrolle den Raum öffnen (oder den Raum mit ausdrücklich vergebener Kennung erst nach dem Setzen der
   Liste anlegen — dann schreibt schon die Anlage den Beginn fest) und `/einrichten/wirkungsbeginn` prüfen: `festgeschrieben`, `wirkungsbeginn: 2027-01-01`.
5. `/einrichten/umgebung` ohne Warnung zu Stichtag und Freigabeliste; alle anderen Betriebe bleiben `offen` ohne `freigabe`.
6. Rückweg: Eintrag aus der Liste (oder `CENTRIC_SCHICHTMODELL_WIRKUNG`) entfernen, Container neu erzeugen. Vor dem 01.01.2027 ändert sich
   dadurch kein Plan; nach dem Beginn rechnete der Betrieb die Tage ab dem Wirkungsbeginn wieder nach der Betriebsfolge um (abgeschlossene
   Monate bleiben, sie rechnen aus dem Eingefrorenen) — deshalb dann nur nach Rücksprache mit der Leitung des Betriebs.

Abschalten: `CENTRIC_SCHICHTMODELL_WIRKUNG` entfernen und den Container neu erzeugen. Festgeschriebene Wirkungsbeginne bleiben
gespeichert und gelten beim Wiedereinschalten unverändert.

**Wiederherstellen unter Planwirkung (W78 P6 (5), Restore Variante B).** Wirkt die Planwirkung für einen Betrieb, spielt
`POST /api/wiederherstellen` die Schichtmodelle nicht mehr blind zurück: Bis zur Grenze (Tag nach heute bzw. nach dem spätesten
abgeschlossenen oder freigegebenen Monat, jetziger Stand oder Sicherung) gilt für jede Person das Modell des jetzigen Stands, ab
der Grenze das der Sicherung (Zykluslage bleibt). Eine Modelldefinition, die der jetzige Stand vor der Grenze verwendet, bleibt
die jetzige. Der festgeschriebene Wirkungsbeginn und sein Nachweis bleiben immer; weicht die Sicherung ab, steht das in der
Antwort (`wirkungsbeginnBehalten`) und im Betriebsprotokoll. Lässt sich das nicht sicher zusammensetzen: 409
`WIEDERHERSTELLEN_GESCHUETZT`, nichts zurückgespielt. Ohne Planwirkung bleibt es bei P2-26 A (Bericht, keine Sperre).

**Betriebsfolge (W87 F15, immer — mit und ohne Planwirkung).** Zyklus, Anker und Einheiten (Versatz, Pool) haben keinen
Gültigkeitsbeginn; eine andere Betriebsfolge aus der Sicherung änderte still jeden vergangenen Tag. Deshalb: Die
Einheitenzuordnung der Personen gilt bis zur Grenze wie jetzt, ab ihr wie in der Sicherung. Unterscheidet sich die
Betriebsfolge für eine Einheit, der vor der Grenze jemand angehört, oder lässt sich die Zuordnung nicht sicher fortsetzen:
409 `WIEDERHERSTELLEN_BETRIEBSFOLGE`, nichts zurückgespielt. Der Wirkungsbeginn bleibt der jetzige. Ausnahmeweg: Datenrettung (unten).

**Ausnahmeweg Datenrettung.** Soll eine Sicherung ausnahmsweise mit ihren Schichtmodellen ganz zurück, gibt ein Verwalter mit
**eingerichtetem zweiten Faktor** genau eine Wiederherstellung frei:

```
curl -X POST https://<app>/einrichten/datenrettung -H "authorization: Bearer <Verwalterschlüssel>" -H "content-type: application/json" \
  -d '{"bestand":"<Raum>","betrieb":"<Betrieb>","marke":"<Marke der Sicherung>","grund":"<20–300 Zeichen>","zweifaktor":"<frischer Code>"}'
```

Nur mit frischem Code aus der App (kein Nachweis, ohne eingerichteten Faktor 403 `ZWEIFAKTOR_NOETIG`), gilt eine Stunde und
einmalig, nur für diesen Betrieb und diese Marke. Scheitert die Wiederherstellung, bevor etwas zurückgespielt wurde (Sicherung
des jetzigen Stands, Konflikt, `ZUGANG_NICHT_BEENDET`), gilt die Freigabe bis zum selben Ablauf weiter. Die Leitung löst
sie in der Wiederherstellung mit `datenrettung: true` aus;
ohne gültige Freigabe 403 `DATENRETTUNG_FEHLT` (nichts zurückgespielt, nie still Variante B). Protokoll: Serverprotokoll
(Freigabe mit Raum, Betrieb, Marke, Verwalterkennung, Länge des Grunds; Wiederherstellung mit „Datenrettung mit
Betreiberfreigabe“) und Betriebsprotokoll (mit Grund). Der Wirkungsbeginn bleibt auch hier.

**Ist-Zeiten bei der Wiederherstellung (W94 F13, W96).** Eine gewöhnliche Wiederherstellung dreht keine Ist-Zeit zurück: Die
Erfassung (Ist-Zeiten samt Selbstauskünften und Entscheidungen) und die Stempel kommen ganz aus dem jetzigen Stand — geändert,
neu und gelöscht bleibt, wie es ist. Ein Stempel, den nur die Sicherung hat, kommt zurück (WP-06) und bringt seine Ist-Zeit
aus der Sicherung mit — kein Stempel ohne seine Ist-Zeit, sofern die Sicherung eine hat. Antwort (`istZeiten: { quelle: "jetzt",
anzahl, ausSicherung }`, `stempelOhneIst`), Betriebsprotokoll („n Ist-Zeit(en) aus dem aktuellen Stand behalten“, „n Stempel nur
in der Sicherung samt Ist-Zeit übernommen“, „n Stempel nur in der Sicherung ohne Ist-Zeit übernommen (die Sicherung hat keine)“)
und Serverprotokoll nennen die Zahlen getrennt (W104). Die **Datenrettung** ist der
einzige Weg, der Ist-Zeiten auf den Stand der Sicherung setzt: Freigabe und Protokoll nennen das ausdrücklich („Schichtmodelle
und Ist-Zeiten wie in der Sicherung“, Antwort der Freigabe `wirkung`); die Wiederherstellung meldet die Zahl der übernommenen,
also zurückgedrehten Ist-Zeiten (`istZeiten: { quelle: "sicherung", anzahl }`, Betriebs- und Serverprotokoll). Gestempelte Tage
folgen auch dort den heutigen Stempeln. **Folge:** Versehentlich gelöschte Ist-Zeiten lassen sich nur über die Datenrettung
zurückholen (Verwalter mit zweitem Faktor gibt sie frei, Ablauf oben) — mit ihr gehen aber alle Ist-Zeiten des Betriebs auf den
Stand der Sicherung zurück, auch Korrekturen und Entscheidungen seit der Sicherung. Vorher die Zahl prüfen (Trockenvergleich
der Sicherung mit dem jetzigen Stand) und danach Korrekturen seit der Sicherung erneut erfassen; einzelne Ist-Zeiten erfasst
die Leitung sonst gewöhnlich neu (Korrekturweg mit zweiter Person).

## 9. Preisversion: Buchungen und Tarifwechsel (W59, W62)

Betreiberentscheidung 04.12.2026 11:00 Nr. 2: Die Preisversion 24.11.2026 bleibt unverändert historisch; neue Buchungen nur unter der aktuell
freigegebenen Preisversion (`lib/preise.mjs`, `buchungPreisversionPruefen`), sonst 422 `PREISVERSION_NICHT_AKTUELL`. Als neue Buchung zählen neue
Einträge in `paketZustimmungen` oder `paketGrundlage` (W59) und — W62 — ein **Tarifwechsel** per Betreiber-PUT an einem gespeicherten Vertrag:
Tarifwechsel nur unter der aktuellen Preisversion, als konservative Auslegung der Betreiberentscheidung Nr. 2 (dem Betreiber zur Bestätigung vorgelegt).
Bestehende Verträge mit unverändertem Tarif bleiben unberührt; ein neuer Betrieb hat ohnehin die aktuelle Version. Vorgehen bei einem Vertrag unter
der alten Version: zuerst `POST /api/preisversion` (Wechsel mit Zustimmung), dann den Tarif ändern.

Seit `PREISVERSION_BE02` (**`2026-12-24`**, `server/lib/preise.mjs`: `AKTUELLE_PREISVERSION`) ist **`2026-12-24`** die aktuell gültige Preisversion für neue Verträge und Angebote (aktualisiert die Intelligence-Tarife auf Basis von `PREISVERSION_2027` = `2026-12-21`, laut Kommentar in `server/lib/preise.mjs` ab `BE-02` historisch). Die früheren Fassungen `2026-12-11` (Betreiberbeschluss 11.12.2026: Jahresrabatt 15 %, Pilotrabatt 20 % für zwölf Vertragsmonate, nie kombiniert, Tarifzuordnung T6/R7/R8) und `2026-12-19` sowie `2026-12-03` und `2026-11-24` sind historisch eingefroren (`HISTORISCHE_PREISVERSIONEN`); Verträge unter älteren Versionen behalten ihre Version, neue Buchungen und Tarifwechsel verlangen vorher den Wechsel mit
Zustimmung (`POST /api/preisversion`, wirkt ab dem Folgemonat). **Marktstart und Umsatzsteuer (`B-04`):** Geplanter Marktstart ist der **`01.02.2027`**. Steuerliche Vorgabe im Code ist die **Regelbesteuerung (`19 %` USt)** (`kleinunternehmer: false` in `server/lib/betreiberstammdaten.mjs` und `server/lib/rechnungsausgang.mjs`); `§ 19 UStG`-Zweige greifen nur noch bei ausdrücklich gesetztem `kleinunternehmer: true`. Rabatteingaben je Betrieb stehen in der Preisgestaltung (nur der Betreiber schreibt sie):
`preisgestaltung.jahresvorauszahlung = { ab }` (Jahresrabatt in den zwölf Monaten ab `ab`), `preisgestaltung.pilotrabatt = { nummer, seit }`,
`preisgestaltung.intelligence` (Tarif, Zustimmung, Zusatzpakete je Monat; `server/lib/intelligence-buchung.mjs`). Aufbau und Rechenwege:
`docs/acc45/PREISQUELLE-RECHENWEGE.md`. Es gibt weiterhin keinen Schreibweg, der Pakete oder Intelligence buchbar macht (`PAKET_FREIGABEN` leer).

## 10. Korrektur der eigenen Arbeitszeit (W78 F4)

Grundlage: `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md` F4 (R9: sperren statt zählen) mit den Präzisierungen des
Koordinators. Kein Schalter — die Regel gilt immer.

- **Gesperrt (403 `SELBSTKORREKTUR`):** die eigene Zeit direkt korrigieren (`/api/stempel-korrektur`), den eigenen Antrag
  genehmigen (`/api/korrektur-entscheiden`), jeweils auch als zweite Identität (gleiche Personalnummer, anderer Code), in einer
  anderen Rolle derselben Person und aus einem Zugang ohne Person; die eigene Ist-Erfassung über `PUT /api/bestand` oder den
  Teilweg ändern, anlegen oder löschen — auch an ungestempelten Tagen und im Stapel mit fremden Zeiten (dann wird nichts
  gespeichert). Ein Zugang ohne Person ändert dort keine Ist-Zeit von Leitung oder Planung. Platzhalterzugänge entscheiden
  weiter gar nicht (403 `platzhalter-zugang`). Der Import kennt keine Ist-Zeiten und Stempel.
- **Erlaubt:** den Korrekturantrag für die eigene Zeit stellen; ihn entscheidet eine **andere** aktive Person der Leitung oder
  Planung.
- **Ein-Personen-Betrieb** (keine andere aktive Person der Leitung oder Planung, Zweitidentitäten zählen nicht): Der Antrag
  bleibt „offen – Klärung“ (`selbstKlaerung: true` am Antrag, Hinweis in der Antwort). Es zählt die bisherige Ist-Zeit, der
  Originalstempel bleibt. Kein Automatismus, keine Freigabe durch Zeitablauf. Im Monatsabschluss ist die offene Klärung ein
  **Prüffall mit Hinweis** (409 `ABSCHLUSS_PRUEFFAELLE`, `offen.selbstKlaerungen`; mit „trotzdem“ abschließbar, der Verlauf
  trägt die Zahl) — sie sperrt nicht wie ein gewöhnlicher offener Antrag.
- **Betreiberfreigabe:** `POST /api/korrektur-betreiberfreigabe { mandantId, personId, datum, antragId, grund, zweifaktor }` —
  nur der Betreiber, frisch angemeldet, mit eingerichtetem zweitem Faktor und frischem Code in derselben Anfrage; Grund 20–300
  Zeichen (Rumpf vor dem Code geprüft). Nur, wenn heute keine andere Person entscheiden kann (sonst 409 `KEINE_KLAERUNG`);
  einmalig je Antrag; nicht im abgeschlossenen Monat. Am Stempel stehen „Betreiber“, Zeitpunkt und Grund (für die Leitung
  sichtbar); die Spur nennt Antrag, Betrieb und Korrekturkennung, nicht den Grund.
- **Bestand:** Ältere Korrekturen mit den Kennzeichen `selbstfreigabe` bzw. `selbstfreigabeMoeglich` (W67) bleiben unverändert
  und werden im Monatsabschluss weiter gezählt.
- **Grenzen:** Die Klärung wird beim Stellen des Antrags festgestellt; kommt später eine zweite Person hinzu, entscheidet sie den
  Antrag regulär (der Betreiberweg antwortet dann 409 `KEINE_KLAERUNG`). Die Monatsabschluss-Oberfläche zeigt die Klärung im
  Text des Prüffalls beim Abschließen, nicht als eigenen Vermerk im Verlauf (keine neue Komponente).
- **Nacharbeit (Opus „ja nach Korrektur“):**
  - *Neu angelegte oder umnummerierte Zweitidentität:* Über die Zeit einer Person, die selbst entscheidet (Leitung, Planung),
    entscheidet nur, wessen Person (Serverstempel `angelegtAm`) **und** persönlicher Zugang mit eingerichtetem zweitem Faktor
    (kein Platzhaltercode) seit mindestens 30 Tagen bestehen — wie bei der Lohnfreigabe. Sonst 403 `ENTSCHEIDENDE_NEU` beim
    Genehmigen (Korrekturantrag, Selbstauskunft), bei der direkten Korrektur und beim Speichern der Ist-Zeit; für die
    Ein-Personen-Erkennung zählt die Person nicht (Klärung, Betreiberweg). Eine geänderte Personalnummer beginnt die 30 Tage neu
    (`angelegtAm` wird „jetzt“). Ohne Stempel (Altbestand) gilt eine Person als zu neu (fail-closed).
  - *Selbstauskunft im Ein-Personen-Betrieb:* derselbe Betreiberweg `POST /api/korrektur-betreiberfreigabe` mit der Kennung der
    Selbstauskunft als `antragId` — zweiter Faktor, Grund, einmalig, am Antrag sichtbar (`entschieden.durch` „Betreiber“,
    `entschieden.betreiberFreigabe.grund`).
  - Personalnummern werden für die Zweitidentität wie bei der Eindeutigkeitsprüfung verglichen (getrimmt, ohne Groß-/Kleinschreibung).
  - Ein Stapel mit der eigenen Zeile wird ganz abgewiesen; die Oberfläche zeigt „Eigene Zeit: bitte Korrektur beantragen“ als
    Grund (Leiste „Regel“). Die übrigen Zeilen werden nicht gespeichert (der Speicherweg ist ganz oder gar nicht).
  - Ein verbrauchter Faktor-Code vor 404/`KEINE_KLAERUNG` bleibt bewusst so (gegen Code-Proben).

## 11. Betreiberwerte außerhalb des Repositorys

Werkzeuge, die einen Zugang oder einen Ablageort des Betriebs brauchen, enthalten im Repository nur neutrale Beispielwerte. Der
Betreiber setzt die echten Werte in seiner eigenen Umgebung (Profil der Shell oder eine Datei außerhalb des Repositorys, nicht
versioniert, nur für den Betreiber lesbar); sie gehören nicht in Tests, Beispiele, Skriptköpfe oder Berichte des Repositorys.

| Variable | Wirkung | Vorgabe im Repository |
|---|---|---|
| `CENTRIC_VM_SSH` | SSH-Alias des Messziels (Eintrag in `~/.ssh/config`) für `werkzeug/vps-messung/vorlage-pruefen.mjs` | `mess-ziel` |
| `CENTRIC_VM_BASIS` | Messordner auf dem Server (Name beginnt mit `centric-vm`); auf dem Server ohne Angabe der Ordner oberhalb von `kit/` des übertragenen Pakets | `/opt/apps/centric-vm-beispiel` |
| `CENTRIC_VM_ABLAGE` | Ablage auf dem Lenovo für Freigabevorlage und Ergebnisse (mit `~/` beginnend, nicht im Repository) | `~/vertraulich` |
| `CENTRIC_VM_VORLAGE` | Ort der Freigabevorlage auf dem Lenovo (mit `~/` beginnend, endet auf `.md`, nicht im Repository) | `~/vertraulich/vps-messung-vorlage.md` |
| `CENTRIC_INDIVIDUAL_STAFFELN_DATEI` | Optionaler absoluter Pfad zu einer geschützten Server-JSON-Datei mit internen Individual-Staffeln (kein Symlink, in Produktion ohne Gruppen-/Welt-Leserechte, `<= 16 KiB`; Vorgabe `[]` fail-closed: ab 1.299 €/Mon., Preis auf Anfrage) | leer (`[]`) |
| `ALARM_REPO` (`sicherung-alarm.env` des Sicherungsalarms auf dem Server) | Pfad des Sicherungsarchivs; Pflicht, sobald `ALARM_LAGEBERICHT_VEROEFFENTLICHEN=ja` | `$HOME/sicherungsarchiv` (Platzhalter) |

Die Freigabevorlage der VPS-Messung wird mit den echten Werten aus einer Mustervorlage erzeugt und mit denselben Werten geprüft
(`vorlage-pruefen.mjs <Vorlage>`). Das Erzeugen ist ein einziger Aufruf:
`node werkzeug/vps-messung/vorlage-erzeugen.mjs --quelle <Muster> --ziel <Vorlage> --bild <Messbild>` (optional `--datum JJJJ-MM-TT`).
Das Werkzeug setzt Marke, Befehlsblöcke (Ausgabe von `ablauf.sh --trocken`), ssh-Zeilen und Messplan-Tabelle aus dem aktuellen Stand
ein, gleicht das Ergebnis mit demselben Abgleich wie `vorlage-pruefen.mjs` ab und schreibt erst danach (atomar; die bisherige Datei
bleibt als `<Vorlage>.vorher`). Bei einer Abweichung entsteht keine Datei. Es schreibt nur in die Ablage `CENTRIC_VM_ABLAGE` oder in das
Temp-Verzeichnis, nie ins Repository, und gehört nicht zum Kit (es ändert die Prüfsumme des Pakets nicht). Mustervorlage und
Vorlage liegen außerhalb des Repositorys. Jede Änderung an einer Kitdatei (`KIT_DATEIEN` in `werkzeug/vps-messung/paket.mjs`) ändert
die Prüfsumme des Pakets: Die Vorlage ist dann neu zu erzeugen und zu prüfen. Die Prüfung ist mit jedem gültigen Wert gleich streng;
ein ungültiger Wert (etwa mit Leerzeichen) bricht sie ab.

**Abweichungen zum früheren Verhalten (ehrlich, K2-Nachbesserung 15.12.2026):**
- `werkzeug/vps-messung/ablauf.sh` leitet den Messordner ohne `CENTRIC_VM_BASIS` jetzt aus dem Ort des Skripts ab (Ordner oberhalb von
  `kit/`, dessen Name mit `centric-vm` beginnt); sonst gilt der neutrale Beispielwert statt des früher fest eingetragenen Ordners. Im
  vorgesehenen Paketaufbau ergibt sich derselbe Pfad wie bisher. Liegt das Kit anders und ist die Variable nicht gesetzt, legt `anlegen`
  einen Beispielordner an; die Schutzprüfung (`basis_pruefen`: Name mit `centric-vm`, nie der Produktionsordner, kein `..`) bleibt.
- `vorlage-pruefen.mjs` prüft `CENTRIC_VM_BASIS` jetzt nach derselben Regel wie `ablauf.sh` (`pruefungen/vps-messung.test.js` vergleicht
  beide); bisher genügte jeder absolute Pfad. Ein abweichender Wert bricht das Werkzeug beim Laden ab.
- `ALARM_REPO` in `werkzeug/sicherung-alarm/server-lauf.sh` ist ein **Platzhalter** (`$HOME/sicherungsarchiv`), kein echter Pfad. Ohne
  `sicherung-alarm.env`-Eintrag und ohne dort vorhandenes Archiv wird der Lagebericht nicht veröffentlicht (`ALARM_LAGEBERICHT_VEROEFFENTLICHEN=ja`
  bleibt dann wirkungslos, es fällt nur über den Totmann auf). Bei der Einrichtung ist `ALARM_REPO` zu setzen und zu prüfen.
- Die Prüfung der echten Freigabevorlage in `pruefungen/vps-messung.test.js` läuft nur, wenn die Vorlage gefunden wird (`VPS_VORLAGE`
  oder `CENTRIC_VM_ABLAGE`); sonst meldet der Lauf „NICHT GEPRÜFT“ und weist den Test als übersprungen aus. Eine nicht geprüfte Vorlage
  ist keine geprüfte: Vor jeder VPS-Messung die Werte setzen, die Vorlage neu erzeugen und den Test mit gefundener Vorlage grün sehen.

## 12. Planvorschlag (automatische Dienstplanung)

Stand 17.12.2026. Der Planvorschlag rechnet vollständig lokal im Server (kein externer Anbieter, kein Netzabruf); er schlägt
Einteilungen vor und schreibt nichts, bevor eine Person der Leitung oder Planung sie ausdrücklich übernimmt.

### 12.1 Wo und für wen

- **Menü:** Planen > Monatsplan, Fläche „Planvorschlag übernehmen“ (`src/ansichten/planer-vorschlag.jsx`). Schalter und Betriebsmodus:
  Einstellungen, Abschnitt des Planers (`src/ansichten/planer-steuerung.jsx`).
- **Rollen:** Leitung und Planung des Betriebs sehen und bedienen die Fläche; nur die Leitung schaltet. Schichtverantwortung,
  Mitbestimmungsvertretung und Beschäftigte sehen sie nicht, die Demo nie. Entschieden wird am Server (`planerAktionErlaubt`,
  `server/lib/planer-aktion.mjs`): Recht `plan.edit.all`, Betrieb und Raum aus der Sitzung, nie aus der Anfrage.
- **Ablauf:** „Vorschlag erstellen“ (Berechnung im Hintergrund, abbrechbar) → Liste mit Erfüllungsbericht → Einteilungen auswählen →
  „Auswahl prüfen“ (nichts geschrieben) → „Übernahme bestätigen“ (ein Schreibvorgang). Zurücknehmen in derselben Fläche bis sieben Tage
  nach Monatsende. Beschäftigte werden dabei nicht benachrichtigt; die Planfreigabe bleibt ein eigener Schritt.

### 12.2 Voraussetzungen und Schalter

| Ebene | Schalter | Wirkung |
|---|---|---|
| Programm | `PLANER_AN` (`server/lib/engine/planer.mjs`, an) | Notschalter: `false` sperrt Vorschlag und Übernahme für alle Betriebe (`planer-nicht-freigegeben`); Rücknahmen bleiben möglich. Änderung nur per Auslieferung. |
| Betreiber | `CENTRIC_KI_NOTSCHALTER` (Abschnitt 2) | hält alle Intelligence-Funktionen an, auch den Planer. |
| Betrieb | Intelligence-Steuerung: Hauptschalter, Frage nach der Mitbestimmungsvertretung, Schalter „Planer für diesen Betrieb“, Betriebsmodus | ohne alle vier gibt es keinen Vorschlag; die Fläche nennt den fehlenden Punkt. Auch im Modus „Automatisch“ wird nie von selbst übernommen. |
| Betrieb | Pause der Intelligence | hält den Planer an (auch ein unlesbarer Pausenstand). |
| Monat | Planungsreife | ein nicht planungsreifer Monat bekommt keinen Vorschlag, sondern die Liste der fehlenden Voraussetzungen. |
| Monat | Sichtbarkeit | ein Monat, den Beschäftigte schon sehen, wird nicht geändert (`monat-veroeffentlicht`, `plan-sichtbar`); dafür gibt es den Entwurfsweg. |

### 12.3 Was der Vorschlag tut und was nie

- Er setzt nur zusätzliche Einteilungen für Personen ohne Dienst an dem Tag. Bestand, Abwesenheiten und Angeheftetes bleiben unverändert.
- Je Person bis zum vertraglichen Monatssoll (anteilig nach den Tagen ohne Abwesenheit), darüber höchstens drei Dienste Mehrarbeit
  (Teilzeit im Verhältnis des Solls). Die Dienste einer Person werden über den Monat verteilt (Takt); das gilt seit dem 17.12.2026 auch
  für die Schritte nach dem Aufbau (Umbesetzen, Ausgleichen, Übergeben und Tauschen).
- Jede Einteilung besteht dieselbe Einsatzprüfung wie eine Einteilung von Hand (Ruhezeit, Dienste in Folge, Nachtfolge, freie Sonntage,
  Ersatzruhe, Vorgaben des Betriebs) und am Ende eine vollständige Nachprüfung. Fällt sie durch, schlägt der Planer nichts vor.
- Stundenkonto (Betreiberentscheidung 15.12.2026, `server/lib/kontogrenzen.mjs`): Die Ausgleichsgrenze (`einstellungen.ausgleichGrenze`,
  sonst 40 h) ist eine Warnschwelle, also ein Hinweis ohne Sperre. Eine harte Grenze (`einstellungen.kontoGrenzeHart`, Eingabe im Regelwerk,
  leer = keine) sperrt Mehrarbeit im Vorschlag immer: Kein Konto liegt durch den Vorschlag am Monatsende darüber. Ohne harte Grenze bleibt es
  beim bisherigen Verhalten (die Ausgleichsgrenze hält Mehrarbeit zurück, sobald der Betrieb die Mehrarbeit eingestellt hat). Eine harte Grenze
  sperrt weder die Einteilung von Hand noch Ist-Zeiten; die Überschreitung wird in Konto und Anzeige als solche benannt.
- Soll, Feiertag und Abwesenheit (`server/lib/monatssoll.mjs`): Die Vertragsstunden sind maßgeblich, Schichtfolge oder Arbeitszeitverteilung
  verteilen sie nur. Bezahlte Abwesenheit (Urlaub, Krank, Schulung, Sonstiges) schreibt das Tagessoll des Tags gut; Freizeitausgleich und
  Freistellung schreiben nichts gut; rechtlich nicht geprüfte Arten bleiben ungeklärt und werden gezählt. Standard am Feiertag: An einem
  Arbeitstag des Modells entfällt das Soll (eine Abwesenheit schreibt dort nichts zusätzlich gut), an einem freien Tag wirkt er nicht. Eine
  abweichende Regel des Betriebs steht in `einstellungen.feiertagsregel` (Eingabe im Regelwerk). Abgeschlossene Monate bleiben unverändert.
- Eine Stelle, die er nicht besetzen kann, bleibt offen und trägt einen Grund (Erfüllungsbericht: Wo, Warum, Wegen).

### 12.4 Rechengrenzen

Ein Lauf hat zwei feste Budgets (`PLANER_STANDARD`, `server/lib/engine/planer.mjs`): Aufwand in Personenprüfungen und Planbefunde in
Personentagen (`PLANBEFUND_GRENZE`). Dazu gilt die Höchstzahl von 2000 Einteilungen je Vorschlag — mehr nimmt eine Übernahme nicht an
(`UEBERNAHME_GRENZE`, `PLANER_EINTEILUNGEN_HOECHST`). Reicht ein Budget nicht oder ist die Höchstzahl erreicht, endet der Lauf mit
dem bis dahin geprüften Ergebnis; die übrigen Stellen bleiben offen mit dem Grund „Rechenaufwand“ (Kennung `aufwand`). Das ist kein
Fehler: Nach der Übernahme setzt ein weiterer Vorschlag auf dem übernommenen Stand auf.

Seit dem 17.12.2026 behält der Planer Zwischenergebnisse über die Rechenschritte (Besetzung unveränderter Tage, Arbeitstage und
Ersatzruhe je Person, fertiger Plan in der Nachprüfung). Messung mit erfundenen Betrieben ohne Schichtfolge, also mit leerem Monat
(`node werkzeug/messung-planqualitaet.mjs`, Lage „gross“; Entwicklungsrechner, ein Lauf):

| Größe des Klinikbetriebs | gesetzt vorher | gesetzt jetzt | Stellen mit Grund `aufwand` vorher → jetzt |
|---|---|---|---|
| einfach | 834 (Planbefunde zu 91 % verbraucht) | 834 (zu 66 %) | 0 → 0 |
| doppelt | 928 | 1756 | 93 → 0 |
| dreifach | 975 | 1968 | 93 → 93 (Höchstzahl je Vorschlag fast erreicht; zweiter Lauf nach der Übernahme) |

Die Laufzeit blieb im Sekundenbereich (dreifache Größe rund sieben Sekunden); die Grenze je Auftrag ist `CENTRIC_PLANER_LAUFZEIT_MS`
(Abschnitt 2, Vorgabe 60 Sekunden). Ein Betrieb mit Schichtfolge hat nur die Lücken aus Abwesenheiten zu füllen und liegt weit darunter.

### 12.5 Meldungen und Abhilfe

| Kennung | Bedeutung | Abhilfe |
|---|---|---|
| `planer-nicht-freigegeben` | Notschalter `PLANER_AN` aus | Auslieferung mit eingeschaltetem Planer; bis dahin kein Vorschlag. |
| `planer-ausgelastet` | Warteschlange des Rechenpools voll | später erneut; Grenzen `CENTRIC_PLANER_*` (Abschnitt 2). |
| `planer-zeitueberschreitung` | Auftrag über der Höchstlaufzeit beendet, nichts geändert | erneut versuchen; bei Wiederholung `CENTRIC_PLANER_LAUFZEIT_MS` prüfen (Speicherbudget der Planer-Variablen beachten). |
| `planer-bestand-zu-gross` | Bestand über der Bytegrenze der Warteschlange | `CENTRIC_PLANER_WARTESCHLANGE_MB` prüfen. |
| `auswahl-zu-gross` | mehr als 2000 Einteilungen in einer Übernahme | kleinere Auswahl; neue Vorschläge überschreiten die Zahl nicht mehr. |
| `monat-veroeffentlicht`, `plan-sichtbar` | Beschäftigte sehen den Monat schon | Entwurfsweg bzw. Planfreigabe. |
| Bericht „Rechenaufwand für diesen Monat ist zu groß“ | nur der Erfüllungsbericht fehlt; der Vorschlag gilt | Vorschlag übernehmen oder kleinere Auswahl prüfen. |

Vorschläge liegen nur im Arbeitsspeicher des Servers (höchstens 24 Stunden, gebunden an Raum, Betrieb, Person und Monat); ein
Neustart verwirft sie, übernommen ist dann nichts. Rücknahme-Datensätze liegen am Betrieb und überstehen den Neustart.

### 12.6 Prüfungen

- Rechenkern: `npx vitest run pruefungen/intelligence-planer-kern.test.js pruefungen/intelligence-planer-soll.test.js`.
- Oberfläche (isoliert, nur loopback): `werkzeug/isoliert.sh --zeit 1800 -- npx playwright test e2e/intelligence-planer.spec.mjs --project=390x844 --trace off`
  (ebenso `intelligence-planer-monatswechsel`, `intelligence-planer-verbessern`, `intelligence-planer-verbessern-uebernahme`; Seed `e2e/planer-seed.mjs`).

### 12.7 Zusätzliche optionale Schalter (Wave-25H, Vorgabe: AUS)

| Variable | Vorgabe | Wirkung |
|---|---|---|
| `CENTRIC_KI_MODUS` | `aus` | Prozessschalter für den Intelligence-Adapter (`an` nur bei expliziter Freigabe; sonst fail-closed). |
| `CENTRIC_KI_NACHTLAUF_AN` | `0` | Optionaler Nachtlauf-Takt für F4/F11/F12 (`1` nur zusammen mit `CENTRIC_KI_MODUS=an` und offenem BE-02-Gate). |
| `CENTRIC_KI_BQ_NETZ_FREIGABE` | `0` | Optionales Netz-Opt-in (`1`) für den BigQuery-Cloud-Billing-Abgleich (`google-abgleich.mjs`, W-KIM-03); sonst fail-closed aus. |
| `CENTRIC_KI_BQ_PROJEKT_ID` | leer | Optionale GCP-Projekt-ID für den BigQuery-Abgleich (`google-abgleich.mjs`). |
| `CENTRIC_KI_BQ_DATASET` | leer | Optionales BigQuery-Dataset für den Google-Cloud-Billing-Export (`google-abgleich.mjs`). |
| `CENTRIC_KI_BQ_TABELLE` | leer | Optionale BigQuery-Exporttabelle (`google-abgleich.mjs`). |
| `CENTRIC_KI_BQ_REGION` | leer | Optionale BigQuery-Region (`google-abgleich.mjs`). |
| `CENTRIC_KI_BQ_MAX_BYTES_BILLED` | Vorgabe | Byte-Deckel je BigQuery-Abfrage gegen unerwartete Kosten (`google-abgleich.mjs`). |
| `CENTRIC_KI_BQ_SA_JSON` | leer | Optionales Service-Account-JSON (nur Server-`.env`, nie im Repo, nie ausgeben). |
| `CENTRIC_PERSONALANSATZ_AN` | `false` | Schaltet `POST /api/personalansatz` (F10/F14, rein deterministisch, 0 LLM-Aufrufe) bei genau `true` frei. |
| `CENTRIC_PSP_WEBHOOK_AN` | `0` | Schaltet `POST /api/psp-webhook` (Funktion 66, HMAC-SHA256) bei genau `1` frei; sonst `404`. |
| `CENTRIC_PSP_WEBHOOK_GEHEIMNIS` | leer | Gemeinsames HMAC-Geheimnis für `POST /api/psp-webhook` (≥ 24 Zeichen, nach `.trim()` einheitlich für Prüfung/HMAC/Schwärzung, nur in Server-`.env`, nie im Repo). |
| `CENTRIC_PSP_ANBIETER_ID` | `psp-http-neutral` | Anbieterkennung für den neutralen PSP-HTTP-Transport (`server/lib/zahlungs-http-transport.mjs`, Funktion 66; fail-closed ohne `LIVE_ZAHLUNG_FREIGEGEBEN=true`, `BUCHUNG_AKTIV=true` und bestandenes `liveZahlungVoraussetzungenPruefen().ok`). |
| `CENTRIC_PSP_BASIS_URL` | leer | HTTPS-Basis-URL des Zahlungsdienstleisters (`server/lib/zahlungs-http-transport.mjs`, Funktion 66; leer = kein Versand, fail-closed). |
| `CENTRIC_PSP_API_SCHLUESSEL` | leer | API-Schlüssel des Zahlungsdienstleisters (`server/lib/zahlungs-http-transport.mjs`, Funktion 66; nur Server-`.env`, nie im Repo). |
| `CENTRIC_PSP_AUTH_KOPF` | leer | Optionaler eigener HTTP-Authentifizierungskopf für den neutralen PSP-HTTP-Transport (`server/lib/zahlungs-http-transport.mjs`, Funktion 66; ohne Präfix `Bearer `; leer = Standard `authorization: Bearer <Schlüssel>`). |

### 12.8 Bankanbindung (W12-KONFIG, Vorgabe: `aus` — harte Code-Sperren geschlossen)

Die optionale Bankanbindung (`server/lib/bank/bank-konfig.mjs`) bleibt im Standard strikt auf `aus` (fail-closed).
**Wichtig:** Alle vier Zahlungs-/Buchungssperren (`LIVE_ZAHLUNG_FREIGEGEBEN`, `SEPA_AUTO_EINZUG_ERLAUBT`, `BUCHUNG_AKTIV`, `SELBSTBUCHUNG_FREIGEGEBEN`) stehen im Fail-Closed-Standard unverändert auf `false` und werden zentral über `server/lib/betreiber-freigaben.mjs` dynamisch zur Laufzeit ausgewertet (Rangfolge: Not-Aus → Betreiber-Snapshot → Umgebungsvariable → Default `false`; siehe Abschnitt 13.3). Auch `CENTRIC_BANK_MODUS=produktiv` schlägt fail-closed fehl, solange die zugehörige Freigabe `false` ist oder der Not-Aus greift. Keine echten Kennungen, IBANs, Gläubiger-IDs oder Schlüssel im Repository ablegen.

| Variable | Vorgabe | Wirkung |
|---|---|---|
| `CENTRIC_BANK_MODUS` | `aus` | Betriebsmodus (`aus`, `test` oder `produktiv`; sonst Validierungsfehler, fail-closed). |
| `CENTRIC_BANK_PROFIL` | leer | Bankprofil (derzeit ausschließlich `grenke_business`; Pflicht bei `test`/`produktiv`). |
| `CENTRIC_BANK_PROTOKOLL` | leer | Übertragungsprotokoll (`ebics30` oder `fints`; Pflicht bei `test`/`produktiv`). |
| `CENTRIC_BANK_HOST_URL` | leer | HTTPS-Host-URL für EBICS 3.0 (nur HTTPS, ohne Zugangsdaten/Query/Hash, SSRF-geschützt; Pflicht bei `ebics30`). |
| `CENTRIC_BANK_HOST_ID` | leer | Bankseitige EBICS-HostID (1–35 ASCII-Zeichen; Pflicht bei `ebics30`). |
| `CENTRIC_BANK_PARTNER_ID` | leer | Bankseitige EBICS-PartnerID (1–35 ASCII-Zeichen; Pflicht bei `ebics30`). |
| `CENTRIC_BANK_USER_ID` | leer | Bankseitige EBICS-UserID (1–35 ASCII-Zeichen; Pflicht bei `ebics30`). |
| `CENTRIC_BANK_GLAEUBIGER_ID` | leer | Bundesbank-Gläubiger-ID (EPC MOD-97 geprüft; Pflicht bei `test`/`produktiv`, nie im Fehlertext ausgegeben). |
| `CENTRIC_BANK_IBAN` | leer | Geschäftskonto-IBAN (ISO 13616 / MOD-97 geprüft; Ausgabe ausschließlich maskiert, Pflicht bei `test`/`produktiv`). |
| `CENTRIC_BANK_FINTS_URL` | leer | Alternative HTTPS-URL für FinTS-Fallback (nur HTTPS, SSRF-geschützt; Pflicht bei `fints`). |
| `CENTRIC_BANK_FINTS_BLZ` | leer | 8-stellige Bankleitzahl für FinTS-Fallback (Pflicht bei `fints`). |
| `CENTRIC_BANK_FINTS_BENUTZER` | leer | Benutzerkennung für FinTS-Fallback (Pflicht bei `fints`). |
| `CENTRIC_BANK_FINTS_PRODUKT_ID` | leer | FinTS-Produktregistrierungsnummer (Pflicht bei `fints`). |
| `CENTRIC_BANK_MAX_TX_JE_DATEI` | `500` | Konservative Obergrenze für Transaktionen je Einreichungsdatei (1 bis 10000). |
| `CENTRIC_BANK_MAX_BETRAG_CENT_JE_DATEI` | `2500000` | Konservative Obergrenze in Cent je Einreichungsdatei (1 bis 50000000). |
| `CENTRIC_BANK_VEU_PFLICHT` | `true` | Verteilte Elektronische Unterschrift (VEU); im Modus `produktiv` zwingend `true`. |
| `CENTRIC_BANK_SIDECAR_URL` | leer | Optionale HTTPS-URL (Loopback auch HTTP) des Bank-Sidecar-Adapters (`server/lib/bank/bank-sidecar-treiber.mjs`; SSRF-/Allowlist-geprüft, ohne Redirects). |
| `CENTRIC_BANK_SIDECAR_ALLOWLIST` | leer | Optionale Host-Allowlist für ausgehende Bank-Sidecar-Anfragen (fail-closed ohne Treffer). |
| `CENTRIC_BANK_SIDECAR_TOKEN` | leer | Optionales Token für den Bank-Sidecar (mind. 16 Zeichen ohne Steuerzeichen; nur Server-`.env`, nie im Repo). |
| `CENTRIC_BANK_SIDECAR_TIMEOUT_MS` | `15000` | Zeitgrenze für Bank-Sidecar-Anfragen in ms (`500`–`60000` ms). |

**Aktivierungsschritte für den Betreiber (erst nach Abschluss aller 8 bankseitigen Voraussetzungen):**
1. Alle Punkte aus `bankAnschlussVoraussetzungen()` bankseitig bestätigen lassen (Kontoeröffnung GRENKE Business Einzelunternehmen, Bundesbank Gläubiger-ID, EBICS-3.0-Freischaltung samt Host-URL/HostID/PartnerID/UserID, INI/HIA/H3K-Schlüsselinitialisierung inkl. Freigabebrief, VEU-Unterschriftsklasse, Datei-/Betragslimits, `camt.054`-Einzelauflösung von Sammelgutschriften, FinTS-Fallback-Bestätigung).
2. Werte ausschließlich in der Server-`.env` (Rechte 600, nie im Repo) hinterlegen und zuerst mit `CENTRIC_BANK_MODUS=test` über `bankKonfigAusUmgebung()` prüfen.
3. Vor einem Produktivbetrieb müssen alle vier Freigabeschalter (`LIVE_ZAHLUNG_FREIGEGEBEN`, `SEPA_AUTO_EINZUG_ERLAUBT`, `BUCHUNG_AKTIV`, `SELBSTBUCHUNG_FREIGEGEBEN`) bewusst und mit dokumentierter Begründung über das zentrale 2FA-Freigabemodul (`/api/betreiber/freigaben`, Abschnitt 13.3) oder explizite Umgebungskonfiguration freigegeben werden; alle Defaults bleiben fail-closed `false`.

## 13. Track B: Rechnungsautomatisierung & Excel-V4-Ablösung (W-R01 bis W-R24)

> **Abgrenzung:** Dieser Abschnitt beschreibt ausschließlich **Track B** (interne Betreiber-Abrechnung, Bankabgleich und Excel-V4-Ablösung, `W-R01` bis `W-R24`). Track B ist **strikt getrennt** vom 160-Funktionen-Register. Budget für freiwillige externe Prüfungen: dauerhaft **`0,00 €`**. Zurückgestellte Punkte `A1–A6` werden hier nicht wieder geöffnet oder angefordert.

### 13.1 Endpunkte, 2FA-/Betreiberpflicht & Fail-Closed-Defaults

Beide Endpunktgruppen akzeptieren ausschließlich `arbeitssitzungLesen` (keine Legacy-Sitzung), sperren `demo`, `support`, `nurSicherung`, `intelligence`, `platzhalter` sowie alle Nicht-Betreiberrollen (`401`/`403`), verlangen bei aktiver `betreiberPflicht()` eine 2FA-Sitzung auch lesend sowie auf **jedem schreibenden `POST`** einen frischen zweiten Faktor (`betreiberFaktorFrisch`), prüfen CSRF (`herkunftErlaubt`), Rate-Limit (`bremse`) und JSON-Tiefe und blockieren Schreibvorgänge in raumgebundenen QA-Sitzungen (`403 QA_RAUM_SCHREIBGESPERRT`). Details stehen in [RECHTEMATRIX.md](../RECHTEMATRIX.md).

- **`/api/abrechnung/*`** (`server/funktionen/abrechnung.mjs`, 12 Endpunkte: `uebersicht`, `kunden`, `vertraege`, `angebote`, `rechnungen`, `rechnungslauf`, `dokumente`, `mahnwesen`, `korrekturen`, `ausnahmen`, `excel-import`, `export`): Mutationen serialisiert über `unterRaumsperre("@abrechnung", ...)`, RMW-Zugriffe auf `abrechnung:buchhaltung:zustand` zusätzlich über den gemeinsamen Sperrschlüssel `unterRaumsperre("@abrechnung-zustand", ...)`. Defaults: `JSON_MAX_BYTES = 64 KiB`, `EXCEL_IMPORT_MAX_BYTES = 1 MiB` (JSON-Rumpf), `DOWNLOAD_MAX_BYTES = 2 MiB`; erlaubte Modi ausschließlich `vorschau`, `test`, `entwurf`, `simulation`, `trockenlauf`, `aus` — Live-/Außenwirkungs-Aktionen antworten fail-closed mit `403 LIVE_GESPERRT`.
- **`/api/bank-abgleich/*`** (`server/funktionen/bank-abgleich.mjs`, 5 Endpunkte: `uebersicht`, `status`, `import`, `lauf-vorbereiten`, `klaeren`): Serialisierung über `unterRaumsperre("@bank-abgleich", ...)` bzw. den gemeinsamen Sperrschlüssel `unterRaumsperre("@abrechnung-zustand", ...)` für Synchronisationen in `abrechnung:buchhaltung:zustand`. Importformate: `camt.052`, `camt.053`, `camt.054`, `pain.002`, `csv` (`JSON_MAX_BYTES = 64 KiB`, `XML_MAX_BYTES` / `CSV_MAX_BYTES = 512 KiB`, `IMPORT_JSON_MAX_BYTES = 768 KiB`). Ohne Parser fail-closed (`503 PARSER_NICHT_VERFUEGBAR`), Live-Übertragungen immer `403 LIVE_GESPERRT`; keine Klartext-IBANs, BICs oder Geheimnisse in Zustand, Logs oder Antworten.

### 13.2 `excel-v4-import` (Vorschau, Persistenz, Dublettenschutz, TTL & Byte-Budget)

Modul: `server/lib/abrechnung/excel-v4-import.mjs` hinter `POST /api/abrechnung/excel-import`.

- **Vorschau (`aktion: "vorschau"`):** Abhängigkeitsfreier ZIP-/XLSX-Leser (`node:zlib` + `node:crypto`, nur `stored`/`deflate`, kein ZIP64, keine Verschlüsselung, Pfad-Traversal-Schutz) und linearer XML-Parser (fail-closed bei `<!DOCTYPE`, `<!ENTITY`, `<!ATTLIST`, Tieflimit `32`, Knotenzahl `500 000`). Auswertung der 15 Blätter (`V4_BLAETTER_15`) mit BE-02-Vorrang (`server/lib/preise.mjs`), SHA-256-`quelleHash` und Abgleich gegen `abrechnung:kunden:zustand` / `abrechnung:vertraege:zustand`; Ablage unter `abrechnung:excel-vorschauen`.
- **Persistenz (`aktion: "uebernehmen"`):** Erfordert geprüfte `vorschauId`, `vorschauBestaetigt: true` und `modus: "test"` (`modus: "produktiv"` → `403 LIVE_GESPERRT`). Läuft serialisiert unter `unterRaumsperre("@abrechnung-excel-import")` mit Rollback via `snapshotZuruecksetzen` bei Speicherfehler (`503 EXCEL_IMPORT_SPEICHERFEHLER` / `EXCEL_IMPORT_ROLLBACK_FEHLER`). Gespeicherte Einträge werden mit `importQuelle: "excel-v4"` und `istTestimport: true` markiert.
- **Dublettenschutz & Idempotenz:** Prüfung gegen Bestand und innerhalb des Batches anhand `mandantId`, `kundenNummer`, `name_plz`, `vertragId` und `angebotId`; widersprüchliche `mandantId`-Verknüpfungen brechen fail-closed mit `422 EXCEL_REFERENZ_UNGUELTIG` ab. Wiederholter Aufruf für eine bereits übernommene Vorschau (`uebernommen === true`) liefert idempotent `ausgefuehrt: false`, `bereitsUebernommen: true`.
- **Byte-Budget & Aufbewahrung/TTL:** HTTP-Routenlimit `EXCEL_IMPORT_MAX_BYTES = 1 MiB` JSON-Rumpf (Client-seitiges Rohdatei-Limit `.xlsx` max. `740 KiB` wegen Base64-Overhead; Bibliotheksgrenzen: `MAX_XLSX_BYTES = 16 MiB`, `MAX_ZIP_ENTRIES = 256`, `MAX_ENTRY_DECOMPRESSED_BYTES = 16 MiB`, `MAX_TOTAL_DECOMPRESSED_BYTES = 64 MiB`, `MAX_COMPRESSION_RATIO = 100`). Für `abrechnung:excel-vorschauen` gelten `MAX_IMPORT_VORSCHAUEN = 20`, eine Ablauf-TTL `IMPORT_VORSCHAU_TTL_MS = 24 h` sowie ein Serialisierungs-Byte-Budget `IMPORT_VORSCHAU_MAX_BYTES = 400 KiB` (abgelaufene bzw. älteste Einträge werden verdrängt). Davon getrennt gilt im Rechnungslauf-Scheduler (`server/lib/abrechnung/rechnungslauf-planer.mjs`) die Lease-TTL `RECHNUNGSLAUF_LEASE_TTL_MS = 10 Minuten` (`Europe/Berlin`, max. `12` Nachholmonate).

### 13.3 Zentrale Betreiber-Freigabeschalter (dynamisch, Fail-Closed)

Alle 13 kommerziellen, zahlungsbezogenen und rechtlichen Freigabeschalter werden zentral über `server/lib/betreiber-freigaben.mjs` dynamisch zur Laufzeit ausgewertet — mit unverändertem Fail-Closed-Default (`false` bzw. `null`, keine erfundenen Freigaben). Der globale Snapshot (`globalThis.__CENTRIC_BETREIBER_FREIGABEN__`) wird beim Serverstart sowie bei jedem Aufruf von `GET`/`POST /api/betreiber/freigaben` aus dem Store-Schlüssel `"betreiber-freigaben"` geladen und gegen die SHA-256-Hashkette samt Replay-Prüfung verifiziert.

**Auswertungsrangfolge (immer dynamisch zur Laufzeit):**
1. **Not-Aus** (`snapshot.notAus === true`, `CENTRIC_BETREIBER_FREIGABEN_NOTAUS` = `true` oder beschädigte Hashkette / Lesefehler) → immer `false` bzw. `null`.
2. **Betreiber-Snapshot** (`globalThis.__CENTRIC_BETREIBER_FREIGABEN__`, gesetzt über `POST /api/betreiber/freigaben` mit frischer Betreibersitzung + 2FA-Code + Begründung, speichert `aktiviertAm` gegen rückwirkende Geschäftsvorgänge).
3. **Umgebungsvariable** (`CENTRIC_*`, boolesch nur bei exakt `"true"`, JSON/String nur bei echter 64-Hex-SHA-256-Fassung ohne Platzhalter/`DEMO-`).
4. **Fail-Closed-Default** (`false` bzw. `null`).

Alle 13 Schalter sind unter `kommerzielle_quelltext_sperren` in `docs/acc45/RELEASE-SCHALTER.json` dokumentiert und über die Betreiberkonsole (`Betreiber → Sicherungen`, Karte „Zentrale Freigabeschalter“) steuerbar:

| Schalter | Umgebungsvariable | Default | Quelle(n) |
|---|---|---|---|
| `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN` | `CENTRIC_AUTO_RECHNUNGSLAUF_LIVE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/funktionen/abrechnung.mjs`, `server/lib/abrechnung/abrechnung-modell.mjs`, `server/lib/abrechnung/rechnung-erstellung.mjs`, `server/lib/abrechnung/rechnungslauf-planer.mjs` |
| `AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN` | `CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/funktionen/abrechnung.mjs`, `server/lib/abrechnung/abrechnung-modell.mjs`, `server/lib/abrechnung/rechnung-versand-archiv.mjs` |
| `AUTO_MAHNUNG_LIVE_FREIGEGEBEN` | `CENTRIC_AUTO_MAHNUNG_LIVE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/funktionen/abrechnung.mjs`, `server/lib/abrechnung/abrechnung-modell.mjs`, `server/lib/abrechnung/korrektur-mahnwesen.mjs` |
| `LIVE_ZAHLUNG_FREIGEGEBEN` | `CENTRIC_LIVE_ZAHLUNG_FREIGABE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/zahlungsadapter.mjs` |
| `SEPA_AUTO_EINZUG_ERLAUBT` | `CENTRIC_SEPA_AUTO_EINZUG` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/sepa-mandat.mjs` |
| `BUCHUNG_AKTIV` | `CENTRIC_BUCHUNG_AKTIV` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/zahlungsadapter.mjs` |
| `SELBSTBUCHUNG_FREIGEGEBEN` | `CENTRIC_SELBSTBUCHUNG_FREIGABE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/selbstbuchung.mjs` |
| `SELBSTSTART_BUCHT_PAKET` | `CENTRIC_SELBSTSTART_BUCHT_PAKET` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/paketstand.mjs` |
| `LOESCHWIRKUNG_FREIGEGEBEN` | `CENTRIC_LOESCHWIRKUNG_FREIGABE` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/regelregister.mjs` |
| `REGELREGISTER_WIRKSAM` | `CENTRIC_REGELREGISTER_WIRKSAM` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/lib/regelregister.mjs` |
| `ALTPLAN_UPLOAD_AN` | `CENTRIC_ALTPLAN_UPLOAD_AN` | `false` | `server/lib/betreiber-freigaben.mjs`, `server/funktionen/altplan-upload.mjs` |
| `FREIGEGEBENE_UNTERLAGEN` | `CENTRIC_FREIGEGEBENE_UNTERLAGEN` | `null` | `server/lib/betreiber-freigaben.mjs`, `server/lib/vertragsannahme.mjs` |
| `FREIGEGEBENER_STAND` | `CENTRIC_FREIGEGEBENER_STAND` | `null` | `server/lib/betreiber-freigaben.mjs`, `server/lib/einwilligung.mjs` |

Für `FREIGEGEBENE_UNTERLAGEN` und `FREIGEGEBENER_STAND` werden ausschließlich echte 64-stellige SHA-256-Fassungen akzeptiert (keine `DEMO-` oder Platzhalterwerte). Ein globaler Not-Aus über `CENTRIC_BETREIBER_FREIGABEN_NOTAUS` = `true` sperrt sämtliche 13 Schalter sofort und unabhängig vom gespeicherten Snapshot; eine kontrollierte Rücknahme einzelner Schalter auf `false`/`null` erfolgt über `aktion: "zuruecknehmen"` in `POST /api/betreiber/freigaben`.

### 13.4 Externe/bankseitige Voraussetzungen & Übergangsbetrieb

- **`BE-01` GRENKE Business (unbestätigt):** `GRENKE_BANK_PROFIL` (`server/lib/bank/grenke-profil.mjs`, Profil `grenke_business`) führt `unbestaetigt: true` und `liveZulaessig: false`. Alle 8 bankseitigen Voraussetzungen aus Abschnitt `12.8` stehen weiter aus.
- **E-Mail-Versand (SMTP aktiv; Resend ungenutzt gemäß D-14):** In Produktion läuft ausschließlich der SMTP-Weg über IONOS (`CENTRIC_MAIL_WEG=smtp`, `smtp.ionos.de:465`, TLSv1.3, `AUTH PLAIN`); Resend (`RESEND_API_KEY`) ist in Produktion nicht gesetzt und wird gemäß D-14 nicht eingesetzt. `versandKonfigVoraussetzungen()` (`server/lib/abrechnung/rechnung-versand-archiv.mjs`) prüft SMTP (`CENTRIC_MAIL_WEG=smtp`, `CENTRIC_SMTP_HOST`, `CENTRIC_SMTP_BENUTZER`, `CENTRIC_SMTP_PASSWORT`, `CENTRIC_SMTP_ABSENDER`) oder alternativ im Code hinterlegtes Resend (`RESEND_API_KEY`, `CENTRIC_ABSENDER`) gemäß `server/lib/post.mjs` / `server/lib/post-smtp.mjs`. Ohne konfigurierten Versandweg und ohne `AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=true` erfolgt kein Versand (fail-closed). Für Alarmierungsmails bleibt Resend unzulässig (siehe [BETRIEB-ALARMIERUNG.md](BETRIEB-ALARMIERUNG.md)).
- **Verdrahtete Abrechnungs-Adapter (`T1` / `T2` / `T3`) hinter geschlossenen 13/13-Quelltext-Sperren:** `T1` (`W-R09`): Der reale Scheduler-Adapter `rechnungslaufAdapterHaken` (`server/funktionen/abrechnung.mjs`) ist in `server.mjs` verdrahtet und liefert Kunden- und Rechnungserstellungs-Hooks an `server/lib/abrechnung/rechnungslauf-planer.mjs`. `T2`/`T3` (`W-R11`/`W-R16`): Der gemeinsame, fail-closed Mailtransport-Adapter `abrechnungMailTransportAufloesen` und der idempotente Versandkern `nachrichtIdempotentVersenden` in `server/lib/abrechnung/rechnung-versand-archiv.mjs` (über `mahnungVersenden` daselbst unter Wiederverwendung von `AUTO_MAHNUNG_LIVE_FREIGEGEBEN` aus `server/lib/abrechnung/korrektur-mahnwesen.mjs`, aufgerufen in `server/funktionen/abrechnung.mjs`) sind verdrahtet und ausgeliefert. Alle drei Adapter laufen strikt hinter den unverändert geschlossenen 13/13 Quelltext-Sperren (`AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false`, `AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false`, `AUTO_MAHNUNG_LIVE_FREIGEGEBEN=false`).
- **XRechnung 3.0 / KoSIT:** `server/lib/abrechnung/rechnung-pdf-erechnung.mjs` erzeugt UBL-XML mit Customization-ID `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`. Im Code ist verbindlich der Hinweis „Technisch vorbereitet — keine externe Zertifizierungs-/Validierungsbehauptung“ hinterlegt; eine externe KoSIT-Validator-Abnahme liegt nicht vor.
- **Produktivbetrieb / Übergangslösung:** Für den laufenden produktiven Betrieb bleibt die bisherige Excel-Verwaltung bis zur persönlichen Betreiberfreigabe und bewussten Öffnung der oben genannten Quelltext-Sperren ausdrücklich als **Übergangslösung** markiert.

## 14. Intelligence – Kosten und Verbrauch (KI-Kosten-Monitoring)

> **Abgrenzung:** Dieser Abschnitt dokumentiert die interne Betreiber-Schnittstelle `/api/betreiber/ki-kosten/*` (`server/funktionen/ki-kosten.mjs`). Sie liest ausschließlich personenfreie Verbrauchs- und Kosten-Metadaten aus `centric-ki-lauf` sowie den sicheren Laufzeitstatus aus `geminiLaufzeitStatus(env)`. Es bestehen **keine** Importe aus dem externen Sprachmodell-Verbindungsmodul; bestehende Rechts-, Zahlungs- und Buchungssperren bleiben unverändert geschlossen.

### 14.1 Betreiber-Endpunkte und Sicherheitsschranken

Alle 7 Routen werden über `server.mjs` (`funktionenLaden()`) automatisch geladen und unterliegen strikter Fail-Closed-Prüfung:

- `GET  /api/betreiber/ki-kosten/uebersicht?zeitraum=&von=&bis=&kategorie=`
- `GET  /api/betreiber/ki-kosten/kunden?zeitraum=&suche=&tarif=&warnstatus=&sort=&richtung=`
- `GET  /api/betreiber/ki-kosten/kunden/:mandantId?zeitraum=&von=&bis=`
- `POST /api/betreiber/ki-kosten/simulation`
- `POST /api/betreiber/ki-kosten/google-import` (Vorschau oder Übernahme; Übernahme erfordert zusätzlich `vorschauBestaetigt: true` und `betreiberFaktorFrisch`)
- `POST /api/betreiber/ki-kosten/guthaben-stand` (erfordert `betreiberFaktorFrisch`)
- `GET  /api/betreiber/ki-kosten/export?format=json|csv&zeitraum=`

Schranken: ausschließlich `arbeitssitzungLesen`, Rolle `betreiber`, unbedingte 2FA-Pflicht (`s.zweifaktor === true`, sonst Sitzungsabbruch und `401`), Sperre aller Sonderzugänge (`demo`, `nurSicherung`, `intelligence`, `platzhalter`, `support` → `403`), CSRF-Prüfung (`herkunftErlaubt`) und frische Sitzung (`< 20 Min.`) bei `POST`, Rate-Limit (`bremse("auskunft", ...)`), Kopfzeilen `cache-control: no-store` / `x-content-type-options: nosniff`, strikte `mandantId`-Weißliste (kein Pfad-Traversal), CSV-Formelschutz (`=`, `+`, `-`, `@`, `\t`, `\r` mit führendem `'`), rekursive Ausgabebereinigung (keine Prompts, Antworttexte, Klarnamen, Schicht-/Gesundheitsdaten, API-Schlüssel oder Projekt-IDs) sowie Audit-Protokollierung unter `ki-kosten`. Fehlen Monitoring-Module unter `server/lib/intelligence/monitoring/*.mjs`, antworten die Endpunkte fail-closed mit `503 MODUL_NICHT_VERFUEGBAR`.

### 14.2 Effektive Test- und Schutzbudgets (fail-closed)

Für den kontrollierten Test-/Startbetrieb gelten gestaffelte Budgetgrenzen ohne automatische Aufladung (Werte ausschließlich in der Server-`.env`, niemals im Repository):

| Ebene | Beispiel-/Testbudget | Wirkung |
|---|---|---|
| Monatliches Gesamtbudget (`CENTRIC_KI_MONATSBUDGET_GESAMT`) | `10,00 €` | Deckel je Kalendermonat |
| Tagesbudget (`CENTRIC_KI_TAGESBUDGET_GESAMT`) | `2,00 €` | Deckel je Betriebstag (`Europe/Berlin`) |
| Kurzfrist-Kostenfenster (`CENTRIC_KI_FENSTER_BUDGET_EURO`) | `0,50 €` | Bremse gegen Bursts/Schleifen (Betriebsvorgabe; Code-Default bei ungesetzter Variable `2,50 €` in `server/lib/intelligence/limits/kostenfenster.mjs`) |
| Projekt-Obergrenze (`CENTRIC_KI_PROJEKT_OBERGRENZE_EURO`) | `70,00 €` | Absoluter Projektdeckel (abzüglich Reserve/Fenster) |

Ungültige Zahlenwerte oder fehlende Entwicklungsreserve bei gesetztem Guthaben führen fail-closed zu einem effektiven Budget von `0,00 €`. Die regulären Betriebsgrenzen bleiben unverändert `10,00 €` / Monat, `2,00 €` / Tag, `0,50 €` / 10 Min, `70,00 €` Projekt-Obergrenze bei `autoReload=false` sowie **`3,00 €`** als historische Grenze für reguläre Kleinproben. **Sonderfall Praxistest (Stand `2026-12-31`, noch nicht gestartet):** Bei einem verifizierten Guthaben von `54,75 €` Prepaid (`0,00 €` GCP-Guthaben) gilt der **3-Topf-Split** (`server/lib/intelligence/monitoring/praxistest-budget.mjs`): **`40,00 €`** isoliertes Praxistestbudget (`Erstlauf 20,00 €`, `Wiederholungsprüfungen 10,00 €`, `KI-Belastungstests 10,00 €`, Tagesgrenze `20,00 €`, 10-Minuten-Grenze `2,00 €`, Warnschwellen `50 % / 75 % / 90 %`, Hard-Stop `100 % / 40,00 €`), **`3,00 €`** gesperrter Topf für technische KI-Prüfung (`technischeKiPruefungBudgetMikro`, Status `gesperrt_teststopp`, `freigegeben: false`, **`0,00 €`** zulässiger Verbrauch) sowie **`11,75 €`** geschützte Restreserve (`geschuetzteRestreserveMikro`; Summe `40,00 + 3,00 + 11,75 = 54,75 €`). Das Praxistestbudget gilt **ausschließlich** für eindeutig markierte Testmandanten (`pt-*`) mit automatischer Rücksetzung auf die regulären Betriebsgrenzen nach Abschluss; der historische Verbrauch bleibt getrennt erhalten. **Wichtige Abgrenzung (`W-KIM / K03`):** Sowohl die regulären Grenzwerte (`10,00 €` / `2,00 €` / `0,50 €` / `70,00 €` / `3,00 €`) als auch das Praxistestbudget (`40,00 €`) sind **CENTRIC-interne Betriebsgrenzen und keine Garantie des Anbieters**; sie sind getrennt von Google-Billing-Budgetwarnungen zu führen. Der tatsächliche Verbrauch ist regelmäßig über die Google-Billing-Ansicht und das `W-KIM`-Kostenmonitoring abzugleichen.

### 14.3 Google Billing CSV-Export und optionaler BigQuery-Abgleich (0 € Free Tier)

1. **Standardweg ohne Cloud-Kopplung (CSV-Export):**
   - In der Google Cloud Console unter *Billing → Reports* bzw. *Kostenbericht* den gewünschten Zeitraum filtern und als CSV exportieren.
   - Die CSV-Datei im Betreiberbereich über `POST /api/betreiber/ki-kosten/google-import` zuerst mit `modus: "vorschau"` prüfen.
   - Erst nach manueller Prüfung mit `modus: "uebernehmen"`, `vorschauBestaetigt: true` und frischem 2FA-Code übernehmen. Roh-CSV-Dateien werden weder protokolliert noch langfristig im Personenbestand gespeichert.
2. **Optionaler BigQuery-Export (nur lesend, innerhalb des Free Tier):**
   - In der Google Cloud Console *Billing Export → BigQuery Export (Standard usage cost)* auf ein eigenes EU-Dataset (z. B. Region `EU` / `europe-west3`) aktivieren.
   - Eigenes Dienstkonto mit minimalen **Read-Only**-Rechten anlegen: ausschließlich `roles/bigquery.dataViewer` auf dem Export-Dataset und `roles/bigquery.jobUser` auf dem Projekt — **keine** Billing-Admin- oder Editor-Rollen.
   - Kostenkontrolle auf `0,00 €`: BigQuery bietet dauerhaft kostenlose Kontingente (10 GB aktiver Speicher und 1 TB Abfragen/Monat). Vorab ein tägliches Abfrage-Byte-Limit im Projekt bzw. Budget-Alarme setzen und `maximum_bytes_billed` je Abfrage begrenzen.
   - Zugangsdaten niemals ins Repository oder in öffentliche Dateien ablegen; nur serverseitig außerhalb des Repos bereitstellen.

### 14.4 Datenminimierung und differenzierte Aufbewahrung

Das Kosten-Monitoring verarbeitet ausschließlich nicht-personenbezogene Metadaten (Mandantenkennung, Tarifklasse, Modellkennung, Funktionskategorie, Token-/Credit-Zähler, Kosten in Mikroeuro/Euro, Zeitraum). Es werden keine Prompts, Modell-Antworten, Mitarbeiternamen, Schichtdaten oder Gesundheitsangaben gespeichert. Differenzierte Aufbewahrung: **10 Jahre** für aggregierte, kaufmännische Monats-/Rechnungsauswertungen (HGB/AO-Orientierung, rechtliche Bestätigung durch Betreiber/Steuerberatung) und **36 Monate** für detaillierte rohe Aufruf-Metadaten (Einzelereignisse für Wirtschaftlichkeits- und Google-Abgleich). Details siehe `docs/acc45/WP-I18-LOESCHKONZEPT.md`.

### 14.5 Optionale E-Mail-Design-Konfiguration (`server/lib/email-design/konfig.mjs`)

Alle elf Variablen sind rein optionale Konfigurations- bzw. Schalterwerte (`docs/acc45/RELEASE-SCHALTER.json`, auskommentiert in `.env.example`, gelistet in `deploy/haertung-soll.json`). Es sind keine Gesellschafts-, Register- oder Steuerdaten im Quelltext hinterlegt; `betreiberAngabe` und `pflichtAngaben` bleiben `null`, solange sie nicht ausdrücklich über die Server-`.env` gesetzt werden.

| Variable | Wirkung | Vorgabe | In `.env.example` |
|---|---|---|---|
| `CENTRIC_WEBSITE_URL` | Basis-URL der Website für Links in E-Mail-Vorlagen (nur `http:`/`https:` ohne Zugangsdaten) | `https://centric-dienstplanung.de` | ja (auskommentiert) |
| `CENTRIC_KONTAKT_MAIL` | Kontaktadresse in E-Mail-Vorlagen (höchstens 254 Zeichen) | `info@centric-dienstplanung.de` | ja (auskommentiert) |
| `CENTRIC_DATENSCHUTZ_URL` | Datenschutz-Link in der E-Mail-Fußzeile (nur `http:`/`https:`) | `<CENTRIC_WEBSITE_URL>/datenschutz.html` | ja (auskommentiert) |
| `CENTRIC_IMPRESSUM_URL` | Impressum-Link in der E-Mail-Fußzeile (nur `http:`/`https:`) | `<CENTRIC_WEBSITE_URL>/impressum.html` | ja (auskommentiert) |
| `CENTRIC_KONTAKT_URL` | Kontakt-Link in der E-Mail-Fußzeile (nur `http:`/`https:`) | `<CENTRIC_WEBSITE_URL>/kontakt.html` | ja (auskommentiert) |
| `CENTRIC_EMAIL_BETREIBER_ANGABE` | optionale Betreiberangabe für die E-Mail-Fußzeile (höchstens 300 Zeichen; keine erfundenen Gesellschaftsdaten im Code) | leer (`null`) | ja (auskommentiert) |
| `CENTRIC_EMAIL_PFLICHTANGABEN` | optionale gesetzliche Pflichtangaben für die E-Mail-Fußzeile (höchstens 600 Zeichen; keine erfundenen Register-/Steuerdaten im Code) | leer (`null`) | ja (auskommentiert) |
| `CENTRIC_KONTAKT_BESTAETIGUNG_AN` | optionale externe Eingangsbestätigung an den Absender nach echter interner Zustellung (`server/funktionen/kontakt.mjs`, `klasse: "schalter-aus"`); an nur bei genau `true`, dedupliziert per HMAC, strikt ohne Echo freier Formularwerte | aus (`false`) | ja (auskommentiert) |
| `CENTRIC_ALARM_EMPFAENGER` | optionale kommagetrennte Allowlist freigegebener Betreiber-Empfängeradressen für interne KI-Kostenwarnungen (`server/lib/email-design/vorlagen-betrieb.mjs`) und interne Ausfallalarme gemäß Betriebsrichtlinie `#24` (`server/lib/betriebs-richtlinien.mjs`, fail-closed; `klasse: "konfiguration"`) | leer (blockiert) | ja (auskommentiert) |
| `CENTRIC_BETREIBER_MAIL` | optionale kommagetrennte Allowlist freigegebener Betreiber-Empfängeradressen für interne KI-Kostenwarnungen (`server/lib/email-design/vorlagen-betrieb.mjs`) und interne Ausfallalarme gemäß Betriebsrichtlinie `#24` (`server/lib/betriebs-richtlinien.mjs`, fail-closed; `klasse: "konfiguration"`) | leer (blockiert) | ja (auskommentiert) |
| `CENTRIC_ALARM_MAIL` | optionale kommagetrennte Allowlist freigegebener Alarm-Empfängeradressen für interne KI-Kostenwarnungen (`server/lib/email-design/vorlagen-betrieb.mjs`) und interne Ausfallalarme gemäß Betriebsrichtlinie `#24` (`server/lib/betriebs-richtlinien.mjs`, fail-closed; `klasse: "konfiguration"`) | leer (blockiert) | ja (auskommentiert) |

**Betriebsrichtlinien `#24–#32` (`server/lib/betriebs-richtlinien.mjs`):** Die Richtlinienfunktionen erzwingen serverseitig die Allowlist und Kanalbeschränkung interner Ausfallalarme (`#24`, `internerAlarmEmpfaengerPruefen`: nur E-Mail oder Android-Push an Betreiber, nie Kundenadressen), die Bewertung von Pilot-Störungsmeldungen (`pilotStoerungsmeldungBewerten`), die Prüfung von Pilot-Betriebskontakten (`pilotBetriebsKontaktePruefen`), die Freigabeprüfung für Lösch- und Vollausgabevorgänge (`loeschfreigabePruefen`, `vollausgabeFreigabePruefen`) sowie den Übergabeweg vollständiger Exporte (`#32`, `exportUebergabePruefen`: `centric_download` oder `verschluesseltes_archiv`).
