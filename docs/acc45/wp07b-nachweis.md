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

## N-07b-1 lokal (AO-7 E-WP07B-LAST, 2026-12-10): Antwortabbruch nach Speicherung unter Stempellast

Prüfung `pruefungen/wp07b-last-abbruch.test.js` (Teil von `pruefung:wp-nachtraege`; Hilfscode im Test, kein Produktcode geändert).
Aufbau: ein echter Serverprozess (`node server.mjs`, Dateiablage im Wegwerfordner, nur Loopback) und davor ein fehlereinspeisender Loopback-Proxy.
Der Proxy reicht `POST /api/stempeln` durch, wartet, bis der Server die Antwort vollständig geliefert hat (der Stempel ist dann gespeichert), und
kappt DANN die Verbindung zum Client (Socket zerstört, keine Antwort) oder ersetzt die Antwort durch einen 500. Die Entscheidung ist ein
Würfel aus Lauf-Samen, Ereigniskennung und laufender Nummer der gespeicherten Antwort (reihenfolgeunabhängig, deshalb zwischen Wiederholungen
des Gesamtlaufs mit denselben Zahlen reproduzierbar); ab der vierten gespeicherten Antwort desselben Ereignisses geht sie immer durch.
Die Clients verhalten sich wie `stempelpuffer.js`: 0/5xx/408/429 gelten als vorübergehend, Wiederholung mit GLEICHER `clientEventId`, Reihe
Beginn vor Ende. 48 bis 60 Beschäftigte in zwei Räumen stempeln gleichzeitig (Schichtwechsel).

Geprüft wird im gespeicherten Bestand: jede Kennung genau einmal (kein Fehlen, kein Doppelstempel, keine fremde Kennung), die Zeit der letzten
Antwort ist die gespeicherte Zeit des ersten Mals, `erfassung` (Ist) passt zu `einstempeln`. Mitten in der Last schließen beide Leitungen den
Vormonat ab (Monatsabschluss unter der Raumsperre neben den Stempeln): Abschluss steht, die Ist-Zeilen des Vormonats sind unverändert. Danach
wird jedes Ereignis nochmals gesendet: durchweg 200 mit `wiederholt: true`, Bestand byte-gleich. In zwei Läufen wird der Server mitten in der
Last neu gestartet (Lauf 6 SIGTERM, Lauf 7 SIGKILL mit Neustart auf derselben Ablage und Adresse; Szenario 6 unter Last).

Zahlen des ersten vollständigen Laufs (Anfragen = Stempelanfragen am Proxy; gespeichert = Antworten 200 des Servers):

| Lauf | Personen | Ereignisse | Anfragen | gespeichert | Antwort gekappt | 500 eingespeist | Wiederholungen | Antworten „wiederholt“ | Server nicht erreichbar | Neustart |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 48 | 96 | 134 | 134 | 38 | 0 | 38 | 28 | 0 | – |
| 2 | 48 | 96 | 159 | 159 | 32 | 31 | 63 | 40 | 0 | – |
| 3 | 48 | 96 | 155 | 155 | 0 | 59 | 59 | 35 | 0 | – |
| 4 | 48 | 96 | 173 | 173 | 59 | 18 | 77 | 43 | 0 | – |
| 5 | 60 | 120 | 195 | 195 | 44 | 31 | 75 | 48 | 0 | – |
| 6 | 48 | 96 | 1186 | 139 | 30 | 13 | 1090 | 30 | 1047 | SIGTERM nach 32 gespeicherten |
| 7 | 48 | 96 | 318 | 143 | 36 | 11 | 222 | 34 | 175 | SIGKILL nach 32 gespeicherten |

Ergebnis: in allen sieben Läufen je Ereignis genau ein Stempel (96 bzw. 120 Stempel für 96 bzw. 120 Ereignisse), kein Doppelstempel, kein
verlorener Stempel, kein 429, kein anderer Status als 200 am Ende. Die Gesamtdatei lief viermal hintereinander grün (28 Läufe); die Läufe 1 bis 5
liefern dabei jedes Mal dieselben Zahlen, die Läufe 6 und 7 (Neustart, Zeitverhalten) schwanken in den Anfragen- und Wiederholungszahlen.
Mutationsprobe: Ist die Suche nach der Kennung (`ereignisFinden`, `server/lib/zeiterfassung.mjs`) auf „nie gefunden“ gestellt, sind 7 von 7
Läufen rot (je Lauf 14 bis 26 der 96 bzw. 120 Ereignisse ohne Bestätigung beim Client bzw. nicht als einzelner Stempel gespeichert); der Mutant wurde nicht eingecheckt. Lauf über `werkzeug/isoliert.sh`, `--maxWorkers=1`, rund 30 s je Gesamtlauf.

Nicht bewiesen (Restlücke, deshalb bleibt `stagingGeprueft` auf `false`): der Abbruch kommt vom Testproxy, nicht von einer echten Platte unter Last,
einem echten Netz, dem Reverse Proxy der Produktion oder einem Timeout des Servers; ein serverseitiger 500 NACH dem Schreiben kommt im Code weiter
nicht vor und wird nur als Antwortersatz am Proxy nachgestellt. Die Lastgröße (bis 60 Personen, rund 200 Anfragen) liegt unter der echten Spitze, die
Wanduhr ist die des Prüfrechners. Ein Stempel in einem bereits abgeschlossenen Monat lässt sich lokal nicht lebend herstellen (Abschluss gilt nur
für vergangene Monate, der Stempel immer für heute); dieser Fall ist nur mit fester Uhr in `wp16c-abschlusspfad.test.js` abgedeckt. Offen bleibt der
echte Lauf auf Staging/VPS (Betreiber/Prüfstand).

## Unabhängige Durchsicht 2026-12-12 (Zweig `fertig/rev07-1212`, Basis `rel4/kandidat-1112` 88e50c2f)

Stempelweg, Puffer und Idempotenz im Code durchgesehen (Wiederholung und Abbruch, Zuordnung der `clientEventId` je Person und Betrieb, Raumsperre,
Nachtdienst, Monatsgrenze, Zeitumstellung, segmentweises Lesefenster): kein Fehler belegt, der zu doppelten oder verlorenen Stempeln führt; keine
Codeänderung an diesem Paket. `wp07b-stempel-500`, `wp07b-last-abbruch`, `offline-stempeln`, `stempelpuffer` grün. N-07b-1 (Staging/VPS) bleibt offen; Status unverändert.
