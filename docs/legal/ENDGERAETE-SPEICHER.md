# Speicherinventur Endgerät (Browser/App)

**ENTWURF, Ist-Stand** (Code 2026-11-07, `src/`, `public/sw.js`, Cookie aus `server/funktionen/anmeldung.mjs`). Keine Rechtsauskunft; die Einordnung nach § 25 TDDDG (Erforderlichkeit/Einwilligung) und die Datenschutzerklärung (`rechtliches/datenschutz.md`) sind Sache des Textstrangs und der Rechtsprüfung.

Diese Datei wird durch `pruefungen/endgeraete-speicher.test.js` geprüft: Jeder im Code vorkommende Speicherschlüssel muss hier in Backticks stehen; jede Datei, die Browserspeicher benutzt, muss in der Dateiliste unten stehen. Ein neuer Schlüssel oder eine neue Datei ohne Eintrag macht den Test rot.

## Schlüssel

| Schlüssel | Speicher | Datei | Zweck | Inhalt | Personenbezug | Lebensdauer / Löschung |
|---|---|---|---|---|---|---|
| `centric:token` | `sessionStorage` (immer), zusätzlich `localStorage` nur bei „Zugang merken“ | `src/speicher.js`; nach der Konto-Anmeldung legt `src/lib/konto-api.js` das Token der gewählten Arbeitssitzung nur in `sessionStorage` ab | Sitzungstoken für die API (Header) | zufälliges Sitzungsmerkmal, kein Klartextpasswort | ja, mittelbar: berechtigt zum Zugriff auf Personendaten der Rolle | `sessionStorage`: bis der Reiter schließt; `localStorage`: bis Abmelden (wird dort entfernt) |
| `centric:gemerkt` | `localStorage` | `src/speicher.js` | Marker „Zugang merken“ gewählt | `"ja"` | nein (Einstellung) | bis Abmelden |
| `centric:sitzungsende` | `sessionStorage` | `src/app/sitzungsende.js` | Merker über ein Neuladen hinweg: Die Sitzung endete beim Server (401), die Anmeldung zeigt danach einmal den Hinweis „Deine Sitzung ist beendet“ (Befund B-L4) | `"ja"`, kein Inhalt | nein | gesetzt unmittelbar vor dem Neuladen; beim nächsten Laden gelesen und sofort gelöscht; sonst bis der Reiter schließt |
| `centric:anmeldeweg` | `sessionStorage` | `src/lib/konto-api.js`, gelesen in `src/app/sitzungsende.js` | Merken, ob die Sitzung über ein Konto entstand, damit nach einem Sitzungsende zuerst dieser Anmeldeweg erscheint | `"konto"`, kein Inhalt | nein | bis Abmelden, Anmeldung mit Code oder Schließen des Reiters |
| `centric:arbeitsbereich-wechsel` | `sessionStorage` | `src/app/sitzungsende.js`, entfernt in `src/lib/demo-auswahl.js` | Einmal-Merker für den bewussten Rücksprung in die Konto-Arbeitsbereichsauswahl ohne Konto-Abmeldung (03.03 / Z21) | `"ja"`, kein Inhalt | nein | beim direkt folgenden Laden gelesen und sofort gelöscht; außerdem beim Abmelden entfernt |
| `centric.lesefenster` | `localStorage` | `src/speicher.js` | Kennzeichen, dass der Server das Laden in Zeitfenstern angeboten hat (nur bei eingeschaltetem Schalter; Vorgabe aus, dann kein Zugriff) | `"1"`, kein Inhalt | nein | bis der Server das Fenster nicht mehr anbietet |
| `centric:pushgeraet` | `localStorage` | `src/speicher.js` | Push-Endpunkt dieses Geräts, damit das Abmelden nur die Push-Anmeldung dieses Geräts entfernt (E-9, gerätebezogene Abmeldung; synchron beim Abmelden lesbar) | `{"endpoint": "<URL des Push-Dienstes>"}` oder `"keins"` | nein, nur Gerätebezug (Endpunkt des Browsers, keine Personenkennung) | gesetzt beim Ein- und Ausschalten der Gerätemitteilungen und beim Start (dort nur, wenn noch kein Endpunkt gemerkt ist oder der Browser denselben meldet: ein gemerkter Endpunkt bleibt auch bei widerrufener Erlaubnis oder gewechseltem Abonnement stehen und wird beim Abmelden gesendet, damit der Server genau diese Anmeldung entfernt); bleibt über das Abmelden (gehört zum Gerät, nicht zur Person); Ausschalten setzt `"keins"`; Löschen der Websitedaten entfernt ihn |
| `centric.thema` | `localStorage` | `src/v4/thema.js` | gewählte Darstellung (hell/dunkel/System) | Wert der Auswahl | nein | unbefristet, nur lokal; nicht beim Abmelden geleert |
| `centric.glas` | `localStorage` | `src/v4/thema.js` | gewählte Glasintensität (dezent/standard/intensiv) | Wert der Auswahl | nein | unbefristet, nur lokal; nicht beim Abmelden geleert |
| `centric.seitenleiste` | `localStorage` | `src/app/leistenzustand.js` | Seitenleiste dieses Geräts eingeklappt (Darstellung ab 1025 px Breite) | `"zu"`; bei ausgeklappter Leiste kein Eintrag | nein (Einstellung der Darstellung, keine Personenkennung, kein Recht; keine Einstellung beim Server) | unbefristet, nur lokal; nicht beim Abmelden geleert |
| `centric.tablet.nav` | `sessionStorage` | `src/tablet/useGeraeteklasse.js` (Vorgabeschlüssel aus `src/tablet/TabletNavigation.jsx`) | UI-/Layoutzustand der Tablet-Navigation (z. B. ausgeklappte Beschriftungen, Schublade) über Orientierungs-, Split-Screen- und Tastaturwechsel hinweg | JSON-Objekt mit booleschen Flags (`beschriftungenOffen`, `schubladeOffen`), kein Inhalt mit Personenbezug | nein (Geräte-/Layoutpräferenz) | `sessionStorage`: bis der Reiter schließt |
| `centric_chunk_reload_v1` | `sessionStorage` | `src/lib/chunk-erholung.js` | Schutz vor Endlos-Neuladen bei fehlgeschlagenem dynamischem Modul-/Chunk-Abruf nach neuer Bereitstellung (max. 1 Neuladeversuch je 60 Sekunden) | Zeitstempel (Millisekunden) als Zahlentext, kein Inhalt mit Personenbezug | nein | `sessionStorage`: bis der Reiter schließt; nach 60 s abgelaufen |
| `centric.ladefehler.autoReload` | `sessionStorage` | `src/ansichten/ladefehler.jsx` | 10-s-Sperre gegen mehrfaches automatisches Neuladen beim `online`-Ereignis nach Netzfehler | Zeitstempel (`Date.now()`) als Zeichenkette | nein | bis der Reiter schließt (nur im Fehlerfall gesetzt) |
| `centric-stempel` | IndexedDB (Datenbank, Objektspeicher `ereignisse`) | `src/stempelpuffer.js` | Gerätepuffer für Stempelereignisse (offline/Wiederholung) | bei verfügbarem Web Crypto als AES-256-GCM-Umschlag (`v`, `alg`, `iv`, `ct` mit AAD-Bindung an `id`); entschlüsselt je Ereignis: `id`, `art` (start/ende), `datum`, `inhaber` (Personenkennung), `reihe`, `erfasstAm`, `offline`, `pause`, **`koord` {lat, lon, accuracy} als Rohkoordinate nur wenn die Geo-Prüfung des Betriebs an ist**, `positionGrund` (Code), `zustand`, `versuche`, `fehler`, `quittung` | ja (Arbeitszeit, ggf. Standort) | siehe Abschnitt Stempelpuffer |
| `centric-stempel-schluessel` | IndexedDB (Datenbank, Objektspeicher `schluessel`) | `src/stempelpuffer.js` | nicht-exportierbarer AES-256-GCM-Schlüssel (`puffer-v1`) für die Verschlüsselung von `centric-stempel` | `CryptoKey` (`extractable: false`), getrennt vom Geheimtext | nein (nur Geräteschlüssel ohne Inhaltsdaten) | bleibt lokal bis zum Löschen der Websitedaten |
| `centric:stempelpuffer:` | `localStorage`, Präfix, je Ereignis ein Feld `centric:stempelpuffer:<id>` | `src/stempelpuffer.js` | Rückfall, wenn IndexedDB nicht geht; gleicher Inhalt wie oben | wie `centric-stempel` | ja | wie `centric-stempel` |
| `centric:stempelpuffer-probe` | `localStorage` | `src/stempelpuffer.js` | Schreibprobe, ob `localStorage` nutzbar ist | `"1"`, sofort wieder entfernt | nein | Sekundenbruchteile |
| `centric-stempelpuffer` | Web Locks (keine Datenspeicherung) | `src/speicher.js` | Sperre, damit zwei Reiter nicht gleichzeitig senden | kein Inhalt | nein | Dauer der Sperre |
| `centric:sw-update` | `CustomEvent` auf `window` (keine Datenspeicherung) | `src/speicher.js` | Hinweisereignis, dass ein neuer Service Worker bereitsteht (kein Zwangs-Reload) | kein Inhalt | nein | Dauer der Ereignisverteilung |
| `centric-registrierung` | HTML-`<meta>`-Tag im Dokument (keine Datenspeicherung) | `src/lib/konto-api.js` | Kennzeichen aus `index.html`, ob der Server die Registrierung anbietet (vermeidet 404-Anfragen bei ausgeschalteter Registrierung) | `"1"` im Server-HTML, keine lokale Speicherung | nein | – |
| `centric-schale-` | Cache Storage (Service Worker), Name `centric-schale-<Build>` | `public/sw.js` | Anwendungsgerüst für den Offlinestart | Startseite, Skripte, Schriften, Symbole (öffentliche Bauteile) | nein | wird bei neuer Fassung beim Aktivieren gelöscht |
| `centric-daten-` | Cache Storage (Service Worker), Name `centric-daten-<Build>`, Eintrag `bestand` | `public/sw.js`, `src/speicher.js` | letzter Stand von `/api/bestand` zum Lesen ohne Netz | **Antwort der API in der Rollensicht der angemeldeten Person (Plan, Personen, Zeiten)**, dazu Abrufzeit und Hash der Sitzung | ja, umfangreich | wird beim Abmelden gelöscht (`offlineCacheLeeren`, Nachricht `daten-loeschen`); der Stand gehört nur der Sitzung, mit der er geholt wurde |
| `centric-` | Cache Storage, nur als Namenspräfix beim Aufräumen | `public/sw.js` | der Dienstarbeiter löscht beim Aktivieren alle Caches mit diesem Präfix, die nicht zur aktuellen Fassung gehören | kein eigener Speicher | nein | – |
| `__Host-centric_konto` | Cookie (vom Server gesetzt, nicht aus `src/`) | `server/funktionen/anmeldung.mjs` | Kontositzung (Anmeldung mit Konto) | Sitzungsmerkmal; `HttpOnly; Secure; SameSite=Strict; Path=/` | ja, mittelbar | `Max-Age` 12 h; wird bei Abmeldung oder ungültiger Sitzung gelöscht |

