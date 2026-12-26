---
name: centric-crystal
description: Schutz-, Referenz- und Qualitätssystem für CENTRIC Crystal 1.5 (Light & Midnight Amber). Erzwingt Designbestandsschutz, Dienstplan-Dichteschutz, Token-Disziplin, WCAG 2.2 AA und deterministische Guard-Prüfungen.
---

# CENTRIC Crystal 1.5 Skill (`1.0.0`)

## 1. Absoluter Designbestandsschutz (§ 1)

- **Verbindlicher Standard:** **CENTRIC Crystal 1.5** in beiden Erscheinungsbildern **Crystal 1.5 Light** (`hell`, Soft Apricot) und **Midnight Amber** (`dunkel`), verankert in `src/v4/tokens.js` (`V4_TOKENS_VERSION = 4`), `DESIGN.md`, `src/crystal15/*`, `src/icons/*`, `src/tablet/*`, `src/app/{rahmen,start}-stil.js`.
- **`Crystal 1.6` verworfen:** Keine `Crystal 1.6`-Regeln, -Tokens oder -Muster anwenden.
- **Unantastbarer Bestand:** Bestehende Crystal-1.5-Tokens, Farbgruppen, 5 Marken-SVGs, `Geist`-Typografie, 103 Tabler-Icons (`src/icons/register.js`), WebGL-Hybrid-Glas und 5 Opak-Rückfälle werden **nicht** umgebaut oder ersetzt.
- **Offene Konflikte (`E1`–`E7`):** Werden ausschließlich als `ungeklaert` (`INFO`) dokumentiert und niemals eigenmächtig gelöst.
- **Baseline-Schutz:** Bestehende Altlasten in `rules/baseline-existing.json` nicht unaufgefordert anfassen; nur **neue** Verstöße im Diff blockieren (`auto_update_forbidden`).

## 2. 3-stufige UI-Relevanz-Triage

1. **`NONE`:** Reine Server-/Logik-/Doku-/Testaufgaben ohne sichtbare UI-Auswirkung -> Skill **nicht** laden.
2. **`INDIRECT`:** Backend-Texte, Datenfelder für Listen/Tabellen, Status-/Fehlermeldungen oder Druckvorlagen -> nur dieses `SKILL.md` + betroffene Referenz(en) laden.
3. **`DIRECT`:** JSX, CSS, Tokens, Layout, Glas, Icons, Motion, A11y, Responsive -> `SKILL.md` + gezielte `references/` + `crystal:guard`.

## 3. Acht Betriebsmodi (bedarfsgesteuertes Laden)

`references/` und `workflows/` **niemals** pauschal komplett laden; nur benötigte Dateien je Modus wählen:

| Modus | Zweck | Pflicht-Lektüre | Guard-Aufruf |
|---|---|---|---|
| `QUICK` | Kleiner UI-Fix / Vorabcheck | `references/design-tokens.md`, betroffene 1–2 Refs | `crystal:guard --mode QUICK` |
| `STANDARD` | Reguläre UI-Implementierung | `workflows/implementation.md` + Fach-Refs | `crystal:guard --mode STANDARD` |
| `DEEP` | Größere/mehrseitige UI-Änderung | + `responsive.md`, `accessibility.md`, `performance.md` | `crystal:guard --mode DEEP` |
| `AUDIT` | Read-only Bestandsprüfung | `workflows/audit.md` + betroffene Refs | `crystal:guard --mode AUDIT` |
| `MOTION` | Animation, Übergang, Drag, rAF | `references/motion.md`, `performance.md` | `crystal:guard --mode MOTION` |
| `REVIEW` | Isoliertes Diff-/PR-Review (ohne Cache) | `workflows/review.md` + `approved-exceptions.md` | `crystal:guard --mode REVIEW` |
| `GUARD` | Reine Regelprüfung auf Diff/Dateien | `rules/mandatory.json`, `advisory.json` | `crystal:guard --mode GUARD` |
| `REFERENCE` | Faktenabfrage ohne Codeänderung | Nur abgefragte `references/*.md` | optional / `NOT_APPLICABLE` |

## 4. Dienstplan-Dichteschutz (§ 4; Kernprinzip § 7)

Externe UI-Heuristiken treten hinter CENTRICs Fachanforderungen zurück:

- **Informationsdichte vor Weißraum-Dogma:** Monats-, Jahres- und Einsatzpläne sowie `.dicht` dürfen nicht durch generische Abstands- oder `44px`-Zellregeln aufgebläht werden. Für dichte Datenraster gilt WCAG `2.5.8` (`24×24px` Baseline); `44×44px` gilt für Touch-Controls und `pointer: coarse`.
- **Fachfarben vor Monoakzent:** Schichtfarben (`frueh`/`spaet`/`nacht`), Signal- und Kachelfarben (`akzent1..5`) sowie `Geist` + `Instrument Sans` sind geschützter Standard.
- **Glas & Verläufe geschützt:** Statisches `backdrop-filter`, Soft-Apricot-/Midnight-Amber-Verläufe und WebGL-Lichtbrechung sind erwünscht; verboten sind nur **animiertes** `backdrop-filter`, `transition: all`, `text-shadow`/`drop-shadow` in `crystal.css` und fremde Stacks (Tailwind, Google Fonts, fremde Icons).
- **Frequenz-Gate Motion:** Hochfrequente Aktionen (Monatswechsel, Schichtklick, Sortierung, Schnellsuche, `100+/Tag`) laufen mit **`0 ms`**.

## 5. Pflichtprüfung & Statuswerte

Vor Abschluss jeder `DIRECT`- oder `INDIRECT`-Aufgabe:
```bash
npm run crystal:guard -- --mode <MODUS> --diff HEAD --json
```
Verbindliche Statuswerte in allen Berichten:
- **`PASS`**: Alle Pflichtprüfungen und Guard-Checks bestanden.
- **`FAIL`**: Mindestens ein `BLOCKER` (`CC-M01..CC-M13`) oder fehlgeschlagener Pflicht-Test.
- **`WARNING`**: Keine `BLOCKER`, aber offene `advisory`-Hinweise (`CC-A01..CC-A09`).
- **`NOT_RUN`**: Prüfung nicht ausgeführt (z. B. kein Browser für Playwright) — **niemals** als `PASS` ausgeben.
- **`BLOCKED`**: Ausführung technisch/rechtlich blockiert (Ursache benennen).
- **`NOT_APPLICABLE`**: Prüfung für Aufgabe/Triage nicht zutreffend.

## 6. Kompaktes Worker-Übergabeformat

```text
TRIAGE: <NONE|INDIRECT|DIRECT> | MODUS: <MODUS> | STATUS: <6-Werte-Status>
REFS: <geladene references/*.md oder none>
GUARD: `npm run crystal:guard -- --mode <MODUS> --diff HEAD --json` -> <PASS|FAIL|WARNING|NOT_RUN>
BEFUNDE: <BLOCKER/WARNING/INFO mit pfad:zeile oder "keine">
OFFEN: <NOT_RUN-Checks, ungeloeste E1..E7 (ungeklaert), naechster Schritt>
```

## 7. Referenzen-Index

- System & Tokens: `crystal-system.md`, `design-tokens.md`, `colors.md`, `glass-surfaces.md`, `typography.md`, `spacing.md`
- UI-Bausteine: `components.md`, `tables.md`, `forms.md`, `navigation.md`
- Qualität & Grenzen: `responsive.md`, `accessibility.md`, `motion.md`, `performance.md`, `approved-exceptions.md`
- Regeln & Abläufe: `rules/*.json`, `workflows/*.md`, `provenance/SOURCES.md`
