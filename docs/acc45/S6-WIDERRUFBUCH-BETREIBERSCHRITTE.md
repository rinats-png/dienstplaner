# S-6 und Widerrufbuch-Sicherung: die Schritte des Betreibers (ein Ablauf)

Stand 04.12.2026 (W51, W63). Grundlage: Betreiberentscheidungen 04.12. Nr. 10 und 11 (S-6) und Nr. 3 nach 09:00
(Widerrufbuch-Sicherung, mit der Schlüsselverwahrung gebündelt). Ersetzt die beiden getrennt geplanten Blätter
`S6-SCHLUESSELVERWAHRUNG.md` und `WIDERRUFBUCH-SICHERUNG-EINRICHTEN.md`. W63: Die Geheimnisse legt ein eigenes Skript
auf dem VPS an (`~/centric-sicherung/geheimnis-anlegen.sh`), das Repository `widerrufbuch-init.sh`.

**Was der Betreiber hier tut:** zwei Geheimnisse anlegen und außer Haus verwahren, sonst nichts. **Kein Schritt in B
braucht sudo.** Fragt Termius nach `[sudo] password for admin:`, ist etwas falsch: Abbruch (Regel R1).

| Geheimnis | Datei auf dem VPS (Modus 600) | schützt |
|---|---|---|
| **K** Kopienschlüssel (S-6) | `~/.config/centric-sicherung/kopien.schluessel` | verschlüsselte lokale Kopien und Rückwegsätze (`*.tar.gpg`) |
| **W** restic-Passwort Widerrufbuch | `~/.config/centric-sicherung/widerrufbuch-restic-passwort` | eigenes restic-Repository der Widerrufbücher |
| (**S** nur bei S3-Ziel) Zugang des eigenen Buckets | Zeilen in `~/.config/centric-sicherung/widerrufbuch.env` | Speicherziel der Widerrufbücher |

Ohne K sind die verschlüsselten Kopien bei Verlust des Servers wertlos. Ohne W ist die Widerrufbuch-Sicherung nicht
lesbar. Beide gehören nie in dieselbe Sicherung wie das, was sie schützen. W ist ein **eigenes** Passwort: nie gleich K,
nie gleich dem Passwort der Sicherung der Ablage (das Skript prüft beides und schreibt sonst nichts).

**Regeln:** Kein Geheimnis in Chat, Mail, Git, Screenshot, Termius-Snippet oder Log. Kein `cat`, `echo` oder `less` auf
diese Dateien. Keine Zwischendatei, auch nicht unter `/tmp`. Eingabe nur verdeckt (`read -rs`): Termius zeigt nichts an,
die Bash-Historie speichert nur den Befehl, nicht die Eingabe (B1 schaltet auch die aus). Ein Geheimnis ist **nie** Teil
einer Befehlszeile — das Skript nimmt nur `K` oder `W` als Argument und verweigert jede Eingabe, die nicht aus dem
Terminal kommt. Dem Koordinator werden nur die Kontrollzeilen gemeldet, nie ein Wert, auch kein Teil davon.

---

## A. Koordinator vorher (Voraussetzungen V1–V8)

Erst wenn alle erfüllt sind, wird der Betreiber gerufen. Keine dieser Prüfungen zeigt ein Geheimnis.

- **V1** Skripte auf dem VPS unter `~/centric-sicherung/` mit geprüfter sha256 (`gemeinsam.sh`, `geheimnis-anlegen.sh`,
  `kopien-verschluesseln.sh`, `widerrufbuch-init.sh`, `widerrufbuch-sicherung.sh`, `widerrufbuch-probe.sh`,
  `rueckweg-loeschvorschau.sh`) und `rueckweg-sichern.sh` im Deploy-Verzeichnis; `geheimnis-anlegen.sh` ausführbar (755).
- **V2** `restic version` ≥ 0.16.0; `gpg --version` vorhanden. **[sudo]** Nur falls restic fehlt oder zu alt ist:
  Installation durch den Koordinator (`sudo apt-get install restic` bzw. geprüftes Release), nie durch den Betreiber.
- **V3** `~/.config/centric-sicherung/` existiert, Modus 700, Eigentümer `admin`. **K** und **W** existieren noch nicht
  (`ls -l` zeigt sie nicht); sonst Abbruch und Klärung — nie überschreiben.
- **V4** Speicherziel der Widerrufbücher freigegeben und angelegt: eigenes Repository (eigener Bucket mit Object Lock und
  eigenem Nutzer, oder eigenes Verzeichnis) — nie das der Ablage (`BETRIEB-SICHERUNG.md` §7).
