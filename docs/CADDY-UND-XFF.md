# Caddy und X-Forwarded-For

Stand 2026-11-02 (WP-32). Grundlage: Quelltext dieses Repositorys. Die
laufende Caddy-Konfiguration auf dem VPS (`/opt/proxy/Caddyfile`,
`/opt/proxy/sites/app.centric-dienstplanung.de.caddy`) wurde **nicht**
gelesen — kein Zugriff auf den VPS in diesem Arbeitspaket. Aussagen über
den laufenden Caddy sind deshalb Bedingungen, keine Befunde.

> **Nachtrag WP-32b:** B-XFF-1 ist behoben. Abschnitte 1–3 beschreiben den
> Stand **vor** WP-32b und bleiben als Begründung stehen. Was jetzt gilt und
> was beim Ausliefern **Pflicht** ist: Abschnitt 7.

## 1. Wie der Server die Herkunft bestimmt (vor WP-32b)

| Stelle | Was passiert |
|---|---|
| `server.mjs`, `webRequest()` | Übernimmt alle Köpfe der Anfrage. Setzt `x-forwarded-for` auf `req.socket.remoteAddress` **nur, wenn der Kopf fehlt**. Ein mitgeschickter Kopf bleibt unverändert. |
| `server/lib/schutz.mjs`, `herkunft()` | Nimmt den **ersten** Eintrag von `x-forwarded-for`. |
| `server/lib/schutz.mjs`, `kennung()` | Ohne Sitzung: `a:<Prüfsumme der Herkunft>`. Diese Kennung zählt die Bremse je Herkunft, die Notbremse, und sie steht gekürzt im Protokoll. |

Es gibt **keine** Einstellung, welchen Absendern der Server
`x-forwarded-for` glaubt — kein `CENTRIC_VERTRAUTE_PROXYS` oder
Vergleichbares (gesucht in `server/`, `server.mjs`, `deploy/`, allen
Dokumenten). Der Server vertraut dem Kopf ungeprüft, von jedem Absender.

## 2. Kann ein Client X-Forwarded-For fälschen?

### Über Caddy, wie vorgesehen

Caddy (ab 2.5) verwirft ein mitgeschicktes `X-Forwarded-For`, wenn der
Absender nicht in `trusted_proxies` steht, und setzt die Adresse des
Gegenübers ein. Ohne `trusted_proxies` ist der erste — und einzige —
Eintrag beim Server also die echte Client-Adresse. **Dann ist der Kopf nicht
fälschbar.**

Das gilt nur unter drei Bedingungen, die sich ohne Blick auf den VPS nicht
bestätigen lassen:

1. Caddy ist 2.5 oder neuer.
2. In den globalen Optionen steht **kein** `trusted_proxies`, das
   Internet-Adressen abdeckt (`0.0.0.0/0`, oder ein CDN-Bereich, über den
   auch andere Kunden senden können).
3. Die Site setzt `X-Forwarded-For` nicht selbst aus einem Wert, den der
   Client bestimmt (etwa `header_up X-Forwarded-For {http.request.header.X-Forwarded-For}`).

Ist (2) verletzt, **hängt** Caddy an: `X-Forwarded-For: <vom Client>, <echt>`.
`herkunft()` nimmt den ersten Eintrag — also den des Clients.

### Am Proxy vorbei

| Weg | Fälschbar? |
|---|---|
| Aus dem Internet direkt auf Port 3000 | Nein, solange `deploy/compose.yml` keinen Port veröffentlicht (heute so). |
| Aus einem anderen Container im Docker-Netz `proxy` | **Ja.** Jeder Container dort erreicht `centric-dp-web:3000` direkt und kann jeden Kopf setzen. |
| Staging (BEREITSTELLUNG.md 5.5, „nur aus dem Netz proxy“) | **Ja**, aus demselben Grund. |
| Entwicklung, Prüfungen (`node server.mjs` mit offenem Port) | **Ja.** |

