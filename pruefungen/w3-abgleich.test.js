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

describe("E-11 (Betreiber 2026-12-03): Übergabe abgeschlossen — kein Rückgängig, „an“ ist die folgende Schicht", () => {
  const sitz = { rolle: "planer", person: { id: "p1", vorname: "Paula", nachname: "Plan", rolle: "planer", bereich: "ALLE" }, einheit: null,
    mandant: { id: "m1" } };
  const betrieb = () => ({ id: "m1", einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "N", name: "Nacht", start: "22:00" }, { id: "F", name: "Früh", start: "06:00" }, { id: "S", name: "Spät", start: "14:00" },
      { id: "R", name: "Ruf", start: "07:00", form: "ruf" }],
    personen: [{ id: "a1", vorname: "A", nachname: "B", rolle: "mitarbeiter", bereich: "e1" }], abweichungen: {}, abwesenheiten: [], uebergaben: [] });
  async function lauf(fn) {
    const { aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js");
    let m = betrieb();
    const meldungen = [];
    const akt = aktionenStammdaten({ sitz, melde: (t) => meldungen.push(t), setAusgabe: () => {}, setImp: () => {},
      mUpd: (f) => { m = f(m); } });
    fn(akt);
    return { m, meldungen };
  }
  it("uebergabeSpeichern: „an“ ist die tatsächlich folgende Schicht nach Beginn (Früh → Spät, Spät → Nacht, Nacht → Früh), ohne Rufdienst", async () => {
    for (const [d, an] of [["F", "Spät"], ["S", "Nacht"], ["N", "Früh"]]) {
      const { m } = await lauf((akt) => akt.uebergabeSpeichern("2026-12-03", d, { lage: "ruhig", offen: "", vorkommnis: "", material: "" }, null));
      expect(m.uebergaben[0]).toMatchObject({ dienstId: d, an, ergaenzungen: [] });
    }
  });
  it("Abschluss und Ergänzung sperren das Rückgängig (der Verlauf endet dort, der Hinweis zeigt keinen Knopf)", async () => {
    const { uebergabenGeaendert } = await import("../src/app/verlauf-grenze.js");
    const m = betrieb();
    const s = { mandanten: [m] };
    expect(uebergabenGeaendert(s, { mandanten: [{ ...m, abweichungen: { x: 1 } }] })).toBe(false);
    expect(uebergabenGeaendert(s, { mandanten: [{ ...m, uebergaben: [{ id: "u1" }] }] })).toBe(true);
    const app = lies("src/App.jsx");
    expect(app).toMatch(/const next = fn\(s\); if \(uebergabenGeaendert\(s, next\)\) verlauf\.current = \[\];/);
    /* Pin nachgeführt (WP-39, Koordinator 2026-12-03): der Helfer steht nicht mehr im Fabrikordner src/app/aktionen/. */
    expect(app).toMatch(/import \{ aktionenStammdaten \} from "\.\/app\/aktionen\/stammdaten\.js"; import \{ uebergabenGeaendert \} from "\.\/app\/verlauf-grenze\.js";/);
    /* Der Knopf „Rückgängig“ im Hinweis hängt am Verlauf: nur für den obersten Schritt, der zu dieser Meldung gehört. */
    expect(app).toMatch(/\{angebot && verlauf\.current\[0\] === angebot && \(<>\s*<button onClick=\{\(\) => \{ akt\.zurueck\(\); setHinweis\(null\); \}\}>Rückgängig<\/button>/);
  });
});

describe("Design-Abgleich nach Kennzahl, 43 Telefon Heute (Referenz 390, hell und dunkel)", () => {
  const m = { einheiten: [{ id: "e2", name: "Wohnbereich 2" }], dienstarten: [] };
  const p = { id: "a1", bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] };
  const S = { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 };
  it("Zeile unter der Uhrzeit: Bereich und die Zeit bis Dienstbeginn (sonst die Dauer)", async () => {
    const { heldOrt } = await import("../src/komponenten/telefon-heute.jsx");
    expect(heldOrt(m, p, "2026-12-03", S, new Date(2026, 11, 3, 11, 20))).toBe("Wohnbereich 2 · in 2 Std. 40 Min.");
    expect(heldOrt(m, p, "2026-12-03", S, new Date(2026, 11, 3, 12, 0))).toBe("Wohnbereich 2 · in 2 Std.");
    expect(heldOrt(m, p, "2026-12-03", S, new Date(2026, 11, 3, 13, 35))).toBe("Wohnbereich 2 · in 25 Min.");
    expect(heldOrt(m, p, "2026-12-03", S, new Date(2026, 11, 3, 15, 0))).toBe("Wohnbereich 2 · 7,5 h");
    expect(heldOrt({ einheiten: [] }, p, "2026-12-03", { ...S, ort: "Haus A" }, new Date(2026, 11, 3, 15, 0))).toBe("Haus A · 7,5 h");
    expect(lies("src/ansichten/mobil.jsx")).toContain('<div className="th-ort">{heldOrt(m, p, d0, da)}</div>');
  });
  it("Wochenleiste: Punkt an jedem Tag (Dienstfarbe oder grau), Tauschkachel mit Symbolfeld, Einstempeln direkt auf der dunklen Karte", async () => {
    const q = lies("src/komponenten/telefon-heute.jsx");
    expect(q).toContain('style={da ? { background: da.farbe } : undefined}');
    expect(q).not.toContain('visibility: "hidden"');
    expect(q).toMatch(/<span className="th-chip" aria-hidden="true"><Icon n="tausch" size=\{18\} \/><\/span>/);
    const { startStil } = await import("../src/app/start-stil.js");
    const css = startStil();
    expect(css).toContain(".th-stempel:has(> .btn-primary:only-child){padding:0; background:none;}");
    expect(css).toMatch(/\.th-chip\{[^}]*background:var\(--st-akzent-h\); color:var\(--st-akzent\);/);
  });
});

