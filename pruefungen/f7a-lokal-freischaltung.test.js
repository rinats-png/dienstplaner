/* ==========================================================================
   55-F7A — LOKALER, MASKIERTER ALTPLAN-WEG: Funktionssperre aufgehoben, Maskierungspflicht erzwungen,
   externer bezahlter Weg bei apiBudget === null weiterhin strikt zu.
   Synthetische Daten, kein Netz, keine Umgebung, 0 € (Attrappe + Transport-Spion).
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { FREISCHALTUNG_GESPERRT, FREMDTEXT_NUR_MASKIERT, funktionEintrag } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { erzeugeLiveAnbieter, LIVE_SCHALTER_NAME, LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { KI_PORT_AUS } from "../server/lib/import/ki-schnittstelle.mjs";
import { apiBudgetStatusLesen } from "./intelligence-regression-gate.mjs";
import {
  SCHLUESSEL, VERSIONEN, ZR, bestand, betrieb, S, vollQuelle, NAMENSPOLITIK_TEST, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits,
} from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };
const SP = sperrlisteBilden(betrieb(), { raum: "raum-a" });

/** Eine fremde Altplan-Tabelle MIT Klarnamen und Personalnummern in Köpfen und Zellen. */
const TABELLE = [
  ["Name", "Personalnummer", "Datum", "Kuerzel"],
  ["Erika Musterfrau", "40711", "01.11.2026", "F"],
  ["Hans Beispiel", "40712", "02.11.2026", "S"],
];
const maskiert = () => altplanTabelleMaskieren({ tabelle: TABELLE, sperrliste: SP, proben: 3 });
const paketText = () => JSON.stringify(maskiert().paket);
const bilden = (fremdtext, extra = {}) => faktenpaketBilden({
  sitzung: S.leitung, ladeBestand: () => bestand(), funktion: "F7A", eingabe: { zeitraum: ZR, ...(fremdtext ? { fremdtext } : {}) },
  kontext: "auftrag-f7a", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN, ...extra,
});

describe("F7A: Funktionssperre aufgehoben, Maskierungspflicht an ihrer Stelle", () => {
  it("FREISCHALTUNG_GESPERRT und KI_GESPERRT sind leer und gleich; F7A hat eine Maskierungspflicht", () => {
    expect(Object.keys(FREISCHALTUNG_GESPERRT)).toEqual([]);
    expect({ ...KI_GESPERRT }).toEqual({ ...FREISCHALTUNG_GESPERRT });
    expect(Object.keys(FREMDTEXT_NUR_MASKIERT)).toEqual(["F7A"]);
    expect(Object.isFrozen(FREMDTEXT_NUR_MASKIERT)).toBe(true);
    expect(funktionEintrag("F7A")).toMatchObject({ fremdtext: true, personenbezug: false });
  });

  it("maskiertes Paket der Maskierung besteht die Gegenprobe und wird zum Fremdtext-Block; kein Klartext im Paket", async () => {
    const m = maskiert();
    expect(m.ok).toBe(true);
    expect(f7aPaketPruefen(JSON.stringify(m.paket))).toBe(true);
    const { paket } = await bilden([JSON.stringify(m.paket)]);
    const roh = JSON.stringify(paket);
    expect(paket.fremdtext.length).toBe(1);
    expect(roh).not.toMatch(/Erika|Musterfrau|Hans|Beispiel|4071|01\.11/);
  });

  it("rohe Zellen, Klarnamen als Überschrift, fremdes JSON und Zusatzfelder werden mit KI_FUNKTION verweigert (0 Fremdtext)", async () => {
    const gut = maskiert().paket;
    const faelle = [
      ["Spalte Früh"],
      ["Erika Musterfrau"],
      [JSON.stringify([gut])],
      [JSON.stringify({ ...gut, extra: "Erika" })],
      [JSON.stringify({ ...gut, funktion: "F5" })],
      [JSON.stringify({ ...gut, schemaVersion: "2" })],
      [JSON.stringify({ ...gut, spalten: [{ index: 0, ueberschrift: "Erika Musterfrau", art: "feldname", personenSpalte: false }] })],
      [JSON.stringify({ ...gut, spalten: [{ index: 0, ueberschrift: "Spalte 1", art: "platzhalter", personenSpalte: false, proben: ["Erika"] }] })],
      [JSON.stringify({ ...gut, spalten: [{ index: 3, ueberschrift: "Spalte 1", art: "platzhalter", personenSpalte: false }] })],
      [JSON.stringify({ ...gut, spalten: [{ index: 0, ueberschrift: "Name", art: "feldname", personenSpalte: true, proben: ["Aa"] }] })],
      [JSON.stringify({ ...gut, spalten: [{ index: 0, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["Erika Musterfrau"] }] })],
      [JSON.stringify({ ...gut, spalten: [{ index: 0, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["A".repeat(30)] }] })],
      [JSON.stringify({ ...gut, spalten: [] })],
      ["{}"],
      [gut ? `${JSON.stringify(gut)} Erika` : ""],
      [JSON.stringify(gut), "Erika Musterfrau"],
    ];
    for (const f of faelle) expect(await code(bilden(f)), f.join("|").slice(0, 60)).toBe("KI_FUNKTION");
  });

  it("F7A ohne Fremdtext bleibt wie jede Funktion ohne Fremdtext (kein Sonderweg)", async () => {
    expect(await code(bilden(undefined))).toBe("ok");
  });
});

