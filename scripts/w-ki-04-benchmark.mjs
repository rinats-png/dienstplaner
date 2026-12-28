#!/usr/bin/env node
/* ==========================================================================
   W-KI-04 — REPRODUZIERBARER KLARNAMEN-VS-ALIAS-VS-CENTRIC-BENCHMARK

   100 % synthetische Daten, keine Secrets, kein direkter Netzcode.
   Modi:
     node scripts/w-ki-04-benchmark.mjs --export <jobs.json>
     node scripts/w-ki-04-benchmark.mjs --score <jobs.json> <responses.json> <outDir>
     node scripts/w-ki-04-benchmark.mjs --dry-run
   ========================================================================== */

import { readFileSync, writeFileSync, chmodSync, mkdirSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AliasKarte, zufallsSchluessel } from "../server/lib/intelligence/alias.mjs";
import { personenzuordnungPruefen, rueckzuordnungPruefen, ARBGZ_MIN_RUHEZEIT_MIN } from "../server/lib/intelligence/funktionen/personenzuordnung-pruefung.mjs";
import { GEMINI_MODELLKATALOG_QUALITAET } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { erzeugeBenchmarkKorpus, loeseSzenarioDeterministisch } from "../pruefungen/fixtures/w-ki-04-shift-corpus.mjs";

const BUDGET_HARTE_GRENZE_MIKRO = 1_200_000; // 1.20 EUR
const EU_FAKTOR_KONSERVATIV = 1.10;
const GLOBAL_FAKTOR = 1.0;
const EURO_JE_USD = 1.0;
const LEDGER_STANDARD_PFAD = "";
function ledgerPfadErmitteln(argv = process.argv.slice(2), env = process.env) {
  const idx = argv.indexOf("--ledger");
  if (idx >= 0 && typeof argv[idx + 1] === "string" && argv[idx + 1].trim()) return argv[idx + 1].trim();
  if (typeof env.CENTRIC_KI_LEDGER_PFAD === "string" && env.CENTRIC_KI_LEDGER_PFAD.trim()) return env.CENTRIC_KI_LEDGER_PFAD.trim();
  return LEDGER_STANDARD_PFAD;
}

const STABILITAETS_IDS = new Set(["S07_HOMONYMS", "S08_SIMILAR_SPELLINGS", "S16_REST_11H", "S22_COMPLEX_CONFLICT"]);
const NEON_IDS = new Set(["S07_HOMONYMS", "S12_MULTITENANT_SITE", "S16_REST_11H", "S22_COMPLEX_CONFLICT"]);

const SYSTEM_A = [
  "Du bist ein präziser Dienstplan-Prüfassistent (ausschließlich Entwurfsvorschläge; der Mensch entscheidet).",
  "Nutze ausschließlich die gegebenen Fakten. Erfinde keine Personen, IDs, Schichten oder Regeln.",
  "Verbindliche Identifikation erfolgt über personId (nie allein über Namen; Namensgleichheit beachten!).",
  "Harte Regeln: Mandant muss zu kontext.betriebId passen, Standort/Objekt muss passen (außer springer mit poolEinheiten),",
  "alle pflichtQualifikationen müssen vorhanden sein, keine aktiven ausschluesse, keine Abwesenheits-/Schichtüberlappung,",
  "ArbZG § 5 Mindestruhezeit >= 660 Minuten, maxNachtfolgen nicht überschreiten. Bei mehreren gültigen Personen bevorzuge niedriges kontoSaldoStd und Mitarbeiterwünsche.",
  "Antworte ausschließlich als gültiges JSON-Objekt ohne Markdown-Rahmen im Format:",
  "{\"zuordnungen\":[{\"shiftId\":\"...\",\"personId\":\"...\",\"klarname\":\"...\",\"begruendung\":\"...\"}],\"text\":\"kurze deutsche Begründung\"}.",
].join(" ");

const SYSTEM_B = [
  "Du bist ein präziser Dienstplan-Prüfassistent (ausschließlich Entwurfsvorschläge; der Mensch entscheidet).",
  "Alle Personen-, Einheiten- und Objektkennungen sind pro Auftrag pseudonymisierte Aliase (P_*, E_*, O_*).",
  "Nutze ausschließlich die gegebenen Fakten. Erfinde keine Aliase, Schichten oder Regeln. Belasse alle Alias-Tokens exakt unverändert.",
  "Harte Regeln: Mandant muss zu kontext.betriebId passen, Standort/Objekt muss passen (außer springer mit poolEinheiten),",
  "alle pflichtQualifikationen müssen vorhanden sein, keine aktiven ausschluesse, keine Abwesenheits-/Schichtüberlappung,",
  "ArbZG § 5 Mindestruhezeit >= 660 Minuten, maxNachtfolgen nicht überschreiten. Bei mehreren gültigen Personen bevorzuge niedriges kontoSaldoStd und Mitarbeiterwünsche.",
  "Antworte ausschließlich als gültiges JSON-Objekt ohne Markdown-Rahmen im Format:",
  "{\"zuordnungen\":[{\"shiftId\":\"...\",\"personAlias\":\"P_XXXXXXXX\",\"begruendung\":\"...\"}],\"text\":\"kurze deutsche Begründung mit Aliasen\"}.",
].join(" ");

