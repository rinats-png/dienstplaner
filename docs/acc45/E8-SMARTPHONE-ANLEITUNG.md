# E-8 am Smartphone: Ihre Schritte (Termius)

Für Montag, 07.12.2026. Die Uhrzeit bestätigt der Betreiber gesondert. Quelle ist
[ABLAUF-E8-DEPLOY.md](ABLAUF-E8-DEPLOY.md) („Blatt“). Hier stehen **nur Ihre eigenen Handlungen** (Rolle BE). Was der
Koordinator tut, steht nur als eine Zeile da. Sie warten dann auf sein „weiter“.

**So lesen Sie jeden Schritt:**
- Pro Schritt gibt es einen Codeblock. Kopieren Sie den ganzen Block, fügen Sie ihn in Termius ein und senden Sie ihn ab.
- „Sie sehen“ ist die Erwartung. Stimmt sie nicht, gilt „STOPP“: nichts weiter tun, nur die Zeile melden.
- **Verdeckt** heißt: Der Wert wird abgefragt und Sie fügen ihn aus dem Passwortmanager ein. Es erscheint nichts.
  **Nie in den Chat tippen**, auch nicht teilweise.
- In keinem Befehl steht ein Geheimnis. Nach einem `[sudo]`-Passwort wird **nie** gefragt: Erscheint
  `[sudo] password for admin:`, dann Strg-C, STOPP und melden.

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

Zum Vergleichen genügen die ersten 8 Zeichen. Die Zeile im Bündel prüft der Koordinator. Sie vergleichen sie nur mit seiner
Meldung in Schritt 12.

---

## Teil 1: Vorbereitung (Blatt §0)

**1.** Jetzt prüft der Koordinator Sicherung, Skripte und `tmux` (Blatt §0). Warten auf „weiter“.

**2.** In Termius das Sitzungsprotokoll ausschalten: Einstellungen › Logging (bzw. „Session logs“) › aus.
Sie sehen: Der Schalter steht auf aus. Wenn er nicht abschaltbar ist, dann STOPP und melden.

**3.** Bereitlegen: den Passwortmanager mit „Hauptverwalter 2“ und dem bisherigen Betreibercode, dazu die
Authenticator-App.

**4.** Termius-Sitzung als `admin` öffnen. Die Prüfsumme des E-8-Skripts prüfen:

```
sha256sum ~/zugaenge-erneuern.py
```

Sie sehen: Die Zeile beginnt mit `7d63626f`.
Wenn sie anders beginnt oder „No such file“ erscheint, dann STOPP und melden.

---

## Teil 2: E-8 Zugangserneuerung (Blatt §1, etwa 20 Minuten)

**5.** tmux-Sitzung öffnen:

```
tmux new -A -s e8
```

Sie sehen: unten eine grüne tmux-Leiste.

**6.** Das Skript starten:

```
python3 ~/zugaenge-erneuern.py
```

Sie sehen: „Zugänge erneuern“ und die Liste der 8 Schritte.

**7.** Die Eingaben in dieser Reihenfolge (E8 §B, 21 Eingaben, davon 7 Codes aus der App). Codes und Schlüssel werden
**verdeckt** eingegeben. Jeder Code muss neu sein. Zeigt die App noch denselben Code, warten Sie bis zu 30 Sekunden.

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

Sie sehen am Ende den Kontrollblock:

```
JA   Verwalter: 1 aktiv, mit Faktor
JA   Betreiber (<Raum>): 1 aktiv
OFFEN Ursprungsschlüssel gesetzt
Verwalterschlüssel gültig bis <Datum>
```

Wenn eine Zeile `NEIN` zeigt oder „Kontrolle nicht bestanden“ erscheint, dann STOPP und melden.

**Abbruch und Wiederaufnahme (E8 §C):**
- **Verbindung weg:** Termius neu öffnen und dann den folgenden Befehl absenden. Sie sehen: denselben Bildschirm wie vorher.

```
tmux attach -t e8
```

- **Skript beendet:** Starten Sie es wie in Schritt 6 neu und wählen Sie die Schrittnummer aus der letzten Zeile.
  Fragt es `Wiederherstellungscodes abgelegt?`, antworten Sie mit `nein`.
