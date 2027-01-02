# Ablaufblatt E-8 und gebündeltes Deploy (W77)

Stand 04.12.2026, Zweig `w77/ablauf-e8`. Dieses Blatt legt die verstreuten Schritte in **eine** Reihenfolge. Es ersetzt keine
Quelle. Befehle stehen in den Quellen, hier steht nur der Verweis. Es enthält keine Geheimnisse und nennt keine Hostnamen oder
Pfade, die nicht schon in den Quellen stehen.

**Nachtrag W88 (04.12.2026):** Betreiberentscheidung [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md), Punkte F14a bis F14e. Neu: Prüfschritt Härtung
(F14e, Schritte 3 und 4f), verdeckter Schlüsselweg der Modulprüfung (F14b, Schritt 7), Digest-Vorgabe vorläufig
ausgesetzt mit Protokollvorlage (F14a, Abschnitt 11), Sicherungen und Klartext-Rückwegsatz (F14c, F14d, Abschnitt 12).

**Nachtrag W113 (04.12.2026):** Stand nach W68 bis zum Kopf von `acc45/steuerung-archiv` in Abschnitt 13: neue Schalter
(alle aus), ohne Schalter wirksame Änderungen je mit Live-Probe, Rückweg auf `5a1dca7b` je Änderung mit Lücken, Kandidaten
für `funktionen.json`. Schritt 4h prüft jetzt alle sieben seit live neuen Namen; Schritte 8 und 9 verweisen auf §13.2 und §13.4.

**Nachtrag W172 (05.12.2026):** Das Bündel ist der Tag `e8-buendel-2026-12-05`. Die Schalteraktivierung F20 nach E-8 steht
getrennt vom Deploy in Abschnitt 14.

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
`compose.override.yml`:

    cd /opt/apps/centric-dienstplanung
    docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web

Wo dieses Blatt „Container neu erzeugen“ sagt, ist genau dieser Aufruf gemeint.

**Prüfschritt Härtung (F14e, einziger in diesem Blatt):** Die Skripte stammen aus dem Arbeitsstand des Bild-Commits
(`~/build-<ST>/deploy/`: `haertung-pruefen.sh`, `haertung-pruefen.py`, `haertung-soll.json`, `freigabe-lib.sh`). Sie
laden dieselbe Dateiliste wie der Aufruf oben (`compose()` in `freigabe-lib.sh`: `compose.yml` und `compose.override.yml`):

    CENTRIC_VERZ=/opt/apps/centric-dienstplanung ~/build-<ST>/deploy/haertung-pruefen.sh config      # vor dem Aufruf oben
    CENTRIC_VERZ=/opt/apps/centric-dienstplanung ~/build-<ST>/deploy/haertung-pruefen.sh container   # nach „healthy“

Geprüft wird gegen `deploy/haertung-soll.json`: `read_only: true`, `cap_drop: [ALL]` ohne `cap_add`, nicht privilegiert,
Benutzer `1000:1000`, `security_opt` **exakt** `[no-new-privileges:true]` (nichts zusätzlich, etwa kein
`seccomp:unconfined`; W96), `network_mode`, `pid`, `ipc` und `userns_mode` weder `host` noch auf einen anderen Container
oder Dienst (`container:…`, `service:…`; W96), keine `devices`, `tmpfs /tmp`, kein veröffentlichter Port, Mounts genau
`data` und `zustand` (Bind aus dem App-Verzeichnis, schreibbar), Umgebung nur mit erwarteten **Namen**. `container` prüft
dasselbe im laufenden Container (`docker inspect`: ReadonlyRootfs, CapDrop, Privileged, User, SecurityOpt, NetworkMode,
PidMode, IpcMode, UsernsMode, Devices, Mounts, Env-Namen). Werte der Umgebung werden nie ausgegeben. Exit ≠ 0 bei `config`
heißt: **keine Umschaltung**. Exit ≠ 0 bei `container` heißt: Rückweg des Schritts; `deploy.sh` und `ruecksprung.sh` lösen
dann selbst R0 aus (W96). Die Trockenläufe beider Skripte führen `config` mit aus (`--trocken`: nur lesend, ohne
Protokolleintrag). Ein unerwarteter Name (etwa ein Tippfehler in einem Schalter) ist eine Abweichung, die erst geklärt wird.

**Sollliste der Umgebungsnamen kontrolliert nachziehen (W96):** Die Liste `umgebung` in `deploy/haertung-soll.json` ist
die Vereinigung aus `.env.example`, `docs/acc45/RELEASE-SCHALTER.json`, dem `environment`-Block aus `deploy/compose.yml`
und den Namen des Basisbilds (`PATH`, `NODE_VERSION`, `YARN_VERSION`); `pruefungen/w88-f14e-haertung.test.js` pinnt genau
diese Vereinigung. Ein neuer Name kommt daher nur so hinzu: (1) im Repo in `.env.example` und, wenn es ein Schalter ist, in
`RELEASE-SCHALTER.json` und im Betriebshandbuch eintragen; (2) die Liste in `haertung-soll.json` sortiert ergänzen (der Test
nennt die Differenz); (3) Prüfung grün, Review, Merge — die Liste reist mit dem Bild-Commit (`~/build-<ST>/deploy/`).
**Nie** auf dem VPS in `haertung-soll.json` von Hand nachtragen und nie einen Namen in die `.env` setzen, den die Liste des
Bild-Commits nicht kennt: dann meldet `config` eine Abweichung, und es wird nicht umgeschaltet, bis der Name über den Weg
oben im Repo steht. Ein entfallener Name bleibt in der Liste, bis er auch aus `.env.example` und der `.env` entfernt ist.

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
| **Was** | E8 §D.3. Vorher macht KO eine Kopie der `.env` nach dem Muster `.env.vor-<UTC>` (BS Schritt 3, DD §7a). Danach entfernt er die Zeile `CENTRIC_ADMIN`, führt `haertung-pruefen.sh config` aus (F14e, oben) und erst bei Exit 0 `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` (→ W-2). Nach „healthy“ folgt `haertung-pruefen.sh container`. |
| **Erwartung** | Die Kontrolle aus Schritt 2 erneut: jetzt `Ursprungsschlüssel nicht gesetzt`, sonst unverändert. `/gesund` antwortet ohne „kritisch“. Der Container ist healthy. Beide Härtungsprüfungen enden mit `HAERTUNG OK`. |
| **Abbruch** | `haertung-pruefen.sh config` weicht ab (dann keine Umschaltung, `.env.vor-<UTC>` zurück), der Container wird nicht healthy, `/gesund` meldet „kritisch“, `haertung-pruefen.sh container` weicht ab, oder die Kontrolle weicht ab. |
| **Rückweg** | `.env.vor-<UTC>` zurückkopieren und den Container neu erzeugen. Dann gilt wieder der Stand nach Schritt 2. |
| **Danach** | E8 §D.4: Ablaufdatum des Verwalterschlüssels mit 21 Tagen Vorlauf in den Kalender eintragen. Quelle ist die Zeile „Verwalterschlüssel gültig bis …“ aus Schritt 8 des Skripts. Die zweite Zeile der Kontrolle gibt es erst nach Schritt 5 (→ W-1). Nicht selbst rechnen. |

## 4. Gebündeltes Deploy (KO)

Der Stand ist der Kopf von `acc45/steuerung-archiv` nach Volllauf. Bewertet ist er in AL §1–§4. Live ist `centric-dp:5a1dca7b`,
und das ist ALT für den Rückweg.

