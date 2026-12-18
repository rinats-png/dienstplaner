// zeit-ok: Nur erfundene Testdaten und feste Zeichenketten; die laufende Uhr dient allein der Szenarioanlage (Zugangscodes, Sitzungen).
/* ==========================================================================
   BE-E7b (Betreiberentscheidung 16.12.2026, Variante B): zentrale Löschbuch-Prüfung für die 13 Wege, die sie bisher nicht fragten
   (altplan, ausfallvorschlag, einsatzauswertung, erklaerer, fragendaten, governance, gutachten, hilfe, import, lage,
   nachrichtenwerkstatt, planaenderungen, vertretung). `lage` hat keinen Raum (nur Betreiber, sonst 403); die zwölf übrigen rufen
   `sitzungsRaumTor` (lib/loeschbuch.mjs) gleich nach der Sitzung.

   Geprüft:
   - Schalter CENTRIC_LOESCHBUCH aus (Vorgabe): kein Unterschied zu vorher, kein einziges Lesen des Löschbuchs.
   - Schalter an, Raum nicht freigegeben (Buch trägt „raum“): jeder dieser Wege antwortet 503 mit Code LOESCHBUCH, ohne
     Betriebsnamen; Schalter an, anderer Raum frei: dieselbe Antwort wie bei aus.
   - Reihenfolge: das Tor steht in jedem der zwölf Handler nach der Sitzung und vor dem ersten Lesen oder Schreiben.
   Die Wege hinter ausgeschalteten Funktionen (…_AN = false) werden mit dem Prüfparameter `an` angesprochen, wie ihre Tests.
   Aufruf: npx vitest run pruefungen/loeschbuch-zentral-be-e7b.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 90000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-e7b-zentral-0123456789";
const RAUM_GELOESCHT = "e7b-geloescht";
const RAUM_FREI = "e7b-frei";
let wurzel, zustand, laden, B, L, M, daten, kontoSchreiben, ablageSchluessel;
let nr = 0, zaehler = 0;

const anfrage = async (handler, pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }));
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, wartet: a.headers.get("retry-after"), code: d.code, ...d };
};
const person = (id, rolle) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb Geheimname", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1", name: "WB1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [],
  abwesenheiten: [], personen: [person("l", "leitung"), person("m1", "mitarbeiter")] }] });
const sitz = async (raum, rolle, personId) => {
  const code = `E7B${raum.length}-${rolle.slice(0, 4).toUpperCase()}-${String(++zaehler).padStart(4, "0")}`;
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: raum, rolle, person: personId, betrieb: 0,
    mandantId: "m-a", demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const an = () => { process.env.CENTRIC_LOESCHBUCH = "true"; };
const aus = () => { delete process.env.CENTRIC_LOESCHBUCH; };

/** Die elf Wege mit Handler-Aufruf, die sich ohne weiteren Aufbau ansprechen lassen (vertretung: siehe Reihenfolge-Test). */
const wege = () => ({
  altplan: (t) => anfrage(M.altplan, "/api/altplan-vorschau", { methode: "POST", token: t, rumpf: { tabelle: [["a"]] } }),
  ausfallvorschlag: (t) => anfrage((r) => M.ausfallvorschlag.ausfallvorschlagBehandeln(r, true), "/api/ausfallvorschlag/status", { token: t }),
  einsatzauswertung: (t) => anfrage(M.einsatzauswertung, "/api/einsatzauswertung", { token: t }),
  erklaerer: (t) => anfrage((r) => M.erklaerer.erklaererBehandeln(r, true), "/api/erklaerer/status", { token: t }),
  fragendaten: (t) => anfrage((r) => M.fragendaten.fragendatenBehandeln(r, true), "/api/fragendaten/status", { token: t }),
  governance: (t) => anfrage((r) => M.governance.governanceBehandeln(r, true), "/api/governance", { token: t }),
  gutachten: (t) => anfrage((r) => M.gutachten.gutachtenBehandeln(r, true), "/api/gutachten/status", { token: t }),
  hilfe: (t) => anfrage(M.hilfe, "/api/hilfe/status", { token: t }),
  import: (t) => anfrage(M.import, "/api/import/verwerfen", { methode: "POST", token: t, rumpf: { vorgang: "nicht-vorhanden" } }),
  nachrichtenwerkstatt: (t) => anfrage((r) => M.nachrichtenwerkstatt.nachrichtenwerkstattBehandeln(r, true), "/api/nachrichtenwerkstatt/status", { token: t }),
  planaenderungen: (t) => anfrage((r) => M.planaenderungen.planaenderungenBehandeln(r, true), "/api/planaenderungen/status", { token: t }),
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7b-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
  process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/loeschbuch.mjs");
  M = {};
  for (const n of ["altplan", "ausfallvorschlag", "einsatzauswertung", "erklaerer", "fragendaten", "governance", "gutachten", "hilfe", "import",
    "nachrichtenwerkstatt", "planaenderungen"]) {
    const m = await import(`../server/funktionen/${n}.mjs`);
    M[n] = n === "ausfallvorschlag" || n === "erklaerer" || n === "fragendaten" || n === "governance" || n === "gutachten"
      || n === "nachrichtenwerkstatt" || n === "planaenderungen" ? m : m.default;
  }
  L.loeschbuchErfassungSetzen(true);
});
afterAll(async () => {
  aus();
  for (const k of ["CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_EINSATZ_AUSWERTUNG", "CENTRIC_IMPORT_AKTIV"]) delete process.env[k];
  L.loeschbuchErfassungSetzen(undefined);
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand]) await rm(d, { recursive: true, force: true });
});

