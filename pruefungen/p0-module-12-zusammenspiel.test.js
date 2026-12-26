/* ==========================================================================
   P0-3 — Vertiefte Fach- & Randfall-Verifikation aller 12 Branchenmodule
          im Zusammenspiel mit P0-A / P0-B / P0-C (echte Verhaltenstests)

   Testbasis: die 4 Branchen-QA-Betriebe aus werkzeug/qa-abnahme/seed-qa.mjs:
     - qa-sicherheit-99   (99 MA, Basis 79 €, Paket sicherheit, § 34a GewO)
     - qa-pflege-199      (199 MA, Business 199 €, 2 Standorte 100+99, Pflege ≥50 % FK)
     - qa-klinik-499      (499 MA, Enterprise 379 €, 4 Standorte, 12/12 Module)
     - qa-industrie-1000  (1.000 MA, Großkunde, 5 Werke, Paket industrie)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  baueSicherheit99Mandant,
  bauePflege199Mandant,
  baueKlinik499Mandant,
  baueIndustrie1000Mandant,
  QA_ALLE_MODULE,
} from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import { s34aFehlt, s34aEinrichten } from "../server/lib/s34a.mjs";
import { pruefeObjekte, pruefePostenPlan } from "../server/lib/modul-posten.mjs";
import { pruefeWachbuchEintrag, wachbuchListe } from "../server/lib/modul-wachbuch.mjs";
import { objektberichtDaten } from "../server/lib/modul-objektbericht.mjs";
import { pruefeBereiche, pruefeBereichsPlan } from "../server/lib/modul-bereichsplan.mjs";
import { pruefePflegeNiveaus } from "../server/lib/modul-pflegequal.mjs";
import { pruefeBereitschaftStufe, pruefeBereitschaftEintrag } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeGeteiltenDienst } from "../server/lib/modul-geteilterdienst.mjs";
import { pruefeFunktionsbereiche, pruefeFunktionsPlan } from "../server/lib/modul-funktionsdienst.mjs";
import { pruefeRotationEintrag } from "../server/lib/modul-rotation.mjs";
import { pruefeAnlage } from "../server/lib/modul-anlagen.mjs";
import { pruefeMaschinenKompetenz } from "../server/lib/modul-maschinenqual.mjs";
import { pruefeKontiModell } from "../server/lib/modul-kontimodelle.mjs";
import { PREISVERSION_1219, passenderTarif, preisRechnen } from "../server/lib/preise.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { bestandAlsModell, modellById } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";
import { bewerteKandidat, vergleicheKandidaten } from "../server/lib/engine/dienstmodell-bewertung.mjs";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE,
  ketteAnlegen,
  zustandWechseln,
  erkenneUnterbesetzungen,
  baueNeutraleAnfrageMitteilung,
} from "../server/lib/ausfallkette.mjs";

const STICHTAG = "2026-12-20";

describe("P0-3 Paketgrenzen & Doppelberechnungsschutz (2026-12-19)", () => {
  it("ordnet 99 / 199 (100+99) / 499 / 1.000 MA exakt den Tarifgrenzen zu", () => {
    const t99 = passenderTarif(PREISVERSION_1219, { planer: 2, standortPersonen: [99] });
    expect(t99.tarif).toBe("basis");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "basis", planer: 2, standortPersonen: [99], pakete: ["sicherheit"] }).gesamt).toBe(158);

    const t199 = passenderTarif(PREISVERSION_1219, { planer: 3, standortPersonen: [100, 99] });
    expect(t199.tarif).toBe("pro");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 3, standortPersonen: [100, 99], pakete: ["pflege"] }).gesamt).toBe(238);

    const t499 = passenderTarif(PREISVERSION_1219, { planer: 6, standortPersonen: [130, 125, 124, 120] });
    expect(t499.tarif).toBe("enterprise");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 6, standortPersonen: [130, 125, 124, 120], pakete: ["klinik", "pflege"] }).gesamt).toBe(379);

    const t1000 = passenderTarif(PREISVERSION_1219, { planer: 8, standortPersonen: [200, 200, 200, 200, 200] });
    expect(t1000.tarif).toBe("individuell");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 8, standortPersonen: [200, 200, 200, 200, 200] }).individuellesAngebot).toBe(true);
  });

  it("Doppelberechnungsschutz: klinik enthält pflege (keine Doppelabrechnung)", () => {
    const mitBeiden = preisRechnen(PREISVERSION_1219, {
      tarif: "pro", planer: 3, standortPersonen: [100, 99], pakete: ["klinik", "pflege"],
    });
    const nurKlinik = preisRechnen(PREISVERSION_1219, {
      tarif: "pro", planer: 3, standortPersonen: [100, 99], pakete: ["klinik"],
    });
    expect(mitBeiden.gesamt).toBe(nurKlinik.gesamt);
  });
});

describe("P0-3 Sicherheit (99 MA, § 34a GewO, Paketgrenzen & P0-A/B/C)", () => {
  it("aktiviert nur Sicherheitsmodule (Industrie-Module fail-closed aus) und prüft § 34a GewO", () => {
    const m = baueSicherheit99Mandant({ stichtag: STICHTAG });
    expect(m.personen).toHaveLength(99);
    expect(modulAktiv(m, "posten")).toBe(true);
    expect(modulAktiv(m, "wachbuch")).toBe(true);
    expect(modulAktiv(m, "objektbericht")).toBe(true);
    expect(modulAktiv(m, "anlagen")).toBe(false);
    expect(modulAktiv(m, "maschinenqual")).toBe(false);

    const aktiv34 = s34aEinrichten(structuredClone(m), { seit: STICHTAG, von: "leitung" });
    const ohneNachweis = aktiv34.personen[1];
    const bewachungDa = { id: "P1", name: "Objektschutz Tor", s34a: "sachkunde", start: "06:00", ende: "14:00" };
    const fehlt = s34aFehlt(aktiv34, ohneNachweis, bewachungDa, () => false);
    expect(fehlt).toBeTruthy();
    expect(fehlt.art).toBe("sachkunde");
    expect(fehlt.fehlt.length).toBeGreaterThanOrEqual(1);

    const reife = planungsreife({ mandant: m, heute: STICHTAG });
    expect(reife).toBeTruthy();
    const sim = simuliereDienstmodell(m, bestandAlsModell(m), { stichtag: STICHTAG, horizont: "monat" });
    const bew = bewerteKandidat(sim);
    expect(bew.kategorien.kostenindikation.status).toBe("nicht_bewertbar");
  });
});

describe("P0-3 Pflege (199 MA, 2 Standorte 100+99, Fachkraftquote >= 50 %)", () => {
  it("bestätigt Standortverteilung, >= 50 % Fachkräfte, Pflegequal & P0-B-Bewertung", () => {
    const m = bauePflege199Mandant({ stichtag: STICHTAG });
    expect(m.personen).toHaveLength(199);
    expect(m.personen.filter((p) => p.bereich === "e1")).toHaveLength(100);
    expect(m.personen.filter((p) => p.bereich === "e2")).toHaveLength(99);
    expect(modulAktiv(m, "pflegequal")).toBe(true);
    expect(modulAktiv(m, "posten")).toBe(false);

    const fkId = m.qualifikationen.find((q) => q.fachkraft).id;
    const fkZahl = m.personen.filter((p) => Array.isArray(p.qualifikationen) && p.qualifikationen.includes(fkId)).length;
    expect(fkZahl / m.personen.length).toBeGreaterThanOrEqual(0.5);

    const s1 = simuliereDienstmodell(m, bestandAlsModell(m), { stichtag: STICHTAG, horizont: "monat" });
    const s2 = simuliereDienstmodell(m, modellById("vier-x-vier-entzerrt"), { stichtag: STICHTAG, horizont: "monat" });
    const rang = vergleicheKandidaten([s1, s2]);
    expect(rang).toHaveLength(2);
    expect(rang[0].rang).toBe(1);
    expect(rang[0].erklaerSaetze.length).toBeGreaterThan(0);
  });
});

describe("P0-3 Klinik (499 MA, alle 12 Branchenmodule + P0-C Datenschutz/Zustandsmaschine)", () => {
  it("validiert alle 12 Module und prüft P0-C fail-closed + PII-freie Anfrage", () => {
    const m = baueKlinik499Mandant({ stichtag: STICHTAG });
    expect(m.personen).toHaveLength(499);
    expect(QA_ALLE_MODULE).toHaveLength(12);
    for (const id of QA_ALLE_MODULE) {
      expect(modulAktiv(m, id), `Klinik-Modul ${id}`).toBe(true);
    }
    expect(pruefeObjekte(m.objekte)).toBeNull();
    expect(pruefePostenPlan(m.postenPlan)).toBeNull();
    const wb = wachbuchListe(m.wachbuch);
    for (const e of wb) expect(pruefeWachbuchEintrag(e, { objekte: m.objekte, liste: wb })).toBeNull();
    expect(objektberichtDaten(m, { objektId: "obj-1", von: "2026-12-18", bis: "2026-12-20", zugriff: "voll", dienstzeit: () => [] }).tage).toHaveLength(3);
    expect(pruefeBereiche(m.einheiten)).toBeNull();
    expect(pruefeBereichsPlan(m.bereichsPlan)).toBeNull();
    expect(pruefePflegeNiveaus(m.pflegeNiveaus, m.qualifikationen)).toBeNull();
    for (const s of m.bereitschaftStufen) expect(pruefeBereitschaftStufe(s, m.bereitschaftStufen)).toBeNull();
    for (const e of Object.values(m.bereitschaft)) expect(pruefeBereitschaftEintrag(e, m.bereitschaftStufen)).toBeNull();
    expect(pruefeGeteiltenDienst(m.dienstarten.find((d) => d.id === "GD"))).toBeNull();
    expect(pruefeFunktionsbereiche(m.funktionsbereiche)).toBeNull();
    expect(pruefeFunktionsPlan(m.funktionsPlan)).toBeNull();
    for (const r of Object.values(m.rotationen)) expect(pruefeRotationEintrag(r, { einheiten: m.einheiten })).toBeNull();
    for (const bm of m.betriebsmittel) expect(pruefeAnlage(bm)).toBeNull();
    for (const k of m.kompetenzen) expect(pruefeMaschinenKompetenz(k)).toBeNull();
    expect(pruefeKontiModell(m.schichtmodelle.find((s) => s.id === "sm-e1"))).toBeNull();

    // P0-C: Ausfallkette standardmäßig fail-closed, 13-Zustands-Maschine & PII-Schutz
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(Object.keys(AUSFALLKETTE_ZUSTAENDE)).toHaveLength(13);
    const ausgefallen = m.personen[10];
    const k0 = ketteAnlegen({
      id: "ak-p03", raum: "qa-abnahme", mandantId: m.id, datum: "2026-12-22",
      dienstId: m.dienstarten[0].id, soll: 4, fehlt: 1, ausloeser: "krankmeldung",
      dringlichkeit: "normal", freigabeRef: "bv-qa", jetzt: "2026-12-20T08:00:00.000Z",
      ausfallPersonId: ausgefallen.id,
    });
    const k1 = zustandWechseln(k0, AUSFALLKETTE_ZUSTAENDE.KANDIDATEN_GEPRUEFT, { jetzt: "2026-12-20T08:01:00.000Z" });
    expect(k1.status).toBe("KANDIDATEN_GEPRUEFT");
    expect(() => zustandWechseln(k0, AUSFALLKETTE_ZUSTAENDE.BESETZT, { jetzt: "2026-12-20T08:01:00.000Z" })).toThrow();

    const msg = baueNeutraleAnfrageMitteilung({
      kette: k1, personId: m.personen[20].id, da: m.dienstarten[0],
      fristBis: "2026-12-20T12:00:00.000Z", anfrageId: "anf-1",
    });
    const dump = JSON.stringify(msg);
    expect(dump).not.toContain(ausgefallen.nachname);
    expect(dump).not.toContain(ausgefallen.id);
    expect(dump).not.toMatch(/krank/i);

    const luecken = erkenneUnterbesetzungen(m, { heute: STICHTAG, tage: 3 });
    expect(Array.isArray(luecken)).toBe(true);
  });
});

describe("P0-3 Industrie (1.000 MA, 5 Werke, Großkunde & deterministischer Stresstest)", () => {
  it("aktiviert nur Industriemodule und simuliert 1.000 MA reproduzierbar", () => {
    const m = baueIndustrie1000Mandant({ stichtag: STICHTAG });
    expect(m.personen).toHaveLength(1000);
    expect(m.standorte).toHaveLength(5);
    expect(modulAktiv(m, "anlagen")).toBe(true);
    expect(modulAktiv(m, "maschinenqual")).toBe(true);
    expect(modulAktiv(m, "pflegequal")).toBe(false);
    expect(modulAktiv(m, "wachbuch")).toBe(false);

    const simA = simuliereDienstmodell(m, modellById("vier-x-vier-entzerrt"), {
      stichtag: STICHTAG, horizont: "monat", seed: 20261220, subSeeds: 3,
    });
    const simB = simuliereDienstmodell(m, modellById("vier-x-vier-entzerrt"), {
      stichtag: STICHTAG, horizont: "monat", seed: 20261220, subSeeds: 3,
    });
    // 1.000 Personen gesamt; 1 Leitung + 2 Betriebsrat sind imSchichtdienst: false -> 997 im Schichtdienst
    expect(simA.zuordnung.gesamtAktiv).toBe(997);
    expect(simA.stresstest).toEqual(simB.stresstest);
  });
});
