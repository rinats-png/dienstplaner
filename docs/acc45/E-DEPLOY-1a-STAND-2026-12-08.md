# E-DEPLOY-1a: Stand und Reihenfolge der Inbetriebnahme (08.12.2026)

Vorbereitet und lokal mit Attrappen geprüft; **nicht installiert**, Workflows nicht auf `main`.
`tor/installieren.sh` ist jetzt die Installation des Ausführer-Modus (AP6); die geparkte Variante B liegt als
`tor/installieren-variante-b.sh` und verweigert `ausfuehren` und `rueckbau`. Vor jeder Ausführung: Erprobung (AP7) und
unabhängiges Review (AP8).

## Bausteine
- Workflows (AP5, nur `workflow_dispatch`, nur `main`): `freigabe.yml` (Umgebung `kandidat`, Geheimnis `TOR_K1`:
  kandidat und abnahme), `ausliefern.yml` (Umgebung `produktion`, `TOR_K2`, Vorgabe `rueckweg=gesperrt`),
  `website.yml` (Umgebung `website`, `TOR_K3`), `tor-pruefsumme.yml` (ohne Geheimnisse, Gegenprobe zu `tor-baum`).
  Je Umgebung zusätzlich die **Secrets** (keine Variablen) `TOR_ZIEL` (`<konto>@<server>`) und `TOR_KNOWN_HOSTS`:
  Die Protokolle sind öffentlich, Variablen werden dort nicht maskiert.
- `produktion` und `website` prüfen zusätzlich im Lauf, dass der Betreiber genehmigt und nicht selbst gestartet hat.
- Der Schlüssel des Entwicklungsrechners bekommt ohne Entscheidung nur `k0` (status).

## H3: Umgebungen (ohne diese Regeln schützen die Workflows nicht)
Die Zeilen `if: github.ref == 'refs/heads/main'` und die Prüfung im Lauf wirken nur in der Fassung der Workflows auf
`main`. Eine geänderte Fassung auf einem Zweig wehrt **allein die Zweigregel der Umgebung** ab.
- Je Umgebung `produktion`, `website`, `kandidat`: „Deployment branches and tags“ = **Selected branches and tags** mit
  genau einer Regel `main` vom Typ **branch**. Nicht „Protected branches“ (schlösse `integration/release-v4` ein).
- „Allow administrators to bypass configured protection rules“ **aus**.
- `produktion` und `website`: Prüfer ist der Betreiber, **Prevent self-review an**. `kandidat`: ohne Prüfer.
- Nach dem Einrichten je Umgebung nachsehen und in H7 negativ testen (Lauf von einem Zweig muss an der Umgebung
  scheitern).

## Restrisiko (vor H4 entscheiden)
H6 beendet den alten Zugang. Es **beweist nicht**, dass er nichts hinterlassen hat. Wer vorher root-gleich war, kann
Dauerhaftes angelegt haben, das weder Tor noch Inventur sicher finden, auch veränderte Systemwerkzeuge, die die
Gegenprobe, die Prüfliste unten und die Schlüsselerzeugung täuschen. Auch die Liste `tor-schluessel` kann vor H6
verfälscht worden sein; dann hängt die Rotation allein am Betreiber. Der Betreiber wählt:
- **Annehmen:** Restrisiko ausdrücklich festhalten, Prüfliste nach H6 abarbeiten (senkt es, beseitigt es nicht).
- **Neu aufsetzen** (einzige vollständige Lösung): Server aus einem frischen Abbild des Anbieters, das Tor einrichten,
  bevor ein Agent je root-gleich war; Daten aus der Sicherung, ohne Programme, Cron-Einträge oder Schlüssel des alten
  Servers zu übernehmen. Kostet Aufwand und eine Unterbrechung.

## Reihenfolge der Betreiberschritte (ersetzt „H5 vor H6“)
1. H0 bis H3; H4: `installieren.sh trocken`, dann `ausfuehren` (root, frischer voller Klon des freigegebenen Commits);
   `tor-baum` mit `tor-pruefsumme.yml` vergleichen, Startbild bestätigen, Inventur lesen.
2. **H4a, nur K1:** `/root/centric-tor-schluessel/k1.b64` nur über Termius ins Secret `TOR_K1` (Umgebung `kandidat`).
   `TOR_K2` und `TOR_K3` noch nicht eintragen. Alle Schlüssel aus H4 sind **vorläufig**: Bis H6 kann der alte,
   root-gleiche Zugang sie lesen.
3. **H5a:** Probelauf nur mit K1 (`freigabe.yml`). `status` meldet hier erwartungsgemäß `zugang=abweichung`.
4. **H6** (vorher „SSH-Härtung“, unten): `installieren.sh alte-zugaenge-entziehen` (trocken, dann mit `--ausfuehren --zweite-sitzung-offen`);
   geht erst nach einer erfolgreichen Abnahme über das Tor.
