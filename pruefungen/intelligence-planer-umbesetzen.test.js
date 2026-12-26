/* ==========================================================================
   PLANER — GEZIELTES UMBESETZEN, KAPAZITÄT UND URSACHE (Option `sollOrientiert`, der Weg „Planvorschlag“ des Servers)

   Anlass (Messung Januar 2027, werkzeug/messung-planqualitaet.mjs): In Pflege und Klinik blieben viele Besetzungen offen. Befund: Es ist
   die Personalkapazität (Monatssoll plus zugelassene Mehrarbeit), nicht eine umgehbare Regel — ohne Schichtfolge haben ALLE Personen ihre
   Höchstzahl erreicht; mit Schichtfolge sind die Personen der Folge an ihren freien Tagen durch die Ruhezeit (§ 5 ArbZG), die Dienste in
   Folge und die freien Sonntage gebunden, einsetzbar bleiben Springer und Teilzeit, deren Höchstzahl dann erreicht ist.

   Geprüft am echten Planer-Kern (planeVorschlag):
   1. Gezieltes Umbesetzen: Scheitert an einer offenen Stelle eine zulässige Person nur an ihrer Höchstzahl, übernimmt eine Person mit
      freier Höchstzahl eine ihrer eigenen Einteilungen. Mehr Besetzungen, keine Regel verletzt (unveränderte Nachprüfung), niemand über
      Soll + Mehrarbeit, Verfügbarkeit gewahrt, Bestand unverändert, deterministisch; knappes Budget bleibt fail-closed.
   2. Qualifikationstausch: fehlt an einer Stelle nur die verlangte Qualifikation, tauschen zwei eigene Einteilungen die Personen.
   3. Kapazität: `kapazitaet` im Ergebnis (nur Summen), im Erfüllungsbericht, im Schema der Antwort und als Text der Oberfläche; die
      erreichte Besetzung ist ohne Schichtfolge genau die Grenze der Kapazität.
   4. Ursache offener Stellen: Personen außerhalb des Schichtdienstes zählen für den Planer nicht („direktMoeglich“ nur, wenn der Planer
      jemanden einteilen dürfte); haben alle Personen ohne Regelhindernis ihre Höchstzahl erreicht, heißt der Grund „hoechstzahl“.
   5. Messläufe Pflege und Klinik mit Schichtfolge: nicht schlechter als vor dem Schritt, nie unter der Grenze der Kapazität.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen, KETTEN_VERSUCHE } from "../server/lib/engine/planer.mjs";
import { besetzung, sollStunden } from "../server/lib/engine/plan.mjs";
import { lueckenUrsache } from "../server/lib/engine/luckenursache.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { dauer } from "../server/lib/schutzpruefung.mjs";
import { berichtAnzeige, kapazitaetText } from "../src/lib/planer-bericht.js";
import { synthetischerBetrieb, planqualitaet, MESS_YM, MESS_HEUTE } from "../werkzeug/messung-planqualitaet.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
/** Verfügbarkeit nur im Frühfenster (Raster Wochentag × Fenster). */
const NUR_FRUEH = { aktiv: true, raster: Array.from({ length: 21 }, (_, i) => i % 3 === 0) };
const FLEX = 4;

/** Zwölf Personen ohne Schichtfolge, 40 h: vier Springer (überall einsetzbar), acht nur im Frühdienst verfügbar. Bedarf je Tag 7 Früh,
    2 Spät, 1 Nacht — 310 Besetzungen gegen eine Kapazität von 300 Diensten (je Person Monatssoll 22 Dienste plus 3). Spät und Nacht
    können nur die Springer leisten; die Reihung der Ersatzsuche setzt sie aber auch in den Frühdienst. */
function betrieb({ bedarf = [7, 2, 1] } = {}) {
  const m = baueLeerenBetrieb({ name: "Kettenbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: 12 }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [],
    ...(i < FLEX ? { springer: true } : { verfuegbarkeit: structuredClone(NUR_FRUEH) }) }));
  m.dienstarten.forEach((d, k) => { d.mindest = { mo_do: bedarf[k], fr: bedarf[k], sa: bedarf[k], so: bedarf[k] }; });
  m.abwesenheiten = [];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
