# Variante C: Messanleitung M1/M2

Betreiber 13.12.2026: Variante C wird nur mit nachgewiesener Leistungsverbesserung unter hinreichend repräsentativer Last
aktiviert. Plan: `VARIANTE-C-PLAN.md` §7/§8. Rohzahlen bleiben lokal (`~/.local/share/centric-vertraulich/`).

## Befehl

Node 22 im `PATH`, ruhiger Rechner, ein Stand mit C2 (Aufruf in `daten.mjs` hinter `CENTRIC_TEILPUT_INKREMENTELL`).

```
werkzeug/isoliert.sh --zeit 7200 -- node werkzeug/wp48-messung.mjs --server --m1m2 --heap 1024
werkzeug/isoliert.sh --zeit 7200 -- node werkzeug/wp48-messung.mjs --server --m1m2          # Heap 259 wie in 512 MiB
```

- Stände `teil` (C aus, M1) und `c` (C an, M2); Teilspeicherung in beiden an. Reihenfolge wechselt je Lauf.
- Zellen 60 × 12, 150 × 24, 400 × 36; je Zelle `--laeufe` (Vorgabe 3). Einzelzelle: `--personen 150 --monate 24`.
- Daten synthetisch, Mindestbesetzung 0, davon `--vorlauf` 2 geplante Monate nach dem laufenden.
- Je Zelle: Teil-PUT 20-mal nacheinander, 5 Teil-PUT zugleich, 50 Stempel zugleich (frischer Server, leere Bremszähler).
- Ausgabe: je Lauf, Zelle und Stand eine JSON-Zeile (mit Lastmittel `lastVor`), am Ende die Tabelle (Median der Läufe).

## Kennzahlen

| Spalte | Bedeutung |
|---|---|
| Teil-PUT p50 / p95 | ms über HTTP (Loopback) |
| Scherben je PUT | gelesene Monatsscherben; Haken im Serverprozess, kein Produktcode |
| Halt je PUT / je Stempel | Median des Abstands der Antworten gleichzeitiger Anfragen (Sperrhaltezeit, abgeleitet) |
| gespeichert | Stempel mit 200 von 50 |
| /gesund max | längste Antwort von `/gesund` während der Teil-PUTs (Maß für die Blockade der Ereignisschleife) |
| Spitze MB | VmHWM des Serverprozesses |

## Gültig und bestanden

- Gültig nur, wenn „an“ weniger Scherben je PUT liest als „aus“ und `rueckfaelle` in den Zeilen leer ist. Sonst lief
  nicht C (Stand ohne C2 oder Rückfall).
- Gewinn: Teil-PUT p95 und Halt je PUT „an“ unter „aus“ in jeder Zelle, keine neuen Fehlerstatus oder Abstürze.
- Ziele (Plan 4.4): bei 400 × 36 Teil-PUT p95 < 1 s, Haltezeit < 1 s, Blockade < 200 ms.
- C ändert nur den Teil-PUT. Lesen und Stempeln sind nicht Gegenstand des Gewinns und werden mitgemessen, um
  Verschlechterungen zu sehen.

## Was „produktionsnah“ verlangt und was auf dem Entwicklungsrechner fehlt

| Verlangt (Produktion) | Entwicklungsrechner |
|---|---|
| Image aus dem `Dockerfile` mit C, Node 22 | Node 22 vorhanden, kein Docker; gemessen wird `node server.mjs` aus dem Arbeitsstand |
| Containergrenzen: 2048 MB ohne Swap, 4 CPU, read-only, Benutzer 1000 | nur `taskset` auf 4 Kerne und V8-Heapgrenze; keine cgroup, RSS und Seitencache unbegrenzt |
| CPU des VPS (6 vCPU, geteilt) | Laptop-CPU (i7-11850H), andere Leistung je Kern |
| Platte des VPS (fsync) | virtuelle Platte unter WSL2 |
| Caddy, TLS, Netz | Loopback ohne Proxy |
| Echte Raumgröße (VARC-2) | unbekannt; Matrix als Ersatz |

`--heap 259` entspricht der Wahl von Node in einem 512-MiB-Container und ist enger als die Produktion (2048 MB, Heap
rund 1 GB). Für den Produktionsvergleich gilt `--heap 1024`.

**Konkret fehlende Voraussetzung:** ein Rechner mit CPU und Platte des Produktions-VPS, mit Docker und ohne Produktion.
Ein solcher steht kostenfrei nicht zur Verfügung, ein Mietrechner (VARC-1 C) ist ausgeschlossen. Auf dem VPS läuft die
Produktion; dort wird ohne Entscheidung **VARC-1 A** (eigener Messcontainer, ruhiges Zeitfenster, Sicherung vorher,
Abbruch bei Last) nichts gemessen und nichts gestartet. Bis dahin sind die lokalen Werte eine Vorabmessung aus/an und
kein M1/M2-Nachweis.

Für VARC-1 A noch vorzubereiten (nicht erprobt): Image mit C bauen und das Skript in einem eigenen Container mit den
Grenzen der Produktion, `--network none` und eigenem Datenverzeichnis ausführen (`isoliert.sh` läuft dort nicht; die
Netztrennung übernimmt der Container, `taskset` muss vorhanden sein).

## Ergebnis der Messung auf dem VPS (13.12.2026, VARC-1 A)

Gemessen im isolierten Container mit den Heap- und Speicherwerten der Produktion, synthetische Daten, drei Läufe je Zelle.
Teil-PUT mit C in jeder Zelle schneller, ohne Rückfälle und ohne neue Fehlerstatus. Die Ziele aus Plan 4.4 sind bis
150 × 24 erreicht, bei 400 × 36 nicht. **Variante C bleibt ausgeschaltet.** Rohzahlen liegen lokal.
Größenklasse (VARC-2): seit dem letzten Neustart kein Betrieb ab 4,5 MB.
