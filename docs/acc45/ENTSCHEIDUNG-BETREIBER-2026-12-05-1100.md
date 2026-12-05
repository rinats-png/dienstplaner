# Betreiberentscheidungen zum 11:00-Bericht vom 05.12.2026

Eingegangen am 05.12.2026 nach dem 11:00-Bericht und hier sinngemäß festgehalten. Maßgeblich ist der Wortlaut der Betreibernachricht.

| Nr. | Entscheidung | Umsetzung |
|---|---|---|
| F30 | E-8 voraussichtlich Montag, 07.12., per Termius auf dem Smartphone; die Uhrzeit folgt. Das Bündel `e8-buendel-2026-12-05` bleibt unverändert; Neues wird getrennt gehalten. | keine Änderung am Bündel |
| F31 | **(a)** Archivierung bzw. Deaktivierung von Dienstarten: historische Bezüge bleiben vollständig erhalten; keine Auswahl für neue Einteilungen; historische Anzeigen, Auswertungen und Abrechnungen stimmen; kontrollierte Reaktivierung. **(b)** Vergangene Abweichungen werden nicht durch gewöhnliche Speicheroperationen unbemerkt gelöscht oder geändert, nur über den Korrekturweg. Die Umgehung „Abweichung und Dienstart im selben PUT löschen“ wird geschlossen. | bauen |
| F32 | Der Geltungsbereich des Betriebsrats wird **serverseitig** begrenzt, nicht nur in der Darstellung. Keine automatische Erweiterung ohne Personenbindung. Eine ausdrücklich eingeräumte betriebsweite Berechtigung funktioniert weiter. Gesetzlich erforderliche Informationsrechte werden nicht eigenmächtig eingeschränkt. Positive und negative Tests für verschiedene Geltungsbereiche. | bauen |
| F33 | Neue Vergleichsbasis grundsätzlich freigegeben. Voraussetzungen: alle Abweichungen eingeordnet, B1 und B2 behoben, reproduzierbarer Lauf, unabhängige abschließende Prüfung, keine weggefallenen Funktionen und keine verschlechterten Berechtigungsprüfungen. Die alte Basis bleibt dauerhaft erhalten. Die neue entsteht nur auf vollständig geprüftem Stand; das E-8-Bündel bleibt unberührt. | nach Opus-Abschlussprüfung erzeugen |
| F34 | Ein kleines Werkzeug mit verdeckter Eingabe für den Nachweis der Modulprüfung. Verwalterschlüssel und TOTP erscheinen nie in Argumenten, URLs, Protokollen, Chats, Shell-Historien oder dauerhaften Umgebungsvariablen. Keine neuen dauerhaft gültigen privilegierten Zugangsdaten. Möglichst wenig Mitwirkung des Betreibers. Vorbereitung vor E-8 ist zulässig, die Ausführung erst danach. | bauen, nicht ausführen |
| F35 | Die IONOS-Remotekonsole bei E-8 auslassen. Keine zusätzlichen Root-Handlungen am Smartphone, solange sie nicht zwingend sind. | Anleitung: Inventur entfällt |
| F36 | Der Server verhindert, dass wirksam gelöschte oder nicht mehr zulässig speicherbare Plandaten über alte Kopien, gewöhnliche Schreibvorgänge oder Rücksicherungen wieder eingebracht werden. Alle Schreibwege sind zu berücksichtigen. Aufbewahrungspflichten, dokumentierte Sperren und zulässige Datenrettungswege bleiben unberührt. | bauen |
| F37 | Die rechtliche Prüfung abwarten. Das unterschiedliche Verhalten zwischen Löschlauf und Nachspielen gilt als offener Integritäts- und Datenschutzbefund. Lösungskonzept und synthetische Tests vorbereiten, ohne die rechtliche Entscheidung vorwegzunehmen. Keine produktive Löschung, keine Aktivierung von Datenschutzschaltern. | Konzept und Tests |
| F38 | Den `brist`-Zeitstempel auf den Monat vergröbern, sofern keine notwendige Funktion leidet. Keine mittelbare Überwachung von Betriebsratsmitgliedern. Sicherheitsprotokolle werden getrennt behandelt. | bauen |
| F39 | CENTRIC wird als proprietäres Produkt in einem **privaten** Repository geführt. Die Umstellung wird vollständig vorbereitet. Zu prüfen sind: tatsächliche Sichtbarkeit, Rohdatei-Downloads und öffentliche URLs, VPS-Builds und Deploy-Skripte, GitHub Actions und Kosten, Branch-Schutz und Rulesets, Maschinenkonten, Deploy-Schlüssel und Berechtigungen, Doku- und Downloadlinks, sonstige öffentliche Abhängigkeiten. Öffentliche Zugriffswege werden ersetzt. Die Historie wird auf sensible Inhalte geprüft, ohne diese in Berichten auszugeben. Dazu eine kompakte Umstellungs- und Rückwegplanung. **Die Sichtbarkeit ändert sich erst nach gesonderter Bestätigung.** | vorbereiten |
| F40 | Keine lokale Erinnerung, keine zusätzlichen Cron-Aufträge, keine Windows-Benachrichtigungen. CENTRIC WAKE UP genügt; der Wiederanlaufstand wird weiter gepflegt. | keine |
| F5 | Option 1: Erfolgreiche Einlösungen nehmen ihre zugehörigen Fehlversuchsvermerke zurück. Die Gesamtgrenze von 200 je 300 s bleibt. Eine erfolgreiche Einlösung darf keine fremden Fehlversuche und keine übergeordneten Missbrauchsgrenzen zurücksetzen. Zu prüfen sind parallele Einlösungen, die Wiederverwendung verbrauchter Einladungen und unterschiedliche Herkünfte. | bauen |
| F8 | Option (a)+(c). Die Formulierung lautet: „Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.“ Die Grenze erscheint transparent in Verwaltung, Leistungsbeschreibung und Doku. Bei Überschreitung gilt: verständliche Warnung, Liste der nicht bewerteten Vorgaben, keine Darstellung als vollständig geprüft, keine automatische Einteilung unter ungeprüften Muss-Vorgaben. Gespeicherte Vorgaben werden nicht gelöscht. Auch unter 50 bleibt sichtbar, wenn ein Rechenbudget die vollständige Bewertung verhindert. Keine Erhöhung auf 200. | bauen |
| F12 | **Variante C** als Grundweg. Keine Selbstgenehmigung, keine Zweitidentitäten, keine Genehmigung durch Zeitablauf. Der Originalwert bleibt nachvollziehbar; der beantragte Wert und der offene Status bleiben für Berechtigte sichtbar. Die Eskalationsfrist endet spätestens mit dem dritten Monatsabschluss nach dem Zeitraum. **Schon vor dem ersten betroffenen Monatsabschluss und der Lohnabrechnung gibt es einen deutlichen Hinweis.** Die Frist darf nicht dazu führen, dass nachweislich falsche Werte dauerhaft als richtig gelten. Sie beendet nur den gewöhnlichen Workflow, nicht das Recht auf Berichtigung; ein kontrollierter nachträglicher Klärungsweg bleibt. Der Betreiberweg wird für gewöhnliche neue Fälle deaktiviert bzw. begrenzt; es bleibt nur ein eng begrenzter, dokumentierter Notweg für echte Datenrettung. A vorerst nicht, B nicht. Vor einer Aktivierung erfolgt die fachliche und rechtliche Prüfung. | bauen, dunkel |
| – | **API:** Hinterlegung und Tests sind zur Kenntnis genommen und werden nicht wiederholt. Das Workspace-Limit kontrolliert der Betreiber. Bis dahin wird der API-Betrieb nicht automatisch aktiviert. Modus und Kosten bleiben dokumentiert. | – |
| – | **Kontingent:** Die Reduzierung um etwa 10 % bleibt, darf aber nicht allein durch Leerlauf entstehen. Ein Sonnet-Worker mit sinnvoller Arbeit, ein zweiter gezielt. Opus-Reviews für sicherheitskritische Änderungen bleiben. Kontextwiederholungen werden reduziert. Die Statuszeile wird beim nächsten regulären Sitzungsstart geprüft, ohne Neustart nur deswegen. Eine kontrollierte Pause ist zulässig, künstliche Beschäftigung nicht. | – |