- **„nicht der zuletzt ausgestellte“:** Wiederholen Sie den Schritt mit dem neuesten Schlüssel bzw. Code.
- **„Der Server bremst“:** Nichts tun. Das Skript wartet selbst.
- **Sonst, etwa „ABBRUCH …“ ohne Schrittnummer:** STOPP und die Zeile melden.

**8.** In der Betreiberkonsole im Browser mit dem **neuen** Betreibercode und dem App-Eintrag „CENTRIC Betreiber neu“
anmelden.
Sie sehen: die Betreiberkonsole. Wenn die Anmeldung scheitert, dann STOPP: Die alten App-Einträge bleiben, und Sie melden.

**9.** Erst jetzt in der Authenticator-App die **alten** CENTRIC-Einträge löschen. Die drei neuen bleiben.

**10.** tmux schließen:

```
tmux kill-session -t e8
```

Danach die Zwischenablage leeren: einen harmlosen Text kopieren und den Verlauf der Tastatur-Zwischenablage löschen.

**11.** Dem Koordinator melden: die vier Kontrollzeilen ohne Werte und „Anmeldung mit neuem Code und Betreiber neu: ja“
(Vorlage unten). Warten auf „weiter“.

---

## Teil 3: Koordinator (Blatt §2 bis §5)

**12.** Jetzt prüft der Koordinator die Kontrollzeilen, entfernt `CENTRIC_ADMIN`, liefert das Bündel aus und tauscht das
Kontrollskript (Blatt §2–§5). Er meldet Ihnen den Quellcommit. Der muss mit `90c04c40` beginnen, sonst STOPP und
nachfragen. Warten auf „weiter“.

**13.** Das Ablaufdatum des Verwalterschlüssels nennt der Koordinator (Blatt §3 „Danach“). Tragen Sie es mit **21 Tagen**
Vorlauf in Ihren Kalender ein. Rechnen Sie nicht selbst.

---

## Teil 4: Schlüsselverwahrung K und W (Blatt §6, S6 §B, etwa 15 Minuten, ohne sudo)

**14.** Jetzt prüft der Koordinator die Voraussetzungen V1 bis V8 (S6 §A). Warten auf „weiter“.

**15.** Im Passwortmanager zwei leere Einträge vorbereiten: „CENTRIC K Kopienschlüssel VPS“ und „CENTRIC W Widerrufbuch
restic“, je mit Datum. Generator: genau 40 Zeichen, nur Buchstaben und Ziffern. Das automatische Leeren der
Zwischenablage einschalten (z. B. 30 Sekunden).

**16.** Die Prüfsumme des Skripts prüfen:

```
sha256sum ~/centric-sicherung/geheimnis-anlegen.sh
```

Sie sehen: Die Zeile beginnt mit `e478ec54`. Wenn sie anders beginnt, dann STOPP und melden.

**Reihenfolge bei jedem Geheimnis:** (1) den Wert im Passwortmanager erzeugen und speichern, aber **noch nicht
kopieren**; (2) den Befehl in Termius absenden, bis `>>> JETZT … einfügen` erscheint; (3) erst dann den Wert kopieren,
**verdeckt** einfügen, Enter. Die Befehle beginnen mit einem Leerzeichen. Dieses Leerzeichen gehört dazu.

**17. B1 Vorbereitung:**

```
 unset HISTFILE; HISTCONTROL=ignorespace
 umask 077; set -o noclobber
 cd ~/.config/centric-sicherung && ls -l
```

Sie sehen: Die Liste enthält **weder** `kopien.schluessel` **noch** `widerrufbuch-restic-passwort`.
Wenn eine davon dasteht, dann STOPP und melden (R2).

**18. B2 Kopienschlüssel K** (Eintrag „CENTRIC K …“):

```
 ~/centric-sicherung/geheimnis-anlegen.sh anlegen K
```

Sie sehen: `KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel`.

**19. B3 Widerrufbuch-Passwort W** (Eintrag „CENTRIC W …“, ein neuer, anderer Wert):

```
 ~/centric-sicherung/geheimnis-anlegen.sh anlegen W
```

Sie sehen: `KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort`.
Steht dort `W gleicht K` oder `gleicht dem Passwort der Sicherung der Ablage`: einen neuen Wert erzeugen und B3 einmal
wiederholen. Passiert es beim zweiten Mal wieder, dann STOPP und melden (R4).

