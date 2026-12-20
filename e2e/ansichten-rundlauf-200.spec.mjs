/* Rundlauf über ALLE Navigationsansichten mit dem synthetischen Pflegebetrieb (200 Personen, werkzeug/pflegebetrieb-synthetisch.mjs).
   Zweck: Abstürze, Konsolenfehler, leere oder falsche Ansichten, Überläufe und extreme Ladezeiten in Funktionen finden, die im Betrieb aktiv
   sind, im Browser aber noch nie belegt wurden. Nur lesend: je Ansicht wird geöffnet und gemessen, nichts gespeichert (Wegwerfdaten).

   Nicht Teil der Sammelketten und der Suite: ohne E2E_RUNDLAUF_200=1 wird die Datei übersprungen. Aufruf (isoliert, Loopback):
     npm run pruefung:ansichten-rundlauf          (werkzeug/isoliert.sh, e2e/ansichten-rundlauf-lauf.mjs, playwright.rundlauf.config.mjs)
   Die Spec startet einen eigenen Wegwerfserver (kein globalSetup) mit den Produktivschaltern der Betreiberfreigabe und einer festen Uhr
   (Server und Browser: Donnerstag 2026-12-17, 10:00 Berlin), baut die Oberfläche selbst (oder nimmt E2E_DIST) und legt Sitzungen je Rolle an.

   Je Rolle (Leitung, Planung, Schichtverantwortung, Beschäftigte, Betriebsrat) werden alle Ansichten aus BEREICHE (src/app/navigation.js) geöffnet,
   die der Zugang sieht: Bereichsreiter, dann Reiter „Ansichten in …“. Beschäftigte zusätzlich am Telefon (390 x 844): Heute, Mein Plan,
   Anliegen (Anträge, Tauschbörse), Mehr und die lesenden Blätter aus „Mehr“. Je Ansicht:
     - kein Seitenfehler, kein console.error, keine Antwort >= 400 außer den ausdrücklich erwarteten (AUS_ANTWORTEN: Funktion aus),
     - kein waagrechtes Scrollen der Seite, kein Überlauf des Inhaltsbereichs, nichts Bedienbares über dem Fensterrand, kein beschnittener Text,
     - sichtbarer Inhalt (keine leere Fläche, keine Absturzgrenze „Da ist etwas schiefgegangen“, keine Fehlerkarte, kein „NaN“/„undefined“),
     - Zeit bis bedienbar (Klick bis Ansichtswechsel und zwei Bildläufe); über 4 s wird gemeldet (Spalte „langsam“), über 10 s schlägt der Test fehl.
   Ergebnis: Tabelle Ansicht x Rolle am Ende (Konsole; mit E2E_RUNDLAUF_AUSGABE=<Datei> zusätzlich JSON). */
import { test, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { pflegebetriebBauen } from "../werkzeug/pflegebetrieb-synthetisch.mjs";
import { BEREICHE } from "../src/app/navigation.js";
import { UHR_VERSATZ_VAR, uhrVersetzen } from "./zeitbasis.mjs";
import { telefonMessen, zielGroesseBewerten } from "./telefon-messung.mjs";
import { createRequire } from "node:module";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = process.env.E2E_RUNDLAUF_200 === "1";
const PORT = Number(process.env.E2E_RUNDLAUF_PORT || 3927);
const BASIS = `http://127.0.0.1:${PORT}`;
const RAUM = "pflege-200";
const FESTE_ZEIT = "2026-12-17T09:00:00.000Z";   // zeit-ok: feste Uhr des Laufs, passt zum Standardtag des synthetischen Betriebs
const STRENG = process.env.E2E_RUNDLAUF_STRENG === "1";   // Telefonprüfung: zusätzlich Ziele unter 24 px, Tippziele unter 44 px, Kontrast (axe), gekürzter Text
const LANGSAM_MS = 4000;
const GRENZE_MS = 10000;

/** Schalter der Produktion (docs/acc45/PRODUKTIV-SCHALTER-1217.md, „aktivieren“): genau „true“, Hilfe-Assistent mit „suche“. */
const SCHALTER = ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_IMPORT_AKTIV", "CENTRIC_SCHICHTMODELL_PFLEGE",
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_VERTRETUNG_ART", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_PLAN_NACHTRAG", "CENTRIC_VERTRETUNG_AGGREGIERT",
  "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG"];

/** Antworten >= 400, die die Oberfläche beim Öffnen auslöst und der Server bewusst so beantwortet (Funktion aus oder Rolle ohne Recht):
    reine Zustandsabfragen, keine Fehler. Alles andere zählt als Befund. */
const AUS_ANTWORTEN = Object.freeze([
  ["GET /starten/modus", 403],                    // Selbststart ist gesperrt (Selbstregistrierung aus)
  ["GET /api/nachrichtenwerkstatt/status", 404],  // Funktion aus
  ["GET /api/gutachten/status", 404],             // Funktion aus
  ["GET /api/governance", 404],                   // Funktion aus
  ["GET /api/registrierung/angebot", 404],        // Selbstregistrierung aus
  ["GET /api/vertragsunterlagen", 404],           // Funktion aus
  ["GET /api/selbstbuchung", 404],                // Buchungen gesperrt
  ["GET /kalender/umstellung", 404],              // Funktion aus
]);

