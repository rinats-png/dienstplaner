# REL-2 — Workflow-Patch `deploy.yml` (Bau nur aus `main`, Job `release-gate`)

**Status:** vorbereitet, **nicht** übernommen. Claude ändert keine Datei unter `.github/workflows/` (kein `workflow`-Scope,
Betreiberentscheidung N-1). **Der Betreiber übernimmt den Patch** als eigenen PR gegen `integration/release-v4`. Er wirkt erst, wenn er
mit einem Release-Schnitt nach `main` kommt (`workflow_dispatch` nimmt die Workflow-Datei des Refs `main`). R1 (`v4-r1`) ist nicht
betroffen: Der Patch liegt nicht im R1-Kandidaten und ändert keinen Zweig `release/*`.

Grundlage: [RELEASE-PROZESS.md](../../RELEASE-PROZESS.md) Anhang A (A.1, A.2, A.4, A.5) und der Release-Manager-Plan vom 2026-11-30
(Modell B, Abschnitt 2.1 a). Anhang A.3 (Smoke von außen im Workflow) und der optionale „eine Umgebungsfreigabe für Trocken- und
Echtlauf“ sind **nicht** enthalten (eigene Entscheidung E-3, nicht Voraussetzung für R2).

| Datei | Inhalt |
|---|---|
| `deploy.patch` | Unified Diff (`git diff`-Format) gegen `.github/workflows/deploy.yml` der Integration, anwendbar mit `git apply` |
| `deploy.gepatcht.yml.txt` | dieselbe Datei nach dem Patch, vollständig (für den Web-Editor; Endung `.txt`, damit nichts sie als Workflow liest) |
| [TESTPLAN.md](TESTPLAN.md) | Läufe nach der Übernahme (Wirkungstests T-2, T-3 und ein Normallauf), was Claude lesend prüft |
| [RUECKBAU.md](RUECKBAU.md) | Rückbau vor und nach der Übernahme |

Die CI prüft den Patch bei jedem Lauf (`pruefungen/workflow-patch-rel2.test.js`, über `npm run pruefung:staging-o2`): Er muss auf die
aktuelle `deploy.yml` passen, genau die Vollfassung ergeben, nur die vier vorgesehenen Zeilen entfernen und die Regeln unten erfüllen.
Die Shell-Schritte des Gates laufen im Test wirklich (Formatprüfung, Abgleich mit der Freigabedatei). Nach der Übernahme prüft derselbe
Test die Workflow-Datei selbst (Datei = Vollfassung).

## Was der Patch ändert

| Stelle | Änderung | Anhang A |
|---|---|---|
| Kopfkommentar | REL-2 beschrieben | – |
| `on.workflow_dispatch.inputs` | neu `kandidat`, `basis`, `release_id` (Text, Vorgabe leer); alte Eingaben unverändert; weiter kein `push`, kein `schedule` | A.2, A.5 |
| Workflow | `concurrency: { group: auslieferung-${{ github.ref }}, cancel-in-progress: false }` | A.1 |
| Job `bild` | `if: inputs.bauen && github.ref == 'refs/heads/main'`; Tag `latest` entfernt; Push-Schritt `id: push`, `provenance: mode=max`, `sbom: true`; Ausgabe `digest`; neuer letzter Schritt schreibt Digest, Commit und Ref in die Job-Zusammenfassung (Digest über `env:`, Format geprüft) | A.4 |
| neuer Job `release-gate` | `needs: [pruefung, sicherheit]`, gleiche Bedingung wie `vps`; Rechte nur lesend (`contents`, `checks`, `pull-requests`, `packages`, `actions`, je Zeile mit Begründung); Eingaben nur über `env:`; `GH_TOKEN` nur im Schritt der Endprüfung, nicht auf Job-Ebene; Schritte: Format der Eingaben → Checkout (volle Geschichte, Token nicht gespeichert) → **Eingaben gleich der Freigabedatei in HEAD** (`digest`, `kandidatCommit`, `basisCommit`, `rueckweg.strategie` = `bei_fehler`) → GHCR lesend anmelden → Bildangaben per `docker buildx imagetools inspect` im Runner → `node werkzeug/release-pruefung.mjs …` (Endprüfung, Exit 0 Pflicht) → Ergebnis als Artefakt `release-pruefung` | A.2 |
| Job `vps` | `needs: [pruefung, sicherheit, release-gate]`; sonst unverändert (Umgebung `produktion`, nur `main`, Digest-Format, Forced Command) | A.2 |
| unverändert | Workflow-Rechte (`contents: read`), Jobs `pruefung`/`sicherheit`, Secrets, Variablen; Actions: neu in dieser Datei nur `actions/upload-artifact` mit demselben SHA wie in `pruefung.yml` und `staging-gate.yml`, alle mit SHA gepinnt | – |

