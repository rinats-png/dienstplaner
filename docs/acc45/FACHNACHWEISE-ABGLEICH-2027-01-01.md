# Abgleich der Fachnachweise (`FN-01..34`, 14 Kernpunkte), `G4/FN-34` und `BP-PB35-REST-01..05`

**Stand:** 2027-01-01 · **Worktree-Basis:** `1cfbd06e4` (`feat/branchen-tarife-produktiv`) · **Externbudget:** dauerhaft `0,00 €` (keine Kanzlei-/Auditorenbeauftragung, keine Rechtsberatung, keine gefälschten persönlichen Abzeichnungen).

> [!IMPORTANT]
> Dieser Abgleich trennt strikt zwischen:
> 1. **abgeschlossen / entschieden** (belegte Primärquelle oder ausdrückliche Betreiber-/Code-Entscheidung),
> 2. **Hinweisbetrieb** (technisch sicher als `provisional` / `hinweis` / Opt-in / `wert: null` oder über kundenseitige Selbstverwaltung abgesichert; keine globale Aktivierungssperre),
> 3. **offen** (tatsächlich noch ausstehende persönliche Betreiber-Abzeichnung, Herkunftsentscheidung oder Fristzuordnung).
>
> **Betreiberentscheidung 01.01.2027:** Zentrale Grundstruktur und verifizierte öffentliche Vorlagen werden vom Betreiber gepflegt; betriebs-, landes- und vertragsbezogene Einzelwerte verwaltet der Kunde selbst (**keine persönliche Betreiberfreigabe je Kunde**). Einordnung über das **6-Zustands-Parameter-Modell**: `zentral_geprueft`, `betrieblich_bestaetigt`, `nicht_anwendbar`, `noch_ungeklaert`, `abgelaufen`, `bewusst_nicht_vereinbart`. Teilfreigaben je Regelgruppe sind zulässig; offene Einzelpunkte erzwingen keine globale Blockade.

---

## 1. Gesamtbilanz der 14 ausdrücklich genannten Fachnachweise (`WP-19`)

Grundlage der Kurzliste: [`WP19-OFFENE-FACHNACHWEISE.md`](WP19-OFFENE-FACHNACHWEISE.md) (14 Blocker-Kennungen für Produktivfreigaben) sowie [`WP19-PRODUKTENTSCHEIDUNGEN-2026-11-03.md`](WP19-PRODUKTENTSCHEIDUNGEN-2026-11-03.md).

| Kategorie | Anzahl | Anteil | Kennungen |
|---|---:|---:|---|
| **Abgeschlossen / entschieden** *(mit Quellbeleg)* | **1** | **1 / 14** | `FN-12` *(Teilvorbehalt: 16 LRV-Landeswerte weiter `wert: null`)* |
| **Hinweisbetrieb** *(technisch abgesichert / kundenseitige Selbstverwaltung)* | **8** | **8 / 14** | `FN-04`, `FN-06`, `FN-15`, `FN-17`, `FN-18`, `FN-19`, `FN-22`, `FN-26` |
| **Offen** *(persönliche Abzeichnung / Herkunfts- oder Fristentscheidung ausstehend)* | **5** | **5 / 14** | `FN-01`, `FN-02`, `FN-16`, `FN-29`, `FN-32` |
| **Summe** | **14** | **14 / 14** | — |

**Gesondert außerhalb der 14er-Zählung:**

- **`G4/FN-34`** *(WP-19-Blockerstatus: `nein`)*: **Offen** (Verfahrensrichtlinie zur Aufwertung `hinweis → achtung` nicht persönlich abgezeichnet; technisch erzwungen bleibt `provisional` / `hinweis` / `sperrt: false`).
- **Kontexthinweis `FN-14`** *(nicht Teil der 14er-Liste)*: laut Kopfkommentar in `server/lib/modul-pflegequal.mjs` (M-PQ1) am `2026-11-14` entschieden (getrennte Führung von Betreuungskräften nach § 43b SGB XI; Positivlisten-Erweiterungen außerhalb § 43b bleiben vorläufig).

---

## 2. Einzelabgleich der 14 Fachnachweise

