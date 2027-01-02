# Abschließende fachliche, technische und betriebliche Betreiberentscheidungen (verbindlich, 03.12.2026)

Quelle: Ergänzung des Betreibers zum Master Operator Mandate, im Gespräch übermittelt. Hier steht eine Kurzfassung, maßgeblich ist der Wortlaut des Betreibers. Der übermittelte Text endet in Abschnitt 9 (Kontaktformular) nach „Lokaler Spam- und Missbrauchsschutz.“; die Fortsetzung ist angefragt.
E-1 bis E-16 und die Preis-/Intelligence-Entscheidung bleiben gültig. Keine neue Planungs- oder Freigabephase; bereits Umgesetztes wird nicht neu entwickelt.

## 1. Kontowiederherstellung (entscheidet E-7 G-1 bis G-3)

| Nr. | Inhalt |
|---|---|
| G-1 | Bestätigt: höchstens 3 Eröffnungen je Zugang und Stunde; steigende Sperre bis 24 h; auch erfolgreiche Eröffnungen zählen; keine Entlastung nach Antrag; bei Ausfall der Zähler fail-closed. |
| G-2 | Bestätigt: 3 Eröffnungen je Herkunft und Stunde. Bei nachgewiesenen Fehlsperren im Pilot (gemeinsame Internetzugänge) darf eine gezielte Anpassung vorbereitet werden, keine pauschale Abschwächung. |
| G-3 | Ohne Benachrichtigung über einen bestätigten Weg nur persönliche Identitätsprüfung oder Rückruf über einen verifizierten Kontaktweg; schriftlich allein genügt nicht. Serverseitig durchsetzen. |
| E7-1 | Restrisiko nicht akzeptiert: Ersetzte, gesperrte oder widerrufene Faktoren und Wiederherstellungscodes werden durch einen Restore nie wieder gültig. Dauerhafte technische Absicherung mit vorhandener Architektur (Widerrufbuch, Schlüsselepoche, getrennter Zustand); fehlende oder widersprüchliche Nachweise → sicherer Zustand; kontrollierter Wiederherstellungsweg bleibt. Nachweis mit dem Ablauf in 6 Schritten auf isolierter Kopie. |
| E7-W | Beibehalten: Antrag 24 h, Abschlusstoken 15 min einmalig, zwei verschiedene Freigebende mit frischem zweitem Faktor, keine Selbstfreigabe, Identitätsdaten aus dem autorisierten Bestand, Kunden- und Betreiberzugänge getrennt. Gesondertes kontrolliertes Verfahren für Betriebe mit nur einer freigabeberechtigten Leitung vorbereiten (keine Umgehung des Vier-Augen-Prinzips, kein ungeprüfter Betreiberzugriff). |
| E7-A | Aktivierung nach technischer Umsetzung, Sicherheitsprüfung und geprüften Abläufen (Schalter `CENTRIC_KONTOWIEDERHERSTELLUNG`). |

## 2. Wachbuch-Nachträge (entscheidet die 7-Tage-Frage)

Beschäftigte: Nachträge bis einschließlich 7 Kalendertage nach dem Ursprungseintrag. Ältere Nachträge nur durch die Leitung, mit Pflichtbegründung. Tatsächlicher Zeitpunkt und Autor gespeichert, eindeutiger Bezug, Ursprung unverändert, keine Rückdatierung, Einheiten-/Objekt-/Rollen-/Sichtgrenzen bleiben, keine Nachträge zu Nachträgen. Gewöhnliche Einträge bleiben bei den bisherigen Erfassungsregeln. Oberfläche und Backend, geprüft mit Rollen, Fristen, unberechtigten Anfragen.

## 3. Schichtmodelle und Wirkungsstichtage (präzisiert E-9)

Stichtag je Betrieb; frühestens 01.01.2027; nur erster Tag eines nicht abgeschlossenen, nicht freigegebenen Monats; nichts rückwirkend; Vorprüfung je Betrieb; Stichtag dokumentiert. Der 01.02.2027 gilt nur für Prüfbetrieb A, nicht pauschal. Versionierte Schichtmodell-Fassungen mit Gültigkeitsbeginn; Historie bleibt. Restore erhält geschützte Zuordnungen; außergewöhnliche Datenrettung über dokumentierten Weg. DSGVO-Selbstauskunft mit eigenen Zuordnungen und Modelldefinitionen. Keine Offenlegung unveröffentlichter Entwürfe oder fremder Modellzuordnungen; unklare Zuordnung → neutraler Klärungsfall. Abgleich mit P2-24 bis P2-31, nur Fehlendes entwickeln.

## 4. P18 Entwurfsmodell und Planfreigabe

