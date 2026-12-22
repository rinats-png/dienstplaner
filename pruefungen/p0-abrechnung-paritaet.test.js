/* ==========================================================================
   P0-ABRECHNUNG-PARITAET — Verbindliche Regression für P0-ABRECHNUNG-01 & 02

   Prüft alle Verbraucher über eine kanonische Logik (ohne Mocks der Fachlogik):
     - server/lib/preise.mjs (inklusivPaketeVon, paketPosten, inklusivPaketeAuswaehlen,
       enthaltendePaketeImMonat, preisRechnen)
     - server/lib/planer-zaehlung.mjs (personAktivAm, hatPlanungsrecht, planerZugaengeZaehlen,
       planerEingabenFuerTarif, abrechnungsStichtag)
     - server/lib/selbstbuchung.mjs (monatsRechnung, SELBSTBUCHUNG_FREIGEGEBEN=false)
     - server/lib/rechnungsausgang.mjs (rechnungenPruefen, centgenaue Prüfung, P-4)
     - server/lib/rechte.mjs (VERTRAGSFELDER inkl. inklusivPakete)
     - server/funktionen/einrichtungszugriff.mjs (preisAuswirkungBerechnen)
     - server/funktionen/grosskunden.mjs (angebotRechnen, mandantGrenzpruefung)
     - src/lib/fachlogik.js (planerZugaenge, preis, baueRechnung, rechnungPDF, rechnungHTML)
     - src/stufen.js (paketkosten, preisFuer, branchenpaketeZeile, leistungenAnzeige)
     - src/ansichten/preisgestaltung.jsx (2-Platz-Auswahl, Klinik->Pflege, Preisänderung, Wirksamkeit)
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  preisversion,
  preisRechnen,
  inklusivPaketVon,
  inklusivPaketeVon,
  inklusivPaketeAuswaehlen,
  enthaltendePaketeImMonat,
} from "../server/lib/preise.mjs";
import {
  personAktivAm,
  hatPlanungsrecht,
  planerZugaengeZaehlen,
  planerEingabenFuerTarif,
  abrechnungsStichtag,
} from "../server/lib/planer-zaehlung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { VERTRAGSFELDER, bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { preisAuswirkungBerechnen } from "../server/funktionen/einrichtungszugriff.mjs";
import { angebotRechnen, mandantGrenzpruefung } from "../server/funktionen/grosskunden.mjs";
import { preisgestaltungVertragFehler } from "../server/lib/intelligence-buchung.mjs";
import {
  BETREIBER_LEER,
  planerZugaenge,
  preis,
  baueRechnung,
  rechnungHTML,
  rechnungPDF,
} from "../src/lib/fachlogik.js";
import {
  STUFEN,
  stufenFuer,
  paketkosten,
  preisFuer,
  branchenpaketeZeile,
  leistungenAnzeige,
} from "../src/stufen.js";
import { mandantPaketkosten, inklusivPaketEntfernen } from "../src/paketlogik.js";
import { Preisgestaltung } from "../src/ansichten/preisgestaltung.jsx";

const HEUTE = "2026-12-15";
const MONAT = "2026-12";
const JETZT = "2026-12-15T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT);
const ZUSTIMMUNG_DATUM = "2026-11-15";
const ALLE_4 = ["sicherheit", "pflege", "klinik", "industrie"];
const PREISE = { sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 };

const betreiber = {
  ...BETREIBER_LEER,
  firma: "CENTRIC Prüfbetreiber GmbH",
  anschrift: "Teststraße 1\n12345 Prüfstadt",
  ustId: "DE123456789",
  iban: "DE89370400440532013000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const dbMit = (m) => ({ version: 9, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });

function baueBetrieb({
  id = "m-p0",
  tarif = "enterprise",
  version = PREISVERSION_1219,
  standorteAnzahl = tarif === "enterprise" ? 4 : tarif === "pro" ? 2 : 1,
  personen = null,
  betriebsleiter = 1,
  planer = 0,
  subMitRecht = 0,
  pakete = [],
  zustimmungen = pakete,
  preisgestaltung = {},
  extra = {},
} = {}) {
  const standorte = Array.from({ length: standorteAnzahl }, (_, i) => ({ id: `s${i + 1}`, name: `Standort ${i + 1}` }));
  const einheiten = standorte.map((s, i) => ({ id: `e${i + 1}`, name: `Einheit ${i + 1}`, standortId: s.id }));
  const liste = [];
  if (Array.isArray(personen)) {
    liste.push(...personen);
  } else {
    let seq = 0;
    const dazu = (rolle, zusatz = {}) => {
      seq++;
      liste.push({
        id: `p_${rolle}_${seq}`,
        email: `p${seq}@example.invalid`,
        rolle,
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ einheitId: einheiten[(seq - 1) % einheiten.length].id, ab: "2025-01-01" }],
        ...zusatz,
      });
    };
    for (let i = 0; i < betriebsleiter; i++) dazu("leitung");
    for (let i = 0; i < planer; i++) dazu("planer");
    for (let i = 0; i < subMitRecht; i++) dazu("subplaner");
  }
  return {
    id,
    name: "Synthetik GmbH",
    branche: "sicherheit",
    status: "aktiv",
    seit: "2026-01-01",
    kontakt: "kunde@example.invalid",
    anschrift: "Musterweg 1\n12345 Teststadt",
    tarif,
    preisversion: version,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete,
    paketZustimmungen: [...new Set(zustimmungen)].map((paket) => ({
      paket,
      datum: ZUSTIMMUNG_DATUM,
      preis: PREISE[paket],
      intervall: "monatlich",
      von: "Leitung",
    })),
    paketGrundlage: [],
    preisgestaltung,
    standorte,
    einheiten,
    dienstarten: [],
    personen: liste,
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    protokoll: [],
    ...extra,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("P0-ABRECHNUNG-01: Kanonische Enterprise-Inklusivpakete über alle Wege", () => {
  it("Fall A (Auto 438 €), Fall B (Sicherheit+Industrie 508 €), Fall C (Klinik+Industrie 458 €) identisch überall", () => {
    const faelle = [
      { name: "Auto", pg: {}, soll: 438, frei: ["klinik", "sicherheit"], pakSum: 59 },
      { name: "Sich+Ind", pg: { inklusivPakete: ["sicherheit", "industrie"] }, soll: 508, frei: ["industrie", "sicherheit"], pakSum: 129 },
      { name: "Kli+Ind", pg: { inklusivPakete: ["klinik", "industrie"] }, soll: 458, frei: ["industrie", "klinik"], pakSum: 79 },
      { name: "Doppelwahl Ind+Ind", pg: { inklusivPakete: ["industrie", "industrie"] }, soll: 458, frei: ["industrie", "klinik"], pakSum: 79 },
      { name: "AltEinzel+NeuPlural", pg: { inklusivPaket: "klinik", inklusivPakete: ["sicherheit", "industrie"] }, soll: 508, frei: ["industrie", "sicherheit"], pakSum: 129 },
      { name: "AltEinzel allein", pg: { inklusivPaket: "industrie" }, soll: 458, frei: ["industrie", "klinik"], pakSum: 79 },
    ];
    const ent = stufenFuer(PREISVERSION_1219).find((s) => s.id === "enterprise");

    for (const f of faelle) {
      const m = baueBetrieb({ tarif: "enterprise", planer: 6, pakete: ALLE_4, preisgestaltung: f.pg });
      const inkl = inklusivPaketeVon(m);
      const pr = preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 6, betriebsleiter: 1, standortPersonen: [1, 1, 1, 1], pakete: ALLE_4, ...(inkl !== null ? { inklusivPakete: inkl } : {}) });
      expect(pr.gesamt, `${f.name} preisRechnen`).toBe(f.soll);
      expect(pr.posten.filter((p) => p.art === "paket" && p.status === "inklusive").map((p) => p.id).sort(), f.name).toEqual(f.frei);

      const sb = monatsRechnung(m, MONAT, HEUTE);
      expect(sb.gesamt, `${f.name} selbstbuchung`).toBe(f.soll);

      const p = preis(dbMit(m), m, MONAT);
      expect(p.gesamt, `${f.name} fachlogik.preis`).toBe(f.soll);
      expect(p.paketeFrei.map((x) => x.id).sort(), `${f.name} paketeFrei`).toEqual(f.frei);
      expect(p.summePakete, `${f.name} summePakete`).toBe(f.pakSum);

      const pk = mandantPaketkosten(m, 2, undefined, undefined, `${MONAT}-01`);
      expect(pk.summe, `${f.name} mandantPaketkosten`).toBe(f.pakSum);

      const rg = baueRechnung(dbMit(m), m, MONAT);
      expect(rg.netto, `${f.name} baueRechnung`).toBe(f.soll);
      const posFrei = rg.positionen.filter((x) => x.frei === true).map((x) => x.paketId).sort();
      expect(posFrei, `${f.name} rechnung frei`).toEqual(f.frei);
      expect(rg.positionen.some((x) => x.paketId === "pflege"), `${f.name} pflege nicht doppelt`).toBe(false);
      const check = rechnungenPruefen([rg], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT });
      expect("fehler" in check, `${f.name} rechnungenPruefen`).toBe(false);

      const pdf = Buffer.from(rechnungPDF(rg)).toString("latin1");
      const html = rechnungHTML(rg);
      const sollStr = `${f.soll},00`;
      expect(pdf, `${f.name} PDF`).toContain(sollStr);
      expect(html, `${f.name} HTML`).toContain(sollStr);

      const st = preisFuer(ent, 6, [1, 1, 1, 1], ALLE_4, undefined, undefined, false, inkl, 1);
      expect(st.gesamt, `${f.name} preisFuer`).toBe(f.soll);
      expect(st.summePakete, `${f.name} preisFuer.summePakete`).toBe(f.pakSum);

      const ez = preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, m, JETZT_MS);
      expect(ez.vorher.gesamt, `${f.name} einrichtungszugriff`).toBe(f.soll);

      const gk = angebotRechnen({
        preisversion: PREISVERSION_1219,
        tarif: "enterprise",
        planer: 6,
        betriebsleiter: 1,
        standortPersonen: [1, 1, 1, 1],
        pakete: ALLE_4,
        ...(f.pg.inklusivPaket ? { inklusivPaket: f.pg.inklusivPaket } : {}),
        ...(f.pg.inklusivPakete ? { inklusivPakete: f.pg.inklusivPakete } : {}),
      });
      expect(gk.ok, `${f.name} grosskunden.ok`).toBe(true);
      expect(gk.berechnung.gesamtNetto, `${f.name} grosskunden`).toBe(f.soll);
    }
  });

  it("Vorrangfolge inklusivPaketeVon, leeres [] überschreibt Alt-Einzelwahl, Prototyp-Schutz", () => {
    expect(inklusivPaketeVon({ inklusivPaket: "industrie", preisgestaltung: { inklusivPakete: [] } })).toEqual([]);
    expect(inklusivPaketeVon({ inklusivPaket: "klinik", preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] } })).toEqual(["sicherheit", "industrie"]);
    expect(inklusivPaketeVon({ inklusivPakete: ["sicherheit"], preisgestaltung: { inklusivPaket: "industrie" } })).toEqual(["industrie"]);
    expect(inklusivPaketeVon({ inklusivPaket: "industrie" })).toEqual(["industrie"]);
    expect(inklusivPaketVon({ inklusivPaket: "__proto__" })).toBeNull();
    expect(inklusivPaketeVon({ preisgestaltung: { inklusivPakete: ["__proto__", "constructor", 42, ""] } })).toBeNull();
    expect(inklusivPaketeVon({ preisgestaltung: { inklusivPakete: ["industrie", "industrie", "sicherheit"] } })).toEqual(["industrie", "sicherheit"]);

    const res = inklusivPaketeAuswaehlen(preisversion(PREISVERSION_1219), ALLE_4, {
      inklPakete: 2,
      inklusivPakete: ["industrie"],
    });
    expect(res.inklusive).toEqual(["klinik", "industrie"]);
    expect(res.gewuenscht).toEqual(["industrie"]);
    expect(res.automatisch).toEqual(["klinik"]);
    expect(res.enthalten).toEqual(["pflege"]);
    expect(res.berechnet).toEqual(["sicherheit"]);
    expect(res.summe).toBe(79);
  });

  it("enthält Kantenfälle: Pilot, fehlende Zustimmung, Kündigung, Downgrade, VERTRAGSFELDER, Abschalten", () => {
    const mPilot = baueBetrieb({ pakete: ALLE_4, preisgestaltung: { pilot: { seit: "2026-11-01", von: "BT", grund: "Test" }, inklusivPakete: ["sicherheit", "industrie"] } });
    expect(monatsRechnung(mPilot, MONAT, HEUTE).gesamt).toBe(379);
    expect(preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mPilot, JETZT_MS).vorher.gesamt).toBe(379);

    const mOhneZ = baueBetrieb({ pakete: ALLE_4, zustimmungen: ["industrie", "pflege"], preisgestaltung: { inklusivPakete: ["sicherheit", "klinik"] } });
    expect(monatsRechnung(mOhneZ, MONAT, HEUTE).gesamt).toBe(379);
    expect(preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mOhneZ, JETZT_MS).vorher.gesamt).toBe(379);

    const mKuend = baueBetrieb({
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      preisgestaltung: { paketKuendigungen: { klinik: { bis: "2026-11", zum: "2026-12", von: "BT", datum: "2026-11-20" } } },
    });
    expect(monatsRechnung(mKuend, MONAT, HEUTE).gesamt).toBe(418);
    expect(preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, mKuend, JETZT_MS).vorher.gesamt).toBe(418);

    const mDownPro = baueBetrieb({ tarif: "pro", pakete: ALLE_4, preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] } });
    expect(monatsRechnung(mDownPro, MONAT, HEUTE).gesamt).toBe(199 + 129 + 79 + 59);
    const mDownBasis = baueBetrieb({ tarif: "basis", pakete: ALLE_4, preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] } });
    expect(monatsRechnung(mDownBasis, MONAT, HEUTE).gesamt).toBe(79 + 129 + 79 + 59);

    expect(VERTRAGSFELDER).toContain("inklusivPakete");
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(preisgestaltungVertragFehler({ preisversion: PREISVERSION_1219, preisgestaltung: { inklusivPakete: ["sicherheit", "industrie", "klinik", "pflege", "extra"] } }, null)).toMatch(/Inklusivpakete/);

    const mBereinigt = inklusivPaketEntfernen({ preisgestaltung: { inklusivPaket: "industrie", inklusivPakete: ["sicherheit", "industrie"], freiBis: "2027-01-31" } }, "industrie");
    expect(mBereinigt).toEqual({ inklusivPakete: ["sicherheit"], freiBis: "2027-01-31" });

    const enth = enthaltendePaketeImMonat(preisversion(PREISVERSION_1219), ALLE_4, { inklusive: 2, inklusivPakete: ["sicherheit", "industrie"] });
    expect(enth).toContain("klinik");

    // Mandantentrennung & PUT-Schutz gegen Top-Level inklusivPakete
    const bestand = { mandanten: [baueBetrieb({ id: "m1", preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] } })] };
    const sitzLT = { rolle: "leitung", mandantId: "m1", person: "p_leitung_1" };
    const sichtbar = bestandFuerRolle(bestand, sitzLT);
    expect(sichtbar.mandanten[0].preisgestaltung.inklusivPakete).toEqual(["sicherheit", "industrie"]);
    const merged = zusammenfuehren(bestand, { mandanten: [{ ...bestand.mandanten[0], inklusivPakete: ["klinik"], preisgestaltung: { inklusivPakete: ["klinik"] } }] }, sitzLT);
    expect(merged.mandanten[0].preisgestaltung.inklusivPakete).toEqual(["sicherheit", "industrie"]);
    expect(merged.mandanten[0].inklusivPakete).toBeUndefined();
  });

  it("rechnungsausgang weist 1 ct Abweichung im Brutto hart ab (keine 0.011-Toleranz)", () => {
    const m = baueBetrieb({ tarif: "enterprise", planer: 6 });
    const rg = baueRechnung(dbMit(m), m, MONAT);
    expect(rg.brutto).toBe(451.01);
    const manipuliert = { ...rg, brutto: 451.02 };
    const erg = rechnungenPruefen([manipuliert], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT });
    expect(erg.fehler?.code).toBe(RECHNUNG_CODE.FORM);
  });

  it("Preisgestaltung-UI (Enterprise 2026-12-19) zeigt 2 Inklusivpaket-Auswahlen, Klinik->Pflege, Delta & Wirksamkeit", () => {
    const m = baueBetrieb({ tarif: "enterprise", planer: 6, pakete: ALLE_4, preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] } });
    const p = preis(dbMit(m), m, MONAT);
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p, akt: { setzeGestaltung: () => {} } }));
    expect(html).toContain("1. Inklusivpaket");
    expect(html).toContain("2. Inklusivpaket");
    expect(html).toContain("Manuell gewählt");
    expect(html).toContain("Pflege und Rettungsdienst ist in Klinik enthalten");
    expect(html).toContain("kein 2. Inklusivplatz");
    expect(html).toContain("Wirksam ab 01.01.2027");
    expect(html).toContain("70,00");
    expect(branchenpaketeZeile()).toBe("Zwei Branchenpakete nach Wahl inklusive");
    expect(leistungenAnzeige(stufenFuer(PREISVERSION_1219).find((s) => s.id === "enterprise").leistungen)).toContain("Zwei Branchenpakete nach Wahl inklusive");
  });
});

describe("P0-ABRECHNUNG-02: Kanonische Planer- & Betriebsleiter-Zählung (alle 11 Pflichtreferenzen)", () => {
  it("erfüllt alle 11 Pflichtreferenzen exakt über fachlogik, selbstbuchung, einrichtung, stufen & grosskunden", () => {
    const refs = [
      ["Basis 1+2", { tarif: "basis", betriebsleiter: 1, planer: 2 }, 79, false],
      ["Basis 2+2", { tarif: "basis", betriebsleiter: 2, planer: 2 }, 104, false],
      ["Basis 1+3", { tarif: "basis", betriebsleiter: 1, planer: 3 }, 104, false],
      ["Basis 1+2+1SUB", { tarif: "basis", betriebsleiter: 1, planer: 2, subMitRecht: 1 }, 104, false],
      ["Business 1+3", { tarif: "pro", betriebsleiter: 1, planer: 3 }, 199, false],
      ["Business 2+3", { tarif: "pro", betriebsleiter: 2, planer: 3 }, 224, false],
      ["Business 1+4", { tarif: "pro", betriebsleiter: 1, planer: 4 }, 224, false],
      ["Enterprise 1+6", { tarif: "enterprise", betriebsleiter: 1, planer: 6 }, 379, false],
      ["Enterprise 2+6", { tarif: "enterprise", betriebsleiter: 2, planer: 6 }, 404, false],
      ["Enterprise 1+7", { tarif: "enterprise", betriebsleiter: 1, planer: 7 }, 404, false],
      ["15 Standard", { tarif: "enterprise", betriebsleiter: 1, planer: 15 }, 604, false],
      ["16 Individuell (1+16)", { tarif: "enterprise", betriebsleiter: 1, planer: 16 }, 629, true],
      ["16 Individuell (2+15)", { tarif: "enterprise", betriebsleiter: 2, planer: 15 }, 629, true],
    ];
    for (const [label, cfg, soll, sollInd] of refs) {
      const m = baueBetrieb(cfg);
      const p = preis(dbMit(m), m, MONAT);
      const rg = baueRechnung(dbMit(m), m, MONAT);
      const sb = monatsRechnung(m, MONAT, HEUTE);
      const ez = preisAuswirkungBerechnen({ personal: [], rollenEntwurf: {} }, m, JETZT_MS);
      const stufe = stufenFuer(PREISVERSION_1219).find((s) => s.id === cfg.tarif);
      const pf = preisFuer(stufe, cfg.planer + (cfg.subMitRecht || 0), [1], [], undefined, undefined, false, null, cfg.betriebsleiter);
      const gk = angebotRechnen({ preisversion: PREISVERSION_1219, tarif: cfg.tarif, planer: cfg.planer + (cfg.subMitRecht || 0), betriebsleiter: cfg.betriebsleiter, standortPersonen: [1] });

      expect(p.gesamt, `${label} preis`).toBe(soll);
      expect(p.kontaktEmpfohlen, `${label} preis.ind`).toBe(sollInd);
      expect(rg.netto, `${label} rechnung`).toBe(soll);
      expect(sb.gesamt, `${label} selbstbuchung`).toBe(soll);
      expect(sb.individuellesAngebot, `${label} selbstbuchung.ind`).toBe(sollInd);
      expect(ez.vorher.gesamt, `${label} einrichtung`).toBe(soll);
      expect(pf.gesamt, `${label} preisFuer`).toBe(soll);
      expect(gk.berechnung.gesamtNetto, `${label} grosskunden`).toBe(soll);
      expect(gk.berechnung.individuellesAngebotEmpfohlen, `${label} grosskunden.ind`).toBe(sollInd);
      expect(mandantGrenzpruefung(m, HEUTE).planerUeberschritten, `${label} grosskunden grenze`).toBe(sollInd);
    }
  });

  it("dedupliziert Personen, schließt Inaktive aus und verhindert 0-€-Umgehung über p.planungsrecht/p.rechte", () => {
    const personen = [
      { id: "bl-1", email: "bl@example.invalid", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
      { id: "bl-1-s2", email: "BL@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      { id: "pl-1", email: "pl1@example.invalid", rolle: "planer", rollen: ["mitarbeiter", "planer"], status: "aktiv", eintritt: "2025-01-01" },
      { id: "pl-1", email: "pl1@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      { id: "pl-2", email: "pl2@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
      // Serverseitige MATRIX vergibt subplaner immer plan.edit.unit — p.rechte / p.planungsrecht: false dürfen NICHT auf 0 € umgehen!
      { id: "sub-ohne", email: "sub0@example.invalid", rolle: "subplaner", rechte: ["plan.view.unit"], status: "aktiv", eintritt: "2025-01-01" },
      { id: "sub-flag", email: "subf@example.invalid", rolle: "subplaner", planungsrecht: false, status: "aktiv", eintritt: "2025-01-01" },
      { id: "br-1", email: "br@example.invalid", rolle: "betriebsrat", rechte: ["plan.edit.all"], status: "aktiv", eintritt: "2025-01-01" },
      { id: "inakt", rolle: "planer", status: "inaktiv", eintritt: "2025-01-01" },
      { id: "arch", rolle: "planer", status: "archiviert", eintritt: "2025-01-01" },
      { id: "ausg", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", austritt: HEUTE },
      { id: "kuenf", rolle: "planer", status: "aktiv", eintritt: "2026-12-16" },
      { id: "abgel", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", gueltigBis: "2026-12-14" },
      { id: "ruht", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugangRuht: true },
    ];
    const m = baueBetrieb({ tarif: "basis", personen });
    const z = planerZugaengeZaehlen(m, HEUTE, { kostenloseBetriebsleiter: 1 });
    expect(z.betriebsleiter).toBe(1);
    expect(z.planer).toBe(2);
    expect(z.subplaner).toBe(2);
    expect(z.subplanerOhneRecht).toBe(0);
    expect(z.gezaehltePlaner).toBe(4);
    expect(planerZugaenge(m, HEUTE)).toBe(4);
    expect(preis(dbMit(m), m, MONAT).gesamt).toBe(129);
    expect(monatsRechnung(m, MONAT, HEUTE).gesamt).toBe(129);
    // Wenn die injizierte Server-Rechtefunktion explizit verneint, zählt subplaner 0.
    const zOhne = planerZugaengeZaehlen(m, HEUTE, { kostenloseBetriebsleiter: 1, darfPlanen: (_m, _p, r) => r !== "subplaner" });
    expect(zOhne.subplaner).toBe(0);
    expect(zOhne.subplanerOhneRecht).toBe(2);
    expect(zOhne.gezaehltePlaner).toBe(2);
    expect(personAktivAm({ status: "aktiv", eintritt: "2025-01-01", austritt: HEUTE }, HEUTE)).toBe(false);
    expect(personAktivAm({ status: "aktiv", eintritt: "2025-01-01", austritt: "2026-12-16" }, HEUTE)).toBe(true);
    expect(hatPlanungsrecht(m, { rolle: "betriebsrat", rechte: ["plan.edit.all"] }, "betriebsrat")).toBe(false);
    expect(hatPlanungsrecht(m, { rolle: "subplaner", planungsrecht: false }, "subplaner")).toBe(true);
    expect(hatPlanungsrecht(m, { rolle: "subplaner", rechte: ["plan.view.unit"] }, "subplaner")).toBe(true);
    expect(hatPlanungsrecht(m, { rolle: "mitarbeiter" }, "mitarbeiter")).toBe(false);
    expect(abrechnungsStichtag("2026-12", "2026-12-15")).toBe("2026-12-15");
    expect(abrechnungsStichtag("2027-01", "2026-12-15")).toBe("2027-01-01");
  });

  it("wahrt Bestandsschutz für historische Preisversion 2026-12-11 (keine Rückwirkung)", () => {
    const mAlt = baueBetrieb({
      tarif: "basis",
      version: PREISVERSION_1211,
      betriebsleiter: 1,
      planer: 1,
      subMitRecht: 1,
    });
    const tarifAlt = preisversion(PREISVERSION_1211).tarife.find((t) => t.id === "basis");
    expect(planerEingabenFuerTarif(mAlt, tarifAlt, HEUTE)).toMatchObject({ planer: 1, betriebsleiter: 0, gezaehltePlaner: 1 });
    expect(monatsRechnung(mAlt, MONAT, HEUTE).gesamt).toBe(69);
    expect(preis(dbMit(mAlt), mAlt, MONAT).gesamt).toBe(69);
    expect(PREISVERSION_1219).toBe("2026-12-19");
  });

  it("sichert Parität in betreibergrosskunden.jsx, website/build.py und Altdoku (keine veralteten Sub-Planer-Aussagen)", () => {
    const gkSrc = readFileSync(new URL("../src/ansichten/betreibergrosskunden.jsx", import.meta.url), "utf8");
    expect(gkSrc).toContain("inklusivPaketeVon(m)");
    expect(gkSrc).not.toMatch(/inklusivPakete:\s*\[\],\s*\n\s*\}\);/);
    const webSrc = readFileSync(new URL("../website/build.py", import.meta.url), "utf8");
    expect(webSrc).toContain("preisFuer(stufe, planer, standorte, pakete, inklusivPakete, betriebsleiter, extras)");
    const stufenSrc = readFileSync(new URL("../src/stufen.js", import.meta.url), "utf8");
    expect(stufenSrc).not.toMatch(/Sub-Planer.*unbegrenzt/i);
    const rechnerSrc = readFileSync(new URL("../src/ansichten/mandantenrechner.jsx", import.meta.url), "utf8");
    expect(rechnerSrc).not.toMatch(/unbegrenzt kostenfrei/i);
    expect(rechnerSrc).toContain("Sub-Planer mit eigenen Planungsrechten");
  });
});
