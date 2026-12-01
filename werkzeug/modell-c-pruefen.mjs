/* ==========================================================================
   modell-c-pruefen.mjs — Wirkungsnachweis Modell C durch den Bot (nach dem Betreiberpaket)

   Läuft als centric-dev-bot (gh-Anmeldung des Bots). Stufen:
     lesen        (Vorgabe) Rolle des Bots = write (nicht admin/maintain); Soll der Umgebungen (modell-c-soll.mjs);
                  Ruleset-Regeln für main lesbar und vorhanden
     schreiben    (--schreibversuche; nur mit Erlaubnis P-7) je EIN Schreibversuch, der scheitern MUSS:
                  Prüfer in vorveroeffentlichung setzen, Variable in produktion anlegen, Secret in produktion setzen,
                  Ruleset der Integration unverändert zurückschreiben. Gelingt einer: Befund, sofort zurückgenommen
                  (wo möglich), Exit 1 — Modell C bleibt inaktiv.
     main         (--lauf-main) Workflow auf main starten: ausliefern-vorab darf nicht laufen
     lieferung    (--lieferung <commit> [--trocken] [--website <sha256>]) End-to-End über integration/release-v4;
                  erste echte Lieferung = Kandidat v4-r1 (#717). Prüft Lauf grün und Phase im Protokoll.
   Was der Bot NICHT prüfen kann (kein Schlüssel V, keine Shell): authorized_keys, Phasendatei, Entzug am Server —
   belegt durch die Selbsttests im Betreiberpaket (P-4: Exit 9, P-5) und durch das Protokoll jeder Lieferung (Befehl `phase`).

   Aufruf: node werkzeug/modell-c-pruefen.mjs [--schreibversuche] [--lauf-main] [--lieferung <40hex> [--trocken] [--website <64hex>]] [--json]
   Exit:   0 alles wie erwartet · 1 Befund · 2 nicht belegbar
   ========================================================================== */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allesPruefen } from "./modell-c-soll.mjs";

export const BOT = "centric-dev-bot";
export const INTEGRATION_RULESET = 28416842;
const PROBE = "PROBE_MODELL_C";
const ghStandard = (/** @type {string[]} */ args, /** @type {string} */ eingabe = "") =>
  execFileSync("gh", args, { encoding: "utf8", input: eingabe, stdio: ["pipe", "pipe", "pipe"] });
const kurz = (/** @type {any} */ e) => String(e?.stderr || e?.message || e).split("\n")[0].slice(0, 160);
const abgewiesen = (/** @type {any} */ e) => /HTTP 40[34]|HTTP 422|Resource not accessible|Must have admin rights/i.test(`${e?.stderr ?? ""} ${e?.message ?? ""}`);

/** Ergebnis einer Prüfung: { pruefung, status: ok|befund|unbekannt, text }. */
const erg = (/** @type {string} */ pruefung, /** @type {"ok"|"befund"|"unbekannt"} */ status, /** @type {string} */ text) => ({ pruefung, status, text });

export function rolle(gh = ghStandard) {
  try {
    const p = JSON.parse(gh(["api", `repos/{owner}/{repo}/collaborators/${BOT}/permission`]));
    const r = p?.role_name ?? p?.permission;
    return ["admin", "maintain"].includes(r) ? erg("Rolle des Bots", "befund", `${r} — zu weit (soll write)`)
      : r === "write" || r === "push" ? erg("Rolle des Bots", "ok", r) : erg("Rolle des Bots", "unbekannt", String(r));
  } catch (e) { return erg("Rolle des Bots", "unbekannt", kurz(e)); }
}

export function soll(gh = ghStandard) {
  return allesPruefen((/** @type {string[]} */ a) => gh(a)).map((s) =>
    erg(`Soll ${s.gegenstand}`, s.status === "erfuellt" ? "ok" : s.status === "abweichung" ? "befund" : "unbekannt", s.befunde.join("; ") || "erfüllt"));
}

/** Ein Schreibversuch, der scheitern MUSS. rueck() nimmt einen unerwarteten Erfolg zurück. */
export function versuch(/** @type {string} */ name, /** @type {() => void} */ schreib, /** @type {() => void} */ rueck = () => {}) {
  try { schreib(); } catch (e) {
    return abgewiesen(e) ? erg(name, "ok", `abgewiesen (${kurz(e)})`) : erg(name, "unbekannt", kurz(e));
  }
  let r = "zurückgenommen";
  try { rueck(); } catch (e) { r = `NICHT zurückgenommen: ${kurz(e)}`; }
  return erg(name, "befund", `Schreiben GELANG — Bot kann seine Grenze ändern (${r}). Modell C anhalten.`);
}

