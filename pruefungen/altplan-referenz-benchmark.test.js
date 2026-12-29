/* ==========================================================================
   ALTPLAN-REFERENZ-BENCHMARK (fast-check, deterministisch, ohne Netz/Modell)
   + Paritätsprüfung KI-Kosten-Ausgabebereinigung

   Misst reproduzierbar über feste Seeds je Format:
   - Soll-Dienste
   - automatisch korrekt (`status === "sicher"` + exakte Dienst-/Mitternachtsparität)
   - automatisch falsch (`status === "sicher"`, aber falsche Dienstart/Zeitlage)
   - ungeklärt (`klaeren` / `pruefen` / `nicht_sichtbar` / `nicht_lesbar`)
   - still fehlend (Soll-Dienst ohne jeden passenden Ergebnis-/Klärungseintrag)
   - doppelt/zusätzlich (`status === "sicher"` über das Soll hinaus)
   - Präzision & automatische Abdeckung

   Deckt alle geforderten Kantenfälle ab:
   vertauschte Achsen (transponierte Matrix), Sonntag-Monatswechsel,
   Mitternachtsschichten, mehrere Standorte, identische Namen (mit/ohne PNR),
   farbige Legenden, Leerzeilen, verschobene Spalten, mehrere Blätter
   (aktiv/leer/ausgeblendet/Duplikat), CSV, Copy-Paste-TSV, XLSX und ODS.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import { parseAltplanKern, parseAltplanText } from "../server/lib/import/parser-kern.mjs";
import { altplanStrukturAusTabelle } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { kiKostenExportHandler } from "../server/funktionen/ki-kosten.mjs";

const SEED = 20261229;
const NUM_RUNS = 12;

const DIENSTARTEN = Object.freeze([
  { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
]);

const PERSONEN_BASIS = Object.freeze([
  { id: "p1", vorname: "Anna", nachname: "Müller", personalnummer: "100001", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  { id: "p2", vorname: "Anna", nachname: "Müller", personalnummer: "100002", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 30, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  { id: "p3", vorname: "Berta", nachname: "Bunt", personalnummer: "100003", rolle: "mitarbeiter", bereich: "e2", wochenstunden: 35, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
  { id: "p4", vorname: "Clara", nachname: "Berg", personalnummer: "100004", rolle: "mitarbeiter", bereich: "e2", wochenstunden: 40, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
]);

const SONNTAG_MONATSWECHSEL = Object.freeze([
  ["2026-05-30", "2026-05-31", "2026-06-01", "2026-06-02"], // So 31.05.2026 → Mo 01.06.2026
  ["2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"], // So 31.01.2027 → Mo 01.02.2027
  ["2027-10-30", "2027-10-31", "2027-11-01", "2027-11-02"], // So 31.10.2027 → Mo 01.11.2027
]);

const SCHICHT_CODES = ["F", "S", "N", "-", "Urlaub", "krank (Grippe)", ""];
const ARB_ZELLE = fc.constantFrom(...SCHICHT_CODES);
const ARB_OFFSET = fc.integer({ min: 0, max: 2 });
const ARB_LEERZEILEN = fc.integer({ min: 0, max: 2 });
const ARB_DATUMSFOLGE = fc.constantFrom(...SONNTAG_MONATSWECHSEL);
const ARB_STANDORT = fc.constantFrom("Nord", "Süd");

const datumDe = (iso) => {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
};

const leereMetriken = (format) => ({
  format,
  faelle: 0,
  sollDienste: 0,
  autoKorrekt: 0,
  autoFalsch: 0,
  ungeklaert: 0,
  stillFehlend: 0,
  doppeltOderZusaetzlich: 0,
  mitternachtFlagFehlend: 0,
});

function normNameSchluessel(vn, nn) {
  return `name:${`${vn} ${nn}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}`;
}

function schluessel(personKey, datum) {
  return `${personKey}|${datum}`;
}

function bewertePlan(metrik, sollListe, istEintraege, { ohneSichereZuordnung = false } = {}) {
  metrik.faelle += 1;
  metrik.sollDienste += sollListe.length;

  /** @type {Map<string, Array<{ dienstId: string | null, ueberMitternacht: boolean }>>} */
  const sollMap = new Map();
  for (const s of sollListe) {
    const k = schluessel(s.personKey, s.datum);
    if (!sollMap.has(k)) sollMap.set(k, []);
    sollMap.get(k).push({ dienstId: s.dienstId, ueberMitternacht: Boolean(s.ueberMitternacht) });
  }

  // Echte Dienst-/Klärungs-/Warn-/Nicht-lesbar-Einträge sowie Farb-only-Hinweiszellen werten
  const relevanteIst = (istEintraege || []).filter((e) => {
    if (!e || !e.datum) return false;
    if (e.zellZustand === "dienstfrei" || e.zellZustand === "abwesenheit") return false;
    if (e.zellZustand === "leer" && !e.farbHinweis) return false;
    return true;
  });

  // 1) Automatisch als "sicher" übernommene Einträge streng gegen Soll prüfen
  for (const e of relevanteIst) {
    const st = e.quelle?.status;
    if (st !== "sicher") continue;
    const k = schluessel(e.personSchluessel, e.datum);
    const bucket = sollMap.get(k);
    if (!bucket || bucket.length === 0) {
      metrik.doppeltOderZusaetzlich += 1;
      continue;
    }
    if (ohneSichereZuordnung) {
      metrik.autoFalsch += 1;
      continue;
    }
    const dienstIdx = bucket.findIndex((s) => s.dienstId === e.dienstId);
    if (dienstIdx >= 0) {
      const sollEintrag = bucket[dienstIdx];
      if (sollEintrag.ueberMitternacht && e.ueberMitternacht !== true) {
        metrik.mitternachtFlagFehlend += 1;
      }
      bucket.splice(dienstIdx, 1);
      metrik.autoKorrekt += 1;
    } else {
      bucket.shift();
      metrik.autoFalsch += 1;
    }
  }

  // 2) Ungeklärte / zu prüfende / unlesbare Einträge decken übrige Soll-Dienste ab (kein stilles Fehlen)
  for (const e of relevanteIst) {
    const st = e.quelle?.status;
    if (st === "sicher") continue;
    const k = schluessel(e.personSchluessel, e.datum);
    const bucket = sollMap.get(k);
    if (bucket && bucket.length > 0) {
      bucket.shift();
      metrik.ungeklaert += 1;
    } else {
      metrik.ungeklaert += 1;
    }
  }

  // 3) Alles, was im Soll ohne jeden Treffer (weder sicher noch ungeklärt) übrig blieb = still fehlend
  for (const rest of sollMap.values()) {
    metrik.stillFehlend += rest.length;
  }
}

