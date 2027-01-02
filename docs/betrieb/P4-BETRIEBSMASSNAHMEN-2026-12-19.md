# P4-Betriebsmaßnahmen — Betreiber-Runbook (2026-12-19)

> **Status:** Arbeitsanleitung für den Betreiber (keine automatische Änderung an Produktion, keine Rechtsfreigabe). Alle Pfade sind Platzhalter; keine Geheimnisse oder Hostnamen einchecken.

## 1. Atomare `P0-E1`-Bereinigung (doppelte `.env`-Zeile)

> **Nachtrag 2026-12-23 (`D-23` Option A / `BE-05`):** Laut `server/lib/schalter.mjs:444` gilt `process.env.CENTRIC_SCHICHTMODELL_WIRKUNG !== "aus"` — der historische Wert `=false` ist daher **unwirksam**. Vor Klärung von `P2-29` empfiehlt das konsolidierte Wartungs-Runbook [`D23-BE05-WARTUNGSPLAN-RUNBOOK.md`](D23-BE05-WARTUNGSPLAN-RUNBOOK.md) **`CENTRIC_SCHICHTMODELL_WIRKUNG=aus`** (Option A, eindeutig aus); **`=an`** (bzw. das unten gezeigte `=true`) ist die ausdrückliche Alternative, die `schichtmodellWirkungAn() === true` unverändert hält (Planrechnung bleibt jeweils fail-closed aus, solange `_AB` und `_BETRIEBE` fehlen).

**Ausgangslage:** In der produktiven `<ENV_DATEI>` steht `CENTRIC_SCHICHTMODELL_WIRKUNG` doppelt (zuerst `false`, später `true`). Der effektive Stand ist `true` (fail-closed über `CENTRIC_SCHICHTMODELL_WIRKUNG_AB >= 2027-01-01` und `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`).

1. **Prüfen (nur lesend, keine Werte von Geheimnissen ausgeben):**
   ```bash
   grep -n '^CENTRIC_SCHICHTMODELL_WIRKUNG=' <ENV_DATEI>
   ```
2. **Sicherung anlegen (Rechte `0600`):**
   ```bash
   cp -p <ENV_DATEI> <ENV_DATEI>.bak.<ZEITSTEMPEL>
   chmod 600 <ENV_DATEI>.bak.<ZEITSTEMPEL>
   ```
3. **Atomar bereinigen (veraltete `false`-Zeile entfernen, `true`-Zeile behalten):**
   ```bash
   umask 077
   awk '$0 != "CENTRIC_SCHICHTMODELL_WIRKUNG=false"' <ENV_DATEI> > <ENV_DATEI>.tmp
   test "$(grep -c '^CENTRIC_SCHICHTMODELL_WIRKUNG=' <ENV_DATEI>.tmp)" -eq 1
   grep -qx 'CENTRIC_SCHICHTMODELL_WIRKUNG=true' <ENV_DATEI>.tmp
   mv <ENV_DATEI>.tmp <ENV_DATEI>
   ```
4. **Abnahme & Rückweg:** Unterschied gegen Backup prüfen (`diff -u <ENV_DATEI>.bak.<ZEITSTEMPEL> <ENV_DATEI>` darf nur die entfernte `false`-Zeile zeigen); beim nächsten regulären Neustart verifizieren. Rückweg: `mv <ENV_DATEI>.bak.<ZEITSTEMPEL> <ENV_DATEI>`.

## 2. `erstleitung-streng` — Offline-Vorprüfung auf Backup-Kopie

**Regel:** `CENTRIC_ERSTLEITUNG_STRENG` bleibt **aus**, bis der Offline-Scan auf einer **Kopie** einer geprüften Sicherung Ausgangscode `0` liefert und der Betreiber ausdrücklich freigibt.

```bash
node werkzeug/erkennung-gestrandete-betriebe.mjs \
  --sicherung <SICHERUNG_ORDNER> \
  --stichtag <JJJJ-MM-TT>
```
Alternativ auf einer isolierten Ablagekopie: `--daten <KOPIE_ORDNER> --kopie`.

- Das Werkzeug ist strikt schreibfrei (prüft Datei-Abdruck vor und nach dem Lauf).
- **Ausgangscodes:**
  - `0`: kein Betrieb betroffen (`M5`/`M6`) — Einschaltvoraussetzung technisch erfüllt.
  - `2`: betroffene Betriebe (`M1`–`M4`) — **nicht** einschalten, zuerst Migrationsweg klären.
  - `1`: Lesefehler oder Betrieb `unklar` (fail-closed) — **nicht** einschalten.
  - `3`: Aufruf abgelehnt (z. B. Live-Pfad, ungültiger `--stichtag`, `--ausgabe` in der Eingabe).