describe("Zentrale Prüfung sitzungsRaumTor (Einheit)", () => {
  it("Schalter aus: immer null, auch ohne Sitzung; kein Lesen des Löschbuchs", async () => {
    aus();
    let gelesen = 0;
    const store = new Proxy({}, { get: () => () => { gelesen++; throw new Error("kein Lesen erwartet"); } });
    expect(await L.sitzungsRaumTor(store, { rolle: "leitung", bestand: "x" })).toBeNull();
    expect(await L.sitzungsRaumTor(store, null)).toBeNull();
    expect(gelesen).toBe(0);
  });
  it("Schalter an: Betreiber ohne Raum geht vorbei; Sitzung ohne Raumkennung oder fehlende Sitzung: 503 (fail-closed)", async () => {
    an();
    try {
      /* Auch wenn die Kennung des Betreibers als gelöschter Raum im Buch stünde, geht er vorbei; dieselbe Kennung bei einer Leitung: 503. */
      expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum: "betreiber-raum" }])).geschrieben).toBe(true);
      expect(await L.sitzungsRaumTor(laden(), { rolle: "betreiber", bestand: "betreiber-raum" })).toBeNull();
      expect((await L.sitzungsRaumTor(laden(), { rolle: "leitung", bestand: "betreiber-raum" }))?.status).toBe(503);
      for (const s of [null, undefined, { rolle: "leitung" }, { rolle: "leitung", bestand: "" }, { rolle: "leitung", bestand: 7 }]) {
        const t = await L.sitzungsRaumTor(laden(), s);
        expect(t, JSON.stringify(s)).toBeInstanceOf(Response);
        expect(t.status).toBe(503);
      }
    } finally { aus(); }
  });
});

