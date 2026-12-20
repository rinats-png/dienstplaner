/* ==========================================================================
   P0-B Edge-Härtung — Deterministische Regressionstests (B-01..B-09, B-15)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DIENSTMODELL_BIBLIOTHEK,
  modellById,
} from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import {
  STANDARD_SEED,
  horizontTage,
  parseSeed,
  simuliereDienstmodell,
} from "../server/lib/engine/dienstmodell-simulator.mjs";
import {
  STANDARD_GEWICHTE,
  bewerteKandidat,
  vergleicheKandidaten,
} from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { dienstmodellBehandeln } from "../server/funktionen/dienstmodell.mjs";
import { bereitschaftTagesMinuten } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import { pruefeModelle } from "../server/lib/schichtzuordnung.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";
import { Modellvergleich } from "../src/ansichten/automatisierung/Modellvergleich.jsx";

const h = React.createElement;
const GRUNDLAGE = { art: "tarifvertrag", bezeichnung: "TV Test", fundstelle: "§ 7 ArbZG", gueltigVon: "2020-01-01" };

function basisMandant(extra = {}) {
  const personen = [];
  for (let i = 1; i <= 20; i++) {
    personen.push({
      id: `p-${String(i).padStart(2, "0")}`,
      vorname: `MA${i}`,
      nachname: `Test${i}`,
      einheit: `g-${((i - 1) % 4) + 1}`,
      rolle: "mitarbeiter",
      wochenstunden: 38,
      imSchichtdienst: true,
      springer: false,
      quals: i <= 8 ? ["fk"] : [],
      eintritt: "2024-01-01",
    });
  }
  return {
    id: "m-edge",
    name: "Edge Betrieb",
    branche: "klinik",
    bundesland: "NW",
    einstellungen: { sollWochenstunden: 38, ruhezeit: 11, maxFolge: 5 },
    einheiten: [
      { id: "g-1", name: "G1" },
      { id: "g-2", name: "G2" },
      { id: "g-3", name: "G3" },
      { id: "g-4", name: "G4" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "Z", name: "Zwischen", kurz: "Z", start: "09:00", ende: "17:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "BD", name: "Bereitschaft", kurz: "BD", start: "08:00", ende: "20:00", bereitschaft: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "RB", name: "Rufbereitschaft", kurz: "RB", start: "16:30", ende: "08:00", form: "ruf", rufbereitschaft: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", nachweisPflicht: true }],
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    personen,
    abweichungen: {},
    abwesenheiten: [],
    schichtmodelle: [],
    ...extra,
  };
}

const mkReq = (path, body) => new Request(`https://app.example.invalid${path}`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: "https://app.example.invalid" },
  body: JSON.stringify(body),
});

describe("P0-B B-01: Echte Kalendergrenzen & Schaltjahre", () => {
  it("jahr 2027-03-01 → 2028-02-29 umfasst 366 Tage inkl. 29.02.2028", () => {
    expect(horizontTage("jahr", 14, "2027-03-01")).toBe(366);
    const sim = simuliereDienstmodell(basisMandant(), modellById("vier-x-vier"), {
      stichtag: "2027-03-01",
      horizont: "jahr",
    });
    expect(sim.tage).toBe(366);
    expect(sim.von).toBe("2027-03-01");
    expect(sim.bis).toBe("2028-02-29");
    expect(horizontTage("jahr", 14, "2024-03-01")).toBe(365);
    expect(horizontTage("jahr", 14, "2024-01-01")).toBe(366);
  });

  it("monat, quartal und vollzyklus nutzen echte Kalender-/Zyklusgrenzen", () => {
    expect(horizontTage("monat", 7, "2027-02-01")).toBe(28);
    expect(horizontTage("monat", 7, "2028-02-01")).toBe(29);
    expect(horizontTage("monat", 7, "2026-01-01")).toBe(31);
    expect(horizontTage("quartal", 7, "2026-01-01")).toBe(90);
    expect(horizontTage("quartal", 7, "2028-01-01")).toBe(91);
    expect(horizontTage("quartal", 7, "2026-07-01")).toBe(92);
    expect(horizontTage("vollzyklus", 365, "2026-01-01")).toBe(366);
  });

  it("API lehnt unmögliches Datum 2027-02-29 mit 422 ab", async () => {
    const deps = {
      heute: "2026-12-20",
      store: {},
      sitzungLesenFn: async () => ({ rolle: "leitung", mandantId: "m-edge", raum: "r1", name: "Leitung" }),
      bestandLesenFn: async () => ({ version: 1, stand: 1, mandanten: [basisMandant()] }),
    };
    const rV = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "vier-x-vier",
      abDatum: "2027-02-29",
    }), deps);
    expect(rV.status).toBe(422);
    expect((await rV.json()).code).toBe("DATUM_UNGUELTIG");

    const rCmp = await dienstmodellBehandeln(mkReq("/api/dienstmodell/vergleichen", {
      stichtag: "2027-02-29",
      kandidatIds: ["bestand"],
    }), deps);
    expect(rCmp.status).toBe(422);
    expect((await rCmp.json()).code).toBe("DATUM_UNGUELTIG");
  });
});

describe("P0-B B-02, B-04, B-05: DST-echte Zeiten & Ruhezeit", () => {
  it("Simulator erkennt DST-Ruhezeitverstoß (2026-03-28 S 17–01 → T 12–20 = 10 h) & dauerAm (7 h / 9 h)", () => {
    const m = basisMandant({
      dienstarten: [
        { id: "S", name: "Spät", kurz: "S", start: "17:00", ende: "01:00", mindest: 1 },
        { id: "T", name: "Tag", kurz: "T", start: "12:00", ende: "20:00", mindest: 1 },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: 1 },
      ],
    });
    const ruheMod = { id: "dst-ruhe", name: "DST Ruhe", gruppen: 1, versatzTage: 0, dienste: ["S", "T"], tage: ["S", "T", "-", "-", "-", "-", "-"] };
    const simRuhe = simuliereDienstmodell(m, ruheMod, { stichtag: "2026-03-28", horizont: "vollzyklus" });
    expect(simRuhe.legalitaet.ruhezeitVerletzungen).toBeGreaterThanOrEqual(1);

    const nachtMod = { id: "dst-nacht", name: "DST Nacht", gruppen: 1, versatzTage: 0, dienste: ["N"], tage: ["N"] };
    const simFruehjahr = simuliereDienstmodell(m, nachtMod, { stichtag: "2026-03-28", horizont: "vollzyklus" });
    const simHerbst = simuliereDienstmodell(m, nachtMod, { stichtag: "2026-10-24", horizont: "vollzyklus" });
    expect(simFruehjahr.legalitaet.wochenstunden).toBe(55); // 6*8 + 7 = 55 h
    expect(simHerbst.legalitaet.wochenstunden).toBe(57);    // 6*8 + 9 = 57 h
  });

  it("bereitschaftTagesMinuten rechnet 2026-03-28 mit 420 min (7 h) und 2026-10-24 mit 540 min (9 h)", () => {
    const stufe = { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "TV" };
    const spring = bereitschaftTagesMinuten("2026-03-28", { stufe: "B", beginn: "22:00", ende: "06:00" }, stufe, "arbeitszeit");
    expect(spring.get("2026-03-28")).toBe(120);
    expect(spring.get("2026-03-29")).toBe(300);
    expect((spring.get("2026-03-28") || 0) + (spring.get("2026-03-29") || 0)).toBe(420);

    const autumn = bereitschaftTagesMinuten("2026-10-24", { stufe: "B", beginn: "22:00", ende: "06:00" }, stufe, "arbeitszeit");
    expect(autumn.get("2026-10-24")).toBe(120);
    expect(autumn.get("2026-10-25")).toBe(420);
    expect((autumn.get("2026-10-24") || 0) + (autumn.get("2026-10-25") || 0)).toBe(540);
  });

  it("befunde.mjs nutzt dauerAm an DST-Nächten und schichtmodell-analyse übergibt reguläre Dienste", () => {
    const baueM = (grenze) => {
      const m = branchenbestand({
        pakete: ["klinik"],
        branchenmodule: {
          bereitschaftsdienst: {
            an: true,
            parameter: { hoechstArbeitszeitStunden: grenze },
            grundlagen: { hoechstArbeitszeitStunden: GRUNDLAGE },
          },
        },
      }).mandanten[0];
      m.dienstarten = [{ id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }];
      m.bereitschaftStufen = [{ id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "TV" }];
      m.einheiten = [{ id: "e1", name: "Station 1", versatz: 0 }];
      m.personen = [{
        id: "a1", vorname: "A", nachname: "Eins", einheit: "e1", rolle: "mitarbeiter", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        wochenstunden: 40, imSchichtdienst: true, qualifikationen: [], eintritt: "2024-01-01",
      }];
      m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "N", "-"] };
      m.abweichungen = {};
      m.abwesenheiten = [];
      m.bereitschaft = {
        "a1|2026-03-23": { stufe: "B", beginn: "08:00", ende: "09:00" },
        "a1|2026-10-19": { stufe: "B", beginn: "08:00", ende: "09:00" },
      };
      return m;
    };

    // Frühjahr: 60 min Bereitschaft + 420 min (7 h) Nacht = 480 min (8 h). Grenze 8 h -> kein Verstoß!
    const bFrueh = pruefen(baueM(8), "2026-03-23", "2026-03-29").filter((x) => x.art === "bereitschaft");
    expect(bFrueh).toHaveLength(0);

    // Herbst: 60 min Bereitschaft + 540 min (9 h) Nacht = 600 min (10 h). Grenze 9 h -> Verstoß!
    const bHerbst = pruefen(baueM(9), "2026-10-19", "2026-10-25").filter((x) => x.art === "bereitschaft");
    expect(bHerbst.some((x) => x.text.includes("10 Stunden"))).toBe(true);

    // schichtmodell-analyse übergibt regulaerTagMinuten / regulaerMinuten
    const ma = baueM(8);
    ma.pakete = ["klinik", "enterprise"];
    ma.personen = Array.from({ length: 6 }, (_, i) => ({
      id: `a${i + 1}`, vorname: `A${i}`, nachname: "Test", einheit: "e1", status: "aktiv",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      rolle: i === 0 ? "leitung" : "mitarbeiter", wochenstunden: 40, imSchichtdienst: true, qualifikationen: [], eintritt: "2024-01-01",
    }));
    ma.bereitschaft = { "a1|2026-10-19": { stufe: "B", beginn: "08:00", ende: "09:00" } };
    const analyse = schichtmodellAnalyse(ma, { stichtag: "2026-10-19", tage: 7, rolle: "leitung", tarif: "enterprise" });
    expect(analyse.ebenen?.branchenmodule?.bereitschaftsdienst?.wochenVerletzungen ?? analyse.branchenmodule?.bereitschaftsdienst?.wochenVerletzungen).toBe(1);
  });
});

describe("P0-B B-06 & B-07: versatzVorschlag-Array, Rufbereitschaft & P5", () => {
  it("versatzTage === 0 mit gruppenAnzahl > 1 erzeugt Array ohne NaN", () => {
    const mod = { id: "v0", name: "Versatz 0", gruppen: 3, versatzTage: 0, dienste: ["F", "S"], tage: ["F", "S", "-", "F", "S", "-"] };
    const sim = simuliereDienstmodell(basisMandant(), mod, { stichtag: "2026-12-21", horizont: "monat" });
    expect(Array.isArray(sim.zuordnung.versatz)).toBe(true);
    expect(sim.zuordnung.versatz).toHaveLength(3);
    for (const v of sim.zuordnung.versatz) expect(Number.isInteger(v)).toBe(true);
    expect(sim.besetzung.deckungsgradPct).toBeGreaterThan(0);
  });

  it("bereitschaft-rufbereitschaft zählt RB (form: 'ruf') weder als Vollarbeitszeit noch als Ruhezeitverstoß", () => {
    const sim = simuliereDienstmodell(basisMandant(), modellById("bereitschaft-rufbereitschaft"), {
      stichtag: "2026-12-21",
      horizont: "vollzyklus",
    });
    expect(sim.legalitaet.wochenstunden).toBe(35);
    expect(sim.legalitaet.wochenstundenUeberschritten).toBe(0);
    expect(sim.legalitaet.ruhezeitVerletzungen).toBe(0);

    // P5: bloßer Merker rufbereitschaft:true ohne form:'ruf' nimmt NICHT aus!
    const mP5 = basisMandant({
      dienstarten: [{ id: "FAKE", name: "Fake Ruf", kurz: "FR", start: "10:00", ende: "22:00", rufbereitschaft: true, mindest: 1 }],
    });
    const simP5 = simuliereDienstmodell(mP5, { id: "p5", name: "P5", gruppen: 1, versatzTage: 0, dienste: ["FAKE"], tage: ["FAKE", "-"] }, {
      stichtag: "2026-12-21",
      horizont: "vollzyklus",
    });
    expect(simP5.legalitaet.wochenstunden).toBe(42);
    expect(simP5.legalitaet.tageUeberZehnStunden).toBeGreaterThan(0);
  });
});

describe("P0-B B-08 & B-15: Übernahme-Schutz, stand === 0, Schema & Seed-Koercion", () => {
  it("seed: null / leer wird nicht still zu 0 koerziert; seed: 0 bleibt 0", () => {
    expect(parseSeed(null)).toBe(STANDARD_SEED);
    expect(parseSeed(undefined)).toBe(STANDARD_SEED);
    expect(parseSeed("")).toBe(STANDARD_SEED);
    expect(parseSeed("   ")).toBe(STANDARD_SEED);
    expect(parseSeed(0)).toBe(0);
    const sim = simuliereDienstmodell(basisMandant(), modellById("zwei-woechentlich"), {
      stichtag: "2026-12-21",
      horizont: "monat",
      seed: null,
    });
    expect(sim.seed).toBe(STANDARD_SEED);
  });

  it("prüft vorschauHash, abgeschlossenen Vortag/Folgemonat, invertiertes Intervall, stand===0 & Schema", async () => {
    let standGesendet = "unbekannt";
    let gespeichert = { version: 1, stand: 0, mandanten: [basisMandant()] };
    const deps = {
      heute: "2026-12-31",
      store: {},
      sitzungLesenFn: async () => ({ rolle: "leitung", mandantId: "m-edge", raum: "r-edge", name: "Leitung" }),
      bestandLesenFn: async () => ({ bestand: gespeichert, stand: gespeichert.stand }),
      bestandSchreibenFn: async (_st, _r, neu, opt) => {
        standGesendet = opt;
        gespeichert = { ...neu, stand: (gespeichert.stand ?? 0) + 1 };
      },
      protokollFn: async () => {},
    };

    // 1. Abgeschlossener Vortag (2026-12 abgeschlossen, abDatum 2027-01-01)
    gespeichert.mandanten[0].monatsabschluss = { "2026-12": { abgeschlossen: true } };
    const rVortag = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "vier-x-vier", abDatum: "2027-01-01", horizont: "monat",
    }), deps);
    expect(rVortag.status).toBe(422);
    expect((await rVortag.json()).code).toBe("MONAT_ABGESCHLOSSEN");

    // 2. Abgeschlossener Folgemonat bis nachher.bis (2027-02 abgeschlossen, abDatum 2027-01-15)
    gespeichert.mandanten[0].monatsabschluss = { "2027-02": { abgeschlossen: true } };
    const rFolge = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "vier-x-vier", abDatum: "2027-01-15", horizont: "monat",
    }), deps);
    expect(rFolge.status).toBe(422);
    expect((await rFolge.json()).code).toBe("MONAT_ABGESCHLOSSEN");

    // 3. Invertiertes Intervall (alt.gueltigAb > vortag)
    gespeichert.mandanten[0].monatsabschluss = {};
    gespeichert.mandanten[0].schichtmodelle = [{ id: "alt-1", name: "Alt", tage: ["F"], gueltigAb: "2027-01-20", gueltigBis: null, aktiv: true }];
    const rInv = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "vier-x-vier", abDatum: "2027-01-10", horizont: "monat",
    }), deps);
    expect(rInv.status).toBe(422);
    expect((await rInv.json()).code).toBe("INTERVALL_INVERTIERT");

    // 4. vorschauHash-Mismatch & stand === 0
    gespeichert.mandanten[0].schichtmodelle = [];
    const rV = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen-vorschau", {
      modellId: "vier-x-vier", abDatum: "2027-01-10", horizont: "monat",
    }), deps);
    expect(rV.status).toBe(200);
    const { vorschau } = await rV.json();

    const rMismatch = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
      modellId: "vier-x-vier", abDatum: "2027-01-10", horizont: "monat",
      checklisteBestaetigt: true, vorschauHash: "0000000000000000",
    }), deps);
    expect(rMismatch.status).toBe(422);
    expect((await rMismatch.json()).code).toBe("VORSCHAU_VERALTET");

    const rOk1 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
      modellId: "vier-x-vier", abDatum: "2027-01-10", horizont: "monat",
      checklisteBestaetigt: true, vorschauHash: vorschau.vorschauHash,
    }), deps);
    expect(rOk1.status).toBe(200);
    expect(standGesendet).toEqual({ erwarteterStand: 0 });
    const j1 = await rOk1.json();

    // 5. Wiederholung -> eindeutige ID & schema-sauberes zm.schichtmodelle
    const rOk2 = await dienstmodellBehandeln(mkReq("/api/dienstmodell/uebernehmen", {
      modellId: "vier-x-vier", abDatum: "2027-01-10", horizont: "monat",
      checklisteBestaetigt: true, vorschauHash: vorschau.vorschauHash,
    }), deps);
    expect(rOk2.status).toBe(200);
    const j2 = await rOk2.json();
    expect(j2.uebernommen.id).not.toBe(j1.uebernommen.id);
    expect(pruefeModelle(gespeichert.mandanten[0].schichtmodelle, gespeichert.mandanten[0].dienstarten)).toBeNull();
  });
});

describe("P0-B B-09 & B-03: Fail-Closed Bewertung & Modellvergleich SSR-Vertrag", () => {
  it("gesamtScore === null, nichtPruefbareDienste > 0 oder fehlende §-7-Grundlage → niemals empfohlen", () => {
    const m = basisMandant();
    const simBasis = simuliereDienstmodell(m, modellById("zwei-woechentlich"), { stichtag: "2026-12-21", horizont: "monat" });
    const nullGewichte = Object.fromEntries(Object.keys(STANDARD_GEWICHTE).map((k) => [k, 0]));
    const bewNull = bewerteKandidat(simBasis, nullGewichte);
    expect(bewNull.gesamtScore).toBeNull();
    expect(bewNull.status).not.toBe("empfohlen");

    const simUnpruef = { ...simBasis, legalitaet: { ...simBasis.legalitaet, nichtPruefbareDienste: 2 } };
    expect(bewerteKandidat(simUnpruef, STANDARD_GEWICHTE).status).not.toBe("empfohlen");

    const panama = simuliereDienstmodell(m, modellById("panama"), { stichtag: "2026-12-21", horizont: "monat" });
    expect(panama.legalitaet.tageUeberZehnStunden).toBeGreaterThan(0);
    expect(panama.legalitaet.para7GrundlageVorhanden).toBe(false);
    expect(bewerteKandidat(panama, STANDARD_GEWICHTE).status).toBe("nicht_ohne_ausnahme_zulaessig");
  });

  it("ohne sollWochenstunden liefert Simulator null / nicht_bewertbar (kein 40-h-Fallback)", () => {
    const mOhneSoll = basisMandant({ einstellungen: { ruhezeit: 11, maxFolge: 5 } });
    const sim = simuliereDienstmodell(mOhneSoll, modellById("zwei-woechentlich"), { stichtag: "2026-12-21", horizont: "monat" });
    expect(sim.sollzeit.sollWochenstunden).toBeNull();
    expect(sim.sollzeit.status).toBe("nicht_bewertbar");
    expect(bewerteKandidat(sim).kategorien.sollzeitpassung.status).toBe("nicht_bewertbar");
  });

  it("Modellvergleich.jsx rendert echtes Server-Schema ohne 38.5/20 Fantasiewerte", () => {
    const mOhneSoll = basisMandant({ einstellungen: { ruhezeit: 11, maxFolge: 5 } });
    const sim1 = simuliereDienstmodell(mOhneSoll, DIENSTMODELL_BIBLIOTHEK[0], { stichtag: "2026-12-21", horizont: "monat" });
    const sim2 = simuliereDienstmodell(mOhneSoll, modellById("panama"), { stichtag: "2026-12-21", horizont: "monat" });
    const rangfolge = vergleicheKandidaten([sim1, sim2]);

    const sitz = { mandant: mOhneSoll, rolle: "leitung", perms: ["pattern.edit", "org.edit"] };
    const html = renderToStaticMarkup(h(Modellvergleich, { sitz, initialRangfolge: rangfolge }));
    expect(html).not.toContain("38,5");
    expect(html).not.toContain("38.5");
    expect(html).not.toContain("Ruhezeit-Reserve");
    expect(html).toContain(rangfolge[0].modellName);
    expect(html).toContain(rangfolge[1].modellName);
    expect(html).toContain("§ 7 ArbZG");
    expect(html).toContain("0 %");
    expect(html).toContain("30 %");
  });
});
