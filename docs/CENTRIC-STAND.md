# CENTRIC – Sachlicher Stand

Aktueller Stand: Deploy #23 (`1f6d83a80`, live 19.12.2026 07:40 CET, Restore-Probe `2625/2625`) · Deploy #24-Kandidat (`d7ba0bad8`, **Stand in Integration / Deploy #24 vorbereitet**, noch nicht produktiv ausgeliefert; historisch: Deploy #16 `49301903f`, Deploy #17 `aafe25375`, Übergabe `docs/UEBERGABE-REL-2026-12-11.md`). Die frühere Arbeitssteuerung ist archiviert; diese Datei enthält den Schalter- und Aktualitätsstand (von Tests gepinnt).

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`, `CENTRIC_LOHNARTEN_EDITOR`, `CENTRIC_LOHN_MEHRARBEIT_WAHL`, `CENTRIC_LOHN_ZUSCHLAGSBASIS`, `CENTRIC_LOHN_KLAERUNG`, `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG`, `CENTRIC_SELBSTSTART_PERSONENGEBUNDEN`, `CENTRIC_IMPORT_PLANMUSTER`, `CENTRIC_ALTPLAN_VORSCHAU`, `CENTRIC_VORGABEN_PROBELAUF`, `CENTRIC_BERICHT_WUNSCH`, `CENTRIC_LEITSTAND_HINWEISE`, `CENTRIC_REGELREGISTER_SCHREIBEN`, `CENTRIC_VERTRAGSDATEN`, `CENTRIC_JARBSCHG13_HINWEIS`, `CENTRIC_VERTRETUNG_AGGREGIERT`, `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG`, `CENTRIC_VERTRETUNG_ART`, `CENTRIC_PLAN_NACHTRAG`; VAPID gesetzt.
Seit 17.12.2026 zusätzlich an: die Code-Konstanten `AUSFALL_AN`, `AENDERUNGEN_AN`, `ERKLAERER_AN`, `FRAGENDATEN_AN`, `NACHRICHTENWERKSTATT_AN`, `GUTACHTEN_AN`, `GOVERNANCE_AN`, `VERFALL_FESTSTELLUNG_AN`, `ENTWURFSMODELL_AN` (nicht über die Umgebung schaltbar; je Betrieb bleibt das Freigabemodell aus, bis die Leitung es mit Mitbestimmungsnachweis einschaltet) und die 18 zuletzt genannten Umgebungsschalter (Betreiberfreigabe 17.12.2026, `docs/acc45/PRODUKTIV-SCHALTER-1217.md`, `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Keine rechtliche Freigabe: Selbstregistrierung und öffentlicher Selbststart bleiben gesperrt.
Zurückgenommen (Stand 2026-12-03, inzwischen am 18.12.2026 aktualisiert — siehe unten):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` (historisch 03.12.) – seit 18.12.2026 wirksam `true` (doppelter Eintrag in `.env`, Bereinigung vorbereitet; Betriebe erst nach Eintragung).
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` (historisch 03.12.) – seit 18.12.2026 `1` zusammen mit `CENTRIC_ABLOESEBUCH=true`.
- `CENTRIC_PUBLIC_REGISTRATION=false` (historisch 03.12.) – seit 18.12.2026 `true`, öffentliche Registrierung bleibt jedoch durch `FREIGEGEBENER_STAND = null` geschlossen; nur Demo-Registrierung (`CENTRIC_DEMO_REGISTRIERUNG=true`) offen.
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

