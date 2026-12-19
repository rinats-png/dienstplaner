# Erprobung externer Werkzeuge (2026-12-03, W5)

Grundlage: `docs/CENTRIC-AUFTRAG.md` Abschnitt 9 und die lesende Vorprüfung `docs/acc45/V2-EXTERNE-WERKZEUGE-PRUEFUNG.md` (2026-12-02).
Dies ist der erste **ausgeführte** Lauf. Die Vorprüfung hatte nur gelesen.

Rahmen des Laufs:
- Alle Installationen lagen im Wegwerfverzeichnis `~/werkzeugprobe/` mit eigenem `HOME` bzw. `XDG_*`, wo das Werkzeug es zuließ.
- Nichts wurde in `~/.claude`, `~/.claude/settings.json`, Plugins oder Hooks geschrieben. Geprüft: `~/.claude` hatte vorher und nachher 23 Einträge, kein `ecc/`, kein `rtk`, kein `.context-mode` im echten `HOME`.
- CENTRIC lief weiter auf Node 22.23.5. Context Mode lief getrennt auf Node 24.23.0 (nvm, nur per `PATH` für den einzelnen Aufruf).
- Kein Upload von Projektinhalten. Indexiert wurden nur Kopien von `server/` und `src/`, ohne `.env*`, `data/` und `zustand/`. Die Kopie enthielt nachweislich 0 `.env*`-Dateien.
- Es gab keine Modellaufrufe durch Werkzeuge. Ausnahme: der eine EGM-Reviewer, der als Claude-Code-Subagent bewusst Teil des Budgets war.
- Agent Browser hat W9 erprobt, nicht dieser Lauf.

Alle Zahlen stammen aus diesem Lauf auf dem Lenovo (WSL2). Herstellerangaben zur Ersparnis wurden nicht übernommen.

## Kurzmatrix

| Werkzeug | Version (Pin) | Empfehlung |
|---|---|---|
| Graphify | PyPI `graphifyy==0.9.124` | **nur gezielt**: `cycles`/`affected` für Architekturfragen, nicht als Suche, kein Hook |
| RTK | `v1.3.0`, `rtk-oss-x86_64-unknown-linux-musl`, sha256 `e24a74d0…f4035a` | **nicht** |
| Context Mode | npm `context-mode@2.2.4` (ELv2) | **nicht** |
| Claude-Mem | `v17.2.0` (Apache-2.0) | **nicht** (nicht installiert: nur globale Hooks) |
| ECC | npm `ecc-universal@2.2.3` (MIT) | **nicht** als System. Nur `consult` lesend; keine Installation |
| Ponytail | Repo `ebd8654c2c62` (MIT), nur `skills/ponytail{,-review}/SKILL.md` | **nur gezielt**: als Prüfvorlage im Review-Prompt, ohne Plugin/Hooks |
| Apple Design | `emilkowalski/skills@f2a50de0df80` (MIT), `skills/apple-design/SKILL.md` | **nur gezielt**: Abschnitte 12/14/15/16 als Prüfliste für UI-Abnahmen |
| Elephant-Goldfish-Model | Repo `41e31c5b748f` (Apache-2.0), Persona `agents/codebase_details.md` | **nur gezielt**: ein frischer Goldfish-Reviewer bei sicherheitsrelevanten Entscheidungen, ohne den 5-Stufen-Ablauf |

---

## 1. Graphify (`graphifyy` 0.9.124)

