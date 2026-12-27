#!/usr/bin/env node
/* ==========================================================================
   RELEASE-KANDIDAT (RST-2) — Schnitt eines Kandidaten vorbereiten

   Standard ist der TROCKENLAUF: Er liest nur und erzeugt die Unterlagen, die
   der Betreiber für einen Release-Kandidaten braucht (docs/acc45/RELEASE-PROZESS.md
   Abschnitt 5 und 6): Vorlage der Freigabedatei mit vorlagenHashes, G2-Belegliste,
   G8/G9-Listen, Pfadklassen, Gate-Voraussetzungen und die Übergabe (nächste Schritte).

   Grenzen (bewusst, unveränderlich):
     - Der Trockenlauf ändert nichts: kein Zweig, kein Commit, keine Datei im
       Repository. Er liest ausschließlich aus dem angegebenen Schnitt-Commit
       (`git show/ls-tree/diff/log` auf genau diesem SHA); gleiche Eingabe gibt
       byte-gleiche Ausgabe (keine Uhrzeit, keine Hosts, keine Schlüssel).
     - `--ausgabe <verz>` schreibt die Unterlagen als Dateien, aber nur AUSSERHALB
       des Repositorys und nie über eine bestehende, abweichende Datei.
     - `--anlegen` legt ausschließlich einen LOKALEN Zweig release/rc-<id> auf dem
       Schnitt-Commit an (ohne Checkout). Er ändert nie einen bestehenden Kandidaten
       (lokal oder auf dem Remote vorhandener Zweig, vergebene Release-ID: Abbruch).
     - Standard und `--anlegen`: kein Push, kein PR, kein Merge, kein gh/curl und nie ein
       ausdrücklich gestarteter Workflow, kein Image-Bau zur Veröffentlichung, kein Deploy. Netz nur `git ls-remote` (lesend) bei `--anlegen`.
     - AUSFÜHRUNGSMODUS `--ausfuehren` (nur zusammen mit `--anlegen`, nie Standard, Betreiber-
       entscheidung 2026-11-27): pusht den lokal auf dem Schnitt-Commit stehenden Zweig
       release/rc-<id> (nur dieser Zielzweig; einzige force-Form ist --force-with-lease=<ref>:, d. h.
       der Zweig darf auf dem Remote nicht existieren, auch nicht zwischen Prüfung und Push; ohne
       Tags; das Push-Ziel muss dem geprüften Remote entsprechen, sonst Abbruch) und erstellt einen ENTWURFS-PR (`gh pr create --draft`, Basis main).
       Jeder Fremdaufruf läuft durch eine feste Allowlist (aufrufErlaubt, fail-closed; git, gh und
       node werden über PATH aufgelöst, ohne Shell; gh bekommt keine Umgebungsvariablen, die
       Repository, Host oder Token umbiegen, und nimmt das Repository aus dem Arbeitsverzeichnis). Nie:
       Merge, anderes force, Löschen, andere Zielzweige (main, integration/*, übrige release/*),
       ausdrücklicher Workflow-Start (workflow_dispatch, gh workflow run, gh api), Deploy,
       Veröffentlichung eines Release-Images. Die Freigabedatei bleibt Vorlage mit null-Feldern, `freigabeBereit`
       false. Bei Fehler Abbruch; ein Zwischenzustand (z. B. gepusht, PR fehlt) wird ehrlich
       ausgegeben, nichts wird zurückgenommen oder halb als Erfolg gemeldet.
       WICHTIG (CI): Push und Pull Request KÖNNEN reguläre CI-Workflows auslösen (nach den
       Triggern in .github/workflows, Stand 2026-12-26: pruefung, sicherheit, lieferkette,
       betrieb-deploy bei Push auf main, integration- und acc45-Zweige sowie bei jedem PR
       (außer Draft liefer/folge->main), betrieb-sicherung nur bei passenden Pfaden im PR). Das Werkzeug startet keinen Workflow ausdrücklich und umgeht
       die reguläre CI nicht. Diese Läufe bauen Bilder nur lokal zur Prüfung (load, kein push);
       veröffentlicht wird ein Release-Image nur durch deploy.yml (nur workflow_dispatch, Betreiber).
     - Das Werkzeug erklärt nie „bereit“ oder „GO“: `freigabeBereit` ist immer false.
       Was nicht ermittelbar ist, steht als „nicht bewertbar“ (fail-closed, Exit 1).
     - Gate-Logik und Konfiguration bleiben in werkzeug/release-pruefung.mjs; dieses
       Werkzeug ruft deren Funktionen (G8, G9, Freigabeliste) und deren Vorlagen-
       Hashes nur lesend auf und ändert sie nicht.

   Aufruf:
     node werkzeug/release-kandidat.mjs --kandidat <schnitt-commit> --basis <voriger-release-commit>
         --release-id <id> [--ausgabe <verzeichnis>] [--wurzel <repo>] [--kurz]
     node werkzeug/release-kandidat.mjs … --anlegen     (nur lokaler Zweig release/rc-<id>)
     node werkzeug/release-kandidat.mjs … --anlegen --ausfuehren   (zusätzlich Push und Entwurfs-PR)
   Umgebung: KANDIDAT_REMOTE (Standard origin) für die Prüfung auf einen bestehenden Remote-Zweig.
   Rückgabe: 0 Unterlagen vollständig erzeugt (kein Freigabeurteil) · 1 nicht bewertbar oder
   Anlegen verweigert · 2 Aufruffehler.
   ========================================================================== */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ERLEDIGT_STATUS, BLOCKER_PRIOS, PRIO_STUFEN, KONFIG_STANDARD, freigabelisteLesen, g8Blocker, g9Befunde, prsAusCommits, revisionAufloesen, sicher,
} from "./release-pruefung.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = 1;
const RELEASE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const GRENZE = { prs: 2000, direkt: 100, kritisch: 50, gruende: 50, betreff: 80 };
const ZEITGRENZE_MS = 60_000;

/** Ausführung aller Fremdprozesse (im Test ersetzbar und protokollierbar). */
export const lauf = { exec: execFileSync };

const optionen = (cwd, extra = {}) => ({
  cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], timeout: ZEITGRENZE_MS,
  env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" }, ...extra,
});
/* ------------------------------------------------ Allowlist der Fremdaufrufe */

const RC_MUSTER = /^release\/rc-[a-z0-9][a-z0-9._-]{2,63}$/;
const REMOTE_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/;
const HEX40_MUSTER = /^[0-9a-f]{40}$/;
const LESEN_GIT = new Set(["rev-parse", "log", "rev-list", "diff", "show", "merge-base", "ls-tree", "cat-file", "check-ref-format"]);
/* Optionen, die Dateien schreiben oder fremde Programme starten, sind bei Lesebefehlen nie zulässig. */
const VERBOTEN_LESEN = /^(--output|--ext-diff|--textconv|--open-files-in-pager|-O|--exec|--upload-pack|--receive-pack|--git-dir|--work-tree|--config|-c$|--no-index)/;
const PR_BASIS = "main";
/** Fester Pfad der Prüfung im Repository dieses Werkzeugs (keine beliebige Datei mit passender Endung). */
const RELEASE_PRUEFUNG = path.join(HIER, "release-pruefung.mjs");
/** Ehrlicher CI-Hinweis (Ausgabe, Übergabe, PR-Text); gebunden durch einen Test. */
export const CI_HINWEIS = "Push und Pull Request können reguläre CI-Workflows auslösen (Prüfung, Sicherheit, Lieferkette, Betrieb); das Werkzeug startet keinen Workflow ausdrücklich. Reguläre CI läuft, ihre Logs und Artefakte im öffentlichen Repository sind öffentlich und kosten Laufzeit. Ein Release-Image wird dadurch weder veröffentlicht noch ausgeliefert (nur der Betreiber-Workflow deploy.yml per workflow_dispatch).";
const rcGueltig = (x) => typeof x === "string" && RC_MUSTER.test(x) && !x.includes("..") && !x.endsWith(".lock") && !x.endsWith(".");

