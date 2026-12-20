/* ==========================================================================
   Personen im Zeitraum (W1-Livelauf, Befunde 3 und 4, 2026-12-03)

   Zeitraumansichten zählten Personen an EINEM Stichtag: die Jahresansicht am 15.06. (Eintritt danach fehlte im ganzen
   laufenden Jahr), der Personaleinsatz am Monatsersten (Eintritt mitten im Monat fehlte, ebenso die Monatskopfzahl im
   Monatsplan und der CSV-Export). Richtig ist: Wer an irgendeinem Tag des Zeitraums beschäftigt ist, gehört dazu —
   Eintritt mitten im Zeitraum ebenso wie Austritt mitten im Zeitraum; zur Einheit gehört, wer ihr an einem dieser Tage
   angehört. Tage außerhalb der Beschäftigung sind im Personaleinsatz nicht bearbeitbar.

   Rechte unverändert (nur Auswahl der Zeilen). Nur synthetische Daten.
   Aufruf: TZ=UTC npx vitest run pruefungen/w2-zeitraum-personen.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { imDienstZeitraum, einheitenImZeitraum } from "../server/lib/fachpruefung.mjs";
import { demobestand, aktiveImZeitraum } from "../src/lib/fachlogik.js";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";
import { Jahresansicht } from "../src/ansichten/jahresansicht.jsx";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";

const P = (x) => ({ id: "p1", status: "aktiv", eintritt: "2020-01-01", austritt: null, zugehoerigkeit: [{ ab: "", einheitId: "E1" }], ...x });

describe("imDienstZeitraum: beschäftigt an irgendeinem Tag von–bis", () => {
  it("Eintritt mitten im Zeitraum zählt, Eintritt danach nicht", () => {
    expect(imDienstZeitraum(P({ eintritt: "2026-09-01" }), "2026-01-01", "2026-12-31")).toBe(true);
    expect(imDienstZeitraum(P({ eintritt: "2026-11-15" }), "2026-11-01", "2026-11-30")).toBe(true);
    expect(imDienstZeitraum(P({ eintritt: "2026-12-01" }), "2026-11-01", "2026-11-30")).toBe(false);
    expect(imDienstZeitraum(P({ eintritt: "2026-11-30" }), "2026-11-01", "2026-11-30"), "Eintritt am letzten Tag").toBe(true);
  });
  it("Austritt mitten im Zeitraum zählt, Austritt davor nicht", () => {
    expect(imDienstZeitraum(P({ austritt: "2026-11-10" }), "2026-11-01", "2026-11-30")).toBe(true);
    expect(imDienstZeitraum(P({ austritt: "2026-11-01" }), "2026-11-01", "2026-11-30"), "Austritt am ersten Tag").toBe(true);
    expect(imDienstZeitraum(P({ austritt: "2026-10-31" }), "2026-11-01", "2026-11-30")).toBe(false);
  });
  it("wie imDienst: ohne Eintritt (null/leer) und gesperrt nie", () => {
    expect(imDienstZeitraum(P({ eintritt: null }), "2026-01-01", "2026-12-31")).toBe(false);
    expect(imDienstZeitraum(P({ eintritt: "" }), "2026-01-01", "2026-12-31")).toBe(false);
    expect(imDienstZeitraum(P({ status: "gesperrt" }), "2026-01-01", "2026-12-31")).toBe(false);
    expect(imDienstZeitraum(P({ eintritt: undefined }), "2026-01-01", "2026-12-31"), "Eintritt unbekannt (Altbestand)").toBe(true);
  });
});

describe("einheitenImZeitraum: Einheiten, denen die Person an einem Beschäftigungstag angehört", () => {
  it("Zugehörigkeit ab Eintritt mitten im Zeitraum", () => {
    expect(einheitenImZeitraum(P({ eintritt: "2026-09-01", zugehoerigkeit: [{ ab: "2026-09-01", einheitId: "E2" }] }),
      "2026-01-01", "2026-12-31")).toEqual(["E2"]);
  });
  it("Wechsel im Zeitraum: beide Einheiten; Wechsel nach dem Zeitraum: nur die alte", () => {
    const p = P({ zugehoerigkeit: [{ ab: "", einheitId: "E1" }, { ab: "2026-11-15", einheitId: "E2" }] });
    expect(einheitenImZeitraum(p, "2026-11-01", "2026-11-30").sort()).toEqual(["E1", "E2"]);
    expect(einheitenImZeitraum(p, "2026-10-01", "2026-10-31")).toEqual(["E1"]);
    expect(einheitenImZeitraum(p, "2026-12-01", "2026-12-31")).toEqual(["E2"]);
  });
  it("Wechsel nach dem Austritt zählt nicht; ohne Beschäftigung keine Einheit", () => {
    const p = P({ austritt: "2026-11-10", zugehoerigkeit: [{ ab: "", einheitId: "E1" }, { ab: "2026-11-20", einheitId: "E2" }] });
    expect(einheitenImZeitraum(p, "2026-11-01", "2026-11-30")).toEqual(["E1"]);
    expect(einheitenImZeitraum(P({ eintritt: "2027-01-01" }), "2026-11-01", "2026-11-30")).toEqual([]);
  });
});

describe("Ansichten zeigen Personen mit Eintritt/Austritt im Zeitraum", () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-01T09:00:00.000Z"), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
  afterEach(() => { vi.useRealTimers(); });
  const akt = new Proxy({}, { get: () => () => {} });

  const aufbau = () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const eid = m.einheiten[0].id;
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const imTeam = m.personen.filter((p) => p.rolle === "mitarbeiter" && (p.zugehoerigkeit || []).some((z) => z.einheitId === eid));
    const [neu, weg] = imTeam;
    Object.assign(neu, { vorname: "Nora", nachname: "Neueintritt" });
    Object.assign(weg, { vorname: "Arne", nachname: "Austritt" });
    return { db, m, eid, neu, weg, sitz: { rolle: "leitung", db, mandant: m, person: { ...leitung, bereich: "ALLE" } } };
  };

  it("Personaleinsatz: Eintritt am 15. und Austritt am 10. des Monats erscheinen; Tage außerhalb nicht bearbeitbar", () => {
    const { neu, weg, eid, sitz } = aufbau();
    Object.assign(neu, { eintritt: "2026-11-15", zugehoerigkeit: [{ ab: "2026-11-15", einheitId: eid }] });
    weg.austritt = "2026-11-10";
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-11", setYm() {}, akt, oeffnePerson() {} }));
    expect(html).toContain("Neueintritt, Nora");
    expect(html).toContain("Austritt, Arne");
    /* Vor dem Eintritt / nach dem Austritt: keine Schaltfläche, Name sagt warum. */
    expect(html).not.toMatch(/role="button"[^>]*aria-label="[^"]*Neueintritt, Nora am 14\.11\./);
    expect(html).toMatch(/aria-label="Neueintritt, Nora am 14\.11\.: nicht beschäftigt"/);
    expect(html).toMatch(/role="button"[^>]*aria-label="[^"]*Neueintritt, Nora am 15\.11\./);
    expect(html).toMatch(/aria-label="Austritt, Arne am 11\.11\.: nicht beschäftigt"/);
    expect(html).toMatch(/role="button"[^>]*aria-label="[^"]*Austritt, Arne am 10\.11\./);
  });

  it("Personaleinsatz: Eintritt im Folgemonat und Austritt im Vormonat erscheinen nicht", () => {
    const { neu, weg, eid, sitz } = aufbau();
    Object.assign(neu, { eintritt: "2026-12-01", zugehoerigkeit: [{ ab: "2026-12-01", einheitId: eid }] });
    weg.austritt = "2026-10-31";
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-11", setYm() {}, akt, oeffnePerson() {} }));
    expect(html).not.toContain("Neueintritt, Nora");
    expect(html).not.toContain("Austritt, Arne");
  });

  it("Jahresansicht: Eintritt nach dem 15.06. und Austritt vor dem 15.06. erscheinen im laufenden Jahr", () => {
    const { neu, weg, eid, sitz } = aufbau();
    Object.assign(neu, { eintritt: "2026-09-01", zugehoerigkeit: [{ ab: "2026-09-01", einheitId: eid }] });
    weg.austritt = "2026-03-31";
    const html = renderToStaticMarkup(h(Jahresansicht, { sitz, ym: "2026-11", oeffnePerson() {} }));
    expect(html).toContain("Neueintritt");
    expect(html).toContain("Austritt");
  });

  it("aktiveImZeitraum: zwischengespeichert, Monatsplan-Kopfzahl und CSV-Export nutzen den Zeitraum", () => {
    const { m } = aufbau();
    expect(aktiveImZeitraum(m, "2026-11-01", "2026-11-30")).toBe(aktiveImZeitraum(m, "2026-11-01", "2026-11-30"));
    const lies = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    expect(lies("src/ansichten/monatsplan.jsx")).not.toMatch(/aktive\(m, tage\[0\]\)/);
    expect(lies("src/app/aktionen/ausgaben.js")).not.toMatch(/aktive\(m, tage\[0\]\)/);
    expect(lies("src/ansichten/einsatzplan.jsx")).not.toMatch(/aktive\(m, tage\[0\]\)/);
    expect(lies("src/ansichten/jahresansicht.jsx")).not.toMatch(/-06-15/);
    expect(lies("src/komponenten/uebersichten-daten.js"), "belastungJePerson über den Zeitraum")
      .toMatch(/function belastungJePerson\(m, von, bis[^]*?aktiveImZeitraum\(m, von, bis\)/);
  });
});