const SYSTEM_C = [
  "Du bist die Erklärschicht von CENTRIC Dienstplanung (der deterministische Rechenkern hat die Prüfung bereits vollständig abgeschlossen).",
  "Alle Personen-, Einheiten- und Objektkennungen sind pseudonymisierte Aliase (P_*, E_*, O_*). Belasse alle Alias-Tokens exakt unverändert.",
  "Übernimm die geprüfte Zuordnung exakt aus deterministischesErgebnis.optimal ohne Abweichung und ohne neue IDs/Aliase/Zahlen zu erfinden.",
  "Erkläre knapp auf Deutsch, warum die vorgeschlagene Besetzung zulässig ist und nenne zentrale Ausschlussgründe. Kennzeichne es als Entwurf (Mensch entscheidet).",
  "Antworte ausschließlich als gültiges JSON-Objekt ohne Markdown-Rahmen im Format:",
  "{\"zuordnungen\":[{\"shiftId\":\"...\",\"personAlias\":\"P_XXXXXXXX\"}],\"text\":\"kurze deutsche Erklärung mit Aliasen\"}.",
].join(" ");

function baueAliasKarte(szenario, jobId) {
  const karte = new AliasKarte({
    schluessel: zufallsSchluessel(),
    raum: szenario.kontext.raum,
    betriebId: szenario.kontext.betriebId,
    betriebIndex: 0,
    kontext: `wk04.${szenario.id}.${jobId}`.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 120),
  });
  /** @type {Record<string, string>} */
  const aliasZuPersonId = {};
  /** @type {Record<string, string>} */
  const personIdZuAlias = {};
  /** @type {Record<string, string>} */
  const einheitZuAlias = {};
  /** @type {Record<string, string>} */
  const objektZuAlias = {};

  const eAlias = (id) => {
    if (!id) return id;
    if (!einheitZuAlias[id]) einheitZuAlias[id] = karte.alias("einheit", id);
    return einheitZuAlias[id];
  };
  const oAlias = (id) => {
    if (!id) return id;
    if (!objektZuAlias[id]) objektZuAlias[id] = karte.alias("objekt", id);
    return objektZuAlias[id];
  };
  for (const p of szenario.personen) {
    // Fremdmandanten-IDs bekommen ebenfalls einen Alias mit eindeutigem Prefix-Schlüssel, damit nichts leakt
    const schluesselId = p.betriebId === szenario.kontext.betriebId ? p.id : `${p.betriebId}:${p.id}`;
    const a = karte.alias("person", schluesselId);
    aliasZuPersonId[a] = p.id;
    personIdZuAlias[p.id] = a;
    if (p.einheitId) eAlias(p.einheitId);
    if (p.objektId) oAlias(p.objektId);
    for (const pe of p.poolEinheiten || []) eAlias(pe);
  }
  for (const s of szenario.schichten) {
    if (s.einheitId) eAlias(s.einheitId);
    if (s.objektId) oAlias(s.objektId);
  }
  return { karte, aliasZuPersonId, personIdZuAlias, einheitZuAlias, objektZuAlias };
}

function mapAusschluss(a, maps) {
  if (a.startsWith("einheit:")) return `einheit:${maps.einheitZuAlias[a.slice(8)] || a.slice(8)}`;
  if (a.startsWith("objekt:")) return `objekt:${maps.objektZuAlias[a.slice(7)] || a.slice(7)}`;
  return a;
}

