# Vertrag zur Auftragsverarbeitung nach Artikel 28 DSGVO

**Status: ENTWURF — interner Entwurf, derzeit nicht in der Anwendung angezeigt (`src/rechtstexte-anzeige.js`; auf Anfrage zur Prüfung erhältlich). Eine vertragliche Einbeziehung hat nicht stattgefunden; bitte nicht unterzeichnen.** Funktion: Vertragsmuster nach Art. 28 DSGVO für künftige Kunden. Es wird Kunden nicht als verbindliche Vertragsgrundlage angeboten. Revision R3.8, Stand 2026-12-31 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe (interne Betreiberprüfung in eigener Verantwortung; Budget für freiwillige externe Prüfungen dauerhaft 0,00 €). Maßnahmen und Dienstleister sind nur so beschrieben, wie sie im Quelltext, in Betreiberunterlagen oder in den Betreiberangaben bis zum 31.12.2026 belegt sind; alles andere ist als „nicht belegt“ bzw. `[OFFEN: …]` ausgewiesen. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben, die der Betreiber liefern oder entscheiden muss; solange eine solche Marke steht, ist der Text nicht veröffentlichungsreif. Felder des Kunden stehen als `[vom Kunden auszufüllen: …]`. Offene Rechtsfragen für die persönliche Betreiber-Abschlussprüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Die TOM-Anlage ist die Kurzfassung von `tom-register.md`.

**Derzeitiger Stand (Betreiberangabe 09.12.2026):** Ein Vertrag nach diesem Muster ist mit keinem Kunden geschlossen; die Anwendung verarbeitet keine echten Beschäftigtendaten.

Zwischen

    [vom Kunden auszufüllen: Firma, Rechtsform, Anschrift und vertretungsberechtigte Person]

— nachfolgend **Verantwortlicher** —

und

    CENTRIC Dienstplanung — Rinat Schmidt (Einzelunternehmen)
    Berliner Straße 49, 64839 Münster, Deutschland
    Auftragsverarbeiter ist Rinat Schmidt als Einzelunternehmer (natürliche Person), handelnd im eigenen Namen unter der Geschäftsbezeichnung „CENTRIC Dienstplanung“ (siehe `impressum.md`).

— nachfolgend **Auftragsverarbeiter** —

Hauptvertrag: [vom Kunden auszufüllen: Datum, Version, Leistungsblatt]

## § 1 Gegenstand, Dauer, Art und Zweck

(1) Gegenstand ist die Verarbeitung personenbezogener Daten, die der Auftragsverarbeiter bei Bereitstellung der Software CENTRIC für den Verantwortlichen durchführt, ausschließlich für die im Hauptvertrag vereinbarten und in Anlage 3 als aktiv ausgewiesenen Module.

(2) Die Dauer entspricht der Laufzeit des Hauptvertrags zuzüglich notwendiger Rückgabe- und Löschphasen nach § 11.

(3) Art der Verarbeitung: Erheben (im Auftrag), Erfassen, Organisieren, Speichern, Anpassen, Auslesen, Abfragen, Verwenden, Übermitteln an vom Verantwortlichen bestimmte Empfänger, Einschränken, Löschen, Vernichten.

(4) Zweck: Planung und Dokumentation von Schichtdiensten, Verwaltung von Abwesenheiten und Qualifikationen, Erfassung von Arbeitszeiten, Prüfung arbeitszeitrechtlicher Grenzen und Auswertung — jeweils nur zu den Zwecken des Verantwortlichen.

(5) Eine Verarbeitung zu eigenen Zwecken des Auftragsverarbeiters, zum Training von Modellen oder zu Marketingzwecken findet nicht statt. [ZU_KLAEREN: B-24 Bestätigung, dass auch keine aggregierten Kennzahlen aus Kundendaten erzeugt werden.]

## § 2 Datenarten und Betroffene

(1) Kategorien (konkrete Felder und aktive Module in Anlage 3):

| Kategorie | Beispiele |
|---|---|
| Stammdaten | Name, Personalnummer, Eintritt, Austritt, Einheit, Standort |
| Vertragsdaten | Wochenstunden, Urlaubsanspruch, Rolle, Zugangsart |
| Planungsdaten | Schichtzuweisungen, Wünsche, Anträge, Tauschvorgänge |
| Zeitdaten | Kommen- und Gehen-Zeiten, Pausen, Stempelereignisse, Stundenkonten, Zuschläge |
| Qualifikationen | Nachweise mit Ablaufdatum, Fachkraftstatus |
| Abwesenheiten | Art und Zeitraum; Freitextgrund, sofern erfasst |
| Schutzangaben | Minderjährigkeit (Geburtsdatum), Mutterschutz, Schwerbehinderung, Nachtarbeitsbeschränkung |
| Standortprüfung (nur wenn im Betrieb eingeschaltet) | Ergebnis, Abstandsklasse (und grob gerundete Entfernung nur am Betriebsstandort, nicht am Einsatzort), Messgenauigkeit, Prüfort, ggf. Fehlercode und Markierung `ORT_PRUEFEN` im Modus `pflicht` |
| Kommunikationsdaten | Mitteilungen in der Anwendung, E-Mail-Adresse |
| Protokolldaten | Zeitstempel, Rolle, Vorgang, pseudonymisiertes Kürzel der Herkunftsadresse |
| Branchenmodule (je aktiviertem Modul) | z. B. Wachbuch- und Objektberichtseinträge, Pflege- und Bereitschaftsangaben |

(2) **Besondere Kategorien (Art. 9 DSGVO).** Abwesenheitsgründe, Mutterschutz- und Schwerbehinderungsangaben können Gesundheitsdaten sein. Der Verantwortliche entscheidet, ob und in welchem Umfang er sie erfasst. Die Anwendung sieht kein Diagnosefeld vor; Freitext ist technisch möglich. Nicht jede Schutzangabe ist im Einzelfall ein Gesundheitsdatum — die Einordnung trifft der Verantwortliche.

