# Lokaler Gesamtlauf in zwei Schritten

Werkzeug: `werkzeug/gesamtlauf-lokal.mjs` (Node, keine weitere Abhängigkeit). Prüfung des Werkzeugs selbst:
`npm run pruefung:gesamtlauf-lokal` (`pruefungen/gesamtlauf-lokal.test.js`, mit Attrappen, ohne Vollauf).

**Einordnung vorweg:** Das Werkzeug liefert ein **LOKALES Gesamtergebnis** auf einem Rechner. Die GitHub-CI ist damit **nicht
gelaufen und nicht Gegenstand** des Ergebnisses. Das Blatt nennt sich nie CI-Ergebnis, und ein grünes lokales Ergebnis darf nicht
als „CI grün“ berichtet werden.

## Aufruf

```
flock -x /tmp/stabil-messung.lock node werkzeug/gesamtlauf-lokal.mjs --repo . --ausgabe blatt.md --logs logs/
```

| Option | Wirkung |
|---|---|
| `--repo <Ordner>` | Arbeitsbaum, der geprüft wird (Vorgabe: dieses Repository). Er muss sauber sein, sonst gilt das Ergebnis als nicht nachgewiesen. |
| `--ausgabe <Datei>` | Ausweisblatt (Markdown) in die Datei statt nach stdout. |
| `--logs <Ordner>` | Rohausgaben je Teilschritt (ein Log je Schritt) ablegen; das Blatt nennt nur Prüfsummen. |
| `--nur-vitest-und-tor` | nur die Schritte 1 und 2; die übrigen npm-Schritte (unten) entfallen. Das Blatt kennzeichnet den Teilumfang. |
| `--schritt-vitest-nur <Datei>` | Kurzprobe: Schritt 1 läuft nur über die genannte(n) Datei(en) (wiederholbar), Schritt 2 läuft vollständig. Erprobt den echten Ablauf beider Schritte an einer kleinen Menge; **kein Gesamtergebnis**. Eine `edeploy1*`-Datei wird abgelehnt. |

Exitcodes: `0` beide Vitest-Schritte grün (und ohne `--nur-vitest-und-tor` alle übrigen Schritte), Mengen stimmen, Stand sauber ·
`1` sonst (rot, Mengenabweichung, nicht nachgewiesen) · `2` Voraussetzung fehlt (Skript, `node_modules`, Git, ein Teilschritt meldete
97/126/127), nichts nachgewiesen · `3` nur Kurzprobe grün, nie als Gesamtergebnis zu verwenden · `64` Aufruffehler.

Mit mehreren gleichzeitigen Arbeitern gilt die Messsperre: Gesamtlauf exklusiv (`flock -x /tmp/stabil-messung.lock …`).
Der Vollauf dauert nach bisherigen Messungen rund 10 Minuten für Schritt 1, rund 2 Minuten für Schritt 2 und weitere Minuten für
die übrigen Schritte.

## Was das Werkzeug tut

1. **Schritt 1:** Vitest über alle Testdateien **außer** `pruefungen/edeploy1*.test.js`, ausschließlich in `werkzeug/isoliert.sh`
   (`vitest run --exclude 'pruefungen/edeploy1*.test.js'`).
2. **Schritt 2:** genau die Dateien, die `werkzeug/tor-pruefungen.sh` nennt (heute sieben `edeploy1*`-Dateien),
   ausschließlich über dieses Skript.
3. **Weitere Schritte:** die npm-Schritte der CI-Liste (`.github/workflows/pruefung.yml`, Jobs `pruefen-a`, `-b`, `-c`), soweit sie keine
   reinen Vitest-Läufe sind (diese deckt Schritt 1 ab), jeweils in `werkzeug/isoliert.sh`. Serverbasierte Prüfskripte laufen wie
   bisher über `pruefungen/serverlauf.mjs` mit frischem Server auf Loopback und Wegwerfablage.
4. **Ausweisblatt** (Markdown) mit getrennten Zahlen beider Schritte.

Die Befehlszeilen der Teilschritte beginnen immer mit `timeout -k 30 1500` und danach `werkzeug/isoliert.sh --zeit 1450 -- …`
beziehungsweise `werkzeug/tor-pruefungen.sh`; das Werkzeug ruft Vitest nie selbst und ohne Abschottung auf, startet keinen
eigenen Namensraum und keine Shell. Die Prüfung `pruefungen/gesamtlauf-lokal.test.js` hält das als Zeichenkettenvergleich fest.

### Automatische Prüfungen (jede Abweichung ist rot)

- **Mengen vor dem Lauf:** Schritt 1 = alle Testdateien ohne `pruefungen/edeploy1*.test.js`; Schritt 2 = feste Liste in
  `tor-pruefungen.sh`. Die Vereinigung muss genau alle Testdateien sein, die Schnittmenge leer. Rot sind: eine **neue**
  `edeploy1*`-Datei, die nicht in der Tor-Liste steht (sie liefe in keinem Schritt); eine Datei in beiden Schritten; eine Tor-Liste mit
  nicht vorhandenen oder doppelten Dateien. Bei Abweichung läuft nichts, das Blatt nennt die Dateien.