**20. B4, nur bei S3-Ziel (sagt der Koordinator):** Zugang S. Schlüssel-ID und Geheimnis werden nacheinander **verdeckt**
abgefragt. Die Zeile ist lang, kopieren Sie sie ganz:

```
 if grep -q '^AWS_' widerrufbuch.env; then echo "S SCHON VORHANDEN, nichts geschrieben"; else IFS= read -rs -p '>>> JETZT Schlüssel-ID einfügen, Enter: ' I; echo; IFS= read -rs -p '>>> JETZT Geheimnis einfügen, Enter: ' G; echo; if [[ $I =~ ^[A-Za-z0-9]{16,64}$ && $G =~ ^[A-Za-z0-9/+=]{30,128}$ ]]; then printf 'AWS_ACCESS_KEY_ID=%s\nAWS_SECRET_ACCESS_KEY=%s\n' "$I" "$G" >> widerrufbuch.env && echo GESCHRIEBEN; else echo "ABBRUCH: Format unerwartet, nichts geschrieben"; fi; fi; unset I G
```

Sie sehen: `GESCHRIEBEN` oder `S SCHON VORHANDEN, nichts geschrieben`.

**21. B5 Prüfen ohne Anzeige:**

```
 ~/centric-sicherung/geheimnis-anlegen.sh pruefen
 stat -c '%a %n' widerrufbuch.env
 grep -c '^AWS_SECRET_ACCESS_KEY=' widerrufbuch.env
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

Ohne S3-Ziel steht in der letzten Zeile `0`. Weicht etwas ab, dann STOPP und melden (R5).

**22. B5 Gegenprobe K.** Erst absenden, dann den Wert **verdeckt** einfügen:

```
 ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe K
```

Sie sehen: `KONTROLLE K: GLEICH`. Bei `VERSCHIEDEN`: STOPP, „VERSCHIEDEN bei K“ melden (R3).

**23. B5 Gegenprobe W:**

```
 ~/centric-sicherung/geheimnis-anlegen.sh gegenprobe W
```

Sie sehen: `KONTROLLE W: GLEICH`. Bei `VERSCHIEDEN`: STOPP, „VERSCHIEDEN bei W“ melden (R3).

**24. B5 Gegenprobe S, nur bei S3-Ziel.** Das S-Geheimnis wird **verdeckt** abgefragt:

```
 IFS= read -rs -p '>>> JETZT S-Geheimnis noch einmal einfügen: ' S; echo; [ "$S" = "$(sed -n 's/^AWS_SECRET_ACCESS_KEY=//p' widerrufbuch.env)" ] && echo GLEICH || echo VERSCHIEDEN; unset S
```

Sie sehen: `GLEICH`.

**25. B6 Papierkopie** (nur wenn V8 so entschieden ist): Übertragen Sie die Werte aus dem **Passwortmanager** von Hand auf
ein Blatt, beschriftet mit „CENTRIC K/W, Datum“, und legen Sie es in den Tresor. Die Werte nie vom VPS abschreiben.
Einmal gegenprüfen: Gegenprobe wie in Schritt 22/23, dabei den Wert vom Papier von Hand eintippen. Sie sehen: `GLEICH`.

**26. B7 Abschluss.** Den Verlauf der Tastatur-Zwischenablage löschen (Gboard bzw. Samsung-Tastatur), dann:

```
 set +o noclobber
