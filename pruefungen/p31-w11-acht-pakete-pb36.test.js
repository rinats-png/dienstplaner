/* ==========================================================================
   P31-W11 — Acht aktive Branchenpakete (8xZ5) & Branchenmodule PB-36-01..12:
   Vertrags-, Fail-Closed-, Rollen- und Mandantenisolations-Prüfung.

   Prüft:
     1. 8/8 aktive Z5-Pakete, 2 Aliase (pflegeeinrichtungen/krankenhaus),
        13 zurückgestellte Z1-Pakete (strikt geschlossen, SELBSTBUCHUNG=false).
     2. Alle 16 Branchenmodule (PB-36-01..12 + 4 BE-12-Module):
        - Registry-, Status-, Katalog- und Oberflächen-Parität
        - Fail-closed Paket-, Kündigungs-, Schalter-, Status-Allowlist-,
          Mitbestimmungs- (§ 87 Abs. 1 Nr. 6 BetrVG) & Abhängigkeits-Gates
        - 16×8-Matrix unter CENTRIC_TARIFDURCHSETZUNG=strikt
     3. E2E-HTTP-Persistenz, RBAC & Cross-Tenant-Isolation (zwei Mandanten im
        selben Raum + zweiter Raum, Wegwerf-Dateispeicher, keine Produktion):
        - PUT/GET /api/bestand (branchenmoduleZusammen, Vertragsfeld pakete,
          Sicht-Datenminimierung für Mitarbeiter & Betriebsrat)
        - POST /api/wachbuch (PB-36-02) & GET /api/objektbericht (PB-36-03)
        - /api/tourenplan, /api/lagerwellen, /api/revierkontrolle,
          /api/wechselschicht & /api/dienstmodell/* (12.05 / PB-36-12)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  BRANCHENMODULE,
  WIRKSAME_STATUS,
  branchenmoduleZusammen,
  modulAktiv,
  modulGebucht,
  modulZustand,
  pruefeModulRegistry,
  pruefeModulStatus,
  statusWirksam,
} from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  SELBSTSTART_BUCHT_PAKET,
  istPaketAlias,
  kanonischesPaket,
  paketBekannt,
  paketBuchbar,
  paketFuerNeubuchung,
  paketNutzbar,
  paketZubuchenErlaubt,
  paketZustand,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { PAKETE, kannMerkmal } from "../server/lib/paketliste.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import {
  PREISVERSION_1219,
  PREISVERSION_2027,
  funktionErlaubtFuerBetrieb,
  preisRechnen,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  TARIF_FEHLERCODES,
  TARIF_FUNKTIONS_SCHLUESSEL,
  pruefeTarifZugriff,
} from "../server/lib/tarifzugriff.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  buchungsAngebot,
  monatsRechnung,
} from "../server/lib/selbstbuchung.mjs";
import { MODUL_OBERFLAECHEN, pruefeOberflaechen } from "../src/module/index.js";
import { WB } from "../server/lib/modul-wachbuchweg.mjs";
import { OB } from "../server/lib/modul-objektberichtweg.mjs";
import { MODUL_WIRKT_NICHT_CODE } from "../server/lib/regelwerk.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

const AKTIVE_8 = Object.freeze([
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

const ZURUECKGESTELLT_13_Z1 = Object.freeze([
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
]);

const PB36_MODULE = Object.freeze([
  "posten",
  "wachbuch",
  "objektbericht",
  "bereichsplan",
  "pflegequal",
  "bereitschaftsdienst",
  "geteilterdienst",
  "funktionsdienst",
  "rotation",
  "anlagen",
  "maschinenqual",
  "kontimodelle",
]);

const BE12_MODULE = Object.freeze([
  "tourenplan",
  "lagerwellen",
  "revierkontrolle",
  "wechselschicht",
]);

const MITBESTIMMUNG_PFLICHT = Object.freeze(["wachbuch", "objektbericht", "revierkontrolle"]);

const MODUL_ZU_FN = Object.freeze({
  posten: "M1",
  wachbuch: "M2",
  objektbericht: "M3",
  bereichsplan: "M4",
  pflegequal: "M5",
  bereitschaftsdienst: "M6",
  geteilterdienst: "M7",
  funktionsdienst: "M8",
  rotation: "M9",
  anlagen: "M10",
  maschinenqual: "M11",
  kontimodelle: "M12",
  tourenplan: "tourenplan",
  lagerwellen: "lagerwellen",
  revierkontrolle: "revierkontrolle",
  wechselschicht: "wechselschicht",
});

const ORI = "https://centric.test";
const TAG = "2027-03-10";
const TAG_HEUTE = heuteBerlin();

const DA_FRUEH = {
  id: "F",
  name: "Früh",
  start: "06:00",
  ende: "14:00",
  pause: 0.5,
  mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 },
};

const kopie = (x) => JSON.parse(JSON.stringify(x));

function modulKonfig(ids) {
  const mitb = new Set(MITBESTIMMUNG_PFLICHT);
  return Object.fromEntries(ids.map((id) => [
    id,
    mitb.has(id)
      ? {
        an: true,
        geaendertAm: "2026-12-20T08:00:00.000Z",
        eingeschaltetAm: "2026-12-20T08:00:00.000Z",
        mitbestimmung: {
          grundlage: `BV Synthetik ${id}`,
          bestaetigtAm: "2026-12-20T08:00:00.000Z",
          bestaetigtVon: "p-lt",
        },
      }
      : {
        an: true,
        geaendertAm: "2026-12-20T08:00:00.000Z",
        eingeschaltetAm: "2026-12-20T08:00:00.000Z",
      },
  ]));
}

function synthMandant(id, pakete, extra = {}) {
  const praefix = id.replace(/[^a-z0-9]/gi, "");
  return {
    id,
    name: `Mandant ${id}`,
    branche: "sicherheit",
    status: "aktiv",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    preisversionZustimmungen: [],
    pakete,
    paketZustimmungen: [],
    preisgestaltung: {},
    standorte: [{ id: `st-${praefix}`, name: `Standort ${id}` }],
    einheiten: [
      { id: `e1-${praefix}`, name: "Einheit 1", standortId: `st-${praefix}`, bereiche: [{ id: `b-${praefix}`, name: "Bereich 1", soll: { F: 1 } }] },
      { id: `e2-${praefix}`, name: "Einheit 2", standortId: `st-${praefix}` },
    ],
    dienstarten: [DA_FRUEH],
    qualifikationen: [
      { id: "q-fk", name: "Fachkraft", fachkraft: true },
      { id: "q-stapler", name: "Stapler" },
    ],
    personen: [
      { id: `${praefix}-lt`, vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", einheitId: `e1-${praefix}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e1-${praefix}` }], qualifikationen: [] },
      { id: `${praefix}-pl`, vorname: "Pia", nachname: "Planung", rolle: "planer", status: "aktiv", einheitId: `e1-${praefix}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e1-${praefix}` }], qualifikationen: [] },
      { id: `${praefix}-ma1`, vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", status: "aktiv", einheitId: `e1-${praefix}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e1-${praefix}` }], qualifikationen: [] },
      { id: `${praefix}-ma2`, vorname: "Mia", nachname: "Zweit", rolle: "mitarbeiter", status: "aktiv", einheitId: `e1-${praefix}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e1-${praefix}` }], qualifikationen: [] },
      { id: `${praefix}-br`, vorname: "Bea", nachname: "Betriebsrat", rolle: "betriebsrat", status: "aktiv", einheitId: `e1-${praefix}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e1-${praefix}` }], qualifikationen: [] },
    ],
    abweichungen: {
      [`${praefix}-ma1|${TAG_HEUTE}`]: "F",
      [`${praefix}-ma2|${TAG_HEUTE}`]: "F",
      [`${praefix}-ma1|${TAG}`]: "F",
    },
    einstempeln: {},
    erfassung: {},
    anfragen: [],
    nachrichten: [],
    abwesenheiten: [],
    einstellungen: { ruhezeit: 11, branchenmodule: {} },
    ...extra,
  };
}

const anfrage = async (handler, pfad, { methode = "GET", token, rumpf, origin = ORI } = {}) => {
  const headers = { host: "centric.test" };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${ORI}${pfad}`, {
    method: methode,
    headers,
    body: rumpf !== undefined ? JSON.stringify(rumpf) : undefined,
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json, headers: res.headers };
};

describe("P31-W11 (1): 8xZ5 Paket-Register, Aliase, Z1-Sperre & Selbstbuchung", () => {
  it("8 aktive Z5-Pakete sind buchbar & nutzbar; 13 Z1-Pakete bleiben fail-closed gesperrt", () => {
    const v27 = preisversion(PREISVERSION_2027);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...AKTIVE_8].sort());
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);

    for (const pid of AKTIVE_8) {
      expect(paketBekannt(pid), pid).toBe(true);
      expect(paketZustand(pid), pid).toBe(5);
      expect(paketBuchbar(pid), pid).toBe(true);
      expect(paketNutzbar(pid), pid).toBe(true);
      expect(paketZubuchenErlaubt(pid, false), pid).toBe(true);
      expect(Object.hasOwn(v27.pakete, pid), pid).toBe(true);
      expect(PAKETE.find((p) => p.id === pid)?.zustand, pid).toBe(5);
    }

    for (const pid of ZURUECKGESTELLT_13_Z1) {
      expect(paketBekannt(pid), pid).toBe(false);
      expect(paketZustand(pid), pid).toBe(1);
      expect(paketBuchbar(pid), pid).toBe(false);
      expect(paketZubuchenErlaubt(pid, false), pid).toBe(false);
      expect(paketZubuchenErlaubt(pid, true), pid).toBe(false);
      expect(paketFuerNeubuchung(pid, BRANCHENMODULE, PAKET_FREIGABEN, true), pid).toBeNull();
    }

    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(paketFuerNeubuchung("klinik")).toBeNull();

    expect(istPaketAlias("pflegeeinrichtungen")).toBe(true);
    expect(kanonischesPaket("pflegeeinrichtungen")).toBe("pflege");
    expect(istPaketAlias("krankenhaus")).toBe(true);
    expect(kanonischesPaket("krankenhaus")).toBe("klinik");

    // klinik enthält pflege ohne Doppelberechnung
    const allein = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik"] });
    const beide = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik", "pflege"] });
    expect(beide.gesamt).toBe(allein.gesamt);
    expect(beide.posten.find((p) => p.art === "paket" && p.id === "pflege")).toMatchObject({ betrag: 0 });

    // Selbstbuchung-Angebot enthält niemals Z1-Pakete
    const ang = buchungsAngebot(synthMandant("m-ang", []), { heute: "2027-01-15", von: "Leitung", tarifwechsel: true });
    const buchbar = ang.optionen.filter((o) => o.bereich === "paket" && o.aktion === "buchen").map((o) => o.zu);
    for (const pid of ZURUECKGESTELLT_13_Z1) expect(buchbar).not.toContain(pid);
    const rechnungZ1 = monatsRechnung(synthMandant("m-z1", ["gastronomie"]), "2027-02", "2027-01-15");
    const z1Posten = rechnungZ1.posten.filter((p) => p.art === "paket");
    expect(z1Posten.every((p) => p.betrag === 0 && p.status === "nicht berechnet")).toBe(true);
  });
});

describe("P31-W11 (2): PB-36-01..12 + 4 BE-12 — Fail-Closed Gates & 16×8-Matrix", () => {
  it("alle 16 Module bestehen Registry-/Katalog-/UI-Verträge und bleiben auf Status vorlaeufig / Regelstufe hinweis", () => {
    const ids = BRANCHENMODULE.map((m) => m.id);
    expect(ids).toHaveLength(16);
    expect(new Set(ids)).toEqual(new Set([...PB36_MODULE, ...BE12_MODULE]));
    expect(pruefeModulRegistry()).toEqual([]);
    expect(pruefeModulStatus()).toEqual([]);
    expect(pruefeBranchenkatalog()).toEqual([]);
    expect(pruefeOberflaechen()).toEqual([]);

    for (const mod of BRANCHENMODULE) {
      expect(mod.status, mod.id).toBe("vorlaeufig");
      expect(MODUL_OBERFLAECHEN.some((o) => o.modul === mod.id), mod.id).toBe(true);
    }
    for (const r of REGELN_BRANCHEN) {
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
    }
  });

  it("Allowlist, Paket-Gate, Schalter-Gate, Mitbestimmung (§ 87 BetrVG) & Abhängigkeiten sperren fail-closed", () => {
    expect(WIRKSAME_STATUS).toEqual(["vorlaeufig", "freigegeben"]);
    for (const s of ["geplant", "", "vorlaeufig ", "FREIGEGEBEN", null, undefined, "__proto__", "constructor", 1]) {
      expect(statusWirksam(s), String(s)).toBe(false);
    }

    const voll = synthMandant("m-gate", [...AKTIVE_8], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(BRANCHENMODULE.map((m) => m.id)) },
    });

    // Manipulierter Status in Registry wirkt nie (fail-closed)
    for (const mod of BRANCHENMODULE) {
      const manipuliert = BRANCHENMODULE.map((x) => (x.id === mod.id ? { ...x, status: "geplant" } : x));
      expect(modulAktiv(voll, mod.id, manipuliert), `status geplant ${mod.id}`).toBe(false);
    }

    // Ohne Paket oder ohne Schalter wirkt kein einziges der 16 Module
    const ohnePaket = synthMandant("m-nopkg", [], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(BRANCHENMODULE.map((m) => m.id)) },
    });
    const ohneSchalter = synthMandant("m-nosw", [...AKTIVE_8]);
    for (const id of [...PB36_MODULE, ...BE12_MODULE]) {
      expect(modulGebucht(ohnePaket, id), `ohnePaket ${id}`).toBe(false);
      expect(modulAktiv(ohnePaket, id), `ohnePaket aktiv ${id}`).toBe(false);
      expect(modulZustand(ohnePaket, id), `ohnePaket zustand ${id}`).toBe("nicht-gebucht");
      expect(modulAktiv(ohneSchalter, id), `ohneSchalter aktiv ${id}`).toBe(false);
      expect(modulZustand(ohneSchalter, id), `ohneSchalter zustand ${id}`).toBe("aus");
    }
    expect(branchenBefunde(ohnePaket, DA_FRUEH, TAG, { personenImDienst: () => [], heute: TAG })).toEqual([]);
    expect(branchenBefunde(ohneSchalter, DA_FRUEH, TAG, { personenImDienst: () => [], heute: TAG })).toEqual([]);

    // Mitbestimmungs-Gate (PB-36-02 wachbuch, PB-36-03 objektbericht, revierkontrolle)
    const basisMitb = synthMandant("m-mitb", ["sicherheit", "werk_objektschutz"], {
      einstellungen: {
        ruhezeit: 11,
        branchenmodule: {
          posten: { an: true, geaendertAm: "2026-12-20T08:00:00.000Z", eingeschaltetAm: "2026-12-20T08:00:00.000Z" },
        },
      },
    });
    for (const mid of MITBESTIMMUNG_PFLICHT) {
      const manipuliertMitb = synthMandant("m-mitb-man", ["sicherheit", "werk_objektschutz"], {
        einstellungen: { ruhezeit: 11, branchenmodule: { posten: { an: true }, [mid]: { an: true } } },
      });
      expect(modulZustand(manipuliertMitb, mid), `man ${mid}`).toBe("mitbestimmung-offen");
      expect(modulAktiv(manipuliertMitb, mid), `man aktiv ${mid}`).toBe(false);

      const abgewiesen = branchenmoduleZusammen(
        basisMitb,
        { ...basisMitb, einstellungen: { ...basisMitb.einstellungen, branchenmodule: { ...basisMitb.einstellungen.branchenmodule, [mid]: { an: true } } } },
        { person: "mmt-lt" },
        true,
      );
      expect(abgewiesen.grund, `zusammen ${mid}`).toMatch(/Mitbestimmung/);

      // Nach Ausschalten darf eine alte Bestätigung nicht wiederverwendet werden
      const vorherAusMitAlt = synthMandant("m-mitb-alt", ["sicherheit", "werk_objektschutz"], {
        einstellungen: {
          ruhezeit: 11,
          branchenmodule: {
            posten: { an: true },
            [mid]: {
              an: false,
              mitbestimmung: { grundlage: "Alte BV", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "p-lt" },
            },
          },
        },
      });
      const altWiederverwendet = branchenmoduleZusammen(
        vorherAusMitAlt,
        {
          ...vorherAusMitAlt,
          einstellungen: {
            ...vorherAusMitAlt.einstellungen,
            branchenmodule: {
              ...vorherAusMitAlt.einstellungen.branchenmodule,
              [mid]: {
                an: true,
                mitbestimmung: { grundlage: "Alte BV", bestaetigt: true, bestaetigtAm: "2026-11-01T08:00:00.000Z" },
              },
            },
          },
        },
        { person: "p-lt" },
        true,
      );
      expect(altWiederverwendet.grund, `alt wiederverwendet ${mid}`).toMatch(/Mitbestimmung/);
    }

    // Abhängigkeits-Gate (PB-36-03 objektbericht -> posten; PB-36-11 maschinenqual -> anlagen)
    const ohneAbh = synthMandant("m-abh", ["sicherheit", "industrie"], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(["objektbericht", "maschinenqual"]) },
    });
    expect(modulZustand(ohneAbh, "objektbericht")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "objektbericht")).toBe(false);
    expect(modulZustand(ohneAbh, "maschinenqual")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "maschinenqual")).toBe(false);
  });

  it("16×8-Cross-Package-Matrix & Kündigungs-Gate sind unter strikter Tarifdurchsetzung paritätisch", () => {
    for (const pid of AKTIVE_8) {
      const m = synthMandant(`m-mat-${pid}`, [pid], { tarif: "basis" });
      for (const mod of BRANCHENMODULE) {
        const erwartet = mod.pakete.includes(pid);
        const fnNr = MODUL_ZU_FN[mod.id];
        expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, m, fnNr, { stichtag: TAG }), `preise ${pid}/${fnNr}`).toBe(erwartet);
        for (const key of new Set([fnNr, mod.id])) {
          const tErg = pruefeTarifZugriff({ betrieb: m, funktionsNr: key, stichtag: TAG, durchsetzung: "strikt" });
          expect(tErg.erlaubt, `tarif ${pid}/${key}`).toBe(erwartet);
          expect(tErg.status, `status ${pid}/${key}`).toBe(erwartet ? 200 : 403);
          if (!erwartet) expect(tErg.code, `code ${pid}/${key}`).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
        }
      }
      expect(kannMerkmal(m, "sperreGesetz")).toBe(true);
    }

    // Kündigung zum 2027-03 sperrt zum Stichtag 2027-03-10 fail-closed (PAKET_GEKUENDIGT)
    const gek = synthMandant("m-gek", ["klinik"], {
      preisgestaltung: {
        paketKuendigungen: {
          klinik: { bis: "2027-02", zum: "2027-03", von: "Betreiber", datum: "2027-01-10" },
        },
      },
    });
    for (const fnNr of ["M4", "M5", "M6", "M7", "M8", "M9", "K3"]) {
      const res = pruefeTarifZugriff({ betrieb: gek, funktionsNr: fnNr, stichtag: TAG, durchsetzung: "strikt" });
      expect(res.status, `gek ${fnNr}`).toBe(403);
      expect(res.code, `gek ${fnNr}`).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
    }
    expect(TARIF_FUNKTIONS_SCHLUESSEL.K3.aliase).toContain("krankenhaus");
    expect(preisversion(PREISVERSION_1219).pakete.logistik).toBeUndefined();
  });
});

describe("P31-W11 (3): HTTP-Integration, RBAC & Cross-Tenant-Isolation (8xZ5 + PB-36-01..12)", () => {
  let wurzel;
  let laden;
  let schutz;
  let grenzeLesen;
  let grenzeSchreiben;
  let B;
  let daten;
  let hTouren;
  let hLager;
  let hRevier;
  let hWechsel;
  let hDienstmodell;
  let kontoSchreiben;
  let ablageSchluessel;
  let origDurchsetzung;

  const T = {};

  async function sitzung(code, rolle, personId, mandantId, raum, extraKonto = {}) {
    const kObj = {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: extraKonto.betrieb ?? 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
      ...extraKonto,
    };
    await kontoSchreiben(laden(), ablageSchluessel(code), kObj);
    const res = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(res.json?.token, res.text).toBeTruthy();
    return res.json.token;
  }

  beforeAll(async () => {
    origDurchsetzung = process.env.CENTRIC_TARIFDURCHSETZUNG;
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p31w11-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "p31", "w11", "0123456789abcdef"].join("-");
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 100000 };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 100000 };

    daten = (await import("../server/funktionen/daten.mjs")).default;
    hTouren = (await import("../server/funktionen/tourenplan.mjs")).default;
    hLager = (await import("../server/funktionen/lagerwellen.mjs")).default;
    hRevier = (await import("../server/funktionen/revierkontrolle.mjs")).default;
    hWechsel = (await import("../server/funktionen/wechselschicht.mjs")).default;
    ({ dienstmodellBehandeln: hDienstmodell } = await import("../server/funktionen/dienstmodell.mjs"));
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    // Raum 1: Zwei unabhängige Mandanten (m-alpha und m-beta) im SELBEN Raum!
    const mAlpha = synthMandant("m-alpha", [...AKTIVE_8], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(BRANCHENMODULE.map((m) => m.id)) },
      objekte: [{ id: "obj-alpha", name: "Objekt Alpha", posten: [{ id: "po-alpha", name: "Tor Alpha", soll: { F: 1 }, qualifikationen: [] }] }],
      postenPlan: {
        [`malpha-ma1|${TAG_HEUTE}`]: "po-alpha",
        [`malpha-ma2|${TAG_HEUTE}`]: "po-alpha",
      },
      bereichsPlan: {
        [`malpha-ma1|${TAG}`]: "b-malpha",
        [`malpha-ma2|${TAG}`]: "b-malpha",
      },
      funktionsbereiche: [{ id: "fb-alpha", name: "OP Alpha", soll: { F: 1 }, qualifikationen: [] }],
      funktionsPlan: {
        [`malpha-ma1|${TAG}`]: "fb-alpha",
        [`malpha-ma2|${TAG}`]: "fb-alpha",
      },
      bereitschaftStufen: [{ id: "st-bd", name: "BD 1", art: "bereitschaft", faktor: 0.75 }],
      bereitschaft: {
        [`malpha-ma1|${TAG}`]: { stufe: "st-bd", beginn: "18:00", ende: "22:00", inanspruchnahmen: [] },
        [`malpha-ma2|${TAG}`]: { stufe: "st-bd", beginn: "18:00", ende: "22:00", inanspruchnahmen: [] },
      },
      rotationen: {
        [`rot-1|${TAG}`]: { id: "rot-1", personId: "malpha-ma1", art: "einsatz", einheitId: "e2-malpha", von: TAG, bis: "2027-03-15" },
        [`rot-2|${TAG}`]: { id: "rot-2", personId: "malpha-ma2", art: "einsatz", einheitId: "e2-malpha", von: TAG, bis: "2027-03-15" },
      },
      touren: [{ id: "t-alpha", name: "Tour Alpha", gebiet: "Nord", zeitfenster: { von: "06:30", bis: "10:30" }, fahrzeitpufferMinuten: 20, sollbesetzung: 1, pflichtqualifikationen: [] }],
      tourenPlan: { [`malpha-ma1|${TAG}`]: "t-alpha", [`malpha-ma2|${TAG}`]: "t-alpha" },
      reviere: [{ id: "rev-alpha", bezeichnung: "Revier Alpha", kontrollintervallMinuten: 60, sollbesetzung: 1, kontrollpunkte: [{ id: "kp-a", bezeichnung: "Tor A", pflicht: true }], qualifikationen: [] }],
      revierPlan: { [`malpha-ma1|${TAG}`]: "rev-alpha", [`malpha-ma2|${TAG}`]: "rev-alpha" },
      wechselgruppen: [{ id: "wg-alpha", name: "Gruppe Alpha", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI"], sollGruppenstaerke: 2, maxNachtschichtfolge: 2, zielWochenendquote: null }],
      wechselPlan: { [`malpha-ma1|${TAG}`]: { gruppe: "wg-alpha", phase: 0 }, [`malpha-ma2|${TAG}`]: { gruppe: "wg-alpha", phase: 1 } },
    });

    const mBeta = synthMandant("m-beta", ["sicherheit"], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(["posten", "wachbuch", "objektbericht"]) },
      objekte: [{ id: "obj-beta", name: "Objekt Beta", posten: [{ id: "po-beta", name: "Tor Beta", soll: { F: 1 }, qualifikationen: [] }] }],
      postenPlan: { [`mbeta-ma1|${TAG_HEUTE}`]: "po-beta" },
    });

    await B.bestandSchreiben(laden(), "raum-1", { version: 9, mandanten: [mAlpha, mBeta] }, { durch: "Test" });

    T.aLt = await sitzung("P31A-LT01-0001", "leitung", "malpha-lt", "m-alpha", "raum-1", { betrieb: 0 });
    T.aPl = await sitzung("P31A-PL02-0002", "planer", "malpha-pl", "m-alpha", "raum-1", { betrieb: 0 });
    T.aMa1 = await sitzung("P31A-MA03-0003", "mitarbeiter", "malpha-ma1", "m-alpha", "raum-1", { betrieb: 0 });
    T.aMa2 = await sitzung("P31A-MA04-0004", "mitarbeiter", "malpha-ma2", "m-alpha", "raum-1", { betrieb: 0 });
    T.aBr = await sitzung("P31A-BR05-0005", "betriebsrat", "malpha-br", "m-alpha", "raum-1", { betrieb: 0 });
    T.aDemo = await sitzung("P31A-DM06-0006", "leitung", "malpha-lt", "m-alpha", "raum-1", { betrieb: 0, demo: true });
    T.bLt = await sitzung("P31B-LT01-0008", "leitung", "mbeta-lt", "m-beta", "raum-1", { betrieb: 1 });

    // Raum 2: Eingeschränkter Mandant (nur pflege, ohne Sicherheit/Mitbestimmung)
    const mGamma = synthMandant("m-gamma", ["pflege"], {
      einstellungen: { ruhezeit: 11, branchenmodule: { posten: { an: true } } },
      objekte: [{ id: "obj-gamma", name: "Objekt Gamma", posten: [{ id: "po-gamma", name: "Tor Gamma", soll: { F: 1 }, qualifikationen: [] }] }],
      postenPlan: { [`mgamma-ma1|${TAG_HEUTE}`]: "po-gamma" },
    });
    await B.bestandSchreiben(laden(), "raum-2", { version: 9, mandanten: [mGamma] }, { durch: "Test" });
    T.gLt = await sitzung("P31G-LT01-0009", "leitung", "mgamma-lt", "m-gamma", "raum-2", { betrieb: 0 });
    T.gMa1 = await sitzung("P31G-MA02-0010", "mitarbeiter", "mgamma-ma1", "m-gamma", "raum-2", { betrieb: 0 });
  }, 60000);

  afterEach(() => {
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
  });

  afterAll(async () => {
    if (origDurchsetzung === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    else process.env.CENTRIC_TARIFDURCHSETZUNG = origDurchsetzung;
    schutz.GRENZEN.lesen = grenzeLesen;
    schutz.GRENZEN.schreiben = grenzeSchreiben;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("PB-36-02 (Wachbuch) & PB-36-03 (Objektbericht): Rollen, Tarif, Mitbestimmung & Cross-Tenant-Isolation", async () => {
    // Unangemeldet / Demo / Betriebsrat / nicht eingeteilt -> 401/403
    expect((await anfrage(daten, "/api/wachbuch", { methode: "POST", rumpf: {} })).status).toBe(401);
    expect((await anfrage(daten, "/api/wachbuch", { methode: "POST", token: T.aDemo, rumpf: { objektId: "obj-alpha", datum: TAG_HEUTE, uhrzeit: "07:00", art: "hinweis", text: "Demo" } })).status).toBe(403);
    expect((await anfrage(daten, "/api/wachbuch", { methode: "POST", token: T.aBr, rumpf: { objektId: "obj-alpha", datum: TAG_HEUTE, uhrzeit: "07:00", art: "hinweis", text: "BR" } })).status).toBe(403);
    expect((await anfrage(daten, "/api/wachbuch", { methode: "POST", token: T.aLt, rumpf: { objektId: "obj-alpha", datum: TAG_HEUTE, uhrzeit: "07:00", art: "hinweis", text: "Nicht eingeteilt" } })).status).toBe(403);

    // Serverfelder im Rumpf -> 400 WB.SERVERFELD
    const srvFeld = await anfrage(daten, "/api/wachbuch", {
      methode: "POST",
      token: T.aMa1,
      rumpf: { objektId: "obj-alpha", datum: TAG_HEUTE, uhrzeit: "07:00", art: "kontrollgang", text: "Test", vonId: "malpha-lt" },
    });
    expect(srvFeld.status).toBe(400);
    expect(srvFeld.json.code).toBe(WB.SERVERFELD);

    // Fremdes Objekt von Mandant Beta im SELBEN Raum -> 422 (kein Cross-Tenant-Schreibzugriff)
    const crossObj = await anfrage(daten, "/api/wachbuch", {
      methode: "POST",
      token: T.aMa1,
      rumpf: { objektId: "obj-beta", datum: TAG_HEUTE, uhrzeit: "07:10", art: "kontrollgang", text: "Cross-Tenant" },
    });
    expect(crossObj.status).toBe(422);
    expect(crossObj.json.code).toBe(WB.FORM);

    // Mandant Gamma ohne Paket Sicherheit/Werk- & Objektschutz unter striktem Tarifgate -> 403 PAKET_NICHT_GEBUCHT
    const noPkgWb = await anfrage(daten, "/api/wachbuch", {
      methode: "POST",
      token: T.gMa1,
      rumpf: { objektId: "obj-gamma", datum: TAG_HEUTE, uhrzeit: "07:10", art: "kontrollgang", text: "Kein Paket" },
    });
    expect(noPkgWb.status).toBe(403);
    expect(noPkgWb.json.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);

    // Gültiger Eintrag auf m-alpha landet nur bei m-alpha (m-beta bleibt sauber), Server setzt vonId
    const okWb = await anfrage(daten, "/api/wachbuch", {
      methode: "POST",
      token: T.aMa1,
      rumpf: { objektId: "obj-alpha", datum: TAG_HEUTE, uhrzeit: "07:20", art: "kontrollgang", text: "Synthetischer Alpha-Rundgang" },
    });
    expect(okWb.status, okWb.text).toBe(200);
    expect(okWb.json.eintrag.vonId).toBe("malpha-ma1");
    expect(typeof okWb.json.eintrag.erfasst).toBe("string");

    const raumNach = (await B.bestandLesen(laden(), "raum-1")).bestand;
    const alphaNach = raumNach.mandanten.find((m) => m.id === "m-alpha");
    const betaNach = raumNach.mandanten.find((m) => m.id === "m-beta");
    expect(Object.keys(alphaNach.wachbuch || {})).toHaveLength(1);
    expect(Object.keys(betaNach.wachbuch || {})).toHaveLength(0);

    // PB-36-03 Objektbericht: Rollen-, Sicherungs-, Tarif- und Cross-Tenant-Schutz
    expect((await anfrage(daten, `/api/objektbericht?objekt=obj-alpha&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`)).status).toBe(401);
    expect((await anfrage(daten, `/api/objektbericht?objekt=obj-alpha&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`, { token: T.aMa1 })).status).toBe(403);
    expect((await anfrage(daten, `/api/objektbericht?objekt=obj-alpha&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`, { token: T.aBr })).status).toBe(403);
    expect((await anfrage(daten, `/api/objektbericht?objekt=obj-gamma&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`, { token: T.gLt })).status).toBe(403);

    // Cross-Tenant: Leitung Alpha fragt Objekt Beta (im selben Raum!) ab -> 404 OB.OBJEKT
    const crossOb = await anfrage(daten, `/api/objektbericht?objekt=obj-beta&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`, { token: T.aLt });
    expect(crossOb.status).toBe(404);
    expect(crossOb.json.code).toBe(OB.OBJEKT);

    // Gültiger Objektbericht Alpha (JSON + CSV) ohne Klarnamen/Wachbuchtext
    const okOb = await anfrage(daten, `/api/objektbericht?objekt=obj-alpha&von=${TAG_HEUTE}&bis=${TAG_HEUTE}`, { token: T.aPl });
    expect(okOb.status, okOb.text).toBe(200);
    expect(okOb.text).not.toContain("Synthetischer Alpha-Rundgang");
    expect(okOb.text).not.toContain("Muster");
    const okCsv = await anfrage(daten, `/api/objektbericht?objekt=obj-alpha&von=${TAG_HEUTE}&bis=${TAG_HEUTE}&format=csv`, { token: T.aLt });
    expect(okCsv.status, okCsv.text).toBe(200);
    expect(okCsv.json.csv.inhalt).toContain("Objekt Alpha");
  });

  it("PUT/GET /api/bestand: Vertragsfeld pakete, branchenmoduleZusammen (PB-36-01..12) & Sicht-Datenminimierung", async () => {
    // 1. GET /api/bestand: Mitarbeiter sieht nur eigene Modul-Einträge; Betriebsrat sieht keine Personenpläne
    const gMa1 = await anfrage(daten, "/api/bestand", { token: T.aMa1 });
    expect(gMa1.status).toBe(200);
    expect(gMa1.json.bestand.mandanten).toHaveLength(1);
    expect(gMa1.json.bestand.mandanten[0].id).toBe("m-alpha");
    const mMa1 = gMa1.json.bestand.mandanten[0];
    for (const feld of ["postenPlan", "bereichsPlan", "funktionsPlan", "bereitschaft", "tourenPlan", "revierPlan", "wechselPlan"]) {
      expect(mMa1[feld]?.[`malpha-ma1|${TAG}`] || mMa1[feld]?.[`malpha-ma1|${TAG_HEUTE}`], `eigen ${feld}`).toBeDefined();
      expect(mMa1[feld]?.[`malpha-ma2|${TAG}`] || mMa1[feld]?.[`malpha-ma2|${TAG_HEUTE}`], `fremd ${feld}`).toBeUndefined();
    }
    expect(mMa1.rotationen?.[`rot-1|${TAG}`]).toBeDefined();
    expect(mMa1.rotationen?.[`rot-2|${TAG}`]).toBeUndefined();
    expect(Object.keys(mMa1.wachbuch || {})).toHaveLength(1);

    const gBr = await anfrage(daten, "/api/bestand", { token: T.aBr });
    expect(gBr.status).toBe(200);
    const mBr = gBr.json.bestand.mandanten[0];
    for (const feld of ["postenPlan", "bereichsPlan", "tourenPlan", "revierPlan", "wechselPlan"]) {
      expect(mBr[feld], `BR WEG leer ${feld}`).toEqual({});
    }
    for (const feld of ["touren", "lagerbereiche", "reviere", "wechselgruppen"]) {
      const wert = mBr[feld];
      expect(wert === undefined || (Array.isArray(wert) && wert.length === 0), `BR WEG leer-liste ${feld}`).toBe(true);
    }
    for (const feld of ["funktionsPlan", "bereitschaft", "rotationen", "wachbuch"]) {
      expect(mBr[feld], `BR WEG ${feld}`).toBeUndefined();
    }

    // 2. Planer darf Modulschalter / Regelwerte nicht ändern (wird verworfen, altE bleibt)
    const gPl = await anfrage(daten, "/api/bestand", { token: T.aPl });
    const bPl = kopie(gPl.json.bestand);
    bPl.mandanten[0].einstellungen.branchenmodule.posten = { an: false };
    bPl.mandanten[0].einstellungen.regelwerte = {
      "POSTEN-BESETZUNG-01": {
        pruefstatus: "geprueft",
        stufe: "achtung",
        quelle: "Tarif",
        fundstelle: "§ 1",
        version: "1",
        gueltigAb: "2026-01-01",
      },
    };
    await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.aPl, rumpf: { bestand: bPl, etag: gPl.json.etag } });
    const nachPl = (await B.bestandLesen(laden(), "raum-1")).bestand.mandanten.find((m) => m.id === "m-alpha");
    expect(nachPl.einstellungen.branchenmodule.posten.an).toBe(true);
    expect(nachPl.einstellungen.regelwerte).toBeUndefined();

    // 3. Leitung darf eigenes Vertragsfeld `pakete` nicht erweitern & ungebuchte Module / Regelwerte nicht einschalten
    const gGamma = await anfrage(daten, "/api/bestand", { token: T.gLt });
    const bGamma = kopie(gGamma.json.bestand);
    bGamma.mandanten[0].pakete = ["pflege", "klinik", "industrie"];
    const putPak = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.gLt, rumpf: { bestand: bGamma, etag: gGamma.json.etag } });
    expect(putPak.status).toBe(200);
    const gammaNach = (await B.bestandLesen(laden(), "raum-2")).bestand.mandanten[0];
    expect(gammaNach.pakete).toEqual(["pflege"]);

    const gGamma2 = await anfrage(daten, "/api/bestand", { token: T.gLt });
    const bGammaMod = kopie(gGamma2.json.bestand);
    bGammaMod.mandanten[0].einstellungen.branchenmodule.anlagen = { an: true };
    const putUngebucht = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.gLt, rumpf: { bestand: bGammaMod, etag: gGamma2.json.etag } });
    expect(putUngebucht.status).toBe(403);

    const bGammaRegel = kopie(gGamma2.json.bestand);
    bGammaRegel.mandanten[0].einstellungen.regelwerte = {
      "ANLAGEN-BESETZUNG-01": {
        pruefstatus: "geprueft",
        stufe: "achtung",
        quelle: "Betrieb",
        fundstelle: "BV 1",
        version: "1",
        gueltigAb: "2026-01-01",
      },
    };
    const putRegel = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.gLt, rumpf: { bestand: bGammaRegel, etag: gGamma2.json.etag } });
    expect(putRegel.status).toBe(403);
    expect(putRegel.json.code).toBe(MODUL_WIRKT_NICHT_CODE);

    // 4. Cross-Tenant: Leitung Alpha kann über PUT /api/bestand Mandant Beta nicht manipulieren
    const gAlpha = await anfrage(daten, "/api/bestand", { token: T.aLt });
    expect(gAlpha.json.bestand.mandanten).toHaveLength(1);
    const bCross = kopie(gAlpha.json.bestand);
    bCross.mandanten.push(synthMandant("m-beta", ["klinik"], { name: "Gekapert" }));
    await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.aLt, rumpf: { bestand: bCross, etag: gAlpha.json.etag } });
    const betaUnberuehrt = (await B.bestandLesen(laden(), "raum-1")).bestand.mandanten.find((m) => m.id === "m-beta");
    expect(betaUnberuehrt.name).toBe("Mandant m-beta");
    expect(betaUnberuehrt.pakete).toEqual(["sicherheit"]);
  });

  it("4 BE-12-Endpunkte & /api/dienstmodell/* (12.05 / PB-36-12): Cross-Tenant-, CSRF-, Demo- & RBAC-Isolation", async () => {
    const endpunkte = [
      [hTouren, "/api/tourenplan", { tag: TAG, tourenPlan: {} }],
      [hLager, "/api/lagerwellen", { tag: TAG, wellenPlan: {} }],
      [hRevier, "/api/revierkontrolle", { tag: TAG, revierPlan: {} }],
      [hWechsel, "/api/wechselschicht", { tag: TAG, wechselPlan: {} }],
    ];

    for (const [handler, pfad, body] of endpunkte) {
      // Unangemeldet 401
      expect((await anfrage(handler, `${pfad}?tag=${TAG}`)).status, `401 ${pfad}`).toBe(401);
      // Demo-Sitzung 403
      expect((await anfrage(handler, `${pfad}?tag=${TAG}`, { token: T.aDemo })).status, `demo ${pfad}`).toBe(403);
      // Fremde CSRF-Herkunft bei POST -> 403
      expect((await anfrage(handler, pfad, { methode: "POST", token: T.aLt, rumpf: body, origin: "https://fremd.example" })).status, `csrf ${pfad}`).toBe(403);
      // Mitarbeiter POST -> 403
      expect((await anfrage(handler, pfad, { methode: "POST", token: T.aMa1, rumpf: body })).status, `ma post ${pfad}`).toBe(403);
      // Betriebsrat POST -> 403
      expect((await anfrage(handler, pfad, { methode: "POST", token: T.aBr, rumpf: body })).status, `br post ${pfad}`).toBe(403);
      // Cross-Tenant im SELBEN Raum (Alpha fragt mandantId=m-beta ab) -> 404
      expect((await anfrage(handler, `${pfad}?tag=${TAG}&mandantId=m-beta`, { token: T.aLt })).status, `cross same-room ${pfad}`).toBe(404);
      // Cross-Tenant raumübergreifend (Alpha fragt mandantId=m-gamma ab) -> 404
      expect((await anfrage(handler, `${pfad}?tag=${TAG}&mandantId=m-gamma`, { token: T.aLt })).status, `cross other-room ${pfad}`).toBe(404);
      // Fremd-Mandant Beta (hat nur sicherheit) erhält 404 auf alle 4 BE-12-Endpunkte
      expect((await anfrage(handler, `${pfad}?tag=${TAG}`, { token: T.bLt })).status, `beta inactive ${pfad}`).toBe(404);
    }

    // PB-36-12 / 12.05 Dienstmodellanalyse: Demo/MA/BR -> 403, Planer keine Übernahme-Vorschau, Cross-Tenant abgewiesen
    expect((await anfrage(hDienstmodell, "/api/dienstmodell/vergleichen", { methode: "POST", rumpf: {} })).status).toBe(401);
    expect((await anfrage(hDienstmodell, "/api/dienstmodell/vergleichen", { methode: "POST", token: T.aDemo, rumpf: {} })).status).toBe(403);
    expect((await anfrage(hDienstmodell, "/api/dienstmodell/vergleichen", { methode: "POST", token: T.aMa1, rumpf: {} })).status).toBe(403);
    expect((await anfrage(hDienstmodell, "/api/dienstmodell/vergleichen", { methode: "POST", token: T.aBr, rumpf: {} })).status).toBe(403);
    expect((await anfrage(hDienstmodell, "/api/dienstmodell/uebernehmen-vorschau", { methode: "POST", token: T.aPl, rumpf: {} })).status).toBe(403);
    const dmCross = await anfrage(hDienstmodell, "/api/dienstmodell/vergleichen", {
      methode: "POST",
      token: T.aLt,
      rumpf: { mandantId: "m-beta" },
    });
    expect([403, 404]).toContain(dmCross.status);
  });
});
