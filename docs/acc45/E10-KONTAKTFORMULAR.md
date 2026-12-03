# E-10 Kontaktformular der Website

Betreiberentscheidung E-10 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md). Umsetzung W4, Zweig `w4/kontakt`, Review W10.

## Bausteine

| Teil | Datei | Vorgabe |
|---|---|---|
| Serverweg `POST /api/kontakt`, `GET /api/kontakt/marke`, `OPTIONS` | `server/funktionen/kontakt.mjs` | aus (`CENTRIC_KONTAKTFORMULAR=true` schaltet an) |
| Prüfung, Mailtext, Zeitmarke | `server/lib/kontakt.mjs` | – |
| Bremse `kontakt` (5/h je Herkunft, steigende Sperre; 60/h gesamt, fail closed) | `server/lib/schutz.mjs` | – |
| Formular und Abschnitt 4 der Datenschutzerklärung | `website/build.py` (`CENTRIC_WEBSITE_KONTAKT=server`) | `mailto` (Ausgabe byte-gleich zu `website/DIST-SHA256`) |
| Datenschutz-Entwurf, Speicher- und Löschregel | `docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md` | Rechtsfreigabe offen |
| Prüfungen | `pruefungen/kontakt-formular.test.js` (Server, Prüfversand statt Mail), `e2e/website-pruefsatz.spec.mjs` „E-10“ (Browser, 390/1280, axe hell/dunkel, `/api/kontakt` per `page.route`) | – |

Zwei Anfragearten: Kontaktanfrage (Name, E-Mail, Nachricht ≥ 10 Zeichen) und Produktvorführung (Name, Betrieb, E-Mail;
Nachricht und Terminwunsch frei). Optional: Telefon, Branche, Standorte. Browser und Server prüfen mit denselben Regeln und
Texten; der Server entscheidet. Missbrauchsschutz ohne Drittdienst: Honigtopf `website`, HMAC-Zeitmarke (3 s bis 2 h,
Schlüssel aus `CENTRIC_PFEFFER` abgeleitet, der Pfeffer bleibt unverändert), Bremse. Honigtopf und Zeitmarke verwerfen
still, mit derselben Antwort wie ein Erfolg. Antworten: 200 Erfolg, 400 mit Feldhinweisen, 429 mit Wartezeit, 502 bei
Versandfehler (die Website nennt dann die Adresse), 503 ohne Postfach. Ein Trockenlauf des Mailwegs (keine
Mailkonfiguration) gilt in der Produktion als Fehler, damit keine Anfrage still verloren geht.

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
		reverse_proxy centric-dp-web:3000 {
			# wie in der App-Site: genau eine Adresse, die des unmittelbaren Gegenübers (Bremse je Herkunft)
			header_up X-Forwarded-For {remote_host}
		}
	}

	handle {
		root * /srv/centric-website/aktuell
		file_server
	}

	handle_errors {
		import centric_website_kopf
		rewrite * /404.html
		root * /srv/centric-website/aktuell
		file_server
	}

	import centric_website_kopf
}
```

Hinweise:
- Upstream-Name und X-Forwarded-For bitte aus der laufenden App-Site übernehmen (dort `reverse_proxy centric-dp-web:3000`
  mit derselben `header_up`-Zeile). Caddy muss im selben Netz wie der App-Container hängen; das gilt schon für die App-Site.
- Der Host-Kopf bleibt `centric-dienstplanung.de`; der Server prüft die Origin gegen `CENTRIC_KONTAKT_HERKUNFT` (Vorgabe genau
  diese Adresse).
- `centric_website_kopf` gilt dann auch für die JSON-Antworten (u. a. `Cache-Control: no-cache` statt `no-store`). Das ist
  unkritisch; wer es strenger will, setzt im `handle @kontakt` zusätzlich `header Cache-Control "no-store"`.
- Vorher `caddy validate`, danach Rauchtest:
  `curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: https://centric-dienstplanung.de' https://centric-dienstplanung.de/api/kontakt/marke`
  → 404, solange `CENTRIC_KONTAKTFORMULAR` aus ist; 200 nach dem Einschalten. `GET /` liefert weiter die Website.
- Rückweg: Site-Datei aus der Sicherung zurück und `caddy reload`. Website-Auslieferung über `website-ausliefern.sh` wie bisher.

**Variante B, App-Domain direkt** (nicht empfohlen): Website mit `CENTRIC_WEBSITE_KONTAKT_ZIEL=https://app.centric-dienstplanung.de/api/kontakt`
bauen und in der Website-CSP `connect-src 'self' https://app.centric-dienstplanung.de` setzen. Der Server gibt dann CORS
nur für die Website-Herkunft frei (Vorabanfrage `OPTIONS` mit 204). Das bricht, sobald die App-Domain per Zugangswert
gesperrt ist.

## Reihenfolge der Inbetriebnahme

1. Rechtsfreigabe des Entwurfs (docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md).
2. App-Server: Umgebung wie oben, Container neu erzeugen. Prüfen: `GET /api/kontakt/marke` mit Origin der Website → 200.
3. Caddy: Variante A wie oben.
4. Website mit `CENTRIC_WEBSITE_KONTAKT=server` bauen, DIST-SHA256 neu erzeugen, ausliefern.
5. Live-Probe mit einer synthetischen Anfrage an das eigene Postfach. Die Anfrage danach im Postfach löschen.

Solange Schritt 4 nicht erfolgt ist, bleibt die Website beim mailto-Formular. Der Serverweg ist abgeschaltet und
antwortet mit 404.
