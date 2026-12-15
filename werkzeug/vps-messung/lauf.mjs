#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, LAST: Lastprofile gegen EINEN Messserver (nie gegen die Produktion)

   Läuft im Messcontainer `vm-last` (Netz: das des Messservers `vm-server`, sonst keines) oder lokal gegen einen
   isoliert gestarteten Server. Liest nur tokens.json aus dem Messdatenordner (Saat) und spricht über HTTP mit
   --ziel (Vorgabe 127.0.0.1:3000). Es gibt keinen Weg zu einer anderen Adresse als loopback: --ziel muss mit
   127.0.0.1: beginnen.

     node lauf.mjs --profil NAME [--ziel 127.0.0.1:3000] [--daten /messdaten] [--ausgabe DATEI]
                   [--zeitgrenze 900] [--bezug-ms EPOCH_MS]

   Profile (je ein JSON je Lauf auf stdout und, mit --ausgabe, angehängt an die Datei):
     start      Zeit bis /gesund antwortet (ab Programmstart; mit --bezug-ms ab diesem Zeitpunkt, z. B. docker run)
     ruhe       [--sekunden 30] /gesund-Antwortzeiten im Leerlauf und Zustand der Antwort
     lesen      [--abrufe 12] [--stufen 1,2,4] Plan öffnen: GET /api/bestand (Leitung), je Stufe gleichzeitig
     plan       [--teilput 20] [--parallel 5] Planänderung: POST /api/bestand/teile (nur mit Teilspeicherung)
     stempeln   [--parallel 50] [--wellen 2] [--laeufe 3] gleichzeitige Stempel, danach Gegenprobe gegen den Bestand
     abschluss  --aktion abschliessen|wiederoeffnen|lohnexport|korrektur-beginnen|korrektur-freigeben|korrektur-verwerfen|feed
                [--parallel 1] eine Abschlussaktion (Saat mit passendem --abschluss)
     gemischt   [--stufen 1,2,4,8] [--stufendauer 20] [--denkpause 200] [--abbruch-p95 5000] Anwendermix mit Stufen
     widerruf   [--sekunden 100] [--takt-ms 100] Beobachtung des Leerlaufs über mehrere 30-s-Takte: Antwortzeit-
                Spitzen von /gesund (Schleifenstillstand) und Zustandsmeldung

   Abbruch (Exitcode 3, Meldung ABBRUCH): Zeitgrenze, mehr als --max-fehler (Vorgabe 0.25) Verbindungsfehler/5xx außer
   503/429 je Stufe, Antwortzeit über --abbruch-p95 in einer Stufe (die Stufe wird gewertet, danach keine höhere).
   503/429 sind die Bremsen des Produkts und werden gezählt, nicht als Fehler gewertet.
   Exitcode 1: eine Gegenprobe schlug fehl (`befunde`), 2: Aufruf.
   ========================================================================== */
import { randomUUID } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL, fileURLToPath } from "node:url";
import { anfrageFuer, argumente, monatPlus, perzentil, runden, schlafen, zaehlen } from "./gemeinsam.mjs";

const { wert } = argumente(process.argv.slice(2));
const PROFIL = wert("--profil", "");
const ZIEL = wert("--ziel", "127.0.0.1:3000");
const DATEN = path.resolve(wert("--daten", "/messdaten"));
const AUSGABE = wert("--ausgabe", "");
const ZEITGRENZE = Number(wert("--zeitgrenze", 900));
const BEZUG = Number(wert("--bezug-ms", 0)) || null;
const MAX_FEHLER = Number(wert("--max-fehler", 0.25));
const PROFILE = ["start", "ruhe", "lesen", "plan", "stempeln", "abschluss", "gemischt", "widerruf"];
const [host, portText] = ZIEL.split(":");
if (!PROFILE.includes(PROFIL) || host !== "127.0.0.1" || !/^[0-9]{2,5}$/.test(portText || "") || !(ZEITGRENZE > 0)) {
  console.error(`Aufruf: lauf.mjs --profil ${PROFILE.join("|")} [--ziel 127.0.0.1:PORT] [--daten DIR] [--ausgabe DATEI] [--zeitgrenze SEK] [--bezug-ms MS]`);
  process.exit(2);
}
const anfrage = anfrageFuer(host, Number(portText));
const t00 = performance.now();
const befunde = [];
const befund = (t) => befunde.push(t);

