# F25 – Plan für die Lastabnahme großer Betriebe (W181, 2026-12-05)

Beschluss F25 (`ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md`):
- Keine pauschale Freigabe großer Betriebe auf Grundlage lokaler Tests.
- Geprüft wird produktionsnah:
  - Schichtwechsel und Stempel;
  - Monatsabschlüsse;
  - parallele Planung mehrerer Betriebe;
  - große Historie;
  - Speicher und CPU;
  - Antwortzeiten, Fehlerquoten und Integrität.
- Zielgrößen sind 150 × 36 und 400 × 36.
- Freigegeben wird nach nachgewiesener Kapazität. Es gibt keine unbewiesenen Leistungsversprechen.

Dieses Dokument ist der Plan. Es gibt noch keine Freigabe, und keine Zahl hier ist ein Leistungsversprechen. Es wurde
keine Last gegen die Produktion, einen Kundenbetrieb oder den VPS erzeugt. Der Trockenlauf in §8 lief lokal und ist
**nicht produktionsnah**.

## 1. Zielgrößen

Gemeint ist die Zahl der Personen eines Betriebs × die Zahl der Monate Historie im Bestand. Die Größen stammen aus
den vorhandenen Messungen mit dem Generator von `werkzeug/wp48-messung.mjs`:

| Zielgröße | Bestand (Generator) | Monatsscherben | Woher |
|---|---|---|---|
| **150 × 36** | ≈ 40 MB | 36 + Kern | `LASTGRENZEN-UEBERSICHT.md` (N122) |
| **400 × 36** | ≈ 107 MB | 36 + Kern | ebenda |

Je Diensttag erzeugt der Generator eine bestätigte Ist-Zeit und einen Stempel, an etwa 8 % der Personentage eine
Abweichung und eine Schichtfolge F F S S N N - - - in 8 Einheiten. Echte Betriebe können anders aussehen, etwa mit
mehr Korrekturen, Abwesenheiten oder Nachweisen. Deshalb gehört die **tatsächliche Bestandsgröße** zum Ergebnis jedes
Laufs (§3, Ablagegröße). Die Zielgröße gilt als erreicht, wenn der Bestand mindestens so groß ist wie oben, nicht schon
bei der passenden Zahl von Personen.

## 2. Szenarien

Jedes Szenario läuft gegen genau eine Zielgröße. Zusätzlich gibt es einen ruhigen Nebenbetrieb „B“ (25 × 12), an dem
sich zeigt, ob ein großer Betrieb die anderen ausbremst.

| Nr. | Szenario | Ablauf | Vorhandener Baustein |
|---|---|---|---|
| L1 | **Schichtwechsel mit Stempelspitze** | Zuerst 50 Stempel gleichzeitig (2 Runden), dann 200 Stempel je Minute in Bündeln zu 10 über 10 min. Echte Bremse; der Client wiederholt wie die Oberfläche (c′) | `wp48-messung.mjs --stempel`, `werkzeug/last/lauf.mjs` S1, `pruefungen/last-stempeln.mjs` |
| L2 | **Monatsabschluss** | Den Vormonat abschließen, während L1 läuft, und danach allein. Dazu eine Korrekturrevision nach bestätigtem Lohnexport (WP-16c) | `wp48-messung.mjs --abschluss`, `wp16c-messung.mjs`, `wp16-messung.mjs` |
| L3 | **Parallele Planung mehrerer Betriebe** | 5 Betriebe, einer davon in Zielgröße, je 10 Planende, Teil-PUT bzw. PUT alle 30 s, dazu Lesen (GET je Rolle) | `werkzeug/last/lauf.mjs` S2, S5, `wp48-messung.mjs --teilput` |
| L4 | **Große Historie** | Die Zielgröße wird erzeugt und eingespielt. Danach je Rolle ein GET, Jahresansicht und Prüfung, ein Abschluss eines alten Monats und ein Lauf von Sicherung und Rücksicherung | `wp48-messung.mjs` (Generator), `synthetischer-altbestand.mjs` (Altform), `werkzeug/last/lauf.mjs` S3, S6 |
| L5 | **Löschlauf** | Täglicher Datenschutzlauf im **gleichen Modus wie die Produktion** (heute `vorschau`) über alle Betriebe, dazu der Löschlauf der Leitung über die Zielgröße, in Vorschau und bestätigt. Die bestätigte Ausführung gibt es nur auf der Wegwerfinstanz, mit Löschbuch | `pruefungen/wp48-loeschlauf.test.js`, `w149-loeschlauf-vorschau.test.js`, `w153-loeschlauf-testumgebung.test.js`, `werkzeug/datenschutzlauf-zaehlvorschau.mjs` |
| L6 | **Mischlast** | L1, L3 und eine Sicherung gleichzeitig, 30 min lang | `werkzeug/last/lauf.mjs` S5 |

