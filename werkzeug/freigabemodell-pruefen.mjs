/* ==========================================================================
   FREIGABEMODELL-PRÜFER (FREIGABE-S2, Freigabemodell-Vorschlag 2026-11-24, S-2) — liest nur, ändert nie eine Einstellung.

   Prüft über die GitHub-REST-Schnittstelle (nur GET), ob die Grenzen des Freigabemodells tatsächlich wirken, nicht nur
   beschlossen sind (Betreiberentscheidung P2-47 B: „Die Wirksamkeit der technischen Berechtigungsgrenzen wird tatsächlich
   geprüft“):

     umgebung      Umgebung `produktion` vorhanden, Prüfer gesetzt, Selbstfreigabe gesperrt, Admin-Bypass aus, nur Zweig main.
                   FEHLT die Umgebung, ist das die Lücke L-3: Ein Lauf mit `ausliefern=true` legt sie laut GitHub-Dokumentation
                   OHNE Schutz automatisch an (besondere Warnung).
     main-regeln   Ruleset auf main: kein Löschen, kein Force-Push (Nicht-Fast-Forward), Pull Request mit mindestens einer
                   Freigabe, Freigabe nach dem letzten Push, veraltete Freigaben verfallen, Threads gelöst, Code-Owner-Review,
                   Pflicht-Statuschecks; kein Bypass-Akteur im wirksamen Ruleset (Admin-Bypass).
     geheimnisse   Geheimnisse nur in der Umgebung `produktion`: keines auf Repository-Ebene (nur Namen, nie Werte; die
                   Schnittstelle liefert keine Werte).
     deploy-key    Deploy-Keys lesend: keiner mit Schreibrecht (Lücke F-7), jeder andere nur als Hinweis (ohne Titel, ohne Schlüssel).
     codeowners    `.github/CODEOWNERS` auf main vorhanden und mit einer Regel `*`.

   Schreibt nie: Jeder Aufruf geht über `leseGh`, das nur reine Lese-Aufrufe zulässt (GET; keine Felder, kein --input, keine
   andere Methode). Fail-closed: Was sich nicht belegen lässt (Berechtigung fehlt, API-Fehler), gilt als NICHT belegt („unbekannt“),
   nie als in Ordnung. Ohne Netz und ohne `gh`: Exit 2.

   Aufruf:  node werkzeug/freigabemodell-pruefen.mjs [--json] [--umgebung NAME] [--zweig NAME]
   Exit:    0 alle Prüfungen belegt in Ordnung
            1 mindestens eine belegte Lücke
            2 nicht belegbar (API-Fehler, fehlende Berechtigung), keine belegte Lücke
   Ausgabe: Namen von Regeln, Umgebungen und Geheimnissen, Zahlen und Bewertungen; nie Werte, Titel, Schlüssel oder Kennungen.
   ========================================================================== */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const UMGEBUNG = "produktion";
export const ZWEIG = "main";

const ERLAUBT_NICHT = /^(-X|--method|-f|-F|--field|--raw-field|--input)(=|$)/;

/** Der einzige Aufrufweg: `gh api <Pfad>` ohne Methode, Felder oder Eingabe — also ein GET. */
export function leseGh(args, ausfuehren = (a) => execFileSync("gh", a, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })) {
  if (!Array.isArray(args) || args[0] !== "api" || args.length !== 2 || typeof args[1] !== "string" || args.some((a, i) => i > 0 && ERLAUBT_NICHT.test(a)))
    throw new Error("freigabemodell-pruefen: nur lesende Aufrufe `gh api <Pfad>` sind erlaubt.");
  return ausfuehren(args);
}

const nichtGefunden = (e) => /HTTP 404|Not Found/i.test(`${e?.stderr ?? ""} ${e?.stdout ?? ""} ${e?.message ?? ""}`);
const kurz = (e) => String(e?.stderr || e?.message || e).split("\n")[0].slice(0, 160);
const R = "repos/{owner}/{repo}";

