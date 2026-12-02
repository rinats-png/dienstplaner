# Direkt-Deployment (Betreiberanweisung 2026-12-02, außerhalb der GitHub-Release-Pipeline) — Fassung 3

Ausgangslage (vom Betreiber gemeldet): Produktion läuft als lokal gebautes Bild `centric-dp:053e668` über die vorhandene `compose.override.yml`
(Compose lädt sie automatisch; es gibt nur diese eine dauerhafte Konfiguration, keine zweite Datei). Sicherungskonfiguration: `~/.config/centric-sicherung/env`.
Alles als `admin` in `/opt/apps/centric-dienstplanung`. Quelle: Commit `C` von `ccr-9d49e38c-tpomun` (Archiv per codeload). Nichts geht nach `main`.

## 0 Variablen und Ist-Stand (nur lesen)
```bash
cd /opt/apps/centric-dienstplanung
export C=<VOLLER-COMMIT> ST=$(date -u +%Y%m%dT%H%M%SZ); export T=${C:0:7}
echo "export C=$C T=$T ST=$ST" > ~/deploy-vars.sh
cat compose.override.yml; docker inspect centric-dp-web --format 'ALT: {{.Config.Image}} {{.Image}}'
docker images centric-dp --format '{{.Repository}}:{{.Tag}} {{.ID}}'      # centric-dp:053e668 muss vorhanden bleiben (Rückweg)
cp -p compose.override.yml compose.override.yml.vor-$ST; cp -p .env .env.vor-$ST; cp -p ~/.config/centric-sicherung/env ~/.config/centric-sicherung/env.vor-$ST
```

## 1 Bauen und 2 Scannen (ändert Produktion nicht)
```bash
mkdir -p ~/build-$ST && cd ~/build-$ST
curl -fsSL "https://codeload.github.com/rinats-png/dienstplaner/tar.gz/$C" | tar -xz --strip-components=1
docker build --build-arg VITE_ANWENDUNG_URL=https://app.centric-dienstplanung.de \
  --build-arg VITE_KONTAKT_MAIL=info@centric-dienstplanung.de -t centric-dp:$T . 2>&1 | tail -25
docker save centric-dp:$T -o ~/img-$T.tar
docker run --rm -v ~/img-$T.tar:/img.tar:ro aquasec/trivy:latest image --input /img.tar --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1; echo "trivy exit=$?"
```
(npm „Exit handler never called“: Bau wiederholen. Trivy Exit 1: Ausgabe an mich, nicht umstellen.)

## 3 Neue Schalter in die `.env` (VOR dem Probestart, damit die Probe mit denselben Schaltern läuft wie Produktion)
```bash
cd /opt/apps/centric-dienstplanung
for kv in CENTRIC_DEMO=true CENTRIC_SELBSTSTART=true CENTRIC_PUBLIC_REGISTRATION=true CENTRIC_TEILSPEICHERUNG=true \
  CENTRIC_ABSCHLUSS_SEGMENTWEISE=true CENTRIC_ABSCHLUSS_OHNE_SPERRE=true CENTRIC_IMPORT_AKTIV=true CENTRIC_HILFE_ASSISTENT=an \
  CENTRIC_SCHICHTMODELL_PFLEGE=true CENTRIC_SCHICHTMODELL_WIRKUNG=true CENTRIC_KONTOWIEDERHERSTELLUNG=1; do
  k=${kv%%=*}; if grep -q "^$k=" .env; then sed -i "s|^$k=.*|$kv|" .env; else echo "$kv" >> .env; fi; done
```
Bewusst nicht gesetzt: `CENTRIC_DATENSCHUTZLAUF` (an löscht Personendaten), `CENTRIC_KI_BR_PAUSE` (rechtlich nicht freigegeben), `CENTRIC_KETTE_AUS`, `CENTRIC_ERSTLEITUNG_STRENG`.
Rückweg dieser Änderung: `cp -p .env.vor-$ST .env`.

