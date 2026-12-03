# E-2: Endgültige Entfernung aus dem Änderungsprotokoll (vorbereitet, gesperrt)

Stand 2026-12-03. Betrifft das Änderungsprotokoll der Zuordnungen im Bereichsplan (`einstellungen.modulprotokoll`, Art `bereich-zuordnung`).

## Was vorbereitet ist

- **Sperre bleibt:** `ARCHIV_ENTFERNEN_FREIGEGEBEN = false` (`server/lib/branchenmodule.mjs`). Jeder Schritt am Weg
  `POST /api/bereichsprotokoll-archivieren` antwortet zuerst mit 423 `archiv-entfernen-nicht-freigegeben`. Die Oberfläche zeigt den
  Vier-Augen-Dialog nicht und schickt keine Anfrage.
- **Ablauf nach einer Freigabe** (`server/lib/modul-bereichsplan.mjs`):
  1. *Antrag* (`schritt: "antrag"`, Leitung, frisch angemeldet): Export mit Anzahl, Bytes und SHA-256-Prüfsumme gegen den gespeicherten
     Stand, Begründung aus einer festen Liste (`ARCHIV_ENTFERNEN_GRUENDE`, kein Freitext), optional Aktenzeichen. Gespeichert wird nur
     der Antrag (`einstellungen.bereichsArchivAntrag`, Serverfeld, ohne Inhalt). Ein offener Antrag je Betrieb, gültig 72 Stunden.
  2. *Bestätigung* (`schritt: "bestaetigung"`, eine zweite Leitung, nicht die antragstellende Person): erneute Prüfung gegen den Stand,
     dann Entfernen und Nachweisvermerk in einem Schreiben.
  3. *Zurückziehen* (`schritt: "zurueckziehen"`): nur der Antrag fällt weg.
  - Ohne `schritt` gilt nach der Freigabe die Vier-Augen-Pflicht (`ARCHIV_VIER_AUGEN_PFLICHT`, 409).
- **Nachweisvermerk ohne Inhalt:** Art `bereich-zuordnung-archiviert` mit Zeit, antragstellender und bestätigender Person (Kennung),
  Antragszeit, Begründungsart, Anzahl, Bytes, Prüfsumme, Zeitraum (erster/letzter Zeitpunkt), Aktenzeichen, `vierAugen: true`. Keine
  Einträge, keine Zuordnungen, keine Namen.
- **Rechte:** Zeile in `RECHTEMATRIX.md` („Endgültige Entfernung mit vier Augen“).
- **Nachweise:** `pruefungen/modul-bereichsarchiv-vieraugen.test.js` (rein und Oberfläche), `pruefungen/modul-bereichsplan-archiv.test.js`
  (echter Handler, Freigabe nur im Test injiziert).

## Was zum Einschalten fehlt (Betreiberentscheidung)

1. **Ablageort des Exports** (E8): Welches DMS bzw. welcher Ort beim Kunden gilt als geeignet, und wer bestätigt die Ablage?
2. **Aufbewahrungsfrist** (E10) für das Änderungsprotokoll und ob die Begründung „Frist abgelaufen“ erst danach wählbar sein soll.
3. **Begründungsliste** (`ARCHIV_ENTFERNEN_GRUENDE`): die drei Entwurfswerte bestätigen oder ersetzen.
4. **Zweite Person:** Reicht eine zweite Leitung, oder soll auch eine andere Rolle (etwa Datenschutz) bestätigen dürfen? Betriebe mit
   nur einer Leitung können heute nicht entfernen.
5. **Gültigkeit des Antrags** (Entwurf 72 Stunden) und ob die beteiligten Personen benachrichtigt werden.
6. **Auskunft und Löschung** (E11) für entfernte Einträge: Sie liegen dann nur noch im Export beim Betrieb; der Text dazu gehört in
   Hilfe, AV-Vertrag und Verzeichnis der Verarbeitungstätigkeiten.
7. **Sicherungen:** Entfernte Einträge bleiben bis zum Ablauf der Sicherungsaufbewahrung in den Sicherungen (Klartext). Ob das
   hingenommen wird, ist zu entscheiden.

Erst danach: `ARCHIV_ENTFERNEN_FREIGEGEBEN = true` setzen (eine Stelle, wirkt in Oberfläche und Server), die Sperr-Tests
(`pruefungen/modul-bereichsplan-archiv-sperre.test.js`, V1/V9 und U-V1) nachziehen und abnehmen lassen.
