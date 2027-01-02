/* ==========================================================================
   M22 W4 — Serverseitige Tarifdurchsetzung (§ 12 D-08)

   Deckt alle 12 Prüfszenarien aus W4-Audit § 4.4 sowie die angrenzenden
   Korrekturen ab:
     1. Altbestand R7/R8 + DSGVO/Art. 15–20 + Betriebsrat (200)
        inkl. tarifwechsel.mjs Fallback auf preisversionFuer (ALTE_PREISVERSION)
     2. Basis / Business (pro) / Enterprise / Corporate / Individual (2026-12-21)
        inkl. f8ImTarif >= enterprise und Paketfunktionen ohne Pauschal-Business
     3. Dynamische Folgeversion >= 2026-12-21 (tarifzugriff + preisverwaltung.mjs)
     4. Paketkündigung vor/ab e.zum inkl. modulGebucht/modulAktiv/modulNurLesen
     5. Unveränderte Altdaten / modus === "entfernen"
     6. Pilot (ausgewählte gebuchte ungekündigte Pakete & Intelligence)
     7. 30-Tage-Testbetrieb explizit tarif: "basis" (provisionierung & erstbefuellung)
     8. Zeitraumgeprüfter Kunden-Override & Sicherheitsgrenze
     9. Wachstumsschutz (69 T. / 10 %): niemals 403
    10. tarifVerlauf (nie rohes betrieb.tarif)
    11. Shadow-Mode "protokoll" (Default), "aus", "strikt" & sichere 403-Antwort
    12. Mandantentrennung & Intelligence-Buchungsprüfung
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
  funktionErlaubtFuerBetrieb,
  tarifHatFunktion,
  funktionenDerVersion,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
} from "../server/lib/preise.mjs";
import {
  TARIF_FEHLERCODES,
  TARIF_FUNKTIONS_SCHLUESSEL,
  GESETZLICHE_PFLICHTFUNKTIONEN,
  FUNKTIONEN_2027_MINDESTTARIF,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
  tarifFehlerAntwort,
  tarifShadowEreignis,
} from "../server/lib/tarifzugriff.mjs";
import { modulAktiv, modulGebucht, modulNurLesen, modulZustand } from "../server/lib/branchenmodule.mjs";
import { f8ImTarif } from "../server/lib/schichtmodell-analyse.mjs";
import { overrideDarfSicherheitUmgehen } from "../server/lib/preisverwaltung.mjs";
import { vorlageBestand } from "../server/lib/erstbefuellung.mjs";
import { testbetriebAnlegen } from "../server/lib/provisionierung.mjs";
import { bestandLesen, bestandSchreiben } from "../server/lib/bestand.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { preisverwaltungBehandeln } from "../server/funktionen/preisverwaltung.mjs";
import { tarifwechselBehandeln } from "../server/funktionen/tarifwechsel.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));

const basisBetrieb = (extra = {}) => ({
  id: "m-basis",
  name: "Basis GmbH",
  tarif: "basis",
  preisversion: PREISVERSION_2027,
  preisversionZustimmungen: [],
  pakete: [],
  preisgestaltung: {},
  ...extra,
});

const dynFolgeVersion = (id = "2027-06-01", gueltigAb = "2027-06-01") => {
  const daten = kopie(PREISVERSIONEN[PREISVERSION_2027]);
  delete daten.funktionen; // Erzwingt Prüfung über FUNKTIONEN_2027_MINDESTTARIF
  daten.id = id;
  daten.gueltigAb = gueltigAb;
  return { [id]: { status: "aktiv", gueltigAb, daten } };
};

const jsonReq = (url, method = "GET", body = null, token = "tok") => new Request(url, {
  method,
  headers: {
    host: "127.0.0.1:3000",
    origin: "http://127.0.0.1:3000",
    "x-centric-sitzung": token,
    ...(body !== null ? { "content-type": "application/json" } : {}),
  },
  body: body !== null ? JSON.stringify(body) : undefined,
});

let tmpDir;
const ORIG_ENV = {
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  CENTRIC_TARIFDURCHSETZUNG: process.env.CENTRIC_TARIFDURCHSETZUNG,
};

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-m22-w4-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-m22-w4-nur-zum-pruefen-0123456789";
});

afterEach(() => {
  preisCacheInvalidieren();
  if (ORIG_ENV.CENTRIC_TARIFDURCHSETZUNG === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  else process.env.CENTRIC_TARIFDURCHSETZUNG = ORIG_ENV.CENTRIC_TARIFDURCHSETZUNG;
});

afterAll(async () => {
  preisCacheInvalidieren();
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(tmpDir, { recursive: true, force: true });
});

describe("M22 W4 — Mapping & Grundinvarianten", () => {
  it("enthält alle Schlüssel aus FUNKTIONEN_2027_MINDESTTARIF in TARIF_FUNKTIONS_SCHLUESSEL", () => {
    for (const key of Object.keys(FUNKTIONEN_2027_MINDESTTARIF)) {
      expect(Object.hasOwn(TARIF_FUNKTIONS_SCHLUESSEL, key), key).toBe(true);
    }
    expect(overrideDarfSicherheitUmgehen).toBe(false);
    expect([...GESETZLICHE_PFLICHTFUNKTIONEN]).toEqual(
      expect.arrayContaining(["sperreGesetz", "arbzg", "ruhezeit", "pause", "besetzungspruefung"]),
    );
  });
});

describe("Szenario 1 — Altbestand R7/R8 + DSGVO/Art. 15–20 + Betriebsrat (200)", () => {
  for (const ver of [undefined, ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219]) {
    it(`sperrt R7 und R8 nie für Alt-basis (${ver || "ohne preisversion"})`, () => {
      const m = basisBetrieb(ver === undefined ? {} : { preisversion: ver });
      if (ver === undefined) delete m.preisversion;
      for (const nr of ["R7", "R8", "T6", "S6"]) {
        const res = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2026-12-22", durchsetzung: "strikt" });
        expect(res.erlaubt, `${ver}/${nr}`).toBe(true);
        expect(res.status, `${ver}/${nr}`).toBe(200);
        expect(res.blockiert, `${ver}/${nr}`).toBe(false);
        expect(res.stufe, `${ver}/${nr}`).toBe(5);
      }
    });
  }

  it("lässt gesetzliche Pflichtfunktionen, DSGVO Art. 15–20 und Betriebsrat-Governance immer zu (200)", () => {
    const m = basisBetrieb();
    const frei = [
      "sperreGesetz", "arbzg", "ruhezeit", "pause", "besetzungspruefung",
      "dsgvo", "art15", "art16", "art17", "art18", "art19", "art20",
      "auskunft", "selbstauskunft", "datenmitnahme", "loeschlauf", "sicherung",
      "R1", "R2", "R3", "R9", "S1", "S2", "S3", "B1", "B2", "B3", "B4", "B5", "B6", "D13", "D15",
    ];
    for (const nr of frei) {
      const res = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" });
      expect(res.erlaubt, nr).toBe(true);
      expect(res.status, nr).toBe(200);
      expect(res.stufe, nr).toBe(1);
    }
    for (const nr of ["governance", "br-auswertung", "R6"]) {
      const br = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-15", rolle: "betriebsrat", durchsetzung: "strikt" });
      expect(br.erlaubt, `BR ${nr}`).toBe(true);
      expect(br.status, `BR ${nr}`).toBe(200);
    }
    const leitungR6 = pruefeTarifZugriff({ betrieb: m, funktionsNr: "R6", stichtag: "2027-01-15", rolle: "leitung", durchsetzung: "strikt" });
    expect(leitungR6.erlaubt).toBe(false);
    expect(leitungR6.status).toBe(403);
    expect(leitungR6.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });

  it("tarifwechsel.mjs: Betrieb ohne preisversion fällt auf ALTE_PREISVERSION zurück (nicht PREISVERSION_1219)", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const altBestand = {
      version: 9,
      stand: 1,
      tarife: [],
      rechnungen: [],
      protokoll: [],
      mandanten: [{
        id: "m-alt-tw",
        name: "Alt Betrieb ohne Version",
        tarif: "basis",
        personen: [{ id: "p1", vorname: "Eva", nachname: "Alt", rolle: "leitung", status: "aktiv" }],
      }],
    };
    await store.setJSON("kern:alt-tw-raum", { stand: 1, anzahl: 1 });
    await store.setJSON("bestand:alt-tw-raum", altBestand);
    const sitzung = {
      rolle: "leitung",
      person: "p1",
      betrieb: 0,
      mandantId: "m-alt-tw",
      bestand: "alt-tw-raum",
    };
    const req = jsonReq("http://127.0.0.1:3000/api/tarifwechsel/vorschau", "POST", {
      mandantId: "m-alt-tw",
      bestand: "alt-tw-raum",
      stichtag: "2027-01-10",
      kennzahlen: { aktiveMitarbeiter: 10, standorte: 1 },
    });
    const res = await tarifwechselBehandeln(req, {
      store,
      sitzungLesenFn: async () => ({ sitzung }),
      bestandLesenFn: async () => ({ bestand: altBestand }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.vorschau.version).toBe(ALTE_PREISVERSION);
    expect(data.vorschau.version).not.toBe(PREISVERSION_1219);
  });
});

describe("Szenario 2 — Basis / Business / Enterprise / Corporate / Individual (2026-12-21)", () => {
  it("erzwingt exakte Mindesttarife in 2026-12-21 und gibt keine pauschalen Business-Rechte über Pakete", () => {
    const basis = basisBetrieb({ pakete: ["pflege"] });
    const pro = basisBetrieb({ tarif: "pro" });
    const ent = basisBetrieb({ tarif: "enterprise" });
    const corp = basisBetrieb({ tarif: "corporate" });
    const ind = basisBetrieb({ tarif: "individual" });

    // Basis: R7/R8 erlaubt; Business/Enterprise gesperrt
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "R7", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "R8", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    for (const nr of ["T6", "betriebsmittel", "S6", "lohnvorbereitung", "R4", "belastungsanalyse", "monatsabschluss_erweitert", "R14", "S11", "F8"]) {
      const r = pruefeTarifZugriff({ betrieb: basis, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" });
      expect(r.status, `basis+${nr}`).toBe(403);
      expect(r.code, `basis+${nr}`).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    }
    // Pflege-Paket erlaubt modulbezogene Pflichtfunktionen, aber nicht pauschal Business
    for (const nr of ["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"]) {
      expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" }).status, `pflege+${nr}`).toBe(200);
    }

    // Business (pro): Business-Funktionen ja, Enterprise-Funktionen nein
    for (const nr of ["T6", "betriebsmittel", "S6", "lohnvorbereitung", "R4", "monatsabschluss_erweitert", "qualifikationsmanagement"]) {
      expect(pruefeTarifZugriff({ betrieb: pro, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" }).status, `pro+${nr}`).toBe(200);
    }
    for (const nr of ["R14", "S11", "F8"]) {
      expect(pruefeTarifZugriff({ betrieb: pro, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" }).status, `pro+${nr}`).toBe(403);
    }

    // Enterprise, Corporate, Individual: auch Enterprise-Funktionen erlaubt
    for (const b of [ent, corp, ind]) {
      for (const nr of ["T6", "S6", "R14", "S11", "F8"]) {
        expect(pruefeTarifZugriff({ betrieb: b, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" }).status, `${b.tarif}+${nr}`).toBe(200);
      }
      // Paketmodule bleiben separat buchungspflichtig
      const m1 = pruefeTarifZugriff({ betrieb: b, funktionsNr: "M1", stichtag: "2027-01-15", durchsetzung: "strikt" });
      expect(m1.status, `${b.tarif}+M1`).toBe(403);
      expect(m1.code, `${b.tarif}+M1`).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    }
  });

  it("f8ImTarif erlaubt enterprise, corporate und individual über TARIF_RANG_VOLL", () => {
    expect(f8ImTarif(basisBetrieb({ tarif: "basis" }), "2027-01-15")).toBe(false);
    expect(f8ImTarif(basisBetrieb({ tarif: "pro" }), "2027-01-15")).toBe(false);
    expect(f8ImTarif(basisBetrieb({ tarif: "enterprise" }), "2027-01-15")).toBe(true);
    expect(f8ImTarif(basisBetrieb({ tarif: "corporate" }), "2027-01-15")).toBe(true);
    expect(f8ImTarif(basisBetrieb({ tarif: "individual" }), "2027-01-15")).toBe(true);
    expect(f8ImTarif(basisBetrieb({ tarif: "unbekannt" }), "2027-01-15")).toBe(false);
    expect(f8ImTarif(basisBetrieb({
      tarif: "basis",
      tarifVerlauf: [{
        ab: "2027-02",
        von_tarif: "corporate",
        zu_tarif: "basis",
        datum: "2027-01-10",
        von: "Betreiber",
        zustimmung: "AZ-1",
      }],
    }), "2027-01-20")).toBe(true);
    expect(f8ImTarif(basisBetrieb({
      tarif: "basis",
      tarifVerlauf: [{
        ab: "2027-02",
        von_tarif: "corporate",
        zu_tarif: "basis",
        datum: "2027-01-10",
        von: "Betreiber",
        zustimmung: "AZ-1",
      }],
    }), "2027-02-01")).toBe(false);
  });
});

describe("Szenario 3 — Dynamische Folgeversion >= 2026-12-21", () => {
  it("deckt dynamische Folgeversionen in tarifzugriff.mjs und preisverwaltung.mjs ab", async () => {
    const versionId = "2027-06-01";
    const versionen = dynFolgeVersion(versionId, versionId);
    preisCacheAktualisieren({ versionen, aktivVersionId: versionId });

    const bBasis = basisBetrieb({ preisversion: versionId, tarif: "basis" });
    const bPro = basisBetrieb({ preisversion: versionId, tarif: "pro" });
    const bCorp = basisBetrieb({ preisversion: versionId, tarif: "corporate" });

    expect(pruefeTarifZugriff({ betrieb: bBasis, funktionsNr: "R7", stichtag: "2027-06-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: bBasis, funktionsNr: "betriebsmittel", stichtag: "2027-06-15", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: bPro, funktionsNr: "betriebsmittel", stichtag: "2027-06-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: bPro, funktionsNr: "lohnvorbereitung", stichtag: "2027-06-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: bCorp, funktionsNr: "F8", stichtag: "2027-06-15", durchsetzung: "strikt" }).status).toBe(200);

    // Prüft preisverwaltung.mjs GET /api/preisverwaltung/wachstumsschutz mit dynamischer Version
    const store = getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("preisverwaltung:versionen", versionen);
    await store.setJSON("preisverwaltung:aktiv", { versionId });
    const dynBestand = {
      version: 9,
      stand: 1,
      tarife: [],
      rechnungen: [],
      protokoll: [],
      mandanten: [{
        id: "m-dyn",
        name: "Dyn GmbH",
        tarif: "corporate",
        preisversion: versionId,
        personen: [{ id: "p1", vorname: "Max", nachname: "Dyn", rolle: "leitung", status: "aktiv" }],
      }],
    };
    await bestandSchreiben(store, "dyn-raum", dynBestand, { durch: "test" });
    const sitzung = {
      rolle: "leitung",
      person: "p1",
      betrieb: 0,
      mandantId: "m-dyn",
      bestand: "dyn-raum",
    };
    const req = jsonReq("http://127.0.0.1:3000/api/preisverwaltung/wachstumsschutz", "GET");
    const res = await preisverwaltungBehandeln(req, {
      store,
      heute: "2027-06-15",
      sitzungLesenFn: async () => ({ sitzung }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.eintraege[0].preisversion).toBe(versionId);
    expect(data.eintraege[0].bewertung.zustand.tarif).toBe("corporate");

    // Auch Betreiberpfad (Zeilen 794–795) mit dynamischer Preisversion prüfen
    const bReq = jsonReq("http://127.0.0.1:3000/api/preisverwaltung/wachstumsschutz", "GET");
    const bRes = await preisverwaltungBehandeln(bReq, {
      store,
      heute: "2027-06-15",
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", person: null, bestand: "dyn-raum" } }),
    });
    expect(bRes.status).toBe(200);
    const bData = await bRes.json();
    expect(bData.eintraege[0].preisversion).toBe(versionId);
    expect(bData.eintraege[0].bewertung.zustand.tarif).toBe("corporate");
  });

  it("hebelt explizite Verschärfungen in dynamischen Folgeversionen nicht über Aliase aus (Medium #1)", () => {
    const versionId = "2027-07-01";
    const daten = kopie(PREISVERSIONEN[PREISVERSION_2027]);
    daten.id = versionId;
    daten.gueltigAb = versionId;
    daten.funktionen = { T6: "enterprise" };
    preisCacheAktualisieren({
      versionen: { [versionId]: { status: "aktiv", gueltigAb: versionId, daten } },
      aktivVersionId: versionId,
    });

    const pro = basisBetrieb({ preisversion: versionId, tarif: "pro" });
    const ent = basisBetrieb({ preisversion: versionId, tarif: "enterprise" });
    expect(pruefeTarifZugriff({ betrieb: pro, funktionsNr: "T6", stichtag: "2027-07-15", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: pro, funktionsNr: "betriebsmittel", stichtag: "2027-07-15", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: ent, funktionsNr: "T6", stichtag: "2027-07-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: ent, funktionsNr: "betriebsmittel", stichtag: "2027-07-15", durchsetzung: "strikt" }).status).toBe(200);
  });
});

describe("Szenario 4 — Paketkündigung vor/ab e.zum inkl. modulGebucht/modulAktiv", () => {
  it("hält Pakete vor e.zum aktiv und deaktiviert sie ab e.zum sauber (inkl. Klinik enthält Pflege)", () => {
    const m = basisBetrieb({
      pakete: ["sicherheit"],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
        },
      },
      einstellungen: {
        branchenmodule: {
          posten: { an: true, eingeschaltetAm: "2026-12-01T00:00:00Z" },
        },
      },
    });

    // Vor e.zum (2026-12-31)
    expect(modulGebucht(m, "posten", undefined, "2026-12-31")).toBe(true);
    expect(modulAktiv(m, "posten", undefined, new Set(), "2026-12-31")).toBe(true);
    expect(pruefeTarifZugriff({ betrieb: m, funktionsNr: "M1", stichtag: "2026-12-31", durchsetzung: "strikt" }).status).toBe(200);

    // Ab e.zum (2027-01-01)
    expect(modulGebucht(m, "posten", undefined, "2027-01-01")).toBe(false);
    expect(modulAktiv(m, "posten", undefined, new Set(), "2027-01-01")).toBe(false);
    const nach = pruefeTarifZugriff({ betrieb: m, funktionsNr: "M1", stichtag: "2027-01-01", durchsetzung: "strikt" });
    expect(nach.status).toBe(403);
    expect(nach.code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);

    // modulZustand & modulNurLesen bei vergangenem Kündigungstermin (zum <= heutiger paketTag)
    const vergangen = basisBetrieb({
      pakete: ["sicherheit"],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2020-01", zum: "2020-02", von: "Betreiber", datum: "2020-01-05" },
        },
      },
      einstellungen: {
        branchenmodule: {
          posten: { an: true, eingeschaltetAm: "2020-01-01T00:00:00Z" },
        },
      },
    });
    expect(modulZustand(vergangen, "posten")).toBe("nicht-gebucht");
    expect(modulNurLesen(vergangen, "posten")).toBe(true);

    // Klinik enthält Pflege: Pflege gekündigt, Klinik aktiv -> Pflege-Modul bleibt erreichbar
    const klinik = basisBetrieb({
      pakete: ["pflege", "klinik"],
      preisgestaltung: {
        paketKuendigungen: {
          pflege: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
        },
      },
    });
    expect(pruefeTarifZugriff({ betrieb: klinik, funktionsNr: "M4", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: klinik, funktionsNr: "fachkraftquote", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
  });

  it("sichert Alias-Kündigungen bidirektional ab (pflegeeinrichtungen↔pflege, krankenhaus↔klinik) & fail-closed stichtag", () => {
    const kuend = (pid) => ({
      paketKuendigungen: {
        [pid]: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
      },
    });
    const faelle = [
      { pakete: ["pflegeeinrichtungen"], gekuendigt: "pflege", funktionen: ["M4", "M5", "K2", "fachkraftquote"] },
      { pakete: ["pflege"], gekuendigt: "pflegeeinrichtungen", funktionen: ["M4", "M5", "K2", "fachkraftquote"] },
      { pakete: ["krankenhaus"], gekuendigt: "klinik", funktionen: ["M6", "M7", "K3", "fachkraftquote"] },
      { pakete: ["klinik"], gekuendigt: "krankenhaus", funktionen: ["M6", "M7", "K3", "fachkraftquote"] },
    ];
    for (const f of faelle) {
      const m = basisBetrieb({ pakete: f.pakete, preisgestaltung: kuend(f.gekuendigt) });
      for (const nr of f.funktionen) {
        expect(
          pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2026-12-31", durchsetzung: "strikt" }).status,
          `vor ${f.pakete}/${f.gekuendigt}/${nr}`,
        ).toBe(200);
        const nach = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-01", durchsetzung: "strikt" });
        expect(nach.status, `ab ${f.pakete}/${f.gekuendigt}/${nr}`).toBe(403);
        expect(nach.code, `code ${f.pakete}/${f.gekuendigt}/${nr}`).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
      }
    }

    // modulGebucht / modulAktiv fail-closed bei explizit ungültigem stichtag
    const aktiv = basisBetrieb({
      pakete: ["sicherheit"],
      einstellungen: { branchenmodule: { posten: { an: true, eingeschaltetAm: "2026-12-01T00:00:00Z" } } },
    });
    for (const ungueltig of ["", null, "2027-02-30", "2027-13", "ungueltig"]) {
      expect(modulGebucht(aktiv, "posten", undefined, ungueltig), String(ungueltig)).toBe(false);
      expect(modulAktiv(aktiv, "posten", undefined, new Set(), ungueltig), String(ungueltig)).toBe(false);
    }
  });
});

describe("Szenario 5 — Unveränderte Altdaten / entfernen", () => {
  it("erlaubt modus === 'entfernen' auch bei gekündigtem Paket und Basis-Tarif", () => {
    const m = basisBetrieb({
      pakete: ["sicherheit"],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
        },
      },
    });
    const r1 = pruefeTarifZugriff({ betrieb: m, funktionsNr: "M1", stichtag: "2027-01-15", modus: "entfernen", durchsetzung: "strikt" });
    const r2 = pruefeTarifZugriff({ betrieb: m, funktionsNr: "T6", stichtag: "2027-01-15", modus: "entfernen", durchsetzung: "strikt" });
    const r3 = pruefeTarifZugriff({ betrieb: m, funktionsNr: "R16", stichtag: "2027-01-15", modus: "entfernen", durchsetzung: "strikt" });
    expect([r1.status, r2.status, r3.status]).toEqual([200, 200, 200]);
  });
});

describe("Szenario 6 — Pilot (ausgewählte gebuchte Pakete & Intelligence)", () => {
  it("erlaubt im Pilot nur gebuchte ungekündigte Pakete sowie Intelligence, nicht ungebuchte/gekündigte", () => {
    const pilot = basisBetrieb({
      pakete: ["industrie", "sicherheit"],
      preisgestaltung: {
        pilot: { seit: "2026-12-01", von: "Betreiber", grund: "Pilot-Test W4" },
        paketKuendigungen: {
          sicherheit: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
        },
      },
    });
    expect(pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "M10", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "R16", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    const nichtGebucht = pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "M6", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(nichtGebucht.status).toBe(403);
    expect(nichtGebucht.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    const gekuendigt = pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "M1", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(gekuendigt.status).toBe(403);
    expect(gekuendigt.code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
    // Pilot ohne Grund zählt nicht
    const ohneGrund = basisBetrieb({
      preisgestaltung: { pilot: { seit: "2026-12-01", von: "Betreiber", grund: " " } },
    });
    expect(pruefeTarifZugriff({ betrieb: ohneGrund, funktionsNr: "R16", stichtag: "2027-01-15", durchsetzung: "strikt" }).code)
      .toBe(TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT);

    // Punktgenauer Stichtag: pilot.seit > stichtag im selben Monat darf noch nicht freischalten (Medium #3)
    const spaeterPilot = basisBetrieb({
      pakete: ["industrie"],
      preisgestaltung: { pilot: { seit: "2027-01-25", von: "Betreiber", grund: "Pilot-Start 25.01." } },
    });
    expect(pruefeTarifZugriff({ betrieb: spaeterPilot, funktionsNr: "R16", stichtag: "2027-01-01", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: spaeterPilot, funktionsNr: "R16", stichtag: "2027-01-24", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: spaeterPilot, funktionsNr: "R16", stichtag: "2027-01-25", durchsetzung: "strikt" }).status).toBe(200);
  });
});

describe("Szenario 7 — 30-Tage-Testbetrieb explizit tarif: 'basis'", () => {
  it("setzt tarif: 'basis' in provisionierung.testbetriebAnlegen und erstbefuellung.vorlageBestand('test')", async () => {
    const testVorlage = vorlageBestand("test", { raum: "t-vorlage", name: "Vorlage Test" });
    expect(testVorlage.mandanten[0].tarif).toBe("basis");
    const leerVorlage = vorlageBestand("leer", { raum: "l-vorlage", name: "Vorlage Leer" });
    expect(leerVorlage.mandanten[0].tarif).toBe("pro");

    const store = getStore({ name: "prov-w4-basis", consistency: "strong" });
    const erg = await testbetriebAnlegen(store, { name: "Test GmbH W4", branche: "pflege", land: "HE" });
    expect(erg.ok).toBe(true);
    const gelesen = await bestandLesen(store, erg.raum);
    const m = gelesen.bestand.mandanten[0];
    expect(m.tarif).toBe("basis");
    expect(pruefeTarifZugriff({ betrieb: m, funktionsNr: "R7", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: m, funktionsNr: "T6", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(403);
  });
});

describe("Szenario 8 — Override + Sicherheitsgrenze", () => {
  it("achtet gueltigAb/gueltigBis fail-closed und verweigert Sicherheitsumgehung", () => {
    const basis = basisBetrieb();
    const ov = {
      gueltigAb: "2027-02-01",
      gueltigBis: "2027-02-28",
      funktionsumfang: {
        T6: true,
        R7: false,
        arbzg: false,
        zweifaktor: true,
        rolle: true,
      },
    };
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-01-31", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-02-15", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-03-01", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "R7", stichtag: "2027-02-15", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(403);
    // Sicherheits- und Gesetzesregeln nie durch Override aushebelbar
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "arbzg", stichtag: "2027-02-15", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "zweifaktor", stichtag: "2027-02-15", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "rolle", stichtag: "2027-02-15", kundenOverride: ov, durchsetzung: "strikt" }).status).toBe(403);
    // Ungültiges Datum im Override -> fail-closed
    const kaputt = { gueltigAb: "2027-02-30", funktionsumfang: { T6: true } };
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-02-15", kundenOverride: kaputt, durchsetzung: "strikt" }).status).toBe(403);

    // Widersprüchliche Override-Aliase: false gewinnt immer fail-closed
    const konflikt = { funktionsumfang: { betriebsmittel: true, T6: false } };
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "betriebsmittel", stichtag: "2027-02-15", kundenOverride: konflikt, durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-02-15", kundenOverride: konflikt, durchsetzung: "strikt" }).status).toBe(403);

    // Trennung M5 vs. fachkraftquote: M5-Override darf fachkraftquote nicht steuern
    const pro = basisBetrieb({ tarif: "pro" });
    expect(pruefeTarifZugriff({ betrieb: pro, funktionsNr: "fachkraftquote", stichtag: "2027-02-15", kundenOverride: { funktionsumfang: { M5: false } }, durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basis, funktionsNr: "fachkraftquote", stichtag: "2027-02-15", kundenOverride: { funktionsumfang: { M5: true } }, durchsetzung: "strikt" }).status).toBe(403);

    // Trennung T3/T4 vs. qualifikation_ablauf/qualifikationsmanagement unter basis + pflege
    const basisPflege = basisBetrieb({ pakete: ["pflege"] });
    expect(pruefeTarifZugriff({ betrieb: basisPflege, funktionsNr: "T3", stichtag: "2027-02-15", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basisPflege, funktionsNr: "T4", stichtag: "2027-02-15", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basisPflege, funktionsNr: "qualifikation_ablauf", stichtag: "2027-02-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basisPflege, funktionsNr: "qualifikationsmanagement", stichtag: "2027-02-15", durchsetzung: "strikt" }).status).toBe(200);
  });
});

describe("Parität — pruefeTarifZugriff vs. preise.mjs:funktionErlaubtFuerBetrieb (2026-12-21)", () => {
  it("entscheidet identisch über alle Tarife, Paketkombinationen und Funktionsschlüssel", () => {
    const tarife = ["basis", "pro", "enterprise", "corporate", "individual"];
    const paketeListe = [[], ["pflege"], ["klinik"], ["sicherheit"], ["industrie"]];
    const funktionen = [
      ...Object.keys(FUNKTIONEN_2027_MINDESTTARIF),
      ...GESETZLICHE_PFLICHTFUNKTIONEN,
    ];
    for (const tarif of tarife) {
      for (const pakete of paketeListe) {
        const m = basisBetrieb({ tarif, pakete });
        for (const nr of funktionen) {
          const erwartet = funktionErlaubtFuerBetrieb(PREISVERSION_2027, m, nr, { stichtag: "2027-01-15" });
          const ist = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" });
          expect(ist.erlaubt, `${tarif}/${pakete.join(",") || "ohne"}/${nr}`).toBe(erwartet);
        }
        // T3/T4 stehen in TARIFZUORDNUNG-VORSCHLAG.json (mindesttarif "pro"), nicht in preise.mjs:FUNKTIONEN_2027_MINDESTTARIF
        const erwartetPro = tarif !== "basis";
        for (const nr of ["T3", "T4"]) {
          const ist = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" });
          expect(ist.erlaubt, `${tarif}/${pakete.join(",") || "ohne"}/${nr}`).toBe(erwartetPro);
        }
      }
    }
  });
});

describe("Szenario 9 — Wachstumsschutz (69 T. / 10 %): niemals 403", () => {
  it("liefert für über die MA-Grenze wachsende Basis-Betriebe niemals 403", () => {
    const personen = Array.from({ length: 65 }, (_, i) => ({ id: `p${i}`, status: "aktiv" }));
    const wachsend = basisBetrieb({ personen });
    for (const tag of ["2027-01-01", "2027-01-30", "2027-03-09", "2027-03-10", "2027-03-11"]) {
      const r = pruefeTarifZugriff({ betrieb: wachsend, funktionsNr: "R7", stichtag: tag, durchsetzung: "strikt" });
      expect(r.status, tag).toBe(200);
      expect(r.blockiert, tag).toBe(false);
    }
  });
});

describe("Szenario 10 — tarifVerlauf (nie rohes betrieb.tarif)", () => {
  it("wertet den Tarif des jeweiligen Monats über tarifImMonat aus", () => {
    const upgrade = basisBetrieb({
      tarif: "enterprise",
      tarifVerlauf: [{
        ab: "2027-02",
        von_tarif: "basis",
        zu_tarif: "enterprise",
        datum: "2027-01-10",
        von: "Betreiber",
        zustimmung: "AZ-UP",
      }],
    });
    expect(pruefeTarifZugriff({ betrieb: upgrade, funktionsNr: "F8", stichtag: "2027-01-31", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: upgrade, funktionsNr: "F8", stichtag: "2027-02-01", durchsetzung: "strikt" }).status).toBe(200);

    const downgrade = basisBetrieb({
      tarif: "basis",
      tarifVerlauf: [{
        ab: "2027-02",
        von_tarif: "enterprise",
        zu_tarif: "basis",
        datum: "2027-01-10",
        von: "Betreiber",
        zustimmung: "AZ-DOWN",
      }],
    });
    expect(pruefeTarifZugriff({ betrieb: downgrade, funktionsNr: "F8", stichtag: "2027-01-31", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: downgrade, funktionsNr: "F8", stichtag: "2027-02-01", durchsetzung: "strikt" }).status).toBe(403);
  });
});

describe("Szenario 11 — Shadow-Mode 'protokoll' (Default), 'aus', 'strikt'", () => {
  it("sperrt im Default-Modus 'protokoll' nichts, meldet aber waereBlockiert + stabilen Fehlercode", () => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "unbekannt" })).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "aus" })).toBe("aus");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "strikt" })).toBe("strikt");

    const basis = basisBetrieb();
    const shadow = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-01-15" });
    expect(shadow.durchsetzung).toBe("protokoll");
    expect(shadow.erlaubt).toBe(true);
    expect(shadow.blockiert).toBe(false);
    expect(shadow.waereBlockiert).toBe(true);
    expect(shadow.status).toBe(200);
    expect(shadow.pruefStatus).toBe(403);
    expect(shadow.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    const aus = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-01-15", durchsetzung: "aus" });
    expect(aus.erlaubt).toBe(true);
    expect(aus.waereBlockiert).toBe(false);
    expect(aus.status).toBe(200);

    const strikt = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "T6", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(strikt.erlaubt).toBe(false);
    expect(strikt.blockiert).toBe(true);
    expect(strikt.status).toBe(403);
    const antwort = tarifFehlerAntwort(strikt);
    expect(antwort.status).toBe(403);
    expect(Object.keys(antwort.koerper).sort()).toEqual(["code", "fehler", "ok"]);
    expect(antwort.koerper.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });
});

describe("Szenario 12 — Mandantentrennung & Intelligence-Buchung", () => {
  it("trennt Rechte strikt je Mandant ohne Leckage in Ergebnis oder Fehlerantwort", () => {
    const mandantA = basisBetrieb({
      id: "m-geheim-A",
      name: "Geheimfirma Alpha",
      tarif: "enterprise",
      pakete: ["sicherheit"],
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-01",
          zustimmung: { von: "Alpha GF", datum: "2026-12-15" },
        },
      },
    });
    const mandantB = basisBetrieb({
      id: "m-kunde-B",
      name: "Kunde Beta",
      tarif: "basis",
      pakete: [],
      preisgestaltung: {},
    });

    expect(pruefeTarifZugriff({ betrieb: mandantA, funktionsNr: "M1", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: mandantA, funktionsNr: "R16", stichtag: "2027-01-15", durchsetzung: "strikt" }).status).toBe(200);

    const bM1 = pruefeTarifZugriff({ betrieb: mandantB, funktionsNr: "M1", stichtag: "2027-01-15", durchsetzung: "strikt" });
    const bR16 = pruefeTarifZugriff({ betrieb: mandantB, funktionsNr: "R16", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(bM1.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    expect(bR16.code).toBe(TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT);
    const json = JSON.stringify([bM1, tarifFehlerAntwort(bM1), bR16, tarifFehlerAntwort(bR16)]);
    expect(json).not.toContain("m-geheim-A");
    expect(json).not.toContain("Geheimfirma Alpha");
    expect(json).not.toContain("Alpha GF");
  });
});

describe("W-OP-48 (D-08) — 2026-12-21-Parität: tarifHatFunktion, funktionErlaubtFuerBetrieb & Shadow-Telemetrie", () => {
  it("tarifHatFunktion deckt 2026-12-21-Mindesttarife inkl. semantischer Schlüssel und Plattformfunktionen ab, ohne funktionenDerVersion zu ändern", () => {
    expect(funktionenDerVersion(PREISVERSION_2027)).toEqual({ T6: "pro", R7: "basis", R8: "basis" });

    // Basis vs. Business (pro) vs. Enterprise/Corporate/Individual
    for (const nr of ["T6", "betriebsmittel", "lohnvorbereitung", "lohnexport", "belastungsanalyse", "monatsabschluss_erweitert", "qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote", "P6", "P9", "P10", "P21", "T3", "T4", "T5", "T7", "R4", "R6", "R12", "R13", "S4", "S5", "S6", "S7", "S8"]) {
      expect(tarifHatFunktion(PREISVERSION_2027, "basis", nr), `basis/${nr}`).toBe(false);
      expect(tarifHatFunktion(PREISVERSION_2027, "pro", nr), `pro/${nr}`).toBe(true);
      expect(tarifHatFunktion(PREISVERSION_2027, "enterprise", nr), `enterprise/${nr}`).toBe(true);
      expect(tarifHatFunktion(PREISVERSION_2027, "corporate", nr), `corporate/${nr}`).toBe(true);
      expect(tarifHatFunktion(PREISVERSION_2027, "individual", nr), `individual/${nr}`).toBe(true);
    }
    for (const nr of ["R14", "S11", "F8"]) {
      expect(tarifHatFunktion(PREISVERSION_2027, "basis", nr), `basis/${nr}`).toBe(false);
      expect(tarifHatFunktion(PREISVERSION_2027, "pro", nr), `pro/${nr}`).toBe(false);
      expect(tarifHatFunktion(PREISVERSION_2027, "enterprise", nr), `enterprise/${nr}`).toBe(true);
      expect(tarifHatFunktion(PREISVERSION_2027, "corporate", nr), `corporate/${nr}`).toBe(true);
      expect(tarifHatFunktion(PREISVERSION_2027, "individual", nr), `individual/${nr}`).toBe(true);
    }
    // Paket- und Intelligence-Funktionen sowie Unbekanntes bleiben in tarifHatFunktion false
    for (const nr of ["M1", "M2", "M3", "K1", "R15", "R16", "X99", "__proto__"]) {
      expect(tarifHatFunktion(PREISVERSION_2027, "individual", nr), `individual/${nr}`).toBe(false);
    }
    // Historische Version 2026-12-19 bleibt unverändert
    expect(tarifHatFunktion(PREISVERSION_1219, "pro", "lohnvorbereitung")).toBe(false);
    expect(tarifHatFunktion(PREISVERSION_1219, "enterprise", "F8")).toBe(false);
  });

  it("respektiert explizite Alias-Verschärfung in dynamischer Folgeversion gleichermaßen in tarifHatFunktion und funktionErlaubtFuerBetrieb", () => {
    const versionId = "2027-08-01";
    const daten = kopie(PREISVERSIONEN[PREISVERSION_2027]);
    daten.id = versionId;
    daten.gueltigAb = versionId;
    daten.funktionen = { T6: "enterprise", S6: "enterprise" };
    preisCacheAktualisieren({
      versionen: { [versionId]: { status: "aktiv", gueltigAb: versionId, daten } },
      aktivVersionId: versionId,
    });

    const pro = basisBetrieb({ preisversion: versionId, tarif: "pro" });
    const ent = basisBetrieb({ preisversion: versionId, tarif: "enterprise" });
    expect(tarifHatFunktion(versionId, "pro", "betriebsmittel")).toBe(false);
    expect(tarifHatFunktion(versionId, "enterprise", "betriebsmittel")).toBe(true);
    expect(tarifHatFunktion(versionId, "pro", "lohnvorbereitung")).toBe(false);
    expect(tarifHatFunktion(versionId, "enterprise", "lohnexport")).toBe(true);
    expect(funktionErlaubtFuerBetrieb(versionId, pro, "betriebsmittel", { stichtag: "2027-08-15" })).toBe(false);
    expect(funktionErlaubtFuerBetrieb(versionId, ent, "betriebsmittel", { stichtag: "2027-08-15" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(versionId, pro, "lohnvorbereitung", { stichtag: "2027-08-15" })).toBe(false);
    expect(funktionErlaubtFuerBetrieb(versionId, ent, "lohnvorbereitung", { stichtag: "2027-08-15" })).toBe(true);
  });

  it("funktionErlaubtFuerBetrieb ist paritätisch zu pruefeTarifZugriff bei tarifVerlauf, Paketmodulen (M1..M12/K1..K4) und Aliasen", () => {
    const downgrade = basisBetrieb({
      tarif: "basis",
      tarifVerlauf: [{
        ab: "2027-02",
        von_tarif: "enterprise",
        zu_tarif: "basis",
        datum: "2027-01-10",
        von: "Betreiber",
        zustimmung: "AZ-PAR",
      }],
    });
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, downgrade, "F8", { stichtag: "2027-01-20" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, downgrade, "F8", { stichtag: "2027-02-01" })).toBe(false);

    const paketeListe = [[], ["sicherheit"], ["pflege"], ["pflegeeinrichtungen"], ["klinik"], ["krankenhaus"], ["industrie"]];
    const module = ["M1", "M2", "M3", "K1", "M4", "M5", "K2", "M6", "M7", "M8", "M9", "K3", "M10", "M11", "M12", "K4"];
    for (const pakete of paketeListe) {
      const m = basisBetrieb({ tarif: "basis", pakete });
      for (const nr of module) {
        const erwartet = pruefeTarifZugriff({ betrieb: m, funktionsNr: nr, stichtag: "2027-01-15", durchsetzung: "strikt" }).erlaubt;
        const ist = funktionErlaubtFuerBetrieb(PREISVERSION_2027, m, nr, { stichtag: "2027-01-15" });
        expect(ist, `${pakete.join(",") || "ohne"}/${nr}`).toBe(erwartet);
      }
    }
    // Betriebsrat darf R15 auch über Alias intelligence-steuerung nutzen
    const brAlias = pruefeTarifZugriff({
      betrieb: basisBetrieb(),
      funktionsNr: "intelligence-steuerung",
      stichtag: "2027-01-15",
      rolle: "betriebsrat",
      durchsetzung: "strikt",
    });
    expect(brAlias.erlaubt).toBe(true);
    expect(brAlias.status).toBe(200);
  });

  it("tarifShadowEreignis erzeugt ein rein PII-freies Shadow-Telemetrie-Ereignis nur bei waereBlockiert", () => {
    const basis = basisBetrieb({ id: "m-geheim-99", name: "Geheim GmbH" });
    const erlaubt = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "R7", stichtag: "2027-01-15", durchsetzung: "protokoll" });
    expect(tarifShadowEreignis(erlaubt, { pfad: "/api/stempeln", rolle: "leitung" })).toBeNull();

    const shadow = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "M2", stichtag: "2027-01-15", durchsetzung: "protokoll" });
    const ev = tarifShadowEreignis(shadow, { pfad: "/api/wachbuch", rolle: "leitung" });
    expect(ev).toEqual({
      ereignis: "tarif-shadow-waere-blockiert",
      funktionsNr: "M2",
      code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT,
      stufe: 7,
      versionId: PREISVERSION_2027,
      tarif: "basis",
      durchsetzung: "protokoll",
      pfad: "/api/wachbuch",
      rolle: "leitung",
    });
    expect(Object.isFrozen(ev)).toBe(true);
    expect(JSON.stringify(ev)).not.toContain("m-geheim-99");
    expect(JSON.stringify(ev)).not.toContain("Geheim GmbH");

    const strikt = pruefeTarifZugriff({ betrieb: basis, funktionsNr: "M2", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(tarifShadowEreignis(strikt, { pfad: "/api/wachbuch", rolle: "leitung" })).toBeNull();
  });

  it("Review P1-1 & P2-1: Golden-Test <= 2026-12-19 bewahrt Altverhalten; gekündigtes kanonisches Paket bleibt über Alias gesperrt", () => {
    // P1-1: Alle historischen Versionen <= 2026-12-19 nutzen ausschließlich betrieb.tarif + pid + PAKET_BENOETIGTE_FUNKTIONEN
    const histDowngrade = {
      tarif: "basis",
      tarifVerlauf: [{
        ab: "2026-12",
        von_tarif: "pro",
        zu_tarif: "basis",
        datum: "2026-11-25",
        von: "Betreiber",
        zustimmung: "AZ-HIST",
      }],
      pakete: ["pflegeeinrichtungen", "sicherheit"],
    };
    for (const vId of [ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219]) {
      // tarifVerlauf darf in historischen Versionen NICHT eingreifen
      expect(funktionErlaubtFuerBetrieb(vId, histDowngrade, "T6", { stichtag: "2026-11-28" }), `${vId}/T6-verlauf`).toBe(false);
      // Alias pflegeeinrichtungen und PAKET_MODUL_FUNKTIONEN (M1) dürfen in historischen Versionen NICHT greifen
      expect(funktionErlaubtFuerBetrieb(vId, histDowngrade, "fachkraftquote", { stichtag: "2026-11-28" }), `${vId}/alias`).toBe(false);
      expect(funktionErlaubtFuerBetrieb(vId, histDowngrade, "M1", { stichtag: "2026-11-28" }), `${vId}/M1`).toBe(false);
      // Bisheriges Altverhalten: direktes Paket "pflege" schaltet fachkraftquote frei
      expect(funktionErlaubtFuerBetrieb(vId, { tarif: "basis", pakete: ["pflege"] }, "fachkraftquote", { stichtag: "2026-11-28" }), `${vId}/pflege`).toBe(true);
    }

    // P2-1: Gekündigtes kanonisches Paket darf über Alias (oder paketEnthaelt) ohne Tarif nicht freigeschaltet bleiben
    const aliasGekuendigt = basisBetrieb({
      tarif: "basis",
      pakete: ["pflegeeinrichtungen"],
      preisgestaltung: {
        paketKuendigungen: {
          pflege: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" },
        },
      },
    });
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, aliasGekuendigt, "M4", { stichtag: "2026-12-31" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, aliasGekuendigt, "M4", { stichtag: "2027-01-01" })).toBe(false);
    expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, aliasGekuendigt, "fachkraftquote", { stichtag: "2027-01-01" })).toBe(false);

    // Dynamische Version mit paketEnthaelt: gekündigtes Unterpaket darf nicht durch ein fremdes Bündel entsperrt werden
    const dynId = "2027-09-01";
    const dynDaten = kopie(PREISVERSIONEN[PREISVERSION_2027]);
    dynDaten.id = dynId;
    dynDaten.gueltigAb = dynId;
    dynDaten.pakete = { ...dynDaten.pakete, sicherheit_bundle: 129 };
    dynDaten.paketEnthaelt = { ...dynDaten.paketEnthaelt, sicherheit_bundle: ["sicherheit"] };
    preisCacheAktualisieren({
      versionen: { [dynId]: { status: "aktiv", gueltigAb: dynId, daten: dynDaten } },
      aktivVersionId: dynId,
    });
    const bundleMitGekuendigt = basisBetrieb({
      preisversion: dynId,
      tarif: "basis",
      pakete: ["sicherheit_bundle"],
      preisgestaltung: {
        paketKuendigungen: {
          sicherheit: { bis: "2027-09", zum: "2027-10", von: "Betreiber", datum: "2027-09-10" },
        },
      },
    });
    expect(funktionErlaubtFuerBetrieb(dynId, bundleMitGekuendigt, "M2", { stichtag: "2027-09-30" })).toBe(true);
    expect(funktionErlaubtFuerBetrieb(dynId, bundleMitGekuendigt, "M2", { stichtag: "2027-10-01" })).toBe(false);
  });
});
