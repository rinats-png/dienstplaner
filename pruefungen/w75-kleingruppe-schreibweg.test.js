/* ==========================================================================
   W75 [S] — Mindestgruppe (Kleingruppenschutz) am Schreibweg

   A-6 (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03, Z. 35): „Mindestgruppe 5 als technischer Schutzwert …, je Betrieb erhöhbar“.
   Lücke laut docs/acc45/ABSCHLUSS-ABGLEICH.md (A-6): „Es fehlen ein Eingabefeld und eine Schreibprüfung.“ Hier die
   Schreibprüfung (ohne Eingabefeld, keine neue Komponente):
     - Ein NEUER oder GEÄNDERTER Wert `einstellungen.kleingruppeK` muss eine ganze Zahl von 5 bis 1000 sein; sonst 422
       KLEINGRUPPE_UNGUELTIG, nichts gespeichert. Gelesen wird ohnehin fail-closed (kleingruppe.mjs: < 5 gilt als 5).
     - Ein UNVERÄNDERTER Altwert (auch ungültig) blockiert das Speichern anderer Felder nicht (wie Ruhezeit, P5, E-3).
     - Entfernen ist erlaubt (wirksam 5).
     - Neuanlage (`/api/bestand-anlegen`): jeder Wert zählt als neu.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bestandKleingruppeFehler, KLEINGRUPPE_UNGUELTIG_CODE, kleingruppeK } from "../server/lib/kleingruppe.mjs";

const mit = (k, id = "m-k") => ({ id, einstellungen: k === undefined ? {} : { kleingruppeK: k } });

describe("bestandKleingruppeFehler (rein)", () => {
  it("neu bzw. geändert: nur ganze Zahl 5 bis 1000", () => {
    for (const w of [5, 6, 8, 1000]) expect(bestandKleingruppeFehler(null, { mandanten: [mit(w)] }), String(w)).toBe(null);
    for (const w of [4, 3, 0, -5, 5.5, "8", null, true, 1001, [6], { k: 6 }]) {
      const f = bestandKleingruppeFehler(null, { mandanten: [mit(w)] });
      expect(f, JSON.stringify(w)).toEqual({ grund: expect.stringMatching(/ganze Zahl von 5 bis 1000/), feld: "mandanten[0].einstellungen.kleingruppeK" });
    }
  });
  it("unverändert blockiert nie; fehlend ist erlaubt; Index des Betriebs im Feld", () => {
    expect(bestandKleingruppeFehler({ mandanten: [mit(3)] }, { mandanten: [mit(3)] })).toBe(null);
    expect(bestandKleingruppeFehler({ mandanten: [mit(8)] }, { mandanten: [mit(undefined)] })).toBe(null);
    expect(bestandKleingruppeFehler(null, { mandanten: [{ id: "x" }, mit(undefined, "y")] })).toBe(null);
    expect(bestandKleingruppeFehler({ mandanten: [mit(3, "a"), mit(6, "b")] }, { mandanten: [mit(3, "a"), mit(2, "b")] }))
      .toEqual({ grund: expect.any(String), feld: "mandanten[1].einstellungen.kleingruppeK" });
  });
  it("der Grund nennt den Schutzwert nicht „gesetzliche Grenze“ (A-6 Wortwahl)", () => {
    const f = bestandKleingruppeFehler(null, { mandanten: [mit(4)] });
    expect(f.grund).not.toMatch(/gesetzlich/i);
    expect(f.grund).toMatch(/technischer Schutzwert/);
  });
  it("Lesen bleibt fail-closed (unverändert)", () => {
    expect(kleingruppeK(mit(3))).toBe(5);
    expect(kleingruppeK(mit(8))).toBe(8);
  });
});

const WIRT = "127.0.0.1:3000", RAUM = "kleingruppeschreiben", ADMIN = "kg-verwaltung-0123456789";
let wurzel, laden, daten, B, T, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.75.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m-k", name: "m-k", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F" }], personen: [person("kl", "leitung"), person("km", "mitarbeiter")],
  einstellungen: { kleingruppeK: 3, maxFolge: 6 },   // Altbestand: unter 5 gespeichert (gilt beim Lesen als 5)
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
const eigener = (b) => b.mandanten.find((x) => x.id === "m-k");
const gespeichert = async () => eigener((await B.bestandLesenStreng(laden(), RAUM)).bestand);
const schreiben = async (aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token: T });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(eigener(b));
  return anfrage("/api/bestand", { methode: "PUT", token: T, rumpf: { bestand: b, etag: g.etag } });
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w75-kleingruppe-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, session: null, mandanten: [betrieb()] }, { durch: "Pruefung" });
  await kontoSchreiben(laden(), ablageSchluessel("KG-LEIT-0001"), { name: "Test leitung", bestand: RAUM, rolle: "leitung", person: "kl",
    betrieb: 0, mandantId: "m-k", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: "KG-LEIT-0001" } });
  expect(a.token, a.roh).toBeTruthy();
  T = a.token;
}, 180000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Mindestgruppe am Schreibweg (PUT /api/bestand)", () => {
  it("K1 unveränderter Altwert 3 blockiert das Speichern anderer Felder nicht und bleibt 3", async () => {
    const w = await schreiben((m) => { m.personen.find((p) => p.id === "km").nachname = "Geaendert"; });
    expect(w.status, w.roh).toBe(200);
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "km").nachname).toBe("Geaendert");
    expect(m.einstellungen.kleingruppeK).toBe(3);
  });
  it.each([[4], [2], [0], [5.5], ["9"], [null], [1001]])("K2 geändert auf %j → 422 mit Kennung, nichts gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.kleingruppeK = wert; m.name = "nicht-gespeichert"; });
    expect(w.status, w.roh).toBe(422);
    expect(w.code).toBe(KLEINGRUPPE_UNGUELTIG_CODE);
    expect(w.feld).toBe("mandanten[0].einstellungen.kleingruppeK");
    expect(w.text).toMatch(/Es wurde nichts geändert\.$/);
    const m = await gespeichert();
    expect(m.einstellungen.kleingruppeK).toBe(3);
    expect(m.name).toBe("m-k");
  });
  it.each([[5], [8], [1000]])("K3 geändert auf %d → 200 und gespeichert", async (wert) => {
    const w = await schreiben((m) => { m.einstellungen.kleingruppeK = wert; });
    expect(w.status, w.roh).toBe(200);
    expect((await gespeichert()).einstellungen.kleingruppeK).toBe(wert);
  });
  it("K4 Feld entfernt → 200 (wirksam 5)", async () => {
    const w = await schreiben((m) => { delete m.einstellungen.kleingruppeK; });
    expect(w.status, w.roh).toBe(200);
    expect("kleingruppeK" in (await gespeichert()).einstellungen).toBe(false);
  });
  it("K5 auch die Neuanlage prüft (bestand-anlegen, jeder Wert neu)", async () => {
    const q = await readFile(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/bestandKleingruppeFehler\(null, neuerBestand\)/);
    expect(q).toMatch(/bestandKleingruppeFehler\(jetzt \? jetzt\.bestand : null, zuSchreiben\)/);
  });
});
