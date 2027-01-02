/* ==========================================================================
   W196 (F31 b Oberfläche, dunkel hinter CENTRIC_PLAN_NACHTRAG): das Grundfeld für den Plan-Nachtrag.

   - Server: 409 ABWEICHUNG_VERGANGEN nennt im offenen Monat ALLE Zellen ohne Grund (`zellen`, „<person>|<tag>“), damit die
     Oberfläche je Zelle ein Grundfeld anbieten kann; im abgeschlossenen Monat keine (dort hilft kein Grund).
   - Client (src/speicher.js, src/app/teilkonflikt.js, src/lib/plan-nachtrag.js): ABWEICHUNG_VERGANGEN ist KEIN
     Versionskonflikt (kein onKonflikt, keine Konfliktsperre, kein ETag aus der Absage); onNachtrag bekommt die Lage, der
     Auftrag bleibt ausstehend; nachtragSenden(gruende) sendet ihn mit `nachtrag` erneut — Voll-PUT und Teilweg.
   - Schalter aus: der Fall tritt nicht auf, und nichts geht mit `nachtrag` hinaus (Rumpf wie bisher).
   - Planer (planeVorschlag, planeMonat): archivierte Dienstarten werden nicht angeboten (F31 a, offener Punkt).
   Client gegen den echten Server im selben Prozess (fetch-Attrappe leitet an server/funktionen/daten.mjs), nur
   synthetische Daten im Temp-Ordner. Harness wie pruefungen/w189-plan-nachtrag.test.js.
   Aufruf: npx vitest run pruefungen/w196-plan-nachtrag-oberflaeche.test.js
   ========================================================================== */
// zeit-ok: Die Nachtragsgrenze des Servers hängt am heutigen Tag (heuteBerlin); alle Tage werden relativ dazu gerechnet (wie W189).
// Der Planer-Abschnitt rechnet mit fester Uhr (FEST der Engine-Fixture).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { plusTage } from "../server/lib/schichtmodell-kern.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";
import { planNachtragPruefen, ABWEICHUNG_VERGANGEN, NACHTRAG_FELD, NACHTRAG_GRUND_MAX } from "../server/lib/plan-nachtrag.mjs";
import * as T from "../src/app/teilkonflikt.js";
import { nachtragZellen, nachtragGruende } from "../src/lib/plan-nachtrag.js";

const N = "CENTRIC_PLAN_NACHTRAG";
const HEUTE = heuteBerlin();
const GESTERN = plusTage(HEUTE, -1), VORGESTERN = plusTage(HEUTE, -2), VOR5 = plusTage(HEUTE, -5);
const ZU = "2026-01-07";                                                      // im abgeschlossenen Monat 2026-01
const kopie = (x) => JSON.parse(JSON.stringify(x));
const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/* ------------------------------ Bibliothek (Server) ------------------------------ */
describe("W196: Absage nennt alle Zellen ohne Grund", () => {
  const alt = (extra = {}) => ({ id: "m1", abweichungen: { [`m0|${VORGESTERN}`]: "F", [`m1|${VOR5}`]: "F", [`m0|${ZU}`]: "F" }, ...extra });
  const o = (x = {}) => ({ heute: HEUTE, am: "2026-12-05T10:00:00.000Z", von: "l1", ...x });
  it("offener Monat: zwei Zellen ohne Grund → `zellen` mit beiden (sortiert), `tag` die erste; mit einem Grund nur die andere", () => {
    const n = kopie(alt()); n.abweichungen[`m0|${VORGESTERN}`] = "-"; n.abweichungen[`m1|${VOR5}`] = "N";
    const r = planNachtragPruefen(alt(), n, o());
    expect(r.absage).toMatchObject({ status: 409, code: ABWEICHUNG_VERGANGEN, tag: VORGESTERN });
    expect(r.absage.zellen).toEqual([`m0|${VORGESTERN}`, `m1|${VOR5}`]);
    expect(r.absage.monat).toBeUndefined();
    const t = planNachtragPruefen(alt(), n, o({ nachtrag: { [`m0|${VORGESTERN}`]: "Tausch" } }));
    expect(t.absage.zellen).toEqual([`m1|${VOR5}`]);
    expect(t.absage.tag).toBe(VOR5);
    expect(planNachtragPruefen(alt(), n, o({ nachtrag: { [`m0|${VORGESTERN}`]: "a", [`m1|${VOR5}`]: "b" } })).eintraege).toHaveLength(2);
  });
  it("abgeschlossener Monat geht vor: Absage mit `monat`, ohne `zellen` (kein Grund hilft), auch neben offenen Zellen", () => {
    const zu = { monatsabschluss: { "2026-01": { abgeschlossen: true } } };
    const n = kopie(alt(zu)); n.abweichungen[`m0|${ZU}`] = "-"; n.abweichungen[`m1|${VOR5}`] = "N";
    const r = planNachtragPruefen(alt(zu), n, o());
    expect(r.absage).toMatchObject({ code: ABWEICHUNG_VERGANGEN, monat: "2026-01", tag: ZU });
    expect(r.absage.zellen).toBeUndefined();
  });
});