### Was eine Fälschung bewirkt

Wer `X-Forwarded-For` bestimmt, bekommt für jeden Wert einen frischen
Zähler. Damit sind **umgehbar**: die Bremse je Herkunft aller Arten
(`anmelden`, `einrichten`, `registrierung`, `starten` …) samt steigender
Sperre, und die Notbremse je Herkunft.

**Nicht umgehbar** bleiben die Dimensionen, die nicht an der Herkunft
hängen: `WEITERE.*.ziel` (je Betrieb bzw. je Adresse), `WEITERE.*.gesamt`,
`NOTGRENZEN.*.gesamt`, die Zählung je Sitzung (`kennung()` mit Sitzung) und
die neue Zwei-Faktor-Bremse **je Verwalterschlüssel** (WP-32, siehe unten).
Sie deckeln den Schaden, ersetzen die Grenze je Herkunft aber nicht: Ein
gezielter Angriff auf einen einzelnen Betriebscode bliebe unter
`anmelden.ziel` (40 je 5 Minuten), ein verteilter unter `gesamt`.

## 3. Befund

**B-XFF-1 (mittel, behoben in WP-32b, Abschnitt 7):** Der Anwendungsserver vertraut `X-Forwarded-For`
ungeprüft und nimmt den ersten (am leichtesten zu fälschenden) Eintrag.
Ein Proxy-Netz-Vertrauen gibt es nicht. Hinter einem Caddy in der
Grundeinstellung ist das unschädlich; jeder Absender im Netz `proxy` und
jede künftige `trusted_proxies`-Zeile macht die Herkunftsbremse umgehbar.

Nicht in WP-32 behoben — `server/lib/schutz.mjs` (`herkunft()`) und
`server.mjs` gehören einem anderen Arbeitspaket. Empfohlene Änderung dort:

1. Neue Variable `CENTRIC_VERTRAUTE_PROXYS` (Liste von Adressen/CIDR, z. B.
   das Subnetz des Netzes `proxy` oder genau die Adresse des
   Caddy-Containers).
2. In `webRequest()`: Ist `req.socket.remoteAddress` nicht vertraut, wird
   ein mitgeschicktes `x-forwarded-for` **verworfen** und durch
   `remoteAddress` ersetzt. Ist er vertraut, bleibt der Kopf.
3. In `herkunft()`: den **letzten** Eintrag nehmen (den der vertraute Proxy
   angehängt hat), nicht den ersten.
4. Ohne gesetzte Variable: niemandem vertrauen (fail-closed). Für den
   heutigen Betrieb heißt das: Variable in `.env` setzen (seit WP-32b: nur
   Caddys feste Adresse, Abschnitt 7), **bevor** die Änderung ausgeliefert wird — sonst zählt die Bremse
   alle Anfragen unter der Adresse des Caddy-Containers.
5. Prüfung: Anfrage mit gefälschtem Kopf von nicht vertrauter Adresse →
   Zähler unter `remoteAddress`; von vertrauter Adresse → letzter Eintrag.

## 4. Was diese Vorlage dagegen tut

`deploy/caddy/Caddyfile.vorlage`:

- **kein** `trusted_proxies` (Begründung als Kommentar bei den globalen
  Optionen),
- `header_up X-Forwarded-For {remote_host}`: Caddy überschreibt den Kopf mit
  der Adresse seines unmittelbaren Gegenübers — unabhängig davon, ob später
  jemand `trusted_proxies` einträgt. Der Server sieht dann genau einen
  Eintrag, und „erster“ und „letzter“ sind derselbe.
- Sicherheitsköpfe nur ergänzend (`?`), weil `server.mjs` sie bereits
  setzt, einschließlich der CSP.

Damit ist der Weg **über Caddy** fest, unabhängig von der Caddy-Version ab
2.7. Der Weg **am Proxy vorbei** bleibt offen, bis B-XFF-1 im Server
behoben ist.

