# WP-I20 Teil 1 — F3 Ausfall-Vorschlag (deterministisch, Schalter aus)

Stand: Teil 1 implementiert und lokal getestet. Nicht integriert, nicht auf Staging geprüft, nicht fachlich freigegeben.
Echte Modellaufrufe mit Personendaten bleiben hinter E-25/E-26; es gibt in diesem Stand **keinen** Modellaufruf.

| Teil | Datei |
|---|---|
| Serverseitiger Kern (Schalter, Rolle, Freigabe, Anfrage, Rollensicht, Ausgabe) | `server/lib/intelligence/funktionen/ausfallvorschlag.mjs` (`ausfallVorschlag`) |
| Eine Ruhezeit-Rechnung `ruhezeit.ist` | `server/lib/engine/ersatzfakten.mjs` (`ruheIst`; seit der Betreiberentscheidung 2026-11-29 rechnen Befundfakt, Near-Miss, Spielraum, RB-5 und Vorschlag alle mit Zeitumstellung, Vorgabe `zeitumstellung = true`; Golden für 2026-03-29, 2026-10-25 und einen gewöhnlichen Tag) |
| Ausschluss offener Fälle (Hilfsfunktion außerhalb der Intelligence-Schicht) | `server/lib/klaerung.mjs` (`offenePersonenAm`) |
| Tests | `pruefungen/intelligence-ausfallvorschlag.test.js` (läuft in `pruefung:intelligence`) |

## Regeln (per Test belegt)

- Schalter aus (Vorgabe), danach Sitzung, Rolle (nur `leitung`, `planer`), Freigabe `F3`, Anfrage, Sicht über `bestandFuerRolle`.
- Anfrage ausschließlich `{ ausfaelle: [{ personId, von, bis? }] }`: höchstens 30 Ausfälle, je 14 Tage, zusammen 100 Personentage, 400 Personen (bis 17.12.2026: 5 / 7 / 14; angehoben für die Grippewelle, 15 Personen × 5 Tage = 75 Personentage in einem Aufruf). Mehrere Ausfälle rechnen auf einem gemeinsamen gedachten Stand (Kern, Punkt 11): kein Ersatz doppelt am selben Tag, Ausgefallene nie als Ersatz, Vormerkung (`vorgemerkt`) wirkt auf Ruhezeit und Folgetage der späteren Ausfälle; gierig, nicht optimal; weiter nur Vorschlag. Kein Grund, keine Art, keine Rolle, kein Raum, kein Betrieb.
- Ausgabe: Kennung, Name aus der Sicht, Dienstkürzel und -zeit, Punkte, Hinderung (Regelkennung), Spielraum und `ruhezeit.ist` in Minuten. Keine Abwesenheitsart, kein Grund, keine Notiz, kein Fall, keine Klärungsmarkierung. Text „nicht verfügbar“.
- Kandidaten nur, was die Engine zulässt (Ruhezeit, Qualifikation, Verfügbarkeit, Schutzregeln). Nicht Kandidat: die genannte Person, Personen mit offenem Krankmeldungsfall an dem Tag (kommt als Pflichtparameter `ausgeschlossenAm` vom Aufrufer — die Intelligence-Schicht liest keine Fälle, RB-5).
- Nichts eingeteilt, geschrieben oder versendet; kein Gateway-/Anbieteraufruf.

## Offen

