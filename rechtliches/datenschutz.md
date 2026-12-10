# Datenschutzerklärung

**Status: ENTWURF — in der Anwendung öffentlich abrufbar, keine abschließende Fassung.** Funktion: Information nach Art. 13 DSGVO über die Verarbeitung, für die der Anbieter selbst verantwortlich ist; keine Einwilligung und kein Vertrag. Revision R3.1, Stand 2026-12-10 (R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe. Aussagen über den laufenden Betrieb sind nur dann wahr, wenn der Betreiber sie bestätigt; wo das nicht belegt ist, steht `[ZU_KLAEREN: …]`. Der Text beschreibt den Stand des Quelltexts und der Betreiberangaben vom 09.12.2026, nicht eine geprüfte Produktivumgebung. Den technischen Abgleich der Datenflüsse enthält `docs/legal/DATENFLUSSBERICHT.md` (Abschnitt „Abgleich 09.12.2026“).

Diese Erklärung ist bewusst in normalem Deutsch geschrieben (Art. 12 DSGVO: verständlich und leicht zugänglich).

## 1. Wer verantwortlich ist

    CENTRIC UG (haftungsbeschränkt) in Gründung, vertreten durch Rinat Schmidt
    Berliner Straße 49, 64839 Münster, Deutschland
    E-Mail: info@centric-dienstplanung.de

Die Gesellschaft ist nicht im Handelsregister eingetragen (Betreiberangabe 09.12.2026). Wer vor der Eintragung rechtlich Verantwortlicher ist, hängt vom Gründungsstand ab (§ 11 GmbHG, siehe `impressum.md`). [ZU_KLAEREN: Verantwortlichen im Gründungsstadium rechtlich bestätigen; genaue Schreibweise der Firma.]

Datenschutzbeauftragte Person: [ZU_KLAEREN: Benennungspflicht nach Art. 37 DSGVO und § 38 BDSG prüfen; wenn nicht bestellt, diesen Absatz sachlich streichen und nur die Kontaktstelle nennen]

Zuständige Datenschutzaufsicht: [ZU_KLAEREN: Behörde des Landes, in dem der Anbieter seinen Sitz hat; nach der Anschrift voraussichtlich Hessen — bestätigen]

## 2. Zwei Rollen, die auseinanderzuhalten sind

**Eigene Verantwortung.** Für die Website, Anfragen, Testzugänge, Vertrags- und Rechnungsdaten und unsere eigenen Sicherheitsprotokolle sind wir Verantwortlicher (Art. 4 Nr. 7 DSGVO). Dafür gilt diese Erklärung.

**Verarbeitung im Auftrag.** Dienstpläne, Arbeitszeiten, Abwesenheiten, Qualifikationen, Anträge und Mitteilungen eines Betriebs verarbeiten wir grundsätzlich im Auftrag des Betriebs auf Grundlage eines Vertrags nach Art. 28 DSGVO (`auftragsverarbeitung.md`). Der Betrieb legt Zwecke und Mittel fest und ist dafür Verantwortlicher. Die Einordnung folgt dem einzelnen Datenfluss, nicht der Datenbank als Ganzes.

Wenn Sie bei einem Betrieb beschäftigt sind, der CENTRIC einsetzt: Auskunfts-, Berichtigungs- und Löschanträge richten Sie an Ihren Arbeitgeber. Anträge, die bei uns eingehen, leiten wir an ihn weiter und unterstützen ihn nach dem Vertrag.

## 3. Aufruf der Website und der Anwendung

Beim Aufruf verarbeitet der Server Daten, die Ihr Gerät übermittelt: IP-Adresse, Zeitpunkt, aufgerufene Adresse, Statuscode, Datenmenge, Browser- und Betriebssystemkennung.

Zweck: Auslieferung, Stabilität, Fehlererkennung, Abwehr von Angriffen. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem sicheren Betrieb; Interessenabwägung ist zu dokumentieren).

Die Anwendung selbst rechnet mit der Herkunftsadresse nur über ein pseudonymisiertes Kürzel, um Anmeldeversuche zu bremsen. Ein solches Kürzel einer IP-Adresse ist eine Pseudonymisierung und bleibt personenbezogen; es ist nicht anonym. [ZU_KLAEREN: Berechnungsverfahren (geschlüsselter Hash) im Produktionsbild bestätigen.]