## 5. Zwei-Faktor und XFF

Die Zwei-Faktor-Bremse (`GRENZEN.zweifaktor`, WP-32) zählt je
Verwalterschlüssel **und** je Herkunft. Wer die Herkunft fälscht, umgeht
nur die zweite Zählung; je Schlüssel bleibt es bei fünf Versuchen je fünf
Minuten mit steigender Sperre.

## 6. Einspielen (Nutzerfreigabe nötig)

Nicht Teil von WP-32 — braucht Zugriff auf den VPS und eine Freigabe:

1. Laufende Fassung sichern:
   `cp /opt/proxy/sites/app.centric-dienstplanung.de.caddy{,.vor-wp32}`.
2. Unterschiede zur Vorlage ansehen (`diff`), bewusst entscheiden.
3. Globale Optionen in `/opt/proxy/Caddyfile` auf `trusted_proxies` prüfen
   (Abschnitt 2, Bedingung 2) und Caddy-Version notieren
   (`docker exec caddy caddy version`).
4. `docker exec caddy caddy validate --config /etc/caddy/Caddyfile`
5. `docker exec caddy caddy reload --config /etc/caddy/Caddyfile`
6. Probe: `curl -sI https://app.centric-dienstplanung.de/gesund` — genau
   ein `strict-transport-security`, kein `server`-Kopf; Anmeldung
   funktioniert.
7. Rückweg: gesicherte Datei zurückkopieren, `caddy reload`.

Die Vorlage wird in CI mit `caddy validate` geprüft
(`.github/workflows/lieferkette.yml`, Job `caddy-vorlage`).

## 7. Seit WP-32b: Vertrauensliste `CENTRIC_VERTRAUTE_PROXYS`

### Verhalten

| Stelle | Was passiert |
|---|---|
| `server.mjs`, Start | `CENTRIC_VERTRAUTE_PROXYS` wird gelesen (Adressen und CIDR-Netze, IPv4/IPv6, durch Komma oder Leerzeichen getrennt). Ein ungültiger Eintrag hält den Start an. Leer: Warnung im Log. |
| `server.mjs`, `webRequest()` | Ersetzt `x-forwarded-for` IMMER durch genau eine Adresse aus `herkunftBestimmen()` (`schutz.mjs`). |
| `herkunftBestimmen()` | Gegenstelle nicht vertraut (oder Liste leer) → die Gegenstelle zählt, der mitgeschickte Kopf wird verworfen. Gegenstelle vertraut → die Kette wird **von rechts** gelesen; die erste nicht vertraute Adresse ist der Client. Steht rechts Unsinn, zählt die Gegenstelle. IPv4-gemappte IPv6-Adressen (`::ffff:a.b.c.d`), Klammern, Zonen und `a.b.c.d:port` werden vereinheitlicht. |
| `herkunft()`, `kennung()`, Bremse, Protokoll | unverändert — sie sehen jetzt nur noch die bestimmte Adresse. |
| Erste Anfrage mit XFF bei leerer Liste | lautes `WARNUNG:` im Log; `/einrichten/umgebung` meldet `vertrauteProxys: false` und eine Warnung, sobald so eine Anfrage kam. |

Handler, die ohne `server.mjs` aufgerufen werden (Prüfungen), lesen wie
bisher den ersten Eintrag — im Betrieb kommt keine Anfrage an `server.mjs`
vorbei.

### Pflichtschritt beim Ausliefern

**Ohne Liste sieht der Server hinter Caddy nur die Adresse des
Caddy-Containers. Alle Nutzer teilten sich eine Herkunft und einen
Bremszähler: acht Fehlversuche irgendwo, und die Anmeldung ist für alle
gesperrt.** Deshalb vor dem ersten Start dieses Stands:

