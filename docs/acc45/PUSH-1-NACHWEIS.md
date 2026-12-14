# PUSH-1 — Push-Betrieb (zwei serverseitige Sperren): Stand und offene Nachweise

Stand 11.12.2026. Umsetzung: `server/lib/push-betrieb.mjs`, Einbau in `server/lib/webpush.mjs`, `server/lib/versand.mjs`,
`server/funktionen/zustellung.mjs`, `src/speicher.js`. Betrieb und Werteform: Betriebshandbuch, Abschnitt „Push-Betrieb“.

## Was vorbereitet und automatisch geprüft ist

`pruefungen/push-1-betriebszustaende.test.js` (echte Handler und Zustellkette, Versand an Push-Dienste und Mail ersetzt):
Standardwerte, Zustandsmatrix (drei Betriebszustände mal Anmelden, Abmelden, Schlüsselabfrage, Zustellen), fehlende
Selbstbedienung, Protokoll ohne Werte und Empfängerdaten, Unabhängigkeit der Betreiberalarmierung (Webhook).

## Offene Nachweise (nicht belegt)

Die Zustellung an echte Geräte ist in dieser Umgebung nicht prüfbar. Es gibt keinen Nachweis darüber, dass folgende Abläufe
auf echten Geräten und gegen die echten Push-Dienste funktionieren; dafür ist ein Betreiber mit eigenen Geräten und gültigem
VAPID-Paar nötig:

1. Android (Chrome): Anmeldung im Normalbetrieb, Zustellung einer Test-Mitteilung, danach eingeschränkter Betrieb (Anmeldung
   abgewiesen mit Hinweistext, Zustellung läuft weiter) und Sicherheitsabschaltung (keine Zustellung); anschließend Aufhebung.
2. iOS (CENTRIC als Web-App auf dem Startbildschirm, iOS 16.4 oder neuer): dieselbe Abfolge.
3. Verhalten bereits angemeldeter Geräte nach Aufhebung der Sperre (Anmeldung bleibt gültig, kein Nachholen gesperrter Mitteilungen).
4. Anzeige des Hinweistextes in der Oberfläche beim gesperrten Einschalten (Browserlauf wurde hier nicht durchgeführt).

Die Prüfung erfolgt ausschließlich mit synthetischen Konten und Testmitteilungen, ohne Produktionsdaten.
