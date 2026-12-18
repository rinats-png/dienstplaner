# E-8 Zugangserneuerung – Ablauf

Stand 04.12.2026 (W45, nach unabhängigem Review). Lokale Generalprobe gegen `server.mjs` im production-Modus, alle acht Schritte, Abbrüche und Strg-C bei angezeigtem Geheimnis: grün.
Ausführlich: [BETREIBER-ZUGAENGE-ERNEUERN.md](../BETREIBER-ZUGAENGE-ERNEUERN.md).

## A. Koordinator vorher
1. Sicherung von Hand: `~/centric-sicherung/sicherung-ausser-haus.sh`, Exit 0.
2. Auf den VPS nach `~/` kopieren und mit `sha256sum` prüfen:
   - `deploy/betreiber/zugaenge-erneuern.py`: `7d63626f4aa9c8052bbfdd0bcb4572471c1822a3d5d2848853891912bac04f18`
   - `deploy/betreiber/zugaenge-kontrolle.mjs`: `aef7f09e3adfd5a394fb0f8ab63291013492edaa8379069443f4197f097b03d4`
   - Hinweis W55 (Betreiberentscheidung 04.12.2026 nach 09:00 Nr. 5): Das Skript schickt unverändert `"tage": 365`, ein Server ab W55 stellt trotzdem nur 90 Tage aus.
     Es zeigt das tatsächliche Datum aus der Antwort („Gültig bis …“) und bleibt unverändert (Prüfsumme oben). Läuft E-8 auf
     dem Stand vor W55, gilt das dort gezeigte Datum (365 Tage); keine rückwirkende Verkürzung.
   - `zugaenge-kontrolle.mjs` im Repository ab W55 mit zweiter Zeile (Ablauf des Verwalterzugangs): `258295e550bcef95fc911ef47bd5b47d41b0545c8410c4f5b5e113ac96f0d7ac`.
     Für E-8 bleibt auf dem VPS die geprüfte Fassung `aef7f09e…`; getauscht wird erst nach E-8 (Koordinator).
3. Das abgelöste Skript `~/verwalter-erneuern.py` (5d2dde30…) vom VPS löschen. `command -v tmux` muss etwas ausgeben.
4. `CENTRIC_ADMIN` bleibt bis D3 in der `.env`. Das ist der Rückweg.

## B. Betreiber (Termius, etwa 20 Minuten)
Bereithalten: den Passwortmanager mit „Hauptverwalter 2“ und dem bisherigen Betreibercode.

**Vorher:** Sitzungsprotokoll in Termius aus (Einstellung prüfen). Ein eingeschaltetes Protokoll zeichnet alles auf, was
auf dem Bildschirm erscheint: Schlüssel, Geheimnisse, otpauth-Adressen und Wiederherstellungscodes. Das Leeren des
Bildschirms und `tmux kill-session` löschen ein solches Protokoll nicht.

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
| `Code (verdeckt):`, dann `Bisheriger Betreibercode` | Code; den alten Code einfügen |
| `Aktive Betreibercodes … (werden gesperrt)` | prüfen: der alte („Betreiberkonsole“), dazu höchstens verlorene neue; dann `sperren` |
| Kontrolle: `JA`, `JA`, `OFFEN Ursprungsschlüssel` | fertig; die vier Zeilen dem Koordinator melden |

Insgesamt sind es 21 Eingaben, davon 7 Codes aus der App. Codes werden verdeckt eingegeben (nichts erscheint). Jeder Code muss neu sein; zeigt die App noch denselben, wartest du bis zu 30 Sekunden.

**Authenticator-App:**
- Drei neue Einträge: „CENTRIC Verwalter alt“, „CENTRIC Verwalter neu“ und „CENTRIC Betreiber neu“.
- Anlegen jeweils über „Schlüssel eingeben“ mit dem Geheimnis.
- Die alten Einträge löschst du erst, wenn die Anmeldung in der Betreiberkonsole mit dem neuen Code und „Betreiber neu“ geklappt hat.

Zum Schluss:
- `tmux kill-session -t e8`. Das löscht nur den Verlauf in tmux, nicht ein Sitzungsprotokoll von Termius.
- Zwischenablage leeren: Das Telefon hält den zuletzt kopierten Schlüssel oder Code fest. Einen harmlosen Text kopieren
  und, falls vorhanden, den Verlauf der Zwischenablage (Tastatur-App) leeren.

