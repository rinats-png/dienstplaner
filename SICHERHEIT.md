# Sicherheit — Stand und Nachweis

> **Einordnung (2. November 2026, Review WP-10):** Die Bewertungen unten stammen überwiegend aus
> **September 2026** (Netlify-Zeit) und sind **kein aktueller Nachweis**. Maßgeblich für Lese- und
> Schreibrechte ist heute `RECHTEMATRIX.md` mit den zugehörigen Prüfungen
> (`pruefungen/rechtematrix-zeilen.test.js` u. a.). Wo diese Datei etwas anderes sagt, gilt die
> Rechtematrix; die Abschnitte hier sind bei Gelegenheit zu überarbeiten und neu zu datieren.
>
> **Fachprüfungen auf dem Server (Stand 2. November 2026, WP-22; vorher Lücke aus WP-11):** Der Server prüft jede neue
> oder geänderte Einteilung mit derselben Fachprüfung wie die Oberfläche (`einteilungsBefunde`,
> `server/lib/fachpruefung.mjs`) — ausdrücklich in `abweichungen` und mittelbar über Dienstarten, Dienstzeiten,
> Schichtfolge, Versatz, Zugehörigkeit, Teilzeit, Ein- und Austritt (120 Tage voraus, nur geänderte Einteilungen).
> Sperrend und damit abgewiesen (403): Schutzregeln, Bestand, Einschränkungen an der Person (keine Nacht, kein
> Alleindienst, Höchstzahl Dienste je Woche), gesetzliche Qualifikationen, Einweisung je Gerät, Ruhezeit unter 11
> Stunden. Warnend und nur mit Bestätigung im selben Speichervorgang (sonst 409 mit neutraler Befundliste):
> betriebliche Qualifikation, Ruhezeit unter der Vorgabe des Betriebs, unterschrittene Mindestbesetzung, weiche
> Schutzbefunde — bei strukturellen Änderungen auch als Sammelbestätigung je Regel, Einheit und Zeitraum (Review B1).
> Ein Dienst über zehn Stunden ist nur ein Hinweis (Nutzerentscheidung; § 7 ArbZG verantwortet der Betrieb);
> Rufbereitschaft zählt nicht als Arbeitszeit. Dienstarten schreiben Leitung und Planung (`org.edit` oder
> `pattern.edit`), alle anderen werden abgewiesen. Die Nachrechnung gibt der Event-Loop nach (höchstens 15 ms am Stück),
> bricht nach 8 s mit 503 ab und ist je Raum auf 10 Strukturänderungen je Minute gebremst (429; Review B2). Die
> Schichtverantwortung sieht in einer 409 nie Fremdes: Wirkt ihre Änderung außerhalb ihres Bereichs, sperrt sie ohne
> Kennung (Review B4). Schutzangaben werden immer gespeichert (Nachprüfung 9717ddf). **Grenzen:**
> Posten (aus einem Gruppendienst besetzt) und die Feiertagsanhebung der Mindestbesetzung rechnet nur die Oberfläche;
> der Durchschnitt von acht Stunden über sechs Monate (§ 3 Satz 2 ArbZG) wird nicht je Einteilung geprüft; Tage
> jenseits von 120 prüft die Planprüfung. Nachweis: `docs/acc45/wp22-nachweis.md`.
> Nachprüfung WP-11: Jugendliche ab 16 sperrt der Server nur für 23–6 Uhr (20–23 Uhr „Achtung" oder, mit der per
> nur mit `org.edit` (Leitung; seit 06.12.2026, N-08 b) schaltbaren Einstellung `jugendschutz.mehrschichtig`, ein Hinweis); eine noch verwendete Dienstart lässt
> sich nicht löschen. Die Laufzeit jeder Nachrechnung gibt der Server ohne Personenbezug aus.

Diese Datei ist das Gegenstück zu zwei Prüfvorlagen: der „Security
Master Checkliste" für KI-gestützt entwickelte Anwendungen und dem
„Master Web Application Security & QA Handbook"
(github.com/nerajlal/Website-Security-). Sie hält fest, was CENTRIC
davon umsetzt, wo es umgesetzt ist, was bewusst anders gelöst wurde —
und was als Risiko bleibt. Sie ist das Release-Gate: Wer ausliefert,
geht sie durch.