Ob der Reverse-Proxy (Caddy), der Container oder der Hoster daneben Zugriffsprotokolle mit der Roh-IP führen, ist aus dem Quelltext nicht belegt: [ZU_KLAEREN: tatsächlich protokollierte Felder je Ebene (Caddy, Container, Hoster) und Aufbewahrungsdauer je Protokoll]. Die Aussage „IP nur als pseudonymisiertes Kürzel“ gilt ausdrücklich nur für das Anwendungsprotokoll, nicht für Zugriffsprotokolle von Caddy, Container oder Hoster, die die Roh-IP enthalten können. [ZU_KLAEREN]

## 4. Anmeldung und Sitzung

Die Anmeldung erfolgt je nach Zugang mit einem Zugangscode oder mit persönlichem Konto (E-Mail-Adresse und Passwort; Passwörter liegen nur als gesalzener scrypt-Hash). Verarbeitet werden Prüfwerte, Sitzungsbezug und Rolle, Zeitpunkte und Missbrauchserkennungsdaten (Hash der Herkunft, Fehlversuche).

Rechtsgrundlagen je Zweck: Durchführung des Vertrags oder vorvertraglicher Maßnahmen bei natürlichen Vertragspartnern (Art. 6 Abs. 1 lit. b), sonst berechtigtes Interesse an Zugangssicherheit und Missbrauchsabwehr (lit. f); Art. 32 DSGVO ist die Sicherheitspflicht, keine eigene Rechtsgrundlage für Daten von Nutzerinnen und Nutzern.

Sitzungen enden nach dem Quelltext nach 12 Stunden (Betreiberzugänge nach 2 Stunden) und bei 30 Minuten Untätigkeit. [ZU_KLAEREN: Werte gegen die laufende Version bestätigen.]

Für Betreiberzugänge des Anbieters ist ein zweiter Faktor (TOTP) verpflichtend, sobald der Server als Produktion läuft; für den Verwalterschlüssel (Einrichtungsweg) ist er ab dem ersten eingerichteten Faktor Pflicht. Für Zugänge der Kundenbetriebe (Leitung, Planung, Beschäftigte, Betriebsrat) gibt es nach dem Quelltext keinen zweiten Faktor. [ZU_KLAEREN: Produktivstand von WP-32d und Einrichtung durch den Betreiber bestätigen.]

## 5. Endgeräte: Cookie, lokaler Speicher, Service Worker

Nach dem Quelltext können folgende Speicherungen auf Ihrem Gerät entstehen:

- ein Sitzungs-Cookie bei Anmeldung mit persönlichem Konto,
- ein Sitzungsschlüssel im Browser-Speicher (nur für die Dauer des Reiters; dauerhaft nur, wenn die Option „merken“ gewählt wird),
- ein Gerätepuffer für Stempelereignisse (IndexedDB oder lokaler Speicher), damit Stempeln ohne Netz nicht verloren geht,
- Service Worker und Cache der Web-App sowie, bei Einschalten, die Push-Anmeldung,
- Darstellungseinstellungen (z. B. hell/dunkel).

Ob diese Zugriffe nach § 25 Abs. 2 TDDDG unbedingt erforderlich sind oder eine Einwilligung nach § 25 Abs. 1 TDDDG brauchen, ist anhand einer vollständigen Speicherinventur zu dokumentieren. [ZU_KLAEREN: Inventur für Anwendung und Marketingwebsite; Drittdienste (Analyse, Einbettungen, Schriften, Chat) auf der Marketingwebsite.] Eine Aussage wie „kein Cookie-Hinweis nötig“ wird erst nach dieser Prüfung getroffen. Im Quelltext der Anwendung sind keine Werbe- oder Reichweitenmessdienste und keine Schriften von Drittanbietern gefunden worden; das gilt nicht automatisch für die Marketingwebsite.

## 6. Testzugang, Demo, Selbststart

