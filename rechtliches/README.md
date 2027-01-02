# Rechtstexte CENTRIC — Index

**Status: ENTWURF — nicht veröffentlichen.** Revision R3.9, Stand 01.01.2027 (R3.8: 2026-12-31, R3.7: 2026-12-30, R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). Alle Dateien sind KI-gestützt vorbereitete Arbeitsentwürfe ohne anwaltliche Prüfung (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €): keine Rechtsberatung, kein Kanzleigutachten, keine Rechtsfreigabe, keine Aussage über DSGVO-Konformität oder Sicherheit des Produkts. Offene Tatsachen stehen als `[ZU_KLAEREN: …]` bzw. `[OFFEN: …]`; sie dürfen nicht erraten werden. Seit R3.2 kennzeichnet `[ZU_KLAEREN: …]` nur noch Angaben, die der Betreiber liefern oder entscheiden muss (Kennungen B-nn in `PLATZHALTER.md`); offene Rechtsfragen stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Aktuelle Entwurfs-Preisversion ist `2026-12-24` (BE-02 auf Basis PREISARCHITEKTUR 2027); historische Preisversionen (`2026-12-21`, `2026-12-19` und älter) bleiben unverändert unter Bestandsschutz.

Der Ordner `docs/legal/` enthält Prüf- und Abgleichsunterlagen (u. a. `DATENFLUSSBERICHT.md` mit dem Abgleich vom 09.12.2026).

## Dateien

| Datei | Inhalt | In der Anwendung ausgespielt | Revision |
|---|---|---|---|
| `impressum.md` | Anbieterkennzeichnung, ohne ODR-Link | ja | R3.9 |
| `datenschutz.md` | Datenschutzerklärung, Rechtsgrundlagen je Prozess | ja | R3.9 |
| `agb.md` | AGB für Unternehmer; Haftung und Änderungsklausel als „zu prüfen“ | nein (`src/rechtstexte-anzeige.js`) | R3.9 |
| `auftragsverarbeitung.md` | AVV mit Anlagen 1 (TOM), 2 (Unterauftragnehmer), 3 (Module) | nein (`src/rechtstexte-anzeige.js`) | R3.9 |
| `verarbeitungsverzeichnis.md` | Art. 30 Abs. 1 (eigenes Verzeichnis) und Abs. 2, Kundenmuster | nein (`src/rechtstexte-anzeige.js`) | R3.9 |
| `einzelvertrag.md` | Bestellformular und Anlage S mit Verfügbarkeit und Wartungsregel | nein | R3.9 |
| `PLATZHALTER.md` | offene Betreiberangaben O-01 bis O-18, Stand 01.01.2027, Umgebungsvariablen | nein | R3.9 |
| `tom-register.md` | Maßnahmen: Ist, Soll, Nachweis | nein | R3.9 |
| `loeschkonzept.md` | Aufbewahrung und Löschung, Matrix als Vorschlag | nein | R3.9 |
| `dsfa-screening.md` | Schwellenprüfung nach Art. 35 inkl. E-26-Vermerk | nein | R3.9 |
| `ki-verordnung-intelligence.md` | KI-Einordnung, Freigabestufen, K03-Abgrenzung | nein | R3.9 |
| `branchen-arbeitszeitrecht.md` | Arbeitszeit- und Branchenmatrix, D-20 (8 Pakete / 13 zurückgestellt), Industrie `q2`, Fachtests | nein | R3.8 |
| `data-act-wechsel-export.md` | Exportfunktionen, Data Act Art. 25/29, Lücken | nein | R3.9 |
| `rechtsquellen.md` | Normen, Fundstellen, Prüfstatus | nein | R3.8 (GmbHG entfallen) |

## Revision R3.9 vom 01.01.2027

Für diese Arbeitsfassung gelten die Beschlüsse zu Verfügbarkeit, Wartung, individueller Preisentscheidung, Datenmitnahme und Unteraufträgen. Der Betreiber zeichnet Anbieterangaben und Datenschutz sowie Vertragsunterlagen getrennt ab. Rechtsstand, Anzeigeauswahl und Integritätsmanifest sind vor der Veröffentlichung gemeinsam nachzuführen. Die folgenden historischen Einträge dokumentieren frühere Fassungen.

