# CENTRIC Intelligence — Gemini Developer API (`gemini_generate`)

Stand: 2026-12-31 · Paket: BE-02 / P39 / SURGE-W112 / W-KI-02A / W11-02 / W22-08 · Status: produktiv vorbereitet, Google Business **Paid Tier 1** eingerichtet (geschäftliches Rechnungskonto / dediziertes CENTRIC-Projekt, Kennungen in internen Betreiberunterlagen; optionales Projektlogging AUS, Auto-Aufladung AUS), Live-Gate im Auslieferungszustand fail-closed geschlossen (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_MODUS=aus`, `CENTRIC_KI_AVV_DATUM` **nicht befüllt**)

## 1. Übersicht & Architektur

Die reguläre **Google Gemini Developer API** (`CENTRIC_GEMINI_ENDPUNKT=gemini_generate`, Basis-URL `https://generativelanguage.googleapis.com/v1beta`, **Paid Tier 1 über geschäftliches Google-Cloud-Rechnungskonto / dediziertes CENTRIC-Projekt** (Kennungen in internen Betreiberunterlagen), eingerichtet am `30.12.2026` mit 5,00 € Vorauszahlung, deaktivierter Auto-Aufladung und 70,00 € Projektdeckel; Ländertabelle für deutsche Rechnungsadressen: **Google Cloud EMEA Limited**, sofern keine abweichende Vereinbarung gilt; ältere Entwurfsverweise nennen auch Google Ireland Limited / Google LLC) ist für das zentrale Gateway (`53`) und alle 18 fachlichen KI-Funktionen (`54-F1` bis `54-F6`, `54-F8` bis `54-F18`, `55-F7A` — insgesamt **19 BE-02-Funktionen**) angebunden. Lokale 0-€-Wege (`55-F7B` Dokument-Pipeline und `58` Schwärzung) bleiben **strikt lokal ohne externe KI**.

Die frühere Planungsoption **Anthropic / Claude API** ist für den Produktivbetrieb abgelöst. Entwicklungswerkzeuge (**Claude Code / Anthropic**, **Google Antigravity / Google**) sind strikt von der produktiven Verarbeitung von Kundendaten getrennt (`rechtliches/tom-register.md`, Maßnahme T-24 offen).

### Sicherheits- und Transport-Invarianten

- **Schlüsseltransport:** Der API-Schlüssel wird ausschließlich im HTTP-Header `x-goog-api-key` übertragen — niemals in URL, Anfragekörper, Fehlermeldungen, Audit-Logs oder Status-Endpunkten.
- **Nutzlast-Härtung (`http-transport.mjs`):** Verbindliche `systemInstruction` (Fakten-Treue auf `paket`, Prompt-Injection-Trennung für `fremdtext`, Alias-Schutz, striktes JSON-Ausgabeschema `"text"` / `"bausteine"`) sowie `generationConfig.responseMimeType: "application/json"`.
  - **Korrektur zu `store: false` (W-KI-01A umgesetzt):** Google unterstützt das Feld `store` auf dem nativen Endpunkt `:generateContent` **nicht** (nur auf `/v1beta/interactions`). `server/lib/intelligence/transport/http-transport.mjs` sendet `store` bei `gemini_generate` **nicht** mehr; `konfig/developer-api.mjs` führt `anwendungSendetStoreFalse: false`. Es wird **nicht** zugesagt, `:generateContent` sende `store: false` (Logging wird projektseitig in Google AI Studio abgeschaltet). Für `gemini-4-neon` setzt `http-transport.mjs` `generationConfig.thinkingConfig = { thinkingLevel: "low" }` (im Live-Smoketest verifiziert gegen `MAX_TOKENS`-Abbruch).
- **Pseudonymisierungs-Schranke (fail-closed):** `gemini_generate` bleibt ohne explizites `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja`, `CENTRIC_KI_ANBIETER_LIVE=ja` und echtes **`CENTRIC_KI_AVV_DATUM`** gesperrt (0 Netzaufrufe). Auch bei gesetzter Freigabe gilt `datenschutzModus: "global_pseudonymisiert"` mit `klarnamenGesperrt: true`: ausschließlich HMAC-alias-pseudonymisierte Faktenpakete (0 Klarnamen, **keine Gesundheits-, Diagnose-, Patienten-, Art.-9- oder Bankdaten**).
- **Rollen- und Aufsichtsregeln (BE-10A / BE-10B Variante A):**
  - **BE-10B Variante A:** Keine allein automatisierte Entscheidung (Art. 22 DSGVO); jede KI-Ausgabe ist ein unverbindlicher Vorschlag/eine Erklärung, menschliche Bestätigung ist serverseitig erzwungen (`kontext.bestaetigt === true`).
  - **BE-10A (Hilfe-Assistent F9, umgesetzt in W-KI-01B):** `mitarbeiter` und reine `kunde`-Konten erhalten ausschließlich die deterministische Nicht-KI-Hilfesuche (`modell: { status: "aus" }`); KI-F9 ist in `server/lib/intelligence/positivliste.mjs` auf `["leitung", "planer"]` beschränkt.
- **Mandantenisolation & Preise (BE-02 `2026-12-24`):** Kundenpreise netto/Monat: Intelligence **19 €** (1.000 Credits), Plus **39 €** (2.500 Credits), Max **89 €** (5.000 Credits); Zusatzpaket **15 €** (500 Credits); einmalige Nachbuchungen **25 / 49 / 89 / 159 €** (1.000 / 2.500 / 5.000 / 10.000 Credits). Das `apiBudget` (`8 / 20 / 35 €`, `+4 €` Zusatzpaket, `8 / 20 / 35 / 70 €` Nachbuchungen) ist ausschließlich eine **interne Kostenobergrenze** je Betrieb ohne Querfinanzierung und ohne automatische Nachbuchung.

## 2. Qualitätsorientierte Modellwahl (`CENTRIC_GEMINI_PROFIL=qualitaet`)

Qualität geht vor Geschwindigkeit/Tokenersparnis. Im Qualitätsprofil (`GEMINI_MODELLKATALOG_QUALITAET`) werden anspruchsvolle Aufgaben auf **Gemini Neon** geroutet und bei Bedarf auf **Gemini Carbon** eskaliert; im Standardprofil (`GEMINI_MODELLKATALOG`) dient `gemini-4-hydrogen` als Stufe-2-Alternative:

| Stufe | Modellkennung (`qualitaet`) | Standard-Alternative | Einsatzbereich (19 Funktionen) |
|---|---|---|---|
| Stufe 1 | `gemini-3.5-flash-lite` | `gemini-3.5-flash-lite` | Strukturierte Erklärungen, Hinweise, Übersetzungen (`53`, `F1`, `F2`, `F4`, `F5`, `F6`, `F7A`, `F8`, `F9`, `F10`, `F11`, `F12`, `F14`, `F15`, `F16`, `F17`) |
| Stufe 2 | `gemini-4-neon` | `gemini-4-hydrogen` | Anspruchsvolle Aufgaben: `54-F3` (Ausfall-Vorschlag), `54-F13` (Planvorschlag-Erklärung), `54-F18` (Plan-Gutachten) sowie erste Eskalationsstufe |
| Stufe 3 | `gemini-4-carbon` | `gemini-4-carbon` | Höchste Eskalationsstufe für komplexe Gutachten, schwierige Regelkonflikte und mehrdimensionale Analysen |

Thinking-/Reasoning-Tokens (`thoughtsTokenCount`) werden vollständig als Ausgabetokens abgerechnet; `promptCaching` ist deaktiviert (`false`), gemeldete Cache-Tokens zählen vollständig zu den Eingabetokens.

## 3. Verarbeitungsort, Drittlandtransfer, Vertragsnachweise & Aufbewahrung (Stand 2026-12-31)

Geprüfte Primärquellen (Abgleich `2026-12-30/31`; siehe auch `rechtliches/rechtsquellen.md`):
- Google APIs Terms: `https://developers.google.com/terms`
- Gemini-Zusatzbedingungen (Paid Services): `https://aistudio.google.com/docs/terms` / `https://ai.google.dev/gemini-api/terms`
- Processor DPA (**Version 10 vom `07.05.2026`**): `https://business.safety.google/processorterms/`
- Vom Prozessor-DPA erfasste Diensteliste (**`27.04.2026`**, nennt Gemini API Paid Services ausdrücklich): `https://business.safety.google/services/`
- Liste nach **DPA § 11.2** (**`12.12.2025`** — nennt nur Workspace/Voice und RCS, **keine** dienstspezifische Zuordnung für Gemini Developer API!): `https://business.safety.google/subprocessors/`
- Google-Vertragsgesellschaft (Ländertabelle): `https://cloud.google.com/terms/google-entity`
- Missbrauchsmonitoring / Logs / Files / Caching / Interactions: `https://aistudio.google.com/docs/usage-policies`, `https://aistudio.google.com/docs/logs-policy`, `https://aistudio.google.com/docs/files`, `https://aistudio.google.com/docs/caching`, `https://aistudio.google.com/docs/interactions-overview#data-storage-retention`
- Transfer Frameworks: `https://policies.google.com/privacy/frameworks` · DSGVO: `https://eur-lex.europa.eu/eli/reg/2016/679/oj` · EU-KI-VO: `https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32024R1689`

**Klare Trennung belegt vs. offen (`OP-11/12`, `K03`):**
- **Automatische DPA-Einbeziehung belegt:** Die Paid-Services-Bedingungen beziehen das Google Processor DPA (**v10 vom `07.05.2026`**) für Prompts und Antworten automatisch ein (Geschäftspartner laut Ländertabelle für Deutschland: **Google Cloud EMEA Limited**).
- **Projektspezifisches Wirksamkeitsdatum (`CENTRIC_KI_AVV_DATUM`) & Umfang weiterhin offen:** Es liegt kein kontobezogener Beleg über das konkrete Wirksamkeitsdatum (einschließlich Fortgeltung über den Abrechnungswechsel) vor — **`CENTRIC_KI_AVV_DATUM` bleibt leer** (niemals erfinden!). Ebenso offen bleiben: (1) Produktbezogene Zulässigkeit von Beschäftigtendaten und möglichen Art.-9-Daten (Gesundheitsbezug, auch über pseudonymisierte Kennungen/Freitexte), (2) vollständige Gemini-Paid-Unterauftragsverarbeiterliste nach DPA § 11.2 samt Zustelladresse, (3) tatsächliche Empfänger, Länder, Zugriffs- und Speicherwege (kein EWR-only-Nachweis) sowie (4) verbindliche Dauer/Standorte von Sicherheitskopien, impliziten Caches und dienstbezogener Telemetrie.
- **Speicher- und Löschfakten (keine 7-Tage-Löschzusage):** Für Google-Prompts und -Antworten besteht **keine 7-Tage-Löschzusage**. Googles Missbrauchsmonitoring bewahrt Prompt, Kontext und Antwort im Regelfall **55 Tage** auf (in markierten Fällen ggf. Zugriff durch autorisierte Google-Mitarbeitende); **kein belegtes Zero Data Retention (ZDR)** und **keine belegte EWR-only-Residenz**. Optionale Projektlogs (Google AI Studio) sind **separat und ausgeschaltet** (bei Aktivierung 7, 14, 28 oder 55 Tage wählbar); `store=false` wirkt nur auf `/v1beta/interactions` (Standard im Paid Tier 55 Tage), nicht auf `:generateContent` und unabhängig vom Missbrauchsmonitoring. Files API löscht Uploads nach 48 Stunden (früher auf Anforderung); explizites Caching besitzt eine konfigurierbare TTL. Paid-Prompts/-Antworten werden laut Bedingungen nicht zur Produktverbesserung verwendet.
- **Einsatzgrenze bis zum Abschluss von `OP-11/12`:** Produktiver Google-Transfer identifizierbarer Beschäftigtendaten ist mit diesem Nachweisstand **nicht freigabefähig** (auch Pseudonyme können personenbezogen bleiben). Zulässiger Teilumfang bei späterer Freischaltung: ausschließlich synthetische oder wirksam anonymisierte Inhalte ohne Beschäftigtenkennungen, Gesundheitsrückschlüsse oder personenbezogene Freitexte.

| Merkmal | Gemini Developer API (`gemini_generate`, Paid Tier 1, geschäftliches Rechnungskonto / dediziertes Projekt) | Vertex AI / Google Cloud EU (optional, eigener Pfad) |
|---|---|---|
| **Vertragspartner (DE-Rechnungsadresse)** | **Google Cloud EMEA Limited** lt. Ländertabelle (sofern keine abweichende Vereinbarung gilt); Rechnungsbeleg und Annahmedatum **nicht** eingesehen | Eigener Vertragspfad (separates Google-Cloud-Angebot) |
| **Auftragsverarbeitung (DPA)** | **Processor DPA v10 (`07.05.2026`)** + **Diensteliste (`27.04.2026`, Gemini API Paid Services ausdrücklich aufgeführt)** + Gemini-Zusatzbedingungen (`23.03.2026`) | Separates Cloud DPA / EU-Endpunkt |
| **Unterauftragsverarbeitung (DPA § 11)** | **Offene Lücke:** Öffentliche Liste vom `12.12.2025` (`business.safety.google/subprocessors/`) nennt nur Workspace/Voice und RCS — **keine** dienstspezifische Zuordnung für Gemini Developer API. Vertex-/Cloud-Liste darf **nicht** als Ersatz für diesen Dienst genutzt werden. Konkrete Empfänger, Länder und Fernzugriffe bleiben offen | Eigene Cloud-Unterauftragnehmerliste |
| **Verarbeitungsort** | **Global** (DPA § 10 erlaubt weltweite Verarbeitung inkl. USA; **keine EU-Datenresidenz-Garantie**) | EU-Datenresidenz (eigener Endpunkt, z. B. `europe-west3`) |
| **Transfergrundlage** | DPA Anlage 3A § 7: **DPF** für erfasste zertifizierte US-Empfänger + **SCCs** für einschlägige Fälle ohne verfügbare Transferlösung. Belegung für konkrete Empfänger und Verarbeitungspfade bleibt offen (TIA noch offen) | EU-Residenz + Cloud DPA |
| **Missbrauchsüberwachung** | Im Regelfall **55 Tage** Vorhaltung von Prompts, Kontext und Ausgaben (mögliche menschliche Prüfung und gesetzliche Offenlegung; **kein ZDR; keine pauschale 7-Tage-Löschzusage**) | Enterprise-Kontrollen / separat zu prüfen |
| **Optionale Projektlogs (AI Studio)** | **Am `30.12.2026` bestätigt: AUS** (auch nach Wechsel auf Geschäftskonto; bei Aktivierung stehen **7, 14, 28 oder 55 Tage** zur Wahl; Datasets separat und aus; `Interactions`-Speicherung nicht genutzt) | Projektseitig abschaltbar |
| **Natives `store: false` auf `:generateContent`** | **Nicht unterstützt** (in W-KI-01A entfernt; nur `/v1beta/interactions` kennt `store`) | Entfällt |
| **Modelltraining (Paid Services)** | **Nein** (Prompts, Systemanweisungen, Dateien, Antworten nicht zur Produktverbesserung; Nutzungs-/Abrechnungsmetadaten gesondert geregelt) | **Nein** |
| **CENTRIC-eigene Fristen** | **Keine pauschale Verlängerung.** `55-F7B`-Originale bleiben lokal (sofort nach Übernahme bzw. max. **7 Tage** offen, max. 24 h Audit-Stichprobe). | Unverändert |
| **Zulässige Nutzlast** | **Strikt pseudonymisierte Fakten (HMAC-Aliase, 0 Klarnamen, 0 Gesundheits-/Diagnose-/Patienten-/Bankdaten)** erst nach `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja`, echtem/dokumentiertem **`CENTRIC_KI_AVV_DATUM`**, Klärung DPA § 11 / Transferbelegen und Vorab-Kundeninformation | Pseudonymisiert (EU-Residenz) |

## 4. Kostenbremse, `W-KIM`-Betriebsgrenzen & Guthabenplan ohne Doppelverplanung

Mehrstufiger, rein anwendungsseitiger Kostenschutz in ganzzahligen Mikroeuro (Cent-Abrundung, strikte Dezimalsyntax, fail-closed bei ungültigen Werten oder Uhr-Rücklauf). **Wichtige Abgrenzung (`W-KIM / K03`):** Die regulären Betriebsgrenzen — **10,00 € / Monat** (`CENTRIC_KI_MONATSBUDGET_GESAMT`), **2,00 € / Tag** (`CENTRIC_KI_TAGESBUDGET_GESAMT`), **0,50 € / 10-Minuten-Fenster** (`CENTRIC_KI_FENSTER_BUDGET_EURO`), **70,00 € Projektobergrenze** (`CENTRIC_KI_PROJEKT_OBERGRENZE_EURO`) sowie **3,00 €** für reguläre Kleinproben (bei `autoReload=false`) — bleiben unverändert. **Sonderfall Praxistest (Stand `2026-12-31`, noch nicht gestartet):** Bei `54,75 €` Prepaid (`0,00 €` GCP-Guthaben, `14,75 €` geschützte Restreserve) gilt für den ausdrücklich freigegebenen Praxistest exklusiv für eindeutig markierte Testmandanten (`pt-*`) das isolierte Praxistestbudget von **40,00 €** (`Erstlauf 20,00 €`, `Wiederholungsprüfungen 10,00 €`, `KI-Belastungstests 10,00 €`, Tagesgrenze `20,00 €`, 10-Minuten-Grenze `2,00 €`, Warnschwellen `50 % / 75 % / 90 %`, Hard-Stop `40,00 €`) mit automatischer Rücksetzung auf die regulären Betriebsgrenzen nach Abschluss (historischer Verbrauch getrennt erhalten). Alle genannten Grenzen sind **CENTRIC-interne Betriebsgrenzen und KEINE Garantie des Anbieters**; sie sind strikt getrennt von Google-Billing-Budgetwarnungen, und der tatsächliche Verbrauch ist über die Google-Billing-Ansicht und das `W-KIM`-Kostenmonitoring (`/api/betreiber/ki-kosten/*`, CSV-/optionaler BigQuery-Abgleich) laufend zu vergleichen.

1. **Guthabensplit ohne Doppelverplanung (`konfig/guthaben.mjs` & `gemini-status.mjs`):**
   - Verfügbares Gesamtguthaben (`CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO`) abzüglich der reservierten Entwicklungsreserve (`CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO`) trennt Entwicklungs- und Produktivpool vollständig.
   - Fehlende Entwicklungsreserve oder aktive/ungeklärte automatische Aufladung sperrt `geminiGuthabenPlan` (`bereit: false`).
2. **Projekt-Ausgabenobergrenze minus 10-Minuten-Verzögerungsmarge:**
   - Google setzt projektseitige Ausgabenobergrenzen erst mit ca. 10 Minuten Verzug durch.
   - `CENTRIC_KI_PROJEKT_OBERGRENZE_EURO` deckelt das effektive Produktiv-Monatsbudget auf `Obergrenze − Fensterbudget`. Ist `Obergrenze ≤ Fensterbudget`, sperrt die Anwendung fail-closed (`0 €`, `PRODUKTIV_BUDGET_ERSCHOEPFT`).
3. **Rollierendes 10-Minuten-Kostenfenster (`limits/kostenfenster.mjs`):**
   - Sitzt direkt vor jedem Gemini-HTTP-Transport (`kostenfensterTransport`); Code-Standard `2,50 €` je `600.000 ms` (10 min), nach oben begrenzt durch `CENTRIC_KI_TAGESBUDGET_GESAMT`. Im Produktiv-/Testbetrieb wird **`CENTRIC_KI_FENSTER_BUDGET_EURO=0.50`** explizit gesetzt und **nicht erhöht** (Parität zu `docs/BETRIEBSHANDBUCH.md` § 14.2): für `54-F13` begrenzen `FUNKTIONS_AUSGABE_DECKEL` (`4000` Ausgabetoken) und Payload-basierte Eingabe-Reservierung (`PAYLOAD_RESERVIERUNG_FUNKTIONEN`, `+8000` Token Sicherheitszuschlag) die Vorab-Reservierung (`150 MA` / `485` Fakten / `62.493` Eingabetoken, EU `1,1×`: `gemini-4-neon` `$3/$15` = `0,2722 €` bzw. `gemini-4-carbon` `$4/$20` = `0,3630 €`, beide `≤ 0,50 €`); pauschale `LIMIT_GROSS`-Anfragen (`150k/8k`: `0,561–0,570 €` / EU `0,627 €`) bleiben fail-closed blockiert.
   - Reserviert Worst-Case-Kosten vorab; rechnet nach `2xx` auf Ist-Kosten ab; erstattet bei `4xx` (außer `408`) auf `0`; belässt Worst-Case bei Timeout (`408`), `5xx`, Netz-/Transportfehler oder unbekannten Tokenzahlen; blockiert bei Erschöpfung mit `{ status: 429 }` bei **0 Netzaufrufen**.
4. **Persistenter Monats- und Tagesdeckel (`gateway/limits.mjs` + `zaehlerspeicher.mjs`):**
   - Plattformweite harte Tages- und Monatsgrenzen überleben Neustarts und gelten mandantenübergreifend (`gesamt_hart_monat`, `gesamt_hart_tag`).

## 5. Netzfreie Betreiber-Bereitschaftsprüfung & offene Nachweise

`geminiDeveloperApiBereitschaft(env, jetzt)` in `server/lib/intelligence/konfig/developer-api.mjs` prüft alle Voraussetzungen ohne Netzaufruf und ohne Geheimnisausgabe (`PASS`, `FAIL`, `WARNING`, `NOT_RUN`, `BLOCKED`, `NOT_APPLICABLE`). Dauerhaftes Budget für freiwillige externe Prüfungen: **0,00 €** (interne Betreiberprüfung in eigener Verantwortung).

**Bereits am `30.12.2026` bestätigt (OP-11 / Google Business):**
- Geschäftliches Google-Cloud-Rechnungskonto (DE/EUR) / dediziertes CENTRIC-Projekt (Kennungen in internen Betreiberunterlagen), **Paid Tier 1** nach Vorauszahlung (`5,00 €` Prepaid-Guthaben, Auto-Aufladung aus, Projektdeckel `70,00 €`),
- **Optionales Projektlogging in AI Studio: AUS** (auch nach dem Wechsel auf das Geschäftskonto),
- **Öffentliche Vertragsfassungen belegt:** Gemini-Zusatzbedingungen (`23.03.2026`), **Processor DPA v10 (`07.05.2026`)**, **Diensteliste (`27.04.2026`, Gemini API Paid Services ausdrücklich aufgeführt)**,
- **Code-Stand:** W-KI-01A (`store: false` aus nativem `:generateContent` entfernt, `thinkingLevel: "low"` für `gemini-4-neon`) und BE-10A (`F9.rollen` in `positivliste.mjs` auf `["leitung", "planer"]` beschränkt) sind im Zweig integriert.

**Vor Live-Schaltung für produktive Kundendaten noch offen:**
- `CENTRIC_KI_AVV_DATUM` (**nicht befüllt, niemals erfinden** — automatische DPA-Einbeziehung ist bei Paid Services belegt, aber der kontobezogene Beleg für das projektspezifische Wirksamkeitsdatum inkl. Fortgeltung über den Abrechnungswechsel fehlt; ein bloßes Einrichtungsdatum wie `2026-12-30` darf nicht eingetragen werden!),
- **DPA § 11 Unterauftragnehmerlücke:** Die verlinkte Liste vom `12.12.2025` (`https://business.safety.google/subprocessors/`) enthält **keine** dienstspezifische Zuordnung für Gemini Developer API (nur Workspace/Voice und RCS); konkrete Empfänger, Länder, Fernzugriffe und Zustelladresse für Änderungen bleiben offen (Vertex-/Cloud-Liste nicht übertragbar!),
- **Beschäftigtendaten-/Art.-9-Zulässigkeit & Transferbelegung (DPA Anlage 3A § 7) / TIA-Abzeichnung** für konkrete Empfänger und Verarbeitungspfade (kein EWR-only-Nachweis, kein ZDR),
- **Schalter & Vorab-Nachweise:** `CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_MODUS=aus`, `CENTRIC_GEMINI_GLOBAL_FREIGABE` offen; synthetischer Live-Test (`NOT_RUN`), Live-Nachweis über alle Funktionen (`W-KI-05`) und Vorab-Kundeninformation je Betrieb.

## 6. EU-KI-VO-Risikoeinordnung (`54-F13` und `54-F18` unter `BE-10B`)

Ehrliche Einordnung nach Verordnung (EU) 2024/1689 (i. d. F. VO (EU) 2026/1744: Anhang III verschoben auf `02.12.2027`, Art. 50 Transparenz seit `02.08.2026` aktiv) — **ohne pauschalen Befreiungsanspruch**:

| Funktion | Betroffener Anwendungsbereich | Technische Risikominderung (`BE-10B`) | Offener Einordnungspunkt (Art. 6 / Anhang III Nr. 4) |
|---|---|---|---|
| `54-F13` Planvorschlag-Erklärung | Erläutert Planvorschläge und Varianten des deterministischen Planer-Kerns im Kontext der **Aufgabenverteilung** | Kein Personen-Scoring, keine Emotionserkennung, keine Fehlzeiten-/Leistungsprofile; Berechnung ausschließlich deterministisch; serverseitig erzwungene menschliche Bestätigung (`kontext.bestaetigt === true`); Entwurfskennzeichnung | **Keine pauschale Ausnahme.** Die Zweckbestimmung einer personenbezogenen Aufgabenverteilung ist nach **Art. 6 i. V. m. Anhang III Nr. 4** gesondert einzuordnen. Menschliche Letztentscheidung (`BE-10B`) **allein** klärt weder die Hochrisiko-Abgrenzung noch die datenschutzrechtliche Zulässigkeit von Beschäftigtendaten oder Art.-9-Rückschlüssen. |
| `54-F18` Plan-Gutachten | Textliche Bewertung von Plan-Kennzahlen und Regelbefunden (`personenbezug: false` in `positivliste.mjs`) | Aggregierte Kennzahlen und Regelbefunde ohne Personen-Scoring; unverbindlicher Entwurf; Übernahme/Änderung ausschließlich durch berechtigte Menschen (`BE-10B`) | **Keine pauschale Ausnahme.** Auch ohne direktes Personen-Scoring wirkt ein Gutachten mittelbar auf Schicht- und Arbeitsorganisation; die Abgrenzung nach **Art. 6 / Anhang III Nr. 4** (und die Kundenpflichten nach Art. 50 / BetrVG / DSGVO) bleibt vor produktivem Echtdateneinsatz und spätestens vor dem `02.12.2027` anhand finaler harmonisierter EU-Standards neu zu prüfen. |

Eine erneute Prüfung ist zwingend bei jeder Erweiterung der Zuweisungs-, Reihungs- oder Bewertungslogik, bei Anbieter-/Modellwechsel oder bei neuen Leitlinien/Rechtsänderungen. Detailrahmen: `rechtliches/ki-verordnung-intelligence.md`.
