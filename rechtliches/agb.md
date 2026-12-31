# Allgemeine Geschäftsbedingungen

**Status: ENTWURF — interner Entwurf, derzeit nicht in der Anwendung angezeigt (`src/rechtstexte-anzeige.js`). Eine vertragliche Einbeziehung hat nicht stattgefunden.** Funktion: Vertragsentwurf. Er wird Kunden nicht als verbindliche Vertragsgrundlage angeboten und nicht in Verträge einbezogen. Revision R3.8, Stand 2026-12-31 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe. Vor Verwendung ist eine persönliche Betreiber-Abschlussprüfung (§§ 305 ff. BGB, Unternehmerverkehr; keine externe Beauftragung, Budget für freiwillige externe Prüfungen dauerhaft 0,00 €) erforderlich. Mit „AGB-rechtlich zu prüfen“ gekennzeichnete Klauseln sind ausdrücklich nicht als wirksam anzusehen. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben und Vertragsparameter, die der Betreiber liefern oder entscheiden muss; solange eine solche Marke steht, ist der Text nicht veröffentlichungsreif. Die aktuellen Entwurfs-Preiswerte der Preisversion `2026-12-24` (BE-02 auf Basis PREISARCHITEKTUR 2027) sind in `server/lib/preise.mjs` hinterlegt (persönliche Betreiber-Abschlussprüfung und kommerzielle Freigabe stehen aus; Bestandsschutz für `2026-12-21`, `2026-12-19` und `2026-12-11`). Offene Rechtsfragen für die persönliche Betreiber-Abschlussprüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Die Paragrafenzählung entspricht dem Altbestand, weil der Quelltext (`server/lib/paketstand.mjs`) auf § 4 Abs. 4 verweist.

## § 1 Geltungsbereich und Vertragspartner

(1) Diese Bedingungen gelten für die Überlassung der Software CENTRIC zur Nutzung über das Internet (Software as a Service) durch

    CENTRIC Dienstplanung — Rinat Schmidt (Einzelunternehmen)
    Berliner Straße 49, 64839 Münster, Deutschland

Vertragspartner ist Rinat Schmidt als Einzelunternehmer (natürliche Person); er handelt im eigenen Namen unter der Geschäftsbezeichnung „CENTRIC Dienstplanung“. Ein Wechsel des Vertragspartners bedarf nach den allgemeinen Regeln der Zustimmung des Kunden.

— nachfolgend „Anbieter“ — an den Kunden.

(2) Das Angebot richtet sich ausschließlich an Unternehmer im Sinne des § 14 BGB, juristische Personen des öffentlichen Rechts und öffentlich-rechtliche Sondervermögen. Verbraucher sind keine Kunden. Der Kunde bestätigt seine Unternehmereigenschaft im Bestellformular (`einzelvertrag.md`); ohne diese Bestätigung kommt kein Vertrag zustande.

(3) Abweichende Bedingungen des Kunden werden nicht Vertragsbestandteil, auch wenn ihnen nicht ausdrücklich widersprochen wird. Individualvereinbarungen und das gebuchte Leistungsblatt gehen diesen Bedingungen vor. Der Einzelvertrag wird über ein Bestellformular geschlossen (Entwurf `einzelvertrag.md`); Service- und Supportbeschreibung siehe dort, Anlage S.

## § 2 Gegenstand des Vertrags

(1) Der Anbieter stellt dem Kunden CENTRIC über das Internet zur Nutzung bereit: Planung von Schichtdiensten, Verwaltung von Abwesenheiten und Qualifikationen, Zeiterfassung und Auswertung von Arbeitszeiten sowie ausdrücklich gebuchte Branchenmodule.

(2) Der Leistungsumfang ergibt sich aus der bei Vertragsschluss gültigen Leistungsbeschreibung des gebuchten Tarifs. Änderungen richten sich nach § 10.

(3) Die Software wird nicht überlassen, sondern zugänglich gemacht. Ein Anspruch auf Herausgabe des Quellcodes besteht nicht.

(4) **Keine Rechtsberatung, Verantwortung des Kunden.** CENTRIC enthält Prüfungen, die auf arbeitszeit-, jugendarbeitsschutz-, mutterschutz- und schwerbehindertenrechtliche Vorschriften Bezug nehmen. Sie sind Hinweise und ersetzen weder eine rechtliche noch eine betriebsärztliche Beurteilung. Die rechtliche und organisatorische Verantwortung für Beschäftigungsverhältnisse, Dienstplanung und Einhaltung des Arbeitszeitrechts liegt beim Kunden als Arbeitgeber; ein fehlender Befund der Software ist keine Gewähr für rechtmäßige Dienstpläne. Tarifverträge, Betriebsvereinbarungen und behördliche Bewilligungen kennt die Software nur, soweit der Kunde sie hinterlegt. Der Anbieter schuldet die vertragsgemäße Funktion der ausdrücklich zugesagten Prüfungen; eine darüber hinausgehende Haftung richtet sich nach § 8.