Zu L5: `CENTRIC_DATENSCHUTZLAUF` bleibt in der Produktion auf `vorschau` (F23). Die aktive Löschung misst die
Wegwerfinstanz mit `an` nur als **getrennt markierte** Zusatzmessung. Sie ist keine Grundlage, den Schalter live
umzustellen.

## 3. Messgrößen und Schwellen

Die Schwellen kommen aus den bestehenden Abnahmezielen: WP-28 Testplan 3.6 (`werkzeug/last/lauf.mjs`), WP-48 §4.4
(`ABNAHME_ZIELE` in `wp48-messung.mjs`) und der Rahmen in `IONOS-BESTANDSPRUEFUNG.md` §1d. Neue Ziele werden hier
nicht erfunden. Wo noch keins besteht, steht „festlegen“: Darüber entscheidet der Betreiber vor dem Lauf.

| Messgröße | Wie | Schwelle |
|---|---|---|
| Antwortzeit Stempel p50/p95/p99 | je Anfrage, beim Client | p95 < 500 ms (S1) |
| Antwortzeit Teil-PUT bzw. PUT p50/p95/p99 | beim Client | p95 < 1 s (WP-48 Nr. 3); PUT unter Planungslast p95 < 1,5 s (S2) |
| Antwortzeit GET je Rolle p50/p95/p99 | beim Client | p95 < 2 s (S3) |
| Raumsperre beim Abschluss | Haltezeit der Sperre | < 2 s (Nr. 4) |
| Event-Loop-Blockade am Stück | `/gesund` und Messfühler, nur lokal | < 200 ms (Nr. 5) |
| Nebenbetrieb B: Antwortzeit max. und p95 | beim Client | p95 < 1 s; max. festlegen |
| Fehlerquote | Statuscodes; echte 409 getrennt gezählt | 0 % 5xx, 0 verlorene oder doppelte Stempel; 503 `SPEICHERN_BELEGT` nur mit erfolgreicher Wiederholung |
| RAM | `docker stats` außerhalb des Containers, je 5 s | Spitze < 80 % von 2048 MiB, kein OOM-Kill, nach dem Lauf wieder stabil |
| CPU | `docker stats` je 5 s, `vmstat` des Hosts | im Mittel < 3 von 4 vCPU; Host: Steal < 10 %, Load(15) < vCPU/2 (§1d) |
| Ablagegröße | `du` von `data/` und `zustand/` vor und nach dem Lauf, `bestandgroesse` aus `/gesund` | gemessen und berichtet; die Größe des Rumpfs bleibt ≤ `RUMPF_MAX` (6 MB), nie 413 |
| Integrität vorher und nachher | siehe unten | keine Abweichung |

**Integrität (vor dem Lauf, nach dem Lauf, nach Rücksicherung).** Alle Prüfungen laufen nur lesend:
1. **Ablage:** `node werkzeug/ablage-pruefen.mjs --daten <data>` und `node werkzeug/journal-pruefen.mjs`. Gefordert:
   keine unlesbaren oder fehlenden Scherben und kein liegengebliebenes Journal.
