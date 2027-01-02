# Bereitstellung

Was zu tun ist, um einen Stand aus `main` auf `app.centric-dienstplanung.de`
zu bringen — in der Reihenfolge, in der es zu tun ist.

---

## Wie es läuft

    Browser
      → https://app.centric-dienstplanung.de
      → Caddy (TLS, HSTS)                          Container „caddy", /opt/proxy
      → Container centric-dp-web:3000              /opt/apps/centric-dienstplanung
      → node server.mjs                            liefert dist/ aus, ruft die Funktionen
      → server/funktionen/*.mjs + server/lib/*.mjs
      → Dateien unter /data                        Bind-Mount ./data, Rechte 700

    GitHub (main)
      → Actions „Prüfung" (jeder Push)             Linter, Typen, alle Prüfungen, Bild bauen
      → Actions „Auslieferung" (von Hand)          Bild bauen, gegen den Container prüfen, nach GHCR
      → ghcr.io/rinats-png/dienstplaner:<sha>   (Label org.opencontainers.image.revision = <sha>)
      → deploy/FREIGEGEBENE-IMAGES.md            Digest, Commit, Bericht, Status aktiv/vorherig/gesperrt
      → VPS: docker pull …@sha256:<digest> → ./digest-pruefen.sh → IMAGE_DIGEST in .env
             → docker compose up -d --pull never      (nie latest, nie ein Tag)

Ein einziger Node-Prozess je Container, kein Port nach außen: Caddy erreicht
ihn über das Docker-Netz `proxy` als `centric-dp-web:3000`. Der Container
läuft schreibgeschützt, ohne Capabilities, als Benutzer 1000 — nur `/data`
und `/tmp` sind beschreibbar (`deploy/compose.yml`).

| Ort auf dem VPS | Inhalt | Im Git? |
|---|---|---|
| `/opt/apps/centric-dienstplanung/compose.yml` | Container-Definition (Kopie von `deploy/compose.yml`) | ja |
| `/opt/apps/centric-dienstplanung/FREIGEGEBENE-IMAGES.md`, `*.sh` | Freigabeliste und Betriebsskripte (`digest-pruefen.sh`, `ruecksprung.sh`, `abschalten.sh`, `freigabe-lib.sh`; Kopien aus `deploy/`) | ja |
| `/opt/apps/centric-dienstplanung/betrieb-protokoll.log` | Protokoll von Rücksprung und R0 | nein |
| `/opt/apps/centric-dienstplanung/.env` | Laufzeitumgebung, Rechte 600 | **nie** |
| `/opt/apps/centric-dienstplanung/data/` | alle Anwendungsdaten | **nie** |
| `/opt/proxy/Caddyfile`, `/opt/proxy/sites/app.centric-dienstplanung.de.caddy` | Caddy: `reverse_proxy centric-dp-web:3000`, Sicherheitsköpfe | nein |

Die eigene Adresse der Anwendung steht an genau einer Stelle im Quelltext
(`src/kontakt.js`, Vorgabe `https://app.centric-dienstplanung.de`) und wird
beim Bauen über `VITE_ANWENDUNG_URL` übersteuert (Repository-Variable in
GitHub Actions, `Dockerfile`-Build-Argument). Sie ist der Rückweg aus jeder
Benachrichtigung und jeder Zugangsliste — **nie** die Adresse der Website,
sonst landet jemand aus einer Dienstplan-Benachrichtigung auf einer
Verkaufsseite statt in seinem Plan.

---

## Keine Datenbank nötig

CENTRIC speichert Dateien. Es gibt keine einzige SQL-Abfrage im Quelltext,
kein Schema und keinen Fremddienst für die Daten. Was der Betrieb an Ablage
braucht, steht in `server/lib/bestand.mjs`: ein Kern je Betrieb plus eine
Scherbe je Monat; die Ablage selbst — atomares Schreiben, Schlüssel als
Dateinamen, ein Umschlag je Wert — in `server/lib/ablage.mjs`. Vier Stores
liegen unter `/data`: `centric` (Betriebe, Accounts, Mitgliedschaften,
Zugänge, Sicherungen), `centric-sitzungen` (Arbeitssitzungen und
Sicherungsschlüssel), `centric-accountsitzungen` (Account-Sitzungen),
`centric-takt` (Bremse), `centric-spur` (Protokoll). Was davon gesichert wird,
steht in 5.4.

Eine zusätzliche Datenbank würde eine zweite Datenhaltung einführen, die
nichts löst.

---

## Schritt 1 — Bild bauen und veröffentlichen

Jeder Push nach `main` lässt `Prüfung` laufen (`.github/workflows/pruefung.yml`):
Linter, Typen, Regelwerk, Branchen, Untergrenzen, Lenkzeiten, Aufbewahrung,
Zugangscodes, Scherben, Ablage, Bremse, Server, Bereitstellungsskript,
Rechtetabellen, Konten, Registrierung, Anmeldung, Betriebsauswahl, Tarife,
Betreiberrechte, Rollen, Standorte, Selbsttest, Sicherung und
Wiederherstellung, Bauen — und danach gegen ein frisch gebautes, gehärtet
gestartetes Bild: Rechteprüfung, Verwalterkonten, Demozugänge, Sicherung
außer Haus, Bremse. Daneben `Sicherheit` (Audit, Secret-Scan, verbotene
Muster). Ein roter Lauf blockiert.

Ausgeliefert wird nur, was `Prüfung` und `Sicherheit` bestanden haben, und nur
von Hand. Der Workflow `Auslieferung` ruft beide selbst als erste Aufträge auf
(`pruefung`, `sicherheit`); das Bauen, das Laden nach GHCR und der Schritt auf
den VPS hängen davon ab. Ist einer rot, entsteht kein Bild:

    GitHub → Actions → „Auslieferung" → Run workflow → Branch main

Der Lauf baut das Bild mit `VITE_ANWENDUNG_URL` und `VITE_KONTAKT_MAIL` aus
den Repository-Variablen, startet es genau so gehärtet wie auf dem VPS,
lässt die Rechteprüfung dagegen laufen und lädt es dann nach GHCR — als
`<vollständiger Commit-Hash>` und als `latest`. Erst wenn beide Kennzeichen
da sind, geht es weiter mit Schritt 3. Das Bild trägt das Label
`org.opencontainers.image.revision` = Commit (seit WP-03; ältere Bilder haben
es nicht). **Betrieben wird nie über ein Kennzeichen**, sondern nur über den
Digest aus dem Lauf (Schritt 3, „Freigegebene Images pflegen“). Das Kennzeichen
`latest` in GHCR ist bequem zum Nachsehen, auf dem VPS aber ohne Bedeutung — das
lokale `latest` dort zeigte 2026-11 auf ein altes Bild (`0861adee…`).

Zu jedem veröffentlichten Stand gehört damit ein Commit. Ob das laufende Bild
wirklich zu ihm gehört, lässt sich auf dem VPS belegen:

    docker exec centric-dp-web sha256sum /app/server/funktionen/daten.mjs
    git show <hash>:server/funktionen/daten.mjs | sha256sum

## Schritt 2 — Umgebungsvariablen setzen

`/opt/apps/centric-dienstplanung/.env`, Rechte 600, Vorlage `.env.example`.
Der Container liest sie beim Start; nach jeder Änderung `docker compose up -d`
(erstellt den Container neu — die Daten liegen außerhalb).

| Variable | Pflicht | Wert |
|---|---|---|
| `CENTRIC_PFEFFER` | **ja** | `openssl rand -base64 32` — **vor dem ersten Zugangscode setzen, danach nie ändern** |
| `CENTRIC_DATEN`, `CENTRIC_ABLAGE`, `PORT`, `NODE_ENV` | gesetzt durch Compose | `/data`, `dateien`, `3000`, `production` |
| `IMAGE_DIGEST` | **ja** | `sha256:<64 hex>` — Manifest-Digest des Bilds, muss in `FREIGEGEBENE-IMAGES.md` als `aktiv` (oder beim Rücksprung `vorherig`) stehen. Keine Vorgabe: fehlt er, startet Compose nicht. Das frühere `IMAGE_TAG` wird nicht mehr gelesen (Migration in Schritt 3) |
| `CENTRIC_ADMIN` | **nur vorübergehend** | `openssl rand -base64 24` — nur bis das erste benannte Verwalterkonto angelegt ist (Schritt 5.1), dann entfernen |
| `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_KONTAKT` | nein | aus `npx web-push generate-vapid-keys`; beide Hälften gehören zusammen |
| `RESEND_API_KEY`, `CENTRIC_ABSENDER` | nein | E-Mail-Versand; der Absender braucht eine bei Resend verifizierte Domain |
| `REDIS_REST_URL`, `REDIS_REST_TOKEN` | nein | atomare Bremse, siehe unten |
| `CENTRIC_AUFRAEUMEN` | nein | `aus` schaltet den täglichen Löschlauf für abgelaufene Testbetriebe ab (Vorgabe: an) |
| `CENTRIC_PUBLIC_REGISTRATION` | nein | **Vorgabe: aus.** Nur genau `true` öffnet die öffentliche Selbstregistrierung (`/api/registrierung*`); jeder andere Wert lässt sie zu. Erst setzen, wenn das Account-Onboarding steht — siehe 5.8 |
| `CENTRIC_SELBSTSTART` | nein | **Vorgabe: aus.** Nur genau `true` öffnet den öffentlichen Selbststart (`/starten`, „Eigenen Betrieb anlegen"); jeder andere Wert lässt ihn aus. Im internen Piloten nicht setzen — siehe `docs/SELBSTSTART-SCHALTER.md` |
| `CENTRIC_DEMO` | nein | **Vorgabe: aus.** Nur genau `true` öffnet den öffentlichen Demozugang (`POST /api/demo`, `GET /api/demos`, die drei Beispielbetriebe auf der Anmeldeseite); sonst 403 bzw. leere Liste, ohne Sitzung und ohne Datei. Siehe `docs/DEMO-SCHALTER.md`. |
| `CENTRIC_HILFE_ASSISTENT` | nein | **Vorgabe: aus.** `suche` öffnet die Hilfe-Suche über die festen Hilfetexte (`GET /api/hilfe/status`, `POST /api/hilfe/frage`); `an` erlaubt zusätzlich eine vom Gateway formulierte Antwort — nur, wenn ein Gateway eingehängt ist (heute keines; Voraussetzung E-25/E-26). Jeder andere Wert bedeutet aus. WP-I23. |

Die Anwendung **läuft auch ohne die optionalen Variablen**. Was fehlt:

| Fehlt | Folge |
|---|---|
| `RESEND_API_KEY` | Kein Mailversand. Der Selbststart funktioniert weiter — die Zugangscodes stehen in der Antwort und damit auf dem Bildschirm. |
| `VAPID_PUBLIC`, `VAPID_PRIVATE` | Keine Push-Mitteilungen. |
| `VITE_KONTAKT_MAIL` (Bauzeit) | Hilfe und Impressum zeigen `kontakt@example.org` mit sichtbarem Hinweis. |

**Zu `CENTRIC_PFEFFER`:** In der Auslieferung (`NODE_ENV=production`) startet
der Server ohne ihn nicht (Exit 1 mit Meldung, ABN-C1; `deploy.sh` bricht schon
vorher ab). Ungesalzenes SHA-256 der Zugangscodes — bei drei Blöcken aus einem
Alphabet von sechsundzwanzig Zeichen mit einer Wortliste zurückrechenbar — gibt
es nur noch in Entwicklung und Test (`NODE_ENV` `development`/`test`). Einmal setzen und **nie
wieder ändern**: `umschluesseln()` in `server/lib/codes.mjs` schlüsselt jeden
Code beim nächsten Anmelden auf den neuen Hashwert um, und ohne denselben
Pfeffer gilt danach keiner mehr.

**Zu `CENTRIC_ADMIN`:** ein Wegwerfschlüssel für genau einen Zweck — das erste
benannte Verwalterkonto anlegen. Danach gehört er aus der `.env` entfernt und
der Container neu erstellt; wer ihn stehen lässt, hat ein Geheimnis mit
unbekanntem Leserkreis auf einem laufenden System. Ab dann führt der Weg in
die Verwaltung ausschließlich über benannte `V-`-Schlüssel. Geht der letzte
verloren, hilft nur: `CENTRIC_ADMIN` erneut setzen, `docker compose up -d`,
Konto anlegen, Variable wieder entfernen, erneut `docker compose up -d`.

**Zu VAPID:** Ein Paar erzeugen und **beide** Hälften eintragen — nur der
öffentliche Teil allein sendet nichts, ohne dass es auffiele.

**Zu `CENTRIC_ABSENDER`:** `onboarding@resend.dev` ist die Sandbox-Adresse
von Resend und stellt ausschließlich an die Adresse des Resend-Kontos zu.
Jede Nachricht an einen Kunden ginge ins Leere, ohne dass jemand etwas merkt.
Vor dem Echtbetrieb eine eigene Domain bei Resend verifizieren.

**Zu `VITE_`-Variablen:** Sie werden beim **Bauen** eingesetzt, nicht zur
Laufzeit — sie stehen als Repository-Variablen in GitHub, nicht in der
`.env`. Nach einer Änderung muss ein neues Bild gebaut werden (Schritt 1).

### Pflicht hinter Caddy: `CENTRIC_VERTRAUTE_PROXYS`

Ab WP-32b wertet der Server `X-Forwarded-For` nur von vertrauten Proxys aus.
Ohne diese Variable zählen alle Nutzer unter der Adresse des Caddy-Containers
— die Bremse träfe alle gemeinsam. Vor dem Ausliefern dieses Stands **nur
Caddys feste Adresse** im Netz `proxy` eintragen (das ganze Subnetz ist nicht
empfohlen: jeder Container dort könnte seine Herkunft frei wählen);
Festlegen, Wert und Probe: `docs/CADDY-UND-XFF.md`, Abschnitt 7.

### Optional, härtet die Fehlversuchsbremse

| Variable | Wirkung |
|---|---|
| `REDIS_REST_URL`, `REDIS_REST_TOKEN` | Ohne sie zählt die Bremse je Vorgang und je Netzadresse über die Ablage und den Prozess, aber nicht atomar über gleichzeitige Anfragen. Mit ihnen ist die Grenze scharf. Siehe `atomarZaehlen()` in `server/lib/schutz.mjs`. |

## Schritt 2a — Nachsehen, ob es angekommen ist

    curl -sS https://app.centric-dienstplanung.de/einrichten/umgebung \
      -H "authorization: Bearer V-XXXXX-XXXXX-XXXXX-XXXXX"

(Solange es noch kein Verwalterkonto gibt: mit `CENTRIC_ADMIN` statt des
`V-`-Schlüssels.) Ohne Terminal geht es genauso — auf der Seite `F12`,
Reiter *Console*:

    fetch("/einrichten/umgebung", { headers: { authorization: "Bearer <Schlüssel>" } })
      .then(r => r.json()).then(a => console.log(JSON.stringify(a, null, 2)))

Antwortet mit `ja` oder `nein` je Variable, **nie mit einem Wert**, dazu
einer Liste offener Punkte im Klartext. `"inOrdnung": true` heißt: nichts
mehr offen. Der Bericht fragt den laufenden Server, ob er den Wert
tatsächlich sieht — das ist die einzige Rückmeldung in dieser Kette, die
trägt.

**Achtung, die Bremse zählt mit.** `/einrichten` lässt fünf Versuche je zehn
Minuten zu, dann dreißig Minuten Sperre, gezählt je Netzadresse — auch für
den Bericht und auch für Fehlversuche mit falschem Kopf. Wer den Schlüssel
ohne das Wort `Bearer` schickt, verbraucht einen Versuch. Eine stehende
Sperre verlängert sich durch weitere Versuche **nicht**; verdoppelt wird
erst, wenn nach Ablauf erneut fünf Fehlversuche zusammenkommen.

## Schritt 3 — Auf den VPS ausliefern

**Grundsatz (WP-03):** Auf der Produktion läuft nur ein Bild, das per Digest
benannt ist und in `deploy/FREIGEGEBENE-IMAGES.md` steht. Nie `latest`, nie ein
Kennzeichen, nie ein Bild mit Status `gesperrt`. `deploy/compose.yml` verlangt
`IMAGE_DIGEST` ohne Vorgabe — fehlt er, startet Compose gar nicht.

Neben `compose.yml` liegen in `/opt/apps/centric-dienstplanung` (Kopien aus
`deploy/`, ausführbar): `FREIGEGEBENE-IMAGES.md`, `freigabe-lib.sh`,
`digest-pruefen.sh`, `ruecksprung.sh`, `abschalten.sh`. Die Skripte schreiben ihr
Protokoll nach `betrieb-protokoll.log` im selben Verzeichnis.

Im Verzeichnis `/opt/apps/centric-dienstplanung`, Digest aus dem Lauf
„Auslieferung“ (`sha256:…`, Kennzeichen = Commit):

    # 0. vorher: Zeile in FREIGEGEBENE-IMAGES.md (Status aktiv) im Repo, Kopie hier
    printenv IMAGE_DIGEST IMAGE_TAG                 # muss LEER sein, sonst: unset IMAGE_DIGEST IMAGE_TAG
    docker pull ghcr.io/rinats-png/dienstplaner@sha256:<digest>     # bewusst, nur per Digest
    ./digest-pruefen.sh sha256:<digest>                               # muss „in Ordnung“ melden
    cp -p .env .env.vor-<UTC>                                         # Kopie der .env
    # in .env: IMAGE_DIGEST=sha256:<digest>   (Editor; Rechte 600 bleiben)
    docker compose up -d --pull never centric-dp-web
    docker compose ps            # centric-dp-web … (healthy)

Compose lädt im App-Verzeichnis `compose.override.yml` ohne `-f` von selbst. Für das gebündelte Deploy nach E-8 gilt der
ausdrückliche Aufruf aus [ABLAUF-E8-DEPLOY.md](docs/acc45/ABLAUF-E8-DEPLOY.md) (W77):
`docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web`.

**Rücksprungschutz und Sperrliste (ab 15.12.2026):** `deploy.sh` und `ruecksprung.sh` prüfen vor jeder Handlung, dass ein Ziel vor dem
Rücksprungschutz des Widerrufstands nur bei sauberem, eindeutig lesbarem Zustand gestartet wird, und kennen eine fest eingebaute Sperre für
Abbilder vor dem Rücksprungschutz (`docs/BETRIEBSHANDBUCH.md` §4). Zusätzlich führt `FREIGEGEBENE-IMAGES.md` solche Abbilder auf `gesperrt`
(Sperrliste, Betriebsregel). Die Handschritte dieses Abschnitts (`.env` und `docker compose up`) durchlaufen kein Skript: Vor dem Start muss
`./ruecksprung.sh --pruefen=ausliefern sha256:<Digest>` mit Exit 0 enden.

`digest-pruefen.sh` prüft Format, Eintrag und Status in der Liste, Sperre (auch
per Präfix und auf die Bild-ID), ob das Bild lokal liegt, und ob das Label
`org.opencontainers.image.revision` zum Commit der Liste passt. Bilder vor WP-03
haben kein Label; sie gehen nur mit `--ohne-label` durch, nachdem die Herkunft
anders belegt ist (Registry-Kennzeichen, Dateivergleich wie in Schritt 1). Ein
**abweichendes** Label lässt nichts durch, ein Label auf einen gesperrten Commit
gilt als gesperrt. Zusätzlich zur Liste kennen die Skripte eine fest eingebaute
Mindest-Sperrliste (`f03a8514…`, `0861adee…`), die auch bei fehlender oder
bearbeiteter Liste gilt.

**Shell-Variablen gehen der `.env` vor.** Docker Compose nimmt `IMAGE_DIGEST` aus
der Shell, wenn es dort gesetzt ist, und ignoriert dann die `.env`. Deshalb
`IMAGE_DIGEST` nie exportieren (`printenv` oben). `ruecksprung.sh` bricht ab, wenn
die Variable in der Shell steht, und setzt sie für seinen eigenen Aufruf
ausdrücklich auf das Ziel. `compose.yml` hat `pull_policy: never`: Compose zieht
nie selbst, ein fehlendes Bild lässt den Start scheitern.

Danach prüfen — jeder Punkt einzeln:

    docker inspect centric-dp-web --format '{{.State.Health.Status}} {{.Image}}'
    docker image inspect --format '{{.Id}}' ghcr.io/rinats-png/dienstplaner@sha256:<digest>   # = .Image oben
    docker run --rm --network proxy curlimages/curl -sS http://centric-dp-web:3000/gesund
    curl -sS https://app.centric-dienstplanung.de/gesund
    curl -sS -o /dev/null -w '%{http_code}\n' https://app.centric-dienstplanung.de/
    docker logs centric-dp-web --tail 5
    docker logs caddy --since 5m

`/gesund` antwortet `{"status":"ok"}`; die Startseite 200; das Startlog des
Containers nennt die Funktionen und „Ablage: Dateien unter /data".

### 3.1 Wenn ein Release schiefgeht: R0 oder Rücksprung

Die vereinbarte Fehlerstrategie ist **R0: Dienst anhalten.** Lieber kein Dienst
als ein Bild mit bekannter Lücke. Es gibt **keinen** automatischen Rücksprung und
keinen Weg zurück auf `latest`.

    ./abschalten.sh --trocken     # zeigt Zustand und was geschähe
    ./abschalten.sh               # docker compose stop centric-dp-web, prüft „exited“, beobachtet

`abschalten.sh` hält den Container an (scheitert Compose — etwa weil `.env` noch
kein `IMAGE_DIGEST` hat —, mit `docker stop`), prüft, dass er angehalten ist und
nicht wieder anläuft, schreibt ins Protokoll und nennt die Schritte zur
Wiederinbetriebnahme. Daten und `.env` bleiben unberührt.

Ein **Rücksprung** ist nur auf den Eintrag `vorherig` der Liste möglich und nur,
wenn er nicht gesperrt ist:

    ./ruecksprung.sh --trocken    # zeigt Ziel, .env-Änderung, Befehl — ändert nichts
    ./ruecksprung.sh              # .env sichern, IMAGE_DIGEST=<vorherig>, up -d --pull never,
                                  # warten auf healthy, Bild-ID vergleichen, Protokoll

Gibt es keinen Eintrag `vorherig`, ist er gesperrt oder fällt er in
`digest-pruefen.sh` durch, verweigert das Skript mit Verweis auf R0. Schlägt der
Start fehl (unhealthy, Zeitüberschreitung, falsches Bild), meldet es den Fehlschlag
und verweist ebenfalls auf R0 — es hält nicht selbst an. Danach die Liste
anpassen (Ziel → `aktiv`, verlassenes Bild → `gesperrt` mit Grund).

**Stand 2026-11-02:** Es gibt **keinen** Eintrag `vorherig`. Das einzige ältere
Produktivbild `f03a8514…` (`64d08a4`) hat die Datenschutzlücke P0-0 und ist
gesperrt, ebenso `0861adee…` (auf das das lokale `latest` des VPS zeigt). Im
Fehlerfall gilt also R0. Die Daten unter `/data` sind von einem Bildwechsel nie
betroffen.

### 3.2 Freigegebene Images pflegen

`deploy/FREIGEGEBENE-IMAGES.md` ist die einzige Quelle für zulässige Bilder; die
Tabelle hat eine feste Spaltenreihenfolge (`Digest | Commit | Datum |
Abnahmebericht | Status | Grund`) und wird von den Skripten und der CI gelesen.
Bei jedem Produktivwechsel, **vor** dem Wechsel, im Repository:

1. bisherige Zeile `aktiv` → `vorherig` — nur wenn sie ein zulässiges Rücksprungziel
   ist; sonst → `gesperrt` mit Grund;
2. bisherige Zeile `vorherig` → `gesperrt` (Grund z. B. „überholt“);
3. neue Zeile: voller Digest, voller Commit, Datum, Abnahmebericht, `aktiv`;
4. PR, CI grün („Betrieb: Deploy-Skripte“ prüft die Liste mit), Kopie auf den VPS.

Höchstens eine Zeile `aktiv`, höchstens eine `vorherig`; Zeilen werden nie
gelöscht. Wird an einem Bild ein Befund bekannt, wird es **sofort** `gesperrt`,
auch wenn es `vorherig` war. Bei `gesperrt` darf ein Digest-Präfix stehen, wenn
der volle Digest nicht belegt ist (`0861adee`); gesperrt ist dann jedes Bild,
dessen Digest oder Bild-ID damit beginnt.

### 3.3 Migration der Produktions-`.env` (IMAGE_TAG → IMAGE_DIGEST)

Die neue `compose.yml` liest `IMAGE_TAG` nicht mehr. Bis zur Einführung (im
nächsten Deploy-Fenster, gesondert freizugeben) läuft die Produktion mit der
alten `compose.yml` und `IMAGE_TAG=<commit>@sha256:<digest>` weiter. Beim
Einführen, in dieser Reihenfolge — **nicht vorher und nicht ohne Freigabe**:

Jeder Schritt hängt mit `&&` am vorigen; bricht einer ab, passiert danach nichts.
Neue Dateien aus `deploy/` (compose.yml, Liste, Skripte) liegen vorher in einem
Unterordner `neu-wp03/`. Der Digest wird **aus `neu-wp03/` heraus** geprüft
(Liste und Skripte dort), **bevor** irgendetwas, insbesondere die neue
`compose.yml`, ins Dienstverzeichnis kopiert wird.

    cd /opt/apps/centric-dienstplanung && unset IMAGE_DIGEST IMAGE_TAG
    stempel=$(date -u +%Y%m%dT%H%M%SZ) \
      && cp -p .env ".env.vor-wp03-$stempel" \
      && cp -p compose.yml "compose.yml.vor-wp03-$stempel" \
      && [ "$(grep -c '^IMAGE_TAG=' .env)" = 1 ] \
      && digest=$(sed -n 's/^IMAGE_TAG=[0-9a-f]\{40\}@\(sha256:[0-9a-f]\{64\}\)$/\1/p' .env) \
      && [ -n "$digest" ] && echo "$digest" \
      && chmod +x neu-wp03/digest-pruefen.sh neu-wp03/ruecksprung.sh neu-wp03/abschalten.sh \
      && ./neu-wp03/digest-pruefen.sh "$digest" --ohne-label \
      && cp neu-wp03/compose.yml neu-wp03/FREIGEGEBENE-IMAGES.md neu-wp03/*.sh . \
      && ./digest-pruefen.sh "$digest" --ohne-label \
      && sed -i "s/^IMAGE_TAG=.*/IMAGE_DIGEST=$digest/" .env \
      && [ "$(grep -cE '^(export[[:space:]]+)?IMAGE_(TAG|DIGEST)=' .env)" = 1 ] \
      && grep -q "^IMAGE_DIGEST=$digest\$" .env \
      && docker compose config --no-env-resolution | grep -E '^\s+image: .*@sha256:' \
      && docker compose up -d --pull never centric-dp-web \
      && docker compose ps

