# Offene Entscheidungen — Konsolidierung (W8, 2026-12-03)

Grundlage: `docs/kennzahlen/funktionen.json` (24 Funktionen mit entwickelt = „teilweise“), `docs/acc45/SCHALTERPLAN.md` §6,
`docs/acc45/ENTSCHEIDUNGSLISTE.md`, WP-19-Nachweise (W7), `docs/acc45/work-packages.json`. Keine Produktion angefasst.
Jede Frage nennt eine Empfehlung. Entschieden ist erst, was der Betreiber hier oder in der Entscheidungsliste festhält.

## 1. Sortierung der 24 Funktionen

**(a) Es fehlt nur Bauarbeit, ohne offene Betreiberentscheidung**

| Nr | Funktion | Was fehlt | Zuständig | Stand |
|---|---|---|---|---|
| D14 | Neues Design | 37 Betrieb (dunkle Betriebskarte, Wohnbereichsliste) | W3 (App.jsx) | 04 Übergabe am 2026-12-03 gebaut (W8, test-first: `pruefungen/w8-uebersichten-3.test.js`); Design 46/47 |
| P18 | Planfreigabe, Entwürfe nicht an Beschäftigte | WP-23 Option C (veröffentlichter Plan getrennt vom Entwurf), am 2026-11-29 entschieden; geschätzt 21–36 PT | eigenes Paket (Planer- und Speicherkern), nicht W8 | zu groß für einen Schnitt; Teile T0/T5 hängen an WP-I7/WP-I9 |

**(b) Wartet auf eine Entscheidung oder einen äußeren Blocker**

| Nr | Funktion | Blocker | Art | Frage unten |
|---|---|---|---|---|
| W2 | Preise und Preisrechner | Pakete Zustand 3, kein Preis (WEBSITE-W4/W7) | Entscheidung | E-6 |
| W3 | Kontakt, Vorführung anfragen | nur `mailto`; ein Serverformular braucht den Mailweg (D5, SMTP 535) | Entscheidung, Betrieb | E-10 |
| W4 | Rechtsseiten | Rechtsfreigabe (E-18, WP-36) | extern | — |
| D13 | Rechtliches in der Anwendung | Platzhalter, WP-36 | extern | — |
| Z10 | Kontowiederherstellung Zugangscode | WR-4, Mailweg, Grenzwerte | Entscheidung | E-7 |
| Z11 | Betreiber-Wiederherstellung | I.5/I.6 (SCHALTERPLAN §6 B1/B2) | Entscheidung | E-8 |
| Z22 | Zweiter Faktor am Konto | OPT-4 (E1–E4); Konten erst mit Registrierung (Mailweg) | Entscheidung, Betrieb | — |
| P6 | Planwirkung der Schichtmodelle | Stichtag, P2-24 b, P2-28 bis P2-31 | Entscheidung | E-9 |
| K1–K4 | Pakete Sicherheit, Pflege, Klinik, Industrie | Paketbeschreibung, `PAKET_FREIGABEN` leer | Entscheidung, kostenpflichtig | E-6 |
| R10 | Interne Vorgaben, Tarifwerk | WP-I4 Fragen 1, 3, 4, 5 und Betriebsratssicht | Entscheidung | — (Liste in WP-I4) |
| R13 | Planer: Verbessern | WP-I9 Review #621 ohne Freigabe | Review, Entscheidung | — |
| R15 | Intelligence-Steuerung | WP-I16: neues Schreibrecht des Betriebsrats (`CENTRIC_KI_BR_PAUSE`) rechtlich nicht freigegeben | Rechtsprüfung | — |
| R16 | Intelligence mit Sprachmodell | Anbieter, AVV, Gateway (E-25 bis E-28) | Entscheidung, kostenpflichtig | — |
| R17 | Hilfe-Assistent | „an“ braucht einen Antwortdienst (E-25/E-26) | wie R16 | — |
| S6 | Lohnexport | WP16C-Q10, LOHN-A-6 (Fachfragen), kein amtliches Format | Fachentscheidung | — |
| S7 | Korrekturrevisionen | E-29 externe Prüfung | extern | — |
| D11 | Telefonschale | echte Geräte (E-2, E-3, E-5), Kartenansicht (wp40-Frage 6) | Geräte, Entscheidung | — |
| D15 | WCAG 2.2 AA | SCHALTERPLAN §6 B3 bis B8, Geräte- und Screenreaderprüfungen, axe als CI-Pflicht | Entscheidung, Geräte | — |
| B8 | Externer Alarm | Dienst wählen (E-8), dann nur `CENTRIC_ALARM_WEBHOOK` setzen | Entscheidung | — |

Dazu kommen Punkte, die keine eigene „teilweise“-Zeile haben, aber die Module M1–M12 und K1–K4 betreffen (W7). Sie stehen
unten als E-1 bis E-4. E-5 betrifft die Zeitachse 07 (D14).

## 2. Entscheidungen mit Empfehlung

**E-1 Wachbuch: Einheit eines Eintrags (WP-19.2, M-WB1, R-10).** Heute wählt der Schreibende die Einheit frei unter den
Einheiten des Betriebs. Die Sicht der Schichtverantwortung filtert nach genau diesem Wert. Ein Eintrag kann deshalb bei der
falschen Schichtverantwortung landen.
- Empfehlung: Der Server leitet die Einheit aus dem Posten bzw. Objekt des Tages ab. Eine freie Wahl gibt es nicht mehr. Bei mehreren
  Einheiten wählt man nur aus den Einheiten, die zum Posten gehören.
