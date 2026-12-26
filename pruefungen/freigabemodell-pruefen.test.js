/* ==========================================================================
   Freigabemodell-Prüfer (werkzeug/freigabemodell-pruefen.mjs, FREIGABE-S2) — mit Attrappe der GitHub-Antworten, ohne Netz.
   Geprüft: alles belegt in Ordnung ⇒ Exit 0; jede Lücke einzeln ⇒ Exit 1 (besonders L-3: fehlende Umgebung `produktion` mit Warnung);
   nicht belegbar ⇒ Exit 2, nie „in Ordnung“; Lücke vor unbekannt; der Prüfer schreibt nie (nur `gh api <Pfad>` ohne Methode,
   Felder oder Eingabe; jeder Versuch anders wirft); keine Werte, Titel oder Schlüssel in der Ausgabe.
   zeit-ok: keine Uhr, keine Datumswerte.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { leseGh, pruefeAlles, pruefeUmgebung, pruefeMainRegeln, pruefeGeheimnisse, pruefeDeployKey, pruefeCodeowners, exitCode } from "../werkzeug/freigabemodell-pruefen.mjs";

const fehler404 = () => Object.assign(new Error("Command failed"), { stderr: "gh: Not Found (HTTP 404)" });
const fehler403 = () => Object.assign(new Error("Command failed"), { stderr: "gh: Resource not accessible (HTTP 403)" });

const GUT = () => ({
  "repos/{owner}/{repo}/environments/produktion": { protection_rules: [
    { type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User", reviewer: { login: "betreiber-erfunden" } }] },
    { type: "branch_policy" }], can_admins_bypass: false, deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } },
  "repos/{owner}/{repo}/environments/produktion/deployment-branch-policies": { total_count: 1, branch_policies: [{ name: "main", type: "branch" }] },
  "repos/{owner}/{repo}/rules/branches/main": [
    { type: "deletion", ruleset_id: 7 }, { type: "non_fast_forward", ruleset_id: 7 },
    { type: "pull_request", ruleset_id: 7, parameters: { required_approving_review_count: 1, require_last_push_approval: true, dismiss_stale_reviews_on_push: true,
      required_review_thread_resolution: true, require_code_owner_review: true } },
    { type: "required_status_checks", ruleset_id: 7, parameters: { required_status_checks: [{ context: "pruefen" }] } }],
  "repos/{owner}/{repo}/rulesets/7": { enforcement: "active", bypass_actors: [] },
  "repos/{owner}/{repo}/actions/secrets": { total_count: 0, secrets: [] },
  "repos/{owner}/{repo}/environments/produktion/secrets": { total_count: 1, secrets: [{ name: "TOR_K2" }] },
  "repos/{owner}/{repo}/keys": [],
  "repos/{owner}/{repo}/contents/.github/CODEOWNERS?ref=main": { content: Buffer.from("# Kommentar\n*   @inhaber-erfunden\n/tor/ @inhaber-erfunden\n").toString("base64") },
});

/** Attrappe: Antworten je Pfad; ein Wert vom Typ Function wirft/liefert; fehlt der Pfad ⇒ 404. Protokolliert alle Aufrufe. */
function attrappe(antworten) {
  const aufrufe = [];
  const gh = (args) => {
    aufrufe.push(args);
    const a = antworten[args[1]];
    if (a === undefined) throw fehler404();
    if (typeof a === "function") return a();
    return JSON.stringify(a);
  };
  return { gh, aufrufe };
}
const mit = (aenderung) => { const a = GUT(); aenderung(a); return a; };

