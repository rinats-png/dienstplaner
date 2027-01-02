# Modulprüfung der zwölf Branchenmodule – Ablauf nach E-8 (W64)

Grundlage: Betreiberentscheidung 04.12.2026 11:00, Nr. 3. Alle zwölf Branchenmodule werden in autorisierten, **synthetischen**
Prüfbetrieben geprüft: Rollen, Rechte, Datenisolation, Bedienabläufe, Modulschalter und Paketzuordnung. Die technische
Freischaltung aller vier Pakete ist für diese Prüfbetriebe genehmigt, aber **keine Buchung**, keine Rechnung und keine
kommerzielle Freigabe.

Werkzeug: `werkzeug/modulpruefung.mjs`. Lokale Abnahme: `pruefungen/w64-modulpruefung.test.js` (frischer `node server.mjs`,
Wegwerf-Ablage, synthetische Schlüssel).

**Gegen Staging oder Produktion führt das Werkzeug nur der Betreiber aus, und erst nach E-8.** Die Entwicklung hat es nur lokal
ausgeführt.

## 1. Was geprüft wird

Das Werkzeug legt fünf Prüfbetriebe an, jeweils mit den Personen Leitung, Planung und Beschäftigte und dem Namen
`ZZ-MODULPRUEFUNG <paket>`:

- je einen für Sicherheit, Pflege, Klinik und Industrie;
- einen ohne Paket, für Isolation und Paketgrenze. Das ist der eigene Raum des Prüfbetreibers.

Die Ausgabe ist eine Tabelle Modul × Prüfung mit den Werten `bestanden`, `FEHLGESCHLAGEN` und `übersprungen`. Der Exitcode ist 0
nur, wenn nichts fehlgeschlagen ist.

| Prüfung | Inhalt |
|---|---|
| Paket | Das Modul ist im Betrieb seines Pakets gebucht. Klinik enthält Pflege (P-4/W54): Die Pflegemodule laufen auch im Klinik-Betrieb, der „pflege“ nicht zusätzlich bucht. Klinik-Module wirken im Pflege-Betrieb auch eingeschaltet nicht (403). Im Betrieb ohne Paket wirkt kein Modul (403). |
| Aus vorher | Vor dem Einschalten werden Moduldaten mit 403 abgewiesen und nicht gespeichert; das Wachbuch (`POST /api/wachbuch`) antwortet mit 403. |
| Rollen | Planung und Beschäftigte schicken einen Schalter mit. Der gespeicherte Schalter bleibt unverändert. |
| Einschalten | Die Leitung schaltet ein: 200, `eingeschaltetAm` setzt der Server. Mitbestimmungspflichtige Module (Wachbuch, Objektbericht) werden ohne Grundlage abgewiesen; mit Grundlage ist die Bestätigung durch die Leitung vermerkt. |
| Daten | Bei wirkendem Modul wird eine synthetische Probe über den Schreibweg gespeichert. Beim Wachbuch trägt eine eingeteilte Beschäftigte über `POST /api/wachbuch` ein. |
| Sicht | Beschäftigte lesen den Betrieb (200), ohne die Mitbestimmungsgrundlage. |
| Isolation | Kein anderer Prüfbetrieb sieht Daten oder Namen dieses Betriebs. |
| Ausschalten | Die Leitung schaltet aus; in umgekehrter Reihenfolge, damit abhängige Module zuerst ausgehen. Eine neue Änderung an den Moduldaten wird danach mit 403 abgewiesen; was gespeichert ist, bleibt lesbar. |
| Maske | Die Oberfläche des Moduls ist im Quelltext dieses Stands registriert (`src/module/index.js`), und die App-Hülle unter der Basis-URL antwortet mit 200. Die Bedienung im Browser deckt `e2e/branchenmodule-ablauf.spec.mjs` und `e2e/branchenmodule-rest.spec.mjs` ab. |

**übersprungen** ist erwartet nur bei „Daten“ für Objektbericht und Kontimodelle. Beide haben keine eigenen Moduldaten: Sie
rechnen bzw. zeigen über vorhandene Daten. Lokal ergibt das 106 bestanden · 0 fehlgeschlagen · 2 übersprungen.

