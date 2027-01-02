/* ==========================================================================
   E-6 — Akzeptanzprüfung: vier Pakete, zwölf Module, freischaltbar im Testbetrieb

   Betreiberentscheidung E-6 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md):
   alle zwölf Module technisch vollständig, für autorisierte Testbetriebe
   freischaltbar und nutzbar; Freischaltung getrennt von der Buchung; keine
   automatische Buchung. Bestandsaufnahme: docs/acc45/E6-MODULSTAND.md.

   Rauchschritte über die echten Handler (PUT/GET /api/bestand, Betreiberweg): pruefungen/modul-e6-schreibweg.test.js.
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
import { preisFuer, STUFEN, stufenFuer } from "../src/stufen.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";

const PAKETE = ["sicherheit", "pflege", "klinik", "industrie"];
const ERWARTET = {
  sicherheit: ["posten", "wachbuch", "objektbericht"],
  pflege: ["bereichsplan", "pflegequal"],
  /* W54 (P-4, bestätigt 04.12.2026 09:00 Nr. 4): Klinik enthält Pflege — die zwei Pflegemodule gehören auch zur Klinik
     (dasselbe Modul, kein zweites). Nur sie stehen in zwei Paketen. */
  klinik: ["bereichsplan", "pflegequal", "bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation"],
  industrie: ["anlagen", "maschinenqual", "kontimodelle"],
};
const HEUTE = "2026-12-03";
const PILOT = { pilot: { seit: HEUTE, von: "Betreiber (synthetisch)", grund: "Autorisierter Testbetrieb E-6 (synthetisch)" } };
const kopie = (x) => JSON.parse(JSON.stringify(x));
const matrix = readFileSync(new URL("../RECHTEMATRIX.md", import.meta.url), "utf8");

/** Schalter „an“ für die Module eines Pakets, wie die Leitung sie übermittelt (Mitbestimmung mit Grundlage). */
const schalterFuer = (ids) => Object.fromEntries(ids.map((id) => [id, { an: true,
  ...(modulVon(id).mitbestimmung ? { mitbestimmung: { bestaetigt: true, grundlage: "Betriebsvereinbarung (synthetisch)" } } : {}) }]));

describe("E-6 Umfang: vier Pakete, zwölf Module, jedes Modul seinem Paket zugeordnet (W54: Pflegemodule auch in Klinik)", () => {
  it("die Registry-Module je Paket sind genau die erwarteten und stehen in PAKET_MERKMALE", () => {
    for (const p of PAKETE) {
      expect(BRANCHENMODULE.filter((x) => x.pakete.includes(p)).map((x) => x.id), p).toEqual(ERWARTET[p]);
      for (const id of ERWARTET[p]) expect(PAKET_MERKMALE[p], `${p}/${id}`).toContain(modulVon(id).merkmal);
    }
    expect(BRANCHENMODULE).toHaveLength(16);
    for (const id of ["ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"]) {
      expect(paketZustand(id), `${id} Z5`).toBe(5);
      expect(paketBuchbar(id), `${id} buchbar`).toBe(true);
    }
  });
  it("jedes Modul hat einen wirksamen Status und keinen Statusbefund", () => {
    for (const x of BRANCHENMODULE) expect(statusWirksam(x.status), x.id).toBe(true);
    expect(pruefeModulStatus()).toEqual([]);
  });
});

