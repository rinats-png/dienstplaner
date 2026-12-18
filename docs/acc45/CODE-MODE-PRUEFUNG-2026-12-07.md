# Isolierte Prüfung Cloudflare Code Mode (W220, 07.12.2026)

Auftrag: `ENTSCHEIDUNG-BETREIBER-2026-12-07.md`, Ergänzung „Cloudflare Code Mode“. Vorwissen: `WERKZEUG-ROADMAP.md`, Abschnitte „Code Mode“ (hier nicht wiederholt).

## Ergebnis

**Empfehlung: nicht einführen, auch keine Integration vorbereiten.** Code Mode läuft lokal ohne Konto und ohne Netz, brachte an den drei Aufgaben aber **keinen Vorteil gegenüber der heutigen Arbeitsweise** (Bash, `jq`, `grep`). Es spart nur gegenüber einzelnen Werkzeugaufrufen, die wir so nicht verwenden. Eine Brücke zu Claude Code wäre selbst zu bauen und zu warten und würde Berechtigungsregeln je Werkzeug aushebeln.

Korrektur zur Roadmap (06.12., „Isolation wäre selbst zu bauen“): `DynamicWorkerExecutor` läuft **lokal** unter `workerd` (über `miniflare`, Open Source, `worker_loaders`). Selbst zu bauen ist der Adapter, nicht die Sandbox. Die Sandbox ist aber laut Hersteller keine gehärtete Schranke (Abschnitt Sicherheit).

## Aufbau

- Verzeichnis außerhalb des Repos (Sitzungs-Scratchpad, flüchtig). Installation mit `--ignore-scripts` aus `registry.npmjs.org`: `@cloudflare/codemode@0.5.7` (MIT, „experimental“; Integrität `sha512-wRjpLP0f…se7g==`), `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`, `miniflare@4.20260730.0` (mit `workerd` 1.20260730.1), `@cfworker/json-schema@4.1.1`. 155 Pakete, rund 200 MB; SHA-256 der `package-lock.json`: `47ea8ea096ad0c789a98ed8b200c69dc5fabe42128a2ccb5d29026004b6668d9`.
- Nur **ein** Paket hat ein Installationsskript (`workerd`, `postinstall`). Es wurde nicht ausgeführt; der Bibliothekseinstieg findet die Plattform-Binärdatei selbst, die Probe lief damit.
- `@cfworker/json-schema` braucht `codemode/mcp` zur Laufzeit, steht aber nicht in dessen Abhängigkeiten.
- Quellenprüfung vor der Ausführung: `package.json` und ausgelieferter Code von `codemode` (`mcp.js`, Executor, Resolver), Einstieg von `workerd`. **Nicht geprüft:** Quellcode der übrigen transitiven Pakete und von `@cfworker/json-schema`.
- Alle Läufe unter `unshare -rn` (nur Loopback), `miniflare` mit `cf: false`, Kompatibilitätsflags `nodejs_compat`, `experimental`. Node 24.23.0, WSL2, Claude Code 2.1.337.
- Werkzeuge: Attrappen (30 PRs mit Prüfergebnissen, synthetisches Protokoll mit 20 000 Zeilen) und lesender Zugriff auf `server/**.mjs`, `server.mjs`, `SICHERHEIT.md` des Worktrees. Kein gesperrtes Werkzeug angebunden.

## Messung

Aufgaben: **A** rote Prüfungen über 30 PRs finden; **B** FAIL-, `error TS`- und Warnzeilen aus großem Protokoll; **C** `CENTRIC_*`-Namen im Servercode, die in `SICHERHEIT.md` fehlen (Vergleichsaufgabe, kein Befund). Soll: 8, 12, 123 Treffer. Dauer: Median aus 5 Läufen, nur Ausführung ohne Modellzeit, Rechner mit Parallellast.

| | Werkzeugaufrufe | Eingabe (Befehl/Skript, Zeichen) | Ausgabe an das Modell (Zeichen) | Dauer | richtig |
|---|---:|---:|---:|---:|---|
| **Heute** A / B / C | 1 / 1 / 1 | 158 / 200 / 237 | 83 / 617 / 3 331 | 4 / 5 / 8 ms | ja / ja / ja |
| **Code Mode** A / B / C | 1 / 1 / 1 | 258 / 190 / 385 | 229 / 785 / 3 721 | 156 / 67 / 1 404 ms | ja / ja / ja |
| Einzelaufrufe A / B / C (nur nachgestellt) | 31 / 1 / 311 | nicht gemessen | 41 677 / 918 389 / 6 191 787 | nicht gemessen | nicht geprüft |

