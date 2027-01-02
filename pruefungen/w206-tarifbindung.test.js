/* ==========================================================================
   W206 Teil 2 (A-7 R-6): Merkmal `einstellungen.tarifbindung` am Betrieb — Datenfeld mit Beleg, OHNE Wirkung.
   T1 Prüfung der Angabe (rein): gebunden nur mit Art, Bezeichnung, Fundstelle, gültig ab; nicht gebunden ohne weitere Felder.
   T2 Schreibweg: ungültig neu → 422 TARIFBINDUNG_UNGUELTIG, nichts gespeichert; gültig → 200 und gespeichert; ein
      unveränderter (auch ungültiger Alt-)Stand blockiert andere Änderungen nicht; Entfernen ist erlaubt.
   T3 Keine Wirkung: Kein Modul außer dem eigenen und dem Schreibweg liest das Feld; die Planprüfung ist gleich.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { tarifbindungFehler, bestandTarifbindungFehler, TARIFBINDUNG_UNGUELTIG_CODE } from "../server/lib/tarifbindung.mjs";
import { demobestand, pruefen } from "../src/lib/fachlogik.js";

const GUT = { gebunden: true, art: "verbandstarif", bezeichnung: "TV Pflege Beispiel", fundstelle: "§ 3 Abs. 1, Fassung 2026", gueltigVon: "2026-01-01" };

describe("W206 Tarifbindung: Prüfung der Angabe", () => {
  it("T1 gültig und ungültig", () => {
    expect(tarifbindungFehler(GUT)).toBeNull();
    expect(tarifbindungFehler({ ...GUT, art: "haustarif", gueltigBis: "2027-12-31" })).toBeNull();
    expect(tarifbindungFehler({ gebunden: false })).toBeNull();
    for (const [x, teil] of [
      [null, "kein Objekt"], [{ gebunden: "ja" }, "ja oder nein"], [{ gebunden: false, fundstelle: "x" }, "ohne Bindung"],
      [{ ...GUT, art: "anders" }, "Art fehlt"], [{ ...GUT, fundstelle: "" }, "Fundstelle"], [{ ...GUT, bezeichnung: " a " }, "Bezeichnung"],
      [{ ...GUT, gueltigVon: "2026-02-30" }, "Gültig ab"], [{ ...GUT, gueltigBis: "2025-12-31" }, "liegt vor"],
      [{ ...GUT, fundstelle: "x".repeat(201) }, "höchstens"], [{ ...GUT, wirkung: true }, "unbekannt"]]) {
      expect(tarifbindungFehler(x), JSON.stringify(x)).toContain(teil);
    }
  });
  it("T1b Bestand: nur neue oder geänderte Angaben zählen", () => {
    const b = (t) => ({ mandanten: [{ id: "m1", einstellungen: t === undefined ? {} : { tarifbindung: t } }] });
    expect(bestandTarifbindungFehler(b({ gebunden: "alt" }), b({ gebunden: "alt" }))).toBeNull();
    expect(bestandTarifbindungFehler(b(undefined), b({ gebunden: "x" }))).toMatchObject({ feld: "mandanten[0].einstellungen.tarifbindung" });
    expect(bestandTarifbindungFehler(b(GUT), b(undefined))).toBeNull();
    expect(bestandTarifbindungFehler(null, b(GUT))).toBeNull();
  });
  it("T3 keine Wirkung: nur das eigene Modul und der Schreibweg kennen das Feld; die Planprüfung bleibt gleich", () => {
    const treffer = [];
    const lauf = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) lauf(p); else if (/\.(mjs|js|jsx)$/.test(e.name) && readFileSync(p, "utf8").includes("tarifbindung")) treffer.push(p);
    } };
    lauf("server"); lauf("src");
    expect(treffer.sort()).toEqual([
      "server/funktionen/daten.mjs",
      "server/lib/rechte.mjs",
      "server/lib/tarifbindung.mjs",
      "src/App.jsx",
      "src/app/aktionen/betrieb.js",
      "src/komponenten/tarifbindung-karte.jsx",
    ]);
    const m0 = structuredClone(demobestand().mandanten[0]);
    const m1 = structuredClone(m0); m1.einstellungen = { ...m1.einstellungen, tarifbindung: GUT };
    expect(JSON.stringify(pruefen(m1, "2026-12-01", "2026-12-31"))).toBe(JSON.stringify(pruefen(m0, "2026-12-01", "2026-12-31")));
  });
});

const WIRT = "127.0.0.1:3000", RAUM = "tarifbindungschreiben";
let wurzel, laden, daten, B, T, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.49.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-t", name: "m-t", status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: [person("tl", "leitung"), person("tm", "mitarbeiter")],
  einstellungen: { ruhezeit: 11, tarifbindung: { gebunden: "alt" } },   // Altbestand: ungültig gespeichert
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-t");
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const schreiben = async (aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token: T });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token: T, rumpf: { bestand: b, etag: g.etag } });
};

describe("W206 Tarifbindung am Schreibweg (PUT /api/bestand)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-tarifbindung-"));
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
    await kontoSchreiben(laden(), ablageSchluessel("TB-LEIT-0001"), { name: "Test leitung", bestand: RAUM, rolle: "leitung", person: "tl",
      betrieb: 0, mandantId: "m-t", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "TB-LEIT-0001" } });
    expect(a.token, a.roh).toBeTruthy();
    T = a.token;
  }, 180000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("T2 unveränderter Altstand blockiert nicht; ungültig neu → 422; gültig → 200; Entfernen → 200", async () => {
    let w = await schreiben((m) => { m.personen.find((p) => p.id === "tm").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });

    w = await schreiben((m) => { m.einstellungen.tarifbindung = { gebunden: true, art: "haustarif", bezeichnung: "Haus", fundstelle: "", gueltigVon: "2026-01-01" }; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code).toBe(TARIFBINDUNG_UNGUELTIG_CODE);
    expect(w.text).toContain("Fundstelle");
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });

    w = await schreiben((m) => { m.einstellungen.tarifbindung = GUT; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual(GUT);

    w = await schreiben((m) => { delete m.einstellungen.tarifbindung; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen).not.toHaveProperty("tarifbindung");
  }, 120000);
});
