# Sicherungskonzept — Ist und Ziel über alle Sicherungsarten (S-1)

**Stand 03.12.2026.** Grundlage: Betreiberentscheidung `docs/acc45/ENTSCHEIDUNG-SICHERUNG-2026-12-03.md` (S-1 bis S-10)
und der Ist-Zustand auf dem VPS `docs/acc45/SICHERUNG-IST-2026-12-03.md` (Koordinator, nur lesend). Bedienung der
Skripte: `docs/BETRIEB-SICHERUNG.md`. Keine Rechtsberatung; die rechtliche Einordnung gehört in die gebündelte
Rechtsprüfung (S-9).

Grundsätze aus der Entscheidung:

- **60 Tage** sind die vorläufig verbindliche technische **Zielsetzung** für Sicherungskopien — keine gesetzliche
  Frist und keine Zusage. Zugesagt wird nur, was nachgewiesen ist (S-9).
- **Ist und Ziel stehen getrennt.** Maßgeblich ist der tatsächliche Betriebszustand, nicht die Doku.
- **Verschachtelte Sicherungen verlängern die Gesamtaufbewahrung nicht** (Abschnitt 1).
- Irreversible Löschungen bestehender produktiver Daten oder Sicherungen nur nach der jeweiligen ersten Freigabe (S-10).

---

## 1. Die Rechnung: Verschachtelung

Eine Sicherung, die in einer anderen Sicherung steckt, lebt so lange wie **beide zusammen**: Eine In-App-Sicherung,
die am Tag 0 schon 30 Tage alt ist, liegt im restic-Snapshot dieses Tages; bleibt der Snapshot 18 Tage, ist ihr
Inhalt am Ende 48 Tage alt. Für jede Kette gilt deshalb:

**Gesamthöchstalter = Σ (Höchstalter + Laufzeitzuschlag) über Quelle und jede Hülle, in der sie steckt ≤ 60 Tage.**

**Laufzeitzuschläge (W13 K-3).** Ein Höchstalter wird nur beim nächsten Lauf durchgesetzt; bis dahin liegt die
Kopie länger. Eingerechnet werden je Glied: restic (R) +2 Tage (tägliches `forget`, Zählung ab dem jüngsten
Snapshot), In-App (I) und Spur (P) +1 (täglicher Datenschutzlauf), Objektversionen (V) +2 (der Lifecycle läuft beim
Anbieter etwa täglich, nicht auf die Stunde), lokale Kopien (L), Rückwegkopien (W), Vorlauf (VL) und Acronis (A) je +1.

**Glieder und Hüllen.** In restic stecken die Ablage mit In-App-Sicherungen, Spur und Vorlauf. In den alten
Objektversionen steckt restic. **Acronis umhüllt alles auf dem VPS** (W13 K-1): die Ablage selbst, die lokalen
Kopien, die Rückwegkopien, die Deploy-Sicherungen und den lokalen Arbeitsstand des Widerrufbuchs.

| Kurzzeichen | Größe | Ist | Ziel Variante 1 | mit Zuschlag |
|---|---|---|---|---|
| I | In-App-Sicherungen in der Ablage | **ohne Grenze** (Abschnitt 2, Nr. 4) | 30 | 31 |
| P | Spur `centric-spur` in der Ablage | 30, nicht durchgesetzt (Abschnitt 3) | 30, täglich durchgesetzt (S-8) | 31 |
| VL | Sicherungen vor dem Datenschutzlauf | 7 (S-3, seit 0ff4aa0c) | 7 | 8 |
| R | restic-Snapshots außer Haus | bis ~12 Monate | täglich 14, wöchentlich bis 18 | 20 |
| V | alte Objektversionen im Speicher | unbekannt | 5 | 7 |
| L | lokale Kopien auf dem VPS | nur Anzahl, **kein Höchstalter** | hart 7 (`LOKAL_HOECHSTALTER_TAGE`) | 8 |
| W | Rückwegkopien | keine Rotation | hart 14 (`RUECKWEG_HOECHSTALTER_TAGE`) | 15 |
| A | Acronis/IONOS-Sicherung des VPS | unbekannt | ≤ 13, oder ≤ 28 mit ausgenommenen Pfaden | ≤ 14 bzw. ≤ 29 |

Ketten in Variante 1 (mit Zuschlägen):

| Kette | Rechnung | Ergebnis |
|---|---|---|
| Ablage → restic → Versionen | 0 + 20 + 7 | 27 |
| In-App bzw. Spur → restic → Versionen | 31 + 20 + 7 | **58** |
| Vorlauf → restic → Versionen | 8 + 20 + 7 | 35 |
| In-App bzw. Spur → Acronis | 31 + 14 | 45 |
| In-App → lokale Kopie → Acronis | 31 + 8 + 14 | 53 |
| In-App → Rückwegkopie → Acronis | 31 + 15 + 14 | **60** |

