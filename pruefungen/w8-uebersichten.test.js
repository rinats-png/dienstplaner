/* ==========================================================================
   W8 DESIGNUMSETZUNG — Übersichten nach der Designreferenz (design/referenz/ansichten)

     29 Prüfung (Gesamtbild-Ring, Ausgleichszeitraum-Halbkreis, Befunde, Untergrenzen-Raster, Belastung je Person)
     30 Untergrenzen (Verhältniskacheln je Schicht, Wochenraster, „Was gilt“)
     11 Bereitschaft (Kennzahlreihe, Tageskarten mit „Person einteilen“, Vorschlag)
     12 Selbstplanung (Runde mit Ring, offene Wochenenddienste, „Eingetragen“)
     Diagramme: Lenkzeit je Tag (31), Ausfälle je Woche (33)

   Geprüft wird, was gerechnet und was gerendert wird:
     - keine erfundene Zahl: jede Angabe folgt aus der Fachlogik (pruefen, ausgleichPruefen, besetzung,
       wochenStundenGeplant, ppugvZeilen, bereitschaftsplan, selbstplanLage, pruefeWoche, belastbarkeit);
     - wo die Grundlage fehlt, steht „nicht erfasst“/„nicht bewertbar“, nie 0 oder „eingehalten“;
     - Handlungen nur mit Recht (Person einteilen, Vorschlag, Runde schließen);
     - die Ansichten binden die Übersichten ein (Verdrahtung in der Ansicht selbst).

   Uhr: fest auf 2026-11-04 (vi.useFakeTimers). Kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, D, U, R, FZ;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  D = await import("../src/komponenten/uebersichten-daten.js");
  U = await import("../src/komponenten/uebersichten.jsx");
  R = await import("../src/regelwerk.js");
  FZ = await import("../src/fahrzeit.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const nordwacht = () => F.demobestand().mandanten.find((m) => m.id === "m-nordwacht");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });

describe("Hilfen", () => {
  it("ISO-Kalenderwoche und Kürzel", () => {
    expect(D.isoKw("2026-10-12")).toBe(42);
    expect(D.isoKw("2026-01-01")).toBe(1);
    expect(D.isoKw("2027-01-03")).toBe(53);
    expect(D.kuerzelVon({ vorname: "Miriam", nachname: "Berger" })).toBe("MB");
    expect(D.kuerzelVon({})).toBe("?");
  });
});

describe("29 Prüfung: Übersicht", () => {
  it("Gesamtbild: Dienste aus dem Plan, Befunde aus pruefen", () => {
    const m = nordwacht();
    const von = "2026-11-01", bis = "2026-11-30";
    const bef = F.pruefen(m, von, bis);
    const g = D.pruefGesamtbild(m, bef, von, bis);
    let dienste = 0;
    const mitBefund = new Set(bef.filter((b) => b.personId).map((b) => `${b.personId}|${b.datum}`));
    let betroffen = 0;
    for (let d = von; d <= bis; d = R.addDays(d, 1))
      for (const p of F.aktive(m, d)) if (F.personTag(m, p, d).dienstId) { dienste++; if (mitBefund.has(`${p.id}|${d}`)) betroffen++; }
    expect(g.dienste).toBe(dienste);
    expect(g.ohneBefund).toBe(dienste - betroffen);
    expect(g.quote).toBe(dienste ? Math.floor(((dienste - betroffen) / dienste) * 100) : null);
    expect(g.verstoesse).toBe(bef.filter((b) => b.schwere === "danger").length);
    expect(g.hinweise).toBe(bef.filter((b) => b.schwere !== "danger").length);
    /* Ohne Dienst kein Prozentwert — „100 %“ ohne Grundlage wäre erfunden. */
    expect(D.pruefGesamtbild({ ...m, personen: [] }, [], von, bis).quote).toBeNull();
  });

  it("Ausgleichszeitraum im Team: aus ausgleichPruefen, ohne Ist-Daten nicht bewertbar", () => {
    const m = nordwacht();
    const bis = "2026-11-30";
    const a = D.ausgleichTeam(m, bis);
    const werte = F.aktive(m, bis).map((p) => F.ausgleichPruefen(m, p, bis)).filter((e) => !e.nichtVerfuegbar).map((e) => e.durchschnitt);
    expect(a.anzahl).toBe(werte.length);
    expect(a.hoechst).toBe(Math.max(...werte));
    expect(a.niedrigst).toBe(Math.min(...werte));
    expect(a.mittel).toBeCloseTo(werte.reduce((x, y) => x + y, 0) / werte.length, 5);
    expect(a.grenze).toBe(R.DURCHSCHNITT_TAG);
    expect(a.spielraum).toBeCloseTo(R.DURCHSCHNITT_TAG - a.hoechst, 5);
    expect(D.ausgleichTeam({ ...m, sichtIstDaten: { umfang: "keine" } }, bis)).toBeNull();
  });

  it("Untergrenzen-Raster: Mindestbesetzung je Dienst und Tag aus besetzung", () => {
    const m = nordwacht();
    const r = D.besetzungRaster(m, "2026-11-02");
    expect(r.kw).toBe(45);
    expect(r.tage).toHaveLength(7);
    expect(r.zeilen.length).toBeGreaterThan(0);
    for (const z of r.zeilen) {
      expect(z.da.form).not.toBe("ruf");
      z.zellen.forEach((c, i) => {
        const b = F.besetzung(m, r.tage[i])[z.da.id];
        expect(c.soll).toBe(b.soll);
        expect(c.anzahl).toBe(b.anzahl);
        expect(c.urteil).toBe(b.soll === 0 ? "frei" : b.anzahl >= b.soll ? "ok" : "fehlt");
      });
    }
  });

  it("Belastung je Person: Ø geplante Wochenstunden aus wochenStundenGeplant", () => {
    const m = nordwacht();
    const l = D.belastungJePerson(m, "2026-11-01", "2026-11-30", 7);
    expect(l.length).toBeLessThanOrEqual(7);
    expect(l.length).toBeGreaterThan(0);
    for (let i = 1; i < l.length; i++) expect(l[i - 1].schnitt).toBeGreaterThanOrEqual(l[i].schnitt);
    const p = l[0].person;
    const montage = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"];
    const erwartet = montage.reduce((a, mo) => a + F.wochenStundenGeplant(m, p, mo), 0) / montage.length;
    expect(l[0].schnitt).toBeCloseTo(erwartet, 5);
    expect(l[0].kuerzel).toBe(D.kuerzelVon(p));
  });

  it("gerendert: Ring, Halbkreis, Befunde, Raster und Säulen; Zahlen wie gerechnet", () => {
    const m = nordwacht();
    const sitz = sitzVon(m, "leitung");
    const von = "2026-11-01", bis = "2026-11-30";
    const befunde = F.befundeFuer(sitz, F.pruefen(m, von, bis));
    const html = renderToStaticMarkup(h(U.PruefUebersicht, { sitz, befunde, von, bis, oeffneTag: () => {} }));
    const g = D.pruefGesamtbild(m, befunde, von, bis);
    expect(html).toContain('aria-label="Gesamtbild"');
    expect(html).toContain(`${g.quote} %`);
    expect(html).toContain(`${g.ohneBefund} von ${g.dienste} Diensten`);
    expect(html).toContain('aria-label="Ausgleichszeitraum"');
    expect(html).toContain('aria-label="Befunde"');
    expect(html).toContain('aria-label="Untergrenzen"');
    expect(html).toContain('aria-label="Belastung je Person"');
    expect(html).toContain('class="uv-ring"');
    expect(html).toContain('class="uv-halb"');
    const t = text(h("div", { dangerouslySetInnerHTML: { __html: html } }));
    expect(t).toContain(`Alle ${befunde.length} Befunde`);
  });

  it("ohne Ist-Daten: Halbkreis „nicht bewertbar“ statt einer Zahl", () => {
    const m = { ...nordwacht(), sichtIstDaten: { umfang: "keine" } };
    const sitz = sitzVon(m, "betriebsrat");
    const t = text(h(U.PruefUebersicht, { sitz, befunde: [], von: "2026-11-01", bis: "2026-11-30", oeffneTag: () => {} }));
    expect(t).toContain("nicht bewertbar");
    expect(t).not.toMatch(/Höchster \d/);
  });

  it("Ansicht Prüfung bindet die Übersicht ein", () => {
    const q = lies("src/ansichten/pruefung.jsx");
    expect(q).toContain("<PruefUebersicht");
    expect(q).toContain('id="pruef-befunde"');
  });
});

