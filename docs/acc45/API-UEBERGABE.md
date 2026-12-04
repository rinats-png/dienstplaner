# Übergabe an einen API-Worker

Stand 04.12.2026 abends (W101). Diese Seite gilt für einen Worker im API-Überbrückungsbetrieb, der den Gesprächsverlauf des Koordinators nicht kennt.
Pflichtlektüre: [`CLAUDE.md`](../../CLAUDE.md) (Architektur, Befehle, Sicherheit), [`RESSOURCENSTEUERUNG.md`](RESSOURCENSTEUERUNG.md) (Kontingent, Startsperre), [`API-UEBERBRUECKUNG-ISOLATION.md`](API-UEBERBRUECKUNG-ISOLATION.md) (Zelle, Gegenproben).
Den aktuellen Arbeitsstand enthält [`CENTRIC-STAND.md`](../CENTRIC-STAND.md), Abschnitt „Übergabestand“.

## Arbeitsregeln
1. **Test-first:** Zuerst ein roter Test, der das Ziel beschreibt, dann die Umsetzung. Keine Assertion abschwächen und keinen bestehenden Test lockern.
2. **Kein Push, kein Deploy, kein Serverzugriff.** Die Zelle hat dafür bewusst keine Zugangsdaten. Das Ergebnis ist ein Commit im API-Klon. Den Diff liefert ausschließlich `centric-api ergebnis`; die Übernahme prüft und erledigt der Koordinator.
3. **Schalter:** Keine Live-Schalter ändern. Neue Funktionen bleiben hinter Schaltern aus, die nur bei genau `true` gelten.
4. **Pins:** Die Pins `v4-3b-*` nur mit begründetem Nachtrag anfassen. Am besten bleiben `src/main.jsx` und `src/betreiber-2fa.jsx` unverändert.
5. **Tests:** Gezielt mit `npx vitest run <Datei>` und höchstens `--maxWorkers=2`. Den Volllauf macht nur der Koordinator. In neuen Tests keine Kurzliterale mit höchstens 3 Zeichen.
6. **Daten:** Nur synthetische Daten. Keine Zugangsdaten, Schlüssel oder Werte aus `.env`, `data/` oder `zustand/` in Code, Logs oder Berichten.
7. **Ergebnis melden:** Nach dem Format „bestanden X · fehlgeschlagen Y (Namen) · übersprungen Z“, dazu die geänderten Dateien und offene Punkte.
8. **Abbruch:** Wenn ein Paket eine Betreiberentscheidung, eine Sicherheitsfreigabe oder Dateien außerhalb des genannten Bereichs braucht, nicht weiterarbeiten, sondern das melden.

## Geeignete Arbeitspakete
Die Pakete sind voneinander unabhängig und brauchen weder eine Betreiberentscheidung noch eine Sicherheitsfreigabe. Es gibt keinen Produktcode in Server-Handlern, Rechten oder Schaltern.

| Nr | Paket | Dateibereich | Fertig, wenn |
|---|---|---|---|
| A1 | **axe auf Ansichten außerhalb der WCAG-Matrix:** `e2e/wcag-matrix.spec.mjs` deckt je Rolle nur 3–5 Ansichten ab. In W103 fanden sich zwei Befunde in nicht abgedeckten Ansichten (19, 21; in W105 behoben). Ziel ist eine Spec mit `axePruefen` (`e2e/hilfen.mjs`) für die übrigen Unterreiter von „Entscheiden“ und „Team“ (Leitung, 1440 px, hell und dunkel). Die Spec findet nur Befunde; Fehler werden nicht behoben, Ausnahmen nicht erweitert. (Die frühere A1 „Verdrahtungsprüfung“ entfällt, weil `pruefung:verdrahtung` das schon prüft.) | `e2e/axe-entscheiden-team.spec.mjs` (neu) | Die Spec läuft lokal gegen den Wegwerfserver aus `e2e/global-setup.mjs`. Jeder Befund serious/critical ist mit Ansicht und Element gelistet. |
| A2 | **Importgrenze der Engine-Kette:** Statischer Test, dass `server/lib/engine/**`, `server/lib/branchenbefunde.mjs` und `server/lib/monatsabschluss-stand.mjs` weder direkt noch transitiv `server/lib/schalter.mjs` importieren (Regel aus W93). Nur anlegen, wenn es noch keinen gleichwertigen Test gibt. | `pruefungen/engine-importgrenze.test.js` (neu) | Der Test ist grün. Eine Mutationsprobe (temporärer Import) macht ihn nachweislich rot. |
| A3 | **Erledigt (W116, Zweig `w116/a3-zeit`).** ~~**Zeitabhängigkeit härten** in `pruefungen/passwort-zuruecksetzen.test.js`: Der Test fiel im Volllauf mit 4 Workern wegen Zeitgrenzen der Bremse. Er soll mit gesteuerter Uhr statt echter Wartezeit laufen; die Erwartungen bleiben unverändert.~~ | ~~nur diese Testdatei, notfalls eine Testhilfe unter `pruefungen/hilfen/`~~ | 20/20 grün (19 bisherige und ein Wächter), dreimal hintereinander mit `--maxWorkers=2` neben einem zweiten Lauf. |
| A4 | **Kennzahlen-Belegprüfung:** Jeder Datei- oder Testpfad, den `docs/kennzahlen/funktionen.json` als Beleg nennt, existiert. Fehlende Belege werden gelistet. | `werkzeug/kennzahlen-belege.mjs`, `pruefungen/kennzahlen-belege.test.js` (neu); `funktionen.json` nur lesen | Test grün oder eine Liste fehlender Belege für den Koordinator. `kennzahlen.test.js` bleibt unverändert grün. |

Nicht geeignet sind Pakete aus diesen Bereichen:
- E-8 und Zugänge
- Registrierung
- Planwirkung der Schichtmodelle (E-9)
- `FADEN_FELDER` (Nr. 15)
- Betreiberfragen F5, F8 und F12
- Sicherung und VPS
- alles mit Mailversand oder Produktion