/* W9-B3 (2): Wer das Eintrittsdatum in der Personalakte nach vorn verlegt, verlegt den Beginn der ersten Zugehörigkeit mit —
   sonst gehört die Person zwischen neuem Eintritt und alter Zugehörigkeit keiner Schichtgruppe an und bleibt unplanbar
   (Selbststart: Zugehörigkeit ab Starttag). Spätere Versetzungen bleiben unberührt; ein späterer Eintritt ändert nichts. */
describe("setzeEintritt zieht den Beginn der ersten Zugehörigkeit mit (W9-B3)", () => {
  const mitAktion = (p) => {
    const st = { m: { personen: [p] } };
    return { st, akt: aktionenPlan({ mUpd: (fn) => { st.m = fn(st.m); }, melde: () => {}, sitz: {}, jetzt: () => new Date() }) };
  };
  const person = () => ({ id: "w2-start", eintritt: "2026-12-03", status: "aktiv",
    zugehoerigkeit: [{ ab: "2026-12-03", einheitId: "E1" }, { ab: "2027-02-01", einheitId: "E2" }] });
  it("vorverlegt: erste Zugehörigkeit ab dem neuen Eintritt, die Versetzung bleibt", () => {
    const { st, akt } = mitAktion(person());
    akt.setzeEintritt("w2-start", "19.11.2026");
    const p = st.m.personen[0];
    expect(p.eintritt).toBe("2026-11-19");
    expect(p.zugehoerigkeit).toEqual([{ ab: "2026-11-19", einheitId: "E1" }, { ab: "2027-02-01", einheitId: "E2" }]);
    expect(einheitenImZeitraum(p, "2026-11-01", "2026-11-30")).toEqual(["E1"]);
  });
  it("nach hinten verlegt: Zugehörigkeit unverändert", () => {
    const { st, akt } = mitAktion(person());
    akt.setzeEintritt("w2-start", "10.12.2026");
    expect(st.m.personen[0].eintritt).toBe("2026-12-10");
    expect(st.m.personen[0].zugehoerigkeit).toEqual(person().zugehoerigkeit);
  });
});

