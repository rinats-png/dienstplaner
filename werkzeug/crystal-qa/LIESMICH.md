# Crystal-QA: Qualitätswerkzeug für die Designmigration Crystal 1.5

Alles läuft nur lokal und nur über Loopback (127.0.0.1): Chromium mit `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"`, Anfragen nach außen werden zusätzlich abgebrochen und gezählt (Manifest: `externeAnfragenAbgebrochen`). Kein Push, kein Deployment, kein Docker, keine geschützten Pfade. Bilder und Ergebnisse liegen nicht im Repository, sondern in einem Ordner außerhalb (`<Ablage>`, Umgebungsvariable `CENTRIC_QA_ABLAGE`, ohne Standardwert; fehlt sie, bricht das Werkzeug mit Exit-Code 2 ab). Das Designpaket (Ordner mit `vorschau/` und `ansichten.tsv`) kommt aus `CENTRIC_QA_PAKET` (`<Paket>`), ebenfalls ohne Standardwert.

Voraussetzung: Node 22 im `PATH` (ein `PATH`-Eintrag mit Leerzeichen immer in Anführungszeichen setzen), ein echtes `node_modules` im Worktree (kein Verweis auf einen anderen Ordner). Alle Bildläufe starten sich selbst unter `flock -s /tmp/stabil-messung.lock nice -n 19` (ein schwerer Prozess zur Zeit, ein Chromium).

## Matrix

| Achse | Werte |
|---|---|
| Ansichten (8) | `start`, `monat`, `woche`, `antraege`, `darstellung` (Einstellungen/Darstellung), `nav-ausgeklappt`, `nav-eingeklappt`, `kopf` (Logo/Kopf, Ausschnitt 720x160) |
| Themen (2) | `light` (Crystal 1.5 Light, IST „hell“), `midnight` (Midnight Amber, IST „dunkel“) |
| Viewports (6) | `desktop-1440x900`, `tablet-quer-1024x768`, `tablet-hoch-768x1024`, `phone-hoch-390x844`, `phone-quer-844x390`, `zoom200-1280x800` (Fenster 640x400 CSS-px bei Skala 2 = 200 % Zoom, Bild 1280x800) |
| Modi (4) | `normal`, `kontrast` (Referenz: Klasse `.reading`; IST: Einstellung Erhöhter Kontrast), `bewegung` (`prefers-reduced-motion`, IST zusätzlich Einstellung), `dicht` (nur IST; die Paketvorschau hat keinen Dichte-Modus) |

IST: 8 x 2 x 6 x 4 = 384 Bilder; Referenz: 8 x 2 x 6 x 3 = 288 Bilder. Dateiname `<ansicht>__<thema>__<viewport>__<modus>.png`, dazu `manifest.json` mit SHA-256, Maßen, Chromium-Version, Quelle (Commit bzw. Paket), Bedingungen und Fehlern. Die Zuordnung Referenz-ID zu CENTRIC-Ansicht steht in `zuordnung.json` (Katalog-ID der Paketvorschau, Hash, Aktion; CENTRIC-Kennung aus `src/app/navigation.js`, Aktion; Bemerkungen zu bekannten Lücken, z. B. keine Seitenleiste ab 1025 px in der heutigen Anwendung).

## Befehle

