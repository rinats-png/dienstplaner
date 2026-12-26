# W230: Ponytail und ECC, Evaluation mit Messung (07.12.2026)

Ergänzt `WERKZEUG-ERPROBUNG-2026-12-03.md` (Abschnitte 5 und 6) und `V2-EXTERNE-WERKZEUGE-PRUEFUNG.md`; Bekanntes wird nicht wiederholt.

## Ergebnis

| Werkzeug / Baustein | Status | Entscheidung |
|---|---|---|
| Ponytail, Skill-Texte `ponytail`, `ponytail-review` | recherchiert, evaluiert; **Nutzen nicht nachgewiesen** | nicht integrieren |
| Ponytail, Plugin (Hooks und Band-Modul) | recherchiert (Quellcode gelesen) | **ausgeschlossen** |
| ECC `silent-failure-hunter` | recherchiert, evaluiert; **Nutzen nicht nachgewiesen** | nicht integrieren |
| ECC `security-review`, `search-first`, `context-budget` | recherchiert | ausgeschlossen |
| ECC `pr-test-analyzer`, `security-reviewer`, `iterative-retrieval` | recherchiert, nicht erprobt | nicht integrieren |
| ECC als Gesamtsystem/Installer/Hooks | bereits ausgeschlossen (03.12.) | bleibt |

Nichts ist installiert, konfiguriert oder aktiv. **Konfigurationsschritt für den Koordinator: keiner.**

## Quellen und Pins

- „Ponytail“ ist `https://github.com/DietrichGebert/ponytail`, belegt durch `docs/CENTRIC-AUFTRAG.md` Abschnitt 9 (Werkzeugkatalog). `dev2842000/ponytail-graphify` ist dort ein eigener Eintrag und bleibt verworfen.
- Ponytail: Tag `v5.3.3` = `7801d061243d7b753bad0e0b3c057cd250b11755` (29.10.2026), MIT, `package.json` ohne Installations-Lifecycle. Der Pin vom 03.12. (`ebd8654c…`) ist der Stand von `main`; gegenüber dem Tag weichen unter `skills/` und `hooks/` nur vier Hook-Dateien ab, die Skill-Texte sind gleich.
  - SHA-256 `skills/ponytail/SKILL.md`: `9badd22a32e19cb884e46dfa8d3aae82bb81dfa5484105b8b4f0262df823a509`
  - SHA-256 `skills/ponytail-review/SKILL.md`: `33fe4ebe22a460924e5d4a261e223df22e409cc94ab76182bee9fb91a3ef022e`
- ECC: `https://github.com/affaan-m/ECC`, Tag `v2.2.3` = `c05b2d6614f62f6db0047669aa4eefb223d478f9` (01.10.2026), MIT.
  - SHA-256 `agents/silent-failure-hunter.md`: `e5e2094c6f50cc515a77376331c78e4955d5ff16c7a0e5d8f6edec692b7ebd8d`

Beides wurde nur geklont (Scratchpad, ohne Git-Hooks). Kein `npm install`, kein Skript der Projekte ausgeführt.

## Quellcodebefund Ponytail-Plugin (v5.3.3)

- Hooks `SessionStart`, `SubagentStart`, `UserPromptSubmit`. `SubagentStart` injiziert die Regeln ohne gesetzten Matcher in **jeden** Subagenten, also auch in Reviewer. Das widerspricht dem Auftrag („Regeln nicht ungeprüft in sämtliche Reviewer injizieren“).
- `SessionStart` erzeugt per `git ls-files` eine Codekarte als Kontext, kopiert ein Statuszeilen-Skript nach `~/.claude` und fordert das Modell auf, `~/.claude/settings.json` zu ändern.
- Zweites Modul `hooks/band` (in `plugin.json` eingetragen): `ledger` ist standardmäßig an und schreibt nach jedem Zug Kosten, Token und Aufgabendaten nach `~/.config/ponytail/band/`. Netz nur, wenn `webhookUrl` gesetzt ist; dann gehen standardmäßig auch Aufgabennamen mit (`sendNames: true`).
- `/ponytail band import` liest die Sitzungsprotokolle **aller Projekte** unter `~/.claude/projects`. Unvereinbar mit der Projekttrennung.
- In den durchsuchten Hook-Dateien ist `register.tsx` die einzige Stelle mit Netzaufruf.

## Quellcodebefund ECC-Bausteine