- **Zweck:** lokale Codeorientierung über einen Graphen. Code wird per tree-sitter gelesen, ohne Modell.
- **Probiert:** Python-venv in `~/werkzeugprobe/graphify-venv` (Python 3.12.3; `uv` fehlt auf der Maschine), `pip install graphifyy==0.9.124`. Lauf `graphify update . --no-cluster` auf der Kopie `server/`+`src/` mit `env -i` (ohne API-Schlüssel, `claude` nicht im `PATH`, also auch kein `claude-cli`-Backend). Kein `graphify install`, kein Hook, kein MCP.
- **Gemessen:**
  - Installation: 15 s, venv 207 MB.
  - Index: 555 Dateien in **23,2 s** Wandzeit, 126 MB RSS. Ergebnis 7 471 Knoten, 29 390 Kanten, `graph.json` 8,7 MB.
  - Keine Schreibzugriffe ins (umgelenkte) `HOME`. Die Ausgabe liegt nur in `graphify-out/` der Kopie.
  - Frage „Wer ruft `bestandSchreiben`?“:
    - `graphify affected bestandSchreiben --depth 1`: 0,81 s, 18 Zeilen (9 Importe und 9 umschließende Funktionen).
    - `grep -rn "bestandSchreiben("`: 0,01 s, 25 Aufrufstellen mit Zeile.
    - Die **14 Aufrufe in `server/funktionen/daten.mjs` schrumpfen bei Graphify auf einen Knoten `behandeln()`**, weil der ganze Handler eine Funktion ist. Für diese Datei hilft der Graph also nicht.
  - Teilfrage „… mit `abweichungen`?“: Weder Graph noch grep beantworten sie. Dafür muss man die Aufrufstellen lesen.
  - `graphify cycles`: 0,57 s. Es fand **5 Importzyklen**, die grep nicht liefert: `branchenmodule ↔ modul-altwege`, `branchenmodule ↔ modul-posten`, `branchenkatalog ↔ branchenmodule`, `korrekturen.jsx ↔ korrekturoffene.jsx` und eine Dreierkette. Diese Frage beantwortet sonst nur dependency-cruiser.
- **Kosten/Risiken:** 290 Releases in acht Monaten, die Version muss also hart gepinnt werden. Der Hook-Modus (PreToolUse auf Bash/Grep/Read/Glob) hängt sich an alle Lesewege und wurde bewusst nicht aktiviert. Der Index veraltet bei jeder Änderung (`update` neu laufen lassen). Doku-, PDF- und Bildextraktion ginge an ein Modell und bleibt aus.
- **Redundanz:** Für Aufrufer ist native Suche (grep, Glob) schneller und genauer, besonders bei `daten.mjs`. Die Zyklenfrage überschneidet sich mit dependency-cruiser aus dem Katalog.
- **Empfehlung: nur gezielt.** Ein Lauf ohne Hook bei Architektur- oder Zyklusfragen, in einer Kopie und nicht in jedem Worktree. Kein Pflichtschritt, kein CI.

## 2. RTK (v1.3.0, OSS-Edition)

- **Zweck:** Shellausgaben (Tests, Lint, git) kürzen, ohne Fehlerlogs zu verlieren.
- **Probiert:** Release-Asset `rtk-oss-…-musl` mit `checksums.txt` geprüft. Das Binary lag nur in `~/werkzeugprobe/rtk/bin`. Kein `rtk init`, kein Hook. `RTK_TELEMETRY_DISABLED=1`, `DO_NOT_TRACK=1`, `XDG_*` umgelenkt. Gemessen an echten CENTRIC-Läufen: zwei Testdateien grün, dieselben mit einer absichtlichen Mutation rot (danach zurückgesetzt), `npm run lint`.
- **Gemessen (Bytes der Ausgabe; der Exit-Code blieb in allen Fällen erhalten):**

| Fall | roh | `rtk vitest` | `rtk test` | `rtk err` |
|---|---|---|---|---|
| vitest grün (22 Tests) | 248 | 270 (Parser: „All parsing tiers failed“, Zusammenfassung fehlt) | – | – |
| vitest rot (1 Fehlschlag) | 2 088 | 192: **keine Fehlerangabe** | 259: nur die letzten 5 Zeilen, **Diff fehlt** | 970 (−54 %): FAIL-Zeile und `AssertionError`-Kopf, **Expected/Received-Diff fehlt** |
| `npm run lint` (126 Warnungen) | 24 284 | – | – | 24 212 (`rtk npm`, −0,3 %) |

  - Die entscheidende Zeile des roten Laufs (`"zusatz": "Bereichsprotokoll archivieren: 423"` gegen den erwarteten Text) war in **keiner** RTK-Variante sichtbar. Man kommt nur mit `rtk recall <id>` an sie heran.
  - `rtk gain` meldet selbst 10,8 % Ersparnis über die fünf Aufrufe.
