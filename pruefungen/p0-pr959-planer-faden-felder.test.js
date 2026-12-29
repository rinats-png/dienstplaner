/* ==========================================================================
   PR #959 Regressionstest — Parität zwischen MODUL_ZUSATZFELDER und FADEN_FELDER
   Vor dem Fix lieferten POST /api/planer-vorschlag (19.02) und POST /api/planer-verbessern (20.01)
   für jeden Klinik-/Pflege-/Bereitschaftsbetrieb HTTP 500 `pruefung-fehlgeschlagen`, weil
   modulPlananteil() (server/lib/planer-modulfelder.mjs) Felder hasht, die in FADEN_FELDER
   (server/lib/planer-auftrag.mjs) fehlten (r.basis !== e.basis in auftragStarten Zeile 375).
   Nur synthetische Daten; räumt Worker-Pool und Temp-Ablage sauber ab.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { demoKlinikBestand } from "../server/lib/demo-klinik.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { MODUL_PLANFELDER, MODUL_ZUSATZFELDER } from "../server/lib/planer-modulfelder.mjs";
import { FADEN_FELDER, projektionFuerFaden, auftragAbrufen, planerAuftraegeSchliessen } from "../server/lib/planer-auftrag.mjs";
import { vorschlagErzeugen } from "../server/lib/planer-aktion.mjs";
import { verbessernVorschlag } from "../server/lib/planer-verbessern-aktion.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { getStore } from "../server/lib/ablage.mjs";

const HEUTE = "2026-12-29";
const YM = "2027-01";
const RAUM = "r-pr959-klinik";
const SITZ = { bestand: RAUM, betrieb: 0, mandantId: "m-demo-klinik", rolle: "planer", person: "pk-pl-01", demo: false };
const JETZT = new Date(`${HEUTE}T10:00:00.000Z`);

let tmpDir = null;
const alteAblageEnv = {
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
};

afterAll(async () => {
  await planerAuftraegeSchliessen();
  if (alteAblageEnv.CENTRIC_ABLAGE === undefined) delete process.env.CENTRIC_ABLAGE;
  else process.env.CENTRIC_ABLAGE = alteAblageEnv.CENTRIC_ABLAGE;
  if (alteAblageEnv.CENTRIC_DATEN === undefined) delete process.env.CENTRIC_DATEN;
  else process.env.CENTRIC_DATEN = alteAblageEnv.CENTRIC_DATEN;
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

async function wartenFertig(store, auftragId) {
  for (let i = 0; i < 60; i += 1) {
    const r = await auftragAbrufen(auftragId, SITZ, store);
    if (r.status !== 200 || (r.daten?.zustand && r.daten.zustand !== "wartet" && r.daten.zustand !== "laeuft")) {
      return r;
    }
    await new Promise((res) => setTimeout(res, 150));
  }
  throw new Error(`Timeout beim Warten auf Auftrag ${auftragId}`);
}

describe("PR #959 — MODUL_ZUSATZFELDER ⊆ FADEN_FELDER und echte Planer-Aufträge", () => {
  it("Basis-Hash bleibt für alle Felder aus MODUL_PLANFELDER und MODUL_ZUSATZFELDER zwischen vollem Betrieb und Faden-Projektion gleich", () => {
    for (const f of [...MODUL_PLANFELDER, ...MODUL_ZUSATZFELDER]) {
      expect(FADEN_FELDER, `fehlendes Feld in FADEN_FELDER: ${f}`).toContain(f);
    }

    const b = demoKlinikBestand({ stichtag: HEUTE });
    const m = structuredClone(b.mandanten[0]);
    m.touren = [{ id: "t1", name: "Tour Nord" }];
    m.tourenPlan = { [`pk-pf-01|${YM}-05`]: "t1" };
    m.lagerbereiche = [{ id: "l1", name: "Rampe A" }];
    m.wellenPlan = { [`pk-pf-02|${YM}-05`]: { bereich: "l1", welle: "w1" } };
    m.reviere = [{ id: "rev1", name: "Tor 1" }];
    m.revierPlan = { [`pk-pf-03|${YM}-05`]: [{ revier: "rev1", von: "06:00", bis: "14:00" }] };
    m.wechselgruppen = [{ id: "wg1", name: "Gruppe A" }];
    m.wechselPlan = { [`pk-pa-01|${YM}-05`]: { gruppe: "wg1", phase: 0 } };

    const basisVoll = vorschlagBasis(m, YM);
    const basisProj = vorschlagBasis(projektionFuerFaden(m), YM);
    expect(basisProj).toBe(basisVoll);
  });

  it("Klinik-Mandant mit pflegeNiveaus/bereitschaftStufen/bereitschaft/funktionsPlan: 19.02 und 20.01 liefern 202 → fertig", { timeout: 60_000 }, async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "centric-pr959-"));
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_DATEN = tmpDir;
    const store = getStore({ name: "centric", consistency: "strong" });

    const b = demoKlinikBestand({ stichtag: HEUTE });
    const m = structuredClone(b.mandanten[0]);
    const stempel = { am: `${HEUTE}T06:00:00.000Z`, vonRolle: "leitung", vonPerson: "pk-lt-01" };
    m.einstellungen = {
      ...(m.einstellungen || {}),
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "knopfdruck", ...stempel },
        funktionen: {},
        protokoll: [],
      },
    };
    expect(m.pflegeNiveaus.length).toBeGreaterThan(0);
    expect(m.bereitschaftStufen.length).toBeGreaterThan(0);
    expect(Object.keys(m.bereitschaft).length).toBeGreaterThan(0);
    expect(Object.keys(m.funktionsPlan).length).toBeGreaterThan(0);

    await bestandSchreiben(store, RAUM, { ...b, mandanten: [m] }, { durch: "pr959-test" });

    // 19.02: Planvorschlag
    const vStart = await vorschlagErzeugen({ store, sitzung: SITZ, rumpf: { ym: YM }, jetzt: JETZT });
    expect(vStart.status).toBe(202);
    expect(vStart.daten?.auftragId).toBeTruthy();
    const vEnde = await wartenFertig(store, vStart.daten.auftragId);
    expect(vEnde.daten?.zustand).toBe("fertig");
    expect(vEnde.daten?.ergebnis?.code || null).not.toBe("pruefung-fehlgeschlagen");

    // 20.01: Verbessern
    const vbStart = await verbessernVorschlag({ store, sitzung: SITZ, rumpf: { ym: YM }, jetzt: JETZT });
    expect(vbStart.status).toBe(202);
    expect(vbStart.daten?.auftragId).toBeTruthy();
    const vbEnde = await wartenFertig(store, vbStart.daten.auftragId);
    expect(vbEnde.daten?.zustand).toBe("fertig");
    expect(vbEnde.daten?.ergebnis?.code || null).not.toBe("pruefung-fehlgeschlagen");
  });
});
