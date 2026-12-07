/* ==========================================================================
   W225 — BETRIEBSBINDUNG DER ZUGÄNGE (docs/acc45/BETRIEBSBINDUNG-2026-12-07.md)

   Befund E-8: Im Demoraum öffneten Zugänge ohne Betriebskennung über ihre
   Position den jeweils anderen Betrieb. Geprüft wird:
     - reine Regeln (codeBindung, ohneKennungEindeutig, eigenerMandant,
       gespeicherterBetrieb, betriebslisteAenderung);
     - HTTP: Demo, Code-Anmeldung und laufende Sitzung ohne Kennung im Raum mit
       mehreren Betrieben — fail-closed; eindeutige Altcodes bleiben;
     - Betreiber-PUT: Anlegen, Löschen, Umsortieren bei Zugängen ohne Kennung
       abgewiesen; mit gebundenen Zugängen erlaubt, und dann öffnet keiner einen
       fremden Betrieb;
     - Wiederherstellung durch einen Menschen: /einrichten/bindung mit
       `abweichend: true`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { codeBindung, ohneKennungEindeutig, betriebslisteAenderung } from "../server/lib/erstbefuellung.mjs";
import { eigenerMandant, gespeicherterBetrieb, rollenwechselErlaubt } from "../server/lib/rechte.mjs";
import { stempelBetrieb } from "../server/lib/stempel-segmentweise.mjs";

const B3 = () => ({ mandanten: [{ id: "m-nordwacht" }, { id: "m-lindenhof" }, { id: "m-steinbach" }] });

describe("Regeln", () => {
  it("codeBindung: ohne Kennung nur eindeutig (ein Betrieb, Stelle 0), sonst abgewiesen", () => {
    expect(codeBindung(B3(), { rolle: "leitung", betrieb: 1 })).toEqual({ ok: false, mandantId: null, grund: "ohne-kennung-mehrdeutig" });
    expect(codeBindung(B3(), { rolle: "mitarbeiter" })).toMatchObject({ ok: false });
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung", betrieb: 0 })).toEqual({ ok: true, mandantId: "h", migrieren: true });
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung" })).toEqual({ ok: true, mandantId: "h", migrieren: true });
    /* Stelle 1 im Raum mit einem Betrieb: vorher still mandanten[0], jetzt abgewiesen. */
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung", betrieb: 1 })).toMatchObject({ ok: false, grund: "ohne-kennung-mehrdeutig" });
    /* Einziger Betrieb ohne Kennung: eindeutig, nichts zu binden. */
    expect(codeBindung({ mandanten: [{ name: "alt" }] }, { rolle: "leitung", betrieb: 0 })).toEqual({ ok: true, mandantId: null });
    expect(ohneKennungEindeutig(B3(), 0)).toBe(false);
    expect(ohneKennungEindeutig({ mandanten: [{ id: "h" }] }, "0")).toBe(true);
  });

  it("eigenerMandant: Kennung entscheidet; Stelle muss passen; doppelt, fremd oder außerhalb → kein Betrieb", () => {
    const b = B3();
    expect(eigenerMandant(b, { betrieb: 1, mandantId: "m-lindenhof" }).id).toBe("m-lindenhof");
    expect(eigenerMandant(b, { mandantId: "m-steinbach" }).id).toBe("m-steinbach");
    expect(eigenerMandant(b, { betrieb: 0, mandantId: "m-lindenhof" })).toBeNull();          // Stelle widerspricht
    expect(eigenerMandant(b, { betrieb: 1, mandantId: "m-weg" })).toBeNull();                 // gelöscht
    expect(eigenerMandant({ mandanten: [{ id: "x" }, { id: "x" }] }, { betrieb: 0, mandantId: "x" })).toBeNull();
    expect(eigenerMandant(b, { betrieb: 7 })).toBeNull();                                     // vorher mandanten[0]
    expect(eigenerMandant(b, { betrieb: 2 }).id).toBe("m-steinbach");
    /* Liste mit einem Betrieb (Sicht, Übermittlung): eindeutig wie bisher. */
    expect(eigenerMandant({ mandanten: [{ id: "m-steinbach" }] }, { betrieb: 2, mandantId: "m-steinbach" }).id).toBe("m-steinbach");
    expect(eigenerMandant({ mandanten: [{ id: "m-steinbach" }] }, { betrieb: 2 }).id).toBe("m-steinbach");
    expect(gespeicherterBetrieb(b, { betrieb: 7 })).toBeNull();
    expect(gespeicherterBetrieb(b, { betrieb: 0, mandantId: "m-steinbach" })).toBeNull();
    expect(gespeicherterBetrieb(b, { betrieb: 2, mandantId: "m-steinbach" }).index).toBe(2);
  });

  it("Mutationsschutz (Auflage 5): doppelte Kennung ohne Stelle, Rollenwechsel ohne eigenen Betrieb, Stempelweg", () => {
    const d = { mandanten: [{ id: "x", name: "eins" }, { id: "x", name: "zwei" }, { id: "y" }] };
    /* Ohne die Doppelprüfung in betriebsStelle fände die Kennung still den zweiten Treffer. */
    expect(eigenerMandant(d, { mandantId: "x" })).toBeNull();
    expect(eigenerMandant(d, { betrieb: 1, mandantId: "x" })).toBeNull();
    expect(eigenerMandant(d, { betrieb: 0, mandantId: "x" })).toBeNull();
    expect(gespeicherterBetrieb(d, { mandantId: "x" })).toBeNull();
    /* rollenwechselErlaubt: Findet die Sitzung im gespeicherten Bestand keinen eindeutigen Betrieb, nichts durchlassen
       (vorher: !alt → ok). */
    const pers = (rolle) => ({ id: "p", rolle, status: "aktiv", eintritt: "2020-01-01", austritt: null });
    const gesp = { mandanten: [{ id: "m1", personen: [pers("mitarbeiter")] }, { id: "m2", personen: [pers("mitarbeiter")] }] };
    const ueb = { mandanten: [{ id: "m1", personen: [pers("leitung")] }] };
    for (const sitzung of [{ rolle: "leitung", betrieb: 7 }, { rolle: "leitung", betrieb: 0, mandantId: "m2" }, { rolle: "planer", mandantId: "m9" }])
      expect(rollenwechselErlaubt(gesp, ueb, sitzung), JSON.stringify(sitzung)).toMatchObject({ ok: false });
    /* Stempelweg (Auflage 3): kein Rückfall auf den ersten Betrieb. */
    expect(stempelBetrieb(B3(), { betrieb: 7 })).toBeNull();
    expect(stempelBetrieb(B3(), { betrieb: 0, mandantId: "m-lindenhof" })).toBeNull();
    expect(stempelBetrieb(B3(), { betrieb: 1, mandantId: "m-lindenhof" }).id).toBe("m-lindenhof");
    expect(stempelBetrieb({ mandanten: [{ id: "h" }] }, { betrieb: 0 }).id).toBe("h");
    expect(stempelBetrieb(null, { betrieb: 0 })).toBeNull();
  });

  it("betriebslisteAenderung: gleiche Folge frei; keine Stellenverschiebung bei Zugängen oder Mitgliedschaften; eindeutige Kennungen", () => {
    const J = Date.parse("2026-12-07T12:00:00Z");
    const alt = { mandanten: [{ id: "a" }, { id: "b" }, { id: "c" }] };
    const L = (...x) => ({ mandanten: x.map((id) => ({ id })) });
    const gebunden = (mid) => ({ bestand: "r", rolle: "planer", mandantId: mid });
    const k = { ka: gebunden("a"), kb: gebunden("b"), kc: gebunden("c") };
    expect(betriebslisteAenderung(alt, L("a", "b", "c"), null, "r", J)).toBeNull();
    expect(betriebslisteAenderung({ mandanten: [{}] }, { mandanten: [{}] }, null, "r", J)).toBeNull();   // alter Raum bleibt bearbeitbar
    /* Ohne Stellenverschiebung frei: anhängen, am Ende löschen (KIPP-4), mehrere am Ende löschen. */
    for (const n of [L("a", "b", "c", "d"), L("a", "b"), L("a"), L()])
      expect(betriebslisteAenderung(alt, n, k, "r", J), JSON.stringify(n)).toBeNull();
    /* Opus-Fall: a, b, c gebunden, a löschen → b und c verschoben → abgewiesen; ebenso umsortieren, voranstellen. */
    for (const n of [L("b", "c"), L("a", "c"), L("c", "b", "a"), L("x", "a", "b", "c")])
      expect(betriebslisteAenderung(alt, n, k, "r", J), JSON.stringify(n)).toMatch(/verschiebt die Stelle/);
    /* Mittleres Löschen ist frei, wenn auf die verschobenen Betriebe nichts zeigt (Konsole: Mandant löschen). */
    expect(betriebslisteAenderung(alt, L("a", "c"), { ka: k.ka, kb: k.kb }, "r", J)).toBeNull();
    expect(betriebslisteAenderung(alt, L("b", "c"), { c: { bestand: "r", rolle: "betreiber" } }, "r", J)).toBeNull();
    /* Gesperrte, abgelaufene und raumfremde Zugänge zählen nicht; Mitgliedschaften (aktiv) zählen. */
    const tot = { x: { ...k.kc, gesperrt: true }, y: { ...k.kc, laeuftAb: "2026-12-01T00:00:00Z" }, z: { ...k.kc, bestand: "s" } };
    expect(betriebslisteAenderung(alt, L("a", "c"), tot, "r", J)).toBeNull();
    expect(betriebslisteAenderung(alt, L("a", "c"), {}, "r", J, [{ status: "aktiv", mandantId: "c" }])).toMatch(/verschiebt die Stelle/);
    expect(betriebslisteAenderung(alt, L("a", "c"), {}, "r", J, [{ status: "entzogen", mandantId: "c" }])).toBeNull();
    /* Nutzbarer Zugang ohne Kennung: keine Änderung der Folge, auch nicht am Ende; ein abgelaufener blockiert nicht. */
    const ohne = { bestand: "r", rolle: "leitung", betrieb: 0 };
    expect(betriebslisteAenderung(alt, L("a", "b", "c", "d"), { o: ohne }, "r", J)).toMatch(/ohne Betriebskennung/);
    expect(betriebslisteAenderung(alt, L("a", "b"), { o: ohne }, "r", J)).toMatch(/ohne Betriebskennung/);
    expect(betriebslisteAenderung(alt, L("a", "b", "c", "d"), { o: { ...ohne, laeuftAb: "2026-12-01T00:00:00Z" } }, "r", J)).toBeNull();
    expect(betriebslisteAenderung(alt, L("a", "b", "a"), {}, "r", J)).toMatch(/doppelt/);
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "a" }, {}] }, {}, "r", J)).toMatch(/Kennung/);
  });
});