- **Nebenwirkungen:**
  - `rtk vitest` schreibt **`.vitest/json/output.json` in den Worktree**. Das ist eine unversionierte Datei; sie ist entfernt.
  - Ein `.vitest-secret-token` landet im Datenverzeichnis.
  - `recall.db` (SQLite) speichert **vollständige Ausgaben** lokal. Das ist ein Persistenzrisiko, falls Logs Daten enthalten.
  - `rtk git …` mit umgelenktem `XDG_CONFIG_HOME` wurde vom Worktree-Schutz der Claude-Code-Sitzung abgewiesen. Als Hook vor jedem git-Aufruf kollidiert RTK also mit der Worker-Isolation.
- **Redundanz:** Gezieltes `| grep -E "×|FAIL|Tests "` bzw. `tail` leistet dasselbe Kürzen kontrolliert. Vitest lässt sich zudem knapp ausgeben (`--reporter=dot`).
- **Empfehlung: nicht.** Das Kriterium „ohne Fehlerlogs zu verlieren“ ist verfehlt: In allen drei Modi fehlte die Fehlerursache des roten Laufs. Dazu kommen die Schreibnebenwirkungen im Repo. Der Bash-Hook (Vorprüfung: „Pilot“) ist damit nicht vertretbar.

## 3. Context Mode (npm 2.2.4, Elastic License 2.0)

- **Zweck:** große Ausgaben lokal indexieren (SQLite FTS5) und nur Treffer in den Kontext holen.
- **Probiert:** eigene Runtime Node 24.23.0 (Bedingung ≥ 24.15), `npm install --ignore-scripts context-mode@2.2.4` in `~/werkzeugprobe/context-mode` (1 Paket, 1 s). **Ohne Plugin und ohne Hooks:** Ein eigener Mini-MCP-Client sprach den Server per stdio an, mit `HOME` umgelenkt. Indexiert wurden die Lint-Ausgabe (23,7 KB) und die rote vitest-Ausgabe (2 KB) von oben.
- **Gemessen:**
  - Start bis `tools/list`: rund 350 ms. Werkzeuge: `ctx_execute`, `ctx_batch`, `ctx_index`, `ctx_search`, `ctx_resume`, `ctx_stats`, `ctx_doctor`, `ctx_upgrade`, `ctx_purge`.
  - `ctx_index`: Lint 42 ms (50 Abschnitte), vitest 27 ms (10 Abschnitte).
  - `ctx_search` „react-hooks exhaustive-deps“ im Lint: 13 ms, 2,9 KB passende Treffer mit Datei und Zeile. Das ist brauchbar.
  - `ctx_search` „AssertionError Expected Received“ im roten Lauf: 37 ms, 1,1 KB. Geliefert wurden FAIL-Kopf und Code-Rahmen, vom Diff aber **nur die Überschrift „- Expected + Received“ ohne die Diff-Zeilen**. Die liegen im nächsten Abschnitt und brauchen `offset`-Blättern.
  - Pfade außerhalb des Projektordners lehnt der Server ab. Das ist eine sinnvolle Begrenzung.
  - `ctx_stats` meldet „97,7 % kept out“ **schon nach dem bloßen Indexieren**, bevor irgendetwas abgefragt wurde. Die Selbstmessung taugt nicht als Nutzennachweis.
  - Die Datenbank liegt in `$HOME/.context-mode/projects/<hash>/context.db`.
- **Kosten/Risiken:**
  - Lizenz ELv2, nicht OSI.
  - Zweite Node-Runtime nötig.
  - Der eigentliche Nutzen entsteht erst über die Hooks auf Read, Bash, Grep, Edit, Write und `mcp__*`. Die verändern das Verhalten aller Agenten und konkurrieren mit dem Worktree-Schutz und mit nativen Werkzeugen.
  - Ausgeliefert werden minifizierte Bündel.
