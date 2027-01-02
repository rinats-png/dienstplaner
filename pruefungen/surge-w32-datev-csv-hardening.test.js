/* ==========================================================================
   SURGE-W32 — DATEV/Lohnexport, CSV Formula-Injection, 2026→2027 & Header/Dateinamen

   Prüft:
     1. CSV-Formelschutz (=, +, -, @, \t, \r, führender Leerraum/NUL + Formelzeichen,
        Trennzeichen-Quotierung) konsistent über alle Exportpfade ohne Beschädigung
        echter typisierter negativer Zahlen (sowie Schutz gegen -Infinity/NaN).
     2. DATEV-/Lohnexport-Genauigkeit über den Jahreswechsel 2026-12 → 2027-01:
        Silvester→Neujahr-Zuschläge & 06.01. länderbezogen, Lohnart 1200 (Kontostand
        vs. Zuwachs ohne Doppelübertrag), Stunden-/Cent-Rundung ohne „-0,00“/„-0,0“,
        Offen-Monat-Sperren (Client & Server), Mandantentrennung, Umlaute (NFC & NFD)
        in UTF-8-BOM und Windows-1252.
     3. Content-Disposition- & Download-Dateinamen-Härtung (kein CRLF, keine
        Anführungszeichen-Ausbrüche, kein ../ Pfadwechsel).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { csvFeld, csvText, csvDatei } from "../src/csvfeld.js";
import { n2, eur } from "../src/lib/format.js";
import { dateiTeil, sichererDateiname } from "../src/lib/dateiname.js";
import { lade } from "../src/lib/download.js";
import {
  datevSaetze,
  datevCSV,
  tabelleCSV,
  lohnausgabeText,
  lohnexportStand,
  baueRechnung,
  BETREIBER_LEER,
} from "../src/lib/fachlogik.js";
import { kodiereWindows1252, lohnLayoutDatei, lohnDateiPruefung } from "../src/lib/lohn-layouts.js";
import { dateiZahl, kontoVerlaufCSV, zeitkontenCSV, zeitkontenZeilen } from "../src/lib/zeitkonten.js";
import { zeitnachweisCSV } from "../src/lib/zeitnachweis.js";
import { jahresuebersichtCSV } from "../src/lib/jahresuebersicht.js";
import { nachweisCsv } from "../src/module/bereichsplan-rettung.js";
import { planhistorieCsv } from "../src/komponenten/datenschutz-zusatz.jsx";
import { objektberichtAusgabeServer } from "../src/module/objektbericht-ausgabe.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import {
  erzeugeKiLoeschkontrolle,
  LOESCH_PRAEFIX_LOG,
} from "../server/lib/ki-loeschkontrolle.mjs";
import {
  KI_LOESCHKONTROLLE_BASIS,
  kiLoeschkontrolleBehandeln,
} from "../server/funktionen/ki-loeschkontrolle.mjs";
import { zahlungsstatusBehandeln } from "../server/funktionen/zahlungsstatus.mjs";
import { grosskundenBehandeln } from "../server/funktionen/grosskunden.mjs";
import {
  abschliessen,
  lohnexportBestaetigen,
  korrekturBeginnen,
  korrekturFreigeben,
  VORMONAT_OFFEN,
} from "../server/lib/monatsabschluss.mjs";
import { datevAusFreeze, datevHinweise, IST_EINGEFROREN } from "../server/lib/isteinfrieren.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { person, betrieb, plan, werktage, monate } from "./hilfen/e-konto-bestand.mjs";

const WER_L1 = { rolle: "leitung", personId: "l1", person: "l1", name: "Leitung Eins" };
const WER_L2 = { rolle: "leitung", personId: "l2", person: "l2", name: "Leitung Zwei" };

const FORMEL_PAYLOADS = [
  "=1+1",
  "+cmd|' /C calc'!A0",
  "-2+3",
  "@SUM(A1:A5)",
  "\t=1+1",
  "\r=1+1",
  " =1+1",
  "  +SUM(A1)",
  " -2+3",
  "\u00A0@SUM(A1)",
  "\n=1+1",
  "\uFEFF-1+2",
  " \tcmd",
  " \rcmd",
  "\u0000=1+1",
];

/** Zerlegt eine Semikolon- oder Komma-CSV in entquotierte Rohzellen (RFC 4180). */
function parseCsvZellen(csv, trenner = ";") {
  const s = String(csv).replace(/^\uFEFF/, "");
  const zellen = [];
  let akt = "";
  let inAnf = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inAnf) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          akt += '"';
          i++;
        } else {
          inAnf = false;
        }
      } else {
        akt += c;
      }
    } else if (c === '"' && akt === "") {
      inAnf = true;
    } else if (c === trenner) {
      zellen.push(akt);
      akt = "";
    } else if (c === "\r" && s[i + 1] === "\n") {
      zellen.push(akt);
      akt = "";
      i++;
    } else if (c === "\n") {
      zellen.push(akt);
      akt = "";
    } else {
      akt += c;
    }
  }
  if (akt !== "") zellen.push(akt);
  return zellen;
}

function istUnentschaerfteFormel(rohZelle) {
  if (/^[-+]?\d+(?:[.,]\d+)?$/.test(rohZelle)) return false;
  return /^(?:[\s\u0000]*[=+\-@]|[ \u00A0\u0000]*[\t\r])/.test(rohZelle);
}

afterEach(() => {
  vi.useRealTimers();
});

/* ==========================================================================
   1. CSV-Formelschutz & Erhalt typisierter negativer Zahlen
   ========================================================================== */
