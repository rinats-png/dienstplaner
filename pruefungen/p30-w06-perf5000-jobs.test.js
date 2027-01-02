// P30-W06: ID 83 Hintergrunddienste & ID 85 REQ-042 / 5.000-MA-Erstentwurf-/Zyklus-Grenzwerte
// Synthetische Daten, feste Uhr (toFake: ["Date"]), kein Host-OOM, kein Netz.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { testbetriebeAufraeumen } from "../server/lib/aufraeumen.mjs";
import { nachfassen, zustellungAufraeumen, warteSchluessel } from "../server/lib/versand.mjs";
import { ausfallNachfassen } from "../server/lib/ausfallkette-takt.mjs";
import { stapelLauf } from "../server/lib/einladung-stapel.mjs";
import { tarifRabattLauf, tarifRabattTaktStarten, tarifRabattTaktStoppen } from "../server/lib/tarif-rabatt-takt.mjs";
import { planerAutoVormerken, planerAutoLauf, planerAutoStatusAbrufen, AUTO_ENTWURF_PRAEFIX } from "../server/lib/planer-auto.mjs";
import { planerEinstieg, PLANER_EINTEILUNGEN_HOECHST, PLANER_STANDARD } from "../server/lib/engine/planer.mjs";
import { einheitenPartitionPruefen, teilBetriebBauen, planeVorschlagPartitioniert } from "../server/lib/engine/planer-partition.mjs";
import { UEBERNAHME_GRENZE } from "../server/lib/engine/planer-uebernahme.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";

const WURZEL = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const HEUTE = "2026-12-20";
const T0 = Date.parse(`${HEUTE}T10:00:00.000Z`);
const YM = "2027-02";

function memoryStore() {
  const daten = new Map();
  const metas = new Map();
  let seq = 0;
  return {
    daten,
    async get(k, opt) {
      if (!daten.has(k)) return null;
      const v = daten.get(k);
      if (opt && opt.type === "json") return structuredClone(v);
      return v;
    },
    async getMetadata(k) {
      if (!daten.has(k)) return null;
      return metas.get(k) || { etag: "0", metadata: {} };
    },
    async getWithMetadata(k, opt) {
      if (!daten.has(k)) return null;
      const v = daten.get(k);
      const m = metas.get(k) || { etag: "0", metadata: {} };
      return { data: opt && opt.type === "json" ? structuredClone(v) : v, etag: m.etag, metadata: structuredClone(m.metadata) };
    },
    async setJSON(k, v, opt) {
      daten.set(k, structuredClone(v));
      metas.set(k, { etag: String(++seq), metadata: structuredClone((opt && opt.metadata) || {}) });
    },
    async setJSONWennNeu(k, v, opt) {
      if (daten.has(k)) return false;
      daten.set(k, structuredClone(v));
      metas.set(k, { etag: String(++seq), metadata: structuredClone((opt && opt.metadata) || {}) });
      return true;
    },
    async delete(k) {
      daten.delete(k);
      metas.delete(k);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...daten.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key }));
      return { blobs };
    },
  };
}

function baueBetrieb(n, { perUnit = 25, mandantId = "m-p30-w06", mitZyklus = false } = {}) {
  const gruppen = Math.max(2, Math.ceil(n / perUnit));
  const einheiten = [];
  for (let g = 1; g <= gruppen; g++) {
    einheiten.push({ id: `e${g}`, name: `Einheit ${g}` });
  }
  const personen = [];
  for (let i = 1; i <= n; i++) {
    const g = ((i - 1) % gruppen) + 1;
    personen.push({
      id: `p${i}`,
      vorname: `V${i}`,
      nachname: `N${i}`,
      bereich: `e${g}`,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `e${g}` }],
      eintritt: "2024-01-01",
      wochenstunden: i % 5 === 0 ? 30 : 40,
      qualifikationen: i % 3 === 0 ? ["fk"] : [],
      imSchichtdienst: true,
      gruppe: ((i - 1) % 4) + 1,
      rolle: i === 1 ? "leitung" : "mitarbeiter",
    });
  }
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  const bedarf = Math.max(1, Math.floor(n / 12));
  return {
    id: mandantId,
    name: "Synth-P30-W06",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: {
      wochen: 1,
      tage: mitZyklus ? ["F", "F", "F", "F", "F", "-", "-"] : ["-", "-", "-", "-", "-", "-", "-"],
    },
    personen,
    einheiten,
    dienstarten: [
      { id: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, Math.floor(bedarf * 0.7)), so: Math.max(1, Math.floor(bedarf * 0.7)) } },
      { id: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.8)), fr: Math.max(1, Math.floor(bedarf * 0.8)), sa: Math.max(1, Math.floor(bedarf * 0.5)), so: Math.max(1, Math.floor(bedarf * 0.5)) } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.4)), fr: Math.max(1, Math.floor(bedarf * 0.4)), sa: Math.max(1, Math.floor(bedarf * 0.3)), so: Math.max(1, Math.floor(bedarf * 0.3)) } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
}