**Deploy-Sicherungen (W13 M-1)** stehen nicht unter W: Die Sicherung der letzten erfolgreichen Auslieferung ist der
Rückweg des laufenden Images und fällt nur nach einer neuen erfolgreichen Auslieferung — ohne Deployments bleibt sie
unbegrenzt. `deploy-sicherungen/` wird deshalb **in jedem Fall** aus dem Acronis-Plan ausgenommen; Variante 1 mit
A ≤ 13 hängt an dieser Ausnahme.

**Acronis (W13 K-1, M-1).** `deploy-sicherungen/` ist immer ausgenommen (oben). Sonst bestimmt die längste Kette über
Acronis die Grenze: Bei I = 30 und W = 14 darf Acronis höchstens 13 Tage halten (mit Zuschlag 14). Lässt der IONOS-Plan
zu, auch `~/sicherung/`, `~/sicherungen-h8/` und `/opt/apps/centric-dienstplanung/*.vor-*` auszunehmen, bleibt nur die
Kette In-App → Acronis: A ≤ 28. Ohne jede Ausnahme hält Variante 1 die 60 Tage nicht. Das ist eine Frage an den
Betreiber (Abschnitt 5).

**prune-Rest (W13 K-3).** `forget --prune` entfernt die Daten vergessener Snapshots nicht vollständig: restic lässt
standardmäßig bis zu 5 % ungenutzte Daten in Paketen stehen (`--max-unused 5%`), bis ein späterer prune sie umpackt.
Solche Reste können älter sein als jedes Glied der Kette. Bei der Freigabe einmal mit `restic prune --dry-run`
messen, wie viel ungenutzt bliebe; ist es nennenswert, `--max-unused 0` für den täglichen Lauf vorsehen (mehr
Umpacken, mehr Übertragung).

**Folge für S-2:** Die Vorgabe `RESTIC_HOECHSTALTER_TAGE=60` des Werkzeugs entspricht dem Beispiel der Entscheidung,
hält die 60 Tage aber **nur**, wenn nichts in restic verschachtelt ist. Das ist nie der Fall (In-App, Spur). Bei der
Freigabe ist der Wert aus der gewählten Variante einzutragen, in Variante 1 `RESTIC_HOECHSTALTER_TAGE=18`,
`RESTIC_TAEGLICH_TAGE=14`.

**Keine harte Obergrenze:** restic zählt `keep-within` vom jüngsten Snapshot aus. Fallen Sicherungen aus, entfällt
kein Punkt, und das Budget wird um die Dauer des Ausfalls überschritten. Das ist gewollt (kein Totalverlust bei
Ausfall); der Totmannschalter meldet den Ausfall nach einem Tag, die Behebung ist Betriebspflicht.

**Höchstalter statt Anzahl (W13 K-2, D-1, D-2).** Lokale Kopien, Rückwegkopien und Deploy-Sicherungen werden heute nach
Anzahl gelöscht. „Die N neuesten bleiben immer“ ist kein Höchstalter: Ohne neue Läufe bleiben sie beliebig lange. Die
Werkzeuge haben dafür dunkle Optionen mit hartem Alter, auch für die N neuesten (alle Vorgabe aus):

- **Lokale Kopien (L):** `LOKAL_HOECHSTALTER_TAGE`. Durchgesetzt im Schritt `altersgrenzen` **vor dem Backup und
  unabhängig vom Erfolg des Laufs**; dabei bleibt nur die jüngste Kopie (die des letzten erfolgreichen Laufs) über das
  Alter hinaus. Nach dem Backup räumt Schritt 7 zusätzlich alles Ältere außer der Kopie dieses Laufs. **Bei Ausfall
  gibt es also keine harte Obergrenze für genau diese eine jüngste Kopie** — sie ist der lokale Rückweg, bis wieder
  ein Lauf gelingt; der Totmannschalter meldet den Ausfall nach einem Tag.
- **Rückwegkopien (W):** `RUECKWEG_VERZ` und `RUECKWEG_HOECHSTALTER_TAGE` — täglicher Auslöser im selben Schritt
  `altersgrenzen`, über `kopien-verschluesseln.sh aufraeumen … --juengste-hoechstens-tage X` mit X = D (rein hart),
  höchstens `RUECKWEG_BEHALTEN` (3) je Art. Nur verschlüsselte `*.vor-*.tar.gpg`; Klartext-`*.vor-*` bleiben unberührt,
  ihre Entfernung gehört zur Löschfreigabe.
- **Deploy-Sicherungen (8a):** `CENTRIC_DEPLOY_HOECHSTALTER_TAGE` in `deploy/deploy.sh` — ältere vollständige
  Sicherungen fallen, auch unter den `CENTRIC_DEPLOY_BEHALTEN` neuesten; nur die Sicherung des laufenden Deployments
  bleibt. Die Sicherung der letzten erfolgreichen Auslieferung (Marke) fällt nie in einem noch nicht erfolgreichen
  Lauf, auch nicht nach einem Vorwärtssprung der Uhr, sondern erst nach dem Erfolg, wenn die neue Marke geschrieben
  ist (W13 M-1). Durchgesetzt nur bei einem Deployment; zwischen zwei Deployments kein Auslöser. **Die
  Deploy-Sicherungen haben damit kein hartes Höchstalter und werden in jedem Fall aus dem Acronis-Plan ausgenommen.**

