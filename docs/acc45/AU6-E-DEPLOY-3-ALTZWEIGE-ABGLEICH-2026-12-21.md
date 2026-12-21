# Abgleich: `WP:E-DEPLOY-3`, `WP:GATE-RUECKHALT-AU6` und `INV139:e-altzweige`

Stand: `2026-12-21` · Prüfbasis: `8352487b0` (Branch `ag/w11-wr-doc-rest`) · Reine Review-/Prüf-/Dokumentationsarbeit (kein Produktcode, keine Branch-Löschung, keine Änderung an `docs/acc45/work-packages.json`, `docs/CENTRIC-STAND.md`, `docs/CENTRIC-FUNKTIONEN.md` oder `docs/acc45/RELEASE-*.json`).

---

## 1. `WP:E-DEPLOY-3` — KEY-1 B (keine Hardware-Sicherheitsschlüssel)

**Befund:** `erledigt` (Doku-/Entscheidungsstand belegt; Titel/Status in `docs/acc45/work-packages.json:8634-8660` gehört nicht in dieses Paket und bleibt unverändert).

- **Betreiberentscheidung `KEY-1 B`:** Dokumentiert in [`work-packages.json`](work-packages.json#L8660) (Betreiberauftrag 11.12.2026, UMFANG-2, lokal vertraulich abgelegt): **keine zusätzlichen Hardware-Sicherheitsschlüssel**; die frühere Empfehlung aus [`E-DEPLOY-3-SCHLUESSEL-2026-12-07.md`](E-DEPLOY-3-SCHLUESSEL-2026-12-07.md) (zwei YubiKey 5C NFC / Nitrokey 3C NFC, Entwurf) und die vorläufige Präferenz aus [`ENTSCHEIDUNG-BETREIBER-2026-12-07.md`](ENTSCHEIDUNG-BETREIBER-2026-12-07.md#L55-L56) sind dadurch überholt.
- **Exakter Status:** **keine Hardware-Key-Beschaffung nötig; Betrieb V2 aktiv.**
- **Einordnung `E-DEPLOY-1` / Betrieb V2 (ehrlicher Repository-Abgleich):**
  - **Repository-/Code-Seite (`E-DEPLOY-1` / `E-DEPLOY-1a`):** Die Nachhärtungen in `tor/`, `deploy/autonom/` und `deploy/freigabe-lib.sh` sind auf Basis `8352487b0` umgesetzt ([`E-DEPLOY-1a-STAND-2026-12-08.md`](E-DEPLOY-1a-STAND-2026-12-08.md#L171-L177)).
  - **Betrieb V2:** Auf dem Entwicklungsrechner ist seit 18.12.2026 die Betrieb-V2-Härtung (`v2-20261218T211515Z` unter `/usr/local/libexec/centric-betrieb/aktuell`) aktiv ([`E-DEPLOY-1a-STAND-2026-12-08.md`](E-DEPLOY-1a-STAND-2026-12-08.md#L158-L169)).
  - **Abgrenzung (nicht vorgetäuscht):** Eine serverseitige VPS-Installation von `tor/` (H0–H7, H6-Entzug alter `admin`-Zugänge, echte Docker-Erprobung auf Wegwerf-Runner und unabhängiges Review vor Erstausführung) ist laut [`E-DEPLOY-1a-STAND-2026-12-08.md`](E-DEPLOY-1a-STAND-2026-12-08.md#L3) und [`#L179-L182`](E-DEPLOY-1a-STAND-2026-12-08.md#L179-L182) im Repository nicht abgeschlossen; `work-packages.json` führt `E-DEPLOY-1` weiterhin als `IN_PROGRESS`. Die Umwidmung auf softwarebasierte Signier-/Freigabeverfahren bleibt als dokumentiertes Restrisiko bestehen ([`E-DEPLOY-1a-STAND-2026-12-08.md`](E-DEPLOY-1a-STAND-2026-12-08.md#L182)).

---

## 2. `WP:GATE-RUECKHALT-AU6` — Feld `erstwechselAusnahme` und Rückhalt-Lücke AU-6

**Befund:** `erledigt` (technisch in Gate-Logik und Tests geschlossen; kein offener Codebefund auf `8352487b0`; SSOT-Eintrag [`work-packages.json`](work-packages.json#L7928-L7950) wurde hier nicht verändert).

### 2.1 Bestand von `erstwechselAusnahme` (`git grep -n erstwechselAusnahme`)

- **`server/` und `src/` und `website/`:** **0 Treffer.** Das Feld existiert ausschließlich im Release-Gate-Werkzeug, seinen Tests und der Release-Doku/Vorlage.
- **`docs/acc45/releases/`:** **existiert auf `8352487b0` nicht** — es gibt keine reale `v4-r1.freigabe.json`. Vorhanden ist nur die Entwurfsvorlage [`vorlagen/v4-r1.freigabe.ENTWURF.json`](vorlagen/v4-r1.freigabe.ENTWURF.json#L44-L80) (mit `erstwechselAusnahme.widerrufbuchProbe`, alle Lauf-/Digest-/Quittungsfelder `null`).
- **Doku-Erwähnungen (unverändert, nur Referenz):** `docs/acc45/BETREIBERAUFGABEN.md:296,369,501`, `docs/acc45/ENTSCHEIDUNGSVORLAGE-K4-GATE-FELDER-A8.md:20`, `docs/acc45/RELEASE-PROZESS.md:175,315`, `docs/acc45/RST-5-nachweis.md:140,227`, `docs/acc45/RUNBOOK-ERSTWECHSEL-V4R1.md:5,103,109`, `docs/acc45/STATUS.md:236`, `docs/acc45/work-packages.json:7564,7929,7950`.
- **Gate-Werkzeug:** [`werkzeug/release-pruefung.mjs`](../../werkzeug/release-pruefung.mjs) (`konfig.erstwechselAusnahme`, Schema-/E1–E15-/WH1-/Nachhol-/Rückhalt-Prüfung; Zeilen 42, 268, 1071–1077, 1138, 1168–1201, 1271–1273, 1467–1496, 1643–1649, 2017, 2330–2394, 2432, 2460, 2471, 2537–2569, 2649).

### 2.2 Beleg, dass die Rückhalt-Lücke `AU-6` bereits geschlossen ist

Die Akzeptanz aus [`work-packages.json`](work-packages.json#L7950) („Folge-Release-Rückhalt prüft die Geschichte von `v4-r1.freigabe.json`; entferntes `erstwechselAusnahme` führt zu NO-GO; Test mit Entfernen des Feldes“) ist in `8352487b0` vollständig umgesetzt:

1. [`werkzeug/release-pruefung.mjs:2517-2545`](../../werkzeug/release-pruefung.mjs#L2517-L2545) (`ausnahmeSpur`): prüft `HEAD` und die vollständige Git-Historie (`--full-history --no-renames`) auf `nachhol/` sowie `abbruch-*.json` **und** liest über `fassungenLesen()` jede frühere Fassung von `<releaseId>.freigabe.json` auf `f.erstwechselAusnahme !== undefined`. Gekürzte Geschichte oder unlesbare Fassungen liefern `unklar: true` (fail-closed).
2. [`werkzeug/release-pruefung.mjs:2563-2580`](../../werkzeug/release-pruefung.mjs#L2563-L2580) (`rueckhaltSammeln`, Zeilen 2569–2575): ruft bei fehlender `erstwechselAusnahme` in `HEAD` `ausnahmeSpur()` auf und erzeugt bei `"spur"` **und** `"unklar"` einen NO-GO-Befund (`ohne Ausnahme, aber Spuren einer Nutzung` / `ohne Ausnahme; Spuren nicht prüfbar`).
3. Tests in [`pruefungen/release-pruefung.test.js:3814-3840`](../../pruefungen/release-pruefung.test.js#L3814-L3840):
   - Offline-Szenario (`AU-6`, Z. 3814–3830): entfernte Ausnahme mit Nachhol-Ablage, mit `fruehereAusnahme: true`, mit historischer gelöschter Abbruchdatei, Gegenprobe ohne Spur und unermittelbarer Geschichte (`NO-GO`).
   - Online-Git-Repo-Szenario (`AU-6 online`, Z. 3831–3840): echtes temporäres Git-Repository mit Commit „Freigabe mit Ausnahme“ → Commit „Ausnahme entfernt“ → `v4-r2` ⇒ `G6` meldet `v4-r1.freigabe.json ... Spuren` (NO-GO).

Ergebnis der erneuten Testausführung auf `8352487b0`: siehe Abschnitt 4.

---

## 3. `INV139:e-altzweige` — Nur lesende Branch-Übersicht gegen `8352487b0`

**Befund:** `erledigt` (lesende Inventur abgeschlossen; **keine** Branches gelöscht, keine Refs verändert). Ergänzt die ältere Momentaufnahme aus [`WP-34-KONSOLIDIERUNG.md`](WP-34-KONSOLIDIERUNG.md) (Basis `ec47db332`).

### 3.1 Gesamtzahlen (Stand `2026-12-21`, Referenz `8352487b0`)

| Bereich | Gesamt | In `8352487b0` gemergt (`is-ancestor`) | Nicht als Vorfahr in `8352487b0` |
|---|---:|---:|---:|
| Remote (`refs/remotes/origin/*`, ohne symbolisches `origin`) | **97** | **44** | **53** |
| Lokal (`refs/heads/*`, inkl. paralleler Worktrees) | **587** | **347** | **240** |

### 3.2 Gezielt angefragte Altzweige

| Branch / Gruppe | Typ | Stand (SHA, Datum) | Vorfahr von `8352487b0`? | Nicht-Merge-Commits / `git cherry` | Einordnung |
|---|---|---|---|---|---|
| `origin/koordination/lease` | Remote | `30d79ec1d`, 2026-11-26 | nein (`+541`) | 541 / `+541 -0` | Inaktiver V1-Lease-Branch (Epoche 27, [`README.md`](../archiv/prozess-v1/README.md#L13)); nicht zum Mergen bestimmt |
| `origin/marketing/material` | Remote | `dee8db910`, 2026-10-09 | nein (`+54`) | 54 / `+29 -25` | Eigenständiges Marketing-Material (Videos/Kontaktbogen) |
| `deploy/hauptwebsite-docker` | — | *kein Ref vorhanden* | — | — | Existiert weder lokal noch remote noch als Tag; nur historische Erwähnungen (`ENTSCHEIDUNGSLISTE.md:391`, `WEBSITE-W3b-nachweis.md:12`, `pruefungen/website-kopfzeilen.test.js:194`) |
| `origin/website/dist` | Remote | `96373e762`, 2026-12-08 | nein (`+4`) | 4 / `+4 -0` | Statische Website-Release-Archive (`.tgz`) |
| `origin/acc45/website-dist-bauen-v4` | Remote | `234535abd`, 2026-12-01 | nein (`+1`) | 1 / `+1 -0` | Doku-Commit zu `deploy/website/dist-bauen.md` |
| `origin/sammel/buendel-0912b` | Remote | `81057af8c`, 2026-12-09 | nein (`+6`) | **0 / `+0 -0`** | Alle Nicht-Merge-Commits bereits in `8352487b0`; nur Bundle-Merge-Commits außen |
| `origin/sammel/buendel-1012` | Remote | `6f3880ea4`, 2026-12-10 | nein (`+2`) | **0 / `+0 -0`** | Wie oben |
| `origin/sammel/buendel-1012c` | Remote | `bf00ced13`, 2026-12-10 | nein (`+4`) | **0 / `+0 -0`** | Wie oben |
| `origin/sammel/buendel-1012e` | Remote | `c91bb3ccc`, 2026-12-10 | nein (`+7`) | **0 / `+0 -0`** | Wie oben |
| `origin/sammel/buendel-1012h` | Remote | `6fcd70084`, 2026-12-10 | nein (`+1`) | **0 / `+0 -0`** | Wie oben |
| `origin/sammel/buendel-1112f` | Remote | `52efaaac9`, 2026-12-11 | nein (`+2`) | **0 / `+0 -0`** | Wie oben |
| `origin/sammel/buendel-1112g` | Remote | `5abb313b7`, 2026-12-11 | nein (`+3`) | **0 / `+0 -0`** | Wie oben |
| `sammel/buendel-1012d` | nur lokal | `5b228bc12`, 2026-12-10 | nein (`+9`) | **0** | Wie oben (lokal zusätzlich vorhanden, nicht auf `origin`) |

### 3.3 Vollständige Gruppierung der übrigen 53 nicht-gemergten Remote-Branches

- **Aktive Wellen (2):** `origin/ag/pr773-wave8a` (`1cf308864`, 2026-12-21), `origin/ag/pr774-wave9` (`c6194389a`, 2026-12-21).
- **Dependabot (8):** `basisbild-cf862e797b`, `actions-0aa74d83ae`, `cross-spawn-7.1.2`, `entwicklung-67ca00b4c3`, `eslint-10.15.0`, `eslint/js-10.0.1`, `react-19.3.1`, `react-dom-19.3.1`.
- **Sammelbündel ohne eigene Nicht-Merge-Commits (7):** siehe Tabelle 3.2.
- **`ccr-a5d550e1-*` ohne eigene Nicht-Merge-Commits (4):** `ij0gur` (`e538f3908`), `nk9dlg` (`fdb7feeb0`), `nqdx0a` (`672ec8389`), `p6cd6c` (`de005b025`).
- **Vollständig patch-äquivalent (`cherry+=0`, 2):** `origin/w237/demo-bindung` (`586010386`, `-2`), `origin/wp-i4-vorgaben-verwaltung` (`a8e366bcb`, `-2`).
- **Teilweise patch-äquivalent (1):** `origin/release/rc-v4-r1c` (`cd8a8fe25`, `nonMerge=5`, `+2 -3`).
- **Sonderzweige aus Tabelle 3.2 (4):** `origin/koordination/lease`, `origin/marketing/material`, `origin/website/dist`, `origin/acc45/website-dist-bauen-v4`.
- **Übrige ältere Remote-Branches mit ungemergten Commits (`cherry+>0`, 25):**
  `acc45/bereinigung/inventar` (`+1`), `acc45/docs/wartungshandbuch-2026-11-22` (`+1`), `acc45/doku-trennung` (`+1`), `acc45/doku/entscheidungsregister` (`+1`), `acc45/modell-c-vorbereitung` (`+5`), `acc45/modul-g3-sollwerte` (`+1`), `acc45/modul-technische-freigabe` (`+5`), `acc45/opt-1-f-anmeldeweg` (`+1`), `acc45/release-manager-vorbereitung` (`+3`), `acc45/release/handy-zugang` (`+3`), `acc45/status/si-p9-integriert` (`+2`), `ccr-21ca89fe-sjftsr` (`+7`), `ccr-a5d550e1-aslxpz` (`+1`), `ccr-a5d550e1-zekxrp` (`+1`), `ci/browser-abnahme-shard` (`+5`), `crystal16/phase-e` (`+24`), `design/v4-glass-logo` (`+2`), `docs/cm-maintenance-framework-20261122` (`+2`), `docs/codeowners-fuer-main` (`+1`), `docs/datenschutz-p0-entscheidungen` (`+3`), `docs/rc-2026-11-05` (`+4`), `fix/bestaetigungen-aufbewahrung` (`+1`), `intelligence/wp-i12c-kennzahlen` (`+1`), `k` (`+1`), `neues-logo` (`+1`).

Kontrolle: `44 (gemergt) + 2 + 8 + 7 + 4 + 2 + 1 + 4 + 25 = 97`.

### 3.4 Bereits in `8352487b0` gemergte Remote-Branches (44)

`acc45/steuerung-archiv`, `ag/batch-review-go-1220`, `ag/batch2-s24-1220`, `ag/ci-v3-phase1-2`, `ag/cr15-app-glas-marke`, `ag/cr15-website-marke-menu`, `ag/ext-abnahme-p0-p1-skills`, `ag/p0-qualitaet-abrechnung-gesamt`, `ag/p0-vertiefung-gesamt`, `ag/pr754-ci-w71-squash`, `ag/pr756-crystal15-ready`, `ag/pr764-tab-web21`, `ag/pr765-web21-fasttrack`, `ag/pr767-p2-complete`, `ag/pr767-wave1-bundle`, `ag/pr768-wave2-4-bundle`, `ag/pr769-infra`, `ag/pr772-wave7`, `ag/tablet-gesamt-v1`, `betrieb/kontakt-route`, `c15-polish-und-ci-zeitlimits`, `claude/regelwerk-registry-basis`, `crystal-1.5-app`, `integration/centric-complete`, `integration/release-v4`, `integration/server-gate`, `liefer/1218`, `liefer/folge`, `main`, `rel3/kandidat-1112`, `rel4/kandidat-1112`, `release/rc-2026-11-20`, `release/rc-2026-11-21`, `release/rc-2026-11-22`, `release/rc-v4-r1`, `release/rc-v4-r1b`, `release/rc-v4-r1d`, `release/rc-v4-r1e`, `release/rc-v4-r1f`, `release/rel-app-3`, `release/v4-0-schnitt-lohnexport-aus`, `security/basis-vor-d1`, `stabil/paket-1216`, `w62-w66-gesamt`.

---

## 4. Verifikation (Basis `8352487b0`, `2026-12-21`)

*Hinweis:* `centric-slot.sh` war in `PATH` nicht vorhanden; die Tests liefen direkt mit `npx vitest run` (über den temporären `node_modules`-Symlink, vor dem Commit entfernt).

| Prüfung | Ergebnis |
|---|---|
| `node werkzeug/verdrahtung-pruefen.mjs` | Exit `0` (`Verdrahtung ok: 1653 Prüfdateien geprüft.`) |
| `npx vitest run pruefungen/doku.test.js` (im Sammellauf mit `kontowiederherstellung-http` / `-missbrauch`) | **7/7 Tests grün** (Gesamtlauf 3/3 Dateien, 42/42 grün, 40,38 s) |
| `npx vitest run pruefungen/release-pruefung.test.js -t "AU-6"` (im gefilterten Sammellauf) | **beide `AU-6`-Tests grün** (`AU-6` offline 309 ms, `AU-6 online` 1262 ms; im Sammellauf 26/26 gefilterte Tests in `release-pruefung.test.js` grün, 299 durch Filter übersprungen) |
| Link-/Geheimnisprüfung für beide neuen Markdown-Dateien | 0 kaputte relative Links, 0 IPs (außer `127.0.0.1`), 0 `sha256:`-Digests, 0 Zugangscodes/Verwalterschlüssel/Private-Keys |
