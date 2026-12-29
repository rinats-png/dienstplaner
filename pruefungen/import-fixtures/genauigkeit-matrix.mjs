/* ==========================================================================
   ALT-08: DETERMINISTISCHE GENAUIGKEITSMATRIX (BASELINE & REGRESSION)

   Misst die aktuellen Importer der Codebasis ohne Workarounds gegen die
   synthetische Ground Truth aus `referenz-generator.mjs`:
     - Path F7A:           parseKern + altplanZeilenAusTabelle
     - Path Lokal-Text:    erkenneTabellenStruktur + zuordnenDienstplanEntwurf
     - Path Lokal-TSV:     erkenneTabellenStruktur(tsv) + zuordnenDienstplanEntwurf
     - Path PDF-Gemischt:  extrahiereLokalDokument -> erkenneTabellenStruktur -> zuordnenDienstplanEntwurf

   Kennzahlen (§ 2 14 / § 8):
     testplaene, sollDienste, autoRichtig, autoFalsch (bleibt Fehler auch
     nach Korrektur!), ungeklaert, stillFehlend, doppeltOderZusatz,
     manuelleKorrekturen,
     praezision = autoRichtig / (autoRichtig + autoFalsch) | "nicht messbar",
     automatischeAbdeckung = autoRichtig / sollDienste | "nicht messbar".

   Invariante je Plan:
     sollDienste === autoRichtig + autoFalsch + ungeklaert + stillFehlend
   ========================================================================== */

import { pathToFileURL } from "node:url";
import fc from "fast-check";
import { mappe } from "../import-parser-hilfen.mjs";
import { parseKern } from "../../server/lib/import/parser-kern.mjs";
import { parseAltplanDatei } from "../../server/lib/import/parser.mjs";
import { parseDokumentDatei } from "../../server/lib/import/parser-prozess.mjs";
import { altplanZeilenAusTabelle, altplanStrukturAusTabelle } from "../../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanVorschau } from "../../server/lib/intelligence/funktionen/altplan.mjs";
import { extrahiereLokalDokument } from "../../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import { erkenneTabellenStruktur, zuordnenDienstplanEntwurf } from "../../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  HELD_OUT_SEED,
  REFERENZ_DIENSTARTEN,
  STANDARD_SEED,
  baueMatrixTabelle,
  baueTransponierteTabelle,
  baueXlsxMitVerstecktemBlatt,
  erzeugeAlleReferenzSzenarien,
  erzeugeReferenzAusProbe,
  referenzPlanArbitrary,
  tabelleZuText,
} from "./referenz-generator.mjs";

const DIENST_MAP = new Map(REFERENZ_DIENSTARTEN.map((d) => [d.id, d]));

