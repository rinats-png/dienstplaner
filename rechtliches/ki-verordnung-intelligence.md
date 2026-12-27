# KI-Verordnung: Einordnung von CENTRIC Intelligence

**Status: ENTWURF — nicht veröffentlichen.** Revision R2, Stand 2026-11-07. Keine Rechtsberatung, kein Kanzleigutachten, keine Konformitätsbewertung. Die Einordnung ist vorläufig und funktionsbezogen. Anwendungsdaten der Verordnung wurden in diesem Lauf **nicht** gegen amtliche Quellen geprüft; die im Dossier genannte Verschiebung der Hochrisiko-Pflichten (02.12.2027) ist „aus Dossier übernommen, nicht gegengeprüft“ und darf nicht als Rechtsstand zitiert werden. [ZU_KLAEREN: aktuellen Anwendungsstand der Verordnung (EU) 2024/1689 und etwaiger Änderungsrechtsakte prüfen]

## 1. Ist-Stand im Quelltext

- Spezifikation: `docs/intelligence/CENTRIC-INTELLIGENCE.md` sieht Claude-Modelle über die direkte Anthropic-API oder eine Cloud-Plattform in einer EU-Region vor; die Anbieterentscheidung ist laut `ARCHITEKTUR-ABGLEICH.md` offen.
- Code: `server/lib/intelligence/gateway/` enthält Gateway, Prüfer, Limits, eine **Attrappe** (simulierter Anbieter für Tests und Demo), einen Notschalter (zwei unabhängige Schalter, Vorgabe aus, fail-closed) und einen **Live-Stumpf** (`anbieter-live.mjs`), der ohne Netzcode ist und gesperrt bleibt, solange das Freigabe-Gate aus fünf Bedingungen nicht erfüllt ist; die Live-Anbindung (WP-I18) fehlt. Die Dateien nennen ausdrücklich, dass `server.mjs` sie nicht verdrahtet. Nach diesem Stand gibt es keinen Pfad, der personenbezogene Daten an einen KI-Anbieter sendet (Quelltext-Lesung, nicht laufzeitgeprüft).
- Die in der Planung genannten Stufen `modell.mock`, `modell.test` und `modell.live` sind als Namen im Quelltext nicht vorhanden. Faktisch bestehen Attrappe, Notschalter und Live-Stumpf mit dem Hinweis, dass ein echter Adapter erst nach Betreiberfreigabe (Anbieterbedingungen, AVV, DSFA, Mitbestimmung) eingehängt werden darf. Das Stufenmodell unten ist ein Vorschlag. [ZU_KLAEREN: Gate-Benennung und -Logik mit Entwicklung abstimmen]

## 2. Rechtlicher Rahmen (nicht gegengeprüft)

Verordnung (EU) 2024/1689: Art. 4 (KI-Kompetenz), Art. 5 (verbotene Praktiken), Art. 6 mit Anhang III Nr. 4 (Beschäftigung, Personalverwaltung, insbesondere Aufgabenzuweisung auf Grundlage individuellen Verhaltens oder persönlicher Merkmale sowie Überwachung und Bewertung), Art. 26 (Pflichten der Betreiber). Unabhängig davon gelten DSGVO (Art. 5, 6, 9, 22, 25, 28, 32, 35), BetrVG § 87 und tarifliche Regeln.

## 3. Funktionsbezogene Einordnung (vorläufig)

| Funktion | Risiko | Vorprüfung | Anforderung |
|---|---|---|---|
| Erklärung eines vom regelbasierten Kern festgestellten Befunds | begrenzt, wenn nur Text erklärt | Ein- und Ausgabe exakt prüfen | Regelkennung, Stufe und Rechtsstand unverändert; kein erfundener Verstoß |
| Import: Spalten- und Kürzelerkennung | Dateien mit sensiblen Listen | keine Hochrisikoeinstufung ohne Zweckprüfung | Metadaten zuerst, Schwärzung, Löschfristen |
| F13 Planvorschlag | Aufgabenzuweisung zwischen Beschäftigten | Anhang III Nr. 4 naheliegend, sofern auf Verhalten oder Merkmale gestützt; Ausnahmen nach Art. 6 Abs. 3 gesondert | keine Live-Freigabe ohne schriftliche Klassifizierung, menschliche Aufsicht, Prüfpfad |
| F18 Plan-Gutachten | Bewertung von Plan und Personen | Leistungsbeurteilung, Ungleichbehandlung | nur nachvollziehbare Fakten, keine Persönlichkeitsurteile |
| Ersatzsuche, Personalauswahl | unmittelbare Beschäftigtenentscheidung | je Modelllogik hochriskant möglich | keine automatisierte verbindliche Auswahl |
| Erklärung interner Regeln | falsche arbeitsrechtliche Aussagen | begrenzt bei deterministischer Quelle | Quelle, Version und Unsicherheit offenlegen |

