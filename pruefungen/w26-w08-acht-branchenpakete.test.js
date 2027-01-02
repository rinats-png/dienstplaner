/* ==========================================================================
   W26-W08 — Acht aktive Branchenpakete (Z5): End-to-End-Abnahme & Parität

   Ziel-IDs: 60, 10.03, 11.03, 16.02, 16.03, PB-36-01..12

   Prüft:
     1. Alle 8 aktiven Branchenpakete stehen auf Zustand 5 (buchbar) in
        PAKET_FREIGABEN und PAKETE; die 13 zurückgestellten BE-12-Pakete (Z1,
        inkl. freizeit_sport) bleiben strikt geschlossen (Zustand 1, nicht buchbar).
     2. Alle 16 Branchenmodule (12 Kern + 4 BE-12) bestehen Registry-, Status-,
        Katalog- und Oberflächenverträge inkl. Mitbestimmungs- und
        Abhängigkeits-Gates (fail-closed) sowie Sicht-/Ausnahmeweg-Anbindung.
     3. Tarifzuordnung (klinik enthält pflege ohne Doppelberechnung) und
        16×8-Parität zwischen BRANCHENMODULE, preise.mjs
        (funktionErlaubtFuerBetrieb) und tarifzugriff.mjs (pruefeTarifZugriff
        im strikten Modus), inkl. Paketgrenzen und Kündigungs-Gate.
     4. Echte Backend-Persistenz (Wegwerf-Dateispeicher, arbeitssitzung, HTTP):
        - Kernpakete (sicherheit, pflege, klinik, industrie) via PUT/GET
          /api/bestand, POST /api/wachbuch (auch mit werk_objektschutz unter
          CENTRIC_TARIFDURCHSETZUNG=strikt -> M2/M3!), GET /api/objektbericht.
        - 4 BE-12-Pakete via /api/tourenplan, /api/lagerwellen,
          /api/revierkontrolle, /api/wechselschicht (200/401/403/404/422,
          Stand-Fortschritt, Rollentrennung leitung/planer/mitarbeiter/betriebsrat).
        - branchenBefunde: ausschließlich art:"branche", stufe:"hinweis" aktiv,
          [] inaktiv.
     5. UI-Bedienbarkeit & RBAC-Trennung über MODUL_OBERFLAECHEN (16 Ansichten)
        inkl. W08-Fix WechselschichtAnsicht (darfGruppen vs. kannSchreiben).

   Ausschließlich synthetische Testdaten, kein Netz, keine Produktionsberührung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BRANCHENMODULE,
  modulAktiv,
  modulGebucht,
  modulVon,
  modulZustand,
  branchenmoduleZusammen,
  moduleinstellungenVerwerfen,
  pruefeModulRegistry,
  pruefeModulStatus,
} from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  paketBuchbar,
  paketZustand,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { PAKETE, kannMerkmal } from "../server/lib/paketliste.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { branchenBefunde, modulAktivSatz } from "../server/lib/branchenbefunde.mjs";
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
import { bereitschaftAnrechnung } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { einheitAm as rotationEinheitAm } from "../server/lib/modul-rotation.mjs";
import { paketkosten } from "../src/stufen.js";
import { MODUL_OBERFLAECHEN, pruefeOberflaechen } from "../src/module/index.js";
import { WechselschichtAnsicht } from "../src/module/WechselschichtAnsicht.jsx";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { datensatzObjektText } from "../src/module/ausnahmeweg.js";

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

const ZURUECKGESTELLT_13_Z1 = [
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

const MITBESTIMMUNG_3 = ["wachbuch", "objektbericht", "revierkontrolle"];

const MODUL_ZU_FUNKTION = Object.freeze({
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
const TAG_WB = heuteBerlin();
const DA_FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 0.5, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } };
const DA_GETEILT = {
  id: "GD",
  name: "Geteilt",
  start: "06:00",
  ende: "10:00",
  pause: 0,
  zweiterAbschnitt: { start: "14:00", ende: "18:00" },
  mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
};

const TOUREN = [
  { id: "t-nord", name: "Frühtour Nord", gebiet: "Nord", zeitfenster: { von: "06:30", bis: "10:30" }, fahrzeitpufferMinuten: 20, sollbesetzung: 2, pflichtqualifikationen: ["q-fk"] },
];
const LAGERBEREICHE = [
  {
    id: "lb-1",
    name: "Tor Nord",
    rampen: 1,
    nachweise: [],
    wellen: [
      { id: "w-1", name: "Welle 1", von: "07:00", bis: "10:00", soll: 2, qualifikationen: ["q-stapler"], spitzenlast: false },
      { id: "w-2", name: "Welle 2", von: "08:00", bis: "11:00", soll: 1, qualifikationen: [], spitzenlast: true },
    ],
  },
];
const REVIERE = [
  { id: "rev-1", bezeichnung: "Werk Nord", kontrollintervallMinuten: 60, sollbesetzung: 2, kontrollpunkte: [{ id: "kp-1", bezeichnung: "Tor 1", pflicht: true }], qualifikationen: ["brandschutzhelfer"] },
];
const WECHSELGRUPPEN = [
  { id: "wg-a", name: "Gruppe A", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "F", "S", "S", "N", "N", "FREI", "FREI"], sollGruppenstaerke: 3, maxNachtschichtfolge: 2, zielWochenendquote: null },
];
const OBJEKTE = [
  { id: "obj-nord", name: "Objekt Nord", posten: [{ id: "po-tor", name: "Tor Nord", soll: { F: 2 }, qualifikationen: [] }] },
];

const kopie = (x) => JSON.parse(JSON.stringify(x));

function synthBetrieb(id, pakete, extra = {}) {
  return {
    id,
    name: `Synthetik Betrieb ${id}`,
    branche: "sicherheit",
    status: "aktiv",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    preisversionZustimmungen: [],
    pakete,
    paketZustimmungen: [],
    preisgestaltung: {},
    einheiten: [
      { id: "e1", name: "Einheit 1", bereiche: [{ id: "b-nord", name: "Nord", soll: { F: 1 } }] },
      { id: "e2", name: "Einheit 2" },
    ],
    dienstarten: [DA_FRUEH, DA_GETEILT],
    qualifikationen: [
      { id: "q-fk", name: "Fachkraft", fachkraft: true },
      { id: "q-stapler", name: "Stapler" },
    ],
    personen: [
      { id: "p-lt", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "p-pl", vorname: "Pia", nachname: "Planung", rolle: "planer", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "p-ma", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "p-br", vorname: "Bea", nachname: "Betriebsrat", rolle: "betriebsrat", status: "aktiv", einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
    ],
    abweichungen: { [`p-ma|${TAG_WB}`]: "F", [`p-ma|${TAG}`]: "F" },
    einstempeln: {},
    erfassung: {},
    anfragen: [],
    nachrichten: [],
    abwesenheiten: [],
    einstellungen: { ruhezeit: 11, branchenmodule: {} },
    ...extra,
  };
}

function modulKonfig(ids) {
  const mitbSet = new Set(MITBESTIMMUNG_3);
  return Object.fromEntries(ids.map((id) => [
    id,
    mitbSet.has(id)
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
      : { an: true, geaendertAm: "2026-12-20T08:00:00.000Z", eingeschaltetAm: "2026-12-20T08:00:00.000Z" },
  ]));
}

const anfrage = async (handler, pfad, { methode = "GET", token, rumpf } = {}) => {
  const headers = { origin: ORI, host: "centric.test" };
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

describe("W08 (1): 8/8 aktive Branchenpakete auf Z5, 13 zurückgestellte Z1-Pakete gesperrt", () => {
  it("alle 8 aktiven Pakete sind Zustand 5, buchbar und in PAKETE/PAKET_MERKMALE vollständig", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...AKTIVE_8].sort());
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    const v27 = preisversion(PREISVERSION_2027);

    for (const pid of AKTIVE_8) {
      expect(paketZustand(pid), pid).toBe(5);
      expect(paketBuchbar(pid), pid).toBe(true);
      expect(PAKETE.find((p) => p.id === pid)?.zustand, `PAKETE.${pid}`).toBe(5);
      expect(PAKETE.find((p) => p.id === pid)?.buchbar, `PAKETE.${pid}`).toBe(true);
      expect(Object.hasOwn(v27.pakete, pid), `v27.pakete.${pid}`).toBe(true);
      expect(Array.isArray(PAKET_MERKMALE[pid]), `PAKET_MERKMALE.${pid}`).toBe(true);
      for (const mod of BRANCHENMODULE.filter((m) => m.pakete.includes(pid))) {
        expect(PAKET_MERKMALE[pid], `${pid} -> ${mod.id}`).toContain(mod.merkmal);
      }
    }
    expect(v27.pakete.ambulante_pflege).toBe(49);
    expect(v27.pakete.logistik).toBe(99);
    expect(v27.pakete.werk_objektschutz).toBe(99);
    expect(v27.pakete.komplexe_wechselschicht).toBe(99);
  });

  it("alle 13 zurückgestellten BE-12-Pakete (Z1, inkl. freizeit_sport) bleiben unverändert gesperrt", () => {
    const v27 = preisversion(PREISVERSION_2027);
    const z1 = Object.keys(v27.pakete).filter((id) => paketZustand(id) === 1);
    expect(z1.sort()).toEqual([...ZURUECKGESTELLT_13_Z1].sort());

    for (const id of ZURUECKGESTELLT_13_Z1) {
      expect(paketZustand(id), id).toBe(1);
      expect(paketBuchbar(id), id).toBe(false);
      expect(Object.hasOwn(PAKET_FREIGABEN, id), `PAKET_FREIGABEN.${id}`).toBe(false);
      expect(Object.hasOwn(PAKET_MERKMALE, id), `PAKET_MERKMALE.${id}`).toBe(false);
      expect(BRANCHENMODULE.some((m) => m.pakete.includes(id)), `BRANCHENMODULE.${id}`).toBe(false);
    }
  });
});

describe("W08 (2): 16 Branchenmodule — Verträge, Gates, Katalog & Ausnahmeweg", () => {
  it("Registry, Status, Branchenkatalog und MODUL_OBERFLAECHEN sind befundfrei", () => {
    expect(BRANCHENMODULE).toHaveLength(16);
    expect(pruefeModulRegistry()).toEqual([]);
    expect(pruefeModulStatus()).toEqual([]);
    expect(pruefeBranchenkatalog()).toEqual([]);
    expect(pruefeOberflaechen()).toEqual([]);

    for (const r of REGELN_BRANCHEN) {
      expect(r.pruefstatus, r.id).toBe("provisional");
      expect(r.hoechsteStufe, r.id).toBe("hinweis");
    }
    for (const mod of BRANCHENMODULE) {
      expect(mod.status, mod.id).toBe("vorlaeufig");
      expect(MODUL_OBERFLAECHEN.some((o) => o.modul === mod.id), `UI ${mod.id}`).toBe(true);
      if (mod.datenfelder.length > 0) {
        expect(mod.ausnahmeUi, `ausnahmeUi ${mod.id}`).toBe(true);
      }
    }
  });

  it("Mitbestimmung (3 Module) und Abhängigkeiten (2 Module) wirken fail-closed", () => {
    expect(BRANCHENMODULE.filter((m) => m.mitbestimmung).map((m) => m.id).sort()).toEqual([...MITBESTIMMUNG_3].sort());
    const basis = synthBetrieb("m-gate", AKTIVE_8);
    for (const id of MITBESTIMMUNG_3) {
      const erg = branchenmoduleZusammen(
        basis,
        { ...basis, einstellungen: { ...basis.einstellungen, branchenmodule: { [id]: { an: true } } } },
        { person: "p-lt" },
        true,
      );
      expect(erg.grund, id).toMatch(/Mitbestimmung/);
    }
    const ohneAbh = synthBetrieb("m-abh", ["sicherheit", "industrie"], {
      einstellungen: { branchenmodule: modulKonfig(["objektbericht", "maschinenqual"]) },
    });
    expect(modulZustand(ohneAbh, "objektbericht")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "objektbericht")).toBe(false);
    expect(modulZustand(ohneAbh, "maschinenqual")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(ohneAbh, "maschinenqual")).toBe(false);

    const verworfen = moduleinstellungenVerwerfen(synthBetrieb("m-clean", AKTIVE_8, {
      touren: TOUREN,
      tourenPlan: { [`p-ma|${TAG}`]: "t-nord" },
      reviere: REVIERE,
      revierPlan: { [`p-ma|${TAG}`]: "rev-1" },
    }));
    expect(verworfen.touren).toBeUndefined();
    expect(verworfen.tourenPlan).toBeUndefined();
    expect(verworfen.reviere).toBeUndefined();
    expect(verworfen.revierPlan).toBeUndefined();
  });
});

describe("W08 (3): Tarifzuordnung (klinik enthält pflege) & 16×8-Parität", () => {
  it("klinik enthält pflege ohne Doppelberechnung (2026-12-19 & 2026-12-21, Server + Rechner)", () => {
    for (const x of PAKET_MERKMALE.pflege) {
      expect(PAKET_MERKMALE.klinik, x).toContain(x);
      expect(kannMerkmal({ pakete: ["klinik"] }, x), `kannMerkmal ${x}`).toBe(true);
    }
    for (const mod of BRANCHENMODULE.filter((m) => m.pakete.includes("pflege"))) {
      expect(modulGebucht({ pakete: ["klinik"] }, mod.id), mod.id).toBe(true);
    }

    const r19Allein = preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik"] });
    const r19Beide = preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik", "pflege"] });
    expect(r19Beide.gesamt).toBe(r19Allein.gesamt);

    const r27Allein = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik"] });
    const r27Beide = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik", "pflege"] });
    expect(r27Beide.gesamt).toBe(r27Allein.gesamt);
    expect(r27Beide.posten.find((p) => p.art === "paket" && p.id === "pflege")).toMatchObject({ betrag: 0 });

    const rEnt = preisRechnen(PREISVERSION_2027, { tarif: "enterprise", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik", "sicherheit", "industrie"] });
    const paketPosten = Object.fromEntries(rEnt.posten.filter((p) => p.art === "paket").map((p) => [p.id, p]));
    expect(paketPosten.pflege.betrag).toBe(0);
    expect(paketPosten.pflege.status).toMatch(/enthalten/);

    const appRechner = paketkosten(["klinik", "pflege", "industrie"], 1, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_1219);
    const appOhne = paketkosten(["klinik", "industrie"], 1, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_1219);
    expect(appRechner.summe).toBe(appOhne.summe);
    expect(appRechner.enthalten.map((x) => x.id)).toEqual(["pflege"]);
  });

  it("16×8-Matrix: preise.mjs und tarifzugriff.mjs (strikt) stimmen mit BRANCHENMODULE überein", () => {
    for (const pid of AKTIVE_8) {
      const b = synthBetrieb(`m-${pid}`, [pid], { tarif: "basis" });
      for (const mod of BRANCHENMODULE) {
        const erwartet = mod.pakete.includes(pid);
        const fnNr = MODUL_ZU_FUNKTION[mod.id];
        expect(fnNr, `Mapping fehlt für ${mod.id}`).toBeTruthy();

        const pErg = funktionErlaubtFuerBetrieb(PREISVERSION_2027, b, fnNr, { stichtag: TAG });
        expect(pErg, `preise ${pid}/${fnNr}`).toBe(erwartet);

        for (const schluessel of new Set([fnNr, mod.id])) {
          const tErg = pruefeTarifZugriff({ betrieb: b, funktionsNr: schluessel, stichtag: TAG, durchsetzung: "strikt" });
          expect(tErg.erlaubt, `tarifzugriff ${pid}/${schluessel}`).toBe(erwartet);
          expect(tErg.status, `status ${pid}/${schluessel}`).toBe(erwartet ? 200 : 403);
          if (!erwartet) expect(tErg.code, `code ${pid}/${schluessel}`).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
        }
      }
    }

    // Paketgrenzen für K1..K4 und M4 bleiben strikt getrennt
    expect(TARIF_FUNKTIONS_SCHLUESSEL.K2.aliase).not.toContain("ambulante_pflege");
    for (const [pid, gesperrt] of [
      ["ambulante_pflege", ["K2", "M4", "bereichsplan"]],
      ["werk_objektschutz", ["K1", "revier-fremd"]],
      ["logistik", ["K4"]],
      ["komplexe_wechselschicht", ["K3", "M8", "funktionsdienst"]],
    ]) {
      const b = synthBetrieb(`m-iso-${pid}`, [pid], { tarif: "enterprise" });
      for (const nr of gesperrt) {
        const tErg = pruefeTarifZugriff({ betrieb: b, funktionsNr: nr, stichtag: TAG, durchsetzung: "strikt" });
        expect(tErg.erlaubt, `${pid} darf nicht ${nr}`).toBe(false);
        expect(tErg.status).toBe(403);
      }
    }

    // Enterprise/Corporate/Individual ohne gebuchtes Paket bleiben 403 PAKET_NICHT_GEBUCHT
    for (const tarif of ["enterprise", "corporate", "individual"]) {
      const leer = synthBetrieb(`m-leer-${tarif}`, [], { tarif });
      for (const fnNr of ["M1", "M2", "M3", "M5", "M6", "M7", "M9", "M10", "M11", "M12", "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]) {
        const r = pruefeTarifZugriff({ betrieb: leer, funktionsNr: fnNr, stichtag: TAG, durchsetzung: "strikt" });
        expect(r.status, `${tarif}/${fnNr}`).toBe(403);
        expect(r.code, `${tarif}/${fnNr}`).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
      }
    }

    // Gekündigtes Paket sperrt auch gemeinsam genutzte Module (PAKET_GEKUENDIGT)
    const gekuendigt = synthBetrieb("m-kuend", ["werk_objektschutz"], {
      preisgestaltung: {
        paketKuendigungen: {
          werk_objektschutz: { bis: "2027-02", zum: "2027-03", von: "Betreiber", datum: "2027-01-15" },
        },
      },
    });
    for (const fnNr of ["M1", "posten", "M2", "wachbuch", "M3", "objektbericht", "revierkontrolle"]) {
      const r = pruefeTarifZugriff({ betrieb: gekuendigt, funktionsNr: fnNr, stichtag: TAG, durchsetzung: "strikt" });
      expect(r.status, `kuend/${fnNr}`).toBe(403);
      expect(r.code, `kuend/${fnNr}`).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
    }

    // Altversion 2026-12-19: klinik enthält pflege, kennt werk_objektschutz aber nicht
    const altKlinik = synthBetrieb("m-alt-kl", ["klinik"], { preisversion: PREISVERSION_1219 });
    expect(pruefeTarifZugriff({ betrieb: altKlinik, funktionsNr: "M4", stichtag: TAG, durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: altKlinik, funktionsNr: "M5", stichtag: TAG, durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: altKlinik, funktionsNr: "K2", stichtag: TAG, durchsetzung: "strikt" }).status).toBe(200);
    const altWerk = synthBetrieb("m-alt-wk", ["werk_objektschutz"], { preisversion: PREISVERSION_1219 });
    expect(pruefeTarifZugriff({ betrieb: altWerk, funktionsNr: "M1", stichtag: TAG, durchsetzung: "strikt" }).status).toBe(403);
  });
});

describe("W08 (4): E2E-HTTP-Persistenz & RBAC für alle 8 aktiven Z5-Pakete", () => {
  let wurzel, laden, schutz, grenzeLesen, grenzeSchreiben, B, daten;
  let hTouren, hLager, hRevier, hWechsel;
  let kontoSchreiben, ablageSchluessel;
  let origDurchsetzung;
  const T = {};

  async function sitzung(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`,
      bestand: raum,
      rolle,
      person: personId,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const res = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(res.json?.token, res.text).toBeTruthy();
    return res.json.token;
  }

  beforeAll(async () => {
    origDurchsetzung = process.env.CENTRIC_TARIFDURCHSETZUNG;
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w08-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w08-test-0123456789abcdef";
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
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    // Raum 1: Alle 4 BE-12-Pakete + alle 4 Kernpakete (Z5 aktiv)
    const voll = synthBetrieb("m-w08-voll", AKTIVE_8, {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(BRANCHENMODULE.map((m) => m.id)) },
      objekte: OBJEKTE,
      postenPlan: { [`p-ma|${TAG_WB}`]: "po-tor" },
    });
    await B.bestandSchreiben(laden(), "w08-voll", { version: 9, mandanten: [voll] }, { durch: "Test" });
    T.lt = await sitzung("W081-LLLL-0001", "leitung", "p-lt", "m-w08-voll", "w08-voll");
    T.pl = await sitzung("W082-PPPP-0002", "planer", "p-pl", "m-w08-voll", "w08-voll");
    T.ma = await sitzung("W083-MMMM-0003", "mitarbeiter", "p-ma", "m-w08-voll", "w08-voll");
    T.br = await sitzung("W084-BBBB-0004", "betriebsrat", "p-br", "m-w08-voll", "w08-voll");

    // Raum 2: Nur werk_objektschutz (beweist M2 POST /api/wachbuch & M3 GET /api/objektbericht unter striktem Tarifgate)
    const nurWerk = synthBetrieb("m-w08-werk", ["werk_objektschutz"], {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(["posten", "wachbuch", "objektbericht", "revierkontrolle"]) },
      objekte: OBJEKTE,
      postenPlan: { [`p-ma|${TAG_WB}`]: "po-tor" },
    });
    await B.bestandSchreiben(laden(), "w08-werk", { version: 9, mandanten: [nurWerk] }, { durch: "Test" });
    T.wkLt = await sitzung("W085-WKLT-0005", "leitung", "p-lt", "m-w08-werk", "w08-werk");
    T.wkMa = await sitzung("W086-WKMA-0006", "mitarbeiter", "p-ma", "m-w08-werk", "w08-werk");

    // Raum 3: Inaktive Module (keine Pakete, keine Mitbestimmung)
    const inaktiv = synthBetrieb("m-w08-off", []);
    await B.bestandSchreiben(laden(), "w08-off", { version: 9, mandanten: [inaktiv] }, { durch: "Test" });
    T.offLt = await sitzung("W087-OFLT-0007", "leitung", "p-lt", "m-w08-off", "w08-off");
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

  it("werk_objektschutz allein erlaubt M2 (POST /api/wachbuch) und M3 (GET /api/objektbericht) unter striktem Tarifgate", async () => {
    const wb = await anfrage(daten, "/api/wachbuch", {
      methode: "POST",
      token: T.wkMa,
      rumpf: { objektId: "obj-nord", datum: TAG_WB, uhrzeit: "07:15", art: "kontrollgang", text: "Synthetischer Rundgang" },
    });
    expect(wb.status, wb.text).toBe(200);
    expect(wb.json.ok).toBe(true);

    const ob = await anfrage(daten, `/api/objektbericht?objekt=obj-nord&von=${TAG_WB}&bis=${TAG_WB}`, { token: T.wkLt });
    expect(ob.status, ob.text).toBe(200);
    expect(ob.text).not.toContain("Synthetischer Rundgang");
  });

  it("Kernpakete sicherheit, pflege, klinik (10.03/11.03/16.02), industrie (16.03) persistieren via PUT/GET /api/bestand", async () => {
    const g0 = await anfrage(daten, "/api/bestand", { token: T.lt });
    expect(g0.status, g0.text).toBe(200);

    const b1 = kopie(g0.json.bestand);
    const m1 = b1.mandanten[0];
    // pflege
    m1.bereichsPlan = { [`p-ma|${TAG}`]: "b-nord" };
    m1.pflegeNiveaus = [{ id: "pn-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-fk"] }];
    // klinik: 10.03 funktionsdienst, 11.03 bereitschaftsdienst, 16.02 rotation
    m1.funktionsbereiche = [{ id: "fb-op", name: "OP 1", soll: { F: 1 }, qualifikationen: [] }];
    m1.funktionsPlan = { [`p-ma|${TAG}`]: "fb-op" };
    m1.bereitschaftStufen = [{ id: "st-bd", name: "BD 1", art: "bereitschaft", faktor: 0.75 }];
    m1.bereitschaft = { [`p-ma|${TAG}`]: { stufe: "st-bd", beginn: "18:00", ende: "22:00", inanspruchnahmen: [] } };
    m1.rotationen = { [`rot-1|${TAG}`]: { id: "rot-1", personId: "p-ma", art: "einsatz", einheitId: "e2", von: TAG, bis: "2027-03-15" } };
    // industrie: 16.03 anlagen
    m1.betriebsmittel = [{ id: "anl-1", name: "Linie 1", art: "anlage", mindestBesetzung: { F: 1 }, laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] } }];

    const put = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.lt, rumpf: { bestand: b1, etag: g0.json.etag } });
    expect(put.status, put.text).toBe(200);

    const g1 = await anfrage(daten, "/api/bestand", { token: T.lt });
    const nach = g1.json.bestand.mandanten[0];
    expect(nach.bereichsPlan[`p-ma|${TAG}`]).toBe("b-nord");
    expect(nach.pflegeNiveaus[0]).toMatchObject({ id: "pn-fk", gruppe: "fachkraft", qualifikationen: ["q-fk"] });
    expect(nach.funktionsPlan[`p-ma|${TAG}`]).toBe("fb-op");
    expect(bereitschaftAnrechnung(nach.bereitschaft[`p-ma|${TAG}`], nach.bereitschaftStufen[0])).toEqual({
      dauerMinuten: 240,
      arbeitszeitMinuten: 240,
      verguetungsMinuten: 180,
      status: "ok",
    });
    expect(rotationEinheitAm(nach.rotationen, "p-ma", TAG)).toBe("e2");
    expect(nach.betriebsmittel.some((x) => x.id === "anl-1" && x.art === "anlage")).toBe(true);

    // 409 bei veraltetem ETag mit abweichendem Inhalt
    const bStale = kopie(b1);
    bStale.mandanten[0].name = "Veraltete Änderung";
    const stale = await anfrage(daten, "/api/bestand", { methode: "PUT", token: T.lt, rumpf: { bestand: bStale, etag: g0.json.etag } });
    expect(stale.status, stale.text).toBe(409);
    const pruef = await anfrage(daten, "/api/bestand", { token: T.lt });
    expect(pruef.json.bestand.mandanten[0].name).toBe("Synthetik Betrieb m-w08-voll");
  });

  it("4 BE-12-Pakete: HTTP-Roundtrip, RBAC (leitung/planer/mitarbeiter/betriebsrat), 401/403/404/422 & Stand-Fortschritt", async () => {
    const stand = async () => (await B.bestandLesen(laden(), "w08-voll")).stand;

    // Inaktiver Betrieb -> alle 4 Endpunkte liefern fail-closed 404
    for (const [fn, pfad] of [
      [hTouren, `/api/tourenplan?tag=${TAG}`],
      [hLager, `/api/lagerwellen?tag=${TAG}`],
      [hRevier, `/api/revierkontrolle?tag=${TAG}`],
      [hWechsel, `/api/wechselschicht?tag=${TAG}`],
    ]) {
      expect((await anfrage(fn, pfad, { token: T.offLt })).status, `inaktiv ${pfad}`).toBe(404);
      expect((await anfrage(fn, pfad)).status, `401 ${pfad}`).toBe(401);
      expect((await anfrage(fn, `${pfad}&mandantId=fremd`, { token: T.lt })).status, `fremd ${pfad}`).toBe(404);
    }

    const s0 = await stand();
    // 1. tourenplan: Leitung legt Touren an, Planer teilt ein, Planer darf touren nicht ändern (403)
    expect((await anfrage(hTouren, "/api/tourenplan", { methode: "POST", token: T.lt, rumpf: { tag: TAG, touren: TOUREN } })).status).toBe(200);
    expect((await anfrage(hTouren, "/api/tourenplan", { methode: "POST", token: T.pl, rumpf: { tag: TAG, touren: [] } })).status).toBe(403);
    expect((await anfrage(hTouren, "/api/tourenplan", { methode: "POST", token: T.pl, rumpf: { tag: TAG, tourenPlan: { [`p-ma|${TAG}`]: "t-nord" } } })).status).toBe(200);
    expect((await anfrage(hTouren, "/api/tourenplan", { methode: "POST", token: T.ma, rumpf: { tag: TAG, tourenPlan: {} } })).status).toBe(403);
    expect((await anfrage(hTouren, "/api/tourenplan", { methode: "POST", token: T.lt, rumpf: { tag: TAG, patientName: "Verboten" } })).status).toBe(422);
    const tGet = await anfrage(hTouren, `/api/tourenplan?tag=${TAG}`, { token: T.pl });
    expect(tGet.status).toBe(200);
    expect(tGet.json.tourenPlan[`p-ma|${TAG}`]).toBe("t-nord");
    const s1 = await stand();
    expect(s1).not.toBe(s0);

    // 2. lagerwellen: Leitung legt Bereiche an, Planer teilt ein, Betriebsrat sieht keine Bereiche/Pläne
    expect((await anfrage(hLager, "/api/lagerwellen", { methode: "POST", token: T.lt, rumpf: { tag: TAG, lagerbereiche: LAGERBEREICHE } })).status).toBe(200);
    expect((await anfrage(hLager, "/api/lagerwellen", { methode: "POST", token: T.pl, rumpf: { tag: TAG, lagerbereiche: [] } })).status).toBe(403);
    expect((await anfrage(hLager, "/api/lagerwellen", { methode: "POST", token: T.pl, rumpf: { tag: TAG, wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } } } })).status).toBe(200);
    expect((await anfrage(hLager, "/api/lagerwellen", { methode: "POST", token: T.ma, rumpf: { tag: TAG, wellenPlan: {} } })).status).toBe(403);
    const lBr = await anfrage(hLager, `/api/lagerwellen?tag=${TAG}`, { token: T.br });
    expect(lBr.status).toBe(200);
    expect(lBr.json.lagerbereiche).toEqual([]);
    expect(lBr.json.wellenPlan).toBeUndefined();
    const s2 = await stand();
    expect(s2).not.toBe(s1);

    // 3. revierkontrolle: Leitung legt Reviere an, Planer teilt ein, MA sieht nur eigene Einträge (ohne reviere)
    expect((await anfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: T.lt, rumpf: { tag: TAG, reviere: REVIERE } })).status).toBe(200);
    expect((await anfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: T.pl, rumpf: { tag: TAG, reviere: [] } })).status).toBe(403);
    expect((await anfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: T.pl, rumpf: { tag: TAG, revierPlan: { [`p-ma|${TAG}`]: "rev-1" } } })).status).toBe(200);
    expect((await anfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: T.ma, rumpf: { tag: TAG, revierPlan: {} } })).status).toBe(403);
    expect((await anfrage(hRevier, "/api/revierkontrolle", { methode: "POST", token: T.br, rumpf: { tag: TAG, revierPlan: {} } })).status).toBe(403);
    const rMa = await anfrage(hRevier, `/api/revierkontrolle?tag=${TAG}`, { token: T.ma });
    expect(rMa.status).toBe(200);
    expect(rMa.json.reviere).toEqual([]);
    expect(rMa.json.revierPlan[`p-ma|${TAG}`]).toBe("rev-1");
    const s3 = await stand();
    expect(s3).not.toBe(s2);

    // 4. wechselschicht: Leitung legt Gruppen an, Planer teilt ein, Betriebsrat sieht keine Gruppen/Pläne
    expect((await anfrage(hWechsel, "/api/wechselschicht", { methode: "POST", token: T.lt, rumpf: { tag: TAG, wechselgruppen: WECHSELGRUPPEN } })).status).toBe(200);
    expect((await anfrage(hWechsel, "/api/wechselschicht", { methode: "POST", token: T.pl, rumpf: { tag: TAG, wechselgruppen: [] } })).status).toBe(403);
    expect((await anfrage(hWechsel, "/api/wechselschicht", { methode: "POST", token: T.pl, rumpf: { tag: TAG, wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 0 } } } })).status).toBe(200);
    expect((await anfrage(hWechsel, "/api/wechselschicht", { methode: "POST", token: T.ma, rumpf: { tag: TAG, wechselPlan: {} } })).status).toBe(403);
    const wBr = await anfrage(hWechsel, `/api/wechselschicht?tag=${TAG}`, { token: T.br });
    expect(wBr.status).toBe(200);
    expect(wBr.json.wechselgruppen).toEqual([]);
    expect(wBr.json.wechselPlan).toEqual({});
    const s4 = await stand();
    expect(s4).not.toBe(s3);

    // Befunde + Ausnahmeweg-Text nach Vollbelegung
    const vollNach = (await B.bestandLesen(laden(), "w08-voll")).bestand.mandanten[0];
    expect(modulAktivSatz(vollNach).tourenAn).toBe(true);
    expect(modulAktivSatz(vollNach).lagerAn).toBe(true);
    expect(modulAktivSatz(vollNach).revierAn).toBe(true);
    expect(modulAktivSatz(vollNach).wechselAn).toBe(true);

    const befunde = branchenBefunde(vollNach, DA_FRUEH, TAG, {
      personenImDienst: () => vollNach.personen,
      heute: TAG,
      vorab: {},
    });
    expect(befunde.length).toBeGreaterThan(0);
    for (const b of befunde) {
      expect(b.art).toBe("branche");
      expect(b.stufe).toBe("hinweis");
    }
    const nameVon = (_m, id) => (id === "p-ma" ? "Max Muster" : "");
    const datText = (iso) => iso;
    expect(datensatzObjektText(vollNach, { feld: "tourenPlan", schluessel: `p-ma|${TAG}`, wert: "t-nord" }, nameVon, datText)).toContain("Frühtour Nord");
    expect(datensatzObjektText(vollNach, { feld: "wellenPlan", schluessel: `p-ma|${TAG}`, wert: { bereich: "lb-1", welle: "w-1" } }, nameVon, datText)).toContain("Welle 1");
    expect(datensatzObjektText(vollNach, { feld: "revierPlan", schluessel: `p-ma|${TAG}`, wert: "rev-1" }, nameVon, datText)).toContain("Werk Nord");
    expect(datensatzObjektText(vollNach, { feld: "wechselPlan", schluessel: `p-ma|${TAG}`, wert: { gruppe: "wg-a", phase: 0 } }, nameVon, datText)).toContain("Gruppe A");
  });
});

describe("W08 (5): UI-Bedienbarkeit & RBAC-Split (alle 16 Moduloberflächen + Wechselschicht-Fix)", () => {
  it("alle 16 MODUL_OBERFLAECHEN rendern und die 4 BE-12-Ansichten trennen org.edit vs. plan.edit.all sauber", () => {
    const m = synthBetrieb("m-w08-ui", AKTIVE_8, {
      einstellungen: { ruhezeit: 11, branchenmodule: modulKonfig(BRANCHENMODULE.map((x) => x.id)) },
      objekte: OBJEKTE,
      touren: TOUREN,
      tourenPlan: { [`p-ma|${TAG}`]: "t-nord" },
      lagerbereiche: LAGERBEREICHE,
      wellenPlan: { [`p-ma|${TAG}`]: { bereich: "lb-1", welle: "w-1" } },
      reviere: REVIERE,
      revierPlan: { [`p-ma|${TAG}`]: "rev-1" },
      wechselgruppen: WECHSELGRUPPEN,
      wechselPlan: { [`p-ma|${TAG}`]: { gruppe: "wg-a", phase: 0 } },
    });

    const kontext = (rechte) => ({
      m,
      heute: TAG,
      datum: TAG,
      dienstId: "F",
      einheitId: "e1",
      personenImDienst: m.personen,
      da: DA_FRUEH,
      darf: (r) => rechte.includes(r),
      akt: {},
      person: m.personen[0],
      wachbuchZugriff: "voll",
      berichtZugriff: "voll",
    });

    for (const eintrag of MODUL_OBERFLAECHEN) {
      const htmlLt = renderToStaticMarkup(eintrag.ansicht(kontext(["org.edit", "plan.edit.all"])));
      expect(typeof htmlLt, `LT ${eintrag.modul}`).toBe("string");
      const htmlPl = renderToStaticMarkup(eintrag.ansicht(kontext(["plan.edit.all"])));
      expect(typeof htmlPl, `PL ${eintrag.modul}`).toBe("string");
    }

    // W08-Fix: WechselschichtAnsicht blendet Gruppenformular für Planer (ohne org.edit) aus
    const wsEintrag = MODUL_OBERFLAECHEN.find((e) => e.modul === "wechselschicht");
    const wsLt = renderToStaticMarkup(wsEintrag.ansicht(kontext(["org.edit", "plan.edit.all"])));
    expect(wsLt).toContain("Gruppe speichern");
    expect(wsLt).toContain("Zuordnung speichern");

    const wsPl = renderToStaticMarkup(wsEintrag.ansicht(kontext(["plan.edit.all"])));
    expect(wsPl).not.toContain("Gruppe speichern");
    expect(wsPl).toContain("Zuordnung speichern");

    // Direkter Prop-Test: ohne darfGruppen bleibt Abwärtskompatibilität erhalten
    const wsLegacy = renderToStaticMarkup(h(WechselschichtAnsicht, { m, tag: TAG, kannSchreiben: true, module: BRANCHENMODULE }));
    expect(wsLegacy).toContain("Gruppe speichern");
    expect(wsLegacy).toContain("Zuordnung speichern");

    // Gegenprobe der übrigen 3 BE-12-Ansichten: Planer sieht nur Einteilung, Leitung beides
    const tourenE = MODUL_OBERFLAECHEN.find((e) => e.modul === "tourenplan");
    expect(renderToStaticMarkup(tourenE.ansicht(kontext(["org.edit", "plan.edit.all"])))).toContain("Tour speichern");
    expect(renderToStaticMarkup(tourenE.ansicht(kontext(["plan.edit.all"])))).not.toContain("Tour speichern");

    const lagerE = MODUL_OBERFLAECHEN.find((e) => e.modul === "lagerwellen");
    expect(renderToStaticMarkup(lagerE.ansicht(kontext(["org.edit", "plan.edit.all"])))).toContain("Lagerbereich speichern");
    expect(renderToStaticMarkup(lagerE.ansicht(kontext(["plan.edit.all"])))).not.toContain("Lagerbereich speichern");

    const revierE = MODUL_OBERFLAECHEN.find((e) => e.modul === "revierkontrolle");
    expect(renderToStaticMarkup(revierE.ansicht(kontext(["org.edit", "plan.edit.all"])))).toContain("Revier speichern");
    expect(renderToStaticMarkup(revierE.ansicht(kontext(["plan.edit.all"])))).not.toContain("Revier speichern");
  });
});
