# Website bauen und auf den VPS bringen

Quelle: Ordner `website/` in diesem Repository (`build.py`, `assets/`; seit W5 in V4-Gestaltung).
Gebaut wird in einem Temp-Ordner, auf dem Laptop oder in der CI; Normalweg ist `website/archiv-bauen.sh` (Abschnitt 1a).
`website/DIST-SHA256` listet die Pruefsumme jeder gebauten Datei; sie ist nicht die Summe des Archivs (`DIST-SHA256.txt`). Es wird nichts ausgeliefert, was nicht unter `dist/` liegt.

## 1a. Bauen und Archiv in einem Schritt (Normalweg, W6)

```bash
bash website/archiv-bauen.sh <ziel-ordner>
```

Baut `website/build.py` in einen Temp-Ordner (ohne `CENTRIC_APP`/`CENTRIC_WEBSITE`), prueft Dateiliste und SHA-256
jeder Datei gegen `website/DIST-SHA256` (Bindung an den geprueften Quellstand; `website/` muss unveraendert zum Commit
sein) und schreibt `<ziel-ordner>/centric-website-dist.tgz` reproduzierbar (wie Abschnitt 2, Zeitstempel in UTC,
normierte Rechte). Ausgabe: `ARCHIV=`, `ARCHIV_SHA256=`, `QUELL_COMMIT=`, `DIST_LISTE_SHA256=`, `DATEIEN=`.
Python 3, bash, GNU tar, gzip und sha256sum genuegen. **Verbindlich ist die im Linux-CI/Workflow gebaute
`ARCHIV_SHA256`**; ein Bau unter Windows/Git Bash dient nur zur Probe, seine Summe ist nicht massgeblich
(`pruefungen/website-archiv.test.js` verlangt in der CI zwei byte-gleiche Archive).

## 1. Bauen von Hand (Alternative)

```bash
CENTRIC_OUT=<temp-ordner>/dist python website/build.py
```

`dist/` ist danach vollstaendig: 15 HTML-Seiten, `robots.txt`, `sitemap.xml`, `assets/` (`style.css`, `site.js`,
`thema.js`, Schrift Inter unter `fonts/`, Marken-SVGs unter `marke/`), 26 Dateien. Der Ordner ist **ohne Python
lauffaehig**: reine statische Dateien, keine Build-Schritte und keine Python-Annahme auf dem Server, keine externen
Ressourcen. `index.html`, `404.html` und `assets/` muessen da sein; die Skripte pruefen das ohnehin.

## 2. Reproduzierbares Archiv (Laptop, Git-Bash oder WSL mit GNU tar)

Gleicher Inhalt ergibt dieselbe Pruefsumme: sortierte Namen, fester Zeitstempel, Eigentuemer 0, kein Name/Zeitstempel im gzip.

```bash
cd dist
TZ=UTC tar --format=gnu --sort=name --mtime='2026-11-04 00:00:00' --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' -cf - . | gzip -n -9 > ../centric-website-dist.tgz
cd ..
sha256sum centric-website-dist.tgz
```

(Der Zeitstempel ist ein fester Wert in UTC und bleibt bei jedem Bau gleich; ohne `TZ=UTC` haengt die Summe von der
Zeitzone des Rechners ab, ohne `--mode` von dessen Dateirechten.) Live-Referenz bis zur naechsten Auslieferung (V3, 04.11.):
32 Dateien in 4 Verzeichnissen, 498032 Bytes, sha256 `69f51e7031e0ea22bae9d542bbbd29904306cdb8b88409163fcfdb3cac6684c8`.
Der V4-Stand (W5) hat 26 Dateien und eine neue Summe; sie entsteht erst beim Bau fuer die freigegebene Auslieferung.
Die Summe, die ueber `website-konsole.sh` ausgeliefert wird, ist immer die in `DIST-SHA256.txt`.

## 3. Pruefsumme und Quelle im Repository eintragen

- `deploy/website/DIST-SHA256.txt`: die neue Summe (eine Zeile, 64 Hexzeichen; Zeilen mit `#` sind Kommentar).
  Ohne passende Summe bricht `website-konsole.sh` ab, bevor etwas geaendert wird. **Erst mit der
  Auslieferungsfreigabe aendern** (Betreiber; `deploy/` ist CODEOWNERS-Pfad). Der vorbereitete autonome Weg (Modell C)
  liest diese Datei nicht. Er baut das Archiv selbst aus dem geprueften Quell-Commit (Linux-Runner, Abschnitt 1a aus
  genau diesem Commit, Bindung an `website/DIST-SHA256`) und gibt die dabei ermittelte `ARCHIV_SHA256` weiter; keine
  freie Summen-Eingabe, kein Archiv von einem beschreibbaren Zweig (Sicherheitsreview #725 B-3). `website/dist` ist
  dort hoechstens Transportweg oder entfaellt; eingespielt wird mit `website-ausliefern.sh` unveraendert.
- `deploy/website/DIST-QUELLE.txt`: **optional** die Download-URL (nur `https://`, eine Zeile, ohne Anfuehrungszeichen und
  ohne Sonderzeichen wie `;`, `$`, Leerzeichen). Erlaubt ist nur der Host `raw.githubusercontent.com` (Allowlist im Skript); aktuell Branch `website/dist`. Leer = kein Download; dann muss die Datei
  `/root/centric-website-dist.tgz` auf dem Server liegen (oder der Pfad wird als Argument uebergeben).
- Beide Dateien gehoeren zum freigegebenen Commit; die Konsole holt genau diesen Commit per `fetch` (kein beweglicher Zweig).
  **Erledigt (Review #519 A3, W3b):** Die Anweisung nennt `ERWARTETER_KOPF=<KOPF>` als Pflicht (siehe
  `docs/DEPLOY-HAUPTWEBSITE.md`, Kopf-Pinning); den Commit setzt der Betreiber vor jeder Auslieferung ein.
- Die Veroeffentlichung des Archivs (Download-Ort) entscheidet der Betreiber; das Repository ist oeffentlich, das
  Archiv enthaelt nur die oeffentliche Website, keine Zugangsdaten oder Personendaten.

## 4. Auf den VPS bringen

Normalfall (Remotekonsole, ohne scp): `docs/DEPLOY-HAUPTWEBSITE.md`, Ablauf A (zwei Befehle). Das Skript prueft
Summe und Archivinhalt selbst, entpackt in ein frisches Temp-Verzeichnis und verlangt `JA`.

Fallback mit SSH-Zugang (Benutzer, Host und Schluessel stehen nicht im Repository):

```powershell
scp centric-website-dist.tgz <benutzer>@<vps>:/root/
```

danach auf dem VPS `bash /root/cs/deploy/website/website-konsole.sh`, oder von Hand (Ablauf B im Doku-Dokument) mit
`sha256sum -c` und `tar -xzf`. Das Ausliefern-Skript gibt ausserdem eine Pruefsumme ueber alle Dateien des dist-Ordners
aus (sha256 ueber die sortierte Liste der Datei-Pruefsummen); sie steht im Protokoll des Laufs.
