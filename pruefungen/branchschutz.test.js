import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { schutzFuer, exitCode, ZWEIGE, SOLL, regelSoll, umgebungSoll, sollPruefen, VIER_AUGEN_ZWEIGE, UPDATE_ZWEIGE } from "../werkzeug/branchschutz-pruefen.mjs";
import { KONFIG_STANDARD } from "../werkzeug/release-pruefung.mjs";

/* Austauschbares gh: klassischer Schutz und Rulesets getrennt steuerbar. */
function fehler(text, stderr = "") { const e = new Error(text); e.stderr = stderr; return e; }
const mitGh = ({ klassisch, regeln }) => (args) => {
  const pfad = args[1];
  if (pfad.includes("/protection")) { if (klassisch instanceof Error) throw klassisch; return JSON.stringify(klassisch); }
  if (pfad.includes("/rules/branches/")) { if (regeln instanceof Error) throw regeln; return JSON.stringify(regeln); }
  throw new Error(`unerwarteter Aufruf ${pfad}`);
};
const NICHT_GESCHUETZT = fehler("Command failed", "gh: Branch not protected (HTTP 404)");
const KEIN_RECHT = fehler("Command failed", "gh: Must have admin rights to Repository. (HTTP 403)");

describe("Branchschutz-Prüfer (ohne Netz)", () => {
  it("überwacht mindestens Lease, Integration und main", () => {
    expect(ZWEIGE).toEqual(expect.arrayContaining(["koordination/lease", "integration/release-v4", "main"]));
  });

  it("kein Schutz irgendwo: belegte Lücke, Exit 1", () => {
    const r = schutzFuer("koordination/lease", mitGh({ klassisch: NICHT_GESCHUETZT, regeln: [] }));
    expect(r.status).toBe("luecke");
    expect(r.force).toBe(false);
    expect(r.loeschen).toBe(false);
    expect(exitCode([r])).toBe(1);
  });

  it("Ruleset mit non_fast_forward und deletion: geschützt", () => {
    const r = schutzFuer("koordination/lease", mitGh({ klassisch: NICHT_GESCHUETZT, regeln: [{ type: "non_fast_forward" }, { type: "deletion" }] }));
    expect(r.status).toBe("geschuetzt");
    expect(exitCode([r])).toBe(0);
  });

  it("klassischer Schutz mit gesperrtem Force-Push und Löschen: geschützt", () => {
    const r = schutzFuer("main", mitGh({ klassisch: { allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false } }, regeln: [] }));
    expect(r.status).toBe("geschuetzt");
  });

  it("nur Löschen gesperrt, Force-Push erlaubt: Lücke", () => {
    const r = schutzFuer("main", mitGh({ klassisch: { allow_force_pushes: { enabled: true }, allow_deletions: { enabled: false } }, regeln: [] }));
    expect(r.status).toBe("luecke");
    expect(r.force).toBe(false);
    expect(r.loeschen).toBe(true);
  });

  it("nur Force-Push gesperrt (Ruleset), Löschen nicht: Lücke", () => {
    const r = schutzFuer("main", mitGh({ klassisch: NICHT_GESCHUETZT, regeln: [{ type: "non_fast_forward" }] }));
    expect(r.status).toBe("luecke");
  });

  it("fail-closed: fehlende Berechtigung ohne Beleg ist 'unbekannt', nie 'geschützt'", () => {
    const r = schutzFuer("koordination/lease", mitGh({ klassisch: KEIN_RECHT, regeln: KEIN_RECHT }));
    expect(r.status).toBe("unbekannt");
    expect(exitCode([r])).toBe(2);
  });

  it("Beleg über Ruleset genügt auch, wenn der klassische Schutz nicht lesbar ist", () => {
    const r = schutzFuer("koordination/lease", mitGh({ klassisch: KEIN_RECHT, regeln: [{ type: "non_fast_forward" }, { type: "deletion" }] }));
    expect(r.status).toBe("geschuetzt");
  });

  it("Lücke wiegt schwerer als unbekannt; ok nur wenn alle geschützt", () => {
    const ok = { status: "geschuetzt" }, luecke = { status: "luecke" }, unb = { status: "unbekannt" };
    expect(exitCode([ok, unb, luecke])).toBe(1);
    expect(exitCode([ok, unb])).toBe(2);
    expect(exitCode([ok, ok])).toBe(0);
  });

  it("Branchname mit Schrägstrich wird URL-kodiert abgefragt", () => {
    const pfade = [];
    schutzFuer("koordination/lease", (args) => { pfade.push(args[1]); throw NICHT_GESCHUETZT; });
    expect(pfade.every((p) => p.includes("koordination%2Flease"))).toBe(true);
  });
});