- Berichte nicht einchecken und nach Auswertung lokal entfernen.

## 3. A32-Aufbewahrungszeitplan & Datenschutzlauf-Zählvorschau

**Gesetzte Sperren (unverändert):** `CENTRIC_DATENSCHUTZLAUF` Vorgabe `vorschau`, `LOESCHWIRKUNG_FREIGEGEBEN=false`, `REGELREGISTER_WIRKSAM=false`. Von 15 Tafelregeln sind 6 bestätigt, 5 vorläufig und 4 an `regelstatus` gebunden. `A32` (Bestätigungsprotokoll `m.bestaetigungen`) wird **nur gezählt** und nie gelöscht.

**Nur lesende Zählvorschau auf Kopie oder geprüfter Sicherung:**
```bash
node werkzeug/datenschutzlauf-zaehlvorschau.mjs <SICHERUNG_ODER_KOPIE> --stichtag <JJJJ-MM-TT>
```

| Phase | Voraussetzung | Maßnahme |
|---|---|---|
| 1. Ist-Erhebung | geprüfte Sicherungskopie | Zählvorschau ausführen, Zahlen (fällig / würde löschen / zurückgehalten / A32) protokollieren |
| 2. Fach-/Rechtsklärung | Kanzlei & Betreiber (E-18 / S-9) | offene 10 Regeln + `A32`-Frist festlegen; `regelregister` pflegen |
| 3. Freigabe | externe Hashketten-Anker aktiv + Restore-Probe bestanden | erst dann Entscheidung über `CENTRIC_DATENSCHUTZLAUF=an` (getrennte Freigabe) |

## 4. Externe Hashketten-Anker initialisieren

**Zweck:** Initialisiert `regelregister-anker.json` und `vertragsstatus-anker.json` außerhalb der gesicherten Datenablage in `<ZUSTAND_ORDNER>` (überlappungsfrei zu `<DATEN_ORDNER>`).

1. **Trockenlauf (Standard, schreibt nichts):**
   ```bash
   CENTRIC_DATEN=<DATEN_ORDNER> CENTRIC_ZUSTAND=<ZUSTAND_ORDNER> \
     CENTRIC_PFEFFER=<GEHEIMNIS_AUS_ENV> \
     node werkzeug/anker-initialisieren.mjs --trocken --json
   ```
2. **Erstverankerung (Dienst vorher anhalten, damit keine parallelen Schreibvorgänge laufen):**
   ```bash
   CENTRIC_DATEN=<DATEN_ORDNER> CENTRIC_ZUSTAND=<ZUSTAND_ORDNER> \
     CENTRIC_PFEFFER=<GEHEIMNIS_AUS_ENV> \
     node werkzeug/anker-initialisieren.mjs --schreiben --json
   ```
3. **Ausgangscodes:** `0` = synchron/geschrieben, `1` = Prüffehler (beschädigter Datensatz/Hashkette, nichts überschrieben), `2` = Konfigurationsfehler (fehlende Umgebungsvariable oder Überlappung), `3` = Abweichung zu bestehendem Anker (nie still überschreiben).
4. **Anschluss:** Löschbuch (`loeschungen.json`) und Widerrufbücher werden über das eigene restic-Verfahren (`deploy/sicherung/widerrufbuch-sicherung.sh`) getrennt von der Anwendungsablage gesichert; Wiederherstellungen nach Löschungen fail-closed gegen das Buch prüfen.
5. **Bestandsinstallationen (FB4-04, Pflichtverankerung):** Seit der verpflichtenden Ankerprüfung bei gesetztem `CENTRIC_ZUSTAND` liefern bestehende Installationen mit nicht-leerem `regelregister:stand` ohne `regelregister-anker.json` fail-closed `503 REGISTER_UNGUELTIG` auf `/api/regelregister*` (auch lesend), bis `werkzeug/anker-initialisieren.mjs --schreiben` vor oder unmittelbar mit dem Rollout ausgeführt wurde. Erstschreibungen auf leeren Registern legen den Anker automatisch atomar (`0600`) an.

## 5. Überwachung Sicherungsschlüssel-Ablauf

`server/lib/sicherungsschluessel-ablauf.mjs` liefert rein lesend die Stufen `ok`, `hinweis`, `bald`, `dringend`, `unterbrochen`, `unbekannt` (bei unlesbarer Ablage oder defektem Ablaufwert fail-closed `unbekannt`). Eine aktive Alarmierung greift erst nach Anschluss an den Benachrichtigungsdienst (Betreiberentscheidung 8).
