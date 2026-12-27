# Auslieferung 04.12.2026 – Bereitschaft für das gebündelte Deploy nach E-8 (W68)

Live ist `centric-dp:5a1dca7b`. Geprüft wird der Stand `w68/auslieferung` (Basis `origin/w67/intern`, 32ae85e8).
Alles lief lokal mit synthetischen Daten, ohne Serverzugriff und ohne `zustand/` des Servers. Die Datenverträglichkeit lief mit `NODE_ENV=production` und dem Live-Schalterstand sowie den Profilen in Abschnitt 2; kein Live-Schalter wurde geändert.

**Nachtrag W113 (04.12.2026):** Dieses Blatt beschreibt den Stand von W68. Was bis zum Kopf von `acc45/steuerung-archiv`
(`f5d2bcb2`) hinzukam, steht in [ABLAUF-E8-DEPLOY.md](ABLAUF-E8-DEPLOY.md) §13: statt zwei sind es jetzt **sieben** neue
Namen, alle `schalter-aus` und aus (§13.1); die ohne Schalter wirksamen Änderungen F4, F1, F13, F15, F16, F7, A-6, F14e und das
Kopfband je mit Live-Probe (§13.2); der Rückweg auf `5a1dca7b` je Änderung mit Lücken und einem neuen W68-Lauf (§13.3); die
Kandidaten für `funktionen.json` (§13.4). Abschnitt 3 und 4 unten gelten weiter, die Zahlen dort sind die von W68.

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
- `CENTRIC_LOHN_FREIGABE_STANDARD_AB` (`konfiguration`, in Produktion leer) hat eine **neue Bedeutung**. Der Wert allein stellt keinen Betrieb mehr um. Wirksam wird der Standard nur nach einer Einführung je Betrieb durch den Betreiber. Der früheste Monat war in W52 `2027-02` und ist seit NEU-3B (24.12.2026) `2027-01`.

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

**Routen:** `POST /api/lohnfreigabe-recht`, `/api/lohnfreigabe-freigabeansicht`, `/api/lohnfreigabe-betreiberfreigabe` und `/api/lohnfreigabe-standard`. Bei ausgeschaltetem Schalter bzw. leerem Wert antworten alle vier mit 404. W72: dazu `GET /api/lohnfreigabe-wartend` (Liste ohne Namen für die Oberfläche in „Selbststarts“), ohne Schalter ebenfalls 404 — die Karte erscheint dann nicht.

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

Werkzeug: `werkzeug/datenvertraeglichkeit.mjs`. Alle Läufe am 04.12.2026 auf dem Lenovo (WSL2), Node 24, mit `NODE_ENV=production`.

```
git worktree add --detach <scratch>/live 5a1dca7b     (node_modules verlinkt, package-lock unverändert)
node werkzeug/datenvertraeglichkeit.mjs --alt <scratch>/live --neu . --profil <profil>
```

| Profil | Schalter | Ergebnis |
|---|---|---|
| `live` (Vorgabe) | wie in der Produktion laut `docs/CENTRIC-STAND.md`: DEMO, SELBSTSTART, TEILSPEICHERUNG, ABSCHLUSS_SEGMENTWEISE, ABSCHLUSS_OHNE_SPERRE, IMPORT_AKTIV, SCHICHTMODELL_PFLEGE, HILFE_ASSISTENT=suche | bestanden 136 · fehlgeschlagen 0 · übersprungen 0 |
| `vierAugen` | `live` + `CENTRIC_LOHN_ZWEITE_FREIGABE=true` | bestanden 150 · fehlgeschlagen 0 · übersprungen 0 |
| `vollNeu` | `vierAugen` + `CENTRIC_LOHN_FREIGABE_PERSON=true` (neues Buch in `zustand/`) | bestanden 151 · fehlgeschlagen 0 · übersprungen 0 |
| `aus` | keine | bestanden 125 · fehlgeschlagen 0 · übersprungen 0 |

Der erste Lauf (`NODE_ENV=development`, ohne Schalter, nur Phasen 1–4) ergab bestanden 83 · fehlgeschlagen 0 · übersprungen 0.

- Das Profil `live` wird gegen `CENTRIC-STAND.md` getestet (`pruefungen/w68-datenvertraeglichkeit.test.js`), damit es nicht unbemerkt abweicht.
- Die Profile gelten nur für den Wegwerfserver. Kein Live-Schalter wird geändert.

### Aufbau

