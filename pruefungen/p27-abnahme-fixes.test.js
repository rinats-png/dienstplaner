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
  PREISVERSION_2027,
  preisRechnen,
  tarifWechselVorschau,
} from "../server/lib/preise.mjs";
import { buchungRechnen, buchungsAngebot } from "../server/lib/selbstbuchung.mjs";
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
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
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
      text: `Branchenpaket Klinik (${eur(149)} − ${eur(99)} Inklusanrechnung)`,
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
      preisversion: PREISVERSION_2027,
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

describe("L-P1-04: Wachstumsschutz-Persistenz (idempotent, fail-closed & race-safe)", () => {
  let datenDir;
  let preisverwaltungBehandeln;
  let sitzungAnlegen;
  let betreiberToken;
  let leitungToken;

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
    leitungToken = (await sitzungAnlegen({
      rolle: "leitung",
      bestand: "haupt",
      name: "L",
      person: "p-0",
      betrieb: 0,
      mandantId: "m-ws",
    }, 3600_000)).token;
  });

  afterAll(() => {
    vi.useRealTimers();
    if (datenDir) rmSync(datenDir, { recursive: true, force: true });
  });

  it("persistiert Überschreitungstage idempotent, speist TarifwechselKarte via bewertung.zustand & sperrt korrupte Daten fail-closed", async () => {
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
      rolle: i === 0 ? "leitung" : "mitarbeiter",
      status: "aktiv",
      eintritt: "2027-01-01",
    }));
    await B.bestandSchreiben(real, "haupt", {
      version: VERSION,
      mandanten: [{ id: "m-ws", name: "WS GmbH", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, personen }],
    }, { durch: "P27-Abnahme-Test" });
    const req = (tok = betreiberToken) => new Request("http://127.0.0.1/api/preisverwaltung/wachstumsschutz", {
      method: "GET",
      headers: { host: "127.0.0.1", origin: "http://127.0.0.1", authorization: `Bearer ${tok}` },
    });

    const r1 = await preisverwaltungBehandeln(req(), { store: st, jetzt: "2027-02-10T10:00:00.000Z" });
    expect(r1.status).toBe(200);
    const d1 = await r1.json();
    expect(d1.eintraege[0].bewertung.verbrauchtTage).toBe(1);
    expect(writes).toBe(1);

    const r2 = await preisverwaltungBehandeln(req(), { store: st, jetzt: "2027-02-10T11:00:00.000Z" });
    expect(r2.status).toBe(200);
    expect(writes).toBe(1);

    /* Prop-Shape: einstellungen.jsx reicht bewertung.zustand durch (inkl. persistierter Tage). */
    const einstSrc = readFileSync(path.join(WURZEL, "src/ansichten/einstellungen.jsx"), "utf8");
    expect(einstSrc).toContain("wsStand.bewertung.zustand");
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-ws", tarif: "basis", preisversion: AKTUELLE_PREISVERSION },
      kennzahlen: { aktiveMitarbeiter: 50, standorte: 1, planer: 1 },
      stichtag: "2027-02-11",
      wachstumsschutz: d1.eintraege[0].bewertung.zustand,
    }));
    expect(html).toContain("68 Resttage");
    expect(html).toContain("Verbraucht: <strong>1</strong> von <strong>69</strong> Tagen");

    /* Race-Schutz: Override entsteht zwischen Erstlesen und Sperre -> wird im Lock respektiert, nicht überschrieben. */
    const wsKey = "preisverwaltung:wachstumsschutz:haupt:m-ws";
    let readCount = 0;
    const raceStore = {
      ...st,
      async get(k, o) {
        if (k === wsKey) {
          readCount++;
          if (readCount === 1) {
            return { tarif: "basis", ueberschreitungsTage: ["2027-02-09"], ausgeloesteHinweise: [] };
          }
          if (readCount === 2) {
            const mitOv = {
              tarif: "basis",
              ueberschreitungsTage: ["2027-02-09"],
              ausgeloesteHinweise: [],
              override: { ausnahmeAktiv: true },
              begruendung: "Sonderkulanz",
              historie: [{ zeit: "2027-02-10T10:30:00.000Z", override: { ausnahmeAktiv: true } }],
            };
            await real.setJSON(wsKey, mitOv);
            return mitOv;
          }
        }
        return real.get(k, o);
      },
      async setJSON(k, v) { writes++; return real.setJSON(k, v); },
    };
    writes = 0;
    const rRace = await preisverwaltungBehandeln(req(), { store: raceStore, jetzt: "2027-02-10T12:00:00.000Z" });
    expect(rRace.status).toBe(200);
    const dRace = await rRace.json();
    expect(dRace.eintraege[0].bewertung.status).toBe("kulanz_override");
    expect(dRace.eintraege[0].override).toEqual({ ausnahmeAktiv: true });
    expect(writes).toBe(0);
    expect((await real.get(wsKey, { type: "json" })).override).toEqual({ ausnahmeAktiv: true });

    /* Korruptes ueberschreitungsTage: fail-closed ohne Überschreiben (Betreiber -> nichtPruefbar, Kunde -> 500). */
    await real.setJSON(wsKey, { ueberschreitungsTage: "kaputt", ausgeloesteHinweise: [] });
    writes = 0;
    const rBetrKorrupt = await preisverwaltungBehandeln(req(betreiberToken), { store: st, jetzt: "2027-02-10T12:00:00.000Z" });
    expect(rBetrKorrupt.status).toBe(200);
    const dBetrKorrupt = await rBetrKorrupt.json();
    expect(dBetrKorrupt.eintraege).toEqual([]);
    expect(dBetrKorrupt.nichtPruefbar.some((x) => x.mandantId === "m-ws")).toBe(true);
    expect(writes).toBe(0);

    const rKundeKorrupt = await preisverwaltungBehandeln(req(leitungToken), { store: st, jetzt: "2027-02-10T12:00:00.000Z" });
    expect(rKundeKorrupt.status).toBe(500);
    expect((await rKundeKorrupt.json()).code).toBe("HISTORIE_BESCHAEDIGT");
    expect(writes).toBe(0);
    expect((await real.get(wsKey, { type: "json" })).ueberschreitungsTage).toBe("kaputt");
  });
});