Davor prüft der Abschnitt „Vorbereitung“:

- Anlage und Anmeldung;
- Freischaltung: `pakete = [paket]`, ohne `paketZustimmungen` und ohne `paketGrundlage`;
- der Betrieb ohne Pilot bucht nichts;
- Klinik bucht Pflege nicht zusätzlich;
- die Preisquelle rechnet Klinik + Pflege wie Klinik allein;
- kein Paket ist buchbar.

## 2. Freischaltung ohne Buchung (E-6, W12/W13)

Die Pakete stehen in Zustand 3, und `PAKET_FREIGABEN` ist leer. Zubuchen geht nur mit **Pilot**: `preisgestaltung.pilot` mit
Grund, gesetzt nur vom Betreiber. Das bedeutet „freigeschaltet, nicht berechnet“. Das Werkzeug gibt `pakete` und den Pilot beim
Anlegen des Prüfbetriebs mit (`POST /api/bestand-anlegen`). Dort gilt dieselbe Paketregel wie beim Betreiber-PUT
(`paketfelderGeprueft`, G9), und Pilot-Tag und -Herkunft setzt der Server.

Das Werkzeug legt nichts davon an:

- keine `paketZustimmungen`;
- keine `paketGrundlage`;
- keinen Wechsel der Preisversion;
- keine Rechnung.

Ein Weg, der nur über eine Buchung freischaltet, wurde nicht gebraucht.

## 3. Benötigte Zugänge (keine Werte in Dokumenten, Tickets oder Protokollen)

| Variable | Wofür |
|---|---|
| Verwalterschlüssel | Legt den Betreiberzugang der Prüfung über `/einrichten` an (eigener neuer Raum `r-…`). Gegen Staging oder Produktion **nur** verdeckt über `--schluessel-stdin` (F14b, unten). `CENTRIC_ADMIN` aus der Umgebung nimmt das Werkzeug nur gegen 127.0.0.1/localhost an. |
| Code des Verwalterfaktors | Der aktuelle Code aus der Authenticator-App des Verwalterschlüssels. Die zweite verdeckte Abfrage von `--schluessel-stdin` (F34, unten). Er geht mit dem einen Aufruf von `/einrichten` hinaus. Ein Nachweis (`CENTRIC_ZWEIFAKTOR_NACHWEIS`) wird nicht mehr gebraucht; gegen eine fremde Basis lehnt das Werkzeug ihn aus der Umgebung ab. |
| `MODULPRUEFUNG_BESTAETIGT` | Muss genau den Host der Basis-URL nennen (z. B. `app.centric-dienstplanung.de`). Ohne diese Bestätigung läuft das Werkzeug nur gegen 127.0.0.1/localhost. Kein Geheimnis. |
| Betreibercode und TOTP-Code | Nur zum Aufräumen (§5): ein Betreiberzugang des Betreibers und der aktuelle Code seines zweiten Faktors, verdeckt über `--zugang-stdin`. `MODULPRUEFUNG_BETREIBERCODE` und `MODULPRUEFUNG_ZWEIFAKTOR` aus der Umgebung gelten nur lokal. |

Den zweiten Faktor des frisch angelegten Prüf-Betreiberzugangs richtet `werkzeug/betreiber-faktor-vorlauf.mjs` beim ersten
Anmelden ein; das Werkzeug importiert ihn selbst. Das Geheimnis bleibt im Speicher des Laufs. **Am Ende des Laufs sperrt das
Werkzeug diesen Betreiberzugang und alle Zugänge in seinem Raum** (`POST /api/zugang-sperren`, ein Aufruf). Die Sitzungen enden
damit. So bleiben keine dauerhaft gültigen privilegierten Zugangsdaten zurück (F34).

