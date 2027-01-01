# DSFA-Screening nach Art. 35 DSGVO

**Status: ENTWURF — nicht veröffentlichen.** Revision R3.9, Stand 01.01.2027 (R3: 2026-12-28, R2: 2026-11-07). Keine Rechtsberatung, kein Kanzleigutachten (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €). Dies ist eine vorläufige Schwellenprüfung, keine abgeschlossene Datenschutz-Folgenabschätzung. Verantwortlich für die DSFA ist der Kunde (Arbeitgeber) für seinen konkreten Einsatz, soweit Art. 35 DSGVO greift; der Anbieter unterstützt (AVV § 8). Die maßgeblichen Positiv- und Muss-Listen der zuständigen Aufsichtsbehörde und die Leitlinien des EDSA sind für jeden Einsatz einzeln heranzuziehen und wurden in diesem Lauf **nicht** abgerufen. [ZU_KLAEREN: Listen der zuständigen Aufsicht je Pilotkunde] `[OFFEN: einsatzbezogene DSFA-Freigabe und Aufsichtslisten je Kundenbetrieb]`

## Ergebnis

Eine DSFA-Pflicht lässt sich für CENTRIC weder pauschal feststellen noch pauschal ausschließen. Deutliche Anhaltspunkte für ein hohes Risiko bestehen bei: Standortprüfung beim Stempeln in Verbindung mit Zeit- und Abwesenheitsdaten; Gesundheits- und Schutzangaben (Art. 9); Wachbuch und Objektberichten mit Drittpersonendaten; KI-gestützter Planung oder Bewertung von Beschäftigten (derzeit nicht aktiv). Reine Dienstplanung ohne diese Zusätze ist gesondert zu bewerten.

## Verarbeitungskombinationen

| Verarbeitung | Risikoauslöser | Risiko ohne Kontrollen | Vorgesehene oder vorhandene Maßnahme (Quelle) | Bewertung |
|---|---|---|---|---|
| Zeiterfassung mit Stempelereignissen | systematische Erfassung des Beschäftigtenverhaltens | Leistungs- und Verhaltensprofile | Rollen, Zweckbindung, Betriebsrat sieht keine Einzelereignisse (Quelltext) | offen |
| Standortprüfung beim Stempeln | räumliche Verhaltenskontrolle | Kenntnis von Abweichungen und Genauigkeit | per Voreinstellung aus, nur Ergebnis statt Rohkoordinate laut Quelltext, nie Voraussetzung der Buchung | hoch zu prüfen; Nachweis fehlt (TOM T-10) |
| Abwesenheitsgründe, Schutzangaben | Art. 9, Abhängigkeitsverhältnis | Stigmatisierung, Gesundheitsinferenz | kein Diagnosefeld, neutrale Kalenderwörter, kurze Frist für Freitext | hoch zu prüfen |
| Wachbuch, Objektberichte | Aussagen über Beschäftigte und Dritte | Drittdaten, Vorwürfe, unklare Fristen | Rechte nach Zugriffsstufe, Einträge unveränderlich, Aufbewahrung nicht festgelegt | hoch zu prüfen |
| KI-Planvorschläge | Erforderliche Klarnamen im dokumentierten Umfang, keine Krankheits- oder Gesundheitsdaten | Profilbildung, Rückschlüsse, Drittlandzugriff | Menschliche Entscheidung, Feldbegrenzung und Einzelfallbewertung. [OFFEN: Kundenweisung, Verwendungszweck, tatsächliche Empfänger, Länder, Rechtsgrundlage und technische Sperren belegen.] | Einzelfallbewertung vor Verwendung |
| Altplan-Dokumentenimport (`55-F7B` / `58` lokal vs. `55-F7A` maskiert, **E-26**) | Dateien mit möglichen Art.-9-/Klarnamendaten | Datenabfluss | „Lokale Vorschau und geprüfte Übernahme. Keine externe Übermittlung der Quelldokumente. Unterlagen mit Gesundheits- oder anderen ausgeschlossenen Angaben sind nicht zugelassen.“ `55-F7B` (Dokument-Pipeline) und `58` (Schwärzung) bleiben **strikt lokal ohne externe KI** (Originale sofort bzw. max. 7 Tage); nur maskierte Köpfe/Beispiele für `55-F7A`. Freigabe für echte Dokumente erst nach Auflagen **O-1 bis O-6** (Kundenweisung, Host-Speicherschutz, geprüfte und aktuelle Signaturquelle, interne Betreiberprüfung/Kunden-AVV/Erforderlichkeit/Mitbestimmung/DSFA je Einsatz, G3-Freigabe `CENTRIC_DOK_DSFA_FREIGABE`, Betriebsnachweis der Löschung); **bis dahin manuelle Erfassung**. **Lokale OCR und Gemini haben getrennte Freigaben** (`docs/datenschutz/WP-E26-DSFA-ALTPLAN-LOKAL.md`). | `[OFFEN: E-26 Auflagen O-1 bis O-6 vor Echtdokumenten]` / vor Live-Schaltung von `55-F7A` getrennt prüfen |
| Mandantentrennung | viele Unternehmen mit Personaldaten | Vertraulichkeitsverlust | serverseitiges Rollenmodell, Tests (TOM T-07) | offen |

## Screeningfragen je Einsatz

1. Werden Beschäftigte systematisch beobachtet, bewertet oder eingeteilt? Zweck, Notwendigkeit, Intensität?
2. Werden Gesundheitsdaten, Behinderung, Schwangerschaft oder krankheitsbezogene Freitexte erfasst? Welche minimalen Angaben genügen?
3. Entstehen durch räumliche Daten oder Datenverknüpfung Bewegungs- oder Leistungsprofile?
4. Werden Beschäftigte algorithmisch bewertet, priorisiert oder benachteiligt?
5. Wie viele Betroffene, Standorte und Gruppen sind erfasst (Umfang)?
6. Gibt es Rechtsgrundlage, Betriebs- oder Dienstvereinbarung und wirksame Information?
7. Welche Schutzmaßnahmen sind durch Tests belegt (Zugriff, Löschung, Pseudonymisierung, Verschlüsselung, menschliche Kontrolle)?
8. Welche Dritten haben Zugriff auf Inhalte und Metadaten, auch über Support, Fehlerprotokolle und Telemetrie?

## Struktur einer DSFA (Art. 35 Abs. 7)

A. Beschreibung der Verarbeitung und Zwecke. B. Notwendigkeit und Verhältnismäßigkeit, mildere Mittel (ohne Standort, ohne Freitext, ohne KI). C. Risiken für Rechte und Freiheiten nach Eintrittswahrscheinlichkeit und Schwere. D. Abhilfemaßnahmen, Restrisiko, Entscheidung, ggf. vorherige Konsultation der Aufsicht (Art. 36). E. Beteiligung von Datenschutzbeauftragten, Arbeitnehmervertretung und Information der Beschäftigten. F. Neubewertung bei Anbieterwechsel, KI-Aktivierung, neuem Modul.

Hinweis zur Korrektur: Ein früherer Entwurf des Verarbeitungsverzeichnisses behauptete, die Aufsichtsbehörden-Liste zu Art. 35 Abs. 4 führe „Verarbeitung von Beschäftigtendaten zur Verhaltens- oder Leistungskontrolle“ ausdrücklich auf. Diese Behauptung ist nicht belegt und wurde nicht übernommen.

Quellen: Art. 35 und 36 DSGVO, Leitlinien des EDSA, Listen der Aufsichtsbehörden — nicht gegengeprüft (`rechtsquellen.md`).
