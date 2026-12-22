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
import { mandantPaketkosten } from "../src/paketlogik.js";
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
    const klinikArtikel = htmlKlinik.match(/<article[^>]*aria-label="Bereitschafts- und Rufbereitschaftsdienst"[\s\S]*?<\/article>/);
    expect(klinikArtikel).toBeTruthy();
    expect(klinikArtikel[0]).not.toContain("Paket nicht gebucht");
    expect(klinikArtikel[0]).toContain("Einschalten");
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

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FEST_JETZT);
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
    if (datenDir) rmSync(datenDir, { recursive: true, force: true });
  });

  it("kennt exakt alle 17 Z1-Pakete, kennzeichnet sie in angebotRechnen & angebotHtmlRendern als unverbindlichen Ausblick", () => {
    expect(Z1_PAKETE).toHaveLength(17);
    for (const id of ["ambulante_pflege", "gastronomie", "komplexe_bos", "rettungsdienst", "krankentransport"]) {
      expect(Z1_PAKETE).toContain(id);
      expect(paketBuchbar(id)).toBe(false);
    }

    const erg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "corporate",
      planer: 5,
      betriebsleiter: 1,
      standortPersonen: [100],
      pakete: ["pflege", ...Z1_PAKETE],
    });
    expect(erg.ok).toBe(true);
    expect(erg.konfiguration.geplantePakete).toEqual(Z1_PAKETE);
    expect(erg.berechnung.geplantePakete).toEqual(Z1_PAKETE);
    expect(erg.berechnung.geplantePaketeHinweis).toContain("Z1 · in Vorbereitung");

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
    expect(html).toContain("Unverbindlicher Ausblick (Z1 · in Vorbereitung, noch nicht buchbar)");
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

    const uebRes = await grosskundenBehandeln(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", headers: auth, rumpf: { id: angebot.id, zweifaktor: "123456" },
    }), { betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(uebRes.status).toBe(409);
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

  it("KaufmaennischAngebote-SSR: alle 17 Z1-Pakete tragen Badge 'Z1 · in Vorbereitung', 0 Hex-Farben & 0 Inline-Radius-Literale", () => {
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
    const z1Labels = labelBloecke.filter((b) => b.includes("Z1 · in Vorbereitung"));
    expect(z1Labels).toHaveLength(17);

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
    }

    expect(html).toContain("Übernahme gesperrt (Z1)");

    const src = readFileSync(path.join(WURZEL, "src/komponenten/kaufmaennisch-angebote.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/borderRadius\s*:/);
  });
});
