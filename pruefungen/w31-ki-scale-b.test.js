/* ==========================================================================
   W31-02 — KI Scaling Welle B: faktenpaket bezug-Filter + 54-F1/F2/F3 → 2.000 MA

   Geprüft mit rein synthetischen Fixtures (0 Netz, 0 Secrets, 0 VPS):
   1. FAKTEN_MAX bleibt 500; ERKLAERER_PERSONEN === 2000; AUSFALL_GRENZEN.personen === 2000
      (ausfaelle === 30, tageJeAusfall === 14, tageGesamt === 100 unverändert).
   2. faktenpaket.mjs:
      - F1 mit bezug.{ personId, datum } bei 2.000 MA → fakten.length <= 500, nur diese Person,
        deren Einheit und Dienstarten am Datum, keine fremden Personen/Dienste.
      - F2 mit bezug.personId, mit bezug.einheitId (kleine und 1.500-MA-Einheit) und betriebsweit
        (nur bezug.datum, ohne Personenliste) → jeweils fakten.length <= 500.
      - F3 mit faktenquelle (kandidat.*) bei 2.000 MA → nur Top-Kandidaten (KANDIDATEN_MAX je Ausfall)
        + deren Dienstarten, nie alle 2.000 MA, fakten.length <= 500; ohne Kandidaten/Bezug bei
        2.000 MA weiterhin fail-closed (KI_EINGABE).
      - Schutzbefund bei externem Modell bleibt auch mit bezug-Filter ohne Personen-Alias.
      - Cross-Tenant: bezug.personId / bezug.einheitId / bezug.schichtId aus anderem Betrieb
        → KI_NICHT_GEFUNDEN (sowohl in faktenpaketBilden als auch direkt in faktenAusSicht).
      - Rückwärtskompatibilität: faktenAusSicht mit 3 Argumenten unverändert.
   3. 54-F1 / 54-F2 (erklaeren): 1.200 & 2.000 MA erlaubt (mit Dispatcher → Paket <= 500),
      2.001 MA fail-closed (KI_EINGABE).
   4. 54-F3 (ausfallVorschlag): 1.200 & 2.000 MA erlaubt, 2.001 MA fail-closed (KI_EINGABE,
      grund === "personen-grenze").
   5. Laufzeit-Benchmarks (mit console-Ausgabe):
      - F2 pruefen für 1.200 und 2.000 MA × 31 Tage
      - F3 ausfallVorschlag (grundRechnen + ersatzKandidaten) für 2.000 MA
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { faktenpaketBilden, faktenAusSicht, FAKTEN_MAX } from "../server/lib/intelligence/faktenpaket.mjs";
import { FUNKTIONEN } from "../server/lib/intelligence/positivliste.mjs";
import { pruefeFaktenpaket } from "../server/lib/intelligence/schemas.mjs";
import { ERKLAERER_PERSONEN, erklaeren } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { AUSFALL_GRENZEN, ausfallVorschlag } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { KANDIDATEN_MAX } from "../server/lib/engine/ersatzfakten.mjs";
import { faktenquelleErzeugen, AENDERUNG_FAKTEN_MAX } from "../server/lib/engine/rechenkern.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { mitMerkmalen } from "../server/lib/engine/befunde.mjs";

const SCHLUESSEL = Buffer.from("5b0e9c1d7a3f48e26c1b9d0a4e7f3c2b8a6d1e9f0c3b7a5d2e8f1c4b6a9d0e3f", "hex");
const VERSIONEN = { engine: "0.0.0-test", regelstand: "r-2026-12", tarifstand: "t-2026" };
const HEUTE = "2026-12-01";
const TAG = "2026-12-04";
const VORTAG = "2026-12-03";
const ZR_TAG = { von: TAG, bis: TAG };
const AN = { prozess: () => "an", laufzeit: () => "an" };

function grossBetrieb(n, { id = "m1", name = "Grossklinik", einheitenZahl = 40, dienstartenZahl = 12, extraDienste = {} } = {}) {
  const einheiten = Array.from({ length: einheitenZahl }, (_, i) => ({
    id: `e${i + 1}`,
    name: `Bereich_${i + 1}`,
  }));
  const dienstarten = [
    { id: "F", kurz: "F", name: "Fruehdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", kurz: "S", name: "Spaetdienst", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ...Array.from({ length: Math.max(0, dienstartenZahl - 3) }, (_, i) => ({
      id: `D${i + 1}`,
      kurz: `D${i + 1}`,
      name: `Sonderdienst${i + 1}`,
      start: "08:00",
      ende: "16:00",
      pause: 30,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    })),
  ];
  const personen = Array.from({ length: n }, (_, i) => {
    const pid = `p${i + 1}`;
    const eid = einheiten[i % einheiten.length].id;
    return {
      id: pid,
      vorname: `Vor${i + 1}`,
      nachname: `Nach${i + 1}`,
      rolle: i === 0 ? "leitung" : i === 1 ? "planer" : "mitarbeiter",
      bereich: eid,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: eid }],
      eintritt: "2024-01-01",
      wochenstunden: i % 3 === 0 ? 30 : 38.5,
      teilzeit: i % 3 === 0,
      springer: false,
      imSchichtdienst: i >= 2,
      qualifikationen: i % 2 === 0 ? ["pfk"] : ["hilfe"],
    };
  });
  const abweichungen = {
    [`p3|${TAG}`]: "F",
    [`p4|${VORTAG}`]: "S",
    [`p4|${TAG}`]: "F", // Ruhezeitverstoß für F2
    ...extraDienste,
  };
  return {
    id,
    name,
    bundesland: "HB",
    einheiten,
    dienstarten,
    qualifikationen: [{ id: "pfk" }, { id: "hilfe" }],
    zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
    personen,
    abweichungen,
    abwesenheiten: [{ id: "ab1", personId: "p3", von: "2026-12-10", bis: "2026-12-12", art: "krank", grund: "Grippe" }],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
  };
}

const code = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };
const codeSync = (f) => { try { f(); return "ok"; } catch (e) { return e.code || String(e); } };

describe("W31-02 Grenzen und Konstanten", () => {
  it("FAKTEN_MAX bleibt 500, ERKLAERER_PERSONEN und AUSFALL_GRENZEN.personen sind 3000 (W32-S1)", () => {
    expect(FAKTEN_MAX).toBe(500);
    expect(ERKLAERER_PERSONEN).toBe(3000);
    expect(AUSFALL_GRENZEN).toEqual({ ausfaelle: 30, tageJeAusfall: 14, tageGesamt: 100, personen: 3000 });
  });
});

describe("W31-02 faktenpaket.mjs bezug-Filter (1.200–2.000 MA)", () => {
  it("F1 mit bezug.{ personId, datum } bei 2.000 MA: nur diese Person, ihre Einheit und ihre Dienstarten (<= 500)", async () => {
    const m = grossBetrieb(2000, { dienstartenZahl: 60 });
    const bestand = { version: 1, stand: 1, mandanten: [m] };
    const sitzung = { rolle: "leitung", person: "p1", bestand: "raum-w31", betrieb: 0 };
    const { paket, aliasKarte } = await faktenpaketBilden({
      sitzung,
      ladeBestand: () => bestand,
      funktion: "F1",
      eingabe: { zeitraum: ZR_TAG },
      bezug: { personId: "p3", datum: TAG },
      kontext: "w31-f1-2000",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE }),
    });
    expect(pruefeFaktenpaket(paket).ok).toBe(true);
    expect(paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(paket.fakten.length).toBeLessThanOrEqual(20);
    const pAlias = aliasKarte.alias("person", "p3");
    const eAlias = aliasKarte.alias("einheit", "e3");
    const dAlias = aliasKarte.alias("dienst", "F");
    for (const f of paket.fakten) {
      if (f.alias && f.alias.startsWith("P_")) expect(f.alias).toBe(pAlias);
      if (f.alias && f.alias.startsWith("E_")) expect(f.alias).toBe(eAlias);
      if (f.bezugAlias) expect(f.bezugAlias).toBe(eAlias);
      if (f.feld.startsWith("dienstart.")) expect(f.ref).toBe(dAlias);
    }
    expect(paket.fakten.some((f) => f.feld === "schicht.dienst" && f.wert === dAlias)).toBe(true);
    expect(paket.fakten.some((f) => f.feld === "person.vorhanden" && f.alias === pAlias)).toBe(true);
    expect(paket.fakten.some((f) => f.feld === "einheit.vorhanden" && f.alias === eAlias)).toBe(true);

    // Auch reiner Schichtfolge-Dienst (ohne Abweichung) wird für bezug.{ personId, datum } aufgenommen
    const mZyklus = grossBetrieb(1200, { dienstartenZahl: 40 });
    mZyklus.anker = "2026-12-01";
    mZyklus.zyklus = { tage: ["F", "S", "N", "-", "-", "-", "-"] };
    mZyklus.abweichungen = {};
    const rZyklus = await faktenpaketBilden({
      sitzung,
      ladeBestand: () => ({ version: 1, stand: 1, mandanten: [mZyklus] }),
      funktion: "F1",
      eingabe: { zeitraum: { von: "2026-12-02", bis: "2026-12-02" } },
      bezug: { personId: "p3", datum: "2026-12-02" },
      kontext: "w31-f1-zyklus",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
    });
    expect(pruefeFaktenpaket(rZyklus.paket).ok).toBe(true);
    expect(rZyklus.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    const sAlias = rZyklus.aliasKarte.alias("dienst", "S");
    expect(rZyklus.paket.fakten.filter((f) => f.feld === "dienstart.beginn").map((f) => f.ref)).toEqual([sAlias]);
  });

  it("F2 mit bezug.personId, bezug.einheitId (klein & 2.000-MA-Einheit) und betriebsweit bei 2.000 MA", async () => {
    const m = grossBetrieb(2000, { einheitenZahl: 40, dienstartenZahl: 20 });
    const bestand = { version: 1, stand: 1, mandanten: [m] };
    const sitzung = { rolle: "planer", person: "p2", bestand: "raum-w31", betrieb: 0 };

    // 1. Personenbezogener Befund (p4 hat Ruhezeitverstoß am TAG)
    const rPerson = await faktenpaketBilden({
      sitzung, ladeBestand: () => bestand, funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { personId: "p4", datum: TAG }, kontext: "w31-f2-p", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE }),
    });
    expect(pruefeFaktenpaket(rPerson.paket).ok).toBe(true);
    expect(rPerson.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rPerson.paket.fakten.length).toBeLessThanOrEqual(20);
    const p4Alias = rPerson.aliasKarte.alias("person", "p4");
    expect(rPerson.paket.fakten.some((f) => f.feld === "befund.regel" && f.wert === "ruhezeit" && f.alias === p4Alias)).toBe(true);
    expect(rPerson.paket.fakten.filter((f) => f.feld === "person.vorhanden").map((f) => f.alias)).toEqual([p4Alias]);

    // 2. Einheitsbezogener Befund (e4 hat 50 MA <= EINHEIT_PERSONEN_FILTER_MAX)
    const rEinheit = await faktenpaketBilden({
      sitzung, ladeBestand: () => bestand, funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { einheitId: "e4", datum: TAG }, kontext: "w31-f2-e", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE }),
    });
    expect(pruefeFaktenpaket(rEinheit.paket).ok).toBe(true);
    expect(rEinheit.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rEinheit.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(50);

    // 3. Große Einheit (2.000 MA in 1 Einheit) → Aggregat ohne Personenliste
    const mMono = grossBetrieb(2000, { einheitenZahl: 1 });
    const rMono = await faktenpaketBilden({
      sitzung, ladeBestand: () => ({ version: 1, stand: 1, mandanten: [mMono] }), funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { einheitId: "e1", datum: TAG }, kontext: "w31-f2-mono", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => [
        { feld: "befund.regel", person: "p4", wert: "ruhezeit", datum: TAG },
        { feld: "befund.regel", wert: "besetzung", datum: TAG },
      ],
    });
    expect(pruefeFaktenpaket(rMono.paket).ok).toBe(true);
    expect(rMono.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rMono.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(0);
    expect(rMono.paket.fakten.filter((f) => f.feld === "befund.regel" && f.wert === "besetzung")).toHaveLength(1);

    // 4. Betriebsweiter Befund (nur datum, ohne personId/einheitId) → Aggregat ohne Personenliste
    const rGlobal = await faktenpaketBilden({
      sitzung, ladeBestand: () => bestand, funktion: "F2", eingabe: { zeitraum: ZR_TAG },
      bezug: { datum: TAG }, kontext: "w31-f2-g", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => [
        ...Array.from({ length: 1000 }, (_, i) => ({ feld: "befund.regel", person: `p${i + 1}`, wert: "ruhezeit", datum: TAG })),
        { feld: "befund.regel", wert: "besetzung", datum: TAG },
      ],
    });
    expect(pruefeFaktenpaket(rGlobal.paket).ok).toBe(true);
    expect(rGlobal.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rGlobal.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(0);
    expect(rGlobal.paket.fakten.filter((f) => f.feld === "schicht.dienst")).toHaveLength(0);
    expect(rGlobal.paket.fakten.some((f) => f.feld === "befund.regel" && f.wert === "besetzung" && !f.alias)).toBe(true);
  });

  it("Schutzbefund bei externem Modell bleibt auch mit bezug.personId entkoppelt (kein Personen-Alias)", async () => {
    const m = grossBetrieb(2000);
    const { paket } = await faktenpaketBilden({
      sitzung: { rolle: "leitung", person: "p1", bestand: "raum-w31", betrieb: 0 },
      ladeBestand: () => ({ version: 1, stand: 1, mandanten: [m] }),
      funktion: "F1",
      eingabe: { zeitraum: ZR_TAG },
      bezug: { personId: "p3", datum: TAG },
      kontext: "w31-schutz",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      modellOrt: "extern",
      faktenquelle: () => [
        { feld: "befund.regel", person: "p3", wert: "keineNacht", datum: TAG },
        { feld: "befund.regel", person: "p4", wert: "ruhezeitGesetz", datum: TAG },
      ],
    });
    const bef = paket.fakten.filter((f) => f.feld === "befund.regel");
    expect(bef).toHaveLength(1);
    expect(bef[0].wert).toBe("schutz");
    expect(bef[0].alias).toBeUndefined();
  });

  it("F3 bei 2.000 MA: nur berechnete Top-Kandidaten (KANDIDATEN_MAX) statt aller 2.000 MA; ohne Kandidaten weiterhin KI_EINGABE", async () => {
    const m = grossBetrieb(2000, { dienstartenZahl: 20 });
    const bestand = { version: 1, stand: 1, mandanten: [m] };
    const sitzung = { rolle: "leitung", person: "p1", bestand: "raum-w31", betrieb: 0 };

    // Mit echter Rechenkern-Quelle für 1 Ausfall auf 2.000 MA
    const t0 = performance.now();
    const { paket } = await faktenpaketBilden({
      sitzung,
      ladeBestand: () => bestand,
      funktion: "F3",
      eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f3-2000",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: faktenquelleErzeugen({ heute: HEUTE, ausfaelle: [{ datum: TAG, dienst: "F" }] }),
    });
    const ms = performance.now() - t0;
    console.log(`W31-02 benchmark faktenpaketBilden F3 (2.000 MA): ${ms.toFixed(1)} ms, fakten=${paket.fakten.length}`);
    expect(pruefeFaktenpaket(paket).ok).toBe(true);
    expect(paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    const direkt = paket.fakten.filter((f) => f.feld === "kandidat.zulaessig");
    expect(direkt.length).toBeGreaterThan(0);
    expect(direkt.length).toBeLessThanOrEqual(KANDIDATEN_MAX);
    expect(paket.fakten.filter((f) => f.feld === "person.vorhanden").length).toBeLessThanOrEqual(KANDIDATEN_MAX * 2);

    // Ohne Kandidaten (kein Ausfall) und ohne bezug bei 2.000 MA → weiterhin fail-closed KI_EINGABE
    expect(await code(faktenpaketBilden({
      sitzung, ladeBestand: () => bestand, funktion: "F3", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f3-fail", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
    }))).toBe("KI_EINGABE");

    // 5 Ausfälle × max 20 Kandidaten (10 direkt + 10 nahe) = 100 Personen, immer <= FAKTEN_MAX (500)
    const maxQuelle = () => {
      const out = [];
      for (let a = 0; a < 5; a++) {
        const d = `D${a + 1}`;
        for (let k = 0; k < KANDIDATEN_MAX; k++) {
          const pidD = `p${10 + a * 20 + k}`;
          const pidN = `p${20 + a * 20 + k}`;
          out.push({ feld: "kandidat.zulaessig", person: pidD, ref: d, datum: TAG, wert: true });
          out.push({ feld: "kandidat.hinderung", person: pidN, ref: d, datum: TAG, wert: "ruhezeitGesetz" });
          out.push({ feld: "kandidat.spielraum", person: pidN, ref: d, datum: TAG, wert: 60 });
          out.push({ feld: "ruhezeit.ist", person: pidN, ref: d, datum: TAG, wert: 600 });
        }
      }
      // Zusätzlich 1.000 fremde Befunde → dürfen nicht durchschlagen
      for (let i = 0; i < 1000; i++) {
        out.push({ feld: "befund.regel", person: `p${1000 + (i % 1000)}`, datum: TAG, wert: "ruhezeit" });
      }
      return out;
    };
    const rMax = await faktenpaketBilden({
      sitzung, ladeBestand: () => bestand, funktion: "F3", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f3-5x20", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN, faktenquelle: maxQuelle,
    });
    expect(pruefeFaktenpaket(rMax.paket).ok).toBe(true);
    expect(rMax.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(rMax.paket.fakten.filter((f) => f.feld === "befund.regel")).toHaveLength(0);
    expect(rMax.paket.fakten.filter((f) => f.feld === "kandidat.zulaessig")).toHaveLength(50);
    expect(rMax.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(100);
  });

  it("Cross-Tenant & Rückwärtskompatibilität: fremde bezug-ID → KI_NICHT_GEFUNDEN; 3-Arg-Aufruf unverändert", async () => {
    const mA = grossBetrieb(50, { id: "mA", name: "HausAlpha" });
    const mB = grossBetrieb(50, { id: "mB", name: "HausBeta", einheitenZahl: 2 });
    mB.personen.push({ id: "fremd-99", vorname: "Zeno", nachname: "Fremdling", rolle: "mitarbeiter", bereich: "e1", eintritt: "2024-01-01" });
    mB.einheiten.push({ id: "fremd-e9", name: "Fremdstation" });
    mB.dienstarten.push({ id: "FX", kurz: "FX", name: "Fremddienst", start: "07:00", ende: "15:00" });
    const bestand = { version: 1, stand: 1, mandanten: [mA, mB] };
    const sitzung = { rolle: "leitung", person: "p1", bestand: "raum-a", betrieb: 0 };

    for (const bezug of [
      { personId: "fremd-99", datum: TAG },
      { einheitId: "fremd-e9", datum: TAG },
      { schichtId: "FX", datum: TAG },
    ]) {
      expect(await code(faktenpaketBilden({
        sitzung, ladeBestand: () => bestand, funktion: "F1", eingabe: { zeitraum: ZR_TAG },
        bezug, kontext: "w31-ct", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      }))).toBe("KI_NICHT_GEFUNDEN");
      expect(codeSync(() => faktenAusSicht(FUNKTIONEN.F1, mA, ZR_TAG, { funktion: "F1", bezug }))).toBe("KI_NICHT_GEFUNDEN");
    }
    // Ungültige Zusatzschlüssel im bezug → KI_EINGABE
    expect(codeSync(() => faktenAusSicht(FUNKTIONEN.F1, mA, ZR_TAG, { funktion: "F1", bezug: { raum: "raum-b" } }))).toBe("KI_EINGABE");
    // 3-Argumente-Aufruf bleibt unverändert
    const voll = faktenAusSicht(FUNKTIONEN.F1, mA, ZR_TAG).fakten;
    expect(voll.filter((f) => f.feld === "person.vorhanden")).toHaveLength(50);

    // P3: bezug.datum außerhalb des Zeitraums zieht keine Zyklus-Dienstart aus fremdem Tag ein
    mA.anker = "2026-12-01";
    mA.zyklus = { tage: ["F", "S", "N", "-", "-", "-", "-"] };
    mA.abweichungen = {};
    const ausserhalb = faktenAusSicht(FUNKTIONEN.F1, mA, ZR_TAG, { funktion: "F1", bezug: { personId: "p3", datum: "2026-12-02" } }).fakten;
    expect(ausserhalb.filter((f) => f.feld.startsWith("dienstart."))).toHaveLength(0);
  });

  it("F15 kompakt bei 1.200 und 2.000 MA: nur geänderte Personen/Dienste (<= 500), Schutz-Entkopplung & Überlauf fail-closed", async () => {
    const sitzung = { rolle: "planer", person: "p2", bestand: "raum-w31", betrieb: 0 };

    // 1. 1.200 MA mit wenigen Änderungen
    const m1200 = grossBetrieb(1200, { dienstartenZahl: 20 });
    const r1200 = await faktenpaketBilden({
      sitzung,
      ladeBestand: () => ({ version: 1, stand: 1, mandanten: [m1200] }),
      funktion: "F15",
      eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-1200",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: () => [
        { feld: "aenderung.art", person: "p3", ref: "F", datum: TAG, wert: "neu" },
        { feld: "aenderung.art", person: "p7", ref: "S", datum: TAG, wert: "geaendert" },
      ],
    });
    expect(pruefeFaktenpaket(r1200.paket).ok).toBe(true);
    expect(r1200.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(r1200.paket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(2);
    expect(r1200.paket.fakten.filter((f) => f.feld === "person.vorhanden").map((f) => f.alias).sort()).toEqual([
      r1200.aliasKarte.alias("person", "p3"),
      r1200.aliasKarte.alias("person", "p7"),
    ].sort());
    const d1200 = [r1200.aliasKarte.alias("dienst", "F"), r1200.aliasKarte.alias("dienst", "S")].sort();
    expect(r1200.paket.fakten.filter((f) => f.feld === "dienstart.beginn").map((f) => f.ref).sort()).toEqual(d1200);
    expect(r1200.paket.fakten.filter((f) => f.feld === "dienstart.ende").map((f) => f.ref).sort()).toEqual(d1200);

    // 2. 2.000 MA mit AENDERUNG_FAKTEN_MAX (200) Änderungen über 200 Personen und 10 Dienstarten → 420 <= 500
    const m2000 = grossBetrieb(2000, { dienstartenZahl: 60 });
    const bestand2000 = { version: 1, stand: 1, mandanten: [m2000] };
    const r2000 = await faktenpaketBilden({
      sitzung,
      ladeBestand: () => bestand2000,
      funktion: "F15",
      eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-2000",
      aliasSchluessel: SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: AENDERUNG_FAKTEN_MAX }, (_, i) => ({
        feld: "aenderung.art",
        person: `p${i + 1}`,
        ref: `D${(i % 10) + 1}`,
        datum: TAG,
        wert: i % 3 === 0 ? "neu" : i % 3 === 1 ? "geaendert" : "entfernt",
      })),
    });
    expect(pruefeFaktenpaket(r2000.paket).ok).toBe(true);
    expect(r2000.paket.fakten.length).toBe(420);
    expect(r2000.paket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
    expect(r2000.paket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(AENDERUNG_FAKTEN_MAX);
    expect(r2000.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(AENDERUNG_FAKTEN_MAX);
    expect(r2000.paket.fakten.filter((f) => f.feld === "dienstart.beginn")).toHaveLength(10);
    expect(r2000.paket.fakten.filter((f) => f.feld === "dienstart.ende")).toHaveLength(10);
    expect(r2000.paket.fakten.some((f) => f.alias === r2000.aliasKarte.alias("person", "p201"))).toBe(false);

    // 3. Schutz-Entkopplung bei modellOrt !== "lokal": geschützte Personen & nur dort genutzter Dienst fallen komplett weg
    const schutzQuelle = () => [
      { feld: "aenderung.art", person: "p10", ref: "F", datum: TAG, wert: "neu" },
      { feld: "aenderung.art", person: "p11", ref: "S", datum: TAG, wert: "geaendert" },
      { feld: "aenderung.art", person: "p12", ref: "D9", datum: TAG, wert: "entfernt", regel: { regelId: "keineNacht", pruefstatus: "geprueft" } },
      { feld: "aenderung.art", person: "p13", ref: "D10", datum: TAG, wert: "neu", regel: { regelId: "R_MUSCHG_5", pruefstatus: "geprueft" } },
    ];
    for (const modellOrt of [undefined, "extern"]) {
      const ereignisse = [];
      const rExt = await faktenpaketBilden({
        sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
        kontext: `w31-f15-schutz-${modellOrt || "default"}`, aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
        modellOrt, faktenquelle: schutzQuelle, audit: (e) => ereignisse.push(e),
      });
      expect(rExt.paket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(2);
      expect(rExt.paket.fakten.filter((f) => f.feld === "person.vorhanden").map((f) => f.alias).sort()).toEqual([
        rExt.aliasKarte.alias("person", "p10"),
        rExt.aliasKarte.alias("person", "p11"),
      ].sort());
      expect(rExt.paket.fakten.some((f) => f.alias === rExt.aliasKarte.alias("person", "p12"))).toBe(false);
      expect(rExt.paket.fakten.some((f) => f.alias === rExt.aliasKarte.alias("person", "p13"))).toBe(false);
      expect(rExt.paket.fakten.some((f) => f.ref === rExt.aliasKarte.alias("dienst", "D9"))).toBe(false);
      expect(rExt.paket.fakten.some((f) => f.ref === rExt.aliasKarte.alias("dienst", "D10"))).toBe(false);
      expect(ereignisse.at(-1)).toMatchObject({ art: "ki.faktenpaket.gebildet", entkoppelt: 2 });
    }
    const rLokal = await faktenpaketBilden({
      sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-schutz-lokal", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      modellOrt: "lokal", faktenquelle: schutzQuelle,
    });
    expect(rLokal.paket.fakten.filter((f) => f.feld === "aenderung.art")).toHaveLength(4);
    expect(rLokal.paket.fakten.filter((f) => f.feld === "person.vorhanden")).toHaveLength(4);

    // 4. Keine verbleibenden aenderung.art-Fakten (leer oder alle entkoppelt) → fail-closed KI_EINGABE
    expect(await code(faktenpaketBilden({
      sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-leer", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
    }))).toBe("KI_EINGABE");
    expect(await code(faktenpaketBilden({
      sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-alle-schutz", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      modellOrt: "extern",
      faktenquelle: () => [{ feld: "aenderung.art", person: "p12", ref: "D9", datum: TAG, wert: "entfernt", regel: { regelId: "keineNacht", pruefstatus: "geprueft" } }],
    }))).toBe("KI_EINGABE");

    // 5. Überlauf > FAKTEN_MAX (500) bleibt fail-closed KI_EINGABE (Dienstarten-Überlauf und aenderung.art-Überlauf)
    expect(await code(faktenpaketBilden({
      sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-ueberlauf-dienste", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: AENDERUNG_FAKTEN_MAX }, (_, i) => ({
        feld: "aenderung.art",
        person: `p${i + 1}`,
        ref: `D${(i % 51) + 1}`,
        datum: TAG,
        wert: "neu",
      })),
    }))).toBe("KI_EINGABE");
    expect(await code(faktenpaketBilden({
      sitzung, ladeBestand: () => bestand2000, funktion: "F15", eingabe: { zeitraum: ZR_TAG },
      kontext: "w31-f15-ueberlauf-art", aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
      faktenquelle: () => Array.from({ length: 251 }, (_, i) => ({
        feld: "aenderung.art",
        person: `p${i + 1}`,
        ref: "F",
        datum: TAG,
        wert: "neu",
      })),
    }))).toBe("KI_EINGABE");
  });
});

describe("W31-02 Erklärer (54-F1/F2) & Ausfall-Vorschlag (54-F3) bei 1.200–2.000 MA + 2.001 MA fail-closed", () => {
  it("erklaeren (F1 & F2): 1.200 & 2.000 MA ok (F2 inkl. Dispatcher-Paket <= 500), 2.001 MA → KI_EINGABE", async () => {
    for (const n of [1200, 2000]) {
      const m = grossBetrieb(n);
      const bestand = { version: 1, stand: 1, mandanten: [m] };
      const sitzung = { rolle: "leitung", person: "p1", bestand: "raum-w31", betrieb: 0 };

      const f1 = await erklaeren({
        sitzung, anfrage: { art: "zelle", personId: "p3", datum: TAG }, heute: HEUTE,
        ladeBestand: async () => bestand, schalter: AN, funktionenFreigegeben: ["F1", "F2"],
      });
      expect(f1.funktion).toBe("F1");
      expect(f1.saetze.length).toBeGreaterThan(0);

      let beobachtetesPaket = null;
      const dispatcher = {
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async (arg) => {
          const { paket } = await faktenpaketBilden({
            sitzung, ladeBestand: async () => bestand, funktion: arg.funktion,
            eingabe: arg.anfrage.eingabe, bezug: arg.anfrage.bezug,
            kontext: `w31-disp-${n}`, aliasSchluessel: SCHLUESSEL, versionen: VERSIONEN,
            faktenquelle: faktenquelleErzeugen({ heute: HEUTE }),
          });
          beobachtetesPaket = paket;
          return {
            ok: true, modus: "gemini_gateway",
            ergebnis: { status: "fertig", ergebnis: { text: "Regelprüfung erläutert." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
          };
        }),
      };

      const t0 = performance.now();
      const f2 = await erklaeren({
        sitzung, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|p4`, datum: TAG }, heute: HEUTE,
        ladeBestand: async () => bestand, schalter: AN, funktionenFreigegeben: ["F1", "F2"], dispatcher,
      });
      const ms = performance.now() - t0;
      console.log(`W31-02 benchmark erklaeren F2 (${n} MA, Monats-pruefen): ${ms.toFixed(1)} ms, paketFakten=${beobachtetesPaket?.fakten?.length}`);
      expect(f2.funktion).toBe("F2");
      expect(f2.zusammenfassung.verfuegbar).toBe(true);
      expect(beobachtetesPaket.fakten.length).toBeLessThanOrEqual(FAKTEN_MAX);
      expect(beobachtetesPaket.fakten.length).toBeLessThanOrEqual(20);
    }

    // 3.001 MA → KI_EINGABE
    const m3001 = grossBetrieb(3001);
    expect(await code(erklaeren({
      sitzung: { rolle: "leitung", person: "p1", bestand: "raum-w31", betrieb: 0 },
      anfrage: { art: "zelle", personId: "p3", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => ({ version: 1, stand: 1, mandanten: [m3001] }),
      schalter: AN, funktionenFreigegeben: ["F1", "F2"],
    }))).toBe("KI_EINGABE");
  }, 60000);

  it("F2 pruefen-Benchmark für 1.200 und 2.000 MA × 31 Tage", () => {
    for (const n of [1200, 2000]) {
      const m = grossBetrieb(n);
      const t0 = performance.now();
      const befunde = mitTagesdatum(HEUTE, () => mitMerkmalen(() => false, () => pruefen(m, "2026-12-01", "2026-12-31")));
      const ms = performance.now() - t0;
      console.log(`W31-02 benchmark pruefen (${n} MA × 31 d): ${ms.toFixed(1)} ms, befunde=${befunde.length}`);
      expect(Array.isArray(befunde)).toBe(true);
    }
  }, 60000);

  it("ausfallVorschlag (F3): 1.200 & 2.000 MA ok + Benchmark, 2.001 MA → KI_EINGABE mit grund='personen-grenze'", async () => {
    for (const n of [1200, 2000]) {
      const m = grossBetrieb(n);
      const t0 = performance.now();
      const r = await ausfallVorschlag({
        sitzung: { rolle: "planer", person: "p2", bestand: "raum-w31", betrieb: 0, mandantId: "m1" },
        anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 1, stand: 1, mandanten: [m] }),
        ausgeschlossenAm: offenePersonenAm,
        schalter: AN,
        funktionenFreigegeben: ["F3"],
      });
      const ms = performance.now() - t0;
      console.log(`W31-02 benchmark ausfallVorschlag F3 (${n} MA): ${ms.toFixed(1)} ms, direkt=${r.ergebnisse[0].direkt.length}, nahe=${r.ergebnisse[0].nahe.length}`);
      expect(r.ergebnisse[0].status).toBe("ok");
      expect(r.ergebnisse[0].direkt.length).toBeLessThanOrEqual(KANDIDATEN_MAX);
      expect(r.ergebnisse[0].nahe.length).toBeLessThanOrEqual(KANDIDATEN_MAX);
    }

    const m3001 = grossBetrieb(3001);
    let caught = null;
    try {
      await ausfallVorschlag({
        sitzung: { rolle: "planer", person: "p2", bestand: "raum-w31", betrieb: 0, mandantId: "m1" },
        anfrage: { ausfaelle: [{ personId: "p3", von: TAG }] },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 1, stand: 1, mandanten: [m3001] }),
        ausgeschlossenAm: offenePersonenAm,
        schalter: AN,
        funktionenFreigegeben: ["F3"],
      });
    } catch (e) { caught = e; }
    expect(caught).not.toBeNull();
    expect(caught.code).toBe("KI_EINGABE");
    expect(caught.grund).toBe("personen-grenze");
  }, 60000);
});
