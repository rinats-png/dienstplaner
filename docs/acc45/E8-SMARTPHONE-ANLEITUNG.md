# E-8 am Smartphone: Ihre Schritte (Termius)

Für Montag, 07.12.2026. Die Uhrzeit bestätigt der Betreiber gesondert. Quelle ist
[ABLAUF-E8-DEPLOY.md](ABLAUF-E8-DEPLOY.md) („Blatt“). Hier stehen **nur Ihre eigenen Handlungen** (Rolle BE). Was der
Koordinator tut, steht nur als eine Zeile da. Sie warten dann auf sein „weiter“. Stand W178: korrigiert nach dem Review.

**So lesen Sie jeden Schritt:**
- Jeder Codeblock ist ein Befehl. Kopieren Sie den ganzen Block, fügen Sie ihn in Termius ein und senden Sie ihn ab.
- „Sie sehen“ ist die Erwartung. Stimmt sie nicht, gilt „STOPP“: nichts weiter tun, nur die Zeile melden.
- **Verdeckt** heißt: Eine Zeile `>>> JETZT … einfügen` fragt den Wert ab. Sie fügen ihn aus dem Passwortmanager ein, und
  es erscheint nichts. **Nie in den Chat tippen**, auch nicht teilweise.
- In keinem Befehl steht ein Geheimnis. Nach einem `[sudo]`-Passwort wird **nie** gefragt: Erscheint
  `[sudo] password for admin:`, dann Strg-C, STOPP und melden.
- Dateien werden immer mit vollem Pfad genannt (`~/…`). Kein Schritt wechselt das Verzeichnis.

---

## Prüfsummen (aus dem Repo neu berechnet)

| Was | Wert |
|---|---|
| Bündel | Tag `e8-buendel-2026-12-05` = Commit `90c04c405787ad9e60d0b1536e51717af874f43e` |
| `~/zugaenge-erneuern.py` | `7d63626f4aa9c8052bbfdd0bcb4572471c1822a3d5d2848853891912bac04f18` |
| `~/zugaenge-kontrolle.mjs` (Fassung für E-8) | `aef7f09e3adfd5a394fb0f8ab63291013492edaa8379069443f4197f097b03d4` |
| `zugaenge-kontrolle.mjs` (Repo, Tausch erst nach Blatt §4) | `258295e550bcef95fc911ef47bd5b47d41b0545c8410c4f5b5e113ac96f0d7ac` |
| `~/centric-sicherung/geheimnis-anlegen.sh` | `e478ec54894433ca1255887574fe112b3c41898f6093857d20f642cdb15f3a0d` |
| Inventur-Konsole, Tor (32 Hex) | `35537e94d2287ff7c024c98d31aa060f` |
| Inventur-Konsole, Zeilen und Bytes | `1114` `43848` |

Zum Vergleichen genügen die ersten 8 Zeichen. Den Bündel-Commit prüft der Koordinator. Sie vergleichen ihn nur mit seiner
Meldung in Schritt 8.

---

## Teil 1: Vorbereitung (Blatt §0)

**1.** Jetzt prüft der Koordinator Sicherung, Skripte und `tmux` (Blatt §0). Warten auf „weiter“.

Danach:
- In den Termius-Einstellungen das Sitzungsprotokoll (Logging bzw. „Session logs“) ausschalten. Lässt es sich nicht
  ausschalten: STOPP und melden.
- Bereitlegen: den Passwortmanager mit „Hauptverwalter 2“ und dem bisherigen Betreibercode, dazu die Authenticator-App.
- Termius-Sitzung als `admin` öffnen.

**2.** Die Prüfsumme des E-8-Skripts prüfen:

```
sha256sum ~/zugaenge-erneuern.py
```

Sie sehen: Die Zeile beginnt mit `7d63626f`.
Beginnt sie anders oder erscheint „No such file“: STOPP und melden.

---

## Teil 2: E-8 Zugangserneuerung (Blatt §1, etwa 20 Minuten)

**3.** Zuerst tmux öffnen:

```
tmux new -A -s e8
```

Sie sehen unten eine grüne tmux-Leiste. Dann das Skript starten:

```
python3 ~/zugaenge-erneuern.py
```

