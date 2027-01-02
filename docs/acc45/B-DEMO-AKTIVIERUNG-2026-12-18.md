# Demobetrieb: Aktivierung und Rückweg (Stand 18.12.2026, Pakete B1 bis B3)

Grundlage: Betreiberauftrag vom 18.12.2026 (vollständige tatsächliche Nutzbarkeit im Demobetrieb). Umgesetzt ist im Code nur das
Anbieten; **nichts davon ist aktiviert**. Aktivieren, neu erzeugen des Containers und Rückweg macht der Betreiber. Es gibt keine
Rechtsfreigabe: die Demotexte sagen selbst, dass sie vorläufig und nicht rechtsverbindlich sind, die Texte unter `rechtliches/`
bleiben Entwürfe, `FREIGEGEBENER_STAND` in `server/lib/einwilligung.mjs` bleibt `null`.

## B1 Demo-Registrierung

Ablauf: Anmeldeseite, „Demo-Konto registrieren“ (E-Mail, Name, Betriebsname, Zustimmung zu zwei kurzen Demotexten) → Mail mit
Bestätigungslink an genau die eingegebene Adresse → Passwort festlegen → Anmeldung → „Testbetrieb anlegen“ mit Branchenwahl →
Demo-Betrieb (30 Tage, danach gesperrt, 90 Tage Aufbewahrung, dann Löschung durch den täglichen Lauf) → in der Anwendung der
vorhandene Einrichtungsassistent und, wo der Hilfe-Assistent an ist, die Hilfetexte „Der erste Plan“ und „Welche Vorlage gilt“.

**Zeilen in der `.env` (`/opt/apps/centric-dienstplanung/.env`), danach Container neu erzeugen:**

```
CENTRIC_PUBLIC_REGISTRATION=true
CENTRIC_DEMO_REGISTRIERUNG=true
```

Voraussetzungen, die bereits stehen müssen (der Server sagt sonst ehrlich nein, siehe unten): ein eingerichteter Mailweg
(`CENTRIC_MAIL_WEG=smtp` mit den SMTP-Variablen, siehe `docs/MAIL-SMTP-IONOS.md`), `CENTRIC_BASIS` (Links in den Mails),
`CENTRIC_PFEFFER` (unverändert lassen), der tägliche Aufräumlauf an (`CENTRIC_AUFRAEUMEN` nicht `aus`). Eine Konstantenänderung
ist nicht nötig; `CENTRIC_SELBSTSTART` bleibt wie es ist (der alte Selbststart `/starten` öffnet durch den Demo-Stand **nicht**).

**Ausdrücklich: Mit diesen beiden Zeilen ist die Registrierung für beliebige Internetnutzer öffentlich wirksam.** Jede Person mit
einer E-Mail-Adresse kann sich ein Demo-Konto und einen Demo-Betrieb anlegen. Begrenzt wird das durch: Bremse je Herkunft (5 je
Stunde), je Adresse (5 je Stunde) und insgesamt (60 je Stunde); höchstens 200 Demo-Registrierungen je UTC-Tag
(`DEMO_REGISTRIERUNGEN_JE_TAG` in `server/lib/demo-registrierung.mjs`); höchstens 50 Konto-Testbetriebe je Tag
(`CENTRIC_KONTO_TESTBETRIEBE_JE_TAG`); ein Anspruch je Postfach; Honigtopf und Zeitmarke im Formular; unbestätigte Konten werden
nach 7 Tagen gelöscht. Ohne eingerichteten Mailweg antwortet der Server `503 kein-mailweg` und die Seite zeigt statt des
Formulars den ehrlichen Hinweis (keine Zustellung wird vorgetäuscht). Eine interne Vorschau des Bestätigungslinks gibt es
bewusst nicht (wer den Link kennt, übernimmt das Konto).

