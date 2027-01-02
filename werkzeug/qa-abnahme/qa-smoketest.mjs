#!/usr/bin/env node
/* ==========================================================================
   W69 QA-SMOKETEST — Wiederverwendbares Smoke-Prüfskript für isolierte
   QA-Instanzen (lokal oder HTTPS).

   Aufruf:
     node werkzeug/qa-abnahme/qa-smoketest.mjs --basis <url> --konfig <json> [--ohne-qa-modus] [--stichtag JJJJ-MM-TT]

   Alternativ über Umgebungsvariablen:
     QA_BASIS, QA_SMOKETEST_KONFIG, QA_CODE_BASIS, QA_CODE_ENTERPRISE,
     QA_CODE_BETREIBER, QA_FREMDRAUM, QA_FREMDMANDANT, QA_OHNE_QA_MODUS=true

   Ausgabe: Maschinenlesbares JSON auf stdout (niemals Zugangscodes, Passwörter
   oder Bearer-Tokens). Exit 0 = alle Prüfungen OK, Exit 1 = mindestens ein Befund.
   ========================================================================== */

import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const MAX_ENTERPRISE_MS = 6000;
const GEHEIMNIS_MUSTER = [
  /BEGIN [A-Z ]*PRIVATE KEY/i,
  /"(?:pfeffer|passwort|password|smtpPass|apiKey|secret|zugangscode|token)"\s*:\s*"[^"]{4,}"/i,
  /sk-[A-Za-z0-9_-]{16,}/,
  /ghp_[A-Za-z0-9]{16,}/,
];
const ALLE_MODULE_ERWARTET = 12;
const HILFETEXT = [
  "Nutzung: node werkzeug/qa-abnahme/qa-smoketest.mjs --basis <url> --konfig <json> [--ohne-qa-modus] [--stichtag JJJJ-MM-TT]",
  "Umgebung: QA_BASIS, QA_SMOKETEST_KONFIG, QA_CODE_BASIS, QA_CODE_ENTERPRISE, QA_CODE_BETREIBER, QA_FREMDRAUM, QA_FREMDMANDANT, QA_OHNE_QA_MODUS",
  "Exit-Codes: 0 = alles OK, 1 = Befund oder Konfigurationsfehler.",
].join("\n");

const HEUTE_STANDARD = () => new Date().toISOString().slice(0, 10); // zeit-ok: CLI-Default für --stichtag

/** @param {string[]} argv */
export function argumenteParsen(argv) {
  let basis;
  let konfig;
  let stichtag;
  let ohneQaModus = false;
  let hilfe = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--hilfe" || a === "-h") hilfe = true;
    else if (a === "--ohne-qa-modus") ohneQaModus = true;
    else if (a === "--basis") {
      const w = argv[++i];
      if (!w || w.startsWith("--")) return { ok: false, fehler: "--basis benötigt eine URL." };
      basis = w;
    } else if (a === "--konfig") {
      const w = argv[++i];
      if (!w || w.startsWith("--")) return { ok: false, fehler: "--konfig benötigt einen Dateipfad." };
      konfig = w;
    } else if (a === "--stichtag") {
      const w = argv[++i];
      if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(w)) return { ok: false, fehler: "--stichtag benötigt JJJJ-MM-TT." };
      stichtag = w;
    } else {
      return { ok: false, fehler: `Unbekannte Option: ${a}` };
    }
  }
  return { ok: true, basis, konfig, stichtag, ohneQaModus, hilfe };
}

