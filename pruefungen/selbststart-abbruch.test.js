/* ==========================================================================
   W6 (Review W1-L1, Punkte 1 und 2): Selbststart bricht nach dem Anlegen des Raums sauber ab

   P1  Die Marke der Erstanmeldung ist einmal anlegbar (setJSONWennNeu → false, wenn schon da). Bisher wurde das
       Ergebnis nicht geprüft: Mit einer vorhandenen (fremden) Marke entstanden trotzdem Codes. Erwartet: Abbruch,
       keine Codes, die vorhandene Marke unverändert.
   P2  Scheitert nach dem Anlegen des Raums etwas (Marke, ein Code, die Nachfassliste), blieb der Raum ohne Codes
       liegen. Erwartet: Der EBEN angelegte Raum wird wieder entfernt (raumLoeschen unter der Raumsperre, samt schon
       geschriebener Codes), ein anderer Raum bleibt unberührt, und die Antwort ist 500 ohne Codes.
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const FEST = "erstleitung-marke:w6-fest";
vi.mock("../server/lib/erstleitung.mjs", async (original) => {
  const m = await original();
  return { ...m, erstleitungMarkeSchluessel: (raum, mid) => (globalThis.__w6MarkeFest ? FEST : m.erstleitungMarkeSchluessel(raum, mid)) };
});
vi.mock("../server/lib/konten.mjs", async (original) => {
  const m = await original();
  return { ...m, kontoSchreiben: async (...a) => {
    if (globalThis.__w6KontoFehler && --globalThis.__w6KontoFehler === 0) throw new Error("EIO beim Code");
    return m.kontoSchreiben(...a);
  } };
});
vi.mock("../server/lib/provisionierung.mjs", async (original) => {
  const m = await original();
  return { ...m, selbststartVermerken: async (...a) => {
    if (globalThis.__w6VermerkFehler) throw new Error("EIO beim Vermerk");
    return m.selbststartVermerken(...a);
  } };
});

let wurzel, getStore, starten, raumBelegt, alleKonten;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w6-abbruch-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w6-abbruch-0123456789";
  process.env.CENTRIC_SELBSTSTART = "true";
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({ raumBelegt } = await import("../server/lib/bestand.mjs"));
  ({ alleKonten } = await import("../server/lib/konten.mjs"));
  starten = (await import("../server/funktionen/starten.mjs")).default;
});
afterAll(async () => { delete process.env.CENTRIC_SELBSTSTART; await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  globalThis.__w6MarkeFest = false; globalThis.__w6KontoFehler = 0; globalThis.__w6VermerkFehler = false;
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
let n = 0;
const herkunft = () => `10.67.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;
async function starte(name) {
  const a = await starten(new Request("http://127.0.0.1:3000/starten", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft() },
    body: JSON.stringify(mitEinw({ name, branche: "pflege", rollen: ["mitarbeiter", "subplaner"] })) }));
  return { status: a.status, d: await a.json() };
}
const raeume = async () => (await laden().list({ prefix: "kern:" })).blobs.map((b) => b.key).sort();
const kontenVon = async (raum) => Object.values(await alleKonten(laden())).filter((k) => k && k.bestand === raum);
const selbststarts = async () => (await laden().get("selbststarts", { type: "json" })) || [];
/* S-7 (Betreiberentscheidung 03.12.): Raumkennungen sind zufällig und ohne Namensteil (raumkennung.mjs): Die Kennung trägt keinen Namen mehr; verwaiste Zugänge und Vermerke werden daher am Unterschied zu vorher
   erkannt, nicht am Namen im Raum. Review W14 I-2: verglichen wird die Menge der Einträge, nicht nur ihre Anzahl. */
const sMenge = async () => (await selbststarts()).map((e) => JSON.stringify(e)).sort();
const tKonten = async () => new Set(Object.values(await alleKonten(laden())).map((k) => k && String(k.bestand)).filter((b) => /^t-/.test(b)));
const neueTKonten = async (vorher) => [...(await tKonten())].filter((b) => !vorher.has(b));

describe("Selbststart: Abbruch nach dem Anlegen des Raums", () => {
  it("ein gelungener Start bleibt (Gegenprobe), und ein fremder Raum übersteht alle Abbrüche unten", async () => {
    const gut = await starte("Bleibt Stehen GmbH");
    expect(gut.status, JSON.stringify(gut.d)).toBe(200);
    globalThis.__w6Bleibt = gut.d.raum;
    expect(await raumBelegt(laden(), gut.d.raum)).toBe(true);
    expect(await kontenVon(gut.d.raum)).toHaveLength(4);
  });

  it("P1: Marke schon vorhanden (setJSONWennNeu → false) — keine Codes, Raum entfernt, Marke unverändert", async () => {
    await laden().setJSON(FEST, { personId: "p-anders", am: "2026-01-01" });
    globalThis.__w6MarkeFest = true;
    const vorher = await raeume();
    const sVorher = await sMenge();
    const r = await starte("Marke Doppelt GmbH");
    expect(r.status, JSON.stringify(r.d)).toBe(500);
    expect(r.d.zugaenge).toBeUndefined();
    expect(await laden().get(FEST, { type: "json" })).toEqual({ personId: "p-anders", am: "2026-01-01" });
    expect(await raeume()).toEqual(vorher);
    expect((await alleKonten(laden())) && (await kontenVon(globalThis.__w6Bleibt))).toHaveLength(4);
    expect(await sMenge()).toEqual(sVorher);
  });

  it("P2: ein Code scheitert — schon geschriebene Codes und der Raum sind weg, nichts in der Nachfassliste", async () => {
    globalThis.__w6KontoFehler = 2;          // der zweite Code scheitert
    const vorher = await raeume();
    const kVorher = await tKonten();
    const sVorher = await sMenge();
    const r = await starte("Code Kaputt GmbH");
    expect(r.status, JSON.stringify(r.d)).toBe(500);
    expect(r.d.zugaenge).toBeUndefined();
    expect(await raeume()).toEqual(vorher);
    expect(await neueTKonten(kVorher)).toEqual([]);
    expect(await sMenge()).toEqual(sVorher);
    expect(await kontenVon(globalThis.__w6Bleibt)).toHaveLength(4);
  });

  it("P2: die Nachfassliste scheitert — Codes und Raum sind weg, keine Codes in der Antwort", async () => {
    globalThis.__w6VermerkFehler = true;
    const vorher = await raeume();
    const kVorher = await tKonten();
    const r = await starte("Vermerk Kaputt GmbH");
    expect(r.status, JSON.stringify(r.d)).toBe(500);
    expect(r.d.zugaenge).toBeUndefined();
    expect(await raeume()).toEqual(vorher);
    expect(await neueTKonten(kVorher)).toEqual([]);
    expect(await raumBelegt(laden(), globalThis.__w6Bleibt)).toBe(true);
  });
});
