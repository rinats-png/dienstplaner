/* ==========================================================================
   WAVE 30 — Betreiberkonsole & Tarife (IDs 04.01, 04.03, 05.04, 07.03,
             08.03, 08.04, 59, 62, 63)

   Deckt gezielt ab:
     1. protokoll -> strikt Bereitschaft (M22-NEW-D08 / 08.03 / 07.03 / 59):
        - Alle 5 Tarife × 8 Z5-Pakete × 5 Rollen × alle 91 Funktionsschlüssel
          (18.200 Prüfungen): 0 Fehl-Sperren, 100 % Parität protokoll <-> strikt
          und preise.mjs:funktionErlaubtFuerBetrieb / mindesttarif.
        - Pflichtfunktionen, Betriebsrat-Governance, Altvertrag-Bestandsschutz
          (2026-12-19), ungebuchte Paketfunktionen, Intelligence ohne Abo,
          fail-closed ohne Betrieb.
        - Sicherer Rollback (strikt -> protokoll / unset / aus).
        - Rechts-/Kommerzgates bleiben geschlossen (buchungAktiv=false,
          SELBSTBUCHUNG_FREIGEGEBEN=false, LIVE_ZAHLUNG_FREIGEGEBEN=false).
        - tarifDurchsetzungBereitschaft verlangt Zeitraum, 0 Befunde, Freigabe.
     2. /lage Audit- & Shadow-Sichtbarkeit (05.04 / FB5-02 / 08.03):
        - spurLesen enthält jetzt auch „info“ (Altplan-Upload f7b) und „ki“
          (KI-Hilfe-Gateway); „lesen“ und „auskunft“ bleiben ausgeschlossen.
        - GET /lage liefert „info“, „ki“ und aggregiertes tarifShadow ohne PII.
        - SSR TarifShadowKarte & BetreiberLageInhalt (fail-closed + aktiv).
     3. 08.04 Stichtag 2027-01 / 2027-02, 62 PROD-23, 63 60-Tage-Pilot.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  GESETZLICHE_PFLICHTFUNKTIONEN,
  TARIF_FEHLERCODES,
  TARIF_FUNKTIONS_SCHLUESSEL,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
} from "../server/lib/tarifzugriff.mjs";
import {
  tarifDurchsetzungBereitschaft,
  tarifShadowErfassen,
  tarifShadowZuruecksetzen,
} from "../server/lib/tarif-weg.mjs";
import {
  AKTUELLE_PREISVERSION,
  PAKET_BENOETIGTE_FUNKTIONEN,
  TARIF_RANG_VOLL,
  funktionErlaubtFuerBetrieb,
  preisversion,
  testphaseZustand,
} from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, PAKET_MERKMALE } from "../server/lib/paketstand.mjs";
import { LOHN_FREIGABE_STANDARD_FRUEHESTENS, lohnStandardFuer } from "../server/lib/schalter.mjs";
import { fruehesterWirkungsmonat } from "../server/lib/lohn-standard.mjs";
import { rabatteAufPostenAnwenden, rabattfaehigeArtenFuerPreisversion } from "../server/funktionen/rabatte.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";
import { BetreiberLageInhalt, TarifShadowKarte, artName } from "../src/komponenten/betreiber-lage.jsx";

const WIRT = "127.0.0.1:3000";
const STICHTAG = "2026-12-27";
const Z5_PAKETE = Object.entries(PAKET_FREIGABEN)
  .filter(([, v]) => v && v.stufe === "buchbar")
  .map(([k]) => k);
const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const BR_FREI = new Set(["governance", "br-auswertung", "R6", "R15", "intelligence-steuerung"]);

describe("Wave 30: protokoll → strikt Bereitschaft (07.03, 08.03, 59)", () => {
  afterEach(() => {
    tarifShadowZuruecksetzen();
  });

  it("5 Tarife × 8 Z5-Pakete × 5 Rollen × alle Funktionsschlüssel: 0 Fehl-Sperren & Parität", () => {
    expect(TARIF_RANG_VOLL).toEqual(["basis", "pro", "enterprise", "corporate", "individual"]);
    expect(Z5_PAKETE).toHaveLength(8);
    const funktionen = Object.keys(TARIF_FUNKTIONS_SCHLUESSEL);
    expect(funktionen.length).toBeGreaterThanOrEqual(90);

    const pv = preisversion(AKTUELLE_PREISVERSION);
    let anzahl = 0;

    for (const tarif of TARIF_RANG_VOLL) {
      const istRang = TARIF_RANG_VOLL.indexOf(tarif);
      for (const paket of Z5_PAKETE) {
        const betrieb = { id: "m-w30", tarif, preisversion: AKTUELLE_PREISVERSION, pakete: [paket] };
        for (const rolle of ROLLEN) {
          for (const fn of funktionen) {
            anzahl += 1;
            const eintrag = TARIF_FUNKTIONS_SCHLUESSEL[fn];
            const ergP = pruefeTarifZugriff({ betrieb, funktionsNr: fn, stichtag: STICHTAG, rolle, durchsetzung: "protokoll" });
            const ergS = pruefeTarifZugriff({ betrieb, funktionsNr: fn, stichtag: STICHTAG, rolle, durchsetzung: "strikt" });

            expect(ergP.erlaubt, `Shadow darf nie sperren: ${tarif}/${paket}/${rolle}/${fn}`).toBe(true);
            expect(ergP.blockiert).toBe(false);
            expect(ergP.waereBlockiert, `Parität protokoll↔strikt: ${tarif}/${paket}/${rolle}/${fn}`).toBe(ergS.blockiert);

            const istBrFrei = rolle === "betriebsrat" && BR_FREI.has(fn);
            const istIntel = Boolean(eintrag.intelligence) || fn === "R15" || fn === "R16";
            const istPaketPflicht = Boolean(eintrag.paket);

            if (istBrFrei) {
              expect(ergS.erlaubt, `BR-Freifunktion gesperrt: ${tarif}/${paket}/${fn}`).toBe(true);
              continue;
            }
            if (istIntel) {
              expect(ergS.erlaubt, `Intelligence ohne Abo erlaubt: ${tarif}/${paket}/${rolle}/${fn}`).toBe(false);
              expect(ergS.code).toBe(TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT);
              continue;
            }
            if (!istPaketPflicht) {
              const inPv = Boolean(pv.funktionen && Object.hasOwn(pv.funktionen, fn));
              if (inPv) {
                const erwartet = funktionErlaubtFuerBetrieb(AKTUELLE_PREISVERSION, betrieb, fn, { stichtag: STICHTAG });
                expect(ergS.erlaubt, `Parität preise.mjs: ${tarif}/${paket}/${rolle}/${fn}`).toBe(erwartet);
              } else {
                const sollRang = TARIF_RANG_VOLL.indexOf(eintrag.mindesttarif);
                const benoetigtDurchPaket = (PAKET_BENOETIGTE_FUNKTIONEN[paket] || []).includes(fn);
                expect(ergS.erlaubt, `Mindesttarif-/Paket-Parität: ${tarif}/${paket}/${rolle}/${fn}`).toBe(istRang >= sollRang || benoetigtDurchPaket);
              }
            }
          }
        }
      }
    }

    expect(anzahl).toBe(5 * 8 * 5 * funktionen.length);
  });

  it("Pflichtfunktionen, Altvertrag 2026-12-19, Z5-Pakete, fail-closed & sicherer Rollback", () => {
    const basisOhne = { id: "m-basis", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, pakete: [] };
    for (const fn of GESETZLICHE_PFLICHTFUNKTIONEN) {
      for (const rolle of ROLLEN) {
        const erg = pruefeTarifZugriff({ betrieb: basisOhne, funktionsNr: fn, stichtag: STICHTAG, rolle, durchsetzung: "strikt" });
        expect(erg.erlaubt, `Pflichtfunktion ${fn}/${rolle}`).toBe(true);
      }
    }

    const altBasis = { id: "m-alt", tarif: "basis", preisversion: "2026-12-19", pakete: [] };
    for (const fn of ["R7", "R8", "T6", "S6", "P1", "S4"]) {
      expect(pruefeTarifZugriff({ betrieb: altBasis, funktionsNr: fn, stichtag: STICHTAG, rolle: "leitung", durchsetzung: "strikt" }).erlaubt, `Altbestand ${fn}`).toBe(true);
    }

    const entOhne = { id: "m-ent", tarif: "enterprise", preisversion: AKTUELLE_PREISVERSION, pakete: [] };
    for (const paket of Z5_PAKETE) {
      const mitPaket = { id: "m-pk", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, pakete: [paket] };
      for (const fn of [...(PAKET_MERKMALE[paket] || []), ...(PAKET_BENOETIGTE_FUNKTIONEN[paket] || [])]) {
        if (!Object.hasOwn(TARIF_FUNKTIONS_SCHLUESSEL, fn)) continue;
        expect(pruefeTarifZugriff({ betrieb: mitPaket, funktionsNr: fn, stichtag: STICHTAG, rolle: "leitung", durchsetzung: "strikt" }).erlaubt, `Paket ${paket}/${fn}`).toBe(true);
      }
      for (const fn of PAKET_BENOETIGTE_FUNKTIONEN[paket] || []) {
        if (!TARIF_FUNKTIONS_SCHLUESSEL[fn]?.paket) continue;
        const gesperrt = pruefeTarifZugriff({ betrieb: entOhne, funktionsNr: fn, stichtag: STICHTAG, rolle: "leitung", durchsetzung: "strikt" });
        expect(gesperrt.erlaubt).toBe(false);
        expect(gesperrt.code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
      }
    }

    // Fail-closed ohne Betrieb
    expect(pruefeTarifZugriff({ betrieb: null, funktionsNr: "T6", stichtag: STICHTAG, durchsetzung: "strikt" }).erlaubt).toBe(false);

    // Sicherer Rollback: Default/unset -> protokoll, explizit protokoll -> 200, aus -> 200
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "protokoll" })).toBe("protokoll");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "strikt" })).toBe("strikt");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "aus" })).toBe("aus");
    expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "ungueltig" })).toBe("protokoll");
    expect(pruefeTarifZugriff({ betrieb: basisOhne, funktionsNr: "T6", stichtag: STICHTAG, rolle: "leitung", durchsetzung: "protokoll" }).status).toBe(200);
    expect(pruefeTarifZugriff({ betrieb: basisOhne, funktionsNr: "T6", stichtag: STICHTAG, rolle: "leitung", durchsetzung: "strikt" }).status).toBe(403);
    expect(pruefeTarifZugriff({ betrieb: basisOhne, funktionsNr: "T6", stichtag: STICHTAG, rolle: "leitung", durchsetzung: "aus" }).status).toBe(200);

    // Bereitschafts-Gate + geschlossene Kommerz-/Rechtsgates
    expect(tarifDurchsetzungBereitschaft([], { durchsetzung: "protokoll", beobachtungsTage: 7, betreiberFreigabe: false }).fehlend)
      .toEqual(["BEOBACHTUNGSZEITRAUM_ZU_KURZ", "BETREIBERFREIGABE_FEHLT"]);
    expect(tarifDurchsetzungBereitschaft([], { durchsetzung: "protokoll", beobachtungsTage: 14, betreiberFreigabe: true }).bereit).toBe(true);
    expect(tarifDurchsetzungBereitschaft([], { zaehler: { "T6|TARIF_FUNKTION_NICHT_ENTHALTEN|basis": 1 }, durchsetzung: "protokoll", beobachtungsTage: 14, betreiberFreigabe: true }).fehlend)
      .toEqual(["SHADOW_BEFUNDE_OFFEN"]);

    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
  });
});

describe("Wave 30: /lage Audit- & Shadow-Sichtbarkeit (05.04, FB5-02, 08.03)", () => {
  let wurzel, lage, tokens, schutz;
  const orig = { ...process.env };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w30-betr-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "w30-pfeffer-nur-fuer-test-0123456789";
    process.env.NODE_ENV = "test";
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    schutz = await import("../server/lib/schutz.mjs");
    lage = (await import("../server/funktionen/lage.mjs")).default;
    tokens = {
      betreiber: (await sitzungAnlegen({ rolle: "betreiber", bestand: "r-w30", name: "betreiber", person: null, mandantId: null, zweifaktor: true }, 600_000)).token,
      leitung: (await sitzungAnlegen({ rolle: "leitung", bestand: "r-w30", name: "leitung", person: "p_leitung", mandantId: "m1", betrieb: 0 }, 600_000)).token,
    };
  }, 60_000);

  afterAll(async () => {
    tarifShadowZuruecksetzen();
    for (const k of Object.keys(process.env)) if (!(k in orig)) delete process.env[k];
    Object.assign(process.env, orig);
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("spurLesen & GET /lage zeigen info/ki ohne Personenbezug; lesen/auskunft bleiben ausgeschlossen", async () => {
    tarifShadowZuruecksetzen();
    await schutz.protokoll("info", "0123456789ab", "f7b.hochgeladen", "neu pdf ok", { rolle: "leitung", person: "p-geheim" });
    await schutz.protokoll("ki", "system", "hilfe-gateway", JSON.stringify({ art: "ki.start", funktion: "F1", betrieb: "0123456789ab" }), { rolle: "leitung", person: "p-geheim" });
    await schutz.protokoll("lesen", "0123456789ab", "abgewiesen", "W30 lesen gesperrt", { rolle: "leitung", person: "p-geheim" });
    await schutz.protokoll("auskunft", "0123456789ab", "erfolg", "W30 auskunft gesperrt", { rolle: "mitarbeiter", person: "p-geheim" });

    await tarifShadowErfassen({
      waereBlockiert: true,
      blockiert: false,
      funktionsNr: "T6",
      code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
      tarif: "basis",
      stufe: 7,
      durchsetzung: "protokoll",
    }, { art: "schreiben", pfad: "/api/bestand", rolle: "leitung", protokollFn: schutz.protokoll });

    const rLeitung = await lage(new Request(`http://${WIRT}/lage?tage=1`, { headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.30.0.1", authorization: `Bearer ${tokens.leitung}` } }), {});
    expect(rLeitung.status).toBe(403);

    const rBetr = await lage(new Request(`http://${WIRT}/lage?tage=1&zeilen=200`, { headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.30.0.1", authorization: `Bearer ${tokens.betreiber}` } }), {});
    expect(rBetr.status).toBe(200);
    const body = await rBetr.json();

    expect(body.zaehl["info:f7b.hochgeladen"]).toBeGreaterThanOrEqual(1);
    expect(body.zaehl["ki:hilfe-gateway"]).toBeGreaterThanOrEqual(1);
    expect(body.zaehl["lesen:abgewiesen"]).toBeUndefined();
    expect(body.zaehl["auskunft:erfolg"]).toBeUndefined();
    const protText = JSON.stringify(body.protokoll);
    expect(protText).not.toContain("W30 lesen gesperrt");
    expect(protText).not.toContain("W30 auskunft gesperrt");
    expect(protText).not.toMatch(/"person"|p-geheim/);
    expect(body.tarifShadow).toMatchObject({
      durchsetzung: "protokoll",
      befundeImFenster: true,
      gesamt: 1,
      prozessZaehler: { gesamt: 1 },
    });
  });

  it("TarifShadowKarte & BetreiberLageInhalt rendern fail-closed und aktiv", () => {
    expect(artName("info")).toBe("Altplan-Upload");
    expect(artName("ki")).toBe("KI-Gateway");

    const fehlend = renderToStaticMarkup(React.createElement(TarifShadowKarte, { shadow: null }));
    expect(fehlend).toContain("nicht lesbar");
    expect(fehlend).toContain("Tarif-Shadow-Daten nicht verfügbar.");

    const sauber = renderToStaticMarkup(React.createElement(TarifShadowKarte, {
      shadow: {
        durchsetzung: "protokoll",
        befundeImFenster: false,
        gesamt: 0,
        prozessZaehler: { gesamt: 0, nachTarif: [] },
        nachFunktion: [],
        nachCode: [],
        nachWeg: [],
      },
    }));
    expect(sauber).toContain("Modus protokoll");
    expect(sauber).toContain("0 Befunde");

    const befund = renderToStaticMarkup(React.createElement(BetreiberLageInhalt, {
      d: {
        zaehl: {},
        protokoll: { treffer: 0, zeilen: [] },
        tarifShadow: {
          durchsetzung: "protokoll",
          befundeImFenster: true,
          gesamt: 2,
          letztesEreignis: "2026-12-27T05:00:00.000Z",
          nachFunktion: [{ funktionsNr: "T6", anzahl: 2 }],
          nachCode: [{ code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 2 }],
          nachWeg: [{ weg: "/api/bestand", anzahl: 2 }],
          prozessZaehler: { gesamt: 2, nachTarif: [{ tarif: "basis", anzahl: 2 }] },
        },
      },
      tage: 7,
      art: "",
      ausgang: "",
      setze: () => {},
      laeuft: false,
    }));
    expect(befund).toContain("Befunde offen");
    expect(befund).toContain("T6 (2)");
    expect(befund).toContain("basis (2)");

    const striktSperren = renderToStaticMarkup(React.createElement(TarifShadowKarte, {
      shadow: {
        durchsetzung: "strikt",
        befundeImFenster: false,
        gesamt: 0,
        prozessZaehler: { gesamt: 0, nachTarif: [] },
        nachFunktion: [],
        nachCode: [],
        nachWeg: [],
        striktAbgewiesen: {
          gesamt: 3,
          letztesEreignis: "2026-12-31T04:00:00.000Z",
          nachFunktion: [{ funktionsNr: "S6", anzahl: 2 }, { funktionsNr: "T6", anzahl: 1 }],
          nachCode: [{ code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 3 }],
          nachWeg: [{ weg: "/api/monatsabschluss", anzahl: 2 }, { weg: "boese?param=1", anzahl: 1 }],
          nachRolle: [{ rolle: "leitung", anzahl: 3 }],
          prozessZaehler: {
            gesamt: 2,
            nachTarif: [{ tarif: "unbekannt", anzahl: 2 }],
          },
        },
      },
    }));
    expect(striktSperren).toContain("Modus strikt");
    expect(striktSperren).not.toContain(">0 Befunde<");
    expect(striktSperren).toContain("Shadow: 0, 403 aktiv");
    expect(striktSperren).toContain("403 abgewiesen");
    expect(striktSperren).toContain("Protokollfenster: 3, seit Neustart: 2");
    expect(striktSperren).toContain("Funktionen (403): S6 (2), T6 (1)");
    expect(striktSperren).toContain("Codes (403): TARIF_FUNKTION_NICHT_ENTHALTEN (3)");
    expect(striktSperren).toContain("Tarife (403, Prozess): unbekannt (2)");
    expect(striktSperren).toContain("Pfade (403): /api/monatsabschluss (2)");
    expect(striktSperren).toContain("Rollen (403): leitung (3)");
    expect(striktSperren).not.toContain("param=1");

    const striktFehlt = renderToStaticMarkup(React.createElement(TarifShadowKarte, {
      shadow: {
        durchsetzung: "strikt",
        befundeImFenster: false,
        gesamt: 0,
        prozessZaehler: { gesamt: 0, nachTarif: [] },
      },
    }));
    expect(striktFehlt).not.toContain(">0 Befunde<");
    expect(striktFehlt).toContain("nicht lesbar");
    expect(striktFehlt).toContain("Strikt-Abweisungen (403) nicht verfügbar.");

    const striktSauber = renderToStaticMarkup(React.createElement(TarifShadowKarte, {
      shadow: {
        durchsetzung: "strikt",
        befundeImFenster: false,
        gesamt: 0,
        prozessZaehler: { gesamt: 0, nachTarif: [] },
        striktAbgewiesen: {
          gesamt: 0,
          prozessZaehler: { gesamt: 0, nachTarif: [] },
        },
      },
    }));
    expect(striktSauber).toContain("0 Befunde");
    expect(striktSauber).toContain("0 Abweisungen (403)");
  });
});

describe("Wave 30: Stichtag 08.04, Rabatte 62 (PROD-23) & Pilot 63", () => {
  it("08.04: LOHN_FREIGABE_STANDARD_FRUEHESTENS=2027-01, Vorankündigung ab heute -> 2027-02, RELEASE-SCHALTER konsistent", async () => {
    const prev = process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";
    try {
      expect(LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-01");
      const m = { einstellungen: { lohnFreigabeStandard: { ab: "2027-01" } } };
      expect(lohnStandardFuer(m, "2026-12")).toBe(false);
      expect(lohnStandardFuer(m, "2027-01")).toBe(true);
      expect(fruehesterWirkungsmonat("2026-12-27")).toBe("2027-02");
    } finally {
      if (prev === undefined) delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
      else process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = prev;
    }
    const rs = JSON.parse(await readFile(path.resolve("docs/acc45/RELEASE-SCHALTER.json"), "utf8"));
    expect(rs.variablen.CENTRIC_LOHN_FREIGABE_STANDARD_AB.quelle).toContain("frühestens 2027-01");
  });

  it("62 (PROD-23) & 63 (60-Tage-Pilot): rabattfähige Arten & Pilotgrenze Tag 60/61", () => {
    expect([...rabattfaehigeArtenFuerPreisversion("2026-12-24")].sort()).toEqual([
      "addon", "betriebsleiter", "grundtarif", "paket", "planer", "standort", "support",
    ]);
    expect([...rabattfaehigeArtenFuerPreisversion("2026-12-19")].sort()).toEqual([
      "grundtarif", "paket", "planer", "standort",
    ]);
    const posten = [
      { art: "grundtarif", betragEuro: 89 },
      { art: "planer", betragEuro: 30 },
      { art: "betriebsleiter", betragEuro: 49 },
      { art: "standort", betragEuro: 20 },
      { art: "paket", betragEuro: 50 },
      { art: "addon", betragEuro: 39 },
      { art: "support", betragEuro: 49 },
      { art: "intelligence", betragEuro: 19 },
    ];
    const kond = [{ id: "r1", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt", status: "aktiv", startMonat: "2026-12", endMonat: "2027-11" }];
    expect(rabatteAufPostenAnwenden(posten, kond, "2026-12", { preisversion: "2026-12-24" }).rabattBetragEuro).toBe(65.2);
    expect(rabatteAufPostenAnwenden(posten, kond, "2026-12", { preisversion: "2026-12-19" }).rabattBetragEuro).toBe(37.8);

    expect(testphaseZustand({ istPilot: true, tagNr: 60 })).toMatchObject({ aktiv: true, abgelaufen: false });
    expect(testphaseZustand({ istPilot: true, tagNr: 61 })).toMatchObject({ aktiv: false, abgelaufen: true });
    expect(testphaseZustand({ istPilot: false, tagNr: 30 })).toMatchObject({ aktiv: true, abgelaufen: false });
    expect(testphaseZustand({ istPilot: false, tagNr: 31 })).toMatchObject({ aktiv: false, abgelaufen: true });
  });
});
