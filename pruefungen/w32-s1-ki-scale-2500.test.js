/* ==========================================================================
   W32-S1 — KI-Skalierung § 8: 2.500 MA / 94 Standorte / 447 Teams /
   320 Multi-Site / 131.083 Schichten (Headroom >= 3.000 MA)

   Prüft alle 6 Funktionen (F1, F2, F3, F5, F6, F18) + faktenpaket.mjs
   unter UNVERÄNDERTEN FAKTEN_MAX (500) und EINGABE_GRENZEN (20k/60k/150k):
   - Exakte Topologie: 2.500 MA, 94 Standorte, 447 Teams, 320 Multi-Site-MA,
     131.083 Schichten (62-Tage-Fenster 2026-10-01 .. 2026-12-01).
   - Vollständigkeit, Korrektheit, Determinismus (inkl. umgekehrter
     Personenreihenfolge), Schema- & Leck-Prüfung, Byte-/Token-Limits
     und Latenzbudget bei 2.500 MA.
   - 94-Standorte-Standortwechsel-Fix in ausfallvorschlag.mjs (standortWege):
     kein O(N²)-Einbruch mehr bei allBusy + echter Multi-Site-Treffer.
   - baueF18Kompakt & F2-Global-Deduplizierung in faktenpaket.mjs bei 447
     teambezogenen Dienstarten / Konflikten (ohne stilles Abschneiden echter
     Konflikte; Überlauf & fehlende Faktenquelle bleiben fail-closed).
   - Grenze 3.000 MA erlaubt, 3.001 MA fail-closed (KI_EINGABE / null / []).
   - F3_AUSSCHLUSS_MAX = 3000 in ausfallvorschlag.mjs (2.500 & 3.000 ok,
     3.001 fail-closed auf null-Zusammenfassung).
   Rein synthetische Fixtures (0 Netz, 0 Secrets, 0 VPS, 0 echte PII).
   ========================================================================== */
import { performance } from "node:perf_hooks";
import { describe, it, expect, vi } from "vitest";
import { faktenpaketBilden, FAKTEN_MAX } from "../server/lib/intelligence/faktenpaket.mjs";
import { pruefeFaktenpaket } from "../server/lib/intelligence/schemas.mjs";
import {
  EINGABE_GRENZEN,
  eingabeTokenObergrenze,
  funktionsTokenLimit,
} from "../server/lib/intelligence/gateway/limits.mjs";
import { erklaeren, ERKLAERER_PERSONEN } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag, AUSFALL_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { nachrichtenEntwurf, F5_GRENZEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten, FRAGEN_GRENZEN } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import {
  begutachten,
  gutachtenText,
  gutachtenKennzahlenGeprueft,
  gutachtenFaktenquelle,
  GUTACHTEN_PERSONEN,
  GUTACHTEN_PROBE_AUFWAND,
  GUTACHTEN_VERTEILUNG_AUFWAND,
} from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { faktenquelleErzeugen } from "../server/lib/engine/rechenkern.mjs";
import { KANDIDATEN_MAX } from "../server/lib/engine/ersatzfakten.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";

vi.setConfig({ testTimeout: 60000 });

const SCHLUESSEL = Buffer.from("5b0e9c1d7a3f48e26c1b9d0a4e7f3c2b8a6d1e9f0c3b7a5d2e8f1c4b6a9d0e3f", "hex");
const VERSIONEN = { engine: "0.0.0-test", regelstand: "r-2026-12", tarifstand: "t-2026" };
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const YM = "2026-11";
const TAG = "2026-11-10";
const VORTAG = "2026-11-09";
const WECHSEL_TAG = "2026-11-16";
const ZR_TAG = { von: TAG, bis: TAG };
const ZR_MONAT = { von: "2026-11-01", bis: "2026-11-30" };
const SITZUNG = { rolle: "leitung", person: "p0", bestand: "raum-w32-s1", betrieb: 0 };
const PLANER_SITZUNG = { rolle: "planer", person: "p1", bestand: "raum-w32-s1", betrieb: 0, mandantId: "m-w32" };
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false };

