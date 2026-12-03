# S-7 Raumkennungen ohne Namen

Betreiberentscheidung vom 03.12. (`ENTSCHEIDUNG-SICHERUNG-2026-12-03.md`, S-7): Neue Räume und Betriebe bekommen zufällige technische Kennungen ohne Betriebs- oder Klarnamen. Die Anzeige bleibt der Name. Bestehende Räume werden **nicht** migriert. Ein Migrationsweg ist unten nur skizziert, falls er später gebraucht wird.

## Umgesetzt

| Weg | Vorher | Jetzt | Stelle |
|---|---|---|---|
| Selbststart und Registrierung (`/starten`, Kontoweg) | `t-<name>-<5 Zeichen>` | `t-<16 Zeichen>` | `server/lib/provisionierung.mjs` (`raumKennung`) |
| Betreiber, Ansicht „Betrieb anlegen“ | Kennung aus dem Namen im Browser gebildet | `POST /api/bestand-anlegen` mit `neu: true`, der Server vergibt `r-<16 Zeichen>` | `server/funktionen/daten.mjs`, `src/ansichten/mandantneuanlegen.jsx`, `src/speicher.js` |
| Schnittstelle `/api/bestand-anlegen` mit ausdrücklicher Kennung (Skripte, Prüfungen) | frei wählbar | unverändert erlaubt (Altweg, siehe unten); die Oberfläche benutzt ihn nicht mehr | `server/funktionen/daten.mjs` |
| Einrichtung (`POST /einrichten`, Verwalterschlüssel) | frei wählbar | `bestand: "neu"` vergibt `r-<16 Zeichen>` (so auch im Aufrufbeispiel im Kopf von `einrichten.mjs`); eine ausdrücklich übergebene Kennung bleibt erlaubt (Altweg) | `server/funktionen/einrichten.mjs` |
| Import | legt keinen Raum an, schreibt in den Raum des Vorgangs | unverändert | `server/lib/import/uebernahme.mjs` |

- **Form:** Vorsilbe, Bindestrich und 16 Zeichen aus dem verwechslungsarmen Alphabet `acdefghjkmnpqrtuvwxy34679` (gut 74 bit, ohne Modulo-Verzerrung). Die Vorsilbe `t-` bleibt für Selbststart-Räume, weil `testraum.mjs` und `kundenraumschutz.mjs` sie lesen; `r-` gilt für vom Betreiber angelegte Räume (`server/lib/raumkennung.mjs`).
- **Betriebskennung (`mandant.id`):** Beim Selbststart und bei den Vorlagen `leer` und `test` ist sie gleich der Raumkennung, also ebenfalls zufällig. Die Ansicht „Betrieb anlegen“ vergibt `m_<Zufall>` (`src/lib/mandant-anlage.js`). Die Demo behält ihre festen Kennungen (`DEMO_KENNUNGEN`, synthetische Daten, `demobestand()` unverändert).
- **Namensteil:** Kleinbuchstaben, Umlaute aufgelöst, Teile ab drei Zeichen. Rechtsformen und Füllwörter wie „gmbh“ oder „und“ sind ausgenommen. Jede zufällige Kennung wird gegen den Namen geprüft und notfalls neu gezogen.
- **Altweg ausdrückliche Kennung:** Eine Abweisung namenshaltiger Kennungen an der Schnittstelle wurde erprobt und verworfen: Rund vierzig bestehende Prüfungen und Skripte legen Räume mit sprechenden Kennungen an (etwa `nord` für „Haus Nord“). Wer die Schnittstelle direkt mit einer eigenen Kennung aufruft, ist der Betreiber selbst; er soll `neu` verwenden. Soll der Altweg später gesperrt werden, ist das eine Zeile in `daten.mjs` und `einrichten.mjs` (`enthaeltNamensteil`), danach müssen die Prüfungen auf `neu` umgestellt werden.
- **Bestehende Räume:** Sie behalten ihre Kennung, und der Anlageweg meldet für sie weiter „belegt“ (409).
- **Prüfung:** `pruefungen/s7-raumkennungen.test.js` deckt die Anlagewege ab (Selbststart, Betreibermaske, `neu` an beiden Schnittstellen), dazu keine Kollision in 20 000 Ziehungen, keinen Namensteil, die unveränderte Anzeige des Namens und den unveränderten Altraum.

## Migrationsweg (nur Skizze, nicht umgesetzt, nicht beauftragt)

Ein Raum mit Namen in der Kennung würde nur auf ausdrücklichen Auftrag umgestellt, je Raum, mit Sicherung vorher und Rückweg. Die Kennung steckt an vielen Stellen; alle müssen in **einem** Vorgang umgestellt werden:

1. **Vorbereitung:** Sicherung außer Haus und In-App-Sicherung des Raums; Schreibhalt für den Raum (`schreibhalt.mjs`); neue Kennung `r-…` ziehen, `raumBelegt` prüfen.
2. **Bestand und Nebenablagen:** `kern:<raum>`, Scherben und Journal (`bestand.mjs`), Erstleitungs- und Regime-Marken (`erstleitung.mjs`), Raumsperre, Datenschutz- und Löschlauf-Spuren, Import-Vorgänge (`erledigt:<raum>:…`), Modulablagen, Entwürfe (P18) und Planstände. Kopieren, nicht verschieben; die alte Kennung erst nach der Abnahme entfernen.
3. **Konten und Mitgliedschaften:** `konto.bestand` aller Zugänge (`konten.mjs`), Mitgliedschaften der Accounts (`accounts.mjs`, `testbetriebRaum`), Betreiber-Vermerke (`mandantVermerken`, Selbststart-Liste).
4. **Zugangscodes:** Die Codes selbst bleiben (Ablage nach Prüfsumme). Nur die Bindung an den Raum im Konto ändert sich, `CENTRIC_PFEFFER` nicht.
5. **Kalenderfeeds:** Die Feed-Geheimnisse verweisen auf Raum und Person. Sie umschreiben oder neu ausstellen und die Betroffenen informieren, weil abonnierte Adressen sonst ins Leere laufen.
6. **Sitzungen:** Alle Sitzungen des Raums beenden (`skraum:<raum>:…`), sodass eine Neuanmeldung nötig wird.
7. **Sicherungen:** Ältere In-App- und restic-Stände tragen die alte Kennung. Ein Restore muss die Zuordnung alt → neu kennen (Vermerk im Raum und im Betriebsprotokoll), sonst entsteht beim Zurückspielen ein zweiter Raum. Die Aufbewahrung folgt S-1.
8. **Mandantengrenzen:** Rechteprüfung (`rechte.mjs`, `sicht.mjs`) und Kundenraumschutz lesen die Kennung aus der Sitzung. Nach der Umstellung mit getrennten Probe-Zugängen jeder Rolle prüfen, dass weder der alte noch der neue Raum fremde Daten zeigt.
9. **Protokolle:** Das Betriebsprotokoll behält die alte Kennung als Geschichte. Die Zuordnung alt → neu wird einmal vermerkt.
10. **Rückweg:** Bis zur Abnahme bleibt die alte Kennung lesbar; Rückweg ist das Zurückschalten der Bindungen. Danach wird die alte Ablage nach Freigabe entfernt.
