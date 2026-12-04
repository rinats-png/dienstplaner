# Ablaufblatt E-8 und gebündeltes Deploy (W77)

Stand 04.12.2026, Zweig `w77/ablauf-e8`. Dieses Blatt legt die verstreuten Schritte in **eine** Reihenfolge. Es ersetzt keine
Quelle. Befehle stehen in den Quellen, hier steht nur der Verweis. Es enthält keine Geheimnisse und nennt keine Hostnamen oder
Pfade, die nicht schon in den Quellen stehen.

**Quellen:**
- [E8-ZUGANGSERNEUERUNG-ABLAUF.md](E8-ZUGANGSERNEUERUNG-ABLAUF.md) (kurz **E8**), dazu [BETREIBER-ZUGAENGE-ERNEUERN.md](../BETREIBER-ZUGAENGE-ERNEUERN.md)
- [BETRIEBSHANDBUCH.md](../BETRIEBSHANDBUCH.md) §4 (**BH**)
- [DEPLOY-AUTOMATISIERUNG.md](../DEPLOY-AUTOMATISIERUNG.md) (**DA**) und [BEREITSTELLUNG.md](../../BEREITSTELLUNG.md) Schritt 3 (**BS**)
- [DIREKT-DEPLOY-2026-12-02.md](DIREKT-DEPLOY-2026-12-02.md) (**DD**)
- [AUSLIEFERUNG-2026-12-04.md](AUSLIEFERUNG-2026-12-04.md) (**AL**)
- [MODULPRUEFUNG-ABLAUF.md](MODULPRUEFUNG-ABLAUF.md) (**MP**)
- [S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md](S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md) (W63-Blatt, **S6**)
- [BETRIEB-SICHERUNG.md](../BETRIEB-SICHERUNG.md) (**SI**)
- [LIVE-PRUEFLISTE-NACH-E8.md](LIVE-PRUEFLISTE-NACH-E8.md) (**LP**)

**Rollen:**
- **BE**: der Betreiber (Termius, Passwortmanager, Authenticator).
- **KO**: der Koordinator (Produktionsänderungen nur durch ihn, `docs/CENTRIC-STAND.md`).

**Grundregeln:**
- Jeder Schritt beginnt erst, wenn der vorige seine Erwartung erfüllt hat.
- Bei einem Abbruch wird nichts improvisiert. Es gilt der Rückweg des Schritts, und KO meldet.
- Kein Schalter wird eingeschaltet. `CENTRIC_KONTOWIEDERHERSTELLUNG` bleibt aus.
- Z8, Z10 und `LOKAL_VERSCHLUESSELN=ja` (E8 §E, S6 C) gehören **nicht** in diesen Ablauf.
- Es gelten nur synthetische Prüfbetriebe.

**Compose-Aufruf (einziger in diesem Blatt, W-2):** im App-Verzeichnis `/opt/apps/centric-dienstplanung` mit `compose.yml` und
`compose.override.yml` (`CLAUDE.md`, Abschnitt „Betrieb“):

    cd /opt/apps/centric-dienstplanung
    docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web

Wo dieses Blatt „Container neu erzeugen“ sagt, ist genau dieser Aufruf gemeint.

Widersprüche zwischen den Quellen stehen gesammelt in Abschnitt 10. Wo ein Widerspruch einen Schritt betrifft, steht dort ein
Verweis (**→ W-n**).

---

## 0. Vorbedingungen (KO)

| | |
|---|---|
| **Was** | E8 §A, Punkte 1 bis 4: Sicherung von Hand; die beiden E-8-Skripte auf dem VPS mit sha256 (`zugaenge-erneuern.py` `7d63626f…`, `zugaenge-kontrolle.mjs` **`aef7f09e…`**); das abgelöste `verwalter-erneuern.py` ist entfernt; `command -v tmux` gibt etwas aus. Laut `CENTRIC-STAND.md` liegen die Dateien seit 04.12. 07:41 UTC auf dem VPS. Neu prüfen ist trotzdem nötig, weil nur der Stand am Tag von E-8 zählt. |
| **Erwartung** | Die Sicherung endet mit Exit 0. Beide Prüfsummen stimmen. `CENTRIC_ADMIN` steht noch in der `.env`. |
| **Abbruch** | Exit ≠ 0, eine Prüfsumme weicht ab, oder `tmux` fehlt. Dann wird E-8 nicht angesetzt. |
| **Rückweg** | Keiner nötig, denn es wurde nichts geändert. |

