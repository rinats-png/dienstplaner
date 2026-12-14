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
5. **Bestätigung nur per verifiziertem Rückruf** (Betreiberentscheidung 03.12.2026 abends, ersetzt den früheren
   Bestätigungscode per Mail an die Vertragsadresse; siehe Abschnitt „Umbau auf den verifizierten Rückruf“ unten). Die
   Vertragsadresse (`kontakt`) erhält nur noch die Nachricht bei Eröffnung eines Vertretungsfalls.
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
11. **Rechte zum Benennen und Widersprechen.** Widersprechen darf, wer `roles.assign` hat, also eine Leitung oder die
    Altrolle Kunde, wie bei Einladungen. Benennen darf seit dem Review W46 nur, wer die wirksame Rolle Leitung hat und
    an eine Person gebunden ist. Die Altrolle Kunde und Erstleitungscodes ohne Person bekommen 403, denn ohne Person
    greifen die Ausschlüsse über `von` nicht. Benennen verlangt eine frische Bestätigung, Widersprechen nicht.
12. **Identität.** Auch die Vertretung gibt die Personalnummer des Trägers aus ihrer Identitätsprüfung an. Es gilt
    dieselbe Prüfung wie für Leitungen.

### Grenzen, die bleiben

- Den Code der Vertretung sieht die benennende Leitung einmal. Sie kann ihn behalten. Der Rückruf und die
  Gegenzeichnung verhindern das nicht, denn sie bestätigen nur die Benennung, nicht, wer den Code später hält.
  Berichtigt im Review W46: Die benennende Person (`von`) wird mit jeder Freigabe der Vertretung in den Fall
  übernommen (`benanntVon`) und bei jeder Prüfung frisch aus der Benennung gelesen. Der Kern weist eine
  Vertretungsfreigabe ab (Grund `selbst-benannt`) in drei Fällen:
  - Die benennende Person ist der Träger, oder sie ist nicht bekannt.
  - Sie hat im selben Fall schon selbst freigegeben, oder gibt danach frei.
  - Eine zweite Vertretung im Fall wurde von derselben Person benannt.

  Damit stehen hinter den zwei Freigaben immer zwei verschiedene Menschen, auch wenn die benennende Leitung den Code
  behält. Zwei Ergänzungen aus der Nachprüfung W46:
  - Lehnt eine Vertretung ab, zählt für die Sperre nach zwei Ablehnungen die benennende Person. Eine Leitung und ihre
    Vertretung sind dort also eine Person.
  - Gibt eine Vertretung per Rückruf frei, ist ein Rückrufweg zur benennenden Person ausgeschlossen. Das gilt nur, wenn die benennende Person nicht über den Fall selbst freigibt. Darum lohnt es sich, eine
  Vertretung von einer Person benennen zu lassen, die im Fall nicht freigeben wird.
- Der Betrieb mit genau einer Leitung ist damit eng: Die einzige Leitung ist der Träger, und von ihr benannte
  Vertretungen zählen nie. Eine Vertretung, die zählen soll, muss eine andere Person mit wirksamer Rolle Leitung benennen.
  Das kann zum Beispiel eine zweite Leitung sein, die später geht. Sonst bleibt der Betrieb beim Betreiberweg
  (WIEDERHERSTELLUNG-GESTRANDETE-BETRIEBE.md).
- `rueckrufweg.person` ist eine freie Kennung, keine geprüfte Personenkennung des Betriebs. Das ist Absicht (Review W46,
  Befund a). Der Rückruf soll gerade eine Person erreichen, die außerhalb des Systems steht, etwa die Geschäftsführung des
  Vertragspartners. Sie hat oft kein Konto, eine Bindung an Personen des Bestands würde sie ausschließen. Geschützt wird der
  Weg auf andere Art:
  - Der Betreiber hinterlegt ihn.
  - Eine Leitung des Betriebs bestätigt ihn unabhängig.
  - Danach gilt eine Karenz von 7 Tagen.

  Die Kennung dient nur dem Ausschluss: Sie darf nicht gleich der benennenden, vermerkenden oder gegenzeichnenden Person
  sein, und im Vertretungsfall nicht gleich dem Träger.
- Die Wege sind dunkel. Oberfläche für Benennen, Widersprechen und Gegenzeichnen: Karte unten.
- Die Liste der Benennungen für die Leitung ist der Weg `POST /api/vertretung/liste` (E7W-LISTE, nur lesend,
  zugeordnet über die Betriebskennung). Ein Widerspruch ohne Kennung trifft weiterhin alle.
  Die Oberfläche dazu (nur lesend, Karte „Benennungen der Vertretung“ in der Zugangsverwaltung der Leitung,
  `src/ansichten/zugangsuebergang.jsx`) erscheint nur, wenn `GET /api/zugaenge-gemeinsam` das Kennzeichen
  `vertretungListe` liefert (Schalter und Verlustweg an). Dieselbe Karte führt Benennen, Widersprechen und Gegenzeichnen
  (13.12., dieselben Wege und Regeln). Auch `rueckrufweg-bestaetigen` (Kennung vom Betreiber). Ohne Oberfläche bleiben nur die Wege des Betreibers.
