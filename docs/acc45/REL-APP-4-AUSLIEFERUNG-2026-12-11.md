# REL-APP-4 – Auslieferungen 11.12.2026 (Abend)

Zwei Wechsel am selben Abend über den bestehenden Weg (Archiv → Bau auf dem VPS → `ausliefern.sh` mit Digestbindung, Sicherung außer Haus mit Wiederherstellungsprobe, Rückwegsatz). **Produktion läuft jetzt mit `centric-dp:a9863345`.**

| Schritt | Commit | Image-ID (Digest) | Zeit (UTC) | Rückweg auf |
|---|---|---|---|---|
| REL-APP-4a | `5fcf6c9d37664e434766841da00fc1fe5064763a` | `sha256:ed3fe96c3f633ce42132f158e894f9e390d2d0202ac98c3b99bb5aff8752d5de` | 19:28 | `centric-dp:73c41fed` (`.vor-20261211T192800Z`) |
| REL-APP-4b (aktuell) | `a986334598879ae73f418363dfd6de9aef925bcd` (Zweig `rel4/kandidat-1112`) | `sha256:9ae4b71500dcc6771b422f1a80531f4126b9a5fa971499b39ef637e74659bc55` | 19:43 | `centric-dp:5fcf6c9d` (`.vor-20261211T194315Z`) |

Archive: `kandidat-5fcf6c9d.tar.gz` sha256 `47009e9c6682cbaa6788fbb5266b001a5aab5ddc35c0e8b7bea1bbe125b1fccc`; `kandidat-a9863345.tar.gz` sha256 `bd3ab758f1af98ae39d4fe5a1e363b41551324a5e220a38b61f5fb3197aa979a`.
Skripte: 4a `6a39182bed6863eeb49fd6d2f7488eaa2524b12128c9f0d5f7563c35ea163c5d`, 4b `19e5ecad2e5db989cf58e7f35ad8e5419b3b47992e94914270bb49c9471b11f5` (nur Kennungen, Tags, Digests und Verzeichnisse gegenüber der geprüften Fassung zu `73c41fed` geändert).
Ablage lokal: `~/development/scripts/centric-infrastruktur/rel-app-4-kandidat/`; auf dem VPS `~/ausliefern-5fcf6c9d.sh`, `~/ausliefern-a9863345.sh`, Protokolle `~/ausl-5fcf6c9d/`, `~/ausl-a9863345/`.

## Betreiberfreigaben
- Digest `sha256:ed3fe96c…` (4a): ausdrückliche Freigabe des Betreibers; Verzicht auf den manuellen Acronis-Lauf nur für diese Auslieferung, restic-Sicherung mit Wiederherstellungsprobe als Ersatz; Kenntnis, dass der kombinierte Volllauf nicht abgeschlossen wurde.
- 4b: Auftrag „ABSOLUTER FORCE DEPLOY“ (Lieferumfang alle Zweige, auch unvollständige; kein Acronis-Lauf; keine neuen Tests/Reviews). D-04 (geschützte Pfade) für die Dateien der Zweige im Kandidaten durch denselben Auftrag erweitert. Es wurde kein Acronis-Lauf behauptet.

## Sicherung vor dem Wechsel
- 4a: Snapshot `f1cd093d…`, 1904 Dateien gleich, 0 abweichend/fehlend/überzählig, 6/6 Bestände.
- 4b: Snapshot `536f4e1a…`, 1905 Dateien gleich, 0 abweichend/fehlend/überzählig, 6/6 Bestände.

## Nachweise
- Bau auf dem VPS rc=0; Label `org.opencontainers.image.revision` = Commit; 4a: `server/` byte-gleich mit dem Archiv, keine Datei unter `/app` ohne Leserecht.
- Start- und Rückwegprobe auf synthetischen Daten ohne Netz (neu → alt → neu, Wegwerfcontainer, nicht privilegiert, read-only): beide Kandidaten healthy, Smoke 11/11, Wiederherstellung 48/48 gleich; der erwartete 403 beim Selbststart (gesperrt) ist kein Fehler.
- Vorprüfung auf dem VPS (`VORPRUEFUNG OK`, 0 Fehler, Härtungsprüfung gegen die Produktionskonfiguration, Schalter `CENTRIC_LOESCHWEG_KONTROLLIERT`, `CENTRIC_PLAN_NACHTRAG`, `CENTRIC_LOESCHBUCH` nicht gesetzt).
- Betriebskontrolle nach 4b: Container healthy, 0 Neustarts; Website, Impressum, App und `/gesund` 200 (`{"status":"ok"}`); API ohne Anmeldung 401; ungültiger Zugangscode 401; `/starten/modus` meldet den Selbststart als nicht freigeschaltet; Log ohne kritische Zeilen.
- Gitleaks über `73c41fed..HEAD`: ein Treffer, Fehlalarm (Kommentartext in `.gitleaksignore`, Fingerprint-Zeile, kein Geheimnis).

## Lieferumfang 4b (Merge auf der Produktionsbasis `73c41fed`)
Bündel 1112a–e (`origin/acc45/steuerung-archiv`), Preisversion 2026-12-11 und Doku (1112h), ZEIT-Gruppe (Schalter `CENTRIC_ZEITMODELL` aus), Intelligence (dunkel), Produktionshärtung und PUSH-1 (`haertung/prod-push-1112`, `haertung/sec-1112`), Import-Nachzug (Schalter aus), 2FA-Assistent, Zwischenabnahme/Nachbesserung, K4, `fix/fehlerantwort-rumpf`, `fix/modulreste`, `w150`, `w2`, `w10`, `w90`, `w159`, `versuch/doku-a`, `webfd1`, Deploy-Automatisierung (`w226/*`, `edeploy1/*`, `edeploy1a/*`, `n13`; Dateien im Repository, nicht im Image).

Nur als Verlauf verbucht (`-s ours`, Inhalt nicht übernommen, weil der Kandidat eine spätere oder abweichende Fassung enthält): `rueckweg/loeschbuch-vertraeglich`, `w7/module`, `w8/einsatz-zusagen`, `w4-s9-zusagen`, `recht1a/app-rechtstexte`, `recht1a/spur-frist`, `ao6/hostverlust`, `w12/e6-2`. Nachzuprüfen, ob davon funktionale Inhalte fehlen (siehe Abschnitt Offen).

## Gesperrt bzw. aus
Selbstregistrierung und Buchungen; rechtlich gesperrte Funktionen; ZEIT, Import-Planmuster, Intelligence-Werkstatt/Fragen-an-Daten; Push-Sperren stehen auf Vorgabe (Anmeldung erlaubt, Zustellung aktiv).

## Offen
- Kein kombinierter Testlauf; Pin-Hashes in `pruefungen/v4-3b-einstieg.test.js` nach dem Merge von Nachbesserung und 2FA nicht nachgeführt; Browserlauf des 2FA-Assistenten und Delta-Review ausstehend; Konfliktauflösungen in `server.mjs`, `kalender.mjs`, Rechtstexten und Preisen nicht fachlich geprüft.
- Überführung in `release/rel-app-3` (PR); Dependabot-PR #744 (cross-spawn, nur Entwicklungsabhängigkeit; `release/rel-app-3` und der Kandidat tragen bereits 7.1.1).
- `deploy/FREIGEGEBENE-IMAGES.md` führt nur GHCR-Digests (Stand 02.11.2026) und ist nicht Teil des aktuellen VPS-Wegs; nicht fortgeschrieben.

