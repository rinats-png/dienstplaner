# Archiv: frühere Prozesssteuerung (V1), außer Betrieb seit 2026-12-02

Anlass: Betreiberauftrag „Strategischer Neustart V2 – Deploy first – Audit – Fix – Ship“ (2026-12-02). Nichts wurde gelöscht; was die
Arbeitsweise automatisch beeinflussen konnte, liegt jetzt außerhalb der Ladepfade (`.claude/`, `CLAUDE.md`). Der Git-Verlauf bleibt.

## Was deaktiviert bzw. archiviert wurde

| Mechanismus | Zustand | Wo |
|---|---|---|
| Lean-Delivery-Skill `centric-lean-delivery` (v1.1.1) | aus `.claude/skills/` hierher verschoben, wird nicht mehr automatisch geladen | `docs/archiv/prozess-v1/centric-lean-delivery/SKILL.md` |
| `CLAUDE.md` mit Pflicht zum Lean-Delivery-Skill | ersetzt durch die Steuerung V2 | `CLAUDE.md` (Verlauf: `git log -- CLAUDE.md`) |
| Cloud-Routine „CENTRIC – Autonome Nachtentwicklung“ (`trig_0144efYeRu3BMqUGbXuGTDRB`, stündlich) | war bereits ausgeschaltet (`enabled:false`, geprüft 2026-12-02); nicht gelöscht, nur nicht wieder einschalten | Cloud-Einstellungen des Betreibers |
| Lease-Branch `koordination/lease` (Epoche 27, abgelaufen 2026-11-26) | inaktiv; nicht gelöscht. Wird von der neuen Arbeitsweise nicht verwendet | Remote-Branch |
| Supervisor `werkzeug/dauerlauf.mjs` | war nie aktiviert (Abschalter `CENTRIC_AUTONOMIE != ja`); bleibt als Werkzeug samt Tests in der CI | `werkzeug/` |
| Agentendokument `AGENTS.md` (Dateibesitz, Rollen) | aus `docs/acc45/` hierher verschoben (Codex/Agenten laden `AGENTS.md` verzeichnisbezogen) | `docs/archiv/prozess-v1/AGENTS-acc45.md` |
| Wiederaufnahme- und Autonomiedokumente | mit Banner „historisch, nicht aktiv“, werden von keinem Werkzeug automatisch geladen | `docs/acc45/WIEDERAUFNAHME.md`, `AUTONOMIE-ARCHITEKTUR.md` |
| Slash-Befehl `/design-aufspielen` (V3-Design, abgelöst durch V4 Glass) | aus `.claude/commands/` hierher verschoben, nicht mehr registriert | `docs/archiv/prozess-v1/design-aufspielen-V3.md` |
| `CLAUDE.md` (Steuerung V2 vom selben Tag) | auf Fakten und Grenzen gekürzt, keine Prozesssteuerung | `CLAUDE.md` |

Bewusst **nicht** verändert: GitHub-CI (alle Workflows, auch der wöchentliche Lauf in `lieferkette.yml`), Sicherung und Betriebs-
automatisierung, Release-Gates und Rulesets, CODEOWNERS, `deploy.yml`. Das sind Kontrollen, keine Entwicklungssteuerung.

## Einordnung des Altbestands

| Klasse | Beispiele | Status |
|---|---|---|
| Historisches Projektwissen | `docs/acc45/` (Nachweise, Abnahmen, Nachträge), `docs/STATUS-FERTIGSTELLUNG.md`, `docs/IST-STAND.md` | Lesen erlaubt; Stand am Code prüfen, nicht als Auftrag verstehen |
| Weiterhin gültige fachliche Anforderungen | `RECHTEMATRIX.md`, Fachnachweise, Regelwerk-Dokumente, `docs/handbuch/` | gültig |
| Weiterhin gültige Sicherheits-/Datenschutzanforderungen | `SICHERHEIT.md`, `docs/legal/`, `docs/acc45/ENTSCHEIDUNGSLISTE.md`, `docs/FREIGABEPAKET-BETREIBER.md`, Betreiberentscheidungen | gültig |
| Aktive Steuerung | `CLAUDE.md` (V2), `docs/acc45/RELEASE-PROZESS.md` (Release-Gates) | aktiv |
| Nicht mehr aktive Prozesssteuerung | dieses Verzeichnis, Lease/Dauerlauf, feste Schreiberzahl, Wellenplanung, Arbeitspaketmodell als alleinige Priorisierung | archiviert |

`docs/acc45/work-packages.json` bleibt Quelle des historischen Paketstatus. Es ist nicht mehr die alleinige Priorisierungsgrundlage;
Prioritäten ergeben sich künftig aus dem Produktaudit.

**Nachtrag 07.12.2026 (W229):** Die Paketwahl ist als neues, nur lesendes `werkzeug/naechstes-paket.mjs` wieder aktiv. Sie wertet nur Pakete
mit gepflegtem Feld `steuerung` aus (Blockade, Schreibbereich, Prüfmodell, Rang). Nach jedem Paketabschluss: Status in `work-packages.json`
setzen, `node werkzeug/acc45-backlog.mjs status-schreiben`, dann `node werkzeug/naechstes-paket.mjs`. Lease und Dauerlauf bleiben außer Betrieb.

## Außerhalb dieses Repositorys (nicht von hier änderbar, vom Betreiber zu prüfen)

Auf dem Entwicklungsrechner und in der Cloud-Umgebung können weitere Quellen alte Steuerung laden. Zu prüfen und ggf. zu archivieren:
`~/.claude/CLAUDE.md`, `~/.claude/skills/`, `~/.claude/commands/`, `~/.claude/settings*.json` (Hooks), installierte Plugins, MCP-Server
(`claude mcp list`), `~/.codex/` und `AGENTS.md` außerhalb des Repositorys, sowie geplante Cloud-Routinen unter claude.ai/code.
