# REL-APP-3 – Auslieferung 11.12.2026

**Ergebnis:** ERFOLG. Produktion läuft mit `centric-dp:73c41fed`, 15:23:29–15:24:31 UTC (16:23–16:25 Berlin).

| Feld | Wert |
|---|---|
| Commit | `73c41fed449283bd375f2173657053a5ed059700` (Zweig `rel3/kandidat-1112`, Abzweig `release/rel-app-3`, `server/` und `deploy/` gegenüber `4171ec19` unverändert) |
| Image-ID (Digest) | `sha256:62b65879ca96cd6bf33c94ddbdf555b100f8c0bc6a29a2e65e38c6b9421f0941` (Betreiberfreigabe D-02 B für genau diesen Digest) |
| Archiv sha256 | `b7b37178b3dc95b4cd4f9442ff7f94dc5b1bd7c915e2ab2acc72cb42862775ca` |
| Skript sha256 | `de4932a520057197567501e48e89ce10ace8b25b939dc10e01b317f9582468be` (Opus-Review Verdikt A, Attrappentest 74/74) |
| Vorheriger Stand / Rückweg | `centric-dp:b698166b`, `sha256:69fff032d6e2a9652a782dce93b1e8ad1ddb65d322b31dd931e73623bb2c114d`; Rückwegsatz `.vor-20261211T152356Z` auf dem VPS |

**Sicherung vor dem Wechsel:** Sicherung außer Haus (restic) und Wiederherstellungsprobe liefen im selben Lauf vor der Umschaltung erfolgreich:
1904 Dateien gleich, 0 abweichend/fehlend/überzählig, 6 von 6 Beständen lesbar. Eine zweite Probe nach dem Wechsel war ebenfalls ok.

**Einmalige Ausnahme (Betreiberentscheidung 11.12.2026):** Der zusätzliche manuelle Acronis-Lauf entfiel für diese Auslieferung ausdrücklich.
Es wurde keine Acronis-Sicherung für diesen Wechsel behauptet; die Skriptsicherung ersetzte sie. Die planmäßige tägliche Acronis-Sicherung bleibt unberührt.

**Nachweis produktiv:** Container `centric-dp-web` healthy, Image-ID = Digest, 0 Neustarts, `compose.override.yml` führt `centric-dp:73c41fed`.
Von außen: App `/`, `/gesund`, `/impressum` und die Website je 200; Auslieferungs-Bundle enthält den neuen Impressumstext und die Anzeigeliste `impressum`+`datenschutz` (AGB/AVV/VVT nicht angezeigt, D-01 A);
Selbstregistrierung/Selbststart-Schnittstellen ohne Anmeldung 401. Log seit Start ohne kritische Zeilen.

**Offen (intern, kein Livegang-Blocker):** Prüfpunkte I-01 bis I-06 in `docs/legal/RECHTSTEXTE-PRUEFPUNKTE.md`; Mutantenlauf des Skripts mit eingetragenem Digest zur Testgüte lief bei Abschluss noch.
