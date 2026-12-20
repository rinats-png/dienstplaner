/* ==========================================================================
   P0-B — Verhaltenstests: Dienstmodellbibliothek, Simulator, Bewertung,
   API-Endpunkte & TEST B (5×14 + 5 Reserve = 75 MA, 41 h/Woche).

   ACHTUNG (W05 Step 1): Erst ab GO_TEST ausführen!
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  DIENSTMODELL_BIBLIOTHEK,
  bestandAlsModell,
  modellById,
  modellAufBetriebAbbilden,
} from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import {
  AUSFALL_STUFEN,
  mulberry32,
  simuliereDienstmodell,
} from "../server/lib/engine/dienstmodell-simulator.mjs";
import {
  STANDARD_GEWICHTE,
  bewerteKandidat,
  vergleicheKandidaten,
} from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { dienstmodellBehandeln } from "../server/funktionen/dienstmodell.mjs";

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

function testBMandant(extra = {}) {
  const personen = [];
  for (let i = 1; i <= 70; i++) {
    personen.push({
      id: `p-${String(i).padStart(3, "0")}`,
      vorname: `MA${i}`,
      nachname: `Test${i}`,
      einheit: `g-${((i - 1) % 5) + 1}`,
      rolle: "mitarbeiter",
      wochenstunden: 41,
      imSchichtdienst: true,
      springer: false,
      quals: i % 3 === 0 ? ["fk"] : [],
      eintritt: "2024-01-01",
    });
  }
  for (let r = 1; r <= 5; r++) {
    personen.push({
      id: `res-${r}`,
      vorname: `Reserve${r}`,
      nachname: "Pool",
      einheit: "pool",
      rolle: "mitarbeiter",
      wochenstunden: 41,
      imSchichtdienst: true,
      springer: true,
      quals: ["fk"],
      eintritt: "2024-01-01",
    });
  }
  return {
    id: "m-test-b",
    name: "Test B Betrieb (5×14 + 5 Reserve)",
    branche: "sicherheit",
    bundesland: "NW",
    einstellungen: { sollWochenstunden: 41, ruhezeit: 11, maxFolge: 5 },
    einheiten: [
      { id: "g-1", name: "Gruppe A" },
      { id: "g-2", name: "Gruppe B" },
      { id: "g-3", name: "Gruppe C" },
      { id: "g-4", name: "Gruppe D" },
      { id: "g-5", name: "Gruppe E" },
      { id: "pool", name: "Springerpool", pool: true },
    ],
    dienstarten: [
      { id: "F9", name: "Frühdienst", kurz: "F", start: "06:00", ende: "15:45", mindest: 10, mindestQual: { fk: 2 } },
      { id: "S9", name: "Spätdienst", kurz: "S", start: "13:45", ende: "23:30", mindest: 10, mindestQual: { fk: 2 } },
      { id: "N9", name: "Nachtdienst", kurz: "N", start: "21:30", ende: "07:15", mindest: 8, mindestQual: { fk: 2 } },
      { id: "T12", name: "Tagdienst", kurz: "T", start: "06:00", ende: "18:00", mindest: 12, mindestQual: { fk: 2 } },
      { id: "N12", name: "Nachtdienst 12h", kurz: "N", start: "18:00", ende: "06:00", mindest: 10, mindestQual: { fk: 2 } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", nachweisPflicht: true }],
    zyklus: { wochen: 2, tage: ["T12", "T12", "-", "-", "N12", "N12", "-", "-", "T12", "T12", "-", "-", "-", "-"] },
    personen,
    abweichungen: { "p-001|2027-01-05": "F9" },
    abwesenheiten: [{ id: "abw-1", personId: "p-002", von: "2027-01-04", bis: "2027-01-08", art: "urlaub" }],
    schichtmodelle: [],
    ...extra,
  };
}

describe("P0-B Dienstmodellbibliothek (SSOT)", () => {
  it("umfasst genau 15 kuratierte Modelle inkl. rechtlicher Voraussetzungen + bestand", () => {
    expect(DIENSTMODELL_BIBLIOTHEK).toHaveLength(15);
    for (const mod of DIENSTMODELL_BIBLIOTHEK) {
      expect(mod.rechtlicheVoraussetzungen).toBeTruthy();
      expect(mod.rechtlicheVoraussetzungen.betriebsratHinweis).toBe(true);
      expect(mod.rechtlicheVoraussetzungen.rechtsquellen.length).toBeGreaterThanOrEqual(2);
      expect(mod.rechtlicheVoraussetzungen.pruefungVorUebernahme.length).toBeGreaterThanOrEqual(1);
    }
    expect(bestandAlsModell(testBMandant()).id).toBe("bestand");
    expect(modellById("fuenf-schicht").gruppen).toBe(5);
    expect(modellById("geteilter-dienst-flex").geteilterDienst).toBe(true);
    expect(modellById("bereitschaft-rufbereitschaft").rufbereitschaft).toBe(true);
  });

  it("modellAufBetriebAbbilden ordnet Vorlagen sauber zu", () => {
    const res = modellAufBetriebAbbilden(modellById("fuenf-schicht"), testBMandant().dienstarten);
    expect(res.vollstaendig).toBe(true);
    expect(res.mapping.F9).toBe("F9");
  });
});

describe("P0-B Simulator & Bewertung (Seed, Kostenlücke, Rechtsblocker)", () => {
  it("mulberry32 und Vollyklus-Simulation sind 100 % deterministisch (SHA-256)", () => {
    const r1 = mulberry32(42), r2 = mulberry32(42);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
    const m = testBMandant();
    const s1 = simuliereDienstmodell(m, modellById("fuenf-schicht"), { stichtag: "2026-12-21", horizont: "monat", seed: 20261220 });
    const s2 = simuliereDienstmodell(m, modellById("fuenf-schicht"), { stichtag: "2026-12-21", horizont: "monat", seed: 20261220 });
    expect(sha(s1)).toBe(sha(s2));
    expect(AUSFALL_STUFEN).toEqual([0, 0.05, 0.1, 0.2, 0.3]);
    expect(s1.zuordnung.regulaerAnzahl).toBe(70);
    expect(s1.zuordnung.reserveAnzahl).toBe(5);
  });

  it("fehlende Kostendaten -> nicht_bewertbar + Gewichts-Renormierung auf 100 %", () => {
    const m = testBMandant();
    const sim = simuliereDienstmodell(m, modellById("fuenf-schicht"), { stichtag: "2026-12-21", horizont: "monat" });
    const bew = bewerteKandidat(sim, STANDARD_GEWICHTE);
    expect(bew.kategorien.kostenindikation.status).toBe("nicht_bewertbar");
    expect(bew.kategorien.kostenindikation.gewichtWirksam).toBe(0);
    const summe = Object.values(bew.kategorien).reduce((a, k) => a + k.gewichtWirksam, 0);
    expect(Math.round(summe)).toBe(100);
    expect(bew.erklaerSaetze.some((t) => t.includes("Kostenindikation nicht bewertbar"))).toBe(true);
  });
});

describe("P0-B TEST B & API-Endpunkte (5×14 + 5 Reserve = 75 MA, 41 h/Woche)", () => {
  const mkReq = (path, body) => new Request(`https://app.example.invalid${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://app.example.invalid" },
    body: JSON.stringify(body),
  });

  it("vergleichen -> uebernehmen-vorschau -> uebernehmen -> nicht rückwirkend + Audit + Rückweg", async () => {
    let gespeichert = { version: 1, stand: 1, mandanten: [testBMandant()] };
    const audits = [];
    const deps = {
      heute: "2026-12-20",
      store: {},
      sitzungLesenFn: async () => ({ rolle: "leitung", mandantId: "m-test-b", raum: "r1", name: "Leitung Test" }),
      bestandLesenFn: async () => gespeichert,
      bestandSchreibenFn: async (_st, _r, neu) => { gespeichert = neu; },
      protokollFn: async (...args) => { audits.push(args); },
    };

    // 1. Vergleichen
    const vRes = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", {
      kandidatIds: ["bestand", "fuenf-schicht", "panama"],
      horizont: "monat",
      seed: 20261220,
    }), deps);
    expect(vRes.status).toBe(200);
    const vJson = await vRes.json();
    expect(vJson.rangfolge).toHaveLength(3);
    expect(vergleicheKandidaten(vJson.rangfolge.map((x) => x.simulation)).length).toBe(3);

    // 2. Rückwirkend abgelehnt
    const rueckRes = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "fuenf-schicht",
      abDatum: "2026-12-20",
    }), deps);
    expect(rueckRes.status).toBe(422);

    // 3. Vorschau ab morgen
    const pRes = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "fuenf-schicht",
      abDatum: "2026-12-21",
      horizont: "monat",
    }), deps);
    expect(pRes.status).toBe(200);
    const pJson = await pRes.json();
    expect(pJson.vorschau.betroffenePersonen).toBe(70);
    expect(pJson.vorschau.reservePoolUnveraendert).toBe(5);
    expect(pJson.vorschau.bestehendeAbweichungenImZeitraum).toBe(1);
    expect(pJson.vorschau.bestehendeAbwesenheitenImZeitraum).toBe(1);

    // 4. Übernahme mit bestätigter Checkliste
    const uRes = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
      modellId: "fuenf-schicht",
      abDatum: "2026-12-21",
      horizont: "monat",
      checklisteBestaetigt: true,
    }), deps);
    expect(uRes.status).toBe(200);
    const uJson = await uRes.json();
    expect(uJson.uebernommen.gueltigAb).toBe("2026-12-21");
    expect(uJson.rueckweg.modellId).toBe(uJson.uebernommen.id);
    expect(gespeichert.mandanten[0].abweichungen["p-001|2027-01-05"]).toBe("F9");
    expect(gespeichert.mandanten[0].abwesenheiten).toHaveLength(1);
    expect(audits.length).toBe(1);
  });

  it("ohne Sitzung -> 401; Mitarbeiter -> 403", async () => {
    const r401 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", {}), {
      store: {},
      sitzungLesenFn: async () => null,
    });
    expect(r401.status).toBe(401);
    const r403 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", {}), {
      store: {},
      sitzungLesenFn: async () => ({ rolle: "mitarbeiter", mandantId: "m-test-b" }),
      bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [testBMandant()] }),
    });
    expect(r403.status).toBe(403);
  });
});
