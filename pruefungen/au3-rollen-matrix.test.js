/* ==========================================================================
   AU-3 (Stabilisierung 15.12.2026): Verdachtsfälle V-1 bis V-3 des Auth-Audits — Verhalten festgehalten, Matrix berichtigt

   Das Verhalten dieser drei Wege ist gewollt; RECHTEMATRIX.md und ein Kommentar sagten etwas anderes. Die Prüfung hält
   beides zusammen: das Verhalten über die echten Handler (Wegwerfablage, erfundene Daten) und die Sätze der Matrix.

   V-1  /api/import/*: Leitung und Planung dürfen auch mit einem Zugang OHNE Person importieren (Altbetriebe). Das ist kein
        Rechtegewinn: derselbe Zugang schreibt über PUT /api/bestand ohnehin Personal. Nie: Kundenrolle, Schichtverantwortung,
        Beschäftigte, Betriebsrat.
   V-2  /api/sicherung, /api/sicherungen: Leitung UND Kundenrolle (SICHERUNG_ROLLEN); /api/wiederherstellen nur Leitung.
   V-3  /api/stempeln: auch der Betriebsrat (eigene Zeit); /api/zeit-bestaetigen: nur Rollen mit Schreibumfang, Betriebsrat 403.

   Aufruf: npx vitest run pruefungen/au3-rollen-matrix.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "au3-rollen";
let wurzel, laden, daten, importWeg, sitzungAnlegen, B, matrix;
const T = {};
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, roh, kopf = {} } = {}) => {
  nr += 1;
  const h = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.33.${Math.floor(nr / 250)}.${nr % 250}`, ...kopf };
  if (methode !== "GET" && roh === undefined) h["content-type"] = "application/json";
  if (token) h.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: h,
    ...(methode === "GET" ? {} : { body: roh !== undefined ? roh : JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "ALLE", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "Wohnbereich 1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
  personen: [person("l", "leitung"), person("p", "planer"), person("s", "subplaner"), person("m", "mitarbeiter"), person("r", "betriebsrat")] }] });
const sitzung = async (k, rolle, personId) => {
  T[k] = (await sitzungAnlegen({ bestand: RAUM, name: `Test ${k}`, rolle, person: personId, betrieb: 0, mandantId: "m-a", einheit: null }, 2 * 3600 * 1000)).token;
};
const csv = Buffer.from("Personalnummer;Nachname;Vorname;E-Mail;Einheit;Eintritt;Wochenstunden\n3001;Neumann;Lena;;Wohnbereich 1;;30\n", "utf8");
const hochladen = (token) => anfrage(importWeg, "/api/import/upload", { token, roh: csv,
  kopf: { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent("p.csv") } });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-au3-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  importWeg = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await sitzung("LT", "leitung", "l");
  await sitzung("PL", "planer", "p");
  await sitzung("SV", "subplaner", "s");
  await sitzung("MA", "mitarbeiter", "m");
  await sitzung("BR", "betriebsrat", "r");
  await sitzung("LT0", "leitung", null);          // Zugang ohne Person (Altbetrieb)
  await sitzung("PL0", "planer", null);
  await sitzung("KU", "kunde", null);             // Altrolle „kunde“ ohne Person
  await sitzung("KU2", "kunde", "m");             // „kunde“ mit Person: gilt als die Rolle der Person (Beschäftigte)
  matrix = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "RECHTEMATRIX.md"), "utf8");
});
afterAll(async () => {
  delete process.env.CENTRIC_IMPORT_AKTIV;
  await rm(wurzel, { recursive: true, force: true });
});

const zeile = (anfang) => matrix.split(/\r?\n/).find((l) => l.startsWith(anfang)) || "";

describe("V-1: Import mit Zugang ohne Person", () => {
  it("Leitung und Planung ohne Person dürfen den Import beginnen (201), wie mit Person", async () => {
    for (const k of ["LT", "LT0", "PL0"]) {
      const r = await hochladen(T[k]);
      expect(r.status, `${k}: ${r.roh}`).toBe(201);
      await anfrage(importWeg, "/api/import/verwerfen", { token: T[k], rumpf: { vorgang: r.vorgang } });
    }
  });
  it("kein Rechtegewinn: dieselben Zugänge ohne Person schreiben Personal auch über PUT /api/bestand", async () => {
    for (const k of ["LT0", "PL0"]) {
      const g = await anfrage(daten, "/api/bestand", { methode: "GET", token: T[k] });
      expect(g.status, g.roh).toBe(200);
      const b = JSON.parse(JSON.stringify(g.bestand));
      b.mandanten[0].personen.push({ ...person(`neu-${k}`, "mitarbeiter") });
      const p = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T[k], rumpf: { bestand: b, etag: g.etag } });
      expect(p.status, `${k}: ${p.roh}`).toBe(200);
    }
  });
  it("Gegenprobe: Kundenrolle (ohne wie mit Person), Schichtverantwortung, Beschäftigte, Betriebsrat: 403", async () => {
    for (const k of ["KU", "KU2", "SV", "MA", "BR"]) {
      const r = await hochladen(T[k]);
      expect(r.status, k).toBe(403);
      expect(r.code, k).toBe("KEINE_BERECHTIGUNG");
    }
  });
  it("Matrix: Leitung und Planung auch ohne Person, Kundenrolle 403", () => {
    const z = zeile("| `POST /api/import/upload`");
    expect(z).toMatch(/auch mit einem Zugang ohne Person/);
    expect(z).toMatch(/Kundenrolle/);
  });
});

describe("V-2: Sicherungen", () => {
  it("Leitung und Kundenrolle ohne Person: auflisten und anlegen; wiederherstellen nur Leitung", async () => {
    for (const k of ["LT", "KU"]) {
      expect((await anfrage(daten, "/api/sicherungen", { methode: "GET", token: T[k] })).status, k).toBe(200);
    }
    expect((await anfrage(daten, "/api/sicherung", { token: T.KU, rumpf: {} })).status).toBe(200);
    expect((await anfrage(daten, "/api/wiederherstellen", { token: T.KU, rumpf: { marke: "x" } })).status).toBe(403);
    /* Leitung: ohne gültige Marke 400 — also nicht 403. */
    expect((await anfrage(daten, "/api/wiederherstellen", { token: T.LT, rumpf: { marke: "x" } })).status).toBe(400);
  });
  it("Planung, Schichtverantwortung, Beschäftigte, Betriebsrat und „kunde“ mit Person (wirksam: Beschäftigte): 403", async () => {
    for (const k of ["PL", "SV", "MA", "BR", "KU2"]) {
      expect((await anfrage(daten, "/api/sicherungen", { methode: "GET", token: T[k] })).status, `${k} sicherungen`).toBe(403);
      expect((await anfrage(daten, "/api/sicherung", { token: T[k], rumpf: {} })).status, `${k} sicherung`).toBe(403);
      expect((await anfrage(daten, "/api/wiederherstellen", { token: T[k], rumpf: { marke: "x" } })).status, `${k} wiederherstellen`).toBe(403);
    }
  });
  it("Matrix: Sicherungen anlegen und sehen Leitung und Kundenrolle, Wiederherstellen nur Leitung", () => {
    const s = zeile("| `/api/sicherung`, `/api/sicherungen`");
    expect(s).toMatch(/Kundenrolle/);
    expect(s).not.toMatch(/wiederherstellen/);
    const w = zeile("| `/api/wiederherstellen`");
    expect(w).toMatch(/nur Leitung/);
    expect(w).toMatch(/nie die Kundenrolle/);
  });
});