## Dateien, die Browserspeicher benutzen

- `src/speicher.js`
- `src/app/sitzungsende.js`
- `src/stempelpuffer.js`
- `src/v4/thema.js`
- `src/app/leistenzustand.js` (nur `centric.seitenleiste`, Darstellung der Seitenleiste)
- `src/tablet/useGeraeteklasse.js` (nur `sessionStorage`, Vorgabeschlüssel `centric.tablet.nav` aus `src/tablet/TabletNavigation.jsx`, Geräte-/Layoutpräferenz ohne Personenbezug)
- `src/lib/konto-api.js` (nur `centric:token` in `sessionStorage`, nach der Konto-Anmeldung)
- `src/lib/demo-auswahl.js` (nur `sessionStorage`, löscht beim Abmelden `centric:anmeldeweg`, `centric:sitzungsende` und `centric:arbeitsbereich-wechsel`)
- `src/lib/chunk-erholung.js` (nur `centric_chunk_reload_v1` in `sessionStorage`, 60-s-Reload-Sperre bei Chunk-Ladefehler)
- `src/ansichten/ladefehler.jsx` (nur `centric.ladefehler.autoReload` in `sessionStorage`, 10-s-Reload-Sperre bei `online`-Ereignis nach Netzfehler)
- `public/sw.js`
- `server/funktionen/anmeldung.mjs` (nur Cookie)