- Eine Wegwerfablage `CENTRIC_DATEN` mit `CENTRIC_ABLAGE=dateien`, wie auf dem VPS, und ein eigener Wegwerf-`CENTRIC_ZUSTAND`.
- Der Zustand wird bei keinem Versionswechsel zurückgesetzt, genau wie beim Rollback auf dem VPS.
- Pfeffer, Verwalterschlüssel und alle TOTP-Geheimnisse entstehen zufällig im Prüfprozess. Weder sie noch Codes oder Token werden ausgegeben.
- Der Server erhält nur die Umgebung des Profils, keine Schalter des Aufrufers.

### Testdaten und Konten

- **Verwalterfaktor** über `/einrichten/zweifaktor` (beginnen, bestätigen, Nachweis). Danach `/einrichten` mit dem Nachweis.
- **Betreiber** über `/einrichten`. In production verlangt seine erste Anmeldung den zweiten Faktor (403 `einrichten`). Er wird eingerichtet und bei jeder weiteren Anmeldung abgefragt.
- **Zwei Muster-Betriebe** über `/api/bestand-anlegen`: „pflege“ (Paket Pflege im Pilot) und „basis“.
- **Zugänge** über `/api/zugaenge`, jeweils mit frischem Betreibercode: zwei Leitungen (l1, l2) und Beschäftigte.
- **Planung:** persönlicher Code über `/api/einladung` und `/annehmen`, bestätigt mit dem Code der Leitung.
- **Selbststart-Betrieb** über `/starten`, in den Profilen mit `CENTRIC_SELBSTSTART`.
- **In jedem Betrieb:** 5 Personen, Plan September bis Dezember 2026, eine Abwesenheit und gestempelte Tage als Altbestand.

### Phasen

| Phase | Stand | Was geschieht |
|---|---|---|
| 1 | ALT `5a1dca7b` | Faktoren, Konten, Einladung, Selbststart; l2 richtet freiwillig den zweiten Faktor ein. Plan per PUT und per Teilspeicherung. 4 Korrekturen, Antrag und Entscheidung, **Selbstkorrektur der Leitung l1 (alte Regel, 200, Kennzeichen `selbstfreigabe`)**, Abschluss 2026-10. `vierAugen`: l1 gibt den Lohnexport 2026-10 frei; l1 selbst kann ihn nicht bestätigen (409). Zum Schluss die **Sicherung**: eine Dateikopie der Ablage. |
| 2 | NEU | Start auf der Ablage von ALT. Lohnexport 2026-10 bestätigt; in `vierAugen` bestätigt l2 die Freigabe aus ALT. Neue Person, Teilspeicherung. **Selbstkorrektur der Leitung: 403 `SELBSTKORREKTUR`, nichts geändert (W78 F4)**; dieselbe Zeit korrigiert die zweite, alte Leitung l2 (200). Korrektur, Antrag. Abschluss 2026-11 (zählt die Selbstfreigabe aus ALT) und 2026-09. Schichtmodell mit künftiger Fassung (W83 P6 (4)). `vierAugen`: l1 gibt 2026-09 frei. |
| 3 | ALT (Rückweg) | Start auf Ablage **und `zustand/`** von NEU. Rundweg-PUT und Teilspeicherung. Der in NEU exportierte Monat 2026-10 lässt sich nicht wiederöffnen (409). Lohnexport 2026-09 bestätigt; in `vierAugen` bestätigt l2 die Freigabe aus NEU, l1 wird abgewiesen. Eine Korrektur im abgeschlossenen Monat 2026-11 wird abgewiesen. Danach Wiederöffnen, Korrektur, **Selbstkorrektur der Leitung wieder angenommen (alte Regel)** und erneuter Abschluss. Modelländerung (Tage); die Fassungen bleiben in der Ablage unverändert. Die Korrektur von l2 bleibt erhalten. |
| 4 | NEU (wieder vorwärts) | Abschluss und Export aus ALT werden gelesen. Korrektur, PUT, Wiederöffnen, **Selbstkorrektur wieder 403 `SELBSTKORREKTUR`** und Abschluss 2026-11. Die Selbstfreigabe-Zählung ist wieder da: Geprüft wird, dass beide Selbstfreigaben aus ALT (Phase 1 und 3) gespeichert sind und der Abschluss mindestens zwei zählt. Fassung wie in Phase 2, Grundfassung = ALT-Stand. |
| 5 | NEU auf der Sicherung von ALT | Die Ablage wird durch die Kopie aus Phase 1 ersetzt; `zustand/` von NEU bleibt. Gelesen wird der Stand der Sicherung, ohne Spur der Phasen 2–4. Anmeldung aller Rollen, Betreiber mit Faktor, Selbststart-Raum. PUT, Teilspeicherung, Korrektur. Lohnexport 2026-10; in `vierAugen` bestätigt l2 die Freigabe aus der Sicherung. Abschluss, Wiederöffnen und erneuter Abschluss 2026-11. Ein neuer Raum mit Zugang (frischer Code). Der Kundenraumschutz gilt weiter (409 `kundenraum_gesperrt`). |

