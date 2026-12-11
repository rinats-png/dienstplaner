# Schalter des öffentlichen Selbststarts

`POST /starten` und `POST /starten/neu` (Oberfläche: „Eigenen Betrieb anlegen",
„Selbst starten", „30 Tage Testzeitraum") legen ohne Anmeldung einen Betrieb samt
Zugangscodes an. Dafür gibt es einen eigenen Schalter, getrennt von
`CENTRIC_PUBLIC_REGISTRATION` (der steuert nur `/api/registrierung*`).

## Standard: aus

| Umgebungsvariable | Wirkung |
|---|---|
| nicht gesetzt, `false`, `1`, `yes`, `TRUE`, leer, mit Leerzeichen | Selbststart **aus** |
| genau `true` | Selbststart **an** |

Bei „aus" antwortet der Handler nach der Pfad- und Methodenprüfung, aber **vor** Bremse,
Rumpf, Protokoll und Anlage mit `403`:

```json
{"ok":false,"fehler":"Der Selbststart ist derzeit nicht freigeschaltet. Zugang nur mit Zugangscode."}
```

Es entsteht keine Datei unter `CENTRIC_DATEN`: kein Raum, kein Konto, kein Zähler der Bremse,
kein Protokolleintrag, kein Eintrag in der Nachfassliste. Die Oberfläche zeigt die Meldung im
Formular an (`d.fehler`).

## Einschalten und zurücknehmen

1. In der `.env` auf dem Server `CENTRIC_SELBSTSTART=true` eintragen (Kommentar in
   `.env.example`), dann `docker compose up -d` (neu erzeugen, nicht nur neu starten).
2. Zurücknehmen: Zeile entfernen oder auf etwas anderes als `true` setzen, Container neu
   erzeugen.

## Prüfbefehl ohne Geheimnisse

Mit leerem Rumpf von außen aufrufen. Bei „aus" kommt `403` mit der Meldung oben; bei „an" ein
fachlicher Fehler (`400`, Betriebsname fehlt) und ebenfalls nichts angelegt:

```sh
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<host>/starten \
  -H 'content-type: application/json' -d '{}'
```

`403` heißt aus. Der Zustand der Anwendung selbst: `GET /gesund` wie bisher.

## Öffentlich ohne Sitzung erreichbare Pfade (Stand dieser Änderung)

| Pfad | Schreibwirkung ohne Sitzung | Schalter |
|---|---|---|
| `POST /starten`, `/starten/neu` | legt Raum, Betrieb, Zugangscodes, Nachfassliste an | `CENTRIC_SELBSTSTART` (Standard aus) |
| `GET /starten/modus` | keine; sagt nur, ob nur der Leitungscode entsteht (W74), und nennt den freigegebenen Rechtstextstand | `CENTRIC_SELBSTSTART` und freigegebener Rechtstextstand (sonst 403) |
| `POST /api/registrierung`, `/verifizieren`, `/passwort` | legt Konto und Token an, löst Mail aus | `CENTRIC_PUBLIC_REGISTRATION` (Standard aus) und freigegebener Rechtstextstand (sonst 404) |
| `GET /api/registrierung/angebot` | keine; sagt der Oberfläche, ob die Registrierung angeboten wird, und nennt den Rechtstextstand | wie die Registrierung (aus: 404) |
| `POST /api/demo`, `GET /api/demos` | öffnet eine 12-Stunden-Sitzung für einen vorhandenen Demozugang (nur Räume `demo-*`, keine Betreiberrolle); legt keinen Raum, kein Konto und keine Mail an | `CENTRIC_DEMO` (Standard aus, `docs/DEMO-SCHALTER.md`) |
| `POST /api/anmelden`, `/api/account/anmelden` | Sitzung bei gültigem Code bzw. Passwort; Fehlversuche werden gebremst und protokolliert | keiner (Anmeldung) |
| `POST /einrichten*`, `/api/zugaenge`, `/api/bestand-anlegen`, `/lage` | nur mit Verwaltungsschlüssel bzw. Betreibersitzung | Authentifizierung |
| `POST /zustellung/senden` (Mail/Push) | nur mit Sitzung; Empfänger nur aus dem eigenen Betrieb | Authentifizierung |
| `GET /zustellung/schluessel` | keine; liefert den öffentlichen VAPID-Schlüssel | – |