## 4. Freigabebedingungen (Soll)

1. Zweckbestimmung und Anhang-III-Prüfung je Funktion schriftlich; bei Berufung auf Art. 6 Abs. 3 deren Voraussetzungen und Dokumentationsfolgen prüfen.
2. **Keine produktive KI-Übermittlung ohne ausdrückliche Betreiberfreigabe**, vorher: Empfänger, Vertrag und Unterauftrag in AVV Anlage 2, Verarbeitungsort, Drittlandzugriffe, Aufbewahrung und Nutzung für Training (Ausschluss vertraglich), Verschlüsselung, Datenschutzerklärung und VVT angepasst.
3. Minimierung: nur erforderliche Felder; Gesundheitsdaten, Geburtsdaten, Disziplinarangaben standardmäßig ausgeschlossen.
4. Festes Antwortschema, Validierung, Quellenbeleg, Trennung von Anweisung und Daten, Abwehr von Prompt-Injection; Modellantworten dürfen Rechte-, Kosten- und Authentifizierungsprüfungen nie umgehen.
5. Menschliche Freigabe für Schichtzuordnung, Veröffentlichung, Leistungsbeurteilung und disziplinarisch relevante Maßnahmen.
6. Fairnessprüfung auf Benachteiligung nach geschützten Merkmalen.
7. DSGVO-Bewertung und gegebenenfalls DSFA je Betrieb (`dsfa-screening.md`); Information der Beschäftigten und Beteiligung der Arbeitnehmervertretung.
8. Kosten- und Mengenbegrenzung fail-closed.
9. Protokollierung mit Modellversion, Zweck, minimiertem Inhalt, Kostenlimit und Prüfnachweis; keine unnötige Speicherung von Freitext mit Personenbezug.
10. **Freigabestufen (Vorschlag):** `mock` (Attrappe, Standard in Entwicklung, Test und Demo), `test` (echter Anbieter nur mit synthetischen Daten, getrennter Arbeitsbereich), `live` (echte Daten). Der Wechsel zu `live` verlangt eine dokumentierte Betreiberentscheidung und aktualisierte AVV-Anlage, Datenschutzerklärung, VVT und Betriebsvereinbarung.

## 5. Entscheidungen, die nicht automatisch getroffen werden dürfen

- Ob F13 oder F18 rechtlich Hochrisiko-KI sind (hängt von Zweckbestimmung und Umsetzung ab).
- Ob personenbezogene Daten an die direkte Anthropic-API, eine Cloud-Plattform oder einen anderen Anbieter übermittelt werden dürfen.
- Ob eine Betriebsvereinbarung die konkrete Verarbeitung trägt.
- Ob KI-gestützte Planung diskriminierungsfrei und arbeitszeitrechtlich korrekt ist.

Dokument- und Aussagenaußenwirkung: In AGB, Datenschutzerklärung und AVV gilt KI bis zur Freigabe als **nicht aktiv**.

## 6. Technische Beschreibung des Stands (Nachtrag 2026-12-15, Quelltext-Lesung, ohne Rechtsbewertung)

Dieser Abschnitt beschreibt nur, was der Quelltext auf dem Stabilisierungsstand tut. Er ist keine Technische Dokumentation und kein Nachweis menschlicher Aufsicht im Sinne der Verordnung und enthält keine rechtliche Einordnung, keine Klassifizierung nach der Verordnung und keine Aussage zur Zulässigkeit; diese Fragen bleiben bei Abschnitt 5. Stand der Belege: Quelltext, nicht auf der Produktion geprüft.

### 6.1 Datenflüsse