Kennzeichnung: Die Oberfläche trägt „Demo-Konto, kostenlos, kein Vertrag“; im Nachweis der Zustimmung steht der Stand
`DEMO-1-…`; Betriebe der Demo-Registrierung tragen in der Betreiberliste „Selbststarts“ das Kennzeichen „Demo“
(`demo: true`). Auto-Ablauf: die bestehende Testfrist (30 Tage) und die bestehende Aufbewahrung und Löschung (`aufraeumen.mjs`).

**Rückweg:** `CENTRIC_DEMO_REGISTRIERUNG=false` setzen oder die Zeile entfernen und den Container neu erzeugen. Dann ist
die Registrierung wieder zu (404, solange `FREIGEGEBENER_STAND` null ist). Bereits angelegte Demo-Konten und Demo-Betriebe bleiben
bestehen und laufen nach ihrer Frist ab; Anmeldung und Betrieb bleiben nutzbar. Vollständig schließen:
zusätzlich `CENTRIC_PUBLIC_REGISTRATION=false`.

Vorläufige Entscheidungen (umkehrbar):

- Die Fristen in den Demotexten (30, 90 und 7 Tage) folgen dem Code; ein Test bindet sie daran.
- Die Branche wird nicht bei der Registrierung, sondern beim Anlegen des Demo-Betriebs gewählt (die Registrierung läuft über
  den Link in der Mail oft auf einem anderen Gerät); ohne Wahl gilt wie bisher „Sonstiges“.
- Die Tagesgrenze von 200 Demo-Registrierungen ist eine Annahme und kann im Code geändert werden.
- Die Demotexte nennen nur `info@centric-dienstplanung.de` als Kontakt; Anbieter, Anschrift und Rechtsgrundlagen folgen mit der
  finalen Fassung (nicht erfunden).

## B2 Kontaktformular

Das Formular auf der Website sendet an `/api/kontakt`. Ohne Postfach oder ohne Mailweg landet die Anfrage in der internen
Ablage `kontakt-eingaenge` (höchstens 30 Tage, höchstens 200 Einträge), die nur der Betreiber unter „Rückmeldungen“ im Abschnitt
„Eingang über die Website“ liest; die Antwort an die Person sagt ehrlich „gespeichert, keine E-Mail-Zustellung“. Mit Postfach und
Mailweg geht die Anfrage als Mail an das Postfach und wird nicht gespeichert. Beschreibung: `docs/acc45/E10-KONTAKTFORMULAR.md`.

**Zeilen in der `.env`:**

```
CENTRIC_KONTAKTFORMULAR=true
# optional, mit eingerichtetem Mailweg:
# CENTRIC_KONTAKT_POSTFACH=info@centric-dienstplanung.de
```

**Caddy (nicht eingespielt):** Vorlage `deploy/website/centric-dienstplanung.de.kontakt.caddy` (reicht genau `/api/kontakt` und
`/api/kontakt/marke` an `centric-dp-web:3000` weiter, alles andere bleibt statisch). **Website:** mit
`CENTRIC_WEBSITE_KONTAKT=server python3 website/build.py` bauen, `DIST-SHA256` neu erzeugen und über die vorhandenen
Website-Skripte ausliefern; die Datenschutzerklärung der Server-Variante nennt beide Wege (Entwurf, Rechtsfreigabe offen).

**Rückweg:** Website-Auslieferung zurück (`deploy/website/website-zurueck.sh`), `CENTRIC_KONTAKTFORMULAR=false` (der Server
antwortet dann 404; das mailto-Formular der bisherigen Website bleibt unverändert nutzbar). Die Ablage altert von selbst nach 30 Tagen.

## B3 Hilfe-Assistent

**Zeile in der `.env`:** `CENTRIC_HILFE_ASSISTENT=suche`. Der Assistent ist regelbasiert (Suche in den festen Hilfetexten mit
Gewichtung und gleichbedeutenden Wörtern), nennt zu jedem Treffer den Weg in der Anwendung und kennzeichnet sich in der Oberfläche
als regelbasiert; ein Modell ist nicht angebunden und das wird so ausgewiesen. Kein externer Dienst, die Frage verlässt den Server nicht.

**Rückweg:** Zeile entfernen oder `aus` setzen und den Container neu erzeugen.