Vollständig fertigstellen. Erste Veröffentlichung benachrichtigt alle Betroffenen (nicht nur Geänderte), keine Benachrichtigung bei technischer Migration/unverändertem Plan, kein Mehrfachversand. Bereichssicht ohne Rückschlüsse; nur Rollen mit Freigaberecht veröffentlichen. KI-/Algorithmus-Kennzeichnung nur bei tatsächlicher Mitwirkung (Form für die Rechtsprüfung vorbereiten). Kurzfristige Änderungen über kontrollierten Weg; Wiederherstellung als neue geprüfte Fassung; Historie nie still überschrieben; Ausschreibungen umgehen die Veröffentlichung nicht; alle Prüfungen gelten. Aktivierung je Betrieb nach Technik, Migrations- und Rückwegprüfung, Rechtsgrundlage und dokumentierter Mitbestimmung; einheitliche Bestätigung (Betriebsrat/Personalrat/MAV, Vereinbarungen) — keine bloße Checkbox. P18 blockiert keine unabhängigen Funktionen.

## 5. Lohnexport

Konfigurierbare Lohnarten und Zuschlagsgrundlagen je Betrieb; Lohnart 1200 als Kontostand oder Monatszuwachs; Zuschläge nach Anwesenheit, Arbeitszeit oder belegter Tarifgrundlage; Quellen, Gültigkeit, Änderungen nachvollziehbar. Keine erfundenen DATEV- oder Gesetzesvorgaben. Differenzkorrektur (±), Storno/Neubuchung, Erhalt der bestätigten Fassung, Korrekturfassungen, Kennzeichnung veralteter Folgemonate, zweite Freigabe als Standard, Ausnahmeweg für gesetzliche Berichtigungen. Nicht reproduzierbare Zeilen → dokumentierte Klärung. Kompatibilität erst nach echtem Import in eine Lohnsoftware bewerben. Aufbewahrung der Lohnunterlagen getrennt. CENTRIC bleibt Lohnvorbereitung.

## 6. Arbeitnehmervertretungen

Leserechte bleiben. Standard aggregiert; Mindestgruppe 5 als technischer Schutzwert (nicht als gesetzliche Grenze bezeichnen), je Betrieb erhöhbar; Schutz vor kombinierten Rückschlüssen; datensparsame Lesesicht der Planungsvorgaben; verhältnismäßige Protokollierung ohne Ergebniswerte. `CENTRIC_KI_BR_PAUSE` bleibt aus; stattdessen Weg „Pausierung bei der Leitung verlangen“. Betriebsrat, Personalrat und MAV unterscheiden.

## 7. Arbeitszeitrecht

Konfigurierbare Regelarchitektur vervollständigen; 11 h Ruhezeit Standard; Ausnahmen nur mit hinterlegter, prüfbarer Grundlage; Ausgleich personenbezogen nachvollziehen und Verstöße melden; Bereitschaft/Rufbereitschaft/Inanspruchnahme getrennt; Arbeitszeitbewertung und Vergütung getrennt; keine Übertragung auf Nicht-Tarifgebundene; Jugend- und Mutterschutz nicht per Einstellung umgehbar. Tatsächlich geleistete lange Einsätze (z. B. 24 h) müssen dokumentierbar sein; Dokumentation ≠ Prüfung ≠ Planung ≠ zulässige Ausnahme. R-1 bis R-10 an Fällen vorbereiten; keine unbelegten Ausnahmen aktivieren.

## 8. Aufbewahrung und Datenschutz

FN-32 vorläufig: personenbezogene Modulprotokolle 24 Monate ab Erfassung; nicht personenbezogene Einführungs-/Freigabe-/Mitbestimmungsnachweise für die Nutzungsdauer plus 24 Monate (Vorschlag); je Eintragsart; gesetzliche Pflichten geschützt. Technisch vorbereiten; automatische endgültige Löschung erst nach fachlicher und rechtlicher Bestätigung. Jeder Löschlauf mit Nachweis (Zeit, Regel, Anzahl, Ergebnis, Fehler) ohne Personendaten. Manuelle Archiventfernung bleibt gesperrt (E-2). Übergaben eigene Aufbewahrungsregel; Lohnunterlagen getrennt; Gesundheitsdaten nur mit Grundlage; GPS aus, keine Dauerortung, nur Prüfergebnis speichern; unbestätigte Registrierungen 7 Tage; Missbrauchsschutz Testbetriebe minimiert 12 Monate (vorläufig); Export und Löschung nach Vertragsende; Sicherungen mit nachvollziehbaren Zyklen. Ein Restore darf rechtlich erforderliche Löschungen und widerrufene Zugangsdaten nicht unkontrolliert wieder wirksam machen.

## 9. Kontaktformular (Fragment)

Technische Fertigstellung bestätigt. Pflicht: Name, E-Mail, Anliegen; weiteres freiwillig; lokaler Spam- und Missbrauchsschutz. (Fortsetzung angefragt.)

## Umsetzung (Koordinator)

| Abschnitt | Zuständig | Review |
|---|---|---|
| Abgleich aller Abschnitte mit dem Code (Lückenliste) | W8 | – |
| 1 Kontowiederherstellung, E7-1 | W11 | W13, W14 |
| 2 Wachbuch-Nachträge | W5 | W13 |
| 3 Schichtmodelle je Betrieb, Versionierung, Selbstauskunft | W2 | W10 |
| 4 P18 | W7 | W10 |
| 5 Lohnexport | W9 (nach Lückenliste) | W14 |
| 6–8 | nach Lückenliste W8 | W13/W14 |
| 9 Kontaktformular | W4 | W14 |