```

Danach die Termius-Sitzung schließen.

**Abbruchregeln (S6 §B):** Bei R1 bis R6 STOPP und nur die Zeile mit `ABBRUCH` bzw. `VERSCHIEDEN` melden. Ein eigener
neuer Versuch ist nur bei R4 erlaubt, und zwar einmal. War ein Wert sichtbar (Bildschirm, Chat, fremdes Gerät), melden
Sie das (R6).

**27.** Dem Koordinator die Kontrollzeilen K/W melden (Vorlage unten). Jetzt führt der Koordinator S6 §C aus. Warten auf
„weiter“.

---

## Teil 5: Modulprüfung (Blatt §7, nur nach Ansage)

**28.** Wer die Modulprüfung ausführt und wo, ist noch offen (Blatt §10, W-5). Der Koordinator sagt Ihnen Ort,
Arbeitsverzeichnis (derselbe Commit wie das Bündel, `90c04c40`) und wie Sie den Faktornachweis bekommen. Ohne diese
Ansage überspringen Sie Teil 5. Davor prüft der Koordinator, dass die Tagessicherung gelaufen ist.

**29.** Den Host bestätigen:

```
export MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de
```

**30.** Den Faktornachweis **verdeckt** übernehmen (er gilt 15 Minuten):

```
read -rs CENTRIC_ZWEIFAKTOR_NACHWEIS
```

```
export CENTRIC_ZWEIFAKTOR_NACHWEIS
```

**31.** Die Prüfung starten. Der Verwalterschlüssel wird **verdeckt** abgefragt; fügen Sie ihn aus dem Passwortmanager
ein:

```
node werkzeug/modulpruefung.mjs \
  --basis https://app.centric-dienstplanung.de \
  --schluessel-stdin \
  --zustand ~/modulpruefung-$(date +%F).json
```

Sie sehen: eine Tabelle mit **0** `FEHLGESCHLAGEN`. `übersprungen` darf nur zweimal vorkommen, bei `objektbericht` und
`kontimodelle`, jeweils für „Daten“.
Bei einem `FEHLGESCHLAGEN`, einem Lauf über 20 Minuten oder dreimal 429 hintereinander gilt: STOPP und melden.

**32.** Aufräumen. Betreibercode und Code werden **verdeckt** abgefragt:

```
read -rs MODULPRUEFUNG_BETREIBERCODE
```

```
read -rs MODULPRUEFUNG_ZWEIFAKTOR
```

```
export MODULPRUEFUNG_BETREIBERCODE MODULPRUEFUNG_ZWEIFAKTOR
```

```
node werkzeug/modulpruefung.mjs \
  --basis https://app.centric-dienstplanung.de \
  --aufraeumen ~/modulpruefung-$(date +%F).json
