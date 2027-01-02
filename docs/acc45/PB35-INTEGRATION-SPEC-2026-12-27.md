# PB-35 Integrationsspezifikation (Wave 30 — W01 + W02 + W03 + W04)

Stand: 2026-12-27 *(Statusvermerk ergänzt: 2027-01-01, siehe Abschnitt 6)* · Basis-Commit: `f294c4509225f839dcc80d03ac11b50c92b9e228` · Branch dieses Dokuments: `ag/w30-pb35-rest`

> [!IMPORTANT]
> Diese Spezifikation beschreibt die disjunkten Merge-Hooks der vier parallelen PB-35-Workstreams in die gemeinsamen Kernmodule (`server/lib/branchenregelwerke.mjs`, `server/lib/tarifvorlagen.mjs`, `server/lib/modul-pebem.mjs`). W04 selbst hat keine dieser drei Dateien direkt geändert. Konkrete Dateinamen von W01–W03 müssen beim Integrations-Merge gegen deren tatsächliche Commits auf `ag/w30-pb35-bdsw`, `ag/w30-pb35-avr` und `ag/w30-pb35-pebem` bestätigt werden.

## 1. Übersicht der Workstreams

| Worker | Branch | Scope | Ziel-Kernmodule (read-only während W30) |
|---|---|---|---|
| **W01** | `ag/w30-pb35-bdsw` | BDSW Wach- & Sicherheitsgewerbe (`sicherheit`, `werk_objektschutz`, 16 Bundesländer, § 34a GewO, Rollover 2026→2027) | `server/lib/tarifvorlagen.mjs`, `server/lib/branchenregelwerke.mjs` |
| **W02** | `ag/w30-pb35-avr` | AVR Diakonie (`pflege`, `klinik`, `ambulante_pflege`, ARK.DD / Regionalverbände, Anlagen 8/9, § 20a) | `server/lib/tarifvorlagen.mjs`, `server/lib/branchenregelwerke.mjs` |
| **W03** | `ag/w30-pb35-pebem` | § 113c SGB XI PeBeM (vollstationär vs. ambulant FN-12, § 43b SGB XI FN-14, PpUGV/PPP-RL, PflFAssG 2027) | `server/lib/modul-pebem.mjs`, `server/lib/branchenregelwerke.mjs` |
| **W04** | `ag/w30-pb35-rest` | Alle 8 aktiven Z5-Pakete, `25/25` `REGELN_BRANCHEN`, MiLoV5, 7. PflegeArbbV, ArbZG §§ 2–13 & § 21a, VO (EG) 561/2006 / 2020/1054 / 2024/1258 / 165/2014, FPersG/FPersV, JArbSchG, MuSchG, TVöD/TV-L-Basiswerte | `server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs` (bereits angelegt) |

## 2. Exakte Ankerstellen im Basis-Stand (`f294c4509`)

### 2.1 `server/lib/branchenregelwerke.mjs`

