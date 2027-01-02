/* ==========================================================================
   B3-3 — Selbststart ohne personenlosen Planungscode (KENNUNG-E-5, Option A)

   Entschieden: Neue Betriebe bekommen keinen gemeinsamen Planungscode; die
   Leitung lädt Personen nach ihrer Erstanmeldung persönlich ein (WP-18).

   Hinter dem Schalter CENTRIC_SELBSTSTART_PERSONENGEBUNDEN (Vorgabe AUS, an
   nur bei genau `true`), weil der Selbststart heute sichtbar mehrere Codes
   ausgibt (seit W1-L1 je Rolle an eine Platzhalterperson gebunden).
     aus  unverändert: Leitung, Planung und die gewünschten Zusatzrollen.
     an   genau EIN Code — der der Leitung, an die Leitungsperson gebunden;
          keine weitere Person, kein weiterer Code, auch wenn der Rumpf
          Rollen verlangt. Die Antwort sagt, dass die Leitung einlädt.
   Bestehende Codes bleiben unberührt (der Schalter wirkt nur beim Anlegen).
   Geprüft gegen die echten Handler /starten, /api/anmelden und /lage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const SCHALTER = "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN";
let wurzel, getStore, starten, daten, lage, bestandLesen, kontoLesen, alleKonten, ablageSchluessel, sitzungAnlegen, schalter;
const alt = {};

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART", SCHALTER]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b3-3-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b3-3-nur-zum-pruefen-0123";
  process.env.CENTRIC_SELBSTSTART = "true";
  delete process.env[SCHALTER];
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ bestandLesen } = await import("../server/lib/bestand.mjs"));
  ({ kontoLesen, alleKonten } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  schalter = await import("../server/lib/schalter.mjs");
  starten = (await import("../server/funktionen/starten.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  lage = (await import("../server/funktionen/lage.mjs")).default;
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(async () => {
  delete process.env[SCHALTER];
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
let n = 0;
const herkunft = () => `10.67.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;

async function starte(rumpf) {
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() }, body: JSON.stringify(mitEinw(rumpf)) }));
  const d = await a.json();
  expect(a.status, JSON.stringify(d)).toBe(200);
  return d;
}
const kontenDesRaums = async (raum) => Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === raum);
const mandant = async (raum) => (await bestandLesen(laden(), raum)).bestand.mandanten[0];

describe("B3-3 Schalter", () => {
  it("an nur bei genau `true`", () => {
    for (const w of [undefined, "", "1", "TRUE", "True", "ja", "yes", " true", "true "]) {
      if (w === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = w;
      expect(schalter.selbststartPersonengebundenAn(), String(w)).toBe(false);
    }
    process.env[SCHALTER] = "true";
    expect(schalter.selbststartPersonengebundenAn()).toBe(true);
  });
});

describe("B3-3 Selbststart, Schalter aus: unverändert", () => {
  it("Leitung, Planung und Zusatzrollen, jeder Code an seine Person; kein Hinweis zum Einladen", async () => {
    const st = await starte({ name: "B3 Aus GmbH", branche: "pflege", rollen: ["mitarbeiter"] });
    expect(st.zugaenge.map((z) => z.rolle)).toEqual(["leitung", "planer", "mitarbeiter"]);
    expect(st.einladen).toBeUndefined();
    const konten = await kontenDesRaums(st.raum);
    expect(konten).toHaveLength(3);
    for (const k of konten) expect(k.person, k.rolle).toBeTruthy();
    expect((await mandant(st.raum)).personen).toHaveLength(3);
  });
});

describe("B3-1 mit Platzhaltern aus dem Selbststart (Schalter aus, W1-L1)", () => {
  it("Planung und Zusatzrollen zählen unter mitPlatzhalter, die Leitung unter mitPerson; keine Namen in der Antwort", async () => {
    const st = await starte({ name: "B3 Platzhalter GmbH", branche: "pflege", rollen: ["mitarbeiter", "betriebsrat"] });
    const token = (await sitzungAnlegen({ bestand: st.raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 }, 600000)).token;
    const a = await lage(new Request("http://127.0.0.1:3000/lage?tage=1", {
      headers: { authorization: `Bearer ${token}`, "x-forwarded-for": herkunft() } }), {});
    expect(a.status).toBe(200);
    const roh = await a.text();
    const b = JSON.parse(roh).zugangsinventur.betriebe.find((x) => x.raum === st.raum);
    expect(b).toEqual({ raum: st.raum, betrieb: (await mandant(st.raum)).id, ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 3, erstanmeldung: 0,
      rollen: { leitung: { ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0 }, planer: { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 1 },
        mitarbeiter: { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 1 }, betriebsrat: { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 1 } } });
    /* Nur das Inventurfeld: die Nachfassliste `selbststarts` derselben Antwort trägt den Betriebsnamen schon heute. */
    const inv = JSON.stringify(JSON.parse(roh).zugangsinventur);
    expect(inv).not.toMatch(/umbenennen|B3 Platzhalter/);
    for (const p of (await mandant(st.raum)).personen) expect(roh).not.toContain(p.id);
  });
});

