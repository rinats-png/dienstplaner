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
// zeit-ok: Der Server stempelt Verlauf, Codes und Sitzungen mit der echten Uhr; geprüft wird die Reihenfolge dieser Zeitpunkte, kein Kalendertag.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { codeBindung, ohneKennungEindeutig, betriebslisteAenderung } from "../server/lib/erstbefuellung.mjs";
import { betriebsfolgeFortschreiben, bindungEntwertet } from "../server/lib/betriebsfolge.mjs";
import { eigenerMandant, gespeicherterBetrieb, rollenwechselErlaubt } from "../server/lib/rechte.mjs";
import { stempelBetrieb } from "../server/lib/stempel-segmentweise.mjs";

const B3 = () => ({ mandanten: [{ id: "m-nordwacht" }, { id: "m-lindenhof" }, { id: "m-steinbach" }] });

describe("Regeln", () => {
  it("codeBindung: ohne Kennung nur eindeutig (ein Betrieb, Stelle 0), sonst abgewiesen", () => {
    expect(codeBindung(B3(), { rolle: "leitung", betrieb: 1 })).toEqual({ ok: false, mandantId: null, grund: "ohne-kennung-mehrdeutig" });
    expect(codeBindung(B3(), { rolle: "mitarbeiter" })).toMatchObject({ ok: false });
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung", betrieb: 0 })).toEqual({ ok: true, mandantId: "h", betrieb: 0, migrieren: true });
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung" })).toEqual({ ok: true, mandantId: "h", betrieb: 0, migrieren: true });
    /* Stelle 1 im Raum mit einem Betrieb: vorher still mandanten[0], jetzt abgewiesen. */
    expect(codeBindung({ mandanten: [{ id: "h" }] }, { rolle: "leitung", betrieb: 1 })).toMatchObject({ ok: false, grund: "ohne-kennung-mehrdeutig" });
    /* Einziger Betrieb ohne Kennung: eindeutig, nichts zu binden. */
    expect(codeBindung({ mandanten: [{ name: "alt" }] }, { rolle: "leitung", betrieb: 0 })).toEqual({ ok: true, mandantId: null, betrieb: 0 });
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

  it("betriebslisteAenderung (Betreibervorgabe 07.12.): Anlegen, Löschen, Wiedereinfügen, Umsortieren frei; nur eindeutige Kennungen", () => {
    const alt = { mandanten: [{ id: "a" }, { id: "b" }, { id: "c" }] };
    const L = (...x) => ({ mandanten: x.map((id) => ({ id })) });
    expect(betriebslisteAenderung(alt, L("a", "b", "c"))).toBeNull();
    expect(betriebslisteAenderung({ mandanten: [{}] }, { mandanten: [{}] })).toBeNull();   // alter Raum bleibt bearbeitbar
    for (const n of [L("a", "b", "c", "d"), L("a", "b"), L("a"), L(), L("b", "c"), L("a", "c"), L("c", "b", "a"), L("x", "a", "b", "c")])
      expect(betriebslisteAenderung(alt, n), JSON.stringify(n)).toBeNull();
    expect(betriebslisteAenderung(alt, L("a", "b", "a"))).toMatch(/doppelt/);
    expect(betriebslisteAenderung(alt, { mandanten: [{ id: "a" }, {}] })).toMatch(/Kennung/);
  });

  it("betriebsfolge: der Server schreibt den Verlauf fort; der Wert der Anfrage zählt nicht; nichts wird gekürzt", () => {
    const L = (...x) => ({ mandanten: x.map((id) => ({ id })) });
    const T1 = "2026-12-07T10:00:00.000Z", T2 = "2026-12-07T11:00:00.000Z";
    /* Gleiche Folge: kein Feld (auch keins aus der Anfrage). */
    expect(betriebsfolgeFortschreiben(L("a", "b"), { ...L("a", "b"), betriebsfolge: { geaendert: T1 } }, T2)).not.toHaveProperty("betriebsfolge");
    expect(betriebsfolgeFortschreiben({ mandanten: [{}] }, { mandanten: [{}] }, T2)).not.toHaveProperty("betriebsfolge");
    /* Löschen in der Mitte: Änderung und Entfernung vermerkt. */
    const n1 = betriebsfolgeFortschreiben(L("a", "b", "c"), L("a", "c"), T1);
    expect(n1.betriebsfolge).toEqual({ geaendert: T1, entfernt: { b: T1 } });
    /* Wiedereinfügen: die Entfernung bleibt; ein Versuch, sie über die Anfrage zu löschen, zählt nicht. */
    const n2 = betriebsfolgeFortschreiben(n1, { ...L("a", "c", "b"), betriebsfolge: { entfernt: {} } }, T2);
    expect(n2.betriebsfolge).toEqual({ geaendert: T2, entfernt: { b: T1 } });
    /* Gleiche Folge danach: Verlauf bleibt, auch wenn die Anfrage ihn weglässt. */
    expect(betriebsfolgeFortschreiben(n2, L("a", "c", "b"), "2026-12-07T12:00:00.000Z").betriebsfolge).toEqual(n2.betriebsfolge);
    /* Wirkung: Kennungsbindung vor der Entfernung entwertet, danach gültig; andere Kennungen unberührt. */
    expect(bindungEntwertet(n2, "b", "2026-12-07T09:00:00.000Z")).toBe("betrieb-entfernt");
    expect(bindungEntwertet(n2, "b", T1)).toBe("betrieb-entfernt");             // gleichzeitig: fail-closed
    expect(bindungEntwertet(n2, "b", null)).toBe("betrieb-entfernt");           // ohne Zeit: fail-closed
    expect(bindungEntwertet(n2, "b", "2026-12-07T10:30:00.000Z")).toBeNull();
    expect(bindungEntwertet(n2, "c", "2026-01-01T00:00:00.000Z")).toBeNull();
    /* Ohne Kennung: jede Änderung der Folge entwertet ältere Bindungen. */
    expect(bindungEntwertet(n2, null, T1)).toBe("betriebsfolge-geaendert");
    expect(bindungEntwertet(n2, null, "2026-12-07T11:30:00.000Z")).toBeNull();
    expect(bindungEntwertet(L("a"), null, null)).toBeNull();
    /* codeBindung: entfernt und wieder da → kein Zugang; neu gebunden danach → Zugang an der jetzigen Stelle. */
    expect(codeBindung(n2, { rolle: "planer", betrieb: 1, mandantId: "b", angelegt: "2026-12-01T00:00:00.000Z" }))
      .toMatchObject({ ok: false, grund: "betrieb-entfernt" });
    expect(codeBindung(n2, { rolle: "planer", betrieb: 1, mandantId: "b", angelegt: "2026-12-01T00:00:00.000Z", gebunden: "2026-12-07T11:30:00.000Z" }))
      .toEqual({ ok: true, mandantId: "b", betrieb: 2 });
    expect(codeBindung(n2, { rolle: "planer", betrieb: 2, mandantId: "c", angelegt: "2026-12-01T00:00:00.000Z" }))
      .toEqual({ ok: true, mandantId: "c", betrieb: 1 });
    /* Ein Raum mit einem Betrieb, ausgetauscht: der alte Code ohne Kennung erbt den neuen Betrieb nicht. */
    const getauscht = betriebsfolgeFortschreiben(L("alt"), L("neu"), T1);
    expect(codeBindung(getauscht, { rolle: "planer", betrieb: 0, angelegt: "2026-12-01T00:00:00.000Z" }))
      .toMatchObject({ ok: false, grund: "betriebsfolge-geaendert" });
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

  /* Betreibervorgabe 07.12.: Entfernen, Wiedereinfügen und Umsortieren bleiben möglich. Gefährlich ist nur, dass ein
     Zugang danach auf einen anderen Betrieb zeigt oder ein entfernter/wieder eingefügter Betrieb alte Bindungen erbt. */
  it("Zugang ohne Kennung: die Liste lässt sich ändern; danach gilt er nicht mehr — auch nicht nach dem Zurückändern", async () => {
    const h = await altcode("W225-MEHR-ALT0", RAUM, "planer", 0);
    const w = await schreiben(["m1", "m2"]);
    expect(w.status, JSON.stringify(w)).toBe(200);
    expect(await ids(RAUM)).toEqual(["m1", "m2"]);
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
    /* Zurück auf einen Betrieb: Der Code erbt die Eindeutigkeit nicht zurück (die Folge hat sich nach ihm geändert). */
    expect((await schreiben(["m1"])).status).toBe(200);
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
    expect((await kontoLesen(laden(), h)).mandantId).toBeUndefined();
    /* Wiederherstellung durch einen Menschen: Trockenlauf zeigt m1 an Stelle 0, ausdrücklich binden, dann Zugang. */
    const b = await anfrage(einrichten, "/einrichten/bindung", { token: ADMIN, rumpf: { bestand: RAUM,
      zuordnung: [{ kennung: h.slice(-8), mandantId: "m1" }] } });
    expect(b.status, JSON.stringify(b)).toBe(200);
    expect(b.ergebnis.map((e) => e.gebunden)).toEqual([true]);
    const a = await anmelden("W225-MEHR-ALT0");
    expect(a.status, JSON.stringify(a)).toBe(200);
    expect((await lesen(a.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m1"]);
  });

  it("gebundene Zugänge: Löschen in der Mitte, Umsortieren, Voranstellen frei — jeder öffnet nur SEINEN Betrieb", async () => {
    expect((await schreiben(["m1", "m2", "m3"])).status).toBe(200);
    const doppelt = await schreiben(["m1", "m2", "m1"]);
    expect([409, 422]).toContain(doppelt.status);   // doppelte Kennung: abgewiesen
    expect(await ids(RAUM)).toEqual(["m1", "m2", "m3"]);
    const jetzt = new Date().toISOString();
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-ZWEI"), { name: "Planer m2", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 1, mandantId: "m2", demo: false, angelegt: jetzt });
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-DREI"), { name: "Planer m3", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 2, mandantId: "m3", demo: false, angelegt: jetzt });
    const s = [await anmelden("W225-MEHR-ALT0"), await anmelden("W225-MEHR-ZWEI"), await anmelden("W225-MEHR-DREI")];
    expect(s.map((x) => x.status)).toEqual([200, 200, 200]);
    const sieht = async (token) => { const r = await lesen(token); return r.status === 200 ? r.bestand.mandanten.map((m) => m.id) : r.status; };
    /* Opus-Fall: m1 in der Mitte vor m2, m3 löschen — erlaubt. */
    expect((await schreiben(["m2", "m3"])).status).toBe(200);
    /* Sitzungen mit veralteter Stelle enden (401) — keine öffnet den Betrieb, der jetzt dort steht. */
    expect([await sieht(s[0].token), await sieht(s[1].token), await sieht(s[2].token)]).toEqual([401, 401, 401]);
    /* Neu anmelden: m2 und m3 an ihrer neuen Stelle, der Code von m1 findet nichts. Die Stelle wird am Code nachgetragen. */
    const n2 = await anmelden("W225-MEHR-ZWEI"), n3 = await anmelden("W225-MEHR-DREI");
    expect([n2.betrieb, n3.betrieb]).toEqual([0, 1]);
    expect([await sieht(n2.token), await sieht(n3.token)]).toEqual([["m2"], ["m3"]]);
    expect((await kontoLesen(laden(), ablageSchluessel("W225-MEHR-ZWEI"))).betrieb).toBe(0);
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
    /* Umsortieren und Voranstellen: frei; jeder Zugang bleibt bei seiner Kennung. */
    for (const folge of [["m3", "m2"], ["m0", "m3", "m2"]]) {
      expect((await schreiben(folge)).status, folge.join()).toBe(200);
      const x2 = await anmelden("W225-MEHR-ZWEI"), x3 = await anmelden("W225-MEHR-DREI");
      expect([x2.status, x3.status], JSON.stringify([x2, x3])).toEqual([200, 200]);
      expect([await sieht(x2.token), await sieht(x3.token)], folge.join()).toEqual([["m2"], ["m3"]]);
    }
    /* m1 mit derselben Kennung wieder eingefügt: kein Erbe — alter Code und alte Sitzung bleiben ohne Zugang. */
    expect((await schreiben(["m0", "m3", "m2", "m1"])).status).toBe(200);
    expect(await ids(RAUM)).toEqual(["m0", "m3", "m2", "m1"]);
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
    expect(await sieht(s[0].token)).toBe(401);
    /* Ein danach ausgegebener Code für m1 gilt (Wiederherstellung durch einen Menschen: neuer Code). */
    await kontoSchreiben(laden(), ablageSchluessel("W225-MEHR-NEU1"), { name: "Planer m1 neu", bestand: RAUM, rolle: "planer",
      person: null, betrieb: 3, mandantId: "m1", demo: false, angelegt: new Date(Date.now() + 5).toISOString() });
    const neu1 = await anmelden("W225-MEHR-NEU1");
    expect(await sieht(neu1.token)).toEqual(["m1"]);
    /* Der Verlauf lässt sich über die Anfrage nicht löschen: PUT mit leerem Verlauf, gleiche Folge. */
    const g = await lesen(betreiber);
    expect(g.bestand).not.toHaveProperty("betriebsfolge");   // nicht in der Sicht
    const r = await anfrage(daten, "/api/bestand", { methode: "PUT", token: betreiber,
      rumpf: { bestand: { ...g.bestand, betriebsfolge: { entfernt: {} } }, etag: g.etag } });
    expect(r.status, JSON.stringify(r)).toBe(200);
    const kern = (await bestandLesenStreng(laden(), RAUM)).bestand.betriebsfolge;
    expect(Object.keys(kern.entfernt).sort()).toEqual(["m1", "m2"]);   // m2: im ersten Fall entfernt
    expect((await anmelden("W225-MEHR-ALT0")).status).toBe(403);
  });

  it("gleichzeitige Änderungen: was auch immer gewinnt — jede Entfernung steht im Verlauf, niemand erbt", async () => {
    const g = await lesen(betreiber);
    const ohne = (id) => ({ ...g.bestand, mandanten: g.bestand.mandanten.filter((m) => m.id !== id) });
    const [a, b] = await Promise.all([
      anfrage(daten, "/api/bestand", { methode: "PUT", token: betreiber, rumpf: { bestand: ohne("m0"), etag: g.etag } }),
      anfrage(daten, "/api/bestand", { methode: "PUT", token: betreiber, rumpf: { bestand: ohne("m3"), etag: g.etag } })]);
    /* Beide laufen unter der Raumsperre nacheinander; der zweite wird abgewiesen oder zusammengeführt. Der Verlauf
       entsteht in bestandSchreiben aus dem jeweils GESPEICHERTEN Stand — keine Entfernung geht verloren. */
    expect([a.status, b.status].some((x) => x === 200), JSON.stringify([a, b]).slice(0, 400)).toBe(true);
    const nachher = (await bestandLesenStreng(laden(), RAUM)).bestand;
    console.log("DBG2", JSON.stringify([a.status, a.zusammengefuehrt, b.status, b.zusammengefuehrt, nachher.mandanten.map((m) => m.id), nachher.betriebsfolge]));
    const weg = ["m0", "m3"].filter((id) => !nachher.mandanten.some((m) => m.id === id));
    for (const id of weg) expect(nachher.betriebsfolge.entfernt[id], id).toBeTruthy();
    /* Wer nicht durchkam, hat nichts geändert; m2 bleibt erreichbar. */
    const x2 = await anmelden("W225-MEHR-ZWEI");
    expect((await lesen(x2.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);
  });

  it("wird die Folge außerhalb der Anwendung verschoben (Rückspielen), öffnet nichts einen fremden Betrieb", async () => {
    const a = await anmelden("W225-MEHR-ZWEI");
    expect((await lesen(a.token)).status).toBe(200);
    const vorher = (await bestandLesenStreng(laden(), RAUM)).bestand.mandanten.map((m) => m.id);
    const folge = [...vorher].reverse();
    await bestandSchreiben(laden(), RAUM, { version: 9, mandanten: folge.map((id) => betrieb(id)) }, { durch: "Pruefung" });
    /* Die Sitzung mit veralteter Stelle endet, ohne etwas zu zeigen; neu angemeldet öffnet der Code wieder m2. */
    const r = await lesen(a.token);
    if (vorher.indexOf("m2") !== folge.indexOf("m2")) {
      expect(r.status).toBe(401);
      expect(JSON.stringify(r)).not.toMatch(/"m[013]"/);
    }
    const n = await anmelden("W225-MEHR-ZWEI");
    expect((await lesen(n.token)).bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);
  });
});
