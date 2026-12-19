# Entscheidungsvorlage K4-GF-1: Gate-Felder für Wiederherstellung und Abbruch (A.8)

Paket K4-P8. **Nur Text.** Diese Vorlage ändert kein Gate, keine Freigabedatei und keine Datei unter `werkzeug/`
(insbesondere nicht `werkzeug/release-pruefung.mjs`). Eine Umsetzung braucht die Entscheidung unten, ein eigenes Paket und
das unabhängige Review. Keine Personendaten, keine Hosts, keine Schlüssel.

Stand: 2026-12-11, gegen `origin/acc45/steuerung-archiv` (3ffb37a0). Status der Entscheidung: **offen** (nicht dringend).

## 1. Sachverhalt

Gefragt war ein Vorschlag, welche Felder die Freigabedatei und das Gate für Wiederherstellung und Abbruch führen. Der
ursprüngliche Entwurf („Wiederherstellung und K4 2026-11-24“, Teil A.8, Sitzungsablage) liegt nicht im Repository. Diese
Vorlage geht deshalb vom **Ist-Stand des Werkzeugs** aus (`werkzeug/release-pruefung.mjs`) und benennt, was noch nicht
geführt wird. Ob der Entwurf mit „Gate-Felder (A.8)“ mehr meinte als die hier genannten Lücken, ist **offen** (siehe 6).

**Ist: was die Freigabedatei und das Gate heute führen und prüfen**

| Bereich | Felder der Freigabedatei | Prüfung heute | Stelle |
|---|---|---|---|
| Abbruchtabelle A.8 | `erstwechselAusnahme.widerrufbuchProbe.abbruchBedingungen[]` (16 IDs) | Menge muss der Abbruchtabelle entsprechen (E8) | `ausnahmeSchema` (Z. 1168), Runbook §6 |
| Abbruchbeleg vor T0 | Datei `abbruch-A-VOR[-n].json` mit festen Feldern `id, releaseId, kandidat, digest, zeit, deployExit, startzustand{…}` | strenges Schema, Startzustand „erfolgt / nicht-erfolgt / unklar“, Verbrauch der Ausnahme (F10, E15) | `ABBRUCH_VOR_FELDER` (Z. 1235) |
| Abbruchbeleg nach T0 | Datei `abbruch-<ID>.json` | nur `id` (aus A.8), `releaseId`, `kandidat`, `digest`, `zeit` geprüft; **weitere Felder frei** (WH3) | Z. 1521–1535 |
| Wiederholung nach Abbruch | `wiederholung{ versuch, ursache, vorversuch{…abbruchNachweis}, freigabe{…quittung}, staging{…} }` | streng (WH1–WH8) | `wiederholungSchema` (Z. 1434) |
| Rückweg | `rueckweg{ strategie r0 oder ruecksprung, entscheidungO1 a/b/c, entscheidungO2 a/b }` | Strategie und Entscheidungsbuchstaben; keine Verknüpfung mit einem Nachweis | `g7Rueckweg` (Z. 1797) |
| Migration | `migration{ freigegeben, basisCommit, abgedeckt[], bericht }` | `bericht` nur **nicht leer** (Freitext); kein Pfad, kein Hash, keine Form | `g5Migration` (Z. 1093) |
| Sicherung, Restore-Probe | keine Felder; Statusdateien der Sicherung | Sicherung ≤ 26 h, Restore-Probe ≤ 35 Tage (E11, G6) | `probePruefen` |

**Was die Freigabedatei nicht führt** (Lücken)

- **L-1 Nachweis der Wiederherstellungsstrategie / Neustart-Nachweis (K4 Pfad 0).** Das ausgefüllte Formular
  (`docs/acc45/vorlagen/K4-NEUSTART-NACHWEIS.md`) liegt bewusst außerhalb des Repositorys. Das Gate kann weder prüfen, dass es
  existiert, noch dass es zu diesem Kandidaten gehört; `migration.bericht` ist ein freier Text.