describe("L-P1-05 & L-P2-04: Angebotsstatus archiviert & Vertragsübernahme-Härtung (echter HTTP-Handler)", () => {
  let datenDir;
  let grosskundenHandler;
  let betreiberToken;

  beforeAll(async () => {
    datenDir = mkdtempSync(path.join(tmpdir(), "p27-abn-gk-"));
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "test-pfeffer-p27-gk-01234567890123";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { VERSION } = await import("../src/migration.js");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    ({ grosskundenBehandeln: grosskundenHandler } = await import("../server/funktionen/grosskunden.mjs"));
    const st = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(st, "haupt", {
      version: VERSION,
      mandanten: [{ id: "m-gk", name: "GK Test GmbH", tarif: "corporate", preisversion: AKTUELLE_PREISVERSION, personen: [] }],
    }, { durch: "P27-Abnahme-GK" });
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
    if (datenDir) rmSync(datenDir, { recursive: true, force: true });
  });

  it("ANGEBOT_STATUS & ANGEBOT_UEBERGAENGE enthalten archiviert", () => {
    expect(ANGEBOT_STATUS).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.entwurf).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.gesendet).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.angenommen).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.abgelehnt).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.abgelaufen).toContain("archiviert");
    expect(ANGEBOT_UEBERGAENGE.archiviert).toEqual([]);
  });

  it("lehnt Priority-Support mit 422 PRIORITY_SUPPORT_GESPERRT ab, mappt individuelleEinheiten → kiKontingent & lehnt ungültige *Override mit 422 ab", async () => {
    const reqJson = (pfad, { methode = "GET", rumpf = undefined } = {}) => new Request(`http://127.0.0.1${pfad}`, {
      method: methode,
      headers: {
        host: "127.0.0.1",
        origin: "http://127.0.0.1",
        authorization: `Bearer ${betreiberToken}`,
        ...(rumpf !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
    });
    const faktorOk = async () => ({ aktiv: true });

    /* Ungültiges Override-Feld wird mit 422 abgelehnt (nicht still verworfen). */
    const badOv = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      rumpf: {
        mandantId: "m-gk",
        mandantName: "GK Test GmbH",
        titel: "Bad Override",
        gueltigBis: "2027-06-30",
        konfiguration: {
          preisversion: AKTUELLE_PREISVERSION,
          tarif: "corporate",
          planer: 2,
          standortPersonen: [50],
          maxMitarbeiterOverride: -5,
        },
      },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(badOv.status).toBe(422);

    /* Priority-Support wird bei Übernahme hart mit HTTP 422 abgelehnt. */
    const prioCreate = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      rumpf: {
        mandantId: "m-gk",
        mandantName: "GK Test GmbH",
        titel: "Priority Gate",
        gueltigBis: "2027-06-30",
        konfiguration: {
          preisversion: AKTUELLE_PREISVERSION,
          tarif: "corporate",
          planer: 2,
          standortPersonen: [50],
          support: "priority",
        },
      },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(prioCreate.status).toBe(201);
    const prioId = (await prioCreate.json()).angebot.id;
    await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", rumpf: { id: prioId, aktion: "status", status: "gesendet" },
    }), { betreiberFaktorFrischFn: faktorOk });
    await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", rumpf: { id: prioId, aktion: "status", status: "angenommen" },
    }), { betreiberFaktorFrischFn: faktorOk });
    const prioUeb = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", rumpf: { id: prioId, zweifaktor: "123456" },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(prioUeb.status).toBe(422);
    expect((await prioUeb.json()).code).toBe("PRIORITY_SUPPORT_GESPERRT");

    /* individuelleEinheiten -> kiKontingent ohne Verkürzung der Corporate-Tarifgrenzen. */
    const kiCreate = await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "POST",
      rumpf: {
        mandantId: "m-gk",
        mandantName: "GK Test GmbH",
        titel: "KI-Kontingent",
        gueltigBis: "2027-06-30",
        konfiguration: {
          preisversion: PREISVERSION_2027,
          tarif: "corporate",
          aktiveMitarbeiter: 180,
          planer: 3,
          betriebsleiter: 1,
          standortPersonen: [90, 90],
          intelligence: "intel_enterprise",
          individuelleEinheiten: 7500,
        },
      },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(kiCreate.status).toBe(201);
    const kiId = (await kiCreate.json()).angebot.id;
    await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", rumpf: { id: kiId, aktion: "status", status: "gesendet" },
    }), { betreiberFaktorFrischFn: faktorOk });
    await grosskundenHandler(reqJson("/api/grosskunden/angebote", {
      methode: "PUT", rumpf: { id: kiId, aktion: "status", status: "angenommen" },
    }), { betreiberFaktorFrischFn: faktorOk });
    const kiUeb = await grosskundenHandler(reqJson("/api/grosskunden/angebote/uebernehmen", {
      methode: "POST", rumpf: { id: kiId, zweifaktor: "654321" },
    }), { betreiberFaktorFrischFn: faktorOk });
    expect(kiUeb.status).toBe(200);
    const kiBody = await kiUeb.json();
    expect(kiBody.vertrag.aktuell.kiKontingent).toBe(7500);
    expect(kiBody.vertrag.aktuell.maxMitarbeiter).toBeUndefined();
    expect(kiBody.vertrag.aktuell.planerInklusive).toBeUndefined();
    expect(kiBody.vertrag.aktuell.betriebsleiterInklusive).toBeUndefined();
    expect(kiBody.vertrag.aktuell.standorteInklusive).toBeUndefined();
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

  it("L-P2-05: Alias-Auflösung pflegeeinrichtungen→pflege & krankenhaus→klinik, ambulante_pflege ist BE-12 Z3, gastronomie bleibt Z1", () => {
    expect(paketBekannt("pflegeeinrichtungen")).toBe(true);
    expect(paketBekannt("krankenhaus")).toBe(true);
    expect(paketZustand("pflegeeinrichtungen")).toBe(5);
    expect(paketBuchbar("krankenhaus")).toBe(true);
    expect(paketZustand("ambulante_pflege")).toBe(5);
    expect(paketBuchbar("ambulante_pflege")).toBe(true);
    expect(paketZustand("gastronomie")).toBe(1);
    expect(paketBuchbar("gastronomie")).toBe(false);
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
    expect(pdfText("1\u202f299,00\u202f€")).not.toContain("?"); // kollision-ok: prueft WinAnsi-Fallback-Fragezeichen statt Zufalls-ID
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
      preisversion: PREISVERSION_2027,
    }));
    expect(html).toContain(PREISVERSION_2027);
    expect(html).toContain("Intelligence Assist");
    expect(html).toContain("ab 399,00");
    expect(html).toContain("individuelles Kontingent");
    expect(html).not.toContain("null Credits");
  });

  it("L-P2-05 Zusatz: buchungsAngebot schliesst Aliase aus und buchungRechnen kanonisiert auf klinik/pflege", () => {
    const m = {
      id: "m-alias",
      name: "Alias Testbetrieb",
      tarif: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: [],
      personen: [{ id: "p1", name: "A", rolle: "leitung", aktiv: true, stunden: 40 }],
      standorte: [{ id: "s1", name: "S1" }],
      einheiten: [],
    };
    const k = { heute: "2027-01-15", von: "Lena Leitung", tarifwechsel: true, zugaenge: { anzahl: 1 } };
    const ang = buchungsAngebot(m, k);
    const buchbare = ang.optionen
      .filter((o) => o.bereich === "paket" && o.aktion === "buchen")
      .map((o) => o.zu);
    expect(buchbare).not.toContain("krankenhaus");
    expect(buchbare).not.toContain("pflegeeinrichtungen");
    expect(buchbare).toContain("klinik");
    expect(buchbare).toContain("pflege");

    const erg = buchungRechnen(m, { bereich: "paket", zu: "krankenhaus", aktion: "buchen" }, k);
    expect(erg.ok).toBe(true);
    expect(erg.zu).toBe("klinik");
    expect(erg.felder.pakete).toContain("klinik");
    expect(erg.felder.pakete).not.toContain("krankenhaus");
  });
});
