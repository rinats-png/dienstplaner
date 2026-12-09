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

## Vorbedingung
Die Einrichtung setzt voraus, dass vor H6 nur bekannte Zugänge bestanden. Ob ein früherer Zugang etwas hinterlassen
hat, kann das Tor nicht feststellen; dafür arbeitet der Betreiber nach H6 die Prüfliste unten ab. Die Bewertung
und die Alternative (Neuaufsetzen) stehen in der vertraulichen Betreiberunterlage.

## Harte Voraussetzung vor jedem Entzug (Prüfschritt mit Abbruch)
Bestehende Administratorzugänge und -berechtigungen werden erst entzogen, **nachdem** die eingeschränkten Ersatzwege und der
unabhängige Notzugang erfolgreich geprüft sind. Das betrifft den alten Zugang der Entwicklung (H6), die Anmeldung als root über
SSH (M-2b) und den Betreibertoken der Entwicklung auf ihrem Rechner. Vorher gilt keiner dieser Schritte als ausführbar.
- [ ] **Notzugang tatsächlich benutzt** (H0): Anmeldung als root an der Konsole des Anbieters; Termius als Betriebskonto mit
      Betreiberschlüssel und `sudo -v`; ein dritter Betreiberschlüssel, der nicht auf dem Entwicklungsrechner liegt, ist
      auffindbar. Ein nur bekanntes Passwort oder ein nur vorhandener Schlüssel genügt nicht.
- [ ] **Ersatzweg der Auslieferung** (H5a): Kandidat und Abnahme über das Tor mit K1 sind gelungen. Das belegt das Tor selbst;
      `alte-zugaenge-entziehen` bricht sonst ab. **Zusätzlich** am GitHub-Lauf von `freigabe.yml` (Kandidat und Abnahme): grün,
      Zusammenfassung „Kandidat abgenommen“ mit `commit=` und `bild=` des freigegebenen Stands. Der Installer sieht nur das
      Protokoll des Servers; der Lauf auf GitHub belegt, dass der Weg über die Umgebung `kandidat` und den Schlüssel K1 funktioniert.
- [ ] **Ersatzwege der Entwicklung**: `status` mit k0 vom Entwicklungsrechner gelingt; dort ist nur noch das eingeschränkte
      Konto angemeldet und kann pushen, einen Pull Request öffnen und einen Workflow starten.
Erst danach: alter Zugang (`alte-zugaenge-entziehen --ausfuehren --zweite-sitzung-offen --notzugang-geprueft`), Widerruf des
Betreibertokens, Sperre der root-Anmeldung (`root-anmeldung-binden --ausfuehren --root-abgewiesen --notzugang-geprueft`).
`--notzugang-geprueft` ist die ausdrückliche Erklärung des Betreibers, dass der erste und der dritte Punkt erfüllt sind; ohne
sie bricht der Installer mit Rückgabe 2 ab und ändert nichts. **Fehlt ein Punkt: abbrechen, nichts entziehen, melden.**

## Rückweg und Daten (ED-7 A)
Der automatische Rückweg von `vps-deploy.sh` setzt nur das Bild zurück, nie `data/` oder `zustand/`. Er ist nur sicher, wenn das
alte Bild mit den Daten umgehen kann, die das neue schon angefasst haben könnte. Deshalb:
- Die Auslieferung weist das selbst aus: Datei `deploy/rueckweg-datenstand` im ausgelieferten Commit (fünf Zeilen, Format und
  Hilfsprogramm `deploy/rueckweg-daten.py`): erklärte Basis (`gegenueber=`, die laufende Revision), `datenumstellung=keine|ja`,
  `rueckweg-datenvertraeglich=ja|nein`, Nachweis (Pfad im Baum). Erzeugen: `python3 -I -S deploy/rueckweg-daten.py schreiben …`.