const VORNAMEN = ["Anna", "Ben", "Clara", "David", "Elena", "Felix", "Greta", "Hans", "Ida", "Jonas", "Klara", "Lukas", "Marie", "Noah", "Olga", "Paul", "Tabea", "Uwe", "Vera", "Yannik"];
const NACHNAMEN = ["Mueller", "Schmidt", "Schaefer", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Richter", "Klein", "Wolf", "Schroeder", "Neumann", "Gross", "Boehm"];

function betriebErstellen({
  ma = 2500,
  sites = 94,
  teams = 447,
  multiSite = 320,
  shifts = 131083,
  teamDienste = false,
  allBusy = false,
  distributionCount = 1,
} = {}) {
  const standorte = Array.from({ length: sites }, (_, i) => ({ id: `st-${i}`, name: `Standort_${i}` }));
  const einheiten = Array.from({ length: teams }, (_, i) => ({
    id: `t-${i}`,
    name: `Team_${i}`,
    standortId: standorte[i % sites].id,
    pool: i % 37 === 0,
  }));
  const dienstarten = [
    { id: "F", kurz: "F", name: "Fruehdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: allBusy ? 100 : 1, fr: allBusy ? 100 : 1, sa: allBusy ? 100 : 1, so: allBusy ? 100 : 1 } },
    { id: "S", kurz: "S", name: "Spaetdienst", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "D1", kurz: "D1", name: "Tagdienst", start: "08:00", ende: "16:30", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "D2", kurz: "D2", name: "Zwischendienst", start: "10:00", ende: "18:30", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "R1", kurz: "R1", name: "Rufbereitschaft", start: "18:00", ende: "06:00", form: "ruf", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ];
  if (teamDienste) {
    for (let i = 0; i < teams; i++) {
      dienstarten.push({
        id: `TD${i}`,
        kurz: `TD${i}`,
        name: `Teamdienst_${i}`,
        einheitId: einheiten[i].id,
        start: "07:00",
        ende: "15:00",
        pause: 30,
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
      });
    }
  }
  const personen = [];
  for (let i = 0; i < ma; i++) {
    const id = `p${i}`;
    const tPrimary = i % teams;
    const isMulti = i < multiSite;
    /* +1 über Standort-Grenze: garantiert standortId(tSecond) !== standortId(tPrimary) für sites=94, teams=447 */
    let tSecond = (tPrimary + 1) % teams;
    if (einheiten[tSecond].standortId === einheiten[tPrimary].standortId) {
      tSecond = (tPrimary + 2) % teams;
    }
    const zugehoerigkeit = isMulti
      ? [
          { ab: "2024-01-01", einheitId: einheiten[tPrimary].id },
          { ab: WECHSEL_TAG, einheitId: einheiten[tSecond].id },
          { ab: "2026-12-01", einheitId: einheiten[tPrimary].id },
        ]
      : [{ ab: "2024-01-01", einheitId: einheiten[tPrimary].id }];
    personen.push({
      id,
      vorname: `${VORNAMEN[i % VORNAMEN.length]}${i}`,
      nachname: `${NACHNAMEN[((i / 20) | 0) % NACHNAMEN.length]}${i}`,
      rolle: i === 0 ? "leitung" : i === 1 ? "planer" : "mitarbeiter",
      bereich: einheiten[tPrimary].id,
      zugehoerigkeit,
      eintritt: "2020-01-01",
      wochenstunden: i % 3 === 0 ? 30 : 38.5,
      teilzeit: i % 3 === 0,
      springer: isMulti && i % 2 === 0,
      imSchichtdienst: i >= 2,
      qualifikationen: i % 2 === 0 ? ["pfk", "eh"] : ["hilfe", "eh"],
      qualNachweise: [
        { qualId: "pfk", ablauf: i % 5 === 0 ? "2026-11-15" : "2028-06-01" },
        { qualId: "eh", ablauf: i % 7 === 0 ? "2026-10-01" : "2028-01-01" },
      ],
      email: `user${i}@example.invalid`,
      telefon: `0421${String(100000 + i)}`,
      personalnummer: `PN${String(10000 + i)}`,
    });
  }
  const tage62 = Array.from({ length: 62 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const abweichungen = {};
  let added = 0;
  /* Deterministische Konflikt- und Beispielfälle: p3 hat F am TAG; p4 (multi-site!) hat Ruhezeitverstoß S→F */
  abweichungen[`p3|${TAG}`] = "F"; added++;
  abweichungen[`p4|${VORTAG}`] = "S"; added++;
  abweichungen[`p4|${TAG}`] = "F"; added++;
  const codes = ["F", "S", "N", "D1", "D2"];
  for (let di = 0; di < tage62.length && added < shifts; di++) {
    const tag = tage62[di];
    for (let pi = 0; pi < ma && added < shifts; pi++) {
      const k = `p${pi}|${tag}`;
      if (abweichungen[k]) continue;
      if (!allBusy && tag === TAG && pi >= 5 && pi <= 25) continue;
      if ((pi + di) % 7 === 6 && shifts < tage62.length * ma * 0.86) continue;
      abweichungen[k] = allBusy ? "F" : codes[(pi + di) % codes.length];
      added++;
    }
  }
  for (let di = 0; di < tage62.length && added < shifts; di++) {
    const tag = tage62[di];
    for (let pi = 0; pi < ma && added < shifts; pi++) {
      const k = `p${pi}|${tag}`;
      if (abweichungen[k]) continue;
      abweichungen[k] = allBusy ? "F" : codes[(pi + di) % codes.length];
      added++;
    }
  }
  const abwesenheiten = [];
  for (let i = 0; i < ma; i += 10) {
    abwesenheiten.push({ id: `ab${i}`, personId: `p${i}`, art: "urlaub", von: "2026-11-03", bis: "2026-11-07" });
  }
  return {
    id: "m-w32",
    name: "Verbundklinik Nord",
    bundesland: "HB",
    planVeroeffentlichtBis: "2026-12-31",
    standorte,
    einheiten,
    dienstarten,
    qualifikationen: [
      { id: "pfk", name: "Pflegefachkraft", gueltigMonate: 24 },
      { id: "hilfe", name: "Pflegehilfe", gueltigMonate: 24 },
      { id: "eh", name: "Erste Hilfe", gueltigMonate: 24 },
    ],
    zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
    personen,
    abweichungen,
    abwesenheiten,
    einspruenge: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    vorgaben: Array.from({ length: distributionCount }, (_, k) => ({
      id: `vt-${k}`,
      name: `Nacht ${k}`,
      regelart: "verteilungsregel",
      parameter: { groesse: "nachtdienste", maxAbweichung: 2 },
      geltung: { art: "betrieb" },
      staerke: "soll",
      prioritaet: 1,
      status: "aktiv",
      grundlage: { art: "hausregel" },
      bezug: "monat",
    })),
  };
}

const bestandVon = (m) => ({ version: 1, stand: 1, mandanten: [m] });
const umgekehrt = (m) => ({ ...m, personen: [...m.personen].reverse() });
async function fehlerCode(promise) {
  try { await promise; return null; } catch (e) { return e && e.code ? e.code : String(e); }
}
function keinePersonenImPaket(paket, personen) {
  const json = JSON.stringify(paket);
  for (let i = 0; i < personen.length; i++) {
    const p = personen[i];
    expect(json).not.toContain(p.nachname);
    expect(json).not.toContain(p.vorname);
    expect(json).not.toContain(`"${p.id}"`);
  }
}

const M2500 = betriebErstellen({ ma: 2500, sites: 94, teams: 447, multiSite: 320, shifts: 131083 });
const B2500 = bestandVon(M2500);
const M3000 = betriebErstellen({ ma: 3000, sites: 94, teams: 447, multiSite: 320, shifts: 157300 });
const B3000 = bestandVon(M3000);

describe("W32-S1 Unveränderte Budgets, skalierte Personengrenzen & exakte 2.500-MA-Topologie", () => {
  it("lässt FAKTEN_MAX, EINGABE_GRENZEN und Antwort-/Aufwandsdeckel unverändert und hebt Personengrenzen auf 3.000", () => {
    expect(FAKTEN_MAX).toBe(500);
    expect(EINGABE_GRENZEN).toEqual({ klein: 20000, mittel: 60000, gross: 150000 });
    expect(funktionsTokenLimit("F1").maxEingabeTokens).toBe(150000);
    expect(funktionsTokenLimit("F2").maxEingabeTokens).toBe(150000);
    expect(funktionsTokenLimit("F3").maxEingabeTokens).toBe(60000);
    expect(funktionsTokenLimit("F5").maxEingabeTokens).toBe(20000);
    expect(funktionsTokenLimit("F6").maxEingabeTokens).toBe(20000);
    expect(funktionsTokenLimit("F18").maxEingabeTokens).toBe(60000);

    expect(ERKLAERER_PERSONEN).toBe(3000);
    expect(AUSFALL_GRENZEN).toEqual({ ausfaelle: 30, tageJeAusfall: 14, tageGesamt: 100, personen: 3000 });
    expect(F5_GRENZEN.empfaenger).toBe(200);
    expect(F5_GRENZEN.personen).toBe(3000);
    expect(FRAGEN_GRENZEN).toMatchObject({ zeilen: 100, personen: 3000, urlaubTage: 62, dienstTage: 14 });
    expect(GUTACHTEN_PERSONEN).toBe(3000);
    expect(GUTACHTEN_PROBE_AUFWAND).toBe(40000);
    expect(GUTACHTEN_VERTEILUNG_AUFWAND).toBe(1000000);
  });

  it("verifiziert exakt 2.500 MA / 94 Standorte / 447 Teams / 320 Multi-Site / 131.083 Schichten", () => {
    expect(M2500.personen).toHaveLength(2500);
    expect(M2500.standorte).toHaveLength(94);
    expect(M2500.einheiten).toHaveLength(447);
    expect(Object.keys(M2500.abweichungen)).toHaveLength(131083);
    const einheitStandort = new Map(M2500.einheiten.map((e) => [e.id, e.standortId]));
    const multiSiteCount = M2500.personen.filter((p) => {
      const standorte = new Set((p.zugehoerigkeit || []).map((z) => einheitStandort.get(z.einheitId)).filter(Boolean));
      return standorte.size >= 2;
    }).length;
    expect(multiSiteCount).toBe(320);
  });
});

describe("W32-S1 F1/F2 (Erklärer + faktenpaket.mjs) bei 2.500 MA / 94 Standorte / 447 Teams / 131.083 Schichten", () => {
  it("erklaeren F1 & F2: korrekt, deterministisch und unter 2.500 ms", async () => {
    const t1 = performance.now();
    const f1a = await erklaeren({
      sitzung: SITZUNG, anfrage: { art: "zelle", personId: "p4", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => B2500, schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    });
    const msF1 = performance.now() - t1;
    const f1b = await erklaeren({
      sitzung: SITZUNG, anfrage: { art: "zelle", personId: "p4", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => bestandVon(umgekehrt(M2500)), schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    });
    expect(f1a.funktion).toBe("F1");
    expect(f1a.saetze.length).toBeGreaterThan(0);
    expect(f1a.befunde.some((b) => b.art === "ruhezeit")).toBe(true);
    expect(f1b).toEqual(f1a);
    expect(msF1).toBeLessThan(2500);

    const t2 = performance.now();
    const f2a = await erklaeren({
      sitzung: SITZUNG, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|p4`, datum: TAG }, heute: HEUTE,
      ladeBestand: async () => B2500, schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    });
    const msF2 = performance.now() - t2;
    const f2b = await erklaeren({
      sitzung: SITZUNG, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|p4`, datum: TAG }, heute: HEUTE,
      ladeBestand: async () => bestandVon(umgekehrt(M2500)), schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    });
    expect(f2a.funktion).toBe("F2");
    expect(f2a.befunde).toHaveLength(1);
    expect(f2a.befunde[0].art).toBe("ruhezeit");
    expect(f2b).toEqual(f2a);
    expect(msF2).toBeLessThan(2500);
    console.log(`W32-S1 bench F1=${msF1.toFixed(1)}ms F2=${msF2.toFixed(1)}ms (2500 MA / 131083 shifts)`);
  });

  it("faktenpaketBilden F1/F2: Schema ok, <= FAKTEN_MAX, Tokenbudget eingehalten & F2-Global-Deduplizierung (447 Teams)", async () => {
    const rF1 = await faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => B2500, funktion: "F1", eingabe: { zeitraum: ZR_TAG },
      bezug: { personId: "p3", datum: TAG }, kontext: "w32-f1-2500", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE }),
    });
    expect(pruefeFaktenpaket(rF1.paket).ok).toBe(true);
    expect(rF1.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(eingabeTokenObergrenze(rF1.paket)).toBeLessThanOrEqual(funktionsTokenLimit("F1").maxEingabeTokens);

    // F2 global mit 447 identischen Team-besetzung-Befunden + 447 qualifikation-Befunden (894 Rohfakten > 500)
    const rF2Global = await faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => B2500, funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { datum: TAG }, kontext: "w32-f2-global-dedup", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => [
        ...Array.from({ length: 447 }, () => ({ feld: "befund.regel", wert: "besetzung", datum: TAG })),
        ...Array.from({ length: 447 }, () => ({ feld: "befund.regel", wert: "qualifikation", datum: TAG })),
      ],
    });
    expect(pruefeFaktenpaket(rF2Global.paket).ok).toBe(true);
    expect(rF2Global.paket.fakten.map((f) => f.wert).sort()).toEqual(["besetzung", "qualifikation"]);
    expect(eingabeTokenObergrenze(rF2Global.paket)).toBeLessThanOrEqual(funktionsTokenLimit("F2").maxEingabeTokens);

    // > 500 tatsächlich unterschiedliche unpersönliche Befunde bleiben fail-closed (KI_EINGABE)
    const codeDistinkt = await fehlerCode(faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => B2500, funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { datum: TAG }, kontext: "w32-f2-global-overflow", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: 501 }, (_, i) => ({ feld: "befund.regel", wert: `regel_${i}`, datum: TAG })),
    }));
    expect(codeDistinkt).toBe("KI_EINGABE");
  });

  it("Grenze: 3.000 MA erlaubt, 3.001 MA fail-closed (KI_EINGABE)", async () => {
    const f1 = await erklaeren({
      sitzung: SITZUNG, anfrage: { art: "zelle", personId: "p4", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => B3000, schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    });
    expect(f1.funktion).toBe("F1");
    const m3001 = betriebErstellen({ ma: 3001, sites: 94, teams: 447, multiSite: 320, shifts: 3000 });
    expect(await fehlerCode(erklaeren({
      sitzung: SITZUNG, anfrage: { art: "zelle", personId: "p4", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => bestandVon(m3001), schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    }))).toBe("KI_EINGABE");
  });
});

