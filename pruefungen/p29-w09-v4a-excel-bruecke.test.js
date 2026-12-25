/* ==========================================================================
   P29-W09 (64-V4-A) — V4-Kat.-A Excel-Brücke & Katalog-Parität

   Prüft mit ausschließlich synthetischen Daten und ohne lokale Benutzerpfade:
     1. Keine eingecheckte Excel-Übergangsdatei (*.xlsx / *.xls) im Repo
     2. BE-02-Tarifdeckel (19/39/89/15 €, 1000/2500/5000/500 Cr, 8/20/35/4 €)
        sowie Trennung zu PREISVERSION_2027 (apiBudget/budgetMikroEuro === null)
     3. Grundtarife (89/249/599/999/1.299 €), Kapazitäten, Add-ons, Support,
        Einrichtung, Services & Regeln gegen website/preise.json
     4. Exakt 8 aktive Z5-Branchenpakete (inkl. Fachmodule) & 13 zurückgestellte
        Z1-Pakete inkl. Alias-/Doppelberechnungsschutz & Z1-Ausblick
     5. Härtung der V4-A-Übergangshelfer:
        - preismigration-2027.mjs (Trimming, NaN/Infinity/-1 fail-closed)
        - vertragsstatus-ablage.mjs (EINTRAG_BEKANNT gegen Zusatzfelder im Anker)
        - vertragsstatus.mjs & vertragsannahme-anker.mjs (synthetischer Rundlauf)
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect, afterAll } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisversion,
  prioritySupportStatus,
} from "../server/lib/preise.mjs";
import {
  MIKRO_JE_EURO,
  TARIFE,
  ZUSATZPAKET,
  TARIFE_2027,
  NACHBUCHUNGEN_2027,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";
import {
  mandantenBudgetGrenzen,
  geminiKundenCreditStand,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  paketZustand,
  paketBuchbar,
} from "../server/lib/paketstand.mjs";
import { TESTTAGE, PILOT_FREITAGE } from "../server/lib/testbetrieb.mjs";
import { ZAHLUNGSZIEL_STANDARD_TAGE } from "../server/lib/zahlungsverzug.mjs";
import { angebotRechnen } from "../server/funktionen/grosskunden.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  VERTRAG_FELDER_OHNE_PERSONEN,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
  abrechnungPruefen,
} from "../server/lib/vertragsstatus.mjs";
import {
  vertragAnkerSiegel,
  vertragAnkerValidieren,
  vertragSchreiben,
  vertragLesen,
  vertragsKennungenPruefen,
} from "../server/lib/vertragsstatus-ablage.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WEB_PREISE = JSON.parse(readFileSync(path.join(WURZEL, "website/preise.json"), "utf8"));
const V27 = preisversion(PREISVERSION_2027);
const SYNTH_PFEFFER = ["pfeffer", "p29", "w09", "nur", "synthetisch", "0123456789"].join("-");

const Z5_SOLL = [
  ["pflegeeinrichtungen", 49, "standard"],
  ["ambulante_pflege", 49, "standard"],
  ["sicherheit", 99, "professional"],
  ["industrie", 99, "professional"],
  ["logistik", 99, "professional"],
  ["werk_objektschutz", 99, "professional"],
  ["komplexe_wechselschicht", 99, "professional"],
  ["krankenhaus", 149, "specialized"],
];

const Z1_SOLL = [
  ["gastronomie", 49, "standard"],
  ["hotellerie", 49, "standard"],
  ["einzelhandel", 49, "standard"],
  ["reinigung", 49, "standard"],
  ["veranstaltung", 49, "standard"],
  ["freizeit_sport", 49, "standard"],
  ["transport_verkehr", 99, "professional"],
  ["feuerwehr", 149, "specialized"],
  ["krankentransport", 149, "specialized"],
  ["leitstellen", 199, "specialized"],
  ["rettungsdienst", 199, "specialized"],
  ["luftrettung", 249, "specialized"],
  ["komplexe_bos", 249, "specialized"],
];

const tempDirs = [];

function memStore() {
  const m = new Map();
  return {
    async get(k, opts) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return opts && opts.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      m.set(k, structuredClone(v));
    },
    async delete(k) {
      m.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
      };
    },
  };
}

function findeExcelDateien(verz, tiefe = 0) {
  if (tiefe > 3) return [];
  const treffer = [];
  for (const eintrag of readdirSync(verz, { withFileTypes: true })) {
    if (eintrag.name === "node_modules" || eintrag.name === ".git") continue;
    const voll = path.join(verz, eintrag.name);
    if (eintrag.isDirectory()) {
      treffer.push(...findeExcelDateien(voll, tiefe + 1));
    } else if (/\.xlsx?$/i.test(eintrag.name)) {
      treffer.push(path.relative(WURZEL, voll));
    }
  }
  return treffer;
}

afterAll(async () => {
  for (const d of tempDirs.splice(0)) {
    await rm(d, { recursive: true, force: true });
  }
});

describe("P29-W09 (64-V4-A): Excel-Brücke — Repo-Hygiene & BE-02", () => {
  it("enthält keine eingecheckte Excel-Übergangsdatei im Repository", () => {
    expect(findeExcelDateien(WURZEL)).toEqual([]);
  });

  it("wahrt die verbindlichen BE-02-Deckel (19/39/89/15 €, 1000/2500/5000/500 Cr, 8/20/35/4 €) ohne Leck an Kunden", () => {
    expect(GEMINI_TARIF_DECKEL_BE02).toEqual({
      intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO, restEuro: 11 },
      plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO, restEuro: 19 },
      max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO, restEuro: 54 },
      zusatzpaket: { preisNettoEuro: 15, credits: 500, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO, restEuro: 11 },
    });

    expect(TARIFE.intelligence).toEqual({ preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO });
    expect(TARIFE.plus).toEqual({ preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO });
    expect(TARIFE.max).toEqual({ preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO });
    expect(ZUSATZPAKET).toMatchObject({
      preisNettoEuro: 15,
      credits: 500,
      budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
      buchbar: false,
    });

    for (const vid of [PREISVERSION_1211, PREISVERSION_1219]) {
      const v = preisversion(vid);
      expect(v.intelligence.map((x) => [x.id, x.preis, x.credits, x.apiBudget])).toEqual([
        ["intelligence", 19, 1000, 8],
        ["plus", 39, 2500, 20],
        ["max", 89, 5000, 35],
      ]);
      expect(v.creditZusatzpaket).toEqual({ credits: 500, preis: 15, apiBudgetErhoehung: 4 });
    }

    const kombiniert = mandantenBudgetGrenzen({ tarifId: "plus", zusatzpakete: 2 });
    expect(kombiniert).toMatchObject({
      preisNettoEuro: 69,
      credits: 3500,
      budgetMikroEuro: 28 * MIKRO_JE_EURO,
      restErloesEuro: 41,
    });

    const kundensicht = geminiKundenCreditStand({ tarifId: "plus", zusatzpakete: 2, verbrauchCredits: 1000 });
    expect(kundensicht).toMatchObject({ creditsGesamt: 3500, creditsVerbraucht: 1000, creditsRest: 2500 });
    expect(Object.keys(kundensicht)).not.toContain("budgetMikroEuro");
    expect(Object.keys(kundensicht)).not.toContain("apiBudget");
    expect(Object.keys(kundensicht)).not.toContain("restErloesEuro");
  });

  it("hält PREISVERSION_2027-Intelligence (19/49/99/199/399 €, Nachbuchungen) strikt ohne erfundenes apiBudget", () => {
    expect(V27.intelligence.map((x) => [x.id, x.preis, x.credits, x.apiBudget])).toEqual([
      ["assist", 19, 500, null],
      ["smart", 49, 2000, null],
      ["intel_pro", 99, 5000, null],
      ["advanced", 199, 12000, null],
      ["intel_enterprise", 399, null, null],
    ]);
    for (const eintrag of Object.values(TARIFE_2027)) {
      expect(eintrag.budgetMikroEuro).toBeNull();
    }
    expect(V27.creditZusatzpaket).toEqual({ einheiten: 500, credits: 500, preis: 15, apiBudgetErhoehung: null });
    expect(NACHBUCHUNGEN_2027.map((n) => [n.id, n.einheiten, n.preisNettoEuro])).toEqual([
      ["nach_500", 500, 15],
      ["nach_1000", 1000, 25],
      ["nach_2500", 2500, 49],
      ["nach_5000", 5000, 89],
      ["nach_10000", 10000, 159],
    ]);
  });
});

describe("P29-W09 (64-V4-A): Grundtarife, Branchenpakete (8 Z5 / 13 Z1) & Regeln", () => {
  it("stimmt bei Grundtarifen (89/249/599/999/1.299 €), Zusatzpreisen, Support & Regeln mit website/preise.json überein", () => {
    expect(V27.tarife.map((t) => [
      t.id, t.grund, t.maxMitarbeiter, t.planerInklusive, t.standorteInklusive,
      t.kostenloseBetriebsleiter, t.paketeInklusive, t.wachstumsschutzMaxMitarbeiter, t.wachstumsschutzTage,
    ])).toEqual([
      ["basis", 89, 50, 2, 1, 1, 0, 55, 69],
      ["pro", 249, 150, 3, 2, 1, 0, 165, 69],
      ["enterprise", 599, 300, 6, 4, 1, 2, 330, 69],
      ["corporate", 999, 500, 10, 6, 1, 3, 550, 69],
      ["individual", 1299, null, null, null, 1, null, null, 69],
    ]);

    expect(WEB_PREISE.version).toBe(AKTUELLE_PREISVERSION);
    expect(WEB_PREISE.tarife.liste.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89], ["pro", 249], ["enterprise", 599], ["corporate", 999],
    ]);
    expect(WEB_PREISE.individual).toMatchObject({ id: "individual", grund: 1299, abPreis: true, aufAnfrage: true });

    expect([V27.zusatzPlaner, V27.zusatzStandort, V27.zusatzBetriebsleiter]).toEqual([29, 49, 39]);
    expect([V27.addons.branding.preis, V27.addons.spezialberichte.preis, V27.addons.sso.preis, V27.addons.dediziert.preis]).toEqual([49, 49, 99, null]);
    expect(V27.support.map((s) => [s.id, s.preis, s.aktiv])).toEqual([
      ["standard", 0, true], ["premium", 149, true], ["priority", 349, false],
    ]);
    expect(prioritySupportStatus(PREISVERSION_2027)).toMatchObject({ aktiv: false, buchung_aktiv: false });

    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(V27.rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(V27.rabatte.pilot).toMatchObject({ prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60 });
    expect(V27.inklusivAnrechnung).toBe(99);
    expect(V27.wachstumsschutz).toMatchObject({ tage: 69, toleranzProzent: 10 });
  });

  it("führt exakt 8 aktive Z5-Branchenpakete (inkl. Fachmodule) und 13 zurückgestellte Z1-Pakete", () => {
    const eigenstaendig = Object.keys(V27.pakete).filter((id) => !Object.hasOwn(V27.paketAliase, id));
    expect(eigenstaendig).toHaveLength(21);
    expect(Object.keys(PAKET_FREIGABEN)).toHaveLength(8);

    const webMap = new Map(WEB_PREISE.pakete.liste.map((p) => [p.id, p]));
    const z5Ids = eigenstaendig.filter((id) => paketZustand(id) === 5);
    const z1Ids = eigenstaendig.filter((id) => paketZustand(id) === 1);
    expect(z5Ids).toHaveLength(8);
    expect(z1Ids).toHaveLength(13);

    for (const [id, preis, kat] of Z5_SOLL) {
      expect(V27.pakete[id], id).toBe(preis);
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(webMap.get(id), id).toMatchObject({ preis, kategorie: kat, stufe: "buchbar" });
    }
    for (const [id, preis, kat] of Z1_SOLL) {
      expect(V27.pakete[id], id).toBe(preis);
      expect(paketZustand(id), id).toBe(1);
      expect(paketBuchbar(id), id).toBe(false);
      expect(webMap.get(id), id).toMatchObject({ preis, kategorie: kat, stufe: "geplant" });
    }

    // Die 4 gegenüber Excel-Stand 22.12.2026 am 24.12.2026 auf Z5 hochgestuften Pakete besitzen ihre Fachmodule.
    for (const [paketId, modulId] of [
      ["ambulante_pflege", "tourenplan"],
      ["logistik", "lagerwellen"],
      ["werk_objektschutz", "revierkontrolle"],
      ["komplexe_wechselschicht", "wechselschicht"],
    ]) {
      const modul = BRANCHENMODULE.find((m) => m.id === modulId);
      expect(modul, modulId).toBeTruthy();
      expect(modul.pakete, modulId).toContain(paketId);
    }

    // Alias- & Doppelberechnungsschutz + Z1-Kennzeichnung im Angebotsrechner
    expect(V27.paketAliase).toEqual({ pflege: "pflegeeinrichtungen", klinik: "krankenhaus" });
    const erg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "pro",
      planer: 3,
      betriebsleiter: 1,
      standortPersonen: [50, 50],
      pakete: ["krankenhaus", "pflegeeinrichtungen", "gastronomie"],
    });
    expect(erg.ok).toBe(true);
    expect(erg.berechnung.geplantePakete).toEqual(["gastronomie"]);
    expect(erg.berechnung.doppelberechnungSchutz).toEqual([
      { paket: "pflegeeinrichtungen", enthaltenIn: "krankenhaus", ersparnis: 49 },
    ]);
  });
});

describe("P29-W09 (64-V4-A): Härtung der Übergangshilfen (Migration & Vertragsanker)", () => {
  it("migrationTrockenlauf normalisiert Whitespace in preisversion und meldet ungültige Grenzwerte fail-closed", () => {
    const bestand = {
      mandanten: [
        { id: "m-trim", tarif: "basis", preisversion: ` ${PREISVERSION_1219} `, aktiveMitarbeiter: 100 },
        { id: "m-nan", tarif: "basis", preisversion: PREISVERSION_2027, aktiveMitarbeiter: Number.NaN },
        { id: "m-inf", tarif: "basis", preisversion: PREISVERSION_2027, maxMitarbeiter: Number.POSITIVE_INFINITY, aktiveMitarbeiter: 20 },
        { id: "m-neg", tarif: "basis", preisversion: PREISVERSION_2027, maxMitarbeiter: -5, aktiveMitarbeiter: 10 },
      ],
      rechnungen: [{ nummer: "RE-SYNTH-1", brutto: 89 }],
    };

    const lauf1 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    const lauf2 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    expect(lauf1.aenderungen).toEqual([]);
    expect(lauf1.rechnungenUnveraendert).toBe(1);
    expect(lauf1.bestandHash).toBe(lauf2.bestandHash);

    expect(lauf1.altvertraegeUnveraendert[0]).toMatchObject({
      mandantId: "m-trim",
      preisversion: PREISVERSION_1219,
      unveraendert: true,
    });
    expect(lauf1.rechtsverlustRisiken.find((r) => r.mandantId === "m-trim")).toMatchObject({
      alteGrenze: 100,
      neueGrenze: 50,
      bestandsschutzErforderlich: true,
      rechteVerloren: false,
      empfohlenerOverride: { maxMitarbeiter: 100 },
    });

    for (const id of ["m-nan", "m-inf", "m-neg"]) {
      expect(lauf1.rechtsverlustRisiken.find((r) => r.mandantId === id), id).toMatchObject({
        bestandsschutzErforderlich: true,
        rechteVerloren: false,
        ungueltigeGrenzwerte: true,
        empfohlenerOverride: null,
      });
    }
  });

  it("vertragsstatus-ablage weist Zusatzfelder im Ankereintrag trotz gültigem Siegel ab und wahrt Kennungseindeutigkeit", async () => {
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(VERTRAG_FELDER_OHNE_PERSONEN).toBe(true);

    const zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-p29-w09-"));
    tempDirs.push(zustandVerz);
    const store = memStore();

    const v0 = vertragAnlegen({
      raum: "r-synth",
      mandantId: "m-synth-1",
      heute: "2027-01-02",
      durch: "betreiber-synth",
      kundenId: "KD-SYNTH-001",
      vertragsId: "VT-SYNTH-001",
      gruendungInVorbereitung: true,
    });
    expect(v0.ok).toBe(true);
    expect(vertragPruefen(v0.vertrag)).toEqual({ ok: true });
    expect(statusWechseln(v0.vertrag, {
      nach: "aktiv",
      am: "2027-01-02",
      heute: "2027-01-02",
      durch: "betreiber-synth",
      vertragsbeginn: "2027-01-02",
    })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(abrechnungPruefen(v0.vertrag)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    await vertragSchreiben(store, v0.vertrag, { zustandVerz, pfeffer: SYNTH_PFEFFER, am: "2027-01-02T10:00:00.000Z" });
    expect(await vertragLesen(store, "r-synth", "m-synth-1", { zustandVerz, pfeffer: SYNTH_PFEFFER }))
      .toMatchObject({ ok: true, verankert: true });
    expect(await vertragsKennungenPruefen(
      store,
      { raum: "r-synth", mandantId: "m-synth-2", kundenId: "kd-synth-001" },
      { zustandVerz, pfeffer: SYNTH_PFEFFER },
    )).toMatchObject({ ok: false, code: "KUNDEN_ID_VERGEBEN", status: 409 });

    // Neu gesiegelter Anker mit unerwartetem Zusatzfeld in einem Vertragseintrag muss scheitern
    const { readFile } = await import("node:fs/promises");
    const anker = JSON.parse(await readFile(path.join(zustandVerz, "vertragsstatus-anker.json"), "utf8"));
    const eintragKey = Object.keys(anker.vertraege)[0];
    anker.vertraege[eintragKey].extra = "verboten";
    anker.siegel = vertragAnkerSiegel(anker, SYNTH_PFEFFER);
    expect(() => vertragAnkerValidieren(anker, { pfeffer: SYNTH_PFEFFER })).toThrow(/beschädigt/);
  });
});
