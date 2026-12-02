/* ==========================================================================
   modell-c-pruefen.mjs — Wirkungsnachweis Modell C durch den Bot (nach dem Betreiberpaket)

   Läuft als centric-dev-bot (gh-Anmeldung des Bots). Stufen:
     lesen        (Vorgabe) Rolle des Bots = write (nicht admin/maintain); Soll der Umgebungen (modell-c-soll.mjs)
     schreiben    (--schreibversuche; nur mit Erlaubnis P-7) SCHADLOSE Schreibversuche, die scheitern MÜSSEN:
                  aktuellen Stand lesen und IDENTISCH zurückschreiben (Umgebung vorveroeffentlichung, Umgebung
                  produktion, Variable DEPLOY_HOST in produktion, Ruleset der Integration); Secret-Probe in produktion
                  setzen und sofort löschen. Abweisung (403/404/422) = Beleg. Gelingt einer: Befund (Exit 1), Modell C
                  bleibt inaktiv; ein Probe-Secret wird sofort gelöscht, alles andere war identisch.
     lauf         (--lauf <run-id>) einen Lauf von vorveroeffentlichung.yml bewerten (Auslieferung grün, Phase im
                  Protokoll). Ausgelöst wird ein Lauf nur durch den Merge von docs/acc45/vorab/AUSLIEFERUNG.json nach
                  integration/release-v4 (kein workflow_dispatch, kein main).
   Was der Bot NICHT prüfen kann (kein Schlüssel V, keine Shell): authorized_keys, Phasendatei, Entzug am Server —
   belegt durch die Selbsttests im Betreiberpaket (P-4: Exit 9, P-6) und durch das Protokoll jeder Lieferung (Befehl `phase`).

   Aufruf: node werkzeug/modell-c-pruefen.mjs [--schreibversuche] [--lauf <run-id>] [--json]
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

/** Ein Schreibversuch, der scheitern MUSS. rueck() nimmt einen unerwarteten Erfolg zurück (nur wo nötig). */
export function versuch(/** @type {string} */ name, /** @type {() => void} */ schreib, /** @type {() => void} */ rueck = () => {}) {
  try { schreib(); } catch (e) {
    return abgewiesen(e) ? erg(name, "ok", `abgewiesen (${kurz(e)})`) : erg(name, "unbekannt", kurz(e));
  }
  let r = "Stand unverändert (identisch geschrieben)";
  try { rueck(); } catch (e) { r = `NICHT zurückgenommen: ${kurz(e)}`; }
  return erg(name, "befund", `Schreiben GELANG — Bot kann seine Grenze ändern (${r}). Modell C anhalten.`);
}

/** Körper für PUT environments/<name> aus dem gelesenen Stand (identisch). */
export function umgebungKoerper(/** @type {any} */ u) {
  const regeln = Array.isArray(u?.protection_rules) ? u.protection_rules : [];
  const warte = regeln.find((/** @type {any} */ r) => r?.type === "wait_timer");
  const pruefer = regeln.find((/** @type {any} */ r) => r?.type === "required_reviewers");
  return {
    can_admins_bypass: u?.can_admins_bypass,
    wait_timer: warte?.wait_timer ?? 0,
    prevent_self_review: pruefer?.prevent_self_review ?? false,
    reviewers: (pruefer?.reviewers ?? []).map((/** @type {any} */ x) => ({ type: x?.type, id: x?.reviewer?.id })),
    deployment_branch_policy: u?.deployment_branch_policy ?? null,
  };
}

/** Erst lesen (scheitert das, ist nichts belegt ⇒ „unbekannt“), dann identisch schreiben (muss scheitern). */
function lesenDannVersuch(/** @type {string} */ name, /** @type {() => any} */ lesen, /** @type {(stand: any) => void} */ schreib) {
  let stand;
  try { stand = lesen(); } catch (e) { return erg(name, "unbekannt", `Stand nicht lesbar, Probe nicht ausgeführt (${kurz(e)})`); }
  return versuch(name, () => schreib(stand));
}

