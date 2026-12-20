/* ==========================================================================
   S24-05 — Client-Performance-Profiling & Komplexitäts-/Paritätsprüfung
   Untersucht istdaten (server/lib/istdaten.mjs via src/istdaten.js),
   schutzkonflikte (src/schutzkonflikte-hook.js + server/lib/fachpruefung.mjs),
   stempelpuffer (src/stempelpuffer.js) und Monatsplan-Datenaufbereitung bei
   500 / 1000 / 5000 MA (synthetisch).
   ========================================================================== */
import { describe, it, expect, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  istVerfuegbar,
  istZeitFuer,
  erfassungenZurPruefung,
  ohnePlanTag,
  pruefHinweis,
  vormonateMitPruefung,
  zurPruefung,
  istUngeplant,
  zeitraumMonat,
} from "../src/istdaten.js";
import { istPrueffall } from "../server/lib/pruefstand.mjs";
import { geplanterDienst } from "../server/lib/zeiterfassung.mjs";
import {
  dienstAm,
  einheitAm,
  einheitenImZeitraum,
  imDienst,
  schutzkonflikteSchritte,
  schutzkonflikteSofort,
  SCHUTZKONFLIKT_HAEPPCHEN_MS,
} from "../server/lib/fachpruefung.mjs";
import {
  useSchutzkonflikte,
  schutzkonfliktSchluessel,
  merkeSchutzkonflikte,
  vergissSchutzkonflikte,
} from "../src/schutzkonflikte-hook.js";
import * as PUF from "../src/stempelpuffer.js";
import { aktiveImZeitraum, besetzung, personTag, teamAuslastung, ALLE_STANDORTE } from "../src/lib/fachlogik.js";
import { monatsLage } from "../src/lib/planhilfen.js";
import { dim_, pad } from "../src/regelwerk.js";

const YM = "2026-10";
const HEUTE = "2026-10-15";
const TAGE = Array.from({ length: dim_(2026, 9) }, (_, i) => `${YM}-${pad(i + 1)}`);
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September",
  "Oktober", "November", "Dezember"];

function baueMandant(n, { mitErfassung = true, mitSichtPersonen = false, abwSchritt = 20 } = {}) {
  const einheitenCount = Math.max(5, Math.ceil(n / 25));
  const einheiten = Array.from({ length: einheitenCount }, (_, i) => ({
    id: `e${i}`,
    name: `Einheit ${i}`,
    versatz: i % 4,
    versatzTage: i % 7,
    farbe: "#2563eb",
    standortId: `s${i % 3}`,
  }));
  const standorte = [
    { id: "s0", name: "Nord", bundesland: "BE" },
    { id: "s1", name: "Süd", bundesland: "BY" },
    { id: "s2", name: "West", bundesland: "NW" },
  ];
  const dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 10, fr: 10, sa: 6, so: 6 } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 8, fr: 8, sa: 5, so: 5 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 4, fr: 4, sa: 4, so: 4 } },
  ];
  const personen = [];
  const abweichungen = {};
  const erfassung = mitErfassung ? {} : undefined;
  const abwesenheiten = [];
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    const eid = `e${i % einheitenCount}`;
    const extra = i % 10 === 0
      ? { einschraenkungen: { keineNacht: true } }
      : i % 25 === 0
        ? { mutterschutz: true }
        : i % 50 === 0
          ? { geburtstag: "2009-06-01" }
          : { geburtstag: "1985-04-12" };
    personen.push({
      id,
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      eintritt: "2020-01-01",
      wochenstunden: 38.5,
      imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: eid }],
      ...extra,
    });
    if (i % 5 === 0) abweichungen[`${id}|2026-10-10`] = "F";
    if (i % 7 === 0) abweichungen[`${id}|2026-10-20`] = "N";
    if (i % 11 === 0) abweichungen[`${id}|2027-12-01`] = "N";
    if (mitErfassung) {
      for (let d = 1; d <= 15; d++) {
        if ((i + d) % 3 === 0) {
          erfassung[`${id}|${YM}-${pad(d)}`] = { start: "06:00", ende: "14:00", bestaetigt: true, pause: 30 };
        }
      }
      if (i % 10 === 0) {
        erfassung[`${id}|2026-10-05`] = { start: "06:00", ende: "20:00", bestaetigt: false, grund: "LANGER_DIENST" };
      }
      if (i % 25 === 0) {
        erfassung[`${id}|2026-10-06`] = { start: "07:00", ende: "15:00", bestaetigt: false, ungeplant: true };
      }
    }
    if (i % abwSchritt === 0) {
      abwesenheiten.push({ personId: id, art: "urlaub", von: "2026-10-12", bis: "2026-10-16" });
    }
  }
  const m = {
    id: `m-${n}`,
    name: `Test ${n}`,
    bundesland: "BE",
    einheitLabel: "Einheit",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
    einheiten,
    standorte,
    dienstarten,
    personen,
    abweichungen,
    abwesenheiten,
    ...(erfassung ? { erfassung } : {}),
    einstellungen: { sollWochenstunden: 38.5 },
  };
  if (mitSichtPersonen) {
    m.sichtIstDaten = { umfang: "personen", personen: personen.slice(0, Math.ceil(n / 2)).map((p) => p.id) };
  }
  return m;
}

