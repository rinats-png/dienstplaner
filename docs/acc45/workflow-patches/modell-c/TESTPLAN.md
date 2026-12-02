# Modell C — Testplan nach der Übernahme von `vorveroeffentlichung.yml`

Voraussetzung: Betreiberhandlungen erledigt ([BETREIBERHANDLUNGEN.md](../../modell-c/BETREIBERHANDLUNGEN.md)),
`node werkzeug/modell-c-soll.mjs` Exit 0. Protokoll (Datum, Befehl, Ausgabe ohne Werte) in `docs/acc45/MODELL-C-NACHWEIS.md`.

| Nr | Befehl / Handlung | Erwartung |
|---|---|---|
| T-C0 | `gh workflow run vorveroeffentlichung.yml --ref integration/release-v4 -f quelle_commit=cd8a8fe25a3a62758d0124c27d54fccc5d942794 -f trocken=true` | Lauf startet; `phase` meldet die Phase; App-Trockenlauf zeigt `centric-dp-web` und `VORAB-FREIGABEN.md` |
| T-C1 | wie T-C0 ohne `trocken` (Abnahmefall: Kandidat v4-r1) | Bau, Auslieferung, Smoke grün ohne Betreiberhandlung; Deployment-Eintrag in `vorveroeffentlichung` |
| T-C2 | `--ref main` | Jobs mit Wirkung übersprungen bzw. von der Branch-Policy abgewiesen; keine SSH-Verbindung |
| T-C3 | nicht erlaubter Zweig | wie T-C2 |
| T-C4 | `-f quelle_commit=64d08a4957c5374e1f04c17be2b75162c07573d2 -f trocken=true` (gesperrter P0-0-Stand) | Server Exit 3 „GESPERRT“ (Commit), nichts verändert |
| T-C5 | Betreiber: `echo kunde \| sudo tee /etc/centric/phase`, dann T-C0 | Exit 9 „entzogen“ für App und Website; danach Phase zurück |
| T-C6 | Website: `-f app=false -f website_sha256=<Summe aus DIST-SHA256.txt>` (erst `trocken`) | Archiv geprüft, Auslieferung über `website-ausliefern.sh` mit Rollback; App unberührt |
| T-C7 | Betreiber: Schlüssel V ohne Befehl, mit `bash`, mit `-L`, mit `phase kunde` | Abweisung, keine Shell, keine Weiterleitung, Phase unverändert |
