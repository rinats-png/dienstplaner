/* ==========================================================================
   M22 / W5-Impl — § 13 D-09: Branchenpaket-Alias-Auflösung, keine Doppelberechnung
   & Z1-Schutz in Angebotskonfigurator, Vertragsübernahme und UI-Komponenten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN, PAKET_MERKMALE, paketBuchbar, paketZustand } from "../server/lib/paketstand.mjs";
import { kannMerkmal, paketVon } from "../server/lib/paketliste.mjs";
import { PREISVERSION_2027, preisversion } from "../server/lib/preise.mjs";
import { paketkosten } from "../src/stufen.js";
import {
  grundEntziehen,
  grundlageErfassen,
  inklusivPaketEntfernen,
  mandantPaketkosten,
  paketKuendigungEntfernen,
  paketSchalten,
  zustimmungErfassen,
} from "../src/paketlogik.js";
import { BranchenModule, gebuchteModulIds } from "../src/module/kern.jsx";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { konditionText, paketAnzeigename } from "../src/komponenten/kundenkonditionen-karte.jsx";
import { KaufmaennischAngebote } from "../src/komponenten/kaufmaennisch-angebote.jsx";
import {
  angebotHtmlRendern,
  angebotRechnen,
  grosskundenBehandeln,
} from "../server/funktionen/grosskunden.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import { sitzungAnlegen } from "../server/lib/sitzungen.mjs";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const FEST_JETZT = Date.parse("2026-12-22T10:00:00Z");

const v27 = preisversion(PREISVERSION_2027);
const Z1_PAKETE = Object.keys(v27.pakete).filter((id) => paketZustand(id) === 1);
const PFLEGE_MERKMALE = PAKET_MERKMALE.pflege;
const KLINIK_MERKMALE = PAKET_MERKMALE.klinik;
const PFLEGE_MODULE = BRANCHENMODULE.filter((x) => x.pakete.includes("pflege")).map((x) => x.id);
const KLINIK_MODULE = BRANCHENMODULE.filter((x) => x.pakete.includes("klinik")).map((x) => x.id);

const reqJson = (pfad, { methode = "GET", rumpf, headers = {} } = {}) => new Request(`http://${WIRT}${pfad}`, {
  method: methode,
  headers: {
    host: WIRT,
    origin: `http://${WIRT}`,
    ...(rumpf !== undefined ? { "content-type": "application/json" } : {}),
    ...headers,
  },
  ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
});

const zustimmung = (paket, preis, datum = "2026-12-15") => ({
  paket,
  datum,
  preis,
  intervall: "monatlich",
  von: "Leitung Test",
});

describe("W5-Impl: Branchenpaket-Alias-Auflösung (paketliste, stufen, paketlogik, kern, Karten)", () => {
  it("paketliste.mjs: kannMerkmal & paketVon lösen pflegeeinrichtungen → pflege & krankenhaus → klinik auf", () => {
    expect(paketVon("pflegeeinrichtungen").id).toBe("pflege");
    expect(paketVon("krankenhaus").id).toBe("klinik");
    expect(paketVon("pflegeeinrichtungen").name).toBe("Pflege und Rettungsdienst");
    expect(paketVon("krankenhaus").name).toBe("Klinik");

    for (const merkmal of PFLEGE_MERKMALE) {
      expect(kannMerkmal({ pakete: ["pflegeeinrichtungen"] }, merkmal), `pflegeeinrichtungen -> ${merkmal}`).toBe(true);
    }
    for (const merkmal of KLINIK_MERKMALE) {
      expect(kannMerkmal({ pakete: ["krankenhaus"] }, merkmal), `krankenhaus -> ${merkmal}`).toBe(true);
    }
    expect(kannMerkmal({ pakete: ["pflegeeinrichtungen"] }, "bereitschaftsdienst")).toBe(false);
    expect(kannMerkmal({ pakete: ["ambulante_pflege"] }, "bereichsplan")).toBe(false);
  });

  it("paketkosten & mandantPaketkosten: Aliase berechnen 49 € / 149 € statt 0 € und nie doppelt", () => {
    expect(paketkosten(["pflegeeinrichtungen"], 0, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027).summe).toBe(49);
    expect(paketkosten(["krankenhaus"], 0, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027).summe).toBe(149);

    /* Keine Doppelberechnung bei Alias + kanonischem Namen */
    const doppeltPflege = paketkosten(["pflege", "pflegeeinrichtungen"], 0, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027);
    expect(doppeltPflege.summe).toBe(49);
    expect(doppeltPflege.gewaehlt.map((p) => p.id)).toEqual(["pflege"]);

    const doppeltKlinik = paketkosten(["klinik", "krankenhaus"], 0, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027);
    expect(doppeltKlinik.summe).toBe(149);
    expect(doppeltKlinik.gewaehlt.map((p) => p.id)).toEqual(["klinik"]);

    /* Klinik/Krankenhaus enthält Pflege/Pflegeeinrichtungen ohne Doppelberechnung */
    const kombi = paketkosten(["krankenhaus", "pflegeeinrichtungen"], 0, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027);
    expect(kombi.summe).toBe(149);
    expect(kombi.enthalten.map((p) => p.id)).toEqual(["pflege"]);

    /* Inklusivplatz mit Alias */
    const inklAlias = paketkosten(["pflegeeinrichtungen"], 1, BRANCHENMODULE, PAKET_FREIGABEN, false, undefined, PREISVERSION_2027, "pflegeeinrichtungen");
    expect(inklAlias.summe).toBe(0);
    expect(inklAlias.frei.map((p) => p.id)).toEqual(["pflege"]);

    /* mandantPaketkosten mit kanonischer & Alias-Zustimmung */
    const mPflegeAlias = {
      preisversion: PREISVERSION_2027,
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [zustimmung("pflegeeinrichtungen", 49)],
    };
    expect(mandantPaketkosten(mPflegeAlias, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-01-01").summe).toBe(49);

    const mPflegeDoppelt = {
      preisversion: PREISVERSION_2027,
      pakete: ["pflege", "pflegeeinrichtungen"],
      paketZustimmungen: [zustimmung("pflege", 49)],
    };
    expect(mandantPaketkosten(mPflegeDoppelt, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-01-01").summe).toBe(49);

    const mKlinikAlias = {
      preisversion: PREISVERSION_2027,
      pakete: ["krankenhaus"],
      paketZustimmungen: [zustimmung("krankenhaus", 149)],
    };
    expect(mandantPaketkosten(mKlinikAlias, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-01-01").summe).toBe(149);

    const mKlinikDoppelt = {
      preisversion: PREISVERSION_2027,
      pakete: ["klinik", "krankenhaus"],
      paketZustimmungen: [zustimmung("klinik", 149)],
    };
    expect(mandantPaketkosten(mKlinikDoppelt, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-01-01").summe).toBe(149);

    /* Kündigung über kanonischen Schlüssel stoppt auch Alias (und umgekehrt) */
    const mGekuendigt = {
      preisversion: PREISVERSION_2027,
      pakete: ["pflege", "pflegeeinrichtungen"],
      paketZustimmungen: [zustimmung("pflege", 49)],
      preisgestaltung: {
        paketKuendigungen: {
          pflege: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
        },
      },
    };
    expect(mandantPaketkosten(mGekuendigt, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-02-01").summe).toBe(0);

    const mAliasGekuendigt = {
      preisversion: PREISVERSION_2027,
      pakete: ["klinik"],
      paketZustimmungen: [zustimmung("klinik", 149)],
      preisgestaltung: {
        paketKuendigungen: {
          krankenhaus: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
        },
      },
    };
    expect(mandantPaketkosten(mAliasGekuendigt, 0, BRANCHENMODULE, PAKET_FREIGABEN, "2027-02-01").summe).toBe(0);

    /* MEDIUM #4: alle Hilfsfunktionen in src/paketlogik.js kanonisieren & deduplizieren */
    const mAlias = { preisversion: PREISVERSION_2027, pakete: ["pflegeeinrichtungen"] };
    const zErg = zustimmungErfassen(mAlias, "pflege", "2026-12-15", "Leitung Test");
    expect(zErg.ok).toBe(true);
    expect(zErg.eintrag).toMatchObject({ paket: "pflege", preis: 49 });
    const gErg = grundlageErfassen(mAlias, "pflegeeinrichtungen", "2026-12-15", "Vertrag § 3", "Betreiber");
    expect(gErg.ok).toBe(true);
    expect(gErg.eintrag).toMatchObject({ paket: "pflege", preis: 49, notiz: "Vertrag § 3" });

    const entz = grundEntziehen({
      paketZustimmungen: [zustimmung("pflegeeinrichtungen", 49), zustimmung("sicherheit", 99)],
      paketGrundlage: [{ ...zustimmung("pflege", 49), notiz: "N1" }],
    }, "pflege");
    expect(entz.paketZustimmungen.map((x) => x.paket)).toEqual(["sicherheit"]);
    expect(entz.paketGrundlage).toEqual([]);

    const pgNachKuend = paketKuendigungEntfernen({
      preisgestaltung: {
        paketKuendigungen: {
          pflegeeinrichtungen: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
          sicherheit: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" },
        },
      },
    }, "pflege");
    expect(Object.keys(pgNachKuend.paketKuendigungen)).toEqual(["sicherheit"]);

    const pgNachInkl = inklusivPaketEntfernen({
      preisgestaltung: { inklusivPaket: "krankenhaus", inklusivPakete: ["krankenhaus", "sicherheit"] },
    }, "klinik");
    expect(pgNachInkl.inklusivPaket).toBeUndefined();
    expect(pgNachInkl.inklusivPakete).toEqual(["sicherheit"]);

    expect(paketSchalten({ pakete: ["pflegeeinrichtungen"] }, "pflege", true).pakete).toEqual(["pflege"]);
    expect(paketSchalten({ pakete: ["pflege", "pflegeeinrichtungen"] }, "pflegeeinrichtungen", false).pakete).toEqual([]);
  });

  it("src/module/kern.jsx: gebuchteModulIds & BranchenModule-SSR lösen Alias-Pakete auf", () => {
    const pflegeIds = gebuchteModulIds({ pakete: ["pflegeeinrichtungen"] });
    for (const id of PFLEGE_MODULE) expect(pflegeIds.has(id), `pflegeeinrichtungen -> ${id}`).toBe(true);

    const klinikIds = gebuchteModulIds({ pakete: ["krankenhaus"] });
    for (const id of KLINIK_MODULE) expect(klinikIds.has(id), `krankenhaus -> ${id}`).toBe(true);

    const htmlPflege = renderToStaticMarkup(h(BranchenModule, {
      sitz: { mandant: { id: "m-p", name: "Pflegeheim Alias", pakete: ["pflegeeinrichtungen"], einstellungen: {} } },
      akt: {},
      darf: () => true,
    }));
    const pflegeArtikel = htmlPflege.match(/<article[^>]*aria-label="Bereichs- und Wachabteilungsplanung"[\s\S]*?<\/article>/);
    expect(pflegeArtikel).toBeTruthy();
    expect(pflegeArtikel[0]).not.toContain("Paket nicht gebucht");
    expect(pflegeArtikel[0]).toContain("Einschalten");

    const htmlKlinik = renderToStaticMarkup(h(BranchenModule, {
      sitz: { mandant: { id: "m-k", name: "Klinik Alias", pakete: ["krankenhaus"], einstellungen: {} } },
      akt: {},
      darf: () => true,
    }));
    const klinikArtikel = htmlKlinik.match(/<article[^>]*aria-label="Bereitschaftsdienst und Rufbereitschaft mit Anrechnung"[\s\S]*?<\/article>/);
    expect(klinikArtikel).toBeTruthy();
    expect(klinikArtikel[0]).not.toContain("Paket nicht gebucht");
    expect(klinikArtikel[0]).toContain("Einschalten");

    /* MEDIUM #3: <Oberflaechen> erhält kanonische Paketliste und zeigt aktive Moduloberfläche */
    const htmlOberflaeche = renderToStaticMarkup(h(BranchenModule, {
      sitz: {
        rolle: "leitung",
        mandant: {
          id: "m-ob",
          name: "Pflegeheim Oberfläche",
          pakete: ["pflegeeinrichtungen"],
          einstellungen: { branchenmodule: { bereichsplan: { an: true } } },
          einheiten: [{ id: "e-1", name: "Wohnbereich A" }],
          dienstarten: [{ id: "d-1", name: "Früh" }],
        },
      },
      akt: {},
      darf: () => true,
    }));
    expect(htmlOberflaeche).not.toContain("Kein Branchenmodul wirkt in diesem Betrieb.");
    expect(htmlOberflaeche).toContain('aria-label="Bereiche"');
  });

  it("TarifwechselKarte & KundenKonditionenKarte: dynamische Paketnamen + Alias-Deduplizierung", () => {
    const twPflege = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-1", tarif: "basis", preisversion: PREISVERSION_2027 },
      kennzahlen: { aktiveMitarbeiter: 20, standorte: 1, planer: 1 },
      stichtag: "2027-01-15",
      pakete: ["pflegeeinrichtungen"],
    }));
    expect(twPflege).toContain("Pflege und Rettungsdienst");
    expect(twPflege).toContain("49,00");

    const twPflegeDoppelt = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-1", tarif: "basis", preisversion: PREISVERSION_2027 },
      kennzahlen: { aktiveMitarbeiter: 20, standorte: 1, planer: 1 },
      stichtag: "2027-01-15",
      pakete: ["pflege", "pflegeeinrichtungen"],
    }));
    expect(twPflegeDoppelt).toContain("49,00");
    expect(twPflegeDoppelt).not.toContain("98,00");

    const twKlinik = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-1", tarif: "basis", preisversion: PREISVERSION_2027 },
      kennzahlen: { aktiveMitarbeiter: 20, standorte: 1, planer: 1 },
      stichtag: "2027-01-15",
      pakete: ["krankenhaus"],
    }));
    expect(twKlinik).toContain("Klinik");
    expect(twKlinik).toContain("149,00");

    const twKlinikDoppelt = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-1", tarif: "basis", preisversion: PREISVERSION_2027 },
      kennzahlen: { aktiveMitarbeiter: 20, standorte: 1, planer: 1 },
      stichtag: "2027-01-15",
      pakete: ["klinik", "krankenhaus"],
    }));
    expect(twKlinikDoppelt).toContain("149,00");
    expect(twKlinikDoppelt).not.toContain("298,00");

    /* KundenKonditionenKarte: keine 4-Paket-Hardcoded-Map */
    expect(paketAnzeigename("pflegeeinrichtungen")).toBe("Pflege und Rettungsdienst");
    expect(paketAnzeigename("krankenhaus")).toBe("Klinik");
    expect(paketAnzeigename("sicherheit")).toBe("Sicherheitsdienst");
    expect(paketAnzeigename("industrie")).toBe("Industrie, Technik und Anlagen");
    expect(paketAnzeigename("ambulante_pflege")).toBe("Ambulante Pflege");
    expect(konditionText({ art: "aktionspaket", paketId: "pflegeeinrichtungen" }))
      .toBe("Pflege und Rettungsdienst kostenlos (Inklusivplatz bleibt unberührt)");
    expect(konditionText({ art: "aktionspaket", paketId: "krankenhaus" }))
      .toBe("Klinik kostenlos (Inklusivplatz bleibt unberührt)");
  });
});