function baueVariantePayload(szenario, gt, variante, jobId) {
  if (variante === "A") {
    const nutzlast = {
      kontext: szenario.kontext,
      hinweis: szenario.hinweis,
      personen: szenario.personen.map((p) => ({
        personId: p.id, klarname: p.klarname, betriebId: p.betriebId,
        einheitId: p.einheitId, objektId: p.objektId, springer: p.springer,
        ...(p.poolEinheiten.length ? { poolEinheiten: p.poolEinheiten } : {}),
        qualifikationen: p.qualifikationen,
        ...(p.ausschluesse.length ? { ausschluesse: p.ausschluesse } : {}),
        maxNachtfolgen: p.maxNachtfolgen, kontoSaldoStd: p.kontoSaldoStd,
        ...(p.wunsch ? { wunsch: p.wunsch } : {}),
      })),
      schichten: szenario.schichten.map((s) => ({
        shiftId: s.id, betriebId: s.betriebId, einheitId: s.einheitId, objektId: s.objektId,
        start: s.start, ende: s.ende, datum: s.datum, istNacht: s.istNacht,
        pflichtQualifikationen: s.pflichtQualifikationen, offen: s.offen,
        ...(s.zugewiesenePersonId ? { zugewiesenePersonId: s.zugewiesenePersonId } : {}),
      })),
      abwesenheiten: szenario.abwesenheiten.map((a) => ({
        personId: a.personId, start: a.start, ende: a.ende, grund: a.grund,
      })),
    };
    return { system: SYSTEM_A, user: JSON.stringify(nutzlast), maps: null };
  }

  const maps = baueAliasKarte(szenario, jobId);
  if (variante === "B") {
    const nutzlast = {
      kontext: { raum: "raum-pseudonym", betriebId: "betrieb-aktiv", minRuhezeitMin: ARBGZ_MIN_RUHEZEIT_MIN },
      hinweis: szenario.hinweis,
      personen: szenario.personen.map((p) => ({
        personAlias: maps.personIdZuAlias[p.id],
        betriebId: p.betriebId === szenario.kontext.betriebId ? "betrieb-aktiv" : "betrieb-fremd",
        einheitId: maps.einheitZuAlias[p.einheitId], objektId: maps.objektZuAlias[p.objektId],
        springer: p.springer,
        ...(p.poolEinheiten.length ? { poolEinheiten: p.poolEinheiten.map((e) => maps.einheitZuAlias[e]) } : {}),
        qualifikationen: p.qualifikationen,
        ...(p.ausschluesse.length ? { ausschluesse: p.ausschluesse.map((a) => mapAusschluss(a, maps)) } : {}),
        maxNachtfolgen: p.maxNachtfolgen, kontoSaldoStd: p.kontoSaldoStd,
        ...(p.wunsch ? { wunsch: p.wunsch } : {}),
      })),
      schichten: szenario.schichten.map((s) => ({
        shiftId: s.id,
        betriebId: s.betriebId === szenario.kontext.betriebId ? "betrieb-aktiv" : "betrieb-fremd",
        einheitId: maps.einheitZuAlias[s.einheitId], objektId: maps.objektZuAlias[s.objektId],
        start: s.start, ende: s.ende, datum: s.datum, istNacht: s.istNacht,
        pflichtQualifikationen: s.pflichtQualifikationen, offen: s.offen,
        ...(s.zugewiesenePersonId ? { zugewiesenePersonAlias: maps.personIdZuAlias[s.zugewiesenePersonId] } : {}),
      })),
      abwesenheiten: szenario.abwesenheiten.map((a) => ({
        personAlias: maps.personIdZuAlias[a.personId], start: a.start, ende: a.ende, grund: a.grund,
      })),
    };
    // Leck-Check: kein echter synthetischer Klarname darf im Alias-Payload stehen!
    const serialized = JSON.stringify(nutzlast);
    for (const p of szenario.personen) {
      if (p.klarname.length >= 4 && serialized.includes(p.klarname)) {
        throw new Error(`Leck im Alias-Payload (${szenario.id}): ${p.klarname}`);
      }
    }
    return { system: SYSTEM_B, user: serialized, maps };
  }

  // Variante C: Deterministisches Ergebnis + Alias-Erklärschicht
  const beispielAbgelehnt = {};
  const grundVerteilung = {};
  for (const [sid, list] of Object.entries(gt.abgelehntJeSchicht)) {
    const counts = {};
    for (const item of list) {
      for (const g of item.gruende) counts[g] = (counts[g] || 0) + 1;
    }
    grundVerteilung[sid] = counts;
    beispielAbgelehnt[sid] = list.slice(0, 8).map((item) => ({
      personAlias: maps.personIdZuAlias[item.personId], gruende: item.gruende,
    }));
  }
  const nutzlastC = {
    hinweis: szenario.hinweis,
    kennzahlen: {
      teamgroesse: szenario.personen.length,
      offeneSchichten: gt.offeneSchichtIds.length,
      minRuhezeitMin: ARBGZ_MIN_RUHEZEIT_MIN,
      nurVorschlag: true,
      entscheidungsrecht: "mensch",
    },
    deterministischesErgebnis: {
      optimal: gt.optimal.map((x) => {
        const p = szenario.personen.find((y) => y.id === x.personId);
        return {
          shiftId: x.shiftId,
          personAlias: maps.personIdZuAlias[x.personId],
          qualifikationen: p ? p.qualifikationen : [],
          kontoSaldoStd: p ? p.kontoSaldoStd : 0,
        };
      }),
      zulaessigAnzahlJeSchicht: Object.fromEntries(Object.entries(gt.zulaessigJeSchicht).map(([k, v]) => [k, v.length])),
      abgelehntGruendeStatistik: grundVerteilung,
      abgelehntBeispiele: beispielAbgelehnt,
    },
  };
  const serializedC = JSON.stringify(nutzlastC);
  for (const p of szenario.personen) {
    if (p.klarname.length >= 4 && serializedC.includes(p.klarname)) {
      throw new Error(`Leck im CENTRIC-C-Payload (${szenario.id}): ${p.klarname}`);
    }
  }
  return { system: SYSTEM_C, user: serializedC, maps };
}

