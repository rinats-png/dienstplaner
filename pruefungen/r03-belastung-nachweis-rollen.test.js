/* ==========================================================================
   R-03: Rollenabhängige Sichtbarkeit und Darstellung von „Belastung“ und
   „Leistungsnachweis“.
     1. Navigation: beide Ansichten verlangen `plan.edit.unit`
        (LT, PL, SV ja; MA, BR, KD nein — MA erhält keine Übergaben).
     2. Belastung: Leitung und Planung sehen alle Personen nach Belastung
        geordnet; die Schichtverantwortung (ohne plan.edit.all) sieht und
        rechnet nur Personen des eigenen Bereichs, alphabetisch nach Name
        (analog P1-A in verteilung.jsx).
     3. Leistungsnachweis: die Schichtverantwortung sieht im Einheits-Dropdown
        nur die eigene Einheit und startet mit dieser (auch wenn sie nicht an
        erster Stelle in m.einheiten steht).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { NAV_KUNDE, ansichtErlaubt } from "../src/app/navigation.js";
import { readFileSync } from "node:fs";
import { belastungsBildFuerSitz, ermuedung, schichtlage } from "../src/lib/belastung.js";
import { kontoPrognose } from "../src/lib/fachlogik.js";
import { ISTDATEN_TEXT } from "../src/istdaten.js";
import { Belastung } from "../src/ansichten/belastung.jsx";
import { Auftraggeberbericht } from "../src/ansichten/auftraggeberbericht.jsx";
import { addDays } from "../src/regelwerk.js";

const HEUTE = "2026-11-18";
const akt = new Proxy({}, { get: () => () => undefined });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
});
afterAll(() => { vi.useRealTimers(); });

function sitzFuer(g, rolle) {
  const m = bestandFuerRolle(g, SITZUNGEN[rolle]).mandanten[0];
  return {
    rolle: "kunde",
    zugangRolle: SITZUNGEN[rolle].rolle,
    person: m.personen.find((p) => p.id === SITZUNGEN[rolle].person),
    mandant: m,
  };
}

function testBestand() {
  const g = branchenbestand();
  const m = g.mandanten[0];
  /* e2 bewusst vor e1, damit der Leistungsnachweis-Startwert geprüft wird. */
  m.einheiten = [
    { id: "e2", name: "Bereich Süd", versatzTage: 0 },
    { id: "e1", name: "Bereich Nord", versatzTage: 0 },
  ];
  m.dienstarten = [
    { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 },
    { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
  ];
  const basis = (id, vorname, nachname, rolle, einheit) => ({
    id, vorname, nachname, rolle, bereich: einheit, status: "aktiv",
    imSchichtdienst: true, eintritt: "2020-01-01", wochenstunden: 40,
    qualifikationen: [], zugehoerigkeit: einheit ? [{ ab: "2020-01-01", einheitId: einheit }] : [],
  });
  m.personen = [
    basis("l1", "Lena", "Leitung", "leitung", "ALLE"),
    basis("k1", "Klara", "Kunde", "kunde", "ALLE"),
    basis("p1", "Paul", "Planer", "planer", "ALLE"),
    /* SV in e1: Alfred (Albrecht) hat 0 Nachtdienste, Zora (Ziege) hat 14 Nachtdienste → Belastung != Alphabet. */
    basis("s1", "Sven", "Schicht", "subplaner", "e1"),
    basis("a1", "Alfred", "Albrecht", "mitarbeiter", "e1"),
    basis("z1", "Zora", "Ziege", "mitarbeiter", "e1"),
    basis("f1", "Frieda", "Fremd", "mitarbeiter", "e2"),
    basis("u1", "Udo", "Ohneeinheit", "mitarbeiter", null),
    basis("b1", "Bernd", "Betriebsrat", "betriebsrat", "ALLE"),
  ];
  m.abweichungen = {};
  for (let i = 0; i < 14; i++) {
    const d = addDays(HEUTE, -i);
    m.abweichungen[`z1|${d}`] = "N";
    m.abweichungen[`a1|${d}`] = "F";
    m.abweichungen[`f1|${d}`] = "N";
  }
  return g;
}

