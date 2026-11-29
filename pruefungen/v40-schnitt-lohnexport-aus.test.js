/* ==========================================================================
   V4.0-SCHNITT: Lohnexport und Korrektur nach dem Lohnexport AUS (Betreiberentscheidung 2026-11-29)

   Belegt (nur synthetische Daten, feste Uhr, Ablage im Temp-Verzeichnis):
   1. LOHNEXPORT_AN ist eine harte Konstante (false), nicht über die Umgebung schaltbar; G3 prüft sie (RELEASE-UNFERTIG.json).
   2. Direkte API-Aufrufe (= alte Oberfläche, neuer Server): lohnexport, korrektur-beginnen, -freigeben, -verwerfen → 409
      LOHNEXPORT_NICHT_FREIGEGEBEN, Bestand byte-gleich, Spur „nicht freigegeben“; die Rolle geht vor (403 bleibt 403).
      Abschließen und Wiederöffnen bleiben erreichbar.
   3. Altbestand/Wiederherstellung mit bestätigter Exportmarke: Wiederöffnen bleibt abgelehnt (KORREKTUR_ERFORDERLICH, fail-closed),
      korrektur-* ist trotz Exportmarke gesperrt; eine laufende Korrektur im Altbestand lässt sich weder freigeben noch verwerfen.
   4. Mutation: Mit freigegebener Konstante (nur Prüf-Getter, Muster PLANER_AN) gehen dieselben Aufrufe durch — die Sperre ist
      genau diese Stelle.
   5. Oberfläche: „Als CSV ausgeben“ fehlt, die Summen und das Blatt zum Gegenlesen bleiben; Planvorschlag-Fläche nur mit PLANER_AN.
   6. Lohnart 1200 (A-6): Konto und Monatsabschluss-Salden rechnen ohne Lohnarten — andere Lohnartennummern ändern das Konto nicht.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/* Prüf-Zugang zur Freigabe (LOHNEXPORT_AN bleibt im Code AUS); ohne Schalter gilt die echte Vorgabe. */
vi.mock("../server/lib/monatsabschluss.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get LOHNEXPORT_AN() { return globalThis.__v40LohnFrei === true; } };
});