## Ergänzung Produktionsstand (gemessen 18.12.2026)
Zusätzlich zu `An:` oben in Produktion gesetzt (alle `true`, sofern nicht anders angegeben): `CENTRIC_ABLOESEBUCH`, `CENTRIC_ALARM_ANMELDEBREMSE`, `CENTRIC_ANTRAG_SEGMENTWEISE`, `CENTRIC_BERICHTIGUNG_NACHTRAG`, `CENTRIC_BESTAND_STROM`, `CENTRIC_BR_GELTUNG_SERVER`, `CENTRIC_DEMO_REGISTRIERUNG`, `CENTRIC_EINLADUNG_STAPEL`, `CENTRIC_EINSATZ_AUSWERTUNG`, `CENTRIC_KALENDER_UMSTELLUNG`, `CENTRIC_KLAERUNGSBERICHT`, `CENTRIC_KONTAKTFORMULAR`, `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG`, `CENTRIC_KORREKTUR_KLAERUNGSFRIST`, `CENTRIC_LOESCHBUCH`, `CENTRIC_LOESCHWEG_KONTROLLIERT`, `CENTRIC_LOHN_AUSNAHME_GESETZLICH`, `CENTRIC_LOHN_FOLGEMONATE`, `CENTRIC_LOHN_FREIGABE_PERSON`, `CENTRIC_LOHN_STORNO`, `CENTRIC_LOHN_ZWEITE_FREIGABE`, `CENTRIC_MAILBESTAETIGUNG=angebot`, `CENTRIC_PUBLIC_REGISTRATION=true` (Code-Gate `FREIGEGEBENER_STAND = null` geschlossen), `CENTRIC_SCHICHTMODELL_WIRKUNG=true` (doppelt in `.env`: erst `false`, dann `true`), `CENTRIC_STEMPEL_SEGMENTWEISE`, `CENTRIC_TEILPUT_INKREMENTELL`, `CENTRIC_ZEITMODELL=2`, `CENTRIC_ZEIT_PLAUSIBILITAET`.
Aus: `CENTRIC_SELBSTSTART=false` (wirksam aus), `CENTRIC_BESTAND_FENSTER`, `CENTRIC_ERSTLEITUNG_STRENG`.
Anmerkung: Die Zeile `An:` oben bleibt bewusst mit `LIVE_SCHALTER` in `werkzeug/datenvertraeglichkeit.mjs` abgeglichen (`pruefungen/w68-datenvertraeglichkeit.test.js`).

## Aktualitätsabgleich Produktion & Integration (19.12.2026, Deploy #23 / `1f6d83a80` + Deploy #24-Kandidat / `d7ba0bad8`)
- **Produktiv live — Deploy #23 (`1f6d83a80`, 19.12.2026 07:40 CET, Restore-Probe `2625/2625`):**
  - `br-rechte` aktiv (`f9b43785e`): `VORGABEN_BETRIEBSRAT_LESEN = true` (`server/lib/vorgaben.mjs`), `MITWIRKUNG_HINWEIS_AUSGEBEN = true` (`server/lib/plan-mitteilungen.mjs`), `entwurfVerbergenFuer` mit betriebsbezogenem Opt-in `einstellungen.brEntwurfVerbergen === true` (`server/lib/planfreigabe.mjs`).
  - `ki-br-pause` (`f9b43785e`): `CENTRIC_KI_BR_PAUSE` standardmäßig an (`!== "aus"`, `RELEASE-SCHALTER.json` `standard-an`).
  - `klaerung-zeitablauf` (`f9b43785e`): `CENTRIC_KORREKTUR_KLAERUNGSFRIST` und `CENTRIC_KLAERUNGSBERICHT` standardmäßig an (`!== "aus"`, `standard-an`) bei `GENEHMIGT_DURCH_ZEITABLAUF = false` (`server/lib/klaerungsbericht.mjs`).
  - `R8` / `WP-07b` (Betreiberbeschluss 19.12.2026, Option B2): in `docs/acc45/work-packages.json` als `INTEGRATED` geführt (Direkt-Merge `594f32c3`, ohne erfundene PR-Nummer; `N-07b-1` Last-500 auf Staging/VPS weiter offen).
  - Außerdem enthalten: 37/37 Hilfe-Handbuchverweise lokal (`e3f5a32c6`, inkl. `maschinenqual`/`selbstauskunft`/`auskunft`), P0-Security-/DSGVO-High-Fixes (`4072dcea7`), Paritäts-Cleanup (`56ffdc620`).