/* ---------- Soll-Prüfung (--soll): Rulesets main/integration und Umgebung produktion, nur lesend, ohne Netz ---------- */
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/branchschutz-soll.json", import.meta.url), "utf8"));
const KOEDER = /KOEDER/;
/** gh-Attrappe: antwortet aus der Fixture (Pfad ohne "repos/{owner}/{repo}/"), protokolliert jeden Aufruf. */
const sollGh = (aenderung = {}, aufrufe = []) => (args) => {
  aufrufe.push(args);
  const pfad = String(args[1]).replace("repos/{owner}/{repo}/", "");
  const daten = { ...FIXTURE, ...aenderung };
  if (!(pfad in daten)) throw fehler("Command failed", `gh: Not Found (HTTP 404) ${pfad}`);
  if (daten[pfad] instanceof Error) throw daten[pfad];
  return JSON.stringify(daten[pfad]);
};
const klon = (x) => JSON.parse(JSON.stringify(x));

describe("Branchschutz-Prüfer: Soll für den Release Manager (Modell B, ohne Netz)", () => {
  it("Fixture im Soll: alle drei Gegenstände erfüllt, Exit 0", () => {
    const r = sollPruefen(sollGh());
    expect(r.map((x) => [x.gegenstand, x.status])).toEqual([
      ["Regeln main", "erfuellt"], ["Regeln integration/release-v4", "erfuellt"], ["Umgebung produktion", "erfuellt"],
    ]);
    expect(exitCode(r)).toBe(0);
  });

  it("nur lesend: jeder Aufruf ist ein einfaches gh api <pfad> ohne Methode, Felder oder Eingabe", () => {
    const aufrufe = [];
    sollPruefen(sollGh({}, aufrufe));
    expect(aufrufe.length).toBeGreaterThan(0);
    for (const a of aufrufe) {
      expect(a).toHaveLength(2);
      expect(a[0]).toBe("api");
      expect(a[1]).not.toMatch(/^-/);
    }
    const quelle = readFileSync(new URL("../werkzeug/branchschutz-pruefen.mjs", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/["'](-X|--method|-f|-F|--field|--raw-field|--input)["']/);
    expect(quelle).not.toMatch(/\b(PUT|PATCH|POST|DELETE)\b/);
  });

  it("Werte von Variablen erscheinen nie im Ergebnis, nur Namen", () => {
    const u = umgebungSoll(sollGh());
    const text = JSON.stringify(u);
    expect(text).not.toMatch(KOEDER);
    expect(text).toContain("DEPLOY_HOST");
    expect(text).toContain("DEPLOY_SSH_KEY");
  });

  it("integration/release-v4 ohne Regeln (Ist 2026-11-30): Abweichung mit allen drei fehlenden Regeln, Exit 1", () => {
    const r = regelSoll("integration/release-v4", sollGh({ "rules/branches/integration%2Frelease-v4": [] }));
    expect(r.status).toBe("abweichung");
    expect(r.befunde).toEqual(["Regel deletion fehlt", "Regel non_fast_forward fehlt", "Regel pull_request fehlt"]);
    expect(exitCode([r])).toBe(1);
  });

  it.each([
    ["Code-Owner-Review aus", "require_code_owner_review", false, /require_code_owner_review/],
    ["Freigabe am letzten Push aus", "require_last_push_approval", false, /require_last_push_approval/],
    ["veraltete Freigaben bleiben", "dismiss_stale_reviews_on_push", false, /dismiss_stale_reviews_on_push/],
    ["0 Freigaben", "required_approving_review_count", 0, /required_approving_review_count/],
  ])("main: %s ⇒ Abweichung", (_n, feld, wert, muster) => {
    const regeln = klon(FIXTURE["rules/branches/main"]);
    regeln.find((x) => x.type === "pull_request").parameters[feld] = wert;
    const r = regelSoll("main", sollGh({ "rules/branches/main": regeln }));
    expect(r.status).toBe("abweichung");
    expect(r.befunde.join(" ")).toMatch(muster);
  });

  it("main: Regel update ist Soll (E14 Z. 1216, WH8); fehlt sie, ist es eine Abweichung", () => {
    const ohne = klon(FIXTURE["rules/branches/main"]).filter((x) => x.type !== "update");
    const r = regelSoll("main", sollGh({ "rules/branches/main": ohne }));
    expect(r.status).toBe("abweichung");
    expect(r.befunde).toEqual(["Regel update fehlt"]);
    expect(exitCode([r])).toBe(1);
    // integration verlangt kein update
    expect(SOLL.zweige["integration/release-v4"].typen).not.toContain("update");
    expect(regelSoll("integration/release-v4", sollGh()).status).toBe("erfuellt");
  });

  it("main: update aus einem EIGENEN Ruleset genügt (wirksame Regeln), die Quelle wird genannt", () => {
    const r = regelSoll("main", sollGh());
    expect(r.status).toBe("erfuellt");
    expect(r.hinweise.join(" ")).toMatch(/update gesetzt \(Quelle: Ruleset 3/);
    // dieselbe Regel im selben Ruleset wie der Rest ist ebenso gültig
    const regeln = klon(FIXTURE["rules/branches/main"]);
    regeln.find((x) => x.type === "update").ruleset_id = 1;
    expect(regelSoll("main", sollGh({ "rules/branches/main": regeln })).status).toBe("erfuellt");
  });

  it("Bypass nicht lesbar (bypass_actors null) wird ausdrücklich gemeldet, nie als belegt; Ruleset-Namen erscheinen nicht", () => {
    const r = regelSoll("main", sollGh());
    expect(r.bypass.map((b) => [b.ruleset, b.lesbar])).toEqual([[1, false], [3, false]]);
    expect(r.hinweise.join(" ")).toMatch(/Bypass NICHT LESBAR \(Ruleset 1, 3;.*Bypass-Freiheit ist NICHT belegt/);
    expect(r.hinweise.join(" ")).not.toMatch(/Bypass.*(erfüllt|frei: ja|leer)/i);
    expect(JSON.stringify(r)).not.toMatch(KOEDER);
  });

  it("Bypass lesbar: nur Anzahl ausgewiesen, Ruleset-Lesefehler ⇒ ebenfalls nicht lesbar, Status der Regeln bleibt", () => {
    const lesbar = regelSoll("main", sollGh({ "rulesets/1": { id: 1, bypass_actors: [{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "pull_request" }] }, "rulesets/3": { id: 3, bypass_actors: [] } }));
    expect(lesbar.hinweise.join(" ")).toMatch(/Bypass Ruleset 1: 1 Eintrag/);
    expect(lesbar.hinweise.join(" ")).toMatch(/Bypass Ruleset 3: 0 Eintrag/);
    expect(lesbar.hinweise.join(" ")).not.toMatch(/NICHT LESBAR/);
    const gesperrt = regelSoll("main", sollGh({ "rulesets/1": KEIN_RECHT }));
    expect(gesperrt.bypass.find((b) => b.ruleset === 1).lesbar).toBe(false);
    expect(gesperrt.status).toBe("erfuellt");
  });

  it("Zweigliste kommt aus der Konfiguration des Gates E14, nicht aus einer zweiten Pflege", () => {
    expect(Object.keys(SOLL.zweige)).toEqual(KONFIG_STANDARD.erstwechselAusnahme.widerrufbuchProbe.vierAugenZweige);
    expect(VIER_AUGEN_ZWEIGE).toEqual(KONFIG_STANDARD.erstwechselAusnahme.widerrufbuchProbe.vierAugenZweige);
    const gate = readFileSync(new URL("../werkzeug/release-pruefung.mjs", import.meta.url), "utf8");
    // E14 und WH8 verlangen update nur für main: dasselbe gilt hier
    expect(gate).toMatch(/hat\("main", "update"\)/);
    expect(UPDATE_ZWEIGE).toEqual(["main"]);
    const quelle = readFileSync(new URL("../werkzeug/branchschutz-pruefen.mjs", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/nur für den Erstwechsel|kein Soll; E14/);
  });

  it("mehr Schutz ist keine Abweichung (zusätzliche Regeln, mehr Freigaben)", () => {
    const regeln = klon(FIXTURE["rules/branches/main"]);
    regeln.find((x) => x.type === "pull_request").parameters.required_approving_review_count = 2;
    regeln.push({ type: "required_status_checks", parameters: { required_status_checks: [{ context: "pruefen-a" }] } });
    expect(regelSoll("main", sollGh({ "rules/branches/main": regeln })).status).toBe("erfuellt");
  });

  it("Rulesets nicht lesbar ⇒ unbekannt (fail-closed, nie erfüllt), Exit 2", () => {
    const r = regelSoll("main", sollGh({ "rules/branches/main": KEIN_RECHT }));
    expect(r.status).toBe("unbekannt");
    expect(exitCode([r])).toBe(2);
  });

  const umgebung = (f) => { const u = klon(FIXTURE["environments/produktion"]); f(u); return { "environments/produktion": u }; };
  it.each([
    ["Admin-Bypass an", umgebung((u) => { u.can_admins_bypass = true; }), /Admin-Bypass/],
    ["Admin-Bypass fehlt in der Antwort", umgebung((u) => { delete u.can_admins_bypass; }), /Admin-Bypass/],
    ["keine Pflicht-Prüfer", umgebung((u) => { u.protection_rules = [{ type: "branch_policy" }]; }), /Pflicht-Prüfer/],
    ["Prüferliste leer", umgebung((u) => { u.protection_rules[0].reviewers = []; }), /Pflicht-Prüfer/],
    ["alle Zweige zulässig", umgebung((u) => { u.deployment_branch_policy = null; }), /Deployment-Zweige/],
    ["geschützte Zweige statt Liste", umgebung((u) => { u.deployment_branch_policy = { protected_branches: true, custom_branch_policies: false }; }), /Deployment-Zweige/],
    ["zusätzlicher Zweig", { "environments/produktion/deployment-branch-policies": { branch_policies: [{ name: "main", type: "branch" }, { name: "rc-*", type: "branch" }] } }, /Deployment-Zweige/],
    ["Tag statt Zweig main", { "environments/produktion/deployment-branch-policies": { branch_policies: [{ name: "main", type: "tag" }] } }, /Deployment-Zweige/],
    ["Variable fehlt", { "environments/produktion/variables?per_page=100": { variables: [{ name: "DEPLOY_USER", value: "KOEDER" }] } }, /Variable DEPLOY_HOST fehlt/],
    ["Secret fehlt", { "environments/produktion/secrets?per_page=100": { secrets: [{ name: "DEPLOY_SSH_KEY" }] } }, /Secret DEPLOY_KNOWN_HOSTS fehlt/],
  ])("Umgebung: %s ⇒ Abweichung", (_n, aenderung, muster) => {
    const u = umgebungSoll(sollGh(aenderung));
    expect(u.status).toBe("abweichung");
    expect(u.befunde.join(" ")).toMatch(muster);
    expect(JSON.stringify(u)).not.toMatch(KOEDER);
  });

  it("Umgebung fehlt (404) ⇒ Abweichung; Umgebung nicht lesbar (403) ⇒ unbekannt", () => {
    const fehlt = umgebungSoll((args) => { throw fehler("Command failed", `gh: Not Found (HTTP 404) ${args[1]}`); });
    expect(fehlt.status).toBe("abweichung");
    expect(fehlt.befunde.join(" ")).toMatch(/fehlt \(404\)/);
    const verboten = umgebungSoll(sollGh({ "environments/produktion": KEIN_RECHT }));
    expect(verboten.status).toBe("unbekannt");
  });

  it("Secrets nicht lesbar ⇒ unbekannt statt erfüllt", () => {
    const u = umgebungSoll(sollGh({ "environments/produktion/secrets?per_page=100": KEIN_RECHT }));
    expect(u.status).toBe("unbekannt");
  });

  it("Soll ist an Workflow und Gate gebunden: Umgebungsname, Zweig main, Namen aus deploy.yml, Code-Owner-Review (E14)", () => {
    expect(SOLL.umgebung.name).toBe("produktion");
    expect(SOLL.umgebung.zweige).toEqual(["main"]);
    const wf = readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
    expect(wf).toMatch(/environment: produktion/);
    for (const n of SOLL.umgebung.variablen) expect(wf).toContain(`vars.${n}`);
    for (const n of SOLL.umgebung.secrets) expect(wf).toContain(`secrets.${n}`);
    expect(Object.keys(SOLL.zweige).sort()).toEqual(["integration/release-v4", "main"]);
    for (const z of Object.values(SOLL.zweige)) expect(z.pullRequest.require_code_owner_review).toBe(true);
  });
});