```
cd <Worktree>                                  # Worktree mit node_modules, Node 22 im PATH
export CENTRIC_QA_ABLAGE=<Ablage> CENTRIC_QA_PAKET=<Paket>

# (a) Referenz-Screenshots aus dem Designpaket (eigener lokaler Server, kein Python nötig)
node werkzeug/crystal-qa/referenz-bilder.mjs                       # -> <Ablage>/referenz/

# (b) Screenshots der echten Anwendung eines Worktrees (isoliert über werkzeug/isoliert.sh, synthetische Demo-Daten)
node werkzeug/crystal-qa/ist-bilder.mjs <Worktree> [--aus <Ordner>]   # Vorgabe: <Ablage>/ist-<Kurz-Commit>/

# (c) Vergleichsseite aus zwei Bildordnern
node werkzeug/crystal-qa/vergleich-bauen.mjs <Referenzordner> <Bilderordner> [--aus <Ordner>] [--schwelle 0.1]
#   -> <aus>/index.html per Doppelklick (file://) öffnen

# (d) lokale Vorschau der Anwendung und der Referenz
werkzeug/crystal-qa/vorschau-starten.sh <Worktree> [Port]   # Vorgabe 4173; Startseite auf Port+1
werkzeug/crystal-qa/vorschau-beenden.sh

# Werkzeugtest
npx vitest run pruefungen/crystal-qa-werkzeug.test.js
```

Filter für (a) und (b): `--ansichten start,monat --themen light --viewports phone-hoch-390x844 --modi normal,kontrast` (Unbekanntes wird abgewiesen). Nützlich für schnelle Stichproben: eine Ansicht, ein Thema, ein Viewport sind etwa 30 s.

Vorbereitung und Laufzeit des IST-Laufs: Bau der Oberfläche in ein Wegwerfverzeichnis, Server auf 127.0.0.1 mit Wegwerf-Datenordner und Zufallsschlüsseln, Betreiber und Demo-Bestand (erfundene Personen) wie `e2e/global-setup.mjs`, danach Anmeldung als synthetische Leitung. Die Uhr steht auf Dienstag, 15.12.2026, 10:00 Berlin (wie die Referenz, läuft danach weiter; Sekundenangaben in der Oberfläche können sich zwischen Läufen um wenige Pixel unterscheiden). Persönliche Modi werden über die echten Einstellungen gesetzt (Farbstimmung, Dichte, Erhöhter Kontrast, Bewegung reduzieren). Der Arbeitsbaum des Worktrees bleibt unverändert; die Zwischenablage liegt unter `e2e/ergebnisse/` (dort ignoriert) und wird danach entfernt. Ein Lauf der vollen Matrix dauert etwa 25 bis 30 Minuten (IST) bzw. 20 Minuten (Referenz).

## Basislinie gegen Implementierung vergleichen

1. Basislinie (vorher) liegt unter `<Ablage>/basis-09b7ec13/` (Kandidat 09b7ec13, unveränderte Anwendung).
2. Nach Änderungen am Worktree der Pilotimplementierung: `node werkzeug/crystal-qa/ist-bilder.mjs <Worktree-Pilot> --aus <Ablage>/ist-<Name>`.
3. Zwei Vergleiche bauen: Referenz gegen Basislinie und Referenz gegen Implementierung:
   ```
   node werkzeug/crystal-qa/vergleich-bauen.mjs <Ablage>/referenz <Ablage>/basis-09b7ec13 --aus <Ablage>/vergleich-basis
   node werkzeug/crystal-qa/vergleich-bauen.mjs <Ablage>/referenz <Ablage>/ist-<Name>      --aus <Ablage>/vergleich-<Name>
   ```
   Die Implementierung ist besser, wenn die Kennzahlen gegenüber `vergleich-basis` sinken. Wer nur Veränderungen der Anwendung sehen will (Regression), vergleicht Basislinie gegen Implementierung (erster Ordner = „Referenz“ der Seite).
4. Die Seite hat Umschalter für Thema, Viewport, Modus und Ansicht, sortiert nach Abweichung (größte zuerst) oder Matrixreihenfolge und filtert „ab x %“. Ein Klick auf ein Bild öffnet es groß (Referenz, Implementierung, Differenz, Überblendung mit Regler; Esc schließt).

## Die Differenzgrenze lesen