### Varianten (Entscheidung des Betreibers)

Ziele ohne Zuschlag; die Spalte „längste Kette“ rechnet die Zuschläge ein.

| Variante | I | P | R (täglich/wöchentlich) | V | L / W | A | längste Kette | Was sie kostet |
|---|---|---|---|---|---|---|---|---|
| **1 (Vorschlag)** | 30 | 30 | 14 / 18 | 5 | 7 / 14 | ≤ 13 mit ausgenommenen `deploy-sicherungen/` (≤ 28, wenn auch lokale und Rückwegkopien ausgenommen sind) | 60 | Server-Rückgriff nur gut 2½ Wochen; die Leitung kann 30 Tage selbst zurückholen |
| 2 | 14 | 14 | 14 / 36 | 5 | 7 / 14 | ≤ 29 | 60 | längerer Server-Rückgriff; In-App und Spur nur 2 Wochen (Spur unter den heute genannten 30 Tagen) |
| 3 | 7 | 7 | 14 / 43 | 5 | 7 / 14 | ≤ 30 | 60 | längster Server-Rückgriff; In-App-Rücksprung nur eine Woche |

Rechnung Variante 2: In-App → restic → Versionen 15 + 38 + 7 = 60; In-App → Rückweg → Acronis 15 + 15 + 30 = 60.
Variante 3: 8 + 45 + 7 = 60; 8 + 15 + 31 = 54.

Variante 1 wird empfohlen: Spätfehler im Plan bemerkt meist die Leitung, und sie holt sie aus der In-App-Sicherung
selbst zurück; der Server-Rückgriff (restic) dient dem Totalverlust, für den gut zwei Wochen reichen. Ihr Preis ist
ein kurzer Acronis-Plan, falls IONOS keine Pfade ausnehmen lässt.

**Widerrufbuch (W13 K-4)** steht außerhalb dieser Rechnung, als begründete Ausnahme (Abschnitt 2, Nr. 3).

---

## 2. Ist je Sicherungsart (03.12.2026)