| Teil | Was | Erwartung | Abbruch | Rückweg |
|---|---|---|---|---|
| 4a Volllauf | `npm run pruefung` auf genau dem Commit, der gebaut wird | alles grün | ein Fehler | nichts geändert |
| 4b Bau auf dem VPS | Quelltext des Commits nach `~/build-<ST>` holen (DD §9 nennt dieses Verzeichnis) und `docker build` mit den für diese Revision freigegebenen `VITE_*`-Werten ausführen; Tag `centric-dp:<sha>` (→ W-3) | das Bild existiert; das Label `org.opencontainers.image.revision` ist der Commit; Quellcommit, Basisimage und Image-ID stehen im Deploy-Protokoll (Abschnitt 11, F14a) | der Bau scheitert oder das Label weicht ab | Bild entfernen; Produktion unberührt |
| 4c Probe auf Kopien | `data/` und `zustand/` in ein Verzeichnis aus `mktemp -d` kopieren; das neue Bild ohne Netz auf den Kopien starten (Muster: DD §9, `docker run --rm --network none --read-only --cap-drop ALL --user 1000:1000`) | `/gesund` 200; Startlog ohne Fehler; Bestände lesbar | ein 5xx, Fehler im Start oder EACCES/EROFS | Kopien und Probecontainer löschen; Produktion unberührt |
| 4d Sicherung | `~/centric-sicherung/sicherung-ausser-haus.sh` (SI; DD §8). Zwecke und Nachweise nach Abschnitt 12 (F14c) | Exit 0; `status.json` meldet `ergebnis: ok`; die Nachweise je Zweck stehen im Protokoll | Exit ≠ 0 oder ein Nachweis fehlt | nicht weiter; nichts gewechselt |
| 4e Rückwegsatz | `.vor-<ST>/` als Kopie von `data`, `zustand`, `.env` und `compose.override.yml` bei gestopptem Dienst bzw. aus der Sicherung 4d, unter den Schutzbedingungen aus Abschnitt 12 (F14d: Verzeichnis 700, Dateien 600, nicht öffentlich, zeitlich begrenzt); ALT in `~/letzte-umstellung.txt` (Muster `CENTRIC-STAND.md`). Die verschlüsselte Fassung (`rueckweg-sichern.sh`, SI 2.10 Punkt 7) folgt erst in Schritt 6 (→ W-8). | Der Satz ist vollständig; Größe und Dateizahl stimmen mit dem Original überein | eine Kopie scheitert oder der Platz reicht nicht | Satz neu anlegen; noch nichts gewechselt |
| 4f Wechsel | Bildverweis in der `.env` bzw. `compose.override.yml` auf das neue Bild setzen; `haertung-pruefen.sh config` (F14e) — nur bei `HAERTUNG OK` weiter, sonst **keine Umschaltung** und Bildverweis zurück; dann `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web` ausführen (BS Schritt 3, → W-2, W-3); nach „healthy“ `haertung-pruefen.sh container` | healthy; `haertung-pruefen.sh container` meldet `HAERTUNG OK`; die laufende Bild-ID ist das neue Bild; Prüfungen aus BS Schritt 3 („Danach prüfen“): `/gesund` `{"status":"ok"}`, Startseite 200, Log ohne Fehler, Caddy-Log ohne Fehler | nicht healthy innerhalb der Wartezeit (DA Schritt 7: mindestens 90 s), `haertung-pruefen.sh container` weicht ab, ein 5xx, Fehler im Log | **R0** `./abschalten.sh` (BH §4), dann Rückweg: `.env`/`compose.override.yml` aus `.vor-<ST>` und ALT `5a1dca7b` starten; `data/` und `zustand/` bleiben (AL §4: ALT verträgt beide) |
| 4g Sicherung danach | wie 4d; `CENTRIC_PROD_IMAGE` auf das neue Bild setzen (DD §8). Unmittelbar danach die Wiederherstellungsprobe (`wiederherstellung-probe.sh`, SI) auf diesen Snapshot: das ist die verschlüsselte Ersatzsicherung für `data` (F14d, Abschnitt 12) | Exit 0, `bild` = neue Bild-ID; die Probe endet mit Exit 0 | Exit ≠ 0 | Ursache klären; das Bild läuft weiter; `.vor-<ST>` bleibt |
| 4h Schalter | `.env` gegen `docs/acc45/RELEASE-SCHALTER.json` lesen; AL §3 und §13.1 dieses Blatts (W113) | kein `schalter-aus` an; `CENTRIC_KONTOWIEDERHERSTELLUNG` aus; die sieben seit live neuen Namen aus §13.1 und die zwei aus §13.7 (`CENTRIC_STEMPEL_SEGMENTWEISE`, `CENTRIC_BESTAND_STROM`) fehlen in der `.env` ganz (die Härtungs-Sollliste kennt sie, `haertung-pruefen.sh config` würde einen gesetzten Namen also **nicht** melden) | ein neuer Name steht in der `.env`, gleich mit welchem Wert | Zeile entfernen, Container neu erzeugen |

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
| **Was** | MP §4 mit `werkzeug/modulpruefung.mjs` aus einem Arbeitsstand auf **demselben Commit** wie das Bild aus Schritt 4. Dazu gehören die Zugänge aus MP §3 (→ W-4, W-5). Der Verwalterschlüssel kommt nur verdeckt über `--schluessel-stdin` (F14b): nie als Variable, Argument oder in einem Protokoll. Nur synthetische Prüfbetriebe `ZZ-MODULPRUEFUNG`. Nach dem Lauf folgt MP §5 (`--aufraeumen`). |
| **Erwartung** | Die Tabelle zeigt 0 `FEHLGESCHLAGEN`. `übersprungen` darf nur nach MP §1 vorkommen: lokal waren es 2, `objektbericht` und `kontimodelle` (AL §5: bestanden 106 · fehlgeschlagen 0 · übersprungen 2). Nach dem Aufräumen gibt es keinen Raum `ZZ-MODULPRUEFUNG` mehr. |
| **Abbruch** | Ein `FEHLGESCHLAGEN`, ein Lauf über 20 Minuten, oder 429 dreimal hintereinander. |
| **Rückweg** | `--aufraeumen` mit der Zustandsdatei. Das Werkzeug legt nur neue Räume an und ändert keine bestehenden (MP §4.1). |

## 8. Live-Prüfliste (BE, KO)

| | |
|---|---|
| **Was** | LP §2 (Zugang), §3 (Datenschutz und Betrieb), §4 (Branchenmodule, verweist auf Schritt 7) und §6 (Prüfung und Planer), dazu die Proben der ohne Schalter wirksamen Änderungen in §13.2 dieses Blatts (W113). Je Schritt gilt die dort genannte Rolle. Der Probealarm B8 läuft nur nach Absprache mit BE (`werkzeug/alarm-probe.mjs`: ohne `--senden` ein Trockenlauf). |
| **Erwartung** | Je Zeile das in LP genannte Ergebnis. Der Beleg folgt LP §7: Image, Uhrzeit UTC, Rolle und Ergebnis in einem Satz, ohne Codes. |
| **Abbruch** | Ein Ergebnis weicht ab. Dann wird die Zeile nicht als geprüft gewertet, und KO meldet den Befund. |
| **Rückweg** | Angelegte Prüfbetriebe entfernen (LP Grundregeln). |

## 9. Kennzahlen (KO)

| | |
|---|---|
| **Was** | Nur mit dem Beleg aus Schritt 8 in `docs/kennzahlen/funktionen.json` `live` bzw. `geprueft` setzen; die Kandidaten stehen in §13.4 (W113). `live` heißt: im Image **und** produktiv konfiguriert. Lokale Prüfungen stehen nur im Beleg. Danach `node werkzeug/kennzahlen.mjs schreiben`, `node werkzeug/kennzahlen.mjs pruefen` und `npx vitest run pruefungen/kennzahlen.test.js`. |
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
    Datei (etwa einen dort gesetzten Bildverweis) nicht sehen. Die Skripte sind laut DA noch nicht eingerichtet.
    **Bereinigt (W88, F14e, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):** `compose()` lädt `compose.override.yml`, wenn sie vorhanden ist; alle Deploy- und
    Rückweg-Skripte nutzen diese eine Dateiliste. `deploy.sh` und `ruecksprung.sh` prüfen die Härtung vor und nach dem Start
    selbst (`haertung-pruefen.sh`).
- **W-3 Bild per Digest oder lokal gebaut.** **Entschieden (F14a, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):** Bau auf dem VPS vorerst beibehalten; die
  Digest-Vorgabe ist **vorläufig ausgesetzt**. Jede Auslieferung wird nach Abschnitt 11 protokolliert. Umstellung auf
  reproduzierbare, attestierte Registry-Images ist vorgemerkt. Bisheriger Befund:
  - BS Schritt 3 und DA (WP-03) erlauben auf der Produktion nur ein Bild per Digest aus `FREIGEGEBENE-IMAGES.md`, „nie ein Kennzeichen“.
  - Live läuft aber ein auf dem VPS gebautes `centric-dp:5a1dca7b` (`CENTRIC-STAND.md`), und DD §8 nennt dafür die Bild-ID.
  - Für das gebündelte Deploy „Bau auf dem VPS“ gibt es **kein** zusammenhängendes Blatt im Repository.
  - DD begann bei §7 und verwies auf „Abschnitte 0–5“, die in der Datei fehlen. **Bereinigt (W77):** DD verweist jetzt auf
    dieses Blatt (Schritt 4). Die Schritte 4b–4e oben sind aus der Praxis in `CENTRIC-STAND.md` und den Berichten zusammengesetzt (Probestart auf Datenkopie, Sicherung vor und nach, `.vor-<ST>`, ALT in `~/letzte-umstellung.txt`), nicht aus einer Anleitung.
  - `deploy.sh` (DA) ist laut DA „nicht eingerichtet“.
- **W-4 `CENTRIC_ADMIN` nach E-8.** **Entschieden (F14b, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):** Der Verwalterschlüssel geht nie als Shell-Variable,
  Argument oder in ein Protokoll. Die Modulprüfung liest ihn verdeckt mit `--schluessel-stdin` (MP §3); gegen eine fremde
  Basis lehnt sie `CENTRIC_ADMIN` aus der Umgebung ab. Damit gibt es keine Namensgleichheit mehr. Bisheriger Befund:
  - MP §3 verlangt `CENTRIC_ADMIN` als Verwalterschlüssel für die Modulprüfung.
  - Schritt 3 entfernt `CENTRIC_ADMIN` aus der `.env`.
  - Gemeint ist in MP die Shell-Variable mit dem **neuen** Verwalterschlüssel aus dem Passwortmanager (`read -s`), nicht der Ursprungsschlüssel.
  - Beide tragen denselben Namen. Das steht in keiner Quelle ausdrücklich.
- **W-5 Wer führt die Modulprüfung aus, und gibt es Staging?** **offen, Entscheidung Koordinator bzw. Betreiber.** F14b legt
  fest: nur synthetische Prüfbetriebe, Mitwirkung minimal, fehlendes Staging nicht durch unkontrollierte Produktionsprüfungen
  ersetzen. Die Rolle bleibt offen.
  - **W178:** Solange es keinen festgelegten verdeckten Weg zum Faktornachweis (`CENTRIC_ZWEIFAKTOR_NACHWEIS`) gibt, wird
    Schritt 7 übersprungen. Ein improvisiertes `curl` mit dem Schlüssel im Kopf ist nicht erlaubt. W-5 bleibt eine
    Betreiberfrage (E8-SMARTPHONE-ANLEITUNG Teil 5).
  - MP: „nur der Betreiber, … erst nach E-8“ und „Staging zuerst, dann die Produktion“.
  - Ein laufendes Staging nennt `CENTRIC-STAND.md` nicht. BS §5.5 beschreibt es nur als Möglichkeit.
  - Der Auftrag nennt die Modulprüfung als Schritt in der Kette, ohne die Rolle festzulegen.
- **W-6 Verwalterschlüssel 365 oder 90 Tage.** **Bereinigt (W77):** DD §9 zeigt jetzt `"tage":90` mit Fundstelle
  [ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md) **Nr. 5** („90 Tage Gültigkeit
  für künftige Ausstellungen bestätigt“). Der Auftrag nannte Nr. 6; in der Datei steht der Punkt unter Nr. 5.
  - DD §9 ist für die Erneuerung durch E-8 abgelöst (`zugaenge-erneuern.py`). Das Skript selbst schickt unverändert 365
    (geprüfte Prüfsumme); der Server kürzt auf 90 (E8 §A.2).
