# Betreiber-Aktionsliste für das Deployment (Stand 2026-12-02, Kandidat v4-r1f)

Kandidat: Release-ID `v4-r1`, Zweig `release/rc-v4-r1f`, Schnitt S = `429a69a140c176147940f85934a90ccdda5836a2`, Basis `274bfa0baca5681f383eea334aab69875f31d5c1`,
Entwurfs-PR https://github.com/rinats-png/dienstplaner/pull/739 (Baum(M) = Baum(S) nachgemessen, `main` ist Vorfahr). Die Reihenfolge folgt
`docs/acc45/BETREIBER-ANLEITUNG-ERSTRELEASE.md` (Abschnittsnummern in Klammern). **Image-Digest: noch keiner** (entsteht in Schritt 7).
Keine Zugangsdaten in dieser Datei. Nichts hier wurde ausgeführt.

Links: [Actions „Auslieferung“](https://github.com/rinats-png/dienstplaner/actions/workflows/deploy.yml) ·
[Environments](https://github.com/rinats-png/dienstplaner/settings/environments) ·
[Variablen](https://github.com/rinats-png/dienstplaner/settings/variables/actions) ·
[Rulesets](https://github.com/rinats-png/dienstplaner/rules) ·
[Staging-Gate](https://github.com/rinats-png/dienstplaner/actions/workflows/staging-gate.yml) ·
[PR #739](https://github.com/rinats-png/dienstplaner/pull/739)

## Jetzt ausführbar (parallel zur CI auf S, ~40 min)

**1. GitHub: Umgebung `produktion` (5.3)** – Smartphone/Browser. Settings → Environments → New environment `produktion` → Required reviewers: du;
Admin-Bypass **aus**; Deployment branches: Selected → `main`. Noch **keine** Variablen/Secrets (kommen in 4).

**2. VPS (Termius), lesend: Ist-Stand (14.0/4.2)** – ändert nichts:
```bash
cd /opt/apps/centric-dienstplanung && ls -la
docker compose ps
grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' .env | tr -d '=' | sort          # nur Namen
grep -E '^IMAGE_(DIGEST|TAG)=' .env | sed 's/=.*/=<gesetzt>/'
stat -c '%n %U:%G %u:%g %a' zustand data 2>&1
df -h /opt/apps/centric-dienstplanung | tail -1
tail -5 FREIGEGEBENE-IMAGES.md
```
Erwartung: läuft `274bfa0`, `.env` hat `IMAGE_DIGEST` (nicht `IMAGE_TAG`; sonst zuerst BEREITSTELLUNG §3.3), Platz für 2 × Daten. Ergebnis (nur Namen/Status, keine Werte) an mich.

**3. VPS: `.env` und `zustand/` (12.2)** – Kopie zuerst:
```bash
cp -p .env .env.vor-$(date -u +%Y%m%dT%H%M%SZ)
# Im Editor ergänzen: CENTRIC_VERTRAUTE_PROXYS=<feste Adresse von Caddy> (docs/CADDY-UND-XFF.md §7); CENTRIC_DATENSCHUTZLAUF bewusst setzen (nicht „an“ ohne Entscheidung)
install -d -m 700 -o 1000 -g 1000 zustand   # nur falls fehlt
```

**4. Forced-Command-Schlüssel und Secrets (12.3, 12.4)** – am Arbeitsrechner, Ordner **außerhalb** des Repos:
```bash
ssh-keygen -t ed25519 -N '' -C deploy@github-actions -f deploy_ed25519
# auf dem VPS in ~admin/.ssh/authorized_keys ANHÄNGEN (vorher Kopie, nur >>):
# command="/opt/apps/centric-dienstplanung/deploy.sh --ssh",restrict ssh-ed25519 AAAA… deploy@github-actions
ssh-keyscan -t ed25519 <host>      # Fingerabdruck mit dem bekannten ED25519-Wert vergleichen
```
GitHub → Environments → `produktion`: Variablen `DEPLOY_HOST`, `DEPLOY_USER`; Secrets `DEPLOY_SSH_KEY` (privater Schlüssel), `DEPLOY_KNOWN_HOSTS`.
Danach `rm deploy_ed25519`. Nie auf Repository-Ebene. Alten Schreib-Deploy-Key ersetzen/entfernen (5.1).

**5. GitHub: Runner-Staging-Gate aktivieren (für G5/E6/E7: Migrationsnachweis am Digest)** – Settings → Variables → `STAGING_GATE_AKTIV` = `true`.
Der Lauf selbst folgt in 9 (braucht den Digest).

**6. VPS: Sicherung außer Haus, Restore-Probe (6.2, 6.3)** – G6 braucht Sicherung ≤ 26 h und Restore-Probe ≤ 35 Tage. Einrichtung nach
`docs/BETRIEB-SICHERUNG.md` §2.1–2.9 (Object Storage/restic, **Kostenentscheidung B-7**), dann:
```bash
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
~/centric-sicherung/wiederherstellung-probe.sh && cat ~/sicherung/probe-status.json
```
Widerrufbuch-Probe (6.4): Ausnahme für den Erstwechsel (RELEASE-PROZESS §8) oder Probe K10 auf Kopie; schriftlich entscheiden. Probe K0–K11 auf einer Kopie (6.5): Entscheidung F-4/F-5 (OF-10).

**7. Autor-Problem für PRs nach `main` lösen (blockiert 8, 10, 11):** `CENTRIC-main-protection` verlangt 1 Freigabe (nicht vom Autor), Code-Owner, letzte Push-Freigabe, kein Bypass.
Ich bin `rinats-png` = dein Konto; meine PRs kannst du nicht selbst freigeben. Wähle eine Option:
- **a)** PR von `centric-dev-bot` stellen (Zweig `release/rc-v4-r1f` liegt vor), Freigabe durch dich. Gilt auch für Listen-PR und Freigabedatei-PR (je ein weiterer PR von dort).
- **b)** [Rulesets](https://github.com/rinats-png/dienstplaner/rules) → `CENTRIC-main-protection` → Bypass: Role Administrator, Modus *Pull request* — nur für das Release-Fenster, danach entfernen (`BETREIBER-BRANCHSCHUTZ.md` §Bypass).
- **c)** Token von `centric-dev-bot` über `request_credential` (nie im Chat).
Empfehlung a); b) ist schneller, lockert aber das Vier-Augen-Prinzip.

## Nach grüner CI auf S (ich melde es)

**8. Kandidat nach `main` (7.1/7.2):** PR #739 (bzw. gleichwertiger PR aus Option 7) „Ready for review“ → Merge **mit Kopf-Pin**:
```bash
gh pr merge <pr> --merge --match-head-commit 429a69a140c176147940f85934a90ccdda5836a2
git fetch && git rev-parse origin/main        # = Release-Commit M (<kandidat>), notieren
```
Danach bis Schritt 11 nichts weiter nach `main` mergen (der Bau nimmt den Kopf von `main`).

**9. Bild bauen (8.1)** – Actions → Auslieferung → Run workflow → Branch `main`, „Bild bauen“ an, „ausliefern“ aus (Gate prüft Rechte gegen den laufenden Container; Bau nur hier, **kein Neubau beim Deployment**):
```bash
gh workflow run deploy.yml --ref main -f bauen=true -f ausliefern=false
gh run list --workflow=deploy.yml --limit 1
```
Dann **Digest** bestimmen und das **exakt dieses Bild scannen** (der Scan in der CI baut separat; maßgeblich ist der Scan des Digests):
```bash
TOKEN=$(curl -s "https://ghcr.io/token?scope=repository:rinats-png/dienstplaner:pull" | jq -r .token)
curl -sI -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.v2+json' \
  https://ghcr.io/v2/rinats-png/dienstplaner/manifests/<M-volle-SHA> | grep -i docker-content-digest
docker buildx imagetools inspect ghcr.io/rinats-png/dienstplaner@<digest>        # Label revision = M, Provenienz
docker run --rm aquasec/trivy:latest image --severity HIGH,CRITICAL --ignore-unfixed ghcr.io/rinats-png/dienstplaner@<digest>   # Exit 0 erwartet
```
Ich erzeuge daraus `--bild-info` und rechne die Vorprüfung (G1–G9). Den Digest nenne ich dir sofort.

**10. Listen-PR (9.2)** (Autor-Option aus 7): `deploy/FREIGEGEBENE-IMAGES.md`: neuer Digest `aktiv`, `274bfa0` → `vorherig`, voller Digest von `0861adee…` gesperrt; Merge mit Kopf-Pin. Ich liefere die Prüfsummen der Betriebsdateien (zweiter Kanal).

**11. Staging-Nachweis am Digest (E6/E7):** Actions → [Staging-Gate](https://github.com/rinats-png/dienstplaner/actions/workflows/staging-gate.yml) → Run workflow mit dem Digest (Migrationsprobe am exakten Digest, Artefakt `staging-nachweis`).

**12. Nachweise + Freigabedatei (9.3, 6.6):** drei Statusdateien aus 6 unter `docs/acc45/releases/v4-r1/nachweise/` und `docs/acc45/releases/v4-r1.freigabe.json` aus meinem Entwurf (Digest, `rueckweg.strategie: r0`, `vorlagenHashes`, `migration.freigegeben`, G2 `reviewBestaetigt`, G8/G9 `akzeptiertePakete`/`akzeptierteBefunde` je mit Grund, sieben Einzelannahmen mit eigenem Grund, RELEASE-PROZESS §11). PR nach `main`, Kopf-Pin.

**13. VPS: Betriebsdateien des Listen-Commits (12.1)** mit den Prüfsummen aus 10 (Befehle in der Anleitung 12.1); `./deploy.sh <digest> --trocken` (12.3).

**14. Endprüfung (13)** – ich: `node werkzeug/release-pruefung.mjs … --nachweise docs/acc45/releases/v4-r1/nachweise` muss Exit 0 liefern.

**15. Auslieferung (14.1/14.2)** – erst Trockenlauf, dann echt; Freigabe in der Umgebung (Review deployments → Approve):
```bash
gh workflow run deploy.yml --ref main -f bauen=false -f ausliefern=true -f digest=<digest> -f bei_fehler=r0 -f trocken=true
gh workflow run deploy.yml --ref main -f bauen=false -f ausliefern=true -f digest=<digest> -f bei_fehler=r0 -f trocken=false   # T0 notieren
```
Ausgeliefert wird ausschließlich `<digest>`: `deploy.sh` zieht nur diesen Digest (kein Tag, kein Bau) und gleicht ihn mit `FREIGEGEBENE-IMAGES.md`, Label und Commit ab; der Workflow verwirft Tags (`sha256:<64 hex>` Pflicht).

**16. Smoke und Abnahme (15):** `CENTRIC_SMOKE_BASIS=https://<domain> node deploy/deploy-smoke.mjs`; danach ich: Serverstand, Erreichbarkeit, neues Design, Funktionen, Basissicherheit prüfen. Rückweg R0: `./abschalten.sh`.

## Offene Entscheidungen auf dem Weg
Option 7; Kosten Object Storage (6); F-4/F-5 (Staging/K0–K11), Widerrufbuch-Probe (6.4); G2/G8/G9-Annahmen (12); Zweiter Faktor des Betreibers bereithalten (F-11); Wartungsfenster. Erstwechsel-Fenster bis 2026-12-31 UTC.
