# E-DEPLOY-1, erste Umsetzungsscheibe: Kern des Freigabetors (07.12.2026, ungeprüft, nicht installiert)

> **Hinweis (Stand 20.12.2026):** Historische Dokumentation zu den Scheiben 1–3 (geparkte Variante B mit `sudo` und Dateieingaben). Der aktuelle Stand des Ausführer-Modus (`E-DEPLOY-1a`), das R0-Verhalten nach dem Start (`vps-deploy.sh`), die Nachhärtungen und die Abgrenzung zur live auf dem Entwicklungsrechner installierten Betrieb-V2-Härtung (`v2-20261218T211515Z`) stehen in [E-DEPLOY-1a-STAND-2026-12-08.md](E-DEPLOY-1a-STAND-2026-12-08.md).

Zweig `edeploy1/freigabetor` (von `w226/autonomes-deploy`). Nur lokal, mit Attrappen geprüft. Kein VPS, kein sudo, keine Schlüssel außerhalb der Tests.

## Umfang
- `tor/tor.sh`: festes Vokabular `status | kandidat | abnahme | ausliefern | rueckweg`, genau ein Argument. Eingaben nur als Dateien mit festem Schema aus dem Eingang (`kandidat.anfrage` + `quelle.tar`, `freigabe.manifest` + `.sig`). Umgebung wird verworfen (`env -i`), Konfiguration mit festen Schlüsseln, Eigentums- und Rechteprüfung aller Tor-Dateien, Sperre, Protokoll aus festen Wörtern und geprüften Hexwerten.
- Sammelfreigabe: kanonisches Manifest mit Nummer, Commit, Quellarchiv-SHA-256, Bild-ID, ausgestellt, gültig bis (höchstens 72 h), Paketliste. Signiert werden genau diese Bytes.
- Prüfer `tor/lib/pruefer-ssh.sh` (`ssh-keygen -Y verify`, fester Prinzipal und Namensraum, Schlüsselsperre `-r` ist Pflicht, Schlüsselart über die Konfiguration, im Betrieb `sk-ssh-ed25519`). Die Schnittstelle (`pruefer_bereit`, `signatur_pruefen`) ist so geschnitten, dass ein WebAuthn-Prüfer sie ersetzen kann.
- Bau und Containerparameter gehören dem Tor: `tor/Dockerfile` (mit `npm ci --ignore-scripts`, vite direkt statt `npm run build`), `tor/Dockerfile.dockerignore` und `tor/compose.yml`. Das Dockerfile und die Compose-Datei aus dem Quellarchiv werden nie benutzt.
- Schaltlogik W226 wiederverwendet: `deploy/autonom/vps-deploy.sh` hat einen Tor-Modus. `CENTRIC_BILD_ID` heißt: kein Bau, nur Benennen und Prüfen. `CENTRIC_TOR_RUECKWEG=1` heißt: Stufe-A-Rückweg ohne Einmal-Sperre. `freigabe-lib.sh` nimmt die Compose-Datei des Tors über `CENTRIC_COMPOSE`.

## Korrekturen am Entwurf E-DEPLOY-1
1. §4 nennt `kandidat <commit> <sha256>` und `ausliefern <nummer>`. Das widerspricht „ohne Parameterfreiheit“. Jetzt gilt: genau ein Wort je sudo-Regel, alles Weitere als Datei mit festem Schema.
2. Das Tor liegt unter `tor/`, nicht unter `deploy/`. Die Release-Prüfung behandelt jedes Dockerfile und jede Compose-Datei unter `deploy/` als Vorlage des Release; das Tor wird aber nie mit dem Release ausgeliefert.
3. Ablauf Stufe C: Kandidat und Abnahme laufen im Tor **vor** der Signatur. Die Signatur bindet die Bild-ID, die das Tor selbst gebaut und abgenommen hat. Ein vom Agenten gebautes Bild ist nicht freigabefähig, auch nicht mit gültiger Signatur.
4. Einmaligkeit und kein Downgrade: Die Nummer muss streng steigen und gilt als verbraucht, bevor umgeschaltet wird, auch wenn der Wechsel scheitert. Ein bereits ausgelieferter Commit oder ein bereits ausgeliefertes Bild wird nie erneut ausgeliefert. Zurück geht es nur über `rueckweg`, und zwar genau auf den vorigen Stand und höchstens einmal.