describe("R-03: Sichtbarkeit Belastung und Leistungsnachweis", () => {
  it("beide Einträge verlangen plan.edit.unit", () => {
    expect(NAV_KUNDE.find(([id]) => id === "belastung")[2]).toBe("plan.edit.unit");
    expect(NAV_KUNDE.find(([id]) => id === "nachweis")[2]).toBe("plan.edit.unit");
  });

  it.each([
    ["LT", true],
    ["PL", true],
    ["SV", true],
    ["MA", false],
    ["BR", false],
    ["KD", false],
  ])("Rolle %s: Belastung und Leistungsnachweis = %s", (rolle, soll) => {
    const sitz = sitzFuer(testBestand(), rolle);
    const sichtbar = new Set(NAV_KUNDE.filter(([, , r]) => ansichtErlaubt(sitz, r)).map(([id]) => id));
    expect(sichtbar.has("belastung"), `${rolle} belastung`).toBe(soll);
    expect(sichtbar.has("nachweis"), `${rolle} nachweis`).toBe(soll);
  });
});

describe("R-03: Belastung — Bereichsfilter und alphabetische Sortierung für SV", () => {
  it("LT und PL sehen alle Einheiten nach Belastung geordnet", () => {
    const g = testBestand();
    for (const r of ["LT", "PL"]) {
      const bild = belastungsBildFuerSitz(sitzFuer(g, r), 28);
      const ids = bild.map((x) => x.person.id);
      expect(ids, r).toContain("f1");
      expect(ids, r).toContain("a1");
      expect(ids, r).toContain("z1");
      expect(ids.indexOf("z1"), `${r}: Zora vor Alfred nach Belastung`).toBeLessThan(ids.indexOf("a1"));
      const html = renderToStaticMarkup(h(Belastung, { sitz: sitzFuer(g, r), akt, gehZu: () => {} }));
      expect(html).toContain('aria-label="Personen, nach Belastung geordnet"');
      expect(html).toContain("Verteilung im Betrieb");
    }
  });

  it("SV (Serversicht) sieht nur eigenen Bereich, alphabetisch nach Name", () => {
    const sitz = sitzFuer(testBestand(), "SV");
    const bild = belastungsBildFuerSitz(sitz, 28);
    const ids = bild.map((x) => x.person.id);
    expect(ids).toEqual(["a1", "s1", "z1"]);
    expect(ids).not.toContain("f1"); // kollision-ok: Personen-ID-Array, exakter Elementvergleich
    expect(ids).not.toContain("u1"); // kollision-ok: Personen-ID-Array, exakter Elementvergleich
    const html = renderToStaticMarkup(h(Belastung, { sitz, akt, gehZu: () => {} }));
    expect(html).toContain('aria-label="Personen deines Bereichs, nach Namen geordnet"');
    expect(html).toContain("Verteilung im Bereich");
    expect(html).not.toContain("Frieda Fremd");
    expect(html).not.toContain("Udo Ohneeinheit");
    expect(html.indexOf("Alfred Albrecht")).toBeLessThan(html.indexOf("Zora Ziege"));
  });

  it("SV (lokaler Bestand ohne sichtbereich) schließt fremde und einheitslose Personen aus", () => {
    const m = testBestand().mandanten[0];
    const sitz = { rolle: "kunde", zugangRolle: "subplaner", person: m.personen.find((p) => p.id === "s1"), mandant: m };
    const ids = belastungsBildFuerSitz(sitz, 28).map((x) => x.person.id);
    expect(ids).toEqual(["a1", "s1", "z1"]);
  });
});

describe("R-03: Leistungsnachweis — Einheitsauswahl für SV", () => {
  it("LT und PL sehen alle Einheiten im Dropdown", () => {
    const g = testBestand();
    for (const r of ["LT", "PL"]) {
      const html = renderToStaticMarkup(h(Auftraggeberbericht, { sitz: sitzFuer(g, r), akt }));
      expect(html, r).toContain('<option value="e2"');
      expect(html, r).toContain('<option value="e1"');
    }
  });

  it("SV sieht nur die eigene Einheit e1 und startet damit, obwohl e2 zuerst steht", () => {
    const html = renderToStaticMarkup(h(Auftraggeberbericht, { sitz: sitzFuer(testBestand(), "SV"), akt }));
    expect(html).toContain('<option value="e1"');
    expect(html).not.toContain('<option value="e2"');
    expect(html).toContain("Bereich Nord");
    expect(html).not.toContain("Bereich Süd");
    expect(html).toContain("Dienste aus Bereich Nord");
  });

  it("SV ohne erlaubte Einheit rendert ohne Absturz", () => {
    const m = testBestand().mandanten[0];
    m.einheiten = [{ id: "e2", name: "Bereich Süd", versatzTage: 0 }];
    const sitz = { rolle: "kunde", zugangRolle: "subplaner", person: m.personen.find((p) => p.id === "s1"), mandant: m };
    const html = renderToStaticMarkup(h(Auftraggeberbericht, { sitz, akt }));
    expect(html).toContain("Leistungsnachweis");
    expect(html).not.toContain('<option value="e2"');
  });
});

