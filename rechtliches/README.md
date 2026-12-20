# Rechtstexte CENTRIC — Index

**Status: ENTWURF — nicht veröffentlichen.** Revision R3.3, Stand 2026-12-19 (R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). Alle Dateien sind KI-gestützt vorbereitete Arbeitsentwürfe ohne anwaltliche Prüfung: keine Rechtsberatung, kein Kanzleigutachten, keine Rechtsfreigabe, keine Aussage über DSGVO-Konformität oder Sicherheit des Produkts. Offene Tatsachen stehen als `[ZU_KLAEREN: …]`; sie dürfen nicht erraten werden. Seit R3.2 kennzeichnet die Marke nur noch Angaben, die der Betreiber liefern oder entscheiden muss (Kennungen B-nn in `PLATZHALTER.md`); offene Rechtsfragen stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Fehlende Werte der opt-in Preisversion `2026-12-19` stehen als `TODO_BETREIBERAUFTRAG_2026_12_19`.

Der Ordner `docs/legal/` enthält Prüf- und Abgleichsunterlagen (u. a. `DATENFLUSSBERICHT.md` mit dem Abgleich vom 09.12.2026).

## Dateien

| Datei | Inhalt | In der Anwendung ausgespielt | Revision |
|---|---|---|---|
| `impressum.md` | Anbieterkennzeichnung, ohne ODR-Link | ja | R3 |
| `datenschutz.md` | Datenschutzerklärung, Rechtsgrundlagen je Prozess | ja | R3 |
| `agb.md` | AGB für Unternehmer; Haftung und Änderungsklausel als „zu prüfen“ | ja | R3 |
| `auftragsverarbeitung.md` | AVV mit Anlagen 1 (TOM), 2 (Unterauftragnehmer), 3 (Module) | ja | R3 |
| `verarbeitungsverzeichnis.md` | Art. 30 Abs. 1 (eigenes Verzeichnis) und Abs. 2, Kundenmuster | ja | R3 |
| `einzelvertrag.md` | Bestellformular und Anlage S (Service, Support, keine Verfügbarkeitszusage) | nein | R3 (neu) |
| `PLATZHALTER.md` | offene Betreiberangaben O-01 bis O-18, Stand 09.12.2026, Umgebungsvariablen | nein | R3 |
| `tom-register.md` | Maßnahmen: Ist, Soll, Nachweis | nein | R3 |
| `loeschkonzept.md` | Aufbewahrung und Löschung, Matrix als Vorschlag | nein | R3 |
| `dsfa-screening.md` | Schwellenprüfung nach Art. 35 | nein | R1 (neu) |
| `ki-verordnung-intelligence.md` | KI-Einordnung, Freigabestufen | nein | R1 (neu) |
| `branchen-arbeitszeitrecht.md` | Arbeitszeit- und Branchenmatrix, Fachtests | nein | R1 (neu) |
| `data-act-wechsel-export.md` | Exportfunktionen, Lücken | nein | R1 (neu) |
| `rechtsquellen.md` | Normen, Fundstellen, Prüfstatus | nein | R3 (Ergänzung GmbHG) |

## Revision R3.3 (2026-12-19): Abgleich P1–P4 (W62–W64)

- **Tarifstruktur (opt-in `2026-12-19`) & Tarifwechsel-Motor:** `agb.md` § 4, `einzelvertrag.md`, `PLATZHALTER.md` unterscheiden die freigegebene Preisversion `2026-12-11` (Bestandsschutz, keine Rückwirkung) und die neue opt-in Preisversion `2026-12-19` (Basis 79 € / 100 aktive MA, Enterprise 379 € / 500 aktive MA / 2 Inklusivpakete); nicht abgelesene Werte (Business/Pro, Aufpreise, Jahresrabatt-%) stehen ausdrücklich als `TODO_BETREIBERAUFTRAG_2026_12_19`.
- **Großkundenverwaltung, Rabatte/Aktionen/KI-Guthaben, Zahlungsstatus/Rücklastschrift-Entwurf:** `agb.md` § 4, `datenschutz.md` § 7, `verarbeitungsverzeichnis.md` A5/A6, `einzelvertrag.md` bilden die internen Betreibermodule ohne externen CRM-/Zahlungsdienstleister ehrlich ab (inkl. SEPA-Grundcodes, Mahnstatus-Entwurf, `TESTRECHNUNG`, Aktionspaket ohne Verdrängung eines Enterprise-Inklusivplatzes, interne Ablaufhinweise ohne externen E-Mail-Versand).
- **Kundengenehmigter Einrichtungszugriff (max. 4 h):** `agb.md` § 7 Abs. 8, `auftragsverarbeitung.md` § 3 / Anlage 1 Nr. 2, `datenschutz.md` § 8, `verarbeitungsverzeichnis.md` B1, `einzelvertrag.md`, `tom-register.md` T-25.
- **Darstellungseinstellungen:** `datenschutz.md` § 5 um Glasintensität (`centric.glas`) und Seitenleistenzustand ergänzt (`docs/legal/ENDGERAETE-SPEICHER.md` ohne Drift).
- **Freigabeschalter unverändert:** `FREIGEGEBENER_STAND` bleibt `null`, `LOESCHWIRKUNG_FREIGEGEBEN` bleibt `false`, alle Texte bleiben `Status: ENTWURF`.

## Revision R3.2 (2026-12-11): Betreiberentscheidung REGEL-1 B und A1-G B

- Alle fünf angezeigten Texte bleiben; Gründungsstand Variante B: Anbieter ist die natürliche Person, die Gründung der CENTRIC UG (haftungsbeschränkt) ist in Vorbereitung, die Gesellschaft besteht noch nicht (Impressum, Datenschutz, AGB, AVV, VVT, Einzelvertrag, Website-Quelle).
- `[ZU_KLAEREN`-Marken nur noch für Angaben des Betreibers (Kennungen B-nn, siehe `PLATZHALTER.md`); technische Aussagen als Quelltext-Aussage oder „nicht belegt“ formuliert; Rechtsfragen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`; Kundenfelder als `[vom Kunden auszufüllen: …]`.
- Begleitdateien (`einzelvertrag.md`, `tom-register.md`, `loeschkonzept.md`) an R3.1 angeglichen: restic liegt auf dem Produktionsserver, nicht außer Haus; Schalterstand 10.12.2026; Entwurfskennzeichnung.
- Aufbewahrungsfristen nach § 147 AO und § 257 HGB am 2026-12-11 abgerufen (`rechtsquellen.md`).
- Der Text darf mit gesetzten Marken nicht als veröffentlichungsreif gelten; die Sperren in `src/rechtstexte.jsx` und den Prüfungen bleiben unverändert.

## Revision R3 (2026-12-09): Betreiberangaben übernommen

- Anbieter: natürliche Person (Gründung der CENTRIC UG (haftungsbeschränkt) in Vorbereitung), keine Registereintragung, keine USt-IdNr.; Übergang auf die Gesellschaft gekennzeichnet.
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
3. Anwaltliche Prüfung, besonders AGB, AVV, Arbeitnehmerdatenschutz, KI.
4. Die Anwendung zeigt die fünf ausgespielten Dateien an; der Warnhinweis erkennt `[BEISPIEL-`, `[ZU_KLAEREN` und den Entwurfsstatus (siehe `PLATZHALTER.md`).
5. Öffentliche Website-Texte (`website/build.py`) werden nur mit Auslieferungsfreigabe angepasst; die nötigen Stellen nennt `docs/legal/DATENFLUSSBERICHT.md` (Abgleich 09.12.2026).