Sie sehen „Zugänge erneuern“ und die Liste der 8 Schritte.

**4.** Die Eingaben kommen in dieser Reihenfolge (E8 §B, 21 Eingaben, davon 7 Codes aus der App). Codes und Schlüssel
werden **verdeckt** eingegeben. Jeder Code muss neu sein. Zeigt die App noch denselben Code, warten Sie bis zu
30 Sekunden.

| Auf dem Bildschirm | Sie geben ein |
|---|---|
| `Womit beginnen? [1]` | Enter |
| `Bisheriger Verwalterschlüssel` | **verdeckt:** „Hauptverwalter 2“ einfügen |
| Geheimnis, dann `Code:` (zweimal) | in der App den Eintrag „CENTRIC Verwalter alt“ anlegen („Schlüssel eingeben“), `ja`, Code |
| `NEUER VERWALTERSCHLÜSSEL` | in den Passwortmanager, `ja`, bei `Probe` **verdeckt** wieder einfügen |
| Geheimnis, dann 10 Wiederherstellungscodes | App-Eintrag „CENTRIC Verwalter neu“, `ja`, Code; die Codes in den Passwortmanager, `ja` |
| `Noch aktiv (werden gesperrt)` | Code, `sperren`, Code |
| `NEUER BETREIBERCODE` | in den Passwortmanager, `ja`, `Probe` |
| Geheimnis, dann 10 Wiederherstellungscodes | App-Eintrag „CENTRIC Betreiber neu“, `ja`, Code; die Codes in den Passwortmanager, `ja` |
| `Code (verdeckt):`, dann `Bisheriger Betreibercode` | Code; **verdeckt:** den alten Code einfügen |
| `Aktive Betreibercodes … (werden gesperrt)` | prüfen: der alte („Betreiberkonsole“), dazu höchstens verlorene neue; dann `sperren` |
| Kontrolle: `JA`, `JA`, `OFFEN Ursprungsschlüssel` | fertig |

Am Ende sehen Sie diesen Kontrollblock:

```
JA   Verwalter: 1 aktiv, mit Faktor
JA   Betreiber (<Raum>): 1 aktiv
OFFEN Ursprungsschlüssel gesetzt
Verwalterschlüssel gültig bis <Datum>
```

Zeigt eine Zeile `NEIN` oder erscheint „Kontrolle nicht bestanden“: STOPP und melden.

**Abbruch und Wiederaufnahme (E8 §C):**
- **Verbindung weg:** Termius neu öffnen und den folgenden Befehl absenden. Sie sehen denselben Bildschirm wie vorher.

```
tmux attach -t e8
```

- **Skript beendet:** Starten Sie es wie in Schritt 3 neu und wählen Sie die Schrittnummer aus der letzten Zeile. Fragt
  es `Wiederherstellungscodes abgelegt?`, antworten Sie mit `nein`.
- **„nicht der zuletzt ausgestellte“:** Wiederholen Sie den Schritt mit dem neuesten Schlüssel bzw. Code.
- **„Der Server bremst“:** Nichts tun, das Skript wartet selbst.
- **Sonst, etwa „ABBRUCH …“ ohne Schrittnummer:** STOPP und die Zeile melden.

**5.** Melden Sie sich in der Betreiberkonsole im Browser an, mit dem **neuen** Betreibercode und dem App-Eintrag
„CENTRIC Betreiber neu“.
Sie sehen die Betreiberkonsole. Scheitert die Anmeldung: STOPP. Die alten App-Einträge bleiben, und Sie melden.

**6.** In der Authenticator-App **noch nichts löschen**. Die alten Einträge und „CENTRIC Verwalter alt“ bleiben, bis der
Koordinator bestätigt hat, dass alle neuen Zugänge nachweislich funktionieren (Schritt 23).

**7.** tmux schließen:

```
tmux kill-session -t e8
```

Leeren Sie danach die Zwischenablage: einen harmlosen Text kopieren und den Verlauf der Tastatur-Zwischenablage löschen.
Melden Sie dem Koordinator die vier Kontrollzeilen ohne Werte und „Anmeldung mit neuem Code und Betreiber neu: ja“
(Vorlage unten). Warten auf „weiter“.

