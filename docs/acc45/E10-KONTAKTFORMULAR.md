# E-10 Kontaktformular der Website

Betreiberentscheidung E-10 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md). Umsetzung W4, Zweig `w4/kontakt`, Review W10.

## Bausteine

| Teil | Datei | Vorgabe |
|---|---|---|
| Serverweg `POST /api/kontakt`, `GET /api/kontakt/marke`, `OPTIONS` | `server/funktionen/kontakt.mjs` | aus (`CENTRIC_KONTAKTFORMULAR=true` schaltet an) |
| Prüfung, Mailtext, Zeitmarke | `server/lib/kontakt.mjs` | – |
| Bremse `kontakt` (5/h je Herkunft für jede Anfrage, steigende Sperre; 60/h gesamt nur für Versand, fail closed) | `server/lib/schutz.mjs` | – |
| Formular und Abschnitt 4 der Datenschutzerklärung | `website/build.py` (`CENTRIC_WEBSITE_KONTAKT=server`) | `mailto` (Ausgabe byte-gleich zu `website/DIST-SHA256`) |
| Datenschutz-Entwurf, Speicher- und Löschregel | `docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md` | Rechtsfreigabe offen |
| Prüfungen | `pruefungen/kontakt-formular.test.js` (Server, Prüfversand statt Mail), `e2e/website-pruefsatz.spec.mjs` „E-10“ (Browser, 390/1280, axe hell/dunkel, `/api/kontakt` per `page.route`) | – |

Zwei Anfragearten: Kontaktanfrage und Produktvorführung. Pflicht sind für beide nur Name, E-Mail und Anliegen (Art der
Anfrage und Beschreibung „Ihr Anliegen“, mindestens 10 Zeichen), dazu die Bestätigung der Datenschutzhinweise
(Betreiberentscheidung 03.12., ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md §9). Freiwillig: Betrieb, Telefon, Branche,
Standorte, bei der Vorführung der Terminwunsch. Browser und Server prüfen mit denselben Regeln und
Texten; der Server entscheidet. Missbrauchsschutz ohne Drittdienst: Honigtopf `website`, HMAC-Zeitmarke (3 s bis 2 h,
Schlüssel aus `CENTRIC_PFEFFER` abgeleitet, der Pfeffer bleibt unverändert), Bremse. Honigtopf und Zeitmarke verwerfen
still, mit derselben Antwort wie ein Erfolg; eine Marke trägt höchstens eine Mail (Einmalvermerk im Prozessspeicher).
Die Bremse zählt je Herkunft jede Anfrage, die Gesamtgrenze nur Anfragen, die wirklich versenden würden (Review W13).
Antworten: 200 Erfolg, 400 mit Feldhinweisen, 429 mit Wartezeit, 503 bei erschöpfter Gesamtgrenze (neutraler Hinweis mit
info@), 502 bei
Versandfehler bei eingerichtetem Mailweg (die Website nennt dann die Adresse).

**Ohne Mailzustellung (Stand 18.12.2026, Paket B2):** Fehlt `CENTRIC_KONTAKT_POSTFACH` oder gibt es keinen Mailweg
(Trockenlauf), geht nichts hinaus und nichts geht verloren: Die geprüfte Anfrage liegt in der internen Ablage
`kontakt-eingaenge` (`server/lib/kontakt-eingang.mjs`), die nur der Betreiber liest (Betreiberkonsole, Rückmeldungen,
Abschnitt „Eingang über die Website“; erledigt setzen oder löschen). Die Antwort ist 200 mit `zustellung: "gespeichert"` und
dem Text „… eingegangen und gespeichert. Eine E-Mail-Zustellung ist derzeit nicht eingerichtet …“; es gibt weder eine
Bestätigungsmail noch ein Versprechen einer Antwortfrist. Grenzen: höchstens 30 Tage (vorläufig, fest im Quelltext,
Entfernen beim Schreiben, beim Lesen und im täglichen Lauf von `server.mjs`), höchstens 200 Einträge (danach 503
„ausgelastet“), ohne Herkunft und IP. Ist die Ablage nicht schreibbar: 502, keine Bestätigung. Mit Postfach und
funktionierendem Mailweg bleibt alles beim Alten (Mail, nichts gespeichert). Die Datenschutztexte der Server-Variante der
Website und der Entwurf nennen beide Wege.

## Umgebung (App-Server)

```
CENTRIC_KONTAKTFORMULAR=true
CENTRIC_KONTAKT_POSTFACH=<Postfach bei IONOS>
# optional, Vorgabe https://centric-dienstplanung.de:
CENTRIC_KONTAKT_HERKUNFT=https://centric-dienstplanung.de
# Mailweg wie bei den übrigen Mails (docs/MAIL-SMTP-IONOS.md):
CENTRIC_MAIL_WEG=smtp  (+ die vorhandenen SMTP-Variablen)
```

Es werden keine neuen Zugangsdaten gebraucht: Der Versand nutzt den vorhandenen SMTP-Weg (`server/lib/post.mjs`).

## Caddy: nötige Änderung (macht der Koordinator; nicht im Repository eingespielt)

**Empfehlung: Variante A, derselbe Ursprung.** Die Hauptdomain reicht genau die zwei Pfade an die App weiter. Die
Website-CSP (`connect-src 'self'`) bleibt unverändert, CORS wird im Browser gar nicht gebraucht, und eine spätere
Zugangsbeschränkung der App-Domain (`#z`-Zeilen in `deploy/caddy/Caddyfile.vorlage`) sperrt das Formular nicht aus.