/* -------------------------------------------------------------------------- HTTP */
const WIRT = "127.0.0.1:3000";
const ADMIN = "w225-verwaltung-0123456789abcdef";
let wurzel, laden, daten, einrichten, kontoSchreiben, kontoLesen, ablageSchluessel, bestandSchreiben, bestandLesenStreng, sitzungAnlegen;
let nr = 0;
const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.225.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const anmelden = (code) => anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
const lesen = (token) => anfrage(daten, "/api/bestand", { methode: "GET", token });
const betrieb = (id) => ({ id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB 1" }], personen: [] });
/** Ein Zugang, wie er vor Oktober 2026 entstand oder wie die Demozugänge heute liegen: Position ohne Kennung. */
const altcode = async (code, raum, rolle, stelle, extra = {}) => {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `Alt ${rolle} ${stelle}`, bestand: raum, rolle,
    person: null, betrieb: stelle, demo: false, angelegt: "2026-01-01T00:00:00.000Z", ...extra });
  return ablageSchluessel(code);
};
const ids = async (raum) => (await bestandLesenStreng(laden(), raum)).bestand.mandanten.map((m) => m.id);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w225-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w225-0123456789";
  process.env.CENTRIC_ADMIN = ADMIN;
  process.env.CENTRIC_DEMO = "true";
  delete process.env.CENTRIC_ERSTLEITUNG_STRENG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  ({ kontoSchreiben, kontoLesen } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ bestandSchreiben, bestandLesenStreng } = await import("../server/lib/bestand.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_DEMO;
  await rm(wurzel, { recursive: true, force: true });
});

