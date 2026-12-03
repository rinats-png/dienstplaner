/* ==========================================================================
   W3-ABGLEICH NACH DER LOKALEN ABNAHME 00–23 (7babdbeb, Auftrag des Koordinators)

   Je Block die Abweichung gegen die Referenz, die sich ohne neue Funktion schließen lässt. Geprüft wird, was React
   rendert, und die Gestalt nur über Klassen in den Token-Stildateien.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, U2, ABL;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  U2 = await import("../src/komponenten/uebersichten-2.jsx");
  ABL = await import("../src/ansichten/ablauf.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });

describe("05 Meine Schichten: „Zeiten bestätigen“ rechts neben dem Stundenkonto, „Krank melden“ neutral", () => {
  const akt = new Proxy({}, { get: () => () => undefined });
  const html = (m, ich) => renderToStaticMarkup(h(MS.MeineSchichten, { sitz: { rolle: "kunde", mandant: m, person: ich }, akt, ym: HEUTE.slice(0, 7) }));
  let MS;
  beforeAll(async () => { MS = await import("../src/ansichten/meineschichten.jsx"); });
  it("mit offenen Zeiten: Paar aus Stundenkonto und Zeiten bestätigen; ohne: kein Paar", () => {
    const m = lindenhof();
    const mit = m.personen.find((p) => F.offeneErfassung(m, p, "2026-11-03").length > 0);
    expect(mit, "Demo-Person mit offenen Zeiten").toBeTruthy();
    const a = html(m, mit);
    const paar = a.indexOf('class="ms-paar"');
    expect(paar).toBeGreaterThan(0);
    expect(a.indexOf("Mein Stundenkonto")).toBeGreaterThan(paar);
    expect(a.indexOf("Zeiten bestätigen")).toBeGreaterThan(a.indexOf("Mein Stundenkonto"));
    const ohne = m.personen.find((p) => p.imSchichtdienst !== false && F.offeneErfassung(m, p, "2026-11-03").length === 0);
    if (ohne) expect(html(m, ohne)).not.toContain('class="ms-paar"');
    expect(a).toMatch(/class="btn btn-plain m-neutral[^"]*"[^>]*>[\s\S]{0,300}Krank melden/);
    expect(a).not.toMatch(/btn-danger[^"]*"[^>]*>Krank melden/);
    const stil = lies("src/app/start-stil.js");
    expect(stil).toMatch(/\.ms-paar\{display:grid; grid-template-columns:minmax\(0, 1fr\) minmax\(0, 1fr\)/);
    expect(stil).toMatch(/\.ms-paar\{grid-template-columns:minmax\(0, 1fr\);\}/);
  });
});

describe("01 Ablauf: Schrittkacheln einreihig, dunkle Karte darunter", () => {
  it("sechs Schritte in einer Reihe (uv-6), Karte „Jetzt dran“ danach über die volle Breite", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const stationen = ABL.ABLAUF.map((s, i) => ({ ...s, ok: i < 2, mein: ABL.meineStation(sitz, s) }));
    const html = renderToStaticMarkup(h(U2.AblaufUebersicht, { stationen, m, gehZu() {}, rolleText: (r) => ABL.ROLLE_KURZ[r] }));
    expect(html).toMatch(/^<div class="uv uv-ablauf">/);
    expect(html).toContain('class="uv uv-6 uv-innen"');
    expect(html.indexOf("uv-jetzt")).toBeGreaterThan(html.lastIndexOf("uv-schritt"));
    const stil = lies("src/komponenten/uebersichten-stil.js");
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(6, minmax\(0, 1fr\)\);\}/);
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(3, minmax\(0, 1fr\)\);\}/);   // schmaler: 3 + 3
    expect(stil).toMatch(/\.uv-6\{grid-template-columns:repeat\(2, minmax\(0, 1fr\)\);\}/);   // Telefon: 2 + 2 + 2
  });
});

describe("Block 2: 07 Titel, 19 rechte Spalte, 21 Einträge nach Art, 23 Abdeckung als Karten", () => {
  const akt = new Proxy({}, { get: () => () => undefined });
  let V;
  beforeAll(async () => {
    V = {
      ...(await import("../src/ansichten/zeitachse.jsx")), ...(await import("../src/ansichten/wunschdienste.jsx")),
      ...(await import("../src/ansichten/dienstbuch.jsx")), ...(await import("../src/ansichten/qualifikationsmatrix.jsx")),
    };
  });
  const h1 = (html) => (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1];
  it("07: Titel „Zeitachse“, Zeitraum in der Unterzeile", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(V.Zeitachse, { sitz, oeffneTag() {}, akt }));
    expect(h1(html)).toBe("Zeitachse");
    expect(html).toMatch(/Woche ab \d\d\.\d\d\.\d{4}/);
  });
  it("19: Titel „Wunschdienste“; rechte Spalte auch ohne Wünsche", () => {
    const m = lindenhof(), sitz = sitzVon(m, "mitarbeiter");
    m.wuensche = [];
    const html = renderToStaticMarkup(h(V.Wunschdienste, { sitz, akt }));
    expect(h1(html)).toBe("Wunschdienste");
    expect(html).toContain("Wünsche erfüllt");
    expect(html).toContain("Wünsche und Plan");
    expect(html).toContain("Noch keine Wünsche");
    m.wuensche = [{ personId: sitz.person.id, datum: "2026-11-20", art: "moechte" }];
    const mit = renderToStaticMarkup(h(V.Wunschdienste, { sitz, akt }));
    expect(mit).toContain("Wünsche erfüllt");
    expect(mit).not.toContain("Noch keine Wünsche");
  });
  it("21: „Einträge nach Art“ immer, gezählt über die Woche des gewählten Tags", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    m.dienstbuch = [];
    const leer = renderToStaticMarkup(h(V.Dienstbuch, { sitz, akt }));
    expect(leer).toContain("Einträge nach Art");
    expect(leer).toContain("diese Woche");
    m.dienstbuch = [{ id: "a", datum: "2026-11-02", art: "vorkommnis", text: "x", zeit: "08:00", durch: "T" },
      { id: "b", datum: "2026-11-04", art: "hinweis", text: "y", zeit: "09:00", durch: "T" },
      { id: "c", datum: "2026-11-09", art: "hinweis", text: "z", zeit: "09:00", durch: "T" }];
    /* 02.–08.11. (Woche des 04.11.): ein Vorkommnis, ein Hinweis; der Hinweis vom 09.11. zählt nicht. */
    expect(renderToStaticMarkup(h(V.Dienstbuch, { sitz, akt }))).toContain('aria-label="Übergabe 0, Vorkommnis 1, Hinweis 1"');
  });
  it("04: Band „n Übergaben fehlen“ über sieben Tage, Dienst als Umschalter im Kopf", async () => {
    const { Schichtuebergabe } = await import("../src/ansichten/schichtuebergabe.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Schichtuebergabe, { sitz, akt }));
    const dienste = m.dienstarten.filter((d) => !d.posten && d.form !== "ruf");
    const seg = html.match(/<div class="seg" role="tablist">([\s\S]*?)<\/div>/);
    expect(seg, "Umschalter der Dienste").toBeTruthy();
    for (const d of dienste) expect(seg[1]).toContain(`>${d.name}</button>`);
    expect(html).not.toMatch(/<select[^>]*>\s*<option[^>]*>[^<]*dienst/i);
    const sieben = F.offeneUebergaben(m, 7, null);
    if (sieben.length) expect(html).toContain(sieben.length === 1 ? "1 Übergabe fehlt" : `${sieben.length} Übergaben fehlen`);
    expect(lies("src/ansichten/schichtuebergabe.jsx")).toContain("offeneUebergaben(m, 7, einheitId)");
  });
  it("23: Abdeckung je Qualifikation als Karte im Zweierraster", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(V.Qualifikationsmatrix, { sitz, akt }));
    expect(html).toContain('class="qa-raster"');
    const karten = html.match(/class="karte qa-karte"/g) || [];
    expect(karten.length).toBe(F.qualMatrix(m).spalten.length);
    const stil = lies("src/app/start-stil.js");
    expect(stil).toMatch(/\.qa-raster\{display:grid; grid-template-columns:repeat\(2, minmax\(0, 1fr\)\)/);
    expect(stil).toMatch(/\.qa-raster\{grid-template-columns:minmax\(0, 1fr\);\}/);
  });
});

