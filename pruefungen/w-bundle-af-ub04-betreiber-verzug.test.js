/* ==========================================================================
   W-BUNDLE-AF — UB-04.1 (Option C) & UB-04.2 (Nr. 63 / B-16)
   - UB-04.1: Vollständig konfigurierbare Betreiber-, Unternehmens-, Steuer-,
     Bank- und Vertragsstammdaten (Rechtsform offen bis Gründung).
   - UB-04.2: 14 Tage Zahlungsziel + 14 Tage Kulanz (Tag 0/3/7/14),
     produktive Schreibsperre ab Tag 14 bei vollem Lese- und Exportzugriff.
   ========================================================================== */
// zeit-ok: alle Prüfdaten verwenden feste ISO-Stichtage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  BETREIBER_STAMMDATEN_LEER,
  betreiberstammdatenPruefen,
  betreiberstammdatenNormalisieren,
  betreiberstammdatenFuerKunde,
} from "../server/lib/betreiberstammdaten.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { testrechnungHtmlErzeugen, testrechnungSummenBerechnen } from "../server/lib/testrechnung-html.mjs";
import { BETREIBER_LEER, baueRechnung, rechnungHTML } from "../src/lib/fachlogik.js";
import { zahlungsstatusBehandeln } from "../server/funktionen/zahlungsstatus.mjs";
import datenHandler from "../server/funktionen/daten.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const WIRT = "127.0.0.1:3000";