/** @returns {{id: string, titel: string, status: "ok"|"luecke"|"unbekannt", hinweise: string[], warnung?: string}} */
const ergebnis = (id, titel, status, hinweise, warnung) => ({ id, titel, status, hinweise, ...(warnung ? { warnung } : {}) });
/** Lesen und als JSON parsen; Fehler werden als {fehler} zurückgegeben (kein Wurf). */
function lesen(gh, pfad) {
  try { return { daten: JSON.parse(gh(["api", pfad])) }; }
  catch (e) { return { fehler: e, fehlt: nichtGefunden(e) }; }
}

/* ---------------------------------------------------------------------------------------------------------------- */

export function pruefeUmgebung(gh, name = UMGEBUNG) {
  const titel = `Umgebung ${name}`;
  const r = lesen(gh, `${R}/environments/${encodeURIComponent(name)}`);
  if (r.fehler) {
    if (r.fehlt) return ergebnis("umgebung", titel, "luecke", [`Umgebung ${name} existiert nicht`],
      "L-3: Ein Lauf mit ausliefern=true legt die Umgebung ohne Schutz an, solange sie fehlt — Umgebung zuerst mit Prüfer und Zweigbeschränkung anlegen.");
    return ergebnis("umgebung", titel, "unbekannt", [`nicht lesbar: ${kurz(r.fehler)}`]);
  }
  const u = r.daten || {};
  const regeln = Array.isArray(u.protection_rules) ? u.protection_rules : [];
  const pruefer = regeln.find((x) => x && x.type === "required_reviewers");
  const hinweise = [];
  let luecke = false;
  const anzahl = Array.isArray(pruefer?.reviewers) ? pruefer.reviewers.length : 0;
  if (anzahl > 0) hinweise.push(`Prüfer gesetzt (${anzahl})`); else { luecke = true; hinweise.push("kein Prüfer gesetzt"); }
  if (pruefer?.prevent_self_review === true) hinweise.push("Selbstfreigabe gesperrt"); else { luecke = true; hinweise.push("Selbstfreigabe nicht gesperrt (prevent_self_review)"); }
  if (u.can_admins_bypass === false) hinweise.push("Admin-Bypass aus"); else { luecke = true; hinweise.push("Admins können den Schutz umgehen (can_admins_bypass)"); }
  const dz = u.deployment_branch_policy;
  if (!dz || (dz.protected_branches !== true && dz.custom_branch_policies !== true)) { luecke = true; hinweise.push("keine Zweigbeschränkung"); }
  else if (dz.custom_branch_policies === true) {
    const z = lesen(gh, `${R}/environments/${encodeURIComponent(name)}/deployment-branch-policies`);
    if (z.fehler) return ergebnis("umgebung", titel, luecke ? "luecke" : "unbekannt", [...hinweise, `Zweigrichtlinien nicht lesbar: ${kurz(z.fehler)}`]);
    const namen = (Array.isArray(z.daten?.branch_policies) ? z.daten.branch_policies : []).map((p) => p?.name);
    if (namen.length === 1 && namen[0] === ZWEIG) hinweise.push(`nur Zweig ${ZWEIG}`);
    else { luecke = true; hinweise.push(`Zweigrichtlinien: ${namen.length ? namen.join(", ") : "keine"} (erwartet nur ${ZWEIG})`); }
  } else hinweise.push("nur geschützte Zweige (protected_branches)");
  return ergebnis("umgebung", titel, luecke ? "luecke" : "ok", hinweise);
}