/* ------------------------------ Bibliothek (Client) ------------------------------ */
describe("W196: src/lib/plan-nachtrag.js", () => {
  it("nachtragZellen: nur gültige Zellen der Absage, sonst leer", () => {
    expect(nachtragZellen({ code: ABWEICHUNG_VERGANGEN, zellen: [`m0|${VORGESTERN}`, "kaputt", 3, `x|${"y".repeat(130)}|${VOR5}`] }))
      .toEqual([`m0|${VORGESTERN}`]);
    expect(nachtragZellen({ code: ABWEICHUNG_VERGANGEN, monat: "2026-01", zellen: [`m0|${ZU}`] }), "abgeschlossen: kein Grundfeld").toEqual([]);
    expect(nachtragZellen({ code: "ANDERS", zellen: [`m0|${VORGESTERN}`] })).toEqual([]);
    expect(nachtragZellen(null)).toEqual([]);
  });
  it("nachtragGruende: Pflicht je Zelle, getrimmt, auf 200 Zeichen gekürzt; fehlt einer → null", () => {
    const z = [`m0|${VORGESTERN}`, `m1|${VOR5}`];
    expect(nachtragGruende(z, { [z[0]]: "  Tausch  ", [z[1]]: "x".repeat(300) }))
      .toEqual({ [z[0]]: "Tausch", [z[1]]: "x".repeat(NACHTRAG_GRUND_MAX) });
    expect(nachtragGruende(z, { [z[0]]: "Tausch", [z[1]]: "   " })).toBeNull();
    expect(nachtragGruende(z, { [z[0]]: "Tausch" })).toBeNull();
    expect(nachtragGruende([], {})).toBeNull();
  });
});

/* ------------------------------ Dialog-Überlauf (Desktop + Plan-Nachtrag) ------------------------------ */
describe("Plan-Nachtrag: Desktop-Überlaufschutz in src/crystal15/arbeitsflaechen.css", () => {
  it("begrenzt Fenster-Dialoge auf den Viewport und hält die Plan-Nachtrag-Aktionsleiste erreichbar", () => {
    const css = quelle("../src/crystal15/arbeitsflaechen.css");
    expect(css).toContain('[role="dialog"][aria-modal="true"]:has(> .blatt) {\n  overflow-y: auto;\n}');
    expect(css).toMatch(/\[role="dialog"\]\[aria-modal="true"\]:has\(> \.blatt\) > \.blatt\s*\{[^}]*max-height:\s*calc\(100vh - 40px\);[^}]*max-height:\s*calc\(100dvh - 40px\);[^}]*overflow-y:\s*auto;[^}]*overscroll-behavior:\s*contain;/);
    expect(css).toMatch(/\[role="dialog"\]\[aria-modal="true"\]\[aria-label="Plan-Nachtrag"\] > \.blatt > div:last-child > div:last-child:has\(> \.btn\)\s*\{[^}]*position:\s*sticky;\s*bottom:\s*0;/);
    expect(css).toContain("background: var(--v4-flaeche, var(--c-flaeche));");
    expect(css).toContain("border-top: 1px solid var(--v4-line-soft, var(--c-line-soft));");
  });
});