1. Caddy im Netz `proxy` eine feste Adresse geben — in Caddys eigener
   Compose-Datei (`networks: proxy: ipv4_address: …`; das gehört zum Proxy,
   nicht zu diesem Repository) — und sie ablesen:
   `docker inspect caddy --format '{{(index .NetworkSettings.Networks "proxy").IPAddress}}'`.
2. In `/opt/apps/centric-dienstplanung/.env` eintragen:
   `CENTRIC_VERTRAUTE_PROXYS=<diese Adresse>` (Auflage B1; `deploy.sh` liefert
   ohne die Variable nicht aus).
3. Nach dem Start im Log: `Herkunft: X-Forwarded-For wird von 1 vertrauten
   Einträgen angenommen.` — und **keine** Zeile `WARNUNG: Anfrage mit
   X-Forwarded-For`.
4. `/einrichten/umgebung`: `vertrauteProxys: true`, keine Warnung dazu.

**Nicht empfohlen:** das ganze Subnetz des Netzes `proxy` eintragen. Dann
vertraut der Server jedem Container im Netz — der kann seine Herkunft weiter
frei wählen. Nur als Übergang, solange Caddy noch keine feste Adresse hat,
und dann so kurz wie möglich.

### Prüfungen und CI

- `pruefungen/herkunft-xff.test.js`: reine Funktion (leere Liste, nicht
  vertraute Gegenstelle, Kette von rechts, alle vertraut, Unsinn,
  IPv4-gemappt, IPv6-Netze, ungültige Liste) und über den echten Server:
  gefälschtes XFF ohne Liste → Bremse greift (rot vorher); vertrauter Proxy
  mit verschiedenen Clients rechts → getrennt; links gefälscht → Bremse
  greift (rot vorher); ungültige Liste → Start scheitert.
- Die HTTP-Proben schicken je Fall ein eigenes `X-Forwarded-For`, um sich
  nicht gegenseitig zu bremsen. Dafür ist die Liste dort ausdrücklich
  gesetzt: `pruefungen/serverlauf.mjs` (`127.0.0.1,::1`), Container in
  `pruefung.yml` und `deploy.yml` (`127.0.0.1,::1,172.16.0.0/12` — die
  Docker-Bridge, über die der veröffentlichte Port ankommt).

## 8. Zugangsbeschränkung der ganzen App für die geschützte Live-QA (2026-11-30)

Betreiberentscheidung 2026-11-30: Für die synthetische Live-QA ist die
**gesamte** App (nicht nur `/einrichten`) zugangsbeschränkt, innerhalb der
vorhandenen Caddy-Infrastruktur, ohne neuen Dienst und ohne Fremdmodul. Die
Marketingwebsite (`deploy/website/centric-dienstplanung.de.caddy`, eigene
Site-Blöcke) bleibt unverändert. Der Block steht **auskommentiert** in
`deploy/caddy/Caddyfile.vorlage` (Präfix `#z`); die CI (`caddy-vorlage`)
validiert die Vorlage damit unverändert.

### Entscheidung

| Weg | Ergebnis |
|---|---|
| IP-Allowlist (`not remote_ip …`, Muster aus `deploy/staging-o2/Caddyfile`) | scheidet aus: wechselnde Mobilfunkadressen. |
| `basic_auth` am App-Block | **unbrauchbar.** Die Anwendung setzt `Authorization: Bearer <Sitzung>` selbst (`src/speicher.js:83`, `src/betreiber-2fa.jsx:34`; der Server liest ihn z. B. in `server/funktionen/einrichten.mjs:68`, die Arbeitssitzung steht laut `server/funktionen/anmeldung.mjs:636` „im Kopf `authorization`“). Ein von `fetch` gesetzter `Authorization`-Kopf ersetzt die gemerkten Basic-Daten des Browsers; `basic_auth` sähe `Bearer …` und wiese jeden API-Aufruf der angemeldeten Oberfläche ab. |
| `basic_auth` nur auf einem Präfix | schützt nicht die ganze App (API offen). |
| `forward_auth` | braucht einen zusätzlichen Prüfdienst (neue Infrastruktur). |
| **Cookie- oder Kopf-Matcher auf einen langen Zufallswert** | **gewählt.** Nur Standarddirektiven (`header`-, `path`-, `query`-Matcher mit `not`, `handle`, `header`, `redir`, `respond`, `header_up`). Browser: Cookie `centric_zugang`, einmal gesetzt über `/__zugang?t=<Wert>`; Werkzeuge: Kopf `X-Centric-Zugang`. Kollidiert nicht mit `Authorization`. |