| Nr. | Art | Ort | Höchstalter heute | Verschlüsselt | Wer löscht | Befund zum Ziel |
|---|---|---|---|---|---|---|
| 1 | restic außer Haus | `RESTIC_REPOSITORY` (S3), täglich 02:30 UTC | `--keep-daily 7 --keep-weekly 4 --keep-monthly 12`, bis ~12 Monate; 8 Snapshots, ältester 22.11. | ja (restic) | `sicherung-ausser-haus.sh`, jeder Lauf `forget --prune` | überschreitet; nach der neuen Regel entfiele heute errechnet kein Snapshot (alle jünger als 18 Tage; eine Löschvorschau lief noch nicht) |
| 2 | alte Objektversionen im Speicher | Bucket des restic-Repositorys | **unbekannt** (ob Versionierung und Lifecycle eingerichtet sind, ist auf dem VPS nicht sichtbar) | ja (restic-Inhalt) | Lifecycle des Speichers | Betreiber sieht im Speicherkonto nach |
| 3 | restic Widerrufbuch | eigenes Repository, stündlich | `--keep-last 200 --keep-daily 90` | ja | `widerrufbuch-sicherung.sh` | 90 Tage, über dem Ziel. **Begründete Ausnahme (Vorschlag, W13 K-4/D-3):** Das Widerrufbuch ist eine Sperrliste (widerrufene Codes und Konten), damit ein Restore keinen Widerruf rückgängig macht. Das lebende Buch hält seine Einträge ohnehin dauerhaft; eine Sicherung enthält also nichts, was nicht auch im Buch steht. Inhalt fast nur HMAC-Werte, dazu `betriebe[].person` als zufällige Personenkennung (pseudonym), keine Namen. **Die Ausnahme gilt nur, solange aus dem Buch nichts entfernt wird. Sobald S-4 Einträge entfernt, gilt auch für seine Sicherung die 60-Tage-Grenze.** Frage an die Rechtsprüfung (S-9). Zuschnitt in S-4 (W11) |
| 3b | weitere Protokolle und Hüllen auf dem VPS | Docker-Logs (json-file, 10 MB × 3), `betrieb-protokoll.log` (Deploy), Sicherungslogs `~/sicherung/log` (60 Tage), restic-Cache (`RESTIC_CACHE_DIR`, Index und Metadaten des Repositorys) | wie genannt; Rotation von `betrieb-protokoll.log` nicht erhoben | nein | Docker, Skripte | alle unter Acronis: Sicherungslogs halten bis 60 + A Tage; der restic-Cache enthält Metadaten (Pfade mit Raumkennungen), keine Inhalte |
| 3a | lokaler Arbeitsstand des Widerrufbuchs | `STATUS_VERZEICHNIS/widerrufbuch/` (Stufe; die Vergleichsstände `vorher`/`nachher` entfernt das Skript am Ende; bei W13 „widerrufbuch-letzte“) | jeweils der letzte Stand, überschrieben | nein | `widerrufbuch-sicherung.sh` | liegt unter Acronis (A); Inhalt wie Nr. 3 |
| 4 | In-App-Sicherungen | Ablage `sicherung:<raum>:<marke>` (in restic, lokalen Kopien, Rückwegkopien, Acronis mitgesichert) | beim Anlegen 20 neueste je Kontingent + je älterem Tag die jüngste, **ohne Höchstalter** (`auszuduennen`, `server/funktionen/daten.mjs`); 90 Tage (`SICHERUNGS_PLAN`) **nur im Datenschutzlauf-Modus „an“**, und auch dann **außer den 20 neuesten je Kontingent und Sicherungen ohne Zeitangabe** — das gilt auch für manuelle Sicherungen | wie die Ablage (Klartext auf der Platte) | die App beim Anlegen; der Datenschutzlauf nur in „an“ (heute „vorschau“) | **kein wirksames Höchstalter** |
| 5 | Sicherungen vor dem Datenschutzlauf | Ablage, Kontingent „vorlauf“ | 7 Tage, eigene Kategorie, nur der betroffene Betrieb (S-3) | wie die Ablage | Datenschutzlauf | entstehen nur im täglichen Datenschutzlauf, nur im Modus „an“ und nur, wenn etwas fällig ist — nicht im Löschlauf der Leitung; heute also keine |
| 5a | automatische Sicherungen „vor Verlust“, „vor Wiederherstellung“, `vor-zerlegung` | Ablage | wie Nr. 4; `vor-zerlegung` ist ein fester Schlüssel, der nie ersetzt wird (`server/lib/bestand.mjs`) | wie die Ablage | wie Nr. 4 | „vor Verlust“ entsteht beim Speichern, wenn ein Bestand auffällig schrumpft, „vor Wiederherstellung“ vor dem Zurückspielen (beide `server/funktionen/daten.mjs`), `vor-zerlegung` einmal bei der Zerlegung eines Altbestands |
| 6 | Acronis (IONOS) | Agent auf dem VPS (`aakore`, `acronis_mms`); umhüllt alles auf dem VPS | **unbekannt** | **unbekannt** | IONOS-Plan | Plan, Aufbewahrung, Verschlüsselung und ausnehmbare Pfade im IONOS-Kundenbereich nachsehen (Betreiber); bis dahin keine Zusage |
| 7 | lokale Kopien des Sicherungslaufs | `~/sicherung/lokal/` | 7 Stück (`LOKAL_BEHALTEN=7`), kein Höchstalter | **nein** | `sicherung-ausser-haus.sh` Schritt 7 (Anzahl) | Verschlüsselung (S-6, `LOKAL_VERSCHLUESSELN`) und hartes Alter (`LOKAL_HOECHSTALTER_TAGE`) bereit, beides nicht eingeschaltet |
| 7a | Altkopien H8 | `~/sicherungen-h8/` | 3 Kopien (02.11., 02.11., 22.11.), keine Rotation | **nein** | niemand | überschreitet bald; Entfernung nach Freigabe |
| 8 | Rückwegkopien vor Deployments | `/opt/apps/centric-dienstplanung/*.vor-*` | 22× `data.vor-`, 22× `zustand.vor-`, 28× `.env.vor-`, 22× `compose.override.yml.vor-`, dazu `data.vor-rc-20261011…` (~80 Tage) und 3× `compose.yml.vor-*`; **keine Rotation** | **nein** (0600/0700) | niemand | überschreitet; `.env.vor-*` und `zustand.vor-*` tragen Geheimnisse bzw. die Schlüsselepoche |
| 8a | Deploy-Sicherungen | `deploy-sicherungen/` (`deploy/deploy.sh`) | die 5 jüngsten vollständigen + die der letzten erfolgreichen Auslieferung, **unbegrenzt** | nein | `deploy/deploy.sh` (Anzahl) | Bestand auf dem VPS nicht erhoben; in jedem Fall aus dem Acronis-Plan ausnehmen (W13 M-1) |
| 9 | temporäre Wiederherstellungskopien | `~/sicherung/probe/`, Arbeitsordner der Restore-Anleitung, `.unfertig-*` | Probe räumt selbst auf (heute leer); Werkzeuge entfernen ihre Zwischenordner | – | Skripte; Handkopien der Betreiber | in Ordnung; Handkopien nach einem Restore sind nicht geregelt |
| 10 | Protokolle | Sicherungslogs `~/sicherung/log` (60 Tage), `cron.log` (gekürzt), Container-Log (10 MB × 3), `centric-spur` in der Ablage (30 Tage), Protokoll des Datenschutzlaufs in der Ablage, `betrieb-protokoll.log` | wie genannt | nein (Spur: in restic ja) | Skripte bzw. App | Spur: Befund Abschnitt 3 |

---

## 3. Befunde (Altpunkte aus V-SICH §8a, mit den Korrekturen von W13)

1. **In-App-Sicherungen altern heute nicht aus.** Das Höchstalter von 90 Tagen gilt nur im Modus „an“ des
   Datenschutzlaufs, und auch dann bleiben die 20 neuesten je Kontingent und Sicherungen ohne Zeitangabe (auch
   manuelle). Ein Zurückspielen bringt Gelöschtes zurück, solange der Modus nicht „an“ ist (T-15).
