/* ==========================================================================
   W31-09 — 54-F10 P-02-Diagnostik, Enum-Untergründe (p02Gruende) &
   Abwärtskompatibilität ohne Abschwächung des Halluzinationsschutzes.
   Rein synthetische Daten, 0 Netzaufrufe.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { ausgabePruefen, P02_GRUENDE } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { GEMINI_SYSTEM_ANWEISUNG } from "../server/lib/intelligence/transport/http-transport.mjs";
import { erzeugeAudit, ereignisBereinigen } from "../server/lib/intelligence/gateway/audit.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  VERSIONEN,
  ZR,
  S,
  betrieb,
  bestand,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
} from "./intelligence-gateway-fixture.mjs";

vi.setConfig({ testTimeout: 30000 });

const SPERR = sperrlisteBilden(bestand().mandanten[0], { raum: "raum-a" });
const PAKET_MIX = {
  schemaVersion: "1.0",
  funktion: "F2",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [
    { id: "f.0", feld: "ruhezeit.ist", art: "zahl", wert: 660, einheit: "min", alias: "P_BCDFGHJK", datum: "2026-11-04" },
    { id: "f.1", feld: "konto.saldo", art: "zahl", wert: -3.5, einheit: "h", alias: "P_BCDFGHJK" },
    { id: "f.2", feld: "dienstart.beginn", art: "zeit", wert: "06:00", ref: "D_LMNPQRST" },
    { id: "f.3", feld: "besetzung.ist", art: "zahl", wert: 4, alias: "P_BCDFGHJK" },
    { id: "f.4", feld: "einheit.pool", art: "wahr", wert: false, alias: "E_HQWQRVMP" },
  ],
};
const KAT = { erklaere: { parameter: ["wert", "ziel"] } };
const pr = (ausgabe, paket = PAKET_MIX, o = {}) =>
  ausgabePruefen({ ausgabe, paket, bausteinKatalog: KAT, sperrliste: SPERR, ...o });

const F10_PAKET = {
  schemaVersion: "1.0",
  funktion: "F10",
  versionen: { schema: "1.0", positivliste: "1.0", engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
  zeitraum: { von: "2026-12-31", bis: "2027-01-27" },
  fakten: [
    { id: "f.0", feld: "einheit.pool", art: "wahr", wert: false, alias: "E_HQWQRVMP" },
    { id: "f.1", feld: "einheit.vorhanden", art: "wahr", wert: true, alias: "E_HQWQRVMP" },
    { id: "f.2", feld: "kennzahl.wert", art: "zahl", wert: 140.8, ref: "kapazitaetStunden" },
    { id: "f.3", feld: "kennzahl.wert", art: "zahl", wert: 0, ref: "qualOhneReserve" },
  ],
};

describe("W31-09: P02_GRUENDE Enum-Diagnostik in pruefer.mjs", () => {
  it("liefert für jeden der 12 P-02-Untergründe exakt den passenden Enum-Wert und hält codes auf ['P-02']", () => {
    const faelle = [
      ["zahl_fehlt", { text: "Wert 999." }],
      ["zahl_fehlt", { bausteine: [{ id: "erklaere", parameter: [{ name: "wert", wert: 999 }] }] }],
      ["zahl_fehlt", { text: "1/2 Stunde." }],
      ["zahl_fehlt", { text: "1.000 Minuten." }],
      ["zahl_fehlt", { text: "Wert １２." }],
      ["vorzeichen", { text: "konto.saldo 3,5 Stunden." }],
      ["vorzeichen", { text: "Ruhezeit -660 Minuten." }],
      ["einheit", { text: "ruhezeit.ist 660 Stunden." }],
      ["einheit", { text: "besetzung.ist 4 Sekunden." }],
      ["einheit", { text: "660min" }],
      ["feldbindung", { text: "Alter 660." }],
      ["richtung", { text: "4 Überstunden." }],
      ["vorzeichenwort", { text: "Defizit liegt vor." }],
      ["bool", { text: "einheit.pool: true." }],
      ["datum", { text: "Am 2026-12-24." }],
      ["datum", { text: "Am 24.12.2026." }],
      ["datum", { text: "Monat 2025-07." }],
      ["zeit", { text: "Beginn 07:00." }],
      ["alias", { text: "Siehe unbekannt_schluessel." }],
      ["alias", { text: "Siehe fremdCamel." }],
      ["alias", { text: "Stufe V2." }],
      ["zahlwort", { text: "Es fehlen zwei Personen." }],
      ["zahlwort", { text: "Schicht II beginnt." }],
      ["zahlwort", { text: "Einmal pro Woche." }],
      ["unbekannt", { bausteine: [{ id: "erklaere", parameter: [{ name: "wert", wert: "frei_erfunden" }] }] }],
      ["unbekannt", { text: "foo.123" }],
    ];
    const gesehene = new Set();
    for (const [grund, ausgabe] of faelle) {
      const r = pr(ausgabe);
      expect(r.ok, JSON.stringify(ausgabe)).toBe(false);
      expect(r.codes, JSON.stringify(ausgabe)).toEqual(["P-02"]);
      expect(r.ursachen, JSON.stringify(ausgabe)).toContain(grund);
      for (const u of r.ursachen) {
        expect(P02_GRUENDE).toContain(u);
        gesehene.add(u);
      }
      // Keine Rohtexte, Zahlenwerte oder Aliase im Feld ursachen
      expect(JSON.stringify(r.ursachen)).not.toMatch(/999|660|12|2026|07:00|P_|D_|E_|Defizit|Sekunden|Alter/);
    }
    expect([...gesehene].sort()).toEqual([...P02_GRUENDE].sort());
  });

  it("lässt ok:true sowie Nicht-P-02-Ablehnungen (P-01, P-03, P-04, P-05, P-06, P-07, P-08, P-09) ohne Feld ursachen", () => {
    const okErg = pr({ text: "Beginn 06:00." });
    expect(okErg.ok).toBe(true);
    expect("ursachen" in okErg).toBe(false);

    const nichtP02 = [
      ["P-01", null],
      ["P-03", { text: "P_BCDFGHJK ist krank." }],
      ["P-04", { text: "P_ZZZZZZZZ ist betroffen." }],
      ["P-05", { text: "<script>alert(1)</script>" }],
      ["P-06", { text: "Anna Weberknecht" }],
      ["P-07", { bausteine: [{ id: "unbekannt" }] }],
      ["P-08", { text: "   " }],
      ["P-09", { text: "{x}" }],
    ];
    for (const [code, ausgabe] of nichtP02) {
      const r = pr(ausgabe);
      expect(r.ok, code).toBe(false);
      expect(r.codes, code).toContain(code);
      expect(r.ursachen, code).toBeUndefined();
    }
  });
});

describe("W31-09: audit.mjs p02Gruende-Weißliste & gateway.mjs ki.stufe", () => {
  const T0 = Date.UTC(2026, 11, 31, 10, 0, 0);

  it("lässt alle 12 P02_GRUENDE-Enum-Werte durch, friert eine Kopie ein und verwirft fremde/PII-/zu lange Werte", () => {
    const liste = [...P02_GRUENDE];
    const ok = ereignisBereinigen({
      art: "ki.stufe",
      funktion: "F10",
      ergebnis: "KI_PRUEFER",
      codes: ["P-02"],
      p02Gruende: liste,
    }, T0);
    expect(ok.p02Gruende).toEqual(liste);
    expect(ok.p02Gruende).not.toBe(liste);
    expect(Object.isFrozen(ok.p02Gruende)).toBe(true);
    expect(ok.verworfen).toBeUndefined();

    for (const schlecht of [
      ["Anna Weberknecht"],
      ["999"],
      ["kapazitaetStunden: 140.8"],
      ["__proto__"],
      [...P02_GRUENDE, "zahl_fehlt"],
      "einheit",
      [123],
      [null],
    ]) {
      const b = ereignisBereinigen({ art: "ki.stufe", codes: ["P-02"], p02Gruende: schlecht }, T0);
      expect(b.p02Gruende, JSON.stringify(schlecht)).toBeUndefined();
      expect(b.verworfen, JSON.stringify(schlecht)).toBe(1);
    }
  });

  it("gateway.mjs meldet p02Gruende im ki.stufe-Ereignis ohne Rohtext/PII bei P-02 und lässt es bei ok / Nicht-P-02 weg", async () => {
    const bauen = (antwortText) => {
      const ereignisse = [];
      const b = betrieb();
      b.einheiten = [{ id: "e1", name: "Station Eins" }];
      const anbieter = erzeugeAttrappe({ modus: "skript", skript: () => ({ text: antwortText }) });
      const limits = testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000, parallelJeBetrieb: 5 });
      const gw = erzeugeGateway({
        ...KOSTEN_TEST,
        anbieter,
        ladeBestand: () => bestand(b),
        schluesselbund: schluesselbundTest(),
        registry: registryTest(),
        versionen: VERSIONEN,
        limits,
        audit: erzeugeAudit({ senke: (e) => ereignisse.push(e) }),
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        betriebAktiv: () => true,
        funktionenFreigegeben: ["F10"],
        faktenquelle: () => [
          { feld: "einheit.pool", wert: false, einheit: "e1" },
          { feld: "einheit.vorhanden", wert: true, einheit: "e1" },
          { feld: "kennzahl.wert", ref: "kapazitaetStunden", wert: 140.8 },
          { feld: "kennzahl.wert", ref: "qualOhneReserve", wert: 0 },
        ],
      });
      return { gw, ereignisse };
    };

    // P-02-Ablehnung (len 68, hasCommaSep: true, hasColon: false, hasBoolPair: false)
    const p02Text = "kapazitaetStunden beträgt 140,8 h, qualOhneReserve beträgt 0, keine.";
    expect(p02Text.length).toBe(68);
    const tFail = bauen(p02Text);
    const rFail = await tFail.gw.ausfuehren(S.leitung, { funktion: "F10", eingabe: { zeitraum: ZR } });
    expect(rFail.rueckfall.code).toBe("KI_PRUEFER");
    const stufenFail = tFail.ereignisse.filter((e) => e.art === "ki.stufe");
    expect(stufenFail.length).toBeGreaterThan(0);
    for (const e of stufenFail) {
      expect(e.ergebnis).toBe("KI_PRUEFER");
      expect(e.codes).toEqual(["P-02"]);
      expect(e.p02Gruende).toEqual(["einheit"]);
      expect(e.verworfen).toBeUndefined();
      expect(JSON.stringify(e)).not.toMatch(/140|kapazitaet|qualOhneReserve|keine/);
    }

    // Erfolg: kein p02Gruende, kein verworfen
    const tOk = bauen("kapazitaetStunden beträgt 140,8 h, qualOhneReserve beträgt 0.");
    const rOk = await tOk.gw.ausfuehren(S.leitung, { funktion: "F10", eingabe: { zeitraum: ZR } });
    expect(rOk.status).toBe("fertig");
    const stufeOk = tOk.ereignisse.find((e) => e.art === "ki.stufe");
    expect(stufeOk.ergebnis).toBe("ok");
    expect(stufeOk.p02Gruende).toBeUndefined();

    // Nicht-P-02 (P-03): kein p02Gruende
    const tP03 = bauen("krank");
    const rP03 = await tP03.gw.ausfuehren(S.leitung, { funktion: "F10", eingabe: { zeitraum: ZR } });
    expect(rP03.rueckfall.code).toBe("KI_PRUEFER");
    const stufeP03 = tP03.ereignisse.find((e) => e.art === "ki.stufe");
    expect(stufeP03.codes).toEqual(["P-03"]);
    expect(stufeP03.p02Gruende).toBeUndefined();
  });
});

describe("W31-09: 54-F10 Diagnose-Matrix (len ≈ 68, hasCommaSep: true, keine blinde Lockerung)", () => {
  it("erlaubt belegte Komma-Listen mit Paketeinheit/Feldnamen", () => {
    for (const okText of [
      "kapazitaetStunden beträgt 140,8, qualOhneReserve beträgt 0.",
      "kapazitaetStunden beträgt 140,8 h, qualOhneReserve beträgt 0.",
      "kapazitaetStunden beträgt 140,8 Stunden, qualOhneReserve beträgt 0.",
      "qualOhneReserve beträgt 0, kapazitaetStunden beträgt 140,8 Stunden.",
      "kapazitaetStunden beträgt 140,8 h. qualOhneReserve beträgt 0.",
      "kapazitaetStunden betragen 140,8 h. qualOhneReserve beträgt 0.",
      "kapazitaetStunden betragen 140,8, qualOhneReserve beträgt 0.",
      "qualOhneReserve beträgt 0, kapazitaetStunden betragen 140,8 h.",
    ]) {
      expect(ausgabePruefen({ ausgabe: { text: okText }, paket: F10_PAKET, sperrliste: SPERR }).ok, okText).toBe(true);
    }
    expect(GEMINI_SYSTEM_ANWEISUNG).toContain("Punkt oder Semikolon");
    expect(GEMINI_SYSTEM_ANWEISUNG).toContain("qualOhneReserve");
    expect(GEMINI_SYSTEM_ANWEISUNG).toContain("unterbesetzt");
  });

  it("klassifiziert wahrscheinliche 54-F10 P-02-Kandidaten präzise und blockiert Komma-Einheiten-Bypässe weiter", () => {
    const kandidaten = [
      ["einheit", "kapazitaetStunden beträgt 140,8 h, qualOhneReserve beträgt 0, keine."],
      ["einheit", "kapazitaetStunden beträgt 140,8, qualOhneReserve beträgt 0, einheit."],
      ["einheit", "kapazitaetStunden beträgt 140,8, qualOhneReserve beträgt 0, einheit.pool ist nein."],
      ["einheit", "kapazitaetStunden beträgt 140,8, qualOhneReserve liegt bei 0."],
      ["einheit", "qualOhneReserve beträgt 0 Stunden."],
      ["einheit", "qualOhneReserve beträgt 0 Dienste."],
      ["einheit", "qualOhneReserve beträgt 0, kein Pool."],
      ["feldbindung", "Die Kapazität beträgt 140,8, qualOhneReserve beträgt 0."],
      ["feldbindung", "Die Kapazität betragen 140,8."],
      ["feldbindung", "Es betragen 140,8."],
      ["einheit", "140,8, Euro."],
      ["einheit", "0, Sekunden."],
      ["bool", "kapazitaetStunden: 140.8, qualOhneReserve: 0, einheit.pool: true."],
      ["bool", "einheit.pool betragen true."],
      ["vorzeichenwort", "kapazitaetStunden beträgt 140,8, qualOhneReserve beträgt 0, positiv."],
    ];
    for (const [grund, t] of kandidaten) {
      const r = ausgabePruefen({ ausgabe: { text: t }, paket: F10_PAKET, sperrliste: SPERR });
      expect(r.ok, t).toBe(false);
      expect(r.codes, t).toEqual(["P-02"]);
      expect(r.ursachen, t).toContain(grund);
    }
  });
});