/** Meldungen der Konsole, die kein Fehler der Anwendung sind: bisher keine. */
const KONSOLE_ERLAUBT = Object.freeze([]);

const ergebnisse = [];      // { rolle, flaeche, bereich, id, label, status, ms, hinweis[] }
const befunde = [];
let wegwerf = null, srv = null, srvLog = "";
let tokens = {};

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

async function bauen(ziel) {
  if (process.env.E2E_DIST) return path.resolve(process.env.E2E_DIST);
  const dist = path.join(ziel, "bau");
  execFileSync(process.execPath, [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"],
    { cwd: WURZEL, stdio: "ignore" });
  return dist;
}

/** Anträge, Tauschgesuche, Aushänge und Mitteilungen, die der Bestand des Pflegebetriebs nicht mitbringt (er hat keine offenen Vorgänge): ohne sie zeigten
    Anträge, Tauschbörse, Schwarzes Brett und Mitteilungen nur leere Zustände. Gleiche Form wie die Aktionen der Oberfläche (src/app/aktionen/). */
function betriebsleben(M) {
  const heute = M.seedMarke.heute;
  const tag = (n) => new Date(Date.parse(`${heute}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const erstellt = "16.12.2026, 08:15:00";
  const schicht = M.personen.filter((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
  M.anfragen = [];
  schicht.slice(10, 28).forEach((p, i) => M.anfragen.push({ id: `rl-u${i}`, personId: p.id, status: "offen", erstellt, antwort: "", art: i % 3 ? "urlaub" : "sonderurlaub",
    von: tag(30 + i), bis: tag(34 + i), text: i % 2 ? "Familienfeier" : "" }));
  const eigene = schicht.find((p) => p.id === "MIT003");
  M.anfragen.push({ id: "rl-e1", personId: eigene.id, status: "genehmigt", erstellt, antwort: "Viel Erholung", entschieden: erstellt, durch: "Testplanung Pflegedienstleitung",
    art: "urlaub", von: tag(50), bis: tag(54), text: "" },
  { id: "rl-e2", personId: eigene.id, status: "abgelehnt", erstellt, antwort: "In dem Zeitraum sind schon drei im Urlaub", entschieden: erstellt, durch: "Testplanung Pflegedienstleitung",
    art: "urlaub", von: tag(8), bis: tag(10), text: "" });
  let g = 0;
  for (const p of schicht.slice(40, 120)) {
    for (let d = 2; d < 12 && g < 8; d++) {
      const dienst = M.abweichungen[`${p.id}|${tag(d)}`];
      if (!dienst || dienst === "R") continue;
      M.anfragen.push({ id: `rl-t${g}`, personId: p.id, typ: "tausch", status: "offen", partnerId: null, interessenten: [], von: tag(d), bis: tag(d), text: "", erstellt, dienstId: dienst });
      g++; break;
    }
  }
  /* Die beiden Module des Pflegepakets sind im Betrieb eingeschaltet (Bereichsplan, Pflegequalifikationen): sonst bleiben die Ansichten „Branchenmodule“ unsichtbar. */
  const an = { an: true, eingeschaltetAm: tag(-30), geaendertAm: `${tag(-30)}T00:00:00.000Z`, geaendertVon: "Rundlauf" };
  M.einstellungen.branchenmodule = { bereichsplan: { ...an }, pflegequal: { ...an } };
  const q = Object.fromEntries(M.qualifikationen.map((x) => [x.kurz, x.id]));
  M.pflegeNiveaus = [{ id: "pn1", name: "Pflegefachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: [q.PFK] },
    { id: "pn2", name: "Pflegeassistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: [q.PA] },
    { id: "pn3", name: "Betreuungskräfte § 43b SGB XI", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: [q.BK] }];
  for (const e of M.einheiten) if (!e.pool) e.bereiche = [{ id: `${e.id}-n`, name: "Flur Nord", soll: { F: 2, S: 1 } }, { id: `${e.id}-s`, name: "Flur Süd", soll: { F: 1, S: 1 } }];
  M.aushang = [{ id: "rl-a1", titel: "Brandschutzübung", text: "Übung am Montag um 14 Uhr im Erdgeschoss.", wichtig: true, bis: tag(10), von: "Testleitung Heim", zeit: erstellt },
    { id: "rl-a2", titel: "Dienstkleidung", text: "Neue Kittel liegen im Dienstzimmer bereit.", wichtig: false, bis: null, von: "Testleitung Heim", zeit: erstellt }];
  M.nachrichten = ["MIT003", "MIT016", "LEI001", "PLA001"].flatMap((pid, i) => [0, 1, 2].map((k) => ({ id: `rl-n${i}${k}`, personId: pid, art: k ? "planFreigegeben" : "antragEntschieden",
    titel: k ? "Dienstplan Dezember 2026 freigegeben" : "Antrag entschieden", text: k ? "Der Plan ist ab sofort verbindlich." : "Dein Antrag wurde genehmigt.", ziel: "meine",
    zeit: erstellt, erstellt: "2026-12-16T07:15:00.000Z", gelesen: k === 2, dringend: false })));
}

async function umgebungStarten() {
  wegwerf = await mkdtemp(path.join(tmpdir(), "rundlauf200-"));
  const daten = path.join(wegwerf, "data"), zustand = path.join(wegwerf, "zustand");
  await mkdir(daten, { recursive: true }); await mkdir(zustand, { recursive: true });
  const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-rundlauf-0123456789", CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand };
  Object.assign(process.env, env0);
  const versatz = Date.parse(FESTE_ZEIT) - Date.now();
  process.env[UHR_VERSATZ_VAR] = String(versatz);
  const dist = await bauen(wegwerf);
  const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
  const { bestandSchreiben } = await imp("server/lib/bestand.mjs");
  const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
  const { getStore } = await imp("server/lib/ablage.mjs");
  const sb = pflegebetriebBauen({ n: 200, raum: RAUM, verlaufMonate: 2 });
  const M = sb.mandant;
  betriebsleben(M);
  await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), RAUM, sb.bestand, { durch: "Rundlauf" });
  const sitzung = async (id) => {
    const p = M.personen.find((x) => x.id === id);
    return (await sitzungAnlegen({ bestand: RAUM, name: `S ${id}`, rolle: p.rolle, person: id, betrieb: 0, mandantId: M.id,
      einheit: p.rolle === "leitung" ? null : p.bereich }, 6 * 3600 * 1000, { jetzt: () => Date.now() + versatz })).token;
  };
  tokens = { leitung: await sitzung("LEI001"), planung: await sitzung("PLA001"), schichtverantwortung: await sitzung("SVA001"),
    betriebsrat: await sitzung("BRA001"), beschaeftigte: await sitzung("MIT003"), springer: await sitzung("MIT016") };
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
    CENTRIC_ADMIN: "rundlauf-admin-0123456789012345678901", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_STATIK: dist, [UHR_VERSATZ_VAR]: String(versatz), ...Object.fromEntries(SCHALTER.map((n) => [n, "true"])), CENTRIC_HILFE_ASSISTENT: "suche" };
  srv = spawn(process.execPath, ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "ignore", "pipe"] });
  srv.stderr.on("data", (d) => { srvLog = (srvLog + d).slice(-4000); });
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(`${BASIS}/gesund`)).ok) return; } catch { /* noch nicht da */ }
    if (srv.exitCode !== null) break;
    await warte(100);
  }
  throw new Error(`Server startet nicht: ${srvLog.slice(-500)}`);
}

async function umgebungBeenden() {
  if (srv && srv.exitCode === null) { srv.kill(); await new Promise((r) => (srv.exitCode !== null ? r() : srv.once("exit", r))); }
  if (wegwerf) await rm(wegwerf, { recursive: true, force: true }).catch(() => {});
}

/* ------------------------------------------------------------------------------------------------------------ Sammler */
function sammler(page) {
  const s = { fehler: [], antworten: [] };
  page.on("pageerror", (e) => s.fehler.push(`Seitenfehler: ${String(e && e.message).slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/^Failed to load resource/.test(t)) return;       // die Antwort selbst prüft der Antwort-Sammler (mit Pfad und Status)
    if (KONSOLE_ERLAUBT.some((x) => x.test(t))) return;
    s.fehler.push(`console.error: ${t.slice(0, 200)}`);
  });
  page.on("requestfailed", (r) => { const t = r.failure() ? r.failure().errorText : ""; if (!/ERR_ABORTED/.test(t)) s.fehler.push(`Netz: ${r.method()} ${new URL(r.url()).pathname} ${t}`); });
  page.on("response", (r) => {
    if (r.status() < 400) return;
    const k = `${r.request().method()} ${new URL(r.url()).pathname}`;
    if (!AUS_ANTWORTEN.some(([p, st]) => p === k && st === r.status())) s.fehler.push(`Antwort ${r.status()}: ${k}`);
  });
  return s;
}
/** Nimmt die seit dem letzten Aufruf gesammelten Fehler heraus. */
const leeren = (s) => s.fehler.splice(0, s.fehler.length);

/* ------------------------------------------------------------------------------------------------------------ Prüfung */
/** Zustand der geöffneten Ansicht (läuft in der Seite). */
function zustandLesen(wurzel) {
  const doc = document.documentElement;
  const haupt = document.querySelector(wurzel);
  const text = haupt ? (haupt.innerText || "") : "";
  const sichtbar = !!haupt && haupt.getBoundingClientRect().height > 40;
  const ueb = doc.scrollWidth - doc.clientWidth;
  const hauptUeb = haupt ? haupt.scrollWidth - haupt.clientWidth : 0;
  const kopf = haupt && haupt.querySelector("h1, h2, h3");
  const alarm = [...document.querySelectorAll(`${wurzel} [role="alert"]`)].map((e) => (e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 120));
  return { textLaenge: text.trim().length, sichtbar, ueberlauf: ueb, hauptUeberlauf: hauptUeb, ueberschrift: kopf ? (kopf.innerText || "").trim().slice(0, 60) : "",
    absturz: /Da ist etwas schiefgegangen/.test(document.body.innerText || ""),
    muell: [...text.matchAll(/\bNaN\b|\bundefined\b|\[object Object\]|Invalid Date|\bInfinity\b/g)].slice(0, 3)
      .map((m) => text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20).replace(/\s+/g, " ")),
    alarm, knoten: document.getElementsByTagName("*").length };
}

