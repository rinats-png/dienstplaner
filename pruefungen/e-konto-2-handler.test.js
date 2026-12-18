/* ==========================================================================
   E-KONTO-2 B über den Handler (PUT /api/bestand und Teilspeicherung): Startsaldo je Person.
   Die Leitung speichert; Planung, Beschäftigte, Betriebsrat und die Planung mit Demo-Merkmal ändern nichts; ein anderer Raum
   bleibt unberührt; ein Kontobeginn ist nötig; nach einem Abschluss ab dem Kontobeginn gesperrt (409/422 mit Klartext).
   Nur erfundene Daten, Wegwerfablage.

   Aufruf: npx vitest run pruefungen/e-konto-2-handler.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: rolle === "leitung" || rolle === "planer" || rolle === "betriebsrat" || rolle === "kunde" ? "ALLE" : "e1",
  status: "aktiv", eintritt: "2020-01-01", stundenuebertrag: 5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = ({ kb = "2026-11-01", extra = {}, a1 = {} } = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("k1", "kunde"), person("b1", "betriebsrat"), person("a1", "mitarbeiter", a1)],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...(kb ? { kontobeginn: kb } : {}) },
  abweichungen: {}, abwesenheiten: [], bestaetigungen: [], nachrichten: [], anfragen: [], aenderungen: [], erfassung: {}, einstempeln: {}, ...extra });
const bestand = (o) => ({ version: 9, stand: 1, mandanten: [betrieb(o)] });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const mitA1 = (b, extra) => ({ ...b, mandanten: b.mandanten.map((m) => ({ ...m, personen: m.personen.map((p) => (p.id === "a1" ? { ...p, ...extra } : p)) })) });
const a1Von = (b) => b.mandanten[0].personen.find((p) => p.id === "a1");

describe("Startsaldo über den Handler", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, zustand, laden, daten, B, G, sitzungAnlegen, nr = 0;
  async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.0.${nr % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
    const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }
  const SITZ = { leitung: ["l1", "leitung"], planer: ["p1", "planer"], kunde: ["k1", "kunde"], betriebsrat: ["b1", "betriebsrat"], mitarbeiter: ["a1", "mitarbeiter"] };
  const raum = async (name, o) => {
    await B.bestandSchreiben(laden(), name, G.personenAngleichen(G.uebergabenAngleichen(bestand(o))), { durch: "Pruefung" });
  };
  const token = async (name, wer, extra = {}) => {
    const [person, rolle] = SITZ[wer];
    return (await sitzungAnlegen({ bestand: name, name: `V N${person}`, rolle, person, betrieb: 0, mandantId: "m1", einheit: null, ...extra }, 3600_000)).token;
  };
  const gespeichert = async (name) => a1Von(await B.bestandLesenStreng(laden(), name).then((x) => x.bestand));
  const speichern = async (name, wer, startsaldo, extra) => {
    const t = await token(name, wer, extra);
    const g = await anfrage("bestand", { token: t });
    return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: mitA1(g.bestand, { startsaldo }), etag: g.etag, durch: "Pruefung" } });
  };
  const WERT = { ab: "2026-11-01", stunden: 25 };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-ek2-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-ek2-zustand-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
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
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustand) await rm(zustand, { recursive: true, force: true });
  });

  it("Leitung speichert über PUT: Wann/Wer vom Server, Nachlesen liefert dieselben Werte", async () => {
    await raum("ek2-leitung", {});
    const r = await speichern("ek2-leitung", "leitung", { ...WERT, am: "1999", von: "x" });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    const p = await gespeichert("ek2-leitung");
    expect(p.startsaldo).toMatchObject({ ab: "2026-11-01", stunden: 25, von: "l1" });
    expect(p.startsaldo.am).not.toBe("1999");
    expect(p.stundenuebertrag).toBe(5);       // der Stundenübertrag bleibt unangetastet
    /* Lesen: die Leitung bekommt den Startsaldo, die Person selbst auch (für ihr Konto). */
    const g = await anfrage("bestand", { token: await token("ek2-leitung", "leitung") });
    expect(a1Von(g.bestand).startsaldo.stunden).toBe(25);
    const m = await anfrage("bestand", { token: await token("ek2-leitung", "mitarbeiter") });
    expect(m.bestand.mandanten[0].personen.find((x) => x.id === "a1").startsaldo.stunden).toBe(25);
  });

  it("Leitung über die Teilspeicherung (in der Produktion an): gespeichert", async () => {
    await raum("ek2-teile", {});
    const t = await token("ek2-teile", "leitung");
    const g = await anfrage("bestand", { token: t });
    const r = await anfrage("bestand/teile", { methode: "POST", token: t, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { personen: { basis: g.teile.versionen["kern:personen"], wert: mitA1(g.bestand, { startsaldo: WERT }).mandanten[0].personen } } } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    expect((await gespeichert("ek2-teile")).startsaldo).toMatchObject({ stunden: 25, von: "l1" });
  });

  it("Planung, Beschäftigte, Betriebsrat: keine Änderung am gespeicherten Stand", async () => {
    const alt = { ab: "2026-11-01", stunden: 3, am: "2026-12-01T08:00:00.000Z", von: "l1" };
    for (const wer of ["planer", "mitarbeiter", "betriebsrat"]) {
      const name = `ek2-neg-${wer}`;
      await raum(name, { a1: { startsaldo: alt } });
      const r = await speichern(name, wer, { ab: "2026-11-01", stunden: 999 });
      expect([200, 403, 409, 422], `${wer}: ${r.status}`).toContain(r.status);
      expect((await gespeichert(name)).startsaldo, wer).toEqual(alt);
      const name2 = `ek2-neg2-${wer}`;
      await raum(name2, {});
      await speichern(name2, wer, WERT);
      expect((await gespeichert(name2)).startsaldo, `${wer} setzen`).toBeUndefined();
    }
  });

  it("Planung mit Demo-Merkmal: nichts gespeichert", async () => {
    await raum("ek2-demo", {});
    await speichern("ek2-demo", "planer", WERT, { demo: true });
    expect((await gespeichert("ek2-demo")).startsaldo).toBeUndefined();
  });

  it("Kundenrolle (Altrolle mit org.edit): wie beim Kontobeginn erlaubt", async () => {
    await raum("ek2-kunde", {});
    const r = await speichern("ek2-kunde", "kunde", WERT);
    expect(r.status, JSON.stringify(r).slice(0, 200)).toBe(200);
    expect((await gespeichert("ek2-kunde")).startsaldo).toMatchObject({ stunden: 25, von: "k1" });
  });

  it("fremder Raum: die Leitung eines anderen Raums ändert diesen nicht", async () => {
    await raum("ek2-raum-a", {});
    await raum("ek2-raum-b", {});
    const r = await speichern("ek2-raum-b", "leitung", WERT);
    expect(r.status).toBe(200);
    expect((await gespeichert("ek2-raum-b")).startsaldo).toMatchObject({ stunden: 25 });
    expect((await gespeichert("ek2-raum-a")).startsaldo).toBeUndefined();
  });

  it("ohne Kontobeginn: abgewiesen, nichts gespeichert", async () => {
    await raum("ek2-ohne-kb", { kb: null });
    const r = await speichern("ek2-ohne-kb", "leitung", WERT);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r)).toMatch(/Beginn der Stundenkonten/);
    expect(r.status).toBe(409);
    expect(r.code).toBe("STARTSALDO_ABGEWIESEN");
    expect((await gespeichert("ek2-ohne-kb")).startsaldo).toBeUndefined();
  });

  it("nach einem Abschluss ab dem Kontobeginn gesperrt; vor dem Kontobeginn nicht", async () => {
    const alt = { ab: "2026-11-01", stunden: 3, am: "2026-12-01T08:00:00.000Z", von: "l1" };
    await raum("ek2-sperre", { a1: { startsaldo: alt }, extra: { monatsabschluss: { "2026-11": { abgeschlossen: true } } } });
    const r = await speichern("ek2-sperre", "leitung", { ab: "2026-11-01", stunden: 4 });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r)).toMatch(/nicht mehr ändern/);
    expect(r.status).toBe(409);
    expect(r.code).toBe("STARTSALDO_ABGEWIESEN");
    expect((await gespeichert("ek2-sperre")).startsaldo).toEqual(alt);
    await raum("ek2-sperre-frei", { extra: { monatsabschluss: { "2026-10": { abgeschlossen: true } } } });
    expect((await speichern("ek2-sperre-frei", "leitung", WERT)).status).toBe(200);
  });

  it("ungültiger Wert: abgewiesen", async () => {
    await raum("ek2-ungueltig", {});
    for (const w of [{ ab: "2026-11-01", stunden: "viel" }, { ab: "2026-12-01", stunden: 3 }, { ab: "2026-11-01", stunden: 1e9 }]) {
      const r = await speichern("ek2-ungueltig", "leitung", w);
      expect(r.status, JSON.stringify(w)).toBeGreaterThanOrEqual(400);
    }
    expect((await gespeichert("ek2-ungueltig")).startsaldo).toBeUndefined();
  });

  it("Review B6: Typfehler und Betragsgrenze sind 422 mit Code; kein Personenname in der Antwort", async () => {
    await raum("ek2-422", {});
    for (const w of [{ ab: "2026-11-01", stunden: "viel" }, { ab: "2026-11-01", stunden: 1e9 }]) {
      const r = await speichern("ek2-422", "leitung", w);
      expect(r.status, JSON.stringify(w)).toBe(422);
      expect(r.code).toBe("STARTSALDO_EINTRAG_UNGUELTIG");
      expect(JSON.stringify(r)).not.toMatch(/Na1|V Na1/);
    }
  });

  it("Review B1: ein Startsaldo, der im Konto nichts bewirkt, wird abgewiesen und nicht gespeichert", async () => {
    await raum("ek2-wirkt-nicht", { a1: { eintritt: "2027-03-01" } });
    const r = await speichern("ek2-wirkt-nicht", "leitung", WERT);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r)).toMatch(/würde nicht wirken/);
    expect(r.status).toBe(409);
    expect(r.code).toBe("STARTSALDO_ABGEWIESEN");
    expect(JSON.stringify(r)).toMatch(/Person a1/);
    expect((await gespeichert("ek2-wirkt-nicht")).startsaldo).toBeUndefined();
  });

  it("Review B2: Entfernen mit null löscht den Eintrag (Leitung), ohne Feld bleibt er", async () => {
    const alt = { ab: "2026-11-01", stunden: 3, am: "2026-12-01T08:00:00.000Z", von: "l1" };
    await raum("ek2-entfernen", { a1: { startsaldo: alt } });
    const t = await token("ek2-entfernen", "leitung");
    const g = await anfrage("bestand", { token: t });
    const ohneFeld = { ...g.bestand, mandanten: g.bestand.mandanten.map((m) => ({ ...m, personen: m.personen.map(({ startsaldo: _s, ...p }) => p) })) };
    const r0 = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: ohneFeld, etag: g.etag, durch: "Pruefung" } });
    expect(r0.status).toBe(200);
    expect((await gespeichert("ek2-entfernen")).startsaldo).toEqual(alt);
    const r = await speichern("ek2-entfernen", "leitung", null);
    expect(r.status).toBe(200);
    expect((await gespeichert("ek2-entfernen")).startsaldo).toBeUndefined();
  });
});
