/* ==========================================================================
   Wertform von `anonym` an Personen: Ein neu gesetzter oder geänderter Wert ist wahr, falsch oder fehlt (null zählt als
   fehlend). Gilt für Voll-Speichern, Teilspeicherung, Betriebsanlage und Rücksicherung. Ein unverändert gespeicherter
   Altwert bleibt und blockiert das Speichern anderer Daten nicht. Nur erfundene Daten, Wegwerfablage.

   Aufruf: npx vitest run pruefungen/anonym-wertform.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zusammenfuehren, anonymWertFehler } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";

const UNGUELTIG = ["x", "true", "", 0, 1, {}, []];
const person = (id, rolle, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (a1 = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter", a1)],
  abweichungen: {}, abwesenheiten: [], bestaetigungen: [], nachrichten: [], anfragen: [], aenderungen: [], erfassung: {}, einstempeln: {} });
const bestand = (a1) => ({ version: 9, stand: 1, mandanten: [betrieb(a1)] });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const mitA1 = (b, extra) => ({ ...b, mandanten: b.mandanten.map((m) => ({ ...m,
  personen: m.personen.map((p) => (p.id === "a1" ? { ...p, ...extra } : p)) })) });
const a1Von = (b) => b.mandanten[0].personen.find((p) => p.id === "a1");

describe("Zusammenführen: voller Schreibumfang und Betreiber", () => {
  const sitzung = (rolle) => ({ rolle, person: rolle === "planer" ? "p1" : "l1", betrieb: 0, mandantId: "m1" });
  for (const rolle of ["leitung", "planer", "kunde"]) {
    it(`${rolle}: neu gesetzt oder geändert wird abgewiesen`, () => {
      for (const wert of UNGUELTIG) {
        for (const vorher of [{}, { anonym: false }, { anonym: "alt" }]) {
          const alt = bestand(vorher);
          const aus = zusammenfuehren(alt, mitA1(kopie(alt), { anonym: wert }), sitzung(rolle));
          expect([aus.code, aus.status], JSON.stringify([vorher, wert])).toEqual(["ANONYM_UNGUELTIG", 422]);
        }
      }
    });
    it(`${rolle}: ein unveränderter Altwert blockiert andere Änderungen nicht; wahr/falsch bleibt möglich`, () => {
      const alt = bestand({ anonym: "x" });
      const aus = zusammenfuehren(alt, mitA1(kopie(alt), { nachname: "Neu" }), sitzung(rolle));
      expect(aus.verweigert, aus.verweigert).toBeFalsy();
      expect([a1Von(aus).anonym, a1Von(aus).nachname]).toEqual(["x", "Neu"]);
      const falsch = zusammenfuehren(alt, mitA1(kopie(alt), { anonym: false }), sitzung(rolle));
      expect(falsch.verweigert, falsch.verweigert).toBeFalsy();
      expect(a1Von(falsch).anonym).toBe(false);
    });
  }
  it("Betreiber: ein neuer Betrieb mit ungültigem Wert wird abgewiesen, mit falsch angelegt", () => {
    const alt = bestand({ anonym: "x" });
    const neu = (anonym) => ({ ...kopie(alt), mandanten: [...kopie(alt).mandanten, { ...betrieb({ anonym }), id: "m2" }] });
    const betreiber = { rolle: "betreiber", person: null, betrieb: 0, mandantId: null };
    expect(zusammenfuehren(alt, neu("x"), betreiber).code).toBe("ANONYM_UNGUELTIG");
    expect(zusammenfuehren(alt, neu(false), betreiber).verweigert).toBeFalsy();
  });
  it("null und fehlend gelten als zulässig", () => {
    expect(anonymWertFehler(null, bestand({ anonym: null }))).toBe(null);
    expect(anonymWertFehler(null, bestand({}))).toBe(null);
    expect(anonymWertFehler(null, bestand({ anonym: "x" }))).toMatch(/anonym/);
  });
});

describe("Rücksicherung", () => {
  const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
  const zurueck = (jetzt, damals) => {
    const w = betriebWiederherstellen(jetzt, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals.mandanten[0] },
      LT, { marke: "2026-10-01-08-00-00", datenschutz: "melden" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    return w.bestand;
  };
  const ohneA1 = () => { const b = bestand(); b.mandanten[0].personen.pop(); return b; };
  it("ein ungültiger Wert aus der Sicherung kommt nicht in den Stand", () => {
    for (const wert of UNGUELTIG) {
      const sich = bestand({ anonym: wert });
      expect("anonym" in a1Von(zurueck(bestand(), sich)), JSON.stringify(wert)).toBe(false);
      expect(a1Von(zurueck(bestand({ anonym: false }), sich)).anonym).toBe(false);
      expect("anonym" in a1Von(zurueck(ohneA1(), sich))).toBe(false);
    }
  });
  it("gültige Werte kommen wie bisher aus der Sicherung; ein jetziger Altwert bleibt", () => {
    expect(a1Von(zurueck(ohneA1(), bestand({ anonym: false }))).anonym).toBe(false);
    expect(a1Von(zurueck(ohneA1(), bestand({ anonym: true }))).anonym).toBe(true);
    expect(a1Von(zurueck(bestand({ anonym: "x" }), bestand({ anonym: "y" }))).anonym).toBe("x");
    expect(a1Von(zurueck(bestand({ anonym: 0 }), bestand({ anonym: "y" }))).anonym).toBe(0);
  });
});

describe("über den Handler", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, zustand, laden, daten, B, G, sitzungAnlegen, nr = 0;
  async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.59.0.${nr % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
    const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }
  const raum = async (name, a1) => {
    await B.bestandSchreiben(laden(), name, G.personenAngleichen(G.uebergabenAngleichen(bestand(a1))), { durch: "Pruefung" });
    return (await sitzungAnlegen({ bestand: name, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null },
      3600_000)).token;
  };
  const gespeichert = async (name) => a1Von((await B.bestandLesenStreng(laden(), name)).bestand);

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-anonym-wertform-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-anonym-wertform-zustand-"));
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

  it("Voll-Speichern: 422, nichts gespeichert", async () => {
    const token = await raum("wertform-voll", {});
    const g = await anfrage("bestand", { token });
    const r = await anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: mitA1(g.bestand, { anonym: "x" }), etag: g.etag, durch: "Pruefung" } });
    expect([r.status, r.code]).toEqual([422, "ANONYM_UNGUELTIG"]);
    expect((await gespeichert("wertform-voll")).anonym).toBeUndefined();
  });
  it("Teilspeicherung: 422, nichts gespeichert; mit Altwert geht eine andere Änderung durch", async () => {
    const senden = async (token, extra) => {
      const g = await anfrage("bestand", { token });
      return anfrage("bestand/teile", { methode: "POST", token, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        kern: { personen: { basis: g.teile.versionen["kern:personen"], wert: a1Liste(g.bestand, extra) } } } });
    };
    const a1Liste = (b, extra) => mitA1(b, extra).mandanten[0].personen;
    const r = await senden(await raum("wertform-teile", {}), { anonym: "x" });
    expect([r.status, r.code]).toEqual([422, "ANONYM_UNGUELTIG"]);
    expect((await gespeichert("wertform-teile")).anonym).toBeUndefined();
    const ok = await senden(await raum("wertform-teile-alt", { anonym: "x" }), { nachname: "Neu" });
    expect(ok.status, JSON.stringify(ok).slice(0, 300)).toBe(200);
    const p = await gespeichert("wertform-teile-alt");
    expect([p.anonym, p.nachname]).toEqual(["x", "Neu"]);
  });
  it("Betriebsanlage durch den Betreiber: 422, kein Raum", async () => {
    const token = (await sitzungAnlegen({ bestand: "wertform-betreiber", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0,
      mandantId: null, einheit: null }, 3600_000)).token;
    const r = await anfrage("bestand-anlegen", { methode: "POST", token, rumpf: { neu: true, inhalt: bestand({ anonym: "x" }) } });
    expect([r.status, r.code]).toEqual([422, "ANONYM_UNGUELTIG"]);
  });
});
