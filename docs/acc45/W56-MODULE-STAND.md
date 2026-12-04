# W56 — Stand der Branchenmodule (Betreiberentscheidung 04.12.2026 Nr. 13 / E-6)

Stand: 2026-12-04 · Zweig `w56/module` auf `origin/acc45/steuerung-archiv` (`2b8d364c`).
Ziel: alle vier Pakete und zwölf Module technisch vollständig und für autorisierte Prüfbetriebe freischaltbar. Keine fingierte
fachliche oder rechtliche Abnahme, keine automatische kostenpflichtige Buchung. `node werkzeug/kennzahlen.mjs`: Branchenmodule
16 Funktionen, **51,9 %** (niedrigster Bereich).

Grundlagen (gelesen): `docs/kennzahlen/funktionen.json` (M1–M12, K1–K4), `server/lib/branchenmodule.mjs`, `src/module/*`,
`docs/acc45/E6-MODULSTAND.md` (W12, 03.12.), offene Zweige `origin/w2/grenzen` (E-3) und `origin/w54/klinik-pflege` (nur gelesen).

## 0 Kurzbefund

- **Freischaltung ohne Buchung ist gebaut** (E6-1/E6-2): Pakete auf Zustand 3, `PAKET_FREIGABEN` leer, Zubuchen nur im Pilot
  (Betreiber, Pflichtgrund), danach schaltet die Leitung jedes Modul ein. `SELBSTSTART_BUCHT_PAKET = false`. Nichts wird
  automatisch gebucht oder berechnet.
- **Der niedrige Wert kommt vor allem aus „live“ und „geprüft“**: In keinem Prüfbetrieb ist ein Paket im Pilot zugebucht, darum
  ist kein Modul live prüfbar. Das ist eine Handlung des Betreibers (Pilot im Prüfbetrieb), keine Codelücke.
- **E-3 (Grenzen mit Grundlage)** war gebaut, aber nicht integriert: `origin/w2/grenzen` (`cf86379f`, Review W13 `b55fc51b`).
  W56 übernimmt den Zweig auf Weisung des Koordinators (04.12.); Konflikte gelöst in `server/lib/branchenmodule.mjs` (nur die
  Beschreibung des Bereitschaftsdiensts: E-3-Satz plus der weiter gültige Satz zum Stundenkonto), `server/funktionen/daten.mjs`
  (beide Importe vereint) und `pruefungen/v4-3b-branchenmodule.test.js` (Nachtrag E6-3 + Nachtrag E-3, Erwartung `+ 1 + 2`).
  E-3-Logik unverändert wie reviewt. Damit sind die Masken für `hoechstArbeitszeitStunden` und `hoechstSpanneStunden` da.
- **Website (Q-D) ist erledigt** (E6-4, `website/build.py` „Technisch fertig, im Testbetrieb freischaltbar …“); die Blocker K1–K4
  in `funktionen.json` nennen noch „Geplanter Umfang“ (veraltet).

## 1 Je Modul

Art der Lücke: **technisch** · **fachliche Abnahme** (Betreiber/Kunde) · **rechtlich** · **Live-Prüfung**.
„entwickelt“/„live“ wie in `funktionen.json` (live und geprüft setzt nur der Koordinator).