- **V5** `~/.config/centric-sicherung/widerrufbuch.env` aus der Vorlage, Modus 600, alles außer **S** eingetragen
  (Bild-Digest, Repository, `RESTIC_PASSWORD_FILE` = Pfad von **W**, eigene Ping-URLs). Die Konfiguration der Ablage
  `~/.config/centric-sicherung/env` nennt ihr Repository und eine lesbare `RESTIC_PASSWORD_FILE` (sonst kann niemand
  prüfen, dass W ein eigenes Passwort ist: `widerrufbuch-init.sh` bricht dann ab).
- **V6** Schalter unverändert: `LOKAL_VERSCHLUESSELN=nein`, `CENTRIC_KONTOWIEDERHERSTELLUNG` aus, kein
  `CENTRIC_ABLOESEBUCH=true` neu gesetzt.
- **V7** Der Betreiber hat eine Termius-Sitzung als `admin` und den Passwortmanager auf dem Smartphone offen. Im
  Passwortmanager sind zwei neue Einträge angelegt (noch ohne Wert): „CENTRIC K Kopienschlüssel VPS“ und
  „CENTRIC W Widerrufbuch restic“, je mit Datum.
- **V8** Ein Tresor für die Papierkopie ist zugänglich (oder bewusst entschieden: nur Passwortmanager).

## B. Betreiber (Smartphone, Termius, etwa 15 Minuten, ohne sudo)

Die Geheimnisse entstehen **im Passwortmanager** (Generator: genau 40 Zeichen, nur Buchstaben und Ziffern) und werden
verdeckt in die Datei eingefügt. So liegt die Kopie außer Haus schon vor, bevor der VPS das Geheimnis kennt, und der VPS
zeigt es nie an. **Das Passwort gibt nur der Betreiber ein** — niemand sonst sieht oder tippt es.

**Reihenfolge bei jedem Geheimnis (das Smartphone hat nur eine Zwischenablage):**
1. im Passwortmanager den Wert erzeugen und speichern, **noch nicht kopieren**;
2. in Termius die Befehlszeile aus diesem Blatt einfügen und abschicken — es erscheint `>>> JETZT … einfügen`;
3. erst jetzt in den Passwortmanager wechseln, den Wert kopieren, zurück zu Termius, einfügen (nichts erscheint), Enter.

Jede Befehlszeile beginnt mit einem Leerzeichen (wird mit B1 nicht in die Historie geschrieben). Das Skript prüft Länge
und Zeichen **vor** dem Schreiben: Stimmt etwas nicht, meldet es `ABBRUCH …` und schreibt nichts. Eine vorhandene Datei
wird nie überschrieben (`ABBRUCH: … besteht schon` heißt: schon vorhanden, dem Koordinator melden).

**B1 Vorbereitung** (eine Zeile; keine Historie, neue Dateien nur 600, nichts überschreiben):

     unset HISTFILE; HISTCONTROL=ignorespace; umask 077; set -o noclobber; ls -l ~/.config/centric-sicherung

Kontrolle: `kopien.schluessel` und `widerrufbuch-restic-passwort` stehen **nicht** in der Liste (sonst R2). Erscheint keine
Liste oder ein Fehler: Abbruch, melden (R5). W178: Alle Zeilen in B nennen `widerrufbuch.env` mit absolutem Pfad. Ohne
Wechsel des Verzeichnisses schreibt `>>` auch nach einem Verbindungsabbruch nie an eine falsche Datei.

**B2 Kopienschlüssel K** (Eintrag „CENTRIC K …“):

     ~/centric-sicherung/geheimnis-anlegen.sh anlegen K

Kontrollzeile: `KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel`

**B3 Widerrufbuch-Passwort W** (Eintrag „CENTRIC W …“, ein neues, anderes Passwort):

     ~/centric-sicherung/geheimnis-anlegen.sh anlegen W

Kontrollzeile: `KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort`. Meldet das Skript `W gleicht K` oder
`gleicht dem Passwort der Sicherung der Ablage`: im Passwortmanager einen **neuen** Wert erzeugen, B3 wiederholen.

**B4 nur bei S3-Ziel: Zugang S** (Schlüssel-ID und Geheimnis des eigenen Bucket-Nutzers, beide aus dem Passwortmanager,
nacheinander, je erst nach dem Prompt kopieren). Die Zeile ist wiederholungsfest: Steht S schon in der Datei, schreibt sie
nichts.

     if grep -q '^AWS_' ~/.config/centric-sicherung/widerrufbuch.env; then echo "S SCHON VORHANDEN, nichts geschrieben"; else IFS= read -rs -p '>>> JETZT Schlüssel-ID einfügen, Enter: ' I; echo; IFS= read -rs -p '>>> JETZT Geheimnis einfügen, Enter: ' G; echo; if [[ $I =~ ^[A-Za-z0-9]{16,64}$ && $G =~ ^[A-Za-z0-9/+=]{30,128}$ ]]; then printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\n' "$I" "$G" >> ~/.config/centric-sicherung/widerrufbuch.env && echo GESCHRIEBEN; else echo "ABBRUCH: Format unerwartet, nichts geschrieben"; fi; fi; unset I G

