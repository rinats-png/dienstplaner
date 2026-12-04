# E-8 Zugangserneuerung – Ablauf

Stand 04.12.2026 (W43). Lokale Generalprobe gegen `server.mjs` im production-Modus, alle acht Schritte und Abbrüche: grün.
Ausführlich: [BETREIBER-ZUGAENGE-ERNEUERN.md](../BETREIBER-ZUGAENGE-ERNEUERN.md).

## A. Koordinator vorher
1. Sicherung von Hand: `~/centric-sicherung/sicherung-ausser-haus.sh`, Exit 0.
2. Auf den VPS nach `~/` kopieren und mit `sha256sum` prüfen:
   - `deploy/betreiber/zugaenge-erneuern.py`: `f5e286562b69303f3aed5e13b74ca7d4e671f6bcadfac3bc9e5a536a02fc6340`
   - `deploy/betreiber/zugaenge-kontrolle.mjs`: `aef7f09e3adfd5a394fb0f8ab63291013492edaa8379069443f4197f097b03d4`
3. Das abgelöste Skript `~/verwalter-erneuern.py` (5d2dde30…) vom VPS löschen. `command -v tmux` muss etwas ausgeben.
4. `CENTRIC_ADMIN` bleibt bis D3 in der `.env`. Das ist der Rückweg.

## B. Betreiber (Termius, etwa 20 Minuten)
Bereithalten: den Passwortmanager mit „Hauptverwalter 2“ und dem bisherigen Betreibercode.
`tmux new -A -s e8`, dann `python3 ~/zugaenge-erneuern.py`.

| Auf dem Bildschirm | Du gibst ein |
|---|---|
| `Womit beginnen? [1]` | Enter |
| `Bisheriger Verwalterschlüssel` | „Hauptverwalter 2“ einfügen (bleibt unsichtbar) |
| Geheimnis, dann `Code:` (zweimal) | in der App den Eintrag anlegen, `ja`, Code eingeben |
| `NEUER VERWALTERSCHLÜSSEL` | in den Passwortmanager, `ja`, bei `Probe` wieder einfügen |
| Geheimnis, dann 10 Wiederherstellungscodes | App, `ja`, Code; die Codes in den Passwortmanager, `ja` |
| `Noch aktiv (werden gesperrt)` | Code, `sperren`, Code |
| `NEUER BETREIBERCODE` | in den Passwortmanager, `ja`, `Probe` |
| Geheimnis, dann 10 Wiederherstellungscodes | App, `ja`, Code; die Codes in den Passwortmanager, `ja` |
| `Code:`, dann `Bisheriger Betreibercode` | Code; den alten Code einfügen |
| Kontrolle: `JA`, `JA`, `OFFEN Ursprungsschlüssel` | fertig; die vier Zeilen dem Koordinator melden |

Insgesamt sind es 20 Eingaben, davon 7 Codes aus der App. Jeder Code muss neu sein; zeigt die App noch denselben, wartest du bis zu 30 Sekunden.

**Authenticator-App:**
- Drei neue Einträge: „CENTRIC Verwalter alt“, „CENTRIC Verwalter neu“ und „CENTRIC Betreiber neu“.
- Anlegen jeweils über „Schlüssel eingeben“ mit dem Geheimnis.
- Die alten Einträge löschst du erst, wenn die Anmeldung in der Betreiberkonsole mit dem neuen Code und „Betreiber neu“ geklappt hat.

Zum Schluss: `tmux kill-session -t e8`.

## C. Abbruch und Wiederaufnahme
- Verbindung weg: Termius neu öffnen und `tmux attach -t e8` eingeben. Es geht am selben Bildschirm weiter.
- Skript beendet: neu starten und die Schrittnummer aus der letzten Zeile wählen.
  - Neue Schlüssel und Codes, die verloren gingen, sperren Schritt 4 und 7 mit.
  - Bei `Wiederherstellungscodes abgelegt?` mit `nein` antworten, dann entstehen neue.
  - Schritt 7 geht weiter, wenn der alte Code schon gesperrt ist.
- Gesperrt wird erst, wenn der neue Zugang einen Faktor hat, die Probe aus dem Passwortmanager bestanden ist und ein frischer Code aus der App vorliegt.
- Bei `Der Server bremst` nichts tun. Das Skript wartet selbst.

## D. Koordinator danach (ohne Geheimnisse)
1. Die Meldung des Betreibers liegt vor: Kontrollzeilen und Anmeldung in der Konsole.
2. Prüfung im Verzeichnis `/opt/apps/centric-dienstplanung`:
   `docker compose exec -T centric-dp-web node --input-type=module < ~/zugaenge-kontrolle.mjs`
   Erwartet wird `Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1; Ursprungsschlüssel GESETZT`.
3. `CENTRIC_ADMIN` aus der `.env` entfernen und den Container neu erzeugen (`docker compose up -d --force-recreate`).
   - Prüfung 2 erneut ausführen. Jetzt wird `Ursprungsschlüssel nicht gesetzt` erwartet.
   - `/gesund` muss ohne „kritisch“ antworten.
4. Ablaufdatum des Verwalterschlüssels in den Kalender eintragen, mit Vorlauf: Er gilt 365 Tage.

## E. Danach freischaltbar (je mit Sicherung und Rückweg)
- **Z8:** `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1`.
  - Vorher prüfen: `werkzeug/zweifaktor-bereitschaft.mjs` endet mit Exit 0.
  - Die Pflicht zum zweiten Faktor für Betreiber und Verwalter gilt in production schon.
- **Z10:** in der Reihenfolge von [WR-3-NACHWEIS §12](WR-3-NACHWEIS.md#12-z10-nachweis-nach-betreiberentscheidung-wr-4e-8-w27-2026-12-03).
  - Zuerst das Ablösebuch wirksam machen, dann `CENTRIC_KONTOWIEDERHERSTELLUNG=1`.
  - Live-Probe: `verlust-melden` mit dem Betreibercode muss 403 ergeben.
- **Branchenmodule (E-6):** Live-Prüfung in einem synthetischen Prüfbetrieb mit dem neuen Betreibercode.
