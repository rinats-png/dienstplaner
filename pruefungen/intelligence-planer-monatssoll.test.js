/* ==========================================================================
   MONATSSOLL NACH ARBEITSZEIT- UND SCHICHTMODELL (Betreiberentscheidung, Planer Nr. 3; server/lib/monatssoll.mjs)

   1. Ohne Modell (Springer, außerhalb des Schichtdiensts, Betrieb ohne Folge, Folge nur aus freien Tagen): auf den Cent die bisherige
      Rechnung (Wochenstunden / 5 je Werktag Mo–Fr ohne Feiertag) — Vergleich mit einer eigenen Nachrechnung über zwei Jahre.
   2. Schichtfolge: Soll an den Diensttagen der Folge, Tagessoll = Wochenstunden / Arbeitstage der Folge je Woche. Eine ganze Folge
      ergibt genau die Wochenstunden je Woche (jeder Versatz); der Monat folgt den Diensttagen; Feiertag nur an einem Diensttag.
   3. Teilzeit in der Folge: Quote (gleiches Tagessoll wie Vollzeit, weniger Tage) und feste Wochentage.
   4. Arbeitszeitverteilung: eigene Arbeitstage; Mo–Fr ohne Stundenangabe unverändert; hinterlegte Stunden im Verhältnis.
   5. Eigenes Schichtmodell bei eingeschalteter Planwirkung.
   6. Eine Rechenstelle: sollStunden (Planer, Stundenkonto, Zeitkonten, Zeitnachweis) = sollMonat; Teilmonat = sollZeitraum; kein
      zweites „Wochenstunden / 5“-Soll in server/lib und src/lib.
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-monatssoll.test.js
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import * as F from "../src/lib/fachlogik.js";
import { sollMonat, sollZeitraum, sollTag, sollGrundlagen } from "../server/lib/monatssoll.mjs";
import * as IE from "../server/lib/isteinfrieren.mjs";
import { sollStunden, kontoPrognose, istStunden } from "../server/lib/engine/plan.mjs";
import { zeitkontenZeilen } from "../src/lib/zeitkonten.js";
import { feiertag } from "../server/lib/feiertage.mjs";
import { schichtmodellWirkungSetzen, imDienst } from "../server/lib/fachpruefung.mjs";
import { addDays, dow, dim_, pad } from "../server/lib/regelwerk.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

afterEach(() => schichtmodellWirkungSetzen(false));

/** V4-Folge der Demo-Vorlage: 21 Dienste in 28 Tagen (5,25 je Woche). */
const V4 = ["N", "-", "-", "F", "S", "S", "S", "-", "N", "N", "N", "N", "-", "-", "F", "F", "F", "S", "-", "F", "F", "S", "S", "S", "-", "F", "N", "N"];

function betrieb({ zyklus = V4, person = {}, versatzTage = 0 } = {}) {
  const m = leererMandant("Erfunden", "sonstige");
  m.bundesland = "HE";
  const d0 = m.dienstarten[0];
  m.dienstarten = ["F", "S", "N"].map((id) => ({ ...d0, id, kurz: id, name: id, start: "06:00", ende: "14:30", pause: 30 }));
  m.zyklus = zyklus ? { tage: zyklus } : null;
  m.anker = "2025-12-29";                                                     // ein Montag
  m.einheiten = [{ ...m.einheiten[0], versatzTage }];
  m.einstellungen = { ...m.einstellungen, sollWochenstunden: 38.5 };
  const p = { id: "p1", vorname: "Erfundene", nachname: "Person", eintritt: "2025-01-01", wochenstunden: 38.5, imSchichtdienst: true,
    urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, bereich: m.einheiten[0].id,
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: m.einheiten[0].id }], ...person };
  m.personen = [p];
  m.abwesenheiten = []; m.abweichungen = {};
  return { m, p };
}
/** Die bisherige Rechnung, eigenständig nachgerechnet. */
function sollAlt(m, p, ym) {
  const [y, mo] = ym.split("-").map(Number); let t = 0;
  for (let i = 1; i <= dim_(y, mo - 1); i++) { const d = `${ym}-${pad(i)}`; if (imDienst(p, d) && dow(d) < 5 && !feiertag(d, "HE")) t++; }
  return Math.round(p.wochenstunden / 5 * t * 100) / 100;
}
const monate = (von, n) => { const l = []; let [y, mo] = von.split("-").map(Number); for (let i = 0; i < n; i++) { l.push(`${y}-${pad(mo)}`); if (++mo > 12) { mo = 1; y++; } } return l; };