describe("30 Untergrenzen", () => {
  const zeilenMit = () => {
    const m = lindenhof();
    const e = { ...m.einheiten[0], ppugvBereich: "geriatrie" };
    m.einheiten = [e, ...m.einheiten.slice(1)];
    const tage = Array.from({ length: 7 }, (_, i) => R.addDays("2026-11-02", i));
    m.belegung = {};
    tage.forEach((d, i) => { m.belegung[`${e.id}|${d}|tag`] = { patienten: 10 + i }; if (i % 2) m.belegung[`${e.id}|${d}|nacht`] = { patienten: 40 }; });
    return { m, e, tage, zeilen: F.ppugvZeilen ? F.ppugvZeilen(m, e, tage) : null };
  };

  it("Verhältnis je Schicht: schlechtester Wert aus den Zeilen, ohne Belegung „nicht bewertbar“", async () => {
    const { ppugvZeilen } = await import("../src/lib/planhilfen.js");
    const { m, e, tage } = zeilenMit();
    const zeilen = ppugvZeilen(m, e, tage);
    const s = D.untergrenzenSchichten(zeilen);
    expect(s.map((x) => x.schicht)).toEqual(["tag", "nacht"]);
    for (const x of s) {
      const bewertet = zeilen.filter((z) => z.schicht === x.schicht && (z.urteil === "gruen" || z.urteil === "rot"));
      if (!bewertet.length) { expect(x.urteil).toBe("grau"); expect(x.ratio).toBeNull(); continue; }
      const werte = bewertet.map((z) => (z.angerechnet > 0 ? z.patienten / z.angerechnet : Infinity));
      expect(x.ratio).toBe(Math.max(...werte));
      expect(x.urteil).toBe(bewertet.some((z) => z.urteil === "rot") ? "rot" : "gruen");
      expect(x.erlaubt).toBe(bewertet[0].grenze.patientenJeKraft);
    }
    expect(D.untergrenzenSchichten([]).every((x) => x.urteil === "grau" && x.ratio === null)).toBe(true);
  });

  it("Wochenraster: je Tag und Schicht das Urteil der Zeile, fehlende Zeile grau", async () => {
    const { ppugvZeilen } = await import("../src/lib/planhilfen.js");
    const { m, e, tage } = zeilenMit();
    const zeilen = ppugvZeilen(m, e, tage);
    const w = D.untergrenzenWoche(zeilen, "2026-11-02");
    expect(w.kw).toBe(45);
    w.tage.forEach((t, i) => {
      expect(t.datum).toBe(tage[i]);
      for (const s of ["tag", "nacht"]) expect(t[s]).toBe(zeilen.find((z) => z.datum === t.datum && z.schicht === s).urteil);
    });
    expect(D.untergrenzenWoche([], "2026-11-02").tage.every((t) => t.tag === "grau" && t.nacht === "grau")).toBe(true);
  });

  it("gerendert: Kacheln, Raster und „Was gilt“; Ansicht bindet ein", async () => {
    const { ppugvZeilen } = await import("../src/lib/planhilfen.js");
    const { bereichVon } = await import("../src/ppugv.js");
    const { m, e, tage } = zeilenMit();
    const zeilen = ppugvZeilen(m, e, tage);
    const html = renderToStaticMarkup(h(U.UntergrenzenUebersicht, { zeilen, bereich: bereichVon("geriatrie"), woche: "2026-11-02" }));
    expect(html).toContain('aria-label="Tagschicht"');
    expect(html).toContain('aria-label="Nachtschicht"');
    expect(html).toContain('aria-label="Was gilt"');
    expect(html).toContain("KW 45");
    expect(html).toContain("Hilfskräfte zählen höchstens zu 15 Prozent (Tag) bzw. 20 Prozent (Nacht).");
    expect(lies("src/ansichten/untergrenzen.jsx")).toContain("<UntergrenzenUebersicht");

    /* Gleicher Anteil Tag/Nacht (z. B. Intensiv 5 % / 5 %): kompakte Einzahl-Formulierung. */
    const mInt = lindenhof();
    const eInt = { ...mInt.einheiten[0], ppugvBereich: "intensiv" };
    const zInt = ppugvZeilen(mInt, eInt, tage);
    const htmlInt = renderToStaticMarkup(h(U.UntergrenzenUebersicht, { zeilen: zInt, bereich: bereichVon("intensiv"), woche: "2026-11-02" }));
    expect(htmlInt).toContain("Hilfskräfte zählen höchstens zu 5 Prozent.");
    expect(htmlInt).not.toContain("(Tag) bzw.");
  });
});