Erwartet: `echo` zeigt `sha256:0b192927…e452f`; `digest-pruefen.sh` meldet „in
Ordnung“ mit Warnung (das H8+-Bild hat noch kein Revision-Label); die Prüfung mit
`config` zeigt die Zeile `image: …@sha256:0b192927…`. `--no-env-resolution` löst
nur die Werte aus `env_file` nicht auf; Interpolation (wie `image:`) und die Werte
unter `environment:` erscheinen trotzdem — die Ausgabe daher nicht weitergeben,
nur die `image:`-Zeile ansehen.

Auch bei unverändertem Digest kann Compose den Container neu erzeugen (geänderte
Konfiguration) — wenige Sekunden Unterbrechung einplanen. Zurück: beide
`.vor-wp03-…`-Dateien zurückkopieren, `docker compose up -d --pull never`.

**Pflichtschritt nach der Migration (gesondert freizugeben, hier nur beschrieben):**
gesperrte Bilder lokal unerreichbar machen, damit sie auch von Hand nicht
versehentlich gestartet werden. Die Sperre in den Skripten ist nur prozedural;
ein `docker run …:latest` oder `docker run …:64d08a4…` an ihnen vorbei bliebe
sonst möglich. Gelöst werden **alle** Referenzen gesperrter Bilder — jedes Tag
(`latest`, die Commit-Tags `:64d08a4957c5…` und `:1a56988d…`, jedes andere) und
jede Digest-Referenz (`…@sha256:f03a8514…`), nicht nur `latest`.

    # 1. Bestand: alle Referenzen gesperrter Bilder (Digest ODER Bild-ID)
    docker image ls --digests --no-trunc \
      --format '{{.Repository}} {{.Tag}} {{.Digest}} {{.ID}}' \
      | grep -E 'sha256:(f03a8514|0861adee)' | tee gesperrte-referenzen.txt
    # 2. Befehle erzeugen und LESEN (erst Tags, dann Digest-Referenzen) — noch nichts gelöscht
    awk '$2 != "<none>" { print "docker image rm " $1 ":" $2 }' gesperrte-referenzen.txt
    awk '$3 != "<none>" { print "docker image rm " $1 "@" $3 }' gesperrte-referenzen.txt
    # 3. nach Prüfung der Liste ausführen (je Zeile; kein --force)
    # 4. Kontrolle — muss LEER sein:
    docker image ls --digests --no-trunc \
      --format '{{.Repository}} {{.Tag}} {{.Digest}} {{.ID}}' | grep -E 'sha256:(f03a8514|0861adee)'
    docker image ls --digests ghcr.io/rinats-png/dienstplaner     # übrig: nur freigegebene Digests

