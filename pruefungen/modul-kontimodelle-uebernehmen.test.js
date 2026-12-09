/* ==========================================================================
   WP-19.12 — Kontischicht-Assistent: „Übernehmen“ als neues Schichtmodell

   src/module/kontimodelle-uebernehmen.js reicht dem Assistenten onUebernehmen. Geprüft:
   A  reine Funktionen: genau ein neues Modell, bestehende Modelle/Personen unverändert, Versatz je Gruppe
      wie kontiSchichtfolge, Fehler (Name, unbekannte Dienstart, Grenze) wie der Server.
   B  Server: derselbe Schreibweg der Schichtmodelle — Leitung und Planung schreiben, Schichtverantwortung,
      Beschäftigte und Betriebsrat nicht; kein Tag einer Person ändert sein anzuwendendes Modell (keine Rückwirkung).
   C  Oberfläche: „Übernehmen“ nur bei wirkendem Modul, Recht und angebotener Pflege; mit echter Registry
      („geplant“, Registry-Kopie) nie. Echt ist das Modul seit 2026-12-02 „vorlaeufig“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE, modulVon } from "../server/lib/branchenmodule.mjs";
import { kontiSchichtfolge } from "../server/lib/modul-kontimodelle.mjs";
import { anzuwendendesModell, MODELLE_FELD } from "../server/lib/schichtzuordnung.mjs";
import { branchenbestand, schreibeAls, vorlaeufigListe, schalterAn } from "./hilfen/branchenbetrieb.mjs";
import { KontiErgaenzung, kontiAlsSchichtmodell, gruppenVersatz, kontiName, darfKontiUebernehmen, vorlaeufigeVorgaben }
  from "../src/module/kontimodelle-uebernehmen.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";

const HEUTE = "2026-12-01";
const MODELL = { tage: ["F", "F", "-", "-"], gruppen: 2, versatzTage: 2 };
const LISTE = vorlaeufigListe("kontimodelle");
/* Der inerte Fall: Registry-Kopie mit „geplant“ (Codepfad fail-closed). */
const GEPLANT = BRANCHENMODULE.map((x) => (x.id === "kontimodelle" ? { ...x, status: "geplant" } : x));
const fester = () => 0.5;
const betrieb = (extra = {}) => {
  const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("kontimodelle") });
  Object.assign(g.mandanten[0], extra);
  return g;
};

describe("A  reine Funktionen", () => {
  it("genau ein neues Modell; bestehende Modelle und Personen unverändert", () => {
    const alt = { id: "sm-alt", name: "Bestehendes Modell", tage: ["F", "-"] };
    const m = { ...betrieb().mandanten[0], [MODELLE_FELD]: [alt] };
    const r = kontiAlsSchichtmodell(m, MODELL, "Kontischicht Test", HEUTE, fester);
    expect("fehler" in r).toBe(false);
    expect(r.liste).toHaveLength(2);
    expect(r.liste[0]).toBe(alt);
    expect(r.neu).toMatchObject({ name: "Kontischicht Test", tage: ["F", "F", "-", "-"] });
    expect(r.neu.id).not.toBe(alt.id);
    expect(Object.keys(r.neu).sort()).toEqual(["id", "name", "tage"]);
  });

  it("Fehler wie der Server: leerer Name, unbekannte Dienstart, Grenze der Modelle", () => {
    const m = betrieb().mandanten[0];
    expect(kontiAlsSchichtmodell(m, MODELL, "   ", HEUTE)).toEqual({ fehler: expect.stringMatching(/Namen/) });
    expect(kontiAlsSchichtmodell(m, { ...MODELL, tage: ["F", "Nachtdienst-Unbekannt"] }, "Kontischicht Test", HEUTE).fehler).toMatch(/Dienstart/);
    const voll = { ...m, [MODELLE_FELD]: Array.from({ length: 50 }, (_, i) => ({ id: `sm-${i}`, name: `Modell ${i}`, tage: ["F"] })) };
    expect(kontiAlsSchichtmodell(voll, MODELL, "Kontischicht Test", HEUTE).fehler).toMatch(/Höchstens 50/);
  });

  it("Versatz je Gruppe = Lage von kontiSchichtfolge am ersten Tag", () => {
    for (const mo of [MODELL, { tage: ["F", "F", "S", "S", "N", "N", "-", "-"], gruppen: 4, versatzTage: 2 }, { tage: ["F", "S", "-"], gruppen: 3, versatzTage: 1 }]) {
      const v = gruppenVersatz(mo);
      const folge = kontiSchichtfolge(mo, 1);
      expect(v.map((x) => mo.tage[x])).toEqual(folge.map((z) => z[0]));
    }
    expect(gruppenVersatz({ tage: [], gruppen: 2, versatzTage: 1 })).toEqual([]);
    expect(kontiName(MODELL)).toBe("Kontischicht 2 Gruppen, 4 Tage");
  });

  it("Recht wie der Server: (org.edit oder pattern.edit) und staff.edit", () => {
    const d = (...r) => (x) => r.includes(x);
    expect(darfKontiUebernehmen(d("pattern.edit", "staff.edit"))).toBe(true);
    expect(darfKontiUebernehmen(d("org.edit", "staff.edit"))).toBe(true);
    expect(darfKontiUebernehmen(d("pattern.edit"))).toBe(false);
    expect(darfKontiUebernehmen(d("staff.edit"))).toBe(false);
    expect(darfKontiUebernehmen(undefined)).toBe(false);
  });
});