/** Prüft die geöffnete Ansicht und trägt sie ein. `ms`: Zeit bis bedienbar. */
async function pruefen(page, s, { rolle, flaeche, bereich, id, label, ms, wartenAuf, wurzel }) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(200);
  const z = await page.evaluate(zustandLesen, wurzel || "main");
  /* Zur Sichtprüfung von Hand: E2E_RUNDLAUF_BILDER=<Ordner> legt je Ansicht ein Bild ab (aus; die Zugangscodes der Suite spielen hier keine Rolle, es gibt keine). */
  if (process.env.E2E_RUNDLAUF_BILDER) {
    const hoehe = STRENG ? await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 2400)) : 0;
    await page.screenshot({ path: path.join(process.env.E2E_RUNDLAUF_BILDER, `${rolle}-${flaeche}-${id}.png`.replace(/[^\wäöüÄÖÜß.-]+/g, "_")),
      ...(STRENG && hoehe ? { fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize().width, height: hoehe } } : {}) }).catch(() => {});
  }
  const hinweise = [];
  const fehler = leeren(s);
  fehler.forEach((f) => hinweise.push(f));
  if (z.absturz) hinweise.push("Absturzgrenze „Da ist etwas schiefgegangen“");
  if (!z.sichtbar || z.textLaenge < wartenAuf.mind) hinweise.push(`leere Fläche (${z.textLaenge} Zeichen)`);
  if (z.ueberlauf > 0) hinweise.push(`Seite scrollt waagrecht (+${z.ueberlauf} px)`);
  if (z.hauptUeberlauf > 1) hinweise.push(`Inhaltsbereich läuft über (+${z.hauptUeberlauf} px)`);
  /* Messfunktion der Telefonmessung (e2e/telefon-messung.mjs): bedienbare Elemente über dem Fensterrand und beschnittener Text, auch am Rechner. */
  const mess = await page.evaluate(telefonMessen);
  if (mess.ausserhalb.length) hinweise.push(`über dem Fensterrand (${mess.ausserhalb.length}): ${mess.ausserhalb.slice(0, 3).join(" | ")}`);
  if (mess.abgeschnitten.length) hinweise.push(`Text beschnitten (${mess.abgeschnitten.length}): ${mess.abgeschnitten.slice(0, 3).join(" | ")}`);
  /* Telefonprüfung (nur mit E2E_RUNDLAUF_STRENG=1): Ziele unter 24 px (WCAG 2.5.8), Schaltflächen und Eingaben unter 44 px Höhe (Daumen), gekürzter Text ohne Volltext, Kontrast. */
  let klein44 = [];
  if (STRENG) {
    const zk = zielGroesseBewerten(mess.ziele);
    if (zk.length) hinweise.push(`Ziele unter 24 px (${zk.length}): ${zk.slice(0, 3).join(" | ")}`);
    if (mess.gekuerzt.length) hinweise.push(`Text gekürzt ohne Volltext (${mess.gekuerzt.length}): ${mess.gekuerzt.slice(0, 3).join(" | ")}`);
    if (mess.verdeckt) hinweise.push(`verdeckt: ${mess.verdeckt}`);
    klein44 = mess.ziele.filter((z) => !z.fliesstext && Math.min(z.b, z.h) < 32 || Math.max(z.b, z.h) < 36).map((z) => `${z.name} (${Math.round(z.b)}×${Math.round(z.h)})`);
    const kleineFelder = await page.evaluate(() => [...document.querySelectorAll("main input, main select, main textarea")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.height < 36 && !/checkbox|radio|hidden/.test(e.type) && getComputedStyle(e).visibility !== "hidden"; })
      .map((e) => `${e.tagName.toLowerCase()}[${e.type}] ${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)} ${(e.closest("label") || e.parentElement || {}).textContent ? (e.closest("label") || e.parentElement).textContent.slice(0, 30) : ""}`));
    if (kleineFelder.length) hinweise.push(`Felder unter 36 px (${kleineFelder.length}): ${kleineFelder.slice(0, 3).join(" | ")}`);
    if (klein44.length) hinweise.push(`Tippziel klein (unter 32 px oder unter 36 px lang) (${klein44.length}): ${klein44.slice(0, 4).join(" | ")}`);
    /* Bereiche mit eigenem Querscroll (bewusst und benannt: Region mit Namen und Hinweis, oder unbenannt = Befund). */
    const scroll = await page.evaluate(() => [...document.querySelectorAll("main *, [role=dialog] *")].filter((e) => {
      const o = getComputedStyle(e).overflowX; return (o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth + 1 && e.getBoundingClientRect().height > 0;
    }).map((e) => `${e.className && typeof e.className === "string" ? e.className.split(/\s+/)[0] : e.tagName.toLowerCase()} ${e.scrollWidth}>${e.clientWidth}${e.getAttribute("role") === "region" && e.getAttribute("aria-label") ? ` benannt „${e.getAttribute("aria-label").slice(0, 40)}“` : " UNBENANNT"}`));
    if (scroll.length) hinweise.push(`Querscroll-Bereich (${scroll.length}): ${scroll.slice(0, 4).join(" | ")}`);
    try {
      await page.addScriptTag({ path: createRequire(import.meta.url).resolve("axe-core/axe.min.js") });
      const kontrast = await page.evaluate(async () => { const r = await window.axe.run(document.querySelector("main") || document, { runOnly: ["color-contrast"] }); return r.violations.flatMap((v) => v.nodes.map((n) => (n.any[0] && n.any[0].message || "").slice(0, 110))); });
      if (kontrast.length) hinweise.push(`Kontrast (${kontrast.length}): ${kontrast.slice(0, 2).join(" | ")}`);
    } catch (e) { hinweise.push(`axe nicht lauffähig: ${String(e.message).slice(0, 80)}`); }
  }
  if (z.muell.length) hinweise.push(`Platzhalter im Text: „${z.muell.join("“, „")}“`);
  for (const a of z.alarm) if (/fehler|schiefgegangen|nicht (geladen|möglich|erreichbar)|konnte nicht/i.test(a)) hinweise.push(`Fehlerkarte: ${a}`);
  if (ms === null || ms === undefined) hinweise.push("Ansicht nicht erreicht");
  else if (ms > GRENZE_MS) hinweise.push(`extrem langsam (${Math.round(ms)} ms)`);
  const eintrag = { rolle, flaeche, bereich, id, label, ms: ms === null || ms === undefined ? null : Math.round(ms), knoten: z.knoten, ueberschrift: z.ueberschrift,
    langsam: typeof ms === "number" && ms > LANGSAM_MS, hinweise, status: hinweise.length ? "Befund" : "ok" };
  ergebnisse.push(eintrag);
  if (process.env.E2E_RUNDLAUF_ZEIGEN) console.log(`  ${rolle} ${flaeche} ${bereich}/${label} ${eintrag.ms} ms, ${z.knoten} Knoten, „${z.ueberschrift}“, ${z.textLaenge} Zeichen ${hinweise.length ? "BEFUND " + hinweise.join(" | ") : ""}`);
  if (hinweise.length) befunde.push(`${rolle} / ${flaeche} / ${bereich} > ${label}: ${hinweise.join("; ")}`);
}