| ID | Modul / Thema | Einordnung (01.01.2027) | Quell- & Code-Beleg | Weiterhin offen / ehrlicher Vorbehalt |
|---|---|---|---|---|
| **`FN-01`** | Wachbuch (`W3`) — Aufbewahrungsfrist je Dokumentationsart | **Offen** | `§ 21 Abs. 4, 6 BewachV` in `rechtliches/rechtsquellen.md` (geprüft `2026-11-07`) und `server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs` (`GEWO-34A-BEWACHV`: 3 Jahre nach Ende des jeweiligen Kalenderjahres; kein Begriff „Wachbuch“ im Normtext). Code: `server/lib/branchenmodule.mjs` (`bewachvFrist: true`, `BEWACHV_FRISTTYPEN = ["ereignis", "vertragsende", "beschaeftigungsende"]`, **`BEWACHV_FRISTTYPEN_BERECHENBAR = []`**); `server/lib/aufbewahrung.mjs`. | Zuordnung jeder Wachbuch-Dokumentationsart zu einem BewachV-Fristtyp, Berechnungsstichtag (Jahresende + N statt Eintragstag) und persönliche Betreiber-Abzeichnung offen. Kein automatischer Löschlauf. |
| **`FN-02`** | Wachbuch / Objektbericht (`W3`) — weitere Aufbewahrungs-/Löschpflichten, Daten Dritter | **Offen** | `§ 147 Abs. 3/4 AO` & `§ 257 Abs. 4/5 HGB` in `rechtliches/rechtsquellen.md` (geprüft `2026-12-11`: 10/8/6 Jahre); `§ 21 Abs. 6 BewachV` lässt andere Pflichten unberührt (`GEWO-34A-BEWACHV`). Code: `server/lib/modul-wachbuch.mjs` (`WACHBUCH_ZUGRIFF`: BR/Auftraggeber `keiner`), `bewachvFrist: true`. | Einzelfallabgrenzung (Abrechnungsgrundlage vs. Wachbuch, Daten Dritter, Art. 5 Abs. 1 lit. e DSGVO) und persönliche Abzeichnung offen. Keine automatische Löschung. |
| **`FN-04`** | Wachbuch (`W5`, `G6`) — Erkennung ausgebliebener Kontrollgänge / Mitbestimmung | **Hinweisbetrieb** | `server/lib/branchenmodule.mjs` (`mitbestimmung: true`, Parameter `kontrollIntervallMinuten` Standard `0` = aus; `mitbestimmungBestaetigt(e)` fail-closed in `modulAktiv`; `MITBESTIMMUNG_HINWEIS`). `server/lib/modul-wachbuch.mjs` (`kontrollgangLuecken` nur Hinweis). | Wachbuch ohne W5 ist im Z5-Paket nutzbar. W5 bleibt Standard `0`/aus und unterliegt kundenseitiger Klärung nach § 87 Abs. 1 Nr. 6 BetrVG (keine Betreiberfreigabe je Kunde; Kanzlei-Musterformulierung bei `0,00 €` Externbudget nicht beauftragt). |
| **`FN-06`** | Objektbericht (`O1`) — Personenbezug / Namen an Auftraggeber | **Hinweisbetrieb** | `server/lib/modul-objektbericht.mjs` (`O1 a` / `O2 b`): **ausschließlich** aggregierte Soll-/Ist-Werte je Posten und Tag, **keine** Namen/Personenkennungen, **kein** Freitext (`OBJEKTBERICHT_MINDESTZAHL = 3` Hinweis bei kleinen Gruppen; Auftraggeber ohne Zugang). | Aggregierter Standard ist ohne Blocker nutzbar. Eine Option „Personenbezug an Auftraggeber“ ist bewusst **nicht** gebaut und ohne gesonderte Rechtsgrundlage/Kundenfreigabe ausgeschlossen. |
| **`FN-12`** | Pflegequalifikation (`Q1`) — § 113c SGB XI vollstationär vs. ambulant | **Abgeschlossen / entschieden** *(Gesetzesabgrenzung)* | `§ 113c SGB XI` in `rechtliches/rechtsquellen.md` (geprüft `2026-11-07`). Code: `server/lib/modul-pebem.mjs` (`"vollstationaer"` bewertbar; `"ambulant"`, `"gemischt"`, `"beides"`, `null`, unbekannt → `zustand: "nicht_anwendbar"` mit `FN-12`-Hinweis), `server/lib/tarifdaten/pflege-pebem-quellen-2026-2027.mjs` (`PEBEM_AMBULANT_FN12_ABGRENZUNG`, `PEBEM_BUNDESANHALTSWERTE_S113C`), `server/lib/branchenregelwerke.mjs` (Z. 947, 3192). | Abgrenzung vollstationär vs. ambulant ist primärquellenbelegt und fail-closed durchgesetzt. **Ehrlicher Teilvorbehalt:** Alle 16 Landesrahmenverträge (`PEBEM_BUNDESLAENDER_LRV_STATUS`) stehen weiter auf `wert: null` / `vorlaeufig` (kundenseitig/je Land konfigurierbar). |
| **`FN-15`** | Bereitschaftsdienst (`R1`) — Bereitschaftsstufen & Bewertungsfaktoren im Tarif | **Hinweisbetrieb** | `server/lib/modul-bereitschaftsdienst.mjs` (`R1 a`: keine universellen Faktoren im Code, leerer Faktor = „ungeklärt“), `server/lib/tarifvorlagen.mjs` (`TARIFVORLAGEN_GERUESTE`: Null-Gerüste), `server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs` (öffentliche AVR.DD-/Regionalquellen; nicht öffentliche/verlagsgeschützte Werte `wert: null`). | Keine globale Sperre: Kunden pflegen eigene Tarifstufen (`betrieblich_bestaetigt`). Nicht öffentliche Volltexte fehlen weiterhin (siehe `BP-PB35-REST-03`). |
| **`FN-16`** | Bereitschaftsdienst (`R1`, Bestand) — Bestandsvorgaben `0,6` / `0,125` in `DIENSTFORMEN` | **Offen** | `server/lib/lohnrechnung.mjs:59-74` (und `src/pruefung.jsx:3025`) führt unverändert `bereitschaft: faktor 0.6` und `ruf: faktor 0.125` (`DIENSTFORMEN`). Einzelne AVR-Quellen in `server/lib/tarifdaten/avr-diakonie-quellen-2026-2027.mjs` (Z. 1280, 1475, 3340, 3591) führen `0.125`, jedoch ohne branchenübergreifende Herkunftsbegründung für beide Bestandswerte. | Persönliche Betreiberentscheidung offen, ob `0,6` / `0,125` als ausdrücklich markiertes Beispiel beibehalten oder durch `null`/Pflichteingabe ersetzt werden (`G10`: bestehende Dienstarten nicht still ändern). |
| **`FN-17`** | Bereitschaftsdienst (`R2`) — Trennung Arbeitszeit vs. tarifliche Bewertung | **Hinweisbetrieb** | `server/lib/modul-bereitschaftsdienst.mjs` (`R2 c` / `R4 a`: Stufenfaktor und tatsächliche Arbeitszeit strikt getrennt; Bereitschaft wird arbeitszeitrechtlich nie mit dem Faktor verkürzt). `server/lib/branchenmodule.mjs`: `kontoModus` Vorgabe `"aus"`, Abweichung nur mit Grundlage (`tarifvertrag` / `betriebsvereinbarung`). `BEREIT-HOECHST-01` in `branchenkatalog.mjs`: `provisional`, `hoechsteStufe: "hinweis"`. | Technische Trennung umgesetzt; formelle Betreiber-Abzeichnung gegen Primärquellen/Rechtsprechung (`AZ-01..06` in `rechtliches/branchen-arbeitszeitrecht.md` teils noch `aus Dossier`) steht noch aus. |
| **`FN-18`** | Bereitschaftsdienst (`R3`) — Opt-out nach § 7 Abs. 2a, Abs. 7 ArbZG | **Hinweisbetrieb** | `server/lib/modul-bereitschaftsdienst.mjs` (`pruefeBereitschaftOptOut`, `optOutWirksamAm`, `OPT_OUT_WIDERRUFSFRIST_MONATE = 6`, `OPT_OUT_MAX_STUNDEN = 60`, Schriftform + `seit` Pflicht). `server/lib/branchenmodule.mjs` (`optOutHoechstArbeitszeitStunden` Standard `0`, `grundlage.gesetzMax = 60`, `ausgleichsKalendermonate` § 7 Abs. 8/Abs. 5). `branchen-regeln-25-2026-2027.mjs:487, 1407`: `wert: null`. | Fail-closed: ohne Tarif/BV und schriftliche Einwilligung keine Opt-out-Wirkung. Formelle rechtliche/persönliche Betreiber-Abzeichnung der §-7-ArbZG-Details offen. |
| **`FN-19`** | Bereitschaftsdienst (`R4`) — Inanspruchnahmen & Ruhezeit | **Hinweisbetrieb** | `server/lib/modul-bereitschaftsdienst.mjs:833-877` (`bereitschaftRuheBefunde`: strengere Lesart — Inanspruchnahme unterbricht Ruhezeit, nur Hinweis). `server/lib/branchenmodule.mjs`: `ruhezeitNachEinsatzStunden` Standard `0` = keine Prüfung. `server/lib/branchenkatalog.mjs`: `BEREITSCHAFT-RUHE-01` (`provisional`, `hoechsteStufe: "hinweis"`). | Tarifliche Krankenhaussonderregeln nach § 7 ArbZG werden nicht pauschal unterstellt; Primärquellenprüfung/persönliche Abzeichnung offen. |
| **`FN-22`** | Geteilter Dienst (`T3`) — Nachtarbeit und Zuschläge bei zwei Abschnitten | **Hinweisbetrieb** | `server/lib/modul-geteilterdienst.mjs` (`istJeAbschnitt`, `GETEILT-RUHE-01`, `GETEILT-SPANNE-01` nur Hinweis; zwei Stempelpaare über `abschnitt2`/`zweiterAbschnitt` angebunden). `server/lib/modul-kontimodelle.mjs:57` liest `zweiterAbschnittLage`. `branchen-regeln-25-2026-2027.mjs:1295, 1310`: Nachtanteil je Abschnitt. | Für Planung/Hinweisbetrieb nutzbar. Für verbindlichen Lohnexport mit geteilten Diensten bleibt die tarif-/arbeitsrechtliche Abzeichnung (Pausenabzug/Nachtzuschlag) offen. |
| **`FN-26`** | Maschinenqualifikation (`M2`) — Unterweisungsintervalle / gesetzliche Höchstgrenzen | **Hinweisbetrieb** | `server/lib/modul-maschinenqual.mjs` (`MASCHQUAL_WIEDERHOLUNG_MONATE = 12`, änderbar `1–120` Monate; `MASCHQUAL-BESETZUNG-01` `provisional`, `hoechsteStufe: "hinweis"`). `server/lib/branchen.mjs` (`STAPLER` in diesem PR auf die D-20-Dreiteilung umgestellt: `gueltigMonate: null`, `ausbildungUnbefristet: true`, `beauftragungErforderlich: true`, `mindestalterJahre: 18`, `unterweisungIntervallMonate: 12`, `nachweisPflicht: true`). `branchen-regeln-25-2026-2027.mjs:1149, 1245, 1260`. | Kürzere gesetzliche Fristen für besondere Personengruppen und Höchstgrenzen sind noch nicht persönlich abgezeichnet. Der technische `STAPLER`-Abgleich in `server/lib/branchen.mjs` gegen die D-20-Trennung (`industrie` `q2`: unbefristeter Ausbildungsnachweis vs. schriftliche Beauftragung ab 18 vs. jährliche Unterweisung) ist in diesem PR umgesetzt; die Produktivaktivierung erfolgt mit App #225. |
| **`FN-29`** | Kontimodelle (`K2`) — Jahres-/Wochenarbeitszeit & Freischichtdauer | **Offen** | `server/lib/modul-kontimodelle.mjs:414` (`jahresabgleich`: ohne `sollWochenstunden` ausdrücklich `{ offen: true, eingetragen: false }`; kein automatisches Eintragen). Aber: `server/lib/branchenmodule.mjs` führt als Modul-Vorgaben `sollWochenstunden: standard 40` und `stundenJeFreischicht: standard 8` (beide `vorlaeufig: true`). | Persönliche Betreiberentscheidung offen, ob die Default-Parameter `40 h / 8 h` in `branchenmodule.mjs` zur Vermeidung stiller Vorbelegung auf `0`/`null` geändert oder ausdrücklich bestätigt werden. |
| **`FN-32`** | Alle Module (`G3`) — Fristen für Moduldaten & Modulprotokoll nach Abschalten | **Offen** | `server/lib/branchenmodule.mjs` (`AUFB-MODULPROTOKOLL-01`: `24 Monate`, `vorlaeufig`; `AUFB-MODULDATEN-01`: `24 Monate`, `vorlaeufig`), `server/lib/eintragsfristen.mjs` (`AUFB-EINTRAGSART-01`, `vorlaeufig`, ohne Löschwirkung), `server/lib/loeschregeln.mjs` (`status: "regelstatus"` → heute `vorlaeufig`), `server/lib/regelregister.mjs`. | Fachliche/rechtliche Fristfestlegung und persönliche Abzeichnung je Datenart/Eintragsart stehen aus. Daten bleiben les-/exportierbar; `LOESCHWIRKUNG_FREIGEGEBEN` bleibt `false` (keine Löschwirkung). |

