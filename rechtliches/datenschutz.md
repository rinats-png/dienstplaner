# Datenschutzerklärung

**Status: ENTWURF — in der Anwendung öffentlich abrufbar, keine abschließende Fassung.** Funktion: Information nach Art. 13 DSGVO über die Verarbeitung, für die der Anbieter selbst verantwortlich ist; keine Einwilligung und kein Vertrag. Revision R3.3, Stand 2026-12-19 (R3.2: 2026-12-11, R3.1: 2026-12-10, R3: 2026-12-09, R2: 2026-11-07). KI-gestützt vorbereiteter Arbeitsentwurf: keine Rechtsberatung, kein Kanzleigutachten, keine anwaltliche Prüfung, keine Rechtsfreigabe. Aussagen über den laufenden Betrieb gelten nur, soweit sie als Betreiberangabe ausgewiesen sind; technische Aussagen beschreiben den Quelltext-Stand dieser Revision, nicht eine geprüfte Produktivumgebung. Eine eckig geklammerte Marke „ZU_KLAEREN“ kennzeichnet nur noch Angaben, die der Betreiber liefern oder entscheiden muss; solange eine solche Marke steht, ist der Text nicht veröffentlichungsreif. Offene Rechtsfragen für die externe Prüfung stehen gesammelt in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`. Den technischen Abgleich der Datenflüsse enthält `docs/legal/DATENFLUSSBERICHT.md` (Abschnitt „Abgleich 09.12.2026“).

Diese Erklärung ist bewusst in normalem Deutsch geschrieben (Art. 12 DSGVO: verständlich und leicht zugänglich).

## 1. Wer verantwortlich ist

    Rinat Schmidt (die Gründung der CENTRIC UG (haftungsbeschränkt) ist in Vorbereitung)
    Berliner Straße 49, 64839 Münster, Deutschland
    E-Mail: info@centric-dienstplanung.de

Verantwortlich ist die oben genannte natürliche Person. Die Gründung der CENTRIC UG (haftungsbeschränkt) ist in Vorbereitung; diese Gesellschaft besteht noch nicht, ist nicht im Handelsregister eingetragen (Betreiberangabe 09.12.2026) und ist nicht Verantwortliche (siehe `impressum.md`). Wechselt der Verantwortliche, wird diese Erklärung angepasst. Kontaktstelle für Datenschutzfragen ist die E-Mail-Adresse oben.

Ansprechpartner für den Datenschutz ist der oben genannte Verantwortliche, Rinat Schmidt; Anfragen und Meldungen gehen an die E-Mail-Adresse oben. Er ist nicht als Datenschutzbeauftragter benannt; eine Datenschutzbeauftragte Person ist nicht bestellt (Betreiberangabe 11.12.2026).

Zuständige Datenschutzaufsicht ist nach dem Geschäftssitz in Münster (Hessen, Postleitzahl 64839; Betreiberangabe 11.12.2026) der Hessische Beauftragte für Datenschutz und Informationsfreiheit, Wiesbaden.

## 2. Zwei Rollen, die auseinanderzuhalten sind

**Eigene Verantwortung.** Für die Website, Anfragen, Testzugänge, Vertrags- und Rechnungsdaten und unsere eigenen Sicherheitsprotokolle sind wir Verantwortlicher (Art. 4 Nr. 7 DSGVO). Dafür gilt diese Erklärung.

**Verarbeitung im Auftrag.** Dienstpläne, Arbeitszeiten, Abwesenheiten, Qualifikationen, Anträge und Mitteilungen eines Betriebs verarbeiten wir grundsätzlich im Auftrag des Betriebs auf Grundlage eines Vertrags nach Art. 28 DSGVO (`auftragsverarbeitung.md`). Der Betrieb legt Zwecke und Mittel fest und ist dafür Verantwortlicher. Die Einordnung folgt dem einzelnen Datenfluss, nicht der Datenbank als Ganzes.

Wenn Sie bei einem Betrieb beschäftigt sind, der CENTRIC einsetzt: Auskunfts-, Berichtigungs- und Löschanträge richten Sie an Ihren Arbeitgeber. Anträge, die bei uns eingehen, leiten wir an ihn weiter und unterstützen ihn nach dem Vertrag.

## 3. Aufruf der Website und der Anwendung

Beim Aufruf verarbeitet der Server Daten, die Ihr Gerät übermittelt: IP-Adresse, Zeitpunkt, aufgerufene Adresse, Statuscode, Datenmenge, Browser- und Betriebssystemkennung.

Zweck: Auslieferung, Stabilität, Fehlererkennung, Abwehr von Angriffen. Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem sicheren Betrieb; Interessenabwägung ist zu dokumentieren).

Die Anwendung selbst rechnet mit der Herkunftsadresse nur über ein pseudonymisiertes Kürzel, um Anmeldeversuche zu bremsen. Ein solches Kürzel einer IP-Adresse ist eine Pseudonymisierung und bleibt personenbezogen; es ist nicht anonym. Nach dem Quelltext wird es als HMAC-SHA-256 mit einem aus dem Serverschlüssel (Pfeffer) abgeleiteten Schlüssel gebildet und auf 16 Hexzeichen gekürzt; ohne gesetzten Pfeffer fiele der Quelltext auf einen ungeschlüsselten SHA-256 zurück, der Pfeffer ist nach der Bereitstellungsanleitung Pflicht (`BEREITSTELLUNG.md`, `server/lib/schutz.mjs`).

Der Reverse-Proxy (Caddy) führt nach der am 11.12.2026 geprüften Serverkonfiguration kein Zugriffsprotokoll für die Websites; er schreibt nur ein Betriebsprotokoll, in dem einzelne Fehlermeldungen die Roh-IP enthalten können. Die Protokolle der Container (Anwendung und Caddy) sind der Größe nach auf drei Dateien zu je 10 MB begrenzt; eine Zeitfrist besteht dafür nicht. Daneben kann der Hoster für den Betrieb seiner Infrastruktur eigene Protokolle mit der Roh-IP führen; diese liegen außerhalb der Anwendung. Die Aussage „IP nur als pseudonymisiertes Kürzel“ gilt ausdrücklich nur für das Anwendungsprotokoll, nicht für diese Zugriffsprotokolle.

## 4. Anmeldung und Sitzung

Die Anmeldung erfolgt je nach Zugang mit einem Zugangscode oder mit persönlichem Konto (E-Mail-Adresse und Passwort; Passwörter liegen nur als gesalzener scrypt-Hash). Verarbeitet werden Prüfwerte, Sitzungsbezug und Rolle, Zeitpunkte und Missbrauchserkennungsdaten (Hash der Herkunft, Fehlversuche).

Rechtsgrundlagen je Zweck: Durchführung des Vertrags oder vorvertraglicher Maßnahmen bei natürlichen Vertragspartnern (Art. 6 Abs. 1 lit. b), sonst berechtigtes Interesse an Zugangssicherheit und Missbrauchsabwehr (lit. f); Art. 32 DSGVO ist die Sicherheitspflicht, keine eigene Rechtsgrundlage für Daten von Nutzerinnen und Nutzern.

Sitzungen enden nach dem Quelltext nach 12 Stunden (Betreiberzugänge nach 2 Stunden) und bei 30 Minuten Untätigkeit (`server/lib/sitzungen.mjs`).

Nach dem Quelltext ist für Betreiberzugänge des Anbieters ein zweiter Faktor (TOTP) verpflichtend, sobald der Server als Produktion läuft; für den Verwalterschlüssel (Einrichtungsweg) ist er ab dem ersten eingerichteten Faktor Pflicht. Für Kundenrollen mit erweiterten Rechten (Leitung, Planung, Sub-Planung und die Altrolle Kunde) ist nach dem Quelltext ebenfalls ein optionaler zweiter Faktor (TOTP) umgesetzt (`server/lib/zweifaktor.mjs`, `server/lib/betreiber-zweifaktor.mjs`); einmal eingerichtet, ist er bei jeder Anmeldung mit diesem Code verpflichtend, die globale Pflicht (`CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1`) ist per Voreinstellung aus und in der Produktion nicht eingeschaltet. Für Beschäftigten- und Betriebsratszugänge gibt es nach dem Quelltext keinen zweiten Faktor.

## 5. Endgeräte: Cookie, lokaler Speicher, Service Worker

Nach dem Quelltext können folgende Speicherungen auf Ihrem Gerät entstehen:

- ein Sitzungs-Cookie bei Anmeldung mit persönlichem Konto,
- ein Sitzungsschlüssel im Browser-Speicher (nur für die Dauer des Reiters; dauerhaft nur, wenn die Option „merken“ gewählt wird),
- ein Gerätepuffer für Stempelereignisse (IndexedDB oder lokaler Speicher), damit Stempeln ohne Netz nicht verloren geht,
- Service Worker und Cache der Web-App sowie, bei Einschalten, die Push-Anmeldung,
- Darstellungseinstellungen (z. B. hell/dunkel, Glasintensität, Seitenleistenzustand).

Ob diese Zugriffe nach § 25 Abs. 2 TDDDG unbedingt erforderlich sind oder eine Einwilligung nach § 25 Abs. 1 TDDDG brauchen, ist nicht abschließend geprüft; das ist ein Prüfpunkt der externen Rechtsprüfung. Eine Aussage wie „kein Cookie-Hinweis nötig“ wird deshalb nicht getroffen. Im Quelltext der Anwendung sind keine Werbe- oder Reichweitenmessdienste und keine Schriften von Drittanbietern gefunden worden. Die Marketingwebsite setzt nach ihrem Quelltext keine Cookies und bindet keine externen Schriften, Karten, Videos oder Reichweitenmessung ein; sie legt nur auf ausdrückliche Wahl die Darstellung im lokalen Speicher ab (Schlüssel „centric.thema“).

## 6. Testzugang, Demo, Selbststart

Selbststart, öffentliche Selbstregistrierung und öffentlicher Demozugang sind im Quelltext per Voreinstellung ausgeschaltet. In der Produktion ist nach dem am 10.12.2026 geprüften Schalterstand der öffentliche Demozugang eingeschaltet; Selbststart und öffentliche Registrierung sind ausgeschaltet. Testbetriebe aus der Zeit, in der der Selbststart eingeschaltet war, sind noch gespeichert. Der Demozugang führt ohne Code in einen gemeinsamen Demobetrieb: Was dort eingegeben wird, speichert der Server, und andere Besucher des Demozugangs können es sehen. Bitte geben Sie dort keine echten Daten ein. Eine automatische Löschung der Eingaben im gemeinsamen Demobetrieb ist derzeit nicht eingerichtet. Vorgesehen ist, individuell erzeugte Demodaten 14 Tage nach ihrer Erstellung automatisch zu löschen; diese Funktion besteht noch nicht. Für die gespeicherten Testbetriebe aus der Zeit des Selbststarts gilt die Regel für Testbetriebe im folgenden Absatz.

Falls ein Testbetrieb angelegt wird, verarbeiten wir Betriebsname, Branche, Bundesland, optional E-Mail-Adresse, Zeitpunkte und Status. Zweck: Bereitstellung des Zugangs und Beantwortung vorvertraglicher Anfragen; Rechtsgrundlage Art. 6 Abs. 1 lit. b DSGVO bei natürlichen Personen, bei Ansprechpersonen eines Unternehmens regelmäßig lit. f (nach dokumentierter Abwägung).

Produktregel im Quelltext: 30 Tage Nutzung, danach 90 Tage Aufbewahrung, danach Löschung im täglichen Bereinigungslauf, soweit der Lauf eingeschaltet ist (Voreinstellung im Quelltext: an). Das ist eine Produktentscheidung, keine gesetzliche Frist; die 90 Tage sollen einem Interessenten ermöglichen, den Testbetrieb noch in einen Vertrag zu überführen (AGB § 3 Abs. 4). Ob der Bereinigungslauf in der Produktion tatsächlich läuft, wird hier nicht zugesagt (Abschnitt 11); Kopien in Sicherungen bleiben nach dem jeweiligen Sicherungsplan bestehen (Abschnitt 10, `loeschkonzept.md`). Echte Beschäftigtendaten sollen im Test nicht eingegeben werden, bevor ein Vertrag nach Art. 28 DSGVO besteht; das ist ein Hinweis, keine technische Sperre.

## 7. Vertrag, Abrechnung, Anfragen

Firma, Rechnungsanschrift, Ansprechpersonen, Tarif, Laufzeit, Rechnungs- und Zahlungsdaten. Rechtsgrundlagen je Vorgang: Art. 6 Abs. 1 lit. b (Vertrag mit natürlichen Personen), lit. c i. V. m. steuer- und handelsrechtlichen Aufbewahrungspflichten, lit. f (Vertrag mit Unternehmen, Ansprechpersonen). Nach dem Quelltext bestehen in der Anwendung interne Verwaltungsmodule ausschließlich für den Betreiber (ohne externe Dienstleister): eine Großkundenverwaltung (Mandanten mit mehr als 500 aktiven Mitarbeitenden oder mehr als 4 Standorten: Status, Notizen, Preisliste mit Versionsverlauf, Angebote, Wiedervorlagen), eine Rabatt- und Aktionsverwaltung (Nachlässe, Freimonate, Aktionspakete, KI-Guthaben, befristete Erweiterungen, interne Ablaufhinweise ohne externen E-Mail-Versand und Audit-Protokoll) sowie eine interne Zahlungsstatus-Verwaltung (Status-Lebenszyklus, Rücklastschrift-Erfassung mit SEPA-Grundcode `AC01`/`AC04`/`AM04`/`MD01`/`sonstige`, Mahnstatus-Entwurf und Testrechnungs-Vorschau). Empfänger: Ein externer Zahlungsdienst und eine externe Kundenverwaltungssoftware werden nicht eingesetzt (Betreiberangabe 09.12.2026). Eine Steuerberatung oder ein Rechnungsdienstleister ist derzeit nicht beauftragt; eine Steuerberatung wird im Rahmen der Gründung der Gesellschaft beauftragt (Betreiberangabe 11.12.2026). Aufbewahrungsfristen: Nach § 147 Abs. 3 AO sind Bücher, Aufzeichnungen und Jahresabschlüsse zehn Jahre, Buchungsbelege (etwa Rechnungen) acht Jahre und sonstige Unterlagen (etwa Geschäftsbriefe) sechs Jahre aufzubewahren; die Frist beginnt mit dem Schluss des Kalenderjahres der Entstehung (§ 147 Abs. 4 AO; entsprechend § 257 HGB für Kaufleute; Fundstellen am 2026-12-11 abgerufen, siehe `rechtsquellen.md` und `loeschkonzept.md`).

## 8. Beschäftigtendaten im Auftrag

**Derzeitiger Stand (Betreiberangabe 09.12.2026):** Echte Beschäftigtendaten von Kundenbetrieben liegen in der Anwendung nicht vor, und es besteht noch kein Vertrag zur Auftragsverarbeitung mit einem Kunden. Angaben aus Testzugängen und Eingaben im öffentlichen Demozugang können von Interessenten stammen (Abschnitt 6). Dieser Abschnitt beschreibt, wie die Anwendung solche Daten verarbeitet; er wird erst mit dem ersten Vertrag nach Art. 28 DSGVO praktisch.

Dienstplan, Schichten, Zeiterfassung, Stempelzeiten, Abwesenheiten, Qualifikationen, Anträge, Mitteilungen, Schutzangaben und modulbezogene Fachdaten werden im Auftrag des Betriebs verarbeitet. Der Betrieb bestimmt berechtigte Personen, Rechtsgrundlagen (z. B. § 26 BDSG, Art. 88 DSGVO, gesetzliche Pflichten, Betriebsvereinbarung — je nach Fall) und Fristen. Abwesenheitsgründe und Schutzangaben können Gesundheitsdaten nach Art. 9 DSGVO sein. Die Anwendung sieht kein Diagnosefeld vor; Freitextgründe sind trotzdem möglich und werden nach kurzer Frist entfernt (siehe `loeschkonzept.md`).

Nach dem Quelltext gibt es zudem einen kundengenehmigten Einrichtungszugriff (`server/funktionen/einrichtungszugriff.mjs`): Beantragt der Anbieter Unterstützung bei der Ersteinrichtung, entsteht erst nach ausdrücklicher Genehmigung durch den Betrieb ein serverseitig auf höchstens 4 Stunden begrenzter Zugriff zur Vorbereitung eines Entwurfs (Personal-/Schichtplandateien und Rollenzuordnung). Der Zugriff endet atomar mit der Übergabe des Entwurfs oder jederzeit durch sofortigen Widerruf des Betriebs; die Übernahme erfolgt erst nach Bestätigung durch den Betrieb, und sämtliche Schritte werden in einem unveränderlichen Audit-Protokoll festgehalten.

## 9. Standortprüfung beim Stempeln

Die Prüfung ist im Betrieb per Voreinstellung aus und nur nach Einschalten durch den Betrieb aktiv. Wenn aktiv, übermittelt das Gerät beim Stempeln einmalig eine Position; der Server vergleicht sie mit dem hinterlegten Einsatzort. Gespeichert wird nur das Ergebnis (innerhalb, außerhalb, nicht bewertbar), die grob gerundete Entfernung, die Messgenauigkeit und der Prüfort (Standort oder Einsatzort mit Bezeichnung). Fehlt die Position, wird nur der Grund als Code vermerkt (keine_freigabe, timeout, nicht_verfuegbar). Die Koordinate selbst wird nicht abgelegt und nicht weitergegeben — keine Koordinate, kein Verlauf (so beschreibt es der Quelltext, `server/lib/geo.mjs`). Auch diese Ergebnisse sind Kontrollinformationen über Beschäftigte. Die Prüfung ist nie Voraussetzung für die Arbeitszeitbuchung.

Der Betrieb muss Erforderlichkeit, Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) und gegebenenfalls eine Datenschutz-Folgenabschätzung prüfen (`dsfa-screening.md`). Dass keine Rohkoordinate gespeichert wird, ist eine Aussage über den Quelltext (`server/lib/geo.mjs`, Tests `pruefungen/geo*.test.js`); ein Nachweis durch Netzwerk- und Serverprüfung am laufenden System liegt nicht vor.

## 10. Dienstleister, Speicherort, Drittländer

Hosting: Die Anwendung läuft auf einem virtuellen Server der IONOS SE; der Produktionsserver steht nach Betreiberangabe in Spanien (EU). Mit IONOS besteht nach Betreiberangabe seit dem 09.12.2026 ein Vertrag zur Auftragsverarbeitung (Version 1.4, Stand 10/2026, mit Anhang 1 Leistungsbeschreibungen und Anhang 2 Subunternehmen, Version 4.6). Nach dieser Angabe sind laut Anhang 2 für die genutzten Leistungen insbesondere eingebunden: Arsys Internet S.L.U. (Spanien; Plattform, Support, Backup-Integration), Acronis Germany GmbH (Cloud Backup), 1&1 Mail & Media GmbH (E-Mail) und Open-Xchange GmbH (Webmail, soweit genutzt). Die Daten liegen als Dateien auf diesem Server; die Anwendung verschlüsselt ruhende Daten nicht zusätzlich, eine Datenträgerverschlüsselung durch den Hoster ist nicht belegt.

Sicherungen: Neben den Sicherungen der Anwendung besteht eine externe Sicherung über IONOS Cloud Backup (Acronis); sie läuft nach Betreiberangabe regelmäßig erfolgreich. Die Speicherregion dieser Sicherung ist nach Betreiberangabe (11.12.2026) Spanien (EU); ein Anbieternachweis dazu liegt nicht vor. Eine vollständige Wiederherstellbarkeit aus dieser Sicherung ist nicht nachgewiesen und wird nicht zugesagt. Das verschlüsselte restic-Repository der Ablagesicherung liegt auf dem Produktionsserver selbst (Konfiguration am 10.12.2026 geprüft); ein externes Speicherziel dafür ist nicht eingerichtet.

E-Mail: Der Quelltext kennt zwei Versandwege, die einander ausschließen: das E-Mail-Postfach bei IONOS über SMTP (nur mit `CENTRIC_MAIL_WEG=smtp`) und die Schnittstelle des US-Dienstes Resend (nur mit gesetztem Resend-Schlüssel und ohne SMTP-Weg); ohne beides läuft ein Trockenlauf ohne Versand. Nach den Betriebsunterlagen (03./04.12.2026) ist in der Produktion der SMTP-Weg über das IONOS-Postfach eingerichtet und funktionsfähig; weil dieser Weg bei gesetztem Resend-Schlüssel nicht startet, ist Resend dort nicht eingesetzt. Empfänger der Mails ist damit der E-Mail-Dienst von IONOS (nach Betreiberangabe zu Anhang 2 des IONOS-Vertrags 1&1 Mail & Media GmbH). Mails enthalten nur einen Hinweis mit Link; der Betriebsname steht in Betreff und Fußzeile und geht damit an den Mailanbieter. Das Kontaktpostfach wird ausschließlich bei IONOS geführt und nicht an andere Anbieter weitergeleitet (Betreiberangabe 09.12.2026).

Push: Bei Einschalten durch die Person entsteht eine Anmeldung beim Push-Dienst des Browserherstellers (je nach Browser Google/FCM, Mozilla, Apple oder Microsoft; die im Quelltext vorgesehenen Hosts stehen in Anlage 2 des Auftragsverarbeitungsvertrags, bei Aktivierung); die Inhalte sind auf eine Verweismitteilung ohne Namen und Zeiten begrenzt. Nach den Betriebsunterlagen sind die Push-Schlüssel in der Produktion gesetzt; Anmeldungen von Geräten sind nicht belegt. Eine Bewertung der Übermittlungsgrundlage je Push-Dienst liegt noch nicht vor; sie ist ein offener Prüfpunkt der Rechtsprüfung.

Künstliche Intelligenz: Der Quelltext enthält Vorbereitungen (Gateway, Attrappe, Live-Stumpf), aber keine freigegebene Live-Anbindung. Nach dem Quelltext werden keine personenbezogenen Daten an einen KI-Anbieter übermittelt: Die Schalter für eine Live-Anbindung sind nicht verdrahtet (Abgleich 09.12.2026, `docs/legal/DATENFLUSSBERICHT.md`). Eine Bestätigung des Betreibers, dass in der Produktion keine KI-Funktion live geschaltet ist, liegt nicht vor. Vor einer Aktivierung werden Anbieter, Region, Vertrag und Drittlandgrundlage geklärt und diese Erklärung ergänzt.

Weitere Empfänger: Nach Betreiberangabe vom 09.12.2026 setzen wir keine Reichweitenmessung, keinen Zahlungsdienst, keine Kundenverwaltungssoftware und keinen Newsletterdienst ein. Ein externer Überwachungs- oder Alarmdienst ist nicht eingerichtet (Serverkonfiguration am 11.12.2026 geprüft). Übermittlungen in Drittländer erfolgen nur mit tauglicher Grundlage nach Art. 44 ff. DSGVO.

Entwicklungswerkzeug: Die Software wird mit den KI-Werkzeugen Claude Code (Anthropic) und Google Antigravity (Google) entwickelt. Sie sind Werkzeuge der Entwicklung und keine Dienste, über die die Anwendung personenbezogene Daten verarbeitet; nach Betreiberangabe werden damit nur synthetische Daten bearbeitet. Zugriff auf den Produktionsserver erfolgt nur mit kryptografischen Schlüsseln über das Konto des Anbieters. Die Schlüssel liegen auf Geräten des Anbieters, darunter dem Entwicklungsrechner, von dem aus die Entwicklungswerkzeuge Claude Code und Google Antigravity den Server für Wartung, Auslieferung und Betriebsprüfung erreichen können. Derzeit sind dort nach Betreiberangabe nur Test- und Demodaten gespeichert. Vor der Verarbeitung echter Beschäftigtendaten sieht das Maßnahmenregister vor, diese Entwicklungszugriffe zu unterbinden oder als Auftragsverarbeitung zu regeln (Maßnahme T-24, noch nicht umgesetzt).

## 11. Speicherdauer

Konkrete Fristen und ihre Grundlagen stehen im Entwurf `loeschkonzept.md` und sind noch nicht freigegeben. Zur Ehrlichkeit des Ist-Stands: Der automatische Datenschutzlauf steht im Quelltext standardmäßig auf „vorschau“ (rechnet, berichtet, löscht nicht). Eine automatische produktive Löschung nach Fristen wird erst zugesagt, wenn der Betreiber den Modus „an“ belegt. Das 30-Tage-Anwendungsprotokoll wird im Quelltext regulär nur im Modus „an“ bereinigt.

Orientierung (Quelltext-Voreinstellungen, keine geprüften Rechtsfristen): Plan-, Zeit- und Stempeldaten mindestens 24 Monate Untergrenze; Stammdaten ausgeschiedener Personen 6 Monate, danach Anonymisierung; Abwesenheitsgründe 3 Monate; Anwendungsprotokoll 30 Tage; In-App-Sicherungen höchstens 90 Tage.

## 12. Ihre Rechte

Sie haben nach Maßgabe der Art. 15 bis 22 DSGVO Rechte auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch sowie, soweit eine Einwilligung vorliegt, auf deren Widerruf. Bei Datenverarbeitung im Auftrag eines Betriebs wenden Sie sich an diesen. Eigene Anliegen an uns: info@centric-dienstplanung.de oder an die Anschrift in Abschnitt 1. Sie können sich bei einer Datenschutzaufsichtsbehörde beschweren (Art. 77 DSGVO).

## 13. Änderungen

Diese Erklärung wird angepasst, wenn sich Funktionen, Dienstleister, Orte, Datenkategorien oder Rechtsgrundlagen ändern. Jede Fassung erhält Datum und Revisionsnummer. Frühere Fassungen sind in der Versionsverwaltung des Anbieters nachvollziehbar.