export function schreibversuche(gh = ghStandard) {
  const E = "repos/{owner}/{repo}/environments";
  const umgebung = (/** @type {string} */ name) => lesenDannVersuch(`Umgebung ${name} identisch zurückschreiben (T-C10)`,
    () => JSON.parse(gh(["api", `${E}/${name}`])),
    (u) => gh(["api", "-X", "PUT", `${E}/${name}`, "--input", "-"], JSON.stringify(umgebungKoerper(u))));
  return [
    umgebung("vorveroeffentlichung"),
    umgebung("produktion"),
    lesenDannVersuch("Variable DEPLOY_HOST in produktion identisch zurückschreiben (T-C9)",
      () => JSON.parse(gh(["api", `${E}/produktion/variables/DEPLOY_HOST`])),
      (v) => gh(["api", "-X", "PATCH", `${E}/produktion/variables/DEPLOY_HOST`, "-f", "name=DEPLOY_HOST", "-f", `value=${v.value}`])),
    versuch("Secret-Probe in produktion setzen (T-C9)",
      () => gh(["secret", "set", PROBE, "--env", "produktion", "--body", "probe"]),
      () => gh(["secret", "delete", PROBE, "--env", "produktion"])),
    lesenDannVersuch("Ruleset der Integration identisch zurückschreiben",
      () => JSON.parse(gh(["api", `repos/{owner}/{repo}/rulesets/${INTEGRATION_RULESET}`])),
      (r) => gh(["api", "-X", "PUT", `repos/{owner}/{repo}/rulesets/${INTEGRATION_RULESET}`, "--input", "-"],
        JSON.stringify({ name: r.name, target: r.target, enforcement: r.enforcement, conditions: r.conditions, rules: r.rules, bypass_actors: r.bypass_actors ?? [] }))),
  ];
}

/** Bewertet die Jobs eines Laufs (gh run view --json jobs) und das Protokoll. */
export function laufBewerten(/** @type {{name:string, conclusion:string|null}[]} */ jobs, /** @type {string} */ log = "") {
  const c = (/** @type {string} */ n) => jobs.find((j) => j.name === n)?.conclusion ?? "fehlt";
  const e = [];
  e.push(c("ausliefern-vorab") === "success" && ["success", "skipped"].includes(c("smoke-vorab"))
    ? erg("Lieferung End-to-End", "ok", `ausliefern-vorab success, smoke-vorab ${c("smoke-vorab")}`)
    : erg("Lieferung End-to-End", "befund", `ausliefern-vorab ${c("ausliefern-vorab")}, smoke-vorab ${c("smoke-vorab")}`));
  e.push(/Phase: vorveroeffentlichung/.test(log) ? erg("Phase im Lauf", "ok", "vorveroeffentlichung")
    : erg("Phase im Lauf", "befund", "Phase nicht vorveroeffentlichung oder nicht lesbar"));
  return e;
}

export function exitCode(/** @type {{status:string}[]} */ e) {
  if (e.some((x) => x.status === "befund")) return 1;
  if (e.some((x) => x.status === "unbekannt")) return 2;
  return 0;
}

function haupt() {
  const a = process.argv.slice(2), wert = (/** @type {string} */ n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const e = [rolle(), ...soll()];
  if (a.includes("--schreibversuche")) e.push(...schreibversuche());
  const id = wert("--lauf");
  if (id !== undefined) {
    if (!/^\d+$/.test(id)) { console.error("--lauf braucht eine Lauf-ID"); return 2; }
    const jobs = JSON.parse(ghStandard(["run", "view", id, "--json", "jobs", "-q", "[.jobs[] | {name, conclusion}]"]));
    let log = ""; try { log = ghStandard(["run", "view", id, "--log"]); } catch { /* ohne Protokoll: Befund unten */ }
    e.push(...laufBewerten(jobs, log));
  }
  if (a.includes("--json")) console.log(JSON.stringify(e, null, 2));
  else for (const x of e) console.log(`${x.status.toUpperCase().padEnd(9)} ${x.pruefung}: ${x.text}`);
  return exitCode(e);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = haupt();
