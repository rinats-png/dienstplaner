# Live-Prüfliste nach E-8 — Bereiche Zugang und Datenschutz und Betrieb (W74)

Stand 2026-12-04, Zweig `w74/bereiche` (Basis `acc45/steuerung-archiv@701a5e06`). Zweck: Die beiden schwächsten Bereiche
in `docs/kennzahlen/funktionen.json` (Zugang 64,8 %, Datenschutz und Betrieb 77,0 %) dort prüfen, wo nur noch die
Produktion fehlt. Diese Liste setzt **nichts** auf „live“ oder „live geprüft“. Ein Eintrag ändert sich erst mit einem Beleg
vom laufenden Produkt (Regel in `funktionen.json` → `spalten.geprueft`: „lokale Prüfungen zählen nicht, sie stehen nur im
Beleg“; „live“ = im Image **und** produktiv konfiguriert).

Grundregeln für jeden Schritt:

- Nur lesende oder synthetische Schritte. Synthetisch heißt: eigener Prüfbetrieb bzw. Prüfraum mit erfundenen Namen
  (z. B. „Prüfbetrieb W74“), keine echten Kundendaten, keine echten Personen. Was angelegt wird, wird am Ende entfernt.
- Kein Schalter wird für eine Prüfung eingeschaltet, der nicht durch eine Betreiberentscheidung freigegeben ist.
  `CENTRIC_KONTOWIEDERHERSTELLUNG` bleibt aus.
- Keine Codes, Schlüssel, Webhook-URLs oder TOTP-Geheimnisse im Beleg; im Beleg stehen nur Statuscodes, sichtbare Texte,
  Uhrzeit (UTC) und das Image.
- E-8 heißt hier: Der Betreiber hat seinen erneuerten, personengebundenen Zugang mit zweitem Faktor (Z9) und den
  Alarm-Webhook (B8). Ohne E-8 sind alle Schritte mit Rolle „Betreiber“ nicht ausführbar.

Rollen: **BE** Betreiber (personengebundener Betreibercode und TOTP, frische Anmeldung unter 20 min); **VW**
Verwalterschlüssel (`/einrichten`); **OL** Organisationsleitung eines Prüfbetriebs; **PL** Planung; **MA** Beschäftigte;
**Host** = Konsole auf dem VPS (`docker exec`, nur Betreiber oder ausdrücklich beauftragt).

## 1. Was jede Funktion blockiert (Punkt 1)

„intern“ = in diesem Repo ohne Betreiber und ohne Produktion lösbar. Die Spalten folgen der Regel oben.

### Zugang

