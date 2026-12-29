/* ==========================================================================
   P30-W02 — Isolierte Klinik-Demo `demo-klinik` (PB-36-07..09)

   Prüft:
     1. Determinismus, Raum-/Kennungstrennung vom 3-Betrieb-Vertrag
        (`DEMO_KENNUNGEN` in `erstbefuellung.mjs` unverändert) und keine PII.
     2. Schema-Validität gegen `pruefeGestalt`, `mandantStatusFehler`,
        `pruefeModulEinstellung`, `bestandGrenzenFehler`, alle 6 Klinik-
        Modulvalidatoren, `nachweisFehler`/`gespeicherterNachweis`, sowie
        `validiereBranchenregelwerk` (`avr-diakonie-rahmen`, 0 erfundene Werte).
     3. Lauffähigkeit in Planprüfung (`pruefen`), `branchenBefunde` (nur
        `art: "branche"`, `stufe: "hinweis"`), `pflegeVerteilung` (Q2 a /
        § 43b SGB XI getrennt), `bereitschaftAnrechnung` (R1 a / R2 c / R4 a),
        `geteilteZeiten` (Lücke/Spanne), `rotationUeberschneidungen` und
        `einheitAm` (Rotation).
     4. Strikte `klinik`-Paket-Isolation (PB-36-05..09): genau die 6 Klinik-
        Module (inkl. 2 enthaltener Pflege-Module) sind gebucht & aktiv; alle
        10 fremden Module stehen auf `nicht-gebucht`; 0 Cross-Branch-Daten;
        `preise.mjs` & `tarifzugriff.mjs` (strikt) spiegeln exakt denselben
        Zuschnitt ohne Doppelberechnung für `pflege`.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

import {
  DEMO_KLINIK_FREMD_MODULE,
  DEMO_KLINIK_ID,
  DEMO_KLINIK_MODULE,
  DEMO_KLINIK_PAKETE,
  DEMO_KLINIK_PARAGRAPH_87,
  DEMO_KLINIK_RAUM,
  DEMO_KLINIK_STICHTAG,
  demoKlinikBestand,
  demoKlinikMandant,
  demoKlinikMitbestimmungsEingabe,
  demoKlinikMitbestimmungsnachweis,
  demoKlinikRegelwerkVorlage,
} from "../server/lib/demo-klinik.mjs";
import { DEMO_KENNUNGEN, demoGestaltPruefen } from "../server/lib/erstbefuellung.mjs";
import { demoKennungFehler } from "../server/lib/raumkennung.mjs";
import { istTestOderDemoraum } from "../server/lib/testraum.mjs";
import { pruefeGestalt, mandantStatusFehler, dienstartenFehler } from "../server/lib/gestalt.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import {
  BRANCHENMODULE,
  bestandGrenzenFehler,
  modulAktiv,
  modulGebucht,
  modulNurLesen,
  modulZustand,
  pruefeModulEinstellung,
} from "../server/lib/branchenmodule.mjs";
import { PAKET_MERKMALE } from "../server/lib/paketstand.mjs";
import { bereichsplanZusammen } from "../server/lib/modul-bereichsplan.mjs";
import {
  pflegeQualAenderung,
  pflegeVerteilung,
  pflegeZusammen,
} from "../server/lib/modul-pflegequal.mjs";
import {
  bereitschaftAnrechnung,
  bereitschaftZusammen,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import {
  geteilteZeiten,
  geteilterdienstZusammen,
  pruefeGeteiltenDienst,
} from "../server/lib/modul-geteilterdienst.mjs";
import { funktionsZusammen } from "../server/lib/modul-funktionsdienst.mjs";
import {
  einheitAm as rotationEinheitAm,
  rotationUeberschneidungen,
  rotationZusammen,
} from "../server/lib/modul-rotation.mjs";
import {
  gespeicherterNachweis,
  nachweisFehler,
} from "../server/lib/entwurfsmodell-aktivierung.mjs";
import {
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  validiereBranchenregelwerk,
} from "../server/lib/branchenregelwerke.mjs";
import { GENEHMIGT_DURCH_ZEITABLAUF } from "../server/lib/mitbestimmung-workflow.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { addDays, dauer } from "../server/lib/regelwerk.mjs";
import { qualGueltig } from "../server/lib/fachpruefung.mjs";
import {
  PREISVERSION_2027,
  funktionErlaubtFuerBetrieb,
  preisRechnen,
} from "../server/lib/preise.mjs";
import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
} from "../server/lib/tarifzugriff.mjs";

const TAG = DEMO_KLINIK_STICHTAG;
const FOLGETAG = addDays(TAG, 1);

const FREMD_FELDER = [
  "objekte",
  "postenPlan",
  "wachbuch",
  "touren",
  "tourenPlan",
  "lagerbereiche",
  "wellenPlan",
  "reviere",
  "revierPlan",
  "wechselgruppen",
  "wechselPlan",
];

describe("P30-W02 (1): Determinismus, Isolation von DEMO_KENNUNGEN & keine PII", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-25T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("liefert bitidentische Bestände bei wiederholtem Aufruf und lehnt ungültige Stichtage ab", () => {
    const a = demoKlinikBestand();
    const b = demoKlinikBestand({ stichtag: TAG });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.mandanten).toHaveLength(1);
    expect(a.mandanten[0].id).toBe(DEMO_KLINIK_ID);
    expect(() => demoKlinikMandant({ stichtag: "2026-02-30" })).toThrow(RangeError);
    expect(() => demoKlinikMandant({ stichtag: "kein-datum" })).toThrow(RangeError);
  });

  it("lässt DEMO_KENNUNGEN (3-Betrieb-Vertrag) unangetastet und nutzt eigene Demo-Raumkennung", () => {
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    const m = demoKlinikMandant();
    expect(DEMO_KENNUNGEN).not.toContain(m.id);
    expect(demoGestaltPruefen(demoKlinikBestand())).toMatch(/genau 3 Betriebe/);
    expect(demoKennungFehler(DEMO_KLINIK_RAUM, "demo")).toBeNull();
    expect(istTestOderDemoraum(DEMO_KLINIK_RAUM, m)).toBe(true);
  });

  it("enthält ausschließlich synthetische Platzhalter ohne echte Kontakt-, Pfad- oder Geheimdaten", () => {
    const m = demoKlinikMandant();
    const serialisiert = JSON.stringify(m);
    expect(m.kontakt).toMatch(/@example\.invalid$/);
    expect(serialisiert).not.toMatch(/\/home\/[a-z0-9_-]+/i);
    expect(serialisiert).not.toContain("CENTRIC_PFEFFER");
    expect(serialisiert).not.toContain("nordwacht");
    expect(serialisiert).not.toContain("lindenhof");
    expect(serialisiert).not.toContain("steinbach");
    for (const p of m.personen) {
      expect(p.vorname).toBe("Demo");
      expect(p.id).toMatch(/^pk-/);
      expect(p.qualNachweise.every((n) => n.datei === null)).toBe(true);
    }
  });
});

describe("P30-W02 (2): Schema-Validität gegen Gestalt, Modul-Prüfer, § 87 & Regelwerke", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-25T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("besteht pruefeGestalt, mandantStatusFehler, dienstartenFehler und bestandGrenzenFehler", () => {
    const bestand = demoKlinikBestand();
    const m = bestand.mandanten[0];
    expect(pruefeGestalt(bestand)).toEqual({ ok: true });
    expect(mandantStatusFehler(m, null)).toBeNull();
    expect(dienstartenFehler(bestand, null)).toBeNull();
    expect(bestandGrenzenFehler({ mandanten: [] }, bestand)).toBeNull();
    for (const [id, einstellung] of Object.entries(m.einstellungen.branchenmodule)) {
      expect(pruefeModulEinstellung(id, einstellung), id).toBeNull();
    }
  });

  it("besteht alle 6 Klinik-Modulvalidatoren ohne Befund", () => {
    const m = demoKlinikMandant();
    expect(bereichsplanZusammen(m)).toEqual({});
    expect(pflegeZusammen(m)).toEqual({});
    expect(pflegeQualAenderung(m)).toEqual({});
    expect(bereitschaftZusammen(m, undefined, { heute: TAG })).toEqual({});
    expect(geteilterdienstZusammen(m)).toEqual({});
    expect(funktionsZusammen(m)).toEqual({});
    expect(rotationZusammen(m)).toEqual({});
    const gd = m.dienstarten.find((d) => d.id === "GD");
    expect(pruefeGeteiltenDienst(gd)).toBeNull();
  });

  it("liefert gültige §-87-Metadaten (Mitbestimmungsnachweis) und gültige AVR-Regelwerksvorlage ohne erfundene Tarifwerte", () => {
    const m = demoKlinikMandant();
    expect(nachweisFehler(demoKlinikMitbestimmungsEingabe(TAG), TAG)).toBeNull();
    const nachweis = gespeicherterNachweis(m);
    expect(nachweis).toEqual(demoKlinikMitbestimmungsnachweis(TAG));
    expect(nachweis.stand).toBe(1);
    expect(nachweis.vertretung).toBe("betriebsrat");
    expect(nachweis.vereinbarungen).toHaveLength(2);
    expect(nachweis.verlauf).toHaveLength(1);
    expect(nachweis.verlauf[0].vereinbarungenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(DEMO_KLINIK_PARAGRAPH_87.normen.every((n) => n.genehmigtDurchZeitablauf === GENEHMIGT_DURCH_ZEITABLAUF)).toBe(true);
    expect(DEMO_KLINIK_PARAGRAPH_87.normen.map((n) => n.tatbestand)).toEqual([
      "§ 87 Abs. 1 Nr. 2 BetrVG",
      "§ 87 Abs. 1 Nr. 6 BetrVG",
    ]);

    const rw = demoKlinikRegelwerkVorlage();
    expect(rw.id).toBe("avr-diakonie-rahmen");
    expect(validiereBranchenregelwerk(rw).ok).toBe(true);
    for (const gruppe of [rw.zuschlaege, rw.schichtKorridore, rw.pausenUndRuhezeit, rw.rufbereitschaft, rw.ausgleich]) {
      for (const feld of Object.values(gruppe || {})) {
        if (feld && typeof feld === "object" && "wert" in feld && "quelle" in feld) {
          if (feld.quelle === QUELLE_GESETZ) {
            expect(feld.hart).toBe(true);
          } else {
            expect(feld.quelle).toBe(QUELLE_BETRIEBLICH);
            expect(feld.wert).toBeNull();
          }
        }
      }
    }
  });
});

describe("P30-W02 (3): Fachlogik — Pflegequalifikation, Bereitschaft, Geteilter Dienst, Funktionsdienst, Rotation & Planprüfung", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-25T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("trennt §-43b-Betreuungskräfte strikt von Fach- und Pflegekräften (Q2 a)", () => {
    const m = demoKlinikMandant();
    const personen = m.personen.filter((p) => ["pk-pf-01", "pk-pa-01", "pk-bk-01"].includes(p.id));
    const erg = pflegeVerteilung(m, personen, { qualGueltig, heute: TAG });
    expect(erg.fachkraefte).toBe(1);
    expect(erg.pflegekraefte).toBe(2);
    expect(erg.betreuung).toBe(1);
    expect(erg.ohneNiveau).toBe(0);
    expect(erg.hinweise).toBeUndefined();
  });

  it("rechnet Bereitschaft und Rufbereitschaft getrennt (R1 a / R2 c / R4 a)", () => {
    const m = demoKlinikMandant();
    const bdStufe = m.bereitschaftStufen.find((s) => s.id === "st-bd-1");
    const rbStufe = m.bereitschaftStufen.find((s) => s.id === "st-rb-1");
    expect(bereitschaftAnrechnung(m.bereitschaft[`pk-ar-01|${TAG}`], bdStufe)).toEqual({
      dauerMinuten: 720,
      arbeitszeitMinuten: 720,
      verguetungsMinuten: 540,
      status: "ok",
    });
    expect(bereitschaftAnrechnung(m.bereitschaft[`pk-pf-03|${FOLGETAG}`], rbStufe)).toEqual({
      dauerMinuten: 480,
      arbeitszeitMinuten: 90,
      verguetungsMinuten: null,
      status: "ungeklaert",
    });
  });

  it("vermeidet Ruhezeit-REGEL_SPERRE (1->4->1) und S-Überlappung bei pk-pf-03 am Folgetag", () => {
    const m = demoKlinikMandant();
    const sDienst = m.dienstarten.find((d) => d.id === "S");
    const rb = m.bereitschaft[`pk-pf-03|${FOLGETAG}`];
    expect(m.abweichungen[`pk-pf-03|${FOLGETAG}`]).toBe("S");
    expect(sDienst?.ende).toBe("22:00");
    expect(rb.beginn).toBe("22:00");
    expect(rb.beginn >= sDienst.ende).toBe(true);

    // 1 -> 4 -> 1 Zykluswechsel (Wiederholung der Wochenfolge, keine Sperre).
    const m4 = structuredClone(m);
    m4.zyklus = {
      ...m4.zyklus,
      wochen: 4,
      tage: [...m.zyklus.tage, ...m.zyklus.tage, ...m.zyklus.tage, ...m.zyklus.tage],
    };
    const vor = fachpruefungUebermittlung(m, m4, TAG);
    const zurueck = fachpruefungUebermittlung(m4, m, TAG);
    expect(vor?.code ?? null).not.toBe("REGEL_SPERRE");
    expect(zurueck?.code ?? null).not.toBe("REGEL_SPERRE");

    // Ruhezeit-Übergang FOLGETAG -> 2026-12-27 (S 14-22, 2026-12-28 frei): mit S (14-22) = 16 h (ok),
    // mit altem N (22-06) wären es nur 8 h (< 11 h REGEL_SPERRE).
    const folgePlus1 = "2026-12-27";
    const folgePlus2 = "2026-12-28";
    const mMitFolgeS = structuredClone(m);
    mMitFolgeS.abweichungen[`pk-pf-03|${folgePlus1}`] = "S";
    mMitFolgeS.abweichungen[`pk-pf-03|${folgePlus2}`] = "-";
    expect(fachpruefungUebermittlung(m, mMitFolgeS, TAG)?.code ?? null).not.toBe("REGEL_SPERRE");

    const mAltMitN = structuredClone(m);
    mAltMitN.abweichungen[`pk-pf-03|${FOLGETAG}`] = "N";
    const mAltMitFolgeS = structuredClone(mAltMitN);
    mAltMitFolgeS.abweichungen[`pk-pf-03|${folgePlus1}`] = "S";
    mAltMitFolgeS.abweichungen[`pk-pf-03|${folgePlus2}`] = "-";
    expect(fachpruefungUebermittlung(mAltMitN, mAltMitFolgeS, TAG)?.code).toBe("REGEL_SPERRE");
  });

  it("rechnet geteilten Dienst (Lücke keine Arbeitszeit, Spanne 13 h) und Rotation überschneidungsfrei", () => {
    const m = demoKlinikMandant();
    const gd = m.dienstarten.find((d) => d.id === "GD");
    expect(geteilteZeiten(gd)).toMatchObject({ arbeitH: 8, lueckeH: 5, spanneH: 13 });
    expect(dauer(gd)).toBe(7.5);
    expect(rotationUeberschneidungen(m.rotationen)).toEqual([]);
    expect(rotationEinheitAm(m.rotationen, "pk-sp-01", TAG)).toBe("e-st-b");
    expect(rotationEinheitAm(m.rotationen, "pk-pf-02", TAG)).toBe("e-st-a");
    expect(m.funktionsbereiche.map((b) => b.id)).toEqual(["fb-op1", "fb-ana", "fb-endo"]);
    expect(m.funktionsPlan[`pk-pf-01|${TAG}`]).toBe("fb-op1");
  });

  it("läuft fehlerfrei durch pruefen() und branchenBefunde() (ausschließlich hinweis)", () => {
    const m = demoKlinikMandant();
    const planBefunde = pruefen(m, TAG, addDays(TAG, 6));
    expect(Array.isArray(planBefunde)).toBe(true);

    const daFrueh = m.dienstarten.find((d) => d.id === "F");
    const pf01 = m.personen.find((p) => p.id === "pk-pf-01");
    const brBef = branchenBefunde(m, daFrueh, TAG, {
      personenImDienst: () => [pf01],
      person: pf01,
      dienstAm: (p, d) => m.abweichungen[`${p.id}|${d}`] || null,
      qualGueltig,
      einheitAm: (p) => p.einheitId,
      heute: TAG,
      vorab: {},
    });
    expect(brBef.length).toBeGreaterThan(0);
    for (const b of brBef) {
      expect(b.art).toBe("branche");
      expect(b.stufe).toBe("hinweis");
    }
  });
});

describe("P30-W02 (4): klinik-Paket-Isolation (PB-36-05..09), 0 Cross-Branch-Leaks & modulAktiv", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-25T10:00:00.000Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("bucht ausschließlich paket klinik und aktiviert exakt die 6 Klinik-Module (alle 10 übrigen nicht-gebucht)", () => {
    const m = demoKlinikMandant();
    expect(m.pakete).toEqual([...DEMO_KLINIK_PAKETE]);
    expect(m.pakete).toEqual(["klinik"]);
    expect(m.pakete).not.toContain("pflege");

    const erwartetAktiv = BRANCHENMODULE.filter((mod) => mod.pakete.includes("klinik")).map((mod) => mod.id);
    expect([...erwartetAktiv].sort()).toEqual([...DEMO_KLINIK_MODULE].sort());
    expect(DEMO_KLINIK_MODULE).toHaveLength(6);
    expect(DEMO_KLINIK_FREMD_MODULE).toHaveLength(10);

    for (const id of DEMO_KLINIK_MODULE) {
      expect(modulGebucht(m, id), `gebucht ${id}`).toBe(true);
      expect(modulAktiv(m, id), `aktiv ${id}`).toBe(true);
      expect(modulZustand(m, id), `zustand ${id}`).toBe("an");
      expect(modulNurLesen(m, id), `nurLesen ${id}`).toBe(false);
    }

    for (const id of DEMO_KLINIK_FREMD_MODULE) {
      expect(modulGebucht(m, id), `fremd gebucht ${id}`).toBe(false);
      expect(modulAktiv(m, id), `fremd aktiv ${id}`).toBe(false);
      expect(modulZustand(m, id), `fremd zustand ${id}`).toBe("nicht-gebucht");
    }
    expect(PAKET_MERKMALE.pflege.every((x) => PAKET_MERKMALE.klinik.includes(x))).toBe(true);
  });

  it("enthält keine Cross-Branch-Datenfelder, keine Anlagen und keine §-34a-Nachweise", () => {
    const m = demoKlinikMandant();
    for (const feld of FREMD_FELDER) {
      expect(Object.hasOwn(m, feld), `Fremdfeld ${feld}`).toBe(false);
    }
    expect(m.betriebsmittel).toEqual([]);
    expect(m.kompetenzen).toEqual([]);
    expect(m.qualifikationen.some((q) => Boolean(q.s34a))).toBe(false);
    expect(m.dienstarten.some((d) => Boolean(d.s34a))).toBe(false);
  });

  it("spiegelt Klinik-Isolation im strikten Tarifgate (403 PAKET_NICHT_GEBUCHT) ohne Pflege-Doppelberechnung", () => {
    const m = demoKlinikMandant();
    for (const fnNr of ["M4", "M5", "M6", "M7", "M8", "M9", "K2", "K3"]) {
      expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, m, fnNr, { stichtag: TAG }), fnNr).toBe(true);
      const t = pruefeTarifZugriff({ betrieb: m, funktionsNr: fnNr, stichtag: TAG, durchsetzung: "strikt" });
      expect(t.erlaubt, `strikt ${fnNr}`).toBe(true);
      expect(t.status, `status ${fnNr}`).toBe(200);
    }
    for (const fnNr of ["M1", "M2", "M3", "M10", "M11", "M12", "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht", "K1", "K4"]) {
      expect(funktionErlaubtFuerBetrieb(PREISVERSION_2027, m, fnNr, { stichtag: TAG }), fnNr).toBe(false);
      const t = pruefeTarifZugriff({ betrieb: m, funktionsNr: fnNr, stichtag: TAG, durchsetzung: "strikt" });
      expect(t.erlaubt, `gesperrt ${fnNr}`).toBe(false);
      expect(t.status, `status ${fnNr}`).toBe(403);
      expect(t.code, `code ${fnNr}`).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
    }

    const rKlinik = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik"] });
    const rBeide = preisRechnen(PREISVERSION_2027, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["klinik", "pflege"] });
    expect(rBeide.gesamt).toBe(rKlinik.gesamt);
  });
});
