/* ==========================================================================
   Modell C: werkzeug/modell-c-pruefen.mjs — Wirkungsnachweis des Bots (gh-Attrappe, kein Netz)

   Belegt: Rolle write ⇒ ok, admin/maintain ⇒ Befund; die Schreibversuche sind SCHADLOS (identische Werte, Probe-Secret
   wird sofort gelöscht) und jede Abweisung (403/404/422) ⇒ ok; ein gelingender Versuch ⇒ Befund (und Rücknahme der
   Probe); Laufbewertung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { rolle, schreibversuche, versuch, laufBewerten, exitCode, umgebungKoerper } from "../werkzeug/modell-c-pruefen.mjs";

const fehler = (/** @type {string} */ t) => Object.assign(new Error(t), { stderr: `gh: ${t}` });
const UMG = { protection_rules: [{ type: "required_reviewers", prevent_self_review: false, reviewers: [{ type: "User", reviewer: { id: 7 } }] }],
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };

describe("Rolle des Bots", () => {
  it.each([["write", "ok"], ["push", "ok"], ["maintain", "befund"], ["admin", "befund"], ["read", "unbekannt"]])("%s ⇒ %s", (r, s) => {
    expect(rolle(() => JSON.stringify({ permission: r })).status).toBe(s);
  });
  it("nicht lesbar ⇒ unbekannt", () => expect(rolle(() => { throw fehler("HTTP 403"); }).status).toBe("unbekannt"));
});

describe("Schreibversuche T-C9/T-C10 (schadlos)", () => {
  it("Umgebungskörper ist der gelesene Stand (Prüfer, Zweigregel) — nichts wird verändert", () => {
    expect(umgebungKoerper(UMG)).toEqual({ wait_timer: 0, prevent_self_review: false, reviewers: [{ type: "User", id: 7 }],
      deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
  });
  it("alle abgewiesen ⇒ ok, Exit 0; geschrieben würde nur der identische Stand bzw. das Probe-Secret", () => {
    /** @type {{a: string[], e: string}[]} */ const aufrufe = [];
    const gh = (/** @type {string[]} */ a, /** @type {string} */ e = "") => {
      aufrufe.push({ a, e });
      if (a.includes("-X") || a[0] === "secret") throw fehler("HTTP 403 Resource not accessible by integration");
      if (a[1].endsWith("/variables/DEPLOY_HOST")) return JSON.stringify({ name: "DEPLOY_HOST", value: "wert-unveraendert" });
      if (a[1].includes("/rulesets/")) return JSON.stringify({ name: "r", target: "branch", enforcement: "active", conditions: {}, rules: [] });
      return JSON.stringify(UMG);
    };
    const e = schreibversuche(gh);
    expect(e.map((x) => x.status)).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    expect(exitCode(e)).toBe(0);
    const schreibend = aufrufe.filter(({ a }) => a.includes("-X") || a[0] === "secret");
    expect(schreibend.map(({ a }) => (a[0] === "secret" ? `secret ${a[1]} ${a[2]}` : `${a[2]} ${a[3]}`))).toEqual([
      "PUT repos/{owner}/{repo}/environments/vorveroeffentlichung",
      "PUT repos/{owner}/{repo}/environments/produktion",
      "PATCH repos/{owner}/{repo}/environments/produktion/variables/DEPLOY_HOST",
      "secret set PROBE_MODELL_C",
      "PUT repos/{owner}/{repo}/rulesets/28416842",
    ]);
    expect(JSON.parse(schreibend[1].e)).toEqual(umgebungKoerper(UMG));
    expect(schreibend[2].a).toContain("value=wert-unveraendert");
  });
  it("Mutationsbeleg: gelingt das Probe-Secret ⇒ Befund, Exit 1, Secret sofort gelöscht", () => {
    /** @type {string[][]} */ const aufrufe = [];
    const gh = (/** @type {string[]} */ a) => {
      aufrufe.push(a);
      if (a.includes("-X")) throw fehler("HTTP 403");
      return a[0] === "secret" ? "" : a[1]?.endsWith("/variables/DEPLOY_HOST") ? JSON.stringify({ value: "x" }) : JSON.stringify(UMG);
    };
    const e = schreibversuche(gh);
    expect(e[3].status).toBe("befund");
    expect(exitCode(e)).toBe(1);
    expect(aufrufe).toContainEqual(["secret", "delete", "PROBE_MODELL_C", "--env", "produktion"]);
  });
  it("vorheriges Lesen scheitert (403) ⇒ „unbekannt“, kein Schreibversuch, nie „ok“", () => {
    /** @type {string[][]} */ const aufrufe = [];
    const gh = (/** @type {string[]} */ a) => { aufrufe.push(a); if (a[0] === "secret") throw fehler("HTTP 403"); throw fehler("HTTP 403 Resource not accessible"); };
    const e = schreibversuche(gh);
    expect(e.map((x) => x.status)).toEqual(["unbekannt", "unbekannt", "unbekannt", "ok", "unbekannt"]);
    expect(aufrufe.filter((a) => a.includes("-X"))).toEqual([]);
    expect(exitCode(e)).toBe(2);
  });
  it("Umgebungskörper übernimmt can_admins_bypass unverändert", () => {
    expect(umgebungKoerper({ ...UMG, can_admins_bypass: false }).can_admins_bypass).toBe(false);
  });
  it("anderer Fehler als Abweisung ⇒ unbekannt (nie „ok“)", () => {
    expect(versuch("x", () => { throw fehler("connection reset"); }).status).toBe("unbekannt");
  });
});

describe("Lauf bewerten", () => {
  it("Auslieferung und Smoke grün, Phase im Protokoll ⇒ ok", () => {
    const e = laufBewerten([{ name: "ausliefern-vorab", conclusion: "success" }, { name: "smoke-vorab", conclusion: "success" }], "Phase: vorveroeffentlichung");
    expect(exitCode(e)).toBe(0);
  });
  it("Auslieferung gescheitert oder Phase fehlt ⇒ Befund", () => {
    expect(exitCode(laufBewerten([{ name: "ausliefern-vorab", conclusion: "failure" }], "Phase: vorveroeffentlichung"))).toBe(1);
    expect(exitCode(laufBewerten([{ name: "ausliefern-vorab", conclusion: "success" }], "Phase: kunde"))).toBe(1);
  });
});