**Prioritäten bis Montag:**
1. Die obigen Entscheidungen umsetzen bzw. vorbereiten.
2. Sicherheits-, Integritäts- und Datenschutzbefunde bearbeiten.
3. Fachliche und rechtliche Abnahmeunterlagen vervollständigen.
4. Teilweise entwickelte Funktionen bearbeiten, soweit unabhängig möglich.
5. Das private Repository vorbereiten.
6. E-8-Kandidat und Smartphone-Anleitung unverändert einsatzbereit halten.

Variante C der Speicherarchitektur folgt erst nach E-8; das Prüfnetz bleibt. Keine neuen Produktbereiche, keine Werkzeuginstallationen, strikte Projekttrennung.

**Hinweis zu F35:** Die Inventur steht in der Smartphone-Anleitung bereits nur als optionaler Schritt „auf Bitte des Koordinators“. Für E-8 wird diese Bitte nicht gestellt. Die Anleitung bleibt deshalb unverändert, und das Bündel wird nicht berührt.

## Verbindliche Fassung (Betreibernachricht 05.12.2026, nachmittags)

Der Betreiber hat F30–F40, F5, F8 und F12 als verbindlich bestätigt. Die Tabelle oben gilt weiter. Neu bzw. präzisiert:

- **F30:** Die geprüfte Smartphone-Anleitung bleibt mit Prüfsummen, Voraussetzungen und Rückwegen einsatzbereit.
- **F31 (a):** Bestehendes Design und vorhandene Komponenten verwenden. **(b):** Nur der vorgesehene nachvollziehbare Korrekturweg.
  - Die gewählte Umsetzung (Plan-Nachtrag mit Grund je Zelle, dunkel hinter `CENTRIC_PLAN_NACHTRAG`; abgeschlossene Monate nur über die Korrekturrevision) wird im ersten Bericht nach der Pause zur Bestätigung vorgelegt.