- **L-2 Abbruchbeleg nach T0 ohne Mindestform.** Außer A-VOR hat kein Abbruchbeleg ein festes Schema. Es fehlt der Bezug zur
  Vorfalldatei (`docs/acc45/VORFALL-<datum>-<id>.md`) und zur ausgeführten Folge (R0 ja/nein).
- **L-3 Keine Bindung an die Vorwärts-Reparatur-Probe.** `rueckweg.strategie` sagt „r0“, belegt aber nicht, dass die Probe K4-P4
  (Vorwärts-Reparatur, Datenrücksprung mit neuer Schlüsselepoche) für diesen Kandidaten gelaufen ist. Der CI-Schritt dafür fehlt
  noch (`pruefung:k4-vorwaerts-reparatur` steht als vorläufige Ausnahme in `pruefungen/ci-abdeckung-ausnahmen.json`); das Gate
  könnte sich derzeit auf keinen CI-Nachweis stützen.

## 2. Warum der Betreiber entscheiden muss

Das Release-Gate ist eine Sicherheitsgrenze. Jede Änderung an `werkzeug/release-pruefung.mjs` liegt in den
Code-Owner-Pfaden (`codeOwnerPfade`), verändert die Schemaprüfung der Freigabedatei und damit, was eine künftige Freigabe
enthalten muss. Die Betreiberentscheidung vom 2026-11-25 („Pfad 0“) lautet ausdrücklich: **keine Gate-Änderung, keine
pauschale Gate-Ausnahme**; K4-P8 ist für spätere Kundenmigrationen zurückgestellt.

## 3. Optionen

**Option A: keine Gate-Änderung (Pfad 0 bleibt wie entschieden).** Der Neustart-Nachweis bleibt Prozessnachweis (Vorlage,
Runbook §8, Vier-Augen-Schritt); `migration.bericht` bleibt Freitext.
- Vorteile: kein Eingriff vor `v4-r1`, kein neues Review, keine neue Fehlerquelle im fail-closed-Gate.
- Nachteile: L-1 bis L-3 bleiben; die Bindung des Nachweises an den Kandidaten hängt an der Sorgfalt von Betreiber und
  Zweitperson, das Gate erkennt ein Fehlen nicht.

**Option B: kleine, optionale Felder (Vorschlag).** Neue Felder sind optional und verlangen, wenn vorhanden, strenge Form
(Muster `genauSchluessel`, wie `wiederholung`). Pflicht werden sie erst, wenn der Betreiber es später ausdrücklich beschließt.
1. `migration.nachweis`: `{ art: "neustart" | "probe", pfad, sha256, datum }`. `pfad` liegt unter
   `docs/acc45/releases/<id>/` und muss in HEAD vorhanden sein, `sha256` ist der Hash dieser Datei (Muster
   `abbruchNachweis`). Für Pfad 0 ist das ein **Kurzbericht ohne Personenbezug** (Vorlage K4-P6, nur der erforderliche
   Umfang), nicht das ausgefüllte Formular. Dessen Inhalt bleibt außerhalb des Repositorys. `migration.bericht` bleibt
   zunächst erhalten und wird bei vorhandenem `nachweis` auf diesen Pfad festgelegt.
2. `rueckweg.nachweis`: `{ pfad, sha256 }` auf einen Kurzbericht zur Strategie (A.7, soweit sie in
   `K4-NEUSTART-NACHWEIS.md` und Runbook abgebildet ist). Keine Aussage zur Probe K4-P4 (siehe Option C).
3. Mindestform für jeden `abbruch-<ID>.json` (nicht nur A-VOR): `id, releaseId, kandidat, digest, zeit` wie heute, dazu
   `folge` (`"R0"` oder `"keine"`) und `vorfall` (Pfad der Vorfalldatei, Pfadform wie `ursache.behebung`). Altbelege
   ohne diese Felder bleiben für den Verbrauch (F10) weiter lesbar; fehlende neue Felder sind dann nur ein Hinweis, kein NO-GO.