/* Review W14 L-1: Die Verlegung ist nicht still — ein Hinweis nennt sie und ab wann neu berechnet wird. Reicht sie in einen
   Monat mit freigegebenem Plan, wird zuerst nachgefragt; ohne Zusage bleibt alles unverändert. */
describe("setzeEintritt: Hinweis und Rückfrage bei freigegebenem Monat (W14 L-1)", () => {
  const person = () => ({ id: "w2-l1", vorname: "Lea", nachname: "Start", eintritt: "2026-12-03", status: "aktiv",
    zugehoerigkeit: [{ ab: "2026-12-03", einheitId: "E1" }] });
  const mit = (freigaben, antwort) => {
    const st = { m: { personen: [person()], freigaben } };
    const meldungen = [];
    const fragen = [];
    vi.stubGlobal("window", { confirm: (t) => { fragen.push(t); return antwort; } });
    const akt = aktionenPlan({ mUpd: (fn) => { st.m = fn(st.m); }, melde: (t) => meldungen.push(t), sitz: { mandant: st.m }, jetzt: () => new Date() });
    return { st, akt, meldungen, fragen };
  };
  afterEach(() => { vi.unstubAllGlobals(); });
  it("ohne Freigabe: verlegt, ohne Rückfrage, mit Hinweis", () => {
    const { st, akt, meldungen, fragen } = mit({}, false);
    akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(fragen).toEqual([]);
    expect(st.m.personen[0].zugehoerigkeit).toEqual([{ ab: "2026-11-19", einheitId: "E1" }]);
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toMatch(/^Lea Start: Eintritt 19\.11\.(2026)? — erste Zugehörigkeit von 03\.12\.(2026)? auf 19\.11\.(2026)? verlegt, Dienste ab 19\.11\.(2026)? neu berechnet\.$/);
  });
  it("freigegebener Monat, Rückfrage abgelehnt: nichts geändert", () => {
    const { st, akt, meldungen, fragen } = mit({ "2026-11": { stand: 1 } }, false);
    akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(fragen).toHaveLength(1);
    expect(fragen[0]).toMatch(/freigegebene Plan für November 2026/);
    expect(st.m.personen[0]).toEqual(person());
    expect(meldungen[0]).toMatch(/nicht geändert/);
  });
  it("freigegebener Monat, Rückfrage bestätigt: verlegt mit Hinweis", () => {
    const { st, akt, meldungen, fragen } = mit({ "2026-11": { stand: 1 } }, true);
    akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(fragen).toHaveLength(1);
    expect(st.m.personen[0]).toMatchObject({ eintritt: "2026-11-19", zugehoerigkeit: [{ ab: "2026-11-19", einheitId: "E1" }] });
    expect(meldungen.at(-1)).toMatch(/verlegt, Dienste ab/);
  });
  it("Freigabe nur außerhalb der Verlegung (Oktober, Januar): keine Rückfrage; Dezember (1.–2.12. betroffen): Rückfrage", () => {
    const { st, akt, fragen } = mit({ "2026-10": { stand: 1 }, "2027-01": { stand: 1 } }, false);
    akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(fragen).toEqual([]);
    expect(st.m.personen[0].eintritt).toBe("2026-11-19");
    const dez = mit({ "2026-12": { stand: 1 } }, false);
    dez.akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(dez.fragen[0]).toMatch(/Dezember 2026/);
    expect(dez.st.m.personen[0]).toEqual(person());
  });
  it("ohne Rückfrage-Möglichkeit (kein window) und freigegebener Monat: fail-safe nichts geändert", () => {
    const { st, akt } = mit({ "2026-11": { stand: 1 } }, false);
    vi.unstubAllGlobals();
    akt.setzeEintritt("w2-l1", "19.11.2026");
    expect(st.m.personen[0]).toEqual(person());
  });
});