const fehlt = (m, r, tage = TAGE, heute = HEUTE) => mitTagesdatum(heute, () => {
  const s = { ...m, abweichungen: r.abweichungen };
  let n = 0;
  for (const d of tage) for (const x of Object.values(besetzung(s, d))) n += Math.max(0, -x.diff);
  return n;
});
const jePerson = (r) => { const z = {}; for (const g of r.gesetzt) z[g.personId] = (z[g.personId] || 0) + 1; return z; };
const gruende = (r) => { const z = {}; for (const o of r.offen) { const k = o.grund || o.ursache; z[k] = (z[k] || 0) + 1; } return z; };

describe("1. Gezieltes Umbesetzen: Personen mit freier Höchstzahl übernehmen, wo sie dürfen", () => {
  const m = betrieb();
  let diag = null;
  const ohne = plane(betrieb(), { zuege: 0 });
  const r = plane(m, { diagnose: (x) => { diag = x; } });
  it("ohne den Schritt (zuege 0) bleiben Stellen wegen der Höchstzahl offen, obwohl andere Personen noch Dienste übernehmen dürften", () => {
    expect(ohne.status).toBe("ok");
    expect(gruende(ohne).hoechstzahl).toBeGreaterThan(0);
    const je = jePerson(ohne);
    expect(m.personen.some((p) => (je[p.id] || 0) < 25)).toBe(true);
    expect(fehlt(betrieb(), ohne)).toBeGreaterThan(ohne.kapazitaet.fehltVorher - ohne.kapazitaet.hoechstens);
  });
  it("mit dem Schritt: mehr Besetzungen, bis zur Grenze der Kapazität; der Schritt hat gearbeitet und wurde übernommen", () => {
    expect(r.status).toBe("ok");
    expect(diag.gezielt.ketten).toBeGreaterThan(0);
    expect(diag.gezielt.uebernommen).toBe(true);
    expect(diag.gezielt.versuche).toBeLessThanOrEqual(KETTEN_VERSUCHE);
    expect(r.gesetzt.length).toBeGreaterThan(ohne.gesetzt.length);
    expect(fehlt(m, r)).toBeLessThan(fehlt(betrieb(), ohne));
    expect(r.kapazitaet).toEqual({ fehltVorher: 310, bisSoll: 264, hoechstens: 300 });
    expect(fehlt(m, r)).toBe(r.kapazitaet.fehltVorher - r.kapazitaet.hoechstens);
    expect(r.gesetzt.some((g) => g.art === "verbessert")).toBe(true);
    expect(r.verbessert).toBeGreaterThanOrEqual(diag.gezielt.ketten);
  });
  it("keine Regel verletzt: unveränderte Nachprüfung besteht, Rang ohne Gesetzes- und Muss-Befund; niemand über Monatssoll plus Mehrarbeit", () => {
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget()));
    expect(np).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
    expect(r.rang).toMatchObject({ gesetz: 0, muss: 0 });
    const mittel = m.dienstarten.reduce((a, d) => a + dauer(d), 0) / m.dienstarten.length;
    mitTagesdatum(HEUTE, () => {
      for (const p of m.personen) {
        const h = r.gesetzt.filter((g) => g.personId === p.id).reduce((a, g) => a + dauer(m.dienstarten.find((x) => x.id === g.dienstId)), 0);
        expect(h, p.id).toBeLessThanOrEqual(sollStunden(m, p, YM) + 3 * mittel + 0.01);
      }
    });
    expect(Math.max(...Object.values(jePerson(r)))).toBeLessThanOrEqual(25);
  });
  it("Verfügbarkeit gewahrt (wer nur früh verfügbar ist, bekommt nur Frühdienste); je Person und Tag höchstens eine Einteilung; Bestand unverändert", () => {
    const frueh = m.dienstarten[0].id;
    for (const g of r.gesetzt) if (Number(g.personId.slice(1)) >= FLEX) expect(g.dienstId, `${g.personId} ${g.datum}`).toBe(frueh);
    expect(new Set(r.gesetzt.map((g) => `${g.personId}|${g.datum}`)).size).toBe(r.gesetzt.length);
    expect(m.abweichungen).toEqual({});
    for (const g of r.gesetzt) expect(r.abweichungen[`${g.personId}|${g.datum}`]).toBe(g.dienstId);
    expect(Object.keys(r.abweichungen).length).toBe(r.gesetzt.length);
  });
  it("deterministisch; die Diagnose wirkt nicht auf das Ergebnis", () => {
    const r2 = plane(betrieb());
    expect(r2.gesetzt).toEqual(r.gesetzt);
    expect(r2.offen).toEqual(r.offen);
  });
  it("offene Stellen tragen weiter einen Grund oder eine Ursache, nie „ohne Regelhindernis besetzbar“, wenn alle an der Höchstzahl sind", () => {
    expect(Object.values(jePerson(r)).every((n) => n === 25)).toBe(true);
    expect(r.offen.length).toBeGreaterThan(0);
    for (const o of r.offen) { expect(o.grund || o.ursache, o.datum).toBeTruthy(); expect(o.ursache, o.datum).not.toBe("direktMoeglich"); }
    expect(gruende(r).hoechstzahl).toBeGreaterThan(0);
  });
  it("knappes Budget: der Verbrauch bleibt unter der Grenze, die Nachprüfung besteht, nie mehr Lücken als ohne den Schritt", () => {
    for (const aufwand of [20000, 60000, 120000]) {
      const mk = betrieb();
      const k = plane(mk, { aufwand });
      const k0 = plane(betrieb(), { aufwand, zuege: 0 });
      expect(["ok", "aufwand"], String(aufwand)).toContain(k.status);
      if (k.status !== "ok") continue;
      expect(k.aufwand.verbraucht).toBeLessThanOrEqual(aufwand);
      expect(k.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(k.aufwand.planbefund.grenze);
      expect(mitTagesdatum(HEUTE, () => nachpruefen(mk, { ...mk, abweichungen: k.abweichungen }, k.gesetzt, neuesVorgabenBudget()))).toMatchObject({ durch: true, verdraengte: 0 });
      if (k0.status === "ok") expect(fehlt(mk, k), String(aufwand)).toBeLessThanOrEqual(fehlt(betrieb(), k0));
    }
  });
  it("ohne die Option sollOrientiert gibt es den Schritt nicht (keine Kapazitätsangabe, keine Diagnose)", () => {
    let d = null;
    const a = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb(), YM, { freigabe: true, diagnose: (x) => { d = x; } }));
    expect(a.status).toBe("ok");
    expect(a.kapazitaet).toBeUndefined();
    expect(d).toBe(null);
    const quelle = readFileSync(path.join(WURZEL, "server", "lib", "engine", "planer.mjs"), "utf8");
    /* Seit dem Bedarf je Einheit (planer-einheit.mjs) heißt „noch etwas offen“: betriebsweit (wie bisher `offen.length`) ODER in einer Einheit. */
    expect(quelle).toMatch(/if \(sollModus && zuege > 0 && aufgebaut\.eigene\.size && nochOffen\(bk\)\) \{\s+melden\("verbessern"\);\s+const g = umbesetzenGezielt\(aufgebaut\);/);
    expect(quelle).toMatch(/const nochOffen = \(bw\) => bw\.offen\.length > 0 \|\| \(!!bw\.einheiten && /);
    /* Übernommen nur nach bestandener Nachprüfung und mit besserem Rang. */
    expect(quelle).toMatch(/const bg = bewerten\(g\);\s+if \(bg\.durch && rangVergleich\(bg\.rang, bk\.rang, gewichteAktiv\) < 0\)/);
  });
});