## 1. E-8 Zugangserneuerung (BE, Termius, etwa 20 Minuten)

| | |
|---|---|
| **Was** | E8 §B: Sitzungsprotokoll in Termius aus, dann `tmux new -A -s e8`, dann `python3 ~/zugaenge-erneuern.py`. Die Tabelle in E8 §B hat 21 Eingaben. Zum Schluss `tmux kill-session -t e8` und die Zwischenablage leeren. |
| **Erwartung** | Der Kontrollblock zeigt `JA`, `JA`, `OFFEN Ursprungsschlüssel`. BE meldet KO die vier Kontrollzeilen ohne Werte und die gelungene Anmeldung in der Betreiberkonsole mit dem neuen Code und „Betreiber neu“. |
| **Abbruch** | E8 §C: Verbindung weg, Skript beendet, „nicht der zuletzt ausgestellte“, Netzfehler. Eine `[sudo]`-Abfrage darf nie erscheinen. |
| **Rückweg** | E8 §C regelt die Wiederaufnahme (`tmux attach -t e8`, Schrittnummer). Solange `CENTRIC_ADMIN` in der `.env` steht, bleibt der Ursprungsschlüssel der Rückweg (E8 §A.4). Die alten Authenticator-Einträge löscht BE erst nach der gelungenen Anmeldung. |

## 2. Kontrollzeilen (KO)

| | |
|---|---|
| **Was** | E8 §D.1 und §D.2. KO prüft im App-Verzeichnis mit `docker compose exec -T centric-dp-web node --input-type=module < ~/zugaenge-kontrolle.mjs`. Hier läuft noch die geprüfte Fassung `aef7f09e…` (→ W-1). |
| **Erwartung** | `Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1; Ursprungsschlüssel GESETZT`. |
| **Abbruch** | `Betreibercodes aktiv` ist größer als 1, oder ein Faktor ist 0. Dann gilt: **nicht** weiter. `CENTRIC_ADMIN` bleibt in der `.env`. KO klärt die Herkunft (Raum, Kennung, Anlagezeit), sperrt in der Konsole nach Kennung und wiederholt die Kontrolle. |
| **Rückweg** | Keiner nötig, denn die Prüfung liest nur. |

## 3. `CENTRIC_ADMIN` entfernen und Container neu erzeugen (KO)

| | |
|---|---|
| **Was** | E8 §D.3. Vorher macht KO eine Kopie der `.env` nach dem Muster `.env.vor-<UTC>` (BS Schritt 3, DD §7a). Danach entfernt er die Zeile `CENTRIC_ADMIN` und führt `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` aus (→ W-2). |
| **Erwartung** | Die Kontrolle aus Schritt 2 erneut: jetzt `Ursprungsschlüssel nicht gesetzt`, sonst unverändert. `/gesund` antwortet ohne „kritisch“. Der Container ist healthy. |
| **Abbruch** | Der Container wird nicht healthy, `/gesund` meldet „kritisch“, oder die Kontrolle weicht ab. |
| **Rückweg** | `.env.vor-<UTC>` zurückkopieren und den Container neu erzeugen. Dann gilt wieder der Stand nach Schritt 2. |
| **Danach** | E8 §D.4: Ablaufdatum des Verwalterschlüssels mit 21 Tagen Vorlauf in den Kalender eintragen. Quelle ist die Zeile „Verwalterschlüssel gültig bis …“ aus Schritt 8 des Skripts. Die zweite Zeile der Kontrolle gibt es erst nach Schritt 5 (→ W-1). Nicht selbst rechnen. |

## 4. Gebündeltes Deploy (KO)

Der Stand ist der Kopf von `acc45/steuerung-archiv` nach Volllauf. Bewertet ist er in AL §1–§4. Live ist `centric-dp:5a1dca7b`,
und das ist ALT für den Rückweg.