/* Review W14 L-2: Ein Eintritt vor der ersten Zugehörigkeit, der am Client vorbei kommt (Import, voller Schreibweg), wird
   serverseitig nicht still verlegt (Freigaben verlangten eine Rückfrage), sondern in der Planungsreife als Hinweis genannt. */
describe("Planungsreife: Eintritt vor der ersten Zugehörigkeit (W14 L-2)", () => {
  const daten = (p) => ({ personen: [p], dienstarten: [{ id: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, abwesenheiten: [], vorgaben: [], qualifikationen: [] });
  const P = (eintritt, ab) => ({ id: "w2-l2", eintritt, wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab, einheitId: "E1" }] });
  const luecke = (r) => r.luecken.find((l) => /erste Zugehörigkeit erst nach dem Eintritt/.test(l.text));
  it("Lücke im Zeitraum: Hinweis mit Behebung, keine Blockade", () => {
    const r = planungsreife(daten(P("2026-11-02", "2026-11-20")), { von: "2026-11-01", bis: "2026-11-30" });
    expect(luecke(r)).toMatchObject({ punkt: "personal", ids: ["w2-l2"], hinweis: true });
    expect(luecke(r).behebung).toMatch(/Eintrittsdatum erneut übernehmen/);
    expect(r.bereit).toBe(true);
  });
  it("Lücke außerhalb des Zeitraums oder Zugehörigkeit ab Eintritt: kein Hinweis", () => {
    expect(luecke(planungsreife(daten(P("2026-10-02", "2026-10-20")), { von: "2026-11-01", bis: "2026-11-30" }))).toBeUndefined();
    expect(luecke(planungsreife(daten(P("2026-11-02", "2026-11-02")), { von: "2026-11-01", bis: "2026-11-30" }))).toBeUndefined();
    expect(luecke(planungsreife(daten(P("2026-12-02", "2026-12-20")), { von: "2026-11-01", bis: "2026-11-30" }))).toBeUndefined();
  });
});