- Pro Zelle wird jedes Pixel verglichen (Farbabstand im YIQ-Raum, wie `pixelmatch`). **Schwelle** (Vorgabe 0,1): Pixel, deren Abstand darüber liegt, gelten als abweichend und sind im Differenzbild rot; ein übereinstimmendes Pixel erscheint als abgeblendetes Grau der Referenz. `--schwelle 0` zählt jede Abweichung, `--schwelle 1` keine.
- **Kennzahl** = abweichende Pixel durch Gesamtfläche in Prozent. Farbgrenzen der Seite: unter 1 % grün, 1 bis 5 % gelb, ab 5 % rot. Das sind Orientierungswerte, keine Abnahmegrenzen.
- Haben beide Bilder verschiedene Maße, werden sie links oben übereinandergelegt; Fläche nur eines Bildes zählt als abweichend und ist gelb (Kennzahl „einseitig“ im Tooltip). Fehlt die Referenz (Modus `dicht`) oder das Bild der Implementierung, zeigt die Karte das ausdrücklich an und hat keine Kennzahl.
- Wichtig: Die Referenz ist ein Muster mit Beispieldaten (z. B. „Guten Tag, Anna“, 3 Standorte), die Anwendung zeigt den synthetischen Demo-Bestand. Text und Zahlen unterscheiden sich daher immer; die Kennzahl misst Form, Farbe, Fläche und Anordnung, nicht Inhalt. Auch eine gelungene Migration erreicht deshalb nicht 0 %. Aussagekräftig ist der Verlauf (Basislinie, dann Implementierung) und der Blick auf das Differenzbild, nicht ein absoluter Wert.
- Rauschen: Zwei Läufe desselben Standes unterscheiden sich in Uhrzeitsekunden und weichen Verläufen minimal; Werte unter 0,1 % sind Rauschen.

## Vorschau starten und beenden

`vorschau-starten.sh <Worktree> [Port]` baut die Anwendung, richtet Demo-Bestand und synthetische Testkonten ein (je Lauf neue Zufallscodes, nur für diesen Wegwerfserver; Datei `<Ablage>/vorschau/zugaenge.txt`, Rechte 600), startet Anwendung (Port) und Startseite „Vorschau“ (Port + 1) und druckt die Anmeldehinweise. Die Startseite verlinkt die Referenz (Light/Midnight) und die Anwendung und öffnet auf Wunsch beide in zwei Fenstern nebeneinander (die Anwendung darf nicht in einen Rahmen eingebettet werden). Konto `leitung` startet in der hellen, Konto `planer` in der dunklen Farbstimmung (der Demo-Bestand hat nur eine Leitungsperson; jedes Konto kann unter Verwaltung, Einstellungen, Darstellung umschalten). `vorschau-beenden.sh` beendet nur die in `vorschau.pids` verzeichneten eigenen Prozesse (die Befehlszeile wird geprüft) und löscht die Wegwerfdaten. Die Vorschau läuft nicht in der Isolation (sie muss vom Browser des Rechners erreichbar sein), bindet aber nur an 127.0.0.1.

## Grenzen (bewusst)

- Nur eine Rolle (synthetische Leitung) im IST; Beschäftigte, Betreiber, Einstieg/Anmeldung sind nicht in der Matrix.
- Viewport-Bilder, keine Ganzseitenbilder: Was unter dem sichtbaren Bereich liegt, fehlt.
- `nav-eingeklappt`/`nav-ausgeklappt`: Die heutige Anwendung hat ab 1025 px keine Seitenleiste (Bereichsleiste oben) und bis 1024 px eine Schublade; die Referenz hat auf dem Desktop eine einklappbare Seitenleiste. Die Lücke ist das Migrationsziel und in `zuordnung.json` vermerkt.
- Chromium ohne GPU: Die Referenz rendert das Glas mit der CSS-Ersatzdarstellung (nicht WebGL); die Bilder sind untereinander vergleichbar, aber nicht pixelgleich zu einem Gerät mit GPU.
- Nicht enthalten: Barrierefreiheits- und Kontrastmessung (axe, Kontrast), `forced-colors`, Druck, Offline. Das bleibt bei den bestehenden e2e-Gates.
