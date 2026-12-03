# E7-W: Verfahren für Betriebe mit nur einer freigabeberechtigten Leitung (Entwurf)

Stand 2026-12-03, W11. Grundlage: ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md, Abschnitt 1, Zeile E7-W. Dies ist ein Entwurf
zur Entscheidung. Gebaut wird erst nach Freigabe, und zwar hinter einem eigenen Schalter, der aus bleibt.

## Ausgangslage

Der Verlustweg (WR-3) verlangt zwei verschiedene Freigebende desselben Betriebs. Beide brauchen die Rolle Leitung,
einen frischen zweiten Faktor, der schon vor der Eröffnung bestand, und unabhängige Einheiten. Hat ein Betrieb nur eine
solche Leitung, gibt es heute keinen Weg: Der Fall läuft nach 24 h ab. Verliert die einzige Leitung selbst ihren
Faktor, gibt es niemanden, der freigeben kann. Der Betreiber kann nicht freigeben (D8 gesperrt).

## Vorschlag: hinterlegte Vertretung (zweite Person des Kunden, vorab benannt)

1. **Benennen, bevor etwas verloren geht.** Ein Betrieb mit nur einer Leitung benennt eine Vertretung für Freigaben.
   Das ist eine Person des Kunden, zum Beispiel Geschäftsführung oder Trägervertretung. Sie ist keine Beschäftigte im
   Dienstplan und hat keine Planungsrechte. Sie bekommt einen eigenen Zugangscode der neuen Rolle `freigabe`, der nur
   den Verlustweg öffnet, und richtet sofort ihren eigenen zweiten Faktor ein.
   - Die Benennung legt die Leitung an. Wirksam wird sie erst nach einer Bestätigung über einen zweiten, schon
     vorhandenen Kanal: eine Mail an die bestätigte Vertragsadresse des Kunden, mit Wartefrist 72 h. In dieser Zeit
     kann jede Leitung widersprechen.
   - Der Betreiber legt nichts an und sieht keinen Code. Der Code entsteht wie jeder Zugangscode beim Kunden.
2. **Freigeben.** Für einen Fall in einem solchen Betrieb zählen genau zwei Freigaben: die eine Leitung und die
   Vertretung, jede mit eigenem Zugangscode und frischem Faktor, der vor der Eröffnung bestand. Alle übrigen Regeln
   bleiben: keine Selbstfreigabe, Identität aus dem Bestand, 24 h, Token 15 min einmalig, G-3. Ist der Träger die
   einzige Leitung, braucht es zwei Vertretungen; eine allein reicht nie.
3. **Zusätzliche Bremsen.** Der Fall wird frühestens 24 h nach der Eröffnung freigegeben (Wartefrist). In dieser Zeit
   gehen Benachrichtigungen an alle bestätigten Kanäle des Trägers und an die Vertragsadresse. Das Verfahren ist nur
   „persönlich“ oder „Rückruf“, nie „schriftlich“. Protokolliert wird jede Benennung, Freigabe und Ablehnung, ohne
   Personendaten.
4. **Was ausdrücklich nicht kommt.** Der Betreiber ist nie Freigebender und erhält kein Token und keinen Einblick in
   Fälle. Es gibt keinen Notschlüssel und keine Offline-Freigabe. Die bestehende Option A (persönliche Übergabe durch
   den Betreiber, `werkzeug/kontofaktor-uebergeben.mjs`, Server gestoppt) bleibt der einzige Betreiberweg und bleibt
   unverändert.

## Schalter und Umfang

- `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true`. Er gilt nur, wenn zusätzlich `CENTRIC_KONTOWIEDERHERSTELLUNG=1`
  gesetzt ist. Vorgabe: aus. Eintrag in `RELEASE-SCHALTER.json`.
- Bausteine:
  - Rolle `freigabe` (Rechtematrix: nur Verlustweg)
  - Benennung mit Wartefrist und Widerspruch
  - Zählregel im Kern (`fallFreigeben`: Vertretung zählt nur, wenn im Betrieb weniger als zwei geeignete Leitungen
    sind)
  - Wartefrist
  - Tests: Selbstfreigabe, zwei Vertretungen allein, Vertretung bei zwei Leitungen, Widerspruch, Schalter aus,
    Betreiberzugang
- Offene Frage an die Koordination: Ist die Vertragsadresse als zweiter Bestätigungskanal ausreichend? Die
  Alternative wäre, die Benennung durch die Vertretung selbst im Rückruf über eine Telefonnummer aus dem Vertrag
  bestätigen zu lassen.
