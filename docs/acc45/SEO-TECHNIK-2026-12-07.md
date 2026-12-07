# Technische Auffindbarkeit: Prüfung vom 07.12.2026

Nur technische Dokumentation. Produktion wurde ausschließlich lesend geprüft (rund 70 GET/HEAD-Abrufe und drei
Seitenaufrufe im Browser, öffentliche DNS-Abfragen). Es wurde nichts ausgeliefert.

## 1. Befunde Hauptwebsite (`centric-dienstplanung.de`, Produktionsstand)

| Punkt | Befund |
|---|---|
| Erreichbarkeit, Statuscodes | 14 Seiten 200; unbekannte Pfade echtes 404 mit Fehlerseite |
| Weiterleitungen | HTTP auf HTTPS 308; `www` auf Hauptdomain 301 (über HTTP zwei Stufen) |
| `robots.txt` | erlaubt alles, nennt die Sitemap; keine Sonderregeln für Such- oder KI-Crawler, also keiner ausgesperrt |
| `sitemap.xml` | 14 Seiten, vollständig; Startseite als `/index.html`, ohne `lastmod` |
| Doppelte Inhalte | `/` und `/index.html` byte-gleich 200; kein canonical |
| canonical, `og:url`, `og:image`, strukturierte Daten | fehlten sämtlich |
| Titel und Beschreibungen | alle eindeutig. Kurz sind die Titel der Form „Seitenname — CENTRIC“; zwei Beschreibungen über 200 Zeichen (Start, Preise), Kürzung in Treffern möglich |
| Überschriften | je Seite genau ein `h1`, keine übersprungene Ebene |
| Interne Links, Anker, Ressourcen | keine defekten Ziele im Markup; jede Seite verlinkt (`wissen-rotation.html` nur zweimal) |
| Bilder | alle mit `alt`-Attribut |
| Inhalte ohne JavaScript | Texte stehen im ausgelieferten HTML, für Crawler ohne Skriptausführung lesbar |
| Kompression, Zwischenspeicher | zstd/gzip, ETag, `Cache-Control: no-cache` (bewusst) |
| `favicon.ico`, `llms.txt` | 404. Das SVG-Symbol ist im Markup verlinkt; `llms.txt` wurde nicht angelegt |
| IPv6 | kein AAAA-Eintrag (Hinweis, kein Mangel für die Indexierung) |
| Stand gegenüber Repo | 11 Seiten und die drei geprüften Assets (CSS, zwei Skripte) byte-gleich zum Bau vor dieser Änderung; `index.html`, `branchen.html`, `preise.html` weichen im Text der Branchenpakete ab (Auslieferung steht aus) |

### Laborwerte

Ein einzelner Lauf je Seite, Chromium (Playwright), vom Entwicklungsrechner, ohne Netz- oder CPU-Drosselung,
leerer Zwischenspeicher. **Keine Felddaten**, kein Lighthouse (nicht vorhanden), INP nicht gemessen.

| Seite (Breite) | TTFB | FCP | LCP | CLS | Anfragen | Übertragen | Querscrollen |
|---|---|---|---|---|---|---|---|
| `/` (390) | 186 ms | 368 ms | 368 ms | 0 | 8 | 65 kB | nein |
| `preise.html` (390) | 174 ms | 284 ms | 284 ms | 0 | 8 | 60 kB | nein |
| `branchen.html` (320) | 169 ms | 264 ms | 264 ms | 0 | 8 | 59 kB | nein |

Keine Konsolenfehler. Felddaten gibt es erst über die Search Console, und nur bei genügend Aufrufen.

## 2. Befunde Anwendung (`app.centric-dienstplanung.de`)

**Die Einstiegsseite der Anwendung ist derzeit indexierbar.** Sie antwortet mit 200, ohne `X-Robots-Tag`, ohne
`meta robots`; `/robots.txt` liefert 404; ein beliebiger Pfad liefert ebenfalls 200. Ohne Anmeldung ist nur die Hülle
(Titel, Beschreibung, Vorschauangaben) abrufbar, keine Mandantendaten.

Empfehlung (nicht umgesetzt, außerhalb dieses Pakets):

1. Antwortkopf `X-Robots-Tag: noindex, nofollow` für die ganze Anwendungsdomain (Server oder Proxy; im Staging
   unter `deploy/staging-o2/` bereits so gesetzt).
