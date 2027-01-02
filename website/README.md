# website/ - Quelle der oeffentlichen CENTRIC-Website

Stand: 2026-12-31 (W26-08 B-04 Steuertransparenz, Crystal 1.5, Preisversion `2026-12-24` / BE-02).
Historischer Ursprungsstand: 2026-12-01 (Paket W5, V4-Gestaltung). Dies ist die Quelle der Seite
`https://centric-dienstplanung.de`. Uebernommen in W1 aus dem bisherigen lokalen Ordner
`centric-website` (Commit bd7d155 vom 2026-09-24, ohne Remote, V3-Gestaltung); seit W5
in V4-Gestaltung und inzwischen in Crystal 1.5 (siehe unten). Die Anwendung unter `https://app.centric-dienstplanung.de` ist
getrennt und liegt in `src/` und `server/`.

Dieser Ordner aendert die Live-Seite nicht. Es gibt hier keine Auslieferung.

## Inhalt

| Pfad | Zweck |
|---|---|
| `build.py` | Generator: Seiten, Preise, V4-Tokens, CSS, JS in einer Datei (nur Python-Standardbibliothek) |
| `assets/fonts/` | Geist (variabel, woff2, Lateinisch; OFL 1.1, Lizenztext `Geist-OFL.txt`), byte-gleich zu `src/crystal15/Geist.woff2` der Anwendung |
| `quelle/crystal.css`, `quelle/demo.js` | Crystal-1.5-Schicht (Glas, Lichtkanten, reiner CSS-Verlauf, Formen; keine Farbwerte, nur Variablen) und die Beispielansichten (Wochenplan, Besetzung, Antraege; kleines eigenes Skript, ohne Skript bleibt der statische Inhalt) |
| `tarife-vorschau.json` | Vorbereitete Tarifstruktur auf Basis der Preisversion `2026-12-24` (BE-02 / PREISARCHITEKTUR 2027: Basis 89 €, Business 249 €, Enterprise 599 € mit 2 Inklusivpaketen, Corporate 999 € mit 3 Inklusivpaketen, Individual ab 1.299 €, `standortStaffel: []`, Zusatz-Standort 49 €, Zusatz-Planer 29 €, Zusatz-Betriebsleiter 39 €, 10 % Jahresvorauszahlung, 20 % Pilot; `buchungAktiv: false`), nur sichtbar mit `CENTRIC_TARIFVORSCHAU=1`; aktive Quelle bleibt `preise.json` (ebenfalls Preisversion `2026-12-24`, abgeleitet aus `server/lib/preise.mjs`) |
| `assets/marke/` | C-Bildmarke und Wortmarke (hell/dunkel), byte-gleich zu `public/*.svg` der Anwendung |
| `DIST-SHA256` | SHA-256 jeder erzeugten Datei (39 Dateien, Pfade relativ zu `dist/`) |
| `README-QUELLE.md` | Original-README der Quelle (V3-Gestaltung, historisch), nur LF-Zeilenenden angepasst |

Das Bauergebnis (`dist/`) ist ein Artefakt und liegt nicht im Repo. Die
Pruefsummenliste ersetzt es.

## Bauen

```bash
python build.py                      # schreibt nach website/dist/ (steht in .gitignore)
CENTRIC_OUT=/pfad/ausgabe python build.py   # anderes Ziel, ausserhalb des Repos
```

Python 3, keine weiteren Pakete, kein Netzzugriff. Der Bau ist deterministisch:
feste Daten, LF-Zeilenenden, keine Uhrzeit, keine Zufallswerte. Zwei Bauten
ergeben dieselben Bytes. Zwei Umgebungsvariablen setzen die einzigen absoluten
Adressen (`CENTRIC_APP`, `CENTRIC_WEBSITE`); ohne sie gelten die Live-Adressen.
Die Pruefung unten loescht beide Variablen vor dem Bau.

Schrift, Lizenztext und Marken-SVGs werden byte-genau kopiert. Deshalb steht in
`website/.gitattributes` fuer `assets/**` die Einstellung `-text`: kein
Zeilenenden-Umbau, auch nicht durch `core.autocrlf`.

## Pruefsummen

`DIST-SHA256` hat das Format `<sha256>  <pfad>` (zwei Leerzeichen, sortiert).
Nachtrag (V4-Tokens Version 3): nur `assets/style.css` neu — Früh/Spät/Nacht in den Schichttönen der Referenz
wie im Monatsplan der Anwendung, aktiver Navigationseintrag als dunkle (hell) bzw. helle (dunkel) Pille wie die
Pillen-Navigation der Anwendung. Inhalte unveraendert.