**B5 Prüfen ohne Anzeige.** Rechte, Länge und Trennung (zeigt nur Modus, Bytes, Namen) und dass S genau einmal steht:

     ~/centric-sicherung/geheimnis-anlegen.sh pruefen; stat -c '%a widerrufbuch.env' ~/.config/centric-sicherung/widerrufbuch.env; grep -c '^AWS_SECRET_ACCESS_KEY=' ~/.config/centric-sicherung/widerrufbuch.env

Erwartet, genau so:

    KONTROLLE K: 600 40 kopien.schluessel
    KONTROLLE W: 600 40 widerrufbuch-restic-passwort
    KONTROLLE K-W: VERSCHIEDEN
    KONTROLLE W-ABLAGE: VERSCHIEDEN
    600 widerrufbuch.env
    1

(ohne S3-Ziel als letzte Zeile `0`). Dann die **Gegenprobe** je Geheimnis — Zeile abschicken, erst dann den Wert noch
einmal kopieren und einfügen:

     ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe K
     ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe W
     IFS= read -rs -p '>>> JETZT S-Geheimnis noch einmal einfügen: ' S; echo; [ "$S" = "$(sed -n 's/^AWS_SECRET_ACCESS_KEY=//p' ~/.config/centric-sicherung/widerrufbuch.env)" ] && echo GLEICH || echo VERSCHIEDEN; unset S

Kontrollzeilen: `KONTROLLE K: GLEICH`, `KONTROLLE W: GLEICH` (und bei S3 `GLEICH`). Bei `VERSCHIEDEN`: Regel R3.

**B6 Papierkopie (wenn V8 so entschieden).** Die Werte aus dem **Passwortmanager** (nie vom VPS) von Hand auf ein Blatt
übertragen, beschriftet „CENTRIC K/W, Datum“, in den Tresor. Einmal prüfen: den Wert vom Papier in der Gegenprobe B5 von
Hand eintippen — `GLEICH`.

**B7 Abschluss.** Zwischenablage: im Passwortmanager das automatische Leeren der Zwischenablage einschalten (z. B. nach
30 Sekunden) — das gilt für jedes Kopieren in B2–B6. Achtung: Die Tastatur kann einen eigenen Verlauf führen (Gboard:
„Zwischenablage“-Verlauf; Samsung-Tastatur: „Zwischenablage“ in der Werkzeugleiste). Dort die eingefügten Einträge löschen
bzw. den Verlauf für diese Sitzung ausschalten. Dann `set +o noclobber`, Sitzung schließen.

**Rückmeldung an den Koordinator** (nur diese Zeilen, abgeschrieben oder als Text kopiert — nie ein Screenshot, auf dem
ein Wert stehen könnte):

    B2 KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel
    B3 KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort
    B4 ja/nein
    B5 KONTROLLE K-W: VERSCHIEDEN · KONTROLLE W-ABLAGE: VERSCHIEDEN · S-Zählung 1/0
    B5 Gegenproben K GLEICH · W GLEICH (· S GLEICH)
    B6 ja/nein · B7 erledigt

**Abbruchregeln** (dann nichts weiter tun, nur die Zeile mit `ABBRUCH`/`VERSCHIEDEN` melden; kein neuer Versuch auf
eigene Faust außer in R4):

- **R1** Eine Passwortabfrage `[sudo] …` erscheint, oder ein Befehl verlangt Rechte: Ctrl+C, melden. Kein Schritt in B
  läuft mit sudo; das Skript verweigert root.
- **R2** In B1 stehen K oder W schon in der Liste, oder ein Skript meldet `besteht schon`: nichts überschreiben, melden.
- **R3** Eine Gegenprobe meldet `VERSCHIEDEN`: melden „VERSCHIEDEN bei K/W/S“ — der Koordinator entfernt die Datei bzw.
  die Zeilen, der Schritt wird wiederholt.
- **R4** `ABBRUCH: nicht 40 Buchstaben/Ziffern` oder `W gleicht …`: Generator im Passwortmanager prüfen (40, nur
  Buchstaben und Ziffern) bzw. neuen Wert erzeugen, Schritt einmal wiederholen; beim zweiten Mal melden.
