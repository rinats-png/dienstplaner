/* ==========================================================================
   WR-06 — Korrekturen, Mahnwesen, Betreiber-KPIs & Buchhaltungsexporte
   (W-R13, W-R15, W-R16, W-R17, W-R20)

   Reine Tests mit festen ISO-Daten (ohne freie Systemuhr),
   0 Netz, 0 Fremdabhängigkeiten, 0 echte Kundendaten/IBANs.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { crc32, inflateRawSync } from "node:zlib";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  ZAHLUNGSZIEL_STANDARD_TAGE,
  KULANZ_TAGE,
  ZAHLUNG_STATUS,
  STANDARD_MAHNSTUFEN,
  zustandErstellen,
  rechnungSaldoBerechnen,
  zahlungVerbuchen,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  offenePostenBerechnen,
  mahnungAusloesen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  DATEV_HINWEIS,
  betreiberKpisBerechnen,
  csvFormelNeutralisieren,
  exportErzeugen,
  zipArchivErstellen,
} from "../server/lib/abrechnung/betreiber-kpi-export.mjs";

const SYNTH_IBAN = "DE00000000000000000099";

/** Kleiner reiner ZIP-Leser für den Round-Trip-Nachweis von XLSX & Dokumentpaket. */
function zipLesen(buf) {
  const eocdOffset = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocdOffset).toBeGreaterThanOrEqual(0);
  const anzahl = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  const eintraege = new Map();
  for (let i = 0; i < anzahl; i += 1) {
    expect(buf.readUInt32LE(pos)).toBe(0x02014b50);
    const erwarteteCrc = buf.readUInt32LE(pos + 16);
    const gepacktGroesse = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lokalOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(lokalOffset + 26);
    const lExtraLen = buf.readUInt16LE(lokalOffset + 28);
    const datenStart = lokalOffset + 30 + lNameLen + lExtraLen;
    const raw = inflateRawSync(buf.subarray(datenStart, datenStart + gepacktGroesse));
    expect(crc32(raw) >>> 0).toBe(erwarteteCrc);
    eintraege.set(name, raw);
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return eintraege;
}

function basisZustand() {
  return zustandErstellen({
    rechnungen: [
      { id: "re-1", mandantId: "m-a", rechnungsNummer: "RE-2027-001", ausgestelltAm: "2027-01-01", nettoCent: 10000, bruttoCent: 11900 },
      { id: "re-2", mandantId: "m-a", rechnungsNummer: "RE-2027-002", ausgestelltAm: "2027-01-02", nettoCent: 20000, bruttoCent: 23800 },
      { id: "re-3", mandantId: "m-b", rechnungsNummer: "RE-2027-003", ausgestelltAm: "2027-01-05", nettoCent: 5000, bruttoCent: 5950 },
      { id: "re-4", mandantId: "m-b", rechnungsNummer: "RE-2027-004", ausgestelltAm: "2027-01-10", nettoCent: 10000, bruttoCent: 11900 },
      { id: "re-5", mandantId: "m-c", rechnungsNummer: "RE-2027-005", ausgestelltAm: "2027-01-15", nettoCent: 8000, bruttoCent: 9520, inKlaerung: true },
      { id: "re-entwurf", mandantId: "m-a", rechnungsNummer: "ENT-1", ausgestelltAm: "2027-01-15", nettoCent: 99900, bruttoCent: 118881, istEntwurf: true },
    ],
  });
}

