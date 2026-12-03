/* ==========================================================================
   E-6 — Akzeptanzprüfung: vier Pakete, zwölf Module, freischaltbar im Testbetrieb

   Betreiberentscheidung E-6 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md):
   alle zwölf Module technisch vollständig, für autorisierte Testbetriebe
   freischaltbar und nutzbar; Freischaltung getrennt von der Buchung; keine
   automatische Buchung. Bestandsaufnahme: docs/acc45/E6-MODULSTAND.md.

   Geprüft wird je Modul der Weg, den ein Testbetrieb geht:
     1. Der Betreiber setzt den Pilot (Grund Pflicht) und bucht das Paket —
        ohne Pilot weist die Serverregel das Zubuchen ab (Zustand < 5).
     2. Die Leitung schaltet das Modul über den Serverschreibweg ein (bei
        Mitbestimmung mit Grundlage); die Planung kann es nicht.
     3. Das Modul wirkt (modulAktiv), Abhängigkeiten im Paket greifen.
     4. Es gibt eine Oberfläche, jedes Datenfeld steht in Positivkatalog-
        Ordnung (Personen-/Sachfeld) und in RECHTEMATRIX.md.
     5. Nichts wird berechnet, nichts automatisch gebucht.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE, modulAktiv, modulVon, pruefeModulStatus, statusWirksam } from "../server/lib/branchenmodule.mjs";
import { PAKET_MERKMALE, paketZustand, paketBuchbar, paketZubuchenErlaubt, paketfelderGeprueft, paketFuerNeubuchung,
  SELBSTSTART_BUCHT_PAKET, pilotAktiv, PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";
import { preisFuer, STUFEN } from "../src/stufen.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";

const PAKETE = ["sicherheit", "pflege", "klinik", "industrie"];
const ERWARTET = {
  sicherheit: ["posten", "wachbuch", "objektbericht"],
  pflege: ["bereichsplan", "pflegequal"],
  klinik: ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation"],
  industrie: ["anlagen", "maschinenqual", "kontimodelle"],
};
const HEUTE = "2026-12-03";
const PILOT = { pilot: { seit: HEUTE, von: "Betreiber (synthetisch)", grund: "Autorisierter Testbetrieb E-6 (synthetisch)" } };
const kopie = (x) => JSON.parse(JSON.stringify(x));
const matrix = readFileSync(new URL("../RECHTEMATRIX.md", import.meta.url), "utf8");

/** Schalter „an“ für die Module eines Pakets, wie die Leitung sie übermittelt (Mitbestimmung mit Grundlage). */
const schalterFuer = (ids) => Object.fromEntries(ids.map((id) => [id, { an: true,
  ...(modulVon(id).mitbestimmung ? { mitbestimmung: { bestaetigt: true, grundlage: "Betriebsvereinbarung (synthetisch)" } } : {}) }]));

describe("E-6 Umfang: vier Pakete, zwölf Module, jedes Modul genau einem Paket zugeordnet", () => {
  it("die Registry-Module je Paket sind genau die erwarteten und stehen in PAKET_MERKMALE", () => {
    for (const p of PAKETE) {
      expect(BRANCHENMODULE.filter((x) => x.pakete.includes(p)).map((x) => x.id), p).toEqual(ERWARTET[p]);
      for (const id of ERWARTET[p]) expect(PAKET_MERKMALE[p], `${p}/${id}`).toContain(modulVon(id).merkmal);
    }
    expect(BRANCHENMODULE).toHaveLength(12);
  });
  it("jedes Modul hat einen wirksamen Status und keinen Statusbefund", () => {
    for (const x of BRANCHENMODULE) expect(statusWirksam(x.status), x.id).toBe(true);
    expect(pruefeModulStatus()).toEqual([]);
  });
});

describe("E-6 Freischaltung getrennt von der Buchung", () => {
  it("ohne Betreiberfreigabe ist kein Paket buchbar (Zustand < 5), aber jedes ist technisch fertig (Zustand 3)", () => {
    expect(PAKET_FREIGABEN).toEqual({});
    for (const p of PAKETE) {
      expect(paketZustand(p), p).toBe(3);
      expect(paketBuchbar(p), p).toBe(false);
    }
  });
  it("Zubuchen geht nur im Pilot; der Betreiber-Schreibweg nimmt das Paket ohne Pilot nicht an", () => {
    for (const p of PAKETE) {
      expect(paketZubuchenErlaubt(p, false), p).toBe(false);
      expect(paketZubuchenErlaubt(p, true), p).toBe(true);
      const ohne = paketfelderGeprueft({ id: "m1", pakete: [p] }, { id: "m1", pakete: [] }, HEUTE);
      expect(ohne.pakete, `${p} ohne Pilot`).toEqual([]);
      const mit = paketfelderGeprueft({ id: "m1", pakete: [p], preisgestaltung: kopie(PILOT) }, { id: "m1", pakete: [] }, HEUTE);
      expect(mit.pakete, `${p} im Pilot`).toEqual([p]);
      expect(pilotAktiv(mit)).toBe(true);
    }
  });
  it("ein Pilot ohne Grund zählt nicht", () => {
    const m = paketfelderGeprueft({ id: "m1", pakete: ["sicherheit"], preisgestaltung: { pilot: { seit: HEUTE, von: "B", grund: " " } } },
      { id: "m1", pakete: [] }, HEUTE);
    expect(m.pakete).toEqual([]);
  });
  it("nichts wird automatisch gebucht, nichts im Pilot berechnet", () => {
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    for (const p of PAKETE) expect(paketFuerNeubuchung(p), p).toBeNull();
    const ent = STUFEN.find((s) => s.id === "enterprise");
    expect(preisFuer(ent, 1, [10], PAKETE, undefined, undefined, true).summePakete).toBe(0);
    expect(preisFuer(ent, 1, [10], PAKETE).summePakete).toBe(0);         // Zustand 3: auch ohne Pilot nie berechnet
  });
});

