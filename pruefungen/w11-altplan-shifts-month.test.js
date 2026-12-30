/* ==========================================================================
   W11-08 — Altplanimport: Schichtcodes, Nacht-/12h-Dienste & Monatsgrenzen
   Ausschließlich synthetische Testdaten, 0 Netz, 0 externe APIs.
   Prüft `server/lib/intelligence/lokal-dokument/pipeline.mjs` inkl.
   Fail-Closed-Verhalten bei Mehrdeutigkeiten, Rückwirkung & Art.-9-Schutz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  ALTPLAN_UPLOAD_AN,
} from "../server/funktionen/altplan-upload.mjs";
import {
  LOKAL_CODES,
  MIME_CSV,
  ZELLEN_STATUS,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  uebernehmeAltplanVorschau,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

const basisMandant = (dienstarten, zusatz = {}) => ({
  personen: [
    { id: "p1", personalnummer: "1001", vorname: "Anna", nachname: "Muster" },
    { id: "p2", personalnummer: "1002", vorname: "Bernd", nachname: "Beispiel" },
  ],
  dienstarten,
  abweichungen: {},
  ...zusatz,
});

const STANDARD_DIENSTE = [
  { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
  { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00" },
  { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" },
  { id: "T12", kurz: "T12", name: "Tag 12h", start: "06:00", ende: "18:00" },
  { id: "N12", kurz: "N12", name: "Nacht 12h", start: "18:00", ende: "06:00" },
];

const FD_SD_ND_DIENSTE = [
  { id: "d-fd", kurz: "FD", name: "Frühdienst", start: "06:00", ende: "14:00" },
  { id: "d-sd", kurz: "SD", name: "Spätdienst", start: "14:00", ende: "22:00" },
  { id: "d-nd", kurz: "ND", name: "Nachtdienst", start: "22:00", ende: "06:00" },
  { id: "d-cust", kurz: "X-S4", name: "Sonderdienst", start: "08:00", ende: "16:30" },
  { id: "d-rd", kurz: "RD", name: "Rufdienst", start: "16:00", ende: "06:00" },
];

describe("W11-08: Abweichende Schichtcodes, Zeitbereiche & Nacht-/12h-Übergang", () => {
  it("hält ALTPLAN_UPLOAD_AN strikt auf false", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("erkennt F/S/N, FD/SD/ND, T12/N12 sowie kundeneigene Codes (inkl. RD vor Dienstfrei-Marker) und trägt Nacht-/12h-Zeiten & endDatum ein", () => {
    const mStd = basisMandant(STANDARD_DIENSTE);
    const tabStd = erkenneTabellenStruktur("Personalnummer;2027-01-31;2027-02-01;2027-02-02;2027-02-03;2027-02-04\n1001;N12;T12;N;F;S\n");
    const eStd = zuordnenDienstplanEntwurf(tabStd, mStd, { monat: "2027-01" });
    expect(eStd.unbekannteDienste).toEqual([]);
    expect(eStd.zuordnungen[0]).toMatchObject({
      personId: "p1",
      datum: "2027-01-31",
      dienstId: "N12",
      beginn: "18:00",
      ende: "06:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-02-01",
      dauerMinuten: 720,
      pruefungErforderlich: false,
    });
    expect(eStd.zuordnungen[1]).toMatchObject({
      datum: "2027-02-01",
      dienstId: "T12",
      beginn: "06:00",
      ende: "18:00",
      ueberMitternacht: false,
      endTagOffset: 0,
      dauerMinuten: 720,
      pruefungErforderlich: false,
    });
    expect(eStd.zuordnungen[2]).toMatchObject({
      datum: "2027-02-02",
      dienstId: "N",
      beginn: "22:00",
      ende: "06:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-02-03",
      dauerMinuten: 480,
    });

    const mFd = basisMandant(FD_SD_ND_DIENSTE);
    const tabFd = erkenneTabellenStruktur("Personalnummer;2026-12-31;2027-01-01;2027-01-02;2027-01-03;2027-01-04\n1001;ND;FD;SD;X-S4;RD\n");
    const eFd = zuordnenDienstplanEntwurf(tabFd, mFd, { monat: "2026-12" });
    expect(eFd.unbekannteDienste).toEqual([]);
    expect(eFd.zuordnungen.map((z) => z.dienstId)).toEqual(["d-nd", "d-fd", "d-sd", "d-cust", "d-rd"]);
    expect(eFd.zuordnungen[0]).toMatchObject({
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-01-01",
      dauerMinuten: 480,
    });
    expect(eFd.zuordnungen[4]).toMatchObject({
      dienstId: "d-rd",
      status: ZELLEN_STATUS.ZUGEORDNET,
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-01-05",
      dauerMinuten: 840,
    });
  });

  it("erkennt Zeitbereiche 06-18, 18-06, 06:00-18:00, 18:00–06:00, 22:00-06:00 und Code+Zeit-Paare; lehnt Zeitabweichung zur Prüfung ab", () => {
    const m = basisMandant(STANDARD_DIENSTE);
    const tab = erkenneTabellenStruktur(
      "Personalnummer;2027-01-10;2027-01-11;2027-01-12;2027-01-13;2027-01-14;2027-01-15;2027-01-16\n"
      + "1001;06-18;18-06;06:00-18:00;18:00–06:00;N12 (18:00-06:00);F 07:00-15:00;20:00-08:00\n",
    );
    const e = zuordnenDienstplanEntwurf(tab, m, { monat: "2027-01" });
    expect(e.zuordnungen[0]).toMatchObject({
      dienstId: "T12",
      beginn: "06:00",
      ende: "18:00",
      ueberMitternacht: false,
      dauerMinuten: 720,
      pruefungErforderlich: false,
    });
    expect(e.zuordnungen[1]).toMatchObject({
      dienstId: "N12",
      beginn: "18:00",
      ende: "06:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-01-12",
      dauerMinuten: 720,
      pruefungErforderlich: false,
    });
    expect(e.zuordnungen[2]).toMatchObject({ dienstId: "T12", beginn: "06:00", ende: "18:00", pruefungErforderlich: false });
    expect(e.zuordnungen[3]).toMatchObject({ dienstId: "N12", beginn: "18:00", ende: "06:00", ueberMitternacht: true, endDatum: "2027-01-14", pruefungErforderlich: false });
    expect(e.zuordnungen[4]).toMatchObject({ dienstId: "N12", beginn: "18:00", ende: "06:00", ueberMitternacht: true, pruefungErforderlich: false });
    // Zeitabweichung zu F (06:00-14:00) darf nie still verworfen werden
    expect(e.zuordnungen[5]).toMatchObject({
      dienstId: "F",
      beginn: "07:00",
      ende: "15:00",
      zeitAbweichung: true,
      pruefungErforderlich: true,
    });
    // Nicht konfigurierter 12h-Nachtdienst 20:00-08:00 bleibt unbekannt, behält aber Zeitmetadaten
    expect(e.zuordnungen[6]).toMatchObject({
      dienstId: null,
      status: ZELLEN_STATUS.UNBEKANNTER_CODE,
      beginn: "20:00",
      ende: "08:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-01-17",
      dauerMinuten: 720,
      pruefungErforderlich: true,
    });
    expect(e.unbekannteDienste).toHaveLength(1);
    const plausZeit = pruefeAltplanPlausibilitaet(e, m);
    expect(plausZeit.warnungen).toContain("ZEITABWEICHUNG:p1|2027-01-15");
  });

  it("akzeptiert mehrdeutige Dienstarten (gleiches Kürzel oder gleiches Zeitfenster) niemals still und übernimmt FD/SD/ND nicht blind als F/S/N", () => {
    const mDup = basisMandant([
      { id: "t12-a", kurz: "T12", name: "Tag Station A", start: "06:00", ende: "18:00" },
      { id: "t12-b", kurz: "T12", name: "Tag Station B", start: "06:00", ende: "18:00" },
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00" },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" },
    ]);
    const tab = erkenneTabellenStruktur("Personalnummer;2027-01-10;2027-01-11;2027-01-12;2027-01-13;2027-01-14\n1001;T12;06-18;T12+F;FD;ND/AU\n");
    const e = zuordnenDienstplanEntwurf(tab, mDup, { monat: "2027-01" });
    expect(e.zuordnungen[0]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[0].quellreferenz.zuordnungsgrund).toBe("dienstart_mehrdeutig");
    expect(e.zuordnungen[1]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[1].quellreferenz.zuordnungsgrund).toBe("zeitbereich_mehrdeutig");
    expect(e.zuordnungen[2]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    // FD darf ohne explizite Bestätigung nicht still auf F gemappt werden
    expect(e.zuordnungen[3]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    // Art.-9-Abwesenheitsüberlagerung ND/AU bleibt abwesenheit ohne Klartext-Leak
    expect(e.zellenStatusZaehler.abwesenheit).toBe(1);
    expect(e.zuordnungen).toHaveLength(4);
    expect(e.mehrdeutigeDienste.length).toBeGreaterThanOrEqual(3);

    const plaus = pruefeAltplanPlausibilitaet(e, mDup);
    expect(plaus.plausibel).toBe(false);
    expect(plaus.fehler.some((f) => f.startsWith("MEHRDEUTIGER_DIENST:"))).toBe(true);
    expect(plaus.fehler.some((f) => f.startsWith("UNBEKANNTER_DIENST:"))).toBe(true);
  });

  it("unterstützt Mehrfach-/Teilschichten mit Zeitbereichen, 24h-Schichten (06:00-06:00) und eigene benannte 06-18-Codes", () => {
    const m = basisMandant([
      { id: "td-1", kurz: "TD1", name: "Früher Teil", start: "06:00", ende: "10:00" },
      { id: "td-2", kurz: "TD2", name: "Später Teil", start: "16:00", ende: "20:00" },
      { id: "d-24", kurz: "D24", name: "24h-Dienst", start: "06:00", ende: "06:00" },
      { id: "custom-06-18", kurz: "06-18", name: "Spezialcode", start: "07:00", ende: "19:00" },
    ]);
    const tab = erkenneTabellenStruktur("Personalnummer;2028-02-28;2028-02-29;2028-03-01\n1001;06:00-10:00 / 16:00-20:00;06:00-06:00;06-18\n");
    const e = zuordnenDienstplanEntwurf(tab, m, { monat: "2028-02" });
    expect(e.zuordnungen.slice(0, 2).map((z) => ({ d: z.dienstId, g: z.geteilt }))).toEqual([
      { d: "td-1", g: true },
      { d: "td-2", g: true },
    ]);
    expect(e.zuordnungen[2]).toMatchObject({
      datum: "2028-02-29",
      dienstId: "d-24",
      beginn: "06:00",
      ende: "06:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2028-03-01",
      dauerMinuten: 1440,
    });
    // Expliziter Mandanten-Kurzcode "06-18" gewinnt immer vor Zeitbereichs-Parsing
    expect(e.zuordnungen[3]).toMatchObject({
      dienstId: "custom-06-18",
      beginn: "07:00",
      ende: "19:00",
      pruefungErforderlich: false,
    });
  });

  it("gibt in verarbeiteAltplanDokumentLokal Zeitmetadaten ohne quellCode-Leak zurück", () => {
    const m = basisMandant(STANDARD_DIENSTE);
    const csv = Buffer.from("Personalnummer;2027-01-31\n1001;18-06\n", "utf8");
    const res = verarbeiteAltplanDokumentLokal({ mime: MIME_CSV, bytes: csv, mandant: m, monat: "2027-01" });
    expect(res.zuordnungenVorschau[0]).toMatchObject({
      personId: "p1",
      datum: "2027-01-31",
      dienstId: "N12",
      beginn: "18:00",
      ende: "06:00",
      ueberMitternacht: true,
      endTagOffset: 1,
      endDatum: "2027-02-01",
      dauerMinuten: 720,
    });
    expect(res.zuordnungenVorschau[0]).not.toHaveProperty("quellCode");
    expect(JSON.stringify(res.zuordnungenVorschau)).not.toContain("1001");
  });

  it("weist Zeitbereichs-Grenzfälle (00:00-00:00, 08-10, 24:00-06:00) und Nachsatz nach Code+Zeit fail-closed ab; akzeptiert 08-11 (180 Min)", () => {
    const m = basisMandant([
      ...STANDARD_DIENSTE,
      { id: "k2", kurz: "K2", name: "Kurz 2h", start: "08:00", ende: "10:00" },
      { id: "k3", kurz: "K3", name: "Kurz 3h", start: "08:00", ende: "11:00" },
    ]);
    const tab = erkenneTabellenStruktur(
      "Personalnummer;2027-01-10;2027-01-11;2027-01-12;2027-01-13;2027-01-14;2027-01-15\n"
      + "1001;00:00-00:00;08-10;08-11;24:00-06:00;F (06:00-14:00) Zusatz;F (06:00-14:00)?\n",
    );
    const e = zuordnenDienstplanEntwurf(tab, m, { monat: "2027-01" });
    // 00:00-00:00 abgewiesen
    expect(e.zuordnungen[0]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[0]).not.toHaveProperty("beginn");
    // 08-10 (< 180 Min ohne Minutenangabe) abgewiesen
    expect(e.zuordnungen[1]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[1]).not.toHaveProperty("beginn");
    // 08-11 (genau 180 Min) angenommen
    expect(e.zuordnungen[2]).toMatchObject({
      dienstId: "k3",
      beginn: "08:00",
      ende: "11:00",
      dauerMinuten: 180,
      pruefungErforderlich: false,
    });
    // 24:00-06:00 abgewiesen
    expect(e.zuordnungen[3]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[3]).not.toHaveProperty("beginn");
    // Nachsatz nach geklammertem Zeitbereich darf nie still verworfen werden
    expect(e.zuordnungen[4]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.zuordnungen[5]).toMatchObject({ dienstId: null, status: ZELLEN_STATUS.UNBEKANNTER_CODE, pruefungErforderlich: true });
    expect(e.unbekannteDienste).toHaveLength(5);
  });

  it("bindet mehrdeutigeDienste und doppelteDaten in den TOCTOU-Hash von uebernehmeAltplanVorschau ein", () => {
    const m = basisMandant(STANDARD_DIENSTE);
    const sauber = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "2027-03-01"], zeilen: [["1001", "F"]] },
      m,
      { monat: "2027-03" },
    );
    expect(uebernehmeAltplanVorschau(
      { ...sauber, mehrdeutigeDienste: [{ personId: "p1", datum: "2027-03-01", quellCode: "F" }] },
      m,
      { bestaetigt: true, vorschauHash: sauber.vorschauHash, rolle: "leitung" },
    )).toMatchObject({ ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG });
    expect(uebernehmeAltplanVorschau(
      { ...sauber, doppelteDaten: ["2027-03-01"] },
      m,
      { bestaetigt: true, vorschauHash: sauber.vorschauHash, rolle: "leitung" },
    )).toMatchObject({ ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG });
  });
});

describe("W11-08: Monatsgrenzen (28/29/30/31), Schaltjahr, Überlappungsspalten & Wochentagsschutz", () => {
  const m = basisMandant(STANDARD_DIENSTE);

  it("löst Überlappungsspalten für 28 (Feb 2027), 29 (Schaltjahr Feb 2028), 30 (Apr 2027) und 31 (Jan 2027) korrekt auf", () => {
    // 28 Tage + Vormonat 31 + Folgemonat 1, 2
    const feb27 = Array.from({ length: 28 }, (_, i) => String(i + 1));
    const kopf27 = ["Personalnummer", "30", "31", ...feb27, "1", "2"];
    const z27 = ["1001", "N12", "F", ...feb27.map(() => "F"), "S", "N"];
    const e27 = zuordnenDienstplanEntwurf(erkenneTabellenStruktur([kopf27.join(";"), z27.join(";")].join("\n")), m, { monat: "2027-02" });
    expect(e27.ungueltigeDaten).toEqual([]);
    expect(e27.doppelteDaten).toEqual([]);
    expect(e27.spalten[0]).toBe("2027-01-30");
    expect(e27.spalten[1]).toBe("2027-01-31");
    expect(e27.spalten[2]).toBe("2027-02-01");
    expect(e27.spalten[29]).toBe("2027-02-28");
    expect(e27.spalten[30]).toBe("2027-03-01");
    expect(e27.spalten[31]).toBe("2027-03-02");
    expect(e27.zuordnungen[0]).toMatchObject({ datum: "2027-01-30", dienstId: "N12", endDatum: "2027-01-31" });
    expect(e27.zuordnungen[30]).toMatchObject({ datum: "2027-03-01", dienstId: "S" });

    // Rückwirkungsschutz greift auch auf Überlappungsspalte des abgeschlossenen Vormonats 2027-01
    const mLocked = basisMandant(STANDARD_DIENSTE, { monatsabschluss: { "2027-01": { abgeschlossen: true } } });
    const ueber = uebernehmeAltplanVorschau(e27, mLocked, { bestaetigt: true, vorschauHash: e27.vorschauHash, rolle: "leitung" });
    expect(ueber).toMatchObject({ ok: false, code: LOKAL_CODES.RUECKWIRKUNG, monat: "2027-01" });

    // Schaltjahr Feb 2028 (29 Tage) + Folgemonat 1
    const feb28 = Array.from({ length: 29 }, (_, i) => String(i + 1));
    const e28 = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", ...feb28, "1"], zeilen: [["1001", ...feb28.map(() => "F"), "T12"]] },
      m,
      { monat: "2028-02" },
    );
    expect(e28.ungueltigeDaten).toEqual([]);
    expect(e28.doppelteDaten).toEqual([]);
    expect(e28.spalten[28]).toBe("2028-02-29");
    expect(e28.spalten[29]).toBe("2028-03-01");

    // Nicht-Schaltjahr Feb 2027 weist Tag 29 fail-closed ab
    const e27Bad = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", ...feb27, "29", "1"], zeilen: [["1001", ...feb27.map(() => "F"), "F", "S"]] },
      m,
      { monat: "2027-02" },
    );
    expect(e27Bad.ungueltigeDaten).toContain("29");
    expect(e27Bad.doppelteDaten).toContain("2027-02-01");
    expect(pruefeAltplanPlausibilitaet(e27Bad, m).plausibel).toBe(false);

    // 30 Tage (April 2027) -> 30, 1, 2
    const eApr = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "29", "30", "1", "2"], zeilen: [["1001", "F", "S", "N", "T12"]] },
      m,
      { monat: "2027-04" },
    );
    expect(eApr.spalten).toEqual(["2027-04-29", "2027-04-30", "2027-05-01", "2027-05-02"]);

    // 31 Tage (Jan 2027) -> 1..31, 1, 2
    const jan27 = Array.from({ length: 31 }, (_, i) => String(i + 1));
    const eJan = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", ...jan27, "1", "2"], zeilen: [["1001", ...jan27.map(() => "F"), "S", "N"]] },
      m,
      { monat: "2027-01" },
    );
    expect(eJan.spalten[30]).toBe("2027-01-31");
    expect(eJan.spalten[31]).toBe("2027-02-01");
    expect(eJan.spalten[32]).toBe("2027-02-02");
  });

  it("löst DD.MM.-Jahreswechsel (31.12. -> 01.01.) korrekt auf — vorwärts und rückwärts", () => {
    const t = { kopfzeile: ["Personalnummer", "30.12.", "31.12.", "01.01.", "02.01."], zeilen: [["1001", "F", "N12", "T12", "S"]] };
    const eDez = zuordnenDienstplanEntwurf(t, m, { monat: "2026-12" });
    expect(eDez.spalten).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eDez.zuordnungen[1]).toMatchObject({ datum: "2026-12-31", dienstId: "N12", endDatum: "2027-01-01" });

    const eJan = zuordnenDienstplanEntwurf(t, m, { monat: "2027-01" });
    expect(eJan.spalten).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);

    // 3-Monats-Span {12, 1, 2} und falscher Basis-Monat (2026-11) müssen fail-closed abgewiesen werden
    const span3 = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "31.12.", "01.01.", "01.02."], zeilen: [["1001", "F", "S", "N"]] },
      m,
      { monat: "2026-12" },
    );
    expect(span3.spalten).toEqual([]);
    expect(span3.ungueltigeDaten).toEqual(["31.12.", "01.01.", "01.02."]);
    expect(span3.quellreferenzen.filter((r) => r.erkannteRolle === "kopf_datum").every((r) => r.zuordnungsgrund === "jahr_mehrdeutig")).toBe(true);
    expect(pruefeAltplanPlausibilitaet(span3, m).plausibel).toBe(false);

    const falschMon = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "31.12.", "01.01."], zeilen: [["1001", "F", "S"]] },
      m,
      { monat: "2026-11" },
    );
    expect(falschMon.spalten).toEqual([]);
    expect(falschMon.ungueltigeDaten).toEqual(["31.12.", "01.01."]);
    expect(falschMon.quellreferenzen.filter((r) => r.erkannteRolle === "kopf_datum").every((r) => r.zuordnungsgrund === "jahr_mehrdeutig")).toBe(true);
    expect(pruefeAltplanPlausibilitaet(falschMon, m).plausibel).toBe(false);
  });

  it("erkennt mehrdeutige 31-vs-31-Überlappungen ohne Wochentag, doppelte Datumsspalten und Wochentags-Widersprüche fail-closed", () => {
    // Jan 2027 (31) und Dez 2026 (31): nacktes [30, 31, 1, 2] ohne Wochentag ist echt mehrdeutig!
    const amb = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "30", "31", "1", "2"], zeilen: [["1001", "F", "S", "N", "T12"]] },
      m,
      { monat: "2027-01" },
    );
    expect(amb.ungueltigeDaten).toEqual(["30", "31", "1", "2"]);
    expect(amb.spalten).toEqual([]);
    expect(pruefeAltplanPlausibilitaet(amb, m).plausibel).toBe(false);

    // Mit Wochentag wird 31, 1, 2 eindeutig aufgelöst (Do 31.12.2026, Fr 01.01.2027, Sa 02.01.2027)
    const wtOk = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "Do 31", "Fr 1", "Sa 2"], zeilen: [["1001", "F", "S", "N"]] },
      m,
      { monat: "2027-01" },
    );
    expect(wtOk.ungueltigeDaten).toEqual([]);
    expect(wtOk.spalten).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);

    // Widersprüchlicher Wochentag wird abgewiesen (2027-01-01 ist Fr, nicht Mo)
    const wtBad = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "Mo 01.01.2027", "Sa 02.01.2027"], zeilen: [["1001", "F", "S"]] },
      m,
      { monat: "2027-01" },
    );
    expect(wtBad.ungueltigeDaten).toEqual(["Mo 01.01.2027"]);
    expect(pruefeAltplanPlausibilitaet(wtBad, m).plausibel).toBe(false);

    // Doppelte Datumsspalten (auch gemischtes Format) blockieren Plausibilität selbst bei verschiedenen Personen
    const dupSp = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Personalnummer", "01.02.2027", "2027-02-01"], zeilen: [["1001", "F", ""], ["1002", "", "S"]] },
      m,
      { monat: "2027-02" },
    );
    expect(dupSp.doppelteDaten).toEqual(["2027-02-01"]);
    expect(dupSp.zuordnungen.every((z) => z.pruefungErforderlich === true)).toBe(true);
    expect(pruefeAltplanPlausibilitaet(dupSp, m).plausibel).toBe(false);
    expect(pruefeAltplanPlausibilitaet(dupSp, m).fehler).toContain("DOPPELTES_DATUM:2027-02-01");
  });

  it("erkennt Titelzeilen vor DD.MM.- und Tag-Nr.-Köpfen und unterstützt transponierte Überlappungs-/Dublettenprüfung", () => {
    const tab = erkenneTabellenStruktur({
      format: "text",
      monat: "2027-02",
      inhalt: "Monatsplan Februar 2027\nStand: Synthetisch\nPersonalnummer;31;1;2;3\n1001;N12;F;S;N\n",
    });
    expect(tab.kopfzeile).toEqual(["Personalnummer", "31", "1", "2", "3"]);
    const e = zuordnenDienstplanEntwurf(tab, m, { monat: "2027-02" });
    expect(e.spalten).toEqual(["2027-01-31", "2027-02-01", "2027-02-02", "2027-02-03"]);

    const trans = erkenneTabellenStruktur("Datum;1001;1002\n30.12.;F;S\n31.12.;N12;F\n01.01.;T12;N\n01.01.;S;F\n");
    const eTrans = zuordnenDienstplanEntwurf(trans, m, { monat: "2026-12" });
    expect(eTrans.spalten).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-01"]);
    expect(eTrans.doppelteDaten).toEqual(["2027-01-01"]);
    expect(pruefeAltplanPlausibilitaet(eTrans, m).plausibel).toBe(false);
  });
});