| Nr | Funktion | entwickelt | live | live geprüft | intern lösbar? |
|---|---|---|---|---|---|
| Z1, Z2, Z5, Z6 | Anmeldung, Abmelden, Selbststart, Demo | ja | ja | ja | – (nichts offen) |
| Z7 | Einladungen | ja | ja | ja | nein: Grenzwert der Bremse `einladung-annehmen` entscheidet der Betreiber (ABN-S2-b) |
| Z3 | Konto-Anmeldung | ja | teilweise: Registrierung aus (E-16) | nein: keine Konten ohne Z4 | nein (E-16) |
| Z4 | Öffentliche Registrierung | ja | nein: `CENTRIC_PUBLIC_REGISTRATION` aus (E-16: erst nach 2FA-Pflicht, Zugangserneuerung, Bereitschaftsprüfung) | nein | nein (E-16) |
| Z8 | Zweiter Faktor Leitung/Planung | ja | teilweise: Pflicht `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` nicht eingeschaltet | teilweise: Bestätigen, Wiederherstellungscodes, Pflicht nicht live | nein (E-16) |
| Z9 | Betreiber-Anmeldung mit 2FA | ja | teilweise: Faktor nach Zugangserneuerung einrichten | nein | nein (E-8) |
| Z10 | Kontowiederherstellung Zugangscode | ja | nein: Schalter bleibt aus (A-1) | nein | nein (A-1, Mailweg) |
| Z11 | Betreiber-Wiederherstellung | teilweise: servernaher Rückweg da, Netzweg bewusst nicht | nein | nein | Doku: im Incident-Runbook §15 (W71, `w71/teilweise`), hier nicht doppelt; sonst E-8 |
| Z12 | Verwalterschlüssel, Übersicht, Bindung | ja | ja | nein: nur lokal belegt (W55) | nein: braucht VW/BE live (Liste §2) |
| Z13 | Umgebungsbericht „betriebsbereit“ | ja | ja | nein | nein: braucht BE/VW live (§2) |
| Z14 | Zugangscodes erzeugen, Übersicht, sperren | ja | ja | ja | **ja, erledigt W74**: Selbststart-Oberfläche für B3-3 (`GET /starten/modus`, Rollenauswahl ausgeblendet, Einladehinweis), Schalter `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` bleibt aus. Danach offen: Einschalten (Betreiber) und Live-Prüfung (§2) |
| Z15 | Betreiberkonsole | ja | ja | nein | nein: BE live (§2) |
| Z16 | Rechnungen, Tarife, Rechner | ja | ja | nein | nein: BE live (§2) |
| Z17 | Pakete zubuchen | ja | teilweise (E-6, Pilot) | nein | nein (E-6) |
| Z18 | Datenraum löschen | ja | ja | nein | nein: BE live, synthetischer Raum (§2) |
| Z19 | Mailbestätigung | ja | nein: `CENTRIC_MAILBESTAETIGUNG` aus (E-16) | nein | nein (E-16) |
| Z20 | Passwort zurücksetzen | ja | nein: keine Konten ohne Z4 | nein | nein (E-16) |
| Z21 | Konto ohne Betrieb: Testbetrieb | ja | nein: keine Konten ohne Z4 | nein | nein (E-16) |
| Z22 | Zweiter Faktor am Konto | teilweise: Migration bestehender Konto-Leitungen offen (OPT-4, Betreiberentscheidung E1) | nein | nein | nein (E-16, E1) |

### Datenschutz und Betrieb

| Nr | Funktion | entwickelt | live | live geprüft | intern lösbar? |
|---|---|---|---|---|---|
| B1 | Aufbewahrung, Löschlauf-Vorschau | ja | teilweise: Löschen (`CENTRIC_DATENSCHUTZLAUF=an`) aus bis zur Fristbestätigung (A-8, FN-32) | nein | nein (extern, rechtlich); Vorschau live prüfbar (§3) |
| B2 | Auskunft Art. 15 | ja | ja | ja | nein: Art. 16 bei ausgeschaltetem Modul wartet auf Betreiber und Datenschutz |
| B3, B7 | Datenmitnahme, Gesundheitsendpunkt | ja | ja | ja | – |
| B4 | Sicherung außer Haus mit Sicherungsschlüssel | ja | ja | nein | nein: OL live mit synthetischem Schlüssel (§3) |
| B5 | Server-Sicherungen im Produkt | ja | ja | ja | nein: Nachlauf S2/S5 (E-20), Handstart Betreiber |
| B6 | Host-Sicherung | ja | ja | teilweise: Wiederherstellungsprobe offen | nein: Schlüsselverwahrung durch den Betreiber (BE-3/S-6) |
| B8 | Überwachung mit externem Alarm | teilweise: Kanal erst mit Webhook | nein: Webhook nicht belegt (E-8) | nein | **teilweise, erledigt W74**: Probealarm-Werkzeug (`werkzeug/alarm-probe.mjs`, Vorgabe Trockenlauf), damit die Live-Prüfung ohne künstliche Störung geht. Webhook selbst: E-8 |
| B9 | Betriebslage | ja | ja | nein | nein: BE live (§3) |
| B10 | Speicherlage | ja | ja | nein | nein: OL live (§3) |

## 2. Zugang — Live-Schritte