(3) Betroffene: Beschäftigte des Verantwortlichen einschließlich Auszubildender, Leiharbeitnehmer und Aushilfen; Mitglieder der Arbeitnehmervertretung mit Zugang; Ansprechpersonen des Verantwortlichen; in Branchenmodulen genannte Dritte (z. B. Personen in Wachbucheinträgen). Der Auftraggeber eines Sicherheitsdienstes ist keine Betriebsrolle der Anwendung und hat keinen Zugang.

## § 3 Weisungen

(1) CENTRIC verarbeitet Kundendaten nach Weisung des Verantwortlichen (außer bei gesetzlicher Verpflichtung). Die Bedienung der Anwendung durch berechtigte Nutzer des Verantwortlichen gilt als Weisung.

(2) Weitere Weisungen ergehen in Textform an die E-Mail-Adresse im Impressum (`impressum.md`); mündliche Weisungen sind unverzüglich in Textform zu bestätigen. Ein vom Verantwortlichen über die Anwendung genehmigter Einrichtungszugriff (höchstens 4 Stunden, jederzeit widerrufbar; siehe Anlage 1 Nr. 2) gilt als zeitlich befristete, dokumentierte Weisung zur Vorbereitung eines Einrichtungsentwurfs; die Übernahme in den Produktivbestand erfolgt nur nach gesonderter Bestätigung des Verantwortlichen.

(3) Hält der Auftragsverarbeiter eine Weisung für rechtswidrig, informiert er den Verantwortlichen unverzüglich und darf die Ausführung bis zur Klärung aussetzen.

(4) Verpflichtet ihn Unions- oder Mitgliedstaatenrecht zu einer Verarbeitung, teilt er dies vorab mit, sofern das Recht es nicht verbietet.

## § 4 Vertraulichkeit

Mit der Verarbeitung befasste Personen sind zur Vertraulichkeit verpflichtet oder unterliegen einer gesetzlichen Verschwiegenheitspflicht (Art. 28 Abs. 3 lit. b DSGVO); Zugriffe werden nach Erforderlichkeit vergeben und beendet. [ZU_KLAEREN: B-10 Zugriffsberechtigte Personen auf den Produktionsserver und ihre Verpflichtung auf Vertraulichkeit.]

## § 5 Technische und organisatorische Maßnahmen

(1) Der Auftragsverarbeiter trifft die Maßnahmen nach Art. 32 DSGVO gemäß **Anlage 1**.

(2) Er darf sie fortentwickeln, solange das Schutzniveau nicht unterschritten wird; wesentliche Änderungen werden dokumentiert und auf Verlangen mitgeteilt.

(3) Maßnahmen, die in Anlage 1 als „nicht belegt“ oder „nicht vorhanden“ ausgewiesen sind, sind keine zugesagte Eigenschaft.

## § 6 Unterauftragsverarbeiter

(1) Unterauftragsverarbeiter werden mit Dienst, Zweck und belegtem Verarbeitungsrahmen aufgeführt. Speicher- und Zugriffsländer werden nur im nachgewiesenen Umfang angegeben. Der Verantwortliche genehmigt die in **Anlage 2** namentlich genannten Unterauftragsverarbeiter, soweit dort als „genehmigt“ geführt.

(2) Neue oder ersetzte Unterauftragsverarbeiter kündigt der Auftragsverarbeiter in Textform mit angemessener Frist [ZU_KLAEREN: B-23 Ankündigungsfrist; Vorschlag vier Wochen] unter Angabe von Zweck, Land, Datenarten und Transfergrundlage an. Bei begründetem Widerspruch suchen die Parteien eine zumutbare Lösung; gelingt sie nicht, kann jede Seite den betroffenen Teil des Hauptvertrags kündigen.

(3) Der Auftragsverarbeiter verpflichtet jeden Unterauftragsverarbeiter vertraglich auf dieselben Datenschutzpflichten und haftet für dessen Pflichterfüllung.

## § 7 Ort der Verarbeitung und Drittländer

(1) Anwendung und Datenbestand liegen auf einem virtuellen Server der IONOS SE; der Produktionsserver steht nach Betreiberangabe in Spanien (EU). Der Abschluss der Vereinbarung zur Auftragsverarbeitung am 09.12.2026 wurde laut Betreiber-/Kontobeleg im Kundenkonto bestätigt (Version 1.4, Stand 10/2026). Für die externe Sicherung weist das Verwaltungsportal nach Betreiber-/Portalsichtung einen europäischen Zugang aus. [ZU_KLAEREN: B-12/B-13 Vertragliche Einbindung als weiterer Auftragsverarbeiter, Verarbeitungsorte einschließlich Support und Replikate sowie geltende Vertragsanlagen für die gebuchten Dienste bestätigen.]

(2) Eine Übermittlung in Drittländer oder an internationale Organisationen erfolgt nur auf dokumentierte Weisung und bei Einhaltung von Art. 44 ff. DSGVO. Der Hinweis „Server in Spanien“ belegt nicht das Fehlen jedes Zugriffs aus Drittländern (z. B. Support, Konzernzugriffe); diese Fragen sind mit IONOS zu klären. [ZU_KLAEREN: B-12 Support- und Konzernzugriffe aus Drittländern laut IONOS-Unterlagen.]