---

## 3. Sonderpunkt `G4/FN-34` (Aufwertungsverfahren Branchenregeln)

| Kennung | Einordnung (01.01.2027) | Technisch erzwungener Ist-Stand | Offen |
|---|---|---|---|
| **`G4/FN-34`** | **Offen** *(kein Blocker für Hinweisbetrieb, WP-19 `Blocker: nein`)* | `server/lib/branchenkatalog.mjs` (`branchenregel()` erzwingt `pruefstatus: "provisional"`, `hoechsteStufe: "hinweis"`, `sperrt: false`). `server/lib/branchenmodule.mjs` erzwingt für Regelwerte Quelle, Fundstelle, Fassung, `gueltigAb` und `org.edit`. `server/lib/regelstatus.mjs` normalisiert Status kanonisch. | Schriftliche interne Prüfrichtlinie (wer prüft welche Belege, wann Aufwertung `hinweis → achtung` zulässig) und persönliche Betreiber-Abzeichnung stehen noch aus (`0,00 €` Externbudget). Alle 25 `REGELN_BRANCHEN` bleiben bis dahin höchstens Hinweis. |

---

## 4. Einzelabgleich `BP-PB35-REST-01..05` (vgl. `branchen-regeln-25-2026-2027.mjs:1989-2040`)