5. **Prüfliste (unten), neuer Klon, dann Rotation.** Der Klon aus H4 lag bis H6 im Zugriff des alten Zugangs: Er wird nicht mehr
   benutzt. Als root neu anlegen, mit demselben Commit wie in H4 (steht in `/var/lib/centric-tor-rueckbau/angaben`):
   `umask 022; git clone https://github.com/rinats-png/dienstplaner.git /root/centric-tor-klon-h6` und
   `git -C /root/centric-tor-klon-h6 checkout --detach <commit>`. Alle weiteren Aufrufe von `installieren.sh` (auch
   `schluessel-entsorgen`) nur aus diesem Klon. Das Skript prüft den Klon, kann sich aber nicht selbst beglaubigen.
   Dann `installieren.sh schluessel-rotieren --rolle k1 --ausfuehren`, ebenso `k2` und `k3`. Erst danach meldet
   `status` `zugang=ok`; vorher lehnen `ausliefern` und `website` ab. Bei den üblichen Rechten von `/root` gilt das
   erst nach M-2b (unten).
6. **H4a, alle drei:** die neuen `.b64`-Dateien nur über Termius in die Umgebungs-Secrets (`TOR_K1` ersetzen), danach
   `installieren.sh schluessel-entsorgen`.
7. **H5b:** erste Auslieferung mit K2 (`ausliefern.yml`).
8. H7: Negativtests.

Grund: `ausliefern` lehnt fail-closed ab, solange ein anderer Zugang als `tor-ssh` oder ein Betreiberschlüssel
besteht. Der alte Zugang wird nie in die Betreiberliste eingetragen.

## SSH-Härtung (eigener Schritt vor H6)
H6 verlangt für Betriebskonto und root `passwordauthentication no` und `kbdinteractiveauthentication no`, keine anderen
Zugangswege, kein `Match`, kein `Include` außer der üblichen Zeile `Include /etc/ssh/sshd_config.d/*.conf` in
`sshd_config` selbst und bei root nur Betreiberschlüssel. Sonst bricht H6 ab und ändert nichts. Der Installer ändert
sshd nie; die Härtung macht der Betreiber von Hand, nicht zusammen mit H6:
1. Die Anmeldung mit dem Betreiberschlüssel in einer neuen Sitzung prüfen. Ohne sie nichts ändern.
2. Eine **zweite Sitzung** offen halten, bis Punkt 5 bestanden ist; den Zugang über die Konsole des Anbieters
   bereitlegen.
3. Die Werte setzen. sshd nimmt den **ersten** gefundenen Wert: Dateien in `sshd_config.d` (etwa vom Anbieter-Abbild)
   prüfen und dort korrigieren.
4. `sshd -t` muss ohne Meldung durchlaufen. Erst dann neu laden (`systemctl reload ssh`), nicht neu starten.
5. Mit `sshd -T -C user=<konto>,host=localhost,addr=127.0.0.1` nachsehen (ebenso `user=root`) und eine neue Anmeldung
   mit dem Betreiberschlüssel prüfen. Scheitert sie, in der offenen Sitzung zurücknehmen, `sshd -t`, neu laden.

## M-2b: Anmeldung als root sperren statt /root lesbar machen (Betreiberentscheidung)
Das Tor läuft als Betriebskonto und kann `/root/.ssh/authorized_keys` bei `/root` 0700 nicht lesen: `status` meldet
dauerhaft `zugang=abweichung`. Statt `/root` zu öffnen, sperrt der Betreiber die Anmeldung als root über SSH, und das
Tor bindet sich an diese Sperre. Keine neuen Rechte, kein Dienst, `/root` bleibt unverändert.
- **Wirkung:** `PermitRootLogin no` gilt für jede uid 0 und jedes Verfahren; die Schlüssel von root öffnen dann keinen
  SSH-Zugang mehr. `installieren.sh root-anmeldung-binden` prüft als root mit `sshd -T`, ob das gilt, dazu die Prüfungen
  von H6 (kein `Match`, kein fremdes `Include`), keine Startoptionen in `/etc/default/ssh` und keine eigenen Units oder
  Drop-ins von ssh unter `/etc/systemd/system`. Danach steht in `tor.conf` `ZUGANG_DATEIEN` ohne root und `SSHD_STAND`.
- **Prüfung im Tor:** Das Tor rechnet bei jeder Zugangsprüfung `lib/sshd-stand.sh` als Betriebskonto neu. Erfasst
  werden nur Metadaten (Art, Eigentümer, Rechte, Inode, Größe, mtime, ctime) von `sshd_config`, `sshd_config.d`,
  `/etc/default/ssh` und den ssh-Units unter `/etc/systemd/system`. Das geht auch bei Dateien, die nur root lesen darf.
  Jede Änderung ändert ctime oder Inode; ohne root lässt sich ctime nicht zurücksetzen. Abweichung heißt
  `zugang=abweichung`, `ausliefern` und `website` lehnen ab.