import { VERSION } from "../src/migration.js";
import * as MA from "../server/lib/monatsabschluss.mjs";
import { spurLesen } from "../server/lib/schutz.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (r) => readFile(path.join(WURZEL, r), "utf8");
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const OKT = "2026-10";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter" };
const GRUND = "Samstagsdienst war länger als eingetragen";
let wurzel, laden, daten, B, sitzungAnlegen, A, FL;
const frei = (an) => { globalThis.__v40LohnFrei = an; };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-v40-schnitt-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);
afterEach(() => frei(false));
afterAll(async () => {
  vi.useRealTimers();
  frei(false);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

function betrieb(id) {
  const m = A.leererMandant(`Betrieb ${id}`, "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = id;
  m.bundesland = "BY";
  m.dienstarten = [F];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((p, i) => ({ ...A.zugangsPerson(ROLLEN[p], e1, i + 1), id: p, vorname: "V", nachname: p.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[p], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["03", "04", "05", "06", "07", "31"]) {
    m.abweichungen[`a1|2026-10-${t}`] = "F";
    m.erfassung[`a1|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}
/** Altbestand (wie nach Wiederherstellung/Import eines Standes mit bestätigtem Export): direkt mit der Bibliothek erzeugt. */
function exportiert(id, { korrekturLaeuft = false } = {}) {
  const a = MA.abschliessen(betrieb(id), { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-a", "2026-11-05");
  const l = MA.lohnexportBestaetigen(a.mandant, { monat: OKT, ...FL.lohnexportStand(a.mandant, OKT), ...TROTZ }, WER_L1, new Date(JETZT), "le-a");
  if ("status" in l) throw new Error(`Export: ${l.grund}`);
  if (!korrekturLaeuft) return l.mandant;
  const k = MA.korrekturBeginnen(l.mandant, { monat: OKT, anlass: "fehler", grund: GRUND }, WER_L1, new Date(JETZT), "ma-k");
  if ("status" in k) throw new Error(`Korrektur: ${k.grund}`);
  return k.mandant;
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const roh = async (raum) => JSON.stringify((await B.bestandLesen(laden(), raum)).bestand);
const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
const KORREKTUR = [
  { aktion: "korrektur-beginnen", anlass: "fehler", grund: GRUND },
  { aktion: "korrektur-freigeben" },
  { aktion: "korrektur-verwerfen", grund: GRUND },
];

describe("1. Konstante und Release-Prüfung", () => {
  it("LOHNEXPORT_AN ist im Code false, eine harte Konstante ohne Umgebungsvariable; die Aktionsliste ist vollständig", async () => {
    const echt = /** @type {any} */ (await vi.importActual("../server/lib/monatsabschluss.mjs"));
    expect(echt.LOHNEXPORT_AN).toBe(false);
    expect([...echt.LOHNEXPORT_AKTIONEN].sort()).toEqual(["korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen", "lohnexport"]);
    const q = await lies("server/lib/monatsabschluss.mjs");
    expect(q.split("export const LOHNEXPORT_AN = false;").length).toBe(2);
    expect(q).not.toMatch(/process\.env/);
    expect(q).not.toMatch(/LOHNEXPORT_AN\s*=(?!\s*false;)/);
  });
  it("G3 kennt LOHNEXPORT_AN, PLANER_AN und PLANER_AGGREGATE_AN als Quelltext-Konstanten mit Sollwert false", async () => {
    const u = JSON.parse(await lies("docs/acc45/RELEASE-UNFERTIG.json"));
    const k = u.funktionen.flatMap((f) => (Array.isArray(f.quelltextKonstanten) ? f.quelltextKonstanten : []));
    const soll = { LOHNEXPORT_AN: "server/lib/monatsabschluss.mjs", PLANER_AN: "server/lib/engine/planer.mjs", PLANER_AGGREGATE_AN: "server/lib/engine/planeraggregate.mjs" };
    for (const [name, datei] of Object.entries(soll)) {
      expect(k.find((x) => x.name === name), name).toEqual({ datei, name, sollWert: "false" });
      expect(new RegExp(`\\b${name}\\s*=\\s*([^;\\n]+)`).exec(await lies(datei))[1].trim(), name).toBe("false");
    }
  });
});

describe("2./3./4. Server: direkte Aufrufe, Altbestand, Mutation", { timeout: 240000 }, () => {
  it("frischer Betrieb: Lohnexport und jede Korrekturaktion 409 LOHNEXPORT_NICHT_FREIGEGEBEN, Bestand byte-gleich; Rolle vor Sperre; Abschließen/Wiederöffnen bleiben", async () => {
    const raum = "v40-frisch";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betrieb("m1")] }, { durch: "Pruefung" });
    const [tL, tP, tA] = [await token("l1", raum), await token("p1", raum), await token("a1", raum)];
    expect((await post(tL, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const sicht = (await anfrage("bestand", { methode: "GET", token: tL })).bestand.mandanten[0];
    const vor = await roh(raum);
    for (const r of [{ aktion: "lohnexport", ...FL.lohnexportStand(sicht, OKT), ...TROTZ }, ...KORREKTUR]) {
      const a = await post(tL, r);
      expect(a.status, `${r.aktion}: ${a.roh}`).toBe(409);
      expect(a.code, r.aktion).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
      expect(a.roh, r.aktion).not.toMatch(/"eintrag"|"ok":true/);
    }
    /* Die Rolle geht vor: Planung und Beschäftigte bekommen weiter 403, nicht den Freigabegrund. */
    for (const t of [tP, tA]) expect((await post(t, { aktion: "lohnexport" })).status).toBe(403);
    expect((await post(tP, KORREKTUR[0])).status).toBe(403);
    expect(await roh(raum)).toBe(vor);
    const spur = (await spurLesen()).filter((z) => /nicht freigegeben/.test(z.zusatz || ""));
    expect(spur.length).toBeGreaterThanOrEqual(4);
    expect(spur.every((z) => z.ausgang === "abgewiesen")).toBe(true);
    /* Kernfunktion bleibt: ohne Export lässt sich der Monat wiederöffnen und wieder abschließen. */
    expect((await post(tL, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" })).status).toBe(200);
    expect((await post(tL, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
  });

  it("Altbestand mit bestätigter Exportmarke: Wiederöffnen bleibt abgelehnt (fail-closed), korrektur-* gesperrt; laufende Korrektur weder freigeben noch verwerfen", async () => {
    const raum = "v40-alt";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [exportiert("m1")] }, { durch: "Pruefung" });
    const tL = await token("l1", raum);
    const vor = await roh(raum);
    const w = await post(tL, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" });
    expect(w.status, w.roh).toBe(409);
    expect(w.code).toBe("KORREKTUR_ERFORDERLICH");
    expect(w.roh).toMatch(/Korrekturrevisionen sind in dieser Version nicht freigegeben/);
    for (const r of KORREKTUR) expect((await post(tL, r)).code, r.aktion).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    expect((await post(tL, { aktion: "lohnexport" })).code).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    expect(await roh(raum)).toBe(vor);

    const raumK = "v40-alt-korrektur";
    await B.bestandSchreiben(laden(), raumK, { version: VERSION, mandanten: [exportiert("m1", { korrekturLaeuft: true })] }, { durch: "Pruefung" });
    const tK = await token("l2", raumK);
    const vorK = await roh(raumK);
    expect((await post(tK, { aktion: "korrektur-freigeben" })).code).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    expect((await post(tK, { aktion: "korrektur-verwerfen", grund: GRUND })).code).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    expect(await roh(raumK)).toBe(vorK);
  });

  it("Mutation: mit freigegebener Konstante (nur Prüf-Getter) gehen dieselben Aufrufe durch — die Sperre sitzt genau dort", async () => {
    const raum = "v40-mutation";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [exportiert("m1")] }, { durch: "Pruefung" });
    const tL = await token("l1", raum);
    expect((await post(tL, KORREKTUR[0])).code).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    frei(true);
    const k = await post(tL, KORREKTUR[0]);
    expect(k.status, k.roh).toBe(200);
    expect(k.ereignis).toMatchObject({ art: "korrektur-beginn" });
  });
});

describe("5. Oberfläche", () => {
  const sitzLeitung = (m) => ({ rolle: "leitung", mandant: m, person: m.personen[0], db: { session: { rolle: "leitung" } } });
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  it("Lohnausgabe: „Als CSV ausgeben“ fehlt (mit Hinweis), Summen und Blatt zum Gegenlesen bleiben; freigegeben wieder da", async () => {
    const { Lohnausgabe } = await import("../src/ansichten/lohnausgabe.jsx");
    const m = betrieb("m1");
    const aus = text(h(Lohnausgabe, { sitz: sitzLeitung(m), ym: OKT, akt: {} }));
    expect(aus).not.toContain("Als CSV ausgeben");
    expect(aus).toContain("in dieser Version nicht freigegeben");
    expect(aus).toContain("Blatt zum Gegenlesen");
    expect(aus).toContain("Summen je Lohnart");
    frei(true);
    const an = text(h(Lohnausgabe, { sitz: sitzLeitung(m), ym: OKT, akt: {} }));
    expect(an).toContain("Als CSV ausgeben");
    expect(an).not.toContain("in dieser Version nicht freigegeben");
  });
  it("Aktionen der Oberfläche senden bei AUS nichts (alte Bedienwege, Tastatur): Lohnexport bestätigen, Korrektur, CSV", async () => {
    const q = (await lies("src/app/aktionen/plan.js")) + (await lies("src/app/aktionen/stammdaten.js"));
    for (const name of ["lohnexportBestaetigen: async", "monatKorrektur: async", "exportDATEV: (ym) => {"]) {
      const i = q.indexOf(name);
      expect(i, name).toBeGreaterThan(0);
      expect(q.slice(i, i + 900), name).toMatch(/\(LOHNEXPORT_AN\) !== true\) \{ melde\(/);
    }
    expect(await lies("src/ansichten/monatsabschluss.jsx")).toMatch(/\{LOHNEXPORT_AN && zu && akt && akt\.lohnexportBestaetigen/);
    expect(await lies("src/ansichten/monatskorrektur.jsx")).toMatch(/if \(!LOHNEXPORT_AN \|\| !ym/);
  });
  it("Monatsplan: die Planvorschlag-Fläche nur mit PLANER_AN; Anheftungen und Verteilung bleiben (Kernwirkung)", async () => {
    const q = await lies("src/ansichten/monatsplan.jsx");
    expect(q).toMatch(/\{PLANER_AN && <PlanerVorschlag m=\{m\} ym=\{ym\} sitz=\{sitz\} akt=\{akt\} \/>\}/);
    expect(q.match(/<PlanerVorschlag\b/g)).toHaveLength(1);
    expect(q).toMatch(/^ {6}<Anheftungen m=\{m\}/m);
    expect(q).toMatch(/^ {6}<PlanerVerteilung m=\{m\}/m);
    expect(q).toContain('import { PLANER_AN } from "../../server/lib/engine/planer.mjs";');
  });
});

describe("6. Lohnart 1200 (A-6) beeinflusst Konto und Abschluss-Salden nicht", () => {
  it("andere Lohnartennummern (auch Mehrarbeit) ändern Konto offen und abgeschlossen nicht; die Lohnzeile folgt dem Konto", () => {
    const normal = betrieb("m1");
    const gleich = { ...normal };
    const anders = { ...normal, lohnarten: { ...structuredClone(LOHNARTEN_STD), mehrarbeit: { nr: "2200", text: "MA" } } };
    for (const p of normal.personen) expect(FL.stundenkonto(anders, p, OKT), p.id).toEqual(FL.stundenkonto(gleich, p, OKT));
    const zu = (m) => MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-z", "2026-11-05").mandant;
    const [zn, za] = [zu(normal), zu(anders)];
    for (const p of normal.personen) expect(FL.stundenkonto(za, p, OKT), p.id).toEqual(FL.stundenkonto(zn, p, OKT));
    expect(FL.mehrarbeitNr(za, OKT)).toBe("2200");
    expect(FL.mehrarbeitNr(zn, OKT)).toBe("1200");
  });
});
