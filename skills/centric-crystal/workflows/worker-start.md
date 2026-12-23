# Workflow: Worker-Start & Triage (`worker-start.md`)

1. **UI-Relevanz-Triage zuerst bestimmen (`AGENTS.md`):**
   - `NONE`: Keine UI-Relevanz -> `skills/centric-crystal/SKILL.md` **nicht** laden. Arbeit nach `CLAUDE.md` ausführen.
   - `INDIRECT`: Backend-/Validierungstexte, Fehlermeldungen, Listen-/Tabellenfelder, Druck-/Mailvorlagen -> `SKILL.md` + betroffene `references/` laden.
   - `DIRECT`: JSX, CSS, Tokens, Crystal 1.5, Icons, Motion, A11y, Responsive, Review -> `SKILL.md` + gezielte `references/` laden.
2. **Betriebsmodus wählen:** `QUICK`, `STANDARD`, `DEEP`, `AUDIT`, `MOTION`, `REVIEW`, `GUARD` oder `REFERENCE`.
3. **Schutzgrenzen prüfen:**
   - Betrifft die Aufgabe Pfade in `rules/protected-design.json`? Ohne explizite Betreiberfreigabe **keine** Änderungen an Crystal-1.5-Tokens, Marken-SVGs, Schriften oder `DESIGN.md`.
   - Berührt sie `E1`–`E7`? Als `ungeklaert` (`INFO`) belassen.
   - Berührt sie `src/ansichten/` oder gepinnte Dateien (`pruefungen/v4-3b-*.test.js`)? Keine Inline-Stile einführen, Pins prüfen.
4. **Gezielte Referenzen laden:** Nur die für den Task nötigen Dateien unter `references/` lesen (nie pauschal alle 15 Dateien).
5. **Übergabeformat vorbereiten:** Am Ende strikt den 6-Werte-Status (`PASS`, `FAIL`, `WARNING`, `NOT_RUN`, `BLOCKED`, `NOT_APPLICABLE`) im kompakten Übergabeblock melden.