## Revision R3.8 (2026-12-31): Konsolidierung OP-08/09, BE-04/BE-13, B-20, D-20, E-26 und K03

- **B2/B3 & BE-04/BE-13:** Einheitlicher Wortlaut für das Einzelunternehmen **CENTRIC Dienstplanung** (Rinat Schmidt, handelnd im eigenen Namen; **keine UG**), § 25 TDDDG, weisungsgebundene Verarbeitung, belegter **IONOS-SMTP-Sicherungsalarm** im VVT (`A7`), ehrliche Dokumentation der laufenden **Caddy-JSON-Protokolle (`stdout`)** gegenüber der Repo-Vorlage ohne Zugriffslog (konkrete Felder inkl. Roh-IP und Rotations-/Aufbewahrungsfristen explizit `[OFFEN: ...]`), keine pauschale SLA- oder 24-Stunden-Zusage, DSB-Pflichtprüfung einschl. `§ 38 BDSG` (P-08) und interne 14-Punkte-Sicherheitsprüfung (`App #191`, `0,00 €` Externbudget).
- **B-20 (Data Act Art. 25/29):** Aktive Daten vs. 12-monatiger `restic`-Sicherungszyklus ehrlich getrennt (keine 60-Tage-Löschzusage für Sicherungen); Art. 25 (höchstens 2 Monate Ankündigung, regulär 30 Tage Übergang, gesetzliche Verlängerung bei belegter technischer Unmöglichkeit, mind. 30 Tage Abruf) und Art. 29 (`0,00 €` Wechselentgelt ab `12.01.2027`, soweit anwendbar) ergänzt.
- **D-20, E-26 & K03:** 8 freigegebene Branchenpakete (13 zurückgestellt), exakter Industrie-`q2`-Wortlaut und `FN-01` bis `FN-34` in `branchen-arbeitszeitrecht.md`; lokaler OCR-Vermerk `E-26` (Auflagen O-1 bis O-6, getrennte Freigabe von lokaler OCR und Gemini) in `dsfa-screening.md` und `docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md`; einheitliche `K03`-Abgrenzung (55-Tage-Missbrauchsüberwachung, kein ZDR, kein nachgewiesener EWR-only-Modus, optionales Projektlogging am `30.12.2026` AUS — bei Aktivierung 7/14/28/55 Tage wählbar; keine 7-Tage-Löschzusage für Klarnamen).
- **Offene Felder & Sperren:** Alle noch offenen Steuer-, Personal- und Anbieterfelder sind ausdrücklich als `[OFFEN: <Grund>]` (zusätzlich zu den gepinnten `[ZU_KLAEREN]`-Marken) gekennzeichnet; keine Werte erfunden. `Status: ENTWURF`, `FREIGEGEBENER_STAND = null`, `FREIGEGEBENE_UNTERLAGEN = null` und `LOESCHWIRKUNG_FREIGEGEBEN = false` bleiben unverändert geschlossen. Historische Abschnitte `R3.5`/`R3.6` unten dienen nur noch als Änderungshistorie.
- **Nachtrag Betreiberentscheidungen 2026-12-31, 10:16 CET (`B-04` & Marktstart):**
  - **`B-04` Umsatzsteuer — ENTSCHIEDEN:** Einzelunternehmen mit **Regelbesteuerung** ab steuerlichem Unternehmensbeginn, **keine** Kleinunternehmerregelung nach § 19 UStG; sämtliche B2B-Preise netto zuzüglich gesetzlicher Umsatzsteuer (**19 %** für deutsche SaaS-Abonnements); Vorsteuerabzug nutzen, soweit zulässig; USt-IdNr. beantragen (`[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]`).
  - **Kommerzieller Marktstart:** neuer verbindlicher Zieltermin **`01.02.2027`** (statt `31.01.2027`), vorbehaltlich erforderlicher Genehmigungen. Kostenloser Pilotbetrieb bleibt vorgesehen, vorbehaltlich der dienstrechtlichen Voraussetzungen.
  - **Technische Einsatzfähigkeit:** unverändert **`31.12.2026, 23:59 CET`** (`160/160` + Track B + `W-KIM`).
  - **Aufgabenteilung:** organisatorische/steuerliche/kommerzielle Unterlagen inkl. ELSTER-Vorbereitung separat (Codex); technische/Repo-Anpassungen, Konfigurationsvorbereitung und Repo-Projektdoku hier (Antigravity); keine unbefugten Behördeneinreichungen.