describe("2. Qualifikationstausch (Messbetrieb Klinik ohne Schichtfolge)", () => {
  it("keine Stelle bleibt ohne die verlangte Qualifikation (vorher zwei); die Besetzung erreicht die Grenze der Kapazität; Nachprüfung besteht", () => {
    const m = synthetischerBetrieb("klinik", { frei: true });
    let diag = null;
    const q = planqualitaet(m, MESS_YM, { sollOrientiert: true, diagnose: (x) => { diag = x; } });
    expect(q.status).toBe("ok");
    expect(diag.gezielt.tausche).toBeGreaterThan(0);
    expect(diag.gezielt.uebernommen).toBe(true);
    expect(q.nachher.qual).toBe(0);
    expect(q.nachher.ueber).toBe(0);
    const k = q.ergebnis.kapazitaet;
    expect(k).toEqual({ fehltVorher: 963, bisSoll: 718, hoechstens: 834 });
    expect(q.nachher.fehlt).toBe(k.fehltVorher - k.hoechstens);
    expect(q.gesetzt).toBe(k.hoechstens);
    const np = mitTagesdatum(MESS_HEUTE, () => nachpruefen(m, { ...m, abweichungen: q.ergebnis.abweichungen }, q.ergebnis.gesetzt, neuesVorgabenBudget()));
    expect(np).toMatchObject({ durch: true, gesetz: 0, verdraengte: 0 });
    /* Ohne den Schritt: zwei Stellen ohne die Qualifikation, dieselbe Kopfzahl. */
    const ohne = planqualitaet(synthetischerBetrieb("klinik", { frei: true }), MESS_YM, { sollOrientiert: true, zuege: 0 });
    expect(ohne.nachher.qual).toBeGreaterThan(0);
    expect(ohne.nachher.fehlt).toBe(q.nachher.fehlt);
  }, 120000);
});

