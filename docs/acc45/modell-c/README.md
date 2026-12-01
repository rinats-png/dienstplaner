# Modell C — autonome Auslieferung in der Vorveröffentlichungsphase (eine Instanz)

**Status: vorbereitet, NICHT aktiv.** Dieser Stand ändert keine GitHub-Einstellung, kein Ruleset, kein Secret, keine Umgebung,
kein Token, keine Workflow-Datei, nichts am Server und startet keinen Workflow. Aktiv wird Modell C erst mit dem **einen**
Betreiberpaket ([BETREIBERHANDLUNGEN.md](BETREIBERHANDLUNGEN.md), Skript `deploy/vorab/betreiberpaket.sh`).

Vorgabe (Betreiberauftrag 01.12.): **eine** Website und **eine** App auf dem bestehenden IONOS-Server; geschlossene
Vorveröffentlichungsphase, nur synthetische Daten, geschützter Zugriff. Claude liefert Website, App und Backend selbständig aus —
**nur** solange der Server in der Phase `vorveroeffentlichung` steht. Kundenpfad (`main`, Umgebung `produktion`, Handliste,
G1–G10) bleibt Modell B und unverändert.

## Ablauf (Variante A)

```
Bot: PR mit docs/acc45/vorab/AUSLIEFERUNG.json {quelle_commit, app, website, trocken} → Merge nach integration/release-v4
  ⇒ Workflow vorveroeffentlichung.yml (push auf integration/release-v4, nur diese Datei)
  stand-vorab   [Umgebung vorveroeffentlichung, kein Repo-Code]  ssh „phase“ ⇒ Phase muss vorveroeffentlichung sein; Aktiv-Commit
  quelle-vorab  [contents/checks: read]  Auftrag lesen · Quelle = Commit der ersten Elternkette von integration/release-v4 ODER exakt in
                docs/acc45/releases/vorab-quellen.txt (CODEOWNERS) · kein Rückschritt hinter den Aktiv-Commit · CI des
                Quell-Commits: benannte Gate-Jobs (pruefung.yml, sicherheit.yml) abgeschlossen und erfolgreich
  bild-vorab    [packages: write]  Bau EINMAL aus dem Quell-Commit, ohne Repo-Code-Schritte, ohne Cache; Label = Quell-Commit
  pruefen-vorab [packages/contents: read]  Pull GENAU dieses Digests, Label prüfen, Container + Rechteprüfung gegen ihn
  website-vorab [contents: read]  website/archiv-bauen.sh des Quell-Commits ⇒ Archiv + Summe ⇒ Artefakt dieses Laufs
  ausliefern-vorab [Umgebung vorveroeffentlichung, kein Checkout/npm/Repo-Code]  ssh Schlüssel V:
        app <digest> <commit>   (Digest aus bild-vorab, geprüft in pruefen-vorab — identisch)
        website <summe>  < Archiv  (Archiv aus dem Artefakt, Summe aus website-vorab)
  smoke-vorab   Außen-Smoke mit Zugangswert
Server (root-eigen, außerhalb jedes Repo-Klons): /usr/local/lib/centric/vorab/vorab-ausliefern.sh (Forced Command),
  vorab-website.sh (sudo-Regel), /etc/centric/phase, /etc/centric/app-zugang; deploy.sh/website-ausliefern.sh UNVERÄNDERT
```

## Befunde des Sicherheitsreviews (b37aeb11) und Behebung