| Weg | Stand im Quelltext | Beleg |
|---|---|---|
| Übermittlung an einen KI-Anbieter | Der Gateway- und Transportpfad für Google Gemini (`server/lib/intelligence/transport/*`, `gateway/anbieter-live.mjs`) ist im Quelltext vorhanden, aber **nicht live / gesperrt**, solange nicht alle W112-B-Gates (`CENTRIC_KI_ANBIETER_LIVE=ja`, gültiger Schlüssel, `CENTRIC_KI_AVV_DATUM`, Budgetgrenzen, `CENTRIC_KI_MODUS=an`, sowie `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja` für pseudonymisierte Nutzung oder Vertex AI `europe-west3`) und die Betriebssteuerung erfüllt sind. | `server/lib/intelligence/gateway/anbieter-live.mjs`, `server/lib/intelligence/transport/gemini-server.mjs`, `server/lib/intelligence/konfig/developer-api.mjs` |
| Umgebungsschalter des Gateways | `gateway/schalter.mjs`, `gateway/anbieter-live.mjs` und `transport/gemini-laufzeit.mjs` lesen `process.env` nicht selbst, sondern erhalten `env` als Parameter. Im Aufrufpfad übergeben jedoch `hilfe/gateway.mjs` (`modusAusUmgebung(process.env)`, `geminiGatePruefen(process.env)`) und `transport/gemini-status.mjs` (`geminiBetriebsStatus(env = process.env)`) `process.env`; zudem prüft `server/funktionen/daten.mjs:2873` `process.env.CENTRIC_KI_MODUS === "an"` direkt. Alle Aktivierungsschalter (`CENTRIC_KI_MODUS`, `CENTRIC_KI_ANBIETER_LIVE`, `CENTRIC_KI_ANBIETER_SCHLUESSEL`) bleiben fail-closed (Vorgabe aus). | `gateway/schalter.mjs`, `gateway/anbieter-live.mjs`, `transport/gemini-laufzeit.mjs`, `hilfe/gateway.mjs`, `transport/gemini-status.mjs`, `server/funktionen/daten.mjs` |
| Modellkatalog | Nur Konfiguration (Kennungen und Preise der Stufen 1 bis 3), ohne Netz, Schlüssel und Adresse. Die Stufennamen `modell.mock`, `modell.test`, `modell.live` gibt es im Quelltext nicht. | `anbieter/modellkatalog.mjs` |
| Eingabe der Funktionen | Aus der Rollensicht, geschnitten durch eine Positivliste je Funktion (erlaubte Rollen, Felder, Personenbezug, Fremdtext); alles Übrige wird verweigert. | `server/lib/intelligence/positivliste.mjs`, `felder.mjs`, `faktenpaket.mjs` |
| Protokoll des Gateways | Weißliste ohne Personen, Texte, Schlüssel und Raum; das Startereignis ist Pflicht, sonst findet kein Aufruf statt. | `gateway/audit.mjs` |
| Entwicklungswerkzeug | Nicht Teil der Software und nicht Gegenstand dieses Abschnitts (siehe `tom-register.md`, T-24). | |

### 6.2 Zweck und Entscheidungswirkung der Funktionen

