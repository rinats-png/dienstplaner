# W54 – Klinik enthält Pflege ohne Doppelberechnung

Grundlage: verbindliche Betreiberentscheidung **P-4** (03.12.2026), bestätigt in
`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md` Nr. 4: „Klinik enthält Pflege ohne Doppelberechnung. […] Keine bloße
Textkorrektur.“ Nachweis: `pruefungen/w54-klinik-pflege.test.js`.

## Befund vor W54

Die Preisberechnung folgte P-4 schon: `server/lib/preise.mjs` (`paketEnthaelt: { klinik: ["pflege"] }`), `preisRechnen`,
der Rechner (`src/stufen.js` `paketkosten`) und der Rechnungsausgang rechneten ein neben Klinik gebuchtes Pflegepaket mit 0 und
ohne Inklusivplatz. Die **technische Paketzuordnung** widersprach dem Leistungsumfang: Die Pflegemodule
(Bereichs- und Wachabteilungsplanung, Pflegequalifikationen) hingen nur am Paket Pflege. Ein Betrieb mit Klinik allein konnte
sie nicht nutzen, er hätte das Pflegepaket zusätzlich buchen müssen.

## Änderung

| Stelle | Vorher | Nachher |
|---|---|---|
| Paketregister `server/lib/paketstand.mjs` (`PAKET_MERKMALE.klinik`) | ohne `bereichsplan`, `pflegequal` | alle Merkmale des Pflegepakets enthalten |
| Modulregistry `server/lib/branchenmodule.mjs` | `pakete: ["pflege"]` | `pakete: ["pflege", "klinik"]` — **ein** Modul, keine zweite Implementierung |
| Freischaltung (`modulGebucht`, `kannMerkmal`) | nur mit Pflege | mit Pflege **oder** Klinik |
| Beschreibung `server/lib/paketliste.mjs` (Betreiberkonsole „Branchenpakete“, Selbststart über die Registry) | Klinik ohne Pflegemodule | „Enthält das Paket Pflege ohne Doppelberechnung“, Pflegemodule im Umfang |
| Website `website/build.py`, `website/preise.json` (neu erzeugt mit `werkzeug/website-preise.mjs`) | Klinik ohne Pflegemodule | Kurztext und Umfang nennen die Pflegemodule |
| Preisberechnung | P-4 schon umgesetzt | unverändert, durch Tests belegt |

## Was wirksam bleibt

- **Modulschalter:** Ein Pflegemodul wirkt auch mit Klinik nur, wenn die Leitung es einschaltet (`einstellungen.branchenmodule`),
  mit seinen Abhängigkeiten und — wo vorgesehen — der Mitbestimmungsbestätigung (`modulAktiv`).
- **Rollen und Rechte:** unverändert (`RECHTEMATRIX.md`); Lese- und Schreibwege der Module prüfen weiter `modulGebucht` und
  `modulAktiv`, nur die Paketliste des Moduls ist erweitert.
- **Fachliche und rechtliche Voraussetzungen:** Modulstatus (`vorlaeufig`), Abnahmenachweise, Regelwerte und Fristen unverändert.

## Keine Doppelberechnung, keine Anrechnung auf Inklusivkontingente

Wer Klinik und Pflege bucht, zahlt nur Klinik; Pflege steht als Position „in Klinik enthalten“ mit 0 und belegt keinen
Inklusivplatz (Enterprise: angerechnet wird das teuerste **berechnete** Paket, Pflege zählt nicht). Die alte Preisversion
`2026-11-24` (P2-39) bleibt als historische Grundlage unverändert ohne Enthaltensbeziehung; unter ihr ist derzeit kein Paket
buchbar (Zustand 3), also wird auch nichts doppelt berechnet. Soll ein Vertrag nach dieser Version Klinik und Pflege je berechnet
bekommen, braucht das eine eigene Entscheidung (offen).

## Keine kommerzielle Freigabe

Paketzustände unverändert (Pflege und Klinik Zustand 3, nicht buchbar, keine Betreiberfreigabe in `PAKET_FREIGABEN`). W54 ändert
Umfang und Zuordnung, keine Preise und keine Buchbarkeit.