- **Grenzen:** Wer root ist, kann das umgehen (Uhr, Dateisystem, anderes sshd-Programm); das gilt für die bisherige
  Prüfung genauso (Restrisiko oben). Ob der laufende sshd die Sperre anwendet, sieht das Tor nicht: Das belegt der
  Betreiber mit einer abgewiesenen Anmeldung (`--root-abgewiesen`). Paketdateien unter `/usr/lib` und Erzeugtes unter
  `/run` sind nicht erfasst (`dpkg --verify` in der Prüfliste). Ersetzt ein Update `sshd_config` oder eine erfasste
  Datei, lehnt das Tor ab, bis root erneut prüft und bindet.
- **Aussperren und Notzugang:** Danach geht root nur noch über das Betriebskonto und `sudo` oder über die Konsole des
  Anbieters (IONOS, VNC/KVM; die Sperre betrifft nur sshd). Vorher belegen: Anmeldung als Betriebskonto mit dem
  Betreiberschlüssel, dort `sudo -v` erfolgreich, Konsole mit bekanntem root-Passwort erreichbar. Fehlt eines davon,
  nicht sperren.
- **Ablauf** (nach H6 und der Rotation, wie die SSH-Härtung oben mit zweiter Sitzung):
  1. Die zweite Sitzung als Betriebskonto mit `sudo` offen halten.
  2. `PermitRootLogin no` setzen. sshd nimmt den ersten gefundenen Wert, also auch `sshd_config.d` prüfen.
  3. `sshd -t`, dann `systemctl reload ssh`.
  4. In einer neuen Sitzung `ssh root@<server>` versuchen: Die Anmeldung muss abgewiesen werden. Dann als
     Betriebskonto anmelden und mit `sudo -v` prüfen.
  5. Als root (über `sudo`) aus dem Klon von H6: `installieren.sh root-anmeldung-binden`, dann mit
     `--ausfuehren --root-abgewiesen`. `status` muss jetzt `zugang=ok` melden.
- **Rücknahme:** `PermitRootLogin` zurücksetzen, neu laden und `tor.conf` aus
  `/var/lib/centric-tor-rueckbau/tor.conf.vor-bindung-*` zurückholen. Danach gilt wieder die Lage vor M-2b.

## Prüfliste nach H6, vor der Rotation (als root)
Jede unerklärte Abweichung: nicht rotieren, keine Secrets eintragen, nicht ausliefern.
- [ ] `dpkg --verify` für die Pakete der benutzten Werkzeuge (`coreutils findutils bash git openssh-client openssh-server
      util-linux`), ersatzweise `debsums -c`
- [ ] `docker ps -a`; je Container Neustartregel, Privilegien und Mounts (`docker inspect`)
- [ ] `crontab -l -u <konto>` für alle Konten; `/etc/crontab`, `/etc/cron*`, `/var/spool/cron`
- [ ] `systemctl list-unit-files --state=enabled`, `systemctl list-timers --all`, neue Dateien unter
      `/etc/systemd/system` und in den Benutzerheimen
- [ ] `/etc/ld.so.preload` (fehlt normalerweise), `/etc/pam.d`
- [ ] `/etc/sudoers`, `/etc/sudoers.d`; Konten mit uid 0, Gruppen `sudo` und `docker`
- [ ] `/etc/ssh/sshd_config` und `/etc/ssh/sshd_config.d`
- [ ] alle `authorized_keys` und `authorized_keys2`, auch bei root
- [ ] setuid- und setgid-Dateien: `find / -xdev -type f -perm /6000` (Zeitstempel sind fälschbar)

Nach der Rotation aller drei Rollen `cat /opt/centric-tor/tor-schluessel` lesen: genau je ein Eintrag `k1`, `k2`, `k3`
ohne `vorlaeufig` mit den Fingerabdrücken, die die Rotation ausgegeben hat; sonst höchstens der erwartete
Entwicklungsschlüssel.

## Maßgebliche Gegenprobe (nach H4 und erneut nach H6, M-1)
Die Ausgaben des Installers und von `tor.sh status` rechnet Code, der selbst geprüft werden soll. Maßgeblich ist
deshalb, was der Betreiber als root **selbst tippt** (nur Systemwerkzeuge), verglichen am Handy mit `tor-baum=` aus
`tor-pruefsumme.yml` zum freigegebenen Commit:

<!-- gegenprobe -->
```sh
cd /opt/centric-tor && find . ! -type f ! -type d
find . -type f ! -path ./tor.conf ! -path ./sperrliste ! -path ./betreiber-schluessel ! -path ./tor-schluessel ! -path ./erlaubte-signierer ! -path ./schluessel-sperre -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum
```

Die erste Zeile darf **nichts** ausgeben (kein Verweis, keine Sonderdatei), die zweite muss den Wert `tor-baum` zeigen.
Danach die nicht erfassten Dateien lesen: `cat tor.conf sperrliste betreiber-schluessel tor-schluessel`. Weicht etwas
ab: nichts freigeben, keine Secrets eintragen.

## Bei H4 und H6
- Die Inventur läuft im Installer mit (nur lesend; Ausgabe nicht ins Repository). Unvollständig heißt Abbruch.
- `tor-baum` mit dem aus dem freigegebenen Commit berechneten Wert vergleichen.