describe("Demoraum mit vertauschten Zugängen ohne Kennung", () => {
  const RAUM = "demo-w225";
  let hL, hN;
  beforeAll(async () => {
    await bestandSchreiben(laden(), RAUM, { version: 9,
      mandanten: [betrieb("m-nordwacht"), betrieb("m-lindenhof"), betrieb("m-steinbach")] }, { durch: "Pruefung" });
    /* Wie in Produktion: „Lindenhof“ zeigt auf Stelle 0 (Nordwacht), „Nordwacht“ auf Stelle 1 (Lindenhof). */
    hL = await altcode("DEMO-LIND-0001", RAUM, "leitung", 0, { demo: true, id: "dlind", name: "Seniorenzentrum Lindenhof" });
    hN = await altcode("DEMO-NORD-0002", RAUM, "leitung", 1, { demo: true, id: "dnord", name: "Nordwacht" });
  });

  it("/api/demo, Code-Anmeldung und laufende Sitzung ohne Kennung: abgewiesen, kein Betrieb geöffnet", async () => {
    const d = await anfrage(daten, "/api/demo", { rumpf: { id: "dlind" } });
    expect(d.status).toBe(403);
    expect(d.token).toBeFalsy();
    const c = await anmelden("DEMO-NORD-0002");
    expect(c.status).toBe(403);
    expect(c.token).toBeFalsy();
    /* Eine Demositzung von vor W225 (ohne Kennung) endet bei der nächsten Anfrage. */
    const alt = (await sitzungAnlegen({ bestand: RAUM, name: "Lindenhof", rolle: "leitung", person: null, betrieb: 0,
      mandantId: null, konto: hL, demo: true }, 60 * 60 * 1000)).token;
    const r = await lesen(alt);
    expect(r.status).toBe(401);
    expect(JSON.stringify(r)).not.toContain("m-nordwacht");
    expect((await lesen(alt)).status).toBe(401);
  });

  it("Wiederherstellung durch einen Menschen: Trockenlauf, dann ausdrücklich umbinden; danach der richtige Betrieb", async () => {
    const t = await anfrage(einrichten, `/einrichten/bindung?bestand=${RAUM}`, { methode: "GET", token: ADMIN });
    expect(t.status).toBe(200);
    expect(t.zugaenge.find((z) => z.kennung === hL.slice(-8))).toMatchObject({ betrieb: 0, mandantId: null, aktuell: { id: "m-nordwacht" } });
    /* Ohne Bestätigung wird nicht gegen die Position gebunden. */
    const ohne = await anfrage(einrichten, "/einrichten/bindung", { token: ADMIN, rumpf: { bestand: RAUM,
      zuordnung: [{ kennung: hL.slice(-8), mandantId: "m-lindenhof" }] } });
    expect(ohne.ergebnis[0]).toMatchObject({ gebunden: false });
    expect((await kontoLesen(laden(), hL)).mandantId).toBeUndefined();
    /* Unbekannte Kennung: auch mit Bestätigung nichts. */
    const unbekannt = await anfrage(einrichten, "/einrichten/bindung", { token: ADMIN, rumpf: { bestand: RAUM,
      zuordnung: [{ kennung: hL.slice(-8), mandantId: "m-gibtsnicht", abweichend: true }] } });
    expect(unbekannt.ergebnis[0]).toMatchObject({ gebunden: false });
    const mit = await anfrage(einrichten, "/einrichten/bindung", { token: ADMIN, rumpf: { bestand: RAUM, zuordnung: [
      { kennung: hL.slice(-8), mandantId: "m-lindenhof", abweichend: true },
      { kennung: hN.slice(-8), mandantId: "m-nordwacht", abweichend: true }] } });
    expect(mit.status).toBe(200);
    expect(mit.ergebnis.map((e) => [e.gebunden, e.mandantId, e.betrieb])).toEqual([[true, "m-lindenhof", 1], [true, "m-nordwacht", 0]]);
    expect(await kontoLesen(laden(), hL)).toMatchObject({ mandantId: "m-lindenhof", betrieb: 1, umgebundenVon: 0 });
    const d = await anfrage(daten, "/api/demo", { rumpf: { id: "dlind" } });
    expect(d.status, JSON.stringify(d)).toBe(200);
    const r = await lesen(d.token);
    expect(r.status).toBe(200);
    expect(r.bestand.mandanten.map((m) => m.id)).toEqual(["m-lindenhof"]);
  });

  it("Umbindung: doppelte Kennung, fremde Person, abweichende Rolle, Kundenraum — nichts gebunden (Auflagen 2 und 5)", async () => {
    const bind = (raum, zuordnung) => anfrage(einrichten, "/einrichten/bindung", { token: ADMIN, rumpf: { bestand: raum, zuordnung } });
    /* Doppelte Kennung im Raum: weder passend noch abweichend. */
    const RD = "demo-w225-doppelt";
    const w = await bestandSchreiben(laden(), RD, { version: 9, mandanten: [betrieb("x"), betrieb("x"), betrieb("y")] }, { durch: "Pruefung" });
    expect(w.ok, JSON.stringify(w)).toBe(true);
    {
      const hd = await altcode("DEMO-DOPP-0003", RD, "leitung", 0, { demo: true, id: "ddopp" });
      for (const abweichend of [false, true]) {
        const r = await bind(RD, [{ kennung: hd.slice(-8), mandantId: "x", abweichend }]);
        expect(r.ergebnis[0]).toMatchObject({ gebunden: false, grund: "Kennung im Raum nicht eindeutig" });
      }
      expect((await kontoLesen(laden(), hd)).mandantId).toBeUndefined();
    }
    /* Person und Rolle im Zielbetrieb. */
    const RP = "demo-w225-person";
    const pers = (id, rolle) => ({ id, vorname: "P", nachname: id, rolle, bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
      austritt: null, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
    await bestandSchreiben(laden(), RP, { version: 9, mandanten: [
      { ...betrieb("p1"), personen: [pers("a", "planer")] }, { ...betrieb("p2"), personen: [pers("a", "mitarbeiter"), pers("b", "planer")] }] },
    { durch: "Pruefung" });
    const ha = await altcode("DEMO-PERS-000A", RP, "planer", 0, { demo: true, id: "dpa", person: "a" });
    const hc = await altcode("DEMO-PERS-000C", RP, "planer", 0, { demo: true, id: "dpc", person: "c" });
    const r = await bind(RP, [{ kennung: ha.slice(-8), mandantId: "p2", abweichend: true }, { kennung: hc.slice(-8), mandantId: "p2", abweichend: true }]);
    expect(r.ergebnis.map((e) => [e.gebunden, e.grund])).toEqual([[false, "Rolle der Person im Zielbetrieb weicht ab"], [false, "Person im Zielbetrieb nicht aktiv"]]);
    /* Kundenraum (kein Demo, mit Leitung): Umbindung gesperrt wie das Anlegen neuer Zugänge. */
    const RK = "w225-kunde";
    await bestandSchreiben(laden(), RK, { version: 9, mandanten: [{ ...betrieb("k1"), personen: [pers("l", "leitung")] },
      { ...betrieb("k2"), personen: [pers("l", "leitung")] }] }, { durch: "Pruefung" });
    const hk = await altcode("W225-KUND-0001", RK, "leitung", 0, { person: "l" });
    const rk = await bind(RK, [{ kennung: hk.slice(-8), mandantId: "k2", abweichend: true }]);
    expect(rk.ergebnis[0].gebunden).toBe(false);
    expect((await kontoLesen(laden(), hk)).mandantId).toBeUndefined();
    /* Ohne Umbindung (Position passt) geht die Bindung im Kundenraum weiter. */
    const rk2 = await bind(RK, [{ kennung: hk.slice(-8), mandantId: "k1" }]);
    expect(rk2.ergebnis[0]).toMatchObject({ gebunden: true, mandantId: "k1" });
  });

  it("abgelaufener Demozugang: auch /api/demo weist ab", async () => {
    await kontoSchreiben(laden(), hN, { ...(await kontoLesen(laden(), hN)), laeuftAb: "2026-01-02T00:00:00.000Z" });
    expect((await anfrage(daten, "/api/demo", { rumpf: { id: "dnord" } })).status).toBe(403);
  });
});

describe("Raum mit einem Betrieb: eindeutige Altcodes bleiben", () => {
  it("Stelle 0 ohne Kennung: Anmeldung gelingt und bindet; Stelle 1 (vorher still Betrieb 0): abgewiesen", async () => {
    const RAUM = "w225-einzel";
    await bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("haus")] }, { durch: "Pruefung" });
    const h0 = await altcode("W225-EINZ-0000", RAUM, "planer", 0);
    const a = await anmelden("W225-EINZ-0000");
    expect(a.token, JSON.stringify(a)).toBeTruthy();
    expect((await kontoLesen(laden(), h0)).mandantId).toBe("haus");
    expect((await lesen(a.token)).status).toBe(200);
    await altcode("W225-EINZ-0001", RAUM, "planer", 1);
    expect((await anmelden("W225-EINZ-0001")).status).toBe(403);
  });
});