| ID | Thema | Einordnung (01.01.2027) | Quellbeleg & Statusabgleich |
|---|---|---|---|
| **`BP-PB35-REST-01`** | Ambulante Pflege (Tourenplanung) | **Abgeschlossen / harmonisiert** *(kein Blocker)* | `website/build.py:538-540` („Schicht-/Tourenrahmenplanung ohne Patienten-Klardaten“), `docs/ROADMAP.md:113` (Ausschluss nur für Patienten-Route/Klardaten) und `server/lib/modul-tourenplan.mjs` sind deckungsgleich. Nur optionale interne Art.-9-DSGVO-/LRV-Doku und persönliche Betreiber-Abnahme (`0,00 €`). |
| **`BP-PB35-REST-02`** | Logistik-Abgrenzung (keine Auto-Tachografenauswertung) | **Abgegrenzt** *(kein Blocker; optionaler Sprachabgleich)* | `website/build.py:541-543` und `server/lib/modul-lagerwellen.mjs` sind auf Lager-/Verladewellenplanung plus manuelle Tachograf-Prüfung (VO (EG) Nr. 561/2006 / FPersV) **ohne automatische `> 2,5 t`-Geltungsbereichsprüfung** abgestimmt. Optional: sprachlicher Abgleich in `server/lib/branchen.mjs:382` („Logistik und Fahrpersonal“ / BKrFQG `:390`) gegenüber dem zurückgestellten Paket `transport_verkehr`. |
| **`BP-PB35-REST-03`** | Nicht öffentliche Tarifvolltexte | **Keine globale Blockade** *(im historischen 8-Feld-Eintrag `blocker: true`; Einordnung 01.01.2027 angepasst)* | Öffentliche Primärquellen liegen in `server/lib/tarifdaten/{bdsw,avr-diakonie,pflege-pebem,branchen-regeln-25}-quellen-2026-2027.mjs` (über `server/lib/tarifdaten/index.mjs`). Nicht öffentliche/verlagsgeschützte Volltexte (TVöD, TV-L, BDSW-Länder, Industrie/Spedition) werden **nicht** ins Repo übernommen (`D-05`), bleiben `wert: null` / `vorlaeufig` und **blockieren global keine Aktivierung**: Kunden pflegen eigene Verträge selbst (`betrieblich_bestaetigt`). |
| **`BP-PB35-REST-04`** | Konsolidierung fachlicher Restpunkte & Z5-Matrix | **Teilkonsolidiert / offen** *(persönliche Abzeichnungen offen)* | Die Konsolidierung (14 FN-IDs, `G4/FN-34`, Z5-Matrixabgleich 8/8) liegt mit diesem Dokument vor. Offen bleiben die 5 persönlichen Betreiber-Abzeichnungen (`FN-01`, `FN-02`, `FN-16`, `FN-29`, `FN-32`) sowie die Verfahrensrichtlinie `G4/FN-34` (`0,00 €` Externbudget; keine gefälschten Abzeichnungen). |
| **`BP-PB35-REST-05`** | `E7.2` (JArbSchG § 13) & Gesetzgebungsmonitoring | **`E7.2` entschieden & umgesetzt; Monitoring laufende Pflege** | **JArbSchG § 13 (`E7.2`, 2026-12-31):** harte 12-Stunden-Sperre (720 min) für Jugendliche `< 18` auf allen Planungs-/Prüfpfaden verbindlich umgesetzt (`server/lib/einsatz.mjs`, `server/lib/engine/befunde.mjs`, `server/lib/regelwerk.mjs`; `CENTRIC_JARBSCHG13_HINWEIS` bleibt Kompatibilitätsschalter). **ArbZG-Reform (Wochenarbeitszeit):** Referentenentwurf Juni 2026 nicht beschlossen — quartalsweises Monitoring als laufende Pflege (Umstellung erst nach BGBl.-Verkündung). |