- **W-7 Sicherung vor E-8 oder vor dem Deploy.** **Entschieden (F14c, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):** Eine Sicherung darf mehrere Zwecke abdecken,
  wenn je Zweck die fünf Nachweise vorliegen (Abschnitt 12). Keine unnötigen Doppelsicherungen. Bisheriger Befund:
  - E8 §A.1 verlangt eine Sicherung vor E-8.
  - Die Deploy-Praxis verlangt eine Sicherung unmittelbar vor dem Wechsel und eine danach.
  - MP §4.1 verlangt eine gelaufene Tagessicherung.
  - Keine Quelle sagt, ob eine Sicherung mehrere dieser Zwecke abdecken darf. Dieses Blatt führt sie getrennt (Schritt 0, 4d, 4g).
- **W-8 Rückwegsatz im Klartext.** **Entschieden (F14d, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):** Klartextsatz nur unter den Schutzbedingungen und zeitlich
  begrenzt; verschlüsselte Ersatzsicherung unmittelbar nach der Umstellung mit Wiederherstellungsprobe; keine Löschung ohne
  Sicherungsnachweise und Freigabe des Betreibers (Abschnitt 12). Bisheriger Befund:
  - Die Deploy-Praxis legt `.vor-<ST>/` als Klartextkopie an (`cp -a`).
  - SI 2.10 Punkt 7 und S6 C.3 verlangen dazu die verschlüsselte Fassung (`rueckweg-sichern.sh`).
  - Das geht aber erst, wenn K aus Schritt 6 existiert, also **nach** dem Deploy.
  - Für das Deploy bleibt deshalb nur der Klartextsatz. S6 C.3 verschlüsselt ihn nachträglich.

---

## 11. Deploy-Protokoll (Vorlage, F14a)

Die Registry-Digest-Vorgabe (BS Schritt 3, DA WP-03, `deploy/compose.yml`: „Bild NUR per Digest“) ist **vorläufig ausgesetzt**
([ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md), F14a). Gebaut wird vorerst auf dem VPS. Diese Aussetzung gilt nur, bis reproduzierbare, attestierte Registry-Images
eingeführt sind. Ein lokal gebautes Bild wird nie als „Registry-verifiziert“ bezeichnet, auch nicht verkürzt.

Für jede Auslieferung legt KO ein Protokoll nach dieser Vorlage an (ohne Codes, Schlüssel oder Werte der `.env`):

    Deploy-Protokoll <JJJJ-MM-TT HH:MM UTC>
    Quellcommit:        <40 Hex> (Kopf von acc45/steuerung-archiv; Volllauf 4a auf genau diesem Commit)
    Basisimage:         <FROM-Zeile mit Digest aus dem Dockerfile des Quellcommits: grep '^FROM' Dockerfile>
    Bild:               centric-dp:<sha> (lokal auf dem VPS gebaut, 4b)
    Image-ID:           <docker image inspect --format '{{.Id}}' centric-dp:<sha>>
    Label revision:     <org.opencontainers.image.revision> = Quellcommit: ja/nein
    Registry-Digest: keiner (lokal gebaut)
    Prüfergebnisse:
      Volllauf 4a:                    bestanden X · fehlgeschlagen Y · übersprungen Z
      Probe auf Kopien 4c:            /gesund <Status>, Startlog <ok/Befund>
      haertung-pruefen.sh config:     HAERTUNG OK / Abweichung <Merkmale>
      haertung-pruefen.sh container:  HAERTUNG OK / Abweichung <Merkmale>
      healthy, laufende Image-ID = Image-ID oben: ja/nein
      /gesund, Startseite, Log, Caddy-Log: <Ergebnis>
    Sicherungen:        4d <Snapshot, Nachweise je Zweck>, 4g <Snapshot>, Wiederherstellungsprobe <Exit>
    Rückwegsatz:        .vor-<ST> (700/600), Löschtermin <vom Betreiber freigegeben am …> oder „offen“
    Rückweg:            ALT <Bild und Image-ID>, .env/compose.override.yml aus .vor-<ST>; zustand/ wird nie zurückgesetzt
    Ergebnis:           ausgeliefert / abgebrochen in Schritt <n> (Grund)

## 12. Sicherungen und Rückwegsatz (F14c, F14d)

**F14c — eine Sicherung, mehrere Zwecke.** Eine Sicherung darf mehrere Zwecke abdecken, wenn **je Zweck** diese fünf
Nachweise im Deploy-Protokoll stehen:

| Nachweis | Woran er erkannt wird |
|---|---|
| Vollständigkeit | `status.json` `ergebnis: ok`; Dateizahl und Manifest der Ablage stimmen (SI) |
| Wiederherstellbarkeit | eine bestandene Wiederherstellungsprobe auf diesen Snapshot bzw. `rueckweg-sichern.sh pruefen` |
| Aufbewahrung | Aufbewahrungsregel des Speicherziels (SI), kein Ablauf vor dem Zweck |
| Verschlüsselung | restic-Repository bzw. `.tar.gpg`; Klartext nur nach F14d |
| Gültigkeit | Zeitpunkt passt zum Zweck: nach dem letzten Schreibstand, den der Zweck schützen soll |

| Sicherung | Zwecke | Hinweis |
|---|---|---|
| Schritt 0 (vor E-8) | E8 §A.1; Tagessicherung für MP §4.1, wenn sie am selben Tag liegt | deckt das Deploy **nicht**, sobald danach geschrieben wurde (Gültigkeit) |
| 4d (unmittelbar vor dem Wechsel) | Sicherung vor dem Wechsel; Quelle für 4e | ersetzt Schritt 0 nicht rückwirkend |
| 4g (unmittelbar nach dem Wechsel) | Sicherung danach; verschlüsselte Ersatzsicherung für `data` (F14d) | mit Wiederherstellungsprobe |

Keine unnötigen Doppelsicherungen: Fällt Schritt 0 mit 4d zusammen (gleicher Tag, kein Schreibstand dazwischen), genügt
eine Sicherung mit allen Nachweisen.

**F14d — Klartext-Rückwegsatz `.vor-<ST>`.**
- Nur zeitlich begrenzt: bis die verschlüsselte Ersatzsicherung samt Prüfung nachgewiesen ist und der Betreiber die Löschung
  freigegeben hat. Keine dauerhafte Sammlung; je Deploy höchstens ein Satz.
- Schutz: Verzeichnis 700 (`install -d -m 700 .vor-<ST>`), Dateien 600, Eigentümer `admin`; im App-Verzeichnis,
  nicht öffentlich erreichbar (nicht unter einem von Caddy ausgelieferten Pfad, nicht in `data/`); Zugriff nur KO.
- Verschlüsselte Ersatzsicherung unmittelbar nach der Umstellung: für `data` die Sicherung 4g mit Wiederherstellungsprobe;
  für den ganzen Satz (`data`, `zustand`, `.env`, `compose.override.yml`) `rueckweg-sichern.sh sichern --verz <app>/.vor-<ST>
  --ziel <app> --stempel <ST>` und `rueckweg-sichern.sh pruefen --stempel <ST> --gegen <app>/.vor-<ST>`, sobald der Kopien-
  schlüssel K aus Schritt 6 besteht (SI 2.10 Punkt 7, S6 C.3).
- **Keine Löschung ohne** Sicherungsnachweise (4g mit Probe, `pruefen --gegen` Exit 0) **und ohne Freigabe des Betreibers.**
  Die Löschvorschau geht als Vorlage an BE; gelöscht wird erst nach seiner Freigabe, mit Vermerk im Deploy-Protokoll.

## 13. Nachtrag W113: Stand nach W68, Live-Proben, Rückweg, Kennzahlen

Stand 04.12.2026, Kopf von `acc45/steuerung-archiv` @ `f5d2bcb2` (Zweig `w113/auslieferung`). AL §1–§4 bewertet den Stand
von W68 (`32ae85e8`). Dieser Abschnitt ergänzt alles, was danach bis zum Kopf kam: W71 bis W109. Seit live `5a1dca7b` sind das
291 Commits, davon 188 ohne Merges. `package-lock.json` ist unverändert, das Ablageformat ebenfalls (`ablage.mjs`,
`sitzungen.mjs`, `schluesselepoche.mjs`, `widerrufbuch.mjs`, `kontowiderrufbuch.mjs` und `zweifaktor.mjs` sind bytegleich;
`teilweg.mjs` hat nur zwei weitere Serverfelder in `NUR_SERVER`). Steht beim Bau (4a) ein späterer Kopf an, wird dieser
Abschnitt vorher nachgezogen. `pruefungen/w113-auslieferung.test.js` prüft Namen, Klassen, Proben, Rückweg und Liste.
W110 (Kopfband als Glas beim Scrollen) ist seit `2c43cb3f` auf `acc45/steuerung-archiv` (Nachtrag W114); die Probe W110
in §13.2 gilt damit. **Nicht** im Stand: W111 (Anordnung 12 und 28) liegt im Opus-Review. Was seit W113 ohne Schalter
dazukam (W118/W119, W125/W126, W129 und bedingt W128/W131), steht in §13.5. Was KO nach E-8 abliest, steht in §13.6. Was seit
W132 dazukam (zwei neue Schalter, Häppchen ohne Vorbehalt, Stempel- und Abschlussmeldungen, Löschlauf-Vorschau), steht in §13.7.
Was seit W154 dazukam (Design 24/35/15, B2 Woche und Monat, Absturz „Nur frei“, Vergleichsskript), steht in §13.8.

### 13.1 Neue Schalter seit live — alle bleiben aus