## Revision R3.6 (2026-12-30, historisch — konsolidiert in R3.8): OP-08 / D-13 Einzelunternehmen (KEINE UG) & OP-09-Textabgleich

- **Verbindliche Rechtsform:** **Einzelunternehmen** unter der Geschäftsbezeichnung **CENTRIC Dienstplanung** (Inhaber: Rinat Schmidt, handelnd im eigenen Namen) — **keine UG** (weder gegründet noch in Vorbereitung). Alle veralteten UG-/GmbHG-Hinweise in `rechtliches/*.md`, `website/build.py`, `docs/legal/` und dem UI-Platzhalter (`src/komponenten/betreiber-stammdaten-karte.jsx:145`) wurden bereinigt.
- **Status-/OP-09-Korrekturen:** `agb.md`, `auftragsverarbeitung.md` und `verarbeitungsverzeichnis.md` als **nicht in der Anwendung angezeigt** (`src/rechtstexte-anzeige.js`) gekennzeichnet; faktische OP-09-Präzisierungen (`auftragsverarbeitung.md` § 7/Anlagen 1 & 2, `datenschutz.md` §§ 8 & 10, `verarbeitungsverzeichnis.md` A1/A3/B1, `tom-register.md` T-12/T-23/T-26) ohne ungeprüfte AI-Studio-Log-Zusage und unter Beibehaltung der 55-Tage-Gemini-Entscheidung (28.12.2026) nachgezogen.
- **Offen & Freigaben unverändert:** HR/USt-IdNr.-Aktualitätsstand, W-IdNr. (B-03), Umsatzsteuerstatus (B-04; Stand 30.12.2026 offen, seit 31.12.2026 10:16 CET entschieden: Regelbesteuerung 19 %, keine Kleinunternehmerregelung nach § 19 UStG), Aufsicht/Berufsrecht, Telefon-Test (B-02), MStV/VSBG (P-04/P-06), Kaufmannseigenschaft/Gerichtsstand (B-21) und Steuerberatung (B-05) bleiben offen; `FREIGEGEBENER_STAND = null`, `FREIGEGEBENE_UNTERLAGEN = null`, sämtliche Texte behalten `Status: ENTWURF`.

## Revision R3.5 (2026-12-28, historisch — konsolidiert in R3.8): Google Gemini Developer API, 55-Tage-Missbrauchsüberwachung & 0,00 € Externbudget

