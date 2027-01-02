/* ==========================================================================
   W198 Teil 2 und 3 (F32, Einschaltvoraussetzung von CENTRIC_BR_GELTUNG_SERVER):
   - Die Leitung (org.edit, persönlich) setzt in der bestehenden Zugangsverwaltung die Einheit bzw. „ALLE“ eines
     Betriebsratszugangs ohne Person: POST /api/zugang-br-einheit — nur mit Schalter (sonst 404), serverseitig geprüft,
     nur im eigenen Betrieb, protokolliert, laufende Sitzungen des Codes enden (die neue Einräumung gilt ab der nächsten
     Anmeldung).
   - Inventur-Hilfe: GET /api/zugaenge-gemeinsam liefert mit Schalter `brGeltung` (BR-Codes ohne Person mit Einheit und Art).
   - Teil 3: Begründungstexte in `unterschreitungen` gehen an den Betriebsrat einer Einheit nicht hinaus (Einträge tragen keine
     Einheit; der freie Grund kann Personen nennen).
   Ohne Schalter: alles wie vorher. Nur synthetische Daten, Temp-Ordner.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const N = "CENTRIC_BR_GELTUNG_SERVER";
const WIRT = "127.0.0.1:3000";
const RAUM = "w198-br";
let wurzel, laden, daten, sitzungAnlegen, kontoSchreiben, kontoLesenStreng, ablageSchluessel, B, BE, spurLesen;
const umgebung = {};
const T = {};
let nr = 0;
const CODES = { leitung: "W198-LEIT-UNG01", brOhne: "W198-BROH-NEEE1", brAlle: "W198-BRAL-LEEE1", brMit: "W198-BRMI-TTTT1",
  brFremd: "W198-BRFR-EMDD1", planer: "W198-PLAN-OHNE1" };
const kurz = (c) => ablageSchluessel(c).slice(-8);
const konto = (code, felder) => kontoSchreiben(laden(), ablageSchluessel(code), {
  name: `Name ${code}`, bestand: RAUM, rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-12-01T10:00:00.000Z", ...felder });
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id) => ({ id, name: `Betrieb ${id} (synthetisch)`, status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("b1", "betriebsrat")],
  einstellungen: {}, abweichungen: {}, anfragen: [], nachrichten: [], abwesenheiten: [] });
const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.198.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const setzen = (token, rumpf) => anfrage("/api/zugang-br-einheit", { methode: "POST", token, rumpf });
const gespeichert = async (code) => kontoLesenStreng(laden(), ablageSchluessel(code));

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", N]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w198b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w198-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  spurLesen = schutz.spurLesen;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben, kontoLesenStreng } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  BE = await import("../server/lib/br-einheit.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m-a"), betrieb("m-b")] }, { durch: "Pruefung" });
  await konto(CODES.leitung, { rolle: "leitung", person: "l1" });
  await konto(CODES.brOhne, {});
  await konto(CODES.brAlle, { gruppe: "ALLE" });
  await konto(CODES.brMit, { person: "b1" });
  await konto(CODES.brFremd, { mandantId: "m-b", betrieb: 1 });
  await konto(CODES.planer, { rolle: "planer" });
  const sitz = (rolle, extra = {}) => {
    const person = Object.hasOwn(extra, "person") ? extra.person : rolle === "leitung" ? "l1" : "p1";
    const mandantId = Object.hasOwn(extra, "mandantId") ? extra.mandantId : "m-a";
    const passtZuLeitung = rolle === "leitung" && person === "l1" && mandantId === "m-a";
    return sitzungAnlegen({ bestand: RAUM, name: "Lea Leitung", rolle, person,
      betrieb: 0, mandantId, ...(passtZuLeitung ? { konto: ablageSchluessel(CODES.leitung) } : {}), zweifaktor: true, ...extra }, 3600000).then((x) => x.token);
  };
  T.leitung = await sitz("leitung");
  T.planer = await sitz("planer");
  T.demo = await sitz("leitung", { demo: true });
  T.ohnePerson = await sitz("leitung", { person: null });
  T.platzhalter = await sitz("leitung", { platzhalter: true });
  T.betreiber = await sitz("betreiber", { person: null, mandantId: null });
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Bibliothek", () => {
  const m = betrieb("m-a");
  it("Wert der Einräumung: Einheit des eigenen Betriebs oder ALLE, sonst null", () => {
    expect(BE.brEinheitWert("e2", m)).toBe("e2");
    expect(BE.brEinheitWert("ALLE", m)).toBe("ALLE");
    for (const w of [null, "", "e9", "alle", 1, {}, " e1"]) expect(BE.brEinheitWert(w, m)).toBeNull();
  });
  it("Opus-Punkt 2: hat der Betrieb eine Einheit mit der Kennung „ALLE“, ist der Wert mehrdeutig — abgewiesen, nicht als Option", () => {
    const x = { ...m, einheiten: [...m.einheiten, { id: "ALLE", name: "Alle (Einheit)" }] };
    expect(BE.brEinheitWert("ALLE", x)).toBeNull();
    expect(BE.brEinheitWert("e1", x)).toBe("e1");
    expect(BE.brEinheitArt(x, { gruppe: "ALLE" })).toBe("mehrdeutig");
    const inv = BE.brZugangsInventur({}, "r", { betrieb: x, index: 0 }, Date.now()); // zeit-ok: leere Kontenliste, die Zeit wirkt nur auf Ablaufprüfung der Konten
    expect(inv.einheiten.map((e) => e.id)).toEqual(["e1", "e2"]);
  });
  it("Art einer gespeicherten Einräumung (wie die Anmeldung: einheit vor gruppe)", () => {
    expect(BE.brEinheitArt(m, { gruppe: "e1" })).toBe("einheit");
    expect(BE.brEinheitArt(m, { gruppe: "ALLE" })).toBe("alle");
    expect(BE.brEinheitArt(m, { gruppe: null })).toBe("keine");
    expect(BE.brEinheitArt(m, { gruppe: "" })).toBe("keine");
    expect(BE.brEinheitArt(m, { gruppe: "e9" })).toBe("unbekannt");
    expect(BE.brEinheitArt(m, { einheit: "e9", gruppe: "e1" })).toBe("unbekannt");
  });
});

describe("ohne Schalter: unverändert", () => {
  beforeAll(() => { delete process.env[N]; });
  it("POST /api/zugang-br-einheit → 404, nichts gespeichert; die Übersicht trägt kein brGeltung", async () => {
    const r = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e1" });
    expect(r.status).toBe(404);
    expect((await gespeichert(CODES.brOhne)).gruppe).toBeUndefined();
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    expect(g.status, g.roh).toBe(200);
    expect(g).not.toHaveProperty("brGeltung");
  });
});

describe("mit Schalter", () => {
  beforeAll(() => { process.env[N] = "true"; });
  afterAll(() => { delete process.env[N]; });

  it("Inventur: BR-Codes ohne Person des eigenen Betriebs mit Einheit und Art; offene gezählt; keine Codes oder Prüfsummen", async () => {
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    expect(g.status, g.roh).toBe(200);
    expect(g.brGeltung.codes).toEqual([
      { kennung: kurz(CODES.brAlle), einheit: "ALLE", art: "alle", seit: "2026-12-01" },
      { kennung: kurz(CODES.brOhne), einheit: null, art: "keine", seit: "2026-12-01" },
    ].sort((a, b) => a.kennung.localeCompare(b.kennung)));
    expect(g.brGeltung.offen).toBe(1);
    expect(g.brGeltung.einheiten).toEqual([{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }]);
    for (const c of Object.values(CODES)) { expect(g.roh).not.toContain(c); expect(g.roh).not.toContain(ablageSchluessel(c).slice(0, 16)); }
  });

  it("Rollen: nur die Leitung persönlich (nicht Planung, Demo, ohne Person, Platzhalter, Betreiber); protokolliert", async () => {
    for (const k of ["planer", "demo", "ohnePerson", "platzhalter", "betreiber"]) {
      const r = await setzen(T[k], { kennung: kurz(CODES.brOhne), einheit: "e1" });
      expect(r.status, `${k}: ${r.roh}`).toBe(403);
    }
    expect((await gespeichert(CODES.brOhne)).gruppe).toBeUndefined();
    const z = (await spurLesen(1)).filter((x) => x.art === "zugaenge" && x.ausgang === "abgewiesen" && /Geltungsbereich/.test(x.zusatz || ""));
    expect(z.length).toBeGreaterThanOrEqual(5);
  });

  it("Eingaben: ungültige Kennung 400, unbekannte/fremde Einheit 400, BR mit Person, fremder Betrieb, andere Rolle → 404", async () => {
    expect((await setzen(T.leitung, { kennung: "xyz", einheit: "e1" })).status).toBe(400);
    const u = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e9" });
    expect(u.status).toBe(400);
    expect(u.code).toBe(BE.BR_EINHEIT_UNGUELTIG);
    for (const c of [CODES.brMit, CODES.brFremd, CODES.planer, CODES.leitung]) {
      const r = await setzen(T.leitung, { kennung: kurz(c), einheit: "e1" });
      expect(r.status, `${c}: ${r.roh}`).toBe(404);
      const k = await gespeichert(c);
      expect(k.gruppe).toBeUndefined();
    }
  });

  it("Leitung setzt Einheit, dann ALLE: gespeichert (gruppe), protokolliert mit alt → neu, Sitzungen des Codes enden", async () => {
    const brSitz = (await sitzungAnlegen({ bestand: RAUM, name: "BR", rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m-a",
      konto: ablageSchluessel(CODES.brOhne), einheit: null }, 3600000)).token;
    const a = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e2" });
    expect(a.status, a.roh).toBe(200);
    expect(a).toMatchObject({ ok: true, kennung: kurz(CODES.brOhne), einheit: "e2", vorher: null, beendet: 1 });
    expect(await gespeichert(CODES.brOhne)).toMatchObject({ gruppe: "e2", rolle: "betriebsrat", person: null });
    expect((await anfrage("/api/bestand", { token: brSitz })).status).toBe(401);
    const b = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "ALLE" });
    expect(b).toMatchObject({ ok: true, einheit: "ALLE", vorher: "e2" });
    expect((await gespeichert(CODES.brOhne)).gruppe).toBe("ALLE");
    const z = (await spurLesen(1)).filter((x) => x.art === "zugaenge" && x.ausgang === "erfolg" && /Geltungsbereich/.test(x.zusatz || ""));
    expect(z.map((x) => x.zusatz)).toEqual(expect.arrayContaining([
      `Geltungsbereich Betriebsrat-Zugang …${kurz(CODES.brOhne)}: keine → e2`,
      `Geltungsbereich Betriebsrat-Zugang …${kurz(CODES.brOhne)}: e2 → ALLE`]));
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    expect(g.brGeltung.offen).toBe(0);
  });

  it("eine gespeicherte Feldeinheit (einheit vor gruppe) wird mitgesetzt, damit die Anmeldung den neuen Wert sieht", async () => {
    await konto("W198-BREI-NHEI1", { einheit: "e9" });
    const a = await setzen(T.leitung, { kennung: kurz("W198-BREI-NHEI1"), einheit: "e1" });
    expect(a).toMatchObject({ ok: true, vorher: "e9", einheit: "e1" });
    expect(await gespeichert("W198-BREI-NHEI1")).toMatchObject({ einheit: "e1", gruppe: "e1" });
  });

  it("aktive Pause der Intelligence-Funktionen: Umstellen gesperrt (wie Anlegen und Sperren von BR-Zugängen)", async () => {
    const M = "w198-pause";
    /* Eine gesetzte Pause; ist sie formal unlesbar, gilt sie ebenso als pausiert (fail closed, kiBrPauseAktiv). */
    const mit = { ...betrieb("m-a"), einstellungen: { kiSteuerung: { pause: { aktiv: true, am: "2026-12-01T00:00:00.000Z" } } } };
    await B.bestandSchreiben(laden(), M, { version: 9, mandanten: [mit] }, { durch: "Pruefung" });
    await konto("W198-PAUS-EBRR1", { bestand: M });
    const t = (await sitzungAnlegen({ bestand: M, name: "L", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-a", zweifaktor: true }, 3600000)).token;
    const r = await setzen(t, { kennung: kurz("W198-PAUS-EBRR1"), einheit: "e1" });
    expect(r.status, r.roh).toBe(403);
    expect((await kontoLesenStreng(laden(), ablageSchluessel("W198-PAUS-EBRR1"))).gruppe).toBeUndefined();
  });
});