Selbststart, öffentliche Selbstregistrierung und öffentlicher Demozugang sind im Quelltext per Voreinstellung ausgeschaltet. In der Produktion ist nach dem am 10.12.2026 geprüften Schalterstand der öffentliche Demozugang eingeschaltet; Selbststart und öffentliche Registrierung sind ausgeschaltet. Testbetriebe aus der Zeit, in der der Selbststart eingeschaltet war, sind noch gespeichert. Der Demozugang führt ohne Code in einen gemeinsamen Demobetrieb: Was dort eingegeben wird, speichert der Server, und andere Besucher des Demozugangs können es sehen. Bitte geben Sie dort keine echten Daten ein. [ZU_KLAEREN: Speicherdauer von Eingaben im Demobetrieb.]

Falls ein Testbetrieb angelegt wird, verarbeiten wir Betriebsname, Branche, Bundesland, optional E-Mail-Adresse, Zeitpunkte und Status. Zweck: Bereitstellung des Zugangs und Beantwortung vorvertraglicher Anfragen; Rechtsgrundlage Art. 6 Abs. 1 lit. b DSGVO bei natürlichen Personen, bei Ansprechpersonen eines Unternehmens regelmäßig lit. f (nach dokumentierter Abwägung).

Produktregel im Quelltext: 30 Tage Nutzung, danach 90 Tage Aufbewahrung, danach Löschung im täglichen Bereinigungslauf, soweit der Lauf eingeschaltet ist (Voreinstellung im Quelltext: an). Das ist eine Produktentscheidung, keine gesetzliche Frist. [ZU_KLAEREN: Erforderlichkeit der 90 Tage begründen; Betriebszustand des Bereinigungslaufs belegen; Wirkung auf Sicherungskopien.] Echte Beschäftigtendaten sollen im Test nicht eingegeben werden, bevor ein Vertrag nach Art. 28 DSGVO besteht; das ist ein Hinweis, keine technische Sperre.

## 7. Vertrag, Abrechnung, Anfragen

Firma, Rechnungsanschrift, Ansprechpersonen, Tarif, Laufzeit, Rechnungs- und Zahlungsdaten. Rechtsgrundlagen je Vorgang: Art. 6 Abs. 1 lit. b (Vertrag mit natürlichen Personen), lit. c i. V. m. steuer- und handelsrechtlichen Aufbewahrungspflichten, lit. f (Vertrag mit Unternehmen, Ansprechpersonen). Empfänger: [ZU_KLAEREN: Steuerberatung, Rechnungsdienstleister, Zahlungsdienst]. Aufbewahrungsfristen nach Belegart: [ZU_KLAEREN: durch Steuerberatung bestätigen; siehe `loeschkonzept.md`].

## 8. Beschäftigtendaten im Auftrag

**Derzeitiger Stand (Betreiberangabe 09.12.2026):** Echte Beschäftigtendaten von Kundenbetrieben liegen in der Anwendung nicht vor, und es besteht noch kein Vertrag zur Auftragsverarbeitung mit einem Kunden. Angaben aus Testzugängen und Eingaben im öffentlichen Demozugang können von Interessenten stammen (Abschnitt 6). Dieser Abschnitt beschreibt, wie die Anwendung solche Daten verarbeitet; er wird erst mit dem ersten Vertrag nach Art. 28 DSGVO praktisch.

Dienstplan, Schichten, Zeiterfassung, Stempelzeiten, Abwesenheiten, Qualifikationen, Anträge, Mitteilungen, Schutzangaben und modulbezogene Fachdaten werden im Auftrag des Betriebs verarbeitet. Der Betrieb bestimmt berechtigte Personen, Rechtsgrundlagen (z. B. § 26 BDSG, Art. 88 DSGVO, gesetzliche Pflichten, Betriebsvereinbarung — je nach Fall) und Fristen. Abwesenheitsgründe und Schutzangaben können Gesundheitsdaten nach Art. 9 DSGVO sein. Die Anwendung sieht kein Diagnosefeld vor; Freitextgründe sind trotzdem möglich und werden nach kurzer Frist entfernt (siehe `loeschkonzept.md`).

## 9. Standortprüfung beim Stempeln