(`src/App.jsx` erwähnt Speicher nur in einem Kommentar zum Abmelden.)

## Stempelpuffer und Rohkoordinate

- Die Rohkoordinate (`koord`) liegt im Puffer nur, wenn der Betrieb die Geo-Prüfung eingeschaltet hat und die Person die Standortabfrage zugelassen hat; sonst `null`, ersatzweise nur ein Grundcode (`positionGrund`).
- Nach der Quittung des Servers oder nach einer endgültigen Absage wird `koord` auf `null` gesetzt (`abarbeiten`); beim Abmelden ebenfalls für abgelehnte Ereignisse (`abmeldenAufraeumen`).
- **Offene Lücke:** Ein Ereignis im Zustand `wartet` (nie gesendet, z. B. dauerhaft ohne Netz) behält seine Rohkoordinate auch über das Abmelden hinaus, ohne zeitliche Obergrenze. Eine Höchstdauer oder Löschung wartender Standorte ist nicht umgesetzt.
- Quittierte Ereignisse verbleiben bis zu 24 Stunden (`BESTAETIGT_HALTEN_MS`) ohne Koordinate im Puffer und werden beim Abmelden entfernt.
- Der Puffer gilt je Gerät und Browserprofil; Inhaber ist die Personenkennung, fremde Ereignisse werden nicht gesendet.