Dasselbe gilt für jeden anderen Ausgang, sobald der Zugang angelegt ist: Abbruch, unerwarteter Fehler, Netzfehler, Strg-C
(Exit 130) und SIGTERM. Das Werkzeug versucht die Sperre genau einmal, ohne Schleife. Gelingt sie nicht, oder gibt es noch keine
Sitzung (die Anmeldung scheiterte), meldet es `FEHLGESCHLAGEN: Zugang offen — Raum <Kennung> in der Betreiberkonsole sperren`
und endet nicht mit 0. Dann den Zugang in der Betreiberkonsole sperren oder den Raum mit `--aufraeumen` löschen. Nur ein harter
Abbruch (`kill -9`, Stromausfall) lässt keinen Ausgang mehr zu; dann gilt dieselbe Meldung sinngemäß, der Raum steht in der
Zustandsdatei.

Codes, Token und Schlüssel erscheinen weder in der Ausgabe noch in der Zustandsdatei; sie werden geschwärzt. In der
Zustandsdatei stehen nur Basis, Zeitpunkt und Raumkennungen.

**Eingabeweg von Verwalterschlüssel und Faktorcode (F14b, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md);
F34, [ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md](ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md)):**

- `--schluessel-stdin` fragt zuerst den Verwalterschlüssel, dann den aktuellen Code seines zweiten Faktors ab
  (`werkzeug/verdeckte-eingabe.mjs`). Am Terminal läuft das im Rohmodus ohne Echo, die Aufforderungen gehen auf stderr. Ohne
  Terminal gelten die ersten zwei Zeilen von stdin, etwa aus dem Passwortmanager per Pipe oder über einen Dateideskriptor
  (`0<&3`).
- Der Code geht mit dem **einen** Aufruf von `/einrichten` hinaus, der den Prüf-Betreiberzugang anlegt. Es gibt keinen
  Nachweis und keinen zweiten Aufruf.
- Beide Werte stehen nie in einem Argument, einer URL, einer Umgebungsvariable, der Shell-Historie, in Ausgabe, Zustandsdatei,
  Protokoll, Chat oder Projektdatei.
- **Grenze:** Die Eingabe liegt als Puffer vor und wird nach dem Umwandeln mit Nullen überschrieben. Eine JavaScript-Zeichenkette
  lässt sich nicht gezielt überschreiben. Das Werkzeug gibt seine Referenz deshalb direkt nach dem Aufruf von `/einrichten` auf.
  Nur die Schwärzungsliste der Ausgabe hält die Werte noch, bis der Prozess endet.
- Gegen eine fremde Basis bricht das Werkzeug ab (Exit 2), wenn `CENTRIC_ADMIN`, `CENTRIC_ZWEIFAKTOR_NACHWEIS`,
  `MODULPRUEFUNG_BETREIBERCODE` oder `MODULPRUEFUNG_ZWEIFAKTOR` in der Umgebung stehen. Es bricht auch ab, wenn der Faktorcode in
  der verdeckten Eingabe fehlt. Die Werte wiederholt es dabei nie.
- Es bleibt bei synthetischen Prüfbetrieben (`ZZ-MODULPRUEFUNG`) und der Bestätigung des Hosts. Fehlendes Staging wird nicht
  durch unkontrollierte Produktionsprüfungen ersetzt.

## 4. Ablauf (Betreiber, nach E-8)

1. Prüfen, dass die Sicherung des Tages gelaufen ist (`docs/BETRIEB-SICHERUNG.md`). Das Werkzeug legt nur neue Räume an und
   ändert keine bestehenden. Einen Rückweg gibt es trotzdem.
2. Arbeitsstand: derselbe Commit wie das ausgelieferte Bild. Die Maskenprüfung liest den Quelltext.
3. Staging zuerst, dann die Produktion; je Ziel ein eigener Lauf:

   ```sh
   MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de node werkzeug/modulpruefung.mjs \
     --basis https://app.centric-dienstplanung.de --schluessel-stdin --zustand ~/modulpruefung-$(date +%F).json
   # fragt: „Verwalterschlüssel (verdeckt …)“ — aus dem Passwortmanager einfügen, Enter; danach Zwischenablage leeren
   # fragt: „Code des Verwalterfaktors (6 Ziffern, verdeckt …)“ — aktuellen Code aus der App eintippen, Enter
   ```

   `MODULPRUEFUNG_BESTAETIGT` steht nur vor diesem einen Befehl. Es ist kein Geheimnis und bleibt nicht in der Shell.