describe("B  Server: bestehender Schreibweg, keine Rückwirkung", () => {
  const anlegen = (m) => {
    const r = kontiAlsSchichtmodell(m, MODELL, "Kontischicht Test", HEUTE, fester);
    if ("fehler" in r) throw new Error(r.fehler);
    m[MODELLE_FELD] = r.liste;
  };
  it("Leitung und Planung legen das Modell an; Schichtverantwortung, Beschäftigte, Betriebsrat nicht", () => {
    const ergebnis = {};
    for (const r of ["LT", "PL", "SV", "MA", "BR"]) {
      const x = schreibeAls(betrieb(), r, anlegen, { liste: LISTE });
      const m = x && !x.verweigert && x.mandanten ? x.mandanten[0] : null;
      ergebnis[r] = !!m && Array.isArray(m[MODELLE_FELD]) && m[MODELLE_FELD].some((y) => y.name === "Kontischicht Test");
    }
    expect(ergebnis).toEqual({ LT: true, PL: true, SV: false, MA: false, BR: false });
  });
  it("kein Tag einer Person ändert sein anzuwendendes Modell (vorher wie nachher)", () => {
    const g = betrieb();
    const x = schreibeAls(g, "LT", anlegen, { liste: LISTE });
    const neu = x.mandanten[0];
    const tage = ["2025-06-01", "2026-11-30", HEUTE, "2026-12-02", "2027-03-01"];
    for (const p of neu.personen) for (const d of tage)
      expect(anzuwendendesModell(neu, p, d), `${p.id} ${d}`).toEqual(anzuwendendesModell(g.mandanten[0], g.mandanten[0].personen.find((q) => q.id === p.id), d));
    expect(neu.personen.every((p) => !Object.prototype.hasOwnProperty.call(p, "schichtmodellZuordnungen"))).toBe(true);
    expect(neu.zyklus).toEqual(g.mandanten[0].zyklus);
    expect(neu.einheiten).toEqual(g.mandanten[0].einheiten);
  });
});