/* Harte Zeitgrenze für den ganzen Lauf. */
const uhr = setTimeout(() => { console.log(JSON.stringify({ profil: PROFIL, abbruch: `Zeitgrenze ${ZEITGRENZE} s` })); process.exit(3); }, ZEITGRENZE * 1000);
uhr.unref();

const wartenAufGesund = async (maxSek = 120) => {
  const ende = performance.now() + maxSek * 1000;
  while (performance.now() < ende) {
    const r = await anfrage("/gesund", { zeitgrenzeMs: 3000 });
    if (r.status === 200) return { ok: true, status: 200, daten: r.daten };
    await schlafen(50);
  }
  return { ok: false };
};

/** /gesund im Takt, bis `stopp()` wahr wird. */
function pulsen(takt = 50) {
  const ms = []; let laeuft = true, nicht200 = 0;
  const lauf = (async () => { while (laeuft) { const r = await anfrage("/gesund", { zeitgrenzeMs: 10000 }); ms.push(r.ms); if (r.status !== 200) nicht200++; await schlafen(takt); } })();
  return { async stopp() { laeuft = false; await lauf; return { n: ms.length, p50: runden(perzentil(ms, 0.5)), p95: runden(perzentil(ms, 0.95)), max: runden(perzentil(ms, 1)), nicht200 }; } };
}
const kennzahlen = (ms) => ({ n: ms.length, p50: runden(perzentil(ms, 0.5)), p95: runden(perzentil(ms, 0.95)), max: runden(perzentil(ms, 1)) });
const stati = (r) => zaehlen(r.map((x) => `${x.status}${x.daten && x.daten.code ? ` ${x.daten.code}` : ""}`));
const fehlerQuote = (r) => (r.length ? r.filter((x) => typeof x.status !== "number" || (x.status >= 500 && x.status !== 503)).length / r.length : 0);

const ausgeben = async (obj) => {
  const zeile = JSON.stringify({ profil: PROFIL, zeit: new Date().toISOString(), dauerS: runden((performance.now() - t00) / 1000, 1), ...obj, ...(befunde.length ? { befunde } : {}) });
  console.log(zeile);
  if (AUSGABE) await appendFile(AUSGABE, `${zeile}\n`);
};

if (PROFIL === "start") {
  const g = await wartenAufGesund(Number(wert("--warten", 120)));
  const jetzt = Date.now();
  await ausgeben({ gesund: g.ok, bisGesundMs: runden(performance.now() - t00), seitBezugMs: BEZUG ? jetzt - BEZUG : null, antwort: g.daten ? Object.keys(g.daten).slice(0, 12) : null });
  process.exit(g.ok ? 0 : 3);
}

/* Alle weiteren Profile brauchen den Saatstand. */
const T = JSON.parse(await readFile(path.join(DATEN, "tokens.json"), "utf8"));
const g0 = await wartenAufGesund(Number(wert("--warten", 120)));
if (!g0.ok) { await ausgeben({ abbruch: "Server antwortet nicht auf /gesund" }); process.exit(3); }
const kit = path.dirname(fileURLToPath(import.meta.url));
const { LAUFEND } = await import(pathToFileURL(path.join(kit, "..", "wp48-messung.mjs")).href);
const bestandLesen = (token = T.leitung.token) => anfrage("/api/bestand", { token });
const stempel = (s, art, id) => anfrage("/api/stempeln", { methode: "POST", token: s.token, rumpf: { art, lat: T.ort.lat, lon: T.ort.lon, accuracy: 20, clientEventId: id } });
const ma = T.mitarbeiter;

/** Stufenweise gleichzeitig: `n` gleichzeitige Aufrufe von f(i), `runden` Mal hintereinander. */
async function stufe(n, f, runden_ = 1) {
  const alle = [];
  for (let k = 0; k < runden_; k++) alle.push(...await Promise.all(Array.from({ length: n }, (_, i) => f(i, k))));
  return alle;
}