describe("1. ohne Modell: auf den Cent die bisherige Rechnung", () => {
  const faelle = [
    ["Springer", betrieb({ person: { springer: true, wochenstunden: 32 } })],
    ["außerhalb des Schichtdiensts", betrieb({ person: { imSchichtdienst: false } })],
    ["Betrieb ohne Schichtfolge", betrieb({ zyklus: null })],
    ["Folge nur aus freien Tagen", betrieb({ zyklus: ["-", "-", "-", "-", "-", "-", "-"] })],
    ["ohne Einheit", betrieb({ person: { zugehoerigkeit: [] } })],
    ["Eintritt im Monat", betrieb({ person: { springer: true, eintritt: "2026-03-17" } })],
  ];
  for (const [name, { m, p }] of faelle) it(`${name}: 24 Monate gleich, Grundlage „werktage“`, () => {
    for (const ym of monate("2026-01", 24)) {
      expect(sollMonat(m, p, ym), ym).toBe(sollAlt(m, p, ym));
      expect(sollStunden(m, p, ym), ym).toBe(sollAlt(m, p, ym));
    }
    expect(sollTag(m, p, "2027-01-04").grundlage).toBe("werktage");
    expect(sollGrundlagen(m, p, "2027-01")).toMatchObject({ folge: 0, verteilung: 0 });
  });
  it("Januar 2027, 38,5 h: 20 Werktage ohne Neujahr = 154 h", () => {
    const { m, p } = betrieb({ person: { springer: true } });
    expect(sollMonat(m, p, "2027-01")).toBe(154);
  });
});

