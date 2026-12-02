# Modell C — EIN Betreiberpaket

Nur Text; Claude führt nichts davon aus. Danach braucht die Vorveröffentlichungsphase keine persönliche GitHub-Bedienung mehr
(keine Approvals, Merges, Workflow-Starts, Dateiübertragungen).

## Ausführung (Betreiber-Rechner, eigene gh-Anmeldung mit Scope `workflow`, eigener SSH-Zugang)

```
gh auth refresh -s workflow
git clone https://github.com/rinats-png/dienstplaner.git centric-paket && cd centric-paket
git checkout <PR-KOPF>                       # Kopf aus dem PR, geprüft
sha256sum deploy/vorab/betreiberpaket.sh     # = Wert im PR-Text
bash deploy/vorab/betreiberpaket.sh --ziel admin@<host> --kopf <PR-KOPF> --trocken
bash deploy/vorab/betreiberpaket.sh --ziel admin@<host> --kopf <PR-KOPF>
```

Eingaben im Lauf: 4× `JA` (P-0 Erklärung, P-4b Pfad 0, P-5 Phase, P-7 Erlaubnis), Zugangswert der App zweimal (Secret und Serverdatei), sudo-Passwort am
Server. Dauer ~25–35 min (davon CI-Wartezeit).

| Schritt | Inhalt | Prüfung im Skript |
|---|---|---|
| P-0 | Erstwechsel-Erklärung (Kandidat cd8a8fe, Pfad 0, Sicherung/R0, G1–G10 ab Phase `kunde`) | JA |
| P-1 | EIN Betreiber-Commit auf den PR-Zweig: `.github/workflows/vorveroeffentlichung.yml` (Patch), CODEOWNERS-Zusatz, Erklärung | nur diese drei Dateien |
| P-2 (Inhalt) | Das Approve deckt auch die Allowlist `docs/acc45/releases/vorab-quellen.txt` (nur Kandidat cd8a8fe) | – |
| P-2 | CI abwarten, PR am neuen Kopf freigeben, mergen (`--match-head-commit`) | Merge-Commit gelesen |
| P-3 | Umgebung `vorveroeffentlichung` (kein Prüfer, nur `integration/release-v4`), `VORAB_USER`, `VORAB_HOST`, `VORAB_SSH_KEY` (neu), `VORAB_KNOWN_HOSTS` (Fingerabdruck gegen den Server abgeglichen), `VORAB_APP_ZUGANG` | `node werkzeug/modell-c-soll.mjs` vorher/nachher (Exit 0) |
| P-4 | Server: Klon am Merge-Commit, Prüfsummen (Kopf = Merge für deploy/vorab, deploy/website, Allowlist), `sudo einrichten.sh` (Phase = `kunde`), `/etc/centric/app-zugang` (root, 0600, verdeckte Eingabe), Schlüsselzeile V (alte ersetzt) | Selbsttest: `phase` ⇒ ENTZOGEN, `app` ⇒ Exit 9 |
| P-4b | Pfad 0: `centric-dp-web` anhalten, `data/` und `zustand/` datiert beiseitelegen (nicht löschen), leer mit uid 1000 anlegen, protokollieren | leer, Eigentümer 1000 |
| P-5 | Phase `vorveroeffentlichung` | Selbsttest: Trockenlauf 0, Shell abgewiesen (2) |
| P-6 | Actions: Workflow-Rechte `read`, Actions dürfen keine PRs freigeben | Anzeige vorher |
| P-7 | Erlaubnis für die Bot-Schreibversuche T-C9/T-C10 | JA |

Danach Claude allein: `node werkzeug/modell-c-pruefen.mjs --schreibversuche`, dann
Auftrag `docs/acc45/vorab/AUSLIEFERUNG.json` (quelle_commit cd8a8fe…, app, trocken) per PR nach integration, Lauf mit `node werkzeug/modell-c-pruefen.mjs --lauf <id>` bewerten, dann ohne trocken
(Abnahmefall: erste echte Lieferung des Kandidaten v4-r1).

Nicht wiederholt, als „unbekannt/nicht erneut verifiziert“ geführt (am 29./30.11. erledigt): `zustand/`, Compose, Deploy-Skripte
am Server, beschränkter SSH der Produktion, feste Caddy-IP, Secrets von `produktion`, Zugangswert in Caddy.

## Rückweg

Sofort: `ssh admin@<host> 'echo kunde | sudo tee /etc/centric/phase'` (wirkt auch auf laufende Auslieferungen) · Zeile
`centric-vorab` aus `authorized_keys` · `gh api -X DELETE repos/rinats-png/dienstplaner/environments/vorveroeffentlichung`.
Übergang Kundenbetrieb: alle drei + `sudo rm /etc/sudoers.d/centric-vorab`; danach Modell B (#717 / Handliste / G1–G10).