Mail geht nur aus `registrierung` (Schalter), `einrichten` (Verwaltungsschlüssel) und
`zustellung` (Sitzung) hinaus.

## B3-3: Selbststart nur mit Leitungscode (`CENTRIC_SELBSTSTART_PERSONENGEBUNDEN`)

Entscheidung KENNUNG-E-5 (Option A): neue Betriebe ohne gemeinsamen Planungscode; die Leitung lädt Personen ein.
Zusätzlicher Schalter, Standard aus, an nur bei genau `true` (`server/lib/schalter.mjs`). An: `POST /starten` legt nur
die Leitungsperson an und gibt genau einen, an sie gebundenen Code aus; verlangte Zusatzrollen werden nicht angelegt; die
Antwort trägt `einladen: true` und einen Hinweis. Aus: unverändert. Wirkt nur beim Anlegen, bestehende Codes bleiben.
Prüfung: `pruefungen/b3-3-selbststart-personengebunden.test.js`.

Oberfläche (W74, Z14): `GET /starten/modus` sagt vor dem Anlegen, ob nur die Leitung entsteht (nur lesend, ohne Bremse
und Datei; Selbststart aus 403 mit derselben Absage, ohne Auskunft über den zweiten Schalter). `src/main.jsx`
(SelbstStarten) blendet dann die Rollenauswahl aus, sendet keine Rollen und zeigt nach dem Anlegen den Einladehinweis des
Servers. Ohne Antwort bleibt die bisherige Auswahl; der Server entscheidet ohnehin. Gestaltet nur mit vorhandenen Mitteln
(Hinweistext wie die bestehenden Erläuterungen, keine neue Komponente); eine eigene Designreferenz fehlt weiter.
Prüfung: `pruefungen/w74-selbststart-modus.test.js`. Schalter bleiben aus.

## SELBSTSTART-1 (Option B, 11.12.2026): vollständig gebaut, verschlossen

Betreiberentscheidung: Selbstregistrierung und Selbststart werden fertig entwickelt und getestet, bleiben aber bis zur
rechtlichen Freigabe **aus**. Kein Schalter und kein Standardwert wurde geändert; ohne `CENTRIC_SELBSTSTART=true` bzw.
`CENTRIC_PUBLIC_REGISTRATION=true` geschieht nichts.

### Zweiter Verschluss: der freigegebene Rechtstextstand

`FREIGEGEBENER_STAND` in `server/lib/einwilligung.mjs` (Kennung, 1 bis 40 Zeichen aus Buchstaben, Ziffern, `.`, `_`, `-`) ist
**weder Schalter noch Umgebungsvariable**, sondern die Freigabe der Rechtstexte durch den Betreiber, eingetragen im Quelltext (also
nur mit einer Auslieferung; kein neuer Umgebungsname, `deploy/` bleibt unberührt). Heute `null`. Ohne gültigen Wert ist die öffentliche Anlage auch bei eingeschaltetem Schalter
geschlossen: `POST /starten`, `/starten/neu`, `GET /starten/modus` antworten wie bei „aus“ (403, dieselbe Absage),
`/api/registrierung*` einschließlich Bestätigen, Passwort setzen und `GET /api/registrierung/angebot` sowie
`POST /api/account/testbetrieb` mit 404 `nicht-verfuegbar`. Wer den Stand zurücknimmt (wieder `null`), schließt die ganze Anlage; schneller geht der Notaus über die Schalter.

Mit Stand verlangen `POST /starten` und `POST /api/registrierung` im Rumpf `einwilligung: { stand, texte }`:
`stand` muss genau der freigegebene Stand sein (sonst 409, „Rechtstexte aktualisiert, Seite neu laden“), `texte` muss alle
Pflichttexte nennen (heute `agb` und `datenschutz`, `server/lib/einwilligung.mjs`; sonst 400). Die Prüfung steht nach der
Prüfung der Angaben und vor Tagesgrenze und Anlage: ohne Zustimmung entsteht nichts, kein Raum, kein Konto, kein Zähler.
Der Nachweis (Stand, Textkennungen, Zeitpunkt vom Server, kein Personenbezug) steht beim Selbststart am Eintrag der
Nachfassliste (`selbststarts`), bei der Registrierung am Konto (`einwilligung`; erste Zustimmung bleibt), und die Auskunft
nach Art. 15 (`kontoFuerAuskunft`) nennt ihn. Der Raum-Löschlauf nimmt den Eintrag der Nachfassliste mit, der Aufräumlauf
für unbestätigte Registrierungen das Konto samt Nachweis.

