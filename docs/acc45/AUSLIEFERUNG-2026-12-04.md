# Auslieferung 04.12.2026 – Bereitschaft für das gebündelte Deploy nach E-8 (W68)

Live ist `centric-dp:5a1dca7b`. Geprüft wird der Stand `w68/auslieferung` (Basis `origin/w67/intern`, 32ae85e8).
Alles lief lokal mit synthetischen Daten, ohne Serverzugriff und ohne `zustand/` des Servers. Alle Schalter waren aus.

## 1. Übersicht der Änderungen `5a1dca7b..HEAD`

**Umfang**
- 129 Commits, davon 94 ohne Merges.
- `server/`, `server.mjs` und `src/`: 78 Dateien, +4310/−362 Zeilen.
- `package-lock.json` ist unverändert (keine neuen Abhängigkeiten).

**Neue Umgebungsnamen im Code:** genau 2. Beide sind `schalter-aus` und ohne Wert aus (Abschnitt 3).

**Neue Routen:** 12.
- 7 unter `/api/vertretung/*`.
- 5 in `daten.mjs`.
- Ermittelt durch den Abgleich aller `pfad === …` und `config.path` in `server/funktionen/` beider Stände.

**Startmigration:** keine.
- Weder der neue noch der alte Stand ändert beim Start eine Raum- oder Kontodatei (Beleg in Abschnitt 2).
- Neue Felder entstehen nur beim Schreiben.

### 1.1 Lohn und Lohnfreigabe (S7/W52, W59 Nr. 1, W62, W63, W65) – 12 Commits

Commits: dbe7ee0b, 368cc2f8, b73b51b3, 1a07e92b, acc03aa0, b3631615, a05d6ca2, dazu deren rote Tests e119f837, 8fa4c18f, 3f1fd147, ef66c53d, 2a19eb40.

**Schalter**
- `CENTRIC_LOHN_FREIGABE_PERSON` ist **neu** (`schalter-aus`, nur genau `true`).
- `CENTRIC_LOHN_FREIGABE_STANDARD_AB` (`konfiguration`, in Produktion leer) hat eine **neue Bedeutung**. Der Wert allein stellt keinen Betrieb mehr um. Wirksam wird der Standard nur nach einer Einführung je Betrieb durch den Betreiber. Der früheste Monat ist jetzt `2027-02` statt `2027-01`.

**Datenfelder**
- `person.angelegtAm`: ein Serverstempel, **immer** gesetzt, auch ohne Schalter.
  - Neue Personen bekommen ihn beim PUT.
  - Bestandspersonen bekommen ihn erst beim ersten Vergabeversuch, und das nur mit dem Schalter (Lazy-Upgrade).
  - Er ist in keiner Rolle über `GET /api/bestand` sichtbar.
- Nur mit dem Schalter:
  - `person.lohnfreigabe`
  - `mandant.lohnfreigabeVerlauf`
  - `einstellungen.lohnFreigabeStandard`
  - an Freigabeereignissen `wer.zugang` und `wer.einzelrecht`
  - im Zustand `lohnfreigabe-widerruf.json`
- Diese Felder kommen nie über `PUT /api/bestand` und nie aus einer Sicherung.

**Entfallen:** `<CENTRIC_ZUSTAND>/lohn-freigabe-standard.json` wird nicht mehr gelesen.
- Der Live-Stand schreibt die Datei nur bei gesetztem `CENTRIC_LOHN_FREIGABE_STANDARD_AB`. In Produktion ist der Wert leer.
- Eine liegende Datei kann bleiben.

**Routen:** `POST /api/lohnfreigabe-recht`, `/api/lohnfreigabe-freigabeansicht`, `/api/lohnfreigabe-betreiberfreigabe` und `/api/lohnfreigabe-standard`. Bei ausgeschaltetem Schalter bzw. leerem Wert antworten alle vier mit 404.

**Sicherung:** Das Widerrufbuch hat eine eigene restic-Sicherung (`deploy/sicherung/`, W63). Das betrifft nur den Betrieb; die App bleibt davon unberührt.

### 1.2 Kontowiederherstellung mit Vertretung (E7-W) – 19 Commits

Commits: 0e5a4bc8 … 6be37136, 607a3bd1, 6f6bb12f.

**Schalter:** `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` ist **neu** (`schalter-aus`). Er wirkt nur zusammen mit `CENTRIC_KONTOWIEDERHERSTELLUNG=1` und dem Ablösebuch.