Die Prüfung ist im Betrieb per Voreinstellung aus und nur nach Einschalten durch den Betrieb aktiv. Wenn aktiv, übermittelt das Gerät beim Stempeln einmalig eine Position; der Server vergleicht sie mit dem hinterlegten Einsatzort. Gespeichert wird nur das Ergebnis (innerhalb, außerhalb, nicht bewertbar), die grob gerundete Entfernung, die Messgenauigkeit und der Prüfort (Standort oder Einsatzort mit Bezeichnung). Fehlt die Position, wird nur der Grund als Code vermerkt (keine_freigabe, timeout, nicht_verfuegbar). Die Koordinate selbst wird nicht abgelegt und nicht weitergegeben — keine Koordinate, kein Verlauf (so beschreibt es der Quelltext, `server/lib/geo.mjs`). Auch diese Ergebnisse sind Kontrollinformationen über Beschäftigte. Die Prüfung ist nie Voraussetzung für die Arbeitszeitbuchung.

Der Betrieb muss Erforderlichkeit, Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) und gegebenenfalls eine Datenschutz-Folgenabschätzung prüfen (`dsfa-screening.md`). [ZU_KLAEREN: Nachweis durch Netzwerk-, Server- und Fehlerlogprüfung, dass keine Rohkoordinate persistiert wird; bis dahin nur als Quelltext-Angabe führen.]

## 10. Dienstleister, Speicherort, Drittländer

Hosting: Die Anwendung läuft auf einem virtuellen Server der IONOS SE; der Produktionsserver steht nach Betreiberangabe in Spanien (EU). Mit IONOS besteht nach Betreiberangabe seit dem 09.12.2026 ein Vertrag zur Auftragsverarbeitung (Version 1.4, Stand 10/2026, mit Anhang 1 Leistungsbeschreibungen und Anhang 2 Subunternehmen, Version 4.6). Nach dieser Angabe sind laut Anhang 2 für die genutzten Leistungen insbesondere eingebunden: Arsys Internet S.L.U. (Spanien; Plattform, Support, Backup-Integration), Acronis Germany GmbH (Cloud Backup), 1&1 Mail & Media GmbH (E-Mail) und Open-Xchange GmbH (Webmail, soweit genutzt). [ZU_KLAEREN: Version, Datum, Anhänge und Unterauftragnehmer an den Vertragsunterlagen prüfen.] Die Daten liegen als Dateien auf diesem Server; die Anwendung verschlüsselt ruhende Daten nicht zusätzlich, eine Datenträgerverschlüsselung durch den Hoster ist nicht belegt. [ZU_KLAEREN: technische und organisatorische Maßnahmen von IONOS noch zu ergänzen.]

Sicherungen: Neben den Sicherungen der Anwendung besteht eine externe Sicherung über IONOS Cloud Backup (Acronis); sie läuft nach Betreiberangabe regelmäßig erfolgreich. Die Speicherregion dieser Sicherung ist **nicht bestätigt**. [ZU_KLAEREN: Speicherregion der Acronis-Sicherung.] Eine vollständige Wiederherstellbarkeit aus dieser Sicherung ist nicht nachgewiesen und wird nicht zugesagt. Das verschlüsselte restic-Repository der Ablagesicherung liegt auf dem Produktionsserver selbst (Konfiguration am 10.12.2026 geprüft); ein externes Speicherziel dafür ist nicht eingerichtet.

E-Mail: Der Quelltext kennt zwei Versandwege, die einander ausschließen: das E-Mail-Postfach bei IONOS über SMTP (nur mit `CENTRIC_MAIL_WEG=smtp`) und die Schnittstelle des US-Dienstes Resend (nur mit gesetztem Resend-Schlüssel und ohne SMTP-Weg); ohne beides läuft ein Trockenlauf ohne Versand. Nach den Betriebsunterlagen (03./04.12.2026) ist in der Produktion der SMTP-Weg über das IONOS-Postfach eingerichtet und funktionsfähig; weil dieser Weg bei gesetztem Resend-Schlüssel nicht startet, ist Resend dort nicht eingesetzt. Empfänger der Mails ist damit der E-Mail-Dienst von IONOS (nach Betreiberangabe zu Anhang 2 des IONOS-Vertrags 1&1 Mail & Media GmbH). [ZU_KLAEREN: ob das genutzte E-Mail-Produkt Leistungsgegenstand des IONOS-Vertrags zur Auftragsverarbeitung ist (Anhang 1).] Mails enthalten nur einen Hinweis mit Link; der Betriebsname steht in Betreff und Fußzeile und geht damit an den Mailanbieter. Das Kontaktpostfach wird ausschließlich bei IONOS geführt und nicht an andere Anbieter weitergeleitet (Betreiberangabe 09.12.2026).

