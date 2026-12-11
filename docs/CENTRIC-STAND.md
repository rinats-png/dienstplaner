# CENTRIC – Arbeitsstand

Koordinator: lokale Claude-Code-Sitzung auf dem Lenovo (`DESKTOP-TO0I59E`)

## Wiederanlaufstand (maßgeblich, laufend gepflegt)

**Aktuell, Stand 11.12.2026 08:45 MEZ (Wiederanlauf, Bericht `docs/berichte/2026-12-11/0845-WIEDERANLAUF.md`).** Nur dieser Abschnitt bis „Historie“ ist maßgeblich; Produktionsangaben weiter unten sind Geschichte.

### Stand 11.12.2026 19:00 (aktuell, geht allen älteren Zeilen unten vor; Bericht `docs/berichte/2026-12-11/1900-TAGESABSCHLUSS.md`)
- **Produktion: `centric-dp:73c41fed` = REL-APP-3**, ausgeliefert 11.12. 15:23–15:24 UTC. Commit `73c41fed449283bd375f2173657053a5ed059700` (Zweig `rel3/kandidat-1112`, Abzweig `release/rel-app-3`, `server/`/`deploy/` gegenüber `4171ec19` unverändert), Digest `sha256:62b65879ca96cd6bf33c94ddbdf555b100f8c0bc6a29a2e65e38c6b9421f0941` (Betreiber D-02 B bestätigt). **Rückweg:** `centric-dp:b698166b` (`sha256:69fff032d6e2a9652a782dce93b1e8ad1ddb65d322b31dd931e73623bb2c114d`), Rückwegsatz `.vor-20261211T152356Z` auf dem VPS, Befehl `~/ausliefern-73c41fed.sh zurueck <Digest>`; zweite Stufe `centric-dp:f0d1e9c5` nur manuell. Nachweis: `docs/acc45/REL-APP-3-AUSLIEFERUNG-2026-12-11.md`. Einmalige Ausnahme: der manuelle Acronis-Lauf vor dem Wechsel entfiel auf Betreiberentscheidung (Skriptsicherung außer Haus + Wiederherstellungsprobe ersetzte ihn, keine Acronis-Sicherung behauptet).
- **Release-Zweig:** `release/rel-app-3` enthält den ausgelieferten Stand noch nicht (Auslieferung kam vom Zweig `rel3/kandidat-1112`); Überführung per PR und `FREIGEGEBENE-IMAGES.md` offen. Anzeige in der Anwendung: nur Impressum und Datenschutz (D-01 A, vorübergehend), Entwurfshinweis bleibt, keine Rechtsprüfung behauptet (D-05 nicht erteilt).
- **`acc45/steuerung-archiv`:** Remote `3ffb37a0` (Bündel 1112a–e); lokal weitere Berichts-/Doku-Commits, nicht gepusht. Ungeprüft/offen, nicht integriert: Bündel **1112h** (neu zu bilden: `preise/version-1211-1112` `477ef892`, `doku/auftrag-1112` `d0332cc3`, `doku/selbststart-hinweise-1112`; mit `umask 022` integrieren, WIP-Titel `d27b08fe` im Merge-Text richtigstellen); `zeit/buendel-1112` `9fd6eb0f` (Opus A); `intel/buendel-1112` `9684f7f3` (Opus-Auflage behoben); `haertung/prod-push-1112` `6d9d303d` + `sammel/buendel-1112f` `52efaaac` (Opus freigegeben, **wartet auf D-04**); `import/buendel-1112` `a25b1ae1` (E2E E9–E12 ungelaufen, `deploy/haertung-soll.json` nachziehen); `k4/buendel-1112` `a627b4c1` (nicht reviewt, K4 BLOCKED); `s5/2fa-assistent-1112` `b6ad48b0` (Browserlauf @390 mit waitForSelector-Timeout, Ursache offen, Delta-Review fehlt); `abnahme/zwischen-1112` `186e5277` und `abnahme/nachbesserung-1112` `7c8f11c5` (Browserlauf und 1024×768-Vollnachlauf offen).
- **Worker (19:00):** keine laufenden Agenten; Opus-Reviewer und alle Sonnet-Worker haben abgeliefert, Worktrees `../dienstplaner-*` unverändert, nichts Uncommittetes auf `acc45` (Arbeitsverzeichnis sauber). Besetzung weiter: Koordinator Sonnet 5.5 (High), vier Sonnet-Worker, zwei Haiku, ein Opus-Reviewer, Opus-Advisor sitzungsweise.
- **Offene Reviews/Prüfungen:** 2FA-Delta-Review, Browserläufe (2FA, Zwischenabnahme, Nachbesserung), Volllauf Bündel 1112h, Volllauf Zeit/Intel-Bündel; C-Hinweise der Reviews (INTEL C-1..C-4, ZEIT C-3 Rücksprung gegen produktives Bild vor Aktivierung); Datenschutztext der Auslieferung nicht von Opus gegengelesen.
- **Betreiberentscheidungen:** entschieden D-01 A (vorübergehend), D-02 B (Digest), D-05 nicht erteilt, Acronis-Ausnahme. **Offen:** R-1 (Zwischencommit im öffentlichen Zweig `rel3/kandidat-1112`: Empfehlung Zweig nach Merge löschen), D-03 (Empfehlung C), D-04 (geschützte Pfade `deploy/haertung-pruefen.py`, `deploy/inventur-konsole.sh`; Empfehlung zweckgebunden erteilen). Persönliche Handlungen: I-01 Testanruf/Posteingang, I-02 W-IdNr., IONOS-AVV-Ablage lokal, Z-201 (Code-Rotation Z1–Z7 Nachweis).
- **Release-Blockaden/Nächstes Release:** D-04, Browserläufe (2FA, Abnahme), Integration 1112f/h/Zeit/Intel, Demodaten-Löschung 14 Tage (Beschluss Nr. 83, nicht umgesetzt), I-03 `CENTRIC_AUFRAEUMEN` in Produktion belegen. NEU-01 C gilt für künftige freigabefähige Releases (Review, Sicherung, Rückweg, Nachprüfung, keine Zusatzkosten); Auslieferungen nur mit Skript, Digestbindung und Vorprüfung. Lehre: Warteschleifen nie per `pgrep -f`-Muster (Selbsttreffer), nur per Dateiinhalt/PID; Integrationsläufe mit `umask 022`.
- **Sprintaufträge/Betreiberauftrag:** Intensivbetrieb unverändert, Besetzung und Befugnisse siehe Abschnitt „Konsolidierter Betreiberauftrag“; FORCE RELEASE erfüllt, danach keine eigenständige Gesamtprüfung, sondern Nachzug der integrierten Pakete beim nächsten Deployment.
- **Kontingent (19:00):** 31,0 % Wochenverbrauch, Rate 0,48 %/h, Prognose bei Reset 74 %, Reset Di 15.12. 13:00, Modus Abo, API 0,0066 von 190 USD; Orientierung 30–32 %, Obergrenze 34 %, Reserve ≥ 10 Punkte; keine Drosselung. Berichts-Crons (session-only) `631bb1fc` 13:00, `9bbd92da` 19:00, `1326fb2a` 07:00 geprüft, keine Doppelungen.
- **Nächste Schritte:** siehe Abschnitt 13 des Tagesabschlussberichts (1112h, 2FA-Fehler, Zeit/Intel-Bündel, Demodaten-Löschung, Release-Zweig, Nachprüfung 12.12. 02:30/04:00 UTC lesend, Morgenbericht 12.12. 07:00).

### Entwicklungsstand 11.12.2026 11:55 (älter, durch den Stand 19:00 überholt)
- **`acc45/steuerung-archiv` = `2fa1b29a`.** Integriert am 11.12. (jeweils Volllauf grün, geschützte Pfade unberührt): Bündel 1112a (Paketregister, Gitleaks-Fingerprints), 1112b (WP-I24 Auskunft, ABN-C1 Pfeffer-Startprüfung, WP-I16/I20, WP-19.8, WR-5-Test), 1112c (E2E FD-8/PO-8, a11y-Korrektur Posten-Hinweis, Rechtstexte Variante B als Entwurf), 1112d (Selbstregistrierung vollständig, Schalter aus, `FREIGEGEBENER_STAND = null`; Nachführung der Stufen-Belege). Nichts davon ist ausgeliefert. Prüfsumme der eingebauten Rechtstexte (`src/lib/rechtstext-stand.js`) zieht bei jeder Textänderung nach, die Freigabe setzt allein der Betreiber.
- **Produktion unverändert** `centric-dp:b698166b`; REL-APP-3-Kandidat `4171ec19` und `release/rel-app-3` unberührt. WP-I24, ABN-C1, Selbstregistrierung gehören in das Release nach REL-APP-3, nicht in den Kandidaten.
- **Unveröffentlichte Härtung:** ein lokaler Zweig (Worktree `../dienstplaner-sec-1112`, nicht gepusht, Bundle in `~/.local/share/centric-vertraulich/`) ist unabhängig geprüft (Opus, Delta-Review freigegeben mit Auflage, Auflage umgesetzt). Er wird erst gepusht/integriert, wenn das zur Auslieferung passt (öffentliches Repository). Einzelheiten nur lokal (`SEC-BEHEBUNG-2026-12-11.md`). Betreiberfragen daraus stehen in der lokalen Entscheidungsliste.
- **Laufende Worker (11.12. 11:55):** Zwischenabnahme autonom (Zweig `abnahme/zwischen-1112`, Worktree `../dienstplaner-zwischenabnahme`, Playwright/axe isoliert, nur ein Browserlauf gleichzeitig); FACH-MIX technische Punkte (`fachmix/technisch-1112`, `../dienstplaner-fachmix`); Tarif-Textabgleich mit dem Preisbeschluss 03.12. (`tarif/textabgleich-1112`, `../dienstplaner-tarif-text`). Offen zur Integration nach Review: `recht1/regel1-b-1112` ist bereits in 1112c integriert; weitere Zweige entstehen aus den Berichten der Worker.
- **Betreiberentscheidungen, offen (Auswahl, Liste lokal):** VERTRAG-1 (Vertragsparameter; Zielkonflikt REGEL-1 B für AGB/AVV/Einzelvertrag), Fragen B-02..B-14, C-1..C-5 der Rechtstext-Abfrage, SELBSTSTART-R1..R3, WP19-R3R4, Härtungsfragen, Produktionsfreigabe REL-APP-3. Preisarchitektur: Version 2026-12-03 (Betreiberentscheidung 03.12.), Auswertung lokal `PREISARCHITEKTUR-2026-12-11.md`.
- **Kontingent (11.12. 11:44):** 26,0 % Wochenverbrauch, Reset Di 15.12. 13:00, Modus Abo, API 0,0066 von 190 USD.