Stand: September 2026. Geprüft durch: Rechteprüfung (`npm run
pruefung:rechte`, 87 Negativ- und Positivtests gegen den laufenden
Server), Sonden mit fünf Rollen-Tokens, Tastatur- und Ablaufproben im
Browser, statische Durchsicht.

Ergänzend liegt ein eigener **Penetrationstest** nach der Strix-Methodik
vor (OWASP Top 10:2025 + API Security Top 10:2023) — siehe
[`PENTEST.md`](PENTEST.md). Ergebnis: null ausnutzbare Schwachstellen,
34 belegt abgewehrte Angriffe. Wiederholbar mit `npm run pruefung:pentest`
gegen einen laufenden Dienst.

## Grundsatz

Der Browser ist keine Sicherheitsgrenze. Jede Entscheidung fällt in
`server/lib/rechte.mjs` und `server/funktionen/daten.mjs` — die
Oberfläche darf weniger anbieten als der Server erlaubt, nie mehr. Der
Server nimmt einen ganzen Bestand entgegen und übernimmt daraus nur, was
die Rolle ändern darf (`zusammenfuehren`); alles andere bleibt, wie es
gespeichert war. Ein manipulierter Client kann damit nichts erreichen,
was er nicht auch mit der ehrlichen Oberfläche dürfte.

## Die Checkliste, Punkt für Punkt