describe("WR-06: Zahlungsstatus, Korrekturen & Mahnwesen", () => {
  it("hält harte Vorgaben ein (AUTO_MAHNUNG_LIVE_FREIGEGEBEN=false, 14/14 Tage, Mahngebühr 0 Cent)", () => {
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    expect(ZAHLUNG_STATUS).toEqual([
      "offen", "teilbezahlt", "bezahlt", "ueberfaellig", "storniert", "erstattet", "ruecklastschrift",
    ]);
    expect(STANDARD_MAHNSTUFEN.every((s) => s.mahngebuehrCent === 0)).toBe(true);
  });

  it("deckt alle 7 Zahlungsstatus, Teilzahlung, Erstattung, Rücklastschrift & Duplikat-Schutz ab", () => {
    let z = basisZustand();
    expect(rechnungSaldoBerechnen(z, "re-1", { stichtag: "2027-01-10" }).status).toBe("offen");
    expect(rechnungSaldoBerechnen(z, "re-1", { stichtag: "2027-01-20" }).status).toBe("ueberfaellig");

    // Teilzahlung -> bezahlt -> Duplikat-Schutz
    const teil = zahlungVerbuchen(z, { ereignisId: "ev-1", rechnungId: "re-1", betragCent: 5000, datum: "2027-01-10", referenz: "BANK-1", quelle: "auto", urheber: "system:bank" });
    expect(teil.ok).toBe(true);
    expect(teil.saldo.status).toBe("teilbezahlt");
    z = teil.zustand;

    const dup = zahlungVerbuchen(z, { ereignisId: "ev-1", rechnungId: "re-1", betragCent: 5000, datum: "2027-01-10", referenz: "BANK-1", urheber: "system:bank" });
    expect(dup).toMatchObject({ ok: false, code: "DUPLIKAT_EREIGNIS" });

    const voll = zahlungVerbuchen(z, { ereignisId: "ev-2", rechnungId: "re-1", betragCent: 6900, datum: "2027-01-12", referenz: "BANK-2", urheber: "manuell:ops" });
    expect(voll.ok).toBe(true);
    expect(voll.saldo.status).toBe("bezahlt");
    z = voll.zustand;

    // Vollständige Erstattung -> erstattet
    const erst = zahlungVerbuchen(z, { ereignisId: "ev-3", rechnungId: "re-1", betragCent: 11900, art: "erstattung", datum: "2027-01-18", referenz: "REF-1", urheber: "manuell:ops" });
    expect(erst.ok).toBe(true);
    expect(erst.saldo.status).toBe("erstattet");
    z = erst.zustand;
    expect(zahlungVerbuchen(z, { ereignisId: "ev-4", rechnungId: "re-1", betragCent: 100, art: "erstattung", datum: "2027-01-19", referenz: "REF-2", urheber: "manuell:ops" }))
      .toMatchObject({ ok: false, code: "UEBERERSTATTUNG_GESPERRT" });

    // Rücklastschrift
    z = zahlungVerbuchen(z, { ereignisId: "ev-5", rechnungId: "re-2", betragCent: 23800, datum: "2027-01-10", referenz: "SEPA-1", urheber: "system:bank" }).zustand;
    const rl = zahlungVerbuchen(z, { ereignisId: "ev-6", rechnungId: "re-2", betragCent: 23800, art: "ruecklastschrift", datum: "2027-01-14", referenz: "RL-MD06", urheber: "system:bank" });
    expect(rl.ok).toBe(true);
    expect(rl.saldo.status).toBe("ruecklastschrift");
    z = rl.zustand;

    // Vollstorno -> storniert
    const st = stornoErstellen(z, { ereignisId: "ev-7", rechnungId: "re-3", korrekturNummer: "ST-2027-001", grund: "Vertrag fristgerecht vor Leistungsbeginn widerrufen.", datum: "2027-01-10", urheber: "betreiber:fin" });
    expect(st.ok).toBe(true);
    expect(st.saldo.status).toBe("storniert");
    expect(st.beleg).toMatchObject({ ursprungsRechnungId: "re-3", ursprungsNummer: "RE-2027-003", unveraenderlich: true, betragBruttoCent: -5950 });
  });

  it("schützt ausgestellte Rechnungen (Unveränderlichkeit, Pflichtgrund, kein Doppelstorno, keine Überkorrektur)", () => {
    let z = basisZustand();
    const origSnapshot = structuredClone(z.rechnungen[0]);

    expect(stornoErstellen(z, { ereignisId: "k-0", rechnungId: "re-1", korrekturNummer: "ST-0", grund: "zu kurz", datum: "2027-01-20", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "GRUND_ZU_KURZ" });

    const tk = teilkorrekturErstellen(z, {
      ereignisId: "k-1", rechnungId: "re-1", korrekturNummer: "TK-1", betragNettoCent: 4000, betragBruttoCent: 4760,
      grund: "Anteilige Preisanpassung wegen Tarifwechsel im Januar.", datum: "2027-01-20", urheber: "ops",
    });
    expect(tk.ok).toBe(true);
    z = tk.zustand;
    expect(z.rechnungen[0]).toEqual(origSnapshot);

    // Überkorrektur geblockt
    expect(gutschriftErstellen(z, {
      ereignisId: "k-2", rechnungId: "re-1", korrekturNummer: "GS-BAD", betragNettoCent: 7000, betragBruttoCent: 8330,
      grund: "Zu hohe Gutschrift muss abgewiesen werden.", datum: "2027-01-21", urheber: "ops",
    })).toMatchObject({ ok: false, code: "UEBERKORREKTUR_GESPERRT" });

    // Zulässige Gutschrift über den Rest
    const gs = gutschriftErstellen(z, {
      ereignisId: "k-3", rechnungId: "re-1", korrekturNummer: "GS-OK", betragNettoCent: 6000, betragBruttoCent: 7140,
      grund: "Kulanzgutschrift für verbleibenden Rechnungsbetrag.", datum: "2027-01-21", urheber: "ops",
    });
    expect(gs.ok).toBe(true);
    expect(gs.saldo.offenerSaldoCent).toBe(0);
    z = gs.zustand;

    // Doppelstorno auf re-2 blockiert
    const s1 = stornoErstellen(z, { ereignisId: "s-1", rechnungId: "re-2", korrekturNummer: "ST-2", grund: "Rechnung irrtümlich doppelt erstellt worden.", datum: "2027-01-20", urheber: "ops" });
    expect(s1.ok).toBe(true);
    expect(stornoErstellen(s1.zustand, { ereignisId: "s-2", rechnungId: "re-2", korrekturNummer: "ST-2B", grund: "Zweiter Stornoversuch muss fehlschlagen.", datum: "2027-01-21", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "BEREITS_STORNIERT" });
  });

  it("stoppt Mahnungen sofort bei Zahlung/Klärung, nutzt injizierbares verzugAuswertenFn und blockiert Live-Mahnungen", () => {
    let z = basisZustand();
    const verzugFn = (r, tag) => ({ tageSeitFaellig: tag === "2027-02-10" ? 25 : 0, leseUndExportNur: tag === "2027-02-10" });
    const op = offenePostenBerechnen(z, { stichtag: "2027-02-10", verzugAuswertenFn: verzugFn });
    expect(op.autoMahnungLiveFreigegeben).toBe(false);
    const p1 = op.posten.find((p) => p.rechnungId === "re-1");
    expect(p1).toMatchObject({ mahnungGestoppt: false, mahngebuehrCent: 0, leseUndExportNur: true });
    expect(p1.naechsteMahnstufe.schluessel).toBe("mahnung_1");
    expect(op.posten.find((p) => p.rechnungId === "re-5")).toMatchObject({ mahnungGestoppt: true, stoppGrund: "in_klaerung", naechsteMahnstufe: null });

    // Nach Zahlung verschwindet re-1 aus offenen Posten
    z = zahlungVerbuchen(z, { ereignisId: "mz-1", rechnungId: "re-1", betragCent: 11900, datum: "2027-02-09", referenz: "BANK-OK", urheber: "ops" }).zustand;
    const opNach = offenePostenBerechnen(z, { stichtag: "2027-02-10", verzugAuswertenFn: verzugFn });
    expect(opNach.posten.some((p) => p.rechnungId === "re-1")).toBe(false);

    // Live-Auslösung fail-closed auch bei explizitem liveFreigegeben:true solange Konstante false ist
    expect(mahnungAusloesen(z, { rechnungId: "re-2", stichtag: "2027-02-10", stufe: 1, urheber: "ops", liveFreigegeben: true }))
      .toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });
  });
});