Sind alle Referenzen gelöst, entfernt Docker das Bild selbst. Ein Bild, das noch
von einem Container (auch einem angehaltenen, etwa `centric-dienstplanung-test`)
benutzt wird, lässt Docker nicht entfernen — dann erst den Container prüfen, nicht
`--force`. Soll ein gesperrtes Bild zur Beweissicherung erhalten bleiben, vorher
als Datei sichern (`docker save … | gzip > gesperrt-<digest>.tar.gz`, außerhalb des
Dienstverzeichnisses) und den Ablageort im Abnahmebericht vermerken; ein
zusätzliches Tag wie `alt-0861adee` ist **keine** Lösung, weil es startbar bliebe.

**Job `vps` in `deploy.yml` — gesperrt.** Der Schritt auf den VPS aus GitHub
Actions heraus (Job `vps` über SSH und `/opt/bin/deploy.sh`) darf **nicht**
ausgelöst werden (Eingabe „ausliefern“ bleibt aus), und `DEPLOY_HOST` darf
**nicht** gesetzt werden, bis `deploy.sh` auf Digest (`IMAGE_DIGEST`),
`digest-pruefen.sh` und R0 umgestellt ist. Heute übergibt der Job ein
Kennzeichen, und `deploy.sh` rollt bei Fehler automatisch auf ein voriges
Kennzeichen zurück — das kann ein gesperrtes Bild treffen. Bis dahin gilt
ausschließlich der Weg von Hand oben.

## Schritt 4 — Was beim ersten Öffnen geschieht

**Keine Migration.** Ein leeres `/data` ist ein leerer Betrieb; die
Anwendung legt Konten und Sitzungen beim ersten Schreiben an. Einen
Datenraum richtet erst der Betreiber ein (siehe 5.0).

**Dienstarbeiter.** Beim ersten Aufruf richtet sich der Offlinebetrieb ein.
Danach startet die Anwendung auch ohne Netz, und der zuletzt geladene Plan
bleibt lesbar — mit einem Hinweis, wie alt er ist.

## Schritt 5 — Unmittelbar nach der ersten Inbetriebnahme

### 5.0 Betreiberzugang, Demobetriebe und einen leeren Testbetrieb anlegen

**Vorher `CENTRIC_PFEFFER` setzen** (Schritt 2) **und mit Schritt 2a
nachsehen, dass er wirklich da ist.** Danach entstehen Codes, und ab dann
ist der Pfeffer nicht mehr folgenlos zu ändern.

    CENTRIC_ADMIN='<Verwalterschlüssel oder Ursprungsschlüssel>' \
      werkzeug/zugaenge-anlegen.sh

Das Skript legt in einem Zug an und schreibt alle Codes in eine Datei mit
Rechten `600` — jeder erscheint genau einmal. Es ist **wiederholbar**: Vor
jedem Schritt fragt es über `GET /einrichten/uebersicht?bestand=demo-schau`
nach, was es schon gibt, überspringt Vorhandenes und meldet am Ende
„n angelegt, m übersprungen". Ausgabedateien tragen die Uhrzeit und werden
nie überschrieben. Die Demobetriebe ordnet es über Name und Kennung aus
`GET /einrichten/bindung` zu, nie über eine feste Stelle; bei einer
Abweichung bricht es ohne Änderung ab. Es braucht `curl` und `jq`; `SITE` zeigt in der Vorgabe
auf `https://app.centric-dienstplanung.de`. Die Variable heißt aus
historischen Gründen `CENTRIC_ADMIN` — ein benannter `V-`-Schlüssel tut es
genauso.

| Was | Wie | Wodurch |
|---|---|---|
| Betreiberkonsole | Code, Rolle `betreiber` | `/einrichten` |
| Drei Demobetriebe | ohne Code offen auf der Anmeldeseite, **nur mit `CENTRIC_DEMO=true`** (Vorgabe aus, `docs/DEMO-SCHALTER.md`) | `/einrichten`, `demo: true` — erst nach dem Einrichten des Raums |
| Ein leerer Testbetrieb | eigener Raum, 30 Tage | `/starten` |

**Leere Räume richtet nur der Betreiber ein (seit Oktober 2026).** Vorher
entstand über `/einrichten` ein Code auch für einen Raum, den es noch nicht
gab, und der erste Client, der sich damit anmeldete, befüllte ihn mit einem
selbst gebauten Bestand. Jetzt gilt:

- `/einrichten` legt Codes für Kundenrollen (leitung, planer, kunde,
  subplaner, mitarbeiter, betriebsrat) nur für einen eingerichteten Raum an,
  sonst `409` „Raum ist noch nicht eingerichtet.". Ein Betreibercode darf
  vorher entstehen.
- `PUT /api/bestand` auf einen leeren Raum wird für jede Rolle abgewiesen —
  auch für den Betreiber.
- Der einzige Weg ist `POST /api/bestand-anlegen` mit einer
  Betreibersitzung: Vorlage `leer` oder `test` baut der Server selbst
  (`baueLeerenBetrieb()`), Vorlage `demo` wird übermittelt und geprüft:
  genau drei Betriebe mit den Kennungen `m-nordwacht`, `m-lindenhof`,
  `m-steinbach` in dieser Reihenfolge. Ein belegter Raum: `409`.
- Jeder neue Code trägt Position **und** Kennung seines Betriebs
  (`betrieb`, `mandantId`). Passt beides nicht mehr zusammen — etwa weil
  der Betreiber Betriebe umsortiert hat —, endet die laufende Sitzung und
  die Anmeldung wird abgewiesen („Bitte wende dich an die
  Organisationsleitung.").

**Ablauf für den Demoraum.** Erster Lauf des Skripts: Betreibercode und
Testbetrieb entstehen, die Demo wird als „ausstehend" gemeldet. Dann mit dem
Betreibercode anmelden; die Anwendung zeigt „Dieser Raum ist noch nicht
eingerichtet." und bietet „Demo-Bestand anlegen" an. Danach das Skript
erneut aufrufen — es legt die drei Demozugänge an, gebunden an
Nordwacht, Lindenhof und Steinbach, und überspringt Vorhandenes.

**Offener Architekturpunkt.** Den Inhalt der Demo baut heute noch der
Client (`startbestand()` in `src/App.jsx`); der Server prüft nur die
Gestalt. Eine serverseitige Demo-Erzeugung verlangt, `baueMandant` aus der
Oberfläche herauszulösen, und ist bewusst auf später verschoben.

**Alte Codes (vor Oktober 2026)** kennen ihren Betrieb nur über die
Position. In einem Raum mit genau einem Betrieb ergänzt die nächste
Anmeldung die Kennung selbst. In Räumen mit mehreren Betrieben — also
`demo-schau` — wird **nicht** automatisch gebunden:

    curl -s -H "authorization: Bearer $CENTRIC_ADMIN"       "$SITE/einrichten/bindung?bestand=demo-schau" | jq

zeigt im Trockenlauf je Code Name, Rolle, Position, den Betrieb, auf den die
Position heute zeigt, und ob eine gespeicherte Kennung passt — ohne Codes
und ohne etwas zu ändern. Erst nach menschlicher Prüfung bindet

    curl -s -X POST -H "authorization: Bearer $CENTRIC_ADMIN"       -H "content-type: application/json" "$SITE/einrichten/bindung"       -d '{"bestand":"demo-schau","zuordnung":[{"kennung":"<8 Zeichen>","mandantId":"m-lindenhof"}]}'

einzelne Codes — und nur, wenn die Position noch genau auf diesen Betrieb
zeigt. Zeigt ein Democode heute auf den falschen Betrieb, nicht binden,
sondern zurückziehen und neu anlegen.

**Abgelaufene Testbetriebe löscht der Server selbst.** Ein selbst angelegter
Testbetrieb läuft 30 Tage; danach weist die Anmeldung ab, die Daten bleiben
90 Tage liegen, dann löscht ein täglicher Lauf im Serverprozess den Raum
vollständig (erster Lauf eine Minute nach jedem Start, dann alle 24 Stunden;
`server/lib/aufraeumen.mjs`). Gelöscht wird nur, was eindeutig ein
abgelaufener Testbetrieb ist: Raum `t-…`, `selbstAngelegt`, Status „test",
Ablaufdatum plus 90 Tage überschritten. Ein auf „aktiv" gesetzter Betrieb
wird nie angefasst. Jeder Lauf hinterlässt `aufraeumen:letzter` in der Ablage
(Zeitpunkt, geprüft, gelöscht, Fehler) und Zeilen `loeschlauf` im Protokoll;
ein Raum, bei dem etwas liegen blieb, behält seinen Kern und wird beim
nächsten Lauf erneut versucht.

**Warum der Testbetrieb über `/starten` läuft.** Dieser Weg legt den
Betrieb mit `baueLeerenBetrieb()` an — kein Beispielpersonal, keine
erfundenen Dienstpläne, nur Name, Branche und Bundesland — und die Codes
gleich mit. Über `/einrichten` allein entsteht für einen leeren Raum kein
Kundencode mehr; dafür bräuchte es vorher `/api/bestand-anlegen` mit
Vorlage `leer` oder `test`.

**Warum der Demoraum `demo-schau` heißen muss.** `/api/demo` lässt einen
Zugang ohne Code nur durch, wenn sein Raum mit `demo-` beginnt. Der Raumname
trägt die Absicht; ein versehentlich als Demo gekennzeichneter Zugang auf
einen echten Betrieb wäre sonst öffentlich lesbar.

**Die drei Demobetriebe sind öffentlich beschreibbar.** Sie stehen ohne Code
offen, und für Demositzungen gibt es keine Schreibsperre — wer sie öffnet,
kann Personal löschen und Pläne ändern, und der nächste Besucher sieht das.
Für eine Vorführung ist das hinnehmbar, für eine öffentlich verlinkte Seite
nicht. Wer das ändern will, braucht eine Schreibsperre für Sitzungen mit
`demo: true` in `server/funktionen/daten.mjs` — dieselbe Stelle, an der
`nurSicherung` schon so behandelt wird.

**Der Server hält zusätzlich dagegen.** Ein zweiter aktiver Demozugang für
denselben Betrieb und dieselbe Rolle wird von `/einrichten` mit `409` und
dem Verweis auf den vorhandenen abgewiesen. Ein zurückgezogener Zugang
zählt dabei nicht — nach dem Zurückziehen darf neu angelegt werden.

**Wenn doch etwas doppelt ist — Aufräumen aus der Konsole.** Der Reiter
„Demozugänge" der Betreiberkonsole zeigt dieselbe Liste wie die Startseite,
markiert Doppelte und bietet je Eintrag „Zurückziehen" (sperrt über die
öffentliche Kennung, beendet laufende Sitzungen; die Startseite zieht binnen
einer Minute nach). Darunter stehen alle Konten des Demoraums mit gekürzter
Kennung — auch Betreibercodes — je mit „Sperren"; der eigene Zugang ist
ausgenommen. Unter „Selbststarts" löscht „Datenraum löschen" einen
Testbetrieb vollständig — Bestand, Monate, Sicherungen, Zugangscodes,
Sitzungen und der Vermerk in der Liste. Alles verlangt eine Anmeldung, die
jünger als zwanzig Minuten ist.