| Befund | Behebung | Beleg (Test / Mutation) |
|---|---|---|
| A-1 `release/rc-*` ungeschützt | Quelle nur Commit der ersten Elternkette von `integration/release-v4` (keine Zwischen-Commits gemergter PR-Zweige, N-1) oder exakter Eintrag in `docs/acc45/releases/vorab-quellen.txt` (CODEOWNERS; nur `cd8a8fe…`) | workflow (F) „Quelle“: Kandidat nur mit Allowlist, fremder Zweig abgewiesen; (G) Allowlist = genau der Kandidat |
| B-1 CI-grün schwach | `--paginate`, Abbruch bei nicht abgeschlossenen Läufen, Pflichtliste benannter Gate-Jobs (= Jobs aus `pruefung.yml` + `sicherheit.yml`), alle `success` | workflow (F) „CI“: fehlend/rot/übersprungen/offen/leer ⇒ 1; Pflichtliste = Workflow-Jobs |
| B-2 Bau und Prüfung im selben Job | `bild-vorab` baut einmal ohne Repo-Code-Schritte und ohne Cache (einziges `packages: write`); `pruefen-vorab` zieht genau diesen Digest (nur lesend) und prüft ihn; Auslieferung desselben Digests | workflow (E) mit Mutationen (npm, Cache, no-cache entfernt), (D) Auslieferung nur aus Ausgaben dieses Laufs |
| B-3 Website-Summe frei | keine freie Eingabe; Archiv wird im Lauf mit `website/archiv-bauen.sh` aus dem Quell-Commit gebaut (Abbruch bei Abweichung von `website/DIST-SHA256`), als Artefakt dieses Laufs weitergegeben und über die ssh-Standardeingabe ans Server-Skript geschickt (kein beschreibbarer Zweig) | workflow (D/F); server „Website … Standardeingabe“ |
| B-4 Gegenprobe ohne Zugangswert | `/etc/centric/app-zugang` (root, 0600, Paket P-4) ⇒ `CENTRIC_APP_ZUGANG` in die leere Umgebung von `website-ausliefern.sh`; fehlt/ungültig ⇒ Exit 6 | server: Zugangswert erreicht `website-ausliefern.sh`, nie in der Ausgabe; UNVERÄNDERTE `website-lib.sh` mit curl-Attrappe: ohne Wert 403, mit Wert 200 |
| B-5 Verbindungsabbruch | `trap '' HUP PIPE`; Ausgabe von `deploy.sh`/`abschalten.sh` in `vorab-lauf-<UTC>.log`, danach angezeigt; Ausgaben können den Lauf nicht beenden | server „Client trennt während deploy.sh (SIGHUP)“ (Linux) |
| B-6 Proben nicht schadlos | Schreibproben schreiben den gelesenen Stand identisch zurück; Secret-Probe wird sofort gelöscht; „Bot legt Zweig an ⇒ Quelle abgewiesen“ als Test | `modell-c-pruefen.test.js`; workflow (F) „Bot legt Branch an …“ |
| B-7 Pfad 0 | Paket P-4b: Dienst anhalten, `data/`+`zustand/` datiert beiseitelegen (nicht löschen), leer mit uid 1000 anlegen, protokollieren, prüfen | Paket-Trockenlauf zeigt den Schritt |
| B-8 `workflow_dispatch` braucht `main` | Auslöser `push` auf `integration/release-v4` nur bei Änderung von `docs/acc45/vorab/AUSLIEFERUNG.json`; kein `pull_request(_target)`; Concurrency ohne Abbruch | workflow (B) mit Mutationen (dispatch, Pfadfilter, main) |

C-Punkte umgesetzt, soweit trivial: C-1 (`CENTRIC_OHNE_FLOCK` im Forced Command ignoriert), C-2 („überholt“ sperrt nur den Digest),
C-3 (Rückbau: laufende Sitzung nur per Phase), C-4 (alte Schlüsselzeilen ersetzt), C-5 (`git diff --quiet` Kopf ↔ Merge,
Soll-Prüfung aus dem Kopf), C-6 (Elternverzeichnisse geprüft), C-7 (kein Rückschritt hinter den Aktiv-Commit, außer Allowlist).
**Tickets (nicht umgesetzt):** C-8 Rechteprüfung, `package.json`-Prüfskripte und Tests sind nicht CODEOWNERS-geschützt — „geprüft“
heißt CI mit vom Bot änderbaren Tests (ehrlich); kleinster Zusatz wäre `/package.json` in CODEOWNERS (Betreiberentscheidung, da es
jeden PR betrifft). C-9 sudoers-Argument-Regex erst ab sudo 1.9.10 — am Server nicht geprüft; das Skript prüft seine Argumente selbst.

## Erstwechsel v4-r1 in diesem Weg

| Bedingung | Nachweis |
|---|---|
| Freigabe des Kandidaten | Paket P-0 + Allowlist-Eintrag `cd8a8fe…` (CODEOWNERS, Approve im Paket) |
| Pfad 0 | Paket P-4b (Daten datiert beiseite, leer neu) |
| Sicherung vor dem Wechsel | `deploy.sh` (unverändert) |
| Rückweg | R0 fest; Website `website-zurueck.sh` |
| Kandidat = ausgelieferter Stand | Label = Commit, Digest identisch geprüft und ausgeliefert |
| G1–G10, Freigabedatei, N0–N3 | Kundenbetrieb (Phase `kunde`), vor dessen Beginn |

Website im Erstwechsel: `website/archiv-bauen.sh` kommt mit PR #729; der Kandidat `cd8a8fe` enthält es nicht. Die erste Lieferung ist
daher App/Backend; Website ab einem Integrationsstand mit #729.

## Restrisiken

Ein fehlerhaftes Bild trifft die eine Instanz (Sicherung je Wechsel, R0); `admin` ist in der Docker-Gruppe (Bot ohne Shell);
`deploy.sh` wird nicht mitten im Wechsel unterbrochen (Entzug greift an dessen Ende mit R0); Rolle `write` und Umgebungen bis
T-C9/T-C10 unbelegt; Prüfwerkzeug/Tests erst nach P-1 Code-Owner-geschützt.

`MANIFEST.sha256` neu erzeugen, wenn eine der eingerichteten Dateien sich ändert:

```
sha256sum -t deploy/vorab/vorab-ausliefern.sh deploy/vorab/vorab-website.sh deploy/website/website-ausliefern.sh \
  deploy/website/website-lib.sh deploy/website/website-zurueck.sh deploy/website/centric-dienstplanung.de.caddy \
  deploy/vorab/sudoers.vorlage deploy/vorab/VORAB-FREIGABEN.vorlage.md > deploy/vorab/MANIFEST.sha256
```