/** Klickt `knopf` in der Seite und misst bis zum Ansichtswechsel (data-ansicht des Inhaltsbereichs) und zwei Bildläufen danach; -1: kein Wechsel. */
async function klickMessen(knopf) {
  return knopf.evaluate((el) => new Promise((ok) => {
    const vorher = document.querySelector("main").getAttribute("data-ansicht");
    const t0 = performance.now();
    const stop = setTimeout(() => { mo.disconnect(); ok(-1); }, 20000);
    const mo = new MutationObserver(() => {
      if (document.querySelector("main").getAttribute("data-ansicht") === vorher) return;
      clearTimeout(stop); mo.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => ok(performance.now() - t0)));
    });
    mo.observe(document.body, { attributes: true, childList: true, subtree: true, attributeFilter: ["data-ansicht"] });
    el.click();
  }));
}

const bereichOhneZaehler = (text) => BEREICHE.find((b) => text.trim().startsWith(b.label));

async function kontextOeffnen(browser, token, viewport) {
  const cx = await browser.newContext({ baseURL: BASIS, viewport, hasTouch: viewport.width < 1000, serviceWorkers: "block", reducedMotion: "reduce",
    locale: "de-DE", timezoneId: "Europe/Berlin", bypassCSP: STRENG });
  await cx.addInitScript(uhrVersetzen, Date.parse(FESTE_ZEIT) - Date.now());
  await cx.addInitScript((t) => { try { sessionStorage.setItem("centric:token", t); } catch { /* ohne Speicher */ } }, token);
  const page = await cx.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => d.accept().catch(() => {}));
  return { cx, page };
}