| Teil | Was | Erwartung | Abbruch | Rückweg |
|---|---|---|---|---|
| 4a Volllauf | `npm run pruefung` auf genau dem Commit, der gebaut wird | alles grün | ein Fehler | nichts geändert |
| 4b Bau auf dem VPS | Quelltext des Commits nach `~/build-<ST>` holen (DD §9 nennt dieses Verzeichnis) und `docker build` mit den `VITE_*`-Werten aus `CLAUDE.md` bzw. `docs/UEBERGABE-STAND-2026-12-03.md` ausführen; Tag `centric-dp:<sha>` (→ W-3) | das Bild existiert; das Label `org.opencontainers.image.revision` ist der Commit | der Bau scheitert oder das Label weicht ab | Bild entfernen; Produktion unberührt |
| 4c Probe auf Kopien | `data/` und `zustand/` in ein Verzeichnis aus `mktemp -d` kopieren; das neue Bild ohne Netz auf den Kopien starten (Muster: DD §9, `docker run --rm --network none --read-only --cap-drop ALL --user 1000:1000`) | `/gesund` 200; Startlog ohne Fehler; Bestände lesbar | ein 5xx, Fehler im Start oder EACCES/EROFS | Kopien und Probecontainer löschen; Produktion unberührt |
| 4d Sicherung | `~/centric-sicherung/sicherung-ausser-haus.sh` (SI; DD §8) | Exit 0; `status.json` meldet `ergebnis: ok` | Exit ≠ 0 | nicht weiter; nichts gewechselt |
| 4e Rückwegsatz | `.vor-<ST>/` als Kopie von `data`, `zustand`, `.env` und `compose.override.yml` bei gestopptem Dienst bzw. aus der Sicherung 4d; ALT in `~/letzte-umstellung.txt` (Muster `CENTRIC-STAND.md`). Die verschlüsselte Fassung (`rueckweg-sichern.sh`, SI 2.10 Punkt 7) folgt erst in Schritt 6 (→ W-8). | Der Satz ist vollständig; Größe und Dateizahl stimmen mit dem Original überein | eine Kopie scheitert oder der Platz reicht nicht | Satz neu anlegen; noch nichts gewechselt |
| 4f Wechsel | Bildverweis in der `.env` bzw. `compose.override.yml` auf das neue Bild setzen und `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` ausführen (BS Schritt 3, → W-2, W-3) | healthy; die laufende Bild-ID ist das neue Bild; Prüfungen aus BS Schritt 3 („Danach prüfen“): `/gesund` `{"status":"ok"}`, Startseite 200, Log ohne Fehler, Caddy-Log ohne Fehler | nicht healthy innerhalb der Wartezeit (DA Schritt 7: mindestens 90 s), ein 5xx, Fehler im Log | **R0** `./abschalten.sh` (BH §4), dann Rückweg: `.env`/`compose.override.yml` aus `.vor-<ST>` und ALT `5a1dca7b` starten; `data/` und `zustand/` bleiben (AL §4: ALT verträgt beide) |
| 4g Sicherung danach | wie 4d; `CENTRIC_PROD_IMAGE` auf das neue Bild setzen (DD §8) | Exit 0, `bild` = neue Bild-ID | Exit ≠ 0 | Ursache klären; das Bild läuft weiter |
| 4h Schalter | `.env` gegen `docs/acc45/RELEASE-SCHALTER.json` lesen; AL §3 | kein `schalter-aus` an; `CENTRIC_KONTOWIEDERHERSTELLUNG` aus; die beiden neuen Namen fehlen | ein neuer Schalter steht auf an | Zeile entfernen, Container neu erzeugen |

Für den Rückweg gelten die Einschränkungen aus AL §4 („Nicht sicher oder mit Einschränkung“). Ein Rückweg setzt `zustand/` nie
zurück.

## 5. Kontrollskript wechseln (KO)

