/* ==========================================================================
   P2027-W3 — PARITÄT, ENTERPRISE-KOMBI & CACHE-SICHERHEIT

   Prüft die Performance-Optimierungen in:
     - server/lib/monatssoll.mjs       (sollMonat Exaktpfad folge/werktage)
     - server/lib/engine/plan.mjs      (istTag, istStunden, nachtTageImJahr)
     - server/lib/regelwerk.mjs        (dauerAm Memoisierung)
     - server/lib/isteinfrieren.mjs    (nachtAnteilAm Memoisierung)
     - server/lib/fachpruefung.mjs     (nachweisStand/qualGueltig ohne Kopien)
     - server/lib/modul-posten.mjs     (postenBesetzung Fast-Path, Index-Caches)
     - server/lib/modul-funktionsdienst.mjs (Index-Caches)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { sollMonat, sollZeitraum, sollTag, vertragsstundenMonat } from "../server/lib/monatssoll.mjs";
import { personTag, sollStunden, istStunden, stundenkonto, nachtTageImJahr } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { dauerAm, pad, dim_ } from "../server/lib/regelwerk.mjs";
import { nachtAnteilAm } from "../server/lib/isteinfrieren.mjs";
import { postenPlanIndex, postenBefunde, postenBesetzung } from "../server/lib/modul-posten.mjs";
import { funktionsdienstIndex, funktionsBefunde } from "../server/lib/modul-funktionsdienst.mjs";
import { qualGueltig } from "../server/lib/fachpruefung.mjs";
import { bauePostenBestand, baueFunktionsdienstBestand, kanonischJson, sha256 } from "../werkzeug/perf-referenz/letzte4-module-bench.mjs";

const sha12 = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 12);
const aktivModul = (ids) => BRANCHENMODULE.map((x) => (ids.includes(x.id) ? { ...x, status: "vorlaeufig" } : x));

function baueTestBetrieb(n, { mitZugehoerigkeit = true, feiertagsregel = undefined } = {}) {
  const nE = Math.max(1, Math.ceil(n / 25));
  const einheiten = Array.from({ length: nE }, (_, i) => ({
    id: `e${i + 1}`,
    name: `Einheit ${i + 1}`,
    land: i % 2 === 0 ? "NW" : "BY",
    versatz: i % 7,
  }));
  const dienstarten = [
    { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
    { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
    { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ];
  const personen = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    vorname: `V${i + 1}`,
    nachname: `N${i + 1}`,
    ...(mitZugehoerigkeit ? { zugehoerigkeit: [{ einheitId: `e${(i % nE) + 1}`, ab: "2026-01-01" }] } : {}),
    wochenstunden: i % 5 === 0 ? 30 : 38.5,
    eintritt: i === 2 ? "2026-04-15" : "2026-01-01",
    ...(i === 3 ? { austritt: "2026-09-10" } : {}),
    ...(i === 4 ? { unterbrechungen: [{ von: "2026-05-01", ab: "2026-05-20" }] } : {}),
    ...(i === 5 ? { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] } } : {}),
    ...(i === 6 ? { teilzeit: { aktiv: true, modus: "quote" } } : {}),
    qualifikationen: ["q1"],
    stdUebertrag: (i % 7) - 3,
  }));
  return {
    id: `p2027-w3-${n}`,
    name: "Testbetrieb",
    anker: "2026-01-01",
    zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
    einheiten,
    dienstarten,
    qualifikationen: [{ id: "q1", name: "Qual 1", kurz: "Q1" }],
    personen,
    abweichungen: { "p1|2026-12-03": "N", "p2|2026-06-15": "-" },
    abwesenheiten: [{ id: "ab1", personId: "p1", art: "urlaub", von: "2026-08-03", bis: "2026-08-07" }],
    einstellungen: {
      sollWochenstunden: 38.5,
      kontobeginn: "2026-01-01",
      ...(feiertagsregel ? { feiertagsregel } : {}),
    },
  };
}

describe("P2027-W3: monatssoll Exaktpfad-Parität", () => {
  it.each([
    ["Standard (folge)", true, undefined],
    ["Standard (werktage)", false, undefined],
    ["Feiertagsregel soll-bleibt", true, { diensttag: "soll-bleibt", freierTag: "keine" }],
    ["Feiertagsregel minderung", true, { diensttag: "soll-entfaellt", freierTag: "minderung" }],
  ])("sollMonat entspricht Tag-für-Tag sollTag (%s)", (_label, mitZug, regel) => {
    const m = baueTestBetrieb(12, { mitZugehoerigkeit: mitZug, feiertagsregel: regel });
    for (const p of m.personen) {
      for (let mo = 1; mo <= 12; mo++) {
        const ym = `2026-${pad(mo)}`;
        const n = dim_(2026, mo - 1);
        let wt = 0;
        let sonst = 0;
        for (let d = 1; d <= n; d++) {
          const t = sollTag(m, p, `${ym}-${pad(d)}`);
          if (t.grundlage === "werktage") {
            if (t.arbeitstag && !t.feiertag) wt += 1;
          } else {
            sonst += t.stunden;
          }
        }
        const erwartet = Math.round(((p.wochenstunden / 5) * wt + sonst) * 100) / 100;
        expect(sollMonat(m, p, ym)).toBe(erwartet);
        expect(sollZeitraum(m, p, `${ym}-01`, `${ym}-${pad(n)}`)).toBe(erwartet);
      }
    }
  });

  it("vertragsstundenMonat liefert konsistente Werte mit und ohne zugehoerigkeit", () => {
    const m = baueTestBetrieb(4);
    m.personen[0].zugehoerigkeit = [
      { einheitId: "e1", ab: "2026-01-01" },
      { einheitId: "e2", ab: "2026-01-15" },
    ];
    expect(vertragsstundenMonat(m, m.personen[0], "2026-01")).toBeGreaterThan(0);
    expect(vertragsstundenMonat(m, m.personen[1], "2026-12")).toBeGreaterThan(0);
  });
});

describe("P2027-W3: dauerAm & nachtAnteilAm Zeitumstellung (DST)", () => {
  it("liefert exakte Dauer und Nachtstunden an Umstellungsnächten 2026", () => {
    const nacht = { id: "N", start: "22:00", ende: "06:00", pause: 30 };
    expect(dauerAm("2026-03-28", nacht)).toBe(6.5);
    expect(dauerAm("2026-03-28", nacht)).toBe(6.5); // Cache-Hit
    expect(dauerAm("2026-10-24", nacht)).toBe(8.5);
    expect(dauerAm("2026-06-15", nacht)).toBe(7.5);
    expect(nachtAnteilAm("2026-03-28", nacht, {})).toBe(6);
    expect(nachtAnteilAm("2026-03-28", nacht, {})).toBe(6); // Cache-Hit
    expect(nachtAnteilAm("2026-10-24", nacht, {})).toBe(8);
    expect(nachtAnteilAm("2026-06-15", nacht, {})).toBe(7);
    expect(nachtAnteilAm("2026-06-15", nacht, { nachtVon: "22:00", nachtBis: "06:00" })).toBe(8);
  });
});

describe("P2027-W3: nachtTageImJahr & personTag Cache-Sicherheit", () => {
  it("nachtTageImJahr stimmt mit und ohne abwVonPerson (inkl. Wechsel & Teilzeit)", () => {
    const m = baueTestBetrieb(10);
    for (const p of m.personen) {
      const abwMap = new Map();
      for (const [k, v] of Object.entries(m.abweichungen)) {
        const sep = k.lastIndexOf("|");
        if (k.slice(0, sep) === p.id) abwMap.set(k.slice(sep + 1), v);
      }
      const ohne = nachtTageImJahr(m, p, 2026);
      const mit = nachtTageImJahr(m, p, 2026, Infinity, abwMap);
      expect(mit).toBe(ohne);
    }
  });

  it("personTag reagiert korrekt auf In-Place-Mutationen an m.abweichungen", () => {
    const m = baueTestBetrieb(2);
    const p = m.personen[0];
    const d = "2026-12-10";
    const vor = personTag(m, p, d);
    m.abweichungen[`${p.id}|${d}`] = "N";
    const nach = personTag(m, p, d);
    expect(nach.dienstId).toBe("N");
    expect(nach.abweichung).toBe("N");
    expect(vor.abweichung).not.toBe("N");
  });

  it("jahres-Aggregation bleibt konsistent für 500 MA (kein NaN/Abweichung)", () => {
    const m = baueTestBetrieb(500);
    mitTagesdatum("2026-12-19", () => {
      let sollSum = 0;
      let istSum = 0;
      let ktoSum = 0;
      for (const p of m.personen) {
        for (let mo = 1; mo <= 12; mo++) {
          const ym = `2026-${pad(mo)}`;
          sollSum += sollStunden(m, p, ym) || 0;
          istSum += istStunden(m, p, ym).gesamt || 0;
        }
        ktoSum += stundenkonto(m, p, "2026-12") || 0;
      }
      expect(Number.isFinite(sollSum)).toBe(true);
      expect(Number.isFinite(istSum)).toBe(true);
      expect(Number.isFinite(ktoSum)).toBe(true);
      const summen = { s: Math.round(sollSum * 100), i: Math.round(istSum * 100), k: Math.round(ktoSum * 10) };
      expect(summen).toEqual({ s: 92610830, i: 97590300, k: 419516 });
      expect(sha12(summen)).toBe("41dc8fd766bf");
    });
  });
});

describe("P2027-W3: Module posten & funktionsdienst (Index-Parität & Custom-Hook)", () => {
  it("postenPlanIndex bewahrt benutzerdefiniertes auswerten() ohne Cache-Bypass", () => {
    const module = aktivModul(["posten"]);
    const { mandant, personen, dienstarten } = bauePostenBestand(12, 2);
    const idx = postenPlanIndex(mandant);
    let calls = 0;
    const spy = (r, k) => { calls += 1; return pruefeRegel(r, k); };
    const mit = [];
    const ohne = [];
    for (const p of personen.slice(0, 6)) {
      mit.push(postenBefunde(mandant, dienstarten[0], "2026-12-01", p, personen, { auswerten: spy, qualGueltig, heute: "2026-12-01", module, index: idx }));
      ohne.push(postenBefunde(mandant, dienstarten[0], "2026-12-01", p, personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module }));
    }
    expect(calls).toBeGreaterThan(0);
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("postenBesetzung Fast-Path (ohne Wechsel) stimmt exakt mit Duplikaten", () => {
    const m = {
      dienstarten: [{ id: "F", start: "06:00", ende: "14:00" }],
      postenPlan: { "a|2026-12-01": "p1", "b|2026-12-01": "p1" },
    };
    const r = postenBesetzung(m, "2026-12-01", m.dienstarten[0], [{ id: "a" }, { id: "b" }, { id: "a" }]);
    expect(r.nachPosten.get("p1")).toEqual({ ist: ["a", "b"], min: 2, alle: ["a", "b"], einzeln: false, abschnitte: [] });
  });

  it("funktionsdienstIndex bewahrt benutzerdefiniertes auswerten() ohne Cache-Bypass", () => {
    const module = aktivModul(["funktionsdienst", "bereitschaftsdienst"]);
    const { mandant, personen, dienstarten } = baueFunktionsdienstBestand(12, 2);
    const idx = funktionsdienstIndex(mandant);
    let calls = 0;
    const spy = (r, k) => { calls += 1; return pruefeRegel(r, k); };
    const mit = [];
    const ohne = [];
    for (const p of personen.slice(0, 6)) {
      mit.push(funktionsBefunde(mandant, dienstarten[0], "2026-12-01", p, personen, { auswerten: spy, qualGueltig, heute: "2026-12-01", module, index: idx }));
      ohne.push(funktionsBefunde(mandant, dienstarten[0], "2026-12-01", p, personen, { auswerten: pruefeRegel, qualGueltig, heute: "2026-12-01", module }));
    }
    expect(calls).toBeGreaterThan(0);
    expect(sha256(kanonischJson(mit))).toBe(sha256(kanonischJson(ohne)));
  });

  it("Enterprise-Kombi (alle 12 Branchenmodule aktiv @ 500 MA) läuft stabil", () => {
    const m = baueTestBetrieb(500);
    /* Betreiberauftrag #49: fehlende Folgengrenzen lösen fail-closed Warnbefunde aus; gültige Kombi setzt beide explizit. */
    m.einstellungen.maxFolge = 6;
    m.einstellungen.maxNachtFolge = 4;
    m.pakete = ["sicherheit", "pflege", "klinik", "produktion"];
    m.einstellungen.branchenmodule = {
      posten: { an: true },
      wachbuch: { an: true },
      objektbericht: { an: true },
      bereichsplan: { an: true },
      pflegequal: { an: true },
      bereitschaftsdienst: { an: true },
      geteilterdienst: { an: true },
      funktionsdienst: { an: true },
      rotation: { an: true },
      anlagen: { an: true },
      maschinenqual: { an: true },
      kontimodelle: { an: true },
    };
    const bef = mitTagesdatum("2026-12-19", () => pruefen(m, "2026-12-10", "2026-12-10"));
    expect(bef.map((b) => b.art)).toEqual(["besetzung", "besetzung"]);
    expect(bef.every((b) => b.datum === "2026-12-10")).toBe(true);
  });
});
