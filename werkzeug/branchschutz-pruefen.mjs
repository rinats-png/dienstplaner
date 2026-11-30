/* ==========================================================================
   BRANCHSCHUTZ-PRÜFER — liest nur, ändert nie eine Einstellung.

   Die Lease (werkzeug/koordination.mjs) ist nur dann ein verlässlicher Schutz
   gegen parallele Koordinatoren, wenn niemand ihren Branch per Force-Push
   überschreiben oder löschen kann. Dieses Werkzeug prüft über die GitHub-REST-
   Schnittstelle, ob für die wichtigen Branches Force-Push UND Löschen
   tatsächlich gesperrt sind. Klassischer Branch-Schutz und Rulesets zählen.

   Fail-closed: Was sich nicht belegen lässt (Berechtigung fehlt, API-Fehler),
   gilt als NICHT geschützt.

   Soll-Prüfung (--soll, Release Manager Modell B, Schritt R0): zusätzlich,
   ebenfalls nur lesend (GET), ob die Ruleset-Regeln von `main` und
   `integration/release-v4` und die Umgebung `produktion` dem Soll
   entsprechen (SOLL unten). Von Variablen und Secrets werden nur die NAMEN
   ausgewertet; Werte werden sofort verworfen und nie ausgegeben.

   Aufruf:  node werkzeug/branchschutz-pruefen.mjs [--zweig NAME] [--soll] [--json]
   Exit:    0 alle geprüften Branches geschützt (mit --soll: und Soll erfüllt)
            1 mindestens eine belegte Lücke oder Soll-Abweichung
            2 nicht belegbar (API-Fehler / fehlende Berechtigung), keine belegte Lücke
   ========================================================================== */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Nur lesend: Zweigliste des Vier-Augen-Gates E14, damit die Liste nicht doppelt gepflegt wird.
import { KONFIG_STANDARD } from "./release-pruefung.mjs";

/** Branches, deren Force-Push und Löschen gesperrt sein müssen. */
export const ZWEIGE = Object.freeze([
  "koordination/lease",
  "integration/release-v4",
  "main",
]);