---

## 5. Abgleich historische Branchenmatrix `2026-12-24` vs. tatsächlicher Z5-Stand (`paketstand.mjs`)

Die historische Datei `ACHT-BRANCHENPAKETE-30-KRITERIEN-MATRIX-2026-12-24.json` (vgl. Audit in `server/lib/tarifdaten/branchen-regeln-25-2026-2027.mjs:1845-1985`) ist für vier Pakete überholt. Maßgeblicher Code-Stand ist **`server/lib/paketstand.mjs`** (Fassade/Re-Export) bzw. **`server/lib/paketstand-basis.mjs`** (`PAKET_FREIGABEN`, alle 8 Pakete auf `stufe: "buchbar"` = **Zustand 5**):

| Paket-ID | Matrix `2026-12-24` (`g9_zustand_ist`) | Tatsächlicher Code-Stand (`PAKET_FREIGABEN`) | Drift / Begründung |
|---|---:|---:|---|
| `industrie` | `5` | **`5`** *(seit `2026-12-19`)* | Kein Drift (B-05 Zustand 5 + W21-I/W22-E2E). |
| `pflege` | `5` | **`5`** *(seit `2026-12-19`)* | Kein Drift (Alias `pflegeeinrichtungen → pflege` in `PAKET_ALIASE`). |
| `sicherheit` | `5` | **`5`** *(seit `2026-12-19`)* | Kein Drift (B-05 Zustand 5 + W22–W32). |
| `klinik` | `5` | **`5`** *(seit `2026-12-19`)* | Kein Drift (Alias `krankenhaus → klinik` in `PAKET_ALIASE`). |
| `ambulante_pflege` | `1` *(historisch)* | **`5`** *(seit `2026-12-24`)* | **Drift geklärt:** NEU-3A/§ 6 + App #98 Bundle-W; `website/build.py:538-540` & `docs/ROADMAP.md:113` harmonisiert (`BP-PB35-REST-01`). |
| `logistik` | `1` *(historisch)* | **`5`** *(seit `2026-12-24`)* | **Drift geklärt:** NEU-3A/§ 6 + App #98 Bundle-W; Abgrenzung ohne Auto-Tachograf (`BP-PB35-REST-02`). |
| `werk_objektschutz` | `1` *(historisch)* | **`5`** *(seit `2026-12-24`)* | **Drift geklärt:** NEU-3A/§ 6 + App #98 Bundle-W; Modul `revierkontrolle`. |
| `komplexe_wechselschicht` | `1` *(historisch)* | **`5`** *(seit `2026-12-24`)* | **Drift geklärt:** NEU-3A/§ 6 + App #98 Bundle-W; Modul `wechselschicht`. |