describe("11 Bereitschaft", () => {
  it("Woche und Kennzahlen aus bereitschaftsplan; Anrechnung aus dem Faktor der Dienstart", () => {
    const m = nordwacht();
    const plan = F.bereitschaftsplan(m, "2026-11-02", 21);
    const u = D.bereitschaftUebersicht(m, plan, "2026-11-02");
    expect(u.woche).toHaveLength(7);
    expect(u.besetztWoche).toBe(plan.tage.slice(0, 7).filter((t) => t.besetzt).length);
    expect(u.offen).toBe(plan.tage.filter((t) => !t.besetzt).length);
    expect(u.tageGesamt).toBe(21);
    const rb = m.dienstarten.find((d) => d.form === "ruf");
    expect(u.anrechnung).toBe(Math.round(rb.faktor * 100));
    const ohneFaktor = { ...m, dienstarten: m.dienstarten.map((d) => (d.form === "ruf" ? { ...d, faktor: undefined } : d)) };
    expect(D.bereitschaftUebersicht(ohneFaktor, F.bereitschaftsplan(ohneFaktor, "2026-11-02", 21), "2026-11-02").anrechnung).toBeNull();
  });

  it("gerendert: „Person einteilen“ nur mit Recht; Tageskarten klickbar", () => {
    const m = nordwacht();
    m.abweichungen = {};
    const plan = F.bereitschaftsplan(m, "2026-11-02", 21);
    const mit = renderToStaticMarkup(h(U.BereitschaftUebersicht, { m, plan, ab: "2026-11-02", darfEinteilen: true, oeffneTag: () => {} }));
    const ohne = renderToStaticMarkup(h(U.BereitschaftUebersicht, { m, plan, ab: "2026-11-02", darfEinteilen: false, oeffneTag: () => {} }));
    const offen = plan.tage.slice(0, 7).filter((t) => !t.besetzt).length;
    expect((mit.match(/Person einteilen/g) || []).length).toBe(offen);
    expect(ohne).not.toContain("Person einteilen");
    expect(ohne).not.toContain('aria-label="Vorschlag"');
    expect(mit).toContain("Diese Woche besetzt");
    expect(lies("src/ansichten/bereitschaft.jsx")).toContain("<BereitschaftUebersicht");
    expect(lies("src/ansichten/bereitschaft.jsx")).toContain("{...klickbar(() => oeffneTag(t.datum))}");
  });
});

