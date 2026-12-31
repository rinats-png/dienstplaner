/* ==========================================================================
   W13B — Regressionsschutz für Altplanimport-Defekte #1–#8 (Wave 13 Audit)
   Rein synthetische Daten, kein Netz, keine echten KI-Aufrufe, ALTPLAN_UPLOAD_AN bleibt false.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  altplanZeilenAusTabelle,
  altplanStrukturAusTabelle,
  tabelleAusText,
  zelleAnalysieren,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { datumAusZelle } from "../server/lib/import/personen.mjs";
import { parseAltplanText } from "../server/lib/import/parser-kern.mjs";
import { norm as bezNorm, abwesend } from "../server/lib/bezeichnungen.mjs";
import { altplanTabelleAusText, altplanStelle } from "../src/lib/altplan-datei.js";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const mandantBasis = {
  id: "m-w13",
  name: "Klinik Test",
  einheiten: [{ id: "e1", name: "Station A" }],
  dienstarten: [
    { id: "dF", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, nacht: false },
    { id: "dS", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, nacht: false },
    { id: "dOP", kurz: "OP", name: "OP-Dienst", start: "07:00", ende: "15:00", pause: 30, nacht: false },
  ],
  personen: [
    { id: "p1", vorname: "Anna", nachname: "Müller", personalnummer: "1001", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", vorname: "Eva", nachname: "Schäfer", personalnummer: "1002", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abwesenheiten: [],
  abweichungen: {},
  einspruenge: [],
  qualifikationen: [],
  einstellungen: { maxFolge: 6, maxNachtFolge: 3 },
};

describe("W13B Altplanimport-Fixes #1–#8", () => {
  it("#1: altplanTabelleMaskieren verarbeitet ≥ 48 Spalten (50–93 Tage & transponiert) ohne 4000-Zeichen-Abbruch", () => {
    const sperrliste = sperrlisteBilden(mandantBasis, { raum: "w13-raum" });
    const tage93 = ["Personalnummer", ...Array.from({ length: 93 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 9, 1 + i));
      return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
    })];
    const m93 = altplanTabelleMaskieren({
      tabelle: [tage93, ["1001", ...Array.from({ length: 93 }, () => "F")]],
      sperrliste,
      proben: 0,
    });
    expect(m93.ok).toBe(true);
    expect(m93.aufbau).toBe("matrix");
    expect(m93.fremdtextBloecke.length).toBeGreaterThan(1);
    expect(m93.fremdtextBloecke.every((b) => b && typeof b.text === "string" && b.text.length <= 4000)).toBe(true);
    expect(m93.fremdtextBloecke.map((b) => b.text).join("")).toBe(JSON.stringify(m93.paket));
    expect(JSON.parse(m93.fremdtextBloecke.map((b) => b.text).join(""))).toEqual(m93.paket);
    expect(f7aPaketPruefen(JSON.stringify(m93.paket))).toBe(true);
    expect(m93.freischaltungGesperrt).toBe(true);

    // Grenze knapp über 4000 Zeichen (mit "Tag 12" Leerzeichen-Integrität im Round-Trip)
    const tage49 = ["Personalnummer", ...Array.from({ length: 49 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 9, 1 + i));
      return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
    })];
    const m49 = altplanTabelleMaskieren({
      tabelle: [tage49, ["1001", ...Array.from({ length: 49 }, () => "F")]],
      sperrliste,
      proben: 0,
    });
    expect(m49.ok).toBe(true);
    expect(JSON.stringify(m49.paket).length).toBeGreaterThan(4000);
    expect(m49.fremdtextBloecke.map((b) => b.text).join("")).toBe(JSON.stringify(m49.paket));
    expect(JSON.parse(m49.fremdtextBloecke.map((b) => b.text).join("")).spalten.some((s) => s.ueberschrift === "Tag 12")).toBe(true);

    const tr60 = altplanTabelleMaskieren({
      tabelle: [["Datum", ...Array.from({ length: 60 }, (_, i) => `P${i}`)], ["01.11.2026", ...Array.from({ length: 60 }, () => "F")]],
      sperrliste,
      proben: 0,
    });
    expect(tr60.ok).toBe(true);
    expect(tr60.fremdtextBloecke.length).toBeGreaterThan(1);
  });

  it("#3: Konfiguriertes Schichtkürzel OP hat Vorrang vor abwesend(); Krankenpfleger ausgenommen; (OP)-Personentag bleibt Art.-9-geschützt", async () => {
    expect(abwesend(bezNorm("Krankenpfleger"))).toBe(false);
    expect(abwesend(bezNorm("Gesundheits- und Krankenpflegerin"))).toBe(false);
    expect(abwesend(bezNorm("Krankenpfleger (krank)"))).toBe(true);
    expect(abwesend(bezNorm("OP"))).toBe(true);
    expect(abwesend(bezNorm("AU"))).toBe(true);
    expect(zelleAnalysieren("Krankenpfleger").zellZustand).toBe("dienst");
    expect(zelleAnalysieren("OP").zellZustand).toBe("abwesenheit");

    const sConf = altplanStrukturAusTabelle(
      [["Personalnummer", "01.11.2026", "02.11.2026"], ["1001", "OP", "OP/K"]],
      { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen },
    );
    expect(sConf.eintraege[0]).toMatchObject({ zellZustand: "dienst", dienstId: "dOP" });
    expect(sConf.eintraege[1]).toMatchObject({ zellZustand: "abwesenheit", hinweis: "Abwesenheit (Art nicht übernommen)" });

    const sUnconf = altplanStrukturAusTabelle(
      [["Personalnummer", "01.11.2026"], ["1001", "OP"]],
      { dienstarten: mandantBasis.dienstarten.filter((d) => d.kurz !== "OP"), personen: mandantBasis.personen },
    );
    expect(sUnconf.eintraege[0]).toMatchObject({ zellZustand: "abwesenheit" });

    const sTag = altplanStrukturAusTabelle(
      [["Name", "01.11.2026"], ["Müller, Anna (OP)", "F"]],
      { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen },
    );
    expect(sTag.eintraege[0].qualifikationHinweis).toMatchObject({ status: "ausgeschlossen", geschuetzterZusatzEntfernt: true });
    expect(JSON.stringify(sTag)).not.toContain("(OP)");

    const vConf = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "p1", bestand: "r-w13", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "1001", datum: "2026-11-01", kuerzel: "OP" }] },
      heute: "2026-10-25",
      ladeBestand: async () => ({ mandanten: [mandantBasis] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    });
    expect(vConf.zahlen.zugeordnet).toBe(1);
    expect(vConf.unterschied.zeilen[0].vorschlag).toBe("dOP");

    // Widersprüchliche Legende "OP = Operation" bei konfigurierter Dienstart OP → klaeren / legende_konflikt ohne Klartextleck
    const sOpKonfl = altplanStrukturAusTabelle(
      [
        ["Legende"],
        ["OP", "Operation"],
        ["Personalnummer", "01.11.2026"],
        ["1001", "OP"],
      ],
      { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen },
    );
    expect(sOpKonfl.status).toBe("klaeren");
    expect(sOpKonfl.eintraege[0].quelle).toMatchObject({ status: "klaeren", zuordnungsgrund: "legende_konflikt" });
    expect(sOpKonfl.eintraege[0].dienstId).toBeNull();
    expect(sOpKonfl.rueckfragen.some((f) => f.typ === "legende_konflikt")).toBe(true);
    expect(JSON.stringify(sOpKonfl)).not.toContain("Operation");
    expect(sOpKonfl.legende.eintraege[0]).toMatchObject({ kuerzel: null, normCode: null, rolle: "abwesenheit", bedeutung: "Abwesenheit (Art nicht übernommen)" });
    expect(JSON.stringify(sOpKonfl.legende)).not.toContain('"kuerzel":"OP"');
    expect(JSON.stringify(sOpKonfl.legende)).not.toContain('"normCode":"op"');
    expect(abwesend(bezNorm("Diagnose"))).toBe(true);
    expect(abwesend(bezNorm("Krankmeldung"))).toBe(true);
  });

  it("#4: \"Müller, Anna (FK, OP)\" wird nach Entfernen des Klammer-Tags sauber auf Nachname/Vorname gesplittet & abgeglichen", () => {
    const r = altplanStrukturAusTabelle(
      [["Name", "01.11.2026"], ["Müller, Anna (FK, OP)", "F"]],
      { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen },
    );
    expect(r.eintraege[0].personSchluessel).toBe("name:muller|anna");
    expect(r.eintraege[0].personAbgleich).toMatchObject({ art: "name", personId: "p1" });
    expect(r.eintraege[0].qualifikationHinweis).toMatchObject({
      marker: [{ code: "FK" }],
      geschuetzterZusatzEntfernt: true,
      bestaetigt: false,
    });
    expect(JSON.stringify(r)).not.toMatch(/(?:^|[^A-Za-z])OP(?:$|[^A-Za-z])/);
  });

  it("#6: tabelleAusText dekodiert UTF-16LE/BE-BOM korrekt und weist UTF-32 ab", () => {
    const le = Buffer.from("\uFEFFName\t01.11.2026\r\nMüller, Anna\tF\r\n", "utf16le");
    const rLe = tabelleAusText(le);
    expect(rLe).toMatchObject({ status: "ok", kodierung: "utf-16le", trenner: "\t" });
    expect(rLe.zeilen).toEqual([["Name", "01.11.2026"], ["Müller, Anna", "F"]]);

    const be = Buffer.alloc(le.length);
    for (let i = 0; i < le.length; i += 2) { be[i] = le[i + 1]; be[i + 1] = le[i]; }
    const rBe = tabelleAusText(be);
    expect(rBe).toMatchObject({ status: "ok", kodierung: "utf-16be", trenner: "\t" });
    expect(rBe.zeilen).toEqual([["Name", "01.11.2026"], ["Müller, Anna", "F"]]);

    const utf32 = Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
    expect(tabelleAusText(utf32)).toEqual({ status: "nicht_erkannt", grund: "zeichensatz_ungueltig" });
  });

  it("#7: Pipe-Trenner, Gesamt-Summenzeile, Kommasplit in Matrix, Wochentags-Unterzeile und altplanStelle-Kopfsuche 40", () => {
    const pipe = "Name|01.11.2026|02.11.2026\nMüller, Anna|F|S\n";
    expect(tabelleAusText(pipe)).toMatchObject({ status: "ok", trenner: "|", zeilen: [["Name", "01.11.2026", "02.11.2026"], ["Müller, Anna", "F", "S"]] });
    expect(altplanTabelleAusText(pipe)).toEqual({ tabelle: [["Name", "01.11.2026", "02.11.2026"], ["Müller, Anna", "F", "S"]] });

    const mitSumme = [["Name", "01.11.2026", "02.11.2026"], ["Anna Müller", "F", "S"], ["Gesamtbach", "F", "S"], ["Gesamt", "1", "1"]];
    const zSum = altplanZeilenAusTabelle(mitSumme);
    expect(zSum.zeilen.map((z) => z.name)).toEqual(["Anna Müller", "Anna Müller", "Gesamtbach", "Gesamtbach"]);
    expect(zSum.uebersprungen).toEqual([{ zeile: 4, grund: "summenzeile" }]);
    const sSum = altplanStrukturAusTabelle(mitSumme, { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen });
    expect(sSum.eintraege.some((e) => e.personSchluessel === "name:gesamtbach")).toBe(true);
    expect(sSum.eintraege.every((e) => e.personSchluessel !== "name:gesamt")).toBe(true);

    const zKomma = altplanZeilenAusTabelle([
      ["Personalnummer", "01.11.2026", "02.11.2026", "03.11.2026", "04.11.2026", "05.11.2026"],
      ["1001", "F, S", "7,5", "7,5h", "-7,5", "F, 7,5"],
    ]);
    expect(zKomma.zeilen).toEqual([
      { personalnummer: "1001", datum: "2026-11-01", kuerzel: "F" },
      { personalnummer: "1001", datum: "2026-11-01", kuerzel: "S" },
      { personalnummer: "1001", datum: "2026-11-02", kuerzel: "7,5" },
      { personalnummer: "1001", datum: "2026-11-03", kuerzel: "7,5h" },
      { personalnummer: "1001", datum: "2026-11-04", kuerzel: "-7,5" },
      { personalnummer: "1001", datum: "2026-11-05", kuerzel: "F" },
      { personalnummer: "1001", datum: "2026-11-05", kuerzel: "7,5" },
    ]);
    const sDez = altplanStrukturAusTabelle([["Personalnummer", "01.11.2026", "02.11.2026"], ["1001", "7,5", "7,5 Std"]], { dienstarten: mandantBasis.dienstarten, personen: mandantBasis.personen });
    expect(sDez.eintraege).toHaveLength(2);

    const wtText = parseAltplanText({ text: "Dienstplan\nName;01.11.2026;02.11.2026;03.11.2026\n;So;Mo;Di\nAnna;F;S;F\n" });
    expect(wtText.blaetter[0].zeilenRollen[2]).toBe("kopfzeile");
    expect(wtText.eintraege.some((e) => e.kuerzel === "So" || e.kuerzel === "Mo")).toBe(false);

    const nach12Leer = [...Array.from({ length: 12 }, () => []), ["Name", "01.11.2026"], ["Anna Müller", "F"]];
    expect(altplanStelle(nach12Leer, { zeile: 14, spalte: 2 })).toEqual({ person: "Anna Müller", datum: "01.11.2026" });
  });

  it("#8: Deutsche Monatsnamen mit 4-stelliger Jahreszahl in datumAusZelle & Tabellen; DD.MM.YY bleibt abgelehnt (E-2)", () => {
    expect(datumAusZelle("1. Nov. 2026")).toEqual({ wert: "2026-11-01" });
    expect(datumAusZelle("01. November 2026")).toEqual({ wert: "2026-11-01" });
    expect(datumAusZelle("1. Dez 2026")).toEqual({ wert: "2026-12-01" });
    expect(datumAusZelle("15. März 2026")).toEqual({ wert: "2026-03-15" });
    expect(datumAusZelle("15. Sept. 2026")).toEqual({ wert: "2026-09-15" });
    expect(datumAusZelle("31. Februar 2026").ungueltig).toBe(true);
    expect(datumAusZelle("01.11.26")).toEqual({ ungueltig: true, grund: "jahr-zweistellig" });
    expect(datumAusZelle("1. Nov. 26").ungueltig).toBe(true);

    const r = altplanZeilenAusTabelle([["Name", "1. Nov. 2026", "2. November 2026"], ["Anna Müller", "F", "S"]]);
    expect(r.status).toBe("ok");
    expect(r.zeilen.map((z) => z.datum)).toEqual(["2026-11-01", "2026-11-02"]);
  });

  it("W14 Follow-up #1/#3/#4: personVon (FK, OP), Umlaut-Wortgrenzen/Wochentags-Datenzeile, CSV-Trenner & deutsche Monatsnamen in altplanStelle", () => {
    // #1: altplanZeilenAusTabelle (normal & transponiert) entfernt (FK, OP) und trennt Nachname/Vorname
    const zNorm = altplanZeilenAusTabelle([["Name", "01.11.2026"], ["Müller, Anna (FK, OP)", "F"]]);
    expect(zNorm.status).toBe("ok");
    expect(zNorm.zeilen).toEqual([{ nachname: "Müller", vorname: "Anna", datum: "2026-11-01", kuerzel: "F" }]);
    expect(JSON.stringify(zNorm)).not.toMatch(/(?:^|[^A-Za-z])OP(?:$|[^A-Za-z])/);

    const zTrans = altplanZeilenAusTabelle([["Datum", "Müller, Anna (FK, OP)"], ["01.11.2026", "F"]]);
    expect(zTrans.status).toBe("ok");
    expect(zTrans.zeilen).toEqual([{ nachname: "Müller", vorname: "Anna", datum: "2026-11-01", kuerzel: "F" }]);
    expect(JSON.stringify(zTrans)).not.toMatch(/(?:^|[^A-Za-z])OP(?:$|[^A-Za-z])/);

    // #3a: ZEILE_SUMME_RE behandelt Umlaute als Wortzeichen, Summenzeilen bleiben erkannt
    const sumUml = parseAltplanText({
      text: "Name;01.11.2026;02.11.2026\nGesamtüber;F;S\nSollöhr;F;S\nIstärzte;F;S\nKöpfeö;F;S\nGesamtstunden;1;2\nGesamt;1;2\nGesamt-Std.;1;2\nÜbertrag;1;2\nSumme;2;2\n",
    });
    expect(sumUml.blaetter[0].zeilenRollen).toEqual([
      "kopfzeile",
      "daten",
      "daten",
      "daten",
      "daten",
      "summenzeile",
      "summenzeile",
      "summenzeile",
      "summenzeile",
      "summenzeile",
    ]);

    // #3b: Datenzeilen wie "Do;Fr;Fr;Sa" werden nicht als Wochentags-Kopfzeile verworfen; echte Unterzeilen (auch nach wiederholtem Kopf) bleiben kopfzeile
    const wtDo = parseAltplanText({
      text: "Name;01.11.2026;02.11.2026;03.11.2026\n;So;Mo;Di\nDo;Fr;Fr;Sa\nAnna;F;S;F\nDo;Fr;Fr;Fr\nName;01.11.2026;02.11.2026;03.11.2026\n;So;Mo;Di\nBen;S;F;S\n",
    });
    expect(wtDo.blaetter[0].zeilenRollen).toEqual([
      "kopfzeile",
      "kopfzeile",
      "daten",
      "daten",
      "daten",
      "wiederholte_kopfzeile",
      "kopfzeile",
      "daten",
    ]);
    const wtDoDirekt = parseAltplanText({
      text: "Name;01.11.2026;02.11.2026\nDo;Fr;Fr\n",
    });
    expect(wtDoDirekt.blaetter[0].zeilenRollen).toEqual(["kopfzeile", "daten"]);

    // #4a: Ein einzelnes '|' oder '\t' in einer Titelzeile darf Komma-CSV nicht kippen; Konsistenz wie Server
    expect(altplanTabelleAusText("Dienstplan | Station A\nName,01.11.2026,02.11.2026\nAnna,F,S")).toEqual({
      tabelle: [
        ["Dienstplan | Station A"],
        ["Name", "01.11.2026", "02.11.2026"],
        ["Anna", "F", "S"],
      ],
    });
    expect(altplanTabelleAusText("Dienstplan\tStand 2026\nName,01.11.2026\nAnna,F")).toEqual({
      tabelle: [
        ["Dienstplan\tStand 2026"],
        ["Name", "01.11.2026"],
        ["Anna", "F"],
      ],
    });
    expect(altplanTabelleAusText('Name,Info,01.11.2026\nAnna,"A ""|"" B",F')).toEqual({
      tabelle: [
        ["Name", "Info", "01.11.2026"],
        ["Anna", 'A "|" B', "F"],
      ],
    });

    // #4b: altplanStelle erkennt deutsche Monatsnamen mit 4-stelligem Jahr
    expect(altplanStelle([["Name", "1. Nov. 2026"], ["Anna Müller", "F"]], { zeile: 2, spalte: 2 })).toEqual({
      person: "Anna Müller",
      datum: "1. Nov. 2026",
    });
    expect(altplanStelle([["Name", "2. November 2026"], ["Anna Müller", "F"]], { zeile: 2, spalte: 2 })).toEqual({
      person: "Anna Müller",
      datum: "2. November 2026",
    });
    expect(altplanStelle([["Name", "15. März 2026"], ["Anna Müller", "F"]], { zeile: 2, spalte: 2 })).toEqual({
      person: "Anna Müller",
      datum: "15. März 2026",
    });
    expect(altplanStelle([["Name", "Datum", "Kürzel"], ["Anna Müller", "15. Sept. 2026", "F"]], { zeile: 2 })).toEqual({
      person: "Anna Müller",
      datum: "15. Sept. 2026",
    });
  });
});

describe("W13B HTTP-Endpunkt /api/altplan-vorschau (#1, #2, #5) & ALTPLAN_UPLOAD_AN=false", () => {
  let wurzel, tok, altplanHandler, prevEnv;
  const WIRT = "127.0.0.1:43105";
  let nr = 1;

  const post = async (handler, pfad, body, token) => {
    nr += 1;
    const h = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": `10.13.99.${nr}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
    const res = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: h, body: JSON.stringify(body) }), {});
    return { status: res.status, json: await res.json() };
  };

  beforeAll(async () => {
    prevEnv = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
      CENTRIC_ALTPLAN_VORSCHAU: process.env.CENTRIC_ALTPLAN_VORSCHAU,
      CENTRIC_TARIF_SPERREN: process.env.CENTRIC_TARIF_SPERREN,
      CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT,
    };
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "w13b-test-pfeffer-0123456789abcdef";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    process.env.CENTRIC_TARIF_SPERREN = "aus";
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "aus";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    altplanHandler = (await import("../server/funktionen/altplan.mjs")).default;

    const st = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(st, "w13b", { version: 9, mandanten: [mandantBasis] }, { durch: "W13B" });
    await kontoSchreiben(st, ablageSchluessel("W13B-LT-0001-TEST"), {
      name: "Anna", bestand: "w13b", rolle: "leitung", person: "p1", betrieb: 0, mandantId: mandantBasis.id,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    tok = (await post(daten, "/api/anmelden", { zugangscode: "W13B-LT-0001-TEST" })).json.token;
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("ALTPLAN_UPLOAD_AN bleibt fest false", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("#1: 50-Tage-Matrix & 48-MA transponiert liefern HTTP 200 statt 400", async () => {
    const days50 = ["Personalnummer", ...Array.from({ length: 50 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 9, 1 + i));
      return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
    })];
    const r50 = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: [days50, ["1001", ...Array.from({ length: 50 }, () => "F")]] }, tok);
    expect(r50.status).toBe(200);
    expect(r50.json.status).toBe("ok");
    expect(r50.json.vorschau.zahlen.gesamt).toBe(50);

    const tr48 = [["Datum", ...Array.from({ length: 48 }, (_, i) => `P${i}`)], ["01.11.2026", ...Array.from({ length: 48 }, () => "F")]];
    const rTr = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: tr48 }, tok);
    expect(rTr.status).toBe(200);
    expect(rTr.json.status).toBe("ok");
    expect(rTr.json.vorschau.zahlen.gesamt).toBe(48);
  });

  it("#2: 1-Zellen-Titelzeile vor Matrix (1600 Einträge) & Liste (1600 Zeilen) wird sauber gechunkt", async () => {
    const mat = [
      ["Dienstplan"],
      ["Personalnummer", "01.11.2026", "02.11.2026", "03.11.2026", "04.11.2026"],
      ...Array.from({ length: 400 }, () => ["1001", "F", "S", "-", "F"]),
    ];
    const rMat = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: mat }, tok);
    expect(rMat.status).toBe(200);
    expect(rMat.json.status).toBe("ok");
    expect(rMat.json.vorschau.zahlen.gesamt).toBe(1600);
    expect(rMat.json.herkunft[0]).toEqual({ zeile: 3, spalte: 2 });

    const liste = [
      ["Dienstplan"],
      ["Personalnummer", "Datum", "Kürzel"],
      ...Array.from({ length: 1600 }, (_, i) => ["1001", `${String((i % 28) + 1).padStart(2, "0")}.11.2026`, "F"]),
    ];
    const rList = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: liste }, tok);
    expect(rList.status).toBe(200);
    expect(rList.json.status).toBe("ok");
    expect(rList.json.vorschau.zahlen.gesamt).toBe(1600);
    expect(rList.json.herkunft[0]).toEqual({ zeile: 3 });

    // Multi-Shift-Matrix ("F, S"): Chunk von floor(1500/31)=48 Zeilen würde 48*31*2=2976 Einträge liefern → adaptiv halbiert
    const days31 = ["Personalnummer", ...Array.from({ length: 31 }, (_, i) => `${String(i + 1).padStart(2, "0")}.10.2026`)];
    const multiMat = [days31, ...Array.from({ length: 30 }, () => ["1001", ...Array.from({ length: 31 }, () => "F, S")])];
    const rMulti = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: multiMat }, tok);
    expect(rMulti.status).toBe(200);
    expect(rMulti.json.status).toBe("ok");
    expect(rMulti.json.vorschau.zahlen.gesamt).toBe(30 * 31 * 2);
    expect(rMulti.json.herkunft[rMulti.json.herkunft.length - 1]).toEqual({ zeile: 31, spalte: 32 });
  });

  it("#5: wochentag_konflikt wird sofort gemeldet und hinweise (LEERE_SPALTENUEBERSCHRIFT) werden weitergereicht", async () => {
    const badWt = [["Name", "01.11.2026", "02.11.2026"], ["", "Mo", "Di"], ["Anna Müller", "F", "S"]];
    const rWt = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: badWt }, tok);
    expect(rWt.status).toBe(200);
    expect(rWt.json.status).toBe("nicht_erkannt");
    expect(rWt.json.grund).toBe("wochentag_konflikt");

    const merged = [
      ["Personalnummer", "01.11.2026", null, "02.11.2026", null],
      [null, "Früh", "Spät", "Früh", "Spät"],
      ["1001", "F", "", "", "S"],
    ];
    const rM = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: merged }, tok);
    expect(rM.status).toBe(200);
    expect(rM.json.hinweise).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "LEERE_SPALTENUEBERSCHRIFT", spalte: 3 }),
      expect.objectContaining({ code: "LEERE_SPALTENUEBERSCHRIFT", spalte: 5 }),
    ]));
  });

  it("W14 Follow-up #1: /api/altplan-vorschau ordnet \"Müller, Anna (FK, OP)\" Anna Müller zu (ohne OP-Leck)", async () => {
    const res = await post(altplanHandler, "/api/altplan-vorschau", {
      tabelle: [["Name", "01.11.2026"], ["Müller, Anna (FK, OP)", "F"]],
    }, tok);
    expect(res.status).toBe(200);
    expect(res.json.status).toBe("ok");
    expect(res.json.vorschau.zahlen.zugeordnet).toBe(1);
    expect(res.json.vorschau.zahlen.unbekanntePerson).toBe(0);
    expect(res.json.vorschau.unterschied.zeilen[0]).toMatchObject({ personId: "p1", vorschlag: "dF" });
    expect(JSON.stringify(res.json)).not.toMatch(/(?:^|[^A-Za-z])OP(?:$|[^A-Za-z])/);
  });

  it("W14 Follow-up #2: /api/altplan-vorschau respektiert KOPF_SUCHE=40 konsistent (Zeile 40 ok, Zeile 41 nicht_erkannt)", async () => {
    const t39 = [
      ...Array.from({ length: 39 }, (_, i) => [`Titel ${i + 1}`]),
      ["Personalnummer", "01.11.2026"],
      ["1001", "F"],
    ];
    const r39 = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: t39 }, tok);
    expect(r39.status).toBe(200);
    expect(r39.json.status).toBe("ok");
    expect(r39.json.vorschau.zahlen.gesamt).toBe(1);
    expect(r39.json.herkunft[0]).toEqual({ zeile: 41, spalte: 2 });

    const t39Trans = [
      ...Array.from({ length: 39 }, (_, i) => [`Titel ${i + 1}`]),
      ["Datum", "1001"],
      ["01.11.2026", "F"],
    ];
    const r39Trans = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: t39Trans }, tok);
    expect(r39Trans.status).toBe(200);
    expect(r39Trans.json.status).toBe("ok");
    expect(r39Trans.json.vorschau.zahlen.gesamt).toBe(1);
    expect(r39Trans.json.herkunft[0]).toEqual({ zeile: 41, spalte: 2 });

    const t39BadWt = [
      ...Array.from({ length: 39 }, (_, i) => [`Titel ${i + 1}`]),
      ["Personalnummer", "01.11.2026", "02.11.2026"],
      ["", "Mo", "Di"],
      ["1001", "F", "S"],
    ];
    const r39BadWt = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: t39BadWt }, tok);
    expect(r39BadWt.status).toBe(200);
    expect(r39BadWt.json.status).toBe("nicht_erkannt");
    expect(r39BadWt.json.grund).toBe("wochentag_konflikt");

    const t40 = [
      ...Array.from({ length: 40 }, (_, i) => [`Titel ${i + 1}`]),
      ["Personalnummer", "01.11.2026"],
      ["1001", "F"],
    ];
    const r40 = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: t40 }, tok);
    expect(r40.status).toBe(200);
    expect(r40.json.status).toBe("nicht_erkannt");
    expect(r40.json.grund).toBe("kopf");

    const t40NoYear = [
      ...Array.from({ length: 40 }, (_, i) => [`Titel ${i + 1}`]),
      ["Personalnummer", "01.11."],
      ["1001", "F"],
    ];
    const r40NoYear = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: t40NoYear }, tok);
    expect(r40NoYear.status).toBe(200);
    expect(r40NoYear.json.status).toBe("nicht_erkannt");
    expect(r40NoYear.json.grund).toBe("kopf");

    const tLeer40 = [
      ["Titel 1"],
      ...Array.from({ length: 39 }, () => []),
      ["Personalnummer", "01.11.2026"],
      ["1001", "F"],
    ];
    const rLeer40 = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: tLeer40 }, tok);
    expect(rLeer40.status).toBe(200);
    expect(rLeer40.json.status).toBe("nicht_erkannt");
    expect(rLeer40.json.grund).toBe("kopf");
  });

  it("W26-04 Regressionen: Matrix 31/128 Spalten ohne KI_LECK-Fehlalarm (PNR 1010/9999/1001), keine doppelten Feld-Synonyme, Formel-Injektion ungesplittet, Wochentag über Kopf & >100 MA", async () => {
    // 1. PNR 1010 (31-Tage-Matrix) & PNR 9999/1001 (128-Spalten-Matrix) dürfen keinen KI_LECK-Fehlalarm auslösen
    const mPnr = {
      ...mandantBasis,
      personen: [
        { id: "p1", vorname: "Anna", nachname: "Müller", personalnummer: "1010", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p2", vorname: "Ben", nachname: "Weber", personalnummer: "9999", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p3", vorname: "Clara", nachname: "Klein", personalnummer: "1001", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
    };
    const slPnr = sperrlisteBilden(mPnr, { raum: "w26-raum" });
    const tage31 = ["Personalnummer", ...Array.from({ length: 31 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 10, 1 + i));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    })];
    const r31 = altplanTabelleMaskieren({ tabelle: [tage31, ["1010", ...Array(31).fill("F")]], sperrliste: slPnr, proben: 0 });
    expect(r31.ok).toBe(true);
    expect(f7aPaketPruefen(JSON.stringify(r31.paket))).toBe(true);

    const tage127 = ["Personalnummer", ...Array.from({ length: 127 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 0, 1 + i));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    })];
    const r128 = altplanTabelleMaskieren({ tabelle: [tage127, ["9999", ...Array(127).fill("F")]], sperrliste: slPnr, proben: 0 });
    expect(r128.ok).toBe(true);
    expect(f7aPaketPruefen(JSON.stringify(r128.paket))).toBe(true);

    // Auch im optionalen Dispatcher-Pfad (geminiF7aZusammenfassung) darf PNR 1010 keinen Fehlalarm auslösen
    let dispatcherAufrufe = 0;
    const vDisp = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "p1", bestand: "w26-raum", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "1010", datum: "2026-11-01", kuerzel: "F" }] },
      heute: "2026-10-25",
      ladeBestand: async () => ({ mandanten: [mPnr] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
      maskiertesPaket: JSON.stringify(r31.paket),
      sperrliste: slPnr,
      dispatcher: {
        status: () => ({ bereit: true }),
        ausfuehren: async () => {
          dispatcherAufrufe += 1;
          return {
            ok: true,
            modus: "gemini_gateway",
            ergebnis: {
              status: "fertig",
              ergebnis: { text: "Zusammenfassung ohne Klarnamen." },
              kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
            },
          };
        },
      },
    });
    expect(dispatcherAufrufe).toBe(1);
    expect(vDisp.zusammenfassung.verfuegbar).toBe(true);

    // 1b. Negativtests: echte PNR/E-Mail/Klarnamen in ueberschrift/proben, fehlende/unvollständige Sperrliste
    //     und doppelte JSON-Schlüssel im maskiertesPaket dürfen niemals ungeprüft an den Dispatcher gelangen.
    const leereSl = sperrlisteBilden({ id: "m-leer", personen: [] }, { raum: "r-leer" });
    for (const schlecht of [null, undefined, {}, { ...leereSl, luecke: true }]) {
      expect(altplanTabelleMaskieren({ tabelle: [tage31, ["1010", ...Array(31).fill("F")]], sperrliste: schlecht, proben: 0 }))
        .toMatchObject({ ok: false, code: "KI_LECK" });
    }
    const mitLeck = async (paketStr, sl = slPnr) => {
      let aufrufe = 0;
      const gesehenePakete = [];
      const res = await altplanVorschau({
        sitzung: { rolle: "leitung", person: "p1", bestand: "w26-raum", betrieb: 0 },
        anfrage: { zeilen: [{ personalnummer: "1010", datum: "2026-11-01", kuerzel: "F" }] },
        heute: "2026-10-25",
        ladeBestand: async () => ({ mandanten: [mPnr] }),
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F7A"],
        maskiertesPaket: paketStr,
        sperrliste: sl,
        dispatcher: {
          status: () => ({ bereit: true }),
          ausfuehren: async (e) => {
            aufrufe += 1;
            gesehenePakete.push(e.anfrage.eingabe.fremdtext[0]);
            return {
              ok: true,
              modus: "gemini_gateway",
              ergebnis: {
                status: "fertig",
                ergebnis: { text: "Zusammenfassung ohne Klarnamen." },
                kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
              },
            };
          },
        },
      });
      return { aufrufe, gesehenePakete, res };
    };
    const piiPakete = [
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "1010", art: "feldname", personenSpalte: false }] }),
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "max@example.com", art: "feldname", personenSpalte: false }] }),
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "Anna Müller", art: "feldname", personenSpalte: true }] }),
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["1010"] }] }),
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["max@example.com"] }] }),
      JSON.stringify({ schemaVersion: "1", funktion: "F7A", aufbau: "liste", spalten: [{ index: 0, ueberschrift: "Datum", art: "feldname", personenSpalte: false, proben: ["Anna Müller"] }] }),
    ];
    for (const pkt of piiPakete) {
      expect(f7aPaketPruefen(pkt), pkt).toBe(false);
      const neg = await mitLeck(pkt);
      expect(neg.aufrufe, pkt).toBe(0);
    }
    for (const schlechtSl of [null, {}, { ...slPnr, luecke: true }]) {
      const negSl = await mitLeck(JSON.stringify(r31.paket), schlechtSl);
      expect(negSl.aufrufe).toBe(0);
    }
    // Doppelter JSON-Schlüssel: nur die kanonische, geprüfte Neu-Serialisierung darf den Dispatcher erreichen
    const dupKeyPaket = '{"schemaVersion":"1","funktion":"F7A","aufbau":"liste","spalten":[{"index":0,"ueberschrift":"max@example.com","ueberschrift":"Name","art":"feldname","personenSpalte":true},{"index":1,"ueberschrift":"Datum","art":"feldname","personenSpalte":false,"proben":["1010"],"proben":[]}]}';
    const dupRes = await mitLeck(dupKeyPaket);
    expect(dupRes.aufrufe).toBe(1);
    expect(dupRes.gesehenePakete[0]).not.toContain("max@example.com");
    expect(dupRes.gesehenePakete[0]).not.toContain("1010");
    expect(dupRes.gesehenePakete[0]).toBe(JSON.stringify(JSON.parse(dupKeyPaket)));

    // 2. f7aPaketPruefen lehnt doppelte kanonische Felder über Synonyme ("Name" + "Mitarbeiter") ab
    expect(f7aPaketPruefen(JSON.stringify({
      schemaVersion: "1",
      funktion: "F7A",
      aufbau: "liste",
      spalten: [
        { index: 0, ueberschrift: "Name", art: "feldname", personenSpalte: true },
        { index: 1, ueberschrift: "Mitarbeiter", art: "feldname", personenSpalte: true },
        { index: 2, ueberschrift: "Datum", art: "feldname", personenSpalte: false },
        { index: 3, ueberschrift: "Kuerzel", art: "feldname", personenSpalte: false },
      ],
    }))).toBe(false);

    // 3. Formel-Injektion wird weder in altplanZeilenAusTabelle noch in zelleAnalysieren in Scheinschichten zerlegt
    const formelListe = altplanZeilenAusTabelle([
      ["Personalnummer", "Datum", "Kürzel"],
      ["1001", "01.11.2026", "+F+S"],
      ["1001", "02.11.2026", "=F+S"],
      ["1001", "03.11.2026", "=1+1"],
      ["1001", "04.11.2026", "-2+3"],
      ["1001", "05.11.2026", '=HYPERLINK("http://evil";"F")'],
      ["1001", "06.11.2026", "'=F+S"],
      ["1001", "07.11.2026", "@SUM(1;2)"],
    ]);
    expect(formelListe.status).toBe("ok");
    expect(formelListe.zeilen.map((z) => z.kuerzel)).toEqual([
      "+F+S",
      "=F+S",
      "=1+1",
      "-2+3",
      '=HYPERLINK("http://evil";"F")',
      "'=F+S",
      "@SUM(1;2)",
    ]);
    for (const payload of ["+F", "+F+S", "=F+S", "=1+1", "-2+3", "@SUM(1;2)", "'=F+S", "'\t=F+S", "'\r=F+S"]) {
      expect(zelleAnalysieren(payload), payload).toMatchObject({ zellZustand: "nicht_lesbar", grund: "formel_inhalt", schichten: [] });
    }
    const formelTab = altplanZeilenAusTabelle([
      ["Personalnummer", "Datum", "Kürzel"],
      ["1001", "01.11.2026", "'\t=F+S"],
      ["1001", "02.11.2026", "'\r=F+S"],
    ]);
    expect(formelTab.zeilen.map((z) => z.kuerzel)).toEqual(["' =F+S", "'\n=F+S"]);
    expect(zelleAnalysieren("F&B").schichten.map((s) => s.kuerzel)).toEqual(["F&B"]);
    expect(zelleAnalysieren("M & A").schichten.map((s) => s.kuerzel)).toEqual(["M", "A"]);
    expect(zelleAnalysieren("-").zellZustand).toBe("dienstfrei");

    // 4. Wochentagszeile ÜBER dem Kopf (auch mit Leerzeile dazwischen) mit Widerspruch (02.11.2026 ist Mo, nicht Di) muss über HTTP abgewiesen werden
    const wtUeberBad = [
      ["", "Di", "Mi"],
      ["Personalnummer", "02.11.2026", "03.11.2026"],
      ["1001", "F", "S"],
    ];
    const rWtUeber = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: wtUeberBad }, tok);
    expect(rWtUeber.status).toBe(200);
    expect(rWtUeber.json.status).toBe("nicht_erkannt");
    expect(rWtUeber.json.grund).toBe("wochentag_konflikt");

    const wtUeberLeer = [
      ["", "Di", "Mi"],
      [],
      ["Personalnummer", "02.11.2026", "03.11.2026"],
      ["1001", "F", "S"],
    ];
    const rWtUeberLeer = await post(altplanHandler, "/api/altplan-vorschau", { tabelle: wtUeberLeer }, tok);
    expect(rWtUeberLeer.status).toBe(200);
    expect(rWtUeberLeer.json.status).toBe("nicht_erkannt");
    expect(rWtUeberLeer.json.grund).toBe("wochentag_konflikt");

    // 5. >100 Mitarbeitende (120 MA) mit Nachtwechsel, 24h-Dienst, gültigem/ungültigem Teildienst, Duplikat, fehlendem Namen/Kürzel
    const m120 = {
      ...mandantBasis,
      dienstarten: [
        ...mandantBasis.dienstarten,
        { id: "dN", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, nacht: true },
        { id: "dT1", kurz: "T1", name: "Teil 1", start: "06:00", ende: "10:00", pause: 0, nacht: false },
        { id: "dT2", kurz: "T2", name: "Teil 2", start: "16:00", ende: "20:00", pause: 0, nacht: false },
        { id: "d24", kurz: "D24", name: "24h", start: "07:00", ende: "07:00", pause: 0, nacht: true },
      ],
      personen: Array.from({ length: 120 }, (_, i) => ({
        id: `p${i + 1}`,
        vorname: `Vor${i + 1}`,
        nachname: `Nach${i + 1}`,
        personalnummer: `${2001 + i}`,
        rolle: i === 0 ? "leitung" : "mitarbeiter",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      })),
    };
    const vKomplex = await altplanVorschau({
      sitzung: { rolle: "leitung", person: "p1", bestand: "w26-120", betrieb: 0 },
      anfrage: {
        zeilen: [
          { personalnummer: "2001", datum: "2026-11-01", kuerzel: "N" },
          { personalnummer: "2001", datum: "2026-11-02", kuerzel: "F" },
          { personalnummer: "2002", datum: "2026-11-01", kuerzel: "T1" },
          { personalnummer: "2002", datum: "2026-11-01", kuerzel: "T2" },
          { personalnummer: "2003", datum: "2026-11-01", kuerzel: "F" },
          { personalnummer: "2003", datum: "2026-11-01", kuerzel: "N" },
          { personalnummer: "2004", datum: "2026-11-01", kuerzel: "D24" },
          { personalnummer: "2004", datum: "2026-11-02", kuerzel: "F" },
          { personalnummer: "2005", datum: "2026-11-01", kuerzel: "F" },
          { personalnummer: "2005", datum: "2026-11-01", kuerzel: "F" },
          { datum: "2026-11-01", kuerzel: "F" },
          { personalnummer: "2006", datum: "2026-11-01", kuerzel: "UNBEK" },
        ],
      },
      heute: "2026-10-25",
      ladeBestand: async () => ({ mandanten: [m120] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    });
    expect(vKomplex.konflikteStatus).toBe("ok");
    expect(vKomplex.konflikte.filter((k) => k.art === "ruhezeit" && k.datum === "2026-11-02").map((k) => k.personId)).toEqual(["p1", "p4"]);
    expect(vKomplex.nichtZugeordnet.zeilenMehrfachschicht).toEqual([3, 4]);
    expect(vKomplex.nichtZugeordnet.zeilenDoppelt).toEqual([5, 6, 9, 10]);
    expect(vKomplex.nichtZugeordnet.zeilenOhnePerson).toEqual([11]);
    expect(vKomplex.zahlen.unbekanntKuerzel).toBe(1);
    expect(vKomplex.einstufung.sicher).toEqual([]);
  });
});