### Konsolidierter Betreiberauftrag 11.12.2026 (eingegangen ca. 12:25; Kurzfassung ohne Vertrauliches, Volltext lokal `~/.local/share/centric-vertraulich/BETREIBERAUFTRAG-KONSOLIDIERT-2026-12-11.md`, Rechte 600)
Er ergänzt den Intensivauftrag und ersetzt widersprüchliche ältere Beschlüsse nur in den ausdrücklich neu geregelten Punkten. Maßgeblich für die Arbeitsweise:
- **Besetzung** unverändert (Koordinator Sonnet/High, vier Sonnet-Worker, zwei Haiku, ein Opus-Reviewer, Opus-Advisor); keine Drosselung um 13:00; Reserve mindestens zehn Prozentpunkte bis zum Reset; keine kostenpflichtige Zusatznutzung. Keine Zusage über Einstellungen, die nicht programmgesteuert gesetzt werden können.
- **Umfang:** CENTRIC wird vollständig fertiggestellt (kein MVP); alle zurückgestellten Pakete (u. a. IMP-7, WP-I30/I31/I35, DEP-3, V4-4c, ZEIT-B/D, WP-19.R, MEHRSCHICHTIG-BETREIBER, BETREIBERSITZUNG) werden vor der Markteinführung entwickelt und getestet; neue eigenständige Produktmodule außerhalb des Vorgesehenen brauchen weiter Freigabe; rechtlich gesperrte Funktionen bleiben bis zur Freigabe aus.
- **Befugnisse (jeweils mit Voraussetzungen im Volltext):** technisch ausgereifte Funktionen nach Prüfung selbst aktivieren (AKT-1 B), künftige freigabefähige Releases selbst auf den VPS ausliefern (NEU-01 C: Identität/Digest, Review, Acronis-Sicherung unmittelbar vorher, Rückweg, Nachprüfung, keine Zusatzkosten; **keine rückwirkende Freigabe eines ungeprüften REL-APP-3-Digests**, keine Markteinführung), geschützte Workflows ändern mit unabhängigem Sicherheitsreview (WORKFLOW-PATCHES C+), zweckgebundene Härtung von `deploy/haertung-soll.json` und `lasttest.yml`, Container-Zeitzonen, Dateikopien-Bereinigung nur nach geprüfter Sicherung. **Keine** pauschale Privilegienerweiterung (kein Root, keine Zugangsdaten, keine Löschung produktiver Kundendaten, keine kommerzielle Markteinführung, keine Aufhebung rechtlicher Sperren).
- **Kosten:** keine zusätzlichen Kosten ohne Freigabe (kein zusätzlicher VPS, kein dauerhaftes Staging, keine bezahlten Runner/Dienste/Beauftragungen); Repository bleibt bis zur Fertigstellung öffentlich, GitHub-Zusatzkosten 0 €, spätere Privatisierung erst nach Nachweisen.
- **Prüfungen:** Zwischenabnahmen (Design, Funktion, UX, Anmeldung) und Sicherheitsprüfungen eigenständig und isoliert; persönliche Endabnahme nur einmal nach vollständiger Fertigstellung und Online-Bereitstellung; keine externen Zertifizierungen behaupten. Codex arbeitet ausschließlich am eigenen Designprototyp; das neue Design bleibt bis zur gesonderten Übernahmefreigabe außen vor.
- **Preise, Verträge, Recht:** Preisarchitektur 03.12.2026 bleibt Grundlage, mit den heute neu beschlossenen Änderungen (eigene Preisversion statt Rückschreibung, gemeinsame Preisquelle, Tarifzuordnung einzelner Funktionen); öffentliche Preisfreigabe und Buchbarkeit bleiben von der Rechtsfreigabe abhängig; Rechtsfragen werden intern in einem zentralen Rechtsregister geführt; keine erfundenen Angaben.
- **Aufgabenverteilung des Auftrags:** Konsolidierung der Entscheidungsregister durch einen delegierten Agenten (Zuordnung alter Kennungen zu heutigen Beschlüssen), danach Rückbericht mit Zahlen (zugeordnete/ersetzte/geschlossene/delegierte/offene Beschlüsse, offene Nachweise und Freigaben, aktive Worker, Integrationsstand, Kontingent, Prognose, Blocker); Nachweisliste getrennt von Beschlüssen: **eine getroffene Entscheidung ist kein erbrachter Nachweis.**