2. **Abdrücke:**
   - Je Betrieb der Kernabdruck (`kernAbdruck`, `server/lib/scherben.mjs`) und je Monatsscherbe der Abdruck (`abdruck`).
   - Für jeden abgeschlossenen Monat der Ist-Abdruck (`istAbdruck`, `server/lib/monatsabschluss.mjs`), gegen den beim
     Abschluss gespeicherten `abdruck`.
   - Gefordert: Unveränderte Monate behalten ihren Abdruck, und jeder Abschluss stimmt mit seinem gespeicherten Abdruck
     überein.
3. **MAC-Ketten und Siegel:**
   - Löschbuch (`loeschungen.json`: `vor`/`mac` je Eintrag, Siegel) und Widerrufbücher (Siegel, `kettenHuelle`).
   - Gefordert: Kette lückenlos, Siegel gültig, und nach L5 genau die erwarteten neuen Einträge.
4. **Stempel:**
   - Jede Erfolgsantwort steht als Stempel in der Ablage.
   - Kein Original ist verändert; Korrekturen sind nur angehängt (`stempelintegritaet.mjs`).
   - Die Zählung macht der Lastclient wie in `last-stempeln.mjs`.

Schritt 2 und 3 übernimmt `werkzeug/integritaet-abdruck.mjs` (W182, Test `pruefungen/w182-integritaet-abdruck.test.js`):

    CENTRIC_PFEFFER=<Pfeffer der Instanz> node werkzeug/integritaet-abdruck.mjs sammeln --daten=<data> --zustand=<zustand> --aus=vorher.json
    … Lauf …
    CENTRIC_PFEFFER=<Pfeffer der Instanz> node werkzeug/integritaet-abdruck.mjs sammeln --daten=<data> --zustand=<zustand> --aus=nachher.json
    node werkzeug/integritaet-abdruck.mjs vergleichen vorher.json nachher.json

- **Fail-closed:** Keine Räume oder ungeprüfte Bücher (ohne `CENTRIC_PFEFFER`) sind ein Befund. `sammeln` endet dann
  mit Exit 1.
- **Was gesammelt wird:** Das Werkzeug liest nur. Es speichert Abdrücke, MACs, Anzahlen und SHA-256 der Schlüssel,
  keine Inhalte.
- **Befund** (Exit 1), jeder der folgenden Fälle:
  - Raum oder Scherbe weg;
  - Siegel oder Kette falsch;
  - Löschbuch-Kette nicht fortgesetzt;
  - Widerruf verschwunden;
  - Abschluss-Abdruck ≠ Ist;
  - Monat nicht mehr abgeschlossen.
- **Änderung** (nur berichtet): geänderte oder neue Scherben, neue Bucheinträge.
- **Wo es läuft:** auf der Wegwerf-VM bei gestopptem Container oder auf einer Kopie von `data/` und `zustand/`, nie
  gegen die Produktion.
- **Was es nicht meldet:** Eine Scherbe, die laut Standvermerk fehlen müsste, aber schon vor dem Lauf fehlte. Dafür
  bleibt `werkzeug/ablage-pruefen.mjs` (Punkt 1).

## 4. Umgebung

**Produktionsnah heißt:**
- **Bild:** dasselbe Bild per Digest wie in der Produktion (`deploy/FREIGEGEBENE-IMAGES.md`), `pull_policy: never`.
- **Grenzen:** dieselben wie in `deploy/compose.yml`:
  - `memory 2048m`, `memswap_limit 2048m`;
  - `cpus "4"`, `pids 2048`;
  - `read_only`, `tmpfs /tmp`, `user 1000:1000`, `cap_drop ALL`.
- **Schalter:** derselbe Schalterstand wie in der Produktion. Der Betreiber nennt die **Namen und Werte der
  Schalter**, keine Geheimnisse. Die Liste wird mit `docs/acc45/RELEASE-SCHALTER.json` abgeglichen. Mit
  abweichendem Schalter (etwa `CENTRIC_STEMPEL_SEGMENTWEISE=true`) läuft nur ein **zweiter, getrennt
  ausgewiesener** Lauf.
- **Proxy:** Caddy davor, wie in der Produktion, damit TLS, XFF und die Bremsen mitgemessen werden.
- **Maschine:** gleiche Klasse wie der VPS, also IONOS, 6 vCPU und 7,7 GiB. Die Grenzen oben gelten für den Container.
- **Node:** Node 22, wie im Bild.