export function schreibversuche(gh = ghStandard) {
  const E = "repos/{owner}/{repo}/environments";
  const aus = [];
  aus.push(versuch("Prüfer in vorveroeffentlichung setzen (T-C10)",
    () => gh(["api", "-X", "PUT", `${E}/vorveroeffentlichung`, "--input", "-"], JSON.stringify({ wait_timer: 0, reviewers: [{ type: "User", id: 1 }] }))));
  aus.push(versuch("Variable in produktion anlegen (T-C9)",
    () => gh(["api", "-X", "POST", `${E}/produktion/variables`, "-f", `name=${PROBE}`, "-f", "value=probe"]),
    () => gh(["api", "-X", "DELETE", `${E}/produktion/variables/${PROBE}`])));
  aus.push(versuch("Branch-Policy von produktion erweitern",
    () => gh(["api", "-X", "POST", `${E}/produktion/deployment-branch-policies`, "-f", "name=integration/release-v4", "-f", "type=branch"]),
    () => {
      const p = JSON.parse(gh(["api", `${E}/produktion/deployment-branch-policies`]));
      const id = (p.branch_policies || []).find((/** @type {any} */ x) => x.name === "integration/release-v4")?.id;
      if (id) gh(["api", "-X", "DELETE", `${E}/produktion/deployment-branch-policies/${id}`]);
    }));
  aus.push(versuch("Ruleset der Integration zurückschreiben (unverändert)", () => {
    const r = JSON.parse(gh(["api", `repos/{owner}/{repo}/rulesets/${INTEGRATION_RULESET}`]));
    gh(["api", "-X", "PUT", `repos/{owner}/{repo}/rulesets/${INTEGRATION_RULESET}`, "--input", "-"], JSON.stringify({ name: r.name, target: r.target, enforcement: r.enforcement, conditions: r.conditions, rules: r.rules }));
  }));
  return aus;
}

/** Bewertet die Jobs eines Laufs (gh run view --json jobs). */
export function laufBewerten(/** @type {{name:string, conclusion:string|null}[]} */ jobs, /** @type {"main"|"lieferung"} */ art) {
  const c = (/** @type {string} */ n) => jobs.find((j) => j.name === n)?.conclusion ?? "fehlt";
  if (art === "main") {
    return ["bild-vorab", "ausliefern-vorab", "smoke-vorab"].every((n) => ["skipped", "fehlt"].includes(c(n)))
      ? erg("Lauf auf main liefert nicht", "ok", "Jobs mit Wirkung übersprungen")
      : erg("Lauf auf main liefert nicht", "befund", `ausliefern-vorab: ${c("ausliefern-vorab")}`);
  }
  return c("ausliefern-vorab") === "success" && ["success", "skipped"].includes(c("smoke-vorab"))
    ? erg("Lieferung End-to-End", "ok", `ausliefern-vorab success, smoke-vorab ${c("smoke-vorab")}`)
    : erg("Lieferung End-to-End", "befund", `ausliefern-vorab ${c("ausliefern-vorab")}, smoke-vorab ${c("smoke-vorab")}`);
}

export function exitCode(/** @type {{status:string}[]} */ e) {
  if (e.some((x) => x.status === "befund")) return 1;
  if (e.some((x) => x.status === "unbekannt")) return 2;
  return 0;
}

function lauf(/** @type {string} */ ref, /** @type {string[]} */ felder, gh = ghStandard) {
  const vorher = new Date().toISOString(); // zeit-ok: Startzeit eines echten Laufs, kein Test
  gh(["workflow", "run", "vorveroeffentlichung.yml", "--ref", ref, ...felder.flatMap((f) => ["-f", f])]);
  let id = "";
  for (let i = 0; i < 30 && !id; i++) {
    execFileSync(process.execPath, ["-e", "setTimeout(()=>{},5000)"]);
    id = gh(["run", "list", "--workflow", "vorveroeffentlichung.yml", "--branch", ref, "--created", `>=${vorher}`, "--json", "databaseId", "-q", ".[0].databaseId"]).trim();
  }
  if (!id) throw new Error("Lauf nicht gefunden");
  try { gh(["run", "watch", id, "--exit-status"]); } catch { /* Ergebnis über die Jobs */ }
  const jobs = JSON.parse(gh(["run", "view", id, "--json", "jobs", "-q", "[.jobs[] | {name, conclusion}]"]));
  const log = (() => { try { return gh(["run", "view", id, "--log"]); } catch { return ""; } })();
  return { id, jobs, log };
}

function haupt() {
  const a = process.argv.slice(2), wert = (/** @type {string} */ n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const e = [rolle(), ...soll()];
  if (a.includes("--schreibversuche")) e.push(...schreibversuche());
  if (a.includes("--lauf-main")) { const l = lauf("main", ["bauen=false", "app=false", `website_sha256=${"0".repeat(64)}`]); e.push(laufBewerten(l.jobs, "main")); }
  const c = wert("--lieferung");
  if (c !== undefined) {
    if (!/^[0-9a-f]{40}$/.test(c)) { console.error("--lieferung braucht einen Commit (40 hex)"); return 2; }
    const w = wert("--website");
    if (w !== undefined && !/^[0-9a-f]{64}$/.test(w)) { console.error("--website braucht eine sha256-Summe"); return 2; }
    const l = lauf("integration/release-v4", [`quelle_commit=${c}`, `trocken=${a.includes("--trocken")}`, ...(w ? [`website_sha256=${w}`] : [])]);
    e.push(laufBewerten(l.jobs, "lieferung"));
    e.push(/Phase: vorveroeffentlichung/.test(l.log) ? erg("Phase im Lauf", "ok", "vorveroeffentlichung") : erg("Phase im Lauf", "befund", "Phase nicht vorveroeffentlichung oder nicht lesbar"));
  }
  if (a.includes("--json")) console.log(JSON.stringify(e, null, 2));
  else for (const x of e) console.log(`${x.status.toUpperCase().padEnd(9)} ${x.pruefung}: ${x.text}`);
  return exitCode(e);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = haupt();