## Tests
- `pruefungen/edeploy1-freigabetor.test.js` mit 94 Prüfungen, alle grün. Sie decken ab:
  - Aufruf, Umgebung und fail-closed (15 Fälle);
  - Bau und Abnahme;
  - 32 Angriffe, jeder mit gepinntem Ablehnungsgrund;
  - Wiederholung, Schalter-Rückgaben und Rückweg;
  - 11 Mutationsbelege: Je eine Prüfung wird entfernt, dann geht der zugehörige Angriff durch.
- `pruefungen/w226-autonomes-deploy.test.js`: 7 neue Prüfungen für den Tor-Modus, alle 103 grün.
- Release- und Deploy-Prüfungen sind grün. Eine Ausnahme ist lokal: Der `node_modules`-Verweis im Worktree löst eine Meldung aus; ohne Verweis ist die Prüfung grün.

## Offen (vor Opus-Review und Installation)
- Kein echter Bau mit `tor/Dockerfile` erprobt. Ob `--ignore-scripts` den Bau bricht (z. B. bei esbuild), muss ein Lauf mit echtem Docker zeigen.
- `compose.override.yml` liegt weiter in `VERZ` (admin). U6 ist erst geschlossen, wenn das Tor auch die Override-Datei besitzt oder selbst schreibt.
- Zwei Sperrlisten: die des Tors und `FREIGEGEBENE-IMAGES.md` im Schalter. Sie sollten zusammengeführt werden.
- Der Schalter (vps-deploy.sh und seine Hilfsskripte) muss bei der Installation als root-eigene Kopie ins Tor. Ein Installationsskript fehlt noch.
- U5 bleibt bestehen: vite führt `vite.config.js` aus dem Quellcode aus, und die Abhängigkeiten kommen aus der Registry.
- Gegen einen Tausch zwischen Prüfen und Öffnen schützt der geöffnete Deskriptor. Harte Links auf root-Dateien wehrt das nur zusammen mit `fs.protected_hardlinks=1` ab (auf dem VPS prüfen). Ein FIFO im Eingang kann den Lauf blockieren; dann greift die Sperre, und die Wirkung bleibt „nichts geschieht“.
- Das Format der Freigabeseite für WebAuthn (E-DEPLOY-3) ist offen. Das Manifest ist dafür schon kanonisch.

## Scheibe 2: Befunde des unabhängigen Reviews zu a29b4322 (07.12.2026)
1. Ziel des Rückwegs ist die vorletzte Verlaufszeile, also der Stand, der vor der letzten Auslieferung wirklich lief. Beispiel: Nach A, B, Rückweg auf A und C führt der nächste Rückweg auf A.
2. `ausliefern` und `rueckweg` ignorieren ab dem Vermerk `laufend` („begonnen …“) bis zum Eintrag im Verlauf die Signale INT, TERM, HUP und QUIT. Vor jedem Schalten gilt:
   - Steht noch ein Vermerk `laufend`, bricht das Tor ab (fail-closed).
   - Das laufende Bild muss gleich der letzten Verlaufszeile sein.
   - Endet der Schalter unklar (Rückgabe 8 oder unbekannt), bleibt der Vermerk stehen. Er wird nur von Hand entfernt.