describe("3. Kapazität: Summen im Ergebnis, im Bericht, in der Antwort und als Text", () => {
  const m = betrieb();
  const r = plane(m);
  it("das Ergebnis nennt fehlende Besetzungen und Kapazität als ganze Zahlen; nie mehr Einteilungen als die Kapazität", () => {
    const k = r.kapazitaet;
    expect(Object.keys(k).sort()).toEqual(["bisSoll", "fehltVorher", "hoechstens"]);
    for (const v of Object.values(k)) expect(Number.isInteger(v) && v >= 0).toBe(true);
    expect(k.hoechstens).toBeGreaterThanOrEqual(k.bisSoll);
    expect(r.gesetzt.length).toBeLessThanOrEqual(k.hoechstens);
    expect(fehlt(m, r)).toBeGreaterThanOrEqual(k.fehltVorher - k.hoechstens);
  });
  it("Personen außerhalb des Schichtdienstes zählen nicht zur Kapazität", () => {
    const mit = betrieb();
    mit.personen.push({ ...structuredClone(mit.personen[0]), id: "leitung", nachname: "Leitung", springer: false, imSchichtdienst: false });
    const x = plane(mit);
    expect(x.status).toBe("ok");
    expect(x.kapazitaet).toEqual(r.kapazitaet);
    expect(x.gesetzt.some((g) => g.personId === "leitung")).toBe(false);
  });
  it("der Erfüllungsbericht übernimmt die Angabe; eine unlesbare Angabe entfällt, der Bericht bleibt", () => {
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok, JSON.stringify(b).slice(0, 200)).toBe(true);
    expect(b.zusammenfassung.kapazitaet).toEqual(r.kapazitaet);
    for (const falsch of [null, "viel", [1, 2, 3], { fehltVorher: -1, bisSoll: 1, hoechstens: 2 }, { fehltVorher: 5, bisSoll: 1 }, { fehltVorher: 5, bisSoll: 1.5, hoechstens: 2 }, { fehltVorher: "p00", bisSoll: 1, hoechstens: 2 }]) {
      const bx = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, kapazitaet: falsch }));
      expect(bx.ok).toBe(true);
      expect(bx.zusammenfassung.kapazitaet, JSON.stringify(falsch)).toBeUndefined();
    }
    /* Zusätzliche Felder (etwa Werte je Person) kommen nie in den Bericht. */
    const bz = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, kapazitaet: { ...r.kapazitaet, jePerson: { p00: 25 } } }));
    expect(bz.zusammenfassung.kapazitaet).toEqual(r.kapazitaet);
  });
  it("die Antwort des Servers lässt die Angabe durch ihr Schema (nur die drei Zahlen)", () => {
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.berichtGrund).toBe(null);
    expect(a.bericht.zusammenfassung.kapazitaet).toEqual(r.kapazitaet);
    const falsch = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r, (mm, e) => { const b = erfuellungsbericht(mm, e); b.zusammenfassung.kapazitaet = { ...b.zusammenfassung.kapazitaet, hoechstens: "p00" }; return b; }));
    expect(falsch).toEqual({ bericht: null, berichtGrund: "bericht_ungueltig" });
  });
  it("Text der Oberfläche: nur wenn die Kapazität nicht reicht, mit den Zahlen und ohne Personenbezug", () => {
    expect(kapazitaetText({ fehltVorher: 310, bisSoll: 264, hoechstens: 300 })).toBe("Personalkapazität: Vor dem Vorschlag fehlten 310 Besetzungen. Bis zum Monatssoll können die Personen im Schichtdienst zusammen noch 264 Dienste übernehmen, mit der zugelassenen Mehrarbeit höchstens 300. Mindestens 10 Besetzungen bleiben deshalb in diesem Monat offen – das liegt an der Personalstärke, nicht an einer einzelnen Regel.");
    expect(kapazitaetText({ fehltVorher: 301, bisSoll: 1, hoechstens: 300 })).toMatch(/noch 1 Dienst übernehmen.*Mindestens 1 Besetzung bleibt deshalb/);
    for (const k of [null, undefined, "x", {}, { fehltVorher: 300, bisSoll: 264, hoechstens: 300 }, { fehltVorher: 10, bisSoll: 264, hoechstens: 300 }, { fehltVorher: 310, bisSoll: 264 },
      { fehltVorher: 310, bisSoll: -1, hoechstens: 300 }, { fehltVorher: 310, bisSoll: 301, hoechstens: 300 }, { fehltVorher: "310", bisSoll: 264, hoechstens: 300 }]) expect(kapazitaetText(k), JSON.stringify(k)).toBe(null);
    const a = mitTagesdatum(HEUTE, () => berichtAnzeige(berichtFuerAntwort(m, r).bericht, null, m, YM));
    expect(a.verfuegbar).toBe(true);
    const notiz = a.notizen.filter((n) => n.startsWith("Personalkapazität:"));
    expect(notiz.length).toBe(1);
    expect(notiz[0]).toContain("Mindestens 10 Besetzungen bleiben");
    for (const p of m.personen) { expect(notiz[0]).not.toContain(p.id); expect(notiz[0]).not.toContain(p.nachname); }
    /* Reicht die Kapazität, steht keine Notiz dazu. */
    const m2 = betrieb({ bedarf: [3, 1, 1] });
    const r2 = plane(m2);
    expect(r2.kapazitaet.fehltVorher).toBeLessThanOrEqual(r2.kapazitaet.hoechstens);
    const a2 = mitTagesdatum(HEUTE, () => berichtAnzeige(berichtFuerAntwort(m2, r2).bericht, null, m2, YM));
    expect(a2.verfuegbar).toBe(true);
    expect(a2.notizen.some((n) => n.startsWith("Personalkapazität:"))).toBe(false);
  });
});