- **Tatsächlich ausgeführte Dateien:** Die Dateizeilen der Vitest-Ausgabe beider Schritte müssen genau die erwarteten Mengen
  sein; die Summe der Tests je Datei muss die Gesamtzahl der Zusammenfassung ergeben.
- **Schritt 2:** mindestens `MINDEST_TESTS_SCHRITT2` (793) erfolgreiche Tests, 0 rot, 0 übersprungen, 0 offen, Schlusszeile von
  `tor-pruefungen.sh` vorhanden und widerspruchsfrei zur Vitest-Zusammenfassung.
- **Beide Schritte müssen erfolgreich sein**, sonst lautet das Ergebnis „NICHT BESTANDEN“ (auch wenn der andere Schritt grün ist).
- **Stand:** Das Blatt führt Commit (`git rev-parse HEAD`), Baum-Hash (`HEAD^{tree}`), Zweig, Node-Version, Datum und Dateizahlen.
  Ist der Arbeitsbaum vor oder nach dem Lauf unsauber (verfolgte oder unverfolgte Dateien) oder ändert sich HEAD während des Laufs, lautet das
  Ergebnis „NICHT NACHGEWIESEN“ (Exitcode 1), auch bei lauter grünen Schritten.

### Mindestzahl 793: Begründung und Nachführung

793 ist die Zahl der Tests der sieben Tor-Dateien im letzten vollständig grünen, geprüften Lauf (793 von 793, nichts übersprungen).
Die Konstante verhindert, dass eine Datei unbemerkt kaum noch Tests ausführt (leere Suite, alles übersprungen) und trotzdem „grün“ meldet.
Nachführung: Die Konstante wird auf die Zahl des letzten vollständig grünen, geprüften Laufs **angehoben**, sobald Tests der Tor-Dateien
dazukommen (das Blatt weist darauf hin). Eine **Senkung** ist eine Abschwächung der Prüfung und braucht eine dokumentierte Entscheidung,
keine stille Änderung.

### Ergebnisse

`BESTANDEN` · `BESTANDEN (nur Vitest und Tor; …)` · `NICHT BESTANDEN` (auch bei roter Mengenprüfung) · `NICHT NACHGEWIESEN` ·
`NICHT AUSGEFÜHRT (Voraussetzung fehlt)` · `KURZPROBE GRÜN (kein Gesamtergebnis …)`.

### Verhältnis zu `werkzeug/gesamtlauf-ausweisen.mjs`

`gesamtlauf-ausweisen.mjs` wertet das Protokoll eines **einzigen** Vitest-Gesamtlaufs in `isoliert.sh` aus, ordnet dessen
Fehlschläge als bekannte Isolierungsfälle oder echte Fehler ein und weist die Isolierungsfälle über einen Nachlauf von
`tor-pruefungen.sh` aus (Urteil `AUSGEWIESEN`, nie grün). `gesamtlauf-lokal.mjs` ist der **Läufer** der getrennten Fassung: Die Tor-Dateien
werden gar nicht erst in `isoliert.sh` ausgeführt, es gibt daher keine Isolierungsfälle auszuweisen. Beide Werkzeuge bleiben bestehen und teilen sich die
Auswertungsbausteine (`ansiEntfernen`, `dateizeilen`, `gesamtlaufLesen`, `zusammenfassungZeile`, `schwaerzen`); `gesamtlauf-ausweisen.mjs`
bleibt unverändert, `gesamtlauf-lokal.mjs` importiert aus ihm.

## Warum die Trennung nötig ist

Das Freigabetor (`tor/`) verlangt, dass seine Systemwerkzeuge und alle übergeordneten Ordner (bis zur Wurzel `/`) dem Systembenutzer
root oder dem Ausführenden gehören; sonst bricht es fail-closed ab. `werkzeug/isoliert.sh` führt Befehle in einem unprivilegierten
Benutzernamensraum aus. Darin ist nur die eigene Benutzerkennung abgebildet; alles, was dem root des Rechners gehört, erscheint als
„nobody“ (65534), auch `/`. Das Tor lehnt diese Umgebung zu Recht ab. Drei der sieben Dateien (`edeploy1-freigabetor`, `edeploy1a-ausfuehrer`,
`edeploy1a-installieren`) waren deshalb in der Isolierung mit 463 Fällen rot, ohne Namensraum aber vollständig grün (alle sieben Dateien zusammen: 793 von
793). Es liegt kein Fehler im Tor, im Isolierungsskript oder in den Tests vor; die Umgebung kann das Eigentümerverhältnis nicht abbilden. Ohne Rechte des
Rechner-root gibt es keine unprivilegierte Namensraumvariante, in der root-eigene Dateien als root erscheinen (geprüft mit mehreren
Abbildungsvarianten).