describe("2. Schichtfolge: Soll aus der Folge", () => {
  it("eine ganze Folge ohne Feiertag ergibt die Wochenstunden je Woche — für jeden Versatz der Einheit", () => {
    for (let v = 0; v < 28; v++) {
      const { m, p } = betrieb({ versatzTage: v });
      /* 01.02.–28.02.2027: 28 Tage ohne gesetzlichen Feiertag in Hessen. */
      expect(sollZeitraum(m, p, "2027-02-01", "2027-02-28"), `Versatz ${v}`).toBe(154);
      expect(sollMonat(m, p, "2027-02"), `Versatz ${v}`).toBe(154);
    }
  });
  it("Tagessoll = Wochenstunden / Arbeitstage je Woche (38,5 / 5,25), nur an Diensttagen der Folge", () => {
    const { m, p } = betrieb();
    /* Anker Mo 29.12.2025 = Zyklustag 0; 01.02.2027 liegt 399 Tage danach: Zyklustag 399 mod 28 = 7 („-“), 02.02. = 8 („N“). */
    expect(sollTag(m, p, "2027-02-01")).toEqual({ grundlage: "folge", arbeitstag: false, feiertag: false, stunden: 0 });
    const t = sollTag(m, p, "2027-02-02");
    expect(t.grundlage).toBe("folge");
    expect(t.arbeitstag).toBe(true);
    expect(t.stunden).toBeCloseTo(38.5 / 5.25, 10);
    /* Auch am Wochenende: Sa 06.02. ist Zyklustag 12 („-“), So 07.02. Zyklustag 13 („-“), Sa 13.02. Zyklustag 19 („F“). */
    expect(sollTag(m, p, "2027-02-13").stunden).toBeCloseTo(38.5 / 5.25, 10);
  });
  it("der Monat folgt den Diensttagen der Folge: Januar 2027 mit 23 bzw. 21 Diensttagen ohne Feiertag (bisher 154 h)", () => {
    const zaehlen = (m, p) => { let n = 0; for (let i = 1; i <= 31; i++) { const d = `2027-01-${pad(i)}`; if (F.personTag(m, p, d).plan && !feiertag(d, "HE")) n++; } return n; };
    const werte = new Set();
    for (let v = 0; v < 28; v++) {
      const { m, p } = betrieb({ versatzTage: v });
      const n = zaehlen(m, p);
      expect(sollMonat(m, p, "2027-01"), `Versatz ${v}`).toBe(Math.round(38.5 / 5.25 * n * 100) / 100);
      werte.add(n);
    }
    /* 31 Tage decken je nach Lage 22 bis 24 Diensttage; Neujahr nimmt einen, wenn es ein Diensttag ist. */
    expect(Math.min(...werte)).toBeGreaterThanOrEqual(21);
    expect(Math.max(...werte)).toBeLessThanOrEqual(24);
  });
  it("Feiertag: mindert das Soll nur an einem Diensttag der Folge (Neujahr 2027, Freitag)", () => {
    /* Zyklustag am 01.01.2027: 368 Tage nach dem Anker ⇒ 368 mod 28 = 4 („S“, Dienst). Mit Versatz 3: Zyklustag 7 („-“, frei). */
    const dienst = betrieb(), frei = betrieb({ versatzTage: 3 });
    expect(sollTag(dienst.m, dienst.p, "2027-01-01")).toEqual({ grundlage: "folge", arbeitstag: true, feiertag: true, stunden: 0 });
    expect(sollTag(frei.m, frei.p, "2027-01-01")).toEqual({ grundlage: "folge", arbeitstag: false, feiertag: true, stunden: 0 });
    /* Die Woche 28.12.2026–03.01.2027 je Lage: Diensttage ohne den Feiertag. */
    for (const { m, p } of [dienst, frei]) {
      let n = 0;
      for (let d = "2026-12-28"; d <= "2027-01-03"; d = addDays(d, 1)) if (F.personTag(m, p, d).plan && d !== "2027-01-01") n++;
      expect(sollZeitraum(m, p, "2026-12-28", "2027-01-03")).toBe(Math.round(38.5 / 5.25 * n * 100) / 100);
    }
  });
  it("über ein Jahr: im Mittel die Wochenstunden je Woche, abzüglich der Feiertage an Diensttagen", () => {
    const { m, p } = betrieb();
    let jahr = 0, feiertageAnDienst = 0;
    for (const ym of monate("2027-01", 12)) jahr += sollMonat(m, p, ym);
    for (let d = "2027-01-01"; d <= "2027-12-31"; d = addDays(d, 1)) if (F.personTag(m, p, d).plan && feiertag(d, "HE")) feiertageAnDienst++;
    /* Die Diensttage eines Jahres weichen von 365 · 0,75 um höchstens die Lage im Zyklus ab (weniger als eine halbe Woche Soll). */
    expect(Math.abs(jahr + feiertageAnDienst * (38.5 / 5.25) - 38.5 * 365 / 7)).toBeLessThan(38.5 / 2);
  });
  it("Fünftagewoche Mo–Fr als Folge: dasselbe Soll wie bisher", () => {
    const { m, p } = betrieb({ zyklus: ["F", "F", "F", "F", "F", "-", "-"] });
    for (const ym of monate("2026-01", 24)) expect(sollMonat(m, p, ym), ym).toBe(sollAlt(m, p, ym));
    expect(sollTag(m, p, "2027-01-04").grundlage).toBe("folge");
  });
});

