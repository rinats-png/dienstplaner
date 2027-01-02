/* ==========================================================================
   Tageswünsche der Beschäftigten im Planer (m.wuensche: „möchte arbeiten“ / „lieber nicht“ je Person und Tag)
   server/lib/engine/wunsch.mjs (Aufbereitung, Fairness, Bewertung), planer.mjs (Wirkung), erfuellungsbericht.mjs (Zählwerte),
   planer-auftrag.mjs (Projektion an den Rechenfaden), planer-aktion.mjs (Positivliste der Antwort), src/lib/planer-bericht.js (Anzeige).

   1. Ohne Tageswunsch im Monat rechnet der Planer bit-gleich (kein Feld, kein Aufwand); deterministisch mit Wünschen.
   2. Wirkung als weiches Ziel: „lieber nicht“ und „möchte“ werden erfüllt, wo eine andere zulässige Besetzung besteht — die Besetzung
      bleibt gleich, die Nachprüfung besteht, der Bestand bleibt unberührt.
   3. Nie hart: Besetzung, Abwesenheit und Bestand gehen vor (der Wunsch bleibt dann nicht erfüllt bzw. nicht bewertbar).
   4. Fairness: wiederholt nicht erfüllte Wünsche der Vormonate geben Vorrang; ohne Vormonatsdaten gleiches Gewicht.
   5. Datenschutz: Ergebnis und Bericht nur mit Summen (keine Personenkennung, kein Tag); Mindestgruppe im Bericht; Positivliste der
      Antwort; Anzeige; ohne den Schalter des Wunschberichts bleibt der Bericht wie bisher.
   6. Rechenfaden: `wuensche` geht nur mit personId, datum, art hinaus; Ergebnis mit Projektion gleich dem mit vollem Betrieb.

   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-tageswunsch.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planeVorschlag, nachpruefen } from "../server/lib/engine/planer.mjs";
import { tageswunschAufwand, tageswunschVorbereiten, tageswunschBewerten, tageswunschPerson, tageswunschAn, TAGESWUNSCH_GRENZE, TAGESWUNSCH_ARTEN } from "../server/lib/engine/wunsch.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { projektionFuerFaden, WUENSCHE_FADEN_FELDER, FADEN_FELDER } from "../server/lib/planer-auftrag.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { berichtAnzeige, tageswunschZeile } from "../src/lib/planer-bericht.js";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { personTag } from "../server/lib/engine/plan.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { WUNSCH_ARTEN } from "../src/lib/fachlogik.js";
import { FEST, zufall } from "./engine-golden.fixture.mjs";

const add = (t, n) => { const x = new Date(`${t}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };   // zeit-ok: reine Datumsrechnung
const YM = "2026-12";
const TAGE = []; for (let t = "2026-12-01"; t <= "2026-12-31"; t = add(t, 1)) TAGE.push(t);

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  vi.spyOn(Math, "random").mockImplementation(zufall(20261217));
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** Kleiner Betrieb: n Personen, ein Nachtdienst „N“ je Tag (Bedarf `bedarf`), keine Schichtfolge. */
const klein = (n = 6, bedarf = 1, wuensche = undefined) => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, vorname: "A", nachname: `Zuname${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.dienstarten = m.dienstarten.map((d) => (d.id === "N" ? { ...d, mindest: { mo_do: bedarf, fr: bedarf, sa: bedarf, so: bedarf } } : d));
  if (wuensche !== undefined) m.wuensche = wuensche;
  return m;
};
const W = (personId, datum, art, extra = {}) => ({ id: `w-${personId}-${datum}`, personId, datum, art, ...extra });
const lauf = (m, o = {}) => planeVorschlag(m, YM, { freigabe: true, maxProPerson: 31, ...o });
const dienstAn = (m, r, pid, d) => personTag({ ...m, abweichungen: r.abweichungen }, m.personen.find((p) => p.id === pid), d).dienstId;
const besteht = (m, r) => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget()).durch;
const bestandFehler = (m, r) => {
  const f = [], eigene = new Set(r.gesetzt.map((g) => `${g.personId}|${g.datum}`));
  for (const [k, v] of Object.entries(m.abweichungen)) if (!eigene.has(k) && r.abweichungen[k] !== v) f.push(`${k} geändert`);
  for (const k of Object.keys(r.abweichungen)) if (!eigene.has(k) && !Object.prototype.hasOwnProperty.call(m.abweichungen, k)) f.push(`${k} neu ohne Einteilung`);
  return f;
};
/** Wer im Lauf ohne Wünsche an welchem Tag den Nachtdienst hat. */
const nachtVon = (r) => new Map(r.gesetzt.filter((g) => g.dienstId === "N").map((g) => [g.datum, g.personId]));
const urlaub = (pid, von, bis) => ({ id: `u-${pid}-${von}`, personId: pid, art: "urlaub", von, bis, status: "genehmigt" });

describe("1. Ohne Tageswunsch bit-gleich; mit Wünschen deterministisch", () => {
  it("Wunscharten des Rechenkerns = Wunscharten der Oberfläche", () => {
    expect([...TAGESWUNSCH_ARTEN]).toEqual(WUNSCH_ARTEN.map((a) => a.id));
  });

  it("kein Feld, leere Liste, Wünsche anderer Monate, unbekannter oder nicht planbarer Personen, unlesbare Einträge: Ergebnis bit-gleich", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      const ohne = JSON.stringify(lauf(klein(), o));
      const faelle = {
        leer: [],
        andereMonate: [W("p1", "2026-11-12", "lieber_nicht"), W("p2", "2027-01-03", "moechte")],
        unbekanntePerson: [W("niemand", "2026-12-05", "lieber_nicht")],
        unlesbar: [null, "text", { personId: "p1", datum: "2026-12-05" }, W("p1", "5.12.2026", "moechte"), W("p1", "2026-12-05", "egal"), { datum: "2026-12-05", art: "moechte" }],
      };
      for (const [name, wuensche] of Object.entries(faelle)) {
        const r = lauf(klein(6, 1, wuensche), o);
        expect(r.tageswunsch, name).toBeUndefined();
        expect(JSON.stringify(r), name).toBe(ohne);
        expect(tageswunschAufwand(klein(6, 1, wuensche), TAGE), name).toBe(0);
      }
      /* Person außerhalb des Schichtdienstes bzw. gesperrt: ihr Wunsch wirkt nicht (die Automatik teilt sie nie ein). */
      for (const aendern of [(p) => { p.imSchichtdienst = false; }, (p) => { p.status = "gesperrt"; }]) {
        const a = klein(), b = klein(6, 1, [W("p6", "2026-12-05", "moechte")]);
        aendern(a.personen[5]); aendern(b.personen[5]);
        expect(JSON.stringify(lauf(b, o))).toBe(JSON.stringify(lauf(a, o)));
      }
    }
  });

  it("mit Wünschen: zwei Läufe gleich (kein Zufall, keine Uhr in der Reihung); der Bestand wird nicht verändert", () => {
    const wuensche = [W("p1", "2026-12-03", "lieber_nicht"), W("p4", "2026-12-03", "moechte"), W("p2", "2026-12-10", "moechte"), W("p5", "2026-12-20", "lieber_nicht")];
    for (const o of [{}, { sollOrientiert: true }, { startwert: 7 }]) {
      const m = klein(6, 1, wuensche), vorher = JSON.stringify(m);
      const a = lauf(m, o), b = lauf(klein(6, 1, wuensche), o);
      expect(a.status).toBe("ok");
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(JSON.stringify(m)).toBe(vorher);
    }
  });
});

describe("2. Wirkung als weiches Ziel", () => {
  it("„lieber nicht“: die Person, die sonst an dem Tag eingeteilt würde, bleibt frei — gleiche Besetzung, Nachprüfung besteht", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      const r0 = lauf(klein(), o);
      const [[tag, wer]] = [...nachtVon(r0)].filter(([d]) => d >= "2026-12-10");
      const m = klein(6, 1, [W(wer, tag, "lieber_nicht")]);
      const r = lauf(m, o);
      expect(r.status).toBe("ok");
      expect(dienstAn(m, r, wer, tag)).toBeFalsy();
      expect(r.rang.besetzung).toBe(r0.rang.besetzung);
      expect(r.rang.gesetz).toBe(0);
      expect(r.rang.wunsch).toBe(0);
      expect(r.tageswunsch).toMatchObject({ bewertet: true, vollstaendig: true, summe: 0, erfuellt: 1, nichtErfuellt: 0, unbekannt: 0, personen: 1 });
      expect(r.nichtBewertet).toEqual(["verteilung"]);
      expect(besteht(m, r)).toBe(true);
      expect(bestandFehler(m, r)).toEqual([]);
    }
  });

  it("„möchte arbeiten“: die Person bekommt an dem Tag einen Dienst, wenn dort eine Stelle zu besetzen ist — gleiche Besetzung", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      const r0 = lauf(klein(), o);
      const [[tag, wer]] = [...nachtVon(r0)].filter(([d]) => d >= "2026-12-10");
      const andere = klein().personen.map((p) => p.id).filter((id) => id !== wer && !dienstAn(klein(), r0, id, tag) && !dienstAn(klein(), r0, id, add(tag, -1)) && !dienstAn(klein(), r0, id, add(tag, 1)))[0];
      const m = klein(6, 1, [W(andere, tag, "moechte")]);
      const r = lauf(m, o);
      expect(dienstAn(m, r, andere, tag)).toBe("N");
      expect(r.rang.besetzung).toBe(r0.rang.besetzung);
      expect(r.tageswunsch.moechte).toEqual({ erfuellt: 1, nichtErfuellt: 0, unbekannt: 0 });
      expect(besteht(m, r)).toBe(true);
      expect(bestandFehler(m, r)).toEqual([]);
    }
  });

  it("schon der Aufbau wählt nach den Wünschen (ohne Tauschen und ohne Verbessern): Reihenfolge der Kandidaten, Block endet am „lieber nicht“-Tag", () => {
    for (const o of [{ zuege: 0 }, { zuege: 0, bloecke: false }, { zuege: 0, sollOrientiert: true }, { tauschen: false, sollOrientiert: true }]) {
      const r0 = lauf(klein(), o);
      const naechte = [...nachtVon(r0)].filter(([d]) => d >= "2026-12-10");
      const [tag, wer] = naechte[0];
      const frei = (id, d) => !dienstAn(klein(), r0, id, d);
      const andere = klein().personen.map((p) => p.id).filter((id) => id !== wer && [-2, -1, 0, 1, 2].every((n) => frei(id, add(tag, n))))[0];
      expect(andere, JSON.stringify(o)).toBeTruthy();
      const m = klein(6, 1, [W(wer, tag, "lieber_nicht"), W(andere, tag, "moechte")]);
      const r = lauf(m, o);
      expect(r.getauscht).toBeUndefined();
      expect(dienstAn(m, r, wer, tag), JSON.stringify(o)).toBeFalsy();
      expect(dienstAn(m, r, andere, tag), JSON.stringify(o)).toBe("N");
      expect(r.rang.besetzung).toBe(r0.rang.besetzung);
      expect(r.tageswunsch).toMatchObject({ erfuellt: 2, nichtErfuellt: 0 });
      expect(besteht(m, r)).toBe(true);
    }
  });

  it("es wird nie über den Bedarf besetzt: „möchte“ an einem Tag ohne offene Stelle bleibt nicht erfüllt", () => {
    const m = klein(6, 1, [W("p6", "2026-12-08", "moechte")]);
    m.abweichungen["p1|2026-12-08"] = "N";   // Bestand: die Stelle ist besetzt
    const r = lauf(m);
    expect(dienstAn(m, r, "p6", "2026-12-08")).toBeFalsy();
    expect(dienstAn(m, r, "p1", "2026-12-08")).toBe("N");
    expect(r.tageswunsch).toMatchObject({ nichtErfuellt: 1, erfuellt: 0, summe: 1 });
    expect(r.rang.wunsch).toBe(1);
  });
});

describe("3. Nie hart: Besetzung, Abwesenheit und Bestand gehen vor", () => {
  it("Besetzung vor Wunsch: ist nur die Person mit „lieber nicht“ zulässig, wird sie eingeteilt (Stelle nicht offen)", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      const tag = "2026-12-16";
      const bau = (wuensche) => { const m = klein(3, 1, wuensche); m.abwesenheiten = [urlaub("p2", add(tag, -2), add(tag, 2)), urlaub("p3", add(tag, -2), add(tag, 2))]; return m; };
      const r0 = lauf(bau(undefined), o);
      expect(nachtVon(r0).get(tag)).toBe("p1");
      const m = bau([W("p1", tag, "lieber_nicht")]);
      const r = lauf(m, o);
      expect(dienstAn(m, r, "p1", tag)).toBe("N");
      expect(r.rang.besetzung).toBe(r0.rang.besetzung);
      expect(r.offen.filter((x) => x.datum === tag)).toEqual(r0.offen.filter((x) => x.datum === tag));
      expect(r.tageswunsch).toMatchObject({ bewertet: true, nichtErfuellt: 1, summe: 1 });
      expect(r.rang.wunsch).toBe(1);
      expect(besteht(m, r)).toBe(true);
    }
  });

  it("Abwesenheit vor Wunsch: „möchte“ an einem Urlaubstag wird nie eingeteilt und ist nicht bewertbar (nie erfüllt, nie verletzt)", () => {
    const m = klein(6, 1, [W("p2", "2026-12-09", "moechte"), W("p2", "2026-12-10", "lieber_nicht")]);
    m.abwesenheiten = [urlaub("p2", "2026-12-08", "2026-12-11")];
    const r = lauf(m);
    expect(dienstAn(m, r, "p2", "2026-12-09")).toBeFalsy();
    expect(r.tageswunsch).toMatchObject({ bewertet: false, summe: null, vollstaendig: false, erfuellt: 0, nichtErfuellt: 0, unbekannt: 2 });
    expect(r.rang.wunsch).toBe(null);
    expect(r.nichtBewertet).toEqual(["verteilung", "wunsch"]);
  });

  it("Bestand vor Wunsch: eine bestehende Einteilung an einem „lieber nicht“-Tag bleibt stehen (der Planer ändert den Bestand nie)", () => {
    const m = klein(6, 1, [W("p3", "2026-12-12", "lieber_nicht")]);
    m.abweichungen["p3|2026-12-12"] = "N";
    const r = lauf(m);
    expect(r.abweichungen["p3|2026-12-12"]).toBe("N");
    expect(bestandFehler(m, r)).toEqual([]);
    expect(r.tageswunsch).toMatchObject({ nichtErfuellt: 1 });
  });

  it("Regelwerk vor Wunsch: jede Einteilung eines Laufs mit vielen Wünschen besteht die Nachprüfung; die Besetzung ist nicht schlechter als ohne Wünsche", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      const wuensche = [];
      for (let i = 0; i < 6; i++) for (let t = 0; t < 31; t += 3) wuensche.push(W(`p${i + 1}`, TAGE[(t + i * 2) % 31], (t + i) % 2 ? "lieber_nicht" : "moechte"));
      const r0 = lauf(klein(6, 2), o), m = klein(6, 2, wuensche), r = lauf(m, o);
      expect(r.status).toBe("ok");
      expect(r.rang.gesetz).toBe(0);
      expect(r.rang.muss).toBe(0);
      expect(r.rang.besetzung).toBeLessThanOrEqual(r0.rang.besetzung);
      expect(besteht(m, r)).toBe(true);
      expect(bestandFehler(m, r)).toEqual([]);
      /* … und die Wünsche sind besser erfüllt als im Lauf, der sie nicht kennt (derselbe Maßstab auf beiden Plänen). */
      const tw = tageswunschVorbereiten(m, TAGE);
      const ohneKenntnis = tageswunschBewerten(tw, { ...m, abweichungen: r0.abweichungen });
      expect(r.tageswunsch.nichtErfuellt).toBeLessThan(ohneKenntnis.nichtErfuellt);
    }
  });
});

describe("4. Fairness: nicht erfüllte Wünsche der Vormonate geben Vorrang; sonst gleiches Gewicht", () => {
  /** Zwei Personen wollen am selben Tag frei, eine muss arbeiten (die übrigen sind im Urlaub). `schuld`: wessen Wünsche im Vormonat nicht erfüllt wurden. */
  const beideFrei = (schuld) => {
    const tag = "2026-12-16";
    const m = klein(4, 1, [W("p1", tag, "lieber_nicht"), W("p2", tag, "lieber_nicht")]);
    m.abwesenheiten = [urlaub("p3", add(tag, -2), add(tag, 2)), urlaub("p4", add(tag, -2), add(tag, 2))];
    for (const d of ["2026-11-10", "2026-11-17"]) if (schuld) { m.wuensche.push(W(schuld, d, "lieber_nicht")); m.abweichungen[`${schuld}|${d}`] = "N"; }
    return { m, tag };
  };
  it("„lieber nicht“ zweier Personen, eine muss arbeiten: frei bleibt, wessen Wünsche zuletzt nicht erfüllt wurden — in beiden Richtungen", () => {
    for (const o of [{}, { sollOrientiert: true }]) {
      for (const [schuld, arbeitet] of [["p1", "p2"], ["p2", "p1"]]) {
        const { m, tag } = beideFrei(schuld);
        const r = lauf(m, o);
        expect(dienstAn(m, r, schuld, tag), `${schuld} frei`).toBeFalsy();
        expect(dienstAn(m, r, arbeitet, tag), `${arbeitet} arbeitet`).toBe("N");
        expect(besteht(m, r)).toBe(true);
      }
    }
  });
  it("„möchte“ zweier Personen an einer Stelle: den Dienst bekommt, wessen Wünsche zuletzt nicht erfüllt wurden — in beiden Richtungen", () => {
    for (const [schuld, andere] of [["p2", "p5"], ["p5", "p2"]]) {
      const tag = "2026-12-16";
      const m = klein(6, 1, [W("p2", tag, "moechte"), W("p5", tag, "moechte"), W(schuld, "2026-11-11", "moechte"), W(schuld, "2026-11-18", "moechte")]);
      const r = lauf(m);
      expect(dienstAn(m, r, schuld, tag), schuld).toBe("N");
      expect(dienstAn(m, r, andere, tag), andere).toBeFalsy();
    }
  });
  it("Gewicht: 1 ohne Vormonatsdaten; je nicht erfülltem Wunsch der letzten Monate 1 mehr, begrenzt; ältere und erfüllte Wünsche zählen nicht", () => {
    const m = klein(6, 1, [W("p1", "2026-12-05", "lieber_nicht"), W("p2", "2026-12-05", "lieber_nicht"), W("p3", "2026-12-05", "moechte")]);
    expect([...tageswunschVorbereiten(m, TAGE).je.values()].map((x) => x.gewicht)).toEqual([1, 1, 1]);
    /* p1: zwei nicht erfüllte „lieber nicht“ im November, ein erfülltes; p2: sechs nicht erfüllte (begrenzt); p3: nicht erfüllt, aber vor dem Rückblick. */
    for (const d of ["2026-11-03", "2026-11-04"]) { m.wuensche.push(W("p1", d, "lieber_nicht")); m.abweichungen[`p1|${d}`] = "N"; }
    m.wuensche.push(W("p1", "2026-11-20", "lieber_nicht"));
    for (const d of ["2026-09-02", "2026-09-09", "2026-10-07", "2026-10-14", "2026-11-04", "2026-11-11"]) m.wuensche.push(W("p2", d, "moechte"));
    m.wuensche.push(W("p3", "2026-08-31", "moechte"));
    const tw = tageswunschVorbereiten(m, TAGE);
    expect(TAGESWUNSCH_GRENZE).toMatchObject({ rueckMonate: 3, vorrang: 3 });
    expect(tw.je.get("p1").gewicht).toBe(3);
    expect(tw.je.get("p2").gewicht).toBe(1 + TAGESWUNSCH_GRENZE.vorrang);
    expect(tw.je.get("p3").gewicht).toBe(1);
    expect(tageswunschAn(tw, "p1", "2026-12-05")).toEqual({ art: "lieber_nicht", gewicht: 3 });
    expect(tageswunschAn(tw, "p1", "2026-12-06")).toBe(null);
    /* Wert einer Person und Summe: Gewicht je nicht erfülltem Wunsch; `ueber` bewertet einen Zug, ohne den Stand zu ändern. */
    const stand = { ...m, abweichungen: { ...m.abweichungen, "p1|2026-12-05": "N", "p2|2026-12-05": "N" } };
    expect(tageswunschPerson(tw, stand, "p1").summe).toBe(3);
    expect(tageswunschPerson(tw, stand, "p1", new Map([["2026-12-05", null]])).summe).toBe(0);
    expect(tageswunschPerson(tw, stand, "p3", new Map([["2026-12-05", "N"]])).summe).toBe(0);
    expect(tageswunschBewerten(tw, stand)).toMatchObject({ summe: 3 + 4 + 1, nichtErfuellt: 3, erfuellt: 0, personen: 3 });
  });
  it("mehrere Einträge derselben Person am selben Tag: der erste gilt (wie die Anzeige)", () => {
    const m = klein(6, 1, [W("p1", "2026-12-05", "lieber_nicht"), W("p1", "2026-12-05", "moechte")]);
    expect(tageswunschAn(tageswunschVorbereiten(m, TAGE), "p1", "2026-12-05").art).toBe("lieber_nicht");
  });
  it("Aufwand reicht nicht: die Wünsche wirken nicht und stehen als „nicht bewertet“ im Ergebnis (nie still weggelassen)", () => {
    const m = klein(6, 1, [W("p1", "2026-12-05", "lieber_nicht")]);
    const tw = tageswunschVorbereiten(m, TAGE, false);
    expect(tw).toMatchObject({ status: "nicht_bewertet", grund: "aufwand" });
    expect(tageswunschBewerten(tw, m)).toEqual({ bewertet: false, summe: null, vollstaendig: false, status: "nicht_bewertet", grund: "aufwand" });
  });
});

describe("5. Datenschutz: nur Summen; Mindestgruppe; Positivliste der Antwort; Anzeige", () => {
  const viele = (n) => Array.from({ length: n }, (_, i) => W(`p${i + 1}`, TAGE[4 + i * 3], i % 2 ? "moechte" : "lieber_nicht"));
  const mitBericht = (m) => { const r = lauf(m); return { r, b: erfuellungsbericht(m, r, { wunsch: true }) }; };
  const wunschVon = (b) => b.kategorien.find((k) => k.kategorie === "wunsch");

  it("Ergebnis des Planers: `tageswunsch` hat nur Zählwerte — keine Personenkennung, kein Tag, kein Gewicht", () => {
    const m = klein(6, 1, viele(6));
    m.personen.forEach((p, i) => { p.id = `KENNUNGX${i + 1}`; });
    m.wuensche.forEach((w, i) => { w.personId = `KENNUNGX${i + 1}`; });
    const r = lauf(m);
    expect(Object.keys(r.tageswunsch).sort()).toEqual(["bewertet", "erfuellt", "lieberNicht", "moechte", "nichtErfuellt", "personen", "summe", "unbekannt", "vollstaendig"]);
    const text = JSON.stringify(r.tageswunsch);
    expect(text.includes("KENNUNGX")).toBe(false);
    expect(/\d{4}-\d{2}-\d{2}/.test(text)).toBe(false);
    for (const v of [...Object.values(r.tageswunsch.moechte), ...Object.values(r.tageswunsch.lieberNicht)]) expect(Number.isInteger(v)).toBe(true);
  });

  it("Bericht mit Wunschbericht: Zählwerte je Wunschart ab der Mindestgruppe; darunter keine Zahlen", () => {
    const { r, b } = mitBericht(klein(6, 1, viele(6)));
    expect(b.ok).toBe(true);
    const k = wunschVon(b);
    expect(k.tageswuensche).toMatchObject({ personen: 6, erfuellt: r.tageswunsch.erfuellt, nichtErfuellt: r.tageswunsch.nichtErfuellt, unbekannt: 0,
      moechte: r.tageswunsch.moechte, lieberNicht: r.tageswunsch.lieberNicht });
    expect(k.tageswuensche.kleineGruppe).toBeUndefined();
    expect(k.status).toBe(r.tageswunsch.nichtErfuellt ? "verletzt" : "erfuellt");
    expect(k.tageswuensche.erfuellt + k.tageswuensche.nichtErfuellt).toBe(6);
    /* vier Personen mit Wunsch (< 5): keine Zahlen */
    const kl = wunschVon(mitBericht(klein(6, 1, viele(4))).b);
    expect(kl.tageswuensche).toMatchObject({ personen: 4, kleineGruppe: true, erfuellt: null, nichtErfuellt: null, unbekannt: null,
      moechte: { erfuellt: null, nichtErfuellt: null, unbekannt: null }, lieberNicht: { erfuellt: null, nichtErfuellt: null, unbekannt: null } });
    /* ohne Tageswunsch und ohne Wunschvorgabe: wie bisher */
    expect(wunschVon(mitBericht(klein()).b)).toEqual({ kategorie: "wunsch", rang: 6, status: "nicht-bewertbar", grund: "keine_vorgabe", vorgaben: [] });
  });

  it("ohne den Schalter des Wunschberichts bleibt der Bericht wie bisher (Wunsch „nicht bewertet“, kein Feld zu Tageswünschen)", () => {
    const m = klein(6, 1, viele(6));
    const b = erfuellungsbericht(m, lauf(m));
    expect(b.ok).toBe(true);
    expect(wunschVon(b)).toEqual({ kategorie: "wunsch", rang: 6, status: "nicht-bewertbar", grund: "nicht_bewertet", vorgaben: 0 });
  });

  it("Positivliste der Antwort lässt die Zählwerte durch und nichts anderes; die Anzeige nennt nur Zahlen", () => {
    const m = klein(6, 1, viele(6));
    const mit = (mm, e) => erfuellungsbericht(mm, e, { wunsch: true });
    const a = berichtFuerAntwort(m, lauf(m), mit);
    expect(a.berichtGrund).toBe(null);
    const k = wunschVon(a.bericht);
    expect(Object.keys(k.tageswuensche).sort()).toEqual(["erfuellt", "lieberNicht", "moechte", "nichtErfuellt", "personen", "status", "unbekannt"]);
    /* ein zusätzliches Feld (etwa eine Personenliste) macht den Bericht ungültig — es geht nie mit hinaus */
    const leck = (mm, e) => { const b = mit(mm, e); wunschVon(b).tageswuensche.personenListe = ["p1"]; return b; };
    expect(berichtFuerAntwort(m, lauf(m), leck)).toEqual({ bericht: null, berichtGrund: "bericht_ungueltig" });
    const text = JSON.stringify(berichtAnzeige(a.bericht, m));
    expect(text).toContain(`Wunschdienste der Beschäftigten: ${k.tageswuensche.erfuellt} von 6 erfüllt`);
    expect(text.includes("Zuname")).toBe(false);
    expect(tageswunschZeile({ personen: 4, kleineGruppe: true, erfuellt: null, nichtErfuellt: null })).toBe("Wunschdienste der Beschäftigten: Kleine Gruppe: Zahlen werden nicht genannt.");
    expect(tageswunschZeile({ personen: 8, erfuellt: 5, nichtErfuellt: 2, unbekannt: 1, moechte: { erfuellt: 3, nichtErfuellt: 1 }, lieberNicht: { erfuellt: 2, nichtErfuellt: 1 } }))
      .toBe("Wunschdienste der Beschäftigten: 5 von 7 erfüllt („möchte arbeiten“ 3 von 4, „lieber nicht“ 2 von 3), 1 nicht bewertbar (Abwesenheit).");
    expect(tageswunschZeile(undefined)).toBe(null);
    expect(tageswunschZeile({ status: "nicht-bewertbar", personen: 0 })).toBe("Wunschdienste der Beschäftigten: nicht bewertet.");
  });
});

describe("6. Rechenfaden: nur personId, datum, art; Ergebnis gleich; Fingerabdruck unberührt", () => {
  it("`wuensche` ist Faden-Feld mit Positivliste je Eintrag: kein Freitext, keine Kennung des Eintrags, nichts Unlesbares", () => {
    expect(FADEN_FELDER.includes("wuensche")).toBe(true);
    expect([...WUENSCHE_FADEN_FELDER]).toEqual(["personId", "datum", "art"]);
    const m = klein(6, 1, [W("p1", "2026-12-05", "lieber_nicht", { notiz: "VERTRAULICH-FREITEXT", name: "Zuname1", kuenftig: { x: 1 } }), null, "VERTRAULICH-TEXT",
      { personId: "p2", datum: "2026-12-06", art: "VERTRAULICH-ART" }, { personId: { n: "VERTRAULICH" }, datum: "2026-12-06", art: "moechte" }, W("p3", "2026-12-07", "moechte")]);
    const b = projektionFuerFaden(m);
    expect(b.wuensche).toEqual([{ personId: "p1", datum: "2026-12-05", art: "lieber_nicht" }, { personId: "p3", datum: "2026-12-07", art: "moechte" }]);
    expect(JSON.stringify(b.wuensche).includes("VERTRAULICH")).toBe(false);
    expect(projektionFuerFaden({ ...m, wuensche: "VERTRAULICH-TEXT" }).wuensche).toEqual([]);
  });
  it("Vorschlag auf der Projektion = Vorschlag auf dem vollen Betrieb; ein Wunsch ändert den Fingerabdruck des Vorschlags nicht", () => {
    const wuensche = [W("p1", "2026-12-03", "lieber_nicht", { notiz: "x" }), W("p4", "2026-12-03", "moechte"), W("p2", "2026-11-10", "moechte"), null];
    const m = klein(6, 1, wuensche);
    for (const o of [{}, { sollOrientiert: true }]) {
      const voll = lauf(m, o), proj = lauf(projektionFuerFaden(m), o);
      expect(voll.tageswunsch.personen).toBe(2);
      expect(JSON.stringify(proj)).toBe(JSON.stringify(voll));
    }
    expect(vorschlagBasis(m, YM)).toBe(vorschlagBasis(klein(), YM));
  });
});