Antwort ohne Zugang: **403** (nicht 401): kein `WWW-Authenticate`, also kein
Anmeldedialog des Browsers, und vom 401 der Anwendung unterscheidbar, so dass
`deploy-smoke.mjs` (erwartet 401 von der Anwendung) nicht versehentlich grün
wird.

**Ausnahmen: keine.** Auch `/gesund` bleibt gesperrt: Die
Gesundheitsprüfungen laufen im Container über `127.0.0.1:3000`
(`deploy/compose.yml` healthcheck, `deploy/deploy.sh` Smoke per `docker exec`,
`deploy.yml`), ein externer Uptime-Dienst ist nicht eingerichtet
(`docs/BETRIEB-UEBERWACHUNG.md`, Kopf). Wird später einer eingerichtet, gibt
er den Kopf mit oder bekommt bewusst eine Ausnahme genau für `/gesund`
(die Stufe `ok`/`warnung` wäre dann öffentlich).

### Wirkung

- **Anwendung:** sieht den Kopf nicht (`header_up -X-Centric-Zugang`). Das
  Cookie `centric_zugang` kommt an (Caddy entfernt es nicht), wird aber weder
  gelesen noch protokolliert: Die Anwendung liest Cookies nur für
  `__Host-centric_konto` (`server/funktionen/anmeldung.mjs:136-145`,
  `merkmalAusKeks`; jeder andere Name wird übersprungen). Es gibt bewusst
  **keinen** Eingriff `header_up Cookie …`: Er könnte andere Cookies (die
  Konto-Sitzung) verändern oder verlieren; das Risiko steht in keinem
  Verhältnis zum Nutzen.
- **PWA, Dienstarbeiter, Push:** Anfragen des Dienstarbeiters an den eigenen
  Ursprung tragen das Cookie (SameSite=Lax, gleicher Host). Das Manifest holt
  der Browser ohne Cookies, solange `<link rel="manifest">` kein
  `crossorigin="use-credentials"` trägt; das Attribut ist in `index.html`
  gesetzt (ohne Beschränkung wirkungslos). Push-Nachrichten kommen über den
  Push-Dienst des Browsers, nicht über Caddy; was der Dienstarbeiter danach
  lädt, trägt das Cookie. Websocket oder SSE gibt es in der Anwendung nicht.
- **Weiterleitungen:** nur `/__zugang` leitet um (303 auf `/`). Die Werkzeuge
  rufen es nie auf; ohne Zugang bekommen sie 403, keine Weiterleitung
  (`redirect: "error"` bleibt unberührt).
- **CORS, Preflight:** Die Anwendung spricht nur den eigenen Ursprung an
  (CSP `connect-src 'self'`, `server.mjs`). Ein fremder Preflight (OPTIONS
  ohne Cookie) bekommt 403, gewollt.
- **Bewusst mitgesperrt:** alles von außen ohne Cookie, z. B. abonnierte
  Kalender-Feeds (`/kalender/feed/…`) aus Kalender-Apps und Links aus Mails
  auf Geräten ohne Cookie. Während der Live-QA nicht nutzbar.
- **Abgelaufenes Cookie** (30 Tage, `Max-Age=2592000`) oder neuer Wert: die
  Seite zeigt „Zugang erforderlich“; `/__zugang?t=<Wert>` erneut öffnen.