function req(pfad, { method = "GET", token = null, body = undefined, headersExtra = {} } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.64.0.1",
    ...headersExtra,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("UB-04.1 (Option C) — Konfigurierbare Betreiberstammdaten", () => {
  it("erlaubt offene Unternehmensform, Kleinunternehmer (§ 19 UStG) und weist fremde/__proto__-Schlüssel ab", () => {
    expect(BETREIBER_STAMMDATEN_LEER.gruendungsstatus).toBe("offen");
    expect(BETREIBER_STAMMDATEN_LEER.rechtsform).toBe("");
    expect(BETREIBER_STAMMDATEN_LEER.zahlungsziel).toBe(14);
    expect(BETREIBER_STAMMDATEN_LEER.kulanzTage).toBe(14);
    expect(BETREIBER_LEER.gruendungsstatus).toBe("offen");
    expect(BETREIBER_LEER.kulanzTage).toBe(14);

    const ok = betreiberstammdatenPruefen({
      firma: "CENTRIC Synth",
      rechtsform: "",
      gruendungsstatus: "offen",
      kleinunternehmer: true,
      steuersatz: 19,
      steuernummer: "12/345/67890",
      bankname: "Musterbank",
      bic: "COBADEFFXXX",
      glaeubigerId: "DE98ZZZ09999999999",
      zahlungsziel: 14,
      kulanzTage: 14,
      waehrung: "EUR",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.daten.gruendungsstatus).toBe("offen");
      expect(betreiberstammdatenFuerKunde(ok.daten).steuersatz).toBe(0);
    }

    const fremd = betreiberstammdatenPruefen({ unbekannt: "x" });
    expect(fremd.ok).toBe(false);
    const proto = betreiberstammdatenPruefen(JSON.parse('{"firma":"x","__proto__":{"polluted":true}}'));
    expect(proto.ok).toBe(false);
    expect(betreiberstammdatenPruefen({ gruendungsstatus: "falsch" }).ok).toBe(false);
    expect(betreiberstammdatenPruefen({ waehrung: "eu" }).ok).toBe(false);
    expect(betreiberstammdatenNormalisieren(null).kulanzTage).toBe(14);
  });

  it("rechnungsausgang.mjs akzeptiert erweiterte Betreiberstammdaten und sperrt weiter __proto__/unbekannte Felder", () => {
    const basisRg = {
      nummer: "R-UB04-1",
      monat: "2026-11",
      mandantId: "m1",
      mandant: "Synth GmbH",
      datum: "2026-11-01",
      faellig: "2026-11-15",
      betreiber: {
        ...BETREIBER_STAMMDATEN_LEER,
        firma: "Synth Betreiber",
        rechtsform: "UG (haftungsbeschränkt)",
        gruendungsstatus: "in_vorbereitung",
        steuernummer: "123/456",
        kleinunternehmer: false,
      },
      positionen: [{ text: "Basis", menge: "1", einzel: "89,00 €", betrag: "89,00 €" }],
      netto: 89,
      rabattBetrag: 0,
      steuersatz: 19,
      steuer: 16.91,
      brutto: 105.91,
    };
    const gut = rechnungenPruefen([basisRg], [], {
      heute: "2026-11-25",
      jetzt: "2026-11-25T10:00:00.000Z",
      mandanten: [{ id: "m1" }],
    });
    expect(gut.fehler).toBeUndefined();
    expect(gut.rechnungen[0].faellig).toBe("2026-12-09");

    const boese = {
      ...basisRg,
      betreiber: JSON.parse('{"firma":"x","__proto__":{"bad":1}}'),
    };
    const boeseErg = rechnungenPruefen([boese], [], {
      heute: "2026-11-25",
      jetzt: "2026-11-25T10:00:00.000Z",
      mandanten: [{ id: "m1" }],
    });
    expect(boeseErg.fehler?.code).toBe(RECHNUNG_CODE.FORM);
  });

  it("baueRechnung, rechnungHTML und testrechnungHtmlErzeugen unterstützen § 19 UStG & optionale Stammdaten XSS-sicher", () => {
    const s = testrechnungSummenBerechnen({
      betreiber: { ...BETREIBER_STAMMDATEN_LEER, kleinunternehmer: true },
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
      steuersatz: 19,
    });
    expect(s.steuersatz).toBe(0);
    expect(s.steuerEuro).toBe(0);
    expect(s.bruttoEuro).toBe(100);

    const html = testrechnungHtmlErzeugen({
      rechnungsNummer: "RE-UB04",
      mandantName: "Kunde",
      status: "offen",
      istTestrechnung: false,
      anbieter: "rechnung",
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
      betreiber: {
        ...BETREIBER_STAMMDATEN_LEER,
        firma: "<script>alert(1)</script>CENTRIC",
        rechtsform: "GbR",
        kleinunternehmer: true,
        glaeubigerId: "DE98ZZZ09999999999",
      },
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;CENTRIC GbR");
    expect(html).toContain("§ 19 UStG");
    expect(html).toContain("DE98ZZZ09999999999");

    const rg = baueRechnung(
      {
        tarife: [{ id: "basis", name: "Basis", grund: 89, jePlaner: 29, inklPlaner: 2, jeStandort: 49, inklStandorte: 1, maxPersonen: 50 }],
        betreiber: { ...BETREIBER_LEER, firma: "TestBetreiber", rechtsform: "e.K.", kleinunternehmer: true, glaeubigerId: "DE98ZZZ09999999999" },
      },
      { id: "m1", name: "Muster", tarif: "basis", standorte: [{ id: "s1" }], personen: [] },
      "2026-11",
      "RE-2026-1",
    );
    expect(rg.steuersatz).toBe(0);
    expect(rg.steuer).toBe(0);
    expect(rechnungHTML(rg)).toContain("§ 19 UStG");
    expect(rechnungHTML(rg)).toContain("DE98ZZZ09999999999");
  });
});

describe("UB-04.1 & UB-04.2 — End-to-End Handler (Stammdaten + Tag-14-Lese-/Exportzugriff)", () => {
  let wurzel, store, betreiberToken, leitungToken, basisEtag, basisBestand;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-ub04-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-ub04-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    store = getStore({ name: "centric", consistency: "strong" });
    basisBestand = {
      version: 9,
      mandanten: [
        {
          id: "m-ub04",
          name: "UB04 Testbetrieb",
          einheiten: [{ id: "e1", name: "Standort 1" }],
          personen: [
            { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          ],
          dienstarten: [],
          plaene: {},
          abwesenheiten: [],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
      ],
    };
    const geschr = await B.bestandSchreiben(store, "ub04-raum", basisBestand, { durch: "UB04-Test" });
    basisEtag = geschr.stand;

    betreiberToken = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
    })).token;
    leitungToken = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-ub04",
    })).token;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("speichert konfigurierbare Betreiberstammdaten nur für Betreiber (Kunde 403) und liefert sie in GET zurück", async () => {
    const denied = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: leitungToken,
      body: { aktion: "betreiberdaten", daten: { firma: "Hack" } },
    }), { store, jetztIso: "2027-01-10T10:00:00.000Z" });
    expect(denied.status).toBe(403);

    const saved = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: {
        aktion: "betreiberdaten",
        daten: {
          firma: "CENTRIC Konfig",
          rechtsform: "",
          gruendungsstatus: "offen",
          zahlungsziel: 14,
          kulanzTage: 14,
          kleinunternehmer: false,
          steuersatz: 19,
        },
      },
    }), { store, jetztIso: "2027-01-10T10:00:00.000Z", betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(saved.status).toBe(200);
    const savedJson = await saved.json();
    expect(savedJson.betreiberdaten.gruendungsstatus).toBe("offen");

    const getRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: leitungToken }), {
      store,
      jetztIso: "2027-01-10T10:00:00.000Z",
    });
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.betreiberdaten.firma).toBe("CENTRIC Konfig");
    expect(getJson.betreiberdaten.kulanzTage).toBe(14);
  });

  it("setzt Tag 14 Lese-/Exportzugriff auf PUT /api/bestand durch, lässt GET/Vollausgabe/Betreiber offen und hebt nach Zahlung sofort auf", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2027-01-28T12:00:00.000Z")); // Tag 13 nach Fälligkeit 2027-01-15
    const faktorOk = async () => ({ aktiv: true });
    const bTok = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
    }, 7 * 24 * 3600 * 1000)).token;
    const lTok = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-ub04",
    }, 7 * 24 * 3600 * 1000)).token;

    // Reale Rechnung anlegen (Standard-Zahlungsziel 14 Tage ab 2027-01-01 -> Fälligkeit 2027-01-15)
    const rgRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: {
        aktion: "anlegen",
        mandantId: "m-ub04",
        mandantName: "UB04 Testbetrieb",
        rechnungsNummer: "RE-UB04-100",
        status: "offen",
        istTestrechnung: false,
        anbieter: "rechnung",
        datum: "2027-01-01",
        positionen: [{ text: "Business", art: "grundtarif", betragEuro: 249 }],
      },
    }), { store, jetztIso: "2027-01-01T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(rgRes.status).toBe(201);
    const { rechnung } = await rgRes.json();
    expect(rechnung.faelligAm).toBe("2027-01-15");

    // Tag 13 -> Kunde darf noch schreiben!
    const get13 = await datenHandler(req("/api/bestand", { token: lTok }));
    expect(get13.status).toBe(200);
    const g13Body = await get13.json();
    expect(g13Body.zahlungsverzug.aktuelleStufe).toBe(7);
    expect(g13Body.zahlungsverzug.leseUndExportNur).toBe(false);

    const put13 = await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok,
      body: { bestand: g13Body.bestand, etag: g13Body.etag || basisEtag },
    }));
    expect(put13.status).toBe(200);

    // Tag 14 -> verzug_pruefen aktualisiert Status & Mahnstufe (frische Sitzungen nach 24-h-Zeitsprung)
    vi.setSystemTime(Date.parse("2027-01-29T12:00:00.000Z"));
    const bTok14 = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
    }, 7 * 24 * 3600 * 1000)).token;
    const lTok14 = (await sitzungAnlegen({
      bestand: "ub04-raum", name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-ub04",
    }, 7 * 24 * 3600 * 1000)).token;
    const checkRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok14,
      body: { aktion: "verzug_pruefen" },
    }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(checkRes.status).toBe(200);
    const checkJson = await checkRes.json();
    expect(checkJson.gesperrteMandanten).toContain("m-ub04");

    // Tag 14 -> Kunden-PUT abgewiesen (403 ZAHLUNGSVERZUG_NUR_LESEN), GET & Vollausgabe (Export) & Betreiber weiter 200!
    const get14 = await datenHandler(req("/api/bestand", { token: lTok14 }));
    expect(get14.status).toBe(200);
    const g14Body = await get14.json();
    expect(g14Body.zahlungsverzug.leseUndExportNur).toBe(true);

    const put14 = await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok14,
      body: { bestand: g14Body.bestand, etag: g14Body.etag },
    }));
    expect(put14.status).toBe(403);
    const put14Json = await put14.json();
    expect(put14Json.code).toBe("ZAHLUNGSVERZUG_NUR_LESEN");
    expect(put14Json.leseUndExportNur).toBe(true);

    const va14 = await vollausgabeFreigabeEinrichten(store, { raum: "ub04-raum", mandantId: "m-ub04" });
    const export14 = await datenHandler(req(`/api/vollausgabe?${va14.qs}`, { token: lTok14 }));
    expect(export14.status).toBe(200);

    const z14 = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: lTok14 }), {
      store,
      jetztIso: "2027-01-29T12:00:00.000Z",
    });
    expect(z14.status).toBe(200);
    expect((await z14.json()).verzugStatus.leseUndExportNur).toBe(true);

    // Explizite Kulanzverlängerung hebt Tag-14-Einschränkung sofort auf
    const kulanzRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok14,
      body: { aktion: "kulanz", id: rechnung.id, kulanzVerlaengertBis: "2027-02-05" },
    }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(kulanzRes.status).toBe(200);

    const putKulanz = await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok14,
      body: { bestand: g14Body.bestand, etag: g14Body.etag },
    }));
    expect(putKulanz.status).toBe(200);

    // Kulanz aufheben -> wieder gesperrt; danach als bezahlt markieren -> sofort wieder frei!
    await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok14,
      body: { aktion: "kulanz", id: rechnung.id, kulanzVerlaengertBis: null },
    }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect((await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok14,
      body: { bestand: g14Body.bestand, etag: (await (await datenHandler(req("/api/bestand", { token: lTok14 }))).json()).etag },
    }))).status).toBe(403);

    const bezahltRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok14,
      body: { aktion: "status", id: rechnung.id, status: "bezahlt" },
    }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(bezahltRes.status).toBe(200);

    const gNach = await (await datenHandler(req("/api/bestand", { token: lTok14 }))).json();
    expect(gNach.zahlungsverzug).toBeUndefined();
    const putFrei = await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok14,
      body: { bestand: gNach.bestand, etag: gNach.etag },
    }));
    expect(putFrei.status).toBe(200);
  });
});

