/* ==========================================================================
   W61 — B3-2 Leseansicht und Assistent für die Leitung (Betreiberentscheidung 04.12.2026 11:00 Nr. 4)

   Server: GET /api/zugaenge-gemeinsam — nur die Leitung als Person, nur der eigene Betrieb, nur lesend: gemeinsam
   nutzbare Codes (ohne Person, Platzhalterperson) mit gekürzter Kennung, Rolle, Art und Tag; dazu die Übergangsfrist
   (Tag, fällig ab Tag 61, Berliner Kalendertag). Kein Code, keine Prüfsumme, keine Änderung an Zugängen. Sperren bleibt der
   bestehende, bewusste Weg POST /api/zugang-sperren.
   Oberfläche: gerendert mit renderToStaticMarkup (Muster der Betriebslage: Card, CardHead, Lab, Kennzahlen, Pill), nur
   mit aktivem Übergang und mindestens einem gemeinsamen Code; die Schritte nutzen die vorhandenen Wege.
   Echte Handler, Wegwerfablage, synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WIRT = "127.0.0.1:3000";
const RAUM = "w61-raum";
const AKTIVIERT = "2027-01-01T10:00:00.000Z";   // Tag 1 = 01.01.2027 (Berlin); Tag 61 = 02.03.2027
let wurzel, laden, daten, sitzungAnlegen, kontoSchreiben, alleKonten, ablageSchluessel, B, BA;
const umgebung = {};
const T = {};
let nr = 0;

const CODES = {
  leitung: "W61P-LEIT-UNG01", planerOhne: "W61P-PLAN-OHNE1", maPlatz: "W61P-MAPL-ATZ01", planerMit: "W61P-PLAN-MIT01",
  gesperrt: "W61P-GESP-ERRT1", demo: "W61P-DEMO-OHNE1", abgelaufen: "W61P-ABGE-LAUF1", fremd: "W61P-FREM-DBETR",
  sicherung: "W61P-SICH-ERUNG",
};
const konto = (code, felder) => kontoSchreiben(laden(), ablageSchluessel(code), {
  name: `Name ${code}`, bestand: RAUM, rolle: "planer", person: null, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-12-10T23:30:00.000Z", ...felder });
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, aktiv) => ({ id, name: `Betrieb ${id} (synthetisch)`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "E1" }],
  dienstarten: [], personen: [person("l1", "leitung"), person("p1", "planer"), person("b1", "betriebsrat"), person("a1", "mitarbeiter", { vorname: "Planung", nachname: "(bitte umbenennen)" })],
  einstellungen: aktiv ? { entwurfsmodell: { aktiv: true, am: AKTIVIERT } } : {},
  abweichungen: {}, anfragen: [], nachrichten: [], abwesenheiten: [] });

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.61.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const gemeinsam = (token) => anfrage("/api/zugaenge-gemeinsam", { token });
/** Abruf der Leitung zu einem festen Zeitpunkt — mit einer Sitzung, die zu diesem Zeitpunkt entsteht (Leerlauf). */
const leitungUm = (iso) => bei(iso, async () => gemeinsam((await sitzungAnlegen({ bestand: RAUM, name: "L", rolle: "leitung", person: "l1",
  betrieb: 0, mandantId: "m-a", zweifaktor: true }, 3600000)).token));