| Anker / Zeile | Symbol | Integrations-Hook | Zuständige Worker |
|---|---|---|---|
| Z. 28 | `import { PEBEM_PFLEGEGRADE, PEBEM_STANDARD_VERSIONEN, bewertePebemEinheit, pruefePebemFassung } from "./modul-pebem.mjs";` | Importe für W01/W02/W04-Datenmodule ergänzen (keine `node:*`-Importe — Modul bleibt client- und serverfähig). | W03, W04 (+ W01, W02) |
| Z. 57 | `Z5_BRANCHENPAKET_PROFILE` | `hinweis`-Texte der 8 Pakete erst nach Merge anpassen; für `industrie`, `logistik`, `komplexe_wechselschicht` Verweis auf `GESETZLICHE_BASISWERTE_2026_2027` (MiLoV5, ArbZG § 21a, VO (EG) 561/2006 ab 2026-07-01 > 2,5 t). | W04 |
| Z. 251 | `ARBZG_HARTE_GRENZEN` | Unverändert lassen (9 harte Konstanten aus `ARBZG_UNTERGRENZE` + § 11 ArbZG). Zusätzliche gesetzliche Referenzen (`§ 21a`, `MiLoV5`, `7. PflegeArbbV`, `JArbSchG`, `MuSchG`) als **read-only Referenzblock** über `branchen-regeln-25-2026-2027.mjs` einhängen — niemals harte ArbZG-Grenzen aufweichen. | W04 |
| Z. 477 | `BRANCHENREGELWERK_VORLAGEN` | **W01**: geprüfte/vorläufige Regionalmetadaten in `bdsw-wach-sicherheit` (`regionalStruktur`, 16 Länder) referenzieren; offene Felder strikt `wert: null`. **W02**: `avr-diakonie-rahmen` (`anlagenStruktur`, `bereitschaftsdienstStufen`) mit verifizierten ARK.DD-/Regionaldaten anreichern. | W01, W02 |
| Z. 820–828 | `pflegePersonalbemessungS113c` in `avr-diakonie-rahmen` | **W03**: `PEBEM_STANDARD_VERSIONEN[0]` bzw. stichtagsbezogene Version (`2027-01-01` PflFAssG-Übergang) einbinden; `anhaltswerte` / `fachkraftAnteilZiel` nur setzen, wenn amtlich über Bundesanzeiger/LRV belegt; `sperrt: false` zwingend. | W03 |
| Z. 854 / Z. 865 | `vorlageKlonen` / `vorlageFuerBranchenpaket` | **W04**: optionale Anreicherung um `gesetzlicheReferenzen` (read-only Metadaten aus `holeGesetzlichenWertAmStichtag`) ohne Verletzung von `ERLAUBTE_REGELWERK_KEYS`. **Wichtig**: Falls ein neues Top-Level-Feld eingeführt wird, `ERLAUBTE_REGELWERK_KEYS`, `bereinigeBranchenregelwerkVorlaeufig` (Z. 3297) und `bereinigeInneresRegelwerkFuerBetriebsrat` (Z. 3458, aufgerufen von `bereinigeBranchenregelwerkFuerBetriebsrat`, Z. 3628) **gemeinsam** aktualisieren (sonst schlägt `validiereBranchenregelwerk` fail-closed fehl!). | W01–W04 |
| Z. 1010 | `istRegelwerkGrundgeruest` | Fail-closed unverändert belassen: `grundgeruest` bleibt `true`, solange `pruefstatus !== "geprueft"`, `offeneFreigaben.length > 0` oder ein Feld `wert: null` steht. | alle |
| Z. 2953–2984 | `pruefePflegePersonalquoteS113c` | **W03**: stichtagsbezogene Wahl der PeBeM-Fassung aus `PEBEM_STANDARD_VERSIONEN` statt hart `[0]`; ambulant bleibt `zustand: "nicht_anwendbar"` (FN-12). | W03 |
| Z. 3039 | `pruefePlanMitBranchenregelwerk` | **W04**: keine zweite Prüfmaschine! Bestehende `regelsatzPruefen`-Pipeline unverändert lassen; optionalen Hinweisblock für MiLoV5 / 7. PflegeArbbV / § 21a ArbZG / VO (EG) 561/2006 getrennt ausgeben (`sperrt: false`, solange G4/FN-34 nicht freigegeben). | W04 |
| Z. 3297 / Z. 3329 | `bereinigeBranchenregelwerkVorlaeufig` / `importiereBranchenregelwerk` | Import muss weiterhin **jedes** nicht-gesetzliche `pruefstatus`-Feld auf `"vorlaeufig"` und `grundgeruest` auf `true` herabstufen. Neue gesetzliche Quellen (`milov5`, `pflegearbbv_7`, `eu_561_2006`, `jarbschg`, `muschg`) dürfen **nicht** pauschal über `QUELLE_GESETZ` importierbar gemacht werden — nur kuratierte Server-Konstanten sind `geprueft`. | alle |

