#!/usr/bin/env node
/* ==========================================================================
   RELEASE-STAND (RST-9) — Rein lesender Release-Stand-Bericht

   Erstellt den Release-Stand-Bericht (docs/acc45/RELEASE-PROZESS.md §9,
   SSOT RST-9) ausschließlich lesend aus Git, deploy/FREIGEGEBENE-IMAGES.md,
   docs/acc45/work-packages.json, RELEASE-SCHALTER.json, RELEASE-UNFERTIG.json
   und optionalen lokalen JSON-Dateien (--staging-stand, --letztes-deployment,
   --gates).

   Grenzen:
     - Schreibt nie: keine Datei, kein Zweig, kein Commit, kein Netzaufruf.
     - Keine Secrets im Output: sensible Schlüssel in JSON-Eingaben werden
       entfernt, Freitexte gegen Geheimnismuster maskiert und durch sicher()
       geführt; Umgebungswerte werden nie ausgegeben.
     - Deterministisch: ohne --jetzt keine Uhrzeit (erstelltAm/alterTage null);
       zwei Läufe liefern byte-gleiches JSON und Markdown.
     - Alle fünf Stufen (entwickelt, integriert, Staging, produktiv, fachlich
       freigegeben) bleiben strikt getrennt. Prognosen erfinden kein Datum.
       `freigabeBereit` ist immer false.

   Aufruf:
     node werkzeug/release-stand.mjs [--integration <ref>] [--kandidat <ref>]
         [--basis <ref>] [--release-id <id>] [--staging-stand <datei>]
         [--letztes-deployment <datei>] [--gates <datei>]
         [--jetzt <ISO-UTC>] [--format json|markdown] [--wurzel <repo>]
   Rückgabe:
     0 Bericht vollständig erstellt (kein Freigabeurteil)
     1 Pflichtquelle unlesbar oder fehlerhaft (fail-closed)
     2 Aufruffehler
   ========================================================================== */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ERLEDIGT_STATUS,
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
  pfadklassenZaehlen,
} from "./release-kandidat.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = 1;
const RELEASE_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)?$/;
const ZEITGRENZE_MS = 60_000;
const TAG_MS = 86_400_000;
const MAX_BLOCKADEN = 100;

/** Ausführung aller Fremdprozesse (im Test ersetzbar und protokollierbar). */
export const lauf = { exec: execFileSync };

const LESEN_GIT = new Set(["rev-parse", "log", "rev-list", "diff", "show", "merge-base", "for-each-ref", "ls-tree", "cat-file"]);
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
const istObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

/* ----------------------------------------------------- Secret-Bereinigung */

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
const GEHEIM_SCHLUESSEL = /(?:^|_)(?:secret|passwort|password|token|api_key|apikey|private_key|authorization|cookie|pfeffer|vapid_private|dsn|credential|credentials|bearer)(?:$|_)/;

function istGeheimSchluessel(key) {
  const norm = String(key).replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/-/g, "_").toLowerCase();
  return GEHEIM_SCHLUESSEL.test(norm);
}

/** Maskiert bekannte Geheimnismuster in Freitexten, ohne Hashes/Digests zu verändern. */
export function geheimnisMaskieren(text) {
  let out = String(text);
  for (const re of GEHEIM_MUSTER) out = out.replace(re, "[ENTFERNT]");
  out = out.replace(URL_MIT_ZUGANG, "$1[ENTFERNT]@");
  out = out.replace(GEHEIM_ZUWEISUNG, "$1[ENTFERNT]");
  return out;
}

const reinText = (s) => sicher(geheimnisMaskieren(s));

/** Entfernt geheime Objektwerte und maskiert alle Zeichenketten (auch Schlüssel). */
export function tiefBereinigen(x, tiefe = 0) {
  if (tiefe > 20) return "[GEKUERZT]";
  if (typeof x === "string") return reinText(x);
  if (Array.isArray(x)) return x.map((v) => tiefBereinigen(v, tiefe + 1));
  if (istObj(x)) {
    const out = {};
    for (const k of Object.keys(x).sort()) {
      const safeK = reinText(k);
      out[safeK] = istGeheimSchluessel(k) ? "[ENTFERNT]" : tiefBereinigen(x[k], tiefe + 1);
    }
    return out;
  }
  return x;
}

/* ----------------------------------------------------------- Hilfsfunktionen */

function datumMs(str) {
  if (typeof str !== "string" || !ISO_ZEIT.test(str.trim())) return null;
  const norm = str.trim().length === 10 ? `${str.trim()}T00:00:00Z` : str.trim();
  const ms = Date.parse(norm);
  return Number.isFinite(ms) ? ms : null;
}

function alterInTagen(jetztMs, quelleStr) {
  if (jetztMs == null || typeof quelleStr !== "string") return null;
  const qMs = Date.parse(quelleStr);
  if (!Number.isFinite(qMs)) return null;
  return Math.round(((jetztMs - qMs) / TAG_MS) * 10) / 10;
}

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