Ermittelt mit `git grep CENTRIC_` in `server/`, `server.mjs` und `src/` beider Stände: genau sieben neue Namen. Das Register
`RELEASE-SCHALTER.json` hat jetzt 113 Einträge (38 `schalter-aus`, 3 `standard-an`, 3 `sicher-aktiv`, 1 `freigabepflichtig`,
68 `konfiguration`). Kein neuer Name gehört in die `.env` (Schritt 4h).

| Name | Klasse | Live | Wirkung, wenn an (Quelle) | Ohne Eintrag |
|---|---|---|---|---|
| `CENTRIC_LOHN_FREIGABE_PERSON` | `schalter-aus` | **aus** | Einzelrecht Lohnfreigabe für eine Planung (S7/W52, AL §1.1) | fünf Lohnfreigabe-Routen 404, Karte in „Selbststarts“ fehlt |
| `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG` | `schalter-aus` | **aus** | hinterlegte Vertretung (E7-W, AL §1.2), nur mit der Kontowiederherstellung | `/api/vertretung/*` 404 |
| `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` | `schalter-aus` | **aus** | Planwirkung der Schichtmodelle je `<raum>/<betrieb>=JJJJ-MM-01` (W71 P6 (1)) | Planwirkung in keinem Betrieb (fail-closed) |
| `CENTRIC_KALENDER_UMSTELLUNG` | `schalter-aus` | **aus** | Umstellung der Kalender-Altfeeds, `GET /kalender/umstellung` (W80 F6) | Altfeeds liefern wie bisher |
| `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` | `schalter-aus` | **aus** | Stichtag der Altfeed-Sperre je Betrieb, frühestens `2026-12-25` (`NEU-3B`, historisch `01.02.2027`, W80 F6) | kein Stichtag, nichts gesperrt |
| `CENTRIC_BERICHTIGUNG_NACHTRAG` | `schalter-aus` | **aus** | Berichtigung nach Art. 16 als Nachtrag, `POST /api/modul-berichtigung` (W81/W86 F9) | Route 404, Ausnahmeweg überschreibt wie bisher |
| `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` | `schalter-aus` | **aus** | Tarifwechsel nur mit Zustimmung ab Folgemonat, `POST /api/tarifwechsel` (W85/W89 F2) | Route 404, Betreiber ändert den Tarif wie bisher |

Bereits live bekannte Schalter mit neuer Wirkung (bleiben aus): `CENTRIC_LOHNARTEN_EDITOR` (W71 S6, Zuschlagsregeln mit
Serververlauf), `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN` (W74, LP §2 Z14).

### 13.2 Ohne Schalter wirksam — Live-Probe je Änderung

Nur in synthetischen Prüfbetrieben (z. B. „Prüfbetrieb W113“ mit erfundenen Namen), keine echten Kundendaten; am Ende
entfernen (LP Grundregeln, Z18). Beleg wie LP §7: Image, Uhrzeit UTC, Rolle, Ergebnis in einem Satz, ohne Codes. Rollen wie
LP: BE, KO, VW, OL, PL, MA, Host. Hinweis für alle F4-Proben: In einem frisch angelegten Prüfbetrieb ist **jede** Person
jünger als 30 Tage. Über die Zeit einer Leitung kann dort deshalb niemand entscheiden (`ENTSCHEIDENDE_NEU`); das ist erwartet.

| Nr | Änderung | Rolle | Schritt | Erwartung |
|---|---|---|---|---|
| F4 | Selbstkorrektur gesperrt (W78, W82) | OL | Prüfbetrieb W113, persönlicher Code der Leitung (Einladung angenommen): eigene gestempelte Ist-Zeit über „Zeit korrigieren“ ändern | 403 `SELBSTKORREKTUR` mit „Die eigene Arbeitszeit korrigiert oder genehmigt eine andere Person.“; die Ist-Zeit ist unverändert |
| F4 | alte entscheidende Person (30 Tage) | OL, MA | Prüfbetrieb W113: eine zweite Leitung entscheidet über den Korrekturantrag der ersten; Gegenprobe: dieselbe Leitung korrigiert die Zeit einer Beschäftigten | erst 403 `ENTSCHEIDENDE_NEU`, nichts geändert; Gegenprobe 200 |
| F1 | Monatsabschluss nur durch eine eindeutige Person (W79) | BE, OL | Prüfbetrieb W113: Prüfmonat abschließen, zuerst mit einem Leitungszugang ohne Person (von BE in der Konsole ausgestellt, vor der Einladung), dann mit dem persönlichen Code | erst 403 — schon bei der Anmeldung „Ihr Zugang ist keiner Person zugeordnet.“ (E-D1, W117 gemessen) oder beim Abschluss `ABSCHLUSS_PERSON_FEHLT` „… Es wurde nichts geändert.“; dann Abschluss mit Namen im Verlauf |
| F13 | Rücksicherung dreht keine Ist-Zeit zurück (W94) | OL, MA | Prüfbetrieb W113: Server-Sicherung anlegen (B5); danach stempelt MA einen Tag; dann die Sicherung zurückspielen | Plan wie in der Sicherung, die neue Ist-Zeit bleibt; Betriebsprotokoll „… Ist-Zeit(en) aus dem aktuellen Stand behalten“ |
| F15 | Rücksicherung schützt die Betriebsfolge (W87) | OL | Prüfbetrieb W113 mit Schichtfolge und mindestens einer zugeordneten Person: Sicherung; dann Zykluslänge oder Anker der Betriebsfolge ändern; dann die Sicherung zurückspielen | 409 `WIEDERHERSTELLEN_BETRIEBSFOLGE`, nichts zurückgespielt; den Ausnahmeweg Datenrettung nicht benutzen |
| F16 | Altfeeds fragen das Widerrufbuch (W87, auch ohne Schalter) | PL | Prüfbetrieb W113: eigenen Kalender-Feed einrichten und im Kalenderprogramm abrufen | 200 mit ICS. Ein Altfeed (vor WP-24) lässt sich nicht synthetisch anlegen; 404 nach Rücksicherung und 503 bei nicht prüfbarem Buch sind nur lokal belegt (`w87-f16-kalender-altlinks`) |
| F7 | Ampel bei nicht festgelegtem Bedarf neutral (W79, W80) | OL | Prüfbetrieb W113: einen Dienst ohne Bedarf einteilen; Start (Kachel „Nächste 7 Tage“), Übersicht Besetzung und Prüfung öffnen | neutral grau mit „Bedarf nicht festgelegt“, nie grün oder „erfüllt“; ein unterbesetzter Dienst mit Bedarf bleibt Warnung |
| A-6 | Mindestgruppe der BR-Auswertung (W75) | OL | Prüfbetrieb W113: Mindestgruppe auf 4 setzen (wie LP §6 R6) | 422 `KLEINGRUPPE_UNGUELTIG`, nichts gespeichert |
| F14e | Härtungsprüfung im Deploy (W88, W96) | KO + Host | Schritte 3 und 4f: `haertung-pruefen.sh config` vor und `container` nach „healthy“ | je `HAERTUNG OK`; kein Wert der Umgebung in der Ausgabe |
| W103 | Kopfband: Datum bzw. Monat als Pille im Seitenkopf | OL | Prüfbetrieb W113: Start, Monatsplan und Abrechnungsdaten öffnen, hell und dunkel; Monat wechseln | Datum bzw. Monat als Pille im Seitenkopf; Monatswechsel wie bisher; keine Konsolenfehler |
| W110 | Kopfband als Glas erst beim Scrollen (nur wenn W110 im Bild-Commit) | OL | Prüfbetrieb W113: Monatsplan öffnen und scrollen; dann mit „Transparenz reduzieren“ im System | oben ohne Glas, nach etwa 24 px mit Glas; bei reduzierter Transparenz fester Grund. Fehlt W110 im Bild: Zeile entfällt |
| Z11 | Warnung bei mehr als einem Betreibercode (W71, ohne Schalter; nur `/lage` und Betreiberkonsole, nie `/gesund`) | BE | Betreiberkonsole „Selbststarts“ mit dem einen personengebundenen Betreibercode öffnen | genau 1 aktiv, kein Hinweis. Keinen zweiten Betreibercode zum Prüfen anlegen (E-8, kein zweiter Betreiberzugang); die Warnung bei mehr als einem ist nur lokal belegt (`w71-z11-betreibercodes`) |
| 13.1 | neue Wege bleiben dunkel | BE, OL, PL | `POST /api/tarifwechsel` (BE, Zielbetrieb Prüfbetrieb W113); im Prüfbetrieb W113 `POST /api/modul-berichtigung` (OL) und `GET /kalender/umstellung` (PL) | jeweils 404; nichts angelegt |

Lokal belegt sind alle Zeilen durch `w78-f4-selbstkorrektur`, `w79-f1-abschluss-platzhalter`, `w92-f13-nachweis`,
`w87-f15-betriebsfolge`, `w87-f16-kalender-altlinks`, `w79-f7-bedarf-offen`, `w80-f7-rest`, `w75-kleingruppe-schreibweg`,
`w88-f14e-haertung`, `w71-z11-betreibercodes`, `w103-kopf-datum` und `w110-kopfband`. Diese Belege zählen nicht als Live-Prüfung.

### 13.3 Rückweg auf `5a1dca7b` je Änderung

Annahme wie AL §4: ALT `5a1dca7b` startet auf `data/` und `zustand/` von NEU; Schalter wie live. Werkzeug
`werkzeug/datenvertraeglichkeit.mjs` (W68, seit W114 mit F1, F13/F15, F16 und A-6). Läufe am 04.12.2026 auf dem Stand
`w114/rueckweg-luecken` (Basis `f5d2bcb2`; `live` und `aus` am 04.12.2026 erneut auf `w117/opus-rest`), `NODE_ENV=production`, Lenovo (WSL2), Node 24, ALT als `git archive 5a1dca7b` mit
verlinkten `node_modules`, Wegwerfablage und Wegwerf-`zustand/`. Ein **Rückweg-Risiko** zählt nicht als Fehlschlag. Es heißt:
ALT kann eine Regel des neuen Stands nicht halten. Jedes Risiko steht mit Namen in der Ergebniszeile.

