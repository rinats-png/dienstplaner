/* ==========================================================================
   FB6-06 + FB6-14 — Dauerhafte Regressionstests:
     - FB6-06: Rechnungsbuch-Sync (db.rechnungen <-> /api/zahlungsstatus),
       gemeinsame Preisversions-/Steuersatz-Quelle inkl. 0-%-USt.-Schutz
       (darf niemals still zu 19 % werden), keine rückwirkende Änderung.
     - FB6-14: NAV_BETREIBER-Bereiche Sicherungen / Datenschutz / Löschbuch
       mit bestehender Komponenten-Wiederverwendung sowie UI- & Server-2FA-/Rollen-Guard.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  steuersatzPruefen,
  steuersatzEingabeWert,
  preisQuelleFuerMandant,
  testrechnungPositionenBauen,
  euroStringZuZahl,
  rechnungsausgangPositionenFuerZahlung,
  rechnungsausgangAbgleichen,
} from "../src/lib/rechnungs-abgleich.js";
import { testrechnungSummenBerechnen } from "../src/lib/testrechnung-html.js";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { ZahlungsstatusKarte, testrechnungPositionenBauen as testrechnungPositionenBauenAusKarte } from "../src/komponenten/zahlungsstatus-karte.jsx";
import {
  betreiberGovernanceZugang,
  BetreiberSicherungen,
  BetreiberDatenschutz,
  BetreiberLoeschbuch,
} from "../src/ansichten/betreiber-governance.jsx";
import { NAV_BETREIBER } from "../src/app/navigation.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211 } from "../server/lib/preise.mjs";
import { zahlungsstatusBehandeln } from "../server/funktionen/zahlungsstatus.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { ART17_VORZEITIG_FREIGEGEBEN } from "../src/ansichten/datenschutz.jsx";
import * as SP from "../src/speicher.js";
import { betreiberZugangPruefen } from "../src/lib/betreiber-zugang.js";
import {
  BetreiberKiLoeschkontrolle,
  kiLoeschkontrolleHerunterladen,
  KI_LOESCHKONTROLLE_TITEL,
  KI_LOESCHKONTROLLE_HINWEIS,
} from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-20T18:00:00.000Z";

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.66.0.14",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("FB6-06: Gemeinsame Steuersatz-/Preisversionsquelle & 0-%-Schutz", () => {
  it("erhält 0 % in steuersatzPruefen, steuersatzEingabeWert und testrechnungSummenBerechnen (nie still 19 %)", () => {
    for (const nullWert of [0, "0", "0.0", "0,0", " 0 "]) {
      expect(steuersatzPruefen(nullWert)).toEqual({ ok: true, wert: 0 });
      expect(steuersatzEingabeWert(nullWert)).toBe("0");
      const sum = testrechnungSummenBerechnen({
        positionen: [{ text: "Basis", betragEuro: 79 }],
        steuersatz: nullWert,
      });
      expect(sum).toMatchObject({ nettoEuro: 79, steuersatz: 0, steuerEuro: 0, bruttoEuro: 79 });
    }
    expect(steuersatzEingabeWert(undefined)).toBe("19");
    expect(steuersatzEingabeWert(7)).toBe("7");
    expect(steuersatzEingabeWert("7,5")).toBe("7.5");
    for (const kaputt of ["", "   ", "NaN", "abc", null, Number.NaN, -1, 100.1, 150]) {
      expect(steuersatzEingabeWert(kaputt), String(kaputt)).toBe("");
    }
  });

  it("respektiert vertragliche Preisversionen (P-7) und Tarifverlauf ohne Rückwirkung", () => {
    const altVertrag = {
      id: "m-alt",
      tarif: "basis",
      preisversion: PREISVERSION_1211,
      preisversionZustimmungen: [],
      eigenerDatenraum: false,
    };
    const qAlt = preisQuelleFuerMandant(altVertrag, "2026-12");
    expect(qAlt.versionId).toBe(PREISVERSION_1211);
    expect(qAlt.tarif.id).toBe("basis");
    expect(qAlt.tarif.grund).toBe(69);

    const eigenRaum = { id: "m-eig", name: "Eigen", eigenerDatenraum: true };
    const qEigen = preisQuelleFuerMandant(eigenRaum, "2026-12");
    expect(qEigen.versionId).toBe(AKTUELLE_PREISVERSION);

    const wechsel = {
      id: "m-w",
      tarif: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [{ von: "L", datum: "2026-12-19", von_version: PREISVERSION_1211, zu_version: AKTUELLE_PREISVERSION }],
      tarifVerlauf: [{ ab: "2027-01", von_tarif: "basis", zu_tarif: "pro", datum: "2026-12-19", von: "L", zustimmung: "AZ-1" }],
    };
    expect(preisQuelleFuerMandant(wechsel, "2026-12").versionId).toBe(PREISVERSION_1211);
    expect(preisQuelleFuerMandant(wechsel, "2026-12").tarif.id).toBe("basis");
    expect(preisQuelleFuerMandant(wechsel, "2027-01").versionId).toBe(AKTUELLE_PREISVERSION);
    expect(preisQuelleFuerMandant(wechsel, "2027-01").tarif.id).toBe("pro");
  });

  it("wandelt db.rechnungen verlustfrei inkl. 0 % USt. um und weist ungültige Fälle fail-closed ab", () => {
    expect(euroStringZuZahl("1.234,50\u00a0€")).toBe(1234.5);
    expect(euroStringZuZahl("−10,00 €")).toBe(-10);

    const rg0 = {
      nummer: "RE-202612-RC01",
      datum: "2026-12-10",
      faellig: "2026-12-24",
      monat: "2026-12",
      zeitraum: "Dezember 2026",
      mandantId: "m-rc",
      mandant: "RC GmbH",
      positionen: [{ text: "Grundtarif Basis", menge: "1", betrag: "69,00 €" }],
      netto: 69,
      rabattBetrag: 0,
      steuersatz: 0,
      steuer: 0,
      brutto: 69,
    };
    const conv = rechnungsausgangPositionenFuerZahlung(rg0, { id: "m-rc", tarif: "basis", preisversion: PREISVERSION_1211 }, "CENTRIC Test");
    expect(conv.ok).toBe(true);
    expect(conv.payload).toMatchObject({
      rechnungsNummer: "RE-202612-RC01",
      mandantId: "m-rc",
      steuersatz: 0,
      preisversion: PREISVERSION_1211,
      istTestrechnung: false,
      anbieter: "rechnung",
      status: "offen",
      betreiberFirma: "CENTRIC Test",
    });
    expect(testrechnungSummenBerechnen(conv.payload)).toMatchObject({ nettoEuro: 69, steuersatz: 0, steuerEuro: 0, bruttoEuro: 69 });

    expect(rechnungsausgangPositionenFuerZahlung({ ...rg0, art: "storno" }).ok).toBe(false);
    expect(rechnungsausgangPositionenFuerZahlung({ ...rg0, steuersatz: "ungueltig" }).ok).toBe(false);
    expect(rechnungsausgangPositionenFuerZahlung({ ...rg0, netto: -5 }).ok).toBe(false);
  });

  it("gleicht Rechnungsausgang und Zahlungsstatus rein lesend ab (abgeglichen, Abweichung, Mandantenkonflikt, nicht verknüpft, Storno)", () => {
    const ausgang = [
      { nummer: "RE-1", mandantId: "m-a", netto: 100, steuer: 0, brutto: 100, steuersatz: 0 },
      { nummer: "RE-2", mandantId: "m-a", netto: 100, steuer: 0, brutto: 100, steuersatz: 0 },
      { nummer: "RE-3", mandantId: "m-a", netto: 79, steuer: 15.01, brutto: 94.01, steuersatz: 19 },
      { nummer: "RE-4", mandantId: "m-a", netto: 79, steuer: 15.01, brutto: 94.01, steuersatz: 19 },
      { nummer: "ST-1", art: "storno", bezug: "RE-4", mandantId: "m-a", netto: -79, steuer: -15.01, brutto: -94.01, steuersatz: 19 },
    ];
    const zahlung = [
      { id: "zr_1", rechnungsNummer: "re-1", mandantId: "m-a", status: "bezahlt", nettoEuro: 100, steuerEuro: 0, bruttoEuro: 100, steuersatz: 0 },
      { id: "zr_2", rechnungsNummer: "RE-2", mandantId: "m-a", status: "offen", nettoEuro: 100, steuerEuro: 19, bruttoEuro: 119, steuersatz: 19 },
      { id: "zr_3", rechnungsNummer: "RE-3", mandantId: "m-b", status: "offen", nettoEuro: 79, steuerEuro: 15.01, bruttoEuro: 94.01, steuersatz: 19 },
      { id: "zr_only", rechnungsNummer: "TR-99", mandantId: "m-a", status: "entwurf", nettoEuro: 10, steuerEuro: 0, bruttoEuro: 10, steuersatz: 0 },
    ];
    const vorAusgang = JSON.stringify(ausgang);
    const vorZahlung = JSON.stringify(zahlung);

    const erg = rechnungsausgangAbgleichen(ausgang, zahlung);
    expect(erg.zaehler).toEqual({
      gesamt: 5,
      abgeglichen: 1,
      abweichung: 1,
      mandantenkonflikt: 1,
      nichtVerknuepft: 0,
      storno: 2,
      nurInZahlungsstatus: 1,
    });
    expect(erg.eintraege[1].differenzen).toEqual(expect.arrayContaining(["USt.", "Brutto", "USt.-Satz (0 % ≠ 19 %)"]));
    expect(erg.eintraege[2].zustand).toBe("mandantenkonflikt");
    // RE-4 wird durch ST-1 per bezug storniert -> als storno markiert und nicht übernehmbar!
    expect(erg.eintraege[3].zustand).toBe("storno");
    expect(erg.eintraege[3].storniertDurch).toBe("ST-1");
    expect(erg.eintraege[4].zustand).toBe("storno");
    expect(erg.nurInZahlungsstatus.map((x) => x.id)).toEqual(["zr_only"]);
    expect(rechnungsausgangPositionenFuerZahlung(ausgang[3], null, "", ausgang).ok).toBe(false);
    // Keine rückwirkende Veränderung bestehender Rechnungen.
    expect(JSON.stringify(ausgang)).toBe(vorAusgang);
    expect(JSON.stringify(zahlung)).toBe(vorZahlung);

    // Fremder Stornobeleg darf keine Rechnung eines anderen Mandanten sperren.
    const fremdStorno = [
      { nummer: "RE-FREM", mandantId: "m-a", netto: 50, steuer: 0, brutto: 50, steuersatz: 0 },
      { nummer: "ST-FREM", art: "storno", bezug: "RE-FREM", mandantId: "m-b", netto: -50, steuer: 0, brutto: -50, steuersatz: 0 },
    ];
    expect(rechnungsausgangAbgleichen(fremdStorno, []).eintraege[0].zustand).toBe("offen_nicht_verknuepft");
    expect(rechnungsausgangPositionenFuerZahlung(fremdStorno[0], null, "", fremdStorno).ok).toBe(true);

    // Bereits verknüpfte, aber im Zahlungsstatus noch offene stornierte Originalrechnung -> Abweichung.
    const storniertAberOffen = rechnungsausgangAbgleichen(
      [ausgang[3], ausgang[4]],
      [{ id: "zr_4", rechnungsNummer: "RE-4", mandantId: "m-a", status: "offen", nettoEuro: 79, steuerEuro: 15.01, bruttoEuro: 94.01, steuersatz: 19 }],
    );
    expect(storniertAberOffen.eintraege[0].zustand).toBe("abweichung");
    expect(storniertAberOffen.eintraege[0].storniertDurch).toBe("ST-1");

    // Fehlende mandantId, nicht parsbare Beträge oder ungültige Steuersätze dürfen niemals „abgeglichen“ melden.
    const unvollstaendig = rechnungsausgangAbgleichen(
      [
        { nummer: "RE-MISS-M", netto: 10, steuer: 0, brutto: 10, steuersatz: 0 },
        { nummer: "RE-BAD-NUM", mandantId: "m-a", netto: "kaputt", steuer: null, brutto: undefined, steuersatz: "ungueltig" },
      ],
      [
        { id: "zr_m", rechnungsNummer: "RE-MISS-M", mandantId: "m-a", status: "offen", nettoEuro: 10, steuerEuro: 0, bruttoEuro: 10, steuersatz: 0 },
        { id: "zr_b", rechnungsNummer: "RE-BAD-NUM", mandantId: "m-a", status: "offen", nettoEuro: 10, steuerEuro: 0, bruttoEuro: 10, steuersatz: 0 },
      ],
    );
    expect(unvollstaendig.eintraege[0].zustand).toBe("mandantenkonflikt");
    expect(unvollstaendig.eintraege[0].differenzen).toContain("Mandant-ID fehlt");
    expect(unvollstaendig.eintraege[1].zustand).toBe("abweichung");
    expect(unvollstaendig.eintraege[1].differenzen).toEqual(
      expect.arrayContaining(["Netto unvollständig", "USt. unvollständig", "Brutto unvollständig", "USt.-Satz unvollständig"]),
    );
    expect(unvollstaendig.zaehler.abgeglichen).toBe(0);

    // SSR: stornierte Originalrechnung zeigt keinen „In Zahlungsstatus übernehmen“-Knopf.
    const ssrStorno = renderToStaticMarkup(h(ZahlungsstatusKarte, {
      modus: "betreiber",
      mandanten: [{ id: "m-a", name: "Alpha" }],
      rechnungsausgang: [ausgang[3], ausgang[4]],
    }));
    expect(ssrStorno).not.toContain("In Zahlungsstatus übernehmen");
    expect(ssrStorno).toContain("Storniert durch ST-1");
  });

  it("SSR: BetreiberRechnungen reicht 0 % USt., Preisversion und Rechnungsausgang an ZahlungsstatusKarte durch", () => {
    const db = {
      betreiber: { firma: "Synth", ustId: "", iban: "", anschrift: "", steuersatz: 0, zahlungsziel: 14 },
      mandanten: [{ id: "m-alt", name: "Alt GmbH", status: "aktiv", tarif: "basis", preisversion: PREISVERSION_1211, personen: [] }],
      rechnungen: [{
        nummer: "RE-202612-0001",
        mandantId: "m-alt",
        mandant: "Alt GmbH",
        zeitraum: "Dezember 2026",
        monat: "2026-12",
        personen: 1,
        netto: 69,
        steuersatz: 0,
        steuer: 0,
        brutto: 69,
        faellig: "2026-12-31",
      }],
    };
    const html = renderToStaticMarkup(h(BetreiberRechnungen, { db, akt: {} }));
    expect(html).toMatch(/aria-label="Umsatzsteuersatz"[^>]*value="0"/);
    expect(html).toContain(`Grundtarif (${PREISVERSION_1211})`);
    expect(html).toContain("Abgleich mit Rechnungsausgang");
    expect(html).toContain("In Zahlungsstatus übernehmen");
    expect(html).toContain("RE-202612-0001");

    const zahlDirect = renderToStaticMarkup(h(ZahlungsstatusKarte, {
      modus: "betreiber",
      mandanten: db.mandanten,
      standardSteuersatz: 0,
      standardMonat: "2026-12",
      rechnungsausgang: db.rechnungen,
    }));
    expect(zahlDirect).toMatch(/aria-label="Umsatzsteuersatz"[^>]*value="0"/);
    expect(zahlDirect).toContain("getrennt vom oberen Rechnungsausgang gespeichert (zahlung:zustand)");
    expect(zahlDirect).toContain("nicht automatisch übernommen oder synchronisiert");
    expect(zahlDirect).toContain("In Zahlungsstatus übernehmen");

    const kundenHtml = renderToStaticMarkup(h(ZahlungsstatusKarte, { modus: "kunde" }));
    expect(kundenHtml).not.toContain("getrennt vom oberen Rechnungsausgang");
  });

  it("Q1 (w5-fb606): testrechnungPositionenBauen respektiert Preisversion, Eigenraum-Hinweis und Klinik-inkl.-Pflege", () => {
    expect(testrechnungPositionenBauenAusKarte).toBe(testrechnungPositionenBauen);

    const alt = testrechnungPositionenBauen({
      mandant: { id: "m-alt", tarif: "basis", preisversion: PREISVERSION_1211 },
      monat: "2026-12",
      tarif: "basis",
      paketId: "klinik",
    });
    expect(alt).toMatchObject({ preisversion: PREISVERSION_1211, eigenerDatenraumOhneVersion: false });
    expect(alt.positionen).toEqual([
      { text: "Grundtarif (Basis)", art: "grundtarif", menge: "1", betragEuro: 69 },
      { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", menge: "1", betragEuro: 129 },
      { text: "Branchenpaket Pflege (enthalten in Klinik)", art: "paket", paketId: "pflege", menge: "1", inklusiv: true, betragEuro: 0 },
    ]);

    const eigen = testrechnungPositionenBauen({
      mandant: { id: "m-eig", eigenerDatenraum: true },
      monat: "2026-12",
      tarif: "pro",
      paketId: "ohne",
    });
    expect(eigen.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(eigen.eigenerDatenraumOhneVersion).toBe(true);
    expect(eigen.positionen).toHaveLength(1);
    expect(eigen.positionen[0]).toMatchObject({ art: "grundtarif", betragEuro: expect.any(Number) });

    const sicherheit = testrechnungPositionenBauen({
      mandant: { id: "m-alt", tarif: "basis", preisversion: PREISVERSION_1211 },
      monat: "2026-12",
      tarif: "basis",
      paketId: "sicherheit",
    });
    expect(sicherheit.positionen).toHaveLength(2);
    expect(sicherheit.positionen[1]).toEqual({ text: "Branchenpaket sicherheit", art: "paket", paketId: "sicherheit", menge: "1", betragEuro: 79 });
  });
});

describe("FB6-06 + FB6-14: Server-Persistenz (preisversion, 0 % USt.) & 2FA-Guard in /lage", () => {
  let wurzel, store, betreiber2fa, betreiberOhne2fa;
  const altPflicht = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  const altNodeEnv = process.env.NODE_ENV;
  const altDaten = process.env.CENTRIC_DATEN;
  const altAblage = process.env.CENTRIC_ABLAGE;
  const pfefferSchluessel = ["CENTRIC", "PFEFFER"].join("_");
  const altPfeffer = process.env[pfefferSchluessel];

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb606-fb614-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env[pfefferSchluessel] = randomBytes(24).toString("hex");
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    betreiber2fa = (await sitzungAnlegen({ bestand: "fb6-raum", name: "Betreiber-2FA", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: true })).token;
    betreiberOhne2fa = (await sitzungAnlegen({ bestand: "fb6-raum", name: "Betreiber-Ohne", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: false })).token;
  });

  afterEach(() => {
    if (altPflicht === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = altPflicht;
    if (altNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = altNodeEnv;
  });

  afterAll(async () => {
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
    if (altPfeffer === undefined) delete process.env[pfefferSchluessel]; else process.env[pfefferSchluessel] = altPfeffer;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("zahlungsstatus speichert 0 % USt. & validierte Preisversion, weist unbekannte Preisversion ab (422)", async () => {
    const ok = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiber2fa,
      body: {
        aktion: "anlegen",
        rechnungsNummer: "RE-FB606-001",
        mandantId: "m-rc",
        preisversion: PREISVERSION_1211,
        steuersatz: 0,
        positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 69 }],
      },
    }), { store, jetztIso: JETZT, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(ok.status).toBe(201);
    const rg = (await ok.json()).rechnung;
    expect(rg).toMatchObject({ steuersatz: 0, steuerEuro: 0, bruttoEuro: 69, preisversion: PREISVERSION_1211 });

    const badPv = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiber2fa,
      body: {
        aktion: "anlegen",
        rechnungsNummer: "RE-FB606-BADPV",
        mandantId: "m-rc",
        preisversion: "1999-01-01",
        steuersatz: 0,
        positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 69 }],
      },
    }), { store, jetztIso: JETZT, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(badPv.status).toBe(422);

    const dup = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiber2fa,
      body: {
        aktion: "anlegen",
        rechnungsNummer: "RE-FB606-001",
        mandantId: "m-rc",
        steuersatz: 19,
        positionen: [{ text: "Doppelt", art: "grundtarif", betragEuro: 99 }],
      },
    }), { store, jetztIso: JETZT, betreiberFaktorFrischFn: async () => ({ aktiv: true }) });
    expect(dup.status).toBe(409);
  });

  it("lage.mjs erzwingt Betreiber-2FA-Pflicht fail-closed (sitzungen.mjs & NODE_ENV=production)", async () => {
    const lage = (await import("../server/funktionen/lage.mjs")).default;
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    // 1. Expliziter Schalter: sitzungen.mjs weist die Sitzung bereits mit 401 ab.
    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const abgewiesenSchalter = await lage(req("/lage?tage=1", { token: betreiberOhne2fa }));
    expect(abgewiesenSchalter.status).toBe(401);

    // 2. Produktionsmodus ohne Schalter: ebenfalls fail-closed 401 (Defense-in-Depth: sitzungen.mjs + lage.mjs).
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
    process.env.NODE_ENV = "production";
    const frischerTokenOhne2fa = (await sitzungAnlegen({ bestand: "fb6-raum", name: "Betreiber-Prod-Ohne", rolle: "betreiber", person: null, betrieb: 0, zweifaktor: false })).token;
    const abgewiesenProd = await lage(req("/lage?tage=1", { token: frischerTokenOhne2fa }));
    expect(abgewiesenProd.status).toBe(401);
    const lageQuelle = lies("server/funktionen/lage.mjs");
    expect(lageQuelle).toContain("betreiberPflicht() && s.zweifaktor !== true");
    expect(lageQuelle).toContain("zweifaktor: \"neu-anmelden\"");

    const erlaubt = await lage(req("/lage?tage=1", { token: betreiber2fa }));
    expect(erlaubt.status).toBe(200);
  });
});

describe("FB6-14: Betreiber-Navigation (Sicherungen / Datenschutz / Löschbuch) & Guards", () => {
  const musterLage = {
    meldungen: {
      vorfaelle: [{ id: "v1", status: "erfasst", kenntnis: "2026-12-20T09:00:00Z" }],
      betrieb: {
        stufe: "warnung",
        zeit: "2026-12-20T10:00:00Z",
        pruefungen: [
          { kennung: "sicherung", stufe: "ok", alterStunden: 4 },
          { kennung: "loeschbuch", stufe: "ok" },
          { kennung: "loeschlauf", stufe: "warnung", text: "Vorschau aktiv" },
        ],
      },
    },
  };
  const musterProto = { zaehl: { "sicherung:ok": 1, "loeschbuch:abgewiesen": 1 }, protokoll: { treffer: 0, zeilen: [] } };

  it("NAV_BETREIBER enthält sicherungen, datenschutzbetreiber und loeschbuch; alle 6 Sperren bleiben unangetastet", () => {
    const ids = NAV_BETREIBER.map(([id]) => id);
    expect(ids).toEqual(expect.arrayContaining(["sicherungen", "datenschutzbetreiber", "loeschbuch"]));
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(ART17_VORZEITIG_FREIGEGEBEN).toBe(false);
  });

  it("betreiberGovernanceZugang blockiert Nicht-Betreiber, Sonderflags und fehlendes 2FA fail-closed", () => {
    expect(betreiberGovernanceZugang({ rolle: "betreiber", zweifaktor: true }).ok).toBe(true);
    expect(betreiberGovernanceZugang({ rolle: "betreiber" }).ok).toBe(true);
    for (const bad of [
      null,
      { rolle: "leitung", zweifaktor: true },
      { rolle: "mitarbeiter" },
      { rolle: "betreiber", demo: true, zweifaktor: true },
      { rolle: "betreiber", nurSicherung: true, zweifaktor: true },
      { rolle: "betreiber", intelligence: true, zweifaktor: true },
      { rolle: "betreiber", platzhalter: true, zweifaktor: true },
      { rolle: "betreiber", zweifaktor: false },
    ]) {
      expect(betreiberGovernanceZugang(bad).ok).toBe(false);
    }
  });

  it("F57-1: gemeinsame betreiberZugangPruefen-Logik, Parität, Hooks-Reihenfolge & kein Laden bei !zugang.ok", () => {
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: true })).toEqual({ ok: true });
    expect(betreiberZugangPruefen({ rolle: "betreiber" }).ok).toBe(false);
    expect(betreiberZugangPruefen({ rolle: "betreiber", zweifaktor: false }).ok).toBe(false);
    for (const s of [
      null,
      { rolle: "leitung", zweifaktor: true },
      { rolle: "betreiber", demo: true, zweifaktor: true },
      { rolle: "betreiber", nurSicherung: true, zweifaktor: true },
      { rolle: "betreiber", intelligence: true, zweifaktor: true },
      { rolle: "betreiber", platzhalter: true, zweifaktor: true },
      { rolle: "betreiber", zweifaktor: false },
      { rolle: "betreiber", zweifaktor: true },
      { rolle: "betreiber" },
    ]) {
      expect(betreiberGovernanceZugang(s)).toEqual(betreiberZugangPruefen(s, { streng2fa: false }));
    }

    const ladeDaten = vi.fn(() => { throw new Error("darf nicht aufgerufen werden"); });
    const fetchMock = vi.fn(() => { throw new Error("fetch darf nicht aufgerufen werden"); });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const blocked = renderToStaticMarkup(h(BetreiberKiLoeschkontrolle, { sitz: { rolle: "betreiber" }, ladeDaten }));
      expect(blocked).toContain("zweiter Faktor (2FA) Pflicht");
      expect(ladeDaten).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }

    const gov = lies("src/ansichten/betreiber-governance.jsx");
    const ki = lies("src/ansichten/betreiber-ki-loeschkontrolle.jsx");
    expect(gov).toContain('from "../lib/betreiber-zugang.js"');
    expect(ki).toContain('from "../lib/betreiber-zugang.js"');
    const kiBody = ki.slice(ki.indexOf("export function BetreiberKiLoeschkontrolle("));
    const earlyIdx = kiBody.indexOf("if (!zugang.ok) {");
    expect(earlyIdx).toBeGreaterThan(0);
    for (const hook of ["useState(", "useCallback(", "useEffect("]) {
      expect(kiBody.lastIndexOf(hook)).toBeLessThan(earlyIdx);
    }
    expect(kiBody).toContain("if (!zugang.ok) return;\n    setLaeuft(true);");
    expect(kiBody).toContain("if (!zugang.ok || vorgabeDaten !== undefined) return;");
  });

  it("SSR: Sicherungen, Datenschutz und Löschbuch zeigen Sperre ohne 2FA/Rolle und Daten für regulären Betreiber", () => {
    const verboten = { rolle: "betreiber", zweifaktor: false };
    for (const comp of [
      h(BetreiberSicherungen, { sitz: verboten, vorgabeDaten: musterLage, vorgabeProtokoll: musterProto }),
      h(BetreiberDatenschutz, { sitz: verboten, vorgabeDaten: musterLage }),
      h(BetreiberLoeschbuch, { sitz: verboten, vorgabeDaten: musterLage, vorgabeProtokoll: musterProto }),
    ]) {
      const html = renderToStaticMarkup(comp);
      expect(html).toContain('role="alert"');
      expect(html).toContain("zweiter Faktor (2FA) Pflicht");
      expect(html).not.toContain("Vorfall");
      expect(html).not.toContain("4 Stunden");
    }

    const okSitz = { rolle: "betreiber", zweifaktor: true };
    const sHtml = renderToStaticMarkup(h(BetreiberSicherungen, { sitz: okSitz, vorgabeDaten: musterLage, vorgabeProtokoll: musterProto }));
    expect(sHtml).toContain("Letzte erfolgreiche Sicherung vor 4 Stunden");
    expect(sHtml).toContain("Trennung zwischen Server- und Mandantensicherung");

    const dHtml = renderToStaticMarkup(h(BetreiberDatenschutz, { sitz: okSitz, vorgabeDaten: musterLage }));
    expect(dHtml).toContain("Datenschutzvorfälle (Art. 33 DSGVO)");
    expect(dHtml).toContain("1 Vorfälle");
    expect(dHtml).toContain(KI_LOESCHKONTROLLE_TITEL);
    expect(dHtml).toContain(KI_LOESCHKONTROLLE_HINWEIS);

    const ohne2fa = renderToStaticMarkup(h(BetreiberDatenschutz, { sitz: { rolle: "betreiber" }, vorgabeDaten: musterLage }));
    expect(ohne2fa).toContain("Datenschutzvorfälle (Art. 33 DSGVO)");
    expect(ohne2fa).toContain("zweiter Faktor (2FA) Pflicht");
    expect(ohne2fa).not.toContain("Export JSON");

    const lHtml = renderToStaticMarkup(h(BetreiberLoeschbuch, { sitz: okSitz, vorgabeDaten: musterLage, vorgabeProtokoll: musterProto }));
    expect(lHtml).toContain("Löschwirkung gesperrt");
    expect(lHtml).toContain("Vorschau aktiv");
  });

  it("neue CSS-Datei hat 0 Farb-/Formliterale; betreiber-governance.jsx hat 0 Inline-Stile", () => {
    const css = lies("src/crystal15/betreiber-governance.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|border-radius/i);
    const jsx = lies("src/ansichten/betreiber-governance.jsx");
    expect(jsx).not.toContain("style={{");
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius/);
    expect(jsx).not.toContain("Serverweg noch nicht verdrahtet.");
    const kiJsx = lies("src/ansichten/betreiber-ki-loeschkontrolle.jsx");
    expect(kiJsx).not.toContain("Serverweg noch nicht verdrahtet.");
  });

  it("W-OP-57: Client-API-Wrapper treffen exakt die 5 KI-Löschkontroll-Routen inkl. 2FA-Fehlerweitergabe und Export", async () => {
    const aufrufe = [];
    const fetchMock = vi.fn(async (url, init = {}) => {
      aufrufe.push({ url, method: init.method || "GET", cache: init.cache, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).includes("/export")) {
        return new Response("id,ereignis\n1,test", {
          status: 200,
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": 'attachment; filename="..ki..loeschkontrolle-protokoll.csv"',
          },
        });
      }
      if (String(url).includes("filter=tag6")) {
        return new Response(
          JSON.stringify({ fehler: "Zweiter Faktor Pflicht.", zweifaktor: "neu-anmelden" }),
          { status: 401, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      await SP.kiLoeschkontrolleUebersicht({ filter: "offen", raumRef: "raum-1", betriebHash: "0123456789abcdef" });
      await SP.kiLoeschkontrolleAnfrage({ vorgangId: "v-12345678", erwarteteNr: 1, notizCode: "anfrage_gesendet" });
      await SP.kiLoeschkontrolleNachweis({ vorgangId: "v-12345678", erwarteteNr: 2, ergebnis: "geprueft_ok", nachweisRef: "nw-001" });
      await SP.kiLoeschkontrolleWiederfreigabe({ scopeHash: "a".repeat(64), erwarteteNr: 1, nachweisRef: "nw-001", bestaetigt: true });
      const exp = await SP.kiLoeschkontrolleExport({ format: "csv" });

      expect(aufrufe).toEqual([
        { url: "/api/betreiber/ki-loeschkontrolle?filter=offen&raumRef=raum-1&betriebHash=0123456789abcdef", method: "GET", cache: undefined, body: null },
        { url: "/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", method: "POST", cache: undefined, body: { vorgangId: "v-12345678", erwarteteNr: 1, notizCode: "anfrage_gesendet" } },
        { url: "/api/betreiber/ki-loeschkontrolle/nachweis-pruefen", method: "POST", cache: undefined, body: { vorgangId: "v-12345678", erwarteteNr: 2, ergebnis: "geprueft_ok", nachweisRef: "nw-001" } },
        { url: "/api/betreiber/ki-loeschkontrolle/wiederfreigabe", method: "POST", cache: undefined, body: { scopeHash: "a".repeat(64), erwarteteNr: 1, nachweisRef: "nw-001", bestaetigt: true } },
        { url: "/api/betreiber/ki-loeschkontrolle/export?format=csv", method: "GET", cache: "no-store", body: null },
      ]);
      expect(exp.dateiname).toBe("ki-loeschkontrolle-protokoll.csv");
      expect(exp.dateiname).not.toContain(".."); // kollision-ok: Pfadtraversal-Pruefung gegen doppelten Punkt
      expect(exp.contentType).toContain("text/csv");
      expect(await exp.blob.text()).toBe("id,ereignis\n1,test");

      await expect(SP.kiLoeschkontrolleUebersicht({ filter: "tag6" })).rejects.toMatchObject({
        status: 401,
        zweifaktor: "neu-anmelden",
      });

      fetchMock.mockResolvedValueOnce(new Response(
        JSON.stringify({ fehler: "2FA fehlt.", zweifaktor: "neu-anmelden" }),
        { status: 403, headers: { "content-type": "application/json" } },
      ));
      await expect(SP.kiLoeschkontrolleExport({ format: "json" })).rejects.toMatchObject({
        status: 403,
        zweifaktor: "neu-anmelden",
      });

      fetchMock.mockResolvedValueOnce(new Response(
        JSON.stringify({ fehler: "Interner Fehler." }),
        { status: 500, headers: { "content-type": "application/json" } },
      ));
      await expect(SP.kiLoeschkontrolleExport({ format: "json" })).rejects.toMatchObject({ status: 500 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("F57-3: kiLoeschkontrolleHerunterladen hängt Anker an document.body und widerruft Blob-URL verzögert", async () => {
    vi.useFakeTimers();
    const events = [];
    const anker = {
      href: "",
      download: "",
      parentNode: null,
      click: () => { events.push("click"); },
    };
    const body = {
      appendChild: (el) => { el.parentNode = body; events.push("append"); },
      removeChild: (el) => { el.parentNode = null; events.push("remove"); },
    };
    const revoke = vi.fn(() => { events.push("revoke"); });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-disposition": 'attachment; filename="protokoll.json"',
      },
    })));
    vi.stubGlobal("document", { body, createElement: () => anker });
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test-url", revokeObjectURL: revoke });
    try {
      await kiLoeschkontrolleHerunterladen({ format: "json" });
      expect(events).toEqual(["append", "click", "remove"]);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revoke).toHaveBeenCalledWith("blob:test-url");
      expect(events).toEqual(["append", "click", "remove", "revoke"]);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
