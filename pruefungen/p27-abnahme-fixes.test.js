/* ==========================================================================
   PR #798 — P27-Abnahme-Fixes, Crystal-C (pin-frei) & UI-Nachträge
   Regressionstests für L-P1-01, L-P1-02, L-P1-04, L-P1-05, L-P2-01, L-P2-03,
   L-P2-04, L-P2-05, L-P2-06, L-P2-08, L-P3-02, Crystal-C & Subagent-B-UI.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paketPositionen } from "../src/paketlogik.js";
import { preis, baueRechnung } from "../src/lib/fachlogik.js";
import { eur } from "../src/lib/format.js";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  PREISVERSION_1219,
  preisRechnen,
  tarifWechselVorschau,
} from "../server/lib/preise.mjs";
import {
  paketBekannt,
  paketZustand,
  paketBuchbar,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { kundenOverrideValidieren } from "../server/lib/preisverwaltung.mjs";
import { vorabanzeige, WARNSTUFEN_2027 } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { pdfText, angebotPDF } from "../server/lib/angebot-pdf.mjs";
import { betreibercodesLage } from "../server/lib/betreibercodes-lage.mjs";
import { ANGEBOT_STATUS, ANGEBOT_UEBERGAENGE } from "../server/funktionen/grosskunden.mjs";
import { KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";
import { KaufmaennischAngebote } from "../src/komponenten/kaufmaennisch-angebote.jsx";
import { IntelligenceKontingentVorschau } from "../src/komponenten/intelligence-kontingent.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function memStore() {
  const m = new Map();
  let writes = 0;
  return {
    get writes() { return writes; },
    resetWrites() { writes = 0; },
    async get(k) { return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null; },
    async setJSON(k, v) { writes++; m.set(k, JSON.parse(JSON.stringify(v))); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    dump() { return Object.fromEntries(m.entries()); },
  };
}

describe("L-P1-01: paketPositionen() bei Inklusanrechnung (Decision #5)", () => {
  it("weist Listenpreis im Einzelpreis, Restbetrag im Betrag und klaren Abzugshinweis aus", () => {
    const pos = paketPositionen({
      pakete: [{ id: "klinik", name: "Klinik", aufpreis: 149, angerechnet: true, anrechnung: 99, restbetrag: 50 }],
      paketeFrei: [],
      paketeNichtBerechnet: [],
      paketeEnthalten: [],
      anteil: 1,
    }, eur);
    expect(pos).toEqual([{
      text: "Branchenpaket Klinik (149 € − 99 € Inklusanrechnung)",
      menge: "",
      einzel: eur(149),
      betrag: eur(50),
      paketId: "klinik",
    }]);

    const anteilig = paketPositionen({
      pakete: [{ id: "klinik", name: "Klinik", aufpreis: 149 }],
      paketeZahlend: [{ id: "klinik", angerechnet: true, anrechnung: 99, restbetrag: 50 }],
      paketeFrei: [],
      paketeNichtBerechnet: [],
      paketeEnthalten: [],
      anteil: 0.5,
    }, eur);
    expect(anteilTest(anteilig[0])).toEqual({ einzel: eur(149), betrag: eur(25) });
  });
});

function anteilTest(p) {
  return { einzel: p.einzel, betrag: p.betrag };
}

describe("L-P1-02 + BetreiberDetail: 2027-Standortpauschale, Individual null & Zusatzposten", () => {
  it("baueRechnung() rendert 2027-Standortpauschale, Zusatzposten und Nachbuchungen ohne 'undefined/0 Personen'", () => {
    const mandant = {
      id: "m-2027-rg",
      name: "Praxistest GmbH",
      branche: "sicherheit",
      status: "aktiv",
      seit: "2027-01-01",
      tarif: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [],
      standorte: [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }, { id: "s3", name: "S3" }],
      einheiten: [{ id: "e1", name: "E1", standortId: "s1" }],
      dienstarten: [],
      personen: [
        { id: "p1", vorname: "A", nachname: "B", rolle: "leitung", einheitId: "e1", eintritt: "2027-01-01" },
        { id: "p2", vorname: "C", nachname: "D", rolle: "planung", einheitId: "e1", eintritt: "2027-01-01" },
        { id: "p3", vorname: "E", nachname: "F", rolle: "planung", einheitId: "e1", eintritt: "2027-01-01" },
      ],
      pakete: [],
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2026-12",
          zustimmung: { von: "Leitung", datum: "2026-11-10" },
        },
      },
      rabattGrund: 0,
    };
    const db = {
      mandanten: [mandant],
      rechnungen: [],
      betreiber: { firma: "CENTRIC Test", anschrift: "Weg 1", ustId: "DE0", iban: "DE0", steuersatz: 19, zahlungsziel: 14 },
    };
    const p = preis(db, mandant, "2027-02");
    expect(p.standortzuschlaege.posten).toHaveLength(1);
    expect(p.standortzuschlaege.posten[0]).toMatchObject({ menge: 2, einzel: 49, zuschlag: 98, text: "Zusätzliche Standorte" });

    const rg = baueRechnung(db, mandant, "2027-02");
    const stZeile = rg.positionen.find((x) => x.text === "Zusätzliche Standorte");
    expect(stZeile).toMatchObject({ menge: "2×", einzel: eur(49), betrag: eur(98) });
    expect(JSON.stringify(rg.positionen)).not.toMatch(/undefined|– Personen/);
    expect(rg.positionen.some((x) => x.text === "Intelligence Assist" && x.betrag === eur(19))).toBe(true);

    const html = renderToStaticMarkup(h(BetreiberDetail, {
      db,
      mandantId: mandant.id,
      akt: {
        rechnungStellen: () => {},
        loescheMandant: () => {},
        setzeMandantFeld: () => {},
      },
      zurueck: () => {},
    }));
    expect(html).toContain("Zusätzliche Standorte");
    expect(html).toContain("Intelligence Assist");
    expect(html).not.toContain("– Personen");
  });

  it("individual (standorteInklusive === null) zeigt 'individuell vereinbart'", () => {
    const m = {
      id: "m-ind",
      name: "Konzern AG",
      branche: "industrie",
      status: "aktiv",
      seit: "2027-01-01",
      tarif: "individual",
      preisversion: AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [],
      standorte: [{ id: "s1", name: "HQ" }],
      einheiten: [{ id: "e1", name: "E1", standortId: "s1" }],
      personen: [],
      pakete: [],
      rabattGrund: 0,
    };
    const db = {
      mandanten: [m],
      rechnungen: [],
      betreiber: { firma: "CENTRIC Test", anschrift: "Weg 1", ustId: "DE0", iban: "DE0", steuersatz: 19, zahlungsziel: 14 },
    };
    const rg = baueRechnung(db, m, "2027-02");
    expect(rg.positionen[0].menge).toContain("individuell vereinbart");
    expect(rg.positionen[0].menge).not.toContain("null");
  });
});

describe("L-P1-04: Wachstumsschutz-Persistenz (idempotent & fail-closed)", () => {
  let datenDir;
  let preisverwaltungBehandeln;
  let sitzungAnlegen;
  let betreiberToken;

  beforeAll(async () => {
    datenDir = mkdtempSync(path.join(tmpdir(), "p27-abn-ws-"));
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "test-pfeffer-p27-abnahme-0123456789";
    ({ preisverwaltungBehandeln } = await import("../server/funktionen/preisverwaltung.mjs"));
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-02-10T10:00:00.000Z"));
    betreiberToken = (await sitzungAnlegen({
      rolle: "betreiber",
      bestand: "haupt",
      name: "B",
      person: null,
      betrieb: 0,
      mandantId: null,
      zweifaktor: true,
    }, 3600_000)).token;
  });

  afterAll(() => {
    vi.useRealTimers();
    if (datenDir) rmSync(datenDir, { recursive: true, force: true });
  });

  it("persistiert Überschreitungstage idempotent ohne Doppel-Schreibvorgänge", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { VERSION } = await import("../src/migration.js");
    const real = getStore({ name: "centric", consistency: "strong" });
    let writes = 0;
    const st = {
      get: (...a) => real.get(...a),
      getMetadata: (...a) => real.getMetadata(...a),
      getWithMetadata: (...a) => real.getWithMetadata(...a),
      list: (...a) => real.list(...a),
      delete: (...a) => real.delete(...a),
      set: (...a) => real.set(...a),
      async setJSON(k, v) { writes++; return real.setJSON(k, v); },
    };
    const personen = Array.from({ length: 52 }, (_, i) => ({
      id: `p-${i}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      eintritt: "2027-01-01",
    }));
    await B.bestandSchreiben(real, "haupt", {
      version: VERSION,
      mandanten: [{ id: "m-ws", name: "WS GmbH", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, personen }],
    }, { durch: "P27-Abnahme-Test" });
    const req = () => new Request("http://127.0.0.1/api/preisverwaltung/wachstumsschutz", {
      method: "GET",
      headers: { host: "127.0.0.1", origin: "http://127.0.0.1", authorization: `Bearer ${betreiberToken}` },
    });

    const r1 = await preisverwaltungBehandeln(req(), { store: st, jetzt: "2027-02-10T10:00:00.000Z" });
    expect(r1.status).toBe(200);
    const d1 = await r1.json();
    expect(d1.eintraege[0].bewertung.verbrauchtTage).toBe(1);
    expect(writes).toBe(1);

    const r2 = await preisverwaltungBehandeln(req(), { store: st, jetzt: "2027-02-10T11:00:00.000Z" });
    expect(r2.status).toBe(200);
    expect(writes).toBe(1);
  });
});

describe("L-P1-05 & L-P2-04: Angebotsstatus archiviert & Vertragsübernahme-Härtung", () => {
  it("ANGEBOT_STATUS & ANGEBOT_UEBERGAENGE enthalten archiviert", () => {
    expect(ANGEBOT_STATUS).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.entwurf).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.gesendet).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.angenommen).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.abgelehnt).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.abgelaufen).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.archiviert).toEqual([]);
  });

  it("grosskunden.mjs verkürzt keine Tarifgrenzen, mappt individuelleEinheiten & sperrt Priority-Support (422)", () => {
    const src = readFileSync(path.join(WURZEL, "server/funktionen/grosskunden.mjs"), "utf8");
    expect(src).not.toContain("maxMitarbeiter: k.aktiveMitarbeiter");
    expect(src).not.toContain("standorteInklusive: k.standortPersonen.length");
    expect(src).toContain("kiKontingent: k.individuelleEinheiten");
    expect(src).toContain('PRIORITY_SUPPORT_GESPERRT');
  });
});

describe("L-P2-03, L-P2-05, L-P2-06, L-P2-08, L-P3-02 & Crystal-C", () => {
  it("L-P2-03: gueltigBis < gueltigAb wird abgelehnt (reihenfolgenunabhängig); festpreis prüft Zeitraum", () => {
    expect(kundenOverrideValidieren({ gueltigAb: "2027-06-01", gueltigBis: "2027-05-31" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ gueltigBis: "2027-05-31", gueltigAb: "2027-06-01" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ gueltigAb: "2027-06-01", gueltigBis: "2027-06-01" }).ok).toBe(true);

    const innerhalb = preisRechnen(AKTUELLE_PREISVERSION, {
      tarif: "basis",
      planer: 1,
      stichtag: "2027-03-01",
      override: { festpreis: 55, gueltigAb: "2027-02-01", gueltigBis: "2027-04-01" },
    });
    expect(innerhalb.gesamt).toBe(55);
    const ausserhalb = preisRechnen(AKTUELLE_PREISVERSION, {
      tarif: "basis",
      planer: 1,
      stichtag: "2027-05-01",
      override: { festpreis: 55, gueltigAb: "2027-02-01", gueltigBis: "2027-04-01" },
    });
    expect(ausserhalb.gesamt).toBeGreaterThan(55);
  });

  it("L-P2-05: Alias-Auflösung pflegeeinrichtungen→pflege & krankenhaus→klinik, ambulante_pflege bleibt Z1", () => {
    expect(paketBekannt("pflegeeinrichtungen")).toBe(true);
    expect(paketBekannt("krankenhaus")).toBe(true);
    expect(paketZustand("pflegeeinrichtungen")).toBe(5);
    expect(paketBuchbar("krankenhaus")).toBe(true);
    expect(paketZustand("ambulante_pflege")).toBe(1);
    expect(paketBuchbar("ambulante_pflege")).toBe(false);
    expect(pruefePaketFreigaben({
      krankenhaus: { stufe: "buchbar", datum: "2026-12-21", von: "T", nachweis: "N" },
    })).toEqual(["krankenhaus: unbekanntes Paket"]);
  });

  it("L-P2-06: tarifWechselVorschau fällt auf preisversionFuer zurück (Altvertrag bleibt geschützt)", () => {
    const r = tarifWechselVorschau({ tarif: "basis" }, { aktiveMitarbeiter: 150, standorte: 4 }, { stichtag: "2027-01-10" });
    expect(r.version).toBe("2026-11-24");
    expect(r.wechselErforderlich).toBe(false);
  });

  it("L-P2-08: vorabanzeige handhabt 2027-Tarife fail-closed ohne Division durch null und nutzt WARNSTUFEN_2027", () => {
    const vNull = vorabanzeige({ tarif: "assist", verbrauchtCredits: 0, verbrauchtMikroEuro: 0, credits: 10 });
    expect(vNull).toMatchObject({ moeglich: false, grund: "budget_nicht_freigegeben", warnstufeNach: 100 });
    const v27 = vorabanzeige({
      tarif: "assist",
      versionId: AKTUELLE_PREISVERSION,
      grenzen: { credits: 1000, budgetMikroEuro: 10_000_000 },
      verbrauchtCredits: 740,
      verbrauchtMikroEuro: 0,
      credits: 10,
    });
    expect(WARNSTUFEN_2027).toEqual([75, 90, 100]);
    expect(v27.warnstufeNach).toBe(75);
  });

  it("L-P3-02: angebot-pdf.mjs normalisiert \\u202f zu WinAnsi ohne '?'", () => {
    expect(pdfText("1\u202f299,00\u202f€")).not.toContain("?");
    expect(pdfText("1\u202f299,00\u202f€")).toContain("\u00a0");
    const bytes = angebotPDF({
      nummer: "ANG-2027-0001",
      titel: "Angebot Test",
      mandantName: "Muster GmbH",
      status: "entwurf",
      berechnung: { gesamtNetto: 1299, mrr: 1299, jahreswertNetto: 15588, gesamtBrutto: 1545.81 },
    });
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).toContain("1.299,00");
    expect(text).not.toMatch(/1\?299|299,00\?/);
  });

  it("Crystal-C: betreibercodesLage ohne internen Pfad; .c15-betrieb-raster mit 1.6fr", () => {
    const l = betreibercodesLage({
      a: { rolle: "betreiber", bestand: "r1" },
      b: { rolle: "betreiber", bestand: "r2" },
    }, Date.parse("2026-12-22T10:00:00Z"));
    expect(l.hinweis).toContain("2 Betreibercodes aktiv");
    expect(l.hinweis).toContain("E-8");
    expect(l.hinweis).not.toContain("docs/acc45/");

    const css = readFileSync(path.join(WURZEL, "src/crystal15/crystal.css"), "utf8");
    expect(css).toMatch(/\.c15-betrieb-raster\s*\{[^}]*minmax\(0,\s*1\.6fr\)\s+minmax\(0,\s*1fr\)/);
  });
});

describe("L-P2-01 + Subagent B UI-Fixes: Konsole, Angebote & IntelligenceKontingentVorschau", () => {
  it("KaufmaennischKonsole zeigt Post-Cutover-Labels, 2026-12-19 vs 2026-12-21 & saubere Onboarding-Labels", () => {
    const tarifeHtml = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "tarife" }));
    expect(tarifeHtml).not.toContain("Entwurf 2026-12-21");
    expect(tarifeHtml).toContain(`Aktiv ${AKTUELLE_PREISVERSION}`);

    const dlHtml = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "dienstleistungen" }));
    expect(dlHtml).toContain("Enterprise (ab)");
    expect(dlHtml).not.toContain("EnterpriseAb");
    expect(dlHtml).not.toContain("PersoenlichAb");

    const kalkHtml = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "kalkulation" }));
    expect(kalkHtml).toContain(`${PREISVERSION_1219} vs. ${AKTUELLE_PREISVERSION}`);
  });

  it("KaufmaennischAngebote zeigt eindeutige Preisversionen ohne Duplikat", () => {
    const html = renderToStaticMarkup(h(KaufmaennischAngebote, {
      heuteTag: "2026-12-22",
      uebersicht: { alleMandanten: [] },
      preisliste: { items: [] },
      angebote: { items: [], uebergaenge: {} },
      setFehler: () => {},
      setMeldung: () => {},
    }));
    for (const vid of Object.keys(PREISVERSIONEN)) {
      const treffer = html.match(new RegExp(`value="${vid}"`, "g")) || [];
      expect(treffer, `Preisversion ${vid} genau einmal`).toHaveLength(1);
    }
  });

  it("IntelligenceKontingentVorschau unterstützt preisversion=2026-12-21 ohne 'null Credits'", () => {
    const html = renderToStaticMarkup(h(IntelligenceKontingentVorschau, {
      mandant: null,
      monat: "2027-02",
      preisversion: AKTUELLE_PREISVERSION,
    }));
    expect(html).toContain(AKTUELLE_PREISVERSION);
    expect(html).toContain("Intelligence Assist");
    expect(html).toContain("ab 399,00");
    expect(html).toContain("individuelles Kontingent");
    expect(html).not.toContain("null Credits");
  });
});
