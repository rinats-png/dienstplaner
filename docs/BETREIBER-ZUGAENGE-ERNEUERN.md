# Betreiberzugänge erneuern – nur mit dem Smartphone

Ziel: Alle offengelegten Betreiberzugänge werden ersetzt. Am Ende gibt es **genau einen** aktiven
Verwalterschlüssel und **genau einen** aktiven Betreibercode, beide mit zweitem Faktor. Die alten
Zugänge sind gesperrt.

Werkzeug: `deploy/betreiber/zugaenge-erneuern.py` (auf dem VPS als `~/zugaenge-erneuern.py`). Es löst
`verwalter-erneuern.py` ab. Das alte Skript scheitert in der Auslieferung beim ersten Aufruf, wenn der
Schlüssel noch keinen Faktor hat.

## Was du brauchst

- **Termius** mit der Verbindung zum VPS (Benutzer `admin`).
- Eine **Authenticator-App**, z. B. Google Authenticator, Aegis, 2FAS oder Microsoft Authenticator.
- Einen **Passwortmanager**, z. B. Bitwarden oder 1Password. Darin legst du vorab drei leere Einträge an:
  - „CENTRIC Verwalterschlüssel neu“
  - „CENTRIC Betreibercode neu“
  - „CENTRIC Wiederherstellungscodes“
- Zur Hand: den **bisherigen Verwalterschlüssel** („CENTRIC Hauptverwalter 2“) und den **bisherigen
  Betreibercode** („Betreiberkonsole“).
- Etwa 20 Minuten ohne Unterbrechung. Bricht etwas ab, siehe unten „Bei Abbruch“.
- **Sitzungsprotokoll in Termius aus** (Einstellung prüfen). Ist es eingeschaltet, zeichnet es alles auf, was auf dem
  Bildschirm erscheint: Verwalterschlüssel, Geheimnis, otpauth-Adresse, Wiederherstellungscodes und Betreibercode. Das
  Leeren des Bildschirms durch das Skript und `tmux kill-session` löschen ein solches Protokoll nicht.
- Kurzfassung mit Vorbereitung und Kontrolle durch den Koordinator: [acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md](acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md).

### Kopieren zwischen den Apps

In Termius einen Text lange drücken, markieren und „Kopieren“ wählen. Einfügen geht ebenso: lange drücken
und „Einfügen“. Bei verdeckten Eingaben erscheint nichts auf dem Bildschirm; das ist so gewollt. Auch die Codes aus
der App und Wiederherstellungscodes gibst du verdeckt ein (`Code (verdeckt):`).

Was du kopierst, bleibt in der Zwischenablage des Telefons, bis etwas anderes kopiert wird. Deshalb am Ende die
Zwischenablage leeren (siehe „Aufräumen“).

## Ablauf

### 1. Verbinden

Termius öffnen, die VPS-Verbindung antippen und dann starten. `tmux` hält das Skript am Laufen, wenn Termius beim
Wechsel in eine andere App die Verbindung verliert (zurück mit `tmux attach -t e8`):

```
tmux new -A -s e8
python3 ~/zugaenge-erneuern.py
```

Das Skript zeigt die acht Schritte und fragt **„Womit beginnen? [1]“**. Beim ersten Mal einfach Enter.

### 2. Schritt 1: Faktor für den bisherigen Verwalterschlüssel

- Den bisherigen Verwalterschlüssel einfügen (verdeckt).
- Hat er schon einen Faktor, geht es gleich weiter.
- Sonst erscheinen ein **Geheimnis** und eine **otpauth-Adresse**. In der Authenticator-App einen
  **neuen** Eintrag „CENTRIC Verwalter alt“ anlegen: entweder „Schlüssel eingeben“ mit dem Geheimnis oder
  über die kopierte Adresse.
- `ja` eingeben. Der Bildschirm wird geleert.
- Den 6-stelligen Code aus „CENTRIC Verwalter alt“ eingeben.

> **Jeder Schritt braucht einen neuen Code.** Wenn das Skript direkt danach wieder einen Code verlangt,
> warte, bis die App einen neuen zeigt (höchstens 30 Sekunden).

### 3. Schritt 2: Neuer Verwalterschlüssel