- **ABN-S2 (anonyme Flut):** endet mit 403 an Caddy und erreicht weder die
  Bremsen noch die Ablage der Anwendung. Die Vorlage hat kein Zugriffsprotokoll
  (Abschnitt „Zugriffsprotokoll“ am Ende); **der Live-Zustand ist nicht
  geprüft** (`docs/legal/ABGLEICH-DOSSIER.md` L-06, O-07): vor dem Einschalten
  prüfen (Betreiberschritt 0). Erst ohne aktives Zugriffsprotokoll bleibt die
  Flut ohne Spur auf der Platte. Ein Ratenlimit hat die Caddy-Standardbuild nicht; bei 256 Bit ist es auch
  nicht nötig.

### Sicherheit

- Wert: `openssl rand -hex 32`, 64 Zeichen 0-9a-f, 256 Bit. Online-Raten ist
  aussichtslos (selbst bei einer Milliarde Versuchen je Sekunde weit über
  10^50 Jahre); die Werkzeuge lehnen jede andere Form ab
  (`appZugangLesen` in `e2e/echtserver.mjs`, `deploy/deploy-smoke.mjs`).
- Der Wert steht im Klartext in der Site-Datei auf dem VPS (Caddy muss ihn
  vergleichen; ein bcrypt-Hash wie bei `basic_auth` lässt sich für Cookie oder
  Kopf nicht prüfen) **und zusätzlich in Caddys Autosave** (`autosave.json` im
  Konfigurationsverzeichnis, Vorgabe `/config/caddy/`, auf dem Host unter dem
  Mount `/opt/proxy/config`; Pfad nicht live geprüft): beide Orte sind
  Dateien auf dem Server und nur über dessen Rechte geschützt (Leserechte
  prüfen: nur root bzw. der Caddy-Benutzer; kein Backup außer Haus ohne
  Verschlüsselung). Außerdem im Passwortmanager. Nie im Repository, Chat,
  Ticket oder Bericht.
- **Zugriffsprotokoll:** Die Vorlage hat keines; der Live-Zustand ist nicht
  geprüft (Betreiberschritt 0). Wäre ein Zugriffsprotokoll aktiv, stünde
  `?t=<Wert>` in der URI und der Kopf `X-Centric-Zugang` im Klartext in
  der Protokolldatei: Caddy schwärzt von sich aus nur `Cookie` und
  `Authorization`. Darum nicht einschalten, solange ein `log` aktiv ist.
- Über `/__zugang?t=<Wert>` steht er einmal im Verlauf des eigenen Browsers
  (Weiterleitungsquelle). Die Anfrage erreicht die Anwendung nicht, die
  Umleitung trägt `Referrer-Policy: no-referrer` und `Cache-Control: no-store`.
  Nach dem Setzen des Cookies den Verlaufseintrag löschen oder `/__zugang`
  in einem privaten Fenster öffnen (dort gilt das Cookie nur bis zum Schließen
  des Fensters; für ein dauerhaftes Cookie ein normales Fenster nehmen und den
  Eintrag danach löschen).
- **Verdacht auf Offenlegung** (Verlauf, Backup, Log, Weitergabe): Wert
  rotieren: neuer Wert (`openssl rand -hex 32`), `sed` auf der Site-Datei (alle
  vier Stellen), `caddy validate`, `caddy reload`, Cookie auf allen Geräten neu
  setzen (`/__zugang?t=<neuer Wert>`), `CENTRIC_APP_ZUGANG` der Werkzeuge
  austauschen. Der alte Wert ist nach dem Reload wertlos (`autosave.json`
  wird neu geschrieben); in älteren Sicherungen kann er stehen bleiben.
- Werkzeuge senden den Kopf nur an genau den Ursprung der Basis
  (`mitAppZugang`), nur über https, und geben den Wert nie aus (maskiert wie
  die Zugangscodes).

### Betreiberschritte (auf dem VPS)

