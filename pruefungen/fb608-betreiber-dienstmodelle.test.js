/* ==========================================================================
   FB6-08 — Verhaltenstests: Betreiberkonsole für P0-B Dienstmodelle
   Prüft Navigation/Einbindung, Rollen- & 2FA-Schutz, Mandantenbindung des
   vorschauHash, fehlende PII, Abbildbarkeits-Schutz (kompatibel mit 2fb3392b7)
   sowie SSR-/Barrierefreiheits-/Design-Token-Vertrag.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NAV_BETREIBER } from "../src/app/navigation.js";
import { BetreiberDienstmodelle, abbildungBewerten } from "../src/ansichten/betreiberdienstmodelle.jsx";
import { dienstmodellBehandeln } from "../server/funktionen/dienstmodell.mjs";
import { modellById } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";
import { vergleicheKandidaten } from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { pruefeModelle } from "../server/lib/schichtzuordnung.mjs";

const h = React.createElement;
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function testMandant(id, name, extra = {}) {
  const personen = Array.from({ length: 10 }, (_, idx) => ({
    id: `${id}-p-${idx + 1}`,
    vorname: `GeheimVorname${idx + 1}`,
    nachname: `GeheimNachname${idx + 1}`,
    email: `geheim${idx + 1}@example.invalid`,
    einheit: `g-${(idx % 2) + 1}`,
    rolle: "mitarbeiter",
    wochenstunden: 40,
    imSchichtdienst: true,
    springer: false,
    quals: ["fk"],
    eintritt: "2024-01-01",
  }));
  return {
    id,
    name,
    branche: "sicherheit",
    bundesland: "NW",
    einstellungen: { sollWochenstunden: 40, ruhezeit: 11, maxFolge: 5 },
    einheiten: [
      { id: "g-1", name: "Einheit 1" },
      { id: "g-2", name: "Einheit 2" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: 2, mindestQual: { fk: 1 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: 2, mindestQual: { fk: 1 } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: 2, mindestQual: { fk: 1 } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", nachweisPflicht: true }],
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    personen,
    abweichungen: {},
    abwesenheiten: [],
    schichtmodelle: [],
    ...extra,
  };
}

const mkReq = (pfad, body) => new Request(`https://app.example.invalid${pfad}`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: "https://app.example.invalid" },
  body: JSON.stringify(body),
});

describe("FB6-08: Navigation & App-Einbindung der Betreiberkonsole", () => {
  it("NAV_BETREIBER führt 'dienstmodelle' und App.jsx rendert BetreiberDienstmodelle im Betreiber-Zweig", () => {
    expect(NAV_BETREIBER.some(([id, label]) => id === "dienstmodelle" && label === "Dienstmodelle")).toBe(true);
    const app = lies("src/App.jsx");
    expect(app).toContain('import { BetreiberDienstmodelle } from "./ansichten/betreiberdienstmodelle.jsx";');
    const betreiberBlock = app.slice(app.indexOf("const istBetreiber"), app.indexOf(") : (<>"));
    expect(betreiberBlock).toContain('aktiveView === "dienstmodelle" && <BetreiberDienstmodelle db={db} sitz={sitz} />');
  });

  it("Komponente nutzt nur Tokens (kein #0f766e, keine Farb-Literale), sitzungsKopf() und kein darf(pattern.edit)", () => {
    const src = lies("src/ansichten/betreiberdienstmodelle.jsx");
    expect(src).not.toMatch(/#0f766e/i);
    expect(src).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(src).not.toMatch(/\brgba?\(/i);
    expect(src).toContain("sitzungsKopf()");
    expect(src).not.toContain('darf(sitz, "pattern.edit")');
    expect(src).not.toContain('darf(sitz, "org.edit")');
    expect(src).toContain("vorschauZuruecksetzen");
  });
});

describe("FB6-08: Betreiber-API, 2FA-Pflicht, Mandantenbindung & keine PII", () => {
  it("betreiberPflicht in Produktion erzwingt zweifaktor: true (401 ohne, 200 mit im QA-Raum, 403 ohne QA/Support-Grant)", async () => {
    const altEnv = process.env.NODE_ENV;
    const altPflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    const altQa = process.env.CENTRIC_QA_MODUS;
    const mA = testMandant("m-a", "Betrieb A");
    const depsOhne = {
      heute: "2026-12-20",
      store: {},
      sitzungLesenFn: async () => ({ rolle: "betreiber", bestand: "raum-1", name: "Betreiber" }),
      bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [mA] }),
    };
    const depsMit = {
      ...depsOhne,
      sitzungLesenFn: async () => ({ rolle: "betreiber", bestand: "raum-1", name: "Betreiber", zweifaktor: true }),
    };
    try {
      process.env.NODE_ENV = "production";
      delete process.env.CENTRIC_QA_MODUS;
      const r401 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", { mandantId: "m-a", kandidatIds: ["bestand"] }), depsOhne);
      expect(r401.status).toBe(401);
      expect((await r401.json()).zweifaktor).toBe("neu-anmelden");

      // W19-P2-02: Ohne QA-Raum und ohne aktive §-19-Support-Freigabe → 403
      const r403 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", { mandantId: "m-a", kandidatIds: ["bestand"] }), depsMit);
      expect(r403.status).toBe(403);

      // Im isolierten QA-Raum mit 2FA → 200 ohne PII
      process.env.CENTRIC_QA_MODUS = "1";
      const r200 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", { mandantId: "m-a", kandidatIds: ["bestand"] }), depsMit);
      expect(r200.status).toBe(200);
      const roh = await r200.text();
      expect(roh).not.toContain("GeheimVorname");
      expect(roh).not.toContain("GeheimNachname");
      expect(roh).not.toContain("geheim1@example.invalid");
    } finally {
      if (altEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = altEnv;
      if (altPflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT; else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = altPflicht;
      if (altQa === undefined) delete process.env.CENTRIC_QA_MODUS; else process.env.CENTRIC_QA_MODUS = altQa;
    }
  });

  it("demo/nurSicherung/platzhalter Betreiber wird mit 403 abgewiesen; unbekannter Mandant im QA-Raum mit 404", async () => {
    const altQa = process.env.CENTRIC_QA_MODUS;
    const mA = testMandant("m-a", "Betrieb A");
    try {
      process.env.CENTRIC_QA_MODUS = "1";
      for (const sonder of [{ demo: true }, { nurSicherung: true }, { platzhalter: true }]) {
        const r = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", { mandantId: "m-a" }), {
          heute: "2026-12-20",
          store: {},
          sitzungLesenFn: async () => ({ rolle: "betreiber", bestand: "raum-1", ...sonder }),
          bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [mA] }),
        });
        expect(r.status).toBe(403);
      }
      const r404 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", { mandantId: "m-fremd" }), {
        heute: "2026-12-20",
        store: {},
        sitzungLesenFn: async () => ({ rolle: "betreiber", bestand: "raum-1" }),
        bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [mA] }),
      });
      expect(r404.status).toBe(404);
    } finally {
      if (altQa === undefined) delete process.env.CENTRIC_QA_MODUS; else process.env.CENTRIC_QA_MODUS = altQa;
    }
  });

  it("W19-P2-02: Betreiber darf nicht übernehmen (403); vorschauHash ist an mandantId gebunden & ungemockte Leitungs-Übernahme schreibt Audit + sauberes Schema", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb608-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    const altQa = process.env.CENTRIC_QA_MODUS;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      process.env.CENTRIC_QA_MODUS = "1";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben, bestandLesen } = await import("../server/lib/bestand.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const mA = testMandant("m-a", "Betrieb A");
      mA.personen.push({
        id: "m-a-leitung", vorname: "Leitung", nachname: "A", einheit: "g-1", rolle: "leitung",
        wochenstunden: 40, imSchichtdienst: false, springer: false, quals: [], eintritt: "2024-01-01",
      });
      const mB = testMandant("m-b", "Betrieb B");
      mB.personen.push({
        id: "m-b-leitung", vorname: "Leitung", nachname: "B", einheit: "g-1", rolle: "leitung",
        wochenstunden: 40, imSchichtdienst: false, springer: false, quals: [], eintritt: "2024-01-01",
      });
      await bestandSchreiben(store, "fb608-raum", { version: 9, mandanten: [mA, mB] }, { durch: "Pruefung" });

      const bS = await sitzungAnlegen({
        bestand: "fb608-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true,
      }, 3600 * 1000);
      const lA = await sitzungAnlegen({
        bestand: "fb608-raum", name: "Leitung A", rolle: "leitung", person: "m-a-leitung", betrieb: 0, mandantId: "m-a", zweifaktor: true,
      }, 3600 * 1000);
      const lB = await sitzungAnlegen({
        bestand: "fb608-raum", name: "Leitung B", rolle: "leitung", person: "m-b-leitung", betrieb: 1, mandantId: "m-b", zweifaktor: true,
      }, 3600 * 1000);
      const reqMit = (token, pfad, body) => new Request(`http://localhost:3000${pfad}`, {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      const audits = [];
      const deps = { store, heute: "2026-12-20", protokollFn: async (...a) => { audits.push(a); } };

      // W19-P2-02: Betreiber darf weder Vorschau noch Übernahme ausführen (403)
      const bVorschau = await dienstmodellBehandeln(reqMit(bS.token, "/api/dienstmodell/uebernehmen-vorschau", {
        mandantId: "m-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
      }), deps);
      expect(bVorschau.status).toBe(403);
      const bUeber = await dienstmodellBehandeln(reqMit(bS.token, "/api/dienstmodell/uebernehmen", {
        mandantId: "m-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
        checklisteBestaetigt: true, vorschauHash: "egal",
      }), deps);
      expect(bUeber.status).toBe(403);

      const pA = await dienstmodellBehandeln(reqMit(lA.token, "/api/dienstmodell/uebernehmen-vorschau", {
        mandantId: "m-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
      }), deps);
      expect(pA.status).toBe(200);
      const vA = (await pA.json()).vorschau;
      expect(vA.mandantId).toBe("m-a");

      // Hash von Mandant A darf trotz identischer Kennzahlen nicht für Mandant B gelten
      const uFalsch = await dienstmodellBehandeln(reqMit(lB.token, "/api/dienstmodell/uebernehmen", {
        mandantId: "m-b", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
        checklisteBestaetigt: true, vorschauHash: vA.vorschauHash,
      }), deps);
      expect(uFalsch.status).toBe(422);
      expect((await uFalsch.json()).code).toBe("VORSCHAU_VERALTET");

      // Übernahme ohne Checkliste abgelehnt
      const uOhne = await dienstmodellBehandeln(reqMit(lA.token, "/api/dienstmodell/uebernehmen", {
        mandantId: "m-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
        checklisteBestaetigt: false, vorschauHash: vA.vorschauHash,
      }), deps);
      expect(uOhne.status).toBe(422);
      expect((await uOhne.json()).code).toBe("CHECKLISTE_OFFEN");

      // Reguläre Übernahme für Mandant A durch Kunden-Leitung
      const uOk = await dienstmodellBehandeln(reqMit(lA.token, "/api/dienstmodell/uebernehmen", {
        mandantId: "m-a", modellId: "drei-teilkonti", abDatum: "2026-12-21", horizont: "monat",
        checklisteBestaetigt: true, vorschauHash: vA.vorschauHash,
      }), deps);
      expect(uOk.status).toBe(200);
      const nach = await bestandLesen(store, "fb608-raum");
      const nachA = nach.bestand.mandanten.find((x) => x.id === "m-a");
      const nachB = nach.bestand.mandanten.find((x) => x.id === "m-b");
      expect(nachA.schichtmodelle).toHaveLength(1);
      expect(nachB.schichtmodelle).toHaveLength(0);
      expect(pruefeModelle(nachA.schichtmodelle, nachA.dienstarten)).toBeNull();
      expect(audits).toHaveLength(1);
      expect(audits[0][2]).toBe("dienstmodell-uebernehmen");
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      if (altQa === undefined) delete process.env.CENTRIC_QA_MODUS; else process.env.CENTRIC_QA_MODUS = altQa;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("FB6-08: BetreiberDienstmodelle SSR-, A11y- & Sicherheitsvertrag", () => {
  it("abbildungBewerten erkennt sowohl vollstaendig=false als auch 2fb3392b7-Felder", () => {
    expect(abbildungBewerten({ simulation: { abbildung: { vollstaendig: true, fehlend: [] } } })).toEqual({ abbildbar: true, betriebsFehlend: [] });
    expect(abbildungBewerten({ simulation: { abbildung: { vollstaendig: false, fehlend: ["T12"] } } })).toEqual({ abbildbar: false, betriebsFehlend: ["T12"] });
    expect(abbildungBewerten({ simulation: { abbildung: { aufBetriebAbbildbar: false, betriebsFehlend: ["N12"] } } })).toEqual({ abbildbar: false, betriebsFehlend: ["N12"] });
  });

  it("Nicht-Betreiber oder Demo-Sitzung schließt fail-closed ohne Aktionen", () => {
    const db = { mandanten: [testMandant("m-a", "Betrieb A")] };
    for (const sitz of [
      { rolle: "leitung" },
      { rolle: "betreiber", demo: true },
      { rolle: "betreiber", nurSicherung: true },
      { rolle: "betreiber", platzhalter: true },
    ]) {
      const html = renderToStaticMarkup(h(BetreiberDienstmodelle, { db, sitz }));
      expect(html).toContain('role="alert"');
      expect(html).not.toContain("Auswirkung prüfen");
      expect(html).not.toContain("Für Mandant übernehmen");
    }
  });

  it("leerer Mandantenbestand liefert ruhigen Statushinweis ohne Buttons", () => {
    const html = renderToStaticMarkup(h(BetreiberDienstmodelle, {
      db: { mandanten: [] },
      sitz: { rolle: "betreiber" },
    }));
    expect(html).toContain('role="status"');
    expect(html).toContain("keine Mandanten");
    expect(html).not.toContain("Auswirkung prüfen");
  });

  it("rendert Mandantenwahl, Modellkarten, deaktivierte nicht-abbildbare Modelle und sichere Vorschau", () => {
    const mA = testMandant("m-a", "Betrieb A");
    const mB = testMandant("m-b", "Betrieb B");
    const sim1 = simuliereDienstmodell(mA, modellById("drei-teilkonti"), { stichtag: "2026-12-21", horizont: "monat" });
    const sim2 = simuliereDienstmodell(mA, modellById("panama"), { stichtag: "2026-12-21", horizont: "monat" });
    const rangfolge = vergleicheKandidaten([sim1, sim2]);
    // Simuliere nicht-abbildbares Modell (kompatibel mit 2fb3392b7)
    const rangfolgeMitSperre = rangfolge.map((k, idx) => (
      idx === 1
        ? { ...k, simulation: { ...k.simulation, abbildung: { vollstaendig: false, aufBetriebAbbildbar: false, betriebsFehlend: ["T12"] } } }
        : k
    ));
    const vorschau = {
      mandantId: "m-a",
      modellId: rangfolgeMitSperre[0].modellId,
      modellName: rangfolgeMitSperre[0].modellName,
      abDatum: "2026-12-21",
      horizont: "vollzyklus",
      betroffenePersonen: 10,
      reservePoolUnveraendert: 0,
      deckungsgradVorher: 80,
      deckungsgradNachher: 95,
      ruhezeitVorher: 0,
      ruhezeitNachher: 0,
      checklisteRecht: ["§ 87 Abs. 1 Nr. 2 BetrVG prüfen"],
      vorschauHash: "deadbeef12345678",
    };

    const html = renderToStaticMarkup(h(BetreiberDienstmodelle, {
      db: { mandanten: [mA, mB] },
      sitz: { rolle: "betreiber" },
      initialMandantId: "m-a",
      initialRangfolge: rangfolgeMitSperre,
      initialVorschau: vorschau,
    }));

    expect(html).toContain('aria-label="Mandant für Dienstmodellvergleich auswählen"');
    expect(html).toContain("Betrieb A");
    expect(html).toContain("Betrieb B");
    expect(html).not.toContain("GeheimVorname");
    expect(html).toContain('type="date"');
    expect(html).toContain("Auswirkung prüfen");
    expect(html).toContain("Übernahme derzeit nicht direkt möglich");
    expect(html).toContain("(T12)");
    expect(html).toContain('role="region"');
    expect(html).toContain("deadbeef12345678");
    expect(html).toContain("§ 87 Abs. 1 Nr. 2 BetrVG prüfen");
    // Übernehmen-Knopf ist initial deaktiviert (Checkliste noch nicht bestätigt)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Für Mandant übernehmen<\/button>/);
  });
});