/** Nur im Ausführungsmodus (und nur dort) sind Push und PR-Erstellung freigeschaltet. */
const kontext = { ausfuehren: false };
/** Nur für Tests: Ist die Freigabe für Push und PR gerade offen? (Im Ruhezustand nie.) */
export const ausfuehrungOffen = () => kontext.ausfuehren;

/**
 * Feste Allowlist aller Fremdaufrufe (git, gh und node werden über PATH aufgelöst, ohne Shell). Liefert null (erlaubt) oder den
 * Grund der Ablehnung (fail-closed). Schreibend sind nur: git branch --no-track (lokal), git push (nur Ausführungsmodus, genau ein
 * Zweig, nur mit --force-with-lease=<ref>: = der Zweig darf auf dem Remote nicht existieren, ohne Tags) und gh pr create --draft
 * (nur Ausführungsmodus, Basis main). Alles andere, auch jeder Merge, ist abgelehnt.
 */
export function aufrufErlaubt(cmd, args, ausfuehren = false) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) return "Argumente ungültig";
  if (cmd === "git") {
    const u = args[0];
    if (LESEN_GIT.has(u)) return args.slice(1).some((a) => VERBOTEN_LESEN.test(a)) ? `${u}: Option mit Dateiausgabe oder Fremdprogramm nicht zulässig` : null;
    if (u === "remote") {
      if (args.length === 1) return null;
      if (args.length === 3 && args[1] === "get-url" && REMOTE_MUSTER.test(args[2])) return null;
      if (args.length === 4 && args[1] === "get-url" && args[2] === "--push" && REMOTE_MUSTER.test(args[3])) return null;
      return "remote: nur Auflistung und get-url";
    }
    if (u === "ls-remote") return args.length === 5 && args[1] === "--heads" && args[2] === "--" && REMOTE_MUSTER.test(args[3]) && args[4].startsWith("refs/heads/") ? null : "ls-remote: nur --heads -- <remote> <ref>";
    if (u === "branch") return args.length === 4 && args[1] === "--no-track" && rcGueltig(args[2]) && HEX40_MUSTER.test(args[3]) ? null : "branch: nur --no-track release/rc-<id> <sha>";
    if (u === "push") {
      if (!ausfuehren) return "push nur im Ausführungsmodus";
      const [, lease, tags, trenner, remote, spec] = args;
      const m = /^refs\/heads\/(release\/rc-[^:]+):refs\/heads\/(release\/rc-[^:]+)$/.exec(spec || "");
      if (args.length !== 6 || trenner !== "--" || tags !== "--no-follow-tags" || !REMOTE_MUSTER.test(remote || "") || !m || m[1] !== m[2] || !rcGueltig(m[1])) {
        return "push: nur --force-with-lease=<ref>: --no-follow-tags -- <remote> refs/heads/release/rc-<id>:refs/heads/release/rc-<id> (kein anderes force, kein anderes Ziel)";
      }
      if (lease !== `--force-with-lease=refs/heads/${m[1]}:`) return "push: nur --force-with-lease=<ziel>: (leere Erwartung, der Zweig darf nicht existieren)";
      return null;
    }
    return `git ${u}: nicht in der Allowlist`;
  }
  if (cmd === "node") {
    return args.length === 8 && args[0] === RELEASE_PRUEFUNG && args[1] === "--vorlagen-hashes" && args[2] === "--kandidat" && HEX40_MUSTER.test(args[3]) &&
      args[4] === "--basis" && HEX40_MUSTER.test(args[5]) && args[6] === "--wurzel" && args[7].length > 0 ? null : "node: nur release-pruefung.mjs --vorlagen-hashes im Repository dieses Werkzeugs";
  }
  if (cmd === "gh") {
    if (!ausfuehren) return "gh nur im Ausführungsmodus";
    if (args[0] === "pr" && args[1] === "list") {
      return args.length === 10 && args[2] === "--head" && rcGueltig(args[3]) && args[4] === "--state" && args[5] === "all" && args[6] === "--json" && args[7] === "number" && args[8] === "--jq" && args[9] === "length"
        ? null : "gh pr list: nur die feste Leseabfrage";
    }
    if (args[0] === "pr" && args[1] === "create") {
      return args.length === 11 && args[2] === "--draft" && args[3] === "--base" && args[4] === PR_BASIS && args[5] === "--head" && rcGueltig(args[6]) &&
        args[7] === "--title" && args[9] === "--body" && args[8].length > 0 && args[10].length > 0
        ? null : "gh pr create: nur --draft --base main --head release/rc-<id> (ohne --repo, --web und weitere Optionen)";
    }
    return "gh: nur pr list (lesen) und pr create --draft";
  }
  return `${cmd}: nicht in der Allowlist`;
}

/** Einziger Weg zu Fremdprozessen: Allowlist prüfen, dann ausführen (ohne Shell, mit Zeitgrenze aus den Optionen). */
function starte(cmd, args, opt) {
  const grund = aufrufErlaubt(cmd, args, kontext.ausfuehren);
  if (grund) throw new Error(`Aufruf nicht erlaubt: ${grund}`);
  return lauf.exec(cmd, args, opt);
}
const git = (w, args, extra) => starte("git", args, optionen(w, extra));
const versuch = (f) => { try { return f(); } catch { return null; } };

/** Alle Zeichen der Klassen C, Zl, Zp und besondere Leerzeichen als Escape (keine Terminal-/Log-Injektion). */
function tiefSicher(x) {
  if (typeof x === "string") return sicher(x);
  if (Array.isArray(x)) return x.map(tiefSicher);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [sicher(k), tiefSicher(v)]));
  return x;
}

/* ------------------------------------------------------------ Pfadklassen */