- **Stand in Integration / Deploy #24 vorbereitet (`d7ba0bad8`, noch NICHT produktiv ausgeliefert):**
  - `CENTRIC_HILFE_ASSISTENT=suche` (`1d9d24ac4`): Vorgabe `suche` (lokal, ohne Antwortdienst/Gateway; explizites `aus` schaltet ab).
  - `CENTRIC_BESTAND_FENSTER` (`9e28730c8`): standardmäßig an (`!== "aus"`, `standard-an`, nur mit `CENTRIC_TEILSPEICHERUNG=true` und Teilweg-Rollen); `wp48`-Benchmark `fenster-c` (`-94,6 %`, `438d22691`).
  - `CENTRIC_SCHICHTMODELL_WIRKUNG` und `CENTRIC_KALENDER_UMSTELLUNG` (`1d9d24ac4`): standardmäßig an (`!== "aus"`, `standard-an`) mit **fail-closed** Mandantenstichtagen (`CENTRIC_SCHICHTMODELL_WIRKUNG_AB >= 2027-01-01` plus `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE`; `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE >= 2027-02-01`).
  - Self-Service Rücknahme einer Vertragskündigung `kuendigungZuruecknehmen` (`7ad7a9f80`), BR-Vorgaben-Lesesicht UI-Fix (`src/ansichten/vorgaben.jsx`) plus Desktop/Mobil-E2E `e2e/w47-neuaktiviert-mobil.spec.mjs` (`27ff9c99b`), vollständige 15/15 Datenschutz-Zählvorschau inkl. `lohnunterlagen` (`438d22691`), `RELEASE-UNFERTIG.json`- & PR #750-CI-Nachzug (`bf3620bd3`, `80afe0d36`).
- **Weiterhin offen / gesperrt:**
  - Prod-`.env`: `P0-E1` doppelter Eintrag `CENTRIC_SCHICHTMODELL_WIRKUNG` (erst `false`, dann `true`) — Bereinigung offen.
  - `erstleitung-streng`: Offline-Backup-Scan offen (`CENTRIC_ERSTLEITUNG_STRENG` aus).
  - Harte Rechts-, Buchungs- und Löschschalter unverändert gesperrt: `FREIGEGEBENER_STAND = null`, `FREIGEGEBENE_UNTERLAGEN = null`, `SELBSTBUCHUNG_FREIGEGEBEN = false`, `SELBSTSTART_BUCHT_PAKET = false`, `REGELREGISTER_WIRKSAM = false`, `LOESCHWIRKUNG_FREIGEGEBEN = false`, `GENEHMIGT_DURCH_ZEITABLAUF = false`.
  - Datenschutz/Aufbewahrung: 10 Aufbewahrungsregeln fachlich/rechtlich offen (im Code 15 Tafelregeln: 6 `bestaetigt`, 5 `vorlaeufig`, 4 `regelstatus`) sowie Restpunkt `A32` (Bestätigungsprotokoll nur zählend, keine Löschwirkung).

## Aktualitätsabgleich Produktion & Release-Stand (19.12.2026, Deploy #16 / `49301903f` + #17 / `aafe25375`)
- Deploy #16 (`49301903f`, laut `PRODUKTION.json` 06:21+01:00 live): App-Abbild `centric-dp:49301903` (Digest `sha256:17a787bd658c91a01b954feb69926a0dbb045cbb75cfe5e9562143c68cd3930d`, `healthy`, Restore-Probe `2621/2621`, `vite v6.4.6`, Rückfall `centric-dp:98cd037c`) und Website `releases/20261219T052034075946875Z-653483` (`dist_sha256: de3b06bfdfa1f65fa143a88d2842b934eade5987e5be137937e37b8c37a91141`).
  - Enthält: Enterprise-Abrechnungseinheit (`enthaltendePaketeImMonat`), kanonisches `inklusivPaketVon` (`server/lib/preise.mjs`, `server/lib/selbstbuchung.mjs`, `server/lib/rechnungsausgang.mjs`, `src/paketlogik.js`, `src/lib/fachlogik.js`), mehrseitige PDF-Rechnung (`bauePDFSeiten`, `PDF_ERSATZ`), `src/pruefung.jsx`-Parität sowie geglättete D11-Website-Copy.