- Vorteile: schließt L-1 und L-2 mit überschaubarem Umfang, ohne neue Pflicht für `v4-r1`.
- Nachteile: Eingriff in ein fail-closed-Gate (jedes neue Feld ist eine neue NO-GO-Fläche, ein falsch geformter Abbruchbeleg
  wird „unklar“ und kann Folge-Releases dauerhaft sperren); Aufwand etwa 1 bis 2 PT mit Tests und Review (Schätzung).
  Ein Hash über ein Dokument mit wenigen Zahlenwerten lässt sich bei bekanntem Inhalt nachrechnen; deshalb nur den
  Kurzbericht ohne Personenbezug verhashen, nie das ausgefüllte Formular.

**Option C: Option B plus Bindung an CI-Nachweise.** Zusätzlich `rueckweg.vorwaertsReparatur: { lauf, sha256 }` auf einen
Staging- oder CI-Lauf von K4-P4 und feste Zeitgrenze.
- Vorteile: schließt auch L-3 maschinell.
- Nachteile: setzt voraus, dass `pruefung:k4-vorwaerts-reparatur` und `pruefung:k4-altbestand` im Workflow laufen
  (Workflow-Änderung bündelt der Betreiber; Abschnitt „vorläufig“ in `CI-ABDECKUNG.md`); größter Eingriff, höchstes Risiko
  von Fehlsperren; Nutzen erst bei einer Kundenmigration.

## 4. Empfehlung

**Option A jetzt, Option B als Vormerkung für die erste Kundenmigration, Option C erst, wenn K4-P4 und K4-P3 in der CI laufen.**
Begründung: Für `v4-r1` genügt Pfad 0 ohne Gate-Änderung (so entschieden); ein Eingriff in `release-pruefung.mjs` kurz vor
dem Erstwechsel erhöht das Risiko, ohne etwas zu belegen, was die Betreibersitzung nicht ohnehin belegt. Bei der ersten
Kundenmigration ist L-1 die wichtigste Lücke; Option B schließt sie billig.

## 5. Folgen, Risiken, Dringlichkeit

- **Folge bei A:** keine Änderung. Das Restrisiko (Nachweis fehlt oder passt nicht zum Kandidaten, ohne dass das Gate es merkt)
  bleibt in Betreiberhand und im Vier-Augen-Schritt des Runbooks.
- **Folge bei B oder C:** eigenes Paket (Modell Opus, Sicherheit), test-first mit Mutationen gegen die neuen Schemaprüfungen,
  unabhängiges Review, Code-Owner-Freigabe des Betreibers für `werkzeug/release-pruefung.mjs`; Nachführung von
  `RUNBOOK-ERSTWECHSEL-V4R1.md` und `RELEASE-PROZESS.md`; Gate-Prüfungen der bestehenden Freigabedateien dürfen sich nicht ändern.
- **Dringlichkeit:** niedrig. Keine Frist, kein Blocker für `v4-r1`.
- **Ohne Antwort:** läuft alles unverändert weiter (faktisch Option A). Schweigen ist keine Zustimmung zu B oder C.

## 6. Offene Fachfragen (nichts angenommen)

1. Inhalt von A.8 im ursprünglichen Entwurf liegt nicht im Repository: Meinte „Gate-Felder (A.8)“ nur die hier genannten Lücken
   oder weitere Felder (z. B. Dauer der Wiederherstellung, Wiederherstellungskonzept M-6/M-9)? Bitte den Entwurf abgleichen.
2. Soll ein Neustart-Nachweis (L-1) überhaupt vom Gate geprüft werden, oder bleibt er bewusst Betreibersache außerhalb des Gates?
3. Ob der CI-Schritt für K4-P3/K4-P4 absehbar kommt (Voraussetzung für Option C), entscheidet der Betreiber mit der
   Workflow-Bündelung.

## 7. Antwortform

`K4-GF-1 A`, `K4-GF-1 B` oder `K4-GF-1 C`. Status: offen. Der Eintrag gehört bei Annahme in die Entscheidungsliste
(`docs/acc45/ENTSCHEIDUNGSLISTE.md`); das ist hier nicht geschehen.