export function pruefeMainRegeln(gh, zweig = ZWEIG) {
  const titel = `Regeln auf ${zweig}`;
  const r = lesen(gh, `${R}/rules/branches/${encodeURIComponent(zweig)}`);
  if (r.fehler) return ergebnis("main-regeln", titel, "unbekannt", [`Rulesets nicht lesbar: ${kurz(r.fehler)}`]);
  const regeln = Array.isArray(r.daten) ? r.daten : [];
  const typen = new Set(regeln.map((x) => x?.type));
  const hinweise = [];
  let luecke = false;
  const brauche = (ok, gut, schlecht) => { if (ok) hinweise.push(gut); else { luecke = true; hinweise.push(schlecht); } };
  brauche(typen.has("deletion"), "Löschen gesperrt", "Löschen nicht gesperrt");
  brauche(typen.has("non_fast_forward"), "Force-Push gesperrt", "Force-Push nicht gesperrt");
  const pr = regeln.find((x) => x?.type === "pull_request")?.parameters;
  brauche(!!pr, "Pull Request verlangt", "kein Pull-Request-Zwang");
  if (pr) {
    brauche(Number(pr.required_approving_review_count) >= 1, `Freigaben: ${pr.required_approving_review_count}`, "keine Pflicht-Freigabe");
    brauche(pr.require_last_push_approval === true, "Freigabe nach dem letzten Push", "Freigabe nach dem letzten Push nicht verlangt");
    brauche(pr.dismiss_stale_reviews_on_push === true, "veraltete Freigaben verfallen", "veraltete Freigaben verfallen nicht");
    brauche(pr.required_review_thread_resolution === true, "Threads müssen gelöst sein", "Threads müssen nicht gelöst sein");
    brauche(pr.require_code_owner_review === true, "Code-Owner-Review verlangt", "Code-Owner-Review nicht verlangt");
  }
  const checks = regeln.find((x) => x?.type === "required_status_checks")?.parameters?.required_status_checks;
  brauche(Array.isArray(checks) && checks.length > 0, `Pflicht-Statuschecks: ${Array.isArray(checks) ? checks.length : 0}`, "keine Pflicht-Statuschecks");
  /* Bypass-Akteure: nur der wirksamen Rulesets (ruleset_id aus den Regeln). */
  let unbekannt = false;
  const ids = [...new Set(regeln.map((x) => x?.ruleset_id).filter((x) => Number.isInteger(x)))];
  for (const id of ids) {
    const d = lesen(gh, `${R}/rulesets/${id}`);
    if (d.fehler) { unbekannt = true; hinweise.push(`Ruleset nicht lesbar: ${kurz(d.fehler)}`); continue; }
    const bypass = Array.isArray(d.daten?.bypass_actors) ? d.daten.bypass_actors.length : null;
    if (bypass === 0) hinweise.push("kein Bypass-Akteur"); else if (bypass === null) { unbekannt = true; hinweise.push("Bypass-Akteure nicht ausgewiesen"); }
    else { luecke = true; hinweise.push(`Bypass-Akteure: ${bypass} (Admin-Bypass)`); }
    if (d.daten?.enforcement !== "active") { luecke = true; hinweise.push(`Ruleset nicht aktiv (${String(d.daten?.enforcement)})`); }
  }
  if (ids.length === 0) { luecke = true; hinweise.push("kein Ruleset gilt für den Zweig"); }
  return ergebnis("main-regeln", titel, luecke ? "luecke" : unbekannt ? "unbekannt" : "ok", hinweise);
}

export function pruefeGeheimnisse(gh, name = UMGEBUNG) {
  const titel = "Geheimnisse nur in der Umgebung";
  const repo = lesen(gh, `${R}/actions/secrets`);
  if (repo.fehler) return ergebnis("geheimnisse", titel, "unbekannt", [`Repository-Geheimnisse nicht lesbar: ${kurz(repo.fehler)}`]);
  const hinweise = [];
  const namenRepo = (Array.isArray(repo.daten?.secrets) ? repo.daten.secrets : []).map((s) => s?.name).filter(Boolean);
  let luecke = false;
  if (namenRepo.length) { luecke = true; hinweise.push(`auf Repository-Ebene: ${namenRepo.join(", ")} (gehören in die Umgebung ${name})`); }
  else hinweise.push("keine Geheimnisse auf Repository-Ebene");
  const env = lesen(gh, `${R}/environments/${encodeURIComponent(name)}/secrets`);
  if (env.fehler) {
    if (!env.fehlt) return ergebnis("geheimnisse", titel, luecke ? "luecke" : "unbekannt", [...hinweise, `Umgebungsgeheimnisse nicht lesbar: ${kurz(env.fehler)}`]);
    hinweise.push(`Umgebung ${name} fehlt (siehe umgebung)`);
  } else {
    const n = (Array.isArray(env.daten?.secrets) ? env.daten.secrets : []).map((s) => s?.name).filter(Boolean);
    hinweise.push(`in der Umgebung: ${n.length ? n.join(", ") : "keine"}`);
  }
  return ergebnis("geheimnisse", titel, luecke ? "luecke" : "ok", hinweise);
}