function dateiJsonLesen(pfad, bezeichnung) {
  let roh;
  try { roh = readFileSync(pfad, "utf8"); } catch (e) {
    return { ok: false, wert: null, fehler: `${bezeichnung} nicht lesbar: ${e.message}` };
  }
  try {
    const wert = JSON.parse(roh);
    if (!istObj(wert)) return { ok: false, wert: null, fehler: `${bezeichnung} muss ein JSON-Objekt sein` };
    return { ok: true, wert, fehler: null };
  } catch (e) {
    return { ok: false, wert: null, fehler: `${bezeichnung} kein gültiges JSON: ${e.message}` };
  }
}

function commitInfo(w, sha) {
  const roh = versuch(() => git(w, ["show", "-s", "--format=%T%x1f%cI%x1f%s", sha]).trim());
  if (!roh) return null;
  const [baum, commitDatum, ...rest] = roh.split("\x1f");
  return {
    baum: baum || null,
    commitDatum: commitDatum || null,
    betreff: rest.join("\x1f"),
  };
}

function startquellenFuerPfade(pfade) {
  const menge = new Set(pfade);
  const out = KONFIG_STANDARD.startschreibvorgaenge
    .filter((s) => s.quellen.some((q) => menge.has(q)))
    .map((s) => s.id);
  if (KONFIG_STANDARD.startblockQuellen.some((q) => menge.has(q))) out.push("STARTBLOCK");
  return out.sort();
}

function deltaBerechnen(w, basis, basisQuelle, ziel) {
  if (!basis) {
    return {
      status: "nicht-ermittelbar",
      basisCommit: null,
      basisQuelle: null,
      zielCommit: ziel,
      grund: "keine Basis ermittelt (kein aktiver Eintrag in FREIGEGEBENE-IMAGES.md und kein --basis übergeben)",
      commitsGesamt: null,
      prsGesamt: null,
      prs: [],
      commitsOhnePrGesamt: null,
      geaenderteDateien: null,
      pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: 0 })),
      startschreibvorgaengeBetroffen: [],
    };
  }
  if (basis === ziel) {
    return {
      status: "ermittelt",
      basisCommit: basis,
      basisQuelle,
      zielCommit: ziel,
      grund: null,
      commitsGesamt: 0,
      prsGesamt: 0,
      prs: [],
      commitsOhnePrGesamt: 0,
      geaenderteDateien: 0,
      pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: 0 })),
      startschreibvorgaengeBetroffen: [],
    };
  }
  const vorfahr = versuch(() => git(w, ["merge-base", "--is-ancestor", basis, ziel]) ?? "");
  if (vorfahr === null) {
    return {
      status: "nicht-ermittelbar",
      basisCommit: basis,
      basisQuelle,
      zielCommit: ziel,
      grund: "Basis ist kein Vorfahr des Integrations-Commits (oder fehlt lokal)",
      commitsGesamt: null,
      prsGesamt: null,
      prs: [],
      commitsOhnePrGesamt: null,
      geaenderteDateien: null,
      pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: 0 })),
      startschreibvorgaengeBetroffen: [],
    };
  }
  const logRoh = versuch(() => git(w, ["log", "-z", "--format=%H%x1f%P%x1f%s", `${basis}..${ziel}`]));
  const ersteRoh = versuch(() => git(w, ["rev-list", "--first-parent", `${basis}..${ziel}`]));
  const diffRoh = versuch(() => git(w, ["diff", "--name-only", "-z", "--no-renames", basis, ziel]));
  if (logRoh == null || ersteRoh == null || diffRoh == null) {
    return {
      status: "nicht-ermittelbar",
      basisCommit: basis,
      basisQuelle,
      zielCommit: ziel,
      grund: "Delta in Git nicht lesbar",
      commitsGesamt: null,
      prsGesamt: null,
      prs: [],
      commitsOhnePrGesamt: null,
      geaenderteDateien: null,
      pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: 0 })),
      startschreibvorgaengeBetroffen: [],
    };
  }
  const commits = logRoh.split("\0").filter(Boolean).map((rec) => {
    const [sha, eltern, betreff] = rec.split("\x1f");
    return { sha, eltern: (eltern || "").split(" ").filter(Boolean), betreff: betreff || "" };
  });
  const ersteSet = new Set(ersteRoh.split(/\r?\n/).filter(Boolean));
  const prs = prsAusCommits(commits);
  const ohnePr = commits.filter((c) => ersteSet.has(c.sha) && prsAusCommits([c]).length === 0).length;
  const pfade = [...new Set(diffRoh.split("\0").filter(Boolean))].sort();
  const zaehler = pfadklassenZaehlen(pfade);
  return {
    status: "ermittelt",
    basisCommit: basis,
    basisQuelle,
    zielCommit: ziel,
    grund: null,
    commitsGesamt: commits.length,
    prsGesamt: prs.length,
    prs,
    commitsOhnePrGesamt: ohnePr,
    geaenderteDateien: pfade.length,
    pfadklassen: PFADKLASSEN.map((k) => ({ klasse: k.id, nahAnAuslieferung: k.nahAnAuslieferung, dateien: zaehler[k.id] })),
    startschreibvorgaengeBetroffen: startquellenFuerPfade(pfade),
  };
}