describe("3. Teilzeit in der Folge", () => {
  it("Quote: gleiches Tagessoll wie Vollzeit, weniger Tage; über viele Folgen die eigenen Wochenstunden", () => {
    const voll = betrieb(), halb = betrieb({ person: { wochenstunden: 19.25, teilzeit: { aktiv: true, modus: "quote" } } });
    let tageVoll = 0, tageHalb = 0, summe = 0;
    for (let d = "2027-02-01"; d <= "2027-08-15"; d = addDays(d, 1)) {            // 196 Tage = 7 Folgen
      const a = sollTag(voll.m, voll.p, d), b = sollTag(halb.m, halb.p, d);
      if (a.arbeitstag) tageVoll++;
      if (b.arbeitstag) { tageHalb++; expect(a.arbeitstag, d).toBe(true); }
      if (b.arbeitstag && !b.feiertag) expect(b.stunden).toBeCloseTo(38.5 / 5.25, 10);
      summe += b.arbeitstag ? 38.5 / 5.25 : 0;
    }
    expect(tageVoll).toBe(147);
    expect(Math.abs(tageHalb - 73.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(summe - 19.25 * 28)).toBeLessThanOrEqual(38.5 / 5.25);
  });
  it("feste Wochentage: Folge jeden Tag, Arbeit Mo–Mi, 24 h ⇒ 8 h an Mo, Di, Mi", () => {
    const { m, p } = betrieb({ zyklus: ["F"], person: { wochenstunden: 24, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] } } });
    expect(sollTag(m, p, "2027-02-01").stunden).toBeCloseTo(8, 10);          // Montag
    expect(sollTag(m, p, "2027-02-03").stunden).toBeCloseTo(8, 10);          // Mittwoch
    expect(sollTag(m, p, "2027-02-04")).toMatchObject({ grundlage: "folge", arbeitstag: false, stunden: 0 });
    expect(sollMonat(m, p, "2027-02")).toBe(96);                               // vier Wochen
  });
  it("feste Wochentage in der V4-Folge: über vier Wochen die eigenen Wochenstunden, für jeden Versatz", () => {
    for (let v = 0; v < 28; v += 3) {
      const { m, p } = betrieb({ versatzTage: v, person: { wochenstunden: 20, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 2, 4] } } });
      expect(sollZeitraum(m, p, "2027-02-01", "2027-02-28"), `Versatz ${v}`).toBe(80);
    }
  });
});