describe("1. CSV-Formelschutz konsistent über alle Exportpfade", () => {
  it("csvText entschärft alle Formelpräfixe inkl. Leerraum/NUL/Tab/CR, bewahrt aber typisierte endliche negative Zahlen", () => {
    for (const p of FORMEL_PAYLOADS) {
      const aus = csvText(p);
      const entquotiert = parseCsvZellen(aus, ";")[0];
      expect(entquotiert.startsWith("'"), `Payload ${JSON.stringify(p)} -> ${JSON.stringify(aus)}`).toBe(true);
      expect(istUnentschaerfteFormel(entquotiert)).toBe(false);
    }

    /* Typisierte endliche negative Zahlen dürfen NICHT zu Text mit führendem Hochkomma korrumpiert werden. */
    expect(csvText(-2.5)).toBe("-2.5");
    expect(csvText(-100)).toBe("-100");
    expect(csvText(0)).toBe("0");
    expect(csvFeld(-2.5)).toBe("-2.5");
    expect(csvFeld("-2,50")).toBe("-2,50");

    /* Nicht-endliche Zahlen (-Infinity, Infinity, NaN) dürfen niemals als „-Infinity“ (Excel-#NAME?-Formel) stehen. */
    expect(csvFeld(-Infinity)).toBe("");
    expect(csvFeld(Infinity)).toBe("");
    expect(csvFeld(NaN)).toBe("");
    expect(csvText(-Infinity)).toBe("");
    expect(csvText(NaN)).toBe("");

    /* Text-Strings wie "-1" oder "-2+3" bleiben als Freitext entschärft. */
    expect(csvText("-1")).toBe("'-1");
    expect(csvText("-2+3")).toBe("'-2+3");
  });

  it("tabelleCSV, nachweisCsv, planhistorieCsv und Zeitwirtschafts-CSVs schützen alle Spalten (inkl. Datum/Monat/Jahr) und bewahren echte Negativzahlen", () => {
    const tab = tabelleCSV([
      { "=Spalte": " =1+1", saldo: -12.5, kaputt: -Infinity, nan: NaN, text: "a; =CMD" },
    ]);
    expect(tab.startsWith("\uFEFF")).toBe(true);
    expect(parseCsvZellen(tab, ";").filter(istUnentschaerfteFormel)).toEqual([]);
    expect(tab).toContain(";-12.5;");
    expect(tab).not.toContain("-Infinity");

    const rettung = nachweisCsv([
      {
        datum: " =2026-12-31",
        einheit: "\t=cmd",
        mittel: "@RTW",
        dienst: "+Nacht",
        soll: 2,
        zugeordnet: 1,
        ist: -1,
        funktionen: 2,
        offen: ["=Notarzt"],
        status: " -offen",
      },
    ]);
    expect(parseCsvZellen(rettung, ";").filter(istUnentschaerfteFormel)).toEqual([]);
    expect(rettung).toContain(";-1;");

    const hist = planhistorieCsv(
      [{ dienste: [["F", " =Früh"]], personen: [{ personId: "p1", tage: [["\t=2026-12-01", "F"]] }] }],
      [{ id: "p1", nachname: " =Müller", vorname: "\u00A0+Anna", personalnummer: " -100" }],
    );
    expect(parseCsvZellen(hist, ";").filter(istUnentschaerfteFormel)).toEqual([]);

    const pBoese = { nachname: " =1+1", vorname: "\u0000+cmd", personalnummer: " \t@x" };
    const zn = zeitnachweisCSV(pBoese, [
      {
        datum: " =2026-12-31",
        tag: " @Do 31.12.",
        art: "dienst",
        bezeichnung: " -Nacht",
        zeit: "22:00–06:00",
        pause: 30,
        dauer: 7.5,
        zaehlt: 7.5,
        status: " +bestätigt",
        hinweis: "\n=1+1",
      },
    ]);
    expect(parseCsvZellen(zn, ";").filter(istUnentschaerfteFormel)).toEqual([]);

    const kv = kontoVerlaufCSV(pBoese, [
      { ym: " =2026-12", soll: 160, ist: 150, veraenderung: -10, konto: -10, hinweis: " @warn" },
    ]);
    const zk = zeitkontenCSV(
      [{ nachname: " =A", vorname: " +B", personalnummer: " -C", soll: 160, ist: 147.5, differenz: -12.5, konto: -12.5, status: " @ok", hinweis: " \rcmd" }],
      " =2026-12",
      40,
    );
    const ju = jahresuebersichtCSV(
      [{ nachname: " =A", vorname: " +B", personalnummer: " -C", anspruch: 30, genommen: 5, rest: 25, soll: 1920, ist: 1900, differenz: -20, konto: -20, status: " @ok", hinweis: " \tcmd" }],
      " =2026",
      40,
    );
    for (const doc of [kv, zk, ju]) {
      expect(parseCsvZellen(doc, ";").filter(istUnentschaerfteFormel)).toEqual([]);
    }
    expect(zk).toContain(";-12,50;-12,5;");
    expect(ju).toContain(";-20,00;-20,0;");
  });

  it("ki-loeschkontrolle CSV-Export entschärft führenden Leerraum + Formelzeichen, quotiert Semikolon/Tab und erhält typisierte Negativzahlen", async () => {
    const m = new Map();
    const store = {
      get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null),
      setJSON: async (k, v) => { m.set(k, structuredClone(v)); },
      list: async ({ prefix = "" } = {}) => ({
        blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      }),
    };
    const dienst = erzeugeKiLoeschkontrolle({
      store,
      unterSperre: async (_r, fn) => fn(),
      jetzt: () => Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    await dienst.erfasseUebermittlung({
      id: "lk-w32-0001",
      anbieter: "gemini",
      modell: "gemini-2.5-flash",
      betriebHash: "a".repeat(64),
      raumRef: "raum-w32",
      vorgangsRef: "vg-w32-1",
      enthaeltKlarnamen: true,
      uebermitteltAm: Date.UTC(2026, 11, 26, 10, 0, 0),
      fristTage: 7,
      rolle: "system",
    });

    const logKey = [...m.keys()].find((k) => k.startsWith(LOESCH_PRAEFIX_LOG));
    const orig = m.get(logKey);
    m.set(logKey, {
      ...orig,
      nachweisRef: "  =CMD|' /C calc'!A0",
      notizCode: "ref; =1+1\t@SUM(A1)",
      zeit: -5,
    });

    const exp = await dienst.exportiereProtokoll({ format: "csv" });
    expect(exp.ketteOk).toBe(false);
    /* Keine Zelle darf als Formel starten; Semikolon und Tabulator erzwingen RFC-4180-Anführungszeichen. */
    expect(parseCsvZellen(exp.daten, ",").filter(istUnentschaerfteFormel)).toEqual([]);
    expect(exp.daten).toContain('"ref; =1+1\t@SUM(A1)"');
    /* Typisierte negative Zahl -5 bleibt -5 (ohne führendes Hochkomma). */
    expect(parseCsvZellen(exp.daten, ",")).toContain("-5");
  });

  it("ki-loeschkontrolle weist Geheimnismuster in Eingabe ab, maskiert Bestands-CSV als [ENTFERNT] und erhält legitime Refs", async () => {
    const m = new Map();
    const store = {
      get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null),
      setJSON: async (k, v) => { m.set(k, structuredClone(v)); },
      list: async ({ prefix = "" } = {}) => ({
        blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      }),
    };
    let tick = Date.UTC(2026, 11, 29, 10, 0, 0);
    const dienst = erzeugeKiLoeschkontrolle({
      store,
      unterSperre: async (_r, fn) => fn(),
      jetzt: () => tick,
    });
    const synthGoogleKey = "AIza" + "SySyntheticTestOnly0123456789abc";
    const synthSkProjKey = "sk-" + "proj-SyntheticTest_0123456789";
    const synthSkAntKey = "sk-" + "ant-SyntheticTest_0123456789";
    const synthPem = "-----BEGIN " + "SYNTHETIC PRIVATE KEY-----";
    const synthBearer = "Bearer " + "syntheticTokenValue12345";

    /* Eingabe-Ablehnung (fail closed): Geheimnismuster landen weder in Store noch JSON-Export/Hash-Kette. */
    await expect(dienst.erfasseUebermittlung({
      id: "lk-pr970-bad1",
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash: "b".repeat(64),
      raumRef: "raum-pr970",
      vorgangsRef: synthGoogleKey,
      enthaeltKlarnamen: true,
      uebermitteltAm: tick,
      fristTage: 7,
      rolle: "system",
    })).rejects.toMatchObject({ code: "KI_LK_EINGABE" });

    await expect(dienst.erfasseUebermittlung({
      id: "lk-pr970-bad2",
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash: "b".repeat(64),
      raumRef: "raum-pr970",
      vorgangsRef: "vg-pr970-bad2",
      nachweisRef: synthSkProjKey,
      enthaeltKlarnamen: true,
      uebermitteltAm: tick,
      fristTage: 7,
      rolle: "system",
    })).rejects.toMatchObject({ code: "KI_LK_EINGABE" });

    const v1 = await dienst.erfasseUebermittlung({
      id: "lk-pr970-0001",
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash: "b".repeat(64),
      raumRef: "raum-pr970",
      vorgangsRef: "vg-pr970-1",
      enthaeltKlarnamen: true,
      uebermitteltAm: tick,
      fristTage: 7,
      rolle: "system",
    });
    tick += 1000;
    await expect(dienst.nachweisPruefen({
      vorgangId: v1.id,
      erwarteteNr: v1.nr,
      ergebnis: "geprueft_ok",
      nachweisRef: synthGoogleKey,
      notizCode: "nachweis_geprueft_ok",
      rolle: "betreiber",
    })).rejects.toMatchObject({ code: "KI_LK_EINGABE" });
    await expect(dienst.nachweisPruefen({
      vorgangId: v1.id,
      erwarteteNr: v1.nr,
      ergebnis: "geprueft_ok",
      nachweisRef: synthSkProjKey,
      notizCode: "nachweis_geprueft_ok",
      rolle: "betreiber",
    })).rejects.toMatchObject({ code: "KI_LK_EINGABE" });
    await expect(dienst.wiederfreigabe({
      raumRef: "raum-pr970",
      betriebHash: "b".repeat(64),
      erwarteteNr: 0,
      nachweisRef: synthSkAntKey,
      bestaetigt: true,
      rolle: "betreiber",
    })).rejects.toMatchObject({ code: "KI_LK_EINGABE" });

    const synthGithubClassic = ["ghp", "_", "FakeToken0123456789abcdef"].join("");
    const synthGithubOauth = ["gho", "_", "FakeToken0123456789abcdef"].join("");
    const synthGithubPat = ["github_pat", "_", "FakeToken0123456789abcdef"].join("");
    const synthAkia = ["AK", "IA", "0123456789ABCDEF"].join("");
    const synthAsia = ["AS", "IA", "0123456789ABCDEF"].join("");
    const synthPrefixedSk = ["FOO_sk-proj", "-", "FakeKey0123456789abcdef"].join("");
    const synthBearerB64 = ["Bearer", " ", "abc123def456ghi+/="].join("");

    for (const [idx, badRef] of [synthGithubClassic, synthGithubOauth, synthGithubPat, synthAkia, synthAsia, synthPrefixedSk].entries()) {
      await expect(dienst.erfasseUebermittlung({
        id: `lk-pr970-g${idx}`,
        anbieter: "extern-a",
        modell: "modell-1",
        betriebHash: "b".repeat(64),
        raumRef: "raum-pr970",
        vorgangsRef: `vg-pr970-g${idx}`,
        nachweisRef: badRef,
        enthaeltKlarnamen: true,
        uebermitteltAm: tick,
        fristTage: 7,
        rolle: "system",
      }), `badRef-${idx}`).rejects.toMatchObject({ code: "KI_LK_EINGABE" });
    }

    /* Legitime Referenzen (inkl. risk-/task- ohne Fehlalarm) bleiben vollständig erlaubt; Hash-Kette bleibt intakt. */
    await dienst.nachweisPruefen({
      vorgangId: v1.id,
      erwarteteNr: v1.nr,
      ergebnis: "geprueft_ok",
      nachweisRef: "ticket-2026-1234",
      notizCode: "nachweis_geprueft_ok",
      rolle: "betreiber",
    });
    tick += 1000;
    const v2 = await dienst.erfasseUebermittlung({
      id: "lk-pr970-0002",
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash: "b".repeat(64),
      raumRef: "raum-pr970",
      vorgangsRef: "risk-assessment-matrix",
      nachweisRef: "task-beschreibung-neu",
      enthaeltKlarnamen: true,
      uebermitteltAm: tick,
      fristTage: 7,
      rolle: "system",
    });
    tick += 1000;
    await dienst.nachweisPruefen({
      vorgangId: v2.id,
      erwarteteNr: v2.nr,
      ergebnis: "geprueft_ok",
      nachweisRef: "-2345-ref",
      notizCode: "nachweis_geprueft_ok",
      rolle: "betreiber",
    });

    const jsonExpSauber = await dienst.exportiereProtokoll({ format: "json" });
    expect(jsonExpSauber.ketteOk).toBe(true);
    expect(jsonExpSauber.daten).not.toContain(synthGoogleKey);
    expect(jsonExpSauber.daten).not.toContain(synthSkProjKey);
    expect(jsonExpSauber.daten).not.toContain(synthSkAntKey);
    expect(jsonExpSauber.daten).toContain("ticket-2026-1234");
    expect(jsonExpSauber.daten).toContain("task-beschreibung-neu");
    const uebSauber = await dienst.uebersicht();
    expect(JSON.stringify(uebSauber)).not.toContain(synthGoogleKey);
    expect(JSON.stringify(uebSauber)).not.toContain(synthSkProjKey);
    expect(JSON.stringify(uebSauber)).toContain("risk-assessment-matrix");
    expect(JSON.stringify(uebSauber)).toContain("ticket-2026-1234");

    /* Defense-in-Depth im CSV- UND JSON-Export sowie uebersicht() für vorbestehende/manipulierte Store-Einträge. */
    const logKeys = [...m.keys()].filter((k) => k.startsWith(LOESCH_PRAEFIX_LOG)).sort();
    m.set(logKeys[0], {
      ...m.get(logKeys[0]),
      vorgangId: synthGoogleKey,
      nachweisRef: synthSkProjKey,
      notizCode: synthPem,
      rolle: synthBearer,
    });
    m.set(logKeys[2], {
      ...m.get(logKeys[2]),
      vorgangId: synthGithubPat,
      nachweisRef: synthAkia,
      notizCode: synthAsia,
      rolle: synthBearerB64,
    });

    const vorgKey = [...m.keys()].find((k) => k.endsWith("lk-pr970-0001"));
    m.set(vorgKey, { ...m.get(vorgKey), vorgangsRef: synthGithubClassic, nachweisRef: synthPrefixedSk });
    const scopeHash = m.get(vorgKey).scopeHash;
    m.set(`ki:lk:sperre:${scopeHash}`, {
      version: 1,
      scopeHash,
      klarnamenPausiert: false,
      nr: 1,
      grund: "wiederfreigabe",
      ausloeserVorgangId: null,
      aktualisiertAm: tick,
      geprueftVonRolle: "betreiber",
      nachweisRef: synthGithubPat,
    });

    const exp = await dienst.exportiereProtokoll({ format: "csv" });
    const jsonExp = await dienst.exportiereProtokoll({ format: "json" });
    const ueb = await dienst.uebersicht();
    const uebTxt = JSON.stringify(ueb);
    expect(jsonExp.ketteOk).toBe(false);
    for (const geheim of [synthGoogleKey, synthSkProjKey, synthPem, synthBearer, synthGithubClassic, synthGithubPat, synthAkia, synthAsia, synthPrefixedSk, synthBearerB64]) {
      expect(exp.daten, "csv").not.toContain(geheim);
      expect(jsonExp.daten, "json").not.toContain(geheim);
      expect(uebTxt, "uebersicht").not.toContain(geheim);
    }
    const zellen = parseCsvZellen(exp.daten, ",");
    expect(zellen.filter((z) => z === "[ENTFERNT]").length).toBe(8);
    expect(zellen).toContain("ticket-2026-1234");
    expect(zellen).toContain("'-2345-ref");
    expect(jsonExp.daten).toContain("[ENTFERNT]");
    expect(uebTxt).toContain("[ENTFERNT]");
  });

  it("objektberichtCsv entschärft Formelpräfixe auch in Zeitraum (von/bis) und bewahrt typisierte negative Zahlen", () => {
    const csv = objektberichtCsv({
      objekt: " =Objekt Nord",
      von: " =2026-12-31",
      bis: "\u0000+2027-01-01",
      tage: [
        {
          datum: " -2026-12-31",
          zeilen: [{ dienst: " @N", name: "\n=Pforte", soll: 2, ist: 1, fehlt: -1, status: " +offen" }],
        },
      ],
      ereignisse: [{ datum: "2026-12-31", uhrzeit: " =22:00", art: " \t@alarm" }],
    });
    expect(parseCsvZellen(csv, ";").filter(istUnentschaerfteFormel)).toEqual([]);
    expect(csv).toContain(";-1;");
  });
});

