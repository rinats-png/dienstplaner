# E-8 Protokoll 07.12.2026 (Zeiten UTC) — Status: NICHT abgeschlossen

## Durchgeführt
| Schritt | Ergebnis |
|---|---|
| Zugangserneuerung (Betreiber) | 1 Verwalter mit Faktor, 1 Betreiber (demo-schau); ein Abbruch in Schritt 7 (neuer statt alter Code eingegeben), nichts gesperrt, ab 7 wiederholt. Verwalterschlüssel gültig bis 2027-12-07 |
| Alte Zugänge | 2 Verwalter und 3 Betreiberzugänge gesperrt und im Widerrufbuch (Buchlage ok); keine offene Sitzung auf gesperrten Zugängen. Alte Faktorcodes nicht live probiert |
| Kontrolle, §3 | `CENTRIC_ADMIN` entfernt (Kopie `.env.vor-20261207T060752Z`), alter Ursprungsschlüssel 401; Härtung config/container OK |
| 4a | Volllauf mit zwei dokumentierten Ausnahmen (E8-BEREITSCHAFT) |
| 4b | `centric-dp:90c04c40`, `sha256:6d83da623bc792f9f75ab64ee27f902ca43fd2307b5db445a04b1f1c3d0245ea`, Revision = `90c04c405787ad9e60d0b1536e51717af874f43e`, Quellarchiv sha256 `ac0f5abb1ee056cf4d851e3d6c3753e55aac726f65660127b999d3313e9a7f1a` |
| 4c | Erster Lauf nicht bestanden: Prüfaufbau (Kopie enthielt `.prozess`, Server wartet bis 50 s, geprüft nach 20 s). Zweiter Lauf: neues und altes Bild auf Kopien bestanden (625/625 lesbar, Exit 0) |
| 4d | Sicherung `20261207T061238Z` Exit 0; Wiederherstellungsprobe bestanden (1597 gleich, 0 abweichend) |
| 4e | `.vor-20261207T061352Z` bei gestopptem Dienst, identisch (data 1628, zustand 4) |
| 4f | Wechsel 06:13:59, ca. 7 s Unterbrechung; healthy, Härtung OK, Bild-ID gleich, `/gesund` ok, Startseite 200, keine Logfehler |
| 4g | Sicherung `20261207T061419Z`, Probe bestanden, `bild` = neue ID; `CENTRIC_PROD_IMAGE` umgestellt (Kopie der Konfig `.vor-…`) |
| 4h | keiner der neuen Namen in `.env`. Abweichung im Wortlaut: live sind `schalter-aus`-Schalter an (Funktionsaktivierung, Übergabestand §4.2), durch das Deploy unverändert |
| §5 | Kontrollskript `258295e5` aktiv |

Rückweg: in `compose.override.yml` wieder `centric-dp:5a1dca7b`, Container neu erzeugen; `zustand/` nie zurückspielen; Einschränkungen ABLAUF-E8-DEPLOY §13.3.

## Abnahme (Bedingung 8), Stand
- Erreichbarkeit: App `/gesund` ok, Website 200, Sicherheitskopfzeilen vorhanden, geschützte Wege ohne Anmeldung 401.
- Anmeldung/Rechte: drei Demozugänge 200, Betreiberwege 403/401, nach Abmelden 401.
- Offen: Modulprüfung (`~/modulpruefung-e8.sh`, Betreiber), Betreiberanmeldung nach dem Wechsel, Live-Prüfliste.

## Auffälligkeit: Demozugänge vertauscht (vorbestehend)
„Seniorenzentrum Lindenhof“ öffnet Nordwacht und umgekehrt (Steinbach richtig). Altes und neues Bild verhalten sich auf dem Datenstand vor dem Wechsel identisch. Ursache: Demozugänge ohne Betriebskennung, Bindung über die Position. Betroffen: nur die 3 Demozugänge (synthetisch, ein Demoraum); echte Zugänge ohne Kennung (4) liegen in Räumen mit genau einem Betrieb. Bedingung 7: dem Betreiber zur Entscheidung vorgelegt.

## Offen
Teil 4 Schlüsselverwahrung (ausgenommen); Integration `w224/e8-testdatum`; Klartextdateien `zugaenge-2026-09-14.txt(.save)` im App-Verzeichnis (Inhalt nicht gelesen, Rechte 600); `.env.vor-20261207T060752Z` nach Abschluss entfernen; Verwalterschlüssel hat 365 statt 90 Tage Laufzeit (vor dem Wechsel ausgestellt); Kalendereintrag 16.11.2027.