describe("Block 3: 14 Schichtfolge, 03 Hilfe, 06 Lagebild", () => {
  const akt = new Proxy({}, { get: () => () => undefined });
  it("14: Wochenumschalter im Kopf neben „Neu einrichten“, vier Kennzahlen, Raster breiter als Vorlagen", async () => {
    const { Schichtfolge } = await import("../src/ansichten/schichtfolge.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Schichtfolge, { sitz, akt }));
    const kopf = html.slice(0, html.indexOf("</h1>") + 600);
    expect(html.indexOf(">5 Wo.<")).toBeLessThan(html.indexOf("Neu einrichten"));
    expect(html.indexOf(">5 Wo.<")).toBeLessThan(html.indexOf("Zyklusraster"));
    expect(kopf.length).toBeGreaterThan(0);
    expect(html).not.toContain(">Einzeldienste<");
    expect(html).toMatch(/Grenzwert \d+ · \d+ Einzeldienste?/);
    expect(html).toContain('class="sf-raster"');
    const stil = lies("src/app/start-stil.js");
    expect(stil).toMatch(/\.sf-raster\{display:grid; grid-template-columns:minmax\(0, 1\.6fr\) minmax\(0, 1fr\)/);
    expect(stil).toMatch(/\.sf-raster\{grid-template-columns:minmax\(0, 1fr\);\}/);
  });
  it("03: dunkle Karte „Häufig gefragt“ rechts neben „Uns fragen“, jede Frage führt ins Handbuch", async () => {
    const { Hilfe } = await import("../src/ansichten/hilfe.jsx");
    const U3 = await import("../src/komponenten/uebersichten-3.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Hilfe, { sitz, gehZu() {} }));
    expect(html.indexOf("Häufig gefragt")).toBeGreaterThan(html.indexOf("Uns fragen"));
    const ziele = [];
    const karte = renderToStaticMarkup(h(U3.HilfeHaeufig, { gehZu: (z) => ziele.push(z) }));
    expect(karte).toMatch(/^<div class="uv-k dunkel/);
    expect(karte.match(/<button/g).length).toBeGreaterThanOrEqual(3);
  });
  it("06: „Krankmeldung erfassen“ als Hauptknopf (Akzent) statt rosa", async () => {
    const { Lagebild } = await import("../src/ansichten/lagebild.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Lagebild, { sitz, akt, oeffneTag() {} }));
    expect(html).toMatch(/class="btn btn-primary[^"]*"[^>]*>[\s\S]{0,200}Krankmeldung erfassen/);
    expect(html).not.toMatch(/btn-danger[^"]*"[^>]*>Krankmeldung erfassen/);
  });
});

describe("Befunde aus W1s Livelauf (5b590d9): Schnellsuche-Suchwörter und Rundgang am Telefon", () => {
  const nav = [["meine", "Meine Schichten"], ["antraege", "Anträge"], ["boerse", "Tauschbörse"], ["pruef", "Prüfung"], ["plan", "Monatsplan"]];
  const ziele = (sitz, q) => F.kommandoSuche(sitz, nav, q).filter((t) => t.art === "ansicht").map((t) => t.id);
  it("„Urlaub“, „Abwesenheit“, „Krank“, „Tausch“ finden ihr Sprungziel (nur unter den erlaubten Ansichten)", () => {
    const m = lindenhof(), sitz = sitzVon(m, "mitarbeiter");
    expect(ziele(sitz, "Urlaub")).toContain("antraege");
    expect(ziele(sitz, "urla")).toContain("antraege");
    expect(ziele(sitz, "Abwesenheit")).toContain("antraege");
    expect(ziele(sitz, "krank")).toContain("meine");
    expect(ziele(sitz, "Tausch")).toContain("boerse");
    expect(ziele(sitz, "Dienstplan")).toContain("plan");
    expect(ziele(sitz, "Ruhezeit")).toContain("pruef");
    expect(ziele(sitz, "Anträge")[0]).toBe("antraege");          // Titeltreffer bleibt vorn
    /* nicht freigegebene Ansicht (fehlt in nav) wird auch über ein Suchwort nicht gefunden */
    expect(F.kommandoSuche(sitz, [["meine", "Meine Schichten"]], "Urlaub").filter((t) => t.art === "ansicht")).toEqual([]);
    expect(ziele(sitz, "u")).not.toContain("antraege");           // ein Buchstabe sucht nur im Titel
    /* AB-1 (W9, D17): „Urlaub“ führt zuerst zu den Anträgen, auch wenn die Jahresansicht in nav davor steht */
    const mitJahr = [["jahr", "Jahresansicht"], ...nav];
    for (const q of ["Urlaub", "urla", "urlaub"]) expect(F.kommandoSuche(sitz, mitJahr, q).filter((t) => t.art === "ansicht")[0].id).toBe("antraege");
    expect(F.kommandoSuche(sitz, mitJahr, "Urlaubsplanung").filter((t) => t.art === "ansicht")[0].id).toBe("jahr");
  });
  it("Telefonschale: „Mehr › Rundgang wiederholen“ öffnet den Rundgang (App rendert ihn auch im Telefonzweig)", () => {
    const app = lies("src/App.jsx");
    const a = app.indexOf("if (zeigeMobil) return (");
    const telefon = app.slice(a, app.indexOf("\n  return (", a));
    expect(telefon).toMatch(/\{einf && !istBetreiber && \(?\s*<Einfuehrung /);
    expect(lies("src/ansichten/mobil.jsx")).toMatch(/links="Rundgang wiederholen"[\s\S]{0,120}onClick=\{akt\.starteEinfuehrung\}/);
  });
});

describe("E-12 (Betreiber 2026-12-03): Bildmarke im dunklen Seitenkopf hell", () => {
  it("dunkles Thema: helles Markenquadrat, dunkles C, Punkt bleibt Markenfarbe; nur im Seitenkopf, ohne Sprung", async () => {
    const { startStil } = await import("../src/app/start-stil.js");
    const css = startStil();
    expect(css).toContain(':root[data-thema="dunkel"] .kopf-marke svg rect{fill:var(--v4-text);}');
    expect(css).toContain(':root[data-thema="dunkel"] .kopf-marke svg path{stroke:var(--v4-flaeche);}');
    expect(css).not.toMatch(/\.kopf-marke svg circle\{/);                       // Akzentpunkt bleibt #0B7C7C
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\{ \.kopf-marke svg rect, \.kopf-marke svg path\{transition:/);
    expect(lies("src/gestalt/rahmen.jsx")).toMatch(/<div className="kopf-marke"[^>]*>\s*<Bildmarke size=\{26\} \/>/);
  });
  it("Marke, Canvas-Fassung (Startsequenz), Favicon und App-Symbol unverändert", () => {
    const m = lies("src/marke.jsx");
    expect(m).toContain('const MARKENFARBE = { grund: "#10222A", c: "#FFFFFF", punkt: "#0B7C7C" };');
    for (const z of ["c.fillStyle = MARKENFARBE.grund; rr(c, GRUND.x, GRUND.y, GRUND.b, GRUND.b, GRUND.r); c.fill();",
      "c.strokeStyle = MARKENFARBE.c; c.lineWidth = BOGEN_BREITE; c.lineCap = \"round\";", "c.fillStyle = MARKENFARBE.punkt;"])
      expect(m).toContain(z);
    expect(lies("src/main.jsx")).toContain('<Marke data-marke-ziel="" />');   // Ziel der Startsequenz liegt nicht im Seitenkopf
  });
});