describe("12 Selbstplanung", () => {
  const mitRunde = () => {
    const m = nordwacht();
    const ps = m.personen.filter((p) => p.imSchichtdienst !== false).slice(0, 3);
    const f = m.dienstarten.find((d) => !d.posten && d.form !== "ruf");
    m.selbstplanung = [{ id: "r1", monat: "2026-12", status: "offen", schliesst: "2026-11-20",
      eintraege: [{ personId: ps[0].id, datum: "2026-12-05", dienstId: f.id }, { personId: ps[0].id, datum: "2026-12-06", dienstId: f.id },
        { personId: ps[1].id, datum: "2026-12-05", dienstId: f.id }, { personId: ps[2].id, datum: "2026-12-07", dienstId: f.id }] }];
    return { m, r: m.selbstplanung[0], ps, f };
  };
  it("offene Wochenenddienste und Rangliste aus selbstplanLage und den Einträgen", async () => {
    const { selbstplanLage } = await import("../src/lib/selbstplanung.js");
    const { m, r, ps } = mitRunde();
    const u = D.selbstplanUebersicht(m, r, 6);
    const erwartet = selbstplanLage(m, r).filter((t) => [5, 6].includes(R.dow(t.datum)))
      .flatMap((t) => t.dienste.filter((x) => x.soll > 0 && !x.gedeckt).map((x) => `${t.datum}|${x.dienst.id}`));
    expect(u.wochenendeOffen).toBe(erwartet.length);
    expect(u.wochenende.map((x) => `${x.datum}|${x.dienst.id}`)).toEqual(erwartet.slice(0, 6));
    /* die meisten zuerst, bei Gleichstand nach Nachname */
    const einer = [ps[1], ps[2]].sort((a, b) => a.nachname.localeCompare(b.nachname)).map((p) => [p.id, 1]);
    expect(u.rangliste.map((x) => [x.person.id, x.anzahl])).toEqual([[ps[0].id, 2], ...einer]);
  });

  it("gerendert: Ring „Dienste belegt“, Schließen nur mit Recht", async () => {
    const { selbstplanFortschritt } = await import("../src/lib/selbstplanung.js");
    const { m, r } = mitRunde();
    const f = selbstplanFortschritt(m, r);
    const mit = renderToStaticMarkup(h(U.SelbstplanRunde, { m, r, f, darfFuehren: true, akt: {} }));
    const ohne = renderToStaticMarkup(h(U.SelbstplanRunde, { m, r, f, darfFuehren: false, akt: {} }));
    expect(mit).toContain(`${f.belegt}/${f.gesamt}`);
    expect(mit).toContain(`${f.beteiligt} von ${f.moeglich} haben sich eingetragen`);
    expect(mit).toContain("Runde schließen");
    expect(ohne).not.toContain("Runde schließen");
    expect(mit).toContain('aria-label="Eingetragen"');
    expect(lies("src/ansichten/selbstplanung.jsx")).toContain("<SelbstplanRunde");
  });
});