- Code aus „CENTRIC Verwalter alt“ eingeben.
- Der **neue Verwalterschlüssel** erscheint genau einmal. Kopiere ihn in den Passwortmanager (Eintrag
  „CENTRIC Verwalterschlüssel neu“) und speichere.
- `ja` eingeben. Der Bildschirm wird geleert.
- **Probe:** Den Schlüssel aus dem Passwortmanager wieder einfügen (verdeckt). Stimmt er nicht, erscheint er noch einmal.
  Erst mit bestandener Probe geht es weiter; gesperrt wird erst in Schritt 4.

### 4. Schritt 3: Faktor für den neuen Verwalterschlüssel

- In der Authenticator-App einen neuen Eintrag **„CENTRIC Verwalter neu“** anlegen, mit Geheimnis oder
  Adresse, dann `ja` eingeben.
- Code aus „CENTRIC Verwalter neu“ eingeben.
- Es erscheinen **10 Wiederherstellungscodes**. Alle in den Passwortmanager kopieren („CENTRIC
  Wiederherstellungscodes“, Abschnitt Verwalter) und dann `ja` eingeben.

### 5. Schritt 4: Alte Verwalterschlüssel sperren

- Code aus „CENTRIC Verwalter neu“ eingeben. Das Skript holt damit einen Nachweis, der 15 Minuten gilt.
- Das Skript zeigt die noch aktiven alten Schlüssel (Kennung und Name). Der neue steht nie in der Liste.
- `sperren` eingeben. Für jeden alten Schlüssel fragt das Skript einen **neuen** Code aus „CENTRIC
  Verwalter neu“ ab.

Hat der neue Schlüssel noch keinen Faktor, sperrt das Skript nichts.

### 6. Schritt 5: Neuer Betreibercode

- Keine Eingabe zum Raum: Der neue Code entsteht im Raum **`demo-schau`**, wo der bisherige liegt (geprüft am
  2026-12-03; anders nur mit `CENTRIC_BETREIBER_RAUM`). Dort suchen Schritt 7 und die Kontrolle.
- Der **neue Betreibercode** erscheint genau einmal. In den Passwortmanager kopieren („CENTRIC
  Betreibercode neu“) und `ja` eingeben. Dann die **Probe**: den Code aus dem Passwortmanager wieder einfügen.

### 7. Schritt 6: Faktor für den neuen Betreibercode

- Neuer Eintrag **„CENTRIC Betreiber neu“** in der Authenticator-App, dann `ja` eingeben.
- Code aus „CENTRIC Betreiber neu“ eingeben.
- 10 Wiederherstellungscodes in den Passwortmanager kopieren (Abschnitt Betreiber) und `ja` eingeben.

### 8. Schritt 7: Alten Betreibercode sperren

- Code aus „CENTRIC Betreiber neu“ eingeben. Damit meldet sich das Skript mit dem neuen Code an; die
  Anmeldung ist frisch, so wie es zum Sperren nötig ist. Ist der angemeldete Code nicht der zuletzt ausgestellte
  (vertauschte Eingabe), bricht das Skript ab, ohne etwas zu sperren.
- Den **bisherigen** Betreibercode einfügen (verdeckt). Gibst du versehentlich den neuen ein, bricht das
  Skript ab, ohne etwas zu sperren. Ist es gar kein Betreibercode (etwa ein Kundencode), wird er nicht gesperrt.
- Das Skript zeigt die aktiven Betreibercodes im Raum (Kennung, Datum, Name): den alten und gegebenenfalls einen bei
  einem Abbruch verlorenen neuen. Der eigene Code und Demozugänge stehen nie in der Liste. Mit `sperren` werden sie
  gesperrt, nach Kennung; danach prüft das Skript, dass sich der eingefügte alte Code nicht mehr anmelden kann.

### 9. Schritt 8: Kontrolle

Die ersten beiden Zeilen sollen mit **JA** beginnen. „OFFEN Ursprungsschlüssel“ erledigt danach der Koordinator.

```
JA   Verwalter: 1 aktiv, mit Faktor
JA   Betreiber (demo-schau): 1 aktiv
OFFEN Ursprungsschlüssel gesetzt
Verwalterschlüssel gültig bis 2027-…
```