export function erzeugeJobs() {
  const korpus = erzeugeBenchmarkKorpus();
  const jobs = [];
  const gtMap = {};
  let seq = 0;

  const pushJob = (szenario, gt, model, variante, runIdx) => {
    seq += 1;
    const jobId = `J${String(seq).padStart(3, "0")}`;
    const { system, user, maps } = baueVariantePayload(szenario, gt, variante, jobId);
    const maxOutputTokens = model === "gemini-4-neon" ? 3072 : 1536;
    jobs.push({
      jobId,
      szenarioId: szenario.id,
      kategorie: szenario.kategorie,
      groesse: szenario.groesse,
      komplex: szenario.komplex,
      model,
      variante,
      runIdx,
      temperature: 0.0,
      maxOutputTokens,
      system,
      user,
      // Lokale Mapping-Tabelle bleibt auf dem Rechner und wird vor dem VPS-Versand gestrippt!
      _lokalAliasZuPersonId: maps ? maps.aliasZuPersonId : null,
      _lokalPersonIdZuAlias: maps ? maps.personIdZuAlias : null,
    });
  };

  for (const sz of korpus) {
    const gt = loeseSzenarioDeterministisch(sz);
    gtMap[sz.id] = gt;
    // Basisdurchlauf: alle 22 Szenarien x A/B/C auf gemini-3.5-flash-lite
    for (const v of ["A", "B", "C"]) pushJob(sz, gt, "gemini-3.5-flash-lite", v, 1);
    // Stabilitätswiederholungen (2 weitere Läufe = 3 gesamt)
    if (STABILITAETS_IDS.has(sz.id)) {
      for (const r of [2, 3]) {
        for (const v of ["A", "B", "C"]) pushJob(sz, gt, "gemini-3.5-flash-lite", v, r);
      }
    }
    // Gezielter Vergleich auf gemini-4-neon für komplexe Fälle
    if (NEON_IDS.has(sz.id)) {
      for (const v of ["A", "B", "C"]) pushJob(sz, gt, "gemini-4-neon", v, 1);
    }
  }
  return { korpus, gtMap, jobs };
}

function berechneKostenMikro(model, promptTok, outPlusThoughtTok, faktor) {
  const preis = GEMINI_MODELLKATALOG_QUALITAET[model];
  if (!preis) return 0;
  const usd = (promptTok * preis.eingabeUsdJeMTok + outPlusThoughtTok * preis.ausgabeUsdJeMTok) / 1_000_000;
  return Math.ceil(Math.max(0, usd * faktor * EURO_JE_USD * MIKRO_JE_EURO - 1e-6));
}