## Nachtrag 12.12.2026 (Kandidat 3, `rel4/kandidat-1112`)
- Nachgezogen aus Verlaufs-Zweigen: Spur- und Herkunftsfrist RECHT-1 R-06 (täglicher Lauf, zählt nur; löscht erst bei bestätigter Regel), Doku-Lücke E-13 (`P18-SCHNITT.md`). Rechtsaussagen aus `w4-s9-zusagen` und `recht1a/app-rechtstexte` bewusst nicht übernommen (Prüfpunkte I-07 bis I-09).
- CI-Hygiene nach dem ersten kombinierten Lauf (PR #745): Sollliste der Härtung um `CENTRIC_IMPORT_PLANMUSTER`, `CENTRIC_ZEITMODELL`, `CENTRIC_ZEITMODELL_SEIT`; Import-Bildprüfung mit Zustandsverzeichnis; Allowlist der Store-Links des 2FA-Assistenten; CI-Ausnahme `pruefung:import-planmuster`; Spurfrist-Test in `pruefung:server`; `RECHTSTEXT_PRUEFSUMME` nachgezogen (`FREIGEGEBENER_STAND` unberührt, Selbststart bleibt gesperrt).
- Bekannt rot: 5 Tests in `pruefungen/selbststart-oberflaeche.test.js` erwarten freigabereife AGB-/Pflichttexte; durch D-01 Variante A sind diese Texte bewusst gesperrt. Test nicht abgeschwächt; erst nach der rechtlichen Freigabe anzupassen. Außerdem laut CI: `sicherung` (Import-Bildprüfung, nun behoben) und `skripte` (Härtungsliste, nun behoben) — Lauf nach dem Push abzuwarten.

## REL-APP-4c – Auslieferung 12.12.2026 03:10 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `68842414d2e72d508a9241e5bb63078f4b265261` (Zweig `rel4/kandidat-1112`) |
| Image-ID (Digest) | `sha256:459b0f2893f5a90b982183f848c5e0d4b24e167f3d781cf485081807262a63f1` |
| Archiv sha256 | `88d3afdf895238d7883cbb51cec444fcbae643cf67b5e395b17b685cd446efee` |
| Skript sha256 | `eccc4f2ad44b6b91aaa1349bde0ecee849b0e78a50b1fcc77d9b15d5b80a9293` (nur Kennungen, Tags, Digests, Verzeichnisse geändert) |
| Rückweg | `centric-dp:a9863345` (`sha256:9ae4b715…`), Rückwegsatz `.vor-20261212T030938Z` |

Sicherung vor dem Wechsel: Snapshot `7f8d957d…`, 1907 Dateien gleich, 0 abweichend/fehlend/überzählig, 6/6 Bestände. Start-/Rückwegprobe neu → alt → neu auf synthetischen Daten ohne Netz: alle healthy, Smoke 11/11. Betriebskontrolle: Container healthy, 0 Neustarts; Website, Impressum, App, `/gesund` 200; API ohne Anmeldung 401; ungültiger Code 401; Selbststart weiter gesperrt. Der tägliche Spurfrist-Lauf zählt (Spur 97, Herkunft 1 fällig) und löscht nichts, solange die Regeln vorläufig sind.
Inhalt gegenüber 4b: Spur-/Herkunftsfrist RECHT-1 R-06 (dunkel, nur Zählung), Doku-Nachträge, Härtungsliste (Namen `CENTRIC_IMPORT_PLANMUSTER`, `CENTRIC_ZEITMODELL`, `CENTRIC_ZEITMODELL_SEIT`), Rechtstext-Prüfsumme nachgezogen, Test-/CI-Hygiene.

## REL-APP-4d – Auslieferung 12.12.2026 04:29 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `59b7f7b24082a18103a23bab325e3170198f5cee` |
| Image-ID (Digest) | `sha256:e83b83ea01a8c78d9ca063699fc4301eb1c1d0edc6f72df7e2bafeb0d0794f0c` |
| Skript sha256 | `c7f4c3cf2d23055768f8e6ad6bc4329fdccc765f63a6a02f23e55eb94ceb342a` |
| Rückweg | `centric-dp:68842414` (`sha256:459b0f28…`), Rückwegsatz `.vor-20261212T042910Z` |

Sicherung vor dem Wechsel: Snapshot `54d0551b…`, 1910 gleich, 0 abweichend/fehlend, 6 Bestände. Start-/Rückwegprobe neu → alt → neu sauber (Smoke 11/11). Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401, Selbststart gesperrt.
Inhalt: WR-5-Tests, WP-48.8 (GET-Fenster, Schalter aus), ABN-S2/A2-Folge (Schalter aus), WP-19.9 Rotation, Stempelkette (WP-14c N3, WP-16b, GD-B3), WP-23 Option C (vier Wege geschlossen), N04/E7-W/WP-I20/I24-Oberflächen, ZEIT-D (Schalter aus), lesende Werkzeuge.
Nicht vorausgegangen: ein vollständig grüner kombinierter CI-Lauf; die bekannten Pin- und Prüfsummenfehler waren Test-, nicht Laufzeitfehler und sind danach behoben.

## REL-APP-4e – Auslieferung 12.12.2026 04:54 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `5815d3be67372f825b7515b424d5a444dc5ecc23` |
| Image-ID (Digest) | `sha256:a7043371b1660042adfe41fabce1d82eeefbc2e77ad3c36ac7a3bd4e4200d93a` |
| Skript sha256 | `e7b7592d20b330845f40990612f090e9082cccd0def546dbabcf5d6f73c60ee1` |
| Rückweg | `centric-dp:59b7f7b2` (`sha256:e83b83ea…`), Rückwegsatz `.vor-20261212T045401Z` |

Sicherung vor dem Wechsel: Snapshot `4a727db2…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber (Smoke 11/11). Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401, Einsatzauswertung (Schalter aus) 404.
Inhalt: N08C-Einsatzauswertung, Vorgaben-Probelauf, Erfüllungsbericht Wünsche, Leitstand-Hinweise (alle Schalter aus), Intelligence-Nachbesserungen I16/I19/I30/I31, Pilot-Seeds, Antragstext folgt der Gründe-Frist (RECHT-1; wirkt nur bei Löschlauf von Hand, `CENTRIC_DATENSCHUTZLAUF=an` oder nach Wiederherstellung), Pin-/Prüfsummen-Korrekturen. Gezielter Datenschutz-Review der Intelligence-/Einsatz-Änderungen: freigegeben nach einer Korrektur.

## REL-APP-4f – Auslieferung 12.12.2026 05:10 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `a6c236cd70b8748d0ac5415c38b4fae280b98f42` |
| Image-ID (Digest) | `sha256:eb7ecd291165d93b64323a6c1301dd93fc48ae8e0ae8e54eac0082dc20969f15` |
| Skript sha256 | `6f34e0feccbd2d39caa977fa16f4333d5df3e47d7084ccade231d8119a5133f8` |
| Rückweg | `centric-dp:5815d3be` (`sha256:a7043371…`), Rückwegsatz `.vor-20261212T050941Z` |

Sicherung vor dem Wechsel: Snapshot `8c81b5d2…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: drei Karten für die Leitung (Probelauf, Hinweise, Einsätze im Monat; nur bei eingeschalteten Schaltern sichtbar), WP-I8/I9, Altplan-Vorschauweg (`CENTRIC_ALTPLAN_VORSCHAU`, aus), T20-Protokolltest.

## REL-APP-4g – Auslieferung 12.12.2026 06:15 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `2188f5a291fad1f24cc1cdbd670d545704587ecb` |
| Image-ID (Digest) | `sha256:db5b1d1a7f1549253c4d594bf4c9c01cd5a9ae0c71d7ff7d06e2cc0ca6db1179` |
| Skript sha256 | `7407b7c53a36983f84392fdcc612173a7d49b51f71ca467761ed466c5859c1be` |
| Rückweg | `centric-dp:a6c236cd` (`sha256:eb7ecd29…`), Rückwegsatz `.vor-20261212T061516Z` |

Sicherung vor dem Wechsel: Snapshot `745d63a8…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Korrekturen aus den Durchsichten WP-16c (Monatsabschluss, Korrekturrevisionen) und WP-I8/I19 (Datumsgrenzen).

## REL-APP-4h – Auslieferung 12.12.2026 06:49 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `dfb9d971424f54bbe47cc8ae375fb22fb5fba267` |
| Image-ID (Digest) | `sha256:78a5cd3e90718a6622a01524b511e5939488bc2a56e9788dac339fed11cf6b0c` |
| Skript sha256 | `0a8e42dfc92850f86868b1bf4146cc9db87fafcbf524389e8c82cb2c2fdce7a6` |
| Rückweg | `centric-dp:2188f5a2` (`sha256:db5b1d1a…`), Rückwegsatz `.vor-20261212T064843Z` |

Vorher: 167 Testdateien (3610 Tests) grün, Typprüfung und Lint ohne Fehler. Sicherung vor dem Wechsel: Snapshot `03781c6e…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Korrekturen aus den Durchsichten WP-15/16 (Regelhinweise bei geteiltem Dienst, Ruhezeit, Schutz offener Anträge) und WP-07b/14c; keine hängenden Anfragen mehr beim Laden; Personalansicht ohne Überbreite; Altplan-Prüfkarte und Anmeldebremsen-Alarm (Schalter aus).

## REL-APP-4i – Auslieferung 12.12.2026 07:08 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `ede4c80c736d7e87ad25e36a4fbe5357b83541a1` |
| Image-ID (Digest) | `sha256:083a851cc2fce249cea6c588bcd37a3372576b2eeb9ea1a20593aa1befdc7054` |
| Skript sha256 | `10185b3e69000572136d18dc2a5051572ef957c14f950adeaed029939b60ba3e` |
| Rückweg | `centric-dp:dfb9d971` (`sha256:78a5cd3e…`), Rückwegsatz `.vor-20261212T070808Z` |

Sicherung vor dem Wechsel: Snapshot `3797c939…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: „abweichend“ am geteilten Dienst erfasst beide Abschnitte (bereits freigegebene Angaben werden nicht umgeschrieben; Nachtrag per Korrektur durch die Leitung); ZEIT-Geräteangaben und Hinweise für die Leitung (nur mit Zeitmodell 2 und Plausibilitätsschalter, beide aus).

## REL-APP-4j – Auslieferung 12.12.2026 07:13 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `430366337f79be7fc672c9fe8c20c87b9654eccd` |
| Image-ID (Digest) | `sha256:29a97cf028499a3b6728fb1a294c16e3ca51b185d0c2d208aa8590598619324f` |
| Skript sha256 | `9295b10158cced6da426b47e81117e272e2a0dbc20d74b1049dae611979c189b` |
| Rückweg | `centric-dp:ede4c80c` (`sha256:083a851c…`), Rückwegsatz `.vor-20261212T071311Z` |

Sicherung vor dem Wechsel: Snapshot `5b0633f3…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Themenwechsel in „Prüfung“ rund 0,15 s statt mehrerer Sekunden (Prüfergebnisse byte-gleich); geleertes Tagesfeld in den Branchenmodulen reicht kein leeres Datum mehr weiter.

## REL-APP-4k – Auslieferung 12.12.2026 07:38 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `500f4688f2677d8bd70537a7e25bbdd639870824` |
| Image-ID (Digest) | `sha256:5f5b53b89094c09262b22d71a738353d8fa5a3df88d270910d25b5b1a39dde70` |
| Skript sha256 | `68a7cd1782a693fe7a65f0e1d129f558ea0204a3e80add9e6f7d0005fe734787` |
| Rückweg | `centric-dp:43036633` (`sha256:29a97cf0…`), Rückwegsatz `.vor-20261212T073808Z` |

Sicherung vor dem Wechsel: Snapshot `b10a3331…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Leitung und Planung sehen in den Stempelbefunden früher freigegebene Angaben am geteilten Dienst, denen der zweite Abschnitt fehlt, und können sie nachtragen (nur lesende Erkennung, keine Datenänderung ohne Eingabe). Grenze: Auf diesem Nachtragsweg prüft nur die Oberfläche Lage und Pause des zweiten Abschnitts.

## REL-APP-4l – Auslieferung 12.12.2026 07:51 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `2ada31540e06540030c358417583651a1d455d64` |
| Image-ID (Digest) | `sha256:f3108384bb3b6d4026b68f60ee88c66a3cc0dbd26602839e3c35144837fedf30` |
| Skript sha256 | `d32c29983f133c1136b339123634d7848d58e649fdfd62e3be5c11d147adb785` |
| Rückweg | `centric-dp:500f4688` (`sha256:5f5b53b8…`), Rückwegsatz `.vor-20261212T075107Z` |

Sicherung vor dem Wechsel: Snapshot `37670f8e…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Der Server prüft neu geschriebene zweite Abschnitte (geteilter Dienst) auch im allgemeinen Speichern (422). CI: Stand `bbc27502` war mit allen Jobs grün.

## REL-APP-4m – Auslieferung 12.12.2026 08:19 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `709d5b15ab3663a3dc97a3c3d952a810a39de186` |
| Image-ID (Digest) | `sha256:228c157462bdef9b396421861f20af67c3e9ad51f2dcf8475e33c7e6e2609166` |
| Skript sha256 | `509f205624285d549cf99ce2a0b8da00e7df4ae1f9f6a05322140334a9742b96` |
| Rückweg | `centric-dp:2ada3154` (`sha256:f3108384…`), Rückwegsatz `.vor-20261212T081912Z` |

Sicherung vor dem Wechsel: Snapshot `6a181dcb…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401, ausgelieferte Programmdateien laden (200).
Inhalt: **React 19.3.1** (DEP-3), vom Betreiber freigegeben. Vorher: volle Browser-Abnahme (637 bestanden, 1 Testdatenfehler, der mit React 18 genauso auftritt), Opus-Review ohne Befund, auf dem zusammengeführten Stand 154 Testdateien (4025 Tests) grün.
**Zurückgestellter Prüfpunkt:** Test auf einem physischen Smartphone – erfolgt in der späteren umfassenden Produktprüfung.

## REL-APP-4n – Auslieferung 12.12.2026 08:39 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `98403aede0555c0c62bc6a995a9bef1a6f722432` |
| Image-ID (Digest) | `sha256:c5163687d8d2ad5b2e9d7702fc94056bc012f95df05b5a3fc9b124d9a83ffb79` |
| Skript sha256 | `78035c753007fde7bdacbe80a449f3880eff712eaa068118978abcd131d8b705` |
| Rückweg | `centric-dp:709d5b15` (`sha256:228c1574…`), Rückwegsatz `.vor-20261212T083909Z` |

Sicherung vor dem Wechsel: Snapshot `179f6ad6…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Zeitplausibilität (Schalter weiterhin aus): kein `UHRSPRUNG` mehr durch Ruhezustand, zweites Dienstpaar wird geprüft. Ohne Schalter keine Verhaltensänderung.

## REL-APP-4o – Auslieferung 12.12.2026 08:49 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `87866711ee0f0876a46ee9a415345cfacbd8f835` |
| Image-ID (Digest) | `sha256:6e0177f817441c92b8e6517da60a4af3f42361e79c4a18e90f9b65a5732e6ad1` |
| Skript sha256 | `549bfea9f6c0cc464a352b0bcf337dc6a7ec5c289c43011c781d952c2b37bb32` |
| Rückweg | `centric-dp:98403aed` (`sha256:c5163687…`), Rückwegsatz `.vor-20261212T084903Z` |

Sicherung vor dem Wechsel: Snapshot `49887c5f…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Die Meldung zum unvollständigen zweiten Abschnitt ist mit ihren Feldern verbunden (WCAG 3.3.1).

## REL-APP-4p – Auslieferung 12.12.2026 09:47 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `63d1702e55e96870b6f19a0d4b5b87db78b32239` |
| Image-ID (Digest) | `sha256:4d2a6bfd1445babc3b4cd5a4e89f7c1e2bab68c7b00ff2d7ca2870c5245fa9d0` |
| Skript sha256 | `31026119f13ee6cb86da17764f91659a4de8149938afac8bc39a868f6b7382dd` |
| Rückweg | `centric-dp:87866711` (`sha256:6e0177f8…`), Rückwegsatz `.vor-20261212T094702Z` |

Sicherung vor dem Wechsel: Snapshot `93a10e88…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Meldewege bei Störungen (Ist-Zeit, Korrektur, Krankmeldung): Eingaben bleiben bei Fehlern erhalten, kein doppelter Krankfall durch Doppelklick, Wartezeit begrenzt mit deutscher Meldung.

## REL-APP-4q – Auslieferung 12.12.2026 09:51 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `b9d9356474a56ed191cbcd889e0c908615a58092` |
| Image-ID (Digest) | `sha256:77426aab5d8e28e74fd57d6fa87f328cd552915453def28c41c71f43fbf38a10` |
| Skript sha256 | `66305bd323d1e5eec31207b89b81a8dbb5df1744a47cf56a280436a5e46b1278` |
| Rückweg | `centric-dp:63d1702e` (`sha256:4d2a6bfd…`), Rückwegsatz `.vor-20261212T095104Z` |

Sicherung vor dem Wechsel: Snapshot `ea6961c3…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Ist-Zeit des zweiten Abschnitts (geteilter Dienst) in CSV der Ist-Zeiten, Datenauskunft, „Mein Plan“, Dienstkarte und Korrekturen. Ohne zweiten Abschnitt unveränderte Ausgabe.

## REL-APP-4r – Auslieferung 12.12.2026 10:04 UTC
| Feld | Wert |
|---|---|
| Commit | `dcc8153dbe692991616f7867b220fe16ebd8a8d6` |
| Image-ID (Digest) | `sha256:95bdd404a922fee7736664995bbca09a4115227371943d4108abe65a8e1a0409` |
| Skript sha256 | `db93ede46230d5e9f34b4f4dc5d7f300e720b9d30ed123732c1b80905f5f813a` |
| Rückweg | `centric-dp:b9d93564` (`sha256:77426aab…`), Rückwegsatz `.vor-20261212T100403Z` |

Sicherung vor dem Wechsel: Snapshot `c535b739…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Ruhezeit (Befundliste, BR-Zahl `ruhezeitUnter11`) ab Ende des letzten Abschnitts; Dienstplan-CSV, Aushang und Kalender nennen beide Abschnitte. Abgeschlossene Monate unverändert.

## REL-APP-4s – Auslieferung 12.12.2026 10:08 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `8eae27b618ba9c2ed167da8ad58d2bb65e82ec31` |
| Image-ID (Digest) | `sha256:146587270a076f1dd8cb504b5604fbe92d6128d5e6cc41f095440419c908f5bb` |
| Skript sha256 | `e7a11f2a78a2bbafa1a7de30127fa2ca47f95f7b6970da794ed15cc6c903bb0a` |
| Rückweg | `centric-dp:dcc8153d` (`sha256:95bdd404…`), Rückwegsatz `.vor-20261212T100732Z` |

Sicherung vor dem Wechsel: Snapshot `3af46f33…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Störungsfälle der Entscheidungen (keine doppelte Entscheidung per Sammelauswahl oder Doppelklick, kein falscher Erfolg), „Antrag abgesendet“ erst nach Speichern, abgelaufene Sitzung führt bei den Meldewegen zur Anmeldung.

## REL-APP-4t – Auslieferung 12.12.2026 10:17 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `a51482120b75552142a76c630001e328a74b0202` |
| Image-ID (Digest) | `sha256:7050611fe87370d7c8ced37f7133bff39526229e571581cd7d72fdaebc43e282` |
| Skript sha256 | `be51e0254ab899ff0dcd387c0acc1ec7733332492992e6d39951a1f11abb916c` |
| Rückweg | `centric-dp:8eae27b6` (`sha256:14658727…`), Rückwegsatz `.vor-20261212T101702Z` |

Sicherung vor dem Wechsel: Snapshot `c38abca4…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Einteilungsprüfung, Ersatzfakten, Folgenwarnung, Selbstplanung und Schichtfolge-Warnung rechnen die Ruhezeit beim geteilten Dienst ab dem letzten Abschnitt (§ 5 ArbZG). **Wirkung:** neu geschriebene Einteilungen mit zu kurzer Ruhe werden jetzt gesperrt; bestehende Stände bleiben speicherbar. Ein unveröffentlichter Entwurf mit einem solchen Paar würde beim Veröffentlichen gesperrt (laut Code, nicht nachgestellt).

## REL-APP-4u – Auslieferung 12.12.2026 10:35 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `ff9712c81dcc0ce7883e4f3f81a17ab9a986c2a0` |
| Image-ID (Digest) | `sha256:e9f0741b36d5c23d9dcda1b17f865077e822286ffdd731d9e9e2f44f2624e9a6` |
| Skript sha256 | `b3487b460da1df728b6344950787f5ef7d3bd90b0eedfb40a7b96ee9db3b3700` |
| Rückweg | `centric-dp:a5148212` (`sha256:7050611f…`, enthält die Sperre), Rückwegsatz `.vor-20261212T103433Z` |

Sicherung vor dem Wechsel: Snapshot `ed9a37cc…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: **Korrektur zu REL-APP-4t.** Die dort eingeführte Sperre in der Einteilungsprüfung traf auch Änderungen an Dienstarten in bestehenden Plänen (die Aussage „bestehende Stände bleiben speicherbar“ galt nicht allgemein). Sie war von 10:17 bis 10:35 UTC produktiv und ist zurückgenommen; die Einteilungsprüfung entspricht wieder dem Stand davor. Befundliste, BR-Zahl, Folgenwarnung, Ersatzfakten und Selbstplanung rechnen weiter ab dem letzten Abschnitt.
**Offene Betreiberentscheidung:** Soll die Einteilungsprüfung beim geteilten Dienst sperren oder nur warnen? Ausnahmen nach § 5 Abs. 2 ArbZG (u. a. Klinik/Pflege) bildet die Prüfung nicht ab.

## REL-APP-4v – Auslieferung 12.12.2026 10:47 UTC (aktuell produktiv)
| Feld | Wert |
|---|---|
| Commit | `52af66917f3d42aef7c04848bf63df459489e1db` |
| Image-ID (Digest) | `sha256:3552539a4206f20595f3bfe4709af9878bccd47eb85e25233b69a1b2cc437c6c` |
| Skript sha256 | `919d7789b858ee3aa833e1529204d5db1fc83355367cffeb006ef667de4bb432` |
| Rückweg | `centric-dp:ff9712c8` (`sha256:e9f0741b…`), Rückwegsatz `.vor-20261212T104634Z` |

Sicherung vor dem Wechsel: Snapshot `c3321b31…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Einladung, Code-Anmeldung und zweiter Faktor bei Störungen (verständliche Meldungen, Eingaben bleiben, Bestätigungs-/Rücksetzlink geht nicht verloren); „Abmelden“ meldet auch vom Konto ab. Bremsen, Einmaligkeit und Rechte unverändert.

## REL-APP-4w – Auslieferung 12.12.2026 11:00 UTC
| Feld | Wert |
|---|---|
| Commit | `70426905a64e2a7b7746dcf6eafd395e5b18fce6` |
| Image-ID (Digest) | `sha256:207a4869ea99d9568e2c5ad67f851a5d301ff53155bb86e50e4cd2a99800b8ab` |
| Skript sha256 | `b357a8f4570e58a9cd73bfa4d14240f9ef96f08f85134eb7c8ae184242380dff` |
| Rückweg | `centric-dp:52af6691` (`sha256:3552539a…`), Rückwegsatz `.vor-20261212T105929Z` |

Sicherung vor dem Wechsel: Snapshot `3e229c98…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Entscheidungs-, Planfreigabe- und Tauschmeldungen erst nach bestätigtem Speichern; Tauschformular bleibt bei Fehler samt Eingaben offen.

## REL-APP-4x – Auslieferung 12.12.2026 11:04 UTC
| Feld | Wert |
|---|---|
| Commit | `ecb765c82f9ccf96fea5dbe9e4a7bdfe44ea5e4f` |
| Image-ID (Digest) | `sha256:0347a72a9c2dc24a15c6fc9c0559cbe0faafcf38540daced3453ee0dc6aee45e` |
| Skript sha256 | `161e6e46aa4719fddb11cc9f45632133efb55342a88f6fcdeb3e00b4b50768f0` |
| Rückweg | `centric-dp:70426905` (`sha256:207a4869…`), Rückwegsatz `.vor-20261212T110403Z` |

Sicherung vor dem Wechsel: Snapshot `b1b47b9d…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Beim Einteilen erscheint beim geteilten Dienst eine ausblendbare Ruhezeit-Warnung (keine Sperre, keine Pflichtbestätigung; `server/` unverändert); Selbstplanungs- und Tauschmeldungen erst nach bestätigtem Speichern.

## REL-APP-4y – Auslieferung 12.12.2026 11:11 UTC
| Feld | Wert |
|---|---|
| Commit | `9a56859bb6f67a53f846c8b78f239c339b0b7d9b` |
| Image-ID (Digest) | `sha256:919a492702dbec1a6bba6ab0b3697041dad116db1e69717a545a062a711798c7` |
| Skript sha256 | `d38590fd1665dae427d48d937637092b9f66b2b90bc71edf49838e9b5305c87f` |
| Rückweg | `centric-dp:ecb765c8` (`sha256:0347a72a…`), Rückwegsatz `.vor-20261212T111101Z` |

Sicherung vor dem Wechsel: Snapshot `519504c9…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Stempeln bei Störungen (keine falsche Meldung „offline gespeichert“, keine Sendeschleife nach abgelaufener Sitzung, kein hängender Knopf, Nachsenden nach Start); Personalimport, Sicherung und Einladungen melden offene Ergebnisse statt falscher Aussagen.

## REL-APP-4z – Auslieferung 12.12.2026 11:20 UTC
| Feld | Wert |
|---|---|
| Commit | `20ae125a677a318ea701e99d8843626841a77978` |
| Image-ID (Digest) | `sha256:308f6c074d50840889ae4f886177a09e61961a25ed9ea1a4b62e171a79100f02` |
| Skript sha256 | `6666e99bb3c36c332d38a4f71a11d139e11e83438e6279d980ad39dfaf22fe26` |
| Rückweg | `centric-dp:9a56859b` (`sha256:919a4927…`), Rückwegsatz `.vor-20261212T111959Z` |

Sicherung vor dem Wechsel: Snapshot `5db025c5…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Ersatzsuche, Lückenursache, Planer und „Monat füllen“ berücksichtigen den zweiten Dienstabschnitt (nur Hinweis, `ruhezeitGeteilt`, sperrt nicht).

## REL-APP-4aa – Auslieferung 12.12.2026 11:29 UTC
| Feld | Wert |
|---|---|
| Commit | `36ce613a7a1bad20ebbca01ca9a997ab9aad80b1` |
| Image-ID (Digest) | `sha256:ec4dabe925d14fe5cf9e84885cdde2430d2054b1b47f49cfa1463dcda0e402a6` |
| Skript sha256 | `620c009c7514699238f5e20293926bf7717f299dc68026439ae46412fd56fbbb` |
| Rückweg | `centric-dp:20ae125a` (`sha256:308f6c07…`), Rückwegsatz `.vor-20261212T112831Z` |

Sicherung vor dem Wechsel: Snapshot `3485898e…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Stempel aus einem zweiten Reiter wird nachgeladen; Nachtstunden beim geteilten Dienst an Zeitumstellungstagen; Import/Export mit Excel- und LibreOffice-Dateien; Ruhezeit in der Einsatzübersicht bei geteilten Tagen; überlappende Urlaube kosten jeden Tag nur einmal.

## REL-APP-4ab – Auslieferung 12.12.2026 11:36 UTC
| Feld | Wert |
|---|---|
| Commit | `35d1d176419b3f9e6a2403ca8a66aed2387e415c` |
| Image-ID (Digest) | `sha256:c6e2506447db2bf5422713e994b40c69aea627daf197afd0c4cfea995113cbcd` |
| Skript sha256 | `6ef1fe2729990a39f76a844d7d3b126c04221256813489f699337c7b11b923a7` |
| Rückweg | `centric-dp:36ce613a` (`sha256:ec4dabe9…`), Rückwegsatz `.vor-20261212T113604Z` |

Sicherung vor dem Wechsel: Snapshot `ccfc9038…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Offene Apps behalten beim Update den Offline-Plan und bleiben während des Wechsels nutzbar; Import, „Jetzt sichern“ und Branchenmodul-Masken unter Störungen; Ruhezeit über bestätigte „wie geplant“-Tage in der Einsatzübersicht.

## REL-APP-4ac – Auslieferung 12.12.2026 11:43 UTC
| Feld | Wert |
|---|---|
| Commit | `3f6676905c89528c91218399ce9b104f64565d26` |
| Image-ID (Digest) | `sha256:0694c286df97d4b8dcc40097c5dc68e0b2fd905dec9fee6618423f1b769e6d3d` |
| Skript sha256 | `db75ad34eafdfc69ae8efaf8f15f422ac48f79262f55f2daaadc49cf769510d6` |
| Rückweg | `centric-dp:35d1d176` (`sha256:c6e25064…`), Rückwegsatz `.vor-20261212T114258Z` |

Sicherung vor dem Wechsel: Snapshot `503d0381…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401. Brotli live: Hauptskript 599.535 B (`br`) statt 821.990 B (`zstd`).
Inhalt: Brotli-Auslieferung; veraltete Entscheidungen (Tausch, Vergabe, Wunsch) werden mit Grund abgelehnt; Fokusführung der Dialoge und Tastenkürzel; Telefondarstellung der Leitung; zweiter Abschnitt über Mitternacht; Hilfetexte berichtigt; unerwartete Anfragerümpfe werden mit 400 beantwortet.

## REL-APP-4ad – Auslieferung 12.12.2026 11:52 UTC
| Feld | Wert |
|---|---|
| Commit | `77cee3f291121b269a7fbd0071143a112b59520c` |
| Image-ID (Digest) | `sha256:36a53c4c8cfa1515d1dc6c0b9ac19da4440712480a48f9c5642fdfc1d7505dee` |
| Skript sha256 | `d746ecf30410b03d79a8316d8c36b662eeb8811ca0b8f344ec9ea3cc9c417fa3` |
| Rückweg | `centric-dp:3f667690` (`sha256:0694c286…`), Rückwegsatz `.vor-20261212T115202Z` |

Sicherung vor dem Wechsel: Snapshot `d469f0a7…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Ungelesene Mitteilungen werden nicht mehr verdrängt oder verborgen; keine Krankmeldung an Ausgeschiedene; stumme Aktionen melden ihr Ergebnis; zweiter Dienstabschnitt in Mitteilungen und Listen; Rückfrage „Eingaben verwerfen?“.

## REL-APP-4ae – Auslieferung 12.12.2026 12:02 UTC
| Feld | Wert |
|---|---|
| Commit | `a3d2b57e53c2239af739d82f49c7b977b5a051b8` |
| Image-ID (Digest) | `sha256:e56b6c559532cdd8b13117ce8872697baa5e1d3a5a4a2a53c524c8a561ca993d` |
| Skript sha256 | `d592dccd2cccd804db0d42d0723729864f08800abc883b7dc4c6c015499a4381` |
| Rückweg | `centric-dp:77cee3f2` (`sha256:36a53c4c…`), Rückwegsatz `.vor-20261212T120201Z` |

Sicherung vor dem Wechsel: Snapshot `55638bf0…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Rückfrage bei Vergabe auf gedeckte Ausschreibung und bei Genehmigung über bestehende Abwesenheit; Protokolleintrag nur bei tatsächlicher Änderung.

## REL-APP-4af – Auslieferung 12.12.2026 12:09 UTC
| Feld | Wert |
|---|---|
| Commit | `64c31d36a1d0d6b5ec44c5e95918d61df8f06f88` |
| Image-ID (Digest) | `sha256:1fd4bdbf824835e864071d2f8a012fed01b48da5ab6d78c4870606542eb6d672` |
| Skript sha256 | `1edbf4727c8a62c0b17d36ed3d83e84d351bc6d6b7c2053c1a336ba9c1682655` |
| Rückweg | `centric-dp:a3d2b57e` (`sha256:e56b6c55…`), Rückwegsatz `.vor-20261212T120830Z` |

Sicherung vor dem Wechsel: Snapshot `31736abd…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: „Jetzt sichern“ mit Zeitgrenze; Konflikte der Selbstplanung vor der Übernahme sichtbar; Rückfrage beim Sammeleintrag über bestehende Abwesenheiten.

## REL-APP-4ag – Auslieferung 12.12.2026 12:15 UTC
| Feld | Wert |
|---|---|
| Commit | `5f6dd91dc7ad41e00fe352435527122049c29a95` |
| Image-ID (Digest) | `sha256:1d436c7c914848780a2f35bc72e492bb0027da08a40e50c3beefd8ce04961e6c` |
| Skript sha256 | `c5d5fa3a0425ff2327be9fbd87681ea6bffb268529ef864118f02c2b1065f894` |
| Rückweg | `centric-dp:64c31d36` (`sha256:1fd4bdbf…`), Rückwegsatz `.vor-20261212T121435Z` |

Sicherung vor dem Wechsel: Snapshot `f5b39661…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Personalakte fragt nach sofort gespeicherten Änderungen nicht mehr „Eingaben verwerfen?“; zweiter Dienstabschnitt in Ruhezeitkonflikten, Änderungsübersicht und Postenwechsel-Meldung.

## REL-APP-4ah – Auslieferung 12.12.2026 12:28 UTC
| Feld | Wert |
|---|---|
| Commit | `9270d56c7d1981810ff94aa3ab04b06a81e33cb7` |
| Image-ID (Digest) | `sha256:0a178f2a03c4cda0cda71bd435affacf235a44d8da53a6961f64716d9b77a674` |
| Skript sha256 | `7e46f24f7514c3b70985a0e5c915f285accb8d2796c808b052d77ba122e2ef3d` |
| Rückweg | `centric-dp:5f6dd91d` (`sha256:1d436c7c…`), Rückwegsatz `.vor-20261212T122732Z` |

Sicherung vor dem Wechsel: Snapshot `3542e250…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401.
Inhalt: Betreiberansichten melden bei verlorener oder leerer Antwort keinen falschen Erfolg; „Abbrechen“ löst keine Aktion mehr aus; keine Doppellöschung.

## REL-APP-4ai – Auslieferung 12.12.2026 13:32 UTC
| Feld | Wert |
|---|---|
| Commit | `0a2f3777f783a1606a1c38acae7ac7b2f66e6a22` |
| Image-ID (Digest) | `sha256:9568b483cdf2f87151def439227402b8252f3f6edb80006f7299f67864066bfe` |
| Skript sha256 | `21c8fa6decffb090148e265468e505d38e1a441464a19027a3d36c1e2303d1ff` |
| Rückweg | `centric-dp:9270d56c` (`sha256:0a178f2a…`), Rückwegsatz `.vor-20261212T133137Z` |

Sicherung vor dem Wechsel: Snapshot `33c08aca…`, 1911 gleich, 0 abweichend/fehlend, 6 Bestände. Probe neu → alt → neu sauber. Betriebskontrolle: healthy, 0 Neustarts, Website/App/`/gesund` 200, API ohne Anmeldung 401. Vorab: betroffene Vitest-Dateien in drei Teilen (16.550 grün, 6 v4-Stiltabellen rot, mit dem Handbuch-Commit behoben und nachgeprüft: 148 Dateien, 4125 Tests grün).
Inhalt: Ruhezeit beim geteilten Dienst ab dem letzten Abschnitt (Warnung, Hinweis bei Freigabe, Hinterlegung § 5 Abs. 2 mit Maske); eigener Leitungszugang bewusst sperrbar (nach der Umstellung muss sich die zweite Leitung einmal neu anmelden); Korrektur „Verwerfen + Neubeginn“; keine Mitteilungen zu nicht freigegebenen Monaten; Rückfrage „Eingaben verwerfen?“ korrigiert, auch bei Einwilligungen; Betrieb anlegen und Zugänge erzeugen wiederholungssicher; schnellere Planansichten; Handbuch und Hilfe nachgeführt.

## REL-APP-4aj – Auslieferung 12.12.2026 (Nachmittag)
| Feld | Wert |
|---|---|
| Commit | `385738e03ad4a6b2011217f31eb1a1e8cc7432c0` |
| Image-ID (Digest) | `sha256:7c0f2d446ef142a43aa561b117f810cbc1263755c2dae9f8f06a50b3426f1610` |
| Rückweg | `centric-dp:0a2f3777` (`sha256:9568b483…`), Rückwegsatz `.vor-20261212T134103Z` |

Sicherung vor dem Wechsel mit Wiederherstellungsprobe (1911 gleich, 0 abweichend), Probe neu → alt → neu, Betriebskontrolle healthy, 0 Neustarts, 200/200/200, API ohne Anmeldung 401. Vorab: 377 Testdateien in drei Teilen, ein veralteter Quelltext-Vergleich angepasst.
Inhalt: Der Server prüft Selbsteinträge in der Selbstplanung selbst; Karte „Eigenen Zugang sperren“ und Einwilligungen auf Telefon und per Tastatur bedienbar; „Zelle setzen“ bei großem Team schneller.

## REL-APP-4ak – Auslieferung 12.12.2026 (Nachmittag)
| Feld | Wert |
|---|---|
| Commit | `b88843e917a63cf8516aafc89ce5200596df13e4` |
| Image-ID (Digest) | `sha256:1984266e04d8f5b95bdae11422d2937b299387fe5169e85772693b29d082cd6e` |
| Rückweg | `centric-dp:385738e0` (`sha256:7c0f2d44…`), Rückwegsatz `.vor-20261212T135700Z` |

Sicherung vor dem Wechsel mit Wiederherstellungsprobe, Probe neu → alt → neu, Betriebskontrolle healthy, 200/200/200, API ohne Anmeldung 401.
Inhalt: Arbeitszeitverteilung je Person (Gutschrift bei Urlaub und Krank ohne Schichtfolge, Kennzeichnung ungeklärter Fälle); Urlaubsanspruch als Vorschlag nach Arbeitstagen, Verbrauch nur an Arbeitstagen; gespeicherte Ansprüche und abgeschlossene Monate unverändert.

## REL-APP-4al – Auslieferung 12.12.2026 14:14 UTC
| Feld | Wert |
|---|---|
| Commit | `9aea7009be048df85844691bac4fbac8a4c8d284` |
| Image-ID (Digest) | `sha256:77f5c8e434237aa8f512812cd9fb260b44903d13753a12b38768efb56efc61f7` |
| Rückweg | `centric-dp:b88843e9` (`sha256:1984266e…`), Rückwegsatz `.vor-20261212T141331Z` |

Sicherung vor dem Wechsel mit Wiederherstellungsprobe (1911 gleich, 0 abweichend), Probe neu → alt → neu, Betriebskontrolle healthy, 200/200/200, API ohne Anmeldung 401. Vorab: 496 Testdateien in drei Teilen grün.
Inhalt: § 34a GewO – neue Sicherheits- und Leitstellenbetriebe prüfen Bewachungsaufgaben verbindlich; Pflege der Nachweise unter Team → Nachweise; Bestandsbetriebe zuerst mit Bestandsprüfung und bewusster Aktivierung; Schichtfolge nach Erfassen der Nachweise erst ab diesem Tag.

## 4am — 12.12.2026, 16:43 Uhr (MEZ)
- Bild `centric-dp:2f007224`, Commit `2f00722496140755a80f1608f9efc46df16f55d4`, Digest `sha256:751f662cce634e9ebd6827c662a27959f3ac74a52cd91e82b23e84d502a3681c`; Rückweg `centric-dp:9aea7009`, Satz `.vor-20261212T154302Z`.
- Inhalt: verbindliche zweite Leitungsfreigabe (vom Betreiber freigegeben, Vorgabe an; Schaltername in Härtungs-Sollliste und Konsolen-Inventur), Serverfelder beim Anlegen eines Betriebs, § 34a-Gutschrift früherer Abwesenheiten, Höchstzahl Dienste je Woche in der Selbstplanung samt Markierung bei der Übernahme, neu angelegter Betrieb in der Mandantenliste, Fokus und Abstände, Gruppennamen in der Personalakte.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler; 745 betroffene Testdateien (eine Zeitmessung unter Last rot, allein 9/9 grün); die 96 in der CI nach dem roten Schritt ausgelassenen Schritte aus `pruefen-b` lokal grün. Docker-Schritte aus `pruefen-c` nur durch CI belegbar.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4an — 12.12.2026, 17:23 Uhr (MEZ)
- Bild `centric-dp:965c3bec`, Commit `965c3bec`, Digest `sha256:d2ec1673162f4bf50f9f194f3c6ddeea5e3d2f6d632749b1f9ba0ac673e436fe`; Rückweg `centric-dp:2f007224`, Satz `.vor-20261212T162233Z`.
- Inhalt: Dienstart ohne Uhrzeiten ohne Absturz in der Selbstplanung; Fokus nach Speichern/Sperren in der Zugangsverwaltung.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 182 betroffene Testdateien grün. CI für den Vorstand (63060ba5) vollständig grün einschließlich Browserabnahme.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4ao — 12.12.2026, 17:45 Uhr (MEZ)
- Bild `centric-dp:f5b0ec28`, Commit `f5b0ec28`, Digest `sha256:d810b0ec473093a1f6d15a4ef05e9a1972afda6db431b67526adaa7eb61d8be6`; Rückweg `centric-dp:965c3bec`, Satz `.vor-20261212T164436Z`.
- Inhalt: Leitungen mit E-Mail-Konto zählen als zweite Leitung und können zustimmen (Betreiberentscheidung 12.12.2026); zwei Zugänge derselben Person zählen nicht; entfällt die Zustimmung, steht der Grund am Vorgang.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 113 betroffene Testdateien grün, unabhängige Sicherheitsgegenprüfung ohne Befund, Browserprobe 390 px isoliert.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4ap — 12.12.2026, 18:06 Uhr (MEZ)
- Bild `centric-dp:300b3fd1`, Commit `300b3fd1`, Digest `sha256:dd015af8ad7f698694bcd769f7c47e794d6b9f067e8a40addfd5a9cbb650af49`; Rückweg `centric-dp:f5b0ec28`, Satz `.vor-20261212T170607Z`.
- Inhalt: Monatswahl in den Abrechnungsdaten (Vormonat abschließbar); kein „Rückgängig“ nach Server-Aktionen; Meldung bei zu kurzem Grund beim Verwerfen einer Korrektur.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 174 betroffene Testdateien grün, Browserdurchgang isoliert.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4aq — 12.12.2026, 18:39 Uhr (MEZ)
- Bild `centric-dp:1bade9b4`, Commit `1bade9b4`, Digest `sha256:878d8b213679bd82be09b30e7484cd22e03feb4206528566e564c89653413ef7`; Rückweg `centric-dp:300b3fd1`, Satz `.vor-20261212T173904Z`.
- Inhalt: Selbstauskunft „Abweichend“ am Telefon; Hinweis „Keine Gutschrift“ für die Leitung; Spalte „Gearbeitet und geplant“ beschriftet; „Krankmeldung erfassen“ unter Anträge.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 250 betroffene Testdateien grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4ar — 12.12.2026, 19:10 Uhr (MEZ)
- Bild `centric-dp:93f607d0`, Commit `93f607d0`, Digest `sha256:f5487837ef0cb6bc36ec13e68086879874571adaadc1173070c061aefbc8b140`; Rückweg `centric-dp:1bade9b4`, Satz `.vor-20261212T180959Z`.
- Inhalt: Hinweis am Stundenkonto ohne Kontobeginn; Dienstarten ohne Uhrzeit in Zeitachse und Kalender; Fokus bei der Zuständigkeitsauswahl.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 260 betroffene Testdateien grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4as — 12.12.2026, 19:30 Uhr (MEZ)
- Bild `centric-dp:9662698c`, Commit `9662698c`, Digest `sha256:186cdf6a43af6d95cb1b1272c4bfa954b1ec2ca1dbc1365f5d2f6784ccda4f72`; Rückweg `centric-dp:93f607d0`, Satz `.vor-20261212T182934Z`.
- Inhalt: Gutschrift über die Arbeitszeitverteilung bei Schichtfolge nur aus freien Tagen (Datenzugriff vom Betreiber freigegeben; keine Übermittlung an externe KI-Anbieter).
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 227 betroffene Testdateien grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4at — 12.12.2026, 19:41 Uhr (MEZ)
- Bild `centric-dp:3708e50f`, Commit `3708e50f`, Digest `sha256:ec219d7851a4ef1c370081fd175f0ffc6a5bf5a4eac4add7ac146c504c55ee42`; Rückweg `centric-dp:9662698c`, Satz `.vor-20261212T184101Z`.
- Inhalt: Tausch/Ausschreibung (Uhrzeit, Zähler); Lohnausgabe im unvollendeten Monat ohne künftige Planzeiten, vorläufige Ausgabe gekennzeichnet; NaN-Meldung in neuen Betrieben behoben; § 34a-Absage nennt den Weg.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 332 betroffene Testdateien grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4au — 12.12.2026, 20:03 Uhr (MEZ)
- Bild `centric-dp:c953c8ae`, Commit `c953c8ae`, Digest `sha256:61d339107be9684303099ea43e2626efe0cfe06cb03f60dbb0a76868d7af8824`; Rückweg `centric-dp:3708e50f`, Satz `.vor-20261212T190237Z`.
- Inhalt: Ruhezeitausnahme § 5 Abs. 2 ArbZG mit Ausgleichszuständen (Jugendliche und Mutterschutz ausgenommen); Urlaubsanspruch nach §§ 3–6 BUrlG und § 208 SGB IX als Vorschlag; Zugangsliste für Leitungen; sieben kleine Bedienlücken.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 834 betroffene Testdateien (ein Inventareintrag ergänzt, eine Zeitmessung unter Last allein 6/6 grün), unabhängige Gegenprüfung der Ruhezeitausnahme.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4av — 12.12.2026, 20:29 Uhr (MEZ)
- Bild `centric-dp:6efe2654`, Commit `6efe2654`; Rückweg `centric-dp:c953c8ae`, Satz `.vor-20261212T192905Z`.
- Inhalt: § 34a in der Demo vorführbar (Demo-Ausnahme entfallen); rein betriebliche Höchstzahl mit Begründung überschreitbar; vergangene Tauschgesuche ausgeblendet; Korrekturen aus der Browserabnahme (Ruhezeitausnahme ohne Neuladen, Urlaubsangaben, Zugangsliste); Hinweis beim Verlust eines Ruhezeitausgleichs.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 736 betroffene Testdateien; zwei Wächterbefunde (feste Uhr) behoben, drei Testdateien unter Last rot und allein 46/46 grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4aw — 12.12.2026, 20:48 Uhr (MEZ)
- Bild `centric-dp:f12d4cd6` (`sha256:d26bb037dfc265eaca5b55366f04af53fdad091cdc2e5fb128e984567d773c2c`); Rückweg `centric-dp:6efe2654`, Satz `.vor-20261212T194734Z`.
- Inhalt: Identitätsklärung durch den Betreiber (Variante A) samt Trennweg für verknüpfte Einträge; Ruhezeit-Hinweis aus erfassten Zeiten; Korrekturen beim Zurückspielen und in Löschlauf-Texten.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 732 betroffene Testdateien in drei Teilen grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.
- Betrieb: Bestehende Betriebe gelten bis zur Bestätigung in der Betreiberkonsole als ungeklärt.

## 4ax — 12.12.2026, 22:05 Uhr (MEZ)
- Bild `centric-dp:b180685c` (`sha256:34076c11c784160526dc6f93cb02e3e096308ca5447c75e4f4399b30a8a49bc8`); Rückweg `centric-dp:f12d4cd6`, Satz `.vor-20261212T210500Z`.
- Inhalt: Identitätsklärung auch für Betriebe mit eigenem Raum; Konsole zeigt Namen erst nach Öffnen mit Code; Klärung besser auffindbar; Korrekturen Telefonbreite, Kontrast, § 34a-Demopersonen.
- Prüfungen: Typen 0, Bau, Verdrahtung, Lint 0 Fehler, 601 betroffene Testdateien; ein Befund (ungenutzter Import) behoben und gezielt nachgeprüft.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4ay — 13.12.2026, 08:38 Uhr (MEZ)
- Bild `centric-dp:4ade5848` (`sha256:9ff254f98d1ed98506172515d970d3e66e8eb6c779e88509d1c77ff1d16100de`); Rückweg `centric-dp:b180685c`, Satz `.vor-20261213T073730Z`.
- Inhalt: KI-Notschalter (nicht gesetzt); Musteranalyse alter Dienstpläne; gescheitertes Speichern geht nicht still verloren; Exporte, Aushang und Kalender-Feed folgen dem Plan; Korrekturen aus den Durchgängen Neubetrieb, Anmeldung/Einladung, Branchenmodule und Textabstände; Gerätezeit beim Stempeln.
- Dunkel/aus: Vertretungswege (E7-W), Betreiberherkunft bei Anmeldeflut (nicht aktiviert).
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün (einschließlich Browserabnahme und WCAG).
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4az — 13.12.2026, 10:30 Uhr (MEZ)
- Bild `centric-dp:89aeaa85` (`sha256:fc4fb37b4803b1d3627eb234ebfd08fbe58b7ced242bd253ca14c905df408291`); Rückweg `centric-dp:4ade5848`, Satz `.vor-20261213T092935Z`.
- Inhalt: Korrekturen aus den Browserdurchgängen (Telefon, Rollen, Betreiberkonsole, Website, Anträge/Tausch, Planung, Zeiterfassung, Team/Regeln); Nachlesen schreibt den Stand erst bei Übernahme fort (fremde Änderungen werden nicht mehr überschrieben); Größenhinweis für Leitung und Planung.
- Aus: Lesefenster (Schalter `CENTRIC_BESTAND_FENSTER` nicht gesetzt).
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün; Lesefenster unabhängig geprüft.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## Website — 13.12.2026, 11:02 Uhr (MEZ)
- Fassung `releases/20261213T100207812618175Z-2621508`, Archiv `71f3989bdfc82c88d4672af3f8ad4c2cbfc6ea3bb4f78dff6b96ba91fff41e4a` (Quelle: Live-Stand 063fb919 plus die Website-Teile von f42c56d8 und 6263a59e); ausgeführt durch den Betreiber mit sudo.
- Inhalt: Formular-, Menü- und Skriptkorrekturen, Hinweise ohne JavaScript; keine Preis-, Vertrags- oder Rechtstextänderung.
- Kontrolle von außen: 25 von 25 Dateien byte-gleich zum Bau, 200/200/200, unbekannte Seite 404, www leitet um, Anwendung 200.
- Rückweg: `sudo -E /home/admin/web-skripte-20261213T0945/website-zurueck.sh 20261213T100207812618175Z-2621508`.

## 4ba — 13.12.2026, 11:36 Uhr (MEZ)
- Bild `centric-dp:0c49282e` (`sha256:8bf4b458a7a18ddbea53d68c0b3013fc92320a7a4db9730b3eefc5749a650490`); Rückweg `centric-dp:89aeaa85`, Satz `.vor-20261213T103532Z`.
- Inhalt: Lesezugriffe werden je Prozess begrenzt; Überzählige warten, bei Überlast Absage mit Wiederholungshinweis, ohne Abmelden und ohne Datenverlust.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün; drei unabhängige Prüfrunden (zwei mit Nachbesserung).
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bb — 13.12.2026, 12:17 Uhr (MEZ)
- Bild `centric-dp:755f26a6` (`sha256:7f5deb16468e36f202d9b1cedf7547bd06616ef08f4fc29476e633447fd5a06d`); Rückweg `centric-dp:0c49282e`, Satz `.vor-20261213T111633Z`.
- Inhalt: Ausnahme „bekannte Herkunft“ bei Anmeldeflut für Leitungen und Betreiber eingeschaltet (Betreiberfreigabe 13.12., Variante A); Code und zweiter Faktor bleiben Pflicht; je Code 32 Herkünfte, 14 Tage, 20 Versuche je 5 Minuten. In Produktion ist als vertrauter Proxy nur die feste Caddy-Adresse eingetragen.
- Weiter ausgesperrt unter einer Flut: neue Herkunft, Leitung ohne zweiten Faktor, nach Neustart oder 14 Tagen ohne Anmeldung, Planung und Beschäftigte.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün; unabhängige Sicherheitsprüfung ohne blockierenden Befund.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bc — 13.12.2026, 13:54 Uhr (MEZ)
- Bild `centric-dp:e9e308fe` (`sha256:3ae9722691580cdb9161c34721930bf26d77d8e909bcf4d8f3aa5ee341e7a029`); Rückweg `centric-dp:755f26a6`, Satz `.vor-20261213T125401Z`.
- Inhalt: Monatswechsel räumt offene Rückfragen; Monate vor Kontobeginn gelten nicht als offene Vormonate; Hinweis bei Abwesenheit außerhalb der Beschäftigung; Bereinigung abgelaufener Herkunftseinträge; erste Vorstufen der Variante C ohne Aufrufer.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bd — 13.12.2026, 14:49 Uhr (MEZ)
- Bild `centric-dp:518878aa` (`sha256:93ce45662fe99ada1fca04c83d50040067d5c610da68ad650d5048bcda8fc217`); Rückweg `centric-dp:e9e308fe`, Satz `.vor-20261213T134833Z`.
- Inhalt: Anfragegrößen und gleichzeitige Verarbeitung begrenzt (Anmeldung, Import, Kalender-Abrufe, Wege ohne Anmeldung); Rangschutz beim Austritt einer Organisationsleitung, die letzte aktive bleibt geschützt; „nicht bewertbar“ statt 0 bei fehlender Arbeitszeitverteilung; Bestätigung verlängerter Einsätze und Variante C Stufen C2/C4 ausgeliefert, Schalter aus.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4be — 13.12.2026, 15:31 Uhr (MEZ)
- Bild `centric-dp:f8adcaca` (`sha256:78915582f9791907245ce849532bbdb5e0b0d38962d5033fa61f0b774eeae42a`); Rückweg `centric-dp:518878aa`, Satz `.vor-20261213T143105Z`.
- Inhalt: gebündeltes Speichern beim gleichzeitigen Stempeln; bleibender Hinweis bei nicht gesendeten Stempeln; Rollenprüfungen der Oberfläche nach Person; Nachweise verlängerter Einsätze in Löschlauf, Auskunft und Sicherung; Prüfungen zu Konfliktwegen der Module und zum Zugangscode; Variante C bleibt ausgeschaltet.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bf — 13.12.2026, 17:10 Uhr (MEZ)
- Bild `centric-dp:f8e3fd68` (`sha256:e7cb2dd9cba3077cbb491bf5073841fab42d72dd6d03fe2840e0b35d42fe9ca5`); Rückweg `centric-dp:f8adcaca`, Satz `.vor-20261213T160933Z`.
- Inhalt: Urlaubsübertrag mit Fristen je Jahr und Art, Hinweisen und Kenntnisnahme (je Betrieb erst nach Einrichtung wirksam, automatischer Verfall abgeschaltet, Hinweistext als ungeprüfter Entwurf); Übernahme eines eigenen Stands nach Konflikt speichert vor der Erfolgsmeldung; Begrenzung großer Anfragen; Rolle im Bestätigungsprotokoll; Nacharbeiten zum Stempeln; Variante C bis C5 ausgeliefert, Schalter aus.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bg — 13.12.2026, 19:40 Uhr (MEZ)
- Bild `centric-dp:5315c3fd` (`sha256:c6073f55a6df1670a92b6de1ce2f3b3ff7a087c1ed48558d541d42bde44c069a`); Rückweg `centric-dp:f8e3fd68`, Satz `.vor-20261213T184007Z`.
- Inhalt: „Nicht übernommen“-Blatt schließt nur noch über die Schaltfläche; Prüfungen zu Variante C (AP6/AP7); Dokumentation.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bh — 13.12.2026, 21:52 Uhr (MEZ)
- Bild `centric-dp:863d3ec1` (`sha256:ec90d65ed14dbe6de618adddb0377e294ce272e504e4f68109853ea18707f08e`); Rückweg `centric-dp:5315c3fd`, Satz `.vor-20261213T205204Z`.
- Inhalt: Betreiberentscheidungen 1B bis 9B vom 13.12. (historische Pläne gesperrt angelegt, Demo-Hinweis, Einsätze ab 72 Stunden vollständig erfassbar, Anzeigeeinstellungen des Betriebsrats, Zuschläge nach bestätigter Ist-Zeit, halbe Urlaubstage je Betrieb mit Vorgabe aus, Wiedereintritt, Anrechnungsreihenfolge, neutrale Urlaubsanzeige).
- Rückweg-Hinweis: Ein älterer Stand kennt die Löschbuch-Art für historische Pläne nicht; produktiv ist `CENTRIC_LOESCHBUCH` nicht gesetzt und der Historien-Import gesperrt.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün (18 Prüfungen).
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bi — 13.12.2026, 23:24 Uhr (MEZ)
- Bild `centric-dp:c4b9f513` (`sha256:bf7463851c2a9821589b3b059a28502627eb88db9569404ec5ca5195a3f15d75`); Rückweg `centric-dp:863d3ec1`, Satz `.vor-20261213T222407Z`.
- Inhalt: Umfang, Zweck und Zweitfaktor beim Sicherungsschlüssel; Meldungen und Kapazitätswarnungen der Betreiberkonsole; Pilot-Rückmeldungen und ausgeblendeter Referenzbereich; Buchungen im Stundenkonto; Rettungsdienstprofil; Vertragsangaben (Schalter aus); Intelligence-Teile F4/F11/F12, F8, F10/F14, F16/F17 (ohne externe KI; Schalter bzw. Tarif).
- Rückweg-Hinweis: Neue Löschbuch-Art `rueckmeldung` (Betriebshandbuch); ein Rettungsbetrieb mit gespeicherten Mindestfunktionen kann auf einem älteren Stand seine Bereiche nicht mehr ändern.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün (18 Prüfungen).
- Vorprüfung 0 Fehler, Wiederherstellungsprobe 1911 gleich / 0 abweichend, healthy, 200/200/200, API ohne Anmeldung 401.

## 4bj — 14.12.2026, 01:03 Uhr (MEZ)
- Bild `centric-dp:ad832920` (`sha256:1b51901acbd7b4194cdd889269d6c2f5668feb00482594d368ba352297b69e9a`), Commit `ad83292074b69056bc1ae2661433106a249c5b4a`; Rückweg `centric-dp:c4b9f513`, Satz `.vor-20261214T000309Z`.
- Inhalt: Plan verbessern schlägt zusätzlich Tauschen und Verschieben vor und ersetzt auf Posten mit Pool (sofort wirksam, da der Planvorschlag eingeschaltet ist; Übernahme nur nach Bestätigung). Abgeschaltet mitgeliefert: Erklärfunktion (F1/F2), Erklärtext zum Planvorschlag (F13), Plan-Gutachten (F18), Governance-Blatt, gesperrter Buchungsweg der Leitung.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün (18 Prüfungen); unabhängige Prüfungen der Änderungen mit „ausliefern ja“.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe (Snapshot `e0dd2a6a…`) 1912 gleich / 0 abweichend / 0 fehlend, 6 Bestände lesbar, healthy, 0 Neustarts, 200/200/200, API ohne Anmeldung 401.

## 4bk — 14.12.2026, 02:15 Uhr (MEZ), Abschluss der Entwicklungsphase
- Bild `centric-dp:006029bd` (`sha256:5ca21efd5cdc6d8de2dff1f9050823196c359590a53d06703818f67efbacdd1b`), Commit `006029bdf15e0d3a8973c8fc7c6c1c7fce4d3825`; Rückweg `centric-dp:ad832920`, Satz `.vor-20261214T011432Z`.
- Inhalt: Plan-Gutachten (F18) um Belastbarkeitsprobe, nachgerechnete Änderungszahl, Weg zu „Plan verbessern“ und Sprung zum Tag ergänzt (abgeschaltet); Registernotizen und Betriebshandbuch nachgeführt.
- Prüfungen: CI auf dem ausgelieferten Commit vollständig grün (18 von 18). Oberfläche des abgeschalteten Gutachtens nicht im Browser geprüft.
- Vorprüfung 0 Fehler, Wiederherstellungsprobe (Snapshot `6d69a4b8…`) 1912 gleich / 0 abweichend / 0 fehlend, 6 Bestände lesbar, healthy, 0 Neustarts, 200/200/200, API ohne Anmeldung 401.