- Die Code-Mode-Läufe machten intern 31 / 1 / 311 Werkzeugaufrufe, die keinen Modellaufruf kosten.
- Die Zeile „Einzelaufrufe“ ist die Summe der Rohantworten, kein Modelllauf. Claude Code würde so große Ergebnisse in Dateien auslagern; sie ist keine Baseline.
- **Falle:** Die Runtime liefert zusätzlich ein Aufrufprotokoll mit allen Zwischenergebnissen (45 757 / 939 287 / 6 404 114 Zeichen). Das Paket entfernt es nur in der AI-SDK-Funktion `toModelOutput`. Ein eigener MCP-Adapter muss das selbst tun, sonst ist die Ersparnis negativ.
- **Nicht gemessen:** Tokens, Modellaufrufe eines echten Claude-Code-Laufs, Kontingent, Kosten, Fehlerquote modellgeschriebener Skripte (die Skripte der Probe sind einmal von Hand geschrieben).
- Aus dem Aufbau abgeleitet (nicht gemessen): Wer die Methodennamen nicht kennt, braucht erst einen Entdeckungsaufruf (`search`/`describe`) und dann den Ausführungsaufruf, also 2 statt 1, dazu einmal `ToolSearch`.

## Kontextersparnis durch dynamische Werkzeugerkennung

| Weg | Gemessen |
|---|---|
| Runtime (`createCodemodeRuntime`) | feste Beschreibung 1 740 Zeichen (3 Connectoren, 6 Methoden); `search` + `describe` einer Methode 721 Zeichen |
| `codeMcpServer` (der MCP-Weg) | **keine** Erkennung: alle Typen stehen in der Beschreibung. `tools/list` original → Code Mode: 3 Werkzeuge 1 305 → 2 068; 7: 3 041 → 3 868; 30: 13 063 → 14 338; 100: 43 583 → 46 258 Zeichen. **In allen Fällen größer** |
| `openApiMcpServer` (`search`/`execute`) | nicht gemessen; nur für OpenAPI-Beschreibungen, die wir nicht anbinden |

Claude Code kürzt Werkzeugbeschreibungen auf 16 384 Zeichen (per Tool Search geladen) bzw. 4 096 (vorab geladen) (Dokumentation, nicht selbst erprobt). Bei den Attrappenschemata läge die Beschreibung von `codeMcpServer` bei 100 Werkzeugen weit darüber; ein Teil der Typen wäre unsichtbar. Claude Code lädt MCP-Schemata ohnehin erst bei Bedarf (Tool Search, in der Roadmap belegt).

## Nutzbarkeit mit Claude Code unter WSL2

- Lokal ohne Cloud: **ja**. Start der Laufzeit rund 90 ms, kein Konto, keine Anmeldung, kein Netz, keine Kosten. (In Produktion bei Cloudflare braucht Dynamic Workers laut Preisseite den bezahlten Workers-Plan.)
- Fertiger Anschluss an Claude Code: **nein**. Das Paket liefert keinen startbaren Server. `codeMcpServer` läuft in Node, der Executor muss in `workerd` laufen; die Brücke ist Eigenbau. In der Probe lief sie Ende zu Ende (MCP-Client → `code` → Sandbox → MCP-Werkzeug), aber im selben Prozess.
- Die `search`/`describe`-, Freigabe- und Snippet-Funktionen gibt es nur in der Runtime (Durable Object), nicht in `codeMcpServer`; dafür wäre ein größerer Adapter nötig.
- **Nicht erprobt:** Anschluss an eine Claude-Code-Sitzung (hätte Konfiguration und Modellläufe gebraucht), stdio-Transport.

## Sicherheit

In der lokalen Sandbox erprobt:

| Probe | Ergebnis |
|---|---|
| `fetch` extern, `fetch` auf Loopback-Dienst des Hosts, TCP über `cloudflare:sockets` | blockiert |
| `process.env` (Kanarienvariable im Host gesetzt), `env` aus `cloudflare:workers` | leer |
| `node:fs` | Modul nicht vorhanden |
| nicht deklariertes Werkzeug | abgewiesen |
| Runtime: Methode mit `requiresApproval` | Lauf pausiert, Attrappe nicht ausgeführt |
| Rechenschleife bei `timeout: 100` ms | **lief zu Ende** (rund 0,2 s): die Zeitgrenze unterbricht synchronen Code nicht |
| `codeMcpServer`: Attrappe „gesperrt“ | Client sieht nur `code`; **das innere Werkzeug wurde ausgeführt** |
| `codeMcpServer`: großes Ergebnis mit `FAIL` am Ende (Liste und Text) | auf rund 24 000 Zeichen gekürzt, **`FAIL` fehlt**; in beiden Fällen mit Hinweis „TRUNCATED“ |

Bewertung:

1. **Berechtigungen:** Claude Code prüft dann nur den Aufruf von `mcp__<server>__code`. Verbots- und Rückfrageregeln, Hooks und die Auto-Mode-Prüfung sehen die inneren Werkzeuge nicht als eigene Aufrufe (aus dem Aufbau abgeleitet, nicht in einer Sitzung erprobt). `codeMcpServer` reicht **alle** Werkzeuge des angebundenen Servers durch, ohne Filter und ohne Freigabe. Context Mode oder Serena dahinter zu hängen, würde die Sperren umgehen: **unzulässig**.
2. **Sandbox:** `workerd` ist laut eigener Dokumentation keine gehärtete Sandbox; möglicherweise bösartiger Code gehört zusätzlich in eine VM oder andere Sandbox. CPU- und Speichergrenzen sind lokal nicht als wirksam nachgewiesen (Speicher nicht geprüft).
3. **Adapter:** Der Probeadapter nahm Code über einen Loopback-Port ohne Anmeldung an. Ein dauerhafter Adapter müsste das absichern.
4. **Datenhaltung:** Die Runtime speichert Skripte, Argumente und Ergebnisse dauerhaft in ihrem Protokoll (Grenze je Wert 1 000 000 Byte). Aufbewahrung und Löschung wären zu regeln. In der Probe nicht persistiert.
5. Der im README gezeigte „Node-VM-Executor“ (`AsyncFunction` im selben Prozess) ist keine Sandbox und scheidet aus.

## Zusammenspiel und Überschneidung

| Werkzeug | Einordnung (nicht gemeinsam erprobt) |
|---|---|
| Claude Code selbst | Bash-Skripte, gleichzeitige Aufrufe, Tool Search und Auslagerung großer Ergebnisse decken Bündelung und bedarfsgerechtes Laden bereits ab |
| Context Mode | gleiches Prinzip (`ctx_execute`/`ctx_batch`), bei uns gesperrt; Code Mode wäre isolierter, darf aber nicht als Ersatzweg zu Gesperrtem dienen |
| Serena | sieben lesende Werkzeuge; zu wenige für einen Nutzen, Anbindung würde Einzelregeln verlieren |
| RTK | wirkt auf Shell-Ausgaben; Ergebnisse eines MCP-Werkzeugs laufen nicht darüber |
| Graphify, Repomix | Kommandozeilenwerkzeuge; die Sandbox hat weder Dateisystem noch Prozesse. Anbindung bräuchte Host-Werkzeuge, die wieder Befehle ausführen |

## Wiedervorlage

Nur sinnvoll, wenn (1) regelmäßig viele verkettete MCP-Aufrufe anfallen, für die es keine Kommandozeile gibt, und (2) ein gemessener Anteil am Verbrauch vorliegt. Dann zuerst: Positivliste rein lesender Werkzeuge, Protokoll `calls` entfernen, Fehlerzeilen vor jeder Kürzung sichern, Adapter ohne offenen Port, harte Zeitgrenze durch den Host, unabhängiges Sicherheitsreview, Betreiberfreigabe.

Nichts am Projekt oder an der Konfiguration geändert; kein Cloudflare-Konto, keine Produktion.

Quellen: `github.com/cloudflare/agents` (ausgeliefertes Paket 0.5.7), `developers.cloudflare.com/agents/tools/codemode/`, `developers.cloudflare.com/dynamic-workers/pricing/`, `github.com/cloudflare/workerd` (README), `code.claude.com/docs/en/mcp`.
