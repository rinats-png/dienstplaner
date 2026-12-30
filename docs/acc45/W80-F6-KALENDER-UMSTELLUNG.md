# W80 F6 — Umstellung der Kalender-Altfeeds

Betreiberentscheidung 04.12.2026 15:00, F6 (`ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md`): frühester Umstellungsstichtag
für Altfeeds ursprünglich **01.02.2027** (seit `NEU-3B`, `24.12.2026`, im Code vorgezogen auf **`2026-12-25`**; Altfeeds bleiben bis zum je Betrieb eingetragenen Stichtag aktiv), Betriebe rechtzeitig informieren, verständlicher Wechselweg, keine unbeabsichtigte
Offenlegung, alte Zugangsinformationen nach erfolgreicher Umstellung wirksam sperren, keine rückwirkenden Änderungen.
Bisher offen als WP-24b (Altfeeds ohne Herkunft, wartete auf E-21).

## 1. Ist-Stand vor W80

| | Altfeed | Neufeed |
|---|---|---|
| Entstanden | vor WP-24 | seit WP-24 über `POST /kalender/einrichten` |
| Eintrag `feed:<sha256(geheim)>` | `bestand`, `mandantId` (seit Commit 3), `personId`, `seit` — **ohne `herkunft`** | dazu `herkunft`: `{ art: "account", accountId, generation }` oder `{ art: "code", konto }` |
| Prüfung bei jedem Abruf | Person im Betrieb gültig (`feedPersonGilt`) | dazu Konto, Mitgliedschaft und Generation bzw. Zugangscode, Kette und Widerrufbuch (`feedherkunft.mjs`) |
| Widerruf bei Sperre von Konto oder Code | nur über den Index der gebundenen Person (`feedwiderruf.mjs`); ein Code ohne Betriebskennung erfasst den Altfeed nicht | direkt über die Herkunft |
| Ohne `mandantId` (vor Commit 3) | beim ersten Abruf 404 und endgültig widerrufen | – |

Bereits vorhanden: Der Feed ist live aus dem Bestand (WP-24), zeigt nur eigene Dienste, Abwesenheit nur neutral, keine
Entwürfe für Beschäftigte, `cache-control: private`. „Neu erzeugen“ legt einen Feed mit Herkunft an, stellt den Index um
und widerruft danach alle sicher eigenen älteren Feeds (`eigeneFeedsWiderrufen`) — also auch Altfeeds.

W71 am Feed: nur die Raumbindung der Planwirkung (`wirkungsRaumMerken(eintrag.bestand)` nach allen Prüfungen, Commit
bdbb3bc0). Herkunft, Sperre und Altfeeds hat W71 nicht geändert.

Lücke: Ein Altfeed blieb unbegrenzt gültig, solange die Person galt; niemand erfuhr, dass er umstellen sollte.

## 2. Was W80 baut (dunkel)

Schalter (Vorgabe aus, `server/lib/schalter.mjs`):

- `CENTRIC_KALENDER_UMSTELLUNG` — genau `true` schaltet Hinweis, Statusweg und Sperre ein.
- `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` — `<raum>/<betrieb>=JJJJ-MM-TT`, je Betrieb; im Code nur Tage ab **`2026-12-25`** (`NEU-3B`, `24.12.2026`; historisch `2027-02-01`);
  ungültige, frühere und widersprüchliche Einträge zählen nicht (kein Stichtag).

Verhalten mit Schalter an:

1. **Hinweis.** `GET /kalender/umstellung` (Sitzung, nur eigene Person) liefert `stichtag`, `fruehestens`, `gesperrt`,
   `eigeneAltLinks` (Zahl), `neuerLink` (bool) und nur für die Leitung `betriebAltLinks` (Zahl im eigenen Betrieb).
   Kein Geheimnis, kein Hash, keine Person. Gebremst je Person (Art `lesen`); gelesen wird nur der Index
   `feedperson:<raum>:<betrieb>:…` (die eigene Person bzw. für die Leitung der eigene Betrieb), keine Vollabfrage über
   alle Feeds. Ein unlesbarer Eintrag wird übersprungen und als `unlesbar` gezählt (kein 500). Altfeeds ohne Index
   gibt es nur ohne Betriebskennung; sie werden beim Abruf ohnehin widerrufen. Die Einstellungen (Karte „Kalender und Weckzeiten“) und das mobile
   Blatt „Kalender abonnieren“ zeigen der Person mit Altlink das Datum, drei Schritte und „Neuen Link erzeugen“. Die
   Leitung sieht die Zahl und das Datum (ohne Namen) und informiert die Beschäftigten.
2. **Wechselweg.** „Neuen Link erzeugen“ = `POST /kalender/einrichten`: neuer Feed mit Herkunft; der alte gilt sofort
   nicht mehr (404).
3. **Stichtag.** Ab dem Stichtag des Betriebs antwortet jeder Altfeed dieses Betriebs wie ein unbekanntes Geheimnis
   (404, gleicher Text). Neufeeds und Betriebe ohne Stichtag sind unverändert.
4. **Keine Rückwirkung.** Die Stichtagssperre löscht nichts. Schalter aus oder Eintrag entfernt = Verhalten wie vorher.
   **W87 F16:** 90 Tage nach dem Stichtag räumt der Datenschutzlauf (modus „an“, Regel AUFB-KALENDER-ALTLINK-01) den gesperrten
   Altlink ab (Eintrag, Termine, Personenindex). Zuvor kommt der Sperrnachweis ins Widerrufbuch unter `CENTRIC_ZUSTAND`: nur die
   Prüfsumme des Tokens (`feed:<sha256>`) mit Grund `kalender-altlink:<Stichtag>`. Ein mit einer Rücksicherung zurückgekehrter
   Eintrag gilt nicht und wird beim Abruf wieder entfernt, auch mit Schalter aus. Ab diesem Punkt gilt also: Schalter aus heißt nicht mehr „wie vorher“.

Schalter aus: kein Statusweg (404 wie ein unbekannter Pfad), kein Hinweis, Altfeeds wie bisher.

`/einrichten/umgebung` warnt bei ungültigen, zu frühen (vor `2026-12-25`, historisch `2027-02-01`) und widersprüchlich doppelt genannten
Einträgen sowie bei eingeschaltetem Schalter ohne gültigen Stichtag (`kalenderUmstellungWarnungen`, schalter.mjs).

## 3. Einschalten (Betreiber)

1. Stichtag je Betrieb festlegen (im Code frühestens `2026-12-25`, historisch `01.02.2027`) und die Betriebe vorher informieren.
2. `CENTRIC_KALENDER_UMSTELLUNG=true` setzen — **ohne** Stichtag: Hinweis „Stichtag steht noch nicht fest“.
3. Rechtzeitig vor dem Datum `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE=<raum>/<betrieb>=<Datum>` ergänzen; der Hinweis
   nennt dann das Datum. Container neu erzeugen (Schalter werden je Anfrage gelesen, die `.env` erst beim Neuerzeugen).

## 4. Offen

- Ob die Stichtagssperre Altfeeds später endgültig löschen soll (wie D1g), ist nicht entschieden. W80 sperrt ohne
  Löschen.
- Ein Altfeed ohne `feedperson:`-Index, dessen Person in mehreren Betrieben desselben Raums steht, gehört nach
  `gehoertMir` nur bei gesetzter `mandantId` sicher zur Person. Solche Feeds ohne `mandantId` werden schon beim
  Abruf widerrufen.

Nachweis: `pruefungen/w80-f6-kalender-umstellung.test.js` (in `pruefung:kalender`).
