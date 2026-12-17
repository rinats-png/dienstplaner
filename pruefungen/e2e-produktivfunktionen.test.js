/* ==========================================================================
   Browserbeleg der produktiven Funktionen vom 17.12.2026 (e2e/produktivfunktionen.spec.mjs, e2e/produktiv-lauf.mjs): Vertrag ohne Browser.

   Geprüft: Die Schalterliste des Laufs besteht aus bekannten Schaltern (RELEASE-SCHALTER.json, Schalterfunktion im Server), jeder gilt
   nur bei genau „true“, die Umgebung des Laufs setzt alle, die Spec überspringt sich ohne einen davon; die Code-Konstanten stehen im
   Quelltext auf true (kein Lade-Haken in e2e/); der Lauf geht über werkzeug/isoliert.sh und deckt die Projekte 1024x768 und 390x844 ab.
   Rein deterministisch: kein Browser, kein Netz, keine Uhr.
   Aufruf: npx vitest run pruefungen/e2e-produktivfunktionen.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PRODUKTIV_SCHALTER, produktivUmgebung, produktivAn } from "../e2e/produktiv-schalter.mjs";
import { VIEWPORTS } from "../e2e/umgebung.mjs";
import { AUSFALL_AN } from "../server/funktionen/ausfallvorschlag.mjs";
import { AENDERUNGEN_AN } from "../server/funktionen/planaenderungen.mjs";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const SPEC = lies("e2e/produktivfunktionen.spec.mjs");
const LAUF = lies("e2e/produktiv-lauf.mjs");
const SCHALTER_QUELLE = lies("server/lib/schalter.mjs") + lies("server/lib/jarbschg13.mjs");
const RELEASE = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen;
const PAKET = JSON.parse(lies("package.json"));

describe("Produktivfunktionen im Browser: Schalterliste", () => {
  it("dreizehn eindeutige Schalter in der Form der isolierten Läufe (kein Geheimnisname)", () => {
    expect(PRODUKTIV_SCHALTER.length).toBe(13);
    expect(new Set(PRODUKTIV_SCHALTER).size).toBe(13);
    for (const n of PRODUKTIV_SCHALTER) {
      expect(n, n).toMatch(/^CENTRIC_[A-Z0-9_]+$/);
      expect(n, n).not.toMatch(/PASSWORT|PASSWORD|TOKEN|SECRET|GEHEIM|SCHLUESSEL|KEY|PFEFFER|ADMIN|CODE/);
    }
  });
  it("jeder Schalter ist in RELEASE-SCHALTER.json geführt und im Quelltext des Servers nur bei genau „true“ an", () => {
    for (const n of PRODUKTIV_SCHALTER) {
      expect(RELEASE[n], n).toBeTruthy();
      expect(SCHALTER_QUELLE, n).toContain(`${n} === "true"`);
    }
  });
  it("die Umgebung des Laufs setzt alle auf genau „true“; ohne einen davon (oder mit anderer Schreibweise) bleibt die Spec aus", () => {
    const u = produktivUmgebung();
    expect(Object.keys(u).sort()).toEqual([...PRODUKTIV_SCHALTER].sort());
    expect(Object.values(u).every((w) => w === "true")).toBe(true);
    expect(produktivAn(u)).toBe(true);
    expect(produktivAn({})).toBe(false);
    for (const n of PRODUKTIV_SCHALTER) {
      const ohne = { ...u }; delete ohne[n];
      expect(produktivAn(ohne), `ohne ${n}`).toBe(false);
      expect(produktivAn({ ...u, [n]: "TRUE" }), `${n}=TRUE`).toBe(false);
      expect(produktivAn({ ...u, [n]: "1" }), `${n}=1`).toBe(false);
    }
  });
});

describe("Produktivfunktionen im Browser: Lauf und Spec", () => {
  it("die drei Code-Konstanten stehen im Quelltext auf true (der Lauf braucht keinen Lade-Haken)", () => {
    expect([AUSFALL_AN, AENDERUNGEN_AN, ENTWURFSMODELL_AN]).toEqual([true, true, true]);
    expect(LAUF).not.toMatch(/--import|NODE_OPTIONS/);
    expect(SPEC).not.toMatch(/--import|NODE_OPTIONS/);
  });
  it("der Lauf geht nur isoliert (werkzeug/isoliert.sh, Loopback) und setzt die Schalter aus der Liste", () => {
    expect(PAKET.scripts["e2e:produktiv"]).toMatch(/^werkzeug\/isoliert\.sh .*node e2e\/produktiv-lauf\.mjs/);
    expect(LAUF).toContain("produktivUmgebung()");
    expect(LAUF).toContain("e2e/produktivfunktionen.spec.mjs");
  });
  it("die Spec läuft in den Projekten 1024x768 und 390x844 und überspringt sich ohne die Schalter", () => {
    const projekte = /const PROJEKTE = (\[[^\]]*\]);/.exec(SPEC);
    expect(projekte).not.toBeNull();
    expect(JSON.parse(projekte[1])).toEqual(["1024x768", "390x844"]);
    for (const p of JSON.parse(projekte[1])) expect(VIEWPORTS.map((v) => v.id)).toContain(p);
    expect(LAUF).toContain("--project=1024x768");
    expect(LAUF).toContain("--project=390x844");
    expect(SPEC).toContain("test.skip(!produktivAn()");
  });
  it("jede der sieben Funktionen hat ihren Prüfpunkt P1 bis P7", () => {
    for (let i = 0; i <= 7; i++) expect(SPEC, `P${i}`).toMatch(new RegExp(`test\\("P${i} `));
  });
});