- Deploy #17 (`aafe25375`, Kopf von `origin/liefer/folge`): ergänzt gegenüber #16:
  - Playwright-Isolation (`e2e/freie-ports.mjs`, `playwright.website.config.mjs` / `npm run e2e:website`, `playwright.eigenserver.config.mjs` / `npm run e2e:eigenserver`) mit einmaliger `E2E_LAUF_ID`-Vererbung und TOCTOU-Port-Retry (`302f41809`, `e9c12d846`).
  - Kunden-UX-Fixes & Voll-Vitest-Reparaturen (`d90941527`, `08f6ff593`): **1.444 Dateien / 31.048 Tests**, `1.430 passed + 1 skipped`, **0 Produktregressionen** (5 Sandbox-/Worktree-Umgebungsdateien).
  - `inklusivPaket`- & `VERTRAGSFELDER`-Härtung (`f06ddc9e5`, `aafe25375`): strikte Prüfung von `preisgestaltung.inklusivPaket` in `server/lib/intelligence-buchung.mjs` (bekanntes Branchenpaket, nicht `kern`) sowie Sperrung von Top-Level `inklusivPaket` in `VERTRAGSFELDER` (`server/lib/rechte.mjs`).
  - Enterprise-Nettoabzug in `src/ansichten/pakete.jsx` (`mandantPaketkosten(m, tarifInklusive)`).
- Paketstand: 4/4 Branchenpakete (12 Module) auf Zustand 5 buchbar.
- Abnahmestand laut lokaler Betreiber-Steuerung: `116/139` Klasse A (erweitert nach Deploy #16: `119/135 = 88,15 %`, `0` technisch fehlerhaft).
- Website / D11: „Mobile Ansicht“ bleibt gemäß `server/lib/leistungen.mjs` (`D11`) und `website/preise.json` als „in Vorbereitung“ gekennzeichnet, bis die abschließende Echtgeräte-Abnahme auf iOS und Android vorliegt.

## Aktualitätsabgleich Entwicklung (18.12.2026, Welle 3–5 & WCAG-Matrix)
- WCAG-Matrix: `e2e/wcag-matrix.spec.mjs` (`npm run e2e:wcag-matrix`, eigener CI-Job `wcag-matrix` in `.github/workflows/pruefung.yml`) prüft Leitung, Planung, Beschäftigte und Betriebsrat über die Hauptansichten, Breiten 320/390/768/1440 px und hell/dunkel (axe WCAG 2.2 AA sowie 2.5.8, 2.4.11 und 1.4.10).
- Welle 3 (`c09263e89`, `6d1ed43b6`, `07073d438`): `person.startansicht` in der Telefonschale sowie Fokus-Kontrast auf der dunklen Dienstkarte; Personen je Eintrag im Teilweg sowie Anlagen- und CSV-Formelschutz-Prüfungen.
- Welle 4 (`ab443006b`, `1b36da4f4`, `7324064db`): `ANLAGEN-BESETZUNG-01` in der Prüfansicht mit E2E-Prüfungen; `/starten/modus` ohne Freigabe überspringen, Datei-Sicherung einzeln listen, Codewechsel-Rückfrage, SV-Protokollweg; T-03 Sicherungsstatus-Fixture.
- Welle 5 (`e11f64f7e`, `646e779fc`): Lastgenerator `werkzeug/wp48-messung.mjs` (Abweichung `-`, Schemaversion 9); Telefonschale WCAG-Dunkelkontrast und `aria-pressed`.
- Aktive C-Konstanten `GOVERNANCE_AN`, `GUTACHTEN_AN`, `NACHRICHTENWERKSTATT_AN` bleiben seit 17.12.2026 `true` (je Betrieb hinter `kiSteuerung`); `CENTRIC_HILFE_ASSISTENT=suche` (kein Antwortdienst/Gateway) und `FREIGEGEBENER_STAND = null` (öffentliche Selbstregistrierung geschlossen, nur Demo-Registrierung über `CENTRIC_DEMO_REGISTRIERUNG=true`) bleiben unverändert.
- Branch-Schutz: `werkzeug/branchschutz-pruefen.mjs` prüft lesend `koordination/lease`, `integration/release-v4` und `main` (Soll-Anleitung: `docs/acc45/BETREIBER-BRANCHSCHUTZ.md`).