| Nr | Schritt | Erwartetes Ergebnis | Rolle / Zugang | Schalter |
|---|---|---|---|---|
| Z9 | Betreiberanmeldung mit erneuertem Code, Faktor einrichten (Authenticator), abmelden, erneut mit Code und TOTP anmelden | Ersteinrichtung zeigt QR/Geheimnis einmal; zweite Anmeldung ohne TOTP abgewiesen, mit TOTP Konsole; ein zweiter Betreiberzugang entsteht nicht | BE (E-8) | `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` (sicher-aktiv) |
| Z9 | Dieselbe Anmeldung mit falschem TOTP (einmal) | 401/Absage ohne Hinweis, welcher Teil falsch war; Bremse zählt | BE | wie oben |
| Z12 | `/einrichten/uebersicht` mit dem Verwalterschlüssel lesen | 200, Übersicht ohne Codes; Ablauf des Schlüssels sichtbar, Hinweis ab 21 Tagen vor Ablauf (W55) | VW | `CENTRIC_ADMIN` (Konfiguration) |
| Z12 | `/einrichten/uebersicht` ohne bzw. mit falschem Schlüssel | abgewiesen (401/403), nichts gelesen | ohne | – |
| Z13 | `/einrichten/umgebung` lesen | 200; „betriebsbereit“ je Weg (Registrierung, Wiederherstellung) passend zur `.env`: Registrierung und Wiederherstellung **nicht** betriebsbereit, solange ihre Schalter aus sind | VW | keine |
| Z14 | Nach Einschalten durch den Betreiber (`CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true`, nur wenn entschieden): Startseite › „Selbst starten“ mit Betrieb „Prüfbetrieb W74“ | Keine Rollenauswahl, Hinweis „Es entsteht nur der Zugang der Organisationsleitung …“; nach dem Anlegen genau ein Code (Organisationsleitung) und der Einladehinweis; `GET /starten/modus` → `{"personengebunden":true}` | öffentlich, synthetisch | `CENTRIC_SELBSTSTART`, `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` |
| Z14 | Solange der Schalter aus ist: `GET /starten/modus` | `{"personengebunden":false}` (bzw. 403 mit „nicht freigeschaltet“, wenn `CENTRIC_SELBSTSTART` aus); Oberfläche unverändert mit Rollenauswahl | öffentlich, lesend | wie oben |
| Z14 | Prüfraum aus dem Selbststart wieder entfernen (Z18) | Raum weg, Code abgewiesen (401/403) | BE | – |
| Z15 | Betreiberkonsole: Mandanten, Selbststarts, Demozugänge, Adressänderungen öffnen | Jede Liste lädt ohne Fehler, ohne Konsolenfehler; Selbststartliste ohne Codes | BE (E-8) | keine |
| Z16 | Rechnungen, Tarife, Rechner öffnen; Rechner mit erfundenen Zahlen (z. B. 25 Personen) | Beträge wie Preisversion (P-1…P-7), keine Rechnung erzeugt | BE (E-8) | keine |
| Z18 | Prüfraum „pruef-w74-…“ anlegen (`/api/bestand-anlegen` bzw. Konsole), dann über die Konsole löschen | Bestätigung verlangt; danach Raum nicht mehr lesbar, Codes des Raums abgewiesen, Protokoll ohne Inhalte | BE (E-8), synthetisch | keine |
| Z8 | Leitung des Prüfbetriebs: Faktor einrichten, mit Code bestätigen, Wiederherstellungscodes einmal sehen, neu erzeugen | Bestätigt; alte Wiederherstellungscodes nach Neuerzeugung ungültig | OL, synthetisch | Pflicht `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` erst nach E-16 einschalten, dann: Anmeldung ohne TOTP abgewiesen |
| Z3, Z4, Z19, Z20, Z21, Z22 | Erst nach E-16 (Registrierung an): Registrierung mit Prüfadresse, Mailbestätigung, Konto-Anmeldung, Passwort zurücksetzen, Testbetrieb aus Konto, Konto-Faktor | jeweils wie `docs/acc45/SCHALTERPLAN.md` Zeilen Z3–Z22 | öffentlich mit Prüfpostfach | `CENTRIC_PUBLIC_REGISTRATION`, `CENTRIC_MAILBESTAETIGUNG` |
| Z10 | Nicht prüfen. Nur lesend: Anmeldung mit einem gesperrten Code des Prüfbetriebs | Absage ohne Wiederherstellungsangebot | MA, synthetisch | `CENTRIC_KONTOWIEDERHERSTELLUNG` **bleibt aus** |
| Z11 | Nicht über das Netz. Nur Durchsicht: Notfallverfahren im Incident-Runbook §15 mit dem Betreiber am Server durchsprechen, ohne Ausführung | Betreiber bestätigt Ablauf und Aufbewahrung der Unterlagen | BE, Host | keine |