**Alte entscheidende Person (W83, Anpassung an W78 F4).** Über die Zeit einer Leitung entscheidet in NEU nur eine andere Leitung
oder Planung, deren Person und persönlicher Zugang mit zweitem Faktor seit mindestens 30 Tagen bestehen. Das Werkzeug richtet
dafür l2 ein: In Phase 1 richtet l2 den zweiten Faktor über `/api/anmelden` ein. Nach Phase 1, bei gestopptem Server und vor der
Sicherung, werden in der Wegwerfablage drei Werte zurückdatiert: `angelegt` des Codes und `aktiviert` des Faktors um 60 Tage,
`angelegtAm` der Person auf 2020-01-01. Das geschieht mit den Bibliotheken des alten Stands, wie in `pruefungen/entscheidende-alt.mjs`. Die
geprüften Daten-Eigenschaften bleiben bestehen: Das Kennzeichen `selbstfreigabe` übersteht ALT→NEU→ALT→NEU, und NEU zählt es im
Abschluss. Hinzu kommt die Prüfung, dass die von NEU geschriebene Korrektur nach dem Rückweg erhalten bleibt.

### Was jeder Phasenwechsel prüft

- Der Start löscht keine Datei, weder in der Ablage noch in `zustand/`.
- Der Start allein ändert keine Raum- oder Kontodatei. Ausgenommen sind Bremsen-, Takt- und Sitzungsdateien, darunter `centric-sitzungen/skbindung`: Diese Datei erneuert jeder Start mit Absicht (Schlüsselepoche, `server/lib/schluesselepoche.mjs`).
- Alle Rollen melden sich an.
- `GET /api/bestand` liest den Stand der vorigen Phase ohne Verlust; in Phase 5 den Stand der Sicherung. Verglichen wird je Feld.
- Die Ablage selbst (Kern und Monatsscherben) zeigt nach jedem PUT keinen Verlust, auch nicht bei den Serverfeldern.
- Nach dem Rückweg entfernt ALT keine Datei, die NEU in `zustand/` geschrieben hat. Das Buch `lohnfreigabe-widerruf.json` bleibt unverändert.
- In keiner Phase kommt eine Antwort 5xx.

Der Vergleich ist selbst getestet: `pruefungen/w68-datenvertraeglichkeit.test.js`, 7 Fälle. Er meldet ein fehlendes Serverfeld, einen geänderten Wert und ein verkürztes Array.

### Befunde

1. **Der Rückweg geht ohne Datenverlust.**
   - Der alte Stand liest die vom neuen Stand beschriebene Ablage vollständig.
   - Er nimmt den Rundweg-PUT mit den neuen Feldern an (200). **Neue Felder verweigert er nicht.**
   - Er behält die neuen Serverfelder im Speicher: `person.angelegtAm`, `korrekturen[].selbstfreigabe` und `verlauf[].selbstfreigaben`.
   - Danach liest der neue Stand alles wieder.
2. **Abschluss und Lohnexport wirken über den Versionswechsel.**
   - Ein in NEU abgeschlossener Monat sperrt Korrekturen in ALT. Wiederöffnen und Abschließen gehen.
   - Einen Monat mit bestätigtem Export kann ALT nicht einfach wiederöffnen (409, Korrekturprozess nötig).
   - Die vier Augen halten über den Wechsel. Eine Freigabe aus ALT bestätigt eine zweite Leitung in NEU, und umgekehrt.
   - Die freigebende Leitung selbst wird in beiden Ständen abgewiesen (409). Der Exportvermerk nennt l1 für die Freigabe und l2 für die Bestätigung.