2. **Die Kopie vor dem Datenschutzlauf** gehört zum täglichen Datenschutzlauf (nur Modus „an“, nur bei Fälligem),
   nicht zum Löschlauf der Leitung. Sie hielt früher den ganzen Raum bis zu 90 Tage; seit S-3 nur den betroffenen
   Betrieb, höchstens 7 Tage, ohne Verlängerung durch andere Regeln. Die frühere Lücke galt erst ab Modus „an“.
   Eine Sicherung nur der gelöschten Datensätze wurde verworfen: Für sie gibt es keinen Rückweg, die
   Betriebssicherung ist mit `betriebWiederherstellen` zurückspielbar.
3. **„vor Verlust“** entsteht beim Speichern, wenn ein Bestand auffällig schrumpft (`server/funktionen/daten.mjs`),
   und gehört zum Kontingent „automatisch“.
4. **Die Zusage „Sicherungskopien binnen 60 Tagen“** steht im Altbestand von AVV und AGB
   (`docs/legal/BACKUP-AUFBEWAHRUNG-ENTSCHEIDUNG.md`, Abschnitt 3); der Entwurf `legal/compliance-v1` gibt sie nicht.
   Heute widerspricht ihr die restic-Regel (bis ~12 Monate) und Nr. 1.
5. **Der Betriebsname steckt in der Raumkennung** und erscheint in Dateinamen der Ablage, in restic-Pfaden und in den
   lokalen Kopien. Neue Räume bekommen zufällige Kennungen (S-7, W4); bestehende bleiben.
6. **Nach einem Voll-Restore** gibt es heute kein Verfahren, Löschungen nachzuziehen; das Löschprotokoll liegt in der
   Ablage und geht mit zurück. Lösung: getrennter Lösch- und Anonymisierungszustand unter `zustand/` (S-4, S-5, W11).
7. **`centric-spur`** (im Repository geprüft, nicht auf der Produktion). Eine Zeile trägt:
   - die Raumkennung (mit Betriebsname), die betriebsinterne Personenkennung, Rolle, Weg und Tag;
   - das IP-Kürzel als HMAC mit einem Schlüssel aus dem Pfeffer — **ohne Pfeffer als ungesalzener SHA-256**, auf
     64 Bit gekürzt;
   - freien Text im Feld `zusatz`;
   - **Klarnamen** nur in den Zeilen zum zweiten Faktor und zum Verwalter (`server/funktionen/einrichten.mjs`): die
     Namen der Verwalter bzw. des Betreibers. Namen von Kundenpersonen wurden nicht gefunden.

   Gelöscht wird nach 30 Tagen (`spurAufraeumen`), aber **nur** im Modus „an“ des Datenschutzlaufs oder mit 10 %
   Wahrscheinlichkeit beim Aufruf der Betreiber-Lage. In restic hält die Spur so lange wie die Sicherung selbst.
   Ziel (S-8): 30 Tage als fester täglicher Schritt unabhängig vom Modus; ohne Pfeffer die IP verwerfen; `zusatz` nur
   aus einer festen Liste; Klarnamen durch eine Kennung ersetzen.

---

## 4. Ziel je Sicherungsart

„Bereit“ heißt: Werkzeug und Doku liegen vor, eingeschaltet wird nach Freigabe. Höchstalter nach Variante 1.

