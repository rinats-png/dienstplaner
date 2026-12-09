# Einzelvertrag (Bestellformular) mit Anlage S — Service- und Supportbeschreibung

**Status: ENTWURF — nicht veröffentlichen und nicht unterzeichnen.** Revision R3 (neu), Stand 2026-12-09. KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe. Der Entwurf ergänzt die AGB (`agb.md` § 1 Abs. 3, § 3 Abs. 2) nur so weit, wie diese einen Einzelvertrag voraussetzen. Preise, Laufzeiten und Konditionen werden nicht erfunden; sie stehen als `[ZU_KLAEREN: …]`. Die Website kündigt an, dass Konditionen im Einzelvertrag vereinbart werden.

## Teil 1 — Bestellformular

**Anbieter:** CENTRIC UG (haftungsbeschränkt) in Gründung, Berliner Straße 49, 64839 Münster, vertreten durch Rinat Schmidt. [ZU_KLAEREN: Vertragspartner vor der Handelsregistereintragung rechtlich klären (§ 11 GmbHG, `impressum.md`); keine Registereintragung, keine Umsatzsteuer-Identifikationsnummer.]

**Kunde:** [ZU_KLAEREN: Firma, Rechtsform, Anschrift, vertretungsberechtigte Person; Bestätigung der Unternehmereigenschaft nach § 14 BGB (AGB § 1 Abs. 2)]

| Punkt | Vereinbarung |
|---|---|
| Vertragsbeginn | [ZU_KLAEREN] |
| Gebuchter Tarif und Standorte | [ZU_KLAEREN: Tarif, Zahl der Standorte; Preisblatt (AGB § 4)] |
| Branchenpakete und Module | [ZU_KLAEREN: nur Module, deren Fachabnahme vorliegt (AVV Anlage 3)] |
| Entgelt und Zahlungsziel | [ZU_KLAEREN: Preisblatt, Zahlungsziel (AGB § 4)] |
| Laufzeit und Kündigung | [ZU_KLAEREN: AGB § 5 Abs. 2] |
| Ansprechperson des Kunden (AGB § 7 Abs. 1) | [ZU_KLAEREN] |
| Meldeweg für Sicherheitsvorfälle (AGB § 7 Abs. 6, AVV § 9) | [ZU_KLAEREN] |
| Übernahme eines Testbetriebs | ja / nein |

**Vertragsbestandteile in dieser Rangfolge:** 1. dieses Bestellformular und Individualvereinbarungen; 2. der Vertrag zur Auftragsverarbeitung (`auftragsverarbeitung.md`) für alle Fragen der Auftragsverarbeitung; 3. die Leistungsbeschreibung des Tarifs; 4. Anlage S; 5. die AGB (`agb.md`). [ZU_KLAEREN: Rangfolge rechtlich prüfen, insbesondere Vorrang des AVV.]

**Voraussetzung vor echten Beschäftigtendaten:** Der Vertrag zur Auftragsverarbeitung ist geschlossen (AGB § 9 Abs. 3). Bis dahin nur synthetische Daten.

Ort, Datum, Unterschriften: [ZU_KLAEREN: Form des Vertragsschlusses (Textform, elektronisch)]

## Anlage S — Service- und Supportbeschreibung (Entwurf, keine Verfügbarkeitszusage)

Diese Anlage beschreibt nur, was im Betrieb belegt ist. Sie enthält bewusst keine Verfügbarkeitsquote: Nach der Betreiberentscheidung vom 07.11.2026 wird vorläufig keine Verfügbarkeit vertraglich garantiert (AGB § 6 Abs. 1).

| Bereich | Beschreibung (Ist) | Offen |
|---|---|---|
| Verfügbarkeit | Es wird keine bestimmte Verfügbarkeit zugesagt. Der Dienst läuft auf einem einzelnen virtuellen Server der IONOS SE in Spanien (EU); einen Ausweichstandort gibt es nicht. | [ZU_KLAEREN: ob und wann eine Zusage mit Messpunkt, Messperiode, Ausnahmen und Rechtsfolgen vereinbart wird] |
| Störungsmeldung | per E-Mail an info@centric-dienstplanung.de oder Telefon (Impressum) | [ZU_KLAEREN: Erreichbarkeitszeiten, Reaktionsziele; nur zusagen, wenn eine Vertretung und Rufbereitschaft belegt sind] |
| Wartung | Neue Fassungen werden als geprüftes Image mit Rückweg eingespielt; Wartungen werden angekündigt, soweit kein dringender Sicherheitsanlass besteht (AGB § 6 Abs. 2). | [ZU_KLAEREN: Wartungsfenster, Ankündigungsfrist] |
| Sicherung | In-App-Sicherungen vor kritischen Vorgängen; tägliche verschlüsselte Sicherung außer Haus (restic) mit monatlicher Wiederherstellungsprobe; zusätzlich IONOS Cloud Backup (Acronis). Vollständige Wiederherstellbarkeit ist nicht nachgewiesen und wird nicht zugesagt. | [ZU_KLAEREN: RPO und RTO; aktuelle externe Wiederherstellungsprobe; Speicherregion der Acronis-Sicherung] |
| Datenausgabe | Vollausgabe des Betriebsbestands (JSON) und Datenmitnahme (CSV) jederzeit durch die Leitung (AGB § 11) | – |
| Überwachung | interne Gesundheitsprüfung der Anwendung; ein externer Alarmdienst ist im Quelltext vorgesehen, aber nicht belegt eingerichtet | [ZU_KLAEREN] |
| Rechtsfolgen bei Störungen | keine Gutschriften oder Vertragsstrafen vereinbart; gesetzliche Rechte bleiben unberührt | [ZU_KLAEREN: AGB-rechtliche Prüfung zusammen mit AGB § 6 und § 8] |