## 3. Datenschutz und Betrieb — Live-Schritte

| Nr | Schritt | Erwartetes Ergebnis | Rolle / Zugang | Schalter |
|---|---|---|---|---|
| B8 | Im Container: `node /app/werkzeug/alarm-probe.mjs` (Trockenlauf) | Code 0; Ausgabe nur Ziel-Host und Nutzlast mit „PROBEALARM“; kein Versand; keine URL/kein Token in der Ausgabe | Host (Betreiber oder beauftragt) | `CENTRIC_ALARM_WEBHOOK` gesetzt (E-8) |
| B8 | Nach Absprache mit dem Betreiber: `node /app/werkzeug/alarm-probe.mjs --senden` | Code 0, „antwortete 2xx“; die Nachricht kommt beim Kanal an (Betreiber bestätigt Eingang und Zeit) | Host + BE | wie oben |
| B8 | Log der Überwachung lesen (`docker logs`, nur die Startzeile) | „Alarmkanal Webhook“ statt „aus“ | Host | `CENTRIC_UEBERWACHUNG` (standard-an) |
| B8 | Externer Check (Uptime-Dienst) zeigt `/gesund` | 200, `"status":"ok"`; Prüfintervall ≤ 1 min | BE | – |
| B9 | `/lage` in der Betreiberkonsole öffnen | 200; Stufen ohne Raumnamen/Personendaten; mit W71 zusätzlich `betreibercodes` (`aktiv`, `stufe`) | BE (E-8) | keine |
| B10 | Speicherlage im Prüfbetrieb öffnen | Bestandsgröße angezeigt, Stufe „ok“; keine Fremdräume | OL, synthetisch | keine |
| B4 | Prüfbetrieb: Sicherungsschlüssel (erfunden) hinterlegen, Sicherung außer Haus abrufen, Schlüssel wieder löschen | Abruf nur verschlüsselt; nach Löschen kein Abruf mehr | OL, synthetisch | keine |
| B1 | Datenschutz › Aufbewahrung im Prüfbetrieb: Löschlauf-Vorschau | Vorschau zeigt Fristen (vorläufig 24 Monate, FN-32), löscht nichts; Modus „vorschau“ | OL, synthetisch | `CENTRIC_DATENSCHUTZLAUF` bleibt `vorschau` |
| B6 | Wiederherstellungsprobe nach `docs/RESTORE-ANLEITUNG.md` auf einer Kopie, nie zurück in die Produktion; erst nach Schlüsselverwahrung (BE-3/S-6) | Probe vollständig, Prüfsummen gleich | Host + BE | – |
| B5 | Nachlauf S2/S5 (E-20) vom Betreiber gestartet | wie `docs/acc45/` E-20 | BE | – |

## 4. Beleg

Je ausgeführtem Schritt: Image (`centric-dp:<sha>`), Uhrzeit UTC, Rolle, Ergebnis in einem Satz. Erst mit diesem Beleg
trägt der Koordinator „live geprüft“ in `docs/kennzahlen/funktionen.json` ein; lokale Prüfungen (z. B.
`pruefungen/w74-selbststart-modus.test.js`, `pruefungen/w74-alarm-probe.test.js`) stehen nur im Beleg.