Das Datum in der letzten Zeile ist maßgeblich (in den Kalender, mit 21 Tagen Vorlauf). Neu ausgestellte
Verwalterschlüssel gelten 90 Tage, auch wenn das Skript mehr verlangt; ältere behalten ihr Datum. Ab 21 Tagen vor
Ablauf weisen Betreiberkonsole (Selbststarts), `/einrichten/umgebung`, `/gesund` (Warnung) und die Kontrolle
`zugaenge-kontrolle.mjs` auf die Erneuerung hin.

### 10. Aufräumen

- Prüfe zuerst in der Betreiberkonsole im Browser: Anmeldung mit dem neuen Betreibercode und einem Code aus
  „CENTRIC Betreiber neu“.
- **Erst danach** in der Authenticator-App die alten Einträge löschen: den bisherigen Betreiber-Eintrag
  und „CENTRIC Verwalter alt“.
- Im Passwortmanager den bisherigen Verwalterschlüssel und den bisherigen Betreibercode löschen, ebenso die
  alten Wiederherstellungscodes. Sie gelten als offengelegt.
- Termius: `tmux kill-session -t e8` (löscht den Verlauf in tmux, nicht ein Sitzungsprotokoll von Termius), dann
  `clear` und die Sitzung schließen.
- **Zwischenablage leeren:** einen harmlosen Text kopieren, damit kein Schlüssel und kein Code mehr darin steht. Hat die
  Tastatur-App einen Verlauf der Zwischenablage, auch diesen leeren.

## Bei Abbruch (Termius reißt ab, Telefon sperrt sich)

Zuerst `tmux attach -t e8`: Läuft das Skript noch, geht es am selben Bildschirm weiter. Sonst gilt: Das Skript hält
nichts auf der Platte fest. Starte es neu und wähle bei „Womit beginnen?“ den Schritt, in
dem es abgebrochen ist; die letzte Zeile nennt ihn, sofern sie noch zu sehen war. Schlüssel und Codes
fragt es dann neu ab, verdeckt.

| Abbruch in | Was tun |
| --- | --- |
| Schritt 3 oder 6, Wiederherstellungscodes nicht abgelegt | Den Schritt wiederholen. Auf „Wiederherstellungscodes abgelegt?“ `nein`: Mit einem Code aus der App entstehen neue; die alten gelten nicht mehr. |
| Schritt 1 oder 3, bevor ein Code eingegeben war | Den Schritt wiederholen. Es erscheint ein **neues** Geheimnis. Den eben angelegten App-Eintrag löschen und neu anlegen. |
| Schritt 2 oder 5, Schlüssel nicht gespeichert | Den Schritt wiederholen. Es entsteht ein weiterer neuer Zugang. Den verlorenen sperren Schritt 4 bzw. 7 mit. |
| Schritt 4 oder 7 | Den Schritt wiederholen. Was schon gesperrt ist, bleibt gesperrt. Ist der alte Betreibercode schon gesperrt, meldet Schritt 7 das und macht weiter. |
| „Der Server bremst“ | Nichts eingeben; das Skript wartet selbst (höchstens 15 Minuten) und fragt dann nach einem neuen Code. |
| Schritt 6, Geheimnis angezeigt, aber noch nicht bestätigt | Schritt 6 wiederholen. Auf „Eintrag in der App schon angelegt?“ mit `ja` antworten, wenn „CENTRIC Betreiber neu“ in der App steht; dann genügt der Code. Andernfalls `nein`: nach 15 Minuten ist die begonnene Einrichtung verfallen, dann Schritt 6 neu starten. |
| Schritt 8 meldet NEIN | Die Zahl zeigt, was noch aktiv ist. Schritt 4 oder 7 wiederholen. NEIN bei „1 aktiv“ heißt: Der verbleibende Zugang ist nicht der zuletzt ausgestellte. Dann nicht weitermachen, sondern den Koordinator fragen. |
| „nicht der zuletzt ausgestellte“ | Der eingegebene Schlüssel bzw. Code ist nicht der neueste (vertauscht?). Nichts wurde gesperrt. Mit dem neuesten wiederholen; ist er verloren, Schritt 2 bzw. 5 neu. |
| „ABBRUCH … Netz…“ oder „Antwort ohne JSON“ | Verbindung oder Proxy gestört. Nichts erzwingen; später mit dem genannten Schritt weitermachen. |

