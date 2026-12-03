# CENTRIC – Betreiberauftrag vom 3. Dezember 2026 (persistente Fassung)

Verdichtete, inhaltlich vollständige Fassung des im Gespräch erteilten Auftrags „CENTRIC – Vollständige Veröffentlichung, Live-Prüfung und Fertigstellung“.
Maßgeblich ist der Originaltext im Gespräch vom 2026-12-03; spätere ausdrückliche Anweisungen des Betreibers ändern den betroffenen Punkt.

## 1. Ziel und Reihenfolge
Vollständige, nutzbare Anwendung auf dem IONOS-VPS: Website, App, Betreiberbereich, alle Branchenmodule, alle vorhandenen Funktionen, vorgegebenes Design.
1. Gesamtstand zusammenführen, fehlende Implementierungen und technische Aktivierungen erledigen, auf den echten Adressen veröffentlichen (fertige Verbesserungen schon zwischendurch).
2. Danach die gesamte Anwendung live prüfen (Funktionen, Datenflüsse, Rollen, Bedienung, Design, Sicherheit, Barrierefreiheit, Leistung, Betrieb).
3. Bestätigte Fehler reparieren, ausliefern, live nachprüfen; fehlende Teile vereinbarter Funktionen fertigstellen.
4. Selbstständig weiterarbeiten bis zum nachweisbaren Abschluss. Build, Healthcheck oder sichtbare Schaltfläche sind kein Fertigstellungsnachweis.
Fehlt für eine Funktion ein externer Zugang: übrigen Stand trotzdem ausliefern und prüfen; die Funktion bleibt sichtbar unvollständig.

## 2. Steuerung und Autonomie
- Ersetzt frühere Masterprompts, Mandate, selbstgebaute Prozesse und allgemeine Freigabevorbehalte für die hier autorisierte Arbeit.
- Keine eigenen Skills/Orchestrierungen (CENTRIC-Lean-Delivery, Kordant, idea-to-app, Lease/Dauerlauf, alte Masterprompts). Kein Codex, auch nicht indirekt.
- Fachanforderungen, Quelltexte, Sicherheit, Betriebsinfos, sinnvolle Tests bleiben. Historische Prozessdokumente sind nur Information. CI-relevante Altwerkzeuge erfüllen nur ihre technische Aufgabe.
- Kein weiterer Reset, keine flächendeckende Branch-Bereinigung, keine eigene Agentenplattform.
- Autorisiert ohne Rückfrage: Code lesen/ändern/testen, Funktionen vervollständigen und aktivieren; Lenovo-Werkzeuge und native Agenten; Branches/Worktrees/Commits/Pushes/PRs und Merges im Rahmen geltender Rechte;
  über SSH Images bereitstellen, Konfiguration für vereinbarte Funktionen anpassen, sichern, ausliefern, Container neu erstellen, zurückrollen; live prüfen, reparieren, erneut ausliefern; Agentenzahl/Modelle anpassen.
- Rückfrage nur bei echtem Fehlen (Anmeldecode, Zugang, neue laufende Kosten, Preis-/Vertragsentscheidung, rechtliche Betreiberentscheidung, irreversibles Löschen echter Nutzerdaten): gebündelt, mit Empfehlung, übrige Arbeit läuft weiter.
- Keine Plattform-/Zugriffsbeschränkung umgehen, keine Reviews fälschen, keine Zugriffskontrolle schwächen. Konkreten Schritt und kleinste Betreiberhandlung benennen.

## 3. Umgebung (letzter bekannter Stand)
Lenovo P15 (WSL2 Ubuntu, `p15`, `DESKTOP-TO0I59E`, 48 GB/14 CPU für WSL); Repo `rinats-png/dienstplaner`, Checkout `/home/p15/development/projects/dienstplaner`, Worktrees `/home/p15/development/worktrees`;
VPS `centric-vps` (`admin`, `srv-prod-01`), Produktion `/opt/apps/centric-dienstplanung` (`centric-dp-web`), Caddy `/opt/proxy` (`caddy`); live `centric-dp:053e668` über `compose.override.yml`.
Node 22 für CENTRIC; Werkzeuge mit anderen Anforderungen in getrennter Runtime; kein Tool verändert Produktruntime oder Lockfile nebenbei. Nicht auf ältere Stände zurückgehen.

