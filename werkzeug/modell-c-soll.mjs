/* ==========================================================================
   modell-c-soll.mjs — Soll-Prüfung der GitHub-Umgebung `vorveroeffentlichung` (Modell C, P-C3)

   Nur lesend (GET über `gh api`). Prüft, dass die Delegation technisch begrenzt ist und `produktion` unberührt bleibt:
     - `vorveroeffentlichung` existiert; Deployment-Zweige als eigene Liste, genau `integration/release-v4`, NIE `main`;
     - Namen: Variable VORAB_USER; Secrets VORAB_HOST, VORAB_SSH_KEY, VORAB_KNOWN_HOSTS, VORAB_APP_ZUGANG;
       KEIN Name der Kundenauslieferung (DEPLOY_*);
     - `produktion` unverändert getrennt: Pflicht-Prüfer, Admin-Bypass aus, eigene Zweigliste ohne
       `integration/release-v4`, keine VORAB_*-Namen.
   Von Variablen und Secrets werden nur die NAMEN ausgewertet; Werte nie. Fail-closed: Nicht Lesbares ist „unbekannt“.
   Die serverseitige Grenze (Phasendatei, Forced Command, sudo-Regel) prüft dieses Werkzeug nicht — dafür T-C4…T-C8.

   Folgearbeit: nach dem Merge von PR #696 in `werkzeug/branchschutz-pruefen.mjs --soll` einhängen.

   Aufruf:  node werkzeug/modell-c-soll.mjs [--json]
   Exit:    0 Soll erfüllt · 1 Abweichung · 2 nicht belegbar
   ========================================================================== */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const VORAB_SOLL = Object.freeze({
  name: "vorveroeffentlichung",
  zweige: Object.freeze(["integration/release-v4"]),
  variablen: Object.freeze(["VORAB_USER"]),
  secrets: Object.freeze(["VORAB_HOST", "VORAB_SSH_KEY", "VORAB_KNOWN_HOSTS", "VORAB_APP_ZUGANG"]),
  verbotenePraefixe: Object.freeze(["DEPLOY_"]),
});
export const PROD_NAME = "produktion";

