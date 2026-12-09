# E-KONTO-3 A: Stundenkonto über den Jahreswechsel (Entwurf)

Stand 09.12.2026, Zweig `feat/stundenkonto-uebertrag`. Betreiberentscheidung „E-KONTO-3 A“: Der volle Saldoübertrag ist Standard.
Ein Betrieb kann Übertragsgrenzen (plus und minus) und einen bewusst gewählten Neustart für ein Jahr einstellen.

## Rechenregel (rein abgeleitet, keine Buchung)

Konto(Monat M im Jahr J) = Anfang(J) + Σ (Ist − Soll) ab dem Kontobeginn bzw. 1. Januar bis M. Die Summe rechnet wie bisher (ANW-T01-1).

Anfang(J):
1. **J ≤ 2026** (bisherige Jahre): `stundenuebertrag` der Person, wie bisher. Nichts Bestehendes ändert sich.
2. **J ≥ 2027 und die Person hatte im Vorjahr ein Konto:** Regel(J) angewandt auf den **Endsaldo(J−1)**. Ein Konto im Vorjahr hat,
   wessen Kontobeginn spätestens am 31.12. des Vorjahres lag und wer spätestens dann eingetreten ist. Maßgeblich ist der Kontobeginn
   des Dezembers (`kontobasis`): Bei einem abgeschlossenen Dezember der des Abschlusses, sonst der heutige.
3. **Sonst** (Kontobeginn oder Eintritt erst im Jahr J): `stundenuebertrag` als Anfangssaldo.

Endsaldo(J−1): Bei einem abgeschlossenen Dezember das eingefrorene Konto (`k`), sonst das Konto zum 31.12., live gerechnet
(`kontoPrognose`, Dezember). Wegen der Rekursion rechnet es wieder mit Anfang(J−1). Gerundet wird auf 0,1 h, wie das angezeigte Konto.

**Doppelte Anrechnung ausgeschlossen:** `stundenuebertrag` wirkt genau einmal, nämlich im ersten Kontojahr bzw. in den Altjahren
bis 2026. Danach steckt er im Endsaldo und läuft mit ihm weiter. Bisher wirkte er in jedem Jahr neu.

**Wiederholte Berechnung:** Es gibt keinen gespeicherten Übertrag, der sich aufsummieren könnte. Jede Rechnung leitet den Anfang
aus denselben Daten ab. Ein Regelwechsel oder Neustart gilt deshalb genau einmal.

## Regeln je Jahr (`einstellungen.stundenkontoUebertrag`)

```
{ "2027": { art: "grenzen", plus: 40, minus: 20, am, von }, "2028": { art: "neustart", am, von }, "2030": { art: "voll", am, von } }
```
- `voll`: Anfang = Endsaldo. Das ist die Vorgabe ohne Eintrag.
- `grenzen`: Anfang = Endsaldo, begrenzt auf [−minus, +plus]. Ein leerer Wert (null) heißt unbegrenzt. Die Regel gilt ab diesem
  Jahr, bis ein späterer `voll`- oder `grenzen`-Eintrag sie ablöst.
- `neustart`: Anfang = 0, **nur in diesem Jahr**. Im Folgejahr gilt wieder die letzte Grenze bzw. der volle Übertrag.
- **Nicht übertragen** = Endsaldo − Anfang. Der Wert wird ausgewiesen (Kontoblatt, Personalakte, Vorschau, Abschluss) und nie still verworfen.
- Ohne Eintrag gilt der volle Übertrag. Kappung und Neustart sind also aus, solange die Leitung sie nicht wählt.

## Schreibweg und Schutz
- Setzen nur `org.edit` (Leitung, Kundenrolle) über den Speicherweg (`uebertragZusammen`, `rechte.mjs`). Planung und andere Rollen
  behalten den gespeicherten Stand. Wann und Wer setzt der Server, mitgeschickte Werte zählen nicht.
- Erlaubt sind die Jahre ≥ 2027, frühestens das laufende und höchstens das nächste Jahr. Kein Monat des Jahres darf eine
  Abschlussgeschichte haben (abgeschlossen, wiedergeöffnet, exportiert, Revision, Korrektur).
- Grenzen sind 0 bis 10 000 h. Bei `grenzen` muss mindestens eine gesetzt sein.
- Protokoll je geändertem Jahr mit alter und neuer Regel, auch bei der Wiederherstellung.
- Neuanlage durch den Betreiber und `/api/bestand-anlegen` übernehmen keine mitgeschickten Regeln (`kontobeginnVerwerfen`).