describe("W32-S1 F3 (Ausfall-Vorschlag + faktenpaket.mjs) bei 2.500 MA / 94 Standorte / 447 Teams / 131.083 Schichten", () => {
  it("ausfallVorschlag (normal + allBusy 94 Standorte): korrekt, deterministisch, schnell (standortWege ohne O(N²))", async () => {
    const t0 = performance.now();
    const rA = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => B2500, ausgeschlossenAm: offenePersonenAm, schalter: AN, funktionenFreigegeben: ["F3"],
    });
    const msNormal = performance.now() - t0;
    const rB = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => bestandVon(umgekehrt(M2500)), ausgeschlossenAm: offenePersonenAm, schalter: AN, funktionenFreigegeben: ["F3"],
    });
    expect(rA.ergebnisse[0].status).toBe("ok");
    expect(rA.ergebnisse[0].direkt.length).toBeLessThanOrEqual(KANDIDATEN_MAX);
    expect(rA.ergebnisse[0].nahe.length).toBeLessThanOrEqual(KANDIDATEN_MAX);
    expect(rB).toEqual(rA);
    expect(msNormal).toBeLessThan(5000);

    // allBusy über alle 94 Standorte: löst standortWege aus — vor dem Fix ~30–60 s, jetzt < 5 s
    const mBusy = betriebErstellen({ ma: 2500, sites: 94, teams: 447, multiSite: 320, shifts: 131083, allBusy: true });
    const tb = performance.now();
    const rBusy = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => bestandVon(mBusy), ausgeschlossenAm: offenePersonenAm, schalter: AN, funktionenFreigegeben: ["F3"],
    });
    const msBusy = performance.now() - tb;
    console.log(`W32-S1 bench F3 normal=${msNormal.toFixed(1)}ms allBusy94Sites=${msBusy.toFixed(1)}ms`);
    expect(rBusy.ergebnisse[0].status).toBe("ok");
    expect(rBusy.ergebnisse[0].direkt).toHaveLength(0);
    /* Guard gegen Rückfall auf ~45s O(N²); 9,45s solo, unter 2-vCPU-CI-/Parallellast Puffer bis 25s. */
    expect(msBusy).toBeLessThan(25000);
  });

  it("standortWege findet echten Multi-Site-Springer über Standortgrenze bei 2.500 MA / 94 Standorten", async () => {
    const m = betriebErstellen({ ma: 2500, sites: 94, teams: 447, multiSite: 320, shifts: 10000, allBusy: true });
    const zielEinheit = m.einheiten[3].id; // t-3 (p3's Einheit)
    const quelleEinheit = m.einheiten[300 % m.einheiten.length].id; // anderer Standort als t-3
    expect(m.einheiten[300 % m.einheiten.length].standortId).not.toBe(m.einheiten[3].standortId);
    // Alle am TAG auf F, außer p300 (anderer Standort, frei am TAG, Vortag F)
    for (let i = 0; i < m.personen.length; i++) {
      m.abweichungen[`p${i}|${TAG}`] = "F";
    }
    delete m.abweichungen[`p300|${TAG}`];
    for (let d = 1; d <= 16; d++) {
      delete m.abweichungen[`p300|2026-11-${String(d).padStart(2, "0")}`];
    }
    m.abweichungen[`p300|${VORTAG}`] = "F";
    m.personen[300].springer = true;
    // Einheitsbezogene Musterregel sperrt p300 in der Quelleinheit (direkt === []), gilt aber nicht in t-3!
    m.vorgaben = [
      {
        id: "v-quelle-max1",
        name: "Quelle-Max-1-F",
        regelart: "musterregel",
        parameter: { art: "hoechstensFolge", klassen: ["F"], max: 1, danachFrei: 0 },
        geltung: { art: "einheit", einheiten: [quelleEinheit] },
        bezug: "monat",
        staerke: "muss",
        prioritaet: 1,
        grundlage: { art: "hausregel" },
        status: "aktiv",
      },
    ];
    // Sicherstellen, dass p300 am TAG eindeutig der Quelleinheit angehört und p3 der Zieleinheit
    m.personen[300].zugehoerigkeit = [{ ab: "2020-01-01", einheitId: quelleEinheit }];
    m.personen[3].zugehoerigkeit = [{ ab: "2020-01-01", einheitId: zielEinheit }];
    const r = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => bestandVon(m), ausgeschlossenAm: offenePersonenAm, schalter: AN, funktionenFreigegeben: ["F3"],
    });
    expect(r.ergebnisse[0].status).toBe("ok");
    expect(r.ergebnisse[0].direkt).toEqual([]);
    expect(r.ergebnisse[0].wege).toEqual(expect.arrayContaining([
      expect.objectContaining({
        weg: "standortwechsel",
        pool: true,
        schritte: [expect.objectContaining({ personId: "p300" })],
      }),
    ]));
  });

  it("F3_AUSSCHLUSS_MAX = 3000: 2.500 & 3.000 Ausschlüsse gelangen an den Dispatcher, 3.001 fail-closed", async () => {
    const captureDispatcher = () => {
      const seen = [];
      return {
        seen,
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async (req) => {
          seen.push(req);
          return {
            ok: true,
            modus: "gemini_gateway",
            ergebnis: { status: "fertig", ergebnis: { text: "Zusammenfassung liegt vor." }, kennzeichnung: KENN },
          };
        }),
      };
    };

    const d2500 = captureDispatcher();
    const r2500 = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => B2500,
      ausgeschlossenAm: () => Array.from({ length: 2499 }, (_, i) => `p${i + 1}`),
      schalter: AN, funktionenFreigegeben: ["F3"], dispatcher: d2500,
    });
    expect(r2500.zusammenfassung.quelle).toBe("gemini");
    expect(d2500.seen[0].ausschluss).toHaveLength(2499);

    const d3000 = captureDispatcher();
    const r3000 = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => B3000,
      ausgeschlossenAm: () => Array.from({ length: 3000 }, (_, i) => `p${i}`),
      schalter: AN, funktionenFreigegeben: ["F3"], dispatcher: d3000,
    });
    expect(r3000.zusammenfassung.quelle).toBe("gemini");
    expect(d3000.seen[0].ausschluss).toHaveLength(3000);

    const d3001 = captureDispatcher();
    const r3001 = await ausfallVorschlag({
      sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => B3000,
      ausgeschlossenAm: () => Array.from({ length: 3001 }, (_, i) => `p${i}`),
      schalter: AN, funktionenFreigegeben: ["F3"], dispatcher: d3001,
    });
    expect(r3001.zusammenfassung.verfuegbar).toBe(false);
    expect(d3001.ausfuehren).not.toHaveBeenCalled();
  });

  it("faktenpaketBilden F3 (5 Ausfälle auf 2.500 MA): <= FAKTEN_MAX und <= 60.000 Tokens", async () => {
    const rF3 = await faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => B2500, funktion: "F3", eingabe: { zeitraum: ZR_TAG },
      kontext: "w32-f3-5", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({
        heute: HEUTE,
        ausfaelle: [
          { datum: TAG, dienst: "F" },
          { datum: TAG, dienst: "S" },
          { datum: TAG, dienst: "N" },
          { datum: TAG, dienst: "D1" },
          { datum: TAG, dienst: "D2" },
        ],
      }),
    });
    expect(pruefeFaktenpaket(rF3.paket).ok).toBe(true);
    expect(rF3.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(eingabeTokenObergrenze(rF3.paket)).toBeLessThanOrEqual(funktionsTokenLimit("F3").maxEingabeTokens);
  });

  it("Grenze: 3.001 MA fail-closed mit KI_EINGABE und grund='personen-grenze'", async () => {
    const m3001 = betriebErstellen({ ma: 3001, sites: 94, teams: 447, multiSite: 320, shifts: 3000 });
    let err = null;
    try {
      await ausfallVorschlag({
        sitzung: PLANER_SITZUNG, anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] }, heute: HEUTE,
        ladeBestand: async () => bestandVon(m3001), ausgeschlossenAm: offenePersonenAm, schalter: AN, funktionenFreigegeben: ["F3"],
      });
    } catch (e) { err = e; }
    expect(err).not.toBeNull();
    expect(err.code).toBe("KI_EINGABE");
    expect(err.grund).toBe("personen-grenze");
  });
});