| Modul | entwickelt | live | Lücke | Art der Lücke |
|---|---|---|---|---|
| M1 Posten | ja | teilweise | § 34a-Zuordnung P3 (Fachberater) · Ausnahmeweg-Karte zeigt Postenkennung statt Name (`kern.jsx`, gepinnt, kosmetisch) · kein Paket im Prüfbetrieb | fachliche Abnahme · technisch (kosmetisch) · Live-Prüfung |
| M2 Wachbuch | ja | teilweise | ~~Kontrollgang-Erkennung W5-b und Maske~~ (W56, Abschnitt 5) · Regel nicht im Regelregister (WB-6, Stufe nach Entscheidung) · BewachV-Frist FN-01/02 · SV-Eintragsrecht R-1 · Sicht WB-2 · Mitbestimmung | rechtlich · fachliche Abnahme · Live-Prüfung |
| M3 Objektbericht | ja | teilweise | Weitergabe an Auftraggeber OB-1/3/4 · kein Paket im Prüfbetrieb | rechtlich · Live-Prüfung |
| M4 Bereichsplan | ja | teilweise | kein Paket im Prüfbetrieb (E-2-Sperre live belegt) | Live-Prüfung |
| M5 Pflegequalifikationen | ja | teilweise | Besetzungswerte je Niveau Q3 b, geprüfte Vorlagen Q1 | fachliche Abnahme · Live-Prüfung |
| M6 Bereitschaftsdienst | ja | teilweise | ~~Grenze ohne Maske~~ (E-3 in W56 übernommen) · Stundenkonto WP-22, Opt-out R3, Ruhezeit R4 | fachliche Abnahme · Live-Prüfung |
| M7 Geteilte Dienste | ja | teilweise | ~~Grenze ohne Maske~~ (E-3 übernommen) · ~~Stempeln je Abschnitt D-2~~ (W56, Abschnitt 4) · Lohnexport der Modulzeiten · ~~ein Paar über die Lücke~~ (Prüffall, Entscheidung 04.12. Nr. 3, Abschnitt 6) | fachliche Abnahme · Live-Prüfung |
| M8 Funktionsdienste | ja | teilweise | kein Paket im Prüfbetrieb | Live-Prüfung |
| M9 Rotationen | ja | teilweise | Versetzung § 99 BetrVG RO-1/RO-2, tagesgenaue Sicht RO-3 | rechtlich · Live-Prüfung |
| M10 Anlagenbindung | ja | teilweise | kein Paket im Prüfbetrieb | Live-Prüfung |
| M11 Maschinenqualifikationen | ja | teilweise | BetrSichV/TRBS M2 a/M3 a | fachliche Abnahme · Live-Prüfung |
| M12 Kontimodelle | ja | teilweise | kein Paket im Prüfbetrieb (Maske E6-3 vorhanden) | Live-Prüfung |
| K1 Paket Sicherheit | ja (W56) | teilweise | technisch nichts offen (W5-b W56, Maske im Wachbuch eingehängt nach Review Nr. 4) · Preis/Freigabe `PAKET_FREIGABEN` (Betreiber) | fachliche Abnahme · Live-Prüfung (extern) |
| K2 Paket Pflege | ja (W56) | teilweise | technisch nichts offen (Website erledigt) · Paketzuordnung Klinik ⊃ Pflege in `w54/klinik-pflege` · nicht buchbar | fachliche Abnahme · Live-Prüfung |
| K3 Paket Klinik | ja (W56) | teilweise | technisch nichts offen (D-2 mit Review-Korrekturen Nr. 1, 2, 5, 6) · nicht buchbar | fachliche Abnahme · Live-Prüfung (extern) |
| K4 Paket Industrie | ja (W56) | teilweise | technisch nichts offen (Website erledigt) · nicht buchbar | fachliche Abnahme · Live-Prüfung |

## 2 Technische Lücken, nach Nutzen

| # | Lücke | Module | Nutzen | Stand W56 |
|---|---|---|---|---|
| T1 | E-3 Grenzen mit Pflichtgrundlage (Masken Bereitschaft, geteilter Dienst) aus `w2/grenzen` auf den Hauptstand bringen | M6, M7, K3 | hoch: entschiedene Funktion, fertig, nur nicht eingehängt | übernommen (Merge `w2/grenzen`, Koordinator 04.12.) |
| T2 | D-2 Stempeln je Abschnitt (zwei Kommen/Gehen je Tag beim geteilten Dienst; Ist ohne Lücke) | M7, K3 | hoch: Ist-Stunden, Konto und Lohn beim geteilten Dienst | gebaut (Abschnitt 4) |
| T3 | Wachbuch W5-b: Soll-Kontrollintervall (Maske) und Erkennung ausgebliebener Kontrollgänge als Hinweis, standardmäßig aus | M2, K1 | mittel | gebaut (Abschnitt 5) |
| T4 | Posten: Ausnahmeweg-Karte mit Postennamen | M1 | gering (kosmetisch, Pin) | offen |
| T5 | `funktionen.json` K1–K4: Blocker „Website-Paketseiten noch Geplanter Umfang“ veraltet | K1–K4 | Doku | nachgeführt (W5-b-Commit; nur Text, „entwickelt“ unverändert) |

## 3 Nur Betreiber oder Kunde (wird nicht abgehakt)

- **Pilot im Prüfbetrieb zubuchen** (Betreiber, Betreiberkonsole, Pflichtgrund): Voraussetzung jeder Live-Prüfung M1–M12.
- Preise je Paket und `PAKET_FREIGABEN` (Zustand 4/5) — Betreiber.
- Wachbuch: BewachV-Frist FN-01/02, SV-Eintragsrecht R-1, Sicht WB-2, Mitbestimmung (Betriebsrat), Einschalten der
  Kontrollgang-Erkennung W5-b (Intervall setzen, Mitbestimmung), Stufe der Regel im Regelregister (WB-6).