**Daten:** Schlüssel `vertretung:*` in der Ablage (Rückrufwege und Benennungen). Die Rolle `freigabe` steht in `rechte.mjs`. Geschrieben wird nur mit dem Schalter.

**Routen:** `/api/vertretung/benennen`, `bestaetigen`, `widersprechen`, `rueckrufweg-hinterlegen`, `rueckrufweg-bestaetigen`, `rueckruf-vermerken` und `gegenzeichnen`. Die Route ist ohne den Schalter inaktiv und antwortet mit 404.

### 1.3 Zeiterfassung, Korrekturen, Monatsabschluss (W56 D-2/Nr. 3, W57, W67 R9) – 11 Commits

Commits: 5c078135, 39c3db62, 6c785ee1, 7b42dcba, 0ad8f944, f1b1f07c, 47c43f70, 14638400, 32ae85e8, dazu die roten Tests ed24472f und 801407a8.

**Schalter:** keine neuen.

**Ohne Schalter wirksam**
- R9: Selbstfreigaben werden gekennzeichnet und gezählt.
- Platzhalter-Sitzungen bekommen 403 an `stempel-korrektur`.
- Die Vier-Augen-Wege prüfen die Zweitidentität. Das betrifft `korrektur-entscheiden` und `selbstauskunft-entscheiden` mit 403 `VIER_AUGEN`.

**Datenfelder (immer)**
- Am Korrekturereignis: `selbstfreigabe: true` und `selbstfreigabeMoeglich: true`.
- Im Verlauf des Monatsabschlusses: `selbstfreigaben: n`.

**Datenfelder (nur mit dem Modul „geteilter Dienst“ je Betrieb)**
- `einstempeln[…].abschnitt2` und `erfassung[…].zweiterAbschnitt`.
- Ein Stempelpaar über die Unterbrechung wird zum Prüffall.

**Routen:** keine neuen.

### 1.4 Branchenmodule (E-3, W54, W56, W64) – 9 Commits

Commits: cf86379f, b55fc51b, 21fcc925, f5f79597, 190d192b, 6c53328b, db4d7772, 8b72752b, 15464dd9.

- **Schalter:** keine. Die Module gelten je Betrieb, mit Paket und Modulschalter im Betrieb.
- **E-3:** Eine geänderte betriebliche Arbeitszeitgrenze braucht eine Grundlage und darf nie über dem Gesetz liegen. Unveränderte Altwerte blockieren nie.
- **W54:** Das Paket Klinik enthält Pflege, ohne doppelte Berechnung.
- **Werkzeug W64:** `werkzeug/modulpruefung.mjs`.

### 1.5 Zugänge und Verwalter (W55, W61 B3-2) – 4 Commits

Commits: 13a20b6a, dc3e668e, c393f11f, 66add846.

- **W55:** Neue Verwalterschlüssel gelten höchstens 90 Tage. Das ist ohne Schalter wirksam.
  - `laeuftAb` gab es schon live.
  - Bereits ausgestellte Schlüssel behalten ihr Datum.
- **Neue Route ohne Schalter:** `GET /api/zugaenge-gemeinsam` (B3-2). Sie ist nur für die Leitung als Person, nur lesend und ändert nichts.
- **Datenfelder:** `einstellungen.entwurfsmodell.uebergangGemeldet` und Mitteilungen der Art `zugangUebergang`. Beides gibt es nur bei aktivem Entwurfsmodell, also dunkel.

### 1.6 Preise (W59 Nr. 2) – 3 Commits

Commits: 053865cf, 5562167d, f746c09f.

- **Ohne Schalter wirksam:** Neu mitgebrachte Buchungen gehen nur unter der aktuellen Preisversion (sonst 422 mit dem Code der Preisversion).
- **Datenfelder:** keine neuen.

### 1.7 Planer und Intelligence (P18, W67 R10/R13) – 11 Commits

Commits: 85937ac3, 52be5951, d3238264, ec4aa59e, 439f376a, e3cca9d5, 739f7619, 1da7f87f, 259367f1, 07a29612, 5cb479b7.

- **Nur mit Entwurfsmodell (dunkel):**
  - P18 Nr. 4: Selbstauskunft „unveröffentlicht“.
  - P18-11 Nr. 5: Hinweis statt Sperre jenseits des Fensters. Die Migration legt dort nichts an.