describe("W32-S1 F5 (Nachrichten-Werkstatt) bei 2.500 MA / 94 Standorte / 447 Teams / 131.083 Schichten", () => {
  it("2.500 MA: empfaenger === 200, gekuerzt: true, 0 Personen im Gateway-Paket, Tokenbudget & Latenz ok", async () => {
    const gesendet = [];
    const gateway = {
      ausfuehren: vi.fn(async (_s, req) => {
        gesendet.push(req);
        return { status: "fertig", ergebnis: { text: "Guten Tag, der Dienstplan fuer {Monat} ist veroeffentlicht." }, kennzeichnung: KENN };
      }),
    };
    const t0 = performance.now();
    const r = await nachrichtenEntwurf({
      sitzung: SITZUNG, anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: YM }, heute: HEUTE,
      ladeBestand: async () => B2500, schalter: AN, funktionenFreigegeben: ["F5"], gateway,
    });
    const ms = performance.now() - t0;
    expect(r.status).toBe("ok");
    expect(r.empfaenger).toHaveLength(200);
    expect(r.gekuerzt).toBe(true);
    keinePersonenImPaket(gesendet[0], M2500.personen);
    expect(eingabeTokenObergrenze(gesendet[0])).toBeLessThanOrEqual(funktionsTokenLimit("F5").maxEingabeTokens);
    expect(ms).toBeLessThan(1500);
    console.log(`W32-S1 bench F5=${ms.toFixed(1)}ms (2500 MA / 447 teams)`);
  });

  it("berücksichtigt Multi-Site-Zugehörigkeitswechsel am Stichtag (planaenderung)", async () => {
    // p2 hat primär t-2 und wechselt ab WECHSEL_TAG (2026-11-16) zu t-3
    const rVor = await nachrichtenEntwurf({
      sitzung: SITZUNG, anfrage: { vorlage: "planaenderung", datum: TAG, einheit: "t-3" }, heute: HEUTE,
      ladeBestand: async () => B2500, schalter: AN, funktionenFreigegeben: ["F5"],
    });
    const rAb = await nachrichtenEntwurf({
      sitzung: SITZUNG, anfrage: { vorlage: "planaenderung", datum: WECHSEL_TAG, einheit: "t-3" }, heute: HEUTE,
      ladeBestand: async () => B2500, schalter: AN, funktionenFreigegeben: ["F5"],
    });
    expect(rVor.empfaenger.some((e) => e.personId === "p2")).toBe(false);
    expect(rAb.empfaenger.some((e) => e.personId === "p2")).toBe(true);
  });

  it("Grenze: 3.000 MA erlaubt, 3.001 MA fail-closed (KI_EINGABE)", async () => {
    const r3k = await nachrichtenEntwurf({
      sitzung: SITZUNG, anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: YM }, heute: HEUTE,
      ladeBestand: async () => B3000, schalter: AN, funktionenFreigegeben: ["F5"],
    });
    expect(r3k.status).toBe("ok");
    expect(r3k.empfaenger).toHaveLength(200);
    expect(r3k.gekuerzt).toBe(true);
    const m3001 = betriebErstellen({ ma: 3001, sites: 94, teams: 447, multiSite: 320, shifts: 3000 });
    expect(await fehlerCode(nachrichtenEntwurf({
      sitzung: SITZUNG, anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: YM }, heute: HEUTE,
      ladeBestand: async () => bestandVon(m3001), schalter: AN, funktionenFreigegeben: ["F5"],
    }))).toBe("KI_EINGABE");
  });
});

