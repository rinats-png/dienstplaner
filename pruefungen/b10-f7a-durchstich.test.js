/* ==========================================================================
   W-OP-40 (B-10 AP-2: WP-I19 / FB4-02) — F7A-Durchstich
   altplan-tabelle + altplan-maskierung + altplan

   Rein deterministisch, ohne Modell, ohne Netz, ohne bezahlte APIs, nur
   erfundene Daten und festes `heute`. Prüft:
     1. Titelzeilen vor einer versetzten Kopfzeile (kopf.zeile > 0, Grenze
        kopfSuche: 10) geben niemals Klarnamen oder Rohdaten weiter.
     2. Kopfzeilen-Parität & Fail-Closed gegenüber altplan-tabelle.mjs
        (doppelte Tagesspalten, Matrix ohne Jahr, mehrdeutige frühere Zeile).
     3. Sparse / unterschiedlich lange Datenzeilen und Löcher im äußeren
        Tabellen-Array (fail-closed KI_EINGABE vs. sichere leere Zellen).
     4. Gemischte und feindliche Parser-Zellobjekte in f7aWertMaskieren
        (Strings, Zahlen, Booleans, Dates, Symbole, BigInt, Funktionen,
        Fehler-/Datumszellen, nicht-string `text`, werfende/wechselnde Getter).
     5. Gemeinsamer Durchstich altplanZeilenAusTabelle -> altplanVorschau +
        altplanTabelleMaskieren auf identischer Rohtabelle (Liste, Matrix,
        Negativfälle) sowie unveränderte Hart-Sperren.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { altplanZeilenAusTabelle } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import {
  altplanTabelleMaskieren,
  f7aWertMaskieren,
  F7A_MASKIERUNG_GRENZEN,
} from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { KI_PORT_AUS } from "../server/lib/import/ki-schnittstelle.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const HEUTE = "2026-11-02";
const AN = { prozess: () => "an", laufzeit: () => "an" };

const P = (id, vn, nn, pnr) => ({
  id,
  vorname: vn,
  nachname: nn,
  personalnummer: pnr,
  rolle: "mitarbeiter",
  bereich: "e1",
  wochenstunden: 38,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const betrieb = () => ({
  id: "m1",
  name: "Testheim Sonnenblick",
  einheiten: [{ id: "e1", name: "Station Nord" }],
  standorte: [],
  bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  qualifikationen: [],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  personen: [
    { ...P("l1", "Lena", "Brandt", "100000"), rolle: "leitung" },
    P("a1", "Anna", "Albrecht", "100001"),
    P("a2", "Berta", "Bunt", "100002"),
  ],
  abweichungen: {},
  abwesenheiten: [],
  krankmeldungen: [],
  notizen: {},
});

const sperrliste = sperrlisteBilden(betrieb(), { raum: "raum-f7a-durchstich" });
const leereSperrliste = sperrlisteBilden(
  { id: "m0", name: "Leer", personen: [], einheiten: [], standorte: [], qualifikationen: [] },
  { raum: "raum-leer" },
);

const vorschau = (zeilen) => altplanVorschau({
  sitzung: S.leitung,
  anfrage: { zeilen },
  heute: HEUTE,
  ladeBestand: async () => bestand(betrieb()),
  schalter: AN,
  funktionenFreigegeben: ["F7A"],
});

describe("1. Titelzeilen vor versetzter Kopfzeile (kopf.zeile > 0, kopfSuche: 10)", () => {
  it("lässt Titelzeilen mit Klarnamen, Personalnummern, Gesundheitsbegriffen und Überbreite vor einer Listen-Kopfzeile niemals durch", () => {
    const tabelle = [
      ["Dienstplan Erika Musterfrau", "Station Nord", "4711", "Krankmeldung", "Dr. Weber"],
      ["Export für Hans Schmidt", "01.02.1990", "Vertretung", "privat", "Notiz geheim"],
      ["Personalnummer", "Datum", "Kürzel"],
      ["100001", "04.11.2026", "F"],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, proben: 3 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("liste");
    expect(r.freischaltungGesperrt).toBe(true);
    expect(r.paket.spalten.map((s) => [s.ueberschrift, s.art, s.personenSpalte, s.proben])).toEqual([
      ["Personalnummer", "feldname", true, []],
      ["Datum", "feldname", false, ["9.9.9"]],
      ["Kuerzel", "feldname", false, ["A"]],
      ["Spalte 4", "platzhalter", false, []],
      ["Spalte 5", "platzhalter", false, []],
    ]);
    expect(JSON.stringify(r)).not.toMatch(/Erika|Musterfrau|Station|Nord|4711|Krankmeldung|Weber|Hans|Schmidt|01\.02\.1990|Vertretung|privat|Notiz|geheim|04\.11\.2026/i);
  });

  it("verarbeitet die Kopfzeile bei kopfSuche (Index 9) und laesst sie ab Index 10 unberuecksichtigt", () => {
    const titel = Array.from({ length: F7A_MASKIERUNG_GRENZEN.kopfSuche - 1 }, (_, i) => [
      `Titelzeile ${i + 1} Klara Klarname`,
      "Personalnummer 998877",
    ]);
    const nochDrin = [...titel, ["Personalnummer", "04.11.", "05.11."], ["100001", "F", "S"]];
    expect(altplanZeilenAusTabelle(nochDrin, { jahr: 2026 }).status).toBe("ok");
    const mDrin = altplanTabelleMaskieren({ tabelle: nochDrin, sperrliste: leereSperrliste, jahr: 2026, proben: 2 });
    expect(mDrin.ok).toBe(true);
    expect(mDrin.aufbau).toBe("matrix");
    expect(mDrin.paket.spalten.map((s) => s.ueberschrift)).toEqual(["Personalnummer", "Tag 1", "Tag 2"]);
    expect(JSON.stringify(mDrin)).not.toMatch(/Klara|Klarname|998877|Titelzeile|04\.11|05\.11/i);

    const zuTief = [
      ...titel,
      ["Zehnte Titelzeile Otto Neumann", "schwanger"],
      ["Personalnummer", "04.11.", "05.11."],
      ["100001", "F", "S"],
    ];
    expect(altplanZeilenAusTabelle(zuTief, { jahr: 2026 })).toEqual({ status: "nicht_erkannt", grund: "kopf" });
    const mTief = altplanTabelleMaskieren({ tabelle: zuTief, sperrliste: leereSperrliste, jahr: 2026, proben: 2 });
    expect(mTief.ok).toBe(true);
    expect(mTief.aufbau).toBe("unbekannt");
    expect(mTief.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
    expect(JSON.stringify(mTief)).not.toMatch(/Klara|Klarname|998877|Otto|Neumann|schwanger|04\.11|05\.11/i);
  });

  it("lässt mit kopfzeile:false weder Titelzeilen noch Kopf- oder Datenzeilen durch", () => {
    const tabelle = [
      ["Dienstplan Erika Musterfrau"],
      ["Personalnummer", "Datum", "Kürzel"],
      ["100001", "04.11.2026", "F"],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste, kopfzeile: false, proben: 3 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("unbekannt");
    expect(r.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/Erika|Musterfrau|100001|04\.11\.2026/i);
  });
});

describe("2. Kopfzeilen-Parität und Fail-Closed gegenüber altplan-tabelle.mjs", () => {
  it("weist doppelte Tagesspalten (auch in gemischtem Format DE/ISO) als unbekannt ohne Proben ab", () => {
    const tabelle = [
      ["Name", "04.11.2026", "2026-11-04"],
      ["Erika Musterfrau", "F", "S"],
    ];
    expect(altplanZeilenAusTabelle(tabelle)).toEqual({ status: "nicht_erkannt", grund: "spalten_mehrdeutig" });
    const m = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, proben: 3 });
    expect(m.ok).toBe(true);
    expect(m.aufbau).toBe("unbekannt");
    expect(m.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
    expect(JSON.stringify(m)).not.toMatch(/Erika|Musterfrau|04\.11|2026-11-04/i);
  });

  it("weist Matrix-Kopfzeile mit gemischten Tagesspalten ohne Jahr als unbekannt ohne Proben ab", () => {
    const tabelle = [
      ["Name", "04.11.", "05.11.2026"],
      ["Erika Musterfrau", "F", "S"],
    ];
    expect(altplanZeilenAusTabelle(tabelle)).toEqual({ status: "nicht_erkannt", grund: "jahr_fehlt" });
    const m = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, proben: 3 });
    expect(m.ok).toBe(true);
    expect(m.aufbau).toBe("unbekannt");
    expect(m.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
  });

  it("fällt nach einer mehrdeutigen früheren Kopfzeile nicht still auf eine spätere Zeile zurück", () => {
    const doppelFeld = [
      ["Name", "Datum", "Dienst", "Schicht"],
      ["Personalnummer", "Datum", "Kürzel"],
      ["100001", "04.11.2026", "F"],
    ];
    expect(altplanZeilenAusTabelle(doppelFeld)).toEqual({ status: "nicht_erkannt", grund: "spalten_mehrdeutig" });
    const mDoppel = altplanTabelleMaskieren({ tabelle: doppelFeld, sperrliste: leereSperrliste, proben: 3 });
    expect(mDoppel.ok).toBe(true);
    expect(mDoppel.aufbau).toBe("unbekannt");
    expect(mDoppel.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);

    const ohneJahrVorher = [
      ["Name", "04.11.", "05.11."],
      ["Name", "04.11.2026", "05.11.2026"],
      ["Anna Alt", "F", "S"],
    ];
    expect(altplanZeilenAusTabelle(ohneJahrVorher)).toEqual({ status: "nicht_erkannt", grund: "jahr_fehlt" });
    const mJahr = altplanTabelleMaskieren({ tabelle: ohneJahrVorher, sperrliste: leereSperrliste, proben: 3 });
    expect(mJahr.ok).toBe(true);
    expect(mJahr.aufbau).toBe("unbekannt");
    expect(mJahr.paket.spalten.every((s) => s.art === "platzhalter" && s.proben.length === 0)).toBe(true);
  });

  it("liest Zellen einer erkannten Kopfzeile nicht doppelt (kein TOCTOU bei zustandsbehaftetem Getter)", () => {
    let aufrufe = 0;
    const kopf = ["Personalnummer", "Datum"];
    Object.defineProperty(kopf, 2, {
      enumerable: true,
      get() {
        aufrufe += 1;
        return aufrufe === 1 ? "Kürzel" : "Erika Musterfrau";
      },
    });
    const tabelle = [kopf, ["100001", "04.11.2026", "F"]];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste: leereSperrliste, proben: 2 });
    expect(aufrufe).toBe(1);
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("liste");
    expect(r.paket.spalten.map((s) => s.ueberschrift)).toEqual(["Personalnummer", "Datum", "Kuerzel"]);
  });
});

describe("3. Sparse und unterschiedlich lange Zeilen", () => {
  it("verarbeitet kürzere, längere und spärliche Datenzeilen (Zell-Löcher, undefined) ohne Absturz und ohne Leck", () => {
    const mitLoch = new Array(5);
    mitLoch[0] = "100002";
    mitLoch[2] = "S2";
    mitLoch[4] = "Geheimnotiz Erika";

    const leerSparse = new Array(4);
    const tabelle = [
      ["Personalnummer", "Datum", "Kürzel", "Beginn"],
      ["100001", "04.11.2026"],
      mitLoch,
      ["100001", undefined, "F", "06:00"],
      leerSparse,
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste, proben: 3 });
    expect(r.ok).toBe(true);
    expect(r.aufbau).toBe("liste");
    expect(r.paket.spalten.map((s) => [s.ueberschrift, s.proben])).toEqual([
      ["Personalnummer", []],
      ["Datum", ["9.9.9"]],
      ["Kuerzel", ["A9", "A"]],
      ["Beginn", ["9:9"]],
      ["Spalte 5", []],
    ]);
    expect(JSON.stringify(r)).not.toMatch(/100001|100002|Geheimnotiz|Erika|04\.11\.2026|06:00/i);
  });

  it("lehnt Löcher im äußeren Tabellen-Array fail-closed als KI_EINGABE ab (auch bei proben:0 und kopfzeile:false)", () => {
    const lochDaten = new Array(3);
    lochDaten[0] = ["Personalnummer", "Datum", "Kürzel"];
    lochDaten[2] = ["100001", "04.11.2026", "F"];

    const lochVorKopf = new Array(3);
    lochVorKopf[1] = ["Personalnummer", "Datum", "Kürzel"];
    lochVorKopf[2] = ["100001", "04.11.2026", "F"];

    for (const tab of [lochDaten, lochVorKopf]) {
      for (const opt of [{ proben: 0 }, { proben: 3 }, { kopfzeile: false, proben: 0 }]) {
        expect(altplanTabelleMaskieren({ tabelle: tab, sperrliste, ...opt })).toMatchObject({
          ok: false,
          code: "KI_EINGABE",
          maskiert: false,
          freischaltungGesperrt: true,
        });
      }
    }
  });
});

describe("4. Gemischte und feindliche Parser-Zellobjekte in f7aWertMaskieren", () => {
  it("maskiert nur zulässige Primitiv- und Datumszellwerte und verwirft Symbole, Dates, Booleans, Fehlerzellen, Funktionen und fremde Objekte", () => {
    expect(f7aWertMaskieren("06:00")).toBe("9:9");
    expect(f7aWertMaskieren(0)).toBe("9");
    expect(f7aWertMaskieren(-12.5)).toBe("-9.9");
    expect(f7aWertMaskieren(Number.NaN)).toBe("");
    expect(f7aWertMaskieren(Number.POSITIVE_INFINITY)).toBe("");
    expect(f7aWertMaskieren(Number.NEGATIVE_INFINITY)).toBe("");
    expect(f7aWertMaskieren(true)).toBe("");
    expect(f7aWertMaskieren(false)).toBe("");
    expect(f7aWertMaskieren(null)).toBe("");
    expect(f7aWertMaskieren(undefined)).toBe("");
    expect(f7aWertMaskieren(new Date("2026-11-04T00:00:00Z"))).toBe("");
    expect(f7aWertMaskieren(Symbol("Musterfrau"))).toBe("");
    expect(f7aWertMaskieren(123456n)).toBe("");
    expect(f7aWertMaskieren(() => "Musterfrau")).toBe("");
    expect(f7aWertMaskieren(["Musterfrau"])).toBe("");
    expect(f7aWertMaskieren({ typ: "fehler", text: "#WERT!" })).toBe("");
    expect(f7aWertMaskieren({ typ: "datum", roh: 46330, text: "04.11.2026" })).toBe("9.9.9");
    expect(f7aWertMaskieren({ typ: "datum", roh: 46330, text: undefined })).toBe("");
    expect(f7aWertMaskieren({ typ: "datum", roh: 46330, text: 46330 })).toBe("");
    expect(f7aWertMaskieren({ typ: "datum", text: Symbol("Musterfrau") })).toBe("");
    expect(f7aWertMaskieren({ typ: "datum", text: { toString: () => "Musterfrau" } })).toBe("");
    expect(f7aWertMaskieren({ typ: "datum", text: ["Musterfrau"] })).toBe("");
  });

  it("fängt werfende und zustandswechselnde Getter in f7aWertMaskieren fail-closed ab", () => {
    const wirftTyp = { get typ() { throw new Error("boom-typ"); } };
    const wirftText = { typ: "datum", get text() { throw new Error("boom-text"); } };
    let reads = 0;
    const kipptText = {
      typ: "datum",
      get text() {
        reads += 1;
        return reads === 1 ? "04.11.2026" : Symbol("geheim");
      },
    };
    expect(f7aWertMaskieren(wirftTyp)).toBe("");
    expect(f7aWertMaskieren(wirftText)).toBe("");
    expect(f7aWertMaskieren(kipptText)).toBe("9.9.9");
    expect(reads).toBe(1);
  });

  it("verarbeitet gemischte Parser-Zelltypen in einer Datenspalte ohne Leck", () => {
    const tabelle = [
      ["Personalnummer", "Datum", "Kürzel"],
      ["100001", "04.11.2026", { typ: "fehler", text: "#BEZUG!" }],
      ["100001", { typ: "datum", roh: 46331, text: "05.11.2026" }, true],
      ["100002", new Date("2026-11-06T00:00:00Z"), Symbol("Geheimkuerzel")],
      ["100002", "07.11.2026", { typ: "datum", text: "07.11.2026" }],
      ["100002", "08.11.2026", 42],
    ];
    const r = altplanTabelleMaskieren({ tabelle, sperrliste, proben: 3 });
    expect(r.ok).toBe(true);
    expect(r.paket.spalten[2].proben).toEqual(["9.9.9", "9"]);
    expect(JSON.stringify(r)).not.toMatch(/BEZUG|Geheimkuerzel|Symbol|Anna|Albrecht|Berta|Bunt|100001|100002/i);
  });
});

describe("5. Gemeinsamer Durchstich altplanZeilenAusTabelle -> altplanVorschau + altplanTabelleMaskieren", () => {
  it("Listentabelle mit Titelzeile, Excel-Datum, kurzer Zeile, Abwesenheit und unbekanntem Kürzel", async () => {
    const rohtabelle = [
      ["Dienstplan Anna Albrecht — Station Nord", "vertraulich", "Krankmeldung"],
      ["Persnr", "Datum", "Dienst", "Von", "Bis"],
      [100001, { typ: "datum", roh: 46330, text: "04.11.2026" }, "F", "6:00", "14:00"],
      ["100002", "05.11.2026", "QQ"],
      ["100001", "06.11.2026", "Urlaub"],
      ["100002", "07.11.2026"],
    ];

    const gelesen = altplanZeilenAusTabelle(rohtabelle);
    expect(gelesen.status).toBe("ok");
    expect(gelesen.aufbau).toBe("liste");
    expect(gelesen.herkunft).toEqual([{ zeile: 3 }, { zeile: 4 }, { zeile: 5 }, { zeile: 6 }]);

    const v = await vorschau(gelesen.zeilen);
    expect(v.funktion).toBe("F7A");
    expect(v.einstufung).toEqual({ sicher: [1, 4], bittePruefen: [], nichtErkannt: [2] });
    expect(v.abwesenheit).toMatchObject({ anzahl: 1 });
    expect(JSON.stringify(v)).not.toMatch(/Anna|Albrecht|Berta|Bunt|100001|100002|QQ|Urlaub|Krankmeldung|vertraulich/i);

    const m = altplanTabelleMaskieren({ tabelle: rohtabelle, sperrliste, proben: 3 });
    expect(m.ok).toBe(true);
    expect(m.aufbau).toBe(gelesen.aufbau);
    expect(m.maskiert).toBe(true);
    expect(m.freischaltungGesperrt).toBe(true);
    expect(m.paket.spalten.map((s) => [s.ueberschrift, s.art, s.proben])).toEqual([
      ["Persnr", "feldname", []],
      ["Datum", "feldname", ["9.9.9"]],
      ["Dienst", "feldname", ["A", "Aa"]],
      ["Von", "feldname", ["9:9"]],
      ["Bis", "feldname", ["9:9"]],
    ]);
    expect(JSON.stringify(m)).not.toMatch(/Anna|Albrecht|Berta|Bunt|100001|100002|QQ|Urlaub|Krankmeldung|vertraulich|04\.11\.2026/i);
  });

  it("Matrixtabelle mit Titelzeile, explizitem Jahr und Nachname/Vorname-Trennung", async () => {
    const rohtabelle = [
      ["Alt-Plan Miriam Brandt", "Station Nord"],
      ["Name", "04.11.", "05.11.", "06.11."],
      ["Albrecht, Anna", "F", null, "S"],
      ["Bunt, Berta", "S", "F"],
    ];

    const gelesen = altplanZeilenAusTabelle(rohtabelle, { jahr: 2026 });
    expect(gelesen.status).toBe("ok");
    expect(gelesen.aufbau).toBe("matrix");
    expect(gelesen.zeilen).toHaveLength(4);

    const v = await vorschau(gelesen.zeilen);
    expect(v.funktion).toBe("F7A");
    expect(v.einstufung).toEqual({ sicher: [], bittePruefen: [1, 2, 3, 4], nichtErkannt: [] });
    expect(JSON.stringify(v)).not.toMatch(/Miriam|Brandt|Anna|Albrecht|Berta|Bunt|100001|100002/i);

    const m = altplanTabelleMaskieren({ tabelle: rohtabelle, sperrliste, jahr: 2026, proben: 2 });
    expect(m.ok).toBe(true);
    expect(m.aufbau).toBe(gelesen.aufbau);
    expect(m.freischaltungGesperrt).toBe(true);
    expect(m.paket.spalten.map((s) => [s.ueberschrift, s.art])).toEqual([
      ["Name", "feldname"],
      ["Tag 1", "tagesspalte"],
      ["Tag 2", "tagesspalte"],
      ["Tag 3", "tagesspalte"],
    ]);
    expect(JSON.stringify(m)).not.toMatch(/Miriam|Brandt|Anna|Albrecht|Berta|Bunt|04\.11|05\.11|06\.11/i);
  });

  it("hält den externen Weg zu (KI_PORT_AUS); die Funktionssperre ist durch die Maskierungspflicht ersetzt", () => {
    expect(KI_PORT_AUS.status()).toEqual({ aktiv: false, grund: "schalter" });
    expect(FREISCHALTUNG_GESPERRT.F7A).toBeUndefined();
    expect(KI_GESPERRT.F7A).toBeUndefined();
  });
});
