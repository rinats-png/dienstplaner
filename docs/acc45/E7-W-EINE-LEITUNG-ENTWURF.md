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

## Stand der Umsetzung (W11b, 2026-12-03, Branch `w11/e7w`; dunkel, Schalter aus)

Gebaut hinter `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG`. Er schaltet nur bei genau `true` ein und nur zusammen mit
`CENTRIC_KONTOWIEDERHERSTELLUNG=1`. Ist er aus, gilt das bisherige Verhalten: Die Wege antworten 404, ein Code der Rolle
`freigabe` ist unbekannt (403), und Fälle werden wie vorher eröffnet und geprüft.

| Baustein | Ort |
|---|---|
| Rolle `freigabe` (kein Recht, nicht bekannt, nicht vergebbar, nicht in `MATRIX`) | `server/lib/rechte.mjs` (`VERTRETUNG_ROLLE`, `VERTRETUNG_RECHTE`), Zeile in `RECHTEMATRIX.md` |
| Kern: Vertretungsfall, Zählregel, Wartefrist, Benennung vor Eröffnung | `server/lib/kontowiederherstellung.mjs` |
| Benennung: Vertragsadresse, 72 h, Widerspruch, Epoche | `server/lib/kontowiederherstellung-vertretung.mjs` |
| Anmeldeweg für den Code der Vertretung, Eröffnung und Freigabe | `server/funktionen/daten.mjs`, `server/lib/kontowiederherstellung-zugang.mjs` |
| Wege `POST /api/vertretung/benennen`, `bestaetigen`, `widersprechen` | `server/funktionen/vertretung.mjs`, Routeninventar |
| Prüfungen | `pruefungen/e7w-vertretung-kern.test.js`, `-benennung.test.js`, `-http.test.js` (`pruefung:kontowiederherstellung-verlust`) |

### Entscheidungen, wo der Entwurf offen war (sicherheitsstreng, fail-closed)

1. **Zählregel.** n ist die Zahl der Leitungen des Betriebs außer dem Träger, gezählt aus dem gespeicherten Bestand.
   Gezählt wird jede Person mit Rolle Leitung, die nicht anonymisiert ist, auch ohne Zugang oder Faktor. Es zählen
   höchstens `max(0, 2 − n)` Vertretungen. Daraus folgt: Bei n = 1 geben die Leitung und eine Vertretung frei, bei n = 0
   zwei Vertretungen, bei n ≥ 2 keine Vertretung. Eine unbestimmbare Zahl zählt wie n ≥ 2. Die Zählung wird bei jeder
   Freigabe frisch bestimmt. Zählen danach mehr Vertretungen als erlaubt, verfallen ihre Freigaben.
2. **Vertretungsfall.** Ob ein Fall ein Vertretungsfall ist, wird bei der Eröffnung festgelegt und im Fall vermerkt. Nur
   in einem solchen Fall zählt die Rolle `freigabe`. Weil der Antrag sonst nach 24 h abläuft und die Freigabe frühestens
   nach 24 h kommen darf, ist ein Vertretungsfall **48 h** offen: 24 h Wartefrist, danach 24 h für die Freigabe.
   Teilfreigaben sind während der Wartefrist möglich. Die Freigabe, die das Token ausstellt, wird davor abgewiesen,
   ohne dass etwas geschrieben wird. Das Token endet spätestens mit dem Fall.
3. **Nur „persönlich“ oder „Rückruf“** gilt im Vertretungsfall für alle Freigebenden, auch für die Leitung.
4. **Benennen, bevor etwas verloren geht.** Die Benennung muss vor der Eröffnung wirksam sein, also bestätigt, 72 h alt
   und ohne Widerspruch. Ebenso muss der Faktor der Vertretung vor der Eröffnung bestehen (H1 wie bei Leitungen).
5. **Vertragsadresse** ist `kontakt` im Betreiberstamm. Die Leitung kann sie nicht ändern (`BETREIBERSTAMM` in
   `rechte.mjs`). Ohne gültige Adresse gibt es keine Benennung (409). Die Bestätigung muss **innerhalb** der 72 h
   kommen, sonst verfällt die Benennung. Die Mail enthält einen Bestätigungscode. Bestätigt wird nur per POST, nie per
   GET-Link, weil Mailscanner Links vorab aufrufen. Die offene Frage oben bleibt für die Koordination: Der Rückruf über
   eine Telefonnummer aus dem Vertrag ist nicht gebaut.
6. **Widerspruch** ist jederzeit möglich, nicht nur während der 72 h, denn er nimmt nur etwas weg. Ohne Kennung trifft er
   alle Benennungen des Betriebs. Danach zählt die Vertretung nie mehr; eine neue Benennung ist nötig.
7. **Höchstens zwei** nicht widersprochene Benennungen je Betrieb, denn mehr als zwei braucht der Fall n = 0 nicht.
8. **Schlüsselepoche.** Benennungen sind an die Epoche gebunden wie die Fälle. Nach einer zurückgespielten Sicherung
   gilt keine Benennung mehr. So kann ein Widerspruch, der nach dem Sicherungsstand ausgesprochen wurde, nicht verloren
   gehen.
9. **Die Vertretung meldet keinen eigenen Fall.** Ihr Code öffnet nur `beginnen` und `bestaetigen` für den eigenen
   Faktor sowie `verlust-freigeben` und `verlust-ablehnen`. Für sie gilt die Faktorpflicht. Abschalten, Neugenerierung
   und eine Sitzung gibt es nicht (403 `nur-freigabe`). Verliert sie ihren Faktor, wird neu benannt.
10. **Ablehnen** darf eine Vertretung im Vertretungsfall. Das ist sicher, denn es beendet den Fall nur. Die Sperre nach
    zwei Ablehnungen verschiedener Personen gilt unverändert.
11. **Rechte zum Benennen und Widersprechen** hat `roles.assign`, also Leitung und die Altrolle Kunde, wie bei
    Einladungen. Benennen verlangt eine frische Bestätigung, Widersprechen nicht.
12. **Identität.** Auch die Vertretung gibt die Personalnummer des Trägers aus ihrer Identitätsprüfung an. Es gilt
    dieselbe Prüfung wie für Leitungen.

### Grenzen, die bleiben

- Den Code der Vertretung sieht die benennende Leitung einmal. Eine einzige Leitung, die zugleich die Vertragsadresse
  liest, kann sich selbst als Vertretung eintragen. Das Verfahren verhindert das nicht. Es macht es nur sichtbar: Mail
  an die Vertragsadresse, 72 h Widerspruchsfrist, Protokoll, im Fall eine Wartefrist von 24 h mit Nachricht an Träger
  und Vertragsadresse. Ob das genügt, gehört zur offenen Frage oben.
- Eine Oberfläche für Benennen, Bestätigen und Widersprechen gibt es noch nicht. Die Wege sind dunkel und nur über die
  Schnittstelle erreichbar.
- Eine Liste der Benennungen für die Leitung ist nicht gebaut. Ein Widerspruch ohne Kennung trifft alle.