## 4 Probestart auf einer Kopie der echten Daten, mit den neuen Schaltern (isoliert, ohne Netz)
```bash
cd /opt/apps/centric-dienstplanung
cp -a data ~/mig-$ST-data && cp -a zustand ~/mig-$ST-zustand
sed -E "s/^([A-Za-z_][A-Za-z0-9_]*)=[\"'](.*)[\"']\$/\1=\2/" .env > ~/mig-$ST.env && chmod 600 ~/mig-$ST.env   # enthält die neuen Schalter aus Schritt 3
docker run -d --name centric-mig --network none --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --user 1000:1000 --memory 1g --env-file ~/mig-$ST.env -e NODE_ENV=production -e PORT=3000 -e CENTRIC_DATEN=/data \
  -e CENTRIC_ABLAGE=dateien -e CENTRIC_ZUSTAND=/zustand -v ~/mig-$ST-data:/data -v ~/mig-$ST-zustand:/zustand centric-dp:$T
sleep 30
docker inspect centric-mig --format 'status={{.State.Status}} restart={{.RestartCount}}'
docker exec centric-mig node -e "fetch('http://127.0.0.1:3000/gesund').then(async r=>console.log(r.status, await r.text()))"
docker logs centric-mig 2>&1 | tail -40
docker rm -f centric-mig; shred -u ~/mig-$ST.env; rm -rf ~/mig-$ST-data ~/mig-$ST-zustand
```
Erwartet `status=running restart=0`, 200, keine Fehlerzeilen. Sonst Ausgabe an mich und `cp -p .env.vor-$ST .env`.

## 5 Konsistente Sicherung bei angehaltener Anwendung, Rückweg-Anker, Umstellung
```bash
cd /opt/apps/centric-dienstplanung
docker compose stop centric-dp-web                                   # ab hier schreibt niemand mehr
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json    # ergebnis: ok
cp -a data data.vor-$ST; cp -a zustand zustand.vor-$ST; du -sh data.vor-$ST
sed -i "s|image: centric-dp:.*|image: centric-dp:$T|" compose.override.yml
docker compose config | grep -E '^\s+image:'                       # muss centric-dp:<T> zeigen
docker compose up -d --pull never centric-dp-web
for i in $(seq 1 24); do s=$(docker inspect centric-dp-web --format '{{.State.Health.Status}}'); echo "$i $s"; [ "$s" = healthy ] && break; sleep 5; done
docker logs --tail 30 centric-dp-web; curl -s https://app.centric-dienstplanung.de/gesund; echo
```
Sicherung an das laufende Bild anpassen (das Skript verlangt `…@sha256:<64 hex>`; die lokale Bild-ID passt):
```bash
IMG=$(docker inspect centric-dp-web --format '{{.Image}}'); echo "$IMG"
sed -i "s|^CENTRIC_PROD_IMAGE=.*|CENTRIC_PROD_IMAGE=$IMG|" ~/.config/centric-sicherung/env
grep '^CENTRIC_PROD_IMAGE=' ~/.config/centric-sicherung/env
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
~/centric-sicherung/wiederherstellung-probe.sh && cat ~/sicherung/probe-status.json
```

## R Rückweg auf die vorher produktive Version 053e668 (löscht nichts)
```bash
cd /opt/apps/centric-dienstplanung && . ~/deploy-vars.sh
docker compose stop centric-dp-web
cp -p compose.override.yml.vor-$ST compose.override.yml            # Bild centric-dp:053e668
cp -p .env.vor-$ST .env
mv data data.fehl-$ST && cp -a data.vor-$ST data
docker compose up -d --pull never centric-dp-web
docker inspect centric-dp-web --format '{{.Config.Image}}'          # = centric-dp:053e668
sed -i "s|^CENTRIC_PROD_IMAGE=.*|CENTRIC_PROD_IMAGE=$(docker inspect centric-dp-web --format '{{.Image}}')|" ~/.config/centric-sicherung/env
```
`zustand/` wird nie zurückgespielt (Schlüsselepoche). Notbremse: `./abschalten.sh`.

