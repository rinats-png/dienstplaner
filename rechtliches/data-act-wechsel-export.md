# Datenexport und Anbieterwechsel (Data Act)

**Status: ENTWURF — nicht veröffentlichen.** Revision R3.9, Stand 01.01.2027 (R3: 2026-12-28, R2: 2026-11-07). Keine Rechtsberatung, kein Kanzleigutachten (interne Betreiberprüfung in eigener Verantwortung; dauerhaftes Budget für freiwillige externe Prüfungen: 0,00 €). Nach Kapitel VI der Verordnung (EU) 2023/2854 (Data Act, insb. Art. 25 und Art. 29) gelten für erfasste Datenverarbeitungsdienste nach Art. 25 höchstens zwei Monate Ankündigungsfrist, regulär höchstens 30 Tage Übergangsphase (bei belegter technischer Unmöglichkeit die gesetzlichen Verlängerungsregeln) und danach mindestens 30 Kalendertage Abruf sowie ab dem **12.01.2027** ein **Wechselentgelt von 0,00 €** nach Art. 29 (keine Wechselgebühren mehr; Volltext-Gegenprüfung ausstehend). Ob und in welchem Umfang Kapitel VI auf CENTRIC anwendbar ist, wurde noch nicht abschließend gegen die amtliche Fassung geprüft. [ZU_KLAEREN: Anwendbarkeit, Pflichtinhalte der Verträge, Wechselfristen, etwaige Zusatzleistungen außerhalb des gesetzlichen Wechsels, Ausnahmen]

## 1. Ist-Stand der Exportfunktionen (Quelltext)

| Funktion | Beschreibung | Wer darf | Quelle |
|---|---|---|---|
| Vollausgabe | Betriebsbestand als eine JSON-Datei (Fassung 2, Umfang „betrieb“); zwei Kataloge: „leitung“ (Lesesicht der Leitung ohne Zustellgeheimnisse) und „sicherung“ (zusätzlich Personaldaten wie Bank, Steuer, Sozialversicherung, Lohn, Notfallkontakt); technische Geheimnisse und Betreiberinterna sind ausgeschlossen. Ausdrücklich ein Datenexport, **kein Wiederherstellungsformat** | Leitung; Sicherungsschlüssel (nur Lesen, befristbar, widerrufbar); nicht Demo-Sitzungen | `server/funktionen/daten.mjs`, `server/lib/sicherungen.mjs` |
| Auskunft je Person | JSON-Datei mit dem Datensatz der Person (Art. 15, 20); Leitung auch für andere Personen im eigenen Betrieb | Person selbst; Leitung | `daten.mjs` (`/api/auskunft`) |
| Datenmitnahme | CSV-Tabellen (Personen und weitere Tabellen) aus der Oberfläche | Rolle mit Verwaltungsrecht | `src/lib/fachlogik.js` (`vollExport`, `tabelleCSV`), Ansicht Datenmitnahme |
| Monatsplan-CSV, Auswertung Betriebsrat (CSV) | Teilausgaben | je Rolle | `src/App.jsx` |
| Lohnausgabe | Monatsabschluss-Ausgabe (DATEV-nahe CSV) | Verwaltung | `src/lib/fachlogik.js` |
| Kalender-Feed | eigene Dienste einer Person als Abonnement | Person | `server/lib/kalenderfeed.mjs` |
| Sicherung außer Haus | verschlüsselter Bestand per restic (Betriebsvorgang, nicht Kundenfunktion) | Betreiber | `docs/BETRIEB-SICHERUNG.md` |

## 2. Lücken gegenüber einem geordneten Anbieterwechsel