### 5.1 Ein benanntes Verwalterkonto anlegen

    curl -X POST https://app.centric-dienstplanung.de/einrichten/verwalter \
      -H "content-type: application/json" \
      -H "authorization: Bearer <CENTRIC_ADMIN>" \
      -d '{"neuerName":"<Vor- und Nachname>","email":"<E-Mail>","tage":90}'

Neu ausgestellte Verwalterschlüssel gelten höchstens 90 Tage (W55; ein größerer Wert wird auf 90 begrenzt,
`laeuftAb` steht in der Antwort). Der zurückgegebene Schlüssel erscheint **genau einmal**. Danach
`CENTRIC_ADMIN` aus der `.env` entfernen und `docker compose up -d` — ab dann
ist jede Handlung einer Person zuzuordnen und einzeln widerrufbar
(`DELETE /einrichten/verwalter {"kennung":"<8 Zeichen>"}`; der eigene Zugang
lässt sich nicht sperren).

**Erst sichern, dann prüfen, dann löschen — in dieser Reihenfolge.** Beim
ersten Durchgang ging der Schlüssel verloren, weil zuerst gelöscht und
danach geprüft wurde; das kostete den kompletten Wiederherstellungsweg aus
Schritt 2. Prüfen heißt: `GET /einrichten/verwalter` mit dem neuen
Schlüssel muss 200 liefern und das Konto mit `gesperrt: false` nennen.

**Der Schlüssel hat vier Blöcke.** `V-XXXXX-XXXXX-XXXXX-XXXXX`,
fünfundzwanzig Zeichen. Beim Markieren mit der Maus fehlt leicht der erste
oder letzte Block, und ein abgeschnittener Schlüssel gibt dieselbe Antwort
wie ein falscher: `401`. Sicherer ist der Weg über die Zwischenablage:

    const v = await (await fetch("/einrichten/verwalter", { method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer <CENTRIC_ADMIN>" },
      body: JSON.stringify({ neuerName: "<Name>", email: "<E-Mail>", tage: 90 }) })).json();
    await navigator.clipboard.writeText(v.schluessel);
    console.log("Laenge:", v.schluessel.length);   // muss 25 sein

**Der Schlüssel gehört in keinen Chat, kein Ticket, kein Protokoll.** Steht
er einmal dort, ist er als offengelegt zu behandeln: neues Konto anlegen,
altes sperren. Auf dem Server liegt nur seine Prüfsumme.

**Nach dem Entfernen von `CENTRIC_ADMIN` den Container neu erstellen.** Die
Umgebung wird beim Start gelesen; ohne `docker compose up -d` sieht der
laufende Prozess den alten Wert weiter. Erst danach ist der Wegwerfschlüssel
wirklich wertlos — nachsehen mit Schritt 2a: `ursprungsschluessel: false`.

### 5.2 Einen Zugang zurückziehen

Als Organisationsleitung oder Betreiber angemeldet, Anmeldung jünger als
zwanzig Minuten:

    POST /api/zugang-sperren     { "code": "<Zugangscode>" }
    POST /api/zugang-sperren     { "kennung": "<8 Zeichen aus der Übersicht>" }
    POST /api/zugang-sperren     { "alleDesBetriebs": true }

Der Eintrag bleibt als Grabstein stehen (derselbe Code wird nie wieder
vergeben), laufende Sitzungen enden sofort. Bei `alleDesBetriebs` bleibt der
eigene Zugang bestehen. Ein Zugangscode, der in einem Chatverlauf oder einer
Datei im Klartext stand, gilt als kompromittiert und wird zurückgezogen —
nicht aufgehoben.

### 5.3 Eine Sicherung außer Haus einrichten

Als Organisationsleitung unter **Verwaltung → Datenmitnahme**:
Sicherungsschlüssel anlegen, dann auf einem eigenen Rechner täglich

    curl -sS -H "Authorization: Bearer <Schlüssel>" \
      https://app.centric-dienstplanung.de/api/vollausgabe \
      -o centric-$(date +%F).json

Der Schlüssel darf ausschließlich lesen. Er kann nichts ändern, nichts
löschen und sich nicht anmelden. Er ist an den Betrieb gebunden, für den er angelegt
wurde, und die Ausgabe enthält nur diesen Betrieb (Fassung 2). Ältere Schlüssel
ohne Bindung gelten nur in einem Raum mit genau einem Betrieb.

**Umfang und Zweck des Schlüssels.** Beim Anlegen (`POST /api/sicherungsschluessel`) wählt die Leitung den Umfang:

- `umfang: "betrieb"` (Vorgabe, wenn nichts angegeben ist; Zweck `datensicherung`, höchstens 180 Tage): die Ausgabe im
  Umfang der Leitung, **ohne** Bank-, Steuer-, Sozialversicherungs- und Lohnangaben.
- `umfang: "personal"`: zusätzlich die Personaldaten. Nur mit Exportrecht der Leitung, einem Zweck und einem frischen
  Code aus der Authenticator-App (`zweifaktor`; eine Bestätigung gilt fünf Minuten für dieselbe Sitzung und denselben
  Zweck). Zwecke: `lohnabrechnung` (regelmäßig, höchstens 90 Tage), `anbieterwechsel` (einmalig, höchstens 14 Tage) und
  `einzelfall` (einmalig, höchstens 7 Tage; der Anlass in `anmerkung` ist Pflicht). Bei einmaligen Zwecken erhalten die
  Beschäftigten des Betriebs eine Mitteilung in der App (ohne Dateninhalte). Zweck und Umfang stehen in der
  Schlüsselliste und im Protokoll jedes Abrufs.

**Laufzeit, Vorwarnung und Erneuerung (Betreiberentscheidung 9, 15.12.2026).** Höchstlaufzeit der Datensicherung
180 statt 365 Tage, des Einzelfalls 7 statt 14 Tage; Standard (90), Lohnabrechnung (90) und Anbieterwechsel (14) bleiben.
Die Verkürzung gilt nur für **neue** Schlüssel. Ein früher angelegter behält seinen Ablauf (Übergang, höchstens ein
Jahr nach Anlage, also spätestens bis Mitte Dezember 2027); die Liste weist ihn nicht aus, die Ablaufüberwachung
(`server/lib/sicherungsschluessel-ablauf.mjs`, Feld `ueberlang`) schon. Nichts wird beim Auflisten, Anlegen oder
Starten verkürzt oder widerrufen.

Erneuerung, ohne die Sicherungskette zu unterbrechen (Datensicherung: spätestens 30 Tage vor Ablauf beginnen,
Lohnabrechnung 21 Tage; ein Schlüssel ist nur so lange gültig, wie sein Ersteller Leitung ist):

1. Die Leitung legt **vor** dem Ablauf einen neuen Schlüssel desselben Zwecks an. Der alte bleibt gültig; je Betrieb sind
   fünf aktive möglich, zwei Zwecke mit je alt und neu brauchen vier.
2. In der Automatisierung den neuen Schlüssel eintragen und einen Lauf **von Hand** machen; Ausgabe auf Vollständigkeit
   prüfen (`personaldaten` bei Lohnabrechnung beachten). Erst wenn das gelungen ist: Schritt 3.
3. Den alten Eintrag im Skript löschen. Der alte Schlüssel kann auslaufen; ihn vorzeitig zu widerrufen ist nicht nötig
   (und endgültig; ein Werkzeug dafür gibt es nicht, `altschluesselPlan`/`altschluesselWiderrufen` haben keinen Aufrufer).
4. Ergebnis mit Kennung (acht Zeichen aus der Liste) und Datum festhalten.

Vorwarnung: `sicherungsschluesselAblauf()` (`server/lib/sicherungsschluessel-ablauf.mjs`) liefert je Betrieb und Zweck
die Stufe `ok`, `hinweis`, `bald` (Datensicherung 30 Tage, Lohnabrechnung 21 Tage vor Ablauf), `dringend` (7 Tage)
oder `unterbrochen` (kein wirksamer Schlüssel mehr; nach 30 Tagen `ruhend`) samt Meldungen mit fester `id` für das
Begrenzen von Wiederholungen. Sie liest nur, versendet nichts und nennt nur die achtstellige Kennung. Der Dienst für die
Alarmierung ruft sie auf: das Werkzeug `werkzeug/sicherung-alarm.mjs` (docs/BETRIEB-SICHERUNGSALARM.md) mit `--schluessel-modul`, nur lesend.
**Die Vorwarnung wirkt erst, wenn dieser Alarmlauf auf dem Server eingerichtet ist** (Betreiberentscheidung 8; Einrichtung nur mit Freigabe,
Schalter `ALARM_SCHLUESSEL=ja`). Bis dahin gibt es **keine automatische Vorwarnung**: Dann den Ablauf in der
Liste der Leitung (`gueltigBis`) im Kalender führen und die Verkürzung nicht ohne diesen Anschluss in Betrieb nehmen. Ist die Ablage nicht lesbar, ein Schlüssel unlesbar oder sein Ablauf unbrauchbar, ist der Status `unbekannt`, nicht `ok`. Sind schon fünf
Schlüssel aktiv und einer in der Warnzone, meldet sie zusätzlich `sk-erneuerung-blockiert` (das Anlegen würde 409 liefern; erst einen
nicht mehr benötigten widerrufen). Widerrufsvermerke werden je Zweck ausgewertet: Ein Systemgrund bei der Datensicherung bleibt
sichtbar, auch wenn die Lohnabrechnung noch einen wirksamen Schlüssel hat.
Nach einer Wiederherstellung sind alle Schlüssel ungültig (siehe unten); der Status zeigt das als `unterbrochen`, bis
eine Leitung neue angelegt hat.

**Skripte prüfen den Umfang.** Die Ausgabe trägt `inhalt` (`"leitung"` oder `"sicherung"`), `personaldaten`
(`true`/`false`) und beim Schlüssel `zweck`. Wer Personaldaten erwartet (etwa für die Lohnabrechnung), prüft
`personaldaten == true` und bricht sonst ab, statt eine unvollständige Datei weiterzugeben. Unabhängig davon gehört `/data` auf dem
VPS in die Sicherung des Servers — es ist der einzige Ort, an dem die Daten
liegen.

**Was die Vollausgabe ist — und was nicht (seit Oktober 2026).** Sie ist ein
**Datenexport / eine Datenmitnahme des Kunden**, kein roher Serverbestand und
**kein Wiederherstellungsformat**. Zurückgespielt wird aus den Sicherungen auf
dem Server (`/api/sicherung`, `/api/wiederherstellen`, je Betrieb) bzw. bei Verlust des Servers
mit `werkzeug/ablage-sicherung.mjs` (5.4). Die Ausgabe trägt im Feld
`inhalt`, welcher Umfang geliefert wurde; beide sind Positivlisten
(`server/lib/sicherungen.mjs`), ein neues Feld geht erst hinaus, wenn es dort
eingetragen ist:

| | Leitung angemeldet oder Schlüssel `umfang: "betrieb"` (`inhalt: "leitung"`, `personaldaten: false`) | Schlüssel `umfang: "personal"` (`inhalt: "sicherung"`, `personaldaten: true`) |
|---|---|---|
| Plan, Regelwerk, Sammlungen (Abwesenheiten, Anträge, Nachrichten, Dienstbuch, Übergaben, Notizen, Ausschreibungen, Zeiterfassung …) | vollständig | vollständig |
| Personen: Plan-, Qualifikations-, Kontakt- und Planungsangaben, Personalnummer | ja | ja |
| Personen: Bank, Steuer-ID, Sozialversicherung, Lohn/Gehalt, Notfallkontakt, frühere Anmeldeadresse | **nein** (wie in ihrer normalen Sicht) | ja |
| Technische Geheimnisse: Kalendergeheimnis und -verweis, Push-Schlüssel, Zustelleinstellungen | **nie** | **nie** |
| Betreiberinterna: Konditionen, Vertrag, Rechnungsangaben, interne Notiz, Raumkennung, Preisliste, Rechnungen, Betreiberstamm | **nie** | **nie** |
| andere Betriebe des Raums | nie | nie |

Felder des Entwurfsmodells gehen nur an die angemeldete Leitung hinaus, nie über einen Schlüssel.

**Den Sicherungsschlüssel besonders schützen.** Die Ausgabe eines Schlüssels mit Personaldaten enthält
Bank, Steuer, Sozialversicherung, Lohn und Notfallkontakte. Die
Datei gehört auf einen verschlüsselten Datenträger, der Schlüssel in einen
Passwortspeicher; ein Schlüssel, der im Klartext in einem Skript oder Chat
stand, wird zurückgezogen. Die rechtliche Einordnung des Exports erfolgt
separat.

### 5.4 Sicherung und Wiederherstellung der gesamten Ablage

Die Sicherung nach 5.3 holt nur die Betriebsdaten über die Schnittstelle. Konten,
Mitgliedschaften, Zugangscodes und das Protokoll stehen dort nicht. Für eine
vollständige Wiederherstellung — Server verloren, Platte defekt — gibt es
`werkzeug/ablage-sicherung.mjs`. Es ist im Bild enthalten und braucht nur Node.

**Wo die Daten liegen.** Alles unter `/data` im Container, auf dem VPS
`/opt/apps/centric-dienstplanung/data` (Bind-Mount): ein Verzeichnis je Store,
darin eine Datei je Schlüssel.

**Was gesichert wird**

| Klasse | Store | Inhalt |
|---|---|---|
| A, zwingend | `centric` | Betriebe, Bestände, Monatsscherben, Stände, betriebsinterne Sicherungen, Accounts, Mitgliedschaften samt Generation, Zugangscodes, Verwalter, Kalender-Feeds, Push-Anmeldungen |
| B, sinnvoll | `centric-sitzungen`, nur `sk:` | Sicherungsschlüssel für die Sicherung außer Haus (gelten bis zu 180 Tage, vor dem 15.12.2026 angelegte bis zu einem Jahr; ohne den Eintrag gälte der Schlüssel im Skript der Sicherung außer Haus nicht mehr, und der Klartext lässt sich nicht neu erzeugen) |
| B, sinnvoll | `centric-spur` | Protokoll |

**Was bewusst nicht gesichert wird (C, flüchtig):** Account- und Arbeitssitzungen
(`centric-accountsitzungen`, `t:` in `centric-sitzungen`), offene Einmal-Token
(`token:`, `tokencode:` in `centric`: Einladungs-, Verifizierungs-, Passwortlinks)
und die Bremszähler (`centric-takt`). Das ist die sichere Richtung: Eine Sitzung
oder ein Link, der nach der Sicherung widerrufen oder verbraucht wurde, würde
sonst nach einer Wiederherstellung wieder gelten. Folge: Nach einer
Wiederherstellung müssen sich alle neu anmelden, und offene Links werden neu
angefordert. Die Sicherung zählt jedes Ausgelassene im Manifest und in ihrer
Ausgabe mit.

**Der Pfeffer gehört zur Sicherung — ohne ihn ist keine Sicherung verwendbar.**
`CENTRIC_PFEFFER` liegt nicht in `/data`, ist aber ein zwingender Bestandteil der
Wiederherstellbarkeit: Ohne genau denselben Pfeffer findet kein Konto und kein
Zugangscode mehr zu seinem Datensatz, weil die Ablageschlüssel daraus gebildet
werden. Eine Sicherung ohne den passenden Pfeffer ist ein Archiv, das niemand mehr
öffnen kann.

- Die Sicherung enthält nur einen Prüfwert des Pfeffers, nie den Pfeffer selbst. Die
  Wiederherstellung lehnt einen anderen oder fehlenden Pfeffer ab — das ist gewollt.
- Eine Kopie gehört **getrennt von den Sicherungen** und außerhalb des VPS in einen
  Passwortmanager. Wer beides im selben Ordner ablegt, hat die Trennung aufgehoben;
  wer nur die Sicherung außer Haus legt, hat im Ernstfall nichts, womit er sie
  öffnet.
- Vor jeder Wiederherstellung muss der Pfeffer in der `.env` des Dienstes stehen.
  Er gehört in die `.env` und nie in `compose.yml`, in die Shell-Historie, auf eine
  Kommandozeile (dort sieht ihn `ps`) oder in ein Log. Container bekommen ihn über
  `--env-file`, nicht über `-e`.
- Er lässt sich nicht rotieren. Wer ihn ändert, macht alle bestehenden Konten und
  Zugangscodes unauffindbar.
- Die Kopie im Passwortmanager ist erst dann eine Sicherung des Pfeffers, wenn sie
  einmal gegen eine echte Sicherung benutzt wurde: Beim Restore-Test (unten) die
  Kopie aus dem Passwortmanager verwenden, nicht die auf dem Server.
- Staging und Produktion haben **verschiedene** Pfeffer. Eine Sicherung aus dem
  Staging lässt sich mit dem Pfeffer der Produktion nicht öffnen, und umgekehrt.

**Sicherung erstellen.** Der Server darf dabei laufen. Jede Datei ist einzeln
atomar; das Werkzeug sieht die Quelle nach dem Kopieren noch einmal an und
verwirft die Sicherung, wenn sich währenddessen etwas geändert hat (drei
Versuche, dann Abbruch mit Meldung — in dem Fall den Server kurz stoppen).

    cd /opt/apps/centric-dienstplanung
    mkdir -p sicherungen && sudo chown 1000:1000 sicherungen && chmod 700 sicherungen
    docker compose run -T --rm --no-deps -v "$PWD/sicherungen:/sicherungen" centric-dp-web \
      node werkzeug/ablage-sicherung.mjs sichern --quelle /data --ziel /sicherungen

`-T` schaltet die Terminalzuteilung ab und ist **Pflicht**, sobald der Aufruf nicht
von einer interaktiven Konsole kommt — aus einem Skript, über SSH ohne Terminal,
aus einer Pipe oder einem Cron-Auftrag. Ohne `-T` bricht `docker compose run` dort
mit „the input device is not a TTY" ab oder hängt. Bei der Staging-Validierung war
das die erste Abweichung zur ursprünglichen Fassung dieses Abschnitts.

Das Ergebnis ist ein Ordner `sicherungen/centric-sicherung-<UTC-Zeit>/`. Er wird
unter `.unfertig-…` aufgebaut und erst am Ende umbenannt; er enthält `daten/`,
`MANIFEST.json` (Dateiliste mit SHA-256), `MANIFEST.sha256` und als Letztes
`FERTIG`. Fehlt `FERTIG`, ist die Sicherung unvollständig. Ein Fehler
(unbekannter Store, beschädigte Datei, geänderte Quelle) beendet das Werkzeug
mit einem Code ungleich 0 und legt keine Sicherung an.

**Aufbewahrung.** Mindestens eine Kopie gehört **außerhalb des VPS** — ein
verlorener Server nimmt sonst die Sicherung mit. Den Ordner als Ganzes kopieren
(`rsync`, `scp`, `tar` — nichts ändern), danach am Zielort prüfen:

    node werkzeug/ablage-sicherung.mjs pruefen --sicherung <Ordner>

Das prüft FERTIG, Manifest, jede Datei nach Größe und Prüfsumme und dass nichts
dabeiliegt, was das Manifest nicht kennt. Täglich sichern, mehrere Stände
behalten, die Sicherungen verschlüsselt ablegen — sie enthalten Personaldaten.

**Wiederherstellen.** Das Werkzeug prüft die Sicherung zuerst vollständig, bricht bei
jedem Befund ab und fasst bis dahin nichts an. Es verlangt den passenden Pfeffer und
lehnt ein Ziel ab, auf dem noch ein Server läuft. Es gibt zwei Wege. Der erste ist
der erprobte (Staging-Validierung, mit Ersatz des Containers und Wiederholung der
fachlichen Prüfungen) und der bevorzugte, weil er nichts überschreibt: Der Rückweg
ist ein Umbenennen.

*Weg 1 — beiseitelegen und in ein neues, leeres `data/` zurückspielen.*

    cd /opt/apps/centric-dienstplanung
    docker compose stop -t 30                      # sauberes Beenden (SIGTERM), Exitcode 0
    ALT="data.vor-wiederherstellung-$(date -u +%Y%m%dT%H%M%SZ)"
    mv data "$ALT"
    sudo install -d -m 700 -o 1000 -g 1000 data    # neu, leer, dem Benutzer node (uid 1000)
    # Frühere Wiederherstellungen mitnehmen (BETRIEB-SICHERUNG §4a), falls vorhanden:
    if sudo test -f "$ALT/.wiederhergestellt.json"; then sudo cp -p "$ALT/.wiederhergestellt.json" data/; fi
    docker run --rm --network none --read-only --user 1000:1000 --cap-drop ALL \
      --security-opt no-new-privileges:true --env-file .env \
      -v "$PWD/sicherungen/centric-sicherung-<Zeit>:/s/sicherung:ro" \
      -v "$PWD/data:/s/ziel" \
      -v "$PWD/zustand:/zustand" -e CENTRIC_ZUSTAND=/zustand <dasselbe-Bild-wie-der-Dienst> \
      node werkzeug/ablage-sicherung.mjs wiederherstellen \
      --sicherung /s/sicherung --ziel /s/ziel --zustand /zustand < /dev/null
    docker compose rm -f -s centric-dp-web         # Container entfernen …
    docker compose up -d --pull never              # … und neu erzeugen, nicht nur neu starten

Dazu:

- Das Bild ist dasselbe wie das des Dienstes (`docker compose images`); bei einer
  Auslieferung per Digest genau dieser Digest. `--pull never` verhindert, dass beim
  Neuerzeugen stillschweigend ein anderes Bild gezogen wird.
- Der Pfeffer kommt über `--env-file .env` in den Container, nie über die
  Kommandozeile. `--network none` heißt: Der Restore kann nichts senden, und das
  Werkzeug findet keinen laufenden Server (das ist der erwartete Zustand).
- `data.vor-wiederherstellung-<Zeit>` ist die Sicherheitskopie des Zustands vor dem
  Eingriff. Sie wird nicht gelöscht, solange nicht alles bestätigt ist (anmelden,
  Betrieb öffnen, Stichproben). Danach entweder verschlüsselt außerhalb des VPS
  archivieren oder bewusst löschen — sie enthält alles, auch Sitzungsdateien und
  Zugangsdaten.
- `.wiederhergestellt.json` ist die fortgeschriebene Liste aller Wiederherstellungen
  dieses Datenverzeichnisses. `wiederherstellen` hängt die neue an; `ablage-pruefen
  --aus-sicherung` lehnt damit Sicherungen aus verworfenen Standfolgen ab. Ohne das
  Übernehmen gingen die früheren Einträge mit dem alten `data/` beiseite. Die Punktdatei
  stört die Prüfung „Ziel leer“ nicht; `cp -p` erhält Besitz (uid 1000) und Modus.
  `sudo test`, weil `data/` dem Benutzer 1000 mit Modus 700 gehört.
- Bricht `wiederherstellen` ab, weil `.wiederhergestellt.json` beschädigt ist (gilt für
  Weg 1 und Weg 2 — auch `--ersetzen` lässt Punktdateien im Ziel stehen): bei gestopptem
  Dienst `sudo mv data/.wiederhergestellt.json "data/.wiederhergestellt.kaputt-$(date -u +%Y%m%dT%H%M%SZ)"`,
  noch lesbare Einträge möglichst von Hand in eine neue Datei übertragen
  (`{"wiederherstellungen":[{"zeit":"…","sicherungErstellt":"…"}]}`, Besitz 1000:1000,
  Modus 600), dann erneut wiederherstellen. Geht das Übertragen nicht, gilt ohne
  Werkzeugprüfung die Regel „für `ablage-pruefen --aus-sicherung` nur Sicherungen nach
  der letzten Wiederherstellung verwenden“ (BETRIEB-SICHERUNG §4a).