(3) Optionale Dienste mit möglichem Drittlandbezug (E-Mail-Versand über Resend, Browser-Push-Dienste, KI-Anbieter Google — Gemini Developer API Paid Tier 1 über geschäftliches Google-Cloud-Rechnungskonto / dediziertes CENTRIC-Projekt; Kennungen in internen Betreiberunterlagen; Ländertabelle DE: Google Cloud EMEA Limited, sofern nicht abweichend vereinbart; ältere Entwurfsverweise nennen auch Google Ireland Limited / Google LLC; weitere Sicherungsziele) sind nur genehmigt, wenn und soweit Anlage 2 sie als aktiv aufführt. Resend ist derzeit nicht eingesetzt (Anlage 2). Bei einer künftigen Freischaltung der Gemini Developer API (`gemini_generate`, Paid Tier 1, optionales Projektlogging am `30.12.2026` als **AUS** bestätigt) besteht **keine EU-Datenresidenz-Garantie** (DPA § 10 erlaubt weltweite Verarbeitung inkl. USA) und **kein Zero Data Retention (ZDR)** (im Regelfall 55 Tage Missbrauchsüberwachung); die vertragliche Grundlage bilden die Gemini-Zusatzbedingungen (`23.03.2026`), das **Processor DPA v10 (`07.05.2026`)**, die **Diensteliste (`27.04.2026`, nennt Gemini API Paid Services ausdrücklich)** sowie Anlage 3A § 7 (**DPF** für zertifizierte US-Empfänger / **SCCs** für einschlägige Fälle) neben ergänzenden Maßnahmen (TLS, HMAC-Alias-Pseudonymisierung, keine Gesundheits-/Diagnose-/Patienten-/Bankdaten). **Offene Lücke:** Rechnungsbeleg und Annahmedatum wurden nicht eingesehen (`[OFFEN: Google-AVV-Annahmedatum und Einbeziehungsbeleg]`); die öffentliche Liste nach **DPA § 11.2 (`12.12.2025`, `https://business.safety.google/subprocessors/`)** nennt nur Workspace/Voice und RCS und liefert **keine** dienstspezifische Zuordnung für Gemini Developer API (die Vertex-/Cloud-Liste darf nicht als Ersatz dienen; konkrete Empfänger, Länder, Fernzugriffe und ein etwaiger EWR-only-Modus bleiben `[OFFEN: Google-Antwort zu Unterauftragnehmern und Transferpfaden]`). Eine frühere Zusage einer Löschung binnen sieben Tagen für Klarnamen wäre mit der dokumentierten 55-tägigen Missbrauchsüberwachung unvereinbar und wird nicht gegeben; ein produktiver Transfer identifizierbarer Beschäftigtendaten ist mit diesem Nachweisstand nicht freigabefähig. Für den beschränkten Umfang gilt: „An Gemini werden ausschließlich synthetische oder wirksam anonymisierte Inhalte übermittelt. Beschäftigtenkennungen, Rückschlüsse auf Gesundheitsdaten und personenbezogene Freitexte sind vom Transfer ausgeschlossen. Planungsvorschläge sind durch berechtigte Personen zu prüfen.“ Vor Aktivierung mit Kundendaten werden Anlage 2 aktualisiert, `CENTRIC_KI_AVV_DATUM` ohne erfundenes Datum dokumentiert und § 6 Abs. 2 angewandt.

## § 8 Unterstützung

(1) Der Auftragsverarbeiter unterstützt den Verantwortlichen angemessen bei Anträgen betroffener Personen (Art. 15 bis 22 DSGVO) und bei Pflichten nach Art. 32 bis 36 DSGVO, einschließlich Datenschutz-Folgenabschätzung (Art. 28 Abs. 3 lit. e und f). Die Anwendung stellt dafür eine Auskunftsausgabe je Person, eine Vollausgabe des Betriebsbestands und Sperr-, Korrektur- und Löschwege bereit (`data-act-wechsel-export.md`).

(2) Anträge, die unmittelbar bei ihm eingehen, leitet der Auftragsverarbeiter unverzüglich an den Verantwortlichen weiter und beantwortet sie nicht selbst, soweit er nicht selbst verantwortlich ist.

## § 9 Verletzungen des Schutzes personenbezogener Daten

(1) Bei einer Verletzung des Schutzes personenbezogener Daten informieren wir den Verantwortlichen unverzüglich nach Bekanntwerden (Art. 33 Abs. 2 DSGVO) mit den bekannten Angaben; Meldeweg: [ZU_KLAEREN: B-11 erreichbarer Meldeweg].

(2) Für das belegte Betriebsmodell wird keine pauschale SLA- oder 24-Stunden-Zusage aufgenommen. Als internes Ziel kann eine Erstinformation innerhalb von 24 Stunden erst zugesagt werden, wenn Rufbereitschaft, Vertretung und Übung belegt sind. [ZU_KLAEREN: B-11 Soll die 24-Stunden-Erstinformation zugesagt werden? Sie ist nur zusagefähig, wenn Rufbereitschaft, Meldeweg und Übung belegt sind (siehe `tom-register.md` T-17).]

(3) Die Meldung an Aufsichtsbehörde und Betroffene liegt beim Verantwortlichen; die Unterstützungspflicht bleibt.

## § 10 Nachweise und Kontrollen

(1) Der Auftragsverarbeiter stellt alle erforderlichen Informationen zum Nachweis der Pflichten aus Art. 28 DSGVO bereit und ermöglicht Überprüfungen einschließlich Inspektionen durch den Verantwortlichen oder einen beauftragten Prüfer und trägt dazu bei (Art. 28 Abs. 3 lit. h DSGVO).

(2) Regelprüfungen werden mit angemessener Frist [ZU_KLAEREN: B-23 Prüfungsfrist; Vorschlag vier Wochen] abgestimmt. Bei konkretem Anlass — insbesondere einer Verletzung des Schutzes personenbezogener Daten, einer Aufsichtsanordnung oder einem begründeten Verdacht auf Verstoß — sind Prüfungen kurzfristig zu ermöglichen; Fristen und Häufigkeitsgrenzen gelten dafür nicht. Prüfer dürfen nicht Wettbewerber des Auftragsverarbeiters sein und sind zur Verschwiegenheit zu verpflichten.

(3) Prüfungen sind verhältnismäßig, wahren die Vertraulichkeit anderer Kunden und Geschäftsgeheimnisse (Einsicht in geeigneter Form, z. B. Berichte, Auszüge, begleitete Einsicht) und stören den Betrieb nicht unangemessen. Vorgelegte Prüfberichte und Zertifikate Dritter können zunächst genügen, ersetzen das gesetzliche Kontrollrecht aber nicht.

## § 11 Rückgabe und Löschung

(1) Nach Abschluss der Verarbeitung gibt der Auftragsverarbeiter die Daten nach Wahl des Verantwortlichen heraus oder löscht sie, soweit keine Rechtspflicht zur Speicherung besteht (Art. 28 Abs. 3 lit. g DSGVO).