/** @param {string} urlText */
function basisNormalisieren(urlText) {
  if (typeof urlText !== "string" || !urlText.trim()) return null;
  try {
    const u = new URL(urlText.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Entfernt versehentliche Geheimniswerte aus einem Fehler-/Detailtext.
 * @param {string} text
 * @param {string[]} geheimnisse
 */
function bereinigen(text, geheimnisse) {
  let out = String(text ?? "");
  for (const g of geheimnisse) {
    if (typeof g === "string" && g.length >= 4) out = out.split(g).join("[ENTFERNT]");
  }
  return out;
}

/**
 * Lädt Konfiguration aus Datei + CLI/Env (ohne Geheimnisse zurückzugeben im Ergebnis).
 */
export function konfigAufloesen(args, env = process.env) {
  const konfigPfad = args.konfig || env.QA_SMOKETEST_KONFIG || "";
  let datei = {};
  if (konfigPfad) {
    try {
      datei = JSON.parse(readFileSync(path.resolve(konfigPfad), "utf8"));
    } catch (e) {
      return { ok: false, fehler: `Konfigurationsdatei nicht lesbar: ${/** @type {Error} */ (e).message}` };
    }
    if (!datei || typeof datei !== "object" || Array.isArray(datei)) {
      return { ok: false, fehler: "Konfigurationsdatei muss ein JSON-Objekt sein." };
    }
  }
  const basisRoh = args.basis || env.QA_BASIS || datei.basis || "";
  const basis = basisNormalisieren(basisRoh);
  if (!basis) return { ok: false, fehler: "Gültige Basis-URL (--basis oder QA_BASIS) fehlt." };

  const codesDatei = datei.codes && typeof datei.codes === "object" ? datei.codes : {};
  const codes = {
    basisLeitung: env.QA_CODE_BASIS || codesDatei.basisLeitung || "",
    enterpriseLeitung: env.QA_CODE_ENTERPRISE || codesDatei.enterpriseLeitung || "",
    betreiber: env.QA_CODE_BETREIBER || codesDatei.betreiber || "",
  };
  if (!codes.basisLeitung || !codes.enterpriseLeitung || !codes.betreiber) {
    return { ok: false, fehler: "Zugangscodes für basisLeitung, enterpriseLeitung und betreiber werden benötigt." };
  }
  const ohneQaModus = args.ohneQaModus === true || env.QA_OHNE_QA_MODUS === "true";
  const stichtag = args.stichtag || datei.stichtag || HEUTE_STANDARD();
  const fremdraum = env.QA_FREMDRAUM || datei.fremdraum || "qa-fremdraum-nicht-vorhanden";
  const fremdMandant = env.QA_FREMDMANDANT || datei.fremdMandant || "fremd-mandant-001";
  const erwarteteBetriebe = Number.isInteger(datei.erwarteteBetriebe) ? datei.erwarteteBetriebe : 2;
  const maxEnterpriseMs = typeof datei.maxEnterpriseMs === "number" && datei.maxEnterpriseMs > 0
    ? datei.maxEnterpriseMs
    : MAX_ENTERPRISE_MS;
  return {
    ok: true,
    basis,
    codes,
    ohneQaModus,
    stichtag,
    fremdraum,
    fremdMandant,
    erwarteteBetriebe,
    maxEnterpriseMs,
  };
}

/** @param {any} m */
function aktiveModuleZaehlen(m) {
  if (!m || typeof m !== "object") return 0;
  if (Array.isArray(m.module)) return m.module.length;
  if (m.module && typeof m.module === "object") {
    return Object.values(m.module).filter((v) => v === true || (v && v.aktiv === true)).length;
  }
  if (m.freigaben && typeof m.freigaben === "object") {
    return Object.values(m.freigaben).filter((v) => v === true || (v && v.aktiv === true)).length;
  }
  return 0;
}

/**
 * Führt den vollständigen Smoke-Test gegen `konfig.basis` aus.
 * @param {ReturnType<typeof konfigAufloesen> & { ok: true }} konfig
 * @param {{ fetchFn?: typeof fetch }} [io]
 */
export async function smoketestAusfuehren(konfig, { fetchFn = globalThis.fetch } = {}) {
  const { basis, codes, ohneQaModus, stichtag, fremdraum, fremdMandant, erwarteteBetriebe, maxEnterpriseMs } = konfig;
  const geheimnisse = [codes.basisLeitung, codes.enterpriseLeitung, codes.betreiber];
  const istHttps = basis.startsWith("https://");
  /** @type {Array<{ id: string, ok: boolean, detail: string, dauerMs?: number }>} */
  const pruefungen = [];
  const merken = (id, ok, detail, dauerMs) => {
    pruefungen.push({
      id,
      ok: Boolean(ok),
      detail: bereinigen(detail, geheimnisse),
      ...(dauerMs !== undefined ? { dauerMs: Math.round(dauerMs) } : {}),
    });
  };

  let xffNr = 1;
  const nextXff = () => `10.69.0.${xffNr++}`;

  async function reqJson(pfad, { method, body, token, origin } = {}) {
    const start = performance.now();
    const res = await fetchFn(`${basis}${pfad}`, {
      method: method || (body !== undefined ? "POST" : "GET"),
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        "x-forwarded-for": nextXff(),
        ...(origin ? { origin } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const dauerMs = performance.now() - start;
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, ok: res.ok, headers: res.headers, text, json, dauerMs };
  }

  async function anmelden(code) {
    const r = await reqJson("/api/anmelden", { body: { zugangscode: code }, origin: basis });
    if (!r.ok || !r.json || typeof r.json.token !== "string" || !r.json.token) return null;
    geheimnisse.push(r.json.token);
    return r.json;
  }

  /* 1. /gesund + Security-Header */
  try {
    const g = await reqJson("/gesund");
    const nosniff = String(g.headers.get("x-content-type-options") || "").toLowerCase() === "nosniff";
    const hsts = !istHttps || Boolean(g.headers.get("strict-transport-security"));
    const ok = g.status === 200 && nosniff && hsts;
    merken("gesund", ok, `HTTP ${g.status}, nosniff=${nosniff}, hsts=${istHttps ? hsts : "n/a (http)"}`, g.dauerMs);
  } catch (e) {
    merken("gesund", false, `Verbindungsfehler: ${/** @type {Error} */ (e).message}`);
  }

  /* 2. Logins A / B / C */
  const authA = await anmelden(codes.basisLeitung).catch(() => null);
  const authB = await anmelden(codes.enterpriseLeitung).catch(() => null);
  const authC = await anmelden(codes.betreiber).catch(() => null);
  merken("login-rollen", Boolean(authA && authB && authC), `A=${Boolean(authA)}, B=${Boolean(authB)}, C=${Boolean(authC)}`);

  /* 3. Rolle A: Basis 79 €, 1 Standort, 99 MA, 2 Planer + 99→101 Upgrade-Vorschau */
  let basisRaum = authA && authA.bestand ? String(authA.bestand) : "qa-basis";
  let basisMandantId = null;
  if (authA) {
    const b = await reqJson("/api/bestand", { token: authA.token });
    const ms = b.json && b.json.bestand && Array.isArray(b.json.bestand.mandanten) ? b.json.bestand.mandanten : [];
    const m = ms[0];
    if (b.ok && m) {
      basisMandantId = String(m.id);
      if (b.json.raum) basisRaum = String(b.json.raum);
      const personen = Array.isArray(m.personen) ? m.personen : [];
      const aktivMa = personen.filter((p) => p && p.status === "aktiv").length;
      const planer = personen.filter((p) => p && p.rolle === "planer").length;
      const standorte = Array.isArray(m.standorte) ? m.standorte.length : 0;
      const okBestand = ms.length === 1 && m.tarif === "basis" && standorte === 1 && aktivMa === 99 && planer === 2;
      merken("rolle-a-bestand", okBestand, `tarif=${m.tarif}, standorte=${standorte}, aktivMa=${aktivMa}, planer=${planer}`, b.dauerMs);
    } else {
      merken("rolle-a-bestand", false, `HTTP ${b.status}, mandanten=${ms.length}`, b.dauerMs);
    }

    const tv = await reqJson("/api/tarifwechsel/vorschau", {
      token: authA.token,
      origin: basis,
      body: {
        tarif: "basis",
        preisversion: "2026-12-19",
        stichtag,
        ...(basisMandantId ? { mandantId: basisMandantId } : {}),
        kennzahlen: { aktiveMitarbeiter: 101, standorte: 1, planer: 2 },
      },
    });
    const vorschau = tv.json && tv.json.vorschau;
    const upgradeOk = tv.ok && vorschau && vorschau.wechselErforderlich === true && vorschau.zielTarif && vorschau.zielTarif !== "basis";
    merken(
      "rolle-a-upgrade-99-101",
      upgradeOk,
      `HTTP ${tv.status}, wechsel=${Boolean(vorschau && vorschau.wechselErforderlich)}, ziel=${vorschau ? vorschau.zielTarif : "n/a"}`,
      tv.dauerMs,
    );
  } else {
    merken("rolle-a-bestand", false, "Übersprungen (Login A fehlgeschlagen).");
    merken("rolle-a-upgrade-99-101", false, "Übersprungen (Login A fehlgeschlagen).");
  }

  /* 4. Rolle B: Enterprise 379 €, 4 Standorte, 499 MA, 6 Planer, 12/12 Module, < 6 s + 499→501 Großkunden-Hinweis */
  let enterpriseMandantId = null;
  if (authB) {
    const b = await reqJson("/api/bestand", { token: authB.token });
    const ms = b.json && b.json.bestand && Array.isArray(b.json.bestand.mandanten) ? b.json.bestand.mandanten : [];
    const m = ms[0];
    if (b.ok && m) {
      enterpriseMandantId = String(m.id);
      const personen = Array.isArray(m.personen) ? m.personen : [];
      const aktivMa = personen.filter((p) => p && p.status === "aktiv").length;
      const planer = personen.filter((p) => p && p.rolle === "planer").length;
      const standorte = Array.isArray(m.standorte) ? m.standorte.length : 0;
      const moduleAnzahl = aktiveModuleZaehlen(m);
      const zeitOk = b.dauerMs < maxEnterpriseMs;
      const okBestand = ms.length === 1 && m.tarif === "enterprise" && standorte === 4 && aktivMa === 499
        && planer === 6 && moduleAnzahl === ALLE_MODULE_ERWARTET && zeitOk;
      merken(
        "rolle-b-bestand",
        okBestand,
        `tarif=${m.tarif}, standorte=${standorte}, aktivMa=${aktivMa}, planer=${planer}, module=${moduleAnzahl}/${ALLE_MODULE_ERWARTET}, <${maxEnterpriseMs}ms=${zeitOk}`,
        b.dauerMs,
      );
    } else {
      merken("rolle-b-bestand", false, `HTTP ${b.status}, mandanten=${ms.length}`, b.dauerMs);
    }

    const tv = await reqJson("/api/tarifwechsel/vorschau", {
      token: authB.token,
      origin: basis,
      body: {
        tarif: "enterprise",
        preisversion: "2026-12-19",
        stichtag,
        ...(enterpriseMandantId ? { mandantId: enterpriseMandantId } : {}),
        kennzahlen: { aktiveMitarbeiter: 501, standorte: 4, planer: 6 },
      },
    });
    const vorschau = tv.json && tv.json.vorschau;
    const gkOk = tv.ok && vorschau && vorschau.grund === "grosskundengrenze";
    merken(
      "rolle-b-grosskunde-499-501",
      gkOk,
      `HTTP ${tv.status}, grund=${vorschau ? vorschau.grund : "n/a"}`,
      tv.dauerMs,
    );
  } else {
    merken("rolle-b-bestand", false, "Übersprungen (Login B fehlgeschlagen).");
    merken("rolle-b-grosskunde-499-501", false, "Übersprungen (Login B fehlgeschlagen).");
  }

  /* 5. Rolle C (Testbetreiber): genau erwartete 2 Mandanten + Fremdraum -> 403 */
  if (authC) {
    const ov = await reqJson("/api/grosskunden", { token: authC.token });
    const mandate = ov.json && Array.isArray(ov.json.mandate)
      ? ov.json.mandate
      : (ov.json && Array.isArray(ov.json.mandanten) ? ov.json.mandanten : null);
    const countOk = ov.ok && mandate !== null && mandate.length === erwarteteBetriebe;
    merken("rolle-c-mandanten", countOk, `HTTP ${ov.status}, anzahl=${mandate ? mandate.length : "n/a"}, erwartet=${erwarteteBetriebe}`, ov.dauerMs);

    const fremd = await reqJson(`/api/bestand?raum=${encodeURIComponent(fremdraum)}`, { token: authC.token });
    merken("rolle-c-fremdraum-403", fremd.status === 403, `HTTP ${fremd.status} (erwartet 403)`, fremd.dauerMs);

    /* Cross-check: Rolle A darf nicht auf fremden Mandanten zugreifen */
    if (authA) {
      const fremdA = await reqJson(`/api/tarifwechsel/status?bestand=${encodeURIComponent(fremdraum)}&mandantId=${encodeURIComponent(fremdMandant)}`, {
        token: authA.token,
      });
      merken("rolle-a-fremdmandant-403", fremdA.status === 403, `HTTP ${fremdA.status} (erwartet 403)`, fremdA.dauerMs);
    }
  } else {
    merken("rolle-c-mandanten", false, "Übersprungen (Login C fehlgeschlagen).");
    merken("rolle-c-fremdraum-403", false, "Übersprungen (Login C fehlgeschlagen).");
  }

  /* 6. 16-Schritte-Einrichtungszugriff-Kurzprobe (Anfrage -> Genehmigung -> Audit -> sofortiger Widerruf) */
  if (authA && authC && basisMandantId) {
    const anfrage = await reqJson("/api/einrichtungszugriff/anfragen", {
      token: authC.token,
      origin: basis,
      body: { raum: basisRaum, mandantId: basisMandantId, grund: "QA-Smoketest Kurzprobe", umfang: "personal" },
    });
    const ezId = anfrage.json && anfrage.json.vorgang && anfrage.json.vorgang.id;
    let ezOk = false;
    let ezDetail = `anfrage=${anfrage.status}`;
    if ((anfrage.status === 200 || anfrage.status === 201) && ezId) {
      const ents = await reqJson("/api/einrichtungszugriff/entscheiden", {
        token: authA.token,
        origin: basis,
        body: { id: ezId, zustimmen: true },
      });
      const aud = await reqJson(`/api/einrichtungszugriff/audit?id=${encodeURIComponent(ezId)}`, { token: authA.token });
      const wid = await reqJson("/api/einrichtungszugriff/widerrufen", {
        token: authA.token,
        origin: basis,
        body: { id: ezId, grund: "QA-Smoketest Bereinigung" },
      });
      const auditLen = aud.json && Array.isArray(aud.json.audit) ? aud.json.audit.length : 0;
      ezOk = ents.ok && aud.ok && auditLen >= 2 && wid.ok;
      ezDetail = `anfrage=${anfrage.status}, entscheiden=${ents.status}, audit=${aud.status}(${auditLen}), widerrufen=${wid.status}`;
    }
    merken("einrichtungszugriff-kurzprobe", ezOk, ezDetail);
  } else {
    merken("einrichtungszugriff-kurzprobe", false, "Übersprungen (Login A/C oder basisMandantId fehlt).");
  }

  /* 7. /api/qa/testausgang (200 ohne Geheimnislecks bzw. 404 bei --ohne-qa-modus) */
  if (authC) {
    const qa = await reqJson("/api/qa/testausgang", { token: authC.token });
    if (ohneQaModus) {
      merken("qa-testausgang-aus", qa.status === 404, `HTTP ${qa.status} (erwartet 404 bei --ohne-qa-modus)`, qa.dauerMs);
    } else {
      const leak = GEHEIMNIS_MUSTER.some((re) => re.test(qa.text));
      const ok = qa.status === 200 && !leak;
      merken("qa-testausgang", ok, `HTTP ${qa.status}, geheimnisLeak=${leak}`, qa.dauerMs);
    }
  } else {
    merken(ohneQaModus ? "qa-testausgang-aus" : "qa-testausgang", false, "Übersprungen (Login C fehlgeschlagen).");
  }

  const fehlerAnzahl = pruefungen.filter((p) => !p.ok).length;
  return {
    ok: fehlerAnzahl === 0,
    basis,
    ohneQaModus,
    stichtag,
    gesamt: pruefungen.length,
    fehler: fehlerAnzahl,
    pruefungen,
  };
}

/**
 * CLI-Einstiegspunkt.
 * @param {string[]} argv
 */
export async function main(argv = process.argv.slice(2), {
  env = process.env,
  aus = (s) => process.stdout.write(`${s}\n`),
  fehler = (s) => process.stderr.write(`${s}\n`),
  fetchFn = globalThis.fetch,
} = {}) {
  const args = argumenteParsen(argv);
  if (!args.ok) {
    fehler(JSON.stringify({ ok: false, fehler: args.fehler }));
    return 1;
  }
  if (args.hilfe) {
    aus(HILFETEXT);
    return 0;
  }
  const konfig = konfigAufloesen(args, env);
  if (!konfig.ok) {
    aus(JSON.stringify({ ok: false, fehler: konfig.fehler }));
    return 1;
  }
  const ergebnis = await smoketestAusfuehren(konfig, { fetchFn });
  aus(JSON.stringify(ergebnis, null, 2));
  return ergebnis.ok ? 0 : 1;
}

const istDirekt = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirekt) {
  main().then((code) => { process.exitCode = code; }).catch((e) => {
    process.stderr.write(`${JSON.stringify({ ok: false, fehler: String(e && e.message ? e.message : e) })}\n`);
    process.exitCode = 1;
  });
}