2. Die Anwendung dabei **nicht** per `robots.txt` sperren: Ein Crawler muss die Seite abrufen können, um `noindex` zu
   sehen (https://developers.google.com/search/docs/crawling-indexing/block-indexing).
3. Die Vorschauangaben (`og:*`) bleiben für geteilte Links nutzbar.

## 3. Umgesetzt in `website/` (noch nicht ausgeliefert)

- `canonical` und `og:url` je Seite, Startseite verbindlich als `/`; Sitemap nennt dieselben Adressen.
- `og:site_name`.
- `404.html` mit `noindex` (die Datei ist auch direkt mit 200 abrufbar).
- Schema.org `WebSite` (Name, Adresse, Sprache) auf der Startseite, keine weiteren Angaben.
- Prüfung `pruefungen/website-seo.test.js`; Linkprüfung und Sitemap-Hilfsfunktion in `e2e/` angepasst;
  `website/DIST-SHA256` neu erzeugt (26 Dateien).

Sichtbare Texte, Titel und Beschreibungen sind unverändert.

Prüfstand: 17 Vitest-Dateien zu Website, Preisen und Werbeaussagen 366 bestanden, 2 übersprungen;
Playwright-Projekt `website` 31/31; Lint der geänderten Dateien ohne Befund. Läufe ohne externes Netz.
Kein Volllauf in diesem Paket.

## 4. Offen

- `og:image` für die Website: braucht ein freigegebenes Vorschaubild (1200 x 630).
- Titel und Beschreibungen überarbeiten: Textfreigabe nötig.
- Schema.org `Organization`: erst mit freigegebenen Firmenangaben.
- Fehlerseite bei verschachtelten Pfaden (`/a/b`): relative Pfade zu CSS und Links greifen dort nicht.
- `favicon.ico`, `lastmod` in der Sitemap, direkte Weiterleitung `/index.html` auf `/` (Proxy).

## 5. Google Search Console und Bing Webmaster Tools

Öffentliches DNS (07.12.2026): Die TXT-Einträge der Hauptdomain enthalten nur SPF, keinen
`google-site-verification`-Eintrag; ein Bing-Nachweis war bei den geprüften Namen und auf den Startseiten nicht
sichtbar (der Bing-CNAME trägt einen zufälligen Namen und ist von außen nicht auffindbar). **Ob Konten bestehen, lässt
sich so nicht sicher feststellen** (Nachweis über HTML-Datei oder andere Wege möglich). Der Betreiber sieht es nach
Anmeldung in der jeweiligen Oberfläche.

### Google (Domain-Property)

Quellen: https://support.google.com/webmasters/answer/34592 und https://support.google.com/webmasters/answer/9008080

1. https://search.google.com/search-console mit dem Konto öffnen, dem die Property gehören soll.
2. „Property hinzufügen“, Typ „Domain“, `centric-dienstplanung.de` eingeben (ohne `https://` und `www`).
3. Den angezeigten TXT-Wert (`google-site-verification=…`) kopieren.
4. Bei IONOS in den DNS-Einstellungen der Domain einen TXT-Eintrag anlegen: Hostname `@`, Wert wie kopiert. Den
   vorhandenen SPF-Eintrag nicht ändern oder ersetzen. (Der genaue Menüweg bei IONOS wurde nicht gegen deren
   Hilfeseiten geprüft.)
5. In der Search Console „Bestätigen“. Die Verteilung kann laut Google bis zu zwei bis drei Tage dauern.
6. Den Eintrag dauerhaft stehen lassen.
7. Unter „Sitemaps“ `https://centric-dienstplanung.de/sitemap.xml` einreichen.

Die Domain-Property umfasst auch die Anwendungsdomain; das `noindex` aus Abschnitt 2 vorher umsetzen.

### Bing Webmaster Tools

Quelle: https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b (abrufbar war nur die Kurzfassung: Import aus
der Search Console oder Nachweis per DNS-CNAME).

1. https://www.bing.com/webmasters anmelden.
2. Entweder die bestätigte Seite aus der Search Console importieren (Bing erhält dafür Lesezugriff auf das
   Google-Konto) oder die Seite manuell anlegen und den angezeigten CNAME bei IONOS eintragen.
3. Sitemap prüfen bzw. einreichen.

Die Google Indexing API wird nicht verwendet.

## 6. IndexNow (nur vorbereitet)

Quellen: https://www.indexnow.org/documentation und https://www.indexnow.org/searchengines.json (dort am 07.12.2026
unter anderem Bing, Yandex, Seznam, Naver; Google nicht).

Erst nach Freigabe:

1. Schlüssel erzeugen (8 bis 128 Zeichen) und als `<schlüssel>.txt` mit genau diesem Inhalt im Wurzelverzeichnis
   ausliefern (neue Datei in `build.py`, `DIST-SHA256` und Dateizahl in den Prüfungen nachziehen). Der Schlüssel ist
   durch die Datei öffentlich.
2. Nach einer Auslieferung nur die tatsächlich geänderten Seiten melden (Vergleich der `DIST-SHA256` des alten und
   neuen Stands, Adressen wie in der Sitemap, ohne Assets und `404.html`):
   `POST https://api.indexnow.org/indexnow` mit `host`, `key`, `urlList`.
3. 200 oder 202 gilt als angenommen (keine Zusage der Indexierung); bei 429 nicht wiederholen, sondern später.

Keine Meldung aus Bau oder Tests heraus; die Anwendungsdomain wird nie gemeldet.

## 7. Ausgangswerte für die Erfolgsmessung

Indexierte Seiten, Impressionen, Klicks, Suchanfragen: **nicht bekannt**, erst mit Search Console bzw. Bing messbar.
Besucher, Demo-Aufrufe, Anfragen, Conversion: nicht erhoben (keine Messdienste ohne Genehmigung). Technischer
Ausgangswert: 14 Seiten in der Sitemap, Laborwerte aus Abschnitt 1.