In der Site-Datei der Hauptdomain (`/etc/caddy/sites/centric-dienstplanung.de.caddy`, Vorlage
`deploy/website/centric-dienstplanung.de.caddy`) den Block `centric-dienstplanung.de { … }` so umstellen:

```caddy
centric-dienstplanung.de {
	encode zstd gzip

	# E-10: genau diese zwei Pfade an die App; alles andere bleibt statisch.
	@kontakt path /api/kontakt /api/kontakt/marke
	handle @kontakt {
		request_body {
			max_size 16KB
		}
		# Eigener Kopf fuer die JSON-Antworten: Cache-Control fest no-store (nicht der no-cache des Website-Kopfs).
		header {
			Strict-Transport-Security "max-age=31536000"
			X-Content-Type-Options "nosniff"
			Referrer-Policy "no-referrer"
			Cache-Control "no-store"
			-Server
		}
		reverse_proxy centric-dp-web:3000 {
			# wie in der App-Site: genau eine Adresse, die des unmittelbaren Gegenuebers (Bremse je Herkunft)
			header_up X-Forwarded-For {remote_host}
		}
	}

	handle {
		import centric_website_kopf
		root * /srv/centric-website/aktuell
		file_server
	}

	handle_errors {
		import centric_website_kopf
		rewrite * /404.html
		root * /srv/centric-website/aktuell
		file_server
	}
}
```

Hinweise:
- Upstream-Name und X-Forwarded-For bitte aus der laufenden App-Site übernehmen (dort `reverse_proxy centric-dp-web:3000`
  mit derselben `header_up`-Zeile). Caddy muss im selben Netz wie der App-Container hängen; das gilt schon für die App-Site.
- Der Host-Kopf bleibt `centric-dienstplanung.de`; der Server prüft die Origin gegen `CENTRIC_KONTAKT_HERKUNFT` (Vorgabe genau
  diese Adresse).
- Cache-Control (Review W13): `import centric_website_kopf` steht nicht mehr auf Site-Ebene, sondern im statischen `handle`
  und in `handle_errors`. Der Snippet-Block ist wegen `-Server` verzögert und würde auf Site-Ebene das `no-store` der
  Kontaktantworten nachträglich mit `no-cache` überschreiben. So gilt für `/api/kontakt*` fest `no-store`, für die Website
  und die Fehlerseite unverändert der Website-Kopf (inklusive CSP).
- Vorher `caddy validate`, danach Rauchtest gegen den Host `centric-dienstplanung.de` (auf dem VPS ohne DNS-Umweg mit
  `--resolve centric-dienstplanung.de:443:127.0.0.1`, sonst ohne diese Option):
  - `curl -s -o /dev/null -w '%{http_code}\n' --resolve centric-dienstplanung.de:443:127.0.0.1 -H 'Origin: https://centric-dienstplanung.de' https://centric-dienstplanung.de/api/kontakt/marke`
    → 404, solange `CENTRIC_KONTAKTFORMULAR` aus ist; 200 nach dem Einschalten.
  - `curl -sI --resolve centric-dienstplanung.de:443:127.0.0.1 -H 'Origin: https://centric-dienstplanung.de' https://centric-dienstplanung.de/api/kontakt/marke | grep -i '^cache-control'`
    → `Cache-Control: no-store`.
  - `curl -sI --resolve centric-dienstplanung.de:443:127.0.0.1 https://centric-dienstplanung.de/ | grep -i '^cache-control\|^content-security-policy'`
    → `no-cache` und die Website-CSP wie bisher; `GET /` liefert weiter die Website.
- Rückweg: Site-Datei aus der Sicherung zurück und `caddy reload`. Website-Auslieferung über `website-ausliefern.sh` wie bisher.

**Variante B, App-Domain direkt** (nicht empfohlen): Website mit `CENTRIC_WEBSITE_KONTAKT_ZIEL=https://app.centric-dienstplanung.de/api/kontakt`
bauen und in der Website-CSP `connect-src 'self' https://app.centric-dienstplanung.de` setzen. Der Server gibt dann CORS
nur für die Website-Herkunft frei (Vorabanfrage `OPTIONS` mit 204). Das bricht, sobald die App-Domain per Zugangswert
gesperrt ist.

## Reihenfolge der Inbetriebnahme

1. Rechtsfreigabe des Entwurfs (docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md).
2. App-Server: Umgebung wie oben, Container neu erzeugen. Prüfen: `GET /api/kontakt/marke` mit Origin der Website → 200.
3. Caddy: Variante A wie oben. Als fertige Vorlage liegt `deploy/website/centric-dienstplanung.de.kontakt.caddy` bereit
   (Site-Datei mit `@kontakt path /api/kontakt /api/kontakt/marke`, `request_body max_size 16KB`, `Cache-Control no-store`,
   `header_up X-Forwarded-For {remote_host}`, übrige Pfade statisch mit dem Website-Kopf). Zum Einspielen unter dem Namen
   `centric-dienstplanung.de.caddy` im Auslieferungsordner ablegen (die Skripte unter `deploy/website/` kennen nur diesen Namen);
   die Vorlage ist nicht eingespielt.
4. Website mit `CENTRIC_WEBSITE_KONTAKT=server` bauen, DIST-SHA256 neu erzeugen, ausliefern.
5. Live-Probe mit einer synthetischen Anfrage an das eigene Postfach. Die Anfrage danach im Postfach löschen.

Solange Schritt 4 nicht erfolgt ist, bleibt die Website beim mailto-Formular. Der Serverweg ist abgeschaltet und
antwortet mit 404.
