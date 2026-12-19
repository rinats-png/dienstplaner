/* ==========================================================================
   W202: Oberfläche für versionierte Schichtmodell-Fassungen (A-3 P2-24 (b), Entscheidung 03.12.2026;
   docs/acc45/ABSCHLUSS-ABGLEICH.md: „Server fertig, Oberfläche fehlt“).

   Server (unverändert): schichtmodell-kern.mjs (Fassungen mit gueltigAb, Monatserster), schichtzuordnung.mjs
   pruefeFassungen (nicht rückwirkend, nicht in abgeschlossenen/freigegebenen Monaten). Die Oberfläche
     F  Hilfen: wählbare Monatsersten (nur ab morgen), Historie mit Stand, Betrieb mit Fassungen, Absage verständlich.
     V  Vorprüfung = Server (entwurfPruefen): rückwirkend, falsche Länge, gültige künftige Fassung, Entfernen.
     A  Ansicht: Historie sichtbar (Grundfassung, abgelöst/gilt/geplant), nur künftige Fassungen entfernbar.
     R  Rollen positiv/negativ wie der Server; Schalter CENTRIC_SCHICHTMODELL_PFLEGE (aus: nichts).
     E  Verdrahtung: Aktion setzt nur das Feld; Absage des Servers als Lage „schichtmodell“; keine neuen Inline-Stile.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fassungsMonate, fassungenDesModells, fassungStand, mitFassungen, fassungAbsage, entwurfPruefen, FASSUNGEN_FELD }
  from "../src/lib/schichtmodelle-pflege.js";
import { Schichtmodelle, FassungenPflege } from "../src/ansichten/schichtmodelle.jsx";
import { schichtmodellPflegeSetzen } from "../src/lib/schichtmodell-schalter.js";
import { schichtzuordnungZusammen, schichtmodellAbsageCode } from "../server/lib/schichtzuordnung.mjs";
import { darf as serverDarf } from "../server/lib/rechte.mjs";
import { istSchichtmodellCode } from "../src/speicher.js";

const HEUTE = "2026-11-20";
const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const DIENSTARTEN = [
  { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
  { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00" },
];
const betrieb = () => ({
  id: "m1", dienstarten: kopie(DIENSTARTEN), freigaben: {}, monatsabschluss: {},
  schichtmodelle: [{ id: "sm-drei", name: "Drei-Tage-Folge", tage: ["F", "S", "-"] },
    { id: "sm-zwei", name: "Zwei-Tage-Folge", tage: ["F", "-"] }],
  [FASSUNGEN_FELD]: { "sm-drei": [
    { gueltigAb: "2026-09-01", tage: ["S", "S", "-"], geaendertAm: "2026-08-01T08:00:00.000Z", geaendertVon: "p3", version: 1 },
    { gueltigAb: "2026-10-01", tage: ["F", "F", "-"], geaendertAm: "2026-09-01T08:00:00.000Z", geaendertVon: "p3", version: 1 },
    { gueltigAb: "2027-01-01", tage: ["S", "F", "-"], geaendertAm: "2026-11-01T08:00:00.000Z", geaendertVon: "p3", version: 1 },
  ] },
  personen: [{ id: "p1", name: "Anna Probe", rolle: "mitarbeiter" }, { id: "p3", name: "Leitung Probe", rolle: "leitung", bereich: "ALLE" }],
});
const sitzung = (rolle, m = betrieb()) => ({ rolle, mandant: m, person: { id: "x", rolle, bereich: "ALLE" } });
const html = (sitz) => renderToStaticMarkup(React.createElement(Schichtmodelle, { sitz, akt: {}, heuteTag: HEUTE }));
const pflege = (m = betrieb(), modellId = "sm-drei") =>
  renderToStaticMarkup(React.createElement(FassungenPflege, { m, modellId, heute: HEUTE, akt: {}, onSchliessen() {} }));

describe("F Hilfen", () => {
  it("F1 wählbar sind nur Monatserste nach heute (ein Monatserster heute ist schon rückwirkend)", () => {
    expect(fassungsMonate(HEUTE, 3)).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(fassungsMonate("2026-12-01", 2)).toEqual(["2027-01-01", "2027-02-01"]);
    expect(fassungsMonate("2026-12-31", 1)).toEqual(["2027-01-01"]);
    for (const d of fassungsMonate(HEUTE, 24)) expect(d).toMatch(/^\d{4}-\d{2}-01$/);
  });
  it("F2 Historie aufsteigend mit Stand: abgelöst, gilt, geplant", () => {
    const l = fassungenDesModells(betrieb(), "sm-drei");
    expect(l.map((f) => f.gueltigAb)).toEqual(["2026-09-01", "2026-10-01", "2027-01-01"]);
    expect(l.map((f) => fassungStand(f, l, HEUTE))).toEqual(["abgeloest", "gilt", "geplant"]);
    expect(fassungenDesModells(betrieb(), "sm-zwei")).toEqual([]);
    expect(fassungenDesModells({}, "sm-drei")).toEqual([]);
  });
  it("F3 Betrieb mit Fassungen: nur das eine Modell ändert sich; leere Liste nimmt den Eintrag weg", () => {
    const m = betrieb();
    const n = mitFassungen(m, "sm-zwei", [{ gueltigAb: "2026-12-01", tage: ["S", "-"] }]);
    expect(n[FASSUNGEN_FELD]["sm-drei"]).toBe(m[FASSUNGEN_FELD]["sm-drei"]);
    expect(n[FASSUNGEN_FELD]["sm-zwei"]).toEqual([{ gueltigAb: "2026-12-01", tage: ["S", "-"] }]);
    expect(Object.keys(mitFassungen(m, "sm-drei", [])[FASSUNGEN_FELD])).toEqual([]);
    expect(m[FASSUNGEN_FELD]["sm-drei"]).toHaveLength(3);                      // rein
    expect(mitFassungen({ id: "x" }, "sm-zwei", [])[FASSUNGEN_FELD]).toEqual({});
  });
  it("F4 Absage verständlich: Überschrift je Code (auch mit Präfix des Servers), Text des Servers bleibt", () => {
    expect(fassungAbsage({ code: "RUECKWIRKEND", text: "T" })).toEqual({ titel: "Nicht rückwirkend", text: "T" });
    expect(fassungAbsage({ code: schichtmodellAbsageCode("RUECKWIRKEND"), text: "T" }).titel).toBe("Nicht rückwirkend");
    expect(fassungAbsage({ code: "MONAT_ABGESCHLOSSEN", text: "T" }).titel).toBe("Monat abgeschlossen");
    expect(fassungAbsage({ code: "MONAT_FREIGEGEBEN", text: "T" }).titel).toBe("Plan freigegeben");
    expect(fassungAbsage({ code: "FASSUNG_LAENGE", text: "T" }).titel).toBe("Andere Zykluslänge");
    expect(fassungAbsage({ code: "DATUM", text: "T" }).titel).toBe("Nur zum Monatsersten");
    expect(fassungAbsage({ code: "XYZ", text: "T" })).toEqual({ titel: "Nicht übernommen", text: "T" });
  });
});

describe("V Vorprüfung = Server", () => {
  const neu = (liste, m = betrieb()) => entwurfPruefen(m, mitFassungen(m, "sm-drei", liste), HEUTE);
  const alt = () => betrieb()[FASSUNGEN_FELD]["sm-drei"];
  it("V1 neue Fassung zum vergangenen oder heutigen Monatsersten: RUECKWIRKEND", () => {
    const f = neu([...alt(), { gueltigAb: "2026-11-01", tage: ["S", "S", "S"] }]);
    expect(f.code).toBe("RUECKWIRKEND");
    expect(f.text).toMatch(/vergangene Tage/);
  });
  it("V2 künftige Fassung mit passender Länge: kein Befund; andere Länge: FASSUNG_LAENGE; kein Monatserster: DATUM", () => {
    expect(neu([...alt(), { gueltigAb: "2026-12-01", tage: ["S", "S", "S"] }])).toBe(null);
    expect(neu([...alt(), { gueltigAb: "2026-12-01", tage: ["S", "S"] }]).code).toBe("FASSUNG_LAENGE");
    expect(neu([...alt(), { gueltigAb: "2026-12-15", tage: ["S", "S", "S"] }]).code).toBe("DATUM");
  });
  it("V3 Entfernen: geplante Fassung ja, begonnene nein (RUECKWIRKEND); freigegebener Monat: MONAT_FREIGEGEBEN", () => {
    expect(neu(alt().filter((f) => f.gueltigAb !== "2027-01-01"))).toBe(null);
    expect(neu(alt().filter((f) => f.gueltigAb !== "2026-10-01")).code).toBe("RUECKWIRKEND");
    const m = betrieb(); m.freigaben = { "2027-01": { am: "2026-11-15T08:00:00.000Z" } };
    const f = entwurfPruefen(m, mitFassungen(m, "sm-drei", [...alt(), { gueltigAb: "2027-01-01", tage: ["F", "F", "F"] }].filter((x, i) => i !== 2)), HEUTE);
    expect(f && f.code).toBe("MONAT_FREIGEGEBEN");
  });
});

describe("A Ansicht", () => {
  beforeEach(() => { schichtmodellPflegeSetzen(true); });
  afterEach(() => { schichtmodellPflegeSetzen(false); });
  it("A1 Historie sichtbar: Grundfassung, abgelöst, gilt seit, geplant; Folge als Text", () => {
    const h = pflege();
    expect(h).toContain("Fassungen: Drei-Tage-Folge");
    expect(h).toContain("Grundfassung");
    expect(h).toContain("September 2026");
    expect(h).toContain("abgelöst");
    expect(h).toContain("gilt seit Oktober 2026");
    expect(h).toContain("geplant ab Januar 2027");
    expect(h).toContain("S F frei");
  });
  it("A2 nur die geplante Fassung lässt sich entfernen; die Auswahl bietet nur künftige Monatserste", () => {
    const h = pflege();
    expect(h).toContain('aria-label="Fassung ab Januar 2027 entfernen"');
    expect(h).not.toMatch(/aria-label="Fassung ab (September|Oktober) 2026 entfernen"/);
    const sel = (h.match(/<select\b[^>]*aria-label="Gültig ab \(Monatserster\)"[^>]*>[\s\S]*?<\/select>/) || [""])[0];
    const werte = [...sel.matchAll(/<option value="([^"]+)"/g)].map((x) => x[1]);
    expect(werte[0]).toBe("2026-12-01");
    expect(werte).not.toContain("2026-11-01");
    expect(werte).not.toContain("2027-01-01");                                 // schon belegt
    for (const w of werte) expect(w).toMatch(/^\d{4}-\d{2}-01$/);
  });
  it("A3 jedes Feld hat einen zugänglichen Namen; Knöpfe tragen Text", () => {
    const h = pflege();
    for (const f of [...h.matchAll(/<(input|select)\b[^>]*>/g)].map((x) => x[0])) {
      const id = (/\sid="([^"]+)"/.exec(f) || [])[1];
      expect(/aria-label="[^"]+"/.test(f) || (id && h.includes(`for="${id}"`)), f).toBe(true);
    }
    for (const b of [...h.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)]) expect(b[1].replace(/<[^>]+>/g, "").trim(), b[0]).not.toBe("");
  });
  it("A4 Modellliste: Knopf „Fassungen“ je Modell; Hinweis, dass Fassungen nur ab einem künftigen Monatsersten gelten", () => {
    const h = html(sitzung("leitung"));
    expect(h).toContain('aria-label="Fassungen des Schichtmodells Drei-Tage-Folge"');
    expect(h).toContain('aria-label="Fassungen des Schichtmodells Zwei-Tage-Folge"');
    expect(h).toContain("1 Fassung geplant");
  });
});

describe("R Rollen und Schalter", () => {
  afterEach(() => { schichtmodellPflegeSetzen(false); });
  it("R1 positiv: Leitung, Planung und Kundenrolle sehen die Fassungen", () => {
    schichtmodellPflegeSetzen(true);
    for (const r of ["leitung", "planer"]) expect(html(sitzung(r)), r).toContain("Fassungen des Schichtmodells");
    expect(html({ ...sitzung("leitung"), zugangRolle: "kunde" })).toContain("Fassungen des Schichtmodells");
  });
  it("R2 negativ: Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber sehen nichts", () => {
    schichtmodellPflegeSetzen(true);
    for (const r of ["mitarbeiter", "subplaner", "betriebsrat"]) expect(html(sitzung(r)), r).toBe("");
    expect(html({ ...sitzung("leitung"), rolle: "betreiber" })).toBe("");
  });
  it("R3 Schalter aus (Vorgabe): auch die Leitung sieht keine Fassungen", () => {
    schichtmodellPflegeSetzen(false);
    expect(html(sitzung("leitung"))).toBe("");
  });
  it("R4 Server: ohne Recht ist eine geschickte Fassung wirkungslos; mit Recht gestempelt (Gleichlauf mit der festen Matrix)", () => {
    const altM = betrieb();
    const neuM = mitFassungen(altM, "sm-zwei", [{ gueltigAb: "2026-12-01", tage: ["S", "-"] }]);
    for (const r of ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]) {
      const darf = (serverDarf(r, "org.edit") || serverDarf(r, "pattern.edit")) && serverDarf(r, "staff.edit");
      const e = schichtzuordnungZusammen(altM, neuM, { darf, person: "p3", jetzt: "2026-11-20T09:00:00.000Z", heute: HEUTE });
      expect(e.grund, r).toBeUndefined();
      const zwei = e.mandant[FASSUNGEN_FELD]["sm-zwei"];
      if (darf) expect(zwei[0], r).toMatchObject({ gueltigAb: "2026-12-01", tage: ["S", "-"], geaendertVon: "p3" });
      else expect(zwei, r).toBeUndefined();
      expect(darf, r).toBe(["leitung", "planer"].includes(r));
    }
  });
});

describe("E Verdrahtung", () => {
  it("E1 Aktion setzt nur das Feld der Fassungen (Wann/Wer/Version vom Server)", () => {
    expect(quelle("../src/app/aktionen/plan.js"))
      .toMatch(/setzeSchichtmodellFassungen: \(modellId, liste, text\) => mUpd\(\(m\) => mitFassungen\(m, modellId, liste\), text \|\| "Fassungen des Schichtmodells geändert"\)/);
  });
  it("E2 Absage des Servers (403 SCHICHTMODELL_<Code>) wird als Lage „schichtmodell“ erkannt — auch für Fassungen", () => {
    for (const c of ["RUECKWIRKEND", "MONAT_ABGESCHLOSSEN", "MONAT_FREIGEGEBEN", "FASSUNG_LAENGE", "DATUM", "DOPPELT"])
      expect(istSchichtmodellCode(schichtmodellAbsageCode(c)), c).toBe(true);
  });
  it("E4 v4-3b-Pin per Nachtrag: Basiseintrag der Fixture unverändert, heutiger Stand genau festgehalten", async () => {
    const { NACHTRAG_W202 } = await import("./w107-nachtrag.mjs");
    const { sha256 } = await import("./v4-radiusstufen.mjs");
    const fx = JSON.parse(quelle("./fixtures/v4-radiusstufen-basis.json"));
    expect(fx.schnitte["Plan/Dienstplan"].dateien[NACHTRAG_W202.datei].sha256).toBe(NACHTRAG_W202.basis);
    expect(sha256(quelle("../src/ansichten/schichtmodelle.jsx"))).toBe(NACHTRAG_W202.heute);
  });
  it("E3 keine neuen Inline-Stile, keine festen Farben/Radien (W109, D7)", () => {
    const q = quelle("../src/ansichten/schichtmodelle.jsx");
    expect(q.match(/style=\{\{/g)).toHaveLength(36);
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius|boxShadow/);
  });
});