(2) Herausgabe- und Löschfristen (konsolidierter Entwurfstext B-20): „Exportierbare Daten stehen für den vereinbarten Wechsel und mindestens 30 Kalendertage nach Ablauf der Übergangsphase zum Abruf bereit. Aktive Daten werden nach Ablauf der maßgeblichen Abruf- und Rückgabefristen gemäß Weisung und gesetzlichen Vorgaben gelöscht. Isolierte Sicherungen laufen gemäß belegtem Sicherungszyklus aus. Nach Wiederherstellung werden zwischenzeitlich wirksame Löschungen und Sperren erneut angewandt.“ Soweit Kapitel VI des Data Act (VO (EU) 2023/2854) greift, gelten nach Art. 25 höchstens zwei Monate Ankündigungsfrist, regulär höchstens 30 Tage Übergang (bei belegter technischer Unmöglichkeit die gesetzlichen Verlängerungsregeln) und danach mindestens 30 Tage Abruf; nach Art. 29 entfallen Wechselentgelte ab dem 12.01.2027 (`0,00 €`). [ZU_KLAEREN: B-20 Fristen entscheiden. Der Altbestand sah 30 Tage Herausgabe und 60 Tage bis zur Löschung vor (nur als Ziel für aktive Daten abbildbar); zusagen nur, wenn die Löschung technisch belegt ist (`loeschkonzept.md`). Wechselrechte nach Data Act (VO (EU) 2023/2854, insb. Art. 25/29; ab 12.01.2027 0,00 € Wechselentgelt, Anwendbarkeit offen) sind zu beachten. Eine Zusage „Sicherungskopien binnen 60 Tagen“ ist mit der Aufbewahrung der restic-Sicherung (bis zu 12 monatliche Stände) nicht vereinbar und wird deshalb nicht gegeben, solange Technik und Zusage nicht übereinstimmen.]

(3) Sicherungskopien folgen dem dokumentierten Lebenszyklus. Das Zurückspielen einer Sicherung kann bereits gelöschte Angaben wiederherstellen, solange der automatische Löschlauf nicht eingeschaltet ist (bekannte, im Quelltext dokumentierte Grenze); der Auftragsverarbeiter weist darauf hin und stellt bei eingeschaltetem Lauf die Löschung nach Wiederherstellung wieder her.

(4) Auf Anfrage bestätigt der Auftragsverarbeiter durchgeführte Löschungen in Textform und nennt begründete Ausnahmen.

## § 12 Haftung, Rangfolge, Schluss

Art. 82 DSGVO bleibt unberührt. Die Haftungsregelung ist mit AGB § 8 abzustimmen (Prüfpunkt der persönlichen Betreiber-Abschlussprüfung; ohne externe Beauftragung). Bei Widerspruch geht dieser Vertrag dem Hauptvertrag hinsichtlich der Auftragsverarbeitung vor. Es gilt deutsches Recht, soweit zulässig. Abschluss und Vertretungsbefugnis: Für den Auftragsverarbeiter unterzeichnet die oben genannte natürliche Person; die Vertretungsbefugnis des Verantwortlichen bestätigt der Kunde bei Unterzeichnung.

---

# Anlage 1 — Technische und organisatorische Maßnahmen (Kurzfassung)

Beschrieben ist der Stand des Quelltexts (Branch `integration/release-v4`) und der Betreiberdokumentation, nicht eine geprüfte Produktivumgebung. Nachweise, Statusstufen und offene Punkte je Maßnahme: `tom-register.md`. Zertifizierungen des Auftragsverarbeiters selbst werden nicht behauptet.

## 1. Pseudonymisierung und Verschlüsselung (Art. 32 Abs. 1 lit. a)

- Übertragung über TLS; HSTS ist in der Caddy-Vorlage gesetzt. Ein externer TLS- und Header-Test der Produktivdomains liegt nicht vor.
- Zugangscodes liegen nur als HMAC-SHA-256 mit serverseitigem Pfeffer vor, Vergleich zeitkonstant; Sitzungsschlüssel nur als SHA-256-Hash; Passwörter persönlicher Konten als scrypt-Hash.
- Die Herkunftsadresse wird in der Anwendung nur als pseudonymisiertes Kürzel verarbeitet; das Kürzel bleibt personenbezogen und ist nicht anonym. Nach dem Quelltext wird es als HMAC-SHA-256 mit einem aus dem Serverschlüssel abgeleiteten Schlüssel gebildet (`server/lib/schutz.mjs`). Das gilt nicht für Zugriffs- oder Betriebsprotokolle des Reverse-Proxys (Caddy), des Containers oder des Hosters: Die Repo-Vorlage sieht kein Caddy-Zugriffsprotokoll vor; laut interner Prüfung (BE-04/BE-13 Nr. 12) schreibt der laufende Reverse-Proxy (Caddy) jedoch JSON-`INFO`-Protokolle auf `stdout`. Welche Einzelfelder (inkl. Roh-IP) protokolliert werden und wie lange Proxy- und Hoster-Protokolle aufbewahrt bzw. rotiert werden, ist nicht belegt (`[OFFEN: Live-Logfeld-Inventar und Rotation nach BE-04/BE-13 Nr. 12]`). [ZU_KLAEREN: Roh-IP-Inventar je Ebene mit Feldern und Aufbewahrung (B-13: Caddy auf dem Server, Hoster).]
- Standortprüfung (nur bei Aktivierung im Betrieb): Die Standortprüfung beim Stempeln speichert laut Quelltext nur das Ergebnis (`innerhalb`, `ausserhalb`, `nicht_bewertbar`), die Abstandsklasse und — ausschließlich am Betriebsstandort, nicht an einem Einsatzort — die grob gerundete Entfernung, dazu die Messgenauigkeit und den Prüfort (sowie im Modus `pflicht` ggf. die Markierung `ORT_PRUEFEN`). Fehlt oder scheitert die Position, speichert der Server nur den Grund als Code (`aussendienst`, `pruefung_aus`, `keine_position`, `keine_freigabe`, `timeout`, `nicht_verfuegbar`, `einsatzort_ungueltig`, `ungueltige_koordinate`, `ungueltige_genauigkeit`, `kein_referenzort`, `keine_koordinate_am_referenzort`, `radius_ungueltig`, `genauigkeit_zu_schlecht`) — keine Koordinate, keine Rohkoordinate. Auf dem Gerät werden Stempelereignisse (online und offline, bei aktiver Prüfung vorübergehend mit Koordinate) lokal zwischengespeichert, bis der Server quittiert oder ablehnt; beim Abmelden entfernt eine 24-Stunden-TTL bzw. die Option für geteilte Geräte nur Koordinate und Positionsgrund (`src/stempelpuffer.js`), der wartende Stempel selbst bleibt erhalten. Ein Nachweis durch Netzwerk-, Fehlerlog- und Sicherungsprüfung am laufenden System liegt nicht vor.
- Ruhende Daten: Dateien auf dem Server mit restriktiven Dateirechten und gehärtetem Container; die Anwendung verschlüsselt sie nicht zusätzlich. Eine Datenträgerverschlüsselung durch den Hoster ist nicht belegt.

