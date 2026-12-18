# WP-I30 Teil 1 — F5 Nachrichten-Werkstatt (Vorlagen, deterministisch, Schalter aus)

Stand: Teil 1 implementiert und lokal getestet. Nicht integriert, nicht auf Staging geprüft, nicht fachlich freigegeben.
Echte Modellaufrufe mit Personendaten bleiben hinter E-25/E-26; in diesem Stand gibt es **keinen** Modellaufruf (kein Gateway eingehängt, Anbieter aus).
Bereitschaftsanalyse: „gegen Attrappe; live E-25“.

## Was es ist

Die Planung/Leitung entwirft eine Mitteilung an Beschäftigte. Die Werkstatt liefert einen **Textentwurf** aus einem geschlossenen Katalog neutraler deutscher Vorlagen
und die **Liste der Personen, die angesprochen werden dürfen**. Sie **sendet, speichert und plant nichts** (`gesendet: false`).

| Vorlage | Parameter | Platzhalter |
|---|---|---|
| `schichtwechsel` | datum, dienstart, einheit | Datum, Dienstart, Uhrzeit (aus der Dienstart der Sicht), Einheit |
| `planaenderung` | datum, einheit | Datum, Einheit |
| `dienstplan_veroeffentlicht` | monat | Monat |
| `erinnerung_dienstplan` | monat | Monat |
| `dienstbeginn_erinnerung` | datum, dienstart, einheit | Datum, Dienstart, Uhrzeit, Einheit |

| Teil | Datei |
|---|---|
| Serverseitiger Kern | `server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs` (`nachrichtenEntwurf`, `NACHRICHTEN_VORLAGEN`) |
| Tests | `pruefungen/intelligence-nachrichten-werkstatt.test.js` (läuft in `pruefung:intelligence`, keine Verdrahtung nötig) |

**Zugang: nur `leitung` und `planer`** (Positivliste F5, `rolleDarf`; die Positivliste enthält F5 für PLANUNG, sie wurde nicht geändert). Schichtverantwortung, Beschäftigte, Betriebsrat, Kunde, Betreiber, anderer Betrieb: `KI_ROLLE` bzw. `KI_NICHT_GEFUNDEN`, ohne dass etwas geladen wird.

## Regeln (per Test belegt)

- **Schalter aus (Vorgabe):** `gatewayAn(schalter)`, beide Ebenen `"an"`, sonst `KI_AUS` vor allem anderen; dazu Freigabe `F5` (`funktionenFreigegeben`), sonst `KI_FUNKTION`.
- **Nur Rollensicht und ausdrückliche Parameter:** Platzhalter werden ausschließlich aus `bestandFuerRolle` und der Anfrage gefüllt. Keine Namen, kein Freitext, keine Abwesenheit, kein Grund, keine Klärung, kein Betriebsratsdatum, keine Ist-Zeit.
- **Entwurfsregel:** ein Tag oder Monat, der für Beschäftigte noch Entwurf ist (`istEntwurfstag`), wird nicht in einen Text an Beschäftigte geschrieben: `abgelehnt`, Grund `entwurf`; ein Tag in der Vergangenheit: Grund `vergangen`. Ausgabe ohne Entwurf und ohne Empfänger.
- **Verbotsprüfung des endgültigen Textes und Betreffs** (auch des vom Modell polierten): Leck-Prüfung (`textPruefen`, Sperrliste aus den Personen der Sicht: Gesundheitsbegriffe, Kontaktdaten, Namen), zusätzliche Gesundheitsstämme (krank, Attest, Diagnose, Grippe, Chemo, Klinik, Schwangerschaft …) und harte Muster für E-Mail/Telefon/Adresse. Befund: Entwurf **verweigert** (`verbotener_inhalt`), nicht angezeigt. Ein Sweep über ein Jahr Tage und Monate zeigt, dass übliche Ausgaben nicht zu Unrecht abgelehnt werden (die Vorlagen sind so gesetzt, dass eine Jahreszahl nicht vor Fließtext steht: die Leck-Prüfung hielt „2026 gibt es …“ für eine IBAN).
- **Empfänger:** Beschäftigte (`mitarbeiter`, `subplaner`) des Betriebs in der Sicht, am Bezugstag im Dienstverhältnis, bei Tagesvorlagen aus der genannten Einheit; nie die Absenderin, Leitung/Planung, Betriebsrat, Ausgeschiedene. **Abwesenheiten, Krankmeldungen und Klärung ändern die Liste nie.** Höchstens 200 (`gekuerzt`), Betrieb höchstens 1000 Personen.
- **Gateway (optional, nur Attrappe/Gateway-Weg):** nur für `leitung`/`planer`; das Modell bekommt **die Vorlage mit Platzhaltern** (`{Datum}` …), nie ein Datum, eine Dienstart, eine Einheit oder einen Namen (Positivliste F5: keine Betriebsdaten). Der Rückgabetext zählt nur, wenn die Kennzeichnung stimmt, jeder Platzhalter vorkommt wie in der Vorlage und die Verbotsprüfung des gefüllten Textes besteht; sonst bleibt der deterministische Text. Ohne Gateway/Anbieter: `modell: nicht verfügbar`, der deterministische Entwurf wird gezeigt. Fehlertexte verlassen das Modul nie.
- **Grenzen:** Betreff höchstens `TITEL_MAX` (120), Text höchstens `TEXT_MAX` (500) der Mitteilungen; Empfänger 200; keine Wiederholung der Anfrage in einer Meldung; kein console, kein Schreiben, kein Netz, keine Umgebungsvariable (Quelltextprüfung).
- Keine Route, kein neues Recht: `RECHTEMATRIX.md` und das Routeninventar bleiben unverändert.
- **Mutationsprüfung:** Empfänger nach Krankabwesenheit filtern: 10 Tests schlagen an; Entwurfsregel entfernen: 4; Verbotsprüfung entfernen: 25.