- Der Server prüft das beim Ausliefern selbst, aus dem durch Prüfsumme bestätigten Quellarchiv, nicht aus einer Eingabe des
  Workflows. Bei `datenumstellung=keine` genügt die Behauptung nicht: Der Schalter vergleicht im Spiegel des Tors die Pfade
  `server.mjs`, `server`, `src`, `package.json` und `package-lock.json` zwischen der laufenden Revision und dem Commit
  (`git diff --quiet`). Gibt es einen Unterschied oder lässt sich der Vergleich nicht durchführen, gibt es keinen automatischen
  Rückweg (Gründe `inhalt-abweichend`, `inhalt-nicht-pruefbar`). Eine Änderung dieser Pfade muss als `datenumstellung=ja`
  erklärt werden. **Fail-closed:** Fehlt die Datei oder weicht sie in einem Byte von der Form ab, widerspricht sie sich, nennt sie eine
  andere laufende Revision als die tatsächlich laufende, liegt der Nachweis nicht im Baum oder ist der Rückweg als nicht
  verträglich erklärt, gibt es **keinen automatischen Rückweg**.
- Scheitert dann der Wechsel nach dem Start des neuen Bilds, bleibt der Dienst, wie er ist: nichts wird zurückgesetzt, gestoppt
  oder gelöscht, `data/` und `zustand/` bleiben unberührt, der Rückwegsatz `.vor-<ST>` liegt bereit. Das Protokoll sagt „DIENST
  GESTÖRT, KEIN automatischer Rückweg“, der Schalter endet mit 7, das Tor antwortet `FEHLER dienst-gestoert`, der Vermerk
  „unterbrochen“ bleibt stehen, und das Tor schaltet nichts mehr, bis der Betreiber entschieden und quittiert hat. Es gibt
  keinen Weg, der Daten zurückspielt oder löscht.
- Vor dem Start des neuen Bilds (Abbruch in der Vorprüfung, den Proben auf Kopien oder beim Anhalten) ist der alte Stand
  unverändert oder wird unverändert wieder gestartet; das ist unabhängig von der Erklärung.
- Die Auslieferung selbst bleibt auch ohne Erklärung möglich (nur ohne Automatik). Die Zusammenfassungen von `freigabe.yml` und
  `ausliefern.yml` zeigen eine Vorschau (`RUECKWEG-ERKLAERUNG …`) zur Freigabe; maßgeblich ist die Prüfung des Servers.
  Den Vermerk `rueckweg=erlaubt` für einen ausgelieferten Stand nimmt das Tor nur an, wenn der Schalter die Automatik
  tatsächlich bejaht hat (`ja` in der Ergebnisdatei); sonst wird `gesperrt` vermerkt und gemeldet, und weg von diesem Stand
  führt nur der Betreiber.
  Der Rückweg des Tors (Stufe A, `rueckweg`) hat keine Erklärung: Scheitert er, bleibt der Dienst ebenfalls, wie er ist.
- Für die erste Auslieferung über das Tor trägt dieser Stand die Erklärung selbst (siehe unten).

### Datenstand der ersten Auslieferung
Gegenüber dem bis dahin ausgelieferten Stand `b698166bc6e776e4c8c4a489087b3453c57eb01a` ändert der Pull Request des Tors nur
Pfade außerhalb des Anwendungsbilds: `tor/`, `deploy/autonom/`, `deploy/rueckweg-*`, `.github/`, `pruefungen/` und `docs/`
(sowie die Einzeldateien `deploy/freigabe-lib.sh` und `deploy/inventur-sammler.sh`). `server.mjs`, `server/`, `src/`,
`package.json` und `package-lock.json` sind unverändert; es gibt keine Datenumstellung. Nachprüfbar mit
`git diff --stat b698166bc6e776e4c8c4a489087b3453c57eb01a <C> -- server.mjs server src package.json package-lock.json` (ohne Ausgabe).
Die Erklärung `deploy/rueckweg-datenstand` verweist auf diesen Abschnitt und gilt nur, solange genau diese Revision läuft.

## Einstellungen und Reihenfolge der Zugangsdaten (neutral)
Vor der ersten Auslieferung über das Tor müssen diese Einstellungen belegt sein; fehlt eine, wird nicht ausgeliefert:
- Regelwerk für `main`: Prüfung durch die Code-Inhaber verpflichtend, veraltete Zustimmungen bei neuen Änderungen verwerfen,
  Zustimmung zum letzten Stand verlangen, keine Ausnahmeliste für Umgehung.
- Umgebungen `kandidat`, `produktion` und `website` nur für `main` (Zweigregel) und, wo vorgesehen, mit Prüfer ohne Selbstfreigabe;
  die Zweigregeln der Umgebungen sind vor der ersten Auslieferung negativ geprüft (ein Lauf von einem anderen Zweig scheitert).