### 2.2 `server/lib/tarifvorlagen.mjs`

| Anker / Zeile | Symbol | Integrations-Hook | Zuständige Worker |
|---|---|---|---|
| Z. 30 | `TARIF_FAMILIEN` | Bereits `["bdsw", "avr-diakonie", "tvoed", "avr-caritas", "gesetzlich"]` — TVöD/TV-L-Basiswerte (vorläufig) können unter `"tvoed"` bzw. als eigene Familie `"tv-l"` (nur nach Anpassung aller Tests!) geführt werden. | W04 |
| Z. 44 | `BRANCHEN_TARIFVORLAGEN_STATUS` | Für `industrie`, `logistik`, `komplexe_wechselschicht` weiterhin ehrlich `grundgeruest: true`, solange kein Tarifvertrag eingebettet ist; optional separates Feld `gesetzlicheBasisVorhanden: true` (nicht `grundgeruest: false`!). | W04 |
| Z. 271 | `ARBZG_UNTERGRENZE_QUELLEN` | Unverändert belassen; paralleler Export `GESETZLICHE_BASISWERTE_2026_2027` aus `./tarifdaten/branchen-regeln-25-2026-2027.mjs` kann ohne Bruch re-exportiert werden. | W04 |
| Z. 298 | `TARIFVORLAGEN_GERUESTE` | Bleibt unverändert das ehrliche Null-Gerüst (Regressionstests `p29-w02-pb35-regelwerke.test.js` prüfen, dass alle `zuschlagssaetze[].wert === null` sind!). | alle |
| Z. 439 | `TARIFVORLAGEN_REGIONAL_ENTWUERFE` | **W01**: konsolidierte BDSW-Länderdaten (Rollover NW/BY 2026-12-31 → 2027) ergänzen; `bdsw-by` Sonntagszuschlag und alle nicht belegten Samstagszuschläge strikt `wert: null`, solange Volltext fehlt. **W02**: AVR-Diakonie-Regionalverbände ergänzen. **W04**: TVöD-/TV-L-Entwürfe erst nach Primärtext-Abgleich aufnehmen; vorläufige Eckdaten bleiben bis dahin in `tarifdaten/branchen-regeln-25-2026-2027.mjs`. | W01, W02, W04 |
| Z. 1345 | `pruefeTarifvorlage` | Unverändert fail-closed; bei Stichtag `>= 2027-01-01` abgelaufene 2026-Entwürfe (`gueltigBis: "2026-12-31"`) automatisch als `"abgelaufen"` behandeln. | alle |

### 2.3 `server/lib/modul-pebem.mjs`

| Anker / Zeile | Symbol | Integrations-Hook | Zuständige Worker |
|---|---|---|---|
| Z. 61 | `PEBEM_STANDARD_VERSIONEN` | **W03**: append-only neue Fassung (keinen bestehenden Eintrag mutieren!) mit PflFAssG-Übergangsvermerk (`2027-01-01`, `BGBl. 2025 I Nr. 259`). **W04** liefert nur den Querverweis (`PFLFASSG-2027-EINFUEHRUNG`, `SGBXI-113C-PEBEM-RAHMEN`, `SGBXI-43B-BETREUUNGSKRAEFTE`). | W03, W04 |

## 3. Zusammenführungsreihenfolge (empfohlen)

1. **W04-Datenmodul** (`server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs`) — rein additiv, null Konfliktfläche.
2. **W03-PeBeM-Daten/Logik** → `modul-pebem.mjs` (`PEBEM_STANDARD_VERSIONEN` append-only).
3. **W01-BDSW-Daten** + **W02-AVR-Daten** → `tarifvorlagen.mjs` (`TARIFVORLAGEN_REGIONAL_ENTWUERFE`) & `branchenregelwerke.mjs` (`BRANCHENREGELWERK_VORLAGEN`).
4. **Gemeinsamer Wiring-PR** (nur eine Hand, nach Review von 1–3): Re-Exports, optionale Stichtags-Abfragen (`holeGesetzlichenWertAmStichtag`), `package.json`-Skriptaufnahme in `vitest-4` (`pruefung:tarife`, alternativ `vitest-8` `pruefung:surge-b1`), Abgleich von `docs/`/`website/build.py` (Hinweis: `BP-PB35-REST-01` ist in `website/build.py:538-540` und `docs/ROADMAP.md:113` bereits harmonisiert; `BP-PB35-REST-02` bleibt offen bis zur Betreiberentscheidung).