- **R10:** Beispielfälle für Vorgaben (Rechenlogik).
- **R13:** ein Satz in der Oberfläche.
- **Schalter, Routen, Datenfelder:** keine neuen.

### 1.8 Sicherung und Rückweg (W51 S-6) – 3 Commits

Commits: f506df04, 2e57165a, 71a95566. Sie betreffen Betreiberblatt, Löschvorschau und den Z10-Nachweis (`widerrufbuchsicherung.mjs`, `gesund.mjs`). Neue Datenfelder gibt es keine.

### 1.9 Werkzeuge, Tests, CI, Doku, Website – 22 Commits

Dazu gehören Berichte, Entscheidungen, Kennzahlen, Inventur-Konsole, Geheimnis-Freigaben, CI-Jobs (`wcag-matrix`, `pruefung:modulpruefung`) und Testfristen. Die App ändert sich dadurch nicht.

## 2. Datenverträglichkeit – Hin- und Rückweg (Beleg)

### Werkzeug und Aufruf

Werkzeug: `werkzeug/datenvertraeglichkeit.mjs`. Der Lauf auf dem Lenovo (WSL2) mit Node 24 am 04.12.2026 ergab:

```
git worktree add --detach <scratch>/live 5a1dca7b     (node_modules verlinkt, package-lock unverändert)
node werkzeug/datenvertraeglichkeit.mjs --alt <scratch>/live --neu .
Ergebnis: bestanden 83 · fehlgeschlagen 0 · übersprungen 0   (Exitcode 0)
```

### Aufbau

- Eine Wegwerfablage `CENTRIC_DATEN` mit `CENTRIC_ABLAGE=dateien`, so wie auf dem VPS.
- Ein eigener Wegwerf-`CENTRIC_ZUSTAND`.
- Pfeffer und Verwalterschlüssel sind zufällig und werden nie ausgegeben.
- `NODE_ENV=development`.
- Kein Schalter ist gesetzt.

### Testdaten

- Zwei Muster-Betriebe über die API: `/einrichten` (Betreiber), `/api/bestand-anlegen` und `/api/zugaenge`.
  - „pflege“ mit dem Paket Pflege im Pilot.
  - „basis“ ohne Paket.
- In jedem Betrieb:
  - 4 Personen.
  - Zugänge für Leitung, Planung und Beschäftigte.
  - Plan für November und Dezember 2026.
  - Abwesenheit.
  - Gestempelte Tage als Altbestand.

### Phasen

| Phase | Stand | Was geschieht | Ergebnis |
|---|---|---|---|
| 1 | ALT `5a1dca7b` | Anlegen, Plan per PUT (Planung), 4 Stempelkorrekturen, Korrekturantrag und Entscheidung, Monatsabschluss 2026-10 | alles 200 |
| 2 | NEU | Start auf der Ablage von ALT, Lesen, neue Person per PUT, Selbstkorrektur der Leitung, Korrektur, Antrag und Entscheidung, Monatsabschluss 2026-11 | alles 200, kein Verlust |
| 3 | ALT (Rückweg) | Start auf der von NEU beschriebenen Ablage, Lesen, Rundweg-PUT wie die alte Oberfläche, Sperre des von NEU abgeschlossenen Monats, Wiederöffnen, Korrektur, erneuter Abschluss 2026-11, Korrektur im Dezember | alles wie erwartet, kein Verlust |
| 4 | NEU (wieder vorwärts) | Lesen, Korrektur im Dezember, Plan per PUT, Wiederöffnen und Abschluss 2026-11 | alles 200, kein Verlust |

### Was jeder Phasenwechsel prüft

- Der Start löscht keine Datei der Ablage.
- Der Start allein ändert keine Raum- oder Kontodatei. Ausgenommen sind nur Bremsen-, Takt- und Sitzungsdateien.
- Neu angelegt wird beim Start nur die Prozessmarke `.prozess`.
- `GET /api/bestand` liest den Stand der vorigen Phase ohne Verlust: Kein Pfad fehlt und kein Wert ist geändert (Vergleich je Feld).
- Die Ablage selbst (Kern und Monatsscherben) zeigt nach jedem PUT keinen Verlust. Das schließt die Serverfelder ein, die keine Rolle sieht.
- Keine Antwort 5xx in allen Phasen.