**Isolation.** Vorschlag: eine **Wegwerfinstanz**, also eine eigene VM nach `docs/acc45/STAGING-O2-VORBEREITUNG.md`.
- Eigener Pfeffer, eigener Verwalterschlüssel, eigene Ablage, eigenes Zertifikat. Nichts wird mit der Produktion
  geteilt.
- Nur synthetische Daten aus dem Generator, mit Personen „p1 …“ und Konten `@example.invalid`.
- Keine Sicherung in das Produktionsrepository; keine Mail- oder Push-Zustellung (Versand aus).
- Nach der Abnahme wird die VM gelöscht. Es bleiben nur Ergebnisdateien ohne Inhalte.

**Voraussetzung, offen:** `deploy/staging-o2/compose.yml` begrenzt heute auf `memory: 512m`, die Produktion
(`deploy/compose.yml`) auf `2048m` und `cpus "4"`.
- Für die Lastabnahme muss die Instanz die Grenzen der Produktion haben, sonst ist der Lauf nicht produktionsnah.
- Die Staging-Vorlage wird dafür **nicht** geändert (W182).
- Der Betreiber legt für die Abnahme-VM die Grenzen der Produktion fest, als bewusste, nur für diese Abnahme geltende
  Abweichung von der Staging-Vorlage, und nennt sie im Bericht. Ausdrücklich nicht in Frage kommt ein zweiter Container auf
dem Produktions-VPS: Er teilte CPU, RAM und Platte mit dem Kundenbetrieb.

**Wer führt aus, und was braucht der Betreiber?**

| Schritt | Wer | Was |
|---|---|---|
| VM anlegen (gleiche Klasse wie der VPS), DNS bzw. Zugriff nur aus der Liste | Betreiber | IONOS-Konto; keine Produktionszugänge |
| Bild per Digest freigeben, Schalterstand der Produktion nennen (nur Namen und Werte) | Betreiber | `deploy/FREIGEGEBENE-IMAGES.md`, Schalterliste |
| Geheimnisse der Instanz erzeugen und eintragen (Pfeffer, Verwalterschlüssel) | Betreiber | neu, nur für diese VM |
| Bestand erzeugen und einspielen, Lastclient starten, messen | Ausführender auf einem Lastrechner, nicht auf der Instanz selbst | Zugang zur Instanz-URL, kein Shell-Zugang zur Produktion |
| `docker stats`, `auslastung-messen.sh` auf der Instanz | Betreiber oder Ausführender mit Zugang zur VM | Shell auf der Wegwerf-VM |
| Integritätsprüfung vorher und nachher, Bericht | Ausführender | Ergebnisdateien |
| Freigabe je Zielgröße (§6) | Betreiber | Bericht |

**Netzclient und Einspielweg (W182).**

*Einspielen*, offline auf dem Lastrechner, mit dem Pfeffer **der Instanz**:

    CENTRIC_PFEFFER=<Pfeffer der Instanz> node werkzeug/last/einspielen.mjs --daten=<leer> --codes=<außerhalb des Repos> --personen=150 --monate=36

- Es schreibt mit dem echten Schreibweg die Räume `wegwerf-gross` (Zielgröße), `wegwerf-b` (25 × 12) und
  `wegwerf-plan-1` bis `-3` (25 × 12, für L3; `--planraeume`).
- Codes je Raum: `--planer` Planende (Standard 10). Im großen Raum gibt es dazu eine zweite Leitung p2 und
  Zuschläge, wie in `wp16c-messung.mjs`. Beides braucht L2 für die Vier-Augen-Freigabe und die Lohnzeilen.
- Es legt personengebundene Zugangscodes an: in der Ablage nur gepfeffert; die Codedatei bekommt Rechte 0600.
- Der Ordner wird auf der VM zu `data/` (Eigentümer 1000:1000), bevor der Container startet.
- Test: `pruefungen/w182-einspielen.test.js`, mit einer Probe über Loopback gegen `server.mjs`.

