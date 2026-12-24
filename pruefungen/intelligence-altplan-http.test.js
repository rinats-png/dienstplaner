/* ==========================================================================
   ALTPLAN-TABELLE: VORSCHAU ÜBER HTTP (WP-I19 Teil 3) — über den echten Handler

     H1  Schalter CENTRIC_ALTPLAN_VORSCHAU aus (Vorgabe; nur genau "true"): 404, nicht eingehängt.
     H2  Nur die wirksame Leitung; alle anderen 403, ohne Sitzung 401.
     H3  Mandantentrennung: Zuordnung nur gegen den Betrieb der Sitzung; der Rumpf nennt weder Raum noch Betrieb.
     H4  Nur Vorschau: nichts am Bestand geschrieben, keine Zellinhalte in der Antwort.
     H5  Rumpf, Methode, Herkunft, Grenzen.

   Feste Plantage im Jahr 2099; keine Abhängigkeit von Wochentag oder Monatsgrenze.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Hülle um den echten Kern: Ist `kern.fehler` gesetzt, wirft er ihn (für H6). */
const kern = vi.hoisted(() => ({ fehler: null }));
vi.mock("../server/lib/intelligence/funktionen/altplan.mjs", async (original) => {
  const echt = await original();
  return { ...echt, altplanVorschau: (o) => { if (kern.fehler) throw kern.fehler; return echt.altplanVorschau(o); } };
});

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, modul, B, schutz, grenze, kontoSchreiben, ablageSchluessel;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, herkunft = true } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.9.${Math.floor(nr / 250)}.${nr % 250}` };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { ...d, http: a.status, text };
};
const TABELLE = [["Personalnummer", "Datum", "Dienst"], ["100001", "03.03.2099", "F"], ["200002", "04.03.2099", "F"], ["100001", "05.03.2099", "ZEBRAKUERZEL"]];
const vorschau = (token, rumpf = { tabelle: TABELLE }, extra) => anfrage(modul.default, "/api/altplan-vorschau", { token, rumpf, ...extra });

async function sitzung(code, rolle, person, mandantId, raum = "alt", o = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${person}`, bestand: raum, rolle, person,
    betrieb: 0, mandantId, angelegt: "2026-01-01T00:00:00.000Z", ...o });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
const person = (id, rolle, personalnummer) => ({ id, vorname: `VZEBRA${id}`, nachname: `NZEBRA${id}`, rolle, personalnummer, bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, pnr) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00" }],
  personen: [person("ma", "mitarbeiter", pnr), person("pl", "planer", `${pnr}9`), person("lt", "leitung", `${pnr}8`), person("br", "betriebsrat", `${pnr}7`),
    person("sv", "subplaner", `${pnr}6`)],
  abweichungen: {}, abwesenheiten: [], nachrichten: [], notrufe: [], anfragen: [], einstellungen: {} });
const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-altplan-i19-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.altplanvorschau };
  schutz.GRENZEN.altplanvorschau = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/altplan.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await schreiben("alt", betrieb("m-a", "10000"));
  await schreiben("alt2", betrieb("m-b", "20000"));
  /* 100001 gibt es nur im Raum „alt“, 200002 nur in „alt2“. */
  await B.bestandSchreiben(laden(), "alt", { version: 9, mandanten: [ (() => { const b = betrieb("m-a", "10000"); b.personen[0].personalnummer = "100001"; return b; })() ] }, { durch: "Pruefung" });
  await B.bestandSchreiben(laden(), "alt2", { version: 9, mandanten: [ (() => { const b = betrieb("m-b", "20000"); b.personen[0].personalnummer = "200002"; return b; })() ] }, { durch: "Pruefung" });
  T.lt = await sitzung("ALT1-LLLL-0001", "leitung", "lt", "m-a");
  T.lt2 = await sitzung("ALT2-LLLL-0002", "leitung", "lt", "m-b", "alt2");
  T.pl = await sitzung("ALT3-PPPP-0003", "planer", "pl", "m-a");
  T.ma = await sitzung("ALT4-MMMM-0004", "mitarbeiter", "ma", "m-a");
  T.br = await sitzung("ALT5-BBBB-0005", "betriebsrat", "br", "m-a");
  T.sv = await sitzung("ALT6-SSSS-0006", "subplaner", "sv", "m-a");
  T.betr = await sitzung("ALT7-BTRB-0007", "betreiber", null, null);
  T.falsch = await sitzung("ALT8-FFFF-0008", "leitung", "ma", "m-a");   // Code „leitung“, Person ist Beschäftigte: wirksam gilt die Person
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
afterEach(() => { delete process.env.CENTRIC_ALTPLAN_VORSCHAU; schutz.GRENZEN.altplanvorschau = { ...grenze, versuche: 100000 }; });
const an = () => { process.env.CENTRIC_ALTPLAN_VORSCHAU = "true"; };

