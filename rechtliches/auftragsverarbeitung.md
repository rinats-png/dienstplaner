# Vertrag zur Auftragsverarbeitung nach Artikel 28 DSGVO

**Status: ENTWURF — interner Entwurf, derzeit nicht in der Anwendung angezeigt (`src/rechtstexte-anzeige.js`; auf Anfrage zur Prüfung erhältlich). Eine vertragliche Einbeziehung hat nicht stattgefunden; bitte nicht unterzeichnen.** Funktion: Vertragsmuster nach Art. 28 DSGVO für künftige Kunden. Es wird Kunden nicht als verbindliche Vertragsgrundlage angeboten. Revision R3.9, Stand 01.01.2027 (R3.6: 2026-12-30, R3.5: 2026-12-28, R3.4: 2026-12-22, R3.3: 2026-12-19, R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe (interne Betreiberprüfung in eigener Verantwortung; Budget für freiwillige externe Prüfungen dauerhaft 0,00 €). Maßnahmen und Dienstleister sind nur so beschrieben, wie sie im Quelltext, in Betreiberunterlagen oder in den Betreiberangaben bis zum 01.01.2027 belegt sind; alles andere ist als „nicht belegt“ bzw. als offene Anforderung ausgewiesen. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben, die der Betreiber liefern oder entscheiden muss; solange eine solche Marke steht, ist der Text nicht veröffentlichungsreif. Felder des Kunden stehen als `[vom Kunden auszufüllen: …]`. Offene Rechtsfragen für die persönliche Betreiber-Abschlussprüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Die TOM-Anlage ist die Kurzfassung von `tom-register.md`.

Diese Vertragsvorlage gilt erst nach Vereinbarung mit dem jeweiligen Verantwortlichen. Vor dem ersten Einsatz mit echten Daten sind die tatsächlich beauftragten Module, Weisungen und Anlagen je Betrieb festzuhalten.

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

(5) CENTRIC verarbeitet Auftragsdaten ausschließlich für den vereinbarten Zweck. Eigene Werbung oder Modelltraining mit diesen Daten sind ausgeschlossen. Betriebliche Statistiken bleiben an die Weisung und die Rollen des jeweiligen Betriebs gebunden. Betriebsübergreifende Vergleiche setzen eine freiwillige, widerrufliche Teilnahme und wirksame Anonymisierung voraus. Ein Widerruf beendet die künftige Teilnahme. Aus den Ergebnissen darf kein Rückschluss auf Personen oder einzelne Betriebe möglich sein.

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

Zugriffe werden nur im erforderlichen Umfang vergeben und beendet. Mit der Verarbeitung betraute Personen müssen vor dem Zugriff zur Vertraulichkeit verpflichtet sein oder einer gesetzlichen Verschwiegenheitspflicht unterliegen. Den administrativen Zugriff auf Kundendaten hat bei CENTRIC ausschließlich der Inhaber persönlich, soweit der jeweilige Auftrag und die Berechtigung dies erlauben. Weitere interne Administratoren, externe Entwickler und Vertrauenspersonen erhalten keinen solchen Zugriff. Der Vertretungszugang WR-4 bleibt ausgeschaltet. Technische Dienstleister sind für ihre jeweilige Aufgabe gesondert zu beurteilen.

## § 5 Technische und organisatorische Maßnahmen

(1) Der Auftragsverarbeiter trifft die Maßnahmen nach Art. 32 DSGVO gemäß **Anlage 1**.

(2) Er darf sie fortentwickeln, solange das Schutzniveau nicht unterschritten wird; wesentliche Änderungen werden dokumentiert und auf Verlangen mitgeteilt.

(3) Maßnahmen, die in Anlage 1 als „nicht belegt“ oder „nicht vorhanden“ ausgewiesen sind, sind keine zugesagte Eigenschaft.

## § 6 Unterauftragsverarbeiter

(1) Die Parteien halten je Betrieb in Anlage 2 für jeden tatsächlich benötigten Dienst die Genehmigungsart, den Umfang und den Beginn der Genehmigung in Textform fest. Die Aufnahme in die Übersicht allein erteilt keine Genehmigung. Bei besonderer Genehmigung bedarf jeder Einsatz der vorherigen schriftlichen Freigabe. Bei allgemeiner schriftlicher Genehmigung gilt Absatz 2.

(2) Bei allgemeiner schriftlicher Genehmigung kündigt CENTRIC neue oder ersetzte Unterauftragsverarbeiter mindestens 28 Tage vor dem vorgesehenen Einsatz in Textform an. Die Nachricht benennt Unternehmen, Aufgabe, Datenarten, Länder, Übermittlungsgrundlage, geplanten Beginn und Widerspruchsweg. CENTRIC erinnert 14 und 3 Tage vor dem Einsatz. Bei begründetem Widerspruch suchen die Parteien vor Einsatz eine tragfähige Lösung. Andernfalls kann jede Seite den betroffenen Vertragsteil kündigen. Soweit eine Einzelgenehmigung vereinbart ist, bleibt diese vor dem Einsatz erforderlich.

(3) Der Auftragsverarbeiter verpflichtet jeden Unterauftragsverarbeiter vertraglich auf dieselben Datenschutzpflichten und haftet für dessen Pflichterfüllung.

## § 7 Ort der Verarbeitung und Drittländer

(1) Anwendung und Datenbestand liegen auf einem virtuellen Server der IONOS SE; der Produktionsserver steht nach Betreiberangabe in Spanien (EU). Der Abschluss der Vereinbarung zur Auftragsverarbeitung am 09.12.2026 wurde laut Betreiber-/Kontobeleg im Kundenkonto bestätigt (Version 1.4, Stand 10/2026). Für die externe Sicherung weist das Verwaltungsportal nach Betreiber-/Portalsichtung einen europäischen Zugang aus. Anlage 2 ordnet die bestätigten Dienste zu. Der Portalzugang belegt keine Speicherregion für Sicherungskopien.

(2) Eine Übermittlung in Drittländer oder an internationale Organisationen setzt eine dokumentierte Weisung und die Voraussetzungen der Art. 44 ff. DSGVO voraus. Der Serverstandort allein belegt keine Beschränkung von Support- und Konzernzugriffen auf den EWR. Die dienstbezogenen Nachweise stehen in Anlage 2.

(3) Optionale Dienste erfordern vor ihrem Einsatz die Genehmigung nach § 6 und die Prüfung des konkreten Übermittlungswegs. Für freigegebene Assistenzaufgaben kann CENTRIC auf dokumentierte Weisung erforderliche Klarnamen an die bezahlte Gemini Developer API von Google übermitteln. Krankheits- und Gesundheitsdaten einschließlich entsprechender Rückschlüsse sind ausgeschlossen. Die zuständige Person prüft Vorschläge und entscheidet selbst. Eine autonome Personalentscheidung ist ausgeschlossen. Die Speicherung über die Interactions API bleibt aus. Zur Missbrauchskontrolle kann Google Eingaben und Antworten bis zu 55 Tage aufbewahren und durch Menschen prüfen lassen. Die bezahlten Inhalte werden nach den Dienstbedingungen nicht für allgemeines Modelltraining verwendet. Der Vertrag für den bezahlten Dienst bezieht den Google-Auftragsverarbeitungszusatz ein. Der belegte Beginn der Nutzung des bezahlten Google-Dienstes am 30.12.2026 ist kein gesondertes Annahmedatum. [OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.] Eine ausschließliche Verarbeitung im EWR ist nicht zugesichert. Vor einer Übermittlung sind Kundenautorisierung, Rechtsgrundlage, Schutzmaßnahmen und gegebenenfalls die Übermittlungsgrundlage für den konkreten Empfänger zu dokumentieren. Hinweis zur internen Kostenkalkulation (BE-02 `2026-12-24`, nicht live): `apiBudget: 8 / 20 / 35 €` je Stufe sowie `+4 €` Zusatzpaket; historische Altversion `2026-12-21`: `apiBudget: null`.

## § 8 Unterstützung

(1) Der Auftragsverarbeiter unterstützt den Verantwortlichen angemessen bei Anträgen betroffener Personen (Art. 15 bis 22 DSGVO) und bei Pflichten nach Art. 32 bis 36 DSGVO, einschließlich Datenschutz-Folgenabschätzung (Art. 28 Abs. 3 lit. e und f). Die Anwendung stellt dafür eine Auskunftsausgabe je Person, eine Vollausgabe des Betriebsbestands und Sperr-, Korrektur- und Löschwege bereit (`data-act-wechsel-export.md`).

(2) Anträge, die unmittelbar bei ihm eingehen, leitet der Auftragsverarbeiter unverzüglich an den Verantwortlichen weiter und beantwortet sie nicht selbst, soweit er nicht selbst verantwortlich ist.

## § 9 Verletzungen des Schutzes personenbezogener Daten

(1) Bei einer Verletzung des Schutzes personenbezogener Daten informiert CENTRIC den Verantwortlichen unverzüglich nach Bekanntwerden über den je Betrieb vereinbarten Datenschutzkontakt. CENTRIC übermittelt die bekannten Angaben zu Art, Umfang, Folgen, Ansprechpartner und Abhilfe und ergänzt fehlende Informationen ohne unangemessene Verzögerung. Sicherheitsvorfälle meldet der Kunde gesondert an info@centric-dienstplanung.de.

(2) Für die Erstinformation gilt intern das Ziel von 24 Stunden ab Bekanntwerden. Dieses Ziel gibt keine Wartezeit und keine vertragliche Höchstfrist vor. Betriebswarnungen und Wartungsmitteilungen ersetzen die Meldung nach Absatz 1 nicht.

(3) Die Meldung an Aufsichtsbehörde und Betroffene liegt beim Verantwortlichen; die Unterstützungspflicht bleibt.

## § 10 Nachweise und Kontrollen

(1) Der Auftragsverarbeiter stellt alle erforderlichen Informationen zum Nachweis der Pflichten aus Art. 28 DSGVO bereit und ermöglicht Überprüfungen einschließlich Inspektionen durch den Verantwortlichen oder einen beauftragten Prüfer und trägt dazu bei (Art. 28 Abs. 3 lit. h DSGVO).

(2) Der Verantwortliche kündigt regelmäßige Prüfungen 28 Tage im Voraus an. Die Parteien nutzen vorrangig digitale Nachweise und stimmen bei Bedarf eine Prüfung vor Ort ab. Bei einem konkreten Anlass wie einer Datenschutzverletzung, einem begründeten Verdacht oder einer behördlichen Anordnung sind kurzfristige Kontrollen möglich. Die Beteiligten schützen Informationen anderer Kunden und verpflichten Prüfer zur Verschwiegenheit. Das gesetzliche Prüfungsrecht bleibt uneingeschränkt.

(3) Prüfungen sind verhältnismäßig, wahren die Vertraulichkeit anderer Kunden und Geschäftsgeheimnisse (Einsicht in geeigneter Form, z. B. Berichte, Auszüge, begleitete Einsicht) und stören den Betrieb nicht unangemessen. Vorgelegte Prüfberichte und Zertifikate Dritter können zunächst genügen, ersetzen das gesetzliche Kontrollrecht aber nicht.

## § 11 Rückgabe und Löschung

(1) Nach Abschluss der Verarbeitung gibt der Auftragsverarbeiter die Daten nach Wahl des Verantwortlichen heraus oder löscht sie, soweit keine Rechtspflicht zur Speicherung besteht (Art. 28 Abs. 3 lit. g DSGVO).

(2) Ab Vertragsende ist für 30 Kalendertage Lesen und Export vorgesehen. Der Betreiber kann auf begründeten Antrag je Vorgang einmal persönlich eine kostenlose Verlängerung um bis zu 14 Tage bewilligen. Sie eröffnet keinen Schreibzugriff. Für jeden Betrieb werden Berechtigte namentlich festgelegt. Eine berechtigte Person und die Bestätigung über einen zweiten Kontaktweg sind für die Vollausgabe erforderlich. Der Betreiber stellt sie bevorzugt in CENTRIC, ersatzweise als verschlüsseltes Archiv über einen getrennt abgesicherten Weg bereit. Die Beteiligten dokumentieren Empfänger und Übergabe je Betrieb. Soweit Kapitel VI der Verordnung (EU) 2023/2854 gilt, bleiben die gesetzlichen Wechselrechte einschließlich mindestens 30 Kalendertagen für den Abruf nach Ende der Übergangsfrist gewahrt. Ab 12.01.2027 beträgt das Wechselentgelt in diesem Anwendungsbereich 0,00 Euro.

(3) Der benannte Vertragsempfänger erhält Mitteilungen bei Eingang der Kündigung und zum wirksamen Vertragsende, 14 und 3 Tage vor dem jeweils wirksamen Exportende, 7 Tage vor der tatsächlich zulässigen Löschung und nach ihrem Vollzug. Bei einer Verlängerung oder Sperre sind ausstehende Termine neu zu bestimmen. Eine Löschbestätigung setzt die dokumentierte Durchführung voraus. Ziel für die Löschung aktiver Daten ist Tag 60. Laufende Wechsel-, Rückgabe- und Abruffristen, dokumentierte Weisungen, gesetzliche Aufbewahrung und Löschsperren gehen vor. Isolierte Sicherungen laufen nach dem belegten Sicherungszyklus aus. Nach einer Wiederherstellung sind vor erneuter Nutzung wirksame Löschungen und Sperren erneut anzuwenden. Die Frist für aktive Daten ist keine Zusage für sämtliche Sicherungskopien. Die tatsächliche Durchführung ist je Datenklasse nachzuweisen.

(4) Auf Anfrage bestätigt der Auftragsverarbeiter durchgeführte Löschungen in Textform und nennt begründete Ausnahmen.

## § 12 Haftung, Rangfolge, Schluss

Art. 82 DSGVO bleibt unberührt. Die Haftungsregelung ist mit AGB § 8 abzustimmen (Prüfpunkt der persönlichen Betreiber-Abschlussprüfung; ohne externe Beauftragung). Bei Widerspruch geht dieser Vertrag dem Hauptvertrag hinsichtlich der Auftragsverarbeitung vor. Es gilt deutsches Recht, soweit zulässig. Abschluss und Vertretungsbefugnis: Für den Auftragsverarbeiter unterzeichnet die oben genannte natürliche Person; die Vertretungsbefugnis des Verantwortlichen bestätigt der Kunde bei Unterzeichnung.

---

# Anlage 1 — Technische und organisatorische Maßnahmen (Kurzfassung)

Diese Anlage beschreibt dokumentierte Maßnahmen und Grenzen. Den Nachweis der tatsächlichen Umsetzung je Verfahren enthält das TOM-Register, soweit vorhanden.

## 1. Pseudonymisierung und Verschlüsselung (Art. 32 Abs. 1 lit. a)

- Übertragung über TLS; HSTS ist in der Caddy-Vorlage gesetzt. Ein externer TLS- und Header-Test der Produktivdomains liegt nicht vor.
- Zugangscodes liegen nur als HMAC-SHA-256 mit serverseitigem Pfeffer vor, Vergleich zeitkonstant; Sitzungsschlüssel nur als SHA-256-Hash; Passwörter persönlicher Konten als scrypt-Hash.
- Die Herkunftsadresse wird in der Anwendung nur als pseudonymisiertes Kürzel verarbeitet; das Kürzel bleibt personenbezogen und ist nicht anonym. Nach dem Quelltext wird es als HMAC-SHA-256 mit einem aus dem Serverschlüssel abgeleiteten Schlüssel gebildet (`server/lib/schutz.mjs`). Das gilt nicht für Zugriffs- oder Betriebsprotokolle des Reverse-Proxys (Caddy), des Containers oder des Hosters: Die Repo-Vorlage sieht kein Caddy-Zugriffsprotokoll vor; laut interner Prüfung (BE-04/BE-13 Nr. 12) schreibt der laufende Reverse-Proxy (Caddy) jedoch JSON-`INFO`-Protokolle auf `stdout`. Welche Einzelfelder (inkl. Roh-IP) protokolliert werden und wie lange Proxy- und Hoster-Protokolle aufbewahrt bzw. rotiert werden, ist nicht belegt. [OFFEN: Für Proxy, Container und Hoster je Ebene Felder einschließlich Roh-IP, Zugriffsrollen, Rotation und tatsächliche Löschfrist dokumentieren.]
- Standortprüfung (nur bei Aktivierung im Betrieb): Die Standortprüfung beim Stempeln speichert laut Quelltext nur das Ergebnis (`innerhalb`, `ausserhalb`, `nicht_bewertbar`), die Abstandsklasse und — ausschließlich am Betriebsstandort, nicht an einem Einsatzort — die grob gerundete Entfernung, dazu die Messgenauigkeit und den Prüfort (sowie im Modus `pflicht` ggf. die Markierung `ORT_PRUEFEN`). Fehlt oder scheitert die Position, speichert der Server nur den Grund als Code (`aussendienst`, `pruefung_aus`, `keine_position`, `keine_freigabe`, `timeout`, `nicht_verfuegbar`, `einsatzort_ungueltig`, `ungueltige_koordinate`, `ungueltige_genauigkeit`, `kein_referenzort`, `keine_koordinate_am_referenzort`, `radius_ungueltig`, `genauigkeit_zu_schlecht`) — keine Koordinate, keine Rohkoordinate. Auf dem Gerät werden Stempelereignisse (online und offline, bei aktiver Prüfung vorübergehend mit Koordinate) lokal zwischengespeichert, bis der Server quittiert oder ablehnt; beim Abmelden entfernt eine 24-Stunden-TTL bzw. die Option für geteilte Geräte nur Koordinate und Positionsgrund (`src/stempelpuffer.js`), der wartende Stempel selbst bleibt erhalten. Ein Nachweis durch Netzwerk-, Fehlerlog- und Sicherungsprüfung am laufenden System liegt nicht vor.
- Ruhende Daten: Dateien auf dem Server mit restriktiven Dateirechten und gehärtetem Container; die Anwendung verschlüsselt sie nicht zusätzlich. Eine Datenträgerverschlüsselung durch den Hoster ist nicht belegt.

## 2. Vertraulichkeit (Art. 32 Abs. 1 lit. b)

- Zutritt: Der Anbieter betreibt keine eigenen Serverräume; Betrieb auf Infrastruktur des Unterauftragsverarbeiters (IONOS VPS Linux L+, Produktionsserver laut übermitteltem Prüfvermerk in Spanien). Mit IONOS besteht nach übermitteltem Prüfvermerk seit dem 09.12.2026 ein Vertrag zur Auftragsverarbeitung (Version 1.4, Stand Oktober 2026; Anhang 1 Abschnitt 2 Mail Basic, Abschnitt 7 VPS und Cloud Backup; Anhang 2 Version 4.6, Stand November 2026). Für die Infrastruktur liegt die gesonderte Maßnahmenbeschreibung von IONOS (`DE_AVV_TOM_v1.0.pdf`, Stand 11.07.2022, mit Altverweis auf STRATO in Ziff. 5) vor. Laut Ziffer 8.2 des IONOS-Vertrags ist diese Beschreibung ausdrücklich nicht Vertragsbestandteil. Zertifizierungen von IONOS gelten nicht als Zertifizierungen des Auftragsverarbeiters. [ZU_KLAEREN: B-12 Verbindliche TOM-Nachweise und ISO-27001-Bestätigung für die gebuchten Dienste sowie offene Antworten zu Q1, Q6 und Q8.]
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
- Sicherung beim Hoster: IONOS Cloud Backup (Acronis, Tarif `Starter 100`, Speicherregion Europa) sichert nach übermitteltem Prüfvermerk (Stand 28./29.12.2026) einen ausgewählten Ordner inkrementell und AES-256-verschlüsselt (automatischer Lauf am 29.12.2026 dokumentiert; kein vollständiges Serverabbild und keine vollständige inhaltliche Abdeckung). Aufbewahrung als zwei getrennte Mechanismen: 14 vorgehaltene Sicherungsversionen und separat 14 Tage unveränderlicher Speicher im Governance-Modus (14 verschlüsselte Wiederherstellungspunkte vom 16. bis 29.12.2026 dokumentiert). Daraus folgt weder eine garantierte endgültige Löschung nach 14 Tagen noch pauschal nach 28 Tagen. Schlüsselverfügbarkeit und vollständige Wiederherstellbarkeit sind nicht nachgewiesen und werden nicht zugesagt (OP-02/OP-03). Die grundsätzliche technische Einschränkbarkeit des Acronis-Supportzugriffs ist laut Anbieterdokumentation bestätigt; konkrete Auswirkungen auf Panel-Einstieg, Sicherung und Wiederherstellung sind offen (Q7). [ZU_KLAEREN: B-13 Verbindliche geografische Speicher- und Replikatstandorte (Q4), maximale endgültige Löschdauer inkl. Replikaten (Q5), Auswirkungen der Supportzugriffseinschränkung (Q7) sowie OP-02/OP-03-Schlüssel- und Wiederherstellungsnachweis.]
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
- Sicherungen: Schlüsselverfügbarkeit und vollständige Wiederherstellbarkeit nicht nachgewiesen (OP-02/OP-03); verbindliche geografische Zuordnung von Sicherungs- und Replikatstandorten (Q4) sowie maximale endgültige Löschdauer (Q5) offen.
- Für den Hoster liegt eine gesonderte Maßnahmenbeschreibung vor. Den verbindlichen Geltungsbereich für die eingesetzten Dienste weist Anlage 2 erst nach Bestätigung aus.
- Löschlauf: Produktivmodus nicht belegt.
- Protokolle von Proxy und Hoster: Inhalt und Fristen nicht belegt.

---

# Anlage 2 — Unterauftragsverarbeiter

Die Vereinbarung mit IONOS SE vom 09.12.2026 (Version 1.4, Stand Oktober 2026; übermittelter Prüfvermerk) ordnet Mail Basic dem Abschnitt 2 und VPS sowie Cloud Backup dem Abschnitt 7 von Anhang 1 zu. Anhang 2 (Version 4.6, Stand November 2026) nennt die nachstehenden vier EU-gelisteten Dienstleister; eine ausschließliche EU-Verarbeitung oder Vollständigkeit sämtlicher Zugriffspfade wird daraus nicht abgeleitet. Die Webmail-Nutzung für das CENTRIC-Postfach wurde am 01.01.2027 bestätigt. **Hinweis zu Fristen (OP10-10):** Ziffer 10.4 des IONOS-AVV sieht eine 14-tägige Einspruchsfrist nach Zugang der Änderungsinformation aus sachlichem Grund vor; die Vereinbarkeit mit der kundenseitigen 28-Tage-Ankündigungsfrist ist dokumentiert offen und wird hierdurch nicht geändert. [OFFEN: IONOS-Antwort zu den verbleibenden 8 Fragen (Q1–Q8, versandt 29.12.2026 00:02 MEZ): Q1 Vertragskette (Art. 28 Abs. 2/4, Ziff. 1.1/4.1) & Ziff.-10.4-Abgleich, Q2 übrige Verarbeitungs-/Log-/Replikatländer, Q3 Drittland-/Supportzugriffe (Ziff. 4.3), Q4 geografische Acronis-Standorte inkl. Replikate, Q5 maximale Löschdauer inkl. Replikate (Ziff. 5.7/Governance), Q6 praktische Anwendung von Ziff. 12.6, Q7 Auswirkungen der Supportzugriffseinschränkung, Q8 besondere Datenkategorien nach Art. 9 DSGVO.] Vor Einsatz je Zeile ergänzen [vom Kunden zu bestätigen: Dienst, Umfang, Genehmigungsart, Datum, berechtigte Person und Fassung der Weisung].

| Unternehmen | Leistung | Ort | Stand |
|---|---|---|---|
| IONOS SE | virtueller Server (`VPS Linux L+`), Betrieb der Serverinfrastruktur; E-Mail-Postfach (Mail Basic); Cloud Backup (`Starter 100`) | Produktionsserver in Spanien (EU) laut übermitteltem Prüfvermerk | AVV V1.4 (10/2026) geschlossen am 09.12.2026 (übermittelter Prüfvermerk); Q1–Q8 offen |
| Arsys Internet S.L.U. (Spanien) | VPS-Plattform, Betrieb, Support und Backup-Integration (Anhang 2 Nr. 24, V4.6) | Spanien (EU-Mitgliedstaat laut Anhang 2 V4.6; keine ausschließliche EU-Zusage) | Unterauftragnehmer von IONOS |
| Acronis Germany GmbH | Cloud Backup, Plattformbetrieb und Support (Anhang 2 Nr. 25, V4.6) | München, Deutschland. Anhang 2 weist einen EU-Mitgliedstaat als Verarbeitungsort aus; Speicherregion Europa. [ZU_KLAEREN: B-13 Verbindliche geografische Speicher- und Replikatstandorte (Q4) sowie maximale Löschdauer (Q5).] | Unterauftragnehmer von IONOS |
| 1&1 Mail & Media GmbH | Mail Basic, SMTP-Versand und Kontaktpostfach nach Anhang 1 Abschnitt 2 und Anhang 2 Nr. 13 (V4.6) | Montabaur, Deutschland. Verarbeitungsort laut Liste in der EU (keine ausschließliche EU-Zusage) | Unterauftragnehmer von IONOS |
| Open-Xchange GmbH | Bereitstellung von Webmail für Mail Basic nach Anhang 2 Nr. 14 (V4.6) | Olpe, Deutschland. Verarbeitungsort laut Liste in der EU (keine ausschließliche EU-Zusage) | Aktiver Unterauftragnehmer von IONOS (Webmail-Zugriff am 01.01.2027 bestätigt; übermittelter Prüfvermerk) |

Das restic-Repository der Ablagesicherung lag laut Konfigurationsprüfung vom 10.12.2026 auf dem Produktionsserver (Abweichung zur älteren S3-/Object-Storage-Beschreibung in `docs/BETRIEB-SICHERUNG-KONZEPT.md`; tatsächlicher Produktivstand ist abschließend zu verifizieren, B-13). Ein weiterer externer Dienstleister ist dafür derzeit nicht belegt eingebunden.

Für optionale Dienste gelten dieselben Voraussetzungen. Die technische Verfügbarkeit ersetzt keine Genehmigung.

| Unternehmen | Leistung | Stand |
|---|---|---|
| Resend, Inc. (USA) | Versand von Systemmails; übermittelt würden Empfängeradresse, Betreff (enthält Betriebsnamen) und Inhalt der Hinweismail | **nicht eingesetzt.** Der Weg ist im Quelltext nur konfigurierbar (Vorgabe aus) und schließt sich mit dem eingerichteten SMTP-Weg über IONOS aus; die Produktion versendet laut Betriebsunterlagen (03./04.12.2026) über IONOS. Vor einem Einsatz Vertrag, Region und Drittlandgrundlage klären — bis dahin nicht genehmigt |
| Push-Dienste der Browserhersteller (Google/FCM: `fcm.googleapis.com`, `android.googleapis.com`; Mozilla: `updates.push.services.mozilla.com`, `*.push.services.mozilla.com`; Apple: `web.push.apple.com`, `*.push.apple.com`; Microsoft: `*.notify.windows.com`, `*.wns.windows.com`) | Zustellung von Push-Hinweisen ohne Namen und Zeiten; der Dienst richtet sich nach dem Browser der Person | bei Aktivierung (nur wenn die Person Push einschaltet und der Betreiber Push-Schlüssel gesetzt hat); Drittlandbezug möglich. Produktivstand, Unternehmen und Sitz je Dienst sowie die Drittlandgrundlage sind nicht bewertet — bis dahin nicht genehmigt |
| Google Cloud EMEA Limited (Irland, vorbehaltlich abweichender Vereinbarung) | Gemini Developer API, bezahlte Assistenz nach § 7 Abs. 3 | Dienstbezogene Freigabe und Transferbewertung stehen aus. Keine Zusage einer ausschließlichen EWR-Verarbeitung. |
| Externes Speicherziel des restic-Repositorys der Ablagesicherung | verschlüsselte Sicherungen | nicht eingerichtet (das Repository liegt auf dem Produktionsserver, geprüft 10.12.2026); vor einer Einrichtung Anlage 2 ergänzen — bis dahin nicht genehmigt |
| Betriebswarnungen | Benachrichtigung ohne Beschäftigtendaten | E-Mail und Push gemäß bestätigtem Verarbeitungsweg. Belegt ist der SMTP-Sicherungsalarm. Die Kanäle sind getrennt nachzuweisen. |

Die Entwicklungswerkzeuge sind vom Kundendatenbetrieb getrennt. Es dürfen nur synthetische Beispiele verwendet werden. Die Zugriffsgrenzen nach § 4 gelten auch bei Wartung und Wiederanlauf.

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
| Intelligence | Nur je genehmigter Aufgabe und unter den Bedingungen des § 7 Abs. 3. Keine Krankheits- oder Gesundheitsdaten. | Freigabe und Schutzmaßnahmen je Betrieb in der Weisung dokumentieren. |