## Betreiberentscheidung nach dem Wechsel (07.12.)
- `90c04c40` bleibt produktiv, kein Rückweg. Abweichung von Bedingung 7 gilt **ausschließlich** für den nachweislich vorbestehenden Befund Demozuordnung. E-8 bleibt bis zur vollständigen Abnahme offen.
- Mandantentrennung: positionsabhängige Betriebsbindung ist ein eigener sicherheitsrelevanter Architekturfehler (hohe Priorität): Bindung an unveränderliche Betriebskennungen, alle Zuordnungswege, die vier echten Zugänge ohne Kennung, Hinzufügen/Löschen/Sortieren/Wiederherstellen, mehrdeutig = fail-closed, Regressionstests, unabhängiges Opus-Review. Reversible Deaktivierung der Demozugänge prüfen; echte Kundenzugänge nicht eigenmächtig ändern.
- `zugaenge-2026-09-14.txt(.save)`: Entfernen erlaubt nach Prüfung von Funktion, Abhängigkeiten, Aufbewahrungspflichten; weitere Dateien/Kopien/ungeschützte Sicherungen suchen; keine Geheimnisse ausgeben.
- Verwalterschlüssel 365 statt 90 Tage: dokumentieren, Korrektur vorbereiten, nicht eigenmächtig sperren.
- Modulprüfung führt der Betreiber durch; danach Testkorrektur (Bedingung 9) integrieren. Teil 4 bleibt offen.
- Abschluss E-8 erst nach vollständiger Abnahme **und** Nachweis der künftigen autonomen Deploymentfähigkeit.
- Bei Hinweis auf mandantenübergreifende Zugriffe auf echte Daten: sofort anhalten, Wege absichern, berichten.

## Alte Zugangsdateien (Prüfung, nur lesend)
- `zugaenge-2026-09-14.txt(.save)`: keine Verweise in Skripten, cron, Compose, Proxy. Erkannte Codes nur **gesperrt** (je 1 Betreiber; 3 bzw. 2 Demo-Leitungen), kein aktiver Code oder Verwalterschlüssel. Zugangslisten ohne erkennbare Aufbewahrungspflicht (keine Rechtsprüfung). Entfernen: nach der Modulprüfung. Kopien in Sicherungen des Hosters (Acronis) nicht prüfbar.
- Weitere: keine zweite Klartextliste gefunden (Namenssuche, ohne sudo). 46 `.env`-Kopien, alle 600. 9 Rückwegsätze `.vor-2026120[34]*` mit Verzeichnisrecht 775 statt 700 (Dateien nicht gruppen-/weltlesbar) und 24 `data.vor-*`; sie enthalten `.env`-Stände bzw. Daten, F14d verlangt zeitliche Begrenzung. Vorschlag: Rechte auf 700 nach der Modulprüfung; Löschen nur nach Betreiberentscheidung.

## Verwalterschlüssel: 365 statt 90 Tage
Ausgestellt 07.12. 05:48 UTC unter `5a1dca7b` (Skript verlangt 365 Tage). Seit `90c04c40` kappt der Server auf 90 Tage (`VERWALTER_GUELTIG_TAGE`). Korrektur ohne Codeänderung, nur durch den Betreiber: `zugaenge-erneuern.py`, Beginn bei 2 (neuer Schlüssel 90 Tage), 3 (Faktor), 4 (sperrt den bisherigen), danach Strg-C und Kontrolle. Bis dahin bleibt der Schlüssel unverändert.

## Laufende Pakete
W225 Betriebsbindung (Opus, `w225/betriebsbindung`; unabhängiges Review folgt) · W226 autonomes Deploy (Sonnet, `w226/autonomes-deploy`).

## Abnahme, Fortsetzung
- Betreiberprüfung in der Konsole: abgeschlossen (Betreiber).
- Modulprüfung, 1. Versuch 06:37 UTC: Abbruch 401 `zweifaktor: erforderlich`. Ursache (Fehler des Koordinators): Werkzeug aus dem Bündel bereitgestellt, das den Faktorcode noch nicht abfragt (W191 liegt danach). Keine Rückstände: keine Zugänge, Räume oder Zustandsdatei; zwei Spurzeilen „abgewiesen, fehlt“.
- Korrektur: Bündelstand plus Werkzeugdateien aus W191 in eigenem Verzeichnis; Bild und Server unverändert. W64/W88/W191-Tests 34/34. Starter mit Prüfsummenwache. Unabhängige Opus-Prüfung läuft; Bereitstellung erst nach deren Urteil.