Stand 2026-12-31 (W26-08 / B-04, BE-02, Crystal 1.5): 39 Dateien in
`DIST-SHA256` (17 HTML-Seiten inkl. `wissen-rotation.html`, `demo.html` und `danke.html`, `sitemap.xml`, `robots.txt`,
`manifest.webmanifest`, `assets/style.css`, `assets/optik.css`, `assets/optik.js`, `assets/site.js`,
`assets/thema.js`, `assets/ads-config.js`, `assets/consent-ads.js`, `assets/horizont.svg`, 4 PNG-Icons/OG-Vorschau, `assets/fonts/Geist.woff2`,
`assets/fonts/Geist-OFL.txt` sowie 5 Marken-SVGs unter `assets/marke/`). Preisquelle: `preise.json` und
`tarife-vorschau.json` stehen beide auf Version `2026-12-24` (`buchungAktiv: false`, `FREIGABE_STAND.grundtarife = "technisch verfügbar"`).

Stand 2026-12-03 (Designreferenz des Betreibers, V4-Tokens Version 2, historisch): 26 Dateien, alle mit neuen
Bytes; die drei Inter-Dateien sind durch Instrument Sans ersetzt (`assets/fonts/instrument-sans-*.woff2`,
`assets/fonts/InstrumentSans-OFL.txt`). Inhalte und Funktionen unveraendert.

Stand 2026-12-07 (technische Auffindbarkeit, `docs/acc45/SEO-TECHNIK-2026-12-07.md`): die 15 Seiten und `sitemap.xml`
mit neuen Bytes (canonical, `og:url`, `og:site_name`, `noindex` auf `404.html`, Schema.org `WebSite` auf der Startseite,
Startseite in der Sitemap als `/`). Sichtbare Inhalte unveraendert.

Stand W5 (2026-12-01): erzeugt aus dem Bau dieser Quelle in V4-Gestaltung, 26 Dateien
(15 Seiten, `sitemap.xml`, `robots.txt`, `assets/style.css`, `assets/site.js`,
`assets/thema.js`, drei Schriftdateien, drei Marken-SVGs). Weggefallen gegenueber W4:
Jura, Instrument Sans, Geist Mono, Drei.js samt Lizenz, `assets/halle.js`,
`assets/favicon.svg`. Alle uebrigen Dateien haben neue Bytes.

Stand W4 (2026-11-24, historisch): erzeugt aus dem Bau dieser Quelle nach der Umstellung der
Branchenpakete auf "In Vorbereitung" (siehe unten). Acht Dateien haben sich gegenueber
dem Stand W1 geaendert: `index.html`, `branchen.html`, `preise.html`, `funktionen.html`,
`faq.html`, `ueber-uns.html`, `wissen.html` (Paketpreise, Paketschalter und "enthalten"-Aussagen entfernt,
"In Vorbereitung" ergaenzt) und `assets/style.css` (eine Zeile: Status im Branchenband
bricht unter den Text um). Alle anderen 24 Dateien sind unveraendert. Der Stand W1
(2026-11-24, vor W4) war byte-gleich zu:

- dem bisherigen lokalen `dist/` (32 von 32 Dateien),
- dem Archiv `centric-website-dist.tgz` auf `origin/website/dist` (32 von 32 Dateien),
- der Live-Auslieferung (15 von 15 stichprobenartig gepruefte oeffentliche Dateien).

Die Live-Seite (V3, Stand 2026-11-04) bleibt bis zu einer Auslieferung unveraendert; seit W5
weicht jede Datei bewusst von ihr ab. Eine Auslieferung ist ein
eigener Freigabeschritt (Entscheidung P2-44).

Die Archiv-Summe `69f51e70...84c8` (`SHA256SUMS` auf `website/dist`) gilt fuer das
tgz als Ganzes. Der tar-Container ist nicht Teil dieser Liste.

Pruefung im Repo: `pruefungen/website-quelle.test.js` (Teil von
`npm run pruefung:smoke-tageswechsel`). Der Test baut zweimal in Temp-Ordner, vergleicht
jede Datei mit `DIST-SHA256` und stellt sicher, dass nichts im Repo-Baum entsteht.
Ohne Python 3 auf dem Rechner laeuft der Bau-Teil lokal als `skip`; Umgebungsvariable
`WEBSITE_PYTHON` nennt dann den Interpreter. In der CI (Umgebungsvariable `CI`
gesetzt) ist fehlendes Python ein Fehler, kein stilles Ueberspringen.