/* Referenz-Implementierungen (Stand vor S24-05) für exakte Ergebnisparität. */
function refErfassungenImMonat(m, ym, trifft) {
  return Object.entries((m && m.erfassung) || {})
    .filter(([k, e]) => String(k).split("|")[1] && String(k).split("|")[1].startsWith(ym) && trifft(e))
    .map(([k, e]) => ({ personId: String(k).split("|")[0], datum: String(k).split("|")[1], erfassung: e }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

function refOhnePlanTag(m, pid, datum) {
  const p = ((m && m.personen) || []).find((x) => x && String(x.id) === String(pid));
  return !!p && !geplanterDienst(m, p, datum);
}

function refPruefHinweis(m, ym, personId) {
  const faelle = refErfassungenImMonat(m, ym, (e) => zurPruefung(e) || istPrueffall(e))
    .filter((f) => personId === undefined || personId === null || String(f.personId) === String(personId))
    .map(({ personId: pid, datum, erfassung }) => {
      const art = istUngeplant(erfassung) ? "ungeplant" : "lang";
      return { personId: pid, datum, art, ...(art === "lang" && refOhnePlanTag(m, pid, datum) ? { ohnePlan: true } : {}) };
    });
  if (!faelle.length) return null;
  const [j, mo] = String(ym).split("-");
  const monat = `${MONATE[Number(mo) - 1] || mo} ${j}`;
  const n = faelle.length;
  const lang = faelle.filter((f) => f.art === "lang").length, ungeplant = n - lang;
  const ohnePlan = faelle.filter((f) => f.ohnePlan).length;
  return { anzahl: n, monat, faelle, lang, ungeplant, ohnePlan };
}

function refVormonateMitPruefung(m, ym, personId, monate = 12) {
  const [j, mo] = String(ym).split("-").map(Number);
  const out = [];
  for (let i = monate; i >= 1; i--) {
    const d = new Date(Date.UTC(j, mo - 1 - i, 1));
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const h = refPruefHinweis(m, k, personId);
    if (h) out.push({ ym: k, anzahl: h.anzahl, monat: h.monat });
  }
  return out;
}

describe("S24-05 Parität & Randfälle der optimierten Pfade", () => {
  beforeEach(() => vergissSchutzkonflikte());

  it("istVerfuegbar: exakte Parität bei >= 8 Personen, Zahl-vs-String und In-Place-Mutation", () => {
    const personen = Array.from({ length: 12 }, (_, i) => `p${i}`);
    const m = { sichtIstDaten: { umfang: "personen", personen } };
    expect(istVerfuegbar(m, { id: "p0" })).toBe(true);
    expect(istVerfuegbar(m, { id: "p6" })).toBe(true);
    expect(istVerfuegbar(m, { id: "p11" })).toBe(true);
    expect(istVerfuegbar(m, { id: "p99" })).toBe(false);
    // Zahl 123 darf nicht String "123" matchen und umgekehrt (SameValueZero-Parität)
    personen.push(123);
    expect(istVerfuegbar(m, { id: "123" })).toBe(false);
    // In-Place-Mutation an Anfang, Innenindex (arr[2]), Mitte, Ende wird sofort erkannt (0 Stale-Read)
    personen[0] = "p-neu-0";
    expect(istVerfuegbar(m, { id: "p0" })).toBe(false);
    expect(istVerfuegbar(m, { id: "p-neu-0" })).toBe(true);
    personen[2] = "p-neu-2";
    expect(istVerfuegbar(m, { id: "p2" })).toBe(false);
    expect(istVerfuegbar(m, { id: "p-neu-2" })).toBe(true);
    personen[personen.length >> 1] = "p-neu-mid";
    expect(istVerfuegbar(m, { id: "p-neu-mid" })).toBe(true);
    personen.pop();
    expect(istVerfuegbar(m, { id: "p11" })).toBe(true);
    // Eingefrorenes Array nutzt O(1)-Set-Cache mit identischem Ergebnis
    const frozen = Object.freeze(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]);
    const mf = { sichtIstDaten: { umfang: "personen", personen: frozen } };
    expect(istVerfuegbar(mf, { id: "p2" })).toBe(true);
    expect(istVerfuegbar(mf, { id: "p99" })).toBe(false);
    expect(istVerfuegbar(mf, { id: "p2" })).toBe(true);
  });

  it("erfassungenZurPruefung, ohnePlanTag, pruefHinweis & vormonateMitPruefung: exakte Parität inkl. Sonderfälle", () => {
    const m = baueMandant(24, { mitErfassung: true });
    // Sonderfälle: Mehrfach-Trenner '|', leerer Tag, Vormonate, Dubletten-ID in personen, Object.create(null)
    const erf = Object.create(null);
    Object.assign(erf, m.erfassung, {
      "p1|2026-10-08|extra": { start: "06:00", ende: "21:00", bestaetigt: false, grund: "LANGER_DIENST" },
      "p2|": { start: "06:00", ende: "21:00", bestaetigt: false, grund: "LANGER_DIENST" },
      "p1|2026-09-12": { start: "06:00", ende: "20:00", bestaetigt: false, grund: "LANGER_DIENST" },
      "p1|2025-11-03": { start: "06:00", ende: "20:00", bestaetigt: false, ungeplant: true },
      "p3|2026-08-01": { start: "06:00", ende: "20:00", bestaetigt: false, grund: "OFFLINE_PRUEFEN" },
      "p1|2026-10-04": { start: "06:00", ende: "20:00" }, // ohne bestaetigt (istPrueffall)
    });
    m.erfassung = erf;
    m.personen.push({ ...m.personen[1], eintritt: "2030-01-01" }); // Dublette: erster Eintrag muss gewinnen

    expect(erfassungenZurPruefung(m, YM)).toEqual(refErfassungenImMonat(m, YM, zurPruefung));
    expect(erfassungenZurPruefung(m, "")).toEqual(refErfassungenImMonat(m, "", zurPruefung));
    expect(ohnePlanTag(m, "p1", "2026-10-05")).toBe(refOhnePlanTag(m, "p1", "2026-10-05"));
    expect(ohnePlanTag(m, "unbekannt", "2026-10-05")).toBe(false);

    const hAll = pruefHinweis(m, YM);
    const refAll = refPruefHinweis(m, YM);
    expect(hAll.anzahl).toBe(refAll.anzahl);
    expect(hAll.faelle).toEqual(refAll.faelle);
    expect(hAll.lang).toBe(refAll.lang);
    expect(hAll.ungeplant).toBe(refAll.ungeplant);

    const hP1 = pruefHinweis(m, YM, "p1");
    const refP1 = refPruefHinweis(m, YM, "p1");
    expect(hP1.faelle).toEqual(refP1.faelle);

    expect(vormonateMitPruefung(m, YM, undefined, 12)).toEqual(refVormonateMitPruefung(m, YM, undefined, 12));
    expect(vormonateMitPruefung(m, YM, "p1", 12)).toEqual(refVormonateMitPruefung(m, YM, "p1", 12));
    expect(vormonateMitPruefung(m, YM, "p1", 0)).toEqual([]);

    // In-Place-Mutation von m.personen[2] (Innenindex) und m.personen[5].id (0 Stale-Read)
    const oldId2 = m.personen[2].id;
    m.personen[2] = { ...m.personen[2], id: "p2-ersetzt" };
    expect(ohnePlanTag(m, oldId2, "2026-10-05")).toBe(false);
    expect(ohnePlanTag(m, "p2-ersetzt", "2026-10-05")).toBe(refOhnePlanTag(m, "p2-ersetzt", "2026-10-05"));
    const oldId = m.personen[5].id;
    m.personen[5].id = "p5-mut";
    expect(ohnePlanTag(m, oldId, "2026-10-05")).toBe(refOhnePlanTag(m, oldId, "2026-10-05"));
    expect(ohnePlanTag(m, "p5-mut", "2026-10-05")).toBe(refOhnePlanTag(m, "p5-mut", "2026-10-05"));
  });

  it("istZeitFuer: pause < anwesenheit, pause === anwesenheit, pause > anwesenheit exakt", () => {
    const da = { id: "F", start: "06:00", ende: "14:00", pause: 30 };
    const p = { id: "p0" };
    const m = {
      erfassung: {
        "p0|2026-10-01": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
        "p0|2026-10-02": { start: "06:00", ende: "14:00", pause: 480, bestaetigt: true },
        "p0|2026-10-03": { start: "06:00", ende: "14:00", pause: 500, bestaetigt: true },
      },
    };
    expect(istZeitFuer(m, p, "2026-10-01", da)).toEqual({ std: 7.5, erfasst: true, abweichung: 0 });
    expect(istZeitFuer(m, p, "2026-10-02", da)).toEqual({ std: 0, erfasst: true, abweichung: -7.5, zurPruefung: true, pauseUeberAnwesenheit: true });
    expect(istZeitFuer(m, p, "2026-10-03", da)).toEqual({ std: 0, erfasst: true, abweichung: -7.5, zurPruefung: true, pauseUeberAnwesenheit: true });
  });

  it("dienstAm & abwesenheiten-Index: exakte Parität inkl. In-Place-Mutation", () => {
    const m = baueMandant(40, { mitErfassung: false, abwSchritt: 4 });
    const refDienstAm = (p, d) => {
      if (!imDienst(p, d)) return null;
      const ab = m.abweichungen[`${p.id}|${d}`];
      const basis = ab !== undefined ? (ab === "-" || ab === "" || ab === null ? null : ab) : "F";
      if (!basis) return null;
      if (m.abwesenheiten.some((a) => String(a.personId) === String(p.id) && a.von <= d && a.bis >= d)) return null;
      return basis;
    };
    for (const p of m.personen) {
      for (const d of ["2026-10-10", "2026-10-12", "2026-10-16", "2026-10-20"]) {
        if (m.abweichungen[`${p.id}|${d}`] !== undefined) {
          expect(dienstAm(m, p, d)).toBe(refDienstAm(p, d));
        }
      }
    }
    // In-Place-Mutation von Innenindex (arr[2]), von/bis und personId (0 Stale-Read)
    const abw = m.abwesenheiten[0];
    const altePid = abw.personId;
    m.abweichungen[`${altePid}|2026-10-13`] = "F";
    expect(dienstAm(m, m.personen[0], "2026-10-13")).toBeNull();
    abw.personId = "p999";
    expect(dienstAm(m, m.personen[0], "2026-10-13")).toBe("F");

    const abw2 = m.abwesenheiten[2];
    const p2 = m.personen.find((x) => x.id === abw2.personId);
    m.abweichungen[`${p2.id}|2026-10-13`] = "F";
    expect(dienstAm(m, p2, "2026-10-13")).toBeNull();
    // In-Place-Änderung von von/bis
    abw2.von = "2026-10-20";
    abw2.bis = "2026-10-25";
    expect(dienstAm(m, p2, "2026-10-13")).toBe("F");
    // Innenindex-Ersetzung arr[2] = ...
    m.abwesenheiten[2] = { personId: p2.id, art: "urlaub", von: "2026-10-12", bis: "2026-10-14" };
    expect(dienstAm(m, p2, "2026-10-13")).toBeNull();
  });

  it("schutzkonflikte & useSchutzkonflikte: Parität zwischen personTag & dienstAm + Sitzungstrennung", () => {
    const m = baueMandant(200, { mitErfassung: false, abwSchritt: 10 });
    m.einstellungen = { ...m.einstellungen, nachtVon: "21:00", nachtschichtAbStunden: 1 };
    const kPt = schutzkonflikteSofort(m, { heute: HEUTE, dienstAm: (p, d) => personTag(m, p, d).dienstId });
    const kDa = schutzkonflikteSofort(m, { heute: HEUTE, dienstAm: (p, d) => dienstAm(m, p, d) });
    expect([...kPt.keys()].sort()).toEqual([...kDa.keys()].sort());
    expect(kPt.size).toBeGreaterThan(0);

    const sitzA = { mandant: { id: "m1", personen: [] }, person: { id: "a", rolle: "planer" } };
    const sitzB = { mandant: { id: "m1", personen: [] }, person: { id: "b", rolle: "planer" } };
    merkeSchutzkonflikte(schutzkonfliktSchluessel(sitzA), new Map([["x|2026-10-15", {}]]));
    const render = (s, aktiv = true) => {
      const C = () => React.createElement("span", null, [...useSchutzkonflikte(s, aktiv, () => ({}), () => HEUTE).keys()].join(","));
      return renderToString(React.createElement(C));
    };
    expect(render(sitzA)).toBe("<span>x|2026-10-15</span>");
    expect(render(sitzB)).toBe("<span></span>");
    expect(render(sitzA, false)).toBe("<span></span>");
  });

  it("stempelpuffer: Reihenfolge, Idempotenz und Inhabertrennung", async () => {
    const sp = PUF.speicherFluechtig();
    const e1 = await PUF.erfassen(sp, { art: "start", inhaber: "i1", kennung: () => "id-1" });
    await PUF.erfassen(sp, { art: "start", inhaber: "i2", kennung: () => "id-other" });
    const e2 = await PUF.erfassen(sp, { art: "ende", inhaber: "i1", kennung: () => "id-2" });
    expect(e2.reihe).toBeGreaterThan(e1.reihe);
    const reihenfolge = [];
    const { angehalten } = await PUF.abarbeiten(sp, "i1", async (ev) => {
      reihenfolge.push(ev.id);
      return { status: 200, daten: { ok: true, datum: HEUTE, zeit: "06:00", markierungen: [] } };
    });
    expect(angehalten).toBeNull();
    expect(reihenfolge).toEqual(["id-1", "id-2"]);
    expect((await PUF.ereignisseVon(sp, "i2")).map((e) => e.id)).toEqual(["id-other"]);
  });

  it("Monatsplan single-pass personenJeEinheit & abwesendJeTagEinheit: Parität zur naiven Referenz", () => {
    const m = baueMandant(120, { mitErfassung: false, abwSchritt: 3 });
    const von = TAGE[0], bis = TAGE[TAGE.length - 1];
    // Single-pass (wie src/ansichten/monatsplan.jsx)
    const pje = new Map();
    const aktMonat = aktiveImZeitraum(m, von, bis);
    for (let i = 0; i < aktMonat.length; i += 1) {
      for (const id of einheitenImZeitraum(aktMonat[i], von, bis)) pje.set(id, (pje.get(id) || 0) + 1);
    }
    const ate = new Map();
    const personById = new Map(m.personen.map((p) => [p.id, p]));
    const gesehen = new Set();
    for (const a of m.abwesenheiten) {
      if (!a || !a.von || !a.bis || a.bis < von || a.von > bis) continue;
      const p = personById.get(a.personId);
      if (!p) continue;
      for (const d of TAGE) {
        if (d < a.von || d > a.bis || !imDienst(p, d)) continue;
        const pk = `${p.id}|${d}`;
        if (gesehen.has(pk)) continue;
        gesehen.add(pk);
        const eid = einheitAm(p, d);
        if (!eid) continue;
        ate.set(`${eid}|${d}`, (ate.get(`${eid}|${d}`) || 0) + 1);
      }
    }
    // Naive Referenz O(E * 31 * N)
    for (const e of m.einheiten) {
      const refCount = m.personen.filter((p) => einheitenImZeitraum(p, von, bis).includes(e.id)).length;
      expect(pje.get(e.id) || 0).toBe(refCount);
      for (const d of TAGE) {
        const refAbw = m.personen.filter((p) => imDienst(p, d) && einheitAm(p, d) === e.id
          && m.abwesenheiten.some((a) => a.personId === p.id && a.von <= d && a.bis >= d)).length;
        expect(ate.get(`${e.id}|${d}`) || 0).toBe(refAbw);
      }
    }
  });
});

describe("S24-05 Laufzeit- & Skalierungsmessung (500 / 1000 / 5000 MA)", () => {
  const messen = (fn) => { const t0 = performance.now(); const r = fn(); return { ms: performance.now() - t0, r }; };

  for (const n of [500, 1000, 5000]) {
    it(`hält Laufzeitbudget bei ${n} MA (istdaten, schutzkonflikte, stempelpuffer, monatsplan)`, async () => {
      const m = baueMandant(n, { mitErfassung: true, mitSichtPersonen: false });
      const mSicht = baueMandant(n, { mitErfassung: true, mitSichtPersonen: true });
      const daF = m.dienstarten[0];

      // 1. istdaten (frozen: O(1)-Set-Cache; unfrozen: sicherer O(P)-Scan ohne Stale-Read)
      const mSichtFrozen = {
        ...mSicht,
        sichtIstDaten: { ...mSicht.sichtIstDaten, personen: Object.freeze([...mSicht.sichtIstDaten.personen]) },
      };
      const zMonat = zeitraumMonat(YM);
      const rIstVerf = messen(() => {
        let ok = 0;
        for (const p of mSicht.personen) if (istVerfuegbar(mSicht, p, zMonat)) ok++;
        return ok;
      });
      const rIstVerfFrozen = messen(() => {
        let ok = 0;
        for (const p of mSichtFrozen.personen) if (istVerfuegbar(mSichtFrozen, p, zMonat)) ok++;
        return ok;
      });
      const rIstZeit = messen(() => {
        let sum = 0;
        for (const p of mSichtFrozen.personen) {
          for (let d = 1; d <= 10; d++) sum += istZeitFuer(mSichtFrozen, p, `${YM}-${pad(d)}`, daF).std || 0;
        }
        return sum;
      });
      const rPruef = messen(() => pruefHinweis(m, YM));
      const rVor = messen(() => vormonateMitPruefung(m, YM, m.personen[0].id, 12));
      expect(rIstVerf.r).toBe(Math.ceil(n / 2));
      expect(rIstVerfFrozen.r).toBe(Math.ceil(n / 2));
      expect(rPruef.r.anzahl).toBeGreaterThan(0);

      // 2. schutzkonflikteSchritte (Chunk-Budget < 50 ms)
      const it = schutzkonflikteSchritte(m, { heute: HEUTE, dienstAm: (p, d) => personTag(m, p, d).dienstId });
      const chunks = [];
      let sr;
      const tSk = performance.now();
      for (;;) {
        const a = performance.now();
        sr = it.next();
        chunks.push(performance.now() - a);
        if (sr.done) break;
      }
      const skTotalMs = performance.now() - tSk;
      const skMaxMs = Math.max(...chunks);
      const skP50Ms = [...chunks].sort((a, b) => a - b)[Math.floor(chunks.length * 0.5)];
      expect(sr.value.size).toBeGreaterThan(0);

      // 3. stempelpuffer (Queue bis 1000 Ereignisse)
      const qSize = Math.min(n, 1000);
      const sp = PUF.speicherFluechtig();
      const tErf = performance.now();
      for (let i = 0; i < qSize; i++) {
        await PUF.erfassen(sp, { art: i % 2 === 0 ? "start" : "ende", inhaber: "i1", kennung: () => `id-${i}` });
      }
      const erfMs = performance.now() - tErf;
      const tVon = performance.now();
      const evs = await PUF.ereignisseVon(sp, "i1");
      const vonMs = performance.now() - tVon;
      const tAb = performance.now();
      await PUF.abarbeiten(sp, "i1", async () => ({ status: 200, daten: { ok: true, datum: HEUTE, zeit: "06:00", markierungen: [] } }));
      const abMs = performance.now() - tAb;
      expect(evs.length).toBe(qSize);

      // 4. Monatsplan-Datenaufbereitung
      const mMP = baueMandant(n, { mitErfassung: true, mitSichtPersonen: false });
      const rBes = messen(() => Object.fromEntries(TAGE.map((d) => [d, besetzung(mMP, d)])));
      const rLage = messen(() => monatsLage(mMP, TAGE, rBes.r));
      const rTA = messen(() => teamAuslastung(mMP, YM, TAGE[0], ALLE_STANDORTE));
      const rTAs = messen(() => teamAuslastung(mSichtFrozen, YM, TAGE[0], ALLE_STANDORTE));
      expect(rLage.r.tage).toBeDefined();
      expect(rTA.r.personen).toBe(n);
      expect(rTAs.r.nichtVerfuegbar).toBe(true);

      console.log(
        `[S24-05 ${n} MA] istVerf(unfr)=${rIstVerf.ms.toFixed(1)}ms istVerf(frz)=${rIstVerfFrozen.ms.toFixed(1)}ms istZeit10d(frz)=${rIstZeit.ms.toFixed(1)}ms ` +
        `pruefHinweis=${rPruef.ms.toFixed(1)}ms vormonate12=${rVor.ms.toFixed(1)}ms | ` +
        `sk=${skTotalMs.toFixed(1)}ms (p50=${skP50Ms.toFixed(1)} max=${skMaxMs.toFixed(1)} chunks=${chunks.length} häppchen=${SCHUTZKONFLIKT_HAEPPCHEN_MS}ms) | ` +
        `stempel(q=${qSize}) erf=${erfMs.toFixed(1)}ms von=${vonMs.toFixed(1)}ms ab=${abMs.toFixed(1)}ms | ` +
        `mp bes=${rBes.ms.toFixed(1)}ms lage=${rLage.ms.toFixed(1)}ms ta=${rTA.ms.toFixed(1)}ms taSicht(frz)=${rTAs.ms.toFixed(1)}ms`,
      );

      // Großzügige, CI-feste Budgets gegen Rückfall auf O(N²)
      const faktor = n / 500;
      expect(rIstVerfFrozen.ms).toBeLessThan(30 * faktor);
      expect(rPruef.ms).toBeLessThan(60 * faktor);
      expect(rVor.ms).toBeLessThan(50 * faktor);
      expect(skP50Ms).toBeLessThan(2 * SCHUTZKONFLIKT_HAEPPCHEN_MS);
      expect(vonMs).toBeLessThan(50);
      expect(abMs).toBeLessThan(200);
      expect(rBes.ms).toBeLessThan(300 * faktor);
      expect(rTA.ms).toBeLessThan(400 * faktor);
      expect(rTAs.ms).toBeLessThan(400 * faktor);
    }, 120000);
  }
});
