# W243 Zugangsverwaltung an die Betriebsbindung: Auslieferung und Abnahme (07.12.2026)

## Stand
- Produktiv: `centric-dp:5b70b60a`, `sha256:dcc884e0bb2e9492b203af36e315eec7e532841c2ff6a5ca10cc9398fb33bec4`, Commit `5b70b60a2c0bd46139ce36cc0392c5c98eccc304`.
- Freigabe: Betreiber 07.12.2026 ausschließlich für dieses Image.
- Entwicklungszweig: dieselbe Korrektur (`w243/zugaenge-bindung` c2997051) mit Merge `a6d24bc7`.
- Rückweg: `centric-dp:df2b4101`, Rückwegsatz `.vor-20261207T123853Z/`. `zustand/` nie zurückspielen.

## Vor der Auslieferung
Opus-Review „ausliefern: ja“ (Mutationsproben erkannt); Volllauf 879 Dateien, 21 021 Tests grün (1 erwartet fehlschlagend, 19 übersprungen); Modulprüfung 106/0/2; Startprobe und Rückweg auf Datenkopie. Ein erstes Image (`sha256:7c9e691b…`) startete nicht (Archiv mit umask 077 entpackt); verworfen und neu gebaut.

## Ablauf (MEZ)
13:38 Sicherung und Wiederherstellungsprobe (1 883 Dateien, 0 abweichend) · 13:38:53–13:39:01 Wechsel · Härtung, `/gesund`, Startseite, Log in Ordnung · 13:39 Sicherung und Probe danach, `CENTRIC_PROD_IMAGE` nachgeführt.

## Abnahme
- Die vier geänderten Serverdateien im laufenden Container sind byte-gleich mit dem freigegebenen Commit.
- Zugriffsgrenzen: W243-, Verwaltungswege- und W225-Tests auf genau diesem Commit 46/46 (darunter Erhaltungsfälle: Betreiber sieht und sperrt Altcodes, Räume mit einem Betrieb unverändert).
- Live: ohne Zugang 401 bzw. 403 auf Zugangsliste, Sperren, Übersicht, Bindung; öffentliche Demositzung erhält auf Zugangsliste und Sperren 403.
- Drei Demos: je genau der eigene Betrieb; 24 Gegenabfragen ohne fremde Kennung.
- 37 Zugänge nach der Serverregel: unverändert; abgewiesen nur drei bereits gesperrte Demozugänge. Verwalter und Betreibercode je mit zweitem Faktor. 0 Neustarts, 0 Fehlerzeilen.

## Nicht geprüft
Verwaltungsfunktionen mit echtem Leitungs- oder Betreiberzugang in der Produktion (keine Codes beim Agenten). In der Produktion gibt es keine persönliche Leitung in einem Raum mit mehreren Betrieben; die Grenze ist deshalb durch Tests belegt, nicht live.

## Neubewertung „kein zweiter Betrieb in Kundenräumen“
**Noch nicht aufgehoben** (Stand 07.12., nach der Abnahme). Die zunächst erklärte Aufhebung ist zurückgenommen: Teile der Kontowiederherstellung/Vertretung vergleichen noch die gespeicherte Betriebsstelle (aus dem Code gelesen, nicht getestet). Bis zum Ergebnis der systematischen Prüfung keinen zweiten Betrieb in Kundenräumen anlegen. Betrieblicher Hinweis: Mit dem Anlegen eines zweiten Betriebs enden Zugänge, die noch keine Betriebskennung tragen (derzeit vier aktive, je in Räumen mit einem Betrieb, binden sich bei der nächsten Anmeldung selbst). Vor dem Anlegen einmal anmelden lassen oder binden, sonst neue Codes ausgeben. W245 (Altcode als Voraussetzung für die Vergabe des Lohnfreigaberechts) ist integriert (`5784ae53`), aber nicht produktiv; in der Produktion ist kein `CENTRIC_LOHN_*`-Schalter gesetzt. Vor dem Einschalten der Lohnfreigabe muss ein Stand mit W245 laufen.
