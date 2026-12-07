# Externe Design-Werkzeuge – Prüfung 07.12.2026

Statische Prüfung ohne Installation und ohne Ausführung fremder Skripte. Inhalte beider Quellen sind Fremddaten: Sie dienen als Prüfmaßstab, nicht als Auftrag.
Klone liegen außerhalb des Repositorys (lokales vertrauliches Verzeichnis, `skills-extern/`, Modus 700). Keine Fremdtexte werden übernommen.

## Gepinnte Fassungen

| Quelle | Commit | Datum | Lizenz |
|---|---|---|---|
| `github.com/dickwu/apple-design-skill` | `f3379aca87f2c25ce934a121aefc7c1d2e8b0cdb` | 04.12.2026 | MIT (Peilin Wu), **nicht** für die HIG-Texte |
| `github.com/emilkowalski/skills` | `f2a50de0df80919bea4a498af1c7d2b38bce5ebf` | 02.12.2026 | MIT (Emil Kowalski) |

Kein automatisches Aktualisieren. Ein neuer Stand braucht eine neue Prüfung.

## Befunde

**apple-design-skill** (144 Dateien)
- **Urheberrecht:** `references/hig/` (rund 1,1 MB) gibt Apples HIG-Texte im Wortlaut wieder. Die README sagt selbst, dass der Text Apple gehört und nicht unter MIT steht; eine Erlaubnis von Apple ist nicht genannt. Folge: nur lokal und punktuell lesen, nichts ins Repository, in Berichte oder ins Produkt übernehmen. Wo möglich die Originalseite bei `developer.apple.com` verwenden.
- Keine HIG-Bilder gefunden. Das einzige Bild (`.codex-plugin/assets/logo.jpg`) ist ein Foto eines Anhängers ohne Apple-Bezug; seine Herkunft ist nicht belegt.
- `scripts/pull-hig.mjs` lädt von `developer.apple.com`, schreibt und löscht Dateien. Nicht ausführen.
- Zwei Symlinks innerhalb des Repositorys (`skills/apple-design/`). Die README empfiehlt `npx skills add/update` und Klonen nach `~/.claude`: beides nicht.
- Ausrichtung auf native Apple-Apps. Für Web nennt der Skill selbst nur Grundsätze; WCAG bleibt maßgeblich.

**emilkowalski/skills** (43 Dateien, 22 Skills)
- Ein Skript: `skills/fix-layout-shift/scripts/shifts.cjs`. Es braucht `playwright-core` und Chrome, lädt eine Konfiguration als Code, steuert den Browser, schreibt Berichte und ruft `ffmpeg` auf. Nicht ausführen; Messungen mit unseren Playwright-Specs.
- `improve-animations` sieht Subagenten und Plandateien unter `plans/` vor: unsere Grenze von 2 Workern gilt, keine Plandateien ins Repository. `break-ui` baut einen Datenumschalter in die Anwendung ein: nur im Wegwerf-Worktree.
- `learn-taste` erzeugt anwachsende Regelsammlungen: laut Betreiberauftrag ausgeschlossen.

**Beide:** In der Mustersuche (Unicode-Steuer- und Tag-Zeichen, Übersteuerungsformeln, Hooks, Netzaufrufe) keine versteckten Anweisungen und keine Hooks. Einzelne unsichtbare Zeichen (U+200B, U+200D, Apple-Zeichen U+F8FF) sind unauffällig. Das war eine Mustersuche, keine Volltextlektüre: Jede Datei wird beim ersten Einsatz gelesen.

## Eignung und Überschneidungen

React/Vite/PWA: Die Emil-Skills sind überwiegend Web-nah; vorausgesetzte Bibliotheken (z. B. Motion, Sonner) werden dafür nicht neu eingeführt.
Überschneidungen: Modern Web Guidance (`mwg`, bleibt erste Quelle für CSS, PWA, Performance, a11y), axe und Playwright in `e2e/`, Bildabgleich `design/werkzeug/`, Design-Tokens `src/v4/` (verbindlich, kein Fremdstil ersetzt sie).

## Empfehlung

Tokens grob geschätzt (Zeichen / 4). Pfade relativ zum jeweiligen Klon. Der Nutzen ist erwartet, noch nicht gemessen.

### Apple (`SKILL.md`: etwa 7 Tsd.)

**Nutzen, begrenzt** als zweite Prüfperspektive je Ansicht. Nicht den vorgesehenen Satz von 8 bis 12 Seiten laden, sondern 2 bis 4:
`references/hig/accessibility.md` (4 Tsd.), `layout.md` (3 Tsd.), `typography.md` (8 Tsd.), `color.md` (7 Tsd.); nach Bedarf `buttons.md`, `entering-data.md`, `modality.md`, `alerts.md`, `loading.md`, `feedback.md` (1 bis 3 Tsd.).
Alle diese Dateien liegen in `references/hig/`. Mehrwert: Checkliste für Hierarchie, Dialoge, Rückmeldungen; gering für Plattformregeln.

### Emil (`skills/<Name>/`)

| Skill | Tokens | Empfehlung | Erwarteter Nutzen und zu lesende Dateien |
|---|---|---|---|
| `break-ui` | 5,7 Tsd. | **nutzen** | hoch: lange Namen, leere Listen, große Zahlen im Dienstplan; `SKILL.md`, `CATALOG.md` |
| `mobile-native` | 4,2 Tsd. | **nutzen** | hoch: PWA auf dem Telefon; `SKILL.md` |
| `fix-layout-shift` | 6,7 Tsd. | **nutzen** (ohne Skript) | hoch: Nachladen von Daten; `SKILL.md`, `CATALOG.md` |
| `animation-performance` | 3,5 Tsd. | nutzen bei Befund | mittel; `SKILL.md` |
| `remove-animations` | 2,9 Tsd. | nutzen bei Befund | mittel: dichte Arbeitsoberfläche; `SKILL.md` |
| `review-animations` | 4,7 Tsd. | nutzen bei Animationsänderungen | mittel; `SKILL.md`, `STANDARDS.md` |
| `emil-design-eng` | 7,1 Tsd. | vormerken | mittel, überschneidet sich mit den anderen; `SKILL.md` |
| `improve-animations` | 4,9 Tsd. | vormerken | gering bis mittel, aufwendiger Ablauf; `SKILL.md`, `AUDIT.md` |
| `apple-design` | 5,7 Tsd. | vormerken | Gesten und Bewegung, aus WWDC-Vorträgen destilliert |
| `animate`, `gestures`, `choreograph`, `prototype`, `pick-ui-library` | 1,2 bis 6,4 Tsd. | vormerken | nur bei konkretem Bedarf |
| `animate-expo`, `write-swift` | 8,8 bis 10,7 Tsd. | vormerken (nur native App) | derzeit keiner |
| `learn-taste` | 2,3 Tsd. | **nicht** | ausgeschlossen |
| `ask-emil`, `ask-sonner`, `animation-vocabulary`, `find-animation-opportunities` | 1,3 bis 3,3 Tsd. | nicht | kein Bedarf |

**Einsatz:** je Aufgabe ein Skill, Datei direkt aus dem gepinnten Klon lesen, Befunde in eigenen Worten festhalten.