- **Produktiv-KI-Anbieter bereinigt:** Veraltete Anthropic-/Claude-Produktivverweise in allen aktiven Rechts- und Datenschutzdokumenten durch **Google Ireland Limited / Google LLC — Gemini Developer API (`gemini_generate`, Paid Services)** ersetzt (`gemini-3.5-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`; Standardalternative `gemini-4-hydrogen`). Entwicklungswerkzeuge (**Claude Code / Anthropic**, **Google Antigravity / Google**) bleiben strikt getrennt (Maßnahme T-24 offen).
- **Aufbewahrung & Drittland (Stand 31.12.2026, `R3.8` / `OP-11/12` / `K03`):** Dokumentierte **55-Tage-Missbrauchsüberwachung** (kein belegtes ZDR, **keine 7-Tage-Löschzusage** für Klarnamen oder Google-Prompts/-Antworten), optionales AI-Studio-Projektlogging (`GenerateContent`, `Interactions`) am `30.12.2026` separat als **AUS** bestätigt (bei Aktivierung 7/14/28/55 Tage wählbar), kein Modelltraining (Paid Services), eigene CENTRIC-Fristen unverlängert (F7B max. 7 Tage), keine EU-Datenresidenz-Garantie (global inkl. USA). Automatische DPA-Einbeziehung bei Paid Services ist belegt (Processor DPA v10 `07.05.2026`); projektspezifisches `CENTRIC_KI_AVV_DATUM` (**nicht befüllt**, nichts erfunden), Beschäftigtendaten-/Art.-9-Zulässigkeit, DPA-§-11.2-Liste und TIA bleiben offen. Hinweis: Der auf nativem `:generateContent` nicht unterstützte Parameter `store: false` ist in `http-transport.mjs` entfernt (W-KI-01A umgesetzt).
- **BE-10A / BE-10B Variante A / Preise:** BE-10A im Code umgesetzt (`mitarbeiter` und reine `kunde`-Konten nur deterministische Nicht-KI-Suche, KI F9 in `positivliste.mjs` auf `leitung`/`planer` beschränkt), keine autonome Entscheidung (Art. 22 DSGVO), Preise `19 / 39 / 89 €` + `15 €` Zusatzpaket + `25 / 49 / 89 / 159 €` Nachbuchungen (`apiBudget` nur interne Kostenobergrenze).
- **0,00 € Externbudget:** Freiwillige externe Kanzlei-/Auditoren-/Pentest-/DPO-Beauftragungen sind keine Release-Blocker; interne Betreiberprüfung in eigener Verantwortung bei vollem Erhalt materieller gesetzlicher Pflichten.
- **Primärquellen-Prüfung (28.12.2026):** Alle 9 Google-/DSGVO-Primär-URLs sowie EU-KI-VO (VO (EU) 2024/1689 i. d. F. VO (EU) 2026/1744) in `rechtsquellen.md` nachgetragen.

## Revision R3.4 (2026-12-22): Konsistenzabgleich (W3-Sync)

