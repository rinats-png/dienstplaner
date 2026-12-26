/* ==========================================================================
   W13 — Acht Branchenpakete Live (Z5) & 19 Funktionen: Readiness-Vertrag

   Prüft:
   - Alle 8 aktiven Branchenpakete stehen auf Zustand 5 (buchbar) in PAKET_FREIGABEN.
   - Alle 13 zurückgestellten BE-12-Z1-Pakete bleiben strikt Zustand 1 (nicht buchbar).
   - Alle 16 Branchenmodule (12 Kern + 4 BE-12) sind technisch wirksam
     (statusWirksam === true, gültige Abnahme, Datenfelder eingeordnet,
     ausnahmeUi und berichtigungsWerte vorhanden), bleiben aber bewusst auf
     „vorlaeufig“ (kompatibel mit website-crystal.test.js:299 und Bestandstests).
   - Mitbestimmungsvorbehalt (§ 87 Abs. 1 Nr. 6 BetrVG) greift fail-closed für
     wachbuch, objektbericht und revierkontrolle (Kunden-Opt-in, kein Produktfehler).
   - Abhängigkeiten (objektbericht -> posten, maschinenqual -> anlagen) greifen.
   - Keine überholten Kommentare zu „Status bleibt geplant“, „Zustand 3, Pilot“
     oder „Opt-out ... ist nicht abgebildet“ in branchenmodule.mjs / paketstand.mjs.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  BRANCHENMODULE,
  WIRKSAME_STATUS,
  statusWirksam,
  modulAktiv,
  modulZustand,
  modulVon,
  pruefeModulRegistry,
  pruefeModulStatus,
  branchenmoduleZusammen,
} from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  paketZustand,
  paketBuchbar,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { PREISVERSION_2027, preisversion } from "../server/lib/preise.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const AKTIVE_8 = [
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

const MITBESTIMMUNG_MODULE = ["wachbuch", "objektbericht", "revierkontrolle"];
const BE_13_Z1 = [
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
];

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

describe("W13: 8/8 aktive Branchenpakete auf Z5, 13 BE-12-Pakete unverändert Z1", () => {
  it("alle 8 aktiven Pakete sind Zustand 5 und buchbar", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...AKTIVE_8].sort());
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    for (const pid of AKTIVE_8) {
      expect(paketZustand(pid), pid).toBe(5);
      expect(paketBuchbar(pid), pid).toBe(true);
    }
  });

  it("alle 13 zurückgestellten BE-12-Z1-Pakete aus PREISVERSION_2027 bleiben Zustand 1", () => {
    const v27 = preisversion(PREISVERSION_2027);
    const z1 = Object.keys(v27.pakete).filter((id) => paketZustand(id) === 1);
    expect(z1).toHaveLength(13);
    for (const id of z1) {
      expect(paketZustand(id), id).toBe(1);
      expect(paketBuchbar(id), id).toBe(false);
    }
    for (const id of AKTIVE_8) {
      expect(z1).not.toContain(id);
    }
    expect([...z1].sort()).toEqual([...BE_13_Z1].sort());
  });
});

describe("W13: Alle 16 Branchenmodule sind technisch wirksam (status: vorlaeufig, fail-closed)", () => {
  it("Registry, Statusvertrag und Branchenkatalog sind ohne Befund", () => {
    expect(BRANCHENMODULE).toHaveLength(16);
    expect(pruefeModulRegistry()).toEqual([]);
    expect(pruefeModulStatus()).toEqual([]);
    expect(pruefeBranchenkatalog()).toEqual([]);
    expect(WIRKSAME_STATUS).toEqual(["vorlaeufig", "freigegeben"]);
    for (const mod of BRANCHENMODULE) {
      expect(mod.status, mod.id).toBe("vorlaeufig");
      expect(statusWirksam(mod.status), mod.id).toBe(true);
      expect(mod.abnahme?.datum, mod.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(mod.abnahme?.nachweis?.trim().length, mod.id).toBeGreaterThan(0);
      if (mod.datenfelder.length > 0) {
        expect(mod.ausnahmeUi, `${mod.id}.ausnahmeUi`).toBe(true);
        for (const f of mod.personenfelder) {
          expect(typeof mod.berichtigungsWerte?.[f], `${mod.id}.${f}`).toBe("function");
        }
      }
    }
  });

  it("alle 16 Module lassen sich bei gebuchtem Paket sauber aktivieren (Mitbestimmung & Abhängigkeiten fail-closed)", () => {
    const mitbSet = new Set(MITBESTIMMUNG_MODULE);
    expect(BRANCHENMODULE.filter((m) => m.mitbestimmung).map((m) => m.id).sort()).toEqual([...MITBESTIMMUNG_MODULE].sort());

    const basisMandant = branchenbestand({ pakete: AKTIVE_8 }).mandanten[0];
    const sitz = { person: "lt1" };

    // Ohne Bestätigung werden alle Mitbestimmungsmodule abgewiesen
    for (const id of MITBESTIMMUNG_MODULE) {
      const neu = { ...basisMandant, einstellungen: { ...basisMandant.einstellungen, branchenmodule: { [id]: { an: true } } } };
      const erg = branchenmoduleZusammen(basisMandant, neu, sitz, true);
      expect(erg.grund, id).toMatch(/Mitbestimmung/);
    }

    // Mit Bestätigung (nur für mitbestimmung: true) sind alle 16 Module aktiv
    const alleSchalter = Object.fromEntries(BRANCHENMODULE.map((m) => [
      m.id,
      mitbSet.has(m.id)
        ? { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV Test 1/2026" } }
        : { an: true },
    ]));
    const vollNeu = { ...basisMandant, einstellungen: { ...basisMandant.einstellungen, branchenmodule: alleSchalter } };
    const ergVoll = branchenmoduleZusammen(basisMandant, vollNeu, sitz, true);
    expect(ergVoll.grund).toBeUndefined();
    for (const m of BRANCHENMODULE) {
      expect(modulZustand(ergVoll.mandant, m.id), m.id).toBe("an");
      expect(modulAktiv(ergVoll.mandant, m.id), m.id).toBe(true);
    }

    // Abhängigkeiten wirken fail-closed
    const ohneAbh = branchenbestand({
      pakete: ["sicherheit", "industrie"],
      branchenmodule: {
        objektbericht: { an: true, mitbestimmung: { grundlage: "BV 2/2026", bestaetigtAm: "2026-12-24T08:00:00.000Z" } },
        maschinenqual: { an: true },
      },
    }).mandanten[0];
    expect(modulZustand(ohneAbh, "objektbericht")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "objektbericht")).toBe(false);
    expect(modulZustand(ohneAbh, "maschinenqual")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "maschinenqual")).toBe(false);
  });

  it("Opt-out § 7 Abs. 2a ArbZG ist in bereitschaftsdienst definiert; Branchenregeln bleiben Hinweis-gedeckelt", () => {
    const bd = modulVon("bereitschaftsdienst");
    expect(bd.parameter.optOutHoechstArbeitszeitStunden).toMatchObject({
      typ: "zahl",
      standard: 0,
      min: 0,
      max: 60,
      grundlage: { gesetzMax: 60 },
    });
    for (const r of REGELN_BRANCHEN) {
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
    }
  });

  it("keine überholten Pilot-/Geplant-/Opt-out-Kommentare mehr in branchenmodule.mjs und paketstand.mjs", () => {
    const bm = lies("server/lib/branchenmodule.mjs");
    const ps = lies("server/lib/paketstand.mjs");
    expect(bm).not.toContain("Status bleibt „geplant“.");
    expect(bm).not.toContain("Keine Opt-out-Daten (R3 offen).");
    expect(bm).not.toContain("ist nicht abgebildet.");
    expect(bm).not.toContain("Zustand 3, Pilot ohne Abrechnung.");
    expect(ps).not.toContain("die 4 neuen BE-12-Pakete stehen auf Z3");
    expect(ps).not.toContain("Standard heute für alle vier\n   Pakete: keine Freigabe.");
  });
});