```

Sie sehen: In der Betreiberkonsole steht danach kein Raum `ZZ-MODULPRUEFUNG` mehr.

**33.** Die Variablen entfernen:

```
unset CENTRIC_ZWEIFAKTOR_NACHWEIS MODULPRUEFUNG_BESTAETIGT
```

```
unset MODULPRUEFUNG_BETREIBERCODE MODULPRUEFUNG_ZWEIFAKTOR
```

Danach die Zwischenablage leeren.

---

## Teil 6: Live-Prüfliste, Ihre Zeilen (Blatt §8 und §13)

Alles läuft nur im Prüfbetrieb mit erfundenen Namen. Den Prüfbetrieb und die Reihenfolge nennt der Koordinator. Zu
jeder Zeile melden Sie Uhrzeit, Rolle und Ergebnis in einem Satz, ohne Codes.

**34. Z9** Melden Sie sich ab und wieder an, mit dem neuen Code und TOTP. Danach einmal mit falschem TOTP versuchen.
Sie sehen: Mit TOTP öffnet sich die Konsole. Mit falschem TOTP gibt es eine Absage, die nicht sagt, welcher Teil falsch
war.

**35. Z15** Öffnen Sie in der Betreiberkonsole Mandanten, Selbststarts, Demozugänge und Adressänderungen.
Sie sehen: Jede Liste lädt ohne Fehler, die Selbststartliste zeigt keine Codes.

**36. Z11** In der Betreiberkonsole „Selbststarts“ öffnen. Sie sehen: genau 1 aktiver Betreibercode und kein Hinweis.
Legen Sie keinen zweiten Betreibercode an.

**37. Z16** Öffnen Sie Rechnungen, Tarife und Rechner. Rechnen Sie im Rechner mit erfundenen Zahlen, etwa 25 Personen.
Sie sehen: Beträge nach der Preisversion. Es entsteht keine Rechnung.

**38. B9** Öffnen Sie in der Betreiberkonsole `/lage`. Sie sehen: Stufen ohne Raumnamen und ohne Personendaten.

**39. R17** Rufen Sie als Betreiber `/api/hilfe/status` auf. Sie sehen: 403.

**40. Z18 und F1, nur nach Ansage:** Den Prüfraum legen Sie nach Ansage an. Für F1 stellen Sie in der Konsole einen
Leitungszugang ohne Person aus. Den Prüfraum löschen Sie am Ende über die Konsole.
Sie sehen: Die Konsole verlangt eine Bestätigung. Danach ist der Raum weg und seine Codes werden abgewiesen.

**41. 13.1, nur nach Ansage:** Den Tarifwechsel-Weg gegen den Prüfbetrieb prüft der Koordinator mit Ihnen. Sie sehen:
404, und nichts ist angelegt.

**42. B8** Den Probealarm sendet der Koordinator nur nach Absprache mit Ihnen. Danach bestätigen Sie den Eingang im
Kanal mit Uhrzeit. Im externen Uptime-Dienst sehen Sie `/gesund` mit 200.

**43. Nur nach Ansage, ohne Befehl hier:**
- **Z11 (LP)**: Das Notfallverfahren aus dem Incident-Runbook §15 sprechen Sie mit dem Koordinator durch. Es wird nichts
  ausgeführt.
- **B6**: Die Wiederherstellungsprobe auf einer Kopie macht der Koordinator mit Ihnen, erst nach Teil 4.
- **B5**: Den Nachlauf E-20 starten Sie nur nach eigener Ansage.
- **Z14**: entfällt, weil der Schalter aus bleibt.

**44.** Jetzt trägt der Koordinator die Belege ein (Blatt §8 und §9). Warten auf „weiter“. Damit ist E-8 für Sie fertig.

---

## Nur auf Bitte des Koordinators: Inventur (nur lesend)

Die Inventur ändert nichts. Sie folgt [INVENTUR-KONSOLE.md](INVENTUR-KONSOLE.md) §2 (IONOS-Remotekonsole als `root`).
`<ref>` ist der Bündel-Commit `90c04c405787`. Die Befehle 1 und 2 bleiben bewusst eine lange Zeile. Ihre Zeichenzahl
ist eine Kontrolle (113 bzw. 88 Zeichen).

```
s=$(curl -fsSL https://raw.githubusercontent.com/rinats-png/dienstplaner/90c04c405787/deploy/inventur-konsole.sh)
```

```
printf %s "$s" | sha256sum | grep -c '^35537e94d2287ff7c024c98d31aa060f'
```

Sie sehen: `1`. Bei `0` geben Sie Befehl 2 nicht ein, sondern STOPP.

```
printf %s "$s" | sha256sum | grep -q '^35537e94d2287ff7c024c98d31aa060f' && bash -c "$s"
```

Sie sehen als erste Zeile `Dieses Skript ändert nichts.` und als letzte `PRUEFCODE …`.

```
unset s
```

Melden Sie die Statuszeilen mit `PRUEFCODE`.

---

## Rückmeldung (genau diese Zeilen, ohne Geheimnisse)

Schreiben Sie die Zeilen ab oder kopieren Sie sie als Text. Schicken Sie nie einen Screenshot, auf dem ein Wert zu sehen
sein könnte.

```
S4 zugaenge-erneuern.py beginnt mit 7d63626f: ja/nein
E8 JA Verwalter: 1 aktiv, mit Faktor
E8 JA Betreiber (<Raum>): 1 aktiv
E8 OFFEN Ursprungsschlüssel gesetzt
E8 Verwalterschlüssel gültig bis <Datum>
E8 Anmeldung neuer Code + Betreiber neu: ja/nein
E8 alte App-Einträge gelöscht: ja/nein
S12 Quellcommit beginnt mit 90c04c40: ja/nein
S16 geheimnis-anlegen.sh beginnt mit e478ec54: ja/nein
B2 KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel
B3 KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort
B4 ja/nein
B5 K-W VERSCHIEDEN · W-ABLAGE VERSCHIEDEN · S 1/0
B5 Gegenproben K GLEICH · W GLEICH (· S GLEICH)
B6 ja/nein · B7 erledigt
MP bestanden <n> · fehlgeschlagen 0 · übersprungen 2
MP aufgeräumt, kein ZZ-MODULPRUEFUNG: ja/nein
LP Z9 Z15 Z11 Z16 B9 R17: je <UTC> <Ergebnis>
```