**Abweichung von Anhang A.2 (begründet):** zusätzlich `actions: read` im Gate-Job. Das Werkzeug liest für E6/E7 den Staging-Lauf und sein
Artefakt über die API (`actions/runs/<id>`, `…/artifacts`); ohne dieses Leserecht wäre die Endprüfung im Runner immer NO-GO (fail-closed).
Es ist ein reines Leserecht des Lauf-Tokens. Außerdem meldet sich der Job lesend bei GHCR an (gleiche gepinnte Action wie in `bild`),
weil `imagetools inspect` ein privates Paket sonst nicht lesen kann.

## Was der Patch nicht ändert (und nicht ändern darf)

- keine Schreibrechte außer dem schon vorhandenen `packages: write` in `bild`; kein `id-token`, keine `attestations` (Attestierung ist R3-c);
- keine Bypass-Einträge, keine Rulesets, keine Secrets, keine Umgebungen; die Umgebung `produktion` bleibt die einzige und hängt nur an `vps`;
- keine Lockerung eines Gates: das Werkzeug läuft mit denselben Gates G1–G10 wie von Hand; `--offline`, `--jetzt`, `--fixture`,
  `|| true` und `continue-on-error` sind im Gate-Job ausgeschlossen (Test).

## Übernahme durch den Betreiber

Weg A (Web-Editor): Inhalt von `deploy.gepatcht.yml.txt` in `.github/workflows/deploy.yml` übernehmen, auf einem neuen Zweig von
`integration/release-v4`, PR gegen `integration/release-v4`. Weg B (lokal, mit Inhaber-Anmeldung):

```
git switch -c betreiber/rel-2 origin/integration/release-v4
git apply --check docs/acc45/workflow-patches/rel-2/deploy.patch
git apply docs/acc45/workflow-patches/rel-2/deploy.patch
git add .github/workflows/deploy.yml && git commit -m "REL-2: deploy.yml Bau nur aus main, Job release-gate"
```

Im PR darf nur `.github/workflows/deploy.yml` stehen; die CI (`npm run pruefung:staging-o2`) prüft danach Datei = Vollfassung.
Vorher: unabhängiges Sicherheitsreview (Plan S-1). **Nach der Übernahme (Folge-PR Claude):** Test auf die Workflow-Datei umstellen und
Patch/Vollfassung entfernen (wie GATE-EW3/RST-5), siehe [RUECKBAU.md](RUECKBAU.md).

## Grenzen (offen benannt)

- Die Freigabedatei wird weiterhin über CODEOWNERS und das `main`-Ruleset gebunden. Dass der Code-Owner sie freigegeben hat, prüft das
  Werkzeug heute nur für den Erstwechsel (E14/WH8). Die Verschärfung von G10 für jedes Release ist eine Gate-Änderung (Plan 2.1 b,
  Betreiberentscheidung E-8 offen) und **nicht** Teil dieses Patches.
- Die Server-Freigabeliste bleibt eine Handkopie des Betreibers (R3-b); der Patch ersetzt sie nicht.
- Trocken- und Echtlauf brauchen je eine Umgebungsfreigabe (E-3).
