/* Kleine Fehler der Betreiberkonsole und der Website (13.12.):
   - bloßes Ansehen der Zugänge zählt nicht in die Bremse „zugaenge“, Ausstellen weiterhin schon,
   - „Neuer Mandant“ setzt den Kontobeginn auf den Tag der Anlage,
   - kein wirkungsloses „Alle löschen“ bei Rechnungen,
   - der Rechnersatz der Website hat sein Verb.
   Feste Uhr (nur Date). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
let wurzel, daten, B, store, betreiber;
const alt = {};
let nr = 0;

const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.0.${nr % 250}`, authorization: `Bearer ${token}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }), {});
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
};
const quelle = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T10:00:00Z"));
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) alt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-restkonsole-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  betreiber = (await sitzungAnlegen({ bestand: "restkonsole-betreiber", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0 }, 600000)).token;
}, 60000);

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(alt)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await rm(wurzel, { recursive: true, force: true });
});

const anlegen = async (rumpf) => {
  const a = await anfrage("/api/bestand-anlegen", { methode: "POST", token: betreiber, rumpf });
  expect(a.status, a.fehler).toBe(200);
  return a.bestand;
};
const einstellungen = async (raum) => (await B.bestandLesen(store(), raum)).bestand.mandanten[0].einstellungen;

describe("Kontobeginn bei der Anlage durch den Betreiber", () => {
  it("„Neuer Mandant“ (eigener Inhalt, neu): Tag der Anlage, ein mitgeschickter Wert zählt nicht", async () => {
    const { mandantAnlegen } = await import("../src/lib/mandant-anlage.js");
    const m = mandantAnlegen({ name: "Haus", branche: "pflege", anschrift: "", kontakt: "", zusatzRollen: [] });
    m.einstellungen = { ...m.einstellungen, kontobeginn: "2020-01-01" };
    const neu = await anlegen({ neu: true, inhalt: { version: 5, mandanten: [m], session: null, stand: 1 } });
    const saved = await einstellungen(neu);
    expect(saved.kontobeginn).toBe("2026-12-13");
    expect(saved.ausgleichGrenze).toBe(40);
    expect(Object.hasOwn(saved, "ausgleichsgrenze")).toBe(false);
  });
});

describe("Bremse „zugaenge“", () => {
  it("Ansehen verbraucht nichts davon und bleibt selbst begrenzt; Ausstellen wird weiter nach zehn Versuchen gebremst", async () => {
    const raum = await anlegen({ bestand: "restkonsole-bremse", vorlage: "leer", name: "Bremse" });
    const ansehen = () => anfrage(`/api/zugaenge-uebersicht?bestand=${raum}`, { token: betreiber });
    for (let i = 0; i < 60; i++) expect((await ansehen()).status, `Ansicht ${i + 1}`).toBe(200);
    expect((await ansehen()).status).toBe(429);
    /* Ungültige Versuche zählen wie bisher (Schutz gegen Probieren unverändert). */
    const ausstellen = () => anfrage("/api/zugaenge", { methode: "POST", token: betreiber, rumpf: { bestand: raum, eintraege: [] } });
    for (let i = 0; i < 10; i++) expect((await ausstellen()).status, `Versuch ${i + 1}`).toBe(400);
    expect((await ausstellen()).status).toBe(429);
  });
});

describe("Oberfläche und Website", () => {
  it("Rechnungen: kein „Alle löschen“; Rechnersatz mit Verb", () => {
    expect(quelle("src/ansichten/betreiberrechnungen.jsx")).not.toMatch(/Alle löschen|rechnungenLeeren/);
    const webBuild = quelle("website/build.py");
    expect(webBuild).toContain("CENTRIC wächst mit Ihrem Unternehmen");
    expect(webBuild).toContain('Die Vergütung richtet sich nach Preisversion {PREISQUELLE.get("version", "2026-12-24")}');
  });
});
