# Design-Runde 1: Beschäftigten-Telefonschale und Monatsplan (07.12.2026)

Stand `acc45/steuerung-archiv` bfc617af, Zweig `design/runde1`. Lokaler Server, synthetischer Demo-Bestand, nur Chromium (Emulation, kein echtes Gerät).
Extremdaten wurden nur in der Serverantwort an den Browser ersetzt (lange Namen, rund vierfache Belegschaft, leer). Bildvergleich lokal: Design-Galerie im vertraulichen Verzeichnis.

## Behoben (nur `src/app/start-stil.js`)

| Befund | vorher | nachher |
|---|---|---|
| „Mein Plan“: Umschalter Liste/Woche/Monat abgeschnitten | 320: 160 von 208 px; 390: 200 von 208 px | 208 von 208 px; bei 320 in eigener Zeile |
| Telefonblatt: Seite dahinter rollt mit (Rad auf der Abdeckung) | 0 → 409 px (320), 0 → 101 px (390) | 0 → 0; nach Escape wieder frei |
| Zeitwahl (Monat zurück/Heute/vor) bei grobem Zeiger | 34 px hoch | 44 px; 1440 mit feinem Zeiger unverändert |

`.zeitwahl` ist ein gemeinsamer Baustein: Die Höhe gilt bei grobem Zeiger auch in anderen Ansichten (dort nicht nachgemessen).

## Messwerte ohne Änderungsbedarf

Telefonschale (320, 390, 844 quer, hell/dunkel, lang, leer) und Monatsplan (320 bis 1440, hell/dunkel, lang, viele, leer, 720x450 als 200-%-Zoom eines 1440er Fensters):
kein seitlicher Seitenüberlauf, keine Konsolenfehler, kein hart abgeschnittener Text nach der Messregel (overflow hidden mit eigenem Text; der Umschalter fiel nicht darunter),
Layoutverschiebung höchstens 0,056. Telefonschale ohne Ziele unter 24 px. Eingaben im Telefonblatt 16 px.

## Offen: Befunde und Vorschläge (nicht umgesetzt)

1. **Tageskopf im Monatsplan scrollt weg** (viele Personen): 311 Personenzeilen, rund 33.600 DOM-Knoten bei 1440. Klebender Kopf oder Fenstern braucht einen Umbau des Rollbereichs; Vergleich vorab.
2. Filterpillen in „Mein Plan“ 28 px hoch (WCAG 2.2 AA 24 px erfüllt, eigene 44-px-Regel nicht). Form stammt aus der Referenz: Entscheidung nötig.
3. Lange Namen: Personenspalte bis 449 von 1374 px (nicht umbrechend). Empfehlung: Höchstbreite mit Umbruch, nicht abschneiden.
4. Lange Dienstartnamen bei 320: „Dein Dienst heute“ wird dreizeilig gequetscht; in „Anliegen“ ragt ein langes Wort leicht über die Karte. Änderung läge in der gepinnten `mobil.jsx`.
5. 1440: ein Schalter 40x23 px (Messung ohne Prüfung der Abstandsausnahme). 768: Standortauswahl 13,5 px; Zoom beim Fokus auf iPad nicht geprüft.
6. Am Gerät zu prüfen: Rollsperre des Blatts in iOS Safari, `92vh` des Blatts bei eingeblendeter Adressleiste und Tastatur, installierte PWA.

Nicht geprüft: reine Schriftvergrößerung ohne Zoom, Bildschirmtastatur, langsame Verbindung, Lade- und Fehlerzustände, Rollen Leitung/Betriebsrat, Safari/Firefox, Referenzabgleich Bild gegen Bild, Playwright-Specs unter `e2e/`.

## Tests

42 Dateien, 937 Tests bestanden (`--maxWorkers=1`): `v4-*`, `wcag-wp40`, Verdrahtung, CI-Abdeckung und die Prüfungen, die die Stildateien lesen. Build erfolgreich.

## Nutzen der externen Skills (`break-ui`, `mobile-native`, Fassung f2a50de0)

Vollständig gelesen, nichts ausgeführt oder übernommen; Datenumschalter in der Anwendung bewusst nicht gebaut.

- `break-ui`: Der Katalog lieferte die Extremwerte (Namensmuster, leer, viele). Zusätzlich daraus: Befunde 3 und 4. Der abgeschnittene Umschalter zeigte sich schon mit Demodaten.
- `mobile-native`: Anstoß, Rollverhalten des Blatts (`overscroll-behavior`) und `vh` zu prüfen; daraus die zweite Korrektur und Teile von Punkt 6. Ohne den Skill wäre das vermutlich nicht gemessen worden.
- Eigene Prüfung: Umschalter, Zeitwahl, Tabellenkopf.
- Grenzen: Mehrere Punkte aus `mobile-native` sind hier erledigt (Tap-Highlight, `viewport-fit`, Safe-Area, `theme-color` je Thema) oder nur am Gerät belegbar.
- Urteil: Nutzen vorhanden, aber begrenzt. Als kurze Checkliste je Bereich weiter verwenden (je rund 4 bis 6 Tsd. Token), Messung bleibt eigene Arbeit.
