# CENTRIC – Arbeitsstand

Stand: 2026-12-03 12:20 Europe/Berlin · Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Versionen
- Entwicklung: `acc45/steuerung-archiv` @ `45a85ee0` plus Verdrahtung e9. Integriert, noch nicht live: E-13 (Mitteilungen und Bestätigungsaufgabe), E-15 Schritte 1–3 (mit Review-Fixes), E-9/M-6 (Wirkungsbeginn je Betrieb), E-1/E-4 Wachbuch, E-16/E-7 Serverfixes, Art.-17-Pseudonymisierung mit H-1/L-12-Fix, Barrierefreiheit AB-2/AB-3, W9-B5/B6, P18-10a Lesesicht mit Marke (dunkel). Offene Vormonate ändern Plan- und Kontostunden bei geteilten Diensten (gewollte Korrektur, abgeschlossene Monate eingefroren; nach Integration von D-1).
- App live: `centric-dp:d0c5345` (`sha256:99b3f6d4e091…`, acc45 d0c53455), healthy seit 2026-12-03 12:12 MEZ. Neu: E-1/E-4 Wachbuch, E-9 (Stichtag ≥ 2027-02-01, fail-closed), E-11 Übergaben unveränderlich, E-13 Planmitteilungen, E-15 Schritt 1–3, E-5 Zeitachse, E-16-Oberfläche, W2-Befunde/Sondereinsätze, W9-B5/B6, Kontaktformular (aus), Kontrastfix Abo-Blatt. Live-Prüfung W1 läuft. Vorher: `4f73ac9`. Neue Betreiberentscheidung Preise/Intelligence: `docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md` (W12 Preisquelle, W4 Website, W6b Intelligence). In Untersuchung: 6 rote Modultests auf d0c53455 (Bisektion).
- Website live: Release `20261203T080556600104308Z-3279282`, Quellstand unverändert seit 7fdcb2d, 26/26 öffentlich byte-gleich (geprüft 08:44 UTC)
- Rückweg App: `centric-dp:4f73ac9` (`sha256:60bc75076e68…`; davor `5b590d9`), Anker `*.vor-20261203T111217Z` im App-Verzeichnis (`~/letzte-umstellung.txt`); Sicherung vor und nach der Umstellung ok, `CENTRIC_PROD_IMAGE` als Digest-Referenz `centric-dp@sha256:99b3f6d4…`
- E-9-Vorprüfung auf Sicherungskopie (Snapshot 03.12. 10:41 UTC, Wegwerfverzeichnis gelöscht): 5 Räume, 7 Betriebe, frühester zulässiger Stichtag 2027-02-01 (Januar 2027 in Prüfbetrieb A freigegeben), 0 Personen mit Änderung an geschützten Tagen, D-1: 0 betroffene Altabschlüsse.
- Zugangserneuerung (E-8): verwaistes Skript aus alter Termius-Sitzung beendet (wartete nur auf Eingabe, keine Zugangsdatei geändert). Durchführung mit Betreiber-Mitwirkung offen; vorübergehender Ursprungsschlüssel noch in der .env.
- Rückweg Website: `website-zurueck.sh 20261203T071640980677226Z-3259029` mit `WEB_DIR_HOST=/opt/proxy/sites/centric-website-a`
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 08:05 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
- Bau: Docker auf dem Lenovo für `p15` gesperrt (keine Gruppe `docker`); Images werden auf dem VPS aus dem gepushten Commit gebaut.

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`; VAPID gesetzt.
Zurückgenommen (Befund Worker 2, 2026-12-03 06:05):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` – rechnet sonst freigegebene Pläne rückwirkend um; Stichtag P2-27 ist gebaut; vor dem Einschalten fehlen noch Vorprüfung ab Stichtag (Worker 2), P2-28 Teilzeitprofil und eine Betreiberfreigabe des Stichtags.
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` – Review fertig (S1/S2 behoben); bleibt aus: Trägerbenachrichtigung I.11 fehlt, WR-4 offen, O1 (Rücksprung belebt ersetzten Faktor) und H1 offen.
- `CENTRIC_PUBLIC_REGISTRATION=false` – Oberfläche live; Mailweg fehlt (Betreiber: SMTP-Postfach).
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

## Zuständigkeiten (Worker)
| Nr | Modell | Auftrag | Status |
|---|---|---|---|
| 1 | sonnet | Live-Suite A2 gegen ccdf15e (0db7ee1-Lauf: 12 grün, Befund W1-L3 behoben) | läuft |
| 2 | opus | Playwright-Volllauf lokal (Vitest-Volllauf: 17 431 grün, 1 Umgebungsfall) | läuft |
| 3 | sonnet | Rahmenabweichungen aller Ansichten (Rubrik, H1-Größe, Kopfknöpfe, Telefon-Kopf), Start Intelligence/Halbkreis, Monatsplan Filter/Besetzung | läuft |
| 4 | sonnet | (Kontrast, Radius-Spec, Website fertig) – Folgeauftrag | läuft |
| 5 | sonnet | Exportwege Ende zu Ende (Mail-Ablaufprüfung fertig) | läuft |
| 6b | opus | Laufendes Sicherheitsreview der Design-Integrationen (W3/W4/W8) | läuft |
| 7 | sonnet | Branchenmodule Ende zu Ende, Fehler beheben | läuft |
| 8 | sonnet | Offene Referenzansichten 29/30/11/12 + Diagramme (Inventur fertig: 127 Funktionen, 13/47 Ansichten) | läuft |
Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
- Paketbeschreibungen (`server/lib/paketliste.mjs`) nennen weniger Module als nutzbar: Betreiberentscheidung offen.
- Mailweg: SMTP-Werte seit 05:58 UTC in der `.env` (`CENTRIC_MAIL_WEG=smtp`, smtp.ionos.de:465 tls), aber IONOS lehnt die Anmeldung ab (SMTP 535, IMAP ebenso) → Betreiber prüft Postfachpasswort. Registrierung bleibt aus.
- Betreiber-Zugangsdaten: aktiv „CENTRIC Hauptverwalter 2“ (2026-09-14), kein zweiter Faktor eingerichtet → Betreiber richtet Authenticator in der Maske ein, dann `python3 ~/verwalter-erneuern.py` auf dem VPS (Quelle `deploy/betreiber/verwalter-erneuern.py`).
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

## Vermerke
- Geteilte Dienste (E-6 D-1 bis D-1d, W12): Offene Vormonate ändern Plan- und Kontostunden bei geteilten Diensten, weil jetzt beide Abschnitte zählen. Das ist eine gewollte Korrektur. Geschlossene Monate bleiben eingefroren (Rechenstand 3 nennt sich in der Lohnausgabe, neue Abschlüsse Rechenstand 4).

## Berichte
Nächster Zweistundenbericht: Job `d8d6b32c`, Termin 08:17.

## Berichtsvorgaben (Betreiber, 2026-12-03 ~08:20, verbindlich ab dem nächsten Zweistundenbericht)

Jeder Bericht in `docs/berichte/JJJJ-MM-TT/HHmm-FORTSCHRITT.md` enthält zusätzlich:
1. Gesamtzahl der Funktionen, je Funktion Entwicklungs-, Live- und Prüfstatus (Quelle: `docs/kennzahlen/funktionen.json`, W8).
2. Prozentualer Gesamtfortschritt mit offengelegter Berechnungsgrundlage (`werkzeug/kennzahlen.mjs`).
3. Fertigstellungsprognose mit Zeitbereichen und voraussichtlichem Abschlussdatum.
4. Designfortschritt anhand aller Referenzansichten in `design/referenz/ansichten/` (`docs/kennzahlen/design.json`).
5. Tatsächlicher Einsatz der externen Repositories (Auftrag §9) und deren Nutzen – ehrlich, auch „nicht eingesetzt“.
6. Tokenverbrauch, Modellverteilung und Modellquoten, soweit messbar (Agent-Nutzungsangaben).
7. Veränderung der Prognose gegenüber dem vorherigen Bericht.
Kapazität alle zwei Stunden prüfen; Parallelität schrittweise erhöhen, wenn der Durchsatz steigt (seit 08:25: acht Worker).