## 2. Vertraulichkeit (Art. 32 Abs. 1 lit. b)

- Zutritt: Der Anbieter betreibt keine eigenen Serverräume; Betrieb auf Infrastruktur des Unterauftragsverarbeiters. Für die Infrastruktur liegt die gesonderte Maßnahmenbeschreibung von IONOS (`DE_AVV_TOM_v1.0.pdf`, Stand 11.07.2022, mit Altverweis auf STRATO in Ziff. 5) vor. Laut Ziffer 8.2 des IONOS-Vertrags ist diese Beschreibung ausdrücklich nicht Vertragsbestandteil. Zertifizierungen von IONOS gelten nicht als Zertifizierungen des Auftragsverarbeiters. [ZU_KLAEREN: B-12 Verbindliche TOM-Nachweise für die gebuchten Dienste und den Geltungsbereich der Maßnahmen.]
- Zugang: Zugangscode oder persönliches Konto (E-Mail und Passwort); Sitzungen enden laut Quelltext nach 12 Stunden (Betreiber: 2 Stunden) und bei 30 Minuten Untätigkeit; Fehlversuche werden gezählt und gebremst; Zugänge sind einzeln widerrufbar und befristbar.
- Zweiter Faktor (TOTP): Pflicht für Betreiberzugänge des Auftragsverarbeiters, sobald der Server als Produktion läuft (WP-32d, ohne Abschalter), und für den Verwalterschlüssel ab dem ersten eingerichteten Faktor. Für Kundenrollen mit erweiterten Rechten (Leitung, Planung, Sub-Planung und Altrolle Kunde) ist im Quelltext ein optionaler zweiter Faktor (TOTP) umgesetzt (`server/lib/zweifaktor.mjs`, `server/lib/betreiber-zweifaktor.mjs`; einmal eingerichtet verpflichtend; die globale Pflicht `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` ist per Voreinstellung aus und in der Produktion nicht eingeschaltet). **Für Beschäftigten- und Betriebsratszugänge gibt es keinen zweiten Faktor.**
- Zugriff: Rollenmodell mit sechs vergebbaren Rollen (Betreiber des Auftragsverarbeiters, Leitung, Planer, Subplaner [Schichtverantwortung], Mitarbeiter [Beschäftigte], Betriebsrat). Die Prüfung erfolgt serverseitig; der Server liefert je Rolle nur zulässige Felder aus. Beschäftigte sehen für andere Personen nur das für den Plan Erforderliche; die Schichtverantwortung sieht Ist-Zeiten anderer nur eingeschränkt; der Betriebsrat erhält keine Stempel- und Zeiterfassungsereignisse einzelner Personen. Die Rolle „kunde“ ist nicht mehr vergebbar; Demo ist ein Konto-Merkmal (`demo: true`) mit eingeschränkten Verwaltungswegen. Der Migrationsstand bestehender „kunde“-Altkonten in der Produktion ist nicht belegt.
- Trennung: je Betrieb eigener Ablagebereich; Testbetriebe an eigenem Präfix erkennbar; Demo-Sitzungen können keine Vollausgabe, Sicherungsschlüssel oder Zugangssperren auslösen. Nachweistests zur Mandantentrennung gegen die laufende Produktion liegen nicht vor.
- Kundengenehmigter Einrichtungszugriff (Quelltext `server/funktionen/einrichtungszugriff.mjs`): zeitlich hart auf höchstens 4 Stunden begrenzt, erst nach ausdrücklicher Genehmigung durch die Kundenleitung aktiv, Upload auf CSV/JSON (max. 2 MB, max. 5.000 Zeilen, CSV-Formelschutz) begrenzt; atomares Zugriffsende bei Übergabe des Entwurfs oder jederzeit durch sofortigen Widerruf des Verantwortlichen; Übernahme in den Bestand nur nach ausdrücklicher Kundenbestätigung (idempotent); unveränderliches Audit-Protokoll ohne Geheimnisse für Kunde und Auftragsverarbeiter einsehbar. Zeitlich begrenzter Support-Lesezugriff (`server/funktionen/supportzugriff.mjs`, `server/lib/supportzugriff.mjs`): im Quellstand umgesetzt und geroutet, streng fail-closed (0 Zugriff ohne ausdrücklichen Grant der Kundenleitung, max. 24 Stunden, Positivliste `konfiguration`/`planstruktur`/`protokoll_meta`, HMAC-verkettetes Audit-Protokoll mit noch vorläufiger Lösch-/Aufbewahrungsfrist ohne automatischen Löschlauf). Formale Beteiligung der Beschäftigtenvertretung (`server/funktionen/mitbestimmung.mjs`, `server/lib/mitbestimmung-weg.mjs`, `server/lib/mitbestimmung-workflow.mjs`): als `GET`/`POST /api/mitbestimmung` hinter `CENTRIC_MITBESTIMMUNG_WORKFLOW` (Vorgabe `AUS`; `false` → HTTP `404`) geroutet, `planer` nur lesend (`LESEN`), Demo-Zugänge gesperrt (`403`), hash-verketteter Verlauf mit Akteur-ID, `fristBis` und Snapshot.

## 3. Integrität (Art. 32 Abs. 1 lit. b)

- Schreibzugriffe prüfen den Ausgangsstand (Konfliktbehandlung); der Bestand wird vor dem Schreiben auf Form geprüft; bei auffälligem Schrumpfen entsteht vorab eine Sicherung; Änderungsprotokoll.
- Stempelzeit kommt vom Server; Standortprüfung läuft serverseitig.

