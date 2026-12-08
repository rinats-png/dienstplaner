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
   `status` `zugang=ok`; vorher lehnen `ausliefern` und `website` ab.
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