/** Reihenfolge zählt (erste Übereinstimmung). nahAnAuslieferung ist eine Einordnung, keine Ableitung aus dem Dockerfile. */
export const PFADKLASSEN = Object.freeze([
  { id: "workflows", muster: /^\.github\//, nahAnAuslieferung: false },
  { id: "server", muster: /^(server\/|server\.mjs$)/, nahAnAuslieferung: true },
  { id: "app", muster: /^(src\/|public\/|vendor\/|index\.html$|vite\.config\.js$)/, nahAnAuslieferung: true },
  { id: "deploy-vorlagen", muster: /^(deploy\/|Dockerfile|(docker-)?compose[^/]*\.ya?ml$|\.env|\.dockerignore$)/, nahAnAuslieferung: true },
  { id: "paketkette", muster: /^package(-lock)?\.json$/, nahAnAuslieferung: true },
  { id: "pruefungen", muster: /^(pruefungen\/|e2e\/|playwright\.config\.mjs$)/, nahAnAuslieferung: false },
  { id: "werkzeug", muster: /^werkzeug\//, nahAnAuslieferung: false },
  { id: "docs", muster: /^docs\//, nahAnAuslieferung: false },
  { id: "website-marketing", muster: /^(website|marketing)\//, nahAnAuslieferung: false },
  { id: "sonstiges", muster: /./, nahAnAuslieferung: false },
]);
const KRITISCH = /^(\.github\/|deploy\/|Dockerfile|(docker-)?compose|\.env|server\.mjs$|package(-lock)?\.json$)/;

export function pfadklasse(pfad) {
  return PFADKLASSEN.find((k) => k.muster.test(pfad)).id;
}

export function pfadklassenZaehlen(pfade) {
  const zaehler = Object.fromEntries(PFADKLASSEN.map((k) => [k.id, 0]));
  for (const p of pfade) zaehler[pfadklasse(p)]++;
  return zaehler;
}

/* --------------------------------------------------------------- Sammeln */

const nichtBewertbar = (grund) => ({ bewertbar: false, grund });

function lesenAus(w, rev, pfad) {
  return versuch(() => git(w, ["show", `${rev}:${pfad}`], { stdio: ["ignore", "pipe", "ignore"] }));
}
const jsonAus = (w, rev, pfad) => { const t = lesenAus(w, rev, pfad); try { return t == null ? null : JSON.parse(t); } catch { return null; } };

function basisUndBereich(w, basis, kandidat) {
  if (basis === kandidat) return nichtBewertbar("Basis = Kandidat (leerer Bereich)");
  if (versuch(() => git(w, ["rev-parse", "--is-shallow-repository"]).trim()) !== "false") return nichtBewertbar("flacher oder unlesbarer Klon: Geschichte unvollständig (voller Klon nötig)");
  if (versuch(() => git(w, ["merge-base", "--is-ancestor", basis, kandidat]) ?? "") === null) return nichtBewertbar("Basis ist kein Vorfahr des Kandidaten");
  const anzahl = Number(versuch(() => git(w, ["rev-list", "--count", `${basis}..${kandidat}`]).trim()));
  if (!(anzahl > 0)) return nichtBewertbar("Bereich leer oder nicht ermittelbar");
  const liste = freigabelisteLesen(lesenAus(w, kandidat, KONFIG_STANDARD.freigabeListe));
  if (liste.fehler.length) return nichtBewertbar(`Freigabeliste im Schnitt ungültig: ${liste.fehler[0]}`);
  const zeilen = liste.zeilen.filter((z) => z.commit === basis);
  if (!zeilen.some((z) => z.status === "aktiv" || z.status === "vorherig")) return nichtBewertbar("Basis steht in der Freigabeliste des Schnitts nicht als aktiv oder vorherig");
  return { bewertbar: true, anzahlCommits: anzahl, basisStatus: zeilen.find((z) => z.status === "aktiv" || z.status === "vorherig").status };
}

/* ------------------------------------------------- Statuswechsel seit der Basis */

// gleich release-pruefung.mjs PR_MUSTER (Datei ist geschützt, deshalb hier nicht importiert)
const PR_FORM = /^#[1-9]\d*$/;
const istObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const blockiertPrio = (prio) => BLOCKER_PRIOS.includes(prio) || !PRIO_STUFEN.includes(prio);
const stufeWert = (p, n) => (istObj(p.stufen) && istObj(p.stufen[n]) ? p.stufen[n] : {});
const belegText = (b) => (typeof b === "string" && b.trim() ? b.trim() : null);

/**
 * Reine Anzeige (kein Blocker, keine Freigabepflicht, ersetzt nicht die sachliche Prüfung): Welche P0/P1-Pakete
 * wechselten seit der Basis auf einen erledigten Status (DONE/INTEGRATED/VERIFIED), wurden herabgestuft, entfernt, in PR-Zuordnung/Review-Stufe/Priorität geändert,
 * neu aufgenommen oder in der Priorität unter P1 gesenkt? Eingabe: beide SSOT-Fassungen als JSON (null/ungültig ⇒
 * „nicht bewertbar“, nie Erfolg). „PRÜFEN“ = auffällig: erledigt ohne reviewt=true oder integriert=true, ohne PR und
 * Integrationsbeleg, ohne Review-Beleg; entfernte oder in der Priorität gesenkte offene Pakete.
 */
export function statuswechselAuswerten(basisSsot, kopfSsot, freigabe = null) {
  for (const [name, x] of [["Basis", basisSsot], ["Kandidat", kopfSsot]]) {
    if (!istObj(x) || !Array.isArray(x.pakete)) return nichtBewertbar(`SSOT der ${name} fehlt oder ist unlesbar`);
  }
  const alt = new Map(basisSsot.pakete.filter((p) => istObj(p) && typeof p.id === "string").map((p) => [p.id, p]));
  const neu = new Map(kopfSsot.pakete.filter((p) => istObj(p) && typeof p.id === "string").map((p) => [p.id, p]));
  const entscheidungen = new Map((Array.isArray(freigabe?.akzeptiertePakete) ? freigabe.akzeptiertePakete : [])
    .filter((a) => istObj(a) && a.id && String(a.grund || "").trim()).map((a) => [a.id, String(a.grund)]));
  const erledigt = (st) => ERLEDIGT_STATUS.includes(st);
  const zeilen = [];
  const prsVon = (p) => (Array.isArray(p.pr) ? p.pr.filter((x) => typeof x === "string" && PR_FORM.test(x)) : []);
  const STUFEN = ["implementiert", "lokalGetestet", "reviewt", "integriert"];
  for (const [id, p] of neu) {
    const v = alt.get(id);
    const ziel = erledigt(p.status);
    const prs = prsVon(p);
    const rev = stufeWert(p, "reviewt"); const integ = stufeWert(p, "integriert");
    const arten = []; const gruende = [];
    if (!v) {
      if (!blockiertPrio(p.prio) || !ziel) continue;                       // neu: nur erledigte P0/P1 sind sichtbar
      arten.push("neu");
    } else if (blockiertPrio(v.prio) || blockiertPrio(p.prio)) {
      if (v.status !== p.status && (ziel || erledigt(v.status))) arten.push("Status");
      if (blockiertPrio(v.prio) && !blockiertPrio(p.prio)) {
        arten.push("Priorität");
        if (!ziel) gruende.push(`Priorität von ${v.prio} auf ${String(p.prio)} gesenkt, Paket offen`);
      }
      const vp = new Set(prsVon(v)); const np = new Set(prs);
      const weg = [...vp].filter((x) => !np.has(x)); const dazu = [...np].filter((x) => !vp.has(x));
      if (weg.length || dazu.length || (Array.isArray(v.pr) && !Array.isArray(p.pr))) {
        arten.push("PR-Zuordnung");
        if (weg.length && !ziel) gruende.push(`PR-Zuordnung entfernt (${weg.join(", ")}), Paket nicht erledigt: G8 wertet nur Pakete mit PR im Kandidaten`);
        if (!Array.isArray(p.pr)) gruende.push("pr nicht mehr als Liste lesbar");
      }
      const vr = stufeWert(v, "reviewt");
      const stufeGeaendert = STUFEN.some((n) => { const x = stufeWert(v, n); const y = stufeWert(p, n); return x.wert !== y.wert || belegText(x.beleg) !== belegText(y.beleg); });
      if (stufeGeaendert) {
        arten.push("Review-Stufe");
        if (vr.wert !== true && rev.wert === true && !belegText(rev.beleg)) gruende.push("reviewt auf true ohne Beleg gesetzt");
        if (!prs.length && STUFEN.some((n) => belegText(stufeWert(v, n).beleg) !== belegText(stufeWert(p, n).beleg) && belegText(stufeWert(p, n).beleg))) gruende.push("neuer oder geänderter Stufenbeleg ohne PR");
        if (vr.wert !== true && rev.wert === true && !prs.length) gruende.push("reviewt auf true gesetzt ohne PR");
      }
    }
    if (!arten.length) continue;
    if (ziel && (arten.includes("Status") || arten.includes("neu"))) {
      if (rev.wert !== true) gruende.push("reviewt nicht true");
      if (integ.wert !== true) gruende.push("integriert nicht true");
      if (!prs.length && !belegText(integ.beleg)) gruende.push("kein PR und kein Integrationsnachweis");
      if (!belegText(rev.beleg)) gruende.push("kein Review-Beleg");
    }
    zeilen.push({
      id, prio: p.prio, arten, art: arten.join("+"),
      vorher: v ? v.status : null, nachher: p.status, pr: prs, integriertBeleg: belegText(integ.beleg),
      reviewt: { wert: rev.wert ?? null, beleg: belegText(rev.beleg) },
      stufen: Object.fromEntries(STUFEN.map((n) => [n, stufeWert(p, n).wert ?? null])),
      betreiberentscheidung: entscheidungen.get(id) ?? null, notiz: (belegText(p.notiz) || "").slice(0, 200) || null,
      pruefen: gruende.length > 0, gruende,
    });
  }
  for (const [id, v] of alt) {
    if (neu.has(id) || !blockiertPrio(v.prio)) continue;
    const offen = !erledigt(v.status);
    zeilen.push({ id, prio: v.prio, arten: ["entfernt"], art: "entfernt", vorher: v.status ?? null, nachher: null, pr: [], integriertBeleg: null,
      reviewt: { wert: null, beleg: null }, stufen: {}, betreiberentscheidung: entscheidungen.get(id) ?? null, notiz: null,
      pruefen: offen, gruende: offen ? ["offenes P0/P1-Paket aus der SSOT entfernt"] : [] });
  }
  zeilen.sort((a, b) => a.id.localeCompare(b.id));
  return {
    bewertbar: true,
    hinweis: "Reine Anzeige: keine Freigabepflicht, kein Blocker für gewöhnliche SSOT-Pflege; ersetzt nicht die sachliche Prüfung.",
    gesamt: zeilen.length,
    pruefenGesamt: zeilen.filter((z) => z.pruefen).length,
    zeilen,
  };
}

export function statuswechselZeilen(r, max = Infinity) {
  if (!r || !r.bewertbar) return [`  Statuswechsel P0/P1 seit Basis: nicht bewertbar${r && r.grund ? " - " + r.grund : ""} (reine Anzeige)`];
  const z = [`  Statuswechsel P0/P1 seit Basis: ${r.gesamt}, davon PRÜFEN: ${r.pruefenGesamt} (reine Anzeige, ersetzt nicht die sachliche Prüfung; kein Blocker)`];
  const k = (v) => (v === true ? "J" : v === false ? "N" : v === "teilweise" ? "T" : "?");
  const sortiert = [...r.zeilen].sort((a, b) => Number(b.pruefen) - Number(a.pruefen));
  for (const w of sortiert.slice(0, max)) {
    z.push(`    ${w.pruefen ? "PRÜFEN" : "ok    "} ${w.id} ${w.prio} [${w.art}] ${w.vorher ?? "(neu)"}->${w.nachher ?? "(entfernt)"} ${w.pr.join(",") || "kein PR"}`
      + ` | Rev ${k(w.reviewt.wert)}${w.reviewt.beleg ? "+Beleg" : ""} | i/t/r/g ${["implementiert", "lokalGetestet", "reviewt", "integriert"].map((n) => k(w.stufen[n])).join("/")}`
      + (w.betreiberentscheidung ? ` | Betreiber: ${w.betreiberentscheidung.slice(0, 60)}` : "")
      + (w.pruefen ? ` | ${w.gruende.join("; ")}` : ""));
  }
  if (sortiert.length > max) z.push(`    … +${sortiert.length - max} weitere (vollständig im JSON-Feld statuswechsel)`);
  return z;
}

function commitsLesen(w, basis, kandidat) {
  const roh = versuch(() => git(w, ["log", "-z", "--format=%H%x1f%P%x1f%s", `${basis}..${kandidat}`]));
  const ersteElter = versuch(() => git(w, ["rev-list", "--first-parent", `${basis}..${kandidat}`]).split("\n").filter(Boolean));
  if (roh == null || ersteElter == null) return null;
  const alle = roh.split("\0").filter(Boolean).map((z) => { const [sha, eltern, betreff] = z.split("\x1f"); return { sha, eltern: (eltern || "").split(" ").filter(Boolean), betreff: betreff || "" }; });
  return { alle, ersteElter: new Set(ersteElter) };
}

function g2Belegliste(c) {
  const prs = prsAusCommits(c.alle);
  const direkt = c.alle.filter((x) => c.ersteElter.has(x.sha) && prsAusCommits([x]).length === 0)
    .map((x) => ({ sha: x.sha, betreff: x.betreff.slice(0, GRENZE.betreff) })).sort((a, b) => a.sha.localeCompare(b.sha));
  return {
    hinweis: "Nur Kandidatenliste aus den Commit-Betreffs. Belege (GitHub-Review eines anderen Kontos, REVIEW-NACHWEIS, SSOT reviewt) und die Bestätigung der PRs prüft release-pruefung G2 online.",
    prs: prs.slice(0, GRENZE.prs).map((nr) => ({ pr: nr, beleg: null })),
    prsGesamt: prs.length,
    prsGekuerzt: Math.max(0, prs.length - GRENZE.prs),
    commitsOhnePrBetreff: direkt.slice(0, GRENZE.direkt),
    commitsOhnePrBetreffGesamt: direkt.length,
    commitsOhnePrBetreffGekuerzt: Math.max(0, direkt.length - GRENZE.direkt),
  };
}

function g8g9Listen(w, kandidat, prs) {
  const ssot = jsonAus(w, kandidat, KONFIG_STANDARD.ssot);
  if (ssot == null) return nichtBewertbar(`${KONFIG_STANDARD.ssot} im Schnitt fehlt oder ist unlesbar`);
  const unfertig = jsonAus(w, kandidat, KONFIG_STANDARD.unfertigDatei);
  const klassen = jsonAus(w, kandidat, KONFIG_STANDARD.schalterDatei);
  let g8; let g9;
  try {
    g8 = g8Blocker(ssot, prs, null, KONFIG_STANDARD, unfertig, klassen);
    g9 = g9Befunde(ssot, null, KONFIG_STANDARD);
  } catch (e) { return nichtBewertbar(`SSOT-Auswertung fehlgeschlagen: ${String(e && e.message).slice(0, 120)}`); }
  const roh = (g) => ({
    // Vorschau ohne Betreiber-Annahmen; kein Freigabeurteil
    vorschau: g.ergebnis === "GO" ? "keine Blocker gefunden (Vorschau)" : "Blocker vorhanden",
    blocker: g.gruende.slice(0, GRENZE.gruende), blockerGesamt: g.gruende.length,
    blockerGekuerzt: Math.max(0, g.gruende.length - GRENZE.gruende),
  });
  return {
    bewertbar: true,
    g8: roh(g8),
    g9: roh(g9),
    unfertigeFunktionenListeGelesen: unfertig != null,
    schalterklassenGelesen: klassen != null,
  };
}

function vorlagenHashes(w, basis, kandidat) {
  let r;
  try {
    r = starte("node", [path.join(HIER, "release-pruefung.mjs"), "--vorlagen-hashes", "--kandidat", kandidat, "--basis", basis, "--wurzel", w], optionen(w, { stdio: ["ignore", "pipe", "pipe"] }));
  } catch (e) {
    return nichtBewertbar(`Vorlagen-Hashes nicht ermittelbar (release-pruefung Exit ${e && e.status != null ? e.status : "?"}): nicht gelistete oder unlesbare Vorlage`);
  }
  try {
    const j = JSON.parse(r);
    if (!j || typeof j.vorlagenHashes !== "object" || j.vorlagenHashes == null) return nichtBewertbar("Vorlagen-Hashes: unerwartete Ausgabe");
    const sortiert = Object.fromEntries(Object.entries(j.vorlagenHashes).sort(([a], [b]) => a.localeCompare(b)));
    const vergleich = j.vergleichMitBasis ? Object.fromEntries(Object.entries(j.vergleichMitBasis).sort(([a], [b]) => a.localeCompare(b)).map(([f, v]) => [f, v.status])) : null;
    return { bewertbar: true, hashes: sortiert, vergleichMitBasis: vergleich };
  } catch { return nichtBewertbar("Vorlagen-Hashes: Ausgabe nicht lesbar"); }
}

/** Die Vorlagen-Hashes rechnet das release-pruefung.mjs des Checkouts, in dem dieses Werkzeug läuft (gelesen wird aus dem Schnitt). */
function werkzeugHinweis(w, kandidat) {
  const norm = (s) => createHash("sha256").update(String(s).replace(/\r\n/g, "\n")).digest("hex");
  const imSchnitt = lesenAus(w, kandidat, "werkzeug/release-pruefung.mjs");
  const lokal = versuch(() => readFileSync(path.join(HIER, "release-pruefung.mjs"), "utf8"));
  const basis = "Vorlagen-Hashes werden vom release-pruefung.mjs des Werkzeug-Checkouts berechnet (gelesen wird aus dem Schnitt)";
  if (lokal == null) return `${basis}; Werkzeug-Datei nicht lesbar`;
  if (imSchnitt == null) return `${basis}; die Datei fehlt im Schnitt`;
  if (norm(imSchnitt) !== norm(lokal)) return `${basis}; sie weicht von der Fassung im Schnitt ab`;
  return null;
}

function pfadAnalyse(w, basis, kandidat) {
  const roh = versuch(() => git(w, ["diff", "--name-only", "-z", "--no-renames", basis, kandidat]));
  if (roh == null) return nichtBewertbar("Änderungsliste nicht ermittelbar");
  const pfade = [...new Set(roh.split("\0").filter(Boolean))].sort();
  const klassen = pfadklassenZaehlen(pfade);
  const kritisch = pfade.filter((p) => KRITISCH.test(p));
  const startquellen = KONFIG_STANDARD.startschreibvorgaenge.filter((s) => s.quellen.some((q) => pfade.includes(q))).map((s) => s.id);
  if (KONFIG_STANDARD.startblockQuellen.some((q) => pfade.includes(q))) startquellen.push("STARTBLOCK");
  return {
    bewertbar: true,
    geaenderteDateien: pfade.length,
    pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: klassen[k.id] })),
    kritischeDateien: kritisch.slice(0, GRENZE.kritisch),
    kritischeDateienGesamt: kritisch.length,
    kritischeDateienGekuerzt: Math.max(0, kritisch.length - GRENZE.kritisch),
    startschreibvorgaengeBetroffen: startquellen.sort(),
  };
}

const GATES = [
  ["G1", "CI auf dem Kandidaten-SHA (Check-Runs)", "online auf dem Release-Commit M; im Trockenlauf nicht bewertbar"],
  ["G2", "Review-Belege je PR", "Belegliste erzeugt (g2Belege); Belege und PR-Bestätigung prüft release-pruefung online"],
  ["G3", "Schalter und Vorlagen", "Vorlagen-Hashes erzeugt; Schalter- und Grammatikprüfung nur durch release-pruefung"],
  ["G4", "Bild, Digest, Freigabeliste", "Endprüfung: braucht Digest, Bildangaben und die Zeile aktiv; nicht bewertbar"],
  ["G5", "Migration (Startschreibvorgänge)", "betroffene Quellen aufgelistet (startschreibvorgaengeBetroffen); Bericht und Freigabe nur durch release-pruefung und Betreiber"],
  ["G6", "Sicherung, Restore-Probe, Widerrufbuch-Probe", "Endprüfung: braucht Nachweise des Betreibers; nicht bewertbar"],
  ["G7", "Rückweg", "Endprüfung: braucht Zeile vorherig und Freigabedatei; nicht bewertbar"],
  ["G8", "Keine offenen P0/P1-Pakete im Kandidaten", "Vorschau erzeugt (g8g9Listen), ohne Betreiber-Annahmen"],
  ["G9", "Keine offenen P0/P1-Befunde", "Vorschau erzeugt (g8g9Listen), ohne Betreiber-Annahmen"],
  ["G10", "Betreiberfreigabe (Freigabedatei)", "Endprüfung: Vorlage erzeugt, Freigabe und Commit nur durch den Betreiber"],
].map(([id, name, trockenlauf]) => ({ gate: id, name, trockenlauf, bewertung: "nicht bewertet" }));

function freigabeVorlage(releaseId, basis, kandidat, hashes) {
  return {
    schema: 1,
    releaseId,
    schnittCommit: kandidat,
    kandidatCommit: null,
    digest: null,
    umgebung: "produktion",
    freigegebenDurch: null,
    datum: null,
    basisCommit: basis,
    vorlagenHashes: hashes ?? null,
    rueckweg: { strategie: null },
    reviewBestaetigt: [],
    akzeptiertePakete: [],
    akzeptierteBefunde: [],
    akzeptierteCommits: [],
    freigegebeneSchalter: [],
  };
}

function uebergabeText(releaseId, basis, kandidat, rc) {
  return [
    `# Übergabe Kandidat ${releaseId}`,
    "",
    `Schnitt-Commit S: ${kandidat}`,
    `Basis (voriger Release): ${basis}`,
    `rc-Zweig (Vorschlag): ${rc}`,
    "",
    "Dieses Dokument ist eine Vorbereitung, kein Freigabeurteil. Das Werkzeug hat nichts gepusht, nichts gemergt und keinen Workflow ausdrücklich gestartet.",
    "",
    "Rollen im formalen Verfahren REL-1. Diese Vorlage erteilt keine Ausführungsfreigabe.",
    "",
    `1. Koordination: lokalen Zweig anlegen: node werkzeug/release-kandidat.mjs --kandidat ${kandidat} --basis ${basis} --release-id ${releaseId} --ausgabe <verzeichnis außerhalb des Repositorys> --anlegen`,
    `2. Koordination (Maschinenkonto): Zweig einmal pushen und Entwurfs-PR öffnen: git push origin ${rc} und gh pr create --draft --base main --head ${rc}. Oder, nur auf ausdrücklichen Betreiberauftrag, Schritt 1 mit dem Zusatz --ausfuehren (Push und Entwurfs-PR durch das Werkzeug, feste Allowlist). Ohne diesen Zusatz führt das Werkzeug beides nicht aus. ${CI_HINWEIS}`,
    `3. Entwicklung: Vorprüfung aus dem Kandidaten-Worktree: node werkzeug/release-pruefung.mjs --kandidat ${kandidat} --basis ${basis} --digest <sha256:…> --release-id ${releaseId} --bild-info <datei>`,
    "4. Betreiber: Release-PR nach main mergen (Release-Commit M), Bildbau auslösen.",
    "5. Betreiber: Freigabedatei aus der Vorlage (freigabe-vorlage.json) ausfüllen: kandidatCommit = M, digest, freigegebenDurch, datum, rueckweg, Annahmen mit Grund; als docs/acc45/releases/<id>.freigabe.json commiten.",
    "6. Entwicklung: Endprüfung auf main-HEAD (release-pruefung ohne Übersteuerung); nur Exit 0 zählt.",
    "7. Betreiber: Auslieferung erst nach erfolgreicher Endprüfung und erteilter Freigabe auslösen.",
    "",
    "Zu beachten: Die Vorlagen-Hashes gelten für den Baum von S; nach dem Release-Merge ist Baum(M) = Baum(S), die Hashes bleiben gleich (RELEASE-PROZESS Abschnitt 1).",
    "",
  ].join("\n");
}

/** Gesamtlauf (lesend). Liefert das Ergebnisobjekt; die CLI gibt es aus. */
export function trockenlauf({ wurzel, kandidat: kRev, basis: bRev, releaseId }) {
  const kandidat = revisionAufloesen(wurzel, kRev);
  const basis = revisionAufloesen(wurzel, bRev);
  if (!kandidat || !basis) return { aufrufFehler: !kandidat ? "--kandidat ist kein Commit" : "--basis ist kein Commit" };
  const rc = `release/rc-${releaseId}`;
  const baum = versuch(() => git(wurzel, ["rev-parse", `${kandidat}^{tree}`]).trim());
  const abschnitte = {};
  abschnitte.basis = basisUndBereich(wurzel, basis, kandidat);
  const vergeben = versuch(() => { git(wurzel, ["cat-file", "-e", `${kandidat}:docs/acc45/releases/${releaseId}.freigabe.json`]); return true; });
  abschnitte.releaseId = vergeben ? nichtBewertbar("Release-ID ist im Schnitt schon vergeben (Freigabedatei vorhanden)") : { bewertbar: true };
  const c = abschnitte.basis.bewertbar ? commitsLesen(wurzel, basis, kandidat) : null;
  if (abschnitte.basis.bewertbar && c == null) abschnitte.basis = nichtBewertbar("Commit-Liste nicht ermittelbar");
  const g2 = c ? g2Belegliste(c) : null;
  abschnitte.g2 = c ? { bewertbar: true } : nichtBewertbar("Commit-Liste fehlt");
  abschnitte.g8g9 = c ? g8g9Listen(wurzel, kandidat, prsAusCommits(c.alle)) : nichtBewertbar("Commit-Liste fehlt");
  abschnitte.pfade = abschnitte.basis.bewertbar ? pfadAnalyse(wurzel, basis, kandidat) : nichtBewertbar("Basis ungeeignet");
  abschnitte.vorlagen = abschnitte.basis.bewertbar ? vorlagenHashes(wurzel, basis, kandidat) : nichtBewertbar("Basis ungeeignet");
  const bewertbar = baum != null && Object.values(abschnitte).every((a) => a.bewertbar);
  const hashes = abschnitte.vorlagen.bewertbar ? abschnitte.vorlagen.hashes : null;
  const nichtBew = Object.entries(abschnitte).filter(([, a]) => !a.bewertbar).map(([k, a]) => `${k}: ${a.grund}`);
  if (baum == null) nichtBew.push("schnitt: Baum nicht ermittelbar");
  const ergebnis = {
    werkzeug: "release-kandidat",
    version: VERSION,
    modus: "trockenlauf",
    releaseId,
    schnittCommit: kandidat,
    schnittBaum: baum,
    basisCommit: basis,
    rcZweig: rc,
    status: bewertbar ? "unterlagen-erzeugt" : "nicht-bewertbar",
    freigabeBereit: false,
    nichtBewertbarGruende: nichtBew.sort(),
    warnungen: [werkzeugHinweis(wurzel, kandidat)].filter(Boolean),
    basis: abschnitte.basis.bewertbar ? { commits: abschnitte.basis.anzahlCommits, listenstatus: abschnitte.basis.basisStatus } : null,
    pfade: abschnitte.pfade.bewertbar ? abschnitte.pfade : null,
    g2Belege: g2,
    g8g9Listen: abschnitte.g8g9.bewertbar ? abschnitte.g8g9 : null,
    statuswechsel: abschnitte.basis.bewertbar
      ? statuswechselAuswerten(jsonAus(wurzel, basis, KONFIG_STANDARD.ssot), jsonAus(wurzel, kandidat, KONFIG_STANDARD.ssot))
      : nichtBewertbar("Basis ungeeignet"),
    vorlagenVergleichMitBasis: abschnitte.vorlagen.bewertbar ? abschnitte.vorlagen.vergleichMitBasis : null,
    gateVoraussetzungen: GATES,
    freigabeVorlage: bewertbar ? freigabeVorlage(releaseId, basis, kandidat, hashes) : null,
    uebergabe: bewertbar ? uebergabeText(releaseId, basis, kandidat, rc) : null,
  };
  // Die Übergabe besteht nur aus geprüften Werten (40 Hex, Release-ID-Muster) und eigenem Text; Zeilenumbrüche bleiben.
  const { uebergabe, ...rest } = ergebnis;
  return { ...tiefSicher(rest), uebergabe };
}

/* ---------------------------------------------------------------- Ausgabe */

const dateien = (e) => ({
  "kandidat-trockenlauf.json": JSON.stringify({ ...e, freigabeVorlage: undefined, uebergabe: undefined }, null, 2) + "\n",
  "freigabe-vorlage.json": JSON.stringify(e.freigabeVorlage, null, 2) + "\n",
  "g2-belege.json": JSON.stringify(e.g2Belege, null, 2) + "\n",
  "g8-g9-listen.json": JSON.stringify(e.g8g9Listen, null, 2) + "\n",
  "uebergabe.md": e.uebergabe,
});

const innerhalb = (kind, eltern) => { const r = path.relative(eltern, kind); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };

/** Schreibt die Unterlagen außerhalb des Repositorys; überschreibt nie eine abweichende Datei. Fehlertext oder null. */
export function unterlagenSchreiben(wurzel, verz, e) {
  const ziel = path.resolve(verz);
  const wurzelReal = versuch(() => realpathSync(versuch(() => git(wurzel, ["rev-parse", "--show-toplevel"]).trim()) || wurzel));
  if (!wurzelReal) return "Repository-Wurzel nicht ermittelbar";
  const zielReal = (() => { let p = ziel; while (!existsSync(p)) p = path.dirname(p); return path.join(realpathSync(p), path.relative(p, ziel)); })();
  if (innerhalb(zielReal, wurzelReal)) return "--ausgabe liegt im Repository (die Unterlagen entstehen außerhalb des Kandidaten)";
  const inhalt = dateien(e);
  for (const [name, text] of Object.entries(inhalt)) {
    const p = path.join(ziel, name);
    if (existsSync(p) && readFileSync(p, "utf8") !== text) return `${name} existiert mit abweichendem Inhalt (wird nie überschrieben)`;
  }
  mkdirSync(ziel, { recursive: true });
  for (const [name, text] of Object.entries(inhalt)) {
    const p = path.join(ziel, name);
    if (!existsSync(p)) writeFileSync(p, text, { flag: "wx" });
  }
  return null;
}

/* ---------------------------------------------------------------- Anlegen */

/** Legt lokal release/rc-<id> auf dem Schnitt-Commit an. Ändert nie einen bestehenden Kandidaten. { ok, text }. */
export function rcAnlegen(wurzel, e, remote = process.env.KANDIDAT_REMOTE || "origin") {
  if (e.status !== "unterlagen-erzeugt") return { ok: false, text: "nicht bewertbar: kein Zweig angelegt (fail-closed)" };
  const ref = `refs/heads/${e.rcZweig}`;
  if (versuch(() => git(wurzel, ["check-ref-format", ref])) === null) return { ok: false, text: "Zweigname ungültig" };
  const lokal = versuch(() => git(wurzel, ["rev-parse", "--verify", "--quiet", "--end-of-options", ref]).trim());
  if (lokal && lokal !== e.schnittCommit) return { ok: false, text: `${e.rcZweig} existiert lokal auf einem anderen Commit: bestehender Kandidat bleibt unverändert` };
  const entfernt = versuch(() => git(wurzel, ["ls-remote", "--heads", "--", remote, ref]).trim());
  if (entfernt == null) return { ok: false, text: "Remote nicht lesbar: Vorhandensein des Zweigs nicht prüfbar (fail-closed), nichts angelegt" };
  if (entfernt !== "") {
    const sha = entfernt.split(/\s+/)[0];
    return { ok: false, text: `${e.rcZweig} existiert auf dem Remote${sha === e.schnittCommit ? " (gleicher Commit)" : " auf einem anderen Commit"}: bestehender Kandidat bleibt unverändert` };
  }
  if (lokal) return { ok: true, text: `${e.rcZweig} liegt lokal schon auf dem Schnitt-Commit: nichts geändert` };
  git(wurzel, ["branch", "--no-track", e.rcZweig, e.schnittCommit]);
  return { ok: true, text: `${e.rcZweig} lokal angelegt auf ${e.schnittCommit}; nicht gepusht (Push und Entwurfs-PR siehe Übergabe)` };
}

/* -------------------------------------------------------------- Ausführung */

const GH_ENTFERNEN = ["GH_REPO", "GH_HOST", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];
const GH_UMGEBUNG = { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" };

function prTexte(e) {
  return {
    titel: `Release-Kandidat ${e.releaseId}: Schnitt ${e.schnittCommit.slice(0, 12)}`,
    text: [
      "Entwurf: Vorbereitung eines Release-Kandidaten (RST-2). Nicht mergen.",
      "",
      `Schnitt-Commit S: ${e.schnittCommit}`,
      `Basis (voriger Release): ${e.basisCommit}`,
      "",
      CI_HINWEIS,
      "",
      "Kein Freigabeurteil (freigabeBereit: false). Freigabedatei, Release-Merge nach main, Bildbau und Auslieferung nur durch den Betreiber (RELEASE-PROZESS Abschnitt 4).",
    ].join("\n"),
  };
}

/**
 * Ausführungsmodus: pusht den lokal angelegten Zweig und erstellt einen Entwurfs-PR. Voraussetzung: Zweig steht lokal auf dem
 * Schnitt-Commit und existiert auf dem Remote nicht, kein PR zu diesem Zweig. Abbruch ohne Änderung, wenn das nicht stimmt.
 * Ergebnis { ok, status, schritte, prNummer, text }; status: abgebrochen (nichts verändert), teilweise (gepusht, PR fehlt/unklar), vollstaendig.
 */
export function ausfuehrenModus(wurzel, e, remote = process.env.KANDIDAT_REMOTE || "origin") {
  const schritte = [];
  const abbruch = (text) => ({ ok: false, status: "abgebrochen", schritte, prNummer: null, text: `abgebrochen, nichts gepusht und kein PR erstellt: ${text}` });
  if (e.status !== "unterlagen-erzeugt" || e.freigabeBereit !== false) return abbruch("nicht bewertbar (fail-closed)");
  const rc = e.rcZweig;
  if (!rcGueltig(rc) || rc !== `release/rc-${e.releaseId}`) return abbruch("Zielzweig nicht in der Allowlist (release/rc-<id>)");
  if (!REMOTE_MUSTER.test(remote)) return abbruch("Remote-Name ungültig");
  const remotes = versuch(() => git(wurzel, ["remote"]).split(/\r?\n/).filter(Boolean));
  if (!remotes || !remotes.includes(remote)) return abbruch("Remote nicht konfiguriert");
  const ref = `refs/heads/${rc}`;
  const lokal = versuch(() => git(wurzel, ["rev-parse", "--verify", "--quiet", "--end-of-options", ref]).trim());
  if (lokal !== e.schnittCommit) return abbruch("lokaler Zweig steht nicht auf dem Schnitt-Commit");
  schritte.push({ schritt: "lokaler Zweig auf Schnitt-Commit geprüft", ergebnis: "ok" });
  const entfernt = versuch(() => git(wurzel, ["ls-remote", "--heads", "--", remote, ref]).trim());
  if (entfernt == null) return abbruch("Remote nicht lesbar");
  if (entfernt !== "") return abbruch("Zweig existiert schon auf dem Remote (wird nie überschrieben)");
  schritte.push({ schritt: "Zweig auf dem Remote nicht vorhanden geprüft", ergebnis: "ok" });
  // Ziel des Pushs = geprüftes Ziel: eine abweichende Push-URL (pushurl, pushInsteadOf) bricht fail-closed ab; URLs werden nie ausgegeben.
  const abruf = versuch(() => git(wurzel, ["remote", "get-url", remote]).trim());
  const ziel = versuch(() => git(wurzel, ["remote", "get-url", "--push", remote]).trim());
  if (!abruf || ziel !== abruf) return abbruch("Push-Ziel weicht vom geprüften Remote ab oder ist nicht lesbar (pushurl/pushInsteadOf)");
  schritte.push({ schritt: "Push-Ziel entspricht dem geprüften Remote", ergebnis: "ok" });
  // gh nimmt das Repository aus dem Arbeitsverzeichnis: Umgebungsvariablen, die Repository, Host oder Token umbiegen, entfernen.
  const ghEnv = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", ...GH_UMGEBUNG };
  for (const k of GH_ENTFERNEN) delete ghEnv[k];
  const ghOpt = optionen(wurzel, { env: ghEnv });
  const texte = prTexte(e);
  kontext.ausfuehren = true;
  try {
    let vorhanden;
    try { vorhanden = starte("gh", ["pr", "list", "--head", rc, "--state", "all", "--json", "number", "--jq", "length"], ghOpt).trim(); } catch { vorhanden = null; }
    if (vorhanden !== "0") return abbruch(vorhanden == null ? "PR-Abfrage fehlgeschlagen (fail-closed)" : "zu diesem Zweig gibt es schon einen PR");
    schritte.push({ schritt: "kein bestehender PR zum Zweig geprüft", ergebnis: "ok" });
    try { starte("git", ["push", `--force-with-lease=${ref}:`, "--no-follow-tags", "--", remote, `${ref}:${ref}`], optionen(wurzel, { stdio: ["ignore", "ignore", "ignore"] })); } catch {
      schritte.push({ schritt: "Push", ergebnis: "fehlgeschlagen" });
      return { ok: false, status: "abgebrochen", schritte, prNummer: null, text: "Push fehlgeschlagen; es wurde kein PR erstellt. Ob der Zweig auf dem Remote entstanden ist, bitte prüfen (nichts wurde zurückgenommen)" };
    }
    schritte.push({ schritt: "Push", ergebnis: "ok" });
    let roh;
    try { roh = starte("gh", ["pr", "create", "--draft", "--base", PR_BASIS, "--head", rc, "--title", texte.titel, "--body", texte.text], ghOpt); } catch {
      schritte.push({ schritt: "Entwurfs-PR", ergebnis: "fehlgeschlagen" });
      return { ok: false, status: "teilweise", schritte, prNummer: null, text: `TEILWEISE: ${rc} ist gepusht, der Entwurfs-PR wurde NICHT erstellt (bitte prüfen; der Zweig wird nicht zurückgenommen)` };
    }
    const nr = /\/pull\/(\d{1,9})\b/.exec(String(roh));
    if (!nr) {
      schritte.push({ schritt: "Entwurfs-PR", ergebnis: "Nummer nicht lesbar" });
      return { ok: false, status: "teilweise", schritte, prNummer: null, text: `TEILWEISE: ${rc} ist gepusht, der Entwurfs-PR ist unklar (Nummer nicht lesbar; bitte prüfen)` };
    }
    schritte.push({ schritt: "Entwurfs-PR", ergebnis: "ok" });
    return { ok: true, status: "vollstaendig", schritte, prNummer: Number(nr[1]), text: `${rc} gepusht und Entwurfs-PR #${nr[1]} (draft, Basis ${PR_BASIS}) erstellt; nichts gemergt` };
  } finally { kontext.ausfuehren = false; }
}

/* -------------------------------------------------------------------- CLI */

export function argumenteLesen(argv) {
  const o = {};
  const mitWert = new Set(["--kandidat", "--basis", "--release-id", "--ausgabe", "--wurzel"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (mitWert.has(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} braucht einen Wert`);
      o[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    } else if (a === "--anlegen") o.anlegen = true;
    else if (a === "--ausfuehren") o.ausfuehren = true;
    else if (a === "--kurz") o.kurz = true;
    else throw new Error(`unbekannte Option: ${a}`);
  }
  return o;
}

export function kurzfassung(e) {
  const z = [`Kandidat ${e.releaseId} · Schnitt ${e.schnittCommit} · Basis ${e.basisCommit} · ${e.status} · freigabeBereit: false`];
  for (const g of e.nichtBewertbarGruende) z.push(`  nicht bewertbar - ${g}`);
  for (const w of e.warnungen || []) z.push(`  Warnung - ${w}`);
  if (e.ausfuehrung) z.push(`  Ausführung: ${e.ausfuehrung.status}${e.ausfuehrung.prNummer ? ` (Entwurfs-PR #${e.ausfuehrung.prNummer})` : ""}`);
  if (e.pfade) z.push(`  ${e.pfade.geaenderteDateien} Dateien; kritisch: ${e.pfade.kritischeDateienGesamt}; Start-Schreibvorgänge: ${e.pfade.startschreibvorgaengeBetroffen.join(", ") || "keine"}`);
  if (e.g2Belege) z.push(`  G2-Kandidaten: ${e.g2Belege.prsGesamt} PRs, ${e.g2Belege.commitsOhnePrBetreffGesamt} Commits ohne PR-Betreff`);
  if (e.g8g9Listen) z.push(`  G8: ${e.g8g9Listen.g8.vorschau} (${e.g8g9Listen.g8.blockerGesamt}); G9: ${e.g8g9Listen.g9.vorschau} (${e.g8g9Listen.g9.blockerGesamt})`);
  if (e.statuswechsel) z.push(...statuswechselZeilen(e.statuswechsel, 20));
  return z.join("\n");
}

const fehler = (s) => console.error(sicher(s));

export function main(argv) {
  let o;
  try { o = argumenteLesen(argv); } catch (err) { fehler("Aufruf: " + err.message); return 2; }
  if (!o.kandidat || !o.basis || !o.releaseId || !RELEASE_ID.test(o.releaseId)) {
    fehler("Aufruf: --kandidat <commit> --basis <commit> --release-id <id> [--ausgabe <verz>] [--anlegen [--ausfuehren]] [--wurzel <repo>] [--kurz]");
    return 2;
  }
  if (o.ausfuehren && !o.anlegen) { fehler("Aufruf: --ausfuehren gilt nur zusammen mit --anlegen"); return 2; }
  const wurzel = path.resolve(o.wurzel || path.join(HIER, ".."));
  let e;
  try { e = trockenlauf({ wurzel, kandidat: o.kandidat, basis: o.basis, releaseId: o.releaseId }); } catch (err) {
    fehler("Lesefehler: " + (err && err.message));
    return 1;
  }
  if (e.aufrufFehler) { fehler("Aufruf: " + e.aufrufFehler); return 2; }
  let ausgabeFehler = null;
  if (o.ausgabe) {
    if (e.status !== "unterlagen-erzeugt") ausgabeFehler = "nicht bewertbar: keine Unterlagen geschrieben (fail-closed)";
    else ausgabeFehler = unterlagenSchreiben(wurzel, o.ausgabe, e);
    if (ausgabeFehler) fehler("Ausgabe verweigert: " + ausgabeFehler);
  }
  let anlegen = null;
  if (o.anlegen && !ausgabeFehler) {
    anlegen = rcAnlegen(wurzel, e);
    fehler("Anlegen: " + anlegen.text);
  }
  let ausfuehrung = null;
  if (o.ausfuehren && anlegen && anlegen.ok) {
    ausfuehrung = ausfuehrenModus(wurzel, e);
    e.ausfuehrung = { status: ausfuehrung.status, schritte: ausfuehrung.schritte, prNummer: ausfuehrung.prNummer, hinweis: CI_HINWEIS };
    fehler("Ausführung: " + ausfuehrung.text);
    fehler("Hinweis: " + CI_HINWEIS);
  } else if (o.ausfuehren) {
    e.ausfuehrung = { status: "abgebrochen", schritte: [], prNummer: null };
    fehler("Ausführung: abgebrochen, nichts gepusht und kein PR erstellt (Anlegen nicht erfolgt)");
  }
  if (o.kurz) console.log(kurzfassung(e));
  else { console.log(JSON.stringify(e, null, 2)); console.error(kurzfassung(e)); }
  if (ausgabeFehler || (anlegen && !anlegen.ok) || (o.ausfuehren && !(ausfuehrung && ausfuehrung.ok))) return 1;
  return e.status === "unterlagen-erzeugt" ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