## 4. Verfügbarkeit und Belastbarkeit (Art. 32 Abs. 1 lit. b und c)

- In-App-Sicherungen vor kritischen Vorgängen; Ausdünnung nach festem Plan (20 neueste, danach tägliche und wöchentliche Stände, höchstens 90 Tage), Regel `AUFB-INAPP-01` im Quelltext vorläufig (`server/lib/loeschregeln.mjs`); wird auch im Datenschutzlauf-Modus „an“ noch nicht automatisch ausgedünnt.
- Vollausgabe des Betriebsbestands als eine Datei, auch über einen reinen Lese-Sicherungsschlüssel.
- restic-Sicherung, **Ist:** Die Aufbewahrung nach Betriebsanleitung und Skript beträgt 7 tägliche, 4 wöchentliche und 12 monatliche Stände (restic, bis zu rund 12 Monate); gelöschte Daten können in diesen Kopien bis zum Ablauf dieser Aufbewahrung enthalten sein. Skripte (restic, Wiederherstellungsprobe) und Betriebsanleitung liegen im Quelltext; laut Ist-Erhebung vom 03.12.2026 (`docs/acc45/SICHERUNG-IST-2026-12-03.md`) läuft die Sicherung täglich, eine monatliche Wiederherstellungsprobe ist eingerichtet. Laut Konfigurationsprüfung vom 10.12.2026 lag das restic-Repository auf dem Produktionsserver selbst, nicht außer Haus (Abweichung zur älteren Beschreibung eines S3-/Object-Storage-Ziels in `docs/BETRIEB-SICHERUNG-KONZEPT.md` — tatsächlicher Produktivstand ist vor Echtdaten abschließend zu verifizieren, B-13). Außerhalb des Servers liegt die Sicherung beim Hoster (unten). Ein aktueller Nachweis einer Wiederherstellung auf einem getrennten Host liegt nicht vor.
- Sicherung außer Haus, **Ziel (nach Freigabe, gilt noch nicht):** Variante 1 des Sicherungskonzepts (`docs/BETRIEB-SICHERUNG-KONZEPT.md`): restic höchstens 18 Tage (täglich 14, wöchentlich bis 18), alte Objektversionen am Speicherziel 5 Tage, In-App-Sicherungen 30 Tage, lokale Kopien 7 Tage, Rückwegkopien 14 Tage, Acronis-Sicherung des Servers höchstens 13 Tage. Damit wären gelöschte Daten in allen Sicherungskopien höchstens 60 Tage nach der Löschung enthalten. Werkzeuge liegen bereit, eingeschaltet ist nichts davon; bis zur Freigabe des Betreibers gilt allein das Ist. Eine Freigabe von Variante 1 liegt nicht vor; Acronis-Plan (B-13) und die Ausnahme für das Widerrufbuch sind offen.
- Sicherung beim Hoster: IONOS Cloud Backup (Acronis) sichert nach Betreiber-/Portalsichtung einen ausgewählten Ordner inkrementell und verschlüsselt (14 Wiederherstellungspunkte sichtbar; separate Schutzdauer gegen Änderungen laut Portalsichtung/Betreiberangabe 14 Tage im Governance-Modus). Daraus ergibt sich weder eine verbindliche Löschfrist noch ein gesicherter Zeitpunkt für die endgültige Löschung. Eine vollständige Wiederherstellbarkeit ist nicht nachgewiesen und wird nicht zugesagt; eine aktuelle externe Wiederherstellungsprobe steht aus. [ZU_KLAEREN: B-13 Genaue Speicher- und Replikatstandorte, Löschablauf, Vollständigkeit des Sicherungsumfangs und externe Wiederherstellungsprobe.]
- Wiederanlauf: RPO und RTO nicht festgelegt und nicht zugesagt.

## 5. Überprüfung und Bewertung (Art. 32 Abs. 1 lit. d)

- Automatisierte Tests für Rollen, Zugangsprüfung, Ablage und Bremse; Versionierung; Review-Verfahren; Geheimnis- und Abhängigkeitsprüfungen in der CI laut Dokumentation.
- Ein unabhängiger Penetrationstest oder eine Zertifizierung des Auftragsverarbeiters liegt nicht vor.

## 6. Löschung (Art. 5 Abs. 1 lit. e, Art. 17)

Die folgenden Fristen sind Voreinstellungen im Quelltext und wirken nur bei aktiviertem Datenschutzlauf (Modus „an“); die Vorgabe ist „vorschau“ und löscht nichts. Sie sind je Betrieb einstellbar (Orientierung, keine geprüften Rechtsfristen; Details und offene Punkte in `loeschkonzept.md`): Plan-, Zeit- und Stempeldaten 24 Monate als Untergrenze; Stammdaten ausgeschiedener Personen 6 Monate, dann Anonymisierung; Abwesenheitsgründe und Standortangaben 3 Monate; Anwendungsprotokoll 30 Tage; reguläre Testbetriebe 30 Tage Test plus 90 Tage (ausgewählte Pilotbetriebe: 60 Tage kostenlose Pilotphase auf gesonderter Vereinbarung, AVV vor Echtdaten); In-App-Sicherungen höchstens 90 Tage. Anwendungsprotokoll (`AUFB-SPUR-01`, 30 Tage) und In-App-Sicherungen (`AUFB-INAPP-01`, höchstens 90 Tage, die 20 neuesten bleiben länger) sind im Quelltext als vorläufig gekennzeichnet und werden auch im Modus „an“ noch nicht automatisch bereinigt.

**Ist-Stand:** Der automatische Datenschutzlauf steht im Quelltext standardmäßig auf „vorschau“ und löscht dann nichts. Eine Löschzusage gilt erst, wenn der Betreiber den Modus „an“ belegt. Die Anonymisierung ausgeschiedener Personen ist Pseudonymisierung, solange Rückbezüge über andere Daten möglich sind. Branchenmodule (z. B. Wachbuch) haben keine festgelegte Aufbewahrung und löschen nichts.

## 7. Offene Punkte