Die Oberfläche kennt den Stand ihrer eingebauten Texte (`src/lib/rechtstext-stand.js`: Revision plus Prüfsumme der fünf
ausgespielten Texte). `pruefungen/selbststart-oberflaeche.test.js` rechnet die Prüfsumme nach: Wer einen Text ändert,
muss die Datei nachziehen und erzeugt damit einen neuen Stand. Die Konto-Oberfläche (`src/konto.jsx`) bietet die
Registrierung nur an, wenn `GET /api/registrierung/angebot` sie anbietet, zeigt kein Formular, solange ein Pflichttext
Platzhalter oder den Entwurfsstatus trägt (`hatPlatzhalter`) oder der Stand des Servers vom eingebauten abweicht, und
schickt die Zustimmung mit.

### Tagesgrenze

`SELBSTSTART_JE_TAG` in `server/lib/selbststart-grenze.mjs` (50, Platzhalter bis zur Betreiberentscheidung, im Code statt in der
Umgebung): höchstens so viele öffentliche
Selbststarts je UTC-Tag insgesamt, darüber 429 `tagesgrenze`; Zähler nicht lesbar: 503 (fail-closed). Zusätzlich zur Bremse
je Herkunft (3 je Stunde) und insgesamt (60 je Stunde).

### Vor dem Einschalten (Reihenfolge, wenn die Freigabe da ist)

1. Rechtliche Freigabe der Texte; Platzhalter und Entwurfsstatus aus `rechtliches/*.md` entfernt; `RECHTSTEXT_PRUEFSUMME`
   nachgezogen (der Test sagt es).
2. Mailweg, Bestätigung per Mail und Betreiberzugänge nach `docs/BETRIEBSHANDBUCH.md` Abschnitt 7
   (`werkzeug/registrierung-bereit.mjs` prüft jetzt auch den Rechtstextstand und die Tagesgrenze).
3. `FREIGEGEBENER_STAND` auf den Stand der ausgelieferten Oberfläche setzen (`RECHTSTEXT_STAND` in
   `src/lib/rechtstext-stand.js`; der Test `selbststart-oberflaeche` bindet beides aneinander), ausliefern, dann erst `CENTRIC_PUBLIC_REGISTRATION=true` und/oder `CENTRIC_SELBSTSTART=true`.
4. Notaus wie bisher: Schalter entfernen. Zusätzlich schließt `FREIGEGEBENER_STAND = null` (mit Auslieferung) alles.

### Offen: Anbindung in `src/main.jsx` (nicht in diesem Zweig)

Die Selbststart-Maske `SelbstStarten` (src/main.jsx) schickt noch keine Zustimmung. Solange sie nicht angebunden ist,
scheitert „Selbst starten“ bei offener Anlage am Server (400), und alle Browserläufe, die `CENTRIC_SELBSTSTART=true`
nutzen, brauchen einen freigegebenen Stand (in Prüfläufen der Vorlauf `pruefungen/hilfen/anlage-offen.mjs`, für Kindprozesse `NODE_OPTIONS=--import …` mit `VITEST=true`) und die Zustimmung in der Maske. Nötig: `EinwilligungFeld` und
`RechtFenster` einbinden (wie in `Registrieren`, `src/konto.jsx`), `einwilligung: { stand: RECHTSTEXT_STAND, texte:
[...RECHTSTEXTE_PFLICHT] }` im Rumpf senden, Knopf „Betrieb anlegen“ bis zur Zustimmung gesperrt, bei `rechtstextStand`
aus `GET /starten/modus` ungleich `RECHTSTEXT_STAND` und bei Entwurfstexten (`rechtstexteFreigegeben()`) die Maske nicht
anbieten; die Pins in `pruefungen/v4-3b-*.test.js` ziehen nach.