describe("Teil 3: unterschreitungen für den Betriebsrat einer Einheit", () => {
  it("brGeltungFiltern: Grund geleert und markiert, Datum/Dienst/durch bleiben; ohne Grund unverändert", async () => {
    const S = await import("../server/lib/sicht.mjs");
    const m = { ...betrieb("m-a"), unterschreitungen: [
      { id: "u1", datum: "2026-12-03", dienstId: "F", grund: "Frau Muster (erfunden) krank", durch: "Lea Leitung", zeit: "x" },
      { id: "u2", datum: "2026-12-04", dienstId: "S", grund: "", durch: "Lea Leitung", zeit: "y" }] };
    const aus = S.brGeltungFiltern(m, m, "e1");
    expect(aus.unterschreitungen).toEqual([
      { id: "u1", datum: "2026-12-03", dienstId: "F", grund: "", grundVerborgen: true, durch: "Lea Leitung", zeit: "x" },
      { id: "u2", datum: "2026-12-04", dienstId: "S", grund: "", durch: "Lea Leitung", zeit: "y" }]);
    expect(JSON.stringify(aus)).not.toContain("Muster");
  });
});

describe("Oberfläche (bestehende Karte der Zugangsverwaltung)", () => {
  let V;
  beforeAll(async () => { V = await import("../src/ansichten/zugangsuebergang.jsx"); }, 60000);
  const sitz = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [] } };
  const BR = { codes: [{ kennung: "0a1b2c3d", einheit: null, art: "keine", seit: "2026-12-01" },
    { kennung: "4e5f6a7b", einheit: "e1", art: "einheit", seit: "2026-12-01" }], offen: 1,
  einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }] };
  it("ohne brGeltung (Schalter aus) und ohne Übergang: nichts", () => {
    expect(renderToStaticMarkup(h(V.ZugangsUebergang, { sitz, api: {}, vorgabe: { ok: true, codes: [], uebergang: null } }))).toBe("");
  });
  it("mit brGeltung: Liste der BR-Codes, Auswahl Einheit oder ALLE, offene markiert", () => {
    const html = renderToStaticMarkup(h(V.ZugangsUebergang, { sitz, api: {}, vorgabe: { ok: true, codes: [], uebergang: null, brGeltung: BR } }));
    expect(html).toContain("data-br-geltung");
    expect(html).toContain("…0a1b2c3d");
    expect(html).toContain("…4e5f6a7b");
    expect(html).toContain("Alle Einheiten");
    expect(html).toContain(">E2<");
    expect(html).toContain("nicht festgelegt");
    expect(html).toMatch(/aria-label="Geltungsbereich …0a1b2c3d"/);
  });
});

describe("W225: BR-Zugang ohne Betriebskennung wird nicht über die Stelle zugeordnet", () => {
  const CODE = "W198-BRLO-SEEE1";
  it("mehrere Betriebe: weder in der Inventur noch änderbar; ein Betrieb an Stelle 0: wie bisher", async () => {
    process.env[N] = "true";
    await konto(CODE, { mandantId: undefined, betrieb: 0 });
    const vorher = await gespeichert(CODE);
    const r = await setzen(T.leitung, { kennung: kurz(CODE), einheit: "e1" });
    expect(r.status, r.roh).toBe(404);
    expect(await gespeichert(CODE)).toEqual(vorher);
    const inv = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    expect(inv.status, inv.roh).toBe(200);
    expect(inv.brGeltung.codes.some((z) => z.kennung === kurz(CODE))).toBe(false);
    const k = { x: { rolle: "betriebsrat", betrieb: 0, angelegt: "2026-12-01T10:00:00.000Z" } };
    expect(Object.keys(BE.brKontenGebunden(k, { mandanten: [betrieb("m-a")] }))).toEqual(["x"]);
    expect(Object.keys(BE.brKontenGebunden(k, { mandanten: [betrieb("m-a"), betrieb("m-b")] }))).toEqual([]);
  });
});