- **F32:** Rechtlich noch ungeklärte Einschränkungen werden nicht produktiv aktiviert.
  - Die Server-Begrenzung kommt deshalb dunkel hinter einen Schalter.
  - Einschaltvoraussetzungen: Inventur der BR-Codes ohne Einheit, ein Weg zum Setzen der Einheit bzw. „ALLE“, Betreiberbestätigung.
- **F39:** Eine spätere Privatisierung macht bereits öffentlich kopierten Code nicht rückwirkend vertraulich. Das fließt in die Historienprüfung und die Planung ein.
  - Keine Unterbrechung der Entwicklung, keine Gefährdung von E-8.
- **F8:** Eine Erhöhung auf 200 erst bei tatsächlichem Kundenbedarf und nach belastbarer Lastmessung erneut prüfen.
- **F12:**
  - Ungeklärte Abweichungen werden nicht als fachlich bestätigte Abrechnungswerte dargestellt.
  - Keine regelmäßige Genehmigung durch den Betreiber, keine arbeitsrechtlichen Entscheidungen anstelle des Kundenbetriebs, kein pauschaler Zugriff des Betreibers auf Arbeitszeitdaten.
  - Variante A nur bei konkretem Bedarf und belastbarem Nachweis unabhängiger Identitäten erneut prüfen.
- **API:** Die vereinbarten Budget-, Isolations- und Sicherheitsanforderungen bleiben verbindlich.
- **Bericht:** Kein zusätzlicher Bericht wegen dieser Entscheidungen. Ergebnisse und offene Fragen gehen vollständig in den ersten Bericht nach der Pause (Di 08.12. 13:00). Danach gelten 07:00 und 19:00.
