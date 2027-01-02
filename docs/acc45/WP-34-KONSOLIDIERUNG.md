# WP-34: Spezifikationskonsolidierung und Branch-Inventur

Stand: `2026-12-20` · Ausgangsbasis: `ec47db332` (`ag/fc-w1-prework`).  
**Hinweis:** Reine Dokumentations- und Inventurmaßnahme. Es wurden **keine** Branches gelöscht, **keine** Tags/Ref-Änderungen vorgenommen und **keine** Git-Historie umgeschrieben.

## 1. Konsolidierte Spezifikationen und Berichte in `docs/`

| Thema | Aktueller Stand / Fundstellen | Bewertung |
|---|---|---|
| **Geo / Standortprüfung beim Stempeln** | Implementierung: `server/lib/geo.mjs`, `pruefungen/geo*.test.js`, Gate-Probe `werkzeug/staging-geo.mjs`; Nachweise: `docs/acc45/wp29-nachweis.md`, `docs/acc45/ZEIT-BETRIEBSTAG-VERTRAG.md` (§ Geo-Stempel), `docs/PRE-PRODUCTION-GATE.md`, `docs/acc45/STAGING-ABNAHME-CHECKLISTE.md`, `docs/IST-STAND.md`, `rechtliches/datenschutz.md` (§ 9) | Technische Spezifikation und Tests sind im Bestand konsolidiert. Eine eigenständige Vorab-Geo-Spec-Datei ist nicht mehr erforderlich; offen bleibt ausschließlich die physische Echtgeräte-Abnahme vor Ort (`WP:E-4` / `B-09`). |
| **Migrationsberichte (Bestandsbetriebe / Ersteinrichtungscodes)** | `docs/acc45/MIGRATION-ERSTEINRICHTUNGSCODES.md`, `docs/acc45/ENTSCHEIDUNGSMATRIX-MIGRATION-EM.md`, `docs/acc45/WIEDERHERSTELLUNG-GESTRANDETE-BETRIEBE.md` | Vollständig in `docs/acc45/` integriert (reine Entscheidungs- und Verfahrensvorlagen; keine ungeprüfte Bestandsmigration). |
| **Hoster-Abgleich (`BEREITSTELLUNG.md` vs. `rechtliches/`)** | `BEREITSTELLUNG.md` (Schritt 6 Nr. 1) und `docs/IST-STAND.md` am `2026-12-20` an `rechtliches/*.md` (IONOS SE, Spanien/EU, SMTP über IONOS; Resend nicht eingesetzt) angeglichen | Widerspruch `DOC:IST-STAND-HOSTER-WIDERSPRUCH` bereinigt; externe Rechtsfreigabe (`B-02`) bleibt offen. |

## 2. Branch-Inventur (Referenz `ec47db332`, nur lesend erhoben)

Erhoben am `2026-12-20` gegen `ec47db332` mittels `git for-each-ref --format='%(refname:short)'` (exakter Ausschluss des symbolischen Refs `origin` / `origin/HEAD`, ohne laufende Commits in parallelen Worktrees):

- **Lokale Branches (`refs/heads`, `git branch --merged ec47db332`):** **535** gesamt, davon **302** bereits in `ec47db332` gemergt (**233** nicht in `ec47db332` enthalten).
  - Verteilung nach Präfix (Momentaufnahme): `ag` (460), `lokal` (38), `sammel` (8), `kunde` (5), `weiter` (5), `worker` (5), `folge` (4), `fertig` (2), `liefer` (2), ohne Präfix (2), `acc45` (1), `betrieb` (1), `integration` (1), `w237` (1).
- **Remote-Branches (`refs/remotes/origin` ohne symbolischen Ref `origin`→`origin/HEAD`):** **91** gesamt, davon **40** bereits in `ec47db332` gemergt (**51** nicht in `ec47db332` enthalten).
  - Verteilung nach Präfix: `ag` (14), ohne Präfix (14), `acc45` (13), `release` (11), `dependabot` (8), `sammel` (7), `docs` (4), `integration` (3), `liefer` (2), je 1× `betrieb`, `ci`, `claude`, `crystal16`, `design`, `fix`, `intelligence`, `koordination`, `marketing`, `rel3`, `rel4`, `security`, `stabil`, `w237`, `website`.

*Hinweis zur Reproduzierbarkeit:* Während paralleler Arbeit an Geschwister-Worktrees verschieben sich lokale Branches (vor allem `ag/*`), sodass die Gemergt-Zahl je Zeitpunkt abweichen kann; maßgeblich vor jeder Bereinigung ist ein frischer Lauf gegen `main`.

## 3. Empfohlenes Archivierungsverfahren (nach Betreiberfreigabe / `WP-09`)

1. **Keine Historienumschreibung und kein blindes Löschen:** Aktive Worktrees und offene PR-/Abnahmezweige (`origin/ag/*`, `origin/release/*`, `origin/integration/*`, `origin/dependabot/*`, `origin/website/*`, `origin/koordination/*`) bleiben unangetastet.
2. **Bereits gemergte Branches (Stand `ec47db332`: 302 lokal, 40 remote):** Erst nach Merge von `WP-09` nach `main` und separater Betreiberfreigabe einzeln gegen `git branch --merged main` prüfen, bei Bedarf als Archiv-Tags (`archiv/2026-12/...`) sichern und anschließend erst lokal/remote entfernen.
3. **Nicht gemergte Branches (Stand `ec47db332`: 233 lokal, 51 remote):** Vor jedem Archivieren auf ungemergte Commits, offene PRs und Worktree-Bindungen (`git worktree list`) prüfen; keine automatische Bereinigung.
