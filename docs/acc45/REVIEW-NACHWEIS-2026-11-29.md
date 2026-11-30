# Review-Nachweis der Orchestrierung (Stand 2026-11-29)

**Ehrlichkeitsvermerk:** Dies ist eine **Selbstauskunft der Orchestrierung, kein GitHub-Review eines anderen Kontos**. Geprüft hat ein unabhängiger Opus-Agent, der den Code von REL-1 nicht geschrieben hat (Delta-Review, nur lesend). Der Bericht steht unten in dieser Datei. Was hier nicht steht, ist „nicht in dieser Übersicht“. Muster: `REVIEW-NACHWEIS-2026-11-24.md`. Ein Review-Beleg ersetzt keine Fachfreigabe und ändert weder SSOT noch Status.

| PR | Review-Modell | Geprüfter Stand (Integrationskopf / Merge-Commit) | Runden / Urteil | Auflagen | Stand |
|---|---|---|---|---|---|
| #427 | Opus (Delta-Review 2026-11-29, nicht Autor) | 45ca057203c0e8aabe94f12784a635820afc5d18 / 8e67ac0ead6eddd762b981164111265f11c23b26 | MIT AUFLAGEN → Delta MERGEBAR | A1–A5 erledigt (siehe Bericht) | gemergt |
| #473 | Opus (Delta-Review 2026-11-29, nicht Autor) | 45ca057203c0e8aabe94f12784a635820afc5d18 / 16b4cdfbf0052851fac7856e29998aa35d5be72a | Delta MERGEBAR | A3 erledigt | gemergt |
| #477 | Opus (Delta-Review 2026-11-29, nicht Autor) | 45ca057203c0e8aabe94f12784a635820afc5d18 / a1c8eafac8b4ef1ce7756bfd999047be06aca98d | Delta MERGEBAR | A1, A2, A4, A5 erledigt | gemergt |

Die drei Merge-Commits sind Vorfahren des geprüften Integrationskopfs (`git merge-base --is-ancestor`). Das Urteil gilt für den Inhalt am Integrationskopf `45ca0572`, nicht für einen späteren Stand.

## Bericht (Delta-Review REL-1, Kriterium 8)

Quelle der Auflagen: Endurteil zu #427 in `REVIEW-NACHWEIS-2026-11-22.md` Zeile 9 (A1–A5), PR-Beschreibungen #473 und #477. Je Auflage: Code am Kopf `45ca0572`, Test, Mutation (Auflage entfernt ⇒ Test rot). Lauf: `TZ=UTC vitest --maxWorkers=1 -t …` auf `pruefungen/release-pruefung.test.js`, 28 von 28 gezielten Fällen grün.