| Nr. | Art | Höchstalter (Ziel) | Ort | Verschlüsselung | Wer löscht | Weg | Stand |
|---|---|---|---|---|---|---|---|
| 1 | restic außer Haus | 18 Tage (täglich 14, wöchentlich bis 18), gemessen am jüngsten Snapshot; prune-Rest messen | S3 | restic | `sicherung-ausser-haus.sh` (`RESTIC_AUFBEWAHRUNG=hoechstalter`) | S-2 | bereit; Löschvorschau `restic-loeschvorschau.sh`, Freigabe offen |
| 2 | alte Objektversionen | 5 Tage | S3 (Lifecycle) | restic | Lifecycle (`s3-lifecycle.json.beispiel`) | S-2 | Betreiber richtet ein bzw. bestätigt; Löschungen innerhalb der Frist erkennen |
| 3 | Widerrufbuch | 90 Tage als begründete Ausnahme (Vorschlag), sonst nach S-4 | eigenes Repository | restic | `widerrufbuch-sicherung.sh` | S-4 (W11) | offen |
| 4 | In-App-Sicherungen (mit 5a) | 30 Tage, ohne Ausnahme für die 20 neuesten über dem Höchstalter; Sicherungen ohne erkennbares Alter (`ohneAlter`, heute immer behalten) werden gemeldet und nach Freigabe entfernt; `vor-zerlegung` nach Prüfung entfernen | Ablage | wie die Ablage | Datenschutzlauf (Plan) | S-8 | offen: `SICHERUNGS_PLAN` anpassen, erst mit Modus „an“ wirksam |
| 5 | vor dem Datenschutzlauf | 7 Tage | Ablage | wie die Ablage | Datenschutzlauf | S-3 | umgesetzt (0ff4aa0c) |
| 6 | Acronis | ≤ 13 Tage, oder ≤ 28 mit ausgenommenen Pfaden (Abschnitt 1) | IONOS | laut IONOS | IONOS-Plan | Betreiber | offen: Plan nachsehen, ggf. anpassen |
| 7 | lokale Kopien | hart 7 Tage | `~/sicherung/lokal` | gpg AES256, Schlüssel getrennt | Schritt 7 (Anzahl und `LOKAL_HOECHSTALTER_TAGE=7`) | S-6 | bereit (`LOKAL_VERSCHLUESSELN=ja`, `LOKAL_HOECHSTALTER_TAGE=7`) |
| 7a | Altkopien H8 | entfallen | – | – | Betreiber nach Freigabe | S-6/S-10 | nach geprüftem Ersatz |
| 8 | Rückwegkopien | hart 14 Tage, höchstens die jüngsten 3 je Art; `zustand` wird nie zurückgetauscht | App-Verzeichnis | gpg (`deploy/rueckweg-sichern.sh`) | täglich im Schritt `altersgrenzen` (`RUECKWEG_HOECHSTALTER_TAGE=14`) | S-6 | bereit; Klartext-Altkopien nur über die Löschfreigabe |
| 8a | Deploy-Sicherungen | 14 Tage bei jedem Deployment (`CENTRIC_DEPLOY_HOECHSTALTER_TAGE=14`); die geschützte erst nach der nächsten erfolgreichen Auslieferung — kein hartes Höchstalter, daher in jedem Fall aus Acronis ausgenommen | `deploy-sicherungen/` | offen (Vorschlag: wie Nr. 8) | `deploy/deploy.sh` | S-6 | offen |
| 9 | temporäre Kopien | Ende des Vorgangs | 0700-Ordner | – | Werkzeug bzw. Betreiber | – | Restore-Anleitung: Handkopien nach Abschluss löschen |
| 10 | Protokolle | Spur 30 Tage (täglich durchgesetzt); Sicherungslogs 60 Tage | wie heute | – | App bzw. Skripte | S-8 | offen (Spur) |

---

## 5. Freigaben und Reihenfolge

1. **Betreiber nachsehen:** Acronis-Plan (Nr. 6: Aufbewahrung, Verschlüsselung, ob sich Pfade ausnehmen lassen);
   Versionierung und Lifecycle-Frist des restic-Buckets (Nr. 2);
   zweite Ablage des Kopienschlüssels (S-6, `docs/BETRIEB-SICHERUNG.md` 2.10).
2. **Bedingungen vor der Löschfreigabe:** `restic prune --dry-run` gemessen und der prune-Rest bewertet (Abschnitt 1);
   täglicher Auslöser für die Rückwegkopien eingeschaltet (`RUECKWEG_VERZ`, `RUECKWEG_HOECHSTALTER_TAGE`) und
   `LOKAL_HOECHSTALTER_TAGE` gesetzt; `deploy-sicherungen/` in jedem Fall aus dem Acronis-Plan ausgenommen
   (zusätzlich `CENTRIC_DEPLOY_HOECHSTALTER_TAGE=14`).
3. **Variante wählen** (Abschnitt 1). Danach die Rechtstexte (AVV, Löschkonzept, heute 7/4/12) zusammen mit der
   Umstellung ändern (S-9).
4. **Verschlüsselung einschalten** (S-6): `LOKAL_VERSCHLUESSELN=ja`, Rückwegsatz mit `rueckweg-sichern.sh`.
5. **Löschfreigabe vorlegen** (Koordinator): restic-Löschvorschau mit den Werten der Variante (Zahl der entfallenden
   Snapshots, bleibende Punkte, letzte Probe), `restic prune --dry-run` (prune-Rest), Altkopien (H8, `*.vor-*`, `data.vor-rc`) nach geprüftem verschlüsseltem Ersatz.
6. **Datenschutzlauf** (S-8): Zählvorschau auf einer Kopie, dann Modus „an“ — erst damit greifen Ziel Nr. 4 (In-App) und die
   Wiederanwendung beim In-App-Zurückspielen.
7. **Restore-Wiederanwendung** für den Server-Restore (S-4, S-5, W11).

---

## 6. Datenschutzlauf „an“ vorbereiten (S-8)

**Bestätigt und vorläufig.** Jede Datenart, die der Datenschutzlauf oder das Zurückspielen einer Sicherung löschen kann,
hängt an genau einer Regel der Tafel `server/lib/loeschregeln.mjs` (Kennung, Status, Frist, gesetzliche
Aufbewahrung, Wirkung nach dem Zurückspielen). **Vorläufige Regeln löschen nichts**, auch im Modus „an“: Der Lauf
zählt das Fällige und vermerkt es als zurückgehalten (`datenschutzlauf:letzter`: `regelnVorlaeufig`, `zurueckgehalten`,
`sicherungenZurueckgehalten`, `feeddatenZurueckgehalten`, `abbilderZurueckgehalten`). Das Zurückspielen einer Sicherung
wendet ebenfalls nur bestätigte Regeln an (Wiederherstellungsschutz). Der Löschlauf der Leitung in der Oberfläche
bleibt unverändert.