/* ==========================================================================
   2. DATEV / Lohnexport Genauigkeit 2026-12 → 2027-01
   ========================================================================== */
describe("2. DATEV / Lohnexport Genauigkeit über 2026-12 → 2027-01", () => {
  const nachtDienst = { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 0 };
  const tagDienst = { id: "T", name: "Tag", kurz: "T", start: "08:00", ende: "16:00", pause: 0 };
  const berDienst = { id: "BD", name: "Bereitschaft", kurz: "BD", start: "16:00", ende: "24:00", pause: 0, form: "bereitschaft", faktor: 0.6 };

  it("rechnet Silvester→Neujahr (2026-12-31 22:00→2027-01-01 06:00), 06.01. länderbezogen und Lohnart 1200 (Kontostand vs. Zuwachs) exakt ohne Doppelübertrag", () => {
    const mon = monate("2026-12", "2027-01");
    const pBy = person("pBY", {
      personalnummer: "1001",
      vorname: "Jörg",
      nachname: "Müller",
      wochenstunden: 30,
      stundenuebertrag: 10,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "eBY" }],
    });
    const pNeg = person("pNEG", {
      personalnummer: "1002",
      vorname: "Bärbel",
      nachname: "Groß",
      wochenstunden: 40,
      stundenuebertrag: -25,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "eBE" }],
    });
    const abw = Object.assign({}, ...[pBy, pNeg].map((p) => plan(mon.flatMap((ym) => werktage(ym)), p.id)));
    /* Silvesternacht auf pBY + Heilige Drei Könige (06.01.2027) auf pBY (Bayern = Feiertag) und pNeg (Berlin = Werktag) + Bereitschaft */
    abw["pBY|2026-12-31"] = "N";
    abw["pBY|2027-01-01"] = "-";
    abw["pBY|2027-01-06"] = "T";
    abw["pNEG|2027-01-06"] = "T";
    abw["pBY|2027-01-10"] = "BD"; // Sonntag 10.01.2027

    const m0 = betrieb(
      { kontobeginn: "2026-12-01" },
      abw,
      [pBy, pNeg],
      {
        bundesland: "BE",
        standorte: [
          { id: "sBY", name: "München", bundesland: "BY" },
          { id: "sBE", name: "Berlin", bundesland: "BE" },
        ],
        einheiten: [
          { id: "eBY", name: "Station Süd", standortId: "sBY", versatzTage: 0 },
          { id: "eBE", name: "Station Nord", standortId: "sBE", versatzTage: 0 },
        ],
        dienstarten: [
          { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 },
          nachtDienst,
          tagDienst,
          berDienst,
        ],
      },
    );

    const rDez = abschliessen(m0, { monat: "2026-12" }, WER_L1, new Date("2027-01-04T10:00:00Z"), "ab-2612", "2027-01-04");
    expect(rDez.status).toBeUndefined();
    const mDez = rDez.mandant;

    /* Silvester 22:00–06:00 auf 2026-12-31: 1h Nacht am 31.12. (23–24) + 6h Nacht am 01.01. (00–06) = 7h Nacht (1400),
       dazu 6h Neujahr-Feiertag (1420) am 01.01. (00–06) plus ggf. Weihnachtstage im Dezember. */
    const sDez = datevSaetze(mDez, "2026-12");
    expect(sDez).toEqual(datevAusFreeze(mDez, "2026-12"));
    const byNachtDez = sDez.find((z) => z.personalnummer === "1001" && z.lohnart === "1400");
    expect(byNachtDez?.stunden).toBe(7);

    const rJan = abschliessen(mDez, { monat: "2027-01" }, WER_L1, new Date("2027-02-03T10:00:00Z"), "ab-2701", "2027-02-03");
    expect(rJan.status).toBeUndefined();
    const mJan = rJan.mandant;

    const sJan = datevSaetze(mJan, "2027-01");
    expect(sJan).toEqual(datevAusFreeze(mJan, "2027-01"));

    /* 06.01.2027 (Heilige Drei Könige): Bayern (1001) bekommt 8h Feiertag (1420), Berlin (1002) keine 06.01.-Feiertagsstunden (nur 01.01. falls Dienst). */
    const byFeiertagJan = sJan.find((z) => z.personalnummer === "1001" && z.lohnart === "1420");
    expect(byFeiertagJan?.stunden).toBe(8);
    /* Bereitschaftsdienst am Sonntag 10.01.2027 (16:00–24:00): 8h Lohnart 1500 + 8h Sonntag 1410 + 1h Nacht 1400 (23–24). */
    expect(sJan.find((z) => z.personalnummer === "1001" && z.lohnart === "1500")?.stunden).toBe(8);
    expect(sJan.find((z) => z.personalnummer === "1001" && z.lohnart === "1410")?.stunden).toBe(8);
    expect(sJan.find((z) => z.personalnummer === "1001" && z.lohnart === "1400")?.stunden).toBe(1);

    /* Lohnart 1200 (Kontostand): Endsaldo 2026-12 wird exakt 1x als Anfang 2027-01 übernommen (kein zweites Mal +10 stundenuebertrag). */
    const kDez = mDez[IST_EINGEFROREN]["pBY|2026-12"].k;
    const fJan = mJan[IST_EINGEFROREN]["pBY|2027-01"];
    expect(fJan.ue).toBe(kDez);
    expect(fJan.k).toBe(Math.round((kDez + fJan.ig - fJan.s) * 10) / 10);
    expect(sJan.find((z) => z.personalnummer === "1001" && z.lohnart === "1200")?.stunden).toBe(Math.round(fJan.k * 100) / 100);

    /* Negativer Kontostand (1002): keine Lohnart-1200-Zeile, keine Kappung auf 0. */
    expect(mJan[IST_EINGEFROREN]["pNEG|2027-01"].k).toBeLessThan(0);
    expect(sJan.find((z) => z.personalnummer === "1002" && z.lohnart === "1200")).toBeUndefined();

    /* Gegenprobe Zuwachs-Modus: 2027-01 Lohnart 1200 enthält nur (ig - s) aus Januar, ohne Vorjahresübertrag. */
    const mZuw0 = { ...mDez, lohnarten: { mehrarbeit: { nr: "1200", text: "Mehrarbeit", form: "zuwachs" } } };
    const mZuwJan = abschliessen(mZuw0, { monat: "2027-01" }, WER_L1, new Date("2027-02-03T10:00:00Z"), "ab-2701-z", "2027-02-03").mandant;
    const kzJan = Math.round((fJan.ig - fJan.s) * 100) / 100;
    expect(datevSaetze(mZuwJan, "2027-01").find((z) => z.personalnummer === "1001" && z.lohnart === "1200")?.stunden).toBe(kzJan);
  });

  it("Rundung von Stunden & Cent: verhindert -0,00 / -0,0 / -0,00 € (auch bei Storno/Korrektur-Summen) und wahrt Cent-Parität 2026-12 → 2027-01", () => {
    const floatRest = -0.1 - 0.2 + 0.3; // -5.551115123125783e-17
    expect(n2(-0)).toBe("0,00");
    expect(n2(-0.001)).toBe("0,00");
    expect(n2(floatRest)).toBe("0,00");
    expect(eur(-0)).not.toContain("-"); // kollision-ok: Minuszeichen vor Nullbetrag
    expect(eur(-0.001)).not.toContain("-"); // kollision-ok: Minuszeichen vor Nullbetrag
    expect(eur(floatRest)).not.toContain("-"); // kollision-ok: Minuszeichen vor Nullbetrag
    expect(dateiZahl(-0, 1)).toBe("0,0");
    expect(dateiZahl(-0.04, 1)).toBe("0,0");
    expect(dateiZahl(-0.001, 2)).toBe("0,00");
    expect(dateiZahl(-3.25, 2)).toBe("-3,25");

    /* Korrekturrevision mit Storno+Neubuchung: Breitformat und Gegenleseblatt dürfen niemals -0,00 zeigen. */
    const p1 = person("p1", { personalnummer: "2001", vorname: "Eva", nachname: "Ärztin", wochenstunden: 40 });
    const abw = { "p1|2026-12-06": "S1", "p1|2026-12-13": "S2" }; // zwei Sonntage
    const m0 = betrieb(
      { kontobeginn: "2026-12-01" },
      abw,
      [p1],
      {
        dienstarten: [
          { id: "S1", name: "So1", start: "10:00", ende: "10:06", pause: 0 }, // 0.1 h
          { id: "S2", name: "So2", start: "10:00", ende: "10:12", pause: 0 }, // 0.2 h
          { id: "N1", name: "Na1", start: "23:00", ende: "24:00", pause: 0 }, // 1.0 h Nacht (23–24 Uhr)
        ],
      },
    );
    const mAb1 = abschliessen(m0, { monat: "2026-12" }, WER_L1, new Date("2027-01-04T10:00:00Z"), "st-1", "2027-01-04").mandant;
    const stand1 = lohnexportStand(mAb1, "2026-12");
    const mExp1 = lohnexportBestaetigen(
      mAb1,
      { monat: "2026-12", abdruck: stand1.abdruck, stand: stand1.stand, revision: stand1.revision, zeilen: stand1.zeilen },
      WER_L1,
      new Date("2027-01-04T11:00:00Z"),
      "lex-1",
    ).mandant;
    const mKor = korrekturBeginnen(
      mExp1,
      { monat: "2026-12", grund: "Nachtdienst am 14.12. nachgetragen", anlass: "nachtrag", exportform: "storno" },
      WER_L1,
      new Date("2027-01-05T09:00:00Z"),
      "kor-1",
      { storno: true },
    ).mandant;
    const mKorMitNacht = { ...mKor, abweichungen: { ...mKor.abweichungen, "p1|2026-12-14": "N1" } };
    const vorschau = korrekturFreigeben(mKorMitNacht, { monat: "2026-12" }, WER_L2, new Date("2027-01-05T10:00:00Z"), "kfg-0", "2027-01-05");
    expect(vorschau.status).toBe(409);
    const mFrei = korrekturFreigeben(
      mKorMitNacht,
      { monat: "2026-12", differenz: vorschau.differenz.abdruck },
      WER_L2,
      new Date("2027-01-05T10:05:00Z"),
      "kfg-1",
      "2027-01-05",
    ).mandant;
    const mAb2 = abschliessen(mFrei, { monat: "2026-12" }, WER_L1, new Date("2027-01-05T10:10:00Z"), "st-2", "2027-01-05").mandant;

    /* Im Storno-Export stehen negative Storno-Stunden (-0,30 in Standard/ANSI, -0.30 in Punkt) als echte Zahlen ohne Hochkomma,
       und im Breitformat summiert sich unveränderter Sonntagszuschlag (-0.3 + 0.3) auf exakt 0,00 (nie -0,00). */
    const csvStd = datevCSV(mAb2, "2026-12");
    expect(csvStd).toContain(";-0,30;");
    expect(csvStd).not.toContain("'-0,30");
    const breit = lohnLayoutDatei(mAb2, "2026-12", "breit");
    expect(breit.text).not.toContain("-0,00");
    expect(lohnausgabeText(mAb2, "2026-12")).not.toContain("-0,00");

    /* Cent-Rundung & Rechnungsparität 2026-12 → 2027-01 */
    const bt = { ...BETREIBER_LEER, firma: "Prüf GmbH", anschrift: "Weg 1\n10115 Berlin", ustId: "DE000000000", iban: "DE00000000000000000000", steuersatz: 19, zahlungsziel: 14 };
    const mRg = {
      id: "m-w32-rg",
      name: "Klinik Süd GmbH",
      branche: "klinik",
      status: "aktiv",
      seit: "2026-10-01",
      anschrift: "Allee 2\n80331 München",
      tarif: "pro",
      preisversion: PREISVERSION_1219,
      preisversionZustimmungen: [],
      rabattGrund: 0,
      pakete: [],
      paketZustimmungen: [],
      paketGrundlage: [],
      preisgestaltung: {},
      standorte: [{ id: "s1", name: "München" }],
      einheiten: [{ id: "e1", name: "E1", standortId: "s1" }],
      dienstarten: [],
      qualifikationen: [],
      zyklus: { tage: ["-"] },
      anker: "2026-01-05",
      einstellungen: { ruhezeit: 11, maxFolge: 6 },
      personen: [{ id: "p1", vorname: "Anna", nachname: "Müller", rolle: "leitung", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: {},
      abwesenheiten: [],
      erfassung: {},
      einstempeln: {},
      anfragen: [],
      nachrichten: [],
      bestaetigungen: [],
      protokoll: [],
    };
    mitTagesdatum("2027-01-05", () => {
      const r2612 = baueRechnung({ betreiber: bt }, mRg, "2026-12");
      const r2701 = baueRechnung({ betreiber: bt }, mRg, "2027-01");
      for (const rg of [r2612, r2701]) {
        expect(Math.round((rg.netto + rg.steuer) * 100)).toBe(Math.round(rg.brutto * 100));
        expect("fehler" in rechnungenPruefen([rg], [], { mandanten: [mRg], heute: "2027-01-05", jetzt: "2027-01-05T10:00:00Z" })).toBe(false);
      }
    });
  });

  it("Offen-Monat-Sperren (Client & Server): keine künftigen Planzeiten/Mehrarbeit im offenen Monat, Abschluss & Lohnexport-Bestätigung strikt gesperrt", () => {
    const p1 = person("p1", { personalnummer: "3001", vorname: "Karl", nachname: "Öchsle", wochenstunden: 20, stundenuebertrag: 30 });
    const m0 = betrieb(
      { kontobeginn: "2026-12-01" },
      {
        "p1|2027-01-10": "N", // vergangener Sonntag+Nacht (zählt im Zwischenstand am 15.01.)
        "p1|2027-01-14": "N", // gestern über Mitternacht unbestätigt (zählt am 15.01. noch NICHT!)
        "p1|2027-01-20": "N", // Zukunft (zählt im Zwischenstand NICHT!)
      },
      [p1],
      { dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 }] },
    );

    vi.useFakeTimers({ now: new Date("2027-01-15T10:00:00Z"), toFake: ["Date"] });
    mitTagesdatum("2027-01-15", () => {
      const zwischen = datevSaetze(m0, "2027-01");
      /* Nur die Nacht vom 10.01. (7h Nacht 1400, 2h Sonntag 1410); weder 14.01. noch 20.01., und KEINE Mehrarbeit 1200 im offenen Monat! */
      expect(zwischen.find((z) => z.lohnart === "1400")?.stunden).toBe(7);
      expect(zwischen.find((z) => z.lohnart === "1200")).toBeUndefined();
      expect(lohnexportStand(m0, "2027-01")).toBeNull();
    });

    /* Server: laufender/künftiger Monat darf nicht abgeschlossen werden (422). */
    expect(abschliessen(m0, { monat: "2027-01" }, WER_L1, new Date("2027-01-15T10:00:00Z"), "a1", "2027-01-15").status).toBe(422);
    expect(abschliessen(m0, { monat: "2027-02" }, WER_L1, new Date("2027-01-15T10:00:00Z"), "a2", "2027-01-15").status).toBe(422);
    /* Server: offener Monat darf nicht als Lohnexport bestätigt werden (409). */
    expect(lohnexportBestaetigen(m0, { monat: "2026-12" }, WER_L1, new Date("2027-01-15T10:00:00Z"), "l1").status).toBe(409);

    /* Server: 2027-01 abgeschlossen, aber 2026-12 noch offen → Lohnexport-Bestätigung für 2027-01 mit 409 VORMONAT_OFFEN gesperrt! */
    const mJanAlleine = abschliessen(m0, { monat: "2027-01" }, WER_L1, new Date("2027-02-02T10:00:00Z"), "aj", "2027-02-02").mandant;
    expect(datevHinweise(mJanAlleine, "2027-01").vormonateOffen).toContain("2026-12");
    const stJan = lohnexportStand(mJanAlleine, "2027-01");
    const abwVormonat = lohnexportBestaetigen(
      mJanAlleine,
      { monat: "2027-01", abdruck: stJan.abdruck, stand: stJan.stand, revision: stJan.revision, zeilen: stJan.zeilen },
      WER_L1,
      new Date("2027-02-02T11:00:00Z"),
      "lj",
    );
    expect(abwVormonat.status).toBe(409);
    expect(abwVormonat.code).toBe(VORMONAT_OFFEN);
  });

  it("Mandantentrennung & deutsche Umlaute (NFC + macOS-NFD) in UTF-8-BOM und Windows-1252", () => {
    /* NFD-zerlegte Umlaute („Mu\u0308ller“, „Jo\u0308rg“, „A\u0308rztin“, „Gro\u0308ße“) dürfen in Windows-1252 NICHT zu „?“ werden! */
    const nfdProbe = kodiereWindows1252("Mu\u0308ller, Jo\u0308rg — A\u0308rztin Gro\u0308ße €");
    expect(nfdProbe.ersetzt).toEqual([]);
    expect(nfdProbe.text).toBe("Müller, Jörg — Ärztin Größe €");
    expect(nfdProbe.bytes.includes(0x3f)).toBe(false);
    expect(nfdProbe.bytes.includes(0xfc)).toBe(true); // ü

    const pA = person("pA", { personalnummer: "4001", vorname: "Jo\u0308rg", nachname: "Mu\u0308ller", wochenstunden: 30, stundenuebertrag: 12 });
    const pB = person("pB", { personalnummer: "9999", vorname: "Geheim", nachname: "Fremdmandant", wochenstunden: 30, stundenuebertrag: 50 });
    const mA = betrieb({ kontobeginn: "2026-12-01" }, { "pA|2026-12-25": "N" }, [pA], {
      id: "m-tenant-a",
      name: "Klinik Süd",
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 }],
    });
    const mB = betrieb({ kontobeginn: "2026-12-01" }, { "pB|2026-12-25": "N" }, [pB], {
      id: "m-tenant-b",
      name: "Klinik Fremd",
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 }],
    });

    const mAAb = abschliessen(mA, { monat: "2026-12" }, WER_L1, new Date("2027-01-03T10:00:00Z"), "ta-1", "2027-01-03").mandant;
    for (const layout of ["standard", "ansi", "punkt", "breit"]) {
      const pr = lohnDateiPruefung(mAAb, "2026-12", layout);
      expect(pr.befunde.filter((b) => b.code === "zeichen-ersetzt"), layout).toEqual([]);
      expect(pr.datei.text).not.toContain("Fremdmandant");
      expect(pr.datei.text).not.toContain("9999");
      if (layout === "ansi") {
        expect(pr.datei.text).toContain("Müller");
        expect(pr.datei.text).toContain("Jörg");
        expect(pr.datei.bytes[0]).not.toBe(0xef);
      } else {
        expect(pr.datei.text.startsWith("\uFEFF")).toBe(true);
      }
    }

    const sitzA = { rolle: "leitung", mandant: mAAb, person: { id: "lA", rolle: "leitung", bereich: "ALLE" } };
    const zkA = zeitkontenZeilen(sitzA, mAAb, "2026-12");
    expect(zkA.map((z) => z.id)).toEqual(["pA"]);
    expect(mB.monatsabschluss).toBeUndefined();
  });
});