export function pruefeDeployKey(gh) {
  const titel = "Deploy-Key";
  const r = lesen(gh, `${R}/keys`);
  if (r.fehler) return ergebnis("deploy-key", titel, "unbekannt", [`Deploy-Keys nicht lesbar: ${kurz(r.fehler)}`]);
  const liste = Array.isArray(r.daten) ? r.daten : [];
  const schreibend = liste.filter((k) => k && k.read_only === false).length;
  const hinweise = [`Deploy-Keys: ${liste.length} (davon mit Schreibrecht: ${schreibend})`];
  if (schreibend > 0) hinweise.push("ein Schlüssel mit Schreibrecht auf einem Server ist der Weg an den Prüfern vorbei (F-7)");
  return ergebnis("deploy-key", titel, schreibend > 0 ? "luecke" : "ok", hinweise);
}

export function pruefeCodeowners(gh, zweig = ZWEIG) {
  const titel = "CODEOWNERS";
  const r = lesen(gh, `${R}/contents/.github/CODEOWNERS?ref=${encodeURIComponent(zweig)}`);
  if (r.fehler) return r.fehlt
    ? ergebnis("codeowners", titel, "luecke", [`.github/CODEOWNERS fehlt auf ${zweig} (die Code-Owner-Regel greift dort nicht)`])
    : ergebnis("codeowners", titel, "unbekannt", [`nicht lesbar: ${kurz(r.fehler)}`]);
  let text = "";
  try { text = Buffer.from(String(r.daten?.content || ""), "base64").toString("utf8"); } catch { /* leer */ }
  const regelAlle = text.split(/\r?\n/).some((z) => /^\*\s+@\S+/.test(z.trim()));
  return ergebnis("codeowners", titel, regelAlle ? "ok" : "luecke", [regelAlle ? `Datei auf ${zweig} mit Regel für alle Pfade (*)` : `Datei auf ${zweig} ohne Regel „*“ mit Inhaber`]);
}

/** Alle Prüfungen. `gh` ist austauschbar (Prüfungen ohne Netz); jede Abfrage läuft über leseGh. */
export function pruefeAlles(gh = undefined, opt = {}) {
  const sicher = (/** @type {string[]} */ a) => leseGh(a, gh);
  const umgebung = opt.umgebung || UMGEBUNG, zweig = opt.zweig || ZWEIG;
  return [pruefeUmgebung(sicher, umgebung), pruefeMainRegeln(sicher, zweig), pruefeGeheimnisse(sicher, umgebung), pruefeDeployKey(sicher), pruefeCodeowners(sicher, zweig)];
}

/** Exit-Code: Lücke vor unbekannt vor ok. */
export function exitCode(ergebnisse) {
  if (ergebnisse.some((e) => e.status === "luecke")) return 1;
  if (ergebnisse.some((e) => e.status === "unbekannt")) return 2;
  return 0;
}

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };

function haupt() {
  const ergebnisse = pruefeAlles(undefined, { umgebung: arg("--umgebung"), zweig: arg("--zweig") });
  if (process.argv.includes("--json")) console.log(JSON.stringify(ergebnisse, null, 2));
  else {
    for (const e of ergebnisse) {
      console.log(`${e.status.toUpperCase().padEnd(10)} ${e.titel}`);
      for (const h of e.hinweise) console.log(`           - ${h}`);
      if (e.warnung) console.log(`           ! ${e.warnung}`);
    }
  }
  const code = exitCode(ergebnisse);
  if (code !== 0) console.error("Die Grenzen des Freigabemodells sind NICHT vollständig belegt wirksam (docs/acc45/ENTSCHEIDUNGSLISTE.md P2-47).");
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = haupt(); }
  catch (e) { console.error(`FEHLER: ${kurz(e)}`); process.exitCode = 2; }
}