Die Funktionen F1 bis F18 stehen in `positivliste.mjs` mit Name, Klasse, Zweck, auslösenden Rollen und Personenbezug. Auf dem aktuellen Stand sind die Funktionsschalter (`ERKLAERER_AN`, `AUSFALL_AN`, `FRAGENDATEN_AN`, `GUTACHTEN_AN`, `PLANERTEXT_AN`, `NACHRICHTENWERKSTATT_AN`, `AENDERUNGEN_AN`, `GOVERNANCE_AN`, `PLANER_AN`) im Code auf `true` gesetzt (`PLANERTEXT_AN=true` öffnet das F13-Funktions-/E-17-Gate: deterministisch sofort nutzbar; Live-LLM bleibt strikt getrennt hinter `CENTRIC_KI_ANBIETER_LIVE=ja`, den W112-B-Gates, `CENTRIC_KI_MODUS=an`, Betriebssteuerung und Credits); auf der Produktion sind nach geprüftem Schalterstand vom 24.12.2026 zudem `CENTRIC_LEITSTAND_HINWEISE=true` und `CENTRIC_ALTPLAN_VORSCHAU=true` aktiv. `FREISCHALTUNG_GESPERRT` und `KI_GESPERRT` sind im aktuellen Quelltext leer (`{}`); F7A ist für den lokalen, serverseitig maskierten Weg freigegeben, während externe Modellaufrufe am Live-/Budget-Tor geschlossen bleiben (weiterhin nicht live; BE-02 `2026-12-24` hinterlegt kalkulatorisch `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket, Altversion `2026-12-21`: `apiBudget: null`). Solange `CENTRIC_KI_ANBIETER_LIVE` nicht auf `ja` steht, entstehen sämtliche Ausgaben rein deterministisch aus festen Satzbausteinen und den Ergebnissen des regelbasierten Rechenkerns. Ein Vorschlag des Planers ändert nichts, bis eine berechtigte Person ihn prüft und die Übernahme bestätigt.

### 6.3 Eingriffsmöglichkeiten im Code

- Übernahme eines Planvorschlags: nur Leitung und Planung mit Recht `plan.edit.all`, nie Demo. Auch im Modus „automatisch“ verlangt der Server die ausdrückliche Bestätigung einer Person (`kontext.bestaetigt === true`, sonst „bestaetigung-fehlt“); die Oberfläche zeigt „Übernahme bestätigen“ erst nach der Prüfung der Auswahl. Belege: `server/lib/engine/planer-uebernahme.mjs`, `src/ansichten/planer-vorschlag.jsx`.
- Der Planer ändert oder entfernt nie einen bestehenden Eintrag und setzt nichts an angehefteten Tagen (`server/lib/engine/planer.mjs`).
- Pause und Steuerung durch die Leitung, Frage nach der Mitbestimmungsvertretung, Notschalter: `server/lib/ki-steuerung.mjs`, `server/lib/schalter.mjs` (`CENTRIC_KI_NOTSCHALTER`, Vorgabe frei, jede unklare Angabe sperrt alle Betriebe).
- Erklär- und Änderungsblatt für Leitung, Planung und Betriebsrat (Gewichtung des Rechenkerns, eingeschaltete Funktionen, Änderungen der Steuerung): `server/lib/intelligence/governance.mjs`, Route `/api/governance`, im Code aktiv (`GOVERNANCE_AN = true`, rein deterministisch ohne KI-Anbieter). Das Blatt trägt den Vermerk „Rechtlich nicht geprüft“.

### 6.4 Schutzmaßnahmen im Code

Gateway: Prüfer des Antwortschemas, Eingabe- und Ausgabegrenzen (`gateway/limits.mjs`), Kosten- und Mengenbegrenzung (`gateway/credits.mjs`, fail-closed), Attrappe für Test und Demo, zwei unabhängige Schalter mit Vorgabe aus. Eingabe: Fremdtext wird gekapselt (`kapsel.mjs`), Personen erscheinen nur unter Aliassen (`alias.mjs`), Leckprüfung (`leckpruefung.mjs`). Ausgabe der Erklärer: Befundarten zu Schutz, Einschränkung, Vorsorge und Abwesenheit nennen nie Art oder Grund; jede Erklärung trägt den Hinweis „rechtlich nicht geprüft“.

### 6.5 Was nicht dokumentiert oder nicht nachgewiesen ist

Fairness- und Diskriminierungsprüfung (Abschnitt 4 Nr. 6): kein Nachweis. Laufzeitverhalten auf der Produktion, Zweckbestimmung je Betrieb, Klassifizierung nach Art. 6 und Anhang III, Angaben zu Anbieter, AVV und DSFA: offen (Abschnitt 5, `dsfa-screening.md`, `auftragsverarbeitung.md`).

### 6.6 Zielvorgaben für die geplante Live-Anbindung (Nachtrag 2026-12-22, noch nicht freigegeben)

Im aktuellen Quellstand bleibt externe KI deaktiviert (nicht live, kein Live-Transport verdrahtet; BE-02 `2026-12-24`: kalkulatorisches `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket, Altversion `2026-12-21`: `apiBudget: null`). Für die geplante V1-Integration sind als verbindliche Leitplanken vorgesehen (Umsetzung, Anbieter-/ZDR-Prüfung und persönliche Betreiber-Abschlussprüfung ohne externe Beauftragung stehen aus):

- **Namenspolitik:** Geplantes V1-Ziel: Klarnamen gekoppelt mit eindeutiger interner Mitarbeiter-ID unter striktem Ausschluss von Gesundheits-, Diagnose- und Bankdaten. Der heutige Quellstand (`server/lib/intelligence/gateway/namenspolitik.mjs`, Zeilen 30–36) erzwingt jedoch derzeit eine fail-closed Sperrpolitik (`sperrliste: "betrieb"`, `kurznamen: "sperren"`, `doppelgaenger: "sperren"`, `fremdeSchrift: "sperren"`, `freigabe: "produktverantwortung"`); eine Klarnamen+ID-Politik erfordert eine bewusste, geprüfte Änderung von `namenspolitik.mjs` im Review.
- **Maximale anbieterseitige Speicherfrist:** höchstens **7 Tage** (bevorzugt Zero Data Retention mit `0 Tagen`), begleitet von Tag-6-Erinnerung und automatischer Tag-7-Pause bei fehlender Bestätigung.
- **Freigabevorbehalt:** Die rechtliche Bewertung (Art. 28/44 ff. DSGVO, Art. 22 DSGVO, EU-KI-Verordnung) bleibt vollständig offen.