## 4. Bekannte Bestandskonflikte & Drift (aus Audit 2026-12-27)

- **Matrix 2026-12-24 vs. Code (`paketstand.mjs`)**: Die vier Pakete `ambulante_pflege`, `logistik`, `werk_objektschutz`, `komplexe_wechselschicht` stehen in `ACHT-BRANCHENPAKETE-30-KRITERIEN-MATRIX-2026-12-24.json` noch auf `g9_zustand_ist: 1`, im Code (`server/lib/paketstand.mjs`) seit 2026-12-24 (NEU-3A/§ 6) aber auf Zustand 5.
- **Ambulante Pflege**: `website/build.py:538-540` führt „Schicht-/Tourenrahmenplanung ohne Patienten-Klardaten (Versorgungsgebiete, Zeitfenster, Fahrzeitpuffer, Sollbesetzung, Pflichtqualifikationen), Pflegequalifikationen, Geteilte Dienste, Fachkraftquote (betrieblich konfigurierbar) und Übergabeprotokoll.“ auf; `docs/ROADMAP.md:113` schließt nur noch Patienten-Route/Karten-Tourenoptimierung (Klardaten) aus und verweist bereits auf `server/lib/modul-tourenplan.mjs` (`BP-PB35-REST-01`, harmonisiert).
- **Logistik**: `website/build.py:541-543` beschreibt „Lager- und Verladewellenplanung, Anlagenbindung, Maschinenqualifikationen und Kontischichtmodelle (manuelle Tachograf-Prüfung nach VO (EG) Nr. 561/2006 / FPersV im Kern; keine automatische > 2,5 t-Geltungsbereichsprüfung).“, `server/lib/branchen.mjs:382` nennt „Logistik und Fahrpersonal“ (BKrFQG `:390`) (`BP-PB35-REST-02`).
- **ArbZG-Reform**: Referentenentwurf Wochenarbeitszeit (Juni 2026) ist **nicht beschlossen**; das geltende ArbZG (8/10 h, 24 W., 11 h Ruhezeit) bleibt unverändert.
- **D-05-Schutz**: Keine passwortgeschützten Verbands-PDFs (BDSW/AVR/TVöD/TV-L) ins Repository committen.

## 5. Empfohlene CI-Verdrahtung (`package.json` / `vitest-4` bzw. `vitest-8`)

W04 ändert `package.json` und `.github/workflows/pruefung.yml` nicht. Beim Integrations-Merge:
- Bestehendes Skript `pruefung:tarife` in `.github/workflows/pruefung.yml` (`vitest-4`, Zeile 533–535; Befehl auf Zeile 535) um `pruefungen/wave30-pb35-rest.test.js` (sowie die Tests von W01–W03) ergänzen **oder** `pruefung:surge-b1` (`vitest-8`, Zeile 1018–1020) als Alternative nutzen (bzw. ein eigenes Skript `pruefung:w30-pb35-rest` im Job `vitest-4` ausführen).

## 6. Statusvermerk 01.01.2027 (Fortschreibung ohne rückwirkende Änderung der Basis-Spezifikation)

