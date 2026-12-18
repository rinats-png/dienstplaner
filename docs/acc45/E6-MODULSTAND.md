# E-6 — Bestandsaufnahme der vier Branchenpakete und zwölf Module

Stand: 2026-12-03 · Branch `w12/pakete` auf `origin/acc45/steuerung-archiv` (`f96b2e36`) · Worker W12.
Auftrag: Betreiberentscheidung E-6 (`ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): alle vier Pakete und zwölf Module technisch
vollständig, für autorisierte Testbetriebe freischaltbar und nutzbar; Freischaltung getrennt von der Buchung; sachliche
Paketbeschreibungen für Website und App; Preise separat; keine automatische Buchung, keine fingierte Abnahme oder Rechtsfreigabe.

Grundlagen (gelesen): `server/lib/branchenmodule.mjs`, `paketstand.mjs`, `paketliste.mjs`, `src/module/*`, `src/stufen.js`,
`src/ansichten/pakete.jsx`, `src/main.jsx` (Rechner), `website/build.py`, `RECHTEMATRIX.md` Z. 80–90,
`docs/kennzahlen/funktionen.json` (M1–M12, K1–K4), `WP19-MODULPLAN.md`, `wp19-modul-rest-nachweis.md`, `wp19-modul-aktivierung.md`,
`NACHHOLREVIEW-WP19-MODULE-2026-11-13.md`.

## 0 Befund in Kürze

Weiter als der WP19-Modulplan (03.11.) vermuten lässt. Seit der Betreiberentscheidung vom 02.12. stehen **alle zwölf Module
auf `vorlaeufig`** mit `ABNAHME_LIVE` (`branchenmodule.mjs` `modul()`); `pruefeModulStatus` meldet für keines etwas. Jedes Modul
hat Server-Schreibweg, Positivkatalog/RECHTEMATRIX-Zeilen, Ausnahmeweg (Art. 16/17), eine Oberfläche mit Eingabemaske
(`src/module/index.js`, M-UI-4 geschlossen) und Prüfdateien (`pruefungen/modul-*`, rund 70 Dateien). Browser-E2E über den
Modul-Testserver (`e2e/branchenmodule-ablauf.spec.mjs`, `-rest.spec.mjs`).

**Freischaltung für Testbetriebe gibt es schon getrennt von der Buchung:** Die Pakete stehen auf Zustand 3, `PAKET_FREIGABEN` ist
leer. Zubuchen geht nur in einem Betrieb mit Pilot (`preisgestaltung.pilot` mit Pflichtgrund, nur Betreiber;
`paketZubuchenErlaubt`), dann gilt „freigeschaltet, nicht berechnet“. Danach schaltet die Leitung jedes Modul im Betrieb ein
(`branchenmoduleZusammen`, nur `org.edit`, bei Wachbuch und Objektbericht nur mit Bestätigung der Mitbestimmung).
`SELBSTSTART_BUCHT_PAKET = false`. Es wird also nichts automatisch gebucht.

Was bis „vollständig nutzbar im Testbetrieb“ fehlt, sind vor allem **Querschnittslücken** und **zwei Datenflüsse**:

| # | Lücke | Beleg | Art |
|---|---|---|---|
| Q-A | **Sprachlich vorgetäuschte Abnahme.** Zustand 3 heißt „getestet und abgenommen“ und steht so in der Betreiberansicht (`paketZustandText`, `paketAnzeige`). Der Nachweis `ABNAHME_LIVE` ist eine Betreiberentscheidung zur Live-Aktivierung plus technische Prüfung, keine fachliche Abnahme. | `paketstand.mjs:111,123`; `pakete.jsx:75`; `g9-verkauf.test.js:66,218` | technisch (Text), E-6 „keine fingierte Abnahme“ |
| Q-B | **App-Paketbeschreibung unvollständig.** `verfuegbar` nennt nur die Bestandsmerkmale, z. B. Sicherheit „Standortprüfung … Vorlagen“ ohne Posten, Wachbuch, Objektbericht. Seit alle Module `vorlaeufig` sind, hängt `mitModulstand` nichts mehr an. Pflege ohne Bereichsplan/Pflegequal, Klinik ohne die vier Klinikmodule. | `paketliste.mjs:28-40,54-59` | technisch |
| Q-C | **Preisfelder.** Rechner und Betreiberansicht zeigen unter Zustand 5 „in Vorbereitung – nicht buchbar“ ohne Preisangabe. Laut E-6 soll das Preisfeld als „nicht festgelegt“ sichtbar bleiben. Die Zielpreise (`aufpreis` 79/89/129/59) sind keine Betreiberentscheidung („Preise weiterhin offen“). | `main.jsx:270-274`, `pakete.jsx:73-76`, `website/build.py:110-118` | technisch (Anzeige), Preis selbst = Betreiber |
| Q-D | **Website-Paketseiten nicht sachlich.** Sie sagen „Geplanter Umfang. Noch nicht verfügbar“, obwohl die Module im Testbetrieb nutzbar sind. Einzelne Punkte stimmen nicht mit dem Umfang überein: Pflege „Pflegequalifikationen mit Ablaufdatum“ (das Modul führt Niveaus und Betreuungskräfte; Ablaufdaten sind Kernfunktion), Klinik „Bereitschaftsdienst … mit eigener Anrechnung“ (Anrechnung wird berechnet, fließt aber nicht ins Konto), Sicherheit „Wachbuch mit Übergabe und Vorkommnissen“ (Arten richtig, Rest W5). | `website/build.py:173-204,958-997` | technisch (Text) |
| Q-E | **Moduleinstellungen ohne Maske.** Die Registry-Parameter lassen sich nur über die Programmschnittstelle setzen: `kontimodelle.sollWochenstunden`/`stundenJeFreischicht`, `geteilterdienst.hoechstSpanneStunden`, `bereitschaftsdienst.hoechstArbeitszeitStunden`, `wachbuch.kontrollIntervallMinuten`. Die Modulbeschreibungen sagen selbst „in der Oberfläche noch nicht einstellbar“. | `grep modulParameter src` nur `kontimodelle-uebernehmen.js` (lesend); `kern.jsx` ohne Parameterfeld | technisch; Überschneidung E-3 (W2) und Wachbuch (W5) |
| Q-F | `funktionen.json` M1–M12 und K1–K4: Blocker-Texte „Paket nur im Pilot“ stimmen, sagen aber nicht, was technisch fehlt | `docs/kennzahlen/funktionen.json:62-77` | Doku |

## 1 Je Modul

Legende Spalten: **S** Server (Daten, Schreibweg, Berechnung) · **M** Maske (`src/module/*`) · **R** Rechte (Positivkatalog,
RECHTEMATRIX, Server = Maske) · **P** Prüfungen (Unit/Handler/E2E) · **F** Freischaltung (Status, Abhängigkeit, Pilot) ·
✓ vorhanden · ◐ teilweise · ✗ fehlt · **[B]** an eine Betreiber-, Fach- oder Rechtsentscheidung gebunden (wird nicht vorweggebaut).

### Paket Sicherheit (`posten`, `wachbuch`, `objektbericht`; dazu Bestand `geofence`, `sperreEigen`)

| Modul | S | M | R | P | F | Lücken bis „nutzbar im Testbetrieb“ | Aufwand |
|---|---|---|---|---|---|---|---|
| posten | ✓ `modul-posten.mjs` (Objekte, Posten, Wechsel, Alleinarbeit, Befunde) | ✓ `posten.jsx`, `posten-pflege.js`, `posten-wechsel.js` | ✓ RM 81/82 | ✓ 6 Dateien + E2E | ✓ ohne Abhängigkeit | Ausnahmeweg-Karte zeigt Posten-Kennungen statt Namen (kosmetisch, `kern.jsx` gepinnt). **[B]** P3-Aufwertung (§ 34a-Zuordnung, Fachberater). | 0 PT (kosmetisch optional 0,25) |
| wachbuch | ✓ `POST /api/wachbuch` (WB-1) | ✓ | ◐ Sicht fachlich offen (WB-2) | ✓ | ✓ mit G6-Bestätigung | **W5 (E-1/E-4)**, hier nicht angefasst. **[B]** FN-01/02 BewachV-Frist, R-1 SV-Eintragsrecht, W5-b Kontrollgang-Erkennung (Mitbestimmung). Parameter `kontrollIntervallMinuten` ohne Maske (Q-E), nur mit W5 zusammen. | — (W5) |
| objektbericht | ✓ nur Ausgabe (CSV) | ✓ Vorschau + Ausgabe | ✓ nur Planung/Leitung | ✓ + E2E | ✓ hängt an posten (`abhaengigVon`), liest Wachbuchereignisse wenn vorhanden | technisch keine. **[B]** OB-1/3/4 Rechtsgrundlage der Weitergabe an Auftraggeber. | 0 PT |

### Paket Pflege (`bereichsplan`, `pflegequal`; dazu Bestand `fachkraftquote`, `uebergabe`)

| Modul | S | M | R | P | F | Lücken | Aufwand |
|---|---|---|---|---|---|---|---|
| bereichsplan | ✓ Bereiche je Einheit, `bereichsPlan`, Archiv, Protokoll | ✓ | ✓ RM 80/83, SV im eigenen Bereich | ✓ 9 Dateien + E2E (rest) | ✓ | keine technischen | 0 PT |
| pflegequal | ✓ Niveaus (Sachfeld), Betreuung getrennt (M-PQ1 behoben 18.11.) | ✓ `pflegequal-pflege.js` | ✓ RM 90, nur Leitung | ✓ 4 Dateien + E2E (Masken) | ✓ | keine Registerregel: **[B]** Q3 b Besetzungswerte je Niveau (Fachentscheidung); Q1 geprüfte Vorlagen mit Quelle | 0 PT |

### Paket Klinik (`bereitschaftsdienst`, `geteilterdienst`, `funktionsdienst`, `rotation`; dazu `uebergabe`, `fachkraftquote`)

| Modul | S | M | R | P | F | Lücken | Aufwand |
|---|---|---|---|---|---|---|---|
| bereitschaftsdienst | ◐ Stufen, Dienste, Inanspruchnahme, Anrechnung (R2 c), Monatsabschluss-Sperre; Höchstarbeitszeit-Hinweis vorbereitet | ✓ `bereitschaft-pflege.js` | ✓ RM 85/86 | ✓ 3 Dateien + E2E (Masken) | ✓ | Grenze `hoechstArbeitszeitStunden` ohne Maske (Q-E): **das ist E-3 (W2)**, dort mit Pflichtgrundlage (TV/BV, Fundstelle, Gültigkeit). **[B]** Übernahme ins Stundenkonto (WP-22), Opt-out (R3), Ruhezeit (R4) offen. | 0 PT hier (E-3) |
| geteilterdienst | ◐ zweiter Abschnitt, Ruhezeit-Hinweis ab Ende Abschnitt 2, Spanne-Hinweis | ✓ `geteilterdienst-pflege.js` (Ort Dienstart) | ✓ | ✓ + E2E (Masken) | ✓ | **D-1 Datenfluss: Die Arbeitszeit des zweiten Abschnitts zählt im Kern nicht.** `dauer()`/`brutto()`/`fenster()` (`schutzpruefung.mjs`/`regelwerk.mjs`) rechnen nur `start`–`ende`. Plan- und Kontostunden, Wochenstunden und Tageshöchstarbeitszeit (§ 3 ArbZG) sind deshalb zu niedrig, die Kernprüfung der Ruhezeit ist zu großzügig (das Modul meldet sie nur als Hinweis). **D-2 Stempeln je Abschnitt** (T3 a): Zeiterfassung kennt ein Paar je Tag (`istJeAbschnitt` ist gebaut, aber nicht angebunden). Spanne-Grenze ohne Maske: **E-3 (W2)**. | D-1 1,5–2,5 PT; D-2 2–3 PT |
| funktionsdienst | ✓ Bereiche, Einteilung, Waisenschutz | ✓ | ✓ RM 87/88 | ✓ + E2E (Masken) | ✓ | keine technischen | 0 PT |
| rotation | ✓ Einsätze, Zugehörigkeitswechsel, Einheitenschutz | ✓ nur Leitung | ◐ RM 89, tagesgenaue Sicht offen (RO-3) | ✓ + E2E (Masken) | ✓ | **[B]** RO-1/RO-2 (§ 99 BetrVG, Versetzung: Beteiligung des Betriebsrats), RO-3 | 0 PT |

### Paket Industrie (`anlagen`, `maschinenqual`, `kontimodelle`)

| Modul | S | M | R | P | F | Lücken | Aufwand |
|---|---|---|---|---|---|---|---|
| anlagen | ✓ Betriebsmittel Art „anlage“, Mindestbesetzung, Laufzeit, Waisenschutz | ✓ `anlagen-pflege.js` | ✓ Leitung/Planung | ✓ + E2E | ✓ | keine technischen. Übersichtstext und Artenschild berichtigt (E6-6, `pruefungen/modul-e6-anlagen-text.test.js`) | 0 PT |
| maschinenqual | ✓ Kompetenzen je Anlage, befähigte Person, M-MQ-1 behoben | ✓ | ✓ | ✓ + E2E | ✓ hängt an anlagen | **[B]** M2 a/M3 a (BetrSichV, TRBS) „zu prüfen“ | 0 PT |
| kontimodelle | ✓ Rechnung, Übernehmen legt neues Schichtmodell an (nie rückwirkend) | ✓ Assistent + Übernehmen | ✓ `pattern.edit` | ✓ + E2E | ✓ | Parameter `sollWochenstunden`, `stundenJeFreischicht` ohne Maske (Q-E). Der Assistent rechnet immer mit 40 h / 8 h | 0,5 PT (generische Maske) |

## 2 Abhängigkeiten im Paket

- `objektbericht` → `posten` (Registry `abhaengigVon`, `modulAktiv` rekursiv). Wachbuchereignisse sind optional: Ohne Wachbuch bleibt die
  Ereignisspalte leer. Oberfläche und E2E zeigen „wirkt nicht“, solange `posten` aus ist.
- `maschinenqual` → `anlagen` (dasselbe).
- Paketübergreifend: `uebergabe` und `fachkraftquote` stecken in Pflege **und** Klinik (`PAKET_MERKMALE`); das Buchen eines der beiden
  Pakete genügt. Keine weitere Paketabhängigkeit.
- Arbeitsübergreifend: Q-E (Grenzen geteilter Dienst / Bereitschaft) = **E-3, W2**; Wachbuch = **E-1/E-4, W5**; D-1 berührt die Stunden-
  rechnung, die auch **P18 (W7, `plan-*.mjs`)** und E-9 (W1) lesen. `website/build.py` bearbeitet auch **W4 (E-10 Kontaktformular)**.

## 3 Gebunden an Entscheidungen (nicht vorweggebaut)

| Thema | Modul | Wer entscheidet |
|---|---|---|
| Preise je Paket (Zielpreise 79/89/129/59 sind keine Entscheidung) und `PAKET_FREIGABEN` (Zustand 4/5) | alle Pakete | Betreiber |
| BewachV-Frist FN-01/02, SV-Eintragsrecht R-1, Kontrollgang-Erkennung W5-b (Mitbestimmung) | wachbuch | Betreiber/Fachberater; Umsetzung W5 |
| Weitergabe an Auftraggeber OB-1/3/4 | objektbericht | Rechtsprüfung |
| Bereitschaft im Stundenkonto (WP-22), Opt-out R3, Ruhezeit R4; Grenze mit Grundlage | bereitschaftsdienst | Betreiber (Tarif/Lohn); Grenze E-3/W2 |
| Besetzungswerte je Niveau Q3 b | pflegequal | Fachentscheidung |
| Versetzung § 99 BetrVG RO-1/2, Sicht RO-3 | rotation | Betriebsratsrechte (offen) |
| BetrSichV/TRBS M2/M3 | maschinenqual | Fachprüfung |
| § 34a-Aufwertung P3 | posten | Fachberater |
| Lohnexport der Modulzeiten | geteilterdienst, bereitschaftsdienst | Fachfragen Lohnexport (offen) |
| KI | — | keine Modulfunktion hängt daran |

## 4 Reihenfolge und Schätzung (W12)

| Schritt | Inhalt | Dateien | PT |
|---|---|---|---|
| E6-1 | **Akzeptanzprüfung je Modul** (test-first): für alle zwölf Module Status wirksam, Pilot-Betrieb mit Paket bucht und Leitung schaltet ein (`modulAktiv`), Abhängigkeit, Oberfläche, Positivkatalog/Matrix je Datenfeld, Maske je Parameter, kein automatisches Buchen | `pruefungen/e6-modulstand.test.js`, `package.json` | 0,5 |
| E6-2 | **Ehrlicher Paketstand** (Q-A, Q-B, Q-C): Zustand 3 als „technisch fertig, im Testbetrieb freischaltbar (fachliche Abnahme offen)“ statt „getestet und abgenommen“; App-Paketbeschreibung aus der Registry (Bestandsmerkmale + Module mit Status „vorläufig“); Preisfeld „Preis nicht festgelegt“ in Rechner und Betreiberansicht | `paketstand.mjs`, `paketliste.mjs`, `main.jsx`, `pakete.jsx`, g9-Tests begründet nachgeführt, v4-Pins | 1 |
| E6-3 | **Moduleinstellungen** (Q-E): generische Parametermaske (nur Leitung, Schreibweg `branchenmoduleZusammen`), zuerst für `kontimodelle`. `geteilterdienst`/`bereitschaftsdienst` erst nach Abstimmung mit W2 (E-3), `wachbuch` nur mit W5 | `src/module/parameter-pflege.js`, `index.js` | 0,5–1 |
| E6-4 | **Website** (Q-D, Q-C): Paketseiten nach tatsächlichem Umfang, Status „im Testbetrieb freischaltbar, noch nicht buchbar, Preis nicht festgelegt“ | `website/build.py`, Website-Prüfungen | 0,5–1 |
| E6-5 | **Geteilter Dienst D-1**: Arbeitszeit beider Abschnitte in Plan-/Konto-/Wochenstunden und Tageshöchstarbeitszeit (nur wenn der zweite Abschnitt gültig ist; den gibt es nur bei wirkendem Modul, Altwege-Wache) | `schutzpruefung.mjs` `dauer`/`brutto`, Prüfungen | 1,5–2,5 |
| E6-6 | Anlagen-Übersichtstext und Artenschild (Pins) | `anlagen.jsx`, `betriebsmittel.jsx`, Fixture | 0,25 |
| E6-7 | `funktionen.json` M1–M12/K1–K4 und `CENTRIC-STAND`-Zeile | Doku | 0,25 |
| (E6-8) | Geteilter Dienst D-2: zwei Stempelpaare je Tag | Zeiterfassung (Kern) | 2–3, eigener Schnitt nach Rücksprache |

Summe W12 ohne E6-8: **4,5–6,5 PT**; mit E6-8: 6,5–9,5 PT.

## 4a Stand D-1 / D-1b (geteilter Dienst, Rechenfehler)

| Teil | Stand | Beleg |
|---|---|---|
| D-1 Arbeitszeit beider Abschnitte (`dauer`, `dauerAm`): Plan-, Ist ohne Stempel, Konto, Lohnstunden, Wochenstunden, Tageshöchstarbeitszeit | behoben (`78c23f46`) | `pruefungen/modul-geteilterdienst-stunden.test.js` |
| D-1b Lohnzuschläge (Nacht, Sonntag, Feiertag, Samstag) auch für den zweiten Abschnitt (`zuschlagTagAddieren`, nur ab heutigem Rechenstand) | behoben (`c509f24d`) | `pruefungen/modul-geteilterdienst-zuschlaege.test.js` |
| D-1c (W10 L-9/L-10/M-5/L-11): eine Gültigkeitsregel `geteilteAbschnitte` (ungültiger zweiter Abschnitt zählt nicht, Hinweis-Befund), `geteilteDauer` aus `src/lib/fachlogik.js` entfernt, Rechenstand 4 (`RECHEN_STAND_GETEILT`), `zuschlagNeu` im Wiederöffnungsereignis | behoben (`044fc476`) | `modul-geteilterdienst-stunden.test.js`, `modul-geteilterdienst-rechenstand.test.js` |
| **M-1 (W13, Koordinatorentscheidung 2026-12-03): Modul aus oder Pilot beendet.** Ein gespeicherter zweiter Abschnitt zählt weiter (geplante Arbeit; Stunden, Konto, Lohn ändern sich durch das Abschalten nicht rückwirkend). Er ist nie unsichtbar: (a) Tagesdetail und Legende des Monatsplans zeigen ihn immer lesend (`dienstZeiten`, „06:00–10:00 · 15:00–19:00“); (b) das Abschalten des Moduls fragt nach und nennt die Zahl der künftigen Dienste mit zweitem Abschnitt in den nächsten 91 Tagen (`geteilteDiensteKuenftig`, `branchenmoduleSetzen`); (c) offener Hinweis-Befund (`GETEILT-RUHE-01`, offen), solange kein Modul wirkt — Ruhezeit ab Ende Abschnitt 2 und Spanne prüft dann niemand. Der Tooltip der Planzelle (`Zelle` in `src/ui/leisten.jsx`) bleibt beim ersten Abschnitt: die Datei ist per SHA-256 gepinnt (`v4-3b-querschnitt-2`), mit der nächsten Pin-Nachführung umstellen | umgesetzt (D-1d) | `modul-geteilterdienst-modulaus.test.js` |
| **L-1 (W13, § 4 ArbZG):** Eine Lücke unter 15 Minuten ist keine Ruhepause — die Pausenpflicht rechnet beide Abschnitte samt Lücke als zusammenhängende Anwesenheit (`pausenAnwesenheit`, `GETEILT_LUECKE_PAUSE_MIN`). Ab 15 Minuten zählt die Lücke als Pause; „zwei Abschnitte zu je vier Stunden brauchen keine Pause“ gilt nur dann | umgesetzt (D-1d) | `modul-geteilterdienst-modulaus.test.js` |
| **L-3 (W13, § 4 ArbZG):** Arbeitszeit für die Pausenpflicht sind immer beide Abschnitte; als Pause zählt die eingetragene Pause plus die Lücke, die Lücke nur ab 15 Minuten (`pausenLuecke`). Beispiel 06:00–10:00 und 10:20–16:30 ohne Pause: rund 10,2 h Arbeit, 20 min Lücke, 45 min nötig, also Befund (vorher fälschlich ok). **L-2:** Der Befundtext der Planprüfung (`server/lib/engine/befunde.mjs`) rechnet mit derselben Anwesenheit (`pausenAnwesenheit`, Zeitumstellungskorrektur aus `bruttoAm` bleibt) und nennt die angerechnete Lücke. **Info:** Der Hinweis „Modul wirkt nicht“ steht in der Planprüfung einmal je Person und Zeitraum (`geteiltInaktivZusammenfassung`) | umgesetzt | `modul-geteilterdienst-modulaus.test.js` |
| **Aufpreis als Platzhalter:** `PAKETE_ROH.aufpreis` erscheint in keiner Ausgabe als Preis (Angebot, Paketkosten, Preis, Rechnungsposition, Zustimmung, Anzeigetexte), solange der Betreiber kein Paket im Code auf Zustand 5 freigibt (`PAKET_FREIGABEN`, leer und eingefroren); ein Betrieb erreicht Zustand 5 nie über seine Daten | abgesichert | `modul-e6-aufpreis.test.js` |
| Abgeschlossene Lohnmonate | unverändert: Schema 2 liest die eingefrorenen Zuschläge `z` und Tagesstunden `std`, Altabschlüsse rechnen mit dem Rechenstand ihres Abschlusses (Wanduhr: ohne zweiten Abschnitt) | `zeit-e-zuschlaege-dst.test.js`, D-1b-Test „Altmonate“ |
| Gestempeltes Ist über die Lücke (ein Paar zählt die Lücke mit) | offen, gehört zu D-2 | — |
| **Notiz Selbsttest:** `src/pruefung.jsx:114` hat eine eigene `dauer()` ohne zweiten Abschnitt (Szenario-Stundensummen des Selbsttests). Die Datei ist per SHA-256 gepinnt (`v4-3b-selbsttest.test.js`, `v4-radiusstufen-basis.json`), deshalb unverändert. Der Selbsttest legt keine geteilten Dienste an, bestätigt also nichts Falsches. Mit der nächsten Pin-Nachführung auf `dauer` aus `regelwerk.js` umstellen. **L-10-Rest (W13):** ebenso die lokale `geteilteDauer` (`src/pruefung.jsx`, Selbsttest-Kopie) bei derselben Pin-Nachführung entfernen bzw. auf `dauer` umstellen | bewusst abweichend | — |

## 4b Stand E6-1 / E6-2

| Teil | Stand | Beleg |
|---|---|---|
| E6-1 Akzeptanzprüfung: je Paket Zustand 3, Zubuchen nur im Pilot, nichts berechnet oder automatisch gebucht; je Modul Einschalten durch die Leitung, Wirkung, Abhängigkeiten, Oberfläche, Datenfelder | fertig (`bd91e55a`), geschärft nach W13 (`432678b7`: echte Handler, Betreiberweg, Leitung/Planung ohne pakete und Pilot, Mitbestimmung fehlt ⇒ verweigert) | `pruefungen/modul-e6-pakete.test.js`, `pruefungen/modul-e6-schreibweg.test.js` |
| Q-A Zustand 3 heißt „technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen“; ab Zustand 3 kein „In Vorbereitung“ mehr; „eingeschränkter Umfang“ in der Pilotanzeige nur, wenn etwas in Vorbereitung ist | fertig (E6-2) | `pruefungen/modul-e6-paketstand.test.js`; nachgeführt: `g9-verkauf`, `g9-nachtrag`, `g9-nachtrag2`, `pilot-anzeige`; Doku `wp19-0b-nachweis.md` |
| Q-B App-Paketbeschreibung aus der Registry (`paketBeschreibung`: Bestandsmerkmale, Module „technisch fertig und im Testbetrieb freischaltbar (fachliche Abnahme offen)“, Geplantes „In Vorbereitung“); Selbststart-Texte nennen die Module „im Pilot nach Freischaltung durch den Betreiber“ | fertig (E6-2) | wie oben; Pin `v4-3b-einstieg` (main.jsx, nur Text) begründet neu gemessen |
| Q-C „Preis nicht festgelegt“: Rechner (`paketeAngebot().preisText`), Betreiberansicht (über `paketZustandText`, `pakete.jsx` unverändert), Paketanzeige | fertig (E6-2) | wie oben |
| Website (`website/build.py`: Texte „Geplanter Umfang. Noch nicht verfügbar“, Q-D) | offen; Koordinator 03.12.: kommt mit der Website-Überarbeitung (Hallmark), nicht in E6-4 durch W15 | — |
| E6-3 Moduleinstellungen (Q-E): generische Parametermaske `src/module/parameter-pflege.js`, zunächst nur `kontimodelle` (`sollWochenstunden`, `stundenJeFreischicht`); ändern nur `org.edit` über `branchenmoduleZusammen`, Typ und Bereich am Server (ungültig 403), andere Rollen verworfen; RECHTEMATRIX: bestehende Zeile „Branchenmodule: Schalter, Parameter“, Absatz Kontimodelle ergänzt. Geteilter Dienst und Bereitschaft folgen mit W2 (E-3), Wachbuch mit W5 | fertig (`f20be54c`) | `pruefungen/modul-e6-parameter.test.js` |
| E6-6 Anlagen-Übersichtstext („Anlagen pflegen“ statt Betriebsmittel der Art Anlage) und Artenschild „Anlage“ in der Betriebsmittelansicht | fertig (`453b7dfb`) | `pruefungen/modul-e6-anlagen-text.test.js`; Pin `v4-3b-branchenmodule` begründet nachgeführt |
| E6-7 `funktionen.json` M1–M12/K1–K4: Blocker nennen, was technisch und fachlich offen ist, und dass die Live-Prüfung ohne gebuchtes Paket im Prüfbetrieb offen ist; Belege um die lokalen Prüfungen ergänzt (zählen nicht als geprüft). Status (entwickelt/live/geprüft) und Blockerart unverändert | fertig | `node werkzeug/kennzahlen.mjs pruefen` |
| E6-8 Stempeln je Abschnitt (D-2) | eigener Auftrag (Koordinator 03.12.) | — |

## 5 Fragen an den Koordinator

1. **Q-A Wortlaut Zustand 3:** Darf ich „getestet und abgenommen“ in der Anzeige ersetzen durch „technisch fertig, im Testbetrieb
   freischaltbar – fachliche Abnahme offen“? Die Zustandslogik bleibt, nur der Text ändert sich. Empfehlung: ja, das folgt aus E-6.
2. **Q-E und E-3:** Baut W2 die Grenzen für geteilte Dienste und Bereitschaft (mit Grundlage) selbst in der Oberfläche? Dann
   liefere ich die generische Parametermaske nur für Kontimodelle und W2 hängt seine Felder daran (oder baut eigene).
3. **D-1** berührt die zentrale Stundenrechnung (`dauer`), die W7 (P18) und W1 (E-9) lesen. Freigabe für den Schnitt E6-5?
4. **E6-8** (zwei Stempelpaare je Tag) jetzt oder als eigener Auftrag?
