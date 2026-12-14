/* S-7 (Betreiberentscheidung 03.12., ENTSCHEIDUNG-SICHERUNG-2026-12-03.md): Neue Räume und Betriebe bekommen zufällige
   technische Kennungen ohne Betriebs- oder Klarnamen, auf allen Wegen, die Räume anlegen:
     Selbststart und Registrierung (provisionierung.mjs), Betreiber und Demo (POST /api/bestand-anlegen),
     Einrichtung (POST /einrichten, Betreibercode für einen neuen Raum).
   Import legt keinen Raum an (er schreibt in den Raum des Vorgangs). Die Anzeige bleibt der Name; bestehende Räume
   bleiben unverändert (keine Migration). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as RK from "../server/lib/raumkennung.mjs";

vi.setConfig({ testTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const ADMIN = "s7-raumkennung-verwaltung-0123456789";
const OP = "SRKE-BTRB-0001";
const NAME = "Pflegeheim Sonnenhof Nord GmbH";
let wurzel, laden, daten, einrichten, B, P;
let nr = 0;

const rufen = async (handler, pfad, rumpf, token) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, ...d };
};
const alsBetreiber = async (rumpf) => {
  const l = await rufen(daten, "/api/anmelden", { zugangscode: OP });
  expect(l.status).toBe(200);
  return rufen(daten, "/api/bestand-anlegen", rumpf, l.token);
};
const ohneNamen = (k, ...namen) => {
  expect(RK.enthaeltNamensteil(k, ...namen), k).toBe(false);
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s7-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-s7-raumkennung-0123456789";
  process.env.CENTRIC_ADMIN = ADMIN;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const n of ["anmelden", "einrichten"]) {
    schutz.GRENZEN[n] = { ...schutz.GRENZEN[n], versuche: 100000 };
    if (schutz.WEITERE[n]) schutz.WEITERE[n] = { gesamt: { versuche: 100000, fenster: 600 }, ziel: { versuche: 100000, fenster: 600 } };
    if (schutz.NOTGRENZEN[n]) schutz.NOTGRENZEN[n] = { versuche: 100000, fenster: 600, gesamt: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/provisionierung.mjs");
  const konten = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  await konten.kontoSchreiben(laden(), ablageSchluessel(OP), { name: "Betreiber", bestand: "s7-betreiber", rolle: "betreiber",
    person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
}, 120000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("S-7 Kennungen: Form, Zufall, kein Namensteil", () => {
  it("neueRaumKennung: Vorsilbe plus 16 Zeichen aus dem Alphabet, keine Kollision in 20 000 Ziehungen", () => {
    const alle = new Set();
    for (let i = 0; i < 20000; i++) {
      const k = RK.neueRaumKennung(i % 2 ? "r" : "t");
      expect(k).toMatch(RK.TECHNISCHE_KENNUNG);
      alle.add(k);
    }
    expect(alle.size).toBe(20000);
    expect(() => RK.neueRaumKennung("x")).toThrow();
  });
  it("enthaeltNamensteil: Teile ab drei Zeichen, Umlaute aufgelöst, Rechtsformen ausgenommen", () => {
    expect(RK.enthaeltNamensteil("t-sonnenhof-abcde", NAME)).toBe(true);
    expect(RK.enthaeltNamensteil("nordwacht", "Nordwacht Sicherheitsdienste GmbH")).toBe(true);
    expect(RK.enthaeltNamensteil("r-muellerxx", "Müller & Söhne")).toBe(true);
    expect(RK.enthaeltNamensteil("kunde-gmbh-1", "Probe GmbH")).toBe(false);
    expect(RK.enthaeltNamensteil("r-acdefghjkmnpqrtu", NAME)).toBe(false);
  });
  it("Selbststart (raumKennung): technische t-Kennung, nie ein Namensteil, verschieden bei gleichem Namen", () => {
    const alle = new Set();
    for (let i = 0; i < 2000; i++) {
      const k = P.raumKennung(NAME);
      expect(k).toMatch(/^t-[acdefghjkmnpqrtuvwxy34679]{16}$/);
      ohneNamen(k, NAME);
      alle.add(k);
    }
    expect(alle.size).toBe(2000);
  });
});

describe("S-7 auf den Wegen, die Räume anlegen", () => {
  it("Selbststart (testbetriebAnlegen): Raum und Betriebskennung ohne Namen; angezeigt wird der Name", async () => {
    const e = await P.testbetriebAnlegen(laden(), { name: NAME, branche: "pflege", email: "s7@example.org", land: "HE" });
    expect(e.ok).toBe(true);
    expect(e.raum).toMatch(/^t-[acdefghjkmnpqrtuvwxy34679]{16}$/);
    ohneNamen(e.raum, NAME);
    ohneNamen(e.mandantId, NAME);
    const g = await B.bestandLesen(laden(), e.raum);
    expect(g.bestand.mandanten[0].name).toBe(NAME);
  });

  it("Betreiber (bestand-anlegen, neu): der Server vergibt eine r-Kennung; Name nur in der Anzeige", async () => {
    const r = await alsBetreiber({ neu: true, vorlage: "leer", name: NAME, branche: "pflege" });
    expect(r.status, r.text).toBe(200);
    expect(r.bestand).toMatch(/^r-[acdefghjkmnpqrtuvwxy34679]{16}$/);
    ohneNamen(r.bestand, NAME);
    const g = await B.bestandLesen(laden(), r.bestand);
    expect(g.bestand.mandanten[0].name).toBe(NAME);
    ohneNamen(g.bestand.mandanten[0].id, NAME);
  });

  it("Betreiber mit eigenem Inhalt (wie die Ansicht „Betrieb anlegen“): neu ergibt eine r-Kennung ohne Namensteil", async () => {
    const { mandantAnlegen } = await import("../src/lib/mandant-anlage.js");
    const m = mandantAnlegen({ name: NAME, branche: "pflege", anschrift: "", kontakt: "", zusatzRollen: [] });
    ohneNamen(m.id, NAME);
    const r = await alsBetreiber({ neu: true, inhalt: { version: 5, mandanten: [m], session: null, stand: 1 } });
    expect(r.status, r.text).toBe(200);
    expect(r.bestand).toMatch(RK.TECHNISCHE_KENNUNG);
    ohneNamen(r.bestand, NAME);
  });

  it("Betreibermaske „Betrieb anlegen“: legt nur mit neu an und leitet keine Kennung aus dem Namen ab", async () => {
    /* Eine ausdrücklich übergebene Kennung bleibt als Schnittstellen-Altweg (Skripte, Prüfungen) erlaubt;
       die Oberfläche benutzt ihn nicht mehr. */
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../src/ansichten/mandantneuanlegen.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/SP\.bestandAnlegen\(null,[\s\S]*?\{ neu: true, vorgang: [^}]*\}\)/);
    expect(q).not.toMatch(/name[\s\S]{0,80}\.replace\(\/\[\^a-z0-9/i);
    const sp = await readFile(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp).toMatch(/neu \? \{ neu: true, inhalt, vorlage \}|\{ neu: true, inhalt, vorlage \}/);
  });

  it("neu und eine eigene Kennung zugleich: 400", async () => {
    const r = await alsBetreiber({ neu: true, bestand: "kunde-s7", vorlage: "leer", name: NAME });
    expect(r.status).toBe(400);
    expect(await B.raumBelegt(laden(), "kunde-s7")).toBe(false);
  });

  it("Einrichtung (Betreibercode für einen neuen Raum): bestand „neu“ vergibt eine r-Kennung", async () => {
    const a = await rufen(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Sonnenhof Betreiber", bestand: "neu", rolle: "betreiber" });
    expect(a.status, a.text).toBe(200);
    expect(a.bestand).toMatch(/^r-[acdefghjkmnpqrtuvwxy34679]{16}$/);
    ohneNamen(a.bestand, "Sonnenhof Betreiber");
    const b = await rufen(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Sonnenhof Betreiber", bestand: "neu", rolle: "betreiber" });
    expect(b.status, b.text).toBe(200);
    expect(b.bestand).not.toBe(a.bestand);
  });

  it("bestehende Räume bleiben unverändert: ein Altraum mit Namen wird weder umbenannt noch abgewiesen", async () => {
    const alt = { version: 9, mandanten: [{ id: "m-nordwacht", name: "Nordwacht Sicherheitsdienste GmbH", einheiten: [{ id: "e1" }],
      personen: [], nachrichten: [], notrufe: [], anfragen: [] }] };
    await B.bestandSchreiben(laden(), "nordwacht", alt, { durch: "Pruefung" });
    const vorher = JSON.stringify((await B.bestandLesen(laden(), "nordwacht")).bestand.mandanten);
    /* Der Anlageweg meldet „belegt“ (409); der Altraum wird weder umbenannt noch abgewiesen. */
    const r = await alsBetreiber({ bestand: "nordwacht", vorlage: "leer", name: "Nordwacht Sicherheitsdienste GmbH" });
    expect(r.status).toBe(409);
    const e = await rufen(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Nordwacht", bestand: "nordwacht", rolle: "betreiber" });
    expect(e.status).not.toBe(400);
    expect(JSON.stringify((await B.bestandLesen(laden(), "nordwacht")).bestand.mandanten)).toBe(vorher);
    expect(await B.raumBelegt(laden(), "nordwacht")).toBe(true);
  });
});

describe("S-7 Review W14: ausdrücklich übergebene Kennungen (L-1, I-1)", () => {
  it("expliziteKennungFehler: „t-“ immer abgewiesen; Namensteil nur außerhalb von development/test (fail-closed)", () => {
    for (const NODE_ENV of ["production", "", "staging", "Production ", "test", "development"])
      expect(RK.expliziteKennungFehler("t-acdefghjkmnpqrtu", [NAME], { NODE_ENV }), NODE_ENV).toMatch(/Selbststart/);
    for (const NODE_ENV of ["production", "", "staging", undefined]) {
      expect(RK.expliziteKennungFehler("sonnenhof-nord", [NAME], { NODE_ENV }), String(NODE_ENV)).toMatch(/Betriebsnamens/);
      expect(RK.expliziteKennungFehler("r-acdefghjkmnpqrtu", [NAME], { NODE_ENV })).toBeNull();
      expect(RK.expliziteKennungFehler("kunde-0815", [NAME], { NODE_ENV })).toBeNull();
    }
    /* Prüfläufe behalten ihre sprechenden Kennungen (rund 40 Prüfungen legen z. B. „nord“ für „Haus Nord“ an). */
    for (const NODE_ENV of ["test", "development", " TEST"])
      expect(RK.expliziteKennungFehler("sonnenhof-nord", [NAME], { NODE_ENV }), NODE_ENV).toBeNull();
  });

  it("bestand-anlegen: „t-…“ von außen 400, es entsteht nichts; unter NODE_ENV=test bleibt eine sprechende Kennung erlaubt", async () => {
    const t = await alsBetreiber({ bestand: "t-acdefghjkmnpqrtu", vorlage: "leer", name: NAME });
    expect(t.status, t.text).toBe(400);
    expect(await B.raumBelegt(laden(), "t-acdefghjkmnpqrtu")).toBe(false);
    expect(process.env.NODE_ENV).toBe("test");
    const s = await alsBetreiber({ bestand: "sonnenhof-pruefung", vorlage: "leer", name: NAME });
    expect(s.status, s.text).toBe(200);
  });

  it("/einrichten (Betreibercode, neuer Raum): „t-…“ 400; für einen bestehenden Selbststart-Raum nicht", async () => {
    const a = await rufen(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Betreiber", bestand: "t-cdefghjkmnpqrtuv", rolle: "betreiber" });
    expect(a.status, a.text).toBe(400);
    const tb = await P.testbetriebAnlegen(laden(), { name: "Probe Selbststart", branche: "pflege", email: "probe@example.org", land: "DE" });
    expect(tb.ok).toBe(true);
    const b = await rufen(einrichten, "/einrichten", { verwaltung: ADMIN, name: "Betreiber", bestand: tb.raum, rolle: "betreiber" });
    expect(b.status, b.text).not.toBe(400);
  });

  it("außerhalb von development/test: beide Handler fragen expliziteKennungFehler mit der echten Umgebung", async () => {
    /* Ein Handleraufruf unter NODE_ENV=production scheitert in der Prüfumgebung vorher an der Faktorpflicht (403/401),
       daher: dieselbe Funktion mit process.env (Vorgabe) unter production, dazu die Quelltext-Gegenprobe der Aufrufe. */
    const alt = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      expect(RK.expliziteKennungFehler("sonnenhof-live", [NAME])).toMatch(/Betriebsnamens/);
      delete process.env.NODE_ENV;
      expect(RK.expliziteKennungFehler("sonnenhof-live", [NAME])).toMatch(/Betriebsnamens/);
    } finally { process.env.NODE_ENV = alt; }
    expect(RK.expliziteKennungFehler("sonnenhof-live", [NAME])).toBeNull();
    const { readFile } = await import("node:fs/promises");
    const dq = await readFile(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(dq).toMatch(/if \(neu !== true && zielAngabe\) \{\s*const kf = expliziteKennungFehler\(String\(ziel\), namenB\);\s*if \(kf\) return antwort\(\{ fehler: kf \}, 400\);/);
    const eq = await readFile(new URL("../server/funktionen/einrichten.mjs", import.meta.url), "utf8");
    expect(eq).toMatch(/if \(rolle === "betreiber" && bestandAngabe !== "neu"\) \{[\s\S]{0,400}expliziteKennungFehler\(bestand, \[name\]\)/);
  });
});