1. **HTTP-Weg:** erledigt, siehe „WP-I20 Rest“ unten (dunkel hinter der Konstante `AUSFALL_AN`, Vorgabe `false`). Die Betreiberfreigabe zum Einschalten steht weiter aus.
2. **Gateway-Text (F3)** mit Schema, Prüfer und Klasse A: fehlt; live E-25.
3. **Golden um Ruhezeit-/Folgegrenzen** (Review-Hinweis #174): **erledigt** (Sammelzweig `sammel/intel-1112`, Abschnitt „Nachtrag 2026-12-11“ unten).
4. **Zeitumstellung in `ruhezeit.ist`:** **überholt, beantwortet** durch die Betreiberentscheidung 2026-11-29 (B, Zeitumstellung): Near-Miss, Spielraum, RB-5 und Ausfall-Vorschlag rechnen seitdem wie die Planprüfung mit Zeitumstellung (ist + Spielraum = Grenze; Golden je Umstellungstag in `intelligence-ausfallvorschlag.test.js`, `server/lib/engine/ersatzfakten.mjs`). Der Text oben und die Angabe „Zeitumstellung unverändert, Produktfrage“ unter „Weiter offen“ geben den Stand vor dem 2026-11-29 wieder.
5. **Betriebsratsmitglieder** sind wie in der Engine Kandidaten (keine eigene Entscheidung in diesem Paket).
6. Hinweis: Krankmeldungsfälle liegen in der Sicht im Speicher; nur der statische RB-5-Wächter (`rb5-klaerung.test.js`) verhindert direkte Lesezugriffe der Intelligence-Schicht.

---

# WP-I20 Rest — dunkler HTTP-Weg und Karte für den Ausfall-Vorschlag

Stand: implementiert und lokal getestet (nur gezielte Läufe, `--maxWorkers=2`; keine Volltests, kein Browser). Nicht integriert, nicht auf Staging
geprüft, nicht produktiv, nicht unabhängig reviewt. In der Produktion AUS: beide Wege antworten 404, solange die Konstante `AUSFALL_AN` im Code
`false` ist (Vorgabe). Es gibt keine neue Umgebungsvariable; `w71-schalter-ausnahmen`, `schalter.mjs` und `RELEASE-SCHALTER.json` sind unverändert.

| Teil | Datei |
|---|---|
| Weg | `server/funktionen/ausfallvorschlag.mjs`: `GET /api/ausfallvorschlag/status`, `POST /api/ausfallvorschlag` |
| Schalter (erste Ebene) | Konstante `AUSFALL_AN` (Muster `AENDERUNGEN_AN`); nur die Prüfungen schalten über den Parameter `an` von `ausfallvorschlagBehandeln` |
| Bremse | `server/lib/schutz.mjs`, `GRENZEN.ausfallvorschlag`: 20 je Minute je Person |
| Rechte, Inventar | `RECHTEMATRIX.md` (zwei Zeilen), `pruefungen/routen-inventar.test.js`, Leserliste in `pruefungen/arbeitssitzung.test.js` |
| Oberfläche | `src/ansichten/intelligence/AusfallVorschlag.jsx` (`AusfallVorschlag`, `AusfallFormular`, `AusfallKarte`), eingehängt in `src/ansichten/prioritaeten.jsx` neben `AenderungenKarte`; Abrufe `ausfallStatus`, `ausfallLaden` in `src/speicher.js` |
| Tests | `pruefungen/intelligence-ausfall-http.test.js` (22), `pruefungen/intelligence-ausfall-ui.test.js` (12); beide laufen in `pruefung:intelligence` (Namenspräfix `intelligence-`) |

## Reihenfolge im Weg (jede Stufe verweigert im Zweifel)

1. Pfad und Methode (404/405), Herkunft (403, nur POST).
2. Konstante `AUSFALL_AN` (aus: 404, **vor** Sitzung und Rumpf).
3. Sitzung (401 nur ohne Sitzung); Betreiber, unbekannte Rolle, Demo-, Sicherungs-, Intelligence-, Platzhalterzugang oder Zugang ohne Person: 403.
4. Wirksame Rolle (`wirksameRolle`: Person im Betrieb, nicht der Zugangscode); Faktor-Pflicht; nur `leitung`, `planer`, sonst 403.
5. Betrieb: `kiBetriebsEntscheidung(einstellungen, "F3") === "OK"`; `status` meldet sonst `verfuegbar: false`, die Liste 404.
6. Bremse (429), Rumpf (zu tief 400, nur der Schlüssel `ausfaelle`, sonst 400), danach der Kern `ausfallVorschlag` (zweite Rollenprüfung gegen die Positivliste, Freigabe, strenge Anfrageprüfung, Sicht über `bestandFuerRolle`).
7. Fehler: nur Codes werden abgebildet (nie ein Text des Kerns); 503 bei vorübergehenden Ablagefehlern; sonst 500 mit allgemeinem Text und Protokolleintrag ohne Daten.

## Per Test belegt

- **Konstante aus:** 404 an beiden Wegen für jeden Wert außer genau `true`, auch ohne Sitzung; Umgebungsvariable wirkt nicht.
- **Rollen:** Leitung und Planung 200 (gleiche Antwort); Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Zugang ohne Person und Zugangscode „leitung“ einer im Betrieb als Beschäftigte geführten Person: 403; ohne oder mit erfundener Sitzung 401, eine gültige Sitzung nie 401.
- **Betrieb:** ohne Freigabe F3 (Pause, Schalter aus, anderer Funktionsschalter, Hauptschalter aus, Frage fehlt oder „ja“, kaputte Einstellung): `verfuegbar: false`, Liste 404.
- **Antwort:** genau die Felder des Kerns (Schlüssellisten exakt geprüft); keine Abwesenheitsart, kein Grund, keine Notiz, kein Fall, keine Klärungsmarkierung, keine Namen von Leitung, Planung, Schichtverantwortung, Betriebsrat, Person mit Abwesenheit oder offenem Fall. Person mit offenem Krankmeldungsfall nie Kandidat (weder direkt noch nahe); ohne den Fall ist sie Kandidat (Gegenprobe).
- **Nichts geschrieben:** Bestand vor und nach mehreren Aufrufen byteweise gleich.
- **Mandanten:** fremder Raum und fremder Betrieb nie sichtbar (beide Richtungen, auch bei gleichen Personenschlüsseln); eine nur im anderen Raum vorhandene Person ist „unbekannt“ ohne Namen; der Rumpf trägt keinen Raum, keine Rolle, keinen Betrieb, keinen Grund (jedes Zusatzfeld auf Rumpf- und Ausfallebene 400).
- **Grenzen:** Rumpfform und -größen (400), Häufigkeit (429, andere Personen frei), Methode, Herkunft, unbekannter Unterweg, Fehlertexte nennen keine Anfragewerte, Quelltext ohne Gateway, Anbieter, Netz oder `process.env`.
- **Oberfläche:** ohne `verfuegbar: true` nichts (kein Platzhalter, kein Wort „KI“), andere Rollen fragen den Server nicht; Anzeige nur der erlaubten Felder, unbekannte Hinderung ohne Rohkennung, Schadtext nur als Text.
- **Mutationsproben (von Hand, Datei danach zurückgesetzt):** Rollenprüfung entfernt: 2 Tests rot (A3). `ausgeschlossenAm` auf leere Liste: 3 Tests rot (A4). Mandantenfilter (Raum fest statt aus der Sitzung): 2 Tests rot (A2, A5). Betriebsfreigabe immer wahr: 2 Tests rot (A2).

## Hinweise für den unabhängigen Reviewer (Rechte, Mandantentrennung, Datensparsamkeit)

1. **Ausschluss offener Fälle (RB-5):** Der Weg übergibt `ausgeschlossenAm = offenePersonenAm(sicht) ∪ offenePersonenAm(eigener Betrieb)`. Die Vereinigung ist Absicht (im Zweifel mehr ausschließen); die Kennungen verlassen den Weg nie. Bitte prüfen, dass die Intelligence-Schicht weiterhin keine Fälle liest (`rb5-klaerung.test.js` unverändert grün).
2. **Antwort nennt `personId` und Namen der Sicht** (Leitung und Planung sehen den ganzen Betrieb; die Schichtverantwortung ist ausgeschlossen). Über die Kennung der genannten Person lässt sich nur ablesen, ob sie im eigenen Betrieb existiert (`unbekannt`) und ob sie an dem Tag einen Dienst hat (`kein_dienst`) — beides ist Planungswissen der Rolle, keine Abwesenheitsangabe. Frage an den Reviewer: Ist „kein_dienst“ für eine Person mit Abwesenheit akzeptabel? Der Kern rechnet den Dienst ohne ihre Abwesenheiten (der Dienst, den sie hätte); `kein_dienst` entsteht daher nur, wenn der Plan keinen Dienst vorsieht, nie wegen einer Abwesenheit (Test: kranke Person ohne Plandienst).
3. **Keine Personenfelder in KI-Fäden:** Es gibt keinen Modellaufruf, kein Gateway, keinen Import aus `intelligence/gateway` (Quelltextprobe im HTTP-Test); der Planer-Positivlistenwächter (`intelligence-planer-projektion`) ist nicht berührt, weil die Planerkette nicht verändert wurde.
4. **Zwei Ebenen:** Konstante und Betriebsfreigabe sind unabhängig; beide Vorgabe aus. Das Einschalten (Konstante `true` im Code) braucht Betreiberfreigabe und ist nicht Teil dieses Pakets.
5. **Statuspfad:** `status` verrät Leitung und Planung nur `verfuegbar`; alle anderen bekommen 403, nicht 404 (wie WP-I24) — bitte bestätigen, dass dies für die Oberfläche (kein Sitzungsende) gewollt ist.
6. **Bremse:** je Person und Raum (`kennungPerson`); die Zählung geschieht nach den Rollen- und Betriebsprüfungen, vor dem Rumpf.

## Review-Auflagen (Opus-Review, umgesetzt)

- **Zweiter Faktor:** Test A7 mit eingeschalteter Pflicht (`CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1`, nur in der Prüfung): eine als Beschäftigte angelegte Sitzung ohne Faktor, deren Person im Betrieb Leitung oder Planung ist, bekommt an beiden Wegen 401 mit `zweifaktor: "neu-anmelden"`, ohne Daten; die Sitzung ist danach beendet. Eine als Leitung angelegte Sitzung weist schon die Sitzungsprüfung ab. Mutation „`rollenSitzungOhneFaktor` aus“: Test rot. Dieselbe Probe (H8) für WP-I24 in `intelligence-aenderungen-http.test.js`, Mutation dort ebenfalls rot; kein Produktcode geändert.
- **500-Pfad:** Test A7 erzwingt einen Fehler in der Betriebsentscheidung (Mock der Prüfung): Antwort nur `{fehler, text}` mit allgemeinem Text, weder Ausnahmetext noch Plandaten. Mutation „Ausnahmetext in die Antwort“: Test rot.
- **Notschalter:** `schalter.prozess` ist in beiden Wegen fest `() => "an"` gesetzt (wie WP-I24); die Abschaltung läuft nur über die Konstante und die Betriebsfreigabe. Wird später `CENTRIC_KI_MODUS` verdrahtet, müssen `server/funktionen/ausfallvorschlag.mjs` und `server/funktionen/planaenderungen.mjs` beide nachgezogen werden.

## Architekturinvariante (Gateway nicht vom Server erreichbar)

`pruefungen/abnahme-c-schalter.test.js` (D) verlangt, dass von `server.mjs` und `server/funktionen/*` kein Import `server/lib/intelligence/gateway/*` erreicht wird. Der Kern `ausfallvorschlag.mjs` importierte bisher `gateway/schalter.mjs` und `gateway/codes.mjs`; das ist entfernt. Die Zwei-Ebenen-Regel und der Fehler `KI_AUS` sind lokal nachgebildet (Muster WP-I24, `aenderungsuebersicht.mjs`); `intelligence-ausfallvorschlag.test.js` („Schalter wie das Gateway“) pinnt die Gleichheit mit `gatewayAn` und `GatewayFehler` über eine Kombinationsmatrix. Der Importtest des Kerns verlangt jetzt: kein Import mit `gateway` im Pfad.

## Weiter offen

- Gateway-Text (F3) mit Schema, Prüfer und Klasse A: fehlt; live erst mit E-25 (nicht Teil dieses Pakets).
- ~~Zeitumstellung in `ruhezeit.ist` (Punkt 4 oben): unverändert, Produktfrage.~~ **Überholt** durch die Betreiberentscheidung 2026-11-29 (B, Zeitumstellung): alle Pfade rechnen mit Zeitumstellung, ist + Spielraum = Grenze (Punkt 4 oben, Golden je Umstellungstag). Die Karte zeigt weiter nur „es fehlen N Min.“ (`spielraumMin`), nicht die Ruhezeit selbst; die Zahl ist die tatsächliche auch an Umstellungsnächten.
- Browser- und Bedienprobe der Karte (isoliert über `werkzeug/isoliert.sh`) steht aus; geprüft ist nur die Darstellung per `renderToStaticMarkup`. Da der Weg dunkel ist, ist die Karte im Browser derzeit nicht erreichbar.
- Aktivierung: nicht erfolgt, nicht vorgesehen.

## Nachtrag 2026-12-11 — Golden für Ruhegrenze und Dienste in Folge (Sammelzweig `sammel/intel-1112`; nur Test, keine Verhaltensänderung)
`pruefungen/intelligence-ausfallvorschlag.test.js`, Gruppe „Golden: Ruhegrenze und Dienste in Folge“ (4 Tests, Rechenkern `ersatzKandidaten` und Ausgabe des Kerns `ausfallVorschlag`; erfundene Daten, Zieldienst Früh 06:00, Vortagsdienste enden 18:59 / 19:00 / 19:01):

- Gesetzesgrenze 11 h: Ruhe 661 und 660 Minuten zulässig (Grenze genau erreicht ist zulässig), 659 ist Near-Miss mit Spielraum 1 (`ruhezeitGesetz`).
- Betriebswert 12 h: 661 / 660 / 659 werden Near-Miss mit Spielraum 59 / 60 / 61 (`ruhezeitBetrieb`, bei 659 `ruhezeitGesetz`, weil auch das Gesetz unterschritten ist); ist + Spielraum = 720.
- Folgegrenze (Einstellung `maxFolge`, hier 6): fünf Dienste in Folge zulässig; sechs sind weder Kandidat noch Near-Miss, auch nicht mit zusätzlich kurzer Ruhe (zählt unter `andere`); eine Lücke im Lauf zählt neu; die Grenze folgt der Einstellung (5 sperrt den Lauf von fünf, 7 lässt den von sechs zu).
- Ausgabe des Kerns: dieselben Zahlen (Minuten, Hinderung), kein Folgegrund und keine gesperrte Person in der Ausgabe.

Mutationen (selbst ausgeführt, zurückgenommen, je rot): `lauf >= maxFolge` zu `>` (4 Tests rot), Spielraum um 1 verschoben (8), Hinderung immer „Betrieb“ (8). Lokal: `intelligence-ausfallvorschlag` und `intelligence-ausfall-http` 49 Tests grün. **Weiter offen (unverändert):** Gateway-Text F3 (E-25), Browser-/Bedienprobe der Karte, Aktivierung (Betreiber), unabhängiges Review/Abnahme.

## Nachtrag 2026-12-12 — Lösungswege Tauschkette und „nicht lösbar ohne Regelabweichung“ (dunkel, hinter `AUSFALL_AN`)

Kern (`server/lib/intelligence/funktionen/ausfallvorschlag.mjs`): Gibt es für den ausgefallenen Dienst keinen direkten Kandidaten, rechnet er zwei Ergänzungen, beide nur im Speicher auf Kopien und mit der Engine (`ersatzKandidaten`):

- `wege`: Tauschketten der Tiefe 2. A hat an dem Tag einen anderen Dienst X, übernimmt nach Abgabe von X den ausgefallenen Dienst (Engine: direkt zulässig), und B übernimmt X (Engine: direkt zulässig, nachdem A gewechselt hat). Personen, die an dem Tag fehlen (Ausfall, offener Fall, Abwesenheit), sind weder A noch B. Grenzen je Ausfalltag: höchstens 6 geprüfte Partner und 3 Wege (`WEGE_GRENZEN`, zählend, keine Uhr; Reihenfolge nach Personenkennung).
- `abweichung`: nur wenn weder Kandidat noch Weg bleibt: `{ aussage: "nicht_loesbar_ohne_regelabweichung", regel, spielraumMin }`; `regel` ist die Ruheregel des nächsten Near-Miss (kleinster Spielraum), sonst `null` (dann ist keine Regel in Minuten bezifferbar). Ein Fehler der Wegesuche ergibt keine solche Aussage.
- Neue Ausgabefelder `wege` und `abweichung` an jedem Ergebnis (sonst `[]` und `null`); `ersatzKandidaten`/Engine unverändert. Keine neue Umgebungsvariable, kein neuer Schalter.
- Oberfläche: `AusfallVorschlag.jsx` zeigt Wege in Worten (ohne Kennungen) und den Satz „Ohne Regelabweichung ist keine Besetzung möglich.“; unbekannte Regelkennungen bleiben ungenannt. Keine neuen Inline-Stile.
- Tests: `intelligence-ausfallvorschlag.test.js` (6 neue, Gruppe „Lösungswege“), `intelligence-ausfall-ui.test.js` (3 neue), Schemaanpassung in `intelligence-ausfall-http.test.js`.

**Nicht gebaut (Produktentscheidung offen, im Register vermerkt):** Teilung der Schicht, Verschiebung von Beginn/Ende, Bereitschaft, Mehrarbeit und der Weg über einen anderen Standort/Springerpool als eigener Lösungsweg (der Springerpool fließt nur über die Punkte der Kandidaten ein). Sie brauchen fachliche Festlegungen (zulässige Teilungen, Grenzen der Mehrarbeit, Bereichsrecht für andere Standorte). Die „Sofortanzeige“ mit Hintergrundsuche und die Deadline 120 s gehören zum Modellweg (Gateway, E-25) und entfallen hier, weil die Suche rein rechnet. Offen bleiben Gateway-Text F3, Browserprobe und Aktivierung.