- **Server-Tarifdaten-Fassade:** `server/lib/tarifdaten/index.mjs` führt die Quellenmodule `bdsw-quellen-2026-2027.mjs`, `avr-diakonie-quellen-2026-2027.mjs`, `pflege-pebem-quellen-2026-2027.mjs` und `branchen-regeln-25-2026-2027.mjs` getrennt von `server/lib/tarifvorlagen.mjs` und `server/lib/branchenregelwerke.mjs` zusammen (Schutz des Client-Bundles).
- **6-Zustands-Parameter-Modell (Betreiberentscheidung 01.01.2027):** Zentrale Grundstruktur und verifizierte öffentliche Vorlagen vs. kundenseitige Selbstverwaltung (**keine persönliche Betreiberfreigabe je Kunde**, Teilfreigaben je Regelgruppe, `0,00 €` Externbudget). Zustände: `zentral_geprueft`, `betrieblich_bestaetigt`, `nicht_anwendbar`, `noch_ungeklaert`, `abgelaufen`, `bewusst_nicht_vereinbart`. *(Hinweis: Dies ist der verbindliche Ziel- und Dokumentationsstatus; er behauptet keine flächendeckende `geprueft`-Einstufung einzelner Tarif- oder Regelwerte im Code.)*
- **`T1–T10`-Klassifikation (Tarifquellen-Klassifikationscodes, keine Tarifsätze):** Im Quelltext definiert in `server/lib/tarifdaten/quellen-klassifikation-2027.mjs` (`QUELLEN_KLASSIFIKATION_CODES`, Stand `2027-01-01`). `T1`–`T10` bezeichnen ausschließlich **Klassifikationen von Tarifquellen und offenen Registerpunkten** (keine zehn konkreten Tarif- oder Lohnsätze; `T9 = 0`, keine pauschale globale Blockade durch `T1–T8`/`T10`). *(Historischer Basisstand `1cfbd06e4` enthielt diese Datei noch nicht.)*
- **Schalterstand `CENTRIC_REGELREGISTER_WIRKSAM`:** Laut Betriebs-/Releasestand `01.01.2027` ist `CENTRIC_REGELREGISTER_WIRKSAM=true` seit **App `#220`** mit externem Hash-Anker (`REGISTER_ANKER_DATEI = "regelregister-anker.json"`, HMAC-Siegel) und Not-Aus (`CENTRIC_BETREIBER_FREIGABEN_NOTAUS`) aktiv. **Fail-closed Code-Default:** In `server/lib/regelregister.mjs`, `server/lib/betreiber-freigaben-leser.mjs` und `docs/acc45/RELEASE-SCHALTER.json` bleibt der Default `false`; `CENTRIC_LOESCHWIRKUNG_FREIGABE` / `LOESCHWIRKUNG_FREIGEGEBEN` bleibt unverändert **`false`**.
- **Z5-Paketstatus `8/8`:** Alle 8 aktiven Pakete (`industrie`, `pflege`, `sicherheit`, `klinik`, `ambulante_pflege`, `logistik`, `werk_objektschutz`, `komplexe_wechselschicht`) stehen in `server/lib/paketstand.mjs` / `server/lib/paketstand-basis.mjs` (`PAKET_FREIGABEN`) auf **Zustand 5**; 13 Pakete sind zurückgestellt, Freizeit/Sport liegt außerhalb des Umfangs. Die historische Matrix `2026-12-24` (`g9_zustand_ist: 1` für 4 Pakete) ist damit überholt.
- **Restpakete & Fachnachweise:** Vollständiger Abgleich (`BP-PB35-REST-01` harmonisiert, `BP-PB35-REST-02` abgegrenzt, `BP-PB35-REST-03` ohne globale Blockade, `BP-PB35-REST-04` teilkonsolidiert, `BP-PB35-REST-05` inkl. **`E7.2` entschieden/hart umgesetzt am `2026-12-31`**) sowie der 14 Fachnachweise (`1/14` abgeschlossen/entschieden, `8/14` Hinweisbetrieb, `5/14` offen) und `G4/FN-34` (offen) in [`FACHNACHWEISE-ABGLEICH-2027-01-01.md`](FACHNACHWEISE-ABGLEICH-2027-01-01.md). Keine falschen `geprueft`-Aussagen.