- Offen: Widersprechen, Gegenzeichnen und die Prüfung im Fall vergleichen zusätzlich die gespeicherte Stelle. Nach dem
  Umsortieren von Betrieben zeigt die Liste eine Benennung, die der Widerspruch nicht erreicht.

## Umbau auf den verifizierten Rückruf (W20, 2026-12-03 abends, Branch `w20/e7w-rueckruf`; dunkel, Schalter aus)

Grundlage: ENTSCHEIDUNG-BETREIBER-2026-12-03.md, „Nachtrag 03.12.2026, abends“. Bestätigt wird nur per verifiziertem
Rückruf über einen unabhängig bestätigten, bereits hinterlegten Kontaktweg zu einer tatsächlich berechtigten anderen
Person. Eine Selbstfreigabe über ein Postfach der antragstellenden Leitung gibt es nicht. Ist keine unabhängige
Identitätsprüfung möglich, gibt es keine Freigabe.

**Analyse: wo die Sicherheit an der Vertragsadresse hing**

- Benennen/Bestätigen: Der Bestätigungscode ging per Mail an `kontakt`. Wer dieses Postfach liest, oft die einzige
  Leitung selbst, konnte die eigene Benennung bestätigen. `kontakt` ist außerdem eine Rechnungsangabe, die der Betreiber
  ändern kann (`KAUFMAENNISCHE_FELDER`). Laut WIEDERHERSTELLUNG-GESTRANDETE-BETRIEBE.md (A-4, E-D4) ist sie ausdrücklich
  kein Bestätigungsweg.
- Freigabe im Fall: Die Vertretung zählte, sobald ihre Benennung über die Vertragsadresse bestätigt war. Die
  Nachricht an `kontakt` bei Eröffnung ist nur ein Hinweis, keine Prüfung.
- Art „Rückruf“ bei `verlust-freigeben`: Das war eine Behauptung ohne Angabe, über welchen Weg zurückgerufen wurde.
- Hinterlegte, unabhängig bestätigte Kontaktwege im Modell: Mailadressen von Konten (`emailVerifiziertAm`) bestätigt
  nur die Person selbst, also nicht unabhängig, und eine Vertretung hat kein Konto. Telefonnummern stehen im Bestand
  (`telefon`, `mobil`). Die Leitung kann sie ändern, und sie sind nicht bestätigt. Einen geeigneten Weg gab es also
  nicht.

**Gebaut**

- Rückrufweg (`rueckrufweg:<id>`, `lib/kontowiederherstellung-vertretung.mjs`):
  - Nur Telefon. Gespeichert wird keine Nummer, sondern nur ein Bezug in die Vertragsunterlagen und eine pseudonyme
    Kennung der angerufenen Person.
  - Ein Weg wird hinterlegt und dann von einer **zweiten** Person bestätigt.
  - Geeignet ist er nur, wenn er vor der Benennung (im Fall: vor der Eröffnung) hinterlegt und bestätigt war, nicht
    widerrufen ist, nach der Bestätigung nicht geändert wurde und aus derselben Epoche stammt. Die antragstellende
    Leitung (im Fall: Träger und Freigebende) darf weder die angerufene Person sein noch den Weg hinterlegt, bestätigt
    oder geändert haben.
- Benennen ohne geeigneten Weg: 409 `kein-rueckrufweg` (fail-closed). Es gibt keinen Bestätigungscode und keine Mail
  mehr. `POST /api/vertretung/bestaetigen` antwortet immer 409 `rueckruf-erforderlich`.
- Rückrufvermerk (`benennungRueckrufVermerken`):
  - Erfasst wird, wer wann über welchen Weg verifiziert hat und wer gegengezeichnet hat.
  - Es braucht zwei verschiedene Personen; keine davon ist die Leitung oder die angerufene Person.
  - Der Vermerk ist einmalig und nur innerhalb von 72 h ab der Benennung möglich, nicht nach einem Widerspruch.
- Wirksamkeit wird bei jeder Freigabe frisch geprüft, auch der Weg (`benennungWirksamPruefen`). Ein Widerruf des Wegs
  lässt auch eine schon erteilte Teilfreigabe verfallen.