(5) **KI-Funktionen.** Eine KI-gestützte Funktion ist nur Vertragsbestandteil, wenn sie aktiviert, vom Anbieter freigegeben und in der Leistungsbeschreibung aufgeführt ist. Vorschläge werden als solche gekennzeichnet und ersetzen keine menschliche Entscheidung (keine allein automatisierte Entscheidung nach Art. 22 DSGVO, BE-10B Variante A). Nach dem aktuellen Quelltext ist die **Google Gemini Developer API (`gemini_generate`, Paid Tier 1; laut Ländertabelle DE: Google Cloud EMEA Limited, ältere Entwurfsverweise nennen auch Google Ireland Limited / Google LLC)** vorbereitet, aber noch **nicht live** angebunden (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_AVV_DATUM` nicht befüllt; internes `apiBudget` gemäß BE-02 `2026-12-24`: `8 / 20 / 35 €` bzw. `+4 €` je `500`-Credits-Zusatzpaket — reine interne Kostenobergrenze, keine Kundenleistung; `55-F7B` und `58` bleiben dauerhaft lokal ohne externe KI). Für eine künftige Freischaltung gelten nach Betreiberentscheidung vom 28.12.2026 (Vertragsabgleich 30.12.2026): **keine EU-Datenresidenz-Garantie** (global, inkl. USA), **kein Zero Data Retention (ZDR)** und **keine pauschale 7-Tage-Löschzusage** für Googles Missbrauchsüberwachung (**bis zu 55 Tage**, ausschließlich zur Durchsetzung der Prohibited Use Policy); optionales AI-Studio-Projektlogging (`GenerateContent`, `Interactions`) **AUS** (`30.12.2026` bestätigt; bei Aktivierung 7/14/28/55 Tage wählbar); **kein Modelltraining auf Paid Services**; strikte HMAC-Alias-Pseudonymisierung ohne Gesundheits-, Diagnose-, Patienten- oder Bankdaten; eigene CENTRIC-Fristen (insb. F7B max. 7 Tage) bleiben unberührt; Transfergrundlage Google Processor DPA v10 (`07.05.2026`) samt Diensteliste (`27.04.2026`), EU-U.S. DPF, EU-SCCs und noch abzuschließendes TIA (offene DPA-§-11.2-Unterauftragsverarbeiter-Zuordnung vor Aktivierung zu klären). Vor Aktivierung erfolgt eine schriftliche Vorab-Kundeninformation; für den Hilfe-Assistenten gilt BE-10A (`mitarbeiter` und reine `kunde`-Konten erhalten nur deterministische Nicht-KI-Suche, KI F9 nur `leitung` und `planer`; **BE-10A umgesetzt**, im Zweig integriert). Eine frühere Zusage einer Löschung binnen sieben Tagen für Klarnamen ist mit der dokumentierten 55-tägigen Missbrauchsüberwachung unvereinbar und wird nicht gegeben; ein produktiver Transfer identifizierbarer Beschäftigtendaten ist mit dem aktuellen Nachweisstand nicht freigabefähig. Für den beschränkten Umfang gilt: „An Gemini werden ausschließlich synthetische oder wirksam anonymisierte Inhalte übermittelt. Beschäftigtenkennungen, Rückschlüsse auf Gesundheitsdaten und personenbezogene Freitexte sind vom Transfer ausgeschlossen. Planungsvorschläge sind durch berechtigte Personen zu prüfen.“ `[OFFEN: Google-AVV-Annahmedatum, dienstspezifische §-11.2-Unterauftragnehmerliste und EWR-only-Nachweis]`. Siehe `ki-verordnung-intelligence.md`.

## § 3 Vertragsschluss, Testphase und Pilotzugang

(1) **Regulärer Testzugang (30 Tage) vs. Pilotzugang (60 Tage).** Soweit angeboten, kann ein regulärer Neukunde einen Testzugang über **30 Tage** einrichten; dabei ist ausschließlich der gewählte Grundtarif unentgeltlich (zusätzliche Branchenpakete, Intelligence, zusätzliche Standorte, Planer oder Betriebsleiter, kostenpflichtiger Support und Dienstleistungen sind separat berechenbar). Für ausgewählte Pilotunternehmen gilt auf gesonderter Pilotvereinbarung eine kostenfreie **Pilotphase über 60 Tage**, in der der ausgewählte Grundtarif (einschließlich zusätzlicher Planer, Betriebsleitungen und Standorte gemäß `PILOT_TESTPHASE_FREI_ARTEN` in `server/lib/preise.mjs`), die ausgewählten Branchenpakete und das ausgewählte Intelligence-Paket einschließlich dessen regulären Kontingents unentgeltlich sind (keine unbegrenzte KI-Nutzung; Nachbuchungen und individuelle Dienstleistungen bleiben separat berechenbar). Beide Phasen gehen nicht automatisch in ein kostenpflichtiges Verhältnis über. Es besteht keine Wartefrist für reguläre Kunden gegenüber Pilotunternehmen.

(2) Ein kostenpflichtiger Vertrag kommt erst durch ausdrückliche Bestellung des Kunden und Bestätigung des Anbieters zustande. Die bei Abschluss gültige Fassung dieser Bedingungen wird dem Kunden speicherbar bereitgestellt.

(3) Während der Testphase besteht kein Anspruch auf Verfügbarkeit nach § 6. Echte Beschäftigtendaten sollen erst eingegeben werden, wenn ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO geschlossen ist.

(4) Daten aus abgelaufenen Testzugängen werden nach Ablauf einer Aufbewahrungsfrist gelöscht; der Quelltext sieht 90 Tage vor. In dieser Zeit kann der Kunde die Übernahme in einen kostenpflichtigen Vertrag verlangen. Eine Zusage zur Löschung nach dieser Frist wird nur gegeben, soweit der automatische Löschlauf belegt eingeschaltet ist; Kopien in Sicherungen bleiben nach dem Sicherungsplan bestehen (§ 11 Abs. 3).

## § 4 Preise und Zahlung

(1) Abgerechnet wird monatlich nach dem gebuchten Tarif (Basis, Business, Enterprise, Corporate oder Individual) und der bei Vertragsschluss geltenden Preisversion. Der Grundpreis des Tarifs umfasst die im Tarif enthaltenen Planer-Zugänge, Standorte sowie einen kostenlosen Betriebsleiter. Alle Preise verstehen sich netto zuzüglich gesetzlicher Umsatzsteuer (19 % für deutsche SaaS-Abonnements; B-04 entschieden am 31.12.2026: Regelbesteuerung ab steuerlichem Unternehmensbeginn, keine Kleinunternehmerregelung nach § 19 UStG, Vorsteuerabzug soweit zulässig). [ZU_KLAEREN: B-15 Preisblatt, Tarife und Abrechnungseinheit.] [OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; steuerliche Rechnungsangaben nach ELSTER-Erfassung]

(2) **Tarifstruktur und Preisversion `2026-12-24` (BE-02 auf Basis PREISARCHITEKTUR 2027, Entwurf; Bestandsschutz für Altversionen).** Die im Quelltext als aktuelle Preisversion hinterlegte, jedoch noch nicht rechtlich und kommerziell freigegebene Preisversion `2026-12-24` (Quelle: `server/lib/preise.mjs`, Online-Buchung deaktiviert) sieht vor: Basis **89 €** netto/Monat (bis 50 aktive Mitarbeitende, 1 Standort, 2 Planer, 1 kostenloser Betriebsleiter, 0 Inklusivpakete); Business **249 €** netto/Monat (bis 150 aktive Mitarbeitende, 2 Standorte, 3 Planer, 1 kostenloser Betriebsleiter, 0 Inklusivpakete); Enterprise **599 €** netto/Monat (bis 300 aktive Mitarbeitende, 4 Standorte, 6 Planer, 1 kostenloser Betriebsleiter, 2 frei wählbare Inklusivpakete); Corporate **999 €** netto/Monat (bis 500 aktive Mitarbeitende, 6 Standorte, 10 Planer, 1 kostenloser Betriebsleiter, 3 frei wählbare Inklusivpakete); Individual **ab 1.299 €** netto/Monat (ab 501 aktiven Mitarbeitenden oder bei Sonderanforderungen, Preis auf Anfrage). Die Mitarbeiter-Grenzen gelten kundenweit (kein Standort-Cap). Zusätzliche Planer-Zugänge kosten **29 €**, zusätzliche Standorte **49 €** und zusätzliche Betriebsleiter (ab dem zweiten) **39 €** netto/Monat. Branchenpakete liegen je nach Kategorie bei **49 € bis 249 €** netto/Monat (Enterprise und Corporate mit 99 € Anrechnung je Inklusivplatz für Specialized-Pakete; aktuell acht aktive Branchenpakete mit Zustand 5 (`49 €` bis `149 €` netto/Monat, gem. BE-02 `2026-12-24`) sowie 13 nach Marktstart zurückgestellte Pakete). Intelligence-Tarife gemäß BE-02 (noch kein freigegebener Live-Transport gemäß § 2 Abs. 5): Intelligence **19 €** (1.000 Credits), Intelligence Plus **39 €** (2.500 Credits), Intelligence Max **89 €** (5.000 Credits) netto/Monat; Zusatzpaket (`zusatz_500`, 500 Credits): **15 €** netto; einmalige Credit-Nachbuchungen (getrennt vom Monatspaket, nie automatisch): 1.000 Credits **25 €**, 2.500 Credits **49 €**, 5.000 Credits **89 €**, 10.000 Credits **159 €** netto. (Das im Quellcode geführte `apiBudget` ist ausschließlich eine interne Kalkulations- und Kostengrenze des Anbieters, kein Kundenpreis und kein Leistungsanspruch.) Support: Standard **0 €**, Premium **149 €**, Priority **349 €** (Priority derzeit nicht aktiv: `aktiv: false`). Es gilt ein Wachstumsschutz von **69 Überschreitungstagen** rollierend über 12 Monate je Tarif bei bis zu **10 % Toleranz** ohne rückwirkende Mitarbeitergebühren. Die historischen Preisversionen `2026-12-21` (PREISARCHITEKTUR 2027 mit Alt-Intelligence 19/49/99/199/ab 399 € und Nachbuchungen 15/25/49/89/159 €), `2026-12-19` (Basis 79 €, Business 199 €, Enterprise 379 € netto/Monat, Zusatz-Planer 25 €, 10 % Jahresrabatt) und `2026-12-11` (Basis 69 €, Business 159 €, Enterprise 299 € netto/Monat, 15 % Jahresrabatt) bleiben für unter ihnen geschlossene Verträge und historische Abrechnungen unverändert gültig (Bestandsschutz, keine Rückwirkung). Für **Großkunden** (ab 501 aktiven Mitarbeitenden oder ab 16 gezählten Planern; der erste Betriebsleiter ist zusätzlich kostenfrei und zählt nicht zur Großkundenschwelle) wird ein individuelles Angebot über die interne Großkundenverwaltung erstellt (keine öffentlichen Staffeln). [ZU_KLAEREN: B-15 finale kommerzielle Freigabe des Preisblatts.]

(3) Es gibt keine stille automatische Rückstufung, keine automatische Tarifumstellung und keine rückwirkende Berechnung bereits abgerechneter Zeiträume. Ein Tarifwechsel, zusätzliche Planer-Zugänge, zusätzliche Standorte, zusätzliche Betriebsleiter, Branchenpakete, Intelligence-Tarife, Zusatzcredits und eine Jahresvorauszahlung werden erst nach ausdrücklicher Zustimmung des Kunden kostenpflichtig; der neue Gesamtpreis wird vor der Bestätigung angezeigt. Ein Tarifwechsel wirkt frühestens ab dem Ersten des Folgemonats mit erneuter Stichtagsprüfung; der Tarifwechsel-Mechanismus im Quelltext (`server/funktionen/tarifwechsel.mjs`) unterstützt Vorschau, Vormerkung und Zurücknahme zum Stichtag, bei Rückgang unter eine Tarifgrenze erfolgt nur ein Hinweis.

(4) Branchenpakete werden je Betrieb berechnet, nicht je Standort und nicht je Beschäftigten, soweit sie nicht im Tarif enthalten sind (unter `2026-12-24` und Altversion `2026-12-21`: Enterprise mit 2 und Corporate mit 3 frei wählbaren Inklusivpaketen, für Specialized-Pakete Anrechnung bis 99 € je Inklusivplatz; unter Altversion `2026-12-19`: Enterprise mit 2 Inklusivpaketen); das Paket Klinik enthält das Paket Pflege ohne Doppelberechnung. Die Preise der Pakete stehen im Preisblatt (B-15).

(5) **Nachlässe, Aktionen und KI-Guthaben.** Unter der Preisversion `2026-12-24` (BE-02 auf Basis `2026-12-21`, Entwurf, `server/lib/preise.mjs`) gilt bei Jahresvorauszahlung (zwölf Monate im Voraus) ein Nachlass von **10 %** auf die rabattfähigen Bestandteile: Grundtarif, zusätzliche Planer-Zugänge, zusätzliche Betriebsleiter, zusätzliche Standorte, Branchenpakete, Add-ons und Support; für ausgewählte Pilotunternehmen sieht `server/lib/preise.mjs` nach einer kostenlosen **60-tägigen Pilotphase** (Grundtarif, ausgewählte Branchenpakete und ausgewähltes Intelligence-Paket inkl. regulärem Kontingent) einen Nachlass von **20 %** für zwölf Vertragsmonate vor. Für die historischen Preisversionen bleiben die jeweiligen Sätze unberührt (`2026-12-21`: 10 % Jahresrabatt; `2026-12-19`: 10 % Jahresrabatt; `2026-12-11`: 15 % Jahresrabatt, Bestandsschutz). Nicht rabattfähig sind Intelligence-Tarife, Zusatzcredits, Credit-Nachbuchungen, persönliche Einrichtung, Migration und individuelle Dienstleistungen. Nachlässe werden nicht kombiniert; es gilt der jeweils höhere. Nach Ablauf der zwölf Monate gilt der reguläre Monatspreis; eine erneute Jahresbindung entsteht nur durch ausdrückliche neue Bestellung. Daneben unterstützt der Quelltext (`server/funktionen/rabatte.mjs`) mandantenbezogene Sonderkonditionen: Prozentnachlass (0–100 % auf Grundtarif, Gesamtbetrag oder Paket), Freimonate — mehrere zulässige Prozentnachlässe werden im Quelltext sequenziell-multiplikativ in Ganzzahl-Cent angewendet (`prozentKaskadeCent`, keine Addition von Prozentpunkten); Freimonate unterstützen die beiden Varianten `preisreduzierung` und `laufzeitverlaengerung` (`FREIMONATE_VARIANTEN`) —, befristetes Aktionspaket (verdrängt niemals einen berechenbaren Inklusivplatz), befristete Erweiterung (Zusatz-Planer oder -Standorte) sowie KI-Guthaben (atomarer Verbrauch, nie unter null; ohne aktive Live-KI-Anbindung keine produktive Nutzung). Konditionen wirken nie negativ und nie rückwirkend. Ablaufhinweise (14, 7, 1 und 0 Tage vor Ende) erfolgen nur intern in der Anwendung, ohne externen E-Mail-Versand. [ZU_KLAEREN: B-17 Laufzeit, Kündigung und anteilige Abrechnung bei Jahresvorauszahlung.]

(6) Kommt ein Standort im laufenden Monat hinzu oder entfällt er, wird taggenau anteilig abgerechnet.

(7) Rechnungen sind innerhalb von **14 Tagen** ab Zugang ohne Abzug fällig (Betreiberbeschluss vom 11.12.2026, Nr. 63, `B-16`; abweichende Vereinbarungen im Einzelfall vorbehalten). Bei Verzug gelten die gesetzlichen Regelungen. Im Quelltext besteht eine interne Zahlungsstatus-Verwaltung (`server/funktionen/zahlungsstatus.mjs`, ohne externen Zahlungsdienstleister) mit den Zuständen `entwurf`, `offen`, `bezahlt`, `ueberfaellig`, `ruecklastschrift` und `storniert`. Rücklastschriften können mit SEPA-Grundcode (`AC01`, `AC04`, `AM04`, `MD01`, `sonstige`), Datum, Hinweis und einem Mahnstatus-Entwurf (`keine`, `hinweis_entwurf`, `mahnung_1_entwurf`, `mahnung_2_entwurf`, `geklaert`) erfasst werden. Vorschau-Belege aus der Anwendung tragen ein eindeutiges Banner **TESTRECHNUNG** und sind keine steuerlich verbindlichen Rechnungen; das Paket Klinik weist darin Pflege ohne Doppelberechnung mit 0,00 € aus.

(8) Nach Ablauf des Zahlungsziels gilt eine **14-tägige Kulanzfrist** (Betreiberbeschluss vom 11.12.2026, Nr. 63, `B-16`; ersetzt die frühere Schwelle „mehr als zwei Monatsbeträge“): Tag 0 Information, Tag 3 Erinnerung (ggf. erneuter zulässiger Zahlungsversuch), Tag 7 zweite Erinnerung mit Hinweis auf mögliche Funktionseinschränkungen, **Tag 14 Einschränkung auf Lese- und Exportzugriff** unter Wahrung der Verhältnismäßigkeit, sofern vertraglich und rechtlich zulässig. Der Bestand bleibt während der Einschränkung vollständig erhalten; Lese- und Datenexportzugriffe nach § 11 bleiben uneingeschränkt möglich. Die Behandlung etwaiger Rücklastschriftgebühren richtet sich nach den gesetzlichen und vertraglichen Vorgaben.

## § 5 Laufzeit und Kündigung

(1) Der Vertrag läuft auf unbestimmte Zeit, sofern nichts anderes vereinbart ist.

(2) [ZU_KLAEREN: B-17 Kündigungsfrist und Mindestlaufzeit; Altbestand: ein Monat zum Monatsende.] Entwurfsvorschlag (soweit mit dem konkret gewählten Tarif vereinbar): „Die Kündigung ist in Textform zum Ablauf der vereinbarten Mindestlaufzeit möglich, anschließend zum Ende des jeweiligen Vertragsmonats.“

(3) Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt.

(4) Kündigungen bedürfen der Textform; E-Mail genügt.

(5) Zwingende Wechsel- und Beendigungsrechte bleiben unberührt, insbesondere soweit Kapitel VI der Verordnung (EU) 2023/2854 (Data Act) auf diesen Dienst anwendbar ist.

## § 6 Verfügbarkeit, Wartung, Wiederherstellung

(1) Der Anbieter betreibt den Dienst nach dem Stand der Technik. Eine bestimmte Verfügbarkeit wird nicht garantiert; für das belegte Betriebsmodell wird keine pauschale SLA- oder 24-Stunden-Zusage aufgenommen. Der Kunde kann Störungen melden; der Anbieter bemüht sich in angemessener Weise um Behebung. Betreiberentscheidung 2026-11-07: vorläufig keine vertraglich garantierte Verfügbarkeit. [ZU_KLAEREN: B-22 Soll später eine Verfügbarkeitszusage (Messpunkt, Messperiode, Wartungsfenster, Ausnahmen, Rechtsfolgen) vereinbart werden? Ohne Entscheidung bleibt es bei keiner Zusage.] Die AGB-rechtliche Prüfung dieser Klausel (Transparenz, Angemessenheit, Verhältnis zu Haftung und Gewährleistung) steht aus.

(2) Bei Störungen informiert der Anbieter im Rahmen seines Störungsverfahrens. Wartungsarbeiten werden mit angemessener Vorlaufzeit angekündigt, soweit kein dringender Sicherheitsanlass vorliegt. Ein festes Wartungsfenster und eine feste Vorlaufzeit sind nicht vereinbart.

(3) **Hinweis zur Zeiterfassung.** Ist die Anwendung nicht erreichbar, können Beschäftigte unter Umständen nicht online stempeln; die Anwendung puffert Stempelereignisse auf dem Gerät, ohne dass dies eine Gewähr für Vollständigkeit ist. Der Kunde hat ein Ersatzverfahren vorzuhalten. Die Pflicht zur Erfassung der Arbeitszeit trifft den Kunden als Arbeitgeber, nicht den Anbieter. Sie folgt nach dem Beschluss des Bundesarbeitsgerichts vom 13.09.2022 (1 ABR 22/21) aus § 3 Abs. 2 Nr. 1 des Arbeitsschutzgesetzes (Pflicht, für eine geeignete Organisation zu sorgen und die erforderlichen Mittel bereitzustellen); § 16 Abs. 2 des Arbeitszeitgesetzes regelt daneben nur die Aufzeichnung der über die werktägliche Arbeitszeit hinausgehenden Arbeitszeit und das Verzeichnis nach § 7 Abs. 7 mit einer Aufbewahrung von mindestens zwei Jahren.

(4) Sicherung und Wiederherstellung sind nur im ausdrücklich zugesagten Umfang Vertragsinhalt. Der Anbieter sichert den Bestand nach seinem Sicherungsverfahren (Anlage 1 des AVV); eine vollständige Wiederherstellbarkeit ist derzeit nicht nachgewiesen und wird nicht zugesagt; ein Wiederherstellungsziel (RPO/RTO) ist nicht festgelegt und wird nicht zugesagt.

(5) Die Service- und Supportbeschreibung (Anlage S zu `einzelvertrag.md`) beschreibt Störungsmeldung, Wartung und Sicherung ohne Verfügbarkeitszusage.

## § 7 Pflichten des Kunden

(1) Der Kunde benennt eine verantwortliche Person, die Zugänge vergibt und entzieht.

(2) Zugangsdaten sind vertraulich zu behandeln. Der Kunde sperrt Zugänge ausscheidender Personen unverzüglich; die Anwendung stellt dafür eine Sperrfunktion bereit.

(3) Der Kunde ist für die Richtigkeit seiner Eingaben verantwortlich, insbesondere zu Arbeitszeitmodellen, Urlaubsansprüchen, Qualifikationen, Tarif- und Betriebsvereinbarungen und Schutzangaben. Falsche Angaben führen zu falschen Prüfergebnissen.

(4) **Mitbestimmung und Information.** Einführung und Anwendung von Zeiterfassung, Standortprüfung und anderen technischen Einrichtungen, die zur Verhaltens- oder Leistungsüberwachung geeignet sind, unterliegen der Mitbestimmung (§ 87 Abs. 1 Nr. 2, 3 und 6 BetrVG, entsprechende Personalvertretungsgesetze). Der Kunde ist für Beteiligung der Arbeitnehmervertretung und für die Information der Beschäftigten (Art. 13 DSGVO) verantwortlich.

(5) Der Kunde nutzt die Software nicht zur Überwachung über den zur Dienstplanung erforderlichen Umfang hinaus.

(6) Meldungen über Sicherheitsvorfälle erfolgen an [ZU_KLAEREN: B-11 erreichbarer Meldeweg]. Keine pauschale 24-Stunden-Zusage, solange Rufbereitschaft, Vertretung und Übung nicht belegt sind.

(7) Der Kunde stellt den Anbieter von Ansprüchen Dritter frei, die auf einer vertragswidrigen Nutzung beruhen. **AGB-rechtlich zu prüfen.**

(8) **Kundengenehmigter Einrichtungszugriff.** Zur Unterstützung bei der Ersteinrichtung kann der Anbieter einen zeitlich begrenzten Einrichtungszugriff beantragen (`server/funktionen/einrichtungszugriff.mjs`). Ein Zugriff entsteht erst nach ausdrücklicher Genehmigung durch die berechtigte Person des Kunden (Leitung) und ist serverseitig hart auf höchstens **4 Stunden** ab Genehmigung befristet. Der Anbieter darf darin lediglich Entwurfsdaten (Personal- und Schichtplandateien als CSV/JSON sowie Rollenzuordnungen) vorbereiten. Mit der Übergabe des Entwurfs an den Kunden endet der Zugriff des Anbieters sofort atomar; der Kunde kann den Zugriff jederzeit sofort widerrufen. Die Übernahme in den Produktivbestand erfolgt ausschließlich nach Prüfung und ausdrücklicher Bestätigung durch den Kunden samt Anzeige der exakten Preis- und Tarifauswirkung; alle Schritte werden unveränderlich protokolliert. (Ein gesonderter, zeitlich begrenzter Support-Lesezugriff ist im aktuellen Quellstand umgesetzt und geroutet — streng fail-closed, max. 24 Stunden, ohne Zugriff ohne ausdrücklichen Grant der Kundenleitung; Aufbewahrungs- und Löschfrist des HMAC-verketteten Audit-Protokolls vorläufig ohne automatischen Löschlauf, siehe `datenschutz.md` und `tom-register.md` T-26.)

## § 8 Haftung

**AGB-rechtlich zu prüfen; nicht vertragsreif.** Der folgende Text ist ein Platzhalter für die in der persönlichen Betreiber-Abschlussprüfung (ohne externe Beauftragung) festzulegende Fassung.

(1) Die Haftung bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit, nach dem Produkthaftungsgesetz, bei übernommener Garantie und nach zwingenden Vorschriften (auch des Datenschutzrechts) bleibt unberührt.

(2) [ZU_KLAEREN: B-18 Haftung bei einfacher Fahrlässigkeit, insbesondere Haftungsdeckel. Der Altbestand nannte das Zwölffache des Monatsentgelts, den Ausschluss der verschuldensunabhängigen Haftung für anfängliche Mängel nach § 536a Abs. 1 BGB und eine Beschränkung der Haftung für Datenverlust. Alle drei Klauseln sind im Unternehmerverkehr kontrollfähig, insbesondere bei Kardinalpflichten, und werden hier nicht ungeprüft übernommen.]

(3) Die Parteien wirken an der Schadensminderung mit; der Kunde kann seinen Bestand jederzeit über die Ausgabefunktion sichern. Diese Klausel schränkt zwingende Ansprüche nicht ein.

## § 9 Datenschutz

(1) Soweit der Anbieter im Auftrag des Kunden personenbezogene Daten verarbeitet, gilt die Vereinbarung zur Auftragsverarbeitung nach Art. 28 DSGVO (`auftragsverarbeitung.md`). Sie ist Bestandteil des Vertrags und geht bei Widerspruch hinsichtlich der Auftragsverarbeitung vor.

(2) Der Kunde ist Verantwortlicher für die in der Anwendung verarbeiteten Beschäftigtendaten.

(3) Ohne geschlossene Vereinbarung zur Auftragsverarbeitung dürfen keine echten Beschäftigtendaten eingegeben werden. Derzeit (Betreiberangabe 09.12.2026) ist keine solche Vereinbarung mit einem Kunden geschlossen; in der Anwendung liegen keine echten Beschäftigtendaten.

## § 10 Änderungen der Leistung und der Bedingungen

(1) Der Anbieter darf die Software weiterentwickeln. Änderungen, die den vereinbarten Leistungsumfang nicht wesentlich einschränken, sind zulässig.

(2) Wesentliche Einschränkungen des Leistungsumfangs und Änderungen dieser Bedingungen teilt der Anbieter mindestens sechs Wochen vorher in Textform mit. **AGB-rechtlich zu prüfen:** Eine Zustimmungsfiktion durch Schweigen („gilt als angenommen“) ist wegen der Rechtsprechung zu Änderungsklauseln in AGB nicht ohne Prüfung zu verwenden. Bis zur Prüfung gilt: Für wesentliche neue Pflichten, geänderte Hauptleistungen und Entgelte wird die ausdrückliche Zustimmung des Kunden eingeholt; der Kunde kann zum Wirksamwerden kündigen.

(3) Preisänderungen: [ZU_KLAEREN: B-19 Mechanismus, Ankündigungsfrist (Altbestand: drei Monate zum Monatsende), Sonderkündigungsrecht]; AGB-rechtlich zu prüfen. Entwurfsvorschlag: „Preisänderungen bedürfen der Vereinbarung.“

## § 11 Datenexport, Anbieterwechsel, Daten nach Vertragsende

(1) Der Kunde kann seine Betriebsdaten in einem strukturierten, maschinenlesbaren Format ausgeben lassen (Vollausgabe als JSON, Datenmitnahme als CSV; Umfang siehe `data-act-wechsel-export.md`). Nicht von der Ausgabe erfasste Bestandteile werden vor Vertragsschluss beschrieben; der Umfang nach dem Quelltext-Stand steht in `data-act-wechsel-export.md`.

(2) Soweit Kapitel VI der Verordnung (EU) 2023/2854 anwendbar ist, richten sich Wechsel, Fristen, Unterstützung und anschließende Löschung nach diesen zwingenden Vorgaben; abweichende Regelungen beschneiden diese Rechte nicht.

(3) Nach Vertragsende werden die Kundendaten nach Weisung des Kunden zurückgegeben oder gelöscht. Konsolidierter Entwurfstext (B-20): „Exportierbare Daten stehen für den vereinbarten Wechsel und mindestens 30 Kalendertage nach Ablauf der Übergangsphase zum Abruf bereit. Aktive Daten werden nach Ablauf der maßgeblichen Abruf- und Rückgabefristen gemäß Weisung und gesetzlichen Vorgaben gelöscht. Isolierte Sicherungen laufen gemäß belegtem Sicherungszyklus aus. Nach Wiederherstellung werden zwischenzeitlich wirksame Löschungen und Sperren erneut angewandt.“ Soweit Kapitel VI des Data Act (VO (EU) 2023/2854) greift, gelten nach Art. 25 höchstens zwei Monate Ankündigungsfrist, regulär höchstens 30 Tage Übergangsphase (bei belegter technischer Unmöglichkeit die gesetzlichen Verlängerungsregeln) und danach mindestens 30 Tage Abruf; nach Art. 29 entfallen Wechselentgelte ab dem 12.01.2027 (`0,00 €`). Der Altbestand sah 30 Tage Abrufzeit und weitere 60 Tage bis zur Löschung vor (nur als Ziel für aktive Daten abbildbar). Die Zusage „Sicherungskopien binnen 60 Tagen“ wird nicht gegeben: Die Aufbewahrung der restic-Sicherung beträgt nach Betriebsanleitung bis zu 12 monatliche Stände; für externe Acronis-Sicherungen ist die Restdauer unbelegt (`[OFFEN: IONOS-Antwort zu Replikatstandorten und endgültiger Löschung, OP-10]`). [ZU_KLAEREN: B-20 Fristen für Herausgabe und Löschung nach Vertragsende; sie sind mit Datenschutzrecht, Weisung und gegebenenfalls Data Act (VO (EU) 2023/2854, insb. Art. 25/29; ab 12.01.2027 0,00 € Wechselentgelt, Anwendbarkeit offen) zu vereinbaren und nur zuzusagen, wenn der Löschweg belegt ist.]

(4) Gesetzliche Aufbewahrungspflichten des Anbieters (Rechnungs- und Vertragsunterlagen) bleiben unberührt und betreffen keine Beschäftigtendaten des Kunden.

## § 12 Nutzungsrechte

(1) Der Kunde erhält für die Vertragsdauer das nicht ausschließliche, nicht übertragbare Recht zur bestimmungsgemäßen Nutzung.

(2) Die eingegebenen Daten bleiben ausschließlich beim Kunden; der Anbieter erwirbt daran keine Rechte und nutzt sie nicht zu eigenen Zwecken.

(3) Die Auswertung aggregierter Kennzahlen zur Verbesserung der Software ist nur zulässig, wenn die Kennzahlen nach angemessener Anonymisierung weder einem Kunden noch einer Person zuordenbar sind und Erzeugung und Verarbeitung rechtlich zulässig und vertraglich transparent geregelt sind. [ZU_KLAEREN: B-24 Findet eine solche Auswertung statt (ja oder nein)? Bei „nein“ entfällt dieser Absatz.] Pseudonyme Beschäftigtendaten dürfen dafür nicht verwendet werden.

## § 13 Schlussbestimmungen

(1) Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts.

(2) Gerichtsstand ist im gesetzlich zulässigen Umfang (§ 38 ZPO) [ZU_KLAEREN: B-21 Ort]. Entwurfsvorschlag: „Es gelten die gesetzlichen Gerichtsstände und Haftungsregeln.“ `[OFFEN: Kaufmannseigenschaft des Einzelunternehmens]`

(3) Änderungen und Ergänzungen bedürfen der Textform.

(4) Ist eine Bestimmung unwirksam, bleibt der Vertrag im Übrigen wirksam; es gelten die gesetzlichen Vorschriften.