const ghStandard = (/** @type {string[]} */ args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const kurz = (/** @type {any} */ e) => String(e?.stderr || e?.message || e).split("\n")[0].slice(0, 160);
const ist404 = (/** @type {any} */ e) => /HTTP 404/i.test(`${e?.stderr ?? ""} ${e?.message ?? ""}`);
const statusAus = (/** @type {string[]} */ abw, /** @type {string[]} */ unb) => (abw.length ? "abweichung" : unb.length ? "unbekannt" : "erfuellt");
const eigeneListe = (/** @type {any} */ u) => !!(u?.deployment_branch_policy && u.deployment_branch_policy.custom_branch_policies === true && u.deployment_branch_policy.protected_branches === false);
const pruefer = (/** @type {any} */ u) => (Array.isArray(u?.protection_rules) ? u.protection_rules : []).filter((/** @type {any} */ r) => r?.type === "required_reviewers");

/** Liest eine Umgebung samt Zweigliste und Namen (nie Werte). */
export function umgebungLesen(/** @type {string} */ name, gh = ghStandard) {
  const basis = `repos/{owner}/{repo}/environments/${encodeURIComponent(name)}`;
  /** @type {string[]} */ const unbekannt = [];
  const lies = (/** @type {string} */ pfad) => { try { return { wert: JSON.parse(gh(["api", pfad])) }; } catch (e) { return { fehler: e }; } };
  const u = lies(basis);
  if (u.fehler) {
    if (ist404(u.fehler)) return { fehlt: true, unbekannt };
    unbekannt.push(`Umgebung ${name} nicht lesbar: ${kurz(u.fehler)}`);
    return { fehlt: false, unbekannt };
  }
  /** @type {string[]|null} */ let zweige = null;
  if (eigeneListe(u.wert)) {
    const z = lies(`${basis}/deployment-branch-policies`);
    if (z.fehler) unbekannt.push(`Deployment-Zweige ${name} nicht lesbar: ${kurz(z.fehler)}`);
    else zweige = (Array.isArray(z.wert?.branch_policies) ? z.wert.branch_policies : []).map((/** @type {any} */ x) => `${x?.type === "tag" ? "tag:" : ""}${x?.name}`).sort();
  }
  /** @type {Record<string, string[]|null>} */ const namen = {};
  for (const feld of ["variables", "secrets"]) {
    const a = lies(`${basis}/${feld}?per_page=100`);
    const liste = a.fehler ? null : a.wert?.[feld];
    namen[feld] = Array.isArray(liste) ? liste.map((/** @type {any} */ x) => (typeof x?.name === "string" ? x.name : null)).filter(Boolean) : null;
    if (!namen[feld]) unbekannt.push(`${feld} ${name} nicht lesbar${a.fehler ? `: ${kurz(a.fehler)}` : " (Antwort ohne Liste)"}`);
  }
  return { fehlt: false, unbekannt, umgebung: u.wert, zweige, variablen: namen.variables, secrets: namen.secrets };
}

/** Soll der Umgebung vorveroeffentlichung. */
export function vorabSoll(gh = ghStandard) {
  const gegenstand = `Umgebung ${VORAB_SOLL.name}`;
  /** @type {string[]} */ const abw = [], hinweise = [];
  const t = umgebungLesen(VORAB_SOLL.name, gh);
  if (t.fehlt) return { gegenstand, status: "abweichung", befunde: [`Umgebung ${VORAB_SOLL.name} fehlt (404)`], hinweise };
  const unb = [...t.unbekannt];
  if (t.umgebung) {
    if (!eigeneListe(t.umgebung)) abw.push("Deployment-Zweige nicht auf eine eigene Liste beschränkt");
    else if (t.zweige) {
      if (t.zweige.includes("main")) abw.push("Deployment-Zweige enthalten main");
      if (JSON.stringify(t.zweige) !== JSON.stringify([...VORAB_SOLL.zweige])) abw.push(`Deployment-Zweige ${t.zweige.join(", ") || "(leer)"} ≠ ${VORAB_SOLL.zweige.join(", ")}`);
    }
    hinweise.push(`Pflicht-Prüfer: ${pruefer(t.umgebung).length ? "ja (strenger als Modell C)" : "keine (Delegation Modell C)"}`);
  }
  for (const [liste, wort, soll] of /** @type {[string[]|null|undefined, string, readonly string[]][]} */ ([[t.variablen, "Variable", VORAB_SOLL.variablen], [t.secrets, "Secret", VORAB_SOLL.secrets]])) {
    if (!liste) continue;
    for (const n of soll) if (!liste.includes(n)) abw.push(`${wort} ${n} fehlt`);
    for (const n of liste) if (VORAB_SOLL.verbotenePraefixe.some((p) => n.startsWith(p))) abw.push(`${wort} ${n} gehört zur Kundenauslieferung und darf in ${VORAB_SOLL.name} nicht stehen`);
    hinweise.push(`${wort}n (nur Namen): ${liste.length ? [...liste].sort().join(", ") : "keine"}`);
  }
  return { gegenstand, status: statusAus(abw, unb), befunde: [...abw, ...unb], hinweise };
}

/** produktion bleibt die Kundenauslieferung und kennt den Vorab-Pfad nicht. */
export function trennungSoll(gh = ghStandard) {
  const gegenstand = `Trennung ${PROD_NAME} ↔ ${VORAB_SOLL.name}`;
  /** @type {string[]} */ const abw = [], hinweise = [];
  const p = umgebungLesen(PROD_NAME, gh);
  if (p.fehlt) return { gegenstand, status: "abweichung", befunde: [`Umgebung ${PROD_NAME} fehlt (404)`], hinweise };
  const unb = [...p.unbekannt];
  if (p.umgebung) {
    if (!pruefer(p.umgebung).some((/** @type {any} */ r) => Array.isArray(r?.reviewers) && r.reviewers.length > 0)) abw.push(`${PROD_NAME} hat keine Pflicht-Prüfer`);
    if (p.umgebung.can_admins_bypass !== false) abw.push(`${PROD_NAME}: Admin-Bypass nicht ausgeschaltet`);
    if (!eigeneListe(p.umgebung)) abw.push(`${PROD_NAME}: Deployment-Zweige nicht auf eine eigene Liste beschränkt`);
    if (p.zweige) {
      for (const z of p.zweige) if (z !== "main") abw.push(`${PROD_NAME} erlaubt zusätzlich ${z}`);
      hinweise.push(`${PROD_NAME} Deployment-Zweige: ${p.zweige.join(", ") || "(leer)"}`);
    }
  }
  for (const [liste, wort] of /** @type {[string[]|null|undefined, string][]} */ ([[p.variablen, "Variable"], [p.secrets, "Secret"]])) {
    if (!liste) continue;
    for (const n of liste) if (n.startsWith("VORAB_")) abw.push(`${wort} ${n} der Vorveröffentlichung steht in ${PROD_NAME}`);
  }
  return { gegenstand, status: statusAus(abw, unb), befunde: [...abw, ...unb], hinweise };
}

export function exitCode(/** @type {{status: string}[]} */ ergebnisse) {
  if (ergebnisse.some((e) => e.status === "abweichung")) return 1;
  if (ergebnisse.some((e) => e.status === "unbekannt")) return 2;
  return 0;
}
export const allesPruefen = (gh = ghStandard) => [vorabSoll(gh), trennungSoll(gh)];

function haupt() {
  const ergebnisse = allesPruefen();
  if (process.argv.includes("--json")) console.log(JSON.stringify(ergebnisse, null, 2));
  else for (const s of ergebnisse) {
    console.log(`SOLL ${s.status.toUpperCase().padEnd(10)} ${s.gegenstand}`);
    for (const b of s.befunde) console.log(`           ! ${b}`);
    for (const h of s.hinweise) console.log(`           - ${h}`);
  }
  const code = exitCode(ergebnisse);
  if (code !== 0) console.error("Soll Modell C nicht belegt erfüllt: Modell C bleibt inaktiv (Anhaltepunkt), Betreiber entscheidet.");
  return code;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = haupt();