describe("E-6 Freischaltung getrennt von der Buchung", () => {
  it("alle 4 Branchenpakete auf Zustand 5 seit 2026-12-19; bei Gegenprobe {} kein Paket buchbar", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    for (const p of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(paketZustand(p), p).toBe(5);
      expect(paketBuchbar(p), p).toBe(true);
      expect(paketZustand(p, BRANCHENMODULE, {}), `${p} bei {}`).toBe(3);
      expect(paketBuchbar(p, BRANCHENMODULE, {}), `${p} buchbar bei {}`).toBe(false);
    }
  });
  it("Zubuchen bei Zustand 5 (alle 4 Pakete) auch ohne Pilot; bei Gegenprobe {} nur im Pilot", () => {
    for (const p of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(paketZubuchenErlaubt(p, false), p).toBe(true);
      expect(paketZubuchenErlaubt(p, true), p).toBe(true);
      expect(paketZubuchenErlaubt(p, false, BRANCHENMODULE, {}), `${p} bei {}`).toBe(false);
      expect(paketZubuchenErlaubt(p, true, BRANCHENMODULE, {}), `${p} Pilot bei {}`).toBe(true);
      const mit = paketfelderGeprueft({ id: "m1", pakete: [p], preisgestaltung: kopie(PILOT) }, { id: "m1", pakete: [] }, HEUTE);
      expect(mit.pakete, `${p} im Pilot`).toEqual([p]);
      expect(pilotAktiv(mit)).toBe(true);
    }
  });
  it("ein Pilot ohne Grund zählt nicht", () => {
    const m = paketfelderGeprueft({ id: "m1", pakete: ["sicherheit"], preisgestaltung: { pilot: { seit: HEUTE, von: "B", grund: " " } } },
      { id: "m1", pakete: [] }, HEUTE);
    expect(pilotAktiv(m)).toBe(false);
    expect(paketZubuchenErlaubt("sicherheit", false, BRANCHENMODULE, {})).toBe(false);
    expect(m.pakete).toEqual(["sicherheit"]);
  });
  it("nichts wird automatisch gebucht, nichts im Pilot berechnet (bei {} auch ohne Pilot 0 €)", () => {
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    for (const p of PAKETE) expect(paketFuerNeubuchung(p), p).toBeNull();
    const ent = stufenFuer("2026-12-19").find((s) => s.id === "enterprise");
    expect(preisFuer(ent, 1, [10], PAKETE, undefined, undefined, true).summePakete).toBe(0);
    expect(preisFuer(ent, 1, [10], ["sicherheit", "klinik"]).summePakete).toBe(0);
    expect(preisFuer(ent, 1, [10], ["sicherheit", "klinik", "industrie"]).summePakete).toBe(59);
    expect(preisFuer(ent, 1, [10], PAKETE, BRANCHENMODULE, {}).summePakete).toBe(0);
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
      /* W13: Planung schaltet — Schalter ausdrücklich unverändert (verweigert oder gespeicherter Stand gleich). */
      const vorher = kopie(g.mandanten[0].einstellungen.branchenmodule ?? null);
      const pl = schreibeAls(g, "PL", (m) => { m.einstellungen.branchenmodule = schalterFuer(ERWARTET[p]); });
      const plStand = pl.verweigert || pl.grund ? vorher : kopie(pl.mandanten[0].einstellungen.branchenmodule ?? null);
      expect(plStand, "Planung: Schalter unverändert").toEqual(vorher);
      for (const id of ERWARTET[p]) expect(pl.mandanten ? modulAktiv(pl.mandanten[0], id) : false, `${id} Planung`).toBe(false);
      /* W13: Leitung und Planung setzen weder pakete noch Pilot. */
      for (const wer of ["LT", "PL"]) {
        const ohnePilot = branchenbestand({ pakete: [] });
        const r2 = schreibeAls(ohnePilot, wer, (m) => { m.pakete = [p]; m.preisgestaltung = kopie(PILOT); });
        const m2 = r2.mandanten ? r2.mandanten[0] : ohnePilot.mandanten[0];
        expect(m2.pakete, `${wer} pakete`).toEqual([]);
        expect(pilotAktiv(m2), `${wer} pilot`).toBe(false);
      }
      /* W13: Mitbestimmung fehlt — verweigert, Schalter unverändert. */
      for (const id of ERWARTET[p].filter((x) => modulVon(x).mitbestimmung)) {
        const r3 = schreibeAls(g, "LT", (m) => { m.einstellungen.branchenmodule = { [id]: { an: true } }; });
        expect(Boolean(r3.verweigert || r3.grund), `${id} ohne Grundlage verweigert`).toBe(true);
      }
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
