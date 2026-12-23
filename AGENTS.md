# CENTRIC – Agenten- und Worker-Projektanweisung

Verbindlich für alle Agenten, Worker, Reviewer und Worktrees im Repository `rinats-png/dienstplaner` (ergänzt [CLAUDE.md](CLAUDE.md) und [DESIGN.md](DESIGN.md)). Die optionale native Registrierung über `.agents/skills.json` (`entries: [{ path: "skills", include_only: ["centric-crystal"] }]`) wird separat durch den Betreiber freigegeben.

## 1. Verbindliche UI-Relevanz-Triage (Pflicht vor Lade-Entscheidung)

Jede Aufgabe ist vorab in genau eine Stufe einzuordnen:

- **`NONE`:** Reine Server-, Logik-, Fachrechen-, Konfigurations-, Doku- oder Nicht-UI-Testaufgaben ohne Änderung an JSX, CSS, HTML, SVG, Copy, A11y oder Layout.
  -> **`skills/centric-crystal/SKILL.md` NICHT vollständig laden** (Kontextschutz). Nur allgemeine Projektregeln aus `CLAUDE.md` beachten.
- **`INDIRECT`:** Änderungen an Backend-/Validierungstexten, Datenstrukturen für Listen/Tabellen, Fehlertexten, Statuscodes oder Druck-/Mailvorlagen mit sichtbarer UI-Auswirkung.
  -> `skills/centric-crystal/SKILL.md` laden und gezielt nur die betroffene Referenz unter `skills/centric-crystal/references/` lesen.
- **`DIRECT`:** Jede direkte Arbeit an UI-Komponenten, CSS, Tokens, Crystal-1.5-Flächen, Icons, Typografie, Navigation, Dialogen, Tabellen, Formularen, Responsive, A11y, Motion oder UI-Reviews.
  -> `skills/centric-crystal/SKILL.md` laden, nur aufgabenrelevante `references/` gezielt nachladen und vor Abschluss `npm run crystal:guard -- --mode <MODUS> --diff HEAD --json` ausführen.

## 2. Absoluter Designbestandsschutz (CENTRIC Crystal 1.5)

- **Einziger Designstandard:** **CENTRIC Crystal 1.5** (`hell` = Soft Apricot Light, `dunkel` = Midnight Amber), Token-Quelle `src/v4/tokens.js` (`V4_TOKENS_VERSION = 4`), Spezifikation `DESIGN.md`.
- **`Crystal 1.6` verworfen:** Keine Regeln, Tokens, Zweige oder Muster aus `Crystal 1.6` übernehmen.
- **Bestandsschutz:** Bestehende freigegebene Tokens, Farben, Glasflächen, Schriften (`Geist` vor `Instrument Sans`), Tabler-Icons (`src/icons/register.js`), die 5 kanonischen Marken-SVGs, Layouts und hohe Dienstplan-Informationsdichte nicht eigenmächtig umgestalten.
- **Offene Designkonflikte (`E1`–`E7`):** Bleiben `ungeklaert` (`INFO`), bis der Betreiber entscheidet und zugehörige Pins synchronisiert sind.
- **Fremd-Ökosysteme verboten:** Kein Tailwind CSS, keine Google-Fonts/CDNs, keine fremden Icon-Pakete, keine externen Agent-CLIs/Upload-Tools (`transitions-agent`/`-dev`/`-refine`).

## 3. Qualität, Verifikation & Öffentliches Repository

- **Statuswerte:** Prüfberichte nutzen strikt `PASS`, `FAIL`, `WARNING`, `NOT_RUN`, `BLOCKED`, `NOT_APPLICABLE`. Ohne ausgeführten Browser-Check gilt `NOT_RUN`, niemals `PASS`.
- **Evidenzpflicht:** Jeder Befund nennt `pfad:zeile`; kein Raten, keine stillen Ausnahmen.
- **Öffentliches Repo:** Keine lokalen Dateipfade, keine geheimen Ablagen, keine VPS-Aliase/IPs/Secrets und keine Betriebsgrößenmuster (`pruefungen/oeffentliche-angaben.test.js`).
- **Tests & Pins:** Nach UI-Änderungen betroffene Prüfungen (`pruefung:crystal-designsystem`, `pruefung:v4-tokens`, `pruefung:doku`, `npm run pruefung:centric-crystal`) ausführen; bestehende SHA-/Mess-Pins (`pruefungen/v4-3b-*.test.js`) beachten.