| Regel | Datenarten | Status (Vorschlag W5) | Grund |
|---|---|---|---|
| AUFB-PLAN-01 | Plan-, Zeit-, Stempeldaten, Änderungsvermerke, eingefrorenes Ist, Abbilder | bestätigt | Frist stellt der Betrieb ein; Untergrenze 24 Monate (§ 16 Abs. 2 ArbZG, § 17 Abs. 1 MiLoG) im Code |
| AUFB-STAMM-01 | ausgeschiedene Personen (anonymisiert) | bestätigt | Frist stellt der Betrieb ein |
| AUFB-GRUND-01 | Abwesenheitsgründe, Standort-Ergebnisse, Krankmeldungsfälle, abgewiesene Stempel | bestätigt | Frist stellt der Betrieb ein |
| AUFB-VORLAUF-01 | Sicherungen vor dem Datenschutzlauf | bestätigt | S-3 entschieden |
| AUFB-FEEDDATEN-01 | alte Kalender-Termine vom Gerät | bestätigt | ohne Zweck seit WP-24 |
| AUFB-MODULDATEN-01, AUFB-MODULPROTOKOLL-01 | Branchenmodule | vorläufig | Regelstatus (FN-32) |
| AUFB-PLANER-RUECK-01 | Rückgängig-Daten des Planers | vorläufig | Annahme, Betreiberentscheidung offen |
| AUFB-INAPP-01 | In-App-Sicherungen | vorläufig | Höchstalter nach Variante (Abschnitt 1) offen |
| AUFB-SPUR-01 | Spur | vorläufig | Frist nach Variante offen |
| AUFB-SELBSTSTART-HERKUNFT-01 | Herkunftskürzel im Vermerk der Nachfassliste `selbststarts` (30 Tage nach `angelegt`) | vorläufig | mit AUFB-SPUR-01 zu bestätigen (RECHT-1 R-06); beide setzt der tägliche Lauf `server/lib/spurfrist.mjs` unabhängig vom Modus des Datenschutzlaufs durch, solange vorläufig nur als Zählung |
| AUFB-TESTANSPRUCH-01 | Anspruchsvermerke der Testbetriebe (`testanspruch:`) | vorläufig | 12 Monate (W205, A-8); löscht erst nach Bestätigung durch den Betreiber |

Die Einstufung ist ein Vorschlag; der Betreiber bestätigt oder ändert sie (eine Zeile je Regel in der Tafel, mit
Review). Eine Regel ohne Eintrag gilt als vorläufig.

**Zählvorschau auf einer Kopie:** `node werkzeug/datenschutzlauf-zaehlvorschau.mjs <Sicherung oder Kopie> [--stichtag
JJJJ-MM-TT]` — nur lesend, nie auf der Ablage aus `CENTRIC_DATEN` oder einer Ablage in Benutzung; je Regel: fällig,
würde löschen, zurückgehalten, mit Status, gesetzlicher Aufbewahrung und Wirkung nach dem Zurückspielen; nur Zahlen,
keine Namen oder Kennungen.

**Reihenfolge bis „an“:** Sicherung ziehen und Restore-Probe (`docs/RESTORE-ANLEITUNG.md`); Zählvorschau auf dieser
Sicherung; erste produktive Löschvorschau mit Empfehlung an den Betreiber; nach seiner Freigabe
`CENTRIC_DATENSCHUTZLAUF=an` — danach läuft der Lauf regelmäßig ohne Einzelfreigabe. Bis dahin bleibt der Lauf auf
„vorschau“.

---

## 7. Nachtrag 2026-12-23 (`D-14` / `B-13` / `BE-05` Option A)

