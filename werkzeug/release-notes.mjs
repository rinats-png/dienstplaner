#!/usr/bin/env node
/* ==========================================================================
   RELEASE-NOTES (RST-4) — Deterministischer Generator (nur lesend)

   Erzeugt Release-Notes für einen Bereich <basis>..<kandidat> ausschließlich
   aus Git-Historie (Commit-Betreffs/-Texte, geänderte Pfade), Pfadklassen
   (aus werkzeug/release-kandidat.mjs), SSOT (docs/acc45/work-packages.json)
   und optionalen Schalter-/Unfertig-Listen (RELEASE-SCHALTER.json,
   RELEASE-UNFERTIG.json).

   Grenzen:
     - Ausschließlich lesend: keine Zweige, keine Commits, keine geschriebenen
       Dateien im Repository; kein Netzaufruf (kein gh/curl).
     - Deterministisch: gleiche Eingabe liefert byte-gleiche JSON- und
       Markdown-Ausgabe (keine Uhrzeit, keine Hosts, sortierte Listen).
     - Keine Halluzinationen: Titel, Gruppengründe, Schalter, Migrationen und
       Grenzen stammen belegbar aus Git/SSOT oder werden als nicht ermittelbar
       bzw. fehlend ausgewiesen. `freigabeBereit` ist immer false.
     - Alle Ausgaben durchlaufen sicher() und eine Geheimnis-Maskierung.

   Aufruf:
     node werkzeug/release-notes.mjs --kandidat <commit> --basis <commit>
         --release-id <id> [--format json|markdown] [--pr-titel <json-datei>]
         [--wurzel <repo>]
   Rückgabe:
     0 vollständig erzeugt (kein Freigabeurteil)
     1 nicht bewertbar oder unvollständig (fail-closed)
     2 Aufruffehler
   ========================================================================== */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KONFIG_STANDARD,
  freigabelisteLesen,
  g8Blocker,
  g9Befunde,
  prsAusCommits,
  revisionAufloesen,
  sicher,
} from "./release-pruefung.mjs";
import {
  PFADKLASSEN,
  pfadklasse,
  pfadklassenZaehlen,
} from "./release-kandidat.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = 1;
const RELEASE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const PR_MERGE = /^Merge pull request #(\d+)\b/;
const PR_SQUASH = /\((?:PR )?#(\d+)\)\s*$/;
const PR_FORM = /^#[1-9]\d*$/;
const ZEITGRENZE_MS = 60_000;
const GRENZE = { commitsOhnePr: 100, deployVorlagen: 100, schalterProPr: 50, stand: 240 };

/** Ausführung aller Fremdprozesse (im Test ersetzbar und protokollierbar). */
export const lauf = { exec: execFileSync };

const LESEN_GIT = new Set(["rev-parse", "log", "rev-list", "diff", "diff-tree", "show", "merge-base", "ls-tree", "cat-file"]);
const VERBOTEN_LESEN = /^(--output|--ext-diff|--textconv|--open-files-in-pager|-O|--exec|--upload-pack|--receive-pack|--git-dir|--work-tree|--config|-c$|--no-index)/;

/** Feste Allowlist: ausschließlich lesende Git-Unterbefehle ohne Dateiausgabe oder Fremdprogramme. */
export function aufrufErlaubt(cmd, args) {
  if (cmd !== "git") return `${cmd}: nicht in der Allowlist`;
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) return "Argumente ungültig";
  const u = args[0];
  if (!LESEN_GIT.has(u)) return `git ${String(u)}: nicht in der lesenden Allowlist`;
  if (args.slice(1).some((a) => VERBOTEN_LESEN.test(a))) return `${u}: Option mit Dateiausgabe oder Fremdprogramm nicht zulässig`;
  return null;
}

function optionen(cwd, extra = {}) {
  return {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: ZEITGRENZE_MS,
    env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" },
    ...extra,
  };
}

function git(w, args, extra) {
  const grund = aufrufErlaubt("git", args);
  if (grund) throw new Error(`Aufruf nicht erlaubt: ${grund}`);
  return lauf.exec("git", args, optionen(w, extra));
}

const versuch = (f) => { try { return f(); } catch { return null; } };

/* ----------------------------------------------------- Maskierung & Text */

const GEHEIM_MUSTER = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----|$)/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}\b/g,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];
const URL_MIT_ZUGANG = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s:/@"'<>]{1,}:[^\s:/@"'<>]{1,}@/gi;
const GEHEIM_ZUWEISUNG = /(\b(?:CENTRIC_PFEFFER|RESEND_API_KEY|REDIS_REST_TOKEN|VAPID_PRIVATE|SMTP_PASS(?:WORD)?|[A-Z0-9_]*(?:SECRET|PASSWORT|PASSWORD|API_KEY|TOKEN|AUTH_KEY|PRIVATE_KEY))\s*[=:]\s*["']?)[^\s"',;}]{8,}/g;

/** Maskiert bekannte Geheimnismuster in Freitexten, ohne Hashes/Digests zu verändern. */
export function geheimnisMaskieren(text) {
  let out = String(text);
  for (const re of GEHEIM_MUSTER) out = out.replace(re, "[ENTFERNT]");
  out = out.replace(URL_MIT_ZUGANG, "$1[ENTFERNT]@");
  out = out.replace(GEHEIM_ZUWEISUNG, "$1[ENTFERNT]");
  return out;
}

const reinText = (s) => sicher(geheimnisMaskieren(s));

function tiefSicher(x) {
  if (typeof x === "string") return reinText(x);
  if (Array.isArray(x)) return x.map(tiefSicher);
  if (x && typeof x === "object") {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [reinText(k), tiefSicher(v)]));
  }
  return x;
}