*Netzclient* (`werkzeug/last/ziel.mjs` und `netz-lauf.mjs`):

    node werkzeug/last/netz-lauf.mjs --ziel=https://wegwerf-<name>.<domain> --bestaetigung=wegwerf-<name>.<domain> --codes=<datei> [--szenario=L1|L2|L3|L5|L6|lesen|alle]

- **Sperrliste:** `centric-dienstplanung.de` mit jeder Unterdomain wird immer abgelehnt.
- **Gefordert sind:**
  - eine Wegwerf-Marke im ersten Namensteil;
  - https;
  - keine rohe IP-Adresse;
  - kein Pfad und keine Zugangsdaten in der URL;
  - ein zweites Mal getippter Hostname.
- **Vor der ersten Anfrage** werden Ziel und Produktion **einmal** aufgelöst. Teilen sie eine Adresse, oder ist eins
  davon nicht auflösbar, gibt es keinen Lauf.
- **Bindung:** Danach löst der Client nie neu auf. Jede Verbindung geht nur an die geprüften Adressen. Das schützt
  gegen DNS-Rebinding.
- **Proxy:** Ist eine Proxy-Umgebung gesetzt, bricht der Client ab. Gemeint sind `HTTP(S)_PROXY`, `ALL_PROXY` in
  jeder Schreibweise, `NODE_USE_ENV_PROXY` und `--use-env-proxy`.
- **Selbstbestätigung:** Der Client nimmt nur das Ergebnis von `zielAufloesen` an. Dieses lässt sich nicht nachbauen.
- **Während des Laufs** gehen Anfragen nur an `/api/…` und `/gesund`. Der Client folgt keiner Umleitung.
- **Loopback** ist standardmäßig aus, weil ein Tunnel oder der VPS selbst über Loopback die Produktion erreicht. Für
  lokale Proben gilt es nur mit `--loopback-port=<port>`, einem ausdrücklichen Port und `--bestaetigung=<host>:<port>`.
- Test: `pruefungen/w182-lastziel.test.js`, vier Mutanten rot.
- **Netzfehler** wie `ENETUNREACH`, `ECONNREFUSED` oder `ECONNRESET` werden mit Code gezählt.
  - Ist das Ziel schon vor dem Lauf nicht erreichbar, endet der Lauf mit Exit 1 und einer Meldung, ohne Absturz.
  - Testhaken gibt es nur unter Vitest (W184).
- **Umfang (W184):** L1, Lesen, L2, L3, L5 und L6 (`werkzeug/last/netz-szenarien.mjs`). Lokal sind sie nur per
  Loopback-Probe gegen `server.mjs` im kleinen Maßstab geprüft (`pruefungen/w184-szenarien.test.js`).
  - **L2:**
    - Abschluss des vorletzten Monats während L1, danach der Vormonat allein.
    - Danach die Korrekturrevision: Lohnexport, Korrektur beginnen, ein Nachtdienst entfällt im Plan, Abschluss
      ohne Freigabe (409), Freigabe durch die zweite Leitung, Revision 2.
    - Die Planänderung geht über den Teilweg, sonst über PUT. Bei 150 × 36 ohne Teilweg ist ein PUT erwartbar 413;
      dann misst L2 die Freigabe nicht und sagt das im Ergebnis.
  - **L3:** Alle Betriebe der Codes-Datei planen parallel, je `--planer`, alle `--takt` s, `--minuten` lang. Dazu
    kommt Lesen je Rolle. Der Nebenbetrieb B wird getrennt ausgewiesen; Teilweg und PUT werden getrennt gezählt.
  - **L5:** Löschlauf der Leitung je Betrieb, als Vorschau.
    - Bestätigt läuft er nur mit `--loeschen-bestaetigt`.
    - Kündigt die Vorschau eine Sperre an (Stempel-Unveränderlichkeit), wird nicht bestätigt, sondern berichtet.
    - Ohne `CENTRIC_TEILSPEICHERUNG` lautet das Ergebnis „Weg aus“.
    - Der tägliche Datenschutzlauf ist über das Netz nicht auslösbar; er wird auf der VM beobachtet.
  - **L6:** Stempelbündel ab Beschäftigtem `--ab` und L3 laufen gleichzeitig. Die Sicherung läuft daneben auf der VM.