describe("F7A über das Gateway: nur maskiert, nie ein bezahlter externer Aufruf ohne Budget", () => {
  const bauen = (o = {}) => {
    const ereignisse = [];
    const uhr = { t: Date.UTC(2026, 10, 15, 10, 0, 0) };
    const anbieter = o.anbieter || erzeugeAttrappe({ modus: "ok" });
    const gw = erzeugeGateway({
      ...KOSTEN_TEST, anbieter, ladeBestand: () => bestand(), schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN,
      limits: testLimits({ jetzt: () => uhr.t, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: (e) => ereignisse.push(e), jetzt: () => uhr.t }),
      schalter: AN, betriebAktiv: () => true, funktionenFreigegeben: o.freigegeben || ["F7A"], faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST, zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(), zufallId: () => "Testauftrag000001",
    });
    return { gw, anbieter, ereignisse };
  };

  it("rohe Tabelle → KI_FUNKTION, Anbieter 0 Aufrufe; maskiertes Paket → fertig; nicht freigegeben → KI_FUNKTION", async () => {
    const roh = bauen();
    expect(await code(roh.gw.ausfuehren(S.leitung, { funktion: "F7A", eingabe: { zeitraum: ZR, fremdtext: ["Name;Erika Musterfrau;40711"] } }))).toBe("KI_FUNKTION");
    expect(roh.anbieter.aufrufe.length).toBe(0);

    const ok = bauen();
    const r = await ok.gw.ausfuehren(S.leitung, { funktion: "F7A", eingabe: { zeitraum: ZR, fremdtext: [paketText()] } });
    expect(r.status).toBe("fertig");
    expect(ok.anbieter.aufrufe.length).toBe(1);
    expect(JSON.stringify(ok.anbieter.aufrufe)).not.toMatch(/Erika|Musterfrau|40711/);

    const zu = bauen({ freigegeben: ["F2"] });
    expect(await code(zu.gw.ausfuehren(S.leitung, { funktion: "F7A", eingabe: { zeitraum: ZR, fremdtext: [paketText()] } }))).toBe("KI_FUNKTION");
    expect(zu.anbieter.aufrufe.length).toBe(0);
  });

  it("Rolle Mitarbeiter und Betriebsrat dürfen F7A weiterhin nicht auslösen", async () => {
    const t = bauen();
    for (const rolle of ["mitarbeiter", "betriebsrat", "betreiber"]) {
      expect(await code(t.gw.ausfuehren(S[rolle], { funktion: "F7A", eingabe: { zeitraum: ZR, fremdtext: [paketText()] } })), rolle).toBe("KI_ROLLE");
    }
    expect(t.anbieter.aufrufe.length).toBe(0);
  });

  it("externer Live-Anbieter bleibt bei apiBudget === null (kein Budget) zu: Transport wird nie aufgerufen", async () => {
    expect(apiBudgetStatusLesen()).toBeNull();
    const transport = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "x" } } }));
    const live = erzeugeLiveAnbieter({
      env: { [LIVE_SCHALTER_NAME]: "ja", [LIVE_SCHLUESSEL_NAME]: `platzhalter-schluessel-${"c".repeat(24)}` },
      konfig: { freigabe: true, monatsbudget: null, avv: { status: "bestaetigt", datum: "2026-11-01" } },
      jetzt: () => Date.UTC(2026, 10, 15), transport,
    });
    await expect(live.erzeuge({ funktion: "F7A", stufe: 1, schemaVersion: "1.0", paket: { fakten: [] }, fremdtext: null,
      modellKennung: "platzhalter-stufe-1", maxAusgabeTokens: 100 })).rejects.toMatchObject({ klasse: "nicht_freigegeben" });
    expect(transport).not.toHaveBeenCalled();
    expect(KI_PORT_AUS.status()).toEqual({ aktiv: false, grund: "schalter" });
  });
});