- `live`: bestanden 201 · fehlgeschlagen 0 · übersprungen 0; Rückweg-Risiken 5 (W117, mit F1 für den Leitungszugang ohne
  Person; vorher 198)
- `vierAugen`: bestanden 212 · fehlgeschlagen 0 · übersprungen 0; Rückweg-Risiken 5 (Lauf W114, in W117 nicht wiederholt)
- `vollNeu`: bestanden 213 · fehlgeschlagen 0 · übersprungen 0; Rückweg-Risiken 5 (Lauf W114, in W117 nicht wiederholt)
- `aus`: bestanden 186 · fehlgeschlagen 0 · übersprungen 3; Rückweg-Risiken 4 (W117; vorher 183). Übersprungen ist F1 für den
  Platzhaltercode in drei Phasen, weil es ohne `CENTRIC_SELBSTSTART` keinen gibt; deshalb fehlt auch das F1-Risiko. F1 für den
  Leitungszugang ohne Person läuft auch hier (W117).

Zum Vergleich: W113 mit dem Profil `live` vor W114: 167; W68 auf `32ae85e8`: 136. In allen Läufen gab es keine Antwort 5xx
und keinen Absturz, und kein Live-Schalter wurde geändert.

**Gemessene Rückweg-Risiken (W114).** Diese Regeln des neuen Stands hält ALT nicht:
- **F13**: Eine Rücksicherung über das Produkt in ALT **entfernt eine ungestempelte Ist-Zeit**, die nach der Sicherung erfasst
  wurde. Eine gestempelte Ist-Zeit, die Stempel selbst, Abschlüsse, Lohnexport und die neuen Felder (Fassungen, Mindestgruppe,
  `angelegtAm`, `selbstfreigabe`) behält ALT.
- **F15**: ALT spielt eine andere Betriebsfolge (Anker) aus der Sicherung still zurück und antwortet nicht mit 409.
- **F1**: ALT nimmt den Monatsabschluss über den Platzhaltercode der Planung an (200). NEU liest diesen Abschluss danach und
  weist den Platzhalter wieder ab. Ein Leitungszugang ohne Person (W117, in allen Profilen gemessen) ist **kein** Risiko: ALT
  und NEU öffnen dafür schon keine Sitzung (E-D1, Anmeldung 403 „Ihr Zugang ist keiner Person zugeordnet.“).
- **F16**: ALT liefert einen bereinigten Altlink wieder aus (200), wenn eine Rücksicherung des Hosts ihn zurückgebracht hat.
  Das Sperrbuch `zugang-widerrufe.json` lässt ALT unverändert. Danach sperrt NEU den Link wieder (404) und entfernt den Eintrag,
  auch ohne Schalter und auch nach dem Zurückspielen der Sicherung.
- **F16, Fenster zwischen Stichtag und Bereinigung (W117)**: ALT kennt die Stichtagssperre der Altfeeds nicht (W80 F6, in
  `5a1dca7b` gibt es `CENTRIC_KALENDER_UMSTELLUNG` nicht). Ab dem Stichtag eines Betriebs sperrt NEU dessen Altlinks (404), die
  Einträge bleiben aber bis zur Bereinigung 90 Tage danach in der Ablage. Läuft in diesem Fenster ALT, liefert ALT **jeden**
  gesperrten Altlink wieder aus (200), auch ohne Rücksicherung.
- **A-6**: ALT speichert eine Mindestgruppe unter 5 (3). NEU liest sie fail-closed (wirksam 5) und weist neue ungültige Werte
  wieder ab (422).

Daraus folgt für den Rückweg: **keine Rücksicherung über das Produkt** (F13, F15). Kein Abschluss über Platzhaltercodes; die
Leitung schließt mit ihrem persönlichen Code ab (F1). Keine Host-Rücksicherung der Ablage, solange ALT läuft (F16). Die
Mindestgruppe nicht ändern (A-6).

**Pflicht ab dem ersten wirksamen Stichtag** (F16): Solange ALT läuft, sperrt Caddy `/kalender/feed/*` mit 404. Kurzanleitung,
hier nicht ausführen: in der Site von `app.centric-dienstplanung.de` (`/opt/proxy/sites/…caddy`, Vorlage
`deploy/caddy/Caddyfile.vorlage`) vor `reverse_proxy` einfügen

```
	@altfeed path /kalender/feed/*
	respond @altfeed 404
```

dann Caddy neu laden (Konfiguration vorher mit `caddy validate` prüfen). Das sperrt während des Rückwegs auch die neuen Feeds;
nach dem erneuten Deploy von NEU die beiden Zeilen entfernen und Caddy neu laden. Alternative: ab dem ersten wirksamen Stichtag
kein Rückweg auf `5a1dca7b`. Größe heute: **null**. Die Kalender-Umstellung ist live aus, `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`
nennt keinen Betrieb, und ein Stichtag kann im Code frühestens am `2026-12-25` liegen (`KALENDER_UMSTELLUNG_FRUEHESTENS`, `NEU-3B` `24.12.2026`; historisch `01.02.2027`). Also ist kein
Altlink gesperrt, und das Sperrbuch ist leer.

| Nr | Änderung | Daten nach Rollback | Lücke |
|---|---|---|---|
| F4 | Selbstkorrektur, alte entscheidende Person, Rollenwechsel (W82) | keine neuen Felder; ALT nimmt die Selbstkorrektur wieder an (200, Kennzeichen `selbstfreigabe`), NEU zählt sie beim nächsten Abschluss; `person.angelegtAm` (W82 setzt es beim Wechsel in Leitung oder Planung neu) behält ALT ungelesen. W68-Werkzeug Phasen 1–4 | während des Rückwegs keine Sperre; betroffene Monate nach dem erneuten Deploy in NEU wiederöffnen und abschließen |
| F1 | Abschluss nur durch eine Person | keine neuen Felder; ALT nimmt einen Abschluss über den Platzhaltercode der Planung wieder an (W114 gemessen, 200); einen Leitungszugang ohne Person lassen ALT und NEU nicht anmelden (W117 gemessen, E-D1) | Rückweg-Risiko: ein in ALT so gesetzter Abschluss bleibt; NEU liest ihn und weist den Platzhalter danach wieder ab (403 `ABSCHLUSS_PERSON_FEHLT`) |
| F13, F15 | Rücksicherung: Ist-Zeiten bleiben, Betriebsfolge geschützt; Datenrettungsfreigabe (W78 P6 (5), W96) | keine neuen Felder; ALT liest die Sicherung von NEU und spielt sie ohne Absturz zurück; gestempelte Ist-Zeit, Stempel, Abschlüsse, Lohnexport und neue Felder bleiben (W114) | Rückweg-Risiko: ALT entfernt eine nach der Sicherung erfasste ungestempelte Ist-Zeit und setzt den Anker still zurück. Regel: während des Rückwegs keine Rücksicherung über das Produkt; NEU schützt danach wieder (Ist-Zeit bleibt, 409 `WIEDERHERSTELLEN_BETRIEBSFOLGE`) |
| F16 | Altfeeds fragen das Widerrufbuch | Sperrnachweise `feed:<sha256>` in `zugang-widerrufe.json` entstehen erst 90 Tage nach einem Stichtag (live keiner); ALT lässt das Buch unverändert (W114) | Rückweg-Risiko: ALT liefert einen zurückgesicherten, bereinigten Altlink wieder aus; NEU sperrt ihn danach wieder (404) und entfernt ihn. Keine Host-Rücksicherung, solange ALT läuft. Zwischen Stichtag und Bereinigung liefert ALT jeden gesperrten Altlink aus, auch ohne Rücksicherung: ab dem ersten wirksamen Stichtag Caddy-Sperre oder kein Rückweg (oben, W117); heute null |
| Z11 | Warnung bei mehr als einem Betreibercode | nur Anzeige in `/lage` und Konsole, keine Daten | keine; ALT zeigt die Warnung nicht |
| F7 | Ampel ohne Bedarf neutral | nur Rechenlogik und Oberfläche, keine Daten | ALT zeigt Bedarf 0 wieder als erfüllt (fachlich falsch, kein Datenverlust) |
| A-6 | Mindestgruppe `einstellungen.kleingruppeK` | ein Wert aus NEU (7) übersteht Rücksicherung und PUTs von ALT; ALT nimmt wieder jeden Wert an (W114: 3 gespeichert) | Rückweg-Risiko: der ungültige Wert bleibt gespeichert; NEU liest ihn fail-closed (wirksam 5) und weist neue ungültige Werte ab |
| F14e | Härtungsprüfung | nur Deploy-Skripte, keine App-Daten; `ruecksprung.sh` prüft `config` selbst | keine: die Namen der alten `.env` sind eine Teilmenge der Sollliste |
| W103, W110 | Kopfband | nur Oberfläche | keine; ALT zeigt die alte Kopfzeile |
| P6 (4) | Fassungen der Schichtmodelle (W83), über den live eingeschalteten Pflegeweg | `schichtmodellFassungen` am Betrieb: ALT behält das unbekannte Betriebsfeld bei PUT, Teilweg und Modelländerung und liefert es nicht aus (`w83-p6-fassungen-alt`, Werkzeug Phasen 2–4) | ALT plant künftige Monate nur nach der Grundfassung; ändert ALT die Zykluslänge, meldet NEU die Fassung als ungültig, bis die Leitung sie anpasst |
| 13.1 | die sieben neuen Schalter (`CENTRIC_LOHN_FREIGABE_PERSON`, `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG`, `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`, `CENTRIC_KALENDER_UMSTELLUNG`, `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`, `CENTRIC_BERICHTIGUNG_NACHTRAG`, `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG`) | alle aus: es entstehen keine `lohnfreigabe-widerruf.json`, `vertretung:*`, `schichtmodellWirkungNachweis`, `modulBerichtigungen` und `tarifVerlauf` | keine, solange aus. Wird einer später eingeschaltet, braucht der Rückweg eine eigene Bewertung (Muster AL §4 zum Einzelrecht); Tarif- und Berichtigungsdaten deckt das Werkzeug nicht ab |