/* ------------------------------------------------------------------ ruhe */
if (PROFIL === "ruhe") {
  const p = pulsen(250);
  await schlafen(Number(wert("--sekunden", 30)) * 1000);
  await ausgeben({ gesund: await p.stopp(), zustand: g0.daten ? { status: g0.daten.status ?? null, pruefungen: Object.keys(g0.daten.pruefungen || g0.daten.checks || {}).length } : null });
}

/* ----------------------------------------------------------------- lesen */
if (PROFIL === "lesen") {
  const stufen = wert("--stufen", "1,2,4").split(",").map(Number);
  const abrufe = Number(wert("--abrufe", 12));
  await bestandLesen(); // Vorlauf, nicht gewertet
  const je = [];
  for (const n of stufen) {
    const p = pulsen();
    const r = await stufe(n, () => bestandLesen(), Math.max(1, Math.ceil(abrufe / n)));
    const ok = r.filter((x) => x.status === 200);
    const personen = ok[0]?.daten?.bestand?.mandanten?.[0]?.personen?.length;
    if (ok.length && personen !== T.personenZahl) befund(`Lesen (${n} gleichzeitig): Personen ${personen} statt ${T.personenZahl}`);
    const fq = fehlerQuote(r);
    je.push({ gleichzeitig: n, status: stati(r), antwortMB: runden((ok[0]?.bytes || 0) / 1048576, 1), ms: kennzahlen(ok.map((x) => x.ms)), gesund: await p.stopp(), fehlerQuote: runden(fq, 2) });
    if (fq > MAX_FEHLER) { befund(`Abbruch: Fehlerquote ${runden(fq, 2)} bei ${n} gleichzeitig`); break; }
  }
  await ausgeben({ stufen: je });
}

/* ------------------------------------------------------------------ plan */
if (PROFIL === "plan") {
  const g = await bestandLesen();
  const m = g.daten?.bestand?.mandanten?.[0];
  if (g.status !== 200 || !m) { await ausgeben({ nichtMessbar: `Lesen ${g.status}` }); process.exit(0); }
  const epoche = g.daten.teile && g.daten.teile.epoche;
  const teil = (k, alt, neu) => anfrage("/api/bestand/teile", { methode: "POST", token: T.leitung.token, rumpf: { format: 1, epoche, zellen: [{ feld: "abweichungen", k, alt, neu }] } });
  const gut = [];
  const monat = monatPlus(LAUFEND, 2);
  for (let i = 1; i < m.personen.length && gut.length < Number(wert("--parallel", 5)); i++) for (let t = 10; t < 28; t++) {
    const k = `p${i + 1}|${monat}-${t}`;
    if (m.abweichungen[k] !== undefined) continue;
    const r = await teil(k, null, "F");
    if (r.status === 404) { await ausgeben({ nichtMessbar: "Teilweg ausgeschaltet (404): CENTRIC_TEILSPEICHERUNG nicht gesetzt" }); process.exit(0); }
    if (r.status !== 200) continue;
    await teil(k, "F", null); gut.push(k); break;
  }
  if (!gut.length) { await ausgeben({ nichtMessbar: "keine freie Zelle gefunden" }); process.exit(0); }
  const p = pulsen();
  const ms = [], st = [];
  for (let i = 0; i < Number(wert("--teilput", 20)); i++) { const r = await teil(gut[0], i % 2 ? "F" : null, i % 2 ? null : "F"); ms.push(r.ms); st.push(r); }
  const par = await Promise.all(gut.map((k) => teil(k, null, "F")));
  for (const k of gut) await teil(k, "F", null);
  await ausgeben({ einzeln: { status: stati(st), ms: kennzahlen(ms) }, gleichzeitig: { n: gut.length, status: stati(par), ms: kennzahlen(par.map((x) => x.ms)) }, gesund: await p.stopp() });
}