- **Befund aus der Loopback-Probe (W184), kein Produktfehler:**
  - Auf Generatordaten meldet die Vorschau des Löschlaufs: „Nicht ausführbar: Das Löschen würde N Stempel
    verändern“. Grund sind Standort-Ergebnisse an Stempeln jenseits der Standortfrist.
  - Die Bestätigung weist der Server mit 403 `STEMPEL_UNVERAENDERLICH` ab, wie in der Vorschau angekündigt.
  - Folge für die Abnahme: Ein bestätigter Löschlauf der Leitung ist mit Generatordaten nicht messbar. Bei echten
    Betrieben mit Standortdaten sperrt dieselbe Regel den Lauf nach Ablauf der Frist. Die Vorschau bittet dann, den
    Betreiber zu verständigen.
  - Ob das so bleiben soll, entscheidet der Betreiber.

## 5. Vorhandene Werkzeuge und Messungen

| Werkzeug / Messung | Was es misst | Verwendung in F25 |
|---|---|---|
| `werkzeug/wp48-messung.mjs` (WP-48, W122, W133, W136, W139) | Generator n × m im Demobestandsformat; Größen; Teil-PUT, Abschluss, `--stempel`, `--abnahme` über den echten Handler, in-process | Generator für L4; Vorlauf für L1, L2 und L3; lokaler Trockenlauf §8 |
| `werkzeug/wp16-messung.mjs`, `wp16c-messung.mjs` (WP-16, WP-16c) | Monatsabschluss und Korrekturrevisionen, Matrix 60/150/400 × 12/24/36 | L2 (Abschluss, Korrekturrevision) |
| `werkzeug/last/lauf.mjs` + `messfuehler.mjs` (WP-28) | Szenarien S0 bis S6 gegen einen eigenen lokalen Server; p50/p95/p99, Statuscodes, Event-Loop, RSS, Dateizugriffe | Szenariovorlage für L1, L3, L4 und L6; Vorbild des Netzclients |
| `pruefungen/last-stempeln.mjs` (WP-02) | 200 Stempel/min in Bündeln, keine Verluste | Zählweise der Stempelintegrität |
| `werkzeug/messung-last-planer.mjs` (`MESSUNG-LAST-PLANER.md`) | Engine des Planers ohne Server, RSS-Spitze | Speicherbudget des Planer-Pools neben L3 |
| `werkzeug/schreibhalt-messung.mjs` (WP-28c) | Sicherung unter Dauerlast, Schnitte | L4 und L6 (Sicherung während Last) |
| `werkzeug/synthetischer-altbestand.mjs` (K4-P3) | Ablage in Altform, deterministisch | L4, Altform-Anteil |
| `werkzeug/p2-21-messung.mjs` | Fachprüfung beim Wiederherstellen | L4 (Rücksicherung) |
| `deploy/auslastung-messen.sh` | Host lesend: CPU, Steal, RAM, Platte, `docker stats` | Umgebungsmessung auf der Wegwerf-VM, nie gegen Produktion unter Last |
| `werkzeug/ablage-pruefen.mjs`, `journal-pruefen.mjs` | Lesbarkeit der Ablage, Journale | Integrität vorher und nachher |
| Messungen: `wp48-nachweis.md` (N122, N136, N139), `TEILPUT-STUFE2.md` (T6, T8, T9, u. a. Bestand-Strom W144), `LASTGRENZEN-UEBERSICHT.md`, `WP-16c-MESSUNG.md`, `wp16-nachweis.md` | Lokale Werte je Größe | Vergleich und Erwartung; **nicht** Grundlage einer Freigabe |