/* ==========================================================================
   3. Content-Disposition & Dateinamen-Sanitisierung (kein CRLF / Pfadwechsel)
   ========================================================================== */
describe("3. Header- und Dateinamen-Härtung (Content-Disposition & Downloads)", () => {
  let wurzel, store, betreiberToken, leitungAToken, leitungBToken;
  const HOST = "127.0.0.1:3000";

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-cd-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w32-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    store = getStore({ name: "centric", consistency: "strong" });
    await B.bestandSchreiben(
      store,
      "w32-raum",
      {
        version: 9,
        mandanten: [
          {
            id: "m-a",
            name: "Haus Süd",
            einheiten: [{ id: "e1" }],
            personen: [{ id: "la", vorname: "Anna", nachname: "Alpha", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
            nachrichten: [],
            notrufe: [],
            anfragen: [],
          },
          {
            id: "m-b",
            name: "Haus Nord",
            einheiten: [{ id: "e2" }],
            personen: [{ id: "lb", vorname: "Berta", nachname: "Beta", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }],
            nachrichten: [],
            notrufe: [],
            anfragen: [],
          },
        ],
      },
      { durch: "W32-Test" },
    );

    betreiberToken = (await sitzungAnlegen({ bestand: "w32-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true })).token;
    leitungAToken = (await sitzungAnlegen({ bestand: "w32-raum", name: "Anna", rolle: "leitung", person: "la", betrieb: 0, mandantId: "m-a" })).token;
    leitungBToken = (await sitzungAnlegen({ bestand: "w32-raum", name: "Berta", rolle: "leitung", person: "lb", betrieb: 1, mandantId: "m-b" })).token;
  });

  afterAll(async () => {
    await rm(wurzel, { recursive: true, force: true });
  });

  it("ki-loeschkontrolle exportHandler bereinigt Content-Disposition-Dateinamen gegen CRLF, Quotes und ../ Pfadwechsel", async () => {
    const req = new Request(`http://${HOST}${KI_LOESCHKONTROLLE_BASIS}/export?format=csv`, {
      method: "GET",
      headers: { host: HOST, origin: `http://${HOST}` },
    });
    const fakeDienst = {
      exportiereProtokoll: async () => ({
        format: "csv",
        contentType: "text/csv; charset=utf-8",
        dateiname: '../../etc/passwd"; filename="evil.bat\r\nX-Injected: 1.csv',
        daten: "id,ereignis\n1,test",
        ketteOk: true,
      }),
    };
    const res = await kiLoeschkontrolleBehandeln(req, {
      store,
      dienst: fakeDienst,
      bremsePruefen: false,
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
    });
    expect(res.status).toBe(200);
    const cd = res.headers.get("content-disposition") || "";
    expect(cd).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
    expect(cd).not.toContain(".."); // kollision-ok: Pfadwechsel-Zeichen in Content-Disposition
    expect(cd).not.toContain("/"); // kollision-ok: Pfadtrenner in Content-Disposition
    expect(cd).not.toContain("\\"); // kollision-ok: Windows-Pfadtrenner in Content-Disposition
    expect(cd).not.toMatch(/[\r\n]/);
    expect(res.headers.get("x-injected")).toBeNull();
  });

  it("zahlungsstatus rechnung-html bereinigt ../-Pfadwechsel aus rechnungsNummer in Content-Disposition und wahrt Mandantentrennung", async () => {
    const mkReq = (pfad, { method = "GET", token, body } = {}) =>
      new Request(`http://${HOST}${pfad}`, {
        method,
        headers: {
          host: HOST,
          origin: `http://${HOST}`,
          "x-forwarded-for": "10.32.0.1",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    const createRes = await zahlungsstatusBehandeln(
      mkReq("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          mandantName: "Haus Süd",
          rechnungsNummer: "../../etc/passwd..2027-01",
          istTestrechnung: true,
          anbieter: "testausgang",
          steuersatz: 19,
          positionen: [{ text: "Pro", art: "grundtarif", betragEuro: 149 }],
        },
      }),
      { store, jetztIso: "2027-01-05T10:00:00.000Z", betreiberFaktorFrischFn: async () => ({ aktiv: true }) },
    );
    expect(createRes.status).toBe(201);
    const { rechnung } = await createRes.json();

    /* Fremder Mandant m-b → 403 */
    const fremdRes = await zahlungsstatusBehandeln(
      mkReq(`/api/zahlungsstatus/rechnung-html?id=${rechnung.id}`, { token: leitungBToken }),
      { store, jetztIso: "2027-01-05T10:01:00.000Z" },
    );
    expect(fremdRes.status).toBe(403);

    /* Eigener Mandant m-a → 200 mit sauberem Content-Disposition ohne „..“ */
    const okRes = await zahlungsstatusBehandeln(
      mkReq(`/api/zahlungsstatus/rechnung-html?id=${rechnung.id}`, { token: leitungAToken }),
      { store, jetztIso: "2027-01-05T10:01:00.000Z" },
    );
    expect(okRes.status).toBe(200);
    const cd = okRes.headers.get("content-disposition") || "";
    expect(cd).toMatch(/^attachment; filename="[A-Za-z0-9._-]+\.html"$/);
    expect(cd).not.toContain(".."); // kollision-ok: Pfadwechsel-Zeichen in Content-Disposition
    expect(cd).not.toContain("/"); // kollision-ok: Pfadtrenner in Content-Disposition

    /* grosskunden angebote/pdf bereinigt bösartige Angebotsnummern („../..\r\n"“) sauber auf „Angebot-angebot.pdf“ */
    await store.setJSON("grosskunden:angebote", {
      jahr: 2027,
      laufendeNr: 1,
      items: [
        {
          id: "ang_w32_1",
          nummer: '../..\r\n"../',
          mandantId: "m-a",
          mandantName: "Haus Süd",
          titel: "Testangebot",
          status: "entwurf",
          gueltigBis: "2027-02-28",
          erstelltAm: "2027-01-05T10:00:00.000Z",
          aktualisiertAm: "2027-01-05T10:00:00.000Z",
          konfiguration: { tarif: "corporate", aktiveMitarbeiter: 100, planer: 3, standortPersonen: [100], pakete: [] },
          berechnung: { monatlichNetto: 500, einmaligNetto: 0, positionen: [] },
        },
      ],
    });
    const pdfRes = await grosskundenBehandeln(
      new Request(`http://${HOST}/api/grosskunden/angebote/pdf?id=ang_w32_1`, {
        method: "GET",
        headers: { host: HOST, origin: `http://${HOST}` },
      }),
      {
        store,
        sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }),
      },
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-disposition")).toBe('attachment; filename="Angebot-angebot.pdf"');
  });

  it("sichererDateiname, lade(), exportTabelle und objektberichtAusgabeServer verhindern Pfadwechsel/CRLF und bewahren deutsche Umlaute", async () => {
    expect(sichererDateiname("lohnausgabe_Haus_Süd_2026-12.csv")).toBe("lohnausgabe_Haus_Süd_2026-12.csv");
    expect(sichererDateiname("../../etc/passwd\r\n\"evil\".csv")).not.toMatch(/\.\.|[/\\\r\n"]/);
    expect(dateiTeil("Haus Süd/../Ost\r\n")).toBe("Haus_Süd_Ost_");

    /* DOM-Probe für lade() */
    let gesetzterDownload = null;
    const origDoc = globalThis.document;
    const origUrl = globalThis.URL;
    globalThis.URL = Object.assign(function URL(...a) { return new origUrl(...a); }, origUrl, {
      createObjectURL: () => "blob:test-w32",
      revokeObjectURL: () => {},
    });
    globalThis.document = {
      createElement: () => ({ click: () => {}, set download(v) { gesetzterDownload = v; }, get download() { return gesetzterDownload; } }),
      body: { appendChild: () => {}, removeChild: () => {} },
    };
    try {
      expect(lade("../../evil\r\nname.csv", "a;b", "text/csv;charset=utf-8")).toBe(true);
      expect(gesetzterDownload).not.toMatch(/\.\.|[/\\\r\n"]/);

      /* exportTabelle bereinigt auch den Tabellennamen gegen ../ und Steuerzeichen */
      gesetzterDownload = null;
      const sitz = { mandant: { id: "m1", name: "Haus Süd" }, person: { id: "l1", rolle: "leitung" } };
      aktionenStammdaten({
        sitz,
        ref: { current: { mandanten: [sitz.mandant], session: { mandantId: "m1" } } },
        mUpd: () => {},
        melde: () => {},
        setAusgabe: () => {},
      }).exportTabelle("../../geheim\r\n", [{ a: 1 }]);
      expect(gesetzterDownload).toBe("Haus_Süd__geheim_.csv");
    } finally {
      globalThis.document = origDoc;
      globalThis.URL = origUrl;
    }

    /* objektberichtAusgabeServer bereinigt den vom Server gelieferten Dateinamen vor dem Speichern */
    let empfangenerName = null;
    const k = {
      berichtZugriff: "voll",
      heute: "2026-12-31",
      demo: false,
      m: {
        id: "m1",
        pakete: ["sicherheit"],
        einstellungen: {
          branchenmodule: {
            posten: { an: true },
            objektbericht: { an: true, mitbestimmung: { grundlage: "BV 1/26", bestaetigtAm: "2026-11-01T10:00:00.000Z" } },
          },
        },
        objekte: [{ id: "o1", name: "Tor Nord", posten: [] }],
      },
    };
    const res = await objektberichtAusgabeServer(
      k,
      { objektId: "o1", von: "2026-12-31", bis: "2027-01-01" },
      {
        lesen: async () => ({
          csv: { name: "../../traversal\r\n\"x\".csv", inhalt: "\uFEFFObjekt;Tor Nord\r\n", typ: "text/csv;charset=utf-8" },
          hinweise: [],
        }),
        laden: (name) => {
          empfangenerName = name;
          return true;
        },
      },
    );
    expect(res.quelle).toBe("server");
    expect(empfangenerName).not.toMatch(/\.\.|[/\\\r\n"]/);
  });
});