/* ------------------------------ Teilweg (rein) ------------------------------ */
describe("W196: src/app/teilkonflikt.js", () => {
  const zustand = () => ({ phase: "bereit", konflikte: [], mischen: [], unklar: [], epoche: "e1", basis: {}, versionen: {}, unterwegs: null });
  const delta = { kern: {}, zellen: [{ feld: "abweichungen", k: `m0|${VORGESTERN}`, alt: "F", neu: "-" }] };
  it("rumpfBauen: `nachtrag` nur, wenn mitgegeben (sonst Rumpf wie bisher)", () => {
    const ohne = T.rumpfBauen(zustand(), delta, { neueKennung: () => "kennung-0001", sitzung: "s1" });
    expect(Object.keys(ohne.rumpf)).toEqual(["format", "epoche", "anfrage", "zellen"]);
    const leer = T.rumpfBauen(zustand(), delta, { neueKennung: () => "kennung-0002", sitzung: "s1", nachtrag: null });
    expect("nachtrag" in leer.rumpf).toBe(false);
    const mit = T.rumpfBauen(zustand(), delta, { neueKennung: () => "kennung-0003", sitzung: "s1", nachtrag: { [`m0|${VORGESTERN}`]: "Grund" } });
    expect(mit.rumpf.nachtrag).toEqual({ [`m0|${VORGESTERN}`]: "Grund" });
  });
  it("antwortVerarbeiten: 409 ABWEICHUNG_VERGANGEN ist eine Absage, kein Konflikt; Basis und Ausstehendes bleiben", () => {
    const r = T.rumpfBauen(zustand(), delta, { neueKennung: () => "kennung-0004", sitzung: "s1" });
    const e = T.antwortVerarbeiten(r.zustand, { status: 409, daten: { code: ABWEICHUNG_VERGANGEN, tag: VORGESTERN, zellen: [`m0|${VORGESTERN}`], text: "vergangen" } });
    expect(e.ergebnis).toBe("absage");
    expect(e.zustand.phase).toBe("bereit");
    expect(e.zustand.konflikte).toEqual([]);
    expect(e.zustand.unklar).toEqual([]);
    expect(e.zustand.basis).toEqual({});
  });
});

/* ------------------------------ Client gegen den Server ------------------------------ */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen;
let nr = 0;
/** fetch-Attrappe: leitet /api/… an den Server dieses Prozesses (wie ein Browser an Caddy). */
async function serverFetch(url, opt = {}) {
  nr += 1;
  const methode = opt.method || "GET";
  const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.96.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  return imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${url}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: opt.body }) }), {}));
}
const speicherAttrappe = (vorab = {}) => { const m = new Map(Object.entries(vorab)); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv", geburtstag: "1980-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}` });
function bestand() {
  const betrieb = (id) => ({
    id, name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("m1", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`m0|${VORGESTERN}`]: "F", [`m1|${VOR5}`]: "F", [`m0|${GESTERN}`]: "F", [`m0|${ZU}`]: "F" },
    planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: { "2026-01": { abgeschlossen: true, am: "2026-02-01T00:00:00.000Z", wer: "l1", verlauf: [] } },
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  });
  return { version: 9, stand: 1, mandanten: [betrieb("m1")] };
}
let raumNr = 0;
async function neuerRaum() {
  const raum = `w196-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const t = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token: t };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand;

