# CENTRIC Intelligence — Gemini Developer API (`gemini_generate`)

Stand: 2026-12-28 · Paket: BE-02 / P39 / SURGE-W112 / W-KI-02A · Status: produktiv vorbereitet, Live-Gate im Auslieferungszustand fail-closed geschlossen (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_AVV_DATUM` **nicht befüllt**)

## 1. Übersicht & Architektur

Die reguläre **Google Gemini Developer API** (`CENTRIC_GEMINI_ENDPUNKT=gemini_generate`, Basis-URL `https://generativelanguage.googleapis.com/v1beta`, **Paid Services über verknüpftes Cloud-Billing-Konto**) von **Google Ireland Limited** (Gordon House, Barrow Street, Dublin 4, Irland; EWR/CH/UK) bzw. **Google LLC** (USA) ist für das zentrale Gateway (`53`) und alle 18 fachlichen KI-Funktionen (`54-F1` bis `54-F6`, `54-F8` bis `54-F18`, `55-F7A` — insgesamt **19 BE-02-Funktionen**) angebunden. Lokale 0-€-Wege (`55-F7B` Dokument-Pipeline und `58` Schwärzung) bleiben **strikt lokal ohne externe KI**.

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

## 3. Verarbeitungsort, Drittlandtransfer & Aufbewahrungsfristen (Abruf 2026-12-28)

Verifizierte Primärquellen (Webabfrage 2026-12-28; siehe auch `rechtliches/rechtsquellen.md`):
- `https://ai.google.dev/gemini-api/terms`
- `https://ai.google.dev/gemini-api/docs/usage-policies`
- `https://ai.google.dev/gemini-api/docs/logs-policy`
- `https://ai.google.dev/gemini-api/docs/zdr`
- `https://business.safety.google/processorterms/`
- `https://business.safety.google/services/`
- `https://business.safety.google/subprocessors/` (sowie Cloud: `https://cloud.google.com/terms/subprocessors`)
- `https://policies.google.com/terms/generative-ai/use-policy`
- `https://eur-lex.europa.eu/eli/reg/2016/679/oj` (sowie EU-U.S. DPF: `https://www.dataprivacyframework.gov`)

| Merkmal | Gemini Developer API (`gemini_generate`, Paid Services) | Vertex AI (`vertex_gemini`, `europe-west3`, optional) |
|---|---|---|
| **Vertragspartner (EWR/CH/UK)** | Google Ireland Limited / Google LLC (USA) | Google Cloud EMEA / Google Ireland Limited |
| **Verarbeitungsort** | **Global** (Google-Infrastruktur weltweit, inkl. USA; **keine EU-Datenresidenz-Garantie**) | EU-Datenresidenz (`europe-west3`, Frankfurt, Preisfaktor `1,10`) |
| **Transfergrundlage** | Google DPA (`business.safety.google/processorterms/`) + **EU-U.S. DPF** (Google LLC aktiv, Abruf 28.12.2026) + **EU-SCCs** (Auffanggrundlage) + **TIA (noch offen)** + ergänzende Maßnahmen | EU-Residenz + Cloud DPA |
| **Missbrauchsüberwachung** | Bis zu **55 Tage** Aufbewahrung von Prompts und Antworten (ausschließlich Abuse Detection / Prohibited Use Policy / rechtliche Pflichten; **durch Betreiberentscheidung 28.12.2026 akzeptiert; kein ZDR; keine pauschale 7-Tage-Löschzusage**) | Enterprise-Kontrollen / ZDR konfigurierbar |
| **Optionale Entwickler-Logs (AI Studio)** | Für neue Paid-Projekte (ab 26.10.2026) standardmäßig aktiv (55 Tage) — **`GenerateContent`- und `Interactions`-Logging im AI-Studio-Dashboard AUS; optionale Log-Aufbewahrung auf 7 Tage verkürzt**; keine Datensatz-Spende | Projektseitig abschaltbar |
| **Natives `store: false` auf `:generateContent`** | **Nicht unterstützt** (in W-KI-01A entfernt; nur `/v1beta/interactions` kennt `store`) | Entfällt |
| **Modelltraining (Paid Services)** | **Nein** (Paid Services werden nicht zum Training verwendet; Free Tier wird für CENTRIC-Produktivbetrieb nicht genutzt) | **Nein** |
| **CENTRIC-eigene Fristen** | **Keine pauschale Verlängerung.** `55-F7B`-Originale bleiben lokal (sofort nach Übernahme bzw. max. **7 Tage** offen, max. 24 h Audit-Stichprobe). | Unverändert |
| **Zulässige Nutzlast** | **Strikt pseudonymisierte Fakten (HMAC-Aliase, 0 Klarnamen, 0 Gesundheits-/Diagnose-/Patienten-/Bankdaten)** nach `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja`, echtem **`CENTRIC_KI_AVV_DATUM`**, TIA und Vorab-Kundeninformation | Pseudonymisiert (EU-Residenz) |

## 4. Kostenbremse & Guthabenplan ohne Doppelverplanung

Mehrstufiger, rein anwendungsseitiger Kostenschutz in ganzzahligen Mikroeuro (Cent-Abrundung, strikte Dezimalsyntax, fail-closed bei ungültigen Werten oder Uhr-Rücklauf):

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

**Vor Live-Schaltung noch offen:**
- `CENTRIC_KI_AVV_DATUM` (echtes CDPA-Annahmedatum — **nicht befüllt, niemals erfinden**),
- `AI_STUDIO_LOGGING_AUS` (Nachweis in Google AI Studio: `GenerateContent` & `Interactions` AUS, Log-Aufbewahrung 7 Tage),
- TIA-Abzeichnung, DPF-Abrufprotokoll und Subprozessor-Check (`business.safety.google/services/`, `business.safety.google/subprocessors/`, `cloud.google.com/terms/subprocessors`),
- W-KI-01A (`store: false` aus nativem `:generateContent` entfernt, `thinkingLevel: "low"` für `gemini-4-neon` gesetzt) und BE-10A (`F9.rollen` in `positivliste.mjs` auf `["leitung", "planer"]` beschränkt) sind im Zweig `ki/integ-1` umgesetzt; produktive Auslieferung und Live-Nachweis über alle Funktionen (`W-KI-05`) folgen nach Merge/Deployment,
- synthetischer Live-Test (`NOT_RUN`) und Vorab-Kundeninformation je Betrieb.
