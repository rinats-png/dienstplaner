# Löschbuch (`CENTRIC_LOESCHBUCH`): technische Voraussetzungen für die Aktivierung, Stand 17.12.2026

Zweig `lokal/phase-d-loeschbuch`, Basis `b86bbd4d`. Kein Zugriff auf Produktion oder VPS; Aussagen zum Live-Stand sind nicht belegt. Der Schalter ist eine Umgebungsvariable
(nur genau `true` schaltet ein, `server/lib/loeschbuch.mjs` `loeschbuchAn`); der Quellcode-Standard bleibt **aus** und wurde nicht geändert.

## 1. Stand je Voraussetzung

| Nr. | Voraussetzung | Stand | Beleg |
|---|---|---|---|
| a | Reparatur der Marken `loeschbuch:stand:*` vor dem Einschalten | **erfüllt** (neu) | Werkzeug `werkzeug/loeschbuch-marken.mjs` (`--pruefen`, `--entfernen --ja`, `--zurueck`); Bibliothek `markenBefund`, `markenEntfernen`, `markenZurueck`; zusätzlich selbsttätig im ersten Start mit eingeschaltetem Buch (`markenErsteinschaltung`, Vermerk `loeschbuch:marken-neu` in der Ablage). Entfernt wird nur bei gesundem Buch ohne auffällige Marke. Test `pruefungen/d-loeschbuch-marken.test.js` (18 Fälle; zwei Mutanten rot) |
| b | B5: Browser wiederholt bei 503 `LOESCHBUCH` | **erfüllt** (neu) | `src/speicher.js` `lesenMitWiederholung`: höchstens zwei Wiederholungen nur bei Wartezeit bis 15 s (der Server sendet 2 s direkt nach dem Anwenden); Sperre (300 s) wird nicht wiederholt. Test `pruefungen/d-loeschbuch-client-503.test.js` (9 Fälle, gegen den echten Handler: `[503, 200]` bzw. genau ein Versuch) |
| c1 | Korrektur P0 (Marke wird nur hochgezählt, wenn vorhanden und passend), Wettlauf, Sitzung nach dem Anwenden | im Quellcode **erfüllt**, **nicht ausgeliefert** | Commits `255ac3c0`, `c91db1ff`, `9630f185`; `pruefungen/p0-loeschbuch-marke.test.js`. Produktion `006029bd` trägt den Fehler latent (Schalter dort laut Stand 16.12. nicht gesetzt). **Offen: Auslieferung dieses Stands vor dem Einschalten** |
| c2 | Zentrale Prüfung der zwölf weiteren Wege (BE-E7b) | im Quellcode **erfüllt**, **nicht ausgeliefert** | `7c897827`; `pruefungen/loeschbuch-zentral-be-e7b.test.js`, `au3-loeschbuch-tor-inventar.test.js`. Offen: Auslieferung (wie c1) |
| c3 | Neustartpflicht nach jedem Zurückspielen | Betriebsregel dokumentiert | BETRIEBSHANDBUCH §5.4 Regel 1, RESTORE-ANLEITUNG §3 |
| c4 | Widerrufbücher prüfbar, Sicherung der Bücher (stündlich) grün | **offen**, nicht belegbar ohne Serverzugriff | Ohne prüfbare Bücher sperrt jeder Raum (503). Vor dem Einschalten `/gesund` und die Statusdatei prüfen (`CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`) |
| c5 | Live-Stand von `CENTRIC_LOESCHBUCH`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_LOESCHWEG_KONTROLLIERT` | **offen**, nicht belegbar ohne Serverzugriff | Lesende Bestandsaufnahme (Betreiberliste Nr. 12). Stand 16.12.: `CENTRIC_LOESCHBUCH` nicht gesetzt |
| c6 | Rückweg auf einen Stand ohne neue Löschbuch-Arten (`raum`, `rueckmeldung`, `planhistorie`, Sperrmenge `ohne`) | dokumentiert, **Bedingung** | Ein älterer Stand liest das Buch als beschädigt. Ist der Schalter dort an, sperrt jeder Raum. Darum beim Rückweg **zuerst** den Schalter entfernen (siehe 3.), BETRIEBSHANDBUCH §4 (Vermerke 13.12., W203), F23-LOESCHWEG.md |
| c7 | Leistung des ersten Starts (alle Räume werden einmal vollständig angewandt) | **nicht gemessen** | Lastlauf auf einer Kopie der Produktionsablage steht aus; Staging-Probe `pruefungen/staging-proben.mjs` |
| d | Rechtliche und fachliche Reste | **Betreiberentscheidung**, Funktion bleibt aus | R1.5 (Frist gelöschter Daten in Sicherungen, `PRUEFVORLAGE-DUNKLE-SCHALTER.md` §1: Stufe 2 „erst nach Stufe 1 und R1.5“); E7c (Sicherungsweg `nurSicherung` ist vom Tor ausgenommen, Art. 17 gegen Rückholung; Kanzlei-Bündel Nr. 63); 7d (Konto-Entzug, vorläufig A). Es wird keine rechtliche Freigabe vorgetäuscht |

## 2. Einschaltfolge (erst nach Erfüllung von c1/c2, Prüfung von c4/c5 und Bestätigung zu d)

1. Das Paket mit diesem Stand ausliefern, **Schalter weiter aus** (keine Zeile `CENTRIC_LOESCHBUCH` in der `.env`). Das Buch wird auch bei ausgeschaltetem Schalter fortgeschrieben.
2. Sicherung samt Wiederherstellungsprobe (BETRIEB-SICHERUNG); `/gesund` ohne Warnung zum Löschbuch und zur Sicherung der Widerrufbücher.
3. Dienst stoppen. Marken lesend prüfen (Aufruf: BETRIEBSHANDBUCH §5.4 Regel 6, Werkzeug als Datei in das Bild eingehängt): Ausgang 0 und „0 gesperrte(r) Raum/Räume“. Ausgang 2 oder auffällige Marken: nicht einschalten, INCIDENT-RUNBOOK §17. Dienst starten.
4. Betreiber bestätigt, dass R1.5 und E7c die Einschaltung nicht aufhalten (oder nennt die Frist).
5. `.env`: `CENTRIC_LOESCHBUCH=true`; Dienst neu starten (`docker compose up -d`). Startprotokoll: „Stand-Marken einmalig neu aufgebaut“, „Löschbuch: N Räume geprüft“, **kein** „FEHLER Löschbuch“. `/gesund` ohne Warnung; als Leitung einen Raum öffnen (200, Plan sichtbar); einen zweiten Neustart (Marken bleiben, nichts wird erneut verworfen).
6. Beobachtung 24 Stunden: keine 503 mit Code `LOESCHBUCH` im Protokoll (`Raum nicht freigegeben`).

## 3. Rückweg

- Schalter abstellen: Zeile `CENTRIC_LOESCHBUCH` aus der `.env` entfernen, Dienst neu starten. Das Buch wird weiter fortgeschrieben, nur nicht mehr angewandt; Marken und Vermerk bleiben harmlos in der Ablage.
- Rückweg des Bildes (`centric-dp:ad832920` oder älter): **vorher** den Schalter abstellen (Rückwegsatz der Auslieferung), sonst liest ein Stand ohne die neuen Arten das Buch als beschädigt und sperrt alle Räume.
- Gesperrter Raum nach dem Einschalten: Ursache nach INCIDENT-RUNBOOK §17; die Ausnahme nur durch den Betreiber (`werkzeug/loeschbuch-ausnahme.mjs`, 24 h).
- Schnellster Weg bei einer unerwarteten Sperre vieler Räume: Schalter abstellen. Die Marken können mit `--zurueck <Datei>` aus der Sicherungsliste wiederhergestellt werden (nur nötig, wenn der alte Zustand gebraucht wird; fehlende Marken sind der sichere Zustand).

## 4. Grenzen dieses Pakets

- Das Werkzeug liegt nicht im Bild (der `Dockerfile` ist geschützt und blieb unberührt); es wird als einzelne Datei eingehängt. Der selbsttätige Schritt im Start braucht kein Werkzeug.
- Schreibende Anfragen im Browser (Speichern, Stempeln) wiederholen bei 503 `LOESCHBUCH` nicht selbsttätig: trifft das Anwenden einmalig ein Speichern, zeigt die Oberfläche den Satz des Servers, nichts wurde geschrieben, erneutes Senden gelingt.
- Die Werte „0 gesperrte Räume“ und die Dauer des ersten Starts gelten für die Prüfungen mit Wegwerfablage; die Produktionsablage wurde nicht gelesen.

## 5. Ergänzung Phase E (17.12.2026, Zweig `lokal/phase-e-backend`): was „Hashkettenverankerung“ meint, Löschbuch ohne Löschweg, neue Bausteine

Kein Zugriff auf Produktion oder VPS; Aussagen zum Live-Stand sind nicht belegt. Der Quellcode-Standard bleibt **aus**.

### 5.1 Die „Hashkettenverankerung (Review W210 M1)“ gehört nicht zum Löschbuch

`PRODUKTIV-SCHALTER-E-1217.md` (Tabelle 3) führte `CENTRIC_LOESCHBUCH` mit der Bedingung „Hashkettenverankerung nicht erfüllt“. Die Bedingung stammt aus `ABSCHLUSS-ABGLEICH.md`, Abschnitt „N-07“, und gilt für zwei andere Ketten: das **Regelregister** (`server/lib/regelregister.mjs`, vor `LOESCHWIRKUNG_FREIGEGEBEN = true`) und die **Vertragsdatensätze** (`vertragsstatus.mjs`, vor jeder Wirkung des Vertragsendes). Beide Ketten sind unverschlüsselte SHA-256-Ketten in der Ablage ohne Anker außerhalb; ein zurückgespieltes Bild brächte einen älteren Stand unbemerkt zurück. Das Löschbuch hat diese Schwäche nicht und hängt nicht am Regelregister (`loeschbuch.mjs` importiert es nicht):

| Merkmal der M1-Forderung | Löschbuch (Beleg) |
|---|---|
| Schlüssel statt bloßem Hash | HMAC je Eintrag und Siegel über die Datei, Schlüssel aus `CENTRIC_PFEFFER` und zufälliger Epoche (`loeschbuch.mjs`, `schluessel`, `eintragMac`, `loeschbuchSiegel`) |
| Datei außerhalb der Ablage | `<CENTRIC_ZUSTAND>/loeschungen.json`, nicht in `data/` |
| Anker und Stand in der Ablage | `loeschbuch:anker` (Kennung des Buchs) und `loeschbuch:stand:<raum>` (Zahl der angewandten Einträge je Raum) |
| Rücksprung erkannt | Zustand zurück: Marke länger als das Buch, Grund `buch-kuerzer`; fremdes Buch: `buch-fremd`; Datei fehlt trotz Anker: `buch` (503). Ablage und Zustand gemeinsam zurück: Rücksprungprüfung gegen die stündliche Kopie der Widerrufbücher (`widerrufstand.mjs`, Marke enthält die Einträge des Löschbuchs) |
| eigene Sicherung außer Haus | `deploy/sicherung/widerrufbuch-sicherung.sh`, Probe `widerrufbuch-probe.sh`, Vereinigen nur als Fortsetzung (`loeschbuchVereinen`) |
| Test „älterer Stand zurückgespielt → 503“ | `pruefungen/e-loeschbuch-aktivierung.test.js` (Buch gekürzt, Siegel falsch, Datei fehlt; Rückführung hebt die Sperre auf), dazu `s4-loeschbuch.test.js`, `s5-loeschungen-nach-restore.test.js` |

Fazit: Für `CENTRIC_LOESCHBUCH` fehlt keine Verankerung und keine externe Instanz. M1 bleibt Voraussetzung für `LOESCHWIRKUNG_FREIGEGEBEN` und das Vertragsende (nicht gebaut, nicht Gegenstand dieses Schalters).

### 5.2 Löschbuch ohne Löschweg: technisch zulässig und gefahrlos, mit einer klaren Grenze

- **Eintragen** geschieht heute schon immer (`erfassungAn`, außerhalb von development/test): Anonymisierungen (einzeln, im Löschlauf der Leitung), Löschläufe, gelöschte Konten, Raumlöschungen, gelöschte Rückmeldungen und Pläne. Ohne den Schalter bleibt ein zurückgespieltes älteres Bild also **ungeschützt**: Gelöschtes käme still zurück. Mit dem Schalter wird das Eingetragene nach einer Wiederherstellung angewandt. Der Schalter schützt damit die Wirkung der Löschungen, die es ohnehin gibt; er löst keine neue Löschung aus.
- **Kein Löschweg wird aktiviert.** `CENTRIC_LOESCHWEG_KONTROLLIERT`, `CENTRIC_DATENSCHUTZLAUF` (Vorgabe `vorschau`), `LOESCHWIRKUNG_FREIGEGEBEN`, `LOESCHUNG_DURCH_VERTRAGSENDE` und `ARCHIV_ENTFERNEN_FREIGEGEBEN` sind von `CENTRIC_LOESCHBUCH` unabhängig (Test „der Schalter berührt den Löschweg nicht“). Ein Löschlauf im Buch wird nur nachgespielt, wenn der Betrieb ihn noch nicht hinter sich hat (`aufbewahrung.zuletztGeraeumt`), und mit den Regeln des Betriebs; eine Person nur, wenn sie noch nicht anonym ist.
- **Unversehrter Betrieb:** Der erste Start mit Schalter wendet nichts an und ändert den Bestand nicht (Test „unversehrter Betrieb … bytegleich“). Die Vorschau (`anwendungsVorschau`, Werkzeug `--pruefen`, Zeile „Anwenden des Buchs ändert: N Löschung(en) …“) belegt das vor dem Einschalten für die echte Ablage: erwartet **0**.
- **Risiko 503 (fail-closed):** Betroffen ist immer nur der Raum mit Buchproblem (Test „ein gesperrter Raum sperrt nur sich“). Die Widerrufbücher müssen prüfbar sein; das ist im Betrieb ohnehin Voraussetzung jeder Anmeldung (Zugangscodes und Konten gehen über dieselben Bücher; `/gesund` warnt dort schon heute). Neu abgefangen wird das Löschbuch selbst: Warnung `loeschbuch` in `/gesund` und Alarm (Abschnitt 5.3), Behebung INCIDENT-RUNBOOK §17, Ausnahme nur durch den Betreiber (24 Stunden), Schnellrückweg: Zeile aus der `.env`, Neustart.
- **Grenze:** Das Löschbuch kennt nur dokumentierte Löschungen; ein verlorener, nicht dokumentierter Datensatz kommt mit einer Sicherung zurück. Und die Ausnahme E7c (Sicherungsweg, Abschnitt 1 Zeile d) besteht mit und ohne Schalter.

### 5.3 Was Phase E ergänzt hat

| Baustein | Beleg |
|---|---|
| Prüfung `loeschbuch` in `/gesund` (Warnung bei „nicht prüfbar“, „Nachtrag offen“, nicht freigegebenen Räumen, Ausnahme; aus: ok mit Vorhersage `bereit`) – die Betriebsunterlagen nannten sie bisher, sie fehlte im Code | `server/lib/loeschbuch.mjs` (`loeschbuchLage`, `loeschbuchGesund`), `server/lib/gesund.mjs`; Test `pruefungen/e-loeschbuch-aktivierung.test.js` (zwei Mutanten rot) |
| Vorschau, was das Anwenden an den Beständen änderte (rein lesend) | `anwendungsVorschau`, `werkzeug/loeschbuch-marken.mjs --pruefen`; derselbe Test |
| Einschaltfolge als Test: aus → Vorschau → an → zweiter Start ohne Wirkung → aus (Rückweg) → an | derselbe Test |
| Betriebsregel „Überwachung“ | `BETRIEBSHANDBUCH.md` §5.4 Regel 8, `INCIDENT-RUNBOOK.md` §17 |

Der Alarm braucht keine Änderung unter `deploy/` (geschützter Pfad): `deploy/alarm/alarm.sh` ordnet eine unbekannte Prüfung als „gesund-sonstige“ (WARNUNG) ein, der Webhook in `gesund.mjs` wertet jede Prüfung mit Stufe `warnung`.

### 5.4 Einschaltfolge, Stand Phase E (ersetzt Abschnitt 2 nicht, schärft ihn)

1. Dieser Stand wird ausgeliefert (Voraussetzung c1, c2 und die Prüfung `loeschbuch`), Schalter weiter aus.
2. Vor dem Einschalten, ohne Dienststopp: `/gesund?detail=1` im Container (BETRIEBSHANDBUCH §5.4 Regel 8): `loeschbuch` mit `stufe ok`, `bereit true`, `gesperrtVorhersage 0`. `widerrufbuch`, `kontowiderrufbuch`, `widerrufbuchsicherung` ohne Warnung (stündliche Sicherung grün, `restic`-Kopie der Bücher aktuell, Rücksprung nicht erkannt).
3. Sicherung mit Wiederherstellungsprobe (BETRIEB-SICHERUNG), Rückwegsatz mit der Zeile „Schalter entfernen“ bereithalten.
4. Dienst stoppen, `werkzeug/loeschbuch-marken.mjs --pruefen` (Regel 6): Ausgang 0, „0 gesperrte(r) Raum/Räume“, „Anwenden des Buchs ändert: 0 Löschung(en)“. Jede andere Zahl: nicht einschalten, erklären (Wiederherstellung in der Vergangenheit? INCIDENT-RUNBOOK §17). Dienst starten.
5. Betreiberentscheidung zu R1.5/E7c/7d bzw. zur Reihenfolge der Stufen (Abschnitt 5.5).
6. `.env`: `CENTRIC_LOESCHBUCH=true`, neu starten; Startprotokoll „Stand-Marken einmalig neu aufgebaut“, „Löschbuch: N Räume geprüft“, kein „FEHLER Löschbuch“; `/gesund` ohne Warnung `loeschbuch`; als Leitung einen Raum öffnen (200); zweiter Neustart ohne Änderung.
7. 24 Stunden beobachten: keine Warnung `loeschbuch`, keine 503 `LOESCHBUCH`.
8. Rückweg: Zeile entfernen, neu starten; vor einem Rückweg des **Bildes** immer zuerst den Schalter abstellen (Abschnitt 3).

### 5.5 Was nur Betreiber oder Recht entscheiden kann (nicht vorgetäuscht)

- **R1.5** (Frist gelöschter Daten in Sicherungen, In-App 90 Tage, restic außer Haus): Die Fragestellung setzt ausdrücklich voraus, dass eine Rücksicherung Gelöschtes nicht zurückbringt – das leistet das Löschbuch. Die Frist selbst ist eine Rechtsantwort.
- **E7c** (Sicherungsweg `nurSicherung` ist vom Tor ausgenommen, Kanzlei-Bündel Nr. 63) und **7d** (Konto-Entzug, vorläufig A): Rechts- bzw. Fachentscheidung, kein Code.
- **Reihenfolge:** `PRUEFVORLAGE-DUNKLE-SCHALTER.md` und F23 §8e nennen das Löschbuch als „Stufe 2, erst nach Stufe 1 und R1.5“. Technisch ist das Löschbuch von Stufe 1 (`CENTRIC_LOESCHWEG_KONTROLLIERT`) unabhängig. Ob der Betreiber die Reihenfolge für das reine Anwenden (ohne neuen Löschweg) lockert, ist seine Entscheidung; dieses Papier gibt dafür keine Rechtsauskunft.
- **Live-Stand** (Marken, Buch, Sicherung der Bücher, ob `CENTRIC_LOESCHBUCH` gesetzt ist): nur auf dem Server lesbar (Schritte 2 und 4).