## C. Abbruch und Wiederaufnahme
- Verbindung weg: Termius neu öffnen und `tmux attach -t e8` eingeben. Es geht am selben Bildschirm weiter.
- Skript beendet: neu starten und die Schrittnummer aus der letzten Zeile wählen.
  - Neue Schlüssel und Codes, die verloren gingen, sperren Schritt 4 und 7 mit.
  - Bei `Wiederherstellungscodes abgelegt?` mit `nein` antworten, dann entstehen neue.
  - Schritt 7 geht weiter, wenn der alte Code schon gesperrt ist.
- Gesperrt wird erst, wenn der neue Zugang einen Faktor hat, die Probe aus dem Passwortmanager bestanden ist und ein frischer Code aus der App vorliegt.
- Gesperrt wird nur, wenn der eigene Zugang der zuletzt ausgestellte ist. Sonst meldet das Skript „nicht der zuletzt ausgestellte“: mit dem neuesten Schlüssel bzw. Code wiederholen.
- Schritt 7 sperrt nur Betreibercodes im Betreiberraum, nach Kennung. Der eingefügte alte Code dient nur als Probe; ein versehentlich eingefügter Kundencode wird nicht gesperrt.
- Strg-C oder Eingabeende (EOF), während ein Geheimnis steht: Der Bildschirm wird geleert. Bei einem Verbindungsabbruch ohne tmux wird er nicht geleert; deshalb in tmux arbeiten. Netzfehler enden mit „ABBRUCH … mit Schritt N weitermachen“.
- Bei `Der Server bremst` nichts tun. Das Skript wartet selbst.

## D. Koordinator danach (ohne Geheimnisse)
1. Die Meldung des Betreibers liegt vor: Kontrollzeilen und Anmeldung in der Konsole.
2. Prüfung im Verzeichnis `/opt/apps/centric-dienstplanung`:
   `docker compose exec -T centric-dp-web node --input-type=module < ~/zugaenge-kontrolle.mjs`
   Erwartet wird `Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1; Ursprungsschlüssel GESETZT`.
   - Zeigt die Kontrolle `Betreibercodes aktiv` größer als 1: nicht weitermachen und `CENTRIC_ADMIN` nicht entfernen. Zuerst klären, wo der zusätzliche Code herkommt (Raum, Kennung, Anlagezeit). Dann in der Betreiberkonsole nach Kennung sperren und die Kontrolle wiederholen.
3. `CENTRIC_ADMIN` aus der `.env` entfernen und den Container neu erzeugen im App-Verzeichnis (`docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web`; W77, ABLAUF-E8-DEPLOY.md).
   - Prüfung 2 erneut ausführen. Jetzt wird `Ursprungsschlüssel nicht gesetzt` erwartet.
   - `/gesund` muss ohne „kritisch“ antworten.
4. Ablaufdatum aus der Kontrolle bzw. Betreiberkonsole übernehmen und mit Vorlauf (21 Tage) in den Kalender eintragen:
   zweite Zeile der Kontrolle (ab W55) oder Karte in der Betreiberkonsole (Selbststarts), sonst die Zeile „Verwalterschlüssel
   gültig bis …“ aus Schritt 8 des Skripts. Nicht selbst rechnen.

## E. Danach freischaltbar (je mit Sicherung und Rückweg)
- **Z8:** `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1`.
  - Vorher prüfen: `werkzeug/zweifaktor-bereitschaft.mjs` endet mit Exit 0.
  - Die Pflicht zum zweiten Faktor für Betreiber und Verwalter gilt in production schon.
- **Z10:** in der Reihenfolge von [WR-3-NACHWEIS §12](WR-3-NACHWEIS.md#12-z10-nachweis-nach-betreiberentscheidung-wr-4e-8-w27-2026-12-03).
  - Zuerst das Ablösebuch wirksam machen, dann `CENTRIC_KONTOWIEDERHERSTELLUNG=1`.
  - Live-Probe: `verlust-melden` mit dem Betreibercode muss 403 ergeben.
- **Branchenmodule (E-6):** Live-Prüfung in einem synthetischen Prüfbetrieb mit dem neuen Betreibercode.