---

## Teil 3: Koordinator (Blatt §2 bis §5)

**8.** Jetzt prüft der Koordinator die Kontrollzeilen, entfernt `CENTRIC_ADMIN`, liefert das Bündel aus und tauscht das
Kontrollskript (Blatt §2–§5). Warten auf „weiter“.
Danach meldet er Ihnen den Quellcommit, der muss mit `90c04c40` beginnen, sonst STOPP und nachfragen. Außerdem nennt er
das Ablaufdatum des Verwalterschlüssels (Blatt §3 „Danach“). Tragen Sie es mit **21 Tagen** Vorlauf in Ihren Kalender
ein. Rechnen Sie nicht selbst.

---

## Teil 4: Schlüsselverwahrung K und W (Blatt §6, S6 §B, etwa 15 Minuten, ohne sudo)

**9.** Jetzt prüft der Koordinator die Voraussetzungen V1 bis V8 (S6 §A). Warten auf „weiter“.

Danach:
- Im Passwortmanager zwei leere Einträge vorbereiten: „CENTRIC K Kopienschlüssel VPS“ und „CENTRIC W Widerrufbuch
  restic“, je mit Datum. Generator: genau 40 Zeichen, nur Buchstaben und Ziffern. Das automatische Leeren der
  Zwischenablage einschalten (z. B. 30 Sekunden).
- Die Prüfsumme des Skripts prüfen:

```
sha256sum ~/centric-sicherung/geheimnis-anlegen.sh
```

Sie sehen: Die Zeile beginnt mit `e478ec54`. Beginnt sie anders: STOPP und melden.

**Reihenfolge bei jedem Geheimnis:**
1. Den Wert im Passwortmanager erzeugen und speichern, aber **noch nicht kopieren**.
2. Den Befehl in Termius absenden, bis `>>> JETZT … einfügen` erscheint.
3. Erst dann den Wert kopieren, **verdeckt** einfügen und Enter drücken.

Die Befehle beginnen mit einem Leerzeichen. Es gehört dazu.

**10. B1 Vorbereitung:**

```
 unset HISTFILE; HISTCONTROL=ignorespace
 umask 077; set -o noclobber
 ls -l ~/.config/centric-sicherung
```

Sie sehen eine Liste. Sie enthält **weder** `kopien.schluessel` **noch** `widerrufbuch-restic-passwort`.
Erscheint keine Liste oder ein Fehler: STOPP und melden (R5). Steht eine der beiden Dateien da: STOPP und melden (R2).

**11. B2 Kopienschlüssel K** (Eintrag „CENTRIC K …“):

```
 ~/centric-sicherung/geheimnis-anlegen.sh anlegen K
```

Sie sehen: `KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel`.

**12. B3 Widerrufbuch-Passwort W** (Eintrag „CENTRIC W …“, ein neuer, anderer Wert):

```
 ~/centric-sicherung/geheimnis-anlegen.sh anlegen W
```

Sie sehen: `KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort`.
Steht dort `W gleicht K` oder `gleicht dem Passwort der Sicherung der Ablage`: einen neuen Wert erzeugen und B3 einmal
wiederholen. Passiert es beim zweiten Mal wieder: STOPP und melden (R4).

**13. B4, nur bei S3-Ziel (sagt der Koordinator):** Zugang S. Schlüssel-ID und Geheimnis werden nacheinander **verdeckt**
abgefragt. Die Zeile ist lang; kopieren Sie sie ganz:

```
 if grep -q '^AWS_' ~/.config/centric-sicherung/widerrufbuch.env; then echo "S SCHON VORHANDEN, nichts geschrieben"; else IFS= read -rs -p '>>> JETZT Schlüssel-ID einfügen, Enter: ' I; echo; IFS= read -rs -p '>>> JETZT Geheimnis einfügen, Enter: ' G; echo; if [[ $I =~ ^[A-Za-z0-9]{16,64}$ && $G =~ ^[A-Za-z0-9/+=]{30,128}$ ]]; then printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\n' "$I" "$G" >> ~/.config/centric-sicherung/widerrufbuch.env && echo GESCHRIEBEN; else echo "ABBRUCH: Format unerwartet, nichts geschrieben"; fi; fi; unset I G
```

