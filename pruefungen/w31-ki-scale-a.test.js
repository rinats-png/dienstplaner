/* ==========================================================================
   W31-01 — KI-Skalierung Welle A (54-F5, 54-F6, 54-F18 auf 2.000 MA)

   Prüft ohne Änderung an limits.mjs, FAKTEN_MAX, EINGABE_GRENZEN oder
   Gateway-Nutzlastgrößen:
   - F5 (Nachrichten-Werkstatt): 1.200–2.000 MA ok, empfaenger === 200 mit
     gekuerzt: true, 0 Betriebspersonen im Gateway-Paket, Laufzeitbudget,
     2.001 MA fail-closed (KI_EINGABE).
   - F6 (Fragen an Daten): 1.200–2.000 MA ok (stundenkonto, qualifikation_ablauf,
     frei_am_tag), zeilen <= 100 mit gekuerzt: true, 0 Personen im Gateway-Paket,
     Laufzeitbudget (< 500 ms), 2.001 MA fail-closed (KI_EINGABE).
   - F18 (Plan-Gutachten): eigene Konstante GUTACHTEN_PERSONEN = 2000
     (entkoppelt von ERKLAERER_PERSONEN = 400), 1.200–2.000 MA ok,
     saubere Degradation auf nichtGeprueft bei Probe- und Verteilungsbudget
     (nie falsch-positiv „ok“/„eingehalten“), 0 Personen im Dispatcher-Paket,
     2.001 MA fail-closed (KI_EINGABE / null / []).
   - Harte Nicht-Änderungs-Garantien (Regression).
   ========================================================================== */
import { performance } from "node:perf_hooks";
import { describe, it, expect, vi } from "vitest";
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
import { ERKLAERER_PERSONEN } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { FAKTEN_MAX } from "../server/lib/intelligence/faktenpaket.mjs";
import { EINGABE_GRENZEN } from "../server/lib/intelligence/gateway/limits.mjs";

vi.setConfig({ testTimeout: 30000 });

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
const YM = "2026-11";
const RAUM = "raum-scale-a";
const SITZUNG = { rolle: "leitung", person: "p0", bestand: RAUM, betrieb: 0 };
const KENN = { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false };