## Erledigt / offen

| Punkt | Stand |
|---|---|
| Vorlagenkatalog, Empfängerliste, Entwurfsregel, Verbotsprüfung, Schalter, Rollen, Tests | erledigt (dieser Stand) |
| **Versand** | **offen (späteres Teilpaket, Produktentscheidung):** über das bestehende Mitteilungssystem (`mitteilungen.mjs`: Titel/Text-Grenzen; `zustellregeln.mjs`: Entwurfsregel, RB-4, neutrale Hinweise nach außen, Bremsen) mit eigenen Sperren; Zustimmung der Absenderin vor dem Anlegen; nichts wird automatisch gesendet oder geplant |
| **Route/Oberfläche** | **offen:** Eine Route nach dem Vorbild `/api/hilfe/*` (Arbeitssitzung, `bremse`, Schalter, `arbeitssitzung.test.js`, Routeninventar, `RECHTEMATRIX.md`) und eine Oberfläche (Entwurf bearbeiten, Empfänger wählen) sind nicht eingehängt; Betreiberfreigabe nötig |
| **Modelltext live (E-25/E-26)** | **offen:** nur gegen die Attrappe getestet; ein echter Anbieter erst nach E-25/E-26 und dem Gateway-Weg `/ki` |
| Freitext der Nutzerin („Entwurf aus Stichworten“, Übersetzung) | offen: braucht Eingabewarnung (Plan: Gesundheitswörter blockiert), Namenspolitik (`fremdtext`) und Gateway; hier bewusst nicht enthalten |
| Weitere Vorlagen (z. B. Schulung, Tauschaufruf) | offen: je Vorlage Platzhalter, Sicht und Verbotsprüfung neu prüfen |
| Positivliste F5 hat `felder: []` | unverändert; passt, weil dem Modell nur die Vorlage ohne Betriebsdaten gegeben wird |

## Nachtrag (Review)

- Verbotsprüfung gehärtet (lokale Zusatzliste, `leckpruefung.mjs` unverändert): zusätzliche Stämme quarant, psych, infekt, erkält, magen, isolation, urlaub, abwesen, fehlzeit und das Einzelwort „AU“; geprüft wird auch eine Fassung, in der aufeinanderfolgende Einzelbuchstaben zusammengezogen sind („K r a n k“, „K-r-a-n-k“, „A U“); Umlaute werden vorher normalisiert. Harmlose Namen (Früh, Station 3, Geschäftsstelle, Nachtwache, Wohnbereich Ost, Kurzdienst) bleiben zulässig (Negativtests).
- Wortlaut `dienstbeginn_erinnerung`: „… zum Dienstbeginn, falls Sie eingeteilt sind“ — wahr für alle Empfänger der Einheit.
- **Offen für den Versandschritt/die Oberfläche:** Die Empfängerliste einer Tagesvorlage ist „alle Beschäftigten der Einheit“, nicht „die Eingeteilten“. Der Versandschritt und die Oberfläche müssen diese Bedeutung der Empfänger der Absenderin eindeutig zeigen.