/* --------------------------------------------------------------- Gruppen */

export const GRUPPEN = Object.freeze([
  { id: "sicherheit", titel: "Sicherheit & Zugriff" },
  { id: "migrationen-und-betrieb", titel: "Migrationen, Deployment & CI" },
  { id: "fehlerbehebungen", titel: "Fehlerbehebungen" },
  { id: "funktionen", titel: "Funktionen" },
  { id: "server-und-kern", titel: "Server & Kernlogik" },
  { id: "oberflaeche", titel: "Oberfläche" },
  { id: "tests-und-werkzeuge", titel: "Tests & Werkzeuge" },
  { id: "dokumentation", titel: "Dokumentation & Website" },
  { id: "sonstiges", titel: "Sonstiges" },
]);

const SICHERHEIT_TITEL = /^(?:(?:fix|feat|chore|refactor)\s*\((?:sec|security|sicherheit|dsgvo|datenschutz|auth|2fa|zugriff|rechte)[^)]*\)|(?:sec|security|sicherheit)(?:\([^)]*\))?!?:)/i;
const FIX_TITEL = /^fix(?:\([^)]*\))?!?:/i;
const FEAT_TITEL = /^feat(?:\([^)]*\))?!?:/i;
const SICHERHEIT_SSOT = /^(?:ABN|SI)-/i;
const DEPLOY_VORLAGE_PFAD = /^(?:deploy\/|Dockerfile|(?:docker-)?compose[^/]*\.ya?ml$|\.env)/;
const SCHALTER_QUELLE_PFAD = /^(?:server\/|server\.mjs$|docs\/acc45\/RELEASE-(?:SCHALTER|UNFERTIG)\.json$)/;
const CENTRIC_NAME = /\bCENTRIC_[A-Z0-9_]+\b/g;

function dominantePfadklasse(zaehler) {
  let beste = null;
  let max = 0;
  for (const k of PFADKLASSEN) {
    const n = zaehler[k.id] || 0;
    if (n > max) { max = n; beste = k.id; }
  }
  return beste;
}

/** Ordnet einen PR deterministisch genau einer Gruppe zu (mit nachvollziehbarem Grund). */
export function prGruppeBestimmen({ titel, pfade, pfadklassen: zaehler, ssotPakete = [], migrationenBetroffen = [] }) {
  const t = String(titel || "");
  if (SICHERHEIT_TITEL.test(t)) return { gruppe: "sicherheit", grund: "titel-praefix:sicherheit" };
  if (pfade.some((p) => p.startsWith("werkzeug/sicherheit/"))) return { gruppe: "sicherheit", grund: "pfad:werkzeug/sicherheit/" };
  const sichPaket = ssotPakete.find((p) => SICHERHEIT_SSOT.test(p.id));
  if (sichPaket) return { gruppe: "sicherheit", grund: `ssot-id:${sichPaket.id}` };

  if (migrationenBetroffen.length > 0) return { gruppe: "migrationen-und-betrieb", grund: `startschreibvorgang:${migrationenBetroffen[0]}` };
  if (FIX_TITEL.test(t)) return { gruppe: "fehlerbehebungen", grund: "titel-praefix:fix" };
  if (FEAT_TITEL.test(t)) return { gruppe: "funktionen", grund: "titel-praefix:feat" };

  if (pfade.length > 0 && pfade.every((p) => pfadklasse(p) === "pruefungen" || pfadklasse(p) === "werkzeug")) {
    return { gruppe: "tests-und-werkzeuge", grund: "nur-pfadklassen:pruefungen/werkzeug" };
  }
  if (pfade.length > 0 && pfade.every((p) => pfadklasse(p) === "docs" || pfadklasse(p) === "website-marketing")) {
    return { gruppe: "dokumentation", grund: "nur-pfadklassen:docs/website-marketing" };
  }

  const dom = dominantePfadklasse(zaehler);
  if (dom === "deploy-vorlagen" || dom === "workflows" || dom === "paketkette") {
    return { gruppe: "migrationen-und-betrieb", grund: `pfadklasse:${dom}` };
  }
  if (dom === "server") return { gruppe: "server-und-kern", grund: "pfadklasse:server" };
  if (dom === "app") return { gruppe: "oberflaeche", grund: "pfadklasse:app" };
  if (dom === "pruefungen" || dom === "werkzeug") return { gruppe: "tests-und-werkzeuge", grund: `pfadklasse:${dom}` };
  if (dom === "docs" || dom === "website-marketing") return { gruppe: "dokumentation", grund: `pfadklasse:${dom}` };
  return { gruppe: "sonstiges", grund: "fallback:sonstiges" };
}

/* ----------------------------------------------------------- Git-Lesen */

function lesenAus(w, rev, pfad) {
  return versuch(() => git(w, ["show", `${rev}:${pfad}`], { stdio: ["ignore", "pipe", "ignore"] }));
}

function jsonAus(w, rev, pfad) {
  const t = lesenAus(w, rev, pfad);
  if (t == null) return { vorhanden: false, wert: null, fehler: null };
  try { return { vorhanden: true, wert: JSON.parse(t), fehler: null }; } catch (e) {
    return { vorhanden: true, wert: null, fehler: `${pfad} kein gültiges JSON: ${e.message}` };
  }
}