- Geht etwas schief: `docker compose stop`, das neue `data/` in `data.fehlgeschlagen-<Zeit>`
  umbenennen, die Sicherheitskopie zurück nach `data/` benennen, **`schluessel-erneuern`
  ausführen** (unten, Pflicht), `up -d`.
- Nach dem Start läuft der tägliche Löschlauf erstmals eine Minute später und danach
  alle 24 Stunden **ab diesem Start**. Seine Uhrzeit wandert also mit jedem
  Neuerzeugen des Containers. Er schreibt den Vermerk `aufraeumen:letzter` neu — das
  ist die einzige Datei in `centric`, die sich von selbst täglich ändert.

*Weg 2 — `--ersetzen` (nur wenn Weg 1 nicht möglich ist).* Ein nicht leeres Ziel wird
nur mit `--ersetzen` angefasst — und auch dann wird nichts gelöscht: Der alte Inhalt
wandert nach `.vor-wiederherstellung-<Zeit>/` im Ziel.

    cd /opt/apps/centric-dienstplanung
    docker compose stop
    docker compose run -T --rm --no-deps -v "$PWD/sicherungen:/sicherungen:ro" centric-dp-web \
      node werkzeug/ablage-sicherung.mjs wiederherstellen \
      --sicherung /sicherungen/centric-sicherung-<Zeit> --ziel /data --ersetzen --ohne-serverpruefung
    docker compose up -d

`CENTRIC_PFEFFER` kommt dabei aus der `.env` des Dienstes, also derselben wie im
Betrieb. Danach anmelden, einen Betrieb öffnen, stichprobenweise Daten ansehen.
Erst wenn alles stimmt, `data/.vor-wiederherstellung-<Zeit>/` von Hand entfernen.

**Was nach einer Wiederherstellung gilt.** Wiederhergestellt wird der Stand der
Sicherung: Was seitdem geschah — auch ein Zugangsentzug, eine Passwortänderung, eine
Sperre — ist zurückgenommen und muss erneut ausgeführt werden. Sitzungen, offene
Einmal-Token und Bremszähler (Klasse C) fehlen bewusst; dadurch kann nichts
wiederaufleben, was nach der Sicherung widerrufen wurde: Ein Konto, eine Sitzung
oder ein Betriebsmerkmal, die erst nach der Sicherung entstanden sind, gibt es
danach nicht, und ihre Merkmale sind wertlos. Der Rückweg zu den Sitzungen ist die
neue Anmeldung.

**Sicherungsschlüssel nach einer Wiederherstellung (Betreiberentscheidung 2026-11-07).**
Nach jeder vollständigen Wiederherstellung gilt KEIN früherer Sicherungsschlüssel mehr,
auch keiner, der im zurückgespielten Stand noch nicht widerrufen war. Die Autorität
dafür liegt außerhalb von `data/`: die Schlüsselepoche in `zustand/` (`CENTRIC_ZUSTAND`,
compose.yml). `zustand/` wird nie gesichert und nie zurückgespielt — auch nicht bei
einer Kopie des ganzen App-Verzeichnisses. Der Server erkennt eine zurückgespielte
Ablage selbst (die Bindung `skbindung` ist in keiner Sicherung) und beginnt eine neue
Epoche; bei Weg 2 erneuert das Werkzeug sie zusätzlich vor dem Tausch (es sieht
`CENTRIC_ZUSTAND`). Wer ein altes `data/` **ohne** das Werkzeug zurückholt (Umbenennen,
Kopie), führt danach bei gestopptem Dienst aus:

    docker compose run -T --rm --no-deps centric-dp-web       node werkzeug/ablage-sicherung.mjs schluessel-erneuern --zustand /zustand --daten /data

**Pflichtschritt nach JEDEM Rollback außerhalb des Werkzeugs** — Snapshot der VM, des
Volumes oder des Dateisystems, `data/` umbenennen oder kopieren, der Rückweg „Geht etwas
schief" oben: bei gestopptem Dienst `schluessel-erneuern` wie oben, erst danach `up -d`.
Vorher mit `docker compose ps` prüfen, dass der Dienst gestoppt ist: Im eigenen Container
von `docker compose run` sieht die Serverprobe des Werkzeugs nur ihren eigenen Loopback und
findet den laufenden Dienst nicht.

**Gewollt:** Fehlt nur die Epochendatei bei vorhandener Bindung (Mount `zustand/` fehlt,
`CENTRIC_ZUSTAND` geändert, Datei gelöscht) oder ist sie beschädigt, beginnt der Server eine
neue Epoche und widerruft sofort und endgültig alle Sicherungsschlüssel. Eine Leitung legt
danach neue an.

**Lücke, ehrlich benannt:** Bringt ein Snapshot `data/` **und** `zustand/` gemeinsam zurück
(VM- oder Volume-Snapshot über beide), passen Epoche und Bindung zueinander; das ist technisch
nicht von einem unveränderten Betrieb zu unterscheiden. Dann schützt nur der Pflichtschritt.
`zustand/` deshalb auf einem Datenträger halten, der nicht mit `data/` zurückgerollt wird, wo
das geht. Ohne Snapshot erkennt der Server eine Kopie, die älter ist als die letzte Erneuerung
der Bindung (beim Start, jede Minute, beim Beenden und vor jedem Widerruf), selbst. Nicht
erkannt wird eine Kopie aus der letzten Minute vor einem Absturz oder SIGKILL.

Danach legt eine Leitung in der App neue Schlüssel an (Sicherung außer Haus →
Sicherungsschlüssel); Automatisierungen werden kontrolliert umgestellt: neuen Schlüssel
eintragen, einen Lauf von Hand prüfen, erst dann den alten Eintrag löschen. Ein alter
Schlüssel bekommt 401 mit `grund: "ablage-wiederhergestellt"`.

**Widerrufene und ersetzte Zugangsdaten nach einem Rücksprung (Betreiberentscheidung E-M6, 2026-11-13).**
Ein Zugangscode, der einmal zurückgezogen, ersetzt, als Ersteinrichtungscode oder als
Erstanmeldecode ohne Person („belegt“) verbraucht oder mit seinem Raum gelöscht wurde,
und ein gesperrter benannter Verwalterschlüssel gelten **nie wieder** — auch nicht nach dem
Zurückspielen einer älteren Sicherung und nicht nach einem Rücksprung auf ein älteres Bild.
Ein mit „angelegt“ eingelöster Erstanmeldecode ist der gewöhnliche Code der ersten Leitung
und bleibt gültig; dass die Ersteinrichtung des Betriebs abgeschlossen ist, überlebt den
Rücksprung ebenfalls. Ausnahme von „Was nach einer Wiederherstellung gilt“ oben: Ein
Zugangsentzug wird durch eine Wiederherstellung **nicht** zurückgenommen. Die Autorität
liegt wie bei der Schlüsselepoche außerhalb von `data/`: das Widerrufbuch
`zustand/zugang-widerrufe.json` (nur Prüfsummen, nie Codes oder Schlüssel; mit einem aus
dem Pfeffer abgeleiteten Siegel), dazu der Anker `widerrufbuch:anker` in `data/` (wird
mitgesichert). Kontosperren und entzogene Mitgliedschaften deckt seit BE-1 ein **eigenes**
Konto-Widerrufbuch ab (siehe unten); seit BE-2 A1 auch, dass ein Konto-Faktor einmal aktiv
war, und eingelöste Wiederherstellungscodes von Konten; seit BE-1 Rest auch **abgelöste
Passwörter** (nur HMAC-Kennung des alten Prüfwerts; ein Konto, das nach dem Rücksprung einen
abgelösten Prüfwert trägt, wird `passwort: null` und meldet sich erst nach Neusetzen wieder an;
Startprotokoll `Passwörter: n abgelöste im Buch, m in der Ablage zurückgesetzt`, bei m > 0
`WARNUNG`). **Nicht** abgedeckt sind abgelöste 2FA-Geheimnisse (BE-2 A2) und einzeln zurückgesetzte Kalenderfeeds (A3) — eine
ältere Sicherung bringt deren alten Stand zurück. Einzelheiten und Matrix:
`docs/acc45/ABNAHME-V4-EM6-ROLLBACK-CODES.md`, `docs/acc45/ABNAHME-V4-BE1-KONTO-WIDERRUFBUCH.md`,
`docs/acc45/ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md`.

- **Immer mit `--zustand` wiederherstellen.** Ohne `--zustand` gibt das Werkzeug nur einen Hinweis aus und bricht
  **nicht** ab; die Widerrufe aus dem Buch werden dann erst vom nächsten Serverstart nachgezogen.
- **Widerrufstand angeben (Weg 1, leeres `data/`, neuer Server):** Das Werkzeug kann an einem leeren Ziel nicht
  erkennen, ob die Bücher aktuell sind, und bricht dann ab. Vorher bei gestopptem Dienst
  `… ablage-sicherung.mjs widerrufstand --zustand /zustand` aufrufen (bzw. die getrennt festgehaltene Marke nehmen) und
  beim Wiederherstellen `--widerrufstand <Marke>` angeben. Ohne verlässlichen Stand: `--ohne-widerrufstand
  <Aktenzeichen>` — dann gilt kein alter Zugang (BETRIEBSHANDBUCH.md §5.2a). Nach `--widerrufstand` startet der
  Server gesperrt bis `widerrufstand-freigeben` mit der jüngsten Kopie außer Haus (BETRIEBSHANDBUCH.md §5.2a).