---

# WP-I30 Rest — Stichworte, vorformulierte Übersetzungen, dunkler Weg und Karte, Herkunftskennzeichnung

Stand: implementiert und lokal getestet (gezielte Läufe, `--maxWorkers=2`, kein Volllauf, kein Browser). Nicht integriert, nicht auf Staging geprüft,
nicht produktiv, nicht unabhängig reviewt. In der Produktion AUS: beide Wege antworten 404, solange die Konstante `NACHRICHTENWERKSTATT_AN` im Code
`false` ist (Vorgabe, keine Umgebungsvariable; `w71-schalter-ausnahmen`, `schalter.mjs`, `RELEASE-SCHALTER.json` unverändert). Kein Modellaufruf, kein Anbieter,
kein Netz, keine echten Daten.

| Teil | Datei |
|---|---|
| Kern: Stichworte (`vorlage: "freitext"`), Sprache, Eingabewarnung | `server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs` |
| Vorformulierte Übersetzungen (en, pl, tr) | `server/lib/intelligence/funktionen/nachrichten-sprachen.mjs` |
| Herkunftskennzeichnung (V-P18), reine Funktion | `server/lib/intelligence/herkunft.mjs` |
| Weg `GET /api/nachrichtenwerkstatt/status`, `POST /api/nachrichtenwerkstatt` | `server/funktionen/nachrichtenwerkstatt.mjs` (Bremse `GRENZEN.nachrichtenwerkstatt`, 20 je Minute je Person) |
| Karte (dunkel) in Prioritäten | `src/ansichten/intelligence/NachrichtenWerkstatt.jsx`, Abrufe in `src/speicher.js` |
| Rechte, Inventar | `RECHTEMATRIX.md` (zwei Zeilen), `pruefungen/routen-inventar.test.js`, Leserliste in `pruefungen/arbeitssitzung.test.js`, `werkzeug/v4-inventar.mjs` |
| Tests | `pruefungen/intelligence-nachrichten-rest.test.js` (35), `pruefungen/intelligence-werkstatt-http.test.js` (26, beide Wege), `pruefungen/intelligence-werkstatt-ui.test.js` (17); alle laufen in `pruefung:intelligence` |

## Regeln (per Test belegt)

- **Stichworte:** ein kurzer Hinweis (3 bis 200 Zeichen) in einem festen Rahmen („Guten Tag, ein Hinweis der Planung: … Vielen Dank.“). **Eingabewarnung vor allem anderen:** Gesundheits-, Abwesenheits-, Kontakt- und Namensangaben (Namen aus der Sicht), Platzhalter-Klammern und auseinandergezogene Buchstaben werden abgelehnt (`grund: eingabe_gesperrt`, fester Text), der Text wird nie wiederholt und erreicht das Gateway nie. Steuer- und Null-Breite-Zeichen werden entfernt.
- **Gateway für Stichworte (nur Attrappe/Gateway-Weg):** bekommt ausschließlich `Stichworte: <geprüfter Text>`; das Ergebnis zählt nur mit Kennzeichnung, höchstens 500 Zeichen, **ohne Zahl, die nicht in den Stichworten stand**, und bestandener Verbotsprüfung; sonst bleibt der deterministische Text.
- **Übersetzung (en, pl, tr):** geschlossener, vorformulierter Katalog je Vorlage, Datum, Monat und Uhrzeit in der Sprache, Dienst- und Bereichsnamen unverändert; **kein Modell**. Die Antwort trägt `uebersetzung: { status: "vorformuliert", geprueft: false, hinweis }` und die deutsche Fassung (`original`); Empfänger sind sprachunabhängig. Jede Fassung besteht die Verbotsprüfung über ein ganzes Jahr (`2026-11-02 …`), die deutsche Fassung zu denselben Werten ebenfalls. Fremdsprachige Texte sind von der Schriftprüfung (Latin-1) und den deutschen Gesundheitsstämmen ausgenommen; Kontaktmuster, Platzhalter und Personennamen gelten weiter.
- **Stichworte in Fremdsprache:** nur über das Gateway; ohne Ergebnis bleibt der deutsche Text mit `uebersetzung.status: "nicht_verfuegbar"`.
- **Herkunft (V-P18):** die Antwort des Weges trägt `herkunft` (`systemgestuetzt` für Vorlage und Katalog, `ki`, sobald ein Modelltext übernommen wurde). Die Karte zeigt „Systemgestützt erstellt“ bzw. „KI-unterstützt erstellt“ und nach einer eigenen Änderung des Textes „… und manuell bearbeitet“. Ohne Modelltext kommt das Wort „KI“ in der Oberfläche nicht vor. Es gibt keinen Versand-Knopf.
- **Weg:** gleiche Reihenfolge wie WP-I20 (Konstante, Sitzung, wirksame Rolle, zweiter Faktor, Betrieb mit Schalter F5, Bremse, Rumpf, Kern); nur Leitung und Planung; Rolle, Person, Raum, Betrieb aus der Sitzung; 2 KB Rumpf; Fehlertexte nennen nie Eingaben.

