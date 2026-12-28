// W-B09 (AUD-01): Fail-closed b.fehler -> 503, schutz.mjs failClosed auf verifizieren/passwort-setzen,
// lage.mjs ohne toten demo-Zweig, mailbestaetigung.jsx catch im 800ms-Timer, GeoZahl sofortiger Commit ohne Blur.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const mockState = vi.hoisted(() => ({
  bremseErg: { frei: false, wartet: 60, grund: "gesperrt", fehler: "EIO" },
  bremseAufrufe: [],
  protokollAufrufe: [],
  zurueckAufrufe: [],
}));

vi.mock("../server/lib/schutz.mjs", async (orig) => {
  const real = await orig();
  return {
    ...real,
    bremse: vi.fn(async (art, k) => {
      mockState.bremseAufrufe.push([art, k]);
      return mockState.bremseErg;
    }),
    eigeneVermerkeZuruecknehmen: vi.fn(async (b) => {
      mockState.zurueckAufrufe.push(b);
    }),
    protokoll: vi.fn(async (...args) => {
      mockState.protokollAufrufe.push(args);
    }),
  };
});

vi.mock("../server/lib/registrierung-schalter.mjs", async (orig) => {
  const real = await orig();
  return {
    ...real,
    oeffentlicheRegistrierungAn: () => true,
    oeffentlicheRegistrierungOffen: () => true,
  };
});

vi.mock("../server/lib/arbeitssitzung.mjs", async (orig) => {
  const real = await orig();
  return {
    ...real,
    arbeitssitzungLesen: vi.fn(async () => ({
      sitzung: {
        rolle: "mitarbeiter",
        bestand: "b-test",
        mandantId: "m-1",
        person: "p-1",
        demo: false,
      },
    })),
  };
});

vi.mock("../server/lib/loeschbuch.mjs", async (orig) => {
  const real = await orig();
  return {
    ...real,
    raumTor: vi.fn(async () => null),
  };
});

vi.mock("../server/lib/bestand.mjs", async (orig) => {
  const real = await orig();
  return {
    ...real,
    bestandLesen: vi.fn(async () => ({
      bestand: {
        mandanten: [{ id: "m-1", personen: [{ id: "p-1", rolle: "mitarbeiter", email: "a@example.org" }] }],
      },
    })),
  };
});

import * as schutz from "../server/lib/schutz.mjs";
import anmeldung from "../server/funktionen/anmeldung.mjs";
import registrierung from "../server/funktionen/registrierung.mjs";
import zustellung from "../server/funktionen/zustellung.mjs";
import daten from "../server/funktionen/daten.mjs";
import { arbeitssitzungLesen } from "../server/lib/arbeitssitzung.mjs";
import lage from "../server/funktionen/lage.mjs";

const WIRT = "127.0.0.1:3000";
const postJson = (pfad, body = {}) => new Request(`http://${WIRT}${pfad}`, {
  method: "POST",
  headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json" },
  body: JSON.stringify(body),
});
const getReq = (pfad) => new Request(`http://${WIRT}${pfad}`, {
  method: "GET",
  headers: { host: WIRT },
});