- Vor dem Wechsel Formate, Schnittstellen, Versionsstand und Feldbedeutungen für den konkret freigegebenen Export zugänglich machen. [OFFEN: Veröffentlichtes Formatschema und Umfang der Pflichten je Dienst nach Art. 25, 26 und 30 bestätigen.]
- [OFFEN: Für Zeit- und Änderungsprotokolle, Anhänge und jedes aktivierte Branchenmodul den exportierbaren Umfang und begründete Ausschlüsse anhand des Versionsstands dokumentieren.] Die Vollausgabe ist kein Wiederherstellungsverfahren.
- **Wechselverfahren.** Wechselwunsch über den vereinbarten Ansprechpartner erfassen und Berechtigung, Ziel, Umfang und Fristen bestätigen. Soweit Kapitel VI greift, beträgt die Ankündigungsfrist höchstens zwei Monate und die Übergangsfrist regelmäßig höchstens 30 Kalendertage. Technische Unmöglichkeit begründen und nach Art. 25 rechtzeitig mitteilen. Verlängerungsrechte wahren. Dienste und Sicherheit während des Übergangs aufrechterhalten. Übergabe, Empfang, Ende des Abrufs und Löschbestätigung dokumentieren.
- Ab Vertragsende ist für 30 Kalendertage Lesen und Export vorgesehen. Der Betreiber kann auf begründeten Antrag je Vorgang einmal persönlich eine kostenlose Verlängerung um bis zu 14 Tage bewilligen. Sie eröffnet keinen Schreibzugriff. Für jeden Betrieb werden Berechtigte namentlich festgelegt. Eine berechtigte Person und die Bestätigung über einen zweiten Kontaktweg sind für die Vollausgabe erforderlich. Der Betreiber stellt sie bevorzugt in CENTRIC, ersatzweise als verschlüsseltes Archiv über einen getrennt abgesicherten Weg bereit. Die Beteiligten dokumentieren Empfänger und Übergabe je Betrieb. Der benannte Vertragsempfänger erhält Mitteilungen bei Eingang der Kündigung und zum wirksamen Vertragsende, 14 und 3 Tage vor dem jeweils wirksamen Exportende, 7 Tage vor der tatsächlich zulässigen Löschung und nach ihrem Vollzug. Bei einer Verlängerung oder Sperre sind ausstehende Termine neu zu bestimmen. Eine Löschbestätigung setzt die dokumentierte Durchführung voraus. Ziel für die Löschung aktiver Daten ist Tag 60. Laufende Wechsel-, Rückgabe- und Abruffristen, dokumentierte Weisungen, gesetzliche Aufbewahrung und Löschsperren gehen vor. Isolierte Sicherungen laufen nach dem belegten Sicherungszyklus aus. Nach einer Wiederherstellung sind vor erneuter Nutzung wirksame Löschungen und Sperren erneut anzuwenden. [OFFEN: Speicherorte und Auslaufzeiten externer Sicherungskopien anhand des gebuchten Dienstes ergänzen.]
- Für KI-Eingaben gelten die dienstbezogenen Fristen. Die Missbrauchskontrolle von bis zu 55 Tagen ist vom Exportfenster getrennt. Der Vertrag für den bezahlten Dienst bezieht den Google-Auftragsverarbeitungszusatz ein. Der belegte Beginn der Nutzung des bezahlten Google-Dienstes am 30.12.2026 ist kein gesondertes Annahmedatum. [OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.] Eine ausschließliche Verarbeitung im EWR ist nicht zugesichert. Vor einer Übermittlung sind Kundenautorisierung, Rechtsgrundlage, Schutzmaßnahmen und gegebenenfalls die Übermittlungsgrundlage für den konkreten Empfänger zu dokumentieren.
- Soweit Kapitel VI der Verordnung (EU) 2023/2854 gilt, bleiben die gesetzlichen Wechselrechte einschließlich mindestens 30 Kalendertagen für den Abruf nach Ende der Übergangsfrist gewahrt. Ab 12.01.2027 beträgt das Wechselentgelt in diesem Anwendungsbereich 0,00 Euro. Freiwillige Zusatzleistungen außerhalb der gesetzlichen Wechselpflichten bedürfen einer eigenen Vereinbarung.
- Fällt der Kundenzugang aus, erfolgt die Übergabe durch den Betreiber nur nach gesicherter Berechtigungsprüfung über den vereinbarten zweiten Kontaktweg. Passwort und Archiv getrennt zustellen. Geheimnisse gehören weder in URLs noch in Protokolle.

## 3. Vertragliche Verknüpfung

- AGB und Einzelvertrag müssen Leistungsumfang, Exportformate und zwingende Wechselrechte übereinstimmend ausweisen.
- Die Rückgabe nach Wahl des Kunden und die Ausnahmen von der Löschung regelt § 11 AVV.
- Rechnungs- und Vertragsunterlagen des Anbieters sind getrennt zu behandeln.

## 4. Abnahmetests

- Vollständigkeit: Export eines Testbetriebs enthält alle Datenarten aller aktiven Module und lässt sich maschinell einlesen.
- Rollen: Leitung erhält den Katalog „leitung“, Sicherungsschlüssel den Katalog „sicherung“, Demo erhält nichts.
- Löschung im aktiven Bestand und gesondertes Auslaufen von Sicherungen einschließlich der Wiederanwendung von Sperren nach Wiederherstellung.
- Kollision mit Aufbewahrungspflichten des Kunden wird vor Löschung gemeldet.