4. Die Tabelle ablegen; es sind keine Werte enthalten. Erwartet werden 0 `FEHLGESCHLAGEN`, `übersprungen` nur wie in
   Abschnitt 1, und die Zeile „Betreiberzugang der Prüfung gesperrt“.
5. Nichts zu entfernen: Verwalterschlüssel und Faktorcode waren nie Variablen. Wird der Faktorcode abgelehnt (abgelaufen oder
   schon verwendet), bricht das Werkzeug vor jeder Anlage ab. Dann mit dem nächsten Code neu starten.

**Mitwirkung des Betreibers (F34), was bleibt:**

1. Die Tagessicherung bestätigen (Schritt 1).
2. Den einen Befehl aus Schritt 3 starten, im Arbeitsstand desselben Commits wie das Bild.
3. Den Verwalterschlüssel verdeckt einfügen und die Zwischenablage leeren.
4. Den aktuellen Code des Verwalterfaktors verdeckt eintippen.
5. Die Tabelle ablegen.

Optional und später: den verbliebenen, zugangslosen Raum des Prüfbetreibers löschen (§5). Ein Nachweis, ein `curl`, ein `export`
oder ein zweites Fenster werden nicht gebraucht. Ohne Verwalterschlüssel und Faktor geht es nicht: Nur sie berechtigen zum
Anlegen eines Prüfbetreibers, und neue dauerhafte Zugangsdaten sollen nicht entstehen.

Das Werkzeug geht mit den Bremsen des Servers um. Bei 429 wartet es die angesagte Zeit ab, höchstens dreimal je 120 s, statt
sie zu umgehen. Ein Lauf braucht 20 Minuten oder weniger; sonst muss sich der Betreiber zum Löschen neu anmelden (Frische der
Sitzung).

## 5. Aufräumen

- Am Ende eines Laufs löscht das Werkzeug die vier Paket-Prüfbetriebe (`POST /api/raum-loeschen`). Dabei fallen auch deren
  Zugänge und Sitzungen weg. Danach sperrt es seinen eigenen Betreiberzugang und alle Zugänge in dessen Raum (§3). In der
  Zustandsdatei steht danach nur noch dieser Raum des Prüfbetreibers (Paket „ohne“), ohne einen gültigen Zugang. Ein Betreiber
  kann seinen eigenen Raum nicht selbst löschen.
- Löschen mit einem Betreiberzugang des Betreibers. Betreibercode und TOTP-Code werden verdeckt abgefragt (F34):

  ```sh
  MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de node werkzeug/modulpruefung.mjs \
    --basis https://app.centric-dienstplanung.de --aufraeumen ~/modulpruefung-<Tag>.json --zugang-stdin
  ```

  Damit sind auch der gesperrte Prüf-Betreiberzugang und sein Faktor gelöscht. Alternativ geht das in der Betreiberkonsole
  („Raum löschen“ mit der Raumkennung aus der Zustandsdatei), ohne Kommandozeile.
- `--aufraeumen` löscht nur Prüfräume: Vor jedem Löschen fragt es die Zugangsübersicht des Raums beim Server ab
  (`GET /api/zugaenge-uebersicht`). Gelöscht wird nur, wenn **alle** Zugänge des Raums die Marke `ZZ-MODULPRUEFUNG` tragen.
  Ein Raum mit anderen Zugängen bleibt stehen und wird als `OFFEN … kein Prüfraum` gemeldet (Exit 1). Eine vertippte oder
  vertauschte Kennung in der Zustandsdatei löscht also keinen Kundenraum. Die Übersicht zählt wie das Löschen in die Bremse
  für Zugänge (10 je 10 Minuten je Betreiber); bei mehr als fünf Räumen in der Zustandsdatei in zwei Durchgängen aufräumen.
- Mit `--zugang-stdin` ist der TOTP-Code Pflicht. Eine leere zweite Zeile bricht mit Exit 2 ab, ohne Anmeldung. So entsteht beim
  Aufräumen nie ein neuer Faktor.