describe("E-6 je Modul: Leitung schaltet im Testbetrieb ein, das Modul wirkt", () => {
  for (const p of PAKETE) {
    it(`${p}: Leitung schaltet alle Module ein → alle wirken; Planung kann nicht schalten`, () => {
      const g = branchenbestand({ pakete: [p] });
      g.mandanten[0].preisgestaltung = kopie(PILOT);
      const r = schreibeAls(g, "LT", (m) => { m.einstellungen.branchenmodule = schalterFuer(ERWARTET[p]); });
      expect(r.verweigert, "Leitung").toBeFalsy();
      expect(r.grund, "Leitung").toBeFalsy();
      for (const id of ERWARTET[p]) expect(modulAktiv(r.mandanten[0], id), `${p}/${id}`).toBe(true);
      /* Mitbestimmung: Zeit und Person setzt der Server. */
      for (const id of ERWARTET[p].filter((x) => modulVon(x).mitbestimmung)) {
        const e = r.mandanten[0].einstellungen.branchenmodule[id];
        expect(e.mitbestimmung.bestaetigtAm, id).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(e.mitbestimmung.bestaetigtVon, id).toBe("l1");
      }
      const pl = schreibeAls(g, "PL", (m) => { m.einstellungen.branchenmodule = schalterFuer(ERWARTET[p]); });
      const plAn = !pl.verweigert && !pl.grund && ERWARTET[p].some((id) => modulAktiv(pl.mandanten[0], id));
      expect(plAn, "Planung schaltet nicht").toBe(false);
    });
  }
  it("ein Modul ohne gebuchtes Paket wirkt nicht, auch eingeschaltet", () => {
    const g = branchenbestand({ pakete: ["pflege"], branchenmodule: { kontimodelle: { an: true } } });
    expect(modulAktiv(g.mandanten[0], "kontimodelle")).toBe(false);
  });
  it("Abhängigkeiten im Paket: Objektbericht braucht Posten, Maschinenqualifikation braucht Anlagen", () => {
    const sch = schalterFuer(["objektbericht", "maschinenqual"]);
    const b = { ...branchenbestand({ pakete: ["sicherheit", "industrie"], branchenmodule: sch }).mandanten[0] };
    b.einstellungen.branchenmodule.objektbericht.mitbestimmung = { grundlage: "BV", bestaetigtAm: "2026-12-01T00:00:00.000Z", bestaetigtVon: "l1" };
    expect(modulAktiv(b, "objektbericht")).toBe(false);
    expect(modulAktiv(b, "maschinenqual")).toBe(false);
    b.einstellungen.branchenmodule.posten = { an: true };
    b.einstellungen.branchenmodule.anlagen = { an: true };
    expect(modulAktiv(b, "objektbericht")).toBe(true);
    expect(modulAktiv(b, "maschinenqual")).toBe(true);
  });
});

describe("E-6 je Modul: Oberfläche, Datenfelder, Rechte", () => {
  it("jedes Modul hat mindestens eine Oberfläche", () => {
    for (const x of BRANCHENMODULE) expect(MODUL_OBERFLAECHEN.some((o) => o.modul === x.id), x.id).toBe(true);
  });
  it("jedes Datenfeld ist Personen- oder Sachfeld und steht in RECHTEMATRIX.md", () => {
    for (const x of BRANCHENMODULE) for (const f of x.datenfelder) {
      expect(x.personenfelder.includes(f) !== x.sachfelder.includes(f), `${x.id}/${f} genau eine Liste`).toBe(true);
      expect(matrix.includes(`\`${f}\``), `${x.id}/${f} in RECHTEMATRIX.md`).toBe(true);
    }
  });
  it("jedes Modul mit Datenfeldern hat den Ausnahmeweg (Art. 16/17) und ein Wertschema je Personenfeld", () => {
    for (const x of BRANCHENMODULE.filter((y) => y.datenfelder.length)) {
      expect(x.ausnahmeUi, x.id).toBe(true);
      for (const f of x.personenfelder) expect(typeof (x.berichtigungsWerte || {})[f], `${x.id}/${f}`).toBe("function");
    }
  });
});