describe("4. Arbeitszeitverteilung (ohne Schichtfolge)", () => {
  const mit = (azv, extra = {}) => betrieb({ person: { springer: true, wochenstunden: 24, arbeitszeitverteilung: azv, ...extra } });
  it("Mo–Fr ohne Stundenangabe: unverändert gegenüber bisher", () => {
    const { m, p } = mit([{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }], { wochenstunden: 38.5 });
    for (const ym of monate("2026-01", 24)) expect(sollMonat(m, p, ym), ym).toBe(sollAlt(m, p, ym));
    expect(sollTag(m, p, "2027-02-01").grundlage).toBe("verteilung");
  });
  it("drei Arbeitstage (Mo, Di, Do), 24 h: 8 h je Arbeitstag; Februar 2027 = 96 h wie bisher", () => {
    const { m, p } = mit([{ ab: "2025-01-01", tage: [0, 1, 3] }]);
    expect(sollTag(m, p, "2027-02-01").stunden).toBe(8);
    expect(sollTag(m, p, "2027-02-03")).toMatchObject({ grundlage: "verteilung", arbeitstag: false, stunden: 0 });
    expect(sollMonat(m, p, "2027-02")).toBe(96);
    expect(sollAlt(m, p, "2027-02")).toBe(96);
  });
  it("Feiertag an einem freien Tag mindert das Soll nicht mehr, an einem Arbeitstag um den ganzen Arbeitstag", () => {
    /* Mai 2027, Hessen: Christi Himmelfahrt Do 06.05., Pfingstmontag 17.05., Fronleichnam Do 27.05. (der 1. Mai ist ein Samstag). */
    const moDiMi = mit([{ ab: "2025-01-01", tage: [0, 1, 2] }]), miDoFr = mit([{ ab: "2025-01-01", tage: [2, 3, 4] }]);
    /* Mo, Di, Mi: 5 + 4 + 4 = 13 Tage, davon Pfingstmontag ⇒ 12 · 8 = 96 h. Bisher: 21 Werktage − 3 Feiertage = 18 · 4,8 = 86,4 h. */
    expect(sollMonat(moDiMi.m, moDiMi.p, "2027-05")).toBe(96);
    expect(sollAlt(moDiMi.m, moDiMi.p, "2027-05")).toBe(86.4);
    /* Mi, Do, Fr: 4 + 4 + 4 = 12 Tage, davon zwei Donnerstage Feiertag ⇒ 10 · 8 = 80 h. */
    expect(sollMonat(miDoFr.m, miDoFr.p, "2027-05")).toBe(80);
  });
  it("hinterlegte Stunden je Tag: im Verhältnis; die Woche ergibt immer die Wochenstunden", () => {
    const passend = mit([{ ab: "2025-01-01", tage: [0, 1, 3], stunden: { 0: 10, 1: 10, 3: 4 } }]);
    expect([0, 1, 2, 3].map((i) => sollTag(passend.m, passend.p, addDays("2027-02-01", i)).stunden)).toEqual([10, 10, 0, 4]);
    const abweichend = mit([{ ab: "2025-01-01", tage: [0, 1], stunden: { 0: 6, 1: 3 } }]);   // 9 h hinterlegt, Vertrag 24 h
    expect(sollZeitraum(abweichend.m, abweichend.p, "2027-02-01", "2027-02-07")).toBe(24);
    expect(sollTag(abweichend.m, abweichend.p, "2027-02-01").stunden).toBeCloseTo(16, 10);
  });
  it("Wechsel der Verteilung im Monat: jeder Tag nach dem geltenden Eintrag; vor dem ersten Eintrag wie bisher", () => {
    const { m, p } = mit([{ ab: "2027-02-15", tage: [0, 1, 3] }]);
    expect(sollTag(m, p, "2027-02-12")).toMatchObject({ grundlage: "werktage", stunden: 4.8 });
    expect(sollTag(m, p, "2027-02-15")).toMatchObject({ grundlage: "verteilung", stunden: 8 });
    expect(sollMonat(m, p, "2027-02")).toBe(Math.round((10 * 4.8 + 6 * 8) * 100) / 100);
  });
});

describe("5. eigenes Schichtmodell (Planwirkung eingeschaltet)", () => {
  it("Soll aus dem zugeordneten Modell statt aus der Betriebsfolge; ausgeschaltet gilt die Betriebsfolge", () => {
    const { m, p } = betrieb({ person: { wochenstunden: 30, schichtmodellZuordnungen: [{ id: "z1", modellId: "drei", gueltigAb: "2026-01-05", gueltigBis: null, versatz: 0 }] } });
    m.schichtmodelle = [{ id: "drei", name: "Drei", tage: ["F", "F", "F", "-", "-", "-", "-"] }];
    const aus = sollMonat(m, p, "2027-02");
    expect(aus).toBe(Math.round(30 / 5.25 * 21 * 100) / 100);
    schichtmodellWirkungSetzen(true);
    const frisch = { ...m };                                                    // neuer Stand: kein alter Zwischenspeicher
    expect(sollTag(frisch, p, "2027-02-01")).toMatchObject({ grundlage: "folge", arbeitstag: true });
    expect(sollTag(frisch, p, "2027-02-01").stunden).toBeCloseTo(10, 10);     // 30 h auf drei Tage
    expect(sollTag(frisch, p, "2027-02-04").stunden).toBe(0);
    expect(sollMonat(frisch, p, "2027-02")).toBe(120);
  });
});

