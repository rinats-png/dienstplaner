/* ==========================================================================
   Modell C, P-C3: werkzeug/modell-c-soll.mjs — Soll der Umgebung vorveroeffentlichung und Trennung von produktion

   gh-Attrappe (feste Antworten je API-Pfad, nur GET), ohne Netz. Soll ⇒ Exit 0; jede Aufweichung ⇒ Exit 1;
   nicht lesbar ⇒ Exit 2 (fail-closed); Werte erscheinen nie.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { allesPruefen, exitCode, VORAB_SOLL } from "../werkzeug/modell-c-soll.mjs";

const GEHEIM = "WERT-DARF-NIE-ERSCHEINEN";
const E = "repos/{owner}/{repo}/environments";
const umg = (/** @type {any} */ x = {}) => ({ can_admins_bypass: false, protection_rules: [], deployment_branch_policy: { protected_branches: false, custom_branch_policies: true }, ...x });
const liste = (/** @type {string} */ feld, /** @type {string[]} */ namen) => ({ total_count: namen.length, [feld]: namen.map((name) => ({ name, value: GEHEIM })) });
/** Soll-Zustand nach den Betreiberhandlungen G-3/G-4. */
const soll = () => /** @type {Record<string, any>} */ ({
  [`${E}/vorveroeffentlichung`]: umg(),
  [`${E}/vorveroeffentlichung/deployment-branch-policies`]: { branch_policies: [{ name: "integration/release-v4", type: "branch" }] },
  [`${E}/vorveroeffentlichung/variables?per_page=100`]: liste("variables", ["VORAB_USER"]),
  [`${E}/vorveroeffentlichung/secrets?per_page=100`]: liste("secrets", [...VORAB_SOLL.secrets]),
  [`${E}/produktion`]: umg({ protection_rules: [{ type: "required_reviewers", reviewers: [{ type: "User" }] }] }),
  [`${E}/produktion/deployment-branch-policies`]: { branch_policies: [{ name: "main", type: "branch" }] },
  [`${E}/produktion/variables?per_page=100`]: liste("variables", ["DEPLOY_HOST", "DEPLOY_USER"]),
  [`${E}/produktion/secrets?per_page=100`]: liste("secrets", ["DEPLOY_SSH_KEY", "DEPLOY_KNOWN_HOSTS"]),
});
const ghAus = (/** @type {Record<string, any>} */ a, /** @type {string[]} */ verboten = []) => (/** @type {string[]} */ args) => {
  expect(args[0]).toBe("api");
  expect(args).toHaveLength(2); // nur lesen: kein -X, kein -f
  if (verboten.includes(args[1])) throw Object.assign(new Error("HTTP 403"), { stderr: "gh: Resource not accessible by integration (HTTP 403)" });
  if (!(args[1] in a)) throw Object.assign(new Error("HTTP 404"), { stderr: "gh: Not Found (HTTP 404)" });
  return JSON.stringify(a[args[1]]);
};
const lauf = (/** @type {Record<string, any>} */ a, /** @type {string[]} */ v = []) => allesPruefen(ghAus(a, v));

describe("Soll Modell C (P-C3)", () => {
  it("Soll-Zustand ⇒ erfüllt, Exit 0; Werte erscheinen nirgends", () => {
    const e = lauf(soll());
    expect(e.map((x) => x.status)).toEqual(["erfuellt", "erfuellt"]);
    expect(exitCode(e)).toBe(0);
    expect(JSON.stringify(e)).not.toContain(GEHEIM);
  });
  it("heutiger Zustand (Umgebung fehlt) ⇒ Abweichung, Exit 1", () => {
    const a = soll();
    for (const k of Object.keys(a)) if (k.includes("/vorveroeffentlichung")) delete a[k];
    const e = lauf(a);
    expect(e[0].befunde).toEqual(["Umgebung vorveroeffentlichung fehlt (404)"]);
    expect(exitCode(e)).toBe(1);
  });
  it.each([
    ["main in vorveroeffentlichung", (/** @type {any} */ a) => { a[`${E}/vorveroeffentlichung/deployment-branch-policies`].branch_policies.push({ name: "main", type: "branch" }); }, /enthalten main/],
    ["Wildcard-Zweig", (/** @type {any} */ a) => { a[`${E}/vorveroeffentlichung/deployment-branch-policies`].branch_policies = [{ name: "*", type: "branch" }]; }, /≠ integration\/release-v4/],
    ["alle Zweige erlaubt", (/** @type {any} */ a) => { a[`${E}/vorveroeffentlichung`].deployment_branch_policy = null; }, /nicht auf eine eigene Liste/],
    ["Produktions-Secret in der Vorab-Umgebung", (/** @type {any} */ a) => { a[`${E}/vorveroeffentlichung/secrets?per_page=100`] = liste("secrets", [...VORAB_SOLL.secrets, "DEPLOY_SSH_KEY"]); }, /DEPLOY_SSH_KEY gehört zur Kundenauslieferung/],
    ["Secret fehlt", (/** @type {any} */ a) => { a[`${E}/vorveroeffentlichung/secrets?per_page=100`] = liste("secrets", ["VORAB_SSH_KEY"]); }, /Secret VORAB_HOST fehlt/],
    ["Integration in produktion", (/** @type {any} */ a) => { a[`${E}/produktion/deployment-branch-policies`].branch_policies.push({ name: "integration/release-v4", type: "branch" }); }, /produktion erlaubt zusätzlich integration/],
    ["Prüfer in produktion entfernt", (/** @type {any} */ a) => { a[`${E}/produktion`].protection_rules = []; }, /keine Pflicht-Prüfer/],
    ["Admin-Bypass produktion", (/** @type {any} */ a) => { a[`${E}/produktion`].can_admins_bypass = true; }, /Admin-Bypass/],
    ["Vorab-Secret in produktion", (/** @type {any} */ a) => { a[`${E}/produktion/secrets?per_page=100`] = liste("secrets", ["DEPLOY_SSH_KEY", "VORAB_SSH_KEY"]); }, /VORAB_SSH_KEY der Vorveröffentlichung steht in produktion/],
  ])("Mutationsbeleg: %s ⇒ Abweichung, Exit 1", (_n, f, re) => {
    const a = soll(); f(a);
    const e = lauf(a);
    expect(exitCode(e)).toBe(1);
    expect(e.flatMap((x) => x.befunde).join("\n")).toMatch(re);
  });
  it("nicht lesbar (403) ⇒ unbekannt, Exit 2 — nie „erfüllt“", () => {
    const e = lauf(soll(), [`${E}/vorveroeffentlichung/secrets?per_page=100`]);
    expect(e[0].status).toBe("unbekannt");
    expect(exitCode(e)).toBe(2);
  });
  it("Prüfer in der Vorab-Umgebung ist strenger und keine Abweichung", () => {
    const a = soll();
    a[`${E}/vorveroeffentlichung`].protection_rules = [{ type: "required_reviewers", reviewers: [{}] }];
    expect(exitCode(lauf(a))).toBe(0);
  });
});