## 4. „Alle Funktionen online“
Funktionsübersicht aus Routen, Navigation, Handlern, Modulregister, Schaltern, Fachanforderungen und relevanter nicht integrierter Arbeit; je Funktion: implementiert, integriert, im Image,
produktiv konfiguriert, für die Rolle erreichbar, live geprüft, Ergebnis, Blocker („ungeprüft“ ist eigener Zustand). Bereiche: Website; Anmeldung/Registrierung/Selbststart/Demo/Betreiber/2FA/Wiederherstellung/Verwaltung;
Planung (Monat/Jahr, Schichtfolgen, Kontimodelle, Bereitschaft, offene Schichten, Tausch, Wünsche, Anträge, Abwesenheiten); Personal, Qualifikationen, Nachweise, Einarbeitung, Betriebsmittel, Bereiche,
Anlagen, Maschinenqualifikationen, Branchenmasken; alle 12 Module und 4 Pakete; Arbeitszeitprüfung, Besetzung, Belastung, Planer, Intelligence, Assistenz; Speichern, Teilspeicherung, Monats-/segmentweiser Abschluss,
Import/Export, Leistungsnachweise, Lohn/Abrechnung; Dienstbuch, Schwarzes Brett, Übergaben, Benachrichtigungen, Hilfe, Handbuch, Einstellungen, reduzierte Bewegung, Mobil, PWA; Datenschutz, Datenmitnahme, Sicherung/Wiederherstellung, Betriebsanzeigen.
Kein stilles Reduzieren auf MVP; neue Ideen außerhalb des Umfangs nur notieren.
Schalter technisch vollständig aktivieren (Compose-Übergabe, laufender Container, Paket-/Betriebseinstellungen): `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_PUBLIC_REGISTRATION`, `CENTRIC_TEILSPEICHERUNG`,
`CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_SCHICHTMODELL_WIRKUNG` = `true`; `CENTRIC_HILFE_ASSISTENT=an`; `CENTRIC_KONTOWIEDERHERSTELLUNG=1`.
Rechte und Mandantengrenzen bleiben; keine erfundene Abnahme, Mitbestimmung, Buchung oder Zahlung. Nicht blind aktivieren: `CENTRIC_KETTE_AUS`, automatische Löschläufe, endgültige Archivlöschung, automatische Paketbuchungen (Entscheidung vorbereiten).
Mail bevorzugt über vorhandenen SMTP-Zugang (z. B. IONOS-Postfach), kein eigener Mailserver; Zustellung real nachweisen. VAPID-Schlüssel bei Fehlen selbst erzeugen und sicher hinterlegen. Externe KI nur mit vorhandenem autorisiertem Zugang.

## 5. Auslieferung
Selbst per SSH. Je Umstellung: gesicherter Quellcommit, Build und kritische Pfade prüfen; Image bevorzugt auf dem Lenovo bauen und übertragen; laufendes Vorgängerimage und Compose (inkl. `compose.override.yml`) ermitteln,
konsistente Sicherung und Rückweg unmittelbar davor; bei Datenformatwechsel Probe auf isolierter Kopie; genau den Dienst umstellen, Container/Routen/Assets/Version am Ziel belegen; bei Fehler gezielt reparieren oder zurückrollen.
Volltest und Gesamtaudit sind keine Vorbedingung der ersten Veröffentlichung; nachgewiesener schwerer Schaden wird nicht ausgeliefert.
Nur ein Verantwortlicher für Produktionsänderungen (Koordinator oder beauftragter Release-Agent). Backups/andere Dienste bleiben. Image-ID ≠ Registry-Digest. Rückweg auf das wirklich vorher laufende Image;
`zustand/`, Schlüsselepochen und gesperrte Schlüssel nie blind zurücksetzen; `CENTRIC_PFEFFER` nicht ändern. Secrets nie in Chat/Logs/Berichte/Git/externe Dienste; früher veröffentlichte Authenticator-Geheimnisse nicht als Automationszugang.
GitHub und Serverstand nachvollziehbar halten; keine Rulesets ändern, keine Prüferanforderung umgehen; direktes SSH-Deployment eines gesicherten Quellstands ist beauftragt; alte Release-PRs nicht reaktivieren.