- **Preisversion `2026-12-21` (inzwischen durch Entwurfs-Preisversion `2026-12-24` / BE-02 abgelöst) & 60-Tage-Pilot:** `agb.md`, `einzelvertrag.md`, `PLATZHALTER.md`, `datenschutz.md`, `verarbeitungsverzeichnis.md` und `website/build.py` wurden in R3.4 auf `2026-12-21` (Basis 89 €, Business 249 €, Enterprise 599 €, Corporate 999 €, Individual ab 1.299 €) und die klare Trennung **Pilot (60 Tage komplett kostenlos inkl. Pakete & Intelligence)** vs. **regulärer Testzugang (30 Tage nur Grundtarif kostenlos)** abgeglichen; die aktuelle Entwurfs-Preisversion ist `2026-12-24` (BE-02), historische Preisversionen (`<= 2026-12-21`) bleiben unverändert unter Bestandsschutz.
- **2FA, `restic`, KI, Supportzugriff & Löschhinweise:** Kunden-2FA-Widerspruch in `auftragsverarbeitung.md` und `tom-register.md` behoben (optionales TOTP für erweiterte Kundenrollen, globale Pflicht aus, kein 2FA für Beschäftigte/BR); `restic`-Doku-Drift (`BETRIEB-SICHERUNG-KONZEPT.md` S3 vs. Prüfung 10.12.2026) transparent benannt; KI-Zielkonzept (7-Tage-Höchstfrist/ZDR, Klarnamen + interne ID unter Ausschluss von Gesundheits-/Diagnose-/Bankdaten; derzeit nicht aktiv); geplanter §-19-Support-Lesezugriff und Mitbestimmungs-Workflow als im aktuellen Quellstand noch nicht enthalten dokumentiert; `I-13..I-16` in `datenschutz.md` ergänzt; `wert: null`-Tarifgrundgerüste in `branchen-arbeitszeitrecht.md` als vorläufig ausgewiesen.
- **Freigabeschalter unverändert:** Alle Rechts- und Kommerz-Gates bleiben geschlossen (`FREIGEGEBENER_STAND: null`, `FREIGEGEBENE_UNTERLAGEN: null`, `LOESCHWIRKUNG_FREIGEGEBEN: false`, `REGELREGISTER_WIRKSAM: false`, `SELBSTBUCHUNG_FREIGEGEBEN: false`, `buchungAktiv: false`, KI weiterhin nicht live [BE-02 `2026-12-24`: kalkulatorisches `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket; Altversion `2026-12-21`: `apiBudget: null`], `support.priority.aktiv: false`).

## Revision R3.3 (2026-12-19): Abgleich P1–P4 (W62–W64)

- **Tarifstruktur (damals opt-in `2026-12-19`, heute abgeschlossen und in R3.4 durch `2026-12-21` abgelöst) & Tarifwechsel-Motor:** In R3.3 wurden die Preisversion `2026-12-11` (Bestandsschutz) und `2026-12-19` gegenübergestellt; offene Werte waren damals unter `TODO_BETREIBERAUFTRAG_2026_12_19` markiert und sind seit dem Abschluss von `2026-12-19` im Quelltext aufgelöst.
- **Großkundenverwaltung, Rabatte/Aktionen/KI-Guthaben, Zahlungsstatus/Rücklastschrift-Entwurf:** `agb.md` § 4, `datenschutz.md` § 7, `verarbeitungsverzeichnis.md` A5/A6, `einzelvertrag.md` bilden die internen Betreibermodule ohne externen CRM-/Zahlungsdienstleister ehrlich ab (inkl. SEPA-Grundcodes, Mahnstatus-Entwurf, `TESTRECHNUNG`, Aktionspaket ohne Verdrängung eines Inklusivplatzes (Enterprise/Corporate), interne Ablaufhinweise ohne externen E-Mail-Versand).
- **Kundengenehmigter Einrichtungszugriff (max. 4 h):** `agb.md` § 7 Abs. 8, `auftragsverarbeitung.md` § 3 / Anlage 1 Nr. 2, `datenschutz.md` § 8, `verarbeitungsverzeichnis.md` B1, `einzelvertrag.md`, `tom-register.md` T-25.
- **Darstellungseinstellungen:** `datenschutz.md` § 5 um Glasintensität (`centric.glas`) und Seitenleistenzustand ergänzt (`docs/legal/ENDGERAETE-SPEICHER.md` ohne Drift).
- **Freigabeschalter unverändert:** `FREIGEGEBENER_STAND` bleibt `null`, `LOESCHWIRKUNG_FREIGEGEBEN` bleibt `false`, alle Texte bleiben `Status: ENTWURF`.

## Revision R3.2 (2026-12-11): Betreiberentscheidung REGEL-1 B und A1-G B

- *(historisch, abgelöst durch R3.6 vom 30.12.2026 — Einzelunternehmen, keine UG):* Alle fünf angezeigten Texte bleiben; Gründungsstand Variante B (ehemalige UG-Planung).
- `[ZU_KLAEREN`-Marken nur noch für Angaben des Betreibers (Kennungen B-nn, siehe `PLATZHALTER.md`); technische Aussagen als Quelltext-Aussage oder „nicht belegt“ formuliert; Rechtsfragen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`; Kundenfelder als `[vom Kunden auszufüllen: …]`.
- Begleitdateien (`einzelvertrag.md`, `tom-register.md`, `loeschkonzept.md`) an R3.1 angeglichen: restic liegt auf dem Produktionsserver, nicht außer Haus; Schalterstand 10.12.2026; Entwurfskennzeichnung.
- Aufbewahrungsfristen nach § 147 AO und § 257 HGB am 2026-12-11 abgerufen (`rechtsquellen.md`).
- Der Text darf mit gesetzten Marken nicht als veröffentlichungsreif gelten; die Sperren in `src/rechtstexte.jsx` und den Prüfungen bleiben unverändert.

## Revision R3 (2026-12-09): Betreiberangaben übernommen

- *(historisch, abgelöst durch R3.6 vom 30.12.2026 — Einzelunternehmen, keine UG):* Anbieter: natürliche Person (damalige Planung einer UG), keine Registereintragung, keine USt-IdNr.
- IONOS-Vertrag zur Auftragsverarbeitung (V1.4, 10/2026) vom 09.12.2026 mit Unterauftragnehmern nach Anhang 2 (V4.6) in AVV Anlage 2, VVT und Datenschutzerklärung; Serverstandort Spanien; Backup-Speicherregion nicht bestätigt; keine Zusage vollständiger Wiederherstellbarkeit.
- Mailweg: SMTP über IONOS laut Betriebsunterlagen eingerichtet; Resend nur konfigurierbar, nicht eingesetzt.
- Zustand: nur synthetische Demo- und Testdaten, kein Kundenvertrag; keine Analyse-, Zahlungs-, CRM- oder Newsletterdienste.
- Entwicklungswerkzeuge Claude Code und Google Antigravity getrennt von produktiven Auftragsverarbeitern; offener Punkt zu lesenden Entwicklungszugriffen auf die Produktion.
- Neu: `einzelvertrag.md`; VVT Teil A als eigenes Verzeichnis vervollständigt; TOM-Register T-23/T-24.

## Revision R2: wesentliche Änderungen gegenüber dem Altbestand

- Impressum: EU-ODR-Link und -Abschnitt entfernt (Plattform seit 20.07.2025 eingestellt).
- AGB: Arbeitszeiterfassung gestützt auf § 3 Abs. 2 Nr. 1 ArbSchG und BAG 1 ABR 22/21 statt nur § 16 Abs. 2 ArbZG; Arbeitgeberverantwortung klargestellt; widersprüchliche Verfügbarkeitsklausel entfernt; Haftung (Zwölffach-Deckel, § 536a-Ausschluss, Datenverlust) und Zustimmungsfiktion als „AGB-rechtlich zu prüfen“ markiert.
- AVV: Auditrecht mit Anlass- und Dringlichkeitsausnahme; Meldefrist 24 Stunden nur als Ziel; Aussagen zum zweiten Faktor mit tatsächlichem Stand (Betreiber verpflichtend, Kundenrollen keiner); Zertifizierungs- und Standortaussagen auf Belege zurückgeführt.
- Datenschutz und VVT: Rechtsgrundlagen je Prozess; „IP nur als Hash“ auf das Anwendungsprotokoll begrenzt; Löschlauf-Standard `vorschau` benannt; Sitzungs-Cookie ergänzt.
- Pauschale 24-Monats-Frist und weitere Altfristen als Produktvoreinstellung, nicht als Rechtsfrist, gekennzeichnet.
- Rolle „kunde“ nicht mehr als vergebbar beschrieben; Demo als Merkmal `demo: true`; Auftraggeber im Wachbuch extern.

## Vorbehalte vor jeder Veröffentlichung

1. Alle `[ZU_KLAEREN`-Platzhalter beseitigen oder belegen.
2. Texte gegen den tatsächlichen Produktivstand prüfen, nicht gegen den Quelltext allein.
3. Persönliche Betreiber-Abschlussprüfung (ohne externe Beauftragung), besonders AGB, AVV, Arbeitnehmerdatenschutz, KI.
4. Die Anwendung zeigt die in `src/rechtstexte-anzeige.js` freigegebenen Dateien an (derzeit Impressum und Datenschutz); der Warnhinweis erkennt `[BEISPIEL-`, `[ZU_KLAEREN`, `[OFFEN:` und den Entwurfsstatus (siehe `PLATZHALTER.md`).
5. Öffentliche Website-Texte (`website/build.py`) werden nur mit Auslieferungsfreigabe angepasst; die nötigen Stellen nennt `docs/legal/DATENFLUSSBERICHT.md` (Abgleich 09.12.2026).