describe("Betreiber ändert die Betriebsliste", () => {
  const RAUM = "w225-mehr";
  let betreiber;
  const schreiben = async (mandanten) => {
    const g = await lesen(betreiber);
    expect(g.status, g.fehler).toBe(200);
    const b = JSON.parse(JSON.stringify(g.bestand));
    const nachId = new Map(b.mandanten.map((m) => [m.id, m]));
    b.mandanten = mandanten.map((id) => nachId.get(id) || betrieb(id));
    return anfrage(daten, "/api/bestand", { methode: "PUT", token: betreiber, rumpf: { bestand: b, etag: g.etag } });
  };
  beforeAll(async () => {
    await bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m1")] }, { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("W225-BETR-EIBE"), { name: "Betreiber W225", bestand: RAUM, rolle: "betreiber",
      person: null, betrieb: 0, demo: false, angelegt: "2026-11-13T08:00:00.000Z" });
    const s = await anmelden("W225-BETR-EIBE");
    expect(s.status, s.fehler).toBe(200);
    betreiber = s.token;
  });

  it("ungebundener Zugang im Raum: Anlegen, Voranstellen, Umsortieren, Löschen abgewiesen (409), nichts geändert", async () => {
    const h = await altcode("W225-MEHR-ALT0", RAUM, "planer", 0);
    for (const folge of [["m1", "m2"], ["m0", "m1"], []]) {
      const w = await schreiben(folge);
      expect(w.status, JSON.stringify(w)).toBe(409);
      expect(w.code).toBe("BETRIEBSLISTE_BINDUNG");
      expect(await ids(RAUM)).toEqual(["m1"]);
    }
    /* Die Folge bleibt: Bearbeiten geht weiter. */
    expect((await schreiben(["m1"])).status).toBe(200);
    /* Nach der Bindung (hier: Anmeldung im eindeutigen Raum) ist der Weg frei. */
    expect((await anmelden("W225-MEHR-ALT0")).token).toBeTruthy();
    expect((await kontoLesen(laden(), h)).mandantId).toBe("m1");
  });

  it("gebundene Zugänge: Anhängen und Löschen am Ende frei; Verschieben betroffener Betriebe 409 — niemand ausgesperrt", async () => {
    const w = await schreiben(["m1", "m2"]);
    expect(w.status, JSON.stringify(w)).toBe(200);
    const doppelt = await schreiben(["m1", "m2", "m1"]);
    expect([409, 422]).toContain(doppelt.status);   // doppelte Kennung: schon eine frühere Prüfung weist ab (422)
    expect(await ids(RAUM)).toEqual(["m1", "m2"]);
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-ZWEI"), { name: "Planer m2", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 1, mandantId: "m2", demo: false, angelegt: "2026-12-07T08:00:00.000Z" });
    expect((await schreiben(["m1", "m2", "m3"])).status).toBe(200);
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-DREI"), { name: "Planer m3", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 2, mandantId: "m3", demo: false, angelegt: "2026-12-07T08:00:00.000Z" });
    const s = [await anmelden("W225-MEHR-ALT0"), await anmelden("W225-MEHR-ZWEI"), await anmelden("W225-MEHR-DREI")];
    expect(s.map((x) => x.status)).toEqual([200, 200, 200]);
    /* Opus-Fall: m1, m2, m3 gebunden, m1 löschen — 409, nichts geändert. Ebenso umsortieren und voranstellen. */
    for (const folge of [["m2", "m3"], ["m1", "m3", "m2"], ["m0", "m1", "m2", "m3"]]) {
      const r = await schreiben(folge);
      expect(r.status, folge.join()).toBe(409);
      expect(r.code).toBe("BETRIEBSLISTE_BINDUNG");
      expect(await ids(RAUM)).toEqual(["m1", "m2", "m3"]);
    }
    /* Löschen am Ende (wie KIPP-4): frei. Der Zugang des gelöschten Betriebs findet ihn nicht mehr, die anderen bleiben. */
    expect((await schreiben(["m1", "m2"])).status).toBe(200);
    expect((await lesen(s[2].token)).status).toBe(401);
    expect((await anmelden("W225-MEHR-DREI")).status).toBe(403);
    const sicht = [];
    for (const x of s.slice(0, 2)) sicht.push((await lesen(x.token)).bestand.mandanten.map((m) => m.id));
    expect(sicht).toEqual([["m1"], ["m2"]]);
    /* Mit derselben Kennung wieder angehängt (KIPP-4): Stelle und Kennung passen wieder. */
    expect((await schreiben(["m1", "m2", "m3"])).status).toBe(200);
    const d = await anmelden("W225-MEHR-DREI");
    expect((await lesen(d.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m3"]);
    /* Mittleres Löschen ohne Zugänge auf die verschobenen Betriebe: erst sperren, dann frei. */
    const { kontoAendern } = await import("../server/lib/konten.mjs");
    await kontoAendern(laden(), ablageSchluessel("W225-MEHR-DREI"), (k) => ({ ...k, gesperrt: true }));
    /* m2 löschen: m3 rückt vor, auf m3 zeigt nichts Nutzbares mehr → frei. Der Zugang von m2 findet nichts mehr. */
    expect((await schreiben(["m1", "m3"])).status).toBe(200);
    expect(await ids(RAUM)).toEqual(["m1", "m3"]);
    expect((await anmelden("W225-MEHR-ZWEI")).status).toBe(403);
    expect((await lesen((await anmelden("W225-MEHR-ALT0")).token)).bestand.mandanten.map((m) => m.id)).toEqual(["m1"]);
  });

  it("wird die Folge außerhalb der Anwendung verschoben (Rückspielen), bleiben Code und Sitzung fail-closed", async () => {
    const a = await anmelden("W225-MEHR-ALT0");
    expect((await lesen(a.token)).status).toBe(200);
    await bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m3"), betrieb("m1")] }, { durch: "Pruefung" });
    /* m1 steht jetzt an Stelle 1: Sitzung und Code (Stelle 0, Kennung m1) öffnen nicht m3, sondern nichts. */
    const r = await lesen(a.token);
    expect(r.status).toBe(401);
    expect(JSON.stringify(r)).not.toContain("m3");
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
  });
});