Lücken insgesamt: Das W68-Werkzeug deckt seit W114 alle ohne Schalter wirksamen Datenregeln ab. Offen sind nur die
gemessenen Rückweg-Risiken oben. Ein Rückweg verliert keine Daten aus NEU; er setzt aber für seine Dauer die alten Regeln
wieder in Kraft (wie AL §4). Einzige Ausnahme: eine Rücksicherung über das Produkt während des Rückwegs entfernt ungestempelte
Ist-Zeiten. Deshalb gilt die Regel „keine Rücksicherung über das Produkt“.

### 13.4 Kandidaten für `funktionen.json` (Schritt 9)

`docs/kennzahlen/funktionen.json` wird jetzt nicht geändert. Nach erfolgreicher Probe setzt KO in Schritt 9 nur die genannte
Spalte, mit Beleg. Die Spaltenbeschreibung `spalten.live` nennt noch das Image `0ed91cc`; KO zieht sie mit dem ersten Eintrag
auf das neue Bild nach.

| Nr | Funktion | Ziel | Probe |
|---|---|---|---|
| Z9 | Betreiber-Anmeldung mit 2FA | `live` ja, `geprueft` ja | Schritte 1–3 und LP §2 Z9 |
| Z12 | Verwalterschlüssel, Übersicht, Bindung | `geprueft` ja | LP §2 Z12 |
| Z13 | Umgebungsbericht „betriebsbereit“ | `geprueft` ja | LP §2 Z13 |
| Z15 | Betreiberkonsole | `geprueft` ja | LP §2 Z15 |
| Z16 | Rechnungen, Tarife, Rechner | `geprueft` ja | LP §2 Z16 und §13.2 Zeile 13.1 (Tarifwechsel 404) |
| Z18 | Datenraum löschen | `geprueft` ja | LP §2 Z18 (Aufräumen des Prüfbetriebs W113) |
| B4 | Sicherung außer Haus mit Sicherungsschlüssel | `geprueft` ja | LP §3 B4 |
| B6 | Host-Sicherung | `geprueft` ja | 4g mit Wiederherstellungsprobe und Schritt 6 (BE-3/S-6) |
| B8 | Überwachung mit externem Alarm | `live` ja, `geprueft` ja | LP §3 B8 (Webhook aus E-8, Probealarm nach Absprache) |
| B9 | Betriebslage | `geprueft` ja | LP §3 B9 |
| B10 | Speicherlage | `geprueft` ja | LP §3 B10 |
| D14 | Neues Design der Anwendung | `geprueft` bleibt teilweise, Beleg ergänzen | §13.2 W103 (und W110, wenn im Bild) |

Zusätzlich die Branchenmodule M1–M12 und Pakete K1–K4: `geprueft` je Modul erst nach Schritt 7 (MP), `live` bleibt
„teilweise“ (E-6). R1, R8, S4 und B5 sind schon „ja“; die Proben F7, F4, F1 und F13/F15 ergänzen dort nur den Beleg.

### 13.5 Nachtrag W132: seit W113 ohne Schalter wirksam

Stand 05.12.2026, Kopf von `acc45/steuerung-archiv` @ `af805a27`. Seit W113 ist kein neuer Schalter dazugekommen; §13.1 gilt
unverändert. Die Änderungen unten wirken ohne Schalter. Es gelten dieselben Regeln wie in §13.2: nur der Prüfbetrieb W113 mit
erfundenen Namen, keine echten Kundendaten, Beleg wie LP §7.

**Bremsproben:**
- Nur von der eigenen Herkunft: dem Anschluss von KO, nicht über ein Netz, das Kunden mitbenutzen (Firmen-WLAN, NAT).
- Nur mit kleinen Zahlen: höchstens 9 Fehlversuche, nur ein Durchgang, weil die Sperre bei Wiederholung steigt.
- Die Gesamtgrenze (400 je 5 min) und der Dienst-Deckel (1200 je 5 min) werden **nicht** gefüllt. Damit sperrt die Probe
  niemanden außer der eigenen Herkunft aus, und auch diese höchstens 300 s.

| Nr | Änderung | Rolle | Schritt | Erwartung | Rückweg auf `5a1dca7b` |
|---|---|---|---|---|---|
| W118 | Bremse zählt im genauen gleitenden Fenster (W118, Kappung W119) | KO, OL | Eigene Herkunft: an der Anmeldung 8 erfundene, falsche Zugangscodes innerhalb von 5 min, dann ein neunter. Danach meldet sich OL über dieselbe Herkunft mit dem eigenen gültigen Code im Prüfbetrieb W113 an. | Der neunte Versuch wird mit Wartezeit abgewiesen (429, höchstens 300 s). Der gültige Code geht trotzdem durch (200). Das genaue Fenster an der Grenze ist nur lokal belegt (`w118-bremse-fenstergrenze`). | Die Ablage-Vermerke haben dasselbe Format, ALT zählt sie wieder gewichtet. Der Prozessspeicher fällt beim Neustart weg; der Neustart genügt. Lücke: An der Fenstergrenze geht wieder ein Versuch mehr durch (wie vor W118), keine Daten. |
| W125 | Mindestsperre bei Abweisung über Deckel bzw. Gesamtgrenze (W125, NAT-Fall W126) | KO, OL | Gegenprobe ohne Füllen der Gesamtgrenze: Während der Sperre aus Zeile W118 meldet sich OL über eine fremde Herkunft (Mobilfunk) mit dem eigenen Code im Prüfbetrieb W113 an. | 200: Die Sperre trifft nur die eigene Herkunft. Die Mindestsperre selbst ist nur lokal belegt (`w124-deckel-herkunft`); live wird sie nicht ausgelöst. | Nur Prozessspeicher (`sperrStand`, `hartBis`), kein Ablageschlüssel; der Neustart genügt. Lücke: ALT zählt bei Abweisung über Deckel bzw. Gesamtgrenze wieder nur die gemeldete Wartezeit; eine Herkunft bekommt dann mehr ausgewertete Sperrversuche (W124). Keine Daten. |
| W131 | **Bedingt, vorbehaltlich Opus:** Teil-PUT- und Speicher-Häppchen (W128/W131). Die Zeile gilt nur, wenn W128/W131 im Bild-Commit sind; sonst entfällt sie. | OL, PL, MA | Prüfbetrieb W113: OL speichert eine geänderte Einteilung. Gleichzeitig stempelt MA, und PL lädt den Plan im Prüfbetrieb W113. Danach lädt OL neu. | Die Änderung und der Stempel sind gespeichert (oder sauberer 409 mit „Bitte neu laden“), nichts geht still verloren. Die Antwortzeiten sind wie gewohnt, ohne 5xx. Die kurze Blockade ist nur lokal gemessen (`w128-teilput-haeppchen`, `w131-haeppchen-schleifen`, TEILPUT-STUFE2 §6). | Kein Datenformat, nur die Reihenfolge der Arbeit im Prozess; der Neustart genügt. Lücke: Andere Betriebe warten wieder auf die ganzen Blöcke eines großen Speicherns (bis etwa 6 s bei 400 × 36, W127). Keine Daten. |

**Uhr-Wache (W129):** Sie wirkt nur in Tests; `modul-arbeitsplatz` hat eine feste Uhr, weil der Test an Wochenenden rot war. Sie
ist nicht live-relevant: keine Probe und kein Rückweg.

### 13.6 Nach E-8 ablesen: Bestandsgröße (nur lesend)

KO liest nach Schritt 4f und danach zur Kennzahl in Schritt 9 nur lesend ab. Die Einzelheiten von `/gesund` gibt es nur
innerhalb der eigenen Maschine (`?detail=1`):
`docker compose -f compose.yml -f compose.override.yml exec centric-dp-web node -e "fetch('http://127.0.0.1:3000/gesund?detail=1').then(r=>r.json()).then(j=>console.log(JSON.stringify(j.pruefungen.bestandgroesse)))"`

- Felder von `bestandgroesse`: `maxProzent` ist der **größte Betrieb** in Prozent der Speichergrenze (6 MB). `raeume` ist die
  Zahl der Räume ab 4,5 MB. Stufe „warnung“ ab einem solchen Raum.
- Die Ausgabe enthält keine Raumnamen. Gezählt werden nur Betriebe, die seit dem Neustart gelesen wurden. Direkt nach 4f kann der
  Wert deshalb 0 sein; KO liest ihn erst nach den ersten Anmeldungen ab.
- Ins Deploy-Protokoll kommen nur Zahl und Prozent. Nichts wird verändert. Ab „warnung“ informiert KO den Betreiber (WP-48,
  Frühwarnung).

### 13.7 Nachtrag W154: seit W132

Stand 05.12.2026, Zweig `w154/ablauf-nachtrag2` (Basis `w152/abschluss-503` mit `w153/axe-loeschlauf`; enthält W133 bis W153).
Es gelten dieselben Regeln wie in §13.2: nur der Prüfbetrieb W113 mit erfundenen Namen, keine echten Kundendaten, Beleg wie
LP §7. **Keine Stempel-Last-Probe live:** keine Welle paralleler Stempel, kein künstlich voller Raum. Last, 503 und Häppchen
unter Last sind nur lokal belegt (`wp48-messung.mjs --stempel`, TEILPUT-STUFE2 §8 und §11).

**Neue Schalter seit W132, beide bleiben aus.** Das Register `RELEASE-SCHALTER.json` hat jetzt 115 Einträge. Beide Namen
dürfen nicht in der `.env` stehen, auch nicht mit `false` (Schritt 4h). Die Härtungs-Sollliste kennt sie;
`haertung-pruefen.sh config` meldet einen gesetzten Namen also **nicht**.

