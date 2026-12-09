# Externe Werkzeuge – Erprobung und Arbeitsweise im Sparbetrieb (Stand 03.12.2026)

Grundlage sind die Betreibervorgabe „Verbindliche Nutzung des vollständigen externen Werkzeugkatalogs“ vom 03.12.2026 und Auftrag §9.
Alles ist lokal im Projekt unter `.werkzeuge/` installiert (über `.git/info/exclude` von Git ausgenommen). Globale Einstellungen sind unverändert. Es gibt keine zusätzlichen Modellaufrufe und keine Telemetrie.

**Verbindliche Werkzeug-Roadmap (Betreiberbeschluss 05.12.2026):** [`WERKZEUG-ROADMAP.md`](WERKZEUG-ROADMAP.md). Heute gilt nur Phase 1: Die Kette bleibt unverändert, es gibt keine zusätzlichen Installationen. Neue Prüfungen späterer Phasen bekommen hier je eine Zeile.

**Strikte Projekttrennung (verbindlich für alle Worker):** Aus anderen Eigenprojekten (Kordant, Shotloom, Idea-to-App, eigene projektübergreifende Skills oder Agentenframeworks) wird nichts übernommen, weder direkt noch indirekt: keine Komponenten, Prompts, Hooks, MCP-Konfigurationen oder Orchestrierungslogik. Externe Werkzeuge werden unabhängig aus der Originalquelle bezogen. Es gibt keine gemeinsamen Abhängigkeiten oder Laufzeitkomponenten.

## Arbeitsweise für alle Worker (Ponytail-, ECC- und Elephant-Goldfish-Prinzipien)

1. **Erst suchen, dann schreiben.** Vor jeder neuen Funktion prüfen, ob es sie schon gibt:
   `/home/p15/development/projects/dienstplaner/.werkzeuge/venv/bin/graphify query "<Frage>"` bzw. `affected "<Symbol>"`. Beide laufen im Ordner `server/`, der Graph liegt in `server/graphify-out/`.
2. **Kleine, fachlich vollständige Änderungen.** Vorhandenes wiederverwenden, keine neue Abstraktion für einen einzigen Aufruf.
3. **Testauswahl nach Wirkung.** Betroffene Tests über `graphify affected` bzw. `grep` auf die geänderten Exporte finden und nur diese laufen lassen. Den Volllauf macht nur der Koordinator vor dem Push.
4. **Web-Plattform:** Bei UI-, CSS-, PWA-, Performance-, Kompatibilitäts- und a11y-Fragen zuerst `/home/p15/development/projects/dienstplaner/.werkzeuge/bin/mwg search "<thema>"`, dann `retrieve <id>`. design/referenz hat Vorrang.
5. **Kontext sparen.**
   - Große Dateien nicht ganz lesen, sondern gezielte Abschnitte (Read mit offset/limit) oder die Signaturansicht:
     `/home/p15/development/projects/dienstplaner/.werkzeuge/bin/repomix --include "<pfade>" --compress -o <scratch>/pack.xml` (Repomix 1.19.0, fest gepinnt).
   - Kurze Git-Ausgaben über `/home/p15/development/projects/dienstplaner/.werkzeuge/bin/rtk git log|status`.
   - Vollständige Fehlerausgaben bleiben erlaubt.
6. **Meldungen:** je Punkt eine Meldung mit Hash und höchstens 8 Zeilen. Keine Wiederholung, kein Schlussbericht.
7. **Reviews (Elephant-Goldfish):** Ein frischer Reviewer mit begrenztem Kontext bekommt nur Diff, Maßstab und Prüffragen, nicht den Verlauf. Kein Dauer-Reviewer mit wachsendem Kontext.
8. **Frischer Kontext:** Ist der Kontext lang, beendet der Worker seinen Abschnitt mit einem Commit. Der nächste Abschnitt startet in einer frischen Sitzung mit kurzem Brief.

Sicherheitsprüfungen, Mutationstests und Pflichtbefunde werden dadurch nicht verkürzt.

**Graphify (07.12.):** Neubau und Plausibilitätsprüfung nur über `werkzeug/graph-neu.sh` (nie `graphify update` im Bestand). Ohne „VERWENDBAR“ gilt `grep`.

**Worker-Steuerung (07.12.):**
- Je Worker ein eigener Worktree und Zweig; nur der Koordinator schreibt auf `acc45`. Kein Zweitauftrag für denselben Zweig, solange der erste Agent nicht seinen Abschlussbericht geliefert hat.
- „completed“ in `ListAgents` oder eine Zwischenmeldung „wartet auf eigenen Hintergrundlauf“ ist **kein** Abschluss. Nachweis = Abschlussbericht, Commit auf dem Zweig, sauberer Worktree.
- Läufe bis 10 Minuten im Vordergrund mit `timeout`; längere als ein Hintergrundlauf mit Abschlussmeldung.
- Stillstandsprüfung nur anlassbezogen: Kommt 30 Minuten weder Commit noch Meldung, Prozesse und Worktree ansehen, dann dem **selben** Agenten schreiben; ersetzen erst nach Sicherung seines Standes (WIP-Commit).
- Unteragenten von Workern nur, wenn der Auftrag es nennt; sie zählen zur Grenze von 2.