- Objektbericht: Rechtsgrundlage der Weitergabe an Auftraggeber OB-1/3/4.
- Posten: § 34a-Zuordnung P3 (Fachberater).
- Pflegequalifikationen: Besetzungswerte je Niveau Q3 b, geprüfte Vorlagen Q1.
- Bereitschaft: Übernahme ins Stundenkonto WP-22, Opt-out R3, Ruhezeit R4; die Grenzwerte selbst trägt der Kunde mit Grundlage
  (TV/BV, Fundstelle) ein (E-3) — kein allgemeiner gesetzlicher Wert.
- Geteilte Dienste, Bereitschaft: Lohnexport der Modulzeiten (Fachfragen Lohnexport).
- Geteilte Dienste (D-2): Soll ein einziges Stempelpaar über die Lücke (Person nicht ausgestempelt) gekürzt oder zur
  Prüfung gestellt werden? Heute zählt, was gestempelt wurde (keine stille Kürzung) — fachliche Entscheidung des Betreibers.
- Rotationen: § 99 BetrVG RO-1/RO-2, tagesgenaue Sicht RO-3.
- Maschinenqualifikationen: BetrSichV/TRBS M2 a/M3 a.
- Fachliche Abnahme jedes Moduls (Status „vorläufig“ bleibt bis dahin).

## 4 D-2 Stempeln je Abschnitt (W56)

Dunkel hinter dem Modul `geteilterdienst` (wirkt nur gebucht, eingeschaltet, Status vorläufig/freigegeben). Ohne wirkendes
Modul oder ohne geplanten geteilten Dienst verhält sich `/api/stempeln` unverändert (409 nach dem ersten Paar).

| Teil | Stand | Beleg |
|---|---|---|
| Regel `server/lib/modul-stempelabschnitt.mjs` (Name passt zur Modul-Allowlist G10): `zweitesPaar` (zweiter Beginn nur nach vollständigem, unauffälligem erstem Paar am selben Tag; ein begonnenes zweites Paar bleibt beendbar, auch nach dem Abschalten), `erfassungZweiterAbschnitt`; `offenerBeginn` in `zeiterfassung.mjs` (die Rechenkette lädt die Modulregistry nicht) | gebaut | `pruefungen/w56-d2-stempeln-abschnitte.test.js` |
| `/api/stempeln`: zweites Paar unter `abschnitt2` am Eintrag des Tages (Ort, Ereigniskennung, Offline-Angaben, Kennzeichen wie beim ersten Paar); Idempotenz (`ereignisFinden`), Ende nach Mitternacht beim Vortag (`stempelZiel`); Antwort mit `abschnitt: 2` | gebaut | wie oben (echter Handler, feste Uhr) |
| Ist-Zeit: Ende des zweiten Paars schreibt `zweiterAbschnitt` an `erfassung`; gültig bleibt bestätigt, überschneidend/über 20 h/Dauer 0/spät offline → `GETEILT_PRUEFEN` (Prüffall, neue Grund-Kennung auch in `ERFASSUNG_GRUND_KENNUNGEN`) | gebaut | wie oben |
| `istZeitFuer`/`pruefZeitFuer`: zweiter Abschnitt der Ist-Zeit zählt; **Befund behoben:** „wie geplant“ bestätigt (Selbstauskunft) zählte bisher nur den ersten Abschnitt | gebaut | wie oben |
| Monatsabschluss: offenes zweites Paar ist ein offener Stempel (`offenePunkte`, `laufendAmMonatsletzten`) | gebaut | wie oben |
| Stempeluhr (`src/stempelvorgang.js`): nach dem ersten Paar „Einstempeln“, danach „Ausstempeln“ für den zweiten Abschnitt; vorläufige Offline-Ereignisse | gebaut | wie oben |
| Stempelkorrektur der Leitung: zweiter Abschnitt bleibt (vorher verloren), lässt sich angeben oder entfernen (`zweiterAbschnitt`, null); passt er nicht, 422 statt stiller Verlust | gebaut | wie oben |
| Sicht der Schichtverantwortung im Bereich: `zweiterAbschnitt` wie Beginn und Ende | gebaut | wie oben |
| Oberfläche der Leitung: Prüffall „zweites Stempelpaar“ mit eigenem Text und zweitem Paar in der Liste; „Offene Stempel“ führt offene/zu prüfende zweite Paare; Korrekturmaske mit „2. Abschnitt Beginn/Ende“ (`ZeitFormular` `zweiter`, `zweiterAusFormular`; leer = entfernen); `stempelKorrektur` schickt `zweiterAbschnitt` | gebaut | wie oben; Nachtrag `stempel-oberflaeche.test.js` (genaue Zeile mit dem neuen Argument) |
| Ein einziges Paar über die Lücke zählt weiter, was gestempelt wurde (keine stille Kürzung) | bewusst so; fachliche Frage an den Betreiber | — |
| Planer-Faden (`ERFASSUNG_FADEN_FELDER`) ohne `zweiterAbschnitt`; Intelligence dunkel | bewusst unverändert (feste Feldliste) | — |

