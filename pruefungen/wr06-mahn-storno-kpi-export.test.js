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
    expect(STANDARD_MAHNSTUFEN.map((s) => [s.stufe, s.schluessel, s.tagNachFaelligkeit])).toEqual([
      [0, "info", 0],
      [1, "erinnerung_1", 3],
      [2, "erinnerung_2", 7],
      [3, "lesen_export_hinweis", 14],
    ]);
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
    expect(p1.naechsteMahnstufe.schluessel).toBe("lesen_export_hinweis");
    expect(p1.naechsteMahnstufe.tagNachFaelligkeit).toBe(14);
    expect(op.posten.find((p) => p.rechnungId === "re-5")).toMatchObject({ mahnungGestoppt: true, stoppGrund: "in_klaerung", naechsteMahnstufe: null });

    // Bereits vermerkte höchste Mahnstufe verhindert Rückschritt in offenePostenBerechnen (Monotonie)
    const zMitVerlauf = {
      ...z,
      mahnverlauf: [{ id: "mv-1", rechnungId: "re-1", mandantId: "m-a", stufe: 3, schluessel: "lesen_export_hinweis", datum: "2027-02-01", mahngebuehrCent: 0 }],
    };
    const opNachStufe = offenePostenBerechnen(zMitVerlauf, { stichtag: "2027-02-10", verzugAuswertenFn: verzugFn });
    expect(opNachStufe.posten.find((p) => p.rechnungId === "re-1").naechsteMahnstufe).toBeNull();
    const zMitStufe1 = {
      ...z,
      mahnverlauf: [{ id: "mv-2", rechnungId: "re-1", mandantId: "m-a", stufe: 1, schluessel: "erinnerung_1", datum: "2027-02-01", mahngebuehrCent: 0 }],
    };
    const opNachStufe1 = offenePostenBerechnen(zMitStufe1, { stichtag: "2027-02-10", verzugAuswertenFn: verzugFn });
    expect(opNachStufe1.posten.find((p) => p.rechnungId === "re-1").naechsteMahnstufe.schluessel).toBe("lesen_export_hinweis");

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

    // ZIP-Dokumentpaket + Traversal-Schutz (Aggregatbericht ohne DATEV EXTF, Journal mit DATEV EXTF)
    const zipPaket = exportErzeugen({ art: "jahresauswertung", format: "zip", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31" });
    const paketEntries = zipLesen(zipPaket.daten);
    expect(paketEntries.has("meta.json")).toBe(true);
    expect(paketEntries.size).toBe(3);
    expect(JSON.parse(paketEntries.get("meta.json").toString("utf8")).enthaeltDatevExtf).toBe(false);

    const journalZip = exportErzeugen({ art: "rechnungsjournal", format: "zip", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31" });
    const journalEntries = zipLesen(journalZip.daten);
    expect(journalEntries.size).toBe(4);
    expect([...journalEntries.keys()].some((k) => k.endsWith("-datev-extf.csv"))).toBe(true);
    expect(() => zipArchivErstellen([{ name: "../evil.csv", daten: "x" }])).toThrow();
    expect(() => zipArchivErstellen([{ name: "ok.csv", daten: "1" }, { name: "ok.csv", daten: "2" }])).toThrow();
  });

  it("sichert Review-Runde-1-Invarianten ab (Übererstattung nach RL, Mandant/Währung, DATEV-Grenzen, CSV-Bypass, Entwurf/Test/Orphan-Filter, PII-Scrub)", () => {
    // P1 #1: Übererstattung und Über-Rücklastschrift nach Rücklastschrift blockieren
    let z = basisZustand();
    z = zahlungVerbuchen(z, { ereignisId: "rl-p1", rechnungId: "re-1", betragCent: 11900, datum: "2027-01-10", referenz: "PAY-RL", urheber: "bank" }).zustand;
    z = zahlungVerbuchen(z, { ereignisId: "rl-e1", rechnungId: "re-1", betragCent: 11900, art: "ruecklastschrift", datum: "2027-01-12", referenz: "RL-MD06", urheber: "bank" }).zustand;
    expect(zahlungVerbuchen(z, { ereignisId: "rl-ref", rechnungId: "re-1", betragCent: 100, art: "erstattung", datum: "2027-01-14", referenz: "REF-BAD", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "UEBERERSTATTUNG_GESPERRT" });
    expect(zahlungVerbuchen(z, { ereignisId: "rl-e2", rechnungId: "re-1", betragCent: 100, art: "ruecklastschrift", datum: "2027-01-14", referenz: "RL-2", urheber: "bank" }))
      .toMatchObject({ ok: false, code: "RUECKLASTSCHRIFT_KLAERUNG_ERFORDERLICH" });

    // P1 #2: Mandant- und Währungsprüfung sowie fail-closed bei ungültiger Rechnungswährung
    expect(zahlungVerbuchen(z, { ereignisId: "mk-1", rechnungId: "re-2", mandantId: "m-b", betragCent: 1000, datum: "2027-01-10", referenz: "REF", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "MANDANT_KONFLIKT" });
    expect(zahlungVerbuchen(z, { ereignisId: "wk-1", rechnungId: "re-2", waehrung: "USD", betragCent: 1000, datum: "2027-01-10", referenz: "REF", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "WAEHRUNG_ABWEICHEND" });
    expect(stornoErstellen(z, { ereignisId: "sm-1", rechnungId: "re-2", mandantId: "m-b", korrekturNummer: "ST-MK", grund: "Falscher Mandant muss blockiert werden.", datum: "2027-01-10", urheber: "ops" }))
      .toMatchObject({ ok: false, code: "MANDANT_KONFLIKT" });
    expect(teilkorrekturErstellen(z, {
      ereignisId: "tw-1", rechnungId: "re-2", waehrung: "USD", korrekturNummer: "TK-WK",
      betragNettoCent: 1000, betragBruttoCent: 1190, grund: "Falsche Währung muss blockiert werden.", datum: "2027-01-10", urheber: "ops",
    })).toMatchObject({ ok: false, code: "WAEHRUNG_ABWEICHEND" });
    expect(() => zustandErstellen({
      rechnungen: [{ id: "re-bad-w", mandantId: "m-a", rechnungsNummer: "RE-BAD", ausgestelltAm: "2027-01-01", nettoCent: 100, bruttoCent: 119, waehrung: "EURO" }],
    })).toThrow();
    expect(() => zustandErstellen({
      rechnungen: [{ id: "re-empty-w", mandantId: "m-a", rechnungsNummer: "RE-EMPTY", ausgestelltAm: "2027-01-01", nettoCent: 100, bruttoCent: 119, waehrung: "" }],
    })).toThrow();

    // P1 #3 & #4: Gemischte Währungen in KPIs, Nicht-EUR und Aggregatberichte in DATEV EXTF sperren
    const zMixed = zustandErstellen({
      rechnungen: [
        { id: "re-eur", mandantId: "m-a", rechnungsNummer: "RE-EUR", ausgestelltAm: "2027-01-01", nettoCent: 10000, bruttoCent: 11900, waehrung: "EUR" },
        { id: "re-usd", mandantId: "m-b", rechnungsNummer: "RE-USD", ausgestelltAm: "2027-01-02", nettoCent: 20000, bruttoCent: 20000, waehrung: "USD" },
      ],
    });
    expect(() => betreiberKpisBerechnen({ zustand: zMixed, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" }))
      .toThrow("GEMISCHTE_WAEHRUNGEN");
    const eurOnly = betreiberKpisBerechnen({ zustand: zMixed, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EUR" });
    expect(eurOnly).toMatchObject({ waehrung: "EUR", fakturiertNettoCent: 10000, fakturiertBruttoCent: 11900 });
    expect(() => betreiberKpisBerechnen({ zustand: zMixed, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EURO" }))
      .toThrow("WAEHRUNG_UNGUELTIG");
    expect(() => exportErzeugen({ art: "rechnungsjournal", format: "datev_extf", zustand: zMixed, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" }))
      .toThrow("DATEV_NUR_EUR_UNTERSTUETZT");
    expect(() => exportErzeugen({ art: "jahresauswertung", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-12-31" }))
      .toThrow("DATEV_AGGREGAT_NICHT_ERLAUBT");
    expect(() => exportErzeugen({ art: "monatsauswertung", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" }))
      .toThrow("DATEV_AGGREGAT_NICHT_ERLAUBT");

    // P1 #5: CSV-Formel-Injection-Bypässe mit führendem CR/LF/Whitespace/Tab/BOM
    expect(csvFormelNeutralisieren("\r=1+1")).toBe("' =1+1");
    expect(csvFormelNeutralisieren("\n=1+1")).toBe("' =1+1");
    expect(csvFormelNeutralisieren("   =1+1")).toBe("'   =1+1");
    expect(csvFormelNeutralisieren("\t@SUM(A1)")).toBe("'\t@SUM(A1)");
    expect(csvFormelNeutralisieren("\uFEFF+1+1")).toBe("'+1+1");
    expect(csvFormelNeutralisieren("  -2+3")).toBe("'  -2+3");

    // P2 #6: Entwurf-, Test- und Orphan-Korrekturen/Buchungen dringen weder in KPIs noch in Journale ein
    const zFilter = {
      rechnungen: [
        ...basisZustand().rechnungen,
        { id: "re-test", mandantId: "m-t", rechnungsNummer: "TEST-1", ausgestelltAm: "2027-01-15", faelligAm: "2027-01-29", zahlungszielTage: 14, nettoCent: 50000, bruttoCent: 59500, waehrung: "EUR", istEntwurf: false, istTestrechnung: true, inKlaerung: false, mahnstopp: false },
      ],
      korrekturBelege: [
        { id: "kb-ent", ereignisId: "kbe", art: "storno", ursprungsRechnungId: "re-entwurf", ursprungsNummer: "ENT-1", mandantId: "m-a", korrekturNummer: "ST-ENT", grund: "Entwurfsstorno darf nicht erscheinen.", datum: "2027-01-16", betragNettoCent: -99900, betragBruttoCent: -118881, waehrung: "EUR" },
        { id: "kb-test", ereignisId: "kbt", art: "storno", ursprungsRechnungId: "re-test", ursprungsNummer: "TEST-1", mandantId: "m-t", korrekturNummer: "ST-TEST", grund: "Teststorno darf nicht erscheinen.", datum: "2027-01-16", betragNettoCent: -50000, betragBruttoCent: -59500, waehrung: "EUR" },
        { id: "kb-orph", ereignisId: "kbo", art: "storno", ursprungsRechnungId: "re-missing", ursprungsNummer: "MISS-1", mandantId: "m-x", korrekturNummer: "ST-ORPH", grund: "Orphan-Storno darf nicht erscheinen.", datum: "2027-01-16", betragNettoCent: -10000, betragBruttoCent: -11900, waehrung: "EUR" },
      ],
      buchungen: [
        { id: "b-ent", ereignisId: "be", art: "zahlung", quelle: "manuell", rechnungId: "re-entwurf", rechnungsNummer: "ENT-1", mandantId: "m-a", datum: "2027-01-16", betragCent: 118881, waehrung: "EUR", referenz: "REF-ENT" },
        { id: "b-test", ereignisId: "bt", art: "zahlung", quelle: "manuell", rechnungId: "re-test", rechnungsNummer: "TEST-1", mandantId: "m-t", datum: "2027-01-16", betragCent: 59500, waehrung: "EUR", referenz: "REF-TEST" },
        { id: "b-orph", ereignisId: "bo", art: "zahlung", quelle: "manuell", rechnungId: "re-missing", rechnungsNummer: "MISS-1", mandantId: "m-x", datum: "2027-01-16", betragCent: 9999, waehrung: "EUR", referenz: "REF-ORPH" },
      ],
      mahnverlauf: [],
      ereignisIds: [],
      audit: [],
    };
    const kpiFilter = betreiberKpisBerechnen({ zustand: zFilter, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(kpiFilter).toMatchObject({ fakturiertNettoCent: 53000, fakturiertBruttoCent: 63070, eingegangenCent: 0 });
    const reCsv = exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: zFilter, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(reCsv.daten).not.toContain("ST-ENT");
    expect(reCsv.daten).not.toContain("ST-TEST");
    expect(reCsv.daten).not.toContain("ST-ORPH");
    expect(reCsv.daten).not.toContain("TEST-1");
    const zaCsv = exportErzeugen({ art: "zahlungsjournal", format: "csv", zustand: zFilter, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(zaCsv.daten).not.toContain("REF-ENT");
    expect(zaCsv.daten).not.toContain("REF-TEST");
    expect(zaCsv.daten).not.toContain("REF-ORPH");
    const opCsv = exportErzeugen({ art: "offene_posten", format: "csv", zustand: zFilter, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(opCsv.daten).not.toContain("TEST-1");

    // P3: PII-Scrub auf Mandant/Nummern/EreignisId/Referenz ohne Beschädigung normaler Nummern
    const zPii = zustandErstellen({
      rechnungen: [{
        id: "re-pii", mandantId: `m-${SYNTH_IBAN}`, rechnungsNummer: "RE-2027-001",
        ausgestelltAm: "2027-01-01", nettoCent: 1000, bruttoCent: 1190,
      }],
    });
    const zPii2 = zahlungVerbuchen(zPii, {
      ereignisId: "ops@example.invalid", rechnungId: "re-pii", betragCent: 1190,
      datum: "2027-01-05", referenz: `Mail ops@example.invalid IBAN ${SYNTH_IBAN}`, urheber: "ops",
    }).zustand;
    const piiCsv = exportErzeugen({ art: "zahlungsjournal", format: "csv", zustand: zPii2, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(piiCsv.daten).toContain("RE-2027-001");
    expect(piiCsv.daten).not.toContain(SYNTH_IBAN);
    expect(piiCsv.daten).not.toContain("ops@example.invalid");
  });

  it("härtet CSV/DATEV-Exporte gegen Komma-/Tab-Splitting sowie führende Format-/Steuerzeichen (CWE-1236, W-R20)", () => {
    expect(csvFormelNeutralisieren("\u200B=CMD|calc")).toBe("'\u200B=CMD|calc");
    expect(csvFormelNeutralisieren("\x01=CMD|calc")).toBe("'\x01=CMD|calc");
    expect(csvFormelNeutralisieren('"=CMD|calc')).toBe(`'"=CMD|calc`);
    expect(csvFormelNeutralisieren("\t=TAB()")).toBe("'\t=TAB()");
    expect(csvFormelNeutralisieren("\r=CR()")).toBe("' =CR()");
    expect(csvFormelNeutralisieren("\n=LF()")).toBe("' =LF()");
    expect(csvFormelNeutralisieren("RE-2027-001")).toBe("RE-2027-001");

    let z = zustandErstellen({
      rechnungen: [{
        id: "re-cwe", mandantId: "m-cwe", rechnungsNummer: "RE-2027-777",
        ausgestelltAm: "2027-01-01", nettoCent: 1000, bruttoCent: 1190, waehrung: "EUR",
      }],
    });
    z = zahlungVerbuchen(z, {
      ereignisId: "cwe-1", rechnungId: "re-cwe", betragCent: 500,
      datum: "2027-01-05", referenz: "a,=CMD|x", urheber: "ops",
    }).zustand;
    z = zahlungVerbuchen(z, {
      ereignisId: "cwe-2", rechnungId: "re-cwe", betragCent: 690,
      datum: "2027-01-06", referenz: "\u200B=CMD|calc", urheber: "ops",
    }).zustand;

    const csv = exportErzeugen({
      art: "zahlungsjournal", format: "csv", zustand: z,
      zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31",
    });
    expect(csv.daten).toContain('"a,=CMD|x"');
    expect(csv.daten).toContain("'\u200B=CMD|calc");
    expect(csv.daten).not.toMatch(/;a,=CMD\|x(\r?\n|$)/);
    expect(csv.daten).not.toMatch(/;\u200B=CMD\|calc(\r?\n|$)/);
  });

  it("klammert Testrechnungen standardmäßig aus OP-/Alterungssummen aus (Parität zu KPIs) und erlaubt inklusiveTestrechnungen", () => {
    const z = zustandErstellen({
      rechnungen: [
        { id: "re-echt", mandantId: "m-1", rechnungsNummer: "RE-2027-100", ausgestelltAm: "2027-01-01", nettoCent: 10000, bruttoCent: 11900, waehrung: "EUR" },
        { id: "re-test", mandantId: "m-t", rechnungsNummer: "TEST-2027-001", ausgestelltAm: "2027-01-01", nettoCent: 50000, bruttoCent: 59500, waehrung: "EUR", istTestrechnung: true },
        { id: "re-entwurf", mandantId: "m-e", rechnungsNummer: "ENT-2027-001", ausgestelltAm: "2027-01-01", nettoCent: 20000, bruttoCent: 23800, waehrung: "EUR", istEntwurf: true },
      ],
    });

    const opStandard = offenePostenBerechnen(z, { stichtag: "2027-02-10" });
    const kpis = betreiberKpisBerechnen({ zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", stichtag: "2027-02-10" });
    expect(opStandard.posten.map((p) => p.rechnungId)).toEqual(["re-echt"]);
    expect(opStandard.summeOffenCent).toBe(11900);
    expect(opStandard.summeUeberfaelligCent).toBe(11900);
    expect(opStandard.summeOffenCent).toBe(kpis.offenCent);
    expect(opStandard.alterung.reduce((s, b) => s + b.betragCent, 0)).toBe(11900);

    const opMitTest = offenePostenBerechnen(z, { stichtag: "2027-02-10", inklusiveTestrechnungen: true });
    expect(opMitTest.posten.map((p) => p.rechnungId)).toEqual(["re-echt", "re-test"]);
    expect(opMitTest.summeOffenCent).toBe(71400);
    expect(opMitTest.posten.find((p) => p.rechnungId === "re-test")).toMatchObject({
      mahnungGestoppt: true,
      stoppGrund: "testrechnung",
    });
  });

  it("erzeugt korrekte DATEV-EXTF Soll/Haben-Kennzeichen (Gutschrift, Storno, Teilerstattung, RL), überspringt 0-EUR-Belege und escapet Sonderzeichen/Umlaute/CRLF", () => {
    let z = zustandErstellen({
      rechnungen: [
        { id: "re-1", mandantId: 'Müller; "GmbH"\r\n=1+1', rechnungsNummer: "RE-2027-001", ausgestelltAm: "2027-01-02", faelligAm: "2027-01-16", nettoCent: 10000, bruttoCent: 11900, waehrung: "EUR" },
        { id: "re-2", mandantId: "Klinik Süd", rechnungsNummer: "RE-2027-002", ausgestelltAm: "2027-01-03", faelligAm: "2027-01-17", nettoCent: 20000, bruttoCent: 23800, waehrung: "EUR" },
        { id: "re-null", mandantId: "Inklusiv GmbH", rechnungsNummer: "RE-2027-000", ausgestelltAm: "2027-01-04", faelligAm: "2027-01-18", nettoCent: 0, bruttoCent: 0, waehrung: "EUR" },
      ],
    });
    z = gutschriftErstellen(z, {
      ereignisId: "gs-1", rechnungId: "re-1", korrekturNummer: "GS-2027-001",
      betragNettoCent: 2000, betragBruttoCent: 2380,
      grund: "Kulanz-Gutschrift äöüÄÖÜß; \"Test\"", datum: "2027-01-08", urheber: "ops",
    }).zustand;
    z = stornoErstellen(z, {
      ereignisId: "st-1", rechnungId: "re-2", korrekturNummer: "ST-2027-001",
      grund: "Vollstorno wegen Auftragskorrektur.", datum: "2027-01-09", urheber: "ops",
    }).zustand;
    z = zahlungVerbuchen(z, {
      ereignisId: "z-1", rechnungId: "re-1", betragCent: 9520,
      datum: "2027-01-10", referenz: "SEPA-1", urheber: "bank",
    }).zustand;
    z = zahlungVerbuchen(z, {
      ereignisId: "er-1", rechnungId: "re-1", betragCent: 1000, art: "erstattung",
      datum: "2027-01-12", referenz: "REF-TEIL", urheber: "ops",
    }).zustand;
    z = zahlungVerbuchen(z, {
      ereignisId: "rl-1", rechnungId: "re-1", betragCent: 5000, art: "ruecklastschrift",
      datum: "2027-01-14", referenz: "RL-MD06", urheber: "bank",
    }).zustand;

    // CSV behält 0-EUR-Beleg für Prüfpfad; DATEV EXTF überspringt 0,00 EUR mit exakter Zeilenanzahl
    const rjCsv = exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(rjCsv.zeilenAnzahl).toBe(5);
    expect(rjCsv.daten).toContain("RE-2027-000");

    const rjDatev = exportErzeugen({ art: "rechnungsjournal", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", erstellungsDatum: "2027-01-31" });
    expect(rjDatev.zeilenAnzahl).toBe(4);
    const rjLines = rjDatev.daten.slice(1).split("\r\n").filter(Boolean);
    expect(rjLines).toHaveLength(6); // 2 Kopfzeilen + 4 Buchungszeilen (0-EUR übersprungen, kein CRLF-Splitting!)
    expect(rjDatev.daten).not.toContain("RE-2027-000");
    expect(rjDatev.daten).toContain('119,00;"S";"EUR";10000;8400;0201;RE-2027-001;"Rechnung Müller; ""GmbH"" =1+1"');
    expect(rjDatev.daten).toContain('23,80;"H";"EUR";10000;8400;0801;GS-2027-001;');
    expect(rjDatev.daten).toContain('238,00;"H";"EUR";10000;8400;0901;ST-2027-001;');

    // Zahlungsjournal DATEV: Zahlung = S, Teil-Erstattung = H, Rücklastschrift = H
    const zjDatev = exportErzeugen({ art: "zahlungsjournal", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(zjDatev.zeilenAnzahl).toBe(3);
    expect(zjDatev.daten).toContain('95,20;"S";"EUR";10000;8400;1001;');
    expect(zjDatev.daten).toContain('10,00;"H";"EUR";10000;8400;1201;');
    expect(zjDatev.daten).toContain('50,00;"H";"EUR";10000;8400;1401;');

    // Offene Posten DATEV: Belegdatum nutzt echtes FaelligAm (16.01.) statt zeitraumBis (31.01.)
    const opDatev = exportErzeugen({ art: "offene_posten", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", stichtag: "2027-01-20" });
    expect(opDatev.zeilenAnzahl).toBe(1);
    expect(opDatev.daten).toContain('60,00;"S";"EUR";10000;8400;1601;RE-2027-001;');
  });

  it("filtert waehrung konsistent in Journal- und OP-Exporten und weist ungültige Währungscodes ab", () => {
    let z = zustandErstellen({
      rechnungen: [
        { id: "re-eur", mandantId: "m-eur", rechnungsNummer: "RE-EUR-1", ausgestelltAm: "2027-01-02", faelligAm: "2027-01-16", nettoCent: 10000, bruttoCent: 11900, waehrung: "EUR" },
        { id: "re-usd", mandantId: "m-usd", rechnungsNummer: "RE-USD-1", ausgestelltAm: "2027-01-03", faelligAm: "2027-01-17", nettoCent: 20000, bruttoCent: 20000, waehrung: "USD" },
      ],
    });
    z = zahlungVerbuchen(z, { ereignisId: "z-eur", rechnungId: "re-eur", betragCent: 5000, datum: "2027-01-05", referenz: "REF-EUR", urheber: "ops" }).zustand;
    z = zahlungVerbuchen(z, { ereignisId: "z-usd", rechnungId: "re-usd", betragCent: 7000, datum: "2027-01-06", referenz: "REF-USD", urheber: "ops" }).zustand;

    const rjCsv = exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EUR" });
    expect(rjCsv.zeilenAnzahl).toBe(1);
    expect(rjCsv.daten).toContain("RE-EUR-1");
    expect(rjCsv.daten).not.toContain("RE-USD-1");

    const rjDatev = exportErzeugen({ art: "rechnungsjournal", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EUR" });
    expect(rjDatev.zeilenAnzahl).toBe(1);
    expect(rjDatev.daten).toContain("RE-EUR-1");
    expect(rjDatev.daten).not.toContain("RE-USD-1");

    const zjCsv = exportErzeugen({ art: "zahlungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EUR" });
    expect(zjCsv.zeilenAnzahl).toBe(1);
    expect(zjCsv.daten).toContain("REF-EUR");
    expect(zjCsv.daten).not.toContain("REF-USD");

    const opCsv = exportErzeugen({ art: "offene_posten", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", stichtag: "2027-01-20", waehrung: "EUR" });
    expect(opCsv.zeilenAnzahl).toBe(1);
    expect(opCsv.daten).toContain("RE-EUR-1");
    expect(opCsv.daten).not.toContain("RE-USD-1");

    expect(() => exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", waehrung: "EURO" }))
      .toThrow("WAEHRUNG_UNGUELTIG");
  });
});
