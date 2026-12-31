/* ==========================================================================
   FB6-09 — Eigene Datenräume im gemeinsamen Betreiber-Selektor
   Prüft:
     - Reine Selektoren (`eigeneDatenraeumeAusProtokoll`, `betreiberMandantenAuswahl`):
       Deduplizierung, Bestand-Vorrang, Raum-Schlüssel, keine erfundenen Tarif-/Statuswerte.
     - UI-Verdrahtung:
       - `BetreiberMandanten`: dedupliziert doppelte `raum`-Einträge; MRR bleibt isoliert (0 €).
       - `BetreiberRechnungen`: `ZahlungsstatusKarte` erhält eigene Datenräume; KPI „Abzurechnende Mandanten“ bleibt isoliert.
       - `BetreiberRabatte`: eigene Datenräume in Filter und Anlage-Auswahl neben `db.mandanten`.
       - `Einrichtungszugriff`: Betreiber sieht eigene Datenräume mit zusammengesetztem Wert `raum::id`;
         `db.mandanten` behält `m.id`; Kundenmodus leakt nichts.
     - Server-Verhalten & Isolation:
       - `LOESCHWIRKUNG_FREIGEGEBEN === false` unverändert.
       - Ungebundener Betreiber kann Rabatt, Testrechnung und Einrichtungsanfrage für eigenen Datenraum anlegen.
       - Im QA-Modus (`CENTRIC_QA_MODUS=1`, gebundener Raum) werden fremde Datenräume/Mandanten mit 403 abgewiesen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { eigeneDatenraeumeAusProtokoll, betreiberMandantenAuswahl } from "../src/lib/eigene-datenraeume.js";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { BetreiberRabatte } from "../src/ansichten/betreiberrabatte.jsx";
import { Einrichtungszugriff } from "../src/ansichten/einrichtungszugriff.jsx";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");

const BESTAND_MANDANT = {
  id: "m-bestand",
  name: "Bestand GmbH",
  branche: "sicherheit",
  status: "aktiv",
  tarif: "pro",
  seit: "2026-01-10",
  kontakt: "kontakt@beispiel.invalid",
  personen: [],
  standorte: [],
  einheiten: [],
  dienstarten: [],
  pakete: [],
};

const EIGEN_VERMERK = {
  id: "m-eigen",
  name: "Nordwacht Eigenraum",
  branche: "sicherheit",
  raum: "r-eigen-fb609",
  angelegt: "2026-12-18T10:00:00.000Z",
  zugaenge: 3,
};

const DB_GEMISCHT = {
  mandanten: [BESTAND_MANDANT],
  tarife: [],
  rechnungen: [],
  betreiber: { firma: "Test", ustId: "", iban: "", steuersatz: 19, zahlungsziel: 14, anschrift: "" },
  protokoll: [
    { id: "l-neu", zeit: "18.12.2026", text: "Neu", datenraum: EIGEN_VERMERK },
    { id: "l-dup", zeit: "17.12.2026", text: "Alt", datenraum: { ...EIGEN_VERMERK, name: "Älterer Name" } },
    { id: "l-sonst", zeit: "16.12.2026", text: "Sonstiges" },
  ],
};

describe("FB6-09 Selektoren", () => {
  it("dedupliziert nach raum (neuester Eintrag gewinnt) und verwirft ungültige Einträge", () => {
    expect(eigeneDatenraeumeAusProtokoll(null)).toEqual([]);
    expect(eigeneDatenraeumeAusProtokoll([{ datenraum: null }, { datenraum: { raum: "  " } }])).toEqual([]);
    const res = eigeneDatenraeumeAusProtokoll([
      { datenraum: { id: "m2", name: "Aktuell", raum: " r-1 " } },
      { datenraum: { id: "m2", name: "Veraltet", raum: "r-1" } },
      { datenraum: { id: "m3", name: "Zweiter", raum: "r-2" } },
    ]);
    expect(res.map((r) => [r.raum, r.name])).toEqual([
      ["r-1", "Aktuell"],
      ["r-2", "Zweiter"],
    ]);
  });

  it("führt db.mandanten und eigene Datenräume zusammen ohne erfundene Tarif-/Statuswerte", () => {
    const flach = betreiberMandantenAuswahl(DB_GEMISCHT);
    expect(flach).toHaveLength(2);
    expect(flach[0]).toMatchObject({ id: "m-bestand", name: "Bestand GmbH", eigenerDatenraum: false });
    expect(flach[1]).toEqual({
      id: "m-eigen",
      name: "Nordwacht Eigenraum",
      raum: "r-eigen-fb609",
      eigenerDatenraum: true,
    });
    expect("tarif" in flach[1]).toBe(false);
    expect("status" in flach[1]).toBe(false);

    /* Gleiche mandantId in anderem Raum: flach dedupliziert (Bestand gewinnt), mitRaumSchluessel hält beide. */
    const kollision = {
      mandanten: [{ id: "m1", name: "Bestand", raum: "r-bestand" }],
      protokoll: [{ datenraum: { id: "m1", name: "Fremd", raum: "r-fremd" } }],
    };
    expect(betreiberMandantenAuswahl(kollision)).toHaveLength(1);
    const mitRaum = betreiberMandantenAuswahl(kollision, { mitRaumSchluessel: true });
    expect(mitRaum).toHaveLength(2);
    expect(mitRaum[1]).toMatchObject({ id: "m1", raum: "r-fremd", eigenerDatenraum: true });
  });
});