Der Vergleich ist selbst getestet: `pruefungen/w68-datenvertraeglichkeit.test.js`, 6 Fälle. Er meldet ein fehlendes Serverfeld, einen geänderten Wert und ein verkürztes Array.

### Befunde (Rollback)

1. **Der Rückweg geht ohne Datenverlust.**
   - Der alte Stand liest die vom neuen Stand beschriebene Ablage vollständig.
   - Er nimmt den Rundweg-PUT mit den neuen Feldern an (200). **Neue Felder verweigert er nicht.**
   - Er behält die neuen Serverfelder im Speicher, also `person.angelegtAm`, `korrekturen[].selbstfreigabe` und `verlauf[].selbstfreigaben`.
   - Danach liest der neue Stand alles wieder.
2. **Der vom neuen Stand gesetzte Monatsabschluss wirkt im alten Stand.** Eine Korrektur im Monat 2026-11 wird abgewiesen (4xx). Wiederöffnen und Abschließen gehen.
3. **Grenze:** Ein Monatsabschluss, den der alte Stand während des Rückwegs setzt, trägt keine Zahl `selbstfreigaben`. Der alte Stand kennt R9 nicht.
   - Der Vermerk in der Oberfläche fehlt dann für diesen Abschluss.
   - Die Kennzeichen an den Korrekturen bleiben erhalten.
   - Nach einem erneuten Abschluss im neuen Stand ist die Zahl wieder da. Belegt in Phase 4: Verlauf `abschluss:1, wiederoeffnung, abschluss:-, wiederoeffnung, abschluss:1`.
4. **Sitzungen** bleiben über jeden Versionswechsel gültig, 6 von 6 je Wechsel. Nach dem Deploy oder Rollback muss sich niemand neu anmelden.
5. **Beim ersten PUT ergänzt der neue Stand nur die neue Person.** Ihr Stempel `angelegtAm` ist enthalten. Bestandspersonen bleiben wertgleich; ein Lazy-Upgrade beim Lesen gibt es nicht.

### Nicht abgedeckt

Dafür ist ein eigener Lauf nötig, falls gewünscht:
- Kontositzungen (Konto statt Zugangscode).
- Zurückspielen einer Sicherung.
- Daten der Branchenmodule.
- Lohnexport und dessen Freigaben (im Lauf nicht ausgeführt).
- E7-W und das Einzelrecht. Beide sind aus; mit ihnen aus entstehen keine Daten.
- `NODE_ENV=production` (Betreiberfaktor).

## 3. Schalter

Test: `pruefungen/w68-auslieferung-schalter.test.js`, 7 Fälle, verdrahtet in `pruefung:acc45-werkzeuge`.

- Alle CENTRIC_-Namen in `server/`, `server.mjs` und `src/` stehen in `docs/acc45/RELEASE-SCHALTER.json`. Es gibt keine Lücke, und kein Eintrag ist ohne Code.
- Im Register stehen 108 Einträge:
  - 33 `schalter-aus`
  - 3 `standard-an`
  - 3 `sicher-aktiv`
  - 1 `freigabepflichtig`
  - 68 `konfiguration`
- Die beiden seit live neuen Namen sind `schalter-aus` und wirken nur bei genau `true`. Bei `""`, `1`, `TRUE`, ` true`, `ja` und `an` sind sie aus:
  - `CENTRIC_LOHN_FREIGABE_PERSON`
  - `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG`
- Ohne Umgebung liefern alle `…An()`-Getter in `server/lib/schalter.mjs` den Wert `false`, und `lohnStichtagRoh()` liefert `null`.
- Keine Vorlage der Auslieferung schaltet einen `schalter-aus` ein: weder `deploy/compose.yml` noch `Dockerfile` noch `.env.example` (unkommentiert). Eine Gegenprobe zeigt, dass eine eingeschaltete Zeile gefunden würde.

**Ohne Schalter wirksam** (keine Lücke, aber für den Deploy zu wissen):
- R9: Selbstfreigaben werden gekennzeichnet und gezählt.
- 403 für Platzhalter an `stempel-korrektur` und Zweitidentität an den Vier-Augen-Wegen.
- Verwalterschlüssel höchstens 90 Tage.
- Neue Buchungen nur unter der aktuellen Preisversion.
- E-3: Grundlage für geänderte Grenzen.
- `GET /api/zugaenge-gemeinsam`, nur Leitung und nur lesend.

Alle diese Punkte sind Betreiberentscheidungen oder Sicherheitsbefunde mit Review.