- Im Vertretungsfall zählt `verfahren: "rueckruf"` nur mit `rueckrufweg` und nur, wenn der Weg die Bedingungen oben
  erfüllt. Sonst antwortet der Weg mit 403 `rueckruf-ohne-weg`; „persönlich“ bleibt möglich. Der Weg wird in der
  Freigabe festgehalten.
- Unverändert:
  - 72 h für die Benennung, 24 h und 48 h für den Vertretungsfall
  - Epoche
  - Zählregel
  - Widerspruch sperrt den Code
  - Schalter nur bei genau `true`
  - Betreiber ohne Weg zur Benennung und ohne Freigabe

**Offene Entscheidungsfrage** — entschieden am 04.12.2026 (Nr. 1, Abschnitt unten). Der Vorschlag eines zweiten
Betreiberkontos (Bestätigung und Gegenzeichnung) ist verworfen und nicht gebaut; „Rückruf“ im Vertretungsfall bleibt
zulässig wie gebaut, nur über einen vorab bestätigten Weg zu einer anderen Person als dem Träger (jetzt mit Karenz).

## Ausrichtung auf Betreiberentscheidung 04.12.2026 Nr. 1 (W46, Branch `w46/e7w-rueckruf`; dunkel, Schalter aus)

Grundlage: ENTSCHEIDUNG-BETREIBER-2026-12-04.md Nr. 1 (verbindlich). Der einzige personengebundene Betreiber vermerkt den
verifizierten Rückruf mit frischem zweitem Faktor. Rückrufwege bestehen vor dem Vorfall, sind unabhängig bestätigt und
gegen unkontrollierte Änderung geschützt. Eine tatsächlich berechtigte andere Person des Betriebs zeichnet gegen. Keine
Selbstfreigabe, kein zweiter gewöhnlicher Betreiberzugang. Ohne Nachweis und Gegenzeichnung bleibt die Sperre.

**Ablauf**

1. Rückrufweg: der Betreiber hinterlegt ihn aus den Vertragsunterlagen (`POST /api/vertretung/rueckrufweg-hinterlegen`,
   frischer Code aus der App). Eine Leitung des Betriebs bestätigt ihn (`…/rueckrufweg-bestaetigen`, frische
   Bestätigung). Geeignet ist er erst 7 Tage nach der Bestätigung (`RUECKRUFWEG_KARENZ_MS`).
2. Benennung wie bisher durch eine Leitung (`…/benennen`), nur mit einem geeigneten Weg, den sie nicht kontrolliert.
3. Der Betreiber ruft über den Weg zurück und vermerkt den verifizierten Rückruf (`…/rueckruf-vermerken`, frischer Code
   aus der App). Das allein bewirkt nichts.
4. Eine andere Leitung desselben Betriebs zeichnet gegen (`…/gegenzeichnen`, frische Bestätigung; nicht die benennende,
   nicht die angerufene Person). Erst jetzt ist der Rückruf vermerkt; wirksam wird die Benennung 72 h nach der Benennung.
5. Im Vertretungsfall zählt die Vertretung nur mit diesem Vermerk (frisch geprüft, auch der Weg). Ohne ihn: dasselbe
   Nein wie bisher, kein Token.

**Karenz bzw. Änderungsschutz: gewählt und warum**

Gewählt: beides. Die Karenz von 7 Tagen ab der Bestätigung durch den Betrieb, dazu die Bestätigung durch eine zweite,
unabhängige Seite (Betreiber hinterlegt, Leitung bestätigt; nie zwei Betreiber-Kennungen).

- Die Karenz ist am Server nachprüfbar und unabhängig davon, wer handelt. 7 Tage sind länger als die Wartefrist einer
  Benennung (72 h) und ein ganzer Vertretungsfall (48 h). Ein kurz vor dem Vorfall angelegter oder ersetzter Weg ist
  also für genau diesen Vorfall nie geeignet, auch wenn Betreiber und eine Leitung mitgespielt hätten.
- Ändern lässt sich ein Weg nicht. Eine Änderung heißt Widerruf und neuer Weg, und dann beginnt die Karenz neu. Ein
  Änderungsvermerk nach der Bestätigung macht den Weg ungeeignet, ein Widerruf ebenso, auch für schon erteilte
  Teilfreigaben.
- Ein reiner Bestätigungsweg ohne Frist hülfe nicht gegen eine Absprache zwischen den beiden Bestätigenden. Eine reine
  Frist ohne zweite Seite hieße, dass der Betreiber allein Wege anlegt. Deshalb beides.

**Abgleich w20 → Nr. 1**