3. **Grenze: R9-Zählung.** Ein Monatsabschluss, den der alte Stand während des Rückwegs setzt, trägt keine Zahl `selbstfreigaben`, weil der alte Stand R9 nicht kennt.
   - Für diesen Abschluss fehlt dann der Vermerk in der Oberfläche. Die Kennzeichen an den Korrekturen bleiben.
   - Nach einem erneuten Abschluss im neuen Stand ist die Zahl wieder da. Verlauf: `abschluss:1, wiederoeffnung, abschluss:-, wiederoeffnung, abschluss:1`.
4. **Sitzungen** bleiben bei jedem Versionswechsel gültig, 8 von 8, auch nach dem Zurückspielen der Sicherung. Nach Deploy oder Rollback muss sich niemand neu anmelden.
5. **Beim ersten PUT ergänzt der neue Stand nur die neue Person**, samt ihrem Stempel `angelegtAm`. Bestandspersonen bleiben wertgleich; beim Lesen wird nichts nachträglich ergänzt.
6. **Sicherung zurückspielen:** Eine von ALT geschriebene Ablage läuft unter NEU mit dem `zustand/` von NEU ohne Befund. Gelesen wird genau der Stand der Sicherung. Anmeldung mit Faktor, Schreiben, Abschluss und Lohnexport gehen.

### Nicht abgedeckt

- **Kontositzungen** (Konto statt Zugangscode). Live entstehen keine Konten, weil `CENTRIC_PUBLIC_REGISTRATION` aus ist; der Prüflink ist in production gesperrt.
- **Sicherungsschlüssel (`sk:`) über eine Wiederherstellung.** Die Schlüsselepoche ist seit live unverändert und macht sie nach jeder Wiederherstellung mit Absicht ungültig.
- **Daten der Branchenmodule und E7-W.** E7-W ist aus; ohne den Schalter entstehen keine Daten.
- **Zurückspielen mit restic.** Geprüft ist nur die Dateikopie, wie beauftragt.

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

## 4. Rückweg-Bewertung

Annahme für den Rollback: Das Bild `5a1dca7b` wird wieder gestartet. `data/` und `zustand/` bleiben so, wie NEU sie hinterlassen hat. Die Schalter bleiben wie live.

### Sicher

- **Kein Datenverlust auf dem Rückweg.** ALT liest und schreibt die von NEU beschriebene Ablage und verwirft dabei keine neuen Felder (Befund 1). NEU liest danach alles wieder.
- **Das Ablageformat ist unverändert.** `server/lib/ablage.mjs`, `teilweg.mjs` und `sitzungen.mjs` sind seit live bytegleich. Es gibt keine Migration und keine neue Fassung von Kern oder Scherbe.
- **Konten und Faktoren gelten in beiden Ständen:** Zugangscodes, persönliche Codes aus der Einladung, Betreiber- und Verwalterfaktor. `server/lib/zweifaktor.mjs` ist seit live unverändert.
- **Sitzungen** überleben jeden Wechsel (8 von 8).
- **Abschluss, Wiederöffnung, Lohnexport und vier Augen** wirken in beiden Richtungen (Befund 2).
- **ALT verträgt den `zustand/` von NEU**, siehe „Datenversion für `zustand/`“.
- **Eine Sicherung von ALT lässt sich unter NEU zurückspielen** (Befund 6).

### Nicht sicher oder mit Einschränkung

- **R9-Zählung:** Abschlüsse, die ALT während des Rückwegs setzt, haben keine Zahl `selbstfreigaben` (Befund 3). Wird der Vermerk gebraucht, den Monat nach dem erneuten Deploy in NEU wiederöffnen und abschließen.
- **Verhaltensänderung F1/F4 – nach einem Rollback gelten die alten Regeln wieder (bewusst so).** Das sind Regeln der
  Fachlogik, keine Datenformate. Deshalb prüft ALT sie nach einem Rückweg nicht, und Daten gehen dabei nicht verloren. Das
  W68-Werkzeug belegt es in Phase 2 bis 4. Betroffen sind diese Fälle:
  - **F4 Selbstkorrektur:** Eine Leitung oder Planung korrigiert ihre eigene Ist-Zeit, entscheidet über einen eigenen
    Korrekturantrag oder bestätigt eigene Zeit über den Speicherweg. In NEU gibt das 403 `SELBSTKORREKTUR`, in ALT 200 mit dem
    Kennzeichen `selbstfreigabe`. NEU zählt diese Kennzeichen im nächsten Abschluss.
  - **F4 alte entscheidende Person:** Über die Zeit von Leitung und Planung entscheidet in NEU nur, wessen Person und
    persönlicher Zugang mit zweitem Faktor seit mindestens 30 Tagen bestehen; sonst 403 `ENTSCHEIDENDE_NEU`. Dasselbe gilt
    für die Klärung im Ein-Personen-Betrieb (Betreiberfreigabe) und für die Datenrettungsfreigabe, die fail-closed ist. ALT
    kennt beides nicht.
  - **F1 Monatsabschluss:** Ein Abschluss über einen Platzhalter, einen Code ohne Merkmal oder eine Sitzung ohne Person gibt
    in NEU 403 `ABSCHLUSS_PERSON_FEHLT`. ALT nimmt ihn an.
  - **Nach dem erneuten Deploy** gelten die neuen Regeln wieder, ohne Migration. Was ALT in der Zwischenzeit angenommen hat,
    bleibt gespeichert und gekennzeichnet. Wird ein Vermerk gebraucht, den Monat in NEU wiederöffnen und abschließen.