## Pruefsatz (Paket W2)

`e2e/website-pruefsatz.spec.mjs` (Projekt `website` in `playwright.config.mjs`, laeuft
in `npm run e2e`; lokal `npx playwright test --project=website`, `WEBSITE_PYTHON`
setzen). Er baut diese Quelle in einen Temp-Ordner, bedient ihn auf 127.0.0.1 und
prueft alle 15 Seiten bei 320, 390, 768 und 1280 px: kein Seitenscroll, keine
Konsolenfehler und keine fremden Anfragen, axe (WCAG 2.x A/AA, hell und dunkel),
interne Links, `mailto:`-Format, Pflichtseiten im Footer, Preise gegen
`src/stufen.js` und `src/standorte.js`.

Die Ausnahmeliste `e2e/website-axe-ausnahmen.json` ist seit W5 leer: jeder axe-Fund
(hell und dunkel) und jeder Seitenscroll schlaegt fehl. Hell/Dunkel ist ein Gate (System,
feste Wahl, gemerkt, Knopf). Die ausgelieferten Bytes aendert der Pruefsatz nicht. Die
Branchenpakete folgen seit W4 dem Paketzustand der Anwendung (siehe unten): kein Preis
und kein Schalter fuer ein Paket unter Zustand 5; der Test wird rot, sobald ein Paket
freigegeben wird und die Website nicht bewusst nachzieht.

Eine bewusste Aenderung an `build.py` oder an `assets/` aendert die Bytes. Dann
erzeugt man `DIST-SHA256` neu und nennt den Grund im PR:

```bash
CENTRIC_OUT=/tmp/web python website/build.py
(cd /tmp/web && find . -type f | LC_ALL=C sort | xargs sha256sum | sed -E 's#^([0-9a-f]{64}) [ *]\./#\1  #') > website/DIST-SHA256
```

## Auslieferung

Die Auslieferung selbst ist eine Freigabe-Kategorie und braucht den Betreiber
(P2-44). Die Skripte dafuer liegen unter `deploy/website/` (Ablauf:
`deploy/website/dist-bauen.md`, `docs/DEPLOY-HAUPTWEBSITE.md`).

Vorbereitung in diesem Ordner (Paket W6, liefert nichts aus): `archiv-bauen.sh`
baut das Archiv `centric-website-dist.tgz` nur aus einem eingecheckten Stand, dessen
Bau Datei fuer Datei `DIST-SHA256` entspricht, und zwar reproduzierbar (fester
Zeitstempel in UTC, sortierte Namen, normierte Rechte, gzip ohne Name/Zeit):

```bash
bash website/archiv-bauen.sh /pfad/ziel     # WEBSITE_PYTHON setzt den Interpreter
# ARCHIV=/pfad/ziel/centric-website-dist.tgz
# ARCHIV_SHA256=<64 hex>        Summe des Archivs (verbindlich nur aus dem Linux-CI/Workflow)
# QUELL_COMMIT=<commit>         gepruefter Quellstand (website/ unveraendert zum Commit, sonst Abbruch)
# DIST_LISTE_SHA256=<64 hex>    Summe von website/DIST-SHA256
# DATEIEN=36
```

Pruefung: `pruefungen/website-archiv.test.js` (zwei Laeufe = byte-gleiche Summe, Abbruch bei
geaenderter Quelle oder zusaetzlicher Datei; in der CI ist fehlendes Python oder GNU tar ein
Fehler, kein Ueberspringen).

**Verbindlich ist die Summe aus dem Linux-CI/Workflow.** Eine lokal gebaute Summe (z. B.
Windows/Git Bash) ist nicht massgeblich; andere tar-/gzip-Fassungen koennen andere Bytes
erzeugen.