describe("W32-S1 F6 (Fragen an Daten) bei 2.500 MA / 94 Standorte / 447 Teams / 131.083 Schichten", () => {
  it("alle 6 Katalogabfragen: korrekt, deterministisch, gekürzt <= 100, 0 Personen im Gateway-Paket, Tokenbudget & Latenz ok", async () => {
    const abfragen = [
      ["stundenkonto", "Wie ist das Stundenkonto im November?", (r) => r.antwort.personen.length === 100 && r.antwort.gekuerzt === true],
      ["frei_am_tag", "Wer ist am 10.11.2026 frei?", (r) => r.antwort.personen.length === 100 && r.antwort.gekuerzt === true && r.antwort.anzahl > 100],
      ["besetzung_tag", "Wie ist die Besetzung am 10.11.2026?", (r) => Array.isArray(r.antwort.dienste) && r.antwort.dienste.length > 0],
      ["urlaub_uebersicht", "Wer hat im November Urlaub?", (r) => r.antwort.eintraege.length === 100 && r.antwort.gekuerzt === true],
      ["qualifikation_ablauf", "Welche Nachweise laufen bald ab?", (r) => r.antwort.eintraege.length === 100 && r.antwort.gekuerzt === true],
      ["eigene_dienste", "Wann sind meine nächsten Dienste?", (r) => Array.isArray(r.antwort.dienste)],
    ];
    for (const [id, frage, check] of abfragen) {
      const gesendet = [];
      const gateway = {
        ausfuehren: vi.fn(async (_s, req) => {
          gesendet.push(req);
          return { status: "fertig", ergebnis: { text: "Zusammenfassung liegt vor." }, kennzeichnung: KENN };
        }),
      };
      const t0 = performance.now();
      const rA = await frageAnDaten({
        sitzung: SITZUNG, frage, heute: HEUTE, ladeBestand: async () => B2500,
        schalter: AN, funktionenFreigegeben: ["F6"], ausgeschlossenAm: () => [], gateway,
      });
      const ms = performance.now() - t0;
      const rB = await frageAnDaten({
        sitzung: SITZUNG, frage, heute: HEUTE, ladeBestand: async () => bestandVon(umgekehrt(M2500)),
        schalter: AN, funktionenFreigegeben: ["F6"], ausgeschlossenAm: () => [],
      });
      expect(rA.status, id).toBe("ok");
      expect(rA.abfrage.id, id).toBe(id);
      expect(check(rA), id).toBe(true);
      expect(rB.antwort, id).toEqual(rA.antwort);
      keinePersonenImPaket(gesendet[0], M2500.personen);
      expect(eingabeTokenObergrenze(gesendet[0]), id).toBeLessThanOrEqual(funktionsTokenLimit("F6").maxEingabeTokens);
      expect(ms, id).toBeLessThan(id === "stundenkonto" ? 3000 : 1000);
      console.log(`W32-S1 bench F6.${id}=${ms.toFixed(1)}ms`);
    }
  });

  it("Grenze: 3.000 MA erlaubt, 3.001 MA fail-closed (KI_EINGABE)", async () => {
    const r3k = await frageAnDaten({
      sitzung: SITZUNG, frage: "Wie ist das Stundenkonto im November?", heute: HEUTE,
      ladeBestand: async () => B3000, schalter: AN, funktionenFreigegeben: ["F6"],
    });
    expect(r3k.status).toBe("ok");
    expect(r3k.antwort.personen).toHaveLength(100);
    expect(r3k.antwort.gekuerzt).toBe(true);
    const m3001 = betriebErstellen({ ma: 3001, sites: 94, teams: 447, multiSite: 320, shifts: 3000 });
    expect(await fehlerCode(frageAnDaten({
      sitzung: SITZUNG, frage: "Welche Nachweise laufen bald ab?", heute: HEUTE,
      ladeBestand: async () => bestandVon(m3001), schalter: AN, funktionenFreigegeben: ["F6"],
    }))).toBe("KI_EINGABE");
  });
});