/** Kennung der geöffneten Ansicht aus dem Inhaltsbereich (data-ansicht). */
const aktuelleId = async (page) => (await page.locator("main").getAttribute("data-ansicht")) || "";

/** Schmale Fenster: alle Ansichten über die Seitenleiste („Navigation öffnen“, Gruppen = Bereiche). */
async function seitenleistenRundlauf(page, s, rolle, flaeche, { start } = {}) {
  const links = page.locator("nav[aria-label='Hauptnavigation'] .slink, aside[aria-label='Hauptnavigation'] nav .slink");
  const anzahl = await links.count();
  expect(anzahl, "Seitenleiste mit Ansichten").toBeGreaterThan(0);
  const gesehen = new Set();
  let ersteZeit = start || null;
  for (let i = 0; i < anzahl; i++) {
    const knopf = links.nth(i);
    const aktiv = (await knopf.getAttribute("aria-current")) === "page";
    let ms;
    if (aktiv) ms = ersteZeit ? ersteZeit.ms : 0;
    else {
      leeren(s);
      await page.getByRole("button", { name: "Navigation öffnen" }).click();
      await expect(knopf).toBeVisible();
      ms = await klickMessen(knopf);
    }
    ersteZeit = null;
    const id = await aktuelleId(page);
    const b = BEREICHE.find((x) => x.views.some(([v]) => v === id));
    expect(b, `Die Seitenleiste öffnet die Ansicht „${id}“, die in BEREICHE steht`).toBeTruthy();
    await pruefen(page, s, { rolle, flaeche, bereich: b.label, id, label: b.views.find(([v]) => v === id)[1], ms: ms < 0 ? null : ms, wartenAuf: { mind: 20 } });
    gesehen.add(id);
  }
  return gesehen;
}

