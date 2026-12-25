# Kontaktformular der Website: Datenschutz (ENTWURF)

**Status: Entwurf, Rechtsfreigabe offen.** Betreiberentscheidung E-10 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md).
Der Text unten steht in `website/build.py` (`DATENSCHUTZ_KONTAKT_SERVER`; wortgleich bis auf Umbrüche; Stand 18.12.2026 mit dem Satz zur internen Ablage ohne Mailweg). Er erscheint nur, wenn die Website mit
`CENTRIC_WEBSITE_KONTAKT=server` gebaut wird. Die ausgelieferte Vorgabe (`mailto`) bleibt bis zur Freigabe unverändert.

## Speicher- und Löschregel (technisch umgesetzt)

| Was | Wo | Wie lange |
|---|---|---|
| Inhalt der Anfrage (Name, E-Mail, Nachricht, optionale Angaben) | mit Mailweg: nur im Arbeitsspeicher der einen Anfrage, dann als E-Mail im Postfach `CENTRIC_KONTAKT_POSTFACH` (IONOS) | Server: nicht gespeichert. Postfach: bis zum Abschluss des Vorgangs, spätestens sechs Monate ohne weiteren Kontakt (organisatorisch, Betreiber), soweit keine Aufbewahrungspflicht besteht |
| Inhalt der Anfrage ohne Mailweg (kein Postfach oder kein Mailweg eingerichtet, Stand 18.12.2026) | Ablage `kontakt-eingaenge` (`server/lib/kontakt-eingang.mjs`), nur für den Betreiber lesbar (Betreiberkonsole, Rückmeldungen) | höchstens 30 Tage (vorläufige Frist; Entfernen beim Schreiben, beim Lesen und im täglichen Lauf), höchstens 200 Einträge, jederzeit einzeln löschbar; die Ablage liegt in der Sicherung des Datenverzeichnisses |
| Protokollzeile (Zeit, gekürzter Prüfwert der Herkunft, Ausgang wie `zugestellt`/`verworfen`/`gebremst`, bei Eingabefehlern nur Feldnamen) | Spur `centric-spur` | 30 Tage (Datenschutzlauf, `server/lib/datenschutzlauf.mjs`) |
| Zähler der Bremse (Prüfwert der Herkunft, Anzahl) | `centric-takt` | Länge des Zählfensters bzw. der Sperre (höchstens 24 h) |
| Zeitmarke | nur im Browser der Person | höchstens 2 h gültig |

Es gibt keine Cookies beim Ausfüllen des Formulars, keine Captcha-Anbieter und standardmäßig keine Dienste Dritter; eine optionale, derzeit deaktivierte Google-Ads-Erfolgsmessung auf `danke.html` erfolgt ausschließlich im Basic Consent Mode V2 nach gesonderter Einwilligung (`GOOGLE_ADS_ENABLED=false` Vorgabe; vor Einwilligung alle Signale `denied`, kein Google-Tag). Die IP-Adresse wird nicht im Klartext gespeichert.

## Offene Punkte für die Rechtsprüfung

1. Rechtsgrundlage: Art. 6 Abs. 1 lit. b (vorvertraglich) bzw. lit. f (Beantwortung, Missbrauchsschutz). Ist das so tragfähig?
2. Löschfrist im Postfach: Ist „spätestens sechs Monate ohne weiteren Kontakt“ angemessen? Diese Frist ist eine organisatorische
   Regel des Betreibers; technisch erzwingt CENTRIC sie nicht.
3. IONOS als Auftragsverarbeiter für das Postfach: Der AV-Vertrag mit IONOS ist zu prüfen bzw. nachzuweisen.
4. Pflichtfeld Einwilligungs-Häkchen („Datenschutzerklärung gelesen“): Bitte bestätigen, dass das Häkchen nur als Kenntnisnahme
   gilt und nicht als Einwilligung nach lit. a.

## Text für Abschnitt 4 der Datenschutzerklärung (Entwurf)

> **4. Kontaktaufnahme und Kontaktformular**
>
> Über das Kontaktformular können Sie uns eine Kontaktanfrage schicken oder eine Vorführung anfragen. Wir erhalten dabei
> Ihren Namen, Ihre E-Mail-Adresse und Ihre Nachricht, wahlweise auch Betrieb, Telefonnummer, Branche, Zahl der Standorte
> und einen Terminwunsch. Die Angaben werden verschlüsselt an unseren Server übertragen. Ist die E-Mail-Zustellung
> eingerichtet, leitet der Server sie als E-Mail an unser Postfach bei unserem E-Mail-Anbieter (IONOS SE, Montabaur; Unterauftragnehmer 1&1 Mail & Media GmbH gemäß IONOS-AVV Anhang 2) weiter
> und speichert den Inhalt Ihrer Anfrage nicht. Ist keine E-Mail-Zustellung eingerichtet, speichert der Server die Anfrage
> in einer Ablage, die nur wir lesen können, und löscht sie spätestens nach 30 Tagen; die Bestätigung nach dem Senden nennt,
> welcher der beiden Wege galt. Im Browser wird dazu lediglich kurzzeitig die personenfreie Quittung
> `centric_anfrage_quittung` im Sitzungsspeicher abgelegt (Gültigkeit fünf Minuten; siehe Abschnitt 3).
>
> Zum Schutz vor Missbrauch verarbeitet der Server kurzzeitig Ihre IP-Adresse: Sie wird zu einem gekürzten Prüfwert
> umgerechnet, mit dem wir zählen, wie oft von einer Adresse gesendet wird. Ein Protokolleintrag ohne Inhalt (Zeitpunkt,
> Prüfwert, Ergebnis) wird bei Bereinigungsläufen entfernt, sobald er älter als 30 Tage ist; diese Läufe finden derzeit
> nicht nach einem festen Zeitplan statt. Im Rahmen des Kontaktformulars selbst werden keine Cookies gesetzt und keine Dienste Dritter eingebunden; eine optionale, derzeit deaktivierte Google-Ads-Erfolgsmessung auf der anschließenden Bestätigungsseite erfolgt ausschließlich nach gesonderter Einwilligung (siehe Abschnitt 3).
>
> Rechtsgrundlage ist Artikel 6 Absatz 1 Buchstabe b DSGVO, soweit Ihre Anfrage auf einen Vertrag zielt, sonst Artikel 6
> Absatz 1 Buchstabe f DSGVO (unser Interesse, Anfragen zu beantworten und das Formular vor Missbrauch zu schützen). Die
> E-Mail mit Ihrer Anfrage löschen wir, sobald der Vorgang abgeschlossen ist, spätestens nach sechs Monaten ohne weiteren
> Kontakt, soweit keine gesetzlichen Aufbewahrungspflichten entgegenstehen. Sie können uns auch direkt per E-Mail oder
> Telefon erreichen.