3. `tor/werkzeug/freigabe-signieren.sh` läuft auf dem Signiergerät und rechnet `git archive --format=tar <commit> | sha256sum` selbst nach. Weicht der Wert ab, entsteht keine Signatur. Das Quellarchiv des Agenten muss deshalb genau so erzeugt werden.
4. `VERZ` muss root gehören. Das gilt auch für alle Einträge der obersten Ebene außer `data/` und `zustand/`, und diese beiden müssen echte Verzeichnisse sein. `.env` muss root gehören und Modus 600 haben, `compose.override.yml` muss root gehören.
   - **Abweichung vom Vorschlag:** Statt `.env` und Override in ein root-eigenes Verzeichnis zu kopieren, gehört das ganze Betriebsverzeichnis root.
   - Grund: Der Schalter schreibt dort als root weitere Dateien (Protokoll, Override, Rückwegsatz, Einmal-Sperre). Eine Kopie allein hätte diese Pfade nicht geschützt.
   - Bei der Installation ist deshalb `chown root` nötig. Die Inhalte von `data/` und `zustand/` behalten uid 1000.
5. Zum Bau:
   - Der vite-Schritt läuft mit `RUN --network=none`. Es gibt keine `# syntax=`-Zeile.
   - Vor dem Bau prüft `lib/lockfile.py` als nobody: Alle Pakete kommen aus `https://registry.npmjs.org/` und haben eine sha512-Integrität.
   - Abgelehnt werden `link`, `inBundle`, `overrides` sowie git-, http- und file-Angaben. Das echte Lockfile des Repos besteht die Prüfung.
6. Das Tor prüft Eigentum und Rechte rekursiv:
   - Der ganze Baum des Tors (der Schalter muss darin liegen) und alle Vorfahren werden geprüft, ebenso das Sicherungsverzeichnis, die Sicherungskonfiguration, die Freigabeliste, die Werkzeuge und `python3`.
   - Eingaben liest `lib/einlesen.py` mit `O_NOFOLLOW` und `O_NONBLOCK`. Angenommen werden nur reguläre Dateien mit genau einem Link.

Tests: `pruefungen/edeploy1-freigabetor.test.js` hat jetzt 140 Prüfungen, alle grün, darunter je Befund Angriffe und Mutationsbelege. Release- und W226-Prüfungen: 428, alle grün.

Weiter offen:
- Echter Bau und Abnahme mit Docker (unter anderem `--ignore-scripts`/esbuild und die Unterstützung von `RUN --network` im eingebauten Frontend des VPS-Docker).
- Installationsskript.
- Sperrlisten zusammenführen.
- Die erste Auslieferung hat keinen Verlauf. Deshalb findet dabei kein Abgleich mit dem laufenden Bild statt; ein Startvermerk bei der Installation fehlt noch.

## Scheibe 3 (Nachprüfung 225b5d22, „produktiv nein“): Konten, Betriebsverzeichnis, Quittieren, Eingang, Installation

Weiterhin **nicht installiert, nicht produktiv**. Kein ssh, kein sudo, keine Schlüssel außerhalb der Tests.

### 1. Kontoprüfung (Start des Tors und Installation)
`tor.conf`: `AGENT_KONTO`, `SICHERUNG_BENUTZER` (Betriebskonto, admin), `DIENST_UID` (1000), `KONTEN_PASSWD`/`KONTEN_GROUP`
(Vorgabe `/etc/passwd`, `/etc/group`; root-eigen geprüft). Bei jedem Aufruf fail-closed (`FEHLER konten`): Agent existiert genau
einmal, ist nicht root und nicht das Betriebskonto, uid ≠ 0, ≠ Dienst-uid, ≠ uid des Betriebskontos, eindeutige uid, Primärgruppe ≠ 0,
in keiner der Gruppen root, sudo, wheel, admin, adm, docker, lxd, disk, shadow, Betriebskonto, und nicht in der Gruppe des
Betriebsverzeichnisses. `installieren.sh` prüft dasselbe über `getent`/`id`. Hinweis: Die
tragende Grenze ist Agent ≠ admin.

### 2. Betriebsverzeichnis root-eigen, Gruppe admin — je Skript vorher/nachher
Zielrechte: `VERZ` root:admin 0750; Einträge root:admin ohne Schreibrecht für Gruppe/andere; `.env` 0640; `compose.override.yml`
0640/0644; einzig `betrieb-protokoll.log` root:admin 0660 (reguläre Datei, ein Link — sonst `FEHLER verz`); `data/`, `zustand/` uid 1000.