describe("FB6-09 Betreiber-Ansichten & bewusste Isolation", () => {
  it("BetreiberMandanten dedupliziert doppelte Raumvermerke und hält Kennzahlen isoliert", () => {
    const html = renderToStaticMarkup(h(BetreiberMandanten, {
      db: { ...DB_GEMISCHT, mandanten: [] },
      akt: {},
      oeffne: () => {},
    }));
    expect((html.match(/data-raum-zugaenge="r-eigen-fb609"/g) || [])).toHaveLength(1);
    expect(html).toContain("Nordwacht Eigenraum");
    expect(html).not.toContain("Älterer Name");
    expect(html).toMatch(/0[\s\u00a0]€/);
    /* W19-01: ohne Tarif/Status/Pilot im Vermerk keine geschätzten Werte, sondern ehrlicher Datenraum-Hinweis. */
    expect(html).toContain("Status im Datenraum");
    expect(html).toContain("Tarif im Datenraum");
    expect(html).toContain("Tarif und Status sind im Protokollvermerk nicht hinterlegt");
    expect(html).toContain("r-eigen-fb609");
    expect(html).not.toContain(">Pilot<");
  });

  it("W19-01: EigeneDatenraeume zeigt vermerkte Tarif-/Pilot-/Status-Werte ohne Isolation aufzubrechen", () => {
    const html = renderToStaticMarkup(h(BetreiberMandanten, {
      db: {
        ...DB_GEMISCHT,
        mandanten: [],
        protokoll: [
          {
            id: "l-voll",
            zeit: "30.12.2026",
            text: "Neu",
            datenraum: {
              ...EIGEN_VERMERK,
              raum: "r-eigen-voll",
              status: "test",
              tarif: "basis",
              pilot: true,
              preisversion: "unbekannt-pv",
            },
          },
        ],
      },
      akt: {},
      oeffne: () => {},
    }));
    expect(html).toContain("Tarif basis");
    expect(html).toContain("Pilot");
    expect(html).toContain("Testphase");
    expect(html).toContain("Aus Protokollvermerk; verbindliche Tarif-, Pilot- und Statusänderungen nur im Datenraum");
    expect(html).toContain("r-eigen-voll");
    expect(html).not.toContain("Tarif im Datenraum");
    expect(html).toMatch(/0[\s\u00a0]€/);
  });

  it("BetreiberRechnungen reicht eigene Datenräume an ZahlungsstatusKarte durch, KPI bleibt auf db.mandanten", () => {
    const html = renderToStaticMarkup(h(BetreiberRechnungen, { db: DB_GEMISCHT, akt: {} }));
    expect(html).toMatch(/value="m-bestand"(?: selected="")?>Bestand GmbH<\/option>/);
    expect(html).toContain('value="m-eigen">Nordwacht Eigenraum (eigener Datenraum)</option>');
    expect(html).toMatch(/Abzurechnende Mandanten[\s\S]{0,320}>1<\/span>/);
  });

  it("BetreiberRabatte zeigt eigene Datenräume in Filter- und Anlage-Auswahl", () => {
    const html = renderToStaticMarkup(h(BetreiberRabatte, { db: DB_GEMISCHT }));
    expect((html.match(/value="m-eigen">Nordwacht Eigenraum \(eigener Datenraum\)<\/option>/g) || [])).toHaveLength(2);
    expect((html.match(/value="m-bestand"(?: selected="")?>Bestand GmbH<\/option>/g) || [])).toHaveLength(2);
  });

  it("Einrichtungszugriff bietet eigene Datenräume mit raum::id im Betreibermodus und leakt nichts im Kundenmodus", () => {
    const bt = renderToStaticMarkup(h(Einrichtungszugriff, { modus: "betreiber", db: DB_GEMISCHT }));
    expect(bt).toContain('value="m-bestand">Bestand GmbH (m-bestand)</option>');
    expect(bt).toContain('value="r-eigen-fb609::m-eigen">Nordwacht Eigenraum (m-eigen) · eigener Datenraum r-eigen-fb609</option>');

    const kd = renderToStaticMarkup(h(Einrichtungszugriff, {
      modus: "kunde",
      sitz: { mandant: { name: "Kundenbetrieb" } },
      db: DB_GEMISCHT,
    }));
    expect(kd).not.toContain("r-eigen-fb609");
    expect(kd).not.toContain("Nordwacht Eigenraum");
  });

  it("Pakete, MandantNeuAnlegen und LOESCHWIRKUNG_FREIGEGEBEN behalten ihre Sicherheitsgrenzen", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(lies("src/ansichten/pakete.jsx")).not.toContain("eigeneDatenraeume");
    expect(lies("src/ansichten/mandantneuanlegen.jsx")).toContain("akt.mandantVermerken");
  });
});