const bei = async (iso, f) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(iso)); try { return await f(); } finally { vi.useRealTimers(); } };

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w61-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w61-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben, alleKonten } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  BA = await import("../server/lib/b3-assistent.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m-a", true), betrieb("m-b", false)] }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "w61-ohne", { version: 9, mandanten: [betrieb("m-c", false)] }, { durch: "Pruefung" });

  await konto(CODES.leitung, { rolle: "leitung", person: "l1" });
  await konto(CODES.planerOhne, {});
  await konto(CODES.maPlatz, { rolle: "mitarbeiter", person: "a1", selbstAngelegt: true, angelegt: "2026-12-11T08:00:00.000Z" });
  await konto(CODES.planerMit, { person: "p1" });
  await konto(CODES.gesperrt, { gesperrt: true });
  await konto(CODES.demo, { demo: true });
  await konto(CODES.abgelaufen, { laeuftAb: "2020-01-01T00:00:00.000Z" });
  await konto(CODES.fremd, { mandantId: "m-b" });
  await konto(CODES.sicherung, { rolle: "leitung", nurSicherung: true });
  await konto("W61P-OHNE-BETR1", { bestand: "w61-ohne", mandantId: "m-c" });

  const sitz = (rolle, extra = {}) => {
    const person = Object.hasOwn(extra, "person") ? extra.person : rolle === "leitung" ? "l1" : "p1";
    const mandantId = Object.hasOwn(extra, "mandantId") ? extra.mandantId : "m-a";
    const passtZuLeitung = rolle === "leitung" && person === "l1" && mandantId === "m-a";
    return sitzungAnlegen({ bestand: RAUM, name: rolle, rolle, person,
      betrieb: 0, mandantId, ...(passtZuLeitung ? { konto: ablageSchluessel(CODES.leitung) } : {}), zweifaktor: true, ...extra }, 400 * 86400000).then((x) => x.token);
  };
  T.leitung = await sitz("leitung");
  T.leitungB = await sitz("leitung", { mandantId: "m-b", betrieb: 1 });
  T.leitungOhne = await sitzungAnlegen({ bestand: "w61-ohne", name: "L", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-c", zweifaktor: true }, 3600000).then((x) => x.token);
  T.planer = await sitz("planer");
  T.mitarbeiter = await sitz("mitarbeiter");
  T.betriebsrat = await sitz("betriebsrat", { person: "b1" });
  T.betreiber = await sitz("betreiber", { person: null, mandantId: null });
  T.leitungOhnePerson = await sitz("leitung", { person: null });
  T.platzhalter = await sitz("leitung", { platzhalter: true });
  T.demo = await sitz("leitung", { demo: true });
}, 120000);
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("B3-2 GET /api/zugaenge-gemeinsam — Leseansicht", () => {
  it("Leitung: nur die gemeinsamen Codes des eigenen Betriebs, seit (Berliner Tag), keine Codes oder Prüfsummen", async () => {
    const r = await leitungUm("2027-02-15T12:00:00.000Z");
    expect(r.status, r.roh).toBe(200);
    const hp = ablageSchluessel(CODES.planerOhne), hm = ablageSchluessel(CODES.maPlatz);
    expect(r.codes).toEqual([
      { kennung: hp.slice(-8), rolle: "planer", art: "ohnePerson", seit: "2026-12-11" },          // 23:30 UTC = 11.12. in Berlin
      { kennung: hm.slice(-8), rolle: "mitarbeiter", art: "platzhalter", person: "a1", seit: "2026-12-11" },
    ].sort((a, b) => a.kennung.localeCompare(b.kennung)));
    for (const c of Object.values(CODES)) expect(r.roh).not.toContain(c);
    for (const c of Object.values(CODES)) expect(r.roh).not.toContain(ablageSchluessel(c).slice(0, 16));
    expect(r.uebergang).toEqual({ tag: 46, frist: 60, faellig: false, faelligAb: "2027-03-02" });
  });

  it("Tag 61 nach dem Berliner Kalendertag: 01.03. 23:30 UTC ist schon der 02.03. — fällig", async () => {
    const vor = await leitungUm("2027-03-01T22:30:00.000Z");   // 23:30 Berlin, Tag 60
    expect(vor.uebergang).toEqual({ tag: 60, frist: 60, faellig: false, faelligAb: "2027-03-02" });
    const nach = await leitungUm("2027-03-01T23:30:00.000Z");  // 00:30 Berlin, Tag 61
    expect(nach.uebergang).toEqual({ tag: 61, frist: 60, faellig: true, faelligAb: "2027-03-02" });
  });

  it("anderer Betrieb im selben Raum, Betrieb ohne Aktivierung: eigene Codes, Übergang null", async () => {
    const b = await gemeinsam(T.leitungB);
    expect(b.status).toBe(200);
    expect(b.codes.map((c) => c.kennung)).toEqual([ablageSchluessel(CODES.fremd).slice(-8)]);
    expect(b.uebergang).toBeNull();
    const c = await gemeinsam(T.leitungOhne);
    expect(c.status).toBe(200);
    expect(c.uebergang).toBeNull();
  });

  it("nur die Leitung als Person: alle anderen 403, ohne Sitzung 401", async () => {
    expect((await gemeinsam(null)).status).toBe(401);
    for (const wer of ["planer", "mitarbeiter", "betriebsrat", "betreiber", "leitungOhnePerson", "platzhalter", "demo"]) {
      const r = await gemeinsam(T[wer]);
      expect(r.status, `${wer}: ${r.roh}`).toBe(403);
      expect(r.codes).toBeUndefined();
    }
  });

  it("nur lesend: Zugänge vorher und nachher gleich; Sperren nur über den bestehenden Weg, bewusst und einzeln", async () => {
    const vorher = JSON.stringify(await alleKonten(laden()));
    for (let i = 0; i < 3; i++) expect((await gemeinsam(T.leitung)).status).toBe(200);
    expect(JSON.stringify(await alleKonten(laden()))).toBe(vorher);
    /* Schritt „Gemeinsamen Code sperren“: der vorhandene Weg mit der Kennung aus der Leseansicht. */
    const kennung = ablageSchluessel(CODES.planerOhne).slice(-8);
    const s = await anfrage("/api/zugang-sperren", { methode: "POST", token: T.leitung, rumpf: { kennung } });
    expect(s.status, s.roh).toBe(200);
    const danach = await leitungUm("2027-02-15T12:00:00.000Z");
    expect(danach.codes.map((c) => c.art)).toEqual(["platzhalter"]);
  });

  it("rein: Zugehörigkeit wie /api/zugang-sperren (ältere Codes über die Position), Erstanmeldecode zählt nicht", () => {
    const ort = { betrieb: { id: "m-x", einstellungen: {} }, index: 1 };
    /* W62: Schlüssel in gepfefferter Form (p1:…) — Altschlüssel zeigen keine Kennung mehr (w62-w59-nacharbeit.test.js). */
    const k = { "p1:000000r1": { bestand: "r", rolle: "planer", person: null, betrieb: 1 }, "p1:000000r2": { bestand: "r", rolle: "planer", person: null, betrieb: 0 },
      "p1:000000r3": { bestand: "r", rolle: "leitung", person: null, mandantId: "m-x", erstleitung: { mandantId: "m-x", angelegt: new Date().toISOString() } },
      "p1:000000r4": { bestand: "r", rolle: "betreiber", person: null, betrieb: 1 } };
    expect(BA.gemeinsameZugaenge(k, "r", ort, Date.now()).codes.map((c) => c.kennung)).toEqual(["000000r1"]);
  });
});

