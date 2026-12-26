# CENTRIC Intelligence — Gemini Developer API (`gemini_generate`)

Stand: 2026-12-26 · Paket: BE-02 / P39 / SURGE-W112 · Status: produktiv vorbereitet, Live-Gate im Auslieferungszustand geschlossen (`CENTRIC_KI_ANBIETER_LIVE=aus`)

## 1. Übersicht & Architektur

Die reguläre **Google Gemini Developer API** (`CENTRIC_GEMINI_ENDPUNKT=gemini_generate`, Basis-URL `https://generativelanguage.googleapis.com/v1beta`) ist vollständig für das zentrale Gateway (`53`) und alle 18 fachlichen KI-Funktionen (`54-F1` bis `54-F6`, `54-F8` bis `54-F18`, `55-F7A` — insgesamt **19 BE-02-Funktionen**) angebunden. Lokale 0-€-Wege (`55-F7B` Dokument-Pipeline und `58` Schwärzung) bleiben strikt lokal ohne externe KI.

### Sicherheits- und Transport-Invarianten

- **Schlüsseltransport:** Der API-Schlüssel wird ausschließlich im HTTP-Header `x-goog-api-key` übertragen — niemals in URL, Anfragekörper, Fehlermeldungen, Audit-Logs oder Status-Endpunkten.
- **Nutzlast-Härtung (`http-transport.mjs`):** Jeder `gemini_generate`-Aufruf sendet `store: false`, eine verbindliche `systemInstruction` (Fakten-Treue auf `paket`, Prompt-Injection-Trennung für `fremdtext`, Alias-Schutz, striktes JSON-Ausgabeschema `"text"` / `"bausteine"`) sowie `generationConfig.responseMimeType: "application/json"`. Für `vertex_gemini` wird kein `store`-Feld gesendet.
- **Pseudonymisierungs-Schranke (fail-closed):** `gemini_generate` bleibt ohne explizites `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja` gesperrt (`EU_RESIDENZ_FEHLT`, 0 Netzaufrufe). Auch bei gesetzter Freigabe gilt `datenschutzModus: "global_pseudonymisiert"` mit `klarnamenGesperrt: true`: es verlassen ausschließlich pseudonymisierte Faktenpakete den Server (Alias-HMAC + Leckprüfung, 0 Klarnamen, 0 PII).
- **Mandantenisolation:** Jeder Kundenbetrieb besitzt ein eigenes monatliches Credit-Kontingent und ein eigenes hartes API-Budget gemäß BE-02 § 2 ohne Querfinanzierung und ohne automatische Nachbuchung.

## 2. Qualitätsorientierte Modellwahl (`CENTRIC_GEMINI_PROFIL=qualitaet`)

Qualität geht vor Tokenersparnis. Im empfohlenen Qualitätsprofil (`GEMINI_MODELLKATALOG_QUALITAET`) werden anspruchsvolle Aufgaben gezielt auf **Gemini Neon** geroutet und bei Bedarf auf **Gemini Carbon** eskaliert:

| Stufe | Modellkennung | Einsatzbereich (19 Funktionen) |
|---|---|---|
| Stufe 1 | `gemini-3.5-flash-lite` | Schnelle strukturierte Erklärungen, Hinweise, Übersetzungen (`53` Gateway-Basis, `F1`, `F2`, `F4`, `F5`, `F6`, `F7A`, `F8`, `F9`, `F10`, `F11`, `F12`, `F14`, `F15`, `F16`, `F17`) |
| Stufe 2 | `gemini-4-neon` | Anspruchsvolle Aufgaben: `54-F3` (Ausfall-Vorschlag), `54-F13` (Planvorschlag-Erklärung), `54-F18` (Plan-Gutachten) sowie erste Eskalationsstufe |
| Stufe 3 | `gemini-4-carbon` | Höchste Eskalationsstufe für komplexe Gutachten, schwierige Regelkonflikte und mehrdimensionale Analysen |

Thinking-/Reasoning-Tokens (`thoughtsTokenCount`) werden vollständig als Ausgabetokens abgerechnet; `promptCaching` ist deaktiviert (`false`), gemeldete Cache-Tokens zählen vollständig zu den Eingabetokens.

## 3. Verarbeitungsort & Aufbewahrungsfristen (ehrliche Fakten)

Maßgeblich sind die offiziellen Google-Bedingungen (`https://ai.google.dev/gemini-api/terms`, `https://ai.google.dev/gemini-api/docs/logs-policy`, `https://cloud.google.com/terms/data-processing-addendum`, Stand 2026-12-26; maschinenlesbar hinterlegt in `GEMINI_DEV_API_DATENSCHUTZ` in `server/lib/intelligence/konfig/developer-api.mjs`):

