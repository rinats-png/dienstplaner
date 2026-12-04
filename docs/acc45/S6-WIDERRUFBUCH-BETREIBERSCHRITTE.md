# S-6 und Widerrufbuch-Sicherung: die Schritte des Betreibers (ein Ablauf)

Stand 04.12.2026 (W51). Grundlage: Betreiberentscheidungen 04.12. Nr. 10 und 11 (S-6) und Nr. 3 nach 09:00
(Widerrufbuch-Sicherung, mit der Schlüsselverwahrung gebündelt). Ersetzt die beiden getrennt geplanten Blätter
`S6-SCHLUESSELVERWAHRUNG.md` und `WIDERRUFBUCH-SICHERUNG-EINRICHTEN.md`.

**Was der Betreiber hier tut:** zwei Geheimnisse anlegen und außer Haus verwahren, sonst nichts.

| Geheimnis | Datei auf dem VPS (Modus 600) | schützt |
|---|---|---|
| **K** Kopienschlüssel (S-6) | `~/.config/centric-sicherung/kopien.schluessel` | verschlüsselte lokale Kopien und Rückwegsätze (`*.tar.gpg`) |
| **W** restic-Passwort Widerrufbuch | `~/.config/centric-sicherung/widerrufbuch-restic-passwort` | eigenes restic-Repository der Widerrufbücher |
| (**S** nur bei S3-Ziel) Zugang des eigenen Buckets | Zeilen in `~/.config/centric-sicherung/widerrufbuch.env` | Speicherziel der Widerrufbücher |

Ohne K sind die verschlüsselten Kopien bei Verlust des Servers wertlos. Ohne W ist die Widerrufbuch-Sicherung nicht
lesbar. Beide gehören nie in dieselbe Sicherung wie das, was sie schützen.

**Regeln:** Kein Geheimnis in Chat, Mail, Git, Screenshot, Termius-Snippet oder Log. Kein `cat`, `echo` oder `less` auf
diese Dateien. Keine Zwischendatei, auch nicht unter `/tmp`. Eingabe nur verdeckt (`read -rs`): Termius zeigt nichts an,
die Bash-Historie speichert nur den Befehl, nicht die Eingabe (B1 schaltet auch die aus). Dem Koordinator wird nur gemeldet „erledigt, Gegenproben
GLEICH“, nie ein Wert, auch kein Teil davon.

---

## A. Koordinator vorher (Voraussetzungen V1–V8)

Erst wenn alle erfüllt sind, wird der Betreiber gerufen. Keine dieser Prüfungen zeigt ein Geheimnis.

- **V1** Skripte auf dem VPS unter `~/centric-sicherung/` mit geprüfter sha256 (`gemeinsam.sh`, `kopien-verschluesseln.sh`,
  `widerrufbuch-sicherung.sh`, `widerrufbuch-probe.sh`, `rueckweg-loeschvorschau.sh`) und `rueckweg-sichern.sh` im
  Deploy-Verzeichnis.
- **V2** `restic version` ≥ 0.16.0; `gpg --version` vorhanden.
- **V3** `~/.config/centric-sicherung/` existiert, Modus 700, Eigentümer `admin`. **K** und **W** existieren noch nicht
  (`ls -l` zeigt sie nicht); sonst Abbruch und Klärung — nie überschreiben.
- **V4** Speicherziel der Widerrufbücher freigegeben und angelegt: eigenes Repository (eigener Bucket mit Object Lock und
  eigenem Nutzer, oder eigenes Verzeichnis) — nie das der Ablage (`BETRIEB-SICHERUNG.md` §7).
- **V5** `~/.config/centric-sicherung/widerrufbuch.env` aus der Vorlage, Modus 600, alles außer **S** eingetragen
  (Bild-Digest, Repository, `RESTIC_PASSWORD_FILE` = Pfad von **W**, eigene Ping-URLs).
