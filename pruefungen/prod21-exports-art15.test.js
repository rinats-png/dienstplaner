// zeit-ok: Nur erfundene Testdaten; die Uhr dient allein der Szenarioanlage (Zugangscodes, Sitzungen).
/* ==========================================================================
   PROD-21 — Exports (CSV/DATEV/Objektbericht/Vollausgabe/Data-Act/Personalimport)
             & DSGVO Art. 15 Self-Export Audit

   Regressionsprüfung für alle Exportpfade:
     1. CSV-Formelinjektionsschutz (=, +, -, @, \t, \r inkl. Unicode-Leerraum,
        Formatzeichen \p{Cf}, Steuerzeichen \p{Cc}, führende Anführungszeichen),
        UTF-8 BOM, deutsche Umlaute (äöüß€, NFC/NFD) & CRLF-Konsistenz.
     2. DSGVO Art. 15 Selbstauskunft (GET /api/auskunft):
        - Null Durchsickern fremder Namen/IDs/Gesundheitsdaten/Notizen,
        - eigene Art.-16-Berichtigung als Nachtrag ohne Überschreiben des Originals,
        - fail-closed 503 BESTAND_UNLESBAR bei unlesbarer Nebenscherbe
          (Einsatznachweise, Planhistorie, Rückmeldungen) ohne Teilausgabe.
     3. Vollausgabe & Data-Act Export:
        - Null NaN/Infinity/undefined-Lecks,
        - strikte Mandantentrennung (m-a vs. m-b),
        - Schema-Vollständigkeit ohne Geheimnisse/Betreiberinterna.
     4. Objektbericht CSV/JSON (GET /api/objektbericht):
        - Null PII an unberechtigte Rollen (mitarbeiter, subplaner, betriebsrat,
          kunde, betreiber, Sicherungsschlüssel) oder fremde Mandanten,
        - Null Mitarbeiter-PII / Wachbuch-Freitext auch für berechtigte Rollen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { csvFeld, csvText, csvDatei } from "../src/csvfeld.js";
import { datevCSV, vollExport, tabelleCSV } from "../src/lib/fachlogik.js";
import { lohnLayoutDatei } from "../src/lib/lohn-layouts.js";
import { importVorlage } from "../src/lib/import-vorlage.js";
import { objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import { erzeugeKiLoeschkontrolle, LOESCH_PRAEFIX_LOG } from "../server/lib/ki-loeschkontrolle.mjs";
import { vollausgabeBetrieb, EXPORT_GEHEIMNISSE } from "../server/lib/sicherungen.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { originalPruefwert, BERICHTIGUNG_FELD } from "../server/lib/modul-berichtigung.mjs";
import { aufbauen } from "./hilfen/szenario.mjs";
import { person as kPerson, betrieb as kBetrieb } from "./hilfen/e-konto-bestand.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;

/** RFC-4180 CSV-Zellenparser für Semikolon- oder Kommadateien. */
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

const ERWEITERTE_FORMEL_PAYLOADS = [
  "=1+1",
  "+CMD|' /C calc'!A0",
  "-2+3",
  "@SUM(A1:A5)",
  "\t=1+1",
  "\r=1+1",
  " =1+1",
  "\u00A0=1+1",
  "\u2000+1+1",
  "\u3000-2+3",
  "\u200B=CMD|' /C calc'!A0",
  "\u200C+1+1",
  "\u2060@SUM(A1)",
  "\u00AD-2+3",
  "\uFEFF=1+1",
  "\u0000=1+1",
  "\u0001=1+1",
  "\x1B+1+1",
  "\u007F-2+3",
  "\u0085@SUM(A1)",
  '"=1+1',
  '"+CMD',
  '"-2+3',
  '"@SUM(A1)',
  ' "=1+1',
  '\u200B"=1+1',
];

/* ==========================================================================
   1. CSV Formula-Injection, UTF-8 BOM, Umlaute (äöüß€) & CRLF
   ========================================================================== */