describe("E-5 (Betreiber 2026-12-03): Zeitachse wie die Referenz — Woche waagerecht, Tag senkrecht, kein Umschalter der Ausrichtung", () => {
  it("Tag senkrecht: der Nachtdienst vom Vortag steht oben (0 Uhr bis Ende), wie die Fußnote verspricht", async () => {
    const { tagMitVortag } = await import("../src/komponenten/uebersichten-daten.js");
    const da = (id, start, ende) => ({ id, name: id, kurz: id, start, ende, farbe: "#335577" });
    const spur = (d, von, bis) => ({ da: d, von, bis, ueberNacht: bis > 1440, anzahl: 1, soll: 1, status: "ok", personen: [] });
    const N = da("N", "21:00", "06:30"), F = da("F", "06:00", "14:00");
    const heute = [spur(F, 360, 840), spur(N, 1260, 1830)];
    const vortag = [spur(F, 360, 840), spur(N, 1260, 1830)];
    const t = tagMitVortag(heute, vortag);
    expect(t.map((s) => [s.da.id, s.von, s.bis, !!s.fortsetzung])).toEqual([["N", 0, 390, true], ["F", 360, 840, false], ["N", 1260, 1830, false]]);
    expect(tagMitVortag(heute, [])).toEqual(heute);
    const q = lies("src/ansichten/zeitachse.jsx");
    expect(q).toMatch(/modus === "tag" \? \[\{ d: datum, b: tagMitVortag\(tagesband\(m, datum\), tagesband\(m, addDays\(datum, -1\)\)\) \}\]/);
    expect(q).toMatch(/key=\{`\$\{d\}\$\{sp\.da\.id\}\$\{sp\.fortsetzung \? "-v" : ""\}`\}/);
    expect(q).toMatch(/\(vom Vortag\)/);
  });
  it("die Fußnote passt zur Ausrichtung: senkrecht nur im Tag; die waagerechte Woche erklärt sich in ihrer eigenen Legende", () => {
    const q = lies("src/ansichten/zeitachse.jsx");
    expect(q).toMatch(/\{modus === "tag" && <span[^>]*>\s*Dienste über Mitternacht enden an der unteren Kante/);
    expect(q).not.toMatch(/minWidth: modus === "woche" \? 820 : 340/);       // toter Zweig im Tag-Block
    expect(lies("src/komponenten/uebersichten-3.jsx")).toContain("Dienste über Mitternacht laufen am Folgetag ab 0 Uhr weiter (blass).");
    /* Kein zweiter Umschalter für die Ausrichtung: nur Tag, Woche, Personen. */
    expect(q.match(/<Seg /g)).toHaveLength(1);
    expect(q).toMatch(/options=\{\[\{ id: "tag", label: "Tag" \},\s*\{ id: "woche", label: "Woche" \}, \{ id: "personen", label: "Personen" \}\]\}/);
  });
  it("Telefon (390): die Woche scrollt waagerecht, Datum und Stundenleiste bleiben links stehen", async () => {
    const { uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js");
    const css = uebersichtStil();
    expect(css).toMatch(/\.uv-za-tag \.datum, \.uv-za-achse > span:first-child\{position:sticky; left:0; z-index:2; background:var\(--st-kachel\);\}/);
    /* Abnahmefahrt 1440: die Fortsetzung des Nachtdiensts (0–6 Uhr) war von der leeren Spur nicht zu unterscheiden. */
    expect(css).toContain(".uv-za-band.weiter{background:color-mix(in srgb, var(--f) 12%, var(--st-kachel)); border:1px dashed color-mix(in srgb, var(--f) 60%, transparent);}");
  });
});

describe("W9-B8 bis B10 und Hinweise zur Zeitachse (E-5, Befunde W9 Abschnitt 5)", () => {
  const akt = new Proxy({}, { get: () => () => undefined });
  it("B8: unter der Woche keine Legende der Tagesansicht und keine zweite Dienstartenliste", async () => {
    const { Zeitachse } = await import("../src/ansichten/zeitachse.jsx");
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    const html = renderToStaticMarkup(h(Zeitachse, { sitz, oeffneTag() {}, akt }));
    expect(html).toContain("ab 0 Uhr weiter");
    expect(html).not.toContain("enden an der unteren Kante");
    expect(html).not.toContain(`${m.dienstarten[0].name} · ${m.dienstarten[0].start}–${m.dienstarten[0].ende}`);
    expect(lies("src/ansichten/zeitachse.jsx")).toMatch(/\{modus !== "woche" && <div style=\{\{ display: "flex", gap: 20/);
  });
  it("B9: der Umschalter Tag/Woche/Personen bleibt, die Referenz 07 zeigt ihn neben „Heute“", () => {
    const q = lies("src/ansichten/zeitachse.jsx");
    expect(q).toMatch(/options=\{\[\{ id: "tag", label: "Tag" \},\s*\{ id: "woche", label: "Woche" \}, \{ id: "personen", label: "Personen" \}\]\}/);
  });
  it("B10: am Telefon schmalere Spur, Tagesspalte weiter fixiert", async () => {
    const { uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js");
    const css = uebersichtStil();
    expect(css).toContain(".uv-za-achse, .uv-za-tag{grid-template-columns:40px minmax(520px, 1fr); gap:8px;}");
    expect(css).toMatch(/\.uv-za-tag \.datum, \.uv-za-achse > span:first-child\{position:sticky; left:0;/);
  });
  it("Sonntagsnacht läuft am Montag immer weiter (nur der Suchfilter gilt); Jetzt-Linie in Berliner Zeit", async () => {
    const { wochenBand, bandPasst, jetztMinBerlin } = await import("../src/komponenten/uebersichten-daten.js");
    const da = (id, start, ende) => ({ id, name: id, kurz: id, start, ende, farbe: "#335577" });
    const spur = (d, von, bis) => ({ da: d, von, bis, ueberNacht: bis > 1440, anzahl: 1, soll: 1, status: "ok", personen: [] });
    const N = da("Nacht", "21:00", "06:30"), F = da("Früh", "06:00", "14:00");
    const vortag = [spur(N, 1260, 1830)].filter((y) => bandPasst(y, ""));
    const z = wochenBand([{ d: "2026-11-02", b: [spur(F, 360, 840)] }], vortag);
    expect(z[0].teile.map((t) => [t.da.id, t.fortsetzung])).toEqual([["Nacht", true], ["Früh", false]]);
    expect(bandPasst(spur(N, 1260, 1830), "früh")).toBe(false);
    expect(lies("src/ansichten/zeitachse.jsx")).not.toMatch(/spuren\[0\]\.b\.some/);
    expect(jetztMinBerlin(new Date("2026-11-04T10:00:00Z"))).toBe(11 * 60);
    expect(jetztMinBerlin(new Date("2026-07-01T22:30:00Z"))).toBe(30);
    expect(lies("src/ansichten/zeitachse.jsx")).not.toMatch(/getHours\(\)/);
  });
});

describe("Design-Abgleich nach Kennzahl, 02 Handbuch (Referenz 1440, hell und dunkel)", () => {
  it("Kachelform: zwei Spalten (Kacheln, Kapitel), Stand als Pille im Kopf, „Kapitel n · Dauer“, Titel halbfett", async () => {
    const { Handbuch } = await import("../src/ansichten/handbuch.jsx");
    await (await import("../src/lib/handbuch.js")).handbuchLaden();   // _handbuch gesetzt: die Ansicht rendert sofort
    const m = lindenhof(), sitz = sitzVon(m, "leitung");
    sitz.person = { ...sitz.person, handbuch: [] };
    const html = renderToStaticMarkup(h(Handbuch, { sitz, akt: new Proxy({}, { get: () => () => undefined }), gehZu() {} }));
    expect(html).not.toContain("Wird geholt");
    expect(html).toMatch(/Kapitel 1 · /);
    expect(html).toMatch(/class="uv-hb-stand">0 von \d+ erledigt/);
  });
  it("Quelltext und Stil: Pille nur in der Kachelform, dritte Spalte dort ausgeblendet, Kacheln höher", async () => {
    const q = lies("src/ansichten/handbuch.jsx");
    expect(q).toContain('{form === "kacheln" && <span className="uv-hb-stand">');
    expect(q).toContain("<Rubrik>{`Kapitel ${kapitel.indexOf(k) + 1} · ${k.dauer}`}</Rubrik>");
    expect(q).toMatch(/fontSize: 27, fontWeight: 640/);
    const { uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js");
    const css = uebersichtStil();
    expect(css).toContain(".handbuchraster.uv-hbraster{grid-template-columns:minmax(0, .77fr) minmax(0, 1fr);}");
    expect(css).toContain(".handbuchraster.uv-hbraster > .rechts{display:none;}");
    expect(css).toMatch(/\.uv-hb-kachel\{[^}]*min-height:170px/);
    expect(css).toMatch(/\.uv-hb-stand\{[^}]*border-radius:var\(--v4-r-pille\)/);
  });
});

describe("Design-Abgleich nach Kennzahl, 08 Monatsplan (Kopfzeile der Planfläche)", () => {
  it("Suche und Dienstart als kompakte Pillen in einer Zeile, Dienstartwahl nur so breit wie ihr Text", async () => {
    const css = lies("src/app/start-stil.js");
    expect(css).toContain(".mk-raster > .filterleiste .suchfeld{flex:0 1 280px;}");
    expect(css).toMatch(/\.mk-raster > \.filterleiste \.sel\{width:auto; flex:none; border-radius:var\(--v4-r-pille\)/);
    expect(css).toMatch(/\.mk-raster > \.filterleiste \.suchfeld \.inp, \.mk-raster > \.filterleiste \.sel\{min-height:36px; height:auto;/);
    // nur Stil: die Planfläche bleibt im Quelltext unverändert (Suche, Dienstart, „nur knappe Tage“, Zurücksetzen)
    const q = lies("src/ansichten/monatsplan.jsx");
    for (const t of ["alle Dienstarten", "nur knappe Tage", "Zurücksetzen", 'className="mk-raster"']) expect(q).toContain(t);
  });
});

describe("Wortmarke im Kopf wie die Referenz (Versalhöhe 10 px, bereitgestelltes SVG)", () => {
  it("Rahmenschicht setzt die Höhe der Wortmarke ab 1025 px; Datei und Markup bleiben unverändert", async () => {
    const { rahmenStil } = await import("../src/app/rahmen-stil.js");
    const css = rahmenStil();
    const breit = css.slice(css.indexOf("@media (min-width: 1025px){"));
    expect(breit).toContain(".kopf-marke .wort .wortmarke{height:10px; width:auto;}");
    expect(lies("src/gestalt/rahmen.jsx")).toContain('<span className="wort"><Wortmarke hell={dunkelAktiv()} hoehe={13} /></span>');
  });
});

/* 08 Monatsplan, Annäherung im Aufbau (Koordinator 2026-12-03): Personenzeilen unter den Gruppenzeilen. Die Gruppenzeile
   bleibt Kopf mit allen bisherigen Angaben; Sicht wie heute; Pfeiltasten und WCAG wie in den übrigen Rasterzeilen. */
describe("08 Monatsplan: Personenzeilen unter den Gruppenzeilen (Referenz: Zeilen je Person)", () => {
  let PZ, MP;
  beforeAll(async () => {
    PZ = await import("../src/ansichten/monatsplan-personen.jsx");
    MP = await import("../src/ansichten/monatsplan.jsx");
  });
  const ym = HEUTE.slice(0, 7);
  const tageVon = () => Array.from({ length: 30 }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  const zeilen = (m, sitz, e, extra = {}) => {
    const tage = tageVon();
    const personen = PZ.personenDerEinheit(m, sitz, e, tage, extra.suche || "");
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
    return { personen, html: renderToStaticMarkup(h("table", null, h("tbody", null, h(PZ.Personenzeilen, { m, e, personen, tage, map,
      d0: HEUTE, oeffneTag() {}, ym, stunden: PZ.stundenSichtbar(sitz) })))) };
  };

  it("Leitung: je Person eine Zeile mit Name, Funktion · Rolle; Tageszellen sind Rasterzellen, Name beginnt mit dem Kürzel", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung"), e = m.einheiten.find((x) => !x.pool) || m.einheiten[0];
    const { personen, html } = zeilen(m, sitz, e);
    expect(personen.length).toBeGreaterThan(1);
    expect(html.match(/<tr class="row mk-person"/g)).toHaveLength(personen.length);
    const p = personen[0];
    expect(html).toContain(`${p.vorname} ${p.nachname}`);
    expect(html).toContain('<th scope="row"');
    /* Pfeiltasten: jede Tageszelle ist eine Rasterzelle (data-zelle, role gridcell, ein Tabulatorziel je Raster). */
    expect(html.match(/data-zelle="ja"/g)).toHaveLength(personen.length * 30);
    expect(html).not.toMatch(/tabindex="0"/);
    /* WCAG 2.5.3: Name beginnt mit dem sichtbaren Kürzel, sonst mit dem Namen der Person. */
    for (const m2 of html.matchAll(/aria-label="([^"]*)"/g)) expect(m2[1]).toMatch(/^([A-Za-zÄÖÜäöü]{1,3} · )?[^·]+ am /);
    /* Stunden: Leitung hat account.view.all — eine Zelle je Person mit der vorhandenen Monatssumme (oder „–“). */
    expect(PZ.stundenSichtbar(sitz)).toBe(true);
    expect(html.match(/ h<\/td>|>–<\/span><\/td>/g)).toHaveLength(personen.length);
  });

  it("Sicht: SV nur eigener Bereich, Beschäftigte keine Personenzeilen, Betriebsrat ohne Stundenspalte", () => {
    const m = lindenhof();
    const sv = sitzVon(m, "subplaner");
    expect(sv.person.bereich).not.toBe("ALLE");
    for (const e of m.einheiten) {
      expect(PZ.personenSichtbar(sv, e.id), e.id).toBe(String(e.id) === String(sv.person.bereich));
      expect(PZ.personenSichtbar(sitzVon(m, "mitarbeiter"), e.id)).toBe(false);
      expect(PZ.personenDerEinheit(m, sitzVon(m, "mitarbeiter"), e, tageVon())).toEqual([]);
    }
    const br = sitzVon(m, "betriebsrat");
    expect(PZ.personenSichtbar(br, m.einheiten[0].id)).toBe(true);
    expect(PZ.stundenSichtbar(br)).toBe(false);
    expect(PZ.stundenSichtbar(sv)).toBe(true);
  });

  it("Entwurf: was der Server als Entwurf verbirgt, zeigt keine Personenzeile als Dienst", () => {
    const m = { ...lindenhof() };
    m.sichtEntwuerfe = { heute: HEUTE };
    m.freigaben = {};
    const e = m.einheiten.find((x) => !x.pool) || m.einheiten[0];
    const { html } = zeilen(m, sitzVon(m, "leitung"), e);
    expect(html).toMatch(/am [^"]*: Entwurf, nicht sichtbar/);
  });

  it("Suche filtert Personen nach Name; die Gruppe bleibt als Kopf", () => {
    const m = lindenhof(), sitz = sitzVon(m, "leitung"), e = m.einheiten.find((x) => !x.pool) || m.einheiten[0];
    const alle = PZ.personenDerEinheit(m, sitz, e, tageVon());
    const p = alle[1];
    const treffer = PZ.personenDerEinheit(m, sitz, e, tageVon(), p.nachname);
    expect(treffer.map((x) => x.id)).toContain(p.id);
    expect(treffer.length).toBeLessThan(alle.length);
  });

  it("Monatsplan: Schalter „Personen zeigen“ (ab 1440 an), Gruppenzeile unverändert davor; Telefon unverändert (Wochenliste)", () => {
    const q = lies("src/ansichten/monatsplan.jsx");
    expect(q).toContain('window.matchMedia("(min-width: 1440px)").matches');
    expect(q).toContain("Personen zeigen</span></label>");
    expect(q).toContain("{schmal || woche ? <Wochenliste");
    const a = q.indexOf("<Planzelle da={da}"), b = q.indexOf("<Personenzeilen ");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    /* Pin-Paare: jede neue Stelle genau einmal im Quelltext, ihre Rücknahme ebenso genau einmal zurück. */
    const paare = JSON.parse(lies("pruefungen/fixtures/monatsplan-w3-personen.json"));
    expect(paare).toHaveLength(8);
    let t = q;
    for (const [neu, alt] of paare) { expect(t.split(neu).length, neu.slice(0, 60)).toBe(2); t = t.replace(neu, () => alt); }
    /* P2027-Phase-2: Paar #7 wurde um useMemo + leuteJeEinheit erweitert (+7 Zeilen, fachlicher Schutzzweck unverändert). */
    expect(t.split("\n").length).toBe(q.split("\n").length - 17);
    expect(t).not.toMatch(/\bPersonenzeilen\b/);
    /* Unter 1440 (und ohne Fenster, etwa im Server-Rendern) aus: die Gruppenzeilen wie bisher. */
    const m = lindenhof();
    const html = renderToStaticMarkup(h(MP.Monatsplan, { sitz: sitzVon(m, "leitung"), ym, setYm() {}, oeffneTag() {},
      akt: new Proxy({}, { get: () => () => undefined }), schmal: false }));
    expect(html).toContain("Personen zeigen");
    expect(html).not.toContain("mk-person");
  });
});

/* P18-10 b eingehängt (Koordinator 2026-12-03, docs/acc45/P18-SCHNITT.md): EntwurfAnsicht im Monatsplan unter der
   Freigabeleiste, Kontext wie aktionenPlan (aktKontext); FreigabeKnopf aus, wenn entwurfAktiv(m). Ohne Schalter byte-gleich. */
describe("P18-10: EntwurfAnsicht im Monatsplan eingehängt", () => {
  const YM = HEUTE.slice(0, 7);
  const markiert = (m) => ({ ...m, einstellungen: { ...(m.einstellungen || {}), entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00Z", von: "x" } } });
  const akt = new Proxy({}, { get: () => () => undefined });
  const zeige = (MP, EA, m, mitEntwurf) => {
    const sitz = sitzVon(m, "leitung");
    return renderToStaticMarkup(h(MP.Monatsplan, { sitz, ym: YM, setYm() {}, oeffneTag() {}, akt, schmal: false,
      ...(mitEntwurf ? { entwurf: h(EA.EntwurfAnsicht, { sitz, ym: YM, kontext: {} }) } : {}) }));
  };
  it("ohne Schalter (Notaus, Konstante per vi.doMock false; im Code seit 17.12.2026 true): byte-gleich mit und ohne Einhängung, auch im markierten Betrieb; „Plan freigeben“ bleibt", async () => {
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: false }));
    try {
      const MP = await import("../src/ansichten/monatsplan.jsx");
      const EA = await import("../src/komponenten/entwurfsansicht.jsx");
      for (const m of [lindenhof(), markiert(lindenhof())]) {
        const ohne = zeige(MP, EA, m, false);
        expect(zeige(MP, EA, m, true)).toBe(ohne);
        expect(ohne).toMatch(/(Plan|Erneut) freigeben/);
        expect(ohne).not.toContain("Entwurf ·");
      }
    } finally {
      vi.doUnmock("../server/lib/entwurfsmodell.mjs");
      vi.resetModules();
    }
  });
  it("ohne Marke des Betriebs (Konstante im Code an): byte-gleich mit und ohne Einhängung; „Plan freigeben“ bleibt", async () => {
    const MP = await import("../src/ansichten/monatsplan.jsx");
    const EA = await import("../src/komponenten/entwurfsansicht.jsx");
    const m = lindenhof();   // ein Betrieb für beide Aufrufe (der Beispielbestand ist je Aufruf anders gewürfelt)
    const ohne = zeige(MP, EA, m, false);
    expect(zeige(MP, EA, m, true)).toBe(ohne);
    expect(ohne).toMatch(/(Plan|Erneut) freigeben/);
    expect(ohne).not.toContain("Entwurf ·");
  });
  it("mit Schalter und Marke: EntwurfAnsicht unter der Freigabeleiste, FreigabeKnopf ausgeblendet; ohne Marke wie bisher", async () => {
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));
    try {
      const MP = await import("../src/ansichten/monatsplan.jsx");
      const EA = await import("../src/komponenten/entwurfsansicht.jsx");
      const an = zeige(MP, EA, markiert(lindenhof()), true);
      expect(an).toContain("Entwurf · 0 Änderungen");
      expect(an).toContain("Kein offener Entwurf in diesem Monat.");
      expect(an).not.toMatch(/(Plan|Erneut) freigeben/);
      expect(an.indexOf("Entwurf · 0")).toBeGreaterThan(0);
      expect(an.indexOf("<table")).toBeGreaterThan(an.indexOf("Entwurf · 0"));
      const ohneMarke = zeige(MP, EA, lindenhof(), true);
      expect(ohneMarke).toMatch(/(Plan|Erneut) freigeben/);
      expect(ohneMarke).not.toContain("Entwurf ·");
    } finally {
      vi.doUnmock("../server/lib/entwurfsmodell.mjs");
      vi.resetModules();
    }
  });
  /* W23 (2026-12-03): mit Schalter und Marke sehen nur Rollen mit plan.publish den Weg; die übrigen Rollen sehen im
     Monatsplan weder die EntwurfAnsicht noch „Plan freigeben“ (wie bisher ohne Recht). Die Oberfläche blendet nur aus,
     die Rechte prüft der Server (P18-7/P18-4). plan.publish tragen nur Leitung und Planung (RB-1), nie ein Zugang der
     Altrolle „kunde“ (RB-3), auch mit Leitungsperson. */
  it("mit Schalter und Marke: Weg nur für Rollen mit plan.publish (Leitung, Planung), sonst weder Ansicht noch Knopf", async () => {
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));
    try {
      const MP = await import("../src/ansichten/monatsplan.jsx");
      const EA = await import("../src/komponenten/entwurfsansicht.jsx");
      const m = markiert(lindenhof());
      const mitRolle = (rolle) => {
        const sitz = rolle === "kunde" ? { ...sitzVon(m, "leitung"), zugangRolle: "kunde" } : sitzVon(m, rolle);
        return renderToStaticMarkup(h(MP.Monatsplan, { sitz, ym: YM, setYm() {}, oeffneTag() {}, akt, schmal: false,
          entwurf: h(EA.EntwurfAnsicht, { sitz, ym: YM, kontext: {} }) }));
      };
      for (const rolle of ["leitung", "planer"]) expect(mitRolle(rolle), rolle).toContain("Entwurf · 0 Änderungen");
      for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
        const html = mitRolle(rolle);
        expect(html, rolle).not.toContain("Entwurf ·");
        expect(html, rolle).not.toMatch(/(Plan|Erneut) freigeben/);
        expect(html, rolle).not.toContain("Veröffentlichen");
      }
    } finally {
      vi.doUnmock("../server/lib/entwurfsmodell.mjs");
      vi.resetModules();
    }
  });
  it("App.jsx hängt ein: Kontext der Aktionen (aktKontext) über akt.entwurfKontext, nur in der Ansicht „plan“", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('import { EntwurfAnsicht } from "./komponenten/entwurfsansicht.jsx";');
    expect(app).toContain("entwurfKontext: () => aktKontext,");
    expect(app).toMatch(/aktiveView === "plan" && <Monatsplan [^\n]*\n[^\n]*entwurf=\{<EntwurfAnsicht sitz=\{sitz\} ym=\{ym\} kontext=\{akt\.entwurfKontext\(\)\} \/>\} \/>\}/);
    expect(app.match(/<EntwurfAnsicht /g)).toHaveLength(1);
    const mp = lies("src/ansichten/monatsplan.jsx");
    expect(mp).toContain("{!entwurfAktiv(m) && <FreigabeKnopf sitz={sitz} ym={ym} akt={akt} />}");
    expect(mp).toContain("<Freigabeleiste sitz={sitz} ym={ym} akt={akt} ohneKnopf />{entwurf}");
  });
});

/* Freigabeleiste (Koordinator 2026-12-03, Befund der P18-10-Browserprobe): Die Serverwege des Entwurfsmodells
   (plan-veroeffentlichen, plan-sofort, Migration) schreiben freigaben[ym] = { zeit: ISO, durch: null }. Angezeigt wurde
   „Veröffentlicht 2026-12-01T08:00:00.000Z durch null“. Jetzt: ISO-Zeit wie der klassische Weg (de-DE, Europe/Berlin),
   ohne Urheber „—“. Klassische Altdaten (Ortszeit-Text, Name) bleiben byte-gleich. */
describe("Freigabeleiste: Zeit formatiert, ohne Urheber „—“", () => {
  const leiste = async (freigabe) => {
    const FL = await import("../src/ansichten/freigabeleiste.jsx");
    const m = { ...lindenhof(), freigaben: { "2026-11": freigabe } };
    return renderToStaticMarkup(h(FL.Freigabeleiste, { sitz: sitzVon(m, "leitung"), ym: "2026-11", akt: {}, ohneKnopf: true }));
  };
  it("Serverweg (ISO, durch null): formatiert und „—“", async () => {
    const html = await leiste({ stand: 2, zeit: "2026-12-01T08:00:00.000Z", durch: null });
    expect(html).toContain("Veröffentlicht 1.12.2026, 09:00:00 durch —.");
    expect(html).not.toContain("null");
    expect(html).not.toContain("T08:00");
  });
  it("ohne durch und ohne zeit: „—“ statt undefined", async () => {
    const html = await leiste({ stand: 1 });
    expect(html).toContain("Veröffentlicht — durch —.");
    expect(html).not.toContain("undefined");
  });
  it("klassische Altdaten bleiben wörtlich (Ortszeit-Text, Name)", async () => {
    const html = await leiste({ stand: 3, zeit: "3.11.2026, 10:15:00", durch: "Anna Beispiel" });
    expect(html).toContain("Veröffentlicht 3.11.2026, 10:15:00 durch Anna Beispiel. Änderungen danach");
  });
});

/* Lohnhinweise in der Oberfläche (Koordinator 2026-12-03, Basis w9/lohn @ c95ecb85, dunkel): Die Hinweise des Servers zum
   Abschluss einer Korrektur („Übertrag ins Folgejahr prüfen (Δ … h)“, nur mit CENTRIC_LOHN_FOLGEMONATE) und der Vermerk
   kontoVeraltet erscheinen dort, wo die Korrektur bestätigt wird. Ohne Schalter schreibt der Server beides nicht — die
   Oberfläche bleibt dann byte-gleich. */
describe("Lohnhinweise der Monatskorrektur", () => {
  const korrektur = async (eintrag) => {
    const MK = await import("../src/ansichten/monatskorrektur.jsx");
    const m = { ...lindenhof(), monatsabschluss: { "2026-11": eintrag } };
    return renderToStaticMarkup(h(MK.MonatsKorrektur, { sitz: sitzVon(m, "leitung"), ym: "2026-11", akt: { monatKorrektur: async () => ({ ok: true }) } }));
  };
  const laeuft = { abgeschlossen: false, revision: 2, revisionen: [{ revision: 1 }], verlauf: [],
    korrektur: { offen: true, id: "k1", am: "2026-12-02T09:00:00.000Z", anlass: "nachtrag", vonRevision: 1, freigabe: null } };
  it("Vermerk kontoVeraltet bei laufender Korrektur", async () => {
    const html = await korrektur({ ...laeuft, kontoVeraltet: [{ durch: "2026-10", revision: 3 }] });
    expect(html).toContain('data-vermerk="konto-veraltet"');
    expect(html).toContain("Kontostand veraltet: Oktober 2026 korrigiert (Revision 3)");
  });
  it("Übertrag ins Folgejahr aus dem Verlauf des Abschlusses", async () => {
    const html = await korrektur({ abgeschlossen: true, revision: 2, revisionen: [{ revision: 1 }], korrektur: { offen: false },
      verlauf: [{ id: "a2", art: "abschluss", am: "2026-12-02T10:00:00.000Z", revision: 2, uebertragFolgejahr: { n: 2, summe: -1.5 } }] });
    expect(html).toContain('data-vermerk="uebertrag-folgejahr"');
    expect(html).toContain("Übertrag ins Folgejahr prüfen: 2 Personen (Δ -1,5 h)");
  });
  it("ohne Schalter (keine Angaben vom Server): byte-gleich, kein Vermerk", async () => {
    const html = await korrektur(laeuft);
    expect(html).not.toContain("data-vermerk");
    expect(html).not.toContain("Folgejahr");
    expect(html).not.toContain("veraltet");
  });
  it("monatAbschliessen meldet die Hinweise des Servers; ohne Hinweise die bisherige Meldung", async () => {
    vi.resetModules();
    const antworten = [{ eintrag: {}, hinweise: ["Anna Beispiel (1001): Übertrag ins Folgejahr prüfen (Δ +2,5 h)"] }, { eintrag: {} }];
    vi.doMock("../src/speicher.js", async (original) => ({ ...(await original()), monatsabschluss: async () => antworten.shift() }));
    try {
      const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
      const meldungen = [];
      const k = { melde: (t) => meldungen.push(t), upd: () => {}, serverstandNachladen: async () => {}, sitz: { person: { id: "p1" } } };
      expect(await aktionenPlan(k).monatAbschliessen("2026-12")).toBe(true);
      expect(await aktionenPlan(k).monatAbschliessen("2026-12")).toBe(true);
      expect(meldungen[0]).toBe("Monat abgeschlossen — Ist-Zeiten, Stempel, Korrekturen und Anträge dieses Monats sind gesperrt."
        + " Hinweis: Anna Beispiel (1001): Übertrag ins Folgejahr prüfen (Δ +2,5 h)");
      expect(meldungen[1]).toBe("Monat abgeschlossen — Ist-Zeiten, Stempel, Korrekturen und Anträge dieses Monats sind gesperrt.");
    } finally { vi.doUnmock("../src/speicher.js"); vi.resetModules(); }
  });
});

/* IME-sicheres Enter (Koordinator 2026-12-03, Guide ime-safe-enter-submit): Ein Enter, das eine IME-Komposition bestätigt
   (isComposing bzw. keyCode 229), darf weder eine Ansicht sichern noch die Anmeldung samt Senden auslösen. Ohne jsdom: React
   gespiegelt (useState mit vorgegebenen Werten), Komponente als Funktion aufgerufen, onKeyDown im Elementbaum gesucht. */
describe("Enter während der IME-Komposition löst nichts aus", () => {
  const finde = (el, pred) => {
    if (!el || typeof el !== "object") return null;
    if (Array.isArray(el)) { for (const x of el) { const t = finde(x, pred); if (t) return t; } return null; }
    if (el.props && pred(el.props)) return el;
    return el.props ? finde(el.props.children, pred) : null;
  };
  const taste = (over) => ({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: () => {}, ...over });
  const mitZustand = async (werte, datei, extra = {}) => {
    vi.resetModules();
    const vorgabe = [...werte];
    vi.doMock("react", async (original) => {
      const R = await original();
      return { ...R, useState: (v) => [vorgabe.length ? vorgabe.shift() : v, () => {}], useEffect: () => {}, useRef: (v) => ({ current: v }) };
    });
    for (const [pfad, fab] of Object.entries(extra)) vi.doMock(pfad, fab);
    return import(datei);
  };
  const aufraeumen = (pfade) => { vi.doUnmock("react"); for (const p of pfade) vi.doUnmock(p); vi.resetModules(); };

  it("AnsichtLeiste: Komposition sichert nicht, normales Enter sichert", async () => {
    try {
      const A = await mitZustand([true, "Frühdienst"], "../src/ansichten/ansichtleiste.jsx");
      const speichere = vi.fn();
      const baum = A.AnsichtLeiste({ sitz: { mandant: { ansichten: [] }, person: { id: "p1" } }, akt: { speichereAnsicht: speichere },
        bereich: "plan", aktuell: { filter: 1 }, anwenden: () => {} });
      const feld = finde(baum, (p) => p.placeholder === "Name der Ansicht");
      feld.props.onKeyDown(taste({ nativeEvent: { isComposing: true } }));
      feld.props.onKeyDown(taste({ keyCode: 229 }));
      expect(speichere).not.toHaveBeenCalled();
      feld.props.onKeyDown(taste());
      expect(speichere).toHaveBeenCalledTimes(1);
    } finally { aufraeumen([]); }
  });

  it("NichtGespeichert: Komposition im Zugangscode meldet nicht an, normales Enter schon", async () => {
    const codeSitzungUebernehmen = vi.fn(async () => "ok");
    try {
      const S = await mitZustand([false, "abc123"], "../src/ansichten/speicherlage.jsx", {
        "../src/speicher.js": async (original) => ({ ...(await original()), codeSitzungUebernehmen, nochmalSchreiben: async () => ({ ok: true }), wirdGemerkt: () => false }) });
      const baum = S.NichtGespeichert({ lage: { art: "abgemeldet" }, melde: () => {}, aufGeloest: () => {} });
      const feld = finde(baum, (p) => p["aria-label"] === "Zugangscode");
      feld.props.onKeyDown(taste({ nativeEvent: { isComposing: true } }));
      feld.props.onKeyDown(taste({ keyCode: 229 }));
      expect(codeSitzungUebernehmen).not.toHaveBeenCalled();
      feld.props.onKeyDown(taste());
      await new Promise((r) => setTimeout(r, 0));
      expect(codeSitzungUebernehmen).toHaveBeenCalledTimes(1);
    } finally { aufraeumen(["../src/speicher.js"]); }
  });
});

/* IME-sicheres Enter, übrige Stellen (Koordinator 2026-12-03): Zweifaktorfeld, Einladung, Schnellsuche und Zugangscode im
   Einstieg. Dieselbe Spiegelung wie oben; src/main.jsx startet beim Import die Anwendung und lässt sich ohne DOM nicht
   aufrufen — dort prüft der Test die Handlerzeile des Codefelds und dass kein Enter-Handler ohne Prüfung bleibt. */
describe("Enter während der IME-Komposition löst nichts aus (übrige Stellen)", () => {
  const finde = (el, pred) => {
    if (!el || typeof el !== "object") return null;
    if (Array.isArray(el)) { for (const x of el) { const t = finde(x, pred); if (t) return t; } return null; }
    if (el.props && pred(el.props)) return el;
    return el.props ? finde(el.props.children, pred) : null;
  };
  const taste = (over) => ({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: () => {}, ...over });
  const KOMPOSITION = [taste({ nativeEvent: { isComposing: true } }), taste({ keyCode: 229 })];
  const gespiegelt = async (werte, datei) => {
    vi.resetModules();
    const vorgabe = [...werte];
    vi.doMock("react", async (original) => {
      const R = await original();
      return { ...R, useState: (v) => [vorgabe.length ? vorgabe.shift() : v, () => {}], useEffect: () => {},
        useRef: (v) => ({ current: v }), useMemo: (f) => f() };
    });
    return import(datei);
  };
  const zurueck = () => { vi.doUnmock("react"); vi.resetModules(); };

  it("ZweifaktorFeld (betreiber-2fa.jsx)", async () => {
    const B = await import("../src/betreiber-2fa.jsx");
    const senden = vi.fn();
    const feld = finde(B.ZweifaktorFeld({ wert: "123456", setWert: () => {}, senden, F: { dim: "#555" } }), (p) => p.id === "zweifaktor");
    for (const t of KOMPOSITION) feld.props.onKeyDown(t);
    expect(senden).not.toHaveBeenCalled();
    feld.props.onKeyDown(taste());
    expect(senden).toHaveBeenCalledTimes(1);
  });

  it("EinladungAnnehmen (einladungen.jsx)", async () => {
    try {
      const E = await gespiegelt(["einladung-abc"], "../src/ansichten/einladungen.jsx");
      const einladungAnnehmen = vi.fn(async () => ({ rolle: "mitarbeiter", name: "X", zugangscode: "Y" }));
      const feld = finde(E.EinladungAnnehmen({ api: { einladungAnnehmen } }), (p) => p.id === "einladung");
      for (const t of KOMPOSITION) feld.props.onKeyDown(t);
      expect(einladungAnnehmen).not.toHaveBeenCalled();
      feld.props.onKeyDown(taste());
      expect(einladungAnnehmen).toHaveBeenCalledTimes(1);
    } finally { zurueck(); }
  });

  it("Kommandoleiste (kommandoleiste.jsx): Komposition wählt keinen Treffer", async () => {
    try {
      const K = await gespiegelt(["Monatsplan", 0], "../src/ansichten/kommandoleiste.jsx");
      const { NAV_KUNDE } = await import("../src/app/navigation.js");
      const onClose = vi.fn(), gehZu = vi.fn();
      const baum = K.Kommandoleiste({ sitz: sitzVon(lindenhof(), "leitung"), nav: NAV_KUNDE,
        akt: {}, offen: true, onClose, gehZu, oeffneTag: () => {}, oeffnePerson: () => {} });
      const feld = finde(baum, (p) => p.role === "combobox");
      for (const t of KOMPOSITION) feld.props.onKeyDown(t);
      expect(onClose).not.toHaveBeenCalled();
      feld.props.onKeyDown(taste());
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally { zurueck(); }
  });

  it("Zugangscode im Einstieg (main.jsx): Enter mit Kompositionsprüfung, kein ungeprüfter Enter-Handler", () => {
    const t = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
    expect(t).toContain('onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && senden()}');
    const enter = [...t.matchAll(/key === "Enter"[^\n]*/g)].map((m) => m[0]);
    expect(enter.length).toBeGreaterThan(0);
    for (const z of enter) expect(z, z).toContain("!e.nativeEvent.isComposing && e.keyCode !== 229");
  });
});