/** Rechneransicht: alle Bereiche und alle Ansichten, die der Zugang sieht (Reiter in der Reihenfolge der Kopfzeile). */
async function rechnerRundlauf(page, s, rolle, flaeche, { start } = {}) {
  const bereichsNav = page.getByRole("navigation", { name: "Bereiche" });
  /* Bis 1024 px Breite ersetzt die ausklappbare Seitenleiste die Bereichsreiter der Kopfzeile (App.jsx: nur-breit / nur-schmal). */
  if (!(await bereichsNav.isVisible())) return seitenleistenRundlauf(page, s, rolle, flaeche, { start });
  await expect(bereichsNav).toBeVisible();
  const reiter = await bereichsNav.getByRole("button").allInnerTexts();
  const gesehen = new Set();
  let ersteZeit = start || null;             // Zeit bis zur ersten Ansicht (Laden) bzw. bis zur ersten Ansicht eines Bereichs (Reiterklick)
  for (let i = 0; i < reiter.length; i++) {
    const b = bereichOhneZaehler(reiter[i]);
    expect(b, `Bereichsreiter „${reiter[i]}“ ist in BEREICHE bekannt`).toBeTruthy();
    const pille = bereichsNav.getByRole("button").nth(i);
    if ((await pille.getAttribute("aria-current")) !== "page") {
      leeren(s);
      const ms = await klickMessen(pille);
      ersteZeit = { ms: ms < 0 ? 0 : ms, id: null };
    }
    const unterNav = page.getByRole("navigation", { name: `Ansichten in ${b.label}` });
    await expect(unterNav).toBeVisible();
    const knoepfe = unterNav.getByRole("button");
    const anzahl = await knoepfe.count();
    for (let j = 0; j < anzahl; j++) {
      const knopf = knoepfe.nth(j);
      const text = (await knopf.innerText()).replace(/\s+/g, " ").trim();
      let ms;
      if ((await knopf.getAttribute("aria-current")) === "page") ms = ersteZeit ? ersteZeit.ms : 0;     // die Ansicht, auf die der Bereichsreiter geführt hat
      else { leeren(s); ms = await klickMessen(knopf); }
      ersteZeit = null;
      const id = await aktuelleId(page);
      expect(b.views.some(([v]) => v === id), `Reiter „${text}“ in ${b.label} öffnet die Ansicht „${id}“, die in BEREICHE zu diesem Bereich gehört`).toBe(true);
      const label = b.views.find(([v]) => v === id)[1];
      await pruefen(page, s, { rolle, flaeche, bereich: b.label, id, label, ms: ms < 0 ? null : ms, wartenAuf: { mind: 20 } });
      gesehen.add(id);
    }
  }
  return gesehen;
}

/** Öffnet eine Ansicht der Rechneransicht über Bereichsreiter und Reiter „Ansichten in …“. */
async function ansichtOeffnen(page, bereich, label) {
  if (!(await page.getByRole("navigation", { name: "Bereiche" }).isVisible())) {
    await page.getByRole("button", { name: "Navigation öffnen" }).click();
    await page.locator("aside[aria-label='Hauptnavigation'] nav .slink").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click();
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    return;
  }
  await page.getByRole("navigation", { name: "Bereiche" }).getByRole("button").filter({ hasText: bereich }).first().click();
  await page.getByRole("navigation", { name: `Ansichten in ${bereich}` }).getByRole("button").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click();
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}

/** Beschäftigte öffnen die Rechneransicht über „Mehr“; alle anderen Rollen sind dort schon. */
async function zumRechner(page, rolle) {
  await page.goto("/", { waitUntil: "load" });
  if (rolle === "Beschäftigte") {
    await page.locator(".m-tabs").getByRole("button", { name: /^\s*Mehr/ }).click();
    await page.getByText("Rechneransicht", { exact: true }).click();
  }
  await page.locator("main[aria-label^='Ansicht ']").waitFor({ timeout: 60000 });
}

/** Trägt einen Abruf ein: Zeit bis zum Ergebnis (`erwartet`) und die Prüfung der Fläche. */
async function abruf(page, s, rolle, bereich, label, ausloeser, erwartet) {
  leeren(s);
  const t0 = performance.now();
  await ausloeser();
  const da = await erwartet.waitFor({ timeout: 30000 }).then(() => true, () => false);
  const ms = da ? performance.now() - t0 : null;
  await pruefen(page, s, { rolle, flaeche: "Abruf", bereich, id: label, label, ms, wartenAuf: { mind: 20 } });
}