- **Redundanz:** Große Ausgaben in eine Datei im Scratchpad schreiben und gezielt mit grep oder Read (offset/limit) lesen leistet dasselbe, ohne zweite Runtime.
- **Empfehlung: nicht.**

## 4. Claude-Mem (v17.2.0) — nur lesend bewertet, nicht installiert

- **Grund für die Nicht-Installation:** `plugin/hooks/hooks.json` registriert **11 Hook-Einträge auf 9 Ereignissen**: Setup, SessionStart (3), UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, Stop, SubagentStop, SessionEnd.
  - Installiert wird nur über `npx claude-mem install` oder `/plugin install` in die Claude-Code-Konfiguration des Nutzers. `npm i -g claude-mem` liefert laut README nur das SDK.
  - Dazu kommen ein Worker-Dienst (HTTP), eine Chroma-Vektordatenbank und ein Beobachter-Modell: eigener Anthropic-Plan, OpenRouter/Gemini-Schlüssel oder gehosteter cmem.ai-Dienst mit Testphase und Zahlungsmittel.
  - Screenshots werden standardmäßig unter `~/.claude-mem/media-v1/` aufbewahrt. Cloud Sync ist optional.
  - Hooks auf jedem Toolaufruf würden alle Worker und Reviewer erfassen. Das widerspricht Abschnitt 9 („Claude-Mem-Dateisperren dürfen unabhängige Reviewer nicht … beeinflussen“, „keine Secrets/Personaldaten indexieren“).
- **Redundanz:** `docs/CENTRIC-STAND.md`, CLAUDE.md, git-Historie und das vorhandene native Memory.
- **Empfehlung: nicht.** Eine erneute Prüfung lohnt sich nur, wenn eine Projekt-Scope-Installation ohne globale Hooks und ohne Beobachter-Modell möglich wird.

## 5. ECC (`ecc-universal` 2.2.3) — nur lesender Teil ausgeführt

- **Probiert:** `npm install --ignore-scripts ecc-universal@2.2.3` in `~/werkzeugprobe/ecc` (57 MB).
  - `ecc consult "security review of a node http route" --target claude` lief **lesend**, ohne Schreibzugriffe. Vorschläge: `capability:security`, `agent:code-reviewer`, `skill:security-review` (511 Zeilen), `agent:security-reviewer`, aber auch das irrelevante `framework:laravel`.
  - `ecc plan --profile minimal --target claude --with skill:security-review` zeigt: Adapter `claude-home`, Ziel **`~/.claude`**, **79 Operationen**. Darunter `rules/ecc`, `agents`, `AGENTS.md`, `commands`, `mcp-configs` und `scripts/auto-update.js`. Selbst die kleinste Auswahl schreibt also global.
  - Der Plugin-Weg mit `project`/`local`-Scope führt über den Plugin-Cache des Nutzers und Hook-Profile.
- **Ergebnis:** gemäß Vorgabe **nicht installiert**.
- **Redundanz:** vorhandene Skills `/security-review` und `/code-review`, eigene Reviewer-Agenten, `SICHERHEIT.md` und `PENTEST.md`.
- **Empfehlung: nicht.** Einzelne Skill-Texte allenfalls nach Zeilenprüfung als gepinnte Kopie. Ein konkreter Bedarf ist derzeit nicht erkennbar.

## 6. Ponytail (`skills/ponytail/SKILL.md`, 52 Zeilen; `skills/ponytail-review/SKILL.md`, 101 Zeilen)