## Werkzeugübersicht

| Werkzeug | Status | Tatsächlicher Einsatz | Gemessener Nutzen | Weiteres Vorgehen |
|---|---|---|---|---|
| Graphify (graphifyy 0.9.125, Apache-2.0) | dauerhaft übernommen | Codegraph `server/` nur aus dem Code, ohne LLM: 5 277 Knoten, 16 657 Kanten, Bau in 10 s. `affected paketFehler` fand alle 3 Aufrufer für W14 M-1. `cycles` fand 6 Importzyklen im Server. | Ein Wirkungsnachweis braucht 1 Aufruf statt mehrerer grep- und Lesedurchgänge. Eine Tokenersparnis ist noch nicht gemessen. | Arbeitsweise Nr. 1 und 3. Aktualisierung mit `graphify update server`, inkrementell, nach jedem Merge-Block. |
| Ponytail-Graphify | geprüft, verworfen | – | – | Ohne Lizenz und seit 07/2026 unverändert. Graphify wird direkt genutzt, die Prinzipien stehen oben. |
| RTK 1.3.0 oss (Apache-2.0) | eingesetzt | Lokale Binärdatei mit geprüfter Prüfsumme, Telemetrie aus (Opt-in, nie zugestimmt), kein Hook. | Gemessene Bytes: `git log -20` 15 881 → 4 668 (−71 %), `git status` 322 → 73 (−77 %). `git diff --stat`, `show --stat` und `vitest` unverändert; der vitest-Parser lässt durch. | Für git-Abfragen in der Arbeitsweise. Kein globaler Hook (Vorgabe). |
| Repomix 1.19.0 (MIT, fest gepinnt in `.werkzeuge/rpx`) | eingesetzt | `--compress` für die E7-W-Dateien (rechte.mjs, kontowiederherstellung*, kontowiderrufbuch*). | 327 783 → 146 479 Bytes (−55 %) als Signaturansicht. | Für frische Worker-Briefs (Nr. 4). Kein vollständiger Repo-Export, keine Übertragung nach außen. |
| dependency-cruiser (MIT) | eingesetzt | `src/` geprüft: 421 Module, 2 321 Kanten, keine Verstöße gegen die Standardregeln, 9 zirkuläre Kanten. 453 Importe von `src` nach `server/lib` sind gewollt (geteilte Fachlogik). | Architekturbefund ohne Modellaufruf. | Bei Grenzänderungen erneut. Die Zyklen erst nach Dienstag angehen. |
| ccusage | ersetzt | Eigene Auswertung derselben `~/.claude/projects/*.jsonl`, dedupliziert nach Nachrichten- und Request-ID. | Liefert Stundenwerte je Modell (Cache lesen/schreiben, Ausgabe). | Bleibt; keine zweite Installation. |
| Context Mode 2.2.6 (Elastic-2.0) | installiert | Läuft als Plugin mit Hooks. Node ≥ 24.15 ist lokal vorhanden (24.23). | – | Hooks und Plugins werden beim **Sitzungsstart** geladen; die laufende Koordinatorsitzung übernimmt sie nicht. Lokal installiert; Hooks und MCP-Einträge liegen fertig für den nächsten Sitzungsstart bereit (`docs/acc45/SITZUNGSSTART-WERKZEUGE.md`), inklusive Pflichtprobe der vollständigen Fehlerausgabe. |
| Serena 2.1.0 (GPL-3.0, nur als Werkzeug, nicht im Produkt) | installiert | MCP-Server. | – | Wie Context Mode: wirkt erst ab Sitzungsstart. Graphify deckt Symbolsuche und Wirkung heute schon ab. Nach dem Neustart vergleichen. |
| Serena – Statuskorrektur 09.12.2026 (ersetzt die Zeile darüber) | ruht (Betreiber, SERENA-2 B) | – | – | Nur für Python eingerichtet, kein JavaScript-Sprachdienst lokal; Start scheitert. Für dieses Projekt nicht als genutzt zählen. Server: Graphify (Stand des Hauptverzeichnisses), sonst Textsuche. |
| Context7 (MIT) | geprüft | CLI `ctx7` ohne MCP möglich. Übermittelt werden nur Bibliotheksnamen und Fragen, keine Projektinhalte. | – | Nur bei konkreten versionsabhängigen Bibliotheksfragen; bisher kein solcher Fall. |
| Claude-Mem (Apache-2.0) | geprüft, vorerst verworfen | Braucht Hooks und einen eigenen Beobachterdienst. | – | Zusätzlicher Verbrauch durch den Beobachter, während das Kontingent knapp ist. Die Übergabe läuft über `CENTRIC-STAND.md` und kurze Briefs. Neu prüfen nach Dienstag. |
| Elephant-Goldfish (Apache-2.0) | Methode übernommen | Frische, begrenzte Reviewer-Kontexte (Nr. 6). | Wird über die Reviewdauer gemessen (Bericht). | Das Plugin selbst ist nicht nötig. |
| ECC, Ponytail (MIT) | Prinzipien übernommen | Arbeitsweise oben. Keine Installation der Plugins: Hooks und Sitzungsstart wie bei Context Mode, keine zweite Entwicklungsordnung. | – | – |
| fast-check (MIT) | wird eingesetzt | Eigenschaftstests für Preisberechnung (W12) und Lohnnetto (W9), wenn die Arbeit dort ohnehin ansteht. | – | – |
| Playwright, axe-core | dauerhaft (bestand) | P18-10 Browserprobe: 8/8, axe 0 Verstöße. App-a11y: 73/73. | – | – |
| MSW, Promptfoo, Agent Browser, Playwright MCP | noch nicht geprüft | – | – | Ohne laufenden Intelligence- oder Netzfehler-Auftrag im Sparbetrieb. Ab Dienstag mit W6b (Promptfoo mit Attrappen). |
| Modern Web Guidance 1.0.3 (Apache-2.0, feste Version) | eingesetzt | Lokal in `.werkzeuge/mwg`, Start über `.werkzeuge/bin/mwg`. Datenfluss geprüft: Die Leitfäden liegen lokal, die Suche läuft ohne Netz (Probe über einen gesperrten Proxy). Die Telemetrie (Google Clearcut) ist im Paket ab Werk **an**; der Startbefehl setzt immer `DISABLE_TELEMETRY=1`. Legacy-Scan: `src` 37 Treffer in 5 s, `website` 0, `server/lib` 31. | Ein echter Befund: Enter-Handler ohne IME-Prüfung (`ansichtleiste.jsx:32`, `speicherlage.jsx:267`) lösen bei japanischer, chinesischer oder koreanischer Eingabe vorzeitig aus. Behebung an W3 übergeben. Die übrigen js-Treffer (toSorted, structuredClone, groupBy) sind nur Stil; structuredClone würde Date-Werte anders behandeln, deshalb nicht pauschal ändern. | `search`/`retrieve` bei UI-, CSS-, PWA-, Performance- und a11y-Aufgaben (Arbeitsweise). Scan nach größeren UI-Blöcken. |
| Apple Design, Hallmark, Taste, Storybook | noch nicht geprüft | – | – | Kein Designauftrag bis Dienstag. Danach gezielt für die 4 Ansichten mit Abweichung. |
| Harness², Superpowers, Ralph ×2, Beads, Graphiti, Cloudflare Skills, T3 Code, Hobstack | geprüft | – | – | Keine zweite Steuerung, Schleife oder Memory (Vorgabe). Kein Cloudflare-Bezug. |
| Cua Driver (MIT; Erweiterung cua-perception AGPL, nicht verwendet) | geprüft | – | – | Lokale Erprobung ab Dienstag (PWA-Installation, native Dialoge, Excel/Kalender/Lohnexport), Plan in `docs/acc45/SITZUNGSSTART-WERKZEUGE.md`. Playwright bleibt Hauptwerkzeug. |
| Website-Live-Prüfung 03.12. (Playwright, axe, MWG) | eingesetzt | 14 Seiten Desktop und 390 px, Rechner bedient, 26 Dateien gegen DIST-SHA256, www-Weiterleitung | 0 axe-Verstöße, kein Überlauf, 0 Konsolenfehler; MWG-Scan Website 0 Treffer | Skript bei jeder Website-Auslieferung |
| GitNexus | verworfen | – | – | Die Lizenz schließt kommerzielle Nutzung aus. |
| mattpocock/skills (Chief-of-Staff), https://github.com/mattpocock/skills | vorgemerkt, Prinzipien übernommen (Betreiber 04.12. 11:00 Nr. 8) | Nur Prinzipien: frische Subagentenkontexte, kompakte Verweise auf bestehende Quellen statt Volltext, Ursachenbehebung wiederkehrender Probleme (z. B. Wächter-Drift nach Merges an der Ursache beheben, nicht an der Positivliste). | – | Keine Installation einer zweiten Koordinations-, Wiki-, Ticket- oder Memory-Architektur. Die CENTRIC-Steuerung (`CENTRIC-STAND.md`, Berichte, Entscheidungsdateien) bleibt maßgeblich. |
| coreyhaines31/marketingskills, https://github.com/coreyhaines31/marketingskills | vorgemerkt für die kommerzielle Produktphase (Nr. 8) | – | – | Später projektbezogen und versionsgepinnt nur die benötigten Skills (product-marketing, competitor-profiling, copywriting, cro, seo-audit, ai-seo, schema, launch, signup, onboarding, sales-enablement). Hallmark bleibt der primäre Design-Skill. Keine Website-Neuüberarbeitung, keine kostenpflichtigen Dienste, keine automatische Werbung oder Kundenansprache, keine ungeprüften Trackingdienste. Aktuelle Fertigstellung hat Vorrang. |
| TokenEconomizer, Cua Driver | vorgemerkt (Nr. 8 bestätigt) | – | – | Spätere Erprobung wie geplant. |