## Weitere Anmerkungen und Lücken

1. Die Inventur umfasst nur, was der Code in `src/` und `public/` selbst ablegt, plus das Cookie des Servers. Das Verhalten der Hostumgebung (Reverse-Proxy, Auslieferung) ist nicht Gegenstand.
2. `centric.thema`, `centric.glas` und `centric.seitenleiste` werden beim Abmelden nicht entfernt (Gerätepräferenz, kein Personenbezug).
3. Push-Abonnements liegen im Browser bzw. beim Push-Dienst, nicht in einem Schlüssel dieser Inventur; die Serverseite ist Gegenstand von `rechtliches/datenschutz.md`. Nur der Endpunkt dieses Geräts wird zusätzlich als `centric:pushgeraet` gemerkt (E-9); Einordnung wie das Push-Abonnement selbst (Rechtsprüfung offen, Punkt 4).
4. Die Einordnung, welche Einträge „unbedingt erforderlich“ sind, ist nicht entschieden (offen, Rechtsprüfung).

## Marketingwebsite (`website/`)

Auf der öffentlichen Marketingwebsite (`centric-dienstplanung.de`, getrennt von der Anwendung) gelten zusätzlich folgende Browserspeicher-Schlüssel (`website/build.py`, `website/quelle/consent-ads.js`):

| Schlüssel | Speicher | Datei | Zweck | Inhalt | Personenbezug | Lebensdauer / Löschung |
|---|---|---|---|---|---|---|
| `centric.thema` | `localStorage` | `website/build.py` (`assets/thema.js`) | gewählte Darstellung (hell/dunkel) | `"hell"` oder `"dunkel"` (bei `"system"` entfernt) | nein | unbefristet, nur lokal |
| `centric_anfrage_quittung` | `sessionStorage` | `website/build.py` (`KONTAKT_JS_SERVER`), `website/quelle/consent-ads.js` | kurzzeitige Bestätigungsquittung im Serverweg des Kontaktformulars auf `danke.html` | JSON `{ q, a, z, ts, c, consentAtSubmit }` ohne Namen/E-Mail/Nachricht | nein | 5 Minuten (`RECEIPT_TTL_MS`), sonst bis der Reiter schließt |
| `centric_consent_v1` | `localStorage` | `website/quelle/consent-ads.js` | Einwilligungsentscheidung für optionale Google-Ads-Erfolgsmessung (Basic Consent Mode V2; bei `GOOGLE_ADS_ENABLED=false` nicht geschrieben) | `{ version, infoVersion, ts, expiresAt, categories: { ads } }` | nein (ohne IP-Adresse oder Nutzerprofil) | 180 Tage (`CONSENT_TTL_MS`) |
| `centric_ads_fired` | `sessionStorage` | `website/quelle/consent-ads.js` | Duplikatschutz für bereits gemeldete Conversion-Quittungskennungen (nur bei aktiver und eingewilligter Messung) | JSON-Array mit bis zu 50 Quittungs-IDs | nein | bis der Reiter schließt |
| `_gcl_*` | Cookie (host-only, `SameSite=Lax;Secure`) | Google Ads `gtag/js` (nur nach Einwilligung bei `GOOGLE_ADS_ENABLED=true`) | Werbe-Klick-/Conversion-Zuordnung | Klick-/Conversion-Kennung | ja (Werbe-Cookie nach Einwilligung) | i. d. R. bis 90 Tage; bei Widerruf aktiv gelöscht (`deleteGclCookies`) |

Basic Consent Mode V2 (`website/quelle/consent-ads.js`): `GOOGLE_ADS_ENABLED=false` ist Vorgabe (fail-closed); vor Einwilligung stehen alle vier Signale (`ad_storage`, `ad_user_data`, `analytics_storage`, `ad_personalization`) auf `denied` (`allow_google_signals`, `allow_ad_personalization_signals`, `allow_enhanced_conversions` auf `false`) und `googletagmanager.com/gtag/js` wird nicht geladen. Nur bei expliziter Ads-Einwilligung wechseln ausschließlich `ad_storage` und `ad_user_data` auf `granted`, während `analytics_storage` und `ad_personalization` dauerhaft auf `denied` bleiben.