describe("WR-06: Betreiber-KPIs & Buchhaltungsexporte (CSV, DATEV EXTF, XLSX, ZIP)", () => {
  it("trennt Vertragsprognose, fakturierten Umsatz (netto um Stornos), Cash-Eingang und Forderungen exakt", () => {
    let z = basisZustand();
    z = zahlungVerbuchen(z, { ereignisId: "e-pay", rechnungId: "re-1", betragCent: 11900, datum: "2027-01-12", referenz: "PAY-1", urheber: "bank" }).zustand;
    z = stornoErstellen(z, { ereignisId: "e-st", rechnungId: "re-3", korrekturNummer: "ST-3", grund: "Vollstorno wegen Testfehler im Auftrag.", datum: "2027-01-16", urheber: "ops" }).zustand;
    z = zahlungVerbuchen(z, { ereignisId: "e-pay2", rechnungId: "re-2", betragCent: 23800, datum: "2027-01-14", referenz: "PAY-2", urheber: "bank" }).zustand;
    z = zahlungVerbuchen(z, { ereignisId: "e-rl", rechnungId: "re-2", betragCent: 23800, art: "ruecklastschrift", datum: "2027-01-18", referenz: "RL-2", urheber: "bank" }).zustand;

    const kpis = betreiberKpisBerechnen({
      zustand: z,
      vertraege: [
        { id: "v-1", status: "aktiv", monatspreisNettoCent: 15900, beginnAm: "2027-01-01" },
        { id: "v-2", status: "aktiv", monatspreisNettoCent: 29900, beginnAm: "2026-06-01" },
        { id: "v-pilot", status: "aktiv", istPilot: true, monatspreisNettoCent: 15900, beginnAm: "2026-12-20", pilotEndetAm: "2027-02-10" },
        { id: "v-kuend", status: "gekuendigt", monatspreisNettoCent: 6900, beginnAm: "2026-01-01", gekuendigtAm: "2027-01-10", gekuendigtZum: "2027-01-31" },
      ],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    });

    // Vertragsprognose (nur zahlende aktive Verträge, ohne Pilot/gekündigt)
    expect(kpis.mrrCent).toBe(45800);
    expect(kpis.arrCent).toBe(549600);
    expect(kpis.prognose12MonateCent).toBe(549600);
    // Fakturiert (ohne Entwurf, abzgl. Storno re-3)
    expect(kpis.fakturiertNettoCent).toBe(48000);
    expect(kpis.fakturiertBruttoCent).toBe(57120);
    // Cash (re-1 bezahlt, re-2 bezahlt - rückbelastet = 0)
    expect(kpis.eingegangenCent).toBe(11900);
    // Forderungen (re-2 23800 + re-4 11900 + re-5 9520)
    expect(kpis.offenCent).toBe(45220);
    expect(kpis.ueberfaelligCent).toBe(35700);
    expect(kpis).toMatchObject({ aktiveVertraege: 3, neukunden: 1, kuendigungen: 1, auslaufendePiloten: 1, fehlgeschlageneAbbuchungen: 1 });
  });

  it("neutralisiert CSV-Formel-Injection, erzeugt DATEV EXTF (ohne Zertifizierungsanspruch), XLSX & ZIP mit CRC32-Round-Trip", () => {
    expect(csvFormelNeutralisieren("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(csvFormelNeutralisieren("+1+1")).toBe("'+1+1");
    expect(csvFormelNeutralisieren("-2+3")).toBe("'-2+3");
    expect(csvFormelNeutralisieren("@SUM(A1)")).toBe("'@SUM(A1)");

    let z = basisZustand();
    z = stornoErstellen(z, {
      ereignisId: "inj-1", rechnungId: "re-3", korrekturNummer: "ST-INJ",
      grund: `=SUM(A1:A2) Korrektur mit IBAN ${SYNTH_IBAN}`, datum: "2027-01-12", urheber: "ops",
    }).zustand;
    z = zahlungVerbuchen(z, {
      ereignisId: "pay-1", rechnungId: "re-1", betragCent: 11900,
      datum: "2027-01-12", referenz: `=HYPERLINK("x")`, urheber: "ops",
    }).zustand;

    // UTF-8-BOM CSV mit Formel-Injection-Schutz
    const csv = exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(csv.daten.startsWith("\uFEFF")).toBe(true);
    expect(csv.daten).toContain("'=SUM(A1:A2)");
    expect(csv.daten).not.toContain(SYNTH_IBAN);

    // DATEV EXTF CSV (nicht zertifiziert!)
    const datev = exportErzeugen({ art: "rechnungsjournal", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", erstellungsDatum: "2027-01-31" });
    expect(datev.hinweis).toBe(DATEV_HINWEIS);
    expect(datev.daten).toContain('"EXTF";700;21;"Buchungsstapel"');
    expect(datev.daten).not.toContain(SYNTH_IBAN);

    // XLSX ZIP-Round-Trip + XML-Escaping
    const xlsx = exportErzeugen({ art: "zahlungsjournal", format: "xlsx", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    const xlsxEntries = zipLesen(xlsx.daten);
    expect(xlsxEntries.has("[Content_Types].xml")).toBe(true);
    expect(xlsxEntries.has("xl/worksheets/sheet1.xml")).toBe(true);
    const sheetXml = xlsxEntries.get("xl/worksheets/sheet1.xml").toString("utf8");
    expect(sheetXml).toContain("&apos;=HYPERLINK(&quot;x&quot;)");

    // ZIP-Dokumentpaket + Traversal-Schutz
    const zipPaket = exportErzeugen({ art: "jahresauswertung", format: "zip", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31" });
    const paketEntries = zipLesen(zipPaket.daten);
    expect(paketEntries.has("meta.json")).toBe(true);
    expect(paketEntries.size).toBe(4);
    expect(() => zipArchivErstellen([{ name: "../evil.csv", daten: "x" }])).toThrow();
    expect(() => zipArchivErstellen([{ name: "ok.csv", daten: "1" }, { name: "ok.csv", daten: "2" }])).toThrow();
  });
});