/* -------------------------------------------------------------- stempeln */
if (PROFIL === "stempeln") {
  const P = Math.min(Number(wert("--parallel", 50)), ma.length);
  const wellen = Number(wert("--wellen", 2));
  const laeufe = Number(wert("--laeufe", 3));
  const je = [];
  for (let l = 1; l <= laeufe; l++) {
    const p = pulsen(25);
    const ids = new Map();
    const alle = [];
    const dauern = [];
    for (let w = 1; w <= wellen; w++) {
      const art = w === 1 ? "start" : "ende";
      const t0 = performance.now();
      const r = await Promise.all(ma.slice(0, P).map((s) => { const id = randomUUID(); const k = `${art}:${s.person}`; ids.set(k, id); return stempel(s, art, id).then((x) => ({ ...x, person: s.person, art, id })); }));
      dauern.push(runden(performance.now() - t0));
      alle.push(...r);
    }
    /* Gegenprobe: was als 200 gemeldet wurde, steht im Bestand (nichts verloren, nichts falsch gemeldet). */
    const g = await bestandLesen();
    let gespeichert = null, falscherErfolg = null;
    const st = g.daten?.bestand?.mandanten?.[0]?.einstempeln;
    if (g.status === 200 && st) {
      const feld = { start: "ereignisStart", ende: "ereignisEnde" };
      const steht = (r) => Object.entries(st).some(([k, e]) => k.startsWith(`${r.person}|`) && [e, e && e.abschnitt2].some((x) => x && x[feld[r.art]] === r.id));
      gespeichert = alle.filter(steht).length;
      falscherErfolg = alle.filter((r) => r.status === 200 && !steht(r)).length;
      if (falscherErfolg) befund(`Lauf ${l}: ${falscherErfolg} Stempel mit 200 gemeldet, im Bestand nicht gefunden`);
    }
    const fq = fehlerQuote(alle);
    je.push({ lauf: l, parallel: P, status: stati(alle), wellenMs: dauern, ms: kennzahlen(alle.map((x) => x.ms)), gespeichert, falscherErfolg, gesund: await p.stopp(), fehlerQuote: runden(fq, 2) });
    if (fq > MAX_FEHLER) { befund(`Abbruch: Fehlerquote ${runden(fq, 2)} im Lauf ${l}`); break; }
  }
  await ausgeben({ laeufe: je });
}

/* ------------------------------------------------------------- abschluss */
if (PROFIL === "abschluss") {
  const aktion = wert("--aktion", "");
  const AKTIONEN = ["abschliessen", "wiederoeffnen", "lohnexport", "korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen", "feed"];
  if (!AKTIONEN.includes(aktion)) { console.error(`lauf.mjs: --aktion ${AKTIONEN.join("|")}`); process.exit(2); }
  const rumpf = { trotzVormonat: true, vormonatKategorie: "sonstiges", vormonatGrund: "Messung: Vormonate offen", aktion, monat: T.meta.monat, grund: "Messung: Abschlussaktion",
    trotzPrueffaellen: true, ...(aktion === "korrektur-beginnen" ? { anlass: "fehler" } : {}), ...(aktion === "lohnexport" && T.meta.exportRumpf ? T.meta.exportRumpf : {}) };
  const vorher = await bestandLesen();
  const p = pulsen();
  const eine = async () => {
    if (aktion === "feed") return anfrage(`/kalender/feed/${T.feedGeheim}.ics`);
    const token = aktion === "korrektur-freigeben" ? T.leitung2.token : T.leitung.token;
    let r = await anfrage("/api/monatsabschluss", { methode: "POST", token, rumpf });
    if (aktion === "korrektur-freigeben" && r.daten?.differenz?.abdruck)
      r = await anfrage("/api/monatsabschluss", { methode: "POST", token, rumpf: { ...rumpf, differenz: r.daten.differenz.abdruck } });
    return r;
  };
  const r = await Promise.all(Array.from({ length: Number(wert("--parallel", 1)) }, eine));
  const nachher = await bestandLesen();
  await ausgeben({ aktion, parallel: r.length, vorherLesen: vorher.status, status: stati(r), ms: kennzahlen(r.map((x) => x.ms)), antwortKB: runden((r[0]?.bytes || 0) / 1024, 1),
    nachherLesen: nachher.status, gesund: await p.stopp() });
}