| Skript | vorher (VERZ admin-eigen) | nachher (VERZ root:admin 0750) | Lösung |
|---|---|---|---|
| Sicherung `sicherung-ausser-haus.sh` (Cron admin 02:30) | liest `.env` (admin 600) für den Pfeffer, liest `data/`, schreibt tar.gpg/restic | `gemeinsam.sh` verlangt Eigentum + 0600 der Pfeffer-Datei ⇒ mit root-eigener `.env` bräche sie | Pfeffer in `~admin/.config/centric-sicherung/pfeffer.env` (admin 0600, nur `CENTRIC_PFEFFER`); `CENTRIC_ENV_DATEI` zeigt darauf; `data/` über Gruppen-Durchgang lesbar. **Eine** Konfiguration bleibt (`~admin/.config/centric-sicherung/env`), Cron bleibt bei admin. |
| Sicherung im Schalter (vps-deploy.sh, als root) | root rief Sicherung/Probe mit admins Konfiguration auf, `sed -i` darauf | root folgte Pfaden in admins Heim | `CENTRIC_SICHERUNG_BENUTZER=admin`: Sicherung, Probe, Vorprüfung und Umstellung `CENTRIC_PROD_IMAGE` laufen per `runuser -u admin -- env -i …` (Tests + Mutant in `w226-autonomes-deploy.test.js`). Tor liest die Konfiguration nie. |
| Rückwegsätze `*.vor-*.tar.gpg` / `RUECKWEG_VERZ`-Aufräumen | admin räumte auf | Sätze root-eigen, admin kann nicht löschen | `RUECKWEG_*` in der Sicherungskonfiguration aus; Aufräumen durch den Betreiber per sudo (Folgescheibe: Tor-Aktion). Lesen der tar.gpg für die Probe unverändert (admin-eigene Archive). |
| Wiederherstellungsprobe (monatlich, admin) | liest Archiv + Konfiguration | unverändert | — |
| `abschalten.sh` (**Notweg**) | admin: `docker compose stop`, Protokoll | compose liest `compose.yml` (0644), Override/.env über Gruppe (0640) ⇒ geht; Protokoll über `betrieb-protokoll.log` 0660 ⇒ geht; Rückfall `docker stop` bleibt | Gruppenrechte + eine gruppenschreibbare Protokolldatei. Notweg ohne Tor und ohne sudo. |
| `ruecksprung.sh` | admin schreibt `.env`, `compose up` | `.env` root-eigen ⇒ als admin nicht mehr | nur Betreiber per `sudo` (Notweg); danach `tor.sh quittieren`. Regulär: `tor.sh rueckweg`. |
| `deploy.sh` | admin schreibt `.env`, `.deploy.lock`, `deploy-sicherungen/` | als admin nicht mehr | nur Betreiber per `sudo` (durch das Tor abgelöst); danach `tor.sh quittieren`. |
| `inventur.sh`, `inventur-lesen.sh`, `inventur-konsole.sh`, `inventur-install.sh` | lesen Schlüsselnamen aus `.env`, `stat` | Lesen über Gruppe (0640) ⇒ geht | — |
| `inventur-sammler.sh` (Timer als root) | wechselt auf den Eigentümer von VERZ; root ⇒ Abbruch 5 | bräche (Eigentümer root) | gehört VERZ root, wechselt der Sammler auf die **Gruppe** (admin), nie root; Prüfsumme in `VPS-ZUGANG-EINRICHTUNG.md` nachgezogen. |
| `auslastung-messen.sh` | `du` auf `data/`, `zustand/` | Durchgang über Gruppe ⇒ geht (optional `sudo -n` wie bisher) | — |

### 3. Quittierverfahren (stehender `laufend`-Vermerk oder Bildabweichung)
Nur der Betreiber als root; `quittieren` steht **nicht** in der sudo-Regel des Agenten (Test).
1. `sudo /opt/centric-tor/tor.sh status` → `unterbrochen=ja` oder `FEHLER stand`.
2. Lage klären: `docker inspect centric-dp-web`, `/var/lib/centric-tor/laufend`, `/var/lib/centric-tor/logs/`. Den Dienst bewusst in
   den gewollten Zustand bringen (laufen lassen, `abschalten.sh`, oder Notweg `sudo ruecksprung.sh`).