| Merkmal | Gemini Developer API (`gemini_generate`, Paid Services) | Vertex AI (`vertex_gemini`, `europe-west3`) |
|---|---|---|
| **Verarbeitungsort** | **Global** (Google-Infrastruktur weltweit, inkl. USA; **keine EU-Datenresidenz-Garantie**) | EU-Datenresidenz (`europe-west3`, Frankfurt, Preisfaktor `1,10`) |
| **Missbrauchsüberwachung** | Bis zu **55 Tage** Aufbewahrung von Prompts und Antworten (nicht abwählbar, **kein ZDR**) | ZDR / CMEK / Enterprise-Kontrollen konfigurierbar |
| **Entwickler-Logs (AI Studio)** | Standardmäßig **aktiv (55 Tage)** für neue Paid-Projekte — **muss im Google-AI-Studio-Dashboard („Logs and Datasets“) deaktiviert werden**; keine Datensatz-Spende aktivieren | Projektseitig abschaltbar |
| **Anwendungsseitiges `store: false`** | **Aktiv** (wird bei jedem `gemini_generate`-Aufruf mitgesendet) | Entfällt (Vertex-Protokoll kennt kein `store`-Feld) |
| **Modelltraining (Paid Services)** | **Nein** (Paid Services werden nicht zum Training verwendet; **Free Tier ist für EWR/CH/UK-Endnutzeranwendungen unzulässig**) | **Nein** |
| **Zulässige Nutzlast in CENTRIC** | **Strikt pseudonymisierte Fakten (0 Klarnamen, 0 PII)** nach explizitem `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja`, CDPA/AVV (`CENTRIC_KI_AVV_DATUM`) und dokumentierter Drittlandtransfer-Grundlage (EU-US DPF / SCCs) | Pseudonymisiert (EU-Residenz) |

## 4. Kostenbremse & Guthabenplan ohne Doppelverplanung

Mehrstufiger, rein anwendungsseitiger Kostenschutz in ganzzahligen Mikroeuro (Cent-Abrundung, strikte Dezimalsyntax, fail-closed bei ungültigen Werten oder Uhr-Rücklauf):

1. **Guthabensplit ohne Doppelverplanung (`konfig/guthaben.mjs` & `gemini-status.mjs`):**
   - Verfügbares Gesamtguthaben (`CENTRIC_KI_VERFUEGBARES_GUTHABEN_EURO`, z. B. GCP-Guthaben + Prepaid) abzüglich der reservierten Entwicklungsreserve (`CENTRIC_KI_ENTWICKLUNG_RESERVE_EURO`) trennt Entwicklungs- und Produktivpool vollständig.
   - Fehlende Entwicklungsreserve oder aktive/ungeklärte automatische Aufladung sperrt `geminiGuthabenPlan` (`bereit: false`).
2. **Projekt-Ausgabenobergrenze minus 10-Minuten-Verzögerungsmarge:**
   - Google setzt projektseitige Ausgabenobergrenzen erst mit ca. 10 Minuten Verzug durch.
   - `CENTRIC_KI_PROJEKT_OBERGRENZE_EURO` deckelt das effektive Produktiv-Monatsbudget auf `Obergrenze − Fensterbudget` (Beispiel: `70,00 € − 2,50 € = 67,50 €`). Ist `Obergrenze ≤ Fensterbudget`, sperrt die Anwendung fail-closed (`0 €`, `PRODUKTIV_BUDGET_ERSCHOEPFT`).
3. **Rollierendes 10-Minuten-Kostenfenster (`limits/kostenfenster.mjs`):**
   - Sitzt direkt vor jedem Gemini-HTTP-Transport (`kostenfensterTransport`).
   - Standard: `2,50 €` je `600.000 ms` (10 min), konfigurierbar über `CENTRIC_KI_FENSTER_BUDGET_EURO` und nach oben begrenzt durch das Tagesbudget (`CENTRIC_KI_TAGESBUDGET_GESAMT`).
   - Reserviert vorab Worst-Case-Kosten; rechnet nach `2xx` auf Ist-Kosten ab; erstattet bei `4xx` (außer `408`) auf `0`; belässt Worst-Case bei Timeout (`408`), `5xx`, Netz-/Transportfehler oder unbekannten Tokenzahlen; blockiert bei Erschöpfung mit `{ status: 429 }` bei **0 Netzaufrufen**.
4. **Persistenter Monats- und Tagesdeckel (`gateway/limits.mjs` + `zaehlerspeicher.mjs`):**
   - Plattformweite harte Tages- und Monatsgrenzen überleben Neustarts und gelten mandantenübergreifend (`gesamt_hart_monat`, `gesamt_hart_tag`).

## 5. Netzfreie Betreiber-Bereitschaftsprüfung

`geminiDeveloperApiBereitschaft(env, jetzt)` in `server/lib/intelligence/konfig/developer-api.mjs` prüft alle Voraussetzungen ohne Netzaufruf und ohne Geheimnisausgabe mit strikten Statuswerten (`PASS`, `FAIL`, `WARNING`, `NOT_RUN`, `BLOCKED`, `NOT_APPLICABLE`). Externe Prüfpunkte (`AI_STUDIO_LOGGING_AUS`, `LIVE_TEST_SYNTHETISCH`) bleiben offline ehrlich auf `NOT_RUN`.
