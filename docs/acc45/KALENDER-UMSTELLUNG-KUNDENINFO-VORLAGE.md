# Vorlage: Kundeninformation zur Umstellung von Kalender-Altfeeds (`CENTRIC_KALENDER_UMSTELLUNG`)

**Status:** Vorlage (nicht versendet, kein Stichtag aktiviert).  
**Bezug:** `docs/acc45/W80-F6-KALENDER-UMSTELLUNG.md` (`CENTRIC_KALENDER_UMSTELLUNG`, `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE`).  
**Frühester zulässiger Stichtag im Code:** `2026-12-25` (`KALENDER_UMSTELLUNG_FRUEHESTENS` in `server/lib/schalter.mjs`, vorgezogen durch `NEU-3B` am `24.12.2026`; Altfeeds bleiben bis zum je Betrieb eingetragenen Stichtag aktiv; historisch `2027-02-01`).

> [!IMPORTANT]
> Diese Vorlage aktiviert weder einen Schalter noch einen Betriebsstichtag. Vor dem Versand trägt der Betreiber den abgestimmten Stichtag je Betrieb ein (`<STICHTAG>`, mindestens `2026-12-25`) und prüft den Rückkanal.

---

## 1. Betreiber-Checkliste vor Versand

1. Betroffenen Betrieb und Stichtag festlegen (`<RAUM>/<BETRIEB>=<JJJJ-MM-TT>`, `>= 2026-12-25`).
2. Vorlaufzeit für Beschäftigte einhalten (Empfehlung: mindestens 4 Wochen vor dem Stichtag).
3. Vorab prüfen, ob `CENTRIC_KALENDER_UMSTELLUNG=true` geplant ist (ohne `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` erscheint der Hinweis „Stichtag steht noch nicht fest“, Altfeeds laufen weiter).
4. Erst nach Versand der Kundeninformation den Eintrag in `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` setzen und den Container neu erzeugen.
5. Nach dem Stichtag: Altfeeds liefern `404`, **gelöscht** wird durch die Stichtagssperre nichts. Eine Bereinigung nach 90 Tagen greift erst, wenn `CENTRIC_DATENSCHUTZLAUF=an` freigegeben ist (aktuell `vorschau`).

---

## 2. Anschreiben an die Organisationsleitung (Vorlage)

**Betreff:** Umstellung älterer Kalender-Links in `<BETRIEBSNAME>` bis `<STICHTAG>`

Guten Tag `<ANREDE_LEITUNG>`,

für Ihren Betrieb `<BETRIEBSNAME>` stellen wir ältere Kalender-Abo-Links (sogenannte Altfeeds ohne gebundene Herkunft) auf das aktuelle, kontogebundene Format um.

- **Was ändert sich?** Ab dem **`<STICHTAG>`** (frühestens `2026-12-25`) beantworten ältere Kalender-Links Ihres Betriebs keine Abrufe mehr (`404`). Bereits neu erzeugte Kalender-Links sind **nicht** betroffen und funktionieren unverändert weiter.
- **Wer ist betroffen?** Nur Personen, die ihren Kalender-Link vor der Umstellung auf kontogebundene Feeds eingerichtet haben.
- **Wie sehen Sie den Stand?** Sobald der Umstellungshinweis aktiviert ist, zeigt Ihnen die Anwendung unter **Einstellungen → Kalender und Weckzeiten** (bzw. `GET /kalender/umstellung`) die Zahl der noch offenen Altlinks Ihres Betriebs sowie den Stichtag — **ohne** Namen oder geheime Linkwerte.
- **Was passiert mit Daten?** Es werden keine Dienstpläne oder Termine gelöscht. Ein abgelaufener Altlink kann jederzeit durch einen neuen Link ersetzt werden.
- **Bitte um Weitergabe:** Bitte informieren Sie Ihre Beschäftigten mit dem beigefügten Kurztext rechtzeitig vor dem `<STICHTAG>`.

Bei Rückfragen erreichen Sie uns unter `<KONTAKT_ADRESSE>`.

Mit freundlichen Grüßen  
`<ABSENDER_NAME>`

---

## 3. Kurzinfo für Beschäftigte (Vorlage)

**Betreff:** Bitte Ihren Kalender-Link bis `<STICHTAG>` neu erzeugen

Hallo zusammen,

falls Sie Ihren Dienstplan über einen älteren Kalender-Link abonniert haben, erzeugen Sie bitte bis zum **`<STICHTAG>`** einen neuen Link in der Anwendung:

1. In der Anwendung anmelden und **Einstellungen → Kalender und Weckzeiten** öffnen (mobil: **Kalender abonnieren**).
2. Falls ein Umstellungshinweis erscheint: **„Neuen Link erzeugen“** wählen.
3. Den neuen Link in Ihrer Kalender-App neu abonnieren und das alte Abo dort entfernen.

Der alte Link wird danach sofort ungültig. Ab dem **`<STICHTAG>`** aktualisieren sich nicht umgestellte alte Kalender-Links nicht mehr. Dienstpläne bleiben davon unberührt.

Bei Fragen wenden Sie sich bitte an Ihre Leitung.

---

## 4. Technischer Übergangs- und Rückfallweg

- **Wechselweg:** `POST /kalender/einrichten` erzeugt einen neuen Feed mit `herkunft` (`account` oder `code`), stellt den Personenindex um und widerruft sicher eigene ältere Feeds sofort.
- **Statusabfrage:** `GET /kalender/umstellung` (nur mit `CENTRIC_KALENDER_UMSTELLUNG=true`, sonst `404`).
- **Sperrwirkung ab Stichtag:** `404` für Altfeeds des eingetragenen Betriebs; Neufeeds und nicht eingetragene Betriebe bleiben unberührt.
- **Rückfall (vor Ablauf der 90-Tage-Aufräumfrist bei `CENTRIC_DATENSCHUTZLAUF=an`):** Schalter `CENTRIC_KALENDER_UMSTELLUNG` aus oder Betriebseintrag aus `CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE` entfernen und Container neu erzeugen.
