# WP-07b — Stempel-Sonderfall „500 nach Speicherung“

Basis 46dd93b. Befund 7 aus WP-28: Stempel gespeichert, Antwort 500 (Zeitgrenze/langsame Platte).

## Ergebnis
Der Schutz ist vorhanden und trägt in allen sechs Szenarien; **kein Codeänderungsbedarf gefunden**. Der Server erkennt eine bereits gespeicherte
`clientEventId` unter der Raumsperre am frischen Stand (`ereignisFinden`, daten.mjs) und antwortet „wiederholt“ mit der Zeit des ersten Mals;
der Client (`stempelpuffer.js`) behandelt 5xx/0/408/429 als „vorübergehend“, behält das Ereignis (gleiche Kennung) und hält die Reihe an
(das Ende überholt den Beginn nicht). Jeder Druck erzeugt genau eine Kennung (`erfassen`), das Wiederholen erzeugt nie eine neue.

## Prüfung `pruefungen/wp07b-stempel-500.test.js` (9 Tests)
(1) Speicherung ok, Antwort verworfen; (2) Wiederholung (auch Stunden später, auch Ende) ⇒ derselbe Stempel/dieselbe Zeit;
(3) zwei Tabs: dasselbe Ereignis gleichzeitig ⇒ ein Stempel; zwei getrennte Drücke ⇒ 200 + 409 `STEMPEL_SCHON_EINGESTEMPELT`;
(4) Puffer-Sync: echte Anfrage, Antwort als 500 an den Puffer ⇒ „wartet“, nächster Lauf quittiert „wiederholt“, ein Stempel, Zeit des ersten Mals;
Beginn+Ende in Reihe; (5) sechs gleichzeitige Sendungen ⇒ genau eine Speicherung; (6) Modul neu geladen (`vi.resetModules`) ⇒ Erkennung aus dem
gespeicherten Stempel. Rechte: Kennung gilt je Person, ohne Token 401.
Mutant „Idempotenzzweig deaktiviert“: 7 von 9 rot. Die Szenarien (2)/(5) bestehen zusätzlich in `offline-stempeln.test.js`.

## Grenze (ehrlich)
Der Fehler nach der Speicherung wird nachgestellt (Anfrage läuft durch, Antwort geht verloren bzw. kommt als 500 beim Puffer an); ein serverseitig
ausgelöster 500 nach dem Schreiben ließ sich im Code nicht erzeugen (kein Wurf nach `bestandSchreiben` im Stempelpfad). Die Windows-Plattenlast
selbst (Ursache) ist nicht Teil dieses Pakets.

## Paketabschluss 2026-11-29 (unabhängige Paketprüfung)

Geprüft auf `integration/release-v4` **f6b12686** (Prüfer: Sonnet, nicht an Umsetzung oder Nachholreview beteiligt). Quelle der Kriterien: Feld `akzeptanz` in `work-packages.json`.
Tests einzeln (`TZ=UTC`, `--maxWorkers=1`, `--testTimeout=180000`): `wp07b-stempel-500` 9/9, `offline-stempeln` 38/38, `stempelpuffer` 22/22 (alle grün).
Die Datei `wp07b-stempel-500.test.js` läuft in der CI im Schritt `pruefung:wp-nachtraege` (`package.json`).

| Kriterium (Akzeptanz: genau ein Stempel) | Ergebnis | Beleg |
|---|---|---|
| (1) Speicherung erfolgreich, Antwort fehlgeschlagen | erfüllt | `wp07b-stempel-500.test.js` Z. 30 „gespeichert, Antwort verworfen …“, Z. 45 (auch das Ende) |
| (2) Wiederholung mit gleicher `clientEventId` | erfüllt | derselbe Test Z. 30 (Wiederholung Stunden später, dieselbe Zeit); Sonden S1 bis S6 im Nachholreview (Abschnitt 3) |
| (3) zwei Tabs | erfüllt | Z. 62 (gleiches Ereignis aus zwei Tabs, ein Stempel), Z. 72 (zwei Drücke: 200 und 409) |
| (4) Offline-Sync nach Fehler | erfüllt | Z. 85 und Z. 113 (500 nach Speicherung, nächster Lauf „wiederholt“, Reihe hält an); `stempelpuffer` 22/22, `offline-stempeln` 38/38 |
| (5) gleichzeitige Wiederholungen | erfüllt | Z. 140 (sechs gleichzeitige Sendungen, eine Speicherung) |
| (6) Serverneustart dazwischen | erfüllt | Z. 154 (Modul neu geladen, Erkennung aus dem gespeicherten Stempel) |
| Tests „je Szenario rot → grün (Renntest, Neustart)“ | erfüllt (Sonderform) | Kein Codeänderungsbedarf, daher kein „rot vorher“; Schutz belegt durch den Mutanten „Idempotenzzweig deaktiviert“: 7 von 9 rot (siehe „Ergebnis“ oben); Renntests Z. 62/72/140, Neustart Z. 154 |

Weitere Belege: Commit 50bbe0b0 und Direkt-Merge 594f32c3 sind Vorfahren von f6b12686 (`git merge-base --is-ancestor`); unabhängiges Nachholreview 2026-11-13 (`NACHHOLREVIEW-STEMPELKETTE-2026-11-13.md`, Abschnitt 3: bestanden ohne blockierende Befunde); Anerkennung als historischer Direkt-Merge nach Betreiberregel 2026-11-13 Punkt 2, Bedingungen (a) bis (e).
Seit dem Nachholreview (ca25fea9) wurden die Stempelpfade durch H8+ und WP-48.6 verändert (z. B. `e6a448de`, `c0657763`); die drei Prüfdateien sind auf f6b12686 grün.

**Kein Akzeptanzkriterium offen: 6 von 6 Szenarien und das Testkriterium erfüllt.** Nicht Teil der Akzeptanz und offen bleibt N-07b-1: ein echter serverseitiger 500 nach dem Schreiben unter Last (nur auf Staging/VPS messbar; Stufe `stagingGeprueft`, bleibt `false`). Die niedrigen UX-Hinweise N-07b-2 und N-07b-3 bleiben bestehen.

**Status bleibt `REVIEW` (keine Statusänderung).** Grund ist kein inhaltlicher Mangel, sondern die Statusleiter: Die Wache `pruefungen/acc45-status.test.js` (Ehrlichkeit) lässt `integriert=true` nur mit einem PR-Beleg (`#123`) im Beleg zu; der Direkt-Merge 594f32c3 hat keinen PR, und eine PR-Nummer wird nicht erfunden (Nachholreview Abschnitt 6, Betreiberregel 2026-11-13 Punkt 2). Ein Versuch, `INTEGRATED` zu setzen, ließ genau diese Wache rot werden (Beleg: `WP-07b: expected … to match /#d+/`) und wurde zurückgenommen. Kleinster Rest (Art: Entscheidung, danach Code/Test, unter 2 Stunden): Koordinator oder Betreiber entscheidet, ob die Wache eine ausdrücklich geführte Liste anerkannter Direkt-Merges (Betreiberregel 2026-11-13) zulässt; dann wäre `INTEGRATED` mit dem Beleg dieser Tabelle belegt. Alternative für G9: Annahme des Pakets in `akzeptierteBefunde` durch den Betreiber. Die Abhängigkeit WP-16 steht noch auf REVIEW (Reihenfolge; die sechs Szenarien hängen nicht an WP-16-Code).