describe("V-3: stempeln und zeit-bestaetigen", () => {
  it("Betriebsrat stempelt die eigene Zeit, bestätigt aber keine Zeit (403: reiner Prüfzugang)", async () => {
    expect((await anfrage(daten, "/api/stempeln", { token: T.BR, rumpf: { art: "start" } })).status).toBe(200);
    const z = await anfrage(daten, "/api/zeit-bestaetigen", { token: T.BR, rumpf: { datum: "2026-12-01", start: "06:00", ende: "14:00", grund: "Probe" } });
    expect(z.status, z.roh).toBe(403);
  });
  it("Gegenprobe: Beschäftigte, Schichtverantwortung, Planung, Leitung kommen am Rechtetor vorbei (nicht 403)", async () => {
    for (const k of ["MA", "SV", "PL", "LT"]) {
      const z = await anfrage(daten, "/api/zeit-bestaetigen", { token: T[k], rumpf: { datum: "2026-12-01", start: "06:00", ende: "14:00", grund: "Probe" } });
      expect(z.status, `${k}: ${z.roh}`).not.toBe(403);
    }
  });
  it("Matrix: zeit-bestaetigen nur mit Schreibumfang, Betriebsrat 403; stempeln auch der Betriebsrat", () => {
    const z = zeile("| `/api/stempeln`, `/api/zeit-bestaetigen`");
    expect(z).toMatch(/`\/api\/stempeln` auch der Betriebsrat/);
    expect(z).toMatch(/`\/api\/zeit-bestaetigen` nur Rollen mit Schreibumfang/);
    expect(z).toMatch(/Betriebsrat 403/);
  });
});