describe("W26-09 — B-04 Regelbesteuerung & Track-B-Härtung", () => {
  it("testrechnungHtmlErzeugen nutzt B-04-Regelbesteuerungstext statt Platzhalter und erhält § 19 UStG bei expliziter Konfiguration", () => {
    const standardHtml = testrechnungHtmlErzeugen({
      rechnungsNummer: "TR-B04-1",
      istTestrechnung: true,
      steuersatz: 19,
      positionen: [{ text: "Basis", menge: "1", betragEuro: 100 }],
    });
    expect(standardHtml).not.toContain("Platzhalter bis zur finalen steuerlichen Prüfung");
    expect(standardHtml).toContain("Regelbesteuerung");
    expect(standardHtml).toContain("19 %");

    const nullSatzHtml = testrechnungHtmlErzeugen({
      rechnungsNummer: "TR-B04-0",
      istTestrechnung: true,
      steuersatz: 0,
      positionen: [{ text: "Steuerfreie Leistung", menge: "1", betragEuro: 100 }],
    });
    expect(nullSatzHtml).not.toContain("Platzhalter bis zur finalen steuerlichen Prüfung");
    expect(nullSatzHtml).toContain("0 %");

    const kleinHtml = testrechnungHtmlErzeugen({
      rechnungsNummer: "TR-B04-K",
      istTestrechnung: true,
      betreiber: { kleinunternehmer: true },
      positionen: [{ text: "Basis", menge: "1", betragEuro: 100 }],
    });
    expect(kleinHtml).toContain("§ 19 UStG");
    expect(kleinHtml).not.toContain("Regelbesteuerung");
  });

  it("baueRechnung fällt bei null/undefined steuersatz auf 19 % zurück und wahrt kleinunternehmer: true", () => {
    const tarife = [{ id: "basis", name: "Basis", grund: 89, jePlaner: 29, inklPlaner: 2, jeStandort: 49, inklStandorte: 1, maxPersonen: 50 }];
    const mandant = { id: "m-b04", name: "Kunde", tarif: "basis", standorte: [{ id: "s1" }], personen: [] };
    const rNull = baueRechnung(
      { tarife, betreiber: { ...BETREIBER_LEER, firma: "Synth", steuersatz: null, zahlungsziel: 14, kleinunternehmer: false } },
      mandant,
      "2026-12",
      "RE-B04-1",
    );
    expect(rNull.steuersatz).toBe(19);
    expect(rNull.steuer).toBeGreaterThan(0);

    const rKlein = baueRechnung(
      { tarife, betreiber: { ...BETREIBER_LEER, firma: "Synth", steuersatz: 19, zahlungsziel: 14, kleinunternehmer: true } },
      mandant,
      "2026-12",
      "RE-B04-2",
    );
    expect(rKlein.steuersatz).toBe(0);
    expect(rKlein.steuer).toBe(0);
  });

  it("rechnungErstellen rollt die Rechnungsnummer zurück, wenn der Idempotenz-Marker in Schritt 4 fehlschlägt", async () => {
    const { rechnungErstellen } = await import("../server/lib/abrechnung/rechnung-erstellung.mjs");
    const map = new Map();
    const store = {
      async get(k, opt) {
        if (!map.has(k)) return null;
        return opt?.type === "json" ? structuredClone(map.get(k)) : map.get(k);
      },
      async setJSON(k, v) {
        map.set(k, structuredClone(v));
      },
      async setJSONWennNeu(k, v) {
        if (k.startsWith("abrechnung:idempotenz:")) return false;
        if (map.has(k)) return false;
        map.set(k, structuredClone(v));
        return true;
      },
      async delete(k) {
        map.delete(k);
      },
      async list({ prefix = "" } = {}) {
        return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
      },
    };
    const erg = await rechnungErstellen(store, {
      art: "monatlich",
      modus: "test",
      mandantId: "m-rb",
      vertragId: "v-rb",
      abrechnungsMonat: "2026-12",
      ausstellungsDatum: "2026-12-28",
      ustSatz: 19,
      jetztIso: "2026-12-28T12:00:00.000Z",
      positionen: [{ text: "Basis", menge: "1", einzelCent: 10000 }],
    });
    expect(erg.ok).toBe(false);
    expect(erg.code).toBe("IDEMPOTENZ_KONFLIKT");
    const verwaisteRechnungen = [...map.keys()].filter((k) => k.includes("TEST-"));
    expect(verwaisteRechnungen).toEqual([]);
  });

  it("rechnungslaufAdapterErzeugen lässt ustSatz: undefined nicht 19 % überschreiben und nutzt 19 % bei kleinunternehmer: false Override", async () => {
    const { rechnungslaufAdapterErzeugen } = await import("../server/funktionen/abrechnung.mjs");
    const map = new Map();
    const store = {
      async get(k, opt) {
        if (!map.has(k)) return null;
        return opt?.type === "json" ? structuredClone(map.get(k)) : map.get(k);
      },
      async setJSON(k, v) {
        map.set(k, structuredClone(v));
      },
      async setJSONWennNeu(k, v) {
        if (map.has(k)) return false;
        map.set(k, structuredClone(v));
        return true;
      },
      async delete(k) {
        map.delete(k);
      },
      async list({ prefix = "" } = {}) {
        return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
      },
    };
    await store.setJSON("zahlung:zustand", {
      betreiberdaten: {
        firma: "Synth Betreiber",
        kleinunternehmer: true,
        steuersatz: 0,
        zahlungsziel: 14,
      },
    });
    const adapter = rechnungslaufAdapterErzeugen(store, {
      erlaubterModus: "test",
      vorlage: {
        ustSatz: undefined,
        betreiber: { kleinunternehmer: false },
        positionen: [{ text: "Basis", menge: "1", einzelCent: 10000 }],
      },
    });
    const erg = await adapter.rechnungErstellenFn({
      mandantId: "m-lauf",
      vertragId: "v-lauf",
      raum: "test",
      mandantName: "Kunde GmbH",
    }, { monat: "2026-12", stichtag: "2026-12-28", modus: "test", jetztIso: "2026-12-28T12:00:00.000Z" });
    expect(erg.ok).toBe(true);
    expect(erg.rechnung.ustSatz).toBe(19);
    expect(erg.rechnung.steuerCent).toBe(1900);
  });
});