function commitsLesen(w, basis, kandidat) {
  const roh = versuch(() => git(w, ["log", "-z", "--format=%H%x1f%P%x1f%s%x1f%b", `${basis}..${kandidat}`]));
  const ersteElter = versuch(() => git(w, ["rev-list", "--first-parent", `${basis}..${kandidat}`]).split("\n").filter(Boolean));
  if (roh == null || ersteElter == null) return null;
  const alle = roh.split("\0").filter(Boolean).map((rec) => {
    const [sha, eltern, betreff, ...rest] = rec.split("\x1f");
    return {
      sha,
      eltern: (eltern || "").split(" ").filter(Boolean),
      betreff: betreff || "",
      text: rest.join("\x1f"),
    };
  });
  alle.sort((a, b) => a.sha.localeCompare(b.sha));
  return { alle, ersteElter: new Set(ersteElter) };
}

function commitPfade(w, commit) {
  let roh;
  if (commit.eltern.length >= 2) {
    roh = versuch(() => git(w, ["diff", "--name-only", "-z", "--no-renames", commit.eltern[0], commit.sha]));
  } else if (commit.eltern.length === 1) {
    roh = versuch(() => git(w, ["diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", commit.sha]));
  } else {
    roh = versuch(() => git(w, ["diff-tree", "--root", "--no-commit-id", "--name-only", "-r", "-z", "--no-renames", commit.sha]));
  }
  if (roh == null) return null;
  return [...new Set(roh.split("\0").filter(Boolean))].sort();
}

function commitSchalter(w, commit, pfade) {
  const relevant = pfade.filter((p) => SCHALTER_QUELLE_PFAD.test(p));
  if (relevant.length === 0) return [];
  let diff;
  if (commit.eltern.length >= 2) {
    diff = versuch(() => git(w, ["diff", "-U0", "--no-renames", commit.eltern[0], commit.sha, "--", ...relevant]));
  } else if (commit.eltern.length === 1) {
    diff = versuch(() => git(w, ["diff-tree", "-p", "-U0", "--no-commit-id", "-r", "--no-renames", commit.sha, "--", ...relevant]));
  } else {
    diff = versuch(() => git(w, ["diff-tree", "-p", "--root", "-U0", "--no-commit-id", "-r", "--no-renames", commit.sha, "--", ...relevant]));
  }
  if (diff == null) return [];
  const funde = new Set();
  for (const zeile of diff.split(/\r?\n/)) {
    if (!(zeile.startsWith("+") || zeile.startsWith("-")) || zeile.startsWith("+++") || zeile.startsWith("---")) continue;
    for (const m of zeile.matchAll(CENTRIC_NAME)) funde.add(m[0]);
  }
  return [...funde].sort();
}

function startquellenFuerPfade(pfade) {
  const menge = new Set(pfade);
  const out = KONFIG_STANDARD.startschreibvorgaenge
    .filter((s) => s.quellen.some((q) => menge.has(q)))
    .map((s) => s.id);
  if (KONFIG_STANDARD.startblockQuellen.some((q) => menge.has(q))) out.push("STARTBLOCK");
  return out.sort();
}

/* ----------------------------------------------------------- Auswertung */

const istObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

