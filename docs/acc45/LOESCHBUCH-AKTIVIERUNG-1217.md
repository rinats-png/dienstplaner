# Löschbuch (`CENTRIC_LOESCHBUCH`): technische Voraussetzungen für die Aktivierung, Stand 17.12.2026

Zweig `lokal/phase-d-loeschbuch`, Basis `b86bbd4d`. Kein Zugriff auf Produktion oder VPS; Aussagen zum Live-Stand sind nicht belegt. Der Schalter ist eine Umgebungsvariable
(nur genau `true` schaltet ein, `server/lib/loeschbuch.mjs` `loeschbuchAn`); der Quellcode-Standard bleibt **aus** und wurde nicht geändert.

## 1. Stand je Voraussetzung

| Nr. | Voraussetzung | Stand | Beleg |
|---|---|---|---|
| a | Reparatur der Marken `loeschbuch:stand:*` vor dem Einschalten | **erfüllt** (neu) | Werkzeug `werkzeug/loeschbuch-marken.mjs` (`--pruefen`, `--entfernen --ja`, `--zurueck`); Bibliothek `markenBefund`, `markenEntfernen`, `markenZurueck`; zusätzlich selbsttätig im ersten Start mit eingeschaltetem Buch (`markenErsteinschaltung`, Vermerk `loeschbuch:marken-neu` in der Ablage). Entfernt wird nur bei gesundem Buch ohne auffällige Marke. Test `pruefungen/d-loeschbuch-marken.test.js` (18 Fälle; zwei Mutanten rot) |
| b | B5: Browser wiederholt bei 503 `LOESCHBUCH` | **erfüllt** (neu) | `src/speicher.js` `lesenMitWiederholung`: höchstens zwei Wiederholungen nur bei Wartezeit bis 15 s (der Server sendet 2 s direkt nach dem Anwenden); Sperre (300 s) wird nicht wiederholt. Test `pruefungen/d-loeschbuch-client-503.test.js` (9 Fälle, gegen den echten Handler: `[503, 200]` bzw. genau ein Versuch) |
| c1 | Korrektur P0 (Marke wird nur hochgezählt, wenn vorhanden und passend), Wettlauf, Sitzung nach dem Anwenden | im Quellcode **erfüllt**, **nicht ausgeliefert** | Commits `255ac3c0`, `c91db1ff`, `9630f185`; `pruefungen/p0-loeschbuch-marke.test.js`. Produktion `006029bd` trägt den Fehler latent (Schalter dort laut Stand 16.12. nicht gesetzt). **Offen: Auslieferung dieses Stands vor dem Einschalten** |
| c2 | Zentrale Prüfung der zwölf weiteren Wege (BE-E7b) | im Quellcode **erfüllt**, **nicht ausgeliefert** | `7c897827`; `pruefungen/loeschbuch-zentral-be-e7b.test.js`, `au3-loeschbuch-tor-inventar.test.js`. Offen: Auslieferung (wie c1) |
| c3 | Neustartpflicht nach jedem Zurückspielen | Betriebsregel dokumentiert | BETRIEBSHANDBUCH §5.4 Regel 1, RESTORE-ANLEITUNG §3 |
| c4 | Widerrufbücher prüfbar, Sicherung der Bücher (stündlich) grün | **offen**, nicht belegbar ohne Serverzugriff | Ohne prüfbare Bücher sperrt jeder Raum (503). Vor dem Einschalten `/gesund` und die Statusdatei prüfen (`CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`) |
| c5 | Live-Stand von `CENTRIC_LOESCHBUCH`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_LOESCHWEG_KONTROLLIERT` | **offen**, nicht belegbar ohne Serverzugriff | Lesende Bestandsaufnahme (Betreiberliste Nr. 12). Stand 16.12.: `CENTRIC_LOESCHBUCH` nicht gesetzt |
| c6 | Rückweg auf einen Stand ohne neue Löschbuch-Arten (`raum`, `rueckmeldung`, `planhistorie`, Sperrmenge `ohne`) | dokumentiert, **Bedingung** | Ein älterer Stand liest das Buch als beschädigt. Ist der Schalter dort an, sperrt jeder Raum. Darum beim Rückweg **zuerst** den Schalter entfernen (siehe 3.), BETRIEBSHANDBUCH §4 (Vermerke 13.12., W203), F23-LOESCHWEG.md |
| c7 | Leistung des ersten Starts (alle Räume werden einmal vollständig angewandt) | **nicht gemessen** | Lastlauf auf einer Kopie der Produktionsablage steht aus; Staging-Probe `pruefungen/staging-proben.mjs` |
| d | Rechtliche und fachliche Reste | **Betreiberentscheidung**, Funktion bleibt aus | R1.5 (Frist gelöschter Daten in Sicherungen, `PRUEFVORLAGE-DUNKLE-SCHALTER.md` §1: Stufe 2 „erst nach Stufe 1 und R1.5“); E7c (Sicherungsweg `nurSicherung` ist vom Tor ausgenommen, Art. 17 gegen Rückholung; Kanzlei-Bündel Nr. 63); 7d (Konto-Entzug, vorläufig A). Es wird keine rechtliche Freigabe vorgetäuscht |

## 2. Einschaltfolge (erst nach Erfüllung von c1/c2, Prüfung von c4/c5 und Bestätigung zu d)

1. Das Paket mit diesem Stand ausliefern, **Schalter weiter aus** (keine Zeile `CENTRIC_LOESCHBUCH` in der `.env`). Das Buch wird auch bei ausgeschaltetem Schalter fortgeschrieben.
2. Sicherung samt Wiederherstellungsprobe (BETRIEB-SICHERUNG); `/gesund` ohne Warnung zum Löschbuch und zur Sicherung der Widerrufbücher.
3. Dienst stoppen. Marken lesend prüfen (Aufruf: BETRIEBSHANDBUCH §5.4 Regel 6, Werkzeug als Datei in das Bild eingehängt): Ausgang 0 und „0 gesperrte(r) Raum/Räume“. Ausgang 2 oder auffällige Marken: nicht einschalten, INCIDENT-RUNBOOK §17. Dienst starten.
4. Betreiber bestätigt, dass R1.5 und E7c die Einschaltung nicht aufhalten (oder nennt die Frist).
5. `.env`: `CENTRIC_LOESCHBUCH=true`; Dienst neu starten (`docker compose up -d`). Startprotokoll: „Stand-Marken einmalig neu aufgebaut“, „Löschbuch: N Räume geprüft“, **kein** „FEHLER Löschbuch“. `/gesund` ohne Warnung; als Leitung einen Raum öffnen (200, Plan sichtbar); einen zweiten Neustart (Marken bleiben, nichts wird erneut verworfen).
6. Beobachtung 24 Stunden: keine 503 mit Code `LOESCHBUCH` im Protokoll (`Raum nicht freigegeben`).

## 3. Rückweg

- Schalter abstellen: Zeile `CENTRIC_LOESCHBUCH` aus der `.env` entfernen, Dienst neu starten. Das Buch wird weiter fortgeschrieben, nur nicht mehr angewandt; Marken und Vermerk bleiben harmlos in der Ablage.
- Rückweg des Bildes (`centric-dp:ad832920` oder älter): **vorher** den Schalter abstellen (Rückwegsatz der Auslieferung), sonst liest ein Stand ohne die neuen Arten das Buch als beschädigt und sperrt alle Räume.
- Gesperrter Raum nach dem Einschalten: Ursache nach INCIDENT-RUNBOOK §17; die Ausnahme nur durch den Betreiber (`werkzeug/loeschbuch-ausnahme.mjs`, 24 h).
- Schnellster Weg bei einer unerwarteten Sperre vieler Räume: Schalter abstellen. Die Marken können mit `--zurueck <Datei>` aus der Sicherungsliste wiederhergestellt werden (nur nötig, wenn der alte Zustand gebraucht wird; fehlende Marken sind der sichere Zustand).

## 4. Grenzen dieses Pakets

- Das Werkzeug liegt nicht im Bild (der `Dockerfile` ist geschützt und blieb unberührt); es wird als einzelne Datei eingehängt. Der selbsttätige Schritt im Start braucht kein Werkzeug.
- Schreibende Anfragen im Browser (Speichern, Stempeln) wiederholen bei 503 `LOESCHBUCH` nicht selbsttätig: trifft das Anwenden einmalig ein Speichern, zeigt die Oberfläche den Satz des Servers, nichts wurde geschrieben, erneutes Senden gelingt.
- Die Werte „0 gesperrte Räume“ und die Dauer des ersten Starts gelten für die Prüfungen mit Wegwerfablage; die Produktionsablage wurde nicht gelesen.