Sie sehen: `GESCHRIEBEN` oder `S SCHON VORHANDEN, nichts geschrieben`.

**14. B5 Prüfen ohne Anzeige:**

```
 ~/centric-sicherung/geheimnis-anlegen.sh pruefen
 stat -c '%a widerrufbuch.env' \
   ~/.config/centric-sicherung/widerrufbuch.env
 grep -c '^AWS_SECRET_ACCESS_KEY=' \
   ~/.config/centric-sicherung/widerrufbuch.env
```

Sie sehen genau:

```
KONTROLLE K: 600 40 kopien.schluessel
KONTROLLE W: 600 40 widerrufbuch-restic-passwort
KONTROLLE K-W: VERSCHIEDEN
KONTROLLE W-ABLAGE: VERSCHIEDEN
600 widerrufbuch.env
1
```

Ohne S3-Ziel steht in der letzten Zeile `0`. Weicht etwas ab: STOPP und melden (R5).

**15. B5 Gegenproben.** Bei jeder Gegenprobe erst absenden, dann den Wert **verdeckt** einfügen. Zuerst K:

```
 ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe K
```

Sie sehen: `KONTROLLE K: GLEICH`. Dann W:

```
 ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe W
```

Sie sehen: `KONTROLLE W: GLEICH`. Nur bei S3-Ziel auch S:

```
 IFS= read -rs -p '>>> JETZT S-Geheimnis noch einmal einfügen: ' S; echo; [ "$S" = "$(sed -n 's/^AWS_SECRET_ACCESS_KEY=//p' ~/.config/centric-sicherung/widerrufbuch.env)" ] && echo GLEICH || echo VERSCHIEDEN; unset S
```

Sie sehen: `GLEICH`. Bei `VERSCHIEDEN`: STOPP und „VERSCHIEDEN bei K/W/S“ melden (R3).

**16. B6 Papierkopie** (nur wenn V8 so entschieden ist): Übertragen Sie die Werte aus dem **Passwortmanager** von Hand auf
ein Blatt, beschriftet mit „CENTRIC K/W, Datum“, und legen Sie es in den Tresor. Schreiben Sie nie vom VPS ab. Einmal
gegenprüfen: Gegenprobe wie in Schritt 15, dabei den Wert vom Papier von Hand eintippen. Sie sehen: `GLEICH`.

**17. B7 Abschluss.** Löschen Sie den Verlauf der Tastatur-Zwischenablage (Gboard bzw. Samsung-Tastatur), dann:

```
 set +o noclobber
```

Schließen Sie danach die Termius-Sitzung und melden Sie dem Koordinator die Kontrollzeilen K/W (Vorlage unten). Jetzt
führt der Koordinator S6 §C aus. Warten auf „weiter“.

**Abbruchregeln (S6 §B):** Bei R1 bis R6 STOPP und nur die Zeile mit `ABBRUCH` bzw. `VERSCHIEDEN` melden. Ein eigener
neuer Versuch ist nur bei R4 erlaubt, und zwar einmal. War ein Wert sichtbar (Bildschirm, Chat, fremdes Gerät), melden
Sie das (R6).

---

## Teil 5: Modulprüfung (Blatt §7) – überspringen

**18. Überspringen, solange kein festgelegter verdeckter Nachweisweg existiert.** Die Prüfung braucht einen frischen
Nachweis des Verwalterfaktors (`CENTRIC_ZWEIFAKTOR_NACHWEIS`). Für den Betreiber gibt es dafür noch keinen festgelegten,
verdeckten Weg. Wer die Prüfung ausführt und wo, ist ebenfalls offen (Blatt §10, W-5, eine Betreiberfrage). Nichts
improvisieren, vor allem kein `curl` mit dem Schlüssel im Kopf.

Erst wenn der Koordinator einen festgelegten Nachweisweg, den Ort und das Arbeitsverzeichnis nennt (derselbe Commit wie
das Bündel, `90c04c40`) und die Tagessicherung bestätigt, folgt dieser eine Block. Der Nachweis und danach der
Verwalterschlüssel werden **verdeckt** abgefragt:

```
read -rsp '>>> JETZT Nachweis einfügen: ' N; echo; \
export CENTRIC_ZWEIFAKTOR_NACHWEIS="$N" \
  MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de; \
unset N; node werkzeug/modulpruefung.mjs \
  --basis https://app.centric-dienstplanung.de \
  --schluessel-stdin \
  --zustand ~/modulpruefung-$(date +%F).json; \
unset CENTRIC_ZWEIFAKTOR_NACHWEIS
```

Sie sehen eine Tabelle mit **0** `FEHLGESCHLAGEN`. `übersprungen` darf nur zweimal vorkommen, bei `objektbericht` und
`kontimodelle`, jeweils für „Daten“.
STOPP und melden bei einem `FEHLGESCHLAGEN`, einem Lauf über 20 Minuten oder dreimal 429 hintereinander.

**19.** Aufräumen, ebenfalls in einem Block. Betreibercode und TOTP-Code werden **verdeckt** abgefragt:

```
read -rsp '>>> JETZT Betreibercode einfügen: ' C; echo; \
read -rsp '>>> JETZT TOTP-Code eintippen: ' T; echo; \
export MODULPRUEFUNG_BETREIBERCODE="$C" \
  MODULPRUEFUNG_ZWEIFAKTOR="$T" \
  MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de; \
unset C T; node werkzeug/modulpruefung.mjs \
  --basis https://app.centric-dienstplanung.de \
  --aufraeumen ~/modulpruefung-$(date +%F).json; \
unset MODULPRUEFUNG_BETREIBERCODE \
  MODULPRUEFUNG_ZWEIFAKTOR MODULPRUEFUNG_BESTAETIGT
```

Sie sehen danach in der Betreiberkonsole keinen Raum `ZZ-MODULPRUEFUNG` mehr. Leeren Sie die Zwischenablage.

---

## Teil 6: Live-Prüfliste, Ihre Zeilen (Blatt §8 und §13)

Alles läuft nur im Prüfbetrieb mit erfundenen Namen. Den Prüfbetrieb und die Reihenfolge nennt der Koordinator. Zu jeder
Zeile melden Sie Uhrzeit (UTC), Rolle und Ergebnis in einem Satz, ohne Codes.

**20. Checkliste in der Betreiberkonsole:**
- [ ] **Z9:** Abmelden und anmelden, zuerst **ohne** TOTP, dann mit falschem TOTP, dann mit neuem Code und TOTP. Sie
  sehen: Ohne TOTP wird die Anmeldung abgewiesen. Mit falschem TOTP gibt es eine Absage, die nicht sagt, welcher Teil
  falsch war. Mit TOTP öffnet sich die Konsole.
- [ ] **Z15:** Mandanten, Selbststarts, Demozugänge und Adressänderungen öffnen. Sie sehen: Jede Liste lädt ohne Fehler,
  und die Selbststartliste zeigt keine Codes.
- [ ] **Z11:** „Selbststarts“ öffnen. Sie sehen genau 1 aktiven Betreibercode und keinen Hinweis. Legen Sie keinen
  zweiten an.
- [ ] **Z16:** Rechnungen, Tarife und Rechner öffnen und im Rechner mit erfundenen Zahlen rechnen (25 Personen). Sie
  sehen Beträge nach der Preisversion. Es entsteht keine Rechnung.
- [ ] **B9:** `/lage` öffnen. Sie sehen Stufen ohne Raumnamen und ohne Personendaten.
- [ ] **R17:** `/api/hilfe/status` als Betreiber aufrufen. Sie sehen: 403.

**21. Nur nach Ansage des Koordinators, ohne Befehl hier:**
- **Z18 und F1:** Sie legen den Prüfraum an. Für F1 stellen Sie in der Konsole einen Leitungszugang ohne Person aus. Am
  Ende löschen Sie den Prüfraum über die Konsole. Sie sehen eine Bestätigungsfrage; danach ist der Raum weg, und seine
  Codes werden abgewiesen.
- **13.1:** Den Tarifwechsel-Weg gegen den Prüfbetrieb prüft der Koordinator mit Ihnen. Sie sehen: 404, nichts angelegt.
- **B8:** Den Probealarm sendet der Koordinator nur nach Absprache. Sie bestätigen den Eingang im Kanal mit Uhrzeit. Im
  Uptime-Dienst sehen Sie `/gesund` mit 200.
