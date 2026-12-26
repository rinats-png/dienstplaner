# W225 Betriebsbindung: Auslieferung und Abnahme (07.12.2026)

## Stand
- Produktiv: `centric-dp:df2b4101`, `sha256:ee7bddb49c9789b1984a08b92c29a1691ee3787db23c79f24967a3b4627485e3`, Commit `df2b4101a84ed645937878e0e8465ce214abb141`.
- Freigabe: Betreiber 07.12.2026 für genau diesen Digest (autonome Ausführung eines freigegebenen Deployments, keine autonome Freigabe).
- Vorher: Opus-Review „ausliefern: ja“, Volllauf 21 012 Tests grün (1 erwartet fehlschlagend, 19 übersprungen), Modulprüfung 106/0, Probe auf Datenkopie.
- Rückweg: Image `centric-dp:90c04c40`; Rückwegsatz `.vor-20261207T103613Z/`. `zustand/` nie zurückspielen.

## Ablauf (MEZ)
- 12:35 Sicherung und Wiederherstellungsprobe bestanden (1 872 Dateien, 0 abweichend).
- 12:36 Wechsel, etwa 8 s Unterbrechung; Härtung (Konfiguration, Container), `/gesund`, Startseite, Log: in Ordnung.
- 12:36 Sicherung und Wiederherstellungsprobe danach bestanden; `CENTRIC_PROD_IMAGE` nachgeführt.
- Erster Bindelauf (Skript 8737d570): Abbruch ohne Änderung; der Demoraum trägt `m_sifilei`, `m_f8bqn8d`, `m_79ns414` statt der Vorlagenkennungen. Ursache: Skript nur gegen synthetische Daten geprüft.
- Skript 58601038 (SHA-256 `5260a40e0f44a9fb48d67c4d84393284abc3e21f528153d4fe0b0fdb4a8135a9`): Opus-Review, Probe auf Datenkopie, Sicherung 13:06.
- 13:09 Bindung durch den Betreiber (Verwalterschlüssel, zweiter Faktor): drei Zugänge gebunden, zwei davon umgebunden.

## Abnahme nach der Bindung
- Server: Nordwacht → `m_f8bqn8d` (Stelle 1), Lindenhof → `m_sifilei` (0), Steinbach → `m_79ns414` (2). Betriebskennungen unverändert.
- Live: alle drei Demos melden an (200) und sehen genau ihren Betrieb; Abfragen mit fremder Stelle, fremder Kennung oder fremdem Raum liefern keine fremden Kennungen; Verwaltungswege 401/404; nach Abmelden 401.
- Alle 37 Zugänge mit der Prüfregel des Servers ausgewertet: kein aktiver Zugang abgewiesen. Abgewiesen werden nur drei bereits gesperrte Demozugänge.
- Vier aktive Kundenzugänge ohne Kennung (je Raum mit einem Betrieb) bindet die Software selbst bei Nutzung.
- Verwalter und Betreibercode je aktiv mit zweitem Faktor; 0 Neustarts; keine Fehlerzeilen im Log.

## Nicht geprüft
Echte Anmeldung mit Kundenzugängen (keine Codes), einzelne laufende Sitzungen, Schreibwege in der Produktion (bewusst nicht).

## Verhaltensänderungen und Restpunkte
Sitzungen verschobener Betriebe enden einmal; entfernte und neu angelegte Betriebe brauchen neue Codes, Einladungen und Schlüssel; Zugänge ohne Kennung enden nach einer Listenänderung; Kontowiederherstellung, Verlustmeldung und Lohnfreigabe-Kontakt überspringen verschobene Personen bis zur erneuten Anmeldung; Intelligence-Kontingent und -Protokoll hängen weiter an Raum|Stelle; Millisekunden-Wettlauf bei gleichzeitiger Codeausgabe und Entfernung. Demoraum-Kennungen weichen von der Vorlage ab (Analyse W242).