/** Frischer Client (speicher.js) mit dem Token der Leitung; zählt die Rümpfe der Schreibwege. */
async function client(token) {
  vi.resetModules();
  vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": token }));
  vi.stubGlobal("localStorage", speicherAttrappe());
  const ruempfe = [];
  vi.stubGlobal("fetch", vi.fn(async (url, opt = {}) => {
    if (opt.method === "PUT" || opt.method === "POST") ruempfe.push({ url, rumpf: JSON.parse(opt.body) });
    return serverFetch(url, opt);
  }));
  const SP = await import("../src/speicher.js");
  const r = await SP.lies();
  SP.teilwegUebernehmen(r.teilAntwort);
  const lokal = { ...kopie(r.bestand), session: { mandantId: "m1" } };
  return { SP, lokal, ruempfe };
}
/** Speichern mit allen Rückrufen; zählt, was ankam. */
async function speichern(SP, b) {
  const ruf = { nachtrag: [], konflikt: [], fehler: [], gespeichert: [], teilLage: [] };
  await SP.schreib(b, { sofort: true, durch: "Pruefung", onNachtrag: (l) => ruf.nachtrag.push(l), onKonflikt: (d) => ruf.konflikt.push(d),
    onFehler: (l) => ruf.fehler.push(l), onGespeichert: (x) => ruf.gespeichert.push(x), onTeilLage: (z) => ruf.teilLage.push(z) });
  return ruf;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w196-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env[N];
  vi.unstubAllGlobals();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

for (const weg of ["Voll-PUT", "Teilweg"]) {
  describe(`W196: ${weg} mit Schalter an`, () => {
    beforeAll(() => { process.env[N] = "true"; if (weg === "Teilweg") process.env.CENTRIC_TEILSPEICHERUNG = "true"; else delete process.env.CENTRIC_TEILSPEICHERUNG; });
    afterAll(() => { delete process.env[N]; delete process.env.CENTRIC_TEILSPEICHERUNG; });
    afterEach(() => { vi.unstubAllGlobals(); });

    it("409 ABWEICHUNG_VERGANGEN: Grundfeld je Zelle (onNachtrag), kein Konflikt, nichts gespeichert; mit Gründen gespeichert und protokolliert", async () => {
      const { raum, token } = await neuerRaum();
      const vorher = await gespeichert(raum);
      const { SP, lokal, ruempfe } = await client(token);
      expect(SP.teilwegAktiv()).toBe(weg === "Teilweg");
      const b = kopie(lokal);
      b.mandanten[0].abweichungen[`m0|${VORGESTERN}`] = "-";
      b.mandanten[0].abweichungen[`m1|${VOR5}`] = "N";
      const r1 = await speichern(SP, b);
      expect(r1.konflikt, "kein Versionskonflikt").toEqual([]);
      expect(r1.teilLage, "keine Konfliktfrage des Teilwegs").toEqual([]);
      expect(r1.gespeichert).toEqual([]);
      expect(r1.nachtrag).toHaveLength(1);
      expect(r1.nachtrag[0]).toMatchObject({ art: "nachtrag", status: 409, tag: VORGESTERN, zellen: [`m0|${VORGESTERN}`, `m1|${VOR5}`] });
      expect(r1.nachtrag[0].text).toMatch(/Plan-Nachtrag/);
      expect(SP.konfliktLage()).toBeNull();
      expect(SP.ausstehend()).toMatchObject({ art: "nachtrag" });
      expect(ruempfe.every((x) => !("nachtrag" in x.rumpf)), "erster Versuch ohne nachtrag").toBe(true);
      expect(await gespeichert(raum)).toEqual(vorher);

      /* Ein Grund fehlt: nichts gesendet. */
      const n = ruempfe.length;
      expect(await SP.nachtragSenden({ [`m0|${VORGESTERN}`]: "Tausch" })).toMatchObject({ ok: false, unvollstaendig: true });
      expect(ruempfe).toHaveLength(n);

      const r2 = await SP.nachtragSenden({ [`m0|${VORGESTERN}`]: "Tausch nachgetragen", [`m1|${VOR5}`]: `  ${"z".repeat(250)}  ` });
      expect(r2).toMatchObject({ ok: true });
      const letzter = ruempfe.at(-1);
      expect(letzter.url).toBe(weg === "Teilweg" ? "/api/bestand/teile" : "/api/bestand");
      expect(letzter.rumpf.nachtrag).toEqual({ [`m0|${VORGESTERN}`]: "Tausch nachgetragen", [`m1|${VOR5}`]: "z".repeat(NACHTRAG_GRUND_MAX) });
      expect(SP.ausstehend()).toBeNull();
      const m = (await gespeichert(raum)).mandanten[0];
      expect(m.abweichungen[`m0|${VORGESTERN}`]).toBe("-");
      expect(m.abweichungen[`m1|${VOR5}`]).toBe("N");
      expect(m[NACHTRAG_FELD].map((e) => [e.k, e.grund]).sort()).toEqual([[`m0|${VORGESTERN}`, "Tausch nachgetragen"], [`m1|${VOR5}`, "z".repeat(200)]]);

      /* Danach geht der Nachtrag nicht mehr mit: eine künftige Änderung ohne `nachtrag`. */
      const c = kopie(b); c.mandanten[0].abweichungen[`m0|${plusTage(HEUTE, 3)}`] = "F";
      const r3 = await speichern(SP, c);
      expect(r3.gespeichert).toHaveLength(1);
      expect("nachtrag" in ruempfe.at(-1).rumpf).toBe(false);
    });

    it("abgeschlossener Monat: kein Grundfeld (zellen leer), Meldung des Servers, kein Konflikt", async () => {
      const { raum, token } = await neuerRaum();
      const vorher = await gespeichert(raum);
      const { SP, lokal } = await client(token);
      const b = kopie(lokal); delete b.mandanten[0].abweichungen[`m0|${ZU}`];
      const r = await speichern(SP, b);
      expect(r.konflikt).toEqual([]);
      expect(r.nachtrag).toHaveLength(1);
      expect(r.nachtrag[0]).toMatchObject({ art: "nachtrag", monat: "2026-01", zellen: [] });
      expect(r.nachtrag[0].grund).toMatch(/Korrekturrevision/);
      expect(await SP.nachtragSenden({})).toMatchObject({ ok: false });
      expect(await gespeichert(raum)).toEqual(vorher);
    });
  });
}

for (const weg of ["Voll-PUT", "Teilweg"]) {
  describe(`W196: ${weg} mit Schalter aus — unverändert`, () => {
    beforeAll(() => { delete process.env[N]; if (weg === "Teilweg") process.env.CENTRIC_TEILSPEICHERUNG = "true"; else delete process.env.CENTRIC_TEILSPEICHERUNG; });
    afterAll(() => { delete process.env.CENTRIC_TEILSPEICHERUNG; });
    afterEach(() => { vi.unstubAllGlobals(); });
    it("vergangene Zelle ändern: gespeichert wie bisher, kein onNachtrag, kein `nachtrag` im Rumpf", async () => {
      const { raum, token } = await neuerRaum();
      const { SP, lokal, ruempfe } = await client(token);
      const b = kopie(lokal); b.mandanten[0].abweichungen[`m0|${VORGESTERN}`] = "-";
      const r = await speichern(SP, b);
      expect(r.nachtrag).toEqual([]);
      expect(r.konflikt).toEqual([]);
      expect(r.gespeichert).toHaveLength(1);
      expect(ruempfe.length).toBeGreaterThan(0);
      expect(ruempfe.every((x) => !("nachtrag" in x.rumpf))).toBe(true);
      const m = (await gespeichert(raum)).mandanten[0];
      expect(m.abweichungen[`m0|${VORGESTERN}`]).toBe("-");
      expect(m[NACHTRAG_FELD]).toBeUndefined();
      expect(await SP.nachtragSenden({ [`m0|${VORGESTERN}`]: "x" })).toMatchObject({ ok: false });
    });
  });
}

/* ------------------------------ Oberfläche (Quelltext) ------------------------------ */
describe("W196: Einhängung in App.jsx (bestehende Bausteine, nur über speicher.js)", () => {
  const app = quelle("../src/App.jsx");
  it("onNachtrag öffnet das Grundfeld; Fenster, Field, Btn und Textfeld `inp` mit maxLength 200, Pflicht", () => {
    expect(app).toContain("onNachtrag: (lage) => setNachtragFrage(lage),");
    expect(app).toContain('import { Fenster } from "./ansichten/fenster.jsx";');
    const block = app.slice(app.indexOf("{nachtragFrage && ("), app.indexOf("{/* W196 Ende */}"));
    expect(block.length).toBeGreaterThan(100);
    expect(block).toContain("<Fenster");
    expect(block).toContain("<Field");
    expect(block).toContain('className="inp"');
    expect(block).toContain("maxLength={NACHTRAG_GRUND_MAX}");
    expect(block).toContain("required");
    expect(block).toContain("SP.nachtragSenden(");
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,6}\b|borderRadius/);
  });
});