/* ------------------------------------------------------------------------------------------------------------ Läufe */
test.describe("Ansichten-Rundlauf mit dem synthetischen Pflegebetrieb", () => {
  test.skip(!AN, "nur über npm run pruefung:ansichten-rundlauf (isoliert), nicht Teil der Suite");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  test.beforeAll(async () => { await umgebungStarten(); });
  test.afterAll(async () => { await umgebungBeenden(); await ausgeben(); });

  /* Rechnerfenster: 1280 x 800; mit E2E_RUNDLAUF_FENSTER=1024x768 (oder 768x1024) derselbe Rundlauf in einem schmaleren Fenster. */
  const [fb, fh] = (process.env.E2E_RUNDLAUF_FENSTER || "1280x800").split("x").map(Number);
  const DESKTOP = { width: fb, height: fh };
  const rollen = [["Leitung", "leitung"], ["Planung", "planung"], ["Schichtverantwortung", "schichtverantwortung"], ["Betriebsrat", "betriebsrat"]];
  for (const [name, schluessel] of rollen) {
    test(`${name}: alle sichtbaren Ansichten am Rechner (${fb} x ${fh})`, async ({ browser }) => {
      const { cx, page } = await kontextOeffnen(browser, tokens[schluessel], DESKTOP);
      const s = sammler(page);
      try {
        const t0 = performance.now();
        await page.goto("/", { waitUntil: "load" });
        await page.locator("main[aria-label^='Ansicht ']").waitFor({ timeout: 60000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const ladezeit = performance.now() - t0;
        const gesehen = await rechnerRundlauf(page, s, name, "Rechner", { start: { ms: ladezeit, id: null } });
        expect(gesehen.size, `${name}: mindestens eine Ansicht`).toBeGreaterThan(0);
      } finally { await cx.close(); }
    });
  }

  test(`Beschäftigte: Rechneransicht über „Mehr“, alle sichtbaren Ansichten (${fb} x ${fh})`, async ({ browser }) => {
    const { cx, page } = await kontextOeffnen(browser, tokens.beschaeftigte, DESKTOP);
    const s = sammler(page);
    try {
      await page.goto("/", { waitUntil: "load" });
      await page.locator(".m-tabs").waitFor({ timeout: 60000 });
      await page.locator(".m-tabs").getByRole("button", { name: /^\s*Mehr/ }).click();
      const t1 = performance.now();
      await page.getByText("Rechneransicht", { exact: true }).click();
      await page.locator("main[aria-label^='Ansicht ']").waitFor({ timeout: 30000 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await rechnerRundlauf(page, s, "Beschäftigte", "Rechner", { start: { ms: performance.now() - t1, id: null } });
    } finally { await cx.close(); }
  });


  /** Lesende Abrufe der aktiven Funktionen: Hilfe-Suche (alle Rollen) und Leitstand-Hinweise (Leitung, Planung; Lagebild). Nichts wird gespeichert. */
  for (const [name, schluessel] of [["Leitung", "leitung"], ["Planung", "planung"], ["Schichtverantwortung", "schichtverantwortung"], ["Betriebsrat", "betriebsrat"], ["Beschäftigte", "beschaeftigte"]]) {
    test(`${name}: lesende Abrufe (Hilfe-Suche${["leitung", "planung"].includes(schluessel) ? ", Leitstand-Hinweise" : ""})`, async ({ browser }) => {
      const { cx, page } = await kontextOeffnen(browser, tokens[schluessel], DESKTOP);
      const s = sammler(page);
      try {
        await zumRechner(page, name);
        await ansichtOeffnen(page, "Heute", "Hilfe");
        const antwort = page.getByRole("region", { name: "Antwort der Hilfe" });
        await abruf(page, s, name, "Heute", "Hilfe-Suche", async () => {
          await page.getByLabel("Deine Frage zur Bedienung von CENTRIC").fill("Wie beantrage ich Urlaub?");
          await page.getByRole("button", { name: "Frage stellen" }).click();
        }, antwort.getByText(/Das sagt die Hilfe dazu|Das steht nicht in der Hilfe/));
        if (["leitung", "planung"].includes(schluessel)) {
          await ansichtOeffnen(page, "Heute", "Lagebild");
          const karte = page.locator("[data-leitstand-hinweise]");
          for (const knopf of ["Frühwarnungen", "Abschluss-Prüfliste", ...(schluessel === "leitung" ? ["Wochenbriefing"] : [])]) {
            await abruf(page, s, name, "Heute", `Lagebild: ${knopf}`, () => karte.getByRole("button", { name: knopf, exact: true }).click(), karte.locator("[data-hinweise]"));
          }
        }
      } finally { await cx.close(); }
    });
  }

  /** Telefon: vier Reiter der Schale und die lesenden Blätter aus „Mehr“. */
  const TELEFON = { width: 390, height: 844 };
  for (const [name, schluessel] of [["Beschäftigte", "beschaeftigte"], ["Beschäftigte (Springerpool)", "springer"]]) {
    test(`${name}: Telefon 390 x 844, Meine Schichten, Anträge, Tausch, Mehr`, async ({ browser }) => {
      const { cx, page } = await kontextOeffnen(browser, tokens[schluessel], TELEFON);
      const s = sammler(page);
      try {
        const t0 = performance.now();
        await page.goto("/", { waitUntil: "load" });
        await page.locator(".m-tabs").waitFor({ timeout: 60000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const lade = performance.now() - t0;
        const nav = page.locator(".m-tabs");
        const tab = async (anzeige, muster, ms) => {
          leeren(s);
          if (ms === undefined) {
            const t1 = performance.now();
            await nav.getByRole("button", { name: muster }).click();
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
            ms = performance.now() - t1;
          }
          await pruefen(page, s, { rolle: name, flaeche: "Telefon", bereich: "Reiter", id: anzeige, label: anzeige, ms, wartenAuf: { mind: 20 } });
        };
        await tab("Heute", /^\s*Heute/, lade);
        await tab("Mein Plan (Meine Schichten)", /Plan/);
        await tab("Anliegen (Anträge, Tausch)", /^\s*Anliegen/);
        await expect(page.getByText("Tauschbörse", { exact: false }).first()).toBeVisible();
        await tab("Mehr", /^\s*Mehr/);
        /* Lesende Blätter aus „Mehr“ (Mitteilungen, Kalender-Abo und Datenauskunft bleiben zu: sie schreiben beim Öffnen oder Schließen). */
        for (const titel of ["Offene Schichten", "Wunschdienste", "Meine Nachweise", "Schwarzes Brett", "Benachrichtigungen"]) {
          leeren(s);
          const zeile = page.locator("main").getByText(titel, { exact: true }).first();
          if (!(await zeile.count())) { ergebnisse.push({ rolle: name, flaeche: "Telefon", bereich: "Mehr", id: titel, label: titel, ms: null, hinweise: [], status: "nicht sichtbar" }); continue; }
          const t1 = performance.now();
          await zeile.click();
          await page.getByRole("dialog").first().waitFor({ timeout: 15000 }).catch(() => {});
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          await pruefen(page, s, { rolle: name, flaeche: "Telefon", bereich: "Mehr", id: titel, label: titel, ms: performance.now() - t1, wartenAuf: { mind: 20 }, wurzel: '[role="dialog"]' });
          await page.keyboard.press("Escape");
          await page.getByRole("dialog").first().waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
        }
      } finally { await cx.close(); }
    });
  }

  test("Zusammenfassung: Befunde und Abdeckung der Ansichten", async () => {
    const gesehen = new Set(ergebnisse.filter((e) => e.flaeche === "Rechner").map((e) => e.id));
    const alle = BEREICHE.flatMap((b) => b.views.map(([id]) => id));
    const fehlend = alle.filter((id) => !gesehen.has(id));
    if (fehlend.length) console.log(`Von keiner Rolle geöffnet (Recht oder Modul fehlt im synthetischen Betrieb): ${fehlend.join(", ")}`);
    expect(befunde, `Befunde:\n - ${befunde.join("\n - ")}`).toEqual([]);
  });
});

/* ------------------------------------------------------------------------------------------------------------ Ausgabe */
async function ausgeben() {
  if (!ergebnisse.length) return;
  const rollen = [...new Set(ergebnisse.filter((e) => e.flaeche === "Rechner").map((e) => e.rolle))];
  const bereicheReihe = BEREICHE.flatMap((b) => b.views.map(([id, label]) => ({ id, label, bereich: b.label })));
  const zelle = (e) => (e ? (e.status === "ok" ? `ok ${e.ms} ms${e.langsam ? " LANGSAM" : ""}` : e.status === "Befund" ? `BEFUND (${e.hinweise.join(" | ")})` : e.status) : "–");
  const zeilen = [`Ansicht x Rolle (Rechner ${process.env.E2E_RUNDLAUF_FENSTER || "1280x800"}; „–“ = für die Rolle nicht sichtbar)`, ["Bereich > Ansicht", ...rollen].join(" | ")];
  for (const a of bereicheReihe) zeilen.push([`${a.bereich} > ${a.label}`, ...rollen.map((r) => zelle(ergebnisse.find((e) => e.flaeche === "Rechner" && e.rolle === r && e.id === a.id)))].join(" | "));
  const tel = ergebnisse.filter((e) => e.flaeche === "Telefon");
  if (tel.length) { zeilen.push("", "Telefon 390 x 844"); for (const e of tel) zeilen.push(`${e.rolle} | ${e.bereich} > ${e.label} | ${zelle(e)}`); }
  const abrufe = ergebnisse.filter((e) => e.flaeche === "Abruf");
  if (abrufe.length) { zeilen.push("", "Lesende Abrufe (Rechner)"); for (const e of abrufe) zeilen.push(`${e.rolle} | ${e.label} | ${zelle(e)}`); }
  const langsam = ergebnisse.filter((e) => e.langsam);
  zeilen.push("", `Ausreißer über ${LANGSAM_MS} ms: ${langsam.length ? langsam.map((e) => `${e.rolle}/${e.label} ${e.ms} ms`).join(", ") : "keine"}`);
  const zeit = ergebnisse.map((e) => e.ms).filter((x) => typeof x === "number").sort((x, y) => x - y);
  if (zeit.length) zeilen.push(`Zeit bis bedienbar: Median ${zeit[Math.floor(zeit.length / 2)]} ms, 95. Perzentil ${zeit[Math.min(zeit.length - 1, Math.floor(zeit.length * 0.95))]} ms, größter ${zeit.at(-1)} ms (${zeit.length} Messungen)`);
  console.log("\n" + zeilen.join("\n"));
  if (process.env.E2E_RUNDLAUF_AUSGABE) await writeFile(process.env.E2E_RUNDLAUF_AUSGABE, JSON.stringify({ ergebnisse, befunde }, null, 1)).catch(() => {});
}