describe("Die zwölf Wege: Schalter aus unverändert, Schalter an und Raum nicht freigegeben 503", () => {
  let tGel, tFrei, grundlinie;
  beforeAll(async () => {
    for (const raum of [RAUM_GELOESCHT, RAUM_FREI]) await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    tGel = await sitz(RAUM_GELOESCHT, "leitung", "l");
    tFrei = await sitz(RAUM_FREI, "leitung", "l");
    aus();
    grundlinie = {};
    for (const [n, w] of Object.entries(wege())) {
      const r = await w(tGel);
      expect(r.status, `${n} (Schalter aus, vor der Löschung): ${r.roh}`).not.toBe(503);
      expect(r.status, `${n}: Sitzung gilt`).not.toBe(401);
      grundlinie[n] = r.status;
    }
    expect((await L.loeschungenVermerken(laden(), [{ art: "raum", raum: RAUM_GELOESCHT }])).geschrieben).toBe(true);
  });

  it("Schalter aus (Vorgabe): auch mit „raum“ im Buch dieselben Antworten wie vorher", async () => {
    aus();
    for (const [n, w] of Object.entries(wege())) {
      const r = await w(tGel);
      expect(r.status, `${n}: ${r.roh}`).toBe(grundlinie[n]);
    }
  });

  it("Schalter an, Raum nicht freigegeben: 503 LOESCHBUCH ohne Betriebsnamen, mit Wartezeit", async () => {
    an();
    try {
      for (const [n, w] of Object.entries(wege())) {
        const r = await w(tGel);
        expect(r.status, `${n}: ${r.roh}`).toBe(503);
        expect(r.code, n).toBe("LOESCHBUCH");
        expect(r.roh, `${n}: kein Betriebsname`).not.toContain("Geheimname");
        expect(Number(r.wartet), n).toBeGreaterThan(0);
      }
    } finally { aus(); }
  });

  it("Schalter an, anderer Raum frei: dieselbe Antwort wie bei aus (kein falsches 503)", async () => {
    an();
    try {
      for (const [n, w] of Object.entries(wege())) {
        const r = await w(tFrei);
        expect(r.status, `${n}: ${r.roh}`).toBe(grundlinie[n]);
      }
    } finally { aus(); }
  });

  it("Schalter wieder aus: wieder die Grundlinie", async () => {
    aus();
    for (const [n, w] of Object.entries(wege())) expect((await w(tGel)).status, n).toBe(grundlinie[n]);
  });
});

describe("Reihenfolge in allen zwölf Handlern: Sitzung, dann Tor, dann erst Lesen oder Schreiben", () => {
  const ZWOELF = ["altplan", "ausfallvorschlag", "einsatzauswertung", "erklaerer", "fragendaten", "governance", "gutachten", "hilfe",
    "import", "nachrichtenwerkstatt", "planaenderungen", "vertretung"];
  const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((z) => !/^\s*\/\//.test(z)).join("\n");
  const LESEN = /\b(bestandLesen|bestandLesenStreng|bestandSchreiben|unterRaumsperre)\s*\(|\.(get|list|set|setJSON|delete)\(/;
  for (const n of ZWOELF) {
    it(`${n}: sitzungsRaumTor steht nach arbeitssitzungLesen und vor dem ersten Lesen oder Schreiben`, async () => {
      const q = ohneKommentare(await readFile(path.join(process.cwd(), "server/funktionen", `${n}.mjs`), "utf8"));
      const iSitz = q.search(/\barbeitssitzungLesen\(/);
      const iTor = q.search(/\bsitzungsRaumTor\(/);
      expect(iSitz, "Sitzung").toBeGreaterThan(-1);
      expect(iTor, "Tor").toBeGreaterThan(iSitz);
      const lesen = LESEN.exec(q.slice(iSitz));
      expect(lesen, "danach kommt ein Lesen oder Schreiben").not.toBeNull();
      expect(iTor - iSitz, "Tor vor dem ersten Lesen").toBeLessThan(/** @type {RegExpExecArray} */ (lesen).index);
    });
  }
  it("lage: nur Betreiber, kein Raum (sonst 403), deshalb ohne Tor", async () => {
    const q = ohneKommentare(await readFile(path.join(process.cwd(), "server/funktionen/lage.mjs"), "utf8"));
    expect(q).toMatch(/s\.rolle !== "betreiber"\) return antwort\(\{ fehler: "Nur für den Betreiber\." \}, 403\)/);
    expect(q).not.toMatch(/sitzungsRaumTor/);
  });
});