Pfade und Containername stammen aus dieser Datei (Abschnitt 6) und der
Vorlage; der Live-Zustand auf dem VPS ist nicht gelesen. Erst vergleichen.

**Schritt 0 (vor allem anderen, nur lesend): kein aktives Zugriffsprotokoll.**
Ein Zugriffsprotokoll würde `?t=<Wert>` und den Kopf `X-Centric-Zugang` im
Klartext auf die Platte schreiben (Abschnitt „Sicherheit“). Der Wert steht
dann noch in keiner Datei; die Prüfung gibt ihn nie aus.

```sh
grep -nE '^[[:space:]]*log([[:space:]{]|$)' /opt/proxy/Caddyfile /opt/proxy/sites/*.caddy   # erwartet: keine Zeile
docker exec caddy caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile | grep -c '"logs"'   # erwartet: 0
```

Beide Befehle sind aus dem Repo abgeleitet (`adapt` wie in
`deploy/website/website-lib.sh`), der Live-Zustand ist **nicht gelesen**.
Jede Zeile bzw. jede Zahl über 0: **Abbruch, nicht einschalten, melden**
(Treffer können auch harmlose Laufzeit-Logs sein, das entscheidet der
Betreiber nach Sicht der Zeile). Ein Filter, der `?t=` und den Kopf schwärzt,
wird dann gesondert entworfen und mit `caddy validate` geprüft; er steht hier
bewusst nicht als Vorlage, weil die Syntax nicht gegen ein echtes Caddy
belegt ist.

```sh
SITE=/opt/proxy/sites/app.centric-dienstplanung.de.caddy
cp "$SITE" "$SITE.vor-zugang"                       # Rückweg
WERT=$(openssl rand -hex 32)                         # nur in dieser Shell
printf '%s\n' "$WERT"                                # einmal ansehen, in den Passwortmanager übernehmen
# Block „Zugangsbeschränkung für die geschützte Live-QA“ aus
# deploy/caddy/Caddyfile.vorlage vor reverse_proxy einfügen und „#z“ entfernen,
# ebenso in der Zeile „header_up -X-Centric-Zugang“ im reverse_proxy-Block.
sed -i "s/<ZUGANGSWERT>/$WERT/g" "$SITE"
grep -c "$WERT" "$SITE"                              # erwartet: 4
grep -c '<ZUGANGSWERT>' "$SITE"                      # erwartet: 0
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

Erfolgskriterium (von außen, z. B. vom eigenen Rechner):

```sh
read -rs CENTRIC_APP_ZUGANG; export CENTRIC_APP_ZUGANG   # Wert aus dem Passwortmanager einfügen (nicht im Verlauf)
curl -s -o /dev/null -w '%{http_code}\n' https://app.centric-dienstplanung.de/gesund        # 403
curl -s -o /dev/null -w '%{http_code}\n' -H "X-Centric-Zugang: $CENTRIC_APP_ZUGANG" \
  https://app.centric-dienstplanung.de/gesund                                                # 200
curl -s -o /dev/null -w '%{http_code}\n' https://centric-dienstplanung.de/                   # 200 (Website unverändert)
CENTRIC_SMOKE_BASIS=https://app.centric-dienstplanung.de node deploy/deploy-smoke.mjs
#   SMOKE OK, erste Zeile „GET /gesund ohne Proxy-Zugang: 403“
```

Am Telefon einmal `https://app.centric-dienstplanung.de/__zugang?t=<Wert>`
öffnen (aus dem Passwortmanager einfügen): Weiterleitung auf `/`, die App
lädt. Ohne das: „Zugang erforderlich“.

#### Werkzeuge, die nach dem Einschalten `CENTRIC_APP_ZUGANG` brauchen