describe("6. eine Rechenstelle", () => {
  it("isteinfrieren reicht dieselben Funktionen weiter; fachlogik liest sollStunden aus dem Rechenkern", () => {
    expect(IE.sollMonat).toBe(sollMonat);
    expect(IE.sollZeitraum).toBe(sollZeitraum);
    expect(F.sollStunden).toBe(sollStunden);
  });
  it("Planer-Soll, Stundenkonto und Zeitkonten lesen dasselbe Soll (Schichtfolge, Januar 2027)", () => {
    const { m, p } = betrieb();
    p.rolle = "mitarbeiter";
    mitTagesdatum("2026-12-17", () => {
      const soll = sollStunden(m, p, "2027-01");
      expect(soll).toBe(sollMonat(m, p, "2027-01"));
      expect(soll).not.toBe(sollAlt(m, p, "2027-01"));
      const ist = istStunden(m, p, "2027-01").gesamt;
      /* Der Februar verändert das Konto genau um Ist − Soll dieses Monats (auf die Zehntelstunde des Kontos). */
      const jan = kontoPrognose(m, p, "2027-01"), feb = kontoPrognose(m, p, "2027-02");
      expect(typeof jan).toBe("number");
      expect(Math.abs((feb - jan) - (istStunden(m, p, "2027-02").gesamt - sollStunden(m, p, "2027-02")))).toBeLessThanOrEqual(0.11);
      const zeile = zeitkontenZeilen({ rolle: "kunde", mandant: m, person: p, zugangRolle: "leitung" }, m, "2027-01").find((z) => z.id === "p1");
      expect(zeile).toBeTruthy();
      expect(zeile.soll).toBe(soll);
      expect(zeile.ist).toBe(Math.round(ist * 100) / 100);
      expect(F.kontoVerlauf(m, p, "2027-01", 1)[0]).toMatchObject({ soll, ist });
    });
  });
  it("Teilmonat des Kontos: sollZeitraum über den ganzen Monat = sollMonat; zwei Hälften ergeben zusammen den Monat", () => {
    for (const x of [betrieb(), betrieb({ person: { springer: true } }), betrieb({ person: { springer: true, wochenstunden: 24, arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 3] }] } })]) {
      for (const ym of ["2027-01", "2027-02", "2027-05"]) {
        const ende = `${ym}-${pad(dim_(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1))}`;
        expect(sollZeitraum(x.m, x.p, `${ym}-01`, ende)).toBe(sollMonat(x.m, x.p, ym));
        expect(Math.abs(sollZeitraum(x.m, x.p, `${ym}-01`, `${ym}-14`) + sollZeitraum(x.m, x.p, `${ym}-15`, ende) - sollMonat(x.m, x.p, ym))).toBeLessThanOrEqual(0.011);
      }
    }
  });
  it("kein zweites Soll nach Werktagen: „wochenstunden / 5“ steht in server/lib und src/lib nur an den begründeten Stellen", () => {
    const wurzel = path.resolve(import.meta.dirname, "..");
    const dateien = [];
    const lauf = (v) => { for (const n of readdirSync(v)) { const f = path.join(v, n); if (statSync(f).isDirectory()) lauf(f); else if (/\.(mjs|js|jsx)$/.test(n)) dateien.push(f); } };
    lauf(path.join(wurzel, "server/lib")); lauf(path.join(wurzel, "src/lib")); lauf(path.join(wurzel, "src/ansichten")); lauf(path.join(wurzel, "src/komponenten"));
    const treffer = dateien.filter((f) => /wochenstunden\)?\s*\/\s*5/.test(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")))
      .map((f) => path.relative(wurzel, f).replace(/\\/g, "/")).sort();
    /* monatssoll.mjs: die Regel „ohne Modell“; plan.mjs: seit dem 15.12.2026 nur noch die Altregel der Gutschrift (Abschlüsse ohne
       festgehaltenes Tagessoll, Tage ohne Modell) — offene Monate rechnen gutschriftTag (intelligence-soll-gutschrift.test.js). */
    expect(treffer).toEqual(["server/lib/engine/plan.mjs", "server/lib/monatssoll.mjs"]);
  });
});