- **Regeln, die ALT nicht kennt, prüft ALT nicht.** Das betrifft die ohne Schalter wirksamen Regeln aus R9 (403 für Platzhalter und Zweitidentität) und die Preisversion. Während des Rückwegs gelten die Regeln von live. Daten gehen dabei nicht verloren.
- **`CENTRIC_LOHN_FREIGABE_PERSON`** (live aus): ALT übergeht das Widerrufbuch `lohnfreigabe-widerruf.json` und das Einzelrecht.
  - Ein Widerruf, den NEU dort eingetragen hat, wirkt in ALT nicht.
  - ALT ändert das Buch nicht; nach dem erneuten Deploy gilt es wieder.
  - Ist dieser Schalter an, ist ein Rückweg deshalb nur vertretbar, wenn das Einzelrecht vorher ausgeschaltet wird.
- **E7-W** (live aus): Vertretungsvorgänge, die NEU angelegt hätte, kennt ALT nicht. Bei ausgeschaltetem Schalter entstehen keine.
- **Sicherungsschlüssel (`sk:`):** Jede Wiederherstellung der Ablage macht sie ungültig. Das ist gewollt und seit live unverändert. Nach dem Zurückspielen einer Sicherung müssen sie neu ausgegeben werden.

### Datenversion für `zustand/`

- **ALT und NEU nutzen dieselbe Datenversion für `zustand/`.**
  - Die Dateien: `schluessel-epoche.json`, `zugang-widerrufe.json`, `konto-widerrufe.json`.
  - Die Bibliotheken, die sie schreiben (`schluesselepoche.mjs`, `widerrufbuch.mjs`, `kontowiderrufbuch.mjs`), sind seit live bytegleich.
- **Nur mit `CENTRIC_LOHN_FREIGABE_PERSON=true` legt NEU eine weitere Datei an:** `lohnfreigabe-widerruf.json` (Fassung 2). ALT kennt den Namen nicht, lässt die Datei liegen und ändert sie nicht (geprüft im Profil `vollNeu`).
- **Jeder Start erneuert die Bindung in `schluessel-epoche.json`**, in beiden Ständen auf dieselbe Weise.
- **Beim Rollback wird `zustand/` nicht zurückgesetzt.** Geprüft ist: ALT startet auf dem von NEU geschriebenen `zustand/`, löscht keine Datei, alle Rollen melden sich an, und es kommt keine 5xx.
- **`zustand/` gehört nie in die Sicherung.** Nach dem Zurückspielen einer Sicherung bleibt der aktuelle `zustand/` bestehen, und die Widerrufe darin gelten weiter.

## 5. Bildprobe lokal (W76)

Stand `w75/branchen` @ `a8d89e72`, 04.12.2026, Lenovo (WSL2), nur lokal, synthetische Daten. Kein VPS, keine Registry.

### Grenze: ohne Docker (Ersatzprobe)

`docker build` war nicht möglich. Der Benutzer ist nicht in der Gruppe `docker` (`/var/run/docker.sock` root:docker 660 →
„permission denied“), `sudo` verlangt ein Passwort, eine andere Container-Laufzeit fehlt. Es gab daher **kein Bild
`centric-dp:probe-w76` und keinen Container**; nichts davon war aufzuräumen. Stattdessen eine **Ersatzprobe**:

- **Bildinhalt nachgestellt** aus der Stufe `bild` des Dockerfiles: genau die `COPY`-Quellen, gefiltert nach `.dockerignore`
  (302 Dateien), `npm ci --omit=dev` (Laufzeitpakete) und `dist/` mit `VITE_ANWENDUNG_URL=https://app.example.invalid`,
  `VITE_KONTAKT_MAIL=test@example.invalid`.
- **Laufzeit wie `deploy/compose.yml`, soweit ohne Container möglich:** `NODE_ENV=production`, Port 3000, uid 1000, Daten und
  Zustand je in einem `mktemp -d` im Scratchpad. Synthetische `.env` mit Zufallswerten für Pfeffer und Verwalterschlüssel,
  **alle Feature-Schalter aus**. Der App-Baum ist schreibgeschützt (`chmod -R a-w`, Ersatz für `read_only`), `HOME` ist ein
  leerer schreibgeschützter Ordner, `TMPDIR` ein eigener Ordner (Ersatz für das tmpfs `/tmp`).
- **Node 22:** Wiederholung mit Node 22.23.5 (nvm, Laufzeit des Bildes; Server-Prozess geprüft über `/proc/<pid>/exe`), mit
  neu gebautem Bildbaum (`npm ci --omit=dev` und `dist` unter Node 22). Der erste Lauf unter Node 24.23 ergab dieselben Zahlen.
- **Nicht nachgestellt:** schreibgeschütztes Wurzeldateisystem, `cap_drop ALL`, `no-new-privileges`, Speicher-/PID-Grenzen
  und die Alpine-Basis (musl statt glibc). Diese Punkte bleiben für eine echte Bildprobe offen.

### Ergebnisse

Ergebnisse unter Node 22.23.5 (gleich unter Node 24.23):

| Prüfung | Ergebnis |
|---|---|
| `GET /gesund` | 200 `{"status":"ok"}`; Startseite 200 |
| `werkzeug/staging-smoke.mjs` aus dem Bildbaum (Anmeldung, Plan lesen/schreiben, Stempeln, Kalender, Sicherung/Wiederherstellung, Raum löschen) | bestanden 51 · fehlgeschlagen 0 · übersprungen 0 |
| W64-Modulprüfung `werkzeug/modulpruefung.mjs --basis http://127.0.0.1:3000` (eigener frischer Server, da der Verwalterfaktor je Lauf entsteht) | Vorbereitung 25/25; Tabelle bestanden 106 · fehlgeschlagen 0 · übersprungen 2 (objektbericht, kontimodelle: keine eigenen Moduldaten, wie im Ablauf §1) |
| W68-Datenverträglichkeit `--alt 5a1dca7b --neu <Bildbaum> --profil aus` (production; Anmeldung aller Rollen, Plan, Korrekturen, Monatsabschluss, Lohnexport, Rückweg, Sicherung) | bestanden 125 · fehlgeschlagen 0 · übersprungen 0 (wie W68 im Quellbaum) |
| Schreibt der Dienst außerhalb von Daten/Zustand/TMPDIR? | **nein**: Bildbaum nach allen Läufen bytegleich (327 Dateien ohne `node_modules`, SHA-256 vorher/nachher), `HOME` leer, `TMPDIR` leer, 0 × EACCES/EROFS/EPERM, keine Fehlerzeile auf stderr |
| Fehlen Dateien im Bild? | **nein**: alle `COPY`-Quellen im Bau-Kontext; alle relativen Importe der 295 Server- und Werkzeugdateien lösen auf (0 fehlend); `werkzeug/*.mjs` im Bild syntaktisch gültig; `werkzeug/alarm-probe.mjs` im Bild (Trockenlauf ohne Kanal: Exit 2, nichts gesendet) |
| `werkzeug/modulpruefung.mjs`, `werkzeug/datenvertraeglichkeit.mjs` | **bewusst nicht im Bild**: Sie laufen vom Arbeitsplatz gegen die Basis-URL (MODULPRUEFUNG-ABLAUF §4: „Arbeitsstand: derselbe Commit … liest den Quelltext“). Kein Befund |

### Aufräumen

Server angehalten; Bildbaum, Altbaum, Daten-, Zustands-, TMPDIR- und HOME-Ordner sowie die synthetische `.env` gelöscht. Die
Prüfräume lagen nur in der Wegwerfablage. Für die echte Bildprobe (Container wie `deploy/compose.yml`) braucht es Zugriff
auf Docker (Benutzer in der Gruppe `docker`) oder einen anderen Rechner.