describe("B3-3 Selbststart, Schalter an: nur die Leitung, die Leitung lädt ein", () => {
  it("genau ein Code, der der Leitung, an die Leitungsperson gebunden — auch wenn Rollen verlangt werden", async () => {
    process.env[SCHALTER] = "true";
    const st = await starte({ name: "B3 An GmbH", branche: "sicherheit", rollen: ["subplaner", "mitarbeiter", "betriebsrat"] });
    expect(st.zugaenge).toHaveLength(1);
    expect(st.zugaenge[0].rolle).toBe("leitung");
    expect(st.einladen).toBe(true);
    expect(typeof st.hinweis).toBe("string");
    const m = await mandant(st.raum);
    expect(m.personen).toHaveLength(1);
    expect(m.personen[0].rolle).toBe("leitung");
    const konten = await kontenDesRaums(st.raum);
    expect(konten).toHaveLength(1);
    const k = await kontoLesen(laden(), ablageSchluessel(st.zugaenge[0].code));
    expect(k).toMatchObject({ bestand: st.raum, rolle: "leitung", mandantId: m.id, person: m.personen[0].id, demo: false });
    /* Kein Code dieses Raums ohne Person, keiner für die Planung. */
    expect(konten.filter((x) => !x.person)).toEqual([]);
    expect(konten.filter((x) => x.rolle === "planer")).toEqual([]);
  });

  it("der Leitungscode meldet persönlich an (Rolle Leitung, Person gesetzt)", async () => {
    process.env[SCHALTER] = "true";
    const st = await starte({ name: "B3 Anmeldung GmbH", branche: "industrie" });
    const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": herkunft() },
      body: JSON.stringify({ zugangscode: st.zugaenge[0].code }) }));
    const d = await a.json();
    expect(a.status, JSON.stringify(d)).toBe(200);
    expect(d.rolle).toBe("leitung");
    expect(d.token).toBeTruthy();
    expect(d.person || (d.sitzung && d.sitzung.person)).toBe((await mandant(st.raum)).personen[0].id);
  });

  it("B3-1 zählt für den neuen Betrieb keinen Zugang ohne Person", async () => {
    process.env[SCHALTER] = "true";
    const st = await starte({ name: "B3 Inventur GmbH", branche: "klinik", rollen: ["mitarbeiter"] });
    const token = (await sitzungAnlegen({ bestand: st.raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 }, 600000)).token;
    const a = await lage(new Request("http://127.0.0.1:3000/lage?tage=1", {
      headers: { authorization: `Bearer ${token}`, "x-forwarded-for": herkunft() } }), {});
    expect(a.status).toBe(200);
    const inv = (await a.json()).zugangsinventur;
    const b = inv.betriebe.find((x) => x.raum === st.raum);
    expect(b).toMatchObject({ ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0, rollen: { leitung: { ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0 } } });
  });

  it("bestehende Codes bleiben gültig: ein Betrieb von vorher behält alle Codes, wenn der Schalter an geht", async () => {
    const vorher = await starte({ name: "B3 Bestand GmbH", branche: "pflege", rollen: ["betriebsrat"] });
    const kontenVorher = await kontenDesRaums(vorher.raum);
    process.env[SCHALTER] = "true";
    await starte({ name: "B3 Neu GmbH", branche: "pflege" });
    expect(await kontenDesRaums(vorher.raum)).toEqual(kontenVorher);
    for (const z of vorher.zugaenge) {
      const a = await daten(new Request("http://127.0.0.1:3000/api/anmelden", { method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": herkunft() },
        body: JSON.stringify({ zugangscode: z.code }) }));
      expect(a.status, z.rolle).toBe(200);
    }
  });
});