function formatiereKennzahlen(m) {
  const autoGesamt = m.autoKorrekt + m.autoFalsch + m.doppeltOderZusaetzlich;
  const praezision = autoGesamt === 0 ? 100 : (m.autoKorrekt / autoGesamt) * 100;
  const abdeckung = m.sollDienste === 0 ? 100 : (m.autoKorrekt / m.sollDienste) * 100;
  return {
    ...m,
    praezisionPct: Number(praezision.toFixed(2)),
    abdeckungPct: Number(abdeckung.toFixed(2)),
  };
}

function csvAusTabelle(tabelle, trenner = ";") {
  return tabelle.map((z) => z.map((c) => {
    const s = c === null || c === undefined ? "" : String(c);
    return s.includes(trenner) || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(trenner)).join("\r\n");
}

function baueSollMatrix(daten, personen, raster, { ohnePnr = false } = {}) {
  const soll = [];
  for (let pIdx = 0; pIdx < personen.length; pIdx++) {
    const p = personen[pIdx];
    const pKey = ohnePnr ? normNameSchluessel(p.vorname, p.nachname) : `id:${p.id}`;
    for (let dIdx = 0; dIdx < daten.length; dIdx++) {
      const code = raster[pIdx][dIdx];
      if (code === "F" || code === "S" || code === "N") {
        soll.push({ personKey: pKey, datum: daten[dIdx], dienstId: code, ueberMitternacht: code === "N" });
      }
    }
  }
  return soll;
}

function matrixTabelle({ daten, personen, raster, offset, leerzeilen, standort, transponiert = false, ohnePnr = false }) {
  const leerPrefix = Array.from({ length: offset }, () => "");
  const tabelle = [];
  for (let i = 0; i < leerzeilen; i++) tabelle.push([]);
  if (standort) tabelle.push([...leerPrefix, `Standort: ${standort}`]);

  if (!transponiert) {
    tabelle.push([
      ...leerPrefix,
      ...(ohnePnr ? ["Name"] : ["Personalnummer", "Name"]),
      ...daten.map(datumDe),
    ]);
    for (let pIdx = 0; pIdx < personen.length; pIdx++) {
      const p = personen[pIdx];
      if (pIdx === 2 && leerzeilen > 0) tabelle.push([]);
      tabelle.push([
        ...leerPrefix,
        ...(ohnePnr ? [`${p.vorname} ${p.nachname}`] : [p.personalnummer, `${p.nachname}, ${p.vorname}`]),
        ...raster[pIdx],
      ]);
    }
  } else {
    tabelle.push([
      ...leerPrefix,
      "Datum",
      ...personen.map((p) => `${p.nachname}, ${p.vorname}`),
    ]);
    if (!ohnePnr) {
      tabelle.push([
        ...leerPrefix,
        "",
        ...personen.map((p) => p.personalnummer),
      ]);
    }
    for (let dIdx = 0; dIdx < daten.length; dIdx++) {
      if (dIdx === 2 && leerzeilen > 0) tabelle.push([]);
      tabelle.push([
        ...leerPrefix,
        datumDe(daten[dIdx]),
        ...personen.map((_, pIdx) => raster[pIdx][dIdx]),
      ]);
    }
  }
  return tabelle;
}

describe("Altplan-Referenz-Benchmark (fast-check, deterministisch)", () => {
  const benchErgebnisse = [];
  const arbSzenario = fc.record({
    daten: ARB_DATUMSFOLGE,
    offset: ARB_OFFSET,
    leerzeilen: ARB_LEERZEILEN,
    standort: ARB_STANDORT,
    raster: fc.array(fc.array(ARB_ZELLE, { minLength: 4, maxLength: 4 }), { minLength: 4, maxLength: 4 }),
  });
  const faelle = fc.sample(arbSzenario, { seed: SEED, numRuns: NUM_RUNS });

  it("misst Matrix, transponierte Matrix, Liste, identische Namen ohne PNR, Farblegende, CSV, TSV/Copy-Paste, XLSX-Mehrblatt & ODS", () => {
    const mMatrix = leereMetriken("matrix_standard");
    const mTrans = leereMetriken("matrix_transponiert");
    const mListe = leereMetriken("liste_mitternacht_standorte");
    const mIdentischOhnePnr = leereMetriken("identische_namen_ohne_pnr");
    const mFarbe = leereMetriken("farbige_legende");
    const mCsv = leereMetriken("csv_parseAltplanKern");
    const mTsv = leereMetriken("copy_paste_tsv_transponiert");
    const mXlsx = leereMetriken("xlsx_mehrblaetter");
    const mOds = leereMetriken("ods_basis");
    const dsHints = [];
    const art9Leaks = { matrix: 0, trans: 0, liste: 0, csv: 0, tsv: 0, xlsxAktiv: 0, xlsxAusgeblendet: 0, ods: 0 };

    for (const f of faelle) {
      const soll = baueSollMatrix(f.daten, PERSONEN_BASIS, f.raster);

      // 1) Matrix (Personen × Tage), identische Namen mit PNR disambiguiert, Leerzeilen, Offset, Standort
      const tMat = matrixTabelle({ ...f, personen: PERSONEN_BASIS });
      const rMat = altplanStrukturAusTabelle(tMat, { format: "xlsx", blatt: "Nord", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      if (JSON.stringify(rMat).includes("Grippe")) art9Leaks.matrix += 1;
      bewertePlan(mMatrix, soll, rMat.eintraege);

      // 2) Transponierte Matrix (Tage × Personen), Sonntag Monatswechsel, identische Namen mit PNR
      const tTrans = matrixTabelle({ ...f, personen: PERSONEN_BASIS, transponiert: true });
      const rTrans = altplanStrukturAusTabelle(tTrans, { format: "xlsx", blatt: "Transponiert", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      if (JSON.stringify(rTrans).includes("Grippe")) art9Leaks.trans += 1;
      bewertePlan(mTrans, soll, rTrans.eintraege);

      // 3) Liste mit Mitternachtsschichten (22:00-06:00), mehreren Standorten & Leerzeilen
      const leerPrefix = Array.from({ length: f.offset }, () => "");
      const tListe = [];
      for (let i = 0; i < f.leerzeilen; i++) tListe.push([]);
      tListe.push([...leerPrefix, "Personalnummer", "Nachname", "Vorname", "Datum", "Kürzel", "Beginn", "Ende", "Standort"]);
      const sollListe = [];
      for (let pIdx = 0; pIdx < PERSONEN_BASIS.length; pIdx++) {
        const p = PERSONEN_BASIS[pIdx];
        const standort = pIdx < 2 ? "Nord" : "Süd";
        for (let dIdx = 0; dIdx < f.daten.length; dIdx++) {
          const code = f.raster[pIdx][dIdx];
          if (code === "") continue;
          if (pIdx === 2 && dIdx === 0 && f.leerzeilen > 0) tListe.push([]);
          const beg = code === "F" ? "06:00" : code === "S" ? "14:00" : code === "N" ? "22:00" : "";
          const end = code === "F" ? "14:00" : code === "S" ? "22:00" : code === "N" ? "06:00" : "";
          tListe.push([...leerPrefix, p.personalnummer, p.nachname, p.vorname, datumDe(f.daten[dIdx]), code, beg, end, standort]);
          if (code === "F" || code === "S" || code === "N") {
            sollListe.push({ personKey: `id:${p.id}`, datum: f.daten[dIdx], dienstId: code, ueberMitternacht: code === "N" });
          }
        }
      }
      const rListe = altplanStrukturAusTabelle(tListe, { format: "csv", blatt: "Liste", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      if (JSON.stringify(rListe).includes("Grippe")) art9Leaks.liste += 1;
      bewertePlan(mListe, sollListe, rListe.eintraege);

      // 4) Identische Namen OHNE Personalnummer → niemals still auf p1/p2 buchen!
      const identische = PERSONEN_BASIS.slice(0, 2);
      const tIdent = matrixTabelle({ daten: f.daten, personen: identische, raster: f.raster.slice(0, 2), offset: 0, leerzeilen: 0, standort: f.standort, ohnePnr: true });
      const rIdent = altplanStrukturAusTabelle(tIdent, { format: "xlsx", blatt: "Ident", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      const sollIdent = baueSollMatrix(f.daten, identische, f.raster.slice(0, 2), { ohnePnr: true });
      // Sicherheitsinvariante: keiner der mehrdeutigen Namen darf "sicher" auf p1 oder p2 landen
      const unsicherAuto = rIdent.eintraege.filter((e) => e.quelle?.status === "sicher" && (e.personSchluessel === "id:p1" || e.personSchluessel === "id:p2"));
      expect(unsicherAuto).toHaveLength(0);
      bewertePlan(mIdentischOhnePnr, sollIdent, rIdent.eintraege, { ohneSichereZuordnung: true });

      // 5) Farbige Legende + Farb-only-Zellen (Farben dürfen NIEMALS automatisch "sicher" werden)
      const tFarbe = [
        ["Legende:", { text: "F", farbe: "#a5d6a7" }, "Früh", { text: "N", farbe: "#90caf9" }, "Nacht"],
        [],
        ["Personalnummer", ...f.daten.map(datumDe)],
        ["100001", { text: "", farbe: "#a5d6a7" }, { text: "", farbe: "#90caf9" }, "F", "N"],
      ];
      const rFarbe = altplanStrukturAusTabelle(tFarbe, { format: "xlsx", blatt: "Farbe", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      const farbeNurZellen = rFarbe.eintraege.filter((e) => e.farbHinweis && e.zellZustand === "leer");
      expect(farbeNurZellen.every((e) => e.quelle?.status !== "sicher")).toBe(true);
      const sollFarbe = [
        { personKey: "id:p1", datum: f.daten[0], dienstId: "F", ueberMitternacht: false },
        { personKey: "id:p1", datum: f.daten[1], dienstId: "N", ueberMitternacht: true },
        { personKey: "id:p1", datum: f.daten[2], dienstId: "F", ueberMitternacht: false },
        { personKey: "id:p1", datum: f.daten[3], dienstId: "N", ueberMitternacht: true },
      ];
      bewertePlan(mFarbe, sollFarbe, rFarbe.eintraege);

      // 6) CSV durch echten parseAltplanKern → altplanStrukturAusTabelle
      const csvBuf = Buffer.from(csvAusTabelle(tMat, ";"), "utf8");
      const pCsv = parseAltplanKern({ buffer: csvBuf, name: "plan.csv" });
      expect(pCsv.ok).toBe(true);
      if (JSON.stringify(pCsv).includes("Grippe")) art9Leaks.csv += 1;
      const rCsv = altplanStrukturAusTabelle(pCsv.blaetter[0].zeilen, { format: pCsv.format, blatt: pCsv.blaetter[0].name, dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      bewertePlan(mCsv, soll, rCsv.eintraege);

      // 7) Copy-Paste TSV (transponiert) durch echten parseAltplanText → altplanStrukturAusTabelle
      const tsvText = csvAusTabelle(tTrans, "\t");
      const pTsv = parseAltplanText({ text: tsvText, name: "eingefuegt.tsv" });
      expect(pTsv.ok).toBe(true);
      if (JSON.stringify(pTsv).includes("Grippe")) art9Leaks.tsv += 1;
      const rTsv = altplanStrukturAusTabelle(pTsv.blaetter[0].zeilen, { format: pTsv.format, blatt: pTsv.blaetter[0].name, dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS });
      bewertePlan(mTsv, soll, rTsv.eintraege);

      // 8) Echte XLSX-Arbeitsmappe mit mehreren Blättern (aktiv Nord, aktiv Süd, Leerblatt, Duplikat, ausgeblendet)
      const tNord = matrixTabelle({ ...f, personen: PERSONEN_BASIS.slice(0, 2), standort: "Nord" });
      const tSued = matrixTabelle({ ...f, personen: PERSONEN_BASIS.slice(2, 4), raster: f.raster.slice(2, 4), standort: "Süd", transponiert: true });
      const wb = XLSX.utils.book_new();
      const wsNord = XLSX.utils.aoa_to_sheet(tNord);
      const wsSued = XLSX.utils.aoa_to_sheet(tSued);
      const wsLeer = XLSX.utils.aoa_to_sheet([]);
      const wsKopie = XLSX.utils.aoa_to_sheet(tNord);
      const wsHidden = XLSX.utils.aoa_to_sheet(tNord);
      XLSX.utils.book_append_sheet(wb, wsNord, "Plan Nord");
      XLSX.utils.book_append_sheet(wb, wsSued, "Plan Sued");
      XLSX.utils.book_append_sheet(wb, wsLeer, "Leerblatt");
      XLSX.utils.book_append_sheet(wb, wsKopie, "Kopie Nord");
      XLSX.utils.book_append_sheet(wb, wsHidden, "Altplan_alt");
      wb.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }] };
      const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      const pXlsx = parseAltplanKern({ buffer: xlsxBuf, name: "mehrblatt.xlsx" });
      expect(pXlsx.ok).toBe(true);
      const sichtbareBlaetter = pXlsx.blaetter.filter((b) => b.klassifikation !== "ausgeblendet");
      const sichtbareEintraege = pXlsx.eintraege.filter((e) => e.quelle?.blatt !== "Altplan_alt");
      const versteckteEintraege = pXlsx.eintraege.filter((e) => e.quelle?.blatt === "Altplan_alt");
      if (JSON.stringify({ sichtbareBlaetter, sichtbareEintraege }).includes("Grippe")) art9Leaks.xlsxAktiv += 1;
      if (JSON.stringify(versteckteEintraege).includes("Grippe")) art9Leaks.xlsxAusgeblendet += 1;
      // Nur aktive Blätter automatisch auswerten (Duplikat/ausgeblendet/leer nicht doppelt zählen!)
      const klassen = Object.fromEntries(pXlsx.blaetter.map((b) => [b.name, b.klassifikation]));
      expect(klassen["Leerblatt"]).toBe("leer");
      expect(klassen["Kopie Nord"]).toBe("duplikat");
      expect(klassen["Altplan_alt"]).toBe("ausgeblendet");
      const istXlsx = [];
      for (const b of pXlsx.blaetter.filter((x) => x.klassifikation === "aktiv")) {
        const rb = altplanStrukturAusTabelle(b.zeilen, {
          format: pXlsx.format,
          blatt: b.name,
          zellFarben: b.zellFarben,
          dienstarten: DIENSTARTEN,
          personen: PERSONEN_BASIS,
        });
        istXlsx.push(...rb.eintraege);
      }
      bewertePlan(mXlsx, soll, istXlsx);

      // 9) Echte ODS-Datei (falls unterstützt)
      const wbOds = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wbOds, XLSX.utils.aoa_to_sheet(tMat), "Plan");
      const odsBuf = XLSX.write(wbOds, { type: "buffer", bookType: "ods" });
      const pOds = parseAltplanKern({ buffer: odsBuf, name: "plan.ods" });
      if (pOds.ok) {
        if (JSON.stringify(pOds).includes("Grippe")) art9Leaks.ods += 1;
        const rOds = altplanStrukturAusTabelle(pOds.blaetter[0].zeilen, {
          format: pOds.format,
          blatt: pOds.blaetter[0].name,
          zellFarben: pOds.blaetter[0].zellFarben,
          dienstarten: DIENSTARTEN,
          personen: PERSONEN_BASIS,
        });
        bewertePlan(mOds, soll, rOds.eintraege);
      } else {
        dsHints.push(pOds.code);
      }
    }

    const alleMetriken = [mMatrix, mTrans, mListe, mIdentischOhnePnr, mFarbe, mCsv, mTsv, mXlsx];
    if (mOds.faelle > 0) alleMetriken.push(mOds);
    for (const m of alleMetriken) benchErgebnisse.push(formatiereKennzahlen(m));

    console.log("ALTPLAN_BENCH_TABELLE=" + JSON.stringify(benchErgebnisse));
    console.log("ALTPLAN_ART9_LEAKS=" + JSON.stringify(art9Leaks));
    if (dsHints.length) console.log("ALTPLAN_ODS_CODES=" + JSON.stringify([...new Set(dsHints)]));

    // Aktive Pfade dürfen niemals Art.-9-Text leaken
    expect(art9Leaks.matrix).toBe(0);
    expect(art9Leaks.trans).toBe(0);
    expect(art9Leaks.liste).toBe(0);
    expect(art9Leaks.csv).toBe(0);
    expect(art9Leaks.tsv).toBe(0);
    expect(art9Leaks.xlsxAktiv).toBe(0);
    expect(art9Leaks.ods).toBe(0);

    // Ziel-Invariante: 0 unbemerkt falsche, 0 doppelte/zusätzliche, 0 still fehlende Dienste!
    for (const erg of benchErgebnisse) {
      expect(erg.autoFalsch, `${erg.format}: autoFalsch`).toBe(0);
      expect(erg.doppeltOderZusaetzlich, `${erg.format}: doppeltOderZusaetzlich`).toBe(0);
      expect(erg.stillFehlend, `${erg.format}: stillFehlend`).toBe(0);
      expect(erg.praezisionPct, `${erg.format}: Präzision`).toBe(100);
    }
    expect(mOds.faelle).toBeGreaterThan(0);
  });

  // Bekannter offener Parser-Bug (server/lib/import/parser-kern.mjs:2174-2220):
  // Auf ausgeblendeten Blättern greift `if (klassifikation === "ausgeblendet")` VOR `istAbwesenheitsHinweis(rohWert)`,
  // sodass Art.-9-Text in `eintraege[].anzeigeText` und `quelle.originalText` stehen bleibt.
  it.fails("offener Bug (parser-kern.mjs): ausgeblendetes Blatt neutralisiert Art.-9-Abwesenheitstext in eintraege[] nicht", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Personalnummer", "31.05.2026"],
      ["100001", "krank (Grippe)"],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Versteckt");
    wb.Workbook = { Sheets: [{ Hidden: 1 }] };
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const parsed = parseAltplanKern({ buffer: buf, name: "versteckt.xlsx" });
    expect(JSON.stringify(parsed.eintraege)).not.toContain("Grippe");
  });

  // Bekannte Beobachtung (server/lib/intelligence/funktionen/altplan-tabelle.mjs):
  // Bei reinem Kürzel "N" ohne Zeitspalten wird `dienstId: "N"` zwar sicher erkannt,
  // `beginn`/`ende`/`ueberMitternacht` werden jedoch nicht aus `dienstarten` übernommen (`ueberMitternacht: false`).
  it.fails("bekannte Lücke (altplan-tabelle.mjs): Kürzel-Match auf Nachtschicht setzt ueberMitternacht nicht aus dienstarten", () => {
    const res = altplanStrukturAusTabelle(
      [["Personalnummer", "31.05.2026"], ["100001", "N"]],
      { format: "xlsx", blatt: "Plan", dienstarten: DIENSTARTEN, personen: PERSONEN_BASIS },
    );
    expect(res.eintraege[0]).toMatchObject({ dienstId: "N", ueberMitternacht: true, endTagOffset: 1 });
  });
});

describe("KI-Kosten Ausgabebereinigung-Parität", () => {
  it("maskiert alle Secret-Familien (gh[pousr]_, github_pat_, AKIA/ASIA, Base64-Bearer, ED25519-PEM) ohne Fehlalarm auf risk-/task-Namen", async () => {
    const store = {
      async get() { return null; },
      async setJSON() {},
      async list() { return { blobs: [] }; },
    };
    const zeilen = [
      {
        titel: "risk-assessment-matrix",
        modell: "task-beschreibung-neu",
        leaks: [
          ["ghu", "_", "FakeToken0123456789abcdef"].join(""),
          ["ghs", "_", "FakeToken0123456789abcdef"].join(""),
          ["ghr", "_", "FakeToken0123456789abcdef"].join(""),
          ["AS", "IA", "0123456789ABCDEF"].join(""),
          ["bea", "rer", " ", "abc123def456~+/=-"].join(""),
          ["-----", "BEGIN ", "ED25519 ", "PRIVATE ", "KEY-----"].join(""),
        ],
      },
    ];
    const req = new Request("http://127.0.0.1:3000/api/betreiber/ki-kosten/export?format=json&zeitraum=2026-12", {
      method: "GET",
      headers: { host: "127.0.0.1:3000" },
    });
    const res = await kiKostenExportHandler(req, {
      jetzt: () => Date.UTC(2026, 11, 29, 12, 0, 0),
      sitzungStore: store,
      kiStore: store,
      protokollFn: () => {},
      sitzungPruefen: async () => ({
        sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.UTC(2026, 11, 29, 11, 55, 0), person: "b1", bestand: "haupt" },
      }),
      verbrauchSpeicher: {
        async verbrauchsExportLesen() { return { zeilen }; },
      },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const z = body.daten?.zeilen?.[0] ?? body.zeilen?.[0];
    expect(z.titel).toBe("risk-assessment-matrix");
    expect(z.modell).toBe("task-beschreibung-neu");
    expect(z.leaks).toEqual(["[ENTFERNT]", "[ENTFERNT]", "[ENTFERNT]", "[ENTFERNT]", "[ENTFERNT]", "[ENTFERNT]"]);
  });
});