/* ------------------------------ Planer: keine archivierten Dienstarten ------------------------------ */
describe("W196: Planer bietet archivierte Dienstarten nicht an (F31 a)", () => {
  let F, betriebe, PL;
  const YM = "2026-12";
  const TAGE = []; for (let t = "2026-12-01"; t <= "2026-12-31"; t = plusTage(t, 1)) TAGE.push(t);
  beforeAll(async () => {
    const fx = await import("./engine-golden.fixture.mjs");
    vi.useFakeTimers({ now: new Date(fx.FEST), toFake: ["Date"] });
    vi.spyOn(Math, "random").mockImplementation(fx.zufall(20261205));
    F = await import("../src/lib/fachlogik.js");
    PL = await import("../server/lib/engine/planer.mjs");
    betriebe = fx.betriebe(F);
  }, 120000);
  afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  /** Demobetrieb mit freien Nachtdiensten im Dezember; `archiv`: Nachtdienst archiviert. */
  const betrieb = (archiv) => {
    const m = structuredClone(betriebe.find(([n]) => n.startsWith("demo3"))[1]);
    m.personen.forEach((p) => { for (const t of TAGE) if (F.personTag(m, p, t).dienstId === "N") m.abweichungen[`${p.id}|${t}`] = "-"; });
    const x = structuredClone(m);
    if (archiv) x.dienstarten.find((d) => d.id === "N").archiviert = true;
    return x;
  };
  it("Gegenprobe: ohne Archiv füllt der Planer Nachtdienste", () => {
    expect(PL.planeVorschlag(betrieb(false), YM).gesetzt.some((g) => g.dienstId === "N")).toBe(true);
    expect(F.planeMonat(betrieb(false), YM, { maxProPerson: 3 }).gesetzt.some((g) => g.dienstId === "N")).toBe(true);
  }, 300000);
  it("archiviert: planeVorschlag und planeMonat setzen keinen Nachtdienst und melden ihn nicht als offene Stelle", () => {
    const v = PL.planeVorschlag(betrieb(true), YM);
    expect(v.status).toBe("ok");
    expect(v.gesetzt.filter((g) => g.dienstId === "N")).toEqual([]);
    expect(v.offen.filter((g) => g.dienstId === "N")).toEqual([]);
    const p = F.planeMonat(betrieb(true), YM, { maxProPerson: 3 });
    expect(p.gesetzt.filter((g) => g.dienstId === "N")).toEqual([]);
    expect(p.offen.filter((g) => g.dienstId === "N")).toEqual([]);
  }, 300000);
});
