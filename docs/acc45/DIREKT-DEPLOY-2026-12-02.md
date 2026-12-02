
## 7 Aktivierung (Stand: Commit siehe `C` unten) — gilt zusätzlich zu 0–6
Variante: `C` = der in der Nachricht genannte Commit von `ccr-9d49e38c-tpomun`, `T` = die ersten 7 Zeichen. Abschnitte 0–5 laufen unverändert mit diesem `C`.

### 7a Schalter in der `.env` (nach Abschnitt 4, vor Abschnitt 5; die Neuerzeugung in 5 lädt sie)
```bash
cd /opt/apps/centric-dienstplanung
cp -p .env .env.vor-akt-$ST
for kv in CENTRIC_DEMO=true CENTRIC_SELBSTSTART=true CENTRIC_PUBLIC_REGISTRATION=true CENTRIC_TEILSPEICHERUNG=true \
  CENTRIC_ABSCHLUSS_SEGMENTWEISE=true CENTRIC_ABSCHLUSS_OHNE_SPERRE=true CENTRIC_IMPORT_AKTIV=true CENTRIC_HILFE_ASSISTENT=an \
  CENTRIC_SCHICHTMODELL_PFLEGE=true CENTRIC_SCHICHTMODELL_WIRKUNG=true CENTRIC_KONTOWIEDERHERSTELLUNG=1; do
  k=${kv%%=*}; if grep -q "^$k=" .env; then sed -i "s|^$k=.*|$kv|" .env; else echo "$kv" >> .env; fi; done
grep -E '^CENTRIC_(DEMO|SELBSTSTART|PUBLIC_REGISTRATION|TEILSPEICHERUNG|ABSCHLUSS_[A-Z_]+|IMPORT_AKTIV|HILFE_ASSISTENT|SCHICHTMODELL_[A-Z]+|KONTOWIEDERHERSTELLUNG)=' .env
grep -oE '^(RESEND_API_KEY|CENTRIC_SMTP_HOST|CENTRIC_ABSENDER|CENTRIC_MAIL_WEG|VAPID_PUBLIC|VAPID_PRIVATE)=' .env
```
Bewusst NICHT gesetzt: `CENTRIC_DATENSCHUTZLAUF` (an = löscht Personendaten; bleibt „vorschau“), `CENTRIC_KI_BR_PAUSE` (rechtlich nicht freigegeben), `CENTRIC_KETTE_AUS` (Notfall-Rückfall), `CENTRIC_ERSTLEITUNG_STRENG` (nur nach Bestandsanalyse).
Ohne Mailweg (RESEND/SMTP + Absender) senden Registrierung, Passwort und Kontowiederherstellung keine Mail; ohne VAPID keine Push-Mitteilungen. Werte nie in Chat/Repo.
Zurücknehmen: `cp -p .env.vor-akt-$ST .env` und Neuerzeugung wie in 5.

### 8 Datensicherung an das laufende Bild anpassen (nach erfolgreichem Abschnitt 5)
Das Sicherungsskript startet das Werkzeug aus dem Produktionsbild und verlangt `CENTRIC_PROD_IMAGE` als Digest-Form; für ein lokal gebautes Bild gilt die Bild-ID (`sha256:<64 hex>`).
```bash
IMG=$(docker inspect centric-dp-web --format '{{.Image}}'); echo "$IMG"
ls ~/.config/centric-sicherung/
for f in ~/.config/centric-sicherung/*.env; do cp -p "$f" "$f.vor-$ST"; grep -q '^CENTRIC_PROD_IMAGE=' "$f" && sed -i "s|^CENTRIC_PROD_IMAGE=.*|CENTRIC_PROD_IMAGE=$IMG|" "$f"; done
grep -H '^CENTRIC_PROD_IMAGE=' ~/.config/centric-sicherung/*.env
~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
```
Erwartet `ergebnis: ok`, `bild` = die ID. Danach (einmal) `~/centric-sicherung/wiederherstellung-probe.sh && cat ~/sicherung/probe-status.json`.

### 9 Betreiberzugang
**Erstmalige Einrichtung des Authenticators (neu in der Anmeldemaske):** Anmeldeseite → „Zur Betreiberkonsole“ → Link „Zweiten Faktor einrichten oder verwalten“ → Betreibercode eingeben → „Einrichten“ → Geheimnis in die App übernehmen → Code aus der App → „Mit Code bestätigen“ → Wiederherstellungscodes sofort offline sichern (erscheinen nur einmal).
**Neue Wiederherstellungscodes:** dieselbe Ansicht (oder Konsole → Zwei-Faktor) → Betreibercode + aktueller Code → „Neue Wiederherstellungscodes“ (die alten gelten sofort nicht mehr).
**Gerätewechsel/Verlust des Authenticators (offline, nur mit Serverzugriff UND Betreibercode; Abschalten über das Netz ist unter Pflicht gesperrt):**
```bash
cd /opt/apps/centric-dienstplanung && . ~/deploy-vars.sh
sed -E "s/^([A-Za-z_][A-Za-z0-9_]*)=[\"'](.*)[\"']\$/\1=\2/" .env > ~/zf.env && chmod 600 ~/zf.env
docker compose stop centric-dp-web
read -rs -p 'Betreibercode: ' BC; echo
printf '%s\n' "$BC" | docker run --rm -i --network none --read-only --cap-drop ALL --user 1000:1000 --env-file ~/zf.env \
  -e CENTRIC_DATEN=/data -e CENTRIC_ZUSTAND=/zustand -v "$PWD/data:/data" -v "$PWD/zustand:/zustand" \
  -v ~/build-$ST/werkzeug:/app/werkzeug2:ro --entrypoint node centric-dp:$T /app/werkzeug2/betreiber-2fa-zuruecksetzen.mjs --ja
unset BC; shred -u ~/zf.env
docker compose -f compose.yml -f compose.lokal.yml up -d --pull never centric-dp-web
```
Das Werkzeug zeigt ein neues Geheimnis; danach in der Maske mit dem ersten Code bestätigen.
**Verwalterschlüssel (`/einrichten`) erneuern:** neuen benannten Schlüssel ausstellen, mit dem neuen den alten sperren (der eigene lässt sich nicht sperren). Jeder Aufruf braucht einen frischen Code aus der App (je ein neuer 30-s-Schritt):
```bash
read -rs -p 'ALTER Verwalterschlüssel: ' K; echo; read -rp 'Code aus der App: ' Z
curl -sS -X POST https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K" -H "x-centric-zweifaktor: $Z" \
  -H 'content-type: application/json' -d '{"neuerName":"Betreiber 2026-12","tage":365}'      # neuer Schlüssel erscheint genau einmal
curl -sS https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K" -H "x-centric-zweifaktor: <neuer Code>"   # Liste: Kennung des alten
# mit dem NEUEN Schlüssel (K=…): alten sperren
curl -sS -X DELETE https://app.centric-dienstplanung.de/einrichten/verwalter -H "authorization: Bearer $K" -H "x-centric-zweifaktor: <frischer Code>" \
  -H 'content-type: application/json' -d '{"kennung":"<Kennung des alten>"}'
unset K Z
```