- **Kein zusätzlicher Object-Storage-Kauf (`D-14` / `BE-05` Option A):** Nach Betreiberbeschluss vom `11.12.2026` (`D-14`, bestätigt `22.12.2026` § 3 und § 12) bleibt die bestehende IONOS-Infrastruktur (IONOS Cloud Backup / Acronis + lokales/bestehendes `restic`) ohne kostenpflichtige Zusatzbeauftragung maßgeblich (`docs/betrieb/D23-BE05-WARTUNGSPLAN-RUNBOOK.md`).
- **AVV- und Speicherregions-Stand (historischer Eintrag 23.12.2026):** Laut Betreiberangabe vom `09.12.2026` besteht der IONOS-AVV (Version `1.4`, Anhang 2 Version `4.6` mit Unterauftragnehmer `Acronis Germany GmbH`); die Acronis-Speicherregion war laut Betreiberangabe vom `11.12.2026` als **Spanien (EU)** notiert.
- **Präzisierung 2026-12-28 (öffentlich abgerufene IONOS-Unterlagen + Korrektur):** Die frühere Notiz „Spanien (EU)“ für IONOS Cloud Backup (Acronis) ist **nicht bestätigt** und darf weder als garantierte Stadt-/Landesbindung noch als Nachweis ausschließlicher EU-Verarbeitung oder fehlender Drittland-Supportzugriffe verwendet werden. Die öffentlich abrufbaren IONOS-Vertragsdokumente (AVV Version `1.4`, Stand `10/2026`; Anhang 1 `Last-Modified: 12.11.2026`, Abschnitt 7 nennt für Serverprodukte eine Löschfrist von max. 5 Tagen nach Kündigung, aber keine eigene Cloud-Backup-Retention; Anhang 2 Version `4.6`, Stand `11/2026`; TOM `v1.0`, `Last-Modified: 11.07.2022`, laut AVV-Ziff. 8.2 ausdrücklich nicht Vertragsbestandteil; Besondere Server-AGB Ziffer 3.3 / 3.4, jeweils Unterpunkt 4 Nr. 1 „Zugriffsrechte“, weisen auf ausnahmsweise Fernzugriffe technischer Anbieter zur Störungsbehebung hin) belegen **weder** den Standort von Replikaten **noch** Drittland-/Supportzugriffe **noch** die endgültige Löschwirkung (einschließlich etwaiger unveränderlicher Aufbewahrungssperren).
- **Weiter offen in `B-12` / `B-13` / `BE-05`:** Schriftliche IONOS-Bestätigung zu Unterauftragskette, Drittland-/Supportzugriffen, Replikatstandorten, konkretem Aufbewahrungsplan, Verschlüsselung, endgültiger Löschung (inkl. etwaiger Governance-/Immutable-Sperren), ausnehmbaren Pfaden (`deploy-sicherungen/`), AVV-Ziff. 12.6, AVV-Ziff. 10.4, besonderen Datenkategorien sowie die erste externe Acronis-Wiederherstellungsprobe in der Provider-Konsole.

---

## 8. Verbindlicher Betreiberbeschluss 01.01.2027 (S-9, Blöcke 1–6 & Variante 1)

- **Vollständiger Datenklassenkatalog (`server/lib/loeschregeln.mjs`):** 55 Datenklassen in 8 Gruppen (`kern`, `protokolle`, `kommunikation`, `branchen_lohn`, `vertrag_vorfall`, `demo_test_pilot`, `sicherungen`, `sperrmerker`) — 7 `bestaetigt` (inkl. `AUFB-DEMO-INDIVIDUELL-01`, 14 Tage für individuelle Demoräume ohne Vertrag; geteilte `demo-*`-Räume ausgenommen), 48 `vorlaeufig` (darunter 52 fachlich bestätigt; offen: `lohnunterlagen`, `wachbuch`, `objektberichte`). Im Regelregister stehen 23 konfigurierbare `FRIST_FELDER` (`uebergaben`, `moduldaten`, `lohnunterlagen`, `plandaten` je min. 24 Monate).
- **Sicherungsstaffel Variante 1 (`server/lib/sicherungs-staffel.mjs`, Opt-in):** In-App max. 30 Tage (`SICHERUNGS_PLAN_VARIANTE_1`: auch die 20 neuesten gedeckelt, einzige Ausnahme: letzte nachweislich brauchbare Sicherung mit kritischem Alarm), Datenschutz-Vorlauf 7 Tage, `restic` 14 Tage täglich / 18 Tage wöchentlich / 0 monatlich (`RESTIC_STAFFEL_VARIANTE_1_OPTIONEN`, aktiv erst nach S-2-Erstfreigabe), alte Objektversionen 5 Tage, lokale Serverkopien 7 Tage, Rückwegkopien 14 Tage, temporäre Restore-Kopien 24 Stunden, E-26 Upload-Originale max. 24 Stunden / inhaltsfreie Nachweise max. 7 Tage.
- **OP-10-Faktenstand Acronis/IONOS (`ACRONIS_IONOS_OP10`):** 14 Versionen, 14 Tage unveränderliche Governance-Aufbewahrung, Speicherregion ausschließlich **`Europa`** (technische Kennungen `BER1-ARP-01`, `FRA2`; keine unbelegte Stadtzuordnung). **`maxEndloeschungBelegt: false`**, **`darfEndloeschfristZusagen: false`** — solange **Q4 und Q5** offen sind, wird keine 14-/28-/60-Tage-Endlöschfrist zugesagt.
- **Sperrmerker und Restore-Schutz:** `sperrmerkerMindestTage` rechnet belegte Auslaufzeit + 30 Tage Sicherheitspuffer (fail-closed `null` bei unbelegter externer Auslaufzeit). `restoreSchutzCheckliste` prüft alle 10 Pflichtkategorien inkl. `RESTORE_NEBENABLAGEN`.
- **Gate (§11):** Produktive Live-Werte bleiben nicht-destruktiv (`CENTRIC_DATENSCHUTZLAUF=vorschau`, `CENTRIC_LOESCHWIRKUNG_FREIGABE=false`, `CENTRIC_REGELREGISTER_WIRKSAM=false`). Konsolidierte Erstfreigabe-Vorlage: [acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md](acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md).