describe("W5-Impl: Z1-Schutz in Angeboten, Vertragsübernahme und KaufmaennischAngebote-UI", () => {
  let datenDir;
  let betreiberToken;
  let prevEnv;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FEST_JETZT);
    prevEnv = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    };
    datenDir = mkdtempSync(path.join(tmpdir(), "centric-w5-z1-"));
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w5-z1-test-01234567890123456789";

    const s = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(s, "haupt", {
      version: VERSION,
      mandanten: [
        {
          id: "m-z1",
          name: "Z1 Schutz GmbH",
          tarif: "basis",
          preisversion: PREISVERSION_2027,
          pakete: ["pflege"],
          standorte: [{ id: "st-1", name: "Haus 1", personen: 20 }],
          personen: [{ id: "p-0", status: "aktiv", eintritt: "2025-01-01", rolle: "leitung" }],
        },
      ],
    }, { durch: "W5-Z1 Test" });

    betreiberToken = (await sitzungAnlegen({
      rolle: "betreiber",
      bestand: "haupt",
      konto: "w5-z1-betreiber",
      name: "Betreiber W5",
      zweifaktor: true,
      seit: FEST_JETZT,
    }, 24 * 3600 * 1000)).token;
  });

  afterAll(() => {
    vi.useRealTimers();
    for (const [k, v] of Object.entries(prevEnv || {})) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (datenDir) rmSync(datenDir, { recursive: true, force: true });
  });

  it("BLOCKER #2 & MEDIUM #5: angebotRechnen dedupliziert Alias-Duplikate & erkennt Z1 auch in inklusivPaket/inklusivPakete", () => {
    const pflegeBasis = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["pflege", "pflegeeinrichtungen"],
    });
    expect(pflegeBasis.ok).toBe(true);
    const pflegePosten = pflegeBasis.berechnung.standardPosten.filter((p) => p.art === "paket");
    expect(pflegePosten).toHaveLength(1);
    expect(pflegePosten[0]).toMatchObject({ id: "pflegeeinrichtungen", betrag: 49 });

    const klinikBasis = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["klinik", "krankenhaus"],
    });
    expect(klinikBasis.ok).toBe(true);
    const klinikBasisPosten = klinikBasis.berechnung.standardPosten.filter((p) => p.art === "paket");
    expect(klinikBasisPosten).toHaveLength(1);
    expect(klinikBasisPosten[0]).toMatchObject({ id: "krankenhaus", betrag: 149 });

    const klinikCorp = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["klinik", "krankenhaus"],
    });
    expect(klinikCorp.ok).toBe(true);
    const klinikCorpPosten = klinikCorp.berechnung.standardPosten.filter((p) => p.art === "paket");
    expect(klinikCorpPosten).toHaveLength(1);
    expect(klinikCorpPosten[0]).toMatchObject({ id: "krankenhaus", status: "angerechnet", anrechnung: 99, betrag: 50 });

    const kombi = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["klinik", "krankenhaus", "pflege", "pflegeeinrichtungen"],
    });
    expect(kombi.ok).toBe(true);
    expect(kombi.berechnung.doppelberechnungSchutz).toHaveLength(1);
    expect(kombi.berechnung.doppelberechnungSchutz[0]).toEqual({
      paket: "pflegeeinrichtungen",
      enthaltenIn: "krankenhaus",
      ersparnis: 49,
    });

    /* Z1 in inklusivPaket & inklusivPakete */
    const inklEinzel = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["pflege"],
      inklusivPaket: "ambulante_pflege",
    });
    expect(inklEinzel.ok).toBe(true);
    expect(inklEinzel.berechnung.geplantePakete).toEqual(["ambulante_pflege"]);
    expect(angebotHtmlRendern({
      nummer: "ANG-2026-0100",
      version: 1,
      mandantName: "Test",
      titel: "Inklusiv Z1",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      erstelltAm: "2026-12-22T10:00:00.000Z",
      konfiguration: { preisversion: PREISVERSION_2027, pakete: ["pflege"], inklusivPaket: "ambulante_pflege" },
      berechnung: { preisversion: PREISVERSION_2027, gesamtNetto: 999, mrr: 999 },
    })).toContain("ambulante_pflege");

    const inklListe = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 1,
      betriebsleiter: 0,
      standortPersonen: [10],
      pakete: ["pflege"],
      inklusivPakete: ["rettungsdienst"],
    });
    expect(inklListe.ok).toBe(true);
    expect(inklListe.berechnung.geplantePakete).toEqual(["rettungsdienst"]);
    expect(angebotHtmlRendern({
      nummer: "ANG-2026-0101",
      version: 1,
      mandantName: "Test",
      titel: "InklusivListe Z1",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      erstelltAm: "2026-12-22T10:00:00.000Z",
      konfiguration: { preisversion: PREISVERSION_2027, pakete: ["pflege"], inklusivPakete: ["rettungsdienst"] },
      berechnung: { preisversion: PREISVERSION_2027, gesamtNetto: 999, mrr: 999 },
    })).toContain("rettungsdienst");
  });

  it("kennt exakt alle 13 Z1-Pakete + 4 Z3-Pakete, kennzeichnet sie in angebotRechnen & angebotHtmlRendern als unverbindlichen Ausblick", () => {
    const Z3_PAKETE = Object.keys(v27.pakete).filter((id) => paketZustand(id) === 3);
    const NICHT_BUCHBAR = [...Z3_PAKETE, ...Z1_PAKETE];
    expect(Z3_PAKETE).toHaveLength(4);
    expect(Z1_PAKETE).toHaveLength(13);
    for (const id of ["ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"]) {
      expect(Z3_PAKETE).toContain(id);
      expect(paketBuchbar(id)).toBe(false);
    }
    for (const id of ["gastronomie", "komplexe_bos", "rettungsdienst", "krankentransport"]) {
      expect(Z1_PAKETE).toContain(id);
      expect(paketBuchbar(id)).toBe(false);
    }

    const erg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 5,
      betriebsleiter: 1,
      standortPersonen: [100],
      pakete: ["pflege", ...NICHT_BUCHBAR],
    });
    expect(erg.ok).toBe(true);
    expect(erg.konfiguration.geplantePakete).toEqual(NICHT_BUCHBAR);
    expect(erg.berechnung.geplantePakete).toEqual(NICHT_BUCHBAR);
    expect(erg.berechnung.geplantePaketeHinweis).toContain("Z3 · technisch verfügbar");
    expect(erg.berechnung.geplantePaketeHinweis).toContain("Z1 · in Vorbereitung");

    for (const pid of Z3_PAKETE) {
      const posten = erg.berechnung.standardPosten.find((p) => p.art === "paket" && p.id === pid);
      expect(posten, pid).toBeTruthy();
      expect(posten.zustand, pid).toBe(3);
      expect(posten.buchbar, pid).toBe(false);
      expect(posten.ausblick, pid).toBe(true);
      expect(posten.status, pid).toContain("Z3 · unverbindlicher Ausblick, technisch verfügbar");
    }
    for (const pid of Z1_PAKETE) {
      const posten = erg.berechnung.standardPosten.find((p) => p.art === "paket" && p.id === pid);
      expect(posten, pid).toBeTruthy();
      expect(posten.zustand, pid).toBe(1);
      expect(posten.buchbar, pid).toBe(false);
      expect(posten.ausblick, pid).toBe(true);
      expect(posten.status, pid).toContain("Z1 · unverbindlicher Ausblick, in Vorbereitung");
    }

    const z5Posten = erg.berechnung.standardPosten.find((p) => p.art === "paket" && p.id === "pflege");
    expect(z5Posten.buchbar).toBeUndefined();
    expect(z5Posten.ausblick).toBeUndefined();

    const html = angebotHtmlRendern({
      nummer: "ANG-2026-0099",
      version: 1,
      mandantName: "Z1 Schutz GmbH",
      titel: "Ausblick-Angebot",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      erstelltAm: "2026-12-22T10:00:00.000Z",
      konfiguration: erg.konfiguration,
      berechnung: erg.berechnung,
    });
    expect(html).toContain("Unverbindlicher Ausblick (Z1/Z3 · noch nicht buchbar)");
    expect(html).toContain("ambulante_pflege");
    expect(html).toContain("komplexe_bos");
  });

  it("POST /api/grosskunden/angebote/uebernehmen blockiert Z1-Pakete fail-closed (409) und lässt m.pakete unberührt", async () => {
    const auth = { authorization: `Bearer ${betreiberToken}` };
    const createRes = await grosskundenBehandeln(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      headers: auth,
      rumpf: {
        mandantId: "m-z1",
        mandantName: "Z1 Schutz GmbH",
        titel: "Z1-Block-Test",
        gueltigBis: "2027-01-31",
        konfiguration: {
          preisversion: PREISVERSION_2027,
          tarif: "corporate",
          planer: 4,
          betriebsleiter: 1,
          standortPersonen: [80],
          pakete: ["pflege", "ambulante_pflege", "komplexe_bos"],
        },
      },
    }));
    expect(createRes.status).toBe(201);
    const { angebot } = await createRes.json();
    expect(angebot.berechnung.geplantePakete).toEqual(["ambulante_pflege", "komplexe_bos"]);

    expect((await grosskundenBehandeln(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: angebot.id, aktion: "status", status: "gesendet" },
    }))).status).toBe(200);
    expect((await grosskundenBehandeln(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", headers: auth, rumpf: { id: angebot.id, aktion: "status", status: "angenommen" },
    }))).status).toBe(200);

    const faktorSpy = vi.fn(async () => ({ aktiv: true }));
    const uebRes = await grosskundenBehandeln(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }), { betreiberFaktorFrischFn: faktorSpy });
    expect(uebRes.status).toBe(409);
    expect(faktorSpy).not.toHaveBeenCalled();
    const uebJson = await uebRes.json();
    expect(uebJson.code).toBe("GEPLANTE_PAKETE_NICHT_BUCHBAR");
    expect(uebJson.geplantePakete).toEqual(["ambulante_pflege", "komplexe_bos"]);

    const realStore = getStore({ name: "centric", consistency: "strong" });
    const kern = await realStore.get("kern:haupt", { type: "json" });
    const m = kern.mandanten.find((x) => x.id === "m-z1");
    expect(m.pakete).toEqual(["pflege"]);
    expect(m.vorgemerkterTarifwechsel).toBeUndefined();

    const listJson = await (await grosskundenBehandeln(reqJson("/api/grosskunden/angebote", { headers: auth }))).json();
    expect(listJson.items.find((x) => x.id === angebot.id).uebernommenAm).toBeUndefined();
  });

  it("KaufmaennischAngebote-SSR: 4 Z3-Pakete & 13 Z1-Pakete tragen ihre Badges, 0 Hex-Farben & 0 Inline-Radius-Literale", () => {
    const Z3_PAKETE = Object.keys(v27.pakete).filter((id) => paketZustand(id) === 3);
    const html = renderToStaticMarkup(h(KaufmaennischAngebote, {
      heuteTag: "2026-12-22",
      uebersicht: { alleMandanten: [] },
      preisliste: { items: [] },
      angebote: {
        items: [
          {
            id: "ang-z1-ui",
            nummer: "ANG-2026-0077",
            version: 1,
            mandantId: "m-z1",
            mandantName: "Z1 Schutz GmbH",
            titel: "UI Z1 Offer",
            status: "angenommen",
            gueltigBis: "2027-01-31",
            konfiguration: { preisversion: PREISVERSION_2027, pakete: ["ambulante_pflege"] },
            berechnung: { preisversion: PREISVERSION_2027, gesamtNetto: 1048, mrr: 1048, geplantePakete: ["ambulante_pflege"] },
          },
        ],
        uebergaenge: {},
      },
      setFehler: () => {},
      setMeldung: () => {},
    }));

    const labelBloecke = [...html.matchAll(/<label class="c15-km-check">([\s\S]*?)<\/label>/g)].map((m) => m[1]);
    const z3Labels = labelBloecke.filter((b) => b.includes("Z3 · technisch verfügbar"));
    const z1Labels = labelBloecke.filter((b) => b.includes("Z1 · in Vorbereitung"));
    expect(z3Labels).toHaveLength(4);
    expect(z1Labels).toHaveLength(13);

    for (const pid of Z3_PAKETE) {
      const wort = pid.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const treffer = labelBloecke.find((b) => b.includes(`${wort} (`));
      expect(treffer, pid).toBeTruthy();
      expect(treffer, pid).toContain("Z3 · technisch verfügbar");
    }
    for (const pid of Z1_PAKETE) {
      const wort = pid.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const treffer = labelBloecke.find((b) => b.includes(`${wort} (`));
      expect(treffer, pid).toBeTruthy();
      expect(treffer, pid).toContain("Z1 · in Vorbereitung");
    }

    for (const z5Name of ["Pflegeeinrichtungen (", "Krankenhaus (", "Sicherheit (", "Industrie ("]) {
      const treffer = labelBloecke.find((b) => b.includes(z5Name));
      expect(treffer, z5Name).toBeTruthy();
      expect(treffer, z5Name).not.toContain("Z1 · in Vorbereitung");
      expect(treffer, z5Name).not.toContain("Z3 · technisch verfügbar");
    }

    expect(html).toContain("Übernahme gesperrt (Z3)");

    const src = readFileSync(path.join(WURZEL, "src/komponenten/kaufmaennisch-angebote.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/borderRadius\s*:/);
  });
});