## 6 Offengelegte Betreiber-Zugangsdaten erneuern (Reihenfolge; alles mit `read -rs`, nichts im Verlauf)
1. **Verwalterschlüssel:** neuen benannten Schlüssel ausstellen, mit dem neuen den alten sperren (der eigene lässt sich nicht sperren). Jeder Aufruf braucht einen frischen Code aus der App.
```bash
read -rs -p 'ALTER Verwalterschlüssel: ' K; echo; read -rp 'Code aus der App: ' Z
curl -sS -X POST https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K" -H "x-centric-zweifaktor: $Z" \
  -H 'content-type: application/json' -d '{"neuerName":"Betreiber 2026-12","tage":365}'     # neuer Schlüssel erscheint genau einmal
unset K Z
read -rs -p 'NEUER Verwalterschlüssel: ' K2; echo; read -rp 'neuer Code: ' Z2
curl -sS https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K2" -H "x-centric-zweifaktor: $Z2"     # Liste: Kennung des alten
read -rp 'Kennung des alten: ' KENN; read -rp 'frischer Code: ' Z3
curl -sS -X DELETE https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K2" -H "x-centric-zweifaktor: $Z3" \
  -H 'content-type: application/json' -d "{\"kennung\":\"$KENN\"}"; unset K2 Z2 Z3 KENN
```
2. **Ursprungsschlüssel `CENTRIC_ADMIN`:** nach dem neuen Verwalterkonto aus der `.env` entfernen (`sed -i '/^CENTRIC_ADMIN=/d' .env`), Container neu erzeugen (`docker compose up -d --pull never centric-dp-web`); `GET /einrichten/umgebung` meldet es sonst als Warnung.
3. **Zweiter Faktor des Betreibers (offen gelegtes Geheimnis):** offline zurücksetzen und neu einrichten (Server anhalten, Werkzeug `betreiber-2fa-zuruecksetzen` aus dem Bild, dann an der Anmeldemaske „Zweiten Faktor einrichten oder verwalten“):
```bash
cd /opt/apps/centric-dienstplanung && . ~/deploy-vars.sh
sed -E "s/^([A-Za-z_][A-Za-z0-9_]*)=[\"'](.*)[\"']\$/\1=\2/" .env > ~/zf.env && chmod 600 ~/zf.env
docker compose stop centric-dp-web; read -rs -p 'Betreibercode: ' BC; echo
printf '%s\n' "$BC" | docker run --rm -i --network none --read-only --cap-drop ALL --user 1000:1000 --env-file ~/zf.env \
  -e CENTRIC_DATEN=/data -e CENTRIC_ZUSTAND=/zustand -v "$PWD/data:/data" -v "$PWD/zustand:/zustand" \
  -v ~/build-$ST/werkzeug:/app/werkzeug2:ro --entrypoint node centric-dp:$T /app/werkzeug2/betreiber-2fa-zuruecksetzen.mjs --ja
unset BC; shred -u ~/zf.env; docker compose up -d --pull never centric-dp-web
```
4. **Betreibercode selbst:** Ausstellen und Sperren geschieht über `/einrichten` bzw. die Betreiberkonsole (Zugänge). Der genaue Weg für einen NEUEN Betreibercode ist noch nicht live geprüft; er wird im Live-Test der Konsole belegt, bevor der alte Code gesperrt wird (nie zuerst sperren).

## 7 Mailweg und Betriebsbereitschaft (Registrierung, Passwort, Kontowiederherstellung)
Registrierung und Wiederherstellung gelten erst als betriebsbereit, wenn der Mailweg funktioniert (SMTP konfiguriert oder `RESEND_API_KEY` mit eigener Absenderadresse, nicht Sandbox). Der Umgebungsbericht sagt es ohne Werte:
```bash
read -rs -p 'Verwalterschlüssel: ' K; echo; read -rp 'Code aus der App: ' Z
curl -sS https://app.centric-dienstplanung.de/einrichten/umgebung -H "authorization: Bearer $K" -H "x-centric-zweifaktor: $Z" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(json.dumps(d.get("betriebsbereit"),indent=1)); print(d.get("warnungen"))'; unset K Z
```
`mailweg: false` ⇒ Registrierung und Kontowiederherstellung sind eingeschaltet, aber NICHT betriebsbereit (Warnung im Bericht); erst Mailzugang (Werte nie in Chat/Repo) in die `.env`, Container neu erzeugen, Bericht erneut prüfen. Push braucht `VAPID_PUBLIC`/`VAPID_PRIVATE`.

## 8 Website (getrennt; das Skript sichert und rollt bei Fehler selbst zurück)
```bash
cd ~/build-$ST/website && CENTRIC_OUT=~/web-dist-$ST python3 build.py | tail -3
cd ~/build-$ST/deploy/website && sudo -E ./website-vorpruefung.sh && sudo -E ./website-ausliefern.sh ~/web-dist-$ST
curl -s -o /dev/null -w 'web %{http_code}\n' https://centric-dienstplanung.de/
```