Die GitHub-CI arbeitet bereits so: In `.github/workflows/betrieb-deploy.yml`, Job `skripte`, führt der Schritt „Tor gegen Attrappen
(E-DEPLOY-1a)“ genau diese sieben Dateien in einem eigenen Schritt aus, nicht als root und ohne übersprungene Tests (`pruefung.yml` führt keine
`edeploy1*`-Datei aus). Die lokale Trennung bildet das nach.

## Grenze: Schritt 2 ist schwächer abgeschottet als Schritt 1

Das ist der Preis der Trennung und ausdrücklich so festgehalten:

| | Schritt 1 (`isoliert.sh`) | Schritt 2 (`tor-pruefungen.sh`) |
|---|---|---|
| Netz | eigener Netz-Raum, nur Loopback und eine Attrappe | `socket()` nur für `AF_UNIX` (seccomp, vererbt), auch Loopback ist zu; `io_uring` gesperrt; das Skript prüft selbst, dass kein Netz-Socket mehr geht |
| Dateisystem | eigener Mount-Raum: `/mnt`, `/home`, `/root`, `/run`, `/tmp` u. a. überdeckt; nur Repository, Node und (lesend) Browser sichtbar | **nicht abgeschottet**: Dateisystem des Rechners und Pfad-Sockets (auch Windows-Interop, Agenten-Sockets) sind erreichbar |
| Prozesse | eigener Prozess-Raum, alles stirbt mit dem Lauf | **nicht abgeschottet**: eigene Prozesse im normalen Prozessraum |
| Umgebung | Positivliste, Wegwerf-HOME | geleerte Umgebung (`env -i`), Wegwerf-HOME, `CI=true`, Node 22 verlangt, nicht als root |

Messlauf (15.12.2026, interner Kandidat): `tor-pruefungen.sh` einmal vollständig unter Systemaufruf-Protokoll (`strace -f`): 793 von 793 grün, nichts übersprungen.
Alle schreibenden Zugriffe lagen in den Wegwerfordnern der Tests und des Skripts (zusätzlich `/dev/null`, kurzlebige Dateien von `mktemp` der geprüften Skripte
in `/tmp`, nach dem Lauf ohne Reste, und der Vitest-Zwischenspeicher im Repository). Kein schreibender Zugriff auf `~/.ssh`, `~/.config`, `~/.docker`, `~/.gitconfig`, `/mnt`,
`/run` oder das Heimatverzeichnis außerhalb des Prüfordners. Alle 23694 `socket()`-Aufrufe waren `AF_UNIX`; kein einziger Versuch mit `AF_INET`, `AF_INET6`
oder `AF_VSOCK`. Eine Sonde bestätigte, dass die Sperre Netz-Sockets (auch Loopback und Kindprozesse) abweist, und dass Dateisystem und Pfad-Sockets
sichtbar bleiben. Die Dateien lesen das Repository nur und schreiben nur in Ordner, die sie mit `mkdtemp` unter dem Temporärverzeichnis anlegen und wieder löschen;
`docker`, `curl`, `ssh` sind darin selbst geschriebene Attrappen.

Grenzen dieser Aussage: ein Lauf, ein Stand; Lesezugriffe nicht ausgewertet; das gilt für diese Prüfdateien in diesem Stand, nicht als Beweis für künftige Änderungen.
Ein fehlerhafter künftiger Test dieser sieben Dateien könnte im Rahmen der Rechte des Benutzers außerhalb des Wegwerfordners lesen und schreiben. Wer eine dieser Dateien
ändert, beachtet das.

**Vorgemerkt (Option C, nicht umgesetzt):** eine echte Root-Umgebung (VM oder rootloser Container, in dem `/` wirklich root gehört, mit `--network none`), in der die
sieben Dateien auch abgeschottet laufen können. Sie ist als spätere Verbesserung vorgemerkt; ob eine rootlose Umgebung die Wurzelprüfung des Tors besteht, ist nicht erprobt.

## Weitere Grenzen

- Ein lokaler Lauf ersetzt die GitHub-CI nicht (anderes Abbild des Betriebssystems, eigene Schrittfolge, Node-Version laut Workflow).
  Das Blatt weist Node-Versionen ≠ 22 aus; für einen Node-22-Nachweis ist Node 22 zu verwenden (`tor-pruefungen.sh` verlangt es selbst).
- Reine Vitest-Skripte aus der CI-Liste laufen nicht einzeln, sondern als Teil von Schritt 1 ohne ihre Sonderoptionen (zum Beispiel längere Fristen).
- Die Sammlung der Testdateien richtet sich nach `vite.config.js` (`*.test|spec.*`, ohne `node_modules`, `.git`, `e2e/`, `.claude/`). Wird die Vitest-Konfiguration
  geändert, ist `testdateienSammeln` mitzuführen; eine Abweichung zeigt sich als Dateiabweichung in der Ausgabe von Schritt 1.