| Name | Klasse | Live | Wirkung, wenn an (Quelle) | Ohne Eintrag |
|---|---|---|---|---|
| `CENTRIC_STEMPEL_SEGMENTWEISE` | `schalter-aus` | **aus** | Stempeln liest und schreibt nur Kern und Monatsscherben (W136 a2, Vorlage W140, Soll W142); unter Last alle Stempel 200 (TEILPUT-STUFE2 §11) | Stempeln über den vollen Bestand wie live |
| `CENTRIC_BESTAND_STROM` | `schalter-aus` | **aus** | `GET /api/bestand` als Strom in Häppchen (W144, TEILPUT-STUFE2 §9) | Antwort am Stück wie live |

**Ohne Schalter wirksam.** Die Häppchen im Teil-PUT (W128/W131) sind inzwischen Opus-geprüft, ebenso die im Abschluss und
Lesecache (W139/W142). Damit gilt die Zeile W131 in §13.5 ohne Vorbehalt. Rückweg je Zeile auf `5a1dca7b`, Annahme wie §13.3.

| Nr | Änderung | Rolle | Schritt | Erwartung | Rückweg auf `5a1dca7b` |
|---|---|---|---|---|---|
| W139 | Abschluss und Lesecache in Häppchen (W139, W142), nicht mehr bedingt | OL, PL, MA | Prüfbetrieb W113: OL schließt den Prüfmonat ab (mit dem persönlichen Code wie F1). Gleichzeitig stempelt MA einmal, und PL lädt den Plan. | Abschluss 200 mit Namen im Verlauf; der Stempel ist gespeichert; PL sieht den Plan; kein 5xx. Die Blockade ist nur lokal gemessen (`w139-abschluss-haeppchen`, TEILPUT-STUFE2 §7.5). | Kein Datenformat, nur die Reihenfolge der Arbeit im Prozess; der Neustart genügt. Lücke: Andere Betriebe warten wieder auf die ganze Abschlussrechnung am Stück (W137). Keine Daten. |
| c′ | Stempel bei Last ehrlich melden, Wiederholung mit wachsendem Abstand (W136 c′, Oberfläche) | MA | Prüfbetrieb W113: MA stempelt einmal Beginn und einmal Ende, je einzeln. | Beide 200 mit der gewohnten Meldung, kein „ausgelastet“. Die Meldung bei 429 bzw. 503 `SPEICHERN_BELEGT` und der wachsende Abstand sind nur lokal belegt (`w136-stempel-last-client`); live **nicht** provozieren. | Nur Oberfläche und Gerätepuffer (zusätzlich `code` bzw. `vorlaeufigLast` am wartenden Eintrag; die alte Oberfläche wertet sie nicht aus). Lücke: Bei Last kommen wartende Geräte wieder alle 5–6 s und melden „kein Netz“ statt „ausgelastet“. Keine Daten. |
| W152 | Abschluss nach 503 `SPEICHERN_BELEGT` ehrlich melden (W152, Oberfläche) | OL | Prüfbetrieb W113: nur die Gegenprobe. OL schließt einen weiteren Prüfmonat ohne Last ab. | 200 mit der bisherigen Erfolgsmeldung. Die Meldung „Der Monat ist nicht abgeschlossen … Es wurde nichts geändert …“ und „bei 503 nichts geschrieben“ sind nur lokal belegt (`w152-abschluss-503`). | Nur Oberfläche. Lücke: Die alte Oberfläche zeigt bei 503 wieder den allgemeinen Text „Es wurde nichts gespeichert …“; geschrieben wird in beiden Ständen nichts. Keine Daten. |
| W149 | Löschlauf-Vorschau ehrlich: „Nicht ausführbar“, wenn die Ausführung abweisen würde (W149, W151, Oberfläche W153) | OL | Prüfbetrieb W113: Datenschutz › Aufbewahrung, Löschlauf-Vorschau öffnen; eine Rückfrage, falls sie erscheint, mit „Abbrechen“ beenden. | Die Vorschau zeigt Fristen und Zahlen; im frischen Prüfbetrieb ist nichts gesperrt, also kein „Nicht ausführbar“; nichts gelöscht. „Nicht ausführbar“ braucht Stempel älter als die Frist und ist nur lokal belegt (`w149-loeschlauf-vorschau`, `wp48-5-loeschlauf-knopf`, e2e `w153-loeschlauf-axe`). | Kein Datenformat; die Ausführung war schon vorher gleich. Lücke: Die alte Vorschau zeigt einen gesperrten Löschlauf wieder als ausführbar; die Bestätigung weist ihn dann mit 403 ab, gelöscht wird nichts. |
| W142 | Zählung `unlesbar` auch beim milden Lesen, Dauerwarnung (Runbook §8) | KO | Nur lesend, wie §13.6: `/gesund?detail=1` ablesen. | Zähler `unlesbar` 0, Stufe nicht wegen `unlesbar` auf `warnung`. Keine Scherbe beschädigen; die Dauerwarnung ist nur lokal belegt (`lesefehler`, `w142-lesefehler-schalter-an`). | Nur Prozessspeicher (Zähler); der Neustart genügt. Lücke: In der alten Version bleibt eine beschädigte Scherbe in `/gesund` unbemerkt, solange nur mild gelesen wird. Keine Daten. |

**Kalendertagsprüfung T4 (W148):** Nur ein neuer Test für den Teilweg, der live aus ist (`CENTRIC_TEILSPEICHERUNG`). Der Code ist
unverändert. Sie ist nicht live-relevant: keine Probe und kein Rückweg.

**Zusätzliche Kandidaten für `funktionen.json`** (Schritt 9, wie §13.4; die Datei wird jetzt nicht geändert):

| Nr | Funktion | Ziel | Probe |
|---|---|---|---|
| B1 | Datenschutz: Aufbewahrungsfristen, Löschlauf-Vorschau | `geprueft` ja für die Vorschau, `live` bleibt teilweise | §13.7 W149 und LP §3 B1 |
| R7 | Zeiterfassung: Stempeln, Puffer, Offline, Standortprüfung | `geprueft` bleibt teilweise, Beleg ergänzen | §13.7 c′ (Last nur lokal) |
| S4 | Monatsabschluss und Wiederöffnen | `geprueft` bleibt ja, Beleg ergänzen | §13.7 W139 und W152 |

### 13.8 Nachtrag W163: seit W154

Stand 05.12.2026, Zweig `w163/ablauf-nachtrag3` (Basis `w162/nur-frei`; enthält W155 bis W162; Zeile W164 nachgetragen auf `w164/mobil-texte`). Es gibt keinen neuen
Schalter; das Register bleibt bei 115 Einträgen. Es gelten dieselben Regeln wie in §13.2: nur der Prüfbetrieb W113 mit
erfundenen Namen, keine echten Kundendaten, Beleg wie LP §7. Rückweg je Zeile auf `5a1dca7b`, Annahme wie §13.3.