- **R5** `nicht Modus 700`, `fehlt`, `nur direkt im Terminal` oder eine andere, hier nicht genannte Meldung: melden.
- **R6** Ein Wert war sichtbar (Bildschirm, Chat, Zwischenablage eines anderen Geräts): Wert gilt als bekannt — melden;
  der Koordinator lässt ihn nach D „Wechsel“ ersetzen, bevor etwas damit verschlüsselt wird.

## C. Koordinator nachher

Nichts davon zeigt ein Geheimnis; jeder Schritt mit Ergebnis im Bericht (ohne Werte). Kein Schritt braucht sudo, außer
wo **[sudo]** steht.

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

1. `~/centric-sicherung/widerrufbuch-init.sh ~/.config/centric-sicherung/widerrufbuch.env` → Exit 0 mit
   `KONTROLLE REPO <16 Hex>`, `KONTROLLE GETRENNT repo+passwort`, `KONTROLLE INIT ANGELEGT`, `KONTROLLE CHECK OK`.
   Code 78 = Konfiguration/Trennung (Meldung lesen, nichts angelegt), Code 4 mit „NIE neu anlegen“ = W passt nicht zum
   vorhandenen Repository (Gegenprobe W mit dem Betreiber, nie ein neues Repository darüber).
2. Erster Lauf von Hand: `~/centric-sicherung/widerrufbuch-sicherung.sh --erster-lauf ~/.config/centric-sicherung/widerrufbuch.env`
   → Exit 0, `~/sicherung/widerrufbuch-status.json` mit `"ergebnis":"ok"`, `"nachweis":"check+liste+rueckholung+siegel"`,
   `"getrennt":"repo+passwort"` und demselben `repo` wie `KONTROLLE REPO`.
3. Probe von Hand, sobald mindestens zwei Snapshots bestehen (zweiter Joblauf): `widerrufbuch-probe.sh` → Exit 0,
   `~/sicherung/widerrufbuch-probe-status.json` mit `"ergebnis":"ok"`, `"gegenprobe":"erkannt"`, `"check":"read-data"`,
   `"getrennt":"repo+passwort"` und demselben `repo` wie der Status des Jobs — sonst gilt der Nachweis für Z10 nicht.
4. Wiederherstellbarkeit: `restic restore latest --tag widerrufbuch` in ein leeres Verzeichnis, `widerrufbuch-pruefen` im Bild
   → Exit 0 (`BETRIEB-SICHERUNG.md` §7 Punkt 7), Verzeichnis löschen.
5. Cron (Minute 17 stündlich, Probe am 5. um 04:45 UTC) einkommentieren (`crontab -e` als admin, ohne sudo).
6. Erst danach, als Produktionsänderung mit Sicherung und Rückweg: `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS=/zustand/sicherung-status/widerrufbuch-status.json`
   in der `.env` setzen (**ohne** Mount `/sicherung-status` — die Härtung erlaubt nur data und zustand; seit 18.12.2026 legt der Job eine gesiegelte
   Projektion im Zustandsverzeichnis ab, siehe `ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md`), Container neu erzeugen,
   `/gesund?detail=1` zeigt `widerrufbuchsicherung: ok`.
7. **Z10 bleibt aus.** Es wird erst nach eigener Freigabe vorbereitet. Fehlt dann einer der beiden Statusnachweise oder
   widerspricht er sich (Status älter als 3 h, Probe älter als 35 Tage, ein Lauf gescheitert, Felder unstimmig, Trennung
   nicht `repo+passwort`, Probe ohne `check` `read-data`), ist der Verlustweg geschlossen (503) und `/einrichten` meldet
   „Widerrufbuch-Sicherung nicht nachgewiesen (<grund>)“ — `BETRIEB-SICHERUNG.md` §7,
   `pruefungen/z10-sicherungsnachweis.test.js`, `pruefungen/w63-widerrufbuch-sicherung.test.js`.

## D. Später

- **Kontrolle der Verwahrung** (vierteljährlich, ohne Anzeige): `geheimnis-anlegen.sh pruefen` und die Gegenproben B5 mit
  dem Wert aus dem Passwortmanager bzw. vom Papier.
- **Verlust eines Geheimnisses auf dem VPS** (Datei weg, Server neu): Datei wie in B2/B3 aus dem Passwortmanager neu
  einfügen. Nie ein neues erzeugen, solange alte Kopien oder Snapshots damit lesbar sein müssen.
- **Wechsel** (Verdacht auf Bekanntwerden): neues Geheimnis nach B2/B3 in eine neue Datei, alte Kopien bleiben nur mit dem
  alten lesbar — den alten Eintrag im Passwortmanager erst löschen, wenn keine Kopie mit ihm mehr existiert (restic:
  `restic key add`/`key remove` durch den Koordinator).