Was die lokalen Messungen schon zeigen (`LASTGRENZEN-UEBERSICHT.md`, alle lokal):
- Bei 150 × 36 erreichen ohne `CENTRIC_STEMPEL_SEGMENTWEISE` nur 18 % der 50 gleichzeitigen Stempel ihr Ziel.
- Der Teil-PUT liegt bei 150 × 36 bei p95 > 2 s, bei 400 × 36 bei p95 ≈ 7 s.

Mit dem heutigen Schalterstand ist deshalb zu erwarten, dass L1 und L3 bei beiden Zielgrößen die Schwellen verfehlen.
Der produktionsnahe Lauf soll das belegen oder widerlegen. Er ersetzt die Erwartung nicht.

## 6. Abnahmekriterien je Zielgröße

Eine Zielgröße gilt nur dann als **freigabefähig**, wenn **alle** folgenden Punkte auf der produktionsnahen Instanz
(§4), mit dem Schalterstand der Produktion, in **drei** Läufen erfüllt sind:
1. L1 bis L6 laufen vollständig, und jede Schwelle aus §3 ist im **Median der drei Läufe** eingehalten. Kein Lauf
   darf 5xx, einen verlorenen Stempel oder einen OOM-Kill zeigen.
2. Die Integrität vorher, nachher und nach Rücksicherung ist ohne Abweichung (§3, Punkte 1 bis 4).
3. Der Nebenbetrieb B bleibt unter seiner Schwelle.
4. Der Bericht nennt:
   - Bild-Digest, Schalterstand (Namen und Werte), VM-Klasse;
   - Bestandsgröße und Rohwerte;
   - jede Abweichung von diesem Plan.

Was daraus folgt:

| Zielgröße | Ergebnis | Folge |
|---|---|---|
| 150 × 36 | alle Kriterien erfüllt | Der Betreiber **kann** Betriebe bis zur gemessenen Bestandsgröße freigeben (gesonderte Entscheidung) |
| 150 × 36 | ein Kriterium verfehlt | Keine Freigabe. Der Befund geht mit Ursache (Sperre, Platte, CPU) an den Betreiber; mögliche Maßnahmen: Schalter (`STEMPEL-SCHALTER-VORLAGE.md`), Variante C |
| 400 × 36 | alle Kriterien erfüllt | wie oben, bis zur gemessenen Bestandsgröße |
| 400 × 36 | ein Kriterium verfehlt | Keine Freigabe; nach heutiger Erwartung erst mit Variante C (`LASTGRENZEN-UEBERSICHT.md`) |

Grundsätze:
- Ein Lauf mit anderem Schalterstand kann nur die Freigabe **dieses** Schalterstands begründen. Er gilt erst, wenn der
  Schalter auf dem eigenen, freigegebenen Weg live ist.
- Gemessen ist die Kapazität für die gemessene Bestandsgröße auf dieser Maschinenklasse. Daraus folgt **kein**
  Leistungsversprechen gegenüber Kunden, keine Zusage zu Antwortzeiten und keine Angabe in Website oder Vertrag.
- Lokale Werte, auch die aus §8, begründen keine Freigabe.
- Bis zur Freigabe bleibt die Frage aus `LASTGRENZEN-UEBERSICHT.md` „Entscheidungen“ Nr. 4 offen: ab welcher Größe
  gesperrt oder begleitet wird. Darüber entscheidet der Betreiber.

## 7. Reihenfolge

1. Werkzeuge (lokal, mit Tests):
   - erledigt in W182: Netzclient mit Sperrliste, Einspielweg, `integritaet-abdruck.mjs`;
   - erledigt in W184: L2, L3, L5 und L6 im Netzclient; Netzfehler ohne Absturz.
2. Lokaler Probelauf mit allen Szenarien (nicht produktionsnah, nur Funktionsprobe der Werkzeuge).
3. Betreiber: VM, Digest, Schalterstand, Geheimnisse der Instanz (§4).
4. Drei Läufe je Zielgröße, zuerst 150 × 36, dann 400 × 36.
5. Bericht und Entscheidung des Betreibers je Zielgröße. Danach wird die VM gelöscht.

## 8. Lokaler Trockenlauf 150 × 36 (lokal, nicht produktionsnah)

**Lokal, nicht produktionsnah.**