- `silent-failure-hunter` (59 Zeilen) und `pr-test-analyzer` (54 Zeilen): reiner Text, keine URLs oder Installationsbefehle. Die Agentendefinition verlangt `Bash`; verwendet wurde nur der Text als Suchraster.
- `security-review` (511 Zeilen): allgemeine Web-Checkliste mit Supabase-, Next- und Solana-Anteilen; passt nicht zum Stack und doppelt `/security-review`.
- `search-first`, `context-budget`: verweisen auf externe Pakete, MCP bzw. `~/.claude`.
- Hooks im Tag: 24 Einträge in `hooks/hooks.json`; nicht aktiviert.

## Messung

Gleiches Modell (Sonnet), je Lauf ein frischer Agent, isolierte Kopie im Scratchpad, höchstens zwei gleichzeitig. Keine Zusatzkosten außerhalb des Abonnements. **Je Variante ein Lauf**: ein Hinweis, kein statistischer Beleg.

### Review: W227 im Stand vor dem Opus-Review (`515f9c7b..6a2eb800`)

Grundwahrheit sind die sechs aus der Nacharbeit `068b1d43` ablesbaren Befundgruppen M1–M3 und N1–N3 (N4 ließ sich nicht zuordnen).

| Lauf | Vorlage | Treffer von 6 | gemeldet | Token | Dauer |
|---|---|---|---|---|---|
| A | keine | 3 (M1, M2, M3) | 11 | 110.426 | 45 s |
| B | `ponytail-review` | 2 (M1, M2) | 11 | 114.972 | 59 s |
| C | `silent-failure-hunter` | 1 (M1) | 11 | 111.375 | 45 s |

Befunde außerhalb der Grundwahrheit hatten alle drei; sie wurden **nicht** auf Richtigkeit geprüft. Einzelne kamen nur in einem Lauf vor (B: Mailkontingent bei Crashloop; C: SIGPIPE bei abgerissener Verbindung; A: `df` ohne Zeitgrenze). Daraus folgt kein Vorteil einer Vorlage.

### Umsetzung: W227 „ungültige Zahlenwerte abweisen“ (Basis `068b1d43`)

Gleicher Auftragstext; Prüfung mit der den Läufen unbekannten Testdatei aus `48685166`.

| Lauf | Vorlage | fremde Tests | `alarm.sh` | Testzeilen | Token | Dauer |
|---|---|---|---|---|---|---|
| A | keine | 62/63 | +34 / −7 | +67 / −4 | 117.303 | 66 s |
| B | `ponytail` | 63/63 | +33 / −9 | +50 / −3 | 118.106 | 62 s |
| (tatsächlicher Commit) | – | – | +38 / −8 | +79 / −3 | – | – |

- Der Fehlschlag in A: unbekannte Kennung bei ungültiger Konfiguration liefert 1 statt wie bisher 2.
- A prüft die Zeilenform für alle `ALARM_*`-Namen, B nur für die elf Zahlennamen; `export ALARM_SENDEN=ja` bleibt in B still.
- Der Codeumfang ist praktisch gleich. Das Kernversprechen (kleinerer Diff) zeigte sich an dieser eng spezifizierten Aufgabe nicht.

### Nicht messbar

Wirkung bei offen formulierten Aufträgen (wo Überbau eher entsteht), Langzeitwirkung auf Nacharbeit und die Hooks im laufenden Betrieb (Aktivierung war ausgeschlossen).

### Grenzen der Isolation

Die Verzeichnisgrenze der Läufe war eine Anweisung, keine technische Sperre. Lauf B (Umsetzung) meldete selbst ein kurz angelegtes und wieder gelöschtes Hilfsskript eine Ebene über seinem Verzeichnis, innerhalb des Scratchpads.

## Folgerungen

1. Keine Integration. Die Arbeitsprinzipien in `WERKZEUGE-2026-12-03.md` bleiben unverändert und gelten nicht als Werkzeugintegration. Reviews und Sicherheitsprüfungen bleiben wie bisher.
2. `SITZUNGSSTART-WERKZEUGE.md` sieht in „Ablauf beim nächsten Start“, Schritt 3, noch die Installation von `ponytail@ponytail` und `ecc@ecc` vor. Empfehlung an den Koordinator: Schritt streichen (hier nicht geändert).
3. Neu prüfen nur bei konkretem Anlass, etwa wiederholt festgestelltem Überbau in Worker-Diffs. Dann nur den Skill-Text in einen einzelnen Umsetzungsauftrag geben, nie in Reviewer, und mit mindestens drei Aufgaben je Variante messen.
