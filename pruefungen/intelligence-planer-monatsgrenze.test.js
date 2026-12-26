/* ==========================================================================
   WP-I7 — Monatswechsel-Ablauf (docs/acc45/WP-I7-monatswechsel-ablauf.md): der Planvorschlag, die Übernahme und die Rücknahme an der
   MONATSGRENZE, rein im Kern (server/lib/engine/planer.mjs planerEinstieg, engine/planer-uebernahme.mjs, planer-rueckgaengig.mjs).

   Die Oberfläche hält einen Vorschlag an seinem Monat fest (pruefungen/intelligence-planer-monatswechsel.test.js); hier wird geprüft, dass
   die RECHNUNG und die Prüfung der Übernahme über die Grenze des Monats hinaussehen:
   1. Vormonat → Monatsanfang: Spätdienst bzw. Nachtdienst am letzten Tag des Vormonats ⇒ kein Frühdienst am 1. (Ruhezeit § 5 ArbZG) —
      auch wenn der Vormonat ABGESCHLOSSEN ist (der Vorschlag für den offenen Monat bleibt möglich); die Übernahme lehnt die erzwungene
      Einteilung mit der Regel ab. Gegenprobe ohne den Dienst im Vormonat: genau diese Person wird eingeteilt.
   2. Monatsende → Folgemonat über den JAHRESWECHSEL: bestehender Frühdienst am 1.1. ⇒ kein Spätdienst am 31.12.; Gegenprobe.
   3. Zeitumstellung (Europe/Berlin): 28.3.2027 (Nacht eine Stunde kürzer) — 21:00 → 08:00 sind nach der Uhr 11 h, wirklich 10 h ⇒ nicht
      eingeteilt, Übernahme abgelehnt; 31.10.2027 (Nacht eine Stunde länger) — 22:00 → 08:00 sind nach der Uhr 10 h, wirklich 11 h ⇒
      eingeteilt; Gegenproben an gewöhnlichen Wochenenden (11 h ja, 10 h nein).
   4. Januar als Planungsmonat (Jahreswechsel): alle Einteilungen im Januar, Basis je Monat verschieden, eine Dezember-Einteilung ist
      keine Auswahl des Januar-Vorschlags.
   5. Rücknahme über die Monatsgrenze: Frist eines Dezember-Datensatzes bis 7.1. (Jahreswechsel); in der Nachfrist (Januar) steht er noch in
      der Liste des Dezembers, die Rücknahme lehnt aber jeden Tag als „vergangen“ ab und schreibt nichts (Lücke L-2, Entscheidung offen);
      ebenso schon im laufenden Monat, sobald EIN Tag des Datensatzes vergangen ist (atomar). Die Liste eines Monats nennt nie den Datensatz
      eines anderen Monats.
   6. Vertrag der Browserprobe e2e/intelligence-planer-monatswechsel.spec.mjs (axe-Flächen, keine echten Kalendertage), ohne Browser.
   Nur synthetische Daten. Uhr: Systemuhr bewusst weit weg (2031), die Zeit kommt nur aus dem Kontext/`heute` — feste Planungsmonate ohne
   Ablaufdatum (keine Abhängigkeit vom echten Kalender).
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-monatsgrenze.test.js --maxWorkers=1 --testTimeout=180000
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import * as PL from "../server/lib/engine/planer.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { vorschlagBasis, uebernahmePruefen, uebernahmeAnwenden, rueckgaengigPruefen, patchAnwenden } from "../server/lib/engine/planer-uebernahme.mjs";
import { aufbewahrenBis, rueckgaengigFaellig } from "../server/lib/planer-rueckgaengig.mjs";

const T0 = "2026-11-27T10:00:00.000Z";
const HEUTE = "2026-11-27";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const LEIT = Object.freeze({ rolle: "leitung", demo: false, jetzt: T0, freigabe: true, bestaetigt: true });

beforeAll(() => { vi.useFakeTimers({ now: new Date("2031-05-05T12:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

const add = (t, n) => { const x = new Date(`${t}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ALLE = { mo_do: 1, fr: 1, sa: 1, so: 1 };
const NULL = { mo_do: 0, fr: 0, sa: 0, so: 0 };

/**
 * Kleiner Betrieb (leerer Betrieb HE, vier Personen). `bedarf`: Dienstart mit Bedarf 1 an jedem Tag (die übrigen 0). `nur`: an diesen Tagen
 * sind alle außer p1 im Urlaub (p1 ist die einzige Kandidatin). `zusatz`: weitere Dienstarten (Zeitumstellung).
 */