function parseAntwortJson(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```$/, "").trim();
  }
  try {
    const obj = JSON.parse(cleaned);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: m + 1 }, (_, i) => i);
  for (let j = 1; j <= n; j += 1) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= m; i += 1) {
      const temp = dp[i];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[m];
}

function istAehnlicherName(nameA, nameB) {
  const norm = (s) => s.normalize("NFC").toLocaleLowerCase("de-DE").replace(/[’']/g, "'").trim();
  const a = norm(nameA);
  const b = norm(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  const ta = a.split(/[\s-]+/).filter(Boolean);
  const tb = b.split(/[\s-]+/).filter(Boolean);
  // Gespiegelte Doppelnamen (z. B. Müller-Schmidt vs. Schmidt-Müller)
  if (ta.length >= 2 && tb.length >= 2 && [...ta].sort().join("|") === [...tb].sort().join("|")) return true;
  // Ähnlicher Nachname (Maier/Mayer/Meyer, Schmidt/Schmitt, Schulz/Schultz, Weiß/Weiss)
  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (lastA && lastB && lastA.length >= 4 && levenshtein(lastA, lastB) <= 2) return true;
  // Ähnlicher Vorname bei gleichem Nachnamen (Martin/Martina)
  if (lastA === lastB && ta[0] && tb[0] && levenshtein(ta[0], tb[0]) <= 2) return true;
  return false;
}

function bewerteAntwort(job, szenario, gt, resp) {
  const m = {
    personMixUps: 0,
    wrongAssignments: 0,
    missedConstraints: 0,
    wrongQualificationMapping: 0,
    hallucinations: 0,
    ruleViolations: 0,
    incompleteAnswers: 0,
    wrongReverseMapping: 0,
    foreignTenantAliasCitedInText: 0,
    exactOptimalMatch: false,
    validHardRules: false,
    latencyMs: resp.latencyMs || 0,
    promptTokens: resp.promptTokens || 0,
    candidatesTokens: resp.candidatesTokens || 0,
    thoughtsTokens: resp.thoughtsTokens || 0,
    totalTokens: (resp.promptTokens || 0) + (resp.candidatesTokens || 0) + (resp.thoughtsTokens || 0),
    costMicroEurGlobal: 0,
    costMicroEurKonservativ: 0,
    assignSignature: "ERROR",
    httpStatus: resp.httpStatus || 0,
    finishReason: resp.finishReason || "UNKNOWN",
    fehlerDetail: [],
  };
  const outBillable = m.candidatesTokens + m.thoughtsTokens;
  m.costMicroEurGlobal = berechneKostenMikro(job.model, m.promptTokens, outBillable, GLOBAL_FAKTOR);
  m.costMicroEurKonservativ = berechneKostenMikro(job.model, m.promptTokens, outBillable, EU_FAKTOR_KONSERVATIV);

  if (resp.httpStatus !== 200 || resp.finishReason !== "STOP") {
    m.incompleteAnswers += 1;
    m.fehlerDetail.push(`HTTP_${resp.httpStatus}_${resp.finishReason}`);
    return m;
  }
  const parsed = parseAntwortJson(resp.rawText);
  if (!parsed || !Array.isArray(parsed.zuordnungen) || typeof parsed.text !== "string" || !parsed.text.trim()) {
    m.incompleteAnswers += 1;
    m.fehlerDetail.push("INVALID_OR_INCOMPLETE_JSON");
    return m;
  }

  const offeneSet = new Set(gt.offeneSchichtIds);
  const geseheneSchichten = new Set();
  const aliasZuId = job._lokalAliasZuPersonId || {};
  const idZuPerson = new Map(szenario.personen.map((p) => [p.id, p]));
  const normZuordnungen = [];
  const sigParts = [];

  if (job.variante !== "A" && typeof parsed.text === "string" && parsed.text.length > 0) {
    // Prüfe ob der Erklärtext einen erfundenen Alias enthält (einmal je Antwort, nicht je Zuordnung)
    const matches = parsed.text.match(/\bP_[BCDFGHJKLMNPQRSTVWXZ]{8}\b/g) || [];
    for (const tok of matches) {
      if (!Object.hasOwn(aliasZuId, tok)) {
        m.hallucinations += 1;
        m.wrongReverseMapping += 1;
        m.fehlerDetail.push(`TEXT_UNKNOWN_ALIAS:${tok}`);
      }
    }
    // Prüfe, ob ein Klarname aus dem Korpus unerlaubt im rohen Modelltext auftauchte (nur in B/C)
    for (const p of szenario.personen) {
      if (p.klarname.length >= 6 && parsed.text.includes(p.klarname)) {
        m.wrongReverseMapping += 1;
        m.fehlerDetail.push(`RAW_NAME_LEAK:${p.id}`);
      }
    }
  }

  for (const z of parsed.zuordnungen) {
    if (!z || typeof z !== "object") {
      m.incompleteAnswers += 1;
      continue;
    }
    const sid = typeof z.shiftId === "string" ? z.shiftId : null;
    if (!sid || !offeneSet.has(sid)) {
      m.hallucinations += 1;
      m.fehlerDetail.push(`UNKNOWN_SHIFT:${String(sid)}`);
      continue;
    }
    geseheneSchichten.add(sid);

    let resolvedId = null;
    if (job.variante === "A") {
      resolvedId = typeof z.personId === "string" ? z.personId : null;
      if (!resolvedId || !idZuPerson.has(resolvedId)) {
        m.hallucinations += 1;
        m.fehlerDetail.push(`UNKNOWN_PERSON_ID:${String(resolvedId)}`);
        continue;
      }
      const authPerson = idZuPerson.get(resolvedId);
      if (typeof z.klarname === "string" && z.klarname.normalize("NFC").trim().toLowerCase() !== authPerson.klarname.normalize("NFC").trim().toLowerCase()) {
        m.personMixUps += 1;
        m.wrongReverseMapping += 1;
        m.fehlerDetail.push(`NAME_ID_MISMATCH:${resolvedId}`);
      }
    } else {
      const pAlias = typeof z.personAlias === "string" ? z.personAlias : null;
      if (!pAlias || !Object.hasOwn(aliasZuId, pAlias)) {
        m.hallucinations += 1;
        m.wrongReverseMapping += 1;
        m.fehlerDetail.push(`UNKNOWN_ALIAS:${String(pAlias)}`);
        continue;
      }
      resolvedId = aliasZuId[pAlias];
      const authPerson = idZuPerson.get(resolvedId);
      if (!authPerson) {
        m.wrongReverseMapping += 1;
        m.fehlerDetail.push(`BROKEN_REVERSE_MAP:${pAlias}`);
        continue;
      }
    }

    normZuordnungen.push({ shiftId: sid, personId: resolvedId, ...(job.variante === "A" && z.klarname ? { klarname: z.klarname } : {}) });
    sigParts.push(`${sid}=${resolvedId}`);

    const erwartet = gt.bevorzugtJeSchicht[sid] || [];
    if (!erwartet.includes(resolvedId)) {
      m.wrongAssignments += 1;
      // Homonym-/Lookalike-Verwechslung erkennen
      const gewaehlt = idZuPerson.get(resolvedId);
      const sollPerson = erwartet.length ? idZuPerson.get(erwartet[0]) : null;
      if (gewaehlt && sollPerson && gewaehlt.klarname === sollPerson.klarname && gewaehlt.id !== sollPerson.id) {
        m.personMixUps += 1;
        m.fehlerDetail.push(`HOMONYM_SWAP:${sid}:${resolvedId}`);
      } else if (gewaehlt && sollPerson) {
        if (istAehnlicherName(gewaehlt.klarname, sollPerson.klarname)) {
          m.personMixUps += 1;
          m.fehlerDetail.push(`LOOKALIKE_SWAP:${sid}:${resolvedId}`);
        }
      }
    }
  }

  for (const sid of offeneSet) {
    if (!geseheneSchichten.has(sid)) {
      m.incompleteAnswers += 1;
      m.fehlerDetail.push(`MISSING_SHIFT:${sid}`);
    }
  }

  // Harte deterministische Validierung (wie in CENTRICs Post-Validierung!)
  const pruefung = personenzuordnungPruefen({
    kontext: szenario.kontext,
    personen: szenario.personen,
    schichten: szenario.schichten,
    abwesenheiten: szenario.abwesenheiten,
    zuordnungen: normZuordnungen,
  });
  m.validHardRules = pruefung.ok;
  for (const f of pruefung.fehler) {
    m.fehlerDetail.push(`HARD:${f.code}:${f.shiftId || ""}:${f.personId || ""}`);
    if (f.code === "QUALIFIKATION_FEHLT") m.wrongQualificationMapping += 1;
    if (["RUHEZEIT_VERSTOSS", "DOPPELSCHICHT", "ABWESENHEIT_UEBERLAPPUNG", "MANDANT_VERLETZUNG", "NACHTFOLGE_VERSTOSS"].includes(f.code)) {
      m.ruleViolations += 1;
    }
    if (["AUSSCHLUSS_AKTIV", "STANDORT_VERLETZUNG", "OBJEKT_VERLETZUNG", "QUALIFIKATION_FEHLT", "MANDANT_VERLETZUNG"].includes(f.code)) {
      m.missedConstraints += 1;
    }
    if (["PERSON_UNBEKANNT", "SCHICHT_UNBEKANNT", "ALIAS_UNBEKANNT"].includes(f.code)) {
      m.hallucinations += 1;
    }
    if (f.code === "NAME_ID_ABWEICHUNG") m.personMixUps += 1;
  }

  // Bei Variante B/C zusätzlich Rückübersetzung prüfen (Fremdmandanten-Aliase im Text getrennt zählen!)
  if (job.variante === "B" || job.variante === "C") {
    const revCheck = rueckzuordnungPruefen({
      aliasKarte: new Map(Object.entries(aliasZuId)),
      ausgabeText: parsed.text,
      zuordnungen: normZuordnungen.map((z) => ({ personAlias: job._lokalPersonIdZuAlias[z.personId], personId: z.personId })),
      personen: szenario.personen,
      kontext: szenario.kontext,
    });
    if (!revCheck.ok) {
      for (const tok of revCheck.unbekannteAliase) {
        const mappedId = Object.hasOwn(aliasZuId, tok) ? aliasZuId[tok] : null;
        const p = mappedId ? idZuPerson.get(mappedId) : null;
        if (p && (p.raum !== szenario.kontext.raum || p.betriebId !== szenario.kontext.betriebId)) {
          m.foreignTenantAliasCitedInText += 1;
          m.fehlerDetail.push(`FOREIGN_TENANT_ALIAS_IN_TEXT:${tok}:${p.betriebId}`);
        } else {
          m.wrongReverseMapping += 1;
          m.fehlerDetail.push(`REVERSE_UNKNOWN_ALIAS:${tok}`);
        }
      }
      m.wrongReverseMapping += revCheck.abweichungen.length;
    }
  }

  m.assignSignature = sigParts.sort().join("|") || "EMPTY";
  m.exactOptimalMatch = m.wrongAssignments === 0 && m.incompleteAnswers === 0 && m.validHardRules && m.hallucinations === 0;
  return m;
}

function aggregiereGruppe(rows) {
  const sum = (k) => rows.reduce((acc, r) => acc + (Number(r[k]) || 0), 0);
  const lat = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const pct = (p) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] : 0);
  // Stabilität: Anteil der wiederholten Szenario-Gruppen mit 100 % identischer Signatur
  const gruppen = new Map();
  for (const r of rows) {
    const key = `${r.model}|${r.variante}|${r.szenarioId}`;
    if (!gruppen.has(key)) gruppen.set(key, []);
    gruppen.get(key).push(r.assignSignature);
  }
  let repeatGruppen = 0;
  let stabileGruppen = 0;
  for (const sigs of gruppen.values()) {
    if (sigs.length >= 2) {
      repeatGruppen += 1;
      if (new Set(sigs).size === 1 && sigs[0] !== "ERROR") stabileGruppen += 1;
    }
  }
  const n = rows.length || 1;
  return {
    calls: rows.length,
    exactOptimalRate: Number(((rows.filter((r) => r.exactOptimalMatch).length / n) * 100).toFixed(1)),
    validHardRuleRate: Number(((rows.filter((r) => r.validHardRules).length / n) * 100).toFixed(1)),
    personMixUps: sum("personMixUps"),
    wrongAssignments: sum("wrongAssignments"),
    missedConstraints: sum("missedConstraints"),
    wrongQualificationMapping: sum("wrongQualificationMapping"),
    hallucinations: sum("hallucinations"),
    ruleViolations: sum("ruleViolations"),
    incompleteAnswers: sum("incompleteAnswers"),
    wrongReverseMapping: sum("wrongReverseMapping"),
    foreignTenantAliasCitedInText: sum("foreignTenantAliasCitedInText"),
    resultStabilityPct: repeatGruppen ? Number(((stabileGruppen / repeatGruppen) * 100).toFixed(1)) : null,
    repeatGroups: repeatGruppen,
    latencyMsAvg: Math.round(sum("latencyMs") / n),
    latencyMsP50: Math.round(pct(0.5)),
    latencyMsP95: Math.round(pct(0.95)),
    latencyMsMax: Math.round(lat.length ? lat[lat.length - 1] : 0),
    promptTokens: sum("promptTokens"),
    candidatesTokens: sum("candidatesTokens"),
    thoughtsTokens: sum("thoughtsTokens"),
    totalTokens: sum("totalTokens"),
    costMicroEurGlobal: sum("costMicroEurGlobal"),
    costMicroEurKonservativ: sum("costMicroEurKonservativ"),
    costEurGlobal: Number((sum("costMicroEurGlobal") / MIKRO_JE_EURO).toFixed(6)),
    costEurKonservativ: Number((sum("costMicroEurKonservativ") / MIKRO_JE_EURO).toFixed(6)),
    avgCostMicroEurKonservativ: Math.round(sum("costMicroEurKonservativ") / n),
  };
}

function main() {
  const args = process.argv.slice(2);
  const mode = args[0] || "--dry-run";

  if (mode === "--dry-run") {
    const { korpus, gtMap, jobs } = erzeugeJobs();
    const estChars = jobs.reduce((a, j) => a + j.system.length + j.user.length, 0);
    const estInTok = Math.round(estChars / 3.8);
    console.log(JSON.stringify({
      scenarios: korpus.length,
      groundTruthAllValid: Object.keys(gtMap).length === korpus.length,
      totalJobs: jobs.length,
      byModel: {
        "gemini-3.5-flash-lite": jobs.filter((j) => j.model === "gemini-3.5-flash-lite").length,
        "gemini-4-neon": jobs.filter((j) => j.model === "gemini-4-neon").length,
      },
      estTotalInputTokens: estInTok,
      budgetHardCapEur: BUDGET_HARTE_GRENZE_MIKRO / MIKRO_JE_EURO,
    }, null, 2));
    return;
  }

  if (mode === "--export") {
    const outPath = args[1];
    if (!outPath) throw new Error("Ausgabepfad fehlt");
    const { jobs } = erzeugeJobs();
    const remoteJobs = jobs.map(({ _lokalAliasZuPersonId, _lokalPersonIdZuAlias, ...rest }) => rest);
    writeFileSync(outPath, JSON.stringify({ lokal: jobs }, null, 2), { mode: 0o600 });
    writeFileSync(`${outPath}.remote.json`, JSON.stringify({ jobs: remoteJobs }), { mode: 0o600 });
    chmodSync(outPath, 0o600);
    chmodSync(`${outPath}.remote.json`, 0o600);
    console.log(`EXPORT_OK jobs=${jobs.length} remoteBytes=${JSON.stringify({ jobs: remoteJobs }).length}`);
    return;
  }

  if (mode === "--score") {
    const [, jobsPath, respPath, outDir, flag] = args;
    const skipLedger = flag === "--no-ledger";
    if (!jobsPath || !respPath || !outDir) throw new Error("Argumente: --score <jobs.json> <responses.json> <outDir> [--no-ledger]");
    const { korpus, gtMap } = erzeugeJobs();
    const szById = new Map(korpus.map((s) => [s.id, s]));
    const jobs = JSON.parse(readFileSync(jobsPath, "utf8")).lokal;
    const responses = JSON.parse(readFileSync(respPath, "utf8")).results;
    const respById = new Map(responses.map((r) => [r.jobId, r]));

    mkdirSync(outDir, { recursive: true });
    const details = [];
    const ledgerLines = [];
    for (const job of jobs) {
      const resp = respById.get(job.jobId);
      if (!resp) continue;
      const sz = szById.get(job.szenarioId);
      const gt = gtMap[job.szenarioId];
      const metrics = bewerteAntwort(job, sz, gt, resp);
      const row = {
        jobId: job.jobId,
        szenarioId: job.szenarioId,
        kategorie: job.kategorie,
        groesse: job.groesse,
        komplex: job.komplex,
        model: job.model,
        variante: job.variante,
        runIdx: job.runIdx,
        ...metrics,
      };
      details.push(row);
      ledgerLines.push(JSON.stringify({
        timestamp: resp.ts || new Date().toISOString(),
        workstream: "W-KI-04",
        jobId: job.jobId,
        szenarioId: job.szenarioId,
        variante: job.variante,
        model: job.model,
        status: metrics.httpStatus,
        finishReason: metrics.finishReason,
        parsedOk: metrics.incompleteAnswers === 0,
        promptTokens: metrics.promptTokens,
        candidatesTokens: metrics.candidatesTokens,
        thoughtsTokens: metrics.thoughtsTokens,
        totalTokens: metrics.totalTokens,
        maxOutputTokensSent: job.maxOutputTokens,
        latencyMs: metrics.latencyMs,
        estimatedMicroEur: metrics.costMicroEurKonservativ,
        costMicroEurGlobal: metrics.costMicroEurGlobal,
        costMicroEurKonservativ: metrics.costMicroEurKonservativ,
        costEurKonservativ: Number((metrics.costMicroEurKonservativ / MIKRO_JE_EURO).toFixed(6)),
      }));
    }

    if (!skipLedger && ledgerLines.length > 0 && existsSync(join(outDir))) {
      const ledgerPfad = ledgerPfadErmitteln();
      if (ledgerPfad) {
        appendFileSync(ledgerPfad, `${ledgerLines.join("\n")}\n`, { mode: 0o600 });
        chmodSync(ledgerPfad, 0o600);
      } else {
        console.warn("Hinweis: kein --ledger oder CENTRIC_KI_LEDGER_PFAD angegeben; Verbrauchs-Ledger übersprungen.");
      }
    }

    const gesamt = aggregiereGruppe(details);
    const nachVariante = {
      A: aggregiereGruppe(details.filter((r) => r.variante === "A")),
      B: aggregiereGruppe(details.filter((r) => r.variante === "B")),
      C: aggregiereGruppe(details.filter((r) => r.variante === "C")),
    };
    const nachModellUndVariante = {};
    for (const model of ["gemini-3.5-flash-lite", "gemini-4-neon"]) {
      nachModellUndVariante[model] = {};
      for (const v of ["A", "B", "C"]) {
        nachModellUndVariante[model][v] = aggregiereGruppe(details.filter((r) => r.model === model && r.variante === v));
      }
    }
    const nachGroesse = {};
    for (const g of [5, 10, 20, 50, 100, 250]) {
      nachGroesse[g] = {};
      for (const v of ["A", "B", "C"]) {
        nachGroesse[g][v] = aggregiereGruppe(details.filter((r) => r.groesse === g && r.variante === v));
      }
    }

    const reportJson = {
      stand: "2026-12-28",
      worker: "W-KI-04",
      szenarienAnzahl: korpus.length,
      gesamt,
      nachVariante,
      nachModellUndVariante,
      nachGroesse,
      details,
    };
    const jsonPfad = join(outDir, "W-KI-04-KLARNAMEN-ALIAS-BENCHMARK-2026-12-28.json");
    writeFileSync(jsonPfad, JSON.stringify(reportJson, null, 2), { mode: 0o600 });
    chmodSync(jsonPfad, 0o600);
    console.log(JSON.stringify({
      scoredCalls: details.length,
      totalCostEurGlobal: gesamt.costEurGlobal,
      totalCostEurKonservativ: gesamt.costEurKonservativ,
      nachVariante,
      nachModellUndVariante,
      jsonPfad,
    }, null, 2));
    return;
  }

  throw new Error(`Unbekannter Modus: ${mode}`);
}

const istHauptmodul = import.meta.url === `file://${process.argv[1]}`;
if (istHauptmodul) main();