- Die Schlüssel `TOR_K2` und `TOR_K3` werden erst eingetragen, nachdem das Zugangstoken der Entwicklung mit
  Verwaltungsrechten widerrufen und belegt ist, dass die Entwicklung nur noch mit dem eingeschränkten Konto arbeitet.
- Pull Requests der Entwicklung kommen ausschließlich vom eingeschränkten Konto.

## Pull Requests und Code-Inhaber (ED-4 A, ED-3 B)
- Zuerst der Nachzug-Pull-Request: Zweig `edeploy1a/nachzug`, Kopf genau der ausgelieferte Stand; der Unterschied zu diesem
  Stand ist leer, die Pflicht-Checks müssen grün sein. **Zusammenführen nur mit „Create a merge commit“**: Bei „Squash“ und
  „Rebase“ entstünden neue Commits, die den laufenden Stand nicht als Vorfahren enthalten; das Tor liefert nur Nachfahren aus.
- Danach der Pull Request des Tors: Zweig `edeploy1a/tor-pr`, aufgesetzt auf den Nachzug-Kopf; er enthält nur `tor/`, die Workflows
  des Tors, `deploy/autonom/`, Prüfungen, Dokumentation und die Code-Inhaber-Datei.
- `.github/CODEOWNERS` verlangt mit `*` für jede Änderung an `main` die Freigabe des Betreibers (zusätzlich einzeln `/tor/`, `/.github/`,
  `/deploy/`, `/Dockerfile`, Release-Pfade). Wirksam ist das nur dort, wo ein Ruleset Code-Owner-Review verlangt (`main`,
  `integration/release-v4`). Die Entwicklungs- und Integrationslinie `acc45/steuerung-archiv` hat weder Ruleset noch Zweigschutz;
  die Entwicklung dort bleibt unverändert möglich.

## Reihenfolge der Betreiberschritte (ersetzt „H5 vor H6“)
1. H0 bis H3; H4: `installieren.sh trocken`, dann `ausfuehren` (root, frischer voller Klon des freigegebenen Commits);
   `tor-baum` mit `tor-pruefsumme.yml` vergleichen, Startbild bestätigen, Inventur lesen.
2. **H4a, nur K1:** `/root/centric-tor-schluessel/k1.b64` nur über Termius ins Secret `TOR_K1` (Umgebung `kandidat`).
   `TOR_K2` und `TOR_K3` noch nicht eintragen. Alle Schlüssel aus H4 sind **vorläufig** und werden nach H6
   ersetzt.
3. **H5a:** Probelauf nur mit K1 (`freigabe.yml`). `status` meldet hier erwartungsgemäß `zugang=abweichung`.
4. **H6** (vorher „SSH-Härtung“, unten): `installieren.sh alte-zugaenge-entziehen` (trocken, dann mit `--ausfuehren --zweite-sitzung-offen --notzugang-geprueft`);
   geht erst nach einer erfolgreichen Abnahme über das Tor und nach der harten Voraussetzung (oben; Notzugang und Ersatzwege geprüft, sonst Abbruch).
5. **Prüfliste (unten), neuer Klon, dann Rotation.** Der Klon aus H4 wird nach H6 nicht mehr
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
  von H6 (kein `Match`, kein fremdes `Include`), `/etc/default/ssh` mit der leeren Zeile `SSHD_OPTS=` (Pflicht; als
  Umgebungsdatei hat sie Vorrang vor `Environment=` aus Units), keine eigenen Units oder Drop-ins von ssh unter `/etc/systemd/system` und keine
  übergreifenden Drop-ins (`/etc/systemd/system/service.d`, `socket.d`, `/etc/systemd/system.control`). Welche Unit-Dateien,
  Startzeile und Umgebungsdateien systemd tatsächlich verwendet, prüft das Skript **nicht**: Das liest der Betreiber
  mit `systemctl show` (Prüfliste). Er verlangt
  außerdem den Vermerk von H6 und rotierte Schlüssel `k1` bis `k3`. Danach steht in `tor.conf` `ZUGANG_DATEIEN` ohne root und `SSHD_STAND`.
