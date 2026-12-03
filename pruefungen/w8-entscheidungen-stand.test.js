// W8, 2026-12-03: Betreiberentscheidungen E-1 bis E-15 in ENTSCHEIDUNGEN-OFFEN.md und funktionen.json nachgezogen.
// Quelle: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md (acc45 3d1d433b).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const OFFEN = readFileSync("docs/acc45/ENTSCHEIDUNGEN-OFFEN.md", "utf8");
const BETREIBER = readFileSync("docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md", "utf8");
const FUNKTIONEN = JSON.parse(readFileSync("docs/kennzahlen/funktionen.json", "utf8")).funktionen;

/** Abschnitt einer Entscheidung: von „**E-n “ am Zeilenanfang bis zur nächsten Entscheidung oder Überschrift. */
function abschnitt(n) {
  const treffer = new RegExp(`^\\*\\*E-${n} (?!bis)`, "m").exec(OFFEN);
  if (!treffer) return "";
  const start = treffer.index;
  const rest = OFFEN.slice(start + 4);
  const ende = rest.search(/\n\*\*E-\d+ |\n## /);
  return OFFEN.slice(start, ende < 0 ? undefined : start + 4 + ende);
}

describe("ENTSCHEIDUNGEN-OFFEN: E-1 bis E-15 entschieden", () => {
  for (let n = 1; n <= 15; n++) {
    it(`E-${n} trägt den Entscheidungsvermerk und behält Empfehlung und Fundstellen`, () => {
      const a = abschnitt(n);
      expect(a).not.toBe("");
      expect(a).toContain("Entschieden am 03.12.2026");
      expect(a).toContain("ENTSCHEIDUNG-BETREIBER-2026-12-03.md");
      expect(a).toMatch(/Empfehlung/);
    });
  }

  it("Fundstellen bleiben erhalten (Stichproben aus E-11, E-12, E-13, E-14)", () => {
    expect(abschnitt(11)).toContain("`src/App.jsx` Z. 2126–2132");
    expect(abschnitt(12)).toContain("`src/marke.jsx` Z. 16–19");
    expect(abschnitt(13)).toContain("`server/lib/rechte.mjs` Z. 1687");
    expect(abschnitt(14)).toContain("`server/lib/regelwerk.mjs` Z. 945–989");
  });

  it("der Kopf nennt die Betreiberentscheidung", () => {
    expect(OFFEN.slice(0, 800)).toContain("ENTSCHEIDUNG-BETREIBER-2026-12-03.md");
  });
});

describe("Abschnitt „Noch offen“ = „Weiterhin offen“ der Betreiberdatei", () => {
  const weiter = BETREIBER.split("## Weiterhin offen (Betreiber)")[1].split("\n## ")[0];
  const themen = weiter.split("Zu jedem Thema")[0].replace(/\s+/g, " ").trim().replace(/\.$/, "").split(/; /).map((t) => t.trim());
  const noch = OFFEN.split("## 3. Noch offen")[1] ?? "";

  it("die Betreiberdatei nennt acht Themen", () => {
    expect(themen).toHaveLength(8);
  });

  it("jedes Thema steht im Abschnitt, und der Abschnitt hat genau so viele Punkte", () => {
    expect(noch).not.toBe("");
    const punkte = noch.split("\n").filter((z) => /^- /.test(z));
    expect(punkte).toHaveLength(themen.length);
    for (const t of themen) {
      const kern = t.replace(/^ggf\. /, "").split(/[ (,]/)[0];
      expect(punkte.some((p) => p.includes(kern)), `Thema „${t}“`).toBe(true);
    }
  });
});

describe("funktionen.json: keine Blockade mehr durch eine entschiedene Frage", () => {
  it("kein Blocker verweist noch auf eine offene Entscheidung in ENTSCHEIDUNGEN-OFFEN.md", () => {
    const alt = FUNKTIONEN.filter((f) => /Entscheidung E-\d+ in docs\/acc45\/ENTSCHEIDUNGEN-OFFEN\.md/.test(f.blocker));
    expect(alt.map((f) => f.nr)).toEqual([]);
  });

  it("freigewordene Funktionen tragen den Vermerk „entschieden E-n“ statt einer offenen Frage", () => {
    const erwartet = { W3: 10, Z8: 16, Z9: 8, Z11: 8, Z17: 6, K1: 6, K2: 6, K3: 6, K4: 6, P6: 9, T11: 9, D3: 6, D14: 5 };
    for (const [nr, e] of Object.entries(erwartet)) {
      const f = FUNKTIONEN.find((x) => x.nr === nr);
      expect(f.blocker, nr).toMatch(new RegExp(`entschieden E-${e}\\b`));
    }
  });
});