describe("Diagramme", () => {
  it("Lenkzeit je Tag: Stunden aus pruefeWoche, nicht erfasst bleibt leer (nicht 0)", () => {
    const tage = FZ.wochentage("2026-11-02");
    const lage = FZ.pruefeWoche([{ datum: tage[0], lenkzeit: 390 }, { datum: tage[1], lenkzeit: 570 }, { datum: tage[2] },
      ...tage.slice(3).map((d) => ({ datum: d }))]);
    const w = D.lenkzeitTage(lage, tage);
    expect(w.map((x) => x.stunden)).toEqual([6.5, 9.5, null, null, null, null, null]);
    expect(w[1].verlaengert).toBe(true);
    const html = renderToStaticMarkup(h(U.LenkzeitDiagramm, { lage, tage }));
    expect(html).toContain('aria-label="Lenkzeit je Tag"');
    expect(html).toContain("nicht erfasst");
    expect(lies("src/ansichten/lenkzeiten.jsx")).toContain("<LenkzeitDiagramm");
  });

  it("Belastbarkeit: Ausfälle je Woche = schwächster Dienst der Woche (belastbarkeit)", () => {
    const m = nordwacht();
    const bl = F.belastbarkeit(m, 4);
    const r = D.reserveJeWoche(bl);
    expect(r).toHaveLength(bl.length);
    r.forEach((x, i) => {
      expect(x.min).toBe(bl[i].schwaechste ? bl[i].schwaechste.min : null);
      expect(x.kw).toBe(D.isoKw(bl[i].von));
      expect(x.stufe).toBe(bl[i].stufe);
    });
    const html = renderToStaticMarkup(h(U.ReserveDiagramm, { bl }));
    expect(html).toContain('aria-label="Ausfälle, die jede Woche verkraftet"');
    expect(lies("src/ansichten/belastbarkeit.jsx")).toContain("<ReserveDiagramm");
  });
});

describe("Stil: nur Tokens", () => {
  it("keine Farb- und Radiusliterale im Stil der Übersichten, hell und dunkel über Variablen", async () => {
    const { uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js");
    const css = uebersichtStil();
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/border-radius:\s*\d/);
    expect(css).toMatch(/@media \(max-width: ?760px\)/);
  });
});