function betrieb({ bedarf = "F", nur = [], zusatz = [] } = {}) {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = [1, 2, 3, 4].map((i) => ({ id: `p${i}`, vorname: "Vorname", nachname: `Zuname${i}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  const vorlage = m.dienstarten.find((d) => d.id === "F");
  m.dienstarten = [...m.dienstarten, ...zusatz.map((z) => ({ ...vorlage, ...z }))].map((d) => ({ ...d, mindest: d.id === bedarf ? ALLE : NULL }));
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  m.abwesenheiten = nur.flatMap((d, k) => ["p2", "p3", "p4"].map((pid) => ({ id: `u-${pid}-${k}`, personId: pid, art: "urlaub", von: d, bis: d, status: "genehmigt" })));
  return m;
}
/** Vorschlag des Planers (Knopfdruck) mit Basis; Tag der Rechnung fest (HEUTE). */
function vorschlag(m, ym) {
  const r = mitTagesdatum(HEUTE, () => PL.planerEinstieg(m, ym, { freigabe: true, knopf: true, zuege: 0, maxProPerson: 31, heute: HEUTE }));
  expect(r.status, `${ym}: ${r.grund}`).toBe("ok");
  return { ...r, basis: vorschlagBasis(m, ym) };
}
const am = (v, pid, d) => v.gesetzt.filter((g) => g.personId === pid && g.datum === d).map((g) => g.dienstId);
const offenAm = (v, d, dienst) => v.offen.some((o) => o.datum === d && o.dienstId === dienst);
/** Erzwungene Auswahl (Basis passt, die Einteilung selbst wird je Eintrag geprüft). */
const erzwungen = (m, ym, e) => ({ status: "ok", ym, gesetzt: [e], offen: [], basis: vorschlagBasis(m, ym) });
const regelnVon = (r) => (r.abgelehnt || []).flatMap((x) => x.regeln || []).join(",");

describe("1. Vormonat → Monatsanfang (Ruhezeit über die Grenze)", () => {
  it("Spätdienst am 30.11. ⇒ kein Frühdienst am 1.12. (8 h); die Stelle bleibt offen; Gegenprobe ohne den Spätdienst: eingeteilt", () => {
    const gegen = vorschlag(betrieb({ nur: ["2026-12-01"] }), "2026-12");
    expect(am(gegen, "p1", "2026-12-01"), "Gegenprobe: p1 ist die einzige Kandidatin").toEqual(["F"]);
    const m = betrieb({ nur: ["2026-12-01"] });
    m.abweichungen["p1|2026-11-30"] = "S";
    const v = vorschlag(m, "2026-12");
    expect(am(v, "p1", "2026-12-01")).toEqual([]);
    expect(offenAm(v, "2026-12-01", "F")).toBe(true);
    expect(v.gesetzt.every((g) => g.datum.startsWith("2026-12-")), "nur Tage des Monats").toBe(true);
    const e = { personId: "p1", datum: "2026-12-01", dienstId: "F" };
    const r = uebernahmePruefen(m, "2026-12", erzwungen(m, "2026-12", e), [e], LEIT);
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("eintrag-abgelehnt");
    expect(regelnVon(r)).toMatch(/ruhezeit/i);
  });

  it("Nachtdienst am 30.11. (endet am 1.12. um 06:00) ⇒ kein Frühdienst am 1.12.", () => {
    const m = betrieb({ nur: ["2026-12-01"] });
    m.abweichungen["p1|2026-11-30"] = "N";
    const v = vorschlag(m, "2026-12");
    expect(am(v, "p1", "2026-12-01")).toEqual([]);
    const e = { personId: "p1", datum: "2026-12-01", dienstId: "F" };
    expect(uebernahmeAnwenden(m, "2026-12", erzwungen(m, "2026-12", e), [e], LEIT).ok).toBe(false);
  });

  it("abgeschlossener Vormonat: der Vorschlag für den offenen Monat geht, liest den Vormonat aber weiter (kein Frühdienst am 1.12.); der Vormonat selbst wird nicht übernommen", () => {
    const m = betrieb({ nur: ["2026-12-01"] });
    m.abweichungen["p1|2026-11-30"] = "S";
    m.monatsabschluss = { "2026-11": { abgeschlossen: true } };
    const v = vorschlag(m, "2026-12");
    expect(am(v, "p1", "2026-12-01")).toEqual([]);
    expect(v.gesetzt.length, "der Dezember wird trotzdem geplant").toBeGreaterThan(0);
    const g = v.gesetzt.find((x) => x.datum !== "2026-12-01");
    expect(uebernahmeAnwenden(m, "2026-12", v, [g], LEIT).ok, "Übernahme im offenen Monat").toBe(true);
    const nov = { personId: "p2", datum: "2026-11-30", dienstId: "F" };
    expect(uebernahmePruefen(m, "2026-11", erzwungen(m, "2026-11", nov), [nov], LEIT).grund).toBe("monat-abgeschlossen");
  });
});

describe("2. Monatsende → Folgemonat über den Jahreswechsel", () => {
  it("bestehender Frühdienst am 1.1.2027 ⇒ kein Spätdienst am 31.12.2026 (8 h); Gegenprobe ohne ihn: eingeteilt", () => {
    /* p1 vom 24. bis 30.12. im Urlaub (keine Folge vor dem 31.), die übrigen am 31.12. — p1 ist am 31.12. die einzige Kandidatin. */
    const aufbau = () => {
      const m = betrieb({ bedarf: "S", nur: ["2026-12-31"] });
      m.abwesenheiten.push({ id: "u-p1", personId: "p1", art: "urlaub", von: "2026-12-24", bis: "2026-12-30", status: "genehmigt" });
      return m;
    };
    expect(am(vorschlag(aufbau(), "2026-12"), "p1", "2026-12-31"), "Gegenprobe").toEqual(["S"]);
    const m = aufbau();
    m.abweichungen["p1|2027-01-01"] = "F";
    const v = vorschlag(m, "2026-12");
    expect(am(v, "p1", "2026-12-31")).toEqual([]);
    expect(offenAm(v, "2026-12-31", "S")).toBe(true);
    const e = { personId: "p1", datum: "2026-12-31", dienstId: "S" };
    const r = uebernahmePruefen(m, "2026-12", erzwungen(m, "2026-12", e), [e], LEIT);
    expect([r.ok, r.grund]).toEqual([false, "eintrag-abgelehnt"]);
    expect(regelnVon(r)).toMatch(/ruhezeit/i);
  });

  it("ein Frühdienst am 1.1., der NACH dem Vorschlag eingetragen wird, ändert die Basis (Fenster ± 31 Tage): die Übernahme lehnt ab", () => {
    const m = betrieb({ bedarf: "S", nur: ["2026-12-31"] });
    m.abwesenheiten.push({ id: "u-p1", personId: "p1", art: "urlaub", von: "2026-12-24", bis: "2026-12-30", status: "genehmigt" });
    const v = vorschlag(m, "2026-12");
    const g = v.gesetzt.find((x) => x.personId === "p1" && x.datum === "2026-12-31");
    expect(g).toBeTruthy();
    const spaeter = { ...m, abweichungen: { ...m.abweichungen, "p1|2027-01-01": "F" } };
    expect(uebernahmePruefen(spaeter, "2026-12", v, [g], LEIT).grund).toBe("seit-vorschlag-geaendert");
  });
});

describe("3. Zeitumstellung (Europe/Berlin)", () => {
  /* SP: kurzer Spätdienst 12:00–21:00; FS: Frühdienst 08:00–16:00 (Bedarf 1 je Tag). Ruhe nach der Uhr 21:00 → 08:00 = 11 h. */
  const ZUSATZ = [{ id: "SP", name: "Spät kurz", kurz: "SP", start: "12:00", ende: "21:00" }, { id: "FS", name: "Früh spät", kurz: "FS", start: "08:00", ende: "16:00" }];
  const fall = (vorDienst, vorTag, tag) => {
    const m = betrieb({ bedarf: "FS", nur: [tag], zusatz: ZUSATZ });
    m.abweichungen[`p1|${vorTag}`] = vorDienst;
    const ym = tag.slice(0, 7);
    const v = vorschlag(m, ym);
    const e = { personId: "p1", datum: tag, dienstId: "FS" };
    return { v, eingeteilt: am(v, "p1", tag).includes("FS"), pruefung: uebernahmePruefen(m, ym, erzwungen(m, ym, e), [e], LEIT) };
  };
  it("28.3.2027: 21:00 → 08:00 sind nach der Uhr 11 h, wirklich 10 h ⇒ nicht eingeteilt, Übernahme abgelehnt; Gegenprobe 20./21.3.: 11 h ⇒ eingeteilt", () => {
    const sprung = fall("SP", "2027-03-27", "2027-03-28");
    expect(sprung.eingeteilt).toBe(false);
    expect(offenAm(sprung.v, "2027-03-28", "FS")).toBe(true);
    expect(sprung.pruefung.ok).toBe(false);
    expect(regelnVon(sprung.pruefung)).toMatch(/ruhezeit/i);
    const normal = fall("SP", "2027-03-20", "2027-03-21");
    expect(normal.eingeteilt).toBe(true);
    expect(normal.pruefung.ok).toBe(true);
  });
  it("31.10.2027: 22:00 → 08:00 sind nach der Uhr 10 h, wirklich 11 h ⇒ eingeteilt, Übernahme geprüft; Gegenprobe 23./24.10.: 10 h ⇒ nicht", () => {
    const sprung = fall("S", "2027-10-30", "2027-10-31");
    expect(sprung.eingeteilt).toBe(true);
    expect(sprung.pruefung.ok, JSON.stringify(sprung.pruefung)).toBe(true);
    const normal = fall("S", "2027-10-23", "2027-10-24");
    expect(normal.eingeteilt).toBe(false);
    expect(normal.pruefung.ok).toBe(false);
  });
});

describe("4. Januar als Planungsmonat (Jahreswechsel)", () => {
  it("alle Einteilungen im Januar; Basis je Monat verschieden; eine Dezember-Einteilung ist keine Auswahl des Januar-Vorschlags", () => {
    const m = betrieb();
    const jan = vorschlag(m, "2027-01");
    expect(jan.gesetzt.length).toBeGreaterThan(0);
    expect(jan.gesetzt.every((g) => g.datum >= "2027-01-01" && g.datum <= "2027-01-31")).toBe(true);
    expect(jan.basis).not.toBe(vorschlagBasis(m, "2026-12"));
    const dez = { personId: "p1", datum: "2026-12-31", dienstId: "F" };
    expect(uebernahmePruefen(m, "2027-01", { ...jan, gesetzt: [...jan.gesetzt, dez] }, [dez], LEIT).grund).toBe("auswahl-ungueltig");
    expect(uebernahmePruefen(m, "2026-12", jan, [jan.gesetzt[0]], LEIT).grund, "Vorschlag des Januars gilt nicht für den Dezember").toBe("vorschlag-ungueltig");
  });
});

describe("5. Rücknahme über die Monatsgrenze", () => {
  /** Übernahme im Dezember (am 27.11.) an zwei Tagen; der Datensatz wie ihn die Aktion speichert. */
  function uebernommen() {
    const m = betrieb();
    const v = vorschlag(m, "2026-12");
    const wahl = [v.gesetzt.find((g) => g.datum === "2026-12-03"), v.gesetzt.find((g) => g.datum === "2026-12-20")];
    expect(wahl.every(Boolean)).toBe(true);
    const u = uebernahmeAnwenden(m, "2026-12", v, wahl, LEIT);
    expect(u.ok).toBe(true);
    const p = patchAnwenden(m, u.patch);
    expect(p.ok).toBe(true);
    const satz = { id: `pu-${"e".repeat(32)}`, ...u.rueckgaengig };
    return { m: { ...p.mandant, planerRueckgaengig: [satz] }, satz };
  }
  const um = (tag) => ({ ...LEIT, jetzt: `${tag}T10:00:00.000Z` });
  it("Frist eines Dezember-Datensatzes: 7.1.2027 (über den Jahreswechsel); Januar: 7.2.; Februar im Schaltjahr 2028: 7.3.", () => {
    expect(aufbewahrenBis("2026-12")).toBe("2027-01-07");
    expect(aufbewahrenBis("2027-01")).toBe("2027-02-07");
    expect(aufbewahrenBis("2028-02")).toBe("2028-03-07");
  });
  it("vor dem ersten Tag: zurücknehmbar; ab dem Tag nach dem ersten Tag: der GANZE Datensatz abgelehnt (vergangen, atomar), obwohl er noch in der Liste steht", () => {
    const { m, satz } = uebernommen();
    expect(rueckgaengigPruefen(m, "2026-12", satz, um("2026-12-02")).ok).toBe(true);
    expect(rueckgaengigPruefen(m, "2026-12", satz, um("2026-12-03")).ok, "heute ist nicht vergangen").toBe(true);
    const r = rueckgaengigPruefen(m, "2026-12", satz, um("2026-12-04"));
    expect([r.ok, r.grund]).toEqual([false, "eintrag-abgelehnt"]);
    expect(r.abgelehnt.map((x) => x.grund)).toEqual(["vergangen"]);
    expect(rueckgaengigFaellig(m, "2026-12-04").rest.map((s) => s.id), "die Liste bietet ihn weiter an (Lücke L-2)").toEqual([satz.id]);
  });
  it("Nachfrist im Januar: der Dezember-Datensatz steht bis 7.1. in der Liste, jede Rücknahme ist „vergangen“; ab 8.1. weg; nie in der Liste eines anderen Monats", () => {
    const { m, satz } = uebernommen();
    for (const tag of ["2027-01-01", "2027-01-07"]) {
      expect(rueckgaengigFaellig(m, tag).rest.map((s) => s.id), tag).toEqual([satz.id]);
      const r = rueckgaengigPruefen(m, "2026-12", satz, um(tag));
      expect([r.ok, r.grund], tag).toEqual([false, "eintrag-abgelehnt"]);
      expect(r.abgelehnt.map((x) => x.grund), tag).toEqual(["vergangen", "vergangen"]);
    }
    expect(rueckgaengigFaellig(m, "2027-01-08").rest).toEqual([]);
    /* Der Datensatz gehört zum Dezember: mit einem anderen Monat ist er unbrauchbar (nie über den Monat des Klicks zurückgenommen). */
    expect(rueckgaengigPruefen(m, "2027-01", satz, um("2026-12-02")).grund).toBe("rueckgaengig-ungueltig");
    /* Ein abgeschlossener Dezember beendet die Rücknahme sofort. */
    const zu = { ...m, monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    expect(rueckgaengigPruefen(zu, "2026-12", satz, um("2026-12-02")).grund).toBe("monat-abgeschlossen");
    expect(rueckgaengigFaellig(zu, "2026-12-02", { abgeschlossen: (ym) => ym === "2026-12" }).rest).toEqual([]);
  });
});

describe("6. Vertrag der Browserprobe (e2e/intelligence-planer-monatswechsel.spec.mjs, ohne Browser)", () => {
  it("axe-Flächen eindeutig, alle benutzt, keine Überschneidung mit den übrigen Planer-Specs; Uhr nur über die Zeitbasis der Suite", () => {
    const lies = (r) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8");
    const spec = lies("e2e/intelligence-planer-monatswechsel.spec.mjs");
    const liste = (q, name) => { const t = q.match(new RegExp(`export const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`)); expect(t, name).not.toBe(null);
      return [...t[1].matchAll(/"([a-z-]+)"/g)].map((x) => x[1]); };
    const eigene = liste(spec, "MONATSWECHSEL_FLAECHEN");
    expect(new Set(eigene).size).toBe(eigene.length);
    expect([...new Set([...spec.matchAll(/axePruefen\(page, testInfo, "([a-z-]+)"\)/g)].map((x) => x[1]))].sort()).toEqual([...eigene].sort());
    const fremd = [...liste(lies("e2e/intelligence-planer.spec.mjs"), "PLANER_FLAECHEN"), ...liste(lies("e2e/intelligence-planer-verbessern.spec.mjs"), "VERBESSERN_FLAECHEN")];
    for (const f of eigene) expect(fremd, f).not.toContain(f);
    expect(JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen.filter((x) => eigene.includes(x.flaeche))).toEqual([]);
    /* Keine echten Kalendertage, keine feste Wartezeit: Monate aus dem Seed, Bedingungen statt Schlaf. */
    expect(spec).not.toMatch(/waitForTimeout|setTimeout|new Date\(|Date\.now\(/);
    expect(spec).not.toMatch(/"20\d\d-\d\d(-\d\d)?"/);
    expect(spec).toContain('import { PLANER_YM, PLANER_YM_FOLGE } from "./planer-seed.mjs"');
  });
});