- **Probiert:** Nur die beiden SKILL.md wurden gelesen (Pin `ebd8654c…`). Kein Plugin, keine Hooks, keine Statuszeile. `ponytail-review` wurde von Hand als Prüfliste auf den eigenen Diff aus Auftrag 1 angewendet: Archivsperre `d66ccdbb` und Folgefix `675fef98`.
- **Ergebnis der Anwendung** (Prüfdauer wenige Minuten, Gliederung nach Must/Should/Nice):
  - **Must fix:** keiner.
  - **Should fix (1):** `modulprotokollFaellig` zählt die jetzt ausgenommenen Bereichsprotokoll-Einträge auch nicht mehr unter `zurueckgehalten`. Der Löschlauf-Bericht (`aufbewahrung.mjs vorschau`) sagt dem Betreiber deshalb nicht, dass solche Einträge wegen der Archivsperre liegen bleiben. Ein eigener Zähler würde das sichtbar machen. Offen, an den Koordinator gemeldet.
  - **Nice to have (1):** zwei Sperren für denselben Fall, an der Route und in `bereichsprotokollArchivieren`. Nach der Ponytail-Regel „merge near-copies“ ein Kandidat, hier aber bewusst gewählt: Verteidigung in der Tiefe. Beide Wände sind durch je eine Mutation belegt. Damit ist es eine Entscheidung und kein Befund.
- **Nutzen:** Die Regel „Jeder Befund braucht einen konkreten Fall“ und die feste Gliederung sind eine gute, kurze Prüfvorlage. Inhaltlich überschneidet sie sich weitgehend mit `/code-review`.
- **Risiko:** Die Hooks (SessionStart, SubagentStart, UserPromptSubmit) injizieren versteckten Kontext und drängen zu Änderungen an `~/.claude/settings.json`. Daher **nur die Textdatei**. „Lazy“ darf Validierung und Rechteprüfung nicht kürzen; die SKILL.md nimmt das ausdrücklich aus.
- **Empfehlung: nur gezielt.** Den Text bei Bedarf in einen Review-Prompt geben, gepinnt. Nicht in alle Reviewer injizieren.

## 7. Apple Design (`skills/apple-design/SKILL.md`, 287 Zeilen)

- **Probiert:** Die SKILL.md (Pin `f2a50de0…`) wurde gelesen und auf die V4-Oberfläche (`src/v4/stil.js`, `src/gestalt/stil.js`, `src/App.jsx`) sowie die Archiv-Ansicht `src/module/bereichsplan-archiv.js` angewendet. Die Referenzbilder in `design/referenz/ansichten/{hell,dunkel}` sind PNGs; ein Abgleich erfolgte nur an den Stilen.
- **Ergebnis:**
  - Abschnitte 1–11 (Springs, Gesten, Momentum, Rubber-Banding) betreffen CENTRIC kaum. Es gibt kaum gezogene oder gewischte Interaktion.
  - **Bestätigt vorhanden** (§12/§14):
    - `prefers-reduced-transparency`-Rückfall für alle Glasflächen (`v4/stil.js:135`, `gestalt/stil.js:423`, `App.jsx:571`)
    - `@supports`-Rückfall ohne `backdrop-filter`
    - `prefers-reduced-motion` in 6 Dateien
    - Druckrückmeldung `.btn:active`
  - **Lücke (§14):** `prefers-contrast: more` und `forced-colors` kommen in `src/` **0-mal** vor. Glasflächen mit halbtransparentem Grund haben also keinen Hochkontrast-Rückfall. Das ist ein Kandidat für die WCAG-Arbeit (WP-40). Es wird hier nicht geändert, weil es außerhalb des Auftrags liegt.
  - **§16 Agency/Responsibility** an der Archiv-Ansicht: Die destruktive Aktion ist gesperrt und trägt einen sichtbaren Hinweis (`role="note"`). Nach einer Freigabe gilt eine ausdrückliche Bestätigung, und es gibt kein „erfolgreich“ ohne Serverbestätigung. Das ist konform.
- **Empfehlung: nur gezielt.** §12, §14, §15 und §16 als Prüfliste bei UI-Abnahmen. Bei Konflikten entscheidet die V4-Gestaltung. Keine Installation nötig, es ist reiner Text.

## 8. Elephant-Goldfish-Model (EGM)