- **Z11 (LP):** Das Notfallverfahren aus dem Incident-Runbook §15 sprechen Sie mit dem Koordinator durch. Ausgeführt wird
  nichts.
- **B6:** Die Wiederherstellungsprobe auf einer Kopie macht der Koordinator mit Ihnen, erst nach Teil 4.
- **B5:** Den Nachlauf E-20 starten Sie nur nach eigener Ansage.
- **Z14:** Entfällt, solange der Schalter aus bleibt.

**22. Abschluss.** Jetzt trägt der Koordinator die Belege ein (Blatt §8 und §9). Warten auf „weiter“. Damit ist E-8 für
Sie fertig.

**23. Optional, erst nach allen Kontrollzeilen und dem „weiter“ aus Schritt 22:** Die alten Einträge (E8 §B) und den
Eintrag „CENTRIC Verwalter alt“ im Authenticator löschen Sie erst, wenn der Koordinator bestätigt hat, dass alle neuen
Zugänge funktionieren. Sonst behalten Sie sie.

---

## Nur auf Bitte des Koordinators: Inventur (nur lesend)

Die Inventur ändert nichts. Sie folgt [INVENTUR-KONSOLE.md](INVENTUR-KONSOLE.md) §2 und läuft in der
IONOS-Remotekonsole als `root`, nicht in Termius. `<ref>` ist der Bündel-Commit `90c04c405787`. Die Blöcke 1 und 3 bleiben
bewusst eine lange Zeile, denn ihre Zeichenzahl (113 bzw. 88) ist selbst eine Kontrolle.

**Inventur 1 – laden:**

```
s=$(curl -fsSL https://raw.githubusercontent.com/rinats-png/dienstplaner/90c04c405787/deploy/inventur-konsole.sh)
```

Sie sehen keine Ausgabe.

**Inventur 2 – Kontrolle K1 (`grep -c`, zählt den Treffer der Prüfsumme):**

```
printf %s "$s" | sha256sum | grep -c '^35537e94d2287ff7c024c98d31aa060f'
```

Sie sehen: `1`. Bei `0`: Block 3 nicht absenden, sondern STOPP und weiter mit Block 4.

**Inventur 3 – Tor und Ausführung:**

```
printf %s "$s" | sha256sum | grep -q '^35537e94d2287ff7c024c98d31aa060f' && bash -c "$s"
```

Sie sehen als erste Zeile `Dieses Skript ändert nichts.` und als letzte `PRUEFCODE …`.

**Inventur 4 – aufräumen und die root-Konsole verlassen:**

```
unset s
```

```
exit
```

Melden Sie die Statuszeilen mit `PRUEFCODE`.

---

## Rückmeldung (genau diese Zeilen, ohne Geheimnisse)

Schreiben Sie die Zeilen ab oder kopieren Sie sie als Text. Schicken Sie nie einen Screenshot, auf dem ein Wert zu sehen
sein könnte.

```
S2 zugaenge-erneuern.py beginnt mit 7d63626f: ja/nein
E8 JA Verwalter: 1 aktiv, mit Faktor
E8 JA Betreiber (<Raum>): 1 aktiv
E8 OFFEN Ursprungsschlüssel gesetzt
E8 Verwalterschlüssel gültig bis <Datum>
E8 Anmeldung neuer Code + Betreiber neu: ja/nein
S23 alte App-Einträge: behalten/gelöscht nach Bestätigung
S8 Quellcommit beginnt mit 90c04c40: ja/nein
S9 geheimnis-anlegen.sh beginnt mit e478ec54: ja/nein
B2 KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel
B3 KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort
B4 ja/nein
B5 K-W VERSCHIEDEN · W-ABLAGE VERSCHIEDEN · S 1/0
B5 Gegenproben K GLEICH · W GLEICH (· S GLEICH)
B6 ja/nein · B7 erledigt
MP übersprungen (kein Nachweisweg) oder: bestanden <n> · fehlgeschlagen 0 · übersprungen 2
LP Z9 Z15 Z11 Z16 B9 R17: je <UTC> <Ergebnis>
```
