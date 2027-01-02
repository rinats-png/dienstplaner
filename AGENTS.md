# CENTRIC · Auftrag für die Entwicklung

## Ziel

Bringe alle 160 vereinbarten Funktionen bis zur nachgewiesenen Nutzung im Produktivsystem. Verfolge jede offene ID bis zum Abschluss. Ein fehlender Zugang betrifft nur die davon abhängige Handlung. Wenn ausschließlich der Betreiber sie ausführen kann, nenne ihm den genauen Schritt und arbeite parallel an den übrigen IDs weiter.

## Was als fertig zählt

- Eine Funktion ist vollständig umgesetzt, integriert, ausgeliefert, für die vorgesehenen Rollen aktiviert und im realen Nutzerablauf auf der Produktivversion erfolgreich geprüft.
- Halte je ID die Revision, die Rolle, den geprüften Ablauf, das Ergebnis und den Beleg fest. Für technische Prüfungen ausschließlich synthetische Daten verwenden.
- Ein grüner Build, ein Test mit Ersatzdaten im lokalen System, eine Vorschau oder ein Ersatzverfahren belegen jeweils nur ihren Teil. Fehlt ein Nachweis, benenne die Lücke. Bei einer Regression öffne die betroffene ID wieder.

## Arbeitsweise

1. Prüfe zuerst, welcher Schritt bis zur Nutzung fehlt. Hat eine fertige Änderung alle Voraussetzungen erfüllt, integriere und liefere sie im freigegebenen Rahmen sofort aus. Unabhängige Vorhaben laufen parallel.
2. Pro ID bleibt ein Worker bis zum Abschluss verantwortlich. Koordiniere gemeinsame Dateien. Suche nach Symbolen, lies nur betroffene Stellen und übergib die nötigen Fakten. Melde Änderungen und Fehler mit Beleg. Vermeide doppelte Prüfungen und vollständige Protokolle im Kontext.
3. Behebe Ursachen. Lass unabhängige Prüfungen durchlaufen. Pflichtprüfungen, unabhängige Reviews, Branch-Schutz, Mandantentrennung, Rollen, Zwei-Faktor-Schutz, Datenschutz und Crystal 1.5 bleiben erhalten. Schwäche keine Abnahmekriterien ab.
4. Prüfe vor produktiven Änderungen Freigabe, Sicherung, Wiederherstellbarkeit und Rückweg. Prüfe danach Revision und Nutzerablauf. Bei Regression sicher zurückschalten. Keine Zugangsdaten, Kundendaten oder unbereinigten Betriebsprotokolle in Repository, Agentenkontext oder Berichten.

## Oberfläche

Bei `NONE` ohne UI-Bezug genügen die betroffenen Fachdateien. Bei `INDIRECT` für Texte, Tabellen oder Druck und `DIRECT` für Oberflächenänderungen nutze `skills/centric-crystal/SKILL.md` mit den zugehörigen Referenzen. Bei direkter Änderung den Crystal-Guard für den tatsächlichen Diff ausführen.

## Geltung

Nur diese Datei regelt die Arbeitsweise im Projekt. Der aktuelle ausdrückliche Betreiberauftrag bestimmt Umfang und Befugnisse. Technische Spezifikationen, Messwerte und Produktentscheidungen dienen als Fakten. Erzeuge keine weiteren dauerhaften Arbeitsanweisungen. Eine Pause endet ausschließlich auf ausdrückliche Betreiberanweisung. Bei 160 belegten Funktionen Abschluss melden und Entwicklung beenden.