let tempDaten;
let tempZustand;
const origEnv = {
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
  CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_AUFRAEUMEN: process.env.CENTRIC_AUFRAEUMEN,
};

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  tempDaten = await mkdtemp(path.join(tmpdir(), "centric-p30-w06-daten-"));
  tempZustand = await mkdtemp(path.join(tmpdir(), "centric-p30-w06-zustand-"));
  process.env.CENTRIC_DATEN = tempDaten;
  process.env.CENTRIC_ZUSTAND = tempZustand;
  process.env.CENTRIC_PFEFFER = "pfeffer-p30-w06-synth-0123456789";
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_AUFRAEUMEN = "an";
});

afterEach(() => {
  tarifRabattTaktStoppen();
});

afterAll(async () => {
  tarifRabattTaktStoppen();
  vi.useRealTimers();
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (tempDaten) await rm(tempDaten, { recursive: true, force: true });
  if (tempZustand) await rm(tempZustand, { recursive: true, force: true });
});

describe("ID 83 — Hintergrunddienste (Idempotenz, Fehlerisolation, Timeout/unref, Abbruch, Doppel-Start-Sperre)", () => {
  it("bindungErneuern ist idempotent ohne Epoche, serialisiert parallele Aufrufe und isoliert Fehler", async () => {
    const { bindungErneuern, schluesselEpoche } = await import("../server/lib/schluesselepoche.mjs");
    const ablage = memoryStore();

    const leer = await bindungErneuern({ ablage, nurWennVorhanden: true });
    expect(leer).toEqual({ erneuert: false });

    const kaputt = {
      async get() { throw new Error("ablage-fehler"); },
      async setJSON() { throw new Error("ablage-fehler"); },
    };
    await expect(bindungErneuern({ ablage: kaputt, nurWennVorhanden: true })).rejects.toThrow(/Schlüsselbindung/);

    const erst = await schluesselEpoche({ ablage });
    expect(erst.epoche).toMatch(/^[0-9a-f]{32}$/);

    const [a, b, c] = await Promise.all([
      bindungErneuern({ ablage, nurWennVorhanden: true }),
      bindungErneuern({ ablage, nurWennVorhanden: true }),
      bindungErneuern({ ablage, nurWennVorhanden: true }),
    ]);
    for (const r of [a, b, c]) {
      expect(r.erneuert).toBe(true);
      expect(r.neueEpoche).toBe(false);
    }
    const nach = await schluesselEpoche({ ablage });
    expect(nach.epoche).toBe(erst.epoche);
    expect(nach.erneuert).toBeNull();
  });

  it("testbetriebeAufraeumen erzwingt Doppel-Start-Sperre (TOCTOU + setJSONWennNeu), Abbruch und Sperrfreigabe nach Fehler", async () => {
    let sperreFreigeben;
    let listAufrufe = 0;
    const base = memoryStore();
    const sitzungen = memoryStore();
    const slowStore = {
      ...base,
      async get(k, opt) {
        if (k === "aufraeumen:sperre") {
          await new Promise((res) => { sperreFreigeben = res; });
        }
        return base.get(k, opt);
      },
      async list(arg) {
        listAufrufe += 1;
        return base.list(arg);
      },
    };

    const p1 = testbetriebeAufraeumen(slowStore, sitzungen, { jetzt: T0 });
    const p2 = await testbetriebeAufraeumen(base, sitzungen, { jetzt: T0 });
    expect(p2.uebersprungen).toBe(true);
    expect(listAufrufe).toBe(0);
    sperreFreigeben();
    const r1 = await p1;
    expect(r1.uebersprungen).toBe(false);
    expect(await base.get("aufraeumen:sperre", { type: "json" })).toBeNull();

    const verwehrt = {
      ...base,
      async setJSONWennNeu() { return false; },
    };
    const rClaim = await testbetriebeAufraeumen(verwehrt, sitzungen, { jetzt: T0 });
    expect(rClaim.uebersprungen).toBe(true);

    const ablauf = new Date(T0 - 120 * 86_400_000).toISOString();
    const raum = "t-p30-abbruch";
    const sAbbruch = memoryStore();
    await sAbbruch.setJSON(`kern:${raum}`, {
      version: 5,
      mandanten: [{ id: "m1", name: "Test", status: "test", selbstAngelegt: true, laeuftAb: ablauf, personen: [] }],
    });
    await sAbbruch.setJSON("konto:k-abbruch", { bestand: raum, rolle: "leitung", selbstAngelegt: true, laeuftAb: ablauf });
    const rAbb = await testbetriebeAufraeumen(sAbbruch, sitzungen, { jetzt: T0, abbruch: () => true });
    expect(rAbb.abgebrochen).toBe(true);
    expect(rAbb.geloescht).toEqual([]);
    expect(await sAbbruch.get(`kern:${raum}`, { type: "json" })).not.toBeNull();
    expect(await sAbbruch.get("aufraeumen:sperre", { type: "json" })).toBeNull();

    const blind = {
      ...memoryStore(),
      async list() { throw new Error("list-defekt"); },
    };
    const rErr = await testbetriebeAufraeumen(blind, sitzungen, { jetzt: T0 });
    expect(rErr.fehler.length).toBeGreaterThanOrEqual(1);
    expect(await blind.get("aufraeumen:sperre", { type: "json" })).toBeNull();
    const rNach = await testbetriebeAufraeumen(memoryStore(), sitzungen, { jetzt: T0 });
    expect(rNach.uebersprungen).toBe(false);
  });

  it("nachfassen und zustellungAufraeumen beachten Abbruch/Frist und räumen defekte Wartesätze fehlerisoliert ab", async () => {
    const store = memoryStore();
    const wk = warteSchluessel("r1", "m1", "n1", "mail");
    await store.setJSON(wk, { raum: "r1", mandantId: "m1", nid: "n1", kanal: "mail", naechster: new Date(T0 - 60_000).toISOString() });
    let getZaehler = 0;
    const spyStore = {
      ...store,
      async get(k, opt) { getZaehler += 1; return store.get(k, opt); },
    };
    const abb = await nachfassen(spyStore, { jetzt: T0, abbruch: () => true });
    expect(abb).toEqual({ geprueft: 0, angestossen: 0, entfallen: 0, fehler: 0 });
    expect(getZaehler).toBe(0);

    const frist = await nachfassen(spyStore, { jetzt: T0, bis: T0 - 1 });
    expect(frist).toEqual({ geprueft: 0, angestossen: 0, entfallen: 0, fehler: 0 });
    expect(getZaehler).toBe(0);

    const defektKey = "zustellwarte:r1:m1:defekt:mail";
    await store.setJSON(defektKey, { naechster: new Date(T0 - 10_000).toISOString() });
    const rDef = await nachfassen(store, { jetzt: T0 });
    expect(rDef.fehler).toBeGreaterThanOrEqual(1);
    expect(await store.get(defektKey, { type: "json" })).toBeNull();

    await store.setJSON("zustellung:r1:m1:alt:mail", { status: "gesendet", versuche: 1, zeit: new Date(T0 - 60 * 86_400_000).toISOString(), nid: "n-alt" });
    const zAbb = await zustellungAufraeumen(store, { jetzt: T0, abbruch: () => true });
    expect(zAbb).toEqual({ protokoll: 0, kontingent: 0, waisen: 0, sperren: 0, fehler: 0 });
    expect(await store.get("zustellung:r1:m1:alt:mail", { type: "json" })).not.toBeNull();

    const zTrocken = await zustellungAufraeumen(store, { jetzt: T0, trocken: true });
    expect(zTrocken.protokoll).toBe(1);
    expect(await store.get("zustellung:r1:m1:alt:mail", { type: "json" })).not.toBeNull();
  });

  it("ausfallNachfassen, stapelLauf, tarifRabattTakt und planerAutoLauf isolieren Fehler und respektieren Abbruch/Doppel-Start-Sperre", async () => {
    const store = memoryStore();
    await store.setJSON("ausfallwarte:r1:m1:k1", { raum: "r1", mandantId: "m1", ketteId: "k1", faelligAt: new Date(T0 - 1000).toISOString(), erwarteteVersion: 1 });
    const ausAbb = await ausfallNachfassen(store, { jetzt: new Date(T0), abbruch: () => true });
    expect(ausAbb).toEqual({ bearbeitet: 0, uebersprungen: 0, ausgesetzt: 0 });

    const claimFehlerStore = {
      ...memoryStore(),
      async list({ prefix = "" } = {}) {
        if (prefix === "ausfallclaim:") throw new Error("claim-list-kaputt");
        return { blobs: [] };
      },
    };
    const ausErr = await ausfallNachfassen(claimFehlerStore, { jetzt: new Date(T0), bis: T0 + 10_000 });
    expect(ausErr).toEqual({ bearbeitet: 0, uebersprungen: 0, ausgesetzt: 0 });

    const stAbb = await stapelLauf(store, { jetzt: () => T0, abbruch: () => true });
    expect(stAbb).toEqual({ stapel: 0, bearbeitet: 0, fehler: 0 });

    let zweiterAufgerufen = false;
    const tErg = await tarifRabattLauf(store, {
      jetzt: new Date(T0),
      abbruch: () => false,
      tarifwechselAnFn: () => false,
      ablaufPruefenFn: async () => { throw new Error("rabatte-fehler"); },
      stichtagPruefenFn: async () => {
        zweiterAufgerufen = true;
        return { ok: true, angewendet: [], klaerungErforderlich: [], verworfen: [], unveraendert: [] };
      },
      logger: { log: () => {}, error: () => {} },
    });
    expect(tErg.ok).toBe(false);
    expect(tErg.rabatteFehler).toBe("rabatte-fehler");
    expect(zweiterAufgerufen).toBe(true);

    const t1 = tarifRabattTaktStarten(store, { startMs: 60_000, taktMs: 60_000, logger: { log: () => {}, error: () => {} } });
    const t2 = tarifRabattTaktStarten(store, { startMs: 60_000, taktMs: 60_000, logger: { log: () => {}, error: () => {} } });
    expect(t1).toBe(true);
    expect(t2).toBe(false);
    tarifRabattTaktStoppen();
    tarifRabattTaktStoppen();

    const paAbb = await planerAutoLauf(store, { jetzt: new Date(T0), direkt: true, abbruch: () => true });
    expect(paAbb).toEqual({ verarbeitet: 0, ergebnisse: [] });
  });

  it("server.mjs sichert Timer-Handles, verhindert TDZ, prüft Abbruch/Überlappung und stoppt alle Takte in beenden()", async () => {
    const src = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    const idxBeendetDecl = src.indexOf("let beendet = false;");
    const idxBindungCall = src.indexOf("bindungTakt();");
    expect(idxBeendetDecl).toBeGreaterThan(-1);
    expect(idxBindungCall).toBeGreaterThan(idxBeendetDecl);

    for (const handle of [
      "BINDUNG_INTERVALL_TIMER",
      "AUFRAEUMEN_START_TIMER",
      "AUFRAEUMEN_INTERVALL_TIMER",
      "ZUSTELL_INTERVALL_TIMER",
      "STAPEL_INTERVALL_TIMER",
      "PREISVERSION_START_TIMER",
      "PREISVERSION_INTERVALL_TIMER",
      "AUSFALL_START_TIMER",
      "AUSFALL_INTERVALL_TIMER",
    ]) {
      expect(src, `${handle}.unref()`).toContain(`${handle}.unref();`);
    }
    const beendenBlock = src.slice(src.indexOf("function beenden("), src.indexOf('process.on("SIGTERM"'));
    for (const stop of [
      "clearInterval(BINDUNG_INTERVALL_TIMER)",
      "clearTimeout(AUFRAEUMEN_START_TIMER)",
      "clearInterval(AUFRAEUMEN_INTERVALL_TIMER)",
      "clearInterval(ZUSTELL_INTERVALL_TIMER)",
      "clearInterval(STAPEL_INTERVALL_TIMER)",
      "clearTimeout(AUSFALL_START_TIMER)",
      "clearInterval(AUSFALL_INTERVALL_TIMER)",
      "ueberwachungStoppen()",
      "planerAutoSchedulerStoppen()",
      "planerAuftraegeSchliessen()",
      "tarifRabattTaktStoppen()",
      "preisversionTaktStoppen()",
    ]) {
      expect(beendenBlock, stop).toContain(stop);
    }
    expect(src).toContain('import { planerAuftraegeSchliessen } from "./server/lib/planer-auftrag.mjs";');
    expect(beendenBlock).toMatch(/planerPoolDrain\s*=\s*Promise\.resolve\(planerDrain\)[\s\S]*?\.then\(\(\) => planerAuftraegeSchliessen\(\)\)[\s\S]*?\.catch\(/);
    expect(beendenBlock).toMatch(/const jobsFertig = Promise\.race\(\[\s*Promise\.allSettled\(\[[\s\S]*?\bplanerPoolDrain\b/);
    expect(src).toContain("aufraeumenLaeuft");
    expect(src.match(/abbruch:\s*\(\)\s*=>\s*beendet/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });
});

describe("ID 85 — REQ-042 / 5.000-MA-Erstentwurf-/Zyklus-Grenzwerte & Partitionierung", () => {
  it("benchmarkt 500/1000 MA deterministisch mit expliziter 2.000er-Abschnittskennzeichnung (keine stille Kappung)", { timeout: 60_000 }, () => {
    const messungen = [];
    for (const n of [500, 1000]) {
      const m = baueBetrieb(n);
      const t0 = performance.now();
      const r1 = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
      const ms = Number((performance.now() - t0).toFixed(1));
      const r2 = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });

      expect(r1.status).toBe("ok");
      expect(r1.partition?.art).toBe("einheiten");
      expect(r1.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
      expect(r1.gesetzt).toEqual(r2.gesetzt);
      expect(r1.offen).toEqual(r2.offen);
      expect(r1.rang.gesetz).toBe(0);
      expect(r1.rang.muss).toBe(0);
      expect(new Set(r1.gesetzt.map((g) => `${g.personId}|${g.datum}`)).size).toBe(r1.gesetzt.length);
      expect(r1.teilvorschlag).toBe(true);
      expect(r1.fortsetzungMoeglich).toBe(true);
      expect(r1.abschnitt.einheitenGesamt).toBe(r1.partition.teile);
      expect(r1.abschnitt.einheitenGeplant).toBeGreaterThan(0);
      expect(r1.abschnitt.einheitenOffen).toBe(r1.abschnitt.einheitenGesamt - r1.abschnitt.einheitenGeplant);
      for (const o of r1.offen) {
        expect(Boolean(o.grund || o.ursache), JSON.stringify(o)).toBe(true);
      }
      messungen.push({ ma: n, ms, teile: r1.partition.teile, gesetzt: r1.gesetzt.length, offen: r1.offen.length, abschnitt: r1.abschnitt });
    }
    console.info("P30_W06_BENCH=" + JSON.stringify(messungen));
  });

  it("synthetischer 5.000-MA-Skalierungstest: disjunkte Partitionen, 2.000er-Teilvorschlag ohne OOM und ohne stille Abschneidung", { timeout: 60_000 }, () => {
    const m = baueBetrieb(5000);
    const tage = Array.from({ length: 28 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
    const tPart0 = performance.now();
    const part = einheitenPartitionPruefen(m, YM, tage, { freigabe: true, sollOrientiert: true }, m.dienstarten, PLANER_STANDARD.aufwand);
    const msPart = Number((performance.now() - tPart0).toFixed(1));
    expect(part).not.toBeNull();
    expect(part.teile.length).toBe(200);

    const gesehen = new Set();
    let fSum = 0;
    for (let i = 0; i < part.teile.length; i++) {
      const tb = teilBetriebBauen(m, part, i);
      fSum += tb.dienstarten.find((d) => d.id === "F").mindest.mo_do;
      for (const p of tb.personen) {
        expect(gesehen.has(p.id)).toBe(false);
        gesehen.add(p.id);
      }
    }
    expect(gesehen.size).toBe(5000);
    expect(fSum).toBe(m.dienstarten.find((d) => d.id === "F").mindest.mo_do);

    const t0 = performance.now();
    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
    const msPlan = Number((performance.now() - t0).toFixed(1));
    expect(r.status).toBe("ok");
    expect(r.partition.teile).toBe(200);
    expect(r.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    expect(r.teilvorschlag).toBe(true);
    expect(r.fortsetzungMoeglich).toBe(true);
    expect(r.abschnitt.einheitenGesamt).toBe(200);
    expect(r.abschnitt.einheitenGeplant).toBeGreaterThan(0);
    expect(r.abschnitt.einheitenOffen).toBe(200 - r.abschnitt.einheitenGeplant);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    for (const o of r.offen) {
      expect(Boolean(o.grund || o.ursache), JSON.stringify(o)).toBe(true);
    }
    console.info("P30_W06_5000=" + JSON.stringify({ msPart, msPlan, gesetzt: r.gesetzt.length, abschnitt: r.abschnitt, rssMb: Number((process.memoryUsage().rss / 1_048_576).toFixed(1)) }));
  });

  it("planeVorschlagPartitioniert zählt eine im Kern/bei Übernahme geschnittene Einzel-Einheit nie als fertig geplant", () => {
    const m = baueBetrieb(150, { perUnit: 75 });
    const tage = Array.from({ length: 28 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
    const part = einheitenPartitionPruefen(m, YM, tage, { freigabe: true, sollOrientiert: true }, m.dienstarten, PLANER_STANDARD.aufwand);
    expect(part).not.toBeNull();
    const r = planeVorschlagPartitioniert(
      m, YM, { freigabe: true, sollOrientiert: true }, part, m.dienstarten, 1, 100000, null,
      () => ({
        status: "ok",
        ym: YM,
        startwert: 1,
        gesetzt: [
          { personId: "p1", datum: `${YM}-01`, dienstId: "F", art: "einzel" },
          { personId: "p2", datum: `${YM}-01`, dienstId: "F", art: "einzel" },
          { personId: "p3", datum: `${YM}-01`, dienstId: "F", art: "einzel" },
        ],
        offen: [],
        rang: { gesetz: 0, muss: 0, soll: 0, stabilitaet: 3 },
        aufwand: { grenze: 100000, verbraucht: 10, ausgeschoepft: false },
        verbessert: 0,
      }),
      2,
    );
    expect(r.status).toBe("ok");
    expect(r.gesetzt).toHaveLength(2);
    expect(r.teilvorschlag).toBe(true);
    expect(r.fortsetzungMoeglich).toBe(true);
    expect(r.abschnitt).toEqual({ einheitenGeplant: 0, einheitenGesamt: 2, einheitenOffen: 2, einteilungen: 2 });
  });

  it("planerAutoLauf (direkt) kappt auf UEBERNAHME_GRENZE und erhält teilvorschlag/fortsetzungMoeglich/abschnitt im Entwurf", { timeout: 60_000 }, async () => {
    const store = memoryStore();
    const raum = "r-p30-w06-auto";
    const m = baueBetrieb(500);
    await bestandSchreiben(store, raum, { version: 5, mandanten: [m] }, { durch: "test" });
    await planerAutoVormerken(store, { raum, mandantId: m.id, monate: [YM], ausloeser: "manuell", jetztMs: T0, debounceMs: 0 });

    const lauf = await mitTagesdatum(HEUTE, () => planerAutoLauf(store, { jetzt: new Date(T0), direkt: true }));
    expect(lauf.verarbeitet).toBe(1);
    expect(lauf.ergebnisse[0].status).toBe("entwurf_bereit");

    const entwurfKey = [...store.daten.keys()].find((k) => k.startsWith(AUTO_ENTWURF_PRAEFIX));
    expect(entwurfKey).toBeTruthy();
    const entwurf = await store.get(entwurfKey, { type: "json" });
    expect(entwurf.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    expect(entwurf.teilvorschlag).toBe(true);
    expect(entwurf.fortsetzungMoeglich).toBe(true);
    expect(entwurf.abschnitt.einheitenGesamt).toBe(20);
    expect(entwurf.abschnitt.einheitenOffen).toBeGreaterThan(0);

    const status = await planerAutoStatusAbrufen({
      store,
      sitzung: { bestand: raum, mandantId: m.id, rolle: "leitung", person: "p1", betrieb: 0 },
      ym: YM,
      jetzt: new Date(T0),
    });
    expect(status.status).toBe(200);
    expect(status.daten.entwurf.teilvorschlag).toBe(true);
    expect(status.daten.entwurf.fortsetzungMoeglich).toBe(true);
    expect(status.daten.entwurf.abschnitt.einheitenGesamt).toBe(20);
  });
});
