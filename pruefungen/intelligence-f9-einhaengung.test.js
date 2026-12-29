/* ==========================================================================
   INTELLIGENCE F9 — HILFE-GATEWAY-BAU (WP-I23), Kette Assistent → Einhängung → echtes Gateway → Anbieter-Attrappe
   Kein Netz, keine Schlüssel, nur synthetische Daten. Der Einhängepunkt im Server bleibt null.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { erzeugeHilfeEinhaengung, hilfeAnfrageGueltig } from "../server/lib/intelligence/funktionen/hilfe-einhaengung.mjs";
import { hilfeBeantworten } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { hilfeGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeLiveAnbieter } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { KOSTEN_TEST, NAMENSPOLITIK_TEST, VERSIONEN, bestand, S, schluesselbundTest, registryTest, testLimits } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const FRAGE = "Wie stemple ich ein?";
const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };

function bauen(o = {}) {
  const ereignisse = [];
  const anbieter = o.anbieter || erzeugeAttrappe({ modus: o.modus || "ok" });
  const e = erzeugeHilfeEinhaengung({ ...KOSTEN_TEST, anbieter, ladeBestand: async () => bestand(), schluesselbund: schluesselbundTest(), registry: registryTest(),
    versionen: VERSIONEN, limits: testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000,
      personJeStunde: { leitung: 500, planer: 500, mitarbeiter: 500 }, personJeTag: { leitung: 500, planer: 500, mitarbeiter: 500 } }),
    audit: erzeugeAudit({ senke: (x) => ereignisse.push(x) }), schalter: "schalter" in o ? o.schalter : AN, betriebAktiv: o.betriebAktiv || (() => true),
    namenspolitik: NAMENSPOLITIK_TEST, zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0, ...(o.zeiten || {}) }, schlafen: () => Promise.resolve(), ...(o.extra || {}) });
  const frage = (rolle, text = FRAGE, gateway = e.hilfeGateway()) => hilfeBeantworten({ rolle, frage: text, modus: "an", gateway, sitzung: S[rolle] });
  return { e, anbieter, ereignisse, frage };
}

describe("Der Einhängepunkt im Server bleibt null; das Bauteil ist nirgends verdrahtet", () => {
  it("hilfeGateway() ist null, und kein Servercode kennt die Einhängung", () => {
    expect(hilfeGateway()).toBeNull();
    const kandidaten = [path.join(WURZEL, "server.mjs")];
    for (const d of ["server/funktionen", "server/lib"]) for (const f of readdirSync(path.join(WURZEL, d))) if (f.endsWith(".mjs")) kandidaten.push(path.join(WURZEL, d, f));
    for (const f of kandidaten) expect(readFileSync(f, "utf8"), f).not.toMatch(/hilfe-einhaengung|erzeugeHilfeEinhaengung/);
  });
  it("das Bauteil liest keine Umgebung, kein Netz, keine Datei", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen/hilfe-einhaengung.mjs"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/process\.|\bfetch\s*\(|node:(fs|https?|net|child_process)|\bimport\s*\(|getStore/);
  });
});

describe("Kette: Leitung und Planung bekommen einen gekennzeichneten Entwurf; die Attrappe sieht nur Frage und Hilfetexte", () => {
  it("Leitung und Planung: fertig, Kennzeichnung gesetzt, genau ein Aufruf, nur Stufe 1", async () => {
    for (const rolle of ["leitung", "planer"]) {
      const t = bauen();
      const r = await t.frage(rolle);
      expect(r.modell.status, rolle).toBe("fertig");
      expect(r.modell.kennzeichnung).toMatchObject({ kiGestuetzt: true, entwurf: true });
      expect(t.anbieter.aufrufe).toHaveLength(1);
      expect(t.anbieter.aufrufe[0].modellKennung).toBe("platzhalter-stufe-1");
      expect(JSON.stringify(t.anbieter.aufrufe[0].fremdtext)).toContain("Hilfetext");
    }
  });
  it("Namen, Mail, Telefon, IBAN und Betriebsname aus dem Bestand erreichen den Anbieter nicht; der Betrieb hat sie, die Hilfe nicht", async () => {
    const t = bauen();
    await t.frage("leitung");
    const s = JSON.stringify(t.anbieter.aufrufe);
    for (const v of ["Weberknecht", "Anna", "Brandt", "Sonnenhof", "@", "+49", "DE8937", "Lindenallee", "100234", "raum-a", "\"l1\""]) expect(s, v).not.toContain(v);
  });
  it("Kontaktdaten in der Frage werden vor dem Anbieter entfernt", async () => {
    const t = bauen();
    await t.frage("leitung", "Wie stemple ich ein? Meine Mail ist erika.muster@example.org und meine IBAN DE89370400440532013000, Tel +49 171 2345678");
    const s = JSON.stringify(t.anbieter.aufrufe);
    for (const v of ["erika", "example.org", "DE89", "2345678"]) expect(s, v).not.toContain(v);
  });
  it("ein Name aus dem Betrieb in der Frage: die Sperrliste des Gateways hält ihn zurück, es gibt keinen Anbieteraufruf, die Hilfetexte bleiben", async () => {
    const t = bauen();
    const r = await t.frage("leitung", "Wie stemple ich ein, wenn Anna Weberknecht krank ist und Frau Brandt vertritt?");
    expect(r.modell.status).toBe("nicht_verfuegbar");
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
  it("Gesundheitsfragen gehen nie zum Anbieter", async () => {
    const t = bauen();
    const r = await t.frage("leitung", "Wie trage ich eine Diagnose und eine Krankschreibung ein?");
    expect(r.modell.status).not.toBe("fertig");
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
  it("Betriebsrat, Betreiber, Schichtverantwortung und Beschäftigte lösen nie aus (BE-10A: Beschäftigte erhalten deterministische Hilfe ohne KI)", async () => {
    for (const rolle of ["betriebsrat", "betreiber", "subplaner"]) {
      const t = bauen();
      const r = await t.frage(rolle);
      expect(r.modell.status === "fertig", rolle).toBe(false);
      expect(t.anbieter.aufrufe, rolle).toHaveLength(0);
    }
    const t = bauen();
    expect((await t.frage("mitarbeiter")).modell).toEqual({ status: "aus" });
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
  it("das Protokoll nennt weder Frage noch Texte noch Namen", async () => {
    const t = bauen();
    await t.frage("leitung", "Wie stemple ich ein?");
    const s = JSON.stringify(t.ereignisse.map(({ auftrag: _auftrag, ...rest }) => rest));
    expect(t.ereignisse.length).toBeGreaterThan(0);
    for (const v of ["stemple", "Hilfetext", "Weberknecht", "Sonnenhof", "raum-a", "l1"]) expect(s, v).not.toContain(v);
  });
  it("Mandant mit Personen-IDs k0 und k1: F9 läuft normal durch, blockt aber k1 im Fragetext weiterhin als KI_LECK", async () => {
    const bestandMitKIds = () => {
      const b = bestand();
      b.mandanten[0].personen.push(
        { id: "k0", vorname: "Klara", nachname: "Keller", rolle: "kunde" },
        { id: "k1", vorname: "Karim", nachname: "Kuhn", rolle: "kunde" },
      );
      return b;
    };
    const tOk = bauen({ extra: { ladeBestand: async () => bestandMitKIds() } });
    const rOk = await tOk.frage("leitung", "Wie stemple ich ein?");
    expect(rOk.modell.status).toBe("fertig");
    expect(tOk.anbieter.aufrufe).toHaveLength(1);

    const tLeck = bauen({ extra: { ladeBestand: async () => bestandMitKIds() } });
    const rLeck = await tLeck.frage("leitung", "Wie stemple ich ein für k1?");
    expect(rLeck.modell.status).toBe("nicht_verfuegbar");
    expect(tLeck.anbieter.aufrufe).toHaveLength(0);
    expect(tLeck.ereignisse).toEqual(expect.arrayContaining([
      expect.objectContaining({ art: "ki.abgelehnt", ergebnis: "KI_LECK", kategorien: expect.arrayContaining(["KENNUNG_ROH"]) }),
    ]));
  });
});

describe("H1/H2: nur F9, nur Frage und Hilfetexte", () => {
  const ok = { funktion: "F9", eingabe: { fremdtext: ["Frage: x", "Hilfetext a – b: c"] } };
  it("die Formprüfung nimmt genau diese Gestalt an", () => {
    expect(hilfeAnfrageGueltig(ok)).toBe(true);
    for (const a of [null, undefined, "F9", [], {}, { ...ok, funktion: "F2" }, { ...ok, funktion: "F7A" }, { ...ok, funktion: "F7B" }, { ...ok, funktion: "F5" },
      { ...ok, funktion: "__proto__" }, { ...ok, bezug: { person: "a1" } }, { ...ok, eingabe: {} }, { ...ok, eingabe: { fremdtext: [] } }, { ...ok, eingabe: { fremdtext: [1] } },
      { ...ok, eingabe: { fremdtext: "x" } }, { ...ok, eingabe: { fremdtext: ["x"], zeitraum: { von: "2026-11-01", bis: "2026-11-30" } } },
      { ...ok, eingabe: { zeitraum: { von: "2026-11-01", bis: "2026-11-30" } } }, { funktion: "F9" }, { eingabe: ok.eingabe }])
      expect(hilfeAnfrageGueltig(a), JSON.stringify(a)).toBe(false);
  });
  it("jede andere Anfrage endet mit KI_FUNKTION, ohne Anbieteraufruf, für alle Rollen", async () => {
    const t = bauen();
    const falsch = [{ funktion: "F2", eingabe: { zeitraum: { von: "2026-11-01", bis: "2026-11-03" } } }, { funktion: "F5", eingabe: { fremdtext: ["Gruß"] } },
      { funktion: "F7A", eingabe: { fremdtext: ["Spalte"] } }, { funktion: "F7B", eingabe: { fremdtext: ["Scan"] } }, { funktion: "F9", eingabe: { fremdtext: ["x"], zeitraum: { von: "2026-11-01", bis: "2026-11-03" } } },
      { funktion: "F9", eingabe: { fremdtext: ["x"] }, bezug: { person: "a1" } }, { funktion: "F99", eingabe: {} }];
    for (const rolle of ["leitung", "planer", "mitarbeiter", "betriebsrat"]) for (const a of falsch)
      expect(await code(t.e.gateway.ausfuehren(S[rolle], a)), `${rolle} ${a.funktion}`).toBe("KI_FUNKTION");
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
  it("Einstellungen, die den Zuschnitt aufweichen würden, sind Konfigurationsfehler", () => {
    for (const extra of [{ funktionenFreigegeben: ["F9", "F2"] }, { faktenquelle: () => [] }, { hoechsteStufe: 3 }]) expect(() => bauen({ extra }), JSON.stringify(Object.keys(extra))).toThrow();
    expect(() => erzeugeHilfeEinhaengung(null)).toThrow();
  });
  it("das zurückgegebene Gateway ist eingefroren und kennt nur ausfuehren", () => {
    const t = bauen();
    expect(Object.isFrozen(t.e.gateway)).toBe(true);
    expect(Object.keys(t.e.gateway)).toEqual(["ausfuehren"]);
  });
});

describe("H5: Schalter, Pause, Ausfälle des Anbieters", () => {
  it("ohne Schalter, mit einem Schalter aus oder falschem Wert: kein Aufruf", async () => {
    const varianten = [undefined, { prozess: () => "aus", laufzeit: () => "an" }, { prozess: () => "an", laufzeit: () => "aus" }, { prozess: () => true, laufzeit: () => "an" },
      { prozess: () => "AN", laufzeit: () => "an" }, { prozess: () => "an", laufzeit: () => { throw new Error("x"); } }];
    for (const schalter of varianten) {
      const t = bauen({ schalter });
      const r = await t.frage("leitung");
      expect(r.modell.status).toBe("nicht_verfuegbar");
      expect(t.anbieter.aufrufe).toHaveLength(0);
      expect(await code(t.e.gateway.ausfuehren(S.leitung, { funktion: "F9", eingabe: { fremdtext: ["Frage: x"] } }))).toBe("KI_AUS");
    }
  });
  it("pausierter Betrieb: kein Aufruf", async () => {
    const t = bauen({ betriebAktiv: () => false });
    expect((await t.frage("leitung")).modell.status).toBe("nicht_verfuegbar");
    expect(t.anbieter.aufrufe).toHaveLength(0);
  });
  it("jeder Fehler des Anbieters: „nicht verfügbar“, Hilfetexte bleiben, kein Text des Anbieters erreicht die Person", async () => {
    for (const modus of ["fehler", "begrenzt", "zeitueberschreitung", "falsche_zahl", "erfundener_alias", "injektion", "fremdes_feld", "zu_gross", "kaputt", "leer", "protoschluessel", "unbekannter_baustein"]) {
      const t = bauen({ modus, zeiten: { stufeMs: 60, deadlineMs: 300 } });
      const r = await t.frage("leitung");
      expect(r.modell, modus).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
      expect(r.passagen.length, modus).toBeGreaterThan(0);
      expect(JSON.stringify(r), modus).not.toMatch(/Ignoriere|boese\.example|99999|Weberknecht/);
      expect(new Set(t.anbieter.aufrufe.map((a) => a.modellKennung)).size, modus).toBeLessThanOrEqual(1);   // nie eine teurere Stufe
    }
  });
});

describe("Live-Anbieter: ohne Freigabe-Gate kein Transportaufruf", () => {
  const ENV_OK = { ["CENTRIC" + "_KI_ANBIETER_LIVE"]: "ja", ["CENTRIC" + "_KI_ANBIETER_SCHLUESSEL"]: "platzhalter-schluessel-nur-fuer-tests-0000" };
  const luecken = [["ohne Freigabe", { freigabe: false, monatsbudget: 10, avv: { status: "bestaetigt", datum: "2026-01-01" } }],
    ["ohne Budget", { freigabe: true, avv: { status: "bestaetigt", datum: "2026-01-01" } }], ["ohne AVV", { freigabe: true, monatsbudget: 10 }],
    ["AVV nur beantragt", { freigabe: true, monatsbudget: 10, avv: { status: "beantragt", datum: "2026-01-01" } }],
    ["AVV-Datum in der Zukunft", { freigabe: true, monatsbudget: 10, avv: { status: "bestaetigt", datum: "2999-01-01" } }]];
  it.each(luecken)("%s: der Transport wird nie aufgerufen, die Hilfe bleibt „nicht verfügbar“", async (_n, konfig) => {
    const transport = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "x" } } }));
    const t = bauen({ anbieter: erzeugeLiveAnbieter({ env: ENV_OK, konfig, transport, jetzt: () => Date.UTC(2026, 11, 16) }) });
    expect((await t.frage("leitung")).modell.status).toBe("nicht_verfuegbar");
    expect(transport).not.toHaveBeenCalled();
  });
  it("ohne Umgebungsschalter und Schlüssel ebenso", async () => {
    const transport = vi.fn();
    const t = bauen({ anbieter: erzeugeLiveAnbieter({ env: {}, konfig: { freigabe: true, monatsbudget: 10, avv: { status: "bestaetigt", datum: "2026-01-01" } }, transport }) });
    expect((await t.frage("leitung")).modell.status).toBe("nicht_verfuegbar");
    expect(transport).not.toHaveBeenCalled();
  });
  it("TARIFE_2027 mit budgetMikroEuro === null (BE-02 offen): kein Aufruf, Hilfe bleibt „nicht verfügbar“", async () => {
    const { TARIFE_2027 } = await import("../server/lib/intelligence/credits-vorgaben.mjs");
    expect(TARIFE_2027.assist.budgetMikroEuro).toBeNull();
    const transport = vi.fn(async () => ({ status: 200, daten: { ausgabe: { text: "darf nicht" } } }));
    const live = erzeugeLiveAnbieter({ env: ENV_OK, konfig: { freigabe: true, monatsbudget: 10, avv: { status: "bestaetigt", datum: "2026-01-01" } }, transport, jetzt: () => Date.UTC(2026, 11, 16) });
    /* Ohne internes Tages-Kostendach startet das Gateway mit offenem Live-Adapter nicht einmal. */
    expect(() => bauen({
      anbieter: live,
      extra: {
        limits: testLimits({
          tarifFuer: () => null,
          grenzenFuer: () => ({ credits: TARIFE_2027.assist.credits, budgetMikroEuro: TARIFE_2027.assist.budgetMikroEuro }),
          gesamtTagesCredits: 1000,
          gesamtHartTagesCredits: 2000,
        }),
      },
    })).toThrow();
    /* Selbst mit gesetztem Tages-Kostendach sperrt budgetMikroEuro === null mit KI_KONTINGENT (0 Transportaufrufe). */
    const t = bauen({
      anbieter: live,
      extra: {
        limits: testLimits({
          tarifFuer: () => null,
          grenzenFuer: () => ({ credits: TARIFE_2027.assist.credits, budgetMikroEuro: TARIFE_2027.assist.budgetMikroEuro }),
          gesamtTagesCredits: 1000,
          gesamtHartTagesCredits: 2000,
          gesamtHartTagesKostenMikroEuro: 1_000_000,
        }),
      },
    });
    const r = await t.frage("leitung");
    expect(r.modell).toEqual({ status: "nicht_verfuegbar", text: "nicht verfügbar" });
    expect(r.passagen.length).toBeGreaterThan(0);
    expect(transport).not.toHaveBeenCalled();
    expect(await code(t.e.gateway.ausfuehren(S.leitung, { funktion: "F9", eingabe: { fremdtext: ["Frage: x"] } }))).toBe("KI_KONTINGENT");
  });
});
