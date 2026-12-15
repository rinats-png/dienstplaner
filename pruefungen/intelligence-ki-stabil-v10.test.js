/* ==========================================================================
   INTELLIGENCE — NOTSCHALTER UND BUDGETGRENZEN, NACHGEZOGENE FÄLLE (nur Attrappe, kein Netz)

   zeit-ok: Alle Zeitpunkte sind fest; die Uhr wird den Modulen übergeben.

     K1  Notschalter oder Pause, die erst beim Ablegen der geprüften Antwort fallen: nichts wird herausgegeben.
     K2  Import-KI-Port: fällt der Schalter während des Anbieteraufrufs, gibt es keinen Vorschlag.
     K3  Vorabanzeige: gebuchte Grenzen ohne gültigen Wert heißen „kein Tarif“, nie Rückgriff auf den Klartarif.
     K4  Uhr hinter dem geladenen Zählerstand (nach einem Neustart): sperren, den Stand nicht zurücksetzen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { erzeugeErgebnisSpeicher } from "../server/lib/intelligence/gateway/ergebnis.mjs";
import { Limits, betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeKiPort } from "../server/lib/import/ki-schnittstelle.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { VERSIONEN, ZR, S, bestand, vollQuelle, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);

describe("K1 Notschalter und Pause beim Ablegen der Antwort", () => {
  /** Gateway mit Ergebnis-Speicher; `beimSchreiben(k)` läuft bei jedem Schreiben in die Ablage. */
  const bauen = (beimSchreiben) => {
    const m = new Map();
    const store = {
      async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
      async setJSON(k, v) { m.set(k, structuredClone(v)); beimSchreiben(k); },
      async delete(k) { m.delete(k); },
      async list({ prefix = "" } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
    };
    const lage = { schalter: "an", aktiv: true };
    const gw = erzeugeGateway({ ...KOSTEN_TEST, anbieter: erzeugeAttrappe({ modus: "ok" }), ladeBestand: () => bestand(),
      schluesselbund: schluesselbundTest(), registry: registryTest(), versionen: VERSIONEN,
      limits: testLimits({ jetzt: () => T0, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: () => {} }), schalter: { prozess: () => "an", laufzeit: () => lage.schalter }, betriebAktiv: () => lage.aktiv,
      funktionenFreigegeben: ["F2"], faktenquelle: vollQuelle,
      ergebnisSpeicher: erzeugeErgebnisSpeicher({ schluesselbund: schluesselbundTest(), store, jetzt: () => T0 }),
      kiVersionen: { prompt: "p1", pruefer: "v1", bausteinKatalog: "k1", routerRegistry: "rr1" },
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 } });
    return { lage, lauf: () => gw.ausfuehren(S.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } }) };
  };

  it("ohne Störung: fertig (Gegenprobe)", async () => {
    expect((await bauen(() => {}).lauf()).status).toBe("fertig");
  });

  for (const praefix of ["ki:erg:", "ki:ktx:"]) {
    it(`Notschalter fällt beim Schreiben von ${praefix} → KI_AUS, keine Antwort`, async () => {
      const t = bauen((k) => { if (k.startsWith(praefix)) t.lage.schalter = "aus"; });
      await expect(t.lauf()).rejects.toMatchObject({ code: "KI_AUS" });
    });
    it(`Pause beginnt beim Schreiben von ${praefix} → KI_PAUSIERT, keine Antwort`, async () => {
      const t = bauen((k) => { if (k.startsWith(praefix)) t.lage.aktiv = false; });
      await expect(t.lauf()).rejects.toMatchObject({ code: "KI_PAUSIERT" });
    });
  }
});