function kandidatErmitteln(w, integrationsCommit, kandidatRef, releaseId, jetztMs) {
  const refsRoh = versuch(() => git(w, ["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads/release/rc-*"]));
  const gefundene = (refsRoh || "")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((z) => {
      const [zweig, sha] = z.split(" ");
      return { zweig, sha };
    })
    .sort((a, b) => a.zweig.localeCompare(b.zweig));
  const namen = gefundene.map((g) => g.zweig);

  let zielZweig = null;
  let zielSha = null;
  if (kandidatRef) {
    zielSha = revisionAufloesen(w, kandidatRef);
    if (!zielSha) {
      return {
        status: "fehler",
        releaseId: releaseId || null,
        zweig: kandidatRef,
        commit: null,
        kandidatenGefunden: namen,
        istVorfahrVonIntegration: null,
        abstandZuIntegration: null,
        alterTage: null,
        hinweis: `--kandidat '${kandidatRef}' ist kein gültiger Commit`,
      };
    }
    const passend = gefundene.find((g) => g.zweig === kandidatRef || g.sha === zielSha);
    zielZweig = passend ? passend.zweig : kandidatRef;
  } else if (gefundene.length === 0) {
    return {
      status: "kein-kandidat",
      releaseId: releaseId || null,
      zweig: null,
      commit: null,
      kandidatenGefunden: [],
      istVorfahrVonIntegration: null,
      abstandZuIntegration: null,
      alterTage: null,
      hinweis: "Kein lokaler Zweig release/rc-* vorhanden.",
    };
  } else if (gefundene.length > 1) {
    return {
      status: "mehrdeutig",
      releaseId: releaseId || null,
      zweig: null,
      commit: null,
      kandidatenGefunden: namen,
      istVorfahrVonIntegration: null,
      abstandZuIntegration: null,
      alterTage: null,
      hinweis: `Mehrere lokale Kandidaten vorhanden (${namen.join(", ")}); bitte mit --kandidat auswählen.`,
    };
  } else {
    zielZweig = gefundene[0].zweig;
    zielSha = gefundene[0].sha;
  }

  const abgeleiteteId = releaseId || (zielZweig && zielZweig.startsWith("release/rc-") ? zielZweig.slice("release/rc-".length) : null);
  const info = commitInfo(w, zielSha);
  const vorfahr = integrationsCommit ? versuch(() => git(w, ["merge-base", "--is-ancestor", zielSha, integrationsCommit]) ?? "") !== null : null;
  const hinter = integrationsCommit ? Number(versuch(() => git(w, ["rev-list", "--count", `${zielSha}..${integrationsCommit}`]).trim())) : null;
  const vor = integrationsCommit ? Number(versuch(() => git(w, ["rev-list", "--count", `${integrationsCommit}..${zielSha}`]).trim())) : null;
  return {
    status: "gefunden",
    releaseId: abgeleiteteId,
    zweig: zielZweig,
    commit: zielSha,
    commitDatum: info ? info.commitDatum : null,
    kandidatenGefunden: namen,
    istVorfahrVonIntegration: vorfahr,
    abstandZuIntegration: Number.isFinite(hinter) && Number.isFinite(vor)
      ? { commitsHinterIntegration: hinter, commitsVorIntegration: vor }
      : null,
    alterTage: info ? alterInTagen(jetztMs, info.commitDatum) : null,
    hinweis: null,
  };
}

function stufenAuswerten(ssot, delta, stagingStand, produktionsStand, freigabedateien) {
  const statusZaehlung = {};
  let implementiertTrue = 0;
  let integriertTrue = 0;
  let stagingGeprueftTrue = 0;
  let produktivTrue = 0;
  let fachlichFreigegebenTrue = 0;
  let erledigtStatus = 0;
  const pakete = ssot && Array.isArray(ssot.pakete) ? ssot.pakete : [];
  for (const p of pakete) {
    if (!istObj(p)) continue;
    const st = typeof p.status === "string" ? p.status : "UNBEKANNT";
    statusZaehlung[st] = (statusZaehlung[st] || 0) + 1;
    if (ERLEDIGT_STATUS.includes(st)) erledigtStatus++;
    if (istObj(p.stufen)) {
      if (p.stufen.implementiert?.wert === true) implementiertTrue++;
      if (p.stufen.integriert?.wert === true) integriertTrue++;
      if (p.stufen.stagingGeprueft?.wert === true) stagingGeprueftTrue++;
      if (p.stufen.produktiv?.wert === true) produktivTrue++;
      if (p.stufen.fachlichFreigegeben?.wert === true) fachlichFreigegebenTrue++;
    }
  }
  const sortStatus = Object.fromEntries(Object.keys(statusZaehlung).sort().map((k) => [k, statusZaehlung[k]]));
  return {
    hinweis: "Alle fünf Stufen sind strikt getrennt geführt; keine Stufe wird aus einer anderen abgeleitet.",
    entwickelt: {
      anzahlPakete: pakete.length,
      implementiertTrue,
      statusZaehlung: sortStatus,
      quelle: KONFIG_STANDARD.ssot,
    },
    integriert: {
      anzahlPakete: erledigtStatus,
      integriertTrue,
      commitsSeitBasis: delta.commitsGesamt,
      prsSeitBasis: delta.prsGesamt,
      quelle: `${KONFIG_STANDARD.ssot} + git`,
    },
    staging: {
      status: stagingStand.status === "bekannt"
        ? (typeof stagingStand.daten?.ergebnis === "string" ? stagingStand.daten.ergebnis : "belegt")
        : "nicht-belegt",
      anzahlPaketeStagingGeprueft: stagingGeprueftTrue,
      digest: typeof stagingStand.daten?.digest === "string" ? stagingStand.daten.digest : null,
      quelle: stagingStand.quelle || `${KONFIG_STANDARD.ssot} (kein Staging-Nachweis übergeben)`,
    },
    produktiv: {
      status: produktionsStand.status,
      anzahlPaketeProduktiv: produktivTrue,
      aktivDigest: produktionsStand.aktiv ? produktionsStand.aktiv.digest : null,
      aktivCommit: produktionsStand.aktiv ? produktionsStand.aktiv.commit : null,
      quelle: KONFIG_STANDARD.freigabeListe,
    },
    fachlichFreigegeben: {
      status: freigabedateien.length > 0 ? "freigabedateien-vorhanden" : "keine-freigabedatei",
      anzahlPaketeFachlichFreigegeben: fachlichFreigegebenTrue,
      freigabedateien,
      quelle: `${KONFIG_STANDARD.ssot} + docs/acc45/releases/`,
    },
  };
}