describe("Stundenkonto-Ausgleichsgrenze (ausgleichGrenze) und fehlendes Konto in ermuedung", () => {
  function mandantMitKonto(sollKonto, ausgleichGrenze, extraEinst = {}, extraMandant = {}) {
    const gBasis = testBestand();
    const mBasis = gBasis.mandanten[0];
    const pBasis = mBasis.personen.find((x) => x.id === "a1");
    const aktuellesKonto = kontoPrognose(mBasis, pBasis, HEUTE.slice(0, 7));
    expect(aktuellesKonto).not.toBeNull();
    /* Frischen Mandanten nach Berechnung bauen, damit der Memo-Cache von kontoPrognose nicht den alten Stand hält. */
    const g = testBestand();
    const m = g.mandanten[0];
    m.einstellungen = { ...m.einstellungen, ...extraEinst };
    if (ausgleichGrenze !== undefined) m.einstellungen.ausgleichGrenze = ausgleichGrenze;
    Object.assign(m, extraMandant);
    const p = m.personen.find((x) => x.id === "a1");
    p.stundenuebertrag = (p.stundenuebertrag || 0) + (sollKonto - aktuellesKonto);
    return { m, p };
  }

  it("wertet ausgleichGrenze: 20 vs. 60 korrekt aus (fällt nicht still auf 40 zurück)", () => {
    const { m: m20, p: p20 } = mandantMitKonto(25, 20, { ausgleichsgrenze: 999 });
    const { m: m60, p: p60 } = mandantMitKonto(25, 60, { ausgleichsgrenze: 10 });
    const { m: mStd, p: pStd } = mandantMitKonto(25, undefined);

    const e20 = ermuedung(m20, p20.id, 28);
    const e60 = ermuedung(m60, p60.id, 28);
    const eStd = ermuedung(mStd, pStd.id, 28);

    // 25 / 20 = 1.25 -> volle 15 Punkte; 25 / 60 = 0.42 -> 0 Punkte; Fallback 40 -> 25 / 40 = 0.625 -> 4 Punkte.
    expect(e20.gruende.find((x) => x.was === "Stundenkonto im Plus")?.punkte).toBe(15);
    expect(e60.gruende.find((x) => x.was === "Stundenkonto im Plus")).toBeUndefined();
    expect(eStd.gruende.find((x) => x.was === "Stundenkonto im Plus")?.punkte).toBe(4);
    expect(e20.punkte).toBeGreaterThan(eStd.punkte);
    expect(eStd.punkte).toBeGreaterThan(e60.punkte);
  });

  it("behandelt konto === null in belastung.js ohne Absturz und nennt fehlende Ist-Daten", () => {
    const g = testBestand();
    const m = g.mandanten[0];
    m.einstellungen = { ...m.einstellungen, ausgleichGrenze: 20 };
    m.sichtIstDaten = { umfang: "eigene", person: "z1" };
    const eNull = ermuedung(m, "a1", 28);
    expect(eNull.konto).toBe("–");
    expect(eNull.gruende).toContainEqual({
      was: "Stundenkonto nicht berücksichtigt",
      wert: ISTDATEN_TEXT,
      punkte: 0,
    });
    expect(eNull.gruende.find((x) => x.was === "Stundenkonto im Plus")).toBeUndefined();
  });

  it("hält ermuedung in src/pruefung.jsx bei kontoGrenzen(m).warn und konto === null paritätisch", () => {
    const pruef = readFileSync(new URL("../src/pruefung.jsx", import.meta.url), "utf8");
    const start = pruef.indexOf("function ermuedung(m, personId, tage)");
    const ende = pruef.indexOf("function ermuedungsBild(m, tage)", start);
    expect(start).toBeGreaterThan(-1);
    expect(ende).toBeGreaterThan(start);
    const block = pruef.slice(start, ende);
    expect(block).toContain("const grenze = kontoGrenzen(m).warn;");
    expect(block).not.toContain("ausgleichsgrenze");
    expect(block).toContain("konto === null ? 0 : Math.max(0, konto) / grenze");
    expect(block).toContain('was: "Stundenkonto nicht berücksichtigt"');
    expect(block).toContain("konto: n1Ist(konto)");
  });

  it("schichtlage erkennt geteilten Dienst mit Nacht-/Spätabschnitt als nacht", () => {
    expect(schichtlage({ start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "19:30", ende: "23:30" } })).toBe("nacht");
    expect(schichtlage({ start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "17:00", ende: "22:30" } })).toBe("nacht");
    expect(schichtlage({ start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "20:00", ende: "02:00" } })).toBe("nacht");
    expect(schichtlage({ start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "14:00", ende: "18:00" } })).toBe("frueh");
  });
});