## 6. Agenten
Start: sechs Worker + Koordinator (native Subagenten, Worktree für Schreibarbeit). Rollen: 1 Auslieferung/Laufzeit, 2 Server/Fachfunktionen, 3 App/Bedienbarkeit, 4 Design/Website, 5 Integrationen, 6 Vollständigkeit/gezielte Prüfung.
Delegation mit Ziel, Dateien, Ausgangscommit, Schreibbereich, Ergebnis, Nachweis; ein Schreiber je gemeinsamer Datei (App.jsx, Navigation, Modulregister, package.json, Lockfiles, Tokens); Ergebnis mit Commit, Prüfung, Restproblemen.
Unteragenten zählen zum Budget.

## 7. Modelle
Opus: Koordination, schwierige Integration, Auth/Mandanten/Krypto/Migrationen/Architektur. Sonnet: normale Implementierung, Tests, Browser. Haiku: begrenzte Suche/Zusammenfassung, nie alleinige Verantwortung für Sicherheit/Daten/Release.
Nach zwei ergebnislosen Versuchen Hypothese, Werkzeug oder Modell wechseln. Keine neuen Verträge/Kostenoptionen still aktivieren.

## 8. Ressourcen
CPU, RAM, Swap, I/O, Platte, Browser-/Testprozesse messen; Test-/Browser-Parallelität begrenzen; keine sechs identischen Volltests; keine Lasttests auf der Produktion.
Alle zwei Stunden Workerzahl prüfen; +1 (höchstens +2) nur bei unabhängiger Arbeit, Reserve (≥ ~8 GiB frei, kein anhaltender Swap, keine Sättigung), Quote, mithaltender Integration und benanntem Auftrag; sonst halten oder reduzieren.

## 9. Externe Werkzeuge
Passend und kostenlos projektbezogen nutzbar nach kurzer Prüfung (Anleitung, Lizenz, Runtime, Hooks, Datenflüsse), Version und Zweck festhalten, keine Pflicht-Installation vor dem Deployment:
Ponytail, ECC (selektiv, ohne Codex-Befehle), Graphify (code-only), Ponytail–Graphify (CLI-Kompatibilität prüfen), Elephant-Goldfish-Model, Modern Web Guidance, Serena, Context7 (keine vertraulichen Inhalte), Repomix,
Playwright, Agent Browser, Playwright MCP, Apple Design (Emil Kowalski), Hallmark, Taste Skill, axe-core, fast-check, MSW, dependency-cruiser, Storybook (optional), Promptfoo (nur echte KI-Funktionen),
Claude-Mem (nur neuer Kontext), Context Mode (eigene Node-Runtime ≥ 24.15), RTK, ccusage, Vercel Skills.
Nicht als Steuerung aktivieren: Harness² (nur Methodik), Superpowers, Ralph (beide), Beads, Graphiti, GitNexus (Noncommercial-Lizenz), Cloudflare Skills, T3 Code, Hobstack.
Werkzeuge haben keine Entscheidungsgewalt; keine doppelten Hook-/Memory-Schichten; keine Secrets/Personaldaten indexieren.

## 10. Live-Prüfung nach der Veröffentlichung
Reale Adressen und Backend, eigene erkennbare Prüfbetriebe/Testkonten mit erfundenen Daten. Je Funktion Hauptablauf, Fehler- und Berechtigungsfälle; speichern–neu laden–lesen.
Schwerpunkte: Anmeldung/Sitzungen/TOTP/Wiederherstellung/Rollen; Mandantenisolation, direkte API, CSRF/Origin, Fehlerausgaben; alle Bereiche/Module/Masken/Pakete; Planungsregeln, Zeitzonen, Sommerzeit, Monats-/Jahresgrenzen;
Konflikte, Dauerhaftigkeit, Import/Export, Abschluss; reale Mail-/Push-Flüsse mit autorisierten Testempfängern; PWA/Service Worker/Cache/Mobil/Offline; Browserfehler, Assets, Lade-/Leer-/Fehlerzustände;
Sicherung/Wiederherstellung auf Kopien, Ressourcen, Logs, Neustart. Gefährliche Tests nur auf isolierten Kopien. Playwright reproduzierbar, Agent Browser explorativ, mehrere Browser/Größen; Übersprungenes bleibt sichtbar.
Fehlerfolge: reproduzieren, Ursache, Reparatur, Regression, ausliefern, live nachprüfen, Beleg (Route, Rolle, Commit/Image, Ergebnis). Tests nur bei belegtem Grund ändern, nie entschärfen.