describe("1. CSV Formula-Injection, UTF-8 BOM, Umlaute (äöüß€) & CRLF", () => {
  it("csvText entschärft alle Formelpräfixe inkl. Unicode-Leerraum, \\p{Cf}, \\p{Cc} und führender Quotes", () => {
    for (const p of ERWEITERTE_FORMEL_PAYLOADS) {
      const aus = csvText(p);
      const zelle = parseCsvZellen(aus, ";")[0];
      expect(zelle.startsWith("'"), `Payload ${JSON.stringify(p)} -> ${JSON.stringify(aus)}`).toBe(true);
    }
    /* Typisierte negative Zahlen bleiben unberührt; NaN/Infinity werden leer */
    expect(csvText(-4.25)).toBe("-4.25");
    expect(csvText(NaN)).toBe("");
    expect(csvText(Infinity)).toBe("");
    expect(csvText(-Infinity)).toBe("");
    expect(csvFeld(NaN)).toBe("");
    expect(csvFeld(-Infinity)).toBe("");

    /* UTF-8 BOM, CRLF & deutsche Umlaute + Euro */
    const datei = csvDatei(["Name;Betrag", `${csvText("Müller-Jörg Straße")};${csvText("12,50 € äöüß")}`]);
    expect(datei.startsWith("\uFEFF")).toBe(true);
    expect(datei).toContain("\r\n");
    expect(datei.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: Zeilenumbruch-Pruefung
    expect(datei).toContain('Müller-Jörg Straße;"12,50 € äöüß"');
  });

  it("objektberichtCsv entschärft \\p{Cf}, \\p{Cc} und führende Quotes und bewahrt Umlaute + CRLF", () => {
    const csv = objektberichtCsv({
      objekt: "\u200B=Objekt Süd €",
      von: "2026-12-01",
      bis: "2026-12-01",
      tage: [
        {
          datum: "2026-12-01",
          zeilen: [
            { dienst: '"=N', name: "\u0001+Pforte äöüß", soll: 3, ist: 3, fehlt: 0, status: "ok" },
            { dienst: "\u007F@F", name: "\u2060-Tor €", soll: 3, ist: 2, fehlt: 1, status: "ok" },
          ],
        },
      ],
      ereignisse: [{ datum: "2026-12-01", uhrzeit: "08:00", art: "vorkommnis" }],
    });
    const zellen = parseCsvZellen(csv, ";");
    expect(zellen.find((z) => z.includes("Objekt Süd €"))?.startsWith("'")).toBe(true);
    expect(zellen.find((z) => z.includes("Pforte äöüß"))?.startsWith("'")).toBe(true);
    expect(zellen.find((z) => z.includes("Tor €"))?.startsWith("'")).toBe(true);
    expect(zellen.find((z) => z.includes('"=N'))?.startsWith("'")).toBe(true);
    expect(csv).toContain("\r\n");
    expect(csv.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: Zeilenumbruch-Pruefung
  });

  it("ki-loeschkontrolle CSV-Export entschärft \\p{Cf}, \\p{Cc} und führende Quotes", async () => {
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
      id: "lk-p21-0001",
      anbieter: "gemini",
      modell: "gemini-2.5-flash",
      betriebHash: "b".repeat(64),
      raumRef: "raum-p21",
      vorgangsRef: "vg-p21-1",
      enthaeltKlarnamen: false,
      uebermitteltAm: Date.UTC(2026, 11, 26, 10, 0, 0),
      fristTage: 7,
      rolle: "system",
    });
    const logKey = [...m.keys()].find((k) => k.startsWith(LOESCH_PRAEFIX_LOG));
    m.set(logKey, {
      ...m.get(logKey),
      nachweisRef: "\u200B=CMD|' /C calc'!A0",
      notizCode: '"=1+1',
    });
    const exp = await dienst.exportiereProtokoll({ format: "csv" });
    const zellen = parseCsvZellen(exp.daten, ",");
    expect(zellen.find((z) => z.includes("CMD"))?.startsWith("'")).toBe(true);
    expect(zellen.find((z) => z.includes('"=1+1'))?.startsWith("'")).toBe(true);
  });

  it("DATEV/Lohnexport (standard, ansi, punkt, breit) normalisiert NFD-Umlaute zu NFC, hat BOM/CRLF und leakt kein NaN/Infinity", () => {
    const p1 = kPerson("p1", {
      personalnummer: "1001",
      vorname: "Jo\u0308rg",
      nachname: "Mu\u0308ller-Groß",
      wochenstunden: 30,
      stundenuebertrag: 5,
    });
    const m0 = kBetrieb(
      { kontobeginn: "2026-12-01" },
      { "p1|2026-12-25": "N" },
      [p1],
      { dienstarten: [{ id: "N", name: "Nacht €", start: "22:00", ende: "06:00", pause: 0 }] },
    );
    const mAb = abschliessen(
      m0,
      { monat: "2026-12" },
      { rolle: "leitung", personId: "l1", person: "l1", name: "Leitung" },
      new Date("2027-01-03T10:00:00Z"),
      "ab-p21",
      "2027-01-03",
    ).mandant;

    const std = datevCSV(mAb, "2026-12");
    expect(std.startsWith("\uFEFF")).toBe(true);
    expect(std).toContain("Müller-Groß");
    expect(std).toContain("Jörg");
    expect(std).not.toContain("u\u0308");
    expect(std).toContain("\r\n");
    expect(std.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: Zeilenumbruch-Pruefung

    for (const id of ["standard", "ansi", "punkt", "breit"]) {
      const d = lohnLayoutDatei(mAb, "2026-12", id);
      expect(d.text, id).not.toMatch(/NaN|Infinity|undefined/);
      expect(d.text, id).toContain("Müller-Groß");
      expect(d.text, id).toContain("\r\n");
      expect(d.text.replace(/\r\n/g, ""), id).not.toContain("\n"); // kollision-ok: Zeilenumbruch-Pruefung
      if (id !== "ansi") expect(d.text.startsWith("\uFEFF"), id).toBe(true);
    }
  });

  it("Personalimport-Vorlage liefert UTF-8 BOM, CRLF und saubere Kopfzeile", () => {
    const v = importVorlage();
    expect(v.startsWith("\uFEFF")).toBe(true);
    expect(v.endsWith("\r\n")).toBe(true);
    expect(v).toContain("Nachname;Vorname;Einheit;Personalnummer;E-Mail");
  });
});

/* ==========================================================================
   2–4. Endpunkt-Audits: Art. 15 (71), Vollausgabe & Objektbericht
   ========================================================================== */
describe("2–4. Endpunkt-Audits: Art. 15 Self-Export (71), Vollausgabe & Objektbericht", () => {
  const RAUM = "r-prod21-audit";
  const TAG = "2026-12-10";
  const BESTAETIGT = { grundlage: "BV 21/2026", bestaetigtAm: "2026-11-01T10:00:00.000Z" };
  let Z, ablage, nachweisSchluessel, planhistorieSchluessel, rueckmeldungSchluessel;
  let nr = 0;

  async function zugang(rolle, mandantId, personId, extra = {}) {
    const code = `PR21-${String(++nr).padStart(4, "0")}-CODE`;
    await Z.K.kontoSchreiben(Z.laden(), ablage(code), {
      name: `${rolle}-${mandantId}`,
      bestand: RAUM,
      rolle,
      person: personId,
      betrieb: mandantId === "m-a" ? 0 : 1,
      mandantId,
      demo: false,
      ...extra,
    });
    const a = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
    expect(a.daten.token, JSON.stringify(a.daten)).toBeTruthy();
    return a.daten.token;
  }

  beforeAll(async () => {
    process.env.CENTRIC_BERICHTIGUNG_NACHTRAG = "true";
    Z = await aufbauen("prod21");
    ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
    ({ nachweisSchluessel } = await import("../server/lib/einsatz-nachweis.mjs"));
    ({ planhistorieSchluessel } = await import("../server/lib/planhistorie.mjs"));
    ({ rueckmeldungSchluessel } = await import("../server/lib/rueckmeldung.mjs"));

    const mA = {
      id: "m-a",
      name: "Klinik Süd GmbH",
      pakete: ["sicherheit"],
      einheiten: [{ id: "e-a", name: "Station Süd" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
      objekte: [
        {
          id: "obj-a",
          name: "Objekt Süd €",
          posten: [{ id: "po-a", name: "Pforte äöüß", soll: { F: 3 }, qualifikationen: [] }],
        },
      ],
      einstellungen: {
        branchenmodule: {
          posten: { an: true },
          objektbericht: { an: true, mitbestimmung: BESTAETIGT },
          bereichsplan: { an: false },
        },
      },
      personen: [
        {
          id: "p-la",
          vorname: "Lea",
          nachname: "LeitungAlpha",
          rolle: "leitung",
          status: "aktiv",
          bereich: "ALLE",
          notiz: "INTERNE-LEITUNGSNOTIZ-LA",
          kalenderGeheim: "SECRET-KAL-LA",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-ma1",
          vorname: "Mira",
          nachname: "MitarbeiterEins",
          rolle: "mitarbeiter",
          status: "aktiv",
          bereich: "e-a",
          notiz: "EIGENE-NOTIZ-MA1",
          kalenderGeheim: "SECRET-KAL-MA1",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-ma2",
          vorname: "Bernd",
          nachname: "FremdKollegeGeheim",
          rolle: "mitarbeiter",
          status: "aktiv",
          bereich: "e-a",
          notiz: "GEHEIME-PLANUNGSNOTIZ-MA2",
          kalenderGeheim: "SECRET-KAL-MA2",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-plan",
          vorname: "Paula",
          nachname: "PlanungA",
          rolle: "planer",
          status: "aktiv",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-sub",
          vorname: "Sven",
          nachname: "SubplanerA",
          rolle: "subplaner",
          status: "aktiv",
          bereich: "e-a",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-br",
          vorname: "Berta",
          nachname: "BetriebsratA",
          rolle: "betriebsrat",
          status: "aktiv",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
        {
          id: "p-kd",
          vorname: "Klaus",
          nachname: "KundeA",
          rolle: "kunde",
          status: "aktiv",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-a" }],
        },
      ],
      abweichungen: { [`p-ma1|${TAG}`]: "F", [`p-ma2|${TAG}`]: "F" },
      erfassung: {
        [`p-ma1|${TAG}`]: { start: "06:00", ende: "14:00", bestaetigt: true, pause: 30 },
        [`p-ma2|${TAG}`]: { start: "06:00", ende: "14:00", bestaetigt: true, pause: 30 },
      },
      postenPlan: { [`p-ma1|${TAG}`]: "po-a", [`p-ma2|${TAG}`]: "po-a" },
      bereichsPlan: { [`p-ma1|${TAG}`]: "ALT-BEREICH", [`p-ma2|${TAG}`]: "FREMD-BEREICH" },
      [BERICHTIGUNG_FELD]: [
        {
          id: "ber-ma1-1",
          modul: "bereichsplan",
          feld: "bereichsPlan",
          schluessel: `p-ma1|${TAG}`,
          wert: "NEU-BEREICH-ART16",
          originalPruef: originalPruefwert("ALT-BEREICH"),
          grund: "art16",
          aktenzeichen: "DS-2026-021",
          am: "2026-12-12T10:00:00.000Z",
          von: "p-la",
        },
        {
          id: "ber-ma2-1",
          modul: "bereichsplan",
          feld: "bereichsPlan",
          schluessel: `p-ma2|${TAG}`,
          wert: "FREMD-ART16-GEHEIM",
          originalPruef: originalPruefwert("FREMD-BEREICH"),
          grund: "art16",
          aktenzeichen: "DS-2026-099",
          am: "2026-12-12T10:00:00.000Z",
          von: "p-la",
        },
      ],
      abwesenheiten: [
        { id: "ab-1", personId: "p-ma1", art: "urlaub", von: "2026-12-15", bis: "2026-12-16", notiz: "EIGENER-URLAUB" },
        { id: "ab-2", personId: "p-ma2", art: "krank", von: "2026-12-15", bis: "2026-12-16", notiz: "DIAGNOSE-GEHEIM-MA2" },
      ],
      krankmeldungen: [
        {
          id: "kr-2",
          personId: "p-ma2",
          von: "2026-12-15",
          bis: "2026-12-16",
          status: "endgueltig",
          notiz: "ARZTBERICHT-GEHEIM-MA2",
          verlauf: [{ schritt: "eingegangen", von: "p-ma2", rolle: "mitarbeiter", zeit: "2026-12-15T07:00:00Z" }],
        },
      ],
      wachbuch: {
        wb1: {
          id: "wb1",
          objektId: "obj-a",
          datum: TAG,
          uhrzeit: "08:30",
          art: "vorkommnis",
          text: "WACHBUCH-FREITEXT-PII-BERND-GEHEIM",
          erfasstVon: "p-ma2",
          erfasst: "2026-12-10T08:35:00Z",
        },
      },
      nachrichten: [
        { id: "n1", personId: "p-ma1", titel: "Eigene Info", text: "Hallo Mira", zeit: "2026-12-10T09:00:00Z" },
        { id: "n2", personId: "p-ma2", titel: "Fremde Info", text: "GEHEIME-NACHRICHT-MA2", zeit: "2026-12-10T09:00:00Z" },
      ],
      notrufe: [],
      anfragen: [],
      protokoll: [],
      tarif: "pro",
      notiz: "BETREIBER-INTERN-GEHEIM",
    };

    const mB = {
      id: "m-b",
      name: "Fremdmandant Nord GmbH",
      pakete: ["sicherheit"],
      einheiten: [{ id: "e-b", name: "Station Nord" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
      objekte: [{ id: "obj-b", name: "Objekt Fremdmandant", posten: [{ id: "po-b", name: "Tor B", soll: { F: 2 }, qualifikationen: [] }] }],
      einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: BESTAETIGT } } },
      personen: [
        {
          id: "p-lb",
          vorname: "Lukas",
          nachname: "MandantBetaGeheim",
          rolle: "leitung",
          status: "aktiv",
          bereich: "ALLE",
          iban: "DE99-MANDANT-B-GEHEIM",
          zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e-b" }],
        },
      ],
      abweichungen: {},
      erfassung: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      protokoll: [],
    };

    const e = await Z.B.bestandSchreiben(Z.laden(), RAUM, { version: 9, mandanten: [mA, mB] }, { durch: "PROD-21" });
    expect(e.ok, JSON.stringify(e)).toBe(true);
  }, LIMIT);

  afterAll(async () => {
    delete process.env.CENTRIC_BERICHTIGUNG_NACHTRAG;
    await Z.abbauen();
  });

  it("DSGVO Art. 15 Selbstauskunft (71): null Durchsickern Dritter + eigene Art.-16-Berichtigung als Nachtrag ohne Überschreiben des Originals", async () => {
    const tMa1 = await zugang("mitarbeiter", "m-a", "p-ma1");
    const res = await Z.bearer(Z.daten, "/api/auskunft", tMa1);
    expect(res.status).toBe(200);
    const roh = JSON.stringify(res.daten);

    /* Null Durchsickern anderer Mitarbeiter (Namen, IDs, Gesundheitsdaten, Notizen, fremde Art.-16-Nachträge, Mandant B, Geheimnisse) */
    for (const verboten of [
      "p-ma2",
      "FremdKollegeGeheim",
      "GEHEIME-PLANUNGSNOTIZ-MA2",
      "DIAGNOSE-GEHEIM-MA2",
      "ARZTBERICHT-GEHEIM-MA2",
      "GEHEIME-NACHRICHT-MA2",
      "FREMD-BEREICH",
      "FREMD-ART16-GEHEIM",
      "WACHBUCH-FREITEXT-PII-BERND-GEHEIM",
      "SECRET-KAL-MA1",
      "SECRET-KAL-MA2",
      "MandantBetaGeheim",
      "DE99-MANDANT-B-GEHEIM",
      "BETREIBER-INTERN-GEHEIM",
    ]) {
      expect(roh, `Leck: ${verboten}`).not.toContain(verboten);
    }

    /* Eigene Art.-16-Berichtigung wirkt in bereichszuordnungen UND steht als Nachtrag mit Original + Berichtigung */
    expect(res.daten.bereichszuordnungen).toEqual([{ datum: TAG, bereich: "NEU-BEREICH-ART16" }]);
    expect(res.daten.modulberichtigungen).toHaveLength(1);
    expect(res.daten.modulberichtigungen[0]).toMatchObject({
      modul: "bereichsplan",
      feld: "bereichsPlan",
      datum: TAG,
      original: "ALT-BEREICH",
      berichtigt: "NEU-BEREICH-ART16",
      grund: "Art. 16 DSGVO",
    });

    /* Das Original im gespeicherten Bestand bleibt unverändert */
    const stand = await Z.B.bestandLesenStreng(Z.laden(), RAUM);
    const mAStored = stand.bestand.mandanten.find((m) => m.id === "m-a");
    expect(mAStored.bereichsPlan[`p-ma1|${TAG}`]).toBe("ALT-BEREICH");
  }, LIMIT);

  it("DSGVO Art. 15 Selbstauskunft (71): fail-closed 503 BESTAND_UNLESBAR bei unlesbarer Nebenscherbe (Einsatznachweise, Planhistorie, Rückmeldungen) — null Teilausgabe", async () => {
    const tMa1 = await zugang("mitarbeiter", "m-a", "p-ma1");
    const scherben = [
      ["Einsatznachweise", nachweisSchluessel(RAUM, "m-a")],
      ["Planhistorie", planhistorieSchluessel(RAUM, "m-a")],
      ["Rückmeldungen", rueckmeldungSchluessel(RAUM, "m-a")],
    ];
    for (const [name, schluessel] of scherben) {
      await Z.laden().setJSON(schluessel, { v: 1, mandantId: "m-a", eintraege: "kaputt-nicht-liste" });
      try {
        const res = await Z.bearer(Z.daten, "/api/auskunft", tMa1);
        expect([res.status, res.daten.code], name).toEqual([503, "BESTAND_UNLESBAR"]);
        const roh = JSON.stringify(res.daten);
        expect(roh, name).not.toContain("MitarbeiterEins");
        expect(roh, name).not.toContain("EIGENE-NOTIZ-MA1");
        expect(res.daten.person, name).toBeUndefined();
      } finally {
        await Z.laden().delete(schluessel);
      }
    }
    /* Nach Bereinigung wieder 200 */
    expect((await Z.bearer(Z.daten, "/api/auskunft", tMa1)).status).toBe(200);
  }, LIMIT);

  it("Vollausgabe & Data-Act Export: strikte Mandantentrennung (m-a vs. m-b), Schema-Integrität und null NaN/Infinity/undefined-Lecks", async () => {
    const tLa = await zugang("leitung", "m-a", "p-la");
    const { qs: vaQs } = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: RAUM, mandantId: "m-a" });
    const res = await Z.bearer(Z.daten, `/api/vollausgabe?${vaQs}`, tLa);
    expect(res.status).toBe(200);
    expect(res.daten).toMatchObject({
      centric: "vollausgabe",
      fassung: 2,
      umfang: "betrieb",
      inhalt: "leitung",
      personaldaten: false,
      mandantId: "m-a",
    });
    expect(res.daten.bestand.mandanten).toHaveLength(1);
    expect(res.daten.bestand.mandanten[0].id).toBe("m-a");

    const roh = JSON.stringify(res.daten);
    expect(roh).not.toContain("m-b"); // kollision-ok: deterministische Mandanten-ID ohne Zufalls-Token
    expect(roh).not.toContain("MandantBetaGeheim");
    expect(roh).not.toContain("DE99-MANDANT-B-GEHEIM");
    expect(roh).not.toContain("BETREIBER-INTERN-GEHEIM");
    expect(roh).not.toContain("SECRET-KAL-");
    expect(roh).not.toMatch(/\bNaN\b|\bInfinity\b|\bundefined\b/);
    for (const p of res.daten.bestand.mandanten[0].personen) {
      for (const g of EXPORT_GEHEIMNISSE) expect(p[g]).toBeUndefined();
    }

    /* Data-Act Tabellen-Export (vollExport + tabelleCSV): kein NaN/Infinity/undefined selbst bei fehlenden Datums-/Zahlenfeldern */
    const tabellen = vollExport({
      id: "m-a",
      name: "Klinik Süd",
      personen: [{ id: "p1", nachname: "Müller", vorname: "Anna", wochenstunden: NaN, urlaubsanspruch: Infinity }],
      einheiten: [],
      dienstarten: [],
      qualifikationen: [],
      abwesenheiten: [{ id: "a1", personId: "p1", art: "urlaub", von: "2026-12-01", bis: "2026-12-02" }],
      anfragen: [],
      erfassung: { "p1|2026-12-01": { start: "06:00", ende: "14:00", stunden: NaN } },
    });
    for (const [k, zeilen] of Object.entries(tabellen)) {
      if (!zeilen.length) continue;
      const csv = tabelleCSV(zeilen);
      expect(csv.startsWith("\uFEFF"), k).toBe(true);
      expect(csv, k).not.toMatch(/\bNaN\b|\bInfinity\b|\bundefined\b/);
    }

    /* Sicherungsschlüssel-Isolation auf Ebene vollausgabeBetrieb */
    const stand = await Z.B.bestandLesenStreng(Z.laden(), RAUM);
    const vaB = vollausgabeBetrieb(stand.bestand, { nurSicherung: true, mandantId: "m-b" }, { freigabePflicht: false });
    expect(vaB.betrieb.id).toBe("m-b");
    expect(JSON.stringify(vaB.betrieb)).not.toContain("MitarbeiterEins");
  }, LIMIT);

  it("Objektbericht CSV & JSON (GET /api/objektbericht): null PII an unberechtigte Rollen/Kunden und null Mitarbeiter-PII im Bericht", async () => {
    const q = `objekt=obj-a&von=${TAG}&bis=${TAG}`;

    /* Unberechtigte Rollen (mitarbeiter, subplaner, betriebsrat, kunde, betreiber) → 403 ohne Daten */
    const unberechtigt = [
      ["mitarbeiter", await zugang("mitarbeiter", "m-a", "p-ma1")],
      ["subplaner", await zugang("subplaner", "m-a", "p-sub")],
      ["betriebsrat", await zugang("betriebsrat", "m-a", "p-br")],
      ["kunde", await zugang("kunde", "m-a", "p-kd")],
      ["betreiber", await zugang("betreiber", "m-a", null)],
    ];
    for (const [rolle, tok] of unberechtigt) {
      for (const fmt of ["json", "csv"]) {
        const res = await Z.bearer(Z.daten, `/api/objektbericht?${q}&format=${fmt}`, tok);
        expect([res.status, res.daten.code], `${rolle}/${fmt}`).toEqual([403, "OBJEKTBERICHT_ROLLE"]);
        const roh = JSON.stringify(res.daten);
        expect(roh, `${rolle}/${fmt}`).not.toContain("Objekt Süd");
        expect(roh, `${rolle}/${fmt}`).not.toContain("Pforte");
        expect(roh, `${rolle}/${fmt}`).not.toContain("MitarbeiterEins");
      }
    }

    /* Fremdmandant m-b fragt obj-a ab → 404 ohne Daten */
    const tLb = await zugang("leitung", "m-b", "p-lb");
    const fremd = await Z.bearer(Z.daten, `/api/objektbericht?${q}&format=csv`, tLb);
    expect([fremd.status, fremd.daten.code]).toEqual([404, "OBJEKTBERICHT_OBJEKT_UNBEKANNT"]);
    expect(JSON.stringify(fremd.daten)).not.toContain("Objekt Süd");

    /* Berechtigte Rollen (leitung, planer): 200, UTF-8 BOM + Umlaute, aber null Mitarbeiter-PII und null Wachbuch-Freitext */
    for (const [rolle, pid] of [["leitung", "p-la"], ["planer", "p-plan"]]) {
      const tok = await zugang(rolle, "m-a", pid);
      const rJson = await Z.bearer(Z.daten, `/api/objektbericht?${q}&format=json`, tok);
      expect(rJson.status, `${rolle}/json`).toBe(200);
      const rCsv = await Z.bearer(Z.daten, `/api/objektbericht?${q}&format=csv`, tok);
      expect(rCsv.status, `${rolle}/csv`).toBe(200);
      expect(rCsv.daten.csv.inhalt.startsWith("\uFEFF"), `${rolle}/bom`).toBe(true);
      expect(rCsv.daten.csv.inhalt, `${rolle}/umlaute`).toContain("Pforte äöüß");
      expect(rCsv.daten.csv.inhalt, `${rolle}/euro`).toContain("Objekt Süd €");
      expect(rCsv.daten.csv.inhalt, `${rolle}/crlf`).toContain("\r\n");

      for (const blob of [JSON.stringify(rJson.daten), rCsv.daten.csv.inhalt]) {
        for (const pii of [
          "p-ma1",
          "p-ma2",
          "MitarbeiterEins",
          "FremdKollegeGeheim",
          "WACHBUCH-FREITEXT-PII-BERND-GEHEIM",
        ]) {
          expect(blob, `${rolle} PII ${pii}`).not.toContain(pii);
        }
      }
    }
  }, LIMIT);
});