- Keine Verschlüsselung ruhender Daten durch die Anwendung; Hoster-Verschlüsselung nicht belegt.
- Kein verpflichtender zweiter Faktor für Kundenzugänge (optionales TOTP für erweiterte Kundenrollen umgesetzt, globale Pflicht aus; kein zweiter Faktor für Beschäftigte und Betriebsrat).
- Keine Zertifizierung und kein unabhängiger Penetrationstest des Auftragsverarbeiters.
- Sicherungen: vollständige Wiederherstellbarkeit nicht nachgewiesen (aktuelle externe Wiederherstellungsprobe offen); Speicherregion der Acronis-Sicherung nicht bestätigt.
- TOM-Dokumentation des Hosters noch nicht abgelegt.
- Löschlauf: Produktivmodus nicht belegt.
- Protokolle von Proxy und Hoster: Inhalt und Fristen nicht belegt.

---

# Anlage 2 — Unterauftragsverarbeiter

Grundlage (nach Betreiberangabe): Vertrag zur Auftragsverarbeitung mit der IONOS SE, Version 1.4 (Stand 10/2026), geschlossen am 09.12.2026, mit Anhang 1 (Leistungsbeschreibungen; Abschnitt 2 für Mail Basic und Abschnitt 7 für VPS, Cloud Server und Cloud Backup) und Anhang 2 (Subunternehmen, Version 4.6, Stand 11/2026). Die Vertragsunterlagen liegen beim Anbieter. [ZU_KLAEREN: B-12 Dienstbezogene Vertragskette und tatsächliche Zugriffsorte bestätigen; 8 Rückfragen am 29.12.2026 00:02 CET an IONOS versandt, bislang keine Eingangsbestätigung, kein Ticket und keine Antwort.] `[OFFEN: IONOS-Antwort zu den 8 Rückfragen (OP-10): Rollenkette, Mail-/Backup-/Log-/Replikatländer, Supportzugriffe, endgültige Löschung, Ziff. 12.6, Art.-9-Eignung]` Ob und in welcher Form die Vertragsunterlagen Kunden vorgelegt werden, ist nicht festgelegt. Weitere Unternehmen aus Anhang 2, die nicht für die genutzten Leistungen tätig sind, sind hier nicht aufgeführt.

| Unternehmen | Leistung | Ort | Stand |
|---|---|---|---|
| IONOS SE | virtueller Server, Betrieb der Serverinfrastruktur; E-Mail-Postfach; Cloud Backup | Produktionsserver in Spanien (EU) laut Betreiberangabe | Vertrag zur Auftragsverarbeitung geschlossen 09.12.2026 (Betreiberangabe) |
| Arsys Internet S.L.U. (Spanien) | Plattform, Support, Backup-Integration (laut Anhang 2 des IONOS-Vertrags) | Spanien | Unterauftragnehmer von IONOS |
| Acronis Germany GmbH | Cloud Backup (laut Anhang 2 Nr. 25) | München, Deutschland. Die Liste nennt einen EU-Mitgliedstaat als Verarbeitungsort. [ZU_KLAEREN: B-13 Speicherstandorte einschließlich Replikaten] | Unterauftragnehmer von IONOS |
| 1&1 Mail & Media GmbH | Mail Basic, SMTP-Versand und Kontaktpostfach nach Anhang 1 Abschnitt 2 und Anhang 2 Nr. 13 | Montabaur, Deutschland. Verarbeitungsort laut Liste in der EU | Unterauftragnehmer von IONOS |
| Open-Xchange GmbH | Bereitstellung von Webmail für Mail Basic nach Anhang 2 Nr. 14 (nur soweit genutzt) | Olpe, Deutschland. Verarbeitungsort laut Liste in der EU | Unterauftragnehmer von IONOS [ZU_KLAEREN: B-12 Wird Webmail genutzt?] |

Das restic-Repository der Ablagesicherung lag laut Konfigurationsprüfung vom 10.12.2026 auf dem Produktionsserver (Abweichung zur älteren S3-/Object-Storage-Beschreibung in `docs/BETRIEB-SICHERUNG-KONZEPT.md`; tatsächlicher Produktivstand ist abschließend zu verifizieren, B-13). Ein weiterer externer Dienstleister ist dafür derzeit nicht belegt eingebunden.

Optionale Dienste — nur genehmigt, wenn belegt aktiv:

| Unternehmen | Leistung | Stand |
|---|---|---|
| Resend, Inc. (USA) | Versand von Systemmails; übermittelt würden Empfängeradresse, Betreff (enthält Betriebsnamen) und Inhalt der Hinweismail | **nicht eingesetzt.** Der Weg ist im Quelltext nur konfigurierbar (Vorgabe aus) und schließt sich mit dem eingerichteten SMTP-Weg über IONOS aus; die Produktion versendet laut Betriebsunterlagen (03./04.12.2026) über IONOS. Vor einem Einsatz Vertrag, Region und Drittlandgrundlage klären — bis dahin nicht genehmigt |
| Push-Dienste der Browserhersteller (Google/FCM: `fcm.googleapis.com`, `android.googleapis.com`; Mozilla: `updates.push.services.mozilla.com`, `*.push.services.mozilla.com`; Apple: `web.push.apple.com`, `*.push.apple.com`; Microsoft: `*.notify.windows.com`, `*.wns.windows.com`) | Zustellung von Push-Hinweisen ohne Namen und Zeiten; der Dienst richtet sich nach dem Browser der Person | bei Aktivierung (nur wenn die Person Push einschaltet und der Betreiber Push-Schlüssel gesetzt hat); Drittlandbezug möglich. Produktivstand, Unternehmen und Sitz je Dienst sowie die Drittlandgrundlage sind nicht bewertet — bis dahin nicht genehmigt |
| KI-Anbieter: **Google Gemini Developer API (`gemini_generate`, Paid Tier 1)** — geschäftliches Google-Cloud-Rechnungskonto / dediziertes CENTRIC-Projekt (Kennungen in internen Betreiberunterlagen, bestätigt `30.12.2026`); Ländertabelle DE: **Google Cloud EMEA Limited** (sofern keine abweichende Vereinbarung gilt; ältere Entwurfsverweise nennen auch Google Ireland Limited / Google LLC); Modelle: `gemini-3.5-flash-lite` (Stufe 1), `gemini-4-neon` (Stufe 2), `gemini-4-carbon` (Stufe 3); Standardalternative `gemini-4-hydrogen`. (Frühere Planungsoption Anthropic/Claude abgelöst; regionaler Vertex-/Cloud-Pfad nur als eigene spätere Alternative.) | Optionale KI-Assistenzfunktionen (19 BE-02-Funktionen: `53`, `54-F1` bis `54-F6`, `54-F8` bis `54-F18`, `55-F7A`; **`55-F7B` und `58` bleiben strikt lokal ohne externe KI**). Verarbeitungsort: **global (DPA § 10, inkl. USA, keine EU-Datenresidenz-Garantie / kein nachgewiesener EWR-only-Modus)**. **Kein Zero Data Retention (ZDR)**; im Regelfall **55 Tage Missbrauchsüberwachung** (mögliche menschliche Prüfung / gesetzliche Offenlegung; **keine 7-Tage-Löschzusage für Klarnamen**); **optionales Projektlogging in AI Studio AUS** (am `30.12.2026` bestätigt; bei Aktivierung 7/14/28/55 Tage); **kein Modelltraining auf Paid Services**; beschränkter Umfang K03 (nur synthetische oder wirksam anonymisierte Inhalte; keine Beschäftigtenkennungen, Gesundheitsrückschlüsse oder personenbezogenen Freitexte; menschliche Prüfung); Nutzlast im Standardmodus `global_pseudonymisiert` (HMAC-Aliase, **keine Gesundheits-, Diagnose-, Patienten- oder Bankdaten**); Grundlage: Gemini-Zusatzbedingungen (`23.03.2026`), **Processor DPA v10 (`07.05.2026`)**, **Diensteliste (`27.04.2026`, nennt Gemini API Paid Services)**, Anlage 3A § 7 (DPF/SCCs; Belegung konkreter Pfade offen); **DPA-§-11-Lücke:** Liste vom `12.12.2025` (`https://business.safety.google/subprocessors/`) deckt nur Workspace/Voice und RCS ab (**keine** Gemini-Developer-API-Zuordnung; Vertex-/Cloud-Liste nicht übertragbar; Empfänger/Länder/Fernzugriffe offen); interne Kalkulation `apiBudget: 8 / 20 / 35 €` sowie `+4 €` Zusatzpaket (BE-02 `2026-12-24`, Altversion `2026-12-21`: `apiBudget: null`) | **nicht aktiv / nicht live, nicht genehmigt** (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_AVV_DATUM` nicht befüllt; `[OFFEN: Rechnungsbeleg, Annahmedatum und DPA-§-11.2-Liste]`). Produktiver Transfer identifizierbarer Beschäftigtendaten derzeit **nicht freigabefähig**. Vor Aktivierung mit Kundendaten: **DPA-§-11-Lücke** / konkrete Empfänger- & Transferpfade klären, `CENTRIC_KI_AVV_DATUM` ohne erfundenes Datum dokumentieren, W-KI-01A (`store: false` nicht an `:generateContent`) und BE-10A (F9 KI nur `leitung`/`planer`) bereits umgesetzt (im Zweig integriert), `ki-verordnung-intelligence.md` und Vorab-Kundeninformation |
| Externes Speicherziel des restic-Repositorys der Ablagesicherung | verschlüsselte Sicherungen | nicht eingerichtet (das Repository liegt auf dem Produktionsserver, geprüft 10.12.2026); vor einer Einrichtung Anlage 2 ergänzen — bis dahin nicht genehmigt |
| Überwachung und Alarm (Webhook, Totmannschalter) | Betriebsmeldungen ohne Beschäftigtendaten | interne Sicherungsalarmierung (`sicherung-alarm.mjs`, `*/15`-Lauf und ergänzender Abrufweg) seit 30.12.2026 über IONOS-SMTP an interne Betreiberpostfächer live (4/4 Testmails bestätigt); Resend-Hostprüfer aus, kein externer Alarm-Drittdienst [ZU_KLAEREN: B-09 weitergehende allgemeine Störungsalarmierung (Webhook, Totmannschalter)] |

Kein Unterauftragsverarbeiter: Die Entwicklungswerkzeuge **Claude Code (Anthropic)** und **Google Antigravity (Google)** werden ausschließlich zur Entwicklung der Software eingesetzt, nicht zur Verarbeitung von Kundendaten; nach Betreiberangabe werden damit nur synthetische Daten bearbeitet. Die Entwicklungswerkzeuge sind strikt von der produktiven KI-Verarbeitung (Google Gemini Developer API Paid Services) getrennt. [ZU_KLAEREN: B-10 Wer hat Zugriff auf den Produktionsserver? Wartungs- und Entwicklungszugriffe werden vor der Verarbeitung echter Beschäftigtendaten geregelt (Maßnahme T-24).]

---

# Anlage 3 — Aktive Module und Datenfelder

| Modul | Besonderheit | Freigabestatus |
|---|---|---|
| Kernplanung | Person, Dienst, Plan, Qualifikation | [vom Kunden festzulegen] |
| Zeiterfassung und Stempeluhr | Stempelereignisse; Standortprüfung nur wenn eingeschaltet | [vom Kunden festzulegen; Mitbestimmung und DSFA-Screening] |
| Abwesenheiten | Art 9 möglich, Freitext minimieren | [vom Kunden festzulegen] |
| Wachbuch und Objektberichte | Drittpersonen möglich; Aufbewahrung nicht festgelegt | Modulstatus und Fachabnahme offen |
| Pflege, Bereitschaft und weitere Fachmodule | Fachattribute, Schutzdaten | Fachabnahme offen |
| Mitteilungen per E-Mail und Push | externe Dienstleister | nur nach Anlage 2 |
| Intelligence (KI, Google Gemini Developer API Paid Services) | derzeit keine Live-Verarbeitung (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_KI_AVV_DATUM` nicht befüllt); nur pseudonymisierte Fakten, keine Gesundheits-/Diagnose-/Patienten-/Bankdaten; keine autonome Entscheidung (BE-10B Variante A); W-KI-01A (`store: false` entfernt) und BE-10A (F9 KI nur `leitung`/`planer`) umgesetzt (im Zweig integriert) | nicht aktiv |