describe("WP-I19: Altplan-Vorschau über HTTP", () => {
  it("H1 Schalter aus: 404 und nicht eingehängt; nur genau „true“", async () => {
    for (const w of [undefined, "", "1", "TRUE", "yes"]) {
      if (w !== undefined) process.env.CENTRIC_ALTPLAN_VORSCHAU = w;
      expect(modul.config.aktiv(), String(w)).toBe(false);
      expect((await vorschau(T.lt)).http, String(w)).toBe(404);
    }
    an();
    expect(modul.config.aktiv()).toBe(true);
    expect((await vorschau(T.lt)).http).toBe(200);
  });

  it("H2 nur die wirksame Leitung", async () => {
    an();
    for (const k of ["pl", "ma", "br", "sv", "betr", "falsch"]) expect((await vorschau(T[k])).http, k).toBe(403);
    expect((await vorschau(undefined)).http).toBe(401);
  });

  it("H3 Mandantentrennung: jede Leitung trifft nur die Personen ihres Betriebs", async () => {
    an();
    const a = await vorschau(T.lt), b = await vorschau(T.lt2);
    expect(a.vorschau.unterschied.zeilen.map((z) => [z.zeile, z.personId])).toEqual([[1, "ma"]]);
    expect(a.vorschau.zahlen.unbekanntePerson).toBe(1);
    expect(b.vorschau.unterschied.zeilen.map((z) => [z.zeile, z.personId])).toEqual([[2, "ma"]]);
    expect(b.vorschau.zahlen.unbekanntePerson).toBe(1);
    for (const feld of ["raum", "bestand", "betrieb", "mandantId", "rolle", "person", "zeilen"])
      expect((await vorschau(T.lt, { tabelle: TABELLE, [feld]: "alt2" })).http, feld).toBe(400);
  });

  it("H4 Vorschau: Herkunft je Zeile, nichts geschrieben, keine Zellinhalte", async () => {
    an();
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "alt")).bestand);
    const a = await vorschau(T.lt);
    expect(a.status).toBe("ok");
    expect(a.aufbau).toBe("liste");
    expect(a.herkunft).toEqual([{ zeile: 2 }, { zeile: 3 }, { zeile: 4 }]);
    expect(a.maskierung).toEqual({
      angewandt: true, version: "1", aufbau: "liste",
      spaltenGeprueft: 3, spaltenZugelassen: 3, ausgeschlossen: 0, freischaltungGesperrt: true,
    });
    expect(a.vorschau.hinweis).toBe("Vorschau, nichts übernommen");
    for (const leck of ["ZEBRAKUERZEL", "zebrakuerzel", "100001", "200002", "NZEBRA"]) expect(a.text.includes(leck), leck).toBe(false);
    expect(JSON.stringify((await B.bestandLesen(laden(), "alt")).bestand)).toBe(vorher);
  });

  it("H4 nicht erkannt: 200 mit Grund, ohne Inhalte; Matrix mit Jahr", async () => {
    an();
    expect(await vorschau(T.lt, { tabelle: [["ZEBRAKOPF"], ["x"]] })).toMatchObject({ http: 200, status: "nicht_erkannt", grund: "kopf" });
    expect(await vorschau(T.lt, { tabelle: [["Personalnummer", "Datum", "Dienst"]] })).toMatchObject({ http: 200, status: "nicht_erkannt", grund: "leer" });
    expect(await vorschau(T.lt, { tabelle: [["Personalnummer", "Datum", "Dienst"], ["100001", "01.01.2099", "F"], ["100001", "01.12.2099", "F"]] }))
      .toMatchObject({ http: 400 });   // mehr als 93 Tage
    const m = await vorschau(T.lt, { tabelle: [["Personalnummer", "03.03."], ["100001", "F"]], jahr: 2099 });
    expect(m).toMatchObject({ http: 200, status: "ok", aufbau: "matrix", herkunft: [{ zeile: 2, spalte: 2 }],
      maskierung: { angewandt: true, version: "1", aufbau: "matrix", spaltenGeprueft: 2, spaltenZugelassen: 2, ausgeschlossen: 0, freischaltungGesperrt: true } });
    expect((await vorschau(T.lt, { tabelle: [] })).http).toBe(400);
  });

  it("H4b Maskierungs-Vorstufe fail-closed bei Sperrlisten-Lücke (422 KI_LECK, 0 Rohwerte) und unveränderte Hart-Sperren", async () => {
    an();
    const { FREISCHALTUNG_GESPERRT } = await import("../server/lib/intelligence/positivliste.mjs");
    const { KI_GESPERRT } = await import("../server/lib/ki-steuerung.mjs");
    const { KI_PORT_AUS } = await import("../server/lib/import/ki-schnittstelle.mjs");
    expect(FREISCHALTUNG_GESPERRT.F7A).toBeUndefined();   // ersetzt durch Maskierungspflicht (FREMDTEXT_NUR_MASKIERT)
    expect(KI_GESPERRT.F7A).toBeUndefined();
    expect(KI_PORT_AUS.status()).toEqual({ aktiv: false, grund: "schalter" });

    const bLuecke = betrieb("m-luecke", "30000");
    bLuecke.personen[0].vorname = "!!!";
    await schreiben("alt-luecke", bLuecke);
    const tLuecke = await sitzung("ALT9-LLLL-0009", "leitung", "lt", "m-luecke", "alt-luecke");

    const r = await vorschau(tLuecke);
    expect(r.http).toBe(422);
    expect(r.code).toBe("KI_LECK");
    expect(r.maskierung).toEqual({
      angewandt: false, version: "1", spaltenGeprueft: 0, spaltenZugelassen: 0, ausgeschlossen: 0, freischaltungGesperrt: true,
    });
    for (const leck of ["ZEBRAKUERZEL", "100001", "200002", "NZEBRA", "!!!"]) expect(r.text.includes(leck), leck).toBe(false);
  });

  it("H5 Rumpf, Methode, Herkunft, Häufigkeit", async () => {
    an();
    for (const rumpf of ["kein json", [], {}, { tabelle: "x" }, { tabelle: ["x"] }, { tabelle: [[{}]] }, { tabelle: [["x".repeat(201)]] },
      { tabelle: [Array(129).fill("")] }, { tabelle: Array(1601).fill([""]) }, { tabelle: TABELLE, jahr: "2099" }])
      expect((await vorschau(T.lt, rumpf)).http, JSON.stringify(rumpf).slice(0, 60)).toBe(400);
    expect((await anfrage(modul.default, "/api/altplan-vorschau", { token: T.lt, methode: "GET" })).http).toBe(405);
    expect((await vorschau(T.lt, { tabelle: TABELLE }, { herkunft: "https://fremd.example" })).http).toBe(403);
    expect(modul.config.rumpfMax).toBeLessThanOrEqual(512 * 1024);
    schutz.GRENZEN.altplanvorschau = { ...grenze, versuche: 1 };
    await vorschau(T.lt2);
    expect((await vorschau(T.lt2)).http).toBe(429);
  });

  it("H6 unerwarteter Fehler: feste 500-Antwort; der Text der Ausnahme verlässt den Handler nicht (nicht ins Serverprotokoll)", async () => {
    an();
    kern.fehler = new Error("Zeile für VZEBRAma NZEBRAma unlesbar");
    try {
      const r = await vorschau(T.lt);   // ein Wurf landete in server.mjs samt Meldung im Protokoll
      expect(r.http).toBe(500);
      expect(r.text).not.toContain("ZEBRA");
    } finally { kern.fehler = null; }
  });
});