function ghStandard(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

/** 404 "Branch not protected" ist eine belegte Lücke, jeder andere Fehler ist nicht belegbar. */
const keinSchutz = (e) => /Branch not protected|HTTP 404/i.test(`${e?.stderr ?? ""} ${e?.stdout ?? ""} ${e?.message ?? ""}`);
const kurz = (e) => String(e?.stderr || e?.message || e).split("\n")[0].slice(0, 160);

/**
 * Prüft einen Branch. `gh` ist austauschbar (Prüfungen ohne Netz).
 * Rückgabe: { zweig, force, loeschen, status: "geschuetzt"|"luecke"|"unbekannt", hinweise[] }
 */
export function schutzFuer(zweig, gh = ghStandard) {
  const enc = encodeURIComponent(zweig);
  const hinweise = [];
  let force = false;
  let loeschen = false;
  let fehler = false;

  try {
    const p = JSON.parse(gh(["api", `repos/{owner}/{repo}/branches/${enc}/protection`]));
    if (p?.allow_force_pushes?.enabled === false) force = true;
    if (p?.allow_deletions?.enabled === false) loeschen = true;
    hinweise.push("klassischer Branch-Schutz vorhanden");
  } catch (e) {
    if (keinSchutz(e)) hinweise.push("kein klassischer Branch-Schutz");
    else { fehler = true; hinweise.push(`klassischer Schutz nicht lesbar: ${kurz(e)}`); }
  }

  try {
    const regeln = JSON.parse(gh(["api", `repos/{owner}/{repo}/rules/branches/${enc}`]));
    const typen = new Set(Array.isArray(regeln) ? regeln.map((r) => r?.type) : []);
    if (typen.has("non_fast_forward")) force = true;
    if (typen.has("deletion")) loeschen = true;
    hinweise.push(`Rulesets: ${typen.size ? [...typen].join(", ") : "keine Regeln"}`);
  } catch (e) {
    fehler = true;
    hinweise.push(`Rulesets nicht lesbar: ${kurz(e)}`);
  }

  const status = force && loeschen ? "geschuetzt" : fehler ? "unbekannt" : "luecke";
  return { zweig, force, loeschen, status, hinweise };
}

/** Exit-Code aus den Einzelergebnissen: Lücke/Abweichung vor unbekannt vor ok. */
export function exitCode(ergebnisse) {
  if (ergebnisse.some((e) => e.status === "luecke" || e.status === "abweichung")) return 1;
  if (ergebnisse.some((e) => e.status === "unbekannt")) return 2;
  return 0;
}

/* ------------------------------------------------ Soll-Prüfung (--soll) */

/**
 * Soll für Modell B (Release-Manager-Plan 2026-11-30, Abschnitte 1.1, 5 Block 0/1; Gate E14 und Wiederholung WH8 in
 * werkzeug/release-pruefung.mjs). Nur Mindestanforderungen: mehr Schutz ist nie eine Abweichung.
 * Die Zweigliste kommt aus der Konfiguration des Gates (vierAugenZweige), nicht aus einer zweiten Pflege hier.
 * Die Regel `update` auf `main` ist Soll: E14 (Erstwechsel) und WH8 (Wiederholung) verlangen sie als
 * Merge-Sperre für das Maschinenkonto. Sie darf aus einem eigenen Ruleset stammen; ausgewertet werden die
 * wirksamen Regeln aller Rulesets (rules/branches/<zweig>).
 */
export const VIER_AUGEN_ZWEIGE = Object.freeze([...KONFIG_STANDARD.erstwechselAusnahme.widerrufbuchProbe.vierAugenZweige]);
/** Zweige, auf denen E14 zusätzlich die Regel `update` verlangt (release-pruefung.mjs: hat("main", "update")). */
export const UPDATE_ZWEIGE = Object.freeze(["main"]);
const SOLL_ZWEIG_BASIS = { typen: ["deletion", "non_fast_forward", "pull_request"], pullRequest: { require_code_owner_review: true }, mindestFreigaben: 0 };
const SOLL_ZWEIG_EXTRA = {
  main: { pullRequest: { require_last_push_approval: true, dismiss_stale_reviews_on_push: true }, mindestFreigaben: 1 },
};
export const SOLL = Object.freeze({
  zweige: Object.freeze(Object.fromEntries(VIER_AUGEN_ZWEIGE.map((z) => {
    const x = SOLL_ZWEIG_EXTRA[z] ?? {};
    return [z, Object.freeze({
      typen: Object.freeze([...SOLL_ZWEIG_BASIS.typen, ...(UPDATE_ZWEIGE.includes(z) ? ["update"] : [])]),
      pullRequest: Object.freeze({ ...SOLL_ZWEIG_BASIS.pullRequest, ...(x.pullRequest ?? {}) }),
      mindestFreigaben: x.mindestFreigaben ?? SOLL_ZWEIG_BASIS.mindestFreigaben,
    })];
  }))),
  umgebung: Object.freeze({
    name: "produktion",
    zweige: Object.freeze(["main"]),
    variablen: Object.freeze(["DEPLOY_HOST", "DEPLOY_USER"]),
    secrets: Object.freeze(["DEPLOY_SSH_KEY", "DEPLOY_KNOWN_HOSTS"]),
  }),
});

const statusAus = (abweichungen, unbekannt) => (abweichungen.length ? "abweichung" : unbekannt.length ? "unbekannt" : "erfuellt");

/** Ruleset-Regeln eines Zweigs gegen das Soll. Rückgabe: { gegenstand, status, befunde[], hinweise[] }. */
export function regelSoll(zweig, gh = ghStandard, soll = SOLL.zweige[zweig]) {
  const gegenstand = `Regeln ${zweig}`;
  const abw = [], hinweise = [];
  if (!soll) return { gegenstand, status: "unbekannt", befunde: [`kein Soll für ${zweig} hinterlegt`], hinweise };
  let regeln;
  try {
    regeln = JSON.parse(gh(["api", `repos/{owner}/{repo}/rules/branches/${encodeURIComponent(zweig)}`]));
  } catch (e) {
    return { gegenstand, status: "unbekannt", befunde: [`Rulesets nicht lesbar: ${kurz(e)}`], hinweise };
  }
  if (!Array.isArray(regeln)) return { gegenstand, status: "unbekannt", befunde: ["Antwort ist keine Regelliste"], hinweise };
  const typen = new Set(regeln.map((r) => r?.type));
  for (const t of soll.typen) if (!typen.has(t)) abw.push(`Regel ${t} fehlt`);
  const pr = regeln.filter((r) => r?.type === "pull_request");
  if (pr.length) {
    // Mehrere Rulesets können je eine pull_request-Regel tragen; GitHub wendet alle an, also genügt eine je Eigenschaft.
    for (const [feld, wert] of Object.entries(soll.pullRequest)) {
      if (!pr.some((r) => r?.parameters?.[feld] === wert)) abw.push(`pull_request.${feld} ist nicht ${wert}`);
    }
    const max = Math.max(...pr.map((r) => Number(r?.parameters?.required_approving_review_count ?? 0)));
    if (!(max >= soll.mindestFreigaben)) abw.push(`pull_request.required_approving_review_count < ${soll.mindestFreigaben}`);
  }
  hinweise.push(`Regeltypen: ${typen.size ? [...typen].sort().join(", ") : "keine"}`);
  const num = (x, y) => x - y;
  if (soll.typen.includes("update") && typen.has("update")) {
    const quellen = [...new Set(regeln.filter((r) => r?.type === "update" && Number.isInteger(r?.ruleset_id)).map((r) => r.ruleset_id))].sort(num);
    hinweise.push(`Regel update gesetzt (Quelle: Ruleset ${quellen.join(", ") || "unbekannt"}; ausgewertet werden die wirksamen Regeln aller Rulesets)`);
  }
  // Bypass-Listen: nur ausgewiesen, nie als erfüllt behauptet. Das Maschinenkonto (Rolle write) sieht bypass_actors nicht.
  const bypass = [];
  for (const id of [...new Set(regeln.map((r) => r?.ruleset_id).filter(Number.isInteger))].sort(num)) {
    try {
      const rs = JSON.parse(gh(["api", `repos/{owner}/{repo}/rulesets/${id}`]));
      bypass.push(Array.isArray(rs?.bypass_actors) ? { ruleset: id, lesbar: true, anzahl: rs.bypass_actors.length } : { ruleset: id, lesbar: false });
    } catch (e) { bypass.push({ ruleset: id, lesbar: false, grund: kurz(e) }); }
  }
  const nichtLesbar = bypass.filter((b) => !b.lesbar).map((b) => b.ruleset);
  if (nichtLesbar.length) hinweise.push(`Bypass NICHT LESBAR (Ruleset ${nichtLesbar.join(", ")}; dieses Konto sieht bypass_actors nicht): Bypass-Freiheit ist NICHT belegt, nur durch Sichtprüfung des Betreibers`);
  for (const b of bypass.filter((x) => x.lesbar)) hinweise.push(`Bypass Ruleset ${b.ruleset}: ${b.anzahl} Eintrag/Einträge (das Soll prüft keinen Bypass)`);
  return { gegenstand, status: statusAus(abw, []), befunde: abw, hinweise, bypass };
}

/** Nur die Namen aus einer Listenantwort (Variablen/Secrets); Werte werden nie übernommen. */
function namenAus(antwort, feld) {
  const liste = antwort?.[feld];
  if (!Array.isArray(liste)) return null;
  return liste.map((x) => (typeof x?.name === "string" ? x.name : null)).filter(Boolean);
}

/** Umgebung `produktion` gegen das Soll (Prüfer, Admin-Bypass aus, nur main, Namen der Variablen/Secrets). */
export function umgebungSoll(gh = ghStandard, soll = SOLL.umgebung) {
  const gegenstand = `Umgebung ${soll.name}`;
  const abw = [], unb = [], hinweise = [];
  const basis = `repos/{owner}/{repo}/environments/${encodeURIComponent(soll.name)}`;
  const lies = (pfad, was) => {
    try { return JSON.parse(gh(["api", pfad])); } catch (e) {
      if (pfad === basis && /HTTP 404/i.test(`${e?.stderr ?? ""} ${e?.message ?? ""}`)) abw.push(`Umgebung ${soll.name} fehlt (404)`);
      else unb.push(`${was} nicht lesbar: ${kurz(e)}`);
      return undefined;
    }
  };
  const u = lies(basis, "Umgebung");
  if (u === undefined) return { gegenstand, status: statusAus(abw, unb), befunde: [...abw, ...unb], hinweise };
  if (u?.can_admins_bypass !== false) abw.push("Admin-Bypass ist nicht ausgeschaltet (can_admins_bypass ≠ false)");
  const pruefer = (Array.isArray(u?.protection_rules) ? u.protection_rules : []).filter((r) => r?.type === "required_reviewers");
  const anzahl = pruefer.reduce((n, r) => n + (Array.isArray(r?.reviewers) ? r.reviewers.length : 0), 0);
  if (anzahl < 1) abw.push("keine Pflicht-Prüfer (required_reviewers)");
  else hinweise.push(`Pflicht-Prüfer: ${anzahl}; prevent_self_review: ${pruefer.some((r) => r?.prevent_self_review === true) ? "an" : "aus"}`);
  const dbp = u?.deployment_branch_policy;
  if (!(dbp && dbp.custom_branch_policies === true && dbp.protected_branches === false)) abw.push("Deployment-Zweige nicht auf eine eigene Liste beschränkt");
  else {
    const p = lies(`${basis}/deployment-branch-policies`, "Deployment-Zweige");
    if (p !== undefined) {
      const namen = (Array.isArray(p?.branch_policies) ? p.branch_policies : [])
        .map((x) => `${x?.type === "tag" ? "tag:" : ""}${x?.name}`).sort();
      if (JSON.stringify(namen) !== JSON.stringify([...soll.zweige].sort())) abw.push(`Deployment-Zweige ${namen.join(", ") || "(leer)"} ≠ ${soll.zweige.join(", ")}`);
    }
  }
  for (const [feld, wort, sollNamen] of [["variables", "Variable", soll.variablen], ["secrets", "Secret", soll.secrets]]) {
    const antwort = lies(`${basis}/${feld}?per_page=100`, feld);
    if (antwort === undefined) continue;
    const namen = namenAus(antwort, feld);
    if (!namen) { unb.push(`${feld}: Antwort ohne Liste`); continue; }
    for (const n of sollNamen) if (!namen.includes(n)) abw.push(`${wort} ${n} fehlt`);
    hinweise.push(`${feld} (nur Namen): ${namen.length ? [...namen].sort().join(", ") : "keine"}`);
  }
  return { gegenstand, status: statusAus(abw, unb), befunde: [...abw, ...unb], hinweise };
}

/** Alle Soll-Prüfungen (nur lesend). */
export function sollPruefen(gh = ghStandard) {
  return [...Object.keys(SOLL.zweige).map((z) => regelSoll(z, gh)), umgebungSoll(gh)];
}

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }

function haupt() {
  const nur = arg("--zweig");
  const zweige = nur ? [nur] : ZWEIGE;
  const ergebnisse = zweige.map((z) => schutzFuer(z));
  const soll = process.argv.includes("--soll") ? sollPruefen() : [];
  if (process.argv.includes("--json")) console.log(JSON.stringify(soll.length ? { schutz: ergebnisse, soll } : ergebnisse, null, 2));
  else {
    for (const e of ergebnisse) {
      console.log(`${e.status.toUpperCase().padEnd(10)} ${e.zweig}  force-push gesperrt=${e.force ? "ja" : "nein"}  löschen gesperrt=${e.loeschen ? "ja" : "nein"}`);
      for (const h of e.hinweise) console.log(`           - ${h}`);
    }
    for (const s of soll) {
      console.log(`SOLL ${s.status.toUpperCase().padEnd(10)} ${s.gegenstand}`);
      for (const b of s.befunde) console.log(`           ! ${b}`);
      for (const h of s.hinweise) console.log(`           - ${h}`);
    }
  }
  if (exitCode(ergebnisse) !== 0) console.error("Lease ist KEIN verlässlicher Schutz, solange nicht alle Branches geschützt sind (docs/acc45/BETREIBER-BRANCHSCHUTZ.md).");
  if (exitCode(soll) !== 0) console.error("Soll für den Release Manager (Modell B) nicht belegt erfüllt: Ablauf hält an (Anhaltepunkt), Betreiber entscheidet.");
  return exitCode([...ergebnisse, ...soll]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = haupt();