| | |
|---|---|
| **Was** | E8 §A.2, Hinweis W55: `~/zugaenge-kontrolle.mjs` durch die Repository-Fassung `258295e5…` ersetzen. Die alte Fassung bleibt als `.vor-<ST>`. Prüfsumme mit `sha256sum` prüfen. **Erst nach Schritt 4** (→ W-1). |
| **Erwartung** | Der Aufruf wie in Schritt 2 zeigt die erste Zeile wie in Schritt 3 (`Ursprungsschlüssel nicht gesetzt`). Die zweite Zeile nennt den Ablauf des Verwalterzugangs. Das Datum stimmt mit dem Kalendereintrag aus Schritt 3 überein. |
| **Abbruch** | Ein Importfehler oder eine abweichende Prüfsumme. |
| **Rückweg** | `.vor-<ST>` zurück. Die alte Fassung läuft auf beiden Ständen. |

## 6. W63-Skripte: Schlüsselverwahrung und Widerrufbuch-Sicherung (KO, dann BE, dann KO)

| | |
|---|---|
| **Was** | S6 vollständig in seiner eigenen Reihenfolge. KO prüft §A V1–V8: Skripte mit sha256, restic ≥ 0.16, Verzeichnis 700, K und W fehlen noch, Speicherziel freigegeben. BE führt §B aus: B1–B7, ohne sudo, nur die Kontrollzeilen melden. KO führt §C aus: S-6 Punkte 1–4 und Widerrufbuch 1–5. |
| **Erwartung** | Die Kontrollzeilen genau wie in S6 §B. `widerrufbuch-init.sh` meldet `KONTROLLE INIT ANGELEGT` und `CHECK OK`. Der erste Lauf meldet `"ergebnis":"ok"`. |
| **Abbruch** | Die Regeln R1–R6 in S6 §B. Für KO: Code 78 oder Code 4 („NIE neu anlegen“). |
| **Rückweg** | Bis S6 C ist nichts an der App geändert. Geheimnisdateien entfernt nur KO nach R3. |
| **Nicht hier** | S6 C.6 (Mount `/sicherung-status` in `compose.yml`, Produktionsänderung), S-6 C.6 `LOKAL_VERSCHLUESSELN=ja` und Z10 bleiben je bis zu einer eigenen Freigabe aus. Die Löschvorschau (C.4) geht als Vorlage an BE, und gelöscht wird nichts. |

## 7. W64-Modulprüfung (BE)

| | |
|---|---|
| **Was** | MP §4 mit `werkzeug/modulpruefung.mjs` aus einem Arbeitsstand auf **demselben Commit** wie das Bild aus Schritt 4. Dazu gehören die Zugänge aus MP §3 (→ W-4, W-5). Nach dem Lauf folgt MP §5 (`--aufraeumen`). |
| **Erwartung** | Die Tabelle zeigt 0 `FEHLGESCHLAGEN`. `übersprungen` darf nur nach MP §1 vorkommen: lokal waren es 2, `objektbericht` und `kontimodelle` (AL §5: bestanden 106 · fehlgeschlagen 0 · übersprungen 2). Nach dem Aufräumen gibt es keinen Raum `ZZ-MODULPRUEFUNG` mehr. |
| **Abbruch** | Ein `FEHLGESCHLAGEN`, ein Lauf über 20 Minuten, oder 429 dreimal hintereinander. |
| **Rückweg** | `--aufraeumen` mit der Zustandsdatei. Das Werkzeug legt nur neue Räume an und ändert keine bestehenden (MP §4.1). |

## 8. Live-Prüfliste (BE, KO)

| | |
|---|---|
| **Was** | LP §2 (Zugang), §3 (Datenschutz und Betrieb), §4 (Branchenmodule, verweist auf Schritt 7) und §6 (Prüfung und Planer). Je Schritt gilt die dort genannte Rolle. Der Probealarm B8 läuft nur nach Absprache mit BE (`werkzeug/alarm-probe.mjs`: ohne `--senden` ein Trockenlauf). |
| **Erwartung** | Je Zeile das in LP genannte Ergebnis. Der Beleg folgt LP §7: Image, Uhrzeit UTC, Rolle und Ergebnis in einem Satz, ohne Codes. |
| **Abbruch** | Ein Ergebnis weicht ab. Dann wird die Zeile nicht als geprüft gewertet, und KO meldet den Befund. |
| **Rückweg** | Angelegte Prüfbetriebe entfernen (LP Grundregeln). |