Schnittstelle zum vorbereiteten autonomen Weg (Modell C, Sicherheitsreview #725 B-3): Der
Workflow baut das Archiv **selbst** aus dem geprueften Quell-Commit (Linux-Runner, dieses
`archiv-bauen.sh` aus genau diesem Commit), die Bindung an `website/DIST-SHA256` prueft das
Skript, und weitergegeben wird die dabei ermittelte `ARCHIV_SHA256`. Es gibt keine freie
Summen-Eingabe und kein Archiv, das von einem beschreibbaren Zweig uebernommen wird; der
Zweig `website/dist` ist hoechstens Transportweg fuer genau dieses Archiv oder entfaellt
(Workflow-Artefakt). Das Einspielen ruft `deploy/website/website-ausliefern.sh` unveraendert
auf. `deploy/website/DIST-SHA256.txt` (Weg ueber `website-konsole.sh`) wird erst mit der
Auslieferungsfreigabe geaendert.

Hinweise fuer den Workflow-PR (Modell C), damit die Bindung an den geprueften Stand nicht
verloren geht:

- `QUELL_COMMIT=keiner` ablehnen (dann lief das Skript ausserhalb eines Git-Arbeitsbaums);
  `QUELL_COMMIT` muss gleich dem ausgecheckten, freigegebenen Commit sein.
- Exit-Code ungleich 0 oder eine fehlende Zeile (`ARCHIV`, `ARCHIV_SHA256`, `QUELL_COMMIT`,
  `DIST_LISTE_SHA256`, `DATEIEN`) ist ein Abbruch; `ARCHIV_SHA256` muss 64 Hexzeichen haben.
- `DIST_LISTE_SHA256` gegen die Summe von `website/DIST-SHA256` im selben Commit pruefen,
  `DATEIEN` gegen deren Zeilenzahl.
- Das Skript aus dem ausgecheckten Commit ausfuehren, nicht aus einem anderen Stand.

## Branchenpakete: "In Vorbereitung" (Paket W4)

*(Nachtrag zum Soll/Ist-Stand `P27-3`, `2026-12-21`: `build.py` fuehrt inzwischen keine eigene `PAKET_ZUSTAND`-Tabelle mehr, sondern liest `website/preise.json`, erzeugt mit `node werkzeug/website-preise.mjs` aus `server/lib/preise.mjs` (`PREISVERSION_2027`) und `server/lib/paketstand.mjs`; geprueft durch `pruefungen/website-quelle.test.js` und `pruefungen/p27-preisarchitektur-60.test.js`. Reale interne Individual-Staffeln stehen nie im Git-Repo.)*

Betreiberentscheidung 2026-11-24 (P2-39, Option A): Nicht verfuegbare oder nicht
buchbare Module und Tarife sind als "In Vorbereitung" gekennzeichnet. In `build.py`
steht die Tabelle `PAKET_ZUSTAND` (Paket -> Zustand 1 bis 5, wie `paketZustand` in
`server/lib/paketstand.mjs`). Nur Zustand 5 zeigt einen Preis, einen Schalter im
Preisrechner und die Aussage "Zwei Branchenpakete enthalten". Alles andere, auch ein
Paket ohne Eintrag oder mit ungueltigem Wert, ist "In Vorbereitung - noch nicht
buchbar" (fail-closed). Preisrechner, Tabellen, Karten und Texte werden aus dieser
Tabelle erzeugt; die Zielpreise (`zielpreis`) werden nur ueber `paket_preis()` gedruckt.
Wird ein Paket in der Anwendung freigegeben (`PAKET_FREIGABEN`), aendert man bewusst
nur diese Tabelle; `pruefungen/website-quelle.test.js` (Block W4) und der
Pruefsatz W2 verlangen dann Preis und Schalter gleich dem Zielpreis der Anwendung.

## V4-Gestaltung (Paket W5)

Betreiberentscheidung 2026-11-04 (V4-Logo verbindlich, Hell/Dunkel) und
`design/v4-glass/DESIGNSYSTEM.md` (Seitenfamilie "Oeffentliche Website": identische
Marke, deutlich weniger Glas als die App). Umgesetzt:

- Marke: C-Bildmarke und Wortmarke als die kanonischen SVG-Dateien der Anwendung
  (`assets/marke/`), dunkle Wortmarke auf hellen, helle auf dunklen Flaechen; Favicon =
  Bildmarke. Das Dreiband-Logo und die WebGL-Halle (V3, Drei.js) sind entfernt.
- Tokens: `V4_FARBEN`, `V4_GLAS`, `V4_VERLAUF` in `build.py` mit denselben Werten wie
  `src/v4/tokens.js` (Pruefung W5 in `pruefungen/website-quelle.test.js`); Radien,
  44-px-Bedienziele, Fokusring in `--fokus`.
- Hell/Dunkel: ohne Wahl folgt die Seite dem System (auch spaeteren Aenderungen), der
  Knopf im Kopf schaltet System, Hell, Dunkel; die feste Wahl bleibt je Geraet gemerkt
  (`localStorage`, `centric.thema`). `assets/thema.js` laeuft im Kopf (kein Aufblitzen,
  CSP `script-src 'self'` ohne Inline-Skript). Ohne Skript gilt das System.
- Barrierefreiheit: alle Funde aus `e2e/website-axe-ausnahmen.json` behoben (Liste leer),
  Verweise im Fliesstext unterstrichen, Tabellenrahmen fokussierbar, Ueberschriften
  brechen um, Sprunglink sichtbar bei Fokus.
- Weg in die Anwendung: Die Anwendung wertet beim Aufruf keinen Anker aus (ohne
  Sitzung zeigt `src/main.jsx` die Anmeldung mit Zugangscode; nur `?ansicht=` aus
  `src/verknuepfung.js` wird gelesen). Alle Verweise gehen daher auf
  `CENTRIC_APP` + `/` ("Anmelden"). Einen Knopf "Testen" gibt es nicht, solange
  Selbststart und Demozugang der Anwendung aus sind (`CENTRIC_SELBSTSTART`,
  `CENTRIC_DEMO` nicht gesetzt); "Vorfuehrung anfragen" und "Angebot anfragen" gehen
  auf das Kontaktformular.
- Inhalte: sachlicher Hinweis "Vor der Markteinfuehrung" auf jeder Seite, Preise als
  geplantes Angebot (`2026-12-21`, Online-Buchung deaktiviert) gekennzeichnet; entfernt bzw. korrigiert sind die erfundenen
  Kundenstimmen, die Zahl "261 Selbsttests", Zeitversprechen ("meist in unter einer
  Stunde", "am selben Werktag"), die Anmeldung per E-Mail und Passwort (die Anwendung
  meldet mit Zugangscode an) und der Dateiimport als verfuegbar (Server-Schalter aus,
  "in Vorbereitung"). Rechtstexte (Impressum, Datenschutz, Barrierefreiheit) sind inhaltlich
  unveraendert; in `agb.html` wurde nur § 4 (Vergütung) auf `2026-12-21` nachgezogen.

## Offen

- Preise: die Tarifzahlen in `build.py` sind eine zweite Fassung neben
  `src/stufen.js` (App-seitig test-fixiert). Die Paketpreise erscheinen erst wieder,
  wenn ein Paket Zustand 5 hat.
- Auslieferung des V4-Stands (neues Archiv, neue Archiv-Summe in
  `deploy/website/DIST-SHA256.txt`, Einspielen per `website-konsole.sh`): eigener
  Freigabeschritt des Betreibers (P2-44). `deploy/website/dist-bauen.md` nennt noch
  `three.min.js` im Archivinhalt.
## Crystal 1.5 (reiner CSS-Verlauf ohne Hintergrundbilder)

Gestaltung Crystal Light und Midnight Amber nach dem Website-Designpaket und der App-Palette (`src/v4/tokens.js`).

- Farben: eine Tabelle `CRYSTAL` in `build.py` (beide Themen); `quelle/crystal.css` enthaelt keinen Farbwert (Pruefung
  `pruefungen/website-crystal.test.js`). Die frueheren Bloecke `V4_FARBEN`/`V4_GLAS`/`V4_VERLAUF` bleiben als Referenz der Anwendung
  im Quelltext und sind an `src/v4/tokens.js` gebunden.
- Hintergrund: reiner Crystal-1.5-CSS-Verlauf (`radial-gradient` + `linear-gradient`) ohne Rasterbilder (`see-*.webp` entfernt) plus Lesefaeche fuer Kontrast ≥ 4,5:1.
- Schrift Geist (`assets/fonts/Geist.woff2`, OFL 1.1), Glas mit Rueckfaellen (ohne `backdrop-filter`,
  `prefers-reduced-transparency`, `prefers-contrast: more`, `forced-colors`), keine selbstlaufende Animation.
- Preise: aktive Quelle bleibt `preise.json` (Version `2026-12-24`, `server/lib/preise.mjs`, erzeugt via `node werkzeug/website-preise.mjs`). Mit `CENTRIC_TARIFVORSCHAU=1` wird auf `preise.html` zusaetzlich die vorbereitete Tarifstruktur aus `tarife-vorschau.json` (ebenfalls Version `2026-12-24`, `buchungAktiv: false`) angezeigt (kostenpflichtige Online-Buchung deaktiviert).
- `demo.html`: eigenstaendige Beispielansicht mit erfundenen Daten, `noindex`, nicht in `sitemap.xml`, Verweis nur von `funktionen.html`.