function externeFreigabedateien(w, commit) {
  const roh = versuch(() => git(w, ["ls-tree", "--name-only", commit, "docs/acc45/releases/"]));
  if (!roh) return [];
  return roh.split(/\r?\n/).filter((f) => f.endsWith(".freigabe.json")).sort();
}

/* ------------------------------------------------------------- Gesamtlauf */

/** Gesamtlauf (rein lesend). Liefert strukturiertes Berichtsobjekt samt Markdown. */
export function releaseStandErzeugen({
  wurzel,
  integrationRef = "HEAD",
  kandidatRef = null,
  basisRef = null,
  releaseId = null,
  stagingStandDatei = null,
  letztesDeploymentDatei = null,
  gatesDatei = null,
  jetzt = null,
}) {
  let jetztMs = null;
  if (jetzt != null) {
    jetztMs = datumMs(jetzt);
    if (jetztMs == null) return { aufrufFehler: "--jetzt muss ISO-8601 UTC (JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM:SSZ) sein" };
  }

  const fehler = [];
  const warnungen = [];

  const intCommit = revisionAufloesen(wurzel, integrationRef);
  if (!intCommit) {
    return { aufrufFehler: `--integration '${integrationRef}' ist kein gültiger Commit` };
  }
  const intInfo = commitInfo(wurzel, intCommit);
  const intZweig = integrationRef === "HEAD"
    ? (versuch(() => git(wurzel, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()) || "detached")
    : integrationRef;

  const shallow = versuch(() => git(wurzel, ["rev-parse", "--is-shallow-repository"]).trim());
  if (shallow !== "false") fehler.push("Flacher oder unlesbarer Klon: Historie unvollständig (voller Klon nötig)");

  // Produktionsstand aus deploy/FREIGEGEBENE-IMAGES.md
  const listeText = lesenAus(wurzel, intCommit, KONFIG_STANDARD.freigabeListe);
  const liste = freigabelisteLesen(listeText);
  if (liste.fehler.length > 0) fehler.push(...liste.fehler.map((f) => `Freigabeliste: ${f}`));
  const aktiv = liste.zeilen.find((z) => z.status === "aktiv") || null;
  const vorherig = liste.zeilen.find((z) => z.status === "vorherig") || null;
  const gesperrtAnzahl = liste.zeilen.filter((z) => z.status === "gesperrt").length;
  const produktionsStand = {
    status: liste.fehler.length > 0 ? "fehler" : (aktiv ? "aktiv" : "kein-aktiver-eintrag"),
    quelle: KONFIG_STANDARD.freigabeListe,
    aktiv,
    vorherig,
    gesperrtAnzahl,
    fehler: liste.fehler,
    erstwechselOhneRevisionslabel: Boolean(aktiv && KONFIG_STANDARD.ohneRevisionslabel.some((e) => e.commit === aktiv.commit)),
  };

  // SSOT + Schalterlisten
  const ssotInfo = jsonAus(wurzel, intCommit, KONFIG_STANDARD.ssot);
  if (ssotInfo.fehler) fehler.push(ssotInfo.fehler);
  const ssot = istObj(ssotInfo.wert) && Array.isArray(ssotInfo.wert.pakete) ? ssotInfo.wert : null;
  if (!ssot && !ssotInfo.fehler) fehler.push(`${KONFIG_STANDARD.ssot} fehlt oder ist ungültig`);

  const unfertigInfo = jsonAus(wurzel, intCommit, KONFIG_STANDARD.unfertigDatei);
  const schalterInfo = jsonAus(wurzel, intCommit, KONFIG_STANDARD.schalterDatei);
  if (unfertigInfo.fehler) warnungen.push(unfertigInfo.fehler);
  if (schalterInfo.fehler) warnungen.push(schalterInfo.fehler);

  // Kandidat
  const kandidat = kandidatErmitteln(wurzel, intCommit, kandidatRef, releaseId, jetztMs);
  if (kandidat.status === "fehler") fehler.push(kandidat.hinweis);

  // Optionale lokale Eingabedateien (fail-closed bei Angabe ungültiger Dateien)
  let stagingStand = { status: "nicht-vorhanden", quelle: null, daten: null, alterTage: null, hinweis: "Keine Staging-Stand-Datei übergeben (kein Netzaufruf)." };
  if (stagingStandDatei) {
    const r = dateiJsonLesen(stagingStandDatei, "--staging-stand");
    if (!r.ok) fehler.push(r.fehler);
    else {
      const bereinigt = tiefBereinigen(r.wert);
      const zeitFeld = bereinigt.zeitpunkt || bereinigt.datum || null;
      stagingStand = {
        status: "bekannt",
        quelle: path.basename(stagingStandDatei),
        daten: bereinigt,
        alterTage: alterInTagen(jetztMs, zeitFeld),
        hinweis: null,
      };
    }
  }

  let ergebnisLetztesDeployment = {
    status: "unbekannt",
    quelle: null,
    ergebnis: null,
    daten: null,
    hinweis: "Keine Deployment-Ergebnisdatei übergeben (Ergebnis wird nicht geraten).",
  };
  if (letztesDeploymentDatei) {
    const r = dateiJsonLesen(letztesDeploymentDatei, "--letztes-deployment");
    if (!r.ok) fehler.push(r.fehler);
    else {
      const bereinigt = tiefBereinigen(r.wert);
      ergebnisLetztesDeployment = {
        status: "bekannt",
        quelle: path.basename(letztesDeploymentDatei),
        ergebnis: typeof bereinigt.ergebnis === "string" ? bereinigt.ergebnis : null,
        daten: bereinigt,
        hinweis: null,
      };
    }
  }

  let externeGates = null;
  if (gatesDatei) {
    const r = dateiJsonLesen(gatesDatei, "--gates");
    if (!r.ok) fehler.push(r.fehler);
    else externeGates = tiefBereinigen(r.wert);
  }

  // Basis für Delta bestimmen
  let basisCommit = null;
  let basisQuelle = null;
  if (basisRef) {
    basisCommit = revisionAufloesen(wurzel, basisRef);
    if (!basisCommit) fehler.push(`--basis '${basisRef}' ist kein gültiger Commit`);
    else basisQuelle = "argument";
  } else if (aktiv) {
    basisCommit = aktiv.commit;
    basisQuelle = "freigabeliste";
  }

  const delta = deltaBerechnen(wurzel, basisCommit, basisQuelle, intCommit);

  // G8/G9 Vorschau (ohne Betreiber-Annahmen)
  let g8Vorschau = null;
  let g9Vorschau = null;
  if (ssot) {
    try {
      const g8 = g8Blocker(ssot, delta.prs, null, KONFIG_STANDARD, unfertigInfo.wert, schalterInfo.wert);
      const g9 = g9Befunde(ssot, null, KONFIG_STANDARD);
      g8Vorschau = { ergebnis: g8.ergebnis, anzahl: g8.gruende.length, gruende: [...g8.gruende].sort() };
      g9Vorschau = { ergebnis: g9.ergebnis, anzahl: g9.gruende.length, gruende: [...g9.gruende].sort() };
    } catch (e) {
      fehler.push(`SSOT-Auswertung (G8/G9) fehlgeschlagen: ${String(e && e.message).slice(0, 120)}`);
    }
  }

  // Blockaden und Betreiberhandlungen streng aus den Fakten ableiten
  const releaseBlockaden = [];
  if (produktionsStand.status === "kein-aktiver-eintrag") {
    releaseBlockaden.push({ quelle: KONFIG_STANDARD.freigabeListe, id: "FREIGABELISTE-OHNE-AKTIV", schwere: "mittel", grund: "Kein Eintrag mit Status 'aktiv' in der Freigabeliste." });
  }
  for (const f of liste.fehler) {
    releaseBlockaden.push({ quelle: KONFIG_STANDARD.freigabeListe, id: "FREIGABELISTE-UNGUELTIG", schwere: "hoch", grund: f });
  }
  if (g8Vorschau && g8Vorschau.ergebnis !== "GO") {
    for (const g of g8Vorschau.gruende.slice(0, MAX_BLOCKADEN)) {
      releaseBlockaden.push({ quelle: "G8-Vorschau", id: "G8-BLOCKER", schwere: "hoch", grund: g });
    }
  }
  if (g9Vorschau && g9Vorschau.ergebnis !== "GO") {
    for (const g of g9Vorschau.gruende.slice(0, MAX_BLOCKADEN)) {
      releaseBlockaden.push({ quelle: "G9-Vorschau", id: "G9-BEFUND", schwere: "hoch", grund: g });
    }
  }
  if (delta.status === "nicht-ermittelbar") {
    releaseBlockaden.push({ quelle: "git-delta", id: "DELTA-UNBEKANNT", schwere: "mittel", grund: delta.grund });
  }
  if (kandidat.status === "mehrdeutig") {
    releaseBlockaden.push({ quelle: "git-refs", id: "KANDIDAT-MEHRDEUTIG", schwere: "mittel", grund: kandidat.hinweis });
  }
  if (externeGates && Array.isArray(externeGates.gates)) {
    for (const g of externeGates.gates) {
      if (istObj(g) && g.ergebnis === "NO-GO") {
        releaseBlockaden.push({ quelle: path.basename(gatesDatei), id: String(g.id || "GATE"), schwere: "hoch", grund: Array.isArray(g.gruende) && g.gruende.length ? String(g.gruende[0]) : "NO-GO laut Gate-Datei" });
      }
    }
  }

  const betreiberhandlungen = [];
  if (produktionsStand.status !== "aktiv") {
    betreiberhandlungen.push({ aktion: "Laufenden Produktionsstand in deploy/FREIGEGEBENE-IMAGES.md als 'aktiv' eintragen oder --basis übergeben.", rolle: "Betreiber", grund: produktionsStand.status, quelle: KONFIG_STANDARD.freigabeListe });
  }
  if (kandidat.status === "kein-kandidat") {
    betreiberhandlungen.push({ aktion: "Bei Bedarf Release-Kandidaten (release/rc-<id>) schneiden (Trockenlauf mit werkzeug/release-kandidat.mjs).", rolle: "Koordination / Betreiber", grund: "kein lokaler rc-Zweig", quelle: "git-refs" });
  }
  if (stagingStand.status !== "bekannt") {
    betreiberhandlungen.push({ aktion: "Staging-Stand und Nachweise bereitstellen (online oder via --staging-stand).", rolle: "Betreiber / CI", grund: "kein Staging-Stand übergeben", quelle: "stagingStand" });
  }
  if (g8Vorschau && g8Vorschau.anzahl > 0) {
    betreiberhandlungen.push({ aktion: `${g8Vorschau.anzahl} offene G8-Vorschau-Blocker prüfen (abschließen oder einzeln mit Grund in Freigabedatei annehmen).`, rolle: "Betreiber", grund: "G8 NO-GO (Vorschau)", quelle: KONFIG_STANDARD.ssot });
  }
  if (g9Vorschau && g9Vorschau.anzahl > 0) {
    betreiberhandlungen.push({ aktion: `${g9Vorschau.anzahl} offene G9-Vorschau-Befunde prüfen (abschließen oder einzeln mit Grund in Freigabedatei annehmen).`, rolle: "Betreiber", grund: "G9 NO-GO (Vorschau)", quelle: KONFIG_STANDARD.ssot });
  }
  if (ergebnisLetztesDeployment.status === "unbekannt") {
    betreiberhandlungen.push({ aktion: "Ergebnis des letzten Deployments dokumentieren bzw. via --letztes-deployment übergeben.", rolle: "Betreiber", grund: "nicht übergeben", quelle: "ergebnisLetztesDeployment" });
  }
  if (delta.status === "ermittelt" && (delta.commitsGesamt || 0) > 0) {
    betreiberhandlungen.push({ aktion: "Vollständige Endprüfung (werkzeug/release-pruefung.mjs) und Freigabedatei erstellen.", rolle: "Betreiber / Prüfer", grund: "Gates G1–G7 und G10 offline nicht freigegeben", quelle: "RELEASE-PROZESS.md" });
  }

  // Nächstes freigabefähiges Inkrement (nie „GO“!)
  let inkrement;
  if (delta.status !== "ermittelt" || !g8Vorschau || !g9Vorschau) {
    inkrement = {
      status: "nicht-ermittelbar",
      freigabeUrteil: false,
      kandidatEmpfohlen: null,
      prsAnzahl: null,
      zusammenfassung: "Nächstes freigabefähiges Inkrement offline nicht ermittelbar.",
      gruende: [delta.grund || "SSOT/G8/G9 nicht auswertbar"],
    };
  } else if (delta.commitsGesamt === 0) {
    inkrement = {
      status: "kein-delta",
      freigabeUrteil: false,
      kandidatEmpfohlen: false,
      prsAnzahl: 0,
      zusammenfassung: "Kein Delta zwischen Basis und Integrations-Commit (kein Schnitt nötig).",
      gruende: [],
    };
  } else if (g8Vorschau.anzahl > 0 || g9Vorschau.anzahl > 0) {
    inkrement = {
      status: "delta-mit-blockern",
      freigabeUrteil: false,
      kandidatEmpfohlen: false,
      prsAnzahl: delta.prsGesamt,
      zusammenfassung: `Delta umfasst ${delta.commitsGesamt} Commits (${delta.prsGesamt} PRs), aber G8/G9-Vorschau meldet Blocker.`,
      gruende: [`G8: ${g8Vorschau.anzahl}`, `G9: ${g9Vorschau.anzahl}`],
    };
  } else {
    inkrement = {
      status: "delta-ohne-g8-g9-blocker",
      freigabeUrteil: false,
      kandidatEmpfohlen: true,
      prsAnzahl: delta.prsGesamt,
      zusammenfassung: `Delta umfasst ${delta.commitsGesamt} Commits (${delta.prsGesamt} PRs) ohne G8/G9-Vorschau-Blocker; Gates G1–G7 und G10 sowie Betreiberfreigabe bleiben offen.`,
      gruende: [],
    };
  }

  // Prognose nächster Release (ohne erfundene Datumsangaben!)
  const kritischeBlockaden = releaseBlockaden.filter((b) => b.schwere === "hoch").length;
  let prognose;
  if (delta.status !== "ermittelt" || !g8Vorschau || !g9Vorschau) {
    prognose = {
      status: "nicht-prognostizierbar",
      geschaetztesDatum: null,
      begruendung: "Ohne ermittelbare Basis/Delta und gültige SSOT ist keine seriöse Prognose möglich.",
      offeneBlockadenAnzahl: releaseBlockaden.length,
    };
  } else if (kritischeBlockaden > 0) {
    prognose = {
      status: "blockiert",
      geschaetztesDatum: null,
      begruendung: `${kritischeBlockaden} hoch gewichtete Blockade(n) offen; kein Release-Datum ohne Behebung oder Betreiberentscheidung.`,
      offeneBlockadenAnzahl: releaseBlockaden.length,
    };
  } else {
    prognose = {
      status: "vorpruefung-moeglich",
      geschaetztesDatum: null,
      begruendung: "Keine hoch gewichteten Offline-Blockaden; Termin hängt von CI, Staging-Nachweis, Bildbau und Betreiberfreigabe ab.",
      offeneBlockadenAnzahl: releaseBlockaden.length,
    };
  }

  const freigabedateien = externeFreigabedateien(wurzel, intCommit);
  const stufen = stufenAuswerten(ssot, delta, stagingStand, produktionsStand, freigabedateien);

  const rohErgebnis = {
    werkzeug: "release-stand",
    version: VERSION,
    modus: "nur-lesend",
    status: fehler.length === 0 ? "erstellt" : "nicht-bewertbar",
    freigabeBereit: false,
    erstelltAm: jetztMs != null ? jetzt : null,
    nichtBewertbarGruende: fehler.sort(),
    warnungen,
    integrationsCommit: {
      ref: integrationRef,
      commit: intCommit,
      zweig: intZweig,
      baum: intInfo ? intInfo.baum : null,
      commitDatum: intInfo ? intInfo.commitDatum : null,
      betreff: intInfo ? intInfo.betreff : null,
    },
    kandidat,
    stagingStand,
    produktionsStand,
    seitLetztemReleaseIntegrierteAenderungen: delta,
    naechstesFreigabefaehigesInkrement: inkrement,
    releaseBlockaden,
    betreiberhandlungen,
    prognoseNaechsterRelease: prognose,
    ergebnisLetztesDeployment,
    stufen,
    gatesZusammenfassung: {
      quelle: gatesDatei ? path.basename(gatesDatei) : null,
      g8Vorschau,
      g9Vorschau,
      externeGates,
    },
  };

  const ergebnis = tiefBereinigen(rohErgebnis);
  return { ...ergebnis, markdown: releaseStandMarkdown(ergebnis) };
}

/* -------------------------------------------------------------- Markdown */

/** Formatiert das bereinigte Release-Stand-Objekt deterministisch als Markdown. */
export function releaseStandMarkdown(e) {
  const z = [
    "# Release-Stand-Bericht",
    "",
    `- Status: \`${e.status}\` (\`freigabeBereit: false\`, Modus: \`nur-lesend\`)`,
    `- Bezugszeit: ${e.erstelltAm ? `\`${e.erstelltAm}\`` : "nicht gesetzt (deterministisch)"}`,
    "",
  ];
  if (e.nichtBewertbarGruende.length > 0) {
    z.push("## Fehler (fail-closed)", "");
    for (const g of e.nichtBewertbarGruende) z.push(`- ${g}`);
    z.push("");
  }
  z.push("## Kernstand", "", "| Feld | Wert |", "|---|---|");
  z.push(`| Integrations-Commit | \`${e.integrationsCommit.commit}\` (\`${e.integrationsCommit.zweig}\`) |`);
  z.push(`| Kandidat | ${e.kandidat.commit ? `\`${e.kandidat.zweig}\` @ \`${e.kandidat.commit}\`` : e.kandidat.status} |`);
  z.push(`| Staging-Stand | ${e.stagingStand.status}${e.stagingStand.quelle ? ` (${e.stagingStand.quelle})` : ""} |`);
  z.push(`| Produktionsstand | ${e.produktionsStand.aktiv ? `\`${e.produktionsStand.aktiv.commit}\` (\`${e.produktionsStand.aktiv.digest}\`)` : e.produktionsStand.status} |`);
  z.push(`| Ergebnis letztes Deployment | ${e.ergebnisLetztesDeployment.ergebnis ?? e.ergebnisLetztesDeployment.status} |`);
  z.push(`| Prognose nächster Release | \`${e.prognoseNaechsterRelease.status}\` (Datum: nicht geschätzt) |`);
  z.push("");

  z.push("## Getrennte Stufen", "", "| Stufe | Status / Kennzahl | Quelle |", "|---|---|---|");
  z.push(`| Entwickelt | ${e.stufen.entwickelt.implementiertTrue} mit \`implementiert: true\` (${e.stufen.entwickelt.anzahlPakete} Pakete in SSOT) | ${e.stufen.entwickelt.quelle} |`);
  z.push(`| Integriert | ${e.stufen.integriert.integriertTrue} mit \`integriert: true\` (${e.stufen.integriert.anzahlPakete} erledigt; Delta: ${e.stufen.integriert.commitsSeitBasis ?? "?"} Commits / ${e.stufen.integriert.prsSeitBasis ?? "?"} PRs) | ${e.stufen.integriert.quelle} |`);
  z.push(`| Auf Staging | \`${e.stufen.staging.status}\` (${e.stufen.staging.anzahlPaketeStagingGeprueft} mit \`stagingGeprueft: true\`) | ${e.stufen.staging.quelle} |`);
  z.push(`| Produktiv | \`${e.stufen.produktiv.status}\` (${e.stufen.produktiv.anzahlPaketeProduktiv} mit \`produktiv: true\`) | ${e.stufen.produktiv.quelle} |`);
  z.push(`| Fachlich freigegeben | \`${e.stufen.fachlichFreigegeben.status}\` (${e.stufen.fachlichFreigegeben.anzahlPaketeFachlichFreigegeben} mit \`fachlichFreigegeben: true\`, ${e.stufen.fachlichFreigegeben.freigabedateien.length} Freigabedatei(en)) | ${e.stufen.fachlichFreigegeben.quelle} |`);
  z.push("");

  const d = e.seitLetztemReleaseIntegrierteAenderungen;
  z.push("## Seit letztem Release integrierte Änderungen", "");
  if (d.status !== "ermittelt") {
    z.push(`- Nicht ermittelbar: ${d.grund}`, "");
  } else {
    z.push(`- Bereich: \`${d.basisCommit}\` (${d.basisQuelle}) → \`${d.zielCommit}\``);
    z.push(`- Commits: ${d.commitsGesamt}, PRs: ${d.prsGesamt}, Commits ohne PR: ${d.commitsOhnePrGesamt}, geänderte Dateien: ${d.geaenderteDateien}`);
    z.push(`- Startschreibvorgänge betroffen: ${d.startschreibvorgaengeBetroffen.join(", ") || "keine"}`, "");
  }

  z.push("## Nächstes freigabefähiges Inkrement", "", `- Status: \`${e.naechstesFreigabefaehigesInkrement.status}\` (\`freigabeUrteil: false\`)`, `- ${e.naechstesFreigabefaehigesInkrement.zusammenfassung}`, "");

  z.push(`## Release-Blockaden (${e.releaseBlockaden.length})`, "");
  if (e.releaseBlockaden.length === 0) z.push("- keine Offline-Blockaden erkannt");
  else for (const b of e.releaseBlockaden) z.push(`- [${b.schwere}] \`${b.id}\` (${b.quelle}): ${b.grund}`);
  z.push("");

  z.push(`## Betreiberhandlungen (${e.betreiberhandlungen.length})`, "");
  if (e.betreiberhandlungen.length === 0) z.push("- keine offenen Standardhandlungen");
  else for (const h of e.betreiberhandlungen) z.push(`- **${h.rolle}**: ${h.aktion} (Grund: ${h.grund})`);
  z.push("");

  z.push("## Prognose nächster Release", "", `- ${e.prognoseNaechsterRelease.begruendung}`, "");
  return z.join("\n");
}

