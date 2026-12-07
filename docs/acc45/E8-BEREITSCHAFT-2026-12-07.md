# E-8: Bereitschaft am 07.12.2026 (Fenster des Betreibers voraussichtlich 05:30–06:30 MEZ)

Ablauf: `E8-SMARTPHONE-ANLEITUNG.md` (Betreiber), `ABLAUF-E8-DEPLOY.md` (Koordinator). Bündel `90c04c40`, unverändert.

## Geprüft (03:36–03:37 UTC, nur lesend, außer der Sicherung)
| Punkt | Stand |
|---|---|
| `~/zugaenge-erneuern.py`, `~/zugaenge-kontrolle.mjs` | Prüfsummen beginnen `7d63626f`, `aef7f09e` (Soll) |
| Altes `verwalter-erneuern.py` | nicht vorhanden |
| `tmux`; `CENTRIC_ADMIN` in `.env` | vorhanden; 1 Zeile |
| Produktion | `centric-dp:5a1dca7b`, healthy; Platte 12 % belegt |
| Sicherung von Hand | Exit 0, `centric-sicherung-20261207T033717Z`, 1574 Dateien |
| Volllauf auf `90c04c40` (4a) | läuft; Ergebnis vor Beginn eintragen |
| Bau des Bildes (4b) | nach grünem Volllauf; Produktion bleibt unberührt |

## Teil 4 (Schlüsselverwahrung K/W): heute nicht startklar
- V1: `geheimnis-anlegen.sh` und die übrigen W63-Skripte fehlen in `~/centric-sicherung/`.
- V5: `widerrufbuch.env` fehlt.
- V4: Speicherziel der Widerrufbücher ist nicht festgelegt und braucht eine eigene Freigabe.
- Empfehlung: Teil 4 heute auslassen (Teil 1–3 und 6 hängen nicht daran) und als eigenen Termin führen. Alternative: eigenes Verzeichnis auf dem VPS als Ziel (kostenfrei, aber ohne Trennung vom Server); dann V1/V5 vorab durch den Koordinator.

Teil 5 (Modulprüfung) wird laut Anleitung übersprungen.
