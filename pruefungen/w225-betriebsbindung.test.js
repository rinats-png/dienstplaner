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
import { eigenerMandant, gespeicherterBetrieb } from "../server/lib/rechte.mjs";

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

  it("betriebslisteAenderung: gleiche Folge frei; sonst eindeutige Kennungen und keine ungebundenen Zugänge", () => {
    const konten = { a: { bestand: "r", rolle: "leitung", betrieb: 0 }, b: { bestand: "r", rolle: "leitung", betrieb: 1, mandantId: "m2" } };
    const alt = { mandanten: [{ id: "m1" }, { id: "m2" }] };
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m1" }, { id: "m2" }] }, null, "r")).toBeNull();
    expect(betriebslisteAenderung({ mandanten: [{}] }, { mandanten: [{}] }, null, "r")).toBeNull();   // alter Raum bleibt bearbeitbar
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m2" }, { id: "m1" }] }, konten, "r")).toMatch(/ohne Betriebskennung/);
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m2" }] }, konten, "r")).toMatch(/ohne Betriebskennung/);
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] }, konten, "r")).toMatch(/ohne Betriebskennung/);
    /* Gesperrte, Betreiber- und andere Räume zählen nicht. */
    const nurGebunden = { ...konten, a: { ...konten.a, gesperrt: true }, c: { bestand: "r", rolle: "betreiber" }, d: { bestand: "s", rolle: "leitung" } };
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m2" }, { id: "m1" }] }, nurGebunden, "r")).toBeNull();
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m1" }, { id: "m1" }] }, {}, "r")).toMatch(/doppelt/);
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "m1" }, { name: "neu" }] }, {}, "r")).toMatch(/Kennung/);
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

  it("gebundene Zugänge: Voranstellen, Umsortieren, Löschen erlaubt — keiner öffnet danach einen fremden Betrieb", async () => {
    const w = await schreiben(["m1", "m2"]);
    expect(w.status, JSON.stringify(w)).toBe(200);
    expect(await ids(RAUM)).toEqual(["m1", "m2"]);
    const doppelt = await schreiben(["m1", "m1"]);
    expect([409, 422]).toContain(doppelt.status);   // doppelte Kennung: schon eine frühere Prüfung weist ab (422)
    expect(await ids(RAUM)).toEqual(["m1", "m2"]);
    /* Zwei gebundene Codes und ihre Sitzungen. */
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-ZWEI"), { name: "Planer m2", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 1, mandantId: "m2", demo: false, angelegt: "2026-12-07T08:00:00.000Z" });
    const s1 = await anmelden("W225-MEHR-ALT0");
    const s2 = await anmelden("W225-MEHR-ZWEI");
    expect([s1.status, s2.status]).toEqual([200, 200]);
    expect((await lesen(s2.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);

    /* Umsortieren: beide Sitzungen und Anmeldungen fail-closed, keine sieht den anderen Betrieb. */
    expect((await schreiben(["m2", "m1"])).status).toBe(200);
    for (const t of [s1.token, s2.token]) {
      const r = await lesen(t);
      expect(r.status).toBe(401);
    }
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
    expect((await anmelden("W225-MEHR-ZWEI")).status).toBe(403);

    /* Zurück in die alte Folge: die Codes gelten wieder (nichts gesperrt, nichts im Widerrufbuch). */
    expect((await schreiben(["m1", "m2"])).status).toBe(200);
    const s2b = await anmelden("W225-MEHR-ZWEI");
    expect((await lesen(s2b.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);

    /* Löschen von m1: der Code für m1 öffnet nichts (kein Rückfall auf den verbleibenden Betrieb m2). */
    expect((await schreiben(["m2"])).status).toBe(200);
    const s1c = await anmelden("W225-MEHR-ALT0");
    expect(s1c.status).toBe(403);
    expect(s1c.token).toBeFalsy();
    /* Der Code für m2 (Stelle 1, Liste jetzt einelementig): sein eigener Betrieb, eindeutig über die Kennung. */
    const s2c = await anmelden("W225-MEHR-ZWEI");
    expect((await lesen(s2c.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);
  });
});
