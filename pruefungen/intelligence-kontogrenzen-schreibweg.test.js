/* ==========================================================================
   HARTE KONTOGRENZE UND FEIERTAGSREGEL AM SCHREIBWEG (PUT /api/bestand)
   (Betreiberentscheidung 15.12.2026; server/lib/kontogrenzen.mjs, server/lib/monatssoll.mjs, server/funktionen/daten.mjs)

   - Unveränderter (auch ungültiger) Altstand blockiert das Speichern anderer Daten nicht.
   - Neue oder geänderte ungültige Angabe: 422 KONTOGRENZE_UNGUELTIG, nichts gespeichert.
   - Gültige Angabe der Leitung: gespeichert; Entfernen erlaubt.
   - Eine Rolle ohne Schreibrecht an den Einstellungen (Mitarbeiter) ändert die Grenze nicht (Autorisierung serverseitig).
   Harness wie pruefungen/w206-tarifbindung.test.js. Nur erfundene Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KONTOGRENZE_UNGUELTIG_CODE } from "../server/lib/kontogrenzen.mjs";

const WIRT = "127.0.0.1:3000", RAUM = "kontogrenzeschreiben";
let wurzel, laden, daten, B, T, TM, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.51.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-k", name: "m-k", status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: [person("kl", "leitung"), person("km", "mitarbeiter")],
  einstellungen: { ruhezeit: 11, ausgleichGrenze: 40, kontoGrenzeHart: -7, feiertagsregel: { diensttag: "alt" } },   // Altbestand: beides ungültig gespeichert
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-k");
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const schreiben = async (aendern, token = T) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
};

describe("Kontogrenze und Feiertagsregel am Schreibweg (PUT /api/bestand)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-kontogrenze-"));
    Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
    for (const [code, rolle, pid] of [["KG-LEIT-0001", "leitung", "kl"], ["KG-MITA-0001", "mitarbeiter", "km"]])
      await kontoSchreiben(laden(), ablageSchluessel(code), { name: `Test ${rolle}`, bestand: RAUM, rolle, person: pid,
        betrieb: 0, mandantId: "m-k", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "KG-LEIT-0001" } });
    expect(a.token, a.roh).toBeTruthy();
    T = a.token;
    const b = await anfrage("/api/anmelden", { rumpf: { zugangscode: "KG-MITA-0001" } });
    expect(b.token, b.roh).toBeTruthy();
    TM = b.token;
  }, 180000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("Altstand blockiert nicht; ungültig neu → 422 ohne Speichern; gültig → gespeichert; Entfernen erlaubt", async () => {
    let w = await schreiben((m) => { m.personen.find((p) => p.id === "km").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.kontoGrenzeHart).toBe(-7);

    for (const falsch of [0, "60", 5000]) {
      w = await schreiben((m) => { m.einstellungen.kontoGrenzeHart = falsch; });
      expect(w.status, w.roh).toBe(422);
      expect(w.code).toBe(KONTOGRENZE_UNGUELTIG_CODE);
      expect(w.feld).toBe("mandanten[0].einstellungen.kontoGrenzeHart");
      expect((await gespeichert()).einstellungen.kontoGrenzeHart).toBe(-7);
    }
    w = await schreiben((m) => { m.einstellungen.feiertagsregel = { diensttag: "immer" }; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code).toBe(KONTOGRENZE_UNGUELTIG_CODE);
    expect(w.text).toContain("Feiertagsregel");
    expect((await gespeichert()).einstellungen.feiertagsregel).toEqual({ diensttag: "alt" });

    w = await schreiben((m) => { m.einstellungen.kontoGrenzeHart = 60; m.einstellungen.feiertagsregel = { diensttag: "soll-bleibt", freierTag: "minderung" }; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen).toMatchObject({ kontoGrenzeHart: 60, feiertagsregel: { diensttag: "soll-bleibt", freierTag: "minderung" }, ausgleichGrenze: 40 });

    w = await schreiben((m) => { m.einstellungen.kontoGrenzeHart = null; delete m.einstellungen.feiertagsregel; });
    expect(w.status, w.roh).toBe(200);
    const e = (await gespeichert()).einstellungen;
    expect(e.kontoGrenzeHart ?? null).toBeNull();
    expect(e).not.toHaveProperty("feiertagsregel");
  }, 120000);

  it("Mitarbeiter: eine geänderte Grenze oder Regel wird nicht gespeichert (Autorisierung serverseitig)", async () => {
    let w = await schreiben((m) => { m.einstellungen.kontoGrenzeHart = 80; });
    expect(w.status, w.roh).toBe(200);
    w = await schreiben((m) => { if (m.einstellungen) { m.einstellungen.kontoGrenzeHart = 500; m.einstellungen.feiertagsregel = { diensttag: "soll-bleibt" }; } }, TM);
    const e = (await gespeichert()).einstellungen;
    expect(e.kontoGrenzeHart).toBe(80);
    expect(e).not.toHaveProperty("feiertagsregel");
  }, 120000);
});