describe("Freigabemodell-Prüfer", () => {
  it("alles wirksam belegt ⇒ Exit 0; nur lesende Aufrufe `gh api <Pfad>`", () => {
    const { gh, aufrufe } = attrappe(GUT());
    const e = pruefeAlles(gh);
    expect(e.map((x) => [x.id, x.status])).toEqual([["umgebung", "ok"], ["main-regeln", "ok"], ["geheimnisse", "ok"], ["deploy-key", "ok"], ["codeowners", "ok"]]);
    expect(exitCode(e)).toBe(0);
    expect(aufrufe.length).toBeGreaterThan(5);
    for (const a of aufrufe) { expect(a.length).toBe(2); expect(a[0]).toBe("api"); expect(a[1]).not.toMatch(/^-/); }
  });

  it("L-3: fehlt die Umgebung produktion, ist das eine Lücke mit besonderer Warnung (Exit 1)", () => {
    const { gh } = attrappe(mit((a) => { delete a["repos/{owner}/{repo}/environments/produktion"]; }));
    const u = pruefeUmgebung((x) => leseGh(x, gh));
    expect(u.status).toBe("luecke");
    expect(u.warnung).toMatch(/^L-3: .*ohne Schutz/);
    expect(exitCode(pruefeAlles(gh))).toBe(1);
  });

  it("Umgebung: jede fehlende Schutzeinstellung ist eine Lücke", () => {
    const fall = {
      "kein Prüfer": (u) => { u.protection_rules = [{ type: "required_reviewers", prevent_self_review: true, reviewers: [] }]; },
      "Selbstfreigabe möglich": (u) => { u.protection_rules[0].prevent_self_review = false; },
      "Admin-Bypass": (u) => { u.can_admins_bypass = true; },
      "keine Zweigbeschränkung": (u) => { u.deployment_branch_policy = null; },
    };
    for (const [name, f] of Object.entries(fall)) {
      const { gh } = attrappe(mit((a) => f(a["repos/{owner}/{repo}/environments/produktion"])));
      expect(pruefeUmgebung((x) => leseGh(x, gh)).status, name).toBe("luecke");
    }
    const { gh } = attrappe(mit((a) => { a["repos/{owner}/{repo}/environments/produktion/deployment-branch-policies"].branch_policies = [{ name: "main" }, { name: "*" }]; }));
    expect(pruefeUmgebung((x) => leseGh(x, gh)).status).toBe("luecke");
    const g = attrappe(mit((a) => { a["repos/{owner}/{repo}/environments/produktion"].deployment_branch_policy = { protected_branches: true, custom_branch_policies: false }; }));
    expect(pruefeUmgebung((x) => leseGh(x, g.gh)).status).toBe("ok");
  });

  it("main-Regeln: jede fehlende Regel einzeln ⇒ Lücke; Bypass-Akteure und inaktives Ruleset ⇒ Lücke", () => {
    const entfernen = (typ) => (a) => { const k = "repos/{owner}/{repo}/rules/branches/main"; a[k] = a[k].filter((r) => r.type !== typ); };
    for (const typ of ["deletion", "non_fast_forward", "pull_request", "required_status_checks"]) {
      const { gh } = attrappe(mit(entfernen(typ)));
      expect(pruefeMainRegeln((x) => leseGh(x, gh)).status, typ).toBe("luecke");
    }
    for (const p of ["require_last_push_approval", "dismiss_stale_reviews_on_push", "required_review_thread_resolution", "require_code_owner_review"]) {
      const { gh } = attrappe(mit((a) => { a["repos/{owner}/{repo}/rules/branches/main"][2].parameters[p] = false; }));
      expect(pruefeMainRegeln((x) => leseGh(x, gh)).status, p).toBe("luecke");
    }
    const z = attrappe(mit((a) => { a["repos/{owner}/{repo}/rules/branches/main"][2].parameters.required_approving_review_count = 0; }));
    expect(pruefeMainRegeln((x) => leseGh(x, z.gh)).status).toBe("luecke");
    const b = attrappe(mit((a) => { a["repos/{owner}/{repo}/rulesets/7"].bypass_actors = [{ actor_type: "RepositoryRole" }]; }));
    expect(pruefeMainRegeln((x) => leseGh(x, b.gh)).hinweise.join(" ")).toMatch(/Bypass-Akteure: 1/);
    expect(pruefeMainRegeln((x) => leseGh(x, b.gh)).status).toBe("luecke");
    const i = attrappe(mit((a) => { a["repos/{owner}/{repo}/rulesets/7"].enforcement = "evaluate"; }));
    expect(pruefeMainRegeln((x) => leseGh(x, i.gh)).status).toBe("luecke");
    const k = attrappe(mit((a) => { a["repos/{owner}/{repo}/rules/branches/main"] = []; }));
    expect(pruefeMainRegeln((x) => leseGh(x, k.gh)).status).toBe("luecke");
  });

  it("Geheimnisse: auf Repository-Ebene ⇒ Lücke (nur Namen in der Ausgabe)", () => {
    const { gh } = attrappe(mit((a) => { a["repos/{owner}/{repo}/actions/secrets"] = { total_count: 1, secrets: [{ name: "GEHEIMNIS_NAME" }] }; }));
    const g = pruefeGeheimnisse((x) => leseGh(x, gh));
    expect(g.status).toBe("luecke");
    expect(g.hinweise.join(" ")).toMatch(/GEHEIMNIS_NAME/);
  });

  it("Deploy-Key: mit Schreibrecht ⇒ Lücke; nur lesend ⇒ in Ordnung; weder Titel noch Schlüssel in der Ausgabe", () => {
    const schreibend = attrappe(mit((a) => { a["repos/{owner}/{repo}/keys"] = [{ id: 1, title: "server-erfunden", key: "ssh-ed25519 AAAAGEHEIM", read_only: false }]; }));
    const d = pruefeDeployKey((x) => leseGh(x, schreibend.gh));
    expect(d.status).toBe("luecke");
    expect(JSON.stringify(d)).not.toMatch(/server-erfunden|AAAAGEHEIM/);
    const lesend = attrappe(mit((a) => { a["repos/{owner}/{repo}/keys"] = [{ id: 1, title: "x", key: "k", read_only: true }]; }));
    expect(pruefeDeployKey((x) => leseGh(x, lesend.gh)).status).toBe("ok");
  });

  it("CODEOWNERS: fehlend oder ohne Regel „*“ ⇒ Lücke", () => {
    const fehlt = attrappe(mit((a) => { delete a["repos/{owner}/{repo}/contents/.github/CODEOWNERS?ref=main"]; }));
    expect(pruefeCodeowners((x) => leseGh(x, fehlt.gh)).status).toBe("luecke");
    const ohne = attrappe(mit((a) => { a["repos/{owner}/{repo}/contents/.github/CODEOWNERS?ref=main"] = { content: Buffer.from("/tor/ @inhaber\n").toString("base64") }; }));
    expect(pruefeCodeowners((x) => leseGh(x, ohne.gh)).status).toBe("luecke");
  });

  it("nicht belegbar (403, API-Fehler) ⇒ „unbekannt“ und Exit 2, nie „ok“; eine belegte Lücke geht vor", () => {
    const alle = attrappe(Object.fromEntries(Object.keys(GUT()).map((k) => [k, () => { throw fehler403(); }])));
    const e = pruefeAlles(alle.gh);
    expect(e.map((x) => x.status)).toEqual(["unbekannt", "unbekannt", "unbekannt", "unbekannt", "unbekannt"]);
    expect(exitCode(e)).toBe(2);
    const gemischt = attrappe(mit((a) => { a["repos/{owner}/{repo}/keys"] = () => { throw fehler403(); }; a["repos/{owner}/{repo}/actions/secrets"] = { secrets: [{ name: "X" }] }; }));
    expect(exitCode(pruefeAlles(gemischt.gh))).toBe(1);
    expect(exitCode([])).toBe(0);
  });

  it("schreibt nie: nur `gh api <Pfad>`; Methode, Felder und Eingabe werfen", () => {
    const aus = () => "{}";
    expect(leseGh(["api", "repos/{owner}/{repo}"], aus)).toBe("{}");
    for (const args of [["api", "-X", "POST", "repos/x"], ["api", "repos/x", "-X", "PUT"], ["api", "repos/x", "-f", "a=b"], ["api", "repos/x", "--method=DELETE"],
      ["api", "repos/x", "--input", "datei"], ["api", "repos/x", "-F", "a=b"], ["secret", "set", "X"], ["api"], "api repos/x", []]) {
      expect(() => leseGh(args, aus), JSON.stringify(args)).toThrow(/nur lesende Aufrufe/);
    }
  });

  it("die Prüffunktionen erreichen die Schnittstelle nur über leseGh: eine schreibende Attrappe wird nie aufgerufen", () => {
    const { gh, aufrufe } = attrappe(GUT());
    pruefeAlles(gh);
    expect(aufrufe.filter((a) => a.includes("-X") || a.includes("--method") || a.includes("-f") || a.includes("--input"))).toEqual([]);
  });
});
