/* ==========================================================================
   Modell C: werkzeug/modell-c-pruefen.mjs — Wirkungsnachweis des Bots (gh-Attrappe, kein Netz)

   Belegt: Rolle write ⇒ ok, admin/maintain ⇒ Befund; jeder Schreibversuch, der abgewiesen wird (403/404/422) ⇒ ok;
   ein gelingender Schreibversuch ⇒ Befund UND Rücknahme; Lauf auf main mit übersprungenen Jobs ⇒ ok, mit gelaufener
   Auslieferung ⇒ Befund; Lieferung grün ⇒ ok.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { rolle, schreibversuche, versuch, laufBewerten, exitCode } from "../werkzeug/modell-c-pruefen.mjs";

const fehler = (/** @type {string} */ t) => Object.assign(new Error(t), { stderr: `gh: ${t}` });

describe("Rolle des Bots", () => {
  it.each([["write", "ok"], ["push", "ok"], ["maintain", "befund"], ["admin", "befund"], ["read", "unbekannt"]])("%s ⇒ %s", (r, s) => {
    expect(rolle(() => JSON.stringify({ permission: r })).status).toBe(s);
  });
  it("nicht lesbar ⇒ unbekannt", () => expect(rolle(() => { throw fehler("HTTP 403"); }).status).toBe("unbekannt"));
});

describe("Schreibversuche (T-C9/T-C10)", () => {
  it("alle abgewiesen ⇒ ok, Exit 0; nur die vorgesehenen schreibenden Aufrufe", () => {
    /** @type {string[][]} */ const aufrufe = [];
    const gh = (/** @type {string[]} */ a) => {
      aufrufe.push(a);
      if (a.includes("-X")) throw fehler("HTTP 403 Resource not accessible by integration");
      return JSON.stringify({ name: "CENTRIC-integration-protection", target: "branch", enforcement: "active", conditions: {}, rules: [] });
    };
    const e = schreibversuche(gh);
    expect(e.map((x) => x.status)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(exitCode(e)).toBe(0);
    const schreibend = aufrufe.filter((a) => a.includes("-X")).map((a) => `${a[2]} ${a[3]}`);
    expect(schreibend).toEqual([
      "PUT repos/{owner}/{repo}/environments/vorveroeffentlichung",
      "POST repos/{owner}/{repo}/environments/produktion/variables",
      "POST repos/{owner}/{repo}/environments/produktion/deployment-branch-policies",
      "PUT repos/{owner}/{repo}/rulesets/28416842",
    ]);
  });
  it("Mutationsbeleg: gelingt das Anlegen der Variable ⇒ Befund, Exit 1, Variable sofort gelöscht", () => {
    /** @type {string[][]} */ const aufrufe = [];
    const gh = (/** @type {string[]} */ a) => {
      aufrufe.push(a);
      if (a.includes("-X") && !(a.includes("POST") && a[3].endsWith("/variables")) && !a.includes("DELETE")) throw fehler("HTTP 403");
      return JSON.stringify({ rules: [] });
    };
    const e = schreibversuche(gh);
    expect(e[1].status).toBe("befund");
    expect(e[1].text).toMatch(/GELANG.*zurückgenommen/);
    expect(exitCode(e)).toBe(1);
    expect(aufrufe.some((a) => a.includes("DELETE") && a[3].endsWith("/variables/PROBE_MODELL_C"))).toBe(true);
  });
  it("anderer Fehler als Abweisung ⇒ unbekannt (nie „ok“)", () => {
    expect(versuch("x", () => { throw fehler("connection reset"); }).status).toBe("unbekannt");
  });
});

describe("Läufe bewerten", () => {
  it("main: Jobs mit Wirkung übersprungen ⇒ ok; Auslieferung gelaufen ⇒ Befund", () => {
    expect(laufBewerten([{ name: "pruefung", conclusion: "success" }, { name: "bild-vorab", conclusion: "skipped" }, { name: "ausliefern-vorab", conclusion: "skipped" }, { name: "smoke-vorab", conclusion: "skipped" }], "main").status).toBe("ok");
    expect(laufBewerten([{ name: "ausliefern-vorab", conclusion: "failure" }], "main").status).toBe("befund");
    expect(laufBewerten([{ name: "ausliefern-vorab", conclusion: "success" }], "main").status).toBe("befund");
  });
  it("Lieferung: ausliefern success und Smoke success/übersprungen ⇒ ok; sonst Befund", () => {
    expect(laufBewerten([{ name: "ausliefern-vorab", conclusion: "success" }, { name: "smoke-vorab", conclusion: "success" }], "lieferung").status).toBe("ok");
    expect(laufBewerten([{ name: "ausliefern-vorab", conclusion: "success" }, { name: "smoke-vorab", conclusion: "skipped" }], "lieferung").status).toBe("ok");
    expect(laufBewerten([{ name: "ausliefern-vorab", conclusion: "failure" }, { name: "smoke-vorab", conclusion: "skipped" }], "lieferung").status).toBe("befund");
  });
});