- **Zurückgestellte Pakete (13):** strikt außerhalb des aktuellen Umfangs (nicht in `PAKET_FREIGABEN`, auch bei `selbststartBuchtPaket()` ausgeschlossen).
- **Freizeit/Sport:** ausdrücklich **außerhalb des aktuellen Umfangs** (Betreiberentscheidung 01.01.2027).

---

## 6. Abgrenzung zu funktionalen Abnahmebelegen `W6-FN-BELEGE` (`2026-12-20`)

Das interne Nachweisprotokoll `fn-abnahme-belege-2026-12-20.md` (Commit `9865ba67b`, Testdatei `pruefungen/fn-abnahme-belege.test.js`, `16/16` lokal bestanden) belegt **16 funktionale `FN:*`-Abnahmekennungen** — diese sind **nicht** identisch mit den WP-19-Fachnachweisen `FN-01..FN-34` und ersetzen keine persönliche Abzeichnung:

- **(a) Lokal aktiv ohne Schalter (4):** `FN:B9`, `FN:B10`, `FN:Z12`, `FN:Z13`.
- **(b) Lokal hinter Schalter/Opt-in verifiziert (9, Standard AUS):** `FN:K1` (Sicherheit), `FN:K2` (Pflege), `FN:K3` (Klinik), `FN:K4` (Industrie), `FN:S3` (Löschlauf), `FN:S5` (Abschluss segmentweise/ohne Sperre), `FN:Z10` (Kontowiederherstellung), `FN:D3` (Schichtübergabe), `FN:T11` (Schichtzyklus-Import).
- **(c) Weiterhin extern/infrastrukturell blockiert (3):** `FN:P15`, `FN:D5` (Live-SMTP/Resend-Zustellung), `FN:D6` (Live-VAPID-Web-Push).

---

## 7. Stand `CENTRIC_REGELREGISTER_WIRKSAM` (Abgleich 01.01.2027)

- **Betriebs-/Releasestand (01.01.2027):** `CENTRIC_REGELREGISTER_WIRKSAM=true` seit **App `#220`** mit externem Hash-Anker (`REGISTER_ANKER_DATEI = "regelregister-anker.json"`, HMAC-Siegel) und Not-Aus (`CENTRIC_BETREIBER_FREIGABEN_NOTAUS`).
- **Ehrliche Code-Default-Trennung:** Im Repository-Quelltext (`server/lib/regelregister.mjs`, `server/lib/betreiber-freigaben-leser.mjs`, `docs/acc45/RELEASE-SCHALTER.json`) bleibt der Fail-Closed-Default **`false`**; **`CENTRIC_LOESCHWIRKUNG_FREIGABE` / `LOESCHWIRKUNG_FREIGEGEBEN` bleibt unverändert `false`** (keine produktive Löschwirkung für vorläufige Fristen, insbesondere `FN-01`, `FN-02`, `FN-32`).