- Bauarbeit danach: W7, Server `modul-wachbuch.mjs`, etwa 1 PT.

**E-2 Archiv der Bereichszuordnungen: Entfernen freigeben? (`ARCHIV_ENTFERNEN_FREIGEGEBEN = false`, E8, E10, E11).**
- Heute gibt es nur den Export (JSON mit Prüfsumme). Der Hinweis „bitte archivieren“ erscheint erst nach einer Freigabe (W7-6).
- Empfehlung: Gesperrt lassen, bis Ablageort (DMS des Kunden), Aufbewahrungsfrist und Auskunfts-/Löschweg schriftlich
  festgelegt sind. Danach ist die Freigabe eine Konstante plus Bestätigungsdialog. Der Code dafür ist vorhanden.

**E-3 Modulgrenzen in der Oberfläche (geteilter Dienst, Höchstspanne T2 b, FN-21).**
- Die Prüfung ist gebaut, die Grenze ist in der Oberfläche nicht einstellbar (Vorgabe 0 = keine Grenze).
- Empfehlung: Die Grenze nur mit Quelle einstellbar machen (Tarif oder Betriebsvereinbarung als Pflichtangabe, über Q-5). Es gibt keine
  gesetzliche Vorgabezahl.
- Bauarbeit danach: W7, Einstellmaske im Modul, etwa 0,5 PT.

**E-4 Wachbuch: Nachtrag zu einem Eintrag (WP-19.2, M-WB2, PS-S-07).**
- Der Server kennt `nachtragZu`. Die Maske hat keinen Nachtragsbezug, Korrekturen sind heute neue Einträge.
- Für Wachleute (Beschäftigte) gibt es ebenfalls keinen Schreibweg.
- Empfehlung: In der Maske „Nachtrag zu …“ mit Bezug auf den Ursprungseintrag anbieten, unveränderlich wie die Übergabe.
- Den Schreibweg für Beschäftigte mit Posten-Einteilung am Tag öffnen (R-2) und dabei den Art.-9-Hinweis anzeigen.
- Bauarbeit danach: W7, etwa 1–2 PT.

**E-5 Zeitachse 07 (SCHALTERPLAN §6 B9).**
- Am 2026-12-03 nach der Referenz gebaut: Die Woche ist waagerecht (eine Zeile je Tag, Achse 0–24), die Tagesansicht bleibt senkrecht. Das ist
  die umgekehrte Zuordnung der Empfehlung in B9.
- Empfehlung: So belassen, weil die Referenz die Woche waagerecht zeigt. Die senkrechte Woche ist nicht mehr erreichbar. Bitte bestätigen
  oder einen Umschalter verlangen (etwa 0,5 PT, W8).

**E-6 Paketbeschreibungen und Preise (K1–K4, W2, Z17; WEBSITE-W4/W7).**
- Ohne Beschreibung und Preis bleiben die Pakete bei Zustand 3 („in Vorbereitung“). `PAKET_FREIGABEN` bleibt leer.
- Empfehlung: Zuerst ein Paket im Pilot beschreiben (Sicherheit, dort sind die Module am weitesten). Dazu einen Preis je Modul oder Paket festlegen,
  danach Zustand 4 setzen. Die übrigen Pakete erst nach dem Pilot.
- Website und App lesen den Zustand schon. Danach ist nur Text- und Datenpflege nötig.

**E-7 Kontowiederherstellung Zugangscode (Z10; WR-4, WR-5, WR-7, I.2, I.3, I.12).**
- Der Vier-Augen-Weg ist gebaut und lokal grün.
- Es fehlen der Mailweg (D5), die Abgrenzung zum Betreiber (WR-4) und die Grenzwerte (I.12).
- Empfehlung: Erst nach funktionierendem Mailweg einschalten. Die Grenzwerte aus I.12 bestätigen oder anpassen. Den Offline-Rückweg des Betreibers auf den
  servernahen Weg beschränken (wie Z11 B1).

**E-8 Betreiber-Wiederherstellung (Z11).** Siehe SCHALTERPLAN §6 B1 und B2.
- Empfehlung: Vorerst bleibt es bei einem einzigen Betreiberkonto mit servernahem Rückweg (B1). Das gehört als Entscheidung in die Akten, mit einem Hinweis im INCIDENT-RUNBOOK.
- Einen zweiten personengebundenen Zugang (B2) erst bauen, wenn die zweite Person benannt ist.

**E-9 Stichtag der Schichtmodellwirkung (P6; `CENTRIC_SCHICHTMODELL_WIRKUNG_AB`).**
- Ohne gültigen Stichtag ist die Wirkung aus. Offen sind P2-24 b, P2-28 (Teilzeit und Urlaubskonto im eigenen Modell, berührt die Abrechnung offener
  Monate), P2-29 bis P2-31 und Review #431 Befund 4/5.
- Empfehlung: Stichtag zum ersten Tag eines noch nicht abgeschlossenen, nicht freigegebenen Monats (frühestens der Folgemonat).
- P2-28 nach Variante B (nur ab Stichtag, keine Rückwirkung auf offene Monate).
- Vorher die Vorprüfung ab Stichtag auf einer Datenkopie laufen lassen.

**E-10 Kontaktformular auf der Website (W3).**
- Empfehlung: Bei `mailto` bleiben, bis der Mailweg steht. Ein Serverformular braucht Spamschutz und Speicherfristen, ist also eine neue
  Datenverarbeitung mit eigener Datenschutzangabe. Erst danach bauen.