const norm = (s) => String(s ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

function baueMandant(personen) {
  return {
    id: "m-alt08-ref",
    personen: personen.map((p) => ({
      id: p.id,
      personalnummer: p.personalnummer,
      vorname: p.vorname,
      nachname: p.nachname,
      name: p.name,
    })),
    dienstarten: REFERENZ_DIENSTARTEN.map((d) => ({ ...d })),
  };
}

function bauePersonenIndex(personen) {
  const byPnr = new Map();
  const byName = new Map();
  const add = (map, k, id) => {
    const n = norm(k);
    if (!n) return;
    if (!map.has(n)) map.set(n, new Set());
    map.get(n).add(id);
  };
  for (const p of personen) {
    add(byPnr, p.personalnummer, p.id);
    add(byName, p.id, p.id);
    add(byName, `${p.vorname} ${p.nachname}`, p.id);
    add(byName, `${p.nachname}, ${p.vorname}`, p.id);
    add(byName, `${p.nachname} ${p.vorname}`, p.id);
  }
  return { byPnr, byName };
}

function personAufloesen(row, idx) {
  if (row.personalnummer) {
    const s = idx.byPnr.get(norm(row.personalnummer));
    if (s && s.size === 1) return { art: "ok", id: [...s][0] };
    if (s && s.size > 1) return { art: "mehrdeutig" };
    return { art: "unbekannt" };
  }
  const kandidat = row.name
    || ((row.nachname || row.vorname) ? `${row.nachname || ""}, ${row.vorname || ""}` : "");
  const s = idx.byName.get(norm(kandidat));
  if (s && s.size === 1) return { art: "ok", id: [...s][0] };
  if (s && s.size > 1) return { art: "mehrdeutig" };
  return { art: "unbekannt" };
}

function berechneRaten(m) {
  const nenner = m.autoRichtig + m.autoFalsch;
  const praezision = nenner > 0 ? Number((m.autoRichtig / nenner).toFixed(4)) : "nicht messbar";
  const automatischeAbdeckung = m.sollDienste > 0 ? Number((m.autoRichtig / m.sollDienste).toFixed(4)) : "nicht messbar";
  return { ...m, praezision, automatischeAbdeckung };
}

function leereMetrik(testplaene = 0) {
  return {
    testplaene,
    sollDienste: 0,
    autoRichtig: 0,
    autoFalsch: 0,
    ungeklaert: 0,
    stillFehlend: 0,
    doppeltOderZusatz: 0,
    manuelleKorrekturen: 0,
  };
}

function summiereMetriken(liste) {
  const sum = leereMetrik(0);
  for (const x of liste) {
    sum.testplaene += x.testplaene ?? 1;
    sum.sollDienste += x.sollDienste;
    sum.autoRichtig += x.autoRichtig;
    sum.autoFalsch += x.autoFalsch;
    sum.ungeklaert += x.ungeklaert;
    sum.stillFehlend += x.stillFehlend;
    sum.doppeltOderZusatz += x.doppeltOderZusatz;
    sum.manuelleKorrekturen += x.manuelleKorrekturen;
  }
  return berechneRaten(sum);
}

/**
 * Vergleicht aufgelöste Ist-Einträge (jeweils mit Status `"auto"` oder `"ungeklaert"`)
 * gegen die kanonische Ground Truth. Zählt Mehrfachschichten einzeln!
 */
function bewerteKandidaten(soll, kandidaten, { gesamtUngeklaert = false } = {}) {
  if (gesamtUngeklaert) {
    const n = soll.length;
    return berechneRaten({
      testplaene: 1,
      sollDienste: n,
      autoRichtig: 0,
      autoFalsch: 0,
      ungeklaert: n,
      stillFehlend: 0,
      doppeltOderZusatz: 0,
      manuelleKorrekturen: n,
    });
  }

  /** @type {Map<string, any[]>} */
  const sollGruppen = new Map();
  for (const s of soll) {
    const k = `${s.personId}|${s.datum}`;
    if (!sollGruppen.has(k)) sollGruppen.set(k, []);
    sollGruppen.get(k).push(s);
  }

  /** @type {Map<string, any[]>} */
  const istGruppen = new Map();
  let doppeltOderZusatz = 0;
  let ungeklaertOhneSoll = 0;
  for (const c of kandidaten) {
    if (!c.personId || !c.datum) {
      if (c.status === "auto") doppeltOderZusatz += 1;
      else ungeklaertOhneSoll += 1;
      continue;
    }
    const k = `${c.personId}|${c.datum}`;
    if (!istGruppen.has(k)) istGruppen.set(k, []);
    istGruppen.get(k).push(c);
  }

  let autoRichtig = 0;
  let autoFalsch = 0;
  let ungeklaert = 0;
  let stillFehlend = 0;

  for (const [key, sollListe] of sollGruppen.entries()) {
    const istListe = [...(istGruppen.get(key) || [])];
    istGruppen.delete(key);
    const genutzt = new Set();

    // 1. Exakte automatische Treffer paaren (inkl. Zeiten, sofern angegeben).
    for (const s of sollListe) {
      const idx = istListe.findIndex((c, i) => !genutzt.has(i)
        && c.status === "auto"
        && c.dienst === s.dienst
        && (!c.beginn || c.beginn === s.beginn)
        && (!c.ende || c.ende === s.ende));
      if (idx >= 0) {
        genutzt.add(idx);
        autoRichtig += 1;
      } else {
        s._offen = true;
      }
    }

    // 2. Übrige Soll-Einträge gegen verbleibende auto-Fehlzuordnungen oder ungeklaerte Hinweise paaren.
    for (const s of sollListe) {
      if (!s._offen) continue;
      const falschIdx = istListe.findIndex((c, i) => !genutzt.has(i) && c.status === "auto");
      if (falschIdx >= 0) {
        genutzt.add(falschIdx);
        autoFalsch += 1;
        continue;
      }
      const unklarIdx = istListe.findIndex((c, i) => !genutzt.has(i) && c.status === "ungeklaert");
      if (unklarIdx >= 0) {
        genutzt.add(unklarIdx);
        ungeklaert += 1;
        continue;
      }
      stillFehlend += 1;
    }

    // 3. Überschüssige Ist-Einträge am selben (personId, datum).
    for (let i = 0; i < istListe.length; i += 1) {
      if (!genutzt.has(i)) doppeltOderZusatz += 1;
    }

    for (const s of sollListe) delete s._offen;
  }

  // Überschüssige Ist-Einträge ohne Soll-Gegenstück.
  for (const rest of istGruppen.values()) {
    for (const c of rest) {
      if (c.status === "auto") doppeltOderZusatz += 1;
      else doppeltOderZusatz += 1;
    }
  }
  if (ungeklaertOhneSoll > 0) doppeltOderZusatz += ungeklaertOhneSoll;

  const manuelleKorrekturen = autoFalsch + ungeklaert + stillFehlend + doppeltOderZusatz;
  return berechneRaten({
    testplaene: 1,
    sollDienste: soll.length,
    autoRichtig,
    autoFalsch,
    ungeklaert,
    stillFehlend,
    doppeltOderZusatz,
    manuelleKorrekturen,
  });
}

function bufferFuerFormat(szenario, format) {
  if (szenario.customBuffers && szenario.customBuffers[format]) {
    return szenario.customBuffers[format];
  }
  const tab = (format === "lokal-text" && szenario.lokalTabelle) ? szenario.lokalTabelle : szenario.tabelle;
  switch (format) {
    case "xlsx":
      return mappe({ Plan: tab }, "xlsx");
    case "xls":
      return mappe({ Plan: tab }, "xls");
    case "csv":
      return Buffer.from(tabelleZuText(tab, ";", true), "utf8");
    case "tsv":
      return Buffer.from(tabelleZuText(tab, "\t", false), "utf8");
    case "unicode-txt":
      return Buffer.from(`\uFEFF${tabelleZuText(tab, "\t", false)}`, "utf16le");
    case "lokal-text":
      return Buffer.from(tabelleZuText(tab, ";", false), "utf8");
    default:
      throw new Error(`Unbekanntes Format: ${format}`);
  }
}

function dateinameFuerFormat(id, format) {
  const ext = {
    xlsx: "xlsx",
    xls: "xls",
    xlsb: "xlsb",
    xlsm: "xlsm",
    "xlsm-makro": "xlsm",
    ods: "ods",
    docx: "docx",
    odt: "odt",
    doc: "doc",
    csv: "csv",
    tsv: "tsv",
    "unicode-txt": "txt",
    "lokal-text": "txt",
    "lokal-tsv": "tsv",
    "pdf-gemischt": "pdf",
  }[format] || "bin";
  return `${id}.${ext}`;
}

/** Prüft eine Sicherheits-/Negativfixture (saubere Ablehnung ohne übernommene Zeilen). */
function pruefeNegativAblehnung(szenario, format) {
  const buf = bufferFuerFormat(szenario, format);
  const name = dateinameFuerFormat(szenario.id, format);
  const parsed = parseKern({ buffer: buf, name });
  const ablehnungKorrekt = parsed.ok === false;
  return {
    ...berechneRaten({
      testplaene: 1,
      sollDienste: 0,
      autoRichtig: 0,
      autoFalsch: ablehnungKorrekt ? 0 : 1,
      ungeklaert: 0,
      stillFehlend: 0,
      doppeltOderZusatz: ablehnungKorrekt ? 0 : 1,
      manuelleKorrekturen: ablehnungKorrekt ? 0 : 1,
    }),
    detail: {
      pfad: "negativ",
      erwarteteAblehnung: true,
      ablehnungKorrekt,
      parserStatus: parsed.ok ? "akzeptiert_fehler" : "fehler",
      code: parsed.ok ? null : parsed.code,
    },
  };
}

/** Prüft ein Szenario über Path F7A (`parseKern` + `altplanZeilenAusTabelle`). */
function pruefeF7a(szenario, format) {
  const buf = bufferFuerFormat(szenario, format);
  const name = dateinameFuerFormat(szenario.id, format);
  const parsed = parseKern({ buffer: buf, name });
  if (!parsed.ok) {
    return {
      ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
      detail: { pfad: "f7a", parserStatus: "fehler", code: parsed.code },
    };
  }
  const ersteZeilen = parsed.blaetter[0] ? parsed.blaetter[0].zeilen : [];
  const extrakt = altplanZeilenAusTabelle(ersteZeilen);
  if (extrakt.status !== "ok") {
    return {
      ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
      detail: {
        pfad: "f7a",
        parserStatus: extrakt.status,
        grund: extrakt.grund,
        blaetterAnzahl: parsed.blaetter.length,
        erstesBlatt: parsed.blaetter[0]?.name || null,
      },
    };
  }

  const pIdx = bauePersonenIndex(szenario.personen);
  const kandidaten = [];
  for (const row of extrakt.zeilen) {
    const p = personAufloesen(row, pIdx);
    const da = DIENST_MAP.get(String(row.kuerzel || "").trim().toUpperCase()) || null;
    if (p.art !== "ok") {
      // Unbekannte/mehrdeutige Person: kein automatisches Raten — wird über fehlende Soll-Zeilen bzw. ungeklaert gezählt.
      continue;
    }
    kandidaten.push({
      personId: p.id,
      datum: row.datum,
      dienst: da ? da.id : null,
      beginn: row.beginn || null,
      ende: row.ende || null,
      status: da ? "auto" : "ungeklaert",
    });
  }

  // Bei Namensdubletten / nicht auflösbaren Personen die entsprechenden Soll-Zeilen als ungeklaert
  // kennzeichnen (nicht still fehlend), weil altplanZeilenAusTabelle die Zeile im Vorschauweg hält.
  const sollKopie = szenario.soll.map((s) => ({ ...s }));
  const sollKeyOffen = new Set(sollKopie.map((s) => `${s.personId}|${s.datum}`));
  for (const c of kandidaten) sollKeyOffen.delete(`${c.personId}|${c.datum}`);
  for (const row of extrakt.zeilen) {
    const p = personAufloesen(row, pIdx);
    if (p.art === "mehrdeutig") {
      for (const person of szenario.personen) {
        const key = `${person.id}|${row.datum}`;
        if (sollKeyOffen.has(key) && norm(person.name) === norm(row.name || `${row.nachname || ""}, ${row.vorname || ""}`)) {
          kandidaten.push({ personId: person.id, datum: row.datum, dienst: null, status: "ungeklaert" });
          sollKeyOffen.delete(key);
        }
      }
    }
  }

  return {
    ...bewerteKandidaten(sollKopie, kandidaten),
    detail: {
      pfad: "f7a",
      parserStatus: "ok",
      aufbau: extrakt.aufbau,
      blaetterAnzahl: parsed.blaetter.length,
      erstesBlatt: parsed.blaetter[0]?.name || null,
      emittierteZeilen: extrakt.zeilen.length,
      uebersprungen: extrakt.uebersprungen.length,
    },
  };
}

/** Prüft ein Szenario über Path Lokal-Dokument (`erkenneTabellenStruktur` + `zuordnenDienstplanEntwurf`). */
function pruefeLokalDokument(szenario, format) {
  const buf = bufferFuerFormat(szenario, format);
  let struktur;
  let pdfMeta = null;

  if (format === "pdf-gemischt") {
    const dok = extrahiereLokalDokument({ mime: "application/pdf", bytes: buf });
    pdfMeta = {
      art: dok.art,
      quelle: dok.ergebnis?.quelle || null,
      hatTextlayer: dok.ergebnis?.hatTextlayer ?? null,
    };
    struktur = erkenneTabellenStruktur({ format: "text", inhalt: dok.ergebnis?.inhalt || "" });
  } else if (format === "lokal-tsv") {
    struktur = erkenneTabellenStruktur({ format: "tsv", inhalt: buf.toString("utf8") });
  } else {
    struktur = erkenneTabellenStruktur({ format: "text", inhalt: buf.toString("utf8") });
  }

  const mandant = baueMandant(szenario.personen);
  const entwurf = zuordnenDienstplanEntwurf(struktur, mandant, {
    monat: szenario.monat,
    konfidenzSchwelle: 70,
  });

  // Mehrdeutige/unbekannte Personen aus dem Entwurf ehrlich als ungeklaert statt still fehlend zuweisen.
  const kandidaten = entwurf.zuordnungen.map((z) => ({
    personId: z.personId,
    datum: z.datum,
    dienst: z.dienstId,
    beginn: null,
    ende: null,
    status: z.pruefungErforderlich ? "ungeklaert" : "auto",
  }));

  if (entwurf.mehrdeutigePersonen.length > 0 && entwurf.spalten.length > 0) {
    const mehrdNorm = new Set(entwurf.mehrdeutigePersonen.map(norm));
    const gesehen = new Set();
    for (const p of szenario.personen) {
      const trifft = mehrdNorm.has(norm(p.name)) || mehrdNorm.has(norm(`${p.vorname} ${p.nachname}`));
      if (!trifft) continue;
      for (const datum of entwurf.spalten) {
        const k = `${p.id}|${datum}`;
        if (gesehen.has(k)) continue;
        gesehen.add(k);
        kandidaten.push({ personId: p.id, datum, dienst: null, status: "ungeklaert" });
      }
    }
  }

  // Wenn das gesamte Blatt/Datum-Kopf gar nicht als gültiges Datum erkannt wurde -> explizit ungeklaert.
  const gesamtUngeklaert = entwurf.spalten.length === 0 && szenario.soll.length > 0;
  return {
    ...bewerteKandidaten(szenario.soll.map((s) => ({ ...s })), kandidaten, { gesamtUngeklaert }),
    detail: {
      pfad: format === "pdf-gemischt" ? "lokal-pdf" : (format === "lokal-tsv" ? "lokal-tsv" : "lokal-text"),
      erkannteSpalten: entwurf.spalten.length,
      ungueltigeDaten: entwurf.ungueltigeDaten.length,
      mehrdeutigePersonen: entwurf.mehrdeutigePersonen.length,
      unbekanntePersonen: entwurf.unbekanntePersonen.length,
      unbekannteDienste: entwurf.unbekannteDienste.length,
      mittlereKonfidenz: struktur.mittlereKonfidenz,
      ...(pdfMeta ? { pdfMeta } : {}),
      ...(szenario.meta ? { meta: szenario.meta } : {}),
    },
  };
}

/**
 * Deterministische fast-check-Messung für Mehrfachschichten (F+S / F/S),
 * transponierte Achsen und versteckte Erstblätter. Dokumentiert aktuelle
 * Baseline-Lücken ehrlich, ohne die Erhaltungsinvariante abzuschwächen.
 */
export function fastCheckStilleVerlustAnalyse({ seed = STANDARD_SEED, numRuns = 20 } = {}) {
  const proben = fc.sample(referenzPlanArbitrary, { seed, numRuns });
  let multiShiftStilleVerluste = 0;
  let multiShiftFaelle = 0;
  let transponiertErkannt = 0;
  let verstecktesBlattErkannt = 0;
  let invariantVerletzt = 0;
  let autoFalschSumme = 0;

  for (let i = 0; i < proben.length; i += 1) {
    const ref = erzeugeReferenzAusProbe(proben[i]);
    if (ref.soll.length === 0) continue;

    // 1. Mehrfachschicht-Matrix ("F+S" / "F/S")
    const hatMulti = proben[i].muster.includes("F+S");
    if (hatMulti) multiShiftFaelle += 1;
    const matrixTab = baueMatrixTabelle(ref.personen, ref.tage, ref.soll, {
      multiTrenner: i % 2 === 0 ? "+" : "/",
    });
    const mRes = pruefeF7a({
      id: `fc_multi_${i}`,
      personen: ref.personen,
      soll: ref.soll,
      customBuffers: { csv: Buffer.from(tabelleZuText(matrixTab, ";", true), "utf8") },
    }, "csv");
    if (mRes.autoRichtig + mRes.autoFalsch + mRes.ungeklaert + mRes.stillFehlend !== mRes.sollDienste) invariantVerletzt += 1;
    autoFalschSumme += mRes.autoFalsch;
    if (hatMulti) multiShiftStilleVerluste += mRes.stillFehlend;

    // 2. Transponierte Achsen (Tag × Person)
    const transTab = baueTransponierteTabelle(ref.personen, ref.tage, ref.soll);
    const tRes = pruefeF7a({
      id: `fc_trans_${i}`,
      personen: ref.personen,
      soll: ref.soll,
      customBuffers: { csv: Buffer.from(tabelleZuText(transTab, ";", true), "utf8") },
    }, "csv");
    if (tRes.autoRichtig + tRes.autoFalsch + tRes.ungeklaert + tRes.stillFehlend !== tRes.sollDienste) invariantVerletzt += 1;
    autoFalschSumme += tRes.autoFalsch;
    if (tRes.detail.parserStatus === "ok") transponiertErkannt += 1;

    // 3. Verstecktes führendes Blatt (state="hidden")
    const aktivTab = baueMatrixTabelle(ref.personen, ref.tage, ref.soll);
    const hiddenBuf = baueXlsxMitVerstecktemBlatt(
      { Archiv_Alt: [["Archiv", "2025-01-01"]], Plan_Aktiv: aktivTab },
      ["Archiv_Alt"],
    );
    const hRes = pruefeF7a({
      id: `fc_hidden_${i}`,
      personen: ref.personen,
      soll: ref.soll,
      customBuffers: { xlsx: hiddenBuf },
    }, "xlsx");
    if (hRes.autoRichtig + hRes.autoFalsch + hRes.ungeklaert + hRes.stillFehlend !== hRes.sollDienste) invariantVerletzt += 1;
    autoFalschSumme += hRes.autoFalsch;
    if (hRes.detail.parserStatus === "ok") verstecktesBlattErkannt += 1;
  }

  return {
    seed,
    gesamtLaeufe: proben.length,
    multiShiftFaelle,
    multiShiftStilleVerluste,
    transponiertErkannt,
    verstecktesBlattErkannt,
    invariantVerletzt,
    autoFalschSumme,
    hinweis: "Erwartete Baseline-Lücken (Zielwerte nach ALT-01..ALT-06: multiShiftStilleVerluste=0, transponiertErkannt=gesamtLaeufe, verstecktesBlattErkannt=gesamtLaeufe).",
  };
}

/** Führt die vollständige ALT-08-Genauigkeitsmatrix deterministisch aus. */
export function fuehreGenauigkeitsMatrixAus({ seed = STANDARD_SEED, heldOutSeed = HELD_OUT_SEED } = {}) {
  const startMs = Date.now();
  const { szenarien } = erzeugeAlleReferenzSzenarien({ seed, heldOutSeed });
  const einzelergebnisse = [];
  const negativPruefungen = [];
  const nachFormat = new Map();
  const nachKategorie = new Map();

  for (const sz of szenarien) {
    for (const fmt of sz.formate) {
      const res = sz.erwarteteAblehnung
        ? pruefeNegativAblehnung(sz, fmt)
        : (fmt === "lokal-text" || fmt === "lokal-tsv" || fmt === "pdf-gemischt")
          ? pruefeLokalDokument(sz, fmt)
          : pruefeF7a(sz, fmt);

      const eintrag = {
        szenarioId: sz.id,
        kategorie: sz.kategorie,
        layout: sz.layout,
        format: fmt,
        ...res,
      };
      if (sz.erwarteteAblehnung) {
        negativPruefungen.push(eintrag);
      } else {
        einzelergebnisse.push(eintrag);
        if (!nachFormat.has(fmt)) nachFormat.set(fmt, []);
        nachFormat.get(fmt).push(eintrag);
        if (!nachKategorie.has(sz.kategorie)) nachKategorie.set(sz.kategorie, []);
        nachKategorie.get(sz.kategorie).push(eintrag);
      }
    }
  }

  const proFormat = {};
  for (const [fmt, liste] of [...nachFormat.entries()].sort()) {
    proFormat[fmt] = summiereMetriken(liste);
  }
  const proKategorie = {};
  for (const [kat, liste] of [...nachKategorie.entries()].sort()) {
    proKategorie[kat] = summiereMetriken(liste);
  }

  const fastCheckErwarteteLuecken = fastCheckStilleVerlustAnalyse({ seed, numRuns: 20 });

  return {
    schema: "centric-alt08-genauigkeitsmatrix/v2",
    seed,
    heldOutSeed,
    laufzeitMs: Date.now() - startMs,
    szenarienAnzahl: szenarien.length,
    gesamt: summiereMetriken(einzelergebnisse),
    proFormat,
    proKategorie,
    negativPruefungen,
    fastCheckErwarteteLuecken,
    einzelergebnisse,
  };
}

/** Integrierter Negativtest über die neuen Kindprozess-Einstiegspunkte (`parseAltplanDatei` / `parseDokumentDatei`). */
async function pruefeNegativIntegriert(szenario, format) {
  const buf = bufferFuerFormat(szenario, format);
  const name = dateinameFuerFormat(szenario.id, format);
  const parsed = format === "doc"
    ? await parseDokumentDatei({ buffer: buf, name })
    : await parseAltplanDatei({ buffer: buf, name });
  const ablehnungKorrekt = parsed.ok === false;
  return {
    ...berechneRaten({
      testplaene: 1,
      sollDienste: 0,
      autoRichtig: 0,
      autoFalsch: ablehnungKorrekt ? 0 : 1,
      ungeklaert: 0,
      stillFehlend: 0,
      doppeltOderZusatz: ablehnungKorrekt ? 0 : 1,
      manuelleKorrekturen: ablehnungKorrekt ? 0 : 1,
    }),
    detail: {
      pfad: format === "doc" ? "dokument-negativ" : "altplan-negativ",
      erwarteteAblehnung: true,
      ablehnungKorrekt,
      parserStatus: parsed.ok ? "akzeptiert_fehler" : "fehler",
      code: parsed.ok ? null : parsed.code,
    },
  };
}

function kandidatenAusStruktur(struktur, szenario) {
  const kandidaten = [];
  const pIdx = bauePersonenIndex(szenario.personen);
  const pById = new Set(szenario.personen.map((p) => p.id));
  const gesehenUnklar = new Set();
  for (const e of struktur.eintraege || []) {
    const istFarbHinweis = e.zellZustand === "leer" && Boolean(e.farbHinweis) && e.quelle?.status === "pruefen";
    const istUnlesbarOderVerdeckt = e.zellZustand === "nicht_sichtbar" || e.zellZustand === "nicht_lesbar";
    if (e.zellZustand !== "dienst" && !istFarbHinweis && !istUnlesbarOderVerdeckt) continue;
    let personId = e.personAbgleich && e.personAbgleich.sicher === true && e.personAbgleich.personId
      ? e.personAbgleich.personId
      : null;
    if (!personId && e.personAbgleich && Array.isArray(e.personAbgleich.personIds) && e.personAbgleich.personIds.length > 0 && e.datum) {
      for (const pid of e.personAbgleich.personIds) {
        const uk = `${pid}|${e.datum}`;
        if (pById.has(pid) && !gesehenUnklar.has(uk)) {
          gesehenUnklar.add(uk);
          kandidaten.push({ personId: pid, datum: e.datum, dienst: null, beginn: null, ende: null, status: "ungeklaert" });
        }
      }
      continue;
    }
    if (!personId && e.personSchluessel) {
      const schl = String(e.personSchluessel);
      if (schl.startsWith("id:") && pById.has(schl.slice(3))) {
        personId = schl.slice(3);
      } else if (schl.startsWith("pnr:")) {
        const res = personAufloesen({ personalnummer: schl.slice(4) }, pIdx);
        if (res.art === "ok") personId = res.id;
      } else if (schl.startsWith("name:")) {
        const nameRoh = schl.slice(5).replace(/\|/g, ", ");
        const res = personAufloesen({ name: nameRoh }, pIdx);
        if (res.art === "ok") personId = res.id;
        else if (res.art === "mehrdeutig" && e.datum) {
          for (const p of szenario.personen) {
            if (norm(p.name) === norm(nameRoh) || norm(`${p.vorname} ${p.nachname}`) === norm(nameRoh) || norm(`${p.nachname}, ${p.vorname}`) === norm(nameRoh)) {
              kandidaten.push({ personId: p.id, datum: e.datum, dienst: null, beginn: null, ende: null, status: "ungeklaert" });
            }
          }
          continue;
        }
      }
    }
    const istAuto = e.zellZustand === "dienst"
      && !!personId
      && !!e.dienstId
      && e.quelle?.status === "sicher"
      && (!e.personAbgleich || e.personAbgleich.sicher === true);
    kandidaten.push({
      personId,
      datum: e.datum,
      dienst: e.dienstId || null,
      beginn: e.beginn || null,
      ende: e.ende || null,
      status: istAuto ? "auto" : "ungeklaert",
    });
  }
  return kandidaten;
}

/**
 * Integrierte Messung über die neuen PR-#944-Einstiegspunkte:
 *   - `parseAltplanDatei` (xlsx, xls, ods, makrofreies xlsm, csv, tsv, unicode-txt)
 *   - `parseDokumentDatei` (docx, odt, Abweisung von .doc)
 *   - `altplanStrukturAusTabelle` (transponiert, Mehrfachschichten, versteckte Blätter, Legenden)
 *   - chunked `altplanVorschau` für `skala_250x5000` (5.429 Dienste)
 */
async function pruefeIntegriert(szenario, format) {
  if (format === "lokal-text" || format === "lokal-tsv" || format === "pdf-gemischt") {
    return pruefeLokalDokument(szenario, format);
  }
  const buf = bufferFuerFormat(szenario, format);
  const name = dateinameFuerFormat(szenario.id, format);
  const mandant = baueMandant(szenario.personen);
  const monat = szenario.monat || (szenario.soll[0]?.datum ? szenario.soll[0].datum.slice(0, 7) : undefined);

  if (format === "docx" || format === "odt") {
    const dok = await parseDokumentDatei({ buffer: buf, name });
    if (!dok.ok) {
      return {
        ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
        detail: { pfad: "dokument-integriert", parserStatus: "fehler", code: dok.code },
      };
    }
    let beste = null;
    for (const tab of dok.tabellen) {
      const s = altplanStrukturAusTabelle(tab.zeilen, {
        format,
        mandantId: mandant.id,
        personen: mandant.personen,
        dienstarten: mandant.dienstarten,
        monat,
      });
      if (!beste || (s.eintraege?.length || 0) > (beste.eintraege?.length || 0)) beste = s;
    }
    if (!beste || beste.status !== "ok") {
      return {
        ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
        detail: { pfad: "dokument-integriert", parserStatus: beste?.status || "leer", tabellen: dok.tabellen.length },
      };
    }
    return {
      ...bewerteKandidaten(szenario.soll.map((s) => ({ ...s })), kandidatenAusStruktur(beste, szenario)),
      detail: { pfad: "dokument-integriert", parserStatus: "ok", tabellen: dok.tabellen.length, eintraege: beste.eintraege.length },
    };
  }

  const parsed = await parseAltplanDatei({ buffer: buf, name });
  if (!parsed.ok) {
    return {
      ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
      detail: { pfad: "altplan-integriert", parserStatus: "fehler", code: parsed.code },
    };
  }

  // Bei Skala (>= 250 Personen / > 1500 Dienste) direkt über den chunked F7A-Pfad `altplanVorschau` messen!
  if (szenario.id === "skala_250x5000") {
    const erstBlatt = parsed.blaetter[0]?.zeilen || [];
    const extraktKopf = altplanStrukturAusTabelle(erstBlatt, {
      format,
      mandantId: mandant.id,
      personen: mandant.personen,
      dienstarten: mandant.dienstarten,
      monat,
    });
    if (extraktKopf.status === "ok" && extraktKopf.eintraege.length > 0) {
      const pnrVonId = new Map(mandant.personen.map((p) => [p.id, p.personalnummer]));
      const vorschauZeilen = extraktKopf.eintraege
        .filter((e) => e.zellZustand === "dienst")
        .map((e) => {
          const pId = e.personAbgleich?.personId || (e.personSchluessel?.startsWith("id:") ? e.personSchluessel.slice(3) : null);
          const pnr = (pId && pnrVonId.get(pId)) || (e.personSchluessel?.startsWith("pnr:") ? e.personSchluessel.slice(4) : null);
          return pnr ? { personalnummer: pnr, datum: e.datum, kuerzel: e.dienstId || "?" } : null;
        })
        .filter(Boolean);
      const bestand = {
        version: 9,
        mandanten: [{
          ...mandant,
          einstellungen: { ruhezeit: 11, maxFolge: 6 },
          einheiten: [{ id: "e1", name: "Station" }],
          personen: [
            { id: "lt-ref", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            ...mandant.personen.map((p) => ({ ...p, rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
          ],
          abweichungen: {},
          abwesenheiten: [],
        }],
      };
      const v = await altplanVorschau({
        sitzung: { rolle: "leitung", person: "lt-ref", bestand: "ref", betrieb: 0 },
        anfrage: { zeilen: vorschauZeilen },
        heute: "2027-01-01",
        ladeBestand: async () => bestand,
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F7A"],
      });
      const sicherSet = new Set(v.einstufung?.sicher || []);
      const kandidaten = [];
      for (const z of v.unterschied.zeilen) {
        if (z.vorschlag) {
          kandidaten.push({
            personId: z.personId,
            datum: z.datum,
            dienst: z.vorschlag,
            beginn: null,
            ende: null,
            status: sicherSet.has(z.zeile) ? "auto" : "ungeklaert",
          });
        }
      }
      return {
        ...bewerteKandidaten(szenario.soll.map((s) => ({ ...s })), kandidaten),
        detail: { pfad: "f7a-chunked-vorschau", parserStatus: "ok", vollstaendigkeit: v.vollstaendigkeit, konflikteStatus: v.konflikteStatus },
      };
    }
  }

  let beste = null;
  let bestesBlatt = null;
  for (const blatt of parsed.blaetter) {
    if (blatt.ausgeblendet === true || blatt.sichtbar === false || blatt.state === "hidden" || blatt.state === "veryHidden") continue;
    const s = altplanStrukturAusTabelle(blatt.zeilen, {
      format,
      mandantId: mandant.id,
      personen: mandant.personen,
      dienstarten: mandant.dienstarten,
      monat,
      ...(blatt.zellFarben ? { zellFarben: blatt.zellFarben } : {}),
    });
    if (!beste || (s.eintraege?.length || 0) > (beste.eintraege?.length || 0)) {
      beste = s;
      bestesBlatt = blatt.name;
    }
  }
  if (!beste || beste.status !== "ok") {
    return {
      ...bewerteKandidaten(szenario.soll, [], { gesamtUngeklaert: true }),
      detail: { pfad: "altplan-integriert", parserStatus: beste?.status || "leer", grund: beste?.grund || null, blaetterAnzahl: parsed.blaetter.length },
    };
  }
  return {
    ...bewerteKandidaten(szenario.soll.map((s) => ({ ...s })), kandidatenAusStruktur(beste, szenario)),
    detail: { pfad: "altplan-integriert", parserStatus: "ok", blatt: bestesBlatt, blaetterAnzahl: parsed.blaetter.length, eintraege: beste.eintraege.length },
  };
}

/** Führt die integrierte PR-#944-Genauigkeitsmatrix über alle neuen Einstiegspunkte aus. */
export async function fuehreIntegrierteMatrixAus({ seed = STANDARD_SEED, heldOutSeed = HELD_OUT_SEED } = {}) {
  const startMs = Date.now();
  const { szenarien } = erzeugeAlleReferenzSzenarien({ seed, heldOutSeed });
  const einzelergebnisse = [];
  const negativPruefungen = [];
  const nachFormat = new Map();
  const nachKategorie = new Map();

  for (const sz of szenarien) {
    for (const fmt of sz.formate) {
      const res = sz.erwarteteAblehnung
        ? await pruefeNegativIntegriert(sz, fmt)
        : await pruefeIntegriert(sz, fmt);

      const eintrag = {
        szenarioId: sz.id,
        kategorie: sz.kategorie,
        layout: sz.layout,
        format: fmt,
        ...res,
      };
      if (sz.erwarteteAblehnung) {
        negativPruefungen.push(eintrag);
      } else {
        einzelergebnisse.push(eintrag);
        if (!nachFormat.has(fmt)) nachFormat.set(fmt, []);
        nachFormat.get(fmt).push(eintrag);
        if (!nachKategorie.has(sz.kategorie)) nachKategorie.set(sz.kategorie, []);
        nachKategorie.get(sz.kategorie).push(eintrag);
      }
    }
  }

  const proFormat = {};
  for (const [fmt, liste] of [...nachFormat.entries()].sort()) proFormat[fmt] = summiereMetriken(liste);
  const proKategorie = {};
  for (const [kat, liste] of [...nachKategorie.entries()].sort()) proKategorie[kat] = summiereMetriken(liste);

  return {
    schema: "centric-alt08-integriert-matrix/v1",
    seed,
    heldOutSeed,
    laufzeitMs: Date.now() - startMs,
    szenarienAnzahl: szenarien.length,
    gesamt: summiereMetriken(einzelergebnisse),
    proFormat,
    proKategorie,
    negativPruefungen,
    einzelergebnisse,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bericht = fuehreGenauigkeitsMatrixAus();
  if (process.argv.includes("--integriert")) {
    const integriert = await fuehreIntegrierteMatrixAus();
    const ausgabe = { baseline: bericht, integriert };
    if (process.argv.includes("--json")) console.log(JSON.stringify(ausgabe, null, 2));
    else {
      const b = bericht.gesamt, n = integriert.gesamt;
      console.log(`Baseline:   Soll=${b.sollDienste} Richtig=${b.autoRichtig} Falsch=${b.autoFalsch} Unklar=${b.ungeklaert} Still=${b.stillFehlend} Doppelt=${b.doppeltOderZusatz} P=${b.praezision} Abdeckung=${b.automatischeAbdeckung}`);
      console.log(`Integriert: Soll=${n.sollDienste} Richtig=${n.autoRichtig} Falsch=${n.autoFalsch} Unklar=${n.ungeklaert} Still=${n.stillFehlend} Doppelt=${n.doppeltOderZusatz} P=${n.praezision} Abdeckung=${n.automatischeAbdeckung}`);
    }
  } else if (process.argv.includes("--json")) {
    console.log(JSON.stringify(bericht, null, 2));
  } else {
    console.log(`ALT-08 Matrix: ${bericht.szenarienAnzahl} Szenarien, ${bericht.gesamt.testplaene} Prüfläufe, ${bericht.laufzeitMs} ms`);
    console.log("Format       | Pläne |   Soll | Richtig | Falsch | Unklar | Still | Doppelt | Präzision | Abdeckung");
    for (const [fmt, m] of Object.entries(bericht.proFormat)) {
      console.log(`${fmt.padEnd(12)} | ${String(m.testplaene).padStart(5)} | ${String(m.sollDienste).padStart(6)} | ${String(m.autoRichtig).padStart(7)} | ${String(m.autoFalsch).padStart(6)} | ${String(m.ungeklaert).padStart(6)} | ${String(m.stillFehlend).padStart(5)} | ${String(m.doppeltOderZusatz).padStart(7)} | ${String(m.praezision).padStart(9)} | ${String(m.automatischeAbdeckung).padStart(9)}`);
    }
    const g = bericht.gesamt;
    console.log(`${"GESAMT".padEnd(12)} | ${String(g.testplaene).padStart(5)} | ${String(g.sollDienste).padStart(6)} | ${String(g.autoRichtig).padStart(7)} | ${String(g.autoFalsch).padStart(6)} | ${String(g.ungeklaert).padStart(6)} | ${String(g.stillFehlend).padStart(5)} | ${String(g.doppeltOderZusatz).padStart(7)} | ${String(g.praezision).padStart(9)} | ${String(g.automatischeAbdeckung).padStart(9)}`);
  }
}