### Aktuell gültige Betreiberanweisungen (Stand 11.12.2026 09:00, bei jedem Bericht abgleichen)
Quelle: Betreiberauftrag „Wiederherstellung nach Systemneustart“ 11.12. und „Auftragsabgleich“; vertrauliche Angaben liegen nur lokal (`~/development/scripts/centric-infrastruktur/`, z. B. `betreiberfragen-2026-12-11.md`).
- **Ursache der Ausfälle:** vier geplante Windows-Update-Neustarts (09.12., 10.12. zweimal, 11.12. je um ca. 08:29). Betreiber hat die Update-Richtlinien bereits geändert; **keine weiteren Windows-Änderungen**, kein Windows-/WSL-Neustart zu Testzwecken. Windows-Keepalive und cron starten WSL/cron nach Neustart wieder.
- **Entschieden, nicht erneut anfordern:** Watchdog aktiviert (cron `*/2`, eingetragen); Gitleaks 8.30.1 installiert und freigegeben (Scan 4440 Commits, sieben Testwert-Treffer, Fingerprint-Commit `bcd2100a` auf `s4/gitleaks-fingerprints`); keine Auslieferung mit ungeklärten rechtlichen Angaben oder Platzhaltern; Acronis-Sicherung unmittelbar vor der tatsächlichen Auslieferung; ICRM und SkillOpt zurückgestellt (Originalquellen fehlen); keine Pentest-Beauftragung, Kontaktaufnahme oder zusätzlichen Kosten.
- **SSH-Agent:** Socket `$HOME/.ssh/centric-agent.sock`, Schlüssel geladen (11.12. 08:50 aus der Sitzung geprüft); VPS erreichbar laut Betreiber. Ein fehlender Schlüssel verhindert unabhängige Entwicklung nicht.
- **Noch offene Betreiberhandlungen (nur diese):** rechtliche Angaben A1-G (Gründungsstand, Geschäftsführer, Firmenschreibweise), c IONOS-AVV, e Sichtprüfung samt weiterer Punkte der lokalen Fragenliste; Acronis-Lauf unmittelbar vor Auslieferung; Produktionsfreigabe. Nach Neustart der Sitzung: `/effort high` und Remote Control (`/remote-control CENTRIC`) nur per Betreiber, solange der Watchdog-Startbefehl nicht ersetzt ist.
- **Besetzung (verbindlich):** Koordinator Sonnet 5.5, Effort High; vier Sonnet-Implementierungsagenten; zwei Haiku-Helfer; ein unabhängiger Opus-Reviewer; Opus 5.5 als gezielter Advisor. Tatsächlich: `settings.json` `model = "sonnet"` (kein Effort/Advisor dauerhaft gesetzt); Betreiber hat am 11.12. um ca. 09:10 in der laufenden Sitzung `/effort high` und `/advisor opus` gesetzt (sitzungsweise, nach Neustart erneut nötig; die Kommandozeilenoption `--advisor` steht in `claude --help` 2.1.345 nicht, der Slash-Befehl `/advisor` ist verfügbar). Zusätzlich Opus-Subagenten je Aufgabe (Reviews, Sicherheit). Freie Plätze sofort mit vorhandener Arbeit belegen (Implementierung, Reviews, Abnahmen, Integrationsvorbereitung, Abhängigkeitsauflösung), keine künstliche Beschäftigung, kein automatischer Rückfall in Minimalbetrieb.
- **Kontingent/Intensivbetrieb:** Orientierungsziel 30–32 % Wochenverbrauch, genehmigte Obergrenze 34 %, Reset Di 15.12. 13:00, Planungsreserve mindestens 10 Prozentpunkte; stagnierende Telemetrie ist Messunsicherheit. **Keine automatische Drosselung nach 13:00** (13:00 ist nur der Zwischenbericht); Intensivbetrieb bis zur ausdrücklich neuen Betreiberentscheidung. Dies hat Vorrang vor dem Korridor 12 %/24 h in `CLAUDE.md`.
- **Arbeitslinie:** bestehende Pakete konsequent fertigstellen (Implementierung, Tests, Review, Abnahme, Integration), Fehlendes unterscheiden von Betreiberblockaden; keine neue Roadmap, keine Prüfspiralen, keine Wiederholung abgeschlossener Arbeiten, nicht mehrere Agenten auf dieselbe Aufgabe, nicht nur ein Worker auf die Paketliste. **Keine selbst entwickelten Skills oder Agenten-Frameworks**; vorhandene externe Werkzeuge nutzen, soweit sie konkret nützen (Gitleaks, Vitest/Playwright/axe-core, `isoliert.sh`; Graphify nur bei Bedarf; Serena ruht, `ctx_execute` gesperrt).
- **Schutz REL-APP-3:** Kandidat `4171ec19` (Archiv lokal unter `rel-app-3-kandidat/`) und Zweig `origin/release/rel-app-3` werden von Entwicklungsarbeit nicht verändert; Worker arbeiten auf eigenen Zweigen, Integration nach `acc45` nur durch den Koordinator nach Volllauf; Änderungen nach dem Kandidatenstand gehören nicht in den Kandidaten, solange der Betreiber es nicht entscheidet. Auslieferung REL-APP-3 bleibt höchste Priorität, sobald alle verbindlichen Voraussetzungen (a1/a2, c, e, Identitätsnachweis, Sicherungsnachweis, Acronis-Lauf, Review der Skripte) erfüllt sind.
- **Präzisierungen 11.12. ~09:20:** WP-I24 bleibt nach Review und Integration (nur `acc45`) außerhalb von REL-APP-3, vorgesehen für die nächste Auslieferung. ABN-C1 nach Opus-Review einordnen: bestehende relevante Lücke oder vorbeugende Härtung; Härtung → nächstes Release, release-blockierende Lücke → konkrete Entscheidungsvorlage. Kandidat nicht ohne zwingenden Grund erneut verändern. Intensivbetrieb hat Vorrang vor dem Korridor 12 %/24 h; Obergrenze 34 % und alle übrigen Grenzen bleiben. Watchdog/Remote Control gezielt abschließen; Attrappentests sind kein Nachweis eines realen Wiederanlaufs; Hauptsitzung nicht unterbrechen. Berichtstermine 07/13/19 unverändert, 13:00 beendet den Intensivbetrieb nicht. Keine weiteren Konzeptphasen oder Auftragsabgleiche; Fokus auf Paketabschlüsse, Reviews, Abnahmen, Integrationen.
- **Betreiberentscheidungen 11.12. ~09:40 (ergänzt):** REGEL-1 = Option B (alle fünf Rechtstexte vollständig ausarbeiten, keine erfundenen Angaben, keine Veröffentlichung mit ungeklärten Platzhaltern, fehlende Angaben konsolidiert abfragen, abschließende rechtliche Freigabe bleibt gesondert); A1-G = Option B (UG noch nicht notariell beurkundet, Gründung in Vorbereitung); IONOS-AVV samt Anhang 1/2 (Anhang 2 Version 4.6, Stand 11/2026) am 09.12. vom Betreiber bereitgestellt, lokal nicht gefunden → nur die lokale Ablage offen; Zwischenabnahmen (Design/Funktion/UX) autonom durch Claude (Playwright, axe-core, Lighthouse; Firecrawl/Mobile Agent Testers nur soweit technisch geeignet und unter Prüfisolation), persönliche Produkt-Endabnahme erst nach vollständiger Fertigstellung und Online-Bereitstellung; SICHT-1: allgemeine Oberflächenabnahme getrennt von der vertraulichen Prüfung der neun Konto-/Raumeinträge, nur der unvermeidbare Rest persönlich; SELBSTSTART-1 = Option B (Selbstregistrierung vollständig entwickeln und testen, bis zur rechtlichen Freigabe aus); Acronis vor Auslieferung beschlossen, Durchführung ausstehend. Unterscheiden: technische Auslieferung / Aktivierung einzelner Funktionen / persönliche Endabnahme / kommerzielle Markteinführung. Liste: `~/.local/share/centric-vertraulich/ENTSCHEIDUNGSLISTE-KONSOLIDIERT-2026-12-11.md` (lokal).
- **Koordinatorentscheidungen 11.12. (nach CLAUDE.md „Selbst entscheiden“):** WZ-CODEX: Codex wird nicht für CENTRIC eingesetzt (nur Designprojekt), kein Roadmap-Eintrag nötig; PIL-5: erledigt („PIL-5 ok“, Zeitraster ohne Datum); DEPENDABOT: keine Dependabot-PRs vor REL-APP-3 (PRs zielen auf den geschützten Zweig integration/release-v4, #744 hat 8 fehlschlagende Checks), React 19 (#497/#406) und ESLint 10 (#498/#407) als Major-Sprünge nicht vor Markteinführung, die drei cross-spawn-Alerts betreffen nur die Entwicklungsumgebung (kein Produktionsbestandteil), nach REL-APP-3 Dev-Gruppe und cross-spawn prüfen, #400 (Actions) berührt geschützte Pfade `.github/workflows/` und braucht die Betreiberentscheidung nach dem Release; ALTER-WORKTREE agent-a992…: existiert nicht mehr, überholt; ANWENDERABNAHME T05-T12: bleibt an nachgewiesene Profiltreue gebunden, diese wird in der autonomen Zwischenabnahme gemessen.
- **Übergeordnetes Ziel:** CENTRIC als fertiges, sicheres, stabiles, marktfähiges, kommerziell betreibbares Produkt; Release, Deployment und Produktfertigstellung.
- **Berichte:** 07:00 / 13:00 / 19:00 MEZ. Crons Jobs `12:30`, `18:30`, `06:30` (Versatz des Planers +30 Min., geprüft: Ausführung 13:00/19:00/07:00); Berichte unterbrechen keine Agenten.
- **Watchdog (11.12. 09:02, repariert und ausgetauscht):** Startbefehl `/home/p15/.local/bin/claude --continue --name CENTRIC --remote-control=CENTRIC 'CENTRIC WAKE UP'` mit definierter Umgebung (absolute Pfade, PATH inkl. höchster nvm-Node-Version, TERM, LANG, HOME, USER; `SSH_AUTH_SOCK` nur bei vorhandenem Socket; fehlender VPS-Schlüssel verhindert den Start nie), Startlog `~/.local/state/centric/startlog.log` (begrenzt, maskiert), PAUSE auch als Verweis erkannt. Live-Datei ausgetauscht (Sicherung `wsl/centric-watchdog.alt-2026-12-11`), Versuchszähler zurückgesetzt. Tests: 17/17 und 21/21 mit Attrappe (eigener tmux-Socket); **ein echter Wiederanlauf mit echtem `claude` und Remote Control ist NICHT nachgewiesen** (würde einen zweiten Koordinator starten). `--continue` nimmt die jüngste Sitzung im Repo-Verzeichnis (Sitzungsnamen sind datiert). Die tmux-Sitzung `centric` existiert nicht; läuft Claude außerhalb tmux, meldet der Watchdog FREMDPROZESS und startet nichts (gewollt). Nach einem echten Neustart: `/effort high` und `/advisor opus` erneut setzen.
- **Sitzungs-Agenten 11.12. ab 08:55 (Worker, Zweige, Stand):** siehe Tabelle im jeweils letzten Bericht; Arbeitsstände auf den Zweigen `s1/abn-c1` (7352427a), `s3/wp-i24-auskunft` (113885dd), `s4/gitleaks-fingerprints` (bcd2100a), `s2/status-1011` (WIP 93d592a7).

- **Nachtrag 11.12. 08:45:** Crons 13/19/07 neu angelegt (sitzungsgebunden). Offener Worker-Stand: `s2/status-1011` = WIP `93d592a7` (Paketlisten-Nachführung, unvollständig, ungeprüft). cron-Einträge brauchen den absoluten Pfad `~/.local/bin/claude` (in minimaler Umgebung nicht über PATH auffindbar).

- **Produktion Anwendung:** unverändert `centric-dp:b698166b` (REL-APP-2); Rückweg nur `centric-dp:f0d1e9c5` (Zweig `rueckweg/loeschbuch-vertraeglich`, **nicht** in acc45 zu integrieren; Opus-Review freigegeben). Alle Schalter aus.
- **Entwicklung (Stand 10.12., überholt durch den Abschnitt „Entwicklungsstand 11.12.2026 11:55“): `acc45/steuerung-archiv` = `4171ec19`** (Bündel 1012j, 1012k, 1012l integriert, jeweils Volltest grün). **Nichts davon ist ausgeliefert.**
- **REL-APP-3, erfüllt (nicht ausgeliefert):** B-A2; Jahresgrenzenfix (+ Testzuwachs); 288 Viewport-Läufe 288/288 auf `cdc3dad7` (isoliert, keine Wiederholung nötig); Rückwegnachweis (Startsaldo, `docs/acc45/RUECKWEG-STARTSALDO-NACHWEIS.md`); R3.1-Texte integriert (Opus-Review: freigegeben mit Auflagen, C1 umgesetzt; Begleitdateien in `rechtliches/` noch nicht angeglichen, Folgepunkt).
- **REL-APP-3, offen:** a1/a2 (Gründungsstand, Anbieterangaben) und c (IONOS-AVV) und e (Sichtprüfung) = nur Betreiber (Fragenliste lokal: `~/development/scripts/centric-infrastruktur/r3-betreiberangaben-2026-12-10.md`); neuer Kandidat mit Identitätsnachweis; Sicherungsnachweis (Acronis-Vorlauf, `ausliefern.sh vorpruefen`); Ablaufplan lokal `rel-app-3-ablauf-2026-12-10.md`. Image-Bau nur auf dem VPS (SSH-Agent: Passphrase am Lenovo nötig, Agent antwortet derzeit nicht).
- **Wiederanlauf-Infrastruktur AO-WIEDERANLAUF:** gebaut und mit Attrappen getestet (17/17), lokal unter `~/development/scripts/centric-infrastruktur/`, **nicht aktiviert** (Freigabe zum cron-Eintrag offen); echter Neustartweg nicht nachgewiesen.
- **Werkzeuge:** Graphify aktuell (VERWENDBAR, 320/320 erfasst, keine fachliche Prüfung); ICRM Quelle fehlt; Ponytail/ECC nicht installiert, Hook-Sperre bleibt; Serena ruht (kein JS-Sprachserver); `ctx_execute` gesperrt; Codex nur Designprojekt. Gitleaks: Freigabe/Binärprüfung offen.
- **Kontingent (10.12. 22:50):** Reset Di 15.12. 13:00; Verbrauch niedrig (≈21 %), Messung `centric-kontingent status`; Aufholbetrieb bis 11.12. 07:00.
- **Zeitaufträge:** Berichte 07/13/19 Uhr sitzungsgebunden (drei Crons angelegt 10.12. 20:30); nach Neustart `CronList` prüfen. Abendbericht 10.12. nachgeholt.
- **Nächste Schritte:** Betreiberantworten a1/a2/c/e abwarten (unabhängig davon weiter); Kandidatenstand einfrieren, Archiv und Hashes lokal vorbereiten; Skriptanpassung `release-rel-app-3/ausliefern/`; Begleitdateien `rechtliches/` angleichen (nur falls Betreiber es verlangt); Morgenbericht 11.12. 07:00 mit Nettobacklog.

## Historie des Wiederanlaufstands (bis 07.12.2026, überholt, nur zur Nachvollziehbarkeit)

### Kurzstände und Abschnitte vom 07.12.2026 (überholt)
**07.12. 12:50 MEZ — früherer Kurzstand (überholt).**
- **Produktion: `centric-dp:df2b4101`** (`sha256:ee7bddb4…85e3`, Betreiberfreigabe), seit 12:36 MEZ, healthy; Rückweg `90c04c40` mit `.vor-20261207T103613Z/`; Sicherung und Wiederherstellungsprobe vorher/nachher bestanden.
- **13:15:** Demozugänge gebunden und abgenommen (`docs/acc45/W225-AUSLIEFERUNG-2026-12-07.md`). Doku-Bündel integriert (`421c4131`). W240 (10ad0520) und W241 (a17b20a6) geprüft, warten auf Integration nach W225; W242 (Demoraum-Kennungen) in Arbeit.
- **W225 auf `acc45` integriert** (`5b171862`). Sicherheitsrest **W243** (Zugangsliste/Sperren ordnen Alt-Codes über die Stelle; in Produktion derzeit nicht ausnutzbar, nur der Demoraum hat mehrere Betriebe): **berichtigt:** W243 ist behoben und ausgeliefert (`centric-dp:5b70b60a`, `docs/acc45/W243-AUSLIEFERUNG-2026-12-07.md`); die Einschränkung „kein zweiter Betrieb in Kundenräumen“ ist dort neu bewertet und aufgehoben. Vor `CENTRIC_KONTOWIEDERHERSTELLUNG=1` bzw. `…_VERTRETUNG` ein Stand mit W246, vor der Lohnfreigabe ein Stand mit W245 (siehe dieselbe Datei). Als Nächstes: `sammel/2026-12-07-b` 2645b26d (W235, W238, W240, W241, W242, N04-UI).
- Integriert: W231, W227/W233 (nicht installiert), W218, W219, W223, W228, W229, W236 (`0e49e41f`).
- Offen: Doku-Bündel `sammel/doku-2026-12-07` e320be2d (Review fehlt) · W235 4dd96c7f + W238 506e74e1 (CI zu W238 wartet; Scan-Ausnahme = Betreiberentscheidung) · W240 API-Wechselautomatik in Arbeit, nichts installiert · W226 und E-DEPLOY-1 brauchen Freigabe geschützter Pfade.
- Kontingent: Abo-Woche erschöpft laut Betreiber, Zusatzguthaben 100 USD, API-Grenze 100 USD (Modus `abo`), Reset 08.12. 13:00.

**07.12. 10:30 MEZ — früherer Kurzstand (überholt).**
- Produktion unverändert (`90c04c40`, Rückweg `5a1dca7b`). `acc45` ohne neue Merges: zwei Läufe scheiterten an Wächtertests und wurden zurückgebaut.
- **Integrationsfolge:** W231 `b4d99884` (läuft) → W227 über `w233/alarm-nachbesserung` `3c48284c` (Betreiberfreigabe; `deploy/` byte-gleich mit 3e6b7358; `CENTRIC_GESCHUETZT_OK=1`) → W223 68fdcc85 → W218 123bbe08 → W219 ecac296c → W228 095d08b1 → W229 788ac549. Vorher je Zweig die Wächtertests (prozess-wachen, verdrahtung, release-pruefung) im Testmerge laufen lassen.
- **W225:** d6b130d9 Review „ausliefern: nein“ (5 Sperren ohne Test; Sicherungsschlüssel verschobener Betriebe ungültig; Wettlauf `seit`). Nacharbeit läuft; danach Review und Volllauf auf dem exakten Hotfix-Commit, dann Image-Freigabe durch den Betreiber.
- **W226** 5224a9f2: mit echtem Docker auf Wegwerf-Runner belegt; Integration braucht Freigabe geschützter Pfade. VPS: `IMAGE_DIGEST` in `.env` vorab prüfen.
- **E-DEPLOY-1** `edeploy1/freigabetor` 4479990e: Befunde behoben, nicht installiert, nicht produktiv (echter Bau/Abnahme, Trockenlauf Installation und Rückbau auf VPS offen).
- **W235** `w235/ci-gruen` 4dd96c7f: Review ja unter Vorbehalt grüner CI (stand in der Warteschlange). CI „Prüfung“ rot seit 04.12. (ein offener Fall: 429 in lokale-abnahme-luecken L0). CI „Sicherheit“ rot wegen synthetischem Platzhalter in W226-Historie (e038fa9b): **Betreiberentscheidung Scan-Ausnahme**.
- **W236** autonome Modulprüfung: Nacharbeit läuft (Kandidat aus `git archive`). W230/W232/W220–W222 Doku noch offen.
- Kontingent 10:11: Abo 99 %, Prognose Erschöpfung ca. 11:15, Reset 08.12. 13:00; danach genehmigtes Zusatzguthaben (von hier nicht prüfbar).

**07.12. 09:15 MEZ — aktueller Kurzstand (geht dem Folgenden vor).**
- Produktion unverändert `centric-dp:90c04c40`, Rückweg `5a1dca7b`; nichts installiert. `acc45` = 24581bdb (W224 integriert). E-8 offen.
- **W225 (Priorität 1) nicht auslieferbar:** Volllauf auf Hotfix af830647 rot, `erstleitung-bestand-differenz` KIPP-4 (5×, 409 statt 200: Betrieb entfernen gesperrt). Nacharbeit läuft (Zweige `w225/betriebsbindung`, `w225/hotfix-90c04c40`).
- **Geprüft, Integration offen:** W223 68fdcc85, W228 095d08b1 (baut auf W219/W218: W218 zuerst), W231 48669dda (Skript integriert sich mit der alten Fassung; neuer Integrations-Worktree noch ohne echten Volllauf), W226 8a8fe674 (geschützte Pfade: Freigabe nötig; Docker-Erprobung läuft, `w226/docker-erprobung`).
- **W227:** Integration 48685166 abgebrochen (Volllauf über Zeitgrenze unter Last, kein Push). Nachprüfung fand drei echte Fehler; behoben und geprüft in W233 `w233/alarm-nachbesserung` 3e6b7358. Betreiberfrage offen: deckt die W227-Freigabe diesen Folgestand? **Alarmierung nicht ohne W233 installieren.**
- **E-DEPLOY-1 Scheibe 1** `edeploy1/freigabetor` a29b4322: Review „nicht produktiv einsetzbar“. Pflichtpaket vor jeder Installation: Rückweg-Ziel nach Verlauf mit Rückweg-Zeilen; Signal darf Verlauf nicht lückenhaft lassen; Archiv an Commit binden (Signierwerkzeug rechnet nach); VERZ/override/.env root-eigen; Bau ohne Netz, Lockfile nur registry.npmjs.org, Frontend pinnen; rekursive Eigentumsprüfung, Öffnen ohne Symlinkfolge. `tor/` in die geschützten Pfade von `integrieren.sh` aufnehmen (nach W231). Bis dahin `tor/` wie geschützt behandeln.
- Noch ohne unabhängige Prüfung bzw. Integration: W229 (SSOT), W218–W222, W230, W232.
- Kontingent 09:13: Abo-Woche 97 %, Prognose Erschöpfung 07.12. ca. 14:00 (Sicherheit niedrig), Reset 08.12. 13:00; danach genehmigtes Zusatzguthaben. Weniger Parallelität, keine neuen großen Pakete.
- Arbeitstakt (CronCreate, sitzungsgebunden, :07/:37) nach Neustart neu anlegen.

**07.12. 08:40 MEZ — aktueller Kurzstand (geht dem Folgenden vor).**
- Produktion `centric-dp:90c04c40`; Rückweg `5a1dca7b`. E-8 **offen** (Live-Prüfliste, Nachweis autonomer Deploymentfähigkeit; Teil 4 offen). `acc45` = fce59e80 + Dokumentation (W224 integriert, Volllauf grün).
- Betreiber 07.12.: Prioritäten und E-DEPLOY-2/-3 in `acc45/ENTSCHEIDUNG-BETREIBER-2026-12-07.md`. Priorität 1: W225 nacharbeiten, Opus-Review, ausliefern (möglichst allein auf Stand 90c04c40, mit Sicherung und Rückweg; Demozugänge danach neu binden).
- Zweige, nicht integriert: `w225/betriebsbindung` (Nacharbeit läuft), `w226/autonomes-deploy` 8a8fe674 (Nachschau fehlt), `w227/alarmierung` 6a2eb800 (Opus-Review läuft).
- Bis W225 ausgeliefert ist: keine Betreiberzugänge für echte Räume anlegen; Betriebsliste im Demoraum nicht ändern (lesend geprüft: Betreiberzugang nur in `demo-schau`).
- Danach: E-DEPLOY-1 (`acc45/E-DEPLOY-1-ENTWURF-2026-12-07.md`, ungeprüft), autonome Modulprüfung, Betreibersitzung. Offen: Prüfraum `r-uqgjhaa6cdx4p4nq` entfernen (genehmigt), 24 `data.vor-*` nur inventarisiert.
- Abo-Woche 95 %, Prognose Erschöpfung 07.12. ca. 19:50, Reset 08.12. 13:00.

**07.12. 06:20 UTC — Produktion jetzt `centric-dp:90c04c40`** (E-8 ausgeführt, noch nicht abgeschlossen: Modulprüfung und Betreiberentscheidung zur Demozuordnung offen; `docs/acc45/E8-PROTOKOLL-2026-12-07.md`). Rückweg `5a1dca7b`.
Stand: **07.12.2026 04:30 MEZ (Wiederanlauf in neuer Sitzung).** Maßgeblich für eine Übernahme ohne Gesprächsverlauf und für „CENTRIC WAKE UP“ (Ablauf in `CLAUDE.md`). Der Koordinator pflegt
nur diesen Abschnitt bei jedem Integrationsschritt. Frühere Fassungen stehen unten unter „Historie“ und sind **nicht** mehr maßgeblich.

**1. Betriebsmodus und Grenzen**
- **Regulärer Betrieb seit 07.12.** (`ENTSCHEIDUNG-BETREIBER-2026-12-07.md`): keine feste Drosselung; Reihenfolge Abo → Extra Usage (100 USD laut Betreiber, am Konto aktiviert; Höhe und Aufladung von hier nicht prüfbar) → API.
- Modus **abo**. Gemessen 07.12. 04:27: Abo-Woche **93 %**, Reset Di 08.12. 13:00 MEZ (Prognosesicherheit niedrig, 1 Messwert). Die Statuszeile ist seit dem Sitzungsneustart aktiv. API-Überbrückung nicht aktiv; Wechsel **freigegeben**, aber erst bei tatsächlicher Erschöpfung (`centric-api start`), Rückwechsel nach bestätigtem Reset (`centric-api zurueck`).
  Budget: Workspace-Limit **40 USD**, Auto-Aufladung aus, Console-Guthaben 199 USD (Betreiber 06.12.), verbraucht 0,0033 USD; Zwischenbewertung bei 20, keine neuen großen Aufträge ab 35, 40 nie wissentlich überschreiten.
- Höchstens 2 Kontexte inklusive Reviewer. Sonnet regulär, Opus für Sicherheit, Rechte, Datenintegrität.
- Unverändert: E-8-Bündel `e8-buendel-2026-12-05` = `90c04c40` eingefroren; Produktion `centric-dp:5a1dca7b` (04.12.), keine Produktionsänderung, kein Deployment, keine Aktivierung dunkler Schalter,
  keine produktive Löschwirkung, keine Variante C vor E-8, kein P2-38, keine neuen Werkzeuge vor dem Reset, Berichtspause bis Di 08.12. 13:00 MEZ.

**2. Geprüfter Stand**
- `acc45/steuerung-archiv`: alle Pakete W186–W213 integriert und gepusht. Letzter Volllauf nach W213-Merge: 21681 bestanden, 1 Wächter rot (`kollision-ok`-Kommentar fehlte in `w213-vertretung-inventur.test.js`),
  danach behoben und einzeln grün (kein zweiter Volllauf nötig, nur Kommentare). Vorheriger Volllauf (nach W211): 21646 grün.

**3. Fertig (kurz; Einzelheiten in der Historie und in `docs/acc45/`)**
- 05.12.: W186–W208 (F5, F8, F12 C, F31/F31b, F32, F33 Vergleichsbasis, F34, F36, F37-Konzept, F38, F39-Doku, A-3, A-6/A-7/A-8-Vorbereitung, W204 R9 behoben, W208 Lastmessung).
- 06.12.: **W214** (N-09 Art der Vertretung, dunkel) und **W215** (N-07 Betreiberoberfläche, dunkel); **W209** (N-10 Fassungen in der Selbstauskunft; N-08 b `mehrschichtig` nur Leitung; N-08 c Analyse), **W210** (N-07 Regelregister-Schreibweg `CENTRIC_REGELREGISTER_SCHREIBEN`, Vertragsdatenmodell als Bibliothek),
  **W211** (N-09 Bestätigungszähler eingefroren, `CENTRIC_VERTRETUNG_AGGREGIERT`), **W212** (N-05 a Klärungsbericht `CENTRIC_KLAERUNGSBERICHT`; F23-Prüfunterlagen), **W213** (N-04 Inventur und Vorbereitungsschalter
  `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG`). Alle mit Opus „ja“ und behobenen Befunden. Alle neuen Funktionen dunkel (aus), außer der Verschärfung W211: Der Betriebsrat sieht keine Zähler für den laufenden Monat mehr.
- Werkzeug-Roadmap Phase 2 ergänzt um Spec Kit (v1.4.8) und SkillOpt (v0.2.0): nur vorgemerkt, nichts installiert.
- Prozessbereinigung 06.12.: 45 verwaiste Wartegerüste beendet (siehe Regeln unten).

**4. Es läuft jetzt**
| Kontext | Paket | Inhalt |
|---|---|---|
| 07.12. früh | E-8 | Bereitschaft in `E8-BEREITSCHAFT-2026-12-07.md`; W218 fertig (`aafb0e82`), Opus-Review läuft; W219 läuft |
| Warteschlange | – | Opus-Reviews W218/W219 → WP-48.9 (ruhiger Rechner) und Backlog-Abgleich → W220 Code Mode → TokenEconomizer, Chrome DevTools, Context7, Playwright CLI |
| W218 (Sonnet) | `w218/n14-schreibwege` | N-14 §4: Schreibwege je Scherbenart und 409-Wege ins Orakel (nur Tests/Basis); danach Opus-Review |
| W219 (Sonnet) | `w219/n14-ui-basis` | N-14 §4 Nr. 1: Oberflächenbasis der vier Rollen (nur e2e/Werkzeug/Basis); danach Opus-Review |
| W46 (`agent-a13d196916eba6427`) | **frei** | W216 integriert (N-14 Orakel, 66 Fälle, additive Basis `orakel-2026-12-06.json`; Zeitzonen-/Auswahlfehler im Test behoben). Offen: Browserbasis UI-Text der vier Rollen, weitere Scherbenarten, 409-Wege, Lastgrößen |
| W48 (`agent-a2874eec2ebfc82b0`) | **frei** | W217 integriert (WP-48.9 Lastinfrastruktur lokal). B-Fehler **belegt**: nur Teil-PUT 429 der Schreibbremse `teile` (120/min) bei Dauerlast des Messwerkzeugs, kein Produktfehler. Voller Matrixlauf (Stunden, nur lokal) nicht gefahren |
| Koordinator | N-13 | Zweig `n13/actions-entlastung` (05053c0f), Opus-Review „nein, vorerst“, Befunde behoben (Pin `release-kandidat`, Gruppenpräfix bei `workflow_call`); **nicht in acc45, Integration braucht Betreiberfreigabe** (`N13-ACTIONS-ENTLASTUNG.md`) |
| Koordinator | – | **erledigt 06.12.:** F23-Unterlagen gegen Code und Entscheidungen abgeglichen; N-13 als Vorschlag `N13-ACTIONS-ENTLASTUNG.md` (nichts geändert); GHCR-Aussage korrigiert (Paket öffentlich, belegt). **Keine weitere unabhängige Arbeit offen** |

**5. Als Nächstes**
0. **Betreiber 07.12.:** N-13 zunächst zurückgestellt. E-8 heute über Termius, Zeitpunkt folgt; bis dahin Kontingentreserve schonen. Chrome DevTools, Context7 und Playwright als **CLI** erst nach dem Wochenreset; Cloudflare Code Mode bis zur isolierten Prüfung zurückgestellt.
1. Keine Reviews offen. W214 und W215 integriert (Opus ja, Befunde behoben).
2. **Wiederaufgenommen (Betreiber 06.12. abends):** unabhängige Vorbereitung freigegeben: N-14 (W216), WP-48.9 lokal (W217), N-13 (Zweig, Opus-Review vor Integration). Weitere unabhängige Backlog-Arbeit nur nach konkreter Abhängigkeitsprüfung. Dann Opus-Reviews je nach freiem Kontext. Variante C, W204, Aktivierungen, Produktion bleiben gesperrt.
   **Sitzungsneustart erledigt** (07.12.): neue Sitzung, Statuszeile misst, `ctx_execute`/`ctx_batch` gesperrt, Serena nur lesend. Bis zum Reset keine neuen Worker (Kontingent).
3. Nach E-8: W204 als eigene Sicherheitslieferung → Vergleichsorakel (N-14) und Ausgangsmessung (WP-48.9) → Variante C → Lastabnahme; Details und Reihenfolge in `ENTSCHEIDUNG-BETREIBER-2026-12-06.md`.

**6. Blockiert und weshalb**
- **E-8** wartet auf die Uhrzeit des Betreibers (Mo 07.12., Termius am Smartphone); nie ohne den Betreiber.
- **W204-Auslieferung** nach E-8-Abnahme. **N-14, WP-48.9, Variante C** nach W204. **Löschwirkung** (Register): erst Anker außerhalb der Ablage (M1), externe Fristprüfung, gesonderte Freigabe.
- **Aktivierungen** (F32/N-04 Begrenzung, F31b, F12, N-05, N-08 a, N-09 Aggregation …): je gesonderte Freigabe; N-04 braucht vorher Inventur, Rechteprüfung, Beteiligung der MAV.
- **F37, F23, N-07-Fristen, S-9, N-08 a, N-09 d, N-11, N-06 Restkanal:** externe rechtliche Prüfung (Beauftragung durch den Betreiber).
- **Repo-/Registry-Privatisierung (N-13):** nur Vorbereitung; Umstellung nur mit gesonderter Betreiberbestätigung.

**7. Verbindliche Entscheidungen** stehen in `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-06.md` (N-01 bis N-14, E-8, F37, F23, P2-38, WP-48.9, Reihenfolge) und den früheren
`ENTSCHEIDUNG-BETREIBER-2026-12-04*.md`, `-05-0700.md`, `-05-1100.md`. Entschiedenes wird nicht erneut als offen geführt. **Offene Betreiberfragen:** (a) E-8-Uhrzeit; (b) N-13: zurückgestellt (07.12.);
(c) Betreiberweg zu `mehrschichtig` (heute nur Leitung, Planung wird still ignoriert); (d) Beauftragung der externen Rechtsprüfung (F23); (e) Freigaben je Aktivierung (siehe 6).
**Fehlende Freigaben:** E-8-Durchführung, Auslieferung W204, jede Schalteraktivierung, Löschwirkung, Repo-/Registry-Umstellung, Variante C, Werkzeuginstallationen (Phase 2).

**10. Externe Abhängigkeiten:** E-8 braucht den Betreiber; Website-Auslieferung braucht den Betreiber; sudo auf dem VPS braucht das Passwort; Statuszeile (`statusLine`) nicht aktiv.

**Offene Opus-Notizen:** W210 M1 (Anker für das Register vor Löschwirkung); W213 Übernahme der Vorbereitung in die Einräumung (Aktivierungsfreigabe); W212: Sitzung (mitarbeiter, an Leitung gebunden) = Leitung wie beim Lohnexport.

Alle anderen Worktrees unter `.claude/worktrees/` sind abgeschlossene Altaufträge. Nicht löschen, ohne vorher auf ungesicherte Änderungen zu prüfen.


### Ältere Abschnitte
Die folgenden Abschnitte sind **nicht** maßgeblich; Widersprüche zu oben gelten zugunsten von oben. Teile (z. B. „neu zu planen“, „Pause bis E-8“, „Console-Werte null“, „W212 unvollständig“) sind erledigt.

**Geprüfter Stand**
- `acc45/steuerung-archiv`: Volllauf auf `f1c2dfd8` (mit F23 (a), (c), (d), Anzeige `loeschung`, Lastwerkzeuge): bestanden 21211 · fehlgeschlagen 0 · übersprungen 19 · erwartet fehlgeschlagen 4 · todo 9.
- E-8-Bündel eingefroren: Tag `e8-buendel-2026-12-05` = `90c04c40`. E-8 ist für Montag, 07.12., vorgesehen, die Uhrzeit bestätigt der Betreiber. Nie ohne den Betreiber.
- Produktion: `centric-dp:5a1dca7b`, unverändert. Änderungen macht nur der Koordinator, mit Sicherung und Rückweg.
- Betriebsmodus: **abo**. API-Überbrückung nicht aktiv; Zyklusverbrauch 0,0033 USD. Maßgeblich ist `centric-kontingent status`. Die Statuszeile liefert noch keine Messwerte.

**Integriert 05.12. nachmittags** (Opus je „ja“, Volllauf vor Push):
- W186 F32 (dunkel, `CENTRIC_BR_GELTUNG_SERVER`)
- W187 F38 inkl. Nachtrag
- W188 F36
- W189 F31 (a ohne Schalter; b dunkel, `CENTRIC_PLAN_NACHTRAG`)
- W190 F5
- Volllauf: 21302 · 0 · 19, dazu 4 erwartete Fehlschläge

Danach integriert:
- W191 F34 (Werkzeug, nicht ausgeführt)
- W192 F8
- W194 F37 (nur Konzept und Tests)
- Volllauf: 21347 bestanden · 1 fehlgeschlagen · 19 übersprungen, dazu 7 erwartete Fehlschläge und 16 offene Tests. Der rote Test ist `selbsttest-datumsstabil` unter Last, parallel zu zwei Worker-Läufen; die Integration berührt `src/pruefung.jsx` nicht. Einzeln 3× grün.

Weiter integriert (je Opus „ja“, Volllauf vor Push):
- W193 F12 C (dunkel, `CENTRIC_KORREKTUR_KLAERUNGSFRIST`)
- W196 F31b Oberfläche
- **W197 F33: neue Vergleichsbasis** `pruefungen/basis/vergleich-2026-12-05.json` ist aktiv; die alte bleibt; B3/B4/„ALLE“ behoben
- W198 Einschaltvoraussetzungen F31b/F32
- W199 Prüfvorlage dunkle Schalter
- W201 A-3 P2-29 B
- W200 Abschlussabgleich nachgeführt, Lücken A-8/A-6 (vorläufig, nichts löscht)
- W195 F39 Doku privates Repo
- W202 Oberfläche Schichtmodell-Fassungen (hinter `CENTRIC_SCHICHTMODELL_PFLEGE`, Server unverändert)
- **W204 R9-Sicherheitsbefunde behoben** (Opus-Nachprüfung, 3 Runden): Zweitidentität durch Umnummerieren oder Leeren (HOCH), eigene Ist-Zeit durch Weglassen im Voll-PUT löschbar (MITTEL), Verdrängung der Nummernliste (MITTEL), Umgehung über `anonym` (HOCH). Wahrscheinlich auch in Produktion `5a1dca7b` vorhanden (Innentäter mit zwei Zugängen nötig, nur synthetische Daten); dem Betreiber am 05.12. sofort gemeldet. Auslieferung erst nach E-8, Termin entscheidet der Betreiber.
- W203: A-7 R-1 bis R-10 als Prüffälle (11 todo = offene Rechtsfragen), A-6 Rollenname BR/PR/MAV, Bestandsanalyse `BESTAND-UNABHAENGIG-2026-12-05.md`, Raumlöschungen im Löschbuch (Rückweg-Vermerk im BETRIEBSHANDBUCH §4), `ausgleichListe`
- W205: `testanspruch` 12 Monate (vorläufig), Regelregister nur lesend, Übersicht veralteter Folgemonate, HI-1, Diagnosehinweis Krankmeldung, § 13 JArbSchG dunkel (`CENTRIC_JARBSCHG13_HINWEIS`); E7-W-Rückruf war bereits im Hauptstand
- W206: `tarifbindung` als Datenfeld ohne Wirkung (R-6), `eintragsfristen.mjs` vorläufig (FN-32)
- W207: A-6 aggregierte BR-Sicht nach Teil 1 gestoppt (nur Doku, Teilplanung im Bestandsdokument)
- W208: WP-48.9 lokal gemessen (400 × 36: Nr. 1, 2, 4 erfüllt; Nr. 5 knapp 208 ms; Nr. 3 p95 7,7 s verfehlt). S5 lokal erfüllt, offen nur Staging (extern); S2 braucht zusätzlich Stufe 2 (Variante C, 7–10 PT, vorher Betreiberentscheidung Gestalt Altmonate/Löschfrist). Unklar: Nebenbetrieb B 2/9 Zellen Fehlerantworten (vermutlich Lesebremse, nicht belegt)
- S1 Voll-PUT: Opus bestätigt Befund S0-B1 behoben (05.12., fd592485); offen nur P2-9/P2-20/P2-32

Letzter Volllauf (80461ee7): 21541 bestanden · 0 fehlgeschlagen · 19 übersprungen, dazu 7 erwartete Fehlschläge und 16 offene Tests.

**Aktive Worker (höchstens 2)**
| Worker | Worktree | Paket |
|---|---|---|
| W46 | `.claude/worktrees/agent-a13d196916eba6427` | **frei** (W209, W211, W213 integriert, Opus ja); Worktree sauber |
| W48 | `.claude/worktrees/agent-a2874eec2ebfc82b0` | **frei** (W210, W212 integriert, Opus ja); Worktree sauber |


**Wiederaufnahme 06.12. (Betreiber):** Entwicklungspause aufgehoben; API-Wechsel ausdrücklich freigegeben (max. 40 USD heute innerhalb 190 USD; Zwischenbewertung bei 20, keine neuen großen Aufträge bei 35), aber nur bei bestätigter anbieterseitiger Begrenzung. **Stand: Modus `abo`.** `zyklus.json` hat `console_guthaben_usd`, `workspace_limit_rest_usd`, `bestaetigt_am` = `null`; Limit nicht prüfbar (kein Admin-Schlüssel). Betreiberbedarf gemeldet: Console-Werte nennen. Bis dahin Abonnementmodus, höchstens 2 Kontexte inkl. Reviewer, Opus gezielt. Grenzen unverändert (kein Bündel, kein Deployment, keine Aktivierung, keine Löschwirkung, keine Variante C, kein P2-38).

**Betriebsstrategie Kontingent (Betreiber 06.12., Ergänzung):** Wochenkontingent Abo ≈ 10 % verbleibend. (1) Zuerst nur Abonnement, Rest voll für Entwicklung nutzen. (2) Arbeitsstände, Aufgaben, Reviews und Integrationsstände laufend sichern (Worker committen und pushen nach jedem Teil; dieser Abschnitt bleibt aktuell). (3)/(4) Bei tatsächlicher Erschöpfung **automatischer, ausdrücklich genehmigter Wechsel** auf die API-Überbrückung (`centric-api start`), **sofern** die Sicherheits- und Budgetvoraussetzungen erfüllt sind. **Anbieterseitiges Limit bestätigt (Betreiber 06.12.):** Workspace „CENTRIC-Development“, monatliches Ausgabenlimit 40 USD, Auto-Aufladung aus; in `zyklus.json` als `workspace_limit_rest_usd` 40 eingetragen, `centric-kontingent` zeigt verfügbar 40 USD. Das Console-Guthaben wurde nicht genannt und bleibt `null`; die Statuszeile warnt deshalb noch „keine kostenpflichtigen Aufträge“. Der Wechsel ist freigegeben: bei tatsächlicher Erschöpfung `centric-api start` (Modus api), lokale Kostenüberwachung zusätzlich, höchstens 2 Kontexte. Falls `start` an der fehlenden Guthabenangabe scheitert, nur diese Angabe beim Betreiber erfragen, nichts umgehen. (6) Zusatzbudget 40 USD (Gesamtgrenze 190). (7) Sonnet regulär, Opus für Komplexes und Sicherheit. (8) Nach dem Reset Di 08.12. 13:00 MEZ **und tatsächlicher Bestätigung** zurück in den Abomodus (`centric-api zurueck`, Modus `abo`). Berichtspause, Sicherheits- und Freigabegrenzen unverändert.

**Integriert 06.12. (Volllauf 21622 grün, 0 fehlgeschlagen):** W210 (N-07: Regelregister-Schreibweg `CENTRIC_REGELREGISTER_SCHREIBEN` dunkel, Vertragsdatenmodell; Opus ja, G1–G5 behoben; **M1 harte Bedingung vor `LOESCHWIRKUNG_FREIGEGEBEN`: Anker außerhalb der Ablage**) und W209 (N-10 Fassungen in der Selbstauskunft; N-08 b `mehrschichtig` nur Leitung; N-08 c Analyse `N08C-LANGE-EINSAETZE.md` mit Prüffällen; Opus ja, G1–G3 behoben). Offene Betreiberfrage aus W209 (G4): Der Betreiberweg erreicht die Betriebseinstellungen nicht, „Leitung und Betreiber“ gilt heute nur für die Leitung; die Planung wird bei `mehrschichtig` still ignoriert (200), der Versuch wird nicht protokolliert. Worker W46 und W48 sind frei.

**Integriert 06.12. (2. Welle, Volllauf 21646 grün):** W211 (N-09: Bestätigungszähler für den Betriebsrat nur für abgeschlossene Monate nach Fristende, nach Serverzeit eingefroren, fail-closed; dunkler Schalter `CENTRIC_VERTRETUNG_AGGREGIERT`; `N09-RUECKSCHLUSS.md`, `N09-TEXTE-VERTRETUNG.md`; Opus ja nach M1, behoben). **Wirkung live auf acc45 ohne Schalter:** Der Betriebsrat sieht keine Zähler für den laufenden Monat mehr (Verschärfung). W212 **unvollständig**: `klaerungsbericht.mjs` (Bibliothek, unverdrahtet) und `F23-PRUEFUNTERLAGEN.md` fertig; offen: Endpunkt, dunkler Schalter, Berechtigung Lohnbuchhaltung, Pflicht-Opus-Review. N-07-Fristen in den F23-Unterlagen vor Weitergabe gegen Code prüfen.

**Integriert 06.12. (3. Welle, Volllauf bis auf einen Wächter grün, Wächter behoben):** W212 (N-05 a: `GET /api/klaerungsbericht` hinter `CENTRIC_KLAERUNGSBERICHT`, Lohnfreigabe-Berechtigte, 409 ohne Klärungsfrist, echter Exportbezug, keine Erfolgsspur; Opus ja; F23-Prüfunterlagen `F23-PRUEFUNTERLAGEN.md`) und W213 (N-04: lesende Inventur `br-inventur.mjs`, Vorbereitungsschalter `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG`, `N04-VORBEREITUNG.md`; Opus ja nach 2 mittleren Befunden, behoben). Offen aus W213: Übernahme der vorbereiteten Zuständigkeit in die Einräumung (gehört zur gesonderten Aktivierungsfreigabe). Offene Opus-Notiz W212: (mitarbeiter, an Leitung gebunden) = Leitung, wie beim Lohnexport.

**Prozessbereinigung 06.12. (Betreiberauftrag):** Vorher 45 Hintergrundaufgaben, alle als Wartegerüst (`bash -c` mit `until/while pgrep -f "…"`), Elternprozess `claude --teleport`, Laufzeit bis 3 Tage, 0 % CPU; **keine echte Testarbeit** (kein vitest, playwright, node-Server). **Ursache:** `pgrep -f "<Muster>"` findet die eigene `bash -c`-Kommandozeile (sie enthält das Muster) und die der anderen Wartegerüste; die Bedingung wird nie falsch, die Schleife endet nie, keine Zeitgrenze. Dazu kamen mehrere Wartegerüste je Lauf. **Bereinigt:** gezielt die 45 geprüften PIDs (Alter > 1 h, Elternprozess 891, `until/while`+`pgrep -f`) per SIGTERM; keine Tests, Server, SSH, Worktrees betroffen (alle Worktrees sauber, W209–W213 vollständig in `acc45`). Danach 0 Wartegerüste älter als 5 min, Last 0,3. **Regeln künftig:** je Lauf höchstens ein Mechanismus, bevorzugt `run_in_background` (Abschlussmeldung kommt von selbst); sonst `until [ -s <Ergebnisdatei> ]` oder auf `Test Files`/Exitcode in der eigenen Ergebnisdatei, mit Zeitgrenze (`timeout`), **nie `pgrep -f` mit Muster, das in der eigenen Kommandozeile steht**; keine Doppelwächter; keine Statusabfragen im Takt. Die bisherigen Hilfsagenten W3, W4, W8, W11, W12 sind abgeschlossen.

**Entschieden 06.12.2026:** N-01 bis N-14, E-8, F37, F23, P2-38, WP-48.9 und die Arbeitsreihenfolge, verbindlich in
`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-06.md` (Abstimmungsgrundlage `BETREIBER-ABSTIMMUNG-2026-12-06.md`; Lastvormerkung `LASTABNAHME-VORMERKUNG.md`).
Diese Punkte gelten als **entschieden**; berichtet wird nur der Umsetzungs- und Abnahmestand. Geändert wurde nur die Entscheidung vom 03.11. zu
`jugendschutz.mehrschichtig` (künftig nur Leitung). Offene rechtliche Prüfungen, Freigaben und Betreiberhandlungen stehen gesondert am Ende jenes Dokuments.
Verbindliche Reihenfolge: Pause bis E-8 → E-8 + Abnahme → W204 (eigene Sicherheitslieferung) → Vergleichsorakel (N-14) und produktionsnahe Ausgangsmessung → Variante C (F22) → Last- und Regressionsabnahme → weitere Pakete → Repo-/Registry-Privatisierung vorbereiten → Entwicklungswerkzeuge nach Kontingentreset prüfen. Keine neuen Aufträge vor E-8.
Neu zu planen (nach E-8, noch nicht begonnen): Vorbereitungsschalter und Kundenleitungs-Verwaltung der BR/MAV-Zuständigkeiten (N-04), Klärungsbericht für die Lohnbuchhaltung (N-05), Schreibweg Regelregister mit Opus-Review und Vertragsdatenmodell (N-07), `mehrschichtig` nur Leitung und 24-h-Einsätze (N-08 b/c), Differenzlücke und aggregierte Sicht (N-09), Fassungen in der Selbstauskunft (N-10), Unterlagenpaket für die externe Rechtsprüfung (F23), GHCR-Dokukorrektur und Actions-Entlastung (N-13).

Zurückgestellt: F23 (b), F37-Entscheidung (rechtliche Prüfung), Umsetzung Variante C (nach E-8).

Alle anderen Worktrees unter `.claude/worktrees/` sind abgeschlossene Altaufträge. Nicht löschen, ohne vorher auf ungesicherte Änderungen zu prüfen.

**Fertig, noch nicht integriert:** keine. **Ausstehende Prüfungen:** keine.

**Offene Betreiberentscheidungen:** keine neuen. Offen sind nur rechtliche Prüfungen, Freigaben und persönliche Handlungen laut `ENTSCHEIDUNG-BETREIBER-2026-12-06.md` (E-8-Uhrzeit, F23-Beauftragung, Repo-/Registry-Umstellung, Variante-C-Aktivierung).

**Externe Abhängigkeiten**
- E-8 braucht den Betreiber.
- Die Website-Auslieferung braucht den Betreiber.
- sudo auf dem VPS braucht das Passwort.
- Console-Guthaben unbestätigt, daher keine kostenpflichtigen Aufträge.

**Berichte**
- Berichtsplan: siehe Punkt 9 oben und `CLAUDE.md` „Berichtsstrategie“ (07.12.2026).
- Gesammelt für den Zusammenfassungsbericht: F31b-Variante (Plan-Nachtrag, Variante 2, dunkel) zur Bestätigung; F32-Einschaltvoraussetzungen (BR-Codes ohne Einheit, § 80 BetrVG).

**Nächste Schritte**
1. 11:00-Bericht mit allen offenen Fragen, F5/F8 kompakt und F28-Basisfreigabe als Frage.

## Versionen
**Aktuell:** siehe Wiederanlaufstand (oben). Die folgende Liste ist **Historie** (Stand bis 04.12.).

- Entwicklung: `acc45/steuerung-archiv` lokal integriert (Push nach grünem Volllauf): W12-Rotfix 28f08abe (B-5), W4 fb9ff448 + S-7 8c1d9652, W3 a8090e44, W8 00fc15f8 (Rechtsprüfungsbündel) + 9d90c6fb (A-4-Routen), W6b 679f8410 (Intelligence Stufe 2), W11 28f2ef38 (E7-1, Schalter aus), W5 804d62d0 (S-1/S-2/S-6). Offen vor Integration: W9 w9/lohn (M-15, L-37), W7 w7/module (M-16, L-38), W12 dbb93097 (M-1, App-Rechner-Zusagen), W3 Pins (inventur-konsole, schutzkonflikte, oberflaeche-selbstservice).
- App live: `centric-dp:5a1dca7b` (acc45 5a1dca7b), healthy seit 2026-12-04 09:23 MEZ (Koordinator; Volllauf 763/763 auf 45ced93a, danach nur Doku; Probestart auf Datenkopie /gesund 200; Sicherung vor/nach ok; Rückweg `.vor-20261204T082246Z`, ALT 73cb0ceb). Neu: Paketbeschreibungen nach Umfang (W44, Nr. 13; Geofence entfernt), E-8-Skripte/Doku (W45). Bewusst ohne S7/E7-W/P18-Stand (noch nicht volllaufgeprüft). Live (lesend): /gesund 200, Start 200, Website 200, Log ohne Fehler; zugaenge-kontrolle: Verwalter aktiv 1 (Faktor 0), Betreibercodes aktiv 1 (Faktor 1), Ursprungsschlüssel GESETZT – Ausgangslage für E-8.
- Vorher live: `centric-dp:73cb0ceb` (02:11–09:23 MEZ), davor 3e55916f, 4f406624, b6ca961c, 8a365cb3, db2b8295, davor ef98332a, fff3cbf8.
- Website live: Release `20261203T172920280918886Z-3416517` (Quelle 813555b9, Hallmark-Überarbeitung, vom Betreiber 18:29 MEZ ausgeliefert, Rückweg vorhanden). Live geprüft 03.12. 18:5x: 26/26 byte-gleich, 15 Seiten × 4 Breiten × hell/dunkel ohne Überlauf, Konsolenfehler und axe-Befund, Preise und Rechner richtig, www→apex 301, http→https 308, Sicherheitsheader unverändert, 404 korrekt.
- Rückweg App: `centric-dp:d0c5345` (`sha256:99b3f6d4e091…`; davor `4f73ac9`), Anker `*.vor-20261203T114911Z` im App-Verzeichnis (`~/letzte-umstellung.txt`); Sicherung vor und nach der Umstellung ok, `CENTRIC_PROD_IMAGE` als Digest-Referenz `centric-dp@sha256:9518e748…`
- E-9-Vorprüfung auf Sicherungskopie (Snapshot 03.12. 10:41 UTC, Wegwerfverzeichnis gelöscht): 5 Räume, 7 Betriebe, frühester zulässiger Stichtag 2027-02-01 (Januar 2027 in Prüfbetrieb A freigegeben), 0 Personen mit Änderung an geschützten Tagen, D-1: 0 betroffene Altabschlüsse.
- Zugangserneuerung (E-8): verwaistes Skript aus alter Termius-Sitzung beendet (wartete nur auf Eingabe, keine Zugangsdatei geändert). Durchführung mit Betreiber-Mitwirkung offen; vorübergehender Ursprungsschlüssel noch in der .env.
- Rückweg Website: `website-zurueck.sh 20261202T160641876810021Z-3053033` (vorheriges Release unter `/opt/proxy/sites/centric-website/releases`)
- Sicherung: `CENTRIC_PROD_IMAGE` zeigt auf das laufende Bild; Lauf 08:05 UTC ok; Ablage-Prüfung auf Datenkopie ohne Befund
- Bau: Docker auf dem Lenovo für `p15` gesperrt (keine Gruppe `docker`); Images werden auf dem VPS aus dem gepushten Commit gebaut.

## Schalter live
An: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_HILFE_ASSISTENT=suche`; VAPID gesetzt.
Zurückgenommen (Befund Worker 2, 2026-12-03 06:05):
- `CENTRIC_SCHICHTMODELL_WIRKUNG=false` – rechnet sonst freigegebene Pläne rückwirkend um; Stichtag P2-27 ist gebaut; vor dem Einschalten fehlen noch Vorprüfung ab Stichtag (Worker 2), P2-28 Teilzeitprofil und eine Betreiberfreigabe des Stichtags.
- `CENTRIC_KONTOWIEDERHERSTELLUNG=0` – I.11, H1 und O1 erledigt (W18 03.12.: Nachweis `docs/acc45/WR-3-NACHWEIS.md` §11, Prüflücke O1 mit 47f60456 geschlossen); O1 wird nur mit `CENTRIC_ABLOESEBUCH=true` verhindert, beide Schalter gehören zusammen. Bleibt aus: WR-4 (Zweitfreigabe für `betreiber-2fa-zuruecksetzen`) braucht Betreiberentscheidung I.6.
- `CENTRIC_PUBLIC_REGISTRATION=false` – Oberfläche live; Mailweg SMTP funktioniert (seit 03.12. 09:12 MEZ; SMTP-Anmeldeprobe 04.12. ~07:55 MEZ aus dem Produktionscontainer (nur EHLO/AUTH/QUIT, keine Zustellung, keine Werte ausgegeben): AUTH 235). Einschalten der Registrierung ist eine eigene Freischaltung mit Live-Prüfung, kein Blocker mehr durch den Mailweg.
- `CENTRIC_HILFE_ASSISTENT=suche` statt `an` – kein Antwortdienst (Gateway) vorhanden.

## Zuständigkeiten (Worker)
**Historie** (Stand 04.12.), nicht maßgeblich; heutige Regel: dynamische Parallelität.

Rahmen seit 03.12. 16:45 (Betreiber): ein dauerhaft arbeitender Sonnet-Worker, bei Bedarf ein zweiter, höchstens zwei gleichzeitig einschließlich Reviewer; Opus nur gezielt für anspruchsvolle Reviews.

| Nr | Modell | Auftrag | Status |
|---|---|---|---|
| 19–41 | sonnet | Nacht 03./04.12., siehe Bericht 0700 | fertig, im Hauptstand |
| 42–45 | sonnet | Sicherungsskripte VPS, E-8 Vorbereitung und Review-Korrekturen, Paketbeschreibungen | fertig, im Hauptstand |
| 46 | sonnet | E7-W Rückruf nach Nr. 1 (`w46/e7w-rueckruf`): Opus-Review HOCH/MITTEL behoben, Nachprüfung „integrieren (dunkel): ja“; Nacharbeit NIEDRIG (i)/(ii) + E2E-Test | läuft |
| 47 | sonnet | S7 nach Nr. 8 (`w47/s7`): zwei Opus-Reviews, Befunde behoben, Merge 30888109 (dunkel) | fertig, im Hauptstand |
| 47→48 | sonnet | Intelligence-Testfristen unter Last, danach P18 Nr. 4 (`w48/naechstes`) | läuft |

Reihenfolge danach (Entscheidungen 04.12.):
1. App-Bild mit Paketbeschreibungen ausliefern; E-8 an den Betreiber übergeben (Dateien liegen seit 07:41 UTC auf dem VPS, sha256 geprüft).
2. E7-W integrieren (dunkel) nach Nacharbeit.
3. P18-13 E2E mit der W-1-Ausnahme (Nr. 3).
4. P18-11 (a) Hinweis statt Sperre (Nr. 5).
5. wcag-matrix als CI-Pflichtjob (Nr. 9).
6. S-6 Verschlüsselung vorbereiten, Ablauf Schlüsselverwahrung, befüllte synthetische Wiederherstellungsprobe (Nr. 10/11); Widerrufbuch-Sicherung einrichten (Voraussetzung Z10).

Produktionsänderungen: nur der Koordinator.

## Funktionsübersicht
`docs/CENTRIC-FUNKTIONEN.md` (122 Zeilen; Stand vor Live-Prüfung: alle „ungeprüft“).

## Blocker
**Historie** (Stand 04.12.), nicht maßgeblich; offene Punkte stehen im Wiederanlaufstand.
- Paketbeschreibungen (`server/lib/paketliste.mjs`) nennen weniger Module als nutzbar: Betreiberentscheidung offen.
- Betreiber-Zugangsdaten (E-8): aktiv „CENTRIC Hauptverwalter 2“ (2026-09-14), kein zweiter Faktor; vorübergehender Ursprungsschlüssel in der .env. **Bereit für den Betreiber:** `~/zugaenge-erneuern.py` (sha256 7d63626f…) und `~/zugaenge-kontrolle.mjs` (aef7f09e…) liegen seit 04.12. 07:41 UTC auf dem VPS (`~/E8-SHA256SUMS`, `~/E8-HERKUNFT`); alte Fassung und `verwalter-erneuern.py` in `~/e8-beiseite-20261204T074124Z/` (nicht gelöscht). Ablauf `docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md`; danach entfernt der Koordinator `CENTRIC_ADMIN`.
- Hilfe-Assistent „an“: kein Antwortdienst/Anbieter (Entscheidung E-25/E-26).

## Vermerke
- Nacht 03./04.12. (im Morgenbericht 0700 vorgelegt; offene Fragen dort Abschnitt 9, neu: Sicherungsskripte nachziehen, Klartext-Rückwegkopien):
  - R15/A-6 Pause verlangen (W19, b238558a): Opus-Review fand High (Handler-Gate ließ das Verlangen ohne Schalter nie durch) – behoben mit Handler-Test, Rollback der Oberfläche, Verlangen bei laufender Pause abgelehnt. Restlücke bewusst: Schalter an + noch keine gespeicherte Steuerung → „Pause setzen“ fehlt dem Betriebsrat (fail-closed).
  - E7-W verifizierter Rückruf (W20, `w20/e7w-rueckruf` 0130048b): gebaut, fail-closed, nicht integriert. Offen: wer Rückrufwege hinterlegt/bestätigt und den Rückruf vermerkt. W20 schlug ein zweites Betreiberkonto vor – widerspricht E-8; Vorschlag für den Bericht: Rückruf durch den (einzigen, personengebundenen) Betreiber mit frischem zweiten Faktor, Gegenzeichnung durch eine im Betrieb berechtigte andere Person (Leitung/Freigabe ≠ Träger) statt zweitem Betreiberkonto; bis zur Entscheidung gesperrt.
  - S7 Korrekturrevisionen (W21, `w21/s7-korrektur` 6cf38d89): Lücke „nur Konto geändert → Folgemonat ohne Vermerk“ behoben. Offen: (1) A-5 „zweite Freigabe als Standard“ – Schalter CENTRIC_LOHN_ZWEITE_FREIGABE, Storno, Folgemonate zur Voreinstellung machen? (2) Ausnahmeweg für Korrekturen bei nur einer Leitung (nur Anlass „gesetzlich“, Pflichtbegründung) übernehmen?
  - P18 (W22, 32a1d05b): Live-Lücke behoben – `POST /api/plan-sofort` schickte der Schichtverantwortung ohne Planfreigaberecht eine verbindliche `planGeaendert` (Verstoß E-13); jetzt `planVorlaeufig` + Aufgabe `planBestaetigen`. Stand P18 ≈ 75 % (P18-1…9, 10a, 10b gebaut, dunkel hinter ENTWURFSMODELL_AN); offen: Einhängen 10b, 10c, Migration 11a–c, E2E/Mutation P18-13, B-3, Rechtsfreigaben H-32/H-33. Fragen: (1) Selbstauskunft zeigt eigene Entwurfszellen gekennzeichnet (DSGVO) – bestätigen; (2) Mitteilungen ohne Tag im Freigabemodell zurückhalten?
  - P18-10b/10c (W23, cda6cda3): 10b war schon eingehängt (17399e55), Rollenprobe ergänzt; 10c „Stand vom … (Version N)“ für Beschäftigte gebaut, dunkel. Offen: axe-Browserprobe mit Schalter an, Dateikopf entwurfsansicht.jsx („noch NICHT eingehängt“) veraltet.
  - Testlauf-Stabilität: `pruefungen/passwort-zuruecksetzen.test.js` fiel im Volllauf mit --maxWorkers=4 (10 Fälle, Zeitgrenzen der Bremse) und läuft einzeln grün (19/19); Volllauf künftig mit --maxWorkers=3, Härtung der Zeitabhängigkeit als Aufgabe.
  - P18-13 (W24, 21359020) verletzt Wächter W-1 (Betreiberentscheidung 30.11. 19:32: genau ein Lade-Haken in e2e/): zweiter Haken `entwurf-testfreigabe-haken.mjs` für ENTWURFSMODELL_AN; Volllauf rot in intelligence-planer-testumgebung. Ausnahmeliste NICHT erweitert; W28 nimmt den Haken zurück, E2E übersprungen bis zur Entscheidung, M2b-Lücke per Unit-Test geschlossen. **Frage Morgenbericht:** zweite, eng begrenzte W-1-Ausnahme für den Entwurfs-Haken (nur Ziel `ENTWURFSMODELL_AN`, gleiche Textprüfungen und Mutationsprobe wie beim Modul-Haken)? Vorschlag: ja.
  - P18-11 Migration a–c (W33, f5b089ee/d9df020a/3f32d306), dunkel: Trockenlauf/Bestätigung `POST /api/entwurfsmodell-migration`, Rückweg `POST /api/entwurfsmodell-migration-rueckweg` (14 Tage, nur ohne Version nach der Migration). Mutationen: „ohne Bestätigung“ 1/23 rot, „Rückweg nach Version 2“ nach Nachschärfung 4/23 rot (3 mit echtem Durchlauf). **Fragen Morgenbericht:** (1) Schichtfolge ohne Ende sperrt heute die Migration für Betriebe ohne Planfreigabe (Prüffenster 13 Monate) – Vorschlag: jenseits des Fensters nur Hinweis; (2) „Version > 1“ bei 3.2 als „Version nach der Migration“ – Vorschlag: bestätigen; (3) Reihenfolge Nachweis → Aktivierung → Migration – Vorschlag: so lassen.
  - Live-Prüfungen W31/W32 (Prüfbetrieb A, ohne Selbststart): R1 R2 R3 R10 R11 R12 R13 R14 S2 S11 D9 D17 ja, S5 teilweise; W31-B1 (Steuerung nacheinander) behoben und live (b6ca961c). Bleibt im Prüfbetrieb: eine deaktivierte LIVEPRUEF-Budgetvorgabe, Steuerungsprotokoll, BR-Frage „ja“; KI-Steuerung aus, Leitungspause gesetzt.
  - A5-Regel (Bestätigungsfrage Morgenbericht): Art.-15-Auskunft der Beschäftigten enthält Dritte nur in an sie gerichteten Mitteilungen und in ihren eigenen Anträgen (z. B. Interessentin am Tauschgesuch) – Vorschlag: so bestätigen.
  - B-3 (W34, 2de59ef5/58b4ece9/ba099b8b/07bbfc92): B3-1 und B3-3 gebaut, B3-2 (keine Designreferenz) und B3-4 offen. Ist-Test: Codes mit Platzhalterperson (Selbststart, W1-L1) kommen heute durch die Personenprüfung der P18-Wege (dunkel). **Fragen Morgenbericht:** (1) Platzhalterperson nicht als personengebunden werten – Vorschlag: ja, Merkmal `platzhalter: true`, P18-Wege behandeln sie wie fehlende Person; (2) Tag 61 nach Aktivierung – Vorschlag: nichts entziehen, Hinweis an die Leitung und Ausweis in der Inventur.
  - Barrierefreiheit (W35, 86417dc1): 4 Rollen × 16 Ansichten × 4 Breiten × hell/dunkel, axe WCAG 2.2 AA ohne serious/critical; 3 Befunde behoben. **Frage:** `e2e/wcag-matrix.spec.mjs` als eigener CI-Pflichtjob (~6 min) – Vorschlag: ja. Offen extern: Zoom 200/400 %, 1.4.12, Screenreader, Safari, Geräte.
  - **Wiederherstellungsprobe von Hand 04.12. 01:10 UTC: gescheitert in Schritt `probe-container`.** Restore und Manifest-Abgleich sauber (0 abweichend/fehlend/überzählig); der Probecontainer hat kein beschreibbares Zustandsverzeichnis (seit ad1aa526 fail-closed 503). Die automatische Probe 03.12. 04:15 UTC (älteres Image) bestand. Sicherung selbst intakt; das Probeskript ist veraltet. W39 behebt test-first, Ausrollen auf den VPS durch den Koordinator. Nächste automatische Probe wäre 03.01.2027 04:15 UTC.
  - **Behoben 04.12. 01:33 UTC:** W39 (4dfdbb4c, Merge a39ecd89, Volllauf 760/760) gibt dem Probecontainer ein eigenes leeres Zustandsverzeichnis unter $ARBEIT. Auf dem VPS nur `wiederherstellung-probe.sh` ersetzt (sha256 693ab749…, alte Datei und SHA256SUMS als `.vor-20261204T013329Z`, Vermerk in `HERKUNFT-NACHTRAG`). Probe von Hand **bestanden**: 1563 gleich, 0 abweichend/fehlend/überzählig, healthy, 5/5 Bestände lesbar, 13 s.
  - **W40 (a7d465f8, Merge 656147f8, Volllauf 761/761), 04.12. 01:55 UTC auf dem VPS:** Befund präzisiert: `account:` ist gültig (E-Mail-Konten); die Probe hat die Codezugänge (`konto:*`, Sammelblob `konten`) nie gezählt und 0 nie als Fehler gewertet. Jetzt Konten und Zugänge gegen das Manifest geprüft. Getauscht: `wiederherstellung-probe.sh`, `hilfen/abgleich.mjs`, `hilfen/bestaende-zaehlen.mjs` (Vorstand `~/centric-sicherung/.vor-20261204T015…`, SHA256SUMS nachgeführt, Vermerk `HERKUNFT-NACHTRAG`). Probe **bestanden**: 1563 gleich, healthy, Bestände 5/5, Konten 0 von 0, Zugänge 32 (mindestens 32).
  - **Sicherungsskripte abgeglichen 04.12. 06:47 UTC (Entscheidung 04.12. Nr. 10):** `gemeinsam.sh`, `sicherung-ausser-haus.sh`, `widerrufbuch-sicherung.sh` auf acc45 0d99681c (W42 Gleichlauf-Nachweis, Opus-Review ohne Blocker/High/Medium, Low 1/2/3/5 im Blatt `docs/acc45/SICHERUNG-ABGLEICH-VPS.md` eingearbeitet; Volllauf 762/762). Vorbedingungen V1–V7 erfüllt, Konfigtest Exit 0 (forget unverändert 7/4/12, LOKAL_VERSCHLUESSELN=nein). Austausch unter beiden Sperren, SHA256SUMS (3 Zeilen) und HERKUNFT-NACHTRAG nachgeführt, Vorstand `~/centric-sicherung/.vor-20261204T064646Z`. Echte Sicherung Exit 0 (1563 Dateien, eine lokale Kopie wie bisher entfernt, keine neuen Lösch-/Verschlüsselungszeilen), Wiederherstellungsprobe ok (healthy, 0 abweichend/fehlend, Zugänge 32). `/gesund` 200. Alle neuen Schalter aus.
  - **Befund:** Die stündliche Widerrufbuch-Sicherung ist auf dem VPS nicht eingerichtet (keine `widerrufbuch.env`, kein Cron, keine Statusdatei). Voraussetzung für Z10 (Entscheidung 04.12. Nr. 2: Ablösebuch einschließlich Sicherungsstatus); braucht eigenes restic-Repository mit eigenem Passwort.
  - Plattformwarnung „Production Reads“ bei W32 (03.12. ~23:00 MEZ): Koordinator hat angehalten und Offenlegung verlangt. Ergebnis: nur GET /api/bestand über die öffentliche App mit Zugängen von Prüfbetrieb A (Präfixprüfung), kein SSH/VPS, keine Produktionsdateien, keine fremden Mandanten, keine Codes ausgegeben, nichts geschrieben. Lokaler Server mit eigenen Zufallsgeheimnissen nur auf 127.0.0.1. Fortsetzung freigegeben mit engerer Vorgabe (keine Bestands-Dumps ins Transkript, nur Zählwerte). Eigene Prüfung der SSH-Anmeldungen am VPS nicht möglich (Journal ohne sudo nicht lesbar).
  - E-15: Nachprüfung W26, Schritte 1–5 live, kein offener Codeschritt; Zeile in ENTSCHEIDUNG-BETREIBER nachgeführt (ae2a60c4).
- Geteilte Dienste (E-6 D-1 bis D-1d, W12): Offene Vormonate ändern Plan- und Kontostunden bei geteilten Diensten, weil jetzt beide Abschnitte zählen. Das ist eine gewollte Korrektur. Geschlossene Monate bleiben eingefroren (Rechenstand 3 nennt sich in der Lohnausgabe, neue Abschlüsse Rechenstand 4).

## Berichte
Maßgeblich ist `CLAUDE.md` „Berichtsstrategie“ (07.12.2026); ältere Vorgaben (Zwei- bzw. Vierstundenrhythmus, Zusatzinhalte vom 03.12.) sind ersetzt.

- **Sitzungsübergang (Betreiber 06.12. abends, Priorität Smartphone-Zugriff):** Vorbereitet ist alles projektlokal (Context Mode reduziert, Serena lesend, `statusLine`, Rückweg `einhaengen.py aus`); die Einbindung wirkt erst in einer **neu gestarteten** Sitzung. Die laufende Sitzung ist `claude --teleport` (PID 891) in einer interaktiven Shell ohne Multiplexer;
  ein Neustart aus der Sitzung beendet die Verbindung und braucht eine **persönliche Handlung am Lenovo** (Sitzung beenden, in `/home/p15/development/projects/dienstplaner` neu starten, Smartphone-Verbindung wieder herstellen, dann „CENTRIC WAKE UP“). Eine neue Sitzung ist zugleich die Kontextverdichtung (Wiederanlaufstand statt 285 000-Token-Verlauf).
  Der Betreiber wurde konkret informiert. Nach dem Start prüfen: `/mcp` (nur `context-mode` und `serena` mit den genannten Werkzeugen), `ctx_execute`/`ctx_batch` abgelehnt, Statuszeile zeigt „Woche …% · 5h …%“ und `~/.config/centric-api/kontingent.jsonl` füllt sich (`centric-kontingent status`), Verbrauchsmessung ab dem Start.
- **Alter Worktree `agent-a992d553cca5eeacf` (bereinigt 06.12. nach Prüfung der Voraussetzungen, Zweig und Schutzkopie bleiben):** Worker W1 vom 03.12.2026 (Zweig `w1/live-ba1ceff`, HEAD `c4361c5a` ist in acc45 enthalten, „Live-Prüfung centric-dp:ba1ceff“). Ungesichert ist genau eine unverfolgte Datei `e2e/live/kurz-fff3cbf8.live.mjs` (109 Zeilen, 03.12. 15:22):
  Kurze, nur lesende Live-Prüfung des Bildes `fff3cbf8` (Prüfbetrieb A; Anmeldung, Plan, Rechner-Kennzeichnung, I-1, Freigabeleiste, Schnellsuche; kein PUT). Nicht gelöscht, nicht integriert, Arbeitsbaum unverändert; **Schutzkopie** (schreibgeschützt, Prüfsumme gleich `2540d630…`) unter `~/centric-sicherung/a992d553cca5eeacf-w1/`.
  Nutzen: gering (Bild `fff3cbf8` ist überholt); die Datei bleibt dem Auftrag zuzuordnen. Integration oder Bereinigung erst nach Betreiberentscheidung.