describe("4. Ursache offener Stellen: nur Personen, die der Planer einteilen darf", () => {
  /** Zwei Personen: eine im Schichtdienst (am 10. im Urlaub), eine außerhalb (Leitung). Bedarf: ein Frühdienst je Tag. */
  function klein() {
    const m = betrieb({ bedarf: [1, 0, 0] });
    m.personen = [{ ...m.personen[0], springer: false }, { ...structuredClone(m.personen[0]), id: "leitung", nachname: "Leitung", springer: false, imSchichtdienst: false }];
    m.abwesenheiten = [{ id: "a1", personId: "p00", art: "urlaub", von: `${YM}-10`, bis: `${YM}-10` }];
    return m;
  }
  it("lueckenUrsache: ohne die Angabe zählt die Leitung als „direkt“; mit `nurSchichtdienst` nennt die Ursache die Regel der Person im Schichtdienst", () => {
    const m = klein();
    const d = `${YM}-10`, f = m.dienstarten[0].id;
    const alle = mitTagesdatum(HEUTE, () => lueckenUrsache(m, d, f));
    expect(alle).toMatchObject({ ursache: "direktMoeglich", direkt: 1, geprueft: 2 });
    const nur = mitTagesdatum(HEUTE, () => lueckenUrsache(m, d, f, { nurSchichtdienst: true }));
    expect(nur).toMatchObject({ ursache: "hindernisse", direkt: 0, geprueft: 1 });
    expect(nur.kleinste.regeln).toEqual(["abwesend"]);
    /* Ohne Angabe und mit false: wie bisher. */
    expect(mitTagesdatum(HEUTE, () => lueckenUrsache(m, d, f, { nurSchichtdienst: false }))).toEqual(alle);
    /* Niemand im Schichtdienst frei: kein Personal, nie „direkt“. */
    const m2 = klein();
    m2.personen = m2.personen.filter((p) => p.id === "leitung");
    m2.abwesenheiten = [];
    expect(mitTagesdatum(HEUTE, () => lueckenUrsache(m2, d, f, { nurSchichtdienst: true }))).toMatchObject({ ursache: "keinPersonal", geprueft: 0, direkt: 0 });
  });
  it("Planer und Erfüllungsbericht: die Stelle am Urlaubstag ist offen wegen der Abwesenheit, nicht „ohne Regelhindernis besetzbar“; die Wege stimmen überein", () => {
    const m = klein();
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(r.gesetzt.some((g) => g.personId === "leitung")).toBe(false);
    const o = r.offen.find((x) => x.datum === `${YM}-10`);
    expect(o).toMatchObject({ fehlt: 1, ursache: "hindernisse", regeln: ["abwesend"] });
    expect(r.offen.some((x) => x.ursache === "direktMoeglich")).toBe(false);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok, JSON.stringify(b).slice(0, 200)).toBe(true);
    const k = b.konflikte.find((x) => x.datum === `${YM}-10`);
    expect(k).toMatchObject({ ursache: "hindernisse", regeln: ["abwesend"], wegeStatus: "berechnet" });
    expect(k.wege).toEqual([{ regeln: ["abwesend"], personen: 1, deckt: 1 }]);
    const quellen = ["planer.mjs", "erfuellungsbericht.mjs"].map((x) => readFileSync(path.join(WURZEL, "server", "lib", "engine", x), "utf8"));
    for (const q of quellen) expect(q).toMatch(/lueckenUrsache\([^;]*nurSchichtdienst: true \}\);/);
  });
});