| Bereich | Stand | Wo |
|---|---|---|
| **Zugriff auf fremde Daten** | Jede Anfrage authentifiziert (Bearer-Token, serverseitige Sitzung); Betrieb kommt aus der Sitzung, nie aus der Anfrage; Personenbezug je Eintrag geprüft (`eigenesZusammen`), Bereichsbezug je Person und Tag (`einheitDarf`). Private Felder anderer Personen verlassen den Server nicht (`bestandFuerRolle`). | `rechte.mjs` |
| **Selbstpflege** | Was eine beschäftigte Person an der eigenen Person ändern darf, steht als Positivliste (`SELBST_FELDER`): Erreichbarkeit, Zustellwege, Verfügbarkeit, Darstellungsvorlieben. Qualifikationen, Nachweise, Kompetenzen, Vertrag und Einschränkungen bleiben, wie die Leitung sie eingetragen hat. | `rechte.mjs` |
| **Rollen** | Rollen serverseitig; die Rolle einer Sitzung ergibt sich aus der Person im Betrieb, nicht aus dem Code (`wirksameRolle`). Rollenwechsel nur nach Rang (`rollenvergabe.mjs`), Selbstbeförderung wird verworfen. Beschäftigten-Codes ohne Person entstehen nicht. | `rechte.mjs`, `rollenvergabe.mjs`, `einrichten.mjs` |
| **Privilegierte Aktionen** | Zugänge sperren, Sicherungsschlüssel anlegen, Wiederherstellen, Datenraum löschen verlangen eine Anmeldung, die jünger als 20 Minuten ist (`frisch`). Betreibersitzungen laufen nach 2 h ab und werden nie im Browser gemerkt. | `daten.mjs`, `speicher.js` |
| **Anmeldung** | Kein Kennwort, ein Zugangscode mit ~9,5·10¹⁶ Möglichkeiten. Abgelegt als HMAC-SHA256 mit Pfeffer aus der Umgebung (`CENTRIC_PFEFFER`); in der Auslieferung (`NODE_ENV=production`) startet der Server ohne Pfeffer nicht (ABN-C1); der ungesalzene SHA-256-Weg bleibt nur Entwicklung und Test. Zeitkonstanter Vergleich, gleichlange Antwortzeit für falsche Codes, keine Kontenauflistung. | `codes.mjs`, `daten.mjs` |
| **Brute Force** | Bremse in drei Dimensionen (Herkunft, Zielbetrieb, Gesamt) mit steigender Sperre; optional atomar über Redis (`REDIS_REST_URL`). Anmelden 8/5 min (Fehlversuche; gelungene Anmeldungen werden bei Ziel und Gesamt zurückgenommen, WP-47), Einrichten 5/10 min, Selbststart 3/h. Lastgrenzen für ehrliche Spitzen: Stempeln 10/min je Person und Raumdeckel nach Betriebsgröße, gelungene Anmeldungen 1000/5 min je Betrieb — jede Abweisung mit `Retry-After`. | `schutz.mjs` |
| **Sitzungen** | Zufälliges 256-Bit-Merkmal, nur der Hash liegt im Speicher. 12 h absolut, 30 min Untätigkeit, Betreiber 2 h. Abmelden löscht serverseitig; Sperren eines Zugangs beendet dessen Sitzungen. Merkmal im `sessionStorage`, nur auf Wunsch im `localStorage` (nie für Betreiber). | `daten.mjs`, `speicher.js` |
| **Datenablage** | Dateien unter `/data` im Container (Bind-Mount, Rechte 700, Dateien 600), nur über die Funktionen erreichbar, kein Port, kein Fremddienst. Kein SQL, also keine Injektion; Schlüssel werden zu Dateinamen kodiert (kein Zeichen außer `A–Z a–z 0–9 _ -` bleibt roh, kein Schlüssel verlässt sein Verzeichnis) und aus Sitzungsdaten gebaut, nie aus freiem Text (Ausnahme: Raumname des Betreibers, geprüft gegen `^[a-z0-9][a-z0-9_-]{2,79}$`). Schreiben ist atomar (Zwischendatei, fsync, umbenennen). Form des Bestands wird vor dem Schreiben geprüft (`pruefeGestalt`); Schrumpfung über 34 % löst eine Sicherung aus. | `ablage.mjs`, `bestand.mjs`, `gestalt.mjs` |
| **Container** | Schreibgeschütztes Dateisystem, alle Capabilities abgelegt, `no-new-privileges`, Benutzer 1000, Speichergrenze, kein veröffentlichter Port — erreichbar nur für Caddy über das Docker-Netz `proxy`. Geheimnisse kommen aus einer `.env` mit Rechten 600, nie aus dem Bild. | `deploy/compose.yml`, `Dockerfile` |
| **Geheimnisse** | Keine im Quelltext, im Bundle, im Bild, in Git oder in Fehlermeldungen (geprüft). Alles über die Umgebung des Containers: `CENTRIC_PFEFFER`, `RESEND_API_KEY`, `VAPID_*`, `REDIS_REST_*`; `CENTRIC_ADMIN` nur vorübergehend bis zum ersten benannten Verwalterkonto. Verwalterschlüssel zeitkonstant verglichen, nur als Prüfsumme gespeichert. Secret-Scan läuft in der CI. | `.github/workflows/sicherheit.yml`, `verwalter.mjs` |
| **API** | Jeder Endpunkt hat Rolle und Umfang; Rumpf höchstens 6 MB (413), kaputtes JSON 400 statt 500; Antworten `no-store` und `nosniff`; keine Debug- oder Testpfade (`/einrichten` verlangt den Verwaltungsschlüssel). | `daten.mjs` |
| **Eingaben** | Der ganze Bestand wird strukturell geprüft; Kennungen müssen eindeutig sein; Tagesschlüssel haben die Form `personId\|Datum`. Obergrenzen gegen Wucher: höchstens 100.000 Zeichen je Feld und feste Mengen je Liste (etwa 20.000 Personen, 500 Dienstarten) — beides gibt 422 statt eines unbrauchbaren Betriebs. Keine URLs werden verarbeitet (kein SSRF-Vektor); Mail geht nur an `api.resend.com`. | `gestalt.mjs`, `zustellung.mjs` |
| **XSS / CSRF / Browser** | React ohne `dangerouslySetInnerHTML`; CSP `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'self'`; keine Cookies, also kein CSRF; alle Schreibwege sind PUT/POST. Zusätzlich prüft jede Funktion bei zustandsändernden Anfragen den `Origin` gegen die eigene Adresse (`herkunftErlaubt`) — ein fremdes Blatt kommt damit auch dann nicht durch, wenn eines Tages doch ein Cookie dazukäme. | `server.mjs`, `schutz.mjs` |
| **HTTPS / Header** | TLS und Weiterleitung von HTTP durch Caddy; HSTS ein Jahr inkl. Subdomains (Caddy und Server); `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (nur Ortung, nur eigene Seite), `X-Frame-Options`, CSP auf jeder Antwort des Servers. Kein CORS-Header — die API ist nur für die eigene Herkunft. | `server.mjs` (`SICHERHEIT`), `/opt/proxy/sites/*.caddy` |
| **Dateien** | Es gibt keinen Upload. Nachweise werden als Fundstelle (Text) geführt, das Dokument bleibt in der Personalakte. | — |
| **Fehler** | Nach außen nur „Serverfehler"; Einzelheiten im Protokoll. Keine Stacktraces, Pfade oder Merkmale in Antworten. | `daten.mjs` |
| **Protokoll** | Anmeldungen, Fehlversuche, Sperren, Abweisungen, Rollenverstöße, Löschungen — je Eintrag eine Datei. Jeder schreibende Vorgang führt Rolle, Personenkennung, Weg und Verfahren mit, die Herkunft als gekürzten Hash. Nie Namen, Codes, Merkmale oder Planinhalte. | `schutz.mjs`, `daten.mjs` |
| **Datenschutz** | Datenminimierung nach Rolle beim Lesen; Gesundheitsdaten (Krankheitsgrund, Masernschutz) nur als Status; Löschlauf nach Art. 17 DSGVO (`aufbewahrung.js`) mit Fristen; Datenraum-Löschung (Betreiber oder täglicher Löschlauf für Testbetriebe: 30 Tage Test + 90 Tage Aufbewahrung) entfernt Bestand, Scherben, Stände, Sicherungen, Codes, Sitzungen samt Sicherungsschlüsseln und Kalender-Feeds — der Kern zuletzt, damit ein abgebrochener Lauf nachholbar bleibt; jeder Lauf ist im Protokoll und in `aufraeumen:letzter` nachvollziehbar. Vollausgabe nur für die Leitung oder einen reinen Sicherungsschlüssel. | `aufbewahrung.js`, `raumloeschung.mjs`, `aufraeumen.mjs` |
| **Abhängigkeiten** | Lockfile, `npm audit` ohne Befund; CI bricht ab Schwere „hoch" (Laufzeit). Kein Fremdskript, keine Fremdschrift zur Laufzeit. | `sicherheit.yml` |
| **CI-Gate** | Lint → Typen → Regelwerk → Branchen → Untergrenzen → PPP-RL → Lenkzeiten → Aufbewahrung → Codes → Scherben → Ablage → Bremse → Server → Bereitstellungsskript → Matrix → Build → Bild bauen → je frischer Container: Rechte, Verwalter, Demo, Sicherung, Bremse; daneben Audit, Secret-Scan, Musterprüfung. Ausgeliefert wird nur ein Bild, das diese Kette bestanden hat (`Auslieferung` → GHCR). | `.github/workflows` |
| **Regelstand** | Jede Planänderung trägt die Fassung des Regelwerks (`REGELSTAND`), die Prüfansicht nennt sie samt Quellen. Ein Befund ohne Regelstand ist eine Behauptung. | `regelwerk.js` |
| **DevTools** | Keine Geheimnisse im Bundle, keine Sourcemaps in Produktion, keine versteckten Adminfunktionen — der Server weist alles ab, was die Rolle nicht darf (Tests S1–S8). | — |
| **PWA / Offline** | Der Dienstarbeiter hält nur die Schale und die letzte Antwort auf `GET /api/bestand` (bereits nach Rolle gefiltert). Abmelden löscht diesen Speicher. Schreiben offline wird gepuffert und beim Zurückkehren erneut durch den Server geprüft. | `public/sw.js`, `speicher.js` |
| **KI in der Anwendung** | Keine. Die Anwendung ruft kein Sprachmodell auf. | — |

## Das QA-Handbuch: die Punkte über die Sicherheit hinaus

Das zweite Handbuch prüft nicht nur Sicherheit, sondern auch
Datenbankintegrität, Negativtests, Last, Barrierefreiheit und
Auslieferung. Was davon hier zutrifft:

| Punkt | Stand |
|---|---|
| **Statuscodes** | 401 ohne Anmeldung, 403 bei Rollenverstoß, 404 für fehlende Datensätze, 400 für kaputte Anfragen, 422 für unbrauchbare Form, 409 bei Konflikt, 413 für zu große Rümpfe, 429 bei Bremse. Alles als JSON, nie als HTML-Seite. |
| **Doppelte Datensätze** | Kennungen sind eindeutig (`pruefeGestalt`). Ein zweiter gleicher Antrag derselben Person für denselben Zeitraum wird abgefangen statt doppelt angelegt — der Doppelklick im Bus war der Normalfall, nicht die Ausnahme. |
| **Waisen** | Es gibt keine. Personen werden nie gelöscht, sondern tragen ein Austrittsdatum; der Löschlauf nach Art. 17 DSGVO anonymisiert sie, statt sie aus der Liste zu nehmen. Ein gelöschter Betrieb nimmt seinen ganzen Datenraum mit. |
| **Transaktionen** | Kein Mehrschritt-Schreiben: Ein Bestand wird als Kern und Monatsscherben abgelegt, der Zeiger auf den neuen Stand wird zuletzt gesetzt. Bricht etwas dazwischen ab, gilt weiter der alte Stand. |
| **Pagination** | Bewusst anders: Die Anwendung arbeitet offline-fähig auf dem ganzen Betrieb. Statt Seitenweise gibt es die Zerlegung in Monatsscherben — geschrieben wird nur der geänderte Monat, und zwei Planer an verschiedenen Monaten stören einander nicht. |
| **Tastaturbedienung** | Blätter fangen den Fokus, geben ihn beim Schließen zurück und schließen mit Escape — auch wenn der Fokus daneben liegt. Jede klickbare Zelle, Karte und Zeile ist eine Schaltfläche mit Fokus, Enter und Leertaste (`klickbar()`); liegt darin ein eigenes Bedienelement, gehört der Tastendruck ihm. Der Monatsplan ist ein `role="grid"` mit Pfeiltastensteuerung. Ein Tastaturlauf über 90 Sprünge fand keine Falle und keinen Halt ohne sichtbaren Fokus. |
| **Vorlesesoftware** | Blätter sind `role="dialog"` mit `aria-modal`, die Befehlssuche ist eine `combobox` mit `listbox` und `aria-activedescendant`; Zustände tragen `aria-pressed`, `aria-expanded`, `aria-current`; Meldungen laufen über `aria-live`. Jede Fläche ohne eigenen Text trägt eine Beschriftung — Planzelle, Balken, Kalendertag, Fortschrittspunkt. |
| **Kontrast** | Gemessen statt geschätzt: `npm run pruefung:kontrast` rechnet die relative Leuchtkraft nach WCAG 2.1 nach und prüft jede Paarung, die tatsächlich vorkommt, in beiden Paletten — 4,5:1 für Text, 3:1 für Bedienelemente. Die erste Messung fand fünf Verstöße, darunter weiße Schrift auf Türkis mit 2,23:1 auf jeder Hauptschaltfläche im Dunkelmodus. Dazu ein Feldmodus mit größerer Schrift für die Arbeit draußen; Zustände werden nie allein über Farbe gezeigt. |
| **Dateiuploads** | Es gibt keine. Nachweise werden als Fundstelle geführt — damit entfallen MIME-Prüfung, Pfadwanderung und Schadsoftware im Speicher als Angriffsfläche. |
| **CI/CD** | Drei Läufe: `Prüfung` (jeder Push: alle Prüfungen, Bild bauen, serverseitige Prüfungen gegen den Container), `Sicherheit` (Audit, Secret-Scan, verbotene Muster) und `Auslieferung` (von Hand: Bild bauen, Rechteprüfung gegen den Container, nach GHCR). Ein roter Lauf blockiert. Auf dem VPS: `docker compose pull && up -d`, Rollback über das vorige Bild. |

Offen aus diesem Handbuch: rund dreißig weitere klickbare Zellen der
Schreibtischansicht (Monatsplan, Listen) sind noch keine Schaltflächen;
ein Durchgang mit einer Vorlesesoftware und eine Messung der
Kontrastwerte nach WCAG AA stehen aus.

## Was bewusst anders ist als in der Liste

- **Kein Kennwort, kein Reset, keine MFA.** Der Zugangscode ist das
  einzige Geheimnis; er wird von der Leitung ausgegeben und kann von ihr
  jederzeit zurückgezogen werden. Ein Reset-Weg per Mail wäre ein
  zweiter Angriffsweg. MFA für den Betreiber wäre der nächste Schritt —
  bis dahin: kurze Sitzung, kein Merken, frische Anmeldung für alles
  Unumkehrbare.
- **Kein Refresh-Token.** Eine Sitzung ist ein Merkmal mit Ablauf und
  Untätigkeitsgrenze; Verlängerung geschieht durch Benutzung. Ein
  zweites Merkmal brächte nur einen zweiten Weg, es zu verlieren.
- **Kein Row-Level-Security.** Es gibt keine Datenbank mit Zeilen; die
  Zeilenebene ist `zusammenfuehren`, geprüft durch 87 Tests.
- **Kein ORM, keine parametrisierten Abfragen.** Es gibt kein SQL. Der
  Speicher ist ein Schlüssel-Wert-Ablage, und die Schlüssel entstehen aus
  Sitzungsdaten, nie aus freiem Text.

## Der öffentliche Account-Login: was der Betrieb dafür setzen muss

Die Anmeldung mit E-Mail und Passwort (`POST /api/account/anmelden`) trägt
zwei Zusagen, die an der Umgebung des Containers hängen — nicht am Quelltext:

| Variable | Wirkung, wenn gesetzt | Wirkung, wenn nicht gesetzt |
|---|---|---|
| `CENTRIC_BASIS` | Vertrauensanker der Herkunftsprüfung: Nur dieser Ursprung gilt als eigen (`herkunftStreng`), und nur an ihn geht das Sitzungscookie. | Vorgabe `https://app.centric-dienstplanung.de`. Richtig für den heutigen Betrieb — **falsch, sobald die Anwendung unter einer anderen Adresse läuft**. Dann wird jede Anmeldung abgewiesen (403), nicht fälschlich erlaubt. |
| `REDIS_REST_URL`, `REDIS_REST_TOKEN` | Die Bremse zählt atomar und über Instanzgrenzen hinweg. | Gezählt wird prozesslokal und über Vermerke in der Ablage. Im Container mit **einem** Node-Prozess ist das wirksam; bei mehreren Instanzen zählt jede für sich. |

Ohne Redis bleibt die Zusage begrenzt, aber beziffert: Fällt die Ablage aus,
zählt die Hauptbremse still null — sie wirft nicht, sie sieht nur nichts
(`schutz.mjs`). Deshalb gilt am Anmeldeendpunkt zusätzlich eine **Notbremse**
im Prozessspeicher: 20 Versuche je Herkunft und 200 Fehlversuche insgesamt, je
fünf Minuten; gelungene Anmeldungen zählen nicht mit. Der schlimmste Fall ist
damit rund 200 scrypt-Durchläufe je Fenster und Prozess statt unbegrenzt
vieler. Wer mehr Zusage will als „ein Prozess je Container", hinterlegt Redis.

Das Cookie heißt `__Host-centric_konto` und trägt `HttpOnly`, `Secure`,
`SameSite=Strict`, `Path=/` und keine Domain. `Secure` steht unabhängig von
jedem Kopf: Über eine ungesicherte Verbindung ist es damit nicht nutzbar — das
ist Absicht und setzt voraus, dass Caddy TLS beendet.

## Zweiter Faktor: Anzeige und Sicherung der Einrichtungswerte (Geführte Einrichtung, Nr. 47)

Die Prüfung im Server ist unverändert: Das Geheimnis und die zehn Wiederherstellungscodes liefert er je Einrichtung genau einmal.
Die Oberfläche (`src/komponenten/faktor-assistent.jsx`) hat dafür bewusst mehr Wege als die reine Anzeige:

- **QR-Code.** Er entsteht im Browser (`src/lib/qr.js`), ohne Dienst im Netz; die Adresse mit dem Geheimnis wird nicht gesendet,
  gespeichert oder protokolliert.
- **Schlüssel kopieren.** Der Kopierknopf legt das Geheimnis in die Zwischenablage des Geräts, damit die Einrichtung auf demselben
  Smartphone ohne Abtippen geht. Wer die Zwischenablage lesen kann (andere Apps, Zwischenablageverlauf des Systems), sieht es dort;
  die Anwendung löscht sie nicht und weist darauf hin.
- **Wiederherstellungscodes: Textdatei und „Alle kopieren“.** Das ist eine Lockerung der reinen Anzeige, damit sich die Codes
  ausdrucken oder in einem Passwortverwalter ablegen lassen. Die Datei landet im Download-Ordner des Geräts, die Kopie in der
  Zwischenablage; beides liegt danach außerhalb der Anwendung, das Löschen obliegt der Person (die Oberfläche sagt es).
  Die Anwendung selbst hält die Codes nur, bis die Person den Haken „abgelegt“ gesetzt und „Weiter“ gewählt hat; danach sind sie aus
  dem Zustand der Seite entfernt (geprüft in `pruefungen/faktor-assistent-ablauf.test.js`). Eine zweite Anzeige gibt es weiterhin nicht.
- **Uhrzeitprüfung.** Der Knopf „Uhr dieses Geräts prüfen“ ruft `GET /api/account/sitzung` ohne Cookie auf und liest nur den Kopf
  `Date`. Der Aufruf zählt in der Bremse `konto-sitzung` mit.

Offen bleibt, was die Anwendung nicht beherrscht: Verhalten von Browser, Betriebssystem und Authenticator-Apps im Umgang mit Zwischenablage
und Dateien. Die Oberfläche verspricht dazu nichts.

## Verbleibende Risiken

1. **Bremse unter echter Gleichzeitigkeit.** Ohne Redis kommen bei
   einem parallelen Schwarm mehr Versuche durch als die Grenze erlaubt
   (gemessen 55 von 60 über die Ablage allein, deutlich weniger mit der
   prozesslokalen Sperre — im Container läuft ein einziger Prozess). Der Suchraum des Codes macht das ungefährlich,
   aber sauber ist es erst mit `REDIS_REST_URL`.
2. **Betreiber ohne zweiten Faktor.** Wer den Betreibercode hat, hat
   alles — 2 h lang. Frische Anmeldung für Sperren und Löschen begrenzt
   den Schaden eines entwendeten Merkmals, nicht eines entwendeten Codes.
3. **Zugangscode auf dem Gerät.** Mit „angemeldet bleiben" liegt das
   Sitzungsmerkmal im `localStorage`. Ein fremdes Skript auf derselben
   Herkunft könnte es lesen — die CSP lässt keines zu, das ist die
   Verteidigung.
4. **Daten ruhen unverschlüsselt** unter `/data` auf dem VPS, geschützt
   durch Dateirechte (700/600), den Container-Benutzer und den Zugang zum
   Server. Die Anwendung verschlüsselt nicht zusätzlich; wer das braucht,
   verschlüsselt das Dateisystem des Servers oder auf Ebene des Raums.
5. **Branch-Schutz** auf GitHub ist Einstellungssache des Kontos und
   nicht aus dem Repository heraus erzwingbar. Empfohlen: `main` nur
   über Pull Request mit grüner Prüfung.
6. **Raten von Zugangscodes im ungünstigsten Fall (W120).** Ausgewertet
   wird jeder Fehlversuch über die Bremse `anmelden` und jede Anfrage
   während einer Sperre, solange die Durchlässigkeit gilt.
   - **Je Herkunft** (IPv4-Adresse bzw. /64) sind das höchstens 17
     Rateversuche je Sperre (W123 berichtigt): 8 frei, dann 9
     Sperrversuche. Der auslösende Versuch ist schon Sperrversuch Nr. 1;
     hart wird die Sperre erst mit Nr. 9, und dessen Code ist da schon
     ausgewertet. Die Sperre verdoppelt sich von 300 s bis 7200 s (Sperren
     ab 0, 300, 900 und 2100 s). Das ergibt höchstens 68 in der ersten
     Stunde und danach 8,5 je Stunde.
   - **Im ganzen Dienst** gelten 400 Fehlversuche je 5 min (genau
     gezählt, seit W118) und 1201 Sperrversuche je festem Fenster (5 min):
     Der Deckel von 1200 greift erst nach dem 1201., und dessen Code ist
     schon ausgewertet. Die Sperrversuche zählen gewichtet, je festem
     Fenster aber nicht mehr. Zusammen sind das höchstens 19 212
     Rateversuche je Stunde (12 · (400 + 1201)).
   - **Bei voller Dienstgrenze (W125):** Weist die Bremse über `ziel` oder
     `gesamt` oder die Notbremse ab, meldet sie nur eine kurze Wartezeit
     (ab 1 s). Die gezählte Sperre der Herkunft endet trotzdem frühestens
     nach `GRENZEN.anmelden.sperre` (300 s). Eine einzelne Herkunft wertet
     dann höchstens 9 Sperrversuche je Sperre aus und reißt den
     Dienst-Deckel nicht (W123 hatte das Gegenteil belegt, W124/W125
     prüfen es am Anmeldeweg). Den Deckel reißen weiter nur viele
     Herkünfte (rund 134); dann laufen gültige Codes über die Bremse.
     NAT bzw. Firmen-WLAN bei voller Gesamtgrenze: hart nach 9 statt 17
     eigenen Tippfehlern, höchstens 300 s. Ohne eigene Fehlversuche wird
     niemand gesperrt.
   - **Je Raum** gibt es für das Raten keine eigene Grenze, und es braucht
     keine: Ein falscher Code gehört zu keinem Raum, jeder Versuch rät
     gegen alle Codes zugleich.

   Bei 26¹² ≈ 9,5 · 10¹⁶ möglichen Codes (rund 56 Bit) ergibt das im Jahr
   etwa 1,8 · 10⁻⁹ je gültigem Code (19 212 · 8760 / 26¹²). Bei 10 000
   gültigen Codes ist im ungünstigsten Dauerangriff mit rund
   1,8 · 10⁻⁵ Treffern im Jahr zu rechnen.

   Die Lastbremse `anmelden-code` (20 je 5 min) greift erst nach einem
   gültigen Code und begrenzt nur die Anmeldungen mit einem bekannten
   Code. Dass sie gewichtet zählt (bis knapp das Doppelte im gleitenden
   Fenster), ist deshalb kein Raterisiko und bleibt so. Dasselbe gilt für
   `anmelden-erfolg`, `stempeln` und `stempeln-raum`.

## Vor jeder Auslieferung

- [ ] `npm run pruefung` grün, `Sicherheit`-Workflow grün.
- [ ] Keine offenen Befunde der Schwere „kritisch" oder „hoch".
- [ ] `CENTRIC_PFEFFER` in der Produktions-`.env` gesetzt und unverändert;
      `CENTRIC_ADMIN` **nicht** mehr gesetzt (`/einrichten/umgebung`:
      `ursprungsschluessel: false`, mindestens ein aktives Verwalterkonto).
- [ ] Das laufende Bild gehört zum Commit (`sha256sum` der Funktionen im
      Container gegen `git show`).
- [ ] Änderungen an `rechte.mjs` oder `daten.mjs` haben einen Test in
      `pruefungen/rechte.mjs`.