## 9. Kennzahlen (KO)

| | |
|---|---|
| **Was** | Nur mit dem Beleg aus Schritt 8 in `docs/kennzahlen/funktionen.json` `live` bzw. `geprueft` setzen. `live` heißt: im Image **und** produktiv konfiguriert. Lokale Prüfungen stehen nur im Beleg. Danach `node werkzeug/kennzahlen.mjs schreiben`, `node werkzeug/kennzahlen.mjs pruefen` und `npx vitest run pruefungen/kennzahlen.test.js`. |
| **Erwartung** | `pruefen` endet mit Exit 0, und der Test ist grün. Der Block in `docs/CENTRIC-FUNKTIONEN.md` ist erneuert. |
| **Abbruch** | Ein Eintrag ohne Beleg. Der Pin des Tests (34 `umsetzung`) kann sich nur über eine Betreiberentscheidung ändern, nicht über einen Live-Beleg. |
| **Rückweg** | Den Commit zurücknehmen. Die Kennzahlen sind nur Dokumentation. |

---

## 10. Widersprüche zwischen den Quellen

Stand nach Rückmeldung des Koordinators: W-1 angenommen, W-2 und W-6 bereinigt, die übrigen offen.

- **W-1 Kontrollskript und laufendes Bild.** **Angenommen (Koordinator, W77): Wechsel nach dem Deploy, Schritt 5.**
  - E8 §A.2 legt fest: Getauscht wird erst nach E-8.
  - Der Auftrag W77 setzt den Tausch **vor** das gebündelte Deploy.
  - Die Repository-Fassung `258295e5…` importiert `verwalterAblaufLage` und `VERWALTER_HINWEIS_TAGE` aus `server/lib/verwalter.mjs`. Die gibt es erst ab W55 (13a20b6a). Das ist **nicht** im live laufenden `5a1dca7b` (geprüft mit `git merge-base --is-ancestor` und mit `git show 5a1dca7b:server/lib/verwalter.mjs`).
  - Auf dem alten Bild bricht die neue Fassung deshalb mit einem Importfehler ab.
  - Dieses Blatt setzt den Tausch hinter das Deploy (Schritt 5).
  - Ebenso gilt die „zweite Zeile der Kontrolle (ab W55)“ aus E8 §D.4 erst nach Schritt 4/5.
- **W-2 Compose-Aufruf.** **Bereinigt (W77):** ein Aufruf, oben unter „Compose-Aufruf“.
  - Angeglichen in den lebenden Anleitungen: E8 §D.3 (vorher ohne Dienst und ohne `--pull never`), DD §9 (vorher mit
    `compose.lokal.yml`, die es im App-Verzeichnis nicht gibt) und BH §7/§8 (drei Stellen).
  - BS Schritt 3 ruft Compose im App-Verzeichnis ohne `-f` auf. Compose lädt `compose.override.yml` dann von selbst; die
    Wirkung ist dieselbe, nur ohne `--force-recreate`. BS ist eine lebende Anleitung und verweist jetzt auf dieses Blatt.
  - **Veraltet, nicht umgeschrieben** (historische Berichte und Nachweise): `docs/PRE-PRODUCTION-GATE.md` (Umstellung
    10.10.), `docs/PHASE-A1-STAGING-REPORT.md`, `docs/acc45/wp03-nachweis.md`, `docs/acc45/ABNAHME-V4-*.md`. Sie gelten
    nur für ihren damaligen Stand.
  - **Neu gefunden, offen:** `deploy/freigabe-lib.sh` ruft `docker compose --project-directory … -f …/compose.yml` auf, also
    **ohne** `compose.override.yml`. `deploy.sh`, `ruecksprung.sh` und `abschalten.sh` würden die Einstellungen der Override-
    Datei (etwa einen dort gesetzten Bildverweis) nicht sehen. Die Skripte sind laut DA noch nicht eingerichtet; geändert
    ist nichts. **offen, Entscheidung Koordinator bzw. Betreiber.**