## Abschluss (Freeze) und Lohn
- `ue` am Monatseintrag ist ab 2027 der Anfang des Jahres, ein abgeleiteter Wert. `uj: { v, n, r }` hält Vorjahressaldo,
  nicht übertragene Stunden und Regel fest, sobald ein Übertrag stattfand.
- Der Vorjahresdezember steht wie ein Vormonat in `vs` (abgeschlossen) bzw. `vo` (offen). Öffnet jemand ihn nach dem Abschluss wieder
  und korrigiert ihn, meldet die Lohnausgabe „Vormonat nach dem Abschluss geändert“, und der Export braucht die ausdrückliche Überstimmung
  (vorhandener Mechanismus).
- Abgeschlossene Monate behalten ihr Konto unverändert. Offene Monate rechnen mit dem heutigen Vorjahressaldo, so wie innerhalb des Jahres.
- `ja: 1` am Betriebseintrag bedeutet: Der Übertrag hat einen Jahresbezug. Der Hinweis „Übertrag ohne Jahresbezug“ entfällt dann.

## Grenzfälle
- **Aufbewahrung:** Nach einem Löschlauf (`aufbewahrung.zuletztGeraeumt`) können Plandaten eines Vorjahres fehlen. Liegt das Vorjahr
  ganz oder teilweise vor dem Löschhorizont und ist sein Dezember nicht abgeschlossen, ist das Konto „nicht verfügbar“ (null). Es wird
  dann nicht aus Lücken geschätzt.
- **Rollenschutz:** Wer die Ist-Daten des Vorjahres nicht sehen darf, bekommt kein Konto (null) statt eines Werts ohne Vorjahr.
- **Bestandsbetrieb ohne Kontobeginn:** Das Konto 2026 zählt ab dem 1. Januar 2026, Minusstunden vor der Einführung eingeschlossen.
  Der Übertrag trägt sie ins Jahr 2027. Die Vorschau zeigt das vor dem 1. Januar 2027. Abhilfe ist ein Kontobeginn (E-KONTO-1) oder
  bewusst ein Neustart 2027.
- **Kontobeginn verschoben** (nur nach dem letzten Abschluss): Abgeleitet wird mit der Grundlage des Dezembers. Hatte ein abgeschlossener
  Dezember ein Konto, wird es übertragen, auch wenn der heutige Kontobeginn im neuen Jahr liegt.
- **N1:** Ein wiedergeöffneter Monat rechnet mit seiner `kontobasis` statt mit dem heutigen Kontobeginn.

## Zahlenbeispiele (40-h-Woche, Rundung 0,1 h)
| Endsaldo 2026 | Regel 2027 | Anfang 2027 | nicht übertragen |
|---:|---|---:|---:|
| +52,5 | voll | +52,5 | 0 |
| +52,5 | grenzen +40 / −20 | +40,0 | +12,5 |
| −35,0 | grenzen +40 / −20 | −20,0 | −15,0 |
| −35,0 | grenzen +40 / unbegrenzt | −35,0 | 0 |
| +52,5 | neustart | 0 | +52,5 |

Beispiel Startsaldo: `stundenuebertrag` +10, Kontobeginn 2026-12-01, im Dezember +2,5. Endsaldo 2026 = +12,5, Anfang 2027 = +12,5.
Bisher stand 2027 wieder +10 im Konto.

## Bewusst nicht enthalten
- Keine Rechtsgrundlagen oder Fristen. Ob Kappung oder Neustart zulässig sind, prüft der Betrieb. Die Oberfläche sagt das sachlich.
- Keine Auszahlungs- oder Verfallsbuchung: Nicht übertragene Stunden werden ausgewiesen, ihre Behandlung regelt der Betrieb.
- Keine Eingabe des Startsaldos (E-KONTO-2 offen).

## Was sich nach der Auslieferung sichtbar ändert
- **Im Dezember 2026 keinen erwarteten Saldo als Stundenübertrag nachpflegen.** Die Sperre greift erst ab 2027; ein im Dezember
  nachgetragener Wert wirkt doppelt. Eine Änderung in diesem Monat bei laufendem Konto steht mit Warnung im Protokoll.
- Die Jahre bis 2026 und alle abgeschlossenen Monate bleiben unverändert.
- Ab Januar 2027 beginnt jedes Konto mit dem Saldo zum 31.12.2026 und nicht mehr beim Stundenübertrag. Das Kontoblatt zeigt
  „Übertrag aus 2026“ und, bei einer Grenze oder einem Neustart, die nicht übertragenen Stunden.