## 11. Design
Verbindliche Referenz: „CENTRIC _ Neues Design.html“ und „CENTRIC _ Neues Design(1).html“ (je 47 Ansichten, Hell/Dunkel selbst prüfen). Fehlen sie, einmal konkreten Pfad/Upload benennen; keine Designübereinstimmung behaupten.
Ansichten gezielt entpacken, Routen/Rollen zuordnen, vorhandene Komponenten weiterverwenden, Layout/Navigation/Typografie/Farben/Abstände/Tabellen/Formulare/Modals/Zustände/Mobil vereinheitlichen; Website übernimmt die Identität.
Live-Screenshots bei passenden Größen mit stabilen Daten vergleichen (Hell/Dunkel, Desktop/Mobil, Leer-/Fehlerzustände); keine statischen Attrappen, keine Mockdaten in echten Betrieben; Mischdesign bleibt Befund.
Apple-Design-Skill (Kowalski) nur ergänzend (Rückmeldung, Übergänge, Gesten, Typografie, Bewegung); CENTRIC-Vorlagen bestimmen das Aussehen. Tastatur, Fokus, Kontrast, Zoom, Beschriftung, Touch, `prefers-reduced-motion` prüfen.

## 12. Kontinuität
Dieser Auftrag liegt in `docs/CENTRIC-AUFTRAG.md` (Verweis in `CLAUDE.md`); kompakter Stand in `docs/CENTRIC-STAND.md` (Commits/Image, Funktionsübersicht, Zuständigkeiten, nächste Aufgaben, Blocker, letzter Bericht).
Vor Kompaktierung/Sitzungswechsel Ergebnisse und Zuständigkeiten sichern; danach tatsächliche Worker abgleichen. Native Fortsetzung (`/goal`) nur, wenn tatsächlich aktiviert; keine `claude -p`-Schleife.
Remote Control bleibt mit derselben Sitzung; echte Unterbrechungen konkret melden. Referenzen: code.claude.com/docs (sub-agents, goal, scheduled-tasks, remote-control).

## 13. Zweistundenbericht
Wiederkehrender nativer Auftrag (CronCreate, geprüft mit CronList), alle zwei Stunden ab Arbeitsbeginn, Darstellung Europe/Berlin; Bericht und Agentenprüfung gemeinsam; bei Verzögerung Soll-/Istzeit angeben; keine Doppelberichte.
Datei `docs/berichte/YYYY-MM-DD/HHmm-FORTSCHRITT.md` (~300–600 Wörter), im Chat kurz zusammenfassen, erreichbaren Link nur nach Push.
Inhalt: Ergebnisse der letzten zwei Stunden; tatsächlicher Stand (Entwicklungscommit, Live-Image/Commit, Website, Zahlen umgesetzt/live/geprüft/fehlerhaft/ungeprüft/blockiert); Restarbeit und kritischer Weg;
Agenten (tatsächlich aktiv, Modell, Aufgabe, Ergebnis); Ressourcen und Parallelitätsentscheidung; Prognose (bis alles live; bis geprüft/repariert/Design fertig) mit Annahmen und Abweichung; nächster Abschnitt; Betreiberhandlung nur bei echtem Hindernis.
Vorlage: „# CENTRIC – Fortschritt [Datum, Uhrzeit]“ mit Abschnitten Geliefert / Stand und Restarbeit / Agenten und Kapazität / Prognose / Nächste zwei Stunden.

## 14. Abschluss
Erledigt, wenn alle vorhandenen und vereinbarten Funktionen veröffentlicht, für die Rollen erreichbar, mit realen Datenflüssen geprüft und funktionsfähig sind; Design umgesetzt und verglichen; bestätigte Fehler behoben;
Betrieb, Sicherung, Wiederherstellung und Release-Stand nachvollziehbar. Nichts still ausgeblendet, nichts Ungeprüftes als bestanden. Danach Abschlussbericht und Beenden der Worker und Berichtsaufträge.