- **W-3 Bild per Digest oder lokal gebaut.** **offen, Entscheidung Koordinator bzw. Betreiber.**
  - BS Schritt 3 und DA (WP-03) erlauben auf der Produktion nur ein Bild per Digest aus `FREIGEGEBENE-IMAGES.md`, „nie ein Kennzeichen“.
  - Live läuft aber ein auf dem VPS gebautes `centric-dp:5a1dca7b` (`CENTRIC-STAND.md`), und DD §8 nennt dafür die Bild-ID.
  - Für das gebündelte Deploy „Bau auf dem VPS“ gibt es **kein** zusammenhängendes Blatt im Repository.
  - DD begann bei §7 und verwies auf „Abschnitte 0–5“, die in der Datei fehlen. **Bereinigt (W77):** DD verweist jetzt auf
    dieses Blatt (Schritt 4). Die Schritte 4b–4e oben sind aus der Praxis in `CENTRIC-STAND.md` und den Berichten zusammengesetzt (Probestart auf Datenkopie, Sicherung vor und nach, `.vor-<ST>`, ALT in `~/letzte-umstellung.txt`), nicht aus einer Anleitung.
  - `deploy.sh` (DA) ist laut DA „nicht eingerichtet“.
- **W-4 `CENTRIC_ADMIN` nach E-8.** **offen, Entscheidung Koordinator bzw. Betreiber.**
  - MP §3 verlangt `CENTRIC_ADMIN` als Verwalterschlüssel für die Modulprüfung.
  - Schritt 3 entfernt `CENTRIC_ADMIN` aus der `.env`.
  - Gemeint ist in MP die Shell-Variable mit dem **neuen** Verwalterschlüssel aus dem Passwortmanager (`read -s`), nicht der Ursprungsschlüssel.
  - Beide tragen denselben Namen. Das steht in keiner Quelle ausdrücklich.
- **W-5 Wer führt die Modulprüfung aus, und gibt es Staging?** **offen, Entscheidung Koordinator bzw. Betreiber.**
  - MP: „nur der Betreiber, … erst nach E-8“ und „Staging zuerst, dann die Produktion“.
  - Ein laufendes Staging nennt `CENTRIC-STAND.md` nicht. BS §5.5 beschreibt es nur als Möglichkeit.
  - Der Auftrag nennt die Modulprüfung als Schritt in der Kette, ohne die Rolle festzulegen.
- **W-6 Verwalterschlüssel 365 oder 90 Tage.** **Bereinigt (W77):** DD §9 zeigt jetzt `"tage":90` mit Fundstelle
  [ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md) **Nr. 5** („90 Tage Gültigkeit
  für künftige Ausstellungen bestätigt“). Der Auftrag nannte Nr. 6; in der Datei steht der Punkt unter Nr. 5.
  - DD §9 ist für die Erneuerung durch E-8 abgelöst (`zugaenge-erneuern.py`). Das Skript selbst schickt unverändert 365
    (geprüfte Prüfsumme); der Server kürzt auf 90 (E8 §A.2).
- **W-7 Sicherung vor E-8 oder vor dem Deploy.** **offen, Entscheidung Koordinator bzw. Betreiber.**
  - E8 §A.1 verlangt eine Sicherung vor E-8.
  - Die Deploy-Praxis verlangt eine Sicherung unmittelbar vor dem Wechsel und eine danach.
  - MP §4.1 verlangt eine gelaufene Tagessicherung.
  - Keine Quelle sagt, ob eine Sicherung mehrere dieser Zwecke abdecken darf. Dieses Blatt führt sie getrennt (Schritt 0, 4d, 4g).
- **W-8 Rückwegsatz im Klartext.** **offen, Entscheidung Koordinator bzw. Betreiber.**
  - Die Deploy-Praxis legt `.vor-<ST>/` als Klartextkopie an (`cp -a`).
  - SI 2.10 Punkt 7 und S6 C.3 verlangen dazu die verschlüsselte Fassung (`rueckweg-sichern.sh`).
  - Das geht aber erst, wenn K aus Schritt 6 existiert, also **nach** dem Deploy.
  - Für das Deploy bleibt deshalb nur der Klartextsatz. S6 C.3 verschlüsselt ihn nachträglich.
