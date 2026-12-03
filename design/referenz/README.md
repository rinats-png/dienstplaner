# Verbindliche Designreferenz (Betreiber, 2026-12-03)

- `CENTRIC _ Neues Design.html` – Hell, 47 Ansichten (43 Desktop, 4 Telefon 390×844)
- `CENTRIC _ Neues Design(1).html` – Dunkel, 47 Ansichten
- `ansichten/hell|dunkel/*.png` – Renderings jeder Ansicht in Originalgröße (Chromium)
- Einzelansichten als HTML erzeugen: `python3 -I design/referenz/entpacken.py` (nicht versioniert, aus den Originalen reproduzierbar)

Zuordnung der Ansichten zu App-Bereichen: 00–07 Heute, 08–14 Planen, 15–21 Entscheiden, 22–28 Team, 29–36 Prüfung, 37–42 Verwaltung, 43–46 Telefon (Heute, Plan, Anliegen, Mehr).

Vergleich (W8, 2026-12-03): die lokalen App-Aufnahmen (synthetische Seeds, server.mjs mit dist) bleiben außerhalb des Repos (wie bei v4-visuell); Einstufung und Messwerte aller 47 Ansichten in `docs/kennzahlen/design.json`, Summen mit `node werkzeug/kennzahlen.mjs`.