Eine Kennung, die auf dem Bildschirm steht, ist kein Geheimnis. Schlüssel, Codes und Geheimnisse
erscheinen nur in den oben genannten Momenten.

## Notfall: Authenticator verloren

**Betreibercode:**

1. Zuerst einen der `10` einmaligen Wiederherstellungscodes (`WIEDERHERSTELLUNG_ANZAHL=10`)
   probieren und nach erfolgreicher Anmeldung über `WR-2` mit frischem TOTP erneuern. Das Skript
   nimmt einen Wiederherstellungscode statt des 6-stelligen Codes an.
2. **Doppelverlust-Grenze (Betreiberentscheidung `OP-04`, `2026-12-30 11:49 CET`, Einzelunternehmen):**
   Es besteht **keine** verpflichtende Ehepartner- oder Vertrauensperson; die frühere Pflichtbenennung
   (vormals `BE-06`) entfällt. `WR-4` (`server/lib/betreiber-wiederherstellung.mjs`) ist **absichtlich
   inaktiv** (`CENTRIC_BETREIBER_WR4_FREIGABE=AUS`, `0` Vertrauenspersonen, `0` Fälle).
   `werkzeug/betreiber-2fa-zuruecksetzen.mjs` bleibt auf `WR-4` **absichtlich fail-closed**:
   Nur bei vorher aktivierter optionaler Vier-Augen-Zweitfreigabe (`CENTRIC_BETREIBER_WR4_FREIGABE=1`,
   `--fall W-…`, Einmal-Token auf Zeile 2 der Standardeingabe) durch eine vorab ausdrücklich
   hinterlegte, aktive Vertrauensperson ist der Offline-Reset möglich. Im aktuellen
   Einzelunternehmen-Betrieb gibt es bei gleichzeitigem Verlust von Authenticator und allen `10`
   Wiederherstellungscodes **keinen** Solo-Offline-Reset, keinen Mastercode, keinen E-Mail-only-Reset
   und keinen Ein-Personen-Rückweg.

   **Optionale Vorbereitung (derzeit nicht aktiv; nur falls `WR-4` später ausdrücklich aktiviert wird):** Mit gestopptem Dienst über
   `werkzeug/betreiber-wr4.mjs vertrauensperson-setzen --stdin` (Zugangskennung auf Zeile 1,
   Faktor-ID auf Zeile 2 — niemals als CLI-Flag). Weitere Offline-Befehle:
   `fall-eroeffnen`, `fall-freigeben`, `vertrauensperson-widerrufen`,
   `fall-zurueckziehen` und `status`.

   ```
   cd /opt/apps/centric-dienstplanung
   docker compose stop centric-dp-web
   read -rs VP_Z && echo ""   # Zugangskennung der Vertrauensperson (verdeckt)
   read -rs VP_F && echo ""   # Eigene Faktor-ID der Vertrauensperson (verdeckt)
   printf '%s\n%s\n' "$VP_Z" "$VP_F" | docker compose run --rm -T \
     -e CENTRIC_BETREIBER_WR4_FREIGABE=1 \
     -e CENTRIC_ZUSTAND=/zustand \
     --entrypoint node centric-dp-web \
     werkzeug/betreiber-wr4.mjs vertrauensperson-setzen \
     --stdin \
     --person vertrauensperson-1 \
     --verfahren persoenlich \
     --hinterlegt-von betreiber-admin
   unset VP_Z VP_F
   docker compose start centric-dp-web
   ```

   **Widerruf / Abbruch (jederzeit offline möglich, auch wenn `CENTRIC_BETREIBER_WR4_FREIGABE` aus ist):**

   ```
   docker compose run --rm -T -e CENTRIC_ZUSTAND=/zustand --entrypoint node centric-dp-web \
     werkzeug/betreiber-wr4.mjs vertrauensperson-widerrufen --vp vp-XXXXXXXXXXXXXXXX --von betreiber-admin --grund "ersetzt"
   docker compose run --rm -T -e CENTRIC_ZUSTAND=/zustand --entrypoint node centric-dp-web \
     werkzeug/betreiber-wr4.mjs fall-zurueckziehen --fall W-XXXXXXXXXXXXXXXX --von betreiber-admin --grund "abgebrochen"
   ```

   **Optionaler Notfall-Reset (nur bei aktiviertem `WR-4`, nach `fall-eroeffnen` und `fall-freigeben` durch die Vertrauensperson):**

   ```
   cd /opt/apps/centric-dienstplanung
   docker compose stop centric-dp-web
   read -rs C   # Betreibercode einfügen, Enter (nichts erscheint)
   read -rs T   # WR-4-Einmal-Token einfügen, Enter (nichts erscheint)
   printf '%s\n%s\n' "$C" "$T" | docker compose run --rm -T \
     -e CENTRIC_BETREIBER_WR4_FREIGABE=1 \
     -e CENTRIC_ZUSTAND=/zustand \
     --entrypoint node centric-dp-web \
     werkzeug/betreiber-2fa-zuruecksetzen.mjs --ja --fall W-XXXXXXXXXXXXXXXX
   unset C T
   docker compose start centric-dp-web
   ```

   Es erscheint ein neues Geheimnis. Lege in der App einen neuen Eintrag an. Danach mit dem Skript
   Schritt 6 wählen, auf „Eintrag schon angelegt?“ `ja` antworten und den Code eingeben.