describe("W-B09 AUD-01: fail-closed Bremse & Handlers", () => {
  const origEnv = {
    CENTRIC_DEMO: process.env.CENTRIC_DEMO,
    CENTRIC_MAILBESTAETIGUNG: process.env.CENTRIC_MAILBESTAETIGUNG,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  };

  beforeEach(() => {
    mockState.bremseAufrufe.length = 0;
    mockState.protokollAufrufe.length = 0;
    mockState.zurueckAufrufe.length = 0;
    mockState.bremseErg = { frei: false, wartet: 60, grund: "gesperrt", fehler: "EIO" };
    process.env.CENTRIC_DEMO = "true";
    process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
    process.env.CENTRIC_PFEFFER = "platzhalter-synthetisch-pepper-unit";
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("schutz.mjs setzt failClosed: true auf verifizieren und passwort-setzen", () => {
    expect(schutz.GRENZEN.verifizieren.failClosed).toBe(true);
    expect(schutz.GRENZEN["passwort-setzen"].failClosed).toBe(true);
  });

  for (const variante of [
    { label: "frei:false + fehler", erg: { frei: false, wartet: 60, grund: "gesperrt", fehler: "EIO" } },
    { label: "frei:true + fehler (degradiert)", erg: { frei: true, uebrig: 2, fehler: "transient" } },
  ]) {
    it(`anmeldung.mjs liefert 503 bei b.fehler (${variante.label}) fuer konto-sitzung und betrieb-waehlen`, async () => {
      mockState.bremseErg = variante.erg;
      for (const req of [
        getReq("/api/account/sitzung"),
        getReq("/api/account/mitgliedschaften"),
        postJson("/api/account/betrieb", { raum: "r1" }),
      ]) {
        const res = await anmeldung(req);
        expect(res.status, req.url).toBe(503);
      }
      expect(mockState.bremseAufrufe.map((x) => x[0])).toEqual(["konto-sitzung", "konto-sitzung", "betrieb-waehlen"]);
    });

    it(`registrierung.mjs liefert 503 bei b.fehler (${variante.label}) fuer verifizieren und passwort-setzen`, async () => {
      mockState.bremseErg = variante.erg;
      for (const req of [
        postJson("/api/registrierung/verifizieren", { token: "tok" }),
        postJson("/api/registrierung/passwort", { fortsetzung: "f", passwort: "x" }),
      ]) {
        const res = await registrierung(req);
        expect(res.status, req.url).toBe(503);
      }
      expect(mockState.bremseAufrufe.map((x) => x[0])).toEqual(["verifizieren", "passwort-setzen"]);
    });

    it(`zustellung.mjs liefert 503 bei bz.fehler (${variante.label}) fuer mailbestaetigung und mailbestaetigen`, async () => {
      mockState.bremseErg = variante.erg;
      for (const req of [
        postJson("/zustellung/mailbestaetigung/anfordern", {}),
        postJson("/zustellung/mailbestaetigung/bestaetigen", { code: "1234" }),
      ]) {
        const res = await zustellung(req);
        expect(res.status, req.url).toBe(503);
      }
      expect(mockState.bremseAufrufe.map((x) => x[0])).toEqual(["mailbestaetigung", "mailbestaetigen"]);
    });

    it(`daten.mjs liefert 503 bei b.fehler (${variante.label}) fuer demos und demo`, async () => {
      mockState.bremseErg = variante.erg;
      for (const req of [
        getReq("/api/demos"),
        postJson("/api/demo", { id: "demo-1" }),
      ]) {
        const res = await daten(req);
        expect(res.status, req.url).toBe(503);
      }
      expect(mockState.bremseAufrufe.map((x) => x[0])).toEqual(["demos", "demo"]);
    });
  }

  it("lage.mjs weist Demo-POST weiterhin mit 403 ab und hat keinen toten doppelten demo-Zweig", async () => {
    vi.mocked(arbeitssitzungLesen).mockResolvedValueOnce({
      sitzung: { rolle: "betreiber", zweifaktor: true, demo: true },
    });
    const res = await lage(postJson("/api/lage", { aktion: "test" }));
    expect(res.status).toBe(403);
    const quelle = readFileSync(resolve(import.meta.dirname, "../server/funktionen/lage.mjs"), "utf8");
    expect(quelle).not.toMatch(/if \(req\.method === "POST"\) \{\s*if \(s\.demo === true\)/);
  });

  it("mailbestaetigung.jsx faengt Ablehnungen von SP.mailBestaetigungStand ab", () => {
    const quelle = readFileSync(resolve(import.meta.dirname, "../src/ansichten/mailbestaetigung.jsx"), "utf8");
    expect(quelle).toMatch(/mailBestaetigungStand\(\)[\s\S]*?\.catch\(/);
    expect(quelle).not.toMatch(/[✓✕]/);
  });

  it("einsatzorte.jsx committet gueltige GeoZahl-Werte schon bei onChange ohne Blur und schuetzt vor Dezimal-Reset", () => {
    const quelle = readFileSync(resolve(import.meta.dirname, "../src/ansichten/einsatzorte.jsx"), "utf8");
    expect(quelle).toMatch(/useRef/);
    expect(quelle).toMatch(/onChange=\{\(e\) => \{[\s\S]*?commit\(next\)/);
    expect(quelle).toMatch(/Number\.isFinite\(z\)/);
    expect(quelle).not.toMatch(/[✓✕]/);
  });
});