const VORNAMEN = ["Anna", "Ben", "Clara", "David", "Elena", "Felix", "Greta", "Hans", "Ida", "Jonas", "Klara", "Lukas", "Marie", "Noah", "Olga", "Paul", "Jürgen", "Bärbel", "Günther", "René"];
const NACHNAMEN = ["Müller", "Schmidt", "Schäfer", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Groß", "Böhm"];

function betriebErstellen(n, { fSoll = 100, mitVerteilung = 1, dicht = false } = {}) {
  const personen = [];
  const abweichungen = {};
  const abwesenheiten = [];
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    const vorname = `${VORNAMEN[i % VORNAMEN.length]}${i}`;
    const nachname = `${NACHNAMEN[((i / 20) | 0) % NACHNAMEN.length]}${i}`;
    personen.push({
      id,
      vorname,
      nachname,
      rolle: i === 0 ? "leitung" : "mitarbeiter",
      bereich: `e${i % 10}`,
      wochenstunden: 38.5,
      imSchichtdienst: true,
      eintritt: "2020-01-01",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e${i % 10}` }],
      qualifikationen: ["pfk", "eh"],
      qualNachweise: [
        { qualId: "pfk", ablauf: i % 5 === 0 ? "2026-11-15" : "2028-06-01" },
        { qualId: "eh", ablauf: i % 7 === 0 ? "2026-10-01" : "2028-01-01" },
      ],
      email: `user${i}@example.invalid`,
      telefon: `0421${String(100000 + i)}`,
      personalnummer: `PN${String(10000 + i)}`,
    });
    if (i % 10 === 0 && !dicht) {
      abwesenheiten.push({ id: `ab${i}`, personId: id, art: "urlaub", von: "2026-11-03", bis: "2026-11-07" });
    }
    if (dicht) {
      if (i < fSoll) {
        for (let d = 1; d <= 30; d++) abweichungen[`${id}|${YM}-${String(d).padStart(2, "0")}`] = "F";
      }
    } else {
      for (let d = 1; d <= 30; d += 2) {
        if ((d + i) % 3 === 0) abweichungen[`${id}|${YM}-${String(d).padStart(2, "0")}`] = d % 4 === 0 ? "N" : "F";
      }
    }
  }
  const dienstarten = dicht
    ? [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: fSoll, fr: fSoll, sa: fSoll, so: fSoll } }]
    : [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 50, fr: 50, sa: 50, so: 50 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 10, fr: 10, sa: 10, so: 10 } },
    ];
  return {
    id: "m-scale",
    name: "Skalierungsbetrieb Nord",
    planVeroeffentlichtBis: "2026-12-31",
    dienstarten,
    personen,
    abweichungen,
    abwesenheiten,
    einspruenge: [],
    qualifikationen: [
      { id: "pfk", name: "Pflegefachkraft", gueltigMonate: 24 },
      { id: "eh", name: "Erste Hilfe", gueltigMonate: 24 },
    ],
    einheiten: Array.from({ length: 10 }, (_, k) => ({ id: `e${k}`, name: `Station ${k}` })),
    einstellungen: { ruhezeit: 11, maxFolge: 7 },
    vorgaben: Array.from({ length: mitVerteilung }, (_, k) => ({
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

const bestandVon = (m) => ({ mandanten: [m] });

async function fehlerCode(promise) {
  try {
    await promise;
    return null;
  } catch (err) {
    return err && err.code ? err.code : String(err);
  }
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

describe("W31-01 Harte Nicht-Änderungs-Garantien", () => {
  it("lässt Gateway-/Fakten-/Antwort-Obergrenzen und ERKLAERER_PERSONEN unverändert", () => {
    expect(EINGABE_GRENZEN).toEqual({ klein: 20000, mittel: 60000, gross: 150000 });
    expect(FAKTEN_MAX).toBe(500);
    expect(F5_GRENZEN.empfaenger).toBe(200);
    expect(F5_GRENZEN.personen).toBe(3000); /* W32-S1 hebt F5_GRENZEN.personen auf 3000 (>= 2.500 MA + Headroom) */
    expect(FRAGEN_GRENZEN.zeilen).toBe(100);
    expect(FRAGEN_GRENZEN.urlaubTage).toBe(62);
    expect(FRAGEN_GRENZEN.dienstTage).toBe(14);
    expect(FRAGEN_GRENZEN.personen).toBe(3000); /* W32-S1 hebt FRAGEN_GRENZEN.personen auf 3000 */
    expect(GUTACHTEN_PERSONEN).toBe(3000); /* W32-S1 hebt GUTACHTEN_PERSONEN auf 3000 */
    expect(ERKLAERER_PERSONEN).toBe(3000); /* W32-S1 hebt ERKLAERER_PERSONEN auf 3000; gutachten.mjs bleibt über GUTACHTEN_PERSONEN entkoppelt. */
    expect(GUTACHTEN_PROBE_AUFWAND).toBe(40000);
    expect(GUTACHTEN_VERTEILUNG_AUFWAND).toBe(1000000);
  });
});

describe("W31-01 54-F5 Nachrichten-Werkstatt bis 2.000 MA", () => {
  for (const n of [1200, 2000]) {
    it(`verarbeitet ${n} MA mit empfaenger === 200, gekuerzt: true und 0 Personen im Gateway-Paket`, async () => {
      const m = betriebErstellen(n);
      const gesendet = [];
      const gateway = {
        ausfuehren: vi.fn(async (_sitzung, anfrage) => {
          gesendet.push(anfrage);
          return { status: "fertig", ergebnis: { text: "Guten Tag, der Dienstplan fuer {Monat} ist veroeffentlicht. Bitte pruefen Sie Ihre Dienste." }, kennzeichnung: KENN };
        }),
      };

      const t0 = performance.now();
      const r = await nachrichtenEntwurf({
        sitzung: SITZUNG,
        anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: YM },
        heute: HEUTE,
        ladeBestand: async () => bestandVon(m),
        schalter: AN,
        funktionenFreigegeben: ["F5"],
        gateway,
      });
      const dauerMs = performance.now() - t0;

      expect(r.status).toBe("ok");
      expect(r.empfaenger).toHaveLength(200);
      expect(r.gekuerzt).toBe(true);
      expect(gateway.ausfuehren).toHaveBeenCalledTimes(1);
      keinePersonenImPaket(gesendet[0], m.personen);
      expect(dauerMs).toBeLessThan(1000);
    });
  }

  it("lehnt 3.001 MA fail-closed mit KI_EINGABE ab", async () => {
    const m = betriebErstellen(3001);
    const code = await fehlerCode(nachrichtenEntwurf({
      sitzung: SITZUNG,
      anfrage: { vorlage: "dienstplan_veroeffentlicht", monat: YM },
      heute: HEUTE,
      ladeBestand: async () => bestandVon(m),
      schalter: AN,
      funktionenFreigegeben: ["F5"],
    }));
    expect(code).toBe("KI_EINGABE");
  });
});

describe("W31-01 54-F6 Fragen an Daten bis 2.000 MA", () => {
  for (const n of [1200, 2000]) {
    it(`beantwortet stundenkonto für ${n} MA mit <= 100 Zeilen, gekuerzt: true und 0 Personen im Gateway-Paket`, async () => {
      const m = betriebErstellen(n);
      const gesendet = [];
      const gateway = {
        ausfuehren: vi.fn(async (_sitzung, anfrage) => {
          gesendet.push(anfrage);
          return { status: "fertig", ergebnis: { text: "Die Monatsuebersicht liegt vor." }, kennzeichnung: KENN };
        }),
      };

      const t0 = performance.now();
      const r = await frageAnDaten({
        sitzung: SITZUNG,
        frage: "Wie ist das Stundenkonto im November?",
        heute: HEUTE,
        ladeBestand: async () => bestandVon(m),
        schalter: AN,
        funktionenFreigegeben: ["F6"],
        gateway,
      });
      const dauerMs = performance.now() - t0;

      expect(r.status).toBe("ok");
      expect(r.abfrage.id).toBe("stundenkonto");
      expect(r.antwort.personen).toHaveLength(100);
      expect(r.antwort.gekuerzt).toBe(true);
      expect(gateway.ausfuehren).toHaveBeenCalledTimes(1);
      expect(gesendet[0].eingabe.fremdtext).toEqual(["Frage: Wie ist das Stundenkonto im November?"]);
      keinePersonenImPaket(gesendet[0], m.personen);
      if (n === 1200) expect(dauerMs).toBeLessThan(1500);
    });

    it(`beantwortet qualifikation_ablauf für ${n} MA schnell mit <= 100 Zeilen und gekuerzt: true`, async () => {
      const m = betriebErstellen(n);
      const t0 = performance.now();
      const r = await frageAnDaten({
        sitzung: SITZUNG,
        frage: "Welche Nachweise laufen bald ab?",
        heute: HEUTE,
        ladeBestand: async () => bestandVon(m),
        schalter: AN,
        funktionenFreigegeben: ["F6"],
      });
      const dauerMs = performance.now() - t0;

      expect(r.status).toBe("ok");
      expect(r.abfrage.id).toBe("qualifikation_ablauf");
      expect(r.antwort.eintraege).toHaveLength(100);
      expect(r.antwort.gekuerzt).toBe(true);
      expect(dauerMs).toBeLessThan(500);
    });
  }

  it("beantwortet frei_am_tag für 2.000 MA mit <= 100 Zeilen und gekuerzt: true", async () => {
    const m = betriebErstellen(2000);
    const r = await frageAnDaten({
      sitzung: SITZUNG,
      frage: "Wer ist am 05.11.2026 frei?",
      heute: HEUTE,
      ladeBestand: async () => bestandVon(m),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
      ausgeschlossenAm: () => [],
    });
    expect(r.status).toBe("ok");
    expect(r.antwort.personen).toHaveLength(100);
    expect(r.antwort.gekuerzt).toBe(true);
    expect(r.antwort.anzahl).toBeGreaterThan(100);
  });

  it("lehnt 3.001 MA fail-closed mit KI_EINGABE ab", async () => {
    const m = betriebErstellen(3001);
    const code = await fehlerCode(frageAnDaten({
      sitzung: SITZUNG,
      frage: "Welche Nachweise laufen bald ab?",
      heute: HEUTE,
      ladeBestand: async () => bestandVon(m),
      schalter: AN,
      funktionenFreigegeben: ["F6"],
    }));
    expect(code).toBe("KI_EINGABE");
  });
});

describe("W31-01 54-F18 Plan-Gutachten bis 2.000 MA", () => {
  for (const n of [1200, 2000]) {
    it(`begutachtet ${n} MA ohne Personen im Dispatcher-Paket`, async () => {
      const m = betriebErstellen(n);
      const gesendet = [];
      const dispatcher = {
        status: () => ({ bereit: true }),
        ausfuehren: vi.fn(async (req) => {
          gesendet.push(req);
          return {
            ok: true,
            modus: "gemini_gateway",
            ergebnis: {
              status: "fertig",
              ergebnis: { text: "Zusammenfassung des Monatsplans ohne Personenbezug." },
              kennzeichnung: KENN,
            },
          };
        }),
      };

      const r = await begutachten({
        sitzung: SITZUNG,
        anfrage: { ym: YM },
        heute: HEUTE,
        ladeBestand: async () => bestandVon(m),
        freigegeben: true,
        dispatcher,
      });

      expect(r.funktion).toBe("F18");
      expect(r.ym).toBe(YM);
      expect(dispatcher.ausfuehren).toHaveBeenCalledTimes(1);
      keinePersonenImPaket(gesendet[0].anfrage, m.personen);
      expect(Object.keys(gesendet[0].anfrage.eingabe)).toEqual(["zeitraum"]);

      const fakten = gutachtenKennzahlenGeprueft(m, YM, HEUTE);
      expect(Array.isArray(fakten)).toBe(true);
      expect(fakten.length).toBeLessThanOrEqual(20);
      keinePersonenImPaket(fakten, m.personen);
      expect(gutachtenFaktenquelle(HEUTE)({ funktion: "F18", sicht: m, zeitraum: { von: `${YM}-01`, bis: `${YM}-30` } })).toEqual(fakten);
    });
  }

  it("degradiert Belastbarkeitsprobe bei 2.000 MA sauber auf nichtGeprueft (nie falsch-positiv ok)", () => {
    const m = betriebErstellen(2000, { fSoll: 100, mitVerteilung: 0, dicht: true });
    const g = gutachtenText(m, YM, GUTACHTEN_PROBE_AUFWAND);
    expect(g.probe.geprueft).toBe(20);
    expect(g.probe.nichtGeprueft).toBe(10);
    expect(g.eng.join(" ")).toContain("unvollständig");
    expect(g.gut.join(" ")).not.toContain("Für jeden geprüften Dienst");
  });

  it("degradiert Verteilungsvorgaben oberhalb GUTACHTEN_VERTEILUNG_AUFWAND sauber (nie falsch-positiv eingehalten)", () => {
    const m = betriebErstellen(2000, { mitVerteilung: 20 });
    const g = gutachtenText(m, YM, GUTACHTEN_PROBE_AUFWAND);
    const beleg = g.belege.find((b) => b.id === "beleg-verteilung");
    expect(beleg).toBeDefined();
    expect(beleg.nichtGeprueft).toBe(true);
    expect(beleg.eingehalten).toBe(0);
    expect(beleg.nichtBewertbar).toBe(20);
    expect(g.gut.join(" ")).not.toContain("eingehalten");
    expect(g.eng.join(" ")).toContain("zählt nicht als eingehalten");
  });

  it("lehnt 3.001 MA fail-closed ab (KI_EINGABE / null / [])", async () => {
    const m = betriebErstellen(3001);
    const code = await fehlerCode(begutachten({
      sitzung: SITZUNG,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => bestandVon(m),
      freigegeben: true,
    }));
    expect(code).toBe("KI_EINGABE");
    expect(gutachtenKennzahlenGeprueft(m, YM, HEUTE)).toBeNull();
    expect(gutachtenFaktenquelle(HEUTE)({ funktion: "F18", sicht: m, zeitraum: { von: `${YM}-01`, bis: `${YM}-30` } })).toEqual([]);
  });
});