- **Mit `--zustand` wiederherstellen** (Weg 2 über `docker compose run` sieht
  `CENTRIC_ZUSTAND=/zustand` von selbst; bei Weg 1 `-v "$PWD/zustand:/zustand"
  -e CENTRIC_ZUSTAND=/zustand` ergänzen). Das Werkzeug übernimmt dann vor dem Tausch alles,
  was die bisherige Ablage gesperrt oder abgeschlossen kennt, ins Buch, sperrt alles, was
  im Buch steht, in der zurückgespielten Kopie (Codes, Verwalterschlüssel), legt fehlende
  Marken der Ersteinrichtung und Regime-Marken (PR #281) für jeden Betrieb der Kopie an und
  vermerkt die Wiederherstellung im Buch. Läuft auf der
  Ablage noch ein Server (Prozesssperre `.prozess`), lehnt es ab — auch mit
  `--ohne-serverpruefung`. Ohne `--zustand` sperrt erst der Server **dieser oder einer
  neueren Fassung** beim Start nach.
- **Bild-Rücksprung:** Ein älteres Bild kennt das Buch nicht, wohl aber `gesperrt`.
  Daher: Daten mit dem Werkzeug **dieser** Fassung und `--zustand` zurückspielen (oder
  diese Fassung einmal starten), **erst dann** auf das ältere Bild zurück. Nie mit dem
  Werkzeug eines älteren Bildes wiederherstellen und gleich das ältere Bild starten — dann
  lebt ein widerrufener Code wieder auf (Gegenprobe im Test).
  **Widerrufstand-Sperre (P0):** Bei offener Sperre (`ALARM Widerrufstand`, `zustand/widerrufstand-sperre.json` ohne
  `freigabe`) gilt: **kein Zurückrollen auf ein Abbild vor dem Rücksprungschutz**; erst freigeben (BETRIEBSHANDBUCH.md §5.2a).
  Betrieben wird nur mit einem Abbild, das den Rücksprungschutz trägt.
- **Widerruf und Buch:** Ein Widerruf wirkt sofort in `data/` (Sperre, Sitzungen enden),
  erst danach wird das Buch geschrieben. Antwortet die App mit „Widerruf wirksam,
  Widerrufbuch nicht beschrieben“ oder meldet `/gesund` die Prüfung `widerrufbuch`:
  Mount und Rechte von `zustand/` prüfen und den Dienst neu starten — der Start holt den
  Eintrag nach. Bei einer Raumlöschung mit nicht
  schreibbarem Buch werden die Codes dennoch gelöscht und als Nachtrag `widerrufbuch:nachtrag` in
  `data/` (und im Speicher) festgehalten; Start, nächster Widerruf und das Werkzeug mit
  `--zustand` tragen ihn ins Buch ein (das Werkzeug liest ihn vor dem Tausch aus der aktuellen
  Ablage). Ohne `--zustand` zurückgespielt, sind die gelöschten Codes wieder gültig.
- **Fail-closed:** Ist das Buch beschädigt, verändert, mit anderem Pfeffer gesiegelt,
  gehört es zu einer anderen Ablage (Ankerkennung) oder fehlt es, obwohl `data/` einen
  Anker trägt, gilt **kein** Zugangscode (Anmeldung, laufende Code-Sitzungen und
  Kalenderfeeds aus Codes 503) und kein benannter Verwalterschlüssel; Startprotokoll
  `WARNUNG Widerrufbuch … gilt kein Zugangscode`; das Werkzeug fasst nichts an.
  Kontoanmeldung und der Ursprungsschlüssel bleiben. Sagt die Warnung dagegen „Das Buch ist
  prüfbar … Die Ablage ist aber NICHT nachgezogen“, bleibt abgewiesen, was im Buch steht;
  vor einem Rücksprung auf ein älteres Bild die Ursache beheben und neu starten.
- **Sichern (BE-3, 2026-11-14):** `zustand/zugang-widerrufe.json`, `zustand/konto-widerrufe.json` und `zustand/loeschungen.json` (Löschbuch, S-4) sind bewusst
  NICHT in der Ablagesicherung. Sie sichert ein **eigener, stündlicher Job**
  (`deploy/sicherung/widerrufbuch-sicherung.sh`, eigene Konfiguration `widerrufbuch.env`, eigenes restic-Repository,
  eigene Sperre; Einrichtung `docs/BETRIEB-SICHERUNG.md` §7). Er prüft vor jeder Sicherung die Siegel der Bücher (Codes, Konten, Löschbuch) und ob das
  Buch alles enthält, was die letzte Sicherung kannte; danach `restic check`, Snapshot-Liste und Rückholung
  (bytegleich, Siegel gültig). Ergebnis in `widerrufbuch-status.json` (keine Geheimnisse); `/gesund` warnt
  (Prüfung `widerrufbuchsicherung`, `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`) bei gescheitertem Lauf, älter als
  3 Stunden, ungesicherter Änderung nach 90 Minuten oder erkanntem Rücksprung — **nur Warnung, keine
  Anmeldesperre**. Das produktive Speicherziel, seine Zugangsdaten und ein kostenpflichtiger Dienst brauchen die
  Freigabe des Betreibers; bis dahin gilt die Handkopie wie bisher (nach jedem Widerruf, mindestens täglich).
- **Ablösebuch einschalten (`CENTRIC_ABLOESEBUCH=true`, Review W13 B1/B2) — PFLICHT vorher:**
  `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS=/zustand/sicherung-status/widerrufbuch-status.json` in der `.env` (**kein** zusätzlicher Mount:
  die Härtung erlaubt nur `data` und `zustand`; „Statusbereitstellung“ unten), und der Job `widerrufbuch-sicherung.sh` ist mindestens
  einmal gelaufen (er legt die Projektion und `widerrufbuch-letzte/` im Zustandsverzeichnis ab). Fehlt die Variable,
  fehlt die Kopie oder ist sie nicht prüfbar, antwortet das Ablösebuch **503** (kein Zweitfaktor-Login, keine
  Faktoränderung) und `/gesund` meldet `widerrufbuchsicherung` kritisch — nie ein stilles Durchlassen. Zusätzlich merkt
  sich der Server die höchste gesehene Eintragszahl je Buch in der Ablage (`widerrufbuch:hoechststand`); ein Zustand
  mit weniger Einträgen gilt als Rücksprung.
- **Statusbereitstellung (18.12.2026):** Job (`widerrufbuch-sicherung.sh`) und Probe (`widerrufbuch-probe.sh`) veröffentlichen nach jedem Lauf
  eine **gesiegelte Projektion** ihres Status in `zustand/sicherung-status/` (`widerrufbuch-status.json`, `widerrufbuch-probe-status.json`,
  `widerrufbuch-letzte/` mit den Kopien der Bücher und `kopien.json`). Die Projektion enthält nur Zeitstempel, Ergebnis, Schritt, Code,
  Snapshot-Kennung, Zähler und die Kennung des Repositorys; kein Host, kein Bild, keine Pfade. Das Siegel (HMAC, Schlüssel aus
  `CENTRIC_PFEFFER`) setzt das Werkzeug des Produktionsbildes. In der Auslieferung zählt nur, was gültig gesiegelt ist; fehlt, veraltet oder
  verändert: fail-closed (Ablösebuch und Verlustweg 503, `/gesund` warnt mit Grund `status-siegel`, `probe-siegel`, `status-alt` …). Voraussetzung auf
  dem Host: `CENTRIC_PROD_IMAGE` in `widerrufbuch.env` auf das Bild mit diesem Werkzeug stellen, die Skripte aktualisieren. Grenzen und
  Ablauf: `docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md`.
- **Zurücklegen heißt VEREINIGEN, nie ersetzen.** Eine Kopie wird nie über `zustand/` kopiert, sondern bei
  gestopptem Dienst vereinigt — die Bücher enthalten nur Einschränkungen, mehr Einträge heißen nie mehr Zugang:

      restic -r <Repository> restore latest --tag widerrufbuch --target /tmp/wb-kopie   # (Host)
      docker compose run -T --rm --no-deps -v /tmp/wb-kopie:/kopie:ro centric-dp-web \
        node werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen --zustand /zustand --kopie /kopie --daten /data

  Das Werkzeug prüft jedes Siegel (Pfeffer) und die Herkunft (gemeinsame Kennung, Anker in `data/`), verweigert
  eine manipulierte, fremde oder gekürzte Kopie und ein beschädigtes aktuelles Buch (nichts angefasst), hebt beide
  Eingaben unter `zustand/vereinen-sicherung/<Zeit>/` auf, schreibt atomar neu gesiegelt und entfernt nie einen
  Eintrag; ein zweiter Lauf schreibt nichts. **Hostverlust:** Kopie zurückholen und in einem Schritt mit
  `wiederherstellen … --zustand /zustand --widerrufbuch-kopie /kopie` zurückspielen — das Buch entsteht aus der
  Kopie. **Schnappschuss über `data/` UND `zustand/`** (älterer, gültig gesiegelter Stand, früher Restrisiko R-1):
  der Server bemerkt das nicht, der Job meldet `ruecksprung` (Exit 3), sichert dann **nicht** und `/gesund` warnt,
  bis `widerrufbuch-vereinen` mit der letzten Sicherung gelaufen ist. Ohne Buch gilt kein Code — es gibt keine Hintertür.
- **Kein Buch mehr vorhanden** (Server neu, keine Kopie): bei gestopptem Dienst bewusst

      docker compose run -T --rm --no-deps centric-dp-web \
        node werkzeug/ablage-sicherung.mjs widerrufbuch-neu --zustand /zustand --daten /data \
        --ohne-widerrufstand <Aktenzeichen>

  Genau eine Entscheidung ist anzugeben: `--ohne-widerrufstand` (kein alter Zugang gilt, Freigabe je Person) oder
  `--alte-zugaenge-freigeben` (alte Zugänge gelten wieder). BETRIEBSHANDBUCH.md §5.2a. Für einen neuen Server ist der
  Weg `wiederherstellen … --zustand /zustand --ohne-widerrufstand <Aktenzeichen>`.

  Das übernimmt alles in `data/` Gesperrte; was **nur** im verlorenen Buch stand
  (Widerruf nach der Sicherung), ist danach nicht mehr geschützt → diese Codes und
  Verwalterschlüssel von Hand erneut zurückziehen. Ein vorhandenes oder beschädigtes Buch
  ersetzt der Befehl nie.
- **Konto-Widerrufbuch (BE-1):** `zustand/konto-widerrufe.json` (eigene Datei, eigenes Siegel,
  Anker `kontowiderrufbuch:anker` in `data/`) hält gesperrte Konten und entzogene
  Mitgliedschaften (Mindestgeneration je Konto×Raum) — nur HMAC-Kennungen, keine Namen,
  Adressen oder Räume. Dieselben Regeln wie oben: Werkzeug mit `--zustand` zieht in der
  Kopie nach (Konto `gesperrt`, Lauf angehoben, Mitgliedschaft `entzogen`), der Start dieser
  Fassung ebenso; `/gesund` meldet `kontowiderrufbuch`. Beschädigt/fremd/fehlend bei Anker:
  **kein Konto-Zugang** (Anmeldung mit Passwort, Betriebsauswahl, Konto-Sitzungen, Feeds aus
  Konten: 503), Zugangscodes bleiben. Getrennt sichern wie das Buch der Codes (derselbe BE-3-Job). Verloren und
  keine Kopie: bei gestopptem Dienst `node werkzeug/ablage-sicherung.mjs kontowiderrufbuch-neu
  --zustand /zustand --daten /data --ohne-widerrufstand <Aktenzeichen>` (sammelt aus `data/`; was nur im verlorenen Buch stand,
  danach von Hand erneut sperren bzw. entziehen).
- **Zweiter Faktor von Konten (BE-2 A1):** Im selben Konto-Widerrufbuch stehen (nur als HMAC-Kennung) Konten, deren
  Faktor einmal **aktiv** war, und eingelöste Wiederherstellungscodes. Fehlt einem solchen Konto nach dem Rücksprung der
  Faktor, ersetzt das Werkzeug (`--zustand`) bzw. der Start ihn in `data/` durch einen **gesperrten Platzhalter** (kein
  Geheimnis wird zurückgelegt): Anmeldung **403** „zweiter Faktor fehlt im wiederhergestellten Datenstand“, keine
  Neueinrichtung mit dem Passwort. Ein eingelöster Code wird in `data/` als verbraucht vermerkt und abgewiesen.
  Ausgabe lesen: `Zweiter Faktor (BE-2 A1): … n Pflicht-Faktoren fehlen in der Sicherung und sind gesperrt` /
  Startprotokoll `WARNUNG Konto-Widerrufbuch: n Konto/Konten mit Pflicht-Faktor ohne Faktor`. Ist n > 0: **zuerst eine
  jüngere Sicherung suchen, die den Faktor enthält, und diese mit `--zustand` zurückspielen** (dann gilt die Anmeldung
  mit Code aus der App wieder). Gibt es keine: Es gibt bewusst keinen Freischaltweg (kein Werkzeug, keine Route); die
  Leitung lädt die Person mit neuer Adresse neu ein, das alte Konto bleibt gesperrt; Vorgang in
  `betrieb-protokoll.log` vermerken. Ein Offline-Werkzeug dafür ist eine offene Betreiberentscheidung
  (`docs/acc45/ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md` §6.2). Immer erst diese Fassung starten, dann ein älteres Bild.
- **Restore-Test mit `--zustand`:** Gesperrte Konten und Verwalterschlüssel, der Anker
  und wiederhergestellte Marken weichen dann gewollt vom Manifest ab (die Ausgabe nennt die
  Zahlen). Für den Datei-für-Datei-Vergleich ohne `--zustand` zurückspielen, wie in der
  Probe (`deploy/sicherung/wiederherstellung-probe.sh`) — die Probe übt das Widerrufbuch
  deshalb nicht; das prüft `npm run pruefung:em6-rollback-codes`.

**Restore-Test.** Eine Sicherung, die nie zurückgespielt wurde, ist keine. Mindestens
vierteljährlich, und nach jeder Änderung an Ablage oder Konten: in einen leeren
Ordner zurückspielen (nicht in `data/`) und dort ansehen.

    mkdir -p restore-test && sudo chown 1000:1000 restore-test
    docker compose run -T --rm --no-deps \
      -v "$PWD/sicherungen:/sicherungen:ro" -v "$PWD/restore-test:/restore" centric-dp-web \
      node werkzeug/ablage-sicherung.mjs wiederherstellen \
      --sicherung /sicherungen/centric-sicherung-<Zeit> --ziel /restore --ohne-serverpruefung
    # BE-1: Kopien (nie die Originale) der beiden Widerrufbücher (Konto und Codes) für den Test-Server;
    # das Löschbuch zustand/loeschungen.json kopiert dieser Test NICHT mit (der Befehl hier ist so gewollt belassen; wer das Löschbuch im Test braucht, kopiert es zusätzlich)
    mkdir -p restore-test-zustand && sudo cp -p zustand/konto-widerrufe.json zustand/zugang-widerrufe.json restore-test-zustand/ \
      && sudo chown -R 1000:1000 restore-test-zustand && sudo chmod 700 restore-test-zustand
    docker run --rm -p 127.0.0.1:3001:3000 --env-file .env \
      -e CENTRIC_DATEN=/data -v "$PWD/restore-test:/data" \
      -e CENTRIC_ZUSTAND=/zustand -v "$PWD/restore-test-zustand:/zustand" \
      "ghcr.io/rinats-png/dienstplaner@$(sed -n 's/^IMAGE_DIGEST=//p' .env)"

(Dasselbe Bild wie der Dienst, per Digest aus der `.env` — nie `latest`: das lokale
`latest` auf dem VPS ist ein altes, gesperrtes Bild.)

Die Sicherung trägt den Anker des Konto-Widerrufbuchs (BE-1), `zustand/` ist aber nie darin.
Ohne die Kopie des Buchs antwortet die Kontoanmeldung des Test-Servers gewollt mit 503
(fail-closed: ein Rücksprung ohne Buch ließe gesperrte Konten wieder aufleben). Bei Verlust des
Servers dasselbe mit der getrennt gesicherten Kopie (siehe Konto-Widerrufbuch oben).

Gegen `127.0.0.1:3001` (SSH-Tunnel) anmelden und einen Betrieb öffnen; danach
Container beenden und `restore-test/` sowie `restore-test-zustand/` löschen.

Ein Restore, der nicht gegen die Sicherung verglichen wurde, ist nicht geprüft.
Belastbar ist der Vergleich Datei für Datei: Jede Datei unter `daten/` der Sicherung
muss im Ziel denselben SHA-256 haben, und im Ziel darf nichts liegen, was die
Sicherung nicht kennt. Wer die aktive Ablage mit der Sicherung vergleicht, muss
erklärbare Abweichungen kennen und nur diese zulassen: den Löschlauf-Vermerk
`aufraeumen:letzter`, neue Protokolleinträge (das Protokoll hängt nur an) und die
nicht gesicherten Laufzeitdaten (Sitzungen, Bremszähler, Einmal-Token). Jede andere
Abweichung ist ein Befund. Der Ablauf der Werkzeuge selbst ist
mit `npm run pruefung:sicherung-ablage` automatisch geprüft (Konto, Mitgliedschaft,
Betrieb, Anmeldung und Betriebsauswahl nach der Wiederherstellung).

**Als root wiederherstellen** (nicht über `docker compose run`): danach
`chown -R 1000:1000 data`, sonst kann der Container nicht schreiben.

### 5.5 Staging auf dem VPS (ohne Domain, ohne Caddy)

Bevor eine Änderung in die Produktion geht, läuft dasselbe Bild auf einem eigenen
Staging neben der Produktion — nicht öffentlich erreichbar. So wurde es in der
technischen Staging-Validierung betrieben:

| | Produktion | Staging |
|---|---|---|
| Verzeichnis | `/opt/apps/centric-dienstplanung` | `/opt/apps/centric-staging` |
| Dienst / Container | `centric-dp-web` | `centric-staging-web` |
| Compose-Projekt | `centric-dienstplanung` | ein eigener Name, nie derselbe |
| Ablage | `./data` | `./data`, eigene Daten |
| Pfeffer | der der Produktion | **ein eigener**, nie der der Produktion |
| Netz | `proxy` | `proxy` (nur Mitglied), keine Port-Bindung |
| Erreichbarkeit | über Caddy | nur aus dem Netz `proxy` oder per `docker exec` |

Regeln, die sich bewährt haben:

- **Eigener Dienstname und eigener Alias im Netz `proxy`.** Zwei Container mit demselben
  Namen oder Alias im selben Netz lassen den Namen auf den falschen Container
  auflösen. Der Projektname muss sich ebenfalls unterscheiden, sonst übernimmt
  `docker compose` Container der Produktion.
- **Bild per Digest** in der `compose.yml`, Start mit `docker compose up -d --pull never`.
  Ein Update ist dann der bewusste Austausch des Digests, ein Rollback der Austausch
  zurück — wie in der Produktion nur auf Digests, die `digest-pruefen.sh` zulässt
  (Schritt 3).
- **Container erneuern heißt neu erzeugen**: `docker compose rm -f -s <Dienst>` und
  `up -d --pull never`. Ein Neustart prüft weder die Konfiguration noch das Bild.
- **`docker compose config` zeigt aufgelöste Werte, also Secrets.** Zum Prüfen der
  Konfiguration `docker compose config --no-env-resolution` benutzen und die Ausgabe
  nicht weitergeben.
- **Prüfungen laufen im Container:** `docker exec -i centric-staging-web node
  --input-type=module -` mit dem Skript über die Standardeingabe, oder `docker run`
  mit `--network proxy`. Kein DNS, kein Caddy, kein Port, bis das ausdrücklich
  freigegeben ist.
- **Eigene Daten:** Testkonten mit `example.org`-Adressen, nie ein Abzug aus der
  Produktion. Sicherung und Wiederherstellung wie in 5.4, mit dem Dienstnamen des
  Staging.
- **Die Produktion wird nicht angefasst.** Vor und nach jedem Schritt die Referenzen der
  Produktion vergleichen (Startzeit, Neustartzähler, Health der Container, `/gesund`).

### 5.6 Offene Entscheidungen zur Aufbewahrung

- **`stufe:` (Eskalationsgedächtnis der Anmeldebremse, Speicher `centric-takt`).** Wer
  wiederholt an der Anmeldung scheitert, wartet jedes Mal doppelt so lange; die
  erreichte Stufe steht in `stufe:<Art>:<Kennung>` und bleibt heute bis zu einer
  erfolgreichen Anmeldung bestehen — unbegrenzt. Der Aufräumlauf für Sitzungen und
  Bremszähler (Phase A.1) lässt sie **ausdrücklich unangetastet**: Eine Frist wäre
  keine Aufräumregel, sondern eine Sicherheitsentscheidung (kürzere Frist erleichtert
  einen langsamen Angriff, unbegrenzte Aufbewahrung kostet nur einen kleinen
  Datensatz je Ziel). Sie ist offen und wird getrennt entschieden, bevor die
  Datenmenge der Bremse eine Rolle spielt.

### 5.7 Sitzungen: Abmelden, Aktivität und was beim Ausrollen geschieht

- **Abmelden beendet die Arbeit dieses Geräts.** Eine Arbeitssitzung (das Betriebsmerkmal
  im Kopf `authorization`), die aus einem Konto entstand, hängt an der Account-Sitzung, mit der
  der Betrieb geöffnet wurde. Nach `POST /api/account/abmelden` gilt dieses Merkmal nicht mehr;
  jedes weitere Öffnen braucht eine neue Anmeldung. Ein **zweites Gerät** desselben Kontos hat
  eine eigene Account-Sitzung und bleibt angemeldet und arbeitsfähig. Sperre, Passwortwechsel
  (Epoche) und Entzug einer Mitgliedschaft wirken weiter für alle Geräte des Kontos.
- **Aktivität hält den Login-Kontext am Leben.** Wer im Betrieb arbeitet, verlängert damit auch
  seine Anmeldung: Dreißig Minuten ohne jede Anfrage beenden beides, dreißig Minuten nur Arbeit
  im Betrieb beenden nichts. Die Arbeitssitzung läuft nie länger als ihre Anmeldung (zwölf
  Stunden ab der Anmeldung); die Antwort beim Öffnen nennt dieses gekappte Ende.
- **Beim Ausrollen** gelten Konto-Arbeitssitzungen aus der Zeit davor als ungültig (kein Übergangsmodus): Wer
  gerade in einem Betrieb arbeitet, bekommt „Nicht angemeldet" und muss ihn neu öffnen. Das betrifft nur
  Sitzungen aus Konten; Sitzungen aus einem Zugangscode (und Sicherungsschlüssel) bleiben unberührt. Vor dem
  Ausrollen auf eine Umgebung ausdrücklich bestätigen, ob dort schon Konten angemeldet arbeiten; erst dann
  ausrollen.
- **Zurückrollen auf ein älteres Bild:** Das ältere Bild kennt die Bindung nicht und prüft eine Arbeitssitzung
  nur nach seinen eigenen Regeln. Vor einem Zurückrollen nach der Einführung der Bindung deshalb alle
  Arbeitssitzungen beenden: die Dateien `t:…` in `centric-sitzungen` und alles in `centric-accountsitzungen`
  sind flüchtig und lassen sich entfernen, ohne dass etwas verloren geht außer den laufenden Anmeldungen. Die
  Sicherungsschlüssel `sk:…` im selben Speicher dürfen dabei NICHT mit gelöscht werden.
- **Aufräumen.** Der tägliche Löschlauf (derselbe, der abgelaufene Testbetriebe entfernt; mit
  `CENTRIC_AUFRAEUMEN=aus` ist er insgesamt abgeschaltet) räumt jetzt auch abgelaufene Sitzungen und
  Zähler der Anmeldebremse weg: Account-Sitzungen, Arbeitssitzungen, deren Aktivität und Marker sowie
  Zählfenster und Sperren der Bremse, deren Zeit vorbei ist. Er ist vorsichtig: Es muss eindeutig
  abgelaufen sein und eine Stunde Karenz verstrichen; Dateien, die er nicht lesen kann oder nicht
  versteht, bleiben liegen. Nie angefasst werden Sicherungsschlüssel, das Protokoll und `stufe:` (siehe
  5.6). Was er getan und was er liegen gelassen hat, steht im Vermerk `aufraeumen:letzter` unter
  `sitzungen`. Diese Speicher gehören zur flüchtigen Klasse und sind nicht Teil der Sicherung.

### 5.8 Öffentliche Selbstregistrierung — vorerst aus

Die drei Pfade der Selbstregistrierung sind öffentlich erreichbar, aber **standardmäßig
abgeschaltet**:

| Pfad | Zweck | Ohne Schalter |
|---|---|---|
| `POST /api/registrierung` | Adresse angeben; legt ein eingeladenes Konto und ein Bestätigungstoken an und verschickt die Mail | 404 `nicht-verfuegbar` |
| `POST /api/registrierung/verifizieren` | Bestätigungslink einlösen | 404 `nicht-verfuegbar` |
| `POST /api/registrierung/passwort` | erstes Passwort setzen | 404 `nicht-verfuegbar` |

Die Absage kommt vor allem anderen: vor der Herkunftsprüfung, dem Rumpf, der Bremse und dem
Protokoll. Ohne Schalter entsteht unter `CENTRIC_DATEN` **keine einzige Datei** — kein Konto,
kein Token, kein Zählerstand, kein Protokolleintrag —, und es geht keine Mail hinaus.

An ist der Schalter nur bei genau `CENTRIC_PUBLIC_REGISTRATION=true`. `false`, ein fehlender
Wert und alles andere (`TRUE`, `1`, `yes`, Leerzeichen …) lassen ihn aus.

**Nicht betroffen** sind die Account-Pfade unter `/api/account/*` (Anmelden mit vorhandenem
Konto, Sitzungsstand, Mitgliedschaften, Betrieb öffnen, Abmelden). Sie legen kein Konto an und
setzen ein bestehendes Konto bzw. eine Sitzung voraus. Ebenfalls unberührt bleiben der
Zugangscode-Weg (`/api/anmelden`) und der bisherige Selbststart (`/starten`), der Zugangscodes
ausgibt — Letzterer hat seit `CENTRIC_SELBSTSTART` einen eigenen Schalter (Vorgabe aus, siehe
`docs/SELBSTSTART-SCHALTER.md`).

**Erst einschalten, wenn das Account-Onboarding steht.** Voraussetzungen:

1. Mailanbieter eingerichtet und `RESEND_API_KEY` gesetzt.
2. Absenderdomain bei Resend verifiziert, `CENTRIC_ABSENDER` gesetzt (SPF/DKIM).
3. `CENTRIC_BASIS` zeigt auf die öffentliche Adresse; die Links in der Mail führen dorthin.
4. End-to-End-Test auf Staging: Registrierung → Mail kommt an → Link → Passwort → Anmeldung →
   Betrieb öffnen.
5. Aufräumen abgebrochener Registrierungen: eingeladene Konten, deren Bestätigung nie kam,
   werden nach einer Frist entfernt. Das gibt es heute noch nicht.
6. Datenschutzerklärung und Rechtstexte decken die Selbstregistrierung ab; die Oberfläche bietet
   den Weg an.

---

## Schritt 6 — Bevor zahlende Kunden echte Personaldaten eingeben

Das ist keine technische Liste, und sie lässt sich nicht durch eine
Auslieferung erledigen.

1. **Rechtstexte gegen den Produktivstand prüfen und freigeben.** Der Bestand
   liegt auf dem eigenen VPS bei IONOS (Spanien/EU); AV-Vertrag,
   Verarbeitungsverzeichnis und Datenschutzhinweise in `rechtliches/` nennen
   IONOS SE samt Unterauftragsverarbeitern nach Anhang 2 (Arsys, Acronis,
   1&1 Mail & Media, Open-Xchange) sowie den eingerichteten SMTP-Mailweg über
   IONOS (Resend als „nicht eingesetzt“ markiert). Sie beschreiben den Zustand,
   nicht das Vorhaben — vor Echtdaten sind die Angaben gegen die aktuelle
   Produktivkonfiguration mit Beleg abzugleichen (u. a. `B-02`).
2. **Rechtstexte anwaltlich prüfen lassen** und die `[BEISPIEL-…]`-Angaben
   ersetzen — siehe `rechtliches/PLATZHALTER.md`.
3. **Betriebsrat beteiligen** nach § 87 Abs. 1 Nr. 6 BetrVG. Das betrifft
   vor allem Zeiterfassung und Standortprüfung beim Stempeln.
4. **AV-Vertrag mit jedem Kunden schließen**, bevor dieser echte
   Beschäftigtendaten einspielt.
5. **Sichtbarkeit des Vorrats (verbindlicher Stand: öffentlich).**
   `rinats-png/dienstplaner` steht auf `visibility: public` und bleibt öffentlich.
   Ein Geheimnis liegt nicht darin — alle Werte kommen aus der Umgebung, und der
   Secret-Scan läuft bei jedem Push. Öffentlich ist damit auch die
   Sicherheitsarchitektur lesbar: Bremsschwellen, Sitzungsdauern,
   Rechtetabellen. Das ist eine bewusste Entscheidung, keine Panne (Stand
   App #36 / Website #22 @ `ec47db332`).