describe("FB6-09 Server-Durchgriff & QA-Raum-Isolation", () => {
  const WIRT = "127.0.0.1:3000";
  const JETZT = "2026-12-20T12:00:00.000Z";
  const altEnv = {};
  let wurzel, store, rabatteBehandeln, zahlungsstatusBehandeln, ezHandler, btFrei, btFreiCode, btQa, btQaCode;

  const rufen = (pfad, { method = "GET", token, body } = {}) => {
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": "10.69.9.1",
      authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    };
    return new Request(`http://${WIRT}${pfad}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  };

  beforeAll(async () => {
    for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_QA_MODUS"]) altEnv[k] = process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb609-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-fb609-nur-test-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    ({ rabatteBehandeln } = await import("../server/funktionen/rabatte.mjs"));
    ({ zahlungsstatusBehandeln } = await import("../server/funktionen/zahlungsstatus.mjs"));
    ezHandler = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;

    store = () => getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(store(), "r-eigen-fb609", {
      version: 5,
      stand: 1,
      mandanten: [{ id: "m-eigen", name: "Nordwacht Eigenraum", branche: "sicherheit", tarif: "basis", personen: [], standorte: [], einheiten: [], dienstarten: [], pakete: [] }],
      tarife: [],
      session: null,
    }, { durch: "Test" });
    await B.bestandSchreiben(store(), "qa-raum-fb609", {
      version: 5,
      stand: 1,
      mandanten: [{ id: "m-qa", name: "QA Betrieb", branche: "sicherheit", tarif: "basis", personen: [], standorte: [], einheiten: [], dienstarten: [], pakete: [] }],
      tarife: [],
      session: null,
    }, { durch: "Test" });

    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    const btSchluessel = "pruef-fb609-bt-frei";
    await K.kontoSchreiben(store(), btSchluessel, {
      bestand: "r-betreiber-fb609", name: "BT", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store(), btFid, { name: "BT" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    const vorMs = Date.now() - 60_000; // zeit-ok: aktueller TOTP-Zeitschritt (betreiberFaktorFrisch prüft gegen echte Wanduhr)
    await ZF.zweifaktorBestaetigen(store(), btFid, ZF.hotp(btGeheim, ZF.schrittZu(vorMs)), vorMs);
    let btSchritt = ZF.schrittZu(vorMs);
    btFreiCode = () => {
      const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: verhindert 401-Randfehler bei 30s-Taktwechsel
      btSchritt = Math.max(btSchritt + 1, minSchritt);
      return ZF.hotp(btGeheim, btSchritt);
    };
    btFrei = (await sitzungAnlegen({ bestand: "r-betreiber-fb609", name: "BT", rolle: "betreiber", person: null, betrieb: 0, konto: btSchluessel, zweifaktor: true }, 600000)).token;
    const btQaSchluessel = "pruef-fb609-bt-qa";
    await K.kontoSchreiben(store(), btQaSchluessel, {
      bestand: "qa-raum-fb609", name: "BT-QA", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btQaFid = BZ.betreiberZweifaktorId(btQaSchluessel);
    const btQaEin = await ZF.zweifaktorBeginnen(store(), btQaFid, { name: "BT-QA" });
    const btQaGeheim = ZF.base32Dekodieren(btQaEin.geheimnis);
    await ZF.zweifaktorBestaetigen(store(), btQaFid, ZF.hotp(btQaGeheim, ZF.schrittZu(vorMs)), vorMs);
    let btQaSchritt = ZF.schrittZu(vorMs);
    btQaCode = () => {
      const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: verhindert 401-Randfehler bei 30s-Taktwechsel
      btQaSchritt = Math.max(btQaSchritt + 1, minSchritt);
      return ZF.hotp(btQaGeheim, btQaSchritt);
    };
    btQa = (await sitzungAnlegen({ bestand: "qa-raum-fb609", name: "BT-QA", rolle: "betreiber", person: null, betrieb: 0, konto: btQaSchluessel, zweifaktor: true }, 600000)).token;
  }, 60000);

  afterAll(async () => {
    for (const [k, v] of Object.entries(altEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("ungebundener Betreiber erreicht eigenen Datenraum über Rabatte, Zahlungsstatus und Einrichtungszugriff", async () => {
    delete process.env.CENTRIC_QA_MODUS;

    const rRab = await rabatteBehandeln(rufen("/api/rabatte", {
      method: "POST",
      token: btFrei,
      body: {
        mandantId: "m-eigen",
        mandantName: "Nordwacht Eigenraum",
        art: "prozentnachlass",
        prozent: 10,
        anwendungsbereich: "grundtarif",
        begruendung: "Startnachlass FB6-09",
        zweifaktor: btFreiCode(),
      },
    }), { store: store(), jetztIso: JETZT });
    expect(rRab.status).toBe(201);

    const rZahl = await zahlungsstatusBehandeln(rufen("/api/zahlungsstatus", {
      method: "POST",
      token: btFrei,
      body: {
        aktion: "anlegen",
        mandantId: "m-eigen",
        mandantName: "Nordwacht Eigenraum",
        istTestrechnung: true,
        anbieter: "testausgang",
        positionen: [{ text: "Grundtarif Basis", art: "grundtarif", betragEuro: 69 }],
        rabattBetragEuro: 0,
        steuersatz: 19,
        zweifaktor: btFreiCode(),
      },
    }), { store: store(), jetztIso: JETZT });
    expect(rZahl.status).toBe(201);

    const rEz = await ezHandler(rufen("/api/einrichtungszugriff/anfragen", {
      method: "POST",
      token: btFrei,
      body: {
        raum: "r-eigen-fb609",
        mandantId: "m-eigen",
        grund: "Ersteinrichtung FB6-09",
        umfang: "Personal, Schichtplan",
        zweifaktor: btFreiCode(),
      },
    }));
    expect(rEz.status).toBe(201);
  });

  it("QA-gebundener Betreiber wird bei fremdem Datenraum/Mandanten fail-closed mit 403 blockiert", async () => {
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const rRab = await rabatteBehandeln(rufen("/api/rabatte", {
        method: "POST",
        token: btQa,
        body: {
          mandantId: "m-eigen",
          mandantName: "Nordwacht Eigenraum",
          art: "prozentnachlass",
          prozent: 10,
          anwendungsbereich: "grundtarif",
          begruendung: "Unzulässig",
          zweifaktor: btQaCode(),
        },
      }), { store: store(), jetztIso: JETZT });
      expect(rRab.status).toBe(403);

      const rZahl = await zahlungsstatusBehandeln(rufen("/api/zahlungsstatus", {
        method: "POST",
        token: btQa,
        body: {
          aktion: "anlegen",
          mandantId: "m-eigen",
          mandantName: "Nordwacht Eigenraum",
          istTestrechnung: true,
          anbieter: "testausgang",
          positionen: [{ text: "Grundtarif Basis", art: "grundtarif", betragEuro: 69 }],
          rabattBetragEuro: 0,
          steuersatz: 19,
          zweifaktor: btQaCode(),
        },
      }), { store: store(), jetztIso: JETZT });
      expect(rZahl.status).toBe(403);

      const rEz = await ezHandler(rufen("/api/einrichtungszugriff/anfragen", {
        method: "POST",
        token: btQa,
        body: {
          raum: "r-eigen-fb609",
          mandantId: "m-eigen",
          grund: "Unzulässiger Fremdzugriff",
          umfang: "Personal",
          zweifaktor: btQaCode(),
        },
      }));
      expect(rEz.status).toBe(403);
    } finally {
      delete process.env.CENTRIC_QA_MODUS;
    }
  });
});