## 5 W5-b Kontrollintervall und Kontrollgang-Lücken (W56)

Dunkel: Das Wachbuch wirkt nur gebucht, eingeschaltet und mit bestätigter Mitbestimmung (G6); das Intervall steht auf 0
(keine Meldung), bis die Leitung es einträgt. Ein Kontrollintervall ist eine Vorgabe des Betriebs, keine Rechtsvorschrift.

| Teil | Stand | Beleg |
|---|---|---|
| Parametermaske (E6-3) führt `wachbuch.kontrollIntervallMinuten` (ganze Minuten 0–1440; Server prüft wie bei Kontimodellen, nur org.edit) | gebaut | `pruefungen/w56-w5b-kontrollgang.test.js`; Nachtrag `modul-e6-parameter.test.js` (Maskenliste) |
| Tagesansicht: je Objekt „Kontrollgang-Lücke 08:45–10:30 (105 min; eingestellt höchstens 60 min)“ als Hinweis (`role="note"`), nur Planung/Leitung (Zugriff „voll“), ohne Namen; gerechnet mit der vorhandenen `kontrollgangLuecken` | gebaut | wie oben |
| Regel im Regelregister (WB-6: Stufe, Prüfhinweis) und Lücke am Dienstbeginn/-ende (`von`/`bis` je Dienst) | offen: braucht Entscheidung des Betreibers (Stufe) | — |

## 6 Korrekturen nach dem Opus-Review von db4d7772 (W56)

Belege: `pruefungen/w56-review.test.js`, `pruefungen/w56-d2-stempeln-abschnitte.test.js` (Fälle „Review W56 Nr. 1“).

| Nr. | Befund | Korrektur |
|---|---|---|
| 3 | Löschlauf ließ Standort-Ergebnisse im zweiten Stempelpaar (`abschnitt2.geo*/ort*/…`) stehen | `aufbewahrung.mjs` (`ohneStandort`, Zählung in der Vorschau) und `stempelintegritaet.mjs` (alte Kopie nicht abgewiesen, nichts zurückgeschrieben) |
| 4 | Parametermaske des Wachbuchs nirgends eingehängt | in der Oberfläche des Wachbuchs (`src/module/index.js`); Nachtrag `v4-3b-branchenmodule` (+ 1 Rahmen) |
| 1 | Langes zweites Paar ungeprüft bestätigt | beide Paare über geplanter Dauer + 2 h (`zweitesPaarGrenze`) → `LANGER_DIENST`-Prüffall; Regelhinweise § 3/§ 4/§ 5 beim zweiten Ende |
| 2 | Ruhezeit § 5 ab dem Ende des ersten Abschnitts | `ruhezeitStunden` ab dem Ende des zweiten; `regelHinweise` kennt `zweiterAbschnitt` (auch am Nachbartag) |
| 5 | Korrektur nahm `zweiterAbschnitt` ohne Modul-/Geteilt-Prüfung an | neu oder geändert nur mit `geteilterPlanDienst`; ein gespeicherter bleibt, entfernen geht immer |
| 6 | `nachtMinuten`/`nachtAnteil` ohne zweiten Abschnitt | beide zählen ihn; Zuschläge zählen ihn weiter genau einmal (eigene Lage, Rechenstand) |

Nachtrag (Betreiberentscheidung 04.12.2026 11:00 Nr. 3): Ein einzelnes Stempelpaar über die Unterbrechung des geplanten geteilten
Dienstes (Beginn bis zum Ende des ersten Abschnitts, Ende ab dem Beginn des zweiten; Modul wirkt) ergibt eine Ist-Zeit zur Prüfung
(`GETEILT_PRUEFEN`, `paarUeberLuecke`). Stempel unverändert, keine Kürzung, keine Pause gebucht, kein zweites Paar danach; die Leitung
klärt über die Korrektur (zwei Abschnitte oder durchgehend). Belege: `pruefungen/w56-d2-stempeln-abschnitte.test.js`.