3. `sudo /opt/centric-tor/tor.sh quittieren` vermerkt den **tatsächlich laufenden** Stand als `quittiert 0 C Q B ZEIT` (Labels des
   Tors; Fremdbild ⇒ Nullen, `torbild=nein`) und legt den Vermerk nach `logs/<ZEIT>-laufend-quittiert`. Nichts zu quittieren ⇒
   `ABGELEHNT nichts-zu-quittieren`; kein Dienst ⇒ `ABGELEHNT kein-dienst`.
4. Danach gelten Abgleich, Auslieferung und Rückweg wieder. **Rückweg nie dauerhaft gesperrt:** nach `quittiert` ist ein Rückweg
   erlaubt; Ziel ist die nächste frühere Zeile mit anderem Bild (Fremdbilder ausgenommen). `abschalten.sh` bleibt jederzeit ohne Tor nutzbar.

### 4. Eingang und Signierwerkzeug
Eingang gehört genau dem Agenten (uid aus der Kontodatenbank), 0700, kein Verweis, Vorfahren vertraut — sonst `FEHLER eingang`.
`freigabe-signieren.sh <repo> <manifest> <schlüssel> <zweig>`: nur `main` oder `integration/release-v4`; der Commit muss Vorfahr von
`refs/remotes/origin/<zweig>` im eigenen Klon sein (`git merge-base --is-ancestor`, vorher `git fetch`), sonst keine Signatur.

### 5. `tor/installieren.sh` — Entwurf, nicht ausgeführt
`trocken` (Vorgabe, nur lesen, alle Prüfungen, Plan), `ausfuehren` (nur root; Journal `/var/lib/centric-tor-rueckbau` mit Eigentümer,
Rechten, Dateiinhalten und crontab **vor** jeder Änderung; Fehler oder gescheiterte Selbstprüfung ⇒ sofortiger Rückbau, Exit 4),
`rueckbau-trocken`/`rueckbau` (aus dem Journal; Zustand des Tors wird beiseitegelegt, nie gelöscht; unvollständig ⇒ Exit 8).
sudo-Regel nur nach `visudo -c`. Getestet nur Trockenlauf und Verweigerungen; Ausführung erst nach Opus-Review in der Betreibersitzung.

### Tests
`edeploy1-freigabetor.test.js` 187, `w226-autonomes-deploy.test.js` 107, Inventur 99 (inkl. Prüfsummen-Pin) — grün, `--maxWorkers=1`.
Je Punkt Angriffe und Mutationsbelege (Gruppen-/uid-Prüfung, Protokoll-Linkzählung, Quittungsformat und -regel, Eingangsrechte,
Vorfahrprüfung, Kontowechsel im Schalter).

### Offen
- Opus-Review der Scheibe 3; Installation nur nach Freigabe, Sicherung vorher, in der Betreibersitzung.
- Rückwegsätze aufräumen als Tor-Aktion (statt Betreiber-sudo); `compose.override.yml`-Rechte nach dem Schreiben durch den Schalter festlegen.
- `installieren.sh` kopiert `deploy/sicherung/` nach `/opt/centric-tor/sicherung` und biegt die Cron-Pfade darauf um; vor Ausführung mit der realen crontab abgleichen.

### Nachprüfung c8f289c5 (Restbefunde)
- A: Rückwegziel überspringt Bilder, die ein späterer Rückweg verlassen hat (A, B, Rückweg→A, Abbruch, quittiert A ⇒ `kein-voriger`, nie B).
- B: `installieren.sh` liest, sichert, schreibt und löscht im Heim des Betreibers nur über `als_betreiber` (runuser), auch im Rückbau.
- C: `als_sicherung` startet per `setsid -w`, schließt die Deskriptoren 3–9 (Sperre 9, Ausgabe 7/8), stdin `/dev/null`, Ausgabe über eine Pipe.