| Anforderung | im Code wo | Test | Lücke (w20) → geschlossen |
|---|---|---|---|
| Einziger personengebundener Betreiber vermerkt den Rückruf | `funktionen/vertretung.mjs` `betreiber()`, `…/rueckruf-vermerken`; Bibliothek `benennungRueckrufVormerken`, `istBetreiberKennung` | `e7w-nr1-rueckruf` „Betreiber vermerkt …“, „kein zweiter Betreiberzugang …“ | kein HTTP-Weg, beliebige Kennungen → nur Betreiber, genau ein nutzbarer Betreibercode (sonst 409 `mehrere-betreiber`), Kennung `betreiber:` Pflicht |
| mit frischem zweitem Faktor | `betreiber()`: sechs Ziffern + `betreiberFaktorFrisch`, Faktor muss eingerichtet sein | „ohne frischen zweiten Faktor …“ | fehlte → ohne Code, falscher Code, Wiederherstellungscode: 401 |
| Rückrufweg vor dem Vorfall | `rueckrufwegGeeignet` (`vorMs` = Benennung bzw. Eröffnung) | „Rückrufweg innerhalb der Karenz oder nach dem Vorfall …“; w20 „Vertretungsfall: Rückruf …“ | war gebaut; jetzt über HTTP belegt |
| unabhängig bestätigt | Betreiber hinterlegt, Leitung bestätigt (`…/rueckrufweg-hinterlegen`, `…/rueckrufweg-bestaetigen`); nie zwei Betreiber-Kennungen | „Rückrufweg: der Betreiber allein bestätigt nicht …“; Kern „zwei Betreiber-Kennungen …“ | kein HTTP-Weg, zwei beliebige Personen (Fixtures: zwei Betreiber) → Betreiber + Leitung |
| gegen kurzfristige Änderung geschützt | `RUECKRUFWEG_KARENZ_MS` (7 Tage) in `rueckrufwegGeeignet`; Änderung = Widerruf + neu | „Karenz: … Grenze“, „Rückrufweg innerhalb der Karenz …“ | fehlte (Bestätigung eine Millisekunde vor dem Vorfall genügte) |
| Gegenzeichnung durch berechtigte andere Person des Betriebs | `…/gegenzeichnen` (wirksame Rolle Leitung, Betrieb der Benennung), `benennungGegenzeichnen` | „Gegenzeichnung durch eine nicht berechtigte Person …“, „… aus einem anderen Betrieb …“ | kein HTTP-Weg → Planung/Betreiber 403, fremder Betrieb 404 wie unbekannt |
| keine Selbstfreigabe | `benennungRueckrufVermerken` (`selbst`: benennende Leitung, angerufene Person); Kern `freigebenderUnzulaessig` (Träger) | „Selbstfreigabe: …“ | Bibliothek gebaut, über HTTP jetzt belegt |
| kein zweiter Betreiberzugang | `zweiter-betreiber`, `kein-betreiber`; `rueckrufNachNr1` in `benennungWirksamAb` | „kein zweiter Betreiberzugang …“; Kern „Vermerk ohne Betreiber …“ | w20-Vorschlag „zweites Betreiberkonto“ (nur Doku und Fixtures) → entfernt; ein alter Vermerk ohne Betreiber wirkt nie |
| ohne Nachweis und Gegenzeichnung gesperrt | `rueckrufNachNr1`, `benennungWirksamPruefen`, Kern `vertretungNochGueltig` | „ohne Gegenzeichnung bleibt es gesperrt …“, „ohne Betreibervermerk keine Gegenzeichnung …“ | — (fail-closed schon in w20, jetzt mit Betreibervermerk belegt) |
| Ablösebuch nicht wirksam → gesperrt (Z10) | `verlustwegAn` (zusammengeführt), `vertretung.mjs`: `abloesebuchWirksam` vor jedem Weg | „CENTRIC_ABLOESEBUCH fehlt …“, „Ablösebuch nicht prüfbar …“ | w20 kannte Z10 nicht → Wege 404 bzw. 503 |

Rot vor grün: `e7w-nr1-rueckruf.test.js` gegen den zusammengeführten Stand ohne die Änderungen: 12 von 12 rot.

**Grenzen, die bleiben**

- Bootstrap im Betrieb mit genau einer Leitung: Die erste Benennung kann nur eine ANDERE Leitung gegenzeichnen. Gibt es
  keine, bleibt E7-W für diesen Betrieb gesperrt (fail-closed). Ob dafür etwa die vertragsberechtigte Person mit eigenem
  Zugang gegenzeichnen darf, ist eine Betreiberentscheidung.
- „Einziger Betreiberzugang“ zählt nutzbare Betreibercodes in der Ablage. Ob ein Code personengebunden ist, steht nicht
  in der Ablage; das sichert E-8 organisatorisch.
- Eine Oberfläche für die neuen Wege gibt es nicht; sie sind dunkel und nur über die Schnittstelle erreichbar.