- Bricht ein Lauf ab, stehen alle schon angelegten Räume in der Zustandsdatei; `--aufraeumen` löscht sie. Den Betreiberzugang hat
  der Lauf dann bereits gesperrt (§3), sonst steht die Meldung „Zugang offen“ in der Ausgabe. Code und Faktorgeheimnis dieses
  Zugangs kannte nur der beendete Prozess.
- Mit `--behalten` bleiben alle fünf Räume für eine Sichtprüfung im Browser stehen; danach `--aufraeumen`. Der Betreiberzugang
  der Prüfung und die Zugänge seines Raums sind trotzdem gesperrt. Die Zugänge der vier Paketräume bleiben bis zum Löschen der
  Räume bestehen. Es sind keine Betreiberzugänge, und ihre Codes kannte nur der Lauf.
- Kontrolle: Die Betreiberkonsole zeigt keinen Raum mit `ZZ-MODULPRUEFUNG` mehr.

## 6. Grenzen

- Die Ablaufschritte im eingefrorenen E-8-Bündel (`ABLAUF-E8-DEPLOY.md` Schritt 7, `E8-SMARTPHONE-ANLEITUNG.md` Teil 5) sind
  unverändert. Sie nennen noch den Nachweis und Codes als Umgebungsvariablen und sagen deshalb „überspringen“. Maßgeblich für
  den Nachweisweg ist dieser Abschnitt (F34). Ein Lauf nach der alten Fassung bricht gegen eine fremde Basis mit Exit 2 ab,
  ohne etwas anzulegen.

- Nur synthetische Namen (`ZZ-MODULPRUEFUNG …`, Personen `ZZ Pruefung-…`). Keine echten Personen, keine E-Mail-Adressen, keine
  E-Mail an Kunden.
- Kein Live-Schalter wird geändert; alle Schalter bleiben, wie sie sind. Der Modulstatus in der Registry ist „vorläufig“, und das
  Werkzeug setzt ihn nicht.
- Kein realer Vertrag wird berührt: nur eigens angelegte Räume, keine Buchung, keine Preisversion, keine Rechnung.
- Ohne `MODULPRUEFUNG_BESTAETIGT` ist eine fremde Basis gesperrt (Exitcode 2).

## 7. Vor der Auslieferung gegen den Kandidaten (W236, ohne Betreibergeheimnisse)

Grundlage: [E-DEPLOY-1-ENTWURF-2026-12-07.md](E-DEPLOY-1-ENTWURF-2026-12-07.md) §5 Schritt 1. Ein Befehl aus einem
Checkout, der das Prüfwerkzeug enthält; der Commit muss in diesem Repository vorhanden sein:

```sh
node werkzeug/modulpruefung-kandidat.mjs --commit <sha> --ergebnis /pfad/abnahme.json
```

**Kandidat und Werkzeug sind getrennt.** Geprüft wird genau `<sha>` (Vorgabe `HEAD`), nie ein Arbeitsbaum: `git archive` in
ein Wegwerfverzeichnis, jede Datei gegen den Baum des Commits verglichen, `.env*` und `.npmrc` entfernt, git ohne geerbte
Umgebung. Danach `npm ci --ignore-scripts` nur nach dem `package-lock.json` des Kandidaten (einziger Netzzugriff:
öffentliche Registry). Prüfwerkzeug und Erwartungen stammen aus dem aufrufenden Checkout; Masken, Preisquelle und
Buchbarkeit werden am Kandidaten gelesen. Fehlt dem Kandidaten eine Schnittstelle, die das Werkzeug braucht, ist das rot.

**Was passiert:** Oberfläche des Kandidaten in ein Wegwerfverzeichnis bauen; dessen `server.mjs` mit `NODE_ENV=production`,
leerer Ablage, zufälligem Verwalterschlüssel und Pfeffer und bereinigter Umgebung starten; alles in einem Netzraum nur mit
loopback (`unshare`, oder der Aufrufer ist schon so abgeschottet); darin `werkzeug/modulpruefung.mjs --quelle <Kandidat>`; Server
beenden, Wegwerfverzeichnis löschen. Persönliche Zugänge, Codes oder Faktoren werden nicht gebraucht und nicht angenommen.
Es gibt kein Argument für ein Ziel. Frist 25 Minuten.