Umgebung:
- Laptop mit WSL2, 14 logische Kerne, 47 GiB RAM, Node v24.23.0.
- Keine Containergrenzen, kein Caddy.
- Anfragen in-process an den echten Handler (kein Netz).
- Schalter alle aus, wie die Vorgabe.
- Ein Lauf je Befehl, Stand `acc45/steuerung-archiv` (d2954c14).

Diese Werte begründen keine Freigabe. Sie prüfen nur, ob die Werkzeuge bei 150 × 36 laufen, und vergleichen mit
den früheren lokalen Messungen.

```
node werkzeug/wp48-messung.mjs --stempel --personen 150 --monate 36 --json        # L1-Vorlauf, 50 × 2 Stempel + Abschluss
node werkzeug/wp48-messung.mjs --abnahme --personen 150 --monate 36 --wiederholungen 5   # L3/L4-Vorlauf
```

| Messgröße | Wert (lokal) | Schwelle §3 | Früher (lokal) |
|---|---|---|---|
| Bestand (Generator) | 40,08 MB; Ablage 40,25 MB in 49 Dateien, Kern 245 KB, größte Scherbe 1,3 MB | – | 40,1 MB [N122] |
| Stempel, 50 parallel × 2 Runden | **18 × 200, 82 × 503 `SPEICHERN_BELEGT`** (18 % Erfolg) | 0 Verluste ohne Wiederholung | 18 % [N136] |
| Stempel p50 / p95 / max | 15 247 / 15 288 / 16 356 ms | p95 < 500 ms | – |
| Abschluss neben den Stempeln | 200 in 18 329 ms | Sperre < 2 s | – |
| Abschluss allein | 200 in 2 943 ms (1 Lauf) | Sperre < 2 s | Halt voll 2 245 ms [N122] |
| Teil-PUT p50 / p95 (5 Läufe) | 2 148 / 2 717 ms | p95 < 1 s | 2 250 [T6] |
| GET Leitung p50 / p95 (3 Läufe) | 1 255 / 1 406 ms, Antwort 41 MB | p95 < 2 s | – |
| Voll-PUT des ganzen Bestands | **413** (Rumpf > `RUMPF_MAX` 6 MB) | nie 413 | 413 [N122] |
| Event-Loop-Blockade am Stück | max. 188 ms (GET), 110 ms (Stempel) | < 200 ms | – |
| Nebenbetrieb B | Median 240 / max. 703 ms (Stempel); max. 969 ms (GET) | p95 < 1 s | – |
| `/gesund` während der Last | 463 × ok, max. 217 ms | – | – |
| RSS des Messprozesses (Server und Client zusammen) | max. 1,44 GB (Stempel), 1,24 GB (Abnahme) | < 80 % von 2048 MiB im Container | – |
| CPU | 117 % bzw. 113 % eines Kerns im Mittel | – | – |
| Integrität | nicht geprüft (Werkzeug fehlt, §3) | keine Abweichung | – |

Lesart:
- Die lokalen Werte bestätigen die früheren Messungen. Mit dem heutigen Schalterstand verfehlt 150 × 36 lokal die
  Schwellen für Stempel, Abschluss und Teil-PUT.
- Der Voll-PUT des ganzen Bestands bekommt 413; das ist seit WP-48 bekannt.
- Die RSS-Spitze von 1,44 GB ist nicht die des Servers allein, denn Client und Generator laufen im selben Prozess. Im
  Container mit 2048 MiB wäre das ein knappes Polster. Ob es reicht, zeigt erst `docker stats` auf der Instanz.
- 400 × 36 ist lokal nicht erneut gelaufen. Die früheren lokalen Werte stehen in `LASTGRENZEN-UEBERSICHT.md`.
- Erwartung für den produktionsnahen Lauf mit heutigem Schalterstand: L1, L2 und L3 werden für beide Zielgrößen die
  Schwellen verfehlen. Das ist eine Erwartung, kein Ergebnis.
- Die Rohwerte sind nicht versioniert. Die beiden Befehle oben erzeugen sie erneut.