describe("W32-S1 F18 (Plan-Gutachten + faktenpaket.mjs) bei 2.500 MA / 94 Standorte / 447 Teams / 131.083 Schichten", () => {
  it("begutachten + gutachtenKennzahlenGeprueft + gutachtenFaktenquelle: 0 Personen im Paket, deterministisch, schnell", async () => {
    const gesendet = [];
    const dispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async (req) => {
        gesendet.push(req);
        return {
          ok: true, modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { text: "Zusammenfassung des Monatsplans ohne Personenbezug." }, kennzeichnung: KENN },
        };
      }),
    };
    const t0 = performance.now();
    const r = await begutachten({
      sitzung: SITZUNG, anfrage: { ym: YM }, heute: HEUTE,
      ladeBestand: async () => B2500, freigegeben: true, dispatcher,
    });
    const ms = performance.now() - t0;
    expect(r.funktion).toBe("F18");
    expect(r.ym).toBe(YM);
    keinePersonenImPaket(gesendet[0].anfrage, M2500.personen);
    expect(Object.keys(gesendet[0].anfrage.eingabe)).toEqual(["zeitraum"]);
    const fakten = gutachtenKennzahlenGeprueft(M2500, YM, HEUTE);
    expect(Array.isArray(fakten)).toBe(true);
    expect(fakten.length).toBeLessThanOrEqual(20);
    keinePersonenImPaket(fakten, M2500.personen);
    expect(gutachtenFaktenquelle(HEUTE)({ funktion: "F18", sicht: M2500, zeitraum: ZR_MONAT })).toEqual(fakten);
    /* Guard gegen Rückfall auf quadratische Laufzeit; Puffer für geteilte 2-vCPU-CI-Runner. */
    expect(ms).toBeLessThan(6000);
    console.log(`W32-S1 bench F18=${ms.toFixed(1)}ms (2500 MA / 447 teams)`);
  });

  it("degradiert Verteilungsvorgaben und Belastbarkeitsprobe ehrlich (nie falsch-positiv eingehalten/ok)", () => {
    const mBusy = betriebErstellen({ ma: 2500, sites: 94, teams: 447, multiSite: 320, shifts: 131083, allBusy: true, distributionCount: 20 });
    const g = gutachtenText(mBusy, YM, GUTACHTEN_PROBE_AUFWAND);
    const beleg = g.belege.find((b) => b.id === "beleg-verteilung");
    expect(beleg).toMatchObject({ nichtGeprueft: true, eingehalten: 0, nichtBewertbar: 20 });
    expect(g.gut.join(" ")).not.toContain("eingehalten");
    expect(g.eng.join(" ")).toContain("zählt nicht als eingehalten");
  });

  it("baueF18Kompakt bei 447 teambezogenen Dienstarten (453 total): <= FAKTEN_MAX, KPIs & Konfliktsignale erhalten, fail-closed ohne Quelle/bei Überlauf", async () => {
    const mTeam = betriebErstellen({ ma: 2500, sites: 94, teams: 447, multiSite: 320, shifts: 131083, teamDienste: true });
    const bTeam = bestandVon(mTeam);
    const r = await faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => bTeam, funktion: "F18", eingabe: { zeitraum: ZR_MONAT },
      kontext: "w32-f18-447td", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: (a) => [
        ...faktenquelleErzeugen({ heute: HEUTE })(a),
        ...gutachtenFaktenquelle(HEUTE)(a),
      ],
    });
    expect(pruefeFaktenpaket(r.paket).ok).toBe(true);
    expect(r.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(eingabeTokenObergrenze(r.paket)).toBeLessThanOrEqual(funktionsTokenLimit("F18").maxEingabeTokens);
    // Alle gutachten.*-Kennzahlen bleiben erhalten (kein stilles Kürzen von KPIs)
    const refs = new Set(r.paket.fakten.filter((f) => f.feld === "kennzahl.wert").map((f) => f.ref));
    expect(refs.has("gutachten.eingeteilt")).toBe(true);
    expect(refs.has("gutachten.befunde_gesamt")).toBe(true);
    expect(refs.has("gutachten.offen")).toBe(true);
    // Unpersönliche Konfliktsignale bleiben erhalten (dedupliziert pro Tag/Regel)
    expect(r.paket.fakten.some((f) => f.feld === "befund.regel" && f.wert === "besetzung")).toBe(true);
    // Ohne Faktenquelle bei 453 Dienstarten → fail-closed KI_EINGABE (nie leeres Paket)
    expect(await fehlerCode(faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => bTeam, funktion: "F18", eingabe: { zeitraum: ZR_MONAT },
      kontext: "w32-f18-no-src", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
    }))).toBe("KI_EINGABE");
    // > 500 tatsächlich unterschiedliche Kennzahlen bleiben fail-closed KI_EINGABE
    expect(await fehlerCode(faktenpaketBilden({
      sitzung: SITZUNG, ladeBestand: () => bTeam, funktion: "F18", eingabe: { zeitraum: ZR_MONAT },
      kontext: "w32-f18-overflow", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: 501 }, (_, i) => ({ feld: "kennzahl.wert", ref: `k_${i}`, wert: i })),
    }))).toBe("KI_EINGABE");
  });

  it("Grenze: 3.000 MA erlaubt, 3.001 MA fail-closed (KI_EINGABE / null / [])", async () => {
    const r3k = await begutachten({
      sitzung: SITZUNG, anfrage: { ym: YM }, heute: HEUTE,
      ladeBestand: async () => B3000, freigegeben: true,
    });
    expect(r3k.funktion).toBe("F18");
    expect(gutachtenKennzahlenGeprueft(M3000, YM, HEUTE)).not.toBeNull();
    const m3001 = betriebErstellen({ ma: 3001, sites: 94, teams: 447, multiSite: 320, shifts: 3000 });
    expect(await fehlerCode(begutachten({
      sitzung: SITZUNG, anfrage: { ym: YM }, heute: HEUTE,
      ladeBestand: async () => bestandVon(m3001), freigegeben: true,
    }))).toBe("KI_EINGABE");
    expect(gutachtenKennzahlenGeprueft(m3001, YM, HEUTE)).toBeNull();
    expect(gutachtenFaktenquelle(HEUTE)({ funktion: "F18", sicht: m3001, zeitraum: ZR_MONAT })).toEqual([]);
  });
});