describe("B3-2 Oberfläche — Render", () => {
  let V;
  beforeAll(async () => { V = await import("../src/ansichten/zugangsuebergang.jsx"); }, 60000);
  const sitz = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [{ id: "a1", vorname: "Planung", nachname: "(bitte umbenennen)" }] } };
  const STAND = { ok: true, codes: [{ kennung: "0a1b2c3d", rolle: "planer", art: "ohnePerson", seit: "2026-12-11" },
    { kennung: "4e5f6a7b", rolle: "mitarbeiter", art: "platzhalter", person: "a1", seit: "2026-12-11" }],
  uebergang: { tag: 61, frist: 60, faellig: true, faelligAb: "2027-03-02" } };

  it("zeigt Codes mit Tag, Fälligkeit und die vier Schritte mit den bestehenden Aktionen", () => {
    const html = renderToStaticMarkup(h(V.ZugangsUebergang, { sitz, api: {}, vorgabe: STAND, oeffnePerson: () => {} }));
    expect(html).toContain("Gemeinsame Zugangscodes");
    expect(html).toContain("Tag 61 von 60");
    expect(html).toContain("Fällig seit");
    expect(html).toContain("02.03.2027");
    expect(html).toContain("11.12.2026");
    expect(html).toContain("…0a1b2c3d");
    expect(html).toContain("ohne Person");
    expect(html).toContain("Platzhalterperson");
    expect(html).toContain("Planung (bitte umbenennen)");
    expect(html).toContain("Person öffnen");
    expect((html.match(/>Sperren</g) || []).length).toBe(2);
    for (const s of ["person", "einladung", "code", "sperren"]) expect(html).toContain(`data-schritt="${s}"`);
    expect(html).toContain("Zur Personalliste");
    expect(html).toContain("Zur Einladung");
    expect(html).toContain("nie automatisch gesperrt");
    /* Muster der Betriebslage: vorhandene Bausteine (Karte, Pille), keine Farb- oder Formliterale */
    expect(html).toMatch(/class="[^"]*pille[^"]*"/);
  });

  it("nichts zu zeigen: ohne Übergang, ohne gemeinsame Codes, vor dem Laden", () => {
    for (const vorgabe of [null, { ...STAND, uebergang: null }, { ...STAND, codes: [] }])
      expect(renderToStaticMarkup(h(V.ZugangsUebergang, { sitz, api: {}, vorgabe }))).toBe("");
  });

  it("Quelltext: nur vorhandene Bausteine, keine Farb- oder Formliterale; Sperren nur nach Rückfrage über zugangSperren", async () => {
    const t = await readFile(new URL("../src/ansichten/zugangsuebergang.jsx", import.meta.url), "utf8");
    /* W198 (F32): + Sel für die Auswahl des Geltungsbereichs der BR-Codes (vorhandener Baustein). */
    /* E7-W Aktionen: + Inp für die frische Bestätigung. */
    expect(t).toMatch(/import \{ Btn, Card, CardHead, Inp, Lab, Pill, Sel \} from "\.\.\/ui\/bausteine\.jsx";/);
    expect(t).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius/);
    expect(t).not.toContain("window.confirm");
    expect(t).toMatch(/<Fenster titel="Gemeinsamen Code sperren\?"[\s\S]{0,900}sperren\(c, knopf\)/);
    expect(t).toMatch(/const sperren = async[\s\S]{0,400}api\.zugangSperren\(\{ kennung: c\.kennung \}\)/);
    expect(t).not.toMatch(/useEffect\([^)]*zugangSperren/);
  });

  it("App.jsx: im Personalbereich, nur für die Leitung und nicht im Demozugang", async () => {
    const t = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(t).toMatch(/aktiveView === "personal" && sitz\.person && sitz\.person\.rolle === "leitung" && !\(SP\.zugangsdaten\(\) \|\| \{\}\)\.demo\s*&& <ZugangsUebergang sitz=\{sitz\} oeffnePerson=\{setPerson\} \/>/);
  });
});
