/* ==========================================================================
   P0-B — Verhaltenstests: Dienstmodellbibliothek, Simulator, Bewertung,
   API-Endpunkte & TEST B (5×14 + 5 Reserve = 75 MA, 41 h/Woche).

   ACHTUNG (W05 Step 1): Erst ab GO_TEST ausführen!
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
import { Modellvergleich, modellAusServerEintrag } from "../src/ansichten/automatisierung/Modellvergleich.jsx";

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

  it("modellAufBetriebAbbilden ordnet Vorlagen sauber zu und trennt Bibliotheks-Fallback von echten Betriebsdienstarten", () => {
    const m = testBMandant();
    const res = modellAufBetriebAbbilden(modellById("fuenf-schicht"), m.dienstarten);
    expect(res.vollstaendig).toBe(true);
    expect(res.aufBetriebAbbildbar).toBe(true);
    expect(res.betriebsFehlend).toEqual([]);
    expect(res.mapping.F9).toBe("F9");

    const unabbildbar = modellAufBetriebAbbilden(modellById("geteilter-dienst-flex"), m.dienstarten);
    expect(unabbildbar.aufBetriebAbbildbar).toBe(false);
    expect(unabbildbar.betriebsFehlend.length).toBeGreaterThan(0);
  });

  it("Modellvergleich ersetzt deaktivierten Button bei nicht-abbildbaren Modellen durch Sprung zu Dienstarten (mit org.edit) und erhält abbildbare Modelle", () => {
    const m = testBMandant();
    const sAbb = simuliereDienstmodell(m, modellById("fuenf-schicht"), { stichtag: "2026-12-21", horizont: "monat" });
    const sUnabb = simuliereDienstmodell(m, modellById("geteilter-dienst-flex"), { stichtag: "2026-12-21", horizont: "monat" });
    const rangfolge = vergleicheKandidaten([sUnabb, sAbb]);
    const eUnabb = rangfolge.find((x) => x.modellId === "geteilter-dienst-flex");
    const eAbb = rangfolge.find((x) => x.modellId === "fuenf-schicht");

    expect(modellAusServerEintrag(eUnabb, m).abbildbar).toBe(false);
    expect(modellAusServerEintrag(eUnabb, m).betriebsFehlend.length).toBeGreaterThan(0);
    expect(modellAusServerEintrag(eAbb, m).abbildbar).toBe(true);
    expect(modellAusServerEintrag(eAbb, m).betriebsFehlend).toEqual([]);

    const sitz = {
      mandant: m,
      rolle: "leitung",
      zugangRolle: "leitung",
      person: { id: "p-leit", rolle: "leitung" },
    };
    const setView = vi.fn();
    const html = renderToStaticMarkup(h(Modellvergleich, {
      sitz,
      akt: { entwurfKontext: () => ({ setView }) },
      initialRangfolge: [eUnabb, eAbb],
    }));
    expect(html).toContain("Übernahme derzeit nicht direkt möglich");
    const knoepfe = [...html.matchAll(/<button\b([^>]*)>Auswirkung prüfen<\/button>/g)].map((x) => x[1]);
    expect(knoepfe).toHaveLength(1);
    expect(knoepfe[0]).not.toMatch(/\bdisabled=/);
    const sprungKnoepfe = [...html.matchAll(/<button\b([^>]*)>Dienstarten öffnen<\/button>/g)].map((x) => x[1]);
    expect(sprungKnoepfe).toHaveLength(1);
    expect(sprungKnoepfe[0]).not.toMatch(/\bdisabled=/);

    const htmlOhneNav = renderToStaticMarkup(h(Modellvergleich, { sitz, initialRangfolge: [eUnabb, eAbb] }));
    expect(htmlOhneNav).not.toContain("Dienstarten öffnen");
    expect([...htmlOhneNav.matchAll(/<button\b([^>]*)>Auswirkung prüfen<\/button>/g)]).toHaveLength(1);

    const sitzOhneOrgEdit = {
      mandant: { ...m, matrix: { ...(m.matrix || {}), leitung: ["pattern.edit"] } },
      rolle: "leitung",
      zugangRolle: "leitung",
      person: { id: "p-leit", rolle: "leitung" },
    };
    const htmlOhneOrgEdit = renderToStaticMarkup(h(Modellvergleich, {
      sitz: sitzOhneOrgEdit,
      akt: { entwurfKontext: () => ({ setView }) },
      initialRangfolge: [eUnabb, eAbb],
    }));
    expect(htmlOhneOrgEdit).not.toContain("Dienstarten öffnen");
    expect(htmlOhneOrgEdit).toContain("Änderung durch die Organisationsleitung.");
    expect([...htmlOhneOrgEdit.matchAll(/<button\b([^>]*)>Auswirkung prüfen<\/button>/g)]).toHaveLength(1);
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

    // 4. Übernahme mit bestätigter Checkliste und aktueller Vorschau-ID
    const uRes = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
      modellId: "fuenf-schicht",
      abDatum: "2026-12-21",
      horizont: "monat",
      checklisteBestaetigt: true,
      vorschauHash: pJson.vorschau.vorschauHash,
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

  it("ungemockter Integrationstest: echte Sitzung, echtes bestandLesen/bestandSchreiben, Rollenschutz & Mandantengrenze", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0b-int-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben, bestandLesen } = await import("../server/lib/bestand.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const mEigen = testBMandant();
      mEigen.personen.push({
        id: "l-001", vorname: "Leitung", nachname: "Test", einheit: "g-1", rolle: "leitung",
        wochenstunden: 40, imSchichtdienst: false, springer: false, quals: [], eintritt: "2024-01-01",
      });
      const mFremd = { ...testBMandant(), id: "m-fremd", name: "Fremder Betrieb" };
      await bestandSchreiben(store, "p0b-int-raum", { version: 9, mandanten: [mEigen, mFremd] }, { durch: "Pruefung" });

      const leitungS = await sitzungAnlegen({
        bestand: "p0b-int-raum", name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: "m-test-b", faktor: true,
      }, 3600 * 1000);
      const maS = await sitzungAnlegen({
        bestand: "p0b-int-raum", name: "Mitarbeiter", rolle: "mitarbeiter", person: "p-002", betrieb: 0, mandantId: "m-test-b",
      }, 3600 * 1000);

      const req = (pfad, token, body) => new Request(`http://localhost:3000${pfad}`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      const vOk = await dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", leitungS.token, {
        kandidatIds: ["bestand", "fuenf-schicht"],
        horizont: "monat",
        seed: 20261220,
      }), { store, heute: "2026-12-20" });
      expect(vOk.status).toBe(200);
      const vJson = await vOk.json();
      expect(Array.isArray(vJson.rangfolge)).toBe(true);
      expect(vJson.rangfolge).toHaveLength(2);

      const vMa = await dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", maS.token, {}), { store, heute: "2026-12-20" });
      expect(vMa.status).toBe(403);

      const vFremd = await dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", leitungS.token, {
        mandantId: "m-fremd",
      }), { store, heute: "2026-12-20" });
      expect(vFremd.status).toBe(403);

      const pOk = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", leitungS.token, {
        modellId: "fuenf-schicht",
        abDatum: "2026-12-21",
        horizont: "monat",
      }), { store, heute: "2026-12-20" });
      expect(pOk.status).toBe(200);
      const pJson = await pOk.json();

      const uOk = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen", leitungS.token, {
        modellId: "fuenf-schicht",
        abDatum: "2026-12-21",
        horizont: "monat",
        checklisteBestaetigt: true,
        vorschauHash: pJson.vorschau.vorschauHash,
      }), { store, heute: "2026-12-20" });
      expect(uOk.status).toBe(200);
      const uJson = await uOk.json();
      const nach = await bestandLesen(store, "p0b-int-raum");
      const mNach = nach.bestand.mandanten.find((x) => x.id === "m-test-b");
      expect(mNach.schichtmodelle.some((x) => x.id === uJson.uebernommen.id)).toBe(true);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });

  it("FB5-11: hochgestufte Sitzung ohne 2FA unter Pflicht -> 401 + zweifaktor neu-anmelden + Sitzung beendet", async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0b-2fa-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    const altPflicht = process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben, bestandLesen } = await import("../server/lib/bestand.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const mEigen = testBMandant();
      mEigen.personen.push({
        id: "l-001", vorname: "Leitung", nachname: "Test", einheit: "g-1", rolle: "leitung",
        wochenstunden: 40, imSchichtdienst: false, springer: false, quals: [], eintritt: "2024-01-01",
      });
      await bestandSchreiben(store, "p0b-2fa-raum", { version: 9, mandanten: [mEigen] }, { durch: "Pruefung" });

      const req = (pfad, token, body) => new Request(`http://localhost:3000${pfad}`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const eskaliert = () => sitzungAnlegen({
        bestand: "p0b-2fa-raum", name: "MA->Leitung", rolle: "mitarbeiter", person: "l-001", betrieb: 0, mandantId: "m-test-b",
      }, 3600 * 1000);
      const mitFaktor = await sitzungAnlegen({
        bestand: "p0b-2fa-raum", name: "Leitung 2FA", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: "m-test-b", zweifaktor: true,
      }, 3600 * 1000);

      // Kontrolle ohne Pflicht: wirksame Rolle „leitung“ greift
      const sKontrolle = await eskaliert();
      const kRes = await dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", sKontrolle.token, {
        kandidatIds: ["bestand"], horizont: "monat",
      }), { store, heute: "2026-12-20" });
      expect(kRes.status).toBe(200);

      // Mit Pflicht: alle 3 Wege weisen hochgestufte Sitzung ohne 2FA ab und beenden sie
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
      const ok2fa = await dienstmodellBehandeln(req("/api/dienstmodell/vergleichen", mitFaktor.token, {
        kandidatIds: ["bestand"], horizont: "monat",
      }), { store, heute: "2026-12-20" });
      expect(ok2fa.status).toBe(200);

      for (const pfad of [
        "/api/dienstmodell/vergleichen",
        "/api/dienstmodell/uebernehmen-vorschau",
        "/api/dienstmodell/uebernehmen",
      ]) {
        const sOhne = await eskaliert();
        const r = await dienstmodellBehandeln(req(pfad, sOhne.token, {
          modellId: "fuenf-schicht", abDatum: "2026-12-21", horizont: "monat", checklisteBestaetigt: true,
        }), { store, heute: "2026-12-20" });
        expect(r.status, pfad).toBe(401);
        expect((await r.json()).zweifaktor, pfad).toBe("neu-anmelden");
        delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
        const danach = await dienstmodellBehandeln(req(pfad, sOhne.token, {}), { store, heute: "2026-12-20" });
        expect(danach.status, `${pfad} danach`).toBe(401);
        process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
      }

      const nach = await bestandLesen(store, "p0b-2fa-raum");
      expect(nach.bestand.mandanten[0].schichtmodelle).toEqual([]);

      // Prüfung auch innerhalb der Raumsperre (rolleG nach erneutem Lesen)
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      let leseNr = 0;
      let geschrieben = false;
      const rG = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
        modellId: "fuenf-schicht", abDatum: "2026-12-21", horizont: "monat",
      }), {
        heute: "2026-12-20",
        store: {},
        sitzungLesenFn: async () => ({ rolle: "leitung", mandantId: "m-test-b", raum: "r-2fa", name: "Leitung" }),
        bestandLesenFn: async () => {
          leseNr += 1;
          if (leseNr === 2) process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
          return { version: 1, stand: 1, mandanten: [mEigen] };
        },
        bestandSchreibenFn: async () => { geschrieben = true; },
      });
      expect(leseNr).toBe(2);
      expect(rG.status).toBe(401);
      expect((await rG.json()).zweifaktor).toBe("neu-anmelden");
      expect(geschrieben).toBe(false);
    } finally {
      if (altPflicht === undefined) delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT; else process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = altPflicht;
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