- **Probiert:** Das vollständige `egm-review` hat fünf Stufen (Zoom-Out, Comprehension, Critic, Zoom-Out, Readiness) mit jeweils mehreren Subagenten. Es ist für **Design-Dokumente** gedacht und hätte das Worker-Budget gesprengt. Verwendet wurde nur der Kern der Methode: **ein** frischer Goldfish-Reviewer (Claude-Code-Subagent ohne Vorkontext) mit der Persona `agents/codebase_details.md`, Modus REVIEW, strikt lesend.
  - Zieldokument: die Behauptungen der Commits `d66ccdbb` und `675fef98` sowie die Invarianten A1–A12 (`WP19-MODULPLAN.md` 17.1).
  - Kontext: der Diff und die selbst gesuchten Aufrufer.
  - Ausdrücklich ohne meine Schlussfolgerungen.
- **Ergebnis:** siehe Abschnitt „EGM-Befund“ unten.
- **Kosten:** ein Subagentenlauf (zählt zum Worker-Budget). Es gibt keine Installation, kein Plugin, keinen Hook und keinen Netzabfluss außer dem Modell selbst.
- **Empfehlung: nur gezielt.** Ein Goldfish bei sicherheits- oder datenschutzrelevanten Entscheidungen, mit Zieldokument und Persona. Nicht der volle 5-Stufen-Ablauf vor jeder Reparatur.

### EGM-Befund (ein Goldfish-Lauf, Persona `codebase_details`: 185 s, 32 Toolaufrufe, rund 206 000 Subagent-Tokens)

- **Kernfrage bestätigt:** Kein Serverweg entfernt bei gesperrter Freigabe Bereichsprotokoll-Einträge. Geprüft hat der Goldfish selbständig diese Wege: PUT/Teilweg, Wiederherstellen, Bestand anlegen, Datenschutz- und Löschlauf, alle vier Verdrängungsstellen, Ausschalten, Ausnahmeweg Art. 16/17 und Migration. Vor der 423 werden nur Bremse und Spur geschrieben.
- **Neu gefunden** (nicht von meinem eigenen Ponytail-Review abgedeckt):
  - **2 Blocker (Doku-Drift):** `WP19-MODULPLAN.md` 17.1 (P3, P9, A3, A5, A8, A11) beschreibt noch Fristlauf und Abweisungen ohne die Serversperre.
  - **1 Major:** Die eine Konstante koppelt Archivierung und Fristlauf. Bei einer Freigabe würden Lücken- und Archivvermerke fristfällig, obwohl „dauerhaft“ zugesagt ist.
  - **1 Major:** drei weitere veraltete Dokumente (`ENTSCHEIDUNGEN-OFFEN.md`, `RECHTEMATRIX.md`, `CENTRIC-FUNKTIONEN.md`).
  - **4 Nits**, darunter ein Test, der die Mutation nicht fängt (der zweite F1-Fall läuft mit vorläufiger Regel immer grün), und ungleiche Antwortform der beiden 423-Wege.
- **Gemessener Nutzen:** Von 8 Befunden lagen 8 außerhalb dessen, was der eigene Review (Ponytail-Vorlage) gefunden hatte. Mindestens 6 sind unmittelbar umsetzbar. Die Unabhängigkeit vom Elephant-Kontext war hier der Hauptgewinn: Die Doku-Drift sieht man nur, wenn man die Zusagen neu gegen den Code liest.
- Die Befunde gingen an den Koordinator. Doku und Tests werden auf `w5/archivsperre` nachgezogen.

## Was bleibt, was zurückgenommen wurde

- Zurückgenommen: `~/werkzeugprobe/` vollständig gelöscht (Graphify-venv und -Index, RTK-Binary samt `recall.db`/`history.db`, Context-Mode-Installation samt `context.db`, ECC-`node_modules`, Messlogs, Skill-Kopien). Die von `rtk vitest` angelegte `.vitest/` im Worktree ist entfernt.
- Unverändert: `~/.claude` (23 Einträge vorher und nachher), `~/.claude/settings.json`, Plugins, Hooks, `agents.slice`, `~/development/scripts/agent-run`.
- Es bleibt nichts installiert. Die Node-24-Runtime (`~/.nvm/versions/node/v24.23.0`) war schon vorher vorhanden und wurde nur gelesen.