describe("K2 Import-KI-Port: Schalter fällt während des Anbieteraufrufs", () => {
  const mandant = { id: "m1", name: "Haus Seltenstein", einheiten: [{ id: "e1", name: "Wohnbereich Sonnenschein" }], standorte: [], qualifikationen: [],
    personen: [{ id: "p1", vorname: "Erika", nachname: "Musterfrau", personalnummer: "4711", qualifikationen: [] }] };
  const jetzt = () => Date.parse("2026-11-10T12:00:00Z");
  const konfig = { freigabe: true, monatsbudget: 5, avv: { status: "bestaetigt", datum: "2026-01-15" }, modellKennung: "stub-modell-1",
    vermerk: { e25: "erteilt", e26: "erteilt", zweck: "import-spaltenzuordnung", anbieterId: "stub-test", modellOrt: "lokal", datum: "2026-02-01" } };
  const lauf = async (waehrend) => {
    let schalter = "an";
    const anbieter = { id: "stub-test", modellOrt: "lokal", async erzeuge() {
      if (waehrend) schalter = waehrend;
      return { ausgabe: { version: "1", vorschlaege: [], unsicherheiten: [], validierungsfehler: [] }, nutzung: { eingabeToken: 1, ausgabeToken: 1 } };
    } };
    const port = erzeugeKiPort({ anbieter, konfig, jetzt, schalter: { prozess: () => schalter, laufzeit: () => "an" } });
    return port.vorschlagen({ spalten: [{ index: 0, ueberschrift: "Kontakt" }], zeilen: [["Kontakt"], ["x"]],
      sperrliste: sperrlisteBilden(mandant, { raum: "raum-v10" }) });
  };

  it("ohne Störung: Vorschlag (Gegenprobe)", async () => {
    expect(await lauf(null)).toMatchObject({ ok: true });
  });
  it("Notschalter während des Aufrufs → KI_AUS, kein Ergebnis", async () => {
    const r = await lauf("aus");
    expect(r).toMatchObject({ ok: false, code: "KI_AUS" });
    expect(r.ergebnis).toBeUndefined();
  });
});

describe("K3 Vorabanzeige mit gebuchten Grenzen", () => {
  it("Grenzen unlesbar oder nicht gebucht: kein Tarif, auch wenn der Klartarif einen nennt", () => {
    for (const grenzenFuer of [() => null, () => { throw new Error("x"); }, () => ({ credits: NaN, budgetMikroEuro: 1 })]) {
      const l = new Limits({ jetzt: () => T0, tarifFuer: () => "max", grenzenFuer, gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 });
      expect(l.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 1, fingerprint: "f", credits: 8 }))
        .toMatchObject({ ok: false, grund: "kein_tarif" });
      expect(l.vorab("b1", 8), String(grenzenFuer)).toMatchObject({ moeglich: false, grund: "kein_tarif", rest: 0 });
      expect(l.vorab("b1", 0)).toMatchObject({ moeglich: true });   // lokale Funktion bleibt frei
    }
  });
});

describe("K4 Uhr hinter dem geladenen Zählerstand", () => {
  const stand = (monat, tag) => ({ betriebe: { [betriebSchluessel("b1")]: { monat, tag, creditsMonat: 1000, creditsTag: 0, kostenMonat: 0 } },
    gesamt: { tag, credits: 0 } });
  const laden = (jetztMs, s) => {
    const uhr = { t: jetztMs };
    const l = new Limits({ jetzt: () => uhr.t, tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000, senke: () => {} });
    l.ladeStand(s);
    return { l, uhr };
  };
  let n = 0;
  const reservieren = (l) => l.reservieren({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 1, fingerprint: `f${++n}`, credits: 1 });

  it("Uhr im Vormonat: gesperrt (Zeit); der verbrauchte Monat bleibt nach Richtigstellung verbraucht", () => {
    const { l, uhr } = laden(Date.UTC(2026, 10, 15), stand("2026-12", "2026-12-10"));
    expect(reservieren(l)).toMatchObject({ ok: false, code: "KI_LIMIT" });
    uhr.t = Date.UTC(2026, 11, 10, 12);
    expect(reservieren(l)).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
  });
  it("Uhr am Vortag desselben Monats: gesperrt; am gespeicherten Tag wieder normal (Monat bleibt)", () => {
    const { l, uhr } = laden(Date.UTC(2026, 11, 9, 12), stand("2026-12", "2026-12-10"));
    expect(reservieren(l)).toMatchObject({ ok: false, code: "KI_LIMIT" });
    uhr.t = Date.UTC(2026, 11, 10, 12);
    expect(reservieren(l)).toMatchObject({ ok: false, grund: "credits" });
  });
  it("Uhr zurück: die Vorabanzeige meldet dieselbe Sperre wie das Reservieren; richtig gestellt wieder der Stand", () => {
    const { l, uhr } = laden(Date.UTC(2026, 10, 15), stand("2026-12", "2026-12-10"));
    expect(reservieren(l)).toMatchObject({ ok: false, code: "KI_LIMIT", grund: "zaehler" });
    for (const credits of [0, 1]) expect(l.vorab("b1", credits)).toMatchObject({ moeglich: false, grund: "zaehler", rest: 0 });
    uhr.t = Date.UTC(2026, 11, 10, 12);
    expect(l.vorab("b1", 1)).toMatchObject({ moeglich: false, grund: "credits" });
  });
  it("Uhr vorwärts (nächster Monat): normaler Monatswechsel", () => {
    expect(reservieren(laden(Date.UTC(2027, 0, 2), stand("2026-12", "2026-12-10")).l).ok).toBe(true);
  });
});