**Ergebnis:** letzte Zeile `ABNAHME <JSON>`, dasselbe in `--ergebnis`. `--ergebnis` ersetzt nur Dateien, die dieses Werkzeug geschrieben hat (Kennung `werkzeug`); eine solche alte
Datei wird auch bei Exit 2 entfernt, eine fremde Datei bleibt und führt zu Exit 2. Exit 0 und
`gruen: true` nur, wenn alle Pflichtprüfungen bestanden haben; Exit 1 rot; Exit 2 falscher Aufruf. Eine fehlende Datei ist rot.

| Pflichtprüfung | Rot, wenn |
|---|---|
| `werkzeugstand` | `werkzeug/`, `server/` oder `src/` des aufrufenden Checkouts nicht sauber |
| `kandidat` | Commit unbekannt oder Archiv weicht vom Baum des Commits ab |
| `abhaengigkeiten` | `package-lock.json` fehlt, nennt Quellen außerhalb der Registry oder ohne Prüfsumme, oder `npm ci` scheitert |
| `netzsperre` | es gibt eine Netzschnittstelle außer loopback |
| `bau`, `serverstart` | Bau oder Start scheitert |
| `ohne_anmeldung`, `verwalter_falsch` | geschützter Weg bzw. falscher Verwalterschlüssel wird nicht abgewiesen |
| `verwalter_ohne_faktor`, `betreiber_ohne_faktor` | ohne zweiten Faktor wird nicht mit 403 `einrichten` abgewiesen |
| `modulpruefung` | nicht genau 12 × 9: 106 bestanden, 2 übersprungen (nur „Daten“ von Objektbericht und Kontimodelle), Vorbereitung 25/0, Prüfzugang gesperrt |
| `server_beendet`, `aufgeraeumt` | Server endete von selbst bzw. Wegwerfverzeichnis blieb |

Wo unprivilegierte Netzräume gesperrt sind (z. B. Ubuntu mit AppArmor-Beschränkung, GitHub-Runner) und der Aufrufer nicht
selbst abgeschottet ist, ist das Ergebnis rot (`netzsperre` nicht ausgeführt). Einen Schalter dagegen gibt es nicht.
Wird der äußere Prozess hart getötet (`kill -9`), bleiben das Wegwerfverzeichnis `centric-kandidat-*` und unter Umständen die
abgeschotteten Kindprozesse zurück.

**Damit nicht belegt:**

- Das **Container-Image**: nicht gebaut, nicht gestartet (kein Docker-Zugriff in der Entwicklung). Node-Fassung des Bildes
  (22) gegen die lokale, Alpine-Pakete, `.dockerignore`/`COPY`-Liste (eine im Bild fehlende Datei fällt nicht auf), der
  Server läuft mit allen Paketen statt `--omit=dev`, Paketskripte laufen nicht. Der in §5 verlangte Lauf gegen das Kandidatenimage bleibt offen und gehört zum Tor.
- Produktivdaten, Datenformat und Migration, Rückweg; die `.env` der Produktion (alle Schalter laufen hier mit Vorgabe).
- Caddy, TLS, Kopfzeilen am Proxy, Containerhärtung, Ressourcen.
- Mail, Push, Webhooks und andere Außenwege (ohne Netz und ohne Zugangsdaten).
- Bedienung im Browser: „Maske“ prüft Registrierung im Quelltext und eine erreichbare App-Hülle.
- Persönliche Zugänge und die bestehenden Faktoren der Produktion.
- **Schutz gegen einen böswilligen Kandidaten:** Bau und Server des Kandidaten laufen unter demselben Benutzer wie das
  Prüfwerkzeug, mit Zugriff auf dessen Dateien. Gesperrt ist nur das Netz. Dass das Werkzeug dem Tor gehört (eigene
  Rechte), ist damit nicht erfüllt (E-DEPLOY-1 §2 U5, U9, U10).
- Die Live-Prüfung mit echtem Betrieb nach dem Wechsel (§5 Schritt 2, §§3–5 oben) bleibt nötig.