**Verwalterschlüssel:** Mit einem Wiederherstellungscode weiterarbeiten (Schritt 3 hat sie angezeigt). Sind
auch diese verloren, gibt es keinen Weg übers Netz. Melde dich dann beim technischen Betrieb, bevor du
etwas an der `.env` änderst.

## Sicherheit des Skripts

- Es spricht nur `https://` und folgt keiner Weiterleitung.
- Schlüssel und Codes landen nicht auf der Platte, nicht im Verlauf und nicht in der Prozessliste.
- Nach jeder Anzeige eines Geheimnisses wird der Bildschirm geleert, auch bei Strg-C oder Eingabeende (EOF). Bei einem
  Verbindungsabbruch ohne tmux geschieht das nicht; deshalb in tmux arbeiten.
- Gesperrt wird nur, wenn der eigene Zugang der zuletzt ausgestellte ist. Den eingegebenen alten Betreibercode schickt
  das Skript nie zum Sperren; es sperrt nur Betreibercodes im Betreiberraum, nach Kennung.
- Es sperrt nie den eigenen oder neuen Zugang. Alte Verwalterschlüssel sperrt es erst, wenn der neue einen
  Faktor hat.

## Abgrenzung: `CENTRIC_PFEFFER`-Rotation vs. Zugangserneuerung

Dieses Runbook erneuert **Verwalterschlüssel und Betreibercodes** bei unverändertem Server-Pfeffer.
Ein Wechsel von `CENTRIC_PFEFFER` selbst ist ein gesonderter Offline-Vorgang im Modus **`hart-schnitt`**
(Wartungsfenster **60–120 Minuten**; **`dual-uebergang` / PR-3 ist nicht aktiviert**).

- Werkzeug: `server/werkzeug/pfeffer-rotieren.mjs` (Default `--trocken`, Ausführung nur mit
  `--ausfuehren --modus hart-schnitt --bestaetigung JA`, Rollback mit
  `--rollback <BACKUP_VERZ> --bestaetigung JA`).
- Nach einer Pfeffer-Rotation werden **alle** Betreiber- und Rollen-Zugangscodes, Wiederherstellungscodes
  sowie offene Ersteinrichtungscodes entwertet und neu ausgestellt; **vor** der Freigabe müssen
  `widerrufbuch-sicherung.sh --erster-lauf`, `widerrufbuch-probe.sh`, `regelregister-anker-export.sh`
  sowie `sicherung-ausser-haus.sh` mit der neuen `.env` laufen.
- Den bisherigen Pfeffer getrennt im Passwortmanager verwahren, bis alle `14+` Acronis-, `208+`
  Widerrufbuch-, Haupt-`restic`- und `90 d`-In-App-Sicherungen von vor der Rotation abgelaufen sind.
- Vollständige Schrittfolge und Rollback-Befehl:
  [BETRIEB-SICHERUNG.md](BETRIEB-SICHERUNG.md#kontrollierte-centric_pfeffer-rotation-hart-schnitt).
