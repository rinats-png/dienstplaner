# CENTRIC – Sachlicher Stand

Aktueller Produktionsstand: `98cd037c7` (Deploy #15, siehe unten; historische Übergabe: `docs/UEBERGABE-REL-2026-12-11.md`). Die frühere Arbeitssteuerung ist archiviert; diese Datei enthält den Schalter- und Aktualitätsstand (von Tests gepinnt).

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

## Aktualitätsabgleich Produktion (19.12.2026, Deploy #15 / `98cd037c7`)
- Produktionsstand: `98cd037c7` (Deploy #15): App-Abbild `centric-dp:98cd037c` und Website `releases/20261219T044833810758590Z-635633`.
- Paketstand: 4/4 Branchenpakete (12 Module) auf Zustand 5 buchbar.
- Abnahmestand laut lokaler Betreiber-Steuerung: `116/139` Klasse A.
- Nächster Schritt vor Deploy #16: `W35-ENTERPRISE-EINHEIT` (`84719173b` auf Branch `ag/w35-abrechnung-paritaet`, hier unberührt) einbinden.
- Website / D11: „Mobile Ansicht“ bleibt gemäß `server/lib/leistungen.mjs` (`D11`) und `website/preise.json` als „in Vorbereitung“ gekennzeichnet, bis die abschließende Echtgeräte-Abnahme auf iOS und Android vorliegt.

## Aktualitätsabgleich Entwicklung (18.12.2026, Welle 3–5 & WCAG-Matrix)
- WCAG-Matrix: `e2e/wcag-matrix.spec.mjs` (`npm run e2e:wcag-matrix`, eigener CI-Job `wcag-matrix` in `.github/workflows/pruefung.yml`) prüft Leitung, Planung, Beschäftigte und Betriebsrat über die Hauptansichten, Breiten 320/390/768/1440 px und hell/dunkel (axe WCAG 2.2 AA sowie 2.5.8, 2.4.11 und 1.4.10).
- Welle 3 (`c09263e89`, `6d1ed43b6`, `07073d438`): `person.startansicht` in der Telefonschale sowie Fokus-Kontrast auf der dunklen Dienstkarte; Personen je Eintrag im Teilweg sowie Anlagen- und CSV-Formelschutz-Prüfungen.
- Welle 4 (`ab443006b`, `1b36da4f4`, `7324064db`): `ANLAGEN-BESETZUNG-01` in der Prüfansicht mit E2E-Prüfungen; `/starten/modus` ohne Freigabe überspringen, Datei-Sicherung einzeln listen, Codewechsel-Rückfrage, SV-Protokollweg; T-03 Sicherungsstatus-Fixture.
- Welle 5 (`e11f64f7e`, `646e779fc`): Lastgenerator `werkzeug/wp48-messung.mjs` (Abweichung `-`, Schemaversion 9); Telefonschale WCAG-Dunkelkontrast und `aria-pressed`.
- Aktive C-Konstanten `GOVERNANCE_AN`, `GUTACHTEN_AN`, `NACHRICHTENWERKSTATT_AN` bleiben seit 17.12.2026 `true` (je Betrieb hinter `kiSteuerung`); `CENTRIC_HILFE_ASSISTENT=suche` (kein Antwortdienst/Gateway) und `FREIGEGEBENER_STAND = null` (öffentliche Selbstregistrierung geschlossen, nur Demo-Registrierung über `CENTRIC_DEMO_REGISTRIERUNG=true`) bleiben unverändert.
- Branch-Schutz: `werkzeug/branchschutz-pruefen.mjs` prüft lesend `koordination/lease`, `integration/release-v4` und `main` (Soll-Anleitung: `docs/acc45/BETREIBER-BRANCHSCHUTZ.md`).