describe("C  Oberfläche", () => {
  const akt = { setzeSchichtmodelle: () => {} };
  const darfAlles = (x) => ["org.edit", "pattern.edit", "staff.edit"].includes(x);
  const k = (darf = darfAlles) => ({ m: betrieb().mandanten[0], heute: HEUTE, darf, akt });
  const knopf = /Als Schichtfolge übernehmen/;
  it("mit Recht, wirkendem Modul (Prüfmodus) und angebotener Pflege: Übernehmen sichtbar", () => {
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k(), dienstarten: {}, pflegeAn: true, liste: LISTE }))).toMatch(knopf);
  });
  it("echte Registry (vorlaeufig), Modul an: Übernehmen sichtbar; Betrieb ohne Schalter oder ohne Paket: nur rechnen", () => {
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k(), dienstarten: {}, pflegeAn: true }))).toMatch(knopf);
    const aus = branchenbestand({ pakete: ["industrie"], branchenmodule: {} }).mandanten[0];
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: { ...k(), m: aus }, dienstarten: {}, pflegeAn: true }))).not.toMatch(knopf);
    const ohnePaket = branchenbestand({ pakete: [], branchenmodule: schalterAn("kontimodelle") }).mandanten[0];
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: { ...k(), m: ohnePaket }, dienstarten: {}, pflegeAn: true }))).not.toMatch(knopf);
  });
  it("ohne Recht, ohne Pflege, ohne Aktion oder mit Registry-Kopie „geplant“: nur rechnen", () => {
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k((x) => x === "pattern.edit"), dienstarten: {}, pflegeAn: true, liste: LISTE }))).not.toMatch(knopf);
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k(), dienstarten: {}, pflegeAn: false, liste: LISTE }))).not.toMatch(knopf);
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: { ...k(), akt: {} }, dienstarten: {}, pflegeAn: true, liste: LISTE }))).not.toMatch(knopf);
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k(), dienstarten: {}, pflegeAn: true, liste: GEPLANT }))).not.toMatch(knopf);
    expect(renderToStaticMarkup(h(KontiErgaenzung, { k: k(), dienstarten: {}, pflegeAn: true, liste: GEPLANT }))).toMatch(/Kontischichtmodell/);
  });
  it("keine Erfolgsmeldung vor der Serverantwort (Review #726): „wird gespeichert“, nie „angelegt“", () => {
    const q = readFileSync(new URL("../src/module/kontimodelle-uebernehmen.js", import.meta.url), "utf8");
    const meldungen = [...q.matchAll(/setMeldung\(\{ art: "ok", text: `([^`]*)`/g)].map((x) => x[1]);
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toMatch(/wird gespeichert/);
    expect(meldungen[0]).not.toMatch(/angelegt/);
  });
  it("eingehängt über MODUL_OBERFLAECHEN; Registry „vorlaeufig“ (Live-Aktivierung 2026-12-02)", () => {
    const e = MODUL_OBERFLAECHEN.find((x) => x.modul === "kontimodelle");
    expect(renderToStaticMarkup(e.ansicht(k()))).toMatch(/Kontischichtmodell/);
    expect(modulVon("kontimodelle", BRANCHENMODULE).status).toBe("vorlaeufig");
    expect(modulVon("kontimodelle", BRANCHENMODULE).abnahme).toMatchObject({ datum: "2026-12-02" });
  });
});

describe("D  K2 c: vorläufige Vorgaben sind gekennzeichnet", () => {
  const mitParameter = (parameter) => ({ einstellungen: { branchenmodule: { kontimodelle: { an: true, parameter } } } });
  const zeige = (m) => renderToStaticMarkup(h(KontiErgaenzung, { k: { m, darf: () => false }, dienstarten: {}, pflegeAn: false, liste: LISTE }));
  it("ohne eigene Werte beide, mit einem eigenen nur der andere, mit beiden kein Vorbehalt", () => {
    expect(zeige(betrieb().mandanten[0])).toMatch(/Vorläufige Vorgabe[^<]*40 Stunden je Woche und 8 Stunden je Freischicht/);
    const einer = zeige(mitParameter({ sollWochenstunden: 38.5 }));
    expect(einer).toMatch(/Vorläufige Vorgabe[^<]*: 8 Stunden je Freischicht/);
    expect(einer).not.toMatch(/Stunden je Woche/);
    expect(zeige(mitParameter({ sollWochenstunden: 40, stundenJeFreischicht: 8 }))).not.toMatch(/Vorläufige Vorgabe/);
  });
  it("ein ungültiger gespeicherter Wert gilt als nicht eingetragen", () => {
    expect(vorlaeufigeVorgaben(mitParameter({ sollWochenstunden: 99, stundenJeFreischicht: 8 }), { sollWochenstunden: 40, stundenJeFreischicht: 8 }))
      .toMatch(/40 Stunden je Woche/);
  });
});
