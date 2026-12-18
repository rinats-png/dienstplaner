# W204-REL: Auslieferung der Anwendung am 08.12.2026

**Freigabe:** Betreiber, 08.12.2026 abends, ausschließlich für Commit `99163582dd4d835210fa9c8eb0e4715d321fb9f4`, Image-Digest `sha256:29b153a07688695af20c3f1a091dc4ac1a0ca65d1fa9c555bd9d0704fad93464`.
**Ausgeführt:** durch die Entwicklung über den bestehenden SSH-Zugang als `admin`, ohne Rechteänderung.

## Inhalt
Frühere Personalnummern (W204/W248), Bindung der Lohnausgabe an das Zugriffsrecht (W245), Prüfung beim Anonymisieren, erste Designrunde.

## Verlauf (UTC)
1. **18:22 erster Lauf, sicher abgebrochen:** Die Kontrollkopie wich von der Quelle ab; kein Versionswechsel. Der alte Dienst lief nach rund 30 s wieder.
   Ursache war ein Fehler im Auslieferungsskript: Die Kopie konnte die Dateigruppe nicht erhalten, zusätzlich wichen technische Verzeichnisgrößen ab.
   Prüfsummen und Pfadliste waren vollständig gleich. Die Attrappentests hatten das nicht abgebildet.
2. **Korrektur:** Kopie in einem abgeschotteten Hilfscontainer (ohne Netz, ohne Capabilities, Quelle nur lesend); der Nachweis bleibt je Eintrag auf Typ,
   Rechte, Besitzer, Gruppe, Pfad, Linkziel und je Datei auf Größe und Prüfsumme; nur Verzeichnisgrößen zählen nicht mehr. 20/20 Testfälle,
   Kopierprobe auf dem Server bei laufendem Dienst identisch, unabhängiges Review „ausführbar“.
3. **18:26–18:27 zweiter Lauf, ERFOLG.**

## Nachweise
- Sicherung und Wiederherstellungsprobe **vor** dem Wechsel: ok (1897/1897 gleich, 6/6 Bestände lesbar, 37 Zugänge).
- Kopie bei angehaltenem Dienst: 1908 Dateien, 9 Verzeichnisse, Prüfsummen gleich.
- Kontrollen nach dem Start: Image-Digest wie freigegeben, 0 Neustarts, Härtungsprüfung ok, Funktionsprobe ok, keine kritischen Logzeilen, Bestände 6/6, `/gesund` 200.
- Sicherung und Wiederherstellungsprobe **nach** dem Wechsel: ok (Snapshot `e9208a3a`).
- Unabhängige Nachkontrolle: Container `healthy`, 0 Fehlerzeilen, Anwendung, `/gesund` und Website jeweils 200.

## Rückweg
Vorheriges Image `centric-dp:5b70b60a` (`sha256:dcc884e0bb2e9492b203af36e315eec7e532841c2ff6a5ca10cc9398fb33bec4`) und Rückwegsatz auf dem Server vorhanden.
Der Rückweg setzt nur das Image zurück, Daten bleiben; die bekannten Einschränkungen stehen in der lokalen Freigabevorlage. Nicht benötigt.

## Offen
- Anmeldung und Sichtprüfung durch den Betreiber.
- Neue Datenart „frühere Personalnummern“ in Löschkonzept und Verarbeitungsverzeichnis nachtragen (RECHT-1).
- Die beiden Datenkopien dieses Abends auf dem Server (Zugriff nur Betriebskonto) nach der Abnahme entfernen.
- In der Paketliste stand noch die ältere Reihenfolge „erst nach der E-8-Abnahme“; sie wurde in der Freigabevorlage nicht genannt. Die ausdrückliche
  Freigabe vom 08.12. geht vor; die E-8-Abnahme bleibt offen.
