# Direkt-Deployment 2026-12-02 (Betreiberanweisung, außerhalb der GitHub-Release-Pipeline)

Quelle: integrierter Stand `053e668a7e39b1098dd6288e0037f43930ee992a` (`integration/release-v4`, öffentlich, Archiv per codeload).
Keine Umgehung technischer Zugriffskontrollen: nichts nach `main`, kein Ruleset angefasst. Alles läuft auf dem VPS als `admin` in
`/opt/apps/centric-dienstplanung`. Rückweg: Abschnitt R. Geprüft in der Cloud: Website-Bau (26 Dateien, nur Python-Standardbibliothek) und Bauanfang des
App-Bildes (Vite-Stufe ok); der vollständige Bau scheiterte in der Cloud nur am Netz (Proxy: `apk upgrade`, npm-Timeouts), er läuft in der CI und auf dem VPS.

## 0 Variablen (nur lesend)
```bash
cd /opt/apps/centric-dienstplanung
export C=053e668a7e39b1098dd6288e0037f43930ee992a T=053e668 ST=$(date -u +%Y%m%dT%H%M%SZ)
echo "export C=$C T=$T ST=$ST" > ~/deploy-vars.sh; echo "T=$T ST=$ST"
docker inspect centric-dp-web --format 'ALT-IMAGE: {{.Image}} | {{.Config.Image}}'
docker compose ps; df -h . | tail -1; free -m | sed -n 2p
curl -s -o /dev/null -w 'app %{http_code}\n' https://app.centric-dienstplanung.de/gesund
curl -s -o /dev/null -w 'web %{http_code}\n' https://centric-dienstplanung.de/
```

## 1 Bauen (ändert Produktion nicht)
```bash
mkdir -p ~/build-$ST && cd ~/build-$ST
curl -fsSL "https://codeload.github.com/rinats-png/dienstplaner/tar.gz/$C" | tar -xz --strip-components=1
test -f Dockerfile && test -f server.mjs && echo "Quelle ok"
docker build --build-arg VITE_ANWENDUNG_URL=https://app.centric-dienstplanung.de \
  --build-arg VITE_KONTAKT_MAIL=info@centric-dienstplanung.de -t centric-dp:$T . 2>&1 | tail -25
docker image inspect centric-dp:$T --format '{{.Id}} {{.Size}}'
```
Bei npm-Fehler „Exit handler never called“: Befehl einmal wiederholen.

## 2 Sicherheitsscan des Bildes (ändert Produktion nicht)
```bash
docker save centric-dp:$T -o ~/img-$T.tar
docker run --rm -v ~/img-$T.tar:/img.tar:ro aquasec/trivy:latest image --input /img.tar \
  --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1; echo "trivy exit=$?"
```
Exit 0 = weiter. Exit 1 = Ausgabe an mich, nicht ausliefern.

## 3 Migrationsprobe auf einer Kopie der echten Daten (isoliert, ohne Netz; ändert Produktion nicht)
```bash
cd /opt/apps/centric-dienstplanung
cp -a data ~/mig-$ST-data && cp -a zustand ~/mig-$ST-zustand
sed -E "s/^([A-Za-z_][A-Za-z0-9_]*)=[\"'](.*)[\"']\$/\1=\2/" .env > ~/mig-$ST.env && chmod 600 ~/mig-$ST.env
docker run -d --name centric-mig --network none --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true --user 1000:1000 --memory 1g --env-file ~/mig-$ST.env \
  -e NODE_ENV=production -e PORT=3000 -e CENTRIC_DATEN=/data -e CENTRIC_ABLAGE=dateien -e CENTRIC_ZUSTAND=/zustand \
  -v ~/mig-$ST-data:/data -v ~/mig-$ST-zustand:/zustand centric-dp:$T
sleep 30
docker inspect centric-mig --format 'status={{.State.Status}} restart={{.RestartCount}}'
docker exec centric-mig node -e "fetch('http://127.0.0.1:3000/gesund').then(async r=>console.log(r.status, await r.text()))"
docker logs centric-mig 2>&1 | tail -40
diff -rq data ~/mig-$ST-data | head -20
```
Erwartet: `status=running restart=0`, Gesundheitsantwort 200, keine Fehlerzeilen. Die `diff`-Zeilen zeigen, was die Migration an der Kopie ändert.
Aufräumen: `docker rm -f centric-mig; shred -u ~/mig-$ST.env; rm -rf ~/mig-$ST-data ~/mig-$ST-zustand`.
Nicht „running/200“ oder Fehler im Log: Ausgabe an mich, nicht umstellen.

## 4 Sicherung und Rückweg-Anker (vor der Umstellung)
```bash
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
cd /opt/apps/centric-dienstplanung
cp -a data data.vor-$ST; cp -a zustand zustand.vor-$ST; cp -p .env .env.vor-$ST; cp -p compose.yml compose.yml.vor-$ST
du -sh data.vor-$ST; ls -d *.vor-$ST
```

## 5 Umstellen (Produktion, kurze Unterbrechung beim Neustart)
```bash
cd /opt/apps/centric-dienstplanung
cat > compose.lokal.yml <<EOF
services:
  centric-dp-web:
    image: centric-dp:$T
    pull_policy: never
EOF
docker compose -f compose.yml -f compose.lokal.yml config | grep -E '^\s+image:'
docker compose -f compose.yml -f compose.lokal.yml up -d --pull never centric-dp-web
for i in $(seq 1 24); do s=$(docker inspect centric-dp-web --format '{{.State.Health.Status}}'); echo "$i $s"; [ "$s" = healthy ] && break; sleep 5; done
docker logs --tail 30 centric-dp-web
curl -s https://app.centric-dienstplanung.de/gesund; echo
```
Erwartet: `healthy`, Antwort 200. Sonst sofort Abschnitt R.

## R Rückweg (ändert zurück, löscht nichts)
```bash
cd /opt/apps/centric-dienstplanung
docker compose stop centric-dp-web
mv data data.fehl-$ST && cp -a data.vor-$ST data     # nur nötig, wenn die neue Version Daten verändert hat
docker compose -f compose.yml up -d --pull never centric-dp-web      # ohne compose.lokal.yml = altes Bild 274bfa0 per Digest
```
`zustand/` wird nie zurückgespielt (Schlüsselepoche, siehe `compose.yml`). Notbremse: `./abschalten.sh`.

## 6 Website (zweiter, getrennter Schritt; Skript sichert selbst und rollt bei Fehler zurück)
```bash
cd ~/build-$ST/website && CENTRIC_OUT=~/web-dist-$ST python3 build.py | tail -3
cd ~/build-$ST/deploy/website
sudo -E ./website-vorpruefung.sh          # nur lesend; nur ABWEICHUNG-Zeilen melden
sudo -E ./website-ausliefern.sh ~/web-dist-$ST
curl -s -o /dev/null -w 'web %{http_code}\n' https://centric-dienstplanung.de/
```
Rückweg Website: `sudo -E ./website-zurueck.sh <Stempel aus der Ausgabe>`.