| Nr | Änderung | Rolle | Schritt | Erwartung | Rückweg auf `5a1dca7b` |
|---|---|---|---|---|---|
| D24 | Design 24: Nachweise als Tabelle Person/Nachweis/Stand, Filter in der Listenkarte (W155, `78da33d2`) | OL | Prüfbetrieb W113: Team › Nachweise öffnen und den Filter einmal umschalten. | Tabelle mit den Spalten Person, Nachweis und Stand; dieselben Zeilen und Knöpfe wie vorher; der Filter wirkt; kein 5xx. axe hell und dunkel ist nur lokal belegt (`w155-design-nachweise`). | Nur Oberfläche. Lücke: Die alte Liste ohne Tabelle kommt zurück. Keine Daten. |
| D35 | Design 35: Leistungsnachweis mit Zeitraum und Einheit im Seitenkopf, Vorschau so hoch wie die Seitenspalte (W156, `534b24cd`) | OL | Prüfbetrieb W113: Leistungsnachweis öffnen, Zeitraum und Einheit wählen. | Zeitraum und Einheit stehen rechts im Seitenkopf; die Vorschau zeigt denselben Inhalt wie vorher; kein 5xx. Die Anordnung ist nur lokal belegt (`w156-design-leistungsnachweis`). | Nur Oberfläche. Lücke: Zeitraum und Einheit stehen wieder in der Seitenspalte. Keine Daten. |
| D15 | Design 15: Notrufe mit Kartenköpfen aus Symbolfeld und Unterzeile (W157, `96e5ef4f`) | OL | Prüfbetrieb W113: Entscheiden › Notrufe öffnen. | Kartenköpfe mit Symbolfeld und Unterzeile; dieselben Texte und Knöpfe; kein 5xx. Die Anordnung ist nur lokal belegt (`w157-design-notrufe`). | Nur Oberfläche. Lücke: Die alten Kartenköpfe kommen zurück. Keine Daten. |
| B2 | Telefon „Mein Plan“, Woche und Monat: Entwurfstage heißen „noch nicht veröffentlicht“ statt „frei“ (W160 `65e867f8`, W161 `5b7cb5a6`) | OL, MA | Prüfbetrieb W113: OL gibt den laufenden Monat frei, den nächsten nicht. MA öffnet am Telefon Mein Plan › Woche (eine Woche mit Tagen des nächsten Monats) und › Monat (nächster Monat). | Tage des nicht freigegebenen Monats heißen „noch nicht veröffentlicht“; freigegebene Tage zeigen alles wie bisher. Die Rollentrennung ist nur lokal belegt (`w160-befund-telefon-entwurf`, `w161-befund-telefon-monat`): Beschäftigte sehen keinen Entwurf, Leitung und Betriebsrat sehen den Plan. | Nur Oberfläche. Lücke: Entwurfstage heißen am Telefon wieder „frei“. Dienste des Entwurfs bleiben auch in der alten Version verborgen (Server, WP-23). Keine Daten. |
| W162 | Telefon „Mein Plan“, Liste: kein Absturz bei „Nur frei“ und „Wochenende“; Entwurfstage gelten nicht als frei, außer mit Abwesenheit (W162 `5b5497b2`, Korrektur nach Opus `52732e78`). Der Absturz ist in ALT `5a1dca7b` nachgewiesen; die Behebung kommt mit E-8. | MA | Prüfbetrieb W113, Monate wie in Zeile B2: OL trägt MA im nächsten Monat einen genehmigten Urlaub ein. MA öffnet Mein Plan › Liste und wählt „Nur frei“, danach „Wochenende“. | Die Liste erscheint, freie Tage heißen „frei“. Unter „Nur frei“ steht vom nicht freigegebenen Monat nur der Urlaub, mit seinem Label; unter „Wochenende“ heißen solche Tage „noch nicht veröffentlicht“. Es erscheint keine Fehlerseite. Der Absturz in ALT ist nur lokal belegt (`w162-nur-frei`, gegen einen Auszug von `5a1dca7b`): `TypeError` an `'art'`, in allen Sichten. | Nur Oberfläche. Lücke: Bei „Nur frei“ oder „Wochenende“ zeigt die alte Version wieder die Fehlerseite („Neu laden“). Der Filter wird nicht gespeichert; nach dem Neuladen steht wieder „Woche“. Keine Daten. |
| W164 | Telefon „Mein Plan“, ehrliche Texte (W164, `65bde669`): Tage außerhalb der Beschäftigung heißen in Liste und Monat „nicht beschäftigt“ und zählen bei „Nur frei“ nicht; eine leere Liste mit Entwurf im Zeitraum sagt „Plan für diesen Zeitraum noch nicht veröffentlicht“. | OL, MA | Prüfbetrieb W113, Monate wie in Zeile B2: OL trägt bei einer eigenen Prüfperson (MA) einen Austritt am 15. des nächsten Monats ein. MA öffnet Mein Plan › Monat (nächster Monat), danach › Liste mit „Nur frei“ und mit „Wochenende“. | Im Monat heißen die Tage nach dem Austritt „nicht beschäftigt“; unter „Nur frei“ steht keiner davon, unter „Wochenende“ heißen sie „nicht beschäftigt“; davor wie in Zeile B2; keine Fehlerseite. Der Text der leeren Liste braucht eine Person ohne freien Tag im freigegebenen Teil des Zeitraums und ist nur lokal belegt (`w164-mobil-texte`, drei Sichten). | Nur Oberfläche. Lücke: Tage außerhalb der Beschäftigung heißen am Telefon wieder „frei“ und stehen unter „Nur frei“; die leere Liste sagt wieder „Keine Dienste in den nächsten sechs Wochen“. In ALT `5a1dca7b` stürzen „Nur frei“ und „Wochenende“ ohnehin ab (Zeile W162). Keine Daten. |
| V | Vergleichsskript `pruefung:vergleich` (W158 `edd5eae4`, W159 `72239442`, W160 `57d11c92`), nur Werkzeug | KO | Nur lesend am gebauten Bild: `docker run --rm --entrypoint ls centric-dp:<tag> /app` | Im Bild gibt es keinen Ordner `pruefungen`; das Skript wird also nicht ausgeliefert. Sein Lauf ist nur lokal belegt, gegen einen synthetischen Server (`w158-vergleich-quelltext`, `w160-vergleich-aufbau`); live **nicht** ausführen. | Nichts davon ist im Bild, ein Rückweg entfällt. Lücke: keine im Betrieb. Keine Daten. |

**Einschätzung ALT `5a1dca7b` (ohne Zugriff auf die Produktion).** Ja. Der Absturz hängt an Daten, die in Produktion praktisch
immer vorkommen: Es reicht ein Tag in den nächsten sechs Wochen ohne Dienst und ohne Abwesenheit, also jeder freie Tag einer
Person im Schichtdienst. Bei aktiver Planfreigabe kommen alle Tage nicht freigegebener Monate dazu; WP-23 gibt es schon in
ALT. Ausgelöst wird er aber nur, wenn Beschäftigte am Telefon auf „Liste“ wechseln und „Nur frei“ oder „Wochenende“ wählen.
Voreingestellt sind „Woche“ und „Alle“. Die Folge ist die Fehlerseite der Anwendung mit „Neu laden“; danach steht wieder
„Woche“. Es geht nichts verloren, und es wird nichts geschrieben. Wie oft das live vorkam, lässt sich ohne Zugriff nicht
sagen.

---

## 14. Schalteraktivierung F20 nach E-8 (getrennt vom Deploy)

Stand 05.12.2026, Zweig `w172/f20-schalter`. Grundlage ist die Betreiberentscheidung
[ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md](ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md), F20. Die Vorlage ist
[STEMPEL-SCHALTER-VORLAGE.md](STEMPEL-SCHALTER-VORLAGE.md).

**Bündel:** Das ausgelieferte Bündel ist der Tag `e8-buendel-2026-12-05` (Commit `90c04c40`). Dieser Abschnitt gehört
**nicht** zu E-8 und ändert das Bündel nicht. Bis zur Aktivierung bleibt `CENTRIC_STEMPEL_SEGMENTWEISE` **aus**, so wie es
die Schaltertabelle in §13 festlegt.

**Reihenfolge:** Erst E-8, dann ein erfolgreiches Deployment des Bündels mit Abschnitt 1 bis 9 und der Live-Prüfliste. Erst
danach folgt, als **eigener Schritt** und an einem eigenen Termin, die Schalteraktivierung. Deployment und
Schalteraktivierung werden nie im selben Schritt erledigt.

**Live** läuft nur im synthetischen Prüfbetrieb (W113, erfundene Namen). Es gibt **keine Last gegen Kundenbetriebe**. Die
Lastmessung (`werkzeug/wp48-messung.mjs --stempel`, [TEILPUT-STUFE2.md](TEILPUT-STUFE2.md)) läuft nur lokal oder am
gebauten Bild außerhalb der Produktion.

Prüfliste vor der Aktivierung. Jeder Punkt hat einen lokalen Beleg, der mit dem Schalter an läuft:

| Nr | Prüfpunkt | Lokaler Beleg (Testdatei) | Lücke |
|---|---|---|---|
| P1 | gleichzeitige Stempel | `pruefungen/w138-datenintegritaet-schalter-an.test.js` (R1: 50 Personen gleichzeitig, R3: Stempel parallel zum Leitungs-PUT); `pruefungen/w136-stempel-segmentweise.test.js` (Rennen Stempel gegen PUT); `pruefungen/w172-f20-schalteraktivierung.test.js` (P3: zwei Personen gleichzeitig) | keine |
| P2 | gleichzeitige Abschlüsse | `pruefungen/w172-f20-schalteraktivierung.test.js` (P2: derselbe Monat zweimal → genau einmal 200, einmal 409; zwei Monate parallel; Abschluss gegen Ausstempeln des Nachtdiensts in 4 Rennen, die Prüfsumme stimmt immer); `pruefungen/wp48-7-abschluss-segmentweise.test.js` (Rennen mit dem Abschlussschalter) | geschlossen mit W172 |
| P3 | keine verlorenen bzw. doppelten Ereignisse | `pruefungen/w136-stempel-segmentweise.test.js` (Doppelstempel, Wiederholung derselben Kennung, die Platte ist gleich dem vollen Weg); `pruefungen/w142-stempeln-schalter-an.test.js` (E: kein Überschreiben, Protokoll nur bei gespeichertem Stempel); `pruefungen/w172-f20-schalteraktivierung.test.js` (P3: dasselbe Ereignis zweimal gleichzeitig → genau ein Stempel, Kennung höchstens einmal im Bestand) | geschlossen mit W172 |
| P4 | Abbruchintegrität | `pruefungen/w142-lesefehler-schalter-an.test.js` (4: Abbruch zwischen Kern und Standzeiger, nichts verloren; beschädigte Scherbe bleibt unverändert; Sicherung während des Schreibens konsistent); `pruefungen/w138-datenintegritaet-schalter-an.test.js` (R4: dauerhafter Konflikt → 409, nie ok); `pruefungen/w142-stempeln-schalter-an.test.js` (C, D: 409, nichts gespeichert) | keine |
| P5 | Wiederholbarkeit | `pruefungen/w138-datenintegritaet-schalter-an.test.js` (R5: Konflikt, Wiederholung, 200, genau ein Stempel); `pruefungen/w142-stempeln-schalter-an.test.js` (H); `pruefungen/w172-f20-schalteraktivierung.test.js` (P5: dieselbe Folge in zwei frischen Räumen ergibt dieselbe Platte) | geschlossen mit W172 |
| P6 | Rückweg bei Schalter aus | `pruefungen/w172-f20-schalteraktivierung.test.js` (P6: mit Schalter ein-, ohne Schalter ausgestempelt und im Wechsel ergibt dieselbe Platte wie ganz ohne Schalter; danach liest der volle Weg alles, wieder ein → 200); `pruefungen/w136-stempel-segmentweise.test.js` (nur genau „true“ schaltet ein) | geschlossen mit W172 |

**Ablauf der Aktivierung.** Es gilt STEMPEL-SCHALTER-VORLAGE „Voraussetzungen“ 1 bis 6, in dieser Reihenfolge:
1. Der Volllauf durch KO ist grün, einschließlich `w136-*`, `w138-*`, `w142-*` und `w172-*`.
2. KO legt eine frische Sicherung außer Haus an (SI).
3. BE setzt `CENTRIC_STEMPEL_SEGMENTWEISE` in der `.env` auf genau `true` und erzeugt den Container neu.
4. Live-Probe nur im Prüfbetrieb W113: BE stempelt ein und aus. Erwartet werden 200, die richtigen Protokollzeilen und
   `/gesund` ohne Warnung.
5. KO beobachtet 24 h lang `/gesund`, `/lage` und `429-last`.

**Rückweg:** BE setzt die Zeile auf einen anderen Wert als `true` oder entfernt sie und erzeugt den Container neu. Es müssen
keine Daten zurückgespielt werden. Den Beleg liefert P6.