Push: Bei Einschalten durch die Person entsteht eine Anmeldung beim Push-Dienst des Browserherstellers (je nach Browser Google/FCM, Mozilla, Apple oder Microsoft; die im Quelltext vorgesehenen Hosts stehen in Anlage 2 des Auftragsverarbeitungsvertrags, bei Aktivierung); die Inhalte sind auf eine Verweismitteilung ohne Namen und Zeiten begrenzt. Nach den Betriebsunterlagen sind die Push-Schlüssel in der Produktion gesetzt; Anmeldungen von Geräten sind nicht belegt. [ZU_KLAEREN: Drittlandbewertung je Push-Dienst.]

Künstliche Intelligenz: Der Quelltext enthält Vorbereitungen (Gateway, Attrappe, Live-Stumpf), aber keine freigegebene Live-Anbindung. Es werden derzeit keine personenbezogenen Daten an einen KI-Anbieter übermittelt. [ZU_KLAEREN: Betreiberbestätigung; vor Aktivierung Anbieter, Region, Vertrag, Drittlandgrundlage und diese Erklärung ergänzen.]

Weitere Empfänger: Nach Betreiberangabe vom 09.12.2026 setzen wir keine Reichweitenmessung, keinen Zahlungsdienst, keine Kundenverwaltungssoftware und keinen Newsletterdienst ein. [ZU_KLAEREN: Überwachungs- und Alarmdienst, falls eingerichtet; Steuerberatung.] Übermittlungen in Drittländer erfolgen nur mit tauglicher Grundlage nach Art. 44 ff. DSGVO.

Entwicklungswerkzeug: Die Software wird mit dem KI-Werkzeug Claude Code der Anthropic entwickelt. Es ist ein Werkzeug der Entwicklung und kein Dienst, über den die Anwendung personenbezogene Daten verarbeitet; nach Betreiberangabe werden damit nur synthetische Daten bearbeitet. [ZU_KLAEREN: Wartungs- und Entwicklungszugriffe sind vor der Verarbeitung echter Beschäftigtendaten zu regeln.]

## 11. Speicherdauer

Konkrete Fristen und ihre Grundlagen stehen im Entwurf `loeschkonzept.md` und sind noch nicht freigegeben. Zur Ehrlichkeit des Ist-Stands: Der automatische Datenschutzlauf steht im Quelltext standardmäßig auf „vorschau“ (rechnet, berichtet, löscht nicht). Eine automatische produktive Löschung nach Fristen wird erst zugesagt, wenn der Betreiber den Modus „an“ belegt. [ZU_KLAEREN: Betriebsmodus.] Das 30-Tage-Anwendungsprotokoll wird im Quelltext regulär nur im Modus „an“ bereinigt.

Orientierung (Quelltext-Voreinstellungen, keine geprüften Rechtsfristen): Plan-, Zeit- und Stempeldaten mindestens 24 Monate Untergrenze; Stammdaten ausgeschiedener Personen 6 Monate, danach Anonymisierung; Abwesenheitsgründe 3 Monate; Anwendungsprotokoll 30 Tage; In-App-Sicherungen höchstens 90 Tage.

## 12. Ihre Rechte

Sie haben nach Maßgabe der Art. 15 bis 22 DSGVO Rechte auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch sowie, soweit eine Einwilligung vorliegt, auf deren Widerruf. Bei Datenverarbeitung im Auftrag eines Betriebs wenden Sie sich an diesen. Eigene Anliegen an uns: info@centric-dienstplanung.de oder an die Anschrift in Abschnitt 1. Sie können sich bei einer Datenschutzaufsichtsbehörde beschweren (Art. 77 DSGVO).

## 13. Änderungen

Diese Erklärung wird angepasst, wenn sich Funktionen, Dienstleister, Orte, Datenkategorien oder Rechtsgrundlagen ändern. Jede Fassung erhält Datum und Revisionsnummer. [ZU_KLAEREN: Ablage früherer Fassungen.]