- **V6** Schalter unverändert: `LOKAL_VERSCHLUESSELN=nein`, `CENTRIC_KONTOWIEDERHERSTELLUNG` aus, kein
  `CENTRIC_ABLOESEBUCH=true` neu gesetzt.
- **V7** Der Betreiber hat eine Termius-Sitzung als `admin` und den Passwortmanager auf dem Smartphone offen. Im
  Passwortmanager sind zwei neue Einträge angelegt (noch ohne Wert): „CENTRIC K Kopienschlüssel VPS“ und
  „CENTRIC W Widerrufbuch restic“, je mit Datum.
- **V8** Ein Tresor für die Papierkopie ist zugänglich (oder bewusst entschieden: nur Passwortmanager).

## B. Betreiber (Smartphone, Termius, etwa 15 Minuten)

Die Geheimnisse entstehen **im Passwortmanager** (Generator: genau 40 Zeichen, nur Buchstaben und Ziffern) und werden
verdeckt in die Datei eingefügt. So liegt die Kopie außer Haus schon vor, bevor der VPS das Geheimnis kennt, und der VPS
zeigt es nie an.

**Reihenfolge bei jedem Geheimnis (das Smartphone hat nur eine Zwischenablage):**
1. im Passwortmanager den Wert erzeugen und speichern, **noch nicht kopieren**;
2. in Termius die Befehlszeile aus diesem Blatt einfügen und abschicken — es erscheint `>>> JETZT … einfügen`;
3. erst jetzt in den Passwortmanager wechseln, den Wert kopieren, zurück zu Termius, einfügen (nichts erscheint), Enter.

Jede Befehlszeile beginnt mit einem Leerzeichen (wird mit B1 nicht in die Historie geschrieben). Eine Zeile prüft Länge und
Zeichen **vor** dem Schreiben: Stimmt etwas nicht, meldet sie `ABBRUCH …` und schreibt nichts. Eine vorhandene Datei wird nie
überschrieben (`cannot overwrite existing file` heißt: schon vorhanden, dem Koordinator melden).

**B1 Vorbereitung** (eine Zeile; keine Historie, neue Dateien nur 600, nichts überschreiben):

     unset HISTFILE; HISTCONTROL=ignorespace; umask 077; set -o noclobber; cd ~/.config/centric-sicherung && ls -l