| Auflage | Umsetzung (Datei:Zeile am Kopf 45ca0572) | Test | Mutation |
|---|---|---|---|
| A1 G8 fail-closed bei `CI_FAILED` | `werkzeug/release-pruefung.mjs:97` (`ERLEDIGT_STATUS`), `:270` (G8 und G9 teilen die Liste), `:1890` (blockierend ist jeder Status außer erledigt, auch unbekannt oder fehlend), `:1936` (kein entlastender Beleg für offene Blocker) | `release-pruefung.test.js:2191–2230` (5 Fälle, Bindung an `STATUS` aus `acc45-backlog.mjs`), dazu `:2267 ff.` | alte Positivliste `REVIEW/BLOCKED/IN_PROGRESS/READY` zurück: 4 Tests rot |
| A2 G1 „jeder Lauf zählt“ | `werkzeug/release-pruefung.mjs:401–409` (alle Läufe je Name, jeder rote oder laufende Lauf NO-GO), `:434–440` (Nicht-Pflicht-Checks ebenso), `:2694–2695` (`filter=all`) | `release-pruefung.test.js:2232–2248` (alter roter Lauf zuerst oder mitten in der Liste), `:270` | nur letzter Lauf je Name: 3 Tests rot |
| A3 G8-Belegzeile (#473) | `werkzeug/release-pruefung.mjs:1875–1880` (`ssotPrsLesen`), `:1907–1930` (Schema, jeder Eintrag im `pr` eines Pakets), `:1939–1949` („nur hinter Schalter AUS“ nur für `ssotPrs`; sonst „keine Aussage“) | `release-pruefung.test.js:1684–1800`, `:2336`, `:2364`, `:2373` | Filter entfernt: 3 rot; alte Behauptung ohne `ssotPrs`: 2 rot |
| A4 Flake-Vorgehen G1 | `docs/acc45/RELEASE-PROZESS.md:260–264` (Neustart hebt Rot nicht auf, keine Akzeptanz, nur neuer Commit, Ursache klären), G8-Zeile `:256` | `release-pruefung.test.js:850` (Abfrage mit `filter=all`) | `filter=all` entfernt: 1 rot (der Prosatext selbst ist nicht testgebunden) |
| A5 Review-Nachweis und SSOT | `docs/acc45/REVIEW-NACHWEIS-2026-11-22.md:7–11`; SSOT REL-1 Notiz (Nachtrag 2026-11-22: „Stufe reviewt bleibt false bis zum Delta-Review“) | `release-pruefung.test.js:2250–2265` | Aufhebung durch spätere Datei entfernt: 1 rot; Regel „erledigt nur nach Auflage“ entfernt: 1 rot |

Nach jeder Mutation wurde die Datei aus Git wiederhergestellt; der Arbeitsstand ist sauber.

### Gate-Logik (kritisch gelesen, ohne Umsetzung)

Klassen: **A** = Gate gibt heute GO trotz verletzter Bedingung, die es prüfen soll; **B** = undokumentierte Lücke, die ohne weitere Kontrolle zu falschem GO führen kann; **C** = Härtung oder Dokumentation. Gefunden: **kein A, kein B.**

- Fail-closed und Exit-Codes: Alle Gates werten fehlende oder ungültige Eingaben als NO-GO. Exit 0 nur bei GO online, 3 bei GO übersteuert (offline, `--jetzt`), 1 bei NO-GO, 2 bei Aufruf-, Struktur- oder Lesefehler (`main`, `:2802–2868`, Ausnahme in `sammeln` gefangen). `--konfig` wird abgelehnt.
- **C-1 (G3, bekannt):** G3 prüft nur Vorlagen. Ob ein `schalter-aus`-Name im Code ohne Eintrag wirklich aus ist, prüft G3 nur über `quelltextKonstanten` (zwei Einträge). Heute stimmt es: alle 18 `schalter-aus`-Namen lesen streng (`=== "true"`, `=== "ja"`, `=== "1"`, Leerwert oder Positivliste mit Rückfall „aus“/„vorschau“). Diese Grenze fehlt in der Liste „Grenzen, die das Werkzeug nicht schließt“ (`RELEASE-PROZESS.md:189 ff.`). Vorschlag: dort aufnehmen oder einen Code-Scan auf die Lesart ergänzen.
- **C-2 (G2, bekannt als R5):** `REVIEW-NACHWEIS*.md` und SSOT `reviewt` sind Selbstbelege im Kandidaten. Ein PR kann sich selbst belegen. Das ist dokumentiert (`RELEASE-PROZESS.md:191–193`, `:209`). Abhilfe bleibt Branch-Schutz mit Pflicht-Review. Diese Datei ist ebenfalls eine solche Selbstauskunft.
- **C-3 (G2, Vokabular):** `urteilPositiv` wertet „MIT AUFLAGEN → erledigt“ als positiv, ohne dass ein Delta-Review nachweisbar ist. Das steht so in der G2-Zeile (`RELEASE-PROZESS.md:250`), widerspricht aber `REVIEW-NACHWEIS-2026-11-22.md:9` und `-24.md:27` („→ erledigt“ ohne Delta-Review ist keine Positivform). Vorschlag: eine Regel festlegen.
- **C-4 (G2, Aufhebung):** Die Aufhebung eines früheren Belegs ist bei Formfehlern nicht fail-closed. Eine Negativzeile mit zu wenigen Zellen oder in einer Tabelle ohne Spalte „Urteil“ hebt nichts auf. Eine Datei außerhalb des Datumsmusters (etwa `REVIEW-NACHWEIS-zzz.md`) sortiert immer zuletzt und hat damit das letzte Wort. Die Reihenfolge nutzt `localeCompare`, nicht einen Bytevergleich. Belegt mit `node -e` auf `reviewNachweiseLesen`.
- **C-5 (G8, bekannt):** G8 blockiert nur Pakete, deren `pr` im Commit-Bereich liegt. Das hängt davon ab, ob das SSOT-Feld `pr` vollständig ist. Code eines offenen P0/P1-Pakets über einen nicht eingetragenen PR bleibt unsichtbar. G8 und G9 lesen die SSOT des Kandidaten. Ein Befund, der nach dem Schnitt nur auf einem anderen Zweig erfasst wird, wirkt nicht. Das ist dokumentiertes Verhalten (G8-Zeile `:256`).
- **C-6 (G1):** Nur Check-Runs zählen, keine Commit-Status-API. `eigeneChecks` (`release-gate`) ist nur über den Namen ausgenommen, nicht über die App.

Wirkung auf G2 (`reviewNachweiseLesen`): Diese Datei sortiert nach `REVIEW-NACHWEIS-2026-11-24.md`. Für #427, #473 und #477 ist ihre Aussage positiv, also die letzte Aussage. Andere PRs nennt sie nicht und hebt für sie nichts auf. Die SSOT-Stufe `reviewt` von REL-1 bleibt unverändert; über sie entscheidet der Betreiber oder der Koordinator.