- Unter „Standorte und Schalter“ gibt es eine neue Karte „Jahreswechsel der Stundenkonten“ mit Regel und Vorschau je Person (nur Leitung).
- Die Lohnart Mehrarbeit in der Form „Kontostand“ enthält ab Januar 2027 den Übertrag, die Form „Zuwachs“ nicht.
- Korrigiert jemand einen Dezember ab 2026, kennzeichnet das System exportierte Monate des Folgejahres als „Kontostand veraltet“
  (Schalter `CENTRIC_LOHN_FOLGEMONATE`). Der Hinweis lautet dann nicht mehr „Übertrag im Januar pflegen“.
- Bestandsbetriebe ohne Kontobeginn tragen ihren Saldo 2026 einschließlich der Zeit vor der Einführung ins Jahr 2027. Vor dem
  Jahreswechsel sollte die Leitung den Kontobeginn prüfen (Vorschau).

## Nachtrag nach dem Review (09.12.2026)
- **B1 Startsaldo nicht mehr nachpflegen:** Ab 2027 trägt das Konto den Saldo selbst ins neue Jahr. Der Server weist jede Änderung
  von `stundenuebertrag` ab, sobald die Person in einem Vorjahr ein Konto hatte oder abgeschlossene Monate mit Konto vor dem
  laufenden Jahr hat. Das gilt für jede Rolle auf dem Speicherweg. Das bisher übliche Nachpflegen im Januar hätte sonst doppelt
  gewirkt. Im ersten Kontojahr bleibt eine Korrektur möglich und wird protokolliert („startsaldo“, alt → neu).
- **B2 Neustart ohne Vorjahressaldo:** Ein Neustart gilt auch dann, wenn der Vorjahressaldo nicht rechenbar ist. Der Anfang ist dann 0,
  das nicht Übertragene „unbekannt“. Die Karte „Jahreswechsel“ weist darauf hin, dass ein nie abgeschlossener Dezember nach Ablauf
  der Aufbewahrungsfrist zu „nicht verfügbar“ führt. Am Löschlauf ändert sich nichts. Folgepaket: den Jahressaldo vor dem Räumen
  festhalten.
- **B3 Leistung (nur dokumentiert):** Ohne abgeschlossene Dezember rechnet die Kette jedes offene Vorjahr live, und zwar neu bei jeder
  Änderung des Betriebsobjekts. Gemessen bei 400 Personen, Juni: 2027 etwa 0,3 s statt 0,12 s, 2029 etwa 0,7 s. Mit
  abgeschlossenen Dezembern bricht die Kette ab. Beobachten. Abhilfe wäre derselbe Jahresanker wie bei B2.
- **B4 Wiedereintritt:** Hat die Person abgeschlossene Monate mit Konto vor dem Jahr, wird ein schon angerechneter Startsaldo nicht
  erneut angerechnet. Das ist sichtbar: „Startsaldo … schon früher angerechnet (Wiedereintritt)“.
- **B5 Auslieferungsfenster:** Die Auslieferung muss vor dem ersten Abschluss eines Monats 2027 erfolgen. Ein Monat ab 2027, der noch
  ohne Jahresbezug abgeschlossen wurde, erscheint in der Lohnausgabe als „ACHTUNG: Abschluss ohne Jahresbezug … wiederöffnen und neu
  abschließen“.
- **B6 Lohnausgabe Januar:** Ist der Dezember des Vorjahres beim Abschluss des Januars offen, meldet die Lohnausgabe
  „Konto vorläufig — Vormonat offen (Dezember …)“. Das ist gewollt: Den Dezember vor dem Januar abschließen.
- **Nachprüfung R1–R4:** Ein im Vollschreiben fehlendes `stundenuebertrag` bleibt wie gespeichert. Eine neu hinzukommende Person,
  deren Kennung schon abgeschlossene Monate oder Plan-/Zeitdaten vor 2027 hat, wird nur mit Startsaldo 0 angenommen. Die Karte „Jahreswechsel“
  warnt vor dem Nachpflegen im Dezember 2026. Ein neu gesetzter, nicht numerischer Wert wird abgewiesen (422); schon so gespeicherte
  Werte blockieren nicht. Die Wiederherstellung protokolliert Änderungen des Startsaldos und wird deswegen nicht abgelehnt.