**B2 Kopienschlüssel K** (Eintrag „CENTRIC K …“):

     IFS= read -rs -p '>>> JETZT K einfügen (unsichtbar), dann Enter: ' S; echo; if [ ${#S} -eq 40 ] && [[ $S =~ ^[A-Za-z0-9]+$ ]]; then printf '%s' "$S" > kopien.schluessel && echo GESCHRIEBEN; else echo "ABBRUCH: nicht 40 Buchstaben/Ziffern, nichts geschrieben"; fi; unset S

**B3 Widerrufbuch-Passwort W** (Eintrag „CENTRIC W …“, ein neues, anderes Passwort):

     IFS= read -rs -p '>>> JETZT W einfügen (unsichtbar), dann Enter: ' S; echo; if [ ${#S} -eq 40 ] && [[ $S =~ ^[A-Za-z0-9]+$ ]]; then printf '%s' "$S" > widerrufbuch-restic-passwort && echo GESCHRIEBEN; else echo "ABBRUCH: nicht 40 Buchstaben/Ziffern, nichts geschrieben"; fi; unset S

**B4 nur bei S3-Ziel: Zugang S** (Schlüssel-ID und Geheimnis des eigenen Bucket-Nutzers, beide aus dem Passwortmanager,
nacheinander, je erst nach dem Prompt kopieren). Die Zeile ist wiederholungsfest: Steht S schon in der Datei, schreibt sie
nichts.

     if grep -q '^AWS_' widerrufbuch.env; then echo "S SCHON VORHANDEN, nichts geschrieben"; else IFS= read -rs -p '>>> JETZT Schlüssel-ID einfügen, Enter: ' I; echo; IFS= read -rs -p '>>> JETZT Geheimnis einfügen, Enter: ' G; echo; if [[ $I =~ ^[A-Za-z0-9]{16,64}$ && $G =~ ^[A-Za-z0-9/+=]{30,128}$ ]]; then printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\n' "$I" "$G" >> widerrufbuch.env && echo GESCHRIEBEN; else echo "ABBRUCH: Format unerwartet, nichts geschrieben"; fi; fi; unset I G

**B5 Prüfen ohne Anzeige.** Rechte und Länge (zeigt nur Modus, Bytes, Namen) und dass S genau einmal steht:

     stat -c '%a %s %n' kopien.schluessel widerrufbuch-restic-passwort widerrufbuch.env; grep -c '^AWS_SECRET_ACCESS_KEY=' widerrufbuch.env

Erwartet: `600 40 kopien.schluessel`, `600 40 widerrufbuch-restic-passwort`, `600 … widerrufbuch.env` und `1` (ohne
S3-Ziel `0`). Dann die **Gegenprobe** je Geheimnis — Zeile abschicken, erst dann den Wert noch einmal kopieren und einfügen:

     IFS= read -rs -p '>>> JETZT K noch einmal einfügen: ' S; echo; [ "$S" = "$(< kopien.schluessel)" ] && echo GLEICH || echo VERSCHIEDEN; unset S
     IFS= read -rs -p '>>> JETZT W noch einmal einfügen: ' S; echo; [ "$S" = "$(< widerrufbuch-restic-passwort)" ] && echo GLEICH || echo VERSCHIEDEN; unset S
     IFS= read -rs -p '>>> JETZT S-Geheimnis noch einmal einfügen: ' S; echo; [ "$S" = "$(sed -n 's/^AWS_SECRET_ACCESS_KEY=//p' widerrufbuch.env)" ] && echo GLEICH || echo VERSCHIEDEN; unset S

Jedes Mal `GLEICH`. Bei `VERSCHIEDEN`: nichts weiter tun, dem Koordinator „VERSCHIEDEN bei K/W/S“ melden (er entfernt die
Datei bzw. die Zeilen, der Schritt wird wiederholt).

**B6 Papierkopie (wenn V8 so entschieden).** Die Werte aus dem **Passwortmanager** (nie vom VPS) von Hand auf ein Blatt
übertragen, beschriftet „CENTRIC K/W, Datum“, in den Tresor. Einmal prüfen: den Wert vom Papier in der Gegenprobe B5 von
Hand eintippen — `GLEICH`.

**B7 Abschluss.** Zwischenablage: im Passwortmanager das automatische Leeren der Zwischenablage einschalten (z. B. nach
30 Sekunden) — das gilt für jedes Kopieren in B2–B6. Achtung: Die Tastatur kann einen eigenen Verlauf führen (Gboard:
„Zwischenablage“-Verlauf; Samsung-Tastatur: „Zwischenablage“ in der Werkzeugleiste). Dort die eingefügten Einträge löschen
bzw. den Verlauf für diese Sitzung ausschalten. Dann `set +o noclobber`, Sitzung schließen. Dem Koordinator melden:
„B2–B5 erledigt (B4 ja/nein, B6 ja/nein), alle Gegenproben GLEICH“.

## C. Koordinator nachher

Nichts davon zeigt ein Geheimnis; jeder Schritt mit Ergebnis im Bericht (ohne Werte).

**S-6 (Kopien, Schalter bleibt aus):**

1. `~/centric-sicherung/kopien-verschluesseln.sh schluessel-pruefen --ziel ~/sicherung/lokal` → Exit 0.
2. Probe auf einer Wegwerfkopie: `kopien-verschluesseln.sh verschluesseln <kleines Testverzeichnis> <probe>.tar.gpg`,
   `pruefen`, `entschluesseln` in ein neues Verzeichnis, `diff -r`, alles löschen.
3. Vorhandene Klartext-Rückwegsätze `.vor-<ST>/` ersetzen und prüfen (`BETRIEB-SICHERUNG.md` 2.10 Punkt 7:
   `rueckweg-sichern.sh sichern --verz .vor-<ST> --ziel . --stempel <ST>`, dann `pruefen --stempel <ST> --gegen .vor-<ST>`).
   Der Klartext bleibt.
4. Löschvorschau (`rueckweg-loeschvorschau.sh --verzeichnis /opt/apps/centric-dienstplanung`) als Vorlage an den
   Betreiber (Anzahl, Alter, Umfang, verbleibende Wiederherstellung). **Nichts löschen** bis zur ausdrücklichen Freigabe (Nr. 11).
5. Nachweis der Wiederherstellbarkeit mit befüllter synthetischer Umgebung: `deploy/sicherung/ci/befuellte-probe.sh` mit
   `LAUFZEIT=docker BILD=<Produktionsbild>` auf einem Rechner mit Docker (nie auf dem VPS), Ergebnis „Probe bestanden“.
6. `LOKAL_VERSCHLUESSELN=ja` erst nach Freigabe der Aktivierung.

**Widerrufbuch-Sicherung (Z10-Voraussetzung):**

1. `restic init` gegen das neue Repository (Umgebung nur aus `widerrufbuch.env`, Passwort aus der Datei **W**).
2. Erster Lauf von Hand: `~/centric-sicherung/widerrufbuch-sicherung.sh ~/.config/centric-sicherung/widerrufbuch.env`
   → Exit 0, `~/sicherung/widerrufbuch-status.json` mit `"ergebnis":"ok"`, `"nachweis":"check+liste+rueckholung+siegel"`.
3. Probe von Hand, sobald mindestens zwei Snapshots bestehen (zweiter Joblauf): `widerrufbuch-probe.sh` → Exit 0,
   `~/sicherung/widerrufbuch-probe-status.json` mit `"ergebnis":"ok"`, `"gegenprobe":"erkannt"` und demselben `repo` wie
   der Status des Jobs — sonst gilt der Nachweis für Z10 nicht.
4. Wiederherstellbarkeit: `restic restore latest --tag widerrufbuch` in ein leeres Verzeichnis, `widerrufbuch-pruefen` im Bild
   → Exit 0 (`BETRIEB-SICHERUNG.md` §7 Punkt 7), Verzeichnis löschen.
5. Cron (Minute 17 stündlich, Probe am 5. um 04:45 UTC) einkommentieren.
6. Erst danach, als Produktionsänderung mit Sicherung und Rückweg: in `compose.yml` den Mount `/sicherung-status` und
   `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` setzen, Container neu erzeugen, `/gesund?detail=1` zeigt `widerrufbuchsicherung: ok`.
7. **Z10 bleibt aus.** Es wird erst nach eigener Freigabe vorbereitet. Fehlt dann einer der beiden Statusnachweise oder
   widerspricht er sich (Status älter als 3 h, Probe älter als 35 Tage, ein Lauf gescheitert, Felder unstimmig), ist der
   Verlustweg geschlossen (503) und `/einrichten` meldet „Widerrufbuch-Sicherung nicht nachgewiesen (<grund>)“ —
   `BETRIEB-SICHERUNG.md` §7, `pruefungen/z10-sicherungsnachweis.test.js`.

## D. Später

- **Kontrolle der Verwahrung** (vierteljährlich, ohne Anzeige): Gegenprobe B5 mit dem Wert aus dem Passwortmanager bzw.
  vom Papier.
- **Verlust eines Geheimnisses auf dem VPS** (Datei weg, Server neu): Datei wie in B2/B3 aus dem Passwortmanager neu
  einfügen. Nie ein neues erzeugen, solange alte Kopien oder Snapshots damit lesbar sein müssen.
- **Wechsel** (Verdacht auf Bekanntwerden): neues Geheimnis nach B2/B3 in eine neue Datei, alte Kopien bleiben nur mit dem
  alten lesbar — den alten Eintrag im Passwortmanager erst löschen, wenn keine Kopie mit ihm mehr existiert (restic:
  `restic key add`/`key remove` durch den Koordinator).