- **Prüfung im Tor:** Das Tor rechnet bei jeder Zugangsprüfung `lib/sshd-stand.sh` als Betriebskonto neu. Erfasst
  werden nur Metadaten (Art, Eigentümer, Rechte, Inode, Größe, mtime, ctime) von `sshd_config`, `sshd_config.d`,
  `/etc/default/ssh`, den ssh-Units unter `/etc/systemd/system` und den übergreifenden Drop-ins. Das geht auch bei Dateien, die nur root lesen darf.
  Jede Änderung ändert ctime oder Inode; ohne root lässt sich ctime nicht zurücksetzen. Abweichung heißt
  `zugang=abweichung`, `ausliefern` und `website` lehnen ab.
- **Grenzen:** Die Bindung erkennt Änderungen an den erfassten Orten der sshd-Konfiguration; sie ersetzt keine Prüfung
  des Systems durch root (Prüfliste). Einzelheiten: vertrauliche Unterlage.
- **Erwartbare Abweichung:** Ersetzt ein Update oder cloud-init (etwa nach einem Instanzwechsel `50-cloud-init.conf`)
  eine erfasste Datei, oder ändert sich nach einem Neustart die Gerätenummer (LVM, device-mapper, Plattenwechsel beim
  Anbieter), lehnt das Tor ab, bis root erneut prüft und bindet.
- **Aussperren und Notzugang:** Danach geht root nur noch über das Betriebskonto und `sudo` oder über die Konsole des
  Anbieters (die Sperre betrifft nur sshd), und `authorized_keys` des Betriebskontos ist der einzige
  SSH-Weg. Vorher belegen: Anmeldung als Betriebskonto mit dem Betreiberschlüssel, dort `sudo -v` erfolgreich, und
  **an der Konsole einmal tatsächlich als root angemeldet** (ein nur bekanntes Passwort genügt nicht). Fehlt eines
  davon, nicht sperren.
- **Ablauf** (erst nach H6 und der Rotation aller drei Rollen; vorher `PermitRootLogin` nicht ändern. Wie die
  SSH-Härtung oben mit zweiter Sitzung):
  1. Die zweite Sitzung als Betriebskonto mit `sudo` offen halten.
  2. Positivkontrolle, unmittelbar vor der Änderung: `ssh root@<server> true` mit demselben Rechner und demselben
     Schlüssel muss **gelingen**. Sonst beweist die spätere Abweisung nichts (falscher Schlüssel, Port, Netz, fail2ban).
  3. `PermitRootLogin no` setzen. sshd nimmt den ersten gefundenen Wert, also auch `sshd_config.d` prüfen.
  4. Die Zeit notieren, `sshd -t`, dann `systemctl reload ssh`.
  5. `ssh root@<server> true` erneut: Die Anmeldung muss abgewiesen werden, und `journalctl -u ssh --since "<Zeit>"`
     muss `ROOT LOGIN REFUSED` zeigen. Ohne diese Zeile nicht binden.
     `--root-abgewiesen` ist eine Selbsterklärung des Betreibers; das Skript prüft das Journal nicht. Dann als Betriebskonto anmelden und mit
     `sudo -v` prüfen.
  6. Als root (über `sudo`) aus dem Klon von H6: `installieren.sh root-anmeldung-binden`, dann mit
     `--ausfuehren --root-abgewiesen --notzugang-geprueft`. `status` muss jetzt `zugang=ok` melden.
- **Option, nicht verlangt: `AllowUsers <konto>`.** Beschränkt die Anmeldung über SSH zusätzlich auf das
  Betriebskonto; die Zeile liegt in den erfassten Dateien. Der Installer prüft den Wert nicht. Einführung nur wie die
  SSH-Härtung (zweite Sitzung, `sshd -t`, Neuladen, neue Anmeldung), danach neu binden.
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
- [ ] `systemctl show ssh.service ssh.socket -p FragmentPath -p DropInPaths -p ExecStart -p EnvironmentFiles`: nur
      Dateien aus den Paketen der Distribution, als Umgebungsdatei nur `/etc/default/ssh`
- [ ] `ss -tlnp`: genau ein SSH-Listener (`sshd`, bei Socket-Aktivierung `systemd` für `ssh.socket`), das Programm ist
      `/usr/sbin/sshd`; keine zweite Instanz, auch nicht in einem Container mit Host-Netz
- [ ] alle `authorized_keys` und `authorized_keys2`, auch bei root
- [ ] setuid- und setgid-Dateien: `find / -xdev -type f -perm /6000` (nicht allein nach Zeitstempeln beurteilen)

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