/* -------------------------------------------------------------------- CLI */

export function argumenteLesen(argv) {
  const o = { format: "json" };
  const mitWert = new Set([
    "--integration",
    "--kandidat",
    "--basis",
    "--release-id",
    "--staging-stand",
    "--letztes-deployment",
    "--gates",
    "--jetzt",
    "--format",
    "--wurzel",
  ]);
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
  if (o.format !== "json" && o.format !== "markdown") {
    fehlerOut("Aufruf: --format muss 'json' oder 'markdown' sein");
    return 2;
  }
  if (o.releaseId && !RELEASE_ID.test(o.releaseId)) {
    fehlerOut("Aufruf: --release-id entspricht nicht dem Muster [a-z0-9][a-z0-9._-]{2,63}");
    return 2;
  }
  if (o.jetzt && datumMs(o.jetzt) == null) {
    fehlerOut("Aufruf: --jetzt muss ISO-8601 UTC (JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM:SSZ) sein");
    return 2;
  }
  const wurzel = path.resolve(o.wurzel || path.join(HIER, ".."));
  let e;
  try {
    e = releaseStandErzeugen({
      wurzel,
      integrationRef: o.integration || "HEAD",
      kandidatRef: o.kandidat || null,
      basisRef: o.basis || null,
      releaseId: o.releaseId || null,
      stagingStandDatei: o.stagingStand ? path.resolve(o.stagingStand) : null,
      letztesDeploymentDatei: o.letztesDeployment ? path.resolve(o.letztesDeployment) : null,
      gatesDatei: o.gates ? path.resolve(o.gates) : null,
      jetzt: o.jetzt || null,
    });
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
  return e.status === "erstellt" ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