## Offen / Fachfragen

1. **Versand** bleibt eine Produktentscheidung (bestehendes Mitteilungssystem mit eigenen Sperren; Zustimmung der Absenderin); die Karte erlaubt nur Bearbeiten und Kopieren.
2. **Sprachen:** welche Sprachen die Betriebe brauchen, und eine Prüfung der vorformulierten Fassungen durch Sprachkundige (Betreiberwissen). Nicht lateinische Schriften (ru, uk, ar) brauchen eine Entscheidung zur Schriftregel: die Namenspolitik des Gateways sperrt fremde Schrift (`fremdeSchrift: sperren`), eine Modellübersetzung in diese Sprachen wird dort vom Gateway verworfen.
3. **Herkunft „systemgestützt und manuell bearbeitet“** ist im Beschluss nicht genannt (nur „KI-unterstützt und manuell bearbeitet“); sinngemäß ergänzt, Wortlaut rechtlich bestätigen (zusammen mit H-32/H-33 und der Rechtsprüfung `P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md`). Unbekannte Herkunft wird als „ki“ gekennzeichnet.
4. **Modelltext live** weiter erst nach E-25/E-26; kein Gateway im Weg.

## Review-Nachträge (Opus-Review 11.12.2026)

- **Freie Vorlage und Entwurfsregel (C-3):** die Vorlage `freitext` (Stichworte) umgeht die Entwurfsregel (`&& !frei`): die Planerin kann Unveröffentlichtes selbst hineinschreiben; die Empfänger richten sich nach dem heutigen Tag. Bewusst so (der Text stammt von der Absenderin selbst, nicht aus dem Plan); in der Rechtematrix ausdrücklich genannt.
- **Vorgemerkt, nicht umgesetzt (C-1):** die Eingabewarnung erkennt nur deutsche Gesundheitsbegriffe. Vor dem Gateway-Weg bzw. E-25 auf weitere Sprachen nachziehen.
- **Vorgemerkt, nicht umgesetzt (C-2, betrifft WP-I31):** der F6-Erklärtext-Pfad ruft das Gateway ohne lokale `textPruefen`-Vorprüfung (nur der neue Zuordnungspfad prüft vorher). Vor dem Einhängen eines Gateways angleichen (der alte Test sendet „ZEBRA-4711“ und erwartet den Aufruf; Test dann bewusst anpassen).

## Nachtrag 12.12.2026 (C-1 umgesetzt)

Die Eingabewarnung erkennt jetzt auch englische, polnische und türkische Gesundheits- und Abwesenheitswörter (Wortanfang nach Normalisierung), für die
Stichworte und für den Modelltext; die festen Vorlagen sind davon ausgenommen. Die Liste ist eine Heuristik (lieber zu viel verweigern), keine vollständige Erkennung.
Tests: `intelligence-nachrichten-rest.test.js` (rot → grün, mit Gegenprobe deutscher Wörter). Nicht unabhängig reviewt, Schalter unverändert aus.