/* -------------------------------------------------------------- gemischt */
if (PROFIL === "gemischt") {
  const stufen = wert("--stufen", "1,2,4,8").split(",").map(Number);
  const dauerMs = Number(wert("--stufendauer", 20)) * 1000, denk = Number(wert("--denkpause", 200)), grenze = Number(wert("--abbruch-p95", 5000));
  const g = await bestandLesen();
  const epoche = g.daten?.teile && g.daten.teile.epoche;
  const m = g.daten?.bestand?.mandanten?.[0];
  const planZelle = epoche && m ? (() => { for (let i = 1; i < m.personen.length; i++) { const k = `p${i + 1}|${monatPlus(LAUFEND, 2)}-12`; if (m.abweichungen[k] === undefined) return k; } return null; })() : null;
  const je = [];
  let stempelWechsel = 0;
  for (const n of stufen) {
    const p = pulsen();
    const proArt = { lesen: [], stempeln: [], plan: [], feed: [] }, alle = [];
    const ende = performance.now() + dauerMs;
    const nutzer = async (nr) => {
      const s = ma[nr % ma.length];
      let art = "start", z = nr;
      while (performance.now() < ende) {
        z++;
        const w = z % 10;  /* 40 % Stempeln, 30 % Lesen, 20 % Plan, 10 % Kalenderzugang */
        let r, name;
        if (w < 4) { name = "stempeln"; r = await stempel(s, art, randomUUID()); if (r.status === 200) art = art === "start" ? "ende" : "start"; else if (r.daten?.code === "STEMPEL_SCHON_EINGESTEMPELT") art = "ende"; else if (r.daten?.code === "STEMPEL_SCHON_AUSGESTEMPELT") art = "start"; }
        else if (w < 7) { name = "lesen"; r = await bestandLesen(); }
        else if (w < 9 && planZelle) { name = "plan"; stempelWechsel++; r = await anfrage("/api/bestand/teile", { methode: "POST", token: T.leitung.token,
          rumpf: { format: 1, epoche, zellen: [{ feld: "abweichungen", k: planZelle, alt: stempelWechsel % 2 ? null : "F", neu: stempelWechsel % 2 ? "F" : null }] } }); }
        else { name = "feed"; r = await anfrage(`/kalender/feed/${T.feedGeheim}.ics`); }
        proArt[name].push(r.ms); alle.push({ ...r, name });
        await schlafen(denk);
      }
    };
    const t0 = performance.now();
    await Promise.all(Array.from({ length: n }, (_, i) => nutzer(i)));
    const sek = (performance.now() - t0) / 1000;
    const fq = fehlerQuote(alle);
    const gesamtP95 = perzentil(alle.filter((x) => x.status === 200).map((x) => x.ms), 0.95);
    je.push({ nutzer: n, anfragenJeSek: runden(alle.length / sek, 1), status: stati(alle), jeArt: Object.fromEntries(Object.entries(proArt).map(([k, v]) => [k, kennzahlen(v)])), gesund: await p.stopp(), fehlerQuote: runden(fq, 2) });
    if (fq > MAX_FEHLER) { befund(`Abbruch: Fehlerquote ${runden(fq, 2)} bei ${n} Nutzern`); break; }
    if (gesamtP95 !== null && gesamtP95 > grenze) { je[je.length - 1].grenze = `p95 ${runden(gesamtP95)} ms über ${grenze} ms: keine höhere Stufe`; break; }
  }
  await ausgeben({ stufen: je });
}

/* --------------------------------------------------------------- widerruf */
if (PROFIL === "widerruf") {
  const takt = Number(wert("--takt-ms", 100));
  const sekunden = Number(wert("--sekunden", 100));
  const ms = [], spitzen = [];
  const t0 = performance.now();
  let letzteDaten = g0.daten;
  while (performance.now() - t0 < sekunden * 1000) {
    const r = await anfrage("/gesund", { zeitgrenzeMs: 15000 });
    ms.push(r.ms);
    if (r.ms > 250) spitzen.push({ beiS: runden((performance.now() - t0) / 1000, 1), ms: runden(r.ms) });
    if (r.daten) letzteDaten = r.daten;
    await schlafen(takt);
  }
  const l = letzteDaten || {};
  const meldungen = JSON.stringify(l).match(/widerruf[^"]{0,80}/gi) || [];
  await ausgeben({ gesund: kennzahlen(ms), spitzenUeber250ms: spitzen.slice(0, 40), spitzenZahl: spitzen.length, meldungen: [...new Set(meldungen)].slice(0, 6) });
}

clearTimeout(uhr);
if (befunde.length) process.exitCode = befunde.some((b) => b.startsWith("Abbruch")) ? 3 : 1;
process.exit(process.exitCode || 0);