Alles, was die App von außen oder über `127.0.0.1:443` mit dem Hostnamen ohne
Kopf aufruft, bekommt nach dem Einschalten 403. Dieselbe Variable
(`CENTRIC_APP_ZUGANG`, genau 64 Zeichen 0-9a-f, nur aus der Umgebung, z. B.
`read -rs`) liest jedes dieser Werkzeuge; ein anderer Wert bricht mit Meldung ab
und wird nie ausgegeben:

| Werkzeug | Wirkung der Variable |
|---|---|
| **Website-Auslieferung** (`deploy/website/website-ausliefern.sh`, `website-konsole.sh`, `website-vorpruefung.sh`, `website-zurueck.sh`; gemeinsamer Helfer `http_code` in `website-lib.sh`) | Die Vorabprüfung „App antwortet 200“ und die Gegenprobe nutzen den Kopf, **nur** für den Aufruf der App; die Aufrufe der Marketingwebsite (Hauptdomain, unbekannte Seite) bleiben ohne Kopf. Ohne die Variable: Abbruch vorab mit „App antwortet vorab mit 403 statt 200“, nichts geändert. Unter `sudo` mit `sudo -E` aufrufen, sonst fehlt die Variable. |
| **Zugänge anlegen** (`werkzeug/zugaenge-anlegen.sh`) | Der Kopf geht an jede Anfrage an `SITE`; nur mit einer https-Adresse (sonst Abbruch ohne Senden). |
| **Smoke** (`deploy/deploy-smoke.mjs`) | Wie in „Erfolgskriterium“; erste Zeile „ohne Proxy-Zugang: 403“. |
| **Echtserver-Playwright** (`npm run e2e:echtserver`) | Zusätzlich zu den Variablen des Echtserver-Modus (`docs/acc45/WP-33-PLAYWRIGHT-AXE.md` Abschnitt 7); Kopf für Node-Aufrufe, Cookie im Browser. |
| **Testbetrieb-Befüllung** (`npm run e2e:echtserver-testbetrieb`) | Wie Echtserver-Playwright. |

Unberührt bleiben die Prüfungen im Container (`deploy.sh`, Healthcheck über
`127.0.0.1:3000`): sie gehen an der Caddy-Sperre vorbei.

**Website-Auslieferung während der Live-QA (Einschalten/Ausschalten):**
Zwei gleichwertige Wege. (a) Die Sperre bleibt an und `CENTRIC_APP_ZUGANG` ist
gesetzt: die Auslieferung läuft wie sonst, ohne Eingriff an der App-Site-Datei
(`website-ausliefern.sh` ändert sie nie). (b) Sperre vorher ausschalten
(Rückweg unten), ausliefern, danach die Schritte 0 und folgende erneut
ausführen: sinnvoll nur, wenn die Variable am Auslieferungsrechner nicht
gesetzt werden soll. Weg (a) ist der Vorgabeweg, weil jede Zwischenzeit ohne
Sperre die App öffentlich macht. Rückweg der Auslieferung selbst:
`website-zurueck.sh` (ebenfalls mit der Variable).

**Rückweg:** `cp "$SITE.vor-zugang" "$SITE"`, dann `caddy validate` und
`caddy reload` wie oben. Gesetzte Cookies sind danach wirkungslos.
**Wechsel des Werts:** Schritte mit neuem Wert wiederholen; alle Browser
brauchen `/__zugang` erneut.

### Nicht geprüft

- Der Block lief nie gegen einen echten Caddy, auch nicht durch
  `caddy validate` (die CI validiert die Vorlage mit auskommentiertem Block;
  lokal stand weder Docker noch Caddy zur Verfügung). Vor dem Reload zwingend
  `caddy validate`.
- Ob `/opt/proxy/sites/app.centric-dienstplanung.de.caddy`, der Containername
  `caddy` und `/etc/caddy/Caddyfile` dem Live-Zustand entsprechen.
- `openssl` auf dem VPS (Ersatz: `head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'`).
- Verhalten am echten Telefon (Installation als App, Symbole beim Ablegen auf
  dem Startbildschirm, iOS-Safari).