function prTitelAusDateiLesen(pfad) {
  const roh = readFileSync(pfad, "utf8");
  const j = JSON.parse(roh);
  if (!istObj(j)) throw new Error("--pr-titel muss ein JSON-Objekt sein ({ \"123\": \"Titel\" | { \"titel\": \"Titel\" } })");
  const karte = new Map();
  for (const [k, v] of Object.entries(j)) {
    const nrText = k.replace(/^#/, "");
    if (!/^[1-9]\d*$/.test(nrText)) throw new Error(`--pr-titel: ungültige PR-Nummer '${k}'`);
    const titel = typeof v === "string" ? v.trim() : (istObj(v) && typeof v.titel === "string" ? v.titel.trim() : "");
    if (!titel) throw new Error(`--pr-titel: fehlender Titel für PR #${nrText}`);
    karte.set(Number(nrText), titel);
  }
  return karte;
}

function titelFuerPr(nr, prCommits, prTitelKarte) {
  if (prTitelKarte && prTitelKarte.has(nr)) {
    return { titel: prTitelKarte.get(nr), quelle: "eingabe-datei" };
  }
  const merge = prCommits.find((c) => PR_MERGE.test(c.betreff) || c.eltern.length >= 2);
  if (merge) {
    const ersteZeile = String(merge.text || "").split(/\r?\n/).map((z) => z.trim()).find(Boolean);
    if (ersteZeile) return { titel: ersteZeile, quelle: "merge-text" };
    return { titel: merge.betreff.trim(), quelle: "merge-betreff" };
  }
  const squash = prCommits.find((c) => PR_SQUASH.test(c.betreff));
  if (squash) {
    const bereinigt = squash.betreff.replace(PR_SQUASH, "").trim();
    return { titel: bereinigt || squash.betreff.trim(), quelle: "squash-betreff" };
  }
  return { titel: prCommits[0].betreff.trim(), quelle: "commit-betreff" };
}

function ssotPrIndex(ssot) {
  const index = new Map();
  for (const p of ssot.pakete) {
    if (!istObj(p) || typeof p.id !== "string" || !Array.isArray(p.pr)) continue;
    for (const eintrag of p.pr) {
      if (typeof eintrag !== "string" || !PR_FORM.test(eintrag)) continue;
      const nr = Number(eintrag.slice(1));
      if (!index.has(nr)) index.set(nr, []);
      index.get(nr).push({
        id: p.id,
        titel: typeof p.titel === "string" ? p.titel.slice(0, GRENZE.stand) : "",
        prio: typeof p.prio === "string" ? p.prio : null,
        status: typeof p.status === "string" ? p.status : null,
        strang: typeof p.strang === "string" ? p.strang : null,
      });
    }
  }
  for (const liste of index.values()) liste.sort((a, b) => a.id.localeCompare(b.id));
  return index;
}

function schalterDelta(basisInfo, kopfInfo, basisUnfertigInfo, kopfUnfertigInfo) {
  const basisVars = istObj(basisInfo.wert?.variablen) ? basisInfo.wert.variablen : null;
  const kopfVars = istObj(kopfInfo.wert?.variablen) ? kopfInfo.wert.variablen : null;
  const neu = [];
  const entfernt = [];
  const klasseGeaendert = [];
  if (basisVars && kopfVars) {
    for (const name of Object.keys(kopfVars).sort()) {
      if (!(name in basisVars)) neu.push({ name, klasse: kopfVars[name]?.klasse ?? null });
      else if (basisVars[name]?.klasse !== kopfVars[name]?.klasse) {
        klasseGeaendert.push({ name, vorher: basisVars[name]?.klasse ?? null, nachher: kopfVars[name]?.klasse ?? null });
      }
    }
    for (const name of Object.keys(basisVars).sort()) {
      if (!(name in kopfVars)) entfernt.push({ name, klasse: basisVars[name]?.klasse ?? null });
    }
  }
  const kopfUnfertig = Array.isArray(kopfUnfertigInfo.wert?.funktionen) ? kopfUnfertigInfo.wert.funktionen : null;
  const basisUnfertig = Array.isArray(basisUnfertigInfo.wert?.funktionen) ? basisUnfertigInfo.wert.funktionen : null;
  const unfertigAktiv = (kopfUnfertig || [])
    .filter((f) => istObj(f) && typeof f.id === "string")
    .map((f) => ({
      id: f.id,
      name: typeof f.name === "string" ? f.name : f.id,
      variablen: Array.isArray(f.variablen) ? [...f.variablen].filter((v) => typeof v === "string").sort() : [],
      ssotPakete: Array.isArray(f.ssotPakete) ? [...f.ssotPakete].filter((v) => typeof v === "string").sort() : [],
      quelltextKonstanten: Array.isArray(f.quelltextKonstanten)
        ? f.quelltextKonstanten.filter(istObj).map((q) => ({ name: String(q.name || ""), sollWert: q.sollWert ?? null }))
        : [],
      stand: typeof f.stand === "string" ? f.stand.slice(0, GRENZE.stand) : null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  let unfertigNeu = null;
  let unfertigEntfernt = null;
  if (basisUnfertig && kopfUnfertig) {
    const bIds = new Set(basisUnfertig.filter((f) => istObj(f) && typeof f.id === "string").map((f) => f.id));
    const kIds = new Set(kopfUnfertig.filter((f) => istObj(f) && typeof f.id === "string").map((f) => f.id));
    unfertigNeu = [...kIds].filter((id) => !bIds.has(id)).sort();
    unfertigEntfernt = [...bIds].filter((id) => !kIds.has(id)).sort();
  }

  return {
    basisSchalterDateiGelesen: Boolean(basisVars),
    kandidatSchalterDateiGelesen: Boolean(kopfVars),
    basisUnfertigDateiGelesen: Boolean(basisUnfertig),
    kandidatUnfertigDateiGelesen: Boolean(kopfUnfertig),
    vergleichMoeglich: Boolean(basisVars && kopfVars),
    neu,
    entfernt,
    klasseGeaendert,
    unfertigAktiv,
    unfertigNeu,
    unfertigEntfernt,
  };
}

function basisListenstatusErmitteln(w, kandidat, basis) {
  const text = lesenAus(w, kandidat, KONFIG_STANDARD.freigabeListe);
  if (text == null) return { status: "datei-fehlt", fehler: [] };
  const liste = freigabelisteLesen(text);
  const treffer = liste.zeilen.filter((z) => z.commit === basis);
  const aktivOderVorherig = treffer.find((z) => z.status === "aktiv" || z.status === "vorherig");
  const status = aktivOderVorherig ? aktivOderVorherig.status : (treffer.length > 0 ? treffer[0].status : "nicht-gelistet");
  return { status, fehler: liste.fehler };
}

/** Gesamtlauf (rein lesend). Liefert strukturiertes Release-Notes-Objekt samt Markdown. */
export function releaseNotesErzeugen({ wurzel, kandidat: kRev, basis: bRev, releaseId, prTitelKarte = null }) {
  const kandidat = revisionAufloesen(wurzel, kRev);
  const basis = revisionAufloesen(wurzel, bRev);
  if (!kandidat || !basis) {
    return { aufrufFehler: !kandidat ? "--kandidat ist kein Commit" : "--basis ist kein Commit" };
  }

  const fehler = [];
  const hinweise = [
    "PR-Titel und Änderungen stammen lokal aus Git-Historie und SSOT (ohne GitHub-API-Abfrage).",
    "G8/G9 sind Vorschauen ohne Betreiber-Annahmen (akzeptiertePakete/akzeptierteBefunde leer).",
  ];

  const baum = versuch(() => git(wurzel, ["rev-parse", `${kandidat}^{tree}`]).trim());
  if (!baum) fehler.push("Schnitt-Baum nicht ermittelbar");
  if (basis === kandidat) fehler.push("Basis = Kandidat (leerer Bereich)");
  const shallow = versuch(() => git(wurzel, ["rev-parse", "--is-shallow-repository"]).trim());
  if (shallow !== "false") fehler.push("Flacher oder unlesbarer Klon: Historie unvollständig (voller Klon nötig)");
  if (basis !== kandidat && versuch(() => git(wurzel, ["merge-base", "--is-ancestor", basis, kandidat]) ?? "") === null) {
    fehler.push("Basis ist kein Vorfahr des Kandidaten");
  }

  const commits = fehler.length === 0 ? commitsLesen(wurzel, basis, kandidat) : null;
  if (fehler.length === 0 && !commits) fehler.push("Commit-Liste nicht ermittelbar");
  if (commits && commits.alle.length === 0) fehler.push("Commit-Bereich ist leer");

  const gesamtDiffRoh = fehler.length === 0
    ? versuch(() => git(wurzel, ["diff", "--name-only", "-z", "--no-renames", basis, kandidat]))
    : null;
  if (fehler.length === 0 && gesamtDiffRoh == null) fehler.push("Gesamt-Diff nicht ermittelbar");
  const gesamtPfade = gesamtDiffRoh == null ? [] : [...new Set(gesamtDiffRoh.split("\0").filter(Boolean))].sort();

  const ssotInfo = jsonAus(wurzel, kandidat, KONFIG_STANDARD.ssot);
  if (ssotInfo.fehler) fehler.push(ssotInfo.fehler);
  const ssot = istObj(ssotInfo.wert) && Array.isArray(ssotInfo.wert.pakete) ? ssotInfo.wert : null;
  if (!ssot && !ssotInfo.fehler) fehler.push(`${KONFIG_STANDARD.ssot} im Kandidaten fehlt oder ist ungültig`);

  const basisSchalter = jsonAus(wurzel, basis, KONFIG_STANDARD.schalterDatei);
  const kopfSchalter = jsonAus(wurzel, kandidat, KONFIG_STANDARD.schalterDatei);
  const basisUnfertig = jsonAus(wurzel, basis, KONFIG_STANDARD.unfertigDatei);
  const kopfUnfertig = jsonAus(wurzel, kandidat, KONFIG_STANDARD.unfertigDatei);
  for (const [name, info] of [
    [`basis:${KONFIG_STANDARD.schalterDatei}`, basisSchalter],
    [`kandidat:${KONFIG_STANDARD.schalterDatei}`, kopfSchalter],
    [`basis:${KONFIG_STANDARD.unfertigDatei}`, basisUnfertig],
    [`kandidat:${KONFIG_STANDARD.unfertigDatei}`, kopfUnfertig],
  ]) {
    if (info.fehler) hinweise.push(`${name}: ${info.fehler}`);
  }
  if (!kopfSchalter.vorhanden) hinweise.push(`${KONFIG_STANDARD.schalterDatei} im Kandidaten nicht vorhanden.`);
  if (!basisSchalter.vorhanden) hinweise.push(`${KONFIG_STANDARD.schalterDatei} in der Basis nicht vorhanden: Schalter-Delta nicht vergleichbar.`);
  if (!kopfUnfertig.vorhanden) hinweise.push(`${KONFIG_STANDARD.unfertigDatei} im Kandidaten nicht vorhanden.`);

  const listenInfo = basisListenstatusErmitteln(wurzel, kandidat, basis);
  if (listenInfo.status !== "aktiv" && listenInfo.status !== "vorherig") {
    hinweise.push(`Basis ${basis.slice(0, 12)} hat in ${KONFIG_STANDARD.freigabeListe} den Status '${listenInfo.status}' (nicht aktiv/vorherig).`);
  }
  if (listenInfo.fehler.length > 0) hinweise.push(`Freigabeliste weist Formatfehler auf (${listenInfo.fehler.length}).`);

  const erwartetePrs = commits ? prsAusCommits(commits.alle) : [];
  const prIndex = ssot ? ssotPrIndex(ssot) : new Map();
  const commitsProPr = new Map(erwartetePrs.map((nr) => [nr, []]));
  if (commits) {
    for (const c of commits.alle) {
      const nrs = prsAusCommits([c]);
      for (const nr of nrs) {
        if (commitsProPr.has(nr)) commitsProPr.get(nr).push(c);
      }
    }
  }

  const prEintraege = [];
  const diffFehlerPrs = [];
  for (const nr of erwartetePrs) {
    const prCommits = commitsProPr.get(nr) || [];
    const titelInfo = titelFuerPr(nr, prCommits, prTitelKarte);
    const pfadMenge = new Set();
    const schalterMenge = new Set();
    let diffOk = true;
    for (const c of prCommits) {
      const cp = commitPfade(wurzel, c);
      if (cp == null) { diffOk = false; continue; }
      for (const p of cp) pfadMenge.add(p);
      for (const s of commitSchalter(wurzel, c, cp)) schalterMenge.add(s);
    }
    if (!diffOk) diffFehlerPrs.push(nr);
    const pfade = [...pfadMenge].sort();
    const zaehler = pfadklassenZaehlen(pfade);
    const ssotPakete = prIndex.get(nr) || [];
    const migrationenBetroffen = startquellenFuerPfade(pfade);
    const einordnung = prGruppeBestimmen({
      titel: titelInfo.titel,
      pfade,
      pfadklassen: zaehler,
      ssotPakete,
      migrationenBetroffen,
    });
    prEintraege.push({
      pr: nr,
      prText: `#${nr}`,
      titel: titelInfo.titel,
      titelQuelle: titelInfo.quelle,
      commits: prCommits.map((c) => c.sha).sort(),
      gruppe: einordnung.gruppe,
      gruppenGrund: einordnung.grund,
      dateienGesamt: pfade.length,
      pfadklassen: zaehler,
      ssotPakete,
      migrationenBetroffen,
      schalterBetroffen: [...schalterMenge].slice(0, GRENZE.schalterProPr),
      schalterBetroffenGekuerzt: Math.max(0, schalterMenge.size - GRENZE.schalterProPr),
      diffBewertbar: diffOk,
    });
  }
  if (diffFehlerPrs.length > 0) fehler.push(`Diff nicht ermittelbar für PR(s): ${diffFehlerPrs.map((n) => `#${n}`).join(", ")}`);

  const commitsOhnePrAlle = commits
    ? commits.alle
      .filter((c) => commits.ersteElter.has(c.sha) && prsAusCommits([c]).length === 0)
      .map((c) => ({ sha: c.sha, betreff: c.betreff.trim() }))
      .sort((a, b) => a.sha.localeCompare(b.sha))
    : [];

  const gruppenMap = new Map(GRUPPEN.map((g) => [g.id, []]));
  for (const e of prEintraege) gruppenMap.get(e.gruppe).push(e);
  const gruppen = GRUPPEN.map((g) => ({
    id: g.id,
    titel: g.titel,
    anzahl: gruppenMap.get(g.id).length,
    prs: gruppenMap.get(g.id).sort((a, b) => a.pr - b.pr),
  }));

  const erfasstePrs = prEintraege.map((e) => e.pr);
  const erfasstSet = new Set(erfasstePrs);
  const fehlendePrs = erwartetePrs.filter((nr) => !erfasstSet.has(nr));
  const doppeltePrs = erfasstePrs.filter((nr, i) => erfasstePrs.indexOf(nr) !== i);
  const gruppiertePrs = gruppen.reduce((s, g) => s + g.anzahl, 0);
  const vollstaendig = fehler.length === 0 && fehlendePrs.length === 0 && doppeltePrs.length === 0 && gruppiertePrs === erwartetePrs.length;

  const gesamtZaehler = pfadklassenZaehlen(gesamtPfade);
  const pfadklassen = PFADKLASSEN.map((k) => ({
    klasse: k.id,
    nahAnAuslieferung: k.nahAnAuslieferung,
    dateien: gesamtZaehler[k.id],
  }));

  const betroffeneStartIds = startquellenFuerPfade(gesamtPfade);
  const startschreibvorgaenge = KONFIG_STANDARD.startschreibvorgaenge
    .filter((s) => betroffeneStartIds.includes(s.id))
    .map((s) => ({ id: s.id, was: s.was, quellen: [...s.quellen].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const deployVorlagenAlle = gesamtPfade.filter((p) => DEPLOY_VORLAGE_PFAD.test(p));
  const erstwechselOhneLabel = KONFIG_STANDARD.ohneRevisionslabel.some((e) => e.commit === basis);

  let g8Vorschau = null;
  let g9Vorschau = null;
  if (ssot) {
    try {
      const g8 = g8Blocker(ssot, erwartetePrs, null, KONFIG_STANDARD, kopfUnfertig.wert, kopfSchalter.wert);
      const g9 = g9Befunde(ssot, null, KONFIG_STANDARD);
      g8Vorschau = { ergebnis: g8.ergebnis, anzahl: g8.gruende.length, gruende: [...g8.gruende].sort() };
      g9Vorschau = { ergebnis: g9.ergebnis, anzahl: g9.gruende.length, gruende: [...g9.gruende].sort() };
    } catch (e) {
      fehler.push(`SSOT-Auswertung (G8/G9) fehlgeschlagen: ${String(e && e.message).slice(0, 120)}`);
    }
  }

  const schalter = schalterDelta(basisSchalter, kopfSchalter, basisUnfertig, kopfUnfertig);
  const ssotOhneZuordnung = prEintraege.filter((e) => e.ssotPakete.length === 0).map((e) => e.pr).sort((a, b) => a - b);

  if (fehler.length > 0) hinweise.push("Ergebnis unvollständig/nicht bewertbar (fail-closed, Exit 1).");

  const rohErgebnis = {
    werkzeug: "release-notes",
    version: VERSION,
    modus: "nur-lesend",
    releaseId,
    basisCommit: basis,
    kandidatCommit: kandidat,
    kandidatBaum: baum,
    basisListenstatus: listenInfo.status,
    status: fehler.length === 0 && vollstaendig ? "erzeugt" : "nicht-bewertbar",
    freigabeBereit: false,
    fehler: fehler.sort(),
    hinweise,
    vollstaendigkeit: {
      vollstaendig,
      commitsGesamt: commits ? commits.alle.length : 0,
      erwartetePrs: erwartetePrs.length,
      erfasstePrs: erfasstePrs.length,
      gruppiertePrs,
      fehlendePrs,
      doppeltePrs,
      commitsOhnePrAnzahl: commitsOhnePrAlle.length,
    },
    pfade: {
      geaenderteDateien: gesamtPfade.length,
      pfadklassen,
    },
    gruppen,
    prs: prEintraege.sort((a, b) => a.pr - b.pr),
    commitsOhnePr: commitsOhnePrAlle.slice(0, GRENZE.commitsOhnePr),
    commitsOhnePrGekuerzt: Math.max(0, commitsOhnePrAlle.length - GRENZE.commitsOhnePr),
    schalter,
    migrationen: {
      erstwechselOhneRevisionslabel: erstwechselOhneLabel,
      startblockBetroffen: betroffeneStartIds.includes("STARTBLOCK"),
      startschreibvorgaenge,
      deployVorlagenGeaendert: deployVorlagenAlle.slice(0, GRENZE.deployVorlagen),
      deployVorlagenGekuerzt: Math.max(0, deployVorlagenAlle.length - GRENZE.deployVorlagen),
    },
    bekannteGrenzen: {
      g8Vorschau,
      g9Vorschau,
      unfertigeFunktionenIds: schalter.unfertigAktiv.map((f) => f.id),
      prsOhneSsotZuordnung: ssotOhneZuordnung,
      commitsOhnePrAnzahl: commitsOhnePrAlle.length,
    },
  };

  const ergebnis = tiefSicher(rohErgebnis);
  return { ...ergebnis, markdown: releaseNotesMarkdown(ergebnis) };
}

/* -------------------------------------------------------------- Markdown */

const pfadKurz = (zaehler) => PFADKLASSEN.filter((k) => (zaehler[k.id] || 0) > 0).map((k) => `${k.id}:${zaehler[k.id]}`).join(", ") || "keine";

/** Formatiert das bereits bereinigte Release-Notes-Objekt deterministisch als Markdown. */
export function releaseNotesMarkdown(e) {
  const z = [
    `# Release-Notes ${e.releaseId}`,
    "",
    `- Status: \`${e.status}\` (\`freigabeBereit: false\`)`,
    `- Basis: \`${e.basisCommit}\` (Listenstatus: \`${e.basisListenstatus}\`)`,
    `- Kandidat: \`${e.kandidatCommit}\``,
    `- Baum: ${e.kandidatBaum ? `\`${e.kandidatBaum}\`` : "nicht ermittelbar"}`,
    `- Umfang: ${e.vollstaendigkeit.commitsGesamt} Commits, ${e.vollstaendigkeit.erwartetePrs} PRs, ${e.pfade.geaenderteDateien} geänderte Dateien`,
    `- Vollständigkeit: ${e.vollstaendigkeit.vollstaendig ? "vollständig" : "unvollständig"} (${e.vollstaendigkeit.erfasstePrs}/${e.vollstaendigkeit.erwartetePrs} PRs, fehlend: ${e.vollstaendigkeit.fehlendePrs.length})`,
    "",
  ];

  if (e.fehler.length > 0) {
    z.push("## Fehler (fail-closed)", "");
    for (const f of e.fehler) z.push(`- ${f}`);
    z.push("");
  }

  z.push("## Übersicht nach Pfadklassen", "", "| Pfadklasse | Nah an Auslieferung | Dateien |", "|---|---|---:|");
  for (const k of e.pfade.pfadklassen) {
    z.push(`| ${k.klasse} | ${k.nahAnAuslieferung ? "ja" : "nein"} | ${k.dateien} |`);
  }
  z.push("");

  z.push("## Änderungen nach Gruppen", "");
  const nichtLeer = e.gruppen.filter((g) => g.anzahl > 0);
  if (nichtLeer.length === 0) {
    z.push("Keine PRs im Bereich erkannt.", "");
  } else {
    for (const g of nichtLeer) {
      z.push(`### ${g.titel} (${g.anzahl})`, "");
      for (const p of g.prs) {
        const teile = [`${p.prText}: ${p.titel}`];
        teile.push(`[${pfadKurz(p.pfadklassen)}]`);
        if (p.ssotPakete.length > 0) teile.push(`(SSOT: ${p.ssotPakete.map((s) => s.id).join(", ")})`);
        if (p.migrationenBetroffen.length > 0) teile.push(`(Migration: ${p.migrationenBetroffen.join(", ")})`);
        if (p.schalterBetroffen.length > 0) teile.push(`(Schalter: ${p.schalterBetroffen.join(", ")})`);
        z.push(`- ${teile.join(" ")}`);
      }
      z.push("");
    }
  }

  if (e.commitsOhnePr.length > 0) {
    z.push(`## Commits ohne PR-Nummer (${e.vollstaendigkeit.commitsOhnePrAnzahl})`, "");
    for (const c of e.commitsOhnePr) z.push(`- \`${c.sha.slice(0, 12)}\`: ${c.betreff}`);
    if (e.commitsOhnePrGekuerzt > 0) z.push(`- … +${e.commitsOhnePrGekuerzt} weitere`);
    z.push("");
  }

  z.push("## Schalter", "");
  if (!e.schalter.vergleichMoeglich) {
    z.push("- Schalter-Delta nicht vergleichbar (RELEASE-SCHALTER.json fehlt in Basis oder Kandidat).");
  } else {
    z.push(`- Neu: ${e.schalter.neu.length > 0 ? e.schalter.neu.map((s) => `\`${s.name}\` (${s.klasse ?? "?"})`).join(", ") : "keine"}`);
    z.push(`- Entfernt: ${e.schalter.entfernt.length > 0 ? e.schalter.entfernt.map((s) => `\`${s.name}\``).join(", ") : "keine"}`);
    z.push(`- Klasse geändert: ${e.schalter.klasseGeaendert.length > 0 ? e.schalter.klasseGeaendert.map((s) => `\`${s.name}\` (${s.vorher ?? "?"} → ${s.nachher ?? "?"})`).join(", ") : "keine"}`);
  }
  if (e.schalter.kandidatUnfertigDateiGelesen) {
    z.push(`- Unfertige Funktionen im Kandidaten (${e.schalter.unfertigAktiv.length}): ${e.schalter.unfertigAktiv.map((f) => `\`${f.id}\``).join(", ") || "keine"}`);
  } else {
    z.push("- Unfertige Funktionen: RELEASE-UNFERTIG.json im Kandidaten nicht vorhanden.");
  }
  z.push("");

  z.push("## Migrationen & Startschreibvorgänge", "");
  if (e.migrationen.erstwechselOhneRevisionslabel) {
    z.push("- Erstwechsel-Hinweis: Die Basis steht in `KONFIG_STANDARD.ohneRevisionslabel` (nur R0, Migrationsnachweis erforderlich).");
  }
  z.push(`- STARTBLOCK (\`server.mjs\`): ${e.migrationen.startblockBetroffen ? "betroffen" : "nicht betroffen"}`);
  if (e.migrationen.startschreibvorgaenge.length === 0) {
    z.push("- Startschreibvorgänge W-1 bis W-9: keine betroffen");
  } else {
    for (const s of e.migrationen.startschreibvorgaenge) z.push(`- ${s.id}: ${s.was}`);
  }
  if (e.migrationen.deployVorlagenGeaendert.length > 0) {
    z.push(`- Geänderte Deploy-Vorlagen (${e.migrationen.deployVorlagenGeaendert.length + e.migrationen.deployVorlagenGekuerzt}): ${e.migrationen.deployVorlagenGeaendert.map((p) => `\`${p}\``).join(", ")}`);
    if (e.migrationen.deployVorlagenGekuerzt > 0) z.push(`  - … +${e.migrationen.deployVorlagenGekuerzt} weitere`);
  }
  z.push("");

  z.push("## Bekannte Grenzen", "");
  const g8 = e.bekannteGrenzen.g8Vorschau;
  const g9 = e.bekannteGrenzen.g9Vorschau;
  z.push(`- G8 (Vorschau ohne Betreiber-Annahmen): ${g8 ? `${g8.ergebnis} (${g8.anzahl})` : "nicht ermittelbar"}`);
  for (const g of g8 ? g8.gruende : []) z.push(`  - ${g}`);
  z.push(`- G9 (Vorschau ohne Betreiber-Annahmen): ${g9 ? `${g9.ergebnis} (${g9.anzahl})` : "nicht ermittelbar"}`);
  for (const g of g9 ? g9.gruende : []) z.push(`  - ${g}`);
  z.push(`- PRs ohne SSOT-Zuordnung: ${e.bekannteGrenzen.prsOhneSsotZuordnung.length > 0 ? e.bekannteGrenzen.prsOhneSsotZuordnung.map((n) => `#${n}`).join(", ") : "keine"}`);
  z.push(`- Commits ohne PR-Nummer: ${e.bekannteGrenzen.commitsOhnePrAnzahl}`);
  if (e.hinweise.length > 0) {
    z.push("", "## Hinweise", "");
    for (const h of e.hinweise) z.push(`- ${h}`);
  }
  z.push("");
  return z.join("\n");
}

/* -------------------------------------------------------------------- CLI */

export function argumenteLesen(argv) {
  const o = { format: "json" };
  const mitWert = new Set(["--kandidat", "--basis", "--release-id", "--format", "--pr-titel", "--wurzel"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (mitWert.has(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} braucht einen Wert`);
      o[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    } else {
      throw new Error(`unbekannte Option: ${a}`);
    }
  }
  return o;
}

const fehlerOut = (s) => console.error(reinText(s));

export function main(argv) {
  let o;
  try { o = argumenteLesen(argv); } catch (err) { fehlerOut(`Aufruf: ${err.message}`); return 2; }
  if (!o.kandidat || !o.basis || !o.releaseId || !RELEASE_ID.test(o.releaseId)) {
    fehlerOut("Aufruf: --kandidat <commit> --basis <commit> --release-id <id> [--format json|markdown] [--pr-titel <json-datei>] [--wurzel <repo>]");
    return 2;
  }
  if (o.format !== "json" && o.format !== "markdown") {
    fehlerOut("Aufruf: --format muss 'json' oder 'markdown' sein");
    return 2;
  }
  let prTitelKarte = null;
  if (o.prTitel) {
    try { prTitelKarte = prTitelAusDateiLesen(path.resolve(o.prTitel)); } catch (err) {
      fehlerOut(`Aufruf: --pr-titel ungültig: ${err.message}`);
      return 2;
    }
  }
  const wurzel = path.resolve(o.wurzel || path.join(HIER, ".."));
  let e;
  try {
    e = releaseNotesErzeugen({ wurzel, kandidat: o.kandidat, basis: o.basis, releaseId: o.releaseId, prTitelKarte });
  } catch (err) {
    fehlerOut(`Lesefehler: ${err && err.message}`);
    return 1;
  }
  if (e.aufrufFehler) { fehlerOut(`Aufruf: ${e.aufrufFehler}`); return 2; }
  if (o.format === "markdown") {
    process.stdout.write(e.markdown);
  } else {
    const { markdown, ...ohneMarkdown } = e;
    void markdown;
    console.log(JSON.stringify(ohneMarkdown, null, 2));
  }
  return e.status === "erzeugt" ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