## W226 autonomes Deploy: Opus-Review
Integration möglich mit Auflagen, **Einsatz gegen Produktion: nein**. Hoch: Freigabezeile ist durch den ausführenden Agenten selbst schreibbar und wiederverwendbar; Sperrliste wird nicht geprüft. Mittel: 14 von 30 Mutationen überleben; Rückwegsatz unverschlüsselt und ohne Frist. Niedrig: Signalfenster, Strg-C-Aussage in der Doku.
- Opus-Prüfung der Korrektur: „Bereitstellen: ja“ unter Auflage B1 (Ausgabeverzeichnis vor der Eingabe prüfen). Probelauf lokal (Pseudoterminal, Verwalterfaktor): 106 bestanden, 0 fehlgeschlagen, 2 übersprungen, Vorbereitung 25/0; wiederverwendeter Code bricht vor jeder Anlage ab. Restrisiken: nach Abbruch bleiben Paketräume mit nicht privilegierten Zugängen (B3); Abbruch genau während `/einrichten` kann einen offenen Prüfzugang ohne Warnung hinterlassen (B4).
- Bereitgestellt: `~/mp-e8-w191` (709 Programmdateien, Baumprüfsumme `7b12e51f167df22fd699cd1fcc835e0b28e98dbce8de60a82537c4f25c504663`), Starter `~/modulpruefung-e8.sh` sha256 `c73128fbe3ae38d5784ced27b2da0c772ae27c9223499315fe92b2b3a2270dc5`. Wachen auf dem Server geprobt (fehlendes bzw. nicht beschreibbares Verzeichnis, veränderte Datei → Abbruch). Die Wachen wurden nach dem Review ergänzt (nur Koordinator geprüft).

## Abnahme nach der Modulprüfung (07.12.)
- Modulprüfung (Betreiber, 07:05 UTC): Vorbereitung 25/0; Tabelle 106 bestanden, 0 fehlgeschlagen, 2 übersprungen (`objektbericht`, `kontimodelle`: keine eigenen Moduldaten). Serverseitig bestätigt: Prüfraum `r-uqgjhaa6cdx4p4nq`, 4 Zugänge, alle gesperrt und im Widerrufbuch, keine offene Sitzung. Der leere Raum bleibt bis zur Löschung durch den Betreiber.
- Betreiberprüfung: Anmeldung mit neuem Zugang erfolgreich, alter Betreibercode abgewiesen (Betreiber).
- Danach: Kontrolle unverändert, Container healthy ohne Neustart, `/gesund` ok; 3 Logtreffer sind die Zeilen „0 Fehler“.
- Erledigt: Zugangslisten mit `shred -u` entfernt; 9 alte Rückwegsätze auf 700.
- Live-Prüfliste, ohne Zugänge geprüft: Z14 `/starten/modus` = `{"personengebunden":false}`; Z12 ohne/falscher Schlüssel 401; B8 Trockenlauf Exit 2, **kein Alarmkanal eingerichtet** (`Überwachung: Alarmkanal aus`).

### Noch offen für den Abschluss
1. Bedingung 9: Integration W224 mit Volllauf.
2. Live-Prüfliste (§8): Zeilen mit Rolle Betreiber/Leitung/Planung/Beschäftigte im Prüfbetrieb; B8 braucht den Alarm-Webhook (Betreiber).
3. Betreiberauflage: Nachweis autonomer Deploymentfähigkeit (W226 nicht produktionstauglich; E-DEPLOY-1).
4. Nach Abschluss: `.env.vor-20261207T060752Z`, `~/mp-e8-w191`, Starterkopien entfernen.
Offen außerhalb E-8-Abschluss: Teil 4 Schlüsselverwahrung, Verwalterlaufzeit, W225, 24 alte `data.vor-*`.

## Nachtrag 07.12. 08:35 MEZ
Bedingung 9 erfüllt: W224 integriert (fce59e80), Volllauf 948 Testdateien grün, 1 übersprungen; 21810 Tests bestanden, 7 erwartet fehlschlagend, 19 übersprungen, 34 offen (todo).