describe("5. Messläufe Januar 2027 mit Schichtfolge (Pflege, Klinik)", () => {
  /* Vor dem Schritt: Pflege 100, Klinik 140 fehlende Besetzungen und 8 Stellen ohne Qualifikation (Klinik). */
  for (const [art, hoechstFehlt, hoechstQual] of [["pflege", 98, 0], ["klinik", 137, 7]]) {
    it(`${art}: nicht mehr Lücken als gemessen, nie unter der Grenze der Kapazität, keine Überbesetzung durch den Vorschlag, Nachprüfung und Bericht bestehen`, () => {
      const m = synthetischerBetrieb(art, {});
      const q = planqualitaet(m, MESS_YM, { sollOrientiert: true });
      expect(q.status).toBe("ok");
      expect(q.nachher.fehlt).toBeLessThanOrEqual(hoechstFehlt);
      expect(q.nachher.qual).toBeLessThanOrEqual(hoechstQual);
      expect(q.nachher.ueber).toBe(q.vorher.ueber);
      const k = q.ergebnis.kapazitaet;
      expect(k.fehltVorher).toBe(q.vorher.fehlt);
      expect(q.nachher.fehlt).toBeGreaterThanOrEqual(k.fehltVorher - k.hoechstens);
      expect(q.gruende.direktMoeglich || 0).toBe(0);
      expect(q.gruende.unvollstaendig || 0).toBe(0);
      expect(q.aufwand.verbraucht).toBeLessThan(q.aufwand.grenze / 2);
      const np = mitTagesdatum(MESS_HEUTE, () => nachpruefen(m, { ...m, abweichungen: q.ergebnis.abweichungen }, q.ergebnis.gesetzt, neuesVorgabenBudget()));
      expect(np).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
      const b = mitTagesdatum(MESS_HEUTE, () => berichtFuerAntwort(m, q.ergebnis));
      expect(b.berichtGrund).toBe(null);
      const a = berichtAnzeige(b.bericht, null, m, MESS_YM);
      expect(a.notizen.some((n) => n.startsWith("Personalkapazität:"))).toBe(true);
    }, 120000);
  }
});
