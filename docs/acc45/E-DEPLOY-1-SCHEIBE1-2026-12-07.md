# E-DEPLOY-1, erste Umsetzungsscheibe: Kern des Freigabetors (07.12.2026, ungeprüft, nicht installiert)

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
